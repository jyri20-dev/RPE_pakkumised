'use strict';
// AutoCADi DWG-faili lugeja ilma sõltuvusteta (Open Design Alliance'i avaliku DWG-vormingu kirjelduse järgi).
// Loeb ainult seda, mida märgiloend vajab: plokid (BLOCK_HEADER: nimi, baaspunkt), plokiviited (INSERT/MINSERT
// koos atribuutidega ATTRIB: silt ja väärtus), tekstid (TEXT, MTEXT). Tulemus on sama kujuga nagu cad.parseDxf-il.
// Toetatud: AutoCAD 2000–2002 (AC1015), 2004–2006 (AC1018), 2010–2012 (AC1024), 2013–2017 (AC1027), 2018+ (AC1032).
// AutoCAD 2007–2009 (AC1021) kasutab teistsugust failikonteinerit – selle kohta tuleb selge teade.

class DwgError extends Error { constructor(msg, code) { super(msg); this.code = code || 'dwg'; } }

const VERSIONS = { AC1015: 2000, AC1018: 2004, AC1021: 2007, AC1024: 2010, AC1027: 2013, AC1032: 2018 };

// ---------------- bitivoog ----------------
class Bits {
  constructor(buf, byteOff = 0, endByte = buf.length) { this.b = buf; this.p = byteOff * 8; this.end = endByte * 8; }
  need(n) { if (this.p + n > this.end) throw new DwgError('objekti andmed said otsa', 'eof'); }
  B() { this.need(1); const v = (this.b[this.p >> 3] >> (7 - (this.p & 7))) & 1; this.p++; return v; }
  BB() { return (this.B() << 1) | this.B(); }
  RC() {
    this.need(8);
    const i = this.p >> 3, s = this.p & 7; this.p += 8;
    if (!s) return this.b[i];
    return ((this.b[i] << s) | (this.b[i + 1] >> (8 - s))) & 0xff;
  }
  bytes(n) { const o = Buffer.alloc(n); for (let i = 0; i < n; i++) o[i] = this.RC(); return o; }
  RS() { const a = this.RC(), b = this.RC(); return a | (b << 8); }
  RL() { const a = this.RS(), b = this.RS(); return (a | (b << 16)) >>> 0; }
  RD() { return this.bytes(8).readDoubleLE(0); }
  BS() { const c = this.BB(); return c === 0 ? this.RS() : c === 1 ? this.RC() : c === 2 ? 0 : 256; }
  BL() { const c = this.BB(); return c === 0 ? this.RL() : c === 1 ? this.RC() : 0; }
  BLL() { const n = (this.B() << 2) | (this.B() << 1) | this.B(); let v = 0; for (let i = 0; i < n; i++) v += this.RC() * 2 ** (8 * i); return v; }
  BD() { const c = this.BB(); return c === 0 ? this.RD() : c === 1 ? 1 : 0; }
  DD(def) {
    const c = this.BB();
    if (c === 0) return def;
    if (c === 3) return this.RD();
    const d = Buffer.alloc(8); d.writeDoubleLE(def, 0);
    if (c === 1) { for (let i = 0; i < 4; i++) d[i] = this.RC(); }
    else { d[4] = this.RC(); d[5] = this.RC(); for (let i = 0; i < 4; i++) d[i] = this.RC(); }
    return d.readDoubleLE(0);
  }
  BD3() { return [this.BD(), this.BD(), this.BD()]; }
  RD2() { return [this.RD(), this.RD()]; }
  BE() { return this.B() ? [0, 0, 1] : this.BD3(); }        // ekstrusioon (R2000+)
  BT() { return this.B() ? 0 : this.BD(); }                  // paksus (R2000+)
  H() { const cc = this.RC(); const code = cc >> 4, n = cc & 15; let v = 0; for (let i = 0; i < n; i++) v = v * 256 + this.RC(); return { code, v }; }
  OT() { const c = this.BB(); return c === 0 ? this.RC() : c === 1 ? this.RC() + 0x1f0 : this.RS(); }
  seek(bit) { this.p = bit; }
}

