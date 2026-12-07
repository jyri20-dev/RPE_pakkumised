'use strict';
// Turvaline HTTP-klient e-kirja linkide allalaadimiseks (ilma sõltuvusteta).
// - ainult http/https; sisevõrgu, loopback- ja link-local-aadressid on keelatud (SSRF), ka ümbersuunamise järel
//   ja DNS-i vastuses (kontroll tehakse ühenduse loomise hetkel, mitte eraldi päringuga → DNS rebinding ei aita);
// - ümbersuunamiste piir, Authorization/Cookie ei liigu teisele serverile;
// - jõudeoleku ajapiir (socket) + üldine ajapiir (AbortSignal), suuruse piir, voogedastus kettale (.part → ümbernimetus).
// Testides: RPE_LINGID_TEST_MAP="pilv.transpordiamet.ee=http://127.0.0.1:1234,…" suunab hosti võltsserverile,
// RPE_LINGID_LUBATUD="127.0.0.1,localhost" lubab nimetatud sisevõrgu hostid. Tootmises neid muutujaid ei ole.
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const fs = require('fs');
const path = require('path');

let VERSION = '0';
try { VERSION = require('../../package.json').version; } catch (e) { /* */ }
const UA = () => `RPE-Pakkumised/${VERSION}`;
const E = (msg, code, extra) => Object.assign(new Error(msg), { code }, extra || {});

function testMap() {
  const m = new Map();
  for (const p of String(process.env.RPE_LINGID_TEST_MAP || '').split(',')) {
    const i = p.indexOf('='); if (i > 0) m.set(p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim().replace(/\/+$/, ''));
  }
  return m;
}
const allowHosts = () => new Set(String(process.env.RPE_LINGID_LUBATUD || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));

// Sisevõrgu / erilised aadressid (IPv4 ja IPv6)
function ipPrivate(ip) {
  ip = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    const m4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (m4) return ipPrivate(m4[1]);
    if (/^::ffff:/.test(ip) || /^::\d/.test(ip)) return true; // IPv4-mapped/-compatible hex-kujul
    return /^(f[cd]|fe[89ab]|ff)/.test(ip) || /^64:ff9b:/.test(ip) || /^2002:/.test(ip) || /^100::/.test(ip);
  }
  return true; // tundmatu kuju → keelatud
}

// Kasutaja nähtav aadress → tegelik sihtmärk (testides võltsserver) ja kas sisevõrk on lubatud
function target(u) {
  let url; try { url = new URL(String(u)); } catch (e) { throw E('Vigane aadress', 'RPE_URL'); }
  if (!/^https?:$/.test(url.protocol)) throw E('Lubatud on ainult http- ja https-lingid', 'RPE_URL');
  if (url.username || url.password) { url.username = ''; url.password = ''; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = testMap().get(host);
  if (mapped) { const m = new URL(mapped); return { url, real: new URL(m.origin + m.pathname.replace(/\/$/, '') + url.pathname + url.search), allowPrivate: true }; }
  return { url, real: url, allowPrivate: allowHosts().has(host) };
}

const guardLookup = allowPrivate => (hostname, opts, cb) => {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  dns.lookup(hostname, { all: true, family: (opts && opts.family) || 0 }, (e, addrs) => {
    if (e) return cb(e);
    const ok = allowPrivate ? addrs : addrs.filter(a => !ipPrivate(a.address));
    if (!ok.length) return cb(E(`Sisevõrgu aadressi (${hostname}) ei laadita – lubatud on ainult avalikud serverid.`, 'RPE_PRIVATE'));
    if (opts && opts.all) return cb(null, ok);
    cb(null, ok[0].address, ok[0].family);
  });
};

// Lihtne küpsisekarp (host → nimi → väärtus); vajalik nt Google Drive'i kinnituslehe ja mõne pilve puhul
function makeJar() {
  const j = new Map();
  return {
    take(host, setCookie) { for (const c of [].concat(setCookie || [])) { const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c); if (!m) continue; const h = j.get(host) || new Map(); h.set(m[1], m[2]); j.set(host, h); } },
    header(host) { const h = j.get(host); return h && h.size ? [...h].map(([k, v]) => `${k}=${v}`).join('; ') : ''; }
  };
}

