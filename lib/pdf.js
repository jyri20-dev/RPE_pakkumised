'use strict';
// Minimaalne PDF-i teksti lugeja ilma väliste sõltuvusteta.
// Toetab: tavalised ja objektivoogudes (ObjStm) olevad objektid, FlateDecode,
// Type0/Identity-H ja TrueType/Type1 fondid (ToUnicode CMap, WinAnsi).
// Skaneeritud PDF-ist (pilt) teksti ei saa.
const zlib = require('zlib');

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set('()<>[]{}/%'.split('').map(c => c.charCodeAt(0)));

class Lexer {
  constructor(buf, pos = 0) { this.b = buf; this.p = pos; }
  skip() {
    const b = this.b;
    for (;;) {
      while (this.p < b.length && WS.has(b[this.p])) this.p++;
      if (b[this.p] === 37) { while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++; continue; }
      break;
    }
  }
  token() {
    this.skip();
    const b = this.b; if (this.p >= b.length) return null;
    const c = b[this.p];
    if (c === 40) return { t: 'str', v: this.litString() };
    if (c === 60 && b[this.p + 1] === 60) { this.p += 2; return { t: '<<' }; }
    if (c === 62 && b[this.p + 1] === 62) { this.p += 2; return { t: '>>' }; }
    if (c === 60) return { t: 'str', v: this.hexString() };
    if (c === 91) { this.p++; return { t: '[' }; }
    if (c === 93) { this.p++; return { t: ']' }; }
    if (c === 123 || c === 125) { this.p++; return { t: 'op', v: String.fromCharCode(c) }; }
    if (c === 47) {
      this.p++; let s = this.p;
      while (this.p < b.length && !WS.has(b[this.p]) && !DELIM.has(b[this.p])) this.p++;
      return { t: 'name', v: b.slice(s, this.p).toString('latin1').replace(/#([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))) };
    }
    let s = this.p;
    while (this.p < b.length && !WS.has(b[this.p]) && !DELIM.has(b[this.p])) this.p++;
    if (s === this.p) { this.p++; return { t: 'op', v: String.fromCharCode(c) }; }
    const w = b.slice(s, this.p).toString('latin1');
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return { t: 'num', v: parseFloat(w) };
    return { t: 'op', v: w };
  }
  litString() {
    const b = this.b; this.p++; let depth = 1; const out = [];
    while (this.p < b.length) {
      let c = b[this.p++];
      if (c === 92) {
        c = b[this.p++];
        const map = { 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 };
        if (map[c] !== undefined) out.push(map[c]);
        else if (c >= 48 && c <= 55) {
          let o = c - 48;
          for (let k = 0; k < 2 && b[this.p] >= 48 && b[this.p] <= 55; k++) o = o * 8 + b[this.p++] - 48;
          out.push(o & 255);
        } else if (c === 13) { if (b[this.p] === 10) this.p++; }
        else if (c !== 10) out.push(c);
        continue;
      }
      if (c === 40) depth++;
      if (c === 41 && --depth === 0) break;
      out.push(c);
    }
    return Buffer.from(out);
  }
  hexString() {
    const b = this.b; this.p++; let s = '';
    while (this.p < b.length && b[this.p] !== 62) { const ch = String.fromCharCode(b[this.p++]); if (/[0-9a-f]/i.test(ch)) s += ch; }
    this.p++; if (s.length % 2) s += '0';
    return Buffer.from(s, 'hex');
  }
  // Loe üks PDF-objekt (dict, massiiv, viide jne)
  value(tok) {
    tok = tok || this.token(); if (!tok) return null;
    if (tok.t === '<<') {
      const d = {};
      for (;;) {
        const k = this.token(); if (!k || k.t === '>>') break;
        if (k.t !== 'name') continue;
        d[k.v] = this.value();
      }
      return d;
    }
    if (tok.t === '[') { const a = []; for (;;) { const t = this.token(); if (!t || t.t === ']') break; a.push(this.value(t)); } return a; }
    if (tok.t === 'num') {
      // viide "n g R"?
      const save = this.p; const t2 = this.token();
      if (t2 && t2.t === 'num') { const t3 = this.token(); if (t3 && t3.t === 'op' && t3.v === 'R') return { ref: tok.v }; }
      this.p = save; return tok.v;
    }
    if (tok.t === 'name') return { name: tok.v };
    if (tok.t === 'str') return tok.v;
    if (tok.t === 'op') return tok.v === 'true' ? true : tok.v === 'false' ? false : tok.v === 'null' ? null : tok.v;
    return null;
  }
}

function ascii85(data) {
  let s = data.toString('latin1').replace(/\s+/g, ''); if (s.startsWith('<~')) s = s.slice(2); const e = s.indexOf('~>'); if (e >= 0) s = s.slice(0, e);
  const out = []; let grp = [];
  const flush = n => { let v = 0; for (let i = 0; i < 5; i++) v = v * 85 + ((grp[i] === undefined ? 84 : grp[i])); const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b.slice(0, n - 1)); grp = []; };
  for (const ch of s) { if (ch === 'z' && !grp.length) { out.push(0, 0, 0, 0); continue; } const c = ch.charCodeAt(0) - 33; if (c < 0 || c > 84) continue; grp.push(c); if (grp.length === 5) flush(5); }
  if (grp.length > 1) flush(grp.length);
  return Buffer.from(out);
}
function inflate(data, dict) {
  let f = dict.Filter; const list = Array.isArray(f) ? f : f ? [f] : [];
  if (!list.length) return data;
  for (const x of list) {
    if (x.name === 'ASCII85Decode') data = ascii85(data);
    else if (x.name === 'FlateDecode') { try { data = zlib.inflateSync(data, { maxOutputLength: 80e6 }); } catch (e) { try { data = zlib.inflateRawSync(data.slice(2), { maxOutputLength: 80e6 }); } catch (e2) { return Buffer.alloc(0); } } }
    else return null; // pilte jms ei vaja
  }
  return data;
}

function loadObjects(buf) {
  const objs = new Map(); // nr -> {dict|value, stream}
  const re = /(\d+)\s+(\d+)\s+obj\b/g; const s = buf.toString('latin1');
  let m;
  const tStart = Date.now();
  while ((m = re.exec(s))) {
    if (Date.now() - tStart > 20000) throw new Error('PDF-i lugemine võttis liiga kaua (vigane fail?)');
    const lx = new Lexer(buf, m.index + m[0].length);
    const val = lx.value();
    let stream = null;
    lx.skip();
    if (buf.slice(lx.p, lx.p + 6).toString('latin1') === 'stream') {
      let p = lx.p + 6; if (buf[p] === 13) p++; if (buf[p] === 10) p++;
      let len = val && typeof val.Length === 'number' ? val.Length : -1;
      if (len < 0 || buf.slice(p + len, p + len + 20).toString('latin1').indexOf('endstream') < 0) {
        const e = s.indexOf('endstream', p); len = (e < 0 ? buf.length : e) - p; if (buf[p + len - 1] === 10) len--; if (buf[p + len - 1] === 13) len--;
      }
      stream = buf.slice(p, p + len);
      re.lastIndex = Math.max(re.lastIndex, p + Math.max(0, len));
    }
    objs.set(+m[1], { v: val, raw: stream });
  }
  // Objektivood
  for (const [, o] of [...objs]) {
    if (!o.raw || !o.v || !o.v.Type || o.v.Type.name !== 'ObjStm') continue;
    const data = inflate(o.raw, o.v); if (!data) continue;
    const n = o.v.N, first = o.v.First;
    const hl = new Lexer(data, 0); const pairs = [];
    for (let i = 0; i < n; i++) { const a = hl.token(), b = hl.token(); if (!a || !b) break; pairs.push([a.v, b.v]); }
    for (const [nr, off] of pairs) {
      if (objs.has(nr) && objs.get(nr).fromStm === undefined && objs.get(nr).v !== undefined) continue;
      const lx = new Lexer(data, first + off);
      objs.set(nr, { v: lx.value(), raw: null, fromStm: true });
    }
  }
  return objs;
}

function cmapFrom(data) {
  const s = data.toString('latin1'); const map = new Map(); let bytes = 1;
  const cs = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(s); if (cs) bytes = cs[1].length / 2;
  const hex2str = h => { const b = Buffer.from(h, 'hex'); let out = ''; for (let i = 0; i + 1 < b.length; i += 2) out += String.fromCharCode(b.readUInt16BE(i)); return out; };
  for (const blk of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) map.set(parseInt(m[1], 16), hex2str(m[2]));
  for (const blk of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
      const a = parseInt(m[1], 16), z = parseInt(m[2], 16);
      if (m[4] !== undefined) { const base = Buffer.from(m[4], 'hex'); for (let c = a; c <= z && c - a < 65536; c++) { const b = Buffer.from(base); b.writeUInt16BE((b.readUInt16BE(b.length - 2) + c - a) & 0xffff, b.length - 2); map.set(c, hex2str(b.toString('hex'))); } }
      else { const arr = [...m[5].matchAll(/<([0-9a-f]+)>/gi)].map(x => hex2str(x[1])); arr.forEach((v, i) => map.set(a + i, v)); }
    }
  }
  return { map, bytes };
}
const WIN = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
// MacRomanEncoding 0x80..0xFF
const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
// Glüüfinimi → Unicode (Adobe Glyph List-i vajalik osa; täpitähed liidetakse: otilde → õ, Scaron → Š)
const GLYPH = { space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", quoteright: '’', quoteleft: '‘',
  parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', minus: '−', period: '.', slash: '/', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>',
  question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~',
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', endash: '–', emdash: '—', quotedblleft: '“', quotedblright: '”',
  quotedblbase: '„', quotesinglbase: '‚', bullet: '•', ellipsis: '…', degree: '°', section: '§', paragraph: '¶', copyright: '©', registered: '®', trademark: '™', Euro: '€', euro: '€',
  multiply: '×', divide: '÷', plusminus: '±', mu: 'µ', periodcentered: '·', guillemotleft: '«', guillemotright: '»', guilsinglleft: '‹', guilsinglright: '›', germandbls: 'ß',
  AE: 'Æ', ae: 'æ', OE: 'Œ', oe: 'œ', Oslash: 'Ø', oslash: 'ø', Eth: 'Ð', eth: 'ð', Thorn: 'Þ', thorn: 'þ', dotlessi: 'ı', Lslash: 'Ł', lslash: 'ł', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl',
  nbspace: '\u00a0', nonbreakingspace: '\u00a0', sfthyphen: '\u00ad', softhyphen: '\u00ad', exclamdown: '¡', questiondown: '¿', cent: '¢', sterling: '£', yen: '¥', currency: '¤', brokenbar: '¦',
  dieresis: '¨', ordfeminine: 'ª', ordmasculine: 'º', logicalnot: '¬', macron: '¯', acute: '´', cedilla: '¸', twosuperior: '²', threesuperior: '³', onesuperior: '¹', onequarter: '¼', onehalf: '½',
  threequarters: '¾', dagger: '†', daggerdbl: '‡', perthousand: '‰', florin: 'ƒ', circumflex: 'ˆ', tilde: '˜', caron: 'ˇ', ring: '˚', breve: '˘', dotaccent: '˙', ogonek: '˛', hungarumlaut: '˝' };