// Märgijärjestus ilma bitinihketa (objektikaart, MS/MC)
function readMS(buf, pos) { let v = 0, sh = 0; for (let k = 0; k < 4; k++) { const w = buf.readUInt16LE(pos); pos += 2; v += (w & 0x7fff) * 2 ** sh; sh += 15; if (!(w & 0x8000)) break; } return { v, pos }; }
function readUMC(buf, pos) { let v = 0, sh = 0; for (let k = 0; k < 5; k++) { const c = buf[pos++]; v += (c & 0x7f) * 2 ** sh; sh += 7; if (!(c & 0x80)) break; } return { v, pos }; }
function readMC(buf, pos) {
  let v = 0, sh = 0;
  for (let k = 0; k < 5; k++) {
    const c = buf[pos++];
    if (c & 0x80) { v += (c & 0x7f) * 2 ** sh; sh += 7; continue; }
    v += (c & 0x3f) * 2 ** sh; if (c & 0x40) v = -v; break;
  }
  return { v, pos };
}

// ---------------- R2004+ konteiner: lehed, pakkimine ----------------
function decompress2004(src, outSize) {
  const out = Buffer.alloc(outSize); let o = 0, i = 0;
  const rc = () => { if (i >= src.length) throw new DwgError('pakitud andmed said otsa'); return src[i++]; };
  let opcode1 = 0;
  const litLen = () => {
    const b = rc(); opcode1 = 0;
    if (b >= 0x01 && b <= 0x0f) return b + 3;
    if (b === 0) { let t = 0x0f; let c; while ((c = rc()) === 0) t += 0xff; return t + c + 3; }
    opcode1 = b; return 0;
  };
  const longOff = () => { let t = 0, c = rc(); if (c === 0) { t = 0xff; while ((c = rc()) === 0) t += 0xff; } return t + c; };
  let lit = 0;
  const twoOff = () => { const a = rc(), b = rc(); lit = a & 3; return (a >> 2) | (b << 6); };
  const copyLit = n => { if (o + n > out.length || i + n > src.length) throw new DwgError('vigane pakkimine (literaal)'); src.copy(out, o, i, i + n); o += n; i += n; };
  copyLit(litLen());
  while (i < src.length) {
    if (!opcode1) opcode1 = rc();
    let n, off;
    if (opcode1 >= 0x40) { n = ((opcode1 & 0xf0) >> 4) - 1; const op2 = rc(); off = (op2 << 2) | ((opcode1 & 0x0c) >> 2); lit = opcode1 & 3; }
    else if (opcode1 >= 0x21) { n = opcode1 - 0x1e; off = twoOff(); }
    else if (opcode1 === 0x20) { n = longOff() + 0x21; off = twoOff(); }
    else if (opcode1 >= 0x12) { n = (opcode1 & 0x0f) + 2; off = twoOff() + 0x3fff; }
    else if (opcode1 === 0x10) { n = longOff() + 9; off = twoOff() + 0x3fff; }
    else if (opcode1 === 0x11) break;
    else throw new DwgError('vigane pakkimine (opkood ' + opcode1 + ')');
    let s = o - off - 1;
    if (s < 0 || o + n > out.length) throw new DwgError('vigane pakkimine (viide)');
    for (let k = 0; k < n; k++) out[o++] = out[s++];
    if (lit === 0) lit = litLen(); else opcode1 = 0;
    copyLit(lit);
  }
  return out;
}

