'use strict';
// Kaamerad ja hoiatused (kaardimoodul „Kaart / Tööjaotus“).
//  • Kaamerate register: nimi, asukoht, pildi aadress (avalik teekaamera või oma kaamera). Andmed: DATA_DIR/too/kaamerad.json.
//  • Pildi vahendus: server küsib pildi ise (brauser ei vaja välist ligipääsu) ja hoiab seda lühikest aega vahemälus.
//  • Seire: ajastaja vaatab piirkondade ilma (Open-Meteo) ja soovi korral kaamerapilte (Claude pildi lugemine, kui tehisaru
//    võti on seadetes) ning saadab muutuse korral hoiatuskirja. Sama hoiatust ei korrata enne, kui olukord on vahepeal lõppenud
//    või „vaikuse“ aeg läbi.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const err = (m, code = 400) => Object.assign(new Error(m), { code });
const cl = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const newId = () => crypto.randomBytes(5).toString('hex');
const ID = /^[a-f0-9]{10}$/;
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const METEO = () => process.env.RPE_METEO_URL || 'https://api.open-meteo.com/v1/forecast';
// Transpordiameti TarkTee: ametlik teekaamerate kiht (ArcGIS REST). Pildi fail on <alus>/images/<image_path>; image_path muutub iga pildiga.
const TARKTEE = () => String(process.env.RPE_TARKTEE_URL || 'https://tarktee.transpordiamet.ee').replace(/\/+$/, '');
const TT_LAYER = () => TARKTEE() + '/tarktee/rest/services/tram/road_cameras/MapServer/0/query';
const AI_BASE = () => String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '');
const MAX_IMG = 4e6;
const IMG_TTL = 45e3;

const DEF = { on: false, saajad: [], tee: true, lumi: true, lumiEnne: true, jaa: true, tuul: false, tuulMs: 15, lumiCm: 0.1, ai: false, intervall: 15, vaikus: 180 };
const SNOW = new Set([71, 73, 75, 77, 85, 86]);
const FREEZE = new Set([56, 57, 66, 67]);
const TEE_JARK = { kuiv: 0, marg: 1, lumine: 2, jaine: 3 };
const TEE_NIMI = { kuiv: 'kuiv', marg: 'märg', lumine: 'lumine', jaine: 'jäine / libe' };
// Teeilmajaama teeseis (TarkTee road_status) → hoiatuse aste: 0 kuiv, 1 märg/töödeldud, 2 külmunud/lumine, 3 jää
const TT_RANK = st => { const x = String(st || '').toUpperCase(); if (!x) return -1; if (/ICE/.test(x)) return 3; if (/FROST|SNOW|SLUSH/.test(x)) return 2; if (/MOIST|WET|CHEMICAL/.test(x)) return 1; return 0; };
const TT_NIMI = st => { const x = String(st || '').toUpperCase(); return /ICE/.test(x) ? 'jäine' : /FROST/.test(x) ? 'külmunud / härmatis' : /SNOW|SLUSH/.test(x) ? 'lumine / lörts' : /CHEMICAL/.test(x) ? 'märg, soolatud' : /WET/.test(x) ? 'märg' : /MOIST/.test(x) ? 'niiske' : /DRY/.test(x) ? 'kuiv' : 'teadmata'; };
const mõõteaeg = v => typeof v === 'number' ? v : Date.parse(v);
const värske = (aeg, now) => { const age = now - mõõteaeg(aeg); return age >= -5 * 60e3 && age <= 60 * 60e3; };

const num = (v, d) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d; };
function cleanCfg(b, old) {
  const o = Object.assign({}, DEF, old || {});
  const bool = (k) => { if (b[k] !== undefined) o[k] = !!b[k]; };
  ['on', 'tee', 'lumi', 'lumiEnne', 'jaa', 'tuul', 'ai'].forEach(bool);
  if (b.saajad !== undefined) {
    const list = (Array.isArray(b.saajad) ? b.saajad : String(b.saajad).split(/[\s,;]+/)).map(s => String(s).trim().toLowerCase()).filter(Boolean);
    const bad = list.find(a => !EMAIL.test(a)); if (bad) throw err(`E-posti aadress „${cl(bad, 60)}“ pole korrektne`);
    o.saajad = [...new Set(list)].slice(0, 20);
  }
  if (b.tuulMs !== undefined) o.tuulMs = Math.min(40, Math.max(5, num(b.tuulMs, DEF.tuulMs)));
  if (b.lumiCm !== undefined) o.lumiCm = Math.min(5, Math.max(0.05, num(b.lumiCm, DEF.lumiCm)));
  if (b.intervall !== undefined) o.intervall = Math.min(180, Math.max(5, Math.round(num(b.intervall, DEF.intervall))));
  if (b.vaikus !== undefined) o.vaikus = Math.min(1440, Math.max(10, Math.round(num(b.vaikus, DEF.vaikus))));
  return o;
}
function cleanCam(b, d) {
  const lat = num(b.lat, NaN), lon = num(b.lon, NaN);
  if (!(lat >= 57 && lat <= 60.5 && lon >= 21 && lon <= 29)) throw err('Asukoht peab olema Eestis (laius 57–60,5, pikkus 21–29)');
  const nimi = cl(b.nimi, 80); if (!nimi) throw err('Kaamera nimi puudub');
  const url = cl(b.url, 600);
  if (url) { try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw 0; if (/^(169\.254\.|0\.|127\.)|^localhost$/i.test(u.hostname)) throw 1; } catch (e) { throw err(e === 1 ? 'Seda aadressi ei saa kasutada' : 'Pildi aadress peab algama http:// või https://'); } }
  const pid = b.piirkondId ? String(b.piirkondId) : '';
  if (pid && !ID.test(pid)) throw err('Vigane piirkond');
  return { nimi, lat: +lat.toFixed(6), lon: +lon.toFixed(6), url, piirkondId: pid };
}

