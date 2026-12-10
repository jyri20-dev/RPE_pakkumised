'use strict';
// Navirec GPS (kaardimoodul „Kaart / Tööjaotus“).
//  • Server hoiab Navireci reaalaja voo (api.navirec.com/streams/vehicle_states/, ndjson) lahti ja jätab meelde iga auto asukoha.
//  • Päeva jäljed salvestatakse (DATA_DIR/too/gps-AAAA-KK-PP.json), et kaardil saaks näha tänast sõitu ja et programmi taaskäivitus ei kaota midagi.
//  • Jälgitakse ainult autosid, mille seadetes on „Jälgi“ (ja mis on seotud RPE Halduse autoga).
//  • Automaatne „tehtud“: lõigu märgib selle lõigu auto, või kui autot pole, lõigu värvi (tehnika) autod (Seaded → Tehnika → Autod).
//    Jälg katab lõigu (vaikimisi ≥80% pikkusest kuni 20 m kaugusel), kiirus on lubatud vahemikus, jälg on tööaknas ja töösignaal
//    (nt sahk all) on sees. Sama tööpäeva jooksul tagasi võetud märget ei panda uuesti. Tööpäev algab seadistatud kellaajal (vaikimisi 05:00);
//    siis lähtestatakse ka automaatsed märked.
//  • Token (Navireci kasutaja API token) jääb ainult serverisse; brauserile ei saadeta seda kunagi.
const fs = require('fs');
const path = require('path');

const err = (m, code = 400) => Object.assign(new Error(m), { code });
const cl = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, d) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d; };
const BASE = () => String(process.env.RPE_NAVIREC_URL || 'https://api.navirec.com').replace(/\/+$/, '');
const API_VERSION = '1.56.0';
const UA = 'RPE-Haldus/1.0';
const TZ = 'Europe/Tallinn';
const ID = /^[0-9a-f-]{8,40}$/i;
const DEF = { on: false, token: '', account: '', autoOn: true, radius: 20, share: 80, minSpeed: 5, maxSpeed: 40, resetDaily: true, dayStart: 5, winOn: false, winFrom: '05:00', winTo: '22:00' };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const hmMin = s => { const m = String(s).match(/^(\d\d):(\d\d)$/); return m ? +m[1] * 60 + +m[2] : 0; };
const SIGNAL_KEYS = /^(digital_|analog_|spreader_|auxiliary|ignition|pto|power_take|aux|work)/i;
const plate = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const dayOf = ms => new Date(ms).toLocaleDateString('sv', { timeZone: TZ });          // AAAA-KK-PP (Eesti aja järgi)
const M = 111320;
const tzOff = ms => Date.parse(new Date(ms).toLocaleString('sv', { timeZone: TZ }).replace(' ', 'T') + 'Z') - Math.floor(ms / 1000) * 1000;
const dayStart = day => { const u = Date.parse(day + 'T00:00:00Z'); return u - tzOff(u - 3 * 3600e3); };      // Eesti aja järgi päeva algus (ms)
const lastId = u => { const m = String(u || '').match(/([0-9a-f-]{8,40})\/?$/i); return m ? m[1] : ''; };

