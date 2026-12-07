'use strict';
// E-kirja lingid: leidmine ja liigitus, turvaline allalaadimine (SSRF, suurus, failinimed), võlts-Nextcloud (ka parooliga
// ja vana WebDAV), võlts-riigihangete register (üldandmed + dokumendipakett ZIP-is ZIP-iga), Google Mapsi ümbersuunamised
// koordinaatidega, Google Drive (kinnitusleht), Dropbox, SafeLinks; ajutiste failide koristus (võltskell), kausta kontroll;
// integratsioon: /api/lingid → /api/parsi näidiskirjaga → pakkumine → „Jäta alles“ → koristus → varukoopia.
// Päris internetti ei kasutata (RPE_LINGID_TEST_MAP suunab hostid võltsserverile). Käivita: node test/links.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startApp, t, done } = require('./_w4abi');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpelink-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const { fakeInternet, MAIL, SELETUS } = require('./_lingid-abi');

const mkCtx = (dataDir, settings = {}, now) => {
  const sf = path.join(dataDir, 'seaded.json'); fs.writeFileSync(sf, JSON.stringify(settings));
  const filesDir = path.join(dataDir, 'failid'); fs.mkdirSync(filesDir, { recursive: true });
  return { dataDir, filesDir, settingsFile: sf, now, readJSON: (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }, writeJSON: (f, d) => fs.writeFileSync(f, JSON.stringify(d)), offerFile: id => path.join(dataDir, 'pakkumised', id + '.json') };
};
async function waitJob(LG, id, ms = 20000) { const j = LG.loadJob(id); const t0 = Date.now(); while (j.active > 0 && Date.now() - t0 < ms) await sleep(50); assert.strictEqual(j.active, 0, 'töö ei lõppenud'); return LG.summary(j); }

