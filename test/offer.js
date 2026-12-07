'use strict';
// Pakkumise arvutuse, vaikimisi vahendite, kaaskirja ja tehisaru liitmise testid.
// Käivita: node test/offer.js
const assert = require('assert');
const path = require('path');
const RC = require('../public/calc.js');
const seed = require('../seed.js');
const { mergeAi, extractJson, buildContent } = require('../lib/ai.js');

let n = 0; const t = (name, fn) => { fn(); n++; };
const near = (a, b, msg, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const nb = s => String(s).replace(/ /g, ' ');

// ---- v0.11 arvutus (regressiooniks: vanad pakkumised peavad andma sama summa) ----
function oldCalc(c, PRICES) {
  const num = RC.num; const P = id => PRICES.find(p => p.id === id) || { p: 0, nm: '?' };
  const to = P('too').p, kmp = P('km').p;
  const rent = c.rent.reduce((s, r) => s + num(r.q) * num(r.m) * P(r.pid).p, 0);
  const visits = Math.ceil(num(c.hk) * num(c.ku)); const trips = 2 + visits; const drive = trips * 2 * num(c.km);
  const transport = drive * kmp; const travelH = num(c.kk) > 0 ? drive / num(c.kk) * num(c.br) : 0;
  const workH = (num(c.ph) + num(c.dh)) * num(c.br) + visits * num(c.hh) * num(c.br);
  const labour = (travelH + workH) * to;
  const once = (c.lkp ? P('lkp').p : 0) + (c.koo ? P('koo').p : 0) + num(c.it) * P('info').p;
  const sub = rent + transport + labour + once; const mk = sub * num(c.mk) / 100; const lk = sub + mk;
  const monthRent = c.rent.reduce((s, r) => s + num(r.q) * P(r.pid).p, 0);
  const tripH = num(c.kk) > 0 ? 2 * num(c.km) / num(c.kk) : 0;
  const monthMaint = num(c.hk) * (2 * num(c.km) * kmp + (tripH + num(c.hh)) * num(c.br) * to);
  const ext = (monthRent + monthMaint) * (1 + num(c.mk) / 100);
  let tot = 0; const r2 = v => Math.round(v * 100) / 100;
  const rows = c.kl_rows.map(r => { const q0 = num(r.q) || 0; const q = r.auto && q0 <= 0 ? 1 : q0; const p = r2(r.auto ? lk / q : num(r.p)); const s = r.on ? r2(p * q) : 0; tot += s; return Object.assign({}, r, { pp: p, s }); });
  return { rent, transport, labour, once, mk, lk, ext, visits, trips, drive, travelH, workH, rows, tot };
}

const PR = { lkp: 300, koo: 100, info: 150, too: 40, km: 1, mark: 10, yms: 25, tok: 6, ptah: 4, vil: 5, foor: 900, aku: 150, reg: 35, tma: 450, maj: 70, ptp: 28 };
const prices = seed.prices.map(p => Object.assign({}, p, { p: PR[p.id] || 0 }));

// ---------- A: põhiarvutus käsitsi ----------
t('A: vana pakkumine (hb puudub → hooldus kogu brigaadiga)', () => {
  const c = { ku: 2, km: 50, ph: 8, dh: 6, hk: 2, hh: 1, br: 2, kk: 50, it: 2, mk: 10, lkp: true, koo: true, rent: [{ pid: 'mark', q: 10, m: 2 }], kl_rows: [RC.row70901()] };
  const r = RC.calc(c, prices);
  // rent 10×2×10 = 200; hoolduskäike ceil(2×2) = 4; sõite 2+4 = 6; 6×2×50 = 600 km × 1 € = 600 €
  near(r.rent, 200, 'rent'); assert.strictEqual(r.visits, 4); assert.strictEqual(r.trips, 6); near(r.drive, 600, 'km'); near(r.transport, 600, 'transport');
  // sõiduaeg 2 h käigu kohta × (2 brigaadisõitu × 2 in + 4 hooldust × 2 in) = 24 h; töö (8+6)×2 + 4×1×2 = 36 h; 60 h × 40 = 2400
  near(r.travelH, 24, 'sõiduaeg'); near(r.workH, 36, 'töö'); near(r.labour, 2400, 'tööjõud');
  near(r.once, 700, 'ühekordsed'); near(r.mk, 390, 'juurdehindlus'); near(r.lk, 4290, '70901');
  // pikendus: (10×10 + 2 × (100 km × 1 + (2 h + 1 h) × 2 × 40)) × 1,1 = (100 + 680) × 1,1
  near(r.ext, 858, 'pikendus'); near(r.callout, 374, 'lisakäik (340 × 1,1)');
  assert.strictEqual(r.tot, 4290); assert.strictEqual(r.rows[0].pp, 4290);
});
t('B: uued väljad – hoolduse inimesed, etapid, lisateenused', () => {
  const c = { ku: 3, km: 100, ph: 8, dh: 6, hk: 2, hh: 2, br: 2, hb: 1, et: 1, eth: 5, kk: 50, it: 2, mk: 0, lkp: true, koo: false, rent: [{ pid: 'tok', q: 10, m: 3 }], lisa: [{ pid: 'reg', q: 16 }], kl_rows: [RC.row70901()] };
  const r = RC.calc(c, prices);
  // rent 10×3×6 = 180; hooldusi 6; brigaadisõite 3 (paigaldus, etapp, demontaaž); kokku 9 sõitu × 200 km = 1800 €
  near(r.rent, 180, 'rent'); assert.strictEqual(r.visits, 6); assert.strictEqual(r.crewTrips, 3); near(r.transport, 1800, 'transport');
  // sõit 4 h/käik: 4 × (3×2 + 6×1) = 48 h; töö (8+6+1×5)×2 + 6×2×1 = 38 + 12 = 50 h; (48+50)×40 = 3920
  near(r.travelH, 48, 'sõiduaeg'); near(r.workH, 50, 'töö'); near(r.labour, 3920, 'tööjõud');
  near(r.once, 600, 'projekt + 2 tahvlit'); near(r.lisa, 560, 'reguleerija 16 h × 35');
  near(r.lk, 180 + 1800 + 3920 + 600 + 560, '70901');
  // üks hoolduskäik: 200 km × 1 + (4 + 2) h × 1 × 40 = 440; pikendus 10×6 + 2×440 = 940
  near(r.visitCost, 440, 'käik'); near(r.ext, 940, 'pikendus'); near(r.callout, 440, 'lisakäik');
});
t('C: kululoendi read – 70901 kogus, ühik kuu, ei paku, hind 0', () => {
  const c = { ku: 1, km: 0, ph: 1, dh: 1, hk: 0, br: 1, kk: 70, it: 0, mk: 0, rent: [], kl_rows: [
    { on: true, art: '70102', q: 2, u: 'm2', p: 120.5 }, { on: false, art: '70401', q: 320, u: 'm', p: 55 }, { on: true, art: '70501', q: 21, u: 'tk', p: 0 },
    { on: true, art: '70901', q: 0, u: 'kogusumma', auto: true }] };
  const r = RC.calc(c, prices); // lk = 2 h × 40 + 0 = 80
  near(r.lk, 80, 'lk'); assert.strictEqual(r.rows[3].pp, 80); assert.strictEqual(r.rows[3].s, 80, 'kogus 0 → 1');
  assert.strictEqual(r.rows[0].s, 241); assert.strictEqual(r.rows[1].s, 0, 'ei paku'); assert.ok(r.rows[2].zero, 'hind 0 märgitud');
  assert.strictEqual(r.tot, 321);
  c.kl_rows[3].q = 3; c.kl_rows[3].u = 'kuu'; c.ph = 0.5; c.dh = 0.5; // lk 40 → 13,33 €/kuu × 3 = 39,99
  const r2 = RC.calc(c, prices); assert.strictEqual(r2.rows[3].pp, 13.33); assert.strictEqual(r2.rows[3].s, 39.99); assert.strictEqual(r2.tot, 241 + 39.99);
});
t('D: hinnakirja hind tekstina ei liida stringe (parandus)', () => {
  const pr = prices.map(p => Object.assign({}, p, { p: String(p.p) }));
  const c = { ku: 1, km: 0, ph: 1, dh: 0, hk: 0, br: 1, kk: 70, it: 1, lkp: true, koo: true, mk: 0, rent: [], kl_rows: [RC.row70901()] };
  near(RC.calc(c, pr).lk, 40 + 300 + 100 + 150, 'arv, mitte "300100150"');
});
t('E: hoolduskäikude arv ilma ujukomaveata', () => {
  assert.strictEqual(RC.calc({ ku: 30, hk: 0.1, rent: [], kl_rows: [] }, prices).visits, 3);
  assert.strictEqual(RC.calc({ ku: 2.5, hk: 4, rent: [], kl_rows: [] }, prices).visits, 10);
  assert.strictEqual(RC.calc({ ku: 1.5, hk: 1, rent: [], kl_rows: [] }, prices).visits, 2, 'alustatud kuu');
});
t('F: vanad pakkumised annavad sama summa (500 juhuslikku)', () => {
  let seedN = 7; const rnd = k => { seedN = (seedN * 16807) % 2147483647; return seedN % k; };
  const ids = ['mark', 'yms', 'tok', 'vil', 'foor', 'aku'];
  for (let i = 0; i < 500; i++) {
    const c = { ku: 1 + rnd(8), km: rnd(250), ph: rnd(12), dh: rnd(10), hk: rnd(6), hh: rnd(4), br: 1 + rnd(3), kk: [50, 60, 70, 80][rnd(4)], it: rnd(4), mk: rnd(20), lkp: !!rnd(2), koo: !!rnd(2),
      rent: Array.from({ length: rnd(6) }, () => ({ pid: ids[rnd(6)], q: 1 + rnd(20), m: 1 + rnd(6) })), kl_rows: [{ on: true, art: '1', q: 1 + rnd(5), u: 'tk', p: rnd(100) }, RC.row70901()] };
    const a = oldCalc(c, prices), b = RC.calc(c, prices);
    for (const k of ['rent', 'transport', 'labour', 'once', 'mk', 'lk', 'ext', 'tot']) near(b[k], a[k], `${k} #${i}`, 1e-6);
  }
});
t('G: alternatiivne lahendus', () => {
  const c = { ku: 3, km: 0, ph: 0, dh: 0, hk: 4, hh: 0, br: 2, kk: 70, it: 0, mk: 0, rent: [{ pid: 'foor', q: 1, m: 3 }], alt: { on: true, la: 'Eesõigusmärgid', rent: [{ pid: 'mark', q: 10, m: 3 }], hk: 2 }, kl_rows: [RC.row70901()] };
  near(RC.calc(c, prices).lk, 2700, 'foorid'); near(RC.calcAlt(c, prices).lk, 300, 'eesõigusmärgid'); assert.strictEqual(RC.calcAlt(c, prices).visits, 6);
});

// ---------- vaikimisi vahendid ----------
t('H: suggestRent / defaultsFor', () => {
  const cl = RC.suggestRent('Sulgemine ja ümbersõit', 5, 4, prices, { ymb: 17 });
  assert.ok(cl.every(r => r.m <= 5)); assert.strictEqual(cl.find(r => /Ümbersõidu suuna/.test(r.nm)).q, 12, '17 km → 6 ristmikku × 2');
  assert.ok(cl.some(r => r.m === 5 && /Töömaa/.test(r.nm)), 'sulgemiseta perioodi töömaa märgid'); assert.ok(cl.filter(r => r.pid === 'tok').every(r => r.m === 4));
  const fo = RC.suggestRent('Ajutised foorid', 3, 0, prices); assert.ok(fo.some(r => r.pid === 'foor') && fo.some(r => r.pid === 'ptah'));
  const old = prices.filter(p => p.id !== 'ptah'); assert.ok(RC.suggestRent('Ajutised foorid', 3, 0, old).some(r => r.pid === 'mark' && /686/.test(r.nm)), 'vanas hinnakirjas püsttähis → märk');
  assert.deepStrictEqual(RC.suggestLisa('Liiklusreguleerijad', prices).map(x => x.pid), ['reg']);
  assert.strictEqual(RC.defaultsFor('Sulgemine ja ümbersõit', { km: 205, sulg: 4, ku: 5 }).hk, 2); assert.strictEqual(RC.defaultsFor('Sulgemine ja ümbersõit', { km: 205, sulg: 4, ku: 5 }).et, 1);
  assert.strictEqual(RC.defaultsFor('Ajutised foorid', { km: 205 }).hk, 4, 'akude vahetus iga nädal');
  assert.strictEqual(RC.defaultsFor('Töömaa tähistus', { km: 30 }).hk, 4);
});

// ---------- päris päring: RH 318466 Kulli ja RH 318356 Uru ----------
// test/parsi-naidis.json = /api/parsi vastus (ilma tehisaruta) näidiskirjale + kululoend + eritingimused + seletuskiri
const fx = require(path.join(__dirname, 'parsi-naidis.json'));
const P2 = { lkp: 350, koo: 150, info: 180, too: 40, km: 0.9, mark: 8, yms: 25, tok: 6, ptah: 4, vil: 5, foor: 900, aku: 150, reg: 35, tma: 450, maj: 70, ptp: 28 };
const prices2 = seed.prices.map(p => Object.assign({}, p, { p: P2[p.id] || 0 }));
const ctx = { prices: prices2, set: seed.settings, today: '2026-12-07' };
const make = (rh, km) => { const i = fx.groups.findIndex(g => g.rh === rh); const o = RC.buildOffer(Object.assign({}, fx.groups[i], { kaugus: km }), fx.files.filter(f => f.kind !== 'muu' && f.guess === i), fx.text, ctx); o.nr = 'RPE-2026-00X'; const r = RC.calc(o, prices2); return { o, r, L: nb(RC.letterText(RC.letterHTML(o, r, ctx))) }; };

t('I: Kulli (318466) – sulgemine 4 kuud, ümbersõit 17 km, 205 km baasist', () => {
  const { o, r, L } = make('318466', 205);
  assert.strictEqual(o.la, 'Sulgemine ja ümbersõit'); assert.strictEqual(o.ku, 5); assert.strictEqual(o.sulg, 4); assert.strictEqual(o.ymb, 17);
  assert.deepStrictEqual([o.ph, o.dh, o.hk, o.hh, o.br, o.hb, o.et, o.it], [8, 6, 2, 2, 2, 1, 1, 2]);
  assert.ok(o.rent.some(x => /Jalakäijate/.test(x.nm)), 'jalakäijate ülepääs kogu ehituse vältel');
  // kululoend: põrkepiirded vaikimisi ei paku, tähispostid hinnakirjast, 70102 hind puudu
  const kl = Object.fromEntries(o.kl_rows.map(x => [x.art, x]));
  assert.ok(!kl['70401a'].on && !kl['70401b'].on && !kl['70405'].on); assert.strictEqual(kl['70501b'].p, 28); assert.ok(kl['70102'].on && !kl['70102'].p);
  // käsitsi: rent 1648; 13 sõitu × 410 km × 0,9 = 4797; (5,857×16 + 60) h × 40 = 6148,57; 860 → 13 453,57
  near(r.rent, 1648, 'rent'); near(r.transport, 4797, 'transport'); near(r.labour, 6148.57, 'töö', 0.01); near(r.lk, 13453.57, '70901', 0.01);
  assert.strictEqual(r.tot, 13453.57 + 56 + 588); near(r.ext, 1762.57, 'pikendus', 0.01); near(r.callout, 683.29, 'lisakäik', 0.01);
  assert.ok(/riigihanke 318466 „Riigimaantee 24180 Veelikse – Vana-Kariste km 7,193 asuv Kulli \(664\) silla ümberehitus“/.test(L));
  assert.ok(L.includes('silla sulgemine ja liikluse suunamine ümbersõidule (ca 17 km) kuni 4 kuud, ülejäänud ehitusajal töömaa tähistus; ehituse kestus kuni 5 kuud'));
  assert.ok(L.includes('70901\tAjutine liikluskorraldus (s.h. infotahvlid ja liikluskorraldusprojekt)\t1\tkogusumma\t13 453,57 €\t13 453,57 €'));
  assert.ok(L.includes('70401a\tÜhepoolne põrkepiire (sh üleminekudetailid) – N2W5\t\t\tei paku'));
  assert.ok(/70102\t[^\n]*\t—\t/.test(L), 'hinnata rida ei näita 0,00 €'); assert.ok(!/\t0,00 €/.test(L), '0,00 € ridu pole');
  assert.ok(L.includes('Kokku (km-ta)\t14 097,57 €') && L.includes('Käibemaks 24%\t3383,42 €') && L.includes('Kokku koos km-ga\t17 480,99 €'));
  assert.ok(L.includes('hooldus- ja kontrollkäigud 2 korda kuus (kokku 10)') && L.includes('ümberseadistus (1 kord)') && L.includes('infotahvlid 595a (2 tk)'));
  assert.ok(L.includes('Ümbersõit mööda teid nr 24181, 24172, 24182, pikkus ca 17 km'));
  assert.ok(L.includes('Rendi pikendamine 1762,57 € iga järgneva kuu eest (km-ta)') && L.includes('Lisakäik väljakutsel'));
  assert.ok(!/möödasõidutee \/ rajatise ehitab/.test(L), 'Kullil pole ajutist möödasõiduteed (teine hange samas kirjas)');
  assert.ok(L.includes('Pakkumine kehtib 30 päeva (kuni 06.01.2027)') && L.includes('Hinnapakkumise-tingimused.pdf') && /^Tere Lauri!/.test(L));
  assert.ok(!/Alternatiiv/.test(L));
  const w = RC.warnings(o, r, prices2).map(x => x.k); assert.ok(w.includes('kl') && w.includes('day') && w.includes('far'));
});
t('J: Uru (318356) – foorid 3 kuud + alternatiiv eesõigusmärgid, 140 km', () => {
  const { o, r, L } = make('318356', 140);
  assert.strictEqual(o.la, 'Ajutised foorid'); assert.strictEqual(o.ku, 3, 'uuem kiri: ehituse aeg 3 kuud'); assert.strictEqual(o.hk, 4); assert.strictEqual(o.hb, 1);
  assert.deepStrictEqual(o.kl_rows.map(x => x.art), ['70901'], 'kululoend kuulub Kullile');
  // käsitsi: rent 3708; 14 × 280 km × 0,9 = 3528; (4×16 + 32) h × 40 = 3840; 860 → 11 936
  near(r.rent, 3708, 'rent'); near(r.transport, 3528, 'transport'); near(r.labour, 3840, 'töö'); near(r.lk, 11936, '70901'); near(r.ext, 3044, 'pikendus');
  const v = o.variandid[0]; assert.ok(o.variandid.length === 1 && v.on && v.la === 'Eesõigusmärgid' && v.hk === 2 && !o.alt);
  near(RC.calcVariant(o, v, prices2).lk, 5914, 'variant'); // rent 558 + 8×280×0,9 + (4×10 + (5+3)×2 + 6)×40 + 860
  assert.ok(L.includes('vahelduv ühesuunaline liiklus ühel sõidurajal, juhitud ajutiste valgusfooridega; ehituse kestus kuni 3 kuud'));
  assert.ok(L.includes('Variant 1: Eesõigusmärgid\tvahelduv ühesuunaline liiklus ühel sõidurajal, reguleeritud eesõigusmärkidega') && L.includes('\t5914,00 €\t'), 'variantide tabel');
  assert.ok(L.includes('Ehituse ja rendi kestus kuni 3 kuud') && !/kuni 5 kuud/.test(L));
  assert.ok(L.includes('Ajutise möödasõidutee / rajatise ehitab ja hooldab peatöövõtja'));
  assert.ok(L.includes('Kokku (km-ta)\t11 936,00 €') && L.includes('Kokku koos km-ga\t14 800,64 €'));
  assert.ok(L.includes('ajutine foorikomplekt 1 kompl') && L.includes('hooldus- ja kontrollkäigud 4 korda kuus (kokku 12)'));
  const ei = o.ei.split('\n'); assert.strictEqual(ei.filter(x => /möödasõi/i.test(x)).length, 1, 'üks möödasõidutee välistus');
});
t('K: vana seadete „ei sisalda“ + ajutine rajatis → lisatakse välistus', () => {
  const i = fx.groups.findIndex(g => g.rh === '318356');
  const o = RC.buildOffer(fx.groups[i], [], fx.text, { prices: prices2, set: { ei_sisalda: 'Liikluse reguleerijad\nJalakäijate ajutine sild või rajatis' }, today: '2026-12-07' });
  assert.ok(/^Ajutise möödasõidutee \/ ajutise silla ehitus/.test(o.ei));
  assert.ok(/Sisesta kaugus baasist/.test(o.markus)); assert.strictEqual(o.hk, 4);
});

// ---------- tehisaru: JSON ja liitmine ----------
t('L: extractJson', () => {
  assert.deepStrictEqual(extractJson('Siin on vastus {märkus}:\n```json\n{"paringud":[{"rh":"318466","vahendid":[{"pid":"mark","q":2,}],}]}\n```'), { paringud: [{ rh: '318466', vahendid: [{ pid: 'mark', q: 2 }] }] });
  assert.deepStrictEqual(extractJson('[{"rh":"1"}]'), { paringud: [{ rh: '1' }] });
  assert.strictEqual(extractJson('{"paringud":[{"rh":"1","vahendid":[{"pid":"mark"'), null, 'katkenud vastus');
  assert.strictEqual(extractJson('{"paringud": [ {"rh": "1" ] }'), null, 'vigane – ei tagasta sisemist objekti');
});
t('M: mergeAi puhastab ja liidab', () => {
  const groups = [{ rh: '318356', ku: 5, la: 'Ajutised foorid', found: ['Ei leidnud: sulgemise kestus (kuud)'], sentences: [], links: [] }];
  mergeAi(groups, { paringud: [{ rh: 'RH 318356', ku: '3', la: 'Ajutised foorid', etapid: '1', infotahvlid: 2, liiklussagedus: '120', jalakaijad: 'true', ajutine_rajatis: true,
    vahendid: [{ pid: 'foor', q: '1', m: 6, nm: 'Foorid' }, { pid: 'xxx', q: 3, m: 3 }, { pid: 'mark', q: 0, m: 3 }, { pid: 'mark', q: '10,4', m: '2,5' }, { pid: 'reg', q: 3, m: 3 }],
    lisateenused: [{ pid: 'reg', q: '8' }, { pid: 'mark', q: 1 }], alternatiiv: { la: 'Eesõigusmärgid', vahendid: [{ pid: 'mark', q: 10, m: 3 }] },
    kululoend_read: [{ art: 70901, pakume: 'true' }, { art: '70401', pakume: false }], olulised: 'üks punkt', eeldused: ['A'], ei_sisalda: ['B'] }] }, prices);
  const g = groups[0], a = g.ai;
  assert.strictEqual(g.ku, 3); assert.deepStrictEqual(a.vahendid, [{ pid: 'foor', q: 1, m: 3, nm: 'Foorid' }, { pid: 'mark', q: 10, m: 2.5, nm: '' }], 'tundmatu pid, kogus 0 ja lisateenus rendis välja; m ≤ ku');
  assert.deepStrictEqual(a.lisateenused, [{ pid: 'reg', q: 8, nm: '' }]); assert.strictEqual(a.alternatiiv.la, 'Eesõigusmärgid');
  assert.strictEqual(a.etapid, 1); assert.strictEqual(a.liiklussagedus, 120); assert.strictEqual(a.jalakaijad, true); assert.deepStrictEqual(a.olulised, ['üks punkt']);
  assert.deepStrictEqual(a.kululoend_read.map(x => [x.art, x.pakume]), [['70901', true], ['70401', false]]);
  // tehisaru tulemus pakkumisse
  const o = RC.buildOffer(g, [], '', ctx);
  assert.strictEqual(o.rent.length, 2); assert.strictEqual(o.lisa[0].pid, 'reg'); assert.strictEqual(o.et, 1); assert.strictEqual(o.variandid[0].la, 'Eesõigusmärgid');
  assert.ok(/\nA$/.test(o.ee) && /\nB$/.test(o.ei)); assert.ok(/Liiklussagedus ca 120/.test(o.markus));
});
t('O: sulgemine – foorid ja kululoendi ridade topelt lisateenused eemaldatakse, töömaa märgid ülejäänud ajaks', () => {
  const o = { la: 'Sulgemine ja ümbersõit', ku: 5, sulg: 4, rent: [{ pid: 'tok', q: 12, m: 4 }, { pid: 'foor', q: 1, m: 4 }, { pid: 'ptah', q: 4, m: 4, nm: 'Püsttähised' }, { pid: 'mark', q: 20, m: 6 }],
    lisa: [{ pid: 'ptp', q: 23, nm: 'Kollased tähispostid (70500a, 70501b)' }, { pid: 'reg', q: 8, nm: 'Reguleerija' }],
    kl_rows: [{ on: true, art: '70501b', nm: 'Tähispost – kollane, muldesse' }, RC.row70901()] };
  const notes = RC.tidyOffer(o, prices);
  assert.ok(!o.rent.some(r => r.pid === 'foor'), 'foor eemaldatud');
  assert.strictEqual(o.rent.find(r => r.pid === 'ptah').m, 1, 'püsttähised ainult avatud perioodil');
  assert.strictEqual(o.rent.find(r => r.pid === 'mark').m, 5, 'rent ei ületa ehituse kestust');
  assert.deepStrictEqual(o.lisa.map(l => l.pid), ['reg'], 'tähispostid on kululoendis, mitte lisateenus');
  assert.ok(notes.length >= 2 && notes.some(n => /foorid/.test(n)));
  // kululoendi rida saab hinnakirja hinna ka hiljem (p puudub)
  const pr = prices.map(p => p.id === 'ptp' ? Object.assign({}, p, { p: 18, vt: 'tähispost' }) : p);
  const r = RC.calc({ kl_rows: [{ on: true, art: '70501b', nm: 'Tähispost – kollane, muldesse', q: 21, u: 'tk', p: 0 }] }, pr);
  assert.strictEqual(r.rows[0].s, 378);
});
t('N: buildContent saadab kõik failid tehisarule (PDF, pilt, tekst) ja ütleb, mis jäi välja', () => {
  const png = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n'), Buffer.alloc(100)]);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page>>endobj\n%%EOF');
  const r = buildContent({ text: 'kiri', prices, files: [
    { name: 'skeem.pdf', aiBuf: pdf }, { name: 'foto.PNG', aiBuf: png }, { name: 'suur.jpg', aiBuf: Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(4e6)]) },
    { name: 'eritingimused.docx', aiBuf: Buffer.from('PK'), doc: { text: 'Sulgemine 4 kuud' } }, { name: 'joonis.dwg', aiBuf: Buffer.from('AC1032') }] });
  const how = Object.fromEntries(r.files.map(f => [f.nimi, f.kuidas]));
  assert.deepStrictEqual(how, { 'skeem.pdf': 'PDF dokumendina', 'foto.PNG': 'pildina', 'suur.jpg': 'ei saadetud', 'eritingimused.docx': 'tekstina', 'joonis.dwg': 'ei saadetud' });
  assert.ok(/DXF- või PDF-koopia/.test(r.files[4].pohjus) && /3.75 MB/.test(r.files[2].pohjus));
  assert.strictEqual(r.content.filter(c => c.type === 'document').length, 1); assert.strictEqual(r.content.filter(c => c.type === 'image')[0].source.media_type, 'image/png');
  assert.ok(r.content.some(c => c.type === 'text' && /LISATEENUSTE ID-D.*"reg"/.test(c.text)));
});