// Ilmaandmete põhjal hoiatused (puhas funktsioon, testitav). ilm: { temp, sadu, lumi, kood, tuul, puhang, lumiJargmised }
function hindaIlm(ilm, cfg, nimi) {
  const out = []; if (!ilm) return out;
  const snowing = (ilm.lumi >= cfg.lumiCm) || SNOW.has(ilm.kood);
  if (cfg.lumi && snowing) out.push({ key: 'lumi', tase: 'info', pealkiri: `Lumi sajab – ${nimi}`, tekst: `Praegu sajab lund (${ilm.lumi ?? 0} cm/h, õhk ${ilm.temp} °C). Kontrolli teede olukorda ja vajadusel saada tehnika välja.` });
  if (cfg.lumiEnne && !snowing && (ilm.lumiJargmised || 0) >= 0.2) out.push({ key: 'lumienne', tase: 'info', pealkiri: `Lähitundidel tuleb lund – ${nimi}`, tekst: `Prognoosi järgi sajab kolme tunni jooksul umbes ${(+ilm.lumiJargmised).toFixed(1)} cm lund (õhk ${ilm.temp} °C).` });
  if (cfg.jaa && (FREEZE.has(ilm.kood) || (ilm.temp <= 0.5 && ilm.sadu > 0 && !snowing))) out.push({ key: 'jaa', tase: 'oht', pealkiri: `Libedusoht – ${nimi}`, tekst: `Sajuga külmal õhul (${ilm.temp} °C, sadu ${ilm.sadu} mm) tekib jäide. Teed võivad olla väga libedad.` });
  const wind = Math.max(ilm.puhang || 0, ilm.tuul || 0);
  if (cfg.tuul && wind >= cfg.tuulMs) out.push({ key: 'tuul', tase: 'info', pealkiri: `Tugev tuul – ${nimi}`, tekst: `Tuul ${ilm.tuul} m/s, puhangutes kuni ${ilm.puhang ?? ilm.tuul} m/s${snowing ? ' – koos lumega tekib tuisk' : ''}.` });
  return out;
}
// Kaamerapildi tõlgendus (tehisaru vastus) → hoiatused, võrreldes eelmise seisuga
function hindaKaamera(uus, eel, cam) {
  const out = []; if (!uus) return out;
  const jEel = eel && TEE_JARK[eel.tee] !== undefined ? TEE_JARK[eel.tee] : null, jUus = TEE_JARK[uus.tee];
  if (jUus !== undefined && jEel !== null && jUus > jEel && jUus >= 2) out.push({ key: 'kam-tee:' + cam.id, tase: jUus >= 3 ? 'oht' : 'info', pealkiri: `Tee olud halvenesid – ${cam.nimi}`, tekst: `Kaamera pildil on tee nüüd ${TEE_NIMI[uus.tee]} (enne: ${TEE_NIMI[eel.tee]}).${uus.kommentaar ? ' ' + uus.kommentaar : ''}` });
  if (uus.lumi_sajab && !(eel && eel.lumi_sajab)) out.push({ key: 'kam-lumi:' + cam.id, tase: 'info', pealkiri: `Kaamera näeb lumesadu – ${cam.nimi}`, tekst: `Kaamera pildil on näha lumesadu.${uus.kommentaar ? ' ' + uus.kommentaar : ''}` });
  if (uus.nahtavus === 'halb' && !(eel && eel.nahtavus === 'halb')) out.push({ key: 'kam-naht:' + cam.id, tase: 'oht', pealkiri: `Halb nähtavus – ${cam.nimi}`, tekst: `Kaamera pildil on nähtavus halb (tuisk, udu või tihe sadu).${uus.kommentaar ? ' ' + uus.kommentaar : ''}` });
  return out;
}

