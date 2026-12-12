'use strict';
// Navirec GPS: ühendus (võltsserver), autode seos registrinumbriga, reaalaja asukohad, päeva jälg, automaatne „tehtud“, token ei leki.
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { makeNavirec, cleanCfg, DEF } = require('../lib/navirec');
const { dayOf } = require('../lib/map-dates');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }, wj = (f, v) => fs.writeFileSync(f, JSON.stringify(v));
const V1 = '4d7df82d-56a2-45da-bd8a-affacae26606', V2 = '924da156-1a68-4fce-8da1-a196c9bf22be';
const url = id => `https://api.navirec.com/vehicles/${id}/`;
let T = Date.parse('2026-01-15T11:00:00Z'); const clock = () => T;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(30); } return false; };

// ---------- võlts-Navirec ----------
let clients = [], hits = { veh: 0, stream: 0, hist: 0 }, histPts = [], histOther = [];
const fake = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.headers.authorization !== 'Token tok123') { res.statusCode = 401; return res.end('{}'); }
  assert.ok(/version=/.test(req.headers.accept), 'Accept sisaldab API versiooni');
  assert.ok(/RPE-Haldus/.test(req.headers['user-agent']), 'User-Agent on tuvastatav');
  if (u.pathname === '/vehicles/') { hits.veh++; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify([
    { id: V1, url: url(V1), account: 'https://api.navirec.com/accounts/acc11111-1111-1111-1111-111111111111/', registration: '123 ABC', name_display: 'Džiip 1' },
    { id: V2, url: url(V2), account: 'https://api.navirec.com/accounts/acc11111-1111-1111-1111-111111111111/', registration: '999 ZZZ', name_display: 'Võõras auto' }])); }
  if (u.pathname === '/streams/vehicle_states/') {
    hits.stream++; assert.ok(/account=acc11111/.test(u.search), 'voog küsib konto järgi');
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' }); res.write(JSON.stringify({ event: 'connected' }) + '\n'); clients.push(res); req.on('close', () => { clients = clients.filter(c => c !== res); });
    res.write(JSON.stringify({ event: 'initial_state_sent' }) + '\n'); return;
  }
  if (u.pathname === '/vehicle_history/') { hits.hist++; res.setHeader('Content-Type', 'application/json');
    const points = u.searchParams.get('vehicle') === V1 ? histPts : histOther;
    return res.end(JSON.stringify(points.map(p => ({ time: new Date(p[0]).toISOString(), location: { type: 'Point', coordinates: [p[2], p[1]] }, speed: p[3], digital_input_3: p[5] })))); }
  res.statusCode = 404; res.end('{}');
});
const push = (id, ms, lat, lon, speed = 25, extra = { digital_input_3: true }) => { const line = JSON.stringify({ id: 'e' + ms, event: 'vehicle_state', data: { id: 'e' + ms, vehicle: url(id), time: new Date(ms).toISOString(), location: { type: 'Point', coordinates: [lon, lat] }, speed, heading: 90, ...extra } }) + '\n'; for (const c of clients) c.write(line); };

