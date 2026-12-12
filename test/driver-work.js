'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { makeWorkClock } = require('../lib/work-clock');
const { assignmentsFor } = require('../lib/work-assignments');
const { makeDriverWork } = require('../lib/driver-work');

const city = { id: '000000000001', nimi: 'Keila', oigused: ['kliendikaart'], aktiivne: true };
const driver = { id: '000000000002', nimi: 'Töötegija', oigused: ['toojuht'], aktiivne: true };
const other = { id: '000000000003', nimi: 'Teine töötegija', oigused: ['toojuht'], aktiivne: true };
const planner = { id: '000000000004', nimi: 'Planeerija', oigused: ['toojaotus'], aktiivne: true };
const section = { id: 'ebcad12154', nimi: 'Pargi tee', piirkondId: 'aa2bd1593d', juhtId: driver.id, geom: [[[59.298, 24.403], [59.3, 24.405]]], staatus: 'ootel' };
const another = { ...section, id: 'ebcad12155', nimi: 'Kooli tee' };
const data = { loigud: [section, another], autod: [] }, mapLog = [], audit = [];
const tokens = new Map([[driver.id, driver], [other.id, other], [planner.id, planner], [city.id, city]]);
let t = Date.now();
const privateKey = value => crypto.createHash('sha256').update(value).digest('hex');
const users = {
  list: () => [city, driver, other, planner],
  session: token => tokens.get(token),
  hasSessionKey: (key, id) => [...tokens].some(([token, user]) => privateKey(token) === key && user.id === id)
};
const too = {
  load: () => data,
  assignedTo: (data, work, id) => work.maarangud?.length ? assignmentsFor(data, work, id).length > 0 : work.juhtId === id,
  update: fn => fn(data, (_who, kind, info) => mapLog.push([kind, info]))
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-tooseanss-'));
const opts = {
  dataDir: dir, too, users, now: () => t,
  readJSON: (f, fallback) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback,
  writeJSON: (f, data) => fs.writeFileSync(f, JSON.stringify(data))
};
opts.clock = makeWorkClock(path.join(dir, 'tooajad'), opts.readJSON, opts.writeJSON);
let work = makeDriverWork(opts);
const fix = { lat: 59.299, lon: 24.404, accuracy: 10, speed: 0 };
const call = async (user, method, action, body = {}, token = user.id) => {
  let answer;
  const rights = { juht: user.oigused.includes('toojuht'), muuda: user.oigused.includes('toojaotus'), kaik: user.oigused.includes('tookaart') };
  await work.route({ req: {}, res: {}, parts: action ? [action] : [], method, me: user, token, rights,
    send(_res, code, payload) { answer = { code, ...payload }; }, readBody: async () => body, A: (...entry) => audit.push(entry)
  });
  return answer;
};
const post = (who, action, body, token) => call(who, 'POST', action, body, token);

(async () => {
  assert.equal((await call(driver, 'GET', '')).seanss, null);
  await assert.rejects(post(driver, 'asukoht', { ...fix, id: 'x' }), { code: 409 });
  await assert.rejects(post(city, 'alusta', { loikId: section.id }), { code: 403 });
  await assert.rejects(post(other, 'alusta', { loikId: section.id }), { code: 403 });
  assert.deepEqual(work.positions(data, planner, true), []);

  const start = await post(driver, 'alusta', { loikId: section.id });
  assert.deepEqual(start.pohjused.map(reason => reason.id), ['labidatoo', 'puhkepaus', 'muu']);
  const { id } = start.seanss;
  assert.equal(start.seanss.autoId, '', 'Labidatöö ei vaja autot.');
  assert.equal((await post(driver, 'alusta', { loikId: section.id })).seanss.id, id);
  await assert.rejects(post(driver, 'alusta', { loikId: another.id }), { code: 409 });
  await assert.rejects(post(other, 'asukoht', { ...fix, id }), { code: 409 });
  assert.deepEqual(work.positions(data, planner, true), []);

  // Session survives a restart. Tracking is available only after the driver sends a fix.
  work = makeDriverWork(opts);
  assert.equal((await call(driver, 'GET', '')).seanss.id, id);
  await post(driver, 'asukoht', { ...fix, id });
  assert.deepEqual(work.positions(data, other, false), []);
  assert.equal(work.positions(data, planner, true)[0].tooseanssId, id);
  assert.equal((await call(planner, 'GET', 'aktiivsed')).seansid[0].id, id);
  await assert.rejects(call(city, 'GET', 'aktiivsed'), { code: 403 });

  t += 61_000;
  assert.deepEqual(work.positions(data, planner, true), []);
  t += 61_000;
  const second = await post(driver, 'asukoht', { ...fix, id });
  assert.equal(second.seanss.jaljed.length, 2, 'Ühenduse katkestuse üle GPS-i joont ei tõmmata.');
  assert.equal(second.seanss.vajabPohjust, false);

  let stationary;
  for (let i = 0; i < 30; i++) {
    t += 10_000;
    stationary = await post(driver, 'asukoht', { ...fix, id, lat: fix.lat + (i % 2 ? .00003 : 0) });
  }
  assert.equal(stationary.seanss.vajabPohjust, true);
  t += 10_000;
  const moving = await post(driver, 'asukoht', { ...fix, id, lat: 59.301 });
  assert.equal(moving.seanss.seisak.lopp, t);
  assert.equal(moving.seanss.vajabPohjust, true, 'Tööd jätkates jääb varasem põhjus vastata.');
  await assert.rejects(post(driver, 'lopeta', { id, tehtud: true }), { code: 409 });
  await assert.rejects(post(driver, 'seisak', { id, pohjus: 'tundmatu' }), { code: 400 });
  const reason = await post(driver, 'seisak', { id, seisakId: moving.seanss.seisak.id, pohjus: 'labidatoo', markus: ' Kõnnitee   servad. ' });
  assert.equal(reason.seanss.vajabPohjust, false);
  assert.equal(reason.seanss.seisakud[0].markus, 'Kõnnitee servad.');

  tokens.delete(driver.id);
  assert.deepEqual(work.positions(data, planner, true), []);
  tokens.set('uus-sessioon', driver);
  t += 10_000;
  await post(driver, 'asukoht', { ...fix, id }, 'uus-sessioon');
  assert.equal(work.positions(data, planner, true).length, 1);
  const finish = await post(driver, 'lopeta', { id, tehtud: true }, 'uus-sessioon');
  assert.equal(finish.seanss, null);
  assert.equal(finish.lopp.tulemus, 'tehtud');
  assert.deepEqual(work.positions(data, planner, true), []);
  assert.equal(section.staatus, 'tehtud');
  assert.equal(section.tehtud.seanssId, id);
  assert.equal((await post(driver, 'lopeta', { id, tehtud: true }, 'uus-sessioon')).lopp.id, id);
  assert.equal(mapLog.length, 1);
  assert.equal((await call(planner, 'GET', 'ajalugu')).seansid[0].tulemus, 'tehtud');
  assert((await call(planner, 'GET', id)).seanss.jalg.length > 10);
  await assert.rejects(call(other, 'GET', id), { code: 403 });

  const next = await post(driver, 'alusta', { loikId: another.id }, 'uus-sessioon');
  another.juhtId = other.id;
  t += 10_000;
  await assert.rejects(post(driver, 'asukoht', { ...fix, id: next.seanss.id }, 'uus-sessioon'), { code: 409 });
  assert.equal((await call(planner, 'GET', next.seanss.id)).seanss.tulemus, 'maarang-muutunud');
  assert.equal(another.staatus, 'ootel');
  const stale = await post(other, 'alusta', { loikId: another.id });
  another.juhtId = driver.id;
  assert.equal((await post(driver, 'alusta', { loikId: another.id }, 'uus-sessioon')).seanss.loikId, another.id);
  assert.equal((await call(planner, 'GET', stale.seanss.id)).seanss.tulemus, 'maarang-muutunud');
  assert.equal(audit.filter(event => event[0] === 'Töö alustatud').length, 4);
  // The driver, brigade and machine are independent obligations on the same section.
  const carried = (await call(driver, 'GET', '', {}, 'uus-sessioon')).seanss;
  await post(driver, 'lopeta', { id: carried.id, tehtud: false }, 'uus-sessioon');
  const shared = { ...another, id: 'ebcad12159', juhtId: '', toolaadId: 'auto-algus', maarangud: [
    { liik: 'tootaja', id: driver.id }, { liik: 'brigaad', id: 'br1' }, { liik: 'auto', id: 'machine' }
  ] };
  data.brigaadid = [{ id: 'br1', autoId: 'car', kasutajad: [other.id] }];
  data.autod = [{ id: 'machine', kasutajad: [other.id] }];
  data.toolaadid = [{ id: 'auto-algus', gpsAlgus: 'auto' }];
  data.loigud.push(shared);
  const mark = { loikId: shared.id, ...fix, accuracy: 5 };
  assert.equal((await post(driver, 'gps-alusta', mark, 'uus-sessioon')).seanss, null);
  t += 8000;
  const mine = (await post(driver, 'gps-alusta', { ...mark, lat: 59.2992, lon: 24.4042 }, 'uus-sessioon')).seanss;
  assert.ok(mine);
  await assert.rejects(post(other, 'alusta', { loikId: shared.id }), { code: 409 });
  const teammate = (await post(other, 'alusta', { loikId: shared.id, maarang: 'brigaad:br1' })).seanss;
  assert.equal(teammate.autoId, 'car');
  t += 600000;
  await post(driver, 'paus', { id: mine.id }, 'uus-sessioon');
  t += 600000;
  await post(driver, 'jatka', { id: mine.id }, 'uus-sessioon');
  await post(driver, 'lopeta', { id: mine.id, tehtud: true }, 'uus-sessioon');
  assert.equal(shared.staatus, 'ootel');
  assert.ok(shared.maarangud[0].tehtud);
  await post(other, 'lopeta', { id: teammate.id, tehtud: true });
  assert.equal(shared.staatus, 'ootel');
  const machine = (await post(other, 'alusta', { loikId: shared.id, maarang: 'auto:machine' })).seanss;
  assert.equal(machine.autoId, 'machine');
  t += 200000;
  await post(other, 'lopeta', { id: machine.id, tehtud: true });
  assert.equal(shared.staatus, 'tehtud');
  const hours = await call(driver, 'GET', 'tunnid', {}, 'uus-sessioon');
  assert.ok(hours.vahetused.some(row => row.pausid === .17 && row.tunnid === .17));
  await assert.rejects(call(city, 'GET', 'tunnid'), { code: 403 });
  console.log('driver-work: OK');
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
