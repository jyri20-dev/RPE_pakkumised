'use strict';
// Tööportaal / tööjaotus kaardil: piirkond, autod, tööliigid, lõigud, õigused (planeerija / vaataja / juht), Overpass-vahemälu
// (võlts-Overpass ja -Nominatim), tehtud märkimine, ajalugu, PDF. Käivita: node test/too.js
const assert = require('assert');
const http = require('http');
const { startApp, t, done } = require('./_w4abi');

(async () => {
  let hits = 0, providerState = 'normal', busyLeft = 0, etakState = 'ok', margiHits = 0, margiDown = false;
  const overpassQueries = [];
  const way = (id, name, h, pts) => ({ type: 'way', id, tags: Object.assign({ highway: h }, name ? { name } : {}), geometry: pts.map(([lat, lon]) => ({ lat, lon })) });
  const fake = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
      if (req.url.startsWith('/overpass')) overpassQueries.push(new URLSearchParams(b).get('data'));
      if (req.url.startsWith('/overpass') && busyLeft > 0) { busyLeft--; res.statusCode = 429; res.setHeader('Retry-After', '1'); return res.end('Too many requests'); }
      if (req.url.startsWith('/overpass') && providerState === 'tilefail' && decodeURIComponent(b).includes('(59.325,')) { res.statusCode = 503; return res.end('{}'); }
      if (req.url.startsWith('/overpass') && providerState !== 'normal' && providerState !== 'tilefail') {
        res.setHeader('Content-Type', 'application/json');
        if (providerState === 'offline') { res.statusCode = 503; return res.end('{}'); }
        if (providerState === 'incomplete') return res.end(JSON.stringify({ elements: [], remark: 'runtime error: timed out' }));
        return res.end(JSON.stringify({ elements: [] }));
      }
      if (req.url.startsWith('/overpass') && decodeURIComponent(b).includes('amenity')) { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ elements: [
        { type: 'way', id: 11, tags: { amenity: 'parking', access: 'private', capacity: '20' }, geometry: [{ lat: 59.303, lon: 24.411 }, { lat: 59.303, lon: 24.412 }, { lat: 59.304, lon: 24.412 }, { lat: 59.303, lon: 24.411 }] },
        { type: 'way', id: 12, tags: { amenity: 'parking', name: 'Keskparkla' }, geometry: [{ lat: 59.305, lon: 24.411 }, { lat: 59.305, lon: 24.412 }, { lat: 59.306, lon: 24.412 }, { lat: 59.305, lon: 24.411 }] },
        { type: 'way', id: 13, tags: { place: 'square', name: 'Keskväljak' }, geometry: [{ lat: 59.307, lon: 24.411 }, { lat: 59.307, lon: 24.412 }, { lat: 59.308, lon: 24.412 }, { lat: 59.307, lon: 24.411 }] },
        { type: 'node', id: 14, lat: 59.304, lon: 24.413, tags: { highway: 'bus_stop', name: 'Jaam' } }, { type: 'node', id: 15, lat: 59.304, lon: 24.414, tags: { highway: 'crossing' } }, { type: 'node', id: 16, lat: 59.3, lon: 24.4, tags: { shop: 'x' } }] })); }
      if (req.url.startsWith('/overpass')) { hits++; res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ elements: [
        way(1, 'Haapsalu mnt', 'primary', [[59.3040, 24.4100], [59.3045, 24.4150]]), way(2, 'Haapsalu mnt', 'primary', [[59.3045, 24.4150], [59.3050, 24.4200]]),
        way(3, 'Piiri', 'residential', [[59.3030, 24.4120], [59.3035, 24.4130]]), way(4, '', 'footway', [[59.3041, 24.4101], [59.3046, 24.4151]]) ] })); }
      if (req.url.startsWith('/margipilt/')) { margiHits++; if (margiDown) { res.statusCode = 503; return res.end('down'); } res.setHeader('Content-Type', 'image/svg+xml'); return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="red"/></svg>'); }
      if (req.url.startsWith('/etak')) {
        res.setHeader('Content-Type', 'application/json');
        if (etakState === 'down') { res.statusCode = 503; return res.end('<html>maintenance</html>'); }
        return res.end(JSON.stringify({ type: 'FeatureCollection', features: [
          { type: 'Feature', id: 'e_501_tee_j.900', geometry: { type: 'LineString', coordinates: [[24.4100, 59.3040], [24.4150, 59.3045]] }, properties: { fid: 900, tyyp: 50, tyyp_tekst: 'Tänav', tahtsus: 30, nimetus: 'Võlts tänav', ads_nimetus: 'Võlts tänav' } },
          { type: 'Feature', id: 'e_501_tee_j.901', geometry: { type: 'LineString', coordinates: [[24.4150, 59.3045], [24.4200, 59.3050]] }, properties: { fid: 901, tyyp: 20, tyyp_tekst: 'Tugimaantee', tahtsus: 10, nimetus: 'Võlts maantee', ads_nimetus: 'Võlts maantee' } },
          { type: 'Feature', id: 'e_501_tee_j.902', geometry: { type: 'MultiLineString', coordinates: [[[24.4120, 59.3030], [24.4130, 59.3035]], [[24.4130, 59.3035], [24.4140, 59.3036]]] }, properties: { fid: 902, tyyp: 80, tyyp_tekst: 'Kergliiklustee', tahtsus: 30, nimetus: '' } }] }));
      }
      if (req.url.startsWith('/nominatim')) {
        if (new URL(req.url, 'http://localhost').searchParams.get('q') === 'Viimsi vald') { res.statusCode = 503; return res.end('{}'); }
        res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify([{ display_name: 'Keila, Harju maakond, Eesti', boundingbox: ['59.29', '59.32', '24.38', '24.46'] }]));
      }
      if (req.url.startsWith('/inads')) {
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ addresses: [{ omavalitsus: 'Viimsi vald', ipikkaadress: 'Viimsi vald, Harju maakond', g_boundingbox: '59.46265,24.45586 59.46265,25.14637 59.77695,25.14637 59.77695,24.45586' }] }));
      }
      res.statusCode = 404; res.end();
    });
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r)); const fp = fake.address().port;
  const app = await startApp({ env: { RPE_OVERPASS_URL: `http://127.0.0.1:${fp}/overpass`, RPE_NOMINATIM_URL: `http://127.0.0.1:${fp}/nominatim`, RPE_INADS_URL: `http://127.0.0.1:${fp}/inads`, RPE_OV_RETRY_MS: '20', RPE_ETAK: '0', RPE_MARGID_URL: `http://127.0.0.1:${fp}/margipilt/%s` } });
  const as = (ck) => (p, m = 'GET', b) => app.call('too/' + p, m, b, ck);
  const P = as(app.cookie);
  const mkUser = async (nimi, email, oigused) => { const u = await app.call('kasutajad', 'POST', { nimi, email, password: 'parool12345', roll: 'kasutaja', oigused }); assert.strictEqual(u.status, 201, JSON.stringify(u.data)); return { id: u.data.kasutaja.id, call: as(await app.login(email, 'parool12345')) }; };
  let area, car1, car2, tl, L1, L2;

  await t('lõigu lisamine (tänava värvimine) töötab ka siis, kui tööliike pole: tehakse üldine tööliik', async () => {
    const pa = (await P('piirkond', 'POST', { nimi: 'Värvimise ala', bbox: [59.29, 24.38, 59.32, 24.46] })).data.piirkond;
    assert.strictEqual((await P('andmed')).data.toolaadid.length, 0);
    const r1 = await P('loik', 'POST', { piirkondId: pa.id, nimi: 'Esimene tänav', geom: [[[59.30, 24.41], [59.301, 24.412]]] });
    assert.strictEqual(r1.status, 200, JSON.stringify(r1.data));
    const tl1 = (await P('andmed')).data.toolaadid; assert.strictEqual(tl1.length, 1); assert.strictEqual(r1.data.loik.toolaadId, tl1[0].id);
    const r2 = await P('loik', 'POST', { piirkondId: pa.id, nimi: 'Teine tänav', geom: [[[59.31, 24.41], [59.311, 24.412]]] });
    assert.strictEqual(r2.status, 200); assert.strictEqual((await P('andmed')).data.toolaadid.length, 1, 'uut tööliiki ei tehta kordkorda');
    const bad = await P('loik', 'POST', { piirkondId: pa.id, toolaadId: 'aaaaaaaaaa', nimi: 'X', geom: [[[59.31, 24.41], [59.311, 24.412]]] });
    assert.strictEqual(bad.status, 400);
    await P('loik/' + r1.data.loik.id, 'DELETE'); await P('loik/' + r2.data.loik.id, 'DELETE'); await P('toolaad/' + tl1[0].id, 'DELETE'); await P('piirkond/' + pa.id, 'DELETE');
  });

  await t('piirkonna otsing (võlts-Nominatim), piirkonna salvestus ja valideerimine', async () => {
    const s = await P('otsi?q=Keila'); assert.strictEqual(s.data.tulemused[0].bbox[0], 59.29);
    assert.strictEqual((await P('piirkond', 'POST', { nimi: 'Keila', bbox: [60, 24, 59, 25] })).status, 400, 'lõuna > põhi');
    const r = await P('piirkond', 'POST', { nimi: 'Keila', bbox: [59.29, 24.38, 59.32, 24.46], zoom: 14 }); assert.strictEqual(r.status, 200); area = r.data.piirkond;
    const d = (await P('andmed')).data; assert.deepStrictEqual(d.toolaadid, [], 'koodis pole eelseadistatud tööliike'); assert.deepStrictEqual(d.tehnika, []); tl = (await P('toolaad', 'POST', { nimi: 'Kõnni- ja kergliiklusteede talihooldus', hooaeg: 'talv' })).data.toolaad.id;
  });
  await t('piirkonna ümbernimetamine ja kaadri uuendamine (ilma ala uuesti saatmata)', async () => {
    const r = (await P('piirkond', 'POST', { id: area.id, nimi: 'Keila linn' })).data.piirkond; assert.strictEqual(r.nimi, 'Keila linn'); assert.deepStrictEqual(r.bbox, area.bbox);
    const u = (await P('piirkond', 'POST', { id: area.id, nimi: 'Keila', bbox: [59.29, 24.38, 59.32, 24.46] })).data.piirkond; assert.strictEqual(u.nimi, 'Keila');
    area = u;
  });
  await t('Viimsi vald avaneb suure alana ning teed ja kihid laaditakse nähtava kaadri ruutudest', async () => {
    const found = await P('otsi?q=Viimsi%20vald');
    assert.strictEqual(found.status, 200);
    const hit = found.data.tulemused[0];
    assert.strictEqual(hit.nimi, 'Viimsi vald');
    assert.strictEqual(hit.liik, 'Vald');
    assert.deepStrictEqual(hit.bbox, [59.46265, 24.45586, 59.77695, 25.14637]);
    const saved = (await P('piirkond', 'POST', hit)).data.piirkond;
    const load = (kind, view) => P(kind + '?piirkond=' + saved.id + '&vaade=' + view.join(','));
    const before = overpassQueries.length;
    assert.strictEqual((await load('teed', hit.bbox)).data.vaade, 'zoom');
    assert.strictEqual((await load('kihid', [59.3, 24.8, 59.31, 24.84])).data.vaade, 'outside');
    assert.strictEqual(overpassQueries.length, before, 'väljas või liiga kaugel oleva alaga võrku ei minda');
    const mainland = [59.495, 24.825, 59.512, 24.868];
    const road = await load('teed', mainland);
    assert.strictEqual(road.status, 200);
    assert.ok(road.data.teed.length > 0);
    const layers = await load('kihid', mainland);
    assert.strictEqual(layers.status, 200);
    assert.ok(layers.data.items.length > 0);
    const used = overpassQueries.slice(before);
    assert.ok(used.length <= 8 && used.every(q => q.includes('59.49265') && q.includes('24.81586')));
    const cached = await load('teed', [59.496, 24.826, 59.511, 24.866]);
    assert.strictEqual(cached.status, 200);
    assert.strictEqual(overpassQueries.length, before + used.length, 'sama ruudustik tuleb vahemälust');
    const nearby = await load('teed', [59.497, 24.849, 59.515, 24.889]);
    assert.strictEqual(nearby.status, 200);
    assert.strictEqual(overpassQueries.length, before + used.length + 1, 'nihkest laetakse ainult uus ruut');
    assert.deepStrictEqual((await P('andmed')).data.piirkonnad.find(p => p.id === saved.id).bbox, hit.bbox);
    await P('piirkond/' + saved.id, 'DELETE');
  });
  await t('autod: mark, number, värv, juhi konto; vigane värv asendub paletiga', async () => {
    car1 = (await P('auto', 'POST', { nimi: 'Džiip', mark: 'Suzuki', number: '123 abc', liik: 'maastur', varv: '#16A34A' })).data.auto;
    car2 = (await P('auto', 'POST', { nimi: 'Hako', liik: 'väikelaadur', varv: 'roheline' })).data.auto;
    assert.strictEqual(car1.number, '123 ABC'); assert.strictEqual(car1.varv, '#16a34a'); assert.match(car2.varv, /^#[0-9a-f]{6}$/);
    assert.strictEqual((await P('auto', 'POST', { nimi: '' })).status, 400);
  });
  await t('töötaja seosed: auto ja kategooria koos, ülejäänud juhid säilivad', async () => {
    const driver = await mkUser('Haldustesti juht', 'haldus-juht@example.test', ['toojuht']);
    const other = await mkUser('Haldustesti teine juht', 'haldus-teine@example.test', ['toojuht']);
    const tech = (await P('tehnika', 'POST', { nimi: 'Haldustesti kategooria' })).data.tehnika;
    const car = (await P('auto', 'POST', { nimi: 'Haldustesti auto', tehnikaId: tech.id, kasutajad: [other.id] })).data.auto;
    const kitArea=(await P('piirkond','POST',{nimi:'Komplekti test',bbox:[59.3,24.4,59.32,24.42]})).data.piirkond;
    const kit = (koosta,extra={})=>P('tooplaan/'+tl,'POST',{piirkondId:kitArea.id,type:tech.id,koosta,...extra});
    assert.equal((await kit('car',{car:car.id})).status,400);
    await kit('type');
    for (const layer of ['tee','konnitee','parkla','tee']) assert.equal((await kit('layer',{layer})).status,200);
    assert.equal((await kit('layer',{layer:'vigane'})).status,400);
    await kit('car',{car:car.id});
    await kit('person',{car:car.id,person:driver.id});
    const group=(await P('andmed')).data.toolaadid.find(t=>t.id===tl).plaanid[kitArea.id].komplektid[tech.id];
    assert.deepEqual(group.kihid,['tee','konnitee','parkla']);
    assert.deepEqual(group.autod[car.id],[driver.id]);
    const args={piirkondId:kitArea.id,toolaadId:tl,autoId:car.id,tehnikaId:tech.id,read:[{g:[[59.31,24.41],[59.311,24.411]],kiht:'konnitee'}]};
    assert.equal((await P('margi','POST',args)).data.added,1);
    await kit('person',{car:car.id,person:driver.id,remove:true});
    const hasWork=async who=>(await who.call('andmed')).data.loigud.some(l=>l.autoId===car.id && l.kiht==='konnitee');
    assert.equal(await hasWork(driver),true);
    assert.equal(await hasWork(other),false);
    assert.equal((await P('margi','POST',args)).data.removed,1);
    await kit('type',{remove:true});
    await P('piirkond/'+kitArea.id,'DELETE');
    const path = 'tootaja-seosed/' + driver.id;
    const fields = seotud => ({ autod: [{ id: car.id, seotud }], kategooriad: [{ id: tech.id, seotud }] });
    const read = async () => {
      const d = (await P('andmed')).data;
      return { car: d.autod.find(a => a.id === car.id), tech: d.tehnika.find(t => t.id === tech.id) };
    };
    assert.strictEqual((await driver.call(path, 'POST', fields(true))).status, 403);
    assert.strictEqual((await P(path, 'POST', fields(true))).status, 200);
    assert.strictEqual((await P(path, 'POST', fields(true))).status, 200);
    const invalid = fields(false); invalid.kategooriad[0].id = 'ffffffffff';
    assert.strictEqual((await P(path, 'POST', invalid)).status, 400);
    const saved = await read();
    assert.deepStrictEqual(saved.car.kasutajad, [other.id, driver.id]);
    assert.deepStrictEqual(saved.tech.tootajad, [driver.id]);
    assert.strictEqual((await P(path, 'POST', fields(false))).status, 200);
    const removed = await read();
    assert.deepStrictEqual(removed.car.kasutajad, [other.id]);
    assert.deepStrictEqual(removed.tech.tootajad, []);
    assert.strictEqual((await P('auto/' + car.id, 'DELETE')).status, 200);
    assert.strictEqual((await P('tehnika/' + tech.id, 'DELETE')).status, 200);
  });
  await t('telefoni GPS: määratud juht, sisselogitud vaatajad ja jagamise lõpetamine', async () => {
    const driver = await mkUser('GPS juht', 'gps-juht@example.test', ['toojuht']);
    const other = await mkUser('Teine juht', 'gps-teine@example.test', ['toojuht']);
    const viewer = await mkUser('GPS vaataja', 'gps-vaataja@example.test', ['tookaart']);
    const base = { nimi: 'GPS katseauto', kasutajad: [driver.id, other.id] };
    const invalid = await P('auto', 'POST', { ...base, gpsJuhtId: viewer.id });
    assert.strictEqual(invalid.status, 400);
    const record = (await P('auto', 'POST', { ...base, gpsJuhtId: driver.id })).data.auto;
    const fix = { autoId: record.id, lat: 59.31, lon: 24.41, accuracy: 18 };
    assert.strictEqual(record.gpsJuhtId, driver.id);
    assert.strictEqual(record.gpsSeos, undefined);
    assert.deepStrictEqual((await driver.call('andmed')).data.gpsAutod.map(a => a.id), [record.id]);
    assert.deepStrictEqual((await other.call('andmed')).data.gpsAutod, []);
    assert.deepStrictEqual((await viewer.call('gps/asukohad')).data.autod, []);
    assert.strictEqual((await other.call('telefoni-gps/alusta', 'POST', fix)).status, 403);
    assert.strictEqual((await driver.call('telefoni-gps/alusta', 'POST', { ...fix, lat: 100 })).status, 400);
    const start = await driver.call('telefoni-gps/alusta', 'POST', fix);
    assert.strictEqual(start.status, 200);
    const jagamine = start.data.jagamine;
    const row = (await viewer.call('gps/asukohad')).data.autod[0];
    assert.strictEqual(row.autoId, record.id);
    assert.strictEqual(row.juht, 'GPS juht');
    assert.strictEqual(row.asukoht.accuracy, 18);
    assert.deepStrictEqual((await other.call('gps/asukohad')).data.autod, []);
    assert.strictEqual((await app.call('too/gps/asukohad', 'GET', undefined, '')).status, 401);
    const publicMap = await app.call('kaart/avalik', 'GET', undefined, '');
    assert.ok(!JSON.stringify(publicMap.data).includes('GPS katseauto'));

    await other.call('telefoni-gps/lopeta', 'POST', { jagamine });
    assert.strictEqual((await P('gps/asukohad')).data.autod.length, 1);
    const next = { lat: 59.312, lon: 24.415, accuracy: 12, jagamine };
    assert.strictEqual((await driver.call('telefoni-gps/asukoht', 'POST', next)).status, 200);
    assert.strictEqual((await P('gps/asukohad')).data.autod[0].asukoht.lat, next.lat);
    await driver.call('telefoni-gps/lopeta', 'POST', { jagamine });
    assert.deepStrictEqual((await P('gps/asukohad')).data.autod, []);
    assert.strictEqual((await driver.call('telefoni-gps/asukoht', 'POST', next)).status, 409);

    const newShare = (await driver.call('telefoni-gps/alusta', 'POST', fix)).data.jagamine;
    await P('auto', 'POST', { ...base, id: record.id, gpsJuhtId: other.id });
    assert.deepStrictEqual((await P('gps/asukohad')).data.autod, []);
    assert.strictEqual((await driver.call('telefoni-gps/asukoht', 'POST', { ...next, jagamine: newShare })).status, 409);
    const newDriver = async () => other.call('telefoni-gps/alusta', 'POST', fix);
    assert.strictEqual((await newDriver()).status, 200);
    const otherCookie = await app.login('gps-teine@example.test', 'parool12345');
    const otherDevice = as(otherCookie);
    const another = await otherDevice('telefoni-gps/alusta', 'POST', fix);
    assert.strictEqual(another.status, 200);
    await app.call('logout', 'POST', undefined, otherCookie);
    assert.deepStrictEqual((await P('gps/asukohad')).data.autod, []);
    await P('auto/' + record.id, 'DELETE');
  });
  await t('tänavaandmed Overpassist: vahemälu, uuendus, liiga suur piirkond', async () => {
    const a = await P('teed?piirkond=' + area.id); assert.strictEqual(a.status, 200); assert.strictEqual(a.data.teed.length, 4); assert.ok(hits >= 1); const h1 = hits;
    await P('teed?piirkond=' + area.id); assert.strictEqual(hits, h1, 'vahemälust');
    await P('teed?piirkond=' + area.id + '&varskenda=1'); assert.ok(hits > h1, 'uuendus päris uuesti');
    const big = (await P('piirkond', 'POST', { nimi: 'Eesti', bbox: [57.5, 21.5, 59.8, 28] })).data.piirkond;
    assert.strictEqual((await P('teed?piirkond=' + big.id)).status, 400);
    assert.strictEqual((await P('piirkond/' + big.id, 'DELETE')).status, 200);
  });
  await t('kaardiandmete tõrge säilitab varem laaditud sama ala, tühi tulemus on eraldi seisund', async () => {
    const road = 'teed?piirkond=' + area.id, layer = 'kihid?piirkond=' + area.id;
    const a = await P(road); const k = await P(layer);
    providerState = 'offline';
    try {
      const t = await P(road + '&varskenda=1'), f = await P(layer + '&varskenda=1');
      assert.strictEqual(t.status, 200);
      assert.strictEqual(f.status, 200);
      assert.deepStrictEqual(t.data.teed, a.data.teed);
      assert.deepStrictEqual(f.data.items, k.data.items);
      assert.match(t.data.hoiatus, /varem salvestatud/);
      assert.match(f.data.hoiatus, /varem salvestatud/);
      const empty = (await P('piirkond', 'POST', { nimi: 'Tühi katseala', bbox: [59.24, 24.41, 59.25, 24.42] })).data.piirkond;
      const ep = 'teed?piirkond=' + empty.id;
      const failed = await P(ep);
      assert.strictEqual(failed.status, 502);
      providerState = 'incomplete';
      assert.strictEqual((await P(ep)).status, 502, 'Overpassi veateatega vastus ei ole tühi ala');
      providerState = 'empty';
      const noWays = await P(ep);
      assert.strictEqual(noWays.status, 200);
      assert.deepStrictEqual(noWays.data.teed, []);
      assert.strictEqual(noWays.data.hoiatus, undefined);
      assert.strictEqual((await P('piirkond/' + empty.id, 'DELETE')).status, 200);
    } finally { providerState = 'normal'; }
  });
  await t('Overpass: 429 korratakse varsti, osaline tulemus ei kirjuta salvestatut üle ja puuduvad ruudud laaditakse juurde', async () => {
    const wide = (await P('piirkond', 'POST', { nimi: 'Kahe ruuduga ala', bbox: [59.30, 24.40, 59.35, 24.41] })).data.piirkond;
    const ep = 'teed?piirkond=' + wide.id;
    try {
      busyLeft = 1; const ok = await P(ep + '&varskenda=1');
      assert.strictEqual(ok.status, 200, '429 järel korratakse päringut'); assert.strictEqual(ok.data.hoiatus, undefined); assert.ok(ok.data.teed.length > 0);
      providerState = 'tilefail';
      const part = await P(ep + '&varskenda=1');
      assert.strictEqual(part.status, 200); assert.match(part.data.hoiatus, /varem salvestatud/, 'olemas olev salvestus jääb alles');
      assert.deepStrictEqual(part.data.teed, ok.data.teed);
      assert.strictEqual((await P('piirkond/' + wide.id, 'DELETE')).status, 200);
      const wide2 = (await P('piirkond', 'POST', { nimi: 'Kahe ruuduga ala 2', bbox: [59.30, 24.40, 59.35, 24.41] })).data.piirkond;
      const p2 = await P('teed?piirkond=' + wide2.id);
      assert.strictEqual(p2.status, 200); assert.match(p2.data.hoiatus, /Osa andmeid puudub/); assert.ok(p2.data.teed.length > 0, 'osaline tulemus kuvatakse');
      providerState = 'normal';
      const full = await P('teed?piirkond=' + wide2.id);
      assert.strictEqual(full.status, 200); assert.strictEqual(full.data.hoiatus, undefined, 'teine katse täidab puuduva ruudu');
      assert.strictEqual((await P('piirkond/' + wide2.id, 'DELETE')).status, 200);
    } finally { providerState = 'normal'; busyLeft = 0; }
  });
  await t('lõigud: lisamine (tänav + käsitsi joonistatud), pikkus, valideerimine, mitme lõigu määramine', async () => {
    const teed = (await P('teed?piirkond=' + area.id)).data.teed; const g = teed.filter(x => x.n === 'Haapsalu mnt').map(x => x.g);
    L1 = (await P('loik', 'POST', { piirkondId: area.id, toolaadId: tl, autoId: car1.id, nimi: 'Haapsalu mnt', geom: g, laius: '2,5' })).data.loik;
    assert.strictEqual(L1.jrk, 1); assert.strictEqual(L1.laius, 2.5); assert.ok(L1.pikkus > 200 && L1.pikkus < 800, 'pikkus ' + L1.pikkus);
    L2 = (await P('loik', 'POST', { piirkondId: area.id, toolaadId: tl, autoId: car2.id, nimi: 'Piiri (käsitsi)', geom: [[[59.303, 24.412], [59.3035, 24.413]]] })).data.loik; assert.strictEqual(L2.jrk, 2);
    assert.strictEqual((await P('loik', 'POST', { piirkondId: area.id, toolaadId: tl, nimi: 'x', geom: [[[59.3, 24.4]]] })).status, 400, 'ühe punktiga joon');
    assert.strictEqual((await P('loik', 'POST', { piirkondId: area.id, toolaadId: tl, nimi: 'x', geom: [[['a', 1], [2, 3]]] })).status, 400);
    assert.strictEqual((await P('loik', 'POST', { piirkondId: area.id, toolaadId: 'olematu0000', nimi: 'x', geom: [[[59.3, 24.4], [59.31, 24.41]]] })).status, 400);
    assert.strictEqual((await P('maara', 'POST', { ids: [L2.id], autoId: car1.id })).data.muudetud, 1);
    assert.strictEqual((await P('maara', 'POST', { ids: [L2.id], tehtud: true })).data.muudetud, 1); assert.strictEqual((await P('andmed')).data.loigud.find(x => x.id === L2.id).staatus, 'tehtud', 'massiga tehtud');
    await P('maara', 'POST', { ids: [L2.id], tehtud: false }); assert.strictEqual((await P('andmed')).data.loigud.find(x => x.id === L2.id).staatus, 'ootel');
    assert.strictEqual((await P('maara', 'POST', { ids: [L2.id], toolaadId: 'olematu0000' })).status, 400, 'tundmatu tööliik');
    const Lx = (await P('loik', 'POST', { piirkondId: area.id, toolaadId: tl, nimi: 'Ajutine', geom: [[[59.31, 24.41], [59.311, 24.411]]] })).data.loik;
    assert.strictEqual((await P('maara', 'POST', { ids: [Lx.id], kustuta: true })).data.muudetud, 1); assert.ok(!(await P('andmed')).data.loigud.some(x => x.id === Lx.id), 'massiga kustutatud');
    L2 = (await P('loik', 'POST', { id: L2.id, piirkondId: area.id, toolaadId: tl, autoId: car2.id, nimi: 'Piiri (käsitsi)', markus: 'kitsas' })).data.loik; assert.strictEqual(L2.autoId, car2.id); assert.strictEqual(L2.geom.length, 1, 'geomeetria jäi');
    assert.strictEqual((await P('piirkond/' + area.id, 'DELETE')).status, 409, 'piirkonnas on lõike');
  });
  await t('Kaardi topeltvalik eemaldab vaid enda joone, alavalik ei dubleeri', async () => {
    const read = [{g:[[59.31,24.41],[59.312,24.413]]},{g:[[59.312,24.413],[59.314,24.414]]}];
    const args = {piirkondId:area.id,toolaadId:tl,autoId:car1.id};
    const mark = async options => (await P('margi','POST',{...args,...options})).data;
    assert.equal((await mark({read,ala:true})).added,2);
    assert.equal((await mark({read,ala:true})).added,0);
    const first = [{g:[...read[0].g].reverse()}];
    assert.equal((await mark({read:first,autoId:car2.id})).added,1);
    assert.equal((await mark({read:first})).removed,1);
    assert.equal((await mark({read:first,autoId:car2.id})).removed,1);
    assert.equal((await mark({read:read.slice(1)})).removed,1);
  });
  await t('kaardi logi: brauser saadab rea serveri logisse', async () => { assert.strictEqual((await P('logi', 'POST', { ok: false, t: 'proov' })).status, 200); });
  await t('tehnika: vaikimisi tühi, lõigule ja autole seotav, kustutamisel vabaneb', async () => {
    const d = (await P('andmed')).data; assert.deepStrictEqual(d.tehnika, [], 'koodis pole eelseadistatud tehnikat');
    const hako = (await P('tehnika', 'POST', { nimi: 'Hako / Avant', varv: '#dc2626' })).data.tehnika.id;
    const l = (await P('loik', 'POST', { id: L2.id, piirkondId: area.id, toolaadId: tl, autoId: car2.id, tehnikaId: hako, nimi: L2.nimi })).data.loik; assert.strictEqual(l.tehnikaId, hako);
    assert.strictEqual((await P('loik', 'POST', { id: L2.id, piirkondId: area.id, toolaadId: tl, tehnikaId: 'olematu000', nimi: L2.nimi })).data.loik.tehnikaId, '', 'tundmatu tehnika → tühi');
    const nt = (await P('tehnika', 'POST', { nimi: 'Labidas', varv: '#123456' })).data.tehnika; assert.strictEqual(nt.varv, '#123456');
    const c = (await P('auto', 'POST', { id: car1.id, nimi: car1.nimi, number: car1.number, tehnikaId: nt.id })).data.auto; assert.strictEqual(c.tehnikaId, nt.id);
    assert.strictEqual((await P('tehnika', 'POST', { nimi: ' labidas ', varv: '#000000' })).status, 409, 'topeltnimi keelatud');
    assert.strictEqual((await P('tehnika', 'POST', { id: nt.id, nimi: 'Labidas', kirjeldus: 'Käsitsi lumelükkamine', varv: '#123456' })).data.tehnika.kirjeldus, 'Käsitsi lumelükkamine'); assert.strictEqual((await P('andmed')).data.tehnika.find(x => x.id === nt.id).kirjeldus, 'Käsitsi lumelükkamine');
    const nt2 = (await P('tehnika', 'POST', { id: nt.id, nimi: 'Labidas', tootajad: ['olematu'], autod: [car1.id] })).data.tehnika; assert.deepStrictEqual(nt2.tootajad, [], 'tundmatu töötaja eemaldatakse');
    assert.strictEqual((await P('andmed')).data.autod.find(x => x.id === car1.id).tehnikaId, nt.id, 'auto seotud tehnikaga');
    await P('tehnika', 'POST', { id: nt.id, nimi: 'Labidas', autod: [] }); assert.strictEqual((await P('andmed')).data.autod.find(x => x.id === car1.id).tehnikaId, '', 'auto lahti seotud');
    assert.strictEqual((await P('tehnika/' + nt.id, 'DELETE')).status, 200); assert.strictEqual((await P('andmed')).data.autod.find(x => x.id === car1.id).tehnikaId, '');
    assert.strictEqual((await P('tehnika', 'POST', { nimi: '' })).status, 400);
    await P('maara', 'POST', { ids: [L2.id], tehnikaId: hako });
  });
  await t('nimekirja import failist (PDF, Excel, CSV): ainult nimed, värvid ja laius; tehnika luuakse; kordusimport ei dubleeri; paigutamine kaardile', async () => {
    const fs = require('fs'), path = require('path'), b64 = f => fs.readFileSync(path.join(__dirname, f)).toString('base64');
    assert.strictEqual((await P('eelseadistus')).status, 404, 'koodis pole eelseadistatud nimekirja');
    const pdf = (await P('impordi-fail', 'POST', { name: 'keila.pdf', data: b64('keila-naidis.pdf') })).data; assert.strictEqual(pdf.read.length, 58);
    assert.deepStrictEqual(pdf.read[0], ['1', 'Keskväljaku piirkond', 'Džiip', 2.5], 'selgitav tekst nime järel ära'); assert.deepStrictEqual(pdf.read[1].slice(0, 2), ['2', 'Linnavalitsuse esine kõnnitee']);
    assert.deepStrictEqual(pdf.read.slice(-3).map(r => r[1]), ['Põhjatähe', 'Linnus', 'Männiku']);
    const rn = await P('impordi', 'POST', { piirkondId: area.id, toolaadNimi: 'Uus tööliik', read: [['9', 'Nimega-import', 'Džiip', 2]] }); assert.strictEqual(rn.data.lisatud, 1);
    const dn = (await P('andmed')).data, tn = dn.toolaadid.find(x => x.nimi === 'Uus tööliik'); assert.ok(tn, 'tööliik loodi nime järgi');
    for (const l of dn.loigud.filter(x => x.toolaadId === tn.id)) await P('loik/' + l.id, 'DELETE'); await P('toolaad/' + tn.id, 'DELETE'); await P('tehnika/' + dn.tehnika.find(x => x.nimi === 'Džiip').id, 'DELETE');
    assert.strictEqual((await P('impordi', 'POST', { piirkondId: area.id, read: [['1', 'x', '', 1]] })).status, 400, 'tööliiki pole');
    const nf = await app.raw('too/impordi-naidis'); assert.strictEqual(nf.status, 200); const nb = Buffer.from(await nf.arrayBuffer());
    const ns = (await P('impordi-fail', 'POST', { name: 'n.xlsx', data: nb.toString('base64') })).data; assert.strictEqual(ns.read.length, 3); assert.strictEqual(ns.varvid['Hako / Avant'], '#dc2626');
    const xl = (await P('impordi-fail', 'POST', { name: 'keila.xlsx', data: b64('keila-naidis.xlsx') })).data; assert.strictEqual(xl.read.length, 58); assert.strictEqual(xl.varvid['Hako / Avant'], '#dc2626');
    const csv = (await P('impordi-fail', 'POST', { name: 'x.csv', data: Buffer.from('Nr;Nimi;Tehnika;Auto;Laius m;Märkus\n1;Test tn;Džiip;;2,5;pikk märkus\n').toString('base64') })).data; assert.deepStrictEqual(csv.read, [['1', 'Test tn', 'Džiip', 2.5]]);
    assert.strictEqual((await P('impordi-fail', 'POST', { name: 'x.csv', data: Buffer.from('mingi tekst\n').toString('base64') })).status, 400);
    const to2 = (await P('toolaad', 'POST', { nimi: 'Import-test', hooaeg: 'talv' })).data.toolaad;
    const r = await P('impordi', 'POST', { piirkondId: area.id, toolaadId: to2.id, read: xl.read, varvid: xl.varvid }); assert.strictEqual(r.data.lisatud, 58); assert.deepStrictEqual(r.data.tehnika.sort(), ['Džiip', 'Segatöö / täpsustada']);
    const rp = await P('impordi', 'POST', { piirkondId: area.id, toolaadId: to2.id, read: xl.read }); assert.strictEqual(rp.data.vahele, 58, 'kordusimport ei dubleeri'); assert.strictEqual(rp.data.lisatud, 0);
    const d = (await P('andmed')).data, th = n => d.tehnika.find(x => x.nimi === n), by = n => d.loigud.find(l => l.toolaadId === to2.id && l.nimi === n);
    assert.strictEqual(th('Džiip').varv, '#16a34a'); assert.strictEqual(th('Segatöö / täpsustada').varv, '#eab308'); assert.strictEqual(th('Hako / Avant').varv, '#dc2626', 'olemasolev tehnika jääb alles');
    assert.strictEqual(by('Haapsalu mnt').tehnikaId, th('Džiip').id); assert.strictEqual(by('Pae tänav').tehnikaId, th('Hako / Avant').id); assert.strictEqual(by('Haapsalu mnt').laius, 2.5); assert.deepStrictEqual(by('Haapsalu mnt').geom, []);
    assert.strictEqual(by('Haapsalu mnt').markus, '', 'tekste ei imporditud'); assert.ok(!d.piirkonnad.find(x => x.id === area.id).kirjeldus, 'kirjeldust ei lisata');
    assert.strictEqual(d.loigud.filter(l => l.toolaadId === to2.id && l.nimi.startsWith('Ülesõidu tänav')).length, 2, 'sama nimega erinevad lõigud säilivad');
    const ex = await app.raw('too/excel?piirkond=' + area.id + '&toolaad=' + to2.id); assert.strictEqual(ex.status, 200); assert.match(ex.headers.get('content-type'), /spreadsheetml/);
    const exBuf = Buffer.from(await ex.arrayBuffer()); if (process.env.KEEP_XLSX) fs.writeFileSync(process.env.KEEP_XLSX, exBuf);
    const back = (await P('impordi-fail', 'POST', { name: 'e.xlsx', data: exBuf.toString('base64') })).data; assert.strictEqual(back.read.length, 58, 'eksporditud Excel imporditakse tagasi'); assert.strictEqual(back.varvid['Džiip'], '#16a34a');
    assert.deepStrictEqual(back.read.find(r => r[1] === 'Pae tänav'), ['1' + '', 'Pae tänav', 'Hako / Avant', 1.72].map((v, i) => i === 0 ? back.read.find(r => r[1] === 'Pae tänav')[0] : v));
    const teed = (await P('teed?piirkond=' + area.id)).data.teed; const g = teed.filter(x => x.n === 'Haapsalu mnt').map(x => x.g);
    const placed = (await P('loik', 'POST', { id: by('Haapsalu mnt').id, piirkondId: area.id, toolaadId: to2.id, nimi: 'Haapsalu mnt', tehnikaId: th('Džiip').id, geom: g })).data.loik; assert.ok(placed.pikkus > 200 && placed.geom.length === 2);
    assert.strictEqual((await P('pdf?piirkond=' + area.id + '&toolaad=' + to2.id)).status, 200);
    for (const l of (await P('andmed')).data.loigud.filter(x => x.toolaadId === to2.id)) await P('loik/' + l.id, 'DELETE');
    assert.strictEqual((await P('toolaad/' + to2.id, 'DELETE')).status, 200);
    for (const n of ['Džiip', 'Segatöö / täpsustada']) await P('tehnika/' + th(n).id, 'DELETE');
  });
  let driver, viewer, nobody;
  await t('õigused: vaataja näeb kõike ega muuda; juht näeb ainult oma auto lõike; õiguseta 403', async () => {
    driver = await mkUser('Juht Jaan', 'jaan@rpe.ee', ['toojuht']); viewer = await mkUser('Vaataja', 'vaataja@rpe.ee', ['tookaart']); nobody = await mkUser('Muu', 'muu@rpe.ee', ['pakkumised']);
    const secondDriver = await mkUser('Juht Mari', 'mari@rpe.ee', ['toojuht']);
    await P('auto', 'POST', { id: car1.id, nimi: car1.nimi, number: car1.number, varv: car1.varv, kasutajad: [driver.id, secondDriver.id] });
    const dv = (await driver.call('andmed')).data; assert.strictEqual(dv.roll.juht, true); assert.deepStrictEqual(dv.loigud.map(l => l.id), [L1.id]); assert.deepStrictEqual(dv.autod.map(a => a.id), [car1.id]); assert.deepStrictEqual(dv.kasutajad, []);
    assert.deepStrictEqual((await secondDriver.call('andmed')).data.loigud.map(l => l.id), [L1.id], 'autoga seotud varasem määrang');
    assert.strictEqual((await P('maara', 'POST', { ids: [L1.id], juhtId: driver.id })).status, 200);
    assert.deepStrictEqual((await secondDriver.call('andmed')).data.loigud, [], 'otse määratud töötaja välistab sama auto teise juhi');
    assert.strictEqual((await secondDriver.call('tooseanss/alusta', 'POST', { loikId: L1.id })).status, 403);
    assert.strictEqual((await viewer.call('impordi-naidis')).status, 403); assert.strictEqual((await viewer.call('impordi-fail', 'POST', { name: 'x.csv', data: 'QQ==' })).status, 403); const vv = (await viewer.call('andmed')).data; assert.strictEqual(vv.loigud.length, 2); assert.strictEqual(vv.roll.muuda, false);
    assert.strictEqual((await viewer.call('loik', 'POST', { piirkondId: area.id, toolaadId: tl, nimi: 'x', geom: [[[59.3, 24.4], [59.31, 24.41]]] })).status, 403);
    assert.strictEqual((await viewer.call('auto', 'POST', { nimi: 'x' })).status, 403);
    assert.strictEqual((await viewer.call('teed?piirkond=' + area.id)).status, 200, 'vaataja saab kaardi andmekihti lugeda');
    assert.strictEqual((await driver.call('kihid?piirkond=' + area.id)).status, 200);
    assert.strictEqual((await nobody.call('kihid?piirkond=' + area.id)).status, 403);
    assert.strictEqual((await viewer.call('diagnostika')).status, 403);
    assert.strictEqual((await driver.call('ajalugu')).status, 403); assert.strictEqual((await driver.call('pdf?piirkond=' + area.id)).status, 403);
    assert.strictEqual((await nobody.call('andmed')).status, 403);
    assert.strictEqual((await viewer.call('ajalugu')).status, 200);
  });
  await t('töölõigu alustamine, jälgimine, lõpetamine ja ajalugu', async () => {
    assert.strictEqual((await driver.call('tehtud/' + L2.id, 'POST', { tehtud: true })).status, 403, 'teise auto lõik');
    assert.strictEqual((await viewer.call('tehtud/' + L1.id, 'POST', { tehtud: true })).status, 403);
    assert.strictEqual((await driver.call('tehtud/' + L1.id, 'POST', { tehtud: true })).status, 403, 'juht lõpetab töö tööseansis');
    const start = await driver.call('tooseanss/alusta', 'POST', { loikId: L1.id });
    assert.strictEqual(start.status, 200, JSON.stringify(start.data));
    const id = start.data.seanss.id;
    assert.strictEqual((await driver.call('tooseanss/asukoht', 'POST', { id, lat: 59.304, lon: 24.41, accuracy: 10 })).status, 200);
    const asukohtadeLoend = (await viewer.call('gps/asukohad')).data.autod;
    assert.ok(asukohtadeLoend.some(row => row.tooseanssId === id && row.autoId === car1.id));
    const result = await driver.call('tooseanss/lopeta', 'POST', { id, tehtud: true });
    assert.strictEqual(result.status, 200);
    assert.strictEqual(result.data.lopp.tulemus, 'tehtud');
    const loik = (await P('andmed')).data.loigud.find(l => l.id === L1.id);
    assert.strictEqual(loik.staatus, 'tehtud');
    assert.strictEqual(loik.tehtud.kes, 'Juht Jaan');
    assert.ok(!(await viewer.call('gps/asukohad')).data.autod.some(row => row.tooseanssId === id));
    assert.strictEqual((await driver.call('tooseanss/alusta', 'POST', { loikId: L1.id })).status, 409);
    await P('tehtud/' + L1.id, 'POST', { tehtud: false });
    const h = (await P('ajalugu')).data.ajalugu; assert.ok(h.some(x => x.tegevus === 'Töö lõpetatud' && x.kes === 'Juht Jaan')); assert.ok(h.some(x => x.tegevus === 'Lõik lisatud'));
  });
  await t('avalik kaart: ilma sisselogimiseta värvid ja tänavad, ilma autode/töötajate/märkusteta', async () => {
    const hidden = await app.call('kaart/avalik', 'GET', undefined, '');
    assert.deepStrictEqual(hidden.data.piirkonnad, []);
    assert.deepStrictEqual(hidden.data.loigud, []);
    assert.strictEqual((await P('piirkond', 'POST', { id: area.id, nimi: area.nimi, avalik: true })).status, 200);
    const r = await fetch(`http://127.0.0.1:${app.port}/api/kaart/avalik`); assert.strictEqual(r.status, 200);
    const j = await r.json(); assert.deepStrictEqual(j.piirkonnad.map(a => a.id), [area.id]); assert.ok(j.tehnika.length);
    assert.ok(j.loigud.length && j.loigud.every(l => l.geom.length));
    const txt = JSON.stringify(j); assert.ok(!/autod|kasutajad|markus|Juht Jaan/.test(txt));
    const page = await fetch(`http://127.0.0.1:${app.port}/kaart`);
    assert.strictEqual(page.status, 200);
    assert.match(await page.text(), /kaart\.js\?v=/);
    const index = await (await fetch(`http://127.0.0.1:${app.port}/`)).text();
    assert.match(index, /too\.js\?v=/);
    assert.match(index, /map\.css\?v=/);
    assert.match(index, /shell\.css\?v=/);
    assert.strictEqual((await fetch(`http://127.0.0.1:${app.port}/api/too/andmed`)).status, 401);
  });
  await t('kaardikihid: parklad (linna/era), plats, bussipeatus, ülekäik', async () => {
    const k = await P('kihid?piirkond=' + area.id); assert.strictEqual(k.status, 200);
    const it = k.data.items, c = x => it.filter(y => y.t === x).length;
    assert.strictEqual(c('pk'), 2); assert.strictEqual(it.filter(y => y.a === 'era').length, 1); assert.strictEqual(it.filter(y => y.a === 'linn').length, 1);
    assert.strictEqual(c('pl'), 1); assert.strictEqual(c('bp'), 1); assert.strictEqual(c('ul'), 1); assert.strictEqual(it.length, 5);
  });
  await t('taustakaardi seaded ja API võti', async () => {
    const mapData = (await P('andmed')).data;
    assert.ok(mapData.taust.kihid[0].url.includes('maaamet'));
    const cadastre = mapData.katted.find(k => k.id === 'kataster').kihid[0];
    assert.strictEqual(cadastre.wms, 'KY_KEHTIV_PIIRID');
    assert.strictEqual(cadastre.minZoom, 16);
    assert.match(cadastre.url, /ows\/alusandmed-mix/);
    assert.strictEqual((await P('kaardiseaded', 'POST', { taust: 'maptiler' })).status, 400, 'võti puudub');
    assert.strictEqual((await P('kaardiseaded', 'POST', { taust: 'oma', url: 'http://x/{z}/{x}/{y}' })).status, 400, 'ainult https');
    assert.strictEqual((await P('kaardiseaded', 'POST', { taust: 'maptiler', votmed: { maptiler: 'SALA123' } })).status, 200);
    const d = (await P('andmed')).data; assert.ok(d.taust.kihid[0].url.includes('key=SALA123')); assert.ok(!JSON.stringify(d.kaart).includes('SALA123'), 'võti maskeeritud'); assert.ok(JSON.stringify(d.votmed).includes('••••123') && !JSON.stringify(d.votmed).includes('SALA123'));
    assert.strictEqual((await P('kaardiseaded', 'POST', { taust: 'maptiler', votmed: { maptiler: '••••123', stadia: 'ABC' } })).status, 200); assert.ok((await P('andmed')).data.taustad.find(x => x.id === 'stadia').valmis); assert.ok((await P('andmed')).data.taust.kihid[0].url.includes('SALA123'), 'maskeeritud väärtus jättis võtme');
    assert.ok((await (await fetch(`http://127.0.0.1:${app.port}/api/kaart/avalik`)).json()).taust.kihid[0].url.includes('maptiler'));
    assert.strictEqual((await P('kaardiseaded', 'POST', { taust: 'maaamet' })).status, 200);
  });
  await t('PDF väljavõte ja kustutamised', async () => {
    const r = await fetch(`http://127.0.0.1:${app.port}/api/too/pdf?piirkond=${area.id}&toolaad=${tl}`, { headers: { cookie: app.cookie } }); const buf = Buffer.from(await r.arrayBuffer());
    assert.strictEqual(r.status, 200); assert.strictEqual(buf.slice(0, 5).toString(), '%PDF-'); assert.ok(buf.length > 600);
    assert.strictEqual((await P('toolaad/' + tl, 'DELETE')).status, 400, 'tööliigil on lõike');
    assert.strictEqual((await P('loik/' + L2.id, 'DELETE')).status, 200); assert.strictEqual((await P('loik/' + L1.id, 'DELETE')).status, 200);
    assert.strictEqual((await P('auto/' + car2.id, 'DELETE')).status, 200); assert.strictEqual((await P('piirkond/' + area.id, 'DELETE')).status, 200);
  });
  await t('piirkonna kustutamine koos lõikudega', async () => {
    const a2 = (await P('piirkond', 'POST', { nimi: 'Kustutatav', bbox: [59.29, 24.39, 59.31, 24.42], zoom: 14 })).data.piirkond;
    const tl2 = (await P('andmed')).data.toolaadid[0].id;
    await P('impordi', 'POST', { piirkondId: a2.id, toolaadId: tl2, read: [['1', 'Test tänav', 'Džiip', '2', '']] });
    assert.strictEqual((await P('piirkond/' + a2.id, 'DELETE')).status, 409);
    assert.strictEqual((await P('piirkond/' + a2.id + '?koos=1', 'DELETE')).status, 200);
    const d = (await P('andmed')).data; assert.ok(!d.piirkonnad.some(x => x.id === a2.id) && !d.loigud.some(l => l.piirkondId === a2.id));
  });
  await t('liiklusmärgid: kataloog, pildi vahemälu, märgi lisamine/muutmine/kustutamine ja õigused', async () => {
    const ma = (await P('piirkond', 'POST', { nimi: 'Märkide ala', bbox: [59.30, 24.40, 59.31, 24.41] })).data.piirkond;
    const kat = (await P('margid')).data; assert.strictEqual(kat.margid.length, 274); assert.ok(kat.margid.some(m => m.nr === '575a' && m.nimi === 'Parkla') && kat.pop.includes('331') && kat.kat.keeld);
    const raw = async (u, ck) => app.raw('too/' + u, 'GET', undefined, ck === undefined ? app.cookie : ck);
    const r1 = await raw('margipilt/331'); assert.strictEqual(r1.status, 200); assert.match(r1.headers.get('content-type'), /image\/svg\+xml/); assert.match(r1.headers.get('content-security-policy'), /sandbox/);
    const h1 = margiHits; const r2 = await raw('margipilt/331.svg'); assert.strictEqual(r2.status, 200); assert.strictEqual(margiHits, h1, 'teine päring tuleb vahemälust');
    assert.strictEqual((await raw('margipilt/999')).status, 404); assert.strictEqual((await raw('margipilt/..%2Fandmed')).status, 404);
    margiDown = true; const r3 = await raw('margipilt/362'); assert.strictEqual(r3.status, 200); assert.match(await r3.text(), /362/, 'tõrke korral asendusmärk'); assert.strictEqual(r3.headers.get('cache-control'), 'no-store'); margiDown = false;
    const mr = await P('mark', 'POST', { piirkondId: ma.id, nr: '351', lat: 59.3, lng: 24.4, vaartus: '30', markus: 'Töö alguses' }); if (mr.status !== 200) throw new Error('mark: ' + JSON.stringify(mr.data)); const m = mr.data.mark; assert.ok(m.id && m.nr === '351' && m.vaartus === '30');
    assert.strictEqual((await P('mark', 'POST', { piirkondId: ma.id, nr: 'xx', lat: 59.3, lng: 24.4 })).status, 400);
    assert.strictEqual((await P('mark', 'POST', { piirkondId: ma.id, nr: '351', lat: 999, lng: 24.4 })).status, 400);
    assert.strictEqual((await P('mark', 'POST', { piirkondId: 'aaaaaaaaaa', nr: '351', lat: 59.3, lng: 24.4 })).status, 400);
    const mv = (await P('mark', 'POST', { id: m.id, nr: '999', lat: 59.31, lng: 24.41, vaartus: '40' })).data.mark; assert.strictEqual(mv.nr, '351', 'märgi liiki ei muudeta'); assert.strictEqual(mv.lat, 59.31); assert.strictEqual(mv.vaartus, '40');
    assert.ok((await P('andmed')).data.margid.some(x => x.id === m.id));
    const V = viewer.call, D2 = driver.call;
    assert.ok((await V('andmed')).data.margid.some(x => x.id === m.id), 'vaataja näeb märke'); assert.strictEqual((await V('mark', 'POST', { piirkondId: ma.id, nr: '351', lat: 59.3, lng: 24.4 })).status, 403); assert.strictEqual((await V('mark/' + m.id, 'DELETE')).status, 403); assert.strictEqual((await D2('mark/' + m.id, 'DELETE')).status, 403);
    assert.strictEqual((await P('piirkond/' + ma.id, 'DELETE')).status, 409, 'märkidega piirkonda ei kustutata kogemata');
    assert.strictEqual((await P('mark/' + m.id, 'DELETE')).status, 200); assert.ok(!(await P('andmed')).data.margid.some(x => x.id === m.id)); assert.strictEqual((await P('mark/' + m.id, 'DELETE')).status, 404); assert.strictEqual((await P('piirkond/' + ma.id, 'DELETE')).status, 200);
  });
  await t('ETAK on teede esmane allikas, kõnniteed tulevad OSM-ist, tõrke korral varuallikas ja hoiatus', async () => {
    const app2 = await startApp({ env: { RPE_OVERPASS_URL: `http://127.0.0.1:${fp}/overpass`, RPE_NOMINATIM_URL: `http://127.0.0.1:${fp}/nominatim`, RPE_ETAK_URL: `http://127.0.0.1:${fp}/etak`, RPE_OV_RETRY_MS: '20' } });
    try {
      const Q = (p, m = 'GET', b) => app2.call('too/' + p, m, b, app2.cookie);
      const a = (await Q('piirkond', 'POST', { nimi: 'ETAK ala', bbox: [59.30, 24.40, 59.31, 24.43] })).data.piirkond;
      const r = await Q('teed?piirkond=' + a.id);
      assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.hoiatus, undefined);
      const ids = r.data.teed.map(x => x.i);
      assert.ok(ids.includes('e900') && ids.includes('e901') && ids.includes('e902') && ids.includes('e902_1'), 'ETAK teed (ka MultiLineString): ' + ids);
      const st = r.data.teed.find(x => x.i === 'e900'), mt = r.data.teed.find(x => x.i === 'e901'), kl = r.data.teed.find(x => x.i === 'e902');
      assert.strictEqual(st.n, 'Võlts tänav'); assert.strictEqual(st.h, 'residential'); assert.strictEqual(mt.h, 'secondary'); assert.strictEqual(kl.h, 'cycleway');
      assert.deepStrictEqual(st.g[0], [59.304, 24.41], 'lat,lon järjekord');
      assert.ok(r.data.teed.some(x => x.h === 'footway'), 'kõnniteed OSM-ist');
      assert.ok(!r.data.teed.some(x => x.i === 1 && x.h === 'primary'), 'OSM-i teid ei dubleerita');
      // ETAK maas → varuallikas OSM
      etakState = 'down';
      const b = (await Q('piirkond', 'POST', { nimi: 'ETAK ala 2', bbox: [59.30, 24.40, 59.31, 24.431] })).data.piirkond;
      const rb = await Q('teed?piirkond=' + b.id);
      assert.strictEqual(rb.status, 200); assert.ok(rb.data.teed.some(x => x.i === 1), 'varuallikas OSM'); etakState = 'ok';
      // OSM maas → teed ETAK-ist, hoiatus kõnniteede kohta
      providerState = 'offline';
      const c2 = (await Q('piirkond', 'POST', { nimi: 'ETAK ala 3', bbox: [59.30, 24.40, 59.31, 24.432] })).data.piirkond;
      const rc = await Q('teed?piirkond=' + c2.id);
      assert.strictEqual(rc.status, 200); assert.match(rc.data.hoiatus, /OpenStreetMapi andmeid/); assert.ok(rc.data.teed.some(x => x.i === 'e900'), 'teed ETAK-ist ilma OSM-ita');
      providerState = 'normal';
      const rd = await Q('teed?piirkond=' + c2.id);
      assert.strictEqual(rd.data.hoiatus, undefined, 'hoiatus kaob, kui OSM taastub'); assert.ok(rd.data.teed.some(x => x.h === 'footway'));
      const dg = await Q('diagnostika'); assert.ok(JSON.stringify(dg.data).includes('ETAK'), 'diagnostika näitab ETAK-i');
    } finally { etakState = 'ok'; providerState = 'normal'; await app2.stop(); }
  });
  await app.stop(); fake.close(); done();
})().catch(e => { console.error(e); process.exit(1); });
