'use strict';
// Kaamerad ja hoiatused: register, TarkTee import, pildi vahendus, ilma- ja teeseisu reeglid, e-posti hoiatused (ilma võrguta).
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { makeKaamerad, hindaIlm, hindaKaamera, cleanCfg, DEF } = require('../lib/kaamerad');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kam-'));
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }, wj = (f, v) => fs.writeFileSync(f, JSON.stringify(v));
const AREA = { id: 'a1a1a1a1a1', nimi: 'Keila', bbox: [59.29, 24.37, 59.33, 24.46] };
const sent = []; let meteo = { current: { temperature_2m: -1, precipitation: 0, snowfall: 0, weather_code: 3, wind_speed_10m: 3, wind_gusts_10m: 6, time: 't' }, hourly: { snowfall: [0, 0, 0, 0] } };
let tt = { objectid: 389, site_name: 'Ääsmäe', image_path: '17/17_1.jpg', road_status: 'DRY', road_temp: -2.9, air_temp: -2.8 }; let imgHits = 0, ai = null, aiOut = { tee: 'kuiv', lumi_sajab: false, nahtavus: 'hea', kommentaar: '' };
let station = { objectid: 17, site_name: 'Ääsmäe mõõtejaam', precipitation_type: 'SNOW', precipitation_intensity: 0 };
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
let frame = JPG;
const fakeFetch = async (url, o = {}) => {
  url = String(url); const J = v => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => v });
  if (url.includes('open-meteo') || url.includes('/meteo')) return J(meteo);
  if (url.includes('road_cameras/MapServer/0/query')) { const u = new URL(url); if (u.searchParams.get('returnGeometry') === 'true') return J({ features: [{ attributes: { objectid: 389, site_name: 'Ääsmäe' }, geometry: { x: 24.40, y: 59.30 } }, { attributes: { objectid: 400, site_name: 'Kanama' }, geometry: { x: 24.41, y: 59.31 } }, { attributes: { objectid: 5, site_name: 'Mujal' }, geometry: { x: 5, y: 5 } }] }); return J({ features: [{ attributes: tt }] }); }
  if (url.includes('road_weather_stations/MapServer/0/query')) return J({ features: [{ attributes: station }] });
  if (url.includes('/images/')) { imgHits++; return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => JPG }; }
  if (url.includes('cam.example/foto.jpg')) { imgHits++; return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => frame }; }
  if (url.includes('cam.example/html')) return { ok: true, status: 200, headers: { get: () => 'text/html' }, arrayBuffer: async () => Buffer.from('<html>') };
  if (url.includes('/v1/messages')) { ai = JSON.parse(o.body); return J({ content: [{ text: JSON.stringify(aiOut) }] }); }
  throw new Error('võrk: ' + url);
};
process.env.RPE_METEO_URL = 'http://x/meteo';
const smtp = { host: 'h', from: 'a@b.ee' };
let aiOn = null, T = Date.now(); const tick = m => { T += m * 60e3; };
const K = makeKaamerad({ dataDir: dir, readJSON: rj, writeJSON: wj, sendMail: async (c, m) => { if (/bad@/.test(m.to)) throw new Error('keeldus'); sent.push(m); }, smtpCfg: () => smtp, aiCfg: () => aiOn, areas: () => [AREA], appUrl: () => 'http://nas:8573', fetchImpl: fakeFetch, now: () => T });
const call = async (method, parts, body, rights = { muuda: true }) => { let out; await K.route({ req: { body }, res: {}, method, parts, rights, A: () => {}, readBody: async () => body || {}, send: (r, code, b) => { out = { code, b }; } }).catch(e => { out = { code: e.code || 500, b: { error: e.message } }; }); return out; };

