'use strict';
// IMAP-klient (lib/imap.js) võlts-IMAP-serveri vastu ning päringud e-postist läbi kogu rakenduse (lib/intake.js, /api/epost/*, /api/eml).
// Käivita: node test/w4imap.js
const assert = require('assert');
const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const { Imap, mutf7, unmutf7 } = require('../lib/imap');
const { startApp, freePort, t, done } = require('./_w4abi');

// Iseallkirjastatud testisertifikaat tehakse käivitamisel (openssl); kui opensslit pole, jäetakse TLS-i testid vahele
let KEY = null, CERT = null;
try {
  const d = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rpew4tls-'));
  require('child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(d, 'k.pem'), '-out', path.join(d, 'c.pem'), '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  KEY = fs.readFileSync(path.join(d, 'k.pem')); CERT = fs.readFileSync(path.join(d, 'c.pem')); fs.rmSync(d, { recursive: true, force: true });
} catch (e) { console.log('  (openssl puudub – TLS-i testid jäetakse vahele)'); }
const F = n => fs.readFileSync(path.join(__dirname, 'mime', n));
const USER = 'paringud@rpe.ee', PASS = 'Parool õ1"\\';

// ---------- võlts-IMAP server ----------
function fakeImap(o = {}) {
  const caps = o.caps || ['IMAP4rev1', 'AUTH=PLAIN', 'SASL-IR', 'MOVE', 'UIDPLUS', 'IDLE'];
  const folders = new Map([['INBOX', { msgs: [], next: 1 }]]);
  const srv = { folders, log: [], conns: 0 };
  srv.add = (raw, flags = [], folder = 'INBOX') => { const f = folders.get(folder); const m = { uid: f.next++, raw: Buffer.from(raw), flags: new Set(flags) }; f.msgs.push(m); return m.uid; };
  const unq = s => s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s;
  const toks = s => { const out = []; const re = /"((?:[^"\\]|\\.)*)"|\(([^)]*)\)|(\S+)/g; let m; while ((m = re.exec(s))) out.push(m[1] !== undefined ? unq('"' + m[1] + '"') : m[2] !== undefined ? '(' + m[2] + ')' : m[3]); return out; };
  const inSet = (set, uid, max) => set.split(',').some(p => { const [a, b] = p.split(':'); const lo = +a, hi = b === undefined ? +a : b === '*' ? max : +b; return uid >= Math.min(lo, hi) && uid <= Math.max(lo, hi); });
  function session(sock) {
    srv.conns++;
    let buf = Buffer.alloc(0), authed = false, sel = null, pend = null;
    const w = s => {
      const b = Buffer.isBuffer(s) ? s : Buffer.from(s, 'latin1');
      if (!o.split) return sock.write(b);
      for (let i = 0; i < b.length; i += 7) sock.write(b.slice(i, i + 7)); // vastus väikeste tükkidena
    };
    w(`* OK [CAPABILITY ${caps.join(' ')}] Fake IMAP valmis\r\n`);
    const onData = d => {
      buf = Buffer.concat([buf, d]); let i;
      while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i).toString('utf8'); buf = buf.slice(i + 2); handle(line); }
    };
    sock.on('data', onData); sock.on('error', () => {});
    const okPlain = (tag, b64) => { const p = Buffer.from(b64, 'base64').toString('utf8').split('\0'); if (p[1] === USER && p[2] === PASS) { authed = true; w(`${tag} OK [CAPABILITY ${caps.join(' ')}] Logged in\r\n`); } else w(`${tag} NO [AUTHENTICATIONFAILED] Authentication failed.\r\n`); };
    function handle(line) {
      srv.log.push(line);
      if (pend) { const tag = pend; pend = null; return okPlain(tag, line); }
      const m = /^(\S+) (?:(UID) )?(\S+) ?(.*)$/i.exec(line); if (!m) return w('* BAD parse\r\n');
      const tag = m[1], cmd = (m[2] ? 'UID ' : '') + m[3].toUpperCase(), a = toks(m[4] || '');
      if (o.hang && cmd === o.hang) return; // ei vasta kunagi
      const f = sel && folders.get(sel);
      switch (cmd) {
        case 'CAPABILITY': w(`* CAPABILITY ${caps.join(' ')}\r\n${tag} OK done\r\n`); break;
        case 'STARTTLS': {
          w(`${tag} OK Begin TLS\r\n`); sock.removeListener('data', onData);
          const ts = new tls.TLSSocket(sock, { isServer: true, key: KEY, cert: CERT });
          ts.on('data', onData); ts.on('error', () => {}); sock = ts; buf = Buffer.alloc(0); break;
        }
        case 'LOGIN': if (a[0] === USER && a[1] === PASS) { authed = true; w(`${tag} OK Logged in\r\n`); } else w(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`); break;
        case 'AUTHENTICATE': if (a[1]) okPlain(tag, a[1]); else { pend = tag; w('+ \r\n'); } break;
        case 'SELECT': {
          if (!authed) { w(`${tag} NO not authed\r\n`); break; }
          const name = a[0]; if (!folders.has(name)) { w(`${tag} NO [NONEXISTENT] Mailbox doesn't exist: ${name}\r\n`); break; }
          sel = name; w(`* ${folders.get(name).msgs.length} EXISTS\r\n* OK [UIDVALIDITY 777] UIDs valid\r\n${tag} OK [READ-WRITE] Select completed\r\n`); break;
        }
        case 'UID SEARCH': {
          const crit = a.join(' ').toUpperCase();
          const r = f.msgs.filter(x => crit === 'UNSEEN' ? !x.flags.has('\\Seen') : crit === 'UNDELETED' ? !x.flags.has('\\Deleted') : true).map(x => x.uid);
          w(`* SEARCH${r.length ? ' ' + r.join(' ') : ''}\r\n${tag} OK Search completed\r\n`); break;
        }
        case 'UID FETCH': {
          const max = Math.max(0, ...f.msgs.map(x => x.uid)); const items = a.slice(1).join(' ').toUpperCase();
          f.msgs.forEach((x, k) => {
            if (!inSet(a[0], x.uid, max)) return;
            if (/BODY\.PEEK\[\]/.test(items)) { if (x.uid % 2) { w(`* ${k + 1} FETCH (UID ${x.uid} BODY[] {${x.raw.length}}\r\n`); w(x.raw); w(')\r\n'); } else { w(`* ${k + 1} FETCH (BODY[] {${x.raw.length}}\r\n`); w(x.raw); w(` UID ${x.uid} FLAGS (${[...x.flags].join(' ')}))\r\n`); } }
            else w(`* ${k + 1} FETCH (UID ${x.uid} RFC822.SIZE ${x.raw.length})\r\n`);
          });
          w(`${tag} OK Fetch completed\r\n`); break;
        }
        case 'UID STORE': { const max = Math.max(0, ...f.msgs.map(x => x.uid)); const fl = (a[2] || '').replace(/[()]/g, '').split(' ').filter(Boolean); for (const x of f.msgs) if (inSet(a[0], x.uid, max)) fl.forEach(z => x.flags.add(z)); w(`${tag} OK Store completed\r\n`); break; }
        case 'LIST': { const n = a[1]; if (n === '') w('* LIST (\\Noselect) "/" ""\r\n'); else if (folders.has(n)) w(`* LIST () "/" "${n}"\r\n`); w(`${tag} OK List completed\r\n`); break; }
        case 'CREATE': if (folders.has(a[0])) w(`${tag} NO [ALREADYEXISTS] exists\r\n`); else { folders.set(a[0], { msgs: [], next: 1 }); w(`${tag} OK Create completed\r\n`); } break;
        case 'UID MOVE': case 'UID COPY': {
          if (cmd === 'UID MOVE' && !caps.includes('MOVE')) { w(`${tag} BAD Unknown command\r\n`); break; }
          const dst = folders.get(a[1]); if (!dst) { w(`${tag} NO [TRYCREATE] no such mailbox\r\n`); break; }
          const max = Math.max(0, ...f.msgs.map(x => x.uid)); const mv = f.msgs.filter(x => inSet(a[0], x.uid, max));
          for (const x of mv) dst.msgs.push({ uid: dst.next++, raw: x.raw, flags: new Set([...x.flags].filter(z => z !== '\\Deleted')) });
          if (cmd === 'UID MOVE') f.msgs = f.msgs.filter(x => !mv.includes(x));
          w(`${tag} OK ${cmd} completed\r\n`); break;
        }
        case 'UID EXPUNGE': { const max = Math.max(0, ...f.msgs.map(x => x.uid)); f.msgs = f.msgs.filter(x => !(x.flags.has('\\Deleted') && inSet(a[0], x.uid, max))); w(`${tag} OK Expunge completed\r\n`); break; }
        case 'LOGOUT': w(`* BYE Logging out\r\n${tag} OK Logout completed\r\n`); sock.end(); break;
        default: w(`${tag} BAD Unknown command ${cmd}\r\n`);
      }
    }
  }
  const server = o.tls ? tls.createServer({ key: KEY, cert: CERT }, session) : net.createServer(session);
  srv.listen = () => new Promise(r => server.listen(0, '127.0.0.1', () => { srv.port = server.address().port; r(srv); }));
  srv.close = () => new Promise(r => { server.close(() => r()); setTimeout(r, 200); });
  return srv;
}
const raw = (from, subject, body) => `From: ${from}\r\nTo: paringud@rpe.ee\r\nSubject: ${subject}\r\nDate: Mon, 7 Dec 2026 10:00:00 +0200\r\nMessage-ID: <${Math.random().toString(36).slice(2)}@test>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${body}\r\n`;

