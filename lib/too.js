'use strict';
// Tööportaal: tööjaotus kaardil. Piirkond (linn/vald/maakond) → tööliik (nt lume lükkamine, kõnniteed) → lõik (tänav, geomeetria)
// → auto (mark, number, värv). Planeerija määrab, vaataja näeb kõike, juht näeb ainult oma auto lõike ja märgib need tehtuks.
// Tänavate geomeetria tuleb OpenStreetMapist (Overpass), mida server küsib korra piirkonna kohta ja hoiab vahemälus; kasutaja
// võib lõigu ka ise kaardile joonistada. Kõik muudatused lähevad ajalukku. Andmed: DATA_DIR/too/.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pdf, A4 } = require('./pdfw');
const IMPORT = require('./too-import');
const { canShare, hasAssignedDriver } = require('./phone-gps');
const mapArea = require('../public/too-ala');
const { vehicleIds, assignmentsFor, replaceAssignments, key: assignmentKey, aggregate } = require('./work-assignments');
const hooldusklassid = require('../public/too-hooldus');

const err = (m, code = 400) => Object.assign(new Error(m), { code });
const cl = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v, d = 0) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : d; };
const ID = /^[a-f0-9]{10}$/;
const COL = /^#[0-9a-f]{6}$/i;
const PALETTE = ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569'];
const HOOAJAD = { talv: 'Talv', kevad: 'Kevad', suvi: 'Suvi', sugis: 'Sügis', aastaring: 'Aastaringselt' };
const OVERPASS = () => process.env.RPE_OVERPASS_URL ? [process.env.RPE_OVERPASS_URL] : [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter'
];
const NOMINATIM = () => process.env.RPE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
const INADS = () => process.env.RPE_INADS_URL || 'https://inaadress.maaamet.ee/inaadress/gazetteer';
const TEED_TTL = 30 * 864e5;
const MAP_CACHE_VERSION = 3;
const ROAD_TYPES = 'motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|unclassified|residential|living_street|service|track|pedestrian|footway|cycleway|path|steps|road';
const MAP_AGENT = 'RPE-Pakkumised/1.0 (info@rpe.ee)';
const CADASTRE_WMS = 'https://teenus.maaamet.ee/ows/alusandmed-mix';
const CADASTRE_LAYERS = 'KY_KEHTIV_PIIRID';
const roadQuery = bbox => `[out:json][timeout:18];way["highway"~"^(${ROAD_TYPES})$"](${bbox.join(',')});out geom;`;
const newId = () => crypto.randomBytes(5).toString('hex');

