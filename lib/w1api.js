'use strict';
// API: kaugus baasist (/api/kaugus), kliendid (/api/kliendid), statistika (/api/statistika),
// pakkumise versioonid (/api/pakkumised/<id>/versioonid) ja hinnakirja uuendus käivitusel.
// server.js annab ette abifunktsioonid; õiguste kontroll (pakkumised) tehakse server.js-is enne seda.
const fs = require('fs');
const path = require('path');
const { makeGeo, netMsg } = require('./geo');
const { makeClients, keyOf } = require('./clients');
const { computeStats } = require('./stats');
const { makeVersions, onSave, validTs, SNAP_STATES } = require('./versions');
const { migratePrices } = require('./pricemig');

function makeW1(ctx) {
  const { DATA_DIR, PRICES_FILE, SETTINGS_FILE, SEED, readJSON, writeJSON, listOffers, version, fetch: fetchFn } = ctx;
  const geo = makeGeo({ dataDir: DATA_DIR, version, fetch: fetchFn });
  const clients = makeClients(DATA_DIR);
  const versions = makeVersions(DATA_DIR);
  const SEEN = path.join(DATA_DIR, 'hinnakiri-seed.json');

  // Käivitusel: puuduvad vaikimisi hinnakirja read juurde (olemasolevaid ei muudeta)
  function migrate() {
    try {
      if (!fs.existsSync(PRICES_FILE)) return [];
      const seen = readJSON(SEEN, null);
      const r = migratePrices(readJSON(PRICES_FILE, []), SEED.prices, seen && Array.isArray(seen.ids) ? seen.ids : null);
      if (r.added.length) { writeJSON(PRICES_FILE, r.prices); console.log(new Date().toISOString(), 'Hinnakiri: lisati uued vaikimisi read (hind 0 – täida):', r.added.map(id => id + ' „' + (SEED.prices.find(p => p.id === id) || {}).nm + '“').join(', ')); }
      if (!seen || r.seen.length !== (seen.ids || []).length) writeJSON(SEEN, { ids: r.seen, uuendatud: new Date().toISOString() });
      return r.added;
    } catch (e) { console.error('Hinnakirja uuendus ebaõnnestus:', e.message); return []; }
  }

  const ownRegs = () => { const s = readJSON(SETTINGS_FILE, {}); return [s.regkood].filter(Boolean).map(String); };
  const syncClients = () => { const offers = listOffers(); return { list: clients.sync(offers, ownRegs()), offers }; };
  const err = (e, code) => Object.assign(new Error(e), { code });

  // true = päring käsitletud
  async function handle(req, res, parts, h) {
    const { send, readBody, me, isAdmin, A } = h;
    const method = req.method; const P0 = parts[0];
    const q = new URL(req.url, 'http://x').searchParams;

    if (P0 === 'kaugus' && method === 'GET') {
      const baas = readJSON(SETTINGS_FILE, {}).baas || SEED.settings.baas;
      if (parts[1] === 'baas') {
        try { const b = await geo.base(baas); return send(res, 200, { lat: b.lat, lon: b.lon, nimi: b.nimi, baas, kaart: `https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lon}#map=14/${b.lat}/${b.lon}` }), true; }
        catch (e) { return send(res, 200, { viga: netMsg(e), baas }), true; }
      }
      // koordinaadid otse (Google Mapsi link e-kirjas) – eelistatud nime järgi otsimisele
      const lat = parseFloat(q.get('lat')), lon = parseFloat(q.get('lon'));
      if (isFinite(lat) && isFinite(lon)) { let r; try { r = await geo.distancePoint({ lat, lon, hinnang: q.get('hinnang') === '1' }, baas, String(q.get('koht') || 'Kaardilink').slice(0, 80)); } catch (e) { r = { viga: e.message }; } return send(res, 200, r), true; }
      const g = { q: String(q.get('q') || '').slice(0, 300), nm: String(q.get('nm') || '').slice(0, 300), aadress: String(q.get('aadress') || '').slice(0, 200), km: String(q.get('teekm') || '').slice(0, 12) };
      if (!g.nm) g.nm = g.q;
      let r; try { r = await geo.distance(g, baas); } catch (e) { r = { viga: e.message }; }
      return send(res, 200, r), true;
    }

    if (P0 === 'kliendid') {
      const id = parts[1];
      if (!id && method === 'GET') {
        const { list, offers } = syncClients();
        const out = clients.withStats(list, offers).sort((a, b) => (b.viimane ? b.viimane.aeg : '').localeCompare(a.viimane ? a.viimane.aeg : '') || a.nimi.localeCompare(b.nimi));
        return send(res, 200, { kliendid: out, duplikaadid: clients.duplicates(list) }), true;
      }
      if (id === 'leia' && method === 'GET') {
        syncClients(); const c = clients.find(q.get('nimi') || '');
        return send(res, 200, { klient: c }), true;
      }
      if (!/^[a-f0-9]{10}$/.test(id || '')) return send(res, 400, { error: 'Vigane id' }), true;
      if (parts[2] === 'yhenda' && method === 'POST') {
        const b = await readBody(req); const from = clients.get(id), into = clients.get(String(b.into || ''));
        if (!from || !into) return send(res, 404, { error: 'Klienti ei leitud' }), true;
        const c = clients.merge(id, into.id); A('Kliendid ühendatud', `${from.nimi} → ${into.nimi}`); return send(res, 200, { klient: c }), true;
      }
      if (!parts[2] && method === 'PUT') {
        const b = await readBody(req); const c = clients.update(id, b); if (!c) return send(res, 404, { error: 'Klienti ei leitud' }), true;
        A('Klient muudetud', c.nimi); return send(res, 200, { klient: c }), true;
      }
      if (!parts[2] && method === 'DELETE') {
        if (!isAdmin) return send(res, 403, { error: 'Selleks on vaja admini õigusi' }), true;
        const c = clients.get(id); if (!c) return send(res, 404, { error: 'Klienti ei leitud' }), true;
        const names = new Set([c.nimi, ...(c.aliased || [])].map(keyOf));
        if (listOffers().some(o => names.has(keyOf(o.kl)))) return send(res, 409, { error: 'Kliendil on pakkumisi – kustutada ei saa (ühenda teise kliendiga).' }), true;
        clients.remove(id); A('Klient kustutatud', c.nimi); return send(res, 200, { ok: true }), true;
      }
      return false;
    }

    if (P0 === 'statistika' && method === 'GET') {
      const { list, offers } = syncClients();
      const nm = new Map(); for (const c of list) for (const n of [c.nimi, ...(c.aliased || [])]) nm.set(keyOf(n), c.nimi);
      const ym = s => /^\d{4}-\d{2}/.test(s || '') ? s.slice(0, 7) : '';
      return send(res, 200, computeStats(offers, { from: ym(q.get('from')), to: ym(q.get('to')), clientName: (k, raw) => nm.get(k) || String(raw || '').trim() })), true;
    }

    // /api/pakkumised/<id>/versioonid[/<ts>[/taasta]]
    if (P0 === 'pakkumised' && parts[2] === 'versioonid') {
      const id = parts[1]; const f = h.offerFile(id);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'Pakkumist ei leitud' }), true;
      const ts = parts[3];
      if (!ts && method === 'GET') return send(res, 200, versions.list(id)), true;
      if (!ts && method === 'POST') {
        const o = readJSON(f, {}); const b = await readBody(req);
        const prices = o.snap && !o.snapLive && SNAP_STATES.includes(o.staatus) ? o.snap.hinnad : readJSON(PRICES_FILE, []);
        const s = versions.save(o, prices, { kasutaja: me.nimi, set: readJSON(SETTINGS_FILE, {}), pohjus: String(b.pohjus || 'käsitsi salvestatud').slice(0, 80) });
        A('Pakkumise versioon salvestatud', `${o.nr} ${s.ts}`); return send(res, 201, { ts: s.ts }), true;
      }
      if (!validTs(ts)) return send(res, 400, { error: 'Vigane versioon' }), true;
      const s = versions.get(id, ts); if (!s) return send(res, 404, { error: 'Versiooni ei leitud' }), true;
      if (!parts[4] && method === 'GET') return send(res, 200, s), true;
      if (parts[4] === 'taasta' && method === 'POST') {
        const cur = readJSON(f, {});
        // praegune seis jääb versiooniks alles
        const curPrices = cur.snap && !cur.snapLive && SNAP_STATES.includes(cur.staatus) ? cur.snap.hinnad : readJSON(PRICES_FILE, []);
        versions.save(cur, curPrices, { kasutaja: me.nimi, set: readJSON(SETTINGS_FILE, {}), pohjus: 'enne taastamist' });
        const o = Object.assign({}, s.pakkumine, { id, nr: cur.nr, created: cur.created, koostaja: cur.koostaja || '', muutja: me.nimi, updated: new Date().toISOString(), snap: { ts: s.ts, aeg: s.aeg, hinnad: s.hinnakiri }, snapLive: false });
        writeJSON(f, o); if (h.indexPut) h.indexPut(o); A('Pakkumise versioon taastatud', `${o.nr}: ${s.ts}`);
        return send(res, 200, o), true;
      }
      return false;
    }
    return false;
  }

  // pakkumise salvestamisel (PUT) – hinnakirja koopia ja versioon saatmisel
  function beforeSave(o, old, me) {
    try {
      const made = onSave(o, old, { versions, prices: readJSON(PRICES_FILE, []), set: readJSON(SETTINGS_FILE, {}), kasutaja: me ? me.nimi : '' });
      return made;
    } catch (e) { console.error('Versiooni salvestamine ebaõnnestus:', e.message); return null; }
  }
  // uus pakkumine (ka koopia): hinnakirja koopiat ei pärita
  function beforeCreate(o) { delete o.snap; delete o.snapLive; return o; }

  return { handle, migrate, beforeSave, beforeCreate, geo, clients, versions };
}

module.exports = { makeW1 };
