// Trasformazioni delle pagine del sito usate dal pannello di gestione.
// Lavorano su stringhe HTML: nessuna dipendenza, testabili in locale.

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escT = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- pulizia dell'HTML scritto nel pannello ----------
const ALLOWED = { b: [], strong: [], i: [], em: [], br: [], a: ['href', 'target', 'rel'], span: ['class', 'data-to'] };
export function clean(html) {
  let s = String(html ?? '');
  s = s.replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*?<\/\1>/gi, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (m, tag, attrs) => {
    tag = tag.toLowerCase();
    if (tag === 'div' || tag === 'p') return m.startsWith('</') ? '' : '<br>';
    if (!(tag in ALLOWED)) return '';
    if (m.startsWith('</')) return tag === 'br' ? '' : `</${tag}>`;
    const keep = [];
    for (const [, name, , v1, v2] of attrs.matchAll(/([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      const n = name.toLowerCase(), v = v1 ?? v2 ?? '';
      if (!ALLOWED[tag].includes(n)) continue;
      if (n === 'href' && !/^(https?:|mailto:|tel:|#|[a-z0-9-]+\.html|\/|\.\/)/i.test(v.trim())) continue;
      keep.push(`${n}="${esc(v)}"`);
    }
    return `<${tag}${keep.length ? ' ' + keep.join(' ') : ''}>`;
  });
  s = s.replace(/&nbsp;/g, ' ').replace(/(<br>\s*)+$/g, '').replace(/^(\s*<br>)+/g, '');
  return s.trim();
}

// ---------- testi marcati con data-k ----------
function findElement(html, attr, key) {
  const open = new RegExp(`<([a-zA-Z0-9]+)\\b[^>]*\\s${attr}="${reEsc(key)}"[^>]*>`).exec(html);
  if (!open) return null;
  const tag = open[1];
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = open.index;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    if (m[1]) { if (--depth === 0) return { start: open.index, innerStart: open.index + open[0].length, innerEnd: m.index, end: m.index + m[0].length }; }
    else depth++;
  }
  return null;
}

export function applyTexts(html, testi) {
  const missing = [];
  for (const [k, v] of Object.entries(testi || {})) {
    const el = findElement(html, 'data-k', k);
    if (!el) { missing.push(k); continue; }
    html = html.slice(0, el.innerStart) + clean(v) + html.slice(el.innerEnd);
  }
  return { html, missing };
}

// duplica / elimina blocchi ripetibili (domande FAQ, voci a spunta)
export function applyRepeat(html, ops) {
  for (const op of ops || []) {
    const el = findElement(html, 'data-r', op.r);
    if (!el) continue;
    if (op.op === 'del') { html = html.slice(0, el.start) + html.slice(el.end); continue; }
    if (op.op === 'dup') {
      const sfx = op.id || Date.now().toString(36);
      let copy = html.slice(el.start, el.end)
        .replace(/data-k="([^"]+)"/g, (m, k) => `data-k="${k}-${sfx}"`)
        .replace(/data-r="([^"]+)"/g, (m, k) => `data-r="${k}-${sfx}"`)
        .replace(/<details open/, '<details');
      html = html.slice(0, el.end) + copy + html.slice(el.end);
    }
  }
  return html;
}

// titolo e descrizione per Google
export function getSeo(html) {
  const t = /<title>([^<]*)<\/title>/.exec(html);
  const d = /<meta name="description" content="([^"]*)">/.exec(html);
  const un = (s) => (s || '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { title: un(t && t[1]), description: un(d && d[1]) };
}
export function applySeo(html, seo) {
  if (!seo) return html;
  if (seo.title != null) {
    const t = esc(seo.title.trim());
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${t}">`);
  }
  if (seo.description != null) {
    const d = esc(seo.description.trim());
    html = html.replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${d}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${d}">`);
  }
  return html;
}

