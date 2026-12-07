'use strict';
// Pakkumiste indeks (lib/index.js): 3000 pakkumist – nimekiri ja järgmine number enne (kõigi failide lugemine) ja pärast (indeks).
// Ajad trükitakse, kontrollitakse tulemuste samasust. Käivita: node test/w4index.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeIndex } = require('../lib/index');
const { startApp, t, done } = require('./_w4abi');

const N = 3000, TRASH = 60;
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const fields = o => Object.assign({ id: o.id, nr: o.nr, nm: o.nm, rh: o.rh, kl: o.kl, dl: o.dl, staatus: o.staatus, summa: o.summa || 0, updated: o.updated, koostaja: o.koostaja || '' }, o.epost && !o.muutja ? { uusEpost: true } : {});
const ms = t0 => Number(process.hrtime.bigint() - t0) / 1e6;
const Y = new Date().getFullYear();

// enne: server.js v0.12 loogika (iga päring loeb kõik failid)
function oldList(dir) { return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(dir, f), null)).filter(Boolean).map(fields).sort((a, b) => String(b.updated).localeCompare(String(a.updated))); }
function oldMax(dir, trash) {
  const re = new RegExp('^RPE-' + Y + '-(\\d+)$'); let max = 0;
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(dir, f), null)).concat(fs.readdirSync(trash).filter(f => f.endsWith('.json')).map(f => readJSON(path.join(trash, f), null))).filter(Boolean);
  for (const o of all) { const m = re.exec(o.nr || ''); if (m) max = Math.max(max, +m[1]); }
  return max;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpew4i-'));
  const OD = path.join(dir, 'pakkumised'), TD = path.join(dir, 'kustutatud'); fs.mkdirSync(OD); fs.mkdirSync(TD);
  const big = 'Lorem ipsum liikluskorraldus '.repeat(400); // päris pakkumistes on algne kiri jm (~10–60 kB)
  const t0g = process.hrtime.bigint();
  for (let i = 1; i <= N; i++) {
    const id = 'o' + String(i).padStart(11, '0');
    const o = { id, nr: `RPE-${i % 3 ? Y : Y - 1}-${String(i).padStart(3, '0')}`, nm: 'Objekt ' + i, rh: String(300000 + i), kl: 'Klient ' + (i % 17), dl: `${Y}-12-${String(1 + i % 28).padStart(2, '0')}`, staatus: ['mustand', 'saadetud', 'voidetud', 'kaotatud'][i % 4],
      summa: i * 10.5, updated: new Date(Date.UTC(Y, 0, 1) + i * 3600e3).toISOString(), koostaja: i % 5 ? 'Adam Admin' : 'E-post', epost: i % 5 ? undefined : { saatja: 'x' }, allikas: { kiri: big }, kl_rows: Array.from({ length: 20 }, (_, k) => ({ art: '7090' + k, nm: 'Rida ' + k, q: k, p: k * 2 })) };
    fs.writeFileSync(path.join(OD, id + '.json'), JSON.stringify(o, null, 2));
  }
  for (let i = 1; i <= TRASH; i++) fs.writeFileSync(path.join(TD, `t${String(i).padStart(11, '0')}-${1700000000000 + i}.json`), JSON.stringify({ id: 't' + i, nr: `RPE-${Y}-${String(N + 100 + i).padStart(3, '0')}` }));
  console.log(`  ${N} pakkumist + ${TRASH} kustutatut genereeritud (${Math.round(ms(t0g))} ms)`);

  await t('indeks annab sama nimekirja ja suurima numbri; ajad', () => {
    let t0 = process.hrtime.bigint(); const ref = oldList(OD); const tOld = ms(t0);
    t0 = process.hrtime.bigint(); const refMax = oldMax(OD, TD); const tOldMax = ms(t0);
    t0 = process.hrtime.bigint(); const ix = makeIndex({ offersDir: OD, trashDir: TD, readJSON, fields }).build(); const tBuild = ms(t0);
    t0 = process.hrtime.bigint(); const l = ix.list().sort((a, b) => String(b.updated).localeCompare(String(a.updated))); const tNew = ms(t0);
    t0 = process.hrtime.bigint(); const mx = ix.maxNr(Y); const tNewMax = ms(t0);
    assert.deepStrictEqual(l, ref); assert.strictEqual(mx, refMax); assert.strictEqual(mx, N + 100 + TRASH);
    assert.strictEqual(ix.count(), N);
    console.log(`    nimekiri: enne ${tOld.toFixed(1)} ms, indeksiga ${tNew.toFixed(1)} ms (ehitus käivitusel ${tBuild.toFixed(0)} ms)`);
    console.log(`    järgmine number: enne ${tOldMax.toFixed(1)} ms, indeksiga ${tNewMax.toFixed(2)} ms`);
    assert.ok(tNew < tOld, 'indeks on kiirem');
  });
  await t('välised muudatused: uus fail, kustutatud fail ja kohapeal muudetud fail jõuavad indeksisse', async () => {
    let now = 0; const ix = makeIndex({ offersDir: OD, trashDir: TD, readJSON, fields, verifyMs: 1000, now: () => now }).build();
    fs.writeFileSync(path.join(OD, 'zzzzzzzzzzzz.json'), JSON.stringify({ id: 'zzzzzzzzzzzz', nr: `RPE-${Y}-9999`, updated: '2099-01-01' }));
    assert.ok(ix.list().some(o => o.id === 'zzzzzzzzzzzz'), 'kausta muutmisaeg → uus fail'); assert.strictEqual(ix.maxNr(Y), 9999);
    fs.unlinkSync(path.join(OD, 'zzzzzzzzzzzz.json')); assert.ok(!ix.list().some(o => o.id === 'zzzzzzzzzzzz'));
    const f = path.join(OD, 'o00000000001.json'); const o = readJSON(f); o.nm = 'Kohapeal muudetud pikem nimi'; fs.writeFileSync(f, JSON.stringify(o));
    now = 2000; assert.strictEqual(ix.list().find(x => x.id === o.id).nm, 'Kohapeal muudetud pikem nimi', 'perioodiline failide kontroll');
    o.nm = 'Objekt 1'; fs.writeFileSync(f, JSON.stringify(o, null, 2));
  });
  const app = await startApp({ dir, env: { RPE_AJASTAJA_MS: '0' } });
  try {
    await t('server: GET /api/pakkumised sama mis vanasti, uus number arvestab kustutatuid, kirjutamised uuendavad indeksit', async () => {
      const ref = oldList(OD);
      let t0 = process.hrtime.bigint(); let r = await app.call('pakkumised'); const t1 = ms(t0);
      t0 = process.hrtime.bigint(); r = await app.call('pakkumised'); const t2 = ms(t0);
      assert.deepStrictEqual(r.data, JSON.parse(JSON.stringify(ref)));
      console.log(`    GET /api/pakkumised (${N}): ${t1.toFixed(0)} ms ja ${t2.toFixed(0)} ms (vanasti iga kord kõigi failide lugemine)`);
      t0 = process.hrtime.bigint(); const c = await app.call('pakkumised', 'POST', { nm: 'Uus' }); console.log(`    POST /api/pakkumised (järgmine number): ${ms(t0).toFixed(0)} ms`);
      assert.strictEqual(c.data.nr, `RPE-${Y}-${N + 100 + TRASH + 1}`);
      let l = (await app.call('pakkumised')).data; assert.strictEqual(l.length, N + 1); assert.strictEqual(l[0].id, c.data.id, 'uusim eespool');
      const u = await app.call('pakkumised/' + c.data.id, 'PUT', Object.assign({}, c.data, { nm: 'Muudetud', staatus: 'saadetud' }));
      l = (await app.call('pakkumised')).data; assert.strictEqual(l[0].nm, 'Muudetud'); assert.strictEqual(l[0].staatus, 'saadetud'); assert.strictEqual(l[0].updated, u.data.updated);
      await app.call('pakkumised/' + c.data.id, 'DELETE');
      l = (await app.call('pakkumised')).data; assert.strictEqual(l.length, N); assert.ok(!l.some(o => o.id === c.data.id));
      const c2 = await app.call('pakkumised', 'POST', { nm: 'Teine' }); assert.strictEqual(c2.data.nr, `RPE-${Y}-${N + 100 + TRASH + 2}`, 'kustutatud number jääb kasutatuks');
      const tr = (await app.call('kustutatud')).data.find(o => o.id === c.data.id);
      assert.strictEqual((await app.call('kustutatud/' + tr.fail, 'POST', {})).status, 200);
      l = (await app.call('pakkumised')).data; assert.ok(l.some(o => o.id === c.data.id)); assert.strictEqual(l.length, N + 2);
      assert.strictEqual((await app.call('haldus')).data.pakkumisi, N + 2);
      assert.deepStrictEqual(l, JSON.parse(JSON.stringify(oldList(OD))), 'lõpuks ikka sama mis failidest');
    });
  } finally { await app.stop(); }
  fs.rmSync(dir, { recursive: true, force: true });
  done('Indeksi testid');
})();