function cleanCfg(b, old) {
  const o = Object.assign({}, DEF, old || {});
  if (b.on !== undefined) o.on = !!b.on;
  if (b.autoOn !== undefined) o.autoOn = !!b.autoOn;
  if (b.resetDaily !== undefined) o.resetDaily = !!b.resetDaily;
  if (typeof b.token === 'string' && b.token.trim()) o.token = b.token.trim().replace(/^Token\s+/i, '').slice(0, 2000);
  if (b.eemaldaToken === true) o.token = '';
  if (b.account !== undefined) { const a = cl(b.account, 60); if (a && !ID.test(a)) throw err('Konto ID on vigane'); o.account = a; }
  if (b.radius !== undefined) o.radius = Math.min(60, Math.max(8, Math.round(num(b.radius, o.radius))));
  if (b.share !== undefined) o.share = Math.min(100, Math.max(40, Math.round(num(b.share, o.share))));
  if (b.minSpeed !== undefined) o.minSpeed = Math.min(60, Math.max(0, Math.round(num(b.minSpeed, o.minSpeed))));
  if (b.maxSpeed !== undefined) o.maxSpeed = Math.min(130, Math.max(0, Math.round(num(b.maxSpeed, o.maxSpeed))));      // 0 = piiranguta
  if (o.maxSpeed && o.maxSpeed < o.minSpeed) throw err('Suurim kiirus peab olema suurem kui vähim kiirus');
  if (b.dayStart !== undefined) o.dayStart = Math.min(12, Math.max(0, Math.round(num(b.dayStart, o.dayStart))));
  if (b.winOn !== undefined) o.winOn = !!b.winOn;
  for (const k of ['winFrom', 'winTo']) if (b[k] !== undefined) { const v = String(b[k]).trim(); if (!HM.test(v)) throw err('Tööakna kellaaeg peab olema kujul HH:MM'); o[k] = v; }
  return o;
}

