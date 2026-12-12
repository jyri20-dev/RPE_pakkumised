'use strict';
// RPE Haldus – väike veebiserver ilma väliste sõltuvusteta.
// Andmed hoitakse JSON-failidena kaustas DATA_DIR.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP_VERSION = require('./package.json').version;
const local = process.env.RPE_LOCAL === "1";
const bindHost = local ? "127.0.0.1" : undefined;
if (local) process.stdin.resume().on("end", () => process.exit(0));
const PORT = parseInt(process.env.PORT || '8573', 10);
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const OFFERS_DIR = path.join(DATA_DIR, 'pakkumised');
const TRASH_DIR = path.join(DATA_DIR, 'kustutatud');
const SETTINGS_FILE = path.join(DATA_DIR, 'seaded.json');
const PRICES_FILE = path.join(DATA_DIR, 'hinnakiri.json');
const SEED = require('./seed.js');
const { analyse, analyseDoc } = require('./lib/parse');
const { parseKululoend, fillKululoend, docxText, odfText, xlsxText } = require('./lib/office');
const { pdfText } = require('./lib/pdf');
const { xlsText } = require('./lib/xls');
const hange = require('./lib/hange');
const { hangeExcel, years: hangeYears } = require('./lib/hange-excel');
const { aiOverview } = require('./lib/hange-ai');
const rhrFetch = require('./lib/fetchers/rhr');
const Hget = require('./lib/fetchers/http');
const signs = require('./lib/signs');
const { buildQuote } = require('./lib/quote');
const { countBlocks, decodeText } = require('./lib/blocks');
const cad = require('./lib/cad');
const worktime = require('./lib/worktime');
const { writeXlsx, colName } = require('./lib/xlsxw');
const { offerExcel } = require('./lib/offer-excel');
const { offerPdf } = require('./lib/offer-pdf');
const RCalc = require('./public/calc.js');
const TT_DIR = path.join(DATA_DIR, 'tooajad');
const TT_ALIAS = path.join(DATA_DIR, 'tootajad.json');
const MALL_DIR = path.join(DATA_DIR, 'mallid');
const MARGI_HINNAD = path.join(DATA_DIR, 'margihinnad.json');
const quoteTemplate = () => { const own = path.join(MALL_DIR, 'hinnapakkumine.xlsx'); return fs.readFileSync(fs.existsSync(own) ? own : path.join(__dirname, 'templates', 'hinnapakkumine.xlsx')); };
const { questions } = require('./lib/questions');
const { aiAnalyse, mergeAi, IMAGE_EXT, MAX_AI_IMAGE } = require('./lib/ai');
const { makeLog } = require('./lib/log');
const { makeUsers } = require('./lib/users');
const { sendMail } = require('./lib/mail');
const { readZip, writeZip } = require('./lib/zip');
const feedback = require('./lib/feedback');
const learn = require('./lib/learn').makeLearn(DATA_DIR);
const backup = require('./lib/backup');
const { makeIndex } = require('./lib/index');
const { makeAutomation } = require('./lib/automaatika');
const { makeOutlook } = require('./lib/outlook');
const { mailToInput } = require('./lib/intake');
const FILES_DIR = path.join(DATA_DIR, 'failid');
const { makeW1 } = require('./lib/w1api');
const { maskSecrets } = require('./lib/links');

for (const d of [DATA_DIR, OFFERS_DIR, TRASH_DIR, FILES_DIR]) fs.mkdirSync(d, { recursive: true });
const log = makeLog(DATA_DIR);
// Vanad üles laaditud kululoendid, mida ükski pakkumine ei kasuta, kustutatakse (üle 7 päeva)
setTimeout(() => { try {
  const used = new Set(fs.readdirSync(OFFERS_DIR).concat(fs.readdirSync(TRASH_DIR).map(f => '../kustutatud/' + f)).flatMap(f => { const o = readJSON(path.join(OFFERS_DIR, f), null); return o ? [o.xlsx && o.xlsx.fileId, ...lingid.keptIds(o)] : []; }).filter(Boolean));
  for (const f of fs.readdirSync(FILES_DIR)) { const id = f.replace(/\.[^.]+$/, ''); const st = fs.statSync(path.join(FILES_DIR, f)); if (!used.has(id) && Date.now() - st.mtimeMs > 7 * 864e5) fs.unlinkSync(path.join(FILES_DIR, f)); }
} catch (e) { console.error('Failide koristus:', e.message); } }, 5000);