(async () => {
  // reeglid
  const cfg = Object.assign({}, DEF, { tuul: true });
  assert.deepStrictEqual(hindaIlm({ temp: -1, sadu: 0, lumi: 0.3, kood: 71, tuul: 3, puhang: 5, lumiJargmised: 0 }, cfg, 'Keila').map(x => x.key), ['lumi']);
  assert.deepStrictEqual(hindaIlm({ temp: -1, sadu: 0, lumi: 0, kood: 3, tuul: 3, puhang: 5, lumiJargmised: 0.5 }, cfg, 'Keila').map(x => x.key), ['lumienne']);
  assert.deepStrictEqual(hindaIlm({ temp: -0.5, sadu: 0.4, lumi: 0, kood: 61, tuul: 3, puhang: 5, lumiJargmised: 0 }, cfg, 'Keila').map(x => x.key), ['jaa']);
  assert.deepStrictEqual(hindaIlm({ temp: 5, sadu: 0.4, lumi: 0, kood: 61, tuul: 3, puhang: 5, lumiJargmised: 0 }, cfg, 'Keila'), []);
  assert.deepStrictEqual(hindaIlm({ temp: 1, sadu: 0, lumi: 0, kood: 3, tuul: 12, puhang: 18, lumiJargmised: 0 }, cfg, 'Keila').map(x => x.key), ['tuul']);
  const cm = { id: 'c1', nimi: 'Ääsmäe' };
  assert.deepStrictEqual(hindaKaamera({ tee: 'lumine', lumi_sajab: true, nahtavus: 'hea' }, { tee: 'marg' }, cm).map(x => x.key), ['kam-tee:c1', 'kam-lumi:c1']);
  assert.deepStrictEqual(hindaKaamera({ tee: 'marg', lumi_sajab: false, nahtavus: 'hea' }, { tee: 'kuiv' }, cm), []);
  assert.throws(() => cleanCfg({ saajad: 'ok@x.ee, vale' }, DEF), /pole korrektne/);
  assert.deepStrictEqual(cleanCfg({ saajad: 'A@x.ee; a@x.ee b@y.ee' }, DEF).saajad, ['a@x.ee', 'b@y.ee']);

  // register
  assert.strictEqual((await call('POST', ['kaamerad'], { nimi: 'X', lat: 10, lon: 10 })).code, 400);
  assert.strictEqual((await call('POST', ['kaamerad'], { nimi: 'X', lat: 59.3, lon: 24.4, url: 'file:///etc/passwd' })).code, 400);
  assert.strictEqual((await call('POST', ['kaamerad'], { nimi: 'X', lat: 59.3, lon: 24.4, url: 'http://127.0.0.1/a.jpg' })).code, 400);
  assert.strictEqual((await call('POST', ['kaamerad'], { nimi: 'X', lat: 59.3, lon: 24.4 }, { kaik: true })).code, 403);
  const c1 = (await call('POST', ['kaamerad'], { nimi: 'Keskväljak', lat: 59.303, lon: 24.41, url: 'http://cam.example/foto.jpg', piirkondId: AREA.id })).b.kaamera;
  assert.ok(c1.id && c1.pilt);
  const lst = (await call('GET', ['kaamerad'], null, { kaik: true })).b; assert.strictEqual(lst.kaamerad.length, 1); assert.strictEqual(lst.kaamerad[0].url, undefined); assert.strictEqual(lst.hoiatused, undefined);
  // pildi vahendus + vahemälu + vale sisu
  const sr = o => ({ writeHead: (c, h) => { o.code = c; o.h = h; }, end: b => { o.body = b; } });
  const get = async id => { const o = {}; await K.route({ req: {}, res: sr(o), method: 'GET', parts: ['kaamerad', id, 'pilt'], rights: { kaik: true }, send: (r, code, b) => { o.code = code; o.err = b; } }).catch(e => { o.code = e.code || 500; o.err = { error: e.message }; }); return o; };
  let r = await get(c1.id); assert.strictEqual(r.code, 200); assert.strictEqual(r.h['Content-Type'], 'image/jpeg'); assert.ok(r.body.equals(JPG));
  const h0 = imgHits; await get(c1.id); assert.strictEqual(imgHits, h0, 'vahemälu');
  const c2 = (await call('POST', ['kaamerad'], { nimi: 'Html', lat: 59.3, lon: 24.4, url: 'http://cam.example/html' })).b.kaamera;
  r = await get(c2.id); assert.strictEqual(r.code, 502); assert.match(r.err.error, /ei andnud pilti/);

  // TarkTee import (ainult piirkonna kaadris olevad Eesti punktid) ja pildi aadress image_path järgi
  const im = await call('POST', ['kaamerad', 'impordi-tarktee'], { piirkondId: AREA.id }); assert.strictEqual(im.code, 200); assert.deepStrictEqual([im.b.leitud, im.b.lisatud], [3, 2]);
  const im2 = await call('POST', ['kaamerad', 'impordi-tarktee'], { piirkondId: AREA.id }); assert.deepStrictEqual([im2.b.lisatud, im2.b.uuendatud], [0, 2], 'kordus ei tee duplikaate');
  const aas = (await call('GET', ['kaamerad'])).b.kaamerad.find(x => x.nimi === 'Ääsmäe'); assert.ok(aas && aas.pilt && aas.allikas === 'tarktee');
  r = await get(aas.id); assert.strictEqual(r.code, 200);
  const inf = (await call('GET', ['kaamerad', aas.id, 'info'])).b.info; assert.strictEqual(inf.tee, 'kuiv'); assert.strictEqual(inf.teeTemp, -2.9);
  tick(2);
  tt = { ...tt, road_status: 'SNOWY', weather_station_id: 17, weather_time: T };
  station = { ...station, measurement_time: T };
  const lyingSnow = (await call('GET', ['kaamerad', aas.id, 'info'])).b.info;
  assert.strictEqual(lyingSnow.teeHoiatus, 'Lumine tee');
  assert.strictEqual(lyingSnow.lumeAeg, null, 'lumine tee ilma sademeta');
  tick(2);
  tt.road_status = 'ICE'; station.precipitation_intensity = 0.1;
  const fallingSnow = (await call('GET', ['kaamerad', aas.id, 'info'])).b.info;
  assert.strictEqual(fallingSnow.teeHoiatus, 'Libe tee');
  assert.strictEqual(fallingSnow.lumeAeg, station.measurement_time);
  tick(61);
  const old = (await call('GET', ['kaamerad', aas.id, 'info'])).b.info;
  assert.strictEqual(old.teeHoiatus, '');
  assert.strictEqual(old.lumeAeg, null);
  tt = { ...tt, road_status: 'DRY', weather_time: T };
  tick(2);

  // hoiatused: välja lülitatud → kirja ei saadeta, aga ajalugu
  await call('POST', ['kaamerad', 'seaded'], { on: false, saajad: 'jyri@rpe.ee, bad@x.ee' });
  meteo.current.snowfall = 0.4; meteo.current.weather_code = 73;
  let k = await K.kontrolli({ kuiv: true }); assert.ok(k.tulemus.some(x => x.hoiatus && /Lumi sajab/.test(x.hoiatus))); assert.strictEqual(sent.length, 0, 'kuiv kontroll ei saada');
  k = await K.kontrolli({}); assert.strictEqual(sent.length, 0); assert.strictEqual(K.load().ajalugu.length, 1);
  // sisse → uus hoiatus saadetakse (halb aadress ei sega head), kordus ei saada
  await call('POST', ['kaamerad', 'seaded'], { on: true }); await K.kontrolli({}); // sama olukord jätkub, hoiatus juba aktiivne
  assert.strictEqual(sent.length, 0, 'aktiivset ei korrata');
  meteo.current.snowfall = 0; meteo.current.weather_code = 3; await K.kontrolli({}); // lõppes
  meteo.current.snowfall = 0.5; meteo.current.weather_code = 73; await K.kontrolli({ linkBase: 'http://nas:8573' }); // uuesti: esimene saatmine
  assert.strictEqual(sent.length, 1); assert.strictEqual(sent[0].to, 'jyri@rpe.ee'); assert.match(sent[0].subject, /Lumi sajab – Keila/); assert.match(sent[0].text, /http:\/\/nas:8573/);
  assert.ok(K.load().ajalugu.some(x => x.saadetud === 1 && x.viga.length === 1), 'halva aadressi viga logitud');
  meteo.current.snowfall = 0; meteo.current.weather_code = 3; await K.kontrolli({}); // lõppes
  meteo.current.snowfall = 0.5; meteo.current.weather_code = 73; await K.kontrolli({}); // taas, aga vaikuse aeg (180 min) pole läbi
  assert.strictEqual(sent.length, 1, 'vaikuse aeg');
  // teeseis (TarkTee): kuiv → ei midagi; jäine → hoiatus; uus kaamera juurde → uuesti
  meteo.current.snowfall = 0; meteo.current.weather_code = 3; await K.kontrolli({}); const n0 = sent.length;
  tt.road_status = 'ICE'; tick(2); await K.kontrolli({});
  assert.strictEqual(sent.length, n0 + 1); assert.match(sent[n0].subject, /Teeolud halvenesid – Keila/); assert.match(sent[n0].text, /Ääsmäe – jäine/);
  await K.kontrolli({}); assert.strictEqual(sent.length, n0 + 1, 'sama seis ei kordu');
  // tehisaru kaamerapildi lugemine: esimene lugemine võtab seisu, halvenemine annab hoiatuse (pilt läheb Claude'ile base64-na)
  tt.road_status = 'DRY'; await call('POST', ['kaamerad', 'seaded'], { ai: true, tee: false }); aiOn = { key: 'k', model: 'm' };
  tick(2); await K.kontrolli({}); assert.ok(ai && ai.messages[0].content[0].source.data === JPG.toString('base64')); assert.strictEqual(ai.model, 'm');
  const n1 = sent.length; aiOut = { tee: 'jaine', lumi_sajab: true, nahtavus: 'halb', kommentaar: 'Tuisk.' };
  tick(2);
  assert.strictEqual((await call('POST', ['kaamerad', c1.id, 'analuusi'], {}, { kaik: true })).code, 403);
  const oldFrame = await call('POST', ['kaamerad', c1.id, 'analuusi'], {});
  assert.notStrictEqual(oldFrame.b.ai.tee, 'jäine / libe', 'sama kaadrit ei analüüsita uuesti enne intervalli');
  frame = Buffer.concat([JPG, Buffer.from('new frame')]);
  tick(4);
  await K.kontrolli({}); assert.ok(sent.length > n1); assert.ok(sent.slice(n1).some(m => /Tee olud halvenesid – Keskväljak/.test(m.subject)));
  assert.ok(sent.slice(n1).some(m => /nähtavus/i.test(m.subject)));
  { const L = (await call('GET', ['kaamerad'], null, { kaik: true })).b, o = L.kaamerad.find(x => x.id === c1.id).olek;
    assert.strictEqual(o.ai.tee, 'jäine / libe'); assert.strictEqual(o.ai.lumi, true); assert.ok(o.hoiatus.includes('lumi')); assert.strictEqual(L.seire.ai, true); assert.strictEqual(L.hoiatused, undefined); }
  tt.image_time = T;
  tick(6);
  const vision = await call('POST', ['kaamerad', aas.id, 'analuusi'], {});
  assert.strictEqual(vision.code, 200);
  assert.strictEqual(vision.b.ai.tee, 'jäine / libe');
  // test-kiri ja kustutamine
  assert.strictEqual((await call('POST', ['kaamerad', 'test'], {})).code, 200);
  assert.strictEqual((await call('DELETE', ['kaamerad', c1.id])).code, 200); assert.strictEqual((await call('DELETE', ['kaamerad', c1.id])).code, 404);
})().then(() => console.log('kaamerad: OK'), e => { console.error(e); process.exit(1); });
