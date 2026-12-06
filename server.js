'use strict';
// RPE Pakkumised – väike veebiserver ilma väliste sõltuvusteta.
// Andmed hoitakse JSON-failidena kaustas DATA_DIR.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '8095', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const OFFERS_DIR = path.join(DATA_DIR, 'pakkumised');
const TRASH_DIR = path.join(DATA_DIR, 'kustutatud');
const SETTINGS_FILE = path.join(DATA_DIR, 'seaded.json');
const PRICES_FILE = path.join(DATA_DIR, 'hinnakiri.json');
const SEED = require('./seed.js');
const { analyse, analyseDoc } = require('./lib/parse');
const { parseKululoend, fillKululoend, docxText } = require('./lib/office');
const FILES_DIR = path.join(DATA_DIR, 'failid');

for (const d of [DATA_DIR, OFFERS_DIR, TRASH_DIR, FILES_DIR]) fs.mkdirSync(d, { recursive: true });

// ---------- failid ----------
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
const validId = id => /^[a-z0-9]{6,32}$/.test(id);
const offerFile = id => path.join(OFFERS_DIR, id + '.json');

// Esimesel käivitusel: hinnakiri, seaded ja näidispakkumised
if (!fs.existsSync(PRICES_FILE)) writeJSON(PRICES_FILE, SEED.prices);
if (!fs.existsSync(SETTINGS_FILE)) writeJSON(SETTINGS_FILE, SEED.settings);

function listOffers() {
  return fs.readdirSync(OFFERS_DIR).filter(f => f.endsWith('.json'))
    .map(f => readJSON(path.join(OFFERS_DIR, f), null)).filter(Boolean);
}
function nextNr(offset) {
  const y = new Date().getFullYear();
  const re = new RegExp('^RPE-' + y + '-(\\d+)$');
  let max = 0;
  for (const o of (offset === undefined ? listOffers() : [])) {
    const m = re.exec(o.nr || ''); if (m) max = Math.max(max, +m[1]);
  }
  return 'RPE-' + y + '-' + String(max + 1 + (offset || 0)).padStart(3, '0');
}

// ---------- parool ----------
const sessions = new Map(); // token -> aegumise aeg
const SESSION_MS = 30 * 24 * 3600 * 1000;
function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pw), salt, 32).toString('hex') };
}
function checkPw(pw, s) {
  if (!s.pw) return true;
  const h = crypto.scryptSync(String(pw || ''), s.pw.salt, 32);
  return crypto.timingSafeEqual(h, Buffer.from(s.pw.hash, 'hex'));
}
function authed(req) {
  const s = readJSON(SETTINGS_FILE, {});
  if (!s.pw) return true;
  const m = /(?:^|;\s*)rpe_sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
  const exp = m && sessions.get(m[1]);
  return !!exp && exp > Date.now();
}
function publicSettings() {
  const s = readJSON(SETTINGS_FILE, {});
  const out = Object.assign({}, s); delete out.pw;
  out.hasPassword = !!s.pw;
  return out;
}

