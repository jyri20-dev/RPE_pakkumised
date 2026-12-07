'use strict';
// abimoodul: Microsofti sisselogimise (device code) ja Graphi jäljendus testidele ja kujunduse kontrolliks
const http = require('http');

const CLIENT = '0f0e0d0c-1234-4abc-9def-0123456789ab';
const MIME = [
  'From: "Lauri Lodjak" <lauri@inf.ee>', 'To: hando@rpe.ee', 'Subject: =?utf-8?Q?Hinnap=C3=A4ring_Uru_sild?=', 'Date: Mon, 07 Dec 2026 09:12:00 +0200',
  'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="b1"', '', '--b1', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '',
  'Tere!', 'Palun hinnapakkumist ajutisele liikluskorraldusele Uru silla remondil. Ehitus kestab 5 kuud, sild remonti.', 'Pakkumise tähtaeg 14.12.2026.', '',
  '--b1', 'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; name="kululoend.xlsx"', 'Content-Disposition: attachment; filename="kululoend.xlsx"', 'Content-Transfer-Encoding: base64', '',
  Buffer.from('PK\x03\x04 test-xlsx-content '.repeat(40)).toString('base64'), '--b1--', ''
].join('\r\n');

function startMock() {
  let approved = false, refreshed = 0, search = null;
  const msgs = [
    { id: 'AAMkAGI2TAAA1', subject: 'Hinnapäring Uru sild', from: { emailAddress: { name: 'Lauri Lodjak', address: 'lauri@inf.ee' } }, receivedDateTime: '2026-12-07T07:12:00Z', hasAttachments: true, bodyPreview: 'Tere! Palun hinnapakkumist ajutisele liikluskorraldusele Uru silla remondil.', isRead: false },
    { id: 'AAMkAGI2TAAA2', subject: 'RE: Tallinna mnt tööd', from: { emailAddress: { name: 'Mari Maasikas', address: 'mari@ehitus.ee' } }, receivedDateTime: '2026-12-05T11:40:00Z', hasAttachments: false, bodyPreview: 'Aitäh, vaatame pakkumise üle ja anname teada.', isRead: true }
  ];
  const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', c => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x'); const f = new URLSearchParams(body);
      if (req.method === 'POST' && /\/oauth2\/v2\.0\/devicecode$/.test(u.pathname)) {
        if (f.get('client_id') !== CLIENT) return json(res, 400, { error: 'unauthorized_client', error_description: "AADSTS700016: Application with identifier 'x' was not found in the directory. Trace ID: 1" });
        return json(res, 200, { device_code: 'DEV1', user_code: 'ABCD-1234', verification_uri: 'https://microsoft.com/devicelogin', expires_in: 900, interval: 2 });
      }
      if (req.method === 'POST' && /\/oauth2\/v2\.0\/token$/.test(u.pathname)) {
        const g = f.get('grant_type');
        if (/device_code$/.test(g)) return approved ? (approved = false, json(res, 200, { access_token: 'ACCESS1', refresh_token: 'REFRESH1', expires_in: 3600 })) : json(res, 400, { error: 'authorization_pending' });
        if (g === 'refresh_token') { if (f.get('refresh_token') === 'REVOKED') return json(res, 400, { error: 'invalid_grant', error_description: 'AADSTS70008: expired' }); refreshed++; return json(res, 200, { access_token: 'ACCESS2', refresh_token: 'REFRESH2', expires_in: 3600 }); }
        return json(res, 400, { error: 'unsupported_grant_type' });
      }
      if (!/^Bearer ACCESS\d$/.test(req.headers.authorization || '')) return json(res, 401, { error: { code: 'InvalidAuthenticationToken', message: 'token' } });
      const p = decodeURIComponent(u.pathname);
      if (p === '/v1.0/me') return json(res, 200, { displayName: 'Hando Hanschmidt', mail: 'hando@rpe.ee' });
      if (p === '/v1.0/me/mailFolders/inbox' && !u.searchParams.has('$top')) return json(res, 200, { id: 'INBOX', displayName: 'Postkast' });
      if (p === '/v1.0/me/mailFolders') return json(res, 200, { value: [{ id: 'INBOX', displayName: 'Postkast', totalItemCount: 2, childFolderCount: 1 }, { id: 'SENT', displayName: 'Saadetud', totalItemCount: 5, childFolderCount: 0 }] });
      if (p === '/v1.0/me/mailFolders/INBOX/childFolders') return json(res, 200, { value: [{ id: 'HP', displayName: 'Hinnapäringud', totalItemCount: 1 }] });
      if (/^\/v1\.0\/me\/(mailFolders\/[^/]+\/)?messages$/.test(p)) {
        search = u.searchParams.get('$search');
        const q = search ? search.replace(/"/g, '').toLowerCase() : '';
        return json(res, 200, { value: msgs.filter(m => !q || (m.subject + m.bodyPreview).toLowerCase().includes(q)) });
      }
      const m = /^\/v1\.0\/me\/messages\/([^/]+)\/\$value$/.exec(p);
      if (m) { if (!msgs.some(x => x.id === m[1])) return json(res, 404, { error: { message: 'nf' } }); res.writeHead(200, { 'Content-Type': 'message/rfc822', 'Content-Length': Buffer.byteLength(MIME) }); return res.end(MIME); }
      json(res, 404, { error: { message: 'tundmatu ' + p } });
    });
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok({
    url: 'http://127.0.0.1:' + srv.address().port, CLIENT,
    approve: () => { approved = true; }, refreshed: () => refreshed, lastSearch: () => search,
    close: () => new Promise(c => srv.close(c))
  })));
}
if (require.main === module) startMock().then(m => { console.log(m.url); setInterval(() => m.approve(), 4000); });
module.exports = { startMock };
