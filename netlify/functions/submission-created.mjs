// Netlify chiama questa funzione da sola ogni volta che arriva un modulo dal sito
// (Contatti, Preventivo, Assistenza). La richiesta viene salvata nel pannello,
// così non serve nessuna chiave di accesso a Netlify per leggerla.
// Gli allegati (foto, analisi dell'acqua) vengono copiati nel pannello subito,
// perché i link di Netlify ai file non restano validi per sempre.
import { getStore } from '@netlify/blobs';

const MODULI = ['contatti', 'preventivo', 'assistenza'];
const SCARTA = ['ip', 'user_agent', 'referrer', 'bot-field', 'form-name'];
const MAX_FILE = 8 * 1024 * 1024;
const MAX_ALLEGATI = 6;

const isFile = (v) => v && typeof v === 'object' && typeof v.url === 'string';

export default async (req) => {
  let payload;
  try { ({ payload } = await req.json()); } catch { return new Response('ok'); }
  if (!payload || !MODULI.includes(payload.form_name) || !/^[a-f0-9]{24}$/.test(payload.id || '')) return new Response('ok');

  const store = getStore('pannello');
  let n = 0;
  async function salvaFile(f) {
    const nome = String(f.filename || 'allegato').slice(0, 120);
    if (n >= MAX_ALLEGATI || !/^https:\/\//.test(f.url)) return null;
    try {
      const r = await fetch(f.url);
      if (!r.ok) return null;
      const buf = await r.arrayBuffer();
      if (buf.byteLength > MAX_FILE) return null;
      const key = `allegato/${payload.id}/${n++}`;
      await store.set(key, buf, { metadata: { nome, tipo: String(f.type || r.headers.get('content-type') || '').slice(0, 80) } });
      return { filename: nome, url: '/api/allegato?k=' + key.slice('allegato/'.length) };
    } catch { return null; }
  }

  const campi = {};
  for (const [k, v] of Object.entries(payload.data || {}).slice(0, 40)) {
    if (SCARTA.includes(k) || !/^[\w-]{1,40}$/.test(k)) continue;
    const files = Array.isArray(v) ? v.filter(isFile) : isFile(v) ? [v] : [];
    if (files.length) {
      const salvati = (await Promise.all(files.map(salvaFile))).filter(Boolean);
      if (salvati.length) campi[k] = salvati;
      continue;
    }
    if (v && typeof v === 'object') continue;
    campi[k] = String(v ?? '').slice(0, 5000);
  }
  const richiesta = {
    id: payload.id,
    numero: Number(payload.number) || 0,
    modulo: payload.form_name,
    data: payload.created_at || new Date().toISOString(),
    nome: String(payload.name || '').slice(0, 120),
    email: String(payload.email || '').slice(0, 120),
    campi,
  };
  await store.setJSON('modulo/' + payload.id, richiesta);
  return new Response('ok');
};
