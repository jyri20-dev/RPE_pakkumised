'use strict';
// Minimaalne ZIP lugeja/kirjutaja (xlsx ja docx failide jaoks), ilma väliste sõltuvusteta.
const zlib = require('zlib');

// only (valikuline): funktsioon(nimi) → true, kui see fail lahti pakkida (nt ainult .txt WhatsAppi ekspordist)
function readZip(buf, only) {
  // Otsi "End of central directory" kirje
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Fail ei ole korrektne xlsx/docx (zip)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map(); let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const flags = buf.readUInt16LE(p + 8);
    const nb = buf.slice(p + 46, p + 46 + nlen);
    // Nimi: UTF-8 (lipp 11 või kehtiv UTF-8), muidu Windowsi ZIP-i CP437 (nt „Liiklusm\x84rgid.pdf“ → „Liiklusmärgid.pdf“)
    let name = nb.toString('utf8');
    if (!(flags & 0x800) && name.includes('\ufffd')) name = [...nb].map(c => c < 128 ? String.fromCharCode(c) : CP437[c - 128]).join('');
    const lnlen = buf.readUInt16LE(off + 26), lxlen = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    const usize = buf.readUInt32LE(p + 24);
    if ((only && !only(name)) || (flags & 1) || (method !== 0 && method !== 8)) { p += 46 + nlen + xlen + clen; continue; } // krüpteeritud / tundmatu pakkimine → vahele
    if (usize > 80e6 || (total += usize) > 300e6) throw new Error('Fail on lahtipakkimisel liiga suur');
    files.set(name, method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 80e6 }) : data);
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

// Eesti Windowsi ZIP-id kasutavad OEM-koodilehte 775 (Baltic): õ, š, ž; ä/ö/ü on samad mis CP437-s
const CP437 = "ĆüéāäģåćłēŖŗīŹÄÅÉæÆōöĢ¢ŚśÖÜø£Ø×¤ĀĪóŻżź”¦©®¬½¼Ł«»░▒▓│┤ĄČĘĖ╣║╗╝ĮŠ┐└┴┬├─┼ŲŪ╚╔╩╦╠═╬Žąčęėįšųūž┘┌█▄▌▐▀ÓßŌŃõÕµńĶķĻļņĒŅ’­±“¾¶§÷„°∙·¹³²■ ";
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function writeZip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, raw] of files) {
    const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const comp = zlib.deflateRawSync(data);
    const nm = Buffer.from(name, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nm.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nm, comp); centrals.push(ch, nm);
    off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); const cnt = files.size !== undefined ? files.size : files.length; end.writeUInt16LE(cnt, 8); end.writeUInt16LE(cnt, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

module.exports = { readZip, writeZip };