// ---------- failid ----------
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}
function writeJSON(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  const fd = fs.openSync(tmp, 'w'); try { fs.writeSync(fd, JSON.stringify(data, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
const validId = id => /^[a-z0-9]{6,32}$/.test(id);
const offerFile = id => path.join(OFFERS_DIR, id + '.json');

// Esimesel käivitusel: hinnakiri, seaded ja näidispakkumised
if (!fs.existsSync(PRICES_FILE)) writeJSON(PRICES_FILE, SEED.prices);
if (!fs.existsSync(SETTINGS_FILE)) writeJSON(SETTINGS_FILE, SEED.settings);
// Kaugus baasist, kliendid, statistika, versioonid; uue versiooni hinnakirja read lisatakse olemasolevale
const W1 = makeW1({ DATA_DIR, PRICES_FILE, SETTINGS_FILE, SEED, readJSON, writeJSON, listOffers: () => listOffers(), version: APP_VERSION });
// E-kirja lingid (projektdokumentatsioon, hanke alusdokumendid, objekti asukoht) → ajutised allalaadimised (lib/lingid.js)
const lingid = require('./lib/lingid').makeLingid({ dataDir: DATA_DIR, filesDir: FILES_DIR, readJSON, writeJSON, settingsFile: SETTINGS_FILE, offerFile: id => validId(id) ? offerFile(id) : null });
W1.migrate();
// Tööaegade reeglid ja Telegrami bot (long polling taustal; väljas, kuni admin selle seadetes sisse lülitab)
const tooajad = require('./lib/tooajad').makeTooajad({ dataDir: DATA_DIR, ttDir: TT_DIR, readJSON, writeJSON, aliases: () => readJSON(TT_ALIAS, { aliases: {} }).aliases || {}, log: console });

function listOffers() {
  return fs.readdirSync(OFFERS_DIR).filter(f => f.endsWith('.json'))
    .map(f => readJSON(path.join(OFFERS_DIR, f), null)).filter(Boolean);
}
// Pakkumiste indeks mälus (lib/index.js): nimekiri ja järgmine number ilma kõiki faile lugemata
const listFields = o => Object.assign({ id: o.id, nr: o.nr, nm: o.nm, rh: o.rh, kl: o.kl, dl: o.dl, staatus: o.staatus, summa: o.summa || 0, updated: o.updated, koostaja: o.koostaja || '' }, o.epost && !o.muutja ? { uusEpost: true } : {});
const idx = makeIndex({ offersDir: OFFERS_DIR, trashDir: TRASH_DIR, readJSON, fields: listFields }).build();
function nextNr(offset) {
  const y = new Date().getFullYear();
  const max = offset === undefined ? idx.maxNr(y) : 0;
  return 'RPE-' + y + '-' + String(max + 1 + (offset || 0)).padStart(3, '0');
}

// ---------- kasutajad ----------
const storage = process.env.RPE_SQLITE === '1' ? require('./lib/storage').openStorage(DATA_DIR) : null;
const users = makeUsers(DATA_DIR, storage);
// ---------- tegevuste logi (kes, mida, millal) ----------
const AUDIT = path.join(DATA_DIR, 'tegevused.jsonl');
function audit(u, ip, act, info) {
  try {
    const line = JSON.stringify({ t: new Date().toISOString(), k: u ? u.nimi : '', e: u ? u.email : '', ip: String(ip || '').replace(/^::ffff:/, ''), a: act, i: info === undefined ? '' : String(info).slice(0, 300) }) + '\n';
    try { if (fs.statSync(AUDIT).size > 3e6) fs.renameSync(AUDIT, AUDIT + '.1'); } catch (e) { /* esimene */ }
    fs.appendFileSync(AUDIT, line);
  } catch (e) { /* logi ei tohi rakendust peatada */ }
}
function auditRead(q, n) {
  let lines = [];
  for (const f of [AUDIT + '.1', AUDIT]) { try { lines = lines.concat(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)); } catch (e) { /* */ } }
  const out = []; const ql = String(q || '').toLowerCase();
  for (let i = lines.length - 1; i >= 0 && out.length < n; i--) { let r; try { r = JSON.parse(lines[i]); } catch (e) { continue; } if (ql && !JSON.stringify(r).toLowerCase().includes(ql)) continue; out.push(r); }
  return out;
}
// DSM-i paigaldusviisardis sisestatud admin (luuakse või taastatakse; fail kustutatakse kohe)
const PAKETT = process.env.RPE_PAKETT === '1';
(function adminFromWizard() {
  const f = path.join(DATA_DIR, 'admin-seadistus.json');
  if (!fs.existsSync(f)) return;
  let a = null; try { a = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { /* vigane */ }
  try { fs.unlinkSync(f); } catch (e) { /* */ }
  if (!a || !a.email || !a.password) return;
  try {
    const ex = users.byEmail(a.email);
    if (ex) { users.update(ex.id, { roll: 'admin', aktiivne: true, password: a.password, nimi: a.nimi || undefined }); users.logoutUser(ex.id); }
    else users.create({ nimi: a.nimi, email: a.email, roll: 'admin', password: a.password });
    audit({ nimi: 'DSM', email: '' }, 'NAS', ex ? 'Admin taastatud DSM-i viisardist' : 'Admin loodud DSM-i viisardist', a.email);
    console.log(new Date().toISOString(), (ex ? 'Admin taastatud' : 'Admin loodud') + ' DSM-i viisardist:', a.email);
  } catch (e) { console.error(new Date().toISOString(), 'Admini loomine viisardist ebaõnnestus:', e.message); }
})();
// Serveri logi ka mälus (kui LOG_FILE puudub, nt Dockeris)
const RING = [];
for (const lvl of ['log', 'error']) { const orig = console[lvl].bind(console); console[lvl] = (...a) => { try { RING.push((lvl === 'error' ? 'VIGA ' : '') + a.map(x => x instanceof Error ? (x.stack || x.message) : typeof x === 'string' ? x : JSON.stringify(x)).join(' ')); if (RING.length > 600) RING.splice(0, RING.length - 600); } catch (e) { /* */ } orig(...a); }; }
const failed = new Map(); // ip/e-post -> valed sisselogimised
setInterval(() => { const t = Date.now(); for (const [k, v] of failed) if (t - v.t > 15 * 60000) failed.delete(k); }, 5 * 60000).unref();
const cookieTok = req => (/(?:^|;\s*)rpe_sid=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1] || '';
function publicSettings(admin) {
  const s = readJSON(SETTINGS_FILE, {});
  const out = Object.assign({}, s); delete out.pw; delete out.ai_key; delete out.smtp_pass;
  out.hasAiKey = !!s.ai_key; out.hasSmtpPass = !!s.smtp_pass; out.smtpOk = !!(s.smtp_host && (s.smtp_from || s.smtp_user));
  if (auto) Object.assign(out, auto.publicPart());
  if (!admin) for (const k of Object.keys(out)) if (/^(smtp_|ai_model)/.test(k)) delete out[k];
  return out;
}
function smtpCfg() {
  const s = readJSON(SETTINGS_FILE, {});
  return { host: s.smtp_host, port: s.smtp_port, secure: s.smtp_secure || 'starttls', user: s.smtp_user, pass: s.smtp_pass, from: s.smtp_from || s.smtp_user, fromName: s.firma || 'RPE Haldus', allowSelfSigned: !!s.smtp_selfsigned };
}
// Linkide aadress kirjades: ainult seadetest (Host-päist ei usaldata – muidu saaks lingi suunata võõrale saidile).
// Admini enda toimingute puhul (kutse saatmine) võib kasutada brauseri aadressi.
function appUrl(req, trustHost) {
  const s = readJSON(SETTINGS_FILE, {});
  if (s.app_url && /^https?:\/\//.test(s.app_url)) return s.app_url.replace(/\/+$/, '');
  if (!trustHost) return null;
  const host = String(req.headers.host || ('localhost:' + currentPort)).replace(/[^\w.:\-\[\]]/g, '');
  return 'http://' + host;
}
async function mailResetLink(req, u, invite, trustHost) {
  if (!u.email) throw new Error('Kontol puudub e-posti aadress');
  const base = appUrl(req, trustHost);
  if (!base) throw new Error('Rakenduse aadress (Seaded → E-post) on määramata');
  const tok = users.resetToken(u.id, invite);
  const link = `${base}/#/taasta/${tok}`;
  const firma = readJSON(SETTINGS_FILE, {}).firma || 'RPE Liikluskorraldus OÜ';
  const subject = invite ? `${firma} – kutse rakendusse RPE Haldus` : 'RPE Haldus – parooli taastamine';
  const intro = invite ? `Sulle on loodud kasutaja rakenduses RPE Haldus (${u.email}). Parooli määramiseks ava link (kehtib 7 päeva):` : `Keegi (loodetavasti sina) palus konto ${u.email} parooli taastada. Uue parooli määramiseks ava link (kehtib 2 tundi):`;
  const text = `Tere${u.nimi ? ', ' + u.nimi : ''}!\n\n${intro}\n${link}\n\nKui sa seda ei palunud, ignoreeri seda kirja.\n\n${firma}`;
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<p>Tere${u.nimi ? ', ' + esc(u.nimi) : ''}!</p><p>${esc(intro)}</p><p><a href="${esc(link)}" style="background:#ffc400;color:#1b1d20;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">${invite ? 'Määra parool' : 'Taasta parool'}</a></p><p style="font-size:12px;color:#666">${esc(link)}</p><p>Kui sa seda ei palunud, ignoreeri seda kirja.</p><p>${esc(firma)}</p>`;
  await sendMail(smtpCfg(), { to: u.email, subject, text, html });
}

// ---------- klientide portaal (lib/portaal.js) ----------
const { makePortal } = require('./lib/portaal');
const portal = makePortal({ dataDir: DATA_DIR, readJSON, writeJSON, sendMail, smtpCfg, smtpOk: () => publicSettings(false).smtpOk, firma: () => readJSON(SETTINGS_FILE, {}).firma || '', appUrl, audit });

// ---------- tööportaal: tööjaotus kaardil (lib/too.js) ----------
const { makeToo } = require('./lib/too');
const too = makeToo({ dataDir: DATA_DIR, readJSON, writeJSON, storage, activeSection: id => driverWork.activeSection(id) });
const cityFeedback = require('./lib/city-feedback').makeCityFeedback({ dataDir: DATA_DIR, too, readJSON, writeJSON });
const cityAreas = input => {
  if (input === undefined) return undefined;
  const known = new Set(too.load().piirkonnad.map(area => area.id));
  if (!Array.isArray(input) || input.length > 100 || input.some(id => typeof id !== 'string' || !known.has(id))) {
    throw Object.assign(new Error('Vali olemasolevad kaardipiirkonnad'), { code: 400 });
  }
  return input;
};
const gps = require('./lib/navirec').makeNavirec({ dataDir: DATA_DIR, readJSON, writeJSON, too });
const workClock = require('./lib/work-clock').makeWorkClock(TT_DIR, readJSON, writeJSON);
const driverWork = require('./lib/driver-work').makeDriverWork({ dataDir: DATA_DIR, readJSON, writeJSON, too, users, clock: workClock, coverage: gps.coverage });
const { vehicleIds } = require('./lib/work-assignments');
const phoneGps = require('./lib/phone-gps').makePhoneGps({ too, users,
  requiresWork: (data, carId, userId) => data.loigud.some(l => too.assignedTo(data, l, userId) && vehicleIds(data, l, userId).includes(carId))
});
const talveilm = require('./lib/talveilm').makeTalveilm();
const kam = require('./lib/kaamerad').makeKaamerad({ dataDir: DATA_DIR, readJSON, writeJSON, sendMail, smtpCfg, appUrl,
  areas: () => too.load().piirkonnad || [],
  aiCfg: () => { const st = readJSON(SETTINGS_FILE, {}); return st.ai_key && st.ai_on ? { key: st.ai_key, model: st.ai_model } : null; } });

// ---------- http ----------
function send(res, code, body, type) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(data);
}
const MAX_BODY = 60e6; // base64 JSON; ~40 MB faile
const SMALL = 65536; // sisselogimata päringud
function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { const e = new Error(`${limit < 1e6 ? 'Päring on liiga suur' : `Fail on liiga suur (max ${Math.round(limit / 1.37 / 1e6)} MB)`}`); e.code = 413; reject(e); req.pause(); } else chunks.push(c); });
    req.on('end', () => { try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; resolve(v && typeof v === 'object' ? v : {}); } catch (e) { const er = new Error('Vigane päring (JSON)'); er.code = 400; reject(er); } });
    req.on('error', reject);
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
const logoFile = path.join(DATA_DIR,'rpe-logo.png');
const proposal = path.join(DATA_DIR,'dsm-soov.txt');
function serveStatic(req, res, urlPath) {
  if (['/logo.png','/logo-hele.png'].includes(urlPath) && fs.existsSync(logoFile)) return send(res,200,fs.readFileSync(logoFile),'image/png');
  let p; try { p = decodeURIComponent(urlPath); } catch (e) { return send(res, 400, 'Vigane aadress', 'text/plain'); }
  if (p === '/kaart' || p === '/kaart/') { res.writeHead(302, { Location: '/kaart.html' }); return res.end(); }
  if (p === '/portaal') { res.writeHead(302, { Location: '/portaal/' }); return res.end(); }
  if (p === '/' || p === '') p = '/index.html';
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Keelatud', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Ei leitud', 'text/plain');
    // Uuendatud rakenduse ja kaardi varad saavad versioonitud URL-i.
    if (['/index.html', '/portaal/index.html', '/kaart.html'].includes(p)) {
      data = Buffer.from(data.toString('utf8').replace('__RPE_VERSION__',APP_VERSION).replace(/(href|src)="(\/?(?:app|ui|ext|calc|nimekiri|lingid|outlook|portaal-admin|portaal|too(?:-[a-z-]+)?|kaart|shell|map|desktop)\.(?:css|js))"/g,
        (m, attr, asset) => `${attr}="${asset}?v=${APP_VERSION}"`));
    }
    const hdr = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p==='/index.html'?'no-store':'no-cache', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
    if (p.startsWith('/portaal/')) { hdr['X-Frame-Options'] = 'DENY'; hdr['Content-Security-Policy'] = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"; }
    res.writeHead(200, hdr);
    res.end(data);
  });
}

async function api(req, res, parts) {
  const method = req.method;
  if (method !== 'GET' && method !== 'HEAD' && !/^application\/json/i.test(req.headers['content-type'] || '') && !(parts[0] === 'logout')) return send(res, 415, { error: 'Oodati JSON-päringut' });
  const tok = cookieTok(req);
  const setCookie = (t, age) => res.setHeader('Set-Cookie', `rpe_sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}`);
  const limited = (key, n = 5) => { const f = failed.get(key); return f && f.n >= n && Date.now() - f.t < 5 * 60000; };
  const fail = key => { if (failed.size > 20000) failed.clear(); const f = failed.get(key) || { n: 0, t: 0 }; failed.set(key, { n: (Date.now() - f.t > 5 * 60000 ? 0 : f.n) + 1, t: Date.now() }); };
  const ip = req.socket.remoteAddress || '';

  // --- avatud teed (sisselogimata) ---
  if (parts[0] === 'mina' && method === 'GET') {
    const u = users.session(tok);
    return send(res, 200, { kasutaja: users.pub(u), seadistus: users.count() === 0, pakett: PAKETT, vanaParool: !!readJSON(SETTINGS_FILE, {}).pw, smtp: publicSettings(false).smtpOk });
  }
  if (parts[0] === 'seadistus' && method === 'POST') {
    // Esimene admin. Kui vanas versioonis oli ühine parool, on see vajalik.
    if (users.count() > 0) return send(res, 409, { error: 'Kasutajad on juba olemas' });
    // NAS-i paketis luuakse admin ainult DSM-i paigaldusviisardis (veebis ei saa keegi end adminiks teha)
    if (PAKETT && !readJSON(SETTINGS_FILE, {}).pw) return send(res, 403, { error: 'Admin luuakse DSM-is: Package Center → Manual Install → vali sama SPK uuesti ja täida admini samm.' });
    const b = await readBody(req, SMALL); const st = readJSON(SETTINGS_FILE, {});
    if (users.count() > 0) return send(res, 409, { error: 'Kasutajad on juba olemas' });
    if (st.pw) { const ok = users.checkPw(b.oldPassword, st.pw); if (!ok) return send(res, 403, { error: 'Senine rakenduse parool on vale' }); }
    if (!b.password || users.pwRule(b.password)) return send(res, 400, { error: users.pwRule(b.password) || 'Parool puudub' });
    const u = users.create({ nimi: b.nimi, email: b.email, roll: 'admin', password: b.password });
    delete st.pw;
    // brauseri aadress (admin on kohtvõrgus) jääb kirjade linkide aadressiks; muudetav seadetes
    if (!st.app_url && req.headers.host) st.app_url = 'http://' + String(req.headers.host).replace(/[^\w.:\-\[\]]/g, '');
    writeJSON(SETTINGS_FILE, st);
    const l = users.login(u.email, b.password); setCookie(l.tok, l.maxAge);
    console.log(new Date().toISOString(), 'Loodi esimene admin', u.email); audit(u, ip, 'Esimene admin loodud', u.email);
    return send(res, 200, { kasutaja: users.pub(u) });
  }
  if (parts[0] === 'login' && method === 'POST') {
    const b = await readBody(req, SMALL); const em = String(b.email || '').trim().toLowerCase().slice(0, 254); const key = 'l:' + ip, ekey = 'e:' + em;
    if (limited(key, 10) || limited(ekey, 10)) return send(res, 429, { error: 'Liiga palju valesid katseid – oota 5 minutit.' });
    const l = users.login(em, String(b.password || '').slice(0, 200));
    if (!l) { audit(null, ip, 'Sisselogimine ebaõnnestus', em); fail(key); fail(ekey); await new Promise(r => setTimeout(r, 700)); return send(res, 401, { error: 'Vale sisselogimistunnus või parool' }); }
    failed.delete(key); failed.delete(ekey); audit(l.user, ip, 'Sisselogimine');
    setCookie(l.tok, l.maxAge);
    return send(res, 200, { kasutaja: users.pub(l.user) });
  }
  if (parts[0] === 'logout' && method === 'POST') { const lu = users.session(tok); if (lu) audit(lu, ip, 'Väljalogimine'); phoneGps.logout(tok); users.logout(tok); setCookie('', 0); return send(res, 200, { ok: true }); }
  if (parts[0] === 'unustasin' && method === 'POST') {
    const b = await readBody(req, SMALL); const key = 'r:' + ip;
    if (limited(key)) return send(res, 429, { error: 'Liiga palju päringuid – oota 5 minutit.' });
    fail(key);
    const u = users.byEmail(String(b.email || '').slice(0, 254));
    const msg = { ok: true, teade: 'Kui selle e-postiga kasutaja on olemas, saadeti sinna parooli taastamise link.' };
    if (!publicSettings(false).smtpOk || !appUrl(req, false)) return send(res, 400, { error: 'E-posti saatmine pole seadistatud – palu adminil parool lähtestada.' });
    // vastus ei oota kirja saatmist (muidu näitaks vastuse aeg, kas kasutaja on olemas)
    audit(u, ip, 'Parooli taastamise kiri tellitud', String(b.email || '').slice(0, 100));
    if (u && u.aktiivne !== false) mailResetLink(req, u, false).catch(e => console.error(new Date().toISOString(), 'Taastamiskirja saatmine ebaõnnestus:', e.message));
    return send(res, 200, msg);
  }
  if (parts[0] === 'taasta' && method === 'POST') {
    const b = await readBody(req, SMALL);
    const u = users.useReset(String(b.token || '').slice(0, 100), String(b.password || '').slice(0, 200));
    const l = users.login(u.email, b.password); if (!l) return send(res, 403, { error: 'Konto on välja lülitatud' });
    audit(u, ip, 'Parool määratud lingiga');
    setCookie(l.tok, l.maxAge);
    return send(res, 200, { kasutaja: users.pub(u) });
  }

  // --- avalik kaart (ilma sisselogimiseta, ainult lugemine) ---
  if (parts[0] === 'kaart' && parts[1] === 'avalik' && method === 'GET') {
    const user = users.session(tok);
    if (user?.roll !== 'admin' && users.can(user, 'toolinn')) return send(res, 403, { error: 'Ava oma piirkonna kaart' });
    return send(res, 200, too.avalik());
  }

  // --- klientide portaal (oma sessioon, küpsis rpe_cid) ---
  if (parts[0] === 'portaal') return await portal.clientRoute({ req, res, parts: parts.slice(1), method, ip, send, readBody, limited, fail });

  // --- sisselogitud ---
  const me = req.sisemine || users.session(tok); // sisemine = rakendusesisene väljakutse (apiCall), nt e-postist saabunud päring
  if (!me) return send(res, 401, { error: users.count() === 0 ? 'Loo esimene kasutaja' : 'Logi sisse' });
  req.user = me;
  const isAdmin = me.roll === 'admin';
  const adminOnly = () => send(res, 403, { error: 'Selleks on vaja admini õigusi' });
  const A = (act, info) => audit(me, ip, act, info);
  if (parts[0] === 'paigaldus') {
    if (!isAdmin) return adminOnly();
    if (method === 'GET') {
      const [ip,share,port] = fs.existsSync(proposal) ? fs.readFileSync(proposal,'utf8').split('\n') : [];
      return send(res,200,{ip:ip||process.env.RPE_IP,share:share||process.env.RPE_SHARE,port:port||PORT});
    }
    if (method === 'POST') {
      const b=await readBody(req,800000);
      if (b.logo !== undefined) {
        if (!b.logo) fs.rmSync(logoFile,{force:true});
        else {
          const image=Buffer.from(String(b.logo).split(',')[1]||'','base64');
          if (image.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') return send(res,400,{error:'Vali PNG-fail'});
          fs.writeFileSync(logoFile,image);
        }
        A('Rakenduse logo muudetud','');
      } else {
        const {ip,share,port}=b;
        if (!require('net').isIPv4(ip) || !/^\/volume[1-9]\d*\/[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(share) ||
            !Number.isInteger(port) || port<1024 || port>65535) return send(res,400,{error:'Kontrolli IPv4-aadressi, jagatud kausta ja porti.'});
        fs.writeFileSync(proposal,[ip,share,port].join('\n')+'\n');
        A('DSM-i paigaldussoov',ip+' '+share);
      }
      return send(res,200,{ok:true});
    }
  }
  const can = mod => users.can(me, mod);
  const noRight = () => send(res, 403, { error: 'Sul pole sellele osale ligipääsu – küsi adminilt' });
  // Õigused osade kaupa (admin määrab kasutajate lehel)
  const P0 = parts[0];
  const linn = !isAdmin && can('toolinn');
  if (linn && !(P0 === 'mina' || (P0 === 'too' && parts[1] === 'linn'))) return noRight();
  if (['pakkumised', 'parsi', 'kustutatud', 'hange'].includes(P0) && !can('pakkumised')) return noRight();
  if ((P0 === 'margid' || (P0 === 'mall' && method === 'GET')) && !can('margid')) return noRight();
  if (P0 === 'tooajad' && !can('tooajad')) return noRight();
  if (P0 === 'hinnakiri' && method === 'GET' && !can('hinnakiri') && !can('pakkumised')) return noRight();
  if (P0 === 'logi' && !can('logi')) return noRight();
  if (P0 === 'too') {
    try {
      const rg = { muuda: can('toojaotus'), kaik: can('tookaart'), juht: can('toojuht') };
      if (parts[1] === 'linn') return await cityFeedback.route({ req, res, parts: parts.slice(1), method, me, A, send, readBody, rights: { ...rg, linn }, admin: isAdmin });
      if (parts[1] === 'ilm' && parts.length === 2 && method === 'GET') {
        if (!rg.muuda && !rg.kaik) return noRight();
        const options = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
        const area = too.load().piirkonnad.find(a => a.id === options.piirkond);
        if (!area) return send(res, 404, { error: 'Vali tööpiirkond' });
        return send(res, 200, options.mode === 'now' ? await talveilm.current(area) : await talveilm.period(area, options));
      }
      if (parts[1] === 'telefoni-gps') return await phoneGps.route({ req, res, parts: parts.slice(2), method, me, token: tok, send, readBody });
      if (parts[1] === 'tooseanss') return await driverWork.route({ req, res, parts: parts.slice(2), method, me, token: tok, send, readBody, A, rights: rg });
      if (parts[1] === 'gps') {
        if (parts[2] === 'asukohad' && parts.length === 3 && method === 'GET') {
          if (!rg.muuda && !rg.kaik && !rg.juht) return noRight();
          const data = too.load(), all = rg.muuda || rg.kaik;
          const working = driverWork.positions(data, me, all);
          const workingDrivers = new Set(working.map(row => row.juhtId));
          const phones = phoneGps.positions(data, me, all).filter(row => !workingDrivers.has(row.juhtId));
          const hardware = all ? gps.locations(data).map(row => ({ ...row, allikas: 'navirec' })) : [];
          return send(res, 200, { autod: [...hardware, ...phones.map(({ juhtId, ...row }) => row), ...working.map(({ juhtId, ...row }) => row)] });
        }
        if (!rg.muuda && !rg.kaik) return noRight();
        return await gps.route({ req, res, parts: parts.slice(1), method, me, A, send, readBody, rights: rg });
      }
      if (parts[1] === 'kaamerad') {
        if (!rg.muuda && !rg.kaik) return noRight();
        return await kam.route({ req, res, parts: parts.slice(1), method, me, A, send, readBody, rights: rg });
      }
      return await too.route({ req, res, parts: parts.slice(1), method, me, A, send, readBody, users: () => users.list(), rights: rg });
    } catch (e) {
      if (e.code === 502) return send(res, 502, { error: e.message });
      throw e;
    }
  }
  if (P0 === 'portaal-admin') { if (!can('portaal')) return noRight(); return await portal.adminRoute({ req, res, parts: parts.slice(1), method, me, A, send, readBody }); }
  if (['kaugus', 'kliendid', 'statistika'].includes(P0) && !can('pakkumised')) return noRight();
  // Taustatööde ja e-posti päringute teed (lib/automaatika.js)
  { const r = await auto.route({ req, res, parts, method, me, isAdmin, can, A, send, readBody }); if (r !== undefined || res.headersSent) return r; }
  // Outlook (Microsoft 365) postkastist päringu valimine (lib/outlook.js)
  { const r = await outlook.route({ req, res, parts, method, me, isAdmin, can, A, send, readBody }); if (r !== undefined || res.headersSent) return r; }
  { const r = await lingid.route({ req, res, parts, method, me, isAdmin, can, A, send, readBody }); if (r !== undefined || res.headersSent) return r; }

  // Hanke ülevaade (PDF): riigihangete registri link ja/või failid → põhiandmed, kohustused, mahud, tehnika, riskid (lib/hange.js)
  if (parts[0] === 'hange' && parts[1] === 'ylevaade' && method === 'POST') {
    const b = await readBody(req);
    const st = readJSON(SETTINGS_FILE, {});
    const files = []; let info = {}; const teated = [];
    for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, 40)) if (f && f.name && f.data) files.push({ name: String(f.name).split(/[\\/]/).pop(), buf: Buffer.from(String(f.data), 'base64') });
    const kiri = String(b.text || '').slice(0, 200000);
    const fromText = hange.overviewRequest(kiri) || ((/https?:\/\/riigihanked\.riik\.ee\/\S*procurement\/\d{5,}\S*/i.exec(kiri) || [])[0] ? { link: /https?:\/\/riigihanked\.riik\.ee\/\S*procurement\/\d{5,}[^\s<>)"\]]*/i.exec(kiri)[0] } : null);
    const link = String(b.link || (fromText && fromText.link) || '').trim();
    if (link) {
      const m = /procurement\/(\d{5,})/.exec(link);
      if (!m) return send(res, 400, { error: 'Lingist ei leitud hanke numbrit – kopeeri link riigihangete registrist (…/#/procurement/<number>/…).' });
      const r = await rhrFetch.list({ id: m[1], url: link });
      if (r.olek !== 'valmis') return send(res, 502, { error: r.teade || 'Registrist ei saanud andmeid' });
      info = r.info || {};
      for (const t of r.tekstid || []) files.unshift({ name: t.name, buf: Buffer.from(t.text, 'utf8'), registri: true });
      if (r.teade) teated.push(r.teade);
      if (r.pakett && !files.some(f => !f.registri)) {
        const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rpe-hange-'));
        try {
          const got = await Hget.download(r.pakett.url, tmp, { name: r.pakett.name, maxBytes: 300e6 });
          files.push({ name: got.name, buf: fs.readFileSync(got.file) });
        } catch (e) { teated.push('Dokumendipaketti ei saanud alla laadida (' + Hget.netMsg(e) + ') – lisa failid käsitsi.'); }
        finally { fs.rmSync(tmp, { recursive: true, force: true }); }
      }
    }
    if (!files.length && !info.nimi) return send(res, 400, { error: 'Lisa hanke link (või kiri lingiga) või dokumendid.' });
    let S;
    try {
      const docs = hange.readDocs(files);
      S = hange.summarize({ info: Object.assign({ nimi: String(b.nimi || '') }, info), docs, paring: kiri });
      if (st.ai_key && st.ai_on && b.ai !== false) {
        S.ai = await aiOverview({ key: st.ai_key, model: st.ai_model, S, docs, Y: hangeYears(S), cacheDir: path.join(DATA_DIR, 'hange-ai') });
        if (!S.ai.ok) teated.push('Tehisaru ülevaadet ei saanud (' + S.ai.error + ') – ülevaade on koostatud reeglite järgi.');
      } else teated.push(st.ai_key && st.ai_on ? 'Tehisaru jäeti välja – ülevaade on koostatud reeglite järgi.' : 'Tehisaru pole seadetes sisse lülitatud – ülevaade on koostatud reeglite järgi (tekstid lühendamata, tõlgendused puuduvad). Täpse ülevaate jaoks lülita sisse Seaded → Tehisaru.');
    } catch (e) { return send(res, 500, { error: 'Dokumentide lugemine ebaõnnestus: ' + e.message }); }
    S.teated = teated;
    const aiState = S.ai ? (S.ai.ok ? (S.ai.osaline ? 'osaline' : 'ok') : 'viga') : 'valjas';
    res.setHeader('X-RPE-AI', aiState);
    A('Hanke ülevaade', `${info.viitenumber || ''} ${info.nimi || S.docs.length + ' faili'}`.trim());
    if (b.fmt === 'vaade') { const V = require('./lib/hange-view'); const M = V.build(S); return send(res, 200, { mudel: M, tekst: V.toText(M), aiOlek: aiState, failid: S.docs.map(d => d.name), link: info.link || link || '' }); }
    if (b.fmt === 'json') { const o = Object.assign({}, S); delete o.allText; return send(res, 200, o); }
    const xl = b.fmt === 'xlsx';
    const fn = ('Hanke_ulevaade_' + (info.viitenumber || '') + '_' + (info.nimi || '')).replace(/[^\w.\- äöüõÄÖÜÕšžŠŽ]+/g, '_').slice(0, 90).replace(/[\s_.,-]+$/, '') + (xl ? '.xlsx' : '.pdf');
    let out; try { out = xl ? hangeExcel(S) : hange.hangePdf(S); } catch (e) { return send(res, 500, { error: (xl ? 'Exceli' : 'PDF-i') + ' koostamine ebaõnnestus: ' + e.message }); }
    res.setHeader('Content-Disposition', `attachment; filename="${fn.replace(/[^\w.\-]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fn)}`);
    return send(res, 200, out, xl ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
  }

  if (parts[0] === 'mina' && method === 'PUT') {
    const b = await readBody(req); const ch = {};
    if (b.nimi !== undefined) ch.nimi = b.nimi;
    if (b.email !== undefined && String(b.email).trim().toLowerCase() !== me.email) { if (!users.checkPw(b.oldPassword, me.pw)) return send(res, 403, { error: 'E-posti muutmiseks sisesta praegune parool' }); ch.email = b.email; }
    if (b.newPassword) { if (!users.checkPw(b.oldPassword, me.pw)) return send(res, 403, { error: 'Praegune parool on vale' }); ch.password = b.newPassword; }
    const u = users.update(me.id, ch); if (ch.password) users.logoutUser(me.id, tok);
    if (ch.email || ch.password) A('Oma konto muudetud', [ch.email ? 'e-post → ' + u.email : '', ch.password ? 'parool' : ''].filter(Boolean).join(', '));
    return send(res, 200, { kasutaja: users.pub(u) });
  }
  if (parts[0] === 'kasutajad') {
    if (!isAdmin) return adminOnly();
    const id = parts[1];
    if (!id && method === 'GET') return send(res, 200, users.staff());
    function prepareCategory(body) {
      const previous = id && users.byId(id)?.profiil?.kategooria;
      const next = body.profiil?.kategooria;
      if (next === undefined || next === previous) return () => {};
      const target = too.load().tehnika.find(t=>t.id===next);
      if (next && !target) throw Object.assign(new Error('Kategooriat ei leitud'),{code:400});
      if (target?.tootajad?.length>=30 && !target.tootajad.includes(id)) throw Object.assign(new Error('Kategoorias on juba 30 töötajat'),{code:400});
      return uid => too.update(data=>{
        for (const t of data.tehnika) {
          if (t.id===previous) t.tootajad=(t.tootajad||[]).filter(u=>u!==uid);
          if (t.id===next) t.tootajad=[...new Set([...(t.tootajad||[]),uid])];
        }
        return true;
      });
    }
    if (!id && method === 'POST') {
      const b = await readBody(req);
      if (b.kutse && !users.validEmail(String(b.email || '').trim())) return send(res, 400, { error: 'Kutse saatmiseks sisesta e-posti aadress' });
      const applyCategory = prepareCategory(b);
      const u = users.create({ profiil:b.profiil, nimi: b.nimi, email: b.email, kasutajanimi: b.kasutajanimi, toosoit: b.toosoit, roll: b.profiil ? 'kasutaja' : b.roll, password: b.password || null, oigused: Array.isArray(b.oigused) ? b.oigused : undefined, linnapiirkonnad: cityAreas(b.linnapiirkonnad) });
      applyCategory(u.id);
      let kiri = null;
      if (b.kutse) { try { await mailResetLink(req, u, true, true); kiri = 'saadetud'; } catch (e) { kiri = 'Kutse saatmine ebaõnnestus: ' + e.message; } }
      A('Kasutaja lisatud', `${u.nimi} <${u.email}> ${u.roll}${b.kutse ? ', kutse ' + kiri : ''}`);
      return send(res, 201, { kasutaja: users.pub(u), kiri });
    }
    if (id && !/^[a-f0-9]{12}$/.test(id)) return send(res, 400, { error: 'Vigane id' });
    if (id && parts[2] === 'kutse' && method === 'POST') {
      const u = users.byId(id); if (!u) return send(res, 404, { error: 'Ei leitud' });
      A('Kutse/taastamislink saadetud', u.email);
      try { await mailResetLink(req, u, !u.pw, true); } catch (e) { return send(res, 502, { error: 'Kirja saatmine ebaõnnestus: ' + e.message }); }
      return send(res, 200, { ok: true });
    }
    if (id && method === 'PUT') {
      const b = await readBody(req);
      if (id === me.id && (b.roll === 'kasutaja' || b.aktiivne === false)) return send(res, 400, { error: 'Enda admini õigusi ega kontot ei saa siin eemaldada' });
      const applyCategory = prepareCategory(b);
      const u = users.update(id, { profiil:b.profiil, nimi: b.nimi, email: b.email, kasutajanimi: b.kasutajanimi, toosoit: b.toosoit, roll: b.roll, aktiivne: b.aktiivne, password: b.password || undefined, oigused: Array.isArray(b.oigused) ? b.oigused : undefined, linnapiirkonnad: cityAreas(b.linnapiirkonnad) });
      applyCategory(u.id);
      A('Kasutajat muudeti', `${u.nimi} <${u.email}>: ` + ['nimi', 'email', 'roll', 'aktiivne', 'oigused'].filter(k => b[k] !== undefined).map(k => k + '=' + (Array.isArray(b[k]) ? b[k].join('+') : b[k])).join(', ') + (b.password ? ' parool' : ''));
      return send(res, 200, { kasutaja: users.pub(u) });
    }
    if (id && method === 'DELETE') { if (id === me.id) return send(res, 400, { error: 'Iseennast ei saa kustutada' }); const du = users.byId(id); users.remove(id); A('Kasutaja kustutatud', du ? du.email : id); return send(res, 200, { ok: true }); }
  }
  if (parts[0] === 'haldus' && method === 'GET') {
    if (!isAdmin) return adminOnly();
    const st = readJSON(SETTINGS_FILE, {}); const ul = users.list();
    const last = auditRead('Varukoopia alla laaditud', 1)[0];
    const fails = auditRead('Sisselogimine ebaõnnestus', 200).filter(r => Date.now() - new Date(r.t) < 7 * 864e5).length;
    const ah = auto.haldus(); const bkT = [last ? last.t : null, ah.autoVarukoopia.ok !== false ? ah.autoVarukoopia.t : null].filter(Boolean).sort().pop() || null;
    return send(res, 200, Object.assign({ versioon: require('./package.json').version, port: currentPort, pakett: PAKETT, kasutajaid: ul.length, admine: ul.filter(u => u.roll === 'admin').length, ootel: ul.filter(u => u.paroolita).length,
      smtp: !!(st.smtp_host && (st.smtp_from || st.smtp_user)), app_url: st.app_url || '', ai: !!(st.ai_key && st.ai_on), varukoopia: bkT, valesid7: fails, pakkumisi: idx.count() }, ah));
  }
  if (parts[0] === 'smtp-test' && method === 'POST') {
    if (!isAdmin) return adminOnly();
    const b = await readBody(req);
    try { await sendMail(smtpCfg(), { to: b.to || me.email, subject: 'RPE Haldus – testkiri', text: 'E-posti saatmine töötab.\n\nRPE Haldus' }); }
    catch (e) { return send(res, 502, { error: e.message }); }
    return send(res, 200, { ok: true });
  }

  if (parts[0] === 'seaded') {
    if (method === 'GET') return send(res, 200, publicSettings(isAdmin));
    if (method === 'PUT') {
      if (!isAdmin) return adminOnly();
      const b = await readBody(req); const s = readJSON(SETTINGS_FILE, {});
      for (const k of ['firma', 'allkiri', 'km', 'kehtivus', 'tingimused', 'baas', 'ei_sisalda', 'domeen', 'ai_on', 'ai_model', 'smtp_host', 'smtp_port', 'smtp_secure', 'smtp_user', 'smtp_from', 'smtp_selfsigned', 'app_url']) if (k in b) s[k] = b[k];
      if (s.tingimused && !/^https?:\/\//i.test(String(s.tingimused))) return send(res, 400, { error: 'Tingimuste link peab algama http:// või https://' });
      if (s.app_url && !/^https?:\/\//i.test(String(s.app_url))) return send(res, 400, { error: 'Rakenduse aadress peab algama http:// või https://' });
      if (typeof b.ai_key === 'string' && b.ai_key.trim()) s.ai_key = b.ai_key.trim();
      if (b.ai_key_remove) delete s.ai_key;
      if (typeof b.smtp_pass === 'string' && b.smtp_pass) s.smtp_pass = b.smtp_pass;
      if (b.smtp_pass_remove) delete s.smtp_pass;
      writeJSON(SETTINGS_FILE, s);
      A('Seaded muudetud', Object.keys(b).filter(k => !/pass|key/.test(k) || b[k]).map(k => /pass|key/.test(k) ? k + ' (salajane)' : k).join(', '));
      return send(res, 200, publicSettings(true));
    }
  }
  // ---------- tööajad (ainult admin) ----------
  if (parts[0] === 'tooajad') {
    if (!isAdmin && method !== 'GET') return adminOnly();
    fs.mkdirSync(TT_DIR, { recursive: true });
    if (parts[1] === 'reeglid' || parts[1] === 'telegram') return tooajad.handle(parts, { method, readBody: () => readBody(req), send: (c, b) => send(res, c, b), isAdmin, A });
    const monthFile = k => path.join(TT_DIR, k + '.json');
    const validMonth = k => /^\d{4}-\d{2}$/.test(k);
    const months = () => fs.readdirSync(TT_DIR).filter(f => /^\d{4}-\d{2}\.json$/.test(f)).map(f => f.slice(0, 7)).sort().reverse();
    const aliases = () => readJSON(TT_ALIAS, { aliases: {} }).aliases || {};
    const newId = () => crypto.randomBytes(5).toString('hex');
    if (parts[1] === 'import' && method === 'POST') {
      const b = await readBody(req);
      const files = (Array.isArray(b.files) ? b.files : []).slice(0, 40).filter(f => f && f.data);
      if (!files.length) return send(res, 400, { error: 'Faile pole' });
      let chats; try { chats = worktime.readExports(files.map(f => ({ name: String(f.name || '').slice(0, 200), data: f.data, group: f.group ? String(f.group).slice(0, 80) : '' }))); }
      catch (e) { return send(res, 400, { error: 'Faili ei saanud lugeda: ' + e.message }); }
      // Toorandmetes hoitakse vestluse nime; nimeseosed rakendatakse kuvamisel (nii saab seoseid hiljem muuta)
      const shifts = worktime.buildShifts(chats, { aliases: {}, rules: tooajad.rules(), foremanAliases: aliases() });
      // Iga grupi kohta asendatakse ainult tema vestluse ajavahemikku jäävad automaatsed kirjed
      const span = new Map(); for (const c of chats) if (c.span) { const o = span.get(c.group); span.set(c.group, o ? [o[0] < c.span[0] ? o[0] : c.span[0], o[1] > c.span[1] ? o[1] : c.span[1]] : c.span); }
      const inSpan = e => { const sp = span.get(e.group); return sp && e.date >= sp[0] && e.date <= sp[1]; };
      const months = new Set(shifts.map(s => s.date.slice(0, 7)));
      for (const sp of span.values()) { let [y, m] = sp[0].slice(0, 7).split('-').map(Number); const [y2, m2] = sp[1].slice(0, 7).split('-').map(Number); while (y < y2 || (y === y2 && m <= m2)) { months.add(`${y}-${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; y++; } if (months.size > 60) break; } }
      const summary = [];
      for (const k of months) {
        const list = shifts.filter(s => s.date.slice(0, 7) === k);
        const cur = readJSON(monthFile(k), { kuu: k, kirjed: [], failid: [] });
        // käsitsi muudetud kirjed jäävad alles ja nende automaatset vastet uuesti ei lisata
        const manualKeys = new Set(cur.kirjed.filter(e => e.manual && e.origKey).map(e => e.origKey));
        // Telegrami boti read jäävad alles; sama vahetust (inimene, päev, algus, lõpp) teist korda ei lisata
        const keep = cur.kirjed.filter(e => e.manual || e.allikas === 'telegram' || e.allikas === 'kaart' || !inSpan(e));
        const keptKeys = new Set(keep.filter(e => !e.manual && e.key).map(e => e.key));
        const al0 = aliases(), tgDup = new Set(keep.filter(e => e.allikas === 'telegram' || e.allikas === 'kaart').map(e => tooajad.dupKey(e, al0)));
        const add = list.filter(e => !manualKeys.has(e.key) && !keptKeys.has(e.key) && !tgDup.has(tooajad.dupKey(e, al0))).map(e => Object.assign({ id: newId() }, e));
        if (!add.length && keep.length === cur.kirjed.length) continue;
        cur.kirjed = keep.concat(add);
        cur.failid = [...new Set((cur.failid || []).concat(files.map(f => String(f.name).slice(0, 200))))].slice(-200);
        cur.imporditud = new Date().toISOString(); cur.importija = me.nimi; cur.ver = (cur.ver || 0) + 1;
        A('Tööajad imporditud', `${k}: ${add.length} vahetust (${chats.map(c => c.group).join(', ')})`);
        writeJSON(monthFile(k), cur); summary.push({ kuu: k, kirjeid: add.length, hoiatusi: add.filter(e => e.warn).length });
      }
      return send(res, 200, { grupid: chats.map(c => ({ grupp: c.group, fail: c.file, sonumeid: c.messages.length })), kuud: summary.sort((x, y) => y.kuu.localeCompare(x.kuu)), vahetusi: shifts.length });
    }
    if (parts[1] === 'tootajad') {
      if (method === 'GET') return send(res, 200, { aliases: aliases() });
      if (method === 'PUT') { const b = await readBody(req); const a = {}; for (const [k, v] of Object.entries(b.aliases || {})) if (k.trim()) a[k.trim().slice(0, 80)] = String(v).trim().slice(0, 80); writeJSON(TT_ALIAS, { aliases: a }); A('Tööaegade nimeseosed muudetud', Object.keys(a).length + ' seost'); return send(res, 200, { aliases: a }); }
    }
    const k = parts[1];
    if (!k && method === 'GET') return send(res, 200, { kuud: [...new Set(months().concat(tooajad.telegram.monthsWithData()))].sort().reverse() });
    if (k && !validMonth(k)) return send(res, 400, { error: 'Vigane kuu' });
    if (k && !parts[2] && method === 'GET') {
      try { tooajad.syncMonth(k); } catch (e) { console.error('Telegram → tööajad:', e.message); }
      const cur = readJSON(monthFile(k), { kuu: k, kirjed: [], failid: [] });
      // nimeseosed rakendatakse kuvamisel: worker = kuvatav nimi, raw = nimi vestluses; „-“ peidetakse (aga ei kustutata)
      const al = aliases(); cur.ver = cur.ver || 0; cur.tgSeq = cur.tgSeq || 0; delete cur.tgPois;
      cur.kirjed = cur.kirjed.map(e => { const raw = e.raw || e.worker; const a = al[raw]; return Object.assign({}, e, { raw, worker: a && a !== '-' ? a : raw, peidetud: a === '-' || undefined }); });
      return send(res, 200, cur);
    }
    if (k && !parts[2] && method === 'PUT') {
      const b = await readBody(req); const cur = readJSON(monthFile(k), { kuu: k, kirjed: [], failid: [] });
      if (b.ver !== undefined && +b.ver !== (cur.ver || 0)) return send(res, 409, { error: 'Kuu andmeid on vahepeal muudetud (uus import või teine kasutaja). Lae leht uuesti.' });
      const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
      const al = aliases(); const oldList = cur.kirjed; const old = new Map(cur.kirjed.map(e => [e.id, e]));
      cur.kirjed = (Array.isArray(b.kirjed) ? b.kirjed : []).filter(e => e && typeof e === 'object').slice(0, 5000).map(e => {
        const o = old.get(e.id) || {};
        const shown = String(e.worker || '').slice(0, 80), raw = o.raw || o.worker;
        // kui nime ei muudetud (kuvatav nimi = seose tulemus), hoitakse vestluse nimi alles
        const worker = raw && (shown === raw || shown === al[raw]) ? raw : shown;
        const date = /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : k + '-01';
        const start = /^\d{2}:\d{2}$/.test(e.start) ? e.start : '', end = /^\d{2}:\d{2}$/.test(e.end) ? e.end : '';
        const n = { id: o.id || newId(), worker, group: String(e.group || '').slice(0, 80), date, start, end,
          endDate: end ? (start && end <= start ? new Date(Date.parse(date + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10) : date) : '',
          hours: Math.max(0, Math.min(48, num(e.hours))), src: Array.isArray(o.src) ? o.src : [], warn: String(e.warn || '').slice(0, 200), manual: !!e.manual, markus: String(e.markus || '').slice(0, 200) };
        if (o.key) n.key = o.key;
        if (n.manual) n.origKey = o.origKey || o.key;
        if (o.allikas) n.allikas = o.allikas;
        if (o.tgAt) n.tgAt = o.tgAt;
        if (o.allikas === 'kaart') {
          for (const field of ['tootajaId', 'loikId', 'pausid', 'soiduaeg', 'gpsAlgus', 'gpsLopp', 'tulemus']) n[field] = o[field];
          if (['date', 'start', 'end', 'hours', 'group'].some(field => n[field] !== o[field])) A('Kaardivahetus parandatud', `${o.id} · ${o.date} ${o.start}–${o.end} ${o.hours} h → ${n.date} ${n.start}–${n.end} ${n.hours} h`);
          if (n.date === o.date && n.start === o.start && n.end === o.end) n.endDate = o.endDate;
        }
        const lu = num(e.louna); if (lu > 0 && lu <= 2) n.louna = lu;
        return n;
      });
      const kept = new Set(cur.kirjed.map(e => e.id));
      for (const e of oldList) if (e.allikas === 'kaart' && !kept.has(e.id)) A('Kaardivahetus kustutatud', `${e.id} · ${e.date} · ${e.worker}`);
      cur.kirjed = tooajad.keepTelegramOnPut(oldList, cur.kirjed, cur, b.tgSeq);
      cur.muudetud = new Date().toISOString(); cur.muutja = me.nimi; cur.ver = (cur.ver || 0) + 1;
      writeJSON(monthFile(k), cur); A('Tööaegu muudeti', k + ', ' + cur.kirjed.length + ' rida'); return send(res, 200, { ok: true, ver: cur.ver });
    }
    if (k && !parts[2] && method === 'DELETE') { try { fs.renameSync(monthFile(k), monthFile(k) + '.kustutatud-' + Date.now()); A('Tööaegade kuu kustutatud', k); } catch (e) { /* */ } return send(res, 200, { ok: true }); }
    if (k && parts[2] === 'xlsx' && method === 'GET') {
      const filter = new URL(req.url, 'http://x').searchParams;
      const from = filter.get('algus'), through = filter.get('lopp'), worker = filter.get('tootaja');
      const validDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
      if ((from && !validDay(from)) || (through && !validDay(through)) || (from && through && from > through)) return send(res, 400, { error: 'Vali kehtiv Exceli ajavahemik' });
      const first = from?.slice(0, 7) || k, last = through?.slice(0, 7) || k;
      if (first > last) return send(res, 400, { error: 'Vali mõlemad kuupäevad üle mitme kuu eksportimiseks' });
      const [y, m] = first.split('-').map(Number), [lastYear, lastMonth] = last.split('-').map(Number);
      const count = (lastYear - y) * 12 + lastMonth - m + 1;
      if (count > 24) return send(res, 400, { error: 'Exceli ajavahemik võib olla kuni 24 kuud' });
      const al = aliases();
      const entries = Array.from({ length: count }, (_, i) => {
        const month = `${y + Math.floor((m - 1 + i) / 12)}-${String((m - 1 + i) % 12 + 1).padStart(2, '0')}`;
        try { tooajad.syncMonth(month); } catch (e) { console.error('Telegram → tööajad:', e.message); }
        return readJSON(monthFile(month), { kirjed: [] }).kirjed;
      }).flat();
      const list = entries.filter(e => al[e.worker] !== '-' && (!from || e.date >= from) && (!through || e.date <= through) && (!worker || (al[e.worker] || e.worker) === worker))
        .map(e => al[e.worker] ? { ...e, worker: al[e.worker] } : e)
        .sort((a, b) => a.worker.localeCompare(b.worker) || a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)));
      const workers = [...new Set(list.map(e => e.worker))], groups = [...new Set(list.map(e => e.group))].sort();
      const sum = (w, g) => Math.round(list.filter(e => e.worker === w && (!g || e.group === g)).reduce((t, e) => t + (+e.hours || 0), 0) * 100) / 100;
      const summary = [['Töötaja', ...groups, 'Kokku, h', 'Päevi', 'Hoiatusi']].concat(workers.map(w => [w, ...groups.map(g => sum(w, g) || ''), sum(w), new Set(list.filter(e => e.worker === w && e.hours > 0).map(e => e.date)).size, list.filter(e => e.worker === w && e.warn).length || '']));
      const colSum = i => { const c = colName(i + 1); return { f: `SUM(${c}2:${c}${workers.length + 1})`, v: Math.round(workers.reduce((t, w) => t + (+summary[workers.indexOf(w) + 1][i + 1] || 0), 0) * 100) / 100 }; };
      summary.push(['KOKKU', ...groups.map((g, i) => colSum(i)), colSum(groups.length)]);
      const fh = v => String(Math.round(v * 100) / 100).replace('.', ',');
      const rows = [['Töötaja', 'Objekt (grupp)', 'Kuupäev', 'Algus', 'Lõpp', 'Tunnid', 'Pausid (h)', 'Mahaarvatud sõit (h)', 'Hoiatus / märkus', 'Sõnum', 'Allikas']].concat(list.map(e => [e.worker, e.group, e.date.split('-').reverse().join('.'), e.start, e.end + (e.endDate && e.endDate !== e.date ? ' (+1)' : ''), +e.hours || 0, e.pausid ?? '', e.soiduaeg ?? '', [e.warn, e.markus, e.louna ? `lõuna −${fh(e.louna)} h` : '', e.manual ? 'käsitsi' : ''].filter(Boolean).join('; '), (e.src || []).join(' | '), e.allikas === 'kaart' ? 'Kaart' : e.allikas === 'telegram' ? 'Telegram' : (e.src || []).length ? 'WhatsApp' : 'käsitsi']));
      const nf = {}; for (let i = 1; i <= groups.length + 1; i++) nf[i] = 1;
      const groupedHours = (label, period) => {
        const groups = new Map();
        for (const e of list.filter(item => validDay(item.date))) {
          const start = period(e.date), key = JSON.stringify([e.worker, start]);
          const row = groups.get(key) || [e.worker, start, 0, 0];
          row[2] += +e.hours || 0;
          row[3] += +e.pausid || 0;
          groups.set(key, row);
        }
        return [['Töötaja', label, 'Töötunnid', 'Pausid (h)'], ...[...groups.values()].map(([name, start, work, pause]) => [name, start, Math.round(work * 100) / 100, Math.round(pause * 100) / 100])];
      };
      const monday = date => {
        const ms = Date.parse(date), offset = (new Date(ms).getUTCDay() + 6) % 7;
        return new Date(ms - offset * 86400000).toISOString().slice(0, 10);
      };
      const out = writeXlsx([
        { name: 'Kokkuvõte ' + k, rows: summary, widths: [22, ...groups.map(() => 14), 12, 8, 10], numFmt: nf, bold: [summary.length - 1] },
        { name: 'Nädalad', rows: groupedHours('Nädala algus', monday), widths: [22, 16, 14, 14], numFmt: { 2: 1, 3: 1 } },
        { name: 'Kuud', rows: groupedHours('Kuu', date => date.slice(0, 7)), widths: [22, 16, 14, 14], numFmt: { 2: 1, 3: 1 } },
        { name: 'Vahetused', rows, widths: [20, 18, 12, 8, 10, 8, 10, 14, 40, 70, 11], numFmt: { 5: 1, 6: 1, 7: 1 } }]);
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="Tooajad_${k}.xlsx"`, 'Cache-Control': 'no-store' });
      return res.end(out);
    }
  }
  // Ainult admin: hinnakirja, põhja, pordi ja tehisaru muutmine, varukoopia, serveri logi
  if (!isAdmin && ((parts[0] === 'hinnakiri' && method !== 'GET') || (parts[0] === 'mall' && method !== 'GET') || (parts[0] === 'port' && method !== 'GET') || parts[0] === 'ai-test' || parts[0] === 'ai-seadista' || parts[0] === 'ai-mudelid' || parts[0] === 'varukoopia' || (parts[0] === 'logi' && parts[1] === 'server'))) return adminOnly();
  // Märkide hinnapakkumine RPE Exceli põhjal
  // AutoCADi DATAEXTRACTION (CSV/Excel) → märkide tabel; plokk → tähis seosed jäävad meelde
  // Märgiloend + tehisaru: skaneeritud skeem või pildina märgid (PDF, PNG, JPG) → märkide loend kontrollimiseks
  if (parts[0] === 'margid' && parts[1] === 'tehisaru' && method === 'POST') {
    const st = readJSON(SETTINGS_FILE, {});
    if (!st.ai_key || !st.ai_on) return send(res, 400, { error: 'Tehisaru pole seadistatud – admin saab selle sisse lülitada: Seaded → Tehisaru.' });
    const b = await readBody(req); const buf = Buffer.from(String(b.data || ''), 'base64'); const nm = String(b.name || 'skeem').slice(0, 200);
    if (buf.length < 100) return send(res, 400, { error: 'Fail on tühi.' });
    signs.setUserFile(path.join(DATA_DIR, 'margikataloog.json'));
    let r; try { r = await require('./lib/ai-margid').aiReadSigns({ key: st.ai_key, model: st.ai_model, buf, name: nm }); } catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
    A('Märgid loetud tehisaruga', `${nm}: ${r.ok ? r.rows.length + ' rida, ' + r.rows.reduce((t, x) => t + x.count, 0) + ' märki' : 'viga – ' + r.error}`);
    if (!r.ok) return send(res, 502, { error: 'Tehisaru: ' + r.error });
    return send(res, 200, { rows: r.rows, markus: r.markus || '', ms: r.ms, kataloog: signs.catalogList() });
  }
  if (parts[0] === 'margid' && parts[1] === 'plokid' && method === 'POST') {
    const b = await readBody(req); const buf = Buffer.from(String(b.data || ''), 'base64');
    signs.setUserFile(path.join(DATA_DIR, 'margikataloog.json'));
    const mapping = readJSON(path.join(DATA_DIR, 'plokid.json'), {});
    const nm = String(b.name || '');
    if (cad.isDwg(buf, nm)) {
      // DWG loetakse otse; kui ei õnnestu (2007 vorming, kahjustatud või krüpteeritud fail), eelvaade ja selge põhjus
      try { const r = cad.countDwg(buf, nm, mapping); delete r.tekstid; return send(res, 200, Object.assign(r, { kataloog: signs.catalogList() })); }
      catch (e) { const i = cad.dwgInfo(buf); const why = e instanceof cad.DwgError ? e.message : 'DWG-faili ei õnnestunud lugeda (' + e.message + ').'; return send(res, 200, { error: `DWG-fail (${i.versioon}): ${why}`, dwg: true, versioon: i.versioon, juhis: e instanceof cad.DwgError && e.code === 'version' ? why : why + ' ' + i.juhis, eelvaade: i.eelvaade || null }); }
    }
    if (cad.isDxf(buf, nm)) { try { const r = cad.countDxf(buf, nm, mapping); delete r.tekstid; return send(res, 200, Object.assign(r, { kataloog: signs.catalogList() })); } catch (e) { return send(res, 400, { error: 'DXF-i lugemine ebaõnnestus: ' + e.message }); } }
    try { const r = countBlocks(buf, nm, mapping); return send(res, 200, Object.assign(r, { kataloog: signs.catalogList(), allikas: 'plokid' })); }
    catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (parts[0] === 'margid' && parts[1] === 'plokk' && method === 'PUT') {
    const b = await readBody(req); const nimi = String(b.nimi || '').trim().slice(0, 200); let kood = String(b.kood || '').trim().toLowerCase();
    if (!nimi) return send(res, 400, { error: 'Ploki nimi puudub' });
    if (kood !== '-' && kood !== '' && !signs.isCode(kood)) return send(res, 400, { error: 'Vigane tähis (nt 351, 537ak, 891b) või „-“ kui see pole märk' });
    const f = path.join(DATA_DIR, 'plokid.json'); const m = readJSON(f, {});
    if (kood === '') delete m[nimi]; else m[nimi] = kood;
    writeJSON(f, m); return send(res, 200, { ok: true });
  }
  // Märgikataloogi täiendamine: kasutaja antud nimi tundmatule tähisele jääb meelde
  if (parts[0] === 'margid' && parts[1] === 'kataloog' && method === 'PUT') {
    const b = await readBody(req); const kood = String(b.kood || '').trim().toLowerCase(), nimi = String(b.nimi || '').trim().slice(0, 120);
    if (!signs.isCode(kood) || !nimi) return send(res, 400, { error: 'Vigane tähis või nimi' });
    const f = path.join(DATA_DIR, 'margikataloog.json'); const list = readJSON(f, []).filter(x => String(x.kood).toLowerCase() !== kood);
    list.push({ kood, nimi, info: String(b.info || '').slice(0, 300) }); writeJSON(f, list);
    signs.setUserFile(f); return send(res, 200, { ok: true });
  }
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
      kood: String(i.kood || '').slice(0, 20), variant: String(i.variant || '').slice(0, 10), teenus: String(i.teenus || '').slice(0, 200), mood: String(i.mood || '').slice(0, 30), materjal: String(i.materjal || '').slice(0, 30),
      kogus: Math.max(0, num(i.kogus)), hind: Math.max(0, Math.round(num(i.hind) * 100) / 100) })).filter(i => i.kogus > 0 && (i.kood || i.teenus));
    if (!items.length) return send(res, 400, { error: 'Pakkumises pole ühtegi rida (kogus > 0).' });
    const m = b.meta && typeof b.meta === 'object' ? b.meta : {};
    const meta = { nr: String(m.nr || '').slice(0, 30), klient: String(m.klient || '').slice(0, 120), regkood: String(m.regkood || '').slice(0, 30), kontakt: String(m.kontakt || '').slice(0, 120), kuupaev: String(m.kuupaev || '').slice(0, 20), objekt: String(m.objekt || '').slice(0, 250), km: m.km === undefined ? undefined : num(m.km) };
    let out; try { out = buildQuote(quoteTemplate(), items, meta); } catch (e) { return send(res, 500, { error: 'Exceli põhja täitmine ebaõnnestus: ' + e.message }); }
    // Jäta hinnad ja number meelde
    const mem = readJSON(MARGI_HINNAD, { koodid: {}, lisad: null });
    for (const i of items) if (i.kood) mem.koodid[(i.kood + (i.variant ? '|' + i.variant : '')).toLowerCase()] = { teenus: i.teenus, mood: i.mood, materjal: i.materjal, hind: i.hind };
    if (Array.isArray(b.lisad)) mem.lisad = b.lisad.slice(0, 50).map(l => ({ teenus: String(l.teenus || '').slice(0, 200), mood: String(l.mood || '').slice(0, 30), materjal: String(l.materjal || '').slice(0, 30), hind: num(l.hind) }));
    writeJSON(MARGI_HINNAD, mem);
    if (/^\d+$/.test(meta.nr)) { const st = readJSON(SETTINGS_FILE, {}); st.margi_nr = meta.nr; writeJSON(SETTINGS_FILE, st); }
    const fname = ('Hinnapakkumine_' + (meta.nr || '') + (meta.objekt ? '_' + meta.objekt : '')).replace(/[^\w.\- äöüõÄÖÜÕšžŠŽ]+/g, '_').slice(0, 80) + '.xlsx';
    A('Märkide hinnapakkumine (Excel)', `${meta.nr || ''} ${meta.objekt || ''}, ${items.length} rida`);
    res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`, 'Cache-Control': 'no-store' });
    return res.end(out);
  }
  if (parts[0] === 'mall') {
    const f = path.join(MALL_DIR, 'hinnapakkumine.xlsx');
    if (method === 'GET') { const buf = quoteTemplate(); res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="hinnapakkumine_mall.xlsx"' }); return res.end(buf); }
    if (method === 'PUT') {
      const b = await readBody(req); const buf = Buffer.from(String(b.data || ''), 'base64');
      try { buildQuote(buf, [{ kood: '351', teenus: 'test', kogus: 1, hind: 1 }], {}); } catch (e) { return send(res, 400, { error: 'See fail ei sobi põhjaks: ' + e.message }); }
      fs.mkdirSync(MALL_DIR, { recursive: true }); fs.writeFileSync(f, buf); A('Exceli põhi vahetatud'); return send(res, 200, { ok: true });
    }
    if (method === 'DELETE') { try { fs.unlinkSync(f); } catch (e) { /* polnud */ } A('Exceli põhi taastatud vaikimisi'); return send(res, 200, { ok: true }); }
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
      fs.renameSync(src, offerFile(o.id)); idx.restore(parts[1], o); A('Pakkumine taastatud', o.nr + ' ' + (o.nm || '')); return send(res, 200, { ok: true, id: o.id });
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
    return send(res, 200, { rows: r.rows, total: r.total, legend: r.legendLabels, other: r.otherSizeLabels, check: r.check.slice(0, 200), pildid: (r.unlabeledImages || []).length, postid: r.posts || 0, postidelMarke: r.signsOnPosts || 0, pages: r.pages, kataloog: signs.catalogList() });
  }
  if (parts[0] === 'parsi' && method === 'POST') {
    const b = await readBody(req);
    const st = readJSON(SETTINGS_FILE, {});
    const prices = readJSON(PRICES_FILE, []);
    const etapid = []; const t0 = Date.now();
    const step = (etapp, fn) => { const t = Date.now(); try { const r = fn(); etapid.push({ etapp, ok: true, ms: Date.now() - t }); return r; } catch (e) { etapid.push({ etapp, ok: false, ms: Date.now() - t, viga: e.message }); console.error('[parsi]', etapp, e); return null; } };
    const text = String(b.text || '');
    const ylevaade = hange.overviewRequest(text);
    const groups = step('E-kirja lahtilugemine', () => analyse(text, { ownDomain: st.domeen || 'rpe.ee' })) || [{ rh: '', found: ['E-kirja lugemine ebaõnnestus'], sentences: [], links: [], la: 'Töömaa tähistus' }];
    const files = [];
    // Sisendfailid; ZIP-manused (nt riigihanke dokumentide pakk) pakitakse lahti ja iga sobiv fail loetakse eraldi
    const READABLE = /\.(xlsx|xlsm|xls|docx|odt|ods|pdf|txt|md|csv|dxf|dwg|png|jpe?g|webp)$/i;
    const inputs = [];
    const maxInputBytes = 120e6;
    let inputBytes = 0;
    const addInput = (name, buf, depth = 0) => {
      if (inputs.length >= 40 || inputBytes + buf.length > maxInputBytes) {
        files.push({ name, kind: 'muu', bytes: buf.length, note: 'Manuste arvu või lahtipakitud mahu piir täis. Lisa oluline fail eraldi.' });
        return;
      }
      if (/\.zip$/i.test(name) && depth < 2) {
        const list = step('ZIP: ' + name, () => readZip(buf, n => {
          const base = n.split('/').pop();
          return !/(^|\/)__MACOSX\//.test(n) && !base.startsWith('.') && (READABLE.test(base) || (depth === 0 && /\.zip$/i.test(base)));
        }));
        if (list?.size) {
          inputBytes += buf.length;
          for (const [n, data] of list) {
            addInput(name.replace(/\.zip$/i, '') + '/' + n.split('/').pop(), data, depth + 1);
            if (inputs.length >= 40 || inputBytes >= maxInputBytes) break;
          }
          return;
        }
        files.push({ name, kind: 'muu', bytes: buf.length, note: list ? 'ZIP-ist ei leitud loetavaid dokumente.' : 'ZIP-faili ei saanud lahti pakkida.' });
        return;
      }
      inputBytes += buf.length;
      inputs.push({ name, buf });
    };
    for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, 20)) {
      if (f && typeof f === 'object') addInput(String(f.name || 'fail'), Buffer.from(String(f.data || ''), 'base64'));
    }
    // Kirja linkidest allalaaditud failid (b.lingid = töö id või 'auto'): sama lugemine mis manustel, sama fail ainult üks kord
    const LJ = b.lingid ? await lingid.forParse(String(b.lingid), { wait: b.lingidOota, text, audit: A }) : null;
    if (LJ) { const seen = new Set(inputs.map(x => crypto.createHash('sha1').update(x.buf).digest('hex'))); for (const x of LJ.inputs) { const h = crypto.createHash('sha1').update(x.buf).digest('hex'); if (!seen.has(h)) { seen.add(h); inputs.push(x); } } }
    for (const { name, buf, allikas } of inputs.slice(0, LJ ? 80 : 40)) {
      const ext = path.extname(name).toLowerCase();
      const r = { name, kind: 'muu', bytes: buf.length };
      if (allikas) r.allikas = allikas;
      const ole = buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0; // vana .xls/.doc või parooliga kaitstud Office'i fail
      r.aiBuf = buf; // tehisarule: lib/ai.js pakib PDF-i, pildi ja teksti ise (ka siis, kui siin lugemine ebaõnnestub)
      const okStep = step('Fail: ' + name, () => {
        if ((ext === '.xlsx' || ext === '.xlsm') && ole) r.note = 'Excel on parooliga kaitstud või tegelikult vanas .xls vormingus – ava Excelis ja salvesta .xlsx-ina (ilma paroolita).';
        else if (ext === '.xlsx' || ext === '.xlsm') {
          const k = parseKululoend(buf);
          if (k) { const fileId = crypto.randomBytes(8).toString('hex'); fs.writeFileSync(path.join(FILES_DIR, fileId + '.xlsx'), buf); Object.assign(r, { kind: 'kululoend', fileId, kl: k }); if (k.note) r.note = k.note; }
          else {
            // Pole kululoend (kollaseid ridu pole) → loe tekstina, et nõuded/kogused jõuaksid analüüsi
            const t = xlsxText(buf);
            if (t.replace(/\s/g, '').length >= 20) Object.assign(r, { kind: 'doc', doc: analyseDoc(t) });
            r.note = 'Exceli failist ei leitud kollaseid kululoendi ridu (päis nt „Kood | Nimetus | Ühik | Kogus | Ühikuhind“ ja kollane täide)' + (r.doc ? ' – loetud tekstina.' : '.');
          }
        } else if (ext === '.docx' && ole) r.note = 'Wordi fail on parooliga kaitstud või vanas .doc vormingus – salvesta .docx-ina.';
        else if (ext === '.docx') Object.assign(r, { kind: 'doc', doc: analyseDoc(docxText(buf)) });
        else if (ext === '.odt' || ext === '.ods') Object.assign(r, { kind: 'doc', doc: analyseDoc(odfText(buf)) });
        else if (ext === '.xls' && ole) Object.assign(r, { kind: 'doc', doc: analyseDoc(xlsText(buf)), note: 'Vana Exceli vorming (.xls) – loetud tekstina. Kollaste ridade hindade täitmiseks salvesta .xlsx-ina.' });
        else if (ext === '.pdf') {
          const drawing = /asendiplaan|märgiskeem|liikluskorralduse[-_ ]?skeem|ümbersõidu[-_ ]?skeem/i.test(name);
          const runs = drawing ? [] : null;
          const t = pdfText(buf, 300, runs);
          if (runs?.length) r.skeem = signs.countSigns(runs).rows.slice(0, 100).map(row => ({ code: row.code, count: row.count, variant: row.variant }));
          if (t.replace(/\s/g, '').length < 50) r.note = /\/Encrypt\b/.test(buf.slice(-4096).toString('latin1')) || /\/Encrypt\b/.test(buf.toString('latin1', 0, Math.min(buf.length, 2e6))) ? 'PDF on krüpteeritud (parooliga kaitstud) – teksti ei saa lugeda. Ava õige parooliga ja salvesta paroolita koopia.' : 'PDF-ist ei saanud teksti (tõenäoliselt skaneeritud pilt).';
          else Object.assign(r, { kind: 'doc', doc: analyseDoc(t) });
          r.pdfBase64 = buf.length < 25e6 ? buf.toString('base64') : null;
        } else if (['.txt', '.eml', '.md', '.csv'].includes(ext)) Object.assign(r, { kind: 'doc', doc: analyseDoc(decodeText(buf)) });
        else if (IMAGE_EXT.includes(ext)) Object.assign(r, { kind: 'pilt', note: st.ai_key && st.ai_on && b.ai !== false ? (buf.length > MAX_AI_IMAGE ? `Pilt on liiga suur tehisarule (${(buf.length / 1e6).toFixed(1)} MB, lubatud kuni ${MAX_AI_IMAGE / 1e6} MB) – vähenda pilti või salvesta PDF-ina.` : 'Pilt – loeb tehisaru.') : 'Pilti loeb ainult tehisaru (lülita see sisse: Seaded → Tehisaru).' });
        else if (ext === '.dxf' || ext === '.dwg') {
          try {
            const count = ext === '.dwg' ? cad.countDwg : cad.countDxf;
            const drawing = count(buf, name, readJSON(path.join(DATA_DIR, 'plokid.json'), {}));
            const marks = drawing.rows.slice(0, 100).map(row => ({ code: row.code, count: row.count, variant: row.variant }));
            Object.assign(r, { kind: 'doc', doc: analyseDoc(drawing.tekstid), skeem: marks,
              note: ext.slice(1).toUpperCase() + ' loeti. Tuvastatud tähiseid ' + drawing.total + ' tk. Kontrolli skeemi liiki ja koguseid enne märkide lisamist rendipakkumisse.' });
          } catch (e) {
            r.note = ext.slice(1).toUpperCase() + ': ' + e.message + ' Salvesta AutoCADis DXF- või PDF-koopia ja lisa see.';
          }
        }
        else r.note = ext === '.xls' ? 'Vana Exceli vorming (.xls) – ava Excelis ja salvesta .xlsx-ina, siis loen kollased read.' : ext === '.doc' ? 'Vana Wordi vorming (.doc) – salvesta .docx-ina.' : ext === '.odp' ? 'OpenDocumenti esitlust (.odp) ei loe – salvesta PDF-ina.' : 'Seda failitüüpi ei loe.';
        if (r.doc && r.kind === 'doc' && !r.note) r.note = `Loetud ${r.doc.text.length} märki teksti${r.doc.lk ? ', leitud liikluskorralduse peatükk' : ''}.`;
        return true;
      });
      if (!okStep) { r.kind = 'muu'; delete r.doc; delete r.kl; r.note = 'Faili ei saanud lugeda: ' + ((etapid[etapid.length - 1] || {}).viga || 'tundmatu viga'); }
      files.push(r);
    }
    if (String(b.extra || '').trim()) files.push({ name: 'Kleebitud tekst', kind: 'doc', doc: analyseDoc(String(b.extra)) });
    if (LJ) { lingid.noteParsed(LJ, files); const t = Date.now(); try { await lingid.applyToGroups(groups, LJ, { geo: b.kaugusTaustal ? null : W1.geo, baas: st.baas || SEED.settings.baas }); etapid.push({ etapp: 'Kirja lingid', ok: true, ms: Date.now() - t }); } catch (e) { etapid.push({ etapp: 'Kirja lingid', ok: false, ms: Date.now() - t, viga: e.message }); } }

    const attachDocuments = () => {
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
        if (!Array.isArray(g.etapid)) { const d = docs.find(x => Array.isArray(x.etapid) && x.etapid.length); if (d) g.etapid = d.etapid; }
        if (g.sulg) g.found = g.found.filter(f => !/sulgemise/.test(f));
      });
    };
    // Dokumendist loetud väärtused on ka tehisaru võrdluse lähtekohaks.
    attachDocuments();

    // Tehisaru
    let aiInfo = { kasutatud: false };
    if (st.ai_key && st.ai_on && b.ai !== false) {
      const a = await aiAnalyse({ key: st.ai_key, model: st.ai_model, text, files, prices, hints: groups }); // reeglite tulemus vihjeks: tehisaru kinnitab või parandab
      aiInfo = { kasutatud: true, ok: a.ok, viga: a.error, mudel: a.model || st.ai_model, ms: a.ms, tokenid: a.usage, vastus: a.raw, failid: a.files };
      etapid.push({ etapp: 'Tehisaru analüüs', ok: a.ok, ms: a.ms, viga: a.error });
      if (a.ok) step('Tehisaru tulemuse liitmine', () => mergeAi(groups, a.data, prices));
    }
    for (const f of files) { delete f.pdfBase64; delete f.aiBuf; }

    attachDocuments();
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
      sisend: { kirja_pikkus: text.length, kiri: maskSecrets(text).slice(0, 20000), lingid: LJ ? LJ.summary.lingid.map(l => ({ link: l.label || l.tyyp, tyyp: l.tyyp, olek: l.olek, teade: l.teade, faile: l.failid.filter(f => f.olek === 'olemas' && f.valitud).length })) : undefined, failid: files.map(f => ({ nimi: f.name, liik: f.kind, baite: f.bytes, markus: [f.note || '', ...(aiInfo.failid || []).filter(x => x.nimi === f.name).map(x => `Tehisarule: ${x.kuidas}${x.pohjus ? ' – ' + x.pohjus : ''}`)].filter(Boolean).join(' · '), tekst: f.doc ? f.doc.text.slice(0, 6000) : undefined, read: f.kl ? f.kl.rows : undefined })) },
      tulemus: groups.map(g => ({ rh: g.rh, nm: g.nm, kl: g.kl, ki: g.ki, email: g.email, tl: g.tl, dl: g.dl, ku: g.ku, sulg: g.sulg, la: g.la, puudu: g.found.filter(f => /^Ei leidnud/.test(f)), kysimused: g.kysimused, ai: g.ai }))
    });
    A('Päring analüüsitud', String(logId));
    return send(res, 200, { groups, files, logId, ai: { kasutatud: aiInfo.kasutatud, ok: aiInfo.ok, viga: aiInfo.viga, failid: aiInfo.failid }, lingid: LJ ? LJ.summary : null, lingidPakkumisele: LJ ? lingid.forOffer(LJ.summary) : null, ylevaade });
  }
  // „See päring loeti valesti“: testjuhtum (kiri + manuste tekst + kasutaja parandatud väljad) → DATA_DIR/tagasiside/<aeg>/
  if (parts[0] === 'tagasiside') {
    if (method === 'POST' && !parts[1]) {
      if (!can('pakkumised')) return noRight();
      const b = await readBody(req);
      // Redaktorist: kiri pakkumisest ja manuste tekst analüüsi logist (kui brauser ise ei saatnud)
      if (b.offerId && validId(String(b.offerId)) && fs.existsSync(offerFile(b.offerId))) {
        const o = readJSON(offerFile(b.offerId), {});
        if (!b.text) b.text = (o.allikas && o.allikas.kiri) || '';
        if (!b.logId && o.logId) b.logId = o.logId;
      }
      if ((!Array.isArray(b.files) || !b.files.length) && b.logId) { const l = log.get(String(b.logId)); if (l && l.sisend) { b.files = (l.sisend.failid || []).filter(f => f.tekst).map(f => ({ name: f.nimi, text: f.tekst })); if (!b.text) b.text = l.sisend.kiri || ''; } }
      try { const r = feedback.saveCase(DATA_DIR, b, me); A('Päringu tagasiside salvestatud', r.id + (b.anon ? ' (anonüümne)' : '')); return send(res, 201, { id: r.id, juhtum: r.case }); }
      catch (e) { return send(res, e.code || 500, { error: e.message }); }
    }
    if (!isAdmin) return adminOnly();
    if (method === 'GET' && !parts[1]) return send(res, 200, feedback.listCases(DATA_DIR));
    if (method === 'GET' && parts[1] === 'zip') {
      const files = feedback.zipEntries(DATA_DIR);
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="rpe-tagasiside-${new Date().toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store' });
      A('Tagasiside alla laaditud', (files.size - 1) + ' faili');
      return res.end(writeZip(files));
    }
    if (method === 'DELETE' && parts[1]) { if (!feedback.removeCase(DATA_DIR, parts[1])) return send(res, 404, { error: 'Ei leitud' }); A('Päringu tagasiside kustutatud', parts[1]); return send(res, 200, { ok: true }); }
  }
  // Õppimine: saadetud pakkumise parandused (soovitus vs lõplik) ja reeglid / võidetud-kaotatud mediaan
  if (parts[0] === 'opitud') {
    if (!can('pakkumised')) return noRight();
    if (method === 'GET' && !parts[1]) {
      const q = new URL(req.url, 'http://x').searchParams;
      return send(res, 200, { reeglid: learn.rules(), tulemused: learn.outcomes(listOffers(), readJSON(PRICES_FILE, []), q.get('id') || '') });
    }
    if (method === 'POST' && parts[1]) {
      if (!validId(parts[1]) || !fs.existsSync(offerFile(parts[1]))) return send(res, 404, { error: 'Pakkumist ei leitud' });
      const n = learn.record(readJSON(offerFile(parts[1]), {}));
      return send(res, 200, { ok: true, salvestatud: n !== null, muudatusi: n || 0 });
    }
  }
  // Tehisaru automaatne seadistus: kontrollib võtit, valib mudeli, teeb testpäringu ja lülitab sisse
  const AI_BASE = String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '');
  const aiHeaders = key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' });
  const aiModels = async key => {
    const r = await fetch(AI_BASE + '/v1/models?limit=100', { headers: aiHeaders(key), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const m = (j.error && j.error.message) || ('HTTP ' + r.status); const e = new Error(r.status === 401 ? 'Võti ei kehti (vale või kustutatud võti). Kopeeri võti uuesti.' : r.status === 403 ? 'Võtmel pole õigust: ' + m : 'Anthropicu vastus: ' + m); e.code = r.status === 401 ? 400 : 502; throw e; }
    return (j.data || []).map(x => ({ id: x.id, nimi: x.display_name || x.id, loodud: x.created_at || '' }));
  };
  const pickModel = list => { const by = re => list.filter(m => re.test(m.id)).sort((a, b) => String(b.loodud).localeCompare(String(a.loodud)))[0]; return (by(/sonnet/i) || by(/opus/i) || list[0] || {}).id || 'claude-sonnet-5-5'; };
  if (parts[0] === 'ai-mudelid' && method === 'GET') {
    const st = readJSON(SETTINGS_FILE, {}); if (!st.ai_key) return send(res, 200, { mudelid: [] });
    try { return send(res, 200, { mudelid: await aiModels(st.ai_key) }); } catch (e) { return send(res, 200, { mudelid: [], viga: e.message }); }
  }
  if (parts[0] === 'ai-seadista' && method === 'POST') {
    const b = await readBody(req, SMALL); const key = String(b.key || '').trim().replace(/\s+/g, '');
    const sammud = [];
    if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(key)) return send(res, 400, { error: 'See ei paista API võtmena – võti algab „sk-ant-“ ja on pikk. Kopeeri kogu võti.', sammud });
    sammud.push('Võti on õiges vormis');
    let list; try { list = await aiModels(key); } catch (e) { return send(res, e.code === 400 ? 400 : 502, { error: e.message, sammud }); }
    sammud.push(`Ühendus Anthropicuga töötab (${list.length} mudelit saadaval)`);
    const model = b.model && list.some(m => m.id === b.model) ? b.model : pickModel(list);
    sammud.push('Mudel valitud: ' + ((list.find(m => m.id === model) || {}).nimi || model));
    const t0 = Date.now();
    const r = await fetch(AI_BASE + '/v1/messages', { method: 'POST', headers: aiHeaders(key), body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: 'user', content: 'Vasta: OK' }] }), signal: AbortSignal.timeout(30000) }).catch(e => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
    if (!r.ok) {
      const j = await r.json().catch(() => ({})); const m = (j.error && j.error.message) || ('HTTP ' + r.status);
      const raha = /credit|balance|billing/i.test(m);
      return send(res, 402, { error: raha ? 'Võti töötab, aga kontol pole krediiti. Lisa makseviis või osta krediiti (Billing) ja proovi uuesti.' : 'Testpäring ebaõnnestus: ' + m, sammud, raha });
    }
    sammud.push(`Testpäring õnnestus (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    const st = readJSON(SETTINGS_FILE, {}); st.ai_key = key; st.ai_model = model; st.ai_on = true; writeJSON(SETTINGS_FILE, st);
    sammud.push('Salvestatud ja sisse lülitatud – edaspidi analüüsib tehisaru päringud automaatselt');
    A('Tehisaru seadistatud', model);
    return send(res, 200, { ok: true, mudel: model, mudelid: list, sammud });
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
      A('Port muudetud', currentPort + ' → ' + p);
      try { await switchPort(p); } catch (e) { return send(res, 500, { error: 'Porti ei saanud vahetada: ' + e.message }); }
      return send(res, 200, { port: p, salvestatud: !!PORT_FILE });
    }
  }
  if (parts[0] === 'logi') {
    if (parts[1] === 'server') {
      const lf = process.env.LOG_FILE;
      let t = ''; if (lf) { try { const st = fs.statSync(lf); const fd = fs.openSync(lf, 'r'); const len = Math.min(st.size, 400e3); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd); t = buf.toString('utf8'); } catch (e) { t = 'Logifaili ei saa lugeda: ' + e.message; } } else t = RING.join('\n');
      return send(res, 200, { tekst: t.split('\n').slice(-1000).join('\n') || '(logi on tühi)', fail: lf || null });
    }
    if (parts[1] === 'tegevused') {
      if (!isAdmin) return adminOnly();
      const q = new URL(req.url, 'http://x').searchParams;
      return send(res, 200, auditRead(q.get('q') || '', Math.min(2000, +q.get('n') || 500)));
    }
    if (parts[1]) { const r = log.get(parts[1]); return r ? send(res, 200, r) : send(res, 404, { error: 'Logi ei leitud' }); }
    return send(res, 200, log.list());
  }
  if (parts[0] === 'hinnakiri') {
    if (method === 'GET') return send(res, 200, readJSON(PRICES_FILE, []));
    if (method === 'PUT') {
      const b = await readBody(req);
      if (!Array.isArray(b)) return send(res, 400, { error: 'Vigane hinnakiri' });
      writeJSON(PRICES_FILE, b); A('Hinnakiri muudetud', b.length + ' rida'); return send(res, 200, b);
    }
  }
  if (await W1.handle(req, res, parts, { send, readBody, me, isAdmin, A, offerFile: id => validId(id) ? offerFile(id) : path.join(OFFERS_DIR, '-'), indexPut: o => idx.put(o) })) return;
  // Märgiloend → pakkumine: loendatud märgid rendivahenditeks, postid/alused lisateenusteks (uus või olemasolev pakkumine)
  if (parts[0] === 'pakkumised' && parts[2] === 'margid' && method === 'POST') {
    if (!can('margid')) return noRight();
    const b = await readBody(req); const prices = readJSON(PRICES_FILE, []);
    const isNew = parts[1] === 'uus'; let o, f;
    if (isNew) {
      const m = b.meta && typeof b.meta === 'object' ? b.meta : {}; const now = new Date().toISOString(); const nid = crypto.randomBytes(6).toString('hex');
      o = Object.assign(RCalc.blankOffer(readJSON(SETTINGS_FILE, {})), { nm: String(m.objekt || '').slice(0, 250), kl: String(m.klient || '').slice(0, 120), ki: String(m.kontakt || '').slice(0, 120) }, { id: nid, nr: nextNr(), created: now, staatus: 'mustand', koostaja: me.nimi });
      if (+b.m > 0) o.ku = Math.min(60, +b.m);
      f = offerFile(nid);
    } else {
      if (!validId(parts[1])) return send(res, 400, { error: 'Vigane id' });
      f = offerFile(parts[1]); if (!fs.existsSync(f)) return send(res, 404, { error: 'Pakkumist ei leitud' });
      o = readJSON(f, null); if (!o) return send(res, 500, { error: 'Pakkumise faili ei saa lugeda' });
    }
    // saadetud/võidetud/kaotatud pakkumine arvutatakse saatmise hetke hindadega (nagu redaktor), kui kasutaja pole valinud praegust hinnakirja
    const calcPrices = RCalc.savedPrices(o, prices);
    let r; try { r = require('./lib/margid-pakkumisse').addSignsToOffer(o, b, calcPrices); } catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.message }); }
    if (!r.rent && !r.lisa) return send(res, 400, { error: 'Lisatavaid märke pole (vali märgid, mille kogus on üle 0).' });
    if (r.rent) { o.allikas = Object.assign({}, o.allikas, { rendiallikas: 'margiloend' }); o.margidKontrollitud = false; }
    try { const cr = RCalc.calc(o, calcPrices); o.summa = cr.tot; (o.kl_rows || []).forEach((x, i) => { if (cr.rows[i]) x.pp = cr.rows[i].pp; }); } catch (e) { /* summa arvutatakse redaktoris */ }
    o.updated = new Date().toISOString(); o.muutja = me.nimi;
    writeJSON(f, o); idx.put(o);
    A(isNew ? 'Pakkumine loodud märgiloendist' : 'Märgid lisatud pakkumisse', `${o.nr} ${o.nm || ''}: ${r.marke} märki (${r.rent} rida), ${r.lisa} lisarida, ${r.m} kuud`);
    return send(res, isNew ? 201 : 200, { id: o.id, nr: o.nr, nm: o.nm, lisatud: r });
  }
  if (parts[0] === 'pakkumised') {
    const id = parts[1];
    if (!id) {
      if (method === 'GET') {
        const list = idx.list();
        list.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
        return send(res, 200, list);
      }
      if (method === 'POST') {
        const b = await readBody(req);
        const nid = crypto.randomBytes(6).toString('hex');
        const now = new Date().toISOString();
        const o = W1.beforeCreate(Object.assign({}, b, { id: nid, nr: nextNr(), created: now, updated: now, staatus: b.staatus || 'mustand', koostaja: req.user ? req.user.nimi : '' }));
        writeJSON(offerFile(nid), o); idx.put(o); A('Pakkumine loodud', o.nr + ' ' + (o.nm || '')); return send(res, 201, o);
      }
    } else {
      if (!validId(id)) return send(res, 400, { error: 'Vigane id' });
      const f = offerFile(id);
      if (!fs.existsSync(f)) return send(res, 404, { error: 'Pakkumist ei leitud' });
      if (method === 'GET' && ['kululoend', 'excel', 'pdf'].includes(parts[2])) {
        const o = readJSON(f, {}), prices = RCalc.savedPrices(o, readJSON(PRICES_FILE, []));
        const result = RCalc.calc(o, prices), draft = RCalc.draftChecks(o, result, prices).length > 0;
        const fmt = parts[2], audit = { excel: 'Pakkumine Excelina', pdf: 'Pakkumine PDF-ina' };
        const excelType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        const prefix = draft ? 'MUSTAND_' : '';
        const attachment = (fn, out, type) => {
          res.setHeader('Content-Disposition', `attachment; filename="${fn.replace(/[^\w.\-]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fn)}`);
          return send(res, 200, out, type);
        };
        if (fmt === 'kululoend') {
          if (!o.xlsx || !/^[a-f0-9]{16}$/.test(o.xlsx.fileId)) return send(res, 404, { error: 'Sellel pakkumisel pole kliendi kululoendit' });
          const workbook = path.join(FILES_DIR, o.xlsx.fileId + '.xlsx');
          if (!fs.existsSync(workbook)) return send(res, 404, { error: 'Kliendi kululoendi algfail puudub.' });
          const items = result.rows.filter(r => Number.isInteger(+r.xr) && +r.xr > 0 && +r.xr < 1e6)
            .map(r => r.on ? draft && !r.pp ? { xr: +r.xr, text: 'hind puudu' } : { xr: +r.xr, p: r.pp, q: +r.q || 0 } : { xr: +r.xr, text: 'ei paku' });
          return attachment(prefix + String(o.nr || 'pakkumine') + '_kululoend.xlsx', fillKululoend(fs.readFileSync(workbook), o.xlsx.info, items), excelType);
        }
        const read = new URL(req.url, 'http://x').searchParams.get('read') === 'lahti' ? 'lahti' : 'kl';
        const st = readJSON(SETTINGS_FILE, {}), render = fmt === 'pdf' ? offerPdf : offerExcel;
        let out;
        try { out = render(quoteTemplate(), o, prices, { read, km: st.km, set: st, draft }); }
        catch (e) { return send(res, e.code === 400 ? 400 : 500, { error: e.code === 400 ? e.message : (fmt === 'pdf' ? 'PDF-i' : 'Exceli') + ' koostamine ebaõnnestus: ' + e.message }); }
        const name = ('Hinnapakkumine_' + (o.nr || '') + (o.nm ? '_' + o.nm : '')).replace(/[^\w.\- äöüõÄÖÜÕšžŠŽ]+/g, '_').slice(0, 80);
        A(audit[fmt], `${o.nr || ''} ${read === 'lahti' ? 'lahti kirjutatud' : 'kululoendi read'}`);
        return attachment(prefix + name + (fmt === 'pdf' ? '.pdf' : '.xlsx'), out, fmt === 'pdf' ? 'application/pdf' : excelType);
      }
      if (method === 'GET') return send(res, 200, readJSON(f, {}));
      if (method === 'PUT') {
        const b = await readBody(req); const old = readJSON(f, {});
        // kaks samaaegset muutjat: hilisem ei kirjuta teise muudatusi üle märkamatult
        if (b.updated && old.updated && b.updated !== old.updated && !b.force) return send(res, 409, { error: `${old.muutja || 'Keegi teine'} muutis vahepeal seda pakkumist – lae leht uuesti.` });
        delete b.force;
        const o = Object.assign({}, b, { id, created: old.created, nr: b.nr || old.nr, koostaja: old.koostaja || '', muutja: req.user ? req.user.nimi : '', updated: new Date().toISOString() });
        if (old.staatus !== o.staatus) A('Pakkumise staatus', `${o.nr}: ${old.staatus || '-'} → ${o.staatus}`);
        if (W1.beforeSave(o, old, req.user)) A('Pakkumise versioon salvestatud', `${o.nr}: saatmise hetke hinnad ja kaaskiri`);
        writeJSON(f, o); idx.put(o); return send(res, 200, o);
      }
      if (method === 'DELETE') { const od = readJSON(f, {}); A('Pakkumine kustutatud', (od.nr || id) + ' ' + (od.nm || '')); const tf = id + '-' + Date.now() + '.json'; fs.renameSync(f, path.join(TRASH_DIR, tf)); idx.remove(id, tf, od); return send(res, 200, { ok: true }); }
    }
  }
  if (parts[0] === 'varukoopia' && parts[1] === 'kasutajad' && method === 'GET') {
    const disk = path.join(DATA_DIR, 'kasutajad.json');
    const list = storage ? storage.read('kasutajad.json', () => readJSON(disk, [])) : readJSON(disk, readJSON(disk + '.bak', []));
    const files = new Map([
      ['kasutajad.json', Buffer.from(JSON.stringify(list))],
      ['VARUKOOPIA.txt', Buffer.from('RPE Haldus. Kasutajakontode varukoopia sisaldab parooliräsisid. Hoia turvaliselt.')]
    ]);
    A('Kasutajate varukoopia alla laaditud', list.length + ' kontot');
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="rpe-kasutajad.zip"', 'Cache-Control': 'no-store' });
    return res.end(writeZip(files));
  }
  // Täielik varukoopia: kogu andmekaust zip-failina (pakkumised, kliendi failid, kasutajad, tööajad, märkide mälu, põhjad, seaded)
  if (parts[0] === 'varukoopia' && method === 'GET') {
    const files = backup.collect(DATA_DIR, require('./package.json').version); // sama sisu mis öisel varukoopial (lib/backup.js)
    res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="rpe-pakkumised-varukoopia-${new Date().toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store' });
    A('Varukoopia alla laaditud', files.size + ' faili');
    return res.end(writeZip(files));
  }
  if (parts[0] === 'varukoopia' && parts[1] === 'taasta' && method === 'POST') {
    const b = await readBody(req, 160e6); const buf = Buffer.from(String(b.data || ''), 'base64');
    let z; try { z = readZip(buf); } catch (e) { return send(res, 400, { error: 'See pole sobiv zip-fail: ' + e.message }); }
    const names = [...z.keys()].filter(n => !n.endsWith('/') && n !== 'VARUKOOPIA.txt');
    if (!z.has('VARUKOOPIA.txt') || !names.some(n => /^(seaded|kasutajad|hinnakiri)\.json$/.test(n))) return send(res, 400, { error: 'See ei ole RPE Pakkumiste varukoopia.' });
    if (names.some(n => n.startsWith('/') || n.split('/').some(x => x === '..' || x === '') || /\\/.test(n))) return send(res, 400, { error: 'Varukoopias on lubamatu failitee.' });
    if (names.includes('kasutajad.json')) { try { const u = JSON.parse(z.get('kasutajad.json').toString('utf8')); if (!Array.isArray(u) || !u.some(x => x.roll === 'admin')) throw 0; } catch (e) { return send(res, 400, { error: 'Varukoopia kasutajate fail on vigane (admin puudub).' }); } }
    if (storage && names.includes('too/andmed.json')) {
      try {
        const d = JSON.parse(z.get('too/andmed.json').toString('utf8'));
        if (!d || !Array.isArray(d.piirkonnad) || !Array.isArray(d.loigud)) throw new Error('puudulik kaardiandmestik');
      } catch (e) { return send(res, 400, { error: 'Varukoopia kaardiandmed on vigased.' }); }
    }
    // enne taastamist jäetakse praegune seis kõrvale
    const keep = path.join(DATA_DIR, '..', 'enne-taastamist-' + Date.now());
    try { fs.mkdirSync(keep, { recursive: true }); for (const n of ['kasutajad.json', 'seaded.json', 'hinnakiri.json']) if (fs.existsSync(path.join(DATA_DIR, n))) fs.copyFileSync(path.join(DATA_DIR, n), path.join(keep, n)); } catch (e) { /* NAS-i õigused: jätka */ }
    if (storage) storage.restore(z);
    for (const n of names) { if (/^rpe\.sqlite3(?:-wal|-shm)?$/.test(n)) continue; const fp = path.join(DATA_DIR, ...n.split('/')); if (!fp.startsWith(DATA_DIR + path.sep)) continue; fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp + '.tmp', z.get(n)); fs.renameSync(fp + '.tmp', fp); }
    idx.rebuild();
    try { tooajad.telegram.reload(); } catch (e) { /* bot käivitub järgmisel kontrollil */ } // taastatud telegram.json (token, sees/väljas) kohe kasutusse
    console.log(new Date().toISOString(), 'Varukoopia taastatud,', names.length, 'faili, taastaja', me.email); A('Varukoopia taastatud', names.length + ' faili');
    return send(res, 200, { ok: true, faile: names.length });
  }
  return send(res, 404, { error: 'Tundmatu päring' });
}