// ---------- modelli delle pagine prodotto ----------
export function slug(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'file';
}
export function renderModel(m) {
  const dl = (m.specifiche || []).filter((r) => r[0] || r[1]).map(([k, v]) => `<div><dt>${escT(k)}</dt><dd>${escT(v)}</dd></div>`).join('');
  const foto = m.foto ? `<img class="model-img" src="${esc(m.foto)}" alt="${esc(m.nome)}" loading="lazy" decoding="async">` : '';
  const kind = m.tipo ? `<span class="model-kind">${escT(m.tipo)}</span>` : '';
  const desc = m.descrizione ? `<p>${clean(m.descrizione)}</p>` : '';
  let pdf = '';
  if (m.pdf) {
    const thumb = m.anteprima ? `<img src="${esc(m.anteprima)}" alt="" width="72" height="102" loading="lazy">` : '';
    pdf = `<a class="model-pdf" href="${esc(m.pdf)}" target="_blank" rel="noopener" data-scheda="${esc(m.nome)}">${thumb}` +
      `<span><b>Scheda tecnica</b><small>PDF · ${escT(m.nome)}</small></span><svg class="ico" aria-hidden="true"><use href="#i-doc"/></svg></a>`;
  }
  return `<article class="model">${foto}${kind}<h3>${escT(m.nome)}</h3>${desc}${dl ? `<dl class="model-spec">${dl}</dl>` : ''}${pdf}</article>`;
}
export function renderModels(d) {
  if (!d || !(d.modelli || []).length) return '';
  const intro = d.introduzione ? `<p>${clean(d.introduzione)}</p>` : '';
  return `<section class="pad mist"><div class="wrap"><div class="sec-head"><span class="eyebrow">${escT(d.titoletto)}</span>` +
    `<h2>${escT(d.titolo)}</h2>${intro}</div><div class="models">${d.modelli.map(renderModel).join('')}</div>${d.nota || ''}</div></section>`;
}
export function applyModels(html, d) {
  const a = html.indexOf('<!--modelli:start-->'), b = html.indexOf('<!--modelli:end-->');
  if (a < 0 || b < 0) throw new Error('Questa pagina non ha lo spazio per i modelli');
  return html.slice(0, a + 20) + renderModels(d) + html.slice(b);
}

// ---------- impostazioni: contatti, indirizzo, orari, dati azienda ----------
const digits = (s) => String(s).replace(/[^\d]/g, '');
const noPrefix = (s) => String(s).replace(/^\+39\s*/, '');
const pad = (h) => (/^\d:/.test(h) ? '0' + h : h);

export function orariLines(o) {
  const l = [`Lunedì – venerdì: ${o.feriali ? o.feriali.join(' – ') : 'chiuso'}`];
  if (!o.sabato && !o.domenica) l.push('Sabato e domenica: chiuso');
  else {
    l.push(`Sabato: ${o.sabato ? o.sabato.join(' – ') : 'chiuso'}`);
    l.push(`Domenica: ${o.domenica ? o.domenica.join(' – ') : 'chiuso'}`);
  }
  return l;
}
export function orariJsonLd(o) {
  const spec = [];
  if (o.feriali) spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: pad(o.feriali[0]), closes: pad(o.feriali[1]) });
  if (o.sabato) spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Saturday'], opens: pad(o.sabato[0]), closes: pad(o.sabato[1]) });
  if (o.domenica) spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday'], opens: pad(o.domenica[0]), closes: pad(o.domenica[1]) });
  return JSON.stringify(spec).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/\},\{/g, '}, {');
}