function makeKaamerad({ dataDir, readJSON, writeJSON, sendMail, smtpCfg, aiCfg, areas, appUrl, fetchImpl, now }) {
  const DIR = path.join(dataDir, 'too'); fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, 'kaamerad.json');
  const VISION = path.join(DIR, 'kaamera-hinnangud.json');
  const analysing = new Map(), attempts = new Map();
  const doFetch = (...a) => (fetchImpl || fetch)(...a);
  const clock = now || Date.now;
  const load = () => { const d = readJSON(FILE, null) || {}; return { kaamerad: d.kaamerad || [], hoiatused: Object.assign({}, DEF, d.hoiatused || {}), seis: d.seis || { aktiivne: {}, saadetud: {}, kam: {}, ilm: {}, viimane: null }, ajalugu: d.ajalugu || [] }; };
  const save = d => { d.ajalugu = d.ajalugu.slice(-100); writeJSON(FILE, d); };
  const cache = new Map(); // id → { t, buf, type }
  let busy = false;

  async function fetchImage(url, ms = 12000) {
    const r = await doFetch(url, { signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'RPE-Haldus/1.0', Accept: 'image/*' } });
    if (!r.ok) throw err(`Kaamera vastas veaga ${r.status}`, 502);
    const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) throw err('Aadress ei andnud pilti (kontrolli, et see on otse pildi aadress)', 502);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_IMG) throw err('Kaamera pilt on liiga suur', 502);
    return { buf, type };
  }
  // TarkTee kaamera hetkeandmed (pildi tee, teeseis, temperatuurid). Vahemälu 60 s.
  const info = new Map();
  const jaamCache = new Map();
  async function tarkteeInfo(cam) {
    const t = clock(), c = info.get(cam.id); if (c && t - c.t < 60e3) return c.v;
    const q = new URLSearchParams({ where: 'objectid=' + parseInt(cam.valineId, 10), outFields: 'site_name,image_path,image_time,road_status,road_status_aggregate,road_temp,air_temp,weather_time,weather_station_id,closest_weather_station', returnGeometry: 'false', f: 'json' });
    const r = await doFetch(TT_LAYER() + '?' + q, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'RPE-Haldus/1.0' } }); if (!r.ok) throw err('TarkTee vastas veaga ' + r.status, 502);
    const j = await r.json(), f = j.features && j.features[0]; if (!f) throw err('TarkTee ei tunne seda kaamerat enam (impordi piirkond uuesti)', 404);
    const a = f.attributes, v = { pilt: a.image_path || '', piltAeg: a.image_time || null, tee: a.road_status || null, teeAste: TT_RANK(a.road_status), teeNimi: TT_NIMI(a.road_status), teeTemp: a.road_temp ?? null, ohuTemp: a.air_temp ?? null, ilmaAeg: a.weather_time || null, jaam: a.closest_weather_station || '', jaamId: Number(a.weather_station_id) || null };
    info.set(cam.id, { t, v }); return v;
  }
  async function jaamad(ids, bbox) {
    const key = ids.length ? ids.join(',') : bbox.join(',');
    const cached = jaamCache.get(key), stamp = clock();
    if (cached && stamp - cached.stamp < 90e3) return cached.request;
    const request = loeJaamad(ids, bbox).catch(e => {
      if (jaamCache.get(key)?.request === request) jaamCache.delete(key);
      throw e;
    });
    jaamCache.set(key, { stamp, request });
    if (jaamCache.size > 64) jaamCache.delete(jaamCache.keys().next().value);
    return request;
  }
  async function loeJaamad(ids, bbox) {
    const q = new URLSearchParams({
      where: ids.length ? 'objectid IN (' + ids.join(',') + ')' : '1=1',
      outFields: 'objectid,site_name,road_status,road_temp,air_temp,air_humidity,wind_speed,measurement_time,precipitation_type,precipitation_intensity',
      returnGeometry: 'false', resultRecordCount: '20', f: 'json'
    });
    if (!ids.length) {
      const [south, west, north, east] = bbox;
      q.set('geometry', `${west},${south},${east},${north}`);
      q.set('geometryType', 'esriGeometryEnvelope'); q.set('inSR', '4326');
    }
    const r = await doFetch(TARKTEE() + '/tarktee/rest/services/tram/road_weather_stations/MapServer/0/query?' + q, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j.features)) throw new Error('Teeilmajaamade andmed puuduvad');
    return j.features.map(({ attributes: a }) => {
      const air = a.air_temp, rh = a.air_humidity, aeg = a.measurement_time ?? null;
      const k = Number.isFinite(air) && Number.isFinite(rh) && rh > 0 && rh <= 100 ? Math.log(rh / 100) + 17.625 * air / (243.04 + air) : null;
      return { id: Number(a.objectid), nimi: a.site_name, tee: TT_NIMI(a.road_status), teeTemp: a.road_temp ?? null, ohuTemp: air ?? null,
        niiskus: rh ?? null, tuul: a.wind_speed ?? null, aeg, kaste: k === null ? null : 243.04 * k / (17.625 - k),
        lumesadu: a.precipitation_type === 'SNOW' && a.precipitation_intensity > 0 && värske(aeg, clock()) };
    });
  }
  async function teeolud(area) {
    const [south, west, north, east] = area.bbox;
    const cams = load().kaamerad.filter(c => c.piirkondId === area.id || (!c.piirkondId && c.lat >= south && c.lat <= north && c.lon >= west && c.lon <= east)).slice(0, 24);
    const cameraRows = await Promise.all(cams.map(async c => {
      let info = null, viga = '';
      if (c.allikas === 'tarktee') {
        try { const i = await tarkteeInfo(c); const { pilt, ...details } = i; info = details; }
        catch (e) { viga = e.message; }
      }
      return { id: c.id, nimi: c.nimi, pilt: !!(c.url || c.allikas === 'tarktee'), info, viga };
    }));
    const ids = [...new Set(cameraRows.map(c => c.info?.jaamId).filter(id => Number.isInteger(id) && id > 0))].sort((a, b) => a - b);
    let rows = [], stationError = '';
    try { rows = await jaamad(ids, area.bbox); } catch (e) { stationError = 'Teeilmajaamu ei saanud värskendada.'; }
    return { kaamerad: cameraRows, jaamad: rows, stationError, updated: clock(), source: 'Transpordiameti TarkTee' };
  }
  async function pilt(cam) {
    const t = clock(), c = cache.get(cam.id);
    let url = cam.url, captured = null;
    if (cam.allikas === 'tarktee') { const i = await tarkteeInfo(cam); if (!i.pilt) throw err('Kaamera pilti pole praegu saadaval', 404); if (!/^[\w\-/.]+$/.test(i.pilt) || i.pilt.includes('..')) throw err('Vigane pildi tee', 502); url = TARKTEE() + '/images/' + i.pilt; captured = i.piltAeg; }
    if (!url) throw err('Sellel kaameral pole pildi aadressi', 404);
    if (c && c.url === url && t - c.t < IMG_TTL) return c;
    try { const r = await fetchImage(url); const e = { t, url, captured, ...r }; cache.set(cam.id, e); return e; }
    catch (e) { if (c && t - c.t < 10 * 60e3) return c; throw e.code ? e : err('Kaamera pilti ei saanud: ' + e.message, 502); }
  }

  // ----- TarkTee import: kaamerad piirkonna kaadris -----
  async function impordiTarktee(bbox, pid) {
    const [s, w, n, e] = bbox.map(Number);
    const q = new URLSearchParams({ where: '1=1', geometry: `${w},${s},${e},${n}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'objectid,site_name', returnGeometry: 'true', outSR: '4326', f: 'json' });
    let j; try { const r = await doFetch(TT_LAYER() + '?' + q, { signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'RPE-Haldus/1.0' } }); if (!r.ok) throw new Error('HTTP ' + r.status); j = await r.json(); } catch (x) { throw err('TarkTee teekaamerate teenus ei vasta: ' + x.message, 502); }
    if (j.error) throw err('TarkTee teenus andis vea: ' + cl(j.error.message, 120), 502);
    const feats = Array.isArray(j.features) ? j.features : [];
    const d = load(); let lisatud = 0, uuendatud = 0;
    feats.forEach((f, i) => {
      const at = f.attributes || {}, g = f.geometry || {}, lon = num(g.x, NaN), lat = num(g.y, NaN);
      if (!(lat >= 57 && lat <= 60.5 && lon >= 21 && lon <= 29) || at.objectid == null) return;
      const ext = String(at.objectid), old = d.kaamerad.find(c => c.allikas === 'tarktee' && c.valineId === ext);
      const v = { nimi: cl(at.site_name, 80) || 'Teekaamera ' + ext, lat: +lat.toFixed(6), lon: +lon.toFixed(6), url: '', piirkondId: pid || '' };
      if (old) { Object.assign(old, v); uuendatud++; } else { d.kaamerad.push({ id: newId(), ...v, allikas: 'tarktee', valineId: ext, loodud: new Date(clock()).toISOString() }); lisatud++; }
    });
    save(d);
    return { leitud: feats.length, lisatud, uuendatud };
  }

  // ----- seire -----
  async function ilmPiirkonnale(a) {
    const la = (a.bbox[0] + a.bbox[2]) / 2, lo = (a.bbox[1] + a.bbox[3]) / 2;
    const q = new URLSearchParams({ latitude: la.toFixed(3), longitude: lo.toFixed(3), current: 'temperature_2m,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m', hourly: 'snowfall', forecast_hours: '4', wind_speed_unit: 'ms', timezone: 'UTC' });
    const r = await doFetch(METEO() + '?' + q, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
    const j = await r.json(), c = j.current || {}, h = (j.hourly && j.hourly.snowfall) || [];
    return { temp: c.temperature_2m, sadu: c.precipitation, lumi: c.snowfall, kood: c.weather_code, tuul: c.wind_speed_10m, puhang: c.wind_gusts_10m, lumiJargmised: h.slice(1, 4).reduce((s, x) => s + (+x || 0), 0), aeg: c.time };
  }
  const AI_PROMPT = 'Sa vaatad Eesti teekaamera pilti talihoolduse jälgimiseks. Vasta AINULT JSON-iga: {"tee":"kuiv|marg|lumine|jaine","lumi_sajab":true|false,"nahtavus":"hea|kesine|halb","kommentaar":"üks lühike eestikeelne lause"}. ' +
    'Hinda sõidutee pinda eraldi teepeenrast. Kasuta väärtust jaine ainult nähtavate jää tunnuste korral. Foto ei kinnita mõõdetud libedust ega musta jää olemasolu. Kui pilti ei saa kindlalt tõlgendada, pane tee väärtuseks null ja lumi_sajab false.';
  async function aiPilt(cfg, buf, type) {
    const r = await doFetch(AI_BASE() + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(60000), headers: { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.model || 'claude-sonnet-5-5', max_tokens: 300, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: type, data: buf.toString('base64') } }, { type: 'text', text: AI_PROMPT }] }] }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j.error && j.error.message) || 'AI HTTP ' + r.status);
    const txt = (j.content || []).map(x => x.text || '').join(''), m = /\{[\s\S]*\}/.exec(txt); if (!m) throw new Error('Tehisaru vastus polnud loetav');
    const o = JSON.parse(m[0]);
    return { tee: TEE_JARK[o.tee] !== undefined ? o.tee : null, lumi_sajab: o.lumi_sajab === true, nahtavus: ['hea', 'kesine', 'halb'].includes(o.nahtavus) ? o.nahtavus : null, kommentaar: cl(o.kommentaar, 160) };
  }

  async function analyse(cam) {
    if (analysing.has(cam.id)) return analysing.get(cam.id);
    const cfg = aiCfg?.();
    if (!load().hoiatused.ai || !cfg?.key) throw err('Lülita Kaart → Teavitused all pildianalüüs sisse ja seadista tehisaru võti.', 409);
    const existing = (readJSON(VISION, {}) || {})[cam.id];
    const t = clock();
    if (attempts.has(cam.id) && t - attempts.get(cam.id) < 5 * 60e3) {
      if (existing) return existing;
      throw err('Kaamera eelmine analüüs oli hiljuti. Proovi mõne minuti pärast.', 429);
    }
    if (analysing.size >= 2) throw err('Kaamerapiltide analüüs on hõivatud. Proovi uuesti.', 429);
    attempts.set(cam.id, t);
    if (attempts.size > 256) attempts.delete(attempts.keys().next().value);
    const pending = (async () => {
      const p = await pilt(cam);
      if (cam.allikas === 'tarktee' && !värske(p.captured, t)) throw err('TarkTee kaamerast puudub värske pilt.', 409);
      const hash = crypto.createHash('sha256').update(p.buf).digest('hex');
      if (existing?.hash === hash && t - Date.parse(existing.aeg) <= 45 * 60e3) return existing;
      const result = await aiPilt(cfg, p.buf, p.type);
      const stored = { ...result, hash, aeg: new Date(p.captured || p.t).toISOString() };
      const all = readJSON(VISION, {}) || {};
      all[cam.id] = stored; writeJSON(VISION, all);
      return stored;
    })().finally(() => analysing.delete(cam.id));
    analysing.set(cam.id, pending);
    return pending;
  }
  const publicVision = k => k ? { tee: k.tee ? TEE_NIMI[k.tee] : null, lumi: !!k.lumi_sajab, nahtavus: k.nahtavus || null, kommentaar: k.kommentaar || '', aeg: k.aeg } : null;

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function saada(cfg, h, linkBase) {
    const smtp = smtpCfg(); const text = `${h.tekst}\n\nAeg: ${new Date(clock()).toLocaleString('et-EE', { timeZone: 'Europe/Tallinn' })}${linkBase ? '\nKaart: ' + linkBase + '/#/toojaotus' : ''}\n\nSee on RPE Halduse automaatne hoiatus. Saajaid ja reegleid muudad: Kaart → Seaded → Kaamerad ja hoiatused.`;
    const html = `<p><b>${esc(h.pealkiri)}</b></p><p>${esc(h.tekst)}</p><p style="color:#666;font-size:12px">${esc(new Date(clock()).toLocaleString('et-EE', { timeZone: 'Europe/Tallinn' }))} · automaatne hoiatus${linkBase ? ` · <a href="${esc(linkBase)}/#/toojaotus">ava kaart</a>` : ''}</p>`;
    const res = { ok: [], viga: [] };
    for (const to of cfg.saajad) { try { await sendMail(smtp, { to, subject: '⚠ ' + h.pealkiri, text, html }); res.ok.push(to); } catch (e) { res.viga.push(`${to}: ${e.message}`); } }
    return res;
  }

  // Üks seirering. kuiv=true: ei saada kirju ega muuda aktiivsete hoiatuste seisu (kontrolli nupp).
  async function kontrolli({ kuiv = false, linkBase = null } = {}) {
    if (busy) return { markus: 'Eelmine kontroll käib veel', tulemus: [], saadetud: [], aktiivsed: [], viimane: null };
    busy = true;
    try {
      const d = load(), cfg = d.hoiatused, t = clock(), tulemus = [], aktiivsed = new Set(), seis = d.seis;
      seis.aktiivne = seis.aktiivne || {}; seis.saadetud = seis.saadetud || {}; seis.kam = seis.kam || {}; seis.ilm = seis.ilm || {};
      const ai = cfg.ai && aiCfg && aiCfg();
      const kandidaadid = []; // { key, h, kontekst }
      for (const a of areas()) {
        const [south, west, north, east] = a.bbox;
        const cams = d.kaamerad.filter(c => c.piirkondId === a.id || (!c.piirkondId && c.lat >= south && c.lat <= north && c.lon >= west && c.lon <= east));
        let ilm = null; try { ilm = await ilmPiirkonnale(a); seis.ilm[a.id] = Object.assign({}, ilm, { nimi: a.nimi }); } catch (e) { tulemus.push({ piirkond: a.nimi, viga: 'Ilma ei saanud: ' + e.message }); }
        if (ilm) for (const h of hindaIlm(ilm, cfg, a.nimi)) kandidaadid.push({ ...h, key: h.key + ':' + a.id });
        // Transpordiameti teeilmajaamade ametlik teeseis (ka ilma tehisaruta): uus külmunud/lumine/jäine kaamera → hoiatus
        const bad = []; for (const c of cams.filter(x => x.allikas === 'tarktee')) { try { const i = await tarkteeInfo(c); tulemus.push({ kaamera: c.nimi, tee: i.tee, teeAste: i.teeAste }); if (i.teeAste >= 2) bad.push({ id: c.id, nimi: c.nimi, teeNimi: i.teeNimi, aste: i.teeAste, temp: i.teeTemp }); } catch (e) { tulemus.push({ kaamera: c.nimi, viga: e.message }); } }
        if (cfg.tee && cams.some(x => x.allikas === 'tarktee')) {
          seis.tee = seis.tee || {}; const prev = seis.tee[a.id] || []; seis.tee[a.id] = bad.map(x => x.id);
          if (bad.length) kandidaadid.push({ key: 'tee:' + a.id, force: bad.some(x => !prev.includes(x.id)), tase: bad.some(x => x.aste >= 3) ? 'oht' : 'info', pealkiri: `Teeolud halvenesid – ${a.nimi}`, tekst: 'Teeilmajaamade järgi on teepind: ' + bad.map(x => `${x.nimi} – ${x.teeNimi}${x.temp != null ? ` (tee ${x.temp} °C)` : ''}`).join('; ') + '.' });
        }
        if (ai?.key) for (const c of cams.filter(x => x.url || x.allikas === 'tarktee').slice(0, 6)) {
          try {
            const eel = seis.kam[c.id], uus = await analyse(c);
            const rec = { ...uus }; delete rec.hash; seis.kamNaha = seis.kamNaha || {}; seis.kamNaha[c.id] = rec;
            if (!kuiv) seis.kam[c.id] = rec; // võrdlusseis muutub ainult päris seirel (kontrolli-nupp ei summuta hoiatust)
            tulemus.push({ kaamera: c.nimi, tee: uus.tee, lumi_sajab: uus.lumi_sajab, nahtavus: uus.nahtavus });
            for (const h of hindaKaamera(uus, eel, c)) kandidaadid.push(h);
          } catch (e) { tulemus.push({ kaamera: c.nimi, viga: e.message }); }
        }
      }
      const saadetud = [];
      for (const k of kandidaadid) {
        aktiivsed.add(k.key);
        const uus = k.force || !seis.aktiivne[k.key], vaikus = (seis.saadetud[k.key] || 0) + cfg.vaikus * 60e3 > t;
        tulemus.push({ hoiatus: k.pealkiri, uus, vaikusel: uus && vaikus });
        if (kuiv || !uus || vaikus) continue;
        if (cfg.on && cfg.saajad.length) {
          const r = await saada(cfg, k, linkBase);
          d.ajalugu.push({ aeg: new Date(t).toISOString(), tase: k.tase, pealkiri: k.pealkiri, tekst: k.tekst, saadetud: r.ok.length, viga: r.viga.slice(0, 3) });
          if (r.ok.length) seis.saadetud[k.key] = t; saadetud.push(k.pealkiri);
        } else d.ajalugu.push({ aeg: new Date(t).toISOString(), tase: k.tase, pealkiri: k.pealkiri, tekst: k.tekst, saadetud: 0, markus: cfg.on ? 'Saajaid pole' : 'Hoiatused on väljas' });
      }
      if (kuiv) { const d2 = load(); d2.seis.ilm = seis.ilm; d2.seis.kamNaha = Object.assign({}, d2.seis.kamNaha, seis.kamNaha); d2.seis.viimaneKontroll = new Date(t).toISOString(); save(d2); }
      if (!kuiv) {
        for (const k of Object.keys(seis.aktiivne)) if (!aktiivsed.has(k)) delete seis.aktiivne[k];
        for (const k of aktiivsed) seis.aktiivne[k] = seis.aktiivne[k] || t;
        seis.viimane = new Date(t).toISOString(); seis.viimaneKontroll = seis.viimane; save(d);
      }
      return { tulemus, saadetud, aktiivsed: [...aktiivsed], viimane: seis.viimane };
    } finally { busy = false; }
  }

  const avalik = (c) => ({ id: c.id, nimi: c.nimi, lat: c.lat, lon: c.lon, piirkondId: c.piirkondId, pilt: !!c.url || c.allikas === 'tarktee', allikas: c.allikas || 'kasitsi', url: c.url });

  async function route(c) {
    const { req, res, method, send, readBody, me, A, rights: r } = c; const p = c.parts; // p[0] === 'kaamerad'
    const edit = () => { if (!r.muuda) throw err('Seda saab teha ainult planeerija', 403); };
    const d = load();
    if (p.length === 1 && method === 'GET') {
      const vision = readJSON(VISION, {}) || {};
      const olek = x => {
        const k = vision[x.id] || (d.seis.kamNaha || {})[x.id] || (d.seis.kam || {})[x.id], akt = Object.keys(d.seis.aktiivne || {}), h = [];
        if (akt.includes('kam-lumi:' + x.id)) h.push('lumi'); if (akt.includes('kam-tee:' + x.id)) h.push('tee halvenes'); if (akt.includes('kam-naht:' + x.id)) h.push('halb nähtavus');
        if (x.piirkondId && (d.seis.tee || {})[x.piirkondId] && d.seis.tee[x.piirkondId].includes(x.id)) h.push('libe tee');
        return { ai: publicVision(k), hoiatus: h };
      };
      const out = { kaamerad: d.kaamerad.map(x => Object.assign(r.muuda ? avalik(x) : Object.assign(avalik(x), { url: undefined }), { olek: olek(x) })), seire: { posti: !!(d.hoiatused.on && d.hoiatused.saajad.length), ai: !!d.hoiatused.ai } };
      if (r.muuda) Object.assign(out, { hoiatused: d.hoiatused, seis: { viimane: d.seis.viimaneKontroll || d.seis.viimane, aktiivsed: Object.keys(d.seis.aktiivne || {}).length, ilm: d.seis.ilm || {}, kam: d.seis.kam || {} }, ajalugu: d.ajalugu.slice(-30).reverse(), smtpOk: !!(smtpCfg().host && smtpCfg().from), aiOk: !!(aiCfg && aiCfg() && aiCfg().key) });
      return send(res, 200, out);
    }
    if (p[1] === 'seaded' && method === 'POST') { edit(); const b = await readBody(req, 16384); d.hoiatused = cleanCfg(b, d.hoiatused); save(d); A && A('Kaamerate hoiatused', 'seaded'); return send(res, 200, { hoiatused: d.hoiatused }); }
    if (p[1] === 'test' && method === 'POST') {
      edit(); if (!d.hoiatused.saajad.length) throw err('Lisa vähemalt üks saaja'); const sm = smtpCfg(); if (!sm.host || !sm.from) throw err('E-posti server pole seadistatud (Seaded → E-post)');
      const out = await saada(d.hoiatused, { pealkiri: 'Testhoiatus', tekst: 'See on RPE Halduse kaamerate ja ilmahoiatuste testkiri. Kui sa selle said, siis hoiatused jõuavad kohale.' }, appUrl ? appUrl(req, false) : null);
      if (!out.ok.length) throw err('Kirja ei saadetud: ' + (out.viga[0] || 'tundmatu viga'), 502);
      return send(res, 200, out);
    }
    if (p[1] === 'kontrolli' && method === 'POST') { edit(); const b = await readBody(req, 2048); const out = await kontrolli({ kuiv: b.saada !== true, linkBase: appUrl ? appUrl(req, false) : null }); return send(res, 200, out); }
    if (p[1] === 'impordi-tarktee' && method === 'POST') {
      edit(); const b = await readBody(req, 4096); const a = areas().find(x => x.id === b.piirkondId); if (!a) throw err('Vali piirkond');
      const out = await impordiTarktee(a.bbox, a.id); A && A('Teekaamerate import', `${a.nimi}: ${out.lisatud} uut`); return send(res, 200, out);
    }
    if (p[1] === 'teeolud' && p.length === 2 && method === 'GET') {
      const id = new URL(req.url, 'http://x').searchParams.get('piirkond'), area = areas().find(a => a.id === id);
      if (!area) throw err('Vali tööpiirkond', 404);
      return send(res, 200, await teeolud(area));
    }
    if (p[1] && !ID.test(p[1])) throw err('Vigane kaamera');
    if (p.length === 1 && method === 'POST') {
      edit(); const b = await readBody(req, 4096); const v = cleanCam(b, d);
      if (b.id) { const o = d.kaamerad.find(x => x.id === b.id); if (!o) return send(res, 404, { error: 'Kaamerat ei leitud' }); Object.assign(o, v); cache.delete(o.id); save(d); return send(res, 200, { kaamera: avalik(o) }); }
      if (d.kaamerad.length >= 200) throw err('Kaameraid on liiga palju (kuni 200)');
      const o = { id: newId(), ...v, allikas: 'kasitsi', loodud: new Date(clock()).toISOString() }; d.kaamerad.push(o); save(d); return send(res, 200, { kaamera: avalik(o) });
    }
    if (p[1] && p.length === 2 && method === 'DELETE') { edit(); const n = d.kaamerad.length; d.kaamerad = d.kaamerad.filter(x => x.id !== p[1]); if (d.kaamerad.length === n) return send(res, 404, { error: 'Kaamerat ei leitud' }); cache.delete(p[1]); save(d); return send(res, 200, { ok: true }); }
    if (p[1] && p[2] === 'analuusi' && method === 'POST') {
      edit();
      const cam = d.kaamerad.find(x => x.id === p[1]);
      if (!cam) throw err('Kaamerat ei leitud', 404);
      try { return send(res, 200, { ai: publicVision(await analyse(cam)) }); }
      catch (e) { throw err(Number.isInteger(e.code) ? e.message : 'Pildianalüüs ei vastanud. Kontrolli tehisaru seadistust.', Number.isInteger(e.code) ? e.code : 502); }
    }
    if (p[1] && p[2] === 'info' && method === 'GET') {
      const cam = d.kaamerad.find(x => x.id === p[1]); if (!cam) return send(res, 404, { error: 'Kaamerat ei leitud' });
      if (cam.allikas !== 'tarktee') return send(res, 200, { info: null });
      try {
        const i = await tarkteeInfo(cam);
        const [jaam] = i.jaamId > 0 ? await jaamad([i.jaamId]).catch(() => []) : [];
        return send(res, 200, { info: { tee: i.teeNimi, teeAste: i.teeAste, teeTemp: i.teeTemp, ohuTemp: i.ohuTemp, pildiAeg: i.piltAeg, ilmaAeg: i.ilmaAeg, jaam: jaam?.nimi || i.jaam,
          teeHoiatus: i.teeAste >= 2 && värske(i.ilmaAeg, clock()) ? (i.teeAste >= 3 || /FROST|SLUSH/.test(i.tee) ? 'Libe tee' : 'Lumine tee') : '',
          lumeAeg: jaam?.lumesadu ? jaam.aeg : null } });
      } catch (e) { return send(res, 200, { info: null, viga: e.message }); }
    }
    if (p[1] && p[2] === 'pilt' && method === 'GET') {
      const cam = d.kaamerad.find(x => x.id === p[1]); if (!cam) return send(res, 404, { error: 'Kaamerat ei leitud' });
      const im = await pilt(cam);
      res.writeHead(200, { 'Content-Type': im.type, 'Cache-Control': 'private, max-age=20', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
      return res.end(im.buf);
    }
    return send(res, 404, { error: 'Tundmatu päring' });
  }

  // Ajastaja töö: iga 5 min; päris sagedus tuleb seadetest (intervall) ja viimasest käivitusest
  const job = (sched, getLink) => sched.add({ name: 'kaamera-seire', every: () => { const c = load().hoiatused; return c.on || c.ai ? Math.max(5, c.intervall) * 60e3 : 0; }, run: async () => { const r = await kontrolli({ kuiv: false, linkBase: getLink ? getLink() : null }); return `${r.aktiivsed.length} aktiivset, saadetud ${r.saadetud.length}`; } });
  return { route, kontrolli, load, job, hindaIlm, hindaKaamera, impordiTarktee, cleanCfg };
}

module.exports = { makeKaamerad, hindaIlm, hindaKaamera, cleanCfg, cleanCam, DEF };