// Rakendusesisene API väljakutse: e-postist saabunud päring läbib täpselt sama tee mis brauserist (POST /api/parsi, POST /api/pakkumised).
// user = pseudokasutaja (nt { nimi: 'E-post', roll: 'admin' }); väljastpoolt seda määrata ei saa (req on Node'i enda objekt).
function apiCall(method, p, body, user) {
  return new Promise((resolve, reject) => {
    const req = require('stream').Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { method, url: '/api/' + p, headers: { 'content-type': 'application/json' }, socket: { remoteAddress: 'e-post' }, sisemine: user });
    const res = { statusCode: 200, headers: {}, headersSent: false, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, writeHead(c, h) { this.statusCode = c; this.headersSent = true; Object.assign(this.headers, h || {}); return this; },
      end(d) { this.headersSent = true; let v = d; try { v = JSON.parse(Buffer.isBuffer(d) ? d.toString('utf8') : String(d)); } catch (e) { /* mitte-JSON */ } resolve({ status: this.statusCode, data: v, headers: this.headers }); } };
    api(req, res, p.split('/').filter(Boolean)).catch(e => resolve({ status: e.code || 500, data: { error: e.message } }));
  });
}
const outlook = makeOutlook({ dataDir: DATA_DIR, mailToInput });
const auto = makeAutomation({ dataDir: DATA_DIR, version: APP_VERSION, pakett: PAKETT, readJSON, writeJSON, settingsFile: SETTINGS_FILE, pricesFile: PRICES_FILE, users, index: idx, audit, sendMail, smtpCfg,
  call: (m, p, b) => apiCall(m, p, b, { id: 'epost', nimi: 'E-post', email: '', roll: 'admin', aktiivne: true }) });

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
    const s2 = http.createServer(handler); s2.requestTimeout = 10 * 60 * 1000;
    s2.once('error', reject);
    s2.listen(port, bindHost, () => {
      const old = server; server = s2; const was = currentPort; currentPort = port;
      s2.removeAllListeners('error'); s2.on('error', e => console.error('server error', e));
      try { if (PORT_FILE) fs.writeFileSync(PORT_FILE, String(port)); } catch (e) { console.error('Pordi faili ei saa kirjutada:', e.message); }
      try { if (UI_CONFIG && fs.existsSync(UI_CONFIG)) fs.writeFileSync(UI_CONFIG, fs.readFileSync(UI_CONFIG, 'utf8').replace(/"port":\s*"\d+"/g, `"port": "${port}"`)); } catch (e) { console.error('DSM menüü linki ei saa uuendada:', e.message); }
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
    // oodatud kasutajavead (400/403/404/409/413) ei ole serveri vead – logisse ainult ootamatud
    if (![400, 403, 404, 409, 413, 429].includes(e.code)) console.error(new Date().toISOString(), req.method, req.url, e);
    if (res.headersSent) { try { res.end(); } catch (er) { /* */ } return; }
    if (e.code === 413) { res.setHeader('Connection', 'close'); return send(res, 413, { error: e.message }); }
    if ([400, 403, 404, 409, 429, 500].includes(e.code)) return send(res, e.code, { error: e.message });
    send(res, 500, { error: 'Serveri viga: ' + e.message });
  }
};
process.on('uncaughtException', e => console.error(new Date().toISOString(), 'uncaughtException', e));
process.on('unhandledRejection', e => console.error(new Date().toISOString(), 'unhandledRejection', e));
// ---------- port ----------
let currentPort = PORT;
let server = http.createServer(handler);
server.requestTimeout = 10 * 60 * 1000; // hanke ülevaade: registri allalaadimine + tehisaru (2 kõnet) võib võtta mitu minutit
server.on('error', e => { console.error(new Date().toISOString(), `Porti ${currentPort} ei saa kasutada:`, e.message); process.exit(1); });
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) { console.error('Vigane port:', process.env.PORT); process.exit(1); }
server.listen(PORT, bindHost, () => console.log(`RPE Haldus töötab: http://${bindHost || "0.0.0.0"}:${PORT}  (andmed: ${DATA_DIR})`));
// Ainult portaali kuulav port (RPE_PORTAAL_PORT või portaali seadetes): välisvõrku avatakse ainult see, sisemine rakendus jääb kohtvõrku
const portalHandler = async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(302, { Location: '/portaal/' }); return res.end(); }
    if (u.pathname.startsWith('/api/portaal/')) return await api(req, res, u.pathname.slice(5).split('/').filter(Boolean));
    if (u.pathname === '/portaal' || u.pathname.startsWith('/portaal/') || u.pathname === '/desktop.css') { if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Keelatud', 'text/plain'); return serveStatic(req, res, u.pathname); }
    return send(res, 404, 'Ei leitud', 'text/plain');
  } catch (e) {
    if (![400, 403, 404, 409, 413, 429].includes(e.code)) console.error(new Date().toISOString(), req.method, req.url, e);
    if (res.headersSent) { try { res.end(); } catch (er) { /* */ } return; }
    send(res, [400, 403, 404, 409, 413, 429, 500].includes(e.code) ? e.code : 500, { error: [400, 403, 404, 409, 413, 429, 500].includes(e.code) ? e.message : 'Serveri viga' });
  }
};
const PORTAAL_PORT = +process.env.RPE_PORTAAL_PORT || portal.settings().port || 0;
if (!local && PORTAAL_PORT && PORTAAL_PORT !== PORT && PORTAAL_PORT >= 1024 && PORTAAL_PORT <= 65535) {
  const ps = http.createServer(portalHandler); ps.requestTimeout = 5 * 60 * 1000;
  ps.on('error', e => console.error(new Date().toISOString(), `Portaali porti ${PORTAAL_PORT} ei saa kasutada:`, e.message));
  ps.listen(PORTAAL_PORT, () => console.log(`Klientide portaal (ainult portaal): http://0.0.0.0:${PORTAAL_PORT}/portaal/`));
}
// Ajutiste allalaadimiste koristus (vanemad kui seadetes N päeva): käivitusel ja igal ööl
kam.job(auto.scheduler, () => appUrl(null, false));
gps.job(auto.scheduler); gps.start();
auto.scheduler.add({ name: 'allalaadimised', daily: () => '03:41', catchUpH: 23, run: () => lingid.cleanup() });
setTimeout(() => { try { const r = lingid.cleanup(); if (r.kustutatud) console.log(new Date().toISOString(), `Allalaadimised: kustutati ${r.kustutatud} vana töökausta`); } catch (e) { console.error('Allalaadimiste koristus:', e.message); } }, 6000).unref();
if (process.env.RPE_AJASTAJA_MS !== '0') auto.start(+process.env.RPE_AJASTAJA_MS || 30000); // taustatööd: e-posti päringud, meeldetuletused, varukoopia, uuenduste kontroll (0 = väljas, testides)
