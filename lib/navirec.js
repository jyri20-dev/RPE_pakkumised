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
const { aggregate } = require('./work-assignments');
const fs = require('fs');
const path = require('path');
const { TZ, dayOf, dateMs, moveDay, durationDays, localMidnight } = require('./map-dates');
const { summarizeTrack, workCoverage, signalLabel } = require('./navirec-report');

const err = (m, code = 400) => Object.assign(new Error(m), { code });
const cl = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, d) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d; };
const BASE = () => String(process.env.RPE_NAVIREC_URL || 'https://api.navirec.com').replace(/\/+$/, '');
const API_VERSION = '1.56.0';
const UA = 'RPE-Haldus/1.0';
const ID = /^[0-9a-f-]{8,40}$/i;
const DEF = { on: false, token: '', account: '', autoOn: true, radius: 20, share: 80, minSpeed: 5, maxSpeed: 40, resetDaily: true, dayStart: 5, winOn: false, winFrom: '05:00', winTo: '22:00' };
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const hmMin = s => { const m = String(s).match(/^(\d\d):(\d\d)$/); return m ? +m[1] * 60 + +m[2] : 0; };
const clockFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const signalKey = cfg => cfg?.f ? `${cfg.f}/${cfg.op}/${cfg.v}` : '';
const SIGNAL_KEYS = /^(digital_|analog_|spreader_|auxiliary|ignition|pto|power_take|aux|work)/i;
const plate = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const M = 111320;
const MAX_GAP = 150_000;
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
  const sdayStartMs = day => localMidnight(day) + load().cfg.dayStart * 3600e3;
  const minOfDay = ms => hmMin(clockFormat.format(ms));
  const inWindow = (ms, c = load().cfg) => { if (!c.winOn) return true; const m = minOfDay(ms), a = hmMin(c.winFrom), b = hmMin(c.winTo); return a <= b ? (m >= a && m <= b) : (m >= a || m <= b); };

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
  function addPoint(vid, ms, lat, lon, speed, w, signal, ignition, key) {
    loadTracks(sday(ms));
    if (sday(ms) !== tracks.day) return;                        // ainult käesoleva tööpäeva jälg
    const arr = tracks.v[vid] || (tracks.v[vid] = []), p = arr[arr.length - 1];
    if (p && ms <= p[0]) return;
    if (p && p[4] === w && (p[5] ?? null) === signal && (p[6] ?? null) === ignition && (p[7] || '') === key && dist(p[1], p[2], lat, lon) < 6 && ms - p[0] < 90e3) return;   // seisab: harvem punkt
    arr.push([ms, Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, Math.round(speed || 0), w, signal, ignition, key]); if (arr.length > 20000) arr.splice(0, arr.length - 20000);
    dirty = true; flush(false);
  }

  // ---------- Navireci päringud ----------
  async function api(p, { accept = 'application/json', signal, timeout = 20e3, token = load().cfg.token } = {}) {
    if (!token) throw err('Navireci API token puudub. Lisa see GPS-i seadetes.');
    const sig = signal || AbortSignal.timeout(timeout);
    const r = await fetch(BASE() + p, { redirect:'error', headers: { Authorization: 'Token ' + token, Accept: `${accept}; version=${API_VERSION}`, 'User-Agent': UA, 'Accept-Timezone': TZ, 'Accept-Language': 'et' }, signal: sig });
    if (r.status === 401 || r.status === 403) throw err('Navirec ei võtnud tokenit vastu (' + r.status + '). Kontrolli, et token on õige ja kehtiv.', 502);
    if (!r.ok) throw err('Navirec vastas veaga ' + r.status, 502);
    return r;
  }
  async function pages(p, options) {
    const out = [], base = new URL(BASE()); let url = new URL(p, base);
    for (let i = 0; i < 20 && url; i++) {
      if (url.origin !== base.origin) throw err('Navireci lehekülje aadress on vigane', 502);
      const r = await api(url.pathname + url.search, options);
      const j = await r.json(); out.push(...(Array.isArray(j) ? j : j.results || []));
      const m = String(r.headers.get('link') || '').match(/<([^>]+)>\s*;\s*rel="?next"?/i);
      const next = m?.[1] || j.next;
      url = typeof next === 'string' && next ? new URL(next, url) : null;
    }
    if (url) throw err('Navireci periood tagastas liiga palju andmeid. Vali lühem periood.', 502);
    return out;
  }
  // Auto enda ühendus jagab üldühendusega sama jälje ja tööarvestuse loogikat.
  const dedicated = () => Object.values(load().seosed || {});
  const catalogRows = () => [...new Map([...veh.list,...dedicated().map(b=>b.vehicle)].map(v=>[v.id,v])).values()];
  const ownStreams = new Map();
  function syncStreams() {
    const data = too.load();
    const active = dedicated().filter(b => b.token && data.autod.some(a => a.id === b.car));
    for (const [b, control] of ownStreams) if (!active.includes(b)) {
      control.abort(); ownStreams.delete(b); live.delete(b.vehicle.id);
    }
    for (const b of active) {
      if (ownStreams.has(b)) continue;
      const control = new AbortController();
      ownStreams.set(b,control);
      async function connect() {
        if (control.signal.aborted) return;
        const idle = new AbortController();
        const signal = AbortSignal.any([control.signal,idle.signal]);
        let timer;
        const reset = () => { clearTimeout(timer); timer = setTimeout(()=>idle.abort(),100000); };
        try {
          reset();
          const response = await api('/streams/vehicle_states/?account='+encodeURIComponent(b.vehicle.account)+'&active=true',
            {accept:'application/x-ndjson',token:b.token,signal});
          const decoder = new TextDecoder();
          let buf = '';
          for await (const chunk of response.body) {
            if (signal.aborted) return;
            reset(); buf += decoder.decode(chunk,{stream:true});
            const lines = buf.split('\n'); buf = lines.pop();
            for (const line of lines) {
              let ev; try { ev = JSON.parse(line); } catch { continue; }
              if (ev.event==='vehicle_state' && lastId(ev.data?.vehicle)===b.vehicle.id) onState(ev.data);
            }
          }
        } catch { /* Katkenud voog ühendatakse uuesti. */ }
        finally { clearTimeout(timer); }
        if (!control.signal.aborted) setTimeout(connect,10000).unref();
      }
      connect();
    }
  }
  async function carBinding(car,b) {
    const d=load();
    if (!too.load().autod.some(a=>a.id===car)) throw err('Autot ei leitud',404);
    const old = d.seosed?.[car];
    const status = () => {
      const current = d.seosed?.[car];
      const id = current?.vehicle.id || Object.keys(d.map).find(k=>d.map[k]===car);
      return {id, nimi:current?.vehicle.nimi, oma:!!current?.token, viimane:live.get(id)?.ms};
    };
    if (!b) return status();
    let next;
    if (!b.eemalda) {
      const token = b.oma ? cl(b.token,2000).replace(/^Token\s+/i,'') || old?.token : d.cfg.token;
      if (!token) throw err('Lisa esmalt Navireci token');
      const list = (await pages('/vehicles/?active=true',{token})).map(v=>({
        id:v.id || lastId(v.url), account:lastId(v.account), nimi:cl(v.name_display || v.name || v.registration,80), reg:cl(v.registration,20)
      })).filter(v=>ID.test(v.id) && (b.oma || !d.cfg.account || d.cfg.account===v.account));
      if (!b.vid) return {list};
      const vehicle = list.find(v=>v.id===b.vid);
      if (!vehicle || b.oma && !vehicle.account) throw err('Kontrolli Navireci sõidukit ja kontot');
      if (d.map[b.vid] && d.map[b.vid]!==car) throw err('Sõiduk on juba seotud teise autoga',409);
      if (old!==d.seosed?.[car] || !too.load().autod.some(a=>a.id===car) || !b.oma && token!==d.cfg.token) throw err('Seos muutus, ava auto uuesti',409);
      next={vehicle,car,token:b.oma?token:''};
    }
    d.seosed ||= {};
    for (const id of Object.keys(d.map)) if (d.map[id]===car) {
      delete d.map[id]; live.delete(id); if(d.veh[id]) d.veh[id].on=false;
    }
    delete d.seosed[car];
    d.lahutatud ||= {};
    if (next) {
      delete d.lahutatud[car];
      live.delete(b.vid); d.seosed[car]=next; d.map[b.vid]=car; (d.veh[b.vid] ||= {}).on=true;
    } else d.lahutatud[car]=true;
    save(d); reportCache.clear(); syncStreams();
    return status();
  }
  async function vehicles(force) {
    if (!force && now() - veh.at < 10 * 60e3 && veh.list.length) return veh.list;
    const token = load().cfg.token;
    const list = await pages('/vehicles/?active=true');
    if (load().cfg.token !== token) throw err('Navireci ühendus muutus. Proovi uuesti.', 409);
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
    return cars.find(a => !load().lahutatud?.[a.id] && !load().seosed?.[a.id] && plate(a.number) === plate(v.reg)) || null;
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
  const signalValue = (sig, state) => sig?.f && state[sig.f] != null ? sigOn(sig, state) : null;
  const ignitionValue = state => {
    const v = state.ignition ?? state.ignition_on;
    return typeof v === 'boolean' || typeof v === 'number' ? (v ? 1 : 0) : null;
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
    const sig = load().veh[vid].signal;
    addPoint(vid, ms, lat, lon, num(s.speed, 0), sigOn(sig, raw), signalValue(sig, raw), ignitionValue(raw), signalKey(sig));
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
          if (ev.event === 'vehicle_state') { st.viimane = now(); if (!dedicated().some(b=>b.token && b.vehicle.id===lastId(ev.data?.vehicle))) onState(ev.data); }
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

  async function historyPoints(vid, start, end, sig, timeout = 40e3) {
    const q = new URLSearchParams({ vehicle: vid, start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString() });
    const rows = await pages('/vehicle_history/?' + q, { signal: AbortSignal.timeout(timeout), token: dedicated().find(b=>b.vehicle.id===vid)?.token || load().cfg.token });
    const key = signalKey(sig);
    return rows.flatMap(row => {
      const h = row.data || row, ms = Date.parse(h.time || h.timestamp), pos = h.location?.coordinates;
      if (!Number.isFinite(ms) || ms < start || ms >= end || !Array.isArray(pos)) return [];
      const [lon, lat] = pos;
      if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return [];
      return [[ms, lat, lon, num(h.speed, 0), sigOn(sig, h), signalValue(sig, h), ignitionValue(h), key]];
    }).sort((a, b) => a[0] - b[0]);
  }

  // Taaskäivitus / ühenduse katkestus: täida päeva jälg Navireci ajaloost (ainult RPE Halduse autodena märgitud masinad)
  async function backfill() {
    const day = sday(now()); loadTracks(day); if (st.bfDay !== day) { st.bfDay = day; st.bfDone = new Set(); }
    const data = too.load(), d = load(); let n = 0;
    const start = sdayStartMs(day);
    for (const v of catalogRows()) {
      if (!d.cfg.on && !dedicated().some(b=>b.token && b.vehicle.id===v.id)) continue;
      if (!tracked(v.id, d, data) || st.bfDone.has(v.id)) continue;
      st.bfDone.add(v.id);
      try {
        const have = new Set((tracks.v[v.id] || []).map(p => p[0]));
        const pts = (await historyPoints(v.id, start, now(), d.veh[v.id]?.signal)).filter(p => !have.has(p[0]));
        if (tracks.day !== day) break;
        if (pts.length) { const cur = tracks.v[v.id] || []; const all = cur.concat(pts).sort((a, b) => a[0] - b[0]); const out = []; for (const p of all) { const q = out[out.length - 1]; if (q && p[0] - q[0] < 1) continue; if (q && q[4] === p[4] && q[5] === p[5] && q[6] === p[6] && dist(q[1], q[2], p[1], p[2]) < 6 && p[0] - q[0] < 90e3) continue; out.push(p); } tracks.v[v.id] = out.slice(-20000); n += pts.length; dirty = true; }
      } catch (e) { st.bfDone.delete(v.id); st.viga = 'Päeva ajalugu ei saanud: ' + e.message; break; }
    }
    flush(true); return n;
  }

  // ---------- automaatne „tehtud“ ----------
  // Lõigu katvus: kui suur osa lõigust (valitud sammuga) jääb kuhugi masina jäljele (punktid + lühikesed vahelõigud) raadiuse sisse
  function coverageTogether(geom, sources, radius, portions) {
    const segs = [];
    for (const { points, qualifies } of sources) {
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[i + 1];
        if (!qualifies(a)) continue;
        if (b && qualifies(b) && b[0] - a[0] <= MAX_GAP && dist(a[1], a[2], b[1], b[2]) <= 500) segs.push([a[1], a[2], b[1], b[2]]); else segs.push([a[1], a[2], a[1], a[2]]);
      }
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
    const lengths = geom.flatMap(line => line.slice(1).map((b, i) => dist(line[i][0], line[i][1], b[0], b[1])));
    const step = Math.max(8, lengths.reduce((sum, len) => sum + len, 0) / 4000);
    for (const line of geom) {
      let run;
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]], len = dist(a[0], a[1], b[0], b[1]);
        if (!len) continue;
        const n = Math.max(1, Math.ceil(len / step)), part = len / n;
        const at = f => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        for (let j = 0; j < n; j++) {
          tot += part;
          if (!near(...at((j + .5) / n))) { run = null; continue; }
          hit += part;
          if (!portions) continue;
          if (!run && portions.length < 400) {
            run = [at(j / n)];
            portions.push(run);
          }
          if (run) run.push(at((j + 1) / n));
        }
      }
    }
    return tot ? hit / tot : 0;
  }
  const coverage = (geom, points, radius, portions) => coverageTogether(geom, [{ points, qualifies: () => true }], radius, portions);

  function evaluate() {
    const d = load(), c = d.cfg, today = sday(now()); loadTracks(today);
    const out = { märgitud: [], lähtestatud: 0 };
    if ((!c.on && !dedicated().some(b=>b.token)) || !c.autoOn) return out;
    too.update((data, hist) => {
      const who = { nimi: 'GPS (Navirec)' };
      if (c.resetDaily) for (const l of data.loigud) if (!l.maarangud?.length && l.staatus === 'tehtud' && l.tehtud && l.tehtud.gps && sday(Date.parse(l.tehtud.t)) !== today) { l.staatus = 'ootel'; l.tehtud = null; out.lähtestatud++; }
      const cars = new Map();           // vehicleId → auto (ainult jälgitavad, RPE Halduse autoga seotud masinad)
      for (const vid of Object.keys(tracks.v)) { if (!c.on && !dedicated().some(b=>b.token && b.vehicle.id===vid)) continue; if (!tracked(vid, d, data)) continue; const a = carFor(vid, d, data); if (a) cars.set(vid, a); }
      if (!cars.size) return out.lähtestatud > 0;
      const pts = new Map(); for (const [vid] of cars) pts.set(vid, (tracks.v[vid] || []).filter(p => p[3] >= c.minSpeed && (!c.maxSpeed || p[3] <= c.maxSpeed) && p[4] !== 0 && inWindow(p[0])));
      let progressChanged = false;
      const tools = new Map(data.toolaadid?.map(tool => [tool.id, tool]) || []);
      for (const l of data.loigud) {
        if (!l.geom?.length) continue;
        const policy = tools.get(l.toolaadId)?.gpsLopp;
        const stamp = now(), date = new Date(stamp).toISOString();
        const measure = (use, after = 0) => {
          let best;
          const bb = l.geom.flat().reduce((b, q) => [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])], [90, 180, -90, -180]);
          for (const [vid, a] of use) {
            const sub = (pts.get(vid) || []).filter(q => q[0] >= after && q[1] >= bb[0] - .0006 && q[1] <= bb[2] + .0006 && q[2] >= bb[1] - .0012 && q[2] <= bb[3] + .0012);
            if (sub.length < 2 && !(sub.length && l.geom.flat().length < 3 && !l.maarangud?.length)) continue;
            const portions = l.maarangud?.length ? [] : undefined;
            const cv = coverage(l.geom, sub, c.radius, portions);
            if (!best || cv > best.cv) best = { cv, a, portions };
          }
          return best;
        };
        if (l.maarangud?.length) {
          for (const slot of l.maarangud) {
            if (c.resetDaily && slot.tehtud?.gps && sday(Date.parse(slot.tehtud.t)) !== today) {
              delete slot.tehtud;
              delete slot.gps;
              out.lähtestatud++;
            }
            if (slot.tehtud || !policy || slot.liik === 'tootaja') continue;
            const ids = slot.liik === 'auto' ? [slot.id] : require('./work-assignments').teamCars(data, slot.id);
            // Mitme autoga ühise määrangu lõpetamise kinnitab brigaad.
            const id = ids.length === 1 && ids[0];
            if (!id) continue;
            const best = measure([...cars].filter(([, car]) => car.id === id), Date.parse(slot.alates || '') || 0);
            if (!best) continue;
            const percent = Math.floor(best.cv * 100);
            if (percent > (slot.gps?.protsent || 0)) {
              slot.gps = { protsent: percent, meetrid: Math.round(l.pikkus * best.cv), geom: best.portions, allikas: 'navirec', aeg: date };
              progressChanged = true;
            }
            if (policy !== 'auto' || percent < c.share) continue;
            slot.tehtud = { t: date, kes: 'GPS: ' + best.a.nimi, gps: true, auto: id };
            hist(who, 'Masina töö tehtud (GPS)', `${l.nimi} · ${best.a.nimi} · ${percent}%`);
            out.märgitud.push({ id: l.id, nimi: l.nimi, auto: best.a.nimi, katvus: percent });
          }
          aggregate(l);
          continue;
        }
        if (l.juhtId || l.staatus === 'tehtud' || l.gpsPäev === today) continue;
        // Varem loodud määrangute jaoks jääb kehtima Navireci üldseadistus.
        if (policy && policy !== 'auto') continue;
        const use = l.autoId ? [...cars].filter(([, a]) => a.id === l.autoId) : l.tehnikaId ? [...cars].filter(([, a]) => l.komplektiAutod ? l.komplektiAutod.includes(a.id) : a.tehnikaId === l.tehnikaId) : [];
        const best = use.length ? measure(use) : null;
        if (best && best.cv * 100 >= c.share) {
          l.staatus = 'tehtud'; l.tehtud = { t: date, kes: 'GPS: ' + best.a.nimi, gps: true, auto: best.a.id }; l.gpsPäev = today;
          hist(who, 'Lõik tehtud (GPS)', `${l.nimi} – ${best.a.nimi}, katvus ${Math.round(best.cv * 100)}%`); out.märgitud.push({ id: l.id, nimi: l.nimi, auto: best.a.nimi, katvus: Math.round(best.cv * 100) });
        }
      }
      return progressChanged || out.märgitud.length > 0 || out.lähtestatud > 0;
    });
    if (out.märgitud.length || out.lähtestatud) { d.seis.viimaneMärge = now(); d.seis.märgitud = (d.seis.märgitud || 0) + out.märgitud.length; save(d); }
    return out;
  }

  // ---------- ajastaja ja serveri toimingud ----------
  const job = sched => sched.add({ name: 'gps-seire', every: () => { const c = load().cfg; return c.on && c.token || dedicated().some(b=>b.token) ? 30e3 : 0; }, run: async () => { ensure(); syncStreams(); if (st.connected || ownStreams.size) { await vehicles().catch(() => {}); await backfill().catch(() => {}); } const r = evaluate(); flush(false); return r.märgitud.length ? `Märgiti tehtuks: ${r.märgitud.map(x => x.nimi).join(', ')}` : 'ok'; } });
  const start = () => { try { syncStreams(); ensure(); } catch (e) { /* hiljem */ } };
  const stop = () => { for (const c of ownStreams.values()) c.abort(); ownStreams.clear(); run++; if (ctrl) try { ctrl.abort(); } catch (e) { /* kinni */ } if (retryT) clearTimeout(retryT); flush(true); };

  const pub = d => ({ on: d.cfg.on, tokenSet: !!d.cfg.token, tokenLõpp: d.cfg.token ? '…' + d.cfg.token.slice(-4) : '', account: d.cfg.account, autoOn: d.cfg.autoOn, radius: d.cfg.radius, share: d.cfg.share, minSpeed: d.cfg.minSpeed, maxSpeed: d.cfg.maxSpeed, resetDaily: d.cfg.resetDaily, dayStart: d.cfg.dayStart, winOn: d.cfg.winOn, winFrom: d.cfg.winFrom, winTo: d.cfg.winTo });
  function cars(d, data) {
    const th = id => (data.tehnika || []).find(t => t.id === id);
    return catalogRows().map(v => {
      const a = carFor(v.id, d, data), l = live.get(v.id), cf = d.veh[v.id] || {};
      const loike = a ? (data.loigud || []).filter(x => x.autoId ? x.autoId === a.id : (x.tehnikaId && x.tehnikaId === a.tehnikaId)).length : 0;
      return { vid: v.id, reg: v.reg, nimi: v.nimi, autoId: a ? a.id : '', auto: a ? a.nimi : '', käsitsi: !!d.map[v.id], jälgi: !!cf.on, signaal: cf.signal || null, signaalid: l ? l.raw || {} : {},
        tehnika: a && th(a.tehnikaId) ? th(a.tehnikaId).nimi : '', loike, asukoht: l ? { lat: l.lat, lon: l.lon, speed: l.speed, heading: l.heading, ms: l.ms, activity: l.activity } : null };
    });
  }
  function locations(data) {
    const state = load();
    if ((!state.cfg.on || !state.cfg.token) && !ownStreams.size) return [];
    const navCars = new Set(data.autod.filter(a => !a.gpsJuhtId).map(a => a.id));
    return cars(state, data).filter(car => navCars.has(car.autoId) && (state.cfg.on || state.seosed?.[car.autoId]?.token) && car.jälgi && car.asukoht)
      .map(({ vid, autoId, auto, reg, asukoht, signaal, signaalid }) => ({
        autoId, auto, reg, asukoht, allikas: 'navirec', syyde: ignitionValue(signaalid),
        tooSignaal: signaal ? signalLabel(signaal.liik, signalValue(signaal, signaalid)) : ''
      }));
  }
  const reportCache = new Map();
  async function report(options = {}) {
    const data = too.load(), state = load(), cfg = state.cfg, today = dayOf(now());
    const sameConnection = () => load().cfg.token === cfg.token && load().cfg.account === cfg.account;
    const area = data.piirkonnad?.find(a => a.id === options.piirkond);
    if (!area) throw err('Vali tööpiirkond', 404);
    const { from = today, to = from } = options, days = durationDays(from, to);
    if (!(days >= 1 && days <= 31) || from < '2000-01-01' || to > today) throw err('Vali kuni 31-päevane periood, mis lõpeb hiljemalt täna');
    const radius = options.radius === undefined ? cfg.radius : Number(options.radius);
    if (!Number.isFinite(radius) || radius < 8 || radius > 60) throw err('GPS-i kaugus peab olema 8–60 m');
    let connectionError = '';
    if (cfg.token) try { await vehicles(); } catch (e) { connectionError = e.message; }
    if (!sameConnection()) throw err('Navireci ühendus muutus. Käivita analüüs uuesti.', 409);
    const selected = new Set(Array.isArray(options.autod) ? options.autod.map(String) : []);
    const catalog = catalogRows().flatMap(v => {
      if ((!dedicated().some(b=>b.token && b.vehicle.id===v.id) && (!cfg.token || cfg.account && v.account && cfg.account !== v.account)) || !state.veh[v.id]?.on) return [];
      const auto = carFor(v.id, state, data);
      if (!auto) return [];
      const { id, nimi, number, varv, tehnikaId } = auto;
      return [{ vid: v.id, id, nimi, number, varv, tehnikaId }];
    });
    const choices = catalog.filter(c => selected.has(c.vid));
    if (choices.length > 32) throw err('Vali korraga kuni 32 masinat');
    if (!choices.length) return { catalog, rows: [], trips: [], from, to, today, configured: !!cfg.token || dedicated().some(b=>b.token), connectionError, threshold: cfg.share };
    const start = localMidnight(from), end = Math.min(now(), localMidnight(moveDay(to, 1)));
    const stored = [];
    for (let day = dayOf(start - cfg.dayStart * 3600e3); dateMs(day) <= dateMs(to); day = moveDay(day, 1)) {
      stored.push(day === tracks.day ? tracks.v : (readJSON(trackFile(day), null)?.v || {}));
    }
    const series = [], queue = choices.slice();
    async function worker() {
      while (queue.length) {
        const auto = queue.shift(), sig = state.veh[auto.vid]?.signal;
        const key = [cfg.account, auto.vid, from, to, JSON.stringify(sig)].join(':');
        let cached = reportCache.get(key), error = '';
        if (!cached || now() - cached.at > (to === today ? 30000 : 600000)) {
          try {
            cached = { at: now(), points: await historyPoints(auto.vid, start, end, sig, 15000) };
            if (sameConnection()) reportCache.set(key, cached);
            while (reportCache.size > 48) reportCache.delete(reportCache.keys().next().value);
          } catch (e) { error = e.message; }
        }
        const merged = new Map(), expected = signalKey(sig);
        const local = stored.flatMap(v => v[auto.vid] || []).map(p => p[5] != null && p[7] !== expected ? [p[0], p[1], p[2], p[3], p[4], null, p[6]] : p);
        for (const p of [...local, ...(cached?.points || [])]) {
          if (p[0] < start || p[0] >= end) continue;
          const previous = merged.get(p[0]);
          if (!previous || p[5] != null || previous[5] == null) merged.set(p[0], p);
        }
        series.push({ auto, signal: !!sig?.f, kind: sig?.liik || 'muu', error, points: [...merged.values()].sort((a, b) => a[0] - b[0]) });
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (!sameConnection()) throw err('Navireci ühendus muutus. Käivita analüüs uuesti.', 409);
    for (const s of series) s.work = new Set(s.points.filter(p => (!s.signal || p[5] === 1) && p[3] >= cfg.minSpeed && (!cfg.maxSpeed || p[3] <= cfg.maxSpeed) && inWindow(p[0], cfg)));
    const rows = workCoverage({ data, area, series, coverageTogether, radius, threshold: cfg.share });
    const areaOnly = options.areaOnly !== false;
    const [south, west, north, east] = area.bbox || [57, 21, 60.5, 29];
    const inArea = ([, lat, lon]) => lat >= south && lat <= north && lon >= west && lon <= east;
    const trips = choices.map(c => {
      const s = series.find(item => item.auto.vid === c.vid);
      return { vid: c.vid, autoId: c.id, nimi: c.nimi, number: c.number, varv: c.varv, kind: s.kind, signal: s.signal,
        error: s.error, ...summarizeTrack(s.points, s.kind, areaOnly ? inArea : undefined) };
    });
    return { catalog, rows, trips, from, to, today, areaOnly, configured: !!cfg.token || dedicated().some(b=>b.token), connectionError, threshold: cfg.share };
  }
  async function route(c) {
    const { req, res, method, send, readBody, me, A, rights: r } = c; const p = c.parts;   // p[0] === 'gps'
    const edit = () => { if (!r.muuda) throw err('Seda saab teha ainult planeerija', 403); };
    const see = () => { if (!r.muuda && !r.kaik) throw err('Pole õigust', 403); };
    const d = load();
    if (p[1]==='seos' && p[2] && ['GET','POST'].includes(method)) {
      edit();
      return send(res,200,await carBinding(p[2], method==='GET'?null:await readBody(req,4096)));
    }
    if (p.length === 1 && method === 'GET') {
      see(); const data = too.load();
      const mine = catalogRows().length ? cars(d, data).filter(x => x.autoId && x.jälgi) : [];
      const out = { on: (d.cfg.on && !!d.cfg.token) || ownStreams.size > 0, ühendatud: st.connected, viimane: st.viimane, autod: mine.filter(x => x.asukoht), märge: d.seis.viimaneMärge || 0 };
      if (r.muuda) Object.assign(out, { seaded: pub(d), olek: { viga: st.viga, ühendatud: st.ühendatud, viimane: st.viimane, autosid: veh.list.length, seotud: mine.length, viimaneMärge: d.seis.viimaneMärge || 0, märgitud: d.seis.märgitud || 0 } });
      return send(res, 200, out);
    }
    if (p[1] === 'jalg' && method === 'GET') {
      see(); const data = too.load(); loadTracks(sday(now())); const o = {};
      for (const [vid, arr] of Object.entries(tracks.v)) { if (!tracked(vid, d, data)) continue; const a = carFor(vid, d, data); if (!a || a.gpsJuhtId) continue; const step = Math.max(1, Math.ceil(arr.length / 600)); o[a.id] = arr.filter((_, i) => i % step === 0 || i === arr.length - 1).map(q => [q[1], q[2]]); }
      return send(res, 200, { jäljed: o });
    }
    if (p[1] === 'analuus' && ['GET', 'POST'].includes(method)) {
      see();
      const options = method === 'POST' ? await readBody(req, 8192) : Object.fromEntries(new URL(req.url, 'http://x').searchParams);
      return send(res, 200, await report(options));
    }
    if (p[1] === 'diagnostika' && method === 'GET') {
      see();
      const data = too.load();
      return send(res, 200, {
        seadistatud: !!d.cfg.token, on: d.cfg.on, ühendatud: st.connected, viimane: st.viimane,
        ühenduseAeg: st.ühendatud, viga: st.viga, katseid: st.katseid,
        autod: cars(d, data).filter(a => a.autoId && a.jälgi).map(a => ({
          auto: a.auto, reg: a.reg, viimane: a.asukoht?.ms, signaal: a.signaal ? signalLabel(a.signaal.liik, signalValue(a.signaal, a.signaalid)) : 'Määramata',
          syyde: ignitionValue(a.signaalid)
        }))
      });
    }
    if (p[1] === 'seaded' && method === 'POST') {
      edit(); const b = await readBody(req, 8192), was = d.cfg, next = cleanCfg(b, was);
      if (next.on && !next.token) throw err('Autode jälgimiseks lisa Navireci API token.');
      if (b.kontrolliToken === true && next.token && next.token !== was.token) {
        const response = await api('/vehicles/?active=true', { token: next.token, timeout: 12000 });
        const list = await response.json().catch(() => null);
        if (!Array.isArray(list) && !Array.isArray(list?.results)) throw err('Navirec ei tagastanud autode nimekirja. Proovi uuesti.', 502);
        if (d.cfg !== was) throw err('Navireci seaded vahepeal muutusid. Ava seaded uuesti.', 409);
      }
      d.cfg = next; save(d);
      if (was.token !== d.cfg.token || was.account !== d.cfg.account) { veh = { at: 0, list: [] }; live.clear(); reportCache.clear(); }
      A && A('GPS (Navirec) seaded', d.cfg.on ? 'sees' : 'väljas'); st.katseid = 0; run++; if (ctrl) { try { ctrl.abort(); } catch (e) { /* kinni */ } } if (retryT) { clearTimeout(retryT); retryT = null; } ensure();
      return send(res, 200, { seaded: pub(d) });
    }
    if (p[1] === 'test' && method === 'POST') {
      edit(); const list = await vehicles(true), data = too.load();
      return send(res, 200, { autosid: list.length, autod: cars(d, data).map(({ asukoht, ...x }) => x) });
    }
    if (p[1] === 'seo' && method === 'POST') {
      edit(); const b = await readBody(req, 2048), vid = cl(b.vid, 60); if (!ID.test(vid)) throw err('Vigane auto');
      if (dedicated().some(b=>b.vehicle.id===vid)) throw err('Muuda seost auto seadetes',409);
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
        else { const f = cl(g.f, 40); if (!/^[a-z][a-z0-9_]{1,39}$/.test(f) || !SIGNAL_KEYS.test(f)) throw err('Vigane signaal'); const op = ['on', 'off', 'gt', 'lt'].includes(g.op) ? g.op : 'on'; cf.signal = { f, op, v: num(g.v, 0), liik: ['sahk', 'puistur'].includes(g.liik) ? g.liik : 'muu' }; }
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
