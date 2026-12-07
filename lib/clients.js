'use strict';
// Kliendid (DATA_DIR/kliendid.json): koostatakse ja täiendatakse pakkumistest (klient, kontaktisik, e-post,
// telefon, registrikood). Pakkumistest täidetakse ainult puuduvad väljad – käsitsi muudetut üle ei kirjutata.
// Sama klient eri kirjapildis („INF Infra OÜ“ / „INF INFRA OÜ“) on üks klient; ühendatud nimed jäävad
// aliasteks, et ka vanad pakkumised selle kliendi alla läheksid.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LEGAL = /\b(oü|ou|osaühing|as|aktsiaselts|mtü|sa|sihtasutus|fie|tü|uü|ltd|llc|oy|ab|sia|uab|gmbh)\b/g;
// Täpne võti: suur- ja väiketäht, tühikud ja kirjavahemärgid ei loe
const keyOf = s => String(s || '').toLowerCase().normalize('NFC').replace(/["'„“”«»]/g, '').replace(/[.,;:()\-–—/&+]+/g, ' ').replace(/\s+/g, ' ').trim();
// Tuumvõti duplikaatide soovitamiseks: ilma õigusliku vormita (OÜ, AS …)
const coreOf = s => keyOf(s).replace(LEGAL, ' ').replace(/\s+/g, ' ').trim();
const clean = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const REG_RE = /(?:reg(?:istri)?\.?\s*(?:kood|nr|number)|registrikood|äriregistri\s+kood)\s*[:.]?\s*(\d{8})\b/gi;
// Registrikood kirjast: ainult siis, kui see on üheselt üks (oma firma koodi ei võeta)
function regFromText(text, own) {
  const codes = [...new Set([...String(text || '').matchAll(REG_RE)].map(m => m[1]))].filter(c => !(own || []).includes(c));
  return codes.length === 1 ? codes[0] : '';
}
const WON = 'voidetud', LOST = 'kaotatud';

function makeClients(dataDir, opt) {
  opt = opt || {};
  const file = path.join(dataDir, 'kliendid.json');
  const read = () => { try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(d.kliendid) ? d : { kliendid: [] }; } catch (e) { return { kliendid: [] }; } };
  const write = d => { const tmp = file + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(d, null, 2)); fs.renameSync(tmp, file); };
  const newId = () => crypto.randomBytes(5).toString('hex');
  const index = list => { const m = new Map(); for (const c of list) for (const n of [c.nimi, ...(c.aliased || [])]) { const k = keyOf(n); if (k && !m.has(k)) m.set(k, c); } return m; };

  // Pakkumiste põhjal: uued kliendid ja puuduvad kontaktid (vanemad pakkumised enne, uuemad täiendavad)
  function sync(offers, ownRegs) {
    const d = read(); let changed = false;
    const idx = index(d.kliendid);
    const sorted = (offers || []).filter(o => o && clean(o.kl)).slice().sort((a, b) => String(a.created || a.updated || '').localeCompare(String(b.created || b.updated || '')));
    for (const o of sorted) {
      const k = keyOf(o.kl); let c = idx.get(k);
      if (!c) { c = { id: newId(), nimi: clean(o.kl, 120), aliased: [], ki: '', email: '', tel: '', regkood: '', kontaktid: [], markus: '', loodud: new Date().toISOString() }; d.kliendid.push(c); idx.set(k, c); changed = true; }
      // sama kliendi teine kirjapilt → alias
      if (clean(o.kl) !== c.nimi && !(c.aliased || []).includes(clean(o.kl, 120))) { c.aliased = [...(c.aliased || []), clean(o.kl, 120)]; changed = true; }
      const reg = clean(o.regkood, 20) || (o.allikas && regFromText(o.allikas.kiri, ownRegs)) || '';
      const fill = (f, v) => { if (v && !c[f]) { c[f] = v; changed = true; } };
      fill('ki', clean(o.ki, 120)); fill('email', clean(o.email, 200)); fill('tel', clean(o.tel, 40)); fill('regkood', /^\d{8}$/.test(reg) ? reg : '');
      // kõik kontaktisikud (ki/e-post/tel) – uus isik lisatakse listi
      if (clean(o.ki) || clean(o.email)) {
        c.kontaktid = c.kontaktid || [];
        const same = c.kontaktid.find(x => (x.email && clean(o.email) && x.email.toLowerCase() === clean(o.email).toLowerCase()) || (x.ki && clean(o.ki) && x.ki.toLowerCase() === clean(o.ki).toLowerCase()));
        if (!same) { c.kontaktid.push({ ki: clean(o.ki, 120), email: clean(o.email, 200), tel: clean(o.tel, 40) }); changed = true; }
        else for (const f of ['ki', 'email', 'tel']) if (!same[f] && clean(o[f])) { same[f] = clean(o[f], 200); changed = true; }
        if (c.kontaktid.length > 30) c.kontaktid = c.kontaktid.slice(-30);
      }
    }
    if (changed) write(d);
    return d.kliendid;
  }

  // Statistika pakkumistest (pole failis – arvutatakse alati uuesti)
  function withStats(list, offers) {
    const idx = index(list);
    const st = new Map(list.map(c => [c.id, { pakkumisi: 0, voidetud: 0, kaotatud: 0, saadetud: 0, summa_voidetud: 0, viimane: null }]));
    for (const o of offers || []) {
      const c = idx.get(keyOf(o.kl)); if (!c) continue;
      const s = st.get(c.id); s.pakkumisi++;
      if (o.staatus === WON) { s.voidetud++; s.summa_voidetud += +o.summa || 0; } else if (o.staatus === LOST) s.kaotatud++; else if (o.staatus === 'saadetud') s.saadetud++;
      const t = String(o.kuupaev || o.created || o.updated || '');
      if (!s.viimane || t > s.viimane.aeg) s.viimane = { id: o.id, nr: o.nr, nm: o.nm, aeg: t.slice(0, 10), staatus: o.staatus };
    }
    return list.map(c => { const s = st.get(c.id); const dec = s.voidetud + s.kaotatud; return Object.assign({}, c, s, { voiduprotsent: dec ? Math.round(s.voidetud / dec * 100) : null }); });
  }

  // Võimalikud duplikaadid: sama tuumnimi (ilma OÜ/AS-ita) või üks nimi sisaldab teist
  function duplicates(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = coreOf(list[i].nimi), b = coreOf(list[j].nimi);
      if (!a || !b) continue;
      if (a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b + ' ') || b.startsWith(a + ' ')))) out.push([list[i].id, list[j].id]);
    }
    return out.slice(0, 50);
  }

  function find(name) { const k = keyOf(name); if (!k) return null; return index(read().kliendid).get(k) || null; }
  function get(id) { return read().kliendid.find(c => c.id === id) || null; }
  function update(id, b) {
    const d = read(); const c = d.kliendid.find(x => x.id === id); if (!c) return null;
    if (b.nimi !== undefined && clean(b.nimi)) {
      const nn = clean(b.nimi, 120);
      const other = index(d.kliendid.filter(x => x.id !== id)).get(keyOf(nn));
      if (other) { const e = new Error(`Nimi „${nn}“ on juba kliendil „${other.nimi}“ – kasuta ühendamist.`); e.code = 409; throw e; }
      // vana nimi jääb aliaseks (vanad pakkumised)
      if (nn !== c.nimi && !(c.aliased || []).includes(c.nimi)) c.aliased = [...(c.aliased || []), c.nimi];
      c.nimi = nn; c.aliased = (c.aliased || []).filter(a => a !== nn);
    }
    for (const f of ['ki', 'email', 'tel', 'markus']) if (b[f] !== undefined) c[f] = clean(b[f], f === 'markus' ? 1000 : 200);
    if (b.regkood !== undefined) { const r = clean(b.regkood, 20); if (r && !/^\d{8}$/.test(r)) { const e = new Error('Registrikood on 8 numbrit'); e.code = 400; throw e; } c.regkood = r; }
    c.muudetud = new Date().toISOString();
    write(d); return c;
  }
  // Ühendamine: from → into (nimed aliasteks, kontaktid kokku, puuduvad väljad täidetakse)
  function merge(fromId, intoId) {
    if (fromId === intoId) { const e = new Error('Sama klient'); e.code = 400; throw e; }
    const d = read(); const a = d.kliendid.find(x => x.id === fromId), b = d.kliendid.find(x => x.id === intoId);
    if (!a || !b) { const e = new Error('Klienti ei leitud'); e.code = 404; throw e; }
    b.aliased = [...new Set([...(b.aliased || []), a.nimi, ...(a.aliased || [])])].filter(n => n !== b.nimi);
    for (const f of ['ki', 'email', 'tel', 'regkood']) if (!b[f] && a[f]) b[f] = a[f];
    b.markus = [b.markus, a.markus].filter(Boolean).join('\n').slice(0, 1000);
    b.kontaktid = [...(b.kontaktid || [])]; for (const k of a.kontaktid || []) if (!b.kontaktid.some(x => (x.email && x.email === k.email) || (x.ki && x.ki === k.ki))) b.kontaktid.push(k);
    b.muudetud = new Date().toISOString();
    d.kliendid = d.kliendid.filter(x => x.id !== fromId);
    write(d); return b;
  }
  function remove(id) { const d = read(); const n = d.kliendid.length; d.kliendid = d.kliendid.filter(x => x.id !== id); if (d.kliendid.length !== n) write(d); return d.kliendid.length !== n; }
  return { sync, withStats, duplicates, find, get, update, merge, remove, list: () => read().kliendid, file };
}

module.exports = { makeClients, keyOf, coreOf, regFromText };
