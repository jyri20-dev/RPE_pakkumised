'use strict';
// Pakkumiste statistika: kuude kaupa staatuste järgi, võiduprotsent kliendi ja lahenduse kaupa,
// rea 70901 keskmine hind rendikuu kohta, võidetud/kaotatud kogusumma. Sõltuvusteta puhas funktsioon.
const { keyOf } = require('./clients');

const STATUSES = ['mustand', 'saadetud', 'voidetud', 'kaotatud'];
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const r2 = v => Math.round(v * 100) / 100;
// Pakkumise kuupäev statistikas: pakkumise kuupäev → loodud → muudetud
const dateOf = o => String(o.kuupaev || o.created || o.updated || '').slice(0, 10);
// Rea 70901 (automaatne rida) summa; vanadel pakkumistel kogusumma
function row70901(o) {
  const a = (Array.isArray(o.kl_rows) ? o.kl_rows : []).find(r => r && r.auto);
  if (a && a.on !== false && num(a.pp)) return num(a.pp) * (num(a.q) > 0 ? num(a.q) : 1);
  return num(o.summa);
}
// Rendikuud: pikim rendirida, puudumisel ehituse kestus
function rentMonths(o) {
  const m = Math.max(0, ...(Array.isArray(o.rent) ? o.rent : []).map(r => num(r && r.m)));
  return m || num(o.ku);
}
function monthsBetween(a, b) {
  const out = []; if (!a || !b || a > b) return out;
  let [y, m] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number);
  while ((y < y2 || (y === y2 && m <= m2)) && out.length < 240) { out.push(`${y}-${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; y++; } }
  return out;
}

// opt: { from: 'YYYY-MM' | 'YYYY-MM-DD', to: …, clientName: key → kuvatav nimi }
function computeStats(offers, opt) {
  opt = opt || {};
  const from = String(opt.from || '').slice(0, 7), to = String(opt.to || '').slice(0, 7);
  const list = (offers || []).filter(o => o && dateOf(o)).filter(o => { const m = dateOf(o).slice(0, 7); return (!from || m >= from) && (!to || m <= to); });
  const byMonth = new Map();
  const blank = () => ({ mustand: 0, saadetud: 0, voidetud: 0, kaotatud: 0, kokku: 0, summa: 0, rent_summa: 0, rent_kuud: 0, rent_n: 0 });
  const nameOf = opt.clientName || (k => k);
  const cl = new Map(), la = new Map();
  const tot = { pakkumisi: list.length, voidetud: 0, kaotatud: 0, saadetud: 0, mustand: 0, summa_voidetud: 0, summa_kaotatud: 0, summa_saadetud: 0, rent_summa: 0, rent_kuud: 0 };
  for (const o of list) {
    const st = STATUSES.includes(o.staatus) ? o.staatus : 'mustand';
    const m = dateOf(o).slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, blank());
    const b = byMonth.get(m); b[st]++; b.kokku++; b.summa += num(o.summa);
    tot[st]++; if (st !== 'mustand') tot['summa_' + st] += num(o.summa);
    // 70901 rendikuu kohta (ainult pakkumised, millel on rendikuud ja summa)
    const rk = rentMonths(o), v = row70901(o);
    if (rk > 0 && v > 0) { b.rent_summa += v; b.rent_kuud += rk; b.rent_n++; tot.rent_summa += v; tot.rent_kuud += rk; }
    const add = (map, key, label) => { if (!key) return; if (!map.has(key)) map.set(key, { nimi: label, pakkumisi: 0, voidetud: 0, kaotatud: 0, summa_voidetud: 0 }); const x = map.get(key); x.pakkumisi++; if (st === 'voidetud') { x.voidetud++; x.summa_voidetud += num(o.summa); } if (st === 'kaotatud') x.kaotatud++; };
    const ck = keyOf(o.kl); add(cl, ck ? nameOf(ck, o.kl) : '', ck ? nameOf(ck, o.kl) : '');
    add(la, o.la || 'Määramata', o.la || 'Määramata');
  }
  const rate = x => { const d = x.voidetud + x.kaotatud; return d ? Math.round(x.voidetud / d * 100) : null; };
  const keys = [...byMonth.keys()].sort();
  const months = monthsBetween(from || keys[0], to || keys[keys.length - 1]);
  const kuud = months.map(m => { const b = byMonth.get(m) || blank(); return { kuu: m, mustand: b.mustand, saadetud: b.saadetud, voidetud: b.voidetud, kaotatud: b.kaotatud, kokku: b.kokku, summa: r2(b.summa), rent_kuus: b.rent_kuud ? r2(b.rent_summa / b.rent_kuud) : null, rent_n: b.rent_n }; });
  const fin = map => [...map.values()].map(x => Object.assign(x, { summa_voidetud: r2(x.summa_voidetud), voiduprotsent: rate(x) })).sort((a, b) => b.pakkumisi - a.pakkumisi || a.nimi.localeCompare(b.nimi));
  return {
    vahemik: { from: from || (keys[0] || ''), to: to || (keys[keys.length - 1] || '') },
    kokku: Object.assign({}, tot, { summa_voidetud: r2(tot.summa_voidetud), summa_kaotatud: r2(tot.summa_kaotatud), summa_saadetud: r2(tot.summa_saadetud), voiduprotsent: rate(tot), rent_kuus: tot.rent_kuud ? r2(tot.rent_summa / tot.rent_kuud) : null }),
    kuud, kliendid: fin(cl), lahendused: fin(la)
  };
}

module.exports = { computeStats, row70901, rentMonths, monthsBetween, dateOf };