// ---------- andmed ----------
const data = {
  tehnika: [{ id: 't1', nimi: 'Lumi' }, { id: 't2', nimi: 'Muu' }],
  autod: [{ id: 'c1', nimi: 'Džiip 1', number: '123abc', tehnikaId: 't1' }, { id: 'c2', nimi: 'Teine', number: '555 XYZ', tehnikaId: 't2' }], ajalugu: [],
  loigud: [
    { id: 'L1', tehnikaId: 't1', nimi: 'Jõe tänav', staatus: 'ootel', geom: [[[59.3000, 24.4000], [59.3000, 24.4060]]] },           // sõidetakse läbi
    { id: 'L2', tehnikaId: 't1', nimi: 'Kaugel', staatus: 'ootel', geom: [[[59.3100, 24.4000], [59.3100, 24.4060]]] },            // jääb katmata
    { id: 'L3', tehnikaId: 't1', nimi: 'Pooleldi', staatus: 'ootel', geom: [[[59.3050, 24.4000], [59.3050, 24.4060]]] },          // ainult esimene pool
    { id: 'L4', tehnikaId: 't1', nimi: 'Võõra auto tee', staatus: 'ootel', geom: [[[59.3150, 24.4000], [59.3150, 24.4060]]] },    // läbib Navireci auto, mida RPE Halduses pole
    { id: 'L5', tehnikaId: 't1', nimi: 'Roomamine', staatus: 'ootel', geom: [[[59.3200, 24.4000], [59.3200, 24.4060]]] },         // sõidetakse liiga aeglaselt (seismine/tühikäik)
    { id: 'L6', tehnikaId: 't1', nimi: 'Ajaloost', staatus: 'ootel', geom: [[[59.3250, 24.4000], [59.3250, 24.4060]]] },         // jälg tuleb Navireci ajaloost (taaskäivituse järel)
    { id: 'L7', nimi: 'Teise auto lõik', staatus: 'ootel', autoId: 'c2', geom: [[[59.3300, 24.4000], [59.3300, 24.4060]]] }, // määratud teisele autole: Džiip ei loe
    { id: 'L8', nimi: 'Ilma autota ja värvita', staatus: 'ootel', geom: [[[59.3350, 24.4000], [59.3350, 24.4060]]] },     // GPS ei märgi
    { id: 'L9', nimi: 'Teise värvi lõik', staatus: 'ootel', tehnikaId: 't2', geom: [[[59.3400, 24.4000], [59.3400, 24.4060]]] }, // värv t2 = Teine auto, Džiip ei loe
    { id: 'L10', nimi: 'Määratud Džiibile', staatus: 'ootel', autoId: 'c1', geom: [[[59.3450, 24.4000], [59.3450, 24.4060]]] }, // oma auto, värvi pole vaja
    { id: 'L11', tehnikaId: 't1', nimi: 'Liiga kiire', staatus: 'ootel', geom: [[[59.3500, 24.4000], [59.3500, 24.4060]]] },     // 70 km/h > suurim
    { id: 'L12', tehnikaId: 't1', nimi: 'Sahk üleval', staatus: 'ootel', geom: [[[59.3550, 24.4000], [59.3550, 24.4060]]] },    // signaal väljas
    { id: 'L13', tehnikaId: 't1', nimi: 'Sahk all', staatus: 'ootel', geom: [[[59.3600, 24.4000], [59.3600, 24.4060]]] }        // signaal sees
  ]
};
const too = { load: () => data, update: fn => !!fn(data, (me, tegevus, info) => data.ajalugu.push({ kes: me.nimi, tegevus, info })) };
const N = makeNavirec({ dataDir: dir, readJSON: rj, writeJSON: wj, too, now: clock });
const call = async (method, parts, body, rights = { muuda: true }) => { let out; await N.route({ req: { body }, res: {}, method, parts, rights, A: () => {}, readBody: async () => body || {}, send: (r, code, o) => { out = { code, o }; } }); return out; };
const along = (id, lat, lon0, lon1, step, speed = 25, t0 = T) => { let t = t0; for (let lon = lon0; lon <= lon1 + 1e-9; lon += step) { push(id, t, lat, lon, speed); t += 10e3; } return t; };

