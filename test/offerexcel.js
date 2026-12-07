'use strict';
// Pakkumine RPE Exceli hinnapakkumise põhjal: mõlemad kujud, summad klapivad kululoendiga
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const RC = require('../public/calc.js');
const seed = require('../seed.js');
const { offerQuoteItems, offerExcel } = require('../lib/offer-excel');
const { readZip } = require('../lib/zip');

const prices = seed.prices.map(p => Object.assign({}, p, { p: p.p || ({ lkp: 350, koo: 120, info: 95, too: 38.5, km: 1.15 }[p.id] ?? 7.25) }));
const o = Object.assign(RC.blankOffer(), {
  nr: 'RPE-2026-007', nm: 'Uru silla remont', rh: '318356', kl: 'INF Infra OÜ', ki: 'Lauri Lodjak', email: 'lauri@inf.ee', regkood: '12345678',
  km: 121, ku: 5, mk: 7, it: 2, et: 1,
  rent: [{ pid: prices.find(p => p.k === 'kuu').id, nm: 'Töömaa märgid', q: 6, m: 5 }, { pid: prices.find(p => p.k === 'kuu').id, nm: 'Vilkurid', q: 4, m: 5, hind: 6.5 }],
  lisa: [{ pid: 'too', nm: 'Reguleerija', q: 8 }]
});
const r = RC.calc(o, prices);
const sum = it => Math.round(it.reduce((t, i) => t + Math.round(i.kogus * i.hind * 100) / 100, 0) * 100) / 100;

const kl = offerQuoteItems(o, prices, { read: 'kl', date: new Date(2026, 11, 7) });
assert.strictEqual(kl.items.length, 1);
assert.strictEqual(kl.items[0].kood, '70901');
assert.strictEqual(sum(kl.items), r.tot, 'kululoendi read = pakkumise summa');
assert.strictEqual(kl.meta.kuupaev, '07.12.2026');
assert.strictEqual(kl.meta.objekt, 'Uru silla remont (RH 318356)');
assert.strictEqual(kl.meta.kontakt, 'Lauri Lodjak');

const ex = offerQuoteItems(o, prices, { read: 'lahti' });
assert.ok(ex.items.length >= 7, 'vahendid, projekt, kooskõlastus, tahvlid, lisateenus, töö, transport');
assert.strictEqual(sum(ex.items), r.tot, 'lahti kirjutatud read = pakkumise summa (riskivaru ridades sees)');
assert.ok(ex.items.some(i => /Vilkurid – rent 5 kuud/.test(i.teenus) && i.hind === Math.round(6.5 * 5 * 1.07 * 100) / 100), 'oma hind × kuud × riskivaru');
assert.ok(!ex.items.some(i => /riskivaru|juurdehind/i.test(i.teenus)), 'riskivaru eraldi real ei näidata');

// Ka käsitsi lisatud kululoendi rida tuleb kaasa
const o2 = Object.assign({}, o, { kl_rows: [...o.kl_rows, { on: true, art: '70905', nm: 'Liiklusreguleerija', q: 10, u: 'h', p: 32 }, { on: false, art: '70906', nm: 'Ei paku', q: 1, u: 'tk', p: 5 }] });
const ex2 = offerQuoteItems(o2, prices, { read: 'lahti' });
assert.ok(ex2.items.some(i => i.kood === '70905' && i.kogus === 10 && i.hind === 32));
assert.ok(!ex2.items.some(i => i.kood === '70906'));

// Exceli fail: põhi täidetud, päis ja read paigas
const tpl = fs.readFileSync(path.join(__dirname, '..', 'templates', 'hinnapakkumine.xlsx'));
const buf = offerExcel(tpl, o, prices, { read: 'lahti', km: 24 });
const z = readZip(buf);
const sheet = z.get('xl/worksheets/sheet1.xml').toString('utf8');
const strings = (z.get('xl/sharedStrings.xml') || Buffer.from('')).toString('utf8');
const all = sheet + strings;
for (const t of ['Hinnapakkumine nr. RPE-2026-007', 'INF Infra OÜ', '12345678', 'OBJEKT: Uru silla remont (RH 318356)', 'Vilkurid – rent 5 kuud']) assert.ok(all.includes(t), 'Excelis puudub: ' + t);
assert.ok(z.get('xl/media/image1.jpg') || [...z.keys()].some(k => k.startsWith('xl/media/')), 'logo ja ikoonid alles');
assert.ok(/<pageSetUpPr fitToPage="1"\/>/.test(sheet) && /fitToWidth="1" fitToHeight="0"/.test(sheet), 'üks leht laiuselt');
assert.throws(() => offerExcel(tpl, Object.assign({}, o, { kl_rows: [] }), prices), /pole ühtegi/);
console.log('offerexcel: 14 kontrolli OK');
