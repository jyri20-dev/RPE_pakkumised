'use strict';
// Tööportaal: tööjaotus kaardil. Piirkond (linn/vald/maakond) → tööliik (nt lume lükkamine, kõnniteed) → lõik (tänav, geomeetria)
// → auto (mark, number, värv). Planeerija määrab, vaataja näeb kõike, juht näeb ainult oma auto lõike ja märgib need tehtuks.
// Tänavate geomeetria tuleb OpenStreetMapist (Overpass), mida server küsib korra piirkonna kohta ja hoiab vahemälus; kasutaja
// võib lõigu ka ise kaardile joonistada. Kõik muudatused lähevad ajalukku. Andmed: DATA_DIR/too/.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pdf, A4 } = require('./pdfw');
const KEILA = require('./too-keila');

const err = (m, code = 400) => Object.assign(new Error(m), { code });
const cl = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, d = 0) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d; };
const ID = /^[a-f0-9]{10}$/;
const COL = /^#[0-9a-f]{6}$/i;
const PALETTE = ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569'];
const HOOAJAD = { talv: 'Talv', suvi: 'Suvi', aastaring: 'Aastaringselt' };
const OVERPASS = () => (process.env.RPE_OVERPASS_URL ? [process.env.RPE_OVERPASS_URL] : ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.osm.ch/api/interpreter']);
const NOMINATIM = () => process.env.RPE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const TEED_TTL = 30 * 864e5;
const DEFAULT_TEHNIKA = [{ id: 'a000000001', nimi: 'Džiip', varv: '#16a34a' }, { id: 'a000000002', nimi: 'Hako / Avant', varv: '#dc2626' }, { id: 'a000000003', nimi: 'Segatöö / täpsustada', varv: '#eab308' }];
const newId = () => crypto.randomBytes(5).toString('hex');

const DEFAULT_TOOD = [
  { nimi: 'Lume lükkamine (sõiduteed)', hooaeg: 'talv' }, { nimi: 'Kõnni- ja kergliiklusteede talihooldus', hooaeg: 'talv' }, { nimi: 'Libeduse tõrje', hooaeg: 'talv' },
  { nimi: 'Lume äravedu', hooaeg: 'talv' }, { nimi: 'Niitmine', hooaeg: 'suvi' }, { nimi: 'Tänavapuhastus / imurdamine', hooaeg: 'suvi' }
];

function makeToo({ dataDir, readJSON, writeJSON, nominatimFetch }) {
  const DIR = path.join(dataDir, 'too'); fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, 'andmed.json');
  const load = () => {
    const d = readJSON(FILE, null) || { piirkonnad: [], autod: [], tehnika: DEFAULT_TEHNIKA.map(x => ({ ...x })), toolaadid: DEFAULT_TOOD.map(t => ({ id: newId(), ...t })), loigud: [], ajalugu: [], jrk: {} };
    d.tehnika = d.tehnika || DEFAULT_TEHNIKA.map(x => ({ ...x })); d.piirkonnad = d.piirkonnad || []; d.autod = d.autod || []; d.toolaadid = d.toolaadid || []; d.loigud = d.loigud || []; d.ajalugu = d.ajalugu || []; d.jrk = d.jrk || {};
    return d;
  };
  const save = d => { if (d.ajalugu.length > 3000) d.ajalugu.splice(0, d.ajalugu.length - 3000); writeJSON(FILE, d); };
  const hist = (d, me, tegevus, info) => d.ajalugu.push({ t: new Date().toISOString(), kes: me.nimi || me.email, tegevus, info: cl(info, 300) });

  // ---------- geomeetria ----------
  function cleanGeom(g) {
    if (!Array.isArray(g) || !g.length || g.length > 400) throw err('Lõigul puudub joon kaardil – vali tänav või joonista');
    let pts = 0;
    const out = g.map(l => {
      if (!Array.isArray(l) || l.length < 2) throw err('Vigane joon');
      pts += l.length; if (pts > 40000) throw err('Lõik on liiga detailne');
      return l.map(p => { const la = num(p && p[0], NaN), ln = num(p && p[1], NaN); if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw err('Vigane koordinaat'); return [Math.round(la * 1e6) / 1e6, Math.round(ln * 1e6) / 1e6]; });
    });
    return out;
  }
  const lengthM = g => { let s = 0; for (const l of g) for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]]; const dy = (b[0] - a[0]) * 111320, dx = (b[1] - a[1]) * 111320 * Math.cos(a[0] * Math.PI / 180); s += Math.hypot(dx, dy); } return Math.round(s); };
  const cleanBbox = b => {
    if (!Array.isArray(b) || b.length !== 4) throw err('Piirkonna ala puudub');
    const [s, w, n, e] = b.map(x => num(x, NaN)); if (![s, w, n, e].every(isFinite) || s >= n || w >= e || Math.abs(s) > 90 || Math.abs(n) > 90 || Math.abs(w) > 180 || Math.abs(e) > 180) throw err('Vigane ala');
    return [s, w, n, e].map(x => Math.round(x * 1e5) / 1e5);
  };

  // ---------- rollid ----------
  // c.rights: { muuda, kaik, juht }. Juht (ainult toojuht) näeb ja märgib ainult oma auto(de) lõike.
  const myCars = (d, me) => d.autod.filter(a => (a.kasutajad || []).includes(me.id)).map(a => a.id);
  const scoped = (d, me, r) => (r.muuda || r.kaik) ? d : (() => { const cars = new Set(myCars(d, me)); return { ...d, autod: d.autod.filter(a => cars.has(a.id)), loigud: d.loigud.filter(l => cars.has(l.autoId)) }; })();

  // ---------- taustakaart ----------
  const MAURL = k => `https://tiles.maaamet.ee/tm/tms/1.0.0/${k}@GMC/{z}/{x}/{y}.png&ASUTUS=MAAAMET&KESKKOND=LIVE&IS=TMSNAIDE`;
  const TAUSTAD = {
    maaamet: { nimi: 'Maa-ameti kaart (Eesti, soovitatud)', g: 'tasuta', kihid: [{ url: MAURL('kaart'), tms: true, nz: 18 }], attr: 'Kaardiandmed: Maa- ja Ruumiamet' },
    foto: { nimi: 'Maa-ameti ortofoto + nimed', g: 'tasuta', kihid: [{ url: MAURL('foto'), tms: true, nz: 18 }, { url: MAURL('hybriid'), tms: true, nz: 18, op: 0.95 }], attr: 'Kaardiandmed: Maa- ja Ruumiamet' },
    carto: { nimi: 'CARTO Voyager (neutraalne)', g: 'tasuta', kihid: [{ url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', sub: 'abcd' }], attr: '© OpenStreetMap, © CARTO' },
    cartol: { nimi: 'CARTO hele (värvide taustaks)', g: 'tasuta', kihid: [{ url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', sub: 'abcd' }], attr: '© OpenStreetMap, © CARTO' },
    esri_sat: { nimi: 'Esri satelliit (World Imagery)', g: 'tasuta', kihid: [{ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', nz: 19 }], attr: 'Tiles © Esri' },
    maptiler: { nimi: 'MapTiler tänavad', v: 'maptiler', kihid: [{ url: 'https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key={key}' }], attr: '© MapTiler © OpenStreetMap' },
    stadia: { nimi: 'Stadia Alidade (selge)', v: 'stadia', kihid: [{ url: 'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png?api_key={key}' }], attr: '© Stadia Maps © OpenMapTiles © OpenStreetMap' },
    here: { nimi: 'HERE tänavad', v: 'here', kihid: [{ url: 'https://maps.hereapi.com/v3/base/mc/{z}/{x}/{y}/png8?size=256&apiKey={key}', nz: 20 }], attr: '© HERE' },
    thunderforest: { nimi: 'Thunderforest Atlas', v: 'thunderforest', kihid: [{ url: 'https://tile.thunderforest.com/atlas/{z}/{x}/{y}.png?apikey={key}' }], attr: '© Thunderforest © OpenStreetMap' },
    mapbox: { nimi: 'Mapbox tänavad', v: 'mapbox', kihid: [{ url: 'https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token={key}' }], attr: '© Mapbox © OpenStreetMap' },
    oma: { nimi: 'Oma kaardiserver (URL)', v: 'oma', oma: true, kihid: [], attr: '' }
  };
  // API võtmeteenused: üks võti kehtib kõigile sama pakkuja kaartidele. info on lühike vihje, tingimused vaata pakkuja lehelt.
  const VOTMED = {
    maptiler: { nimi: 'MapTiler', reg: 'https://cloud.maptiler.com/account/keys/', info: 'Tasuta pakett olemas, kuid mitteäriliseks kasutuseks' },
    stadia: { nimi: 'Stadia Maps', reg: 'https://client.stadiamaps.com/', info: 'Tasuta pakett olemas, äriotstarve vajab tasulist paketti' },
    here: { nimi: 'HERE', reg: 'https://platform.here.com/admin/apps', info: 'Tasuta kuine kvoot olemas (API key)' },
    thunderforest: { nimi: 'Thunderforest', reg: 'https://manage.thunderforest.com/', info: 'Tasuta pakett olemas, vaata äriotstarbe tingimusi' },
    mapbox: { nimi: 'Mapbox', reg: 'https://account.mapbox.com/access-tokens/', info: 'Tasuta kuine kvoot olemas (Public token)' }
  };
  // Lisakihid, mida saab taustakaardi peale lülitada (võtit pole vaja; kui plaadid ei lae, kihti lihtsalt ei näe)
  const KATTED = {
    kataster: { nimi: 'Katastripiirid (Maa-amet)', h: 'Katastriüksuste piirid ja numbrid', kihid: [{ url: MAURL('kataster'), tms: true, nz: 18 }], attr: 'Maa- ja Ruumiamet' }
  };
  const votiOf = (d, v) => { const k = d.kaart || {}; return (k.votmed && k.votmed[v]) || (k.voti && TAUSTAD[k.taust] && TAUSTAD[k.taust].v === v ? k.voti : '') || ''; };
  const resolve = (d, id) => {
    const t = TAUSTAD[id], k = d.kaart || {}, key = t.v && !t.oma ? votiOf(d, t.v) : '';
    const sub = u => u.replace('{key}', encodeURIComponent(key));
    const kihid = t.oma ? (/^https:\/\/.+\{z\}.+\{x\}.+\{y\}/.test(k.url || '') ? [{ url: (k.url || '').replace('{key}', encodeURIComponent(votiOf(d, 'oma'))) }] : []) : t.kihid.map(x => ({ ...x, url: sub(x.url) }));
    return { id, nimi: t.nimi, kihid, attr: t.attr || '', valmis: !!kihid.length && (!t.v || t.oma || !!key) };
  };
  const taust = d => {
    const k = d.kaart || {}; let r = resolve(d, TAUSTAD[k.taust] ? k.taust : 'maaamet'); if (!r.valmis) r = resolve(d, 'maaamet');
    if (process.env.RPE_TILE_URL) r.kihid = [{ url: process.env.RPE_TILE_URL }];
    return r;
  };
  const mask = v => v ? '••••' + String(v).slice(-3) : '';
  const taustad = (d, editor) => Object.entries(TAUSTAD).map(([id, t]) => { const r = resolve(d, id); return { id, nimi: t.nimi, g: t.v ? 'voti' : 'tasuta', v: t.v || '', oma: !!t.oma, valmis: r.valmis, kihid: r.valmis ? r.kihid : [], attr: r.attr }; });
  const votmed = (d, editor) => Object.entries(VOTMED).map(([id, v]) => ({ id, nimi: v.nimi, reg: v.reg, info: v.info, voti: editor ? mask(votiOf(d, id)) : (votiOf(d, id) ? '1' : '') }));
  const katted = () => Object.entries(KATTED).map(([id, t]) => ({ id, nimi: t.nimi, h: t.h, kihid: t.kihid, attr: t.attr }));

  // ---------- teed (Overpass) ----------
  const teedFile = id => path.join(DIR, `teed-${id}.json`);
  // Päring kõigile Overpassi serveritele korraga, võidab esimene korralik vastus (nii ei kulu aega ühe aeglase serveri peale)
  const hostOf = u => { try { return new URL(u).host; } catch (e) { return u; } };
  async function ovPost(q, tuhiOk) {
    const urls = OVERPASS(), fails = []; let done = false;
    return new Promise((resolve, reject) => {
      let left = urls.length;
      const go = async (url, i) => {
        if (done) return;
        try {
          const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RPE-Haldus/1.0' }, body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(35000) });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const tx = await r.text(); let j; try { j = JSON.parse(tx); } catch (e2) { throw new Error('server hõivatud: ' + tx.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)); }
          if (j.remark && !(j.elements || []).length) throw new Error(j.remark); if (!tuhiOk && !(j.elements || []).length) throw new Error('tühi vastus');
          done = true; resolve(j);
        } catch (e) { fails.push(hostOf(url) + ': ' + ((e.cause && (e.cause.code || e.cause.message)) || e.message)); if (--left === 0 && !done) reject(err('Andmete päring ebaõnnestus (' + fails.join('; ') + '). Proovi mõne minuti pärast uuesti (Kaart → Diagnostika).', 502)); else if (i + 1 < urls.length && !started[i + 1]) start(i + 1); }
      };
      // serverid alustavad järjest (esimene kohe, järgmine kui eelmine ebaõnnestus või 10 s möödas), et mitte tekitada 429 piiranguid
      const started = []; const start = i => { if (started[i] || done) return; started[i] = true; go(urls[i], i); if (i + 1 < urls.length) setTimeout(() => start(i + 1), 5000); };
      start(0);
    });
  }
  // Piirkond jagatakse ruutudeks (iga ≤ ~0,03° × 0,06°): väikesed päringud on kiired ega aegu; ruudud käivad 2 korraga
  function tiles(bbox) {
    const [s, w, n, e] = bbox, ny = Math.max(1, Math.ceil((n - s) / 0.03)), nx = Math.max(1, Math.ceil((e - w) / 0.06)), out = [];
    for (let i = 0; i < ny; i++) for (let k = 0; k < nx; k++) out.push([s + (n - s) * i / ny, w + (e - w) * k / nx, s + (n - s) * (i + 1) / ny, w + (e - w) * (k + 1) / nx].map(v => Math.round(v * 1e6) / 1e6));
    return out;
  }
  async function perTile(bbox, fn) {
    const ts = tiles(bbox), res = []; let idx = 0;
    const worker = async () => { while (idx < ts.length) { const t = ts[idx++]; let lastE; for (let a = 0; a < 2; a++) { try { res.push(...await fn(t)); lastE = null; break; } catch (e) { lastE = e; } } if (lastE) throw lastE; } };
    await Promise.all([worker(), worker()]);
    const seen = new Set(); return res.filter(x => { const k = (x.t || '') + x.i; if (seen.has(k)) return false; seen.add(k); return true; });
  }
  async function overpass(bbox) {
    const r = await perTile(bbox, t => overpass1(t)); if (!r.length) throw err('Piirkonnas ei leitud teid (OpenStreetMap vastas tühjalt)', 502); return r;
  }
  async function overpass1(bbox) {
    const [s, w, n, e] = bbox;
    const q = `[out:json][timeout:25];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|cycleway|path|road)$"](${s},${w},${n},${e});out geom tags;`;
    const j = await ovPost(q, true);
    return (j.elements || []).filter(x => x.type === 'way' && Array.isArray(x.geometry) && x.geometry.length > 1).map(x => ({
      i: x.id, n: (x.tags && (x.tags.name || '')) || '', h: x.tags.highway, k: x.tags.footway === 'sidewalk' || x.tags.footway === 'crossing' ? x.tags.footway : '', g: x.geometry.map(p => [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5])
    }));
  }
  const kihidFile = id => path.join(DIR, `kihid-${id}.json`);
  async function overpassKihid(bbox) {
    return perTile(bbox, t => overpassKihid1(t));
  }
  async function overpassKihid1(bbox) {
    const [s, w, n, e] = bbox, b = `(${s},${w},${n},${e})`;
    const q = `[out:json][timeout:25];(way["amenity"="parking"]${b};node["amenity"="parking"]${b};node["highway"="bus_stop"]${b};node["public_transport"="platform"]["bus"="yes"]${b};way["place"="square"]${b};way["highway"="pedestrian"]["area"="yes"]${b};node["highway"="crossing"]${b};node["highway"="traffic_signals"]${b};nwr["amenity"~"^(school|kindergarten|hospital|fire_station)$"]${b};);out geom tags;`;
    const j = await ovPost(q, true), out = [], rd = v => Math.round(v * 1e5) / 1e5;
    for (const x of j.elements || []) {
      const t = x.tags || {}; let k = '';
      if (t.amenity === 'parking') k = 'pk'; else if (t.highway === 'bus_stop' || (t.public_transport === 'platform' && t.bus === 'yes')) k = 'bp'; else if (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes')) k = 'pl'; else if (t.highway === 'crossing') k = 'ul'; else if (t.highway === 'traffic_signals') k = 'fo'; else if (['school', 'kindergarten', 'hospital', 'fire_station'].includes(t.amenity)) k = 'as';
      if (!k) continue;
      const o = { t: k, i: x.id, n: cl(t.name || '', 80) };
      if (k === 'pk') { o.a = ['private', 'customers', 'permit', 'no', 'residents', 'delivery'].includes(t.access) ? 'era' : 'linn'; if (t.capacity) o.c = cl(t.capacity, 10); if (t.fee === 'yes') o.f = 1; }
      if (k === 'as') o.s = t.amenity;
      if (x.type === 'node' && typeof x.lat === 'number') o.p = [rd(x.lat), rd(x.lon)];
      else if (k === 'as' && x.type === 'way' && Array.isArray(x.geometry) && x.geometry.length) { o.p = [rd(x.geometry.reduce((a, q) => a + q.lat, 0) / x.geometry.length), rd(x.geometry.reduce((a, q) => a + q.lon, 0) / x.geometry.length)]; }
      else if (x.type === 'way' && Array.isArray(x.geometry) && x.geometry.length > 2) o.g = x.geometry.map(q => [rd(q.lat), rd(q.lon)]);
      else continue;
      if (k !== 'pk' && k !== 'pl' && !o.p) continue; if ((k === 'bp' || k === 'fo' || k === 'as') && !o.p) continue;
      out.push(o);
    }
    return out;
  }
  const inflight = new Map();
  const once = (key, fn) => { if (inflight.has(key)) return inflight.get(key); const pr = fn().finally(() => inflight.delete(key)); inflight.set(key, pr); return pr; };
  const kihid = (p, refresh) => once('k' + p.id + (refresh ? 'r' : ''), () => kihid0(p, refresh));
  const teed = (p, refresh) => once('t' + p.id + (refresh ? 'r' : ''), () => teed0(p, refresh));
  const eelsoojenda = p => { teed(p).catch(() => {}).then(() => kihid(p)).catch(() => {}); };
  async function kihid0(p, refresh) {
    const [s, w, n, e] = p.bbox;
    if (n - s > 0.25 || e - w > 0.5) throw err('Piirkond on liiga suur – vali väiksem ala.');
    const f = kihidFile(p.id), c = readJSON(f, null);
    if (c && !refresh && Date.now() - c.t < TEED_TTL && JSON.stringify(c.bbox) === JSON.stringify(p.bbox)) return c;
    const out = { t: Date.now(), bbox: p.bbox, items: await overpassKihid(p.bbox) };
    writeJSON(f, out); return out;
  }
  async function teed0(p, refresh) {
    const [s, w, n, e] = p.bbox;
    if (n - s > 0.25 || e - w > 0.5) throw err('Piirkond on tänavaandmete laadimiseks liiga suur – vali väiksem ala (linn või vald).');
    const f = teedFile(p.id); const c = readJSON(f, null);
    if (c && !refresh && Date.now() - c.t < TEED_TTL && JSON.stringify(c.bbox) === JSON.stringify(p.bbox)) return c;
    const ways = await overpass(p.bbox);
    const out = { t: Date.now(), bbox: p.bbox, ways };
    writeJSON(f, out); return out;
  }
  async function otsi(q) {
    q = cl(q, 100); if (q.length < 2) throw err('Sisesta otsitav koht');
    const u = `${NOMINATIM()}?format=json&limit=8&addressdetails=1&countrycodes=ee&q=${encodeURIComponent(q)}`;
    const r = await (nominatimFetch || fetch)(u, { headers: { 'User-Agent': 'RPE-Pakkumised/1.0', 'Accept-Language': 'et' }, signal: AbortSignal.timeout(10000) }).catch(e => { throw err('Kohanime otsing ebaõnnestus: ' + e.message, 502); });
    if (!r.ok) throw err('Kohanime otsing ebaõnnestus (' + r.status + ')', 502);
    const j = await r.json();
    const LIIK = { county: 'Maakond', state: 'Maakond', municipality: 'Vald', city: 'Linn', town: 'Linn', borough: 'Linnaosa', suburb: 'Linnaosa', city_district: 'Linnaosa', village: 'Küla', hamlet: 'Küla', small_town: 'Alevik', quarter: 'Linnaosa', neighbourhood: 'Linnaosa' };
    return j.filter(x => x.boundingbox).map(x => ({ nimi: cl(x.name || String(x.display_name || '').split(',')[0], 80), liik: LIIK[x.addresstype] || LIIK[x.type] || '', kirjeldus: cl(x.display_name, 140), bbox: [+x.boundingbox[0], +x.boundingbox[2], +x.boundingbox[1], +x.boundingbox[3]] }));
  }

  // ---------- PDF ----------
  const hex = h => h;
  function pdf(d, pid, toid) {
    const p = d.piirkonnad.find(x => x.id === pid); if (!p) throw err('Piirkonda ei leitud', 404);
    const to = d.toolaadid.find(x => x.id === toid);
    const ls = d.loigud.filter(l => l.piirkondId === pid && (!toid || l.toolaadId === toid)).sort((a, b) => a.jrk - b.jrk);
    const carOf = id => d.autod.find(a => a.id === id); const thOf = l => { const c = carOf(l.autoId); return d.tehnika.find(t => t.id === (l.tehnikaId || (c && c.tehnikaId))); }; const colOf = l => (thOf(l) || carOf(l.autoId) || { varv: '#999999' }).varv; const toOf = id => (d.toolaadid.find(t => t.id === id) || {}).nimi || '';
    const doc = new Pdf({ title: `${p.nimi} – tööjaotus` }); const W = A4[0];
    let pg = doc.page(); let y = 44;
    pg.text(40, y, `${p.nimi} – tööjaotus`, { size: 18, bold: true }); y += 22;
    pg.text(40, y, `${to ? to.nimi : 'Kõik tööliigid'} · ${ls.length} lõiku · ${new Date().toISOString().slice(0, 10)}`, { size: 10, color: '#555555' }); y += 14;
    if (p.kirjeldus) y = pg.para(40, y, p.kirjeldus, { size: 8, color: '#555555', width: W - 80 }) + 4;
    y += 4;
    // legend
    const used = [...new Set(ls.map(l => { const t = thOf(l); return t ? t.id : 'x' + l.autoId; }))]; let lx = 40;
    for (const id of used) { const t0 = d.tehnika.find(x => x.id === id); const a = t0 ? null : carOf(id.slice(1)); const t = t0 ? t0.nimi : a ? `${a.nimi}${a.number ? ' ' + a.number : ''}` : 'Määramata'; pg.rect(lx, y, 12, 8, { fill: t0 ? t0.varv : a ? a.varv : '#999999' }); pg.text(lx + 16, y - 1, t, { size: 9 }); lx += 28 + t.length * 5; if (lx > W - 120) { lx = 40; y += 14; } }
    y += 18;
    // vektorkaart
    const pts = ls.flatMap(l => l.geom.flat());
    const bx = 40, by = y, bw = W - 80, bh = 330;
    pg.line(bx, by, bx + bw, by, { color: '#bbbbbb' }); pg.line(bx, by + bh, bx + bw, by + bh, { color: '#bbbbbb' }); pg.line(bx, by, bx, by + bh, { color: '#bbbbbb' }); pg.line(bx + bw, by, bx + bw, by + bh, { color: '#bbbbbb' });
    if (pts.length) {
      const la = pts.map(q => q[0]), ln = pts.map(q => q[1]); const mnLa = Math.min(...la), mxLa = Math.max(...la), mnLn = Math.min(...ln), mxLn = Math.max(...ln);
      const k = Math.cos(((mnLa + mxLa) / 2) * Math.PI / 180); const wUnits = Math.max((mxLn - mnLn) * k, 1e-6), hUnits = Math.max(mxLa - mnLa, 1e-6);
      const sc = Math.min((bw - 20) / wUnits, (bh - 20) / hUnits); const ox = bx + (bw - wUnits * sc) / 2, oy = by + (bh - hUnits * sc) / 2;
      const P = q => [ox + (q[1] - mnLn) * k * sc, oy + (mxLa - q[0]) * sc];
      for (const l of ls) { const a = carOf(l.autoId); for (const line of l.geom) for (let i = 1; i < line.length; i++) { const A = P(line[i - 1]), B = P(line[i]); pg.line(A[0], A[1], B[0], B[1], { color: colOf(l), w: l.staatus === 'tehtud' ? 1.2 : 2.2 }); } }
      for (const l of ls.filter(x => x.geom.length)) { const mid = l.geom[0][Math.floor(l.geom[0].length / 2)]; const q = P(mid); pg.text(q[0] + 2, q[1] - 6, String(l.nr || l.jrk), { size: 7, bold: true }); }
    } else pg.text(bx + 10, by + 20, 'Lõike pole veel määratud', { size: 10, color: '#777777' });
    y = by + bh + 22;
    // tabel
    const ascii = t => String(t || '').replace(/↑/g, '(edasi)').replace(/↓/g, '(tagasi)').replace(/→/g, '->');
    const cols = [[40, 'Nr'], [66, 'Lõik'], [330, 'Tehnika'], [440, 'Auto'], [505, 'Laius'], [545, 'Staatus']];
    const head = () => { for (const [x, t] of cols) pg.text(x, y, t, { size: 9, bold: true }); pg.line(40, y + 12, W - 40, y + 12, { color: '#999999' }); y += 18; };
    head(); const wrapT = require('./pdfw').wrap;
    for (const l of ls) {
      const a = carOf(l.autoId); const th = thOf(l);
      const nameLines = wrapT(ascii((l.nr ? '' : '') + l.nimi + (l.markus ? ' – ' + l.markus : '')), 8.5, false, 255), thLines = wrapT(ascii(th ? th.nimi : ''), 8, false, 95);
      const h = Math.max(nameLines.length * 10.5, thLines.length * 10, 13) + 4;
      if (y + h > A4[1] - 40) { pg = doc.page(); y = 44; head(); }
      pg.text(40, y, String(l.nr || l.jrk), { size: 9 }); nameLines.forEach((t, i) => pg.text(66, y + i * 10.5, t, { size: 8.5 }));
      if (th || a) pg.rect(330, y + 1, 8, 8, { fill: colOf(l) });
      thLines.forEach((t, i) => pg.text(342, y + i * 10, t, { size: 8 })); pg.text(440, y, a ? `${a.number || a.nimi}` : '–', { size: 8 });
      pg.text(505, y, l.laius ? String(l.laius).replace('.', ',') + ' m' : '', { size: 8 }); pg.text(545, y, l.staatus === 'tehtud' ? 'Tehtud' : 'Ootel', { size: 8 });
      y += h;
    }
    return doc.toBuffer();
  }

  // ---------- marsruudid ----------
  async function route(c) {
    const { req, res, method, send, readBody, me, A, rights: r, users } = c; const p = c.parts;
    if (!r.muuda && !r.kaik && !r.juht) return send(res, 403, { error: 'Pole õigust' });
    const d = load();
    const needEdit = () => { if (!r.muuda) throw err('Seda saab teha ainult planeerija', 403); };
    const gid = (v, what) => { if (!ID.test(String(v || ''))) throw err('Vigane ' + what); return v; };

    if (p[0] === 'andmed' && method === 'GET') {
      const v = scoped(d, me, r);
      return send(res, 200, { roll: { muuda: !!r.muuda, kaik: !!(r.muuda || r.kaik), juht: !r.muuda && !r.kaik }, piirkonnad: v.piirkonnad, autod: v.autod, tehnika: v.tehnika, toolaadid: v.toolaadid, hooajad: HOOAJAD, loigud: v.loigud, kasutajad: r.muuda ? users().filter(u => u.aktiivne).map(u => ({ id: u.id, nimi: u.nimi, email: u.email })) : [], palett: PALETTE, tile: process.env.RPE_TILE_URL || '', taust: taust(d), taustad: taustad(d), votmed: votmed(d, !!r.muuda), katted: katted(), kaart: r.muuda ? { taust: (d.kaart || {}).taust || 'maaamet', url: (d.kaart || {}).url || '' } : undefined });
    }
    if (p[0] === 'ajalugu' && method === 'GET') { if (!r.muuda && !r.kaik) throw err('Pole õigust', 403); return send(res, 200, { ajalugu: d.ajalugu.slice(-300).reverse() }); }

    if (p[0] === 'tehtud' && p[1] && method === 'POST') {
      const l = d.loigud.find(x => x.id === gid(p[1], 'id')); if (!l) return send(res, 404, { error: 'Lõiku ei leitud' });
      if (!r.muuda && !(r.juht && myCars(d, me).includes(l.autoId))) throw err('See lõik ei ole sinu autole määratud', 403);
      const b = await readBody(req, 65536); const on = !!b.tehtud;
      l.staatus = on ? 'tehtud' : 'ootel'; l.tehtud = on ? { t: new Date().toISOString(), kes: me.nimi || me.email } : null; if (b.markus !== undefined) l.markus = cl(b.markus, 300);
      hist(d, me, on ? 'Tehtud' : 'Tehtud märge eemaldatud', `${l.jrk}. ${l.nimi}`); save(d); A(on ? 'Töö tehtud' : 'Töö taas ootel', l.nimi);
      return send(res, 200, { loik: l });
    }
    if (p[0] === 'pdf' && method === 'GET') {
      if (!r.muuda && !r.kaik) throw err('Pole õigust', 403);
      const u = new URL(req.url, 'http://x'); const buf = pdf(d, gid(u.searchParams.get('piirkond'), 'piirkond'), u.searchParams.get('toolaad') || '');
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="toojaotus.pdf"', 'Cache-Control': 'no-store' }); return res.end(buf);
    }

    // ---- allpool ainult planeerija ----
    needEdit();
    if (p[0] === 'otsi' && method === 'GET') { const u = new URL(req.url, 'http://x'); return send(res, 200, { tulemused: await otsi(u.searchParams.get('q')) }); }
    if (p[0] === 'kaardiseaded' && method === 'POST') {
      needEdit(); const b = await readBody(req, 8e3), id = TAUSTAD[b.taust] ? b.taust : 'maaamet', old = d.kaart || {};
      const url = cl(b.url, 500); if (id === 'oma' && !/^https:\/\/.+\{z\}.+\{x\}.+\{y\}/.test(url)) throw err('Oma kaardiserveri URL peab algama https:// ja sisaldama {z}, {x} ja {y}');
      // võtmed pakkujate kaupa: maskeeritud (••••…) jääb samaks, tühi kustutab, muu salvestatakse
      const vm = { ...(old.votmed || {}) }; if (old.voti && TAUSTAD[old.taust] && TAUSTAD[old.taust].v && !vm[TAUSTAD[old.taust].v]) vm[TAUSTAD[old.taust].v] = old.voti;
      const inp = b.votmed && typeof b.votmed === 'object' ? b.votmed : {};
      for (const k of [...Object.keys(VOTMED), 'oma']) { const v = inp[k]; if (typeof v !== 'string') continue; if (v.startsWith('••••')) continue; const c = cl(v, 200).replace(/\s/g, ''); if (c) vm[k] = c; else delete vm[k]; }
      const t = TAUSTAD[id]; if (t.v && t.v !== 'oma' && !vm[t.v]) throw err(`Selle kaardi jaoks on vaja ${VOTMED[t.v].nimi} API võtit`);
      d.kaart = { taust: id, url: id === 'oma' ? url : (old.url || ''), votmed: vm }; hist(d, me, 'Taustakaart', t.nimi); save(d); return send(res, 200, { ok: true });
    }
    if (p[0] === 'diagnostika' && method === 'GET') {
      const t0 = async (nimi, url, init) => { const t = Date.now(); try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) }); return { nimi, ok: r.ok, ms: Date.now() - t, viga: r.ok ? '' : 'HTTP ' + r.status }; } catch (e) { return { nimi, ok: false, ms: Date.now() - t, viga: (e.cause && (e.cause.code || e.cause.message)) || e.message }; } };
      const q = '[out:json][timeout:10];node(59.4,24.4,59.4005,24.4005);out 1;';
      const rows = await Promise.all([...OVERPASS().map(u => t0('Overpass ' + hostOf(u), u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) })), t0('Nominatim (kohaotsing)', (process.env.RPE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org') + '/status.php', { headers: { 'User-Agent': 'RPE-Haldus/1.0' } }), t0('Maa-ameti kaardiserver', 'https://tiles.maaamet.ee/tm/tms/1.0.0/kaart@GMC/7/70/45.png', {}), t0('Open-Meteo (ilm)', 'https://api.open-meteo.com/v1/forecast?latitude=59&longitude=25&current=temperature_2m', {})]);
      const pid = new URL(req.url, 'http://x').searchParams.get('piirkond'), pi = pid && d.piirkonnad.find(x => x.id === pid);
      if (pi) {
        const [s0, w0, n0, e0] = pi.bbox, qq = `[out:json][timeout:25];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|footway|cycleway|path|road)$"](${s0},${w0},${n0},${e0});out geom tags;`;
        for (const u of OVERPASS()) {
          const t = Date.now(); try {
            const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'RPE-Haldus/1.0' }, body: 'data=' + encodeURIComponent(qq), signal: AbortSignal.timeout(50000) }), tx = await r.text(); let j = null; try { j = JSON.parse(tx); } catch (e) { /* */ }
            rows.push({ nimi: `Tänavapäring „${pi.nimi}“ ${hostOf(u)}`, ok: r.ok && !!j && (j.elements || []).length > 0, ms: Date.now() - t, viga: !r.ok ? 'HTTP ' + r.status : !j ? 'pole JSON: ' + tx.slice(0, 100) : `${(j.elements || []).length} teed${j.remark ? ' · ' + j.remark : ''}${(j.elements || []).length ? '' : ' · bbox ' + pi.bbox.join(',')}` });
          } catch (e) { rows.push({ nimi: `Tänavapäring „${pi.nimi}“ ${hostOf(u)}`, ok: false, ms: Date.now() - t, viga: e.message }); }
        }
      }
      return send(res, 200, { read: rows });
    }
    if (p[0] === 'kihid' && method === 'GET') {
      const u = new URL(req.url, 'http://x'); const pi = d.piirkonnad.find(x => x.id === gid(u.searchParams.get('piirkond'), 'piirkond')); if (!pi) return send(res, 404, { error: 'Piirkonda ei leitud' });
      const k = await kihid(pi, u.searchParams.get('varskenda') === '1'); return send(res, 200, { loodud: k.t, items: k.items });
    }
    if (p[0] === 'teed' && method === 'GET') {
      const u = new URL(req.url, 'http://x'); const pi = d.piirkonnad.find(x => x.id === gid(u.searchParams.get('piirkond'), 'piirkond')); if (!pi) return send(res, 404, { error: 'Piirkonda ei leitud' });
      const t = await teed(pi, u.searchParams.get('varskenda') === '1'); return send(res, 200, { loodud: t.t, teed: t.ways });
    }
    if (p[0] === 'eelseadistus' && method === 'GET') return send(res, 200, { kirjeldus: KEILA.KIRJELDUS, read: KEILA.READ });
    if (p[0] === 'impordi' && method === 'POST') {
      const b = await readBody(req, 2e6); const pi = d.piirkonnad.find(x => x.id === b.piirkondId); const to = d.toolaadid.find(x => x.id === b.toolaadId);
      if (!pi) throw err('Vali piirkond'); if (!to) throw err('Vali tööliik');
      const rows = (Array.isArray(b.read) ? b.read : []).slice(0, 1000); if (!rows.length) throw err('Nimekiri on tühi');
      const [dz, hk, sg] = ['džiip', 'hako', 'segatöö'].map(k => d.tehnika.find(t => t.nimi.toLowerCase().includes(k)));
      const have = new Set(d.loigud.filter(l => l.piirkondId === pi.id && l.toolaadId === to.id).map(l => l.nimi.toLowerCase())); let lisatud = 0, vahele = 0;
      for (const r of rows) {
        const nimi = cl(r[1], 120); if (!nimi) continue; if (have.has(nimi.toLowerCase())) { vahele++; continue; }
        const masin = cl(r[2], 80), m = masin.toLowerCase();
        const dj = /džiip|dziip|jeep/.test(m), hk2 = /hako|avant/.test(m), lab = /labidas|käsi/.test(m), unsure = /\?|täpsusta/.test(m) || (dj && hk2) || lab;
        const th = (unsure ? sg : dj ? dz : hk2 ? hk : sg) || null;
        const note = [masin ? 'Masin: ' + masin : '', cl(r[4], 250)].filter(Boolean).join('. ');
        d.loigud.push({ id: newId(), jrk: (d.jrk[pi.id] = (d.jrk[pi.id] || 0) + 1), nr: cl(r[0], 10), piirkondId: pi.id, toolaadId: to.id, autoId: '', tehnikaId: th ? th.id : '', nimi, geom: [], pikkus: 0, laius: Math.max(0, Math.min(100, num(r[3], 0))), markus: note.slice(0, 300), staatus: 'ootel', tehtud: null, muudetud: new Date().toISOString() });
        have.add(nimi.toLowerCase()); lisatud++;
      }
      if (b.kirjeldus && !pi.kirjeldus) pi.kirjeldus = cl(b.kirjeldus, 1500);
      hist(d, me, 'Nimekiri imporditud', `${pi.nimi}: ${lisatud} lõiku, ${vahele} vahele jäetud`); save(d); A('Töö nimekiri imporditud', `${pi.nimi} ${lisatud}`);
      return send(res, 200, { lisatud, vahele });
    }
    if (p[0] === 'piirkond') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 80); if (nimi.length < 2) throw err('Piirkonna nimi puudub');
        let pi = b.id ? d.piirkonnad.find(x => x.id === gid(b.id, 'id')) : null; const bbox = cleanBbox(b.bbox !== undefined || !pi ? b.bbox : pi.bbox);
        if (!pi) { pi = { id: newId() }; d.piirkonnad.push(pi); }
        if (b.kirjeldus !== undefined) pi.kirjeldus = String(b.kirjeldus).replace(/\r/g, '').trim().slice(0, 1500);
        Object.assign(pi, { nimi, bbox, zoom: Math.min(19, Math.max(8, Math.round(num(b.zoom, pi.zoom || 14)))) }); hist(d, me, 'Piirkond salvestatud', nimi); save(d); A('Töö piirkond', nimi); eelsoojenda(pi); return send(res, 200, { piirkond: pi });
      }
      if (method === 'DELETE' && p[1]) {
        const pi = d.piirkonnad.find(x => x.id === gid(p[1], 'id')); if (!pi) return send(res, 404, { error: 'Ei leitud' });
        const koos = new URL(req.url, 'http://x').searchParams.get('koos') === '1', n = d.loigud.filter(l => l.piirkondId === pi.id).length;
        if (n && !koos) throw err(`Piirkonnas on ${n} lõiku`, 409);
        d.loigud = d.loigud.filter(l => l.piirkondId !== pi.id); delete d.jrk[pi.id];
        d.piirkonnad = d.piirkonnad.filter(x => x !== pi); try { fs.unlinkSync(teedFile(pi.id)); } catch (e) { /* */ } try { fs.unlinkSync(kihidFile(pi.id)); } catch (e) { /* */ } hist(d, me, 'Piirkond kustutatud', pi.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'auto') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 60); if (!nimi) throw err('Auto nimi puudub (nt Džiip, Hako)');
        let a = b.id ? d.autod.find(x => x.id === gid(b.id, 'id')) : null; if (!a) { a = { id: newId() }; d.autod.push(a); }
        const known = new Set(users().map(u => u.id));
        Object.assign(a, { nimi, mark: cl(b.mark, 40), number: cl(b.number, 20).toUpperCase(), liik: cl(b.liik, 40), tehnikaId: d.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : '', varv: COL.test(b.varv) ? b.varv.toLowerCase() : (a.varv || PALETTE[(d.autod.length - 1) % PALETTE.length]), kasutajad: (Array.isArray(b.kasutajad) ? b.kasutajad : []).filter(x => known.has(x)).slice(0, 10) });
        hist(d, me, 'Auto salvestatud', `${a.nimi} ${a.number}`); save(d); A('Töö auto', `${a.nimi} ${a.number}`); return send(res, 200, { auto: a });
      }
      if (method === 'DELETE' && p[1]) {
        const a = d.autod.find(x => x.id === gid(p[1], 'id')); if (!a) return send(res, 404, { error: 'Ei leitud' });
        d.autod = d.autod.filter(x => x !== a); for (const l of d.loigud) if (l.autoId === a.id) l.autoId = ''; hist(d, me, 'Auto kustutatud', a.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'toolaad') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 60); if (!nimi) throw err('Tööliigi nimi puudub');
        let t = b.id ? d.toolaadid.find(x => x.id === gid(b.id, 'id')) : null; if (!t) { t = { id: newId() }; d.toolaadid.push(t); }
        Object.assign(t, { nimi, hooaeg: HOOAJAD[b.hooaeg] ? b.hooaeg : 'talv' }); hist(d, me, 'Tööliik salvestatud', nimi); save(d); return send(res, 200, { toolaad: t });
      }
      if (method === 'DELETE' && p[1]) {
        const t = d.toolaadid.find(x => x.id === gid(p[1], 'id')); if (!t) return send(res, 404, { error: 'Ei leitud' });
        if (d.loigud.some(l => l.toolaadId === t.id)) throw err('Tööliigil on lõike – kustuta need enne.');
        d.toolaadid = d.toolaadid.filter(x => x !== t); hist(d, me, 'Tööliik kustutatud', t.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'tehnika') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 60); if (!nimi) throw err('Tehnika nimi puudub');
        let t = b.id ? d.tehnika.find(x => x.id === gid(b.id, 'id')) : null; if (!t) { t = { id: newId() }; d.tehnika.push(t); }
        Object.assign(t, { nimi, varv: COL.test(b.varv) ? b.varv.toLowerCase() : (t.varv || PALETTE[d.tehnika.length % PALETTE.length]) }); hist(d, me, 'Tehnika salvestatud', nimi); save(d); return send(res, 200, { tehnika: t });
      }
      if (method === 'DELETE' && p[1]) {
        const t = d.tehnika.find(x => x.id === gid(p[1], 'id')); if (!t) return send(res, 404, { error: 'Ei leitud' });
        d.tehnika = d.tehnika.filter(x => x !== t); for (const l of d.loigud) if (l.tehnikaId === t.id) l.tehnikaId = ''; for (const a of d.autod) if (a.tehnikaId === t.id) a.tehnikaId = ''; hist(d, me, 'Tehnika kustutatud', t.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'loik') {
      if (method === 'POST') {
        const b = await readBody(req, 8e6); const pi = d.piirkonnad.find(x => x.id === b.piirkondId); const to = d.toolaadid.find(x => x.id === b.toolaadId);
        if (!pi) throw err('Vali piirkond'); if (!to) throw err('Vali tööliik');
        const a = b.autoId ? d.autod.find(x => x.id === b.autoId) : null; if (b.autoId && !a) throw err('Autot ei leitud');
        let l = b.id ? d.loigud.find(x => x.id === gid(b.id, 'id')) : null; const isNew = !l;
        if (!l) { l = { id: newId(), jrk: (d.jrk[pi.id] = (d.jrk[pi.id] || 0) + 1), staatus: 'ootel', tehtud: null }; d.loigud.push(l); }
        const nimi = cl(b.nimi, 120); if (!nimi) throw err('Lõigu nimi puudub');
        const geom = b.geom !== undefined || isNew ? cleanGeom(b.geom) : l.geom;
        Object.assign(l, { piirkondId: pi.id, toolaadId: to.id, autoId: a ? a.id : '', tehnikaId: d.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : '', nimi, geom, pikkus: lengthM(geom), laius: Math.max(0, Math.min(100, num(b.laius, l.laius || 0))), markus: cl(b.markus, 300), muudetud: new Date().toISOString() });
        hist(d, me, isNew ? 'Lõik lisatud' : 'Lõik muudetud', `${l.jrk}. ${l.nimi}${a ? ' → ' + a.nimi + ' ' + a.number : ''}`); save(d); A('Töö lõik', `${l.nimi}${a ? ' → ' + a.nimi : ''}`);
        return send(res, 200, { loik: l });
      }
      if (method === 'DELETE' && p[1]) {
        const l = d.loigud.find(x => x.id === gid(p[1], 'id')); if (!l) return send(res, 404, { error: 'Ei leitud' });
        d.loigud = d.loigud.filter(x => x !== l); hist(d, me, 'Lõik kustutatud', `${l.jrk}. ${l.nimi}`); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'maara' && method === 'POST') { // mitu lõiku korraga uuele autole / tööliigile
      const b = await readBody(req, 65536); const ids = (Array.isArray(b.ids) ? b.ids : []).filter(x => ID.test(String(x))).slice(0, 500); if (!ids.length) throw err('Vali lõigud');
      const a = b.autoId ? d.autod.find(x => x.id === b.autoId) : null; if (b.autoId && !a) throw err('Autot ei leitud');
      let n = 0; for (const l of d.loigud) if (ids.includes(l.id)) { if (b.autoId !== undefined) l.autoId = a ? a.id : ''; if (b.tehnikaId !== undefined) l.tehnikaId = d.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : ''; n++; }
      hist(d, me, 'Mitme lõigu määramine', `${n} lõiku → ${a ? a.nimi + ' ' + a.number : 'määramata'}`); save(d); return send(res, 200, { muudetud: n });
    }
    return send(res, 404, { error: 'Tundmatu päring' });
  }

  // Avalik (sisselogimiseta) kaart: ainult tänavad, värvid ja staatus – ilma autode, töötajate ja märkusteta
  function avalik() {
    const d = load();
    return {
      piirkonnad: d.piirkonnad.map(p => ({ id: p.id, nimi: p.nimi, bbox: p.bbox })),
      tehnika: d.tehnika.map(t => ({ id: t.id, nimi: t.nimi, varv: t.varv })),
      taust: taust(d),
      loigud: d.loigud.filter(l => l.geom && l.geom.length).map(l => {
        const a = d.autod.find(x => x.id === l.autoId);
        return { id: l.id, nr: l.nr, nimi: l.nimi, piirkondId: l.piirkondId, tehnikaId: l.tehnikaId || (a && a.tehnikaId) || '', geom: l.geom, laius: l.laius, pikkus: l.pikkus, staatus: l.staatus };
      })
    };
  }
  return { route, avalik, load, pdf: (pid, toid) => pdf(load(), pid, toid), HOOAJAD };
}

module.exports = { makeToo };
