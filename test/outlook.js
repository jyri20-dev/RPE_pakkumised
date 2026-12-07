'use strict';
// Outlook (Microsoft 365) ühendus Microsofti sisselogimise ja Graphi jäljendusega (test/_msmock.js)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startMock } = require('./_msmock');

(async () => {
  const mock = await startMock();
  process.env.RPE_MS_LOGIN = mock.url; process.env.RPE_MS_GRAPH = mock.url;
  const { makeOutlook } = require('../lib/outlook');
  const { mailToInput } = require('../lib/intake');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-ol-'));
  const ol = makeOutlook({ dataDir: dir, mailToInput });
  const U = 'u1';
  let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

  ok(ol.status(U).seadistatud === false, 'algul seadistamata');
  await assert.rejects(ol.connectStart(U), /pole seadistatud/); n++;
  assert.throws(() => ol.setConfig({ clientId: 'vale' }), /client\) ID/); n++;
  assert.throws(() => ol.setConfig({ clientId: mock.CLIENT, tenant: 'x;y' }), /Tenant/); n++;
  ol.setConfig({ clientId: mock.CLIENT, tenant: 'rpe.ee' });
  ok(ol.status(U).seadistatud && !ol.status(U).uhendatud, 'seadistatud, ühendamata');

  // vale rakendus → arusaadav eesti keelne viga
  ol.setConfig({ clientId: '11111111-2222-3333-4444-555555555555', tenant: 'rpe.ee' });
  await assert.rejects(ol.connectStart(U), /Rakenduse \(client\) ID-d ei leitud/); n++;
  ol.setConfig({ clientId: mock.CLIENT, tenant: 'rpe.ee' });

  const s = await ol.connectStart(U);
  ok(s.kood === 'ABCD-1234' && /devicelogin/.test(s.aadress), 'kood ja aadress');
  ok((await ol.connectPoll(U)).olek === 'ootel', 'enne kinnitamist ootel');
  mock.approve();
  await new Promise(r => setTimeout(r, 2100));
  const done = await ol.connectPoll(U);
  ok(done.olek === 'valmis' && done.konto.email === 'hando@rpe.ee', 'ühendatud, konto teada');
  const tokFile = path.join(dir, 'outlook-tokenid.json');
  ok((fs.statSync(tokFile).mode & 0o777) === 0o600, 'tokenid ainult omanikule');
  ok(!JSON.stringify(ol.status(U)).includes('ACCESS'), 'tokenid brauserisse ei lähe');
  ok(ol.status('u2').uhendatud === false, 'teine kasutaja eraldi');

  const folders = await ol.folders(U);
  ok(folders.some(f => f.nimi === 'Postkast › Hinnapäringud'), 'postkasti alamkaust');
  const list = await ol.list(U, {});
  ok(list.length === 2 && list[0].teema === 'Hinnapäring Uru sild' && list[0].manused, 'kirjad uuemad ees');
  const found = await ol.list(U, { otsi: 'Uru' });
  ok(found.length === 1 && mock.lastSearch() === '"Uru"', 'otsing');
  await assert.rejects(ol.list(U, { kaust: '../../x' }), /Vigane kaust/); n++;

  const r = await ol.read(U, list[0].id);
  ok(/Subject: Hinnapäring Uru sild/.test(r.text) && /sild remonti/.test(r.text), 'kirja tekst');
  ok(r.files.length === 1 && r.files[0].name === 'kululoend.xlsx', 'manus kaasas');
  await assert.rejects(ol.read(U, 'vale id!'), /Vigane kirja id/); n++;

  // access token aegus → uuendatakse refresh tokeniga
  const t = JSON.parse(fs.readFileSync(tokFile, 'utf8')); t[U].exp = 0; fs.writeFileSync(tokFile, JSON.stringify(t));
  await ol.list(U, {});
  ok(mock.refreshed() === 1, 'token uuendati');
  // refresh token tühistatud → ühendus kaob, viga „ühenda uuesti“
  const t2 = JSON.parse(fs.readFileSync(tokFile, 'utf8')); t2[U].exp = 0; t2[U].refresh = 'REVOKED'; fs.writeFileSync(tokFile, JSON.stringify(t2));
  await assert.rejects(ol.list(U, {}), e => e.code === 409 && /ühenda uuesti/.test(e.message)); n++;
  ok(ol.status(U).uhendatud === false, 'tühistatud ühendus eemaldatud');

  // teine rakendus → vanad ühendused kustutatakse
  const s2 = await ol.connectStart(U); mock.approve(); await new Promise(r2 => setTimeout(r2, 2100)); await ol.connectPoll(U);
  ok(ol.status(U).uhendatud, 'uuesti ühendatud'); void s2;
  ol.setConfig({ clientId: '99999999-2222-3333-4444-555555555555', tenant: 'rpe.ee' });
  ok(ol.status(U).uhendatud === false, 'rakenduse vahetus katkestab ühendused');

  // varukoopiasse tokenid ei lähe
  const backup = require('../lib/backup');
  const files = [...(backup.collect ? backup.collect(dir, 'test').keys() : [])];
  if (backup.collect) ok(!files.includes('outlook-tokenid.json') && files.includes('outlook.json'), 'varukoopias pole tokeneid');

  await mock.close();
  console.log(`outlook: ${n} kontrolli OK`);
})().catch(e => { console.error(e); process.exit(1); });
