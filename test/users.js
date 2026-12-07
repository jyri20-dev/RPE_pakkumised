'use strict';
// Kasutajate ja e-posti integratsioonitest: võlts-SMTP server + rakenduse server ajutises kaustas.
const assert = require('assert');
const net = require('net');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

const mails = [];
const smtp = net.createServer(s => {
  let data = false, buf = '';
  s.write('220 test ESMTP\r\n');
  s.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data) { if (line === '.') { data = false; s.write('250 OK\r\n'); } else mails[mails.length - 1] += line + '\n'; continue; }
      if (/^EHLO/i.test(line)) s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (/^AUTH PLAIN/i.test(line)) s.write('235 ok\r\n');
      else if (/^MAIL|^RCPT/i.test(line)) s.write('250 OK\r\n');
      else if (/^DATA/i.test(line)) { data = true; mails.push(''); s.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end(); }
    }
  });
});

(async () => {
  await new Promise(r => smtp.listen(0, r));
  const sport = smtp.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpeu-'));
  fs.writeFileSync(path.join(dir, 'seaded.json'), JSON.stringify({ pw: null }));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: port, DATA_DIR: dir }), stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 900));
  const B = `http://127.0.0.1:${port}/api/`;
  let cookie = '';
  const call = async (p, method = 'GET', body, ck = cookie) => {
    const r = await fetch(B + p, { method, headers: Object.assign({ cookie: ck }, method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc && ck === cookie) cookie = (/rpe_sid=([^;]*)/.exec(sc) || [])[0] || '';
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  try {
    let r = await call('mina'); assert.ok(r.j.seadistus, 'algul seadistus');
    assert.strictEqual((await call('pakkumised')).s, 401, 'ilma kasutajata lukus');
    r = await call('seadistus', 'POST', { nimi: 'Admin', email: 'Admin@RPE.ee', password: 'salasona1' }); assert.strictEqual(r.s, 200);
    const adminCookie = cookie;
    assert.strictEqual((await call('seadistus', 'POST', { nimi: 'X', email: 'x@x.ee', password: 'salasona1' })).s, 409, 'teist korda ei saa');
    r = await call('seaded', 'PUT', { smtp_host: '127.0.0.1', smtp_port: sport, smtp_secure: 'none', smtp_user: 'u', smtp_pass: 'p', smtp_from: 'info@rpe.ee', app_url: 'http://nas:8573' }); assert.strictEqual(r.s, 200);
    assert.ok(!JSON.stringify(r.j).includes('"p"') && r.j.hasSmtpPass, 'SMTP parool ei tule tagasi');
    r = await call('kasutajad', 'POST', { nimi: 'Mari', email: 'mari@rpe.ee', roll: 'kasutaja', kutse: true }); assert.strictEqual(r.s, 201); assert.strictEqual(r.j.kiri, 'saadetud');
    const mail = mails.pop(); const body = Buffer.from(mail.split('Content-Transfer-Encoding: base64\n\n')[1].split('\n\n')[0].replace(/\n/g, ''), 'base64').toString();
    const tok = (/#\/taasta\/([a-f0-9]{48})/.exec(body) || [])[1]; assert.ok(tok && body.includes('http://nas:8573'), 'kutse link');
    cookie = '';
    assert.strictEqual((await call('taasta', 'POST', { token: tok, password: 'lühike' })).s, 400, 'liiga lühike');
    r = await call('taasta', 'POST', { token: tok, password: 'marisala1' }); assert.strictEqual(r.s, 200); assert.strictEqual(r.j.kasutaja.roll, 'kasutaja');
    assert.strictEqual((await call('taasta', 'POST', { token: tok, password: 'marisala2' })).s, 400, 'link kehtib ühe korra');
    assert.strictEqual((await call('kasutajad')).s, 403, 'tavakasutaja ei näe kasutajaid');
    assert.strictEqual((await call('hinnakiri', 'PUT', [])).s, 403, 'tavakasutaja ei muuda hinnakirja');
    r = await call('pakkumised', 'POST', { nm: 'test' }); assert.strictEqual(r.j.koostaja, 'Mari');
    // vaikimisi õigused: tööajad suletud
    r = await call('mina'); assert.ok(!r.j.kasutaja.oigused.includes('tooajad') && r.j.kasutaja.oigused.includes('margid'), 'vaikeõigused');
    assert.strictEqual((await call('tooajad')).s, 403, 'tööajad vaikimisi suletud');
    const mariCookie = cookie;
    // unustatud parool
    cookie = '';
    // Host-päis ei mõjuta linki (aadress tuleb seadetest)
    r = await fetch(B + 'unustasin', { method: 'POST', headers: { 'Content-Type': 'application/json', Host: 'evil.example.com' }, body: JSON.stringify({ email: 'MARI@rpe.ee' }) }); assert.strictEqual(r.status, 200);
    await new Promise(r => setTimeout(r, 400));
    assert.ok(mails.length === 1, 'taastamiskiri'); assert.ok(!mails[0].includes('evil') , 'link ei kasuta Host-päist'); mails.pop();
    r = await call('unustasin', 'POST', { email: 'pole@rpe.ee' }); assert.strictEqual(r.s, 200); await new Promise(r => setTimeout(r, 300)); assert.strictEqual(mails.length, 0, 'tundmatule ei saadeta');
    assert.strictEqual((await call('login', 'POST', { email: 'x'.repeat(70000), password: 'x' })).s, 413, 'suur sisselogimispäring keeldutakse');
    assert.strictEqual((await call('login', 'POST', { email: 'mari@rpe.ee', password: 'vale' })).s, 401);
    assert.strictEqual((await call('login', 'POST', { email: 'mari@rpe.ee', password: 'marisala1' })).s, 200);
    // admin ei saa ennast alandada; viimast admini ei kustutata
    cookie = adminCookie;
    const list = (await call('kasutajad')).j; const adm = list.find(u => u.roll === 'admin');
    assert.strictEqual((await call('kasutajad/' + adm.id, 'PUT', { roll: 'kasutaja' })).s, 400);
    const mari = list.find(u => u.email === 'mari@rpe.ee');
    // admin annab ainult märgiloendaja
    r = await call('kasutajad/' + mari.id, 'PUT', { oigused: ['margid'] }); assert.deepStrictEqual(r.j.kasutaja.oigused, ['margid']);
    assert.strictEqual((await call('pakkumised', 'GET', undefined, mariCookie)).s, 403, 'pakkumised suletud');
    assert.strictEqual((await call('margid/hinnad', 'GET', undefined, mariCookie)).s, 200, 'märgid lubatud');
    assert.strictEqual((await call('logi', 'GET', undefined, mariCookie)).s, 403, 'logi suletud');
    r = await call('kasutajad/' + mari.id, 'PUT', { oigused: ['margid', 'tooajad'] });
    assert.strictEqual((await call('tooajad', 'GET', undefined, mariCookie)).s, 200, 'tööajad avatud');
    assert.strictEqual((await call('tooajad')).s, 200, 'admin näeb tööaegu');
    // e-posti muutmine tühistab kutse/taastamise lingi
    r = await call('kasutajad', 'POST', { nimi: 'Kati', email: 'kati@vale.ee', roll: 'admin', kutse: true });
    const km = mails.pop(); const kb = Buffer.from(km.split('Content-Transfer-Encoding: base64\n\n')[1].split('\n\n')[0].replace(/\n/g, ''), 'base64').toString();
    const ktok = (/#\/taasta\/([a-f0-9]{48})/.exec(kb) || [])[1];
    await call('kasutajad/' + r.j.kasutaja.id, 'PUT', { email: 'kati@rpe.ee' });
    assert.strictEqual((await call('taasta', 'POST', { token: ktok, password: 'katisala1' }, '')).s, 400, 'vana link kehtetu');
    assert.strictEqual((await call('kasutajad/' + mari.id, 'PUT', { aktiivne: false })).s, 200);
    assert.strictEqual((await call('login', 'POST', { email: 'mari@rpe.ee', password: 'marisala1' }, '')).s, 401, 'deaktiveeritud');
    assert.strictEqual((await call('kasutajad/' + mari.id, 'DELETE')).s, 200);
    const files = fs.readdirSync(dir).map(f => fs.statSync(path.join(dir, f)).isFile() ? fs.readFileSync(path.join(dir, f), 'utf8') : '').join('');
    assert.ok(!files.includes('marisala1') && !files.includes(tok), 'paroolid ja tokenid ainult räsina');
    // NAS-i pakett: veebis adminiks ei saa; DSM-i viisardi fail loob admini ja kustutatakse
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'rpep-')), d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'rpep-'));
    fs.writeFileSync(path.join(d3, 'admin-seadistus.json'), JSON.stringify({ nimi: 'DSM Admin', email: 'dsm@rpe.ee', password: 'dsmsalasona' }));
    const p2 = port + 1, p3 = port + 2;
    const s2 = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: p2, DATA_DIR: d2, RPE_PAKETT: '1' }), stdio: 'ignore' });
    const s3 = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: p3, DATA_DIR: d3, RPE_PAKETT: '1' }), stdio: 'ignore' });
    await new Promise(r => setTimeout(r, 900));
    try {
      const j = async (pp, p, m, b) => { const r = await fetch(`http://127.0.0.1:${pp}/api/${p}`, { method: m || 'GET', headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
      assert.ok((await j(p2, 'mina')).j.pakett, 'paketirežiim');
      assert.strictEqual((await j(p2, 'seadistus', 'POST', { nimi: 'X', email: 'x@x.ee', password: 'salasona1' })).s, 403, 'veebis adminiks ei saa');
      assert.strictEqual((await j(p3, 'login', 'POST', { email: 'dsm@rpe.ee', password: 'dsmsalasona' })).s, 200, 'viisardi admin');
      assert.ok(!fs.existsSync(path.join(d3, 'admin-seadistus.json')), 'viisardi fail kustutatud');
    } finally { s2.kill(); s3.kill(); }
    console.log('OK – kasutajate testid läbitud');
  } finally { srv.kill(); smtp.close(); }
})().catch(e => { console.error(e); process.exit(1); });
