'use strict';
// abimoodul (pole iseseisev test): rakenduse käivitamine ajutises kaustas, API väljakutsed ja võlts-SMTP server.
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

// Käivitab server.js-i; admin luuakse (POST /api/seadistus). Tagastab { call, port, dir, stop, cookie }.
async function startApp({ env = {}, dir, admin = true, log = false } = {}) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'rpew4-'));
  if (!fs.existsSync(path.join(dir, 'seaded.json'))) fs.writeFileSync(path.join(dir, 'seaded.json'), JSON.stringify({ pw: null }));
  const port = await freePort();
  const out = [];
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: dir, RPE_PAKETT: '' }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', d => { out.push(String(d)); if (log) process.stdout.write(d); });
  child.stderr.on('data', d => { out.push(String(d)); if (log) process.stderr.write(d); });
  const B = `http://127.0.0.1:${port}/api/`;
  const app = { port, dir, child, out, cookie: '' };
  app.raw = (p, method = 'GET', body, ck) => fetch(B + p, { method, headers: Object.assign({ cookie: ck === undefined ? app.cookie : ck }, method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), body: body === undefined ? undefined : JSON.stringify(body) });
  app.call = async (p, method = 'GET', body, ck) => { const r = await app.raw(p, method, body, ck); const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; } return { status: r.status, data: j, headers: r.headers }; };
  for (let i = 0; i < 100; i++) { try { const r = await fetch(B + 'mina'); if (r.ok) break; } catch (e) { /* käivitub */ } await new Promise(r => setTimeout(r, 100)); }
  if (admin) {
    const r = await fetch(B + 'seadistus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nimi: 'Adam Admin', email: 'admin@rpe.ee', password: 'salasona123' }) });
    if (r.status !== 200) throw new Error('admini loomine: ' + r.status + ' ' + await r.text());
    app.cookie = (/rpe_sid=[a-f0-9]+/.exec(r.headers.get('set-cookie') || '') || [''])[0];
  }
  app.login = async (email, password) => { const r = await fetch(B + 'login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); return (/rpe_sid=[a-f0-9]+/.exec(r.headers.get('set-cookie') || '') || [''])[0]; };
  app.stop = () => new Promise(r => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill(); setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) { /* */ } }, 3000); });
  app.alive = () => child.exitCode === null;
  return app;
}

// Võlts-SMTP: kogub kirjad { from, to: [], data }
async function fakeSmtp() {
  const mails = [];
  const srv = net.createServer(s => {
    let data = false, buf = '', cur = null;
    s.write('220 test ESMTP\r\n');
    s.on('data', d => {
      buf += d.toString('utf8'); let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === '.') { data = false; mails.push(cur); s.write('250 OK\r\n'); } else cur.data += line + '\n'; continue; }
        if (/^EHLO/i.test(line)) s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (/^AUTH PLAIN/i.test(line)) s.write('235 ok\r\n');
        else if (/^MAIL FROM:/i.test(line)) { cur = { from: line.slice(10), to: [], data: '' }; s.write('250 OK\r\n'); }
        else if (/^RCPT TO:/i.test(line)) { cur.to.push(line.slice(8).replace(/[<>]/g, '')); s.write('250 OK\r\n'); }
        else if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end(); }
        else s.write('250 OK\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  // kirja tekstiosa (base64) lahti
  const textOf = m => { const parts = m.data.split(/\n--b[a-f0-9]+/); const t = parts.find(p => /text\/plain/.test(p)); if (!t) return ''; const b = t.split('\n\n').slice(1).join('').replace(/\s/g, ''); return Buffer.from(b, 'base64').toString('utf8'); };
  return { port: srv.address().port, mails, textOf, close: () => new Promise(r => srv.close(r)) };
}

let n = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); n++; console.log('  ✓', name); }
  catch (e) { failed++; console.error('  ✗', name, '\n   ', e && e.stack || e); }
}
const done = label => { console.log(failed ? `${label}: ${failed} VIGA (${n} OK)` : `${label} OK (${n})`); if (failed) process.exitCode = 1; return failed; };

module.exports = { startApp, fakeSmtp, freePort, t, done };