const ACC = { acute: '\u0301', grave: '\u0300', circumflex: '\u0302', dieresis: '\u0308', tilde: '\u0303', ring: '\u030a', cedilla: '\u0327', caron: '\u030c', macron: '\u0304', ogonek: '\u0328', dotaccent: '\u0307', breve: '\u0306', hungarumlaut: '\u030b', commaaccent: '\u0326' };
function glyphUni(n) {
  if (!n) return undefined;
  n = n.replace(/\.[\w.]+$/, '');
  if (GLYPH[n] !== undefined) return GLYPH[n];
  if (/^[A-Za-z]$/.test(n)) return n;
  let m = /^uni([0-9A-Fa-f]{4,})$/.exec(n); if (m) return m[1].match(/.{4}/g).map(h => String.fromCharCode(parseInt(h, 16))).join('');
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(n); if (m) return String.fromCodePoint(parseInt(m[1], 16));
  m = /^([A-Za-z])(acute|grave|circumflex|dieresis|tilde|ring|cedilla|caron|macron|ogonek|dotaccent|breve|hungarumlaut|commaaccent)$/.exec(n);
  if (m) return (m[1] + ACC[m[2]]).normalize('NFC');
  return undefined;
}
// Lihtfondi kodeeringutabel (BaseEncoding + Differences)
function encodingTable(enc) {
  const base = enc && (enc.name || (enc.BaseEncoding && enc.BaseEncoding.name));
  const t = new Array(256).fill(undefined);
  if (base === 'MacRomanEncoding') for (let c = 0; c < 256; c++) t[c] = c < 128 ? String.fromCharCode(c) : MAC[c - 128];
  else if (base === 'StandardEncoding') { for (let c = 32; c < 127; c++) t[c] = String.fromCharCode(c); t[0x27] = '’'; t[0x60] = '‘'; }
  const diff = enc && Array.isArray(enc.Differences) ? enc.Differences : null;
  if (diff) { let code = 0; for (const d of diff) { if (typeof d === 'number') code = d; else if (d && d.name !== undefined) { const u = glyphUni(d.name); if (u !== undefined) t[code] = u; code++; } } }
  return t;
}
// Ligatuurid, privaatala täpploendi märgid (Wingdings/Symbol), poolitusmärk
const LIG = { '\ufb00': 'ff', '\ufb01': 'fi', '\ufb02': 'fl', '\ufb03': 'ffi', '\ufb04': 'ffl', '\ufb05': 'st', '\ufb06': 'st', '\uf0b7': '•', '\uf0a7': '▪', '\uf076': '•', '\uf0d8': '•', '\uf0fc': '✓', '\uf02d': '-' };
const fixChars = s => s.replace(/[\ufb00-\ufb06\uf0b7\uf0a7\uf076\uf0d8\uf0fc\uf02d]/g, c => LIG[c]);

