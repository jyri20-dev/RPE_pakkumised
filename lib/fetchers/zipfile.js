'use strict';
// ZIP-fail kettal: sisukord ja üksikute failide lahtipakkimine ilma kogu faili mällu lugemata
// (riigihanke dokumendipakett või pilve „Laadi kõik alla“ võib olla sadu MB). Toetab ZIP64-t ja CP437 nimesid.
const fs = require('fs');
const zlib = require('zlib');

// Eesti Windowsi ZIP-id kasutavad OEM-koodilehte 775 (Baltic): õ, š, ž; ä/ö/ü on samad mis CP437-s
const CP437 = "ĆüéāäģåćłēŖŗīŹÄÅÉæÆōöĢ¢ŚśÖÜø£Ø×¤ĀĪóŻżź”¦©®¬½¼Ł«»░▒▓│┤ĄČĘĖ╣║╗╝ĮŠ┐└┴┬├─┼ŲŪ╚╔╩╦╠═╬Žąčęėįšųūž┘┌█▄▌▐▀ÓßŌŃõÕµńĶķĻļņĒŅ’­±“¾¶§÷„°∙·¹³²■ ";
const rd = (fd, pos, len) => { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, pos); return n === len ? b : b.slice(0, n); };
const u64 = (b, o) => Number(b.readBigUInt64LE(o));

// → [{ name, csize, usize, method, flags, off, dir }]
function listZip(file, maxEntries = 20000) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 65557 + 22);
    const tail = rd(fd, size - tailLen, tailLen);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Fail ei ole ZIP (või on katki)');
    let count = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
    // ZIP64
    if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) {
      const loc = e - 20;
      if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
        const z64 = rd(fd, u64(tail, loc + 8), 56);
        if (z64.readUInt32LE(0) === 0x06064b50) { count = u64(z64, 32); cdSize = u64(z64, 40); cdOff = u64(z64, 48); }
      }
    }
    if (cdSize > 64e6) throw new Error('ZIP-i sisukord on liiga suur');
    const cd = rd(fd, cdOff, cdSize);
    const out = []; let p = 0;
    for (let n = 0; n < count && n < maxEntries && p + 46 <= cd.length; n++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) break;
      const flags = cd.readUInt16LE(p + 8), method = cd.readUInt16LE(p + 10);
      let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24);
      const nlen = cd.readUInt16LE(p + 28), xlen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32);
      let off = cd.readUInt32LE(p + 42);
      const nb = cd.slice(p + 46, p + 46 + nlen);
      let name = nb.toString('utf8');
      if (!(flags & 0x800) && name.includes('�')) name = [...nb].map(c => c < 128 ? String.fromCharCode(c) : CP437[c - 128]).join('');
      // ZIP64 lisaväli
      let x = p + 46 + nlen; const xend = x + xlen;
      while (x + 4 <= xend) {
        const id = cd.readUInt16LE(x), sz = cd.readUInt16LE(x + 2); let q = x + 4;
        if (id === 1) {
          if (usize === 0xffffffff && q + 8 <= x + 4 + sz) { usize = u64(cd, q); q += 8; }
          if (csize === 0xffffffff && q + 8 <= x + 4 + sz) { csize = u64(cd, q); q += 8; }
          if (off === 0xffffffff && q + 8 <= x + 4 + sz) { off = u64(cd, q); q += 8; }
        }
        x += 4 + sz;
      }
      out.push({ name, csize, usize, method, flags, off, dir: name.endsWith('/') });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  } finally { fs.closeSync(fd); }
}

// Üks fail ZIP-ist → Buffer (maxBytes = lahtipakitud suuruse piir)
function readEntry(file, ent, maxBytes = 80e6) {
  if (ent.flags & 1) throw new Error('Fail on ZIP-is parooliga kaitstud');
  if (ent.method !== 0 && ent.method !== 8) throw new Error('Tundmatu pakkimisviis (' + ent.method + ')');
  if (ent.usize > maxBytes || ent.csize > maxBytes) throw new Error(`Fail on liiga suur (${Math.round(ent.usize / 1e6)} MB)`);
  const fd = fs.openSync(file, 'r');
  try {
    const lh = rd(fd, ent.off, 30);
    if (lh.length < 30 || lh.readUInt32LE(0) !== 0x04034b50) throw new Error('ZIP on katki');
    const data = rd(fd, ent.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28), ent.csize);
    return ent.method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: maxBytes }) : data;
  } finally { fs.closeSync(fd); }
}

// Üks fail ZIP-ist otse faili (voona, ka suured failid) → baitide arv
function extractTo(file, ent, dest, maxBytes = 500e6) {
  return new Promise((resolve, reject) => {
    if (ent.flags & 1) return reject(new Error('Fail on ZIP-is parooliga kaitstud'));
    if (ent.method !== 0 && ent.method !== 8) return reject(new Error('Tundmatu pakkimisviis (' + ent.method + ')'));
    if (ent.usize > maxBytes) return reject(Object.assign(new Error(`Fail on liiga suur (${Math.round(ent.usize / 1e6)} MB)`), { code: 'RPE_TOO_BIG' }));
    let start;
    try { const fd = fs.openSync(file, 'r'); try { const lh = rd(fd, ent.off, 30); if (lh.length < 30 || lh.readUInt32LE(0) !== 0x04034b50) throw new Error('ZIP on katki'); start = ent.off + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28); } finally { fs.closeSync(fd); } } catch (e) { return reject(e); }
    const part = dest + '.part'; let n = 0, failed = false;
    const src = ent.csize > 0 ? fs.createReadStream(file, { start, end: start + ent.csize - 1 }) : require('stream').Readable.from([]);
    const out = fs.createWriteStream(part);
    const fail = e => { if (failed) return; failed = true; src.destroy(); out.destroy(); fs.unlink(part, () => reject(e)); };
    const mid = ent.method === 8 ? zlib.createInflateRaw() : new (require('stream').PassThrough)();
    mid.on('data', c => { n += c.length; if (n > maxBytes) fail(Object.assign(new Error('Fail on liiga suur'), { code: 'RPE_TOO_BIG' })); });
    src.on('error', fail); mid.on('error', e => fail(new Error('ZIP-i lahtipakkimine ebaõnnestus: ' + e.message))); out.on('error', fail);
    out.on('finish', () => { if (failed) return; fs.rename(part, dest, e => e ? fail(e) : resolve(n)); });
    src.pipe(mid).pipe(out);
  });
}

module.exports = { listZip, readEntry, extractTo };
