'use strict';
// Hanke ülevaade: .xls lugemine, liigitus, hooldusklasside sagedus ja mahud, PDF.
// Käivita: node test/hange.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { writeZip } = require('../lib/zip');
const { xlsText, readXls } = require('../lib/xls');
const H = require('../lib/hange');
const { pdfText } = require('../lib/pdf');

let n = 0; const t = (name, fn) => { fn(); n++; };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const docx = lines => writeZip(new Map([['word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map(l => `<w:p><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`]]));

// Lühendatud näide avalikust hankest (Rapla valla haljasalade hooldus 2027–2029, tehniline kirjeldus ja leping)
const TK = [
  'TEHNILINE KIRJELDUS', 'Riigihanke nimetus: Rapla valla haljasalade hooldus 2027-2029',
  'Osa 1 Rapla linna piirkond', 'Osa 2 Raikküla, Lipa, Purku, Kabala, Kuusiku piirkond',
  'Hooldusperiood kestab igal aastal 1. maist kuni 31. oktoobrini (osa 1 puhul toimub puulehtede koristamine kuni 15. novembrini).',
  'II hooldusklassi alad on ära toodud haljasalade hoolduse kaardil sinise värviga, need alad on näiteks mänguväljakute ümbrused ning nendel aladel tuleb tagada:',
  'muru kõrgus on maksimaalset kuni 10 cm maapinnast. Nõude täitmiseks tuleb niitmist teostada eelduslikult iga 7-12 päeva tagant, sõltuvalt muru kõrgusest.',
  'III hooldusklassi alad on vähemkasutatavad alad ning nendel aladel tuleb tagada:',
  'rohu kõrgus maksimaalselt kuni 25 cm maapinnast. Nõude täitmiseks tuleb niitmist teostada eelduslikult vähemalt üks kord kuus.',
  'IV hooldusklassi alad on parkmetsad ning nendel aladel tuleb tagada:',
  'niitmine kaks korda hooajal (üldjuhul esimene niitmine perioodil 10.-23. juuni teine niitmine perioodil 15.-31. august) vältimaks alade võsastumist.',
  'Kõnni- ja kergliiklusteedel on lubatud sõita maksimaalselt 3,5 tonnise masinaga.',
  'Keemiliste taimekaitsevahendite (herbitsiidide) kasutamine avalike alade hoolduses on keelatud.',
  'Maapinnast kuni 3 meetri kõrgusel asuvad puude kuivanud ja ohtlikud oksad tuleb eemaldada viivitamata, kuid hiljemalt 24 tunni jooksul pärast nende avastamist.',
  'Kõik hooldustööde käigus tekkinud jäätmed ja praht tuleb samal tööpäeval alalt eemaldada.',
  'Töövõtja peab pidama elektroonilist hoolduspäevikut jooksvalt iga hanke osa kohta eraldi.',
  'Pakkuja peab olema teostanud viimase 36 kalendrikuu jooksul (2024-2026) sarnaste ning samamahuliste haljasalade hoolduslepinguid vähemalt 2 lepingu raames.',
  'omama kehtivat tsiviilvastutuskindlustuse lepingut, kindlustusjuhtumi hüvitispiir vähemalt 100 000 euro ulatuses iga kindlustusjuhtumi kohta.',
  'punktide 10.1.3 ja 10.1.4 alusel lõpetatud lepingu korral hüvitab Töövõtja Tellijale tekitatud tõendatud kahju ning tasub leppetrahvi 15% täitmata lepinguosa maksumusest.',
];
const ESPD = `<?xml version="1.0"?><QualificationApplicationRequest xmlns:cac="c" xmlns:cbc="b">urn:oasis:names:specification:ubl
<cac:TenderingCriterion><cbc:CriterionTypeCode>CRITERION.EXCLUSION.CONVICTIONS.CORRUPTION</cbc:CriterionTypeCode><cbc:Name>Korruptsioon</cbc:Name><cbc:Description>Kas ettevõtja on süüdi mõistetud korruptsioonis?</cbc:Description></cac:TenderingCriterion>
<cac:TenderingCriterion><cbc:CriterionTypeCode>CRITERION.SELECTION.TECHNICAL_PROFESSIONAL_ABILITY.REFERENCES.SERVICES_CONTRACTS</cbc:CriterionTypeCode><cbc:Name>Teenuslepingute puhul: täpsustatud liiki teenuste osutamine</cbc:Name><cbc:Description>Pakkuja esitab kolme viimase aasta jooksul täidetud sarnaste haljasalade hooldustööde nimekirja &amp; kontaktandmed.</cbc:Description></cac:TenderingCriterion></QualificationApplicationRequest>`;

const files = [{ name: 'TEHNILINE KIRJELDUS.docx', buf: docx(TK) }, { name: 'hankepass.xml', buf: Buffer.from(ESPD) },
  { name: 'lisa 1 - Osa 2_pakkumuse tabel.xls', buf: fs.readFileSync(path.join(__dirname, 'hange', 'lisa 1 - Osa 2_pakkumuse tabel.xls')) }];

t('xls: BIFF8 lehed, tekst, numbrid, valemi tulemus, täpitähed', () => {
  const sh = readXls(files[2].buf);
  assert.deepStrictEqual(sh.map(s => s.name), ['Osa 2', 'Asulad']);
  const tx = xlsText(files[2].buf);
  assert.ok(tx.includes('Hoolusklass II | 182830'), tx);
  assert.ok(tx.includes('Õismäe ü | 1.5 | 0.25 | -3'), 'RK arvud ja täpitähed');
  assert.throws(() => readXls(Buffer.from('PK\x03\x04 pole xls')), /Ei ole \.xls/);
});

t('ESPD: ainult kvalifitseerimistingimused, mitte kõrvaldamise alused', () => {
  const s = H.espdText(Buffer.from(ESPD));
  assert.ok(/täpsustatud liiki teenuste osutamine/.test(s) && /& kontaktandmed/.test(s));
  assert.ok(/Kõrvaldamise alused \(standardsed, 1\): Korruptsioon/.test(s), s);
});

const MAIL = `Saatja: Hando H | RPE Liikluskorraldus OÜ <hando@rpe.ee>\nSaatmisaeg: 07 December 2026 21:23\nTeema: Riigihanke nimetus: Rapla valla haljasalade hooldus 2027-2029\n\nTere\n\nPalun too mulle kõik kohustused välja, kõik tähtsamad asjad mida pean teadma ja mis masinaid vaja jne.\n\nhttps://riigihanked.riik.ee/rhr-web/#/procurement/11121684/general-info\n\nParimate soovidega,\nHando\nHinnapakkumise tingimused leitavad siit`;
const docs = H.readDocs(files.concat([{ name: 'pakett.zip', buf: writeZip(new Map([['sees/leping.txt', Buffer.from('Tellija tasub e-arve alusel neljateistkümne (14) kalendripäeva jooksul arvates e-arve kättesaamisest.')]])) }]));
const S = H.summarize({ paring: MAIL, info: { nimi: 'Rapla valla haljasalade hooldus 2027-2029', hankija: 'Rapla Varahaldus', viitenumber: '318326', tahtaeg: '2027-01-13T10:00:00+02:00', maksumus: 500000 }, docs });

t('liigitus: riskid, kvalifikatsioon, tehnika, tähtajad, ZIP-i sees olev fail', () => {
  assert.ok(docs.some(d => d.name === 'leping.txt'), 'ZIP lahti');
  assert.ok(S.riskid.some(s => /leppetrahvi 15%/.test(s.t)));
  assert.ok(S.kvalifikatsioon.some(s => /samamahuliste/.test(s.t)));
  assert.ok(S.tehnika.some(s => /3,5 tonnise masinaga/.test(s.t)));
  assert.ok(S.tahtajad.some(s => /24 tunni jooksul/.test(s.t)) || Object.values(S.kohustused).flat().some(s => /24 tunni/.test(s.t)));
  assert.ok(Object.values(S.kohustused).flat().some(s => /herbitsiidide/.test(s.t)), 'keeld kohustustes');
  assert.ok(S.kusimused.some(q => /samamahulised/.test(q)), 'küsimus samamahulisuse kohta');
  assert.deepStrictEqual(S.osad.slice(0, 2), ['Osa 1 Rapla linna piirkond', 'Osa 2 Raikküla, Lipa, Purku, Kabala, Kuusiku piirkond']);
});

t('hooaeg, hooldusklasside sagedus, mahud ja niitmise hinnang', () => {
  assert.strictEqual(S.hooaegPaevi, 184);
  assert.deepStrictEqual(Object.fromEntries(Object.entries(S.sagedusKlass).map(([k, v]) => [k, v.n])), { II: 18, III: 6, IV: 2 });
  assert.deepStrictEqual(S.mahud.klassid.map(k => [k.osa, k.II, k.III, k.IV]), [['Osa 2', 182830, 28310, 98824]]);
  const e = S.hinnang[0];
  assert.strictEqual(e.m2, 182830 * 18 + 28310 * 6 + 98824 * 2);
  assert.ok(e.niidukid >= 1 && e.h > 500, JSON.stringify(e));
});

t('PDF: loetav, sisaldab jaotisi ja täpitähti', () => {
  const buf = H.hangePdf(Object.assign({}, S, { info: Object.assign({}, S.info, { link: 'https://riigihanked.riik.ee/rhr-web/#/procurement/11121684/general-info' }) }));
  assert.strictEqual(buf.slice(0, 5).toString(), '%PDF-');
  const tx = pdfText(buf);
  for (const s of ['HANKE ÜLEVAADE', 'Rapla valla haljasalade hooldus', 'Referentsid ja kvalifikatsioon', 'niita hooajas', 'Suurimad riskid', 'Küsi hankijalt', 'leppetrahvi 15%']) assert.ok(tx.includes(s), 'PDF-is puudub: ' + s);
});

t('Excel: 5 lehte nagu näidisel, kollased sisestuslahtrid, valemid ja viited lehtede vahel', () => {
  const { hangeExcel, years } = require('../lib/hange-excel');
  const { readXlsx } = require('../lib/office');
  assert.strictEqual(years(S), 3, '2027-2029 → 3 aastat');
  const buf = hangeExcel(S);
  const sh = readXlsx(buf);
  assert.deepStrictEqual(sh.map(x => x.name), ['Lühidalt', 'Kokkuvõte', 'Kohustused', 'Pindalad ja masinad', 'Hinna arvutus']);
  const flat = x => x.rows.map(r => Object.values(r.cells).join(' | ')).join('\n');
  const F = x => x.rows.flatMap(r => Object.values(r.f || {}));
  assert.ok(/Päring \| Palun too mulle kõik kohustused välja/.test(flat(sh[0])), flat(sh[0]).slice(0, 400));
  assert.ok(/3\. Masinad osade kaupa/.test(flat(sh[0])) && /rider\/frontniidukit? \(≤ 3,5 t\)/.test(flat(sh[0])), 'masinad osade kaupa');
  assert.ok(/EURO SUMMAT EI OLE KIRJAS/.test(flat(sh[0])), 'referentsi summa');
  assert.ok(/Suurimad riskid/.test(flat(sh[1])) && /leppetrahvi 15%/.test(flat(sh[1])));
  assert.ok(/Herbitsiidid \| [^\n]*keelatud\. \| TK \| Umbrohi ainult mehaaniliselt/.test(flat(sh[2])), flat(sh[2]));
  assert.ok(/Osa 2 Raikküla[^|]*\| 182830 \| 28310 \| 98824/.test(flat(sh[3])), flat(sh[3]));
  assert.ok(F(sh[0]).some(x => /'Pindalad ja masinad'!\$B\$\d+/.test(x)), 'Lühidalt kordi viitavad eeldustele');
  assert.ok(F(sh[4]).some(x => /'Pindalad ja masinad'!\$B\$\d+/.test(x)), 'Hinna arvutus viitab eeldustele');
  if (process.env.HANGE_XLSX) fs.writeFileSync(process.env.HANGE_XLSX, buf);
});

t('Excel tehisaru tekstidega (põhiandmed, kohustused 4 veerus, masinad, referentsid) ja PDF', () => {
  const { hangeExcel } = require('../lib/hange-excel');
  const { readXlsx } = require('../lib/office');
  const ai = { ok: true, kokkuvote: 'Rapla valla haljasalade hooldus 4 osas.', pohiandmed: [['Hankija', 'Rapla Varahaldus'], ['Hindamine', '100% hind']], esitada: [['Referentsid', '2 lepingut 2024–2026']],
    riskid: ['⚠ Leppetrahv 15%'], kohustused: [{ grupp: 'Niitmine', teema: 'II hooldusklass', noue: 'Muru max 10 cm', allikas: 'TK 1.6', tahendus: '≈ 18 korda' }],
    sagedus: [['II hooldusklass', 'iga 7–12 p → 18×']], tehnika_osad: [['Osa 2 (31 ha)', '2 riderit']], tehnikaR: [['Niidukid', '≤ 3,5 t']], tehnika: ['Niidukid: ≤ 3,5 t'], referentsid: [['Summa', 'Ei ole kirjas']], kusimused: ['Kas samamahuline = m²?'], kvalifikatsioon: ['Summa: Ei ole kirjas'] };
  const S2 = Object.assign({}, S, { ai });
  const sh = readXlsx(hangeExcel(S2));
  const flat = x => x.rows.map(r => Object.values(r.cells).join(' | ')).join('\n');
  assert.ok(/II hooldusklass \| Muru max 10 cm \| TK 1\.6 \| ≈ 18 korda/.test(flat(sh[2])));
  assert.ok(/Osa 2 \(31 ha\) \| 2 riderit/.test(flat(sh[0])) && /Summa \| Ei ole kirjas/.test(flat(sh[0])));
  assert.ok(/Hindamine \| 100% hind/.test(flat(sh[1])) && /Kas samamahuline = m²\?/.test(flat(sh[1])));
  assert.ok(pdfText(H.hangePdf(S2)).includes('Kokkuvõte (tehisaru)'));
});

t('kirjast: ülevaate soov ja registri link; päring ja teema', () => {
  const o = H.overviewRequest(MAIL);
  assert.deepStrictEqual(o, { link: 'https://riigihanked.riik.ee/rhr-web/#/procurement/11121684/general-info', id: '11121684' });
  assert.strictEqual(H.overviewRequest('Palun hinnapakkumist. https://riigihanked.riik.ee/rhr-web/#/procurement/11121684/general-info'), null, 'tavaline hinnapäring');
  assert.strictEqual(H.requestOf(MAIL), 'Palun too mulle kõik kohustused välja, kõik tähtsamad asjad mida pean teadma ja mis masinaid vaja jne.');
  assert.strictEqual(S.teema, 'Rapla valla haljasalade hooldus 2027-2029');
});

t('ülevaate mudel (ekraan/tekst): niitmine ja mitte-niitmise hange', () => {
  const V = require('../lib/hange-view');
  const M = V.build(S);
  const ids = M.sektsioonid.map(x => x.id);
  for (const k of ['pohi', 'mahud', 'tehnika', 'kohustused', 'riskid']) assert.ok(ids.includes(k), 'puudub sektsioon ' + k);
  assert.strictEqual(M.liik, 'Haljasalade hooldus');
  assert.ok(V.toText(M).includes('KOHUSTUSED') && V.toText(M).includes('herbitsiid'));
  // teehooldus / ehitus: sama ülesehitus, ilma niitmiseta
  const rd = docx(['TEHNILINE KIRJELDUS', 'Riigihanke nimetus: Tallinna Peterburi tee remont ja liikluskorraldus', 'Töövõtja peab ehitama asfaltbetoonkatte 4 200 m² ulatuses ning paigaldama 36 liiklusmärki.',
    'Tööde valmimise tähtaeg on 30. september 2027. Garantii on 24 kuud alates üleandmisest.', 'Töövõtja peab tagama ajutise liikluskorralduse vastavalt kooskõlastatud skeemile ning hoidma ümbersõidumärgid nähtavad.',
    'Materjalid peavad vastama standardile EVS-EN 13108. Leppetrahv on 0,2% päevas lepingu maksumusest.', 'Pakkuja peab olema teostanud viimase 3 aasta jooksul vähemalt 2 sarnast teetööd.']);
  const S3 = H.summarize({ info: { nimi: 'Tallinna Peterburi tee remont', hankija: 'Tallinna Transpordiamet', maksumus: 350000 }, docs: H.readDocs([{ name: 'Tehniline kirjeldus.docx', buf: rd }]) });
  const M3 = V.build(S3);
  const g = (M3.sektsioonid.find(x => x.id === 'kohustused') || { groups: [] }).groups.map(x => x.g);
  assert.ok(g.includes('Maksmine ja garantii') && g.includes('Materjalid ja kvaliteet'), 'üldised rühmad: ' + g);
  assert.ok(!M3.sektsioonid.some(x => x.id === 'sagedus' && /hooldusklass/.test(JSON.stringify(x))));
  assert.ok(V.toText(M3).includes('Garantii'));
  assert.ok(pdfText(H.hangePdf(S3)).includes('Kohustused'));
  const { hangeExcel } = require('../lib/hange-excel');
  S3.ai = { ok: true, pealkiri: 'Peterburi tee remont', mahud: [['Asfaltkate', '4 200 m²'], ['Liiklusmärgid', '36 tk']], tahtajad: [['Valmimine', '30.09.2027']], hinnastamine: [['Asfaltkate (m²)', 'km-ta'], ['Liiklusmärgid (tk)', '']], pohiandmed: [['Hankija', 'Tallinna Transpordiamet']], esitada: [], riskid: [], sagedus: [], tehnika: [['Freespink', 'vana kate']], tehnika_osad: [], referentsid: [], kohustused: [], kusimused: [], osad: [], eeldused: {}, hind: {}, flags: [] };
  const xb = hangeExcel(S3); assert.ok(xb.length > 3000);
  const M4 = V.build(S3);
  assert.ok(M4.sektsioonid.find(x => x.id === 'mahud').kv.some(r => r[0] === 'Asfaltkate'));
  assert.ok(M4.sektsioonid.find(x => x.id === 'hinnastamine'));
});

t('üldised väljavõtjad päris hankelausetega: hinda sisse kuuluv, suhtelised tähtajad, mahud jutust, mittesiduvus; Excel mitte-niitmise hankele', () => {
  const tk = docx(['TEHNILINE KIRJELDUS', 'Hanke ese ja eesmärk', 'Töö maksumuse sisse kuulub töötajate, materjalide ja mehhanismide transport ja/või rent.',
    'Pakkuja korraldab omal kulul kõigi ajutiste liikluskorraldusvahendite hankimise ja paigaldamise.', 'Tööde teostamise tähtaeg on 4 kuud alates hankelepingu sõlmimisest.',
    'Pakkuja aegsasti (vähemalt 7 tööpäeva ette) informeerib Hankijat liikluskorralduse muudatusest.', 'Pakkuja annab töödele vähemalt 24-kuulise garantii.',
    'Narva linna liikluskorraldusvahendite mahuks hooldusperioodi alguses on umbes 4 950 liiklusmärki ja 3 414 meetrit jalakäijate torupiirdeid.',
    'Projektis numbrilisel kujul esitatud tööde või materjalide mahud on ainult abimaterjaliks Pakkujale.', 'Pakkuja peab kontrollima esitatud mahtusid ning pakkumuse hind on kindel.']);
  const S5 = H.summarize({ info: { nimi: 'Asfalteerimine ja liikluskorraldus', maksumus: 120000 }, docs: H.readDocs([{ name: 'Lisa 1 Tehniline kirjeldus.docx', buf: tk }]) });
  assert.ok(S5.hindaSisse.length >= 2, 'hinda sisse: ' + S5.hindaSisse.length);
  assert.ok(S5.tahtajadRel.some(s => /4 kuud/.test(s.t)) && S5.tahtajadRel.some(s => /7 tööpäeva/.test(s.t)) && S5.tahtajadRel.some(s => /24-kuulise/.test(s.t)), 'suhtelised tähtajad');
  assert.ok(S5.mahudTekst.some(s => /4 950 liiklusmärki/.test(s.t)), 'mahud jutust');
  assert.ok(S5.mittesiduv.length >= 1, 'mittesiduv');
  const { readXlsx } = require('../lib/office');
  const sh = readXlsx(require('../lib/hange-excel').hangeExcel(S5));
  assert.deepStrictEqual(sh.map(x => x.name), ['Lühidalt', 'Kokkuvõte', 'Kohustused', 'Mahud ja tehnika', 'Hinnaread']);
  const txt = JSON.stringify(sh);
  assert.ok(/Hinna sisse kuuluv/.test(txt) && /4 950 liiklusmärki/.test(txt) && /abimaterjaliks/.test(txt));
  const V = require('../lib/hange-view'); const M = V.build(S5);
  assert.ok(M.sektsioonid.some(x => x.id === 'hinda_sisse') && M.sektsioonid.find(x => x.id === 'riskid').items.some(i => /Mahud ei pruugi/.test(i.t)));
});

if (process.env.HANGE_PDF) fs.writeFileSync(process.env.HANGE_PDF, H.hangePdf(S));
console.log(`hange: ${n} kontrolli OK`);