function makeNavirec({ dataDir, readJSON, writeJSON, too, now = () => Date.now() }) {
  const DIR = path.join(dataDir, 'too'); fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, 'navirec.json');
  const trackFile = day => path.join(DIR, `gps-${day}.json`);
  let memo = null;                       // seaded hoitakse mälus (voog küsib neid iga punkti juures); kirjutab ainult see protsess
  const load = () => { if (!memo) { const d = readJSON(FILE, null) || {}; d.cfg = Object.assign({}, DEF, d.cfg || {}); d.map = d.map || {}; d.seis = d.seis || {}; d.veh = d.veh || {}; memo = d; } return memo; };
  const save = d => { memo = d; writeJSON(FILE, d); };
  // Tööpäev: algab seadistatud kellaajal (nt 05:00), et öine töö ei jaguneks kesköö juures kaheks päevaks
  const sday = ms => dayOf(ms - load().cfg.dayStart * 3600e3);
  const sdayStartMs = day => dayStart(day) + load().cfg.dayStart * 3600e3;
  const minOfDay = ms => { const p = new Date(ms).toLocaleTimeString('sv', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }); return hmMin(p); };
  const inWindow = ms => { const c = load().cfg; if (!c.winOn) return true; const m = minOfDay(ms), a = hmMin(c.winFrom), b = hmMin(c.winTo); return a <= b ? (m >= a && m <= b) : (m >= a || m <= b); };

  // ---------- olek mälus ----------
  const live = new Map();          // vehicleId → { lat, lon, speed, heading, ms, activity, raw: {väli: väärtus} }
  let veh = { at: 0, list: [] };    // Navireci autode nimekiri (vahemälu)
  let tracks = { day: '', v: {} };   // tänased jäljepunktid: vehicleId → [[ms, lat, lon, kiirus, töösignaal 1/0], …]
  let dirty = false, lastSave = 0;
  const st = { connected: false, viimane: 0, viga: '', ühendatud: 0, katseid: 0, backfill: '', bfDay: '', bfDone: new Set() };
  let ctrl = null, run = 0, retryT = null, busy = false;

  function loadTracks(day) {
    if (tracks.day === day) return;
    flush(true);
    const f = readJSON(trackFile(day), null);
    tracks = { day, v: (f && f.v) || {} };
    st.bfDay = '';
    // vanemad jäljefailid (üle 3 päeva) minema
    try { for (const n of fs.readdirSync(DIR)) { const m = n.match(/^gps-(\d{4}-\d{2}-\d{2})\.json$/); if (m && (now() - Date.parse(m[1])) > 3.5 * 864e5) fs.unlinkSync(path.join(DIR, n)); } } catch (e) { /* pole hullu */ }
  }
  function flush(force) {
    if (!dirty || !tracks.day) return;
    if (!force && now() - lastSave < 20e3) return;
    try { writeJSON(trackFile(tracks.day), { day: tracks.day, v: tracks.v }); dirty = false; lastSave = now(); } catch (e) { /* kettaviga: proovime järgmisel korral */ }
  }
  const dist = (a, b, c, d) => { const dy = (c - a) * M, dx = (d - b) * M * Math.cos(a * Math.PI / 180); return Math.hypot(dx, dy); };
  function addPoint(vid, ms, lat, lon, speed, w = 1) {
    loadTracks(sday(ms));
    if (sday(ms) !== tracks.day) return;                        // ainult käesoleva tööpäeva jälg
    const arr = tracks.v[vid] || (tracks.v[vid] = []), p = arr[arr.length - 1];
    if (p && ms <= p[0]) return;
    if (p && p[4] === w && dist(p[1], p[2], lat, lon) < 6 && ms - p[0] < 90e3) return;   // seisab: harvem punkt
    arr.push([ms, Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, Math.round(speed || 0), w]); if (arr.length > 20000) arr.splice(0, arr.length - 20000);
    dirty = true; flush(false);
  }

  // ---------- Navireci päringud ----------
  async function api(p, { accept = 'application/json', signal, timeout = 20e3 } = {}) {
    const c = load().cfg; if (!c.token) throw err('Navireci token puudub');
    const sig = signal || AbortSignal.timeout(timeout);
    const r = await fetch(BASE() + p, { headers: { Authorization: 'Token ' + c.token, Accept: `${accept}; version=${API_VERSION}`, 'User-Agent': UA, 'Accept-Timezone': TZ, 'Accept-Language': 'et' }, signal: sig });
    if (r.status === 401 || r.status === 403) throw err('Navirec ei võtnud tokenit vastu (' + r.status + '). Kontrolli, et token on õige ja kehtiv.', 502);
    if (!r.ok) throw err('Navirec vastas veaga ' + r.status, 502);
    return r;
  }
  async function pages(p) {
    const out = []; let url = p;
    for (let i = 0; i < 20 && url; i++) {
      const r = await api(url.replace(BASE(), '')); const j = await r.json(); out.push(...(Array.isArray(j) ? j : j.results || []));
      const m = String(r.headers.get('link') || '').match(/<([^>]+)>\s*;\s*rel="?next"?/i); url = m ? m[1] : '';
      if (url && !url.startsWith(BASE())) break;
    }
    return out;
  }
  async function vehicles(force) {
    if (!force && now() - veh.at < 10 * 60e3 && veh.list.length) return veh.list;
    const list = await pages('/vehicles/?active=true');
    veh = { at: now(), list: list.map(v => ({ id: v.id || lastId(v.url), reg: cl(v.registration, 20), nimi: cl(v.name_display || v.name || v.registration, 80), account: lastId(v.account) })).filter(v => v.id) };
    return veh.list;
  }
  async function accountId() {
    const c = load().cfg; if (c.account) return c.account;
    const v = await vehicles(); const a = v.find(x => x.account); if (a) return a.account;
    const acc = await pages('/accounts/'); if (acc[0] && acc[0].id) return acc[0].id;
    throw err('Navireci kontot ei leitud – lisa Konto ID käsitsi');
  }
  // Navireci auto → RPE Halduse auto (registrinumbri järgi või käsitsi seotud)
  function carFor(vid, d, data) {
    const cars = (data || too.load()).autod || [], mapped = (d || load()).map[vid];
    if (mapped) return cars.find(a => a.id === mapped) || null;
    const v = veh.list.find(x => x.id === vid); if (!v || !plate(v.reg)) return null;
    return cars.find(a => plate(a.number) === plate(v.reg)) || null;
  }

  // ---------- reaalaja voog ----------
  // Töösignaal (nt sahk all): auto enda olekuväli (digital_input_3, spreader_mode …) + tingimus „sees / väljas / üle / alla“. Seadistamata → alati 1.
  const sigOn = (sig, st) => {
    if (!sig || !sig.f) return 1; const v = st[sig.f];
    if (v === undefined || v === null) return 0;
    if (sig.op === 'off') return (v === false || v === 0) ? 1 : 0;
    if (sig.op === 'gt') return Number(v) > num(sig.v, 0) ? 1 : 0;
    if (sig.op === 'lt') return Number(v) < num(sig.v, 0) ? 1 : 0;
    return (v === true || (typeof v === 'number' && v !== 0)) ? 1 : 0;
  };
  let dc = { at: 0, data: null };        // RPE Halduse andmed voo jaoks: mitte lugeda kettalt iga GPS-punkti peale
  const dataNow = () => { if (!dc.data || Date.now() - dc.at > 5000) dc = { at: Date.now(), data: too.load() }; return dc.data; };
  const tracked = (vid, d, data) => { const c = (d || load()).veh[vid]; return !!(c && c.on && carFor(vid, d, data)); };
  function onState(s) {
    if (!s || !s.vehicle || !s.location || !Array.isArray(s.location.coordinates)) return;
    const vid = lastId(s.vehicle), [lon, lat] = s.location.coordinates; if (!vid || !isFinite(lat) || !isFinite(lon)) return;
    if (!tracked(vid, undefined, dataNow())) { live.delete(vid); return; }
    const ms = Date.parse(s.time) || now();
    const old = live.get(vid); if (old && old.ms > ms) return;
    const raw = Object.assign({}, old && old.raw); for (const k of Object.keys(s)) if (SIGNAL_KEYS.test(k) && (typeof s[k] === 'boolean' || typeof s[k] === 'number')) raw[k] = s[k];
    live.set(vid, { lat, lon, speed: num(s.speed, 0), heading: num(s.heading, 0), ms, activity: s.activity || '', raw });
    addPoint(vid, ms, lat, lon, num(s.speed, 0), sigOn(load().veh[vid].signal, raw));
  }
  async function stream(my) {
    const acc = await accountId();
    ctrl = new AbortController();
    const r = await api(`/streams/vehicle_states/?account=${encodeURIComponent(acc)}&active=true`, { accept: 'application/x-ndjson', signal: ctrl.signal });
    st.connected = true; st.ühendatud = now(); st.viga = ''; st.katseid = 0;
    const dec = new TextDecoder(); let buf = '', lastData = now();
    const dog = setInterval(() => { if (now() - lastData > 100e3 && ctrl) ctrl.abort(); }, 10e3); if (dog.unref) dog.unref();
    try {
      for await (const chunk of r.body) {
        if (my !== run) break;
        lastData = now(); buf += dec.decode(chunk, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
          let ev; try { ev = JSON.parse(line); } catch (e) { continue; }
          if (ev.event === 'vehicle_state') { st.viimane = now(); onState(ev.data); }
          else if (ev.event === 'disconnected') return;
        }
      }
    } finally { clearInterval(dog); st.connected = false; }
  }
  function ensure() {
    const c = load().cfg, want = c.on && !!c.token;
    if (!want) { run++; if (ctrl) { try { ctrl.abort(); } catch (e) { /* kinni */ } ctrl = null; } st.connected = false; if (retryT) { clearTimeout(retryT); retryT = null; } return; }
    if (st.connected || retryT || busy) return;
    const my = ++run; st.katseid = (st.katseid || 0) + 1; busy = true;
    (async () => {
      try { await vehicles().catch(() => {}); await stream(my); }
      catch (e) { if (my === run) st.viga = e && e.name === 'AbortError' ? 'Ühendus katkes' : (e && e.message) || String(e); }
      finally { ctrl = null; st.connected = false; busy = false; }
      if (my !== run) { ensure(); return; }
      const wait = Math.min(60e3, 3e3 * Math.pow(2, Math.min(5, (st.katseid || 1) - 1)));
      retryT = setTimeout(() => { retryT = null; ensure(); }, wait); if (retryT.unref) retryT.unref();
    })();
  }

  // Taaskäivitus / ühenduse katkestus: täida päeva jälg Navireci ajaloost (ainult RPE Halduse autodena märgitud masinad)
  async function backfill() {
    const day = sday(now()); loadTracks(day); if (st.bfDay !== day) { st.bfDay = day; st.bfDone = new Set(); }
    const data = too.load(), d = load(); let n = 0;
    const startIso = new Date(sdayStartMs(day)).toISOString();
    for (const v of veh.list) {
      if (!tracked(v.id, d, data) || st.bfDone.has(v.id)) continue;
      st.bfDone.add(v.id);
      try {
        const r = await api(`/vehicle_history/?vehicle=${encodeURIComponent(v.id)}&start_time=${encodeURIComponent(startIso)}&end_time=${encodeURIComponent(new Date(now()).toISOString())}`, { timeout: 40e3 });
        const j = await r.json(), arr = Array.isArray(j) ? j : j.results || [], have = new Set((tracks.v[v.id] || []).map(p => p[0]));
        const sig = d.veh[v.id] && d.veh[v.id].signal; const pts = arr.filter(h => h.location && Array.isArray(h.location.coordinates)).map(h => [Date.parse(h.time), h.location.coordinates[1], h.location.coordinates[0], num(h.speed, 0), sigOn(sig, h)]).filter(p => isFinite(p[0]) && sday(p[0]) === day && !have.has(p[0])).sort((a, b) => a[0] - b[0]);
        if (pts.length) { const cur = tracks.v[v.id] || []; const all = cur.concat(pts).sort((a, b) => a[0] - b[0]); const out = []; for (const p of all) { const q = out[out.length - 1]; if (q && p[0] - q[0] < 1) continue; if (q && q[4] === p[4] && dist(q[1], q[2], p[1], p[2]) < 6 && p[0] - q[0] < 90e3) continue; out.push(p); } tracks.v[v.id] = out.slice(-20000); n += pts.length; dirty = true; }
      } catch (e) { st.bfDone.delete(v.id); st.viga = 'Päeva ajalugu ei saanud: ' + e.message; break; }
    }
    flush(true); return n;
  }

  // ---------- automaatne „tehtud“ ----------
  // Lõigu katvus: kui suur osa lõigust (valitud sammuga) jääb kuhugi masina jäljele (punktid + lühikesed vahelõigud) raadiuse sisse
  function coverage(geom, pts, radius) {
    const segs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      if (b && b[0] - a[0] <= 150e3 && dist(a[1], a[2], b[1], b[2]) <= 500) segs.push([a[1], a[2], b[1], b[2]]); else segs.push([a[1], a[2], a[1], a[2]]);
    }
    let tot = 0, hit = 0;
    const near = (la, lo) => {
      const k = Math.cos(la * Math.PI / 180);
      for (const s of segs) {
        const ax = (s[1] - lo) * M * k, ay = (s[0] - la) * M, bx = (s[3] - lo) * M * k, by = (s[2] - la) * M;
        if (Math.min(ax, bx) > radius || Math.max(ax, bx) < -radius || Math.min(ay, by) > radius || Math.max(ay, by) < -radius) continue;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy; let t = l2 ? -(ax * dx + ay * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
        if (Math.hypot(ax + t * dx, ay + t * dy) <= radius) return true;
      }
      return false;
    };
    for (const line of geom) {
      for (let i = 1; i < line.length; i++) {
        const A = line[i - 1], B = line[i], len = dist(A[0], A[1], B[0], B[1]), n = Math.max(1, Math.ceil(len / 8));
        for (let j = 0; j <= n; j++) { if (tot > 4000) break; const f = j / n; tot++; if (near(A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f)) hit++; }
      }
    }
    return tot ? hit / tot : 0;
  }
  function evaluate() {
    const d = load(), c = d.cfg, today = sday(now()); loadTracks(today);
    const out = { märgitud: [], lähtestatud: 0 };
    if (!c.on || !c.autoOn) return out;
    too.update((data, hist) => {
      const who = { nimi: 'GPS (Navirec)' };
      if (c.resetDaily) for (const l of data.loigud) if (l.staatus === 'tehtud' && l.tehtud && l.tehtud.gps && sday(Date.parse(l.tehtud.t)) !== today) { l.staatus = 'ootel'; l.tehtud = null; out.lähtestatud++; }
      const cars = new Map();           // vehicleId → auto (ainult jälgitavad, RPE Halduse autoga seotud masinad)
      for (const vid of Object.keys(tracks.v)) { if (!tracked(vid, d, data)) continue; const a = carFor(vid, d, data); if (a) cars.set(vid, a); }
      if (!cars.size) return out.lähtestatud > 0;
      const pts = new Map(); for (const [vid] of cars) pts.set(vid, (tracks.v[vid] || []).filter(p => p[3] >= c.minSpeed && (!c.maxSpeed || p[3] <= c.maxSpeed) && p[4] !== 0 && inWindow(p[0])));
      for (const l of data.loigud) {
        if (!l.geom || !l.geom.length || l.staatus === 'tehtud' || l.gpsPäev === today) continue;
        // Kes lõigu märgib: lõigule määratud auto; kui autot pole, lõigu värvi (tehnika) autod (Seaded → Tehnika → Autod). Ilma autota ja värvita lõiku GPS ei märgi.
        const use = l.autoId ? [...cars].filter(([, a]) => a.id === l.autoId) : l.tehnikaId ? [...cars].filter(([, a]) => a.tehnikaId === l.tehnikaId) : [];
        if (!use.length) continue;
        let best = null;
        for (const [vid, a] of use) {
          const p = pts.get(vid); if (!p || !p.length) continue;
          const bb = l.geom.flat().reduce((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])], [90, 180, -90, -180]), pad = 0.0006;
          const sub = p.filter(q => q[1] >= bb[0] - pad && q[1] <= bb[2] + pad && q[2] >= bb[1] - pad * 2 && q[2] <= bb[3] + pad * 2);
          if (sub.length < 2 && !(sub.length && l.geom.flat().length < 3)) continue;
          const cv = coverage(l.geom, sub, c.radius); if (!best || cv > best.cv) best = { cv, a, vid };
        }
        if (best && best.cv * 100 >= c.share) {
          l.staatus = 'tehtud'; l.tehtud = { t: new Date(now()).toISOString(), kes: 'GPS: ' + best.a.nimi, gps: true, auto: best.a.id }; l.gpsPäev = today;
          hist(who, 'Lõik tehtud (GPS)', `${l.nimi} – ${best.a.nimi}, katvus ${Math.round(best.cv * 100)}%`); out.märgitud.push({ id: l.id, nimi: l.nimi, auto: best.a.nimi, katvus: Math.round(best.cv * 100) });
        }
      }
      return out.märgitud.length > 0 || out.lähtestatud > 0;
    });
    if (out.märgitud.length || out.lähtestatud) { d.seis.viimaneMärge = now(); d.seis.märgitud = (d.seis.märgitud || 0) + out.märgitud.length; save(d); }
    return out;
  }

  // ---------- ajastaja ja serveri toimingud ----------
  const job = sched => sched.add({ name: 'gps-seire', every: () => { const c = load().cfg; return c.on && c.token ? 30e3 : 0; }, run: async () => { ensure(); if (st.connected) { await vehicles().catch(() => {}); await backfill().catch(() => {}); } const r = evaluate(); flush(false); return r.märgitud.length ? `Märgiti tehtuks: ${r.märgitud.map(x => x.nimi).join(', ')}` : 'ok'; } });
  const start = () => { try { ensure(); } catch (e) { /* hiljem */ } };
  const stop = () => { run++; if (ctrl) try { ctrl.abort(); } catch (e) { /* kinni */ } if (retryT) clearTimeout(retryT); flush(true); };

  const pub = d => ({ on: d.cfg.on, tokenSet: !!d.cfg.token, tokenLõpp: d.cfg.token ? '…' + d.cfg.token.slice(-4) : '', account: d.cfg.account, autoOn: d.cfg.autoOn, radius: d.cfg.radius, share: d.cfg.share, minSpeed: d.cfg.minSpeed, maxSpeed: d.cfg.maxSpeed, resetDaily: d.cfg.resetDaily, dayStart: d.cfg.dayStart, winOn: d.cfg.winOn, winFrom: d.cfg.winFrom, winTo: d.cfg.winTo });
  function cars(d, data) {
    const th = id => (data.tehnika || []).find(t => t.id === id);
    return veh.list.map(v => {
      const a = carFor(v.id, d, data), l = live.get(v.id), cf = d.veh[v.id] || {};
      const loike = a ? (data.loigud || []).filter(x => x.autoId ? x.autoId === a.id : (x.tehnikaId && x.tehnikaId === a.tehnikaId)).length : 0;
      return { vid: v.id, reg: v.reg, nimi: v.nimi, autoId: a ? a.id : '', auto: a ? a.nimi : '', käsitsi: !!d.map[v.id], jälgi: !!cf.on, signaal: cf.signal || null, signaalid: l ? l.raw || {} : {},
        tehnika: a && th(a.tehnikaId) ? th(a.tehnikaId).nimi : '', loike, asukoht: l ? { lat: l.lat, lon: l.lon, speed: l.speed, heading: l.heading, ms: l.ms, activity: l.activity } : null };
    });
  }
  function locations(data) {
    const state = load();
    if (!state.cfg.on || !state.cfg.token) return [];
    const navCars = new Set(data.autod.filter(a => !a.gpsJuhtId).map(a => a.id));
    return cars(state, data).filter(car => navCars.has(car.autoId) && car.jälgi && car.asukoht)
      .map(({ autoId, auto, reg, asukoht }) => ({ autoId, auto, reg, asukoht, allikas: 'navirec' }));
  }
  async function route(c) {
    const { req, res, method, send, readBody, me, A, rights: r } = c; const p = c.parts;   // p[0] === 'gps'
    const edit = () => { if (!r.muuda) throw err('Seda saab teha ainult planeerija', 403); };
    const see = () => { if (!r.muuda && !r.kaik) throw err('Pole õigust', 403); };
    const d = load();
    if (p.length === 1 && method === 'GET') {
      see(); const data = too.load();
      const mine = veh.list.length ? cars(d, data).filter(x => x.autoId && x.jälgi) : [];
      const out = { on: d.cfg.on && !!d.cfg.token, ühendatud: st.connected, viimane: st.viimane, autod: mine.filter(x => x.asukoht), märge: d.seis.viimaneMärge || 0 };
      if (r.muuda) Object.assign(out, { seaded: pub(d), olek: { viga: st.viga, ühendatud: st.ühendatud, viimane: st.viimane, autosid: veh.list.length, seotud: mine.length, viimaneMärge: d.seis.viimaneMärge || 0, märgitud: d.seis.märgitud || 0 } });
      return send(res, 200, out);
    }
    if (p[1] === 'jalg' && method === 'GET') {
      see(); const data = too.load(); loadTracks(sday(now())); const o = {};
      for (const [vid, arr] of Object.entries(tracks.v)) { if (!tracked(vid, d, data)) continue; const a = carFor(vid, d, data); if (!a || a.gpsJuhtId) continue; const step = Math.max(1, Math.ceil(arr.length / 600)); o[a.id] = arr.filter((_, i) => i % step === 0 || i === arr.length - 1).map(q => [q[1], q[2]]); }
      return send(res, 200, { jäljed: o });
    }
    if (p[1] === 'seaded' && method === 'POST') {
      edit(); const b = await readBody(req, 8192); const was = d.cfg.token; d.cfg = cleanCfg(b, d.cfg); save(d);
      if (was !== d.cfg.token) { veh = { at: 0, list: [] }; live.clear(); }
      A && A('GPS (Navirec) seaded', d.cfg.on ? 'sees' : 'väljas'); st.katseid = 0; run++; if (ctrl) { try { ctrl.abort(); } catch (e) { /* kinni */ } } if (retryT) { clearTimeout(retryT); retryT = null; } ensure();
      return send(res, 200, { seaded: pub(d) });
    }
    if (p[1] === 'test' && method === 'POST') {
      edit(); const list = await vehicles(true), data = too.load();
      return send(res, 200, { autosid: list.length, autod: cars(d, data).map(({ asukoht, ...x }) => x) });
    }
    if (p[1] === 'seo' && method === 'POST') {
      edit(); const b = await readBody(req, 2048), vid = cl(b.vid, 60); if (!ID.test(vid)) throw err('Vigane auto');
      if (b.autoId) { if (!too.load().autod.some(a => a.id === b.autoId)) throw err('Autot ei leitud'); d.map[vid] = b.autoId; } else delete d.map[vid];
      save(d); return send(res, 200, { ok: true });
    }
    if (p[1] === 'auto' && method === 'POST') {     // auto jälgimine sisse/välja ja töösignaal
      edit(); const b = await readBody(req, 2048), vid = cl(b.vid, 60); if (!ID.test(vid)) throw err('Vigane auto');
      const cf = d.veh[vid] || (d.veh[vid] = {});
      if (b.on !== undefined) { cf.on = !!b.on; if (!cf.on) live.delete(vid); }
      if (b.signaal !== undefined) {
        const g = b.signaal;
        if (!g || !g.f) delete cf.signal;
        else { const f = cl(g.f, 40); if (!/^[a-z][a-z0-9_]{1,39}$/.test(f) || !SIGNAL_KEYS.test(f)) throw err('Vigane signaal'); const op = ['on', 'off', 'gt', 'lt'].includes(g.op) ? g.op : 'on'; cf.signal = { f, op, v: num(g.v, 0) }; }
      }
      if (b.signaal !== undefined) { delete tracks.v[vid]; st.bfDone.delete(vid); dirty = true; }        // jälje märgised arvutati vana signaaliga: ehita päev uuesti
      save(d); if (cf.on) backfill().then(() => evaluate()).catch(() => {});
      A && A('GPS auto', `${vid.slice(0, 8)}: ${cf.on ? 'jälgitakse' : 'ei jälgita'}${cf.signal ? ', signaal ' + cf.signal.f : ''}`); return send(res, 200, { ok: true });
    }
    if (p[1] === 'lisa-auto' && method === 'POST') {   // Navireci auto → uus RPE Halduse auto (nimi ja registrinumber Navirecist)
      edit(); const b = await readBody(req, 1024), vid = cl(b.vid, 60), v = veh.list.find(x => x.id === vid); if (!v) throw err('Navireci autot ei leitud – vajuta „Testi ühendust“');
      const data = too.load(); if (carFor(vid, d, data)) throw err('See auto on juba seotud');
      const id = require('crypto').randomBytes(5).toString('hex'), PAL = ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569'];
      too.update((dt, hist) => { dt.autod.push({ id, nimi: cl(v.nimi, 60) || v.reg, mark: '', number: cl(v.reg, 20).toUpperCase(), liik: '', tehnikaId: '', varv: PAL[dt.autod.length % PAL.length], kasutajad: [] }); hist(me || { nimi: 'GPS' }, 'Auto lisatud (Navirec)', v.nimi); return true; });
      d.map[vid] = id; (d.veh[vid] = d.veh[vid] || {}).on = true; save(d); return send(res, 200, { autoId: id });
    }
    if (p[1] === 'kontrolli' && method === 'POST') { edit(); await backfill().catch(() => {}); const o = evaluate(); return send(res, 200, o); }
    throw err('Ei leitud', 404);
  }
  return { route, locations, job, start, stop, ensure, evaluate, backfill, coverage, load, cleanCfg, _state: { live, tracks: () => tracks, st, addPoint, onState, vehicles: () => veh } };
}

module.exports = { makeNavirec, cleanCfg, DEF };
