// Pannello di gestione Love Water: tutte le richieste del pannello passano da /api/*
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';
import * as S from './lib/site.mjs';
import * as G from './lib/github.mjs';
import * as GA from './lib/ga.mjs';

export const config = { path: '/api/*' };

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
const fail = (msg, status = 400) => json({ errore: msg }, status);

// ---------- accesso ----------
const COOKIE = 'lw_pannello';
const DURATA = 12 * 3600 * 1000;
// SESSION_SECRET è facoltativo: se manca, la firma deriva dalla password
// (cambiando la password si chiudono anche tutte le sessioni aperte).
const secret = () => process.env.SESSION_SECRET
  || (process.env.ADMIN_PASSWORD ? crypto.createHash('sha256').update('lw-sessione:' + process.env.ADMIN_PASSWORD).digest('hex') : '');
const sign = (v) => crypto.createHmac('sha256', secret()).update(v).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function session(req) {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  if (!c || !secret()) return null;
  const [payload, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig || !same(sign(payload), sig)) return null;
  const d = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return d.exp > Date.now() ? d : null;
}
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

async function login(req, context) {
  const { password } = await req.json().catch(() => ({}));
  if (!process.env.ADMIN_PASSWORD || !secret()) return fail('Accesso non ancora configurato sul server.', 503);
  const store = getStore('pannello');
  const ip = context.ip || 'x';
  const key = 'tentativi/' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
  const t = (await store.get(key, { type: 'json' })) || { n: 0, fino: 0 };
  if (t.fino > Date.now()) return fail('Troppi tentativi. Riprova tra 15 minuti.', 429);
  const ok = same(password || '', process.env.ADMIN_PASSWORD);
  if (!ok) {
    t.n += 1;
    if (t.n >= 5) { t.n = 0; t.fino = Date.now() + 15 * 60000; }
    await store.setJSON(key, t);
    return fail('Password non corretta.', 401);
  }
  await store.delete(key);
  const payload = Buffer.from(JSON.stringify({ email: 'Titolare', exp: Date.now() + DURATA })).toString('base64url');
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(`${payload}.${sign(payload)}`, DURATA / 1000) });
}

// ---------- utilità ----------
const PAGINA = /^[a-z0-9-]+\.html$/;
const FILE = /^(img|schede)\/[a-z0-9][a-z0-9/_.-]*\.(jpg|jpeg|webp|png|pdf)$/;
function checkFiles(files) {
  for (const f of files || []) if (!FILE.test(f.path || '') || f.path.includes('..') || !/^[0-9a-f]{40}$/.test(f.sha || '')) throw Object.assign(new Error('File non valido: ' + f.path), { status: 400 });
  return (files || []).map((f) => ({ path: f.path, sha: f.sha }));
}
const nomePagina = (html, f) => (f === 'index.html' ? 'Home' : ((/<title>([^<—]*)/.exec(html) || [])[1] || f).trim());

