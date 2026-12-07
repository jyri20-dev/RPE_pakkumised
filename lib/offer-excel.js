'use strict';
// Pakkumine RPE Exceli hinnapakkumise põhjal (sama põhi, mis Märgiloendi „Exceli hinnapakkumine“).
// Kaks kuju:
//   kl    – kliendi kululoendi read (nagu kaaskirja tabelis)
//   lahti – rida 70901 lahti kirjutatud: iga rendivahend, projekt, kooskõlastus, tahvlid,
//           lisateenused, töö ja transport eraldi real. Riskivaru on ridade hinnas sees (eraldi rida pole).
const RC = require('../public/calc.js');
const { buildQuote } = require('./quote');

const r2 = v => Math.round((+v || 0) * 100) / 100;
const num = RC.num;
const fmtDate = d => { const x = d instanceof Date ? d : new Date(d); return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}`; };
const kuud = m => `${RC.fmtN(m)} ${num(m) === 1 ? 'kuu' : 'kuud'}`;

function klItems(r) {
  return r.rows.filter(x => x.on).map(x => ({ kood: String(x.art || ''), teenus: String(x.nm || ''), mood: String(x.u || ''), materjal: '', kogus: x.auto && !(num(x.q) > 0) ? 1 : num(x.q), hind: r2(x.pp) }));
}

function expandedItems(o, r, prices) {
  const P = id => prices.find(p => p.id === id) || { nm: id, p: 0 };
  const pp = id => num(P(id).p);
  const f = 1 + num(o.mk) / 100;           // riskivaru ridade hinnas
  const out = [];
  for (const x of Array.isArray(o.rent) ? o.rent : []) {
    const q = num(x.q), m = num(x.m); if (!(q > 0) || !(m > 0)) continue;
    out.push({ kood: '', teenus: `${String(x.nm || P(x.pid).nm).trim()} – rent ${kuud(m)}`, mood: 'tk', materjal: '', kogus: q, hind: r2(RC.rowPrice(x, prices) * m * f) });
  }
  if (o.lkp) out.push({ kood: '', teenus: P('lkp').nm, mood: 'kompl', materjal: '', kogus: 1, hind: r2(pp('lkp') * f) });
  if (o.koo) out.push({ kood: '', teenus: P('koo').nm, mood: 'kompl', materjal: '', kogus: 1, hind: r2(pp('koo') * f) });
  if (num(o.it) > 0) out.push({ kood: '595a', teenus: P('info').nm, mood: 'tk', materjal: '', kogus: num(o.it), hind: r2(pp('info') * f) });
  for (const x of Array.isArray(o.lisa) ? o.lisa : []) {
    if (!(num(x.q) > 0)) continue;
    out.push({ kood: '', teenus: String(x.nm || P(x.pid).nm).trim(), mood: P(x.pid).k || 'tk', materjal: '', kogus: num(x.q), hind: r2(RC.rowPrice(x, prices) * f) });
  }
  const hooldus = r.visits ? `, hooldus- ja kontrollkäigud (${r.visits})` : '';
  const labour = { kood: '', teenus: `Paigaldus, demontaaž${r.et ? ', ümberseadistused' : ''}${hooldus}`, mood: 'kompl', materjal: '', kogus: 1, hind: r2(r.labour * f) };
  if (r.labour > 0) out.push(labour);
  // transport ühe reana: km-hind koos riskivaruga ümardatuna annaks tuhandete km juures eurodes vahe
  if (r.transport > 0) out.push({ kood: '', teenus: `Transport (${r.trips} sõitu, kokku ${RC.fmtN(r2(r.drive))} km)`, mood: 'kompl', materjal: '', kogus: 1, hind: r2(r.transport * f) });
  return { items: out, labour };
}

// Lühikokkuvõte: mida tehakse, mis on hinnas, pikendus, kehtivus (Exceli rida 13 ja PDF)
function summaryLines(o, r, prices, set = {}, today) {
  const P = id => prices.find(p => p.id === id) || { nm: id, p: 0 };
  const lines = [];
  const soov = String(o.soov || '').trim() || RC.requestOf(o.allikas && o.allikas.kiri, o);
  if (soov) lines.push(`Päring: ${soov.replace(/\s+/g, ' ')}`);
  lines.push(`Pakume: ajutine liikluskorraldus – ${RC.solutionText(o)}.`);
  const auto = r.rows.find(x => x.auto && x.on);
  // lisateenused ilma kululoendi ridadega kattuvateta (vanad pakkumised võivad neid sisaldada)
  const oc = JSON.parse(JSON.stringify({ la: o.la, ku: o.ku, sulg: o.sulg, rent: [], lisa: o.lisa || [], kl_rows: o.kl_rows || [] }));
  RC.tidyOffer(oc, prices); const lisaClean = oc.lisa;
  const short = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n), i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c) + '…'; };
  if (auto) {
    const rentM = Math.max(0, ...(o.rent || []).map(x => num(x.m)));
    const eq = RC.equipmentSummary(o.rent, prices);
    const inc = [
      o.lkp || o.koo ? [o.lkp ? 'liikluskorralduse projekt' : '', o.koo ? 'kooskõlastamine' : ''].filter(Boolean).join(' ja ') : '',
      eq ? `vahendite rent${rentM ? ` kuni ${RC.fmtN(rentM)} kuud` : ''} (${eq})` : '',
      `transport, paigaldus${r.et ? ', ümberseadistus' : ''} ja demontaaž`,
      r.visits ? `hooldus- ja kontrollkäigud ${RC.fmtN(o.hk)} korda kuus` : '',
      num(o.it) ? `infotahvlid 595a (${RC.fmtN(o.it)} tk)` : '',
      ...lisaClean.filter(x => num(x.q)).map(x => `${short(x.nm || P(x.pid).nm, 60)} (${RC.fmtN(x.q)} ${P(x.pid).k === 'h' ? 'h' : 'tk'})`)
    ].filter(Boolean);
    lines.push(`Hinnas sisaldub: ${inc.join('; ')}.`);
  }
  if (r.ext > 0) lines.push(`Pikendus: ${RC.eur(r.ext)} iga lisakuu kohta (rent ja hooldus), km-ta.`);
  const valid = num(set.kehtivus) || 30; const d0 = (today || new Date()).toISOString().slice(0, 10);
  lines.push(`Hinnad on eurodes ja käibemaksuta. Pakkumine kehtib ${valid} päeva (kuni ${RC.fmtDate(RC.addDays(d0, valid))}).`);
  return lines;
}

// Tagastab { items, meta } – buildQuote'i sisend
function offerQuoteItems(o, prices, opt = {}) {
  const r = RC.calc(o, prices);
  const mode = opt.read === 'lahti' ? 'lahti' : 'kl';
  let items;
  if (mode === 'kl') items = klItems(r);
  else {
    items = [];
    for (const x of r.rows.filter(z => z.on)) {
      if (!x.auto) { items.push(...klItems({ rows: [x] })); continue; }
      const { items: ex, labour } = expandedItems(o, r, prices);
      // ümardus: lahtikirjutatud read kokku = kululoendi rea summa (vahe paigalduse real)
      const diff = r2(x.s - ex.reduce((t, i) => t + r2(i.kogus * i.hind), 0));
      if (diff && Math.abs(diff) <= 1 && ex.includes(labour)) labour.hind = r2(labour.hind + diff);
      items.push(...ex);
    }
  }
  items = items.filter(i => i.kogus > 0 && (i.kood || i.teenus));
  const objekt = [o.nm, o.rh ? `(RH ${o.rh})` : ''].filter(Boolean).join(' ');
  const meta = {
    draft: !!opt.draft,
    nr: String(o.nr || ''), klient: String(o.kl || ''), regkood: String(o.regkood || ''),
    kontakt: String(o.ki || o.email || ''), kuupaev: fmtDate(opt.date || new Date()), objekt,
    km: opt.km === undefined || opt.km === null || opt.km === '' ? undefined : num(opt.km),
    kokkuvote: opt.kokkuvote === false ? [] : summaryLines(o, r, prices, opt.set || {}, opt.date)
  };
  if (meta.draft) meta.kokkuvote.unshift('MUSTAND · hinnad või kogused vajavad kontrolli.');
  return { items, meta, mode, r };
}

function offerExcel(template, o, prices, opt = {}) {
  const { items, meta } = offerQuoteItems(o, prices, opt);
  if (!items.length) { const e = new Error('Pakkumises pole ühtegi pakutud rida.'); e.code = 400; throw e; }
  return buildQuote(template, items, meta);
}

module.exports = { offerQuoteItems, offerExcel, summaryLines };
