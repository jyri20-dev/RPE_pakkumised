'use strict';
// Objekti asukoht ja sõidukaugus baasist: Tark Tee (sillad, marsruut), Nominatim (kohanimi, aadress).
// Võrguühenduseta NAS-is ei tohi midagi kinni jääda: iga päring max 8 s, vead tagastatakse { viga },
// analüüs ja pakkumise loomine ei oota seda kunagi. Tulemused jäävad meelde (DATA_DIR/geo-cache.json).
const fs = require('fs');
const path = require('path');

// Teenuste aadressid. Vajadusel saab Tark Tee marsruudi asemel seadistada oma OSRM serveri.
const NOMINATIM = () => process.env.RPE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const OSRM = () => String(process.env.RPE_OSRM_URL || 'https://router.project-osrm.org/route/v1/driving/').replace(/\/*$/, '/');
const BRIDGES = () => process.env.RPE_BRIDGES_URL || 'https://tarktee.transpordiamet.ee/tarktee/rest/services/bridges/MapServer/0/query';
const TARK_ROUTE = () => process.env.RPE_TARK_ROUTE_URL || 'https://tarktee.transpordiamet.ee/tarktee/rest/services/routing/NAServer/Route/solve';
const TIMEOUT = 8000;
const MISS_TTL = 14 * 864e5; // „ei leitud“ meelde 2 nädalaks (OSM-i andmed täienevad)
const ROUTE_TTL = 864e5;
const UP = 'A-ZÕÄÖÜŠŽ', LO = 'a-zõäöüšž';

const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const uniq = a => [...new Set(a.filter(Boolean))];
const bridgeName = s => String(s || '').toLocaleLowerCase('et').replace(/\s+(?:sild|silla)\s*$/u, '').trim();
const COORD_RE = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*$/;
// „59.43, 24.55“ → koordinaadid (baasi võib anda ka nii)
function parseCoords(s) {
  const m = COORD_RE.exec(String(s || '')); if (!m) return null;
  const lat = num(m[1]), lon = num(m[2]);
  return lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && (m[1].includes('.') || m[1].includes(',')) ? { lat, lon } : null;
}
function haversine(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Objekti nimest kohanimed: „Riigimaantee 24180 Veelikse – Vana-Kariste km 7,193 asuv Kulli (664) silla…“
// → tee algus ja lõpp (Veelikse, Vana-Kariste) ning sild/objekt (Kulli). Sidekriipsuga kokku kirjutatud
// „Suigu-Tootsi tee“ proovitakse tervikuna ja osadena (Vana-Kariste on üks küla, Suigu-Tootsi kaks).
const STOP = new Set(['riigimaantee', 'riigitee', 'maantee', 'tee', 'nr', 'km', 'asuv', 'asuva', 'silla', 'sild', 'ümberehitus', 'remont', 'rekonstrueerimine', 'ehitus', 'projekteerimine', 'liikluskorraldus', 'ajutine', 'objekt', 'hange', 'riigihange', 'transpordiamet', 'pealesõitude', 'ja', 'selle', 'truubi', 'truup', 'viadukt', 'ristmik', 'lõik', 'tänav', 'mnt']);
function placesFromName(nm) {
  const s = String(nm || '').replace(/\s+/g, ' ').trim();
  const out = { ends: [], obj: [], parts: [] };
  if (!s) return out;
  // tee nr järel kuni „km“ / „tee“ / „asuv“: tee nimi (kahe küla vahel)
  const road = new RegExp(`(?:tee|maantee)\\s*(?:nr\\.?\\s*)?\\d{2,5}\\s+(.+?)(?:\\s+(?:tee|mnt|maantee)\\b|\\s+km\\b|\\s+asuv|,|$)`, 'i').exec(s);
  if (road) {
    const seg = road[1].trim();
    const sides = seg.split(/\s+[–—-]\s+|\s*[–—]\s*/).map(x => x.trim()).filter(Boolean);
    for (const side of sides) {
      const w = new RegExp(`^[${UP}][${LO}]+(?:-[${UP}]?[${LO}]+)*$`).test(side) ? side : '';
      if (!w) continue;
      out.ends.push(w);
      if (sides.length === 1 && w.includes('-')) out.parts.push(...w.split('-').filter(x => x.length >= 3 && new RegExp(`^[${UP}]`).test(x)));
    }
  }
  // „Kulli (664) silla“, „Uru silla“ – objekti (silla) nimi
  for (const m of s.matchAll(new RegExp(`([${UP}][${LO}]{2,}(?:-[${UP}][${LO}]+)?)\\s*(?:\\(\\d+\\)\\s*)?(?:silla|sild|truubi|viadukti|ristmiku|tänava)`, 'g'))) if (!STOP.has(m[1].toLowerCase())) out.obj.push(m[1]);
  out.ends = uniq(out.ends); out.obj = uniq(out.obj.filter(x => !out.ends.includes(x))); out.parts = uniq(out.parts);
  return out;
}

