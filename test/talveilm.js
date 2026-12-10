'use strict';

const assert = require('node:assert/strict');
const { makeTalveilm } = require('../lib/talveilm');
const { dayOf, dateMs, localMidnight } = require('../lib/map-dates');

const today = '2026-12-10', calls = [];
let now = Date.parse(today + 'T09:00:00Z'), failed = false;
let sample = { time: today + 'T11:15', temperature_2m: -2, interval: 900 };
const app = makeTalveilm({ now: () => now, fetchImpl: async url => {
  calls.push(url);
  if (failed) throw new Error('test outage');
  const q = url.searchParams, times = [];
  for (let t = dateMs(q.get('start_date')); t < dateMs(q.get('end_date')) + 86400000; t += 3600000) {
    times.push(new Date(t).toISOString().slice(0, 16));
  }
  const hourly = { time: times, temperature_2m: times.map(() => -2), snowfall: times.map(() => .5), precipitation: times.map(() => .7) };
  return { ok: true, json: async () => (q.has('hourly') ? { hourly, current: sample } : { current: sample }) };
} });
const area = { id: 'keila', bbox: [59.28, 24.36, 59.33, 24.46] };

(async () => {
  assert.equal((localMidnight('2026-03-30') - localMidnight('2026-03-29')) / 3600000, 23);
  assert.equal((localMidnight('2026-10-26') - localMidnight('2026-10-25')) / 3600000, 25);
  assert.equal(dayOf(Date.parse('2026-12-09T22:00:00Z')), today);
  const [live, same] = await Promise.all([app.period(area), app.period(area)]);
  assert.equal(calls.length, 1);
  assert.equal(same, live);
  assert.equal(live.rows.length, 48);
  assert.equal(live.rows[0].aeg, today + 'T11:00');
  assert.equal(live.next.lumi, 12);
  assert.equal(live.next.jaaAlgus, today + 'T11:00');
  assert.equal(live.next.tase, 2);
  const history = await app.period(area, { mode: 'history', from: '2026-12-02', to: '2026-12-05' });
  assert.equal(history.rows.length, 96);
  assert.equal(history.rows[0].pind, null);
  assert.match(history.source, /Archive.*Forecast/);
  assert.equal(calls[1].searchParams.get('end_date'), '2026-12-03');
  assert.equal(calls[2].searchParams.get('start_date'), '2026-12-04');
  await assert.rejects(() => app.period(area, { mode: 'history', from: '2026-01-01', to: '2026-12-09' }), /93-päevane/);
  assert.equal((await app.period(area, { mode: 'day', from: today })).rows.length, 24);
  assert.equal((await app.current(area)).current.lumesadu, false);
  assert.equal(calls.at(-1).searchParams.has('hourly'), false);
  now += 15 * 60000;
  sample = { ...sample, time: today + 'T11:30', snowfall: .1, weather_code: 71 };
  const snow = await app.current(area);
  assert.equal(snow.current.lumesadu, true);
  assert.equal(snow.current.tugevLumesadu, false);
  assert.equal(snow.snowSince, today + 'T11:30');
  now += 10 * 60000;
  failed = true;
  const stale = await app.period(area);
  assert.equal(stale.updated, live.updated);
  assert.match(stale.hoiatus, /värskendus ebaõnnestus/);
  assert.equal((await app.current(area)).stale, true);
  console.log('talveilm: OK');
})().catch(e => { console.error(e); process.exitCode = 1; });
