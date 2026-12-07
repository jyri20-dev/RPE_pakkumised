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

function inflate(data, dict) {
  let f = dict.Filter; if (Array.isArray(f)) f = f[0];
  if (!f) return data;
  if (f.name === 'FlateDecode') { try { return zlib.inflateSync(data, { maxOutputLength: 80e6 }); } catch (e) { try { return zlib.inflateRawSync(data.slice(2), { maxOutputLength: 80e6 }); } catch (e2) { return Buffer.alloc(0); } } }
  return null; // pilte jms ei vaja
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
const WIN = { 0x80: '€', 0x82: '‚', 0x84: '„', 0x85: '…', 0x8a: 'Š', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x99: '™', 0x9a: 'š', 0x9e: 'ž' };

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
  const font = ref => {
    const key = ref && ref.ref !== undefined ? ref.ref : JSON.stringify(ref);
    if (fontCache.has(key)) return fontCache.get(key);
    const d = get(ref) || {}; const f = { bytes: 1, map: null };
    if (d.Subtype && d.Subtype.name === 'Type0') f.bytes = 2;
    if (d.ToUnicode) { const cm = streamOf(d.ToUnicode); if (cm) { const c = cmapFrom(cm); f.map = c.map; if (d.Subtype && d.Subtype.name === 'Type0') f.bytes = c.bytes || 2; } }
    fontCache.set(key, f); return f;
  };
  const decode = (f, b) => {
    let s = '';
    if (f.bytes === 2) { for (let i = 0; i + 1 < b.length; i += 2) { const c = b.readUInt16BE(i); s += f.map && f.map.has(c) ? f.map.get(c) : (!f.map && c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : ''); } return s; }
    for (const c of b) s += f.map && f.map.has(c) ? f.map.get(c) : (WIN[c] || String.fromCharCode(c));
    return s;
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
    out.push(contentText(data, r, pageNo, null, 0));
  }
  return out.join('\n\f\n');

  function contentText(data, resDict, pageNo, ctm0, depth) {
    const fonts = get(resDict.Font) || {}; const fontByName = name => font(fonts[name]); const xobjs = get(resDict.XObject) || {};
    const lx = new Lexer(data); const stack = []; let f = { bytes: 1, map: null }; let line = ''; const lines = []; let lastY = null;
    const flush = () => { if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim()); line = ''; };
    // Tekstijuppide asukoht (ainult kui runsOut on antud): tekstimaatriks, lehe maatriks ja tekstirea algus
    const I = [1, 0, 0, 1, 0, 0];
    const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
    let ctm = ctm0 || I, tm = I, tlm = I, lead = 0, fsize = 1; const ctmStack = [];
    const nums = (k) => { const r = []; for (let i = stack.length - k; i < stack.length; i++) { const x = stack[i]; if (!x || x.t !== 'num') return null; r.push(x.v); } return r; };
    const track = (op) => {
      if (op === 'q') ctmStack.push(ctm);
      else if (op === 'Q') { if (ctmStack.length) ctm = ctmStack.pop(); }
      else if (op === 'cm') { const v = nums(6); if (v) ctm = mul(v, ctm); }
      else if (op === 'BT') { tm = I; tlm = I; }
      else if (op === 'Tm') { const v = nums(6); if (v) { tm = v; tlm = v; } }
      else if (op === 'Td' || op === 'TD') { const v = nums(2); if (v) { if (op === 'TD') lead = -v[1]; tlm = mul([1, 0, 0, 1, v[0], v[1]], tlm); tm = tlm; } }
      else if (op === 'T*' || op === "'" || op === '"') { tlm = mul([1, 0, 0, 1, 0, -lead], tlm); tm = tlm; }
      else if (op === 'TL') { const v = nums(1); if (v) lead = v[0]; }
      else if (op === 'Tf') { const v = nums(1); if (v) fsize = v[0]; }
    };
    const emit = (txt) => {
      if (!runsOut || !txt) return;
      const full = mul(tm, ctm); const sz = Math.abs(fsize) * (Math.hypot(full[2], full[3]) || Math.hypot(full[0], full[1]));
      if (txt.trim()) runsOut.push({ page: pageNo, text: txt, x: full[4], y: full[5], angle: Math.atan2(full[1], full[0]) * 180 / Math.PI, size: sz });
      tm = mul([1, 0, 0, 1, txt.length * 0.55 * Math.abs(fsize), 0], tm); // ligikaudne edasiliikumine
    };
    for (let guard = 0; guard < 2e6; guard++) {
      const t = lx.token(); if (!t) break;
      if (t.t !== 'op') { if (t.t === '[') { const arr = []; for (;;) { const x = lx.token(); if (!x || x.t === ']') break; arr.push(x); } stack.push({ arr }); } else if (t.t === '<<') { lx.p -= 2; lx.value(); } else stack.push(t); continue; }
      const op = t.v;
      if (runsOut) track(op);
      if (op === 'Do' && depth < 12) { const nm = stack[stack.length - 1]; const ref = nm && nm.t === 'name' ? xobjs[nm.v] : null; const xo = get(ref);
        if (xo && xo.Subtype && xo.Subtype.name === 'Form') { const body = streamOf(ref); if (body) { const mx = Array.isArray(xo.Matrix) && xo.Matrix.length === 6 ? xo.Matrix.map(Number) : I;
          const sub = contentText(body, get(xo.Resources) || resDict, pageNo, mul(mx, ctm), depth + 1); if (sub) { flush(); lines.push(sub); } } }
        // Pildid (nt sildita märgipiktogrammid): asukoht ja suurus märgiloendurile
        else if (runsOut && xo && xo.Subtype && xo.Subtype.name === 'Image') { const w = Math.hypot(ctm[0], ctm[1]), h = Math.hypot(ctm[2], ctm[3]); runsOut.push(Object.assign({ page: pageNo, image: true, x: ctm[4], y: ctm[5], w, h, px: [+xo.Width || 0, +xo.Height || 0], text: '' }, imageColors(ref, xo))); }
        stack.length = 0; continue; }
      if (op === 'BI') { const e = data.indexOf('EI', lx.p); lx.p = e < 0 ? data.length : e + 2; stack.length = 0; continue; }
      if (op === 'Tf') { const nm = stack[stack.length - 2]; if (nm && nm.t === 'name') f = fontByName(nm.v); }
      else if (op === 'Tj' || op === "'" || op === '"') { if (op !== 'Tj') flush(); const s = stack[stack.length - 1]; if (s && s.t === 'str') { const d = decode(f, s.v); line += d; emit(d); } }
      else if (op === 'TJ') { const a = stack[stack.length - 1]; if (a && a.arr) { let run = ''; for (const x of a.arr) { if (x.t === 'str') { const d = decode(f, x.v); line += d; run += d; } else if (x.t === 'num' && x.v < -180) { line += ' '; run += ' '; } } emit(run); } }
      else if (op === 'Td' || op === 'TD') { const y = stack[stack.length - 1]; if (y && y.t === 'num' && Math.abs(y.v) > 1) flush(); else if (line && !line.endsWith(' ')) line += ''; }
      else if (op === 'Tm') { const y = stack[stack.length - 1]; if (y && y.t === 'num') { if (lastY !== null && Math.abs(y.v - lastY) > 1) flush(); lastY = y.v; } }
      else if (op === 'T*') flush();
      else if (op === 'ET') { /* rida jätkub võib-olla järgmises plokis */ }
      stack.length = 0;
    }
    flush();
    return lines.join('\n');
  }
}

module.exports = { pdfText };