// ---------- richieste arrivate dai moduli ----------
const NOMI_MODULI = { contatti: 'Contatti', preventivo: 'Preventivo', assistenza: 'Assistenza' };
async function richieste() {
  const store = getStore('pannello');
  const { blobs } = await store.list({ prefix: 'modulo/' });
  let all = (await Promise.all(blobs.map((b) => store.get(b.key, { type: 'json' })))).filter(Boolean);
  const stati = (await store.get('richieste', { type: 'json' })) || {};
  // privacy: dopo 24 mesi le richieste che non sono diventate clienti si cancellano da sole
  const limite = new Date(Date.now() - 730 * 86400000).toISOString();
  const vecchie = all.filter((r) => r.data < limite);
  if (vecchie.length) {
    const clienti = (await store.get('clienti', { type: 'json' })) || [];
    const legate = new Set(clienti.map((c) => c.richiesta).filter(Boolean));
    const via = vecchie.filter((r) => !legate.has(r.id));
    for (const r of via) {
      await store.delete('modulo/' + r.id);
      const { blobs: al } = await store.list({ prefix: 'allegato/' + r.id + '/' });
      await Promise.all(al.map((b) => store.delete(b.key)));
      delete stati[r.id];
    }
    if (via.length) {
      await store.setJSON('richieste', stati);
      const tolte = new Set(via.map((r) => r.id));
      all = all.filter((r) => !tolte.has(r.id));
    }
  }
  return all.sort((x, y) => (x.data < y.data ? 1 : -1)).map((s) => {
    const d = { ...(s.campi || {}) };
    const prov = { pagina: d.pagina_invio || '', ingresso: d.pagina_ingresso || '', fonte: d.fonte || '', campagna: d.campagna || '' };
    for (const k of ['pagina_invio', 'pagina_ingresso', 'fonte', 'campagna']) delete d[k];
    const st = stati[s.id] || {};
    return {
      id: s.id, numero: s.numero, modulo: NOMI_MODULI[s.modulo] || s.modulo, data: s.data,
      nome: d.nome || s.nome || '',
      email: d.email || s.email || '', telefono: d.telefono || d.tel || '',
      campi: d, stato: st.stato || 'nuova', nota: st.nota || '',
      provenienza: prov,
    };
  });
}

// ---------- clienti ----------
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
function cleanCliente(c) {
  return {
    id: /^[a-z0-9-]{6,40}$/.test(c.id || '') ? c.id : crypto.randomUUID(),
    nome: str(c.nome, 120), telefono: str(c.telefono, 40), email: str(c.email, 120), indirizzo: str(c.indirizzo, 160), comune: str(c.comune, 80),
    note: str(c.note, 2000), richiesta: str(c.richiesta, 40),
    impianti: (Array.isArray(c.impianti) ? c.impianti : []).slice(0, 20).map((x) => ({
      id: /^[a-z0-9-]{4,40}$/.test(x.id || '') ? x.id : crypto.randomUUID().slice(0, 8),
      tipo: str(x.tipo, 80), modello: str(x.modello, 120), installato: data(x.installato),
      intervallo: Math.max(0, Math.min(60, parseInt(x.intervallo, 10) || 0)), prossima: data(x.prossima), note: str(x.note, 500),
    })),
    interventi: (Array.isArray(c.interventi) ? c.interventi : []).slice(-200).map((x) => ({ data: data(x.data), testo: str(x.testo, 500), impianto: str(x.impianto, 40) })).filter((x) => x.data),
  };
}
const MODELLI_BASE = [
  { id: 'ricevuta', titolo: 'Richiesta ricevuta', testo: 'Buongiorno {nome}, grazie per aver contattato Love Water. Abbiamo ricevuto la sua richiesta e la ricontattiamo entro oggi per capire insieme la soluzione più adatta.' },
  { id: 'foto', titolo: 'Servono informazioni per il preventivo', testo: 'Buongiorno {nome}, per prepararle un preventivo preciso ci servirebbero: una foto del punto in cui andrebbe installato l’impianto, il numero di persone in casa e, se ce l’ha, un’analisi recente dell’acqua. Può mandarci tutto anche qui su WhatsApp. Grazie!' },
  { id: 'sopralluogo', titolo: 'Proposta di sopralluogo', testo: 'Buongiorno {nome}, per valutare bene la situazione le proponiamo un sopralluogo gratuito. Ci dica quale giorno e orario le sono più comodi.' },
  { id: 'manutenzione', titolo: 'Promemoria manutenzione', testo: 'Buongiorno {nome}, le ricordiamo che è il momento della manutenzione del suo {impianto}. Una manutenzione regolare mantiene l’acqua sicura e l’impianto efficiente. Quando le farebbe comodo un nostro intervento?' },
  { id: 'grazie', titolo: 'Grazie dopo l’intervento', testo: 'Buongiorno {nome}, grazie per averci scelto. Se ha bisogno di qualsiasi cosa siamo a disposizione. Se si è trovato bene, ci farebbe piacere una sua recensione su Google.' },
];

