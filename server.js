'use strict';
// RPE Pakkumised – väike veebiserver ilma väliste sõltuvusteta.
// Andmed hoitakse JSON-failidena kaustas DATA_DIR.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '8573', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const OFFERS_DIR = path.join(DATA_DIR, 'pakkumised');
const TRASH_DIR = path.join(DATA_DIR, 'kustutatud');
const SETTINGS_FILE = path.join(DATA_DIR, 'seaded.json');
const PRICES_FILE = path.join(DATA_DIR, 'hinnakiri.json');
const SEED = require('./seed.js');
const { analyse, analyseDoc } = require('./lib/parse');
const { parseKululoend, fillKululoend, docxText } = require('./lib/office');
const { pdfText } = require('./lib/pdf');
const signs = require('./lib/signs');
const { buildQuote } = require('./lib/quote');
const MALL_DIR = path.join(DATA_DIR, 'mallid');
const MARGI_HINNAD = path.join(DATA_DIR, 'margihinnad.json');
const quoteTemplate = () => { const own = path.join(MALL_DIR, 'hinnapakkumine.xlsx'); return fs.readFileSync(fs.existsSync(own) ? own : path.join(__dirname, 'templates', 'hinnapakkumine.xlsx')); };
const { questions } = require('./lib/questions');
const { aiAnalyse, mergeAi } = require('./lib/ai');
const { makeLog } = require('./lib/log');
const FILES_DIR = path.join(DATA_DIR, 'failid');

for (const d of [DATA_DIR, OFFERS_DIR, TRASH_DIR, FILES_DIR]) fs.mkdirSync(d, { recursive: true });
const log = makeLog(DATA_DIR);
// Vanad üles laaditud kululoendid, mida ükski pakkumine ei kasuta, kustutatakse (üle 7 päeva)
setTimeout(() => { try {
  const used = new Set(fs.readdirSync(OFFERS_DIR).concat(fs.readdirSync(TRASH_DIR).map(f => '../kustutatud/' + f)).map(f => { const o = readJSON(path.join(OFFERS_DIR, f), null); return o && o.xlsx && o.xlsx.fileId; }).filter(Boolean));
  for (const f of fs.readdirSync(FILES_DIR)) { const id = f.replace(/\.xlsx$/, ''); const st = fs.statSync(path.join(FILES_DIR, f)); if (!used.has(id) && Date.now() - st.mtimeMs > 7 * 864e5) fs.unlinkSync(path.join(FILES_DIR, f)); }
} catch (e) { console.error('Failide koristus:', e.message); } }, 5000);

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
  const trash = fs.readdirSync(TRASH_DIR).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(TRASH_DIR, f), null)).filter(Boolean);
  for (const o of (offset === undefined ? listOffers().concat(trash) : [])) {
    const m = re.exec(o.nr || ''); if (m) max = Math.max(max, +m[1]);
  }
  return 'RPE-' + y + '-' + String(max + 1 + (offset || 0)).padStart(3, '0');
}

// ---------- parool ----------
const sessions = new Map(); // token -> aegumise aeg
const failed = new Map(); // ip -> valed sisselogimised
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
  const out = Object.assign({}, s); delete out.pw; delete out.ai_key;
  out.hasPassword = !!s.pw; out.hasAiKey = !!s.ai_key;
  return out;
}

