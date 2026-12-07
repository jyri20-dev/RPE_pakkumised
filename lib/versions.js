'use strict';
// Pakkumise versioonid: saatmise hetke muutumatu koopia (pakkumine + kasutatud hinnakiri + summad + kaaskiri)
// kaustas DATA_DIR/versioonid/<id>/<aeg>.json. Faile ei muudeta; taastamisel tehakse enne uus versioon.
const fs = require('fs');
const path = require('path');
const RC = require('../public/calc.js');

const validTs = ts => /^\d{8}T\d{9}Z(-\d+)?$/.test(String(ts || ''));
const tsOf = d => d.toISOString().replace(/[-:.]/g, '');
// Pakkumise koopiast eemaldatakse suured/ajutised väljad, mis ei puuduta hinda ega kirja
const offerCopy = o => { const c = JSON.parse(JSON.stringify(o || {})); delete c.snap; return c; };

// Summad ja kaaskiri antud hinnakirjaga (sama arvutus nagu brauseris)
function compute(o, prices, set, today) {
  const r = RC.calc(o, prices);
  const ctx = { set: set || {}, prices, today };
  const html = RC.letterHTML(o, r, ctx);
  const auto = r.rows.find(x => x.auto && x.on);
  return {
    summad: { kokku: r.tot, km: RC.num((set || {}).km), kokku_km: RC.r2(r.tot * (1 + RC.num((set || {}).km) / 100)), rida70901: auto ? auto.s : RC.r2(r.lk), rent: RC.r2(r.rent), transport: RC.r2(r.transport), too: RC.r2(r.labour), uhekordsed: RC.r2(r.once), lisateenused: RC.r2(r.lisa), juurdehindlus: RC.r2(r.mk), pikendus_kuus: RC.r2(r.ext), lisakaik: RC.r2(r.callout) },
    read: r.rows.map(x => ({ art: x.art, nm: x.nm, q: x.q, u: x.u, on: !!x.on, pp: x.pp, s: x.s })),
    kiri_html: html, kiri: RC.letterText(html)
  };
}

function makeVersions(dataDir) {
  const root = path.join(dataDir, 'versioonid');
  const dir = id => path.join(root, id);
  function save(o, prices, info) {
    info = info || {};
    if (!o || !/^[a-z0-9]{6,32}$/.test(o.id || '')) throw new Error('Vigane pakkumine');
    fs.mkdirSync(dir(o.id), { recursive: true });
    const d = info.now || new Date();
    let ts = tsOf(d), n = 1; while (fs.existsSync(path.join(dir(o.id), ts + '.json'))) ts = tsOf(d) + '-' + (n++);
    const pr = JSON.parse(JSON.stringify(prices || []));
    const snap = Object.assign({ ts, aeg: d.toISOString(), pohjus: info.pohjus || 'saadetud', kasutaja: info.kasutaja || '', staatus: o.staatus, nr: o.nr, pakkumine: offerCopy(o), hinnakiri: pr },
      compute(o, pr, info.set, (info.today || d.toISOString().slice(0, 10))));
    const f = path.join(dir(o.id), ts + '.json');
    fs.writeFileSync(f, JSON.stringify(snap, null, 1), { flag: 'wx' });
    try { fs.chmodSync(f, 0o444); } catch (e) { /* NAS-i õigused */ }
    return snap;
  }
  function list(id) {
    let files = []; try { files = fs.readdirSync(dir(id)).filter(f => f.endsWith('.json')); } catch (e) { return []; }
    return files.map(f => { try { const s = JSON.parse(fs.readFileSync(path.join(dir(id), f), 'utf8')); return { ts: s.ts, aeg: s.aeg, pohjus: s.pohjus, kasutaja: s.kasutaja, staatus: s.staatus, kokku: s.summad && s.summad.kokku }; } catch (e) { return null; } })
      .filter(Boolean).sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  }
  function get(id, ts) {
    if (!validTs(ts)) return null;
    try { return JSON.parse(fs.readFileSync(path.join(dir(id), ts + '.json'), 'utf8')); } catch (e) { return null; }
  }
  return { save, list, get, root };
}

// PUT /api/pakkumised/<id>: hinnakirja koopia pakkumises (o.snap) jääb serveri kontrolli alla.
// Staatus → „saadetud“: uus versioon ja selle hinnad lähevad pakkumisse (o.snap = { ts, aeg, hinnad }).
// Pärast seda arvutab redaktor saadetud/võidetud/kaotatud pakkumist nende hindadega, kuni kasutaja
// valib „Arvuta praeguse hinnakirjaga“ (o.snapLive = true).
const SNAP_STATES = ['saadetud', 'voidetud', 'kaotatud'];
function onSave(o, old, ctx) {
  o.snap = old && old.snap ? old.snap : undefined;
  o.snapLive = !!o.snapLive && !!o.snap;
  let made = null;
  if (o.staatus === 'saadetud' && (!old || old.staatus !== 'saadetud')) {
    // saatmise hetke hinnad: kui pakkumist arvutati veel saatmise hindadega, siis need, muidu praegune hinnakiri
    const prices = o.snap && !o.snapLive && old && SNAP_STATES.includes(old.staatus) ? o.snap.hinnad : ctx.prices;
    made = ctx.versions.save(o, prices, { kasutaja: ctx.kasutaja, set: ctx.set, pohjus: 'saadetud' });
    o.snap = { ts: made.ts, aeg: made.aeg, hinnad: made.hinnakiri };
    o.snapLive = false;
  }
  if (!o.snap) { delete o.snap; delete o.snapLive; }
  return made;
}

module.exports = { makeVersions, compute, onSave, validTs, SNAP_STATES };
