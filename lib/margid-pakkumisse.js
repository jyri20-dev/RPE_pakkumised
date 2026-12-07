'use strict';
// Märgiloendi tulemus → pakkumise read: märgid rendivahenditeks (o.rent), postid/alused lisateenusteks (o.lisa).
// Varem märgiloendist lisatud read (allikas: 'margid') asendatakse, nii et sama skeemi uuesti lisamine ei tekita topelt ridu.
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const CODE = /^[1-8]\d{2}[a-e]?[a-e]?[ksv]?$/i;

const rentPrices = prices => (prices || []).filter(p => p && p.k === 'kuu');
const lisaPrices = prices => (prices || []).filter(p => p && !p.fix && p.k !== 'kuu');

// Hinnakirja rendivahend märgi tähise järgi (684 tõkestustahvel → tok, 686 püsttähis → ptah, muu → mark)
function rentPidFor(code, prices) {
  const ids = new Set(rentPrices(prices).map(p => p.id));
  const c = String(code || '').toLowerCase();
  if (/^684/.test(c) && ids.has('tok')) return 'tok';
  if (/^686/.test(c) && ids.has('ptah')) return 'ptah';
  if (ids.has('mark')) return 'mark';
  const first = rentPrices(prices)[0];
  return first ? first.id : '';
}
// Posti / aluse hinnarida nime järgi (tähispost on teine toode – seda automaatselt ei valita)
function guessLisa(prices, kind) {
  const L = lisaPrices(prices);
  const re = kind === 'post' ? /(^|\s|-)(märgi)?post/i : /vundament|alus|betoon/i;
  const hit = L.find(p => re.test(p.nm) && !/tähispost/i.test(p.nm));
  return hit ? hit.id : '';
}
function labelFor(r) {
  const c = String(r.code).toLowerCase();
  const pre = /^8/.test(c) ? 'Lisatahvel' : /^684/.test(c) ? 'Tõkestustahvel' : /^686/.test(c) ? 'Püsttähis' : 'Liiklusmärk';
  let name = String(r.name || '').replace(/\s*\d{2,3}\s*km\/h\s*$/i, '').trim();
  if (/tundmatu/i.test(name) || name.toLowerCase() === pre.toLowerCase()) name = '';
  const v = String(r.variant || '').trim(); const sp = /^(\d{2,3})(\s+|$)/.exec(v);
  const extra = [sp ? sp[1] + ' km/h' : '', v.replace(/^\d{2,3}\s*/, '').trim()].filter(Boolean).join(', ');
  return `${pre} ${r.code}${name ? ' ' + name : ''}${extra ? ' (' + extra + ')' : ''}`;
}

// o = pakkumine (muudetakse kohapeal); b = { rows, m, asenda, lisad: [{ pid, q, nm }] }
function addSignsToOffer(o, b, prices) {
  b = b || {};
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 500).filter(r => r && typeof r === 'object' && r.use !== false)
    .map(r => ({ code: String(r.code || '').trim().toLowerCase().slice(0, 12), name: String(r.name || '').slice(0, 120), variant: String(r.variant || '').slice(0, 20), count: Math.round(num(r.count)), pid: String(r.pid || '') }))
    .filter(r => CODE.test(r.code) && r.count > 0);
  let m = num(b.m) > 0 ? num(b.m) : num(o.ku) > 0 ? num(o.ku) : 1;
  m = Math.min(60, Math.max(0.5, Math.round(m * 2) / 2));
  const rentIds = new Set(rentPrices(prices).map(p => p.id)), lisaIds = new Set(lisaPrices(prices).map(p => p.id));
  o.rent = Array.isArray(o.rent) ? o.rent : []; o.lisa = Array.isArray(o.lisa) ? o.lisa : [];
  if (b.asenda !== false) { o.rent = o.rent.filter(r => r.allikas !== 'margid'); o.lisa = o.lisa.filter(r => r.allikas !== 'margid'); }
  // sama tähis + variant → üks rida
  const agg = new Map();
  for (const r of rows) { const k = r.code + '|' + r.variant; const a = agg.get(k); if (a) a.count += r.count; else agg.set(k, Object.assign({}, r)); }
  const rent = [];
  for (const r of agg.values()) {
    const pid = rentIds.has(r.pid) ? r.pid : rentPidFor(r.code, prices);
    if (!pid) throw Object.assign(new Error('Hinnakirjas pole ühtegi rendivahendit (€/tk/kuu) – lisa hinnakirja rida „Ajutine liiklusmärk“.'), { code: 400 });
    rent.push({ pid, q: Math.min(500, r.count), m, nm: (labelFor(r) + ' – ' + r.count + ' tk').slice(0, 200), allikas: 'margid' });
  }
  const lisa = [];
  for (const x of (Array.isArray(b.lisad) ? b.lisad : []).slice(0, 10)) {
    if (!x || !lisaIds.has(String(x.pid))) continue;
    const q = Math.round(num(x.q) * 2) / 2; if (!(q > 0)) continue;
    lisa.push({ pid: String(x.pid), q: Math.min(10000, q), nm: (String(x.nm || '').trim() || 'Märgiloendist').slice(0, 120) + ' – ' + q + ' tk', allikas: 'margid' });
  }
  o.rent.push(...rent); o.lisa.push(...lisa);
  if (rent.length) o.margidKontrollitud = false;
  return { rent: rent.length, lisa: lisa.length, marke: rent.reduce((t, r) => t + r.q, 0), m };
}

module.exports = { addSignsToOffer, rentPidFor, guessLisa, labelFor, lisaPrices };
