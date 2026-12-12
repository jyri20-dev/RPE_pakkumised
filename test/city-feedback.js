'use strict';

const assert = require('node:assert/strict');
const { startApp, t, done } = require('./_w4abi');

(async () => {
  const app = await startApp({ env: { RPE_AJASTAJA_MS: '0' } });
  try {
    const request = cookie => (p, method, body) => app.call(p, method, body, cookie);
    const admin = request(app.cookie);
    const add = async (p, body, status, key) => {
      const result = await admin(p, 'POST', body);
      assert.equal(result.status, status, JSON.stringify(result.data));
      return result.data[key];
    };
    const keila = await add('too/piirkond', { nimi: 'Keila', bbox: [59.29, 24.38, 59.32, 24.46] }, 200, 'piirkond');
    const saue = await add('too/piirkond', { nimi: 'Saue', bbox: [59.30, 24.50, 59.34, 24.58] }, 200, 'piirkond');
    const password = 'parooltest123';
    const create = (nimi, email, oigused, linnapiirkonnad) =>
      add('kasutajad', { nimi, email, oigused, linnapiirkonnad, roll: 'kasutaja', password }, 201, 'kasutaja');
    const owner = await create('Keila tellija', 'keila@näidis.ee', ['toolinn', 'toojaotus', 'pakkumised'], [keila.id]);
    const another = await create('Teine tellija', 'teine@näidis.ee', ['toolinn'], [keila.id]);
    const viewer = await create('Töövaataja', 'vaataja@näidis.ee', ['tookaart']);
    const driver = await create('Tööjuht', 'juht@näidis.ee', ['toojuht']);
    const newSession = async u => {
      const cookie = await app.login(u.email, password);
      assert.ok(cookie);
      return request(cookie);
    };
    const citizen = await newSession(owner), second = await newSession(another), observe = await newSession(viewer), work = await newSession(driver);
    const geom = [[[59.304, 24.41], [59.305, 24.42]]];
    const street = await add('too/loik', { nimi: 'Haapsalu maantee', piirkondId: keila.id, geom, juhtId: driver.id, markus: 'Sisemine märkus' }, 200, 'loik');
    const unassigned = await add('too/loik', { nimi: 'Parkla', piirkondId: keila.id, geom }, 200, 'loik');
    const outsider = await add('too/loik', { nimi: 'Saue tänav', piirkondId: saue.id, geom: [[[59.315, 24.52], [59.317, 24.52]]] }, 200, 'loik');
    const base = 'too/linn/';
    const alerts = base + 'teated?piirkond=' + keila.id;
    const body = { loikId: street.id, piirkondId: keila.id, liik: 'libe', kirjeldus: 'Peatusest kiriku poole on väga libe.', asukoht: [59.3045, 24.415] };
    let message;
    await t('linnakonto on piirkonnapõhine ning logidest ja tööandmetest eraldatud', async () => {
      assert.deepEqual(owner.oigused, ['toolinn']);
      const map = (await citizen(base + 'kaart')).data;
      assert.deepEqual(map.piirkonnad.map(p => p.id), [keila.id]);
      assert.deepEqual(map.loigud.map(row => row.id), [street.id, unassigned.id]);
      assert.deepEqual(Object.keys(map.loigud[0]).sort(), ['geom', 'id', 'liik', 'nimi', 'staatus']);
      for (const endpoint of ['too/andmed', 'too/gps', 'too/kaamerad', 'pakkumised', 'seaded', 'kaart/avalik', alerts]) {
        assert.equal((await citizen(endpoint)).status, 403, endpoint);
      }
      assert.equal((await citizen(base + 'kaart?piirkond=' + saue.id)).status, 404);
      assert.equal((await request('')(base + 'kaart')).status, 401);
    });
    await t('teade salvestub lõigule ja võõra lõigu või koordinaadiga teade lükatakse tagasi', async () => {
      assert.equal((await citizen(base + 'teated', 'POST', { ...body, loikId: outsider.id })).status, 404);
      assert.equal((await citizen(base + 'teated', 'POST', { ...body, asukoht: [59.319, 24.411] })).status, 400);
      const posted = await citizen(base + 'teated', 'POST', body);
      assert.equal(posted.status, 201, JSON.stringify(posted.data));
      message = posted.data.teade;
      assert.deepEqual(message.asukoht, body.asukoht);
      assert.equal((await citizen(base + 'teated', 'POST', body)).data.teade.id, message.id);
      assert.deepEqual((await second(base + 'kaart')).data.teated, []);
      assert.equal((await citizen(base + 'kaart')).data.teated.length, 1);
    });
    await t('planeerija lahendab teate, tööjuht näeb ainult määratud lõigu teateid', async () => {
      const postOther = await citizen(base + 'teated', 'POST', { ...body, loikId: unassigned.id, liik: 'markus' });
      assert.equal(postOther.status, 201);
      const list = (await work(alerts)).data;
      assert.deepEqual(list.teated.map(item => item.id), [message.id]);
      assert.equal(list.teated[0].esitaja, undefined);
      assert.equal((await observe(alerts)).data.teated.length, 2);
      assert.equal((await work(base + 'teated/' + message.id, 'PUT', { olek: 'toos' })).status, 403);
      assert.equal((await citizen(base + 'teated/' + message.id, 'PUT', { olek: 'toos' })).status, 403);
      assert.equal((await admin(base + 'teated/' + message.id, 'PUT', { olek: 'lahendatud' })).status, 200);
      assert.equal((await citizen(base + 'kaart')).data.teated.find(item => item.id === message.id).olek, 'lahendatud');
      assert.equal((await work(alerts)).data.aktiivseid, 0);
    });
    await t('piirkonna eemaldamine kontolt jõustub käimasolevas sessioonis', async () => {
      assert.equal((await admin('kasutajad/' + owner.id, 'PUT', { linnapiirkonnad: [] })).status, 200);
      assert.equal((await citizen(base + 'kaart?piirkond=' + keila.id)).status, 404);
      assert.equal((await citizen(base + 'kaart')).data.piirkonnad.length, 0);
    });
  } finally { await app.stop(); }
  done('Linnateated');
})().catch(error => { console.error(error); process.exitCode = 1; });
