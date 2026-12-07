'use strict';
// Minimaalne PDF-i kirjutaja ilma sõltuvusteta: A4 lehed, Helvetica ja Helvetica-Bold (WinAnsi – ka õ ä ö ü š ž),
// jooned, täidetud ristkülikud, JPEG-pildid. Koordinaadid punktides, nullpunkt lehe ülemises vasakus nurgas.
const zlib = require('zlib');

// Helvetica laiused (1/1000 em) märkidele 32..255 WinAnsi kodeeringus (Liberation Sans = Helveticaga mõõdult sama)
const W = {
  R: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,552,400,549,333,333,333,576,537,333,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,549,611,556,556,556,556,500,556,500],
  B: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,552,400,549,333,333,333,576,556,333,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,549,611,611,611,611,611,556,611,556]
};
const CP1252_HI = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const toCode = ch => { const c = ch.charCodeAt(0); if (c < 128 || (c >= 160 && c < 256)) return c; const i = CP1252_HI.indexOf(ch); return i >= 0 ? 128 + i : 63; };
const clean = s => String(s ?? '').replace(/[\u2018\u2019]/g, "'").replace(/\u2212/g, '-').replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[\r\t]/g, ' ');
const A4 = [595.28, 841.89];

function width(s, size, bold) { const t = W[bold ? 'B' : 'R']; let w = 0; for (const ch of clean(s)) { const c = toCode(ch); w += (c >= 32 ? t[c - 32] : 0) || 556; } return w * size / 1000; }
function wrap(s, size, bold, maxW) {
  const out = [];
  for (const para of clean(s).split('\n')) {
    const words = para.split(/ +/); let line = '';
    for (const w0 of words) {
      let w = w0;
      const cand = line ? line + ' ' + w : w;
      if (width(cand, size, bold) <= maxW) { line = cand; continue; }
      if (line) out.push(line);
      while (width(w, size, bold) > maxW && w.length > 1) { let k = w.length - 1; while (k > 1 && width(w.slice(0, k), size, bold) > maxW) k--; out.push(w.slice(0, k)); w = w.slice(k); }
      line = w;
    }
    out.push(line);
  }
  return out;
}
const pdfStr = s => { let o = '('; for (const ch of clean(s)) { const c = toCode(ch); if (c === 40 || c === 41 || c === 92) o += '\\' + String.fromCharCode(c); else if (c < 32 || c > 126) o += '\\' + c.toString(8).padStart(3, '0'); else o += String.fromCharCode(c); } return o + ')'; };
const rgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || '000000'); const n = parseInt(m ? m[1] : '000000', 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map(v => +v.toFixed(3)).join(' '); };
const f2 = v => +(+v).toFixed(2);

function jpegInfo(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('pole JPEG');
  let p = 2;
  while (p < buf.length) {
    if (buf[p] !== 0xff) { p++; continue; }
    const m = buf[p + 1]; const len = buf.readUInt16BE(p + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(p + 5), w: buf.readUInt16BE(p + 7), comps: buf[p + 9] };
    p += 2 + len;
  }
  throw new Error('JPEG mõõtmed puuduvad');
}

class Page {
  constructor(doc) { this.doc = doc; this.ops = []; this.imgs = new Set(); }
  text(x, y, s, o = {}) {
    const size = o.size || 10, bold = !!o.bold; let tx = x;
    if (o.align === 'right') tx = x - width(s, size, bold); else if (o.align === 'center') tx = x - width(s, size, bold) / 2;
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(o.color)} rg ${f2(tx)} ${f2(A4[1] - y - size * 0.8)} Td ${pdfStr(s)} Tj ET`);
  }
  // mitmerealine tekst; tagastab järgmise vaba y
  para(x, y, s, o = {}) { const size = o.size || 10, lh = o.lh || size * 1.3; for (const l of wrap(s, size, o.bold, o.width || 500)) { this.text(x, y, l, o); y += lh; } return y; }
  line(x1, y1, x2, y2, o = {}) { this.ops.push(`${f2(o.w || 0.6)} w ${rgb(o.color)} RG ${f2(x1)} ${f2(A4[1] - y1)} m ${f2(x2)} ${f2(A4[1] - y2)} l S`); }
  rect(x, y, w, h, o = {}) { this.ops.push(`${rgb(o.fill || '#ffffff')} rg ${f2(x)} ${f2(A4[1] - y - h)} ${f2(w)} ${f2(h)} re f`); }
  image(name, x, y, w, h) { this.imgs.add(name); this.ops.push(`q ${f2(w)} 0 0 ${f2(h)} ${f2(x)} ${f2(A4[1] - y - h)} cm /${name} Do Q`); }
}

class Pdf {
  constructor(meta = {}) { this.pages = []; this.images = new Map(); this.meta = meta; }
  page() { const p = new Page(this); this.pages.push(p); return p; }
  addJpeg(name, buf) { const i = jpegInfo(buf); this.images.set(name, Object.assign({ buf }, i)); return i; }
  toBuffer() {
    const objs = []; const add = s => { objs.push(s); return objs.length; };
    const cat = add(null), pagesId = add(null);
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const fb = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const imgIds = {};
    for (const [n, im] of this.images) imgIds[n] = add({ dict: `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : im.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode${im.comps === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''}`, data: im.buf });
    const kids = [];
    for (const p of this.pages) {
      const data = zlib.deflateSync(Buffer.from(p.ops.join('\n'), 'latin1'));
      const c = add({ dict: '<< /Filter /FlateDecode', data });
      const xo = [...p.imgs].map(n => `/${n} ${imgIds[n]} 0 R`).join(' ');
      kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${A4[0]} ${A4[1]}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${fb} 0 R >>${xo ? ` /XObject << ${xo} >>` : ''} >> /Contents ${c} 0 R >>`));
    }
    objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    const info = add(`<< /Title ${pdfStr(this.meta.title || '')} /Producer (RPE Pakkumised) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
    const parts = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]; let len = parts[0].length; const xref = [];
    objs.forEach((o, i) => {
      xref.push(len);
      const b = typeof o === 'string' ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1')
        : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${o.dict} /Length ${o.data.length} >>\nstream\n`, 'latin1'), o.data, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
      parts.push(b); len += b.length;
    });
    const xr = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${xref.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${info} 0 R >>\nstartxref\n${len}\n%%EOF\n`;
    parts.push(Buffer.from(xr, 'latin1'));
    return Buffer.concat(parts);
  }
}

module.exports = { Pdf, width, wrap, A4 };