function makeToo({ dataDir, readJSON, writeJSON, nominatimFetch, storage, activeSection = () => false }) {
  const DIR = path.join(dataDir, 'too'); fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, 'andmed.json');
  const load = () => {
    const d = (storage ? storage.read('too/andmed.json', () => readJSON(FILE, null)) : readJSON(FILE, null)) || { piirkonnad: [], autod: [], tehnika: [], toolaadid: [], loigud: [], ajalugu: [], jrk: {}, margid: [] };
    d.brigaadid = d.brigaadid || []; d.tehnika = d.tehnika || []; d.piirkonnad = d.piirkonnad || []; d.autod = d.autod || []; d.toolaadid = d.toolaadid || []; d.loigud = d.loigud || []; d.ajalugu = d.ajalugu || []; d.jrk = d.jrk || {}; d.margid = d.margid || [];
    return d;
  };
  const save = d => { if (d.ajalugu.length > 3000) d.ajalugu.splice(0, d.ajalugu.length - 3000); if (storage) storage.write('too/andmed.json', d); else writeJSON(FILE, d); };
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
  // Töötaja isiklik määrang on auto kaudu pärandatud määrangust täpsem.
  const myCars = (d, me) => d.autod.filter(a => (a.kasutajad || []).includes(me.id)).map(a => a.id);
  // Komplekti töö tegijad fikseeritakse lõigu määramisel. Teiste plaanide juhid ei päri seda tööd.
  function setKit(row,tool) {
    const ids = tool?.plaanid?.[row.piirkondId]?.komplektid?.[row.tehnikaId]?.autod?.[row.autoId];
    const kit = tool?.plaanid?.[row.piirkondId]?.komplektid?.[row.tehnikaId];
    if (kit && !row.autoId) row.komplektiAutod=Object.keys(kit.autod); else delete row.komplektiAutod;
    if (ids) row.komplektiJuhid = [...ids]; else delete row.komplektiJuhid;
  }
  const assignedTo = (d, row, id) => row.maarangud?.length ? assignmentsFor(d, row, id).length > 0 : row.juhtId ? row.juhtId === id : row.komplektiJuhid ? row.komplektiJuhid.includes(id) : d.autod.some(a => a.id === row.autoId && (a.kasutajad || []).includes(id));
  const canDrive = (row, actor, d) => assignedTo(d, row, actor.id);
  const worker = u => u?.aktiivne && u.roll !== 'admin' && u.oigused?.includes('toojuht');
  function scoped(d, me, r) {
    if (r.muuda || r.kaik) return d;
    const cars = new Set(myCars(d, me));
    const loigud = d.loigud.filter(l => assignedTo(d, l, me.id)).map(row => {
      if (!row.maarangud?.length) {
        if (row.komplektiJuhid) { cars.add(row.autoId); return {...row,komplektiJuhid:[me.id]}; }
        return row;
      }
      const mine = assignmentsFor(d, row, me.id);
      for (const car of vehicleIds(d, row, me.id)) cars.add(car);
      const result = { ...row, maarangud: mine.map(item => ({
        ...item, nimi: (item.liik === 'auto' ? d.autod : item.liik === 'brigaad' ? d.brigaadid : []).find(x => x.id === item.id)?.nimi || me.nimi
      })) };
      aggregate(result);
      return result;
    });
    const areas = new Set(loigud.map(l => l.piirkondId));
    return { ...d, autod: d.autod.filter(a => cars.has(a.id)), loigud, piirkonnad: d.piirkonnad.filter(a => areas.has(a.id)) };
  }

  // ---------- liiklusmärgid (rpe.ee märgikoostaja kataloog) ----------
  const MARGI_KAT = { hoiatus: 'Hoiatusmärgid', eesoigus: 'Eesõigusmärgid', keeld: 'Keelumärgid', kohustus: 'Kohustusmärgid', osutus: 'Osutusmärgid', juhatus: 'Juhatusmärgid', teenindus: 'Teeninduskohamärgid', lisa: 'Lisateatetahvlid' };
  const MARGI_POP = ['575a', '331', '351', '362', '313a', '376', '361', '833', '684', '821', '734', '413'];
  const MARGID = fs.readFileSync(path.join(__dirname, 'margid.txt'), 'utf8').split('\n').filter(Boolean).map(l => { const [nr, nimi, kat, kiirus, vaartus] = l.split('|'); return { nr, nimi, kat, kiirus: kiirus === '1', ühik: vaartus || '' }; });
  const MARGI_BY = new Map(MARGID.map(m => [m.nr, m]));
  const MARGI_DIR = path.join(DIR, 'margid'); fs.mkdirSync(MARGI_DIR, { recursive: true });
  const MARGI_URL = nr => (process.env.RPE_MARGID_URL || 'https://rpe.ee/wp-content/uploads/2026/10/rpe-marke-%s.svg').replace('%s', nr);
  const margiPlaceholder = nr => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="6" y="6" width="88" height="88" rx="10" fill="#fff" stroke="#6b7280" stroke-width="6"/><text x="50" y="58" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="26" fill="#374151">${nr}</text></svg>`;
  async function margiSvg(nr) {
    const f = path.join(MARGI_DIR, nr + '.svg');
    try { const t = fs.readFileSync(f, 'utf8'); if (t.startsWith('<')) return { svg: t, cache: true }; } catch (e) { /* pole veel vahemälus */ }
    try {
      const r = await fetch(MARGI_URL(nr), { headers: { 'User-Agent': MAP_AGENT, Accept: 'image/svg+xml' }, signal: AbortSignal.timeout(10000) });
      const t = await r.text();
      if (!r.ok || !/<svg[\s>]/i.test(t) || t.length > 200000) throw new Error('HTTP ' + r.status);
      fs.writeFileSync(f, t); return { svg: t, cache: true };
    } catch (e) { return { svg: margiPlaceholder(nr), cache: false }; }
  }
  const cleanMark = (b, d, old) => {
    const nr = old ? old.nr : cl(b.nr, 8); if (!MARGI_BY.has(nr)) throw err('Tundmatu märk');
    const la = num(b.lat, NaN), ln = num(b.lng, NaN); if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw err('Vigane asukoht');
    const pid = old ? old.piirkondId : cl(b.piirkondId, 20); if (!d.piirkonnad.some(x => x.id === pid)) throw err('Piirkonda ei leitud');
    return { nr, piirkondId: pid, lat: Math.round(la * 1e6) / 1e6, lng: Math.round(ln * 1e6) / 1e6, vaartus: cl(b.vaartus, 12), markus: cl(b.markus, 200), kogus: Math.max(1, Math.min(999, Math.round(num(b.kogus, 1)))) };
  };

  // ---------- taustakaart ----------
  const MAURL = k => `https://tiles.maaamet.ee/tm/tms/1.0.0/${k}@GMC/{z}/{x}/{y}.png`;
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
  // Katastripiirid tulevad Web Mercatorit toetavast WMS-ist.
  const KATTED = {
    kataster: { nimi: 'Katastripiirid (Maa- ja Ruumiamet)', h: 'Katastriüksuste piirid lähedalt vaadates', kihid: [{ url: CADASTRE_WMS, wms: CADASTRE_LAYERS, minZoom: 16 }], attr: 'Maa- ja Ruumiamet' }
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
  const hostOf = u => { try { return new URL(u).host; } catch { return 'seadistatud server'; } };
  // Rikkis teenus jäetakse korraks vahele, et järgmised ruudud ei kordaks sama aegunud päringut.
  const unavailable = new Map(); let lastGoodOv = '';
  async function overpassResponse(url, query, timeout = 8000) {
    const seconds = Math.max(1, Math.floor(timeout / 1000));
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'User-Agent': MAP_AGENT, Accept: 'application/json' },
      body: new URLSearchParams({ data: query.replace(/\[timeout:\d+\]/, `[timeout:${seconds}]`) }),
      signal: AbortSignal.timeout(timeout)
    });
    if (!r.ok) {
      const e = new Error('HTTP ' + r.status), retryAfter = r.headers.get('retry-after');
      e.status = r.status;
      e.retryAfter = Number(retryAfter) || Math.max(0, (Date.parse(retryAfter) - Date.now()) / 1000) || 0;
      throw e;
    }
    const data = await r.json().catch(e => {
      if (e.name !== 'SyntaxError') throw e;
      throw new Error('server tagastas vea-lehe (tõenäoliselt on ülekoormatud või piirab päringuid)');
    });
    if (!data || !Array.isArray(data.elements)) throw new Error('vastusest puudus andmeloend');
    if (data.remark) throw new Error(cl(data.remark, 120));
    return data.elements;
  }
  // Ühe korraga läheb Overpassile üks päring: avalikud serverid piiravad samaaegseid päringuid (HTTP 429)
  let ovChain = Promise.resolve();
  const ovPost = (query, budget = 16000) => {
    const deadline = Date.now() + budget;
    const run = ovChain.then(() => ovPost1(query, deadline));
    ovChain = run.catch(() => {});
    return run;
  };
  const ovSleep = ms => new Promise(r => setTimeout(r, ms));
  const ovWhy = e => e.name === 'TimeoutError' ? 'vastus aegus' : e.status === 429 ? 'server piirab päringuid (HTTP 429)' : e.status ? 'HTTP ' + e.status : e.cause?.code || e.message;
  async function ovPost1(query, deadline) {
    const urls = OVERPASS(), fails = new Map(); let busy = [];
    const configured = !!process.env.RPE_OVERPASS_URL;
    for (let round = 0; round < 2; round++) {
      const now = Date.now();
      let list = round === 0 ? urls.filter(url => configured || (unavailable.get(url)?.until || 0) <= now) : busy;
      if (round === 0) {
        for (const url of urls) if (!list.includes(url)) fails.set(url, unavailable.get(url).why);
        list = list.sort((a, b) => (a === lastGoodOv ? -1 : 0) - (b === lastGoodOv ? -1 : 0));
      }
      if (!list.length) break;
      if (round === 1) {
        const delay = Math.max(0, Number(process.env.RPE_OV_RETRY_MS ?? 3000) || 0);
        if (Date.now() + delay >= deadline) break;
        await ovSleep(delay);
      }
      busy = [];
      for (const [i, url] of list.entries()) {
        const timeLeft = deadline - Date.now();
        if (timeLeft <= 0) break;
        const remaining = list.length - i - 1;
        const budget = url === lastGoodOv ? Math.max(timeLeft / (remaining + 1), timeLeft - remaining * 1000) : timeLeft / (remaining + 1);
        try {
          const elements = await overpassResponse(url, query, Math.max(1, Math.min(8000, Math.floor(budget))));
          unavailable.delete(url); lastGoodOv = url;
          return elements;
        } catch (e) {
          // 429 ja 5xx tähendavad, et server on ainult hõivatud: proovime sama päringut varsti uuesti; ajalõpu korral jätame serveri tükiks ajaks vahele
          const wait = e.status === 429 ? Math.min(3600, Math.max(20, e.retryAfter || 0)) * 1000 : e.name === 'TimeoutError' ? 45000 : (e.cause?.code === 'ECONNREFUSED' || e.cause?.code === 'ENOTFOUND') ? 300000 : 30000;
          const why = hostOf(url) + ': ' + ovWhy(e);
          unavailable.set(url, { until: Date.now() + wait, why });
          if (configured && [429, 502, 503, 504].includes(e.status)) busy.push(url);
          fails.set(url, why);
        }
      }
      if (!busy.length) break;
    }
    throw err('OpenStreetMapi andmeid ei saanud (' + ([...fails.values()].join('; ') || 'päringu aeg sai täis') + '). Proovi uuesti mõne minuti pärast.', 502);
  }
  // Piirkond jagatakse ruutudeks (iga ≤ ~0,03° × 0,06°): väikesed päringud on kiired ega aegu; ruudud käivad 2 korraga
  function tiles(bbox) {
    const [s, w, n, e] = bbox, ny = Math.max(1, Math.ceil((n - s) / 0.03)), nx = Math.max(1, Math.ceil((e - w) / 0.06)), out = [];
    for (let i = 0; i < ny; i++) for (let k = 0; k < nx; k++) out.push([s + (n - s) * i / ny, w + (e - w) * k / nx, s + (n - s) * (i + 1) / ny, w + (e - w) * (k + 1) / nx].map(v => Math.round(v * 1e6) / 1e6));
    return out;
  }
  // Ruutude tulemused jäävad ajutiselt meelde: ebaõnnestunud laadimise kordamisel päritakse ainult puuduvad ruudud
  const tileCache = new Map(), tilePending = new Map();
  async function perTile(bbox, fn, kind, windowTiles, refresh) {
    const ts = windowTiles || tiles(bbox), res = [], failed = [], warned = new Set(); let idx = 0, lastErr = null;
    const keyOf = t => kind + ':' + t.join(',');
    const worker = async () => {
      while (idx < ts.length) {
        const t = ts[idx++], c = tileCache.get(keyOf(t));
        if (!refresh && c && Date.now() - c.t < 3600000) { res.push(...c.items); continue; }
        const key = keyOf(t);
        try {
          if (!tilePending.has(key)) {
            tilePending.set(key, fn(t).then(items => {
              if (!items.warn) tileCache.set(key, { t: Date.now(), items });
              return items;
            }).finally(() => tilePending.delete(key)));
          }
          const items = await tilePending.get(key);
          if (items.warn) warned.add(items.warn);
          res.push(...items);
        } catch (e) { failed.push(t); lastErr = e; }
      }
    };
    await Promise.all([worker(), worker()]);
    if (failed.length === ts.length) throw lastErr;
    if (!windowTiles && !failed.length && !warned.size) for (const t of ts) tileCache.delete(keyOf(t));
    while (tileCache.size > 600) tileCache.delete(tileCache.keys().next().value);
    const seen = new Set(), out = res.filter(x => { const k = (x.osm || 'way') + ':' + x.i; if (seen.has(k)) return false; seen.add(k); return true; });
    if (failed.length) { out.partial = failed.length; out.total = ts.length; }
    if (warned.size) out.warn = [...warned].join(', ');
    return out;
  }
  const overpass = (bbox, windows, refresh) => perTile(bbox, teedTile, 'teed', windows, refresh);
  function wayPoints(geometry) {
    return (Array.isArray(geometry) ? geometry : []).filter(p => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .map(p => [Math.round(p.lat * 1e6) / 1e6, Math.round(p.lon * 1e6) / 1e6]);
  }
  // ---------- teed: Maa- ja Ruumiameti ETAK (esmane allikas) + OpenStreetMap (kõnniteed ja varuallikas) ----------
  const ETAK_URL = () => process.env.RPE_ETAK_URL || 'https://gsavalik.envir.ee/geoserver/etak/ows';
  const ETAK_ON = () => process.env.RPE_ETAK !== '0';
  // ETAK tee tüüp → sama klass, mida kaart OpenStreetMapi teedel kasutab
  const etakClass = pr => {
    switch (Number(pr.tyyp)) {
      case 10: return 'primary'; case 20: return 'secondary'; case 30: return 'tertiary'; case 40: return 'tertiary_link';
      case 50: return Number(pr.tahtsus) <= 10 ? 'tertiary' : 'residential';
      case 60: return 'service'; case 70: return 'track'; case 80: return 'cycleway'; default: return 'residential';
    }
  };
  async function etakTile(bbox, count = 5000) {
    const [s, w, n, e] = bbox, out = []; let start = 0;
    for (let page = 0; page < 6; page++) {
      const u = new URL(ETAK_URL());
      u.search = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: 'etak:e_501_tee_j', outputFormat: 'application/json', srsName: 'EPSG:4326', count: String(count), startIndex: String(start), bbox: `${w},${s},${e},${n},EPSG:4326` });
      const r = await fetch(u, { headers: { 'User-Agent': MAP_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) { const er = new Error('HTTP ' + r.status); er.status = r.status; throw er; }
      const j = await r.json().catch(() => { throw new Error('ETAK tagastas vea-lehe'); });
      if (!j || !Array.isArray(j.features)) throw new Error('ETAK vastusest puudus objektide loend');
      for (const f of j.features) {
        const pr = f.properties || {}, g = f.geometry; if (!g) continue;
        const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        lines.forEach((ln, k) => {
          const pts = ln.filter(c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map(c => [Math.round(c[1] * 1e6) / 1e6, Math.round(c[0] * 1e6) / 1e6]);
          if (pts.length < 2) return;
          out.push({ i: 'e' + (f.id ? String(f.id).replace(/^.*\./, '') : pr.fid) + (k ? '_' + k : ''), n: cl(pr.ads_nimetus || pr.nimetus || '', 80), h: etakClass(pr), k: '', g: pts });
        });
      }
      if (count === 1 || j.features.length < count) return out;
      start += count;
    }
    return out;
  }
  // Kõnniteid ja ülekäiguradasid ETAK-is pole: need tulevad OpenStreetMapist. Kui see ei vasta, jäävad kõnniteed puudu, teed tulevad ikka.
  async function osmFootTile(bbox) {
    const elements = await ovPost(`[out:json][timeout:6];way["highway"="footway"](${bbox.join(',')});out geom;`, 6500);
    const ways = [];
    for (const x of elements) {
      if (x.type !== 'way' || !x.tags?.highway) continue;
      const g = wayPoints(x.geometry); if (g.length < 2) continue;
      const { name, footway } = x.tags;
      ways.push({ i: x.id, n: name || '', h: 'footway', ...(x.tags?.area === 'yes' ? { area: true } : {}), k: footway === 'sidewalk' || footway === 'crossing' ? footway : '', g });
    }
    return ways;
  }
  async function teedTile(bbox) {
    if (!ETAK_ON()) return overpass1(bbox);
    let roads;
    try { roads = await etakTile(bbox); } catch (e) { return overpass1(bbox); }
    try { const foot = await osmFootTile(bbox); return roads.concat(foot); } catch (e) { roads.warn = 'kõnniteed'; return roads; }
  }
  async function overpass1(bbox) {
    const elements = await ovPost(roadQuery(bbox));
    const ways = [];
    for (const x of elements) {
      if (x.type !== 'way' || !x.tags?.highway) continue;
      const g = wayPoints(x.geometry);
      if (g.length < 2) continue;
      const { name, highway, footway } = x.tags;
      ways.push({ i: x.id, n: name || '', h: highway, ...(x.tags?.area === 'yes' ? { area: true } : {}), k: footway === 'sidewalk' || footway === 'crossing' ? footway : '', g });
    }
    return ways;
  }
  const kihidFile = id => path.join(DIR, `kihid-${id}.json`);
  async function overpassKihid(bbox, windows, refresh) {
    return perTile(bbox, overpassKihid1, 'kihid', windows, refresh);
  }
  async function overpassKihid1(bbox) {
    const [s, w, n, e] = bbox, b = `(${s},${w},${n},${e})`;
    const q = `[out:json][timeout:18];(nwr["amenity"="parking"]${b};node["highway"="bus_stop"]${b};node["public_transport"="platform"]["bus"="yes"]${b};nwr["place"="square"]${b};way["highway"="pedestrian"]["area"="yes"]${b};node["highway"="crossing"]${b};node["highway"="traffic_signals"]${b};nwr["amenity"~"^(school|kindergarten|hospital|fire_station)$"]${b};);out geom;`;
    const elements = await ovPost(q), out = [], rd = v => Math.round(v * 1e5) / 1e5;
    for (const x of elements) {
      const t = x.tags || {}; let k = '';
      if (t.amenity === 'parking') k = 'pk'; else if (t.highway === 'bus_stop' || (t.public_transport === 'platform' && t.bus === 'yes')) k = 'bp'; else if (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes')) k = 'pl'; else if (t.highway === 'crossing') k = 'ul'; else if (t.highway === 'traffic_signals') k = 'fo'; else if (['school', 'kindergarten', 'hospital', 'fire_station'].includes(t.amenity)) k = 'as';
      if (!k) continue;
      const o = { t: k, i: x.id, osm: x.type, n: cl(t.name || '', 80) };
      if (k === 'pk') { o.a = ['private', 'customers', 'permit', 'no', 'residents', 'delivery'].includes(t.access) ? 'era' : 'linn'; if (t.capacity) o.c = cl(t.capacity, 10); if (t.fee === 'yes') o.f = 1; }
      if (k === 'as') o.s = t.amenity;
      if (x.type === 'node' && Number.isFinite(x.lat) && Number.isFinite(x.lon)) o.p = [rd(x.lat), rd(x.lon)];
      else {
        const g = wayPoints(x.geometry);
        if ((k === 'pk' || k === 'pl') && g.length > 2) o.g = g;
        else {
          const points = x.type === 'relation' ? (x.members || []).flatMap(m => wayPoints(m.geometry)) : g;
          if (!points.length) continue;
          o.p = [0, 1].map(i => rd(points.reduce((sum, p) => sum + p[i], 0) / points.length));
        }
      }
      out.push(o);
    }
    return out;
  }
  let logN = [];
  const inflight = new Map();
  async function piirkonnaAndmed(p, refresh, kind, file, field, loader, view) {
    const areaKey = JSON.stringify(p.bbox);
    let scope = { bbox: p.bbox };
    if (mapArea.large(p.bbox)) {
      if (!view) throw err('Suure piirkonna kihtide laadimiseks suurenda kaarti.');
      scope = mapArea.viewport(p.bbox, cleanBbox(view.split(',')));
      if (scope.reason) return { [field]: [], vaade: scope.reason };
    }
    const scopeKey = JSON.stringify(scope.bbox), key = [kind, p.id, areaKey, scopeKey].join(':');
    if (inflight.has(key)) return inflight.get(key);
    const saved = readJSON(file(p.id), null);
    const sameArea = saved && Array.isArray(saved[field]) && JSON.stringify(saved.bbox) === scopeKey && (!scope.tiles || saved.ala === areaKey);
    // Vanad tühjad vastused võisid tulla ainult Šveitsi katvast peeglist.
    const expectedVersion = sameArea && saved.v === MAP_CACHE_VERSION;
    if (expectedVersion && !refresh && Date.now() - saved.t < TEED_TTL) return saved;
    const promise = (async () => {
      try {
        const items = await loader(scope.bbox, scope.tiles, !!(scope.tiles && refresh && expectedVersion));
        const out = { v: MAP_CACHE_VERSION, t: Date.now(), bbox: scope.bbox, [field]: items, ...(scope.tiles ? { ala: areaKey } : {}) };
        if (items.warn && !items.partial) {
          const msg = 'OpenStreetMapi andmeid (' + items.warn + ') ei saanud laadida. Teed on olemas, proovi mõne minuti pärast uuesti.';
          if (expectedVersion || (sameArea && saved[field].length)) return { ...saved, hoiatus: msg + ' Kuvan varem salvestatud kaardikihti.' };
          return { ...out, hoiatus: msg };
        }
        if (items.partial) {
          // Osaline tulemus ei kirjuta salvestatud andmeid üle; puuduvad ruudud tulevad järgmise katsega
          if (expectedVersion || (sameArea && saved[field].length)) return { ...saved, hoiatus: `Andmeid ei saanud täielikult värskendada (${items.partial} / ${items.total} kaardiruutu ei laadinud). Kuvan varem salvestatud kaardikihti.` };
          return { ...out, hoiatus: `Osa andmeid puudub: ${items.partial} / ${items.total} kaardiruutu ei laadinud. Proovi mõne minuti pärast uuesti, puuduvad ruudud laaditakse juurde.` };
        }
        if (load().piirkonnad.some(area => area.id === p.id && JSON.stringify(area.bbox) === areaKey)) writeJSON(file(p.id), out);
        return out;
      } catch (e) {
        if (!expectedVersion && !(sameArea && saved[field].length)) throw e;
        return { ...saved, hoiatus: 'Andmeid ei saanud värskendada. Kuvan varem salvestatud kaardikihti.' };
      }
    })();
    inflight.set(key, promise);
    try { return await promise; } finally { inflight.delete(key); }
  }
  const kihid = (p, refresh, view) => piirkonnaAndmed(p, refresh, 'kihid', kihidFile, 'items', overpassKihid, view);
  const teed = (p, refresh, view) => piirkonnaAndmed(p, refresh, 'teed', teedFile, 'ways', overpass, view);
  const LIIK = { county: 'Maakond', state: 'Maakond', municipality: 'Vald', city: 'Linn', town: 'Linn', borough: 'Linnaosa', suburb: 'Linnaosa', city_district: 'Linnaosa', village: 'Küla', hamlet: 'Küla', small_town: 'Alevik', quarter: 'Linnaosa', neighbourhood: 'Linnaosa' };
  const searchHit = (nimi, liik, kirjeldus, bounds) => {
    if (!nimi) return null;
    try { return { nimi: cl(nimi, 80), liik, kirjeldus: cl(kirjeldus, 140), bbox: cleanBbox(bounds) }; }
    catch (e) { return null; }
  };
  async function osmSearch(q) {
    const url = new URL(NOMINATIM());
    url.search = new URLSearchParams({ q, format: 'json', limit: '8', addressdetails: '1', countrycodes: 'ee' });
    const r = await (nominatimFetch || fetch)(url.toString(), { headers: { 'User-Agent': MAP_AGENT, 'Accept-Language': 'et' }, signal: AbortSignal.timeout(4500) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    return j.filter(x => x.boundingbox).map(x => searchHit(x.name || String(x.display_name || '').split(',')[0], LIIK[x.addresstype] || LIIK[x.type] || '',
      x.display_name, [x.boundingbox[0], x.boundingbox[2], x.boundingbox[1], x.boundingbox[3]])).filter(Boolean);
  }
  async function inadsSearch(q) {
    const url = new URL(INADS());
    url.search = new URLSearchParams({ address: q, results: '8', features: 'EHAK' });
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': MAP_AGENT }, signal: AbortSignal.timeout(5500) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    return j.addresses.map(a => {
      if (!a.g_boundingbox) return null;
      const points = a.g_boundingbox.trim().split(/\s+/).map(p => p.split(',').map(Number));
      const lats = points.map(p => p[0]), lons = points.map(p => p[1]);
      const nimi = a.asustusyksus || a.omavalitsus || a.maakond;
      const type = /\b(linn|vald|küla|alevik|alev|maakond)$/i.exec(nimi || '')?.[1] || '';
      return searchHit(nimi, type ? type[0].toUpperCase() + type.slice(1) : '', a.ipikkaadress || a.pikkaadress,
        [Math.min(...lats), Math.min(...lons), Math.max(...lats), Math.max(...lons)]);
    }).filter(Boolean);
  }
  async function otsi(q) {
    q = cl(q, 100); if (q.length < 2) throw err('Sisesta otsitav koht');
    const sources = process.env.RPE_NOMINATIM_URL || nominatimFetch ? [osmSearch, inadsSearch] : [inadsSearch, osmSearch];
    let answered = false;
    for (const search of sources) {
      try {
        const results = await search(q);
        answered = true;
        if (results.length) return results;
      } catch (e) { /* Proovime järgmist kohaotsingut. */ }
    }
    if (answered) return [];
    throw err('Kohanime otsing ei vasta praegu. Piirkonna saad lisada ka praeguse kaadriga.', 502);
  }

  // ---------- PDF ----------
  const hex = h => h;
  function matchesWork(d, toid, season) {
    const ids = new Set(d.toolaadid.filter(t => (t.hooaeg || 'aastaring') === season).map(t => t.id));
    return row => (!toid || row.toolaadId === toid) && (!season || ids.has(row.toolaadId));
  }
  function pdf(d, pid, toid, season) {
    const p = d.piirkonnad.find(x => x.id === pid); if (!p) throw err('Piirkonda ei leitud', 404);
    const to = d.toolaadid.find(x => x.id === toid);
    const match = matchesWork(d, toid, season);
    const ls = d.loigud.filter(l => l.piirkondId === pid && match(l)).sort((a, b) => a.jrk - b.jrk);
    const carOf = id => d.autod.find(a => a.id === id); const thOf = l => { const c = carOf(l.autoId); return d.tehnika.find(t => t.id === (l.tehnikaId || (c && c.tehnikaId))); }; const colOf = l => (thOf(l) || carOf(l.autoId) || { varv: '#999999' }).varv; const toOf = id => (d.toolaadid.find(t => t.id === id) || {}).nimi || '';
    const doc = new Pdf({ title: `${p.nimi} – tööjaotus` }); const W = A4[0];
    let pg = doc.page(); let y = 44;
    pg.text(40, y, `${p.nimi} – tööjaotus`, { size: 18, bold: true }); y += 22;
    pg.text(40, y, `${to ? to.nimi : (Object.hasOwn(HOOAJAD, season) ? HOOAJAD[season] : 'Kõik tööliigid')} · ${ls.length} lõiku · ${new Date().toISOString().slice(0, 10)}`, { size: 10, color: '#555555' }); y += 14;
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
      const autod = v.autod.map(({ gpsSeos, gpsJuhtId, ...car }) => r.muuda && gpsJuhtId ? { ...car, gpsJuhtId } : v !== d ? { ...car, kasutajad: [me.id] } : car);
      const gpsAutod = v.autod.filter(car => hasAssignedDriver(car, me.id)).map(({ id, nimi, number }) => ({ id, nimi, number }));
      return send(res, 200, { roll: { muuda: !!r.muuda, kaik: !!(r.muuda || r.kaik), juht: v !== d }, piirkonnad: v.piirkonnad, brigaadid: r.muuda ? v.brigaadid : [], autod, gpsAutod, tehnika: v === d ? v.tehnika : v.tehnika.map(({ tootajad, ...x }) => x), toolaadid: r.muuda ? v.toolaadid : v.toolaadid.map(({ plaanid, ...t }) => t), hooajad: HOOAJAD, loigud: v.loigud, margid: v === d ? d.margid : [], kasutajad: r.muuda ? users().filter(u => u.aktiivne).map(u => ({ id: u.id, nimi: u.nimi, email: u.email, kasutajanimi: u.kasutajanimi, gps: canShare(u), juht: !!worker(u) })) : [], palett: PALETTE, tile: process.env.RPE_TILE_URL || '', taust: taust(d), taustad: taustad(d), votmed: votmed(d, !!r.muuda), katted: katted(), kaart: r.muuda ? { taust: (d.kaart || {}).taust || 'maaamet', url: (d.kaart || {}).url || '' } : undefined });
    }
    if (p[0] === 'margid' && method === 'GET') return send(res, 200, { margid: MARGID, kat: MARGI_KAT, pop: MARGI_POP });
    if (p[0] === 'margipilt' && p[1] && method === 'GET') {
      const nr = String(p[1]).replace(/\.svg$/, ''); if (!MARGI_BY.has(nr)) return send(res, 404, { error: 'Märki ei leitud' });
      const { svg, cache } = await margiSvg(nr);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': cache ? 'private, max-age=604800' : 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
      return res.end(svg);
    }
    if (p[0] === 'mark') {
      if (method === 'POST') {
        needEdit(); const b = await readBody(req, 16384); const old = b.id ? d.margid.find(x => x.id === gid(b.id, 'id')) : null; if (b.id && !old) return send(res, 404, { error: 'Märki ei leitud' });
        const v = cleanMark(b, d, old);
        if (old) { Object.assign(old, v, { muudetud: new Date().toISOString() }); hist(d, me, 'Märgi muutmine', `${old.nr} ${MARGI_BY.get(old.nr).nimi}`); save(d); return send(res, 200, { mark: old }); }
        const m = { id: newId(), ...v, loodud: new Date().toISOString() }; d.margid.push(m); hist(d, me, 'Märgi lisamine', `${m.nr} ${MARGI_BY.get(m.nr).nimi}`); save(d); return send(res, 200, { mark: m });
      }
      if (method === 'DELETE' && p[1]) {
        needEdit(); const m = d.margid.find(x => x.id === gid(p[1], 'id')); if (!m) return send(res, 404, { error: 'Märki ei leitud' });
        d.margid = d.margid.filter(x => x.id !== m.id); hist(d, me, 'Märgi kustutamine', `${m.nr} ${MARGI_BY.get(m.nr).nimi}`); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'ajalugu' && method === 'GET') { if (!r.muuda && !r.kaik) throw err('Pole õigust', 403); return send(res, 200, { ajalugu: d.ajalugu.slice(-300).reverse() }); }

    if (p[0] === 'tehtud' && p[1] && method === 'POST') {
      const l = d.loigud.find(x => x.id === gid(p[1], 'id')); if (!l) return send(res, 404, { error: 'Lõiku ei leitud' });
      if (!r.muuda) throw err('Töötaja lõpetab lõigu aktiivses tööseansis.', 403);
      const b = await readBody(req, 65536); if (l.maarangud?.length) throw err('Muuda tööseisu iga määrangu juures eraldi', 409); const on = !!b.tehtud;
      l.staatus = on ? 'tehtud' : 'ootel'; l.tehtud = on ? { t: new Date().toISOString(), kes: me.nimi || me.email } : null; if (b.markus !== undefined) l.markus = cl(b.markus, 300);
      hist(d, me, on ? 'Tehtud' : 'Tehtud märge eemaldatud', `${l.jrk}. ${l.nimi}`); save(d); A(on ? 'Töö tehtud' : 'Töö taas ootel', l.nimi);
      return send(res, 200, { loik: l });
    }
    if (p[0] === 'excel' && method === 'GET') {
      if (!r.muuda && !r.kaik) throw err('Pole õigust', 403);
      const u = new URL(req.url, 'http://x'), pid = gid(u.searchParams.get('piirkond'), 'piirkond'), toid = u.searchParams.get('toolaad') || ''; const pi = d.piirkonnad.find(x => x.id === pid); if (!pi) throw err('Piirkonda ei leitud', 404);
      const thOf = l => { const c = d.autod.find(a => a.id === l.autoId); return d.tehnika.find(t => t.id === (l.tehnikaId || (c && c.tehnikaId))); };
      const match = matchesWork(d, toid, u.searchParams.get('hooaeg'));
      const rows = d.loigud.filter(l => l.piirkondId === pid && match(l)).sort((a, b) => a.jrk - b.jrk).map(l => { const t = thOf(l); return { nr: l.nr || '', nimi: l.nimi, tehnika: t ? t.nimi : '', varv: t ? t.varv : '', laius: l.laius || 0 }; });
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="toojaotus-${pi.nimi.replace(/[^\p{L}\d]+/gu, '-')}.xlsx"`, 'Cache-Control': 'no-store' }); return res.end(IMPORT.toXlsx(rows, d.tehnika));
    }
    if (p[0] === 'pdf' && method === 'GET') {
      if (!r.muuda && !r.kaik) throw err('Pole õigust', 403);
      const u = new URL(req.url, 'http://x'); const buf = pdf(d, gid(u.searchParams.get('piirkond'), 'piirkond'), u.searchParams.get('toolaad') || '', u.searchParams.get('hooaeg'));
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="toojaotus.pdf"', 'Cache-Control': 'no-store' }); return res.end(buf);
    }

    if (p[0] === 'kihid' && method === 'GET') {
      const u = new URL(req.url, 'http://x'); const pi = d.piirkonnad.find(x => x.id === gid(u.searchParams.get('piirkond'), 'piirkond')); if (!pi) return send(res, 404, { error: 'Piirkonda ei leitud' });
      if (!r.muuda && !r.kaik && !d.loigud.some(l => l.piirkondId === pi.id && assignedTo(d, l, me.id))) throw err('Piirkond pole sulle määratud', 403);
      const k = await kihid(pi, u.searchParams.get('varskenda') === '1', u.searchParams.get('vaade')); return send(res, 200, { loodud: k.t, items: k.items, hoiatus: k.hoiatus, vaade: k.vaade });
    }
    if (p[0] === 'teed' && method === 'GET') {
      const u = new URL(req.url, 'http://x'); const pi = d.piirkonnad.find(x => x.id === gid(u.searchParams.get('piirkond'), 'piirkond')); if (!pi) return send(res, 404, { error: 'Piirkonda ei leitud' });
      if (!r.muuda && !r.kaik && !d.loigud.some(l => l.piirkondId === pi.id && assignedTo(d, l, me.id))) throw err('Piirkond pole sulle määratud', 403);
      const t = await teed(pi, u.searchParams.get('varskenda') === '1', u.searchParams.get('vaade')); return send(res, 200, { loodud: t.t, teed: t.ways, hoiatus: t.hoiatus, vaade: t.vaade });
    }
    // ---- allpool ainult planeerija ----
    needEdit();
    const checkWorker = id => {
      if (id !== '' && !users().some(u => u.id === id && worker(u))) throw err('Vali aktiivne töötaja, kellel on õigus „Kaart: juht“');
    };
    if (p[0] === 'tootaja-seosed' && p[1] && method === 'POST') {
      const id = p[1], body = await readBody(req, 65536), data = load();
      checkWorker(id);
      // Rakendame ainult vormis muudetud seosed ja loeme enne salvestamist värske seisu.
      const collect = (changes, rows, key, max) => {
        if (!Array.isArray(changes)) throw err('Vigane seoste loend');
        const byId = new Map(rows.map(row => [row.id, row])), seen = new Set();
        return changes.map(change => {
          const row = byId.get(change?.id);
          if (!row || typeof change.seotud !== 'boolean' || seen.has(row.id)) throw err('Vigane või aegunud seos');
          seen.add(row.id);
          const members = new Set(row[key] || []);
          if (change.seotud && !members.has(id) && members.size >= max) throw err(`„${row.nimi}“ lubab kuni ${max} liiget`, 409);
          if (change.seotud) members.add(id); else members.delete(id);
          return { row, members: [...members] };
        });
      };
      const cars = collect(body?.autod, data.autod, 'kasutajad', 10);
      const categories = collect(body?.kategooriad, data.tehnika, 'tootajad', 30);
      for (const { row, members } of cars) {
        row.kasutajad = members;
        if (row.gpsJuhtId === id && !members.includes(id)) { delete row.gpsJuhtId; delete row.gpsSeos; }
      }
      for (const { row, members } of categories) row.tootajad = members;
      if (cars.length || categories.length) {
        const name = users().find(u => u.id === id)?.nimi || id;
        hist(data, me, 'Töötaja seosed salvestatud', name); save(data); A('Töötaja seosed', name);
      }
      return send(res, 200, { ok: true });
    }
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
      const probe = async (nimi, test) => {
        const t = Date.now();
        try { const info = await test(); return { nimi, ok: true, ms: Date.now() - t, viga: info || '' }; }
        catch (e) { return { nimi, ok: false, ms: Date.now() - t, viga: e.name === 'TimeoutError' ? 'Vastus aegus' : e.cause?.code || e.message }; }
      };
      const u = new URL(req.url, 'http://x');
      const area = d.piirkonnad.find(x => x.id === u.searchParams.get('piirkond'));
      const bbox = area ? (([s, w, n, e]) => [s, w, Math.min(n, s + 0.03), Math.min(e, w + 0.06)])(area.bbox)
        : [59.296, 24.388, 59.32, 24.44];
      const json = async (url, init) => {
        const response = await fetch(url, { signal: AbortSignal.timeout(10000), ...init });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      };
      const rows = await Promise.all([
        ...OVERPASS().map(url => probe('OpenStreetMap · ' + hostOf(url), async () => {
          const elements = await overpassResponse(url, roadQuery(bbox), 10000);
          return elements.length + ' teelõiku proovialal';
        })),
        ...(ETAK_ON() ? [probe('Maa- ja Ruumiamet · ETAK teed', async () => { await etakTile([bbox[0], bbox[1], bbox[0] + 0.004, bbox[1] + 0.004], 1); })] : []),
        probe('Nominatim · kohaotsing', async () => {
          const results = await osmSearch('Keila');
          if (!Array.isArray(results) || !results.length) throw new Error('Keila prooviotsing ei andnud tulemust');
        }),
        probe('Maa- ja Ruumiamet · kohaotsing', async () => {
          if (!(await inadsSearch('Viimsi')).length) throw new Error('Viimsi prooviotsing ei andnud tulemust');
        }),
        probe('Maa- ja Ruumiameti taustakaart', async () => {
          const url = MAURL('kaart').replace('{z}', '15').replace('{x}', '18606').replace('{y}', '23126');
          const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
          if (!response.ok || !(response.headers.get('content-type') || '').startsWith('image/')) throw new Error('Kaardipilti ei saadud (HTTP ' + response.status + ')');
          await response.arrayBuffer();
        }),
        probe('Open-Meteo · ilm', async () => { await json('https://api.open-meteo.com/v1/forecast?latitude=59&longitude=25&current=temperature_2m'); })
      ]);
      return send(res, 200, { read: rows });
    }
    if (p[0] === 'impordi-naidis' && method === 'GET') {
      if (!r.muuda) throw err('Seda saab teha ainult planeerija', 403);
      const teh = [{ nimi: 'Džiip', varv: '#16a34a' }, { nimi: 'Hako / Avant', varv: '#dc2626' }, { nimi: 'Segatöö / täpsustada', varv: '#eab308' }];
      const rows = [['1', 'Näidistänav 1', 'Džiip', 2.5], ['2', 'Näidistänav 2', 'Hako / Avant', 2], ['3', 'Näidistänav 3', 'Segatöö / täpsustada', 1.5]].map(([nr, nimi, tehnika, laius]) => ({ nr, nimi, tehnika, laius, varv: teh.find(t => t.nimi === tehnika).varv }));
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="naidisfail-tanavad.xlsx"', 'Cache-Control': 'no-store' }); return res.end(IMPORT.toXlsx(rows, teh));
    }
    if (p[0] === 'impordi-fail' && method === 'POST') {
      needEdit(); const b = await readBody(req, 40e6); if (typeof b.data !== 'string' || !b.data) throw err('Fail puudub');
      let out; try { out = IMPORT.parseFile(Buffer.from(b.data, 'base64'), cl(b.name, 120)); } catch (e) { throw err('Faili ei õnnestunud lugeda: ' + (e && e.message || e)); }
      if (!out.rows.length) throw err('Failist ei leitud ühtegi objekti (vaja: nr, nimi, tehnika, laius)');
      return send(res, 200, { read: out.rows.slice(0, 1000).map(r => [r.nr, r.nimi, r.tehnika, r.laius || '']), varvid: out.varvid });
    }
    if (p[0] === 'impordi' && method === 'POST') {
      needEdit(); const b = await readBody(req, 2e6); const pi = d.piirkonnad.find(x => x.id === b.piirkondId); let to = d.toolaadid.find(x => x.id === b.toolaadId);
      if (!pi) throw err('Vali piirkond');
      if (!to && cl(b.toolaadNimi, 60)) { to = d.toolaadid.find(x => x.nimi.toLowerCase() === cl(b.toolaadNimi, 60).toLowerCase()); if (!to) { to = { id: newId(), nimi: cl(b.toolaadNimi, 60), hooaeg: 'talv' }; d.toolaadid.push(to); } }
      if (!to) throw err('Vali või sisesta tööliik');
      const rows = (Array.isArray(b.read) ? b.read : []).slice(0, 1000); if (!rows.length) throw err('Nimekiri on tühi');
      const varvid = b.varvid && typeof b.varvid === 'object' ? b.varvid : {}, uued = [];
      const ensure = (key, nimi, varv) => { let t = d.tehnika.find(x => x.nimi.toLowerCase().includes(key)); if (!t) { const hex = varvid[nimi]; t = { id: newId(), nimi, varv: COL.test(hex) ? hex.toLowerCase() : varv, kirjeldus: '', tootajad: [] }; d.tehnika.push(t); uued.push(nimi); } return t; };
      const keyOf = (nr, nimi) => (String(nr || '') + '|' + nimi).toLowerCase();
      const have = new Set(d.loigud.filter(l => l.piirkondId === pi.id && l.toolaadId === to.id).map(l => keyOf(l.nr, l.nimi))); let lisatud = 0, vahele = 0;
      for (const r of rows) {
        const nimi = cl(r[1], 120); if (!nimi) continue; const nr = cl(r[0], 10); if (have.has(keyOf(nr, nimi))) { vahele++; continue; }
        const masin = cl(r[2], 80), m = masin.toLowerCase(); let th = null;
        if (masin) {
          th = d.tehnika.find(x => x.nimi.toLowerCase() === m) || null;
          const vk = Object.keys(varvid).find(k => k.toLowerCase() === m);
          if (!th && vk) th = ensure(m, vk, '#9ca3af');
          if (!th) {
            const dj = /džiip|dziip|jeep/.test(m), hk2 = /hako|avant/.test(m), unsure = /\?|täpsusta|labidas|käsi|segatöö/.test(m) || (dj && hk2);
            th = unsure ? ensure('segatöö', 'Segatöö / täpsustada', '#eab308') : dj ? ensure('džiip', 'Džiip', '#16a34a') : hk2 ? ensure('hako', 'Hako / Avant', '#dc2626') : (varvid[masin] ? ensure(m, masin, '#9ca3af') : ensure('segatöö', 'Segatöö / täpsustada', '#eab308'));
          }
        }
        d.loigud.push({ id: newId(), jrk: (d.jrk[pi.id] = (d.jrk[pi.id] || 0) + 1), nr, piirkondId: pi.id, toolaadId: to.id, autoId: '', tehnikaId: th ? th.id : '', nimi, geom: [], pikkus: 0, laius: Math.max(0, Math.min(100, num(String(r[3] == null ? '' : r[3]).replace(',', '.'), 0))), markus: '', staatus: 'ootel', tehtud: null, muudetud: new Date().toISOString() });
        have.add(keyOf(nr, nimi)); lisatud++;
      }
      hist(d, me, 'Nimekiri imporditud', `${pi.nimi}: ${lisatud} lõiku, ${vahele} vahele jäetud`); save(d); A('Töö nimekiri imporditud', `${pi.nimi} ${lisatud}`);
      return send(res, 200, { lisatud, vahele, tehnika: uued });
    }
    if (p[0] === 'piirkond') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 80); if (nimi.length < 2) throw err('Piirkonna nimi puudub');
        let pi = b.id ? d.piirkonnad.find(x => x.id === gid(b.id, 'id')) : null; const bbox = cleanBbox(b.bbox !== undefined || !pi ? b.bbox : pi.bbox);
        if (!pi) { pi = { id: newId() }; d.piirkonnad.push(pi); }
        if (b.piir !== undefined) {
          const pts = b.piir;
          if (!Array.isArray(pts) || pts.length < 3 || pts.length > 500 ||
              pts.some(pt => !Array.isArray(pt) || pt.length !== 2 || !pt.every(Number.isFinite))) throw err('Vigane tööala piir');
          const lat = pts.map(pt => pt[0]), lon = pts.map(pt => pt[1]);
          const area = pts.reduce((sum, [x,y], i) => sum + x*lon[(i+1)%pts.length] - y*lat[(i+1)%pts.length], 0);
          if (Math.abs(area) < 1e-10) throw err('Märgi kaardil pindalaga tööala');
          bbox.splice(0,4,...cleanBbox([Math.min(...lat),Math.min(...lon),Math.max(...lat),Math.max(...lon)]));
          pi.piir = pts;
        }
        if (b.kirjeldus !== undefined) pi.kirjeldus = String(b.kirjeldus).replace(/\r/g, '').trim().slice(0, 1500);
        if (typeof b.avalik === 'boolean') pi.avalik = b.avalik;
        Object.assign(pi, { nimi, bbox, zoom: Math.min(19, Math.max(8, Math.round(num(b.zoom, pi.zoom || 14)))) }); hist(d, me, 'Piirkond salvestatud', nimi); save(d); A('Töö piirkond', nimi); return send(res, 200, { piirkond: pi });
      }
      if (method === 'DELETE' && p[1]) {
        const pi = d.piirkonnad.find(x => x.id === gid(p[1], 'id')); if (!pi) return send(res, 404, { error: 'Ei leitud' });
        const koos = new URL(req.url, 'http://x').searchParams.get('koos') === '1', n = d.loigud.filter(l => l.piirkondId === pi.id).length, nm = d.margid.filter(m => m.piirkondId === pi.id).length;
        if ((n || nm) && !koos) throw err(`Piirkonnas on ${n} lõiku ja ${nm} märki`, 409);
        d.loigud = d.loigud.filter(l => l.piirkondId !== pi.id); d.margid = d.margid.filter(m => m.piirkondId !== pi.id); delete d.jrk[pi.id];
        for (const t of d.toolaadid) if (t.plaanid) delete t.plaanid[pi.id];
        d.piirkonnad = d.piirkonnad.filter(x => x !== pi); try { fs.unlinkSync(teedFile(pi.id)); } catch (e) { /* */ } try { fs.unlinkSync(kihidFile(pi.id)); } catch (e) { /* */ } hist(d, me, 'Piirkond kustutatud', pi.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'auto') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 60); if (!nimi) throw err('Auto nimi puudub (nt Džiip, Hako)');
        const data = load();
        const a = b.id ? data.autod.find(x => x.id === gid(b.id, 'id')) : { id: newId() };
        if (!a) throw err('Autot ei leitud', 404);
        const known = new Map(users().map(u => [u.id, u]));
        const kasutajad = (Array.isArray(b.kasutajad) ? b.kasutajad : []).filter(x => known.has(x)).slice(0, 10);
        if (b.gpsJuhtId != null && typeof b.gpsJuhtId !== 'string') throw err('Vigane GPS-juhi valik');
        const gpsJuhtId = b.gpsJuhtId ?? (kasutajad.includes(a.gpsJuhtId) ? a.gpsJuhtId : '');
        if (b.gpsJuhtId && (!kasutajad.includes(gpsJuhtId) || !canShare(known.get(gpsJuhtId)))) throw err('Vali auto juht, kellel on kaardiõigus');
        if (['auto', 'kaubik', 'maastur', 'traktor', 'eri'].includes(b.ikoon)) a.ikoon = b.ikoon;
        if (!b.id) data.autod.push(a);
        Object.assign(a, { nimi, mark: cl(b.mark, 40), number: cl(b.number, 20).toUpperCase(), liik: cl(b.liik, 40), tehnikaId: data.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : '', varv: COL.test(b.varv) ? b.varv.toLowerCase() : (a.varv || PALETTE[(data.autod.length - 1) % PALETTE.length]), kasutajad });
        if (gpsJuhtId && a.gpsJuhtId !== gpsJuhtId) { a.gpsJuhtId = gpsJuhtId; a.gpsSeos = newId(); }
        if (!gpsJuhtId) { delete a.gpsJuhtId; delete a.gpsSeos; }
        hist(data, me, 'Auto salvestatud', `${a.nimi} ${a.number}`); save(data); A('Töö auto', `${a.nimi} ${a.number}`);
        const { gpsSeos, ...auto } = a;
        return send(res, 200, { auto });
      }
      if (method === 'DELETE' && p[1]) {
        const a = d.autod.find(x => x.id === gid(p[1], 'id')); if (!a) return send(res, 404, { error: 'Ei leitud' });
        if (d.loigud.some(l => l.maarangud?.some(m => m.liik === 'auto' && m.id === a.id))) throw err('Eemalda esmalt masina töölõikude määrangud', 409);
        for (const b of d.brigaadid) { b.autoIds = (b.autoIds || [b.autoId]).filter(id => id && id !== a.id); b.autoId = b.autoIds[0] || ''; }
        d.autod = d.autod.filter(x => x !== a); for (const l of d.loigud) if (l.autoId === a.id) { l.autoId = ''; delete l.komplektiJuhid; } hist(d, me, 'Auto kustutatud', a.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'brigaad' && method === 'POST') {
      const body = await readBody(req, 8192), data = load();
      const nimi = cl(body.nimi, 80);
      if (!nimi) throw err('Sisesta brigaadi nimi');
      const autoIds = [...new Set(Array.isArray(body.autoIds) ? body.autoIds : body.autoId ? [body.autoId] : [])];
      if (autoIds.some(id => !data.autod.some(a => a.id === id))) throw err('Autot ei leitud');
      const members = Array.isArray(body.kasutajad) ? [...new Set(body.kasutajad)] : [];
      if (members.length > 30) throw err('Brigaadis saab olla kuni 30 töötajat');
      members.forEach(checkWorker);
      const old = body.id && data.brigaadid.find(b => b.id === body.id);
      if (body.id && !old) throw err('Brigaadi ei leitud', 404);
      const row = old || { id: newId() };
      Object.assign(row, { nimi, autoIds, autoId: autoIds[0] || '', kasutajad: members });
      if (!old && body.plaan) {
        const { area, tool } = body.plaan;
        const t = data.toolaadid.find(t=>t.id===tool);
        if (!t || !data.piirkonnad.some(p=>p.id===area)) throw err('Tööplaani ei leitud');
        t.plaanid ||= {};
        const plan = t.plaanid[area] ||= {};
        (plan.brigaadid ||= []).push(row.id);
      }
      if (!old) data.brigaadid.push(row);
      hist(data, me, 'Brigaad salvestatud', nimi);
      save(data);
      return send(res, 200, { brigaad: row });
    }
    if (p[0] === 'brigaad' && p[1] && method === 'DELETE') {
      const id = gid(p[1], 'id');
      const row = d.brigaadid.find(b => b.id === id);
      if (!row) throw err('Brigaadi ei leitud', 404);
      if (d.loigud.some(l => l.maarangud?.some(a => a.liik === 'brigaad' && a.id === id))) throw err('Eemalda esmalt brigaadi töölõikude määrangud', 409);
      d.brigaadid = d.brigaadid.filter(b => b !== row);
      hist(d, me, 'Brigaad kustutatud', row.nimi);
      save(d);
      return send(res, 200, { ok: true });
    }
    if (p[0] === 'loigu-maarangud' && p[1] && method === 'POST') {
      const body = await readBody(req, 8192), data = load();
      const row = data.loigud.find(l => l.id === gid(p[1], 'id'));
      if (!row) throw err('Töölõiku ei leitud', 404);
      if (typeof body.tehtud === 'boolean') {
        const item = row.maarangud?.find(m => assignmentKey(m.liik, m.id) === body.maarang);
        if (!item) throw err('Töömäärangut ei leitud', 404);
        if (body.tehtud) item.tehtud ||= { t: new Date().toISOString(), kes: me.nimi };
        else delete item.tehtud;
        aggregate(row);
      } else replaceAssignments(row, body.maarangud, data, users().filter(worker));
      row.muudetud = new Date().toISOString();
      hist(data, me, 'Töölõigu määrangud', row.nimi);
      save(data);
      return send(res, 200, { loik: row });
    }
    if (p[0] === 'margi' && method === 'POST') {
      const b = await readBody(req, 2097152), data = load();
      const area = data.piirkonnad.find(a => a.id === b.piirkondId);
      const tool = data.toolaadid.find(t => t.id === b.toolaadId);
      const drivers = users().filter(worker);
      if (!area || !tool || !Array.isArray(b.read) || (!b.ala && b.read.length !== 1)) throw err('Kontrolli piirkonda, tööliiki ja valikut');
      const lines = cleanGeom(b.read.map(r => r?.g));
      const {tehnikaId='', autoId='', juhtId='', brigaadId=''} = b;
      if (![tehnikaId,autoId,juhtId,brigaadId].every(v=>typeof v==='string') ||
          (brigaadId && (tehnikaId || autoId || juhtId)) || !(tehnikaId || autoId || juhtId || brigaadId) ||
          (tehnikaId && !data.tehnika.some(t=>t.id===tehnikaId)) ||
          (autoId && !data.autod.some(a=>a.id===autoId && (!tehnikaId || a.tehnikaId===tehnikaId || tool.plaanid?.[area.id]?.komplektid?.[tehnikaId]?.autod?.[a.id]))) ||
          (juhtId && !drivers.some(u=>u.id===juhtId)) ||
          (brigaadId && !data.brigaadid.some(t=>t.id===brigaadId))) throw err('Kontrolli töö tegijat');
      const key = g => {
        const a = JSON.stringify(g), z = JSON.stringify([...g].reverse());
        return a < z ? a : z;
      };
      const existing = new Map();
      for (const l of data.loigud) {
        if (l.piirkondId !== area.id || l.toolaadId !== tool.id) continue;
        if (!b.ala && l.kiht && b.read[0].kiht && l.kiht!==b.read[0].kiht) continue;
        if (brigaadId ? !l.maarangud?.some(m=>(m.brigaadId || (m.liik==='brigaad' && m.id))===brigaadId)
          : (l.autoId||'')!==autoId || (l.tehnikaId||'')!==tehnikaId || (l.juhtId||'')!==juhtId) continue;
        for (const g of l.geom) existing.set(key(g), l);
      }
      let added = 0, removed = 0;
      const now = new Date().toISOString();
      lines.forEach((g,i) => {
        const k = key(g);
        // Enne 0.58.9 salvestati teekihi punktid viie komakohaga.
        const legacy = key(g.map(p=>p.map(v=>Math.round(v*1e5)/1e5)));
        const old = existing.get(k) || existing.get(legacy);
        if (old) {
          if (b.ala) return;
          if (activeSection(old.id)) throw err('Töötaja on sellel lõigul tööd alustanud.',409);
          if (old.staatus !== 'ootel' || old.tehtud || old.maarangud?.some(m=>m.tehtud || !brigaadId ||
            (m.brigaadId || (m.liik==='brigaad' && m.id))!==brigaadId))
            throw err('Lõigul on tehtud töö või teisi määranguid. Kontrolli lõiku vaaterežiimis.',409);
          old.geom = old.geom.filter(line=>key(line)!==(existing.has(k)?k:legacy));
          old.pikkus = lengthM(old.geom);
          old.muudetud = now;
          if (!old.geom.length && old.pintsel && !old.markus) data.loigud = data.loigud.filter(l=>l!==old);
          removed++;
          return;
        }
        const jrk = data.jrk[area.id] = (data.jrk[area.id] || 0)+1;
        const row = {id:newId(), jrk, piirkondId:area.id, toolaadId:tool.id, tehnikaId, autoId, juhtId,
          nimi:cl(b.read[i].n,100) || 'Nimetu teelõik '+jrk, geom:[g], pikkus:lengthM([g]), laius:0,
          staatus:'ootel', tehtud:null, muudetud:now, markus:'', pintsel:true};
        setKit(row,tool);
        if (typeof b.read[i].kiht==='string' && Object.hasOwn(hooldusklassid,b.read[i].kiht)) row.kiht=b.read[i].kiht;
        if (brigaadId) replaceAssignments(row,[{liik:'brigaad',id:brigaadId}],data,drivers);
        data.loigud.push(row);
        existing.set(k,row);
        added++;
      });
      if (added || removed) {
        hist(data,me,'Kaardi märgistus',`${area.nimi} · ${tool.nimi} · lisatud ${added}, eemaldatud ${removed}`);
        save(data);
      }
      return send(res,200,{added,removed});
    }
    if (p[0] === 'tooplaan' && p[1] && method === 'POST') {
      const body = await readBody(req, 4096), data = load();
      const tool = data.toolaadid.find(t => t.id === gid(p[1], 'id'));
      const area = data.piirkonnad.find(a => a.id === body.piirkondId);
      if (!tool || !area) throw err('Tööliiki või piirkonda ei leitud', 404);
      const lists = new Map([
        ['tehnika', data.tehnika], ['autod', data.autod], ['brigaadid', data.brigaadid], ['tootajad', users().filter(worker)]
      ]);
      if (body.koosta) {
        if (body.remove!==undefined && typeof body.remove!=='boolean') throw err('Vigane seose muudatus');
        const plan = (tool.plaanid ||= {})[area.id] ||= {};
        const include = (kind,id) => { plan[kind] = [...new Set([...(plan[kind] || []),id])]; };
        const car = data.autod.find(a=>a.id===body.car);
        const type = data.tehnika.find(t=>t.id===body.type);
        const person = lists.get('tootajad').find(u=>u.id===body.person);
        const kits = plan.komplektid ||= {};
        if (!type) throw err('Vali kõigepealt tehnika');
        const kit = kits[type.id];
        if (body.koosta==='type') {
          if (body.remove) delete kits[type.id];
          else {
            kits[type.id] ||= {kihid:[],autod:{}};
            include('tehnika',type.id);
          }
        } else if (!kit) throw err('Lisa esmalt tehnika komplekti');
        else if (body.koosta==='layer' && typeof body.layer==='string' && Object.hasOwn(hooldusklassid,body.layer)) {
          const layers = new Set(kit.kihid);
          if (body.remove) layers.delete(body.layer); else layers.add(body.layer);
          kit.kihid = [...layers];
        } else if (body.koosta==='car' && car) {
          if (body.remove) delete kit.autod[car.id];
          else {
            if (Object.values(kits).some(k=>k!==kit && k.autod[car.id])) throw err('Auto on juba teise tehnika all');
            kit.autod[car.id] ||= [];
            // Auto kuulub komplekti ainult siin, üldine autode valik jääb eraldi.
          }
        } else if (body.koosta==='person' && car && person && kit.autod[car.id]) {
          const ids = new Set(kit.autod[car.id]);
          if (body.remove) ids.delete(person.id);
          else ids.add(person.id);
          if (ids.size>10) throw err('Autol saab olla kuni 10 töötajat');
          kit.autod[car.id] = [...ids];
        } else throw err('Kontrolli komplekti valikuid');
        hist(data,me,body.remove?'Seos eemaldatud':'Tehnika komplekteeritud',
          [area.nimi,tool.nimi,type?.nimi,car?.nimi,person?.nimi,hooldusklassid[body.layer]].filter(Boolean).join(' · '));
        save(data);
        return send(res,200,{ok:true});
      }
      const list = lists.get(body.liik);
      if (!list || typeof body.seotud !== 'boolean') throw err('Vigane määrang');
      const id = body.id, entry = list.find(x => x.id === id);
      if (body.seotud && !entry) throw err('Valitud tehnikat, autot või töötajat ei leitud', 404);
      if (typeof id !== 'string' || !/^[a-f0-9]{10,12}$/.test(id)) throw err('Vigane määrang');
      const plans = tool.plaanid ||= {};
      const plan = plans[area.id] ||= {};
      const entries = new Set(plan[body.liik] || []);
      if (entries.has(id) === body.seotud) return send(res, 200, { ok: true });
      if (body.seotud) entries.add(id); else entries.delete(id);
      plan[body.liik] = [...entries];
      hist(data, me, body.seotud ? 'Tööplaani lisatud' : 'Tööplaanist eemaldatud', [area.nimi, tool.nimi, entry?.nimi || id].join(' · '));
      save(data);
      return send(res, 200, { ok: true });
    }
    if (p[0] === 'toolaad') {
      if (method === 'POST') {
        const b = await readBody(req, 65536), data = load();
        if (b.ainultReeglid) {
          if (me.roll !== 'admin') throw err('Administraatori õigus puudub',403);
          const current = data.toolaadid.find(t=>t.id===b.id);
          if (!current) throw err('Tööliiki ei leitud',404);
          b.nimi = current.nimi; b.hooaeg = current.hooaeg; delete b.hooldusklass;
        }
        const nimi = cl(b.nimi, 60); if (!nimi) throw err('Tööliigi nimi puudub');
        if (b.hooldusklass !== undefined && (typeof b.hooldusklass !== 'string' || (b.hooldusklass && !Object.hasOwn(hooldusklassid, b.hooldusklass)))) throw err('Tundmatu hooldusrühm');
        let t = b.id ? data.toolaadid.find(x => x.id === gid(b.id, 'id')) : null;
        if (b.id && !t) throw err('Tööliiki ei leitud', 404);
        if (!t) { t = { id: newId() }; data.toolaadid.push(t); }
        const rules = { gpsAlgus: ['kasitsi', 'auto'], toosoit: ['jah', 'ei'], toopaus: ['selgita', 'auto'] };
        for (const [field, values] of Object.entries(rules)) {
          if (b[field] === undefined) continue;
          if (!values.includes(b[field])) throw err('Vigane tööaja reegel');
          t[field] = b[field];
        }
        if (b.gpsLopp !== undefined && !['', 'kinnita', 'osaline', 'auto'].includes(b.gpsLopp)) throw err('Vigane GPS-i töökorraldus');
        if (b.gpsLopp !== undefined) t.gpsLopp = b.gpsLopp;
        if (b.hooldusklass !== undefined) t.hooldusklass = b.hooldusklass || '';
        Object.assign(t, { nimi, hooaeg: Object.hasOwn(HOOAJAD, b.hooaeg) ? b.hooaeg : 'talv' }); hist(data, me, 'Tööliik salvestatud', nimi); save(data); return send(res, 200, { toolaad: t });
      }
      if (method === 'DELETE' && p[1]) {
        const t = d.toolaadid.find(x => x.id === gid(p[1], 'id')); if (!t) return send(res, 404, { error: 'Ei leitud' });
        if (d.loigud.some(l => l.toolaadId === t.id)) throw err('Tööliigil on lõike – kustuta need enne.');
        d.toolaadid = d.toolaadid.filter(x => x !== t); hist(d, me, 'Tööliik kustutatud', t.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'logi' && method === 'POST') {
      const b = await readBody(req, 2000), now = Date.now(); logN = logN.filter(x => now - x < 60000); if (logN.length < 120) { logN.push(now); console.log(new Date().toISOString(), '[kaart]', me.email || '', b.ok ? 'OK' : 'VIGA', cl(b.t, 400)); }
      return send(res, 200, { ok: true });
    }
    if (p[0] === 'tehnika') {
      if (method === 'POST') {
        const b = await readBody(req, 65536); const nimi = cl(b.nimi, 60); if (!nimi) throw err('Tehnika nimi puudub');
        let t = b.id ? d.tehnika.find(x => x.id === gid(b.id, 'id')) : null; if (d.tehnika.some(x => x !== t && x.nimi.trim().toLowerCase() === nimi.trim().toLowerCase())) throw err('Selline tehnika on juba olemas', 409);
        if (!t) { t = { id: newId() }; d.tehnika.push(t); }
        const known = new Set(users().map(u => u.id));
        if (b.tootajad !== undefined) t.tootajad = (Array.isArray(b.tootajad) ? b.tootajad : []).filter(x => known.has(x)).slice(0, 30);
        t.tootajad = t.tootajad || [];
        Object.assign(t, { nimi, kirjeldus: b.kirjeldus === undefined ? (t.kirjeldus || '') : cl(b.kirjeldus, 200), varv: COL.test(b.varv) ? b.varv.toLowerCase() : (t.varv || PALETTE[d.tehnika.length % PALETTE.length]) }); if (Array.isArray(b.autod)) for (const a of d.autod) { if (b.autod.includes(a.id)) a.tehnikaId = t.id; else if (a.tehnikaId === t.id) a.tehnikaId = ''; }
        hist(d, me, 'Tehnika salvestatud', nimi); save(d); return send(res, 200, { tehnika: t });
      }
      if (method === 'DELETE' && p[1]) {
        const t = d.tehnika.find(x => x.id === gid(p[1], 'id')); if (!t) return send(res, 404, { error: 'Ei leitud' });
        d.tehnika = d.tehnika.filter(x => x !== t); for (const l of d.loigud) if (l.tehnikaId === t.id) l.tehnikaId = ''; for (const a of d.autod) if (a.tehnikaId === t.id) a.tehnikaId = ''; hist(d, me, 'Tehnika kustutatud', t.nimi); save(d); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'loik') {
      if (method === 'POST') {
        const b = await readBody(req, 8e6); const pi = d.piirkonnad.find(x => x.id === b.piirkondId); let to = d.toolaadid.find(x => x.id === b.toolaadId);
        if (!pi) throw err('Vali piirkond');
        // Tööliik pole kohustuslik valik: kui seda ei antud, kasutatakse esimest olemasolevat; kui tööliike pole üldse, tehakse üks üldine
        // (tänavate värvimine ja import peavad töötama ka siis, kui kasutaja pole veel ühtegi tööliiki lisanud)
        if (!to && !b.toolaadId) {
          to = d.toolaadid[0];
          if (!to) { to = { id: newId(), nimi: 'Üldine', hooaeg: 'aastaring' }; d.toolaadid.push(to); hist(d, me, 'Tööliik salvestatud', to.nimi + ' (automaatselt)'); }
        }
        if (!to) throw err('Tööliiki ei leitud');
        const a = b.autoId ? d.autod.find(x => x.id === b.autoId) : null; if (b.autoId && !a) throw err('Autot ei leitud');
        let l = b.id ? d.loigud.find(x => x.id === gid(b.id, 'id')) : null; const isNew = !l;
        if (b.juhtId !== undefined && b.juhtId !== l?.juhtId) checkWorker(b.juhtId);
        if (!l) { l = { id: newId(), jrk: (d.jrk[pi.id] = (d.jrk[pi.id] || 0) + 1), staatus: 'ootel', tehtud: null }; d.loigud.push(l); }
        const nimi = cl(b.nimi, 120); if (!nimi) throw err('Lõigu nimi puudub');
        const geom = b.geom !== undefined || isNew ? cleanGeom(b.geom) : l.geom;
        const changedKit = isNew || l.autoId!==(a?.id||'') || l.tehnikaId!==b.tehnikaId || l.piirkondId!==pi.id || l.toolaadId!==to.id;
        Object.assign(l, { piirkondId: pi.id, toolaadId: to.id, autoId: a ? a.id : '', tehnikaId: d.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : '', nimi, geom, pikkus: lengthM(geom), laius: Math.max(0, Math.min(100, num(b.laius, l.laius || 0))), markus: cl(b.markus, 300), muudetud: new Date().toISOString() });
        if (changedKit) setKit(l,to);
        if (typeof b.kiht==='string' && Object.hasOwn(hooldusklassid,b.kiht)) l.kiht=b.kiht;
        if (b.juhtId !== undefined) l.juhtId = b.juhtId;
        if (b.brigaadId) {
          const team = d.brigaadid.find(t => t.id === b.brigaadId);
          if (!team) throw err('Brigaadi ei leitud');
          const items = [...(l.maarangud || [])];
          if (l.juhtId) items.push({ liik: 'tootaja', id: l.juhtId });
          else if (l.autoId) items.push({ liik: 'auto', id: l.autoId });
          items.push({ liik: 'brigaad', id: team.id });
          replaceAssignments(l, items, d, users().filter(worker));
        }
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
      if (b.juhtId !== undefined) checkWorker(b.juhtId);
      if (b.kustuta === true) { const n = d.loigud.filter(l => ids.includes(l.id)).length; d.loigud = d.loigud.filter(l => !ids.includes(l.id)); hist(d, me, 'Mitme lõigu kustutamine', `${n} lõiku`); save(d); return send(res, 200, { muudetud: n }); }
      const to = b.toolaadId ? d.toolaadid.find(x => x.id === b.toolaadId) : null; if (b.toolaadId && !to) throw err('Tööliiki ei leitud');
      let n = 0; for (const l of d.loigud) if (ids.includes(l.id)) {
        if (b.autoId !== undefined) l.autoId = a ? a.id : '';

        if (typeof b.kiht==='string' && Object.hasOwn(hooldusklassid,b.kiht)) l.kiht=b.kiht;
        if (b.juhtId !== undefined) l.juhtId = b.juhtId;
        if (b.tehnikaId !== undefined) l.tehnikaId = d.tehnika.some(t => t.id === b.tehnikaId) ? b.tehnikaId : '';
        if (to) l.toolaadId = to.id;
        if (to || b.autoId!==undefined || b.tehnikaId!==undefined) setKit(l,to || d.toolaadid.find(t=>t.id===l.toolaadId));
        if (b.tehtud !== undefined && !l.maarangud?.length) { const on = !!b.tehtud; if ((l.staatus === 'tehtud') !== on) { l.staatus = on ? 'tehtud' : 'ootel'; l.tehtud = on ? { t: new Date().toISOString(), kes: me.nimi || me.email } : null; } }
        l.muudetud = new Date().toISOString(); n++;
      }
      hist(d, me, 'Mitme lõigu muutmine', `${n} lõiku${b.tehtud !== undefined ? (b.tehtud ? ' → tehtud' : ' → ootel') : ''}${a ? ' → ' + a.nimi + ' ' + a.number : ''}${to ? ' → ' + to.nimi : ''}`); save(d); return send(res, 200, { muudetud: n });
    }
    return send(res, 404, { error: 'Tundmatu päring' });
  }

  // Avalik (sisselogimiseta) kaart: ainult tänavad, värvid ja staatus – ilma autode, töötajate ja märkusteta
  function avalik() {
    const d = load();
    const areas = d.piirkonnad.filter(p => p.avalik === true);
    const ids = new Set(areas.map(p => p.id));
    return {
      piirkonnad: areas.map(p => ({ id: p.id, nimi: p.nimi, bbox: p.bbox })),
      tehnika: d.tehnika.map(t => ({ id: t.id, nimi: t.nimi, varv: t.varv })),
      taust: taust(d),
      loigud: d.loigud.filter(l => ids.has(l.piirkondId) && l.geom?.length).map(l => {
        const a = d.autod.find(x => x.id === l.autoId);
        return { id: l.id, nr: l.nr, nimi: l.nimi, piirkondId: l.piirkondId, tehnikaId: l.tehnikaId || (a && a.tehnikaId) || '', geom: l.geom, laius: l.laius, pikkus: l.pikkus, staatus: l.staatus };
      })
    };
  }
  // Teised moodulid (nt GPS) muudavad andmeid siin: fn(d, hist) tagastab true, kui midagi muutus (siis salvestatakse)
  const update = fn => { const d = load(); const ch = fn(d, (me, tegevus, info) => hist(d, me, tegevus, info)); if (ch) save(d); return !!ch; };
  return { route, avalik, load, update, assignedTo, canDrive, pdf: (pid, toid) => pdf(load(), pid, toid), HOOAJAD };
}

module.exports = { makeToo };