// Üks HTTP päring (ilma ümbersuunamisi järgimata). Tagastab { status, headers, res } päiste saabumisel.
function request(u, o = {}) {
  return new Promise((resolve, reject) => {
    let t; try { t = target(u); } catch (e) { return reject(e); }
    const h = t.real.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(h) && !t.allowPrivate && ipPrivate(h)) return reject(E(`Sisevõrgu aadressi (${h}) ei laadita – lubatud on ainult avalikud serverid.`, 'RPE_PRIVATE'));
    const mod = t.real.protocol === 'https:' ? https : http;
    const headers = Object.assign({ 'User-Agent': UA(), 'Accept': '*/*', 'Accept-Encoding': 'identity', 'Accept-Language': 'et,en;q=0.8' }, o.headers || {});
    if (o.jar) { const c = o.jar.header(t.url.hostname); if (c && !headers.Cookie) headers.Cookie = c; }
    let body = o.body;
    if (body !== undefined && !Buffer.isBuffer(body)) body = Buffer.from(String(body));
    if (body) headers['Content-Length'] = body.length;
    const req = mod.request(t.real, { method: o.method || 'GET', headers, lookup: guardLookup(t.allowPrivate), signal: o.signal, timeout: o.idle || 30000 }, res => {
      if (o.jar) o.jar.take(t.url.hostname, res.headers['set-cookie']);
      resolve({ status: res.statusCode, headers: res.headers, res, url: t.url.toString() });
    });
    req.on('timeout', () => req.destroy(E('Server ei vastanud (aegus)', 'RPE_TIMEOUT')));
    req.on('error', reject);
    req.end(body);
  });
}

// Päring ümbersuunamistega. o.maxRedirects (vaikimisi 8), o.onRedirect(url) → false peatab (nt Google Mapsi koordinaadid leitud).
async function follow(u, o = {}) {
  let cur = String(u), method = o.method || 'GET', body = o.body;
  const headers = Object.assign({}, o.headers || {});
  const chain = [cur]; const max = o.maxRedirects === undefined ? 8 : o.maxRedirects;
  for (let i = 0; ; i++) {
    const r = await request(cur, Object.assign({}, o, { method, body, headers }));
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location && o.redirect !== 'manual') {
      r.res.resume();
      if (i >= max) throw E('Liiga palju ümbersuunamisi', 'RPE_REDIRECTS');
      let next; try { next = new URL(r.headers.location, cur).toString(); } catch (e) { throw E('Vigane ümbersuunamine', 'RPE_URL'); }
      if (!/^https?:/i.test(next)) throw E('Ümbersuunamine mitte-veebiaadressile', 'RPE_URL');
      if (new URL(next).host !== new URL(cur).host) { delete headers.Authorization; delete headers.authorization; delete headers.Cookie; }
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) { method = 'GET'; body = undefined; delete headers['Content-Type']; }
      chain.push(next); cur = next;
      if (o.onRedirect && o.onRedirect(next) === false) return { status: r.status, headers: r.headers, res: null, url: cur, chain, stopped: true };
      continue;
    }
    r.chain = chain; r.url = cur;
    return r;
  }
}

// Vastuse keha tekstina (kuni limit baiti; ülejäänu jäetakse lugemata)
function readText(r, limit = 3e6) {
  return new Promise((resolve, reject) => {
    if (!r.res) return resolve('');
    const chunks = []; let n = 0, done = false;
    const fin = () => { if (done) return; done = true; resolve(Buffer.concat(chunks).toString('utf8')); };
    r.res.on('data', c => { if (done) return; n += c.length; chunks.push(c); if (n >= limit) { fin(); r.res.destroy(); } });
    r.res.on('end', fin); r.res.on('close', fin); r.res.on('error', e => { if (!done) { done = true; reject(e); } });
  });
}
async function getText(u, o = {}) {
  const r = await follow(u, o);
  const text = await readText(r, o.limit || 3e6);
  return { status: r.status, headers: r.headers, text, url: r.url, chain: r.chain || [u] };
}

// Failinimi: ainult nimi (mitte tee), keelatud märgid välja, pikkus piiratud
function safeName(n, fallback = 'fail') {
  let s = String(n || '').replace(/\\/g, '/').split('/').pop().normalize('NFC');
  s = s.replace(/[\u0000-\u001f\u007f<>:"|?*]+/g, '_').replace(/^[.\s]+/, '').replace(/[.\s]+$/, '').trim();
  if (s.length > 150) { const ext = path.extname(s).slice(0, 12); s = s.slice(0, 150 - ext.length) + ext; }
  return s || fallback;
}
// Content-Disposition: filename*=UTF-8''… või filename="…"
function dispositionName(cd) {
  cd = String(cd || '');
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)?'[^']*'([^;]+)/i.exec(cd);
  if (star) { try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')); } catch (e) { /* */ } }
  const m = /filename\s*=\s*"([^"]*)"/i.exec(cd) || /filename\s*=\s*([^;]+)/i.exec(cd);
  if (!m) return '';
  const v = m[1].trim();
  // mõni server saadab UTF-8 baidid latin1-na
  try { const b = Buffer.from(v, 'latin1').toString('utf8'); if (!b.includes('\ufffd') && /[\u0080-\u00ff]/.test(v)) return b; } catch (e) { /* */ }
  return v;
}
const urlName = u => { try { return decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).pop() || ''); } catch (e) { return ''; } };

