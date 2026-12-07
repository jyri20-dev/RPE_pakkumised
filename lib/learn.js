'use strict';
// Õppimine kasutaja parandustest: pakkumise saatmisel võrreldakse buildOfferi esialgset soovitust (o.soovitus)
// lõpliku pakkumisega ja salvestatakse võrdlus DATA_DIR/opitud.json (üks kirje pakkumise kohta – kordussalvestus kirjutab üle).
// Reeglid: lahenduse (la) ja kliendi kaupa (ning lahenduse kaupa kõigi klientide peale) sama parandus vähemalt 2 korda
// ja enamikul juhtudel (sama lähteväärtuse korral) → buildOffer rakendab selle (public/calc.js applyLearned).
// Tulemused: võidetud ja kaotatud pakkumiste rea 70901 mediaan lahenduse kaupa (vihje redaktoris).
const fs = require('fs');
const path = require('path');
const RC = require('../public/calc.js');

const MIN_N = 2, MAX_REC = 3000;

function makeLearn(dataDir) {
  const FILE = path.join(dataDir, 'opitud.json');
  const read = () => { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return d && typeof d === 'object' && d.pakkumised ? d : { v: 1, pakkumised: {} }; } catch (e) { return { v: 1, pakkumised: {} }; } };
  const write = d => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(d)); fs.renameSync(FILE + '.tmp', FILE); };

  // Salvesta pakkumise parandused; tagastab muudetud väljade arvu või null (soovitust pole)
  function record(o) {
    if (!o || !o.id || !o.soovitus || typeof o.soovitus !== 'object') return null;
    const v = RC.diffSuggestion(o.soovitus, o).filter(c => c.f !== 'la' || (RC.LA.includes(c.from) && RC.LA.includes(c.to)));
    const d = read();
    d.pakkumised[o.id] = { t: new Date().toISOString(), nr: o.nr || '', la: String(o.soovitus.la || ''), kl: RC.klKey(o.soovitus.kl || o.kl), v };
    const ids = Object.keys(d.pakkumised);
    if (ids.length > MAX_REC) ids.sort((a, b) => String(d.pakkumised[a].t).localeCompare(String(d.pakkumised[b].t))).slice(0, ids.length - MAX_REC).forEach(id => delete d.pakkumised[id]);
    write(d);
    return v.filter(c => JSON.stringify(c.from) !== JSON.stringify(c.to)).length;
  }
  function forget(id) { const d = read(); if (d.pakkumised[id]) { delete d.pakkumised[id]; write(d); } }

  // Reeglid kõigi lahenduste ja klientide kohta
  function rules() {
    const recs = Object.values(read().pakkumised);
    const out = [];
    const scopes = new Map(); // "la|kl" → kirjed; kl = '' → kõik kliendid
    for (const r of recs) {
      for (const k of [r.la + '|', r.kl ? r.la + '|' + r.kl : null].filter(Boolean)) { if (!scopes.has(k)) scopes.set(k, []); scopes.get(k).push(r); }
    }
    for (const [sk, list] of scopes) {
      const [la, kl] = [sk.slice(0, sk.indexOf('|')), sk.slice(sk.indexOf('|') + 1)];
      const groups = new Map();
      for (const r of list) for (const c of r.v || []) {
        const gk = [c.f, c.pid || '', c.key || '', JSON.stringify(c.from)].join('|');
        if (!groups.has(gk)) groups.set(gk, { c, total: 0, to: new Map() });
        const g = groups.get(gk); g.total++;
        const tk = JSON.stringify(c.to); const t = g.to.get(tk) || { to: c.to, n: 0, nm: c.nm }; t.n++; g.to.set(tk, t);
      }
      for (const g of groups.values()) {
        const best = [...g.to.values()].sort((a, b) => b.n - a.n)[0];
        if (!best || best.n < MIN_N || best.n * 2 <= g.total || JSON.stringify(best.to) === JSON.stringify(g.c.from)) continue;
        const r = { la, kl, f: g.c.f, from: g.c.from, to: best.to, n: best.n, kokku: g.total };
        if (g.c.pid) r.pid = g.c.pid; if (g.c.key) { r.key = g.c.key; r.nm = best.nm || g.c.nm || ''; }
        out.push(r);
      }
    }
    return out;
  }

  // Võidetud/kaotatud pakkumiste rea 70901 mediaan lahenduse kaupa (praegune pakkumine välja jäetud)
  function outcomes(offers, prices, exceptId) {
    const med = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return Math.round((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) * 100) / 100; };
    const by = {};
    for (const o of offers || []) {
      if (!o || o.id === exceptId || !['voidetud', 'kaotatud'].includes(o.staatus)) continue;
      const rows = Array.isArray(o.kl_rows) ? o.kl_rows : [];
      let v = null;
      const a = rows.find(r => r.auto);
      if (a && a.on !== false && RC.num(a.pp) > 0) v = RC.num(a.pp) * (RC.num(a.q) || 1);
      else { try { const r = RC.calc(o, o.snap && Array.isArray(o.snap.hinnad) && !o.snapLive ? o.snap.hinnad : prices); const x = r.rows.find(y => y.auto && y.on); v = x ? x.s : r.lk; } catch (e) { v = null; } }
      if (!(v > 0)) continue;
      const la = o.la || 'Töömaa tähistus';
      (by[la] = by[la] || { voidetud: [], kaotatud: [] })[o.staatus].push(v);
    }
    const out = {};
    for (const [la, x] of Object.entries(by)) out[la] = { voidetud: { n: x.voidetud.length, mediaan: med(x.voidetud) }, kaotatud: { n: x.kaotatud.length, mediaan: med(x.kaotatud) } };
    return out;
  }

  return { record, forget, rules, outcomes, file: FILE };
}

module.exports = { makeLearn, MIN_N };