t('Dokumendi märginõuded, lugemata joonis ja rendikoguste kontroll jäävad mustandile', () => {
  const { analyseDoc } = require('../lib/parse');
  const doc = analyseDoc('3.8 Liikluskorraldus\nProjektiga tuleb paigaldada kaks tekstilist liiklusmärki 641. Kile RA2 ja materjal alumiinium.\nTähispostid koguses 21tk. Töövõtja peab tagama jalakäijate ülepääsu kogu ehituse vältel.');
  assert.strictEqual(doc.margid[0].code, '641');
  assert.strictEqual(doc.margid[0].count, 2);
  assert.match(doc.margid[0].spec, /RA2/);
  assert.strictEqual(doc.tahisposte, 21);
  const c = RC.buildOffer({ nm: 'Näidisobjekt', ku: 5, sulg: 4, la: 'Sulgemine ja ümbersõit' }, [
    { name: 'Seletuskiri.pdf', kind: 'doc', doc },
    { name: 'Asendiplaan.dwg', kind: 'muu', note: 'Salvesta DXF-ina.' }
  ], 'Näidispäring', { prices, set: seed.settings });
  assert.match(c.allikas.dokumendid[0].faktid.join(' '), /kogu ehituse vältel/);
  assert.strictEqual(c.allikas.dokumendid[1].info, 'Salvesta DXF-ina.');
  assert.ok(RC.warnings(c, RC.calc(c, prices), prices).some(w => w.k === 'skeem'));
  c.margidKontrollitud = true;
  assert.ok(!RC.warnings(c, RC.calc(c, prices), prices).some(w => w.k === 'skeem'));
});
t('Saatmise kontroll leiab puuduva kataloogihinna ja nulliga üle kirjutatud rendihinna', () => {
  const c = Object.assign(RC.blankOffer(), {
    km: 10,
    rent: [{ pid: 'mark', q: 4, m: 2, nm: 'Töömaa märgid', hind: 0 }],
    allikas: { rendiallikas: 'margiloend' }
  });
  const partial = prices.filter(p => p.id !== 'too');
  const checks = RC.draftChecks(c, RC.calc(c, partial), partial);
  assert.match(checks.find(w => w.k === 'price').t, /Töötund.*Töömaa märgid/);
  assert.ok(checks.some(w => w.k === 'skeem'));
  c.kl_rows[0].on = false;
  assert.ok(!RC.draftChecks(c, RC.calc(c, partial), partial).some(w => w.k === 'price' || w.k === 'skeem'));
});
t('C2: kululoendi rida – teadlik 0 € ei võta hinnakirjast (p0)', () => {
  const pr = prices.concat([{ id: 'pm', nm: 'Püsimärk', k: 'tk', p: 95 }]);
  const c = { ku: 1, km: 0, ph: 0, dh: 0, hk: 0, br: 1, kk: 70, it: 0, mk: 0, rent: [], kl_rows: [
    { on: true, art: '70107', q: 4, u: 'tk', p: 0, pid: 'pm' }, { on: true, art: '70107', q: 4, u: 'tk', p: 0, pid: 'pm', p0: true }] };
  const r = RC.calc(c, pr);
  assert.strictEqual(r.rows[0].pp, 95, 'hind puudub → hinnakiri');
  assert.strictEqual(r.rows[1].pp, 0, 'käsitsi 0 jääb 0'); assert.ok(!r.rows[1].zero, 'teadlik 0 ei ole hoiatus');
});
console.log(`Pakkumise testid OK (${n})`);
