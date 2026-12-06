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
console.log('OK – testid läbitud');
