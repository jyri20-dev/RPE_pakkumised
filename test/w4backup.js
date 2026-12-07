'use strict';
// Automaatne varukoopia (lib/backup.js) ja uuenduste kontroll võlts-GitHubi vastu (lib/update.js).
// Käivita: node test/w4backup.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const backup = require('../lib/backup');
const update = require('../lib/update');
const { readZip } = require('../lib/zip');
const { startApp, freePort, t, done } = require('./_w4abi');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpew4b-'));

// võlts-GitHub: privaatne repo (ilma õige tokenita 404), release või ainult sildid
function fakeGitHub(state) {
  const srv = http.createServer((req, res) => {
    state.calls.push({ url: req.url, auth: req.headers.authorization || '', ua: req.headers['user-agent'] });
    const j = (c, b) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (state.badToken && req.headers.authorization) return j(401, { message: 'Bad credentials' });
    if (state.private && req.headers.authorization !== 'Bearer ' + state.token) return j(404, { message: 'Not Found' });
    if (req.url === '/repos/jyri20-dev/RPE_pakkumised/releases/latest') {
      if (!state.release) return j(404, { message: 'Not Found' });
      return j(200, { tag_name: state.release, name: 'Versioon ' + state.release, html_url: 'https://github.com/jyri20-dev/RPE_pakkumised/releases/tag/' + state.release, published_at: '2026-12-07T10:00:00Z',
        assets: [{ name: 'muu.txt', browser_download_url: 'https://x/muu.txt', size: 1 }, { name: `RPEPakkumised-${state.release.slice(1)}-20261207.spk`, browser_download_url: 'https://github.com/jyri20-dev/RPE_pakkumised/releases/download/' + state.release + '/RPEPakkumised.spk', size: 123456 }] });
    }
    if (req.url.startsWith('/repos/jyri20-dev/RPE_pakkumised/tags')) return j(200, [{ name: 'v0.9.0' }, { name: 'v0.13.1' }, { name: 'test' }, { name: 'v0.13.0' }]);
    j(404, { message: 'Not Found' });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

(async () => {
  await t('runBackup: zip kausta, vanemad kui N kustutatakse, sama sisu mis allalaadimisel', () => {
    const data = tmp(), out = path.join(tmp(), 'koopiad');
    fs.mkdirSync(path.join(data, 'pakkumised')); fs.writeFileSync(path.join(data, 'pakkumised', 'abc123.json'), '{"id":"abc123"}');
    fs.writeFileSync(path.join(data, 'seaded.json'), '{}'); fs.writeFileSync(path.join(data, 'sessioonid.json'), '{}'); fs.writeFileSync(path.join(data, 'x.tmp'), 'x');
    const t0 = Date.UTC(2026, 11, 1, 0, 30);
    for (let i = 0; i < 5; i++) backup.runBackup({ dataDir: data, dir: out, keep: 3, version: '9.9.9', now: t0 + i * 864e5 });
    const l = backup.listBackups(out);
    assert.deepStrictEqual(l.map(b => b.nimi), ['rpe-pakkumised-varukoopia-2026-12-05-0230.zip', 'rpe-pakkumised-varukoopia-2026-12-04-0230.zip', 'rpe-pakkumised-varukoopia-2026-12-03-0230.zip']);
    fs.writeFileSync(path.join(out, 'muu-fail.zip'), 'x'); backup.runBackup({ dataDir: data, dir: out, keep: 3, now: t0 + 9 * 864e5 });
    assert.ok(fs.existsSync(path.join(out, 'muu-fail.zip')), 'võõraid faile ei kustutata');
    const z = readZip(fs.readFileSync(path.join(out, l[0].nimi)));
    assert.deepStrictEqual([...z.keys()].sort(), ['VARUKOOPIA.txt', 'pakkumised/abc123.json', 'seaded.json']);
    assert.ok(/RPE Pakkumised 9\.9\.9 varukoopia 2026-12-05T00:30/.test(z.get('VARUKOOPIA.txt').toString()));
    assert.ok(!fs.readdirSync(out).some(n => /\.part$/.test(n)));
  });
  await t('kausta kontroll: suhteline tee, andmekausta sees, kirjutamatu (DSM-i juhis), vaikimisi kaust', () => {
    const data = path.join(tmp(), 'data'); fs.mkdirSync(data);
    assert.throws(() => backup.checkDir('varukoopiad', data), /täielik/);
    assert.throws(() => backup.checkDir(path.join(data, 'sees'), data), /andmekaustas/);
    const file = path.join(tmp(), 'fail.txt'); fs.writeFileSync(file, 'x');
    assert.throws(() => backup.checkDir(path.join(file, 'alam'), data), e => /ei saa luua/.test(e.message) && /Süsteemi sisekasutaja/.test(e.message) && e.code === 400);
    assert.strictEqual(backup.checkDir('', data), path.resolve(data, '..', 'varukoopiad'));
    assert.ok(fs.existsSync(path.resolve(data, '..', 'varukoopiad')));
  });

  const gh = { calls: [], private: true, token: 'github_pat_TESTTOKEN1234567890abc', release: 'v0.13.0' };
  const G = await fakeGitHub(gh);
  await t('uuenduste kontroll: privaatne repo tokeniga, .spk link, versioonide võrdlus', async () => {
    assert.strictEqual(update.cmpVer('0.13.0', '0.12.0'), 1); assert.strictEqual(update.cmpVer('v0.12.0', '0.12.0-20261207'), 0); assert.strictEqual(update.cmpVer('0.9.9', '0.10.0'), -1);
    const r = await update.check({ token: gh.token, current: '0.12.0', apiBase: G.base });
    assert.strictEqual(r.uusim, '0.13.0'); assert.strictEqual(r.uuem, true); assert.ok(/\.spk$/.test(r.fail.nimi)); assert.ok(/releases\/download/.test(r.fail.url));
    assert.strictEqual(gh.calls[gh.calls.length - 1].auth, 'Bearer ' + gh.token); assert.strictEqual(gh.calls[gh.calls.length - 1].ua, 'RPE-Pakkumised');
    assert.strictEqual((await update.check({ token: gh.token, current: '0.13.0', apiBase: G.base })).uuem, false);
    await assert.rejects(update.check({ current: '0.12.0', apiBase: G.base }), /Privaatse repo jaoks lisa GitHubi token/);
    gh.release = null; const r2 = await update.check({ token: gh.token, current: '0.12.0', apiBase: G.base });
    assert.strictEqual(r2.uusim, '0.13.1', 'release puudub → suurim silt'); assert.strictEqual(r2.fail, null);
    gh.badToken = true; await assert.rejects(update.check({ token: 'github_pat_vale0000000000000000', current: '0.12.0', apiBase: G.base }), /token ei kehti/); gh.badToken = false;
    const p = await freePort(); await assert.rejects(update.check({ current: '0.12.0', apiBase: 'http://127.0.0.1:' + p, timeout: 2000 }), e => e.offline === true);
    await assert.rejects(update.check({ repo: 'vale nimi', current: '1' }), /omanik\/nimi/);
    gh.release = 'v99.0.0'; // alati uuem kui paigaldatud versioon (sõltumata package.json-ist)
  });

  const bkDir = path.join(tmp(), 'nas-backup', 'rpe');
  const app = await startApp({ env: { RPE_AJASTAJA_MS: '0', RPE_GITHUB_API: G.base } });
  try {
    await t('Süsteem: automaatse varukoopia seaded, „Tee varukoopia kohe“, Haldus näitab aega ja suurust', async () => {
      await app.call('pakkumised', 'POST', { nm: 'Varundatav', dl: '2026-12-20' });
      let r = await app.call('automaatika'); assert.strictEqual(r.data.seaded.bk_on, false, 'arenduses vaikimisi väljas (paketis sees)'); assert.strictEqual(r.data.seaded.bk_hoia, 14);
      r = await app.call('automaatika', 'PUT', { bk_on: true, bk_kaust: 'suhteline' }); assert.strictEqual(r.status, 400);
      r = await app.call('automaatika', 'PUT', { bk_on: true, bk_kaust: path.join(app.dir, 'x') }); assert.strictEqual(r.status, 400);
      r = await app.call('automaatika', 'PUT', { bk_on: true, bk_kaust: bkDir, bk_hoia: 2, bk_kell: '3:15' }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.strictEqual(r.data.seaded.bk_kell, '03:15'); assert.ok(fs.existsSync(bkDir), 'kaust loodi');
      r = await app.call('varukoopia/kohe', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.ok(fs.existsSync(path.join(bkDir, r.data.fail))); assert.ok(r.data.suurus > 100);
      const auto = readZip(fs.readFileSync(path.join(bkDir, r.data.fail)));
      const dl = await app.raw('varukoopia'); const manual = readZip(Buffer.from(await dl.arrayBuffer()));
      const strip = m => [...m.keys()].filter(k => !/^(VARUKOOPIA\.txt|tegevused\.jsonl|varukoopia-olek\.json|ajastaja\.json)$/.test(k)).sort();
      assert.deepStrictEqual(strip(auto), strip(manual), 'sama sisu mis allalaadimisel');
      assert.ok(strip(auto).some(k => /^pakkumised\/.+\.json$/.test(k)) && !strip(auto).includes('sessioonid.json'));
      const h = (await app.call('haldus')).data;
      assert.ok(h.autoVarukoopia.on && h.autoVarukoopia.t && h.autoVarukoopia.suurus === r.data.suurus && h.autoVarukoopia.kaust === bkDir);
      assert.ok(h.varukoopia, 'turvalisuse kontrollis loetakse ka automaatne varukoopia');
      const a = (await app.call('automaatika')).data; assert.strictEqual(a.varukoopia.failid.length, 1); assert.strictEqual(a.varukoopia.viimane.ok, true);
      assert.ok((await app.call('logi/tegevused?q=varukoopia')).data.some(x => /Varukoopia tehtud/.test(x.a)));
    });
    await t('varukoopia ebaõnnestub (kaust kadunud ja asendatud failiga): viga seisus, server töötab', async () => {
      fs.rmSync(bkDir, { recursive: true }); fs.writeFileSync(bkDir, 'fail kausta asemel');
      const r = await app.call('varukoopia/kohe', 'POST', {}); assert.strictEqual(r.status, 400); assert.ok(/ei saa luua/.test(r.data.error));
      const h = (await app.call('haldus')).data; assert.strictEqual(h.autoVarukoopia.ok, false); assert.ok(app.alive());
      fs.unlinkSync(bkDir);
    });
    await t('automaatne varukoopia taastub üleslaadimisel ja indeks uueneb', async () => {
      const r = await app.call('varukoopia/kohe', 'POST', {}); assert.strictEqual(r.status, 200);
      const zip = fs.readFileSync(path.join(bkDir, r.data.fail));
      await app.call('pakkumised', 'POST', { nm: 'Pärast varukoopiat' });
      assert.strictEqual((await app.call('pakkumised')).data.length, 2);
      const t2 = await app.call('varukoopia/taasta', 'POST', { data: zip.toString('base64') }); assert.strictEqual(t2.status, 200, JSON.stringify(t2.data));
      const l = (await app.call('pakkumised')).data; assert.ok(l.some(o => o.nm === 'Varundatav'));
    });
    await t('uuenduste kontroll Halduses: token ainult kirjutatav, uus versioon ja SPK link', async () => {
      let r = await app.call('automaatika', 'PUT', { upd_token: 'pole token' }); assert.strictEqual(r.status, 400);
      r = await app.call('automaatika', 'PUT', { upd_on: true, upd_token: gh.token }); assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.seaded.has_upd_token, true); assert.ok(!JSON.stringify(r.data).includes(gh.token));
      r = await app.call('uuendus/kontrolli', 'POST', {}); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.uusim, '99.0.0');
      const h = (await app.call('haldus')).data; assert.ok(h.uuendus.on && h.uuendus.uuem && h.uuendus.fail && /\.spk$/.test(h.uuendus.fail.nimi));
      assert.ok(!JSON.stringify(h).includes(gh.token)); assert.ok(!JSON.stringify((await app.call('seaded')).data).includes('github_pat'));
      await app.call('automaatika', 'PUT', { upd_token_remove: true });
      r = await app.call('uuendus/kontrolli', 'POST', {}); assert.strictEqual(r.data.ok, false); assert.ok(/token/.test(r.data.viga));
      const h2 = (await app.call('haldus')).data; assert.strictEqual(h2.uuendus.uusim, '99.0.0', 'eelmine tulemus jääb alles');
    });
  } finally { await app.stop(); G.srv.close(); }
  done('Varukoopia ja uuenduste testid');
})();