(async () => {
  // seadete puhastus
  assert.strictEqual(cleanCfg({ token: 'Token abc123' }, DEF).token, 'abc123');
  assert.strictEqual(cleanCfg({ radius: 999, share: 5, minSpeed: -4 }, DEF).radius, 60);
  assert.strictEqual(cleanCfg({ share: 5 }, DEF).share, 40);
  assert.strictEqual(DEF.dayStart, 5, 'tööpäev algab 05:00');
  assert.throws(() => cleanCfg({ winFrom: '25:00' }, DEF), /HH:MM/);
  assert.throws(() => cleanCfg({ minSpeed: 30, maxSpeed: 20 }, DEF), /Suurim kiirus/);
  assert.strictEqual(cleanCfg({ maxSpeed: 0 }, DEF).maxSpeed, 0);
  assert.throws(() => cleanCfg({ account: 'ei sobi!' }, DEF), /Konto ID/);
  assert.strictEqual(cleanCfg({ token: '   ' }, Object.assign({}, DEF, { token: 'vana' })).token, 'vana', 'tühi token ei kustuta vana');
  assert.strictEqual(cleanCfg({ eemaldaToken: true }, Object.assign({}, DEF, { token: 'vana' })).token, '');

  await new Promise(r => fake.listen(0, '127.0.0.1', r)); process.env.RPE_NAVIREC_URL = 'http://127.0.0.1:' + fake.address().port;

  // vale token → arusaadav viga, midagi ei salvestu kogemata sisse
  await call('POST', ['gps', 'seaded'], { token: 'vale', on: false });
  await assert.rejects(() => call('POST', ['gps', 'test']), /ei võtnud tokenit vastu/);
  // õigused: vaatajale seaded ei kuulu
  await assert.rejects(() => call('POST', ['gps', 'seaded'], { on: true }, { kaik: true }), /planeerija/);
  await assert.rejects(() => call('GET', ['gps'], null, { juht: true }), /Pole õigust/);

  // token õige + test: autod ja seos registrinumbri järgi (tühikud ja suurtäht ei loe)
  await call('POST', ['gps', 'seaded'], { token: 'tok123', on: false });
  const t = await call('POST', ['gps', 'test']);
  assert.strictEqual(t.o.autosid, 2);
  assert.strictEqual(t.o.autod.find(x => x.vid === V1).autoId, 'c1');
  assert.strictEqual(t.o.autod.find(x => x.vid === V2).autoId, '', 'võõras auto jääb sidumata');
  await assert.rejects(() => call('POST', ['gps', 'seaded'], { token: 'vale', kontrolliToken: true }), /ei võtnud tokenit vastu/);
  assert.strictEqual((await call('POST', ['gps', 'test'])).o.autosid, 2, 'vigane uus token ei kirjuta toimivat üle');
  // käsitsi seos ja selle eemaldamine
  await call('POST', ['gps', 'seo'], { vid: V2, autoId: 'c2' }); assert.strictEqual((await call('POST', ['gps', 'test'])).o.autod.find(x => x.vid === V2).autoId, 'c2');
  await call('POST', ['gps', 'seo'], { vid: V2, autoId: '' }); assert.strictEqual((await call('POST', ['gps', 'test'])).o.autod.find(x => x.vid === V2).autoId, '');
  await assert.rejects(() => call('POST', ['gps', 'seo'], { vid: V2, autoId: 'olematu' }), /Autot ei leitud/);

  // Navireci jälg Jõe tänava ajaloost (taaskäivituse järel täidetakse päev ajaloost)
  const h0 = T - 3600e3; histPts = []; for (let i = 0, lon = 24.4000; lon <= 24.4062; lon += 0.0004, i++) histPts.push([h0 + i * 10e3, 59.3250, lon, 30]);

  // sisse lülitamine: voog avaneb
  const s = await call('POST', ['gps', 'seaded'], { on: true, account: '' });
  assert.ok(!/tok123/.test(JSON.stringify(s.o)), 'token ei lähe brauserisse (seaded)');
  assert.strictEqual(s.o.seaded.tokenSet, true); assert.strictEqual(s.o.seaded.tokenLõpp, '…k123');
  assert.ok(await until(() => clients.length === 1), 'voog ühendus tekkis'); assert.ok(hits.stream >= 1);

  // jälgimine on vaikimisi väljas: auto ei ilmu kaardile ega salvesta jälge, kuni „Jälgi“ pole sees
  await call('POST', ['gps', 'test']);
  push(V1, T, 59.3000, 24.3995, 20); await sleep(150);
  assert.strictEqual((await call('GET', ['gps'])).o.autod.length, 0, 'jälgimata auto ei ole kaardil');
  assert.strictEqual((await call('POST', ['gps', 'test'])).o.autod.find(x => x.vid === V1).jälgi, false);
  assert.ok(!N._state.tracks().v[V1], 'jälgimata auto jälge ei salvestata');
  await assert.rejects(() => call('POST', ['gps', 'auto'], { vid: V1, signaal: { f: 'drop_table' } }), /Vigane signaal/);
  await call('POST', ['gps', 'auto'], { vid: V1, on: true });
  await call('POST', ['gps', 'auto'], { vid: V2, on: true });   // seotud autot pole → ikkagi ei jälgita
  assert.ok(await until(() => data.loigud.find(l => l.id === 'L6').staatus === 'tehtud'), 'jälgimise sisselülitamine täidab päeva ajaloost ja märgib');
  // reaalaja asukoht
  T += 1000; push(V1, T, 59.3000, 24.3995, 20);
  assert.ok(await until(async () => (await call('GET', ['gps'])).o.autod.length === 1), 'auto ilmus kaardile');
  let g = (await call('GET', ['gps'])).o;
  assert.strictEqual(g.autod[0].auto, 'Džiip 1'); assert.strictEqual(g.autod[0].asukoht.speed, 20); assert.ok(Math.abs(g.autod[0].asukoht.lat - 59.3) < 1e-6);
  assert.strictEqual(g.ühendatud, true);
  assert.ok(!/tok123/.test(JSON.stringify(g)), 'token ei lähe brauserisse (nimekiri)');
  assert.ok(g.autod.every(x => x.vid !== V2), 'võõrast autot kaardil ei näidata');
  assert.ok((await call('GET', ['gps'], null, { kaik: true })).o.seaded === undefined, 'vaataja ei saa seadeid');

  // töösignaal: Džiibil nõutakse digital_input_3 = sees (L1…L11 sõidus on see sees, L12 ajal väljas)
  await call('POST', ['gps', 'auto'], { vid: V1, signaal: { f: 'digital_input_3', op: 'on' } });
  assert.strictEqual((await call('POST', ['gps', 'test'])).o.autod.find(x => x.vid === V1).signaal.f, 'digital_input_3');
  // sõidame: L1 täielikult (kiirus 25), L2 ei katta, L3 pool, L4 võõra autoga, L5 aeglaselt (1 km/h)
  T += 60e3; let t1 = along(V1, 59.30002, 24.3996, 24.4064, 0.0009);
  along(V1, 59.3050, 24.4000, 24.4030, 0.0009, 25, t1 + 20e3);
  along(V2, 59.3150, 24.3996, 24.4064, 0.0009);
  along(V1, 59.3200, 24.3996, 24.4064, 0.0009, 1, t1 + 400e3);
  along(V1, 59.3300, 24.3996, 24.4064, 0.0009, 25, t1 + 700e3);        // L7 on määratud teisele autole
  along(V1, 59.3350, 24.3996, 24.4064, 0.0009, 25, t1 + 800e3);        // L8: ei autot ega värvi
  along(V1, 59.3400, 24.3996, 24.4064, 0.0009, 25, t1 + 900e3);        // L9: teise värvi lõik
  along(V1, 59.3450, 24.3996, 24.4064, 0.0009, 25, t1 + 1000e3);       // L10: määratud Džiibile
  along(V1, 59.3500, 24.3996, 24.4064, 0.0009, 70, t1 + 1100e3);       // L11: liiga kiire
  { let t = t1 + 1200e3; for (let lon = 24.3996; lon <= 24.4064; lon += 0.0009, t += 10e3) push(V1, t, 59.3550, lon, 25, { digital_input_3: false, ignition: true }); // L12: sahk üleval
    for (let lon = 24.3996; lon <= 24.4064; lon += 0.0009, t += 10e3) push(V1, t, 59.3600, lon, 25, { digital_input_3: true }); }              // L13: sahk all
  T = t1 + 1500e3;
  assert.ok(await until(() => Object.keys(N._state.tracks().v).length >= 1 && (N._state.tracks().v[V1] || []).length > 20), 'jälg salvestub');

  assert.ok(await until(() => ((N._state.tracks().v[V1] || []).filter(p => p[4] === 1 && Math.abs(p[1] - 59.36) < 1e-4).length > 3)), 'signaaliga punktid salvestusid');
  assert.ok((await call('POST', ['gps', 'test'])).o.autod.find(x => x.vid === V1).signaalid.digital_input_3 !== undefined, 'signaalid on valikuks nähtavad');
  const e1 = await call('POST', ['gps', 'kontrolli']);
  const st = id => data.loigud.find(l => l.id === id);
  assert.strictEqual(st('L1').staatus, 'tehtud', 'L1 läbitud → tehtud'); assert.ok(st('L1').tehtud.gps && /Džiip 1/.test(st('L1').tehtud.kes));
  assert.strictEqual(st('L2').staatus, 'ootel'); assert.strictEqual(st('L3').staatus, 'ootel', 'poolik katvus ei piisa');
  assert.strictEqual(st('L4').staatus, 'ootel', 'võõra (RPE Halduses mitte olevate) autode sõit ei loe');
  assert.strictEqual(st('L5').staatus, 'ootel', 'liiga aeglane sõit ei loe');
  assert.strictEqual(st('L6').staatus, 'tehtud', 'päeva ajalugu täidab jälje taaskäivituse järel'); assert.ok(hits.hist >= 1);
  assert.strictEqual(st('L7').staatus, 'ootel', 'teisele autole määratud lõik ei loe Džiibi sõitu');
  assert.strictEqual(st('L8').staatus, 'ootel', 'ilma auto ja värvita lõiku GPS ei märgi');
  assert.strictEqual(st('L9').staatus, 'ootel', 'teise värvi (tehnika) lõiku Džiip ei märgi');
  assert.strictEqual(st('L10').staatus, 'tehtud', 'Džiibile määratud lõik märgitakse ka ilma värvita');
  assert.strictEqual(st('L11').staatus, 'ootel', 'üle suurima kiiruse ei loe');
  assert.strictEqual(st('L12').staatus, 'ootel', 'töösignaal väljas (sahk üleval) ei loe');
  assert.strictEqual(st('L13').staatus, 'tehtud', 'töösignaal sees loeb');
  assert.deepStrictEqual(e1.o.märgitud.map(x => x.id).sort(), ['L1', 'L10', 'L13']);
  assert.ok(data.ajalugu.some(h => /Lõik tehtud \(GPS\)/.test(h.tegevus) && /Jõe tänav/.test(h.info)), 'ajaloo kirje');
  // teist korda sama tulemus ei dubleeri
  assert.strictEqual((await call('POST', ['gps', 'kontrolli'])).o.märgitud.length, 0);
  // kasutaja võtab märke tagasi → samal päeval ei pandud uuesti
  Object.assign(st('L1'), { staatus: 'ootel', tehtud: null }); assert.strictEqual((await call('POST', ['gps', 'kontrolli'])).o.märgitud.length, 0); assert.strictEqual(st('L1').staatus, 'ootel');
  // jälg kaardile
  const jg = (await call('GET', ['gps', 'jalg'])).o.jäljed; assert.ok(jg.c1 && jg.c1.length > 5 && Array.isArray(jg.c1[0]));
  // tööaken: väljaspool akent sõit ei loe (uus lõik samal teel kui L1)
  const mm = ms => new Date(ms).toLocaleTimeString('sv', { timeZone: 'Europe/Tallinn', hour: '2-digit', minute: '2-digit' });
  const hh = n => String((Math.floor(+mm(T).slice(0, 2)) + n + 24) % 24).padStart(2, '0') + ':00';
  data.loigud.push({ id: 'L14', tehnikaId: 't1', nimi: 'Uus lõik', staatus: 'ootel', geom: [[[59.3000, 24.4000], [59.3000, 24.4060]]] });
  await call('POST', ['gps', 'seaded'], { winOn: true, winFrom: hh(2), winTo: hh(3) });
  assert.strictEqual((await call('POST', ['gps', 'kontrolli'])).o.märgitud.length, 0, 'väljaspool tööakent ei märgita'); assert.strictEqual(st('L14').staatus, 'ootel');
  await call('POST', ['gps', 'seaded'], { winOn: true, winFrom: hh(-3), winTo: hh(3) });
  assert.deepStrictEqual((await call('POST', ['gps', 'kontrolli'])).o.märgitud.map(x => x.id), ['L14'], 'tööakna sees märgitakse');
  await call('POST', ['gps', 'seaded'], { winOn: false });
  // käsitsi märge ei lähtestu iial; GPS-märge lähtestub järgmisel päeval
  st('L2').staatus = 'tehtud'; st('L2').tehtud = { t: new Date(T).toISOString(), kes: 'Mari' };
  T += 26 * 3600e3;
  const e3 = await call('POST', ['gps', 'kontrolli']); assert.strictEqual(e3.o.lähtestatud, 4, 'GPS-märked (L6, L10, L13, L14) lähtestuvad uuel tööpäeval'); assert.strictEqual(st('L6').staatus, 'ootel');
  assert.strictEqual(st('L2').staatus, 'tehtud', 'käsitsi märge jääb');
  // automaatika välja → ei märgi
  await call('POST', ['gps', 'seaded'], { autoOn: false }); assert.strictEqual((await call('POST', ['gps', 'kontrolli'])).o.märgitud.length, 0);

  // The same route can require two machines. A GPS trace for c1 closes only its own assignment.
  const dayPoint = T - 60_000;
  const parallelWork = { id: 'shared', nimi: 'Kahe masina lõik', pikkus: 110, toolaadId: 'auto-work', staatus: 'ootel',
    maarangud: [{ liik: 'auto', id: 'c1' }, { liik: 'auto', id: 'c2' }],
    geom: [[[59.3, 24.4], [59.3, 24.402]]] };
  data.toolaadid = [{ id: 'auto-work', gpsLopp: 'auto' }];
  data.loigud.push(parallelWork);
  await call('POST', ['gps', 'seaded'], { autoOn: true });
  const point = [dayPoint, 59.3, 24.4, 25, 1];
  N._state.tracks().v[V1] = [point, [dayPoint + 10_000, 59.3, 24.402, 25, 1]];
  N.evaluate();
  assert.ok(parallelWork.maarangud[0].tehtud);
  assert.ok(parallelWork.maarangud[0].gps.geom.length);
  assert.equal(parallelWork.maarangud[1].tehtud, undefined);
  assert.equal(parallelWork.staatus, 'ootel');
  await call('POST', ['gps', 'seaded'], { autoOn: false });
  data.loigud.pop();

  // katvuse mõõt
  assert.ok(N.coverage([[[59.3, 24.4], [59.3, 24.402]]], [[0, 59.3001, 24.4, 20], [10, 59.3001, 24.402, 20]], 20) > 0.95);
  assert.ok(N.coverage([[[59.3, 24.4], [59.3, 24.402]]], [[0, 59.301, 24.4, 20], [10, 59.301, 24.402, 20]], 20) < 0.05, '110 m eemal ei loe');

  T = Date.parse('2025-12-10T12:00:00Z');
  const centre = T - 60 * 60e3;
  histPts = [true, true, false, false, true].map((active, i) => [centre + (i === 4 ? 420 : i * 60) * 1000, 59.36, 24.4 + i * .002, 25, null, active]);
  data.piirkonnad = [{ id: 'keila' }];
  data.toolaadid = [{ id: 'road3', nimi: 'Talihooldus', hooldusklass: 'tee3' }];
  for (const id of ['L7', 'L12', 'L13']) Object.assign(st(id), { piirkondId: 'keila', toolaadId: 'road3' });
  st('L13').geom = [[[59.36, 24.4], [59.36, 24.402]]];
  await call('POST', ['gps', 'auto'], { vid: V1, signaal: { f: 'digital_input_3', op: 'on', liik: 'sahk' } });
  const options = { piirkond: 'keila', from: dayOf(T), to: dayOf(T), radius: 15, autod: [V1, V2] };
  const snapshot = JSON.stringify(data);
  const result = (await call('POST', ['gps', 'analuus'], options, { kaik: true })).o;
  assert.strictEqual(result.catalog.length, 1);
  assert.strictEqual(result.rows.find(row => row.id === 'L13').status, 'done');
  assert.strictEqual(result.rows.find(row => row.id === 'L13').kategooria, 'tee3');
  assert.strictEqual(result.rows.find(row => row.id === 'L12').status, 'todo');
  assert.strictEqual(result.rows.find(row => row.id === 'L7').status, 'unknown');
  assert.deepStrictEqual(result.trips[0].totals, { on: 120000, off: 60000, unknown: 240000 });
  assert.strictEqual(result.trips[0].intervals[1].label, 'Sahk üleval');
  assert.strictEqual(result.trips[0].paths.length, 2);
  assert.strictEqual(JSON.stringify(data), snapshot, 'analüüs ei muuda salvestatud töid');
  assert.ok(!JSON.stringify(result).includes('tok123'));
  assert.ok(!JSON.stringify((await call('GET', ['gps', 'diagnostika'], null, { kaik: true })).o).includes('tok123'));
  await assert.rejects(() => call('POST', ['gps', 'analuus'], options, { juht: true }), /Pole õigust/);
  await assert.rejects(() => call('POST', ['gps', 'analuus'], { ...options, from: '2025-11-01' }), /31-päevane/);

  data.autod[1].tehnikaId = 't1';
  await call('POST', ['gps', 'seo'], { vid: V2, autoId: 'c2' });
  await call('POST', ['gps', 'auto'], { vid: V2, on: true });
  data.piirkonnad[0].bbox = [59.355, 24.400, 59.365, 24.405];
  const earlier = centre - 86400000;
  const path = longitudes => longitudes.map((lon, i) => [earlier + i * 30000, 59.36, lon, 25, null, true]);
  histPts = path([24.4, 24.402, 24.404, 24.39]);
  histOther = path([24.404, 24.406, 24.408]);
  st('L13').geom = [[[59.36, 24.4], [59.36, 24.408]]];
  const shared = { ...options, from: dayOf(earlier), to: dayOf(earlier) };
  const solo = (await call('POST', ['gps', 'analuus'], { ...shared, autod: [V1] })).o;
  assert.strictEqual(solo.rows.find(r => r.id === 'L13').status, 'partial');
  const both = (await call('POST', ['gps', 'analuus'], shared)).o;
  assert.strictEqual(both.rows.find(r => r.id === 'L13').status, 'done', 'seotud masinate jäljed katavad lõigu ühiselt');
  assert.strictEqual(both.trips[0].count, 3, 'tööpiirkonnast väljas punkt jäetakse kaardijäljest välja');
  assert.strictEqual(both.trips[0].totals.on, 60000);
  const allPlaces = (await call('POST', ['gps', 'analuus'], { ...shared, areaOnly: false })).o;
  assert.strictEqual(allPlaces.trips[0].count, 4);

  // väljalülitus sulgeb voo
  await call('POST', ['gps', 'seaded'], { on: false });
  assert.ok(await until(() => clients.length === 0), 'voog suletakse'); assert.strictEqual((await call('GET', ['gps'])).o.on, false);
  const pathCar = ['gps','seos','c1'];
  await assert.rejects(() => call('POST', pathCar, {oma:true,token:'vale'}), /ei võtnud/);
  const own = {oma:true,token:'tok123'};
  const choices = await call('POST', pathCar, own);
  assert(choices.o.list.some(v=>v.id===V1));
  const bound = await call('POST', pathCar, {...own,vid:V1});
  assert(bound.o.oma && !JSON.stringify(bound).includes('tok123'));
  assert.ok(await until(()=>clients.length===1));
  push(V1,T+600000,59.31,24.42);
  assert.ok(await until(()=>N.locations(data).some(a=>a.autoId==='c1' && a.asukoht.lat===59.31)));
  await call('POST',pathCar,{eemalda:true});
  assert.ok(await until(()=>clients.length===0));
  assert(!N.locations(data).length);
  N.stop(); fake.close(); clients.forEach(c => c.end());
  console.log('navirec: OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
