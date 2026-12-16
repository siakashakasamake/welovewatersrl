// Lettura e salvataggio dei file del sito nel repository GitHub.
// Ogni salvataggio è un commit: Netlify ripubblica il sito da solo e lo storico permette di annullare.
const API = 'https://api.github.com';

const cfg = () => ({
  token: process.env.GITHUB_TOKEN,
  repo: process.env.GITHUB_REPO || 'siakashakasamake/welovewatersrl',
  branch: process.env.GITHUB_BRANCH || 'main',
});

async function gh(path, opts = {}) {
  const { token, repo } = cfg();
  if (!token || !repo) throw Object.assign(new Error('Le modifiche al sito non sono ancora attive: manca la chiave GitHub (GITHUB_TOKEN) su Netlify. Contatta chi gestisce il sito.'), { status: 503 });
  const url = path.startsWith('http') ? path : `${API}/repos/${repo}${path}`;
  const r = await fetch(url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'lovewater-pannello',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  if (!r.ok) {
    const t = await r.text();
    if (r.status === 401 || r.status === 403) throw Object.assign(new Error('La chiave GitHub è scaduta o non ha i permessi giusti: le modifiche al sito non si possono salvare. Contatta chi gestisce il sito per rinnovarla.'), { status: 503 });
    throw Object.assign(new Error(`GitHub ${r.status}: ${t.slice(0, 200)}`), { status: r.status === 404 ? 404 : 502 });
  }
  return r.status === 204 ? null : r.json();
}

export async function readText(path, ref) {
  const d = await gh(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref || cfg().branch)}`);
  if (d.content != null && d.encoding === 'base64' && d.content) return Buffer.from(d.content, 'base64').toString('utf8');
  // file oltre 1 MB: si legge dal blob
  const b = await gh(`/git/blobs/${d.sha}`);
  return Buffer.from(b.content, 'base64').toString('utf8');
}

export async function readMany(paths, ref) {
  const out = {};
  await Promise.all(paths.map(async (p) => { out[p] = await readText(p, ref); }));
  return out;
}

export async function listHtml() {
  const { branch } = cfg();
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
  const commit = await gh(`/git/commits/${ref.object.sha}`);
  const tree = await gh(`/git/trees/${commit.tree.sha}`);
  return tree.tree.filter((e) => e.type === 'blob' && e.path.endsWith('.html')).map((e) => e.path);
}

// carica un file binario (foto, PDF) come blob: il commit lo collega dopo
export async function createBlob(base64) {
  const b = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: base64, encoding: 'base64' }) });
  return b.sha;
}

/**
 * files: [{ path, text } | { path, sha } | { path, base64 } | { path, remove: true }]
 */
export async function commit(files, message) {
  const { branch } = cfg();
  const ref = await gh(`/git/ref/heads/${encodeURIComponent(branch)}`);
  const parent = await gh(`/git/commits/${ref.object.sha}`);
  const entries = await Promise.all(files.map(async (f) => {
    if (f.remove) return { path: f.path, mode: '100644', type: 'blob', sha: null };
    let sha = f.sha;
    if (!sha && f.base64 != null) sha = await createBlob(f.base64);
    if (!sha) sha = (await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content: f.text, encoding: 'utf-8' }) })).sha;
    return { path: f.path, mode: '100644', type: 'blob', sha };
  }));
  const tree = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: parent.tree.sha, tree: entries }) });
  if (tree.sha === parent.tree.sha) return { sha: parent.sha, unchanged: true };
  const c = await gh('/git/commits', {
    method: 'POST',
    body: JSON.stringify({
      message: `${message}\n\nModifica fatta dal pannello di gestione.`,
      tree: tree.sha,
      parents: [parent.sha],
      author: { name: 'Pannello Love Water', email: process.env.GIT_AUTHOR_EMAIL || 'pannello@users.noreply.github.com', date: new Date().toISOString() },
    }),
  });
  await gh(`/git/refs/heads/${encodeURIComponent(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
  return { sha: c.sha };
}

// solo i salvataggi fatti dal pannello: le modifiche di sviluppo restano nascoste
const MARCA = 'Modifica fatta dal pannello di gestione.';
export async function history(limit = 40) {
  const { branch } = cfg();
  const list = await gh(`/commits?sha=${encodeURIComponent(branch)}&per_page=100`);
  return list.filter((c) => c.commit.message.includes(MARCA)).slice(0, limit).map((c) => ({
    sha: c.sha,
    titolo: c.commit.message.split('\n')[0],
    pannello: true,
    data: c.commit.author.date,
    autore: c.commit.author.name,
  }));
}

// annulla un salvataggio riportando i file com'erano prima
export async function revert(sha) {
  const c = await gh(`/commits/${sha}`);
  if (!c.commit.message.includes(MARCA)) throw Object.assign(new Error('Si possono annullare solo le modifiche fatte dal pannello'), { status: 400 });
  const parent = c.parents[0] && c.parents[0].sha;
  if (!parent) throw Object.assign(new Error('Questa modifica non si può annullare'), { status: 400 });
  const files = await Promise.all(c.files.map(async (f) => {
    if (f.status === 'added') return { path: f.filename, remove: true };
    const path = f.status === 'renamed' ? f.previous_filename : f.filename;
    const d = await gh(`/contents/${encodeURI(path)}?ref=${parent}`);
    return { path, sha: d.sha };
  }));
  const titolo = c.commit.message.split('\n')[0];
  return commit(files, `Annullata: ${titolo}`);
}