// Unikaalne failitee kaustas (sama nimi → „nimi (2).pdf“)
function uniquePath(dir, name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name), i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  if (path.dirname(path.resolve(p)) !== path.resolve(dir)) throw E('Vigane failinimi', 'RPE_NAME');
  return p;
}

// Vastuse keha → fail (voona). maxBytes ületamisel katkestatakse ja .part kustutatakse.
function saveStream(res, file, maxBytes, onProgress) {
  return new Promise((resolve, reject) => {
    const part = file + '.part';
    const out = fs.createWriteStream(part, { flags: 'w' });
    let n = 0, failed = false, lastP = 0;
    const fail = e => { if (failed) return; failed = true; try { res.destroy(); } catch (x) { /* */ } out.destroy(); fs.unlink(part, () => reject(e)); };
    res.on('data', c => {
      n += c.length;
      if (maxBytes && n > maxBytes) return fail(E(`Fail on suurem kui lubatud ${Math.round(maxBytes / 1e6)} MB`, 'RPE_TOO_BIG', { size: n }));
      if (onProgress && Date.now() - lastP > 300) { lastP = Date.now(); try { onProgress(n); } catch (e) { /* */ } }
      if (!out.write(c)) { res.pause(); out.once('drain', () => res.resume()); }
    });
    res.on('end', () => { if (failed) return; if (!res.complete) return fail(E('Ühendus katkes allalaadimise ajal', 'RPE_ABORTED')); out.end(() => { fs.rename(part, file, e => e ? fail(e) : resolve(n)); }); });
    res.on('error', fail); res.on('aborted', () => fail(E('Ühendus katkes allalaadimise ajal', 'RPE_ABORTED')));
    out.on('error', fail);
  });
}

// GET → fail kaustas dir. Tagastab { file, name, size, type, url }. o: { name, maxBytes, onProgress, headers, signal, jar, accept(r) }
async function download(u, dir, o = {}) {
  const r = await follow(u, o);
  if (o.accept && !o.accept(r)) { r.res && r.res.resume(); throw E('Ootamatu vastus', 'RPE_UNEXPECTED', { status: r.status }); }
  if (r.status !== 200) { if (r.res) r.res.resume(); throw E('HTTP ' + r.status, 'RPE_HTTP', { status: r.status }); }
  const len = parseInt(r.headers['content-length'] || '', 10);
  if (o.maxBytes && len > o.maxBytes) { r.res.destroy(); throw E(`Fail on ${Math.round(len / 1e6)} MB – lubatud kuni ${Math.round(o.maxBytes / 1e6)} MB`, 'RPE_TOO_BIG', { size: len }); }
  const name = safeName(o.name || dispositionName(r.headers['content-disposition']) || urlName(r.url) || 'fail');
  fs.mkdirSync(dir, { recursive: true });
  const file = uniquePath(dir, name);
  const size = await saveStream(r.res, file, o.maxBytes, o.onProgress);
  return { file, name: path.basename(file), size, type: String(r.headers['content-type'] || ''), url: r.url };
}

// Võrguvead kasutajale (eesti keeles)
function netMsg(e) {
  if (!e) return 'tundmatu viga';
  const c = e.code || (e.cause && e.cause.code) || '';
  if (String(c).startsWith('RPE_')) return e.message;
  if (e.name === 'AbortError' || e.name === 'TimeoutError' || c === 'ABORT_ERR') return 'aegus (server ei vastanud õigel ajal)';
  if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') return 'serverit ei leitud – kas NAS-il on internet?';
  if (c === 'ECONNREFUSED') return 'server keeldus ühendusest';
  if (c === 'ECONNRESET' || c === 'EPIPE') return 'ühendus katkes';
  if (c === 'ETIMEDOUT') return 'ühendus aegus';
  if (/CERT|SSL|TLS/i.test(c + ' ' + e.message)) return 'turvalise ühenduse (TLS) viga: ' + e.message;
  return e.message || String(e);
}

module.exports = { request, follow, getText, readText, download, saveStream, safeName, dispositionName, urlName, uniquePath, ipPrivate, target, makeJar, netMsg, UA, E };
