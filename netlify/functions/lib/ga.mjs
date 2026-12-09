// Statistiche da Google Analytics 4 (Data API) con un account di servizio.
import crypto from 'node:crypto';

let cached = { token: null, exp: 0 };

async function accessToken() {
  if (cached.token && cached.exp > Date.now() + 60000) return cached.token;
  const email = process.env.GA_CLIENT_EMAIL;
  const key = (process.env.GA_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: email, scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error('Google: accesso non riuscito (' + (d.error_description || d.error) + ')'), { status: 502 });
  cached = { token: d.access_token, exp: Date.now() + d.expires_in * 1000 };
  return cached.token;
}

export const configured = () => !!(process.env.GA_PROPERTY_ID && process.env.GA_CLIENT_EMAIL && process.env.GA_PRIVATE_KEY);

const EVENTI = ['click_telefono', 'click_whatsapp', 'click_email', 'generate_lead', 'download_scheda'];

export async function report(days) {
  const token = await accessToken();
  const range = [{ startDate: `${days}daysAgo`, endDate: 'today' }];
  const prev = [{ startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }];
  const body = {
    requests: [
      { dateRanges: range, dimensions: [{ name: 'date' }], metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }], orderBys: [{ dimension: { dimensionName: 'date' } }] },
      { dateRanges: range, dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }], orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }], limit: 100 },
      { dateRanges: range, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: EVENTI } } } },
      { dateRanges: range, dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 8 },
      { dateRanges: prev, metrics: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'screenPageViews' }] },
    ],
  };
  const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA_PROPERTY_ID}:batchRunReports`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error('Google Analytics: ' + ((d.error && d.error.message) || r.status)), { status: 502 });
  // sezioni viste dentro le pagine: serve la dimensione personalizzata "section_name" registrata in GA4
  let sezioni = null, sezioniErrore = '';
  try {
    const rs = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${process.env.GA_PROPERTY_ID}:runReport`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateRanges: range, dimensions: [{ name: 'pagePath' }, { name: 'customEvent:section_name' }], metrics: [{ name: 'eventCount' }],
        dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'view_section' } } },
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: 1000,
      }),
    });
    const ds = await rs.json();
    if (rs.ok) sezioni = (ds.rows || []).map((x) => ({ pagina: x.dimensionValues[0].value, sezione: x.dimensionValues[1].value, viste: +x.metricValues[0].value }))
      .filter((x) => x.sezione && x.sezione !== '(not set)');
    else sezioniErrore = (ds.error && ds.error.message) || String(rs.status);
  } catch (e) { sezioniErrore = e.message; }
  const rows = (rep) => (rep.rows || []).map((x) => ({ d: (x.dimensionValues || []).map((v) => v.value), m: x.metricValues.map((v) => +v.value) }));
  const [giorni, pagine, eventi, canali, prima] = d.reports.map(rows);
  return {
    giorni: giorni.map((x) => ({ data: x.d[0], utenti: x.m[0], sessioni: x.m[1], viste: x.m[2] })),
    pagine: pagine.map((x) => ({ pagina: x.d[0], viste: x.m[0] })),
    eventi: Object.fromEntries(eventi.map((x) => [x.d[0], x.m[0]])),
    canali: canali.map((x) => ({ canale: x.d[0], sessioni: x.m[0] })),
    sezioni, sezioniErrore,
    precedente: prima[0] ? { utenti: prima[0].m[0], sessioni: prima[0].m[1], viste: prima[0].m[2] } : null,
  };
}
