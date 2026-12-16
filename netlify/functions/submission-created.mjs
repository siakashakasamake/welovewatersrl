// Netlify chiama questa funzione da sola ogni volta che arriva un modulo dal sito
// (Contatti, Preventivo, Assistenza). La richiesta viene salvata nel pannello,
// così non serve nessuna chiave di accesso a Netlify per leggerla.
import { getStore } from '@netlify/blobs';

const MODULI = ['contatti', 'preventivo', 'assistenza'];
const SCARTA = ['ip', 'user_agent', 'referrer', 'bot-field', 'form-name'];

export default async (req) => {
  let payload;
  try { ({ payload } = await req.json()); } catch { return new Response('ok'); }
  if (!payload || !MODULI.includes(payload.form_name) || !/^[a-f0-9]{24}$/.test(payload.id || '')) return new Response('ok');

  const campi = {};
  for (const [k, v] of Object.entries(payload.data || {}).slice(0, 40)) {
    if (SCARTA.includes(k) || !/^[\w-]{1,40}$/.test(k)) continue;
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
  await getStore('pannello').setJSON('modulo/' + payload.id, richiesta);
  return new Response('ok');
};