// ---------- http ----------
function send(res, code, body, type) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}
const MAX_BODY = 110e6; // base64 JSON; ~80 MB faile
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { const e = new Error(`Fail on liiga suur (max ${Math.round(MAX_BODY / 1.37 / 1e6)} MB)`); e.code = 413; reject(e); req.pause(); } else chunks.push(c); });
    req.on('end', () => { try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; resolve(v && typeof v === 'object' ? v : {}); } catch (e) { const er = new Error('Vigane päring (JSON)'); er.code = 400; reject(er); } });
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
function serveStatic(req, res, urlPath) {
  let p; try { p = decodeURIComponent(urlPath); } catch (e) { return send(res, 400, 'Vigane aadress', 'text/plain'); }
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
  if (method !== 'GET' && method !== 'HEAD' && !/^application\/json/i.test(req.headers['content-type'] || '') && !(parts[0] === 'logout')) return send(res, 415, { error: 'Oodati JSON-päringut' });
  // /api/login on alati avatud
  if (parts[0] === 'login' && method === 'POST') {
    const b = await readBody(req);
    const ip = req.socket.remoteAddress || '';
    const f = failed.get(ip) || { n: 0, t: 0 };
    if (f.n >= 5 && Date.now() - f.t < 60000) return send(res, 429, { error: 'Liiga palju valesid katseid – oota minut.' });
    if (!checkPw(b.password, readJSON(SETTINGS_FILE, {}))) { failed.set(ip, { n: f.n + 1, t: Date.now() }); await new Promise(r => setTimeout(r, 700)); return send(res, 401, { error: 'Vale parool' }); }
    failed.delete(ip);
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
      for (const k of ['firma', 'allkiri', 'km', 'kehtivus', 'tingimused', 'baas', 'ei_sisalda', 'domeen', 'ai_on', 'ai_model']) if (k in b) s[k] = b[k];
      if (s.tingimused && !/^https?:\/\//i.test(String(s.tingimused))) return send(res, 400, { error: 'Tingimuste link peab algama http:// või https://' });
      if (typeof b.ai_key === 'string' && b.ai_key.trim()) s.ai_key = b.ai_key.trim();
      if (b.ai_key_remove) delete s.ai_key;
      if (b.newPassword !== undefined) {
        if (s.pw && !checkPw(b.oldPassword, s)) return send(res, 403, { error: 'Praegune parool on vale' });
        if (b.newPassword) s.pw = hashPw(b.newPassword); else delete s.pw;
        sessions.clear();
      }
      writeJSON(SETTINGS_FILE, s);
      return send(res, 200, publicSettings());
    }
  }
  // Märkide hinnapakkumine RPE Exceli põhjal
  if (parts[0] === 'margid' && parts[1] === 'hinnad' && method === 'GET') {
    const st = readJSON(SETTINGS_FILE, {});
    const y = new Date().getFullYear(); const last = String(st.margi_nr || '');
    const next = /^\d+$/.test(last) ? String(+last + 1) : `${y}01`;
    return send(res, 200, { hinnad: readJSON(MARGI_HINNAD, { koodid: {}, lisad: null }), jargmine_nr: next, oma_mall: fs.existsSync(path.join(MALL_DIR, 'hinnapakkumine.xlsx')) });
  }
  if (parts[0] === 'margid' && parts[1] === 'pakkumine' && method === 'POST') {
    const b = await readBody(req);
    const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
    const items = (Array.isArray(b.items) ? b.items : []).filter(i => i && typeof i === 'object').slice(0, 500).map(i => ({
      kood: String(i.kood || '').slice(0, 20), teenus: String(i.teenus || '').slice(0, 200), mood: String(i.mood || '').slice(0, 30), materjal: String(i.materjal || '').slice(0, 30),
      kogus: Math.max(0, num(i.kogus)), hind: Math.max(0, Math.round(num(i.hind) * 100) / 100) })).filter(i => i.kogus > 0 && (i.kood || i.teenus));
    if (!items.length) return send(res, 400, { error: 'Pakkumises pole ühtegi rida (kogus > 0).' });
    const m = b.meta && typeof b.meta === 'object' ? b.meta : {};
    const meta = { nr: String(m.nr || '').slice(0, 30), klient: String(m.klient || '').slice(0, 120), regkood: String(m.regkood || '').slice(0, 30), kontakt: String(m.kontakt || '').slice(0, 120), kuupaev: String(m.kuupaev || '').slice(0, 20), objekt: String(m.objekt || '').slice(0, 250), km: m.km === undefined ? undefined : num(m.km) };
    let out; try { out = buildQuote(quoteTemplate(), items, meta); } catch (e) { return send(res, 500, { error: 'Exceli põhja täitmine ebaõnnestus: ' + e.message }); }
    // Jäta hinnad ja number meelde
    const mem = readJSON(MARGI_HINNAD, { koodid: {}, lisad: null });
    for (const i of items) if (i.kood) mem.koodid[i.kood.toLowerCase()] = { teenus: i.teenus, mood: i.mood, materjal: i.materjal, hind: i.hind };
    if (Array.isArray(b.lisad)) mem.lisad = b.lisad.slice(0, 50).map(l => ({ teenus: String(l.teenus || '').slice(0, 200), mood: String(l.mood || '').slice(0, 30), materjal: String(l.materjal || '').slice(0, 30), hind: num(l.hind) }));
    writeJSON(MARGI_HINNAD, mem);
    if (/^\d+$/.test(meta.nr)) { const st = readJSON(SETTINGS_FILE, {}); st.margi_nr = meta.nr; writeJSON(SETTINGS_FILE, st); }
    const fname = ('Hinnapakkumine_' + (meta.nr || '') + (meta.objekt ? '_' + meta.objekt : '')).replace(/[^\w.\- äöüõÄÖÜÕšžŠŽ]+/g, '_').slice(0, 80) + '.xlsx';
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`, 'Cache-Control': 'no-store' });
    return res.end(out);
  }
  if (parts[0] === 'mall') {
    const f = path.join(MALL_DIR, 'hinnapakkumine.xlsx');
    if (method === 'GET') { const buf = quoteTemplate(); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="hinnapakkumine_mall.xlsx"' }); return res.end(buf); }
    if (method === 'PUT') {
      const b = await readBody(req); const buf = Buffer.from(String(b.data || ''), 'base64');
      try { buildQuote(buf, [{ kood: '351', teenus: 'test', kogus: 1, hind: 1 }], {}); } catch (e) { return send(res, 400, { error: 'See fail ei sobi põhjaks: ' + e.message }); }
      fs.mkdirSync(MALL_DIR, { recursive: true }); fs.writeFileSync(f, buf); return send(res, 200, { ok: true });
    }
    if (method === 'DELETE') { try { fs.unlinkSync(f); } catch (e) { /* polnud */ } return send(res, 200, { ok: true }); }
  }
  // Kustutatud pakkumised: nimekiri ja taastamine
  if (parts[0] === 'kustutatud') {
    if (method === 'GET' && !parts[1]) {
      const list = fs.readdirSync(TRASH_DIR).filter(f => f.endsWith('.json')).map(f => { const o = readJSON(path.join(TRASH_DIR, f), null); return o && { fail: f, id: o.id, nr: o.nr, nm: o.nm, rh: o.rh, kl: o.kl, summa: o.summa || 0, kustutatud: +(f.match(/-(\d+)\.json$/) || [])[1] || 0 }; }).filter(Boolean);
      list.sort((a, b) => b.kustutatud - a.kustutatud);
      return send(res, 200, list);
    }
    if (method === 'POST' && parts[1] && /^[a-z0-9]{6,32}-\d+\.json$/.test(parts[1])) {
      const src = path.join(TRASH_DIR, parts[1]); if (!fs.existsSync(src)) return send(res, 404, { error: 'Ei leitud' });
      const o = readJSON(src, null); if (!o || !validId(o.id)) return send(res, 400, { error: 'Vigane fail' });
      if (fs.existsSync(offerFile(o.id))) return send(res, 409, { error: 'Sama pakkumine on juba olemas' });
      fs.renameSync(src, offerFile(o.id)); return send(res, 200, { ok: true, id: o.id });
    }
  }
  // Märgiloendur: PDF-skeem (base64) -> märkide tabel; ?xlsx -> Exceli fail tabeli põhjal
  if (parts[0] === 'margid' && method === 'POST') {
    const b = await readBody(req);
    signs.setUserFile(path.join(DATA_DIR, 'margikataloog.json'));
    if (parts[1] === 'xlsx') {
      const rows = (Array.isArray(b.rows) ? b.rows : []).filter(r => r && r.use !== false).map(r => ({ code: String(r.code || ''), name: String(r.name || ''), group: String(r.group || ''), info: String(r.info || ''), count: Math.max(0, Math.round(Number(r.count) || 0)) }));
      const nm = String(b.file || 'skeem').replace(/\.pdf$/i, '').replace(/[^\w.\- ]+/g, '_').slice(0, 60) || 'skeem';
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('Margid_' + nm + '.xlsx')}`, 'Cache-Control': 'no-store' });
      return res.end(signs.signsXlsx(rows, { file: String(b.file || '') }));
    }
    const buf = Buffer.from(String(b.data || ''), 'base64');
    if (buf.length < 100 || buf.slice(0, 5).toString() !== '%PDF-') return send(res, 400, { error: 'See pole PDF-fail.' });
    const runs = []; let text;
    try { text = pdfText(buf, 300, runs); } catch (e) { return send(res, 400, { error: 'PDF-i lugemine ebaõnnestus: ' + e.message }); }
    if (!runs.length) return send(res, 200, { rows: [], total: 0, note: 'PDF-ist ei leitud tekstikihti (skaneeritud joonist ei saa lugeda). Vajalik on vektor-PDF, kus märgi tähised on tekstina.' });
    const r = signs.countSigns(runs);
    return send(res, 200, { rows: r.rows, total: r.total, legend: r.legendLabels, other: r.otherSizeLabels, check: r.check.slice(0, 200), pages: r.pages, kataloog: signs.catalogList() });
  }
  if (parts[0] === 'parsi' && method === 'POST') {
    const b = await readBody(req);
    const st = readJSON(SETTINGS_FILE, {});
    const prices = readJSON(PRICES_FILE, []);
    const etapid = []; const t0 = Date.now();
    const step = (etapp, fn) => { const t = Date.now(); try { const r = fn(); etapid.push({ etapp, ok: true, ms: Date.now() - t }); return r; } catch (e) { etapid.push({ etapp, ok: false, ms: Date.now() - t, viga: e.message }); console.error('[parsi]', etapp, e); return null; } };
    const text = String(b.text || '');
    const groups = step('E-kirja lahtilugemine', () => analyse(text, { ownDomain: st.domeen || 'rpe.ee' })) || [{ rh: '', found: ['E-kirja lugemine ebaõnnestus'], sentences: [], links: [], la: 'Töömaa tähistus' }];
    const files = [];
    for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, 20)) {
      if (!f || typeof f !== 'object') continue;
      const name = String(f.name || 'fail'); const buf = Buffer.from(String(f.data || ''), 'base64');
      const ext = path.extname(name).toLowerCase();
      const r = { name, kind: 'muu', bytes: buf.length };
      const okStep = step('Fail: ' + name, () => {
        if (ext === '.xlsx' || ext === '.xlsm') {
          const k = parseKululoend(buf);
          if (k) { const fileId = crypto.randomBytes(8).toString('hex'); fs.writeFileSync(path.join(FILES_DIR, fileId + '.xlsx'), buf); Object.assign(r, { kind: 'kululoend', fileId, kl: k }); }
          else r.note = 'Exceli failist ei leitud kollaseid kululoendi ridu (päis „Artikli nr“ ja kollane täide).';
          if (k && k.note) r.note = k.note;
        } else if (ext === '.docx') Object.assign(r, { kind: 'doc', doc: analyseDoc(docxText(buf)) });
        else if (ext === '.pdf') {
          const t = pdfText(buf);
          if (t.replace(/\s/g, '').length < 50) r.note = /\/Encrypt\b/.test(buf.slice(-4096).toString('latin1')) || /\/Encrypt\b/.test(buf.toString('latin1', 0, Math.min(buf.length, 2e6))) ? 'PDF on krüpteeritud (parooliga kaitstud) – teksti ei saa lugeda. Tehisaru saab selle siiski läbi lugeda, kui see on sisse lülitatud.' : 'PDF-ist ei saanud teksti (tõenäoliselt skaneeritud pilt).';
          else Object.assign(r, { kind: 'doc', doc: analyseDoc(t) });
          r.pdfBase64 = buf.length < 25e6 ? buf.toString('base64') : null;
        } else if (['.txt', '.eml', '.md', '.csv'].includes(ext)) Object.assign(r, { kind: 'doc', doc: analyseDoc(buf.toString('utf8')) });
        else r.note = ext === '.dwg' ? 'Joonist (DWG) ei loe – vaata AutoCADis.' : 'Seda failitüüpi ei loe.';
        if (r.doc) r.note = `Loetud ${r.doc.text.length} märki teksti${r.doc.lk ? ', leitud liikluskorralduse peatükk' : ''}.`;
        return true;
      });
      if (!okStep) { r.kind = 'muu'; delete r.doc; delete r.kl; r.note = 'Faili ei saanud lugeda: ' + ((etapid[etapid.length - 1] || {}).viga || 'tundmatu viga'); }
      files.push(r);
    }
    if (String(b.extra || '').trim()) files.push({ name: 'Kleebitud tekst', kind: 'doc', doc: analyseDoc(String(b.extra)) });

    // Tehisaru
    let aiInfo = { kasutatud: false };
    if (st.ai_key && st.ai_on && b.ai !== false) {
      const a = await aiAnalyse({ key: st.ai_key, model: st.ai_model, text, files, prices });
      aiInfo = { kasutatud: true, ok: a.ok, viga: a.error, mudel: a.model || st.ai_model, ms: a.ms, tokenid: a.usage, vastus: a.raw };
      etapid.push({ etapp: 'Tehisaru analüüs', ok: a.ok, ms: a.ms, viga: a.error });
      if (a.ok) step('Tehisaru tulemuse liitmine', () => mergeAi(groups, a.data, prices));
    }
    for (const f of files) delete f.pdfBase64;

    // Fail → pakkumine
    groups.forEach(g => { g.sentences = g.sentences || []; g.links = g.links || []; g.found = g.found || []; });
    for (const r of files) {
      const hay = (r.name + ' ' + (r.kl ? r.kl.title : '') + ' ' + (r.doc ? r.doc.text.slice(0, 5000) : '')).toLowerCase();
      r.guess = 0;
      groups.forEach((g, i) => {
        const keys = [g.rh, ...((g.nm || '').match(/[A-ZÕÄÖÜ][a-zõäöüšž]{3,}(?=\s*\(\d+\))/g) || []), ...((g.nm || '').match(/[A-ZÕÄÖÜ][a-zõäöüšž]{3,}(?=\s+sil)/g) || [])].filter(Boolean);
        if (keys.some(k => hay.includes(String(k).toLowerCase()))) r.guess = i;
      });
    }
    // Dokumentidest leitud info täiendab e-kirja (kui tehisaru seda juba ei andnud)
    groups.forEach((g, i) => {
      const docs = files.filter(f => f.guess === i && f.doc).map(f => f.doc);
      if (!g.sulg) { const d = docs.find(x => x.sulg); if (d) g.sulg = d.sulg; }
      if (!g.ymbersoit_km) { const d = docs.find(x => x.ymbersoit_km); if (d) g.ymbersoit_km = d.ymbersoit_km; }
      if (!g.ai && (!g.la || g.la === 'Töömaa tähistus')) { const d = docs.find(x => x.la); if (d) g.la = d.la; }
      if (!g.nm) { const d = docs.find(x => x.nm); if (d) g.nm = d.nm; }
      if (g.sulg) g.found = g.found.filter(f => !/sulgemise/.test(f));
    });
    groups.forEach((g, i) => {
      g.kysimused = step('Küsimused ' + (g.rh || i + 1), () => {
        const rule = questions(g, files.filter(f => f.guess === i));
        const ai = (g.ai && g.ai.kysimused) || [];
        return ai.length ? [...ai, ...rule.filter(r => !ai.some(a => a.slice(0, 25) === r.slice(0, 25)))] : rule;
      }) || [];
    });
    const kokkuvote = `${groups.length} päring(ut): ${groups.map(g => (g.rh ? 'RH ' + g.rh : 'nr puudub') + ' ' + String(g.nm || '').slice(0, 50)).join('; ')}`;
    const logId = log.write({
      kokkuvote, kestus_ms: Date.now() - t0, etapid, ai: aiInfo,
      sisend: { kirja_pikkus: text.length, kiri: text.slice(0, 20000), failid: files.map(f => ({ nimi: f.name, liik: f.kind, baite: f.bytes, markus: f.note || '', tekst: f.doc ? f.doc.text.slice(0, 6000) : undefined, read: f.kl ? f.kl.rows : undefined })) },
      tulemus: groups.map(g => ({ rh: g.rh, nm: g.nm, kl: g.kl, ki: g.ki, email: g.email, tl: g.tl, dl: g.dl, ku: g.ku, sulg: g.sulg, la: g.la, puudu: g.found.filter(f => /^Ei leidnud/.test(f)), kysimused: g.kysimused, ai: g.ai }))
    });
    return send(res, 200, { groups, files, logId, ai: { kasutatud: aiInfo.kasutatud, ok: aiInfo.ok, viga: aiInfo.viga } });
  }
  if (parts[0] === 'ai-test' && method === 'POST') {
    const st = readJSON(SETTINGS_FILE, {});
    if (!st.ai_key) return send(res, 400, { error: 'API võti puudub' });
    const a = await aiAnalyse({ key: st.ai_key, model: st.ai_model, text: 'Test: vasta {"paringud":[]}', files: [], prices: [] });
    return send(res, a.ok ? 200 : 502, a.ok ? { ok: true, mudel: a.model, ms: a.ms } : { error: a.error });
  }
  if (parts[0] === 'port') {
    if (method === 'GET') {
      if (parts[1] === 'kontroll') { const p = parseInt(new URL(req.url, 'http://x').searchParams.get('p'), 10); return send(res, 200, { port: p, vaba: p >= 1024 && p <= 65535 ? await portFree(p) : false }); }
      return send(res, 200, { praegune: currentPort, vabad: await freePorts(), muudetav: !!PORT_FILE });
    }
    if (method === 'PUT') {
      const b = await readBody(req); const p = parseInt(b.port, 10);
      if (!(p >= 1024 && p <= 65535)) return send(res, 400, { error: 'Port peab olema vahemikus 1024–65535' });
      if (p === currentPort) return send(res, 200, { port: p });
      if (!(await portFree(p))) return send(res, 409, { error: `Port ${p} on juba kasutusel` });
      try { await switchPort(p); } catch (e) { return send(res, 500, { error: 'Porti ei saanud vahetada: ' + e.message }); }
      return send(res, 200, { port: p, salvestatud: !!PORT_FILE });
    }
  }
  if (parts[0] === 'logi') {
    if (parts[1] === 'server') {
      const lf = process.env.LOG_FILE;
      let t = ''; try { t = lf ? fs.readFileSync(lf, 'utf8') : ''; } catch (e) { t = 'Logifaili ei saa lugeda: ' + e.message; }
      return send(res, 200, { tekst: t.split('\n').slice(-300).join('\n') || '(logi on tühi või puudub)' });
    }
    if (parts[1]) { const r = log.get(parts[1]); return r ? send(res, 200, r) : send(res, 404, { error: 'Logi ei leitud' }); }
    return send(res, 200, log.list());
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
    const s = readJSON(SETTINGS_FILE, {}); delete s.pw; delete s.ai_key;
    return send(res, 200, { versioon: 1, seaded: s, hinnakiri: readJSON(PRICES_FILE, []), pakkumised: listOffers() });
  }
  return send(res, 404, { error: 'Tundmatu päring' });
}