function headerR2004(buf) {
  const enc = buf.slice(0x80, 0x80 + 0x6c); const d = Buffer.alloc(0x6c);
  let seed = 1;
  for (let k = 0; k < 0x6c; k++) { seed = (Math.imul(seed, 0x343fd) + 0x269ec3) >>> 0; d[k] = enc[k] ^ ((seed >>> 16) & 0xff); }
  if (d.slice(0, 11).toString('latin1') !== 'AcFssFcAJMB') throw new DwgError('DWG päis on vigane või krüpteeritud (parooliga kaitstud?)', 'enc');
  return { pageMapId: d.readUInt32LE(0x50), pageMapAddr: Number(d.readBigUInt64LE(0x54)) + 0x100, sectionMapId: d.readUInt32LE(0x5c) };
}
function systemPage(buf, addr, type) {
  if (addr + 20 > buf.length) throw new DwgError('DWG lehekaart on failist väljas');
  const t = buf.readUInt32LE(addr), usize = buf.readUInt32LE(addr + 4), csize = buf.readUInt32LE(addr + 8), comp = buf.readUInt32LE(addr + 12);
  if (t !== type) throw new DwgError('DWG süsteemileht on vigane');
  const data = buf.slice(addr + 20, addr + 20 + csize);
  return comp === 2 ? decompress2004(data, usize) : data;
}
function sectionsR2004(buf) {
  const h = headerR2004(buf);
  const pm = systemPage(buf, h.pageMapAddr, 0x41630e3b);
  const pages = new Map(); let addr = 0x100;
  for (let p = 0; p + 8 <= pm.length;) {
    const num = pm.readInt32LE(p), size = pm.readInt32LE(p + 4); p += 8;
    if (num >= 0) pages.set(num, addr); else p += 16;
    addr += size;
  }
  const smAddr = pages.get(h.sectionMapId); if (smAddr === undefined) throw new DwgError('DWG sektsioonikaarti ei leitud');
  const sm = systemPage(buf, smAddr, 0x4163003b);
  const n = sm.readInt32LE(0); let p = 20; const out = new Map();
  for (let s = 0; s < n && p + 96 <= sm.length; s++) {
    const size = Number(sm.readBigUInt64LE(p)), pageCount = sm.readInt32LE(p + 8), maxSize = sm.readInt32LE(p + 12), compressed = sm.readInt32LE(p + 20), encrypted = sm.readInt32LE(p + 28);
    const name = sm.slice(p + 32, p + 96).toString('latin1').replace(/\0.*$/s, ''); p += 96;
    const list = []; for (let k = 0; k < pageCount; k++) { list.push({ id: sm.readInt32LE(p), csize: sm.readInt32LE(p + 4), start: Number(sm.readBigUInt64LE(p + 8)) }); p += 16; }
    out.set(name, { size, maxSize, compressed, encrypted, list });
  }
  const read = name => {
    const s = out.get(name); if (!s) return null;
    if (s.encrypted === 1) throw new DwgError('DWG on krüpteeritud (parooliga kaitstud) – salvesta see ilma paroolita.', 'enc');
    const total = Math.max(s.size, ...s.list.map(x => x.start + s.maxSize));
    const data = Buffer.alloc(total);
    for (const pg of s.list) {
      const a = pages.get(pg.id); if (a === undefined) continue;
      const hd = Buffer.alloc(32); const mask = (0x4164536b ^ a) >>> 0;
      for (let k = 0; k < 32; k += 4) hd.writeUInt32LE((buf.readUInt32LE(a + k) ^ mask) >>> 0, k);
      const csize = hd.readUInt32LE(8), usize = s.maxSize, start = hd.readUInt32LE(16);   // [12] on lehe suurus failis, mitte lahtipakitud suurus
      const raw = buf.slice(a + 32, a + 32 + csize);
      const dec = s.compressed === 2 ? decompress2004(raw, usize) : raw;
      dec.copy(data, start, 0, Math.min(dec.length, data.length - start));
    }
    return data.slice(0, s.size || total);
  };
  return { names: [...out.keys()], read };
}

// ---------------- objektid ----------------
const T = { TEXT: 1, ATTRIB: 2, ATTDEF: 3, BLOCK: 4, ENDBLK: 5, SEQEND: 6, INSERT: 7, MINSERT: 8, MTEXT: 44, BLOCK_HEADER: 49 };

