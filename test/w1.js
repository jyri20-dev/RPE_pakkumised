'use strict';
// Kaugus baasist (võlts-võrk), hinnakirja uuendus, püsimärk m², nimekirja järjestus, kliendid, statistika, versioonid.
// Käivita: node test/w1.js (võrku ei kasutata)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const geo = require('../lib/geo');
const { migratePrices } = require('../lib/pricemig');
const { makeClients, keyOf, coreOf, regFromText } = require('../lib/clients');
const { computeStats } = require('../lib/stats');
const { makeVersions, onSave } = require('../lib/versions');
const RL = require('../public/nimekiri.js');
const RC = require('../public/calc.js');
const seed = require('../seed.js');

const tests = []; const t = (name, fn) => tests.push([name, fn]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-w1-'));

// ---------- kaugus ----------
const KULLI = 'Riigimaantee 24180 Veelikse – Vana-Kariste km 7,193 asuv Kulli (664) silla ümberehitus';
const URU = 'Riigitee nr 19270 Suigu-Tootsi tee km 3,296 asuv Uru (749) silla ja selle pealesõitude remont';
t('geo: kohanimed objekti nimest', () => {
  assert.deepStrictEqual(geo.buildQueries({ nm: KULLI }).map(q => q.q), ['Veelikse', 'Vana-Kariste', 'Kulli']);
  assert.deepStrictEqual(geo.buildQueries({ nm: URU }).map(q => [q.q, q.kind]), [['Suigu-Tootsi', 'ots'], ['Suigu', 'osa'], ['Tootsi', 'osa'], ['Uru', 'objekt']]);
  assert.deepStrictEqual(geo.buildQueries({ nm: 'Tulika tn remont', aadress: 'Tulika tn 15' }).map(q => q.q), ['Tulika tn 15']);
  assert.deepStrictEqual(geo.buildQueries({ q: 'Tartu' }).map(q => q.q), ['Tartu'], 'vabatekst');
  assert.deepStrictEqual(geo.buildQueries({}), []);
});
t('geo: URL-id ja vastuste lugemine', () => {
  const u = new URL(geo.nominatimUrl('Vana-Kariste'));
  assert.strictEqual(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.strictEqual(u.searchParams.get('q'), 'Vana-Kariste'); assert.strictEqual(u.searchParams.get('countrycodes'), 'ee'); assert.strictEqual(u.searchParams.get('format'), 'jsonv2');
  assert.strictEqual(geo.osrmUrl({ lat: 59.43, lon: 24.55 }, { lat: 58.1, lon: 25.7 }), 'https://router.project-osrm.org/route/v1/driving/24.550000,59.430000;25.700000,58.100000?overview=false&alternatives=false&steps=false');
  assert.deepStrictEqual(geo.parseNominatim([{ lat: '58.12', lon: '25.71', display_name: 'Veelikse, Mulgi vald, Viljandi maakond, Eesti' }]), { lat: 58.12, lon: 25.71, nimi: 'Veelikse, Mulgi vald, Viljandi maakond' });
  assert.strictEqual(geo.parseNominatim([]), null); assert.strictEqual(geo.parseNominatim({ error: 'x' }), null);
  assert.deepStrictEqual(geo.parseOsrm({ code: 'Ok', routes: [{ distance: 204600, duration: 8400 }] }), { km: 204.6, min: 140 });
  assert.strictEqual(geo.parseOsrm({ code: 'NoRoute', routes: [] }), null);
  assert.deepStrictEqual(geo.parseCoords('59.4296, 24.5480'), { lat: 59.4296, lon: 24.548 }); assert.strictEqual(geo.parseCoords('Ranna tee 13, Tabasalu'), null);
  assert.ok(Math.abs(geo.haversine({ lat: 59.437, lon: 24.7536 }, { lat: 58.3780, lon: 26.7290 }) - 164.5) < 3, 'Tallinn–Tartu ~165 km');
});
// võltsvõrk: Nominatim ja OSRM vastused, loendab päringud ja kontrollib User-Agenti
function fakeNet(places, routeKm, opt) {
  opt = opt || {};
  const calls = [];
  const fetch = async (url, o) => {
    calls.push(url);
    assert.ok(/^RPE-Pakkumised\/[\w.]+ \(info@rpe\.ee\)$/.test(o.headers['User-Agent']), 'User-Agent');
    assert.ok(o.signal, 'aegumine');
    if (opt.fail) throw Object.assign(new Error('getaddrinfo ENOTFOUND nominatim.openstreetmap.org'), { name: 'TypeError' });
    const u = new URL(url);
    if (u.hostname === 'nominatim.openstreetmap.org') { const p = places[u.searchParams.get('q')]; return { ok: true, json: async () => p ? [{ lat: String(p[0]), lon: String(p[1]), display_name: u.searchParams.get('q') + ', Eesti' }] : [] }; }
    if (u.pathname.endsWith('/bridges/MapServer/0/query')) {
      assert.strictEqual(u.searchParams.get('outSR'), '4326');
      const feature = (name, x, y) => ({ attributes: { road_nr: 24180, bridge_name: name }, geometry: { x, y } });
      return { ok: true, json: async () => ({ features: opt.bridge ? [feature('Koodre sild', 25.3, 58.2), feature('Kulli sild', 25.2819064, 58.1663554)] : [] }) };
    }
    if (u.pathname.endsWith('/routing/NAServer/Route/solve')) {
      if (opt.noRoute) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, json: async () => ({ routes: { features: [{ attributes: { StopCount: 2, Total_length: routeKm * 1000, Total_time: 146 } }] } }) };
    }
    throw new Error('võõras aadress ' + url);
  };
  let clock = 1e12; const waits = [];
  return { fetch, calls, now: () => clock, sleep: async ms => { waits.push(ms); clock += ms; }, waits };
}
const PL = { 'Ranna tee 13, Tabasalu': [59.4296, 24.548], Veelikse: [58.06, 25.70], 'Vana-Kariste': [58.10, 25.80], Suigu: [58.40, 24.60], Tootsi: [58.55, 24.82] };
t('geo: Kulli – ligikaudsed tee otsad, Tark Tee, vahemälu ja 1 päring/s', async () => {
  const dir = tmp(); const n = fakeNet(PL, 204.6);
  const G = geo.makeGeo({ dataDir: dir, version: '9.9.9', fetch: n.fetch, now: n.now, sleep: n.sleep });
  const r = await G.distance({ nm: KULLI, km: '7,193' }, 'Ranna tee 13, Tabasalu');
  assert.strictEqual(r.km, 205); assert.ok(/^Tark Tee · kiireim marsruut, Veelikse → Vana-Kariste km 7,193$/.test(r.kuidas), r.kuidas);
  assert.strictEqual(r.hinnang, true);
  assert.ok(r.lat > 58.06 && r.lat < 58.1 && r.lon > 25.7 && r.lon < 25.8, 'objekt otste vahel');
  assert.ok(r.osm_link.startsWith('https://www.openstreetmap.org/directions?'));
  assert.strictEqual(n.calls.filter(u => u.includes('nominatim')).length, 3, 'baas + kaks otsa');
  assert.ok(n.waits.length >= 2 && n.waits.every(w => w >= 1000), 'Nominatim max 1 päring sekundis');
  assert.ok(fs.existsSync(path.join(dir, 'geo-cache.json')));
  const before = n.calls.length;
  const r2 = await G.distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu');
  assert.strictEqual(n.calls.length, before, 'teine kord vahemälust'); assert.strictEqual(r2.km, 205, 'tee km objekti nimest');
  // uus objekt samas kaustas: vahemälu failist
  const G2 = geo.makeGeo({ dataDir: dir, now: n.now, fetch: async () => { throw new Error('ei tohi võrku minna'); } });
  assert.strictEqual((await G2.distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu')).km, 205);
});
t('geo: Kulli silla registripunkt ja ametlik marsruut', async () => {
  const n = fakeNet(PL, 194.45, { bridge: true });
  const G = geo.makeGeo({ fetch: n.fetch, now: n.now, sleep: n.sleep });
  const r = await G.distance({ nm: KULLI }, '59.424551, 24.543118');
  assert.deepStrictEqual([r.lat, r.lon, r.km, r.hinnang], [58.166355, 25.281906, 194, false]);
  assert.strictEqual(r.allikas, 'Transpordiamet · Tark Tee');
  assert.deepStrictEqual(n.calls.map(x => new URL(x).hostname), ['tarktee.transpordiamet.ee', 'tarktee.transpordiamet.ee']);
  const query = new URL(n.calls[1]).searchParams;
  assert.strictEqual(query.get('stops'), '24.543118,59.424551;25.2819064,58.1663554');
  assert.strictEqual(query.get('ignoreInvalidLocations'), 'false');
});
t('geo: Uru – „Suigu-Tootsi“ osadena; koordinaatidega baas', async () => {
  const n = fakeNet(PL, 120);
  const G = geo.makeGeo({ dataDir: tmp(), fetch: n.fetch, now: n.now, sleep: n.sleep });
  const r = await G.distance({ nm: URU }, '59.4296, 24.5480');
  assert.strictEqual(r.km, 120); assert.ok(/Suigu → Tootsi km 3,296/.test(r.kuidas), r.kuidas);
  assert.ok(!n.calls.some(u => /Ranna/.test(decodeURIComponent(u))), 'koordinaatidega baasi ei otsita');
});
t('geo: võrguta NAS ja marsruudi viga – ei viska, annab teate või umbkaudse', async () => {
  const off = fakeNet(PL, 0, { fail: true });
  const r = await geo.makeGeo({ dataDir: tmp(), fetch: off.fetch, now: off.now, sleep: off.sleep }).distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu');
  assert.ok(!r.km && /ühendust/.test(r.viga), JSON.stringify(r));
  const nr = fakeNet(PL, 0, { noRoute: true });
  const r2 = await geo.makeGeo({ dataDir: tmp(), fetch: nr.fetch, now: nr.now, sleep: nr.sleep }).distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu');
  assert.ok(r2.km > 150 && r2.km < 260 && /linnulend/.test(r2.kuidas) && r2.hoiatus, JSON.stringify(r2));
  const none = fakeNet({ 'Ranna tee 13, Tabasalu': [59.4, 24.5] }, 10);
  const r3 = await geo.makeGeo({ dataDir: tmp(), fetch: none.fetch, now: none.now, sleep: none.sleep }).distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu');
  assert.ok(/ei leitud/.test(r3.viga));
  assert.ok(/kohanime/.test((await geo.makeGeo({ fetch: none.fetch }).distance({ nm: '' }, 'x')).viga));
  // aegumine: fetch ei vasta → AbortSignal katkestab (lühike aeg testis)
  const hang = (u, o) => new Promise((ok, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)));
  const keep = setTimeout(() => {}, 5000); // AbortSignal.timeout ei hoia protsessi elus
  const t0 = Date.now(); const r4 = await geo.makeGeo({ dataDir: tmp(), fetch: hang, timeout: 50 }).distance({ nm: KULLI }, 'Ranna tee 13, Tabasalu'); clearTimeout(keep);
  assert.ok(r4.viga && Date.now() - t0 < 3000, 'aegumine');
});

// ---------- hinnakiri ----------
t('hinnakiri: puuduvad vaikimisi read juurde, olemasolevad puutumata, kustutatud tagasi ei tule', () => {
  const old = seed.prices.filter(p => !['pmk', 'maj'].includes(p.id)).map(p => Object.assign({}, p, { p: 11, nm: p.nm + ' (oma)' }));
  const r = migratePrices(old, seed.prices, null);
  assert.deepStrictEqual(r.added.sort(), ['maj', 'pmk']);
  assert.ok(r.prices.filter(p => old.some(o => o.id === p.id)).every(p => p.p === 11 && / \(oma\)$/.test(p.nm)), 'vanad read samad');
  const ids = r.prices.map(p => p.id); assert.ok(ids.indexOf('pmk') > ids.indexOf('ptp') && ids.indexOf('maj') > ids.indexOf('tma'), 'õiges rühmas');
  assert.ok(r.seen.includes('pmk'));
  // admin kustutas pmk → järgmisel käivitusel ei lisata
  const r2 = migratePrices(r.prices.filter(p => p.id !== 'pmk'), seed.prices, r.seen); assert.deepStrictEqual(r2.added, []);
  assert.deepStrictEqual(migratePrices(seed.prices, seed.prices, null).added, []);
});
t('püsimärk m²: kululoendi rida 70102 saab püsimärgi hinna', () => {
  const pr = seed.prices.map(p => Object.assign({}, p, { p: p.id === 'pmk' ? 95 : 10 }));
  const m = RC.matchPrice({ nm: 'Tekstiline juhatusmärk (II klassi kile) – 641-"Halliste jõgi"', u: 'm²' }, pr); assert.strictEqual(m && m.id, 'pmk');
  assert.strictEqual(RC.matchPrice({ nm: 'Tekstiline juhatusmärk', u: 'tk' }, pr), null, 'ühik peab sobima');
  assert.strictEqual(RC.matchPrice({ nm: 'Tähispost', u: 'tk' }, pr).id, 'ptp');
  const o = RC.buildOffer({ rh: '1', la: 'Töömaa tähistus', ku: 2 }, [{ kind: 'kululoend', fileId: 'x', name: 'k.xlsx', kl: { rows: [{ art: '70102', nm: 'Tekstiline juhatusmärk – 641', u: 'm2', q: 2, xr: 5 }, { art: '70901', nm: 'Ajutine liikluskorraldus', u: 'kogusumma', q: 1, xr: 6 }] } }], '', { prices: pr, set: seed.settings, today: '2026-12-07' });
  const row = o.kl_rows.find(r => r.art === '70102'); assert.strictEqual(row.p, 95); assert.strictEqual(row.pid, 'pmk');
});

// ---------- nimekiri ----------
t('nimekiri: tähtaja järgi lähim enne, möödunud ja tähtajata lõpus; muud veerud', () => {
  const td = '2026-12-07';
  const L = [{ id: 'a', dl: '2026-12-20', nr: 'RPE-2026-002', staatus: 'mustand', summa: 5 }, { id: 'b', dl: '2026-12-08', nr: 'RPE-2026-010', staatus: 'saadetud', summa: 50 }, { id: 'c', dl: '', nr: 'RPE-2026-001', staatus: 'mustand', summa: 1 },
    { id: 'd', dl: '2026-12-01', nr: 'RPE-2026-003', staatus: 'mustand', summa: 9 }, { id: 'e', dl: '2026-11-01', nr: 'RPE-2026-004', staatus: 'voidetud', summa: 7 }, { id: 'f', dl: '2026-12-07', staatus: 'mustand', nr: 'RPE-2026-005' }];
  assert.deepStrictEqual(RL.sortOffers(L, 'dl', 'asc', td).map(o => o.id), ['f', 'b', 'a', 'd', 'e', 'c']);
  assert.deepStrictEqual(RL.sortOffers(L, 'dl', 'desc', td).map(o => o.id), ['a', 'b', 'f', 'd', 'e', 'c']);
  assert.deepStrictEqual(RL.sortOffers(L, 'summa', 'desc', td).map(o => o.id).slice(0, 2), ['b', 'd']);
  assert.deepStrictEqual(RL.sortOffers(L, 'nr', 'asc', td).map(o => o.id), ['c', 'a', 'd', 'e', 'f', 'b'], 'numbrid loomulikus järjekorras');
  assert.deepStrictEqual(L.filter(o => RL.isSoon(o, td)).map(o => o.id), ['b', 'f'], '7 päeva jooksul (ka täna)');
  assert.ok(!RL.isSoon({ staatus: 'mustand', dl: '2026-12-15' }, td) && RL.isSoon({ staatus: 'mustand', dl: '2026-12-14' }, td));
  assert.deepStrictEqual(L.filter(o => RL.isLate(o, td)).map(o => o.id), ['d'], 'ainult mustand');
});

// ---------- kliendid ----------
const OFFERS = [
  { id: 'o1', kl: 'INF Infra OÜ', ki: 'Lauri Lodjak', email: 'Lauri.Lodjak@inf.ee', tel: '+372 521 3806', staatus: 'voidetud', summa: 1000, created: '2026-01-10', kuupaev: '2026-01-10', la: 'Sulgemine ja ümbersõit', ku: 5, rent: [{ m: 4 }], kl_rows: [{ auto: true, on: true, pp: 8000, q: 1 }] },
  { id: 'o2', kl: 'INF INFRA OÜ', ki: 'Mari Maasikas', email: 'mari@inf.ee', staatus: 'kaotatud', summa: 500, created: '2026-02-03', kuupaev: '2026-02-03', la: 'Ajutised foorid', ku: 2, rent: [], kl_rows: [] , allikas: { kiri: 'INF Infra OÜ\nReg. kood 12345678' } },
  { id: 'o3', kl: 'Nordecon AS', ki: 'Jaan Tamm', staatus: 'saadetud', summa: 300, created: '2026-02-20', kuupaev: '2026-02-20', la: 'Ajutised foorid', ku: 3, rent: [{ m: 3 }], kl_rows: [{ auto: true, on: true, pp: 1500, q: 3 }] },
  { id: 'o4', kl: 'Nordecon', staatus: 'voidetud', summa: 200, created: '2026-03-01', kuupaev: '2026-03-01', la: 'Töömaa tähistus', ku: 1, rent: [] },
  { id: 'o5', kl: '', staatus: 'mustand', summa: 0, created: '2026-03-05' }
];
t('kliendid: võtmed ja registrikood', () => {
  assert.strictEqual(keyOf('INF Infra OÜ'), keyOf(' INF  INFRA OÜ ')); assert.strictEqual(coreOf('AS Nordecon'), coreOf('Nordecon AS'));
  assert.strictEqual(regFromText('Reg. kood 12345678\nregistrikood: 12345678'), '12345678');
  assert.strictEqual(regFromText('Reg. kood 12345678, Registrikood 87654321'), '', 'mitmetähenduslik');
  assert.strictEqual(regFromText('Registrikood 12345678', ['12345678']), '', 'oma firma');
});
t('kliendid: pakkumistest, kirjapildid kokku, statistika, muutmine, ühendamine', () => {
  const C = makeClients(tmp());
  let list = C.sync(OFFERS);
  assert.deepStrictEqual(list.map(c => c.nimi), ['INF Infra OÜ', 'Nordecon AS', 'Nordecon']);
  const inf = list[0]; assert.deepStrictEqual(inf.aliased, ['INF INFRA OÜ']); assert.strictEqual(inf.ki, 'Lauri Lodjak'); assert.strictEqual(inf.tel, '+372 521 3806'); assert.strictEqual(inf.regkood, '12345678');
  assert.strictEqual(inf.kontaktid.length, 2);
  const st = C.withStats(list, OFFERS).find(c => c.id === inf.id);
  assert.deepStrictEqual([st.pakkumisi, st.voidetud, st.kaotatud, st.voiduprotsent, st.viimane.id], [2, 1, 1, 50, 'o2']);
  assert.deepStrictEqual(C.duplicates(list).length, 1, 'Nordecon AS ~ Nordecon');
  // käsitsi muudetud e-post jääb, uus sync seda üle ei kirjuta
  C.update(inf.id, { email: 'pakkumised@inf.ee' }); C.sync(OFFERS);
  assert.strictEqual(C.find('inf infra oü').email, 'pakkumised@inf.ee');
  assert.throws(() => C.update(inf.id, { regkood: '123' }), /8 numbrit/);
  assert.throws(() => C.update(inf.id, { nimi: 'nordecon as' }), /juba kliendil/);
  // ühendamine: Nordecon → Nordecon AS, vanad pakkumised loetakse kokku
  const [a, b] = [C.find('Nordecon AS'), C.find('Nordecon')];
  C.merge(b.id, a.id); list = C.sync(OFFERS);
  assert.strictEqual(list.length, 2, 'ühendatud klienti uuesti ei looda');
  const n = C.withStats(list, OFFERS).find(c => c.id === a.id); assert.deepStrictEqual([n.pakkumisi, n.voidetud, n.aliased[0]], [2, 1, 'Nordecon']);
  assert.strictEqual(C.find('NORDECON').id, a.id);
  // ümbernimetamine: vana nimi jääb aliaseks
  C.update(a.id, { nimi: 'Nordecon Ehitus AS' }); assert.ok(C.find('Nordecon AS') && C.find('Nordecon AS').id === a.id);
});

// ---------- statistika ----------
t('statistika: kuud, võiduprotsent, 70901 rendikuu kohta, vahemik', () => {
  const S = computeStats(OFFERS, {});
  assert.deepStrictEqual(S.kuud.map(m => m.kuu), ['2026-01', '2026-02', '2026-03']);
  assert.deepStrictEqual(S.kuud.map(m => [m.voidetud, m.kaotatud, m.saadetud, m.mustand]), [[1, 0, 0, 0], [0, 1, 1, 0], [1, 0, 0, 1]]);
  assert.strictEqual(S.kokku.voiduprotsent, 67); assert.strictEqual(S.kokku.summa_voidetud, 1200); assert.strictEqual(S.kokku.summa_kaotatud, 500);
  // 70901: o1 8000/4, o2 500/2, o3 4500/3, o4 200/1 → (8000+500+4500+200)/(4+2+3+1)
  assert.strictEqual(S.kokku.rent_kuus, 1320); assert.strictEqual(S.kuud[0].rent_kuus, 2000);
  assert.deepStrictEqual(S.lahendused.map(x => [x.nimi, x.pakkumisi, x.voiduprotsent]), [['Ajutised foorid', 2, 0], ['Määramata', 1, null], ['Sulgemine ja ümbersõit', 1, 100], ['Töömaa tähistus', 1, 100]]);
  const S2 = computeStats(OFFERS, { from: '2026-02', to: '2026-04', clientName: k => k.startsWith('inf') ? 'INF Infra OÜ' : k.startsWith('nordecon') ? 'Nordecon AS' : k });
  assert.deepStrictEqual(S2.kuud.map(m => m.kuu), ['2026-02', '2026-03', '2026-04'], 'tühjad kuud ka');
  assert.deepStrictEqual(S2.kliendid.map(c => [c.nimi, c.pakkumisi, c.voiduprotsent]), [['Nordecon AS', 2, 100], ['INF Infra OÜ', 1, 0]]);
});

// ---------- versioonid ----------
t('versioonid: saatmisel muutumatu koopia, hinnad pakkumises, vana pakkumine töötab', () => {
  const V = makeVersions(tmp());
  const pr = seed.prices.map(p => Object.assign({}, p, { p: { too: 40, km: 1, mark: 10, lkp: 300 }[p.id] || 0 }));
  const o = Object.assign(RC.blankOffer(seed.settings), { id: 'abc123def456', nr: 'RPE-2026-001', km: 50, rent: [{ pid: 'mark', q: 10, m: 2 }], staatus: 'saadetud' });
  const old = Object.assign({}, o, { staatus: 'mustand' });
  const ctx = { versions: V, prices: pr, set: seed.settings, kasutaja: 'Test' };
  const made = onSave(o, old, ctx);
  assert.ok(made && o.snap && o.snap.ts === made.ts && o.snap.hinnad.find(p => p.id === 'mark').p === 10);
  const tot = RC.calc(o, pr).tot; assert.strictEqual(made.summad.kokku, tot); assert.ok(/Tere/.test(made.kiri) && made.kiri_html.includes('<table'));
  const f = path.join(V.root, o.id, made.ts + '.json'); assert.throws(() => fs.writeFileSync(f, 'x', { flag: 'wx' }), 'faili ei kirjutata üle');
  // hinnakiri muutub; saadetud pakkumine arvutatakse saatmise hindadega
  const pr2 = pr.map(p => Object.assign({}, p, { p: p.p * 2 }));
  assert.strictEqual(RC.calc(o, o.snap.hinnad).tot, tot); assert.notStrictEqual(RC.calc(o, pr2).tot, tot);
  // tavaline salvestus: brauser ei saa hinnakirja koopiat muuta, uut versiooni ei tehta
  const o2 = Object.assign({}, o, { staatus: 'voidetud', snap: { ts: 'x', hinnad: [] }, snapLive: true });
  assert.strictEqual(onSave(o2, o, Object.assign({}, ctx, { prices: pr2 })), null); assert.strictEqual(o2.snap.ts, made.ts); assert.strictEqual(o2.snapLive, true);
  // vana pakkumine ilma koopiata: snap puudub
  const o3 = { id: 'zzz111zzz111', staatus: 'voidetud' }; onSave(o3, { staatus: 'voidetud' }, ctx); assert.ok(!('snap' in o3) && !('snapLive' in o3));
  // uuesti saatmine (mustand → saadetud): uus versioon
  const o4 = Object.assign({}, o, { staatus: 'saadetud' }); onSave(o4, Object.assign({}, o, { staatus: 'mustand' }), Object.assign({}, ctx, { prices: pr2 }));
  const L = V.list(o.id); assert.strictEqual(L.length, 2); assert.ok(L[0].kokku > L[1].kokku, 'uuem enne'); assert.ok(V.get(o.id, L[1].ts).hinnakiri);
  assert.strictEqual(V.get(o.id, '../../etc/passwd'), null);
});

(async () => {
  for (const [name, fn] of tests) { if (process.env.V) console.log(name); try { await fn(); } catch (e) { console.error('VIGA:', name); throw e; } }
  console.log(`w1: ${tests.length} testi OK (kaugus, hinnakiri, püsimärk, nimekiri, kliendid, statistika, versioonid)`);
})().catch(e => { console.error(e); process.exit(1); });
