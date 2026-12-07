'use strict';
// abimoodul (pole iseseisev test): e-kirja linkide testide võltsinternet (Google Maps, Nextcloud, riigihangete register,
// Google Drive, Dropbox, OSRM, otsesed failid) ja näidiskiri. Kasutavad test/links.js ja brauseri suitsutest.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { writeZip } = require('../lib/zip');

// ---------- PDF-id (pakkimata, WinAnsi) ----------
function mkPdf(lines) {
  const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [' + Array(224).fill(500).join(' ') + '] >>';
  const c = lines.map((l, i) => `BT /F1 10 Tf 1 0 0 1 50 ${800 - i * 14} Tm (${l}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [5 0 R] /Count 1 >>', HELV, `<< /Length ${Buffer.byteLength(c, 'latin1')} >>\nstream\n${c}\nendstream`, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const SELETUS = mkPdf(['Riigitee nr 19270 Suigu-Tootsi tee km 3,296 Uru silla remont', 'SELETUSKIRI', '5. Ehitusaegne liikluskorraldus',
  'Ehitust\xF6\xF6de ajaks sild suletakse liikluseks kuni 3 kuuks.', 'Liiklus suunatakse \xFCmbers\xF5idule m\xF6\xF6da teid nr 24181 ja 24180,', '\xFCmbers\xF5idu pikkus on ca 17 km. Jalak\xE4ijatele tagatakse ajutine l\xE4bip\xE4\xE4s.']);
const LKPDF = mkPdf(['LK-01 Ajutine liikluskorraldus', 'Ajutised liiklusm\xE4rgid 3 tk 163, 4 tk 684, sulgemine ja \xFCmbers\xF5it.']);
const GEO = mkPdf(['Ehitusgeoloogiline uuring', 'Puurauk 1 savi liiv']);
const ASEND = mkPdf(['Asendiplaan', 'Uru sild']);
const ERI = mkPdf(['HD II Eritingimused', 'Ajutise liikluskorralduse projekt kooskolastada Transpordiametiga.']);
const KULU = fs.readFileSync(path.join(__dirname, 'kululoend', 'v1_kood_rgb.xlsx'));

const MAIL = `From: INF Infra hanked <[hanked@inf.ee](mailto:hanked@inf.ee)>
Date: Thursday, 3. December 2026 at 13:25
To: Info | RPE Liikluskorraldus OÜ <[info@rpe.ee](mailto:info@rpe.ee)>
Subject: INF Infra hinnapäring seoses riigihankega 318356 "Riigitee nr 19270 Suigu-Tootsi tee km 3,296 asuv Uru (749) silla ja selle pealesõitude remont"

Tere

INF Infra OÜ on osalemas riigihankel 318356 “Riigitee nr 19270 Suigu-Tootsi tee km 3,296 asuv Uru (749) silla ja selle pealesõitude remont“

Seoses nimetatud projektiga soovime Teie hinnapakkumust LKV töödele.

Tellija: Transpordiamet
Objekti asukoht:  https://maps.app.goo.gl/Vc6iTTdwaFFrv6pX7
Ehitustöö teostamise tähtaeg on kuni 5 kuud alates alustamiskorralduses märgitud kuupäevast.
Hankija projektdokumentatsiooniga saab tutvuda järgmistel aadressidel:
* Tellija projektdokumentatsioon: https://pilv.transpordiamet.ee/s/LeQvgsdFRe9NdnK
* Hanke alusdokumendid: https://riigihanked.riik.ee/rhr-web/#/procurement/11125485/general-info

Sooviksime hinnapakkumust esimesel võimalusel või hiljemalt 14.12.2026.
Kui Te ei ole huvitatud antud hinnapakkumuse koostamisest, siis palun andke sellest teada.
Lugupidamisega,
Lauri Lodjak
Eelarvestaja
INF Infra OÜ
Mob: [+372 521 3806](tel:+3725213806)
[www.inf.ee](https://www.inf.ee)
`;

// ---------- võltsserver (kõik „hostid“ ühes, tee eesliitega) ----------
function fakeInternet() {
  const S = { calls: [], shares: {
    LeQvgsdFRe9NdnK: { files: { 'HD IV Kululoend.xlsx': KULU, 'Projekt/01 Seletuskiri.pdf': SELETUS, 'Projekt/LK-01 Ajutine liikluskorraldus.pdf': LKPDF, 'Projekt/Geoloogia.pdf': GEO, 'Projekt/Joonis.dwg': Buffer.from('AC1027xxxx'), 'Projekt/Alam/Asendiplaan.pdf': ASEND, 'Suur fail.pdf': { size: 60e6 } } },
    SalaShare12345: { pass: 'Tere123', files: { 'Seletuskiri.pdf': SELETUS } },
    VanaShare123456: { legacy: true, files: { 'LK skeem.pdf': LKPDF } },
    WebdavOff12345: { off: true, files: { 'a.pdf': SELETUS } }
  } };
  const inner = new Map([['Projekt/LK-02 liikluskorralduse skeem.pdf', LKPDF], ['Projekt/Konstruktsioon.pdf', GEO]]);
  const pkg = writeZip(new Map([['HD I Hanke alusdokumendid/HD II Eritingimused.pdf', ERI], ['HD IV Kululoend.xlsx', KULU], ['Joonised/Projekt.zip', writeZip(inner)], ['Geoloogia/Uuring.pdf', GEO], ['../../kurja.txt', Buffer.from('x'.repeat(300))]]));
  const xml = (token, items) => '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">' + items.map(it => `<d:response><d:href>${it.href.split('/').map(encodeURIComponent).join('/').replace(/&/g, '&amp;')}</d:href><d:propstat><d:prop>${it.dir ? '<d:resourcetype><d:collection/></d:resourcetype>' : `<d:resourcetype/><d:getcontentlength>${it.size}</d:getcontentlength>`}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('') + '</d:multistatus>';
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    S.calls.push({ m: req.method, p: p + u.search, auth: req.headers.authorization || '', xrw: req.headers['x-requested-with'] || '', ua: req.headers['user-agent'] });
    const send = (c, b, h) => { res.writeHead(c, Object.assign({ 'Content-Type': 'text/plain' }, h || {})); res.end(b); };
    const json = (c, b) => send(c, JSON.stringify(b), { 'Content-Type': 'application/json' });
    let m;
    // Google lühilink → nõusolekuleht (continue = pikk aadress koos koordinaatidega)
    if ((m = /^\/gl\/(\w+)$/.exec(p))) {
      if (m[1] === 'Vc6iTTdwaFFrv6pX7') return send(302, '', { Location: 'https://consent.google.com/m?continue=' + encodeURIComponent('https://www.google.com/maps/place/Uru+sild/@58.4601,24.6512,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d58.4632!4d24.6587!16s') + '&gl=EE' });
      if (m[1] === 'NoCoords1') return send(301, '', { Location: 'https://www.google.com/maps/place/Uru+sild?entry=ttu' });
      if (m[1] === 'Loop') return send(302, '', { Location: 'https://maps.app.goo.gl/Loop' });
      return send(404, 'no');
    }
    if (p === '/google/maps/place/Uru+sild') return send(200, '<html><head><title>Uru sild - Google Maps</title></head><script>window.APP_INITIALIZATION_STATE=[[[3000.12,24.6587,58.4632],[0,0,0]]]</script></html>', { 'Content-Type': 'text/html' });
    if (p.startsWith('/google/m')) return send(200, '<html>consent</html>', { 'Content-Type': 'text/html' });
    // OSRM
    if (p.startsWith('/osrm/')) return json(200, { code: 'Ok', routes: [{ distance: 128400, duration: 5400 }] });
    // Nextcloud
    if ((m = /^\/nc\/public\.php\/(dav\/files\/(\w+)|webdav)(\/.*)?$/.exec(p))) {
      const legacy = m[1] === 'webdav';
      let token = m[2], sh;
      const auth = Buffer.from(String(req.headers.authorization || '').replace(/^Basic /, ''), 'base64').toString();
      if (legacy) { token = auth.split(':')[0]; sh = S.shares[token]; if (!sh) return send(401, 'auth'); if (sh.pass && auth !== token + ':' + sh.pass) return send(401, 'pass'); }
      else { sh = S.shares[token]; if (!sh || sh.legacy) return send(404, 'nf'); if (sh.off) return send(405, 'no'); if (sh.pass && auth !== 'anonymous:' + sh.pass) return send(401, 'pass'); }
      if (sh.off) return send(405, 'no');
      if (req.method === 'PROPFIND' && !req.headers['x-requested-with']) return send(401, 'csrf');
      const rel = decodeURIComponent(m[3] || '/').replace(/^\/|\/$/g, '');
      const root = legacy ? '/public.php/webdav' : `/public.php/dav/files/${token}`;
      const names = Object.keys(sh.files);
      if (req.method === 'PROPFIND') {
        const items = [{ href: root + '/' + (rel ? rel + '/' : ''), dir: true }];
        const kids = new Map();
        for (const n of names) { if (rel && !n.startsWith(rel + '/')) continue; const rest = rel ? n.slice(rel.length + 1) : n; const first = rest.split('/')[0]; if (rest.includes('/')) kids.set(first, { dir: true }); else kids.set(first, { size: Buffer.isBuffer(sh.files[n]) ? sh.files[n].length : sh.files[n].size }); }
        for (const [k, v] of kids) items.push({ href: root + '/' + (rel ? rel + '/' : '') + k + (v.dir ? '/' : ''), dir: v.dir, size: v.size });
        req.resume(); return send(207, xml(token, items), { 'Content-Type': 'application/xml; charset=utf-8' });
      }
      if (req.method === 'GET') { const f = sh.files[rel]; if (!f) return send(404, 'nf'); if (!Buffer.isBuffer(f)) return send(500, 'too big for test'); return send(200, f, { 'Content-Type': 'application/octet-stream', 'Content-Length': f.length }); }
    }
    if ((m = /^\/nc\/s\/(\w+)$/.exec(p))) return S.shares[m[1]] ? send(200, '<html><input type="password" name="password"></html>', { 'Content-Type': 'text/html' }) : send(404, 'nf');
    if ((m = /^\/nc\/s\/(\w+)\/download$/.exec(p))) { const sh = S.shares[m[1]]; if (!sh) return send(404, ''); return send(200, writeZip(new Map(Object.entries(sh.files))), { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="jagamine.zip"' }); }
    // riigihangete register
    if (p === '/rhr/rhr/api/public/v1/procurement/11125485/header-info') return json(200, { referenceNumber: '318356', procurementName: 'Riigitee nr 19270 Suigu-Tootsi tee km 3,296 asuv Uru (749) silla ja selle pealesõitude remont', contractingAuthorityName: 'Transpordiamet', contractingAuthorityCode: '70001490', submissionDate: '2026-12-18T11:00:00+02:00', hasSourceDocuments: true });
    if (p === '/rhr/rhr/api/public/v1/procurement/11125485/latest-version') return json(200, { value: 99887766 });
    if (p === '/rhr/rhr/api/public/v1/proc-vers/99887766/general-info') return json(200, { cost: 450000, procurementCpvDtos: [{ code: '45221111-3', name: 'Maanteesildade ehitustööd' }], shortDescription: 'Uru silla ja pealesõitude remont.', startDate: '2027-03-01T00:00:00', endDate: '2027-08-01T00:00:00' });
    if (p === '/rhr/rhr/api/public/v1/procurement/11125485/documents-temp-url') return json(200, { value: '/rhr/api/public/v1/temp/abc123/dokumendid.zip' });
    if (p === '/rhr/rhr/api/public/v1/temp/abc123/dokumendid.zip') return send(200, pkg, { 'Content-Type': 'application/zip', 'Content-Length': pkg.length });
    if (p.startsWith('/rhr/rhr/api/public/v1/procurement/')) return json(404, { message: 'not found' });
    // Google Drive: suur fail → kinnitusleht → drive.usercontent.google.com
    if (p === '/drive/uc' && u.searchParams.get('id') === 'FILEabc123456') return send(200, '<html><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="FILEabc123456"><input type="hidden" name="export" value="download"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form></html>', { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'NID=1; path=/' });
    if (p === '/dlu/download' && u.searchParams.get('confirm') === 't' && u.searchParams.get('uuid') === 'u-1') return send(200, SELETUS, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Seletuskiri (Drive).pdf"' });
    // Dropbox
    if (p === '/dropbox/scl/fi/xyz/Eritingimused.pdf') return u.searchParams.get('dl') === '1' ? send(200, ERI, { 'Content-Type': 'application/pdf', 'Content-Disposition': "attachment; filename*=UTF-8''..%2F..%2FEritingimused.pdf" }) : send(200, '<html>eelvaade</html>', { 'Content-Type': 'text/html' });
    // otsene fail, suur fail, SSRF ümbersuunamine
    if (p === '/files/suur.pdf') { res.writeHead(200, { 'Content-Type': 'application/pdf' }); const chunk = Buffer.alloc(256 * 1024, 65); let n = 0; const w = () => { while (n < 12) { n++; if (!res.write(chunk)) return res.once('drain', w); } res.end(); }; return w(); }
    if (p === '/files/evil') return send(302, '', { Location: `http://127.0.0.1:${srv.address().port}/secret` });
    if (p === '/secret') return send(200, 'SALADUS');
    send(404, 'not found ' + p);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { const base = `http://127.0.0.1:${srv.address().port}`; S.base = base;
    S.map = [['maps.app.goo.gl', '/gl'], ['www.google.com', '/google'], ['consent.google.com', '/google'], ['pilv.transpordiamet.ee', '/nc'], ['pilv.example.ee', '/nc'], ['riigihanked.riik.ee', '/rhr'], ['drive.google.com', '/drive'], ['drive.usercontent.google.com', '/dlu'], ['www.dropbox.com', '/dropbox'], ['files.example.ee', '/files']].map(([h, pre]) => `${h}=${base}${pre}`).join(',');
    r({ srv, S, base }); }));
}

module.exports = { fakeInternet, MAIL, mkPdf, SELETUS, LKPDF, ERI, GEO, KULU };