// Lehekülje päised ja jalused (≥3 lehte): korduvad read lehe alguses/lõpus → jäta alles ainult esimene esinemine
function stripFurniture(pages) {
  if (pages.length < 3) return pages;
  const Z = 6; const key = l => l.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const zone = lines => new Set([...lines.slice(0, Z), ...lines.slice(-Z)].map(key).filter(k => k.length >= 3 || /^[#\s|/–-]+$/.test(k) && /#/.test(k)));
  const split = pages.map(p => p.split('\n'));
  const cnt = new Map(); for (const ls of split) for (const k of zone(ls)) cnt.set(k, (cnt.get(k) || 0) + 1);
  const need = Math.max(3, Math.ceil(pages.length * 0.5));
  const furn = new Set([...cnt].filter(([, n]) => n >= need).map(([k]) => k));
  if (!furn.size) return pages;
  const seen = new Set();
  return split.map(ls => {
    const n = ls.length;
    return ls.filter((l, i) => { if (i >= Z && i < n - Z) return true; const k = key(l); if (!furn.has(k)) return true; if (seen.has(k)) return false; seen.add(k); return true; }).join('\n');
  });
}

// runsOut (valikuline massiiv): sinna lisatakse iga tekstijupp koos asukoha, suuna ja suurusega { page, text, x, y, angle, size }.
function pdfText(buf, maxPages = 300, runsOut = null) {
  const objs = loadObjects(buf);
  const get = v => { let g = 0; while (v && typeof v === 'object' && v.ref !== undefined && g++ < 20) { const o = objs.get(v.ref); v = o ? o.v : null; } return v; };
  const streamOf = v => { const o = v && v.ref !== undefined ? objs.get(v.ref) : null; if (!o || !o.raw) return null; return inflate(o.raw, o.v || {}); };
  // Väikese RGB pildi värvid: kollase/punase/sinise osakaal (märgipiktogrammi äratundmiseks)
  const imageColors = (ref, xo) => {
    try {
      const W = +xo.Width, H = +xo.Height; if (!(W * H > 0 && W * H < 400000) || +(xo.BitsPerComponent || 8) !== 8) return {};
      const cs = xo.ColorSpace && xo.ColorSpace.name; if (cs !== 'DeviceRGB') return {};
      const o = objs.get(ref.ref); if (!o || !o.raw) return {};
      const d = inflate(o.raw, o.v || {}); if (!d || d.length < W * H * 3) return {};
      let y = 0, r = 0, b = 0, n = 0;
      for (let i = 0; i < W * H * 3; i += 3 * Math.max(1, Math.floor(W * H / 20000))) { const R = d[i], G = d[i + 1], B = d[i + 2]; n++; if (R > 190 && G > 150 && B < 110) y++; else if (R > 170 && G < 90 && B < 90) r++; else if (B > 140 && R < 120) b++; }
      return n ? { yellow: y / n, red: r / n, blue: b / n } : {};
    } catch (e) { return {}; }
  };
  const fontCache = new Map();
  // Font: baitide arv koodis, ToUnicode, lihtfondi kodeering (Differences) ja laiused (sõnavahede tuvastamiseks)
  const font = ref => {
    const key = ref && ref.ref !== undefined ? ref.ref : JSON.stringify(ref);
    if (fontCache.has(key)) return fontCache.get(key);
    const d = get(ref) || {}; const f = { bytes: 1, map: null, enc: null, w: null, dw: 0, fm: 0.001 };
    const type0 = d.Subtype && d.Subtype.name === 'Type0';
    if (type0) f.bytes = 2;
    if (d.ToUnicode) { const cm = streamOf(d.ToUnicode); if (cm) { const c = cmapFrom(cm); f.map = c.map; if (type0) f.bytes = c.bytes || 2; } }
    try {
      if (!type0) {
        const enc = get(d.Encoding); if (enc && (enc.name || enc.Differences || enc.BaseEncoding)) f.enc = encodingTable(enc.name ? enc : Object.assign({}, enc, { Differences: get(enc.Differences) }));
        const ws = get(d.Widths); const fc = +get(d.FirstChar) || 0;
        if (Array.isArray(ws)) { f.w = new Map(); ws.forEach((w, i) => { const v = +get(w); if (v > 0) f.w.set(fc + i, v); }); }
        if (d.Subtype && d.Subtype.name === 'Type3' && Array.isArray(d.FontMatrix)) f.fm = Math.abs(+d.FontMatrix[0]) || 0.001;
      } else {
        const ds = get(d.DescendantFonts); const df = get(Array.isArray(ds) ? ds[0] : null) || {};
        f.dw = +get(df.DW) || 1000; f.w = new Map();
        const W = get(df.W);
        if (Array.isArray(W)) for (let i = 0; i < W.length;) {
          const c0 = +get(W[i]); const nx = get(W[i + 1]);
          if (Array.isArray(nx)) { nx.forEach((w, j) => f.w.set(c0 + j, +get(w))); i += 2; }
          else { const c1 = +nx, w = +get(W[i + 2]); for (let c = c0; c <= c1 && c - c0 < 65536; c++) f.w.set(c, w); i += 3; }
        }
      }
    } catch (e) { /* laiused pole hädavajalikud */ }
    fontCache.set(key, f); return f;
  };
  const decode = (f, b) => {
    let s = '';
    if (f.bytes === 2) { for (let i = 0; i + 1 < b.length; i += 2) { const c = b.readUInt16BE(i); s += f.map && f.map.has(c) ? f.map.get(c) : (!f.map && c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ''); } return s; }
    for (const c of b) s += f.map && f.map.has(c) ? f.map.get(c) : (f.enc && f.enc[c] !== undefined ? f.enc[c] : (WIN[c] || String.fromCharCode(c)));
    return s;
  };
  // Stringi laius tekstiruumis (ilma fondi suuruseta) ja kas laiused on teada; ts = { tc, tw, th, fs }
  const measure = (f, b, ts) => {
    let w = 0, known = !!f.w; const step = f.bytes === 2 ? 2 : 1;
    for (let i = 0; i + step - 1 < b.length; i += step) {
      const c = step === 2 ? b.readUInt16BE(i) : b[i];
      let gw = f.w ? f.w.get(c) : undefined; if (gw === undefined) { gw = f.bytes === 2 ? f.dw : 0; if (!gw) { gw = 500; known = false; } }
      w += (gw * (f.bytes === 2 ? 0.001 : f.fm)) * ts.fs + ts.tc + (step === 1 && c === 32 ? ts.tw : 0);
    }
    return { w: w * ts.th, known };
  };
  // Lehed õiges järjekorras
  const pages = [];
  const cat = [...objs.values()].find(o => o.v && o.v.Type && o.v.Type.name === 'Catalog');
  const walk = (node, inh, depth) => {
    const n = get(node); if (!n || depth > 30) return;
    const res = n.Resources ? n.Resources : inh;
    if (n.Type && n.Type.name === 'Pages') for (const k of (get(n.Kids) || [])) walk(k, res, depth + 1);
    else pages.push({ n, res });
  };
  if (cat) walk(cat.v.Pages, null, 0);
  const out = [];
  let pageNo = 0;
  for (const { n, res } of pages.slice(0, maxPages)) {
    pageNo++;
    const r = get(res) || {}; const fonts = get(r.Font) || {};
    const cv = n.Contents; let list;
    if (Array.isArray(cv)) list = cv; else { const g = get(cv); list = Array.isArray(g) ? g : [cv]; }
    const data = Buffer.concat(list.map(c => streamOf(c) || Buffer.alloc(0)).map(b => Buffer.concat([b, Buffer.from('\n')])));
    out.push(fixChars(contentText(data, r, pageNo, null, 0)).replace(/\u00ad\n/g, '').replace(/\u00ad/g, ''));
  }
  // Lehevahetus keset lauset (eelmine leht ei lõpe lausemärgiga, järgmine algab tekstiga) → tavaline reavahetus
  return stripFurniture(out).reduce((acc, p, i) => !i ? p : acc + (/[^.!?:;\s]$/.test(acc) && /^[\p{L}\d(„"“]/u.test(p) ? '\n' : '\n\f\n') + p, '');

  function contentText(data, resDict, pageNo, ctm0, depth) {
    const fonts = get(resDict.Font) || {}; const fontByName = name => font(fonts[name]); const xobjs = get(resDict.XObject) || {};
    const lx = new Lexer(data); const stack = []; let f = { bytes: 1, map: null }; let line = ''; const lines = [];
    const flush = () => { if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim()); line = ''; pen = null; };
    // Tekstijuppide asukoht: tekstimaatriks, lehe maatriks ja tekstirea algus
    const I = [1, 0, 0, 1, 0, 0];
    const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
    let ctm = ctm0 || I, tm = I, tlm = I, lead = 0, fsize = 1; const ctmStack = [];
    // Täpne tekstimaatriks (fondi laiustega) rea- ja sõnavahede jaoks; tm (ligikaudne) jääb märgiloenduri runs[] jaoks samaks
    let tmP = I; const ts = { tc: 0, tw: 0, th: 1, fs: 1 }; const tsStack = [];
    let pen = null; // eelmise tekstijupi lõpp: { x, y, a (suund), size, known }
    const nums = (k) => { const r = []; for (let i = stack.length - k; i < stack.length; i++) { const x = stack[i]; if (!x || x.t !== 'num') return null; r.push(x.v); } return r; };
    const track = (op) => {
      if (op === 'q') { ctmStack.push(ctm); tsStack.push(Object.assign({}, ts)); }
      else if (op === 'Q') { if (ctmStack.length) ctm = ctmStack.pop(); if (tsStack.length) Object.assign(ts, tsStack.pop()); }
      else if (op === 'cm') { const v = nums(6); if (v) ctm = mul(v, ctm); }
      else if (op === 'BT') { tm = I; tlm = I; tmP = I; }
      else if (op === 'Tm') { const v = nums(6); if (v) { tm = v; tlm = v; tmP = v; } }
      else if (op === 'Td' || op === 'TD') { const v = nums(2); if (v) { if (op === 'TD') lead = -v[1]; tlm = mul([1, 0, 0, 1, v[0], v[1]], tlm); tm = tlm; tmP = tlm; } }
      else if (op === 'T*' || op === "'" || op === '"') { tlm = mul([1, 0, 0, 1, 0, -lead], tlm); tm = tlm; tmP = tlm; if (op === '"') { const v = (() => { const x = stack[stack.length - 3], y = stack[stack.length - 2]; return x && y && x.t === 'num' && y.t === 'num' ? [x.v, y.v] : null; })(); if (v) { ts.tw = v[0]; ts.tc = v[1]; } } }
      else if (op === 'TL') { const v = nums(1); if (v) lead = v[0]; }
      else if (op === 'Tf') { const v = nums(1); if (v) { fsize = v[0]; ts.fs = v[0]; } }
      else if (op === 'Tc') { const v = nums(1); if (v) ts.tc = v[0]; }
      else if (op === 'Tw') { const v = nums(1); if (v) ts.tw = v[0]; }
      else if (op === 'Tz') { const v = nums(1); if (v) ts.th = v[0] / 100; }
    };
    const emit = (txt) => {
      if (!runsOut || !txt) return;
      const full = mul(tm, ctm); const sz = Math.abs(fsize) * (Math.hypot(full[2], full[3]) || Math.hypot(full[0], full[1]));
      if (txt.trim()) runsOut.push({ page: pageNo, text: txt, x: full[4], y: full[5], angle: Math.atan2(full[1], full[0]) * 180 / Math.PI, size: sz });
      tm = mul([1, 0, 0, 1, txt.length * 0.55 * Math.abs(fsize), 0], tm); // ligikaudne edasiliikumine
    };
    // Uue tekstijupi algus: kas sama rida (ja kas vaja tühikut) või uus rida – asukoha järgi
    const place = () => {
      const full = mul(tmP, ctm); const a = Math.atan2(full[1], full[0]);
      const size = Math.abs(ts.fs) * (Math.hypot(full[2], full[3]) || 1);
      if (pen && line) {
        let da = Math.abs(a - pen.a) * 180 / Math.PI; if (da > 180) da = 360 - da;
        const dx = full[4] - pen.x, dy = full[5] - pen.y;
        const along = dx * Math.cos(pen.a) + dy * Math.sin(pen.a), perp = -dx * Math.sin(pen.a) + dy * Math.cos(pen.a);
        const em = Math.max(size, pen.size) || 1;
        if (da > 3 || Math.abs(perp) > 0.6 * em || (pen.known && along < -1.5 * em) || along > 40 * em) flush();
        else if (along > (pen.known ? 0.18 : 0.6) * em && !/\s$/.test(line)) line += ' ';
      }
      return { full, a, size };
    };
    const advance = (b, pos, extra) => { // b = baidid; extra = TJ nihe tekstiruumis
      const m = measure(f, b, ts); const dx = m.w + (extra || 0);
      tmP = mul([1, 0, 0, 1, dx, 0], tmP);
      const end = mul(tmP, ctm);
      pen = { x: end[4], y: end[5], a: pos.a, size: pos.size, known: m.known };
      return m.known;
    };
    for (let guard = 0; guard < 2e6; guard++) {
      const t = lx.token(); if (!t) break;
      if (t.t !== 'op') { if (t.t === '[') { const arr = []; for (;;) { const x = lx.token(); if (!x || x.t === ']') break; arr.push(x); } stack.push({ arr }); } else if (t.t === '<<') { lx.p -= 2; lx.value(); } else stack.push(t); continue; }
      const op = t.v;
      track(op);
      if (op === 'Do' && depth < 12) { const nm = stack[stack.length - 1]; const ref = nm && nm.t === 'name' ? xobjs[nm.v] : null; const xo = get(ref);
        if (xo && xo.Subtype && xo.Subtype.name === 'Form') { const body = streamOf(ref); if (body) { const mx = Array.isArray(xo.Matrix) && xo.Matrix.length === 6 ? xo.Matrix.map(Number) : I;
          const sub = contentText(body, get(xo.Resources) || resDict, pageNo, mul(mx, ctm), depth + 1); if (sub) { flush(); lines.push(sub); } } }
        // Pildid (nt sildita märgipiktogrammid): asukoht ja suurus märgiloendurile
        else if (runsOut && xo && xo.Subtype && xo.Subtype.name === 'Image') { const w = Math.hypot(ctm[0], ctm[1]), h = Math.hypot(ctm[2], ctm[3]); runsOut.push(Object.assign({ page: pageNo, image: true, x: ctm[4], y: ctm[5], w, h, px: [+xo.Width || 0, +xo.Height || 0], text: '' }, imageColors(ref, xo))); }
        stack.length = 0; continue; }
      if (op === 'BI') { const e = data.indexOf('EI', lx.p); lx.p = e < 0 ? data.length : e + 2; stack.length = 0; continue; }
      if (op === 'Tf') { const nm = stack[stack.length - 2]; if (nm && nm.t === 'name') f = fontByName(nm.v); }
      else if (op === 'Tj' || op === "'" || op === '"') { if (op !== 'Tj') flush(); const s = stack[stack.length - 1]; if (s && s.t === 'str') { const pos = place(); const d = decode(f, s.v); line += d; advance(s.v, pos); emit(d); } }
      else if (op === 'TJ') { const a = stack[stack.length - 1]; if (a && a.arr) { const pos = place(); let run = ''; let known = true;
        for (const x of a.arr) {
          if (x.t === 'str') { const d = decode(f, x.v); line += d; run += d; if (!advance(x.v, pos)) known = false; }
          else if (x.t === 'num') { const dx = -x.v / 1000 * ts.fs * ts.th; tmP = mul([1, 0, 0, 1, dx, 0], tmP); const end = mul(tmP, ctm); if (pen) { pen.x = end[4]; pen.y = end[5]; } if (x.v < -180) { line += ' '; run += ' '; } }
        }
        if (pen) pen.known = known; emit(run); } }
      stack.length = 0;
    }
    flush();
    return lines.join('\n');
  }
}

module.exports = { pdfText };