// Päringute järjekord: aadress → tee otsad → osad → objekti nimi → vabatekst
// g: { nm, aadress, tee, km (tee kilomeeter), q }
function buildQueries(g) {
  g = g || {};
  const qs = [];
  const add = (q, kind, label) => { q = String(q || '').trim(); if (q && !qs.some(x => x.q.toLowerCase() === q.toLowerCase())) qs.push({ q, kind, label: label || q }); };
  if (g.aadress) add(g.aadress, 'aadress');
  const p = placesFromName(g.nm || g.q);
  for (const e of p.ends) add(e, 'ots');
  for (const e of p.parts) add(e, 'osa');
  for (const e of p.obj) add(e, 'objekt');
  // midagi ei leitud → kogu tekst (nt käsitsi kirjutatud „Tartu“, „Pärnu mnt 15, Tallinn“)
  if (!qs.length && g.q && String(g.q).length <= 120) add(g.q, 'tekst');
  return qs;
}

const nominatimUrl = q => `${NOMINATIM()}?${new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'ee', 'accept-language': 'et', addressdetails: '0' })}`;
const osrmUrl = (a, b) => `${OSRM()}${a.lon.toFixed(6)},${a.lat.toFixed(6)};${b.lon.toFixed(6)},${b.lat.toFixed(6)}?overview=false&alternatives=false&steps=false`;
const osmLink = (a, b) => `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${a.lat.toFixed(5)}%2C${a.lon.toFixed(5)}%3B${b.lat.toFixed(5)}%2C${b.lon.toFixed(5)}`;
const pointLink = p => `https://www.openstreetmap.org/?mlat=${p.lat.toFixed(5)}&mlon=${p.lon.toFixed(5)}#map=12/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}`;
function parseNominatim(j) {
  const r = Array.isArray(j) ? j[0] : null;
  if (!r) return null;
  const lat = num(r.lat), lon = num(r.lon);
  if (!lat && !lon) return null;
  return { lat, lon, nimi: String(r.display_name || r.name || '').split(',').slice(0, 3).join(',').trim() };
}
function parseOsrm(j) {
  const r = j && j.code === 'Ok' && Array.isArray(j.routes) && j.routes[0];
  return r && r.distance > 0 ? { km: r.distance / 1000, min: Math.round((r.duration || 0) / 60) } : null;
}
function parseTarkRoute(j) {
  const a = j?.routes?.features?.[0]?.attributes;
  return !j?.error && a?.StopCount === 2 && Number.isFinite(a.Total_length) && a.Total_length > 0
    ? { km: a.Total_length / 1000, min: Math.round(a.Total_time || 0) }
    : null;
}