(async () => {
  const links = require('../lib/links');
  const H = require('../lib/fetchers/http');

  await t('lingid kirjast: liik, silt, roll; tel:/mailto: välja; allkirja koduleht ei laeta automaatselt', () => {
    const l = links.extractLinks(MAIL);
    assert.deepStrictEqual(l.map(x => [x.type, x.label, x.role, x.auto]), [
      ['gmaps', 'Objekti asukoht', 'asukoht', true], ['nextcloud', 'Tellija projektdokumentatsioon', 'projekt', true], ['rhr', 'Hanke alusdokumendid', 'hange', true], ['web', '', 'muu', false]]);
    assert.strictEqual(l[1].token, 'LeQvgsdFRe9NdnK'); assert.strictEqual(l[1].base, 'https://pilv.transpordiamet.ee');
    assert.strictEqual(l[2].id, '11125485');
  });
  await t('SafeLinks, <…>, markdown-link, lõpumärgid, sulud, parool lingi juures (mitte teise lingi oma), www. ilma skeemita', () => {
    const txt = `Joonised: <https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fpilv.example.ee%2Findex.php%2Fs%2FSalaShare12345&data=05%7C01&reserved=0>
Parool: Tere123.
Kululoend: [siit](https://www.dropbox.com/scl/fi/xyz/Eritingimused.pdf?rlkey=k&dl=0).
(vt ka https://files.example.ee/suur.pdf), https://en.wikipedia.org/wiki/Foo_(bar).
Kaart: www.google.com/maps/@58.4,24.6,12z;
Teine: https://pilv.example.ee/s/VanaShare123456 kasutaja: rpe salasõna on "Kala 1"`;
    const l = links.extractLinks(txt);
    const by = u => l.find(x => x.url.startsWith(u));
    assert.ok(by('https://pilv.example.ee/index.php/s/SalaShare12345'), 'SafeLinks lahti');
    assert.strictEqual(by('https://pilv.example.ee/index.php/s/SalaShare12345').creds.pass, 'Tere123');
    assert.strictEqual(by('https://www.dropbox.com/').label, 'siit');
    assert.strictEqual(by('https://www.dropbox.com/').role, 'kululoend', 'roll real olevast tekstist');
    assert.ok(by('https://files.example.ee/suur.pdf') && by('https://files.example.ee/suur.pdf').url.endsWith('suur.pdf'), 'lõpusulg ja koma ära');
    assert.ok(by('https://en.wikipedia.org/wiki/Foo_(bar)'), 'tasakaalus sulg jääb');
    assert.strictEqual(by('https://www.google.com/maps/@58.4').type, 'gmaps');
    const v = by('https://pilv.example.ee/s/VanaShare123456'); assert.strictEqual(v.creds.user, 'rpe'); assert.strictEqual(v.creds.pass, 'Kala');
    assert.ok(!by('https://www.dropbox.com/').creds.pass || by('https://www.dropbox.com/').creds.oletus, 'dropboxi lingil pole oma parooli');
  });
  await t('paroolid peidetakse logis; liigid (Drive, Dropbox kaust, OneDrive, SharePoint, WeTransfer, otsene fail, OSM)', () => {
    assert.strictEqual(links.maskSecrets('parool: Tere123 ja salasõna on X1, PIN 4455, https://u:p@a.ee/'), 'parool: •••• ja salasõna on ••••, PIN ••••, https://••••@a.ee/');
    const c = u => links.classify(u);
    assert.deepStrictEqual(c('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing'), { type: 'gdrive', kind: 'file', id: '1AbCdEfGhIjK' });
    assert.strictEqual(c('https://drive.google.com/drive/folders/1AbCdEfGhIjK').kind, 'folder');
    assert.strictEqual(c('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjK/edit').kind, 'spreadsheets');
    assert.deepStrictEqual(c('https://www.dropbox.com/scl/fo/abc/def?rlkey=x'), { type: 'dropbox', folder: true });
    assert.strictEqual(c('https://1drv.ms/f/s!AbC').type, 'onedrive');
    assert.strictEqual(c('https://firma.sharepoint.com/:b:/g/Eabc').type, 'onedrive');
    assert.strictEqual(c('https://we.tl/t-AbC').type, 'wetransfer');
    assert.strictEqual(c('https://x.ee/a/b/joonis.DWG').type, 'fail');
    assert.strictEqual(c('https://www.openstreetmap.org/?mlat=58.1&mlon=25.2').type, 'kaart');
    assert.strictEqual(c('https://cloud.firma.ee/nextcloud/index.php/s/AbCdEf12345').base, 'https://cloud.firma.ee/nextcloud');
  });
  await t('asjakohasus: seletuskiri, LK, kululoend, eritingimused ees; geoloogia, DWG, pildid taga', () => {
    const r = n => links.relevance(n).score;
    assert.ok(r('Projekt/01 Seletuskiri.pdf') > r('Projekt/Asendiplaan.pdf'));
    assert.ok(r('LK-01 ajutine liikluskorraldus.pdf') >= 90 && r('HD IV Kululoend.xlsx') >= 90 && r('HD II Eritingimused.pdf') >= 80);
    assert.ok(r('Geoloogia/Uuring.pdf') < 50 && r('Joonis.dwg') < 20 && r('foto.jpg') < 50);
  });
  await t('SSRF: sisevõrk, loopback, IPv6, mitte-http, ümbersuunamine sisevõrku – keelatud; failinimi ilma teeta', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.10', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) assert.ok(H.ipPrivate(ip), ip);
    for (const ip of ['8.8.8.8', '193.40.1.1', '2a00:1450::1']) assert.ok(!H.ipPrivate(ip), ip);
    await assert.rejects(H.request('http://127.0.0.1:9/'), e => e.code === 'RPE_PRIVATE');
    await assert.rejects(H.request('http://localhost:9/'), e => e.code === 'RPE_PRIVATE');
    await assert.rejects(H.request('http://[::1]:9/'), e => e.code === 'RPE_PRIVATE');
    await assert.rejects(H.request('file:///etc/passwd'), e => e.code === 'RPE_URL');
    await assert.rejects(H.request('ftp://x.ee/'), e => e.code === 'RPE_URL');
    assert.strictEqual(H.safeName('../../etc/passwd'), 'passwd'); assert.strictEqual(H.safeName('..\\..\\a:b?.pdf'), 'a_b_.pdf'); assert.strictEqual(H.safeName('...'), 'fail');
    assert.strictEqual(H.dispositionName("attachment; filename*=UTF-8''%C3%9Cmbers%C3%B5it.pdf"), 'Ümbersõit.pdf');
  });

  const F = await fakeInternet();
  process.env.RPE_LINGID_TEST_MAP = F.S.map;
  const { makeLingid } = require('../lib/lingid');
  try {
    await t('http: ümbersuunamine võltshostilt sisevõrku blokeeritakse; suurusepiir katkestab voo; User-Agent', async () => {
      await assert.rejects(H.download('https://files.example.ee/evil', tmp()), e => e.code === 'RPE_PRIVATE');
      assert.ok(!F.S.calls.some(c => c.p === '/secret'), 'sisevõrgu aadressi ei puudutatud');
      const d = tmp();
      await assert.rejects(H.download('https://files.example.ee/suur.pdf', d, { maxBytes: 1e6 }), e => e.code === 'RPE_TOO_BIG');
      assert.deepStrictEqual(fs.readdirSync(d), [], '.part kustutati');
      assert.ok(/^RPE-Pakkumised\/\d+\.\d+\.\d+$/.test(F.S.calls[F.S.calls.length - 1].ua));
    });
    await t('Google Maps: lühilink → nõusolekuleht → koordinaadid (marker, mitte vaate kese); HTML-ist; tsükkel', async () => {
      const G = require('../lib/fetchers/gmaps');
      const a = await G.resolve({ url: 'https://maps.app.goo.gl/Vc6iTTdwaFFrv6pX7' });
      assert.strictEqual(a.olek, 'valmis'); assert.deepStrictEqual([a.asukoht.lat, a.asukoht.lon, a.asukoht.nimi, a.asukoht.kuidas], [58.4632, 24.6587, 'Uru sild', 'marker']);
      const b = await G.resolve({ url: 'https://maps.app.goo.gl/NoCoords1' });
      assert.deepStrictEqual([b.asukoht.lat, b.asukoht.lon, b.asukoht.nimi], [58.4632, 24.6587, 'Uru sild']);
      const c = await G.resolve({ url: 'https://maps.app.goo.gl/Loop' });
      assert.strictEqual(c.olek, 'viga'); assert.ok(/ümbersuunamisi/.test(c.teade), c.teade);
      assert.deepStrictEqual(G.coordsFrom('https://www.google.com/maps?q=58.37,26.72'), { lat: 58.37, lon: 26.72, kuidas: 'parameeter' });
      assert.strictEqual(G.resolveOther({ url: 'https://www.openstreetmap.org/#map=15/58.38000/26.72000' }).asukoht.lat, 58.38);
    });

    await t('töö näidiskirjaga: Nextcloud (WebDAV), register (pakett, ZIP ZIP-is), Maps; asjakohased failid alla, ülejäänu loetelus', async () => {
      const dd = tmp(); const LG = makeLingid(mkCtx(dd));
      const job = LG.create(MAIL);
      const s = await waitJob(LG, job.id);
      const [maps, nc, rh, web] = s.lingid;
      assert.strictEqual(maps.olek, 'valmis'); assert.strictEqual(maps.asukoht.lat, 58.4632);
      assert.strictEqual(nc.olek, 'valmis', nc.teade);
      const got = nc.failid.filter(f => f.olek === 'olemas').map(f => f.name).sort();
      assert.deepStrictEqual(got, ['01 Seletuskiri.pdf', 'Asendiplaan.pdf', 'HD IV Kululoend.xlsx', 'LK-01 Ajutine liikluskorraldus.pdf'], JSON.stringify(nc.failid.map(f => [f.name, f.olek, f.score, f.teade])));
      const by = n => nc.failid.find(f => f.name === n);
      assert.strictEqual(by('Geoloogia.pdf').olek, 'loetelus'); assert.strictEqual(by('Joonis.dwg').olek, 'loetelus'); assert.strictEqual(by('Suur fail.pdf').olek, 'loetelus');
      assert.strictEqual(by('Asendiplaan.pdf').path, 'Projekt/Alam');
      assert.ok(F.S.calls.some(c => c.m === 'PROPFIND' && c.xrw === 'XMLHttpRequest'));
      assert.strictEqual(rh.olek, 'valmis', rh.teade);
      assert.strictEqual(rh.info.viitenumber, '318356'); assert.strictEqual(rh.info.hankija, 'Transpordiamet'); assert.strictEqual(rh.info.maksumus, 450000); assert.strictEqual(rh.info.tahtpaev, '2026-12-18');
      const rget = rh.failid.filter(f => f.olek === 'olemas' && f.valitud).map(f => f.name).sort();
      assert.deepStrictEqual(rget, ['HD II Eritingimused.pdf', 'LK-02 liikluskorralduse skeem.pdf', 'Riigihangete register – RH 318356 üldandmed.txt'], JSON.stringify(rh.failid.map(f => [f.name, f.olek, f.score, f.teade])));
      assert.strictEqual(rh.failid.find(f => f.name === 'HD IV Kululoend.xlsx').teade, 'sama fail on juba valitud', 'duplikaat (sama nimi ja suurus) jäetakse vahele');
      assert.ok(rh.failid.find(f => f.name === 'Projekt.zip').pakitud, 'ZIP ZIP-is lahti');
      assert.strictEqual(rh.failid.find(f => f.name === 'Uuring.pdf').olek, 'loetelus');
      assert.strictEqual(rh.failid.find(f => f.name === 'Konstruktsioon.pdf').olek, 'loetelus');
      assert.strictEqual(web.olek, 'vahele');
      // failid on töö kaustas, mitte väljaspool (kuri ZIP-i nimi ../../kurja.txt → ainult nimi)
      const all = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else all.push(f); } };
      walk(dd); assert.ok(all.filter(f => f !== path.join(dd, 'seaded.json')).every(f => f.startsWith(path.join(dd, 'allalaadimised', job.id) + path.sep)), 'kõik failid töö kaustas');
      const m = JSON.parse(fs.readFileSync(path.join(dd, 'allalaadimised', job.id, '_lingid.json'), 'utf8'));
      assert.ok(!/Tere123|Authorization|Basic /.test(JSON.stringify(m)), 'manifestis pole paroole ega päiseid');
      // käsitsi juurde: geoloogia
      const geo = by('Geoloogia.pdf');
      await (async () => { const j = LG.loadJob(job.id); const f = j.lingid[1].failid.find(x => x.id === geo.id); f.valitud = true; f.kasitsi = true; })();
      const P = await LG.forParse(job.id, { wait: 0 });
      assert.ok(P.inputs.some(x => x.name === '01 Seletuskiri.pdf' && x.allikas.link === 'Tellija projektdokumentatsioon'));
      assert.ok(!P.inputs.some(x => /\.dwg$|\.zip$/.test(x.name)));
    });
    await t('Nextcloud: parooliga jagamine (401 → parool kirjast või kasutajalt), vana WebDAV, WebDAV keelatud → ZIP', async () => {
      const LG = makeLingid(mkCtx(tmp()));
      let j = LG.create('Failid: https://pilv.example.ee/s/SalaShare12345');
      let s = await waitJob(LG, j.id);
      assert.strictEqual(s.lingid[0].olek, 'parool'); assert.ok(/parooliga kaitstud/.test(s.lingid[0].teade));
      // kasutaja sisestab parooli → POST …/0/parool
      const res = { out: null, writeHead() {}, end() {} };
      const call = async (parts, body) => { let r; await LG.route({ req: {}, res, parts, method: 'POST', can: () => true, isAdmin: false, A: () => {}, send: (x, c, b) => { r = { c, b }; }, readBody: async () => body }); return r; };
      const w = await call(['lingid', j.id, '0', 'parool'], { parool: 'vale' }); assert.strictEqual(w.c, 200);
      s = await waitJob(LG, j.id); assert.strictEqual(s.lingid[0].olek, 'parool'); assert.ok(/ei sobi/.test(s.lingid[0].teade));
      await call(['lingid', j.id, '0', 'parool'], { parool: 'Tere123' });
      s = await waitJob(LG, j.id); assert.strictEqual(s.lingid[0].olek, 'valmis'); assert.strictEqual(s.lingid[0].failid[0].olek, 'olemas');
      assert.ok(F.S.calls.some(c => c.auth === 'Basic ' + Buffer.from('anonymous:Tere123').toString('base64')));
      // parool kirjas
      j = LG.create('Projekt: https://pilv.example.ee/s/SalaShare12345\nParool: Tere123'); s = await waitJob(LG, j.id);
      assert.strictEqual(s.lingid[0].olek, 'valmis'); assert.ok(s.lingid[0].parool);
      j = LG.create('LK: https://pilv.example.ee/s/VanaShare123456'); s = await waitJob(LG, j.id);
      assert.strictEqual(s.lingid[0].olek, 'valmis', s.lingid[0].teade); assert.ok(/vana/.test(s.lingid[0].teade)); assert.strictEqual(s.lingid[0].failid[0].olek, 'olemas');
      j = LG.create('Seletuskiri: https://pilv.example.ee/s/WebdavOff12345'); s = await waitJob(LG, j.id);
      assert.strictEqual(s.lingid[0].olek, 'valmis', s.lingid[0].teade); assert.deepStrictEqual(s.lingid[0].failid.filter(f => f.olek === 'olemas' && f.valitud).map(f => f.name), ['a.pdf']);
      j = LG.create('Projekt: https://pilv.example.ee/s/PuudubShare999'); s = await waitJob(LG, j.id);
      assert.strictEqual(s.lingid[0].olek, 'viga'); assert.ok(/404/.test(s.lingid[0].teade));
    });
    await t('Google Drive (kinnitusleht + küpsis), Dropbox (?dl=1, kuri failinimi), piirid (failide arv, ühe faili maht)', async () => {
      const dd = tmp(); const LG = makeLingid(mkCtx(dd, { ll_fail_mb: 1 }));
      const j = LG.create('Seletuskiri: https://drive.google.com/file/d/FILEabc123456/view?usp=sharing\nEritingimused: https://www.dropbox.com/scl/fi/xyz/Eritingimused.pdf?rlkey=k&dl=0\nSuur: https://files.example.ee/suur.pdf');
      const s = await waitJob(LG, j.id);
      assert.deepStrictEqual(s.lingid.map(l => l.failid.map(f => [f.name, f.olek])), [[['Seletuskiri (Drive).pdf', 'olemas']], [['Eritingimused.pdf', 'olemas']], [['suur.pdf', 'viga']]]);
      assert.ok(/suurem|lubatud/.test(s.lingid[2].failid[0].teade), s.lingid[2].failid[0].teade);
      const LG2 = makeLingid(mkCtx(tmp(), { ll_max_failid: 2 }));
      const s2 = await waitJob(LG2, LG2.create(MAIL).id);
      assert.strictEqual(s2.lingid.flatMap(l => l.failid).filter(f => f.olek === 'olemas' && f.valitud && !f.genereeritud).length, 2, 'failide arvu piir');
    });
    await t('register: vale id → selge teade „ava link brauseris“', async () => {
      const LG = makeLingid(mkCtx(tmp()));
      const s = await waitJob(LG, LG.create('Hange: https://riigihanked.riik.ee/rhr-web/#/procurement/99999999/general-info').id);
      assert.strictEqual(s.lingid[0].olek, 'viga'); assert.ok(/ava link brauseris/.test(s.lingid[0].teade), s.lingid[0].teade);
    });
  } finally { delete process.env.RPE_LINGID_TEST_MAP; }

  await t('koristus (võltskell): vanemad kui N päeva kustu, käimasolev ja võõrad failid jäävad; „Kustuta kohe“', () => {
    let now = Date.UTC(2026, 11, 1);
    const dd = tmp(); const LG = makeLingid(mkCtx(dd, { ll_paevad: 5 }, () => now));
    const root = path.join(dd, 'allalaadimised'); fs.mkdirSync(root, { recursive: true });
    const mk = (id, daysAgo) => { fs.mkdirSync(path.join(root, id, '0'), { recursive: true }); fs.writeFileSync(path.join(root, id, '0', 'a.pdf'), 'x'.repeat(1000)); fs.writeFileSync(path.join(root, id, '_lingid.json'), JSON.stringify({ lingid: [], uuendatud: new Date(now - daysAgo * 864e5).toISOString() })); };
    mk('aaaaaaaaaaaaaaa1', 6); mk('aaaaaaaaaaaaaaa2', 4); mk('aaaaaaaaaaaaaaa3', 10);
    fs.writeFileSync(path.join(root, 'võõras.txt'), 'x'); fs.mkdirSync(path.join(root, 'muu-kaust'));
    let r = LG.cleanup();
    assert.deepStrictEqual([r.kustutatud, r.paevad], [2, 5]);
    assert.deepStrictEqual(fs.readdirSync(root).sort(), ['aaaaaaaaaaaaaaa2', 'muu-kaust', 'võõras.txt']);
    now += 2 * 864e5; r = LG.cleanup(); assert.strictEqual(r.kustutatud, 1);
    mk('aaaaaaaaaaaaaaa4', 0); const st = LG.stats(); assert.deepStrictEqual([st.tood, st.faile], [1, 3]);
    r = LG.cleanup({ koik: true }); assert.strictEqual(r.kustutatud, 1); assert.ok(r.baite > 1000);
    assert.deepStrictEqual(fs.readdirSync(root).sort(), ['muu-kaust', 'võõras.txt']);
  });
  await t('kausta kontroll: täielik tee, andmekausta sees ainult vaikimisi, juurkaust, kirjutamatu (DSM-i juhis); seaded 1–30 päeva', () => {
    const dd = tmp(); const LG = makeLingid(mkCtx(dd));
    assert.throws(() => LG.checkFolder('allalaadimised'), /täielik/);
    assert.throws(() => LG.checkFolder(path.join(dd, 'muu')), /Andmekausta sees/);
    assert.throws(() => LG.checkFolder(path.dirname(dd)), /sisaldab andmekausta/);
    assert.throws(() => LG.checkFolder('/volume1'), /alamkaust/);
    const file = path.join(tmp(), 'f.txt'); fs.writeFileSync(file, 'x');
    assert.throws(() => LG.checkFolder(path.join(file, 'alam')), e => /ei saa luua/.test(e.message) && /Süsteemi sisekasutaja/.test(e.message) && e.code === 400);
    assert.strictEqual(LG.checkFolder(''), ''); assert.strictEqual(LG.checkFolder(path.join(dd, 'allalaadimised')), '');
    const nas = path.join(tmp(), 'pakkumised', 'allalaadimised');
    assert.strictEqual(LG.checkFolder(nas), nas); assert.ok(fs.existsSync(nas));
    assert.throws(() => LG.saveSettings({ ll_paevad: 31 }), /1–30/); assert.throws(() => LG.saveSettings({ ll_paevad: 0 }), /1–30/);
    const c = LG.saveSettings({ ll_paevad: '10', ll_kaust: nas }); assert.deepStrictEqual([c.ll_paevad, c.kaust], [10, nas]);
    assert.strictEqual(LG.root(), nas);
  });

  // ---------- integratsioon läbi rakenduse ----------
  const F2 = await fakeInternet();
  const app = await startApp({ env: { RPE_LINGID_TEST_MAP: F2.S.map, RPE_OSRM_URL: F2.base + '/osrm/route/v1/driving/', RPE_NOMINATIM_URL: F2.base + '/nominatim', RPE_AJASTAJA_MS: '0' } });
  try {
    await t('rakendus: /api/lingid → taustatöö → /api/parsi näidiskirjaga: lahendus, sulgemine, ümbersõit, kululoend jagamisest, register, kaugus kaardilingist', async () => {
      assert.strictEqual((await app.call('seaded', 'PUT', { baas: '59.4296, 24.5480' })).status, 200);
      const before = (await app.call('parsi', 'POST', { text: MAIL, ai: false })).data;
      const g0 = before.groups[0];
      assert.deepStrictEqual([g0.rh, g0.la, g0.tl, g0.dl, g0.ku], ['318356', 'Töömaa tähistus', 'Transpordiamet', '2026-12-14', 5]);
      const r = await app.call('lingid', 'POST', { text: MAIL });
      assert.strictEqual(r.status, 200); assert.ok(/^[a-f0-9]{16}$/.test(r.data.job)); assert.strictEqual(r.data.lingid.length, 4);
      const p = (await app.call('parsi', 'POST', { text: MAIL, ai: false, lingid: r.data.job, lingidOota: 30000 })).data;
      const g = p.groups[0];
      assert.strictEqual(p.lingid.pooleli, false);
      assert.strictEqual(g.la, 'Sulgemine ja ümbersõit', 'lahendus seletuskirjast');
      assert.deepStrictEqual([g.sulg, g.ymbersoit_km], [3, 17]);
      assert.deepStrictEqual([g.tl, g.dl, g.rh], ['Transpordiamet', '2026-12-14', '318356'], 'kirja andmed jäävad (register ainult täidab puuduvat)');
      assert.strictEqual(g.rhr.viitenumber, '318356');
      assert.deepStrictEqual([g.asukoht.lat, g.asukoht.lon], [58.4632, 24.6587]);
      assert.strictEqual(g.kaugus, 128, 'kaugus OSRM-iga koordinaatidest'); assert.ok(/OSRM, Google Maps link/.test(g.kaugus_info.kuidas));
      const kl = p.files.filter(f => f.kind === 'kululoend');
      assert.strictEqual(kl.length, 1, 'sama kululoend jagamisest ja registrist loetakse üks kord');
      assert.ok(/^[a-f0-9]{16}$/.test(kl[0].fileId) && kl[0].allikas.link === 'Tellija projektdokumentatsioon');
      assert.ok(fs.existsSync(path.join(app.dir, 'failid', kl[0].fileId + '.xlsx')));
      assert.ok(p.files.some(f => f.name === '01 Seletuskiri.pdf' && f.kind === 'doc'));
      assert.ok(p.files.some(f => /üldandmed\.txt$/.test(f.name) && f.kind === 'doc'));
      // küsimused arvutati uuesti: lahenduse ja LK-projekti küsimus kadus (vastus on lingitud dokumentides), täpsemad tulid asemele
      assert.ok(g0.kysimused.some(q => /liikluskorralduse põhimõte/.test(q)) && !g.kysimused.some(q => /liikluskorralduse põhimõte/.test(q)), JSON.stringify(g.kysimused));
      assert.ok(g0.kysimused.some(q => /projekt \(skeem\) on olemas/.test(q)) && !g.kysimused.some(q => /projekt \(skeem\) on olemas/.test(q)));
      assert.ok(p.lingidPakkumisele.failid.some(f => f.kululoend && f.fileId === kl[0].fileId));
      // analüüsi logis pole paroole
      const log = (await app.call('logi/' + p.logId)).data;
      assert.ok(log.sisend.lingid.length === 4);
      // pakkumine → lingifail, „Jäta alles“, koristus → aegunud fail 410, alles hoitud 200
      const RC = require('../public/calc.js');
      const o = RC.buildOffer(g, p.files.filter(f => f.kind !== 'muu' && f.guess === 0), MAIL, {});
      o.lingid = p.lingidPakkumisele;
      const cr = await app.call('pakkumised', 'POST', o); assert.strictEqual(cr.status, 201);
      assert.strictEqual(cr.data.xlsx.fileId, kl[0].fileId, 'kululoend jagamisest = kliendi kululoend');
      const sel = cr.data.lingid.failid.find(f => f.name === '01 Seletuskiri.pdf'), lk = cr.data.lingid.failid.find(f => /^LK-01/.test(f.name));
      let fr = await app.raw(`pakkumised/${cr.data.id}/lingifailid/${sel.id}`); assert.strictEqual(fr.status, 200); assert.strictEqual(fr.headers.get('content-type'), 'application/pdf'); assert.ok((await fr.arrayBuffer()).byteLength === SELETUS.length);
      const h = await app.call(`pakkumised/${cr.data.id}/lingifailid/${sel.id}/hoia`, 'POST', {}); assert.strictEqual(h.status, 200);
      assert.ok(/^[a-f0-9]{16}$/.test(h.data.lingid.failid.find(f => f.id === sel.id).fileId));
      const kd = await app.call('lingid-seaded/kustuta', 'POST', {}); assert.strictEqual(kd.status, 200); assert.ok(kd.data.kustutatud >= 1);
      fr = await app.raw(`pakkumised/${cr.data.id}/lingifailid/${sel.id}`); assert.strictEqual(fr.status, 200, 'alles hoitud fail jääb');
      const gone = await app.call(`pakkumised/${cr.data.id}/lingifailid/${lk.id}`); assert.strictEqual(gone.status, 410); assert.ok(/aegus/.test(gone.data.error));
      const kfile = await app.raw(`pakkumised/${cr.data.id}/kululoend`); assert.strictEqual(kfile.status, 200, 'kululoend täidetakse ka pärast koristust');
      // laadi uuesti lingilt → seo
      const u = await app.call(`pakkumised/${cr.data.id}/lingid/uuesti`, 'POST', {}); assert.strictEqual(u.status, 200);
      for (let i = 0; i < 200; i++) { const s = await app.call('lingid/' + u.data.job); if (!s.data.pooleli) break; await sleep(100); }
      const so = await app.call(`pakkumised/${cr.data.id}/lingid/seo`, 'POST', { job: u.data.job }); assert.strictEqual(so.status, 200);
      const lk2 = so.data.lingid.failid.find(f => /^LK-01/.test(f.name));
      assert.strictEqual((await app.raw(`pakkumised/${cr.data.id}/lingifailid/${lk2.id}`)).status, 200);
      assert.ok(so.data.lingid.failid.some(f => f.id === sel.id && f.fileId), 'alles hoitud fail jääb loetellu');
      // varukoopias pole ajutisi allalaadimisi, alles hoitud fail on
      const { readZip } = require('../lib/zip');
      const z = readZip(Buffer.from(await (await app.raw('varukoopia')).arrayBuffer()));
      const names = [...z.keys()];
      assert.ok(!names.some(n => n.startsWith('allalaadimised/')), 'ajutised failid varukoopiast väljas');
      assert.ok(names.includes('failid/' + h.data.lingid.failid.find(f => f.id === sel.id).failinimi));
    });
    await t('rakendus: seaded (admin), õigused, parsi lingid:auto, tundmatu töö', async () => {
      const s = await app.call('lingid-seaded'); assert.strictEqual(s.status, 200); assert.strictEqual(s.data.ll_paevad, 7); assert.ok(s.data.kaust.endsWith('allalaadimised'));
      assert.strictEqual((await app.call('lingid-seaded', 'PUT', { ll_paevad: 40 })).status, 400);
      assert.strictEqual((await app.call('lingid-seaded', 'PUT', { ll_paevad: 9, ll_kaust: path.join(app.dir, 'x') })).status, 400);
      const ok = await app.call('lingid-seaded', 'PUT', { ll_paevad: 9 }); assert.strictEqual(ok.data.ll_paevad, 9);
      assert.strictEqual((await app.call('lingid/0123456789abcdef')).status, 404);
      const p = (await app.call('parsi', 'POST', { text: MAIL, ai: false, lingid: 'auto', lingidOota: 30000 })).data;
      assert.strictEqual(p.groups[0].la, 'Sulgemine ja ümbersõit'); assert.strictEqual(p.groups[0].kaugus, 128);
      // tavakasutaja ilma pakkumiste õiguseta
      const u = await app.call('kasutajad', 'POST', { nimi: 'Mari', email: 'mari@rpe.ee', roll: 'kasutaja', password: 'salasona123', oigused: ['margid'] });
      assert.strictEqual(u.status, 201);
      const ck = await app.login('mari@rpe.ee', 'salasona123');
      assert.strictEqual((await app.call('lingid', 'POST', { text: MAIL }, ck)).status, 403);
      assert.strictEqual((await app.call('lingid-seaded', 'GET', undefined, ck)).status, 403);
      assert.ok(!app.out.join('').includes('Tere123'));
    });
    await t('rakendus: hanke ülevaade registri lingist (JSON, PDF, Excel) ja failidest; õigused', async () => {
      const link = 'https://riigihanked.riik.ee/rhr-web/#/procurement/11125485/general-info';
      const j = await app.call('hange/ylevaade', 'POST', { link, fmt: 'json' });
      assert.strictEqual(j.status, 200, JSON.stringify(j.data).slice(0, 300));
      assert.deepStrictEqual([j.data.info.viitenumber, j.data.info.maksumus], ['318356', 450000]);
      assert.ok(j.data.docs.some(d => d.name === 'HD IV Kululoend.xlsx') && j.data.docs.length >= 5, 'dokumendipakett loetud');
      const vv = await app.call('hange/ylevaade', 'POST', { link, fmt: 'vaade' });
      assert.strictEqual(vv.status, 200); assert.ok(vv.data.mudel && vv.data.mudel.sektsioonid.length >= 3 && /KOHUSTUSED|PÕHIANDMED/.test(vv.data.tekst), 'ekraanivaade: mudel ja kopeeritav tekst');
      const pdf = await app.raw('hange/ylevaade', 'POST', { link });
      assert.strictEqual(pdf.headers.get('content-type'), 'application/pdf');
      assert.ok(/filename\*=UTF-8''Hanke_ulevaade_318356/.test(pdf.headers.get('content-disposition')));
      const kiri = 'Teema: Uru sild\n\nTere\nPalun too mulle kõik kohustused välja ja mis masinaid vaja.\n' + link + '\n\nParimate soovidega,\nHando';
      const k = await app.call('hange/ylevaade', 'POST', { text: kiri, fmt: 'json' });
      assert.strictEqual(k.status, 200); assert.strictEqual(k.data.info.viitenumber, '318356');
      assert.strictEqual(k.data.paring, 'Palun too mulle kõik kohustused välja ja mis masinaid vaja.');
      const pr = await app.call('parsi', 'POST', { text: kiri, ai: false });
      assert.deepStrictEqual(pr.data.ylevaade, { link, id: '11125485' }, 'parsi tunneb ülevaate soovi ära');
      assert.strictEqual((await app.call('parsi', 'POST', { text: 'Palun hinnapakkumist LKV töödele. ' + link, ai: false })).data.ylevaade, null);
      const xl = await app.raw('hange/ylevaade', 'POST', { files: [{ name: 'tk.txt', data: Buffer.from('Töövõtja peab omama tsiviilvastutuskindlustust vähemalt 100 000 euro ulatuses.').toString('base64') }], fmt: 'xlsx' });
      assert.strictEqual(xl.status, 200); assert.ok(/spreadsheetml/.test(xl.headers.get('content-type')));
      assert.strictEqual((await app.call('hange/ylevaade', 'POST', { link: 'https://riigihanked.riik.ee/rhr-web/#/x' })).status, 400);
      assert.strictEqual((await app.call('hange/ylevaade', 'POST', {})).status, 400);
      const ck = await app.login('mari@rpe.ee', 'salasona123');
      assert.strictEqual((await app.call('hange/ylevaade', 'POST', { link }, ck)).status, 403);
    });
  } finally { await app.stop(); F.srv.close(); F2.srv.close(); }
  done('Lingid');
})();
