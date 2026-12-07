'use strict';
// Lihtne test: e-kirja lahtilugemine näidiskirjast
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analyse } = require('../lib/parse');
const g = analyse(fs.readFileSync(path.join(__dirname, 'naidis-kiri.txt'), 'utf8'));
assert.strictEqual(g.length, 2, 'kaks hanget');
const kulli = g.find(x => x.rh === '318466'), uru = g.find(x => x.rh === '318356');
assert.ok(/Kulli \(664\)/.test(kulli.nm));
assert.strictEqual(kulli.dl, '2026-12-16');
assert.strictEqual(kulli.ku, 5);
assert.strictEqual(kulli.ki, 'Lauri Lodjak');
assert.strictEqual(uru.ku, 3, 'uuem kiri täpsustab ehitusaja');
assert.strictEqual(uru.la, 'Ajutised foorid');
assert.strictEqual(uru.dl, '2026-12-14');
// E-kirja variandid (Outlook eesti keeles, Gmail, edastatud, mitu hanget ühes kirjas, eri kuupäevavormid)
const M = f => analyse(fs.readFileSync(path.join(__dirname, 'mails', f), 'utf8'), { now: new Date(2026, 11, 7) });
assert.strictEqual(M('dl_kuni.txt')[0].dl, '2026-12-16', 'kuni 16.12 (ehituse algus ei ole tähtaeg)');
assert.strictEqual(M('dl_short.txt')[0].dl, '2026-12-16', 'kuni 16.12.26 vahemiku järel');
assert.strictEqual(M('dl_short.txt')[0].rh, '318466', 'RHR 318466');
assert.strictEqual(M('dl_kuni.txt')[0].ki, 'Jaan Tamm', 'Lugupidamisega, nimi samal real');
assert.strictEqual(M('gmail.txt')[0].ki, 'Lauri Lodjak', 'Gmaili kirjavahetus');
assert.strictEqual(M('outlook_et.txt')[0].kl, 'Nordecon AS');
const q = M('quotes.txt'); assert.strictEqual(q.length, 2, 'kaks hanget ühes kirjas');
assert.strictEqual(q.find(x => x.rh === '318356').nm, 'Uru silla ja selle pealesõitude remont');
assert.strictEqual(require('../lib/parse').deadlineOf('Pakkumise tähtaeg: 16. detsember 2026'), '2026-12-16');
assert.strictEqual(M('nosig.txt')[0].ku, 5, 'Ehitus 5 kuud');
// märgiloendur: skeemi tekstijuppide näidis (Tulika tn); legendi märk 331 ei tohi sisse minna
const { countSigns, signsXlsx } = require('../lib/signs');
const sg = countSigns(JSON.parse(fs.readFileSync(path.join(__dirname, 'skeem-margid.json'), 'utf8')));
const got = Object.fromEntries(sg.rows.map(r => [r.code, r.count]));
assert.deepStrictEqual(got, { '158': 3, '351': 3, '421': 2, '422': 1, '537bk': 2, '684': 2, '686a': 4, '686b': 1 });
assert.strictEqual(sg.total, 18);
assert.strictEqual(sg.rows.find(r => r.code === '686a').name, 'Püsttähis');
assert.strictEqual(sg.rows.find(r => r.code === '158').name, 'Teetööd');
assert.ok(/kollane taust/i.test(sg.rows.find(r => r.code === '537bk').info));
const xl = signsXlsx(sg.rows, { file: 'x.pdf' });
assert.strictEqual(xl.slice(0, 2).toString(), 'PK');
// Päris skeemid (AutoCAD LT, pööratud leht, legend 90°, lisatahvel 891b, kiirus 30 märgi sees)
const real = n => { const r = countSigns(JSON.parse(fs.readFileSync(path.join(__dirname, 'skeem-' + n + '.json'), 'utf8'))); return Object.fromEntries(r.rows.map(x => [x.code + (x.variant ? '(' + x.variant + ')' : ''), x.count])); };
assert.deepStrictEqual(real('20760'), { '158': 2, '162': 1, '163': 1, '422': 1, '684': 3, '686a': 2, '686b': 1 }, 'skeem 20760');
assert.deepStrictEqual(real('20761'), { '158': 1, '331': 1, '351(30)': 1, '415': 1, '422': 2, '537ak': 2, '675': 2, '684': 3, '686b': 2, '891b': 1 }, 'skeem 20761');
assert.deepStrictEqual(real('20762'), { '158': 3, '351(30)': 3, '421': 2, '422': 1, '537bk': 2, '684': 2, '686a': 4, '686b': 1 }, 'skeem 20762');
const posts = n => { const r = countSigns(JSON.parse(fs.readFileSync(path.join(__dirname, 'skeem-' + n + '.json'), 'utf8'))); return [r.posts, r.signsOnPosts]; };
assert.deepStrictEqual(posts('20760'), [3, 5], 'postid 20760'); assert.deepStrictEqual(posts('20761'), [8, 11], 'postid 20761'); assert.deepStrictEqual(posts('20762'), [7, 11], 'postid 20762');
// AutoCADi DATAEXTRACTION: tähis atribuudist või ploki nimest, MÕÕT ja KIIRUS, seosed ja välja jäetud plokid
const { countBlocks } = require('../lib/blocks');
const bl = countBlocks(fs.readFileSync(path.join(__dirname, 'dataextraction.csv')), 'x.csv', { Puu: '-', Pohjanool: '-' });
assert.deepStrictEqual(bl.rows.map(r => [r.code, r.mood || '', r.count]), [['158', '15GP', 4], ['351', '15GP', 3], ['351', '15GP', 2], ['537ak', '1SGP', 2], ['684', '', 2], ['891b', '15GP', 1]]);
assert.ok(/30 km\/h/.test(bl.rows[1].name) && /50 km\/h/.test(bl.rows[2].name));
assert.strictEqual(bl.unmapped.length, 0); assert.strictEqual(bl.ignored.length, 2);
// Sünteetilised skeemid (test/pdf/cases.py): plokid (XObject), legend, virnastatud tähised, ühikud
const { pdfText } = require('../lib/pdf');
const cnt = f => { const runs = []; pdfText(fs.readFileSync(path.join(__dirname, 'pdf', f)), 300, runs); return Object.fromEntries(countSigns(runs).rows.map(r => [r.code, r.count])); };
assert.deepStrictEqual(cnt('02_xobject.pdf'), { '158': 3, '351': 1 }, 'tähised CAD-plokis');
assert.deepStrictEqual(cnt('15_nested_xobj.pdf'), { '158': 1, '351': 1 }, 'pesastatud plokk');
assert.deepStrictEqual(cnt('06_legend.pdf'), { '158': 2, '351': 1 }, 'legend + tiitliplokk eraldi');
assert.deepStrictEqual(cnt('06c_legend_only.pdf'), { '158': 2, '351': 1 }, 'legendi veerg');
assert.deepStrictEqual(cnt('06d_two_sheets.pdf'), { '158': 1, '351': 1 }, 'kaks lehte ühel PDF-lehel');
assert.deepStrictEqual(cnt('09_stacked.pdf'), { '158': 6, '351': 2 }, '2x158, 158(2tk), 351+158');
assert.deepStrictEqual(cnt('18_tstar.pdf'), { '158': 1, '351': 1, '686a': 1 }, "T* ja ' operaatorid");
assert.deepStrictEqual(cnt('20_group7.pdf'), { '351': 1, '711': 1, '721': 1 }, 'rühm 7');
assert.deepStrictEqual(cnt('23_stacked_lines.pdf'), { '158': 3, '351': 2 }, 'üksteise all olevad read');
assert.deepStrictEqual(cnt('24_units.pdf'), { '158': 1, '351': 1 }, '200 m, 150m on kaugused');
// katkine PDF ei tohi serverit kinni panna
const bad = Buffer.concat([fs.readFileSync(path.join(__dirname, 'pdf', '02_xobject.pdf')).slice(0, 400), Buffer.from('x'.repeat(300))]);
const t0 = Date.now(); try { pdfText(bad, 300, []); } catch (e) { /* viga on lubatud */ } assert.ok(Date.now() - t0 < 3000, 'katkine PDF');
// Märkide hinnapakkumine RPE Exceli põhjas: ridade lisamine ja kokkuvõtte valemid
const { buildQuote } = require('../lib/quote');
const tpl = fs.readFileSync(path.join(__dirname, '..', 'templates', 'hinnapakkumine.xlsx'));
const many = Array.from({ length: 25 }, (_, i) => ({ kood: '351', teenus: 'Liiklusmärk', kogus: 1, hind: 10 }));
const qz = require('../lib/zip').readZip(buildQuote(tpl, many, { nr: '202610', objekt: 'Test' }));
const sx = qz.get('xl/worksheets/sheet1.xml').toString();
assert.ok(/SUM\(K15:K40\)/.test(sx), 'vahesumma laieneb');
assert.ok(sx.includes('<c r="K39"') && sx.includes('I39*J39'), '25. rida');
assert.ok(sx.includes('Hinnapakkumine nr. 202610') && sx.includes('OBJEKT: Test'));
assert.ok(!qz.has('xl/calcChain.xml'));
// Tööajad WhatsAppi ekspordist (Android + iPhone), teise nimel kirjutatud, vahemik üle südaöö, "eile"
const wt = require('../lib/worktime');
const wf = fs.readdirSync(path.join(__dirname, 'whatsapp')).map(n => ({ name: n, data: fs.readFileSync(path.join(__dirname, 'whatsapp', n)) }));
const sh = wt.buildShifts(wt.readExports(wf)).map(x => [x.worker, x.group, x.date, x.start, x.end, x.hours]);
assert.deepStrictEqual(sh.filter(x => x[0] === 'Aadu'), [['Aadu', 'Viimsi', '2026-12-03', '12:58', '20:01', 7.05], ['Aadu', 'Viimsi', '2026-12-04', '13:00', '20:00', 7], ['Aadu', 'Keila', '2026-12-05', '19:00', '00:00', 5], ['Aadu', 'Keila', '2026-12-07', '18:00', '01:15', 7.25]]);
assert.ok(sh.some(x => x[0] === 'Mart Kask' && x[2] === '2026-12-04' && x[3] === '17:00' && x[5] === 5), 'eile 17-22');