// Tee algus ja lõpp leitud → objekt tee kilomeetril (sirgjoonel interpoleeritud, tee ~1,25× pikem kui linnulend)
function along(a, b, roadKm) {
  const d = haversine(a, b); if (!(d > 0) || !(roadKm > 0)) return a;
  const t = Math.max(0, Math.min(1, roadKm / (d * 1.25)));
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

// Võrguvea teade kasutajale (võrguta NAS, aegumine, DNS)
const netMsg = e => e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'kaarditeenus ei vastanud 8 s jooksul' : /fetch failed|network|ENOTFOUND|ECONN|EAI_AGAIN|socket|HTTP \d/i.test((e && e.message) || '') ? 'kaarditeenusega (OpenStreetMap) ei saa ühendust: ' + ((e.cause && (e.cause.code || e.cause.message)) || e.message) + (/fetch failed|ENOTFOUND|EAI_AGAIN/i.test(e.message + ((e.cause && e.cause.code) || '')) ? ' – kas NAS-il on internet?' : '') : (e && e.message) || 'Tundmatu viga';

function makeGeo(opt) {
  opt = opt || {};
  const file = opt.dataDir ? path.join(opt.dataDir, 'geo-cache.json') : null;
  const fetchFn = opt.fetch || ((...a) => fetch(...a));
  const now = opt.now || (() => Date.now());
  const sleep = opt.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  const ua = `RPE-Pakkumised/${opt.version || '0'} (info@rpe.ee)`;
  const timeout = opt.timeout || TIMEOUT;
  let cache = null;
  const load = () => { if (cache) return cache; try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { cache = {}; } cache.geo = cache.geo || {}; cache.route = cache.route || {}; return cache; };
  const save = () => { if (!file) return; try { const tmp = file + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cache)); fs.renameSync(tmp, file); } catch (e) { /* vahemälu pole kriitiline */ } };
  // Nominatimi reegel: kuni 1 päring sekundis (järjekord kõigile päringutele)
  let chain = Promise.resolve(), last = 0;
  const throttled = fn => { const p = chain.then(async () => { const w = last + 1100 - now(); if (w > 0) await sleep(w); last = now(); return fn(); }); chain = p.catch(() => {}); return p; };
  async function getJson(url) {
    const r = await fetchFn(url, { headers: { 'User-Agent': ua, 'Accept': 'application/json', 'Accept-Language': 'et' }, signal: AbortSignal.timeout(timeout) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async function geocode(q) {
    const c = load(); const k = q.toLowerCase();
    const hit = c.geo[k];
    if (hit && (!hit.miss || now() - hit.t < MISS_TTL)) return hit.miss ? null : hit;
    const res = parseNominatim(await throttled(() => getJson(nominatimUrl(q))));
    c.geo[k] = res ? Object.assign({ t: now() }, res) : { miss: true, t: now() };
    save();
    return res;
  }
  async function route(a, b) {
    const osrm = !!process.env.RPE_OSRM_URL;
    const provider = osrm ? 'OSRM' : 'Tark Tee · kiireim marsruut';
    const endpoint = osrm ? OSRM() : TARK_ROUTE();
    const c = load(); const k = endpoint + '|' + [a.lat, a.lon, b.lat, b.lon].map(x => x.toFixed(5)).join(',');
    if (c.route[k] && now() - c.route[k].t < ROUTE_TTL) return c.route[k];
    const q = new URLSearchParams({ f: 'json', stops: `${a.lon},${a.lat};${b.lon},${b.lat}`, inSR: '4326', outSR: '3301',
      returnRoutes: 'true', returnDirections: 'false', returnStops: 'false', returnGeometry: 'false',
      accumulateAttributeNames: 'length', impedanceAttributeName: 'time', ignoreInvalidLocations: 'false' });
    const r = osrm ? parseOsrm(await getJson(osrmUrl(a, b))) : parseTarkRoute(await getJson(endpoint + '?' + q));
    if (r) { c.route[k] = Object.assign({ t: now(), provider }, r); save(); return c.route[k]; }
    return r;
  }
  async function bridge(nm) {
    const road = /(?:riigimaantee|riigitee|maantee|tee)\s+(?:nr\.?\s*)?(\d{1,5})\b/i.exec(nm);
    const name = placesFromName(nm).obj[0];
    if (!road || !name || !/\bsilla\b|\bsild\b/i.test(nm)) return null;
    const c = load();
    c.bridge = c.bridge || {};
    const key = road[1] + ':' + bridgeName(name);
    const hit = c.bridge[key];
    if (hit && now() - hit.t < MISS_TTL) return hit.point;
    const q = new URLSearchParams({ f: 'json', where: 'road_nr=' + road[1], outFields: 'road_nr,bridge_name', outSR: '4326' });
    const r = await getJson(BRIDGES() + '?' + q);
    if (!Array.isArray(r.features)) return null;
    const matches = r.features.filter(f => String(f.attributes?.road_nr) === road[1] && bridgeName(f.attributes?.bridge_name) === bridgeName(name));
    const match = matches.length === 1 ? matches[0] : null;
    const lng = Number(match?.geometry?.x), lat = Number(match?.geometry?.y);
    const point = lat >= 57 && lat <= 60 && lng >= 21 && lng <= 29
      ? { lat, lon: lng, nimi: match.attributes.bridge_name, allikas: 'Transpordiamet · Tark Tee' }
      : null;
    c.bridge[key] = { t: now(), point };
    save();
    return point;
  }
  // Baasi asukoht (seaded → baas); koordinaadid võib anda ka otse („59.43, 24.55“)
  async function base(baas) {
    const s = String(baas || '').trim();
    if (!s) throw new Error('Baasi aadress on seadetes määramata');
    const cc = parseCoords(s); if (cc) return Object.assign({ nimi: s }, cc);
    const variants = uniq([s, s.replace(/,\s*/g, ' '), s.split(',')[0] + ', Harjumaa']);
    for (const v of variants) { const r = await geocode(v); if (r) return r; }
    throw new Error(`Baasi aadressi „${s}“ ei leitud kaardilt`);
  }

  // Põhifunktsioon: { km, kuidas, lat, lon, osm_link, koht } või { viga }
  async function distance(g, baas) {
    const official = await bridge(String(g.nm || g.q || '')).catch(() => null);
    if (official) return distancePoint(official, baas, official.nimi + ' · ' + official.allikas);
    const qs = buildQueries(g);
    if (!qs.length) return { viga: 'Objekti nimest ega aadressist ei leitud kohanime' };
    let b; try { b = await base(baas); } catch (e) { return { viga: netMsg(e) }; }
    let site = null, label = '', viga = '', tries = 0;
    const ends = [];
    for (const q of qs) {
      if (site && q.kind !== 'ots' && q.kind !== 'osa') break;
      if (q.kind === 'osa' && ends.some(e => e.kind === 'ots')) continue; // „Suigu-Tootsi“ leiti tervikuna
      if (tries >= 4) break;
      let r = null;
      try { tries++; r = await geocode(q.q); } catch (e) { viga = netMsg(e); break; }
      if (!r) continue;
      if (q.kind === 'ots' || q.kind === 'osa') { ends.push({ p: r, label: q.label, kind: q.kind }); if (ends.length === 1) { site = r; label = q.label; } else break; }
      else { site = r; label = q.label; break; }
    }
    if (!site) return { viga: viga || `Kohta ei leitud kaardilt (${qs.map(x => x.q).slice(0, 4).join(', ')})` };
    // tee kaks otsa: objekt tee km järgi nende vahel (kui km teada), muidu esimene ots
    let kuidasKoht = label;
    if (ends.length === 2 && haversine(ends[0].p, ends[1].p) < 60) {
      const rk = num(g.km) || num((/\bkm\s+(\d+(?:[.,]\d+)?)/i.exec(g.nm || g.q || '') || [])[1]);
      if (rk > 0) { site = along(ends[0].p, ends[1].p, rk); kuidasKoht = `${ends[0].label} → ${ends[1].label} km ${String(rk).replace('.', ',')}`; }
    }
    const out = { lat: +site.lat.toFixed(5), lon: +site.lon.toFixed(5), koht: kuidasKoht, baas: { lat: b.lat, lon: b.lon, nimi: b.nimi }, osm_link: osmLink(b, site), kaart: pointLink(site), hinnang: true };
    try {
      const r = await route(b, site);
      if (r) return Object.assign(out, { km: Math.round(r.km), min: r.min, kuidas: `${r.provider}, ${kuidasKoht}` });
    } catch (e) { viga = e.name === 'TimeoutError' ? 'marsruut aegus' : e.message; }
    // marsruuti ei saanud: linnulend × 1,3 (umbkaudne)
    return Object.assign(out, { km: Math.round(haversine(b, site) * 1.3), kuidas: `linnulend × 1,3, ${kuidasKoht}`, hoiatus: 'Marsruuti ei saanud' + (viga ? ' (' + viga + ')' : '') + ' – kaugus on umbkaudne.' });
  }
  // Koordinaadid otse (nt e-kirja Google Mapsi lingist) → sõidukaugus baasist; eelistatakse nime järgi otsimisele
  async function distancePoint(p, baas, label) {
    const lat = Number(p?.lat), lon = Number(p?.lon);
    if (p?.lat == null || p?.lon == null || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (!lat && !lon)) return { viga: 'Vigased koordinaadid' };
    const site = { lat, lon }, koht = String(label || 'koordinaadid').slice(0, 80);
    const point = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), koht, kaart: pointLink(site), hinnang: !!p.hinnang, allikas: p.allikas || '' };
    let b; try { b = await base(baas); } catch (e) { return Object.assign(point, { viga: netMsg(e) }); }
    const out = Object.assign(point, { baas: { lat: b.lat, lon: b.lon, nimi: b.nimi }, osm_link: osmLink(b, site) });
    let viga = '';
    try { const r = await route(b, site); if (r) return Object.assign(out, { km: Math.round(r.km), min: r.min, kuidas: `${r.provider}, ${koht}` }); }
    catch (e) { viga = e.name === 'TimeoutError' ? 'marsruut aegus' : e.message; }
    return Object.assign(out, { km: Math.round(haversine(b, site) * 1.3), kuidas: `linnulend × 1,3, ${koht}`, hinnang: true, hoiatus: 'Marsruuti ei saanud' + (viga ? ' (' + viga + ')' : '') + ' – kaugus on umbkaudne.' });
  }
  return { distance, distancePoint, geocode, route, base, buildQueries, cacheFile: file };
}

module.exports = { makeGeo, netMsg, buildQueries, placesFromName, parseNominatim, parseOsrm, nominatimUrl, osrmUrl, osmLink, haversine, along, parseCoords };
