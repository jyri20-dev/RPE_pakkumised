'use strict';
// Klientide portaal: kontode loomine ja parooli määramine, eraldi sessioon, tellimuste valideerimine, andmete eraldatus kliendite
// vahel, admini õigus „portaal“, staatused ja korduvate tellimuste käigud, dokumendid ja pakkumise kinnitamine, staatiline leht + CSP.
// Käivita: node test/portaal.js
const assert = require('assert');
const { startApp, t, done } = require('./_w4abi');

(async () => {
  const app = await startApp();
  const B = `http://127.0.0.1:${app.port}`;
  const cli = async (p, method = 'GET', body, ck = '') => { const r = await fetch(`${B}/api/portaal/${p}`, { method, headers: Object.assign({ cookie: ck }, body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body !== undefined ? JSON.stringify(body) : undefined }); const tx = await r.text(); let j; try { j = JSON.parse(tx); } catch (e) { j = tx; } return { status: r.status, data: j, headers: r.headers }; };
  const adm = (p, method = 'GET', body) => app.call('portaal-admin/' + p, method, body);
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40)]).toString('base64');

  async function mkClient(nimi, email) {
    const r = await adm('kliendid', 'POST', { nimi, email, firma: nimi + ' OÜ', tel: '5551234', saada: false });
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); const tok = /taasta\/([a-f0-9]+)/.exec(r.data.link)[1];
    const l = await cli('taasta', 'POST', { token: tok, password: 'parool1234' });
    assert.strictEqual(l.status, 200, JSON.stringify(l.data));
    return { id: r.data.klient.id, ck: (/rpe_cid=[a-f0-9]+/.exec(l.headers.get('set-cookie') || '') || [''])[0], tok };
  }
  let A1, A2;

  await t('admin loob kliendi, klient määrab lingiga parooli, sisselogimine ja vale parool', async () => {
    A1 = await mkClient('Kati', 'kati@klient.ee'); A2 = await mkClient('Mati', 'mati@teine.ee');
    assert.ok(A1.ck, 'küpsis rpe_cid');
    const me = await cli('mina', 'GET', undefined, A1.ck); assert.strictEqual(me.data.klient.email, 'kati@klient.ee'); assert.ok(me.data.teenused.length >= 10);
    assert.strictEqual((await cli('login', 'POST', { email: 'kati@klient.ee', password: 'vale' })).status, 401);
    assert.strictEqual((await cli('login', 'POST', { email: 'kati@klient.ee', password: 'parool1234' })).status, 200);
    assert.strictEqual((await cli('taasta', 'POST', { token: A1.tok, password: 'uuesti1234' })).status, 400, 'link kasutatav ainult korra');
  });
  await t('ilma sisselogimiseta ei pääse; kliendi sessiooniga ei pääse admini API-sse; kliendi sessioon ei kehti sisemises rakenduses', async () => {
    assert.strictEqual((await cli('tellimused')).status, 401);
    assert.strictEqual((await cli('dokumendid')).status, 401);
    const r = await fetch(`${B}/api/portaal-admin/kokkuvote`, { headers: { cookie: A1.ck } }); assert.strictEqual(r.status, 401);
    const r2 = await fetch(`${B}/api/pakkumised`, { headers: { cookie: A1.ck.replace('rpe_cid', 'rpe_sid') } }); assert.strictEqual(r2.status, 401);
  });
  await t('õigus „portaal“: tavakasutaja ilma õiguseta saab 403, õigusega pääseb', async () => {
    const u = await app.call('kasutajad', 'POST', { nimi: 'Tava', email: 'tava@rpe.ee', password: 'tavaparool1', roll: 'kasutaja', oigused: ['pakkumised'] }); assert.strictEqual(u.status, 201);
    const ck = await app.login('tava@rpe.ee', 'tavaparool1');
    const r = await fetch(`${B}/api/portaal-admin/kokkuvote`, { headers: { cookie: ck } }); assert.strictEqual(r.status, 403);
    const id = u.data.kasutaja.id; const up = await app.call('kasutajad/' + id, 'PUT', { oigused: ['pakkumised', 'portaal'] }); assert.strictEqual(up.status, 200, JSON.stringify(up.data));
    const r2 = await fetch(`${B}/api/portaal-admin/kokkuvote`, { headers: { cookie: ck } }); assert.strictEqual(r2.status, 200);
  });
  let O1;
  await t('tellimuse valideerimine: teenus, asukoht, telefon, aeg minevikus, kordus teenusel, vigane foto', async () => {
    const ok = { teenus: 'haljasala', asukoht: 'Tallinna mnt 5, Rapla', valjad: { pindala: 1200, tegevus: 'Niitmine', korjamine: true }, kontakt: { tel: '55512345' }, soov: { alates: day(3) } };
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, teenus: 'olematu' }, A1.ck)).status, 400);
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, asukoht: 'x' }, A1.ck)).status, 400);
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, kontakt: { tel: '12' } }, A1.ck)).status, 400);
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, soov: { alates: day(-2) } }, A1.ck)).status, 400);
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, teenus: 'puud', valjad: { arv: 2 }, kordus: { tyyp: 'nadal', algus: day(1), lopp: day(20) } }, A1.ck)).status, 400, 'puudel pole kordust');
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, fotod: [{ name: 'a.jpg', data: Buffer.from('ei ole pilt').toString('base64') }] }, A1.ck)).status, 400);
    assert.strictEqual((await cli('tellimused', 'POST', { ...ok, fotod: [{ name: 'a.exe', data: png }] }, A1.ck)).status, 400);
    const r = await cli('tellimused', 'POST', { ...ok, fotod: [{ name: 'foto.png', data: png }] }, A1.ck);
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); O1 = r.data.tellimus;
    assert.match(O1.nr, /^T-\d{4}-0001$/); assert.strictEqual(O1.staatus, 'uus'); assert.strictEqual(O1.sisemine, undefined, 'sisemine märkus ei leki');
  });
  await t('andmete eraldatus: teine klient ei näe ega saa muuta esimese tellimust, pilti ega dokumenti', async () => {
    assert.strictEqual((await cli('tellimused', 'GET', undefined, A2.ck)).data.tellimused.length, 0);
    assert.strictEqual((await cli('tellimused/' + O1.id, 'GET', undefined, A2.ck)).status, 404);
    assert.strictEqual((await cli(`tellimused/${O1.id}/tuhista`, 'POST', {}, A2.ck)).status, 404);
    assert.strictEqual((await cli(`tellimused/${O1.id}/sonum`, 'POST', { markus: 'tere' }, A2.ck)).status, 404);
    assert.strictEqual((await cli('fail/' + O1.fotod[0].id, 'GET', undefined, A2.ck)).status, 404);
    const own = await fetch(`${B}/api/portaal/fail/${O1.fotod[0].id}`, { headers: { cookie: A1.ck } }); assert.strictEqual(own.status, 200); assert.match(own.headers.get('content-type'), /image\/png/);
    const doc = await app.call('portaal-admin/dokumendid', 'POST', { kliendiId: A1.id, liik: 'pakkumine', nimi: 'Pakkumine A', summa: '500 €', fail: { name: 'p.pdf', data: Buffer.from('%PDF-1.4 test').toString('base64') } });
    assert.strictEqual(doc.status, 200, JSON.stringify(doc.data));
    assert.strictEqual((await cli('dokumendid', 'GET', undefined, A2.ck)).data.dokumendid.length, 0);
    assert.strictEqual((await cli(`dokumendid/${doc.data.dokument.id}/vasta`, 'POST', { otsus: 'kinnita' }, A2.ck)).status, 404);
    assert.strictEqual((await cli('fail/' + doc.data.dokument.fail.id, 'GET', undefined, A2.ck)).status, 404);
    A1.doc = doc.data.dokument;
  });
  await t('admin näeb tellimust, muudab staatust; klient näeb muutust, kuid mitte sisemist märkust', async () => {
    const list = await adm('tellimused'); assert.strictEqual(list.data.tellimused.length, 1); assert.match(list.data.tellimused[0].klient, /Kati/);
    const r = await adm('tellimused/' + O1.id, 'POST', { staatus: 'kinnitatud', rpeMarkus: 'Tuleme kolmapäeval', sisemine: 'Salajane märkus', hinnang: '~120 €' });
    assert.strictEqual(r.status, 200);
    const c = (await cli('tellimused/' + O1.id, 'GET', undefined, A1.ck)).data;
    assert.strictEqual(c.tellimus.staatus, 'kinnitatud'); assert.strictEqual(c.tellimus.rpeMarkus, 'Tuleme kolmapäeval'); assert.ok(!JSON.stringify(c).includes('Salajane'));
    assert.ok(c.dokumendid.length === 0, 'dokument pole selle tellimusega seotud');
    assert.strictEqual((await adm('tellimused/' + O1.id, 'POST', { staatus: 'jama' })).status, 400);
  });
  await t('tühistamine: kinnitatud tellimuse saab tühistada, tehtud/töös mitte', async () => {
    const mk = async () => (await cli('tellimused', 'POST', { teenus: 'jaatmed', asukoht: 'Objekt 7, Tallinn', valjad: { jaatmeliik: 'Muu' }, kontakt: { tel: '5551234' } }, A1.ck)).data.tellimus;
    const o = await mk(); assert.strictEqual((await cli(`tellimused/${o.id}/tuhista`, 'POST', {}, A1.ck)).data.tellimus.staatus, 'tuhistatud');
    const o2 = await mk(); await adm('tellimused/' + o2.id, 'POST', { staatus: 'toos' });
    assert.strictEqual((await cli(`tellimused/${o2.id}/tuhista`, 'POST', {}, A1.ck)).status, 400);
  });
  await t('korduv tellimus: käigud tekivad kinnitamisel, käik „tehtud“ → töös, kõik tehtud → tehtud', async () => {
    const r = await cli('tellimused', 'POST', { teenus: 'talihooldus', asukoht: 'Parkla 1', valjad: { tegevus: 'Lume lükkamine' }, kontakt: { tel: '5551234' }, kordus: { tyyp: 'nadal', algus: day(1), lopp: day(15) } }, A1.ck);
    assert.strictEqual(r.status, 200, JSON.stringify(r.data)); const o = r.data.tellimus;
    assert.strictEqual((await cli('tellimused', 'POST', { teenus: 'talihooldus', asukoht: 'Parkla 1', kontakt: { tel: '5551234' }, kordus: { tyyp: 'nadal', algus: day(10), lopp: day(5) } }, A1.ck)).status, 400, 'lõpp enne algust');
    const k = await adm('tellimused/' + o.id, 'POST', { staatus: 'kinnitatud' }); assert.strictEqual(k.data.tellimus.kaigud.length, 3, 'nädalased käigud 15 päeva peale');
    let x = await adm(`tellimused/${o.id}/kaik`, 'POST', { i: 0, staatus: 'tehtud' }); assert.strictEqual(x.data.tellimus.staatus, 'toos');
    await adm(`tellimused/${o.id}/kaik`, 'POST', { i: 1, staatus: 'jaetud', markus: 'lumi puudus' });
    x = await adm(`tellimused/${o.id}/kaik`, 'POST', { i: 2, staatus: 'tehtud' }); assert.strictEqual(x.data.tellimus.staatus, 'tehtud');
    assert.strictEqual((await cli(`tellimused/${o.id}`, 'GET', undefined, A1.ck)).data.tellimus.kaigud[1].markus, 'lumi puudus');
  });
  await t('pakkumise kinnitamine portaalis; teist korda ei saa; aegunud ei saa; dokumenti ei saa kustutatud failiga laadida', async () => {
    const d = A1.doc; const ans = await cli(`dokumendid/${d.id}/vasta`, 'POST', { otsus: 'kinnita' }, A1.ck); assert.strictEqual(ans.status, 200); assert.strictEqual(ans.data.dokument.staatus, 'kinnitatud');
    assert.strictEqual((await cli(`dokumendid/${d.id}/vasta`, 'POST', { otsus: 'keeldu' }, A1.ck)).status, 400);
    const old = await adm('dokumendid', 'POST', { kliendiId: A1.id, liik: 'pakkumine', nimi: 'Vana', aegub: day(-1), fail: { name: 'v.pdf', data: Buffer.from('%PDF-1.4 v').toString('base64') } });
    assert.strictEqual((await cli(`dokumendid/${old.data.dokument.id}/vasta`, 'POST', { otsus: 'kinnita' }, A1.ck)).status, 400);
    assert.strictEqual((await adm('dokumendid', 'POST', { kliendiId: A1.id, liik: 'arve', nimi: 'x', fail: { name: 'x.pdf', data: Buffer.from('ei ole pdf').toString('base64') } })).status, 400);
    assert.strictEqual((await adm('dokumendid', 'POST', { kliendiId: A1.id, liik: 'arve', nimi: 'x', fail: { name: 'x.exe', data: Buffer.from('%PDF').toString('base64') } })).status, 400);
    assert.strictEqual((await adm('dokumendid/' + old.data.dokument.id, 'DELETE')).status, 200);
    assert.strictEqual((await cli('fail/' + old.data.dokument.fail.id, 'GET', undefined, A1.ck)).status, 404);
  });
  await t('välja lülitatud klient ei pääse sisse; portaali sulgemine blokeerib kõik', async () => {
    await adm('kliendid/' + A2.id, 'POST', { aktiivne: false });
    assert.strictEqual((await cli('tellimused', 'GET', undefined, A2.ck)).status, 401);
    assert.strictEqual((await cli('login', 'POST', { email: 'mati@teine.ee', password: 'parool1234' })).status, 401);
    await adm('seaded', 'POST', { sees: false });
    assert.strictEqual((await cli('mina', 'GET', undefined, A1.ck)).status, 503);
    await adm('seaded', 'POST', { sees: true });
    assert.strictEqual((await cli('mina', 'GET', undefined, A1.ck)).status, 200);
  });
  await t('brute-force: 10 valet katset blokeerib IP; seaded valideerivad e-posti, aadressi ja pordi', async () => {
    assert.strictEqual((await adm('seaded', 'POST', { teavita: 'mitte-meil' })).status, 400);
    assert.strictEqual((await adm('seaded', 'POST', { url: 'ftp://x' })).status, 400);
    assert.strictEqual((await adm('seaded', 'POST', { port: 80 })).status, 400);
    let last; for (let i = 0; i < 12; i++) last = await cli('login', 'POST', { email: `x${i}@x.ee`, password: 'vale' });
    assert.strictEqual(last.status, 429);
  });
  await t('portaali leht: /portaal suunab, /portaal/ annab HTML + CSP, ei raamita', async () => {
    const r = await fetch(`${B}/portaal`, { redirect: 'manual' }); assert.strictEqual(r.status, 302);
    const p = await fetch(`${B}/portaal/`); assert.strictEqual(p.status, 200); const h = await p.text(); assert.match(h, /portaal\.js/);
    assert.match(p.headers.get('content-security-policy') || '', /frame-ancestors 'none'/); assert.strictEqual(p.headers.get('x-frame-options'), 'DENY');
    assert.strictEqual((await fetch(`${B}/portaal/portaal.js`)).status, 200);
    assert.strictEqual((await fetch(`${B}/portaal/..%2fserver.js`)).status === 200, false);
  });
  await app.stop(); done();
})().catch(e => { console.error(e); process.exit(1); });
