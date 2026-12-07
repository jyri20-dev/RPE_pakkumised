'use strict';
// DWG-lugeja: pakkimine, bitivoog, vead ja (kui olemas) päris joonised võrdluses sama joonise DXF-iga.
// Päris näidisfailid: test/private/dwg/*.dwg + sama nimega .dxf (ei ole hoidlas).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseDwg, DwgError, decompress2004, Bits } = require('../lib/dwg');
const cad = require('../lib/cad');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// pakkimine (R2004+): literaal + kordus + lõpp
ok(decompress2004(Buffer.from([0x02, 0x61, 0x62, 0x63, 0x64, 0x65, 0x11]), 16).slice(0, 5).toString() === 'abcde', 'literaal');
ok(decompress2004(Buffer.from([0x01, 0x61, 0x62, 0x63, 0x64, 0x22, 0x0c, 0x00, 0x11]), 16).slice(0, 8).toString() === 'abcdabcd', 'kordus');
assert.throws(() => decompress2004(Buffer.from([0x01, 0x61, 0x62, 0x63, 0x64, 0x22, 0xfc, 0x00, 0x11]), 16), DwgError); n++;
// bitivoog: BS, BD, H
const b = new Bits(Buffer.from([0b10111000, 0, 0]));
ok(b.BB() === 2 && b.BS() === 256 && b.B() === 1, 'bitid');
// vead
assert.throws(() => parseDwg(Buffer.from('tere')), /liiga väike/); n++;
const fake = Buffer.alloc(512); fake.write('AC1021', 0, 'latin1');
assert.throws(() => parseDwg(fake), e => e instanceof DwgError && /2007/.test(e.message)); n++;
const old = Buffer.alloc(512); old.write('AC1014', 0, 'latin1');
assert.throws(() => parseDwg(old), e => e instanceof DwgError && e.code === 'version'); n++;

const dir = path.join(__dirname, 'private', 'dwg');
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.dwg$/i.test(f) && fs.existsSync(path.join(dir, f.replace(/\.dwg$/i, '.dxf')))) : [];
const sig = d => {
  const ins = d.entities.filter(e => e.type === 'INSERT').map(e => e.name + '[' + (e.attrs || []).map(a => a.tag + '=' + a.text).join(',') + ']@' + Math.round(e.x) + ',' + Math.round(e.y)).sort();
  const tx = cad.collectTexts(d).map(t => t.text + '@' + t.x.toFixed(2) + ',' + t.y.toFixed(2)).sort();
  return JSON.stringify({ ins, tx });
};
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  const t0 = Date.now(); const d = parseDwg(buf); const ms = Date.now() - t0;
  const x = cad.parseDxf(fs.readFileSync(path.join(dir, f.replace(/\.dwg$/i, '.dxf'))));
  ok(d.info.vigaseid === 0, `${f}: kõik objektid loetud`);
  ok(sig(d) === sig(x), `${f}: plokid, atribuudid ja tekstid = DXF`);
  ok(ms < 5000, `${f}: kiire (${ms} ms)`);
  const r = cad.countDwg(buf, f, {});
  ok(r.allikas === 'dwg' && /AutoCADi DWG/.test(r.note), `${f}: loendus`);
  // vigane fail ei tohi jääda kinni ega kukkuda muu veaga
  for (let k = 0; k < 20; k++) {
    const c = Buffer.from(buf); for (let j = 0; j < 40; j++) c[0x100 + Math.floor(Math.random() * (c.length - 0x100))] = Math.floor(Math.random() * 256);
    try { parseDwg(c); } catch (e) { if (!(e instanceof DwgError) && !(e instanceof RangeError)) throw e; }
  }
  n++;
}
if (files.length) {
  const dyn = files.find(f => /dynblocks/i.test(f));
  if (dyn) { const d = parseDwg(fs.readFileSync(path.join(dir, dyn))); ok(d.entities.some(e => e.name === 'Door - Imperial'), 'dünaamiline plokk algse nimega'); }
}
const v7 = fs.existsSync(path.join(dir, 'example_2007.dwg'));
if (v7) assert.throws(() => parseDwg(fs.readFileSync(path.join(dir, 'example_2007.dwg'))), /2007/), n++;
console.log(`dwg: ${n} kontrolli OK${files.length ? ` (${files.length} päris joonist)` : ' (päris jooniseid test/private/dwg pole)'}`);