(async () => {
  await t('mutf7 kaustade nimed', () => {
    assert.strictEqual(mutf7('Töödeldud'), 'T&APYA9g-deldud');
    assert.strictEqual(mutf7('A&B'), 'A&-B');
    for (const s of ['Töödeldud', 'Päringud/2026', 'Ž & Š', 'INBOX']) assert.strictEqual(unmutf7(mutf7(s)), s);
  });
  await t('AUTH=PLAIN + SASL-IR (täpitähtedega parool), SELECT, SEARCH, literaalid tükkidena, STORE, MOVE kausta Töödeldud', async () => {
    const s = await fakeImap({ split: true }).listen();
    const body = 'Rida {12}\r\n* 3 FETCH (UID 99)\r\nA001 OK võlts\r\nlõpp õäöü';
    s.add(raw('a@b.ee', 'Üks', body)); s.add(raw('c@d.ee', 'Kaks', 'teine')); s.add(raw('e@f.ee', 'Vana', 'loetud'), ['\\Seen']);
    const c = await Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'none', timeout: 5000 });
    await c.login(USER, PASS);
    const box = await c.select('INBOX'); assert.strictEqual(box.exists, 3); assert.strictEqual(box.uidvalidity, '777');
    const uids = await c.search('UNSEEN'); assert.deepStrictEqual(uids, [1, 2]);
    const sz = await c.sizes(uids); assert.strictEqual(sz.get(1), s.folders.get('INBOX').msgs[0].raw.length);
    const msgs = await c.fetch(uids, 1);
    assert.deepStrictEqual(msgs.map(m => m.uid), [1, 2]);
    assert.ok(msgs[0].raw.equals(s.folders.get('INBOX').msgs[0].raw), 'literaal baitide kaupa sama (ka siis, kui sisus on „{12}“ ja „A001 OK“)');
    assert.ok(msgs[1].raw.equals(s.folders.get('INBOX').msgs[1].raw), 'UID pärast literaali');
    await c.addFlags([1], '\\Seen');
    assert.deepStrictEqual(await c.search('UNSEEN'), [2]);
    const f = await c.ensureFolder('Töödeldud'); assert.strictEqual(f, 'Töödeldud');
    assert.ok(s.folders.has('T&APYA9g-deldud'));
    await c.move([1, 2], f);
    assert.strictEqual(s.folders.get('INBOX').msgs.length, 1); assert.strictEqual(s.folders.get('T&APYA9g-deldud').msgs.length, 2);
    assert.strictEqual(await c.ensureFolder('Töödeldud'), 'Töödeldud', 'olemasolev kaust');
    await c.logout(); await s.close();
  });
  await t('LOGIN (ilma AUTH=PLAIN-ita), COPY + UID EXPUNGE (ilma MOVE-ita), vale parool, AUTHENTICATE jätkuga', async () => {
    const s = await fakeImap({ caps: ['IMAP4rev1', 'UIDPLUS'] }).listen();
    s.add(raw('a@b.ee', 'x', 'y')); s.add(raw('a@b.ee', 'x2', 'y2'));
    const bad = await Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'none', timeout: 5000 });
    await assert.rejects(bad.login(USER, 'vale'), e => e.kind === 'auth' && /Sisselogimine ebaõnnestus/.test(e.message) && /Invalid credentials/.test(e.message));
    bad.destroy();
    const c = await Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'none', timeout: 5000 });
    await assert.rejects(c.login(USER, PASS), /täpitähti/, 'LOGIN ei saa täpitähti saata');
    c.destroy();
    const s3 = await fakeImap({ caps: ['IMAP4rev1', 'AUTH=PLAIN', 'UIDPLUS'] }).listen(); s3.add(raw('a@b.ee', 'x', 'y')); s3.add(raw('a@b.ee', 'x2', 'y2'));
    const c3 = await Imap.connect({ host: '127.0.0.1', port: s3.port, secure: 'none', timeout: 5000 });
    await c3.login(USER, PASS); assert.ok(s3.log.some(l => /AUTHENTICATE PLAIN$/.test(l)), 'AUTHENTICATE ilma SASL-IR-ita');
    await c3.select('INBOX'); const f = await c3.ensureFolder('Töödeldud'); await c3.move([1], f);
    assert.ok(s3.log.some(l => /UID COPY 1 /.test(l)) && s3.log.some(l => /UID EXPUNGE 1$/.test(l)));
    assert.deepStrictEqual(s3.folders.get('INBOX').msgs.map(m => m.uid), [2]);
    await c3.logout(); await Promise.all([s.close(), s3.close()]);
  });
  if (KEY) await t('SSL/TLS ja STARTTLS iseallkirjastatud sertifikaadiga', async () => {
    const s = await fakeImap({ tls: true }).listen();
    await assert.rejects(Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'ssl', timeout: 5000 }), /sertifikaat/i);
    const c = await Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'ssl', allowSelfSigned: true, timeout: 5000 });
    await c.login(USER, PASS); assert.strictEqual((await c.select('INBOX')).exists, 0); await c.logout(); await s.close();
    const s2 = await fakeImap({ caps: ['IMAP4rev1', 'STARTTLS', 'AUTH=PLAIN'] }).listen();
    const c2 = await Imap.connect({ host: '127.0.0.1', port: s2.port, secure: 'starttls', allowSelfSigned: true, timeout: 5000 });
    await c2.login(USER, PASS); await c2.select('INBOX'); await c2.logout();
    assert.ok(s2.log.includes('A001 CAPABILITY') || s2.log.some(l => /STARTTLS/.test(l)));
    const s3 = await fakeImap({ caps: ['IMAP4rev1'] }).listen();
    await assert.rejects(Imap.connect({ host: '127.0.0.1', port: s3.port, secure: 'starttls', timeout: 5000 }), /STARTTLS/);
    await Promise.all([s2.close(), s3.close()]);
  });
  await t('aegumine, suletud port, olematu kaust', async () => {
    const s = await fakeImap({ hang: 'SELECT' }).listen();
    const c = await Imap.connect({ host: '127.0.0.1', port: s.port, secure: 'none', timeout: 400 });
    await c.login(USER, PASS);
    const t0 = Date.now(); await assert.rejects(c.select('INBOX'), /aegus/); assert.ok(Date.now() - t0 < 3000);
    await s.close();
    const p = await freePort();
    await assert.rejects(Imap.connect({ host: '127.0.0.1', port: p, secure: 'none', timeout: 2000 }), /ei võta ühendust vastu/);
    const s2 = await fakeImap().listen();
    const c2 = await Imap.connect({ host: '127.0.0.1', port: s2.port, secure: 'none', timeout: 2000 }); await c2.login(USER, PASS);
    await assert.rejects(c2.select('Olematu'), /Kausta „Olematu“ ei saa avada/); await c2.logout(); await s2.close();
  });

  // ---------- kogu rakendus ----------
  const im = await fakeImap().listen();
  const outlook = F('outlook-multipart.eml'), fwd = F('forward-rfc822.eml'), w1257 = F('win1257.eml');
  im.add(outlook); im.add(fwd); im.add(w1257); im.add(raw('spam@evil.example', 'Osta!', 'reklaam')); im.add(raw('vana@nordecon.ee', 'Juba loetud', 'x'), ['\\Seen']);
  const app = await startApp({ env: { RPE_AJASTAJA_MS: '0' } });
  try {
    const imapCfg = { imap_on: true, imap_host: '127.0.0.1', imap_port: String(im.port), imap_secure: 'none', imap_user: USER, imap_pass: PASS, imap_lubatud: 'nordecon.ee, @rpe.ee, teedeehitus.ee', imap_intervall: 60 };
    await t('seaded: admin salvestab, parool ainult kirjutatav, vigased väärtused', async () => {
      let r = await app.call('automaatika', 'PUT', imapCfg); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.seaded.imap_pass, undefined); assert.strictEqual(r.data.seaded.has_imap_pass, true); assert.strictEqual(r.data.seaded.imap_kaust, 'INBOX');
      r = await app.call('seaded'); assert.ok(!JSON.stringify(r.data).includes(PASS.slice(0, 6)), 'parool ei lähe /api/seaded vastusesse');
      assert.ok(!JSON.stringify((await app.call('automaatika')).data).includes('Parool'));
      r = await app.call('automaatika', 'PUT', { imap_port: '99999' }); assert.strictEqual(r.status, 400); assert.ok(/Port/.test(r.data.error));
      r = await app.call('automaatika', 'PUT', { imap_secure: 'xyz' }); assert.strictEqual(r.status, 400);
      r = await app.call('automaatika', 'PUT', { tv_kell: '25:00' }); assert.strictEqual(r.status, 400); assert.ok(/HH:MM/.test(r.data.error));
    });
    await t('ühenduse test', async () => {
      const r = await app.call('epost/test', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.kirju, 5); assert.strictEqual(r.data.ootel, 4);
    });
    let list;
    await t('postkasti kontroll: 3 päringut → 3 mustandit (koostaja „E-post“), võõras saatja vahele, kirjad loetuks', async () => {
      const r = await app.call('epost/kontrolli', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.uusi, 3, JSON.stringify(r.data)); assert.strictEqual(r.data.pakkumisi, 3); assert.strictEqual(r.data.vahele, 1);
      list = (await app.call('pakkumised')).data;
      assert.strictEqual(list.length, 3);
      assert.ok(list.every(o => o.koostaja === 'E-post' && o.staatus === 'mustand' && o.uusEpost === true && /^RPE-\d{4}-\d{3}$/.test(o.nr)));
      assert.deepStrictEqual(list.map(o => o.rh).sort(), ['', '318356', '318466']);
      assert.ok(im.folders.get('INBOX').msgs.every(m => m.flags.has('\\Seen')));
      const k = list.find(o => o.rh === '318466'); assert.strictEqual(k.dl, '2026-12-16'); assert.strictEqual(k.kl, 'Nordecon AS');
    });
    await t('pakkumine: kululoend manusest, algne kiri, märkus; .eml allalaadimine', async () => {
      const k = list.find(o => o.rh === '318466');
      const o = (await app.call('pakkumised/' + k.id)).data;
      assert.ok(o.xlsx && /^[a-f0-9]{16}$/.test(o.xlsx.fileId), 'kliendi kululoend seotud'); assert.ok(o.kl_rows.length > 1);
      assert.strictEqual(o.epost.saatja, 'Mari Maasikas <mari.maasikas@nordecon.ee>'); assert.ok(/Kulli/.test(o.epost.teema));
      assert.deepStrictEqual(o.epost.manused, ['Kulli_kululoend_Märt.xlsx', 'Seletskiri Kulli.pdf']);
      assert.ok(/^Päring saabus e-postiga: Mari Maasikas/.test(o.markus));
      assert.ok(o.allikas && /318466/.test(o.allikas.kiri)); assert.ok(o.logId);
      const r = await app.raw('epost/kiri/' + o.epost.fail); assert.strictEqual(r.status, 200);
      assert.ok(Buffer.from(await r.arrayBuffer()).equals(outlook));
      assert.strictEqual((await app.call('epost/kiri/..%2Fseaded.json')).status, 404);
      const u = list.find(x => x.rh === '318356'); const uo = (await app.call('pakkumised/' + u.id)).data;
      assert.strictEqual(uo.la, 'Ajutised foorid'); assert.ok(uo.xlsx, 'edastatud kirja kululoend');
      const log = (await app.call('logi/tegevused?q=e-post')).data;
      assert.ok(log.some(x => x.a === 'Päring e-postist' && x.k === 'E-post' && /RPE-/.test(x.i)));
      assert.ok(log.some(x => x.a === 'Pakkumine loodud' && x.k === 'E-post'));
    });
    await t('teine kontroll: uusi pole; muutmise järel märk „Uus e-postist“ kaob', async () => {
      const r = await app.call('epost/kontrolli', 'POST', {}); assert.strictEqual(r.data.uusi, 0);
      const k = list[0]; const o = (await app.call('pakkumised/' + k.id)).data;
      const p = await app.call('pakkumised/' + k.id, 'PUT', Object.assign(o, { nm: o.nm + ' muudetud' })); assert.strictEqual(p.status, 200);
      const l2 = (await app.call('pakkumised')).data; assert.strictEqual(l2.find(x => x.id === k.id).uusEpost, undefined);
      const st = (await app.call('automaatika')).data.epost; assert.strictEqual(st.kirjad.filter(x => x.pakkumised).length, 3); assert.ok(st.kirjad.some(x => /lubatud/.test(x.vahele || '')));
    });
    await t('„Tõsta kausta“: töödeldud kiri liigub kausta Töödeldud', async () => {
      await app.call('automaatika', 'PUT', { imap_parast: 'kausta', imap_lubatud: '' });
      im.add(F('html-only.eml'));
      const r = await app.call('epost/kontrolli', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.uusi, 2, 'kausta-režiimis töödeldakse kõik kaustas olevad (ka varem loetud) kirjad');
      const dst = im.folders.get('T&APYA9g-deldud'); assert.ok(dst && dst.msgs.length === 2); assert.strictEqual(im.folders.get('INBOX').msgs.length, 4, 'varem töödeldud (loetuks märgitud) jäävad INBOX-i');
      assert.ok(!im.folders.get('INBOX').msgs.some(m => /Kõrgessaare|S\/VyZ2Vzc2FhcmUg/.test(m.raw.toString('latin1'))));
      assert.strictEqual((await app.call('pakkumised')).data.length, 5);
    });
    await t('.eml üleslaadimine „Uus päringust“ jaoks; .msg selge veateatega', async () => {
      let r = await app.call('eml', 'POST', { name: 'kiri.eml', data: outlook.toString('base64') });
      assert.strictEqual(r.status, 200); assert.ok(/318466/.test(r.data.text)); assert.deepStrictEqual(r.data.files.map(f => f.name), ['Kulli_kululoend_Märt.xlsx', 'Seletskiri Kulli.pdf']);
      assert.strictEqual(r.data.teema, 'Hinnapäring – hange nr 318466 „Kulli silla ümberehitus“');
      r = await app.call('eml', 'POST', { name: 'kiri.msg', data: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0]).toString('base64') });
      assert.strictEqual(r.status, 400); assert.ok(/\.msg/.test(r.data.error) && r.data.msg);
    });
    await t('õigused: tavakasutaja ei näe seadeid ega käivita kontrolli, aga saab .eml-i lugeda', async () => {
      const u = await app.call('kasutajad', 'POST', { nimi: 'Kati Kask', email: 'kati@rpe.ee', roll: 'kasutaja', password: 'katiparool1' }); assert.strictEqual(u.status, 201);
      const ck = await app.login('kati@rpe.ee', 'katiparool1');
      assert.strictEqual((await app.call('automaatika', 'GET', undefined, ck)).status, 403);
      assert.strictEqual((await app.call('automaatika', 'PUT', { imap_on: false }, ck)).status, 403);
      assert.strictEqual((await app.call('epost/kontrolli', 'POST', {}, ck)).status, 403);
      assert.strictEqual((await app.call('varukoopia/kohe', 'POST', {}, ck)).status, 403);
      assert.strictEqual((await app.call('eml', 'POST', { name: 'a.eml', data: outlook.toString('base64') }, ck)).status, 200);
      assert.strictEqual((await app.call('automaatika', 'GET', undefined, '')).status, 401);
      // sisemist kasutajat ei saa väljast teeselda
      assert.strictEqual((await app.call('pakkumised', 'GET', undefined, 'rpe_sid=00')).status, 401);
    });
    await t('IMAP-server maas: selge viga, server töötab edasi, viga tegevuste logis', async () => {
      await app.call('automaatika', 'PUT', { imap_port: String(await freePort()) });
      const r = await app.call('epost/kontrolli', 'POST', {}); assert.strictEqual(r.status, 502); assert.ok(/ühendust/.test(r.data.error), r.data.error);
      assert.ok(app.alive()); assert.strictEqual((await app.call('mina')).status, 200);
      const a = (await app.call('automaatika')).data; assert.strictEqual(a.olek.epost.ok, false); assert.strictEqual(a.epost.viimane.ok, false);
      const h = (await app.call('haldus')).data; assert.ok(h.epost.on && /ühendust/.test(h.epost.viga));
    });
  } finally { await app.stop(); }

  await t('ajastaja kontrollib postkasti ise (RPE_AJASTAJA_MS)', async () => {
    const im2 = await fakeImap().listen(); im2.add(F('win1257.eml'));
    const a2 = await startApp({ env: { RPE_AJASTAJA_MS: '200' } });
    try {
      const r = await a2.call('automaatika', 'PUT', { imap_on: true, imap_host: '127.0.0.1', imap_port: String(im2.port), imap_secure: 'none', imap_user: USER, imap_pass: PASS, imap_intervall: 1 });
      assert.strictEqual(r.status, 200);
      let l = []; for (let i = 0; i < 50 && !l.length; i++) { await new Promise(z => setTimeout(z, 100)); l = (await a2.call('pakkumised')).data; }
      assert.strictEqual(l.length, 1); assert.strictEqual(l[0].koostaja, 'E-post'); assert.strictEqual(l[0].dl, '2026-12-18');
      const st = JSON.parse(fs.readFileSync(path.join(a2.dir, 'ajastaja.json'), 'utf8')); assert.ok(st.jobs.epost.last);
    } finally { await a2.stop(); await im2.close(); }
  });
  await im.close();
  done('IMAP ja e-posti päringute testid');
})();