{ // üksiksõnumid: mis loetakse tööajaks ja mis mitte
  const mkT = (d, h, m) => new Date(Date.UTC(2026, 11, d, h, m));
  const R = ['Aadu', 'Mart Kask', 'Jüri'];
  const ev = (d, h, m, s, t) => wt.classify({ time: mkT(d, h, m), sender: s, text: t }, R).map(e => e.worker + ':' + e.kind + ':' + ((e.start || e.at).toISOString().slice(5, 16)) + (e.end ? '>' + e.end.toISOString().slice(5, 16) : ''));
  for (const t of ['Pärnu mnt 15-17 töö tehtud', 'Tööd 10.12-12.12', 'Tee suletud 9.00-15.00', 'STOP märk on puudu', 'Märgid valmis', 'Tellisin 2-3 alust', 'kas sa alustad?', 'Lõpetan, homme alustan 7.00', 'Lõuna 12.00-12.30']) assert.deepStrictEqual(ev(3, 9, 0, 'Aadu', t), [], t);
  assert.deepStrictEqual(ev(4, 0, 15, 'Aadu', 'Lõpetasin 23.30'), ['Aadu:end:12-03T23:30']);
  assert.deepStrictEqual(ev(5, 9, 0, 'Aadu', '3.12 tegin 8.00-17.00'), ['Aadu:range:12-03T08:00>12-03T17:00']);
  assert.deepStrictEqual(ev(20, 9, 0, 'Aadu', 'Lõpetasin 19.12 kell 17'), ['Aadu:end:12-19T17:00']);
  assert.deepStrictEqual(ev(4, 20, 5, 'Jüri', 'Aadu töötas kella 20.30ni'), ['Aadu:end:12-04T20:30']);
  assert.deepStrictEqual(ev(3, 8, 0, 'Jüri', 'Aadu ja Mart alustasid 8.00'), ['Aadu:start:12-03T08:00', 'Mart Kask:start:12-03T08:00']);
  assert.deepStrictEqual(ev(3, 8, 0, 'Aadu', 'Alustan Pärnu mnt 15, kell 8.00'), ['Aadu:start:12-03T08:00']);
  // dubleeritud sõnumid, süsteemiread ja USA kuupäevad
  const chat = '12/3/26, 7:58 AM - Aadu: Alustan\n12/3/26, 7:58 AM - Aadu: Alustan\n12/3/26, 9:00 AM - Jüri added Mart\n12/3/26, 4:30 PM - Aadu: Lõpetan\n12/13/26, 8:00 AM - Aadu: Alustan';
  const s2 = wt.buildShifts([{ group: 'G', messages: wt.parseChat(chat) }]);
  assert.strictEqual(s2[0].date, '2026-12-03'); assert.strictEqual(s2[0].hours, 8.53); assert.strictEqual(s2.length, 2);
  // kattuvad vahetused arvestatakse üks kord
  const s3 = wt.buildShifts([{ group: 'A', messages: wt.parseChat('03.12.2026, 18:00 - Aadu: tegin 8-16\n03.12.2026, 18:05 - Aadu: Täna tegin 12-17') }]);
  assert.strictEqual(s3.reduce((t, x) => t + x.hours, 0), 9);
}
{ // AutoCADi DXF: plokid atribuutidega + tekstina tähised; märgiploki kõrval olev silt ei loe topelt; legend välja
  const cad = require('../lib/cad');
  const b = fs.readFileSync(path.join(__dirname, 'skeem-cad.dxf'));
  const r = cad.countDxf(b, 'skeem-cad.dxf', { POST: '-', PUU: '-' });
  const got = Object.fromEntries(r.rows.map(x => [x.code + (x.variant ? '(' + x.variant + ')' : ''), x.count]));
  assert.deepStrictEqual(got, { '158': 5, '351(30)': 3, '351(50)': 1, '422': 2, '537ak': 1 }, 'DXF märgid');
  assert.deepStrictEqual(cad.countDxf(b, 'x.dxf', {}).unmapped.map(u => u.name).sort(), ['POST', 'PUU']);
  assert.ok(cad.dxfText(b).includes('Tallinna Strateegiakeskus'), 'DXF tekst');
  assert.strictEqual(cad.cleanText('{\\fArial|b0;\\H2.5;Tulika tn}\\PLiiklus'), 'Tulika tn Liiklus');
  assert.ok(cad.isDwg(Buffer.from('AC1032xxxx'), 'a.dwg'));
  // piketaaži numbrid (125, 150 …), kõverusraadiused (R 300, PR-500.00m) ja läbimõõdud (D 500) ei ole märgid
  const T = (txt, x) => `0\nTEXT\n8\n0\n10\n${x}\n20\n0\n40\n2.5\n1\n${txt}\n`;
  const dx = '0\nSECTION\n2\nENTITIES\n' + ['125', '150', '175', '200', '225', '250', 'R 300', 'L5.2\\PR-500.00m', 'D 500', '158'].map((v, i) => T(v, i * 400)).join('') + '0\nENDSEC\n0\nEOF\n';
  const rc = cad.countDxf(Buffer.from(dx), 'pk.dxf', {});
  assert.deepStrictEqual(rc.rows.map(x => x.code + ':' + x.count), ['158:1'], 'piketaaž/raadius ei ole märk');
  assert.match(rc.note, /Piketaaži, raadiuse ja läbimõõdu numbreid \(9\)/);
}
console.log('OK – testid läbitud');
