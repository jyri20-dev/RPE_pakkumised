'use strict';
// Ajastaja (lib/scheduler.js) võltskellaga ning tähtaegade meeldetuletused (lib/notify.js) võlts-SMTP-ga läbi rakenduse.
// Käivita: node test/w4sched.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeScheduler, tallinn, tallinnToUtc } = require('../lib/scheduler');
const notify = require('../lib/notify');
const { startApp, fakeSmtp, t, done } = require('./_w4abi');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpew4s-'));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

(async () => {
  await t('Eesti aeg: talve- ja suveaeg, üleminekupäevad', () => {
    assert.strictEqual(new Date(tallinnToUtc('2026-12-07', 8, 0)).toISOString(), '2026-12-07T06:00:00.000Z');
    assert.strictEqual(new Date(tallinnToUtc('2026-07-07', 8, 0)).toISOString(), '2026-07-07T05:00:00.000Z');
    assert.strictEqual(new Date(tallinnToUtc('2026-03-29', 8, 0)).toISOString(), '2026-03-29T05:00:00.000Z', 'suveaja algus');
    assert.strictEqual(new Date(tallinnToUtc('2026-10-25', 8, 0)).toISOString(), '2026-10-25T06:00:00.000Z', 'suveaja lõpp');
    assert.deepStrictEqual(tallinn(Date.UTC(2026, 11, 31, 22, 30)), { date: '2027-01-01', hh: 0, mm: 30, time: '00:30' });
  });
  await t('igapäevane töö kell 08:00: üks kord päevas, järgmine päev, taaskäivitus ei korda', async () => {
    const dir = tmp(); const file = path.join(dir, 'ajastaja.json');
    let T = Date.UTC(2026, 11, 7, 5, 59); let runs = 0;
    const mk = () => makeScheduler({ stateFile: file, now: () => T }).add({ name: 'd', daily: () => '08:00', run: async () => { runs++; return { n: runs }; } });
    const S = mk();
    await S.tick(); assert.strictEqual(runs, 0, '07:59 veel mitte');
    assert.strictEqual(S.status().d.next, Date.UTC(2026, 11, 7, 6, 0));
    T = Date.UTC(2026, 11, 7, 6, 0); await S.tick(); assert.strictEqual(runs, 1);
    await S.tick(); T += 30 * 60000; await S.tick(); assert.strictEqual(runs, 1, 'sama päev ainult üks kord');
    assert.strictEqual(S.status().d.next, Date.UTC(2026, 11, 8, 6, 0)); assert.deepStrictEqual(S.status().d.info, { n: 1 });
    const S2 = mk(); T = Date.UTC(2026, 11, 7, 7, 0); await S2.tick(); assert.strictEqual(runs, 1, 'pärast taaskäivitust sama päeva tööd ei korrata');
    T = Date.UTC(2026, 11, 8, 5, 59); await S2.tick(); assert.strictEqual(runs, 1);
    T = Date.UTC(2026, 11, 8, 6, 0, 30); await S2.tick(); assert.strictEqual(runs, 2, 'järgmine päev');
  });
  await t('vahelejäänud töö tehakse järele (catchUpH piires), keelatud töö ei käivitu', async () => {
    const file = path.join(tmp(), 'a.json'); let T = Date.UTC(2026, 11, 9, 7, 30); let a = 0, b = 0, c = 0;
    const S = makeScheduler({ stateFile: file, now: () => T })
      .add({ name: 'a', daily: () => '08:00', catchUpH: 4, run: () => { a++; } })
      .add({ name: 'b', daily: () => '08:00', catchUpH: 1, run: () => { b++; } })
      .add({ name: 'c', daily: () => null, run: () => { c++; } });
    await S.tick(); assert.deepStrictEqual([a, b, c], [1, 0, 0], '09:30: a teeb järele, b aken (1 h) möödas');
    assert.strictEqual(S.status().b.next, Date.UTC(2026, 11, 10, 6, 0)); assert.strictEqual(S.status().c.next, null);
  });
  await t('korduv töö (iga 5 min), vead ei peata, kattuvad käivitused ei kordu, käsitsi käivitus', async () => {
    const file = path.join(tmp(), 'b.json'); let T = Date.UTC(2026, 11, 7, 10, 0); let n = 0, fail = true; const errs = [];
    let release; const slow = new Promise(r => { release = r; }); let slowRuns = 0;
    const S = makeScheduler({ stateFile: file, now: () => T, onError: (j, e) => errs.push(j + ':' + e.message) })
      .add({ name: 'e', every: () => 5 * 60000, run: () => { n++; if (fail) throw new Error('IMAP maas'); return 'ok'; } })
      .add({ name: 's', every: () => 60000, run: async () => { slowRuns++; await slow; } });
    await Promise.race([S.tick(), new Promise(r => setTimeout(r, 50))]);
    assert.strictEqual(n, 1); assert.deepStrictEqual(errs, ['e:IMAP maas']); assert.strictEqual(S.status().e.ok, false); assert.strictEqual(S.status().e.error, 'IMAP maas');
    T += 4 * 60000; await Promise.race([S.tick(), new Promise(r => setTimeout(r, 50))]); assert.strictEqual(n, 1);
    T += 60000; fail = false; await Promise.race([S.tick(), new Promise(r => setTimeout(r, 50))]); assert.strictEqual(n, 2); assert.strictEqual(S.status().e.ok, true);
    assert.strictEqual(slowRuns, 1, 'aeglane töö käib veel – uut ei alustata'); assert.strictEqual(S.status().s.running, true);
    release(); await new Promise(r => setTimeout(r, 10));
    fail = true; await assert.rejects(S.run('e'), /IMAP maas/, 'käsitsi käivitus annab vea edasi');
    const st = JSON.parse(fs.readFileSync(file, 'utf8')); assert.strictEqual(st.jobs.e.ok, false); assert.ok(st.jobs.e.last);
  });
  await t('suveajal 08:00 = 05:00 UTC', async () => {
    let T = Date.UTC(2026, 6, 7, 4, 59); let n = 0;
    const S = makeScheduler({ stateFile: path.join(tmp(), 'c.json'), now: () => T }).add({ name: 'x', daily: () => '8:00', run: () => { n++; } });
    await S.tick(); assert.strictEqual(n, 0); T = Date.UTC(2026, 6, 7, 5, 0); await S.tick(); assert.strictEqual(n, 1);
  });

  // ---------- meeldetuletused (üksused) ----------
  const today = '2026-12-07';
  const L = [
    { id: 'a1', nr: 'RPE-2026-001', nm: 'Kulli sild', kl: 'Nordecon AS', dl: '2026-12-08', staatus: 'mustand', koostaja: 'Adam Admin' },
    { id: 'a2', nr: 'RPE-2026-002', nm: 'Uru sild', kl: 'Merko', dl: '2026-12-05', staatus: 'mustand', koostaja: 'Adam Admin' },
    { id: 'a3', nr: 'RPE-2026-003', nm: 'Kauge', dl: '2026-12-20', staatus: 'mustand', koostaja: 'Adam Admin' },
    { id: 'k1', nr: 'RPE-2026-004', nm: 'Kati saadetud', dl: '2026-12-09', staatus: 'saadetud', koostaja: 'Kati Kask' },
    { id: 'k2', nr: 'RPE-2026-005', nm: 'Kati saadetud vana', dl: '2026-12-06', staatus: 'saadetud', koostaja: 'kati@rpe.ee' },
    { id: 'k3', nr: 'RPE-2026-006', nm: 'Võidetud', dl: '2026-12-08', staatus: 'voidetud', koostaja: 'Kati Kask' },
    { id: 'e1', nr: 'RPE-2026-007', nm: 'E-postist', dl: '2026-12-07', staatus: 'mustand', koostaja: 'E-post' },
    { id: 'o1', nr: 'RPE-2026-008', nm: 'Ammu möödas', dl: '2026-10-01', staatus: 'mustand', koostaja: 'Adam Admin' },
    { id: 'x1', nr: 'RPE-2026-009', nm: 'Ilma tähtajata', dl: '', staatus: 'mustand', koostaja: 'Adam Admin' }];
  const U = [{ nimi: 'Adam Admin', email: 'admin@rpe.ee', roll: 'admin', aktiivne: true }, { nimi: 'Kati Kask', email: 'kati@rpe.ee', roll: 'kasutaja', aktiivne: true }, { nimi: 'Mari Väljas', email: 'mari@rpe.ee', roll: 'admin', aktiivne: false }];
  await t('meeldetuletuste valik ja saajad', async () => {
    const it = notify.dueOffers(L, today, 3);
    assert.deepStrictEqual(it.map(i => i.id), ['a2', 'e1', 'a1', 'k1']);
    assert.deepStrictEqual(it.map(i => i.paevi), [-2, 0, 1, 2]);
    const r = notify.recipients(it, U, { kellele: 'koostaja', lisa: 'boss@rpe.ee, vigane' });
    const by = Object.fromEntries(r.map(x => [x.email, x.items.map(i => i.id)]));
    assert.deepStrictEqual(by, { 'admin@rpe.ee': ['a2', 'e1', 'a1'], 'kati@rpe.ee': ['k1'], 'boss@rpe.ee': ['a2', 'e1', 'a1', 'k1'] });
    const r2 = notify.recipients(it, U, { kellele: 'adminid' }); assert.deepStrictEqual(r2.map(x => x.email), ['admin@rpe.ee']); assert.strictEqual(r2[0].items.length, 4);
    const r3 = notify.recipients(it, U, { kellele: 'molemad' }); assert.deepStrictEqual(r3.map(x => [x.email, x.items.length]), [['admin@rpe.ee', 4], ['kati@rpe.ee', 1]]);
    const m = notify.mailFor(r.find(x => x.email === 'admin@rpe.ee'), { days: 3, appUrl: 'http://nas:8573', firma: 'RPE' });
    assert.strictEqual(m.subject, 'RPE Pakkumised: 1 tähtaeg möödas, 2 tähtaeg lähiajal');
    assert.ok(m.text.includes('RPE-2026-002 Uru sild – Merko\n  tähtaeg 05.12.2026 (möödas 2 päeva), Mustand'));
    assert.ok(m.text.includes('http://nas:8573/#/p/a1') && m.text.includes('(täna)') && m.text.includes('(homme)'));
    assert.ok(m.html.includes('<a href="http://nas:8573/#/p/a2">RPE-2026-002</a>') && m.html.includes('color:#c0392b'));
    const sent = []; const res = await notify.runReminders({ list: L, users: U, cfg: { paevi: 3, kellele: 'koostaja' }, today, send: async x => { if (x.to === 'kati@rpe.ee') throw new Error('postkast täis'); sent.push(x.to); } });
    assert.deepStrictEqual(sent, ['admin@rpe.ee']); assert.strictEqual(res.vead.length, 1); assert.strictEqual(res.pakkumisi, 4);
    await assert.rejects(notify.runReminders({ list: L, users: U, cfg: { paevi: 3 }, today, send: async () => { throw new Error('SMTP maas'); } }), /SMTP maas/);
    const none = await notify.runReminders({ list: [], users: U, cfg: { paevi: 3 }, today, send: async () => { throw new Error('ei tohi'); } });
    assert.deepStrictEqual(none.saadetud, []);
  });

  // ---------- läbi rakenduse, võlts-SMTP ----------
  const smtp = await fakeSmtp();
  const app = await startApp({ env: { RPE_AJASTAJA_MS: '0' } });
  const td = tallinn(Date.now()).date;
  try {
    await t('meeldetuletused saadetakse koostajale, adminile ja lisaaadressile', async () => {
      await app.call('seaded', 'PUT', { smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'rpe@rpe.ee', app_url: 'http://nas.local:8573' });
      await app.call('kasutajad', 'POST', { nimi: 'Kati Kask', email: 'kati@rpe.ee', roll: 'kasutaja', password: 'katiparool1' });
      const kati = await app.login('kati@rpe.ee', 'katiparool1');
      const mk = (body, ck) => app.call('pakkumised', 'POST', Object.assign({ la: 'Töömaa tähistus', kl_rows: [] }, body), ck);
      await mk({ nm: 'Admini homme', dl: addDays(td, 1) }); await mk({ nm: 'Admini möödas', dl: addDays(td, -2) }); await mk({ nm: 'Admini kauge', dl: addDays(td, 10) });
      await mk({ nm: 'Kati saadetud', dl: addDays(td, 2), staatus: 'saadetud' }, kati); await mk({ nm: 'Kati saadetud möödas', dl: addDays(td, -1), staatus: 'saadetud' }, kati);
      // väljast kausta kirjutatud pakkumine (indeks märkab) – koostaja „E-post“ → adminile
      fs.writeFileSync(path.join(app.dir, 'pakkumised', 'eeeeeeeeeeee.json'), JSON.stringify({ id: 'eeeeeeeeeeee', nr: 'RPE-2099-001', nm: 'E-postist tulnud', dl: td, staatus: 'mustand', koostaja: 'E-post', updated: new Date().toISOString() }));
      let r = await app.call('automaatika', 'PUT', { tv_on: true, tv_paevi: 3, tv_kell: '08:00', tv_kellele: 'koostaja', tv_lisa: 'boss@rpe.ee' }); assert.strictEqual(r.status, 200);
      r = await app.call('teavitused/eelvaade'); assert.strictEqual(r.data.pakkumisi, 4);
      assert.deepStrictEqual(r.data.saajad.map(s => [s.email, s.pakkumisi]), [['admin@rpe.ee', 3], ['kati@rpe.ee', 1], ['boss@rpe.ee', 4]]);
      r = await app.call('teavitused/saada', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.saadetud.length, 3);
      assert.deepStrictEqual(smtp.mails.map(m => m.to[0]).sort(), ['admin@rpe.ee', 'boss@rpe.ee', 'kati@rpe.ee']);
      const katiMail = smtp.textOf(smtp.mails.find(m => m.to[0] === 'kati@rpe.ee'));
      assert.ok(/Tere, Kati Kask!/.test(katiMail) && /Kati saadetud\n/.test(katiMail) && !/Admini/.test(katiMail) && /http:\/\/nas\.local:8573\/#\/p\//.test(katiMail), katiMail);
      const adm = smtp.textOf(smtp.mails.find(m => m.to[0] === 'admin@rpe.ee'));
      assert.ok(/Admini möödas/.test(adm) && /möödas 2 päeva/.test(adm) && /E-postist tulnud/.test(adm) && !/Admini kauge/.test(adm) && !/Kati/.test(adm));
      const st = (await app.call('automaatika')).data.olek.meeldetuletus; assert.strictEqual(st.ok, true);
      const log = (await app.call('logi/tegevused?q=Meeldetuletused')).data; assert.ok(log.length >= 1);
    });
    await t('SMTP maas: viga tagastatakse ja on seisus, server töötab', async () => {
      await app.call('seaded', 'PUT', { smtp_port: 1 });
      const r = await app.call('teavitused/saada', 'POST', {}); assert.strictEqual(r.status, 502); assert.ok(/Meeldetuletusi ei saanud saata/.test(r.data.error));
      assert.ok(app.alive()); const h = (await app.call('haldus')).data; assert.ok(h.teavitused.on && h.teavitused.viga);
      await app.call('seaded', 'PUT', { smtp_port: smtp.port });
    });
    await t('bänneri päevade arv on avalik seade, meeldetuletuse seaded ainult adminile', async () => {
      const kati = await app.login('kati@rpe.ee', 'katiparool1');
      const s = (await app.call('seaded', 'GET', undefined, kati)).data; assert.strictEqual(s.tahtaeg_paevi, 3); assert.strictEqual(s.tv_lisa, undefined);
      assert.strictEqual((await app.call('teavitused/saada', 'POST', {}, kati)).status, 403);
    });
  } finally { await app.stop(); }

  await t('ajastaja saadab ise kellaajal ja ei korda pärast taaskäivitust', async () => {
    const dir = tmp(); fs.writeFileSync(path.join(dir, 'seaded.json'), JSON.stringify({ pw: null, smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'rpe@rpe.ee' }));
    const now = tallinn(Date.now()); const mins = Math.max(0, now.hh * 60 + now.mm - 1);
    const kell = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
    let a = await startApp({ dir, env: { RPE_AJASTAJA_MS: '0' } });
    await a.call('pakkumised', 'POST', { nm: 'Homme tähtaeg', dl: addDays(now.date, 1) });
    await a.call('automaatika', 'PUT', { tv_on: true, tv_kell: kell, tv_paevi: 2 });
    await a.stop();
    const before = smtp.mails.length;
    a = await startApp({ dir, admin: false, env: { RPE_AJASTAJA_MS: '200' } });
    for (let i = 0; i < 40 && smtp.mails.length === before; i++) await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(smtp.mails.length, before + 1, 'saadeti üks kiri'); assert.ok(/Homme tähtaeg/.test(smtp.textOf(smtp.mails[smtp.mails.length - 1])));
    await a.stop();
    const st = JSON.parse(fs.readFileSync(path.join(dir, 'ajastaja.json'), 'utf8')); assert.strictEqual(st.jobs.meeldetuletus.lastDay, now.date);
    a = await startApp({ dir, admin: false, env: { RPE_AJASTAJA_MS: '200' } });
    await new Promise(r => setTimeout(r, 1200));
    assert.strictEqual(smtp.mails.length, before + 1, 'pärast taaskäivitust ei saadeta uuesti'); await a.stop();
  });
  await smtp.close();
  done('Ajastaja ja meeldetuletuste testid');
})();