// ---------- http ----------
function send(res, code, body, type) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 40e6) { reject(new Error('liiga suur')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Keelatud', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Ei leitud', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

async function api(req, res, parts) {
  const method = req.method;
  // /api/login on alati avatud
  if (parts[0] === 'login' && method === 'POST') {
    const b = await readBody(req);
    if (!checkPw(b.password, readJSON(SETTINGS_FILE, {}))) return send(res, 401, { error: 'Vale parool' });
    const tok = crypto.randomBytes(24).toString('hex');
    sessions.set(tok, Date.now() + SESSION_MS);
    res.setHeader('Set-Cookie', `rpe_sid=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`);
    return send(res, 200, { ok: true });
  }
  if (parts[0] === 'logout') {
    const m = /(?:^|;\s*)rpe_sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
    if (m) sessions.delete(m[1]);
    res.setHeader('Set-Cookie', 'rpe_sid=; Path=/; Max-Age=0');
    return send(res, 200, { ok: true });
  }
  if (!authed(req)) return send(res, 401, { error: 'Logi sisse' });

  if (parts[0] === 'seaded') {
    if (method === 'GET') return send(res, 200, publicSettings());
    if (method === 'PUT') {
      const b = await readBody(req); const s = readJSON(SETTINGS_FILE, {});
      for (const k of ['firma', 'allkiri', 'km', 'kehtivus', 'tingimused', 'baas', 'ei_sisalda', 'domeen']) if (k in b) s[k] = b[k];
      if (b.newPassword !== undefined) {
        if (s.pw && !checkPw(b.oldPassword, s)) return send(res, 403, { error: 'Praegune parool on vale' });
        if (b.newPassword) s.pw = hashPw(b.newPassword); else delete s.pw;
        sessions.clear();
      }
      writeJSON(SETTINGS_FILE, s);
      return send(res, 200, publicSettings());
    }
  }
  if (parts[0] === 'parsi' && method === 'POST') {
    const b = await readBody(req);
    const st = readJSON(SETTINGS_FILE, {});
    const groups = analyse(String(b.text || ''), { ownDomain: st.domeen || 'rpe.ee' });
    const files = [];
    for (const f of (b.files || []).slice(0, 20)) {
      const name = String(f.name || 'fail'); const buf = Buffer.from(String(f.data || ''), 'base64');
      const ext = path.extname(name).toLowerCase();
      const r = { name, kind: 'muu' };
      try {
        if (ext === '.xlsx' || ext === '.xlsm') {
          const k = parseKululoend(buf);
          if (k) { const fileId = crypto.randomBytes(8).toString('hex'); fs.writeFileSync(path.join(FILES_DIR, fileId + '.xlsx'), buf); Object.assign(r, { kind: 'kululoend', fileId, kl: k }); }
          else r.note = 'Exceli failist ei leitud kollaseid kululoendi ridu.';
        } else if (ext === '.docx') { Object.assign(r, { kind: 'doc', doc: analyseDoc(docxText(buf)) }); }
        else if (ext === '.txt' || ext === '.eml' || ext === '.md') { Object.assign(r, { kind: 'doc', doc: analyseDoc(buf.toString('utf8')) }); }
        else r.note = ext === '.pdf' ? 'PDF-i ei loe – kopeeri vajalik lõik (nt liikluskorralduse peatükk) tekstikasti.' : ext === '.dwg' ? 'Joonist (DWG) ei loe – vaata AutoCADis.' : 'Seda failitüüpi ei loe.';
      } catch (e) { r.note = 'Faili lugemine ebaõnnestus: ' + e.message; }
      // pakkumine, kuhu fail tõenäoliselt kuulub
      const hay = (name + ' ' + (r.kl ? r.kl.title : '') + ' ' + (r.doc ? r.doc.text.slice(0, 3000) : '')).toLowerCase();
      r.guess = 0;
      groups.forEach((g, i) => {
        const keys = [g.rh, ...((g.nm || '').match(/[A-ZÕÄÖÜ][a-zõäöüšž]{3,}(?=\s*\(\d+\))/g) || []), ...((g.nm || '').match(/[A-ZÕÄÖÜ][a-zõäöüšž]{3,}(?=\s+sil)/g) || [])].filter(Boolean);
        if (keys.some(k => hay.includes(String(k).toLowerCase()))) r.guess = i;
      });
      files.push(r);
    }
    if (b.extra) files.push({ name: 'Kleebitud tekst', kind: 'doc', doc: analyseDoc(String(b.extra)), guess: 0 });
    return send(res, 200, { groups, files });
  }
  if (parts[0] === 'hinnakiri') {
    if (method === 'GET') return send(res, 200, readJSON(PRICES_FILE, []));
    if (method === 'PUT') {
      const b = await readBody(req);
      if (!Array.isArray(b)) return send(res, 400, { error: 'Vigane hinnakiri' });
      writeJSON(PRICES_FILE, b); return send(res, 200, b);
    }
  }
  if (parts[0] === 'pakkumised') {
    const id = parts[1];
    if (!id) {
      if (method === 'GET') {
        const list = listOffers().map(o => ({ id: o.id, nr: o.nr, nm: o.nm, rh: o.rh, kl: o.kl, dl: o.dl, staatus: o.staatus, summa: o.summa || 0, updated: o.updated }));
        list.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
        return send(res, 200, list);
      }
      if (method === 'POST') {
        const b = await readBody(req);
        const nid = crypto.randomBytes(6).toString('hex');
        const now = new Date().toISOString();
        const o = Object.assign({}, b, { id: nid, nr: nextNr(), created: now, updated: now, staatus: b.staatus || 'mustand' });
        writeJSON(offerFile(nid), o); return send(res, 201, o);
      }
    } else {
      if (!validId(id)) return send(res, 400, { error: 'Vigane id' });
      const f = offerFile(id);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'Pakkumist ei leitud' });
      if (method === 'GET' && parts[2] === 'kululoend') {
        const o = readJSON(f, {});
        if (!o.xlsx || !/^[a-f0-9]{16}$/.test(o.xlsx.fileId)) return send(res, 404, { error: 'Sellel pakkumisel pole kliendi kululoendit' });
        const buf = fs.readFileSync(path.join(FILES_DIR, o.xlsx.fileId + '.xlsx'));
        const items = (o.kl_rows || []).filter(r => r.xr).map(r => r.on ? { xr: r.xr, p: +r.pp || 0, q: +r.q || 0 } : { xr: r.xr, text: 'ei paku' });
        const out = fillKululoend(buf, o.xlsx.info, items);
        res.setHeader('Content-Disposition', `attachment; filename="${(o.nr || 'pakkumine')}_kululoend.xlsx"`);
        return send(res, 200, out, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      }
      if (method === 'GET') return send(res, 200, readJSON(f, {}));
      if (method === 'PUT') {
        const b = await readBody(req); const old = readJSON(f, {});
        const o = Object.assign({}, b, { id, created: old.created, nr: b.nr || old.nr, updated: new Date().toISOString() });
        writeJSON(f, o); return send(res, 200, o);
      }
      if (method === 'DELETE') { fs.renameSync(f, path.join(TRASH_DIR, id + '-' + Date.now() + '.json')); return send(res, 200, { ok: true }); }
    }
  }
  if (parts[0] === 'varukoopia' && method === 'GET') {
    res.setHeader('Content-Disposition', `attachment; filename="rpe-pakkumised-${new Date().toISOString().slice(0, 10)}.json"`);
    const s = readJSON(SETTINGS_FILE, {}); delete s.pw;
    return send(res, 200, { versioon: 1, seaded: s, hinnakiri: readJSON(PRICES_FILE, []), pakkumised: listOffers() });
  }
  return send(res, 404, { error: 'Tundmatu päring' });
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) return await api(req, res, u.pathname.slice(5).split('/').filter(Boolean));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Keelatud', 'text/plain');
    return serveStatic(req, res, u.pathname);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Serveri viga: ' + e.message });
  }
});
server.listen(PORT, () => console.log(`RPE Pakkumised töötab: http://0.0.0.0:${PORT}  (andmed: ${DATA_DIR})`));