// ---------- router ----------
export default async (req, context) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const m = req.method;
  try {
    if (route === 'login' && m === 'POST') return await login(req, context);
    if (route === 'logout') return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
    const me = session(req);
    if (!me) return fail('Accesso richiesto', 401);
    if (m !== 'GET' && req.headers.get('x-pannello') !== '1') return fail('Richiesta non valida', 400);

    if (route === 'me') return json({ email: me.email, config: { github: !!process.env.GITHUB_TOKEN, netlify: true, ga: GA.configured() } });

    if (route === 'stato') return json({ deploy: null });

    // --- testi e foto delle pagine ---
    if (route === 'pagine' && m === 'GET') {
      const files = (await G.listHtml()).filter((f) => f !== '404.html');
      return json(files);
    }
    if (route === 'pagina' && m === 'GET') {
      const f = url.searchParams.get('f') || '';
      if (!PAGINA.test(f)) return fail('Pagina non valida');
      const html = await G.readText(f);
      return json({ f, html, nome: nomePagina(html, f), seo: S.getSeo(html) });
    }
    if (route === 'pagina' && m === 'POST') {
      const b = await req.json();
      if (!PAGINA.test(b.f || '')) return fail('Pagina non valida');
      const foto = checkFiles(b.foto);
      const { [b.f]: page, 'main.js': mainJs } = await G.readMany([b.f, 'main.js']);
      let html = S.applyRepeat(page, b.ripetibili);
      const r = S.applyTexts(html, b.testi);
      html = S.applySeo(r.html, b.seo);
      const files = [...foto];
      if (html !== page) files.push({ path: b.f, text: html }, { path: 'main.js', text: S.updateIndex(mainJs, { [b.f]: html }) });
      if (!files.length) return json({ ok: true, html, invariato: true });
      const nome = nomePagina(html, b.f);
      const c = await G.commit(files, `Pagina "${nome}": ${[b.testi && Object.keys(b.testi).length && 'testi', b.seo && 'titolo/descrizione', foto.length && 'foto', b.ripetibili && b.ripetibili.length && 'blocchi'].filter(Boolean).join(', ') || 'modifiche'}`);
      return json({ ok: true, html, sha: c.sha, mancanti: r.missing });
    }
    if (route === 'blob' && m === 'POST') {
      const { base64 } = await req.json();
      if (!base64 || base64.length > 5_800_000) return fail('File troppo grande: massimo 4 MB.', 413);
      return json({ sha: await G.createBlob(base64) });
    }

    // --- prodotti ---
    if (route === 'prodotti' && m === 'GET') return json(JSON.parse(await G.readText('content/prodotti.json')));
    if (route === 'prodotti' && m === 'POST') {
      const b = await req.json();
      const prod = JSON.parse(await G.readText('content/prodotti.json'));
      if (!prod[b.page]) return fail('Pagina prodotto non valida');
      const d = b.data || {};
      const clean = {
        titoletto: String(d.titoletto || '').slice(0, 80), titolo: String(d.titolo || '').slice(0, 200),
        introduzione: S.clean(d.introduzione || ''), nota: prod[b.page].nota || '',
        modelli: (d.modelli || []).slice(0, 40).map((x) => ({
          nome: String(x.nome || '').slice(0, 120), tipo: String(x.tipo || '').slice(0, 80), descrizione: S.clean(x.descrizione || ''),
          specifiche: (x.specifiche || []).slice(0, 20).map((r) => [String(r[0] || '').slice(0, 60), String(r[1] || '').slice(0, 120)]),
          foto: FILE.test(x.foto || '') ? x.foto : '', pdf: FILE.test(x.pdf || '') ? x.pdf : '', anteprima: FILE.test(x.anteprima || '') ? x.anteprima : '',
        })).filter((x) => x.nome),
      };
      prod[b.page] = clean;
      const { [b.page]: page, 'main.js': mainJs } = await G.readMany([b.page, 'main.js']);
      const html = S.applyModels(page, clean);
      const c = await G.commit([
        ...checkFiles(b.files),
        { path: 'content/prodotti.json', text: JSON.stringify(prod, null, 1) + '\n' },
        { path: b.page, text: html },
        { path: 'main.js', text: S.updateIndex(mainJs, { [b.page]: html }) },
      ], `Prodotti "${nomePagina(html, b.page)}": ${clean.modelli.length} modelli`);
      return json({ ok: true, sha: c.sha, data: clean });
    }

    // --- impostazioni ---
    if (route === 'impostazioni' && m === 'GET') return json(JSON.parse(await G.readText('content/impostazioni.json')));
    if (route === 'impostazioni' && m === 'POST') {
      const n = (await req.json()).data || {};
      const o = JSON.parse(await G.readText('content/impostazioni.json'));
      const ora = (v) => (Array.isArray(v) && v.length === 2 && v.every((h) => /^\d{1,2}:\d{2}$/.test(h)) ? v : null);
      const nuovo = { ...o };
      for (const k of ['telefono', 'cellulare', 'email', 'via', 'civico', 'cap', 'comune', 'provincia', 'ragione_sociale', 'piva']) {
        const v = String(n[k] ?? '').trim();
        if (!v) return fail('Compila tutti i campi: manca "' + k.replace('_', ' ') + '".');
        if (/[<>"]/.test(v)) return fail('Caratteri non ammessi in "' + k + '".');
        nuovo[k] = v;
      }
      if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(nuovo.email)) return fail('Email non valida.');
      if (!/^\+?[\d\s]{6,}$/.test(nuovo.telefono) || !/^\+?[\d\s]{6,}$/.test(nuovo.cellulare)) return fail('Numero di telefono non valido.');
      nuovo.ga_id = String(n.ga_id || '').trim().toUpperCase();
      if (nuovo.ga_id && !/^G-[A-Z0-9]{4,}$/.test(nuovo.ga_id)) return fail('L’ID di Google Analytics deve iniziare con G- (es. G-AB12CD34EF).');
      nuovo.orari = { feriali: ora(n.orari && n.orari.feriali), sabato: ora(n.orari && n.orari.sabato), domenica: ora(n.orari && n.orari.domenica) };
      const paths = [...(await G.listHtml()), 'main.js'];
      const files = await G.readMany(paths);
      const changed = [];
      for (const p of paths) {
        const t = S.applySettings(files[p], o, nuovo, p === 'main.js');
        if (t !== files[p]) changed.push({ path: p, text: t });
      }
      const c = await G.commit([...changed, { path: 'content/impostazioni.json', text: JSON.stringify(nuovo, null, 1) + '\n' }], 'Impostazioni: contatti, orari e dati aziendali');
      return json({ ok: true, sha: c.sha, pagine: changed.length, data: nuovo });
    }

    // --- richieste ---
    if (route === 'richieste' && m === 'GET') return json(await richieste());
    if (route === 'allegato' && m === 'GET') {
      const k = url.searchParams.get('k') || '';
      if (!/^[a-f0-9]{24}\/\d{1,2}$/.test(k)) return fail('Allegato non valido');
      const f = await getStore('pannello').getWithMetadata('allegato/' + k, { type: 'arrayBuffer' });
      if (!f) return fail('Allegato non trovato', 404);
      const tipo = /^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/.test(f.metadata.tipo || '') ? f.metadata.tipo : 'application/octet-stream';
      const nome = String(f.metadata.nome || 'allegato').replace(/[^\w.\- ]/g, '_');
      return new Response(f.data, { headers: { 'Content-Type': tipo, 'Content-Disposition': `${tipo === 'application/octet-stream' ? 'attachment' : 'inline'}; filename="${nome}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox", 'Cache-Control': 'private, no-store' } });
    }
    if (route === 'richieste' && m === 'POST') {
      const b = await req.json();
      if (!/^[a-f0-9]{24}$/.test(b.id || '')) return fail('Richiesta non valida');
      const store = getStore('pannello');
      const stati = (await store.get('richieste', { type: 'json' })) || {};
      stati[b.id] = { stato: ['nuova', 'in lavorazione', 'chiusa'].includes(b.stato) ? b.stato : 'nuova', nota: String(b.nota || '').slice(0, 2000) };
      await store.setJSON('richieste', stati);
      return json({ ok: true });
    }
    if (route === 'richieste' && m === 'DELETE') {
      const id = url.searchParams.get('id') || '';
      if (!/^[a-f0-9]{24}$/.test(id)) return fail('Richiesta non valida');
      const store = getStore('pannello');
      await store.delete('modulo/' + id);
      const { blobs } = await store.list({ prefix: 'allegato/' + id + '/' });
      await Promise.all(blobs.map((b) => store.delete(b.key)));
      const stati = (await store.get('richieste', { type: 'json' })) || {};
      delete stati[id];
      await store.setJSON('richieste', stati);
      return json({ ok: true });
    }

    // --- clienti e manutenzioni ---
    if (route === 'clienti' && m === 'GET') return json((await getStore('pannello').get('clienti', { type: 'json' })) || []);
    if (route === 'clienti' && m === 'POST') {
      const c = cleanCliente((await req.json()).cliente || {});
      if (!c.nome) return fail('Inserisci almeno il nome del cliente.');
      const store = getStore('pannello');
      const list = (await store.get('clienti', { type: 'json' })) || [];
      const i = list.findIndex((x) => x.id === c.id);
      if (i >= 0) list[i] = { ...c, creato: list[i].creato }; else list.push({ ...c, creato: new Date().toISOString() });
      await store.setJSON('clienti', list);
      return json({ ok: true, cliente: list.find((x) => x.id === c.id) });
    }
    if (route === 'clienti' && m === 'DELETE') {
      const id = url.searchParams.get('id') || '';
      const store = getStore('pannello');
      const list = ((await store.get('clienti', { type: 'json' })) || []).filter((x) => x.id !== id);
      await store.setJSON('clienti', list);
      return json({ ok: true });
    }

    // --- risposte già pronte ---
    if (route === 'modelli' && m === 'GET') return json((await getStore('pannello').get('modelli', { type: 'json' })) || MODELLI_BASE);
    if (route === 'modelli' && m === 'POST') {
      const list = ((await req.json()).modelli || []).slice(0, 30).map((x) => ({
        id: String(x.id || crypto.randomUUID()).slice(0, 40), titolo: String(x.titolo || '').slice(0, 80), testo: String(x.testo || '').slice(0, 2000),
      })).filter((x) => x.titolo && x.testo);
      await getStore('pannello').setJSON('modelli', list);
      return json({ ok: true, modelli: list });
    }

    // --- statistiche ---
    if (route === 'statistiche') {
      if (!GA.configured()) return json({ configurato: false });
      const days = [7, 28, 90].includes(+url.searchParams.get('giorni')) ? +url.searchParams.get('giorni') : 28;
      return json({ configurato: true, giorni: days, ...(await GA.report(days)) });
    }

    // --- storico e annulla ---
    if (route === 'storico') return json(await G.history());
    if (route === 'annulla' && m === 'POST') {
      const { sha } = await req.json();
      if (!/^[0-9a-f]{40}$/.test(sha || '')) return fail('Modifica non valida');
      const c = await G.revert(sha);
      return json({ ok: true, sha: c.sha });
    }

    return fail('Non trovato', 404);
  } catch (e) {
    console.error(e);
    return fail(e.message || 'Errore', e.status || 500);
  }
};