function makeDecoder(ver, codepage) {
  const R2004 = ver >= 2004, R2007 = ver >= 2007, R2010 = ver >= 2010, R2013 = ver >= 2013, R2018 = ver >= 2018;
  const cp = codepage;
  // R2007+: tekstid eraldi voos objekti lõpus (UTF-16)
  function strStream(bits, bitsize) {
    let start = bitsize - 1; if (start < 0) return null;
    bits.seek(bits.base + start); if (!bits.B()) return null;
    start -= 16; bits.seek(bits.base + start); let size = bits.RS();
    if (size & 0x8000) { start -= 16; bits.seek(bits.base + start); const hi = bits.RS(); size = (size & 0x7fff) | (hi << 15); }
    start -= size; if (start < 0) return null;
    const s = new Bits(bits.b, 0, Math.ceil(bits.end / 8)); s.p = bits.base + start; s.end = bits.base + bitsize; return s;
  }
  const TV = (bits, ss) => {
    if (R2007) { if (!ss) return ''; const n = ss.BS(); let o = ''; for (let k = 0; k < n; k++) o += String.fromCharCode(ss.RS()); return o.replace(/\0+$/, ''); }
    const n = bits.BS(); return cp(bits.bytes(n)).replace(/\0+$/, '');
  };
  // Laiendandmed (EED). Dünaamilise ploki anonüümsel kujul (*U…) on siin viide algsele plokile (AcDbBlockRepBTag, kood 1005).
  function readEED(bits, wantHandles) {
    const hs = [];
    for (let guard = 0; guard < 1000; guard++) {
      const size = bits.BS(); if (!size) return hs;
      bits.H(); const end = bits.p + size * 8;
      if (wantHandles) {
        try {
          while (bits.p < end) {
            const code = bits.RC();
            if (code === 0) { if (R2007) { const n = bits.RS(); bits.p += n * 16; } else { const n = bits.RC(); bits.RS(); bits.p += n * 8; } }
            else if (code === 2) bits.RC();
            else if (code === 3) bits.p += 64;
            else if (code === 4) { const n = bits.RC(); bits.p += n * 8; }
            else if (code === 5) { const b = bits.bytes(8); hs.push(Number(b.readBigUInt64BE(0))); }   // käepide 8 baiti, suurem bait ees
            else if (code >= 10 && code <= 13) bits.p += 192;
            else if (code >= 40 && code <= 42) bits.p += 64;
            else if (code === 70) bits.p += 16;
            else if (code === 71) bits.p += 32;
            else break;
          }
        } catch (e) { /* vigane EED – jätame vahele */ }
      }
      bits.p = end;
    }
    return hs;
  }
  // Ühe objekti päis ja tüüp. Tagastab null, kui tüüp meid ei huvita.
  function decode(buf, off, want) {
    const ms = readMS(buf, off); const size = ms.v; let pos = ms.pos; let hsize = 0;
    if (R2010) { const m = readUMC(buf, pos); hsize = m.v; pos = m.pos; }
    if (!size || pos + size > buf.length) return null;
    const bits = new Bits(buf, pos, pos + size); bits.base = pos * 8;
    const type = R2010 ? bits.OT() : bits.BS();
    if (!want.has(type)) return { type };
    let bitsize;
    if (R2010) bitsize = size * 8 - hsize; else bitsize = bits.RL();
    const handle = bits.H().v;
    const eedH = readEED(bits, type === T.BLOCK_HEADER);
    const o = { type, handle, bitsize };
    const ss = R2007 ? (() => { const save = bits.p; const s = strStream(bits, bitsize); bits.p = save; return s; })() : null;
    const hd = new Bits(buf, pos, pos + size); hd.p = bits.base + bitsize;
    const relH = h => { switch (h.code) { case 6: return handle + 1; case 8: return handle - 1; case 0xa: return handle + h.v; case 0xc: return handle - h.v; default: return h.v; } };
    if (type === T.BLOCK_HEADER) {
      bits.BL(); if (R2004) bits.B(); if (R2013) bits.B();     // reaktorid, xdic, ds
      o.name = TV(bits, ss); o.eedH = eedH;
      try {
        bits.B(); if (!R2007) bits.BS(); bits.B();      // 64-lipp, xref indeks (R2007+ puudub), xdep
        bits.B(); bits.B(); bits.B(); bits.B();         // anonüümne, atribuudid, xref, ülekate
        bits.B(); if (R2004) bits.BL();                 // laaditud, omatud objektide arv
        const bp = bits.BD3(); o.base = [bp[0], bp[1]];
      } catch (e) { o.base = [0, 0]; }
      return o;
    }
    // olemi ühisosa
    if (bits.B()) { const gsz = R2010 ? bits.BLL() : bits.RL(); bits.p += gsz * 8; }
    const entmode = bits.BB(); const nreact = bits.BL();
    let xdicMissing = false; if (R2004) xdicMissing = !!bits.B(); if (R2013) bits.B();
    const nolinks = R2004 ? 1 : bits.B();          // R2004+: väli puudub (lingid alati välja lülitatud)
    let colorHandle = false;
    if (R2004) { const c = bits.BS(); if (c) { const fl = c >> 8; if (fl & 0x80) bits.BL(); if (fl & 0x40) colorHandle = true; if (fl & 0x20) bits.BL(); } }
    else bits.BS();
    bits.BD();
    const ltf = bits.BB(), psf = bits.BB();
    let matf = 0; if (R2007) { matf = bits.BB(); bits.RC(); }
    let vs = [0, 0, 0]; if (R2010) vs = [bits.B(), bits.B(), bits.B()];
    bits.BS(); bits.RC();
    o.space = entmode; // 0 = ploki sees (omanik viidetes), 1 = paberruum, 2 = mudelruum
    // viited: omanik, reaktorid, xdic, (R2000: eelmine/järgmine), värv, kiht, joonetüüp, materjal, plotistiil, visuaalstiilid
    const ents = () => {
      if (entmode === 0) o.owner = relH(hd.H());
      for (let k = 0; k < nreact; k++) hd.H();
      if (!xdicMissing) hd.H();
      if (!R2004 && !nolinks) { hd.H(); hd.H(); }
      if (R2004 && colorHandle) hd.H();
      hd.H();                                   // kiht
      if (ltf === 3) hd.H();
      if (R2007 && matf === 3) hd.H();
      if (psf === 3) hd.H();
      if (R2010) for (const f of vs) if (f) hd.H();
    };
    if (type === T.TEXT || type === T.ATTRIB || type === T.ATTDEF) {
      const fl = bits.RC();
      if (!(fl & 1)) bits.RD();
      const p = bits.RD2(); o.x = p[0]; o.y = p[1];
      if (!(fl & 2)) { bits.DD(p[0]); bits.DD(p[1]); }
      bits.BE(); bits.BT();
      if (!(fl & 4)) bits.RD();
      o.rot = !(fl & 8) ? bits.RD() * 180 / Math.PI : 0;
      o.h = bits.RD();
      if (!(fl & 16)) bits.RD();
      o.text = TV(bits, ss);
      if (!(fl & 32)) bits.BS(); if (!(fl & 64)) bits.BS(); if (!(fl & 128)) bits.BS();
      if (type !== T.TEXT) {
        if (R2010) bits.RC();
        let multi = false; if (R2018) { const at = bits.RC(); multi = at > 1; }
        if (!multi) {
          o.tag = TV(bits, ss); bits.BS(); o.flags = bits.RC();
          if (type === T.ATTDEF && R2010) bits.RC();
          if (type === T.ATTDEF) o.prompt = TV(bits, ss);
        }
      }
      try { ents(); } catch (e) { /* viited pole hädavajalikud */ }
      return o;
    }
    if (type === T.MTEXT) {
      const p = bits.BD3(); o.x = p[0]; o.y = p[1];
      bits.BD3(); const xd = bits.BD3(); o.rot = Math.atan2(xd[1], xd[0]) * 180 / Math.PI;
      bits.BD(); if (R2007) bits.BD();
      o.h = bits.BD(); bits.BS(); bits.BS(); bits.BD(); bits.BD();
      o.text = TV(bits, ss);
      try { ents(); } catch (e) { /* */ }
      return o;
    }
    if (type === T.INSERT || type === T.MINSERT) {
      const p = bits.BD3(); o.x = p[0]; o.y = p[1];
      const sf = bits.BB();
      if (sf === 3) { o.sx = 1; o.sy = 1; }
      else if (sf === 1) { o.sx = 1; o.sy = bits.DD(1); bits.DD(1); }
      else if (sf === 2) { o.sx = bits.RD(); o.sy = o.sx; }
      else { o.sx = bits.RD(); o.sy = bits.DD(o.sx); bits.DD(o.sx); }
      o.rot = bits.BD() * 180 / Math.PI;
      bits.BD3();
      const hasAtt = bits.B(); let owned = 0;
      if (R2004 && hasAtt) owned = bits.BL();
      if (type === T.MINSERT) { o.cols = bits.BS(); o.rows = bits.BS(); bits.BD(); bits.BD(); }
      ents();
      o.block = relH(hd.H());
      o.attHandles = [];
      if (hasAtt) {
        if (R2004) for (let k = 0; k < owned; k++) o.attHandles.push(relH(hd.H()));
        else { o.attHandles.push(relH(hd.H())); o.attLast = relH(hd.H()); }
      }
      return o;
    }
    if (type === T.BLOCK) { o.name = TV(bits, ss); try { ents(); } catch (e) { /* */ } return o; }
    try { ents(); } catch (e) { /* */ }
    return o;
  }
  return decode;
}

