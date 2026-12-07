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
console.log('OK – testid läbitud');