function addressVariants(s) {
  const q = (t) => encodeURIComponent(t).replace(/%20/g, '+');
  return [
    `${s.via}, ${s.civico} – ${s.cap} ${s.comune} (${s.provincia})`,
    `${s.via}, ${s.civico}<br>${s.cap} ${s.comune} (${s.provincia})`,
    `${s.via}, ${s.civico} ${s.cap} ${s.comune} (${s.provincia})`,
    `${s.via}, ${s.civico} – ${s.comune} (${s.provincia})`,
    `${s.via}, ${s.civico} a ${s.comune} (${s.provincia})`,
    `${s.via} ${s.civico}, ${s.cap} ${s.comune} (${s.provincia})`,
    `${s.via} ${s.civico}, ${s.comune} (${s.provincia})`,
    `${s.via} ${s.civico}, ${s.comune}'`,
    q(`${s.via} ${s.civico} ${s.cap} ${s.comune} ${s.provincia}`),
    q(`${s.via} ${s.civico}`) + ',+' + q(`${s.cap} ${s.comune} ${s.provincia}`),
    `"streetAddress": "${s.via}, ${s.civico}", "postalCode": "${s.cap}", "addressLocality": "${s.comune}", "addressRegion": "${s.provincia}"`,
    `${s.via}, ${s.civico}`,
  ];
}

// coppie [vecchio, nuovo] da sostituire in tutti i file
export function settingPairs(o, n) {
  const pairs = [];
  const add = (a, b) => { if (a && b != null && a !== b) pairs.push([a, b]); };
  if (o.telefono !== n.telefono) {
    add(o.telefono, n.telefono); add(noPrefix(o.telefono), noPrefix(n.telefono)); add(digits(o.telefono), digits(n.telefono));
  }
  if (o.cellulare !== n.cellulare) {
    add(o.cellulare, n.cellulare); add(noPrefix(o.cellulare), noPrefix(n.cellulare)); add(digits(o.cellulare), digits(n.cellulare));
  }
  add(o.email, n.email);
  if (['via', 'civico', 'cap', 'comune', 'provincia'].some((k) => o[k] !== n[k])) {
    const ov = addressVariants(o), nv = addressVariants(n);
    ov.forEach((v, i) => add(v, nv[i]));
  }
  add(o.ragione_sociale, n.ragione_sociale);
  if (o.piva !== n.piva) { add('IT' + o.piva, 'IT' + n.piva); add(o.piva, n.piva); }
  if (JSON.stringify(o.orari) !== JSON.stringify(n.orari)) {
    add(orariLines(o.orari).join('<br>'), orariLines(n.orari).join('<br>'));
    add(orariLines(o.orari).join(' '), orariLines(n.orari).join(' '));
  }
  return pairs;
}

export function applySettings(text, o, n, isMainJs) {
  let out = text;
  for (const [a, b] of settingPairs(o, n)) out = out.split(a).join(b);
  if (JSON.stringify(o.orari) !== JSON.stringify(n.orari))
    out = out.replace(/"openingHoursSpecification": \[(?:\{[^{}]*\}(?:, ?)?)*\]/g, `"openingHoursSpecification": ${orariJsonLd(n.orari)}`);
  if (isMainJs && o.ga_id !== n.ga_id) out = out.replace(/var GA_ID='[^']*';/, `var GA_ID='${String(n.ga_id || '').replace(/[^A-Z0-9-]/gi, '')}';`);
  return out;
}

// ---------- indice della ricerca interna (in main.js) ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', egrave: 'è', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', eacute: 'é' };
const unent = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] ?? m));
export function pageText(html) {
  const a = html.indexOf('<main id="main">'), b = html.indexOf('</main>');
  let sec = html.slice(a, b).replace(/<(svg|script|style)[^>]*>[\s\S]*?<\/\1>/g, '');
  return unent(sec.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
}
export function updateIndex(mainJs, pages) {
  const m = /var IDX=(\[[\s\S]*?\]);\n/.exec(mainJs);
  if (!m) return mainJs;
  const idx = JSON.parse(m[1]);
  for (const e of idx) if (pages[e.u]) e.x = pageText(pages[e.u]);
  return mainJs.slice(0, m.index) + 'var IDX=' + JSON.stringify(idx) + ';\n' + mainJs.slice(m.index + m[0].length);
}