const net = require('net');
const PORT_FILE = process.env.PORT_FILE || '';
const UI_CONFIG = process.env.UI_CONFIG || '';
const PORT_CANDIDATES = [8573, 8574, 8575, 8576, 8580, 8585, 8590, 8600, 8642, 8700, 8800, 9573, 18573, 28573];
function portFree(port) {
  return new Promise(resolve => {
    if (port === currentPort) return resolve(true);
    const t = net.createServer();
    t.once('error', () => resolve(false));
    t.once('listening', () => t.close(() => resolve(true)));
    t.listen(port, '0.0.0.0');
  });
}
async function freePorts() {
  const out = [];
  for (const p of PORT_CANDIDATES) { if (p !== currentPort && await portFree(p)) out.push(p); if (out.length >= 8) break; }
  return out;
}
function switchPort(port) {
  return new Promise((resolve, reject) => {
    const s2 = http.createServer(handler);
    s2.once('error', reject);
    s2.listen(port, () => {
      const old = server; server = s2; const was = currentPort; currentPort = port;
      s2.removeAllListeners('error'); s2.on('error', e => console.error('server error', e));
      try { if (PORT_FILE) fs.writeFileSync(PORT_FILE, String(port)); } catch (e) { console.error('Pordi faili ei saa kirjutada:', e.message); }
      try { if (UI_CONFIG && fs.existsSync(UI_CONFIG)) fs.writeFileSync(UI_CONFIG, fs.readFileSync(UI_CONFIG, 'utf8').replace(/"port":\s*"\d+"/, `"port": "${port}"`)); } catch (e) { console.error('DSM menüü linki ei saa uuendada:', e.message); }
      console.log(new Date().toISOString(), `Port muudetud: ${was} -> ${port}`);
      setTimeout(() => { old.close(); if (old.closeAllConnections) old.closeAllConnections(); }, 1500);
      resolve();
    });
  });
}

const handler = async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) return await api(req, res, u.pathname.slice(5).split('/').filter(Boolean));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Keelatud', 'text/plain');
    return serveStatic(req, res, u.pathname);
  } catch (e) {
    console.error(new Date().toISOString(), req.method, req.url, e);
    if (e.code === 413) { res.setHeader('Connection', 'close'); return send(res, 413, { error: e.message }); }
    if (e.code === 400) return send(res, 400, { error: e.message });
    send(res, 500, { error: 'Serveri viga: ' + e.message });
  }
};
process.on('uncaughtException', e => console.error(new Date().toISOString(), 'uncaughtException', e));
process.on('unhandledRejection', e => console.error(new Date().toISOString(), 'unhandledRejection', e));
// ---------- port ----------
let currentPort = PORT;
let server = http.createServer(handler);
server.on('error', e => { console.error(new Date().toISOString(), `Porti ${currentPort} ei saa kasutada:`, e.message); process.exit(1); });
server.listen(PORT, () => console.log(`RPE Pakkumised töötab: http://0.0.0.0:${PORT}  (andmed: ${DATA_DIR})`));