// ANSI koodileht DWG päisest (R2000–R2004): 30 = 1252, 35 = 1257 (Balti) jne.
function codepageDecoder(id) {
  const n = { 28: 1250, 29: 1251, 30: 1252, 31: 1253, 32: 1254, 33: 1255, 34: 1256, 35: 1257, 36: 1258 }[id] || 1252;
  const hi = {
    1252: '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ',
    1257: '€\u0081‚\u0083„…†‡\u0088‰\u008a‹\u008c¨ˇ¸\u0090‘’“”•–—\u0098™\u009a›\u009c¯˛\u009f ¡¢£¤¥¦§Ø©Ŗ«¬­®Æ°±²³´µ¶·ø¹ŗ»¼½¾æĄĮĀĆÄÅĘĒČÉŹĖĢĶĪĻŠŃŅÓŌÕÖ×ŲŁŚŪÜŻŽßąįāćäåęēčéźėģķīļšńņóōõö÷ųłśūüżž˙'
  }[n];
  return bytes => {
    let s = '';
    for (const c of bytes) {
      if (c < 0x80) s += String.fromCharCode(c);
      else if (n === 1257 && hi) s += hi[c - 0x80] || '?';
      else if (n === 1252 && c < 0xa0) s += hi[c - 0x80];
      else s += String.fromCharCode(c);
    }
    // AutoCADi \U+XXXX jadad
    return s.replace(/\\U\+([0-9a-f]{4})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
  };
}

// ---------------- põhifunktsioon ----------------
function parseDwg(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x100) throw new DwgError('Fail on liiga väike või pole DWG.');
  const vs = buf.slice(0, 6).toString('latin1'); const ver = VERSIONS[vs];
  if (!ver) throw new DwgError(`DWG versioon ${vs} – loen AutoCAD 2000 kuni 2018+ faile. Salvesta joonis AutoCADis uuemas vormingus (SAVEAS → AutoCAD 2018 Drawing) või DXF-ina.`, 'version');
  if (ver === 2007) throw new DwgError('AutoCAD 2007 vormingus (AC1021) DWG-d ei loe. Salvesta joonis AutoCADis „AutoCAD 2018 Drawing (*.dwg)“ või „AutoCAD 2013 Drawing“ vormingus või DXF-ina.', 'version');
  const cp = codepageDecoder(buf.readUInt16LE(0x13));
  let objData, mapData, base = 0;
  if (ver === 2000) {
    const n = buf.readUInt32LE(0x15); const rec = {};
    for (let k = 0; k < n && k < 10; k++) { const a = 0x19 + k * 9; rec[buf[a]] = { seek: buf.readUInt32LE(a + 1), size: buf.readUInt32LE(a + 5) }; }
    if (!rec[2]) throw new DwgError('DWG objektikaart puudub');
    mapData = buf.slice(rec[2].seek, rec[2].seek + rec[2].size); objData = buf;
  } else {
    const s = sectionsR2004(buf);
    mapData = s.read('AcDb:Handles'); objData = s.read('AcDb:AcDbObjects');
    if (!mapData || !objData) throw new DwgError('DWG-st ei leitud objektide sektsiooni.');
  }
  // objektikaart: käepide → asukoht
  const loc = new Map();
  for (let p = 0; p + 2 <= mapData.length;) {
    const start = p; const size = mapData.readUInt16BE(p); p += 2;
    if (size <= 2) break;
    let h = 0, l = 0;
    while (p - start < size && p < mapData.length) { const a = readUMC(mapData, p); p = a.pos; const b = readMC(mapData, p); p = b.pos; h += a.v; l += b.v; loc.set(h, l + base); }
    p = start + size + 2;
  }
  const decode = makeDecoder(ver, cp);
  const want = new Set([T.TEXT, T.ATTRIB, T.ATTDEF, T.INSERT, T.MINSERT, T.MTEXT, T.BLOCK_HEADER, T.BLOCK]);
  const objs = new Map(); let bad = 0, read = 0;
  for (const [h, at] of loc) {
    if (at < 0 || at >= objData.length) continue;
    let o; try { o = decode(objData, at, want); } catch (e) { bad++; continue; }
    if (!o || !want.has(o.type)) continue;
    read++;
    if (o.handle !== h) o.handle = h;
    objs.set(h, o);
  }
  // plokid
  // ploki nimed; anonüümsed (*D, *U, *T…) saavad unikaalse nime, dünaamilise ploki kuju (*U) saab algse ploki nime
  const raw = new Map(); for (const o of objs.values()) if (o.type === T.BLOCK_HEADER) raw.set(o.handle, o);
  const names = new Map(), keys = new Map();
  for (const [h, o] of raw) {
    const nm = o.name || '';
    const key = /^\*[A-Z]$/i.test(nm) || /^\*U/i.test(nm) ? nm + h.toString(16).toUpperCase() : nm;
    let eff = key;
    if (/^\*U/i.test(nm)) { const src = (o.eedH || []).map(x => raw.get(x)).find(b => b && b.name && !/^\*/.test(b.name)); if (src) eff = src.name; }
    names.set(h, eff); keys.set(h, key);
  }
  const blocks = new Map(); const byHandle = new Map();
  for (const [h, key] of keys) { const b = { name: key, base: (raw.get(h) && raw.get(h).base) || [0, 0], ents: [] }; byHandle.set(h, b); if (!/^\*(model|paper)_space/i.test(key)) blocks.set(key, b); }
  const attrsOf = new Map();
  for (const o of objs.values()) if (o.type === T.ATTRIB && o.owner) { if (!attrsOf.has(o.owner)) attrsOf.set(o.owner, []); attrsOf.get(o.owner).push(o); }
  const entities = [];
  const toEnt = o => {
    const typeName = { 1: 'TEXT', 2: 'ATTRIB', 3: 'ATTDEF', 7: 'INSERT', 8: 'INSERT', 44: 'MTEXT' }[o.type];
    const e = { type: typeName, text: o.text || '', x: o.x || 0, y: o.y || 0, h: o.h || 0, rot: o.rot || 0, sx: o.sx || 1, sy: o.sy || 1 };
    if (o.type === T.ATTRIB || o.type === T.ATTDEF) { e.tag = o.tag; e.flags = o.flags || 0; }
    if (o.type === T.INSERT || o.type === T.MINSERT) {
      e.name = names.get(o.block) || ''; e.block = keys.get(o.block) || e.name;
      const at = (attrsOf.get(o.handle) || []).map(a => ({ type: 'ATTRIB', tag: a.tag, text: a.text, flags: a.flags || 0, x: a.x, y: a.y, h: a.h, rot: a.rot }));
      e.attrs = at; e.follow = at.length > 0;
      if (o.type === T.MINSERT) e.count = Math.max(1, (o.cols || 1) * (o.rows || 1));
    }
    return e;
  };
  for (const o of objs.values()) {
    if (![T.TEXT, T.ATTDEF, T.INSERT, T.MINSERT, T.MTEXT].includes(o.type)) continue;
    const e = toEnt(o);
    if (o.space === 1 || o.space === 2) { entities.push(e); continue; }
    const owner = byHandle.get(o.owner);
    if (!owner) continue;
    if (/^\*(model|paper)_space/i.test(owner.name)) entities.push(e); else owner.ents.push(e);
  }
  return { blocks, entities, info: { versioon: vs, aasta: ver, objekte: loc.size, loetud: read, vigaseid: bad } };
}

module.exports = { parseDwg, DwgError, decompress2004, Bits, VERSIONS };
