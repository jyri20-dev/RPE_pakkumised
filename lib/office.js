'use strict';
// xlsx (kululoend) ja docx (eritingimused) lugemine ning kululoendi hindade tagasi kirjutamine.
const { readZip, writeZip } = require('./zip');

const unx = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Exceli _xHHHH_ kodeering (nt _x000D_ = reavahetus)
const unxl = s => s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
const colNum = c => c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? unx(m[1]) : null; };
const splitRef = ref => { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref); return m ? [m[1], +m[2]] : [null, 0]; };
const isTrue = v => v === '1' || v === 'true';

// SpreadsheetML võib olla nimeruumi eesliitega (<x:row>, nt .NET OpenXML SDK / ERP eksport) → tavakuju
function unprefix(xml) {
  const m = /xmlns:(\w+)="(?:http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/spreadsheetml\/main)"/.exec(xml);
  if (!m) return xml;
  const p = m[1];
  let x = xml.replace(new RegExp(`<(/?)${p}:`, 'g'), '<$1');
  const root = /<[A-Za-z][^>]*>/.exec(x.replace(/^<\?xml[^>]*>/, ''));
  if (root && !/\sxmlns="/.test(root[0])) x = x.replace(`xmlns:${p}=`, 'xmlns=');
  return x;
}
const zget = (z, name) => { const b = z.get(name); return b ? unprefix(b.toString('utf8')) : ''; };

// ---------- värvid ----------
// Teema värvid (xl/theme/theme1.xml): Exceli indeks 0=lt1, 1=dk1, 2=lt2, 3=dk2, 4..9=accent1..6, 10=hlink, 11=folHlink
function themeColors(z) {
  const x = (z.get('xl/theme/theme1.xml') || '').toString('utf8');
  const get = n => { const m = new RegExp(`<a:${n}>([\\s\\S]*?)</a:${n}>`).exec(x); if (!m) return null; const v = /(?:srgbClr val|lastClr)="([0-9A-Fa-f]{6})"/.exec(m[1]); return v ? v[1] : null; };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(get);
}
// Exceli vaikepalett (indexed 0..63); 64 = süsteemi esiplaan, 65 = süsteemi taust
const PALETTE = ('000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
  '800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF ' +
  '000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 ' +
  '3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333').split(' ');
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  if (!s) return [l, l, l].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = ((t % 360) + 360) % 360 / 360; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 120), f(h), f(h - 120)].map(v => Math.round(v * 255));
}
// Exceli tint muudab HSL heledust (mitte RGB-d lineaarselt)
function applyTint(hex, tint) {
  if (!tint) return hex;
  const [h, s, l] = rgb2hsl(...[0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)));
  const l2 = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return hsl2rgb(h, s, Math.max(0, Math.min(1, l2))).map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}
// Kollane = kollasest kuldseni (toon u 40–70°), hele ja selgelt värviline: FFFF00, FFFF99, FFFFCC, FFF2CC, FFE699, FFC000 …
// Mitte: virsik/oranž (FDE9D9, FF9900), beež (EEECE1), peaaegu valge (FFFFF0), kollakasroheline (99CC00).
function isYellowRgb(hex) {
  if (!hex || !/^[0-9A-Fa-f]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx < 190 || mx - mn < 40) return false;
  const h = rgb2hsl(r, g, b)[0];
  return h >= 40 && h <= 70;
}
function colorHex(tag, theme, palette) {
  const rgb = attr(tag, 'rgb'), idx = attr(tag, 'indexed'), th = attr(tag, 'theme'), tint = parseFloat(attr(tag, 'tint') || '0');
  const hex = rgb ? rgb.slice(-6) : idx !== null ? (+idx === 65 ? 'FFFFFF' : +idx === 64 ? '000000' : palette[+idx]) : th !== null && theme ? theme[+th] : null;
  return hex ? applyTint(hex.toUpperCase(), tint) : null;
}
function fillColor(fillXml, theme, palette) {
  if (/<gradientFill/.test(fillXml)) { const s = /<stop\b[\s\S]*?(<color\b[^>]*\/?>)/.exec(fillXml); return s ? colorHex(s[1], theme, palette) : null; }
  const pf = /<patternFill\b[^>]*>/.exec(fillXml);
  if (!pf || attr(pf[0], 'patternType') !== 'solid') return null;
  const fg = /<fgColor\b[^>]*\/?>/.exec(fillXml); if (!fg) return null;
  return colorHex(fg[0], theme, palette);
}

// ---------- töövihiku lugemine ----------
function sheetList(z) {
  const wb = zget(z, 'xl/workbook.xml');
  const rels = (z.get('xl/_rels/workbook.xml.rels') || '').toString('utf8');
  const relMap = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
  return [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const rid = attr(m[0], 'r:id') || (/\s\w+:id="([^"]*)"/.exec(m[0]) || [])[1];
    const t = (relMap[rid] || '').replace(/^\/?xl\//, '').replace(/^\.?\//, '');
    return { name: attr(m[0], 'name'), path: 'xl/' + t, state: attr(m[0], 'state') || 'visible' };
  });
}

function sharedStrings(z) {
  const ss = [];
  for (const m of zget(z, 'xl/sharedStrings.xml').matchAll(/<si\b[^>]*\/>|<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const body = (m[1] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''); // foneetiline lisatekst välja
    ss.push(unxl(unx([...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''))));
  }
  return ss;
}

function styleInfo(z) {
  const st = zget(z, 'xl/styles.xml');
  const theme = themeColors(z);
  let palette = PALETTE;
  const ic = /<indexedColors>([\s\S]*?)<\/indexedColors>/.exec(st);
  if (ic) { const cust = [...ic[1].matchAll(/<rgbColor\b[^>]*rgb="([0-9A-Fa-f]{6,8})"/g)].map(m => m[1].slice(-6).toUpperCase()); if (cust.length) palette = cust; }
  const fillsXml = (/<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(st) || [])[1] || '';
  const fills = [...fillsXml.matchAll(/<fill\b[^>]*\/>|<fill\b[^>]*>[\s\S]*?<\/fill>/g)].map(m => fillColor(m[0], theme, palette));
  const xfs = [...((/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st) || [])[1] || '').matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)]
    .map(m => fills[+(attr(m[0], 'fillId') || 0)] || null);
  // Tingimusvormingu (conditional formatting) stiilid: dxf täide – värv on bgColor-is (patternType võib puududa)
  const dxfYellow = [...((/<dxfs\b[^>]*>([\s\S]*?)<\/dxfs>/.exec(st) || [])[1] || '').matchAll(/<dxf\b[^>]*\/>|<dxf\b[^>]*>[\s\S]*?<\/dxf>/g)].map(m => {
    const pf = /<patternFill\b[^>]*?(?:\/>|>[\s\S]*?<\/patternFill>)/.exec(m[0]); if (!pf || /patternType="none"/.test(pf[0])) return false;
    const c = /<bgColor\b[^>]*\/?>/.exec(pf[0]) || /<fgColor\b[^>]*\/?>/.exec(pf[0]);
    return !!c && isYellowRgb(colorHex(c[0], theme, palette));
  });
  return { color: xfs, yellow: xfs.map(isYellowRgb), dxfYellow };
}

// Jagatud valemi (t="shared") viidete nihutamine konkreetsele lahtrile (jutumärkides teksti ei puuduta)
function shiftFormula(f, dr, dc) {
  if (!dr && !dc) return f;
  return f.split(/("(?:[^"]|"")*")/).map((part, i) => i % 2 ? part : part.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g,
    (m, a, c, b, r) => (a ? '$' + c : colName(colNum(c) + dc)) + (b ? '$' + r : String(+r + dr)))).join('');
}
function cellFormula(inner, cn, r, colNo, shared) {
  const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner); if (!fm) return undefined;
  const fa = '<f' + fm[1] + '>'; let ft = fm[2] !== undefined ? unx(fm[2]) : '';
  if (attr(fa, 't') === 'shared' && attr(fa, 'si') !== null) {
    const si = attr(fa, 'si');
    if (ft) shared[si] = { ref: cn + r, f: ft };
    else if (shared[si]) { const [mc, mr] = splitRef(shared[si].ref); ft = shiftFormula(shared[si].f, r - mr, colNo - colNum(mc)); }
  }
  if (attr(fa, 't') === 'array' || attr(fa, 't') === 'dataTable') ft = '#';
  return ft || undefined;
}
function cellValue(inner, t, ss) {
  let v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
  if (t === 's' && v !== undefined) v = ss[+v];
  else if (t === 'inlineStr') v = unxl(unx([...inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  else if (t === 'b' && v !== undefined) v = isTrue(v);
  else if (v !== undefined) v = t === 'str' || t === 'e' || t === 'd' ? unxl(unx(v)) : (v.trim() === '' || isNaN(+v) ? unx(v) : +v);
  return v;
}

// Lehed: [{ name, path, state, rows, merges, colHidden, colStyle, yellowStyle }]
// rows[]: { r, cells: { A: väärtus }, yellow, hidden, yc: { A: true } (kollased lahtrid), f: { A: valem }, s: { A: stiil }, rs: rea stiil }
function readXlsx(buf) {
  const z = readZip(buf);
  const ss = sharedStrings(z);
  const sty = styleInfo(z);
  const sheets = [];
  for (const sh of sheetList(z)) {
    const xml = zget(z, sh.path);
    const rows = [];
    const colStyle = {}, colHidden = {};
    for (const m of ((/<cols>([\s\S]*?)<\/cols>/.exec(xml) || [])[1] || '').matchAll(/<col\b[^>]*>/g)) {
      const a = +attr(m[0], 'min'), b = Math.min(+attr(m[0], 'max'), a + 300), s = attr(m[0], 'style'), h = attr(m[0], 'hidden');
      for (let c = a; c <= b; c++) { if (s !== null) colStyle[colName(c)] = +s; if (isTrue(h)) colHidden[colName(c)] = true; }
    }
    const merges = [...xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/g)].map(m => { const [c1, r1] = splitRef(m[1]), [c2, r2] = splitRef(m[2]); return { c1: colNum(c1), r1, c2: colNum(c2), r2 }; });
    const shared = {};
    let rowNo = 0;
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const rhead = '<row' + rm[1] + '>';
      const ra = attr(rhead, 'r'); const r = ra ? +ra : rowNo + 1; rowNo = r;
      const rs = isTrue(attr(rhead, 'customFormat')) && attr(rhead, 's') !== null ? +attr(rhead, 's') : null;
      const cells = {}, f = {}, sCol = {}, yc = {}; let yellow = false; let colNo = 0;
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const head = '<c' + cm[1] + '>';
        const rr = attr(head, 'r'); colNo = rr ? colNum(rr.replace(/\d+/g, '')) : colNo + 1;
        const cn = colName(colNo), s = attr(head, 's'), sNum = s !== null ? +s : 0;
        sCol[cn] = sNum;
        if (sty.yellow[sNum]) { yellow = true; yc[cn] = true; }
        const inner = cm[2] || '';
        const ft = cellFormula(inner, cn, r, colNo, shared); if (ft !== undefined) f[cn] = ft;
        const v = cellValue(inner, attr(head, 't'), ss);
        if (v !== undefined && v !== '') cells[cn] = v;
      }
      if (rs !== null && sty.yellow[rs]) yellow = true; // rea stiil kehtib puuduvatele lahtritele
      rows.push({ r, cells, yellow, hidden: isTrue(attr(rhead, 'hidden')), yc, f, s: sCol, rs });
    }
    // Kollase täitega tingimusvormingu reeglid (rakendab applyCondYellow, kui valemid on arvutatavad)
    const cf = [];
    for (const m of xml.matchAll(/<conditionalFormatting\b([^>]*)>([\s\S]*?)<\/conditionalFormatting>/g)) {
      const ranges = String(attr('<c' + m[1] + '>', 'sqref') || '').split(/\s+/).map(x => { const [a, b] = x.split(':'); const [c1, r1] = splitRef(a), [c2, r2] = splitRef(b || a); return c1 && c2 ? { c1: colNum(c1), r1, c2: colNum(c2), r2 } : null; }).filter(Boolean);
      const rules = [...m[2].matchAll(/<cfRule\b([^>]*?)(?:\/>|>([\s\S]*?)<\/cfRule>)/g)].map(r => {
        const h = '<c' + r[1] + '>'; const dxf = attr(h, 'dxfId');
        return { type: attr(h, 'type'), op: attr(h, 'operator'), dxf: dxf === null ? -1 : +dxf, f: [...(r[2] || '').matchAll(/<formula>([\s\S]*?)<\/formula>/g)].map(x => unx(x[1])), prio: +(attr(h, 'priority') || 0) };
      }).filter(r => sty.dxfYellow[r.dxf]);
      if (ranges.length && rules.length) cf.push({ ranges, rules });
    }
    sheets.push({ name: sh.name, path: sh.path, state: sh.state, rows, merges, colHidden, colStyle, yellowStyle: sty.yellow, cf });
  }
  return sheets;
}

// ---------- arvud ----------
// "1 218,50" / "1.218,50" / "2,5" / "1,218.50" / 12 → arv; null, kui pole üheselt arv
function toNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[\s\u00a0\u202f\u2009']/g, '').replace(/^[−–]/, '-');
  if (!/^[-+]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lc >= 0) { if (/^[-+]?\d{1,3}(,\d{3}){2,}$/.test(s)) s = s.replace(/,/g, ''); else if (s.split(',').length > 2) return null; else s = s.replace(',', '.'); }
  else if (ld >= 0 && /^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  const n = +s; return isFinite(n) ? n : null;
}

// Väike valemiarvutaja: + - * / ^ % & võrdlused, sulud, lahtriviited (ka Leht!A1), vahemikud funktsioonides,
// SUM/PRODUCT/MIN/MAX/ABS/ROUND/IF. Tagastab väärtuse või undefined (kui valem pole toetatud või annaks vea).
function evalFormula(f, ctx, sheetName, depth = 0) {
  if (depth > 80) return undefined;
  const src = String(f).replace(/^=/, '');
  const toks = [];
  const re = /\s*(?:((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\w(])|(\d+(?:\.\d+)?(?:E[-+]?\d+)?)|([A-Z][A-Z0-9.]*)\(|("(?:[^"]|"")*")|(<=|>=|<>|[-+*/^(),;<>=&%]))/y;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos; const m = re.exec(src); if (!m) return undefined; pos = re.lastIndex;
    if (m[2]) toks.push({ t: 'ref', sh: m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : sheetName, a: m[2].replace(/\$/g, ''), b: m[3] ? m[3].replace(/\$/g, '') : null });
    else if (m[4]) toks.push({ t: 'num', v: +m[4] });
    else if (m[5]) toks.push({ t: 'fn', v: m[5].toUpperCase() });
    else if (m[6]) toks.push({ t: 'str', v: m[6].slice(1, -1).replace(/""/g, '"') });
    else toks.push({ t: 'op', v: m[7] === ';' ? ',' : m[7] });
  }
  let i = 0; const peek = () => toks[i], next = () => toks[i++];
  const isOp = (...v) => peek() && peek().t === 'op' && v.includes(peek().v);
  const val = (sh, ref) => ctx(sh, ref, depth + 1);
  const range = tk => {
    const [c1, r1] = splitRef(tk.a), [c2, r2] = splitRef(tk.b); const out = [];
    if ((Math.abs(r2 - r1) + 1) * (Math.abs(colNum(c2) - colNum(c1)) + 1) > 50000) throw new Error('range');
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(colNum(c1), colNum(c2)); c <= Math.max(colNum(c1), colNum(c2)); c++) {
      const v = val(tk.sh, colName(c) + r); if (v === undefined) throw new Error('undef'); out.push(v);
    }
    return out;
  };
  const num = v => { if (v === undefined) throw new Error('undef'); if (v === null || v === '') return 0; if (typeof v === 'boolean') return +v; if (typeof v === 'number') return v; throw new Error('#VALUE'); };
  const cmp = (a, op, b) => { a = a ?? 0; b = b ?? 0; return op === '=' ? a === b : op === '<>' ? a !== b : op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b; };
  const expr = () => { let a = concat(); while (isOp('=', '<>', '<', '>', '<=', '>=')) { const op = next().v; a = cmp(a, op, concat()); } return a; };
  const concat = () => { let a = add(); while (isOp('&')) { next(); a = String(a ?? '') + String(add() ?? ''); } return a; };
  const add = () => { let a = mul(); while (isOp('+', '-')) { const op = next().v; const b = mul(); a = op === '+' ? num(a) + num(b) : num(a) - num(b); } return a; };
  const mul = () => { let a = pow(); while (isOp('*', '/')) { const op = next().v; const b = pow(); if (op === '/' && !num(b)) throw new Error('#DIV/0'); a = op === '*' ? num(a) * num(b) : num(a) / num(b); } return a; };
  const pow = () => { let a = unary(); while (isOp('^')) { next(); a = Math.pow(num(a), num(unary())); } return a; };
  const unary = () => { if (isOp('-', '+')) { const s = next().v; const v = num(unary()); return s === '-' ? -v : v; } let v = atom(); while (isOp('%')) { next(); v = num(v) / 100; } return v; };
  const args = () => {
    const out = []; if (isOp(')')) { next(); return out; }
    for (;;) {
      const t = peek(); const nx = toks[i + 1];
      if (t && t.t === 'ref' && t.b && (!nx || (nx.t === 'op' && (nx.v === ',' || nx.v === ')')))) { next(); out.push({ range: range(t) }); } else out.push(expr());
      const s = next(); if (!s) throw new Error('paren'); if (s.v === ')') return out; if (s.v !== ',') throw new Error('arg');
    }
  };
  const flat = a => a.flatMap(x => x && x.range ? x.range.filter(v => typeof v === 'number') : [num(x)]);
  const atom = () => {
    const t = next(); if (!t) throw new Error('eof');
    if (t.t === 'num' || t.t === 'str') return t.v;
    if (t.t === 'ref') { if (t.b) throw new Error('range'); const v = val(t.sh, t.a); if (v === undefined) throw new Error('undef'); return v; }
    if (t.t === 'op' && t.v === '(') { const v = expr(); const c = next(); if (!c || c.v !== ')') throw new Error('paren'); return v; }
    if (t.t === 'fn') {
      const a = args(); const one = k => { const x = a[k]; return x && x.range ? x.range[0] : x; };
      switch (t.v) {
        case 'SUM': return flat(a).reduce((s, x) => s + x, 0);
        case 'PRODUCT': return flat(a).reduce((s, x) => s * x, 1);
        case 'MIN': { const v = flat(a); return v.length ? Math.min(...v) : 0; }
        case 'MAX': { const v = flat(a); return v.length ? Math.max(...v) : 0; }
        case 'ABS': return Math.abs(num(one(0)));
        case 'ROUND': { const x = num(one(0)), p = Math.pow(10, num(one(1) ?? 0)); return Math.sign(x) * Math.round(Math.abs(x) * p + 1e-9) / p; }
        case 'IF': { const c = one(0); return (typeof c === 'string' ? c !== '' : !!c) ? (a.length > 1 ? one(1) : true) : (a.length > 2 ? one(2) : false); }
        default: throw new Error('fn');
      }
    }
    throw new Error('tok');
  };
  try { const v = expr(); if (i < toks.length) return undefined; return typeof v === 'number' ? (isFinite(v) ? v : undefined) : v; } catch (e) { return undefined; }
}
// Lahtri väärtus koos valemite arvutamisega. Ridadel fresh=true → valem arvutatakse alati (vahemälu võib olla vananenud),
// muidu ainult siis, kui vahemälu pole (nt openpyxl-iga tehtud failid).
function makeCtx(sheets) {
  const rowMaps = new Map(sheets.map(s => [s.name, new Map(s.rows.map(r => [r.r, r]))]));
  const memo = new Map(), busy = new Set();
  return function ctx(sh, ref, depth = 0) {
    const key = sh + '!' + ref; if (memo.has(key)) return memo.get(key);
    const rm = rowMaps.get(sh); if (!rm || busy.has(key)) return undefined;
    const [c, r] = splitRef(ref); const row = rm.get(r);
    if (!row) return null;
    let v;
    if (row.f[c] !== undefined && (row.cells[c] === undefined || row.fresh)) { busy.add(key); v = evalFormula(row.f[c], ctx, sh, depth); busy.delete(key); }
    else v = row.cells[c] === undefined ? null : row.cells[c];
    memo.set(key, v); return v;
  };
}

// Tingimusvorming: lihtsad reeglid (cellIs, expression, containsBlanks, notContainsBlanks) kollase dxf-täitega → lahter kollaseks.
// Suhtelised viited nihutatakse vahemiku vasakust ülemisest lahtrist. Arvutamatu valem → reegel ei kehti.
function applyCondYellow(sheets, ctx) {
  let n = 0;
  const truthy = v => typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : false;
  const blank = v => v === null || v === undefined || (typeof v === 'string' && !v.trim());
  for (const sh of sheets) {
    if (!sh.cf || !sh.cf.length) continue;
    const byR = new Map(sh.rows.map(r => [r.r, r]));
    let budget = 50000;
    for (const blk of sh.cf) {
      const top = blk.ranges[0];
      for (const rg of blk.ranges) for (const row of sh.rows) {
        if (row.r < rg.r1 || row.r > rg.r2) continue;
        for (let c = rg.c1; c <= Math.min(rg.c2, rg.c1 + 60); c++) {
          if (--budget < 0) break;
          const cn = colName(c), ref = cn + row.r;
          if (row.yc[cn]) continue;
          const val = () => { const v = ctx(sh.name, ref); return v === undefined ? null : v; };
          const ev = f => evalFormula(shiftFormula(f, row.r - top.r1, c - top.c1), ctx, sh.name);
          const hit = blk.rules.some(r => {
            if (r.type === 'containsBlanks') return blank(val());
            if (r.type === 'notContainsBlanks') return !blank(val());
            if (r.type === 'expression') return r.f[0] ? truthy(ev(r.f[0])) : false;
            if (r.type === 'cellIs') {
              const v = val(), a = r.f[0] !== undefined ? ev(r.f[0]) : undefined, b = r.f[1] !== undefined ? ev(r.f[1]) : undefined;
              if (a === undefined) return false;
              const x = typeof v === 'string' && typeof a === 'number' ? toNum(v) : v;
              const cmp = (p, q) => (p ?? 0) < (q ?? 0) ? -1 : (p ?? 0) > (q ?? 0) ? 1 : 0;
              switch (r.op) {
                case 'equal': return (x ?? '') === a || (typeof a === 'number' && (x ?? 0) === a);
                case 'notEqual': return !((x ?? '') === a || (typeof a === 'number' && (x ?? 0) === a));
                case 'greaterThan': return cmp(x, a) > 0; case 'lessThan': return cmp(x, a) < 0;
                case 'greaterThanOrEqual': return cmp(x, a) >= 0; case 'lessThanOrEqual': return cmp(x, a) <= 0;
                case 'between': return b !== undefined && cmp(x, a) >= 0 && cmp(x, b) <= 0;
                case 'notBetween': return b !== undefined && (cmp(x, a) < 0 || cmp(x, b) > 0);
                default: return false;
              }
            }
            return false;
          });
          if (hit) { row.yc[cn] = true; row.yellow = true; (row.cfc = row.cfc || {})[cn] = true; n++; }
        }
      }
    }
    void byR;
  }
  return n;
}

// ---------- kululoendi struktuur ----------
const norm = v => String(v ?? '').replace(/[\s\u00a0]+/g, ' ').trim();
const low = v => norm(v).toLowerCase().replace(/[.:,;()€]+/g, ' ').replace(/\s+/g, ' ').trim();
// Veeru roll päise teksti järgi: art (kood), nr (järjekorranr), nm (nimetus), par (parameetrid), u, q, p (ühikhind), s (summa)
function roleOf(text) {
  const s = low(text); if (!s || s.length > 60) return null;
  if (/^(jrk|järjekorra|j k|nr|no|n°|#)( ?nr)?$/.test(s)) return 'nr';
  if (/^(artikli?|art|kood|kulu ?artikkel|makseartikkel|hinnaartikkel|pos|positsioon|tähis|ressursi?|code|item|spets ?nr|spetsifikatsiooni nr)\b/.test(s) && !/nimetus|kirjeldus/.test(s)) return 'art';
  if (/^(parameetr|spetsifikatsioon|täpsustus|tehnilised? (andmed|näitajad))/.test(s)) return 'par';
  if (/summa|maksumus|kokku|kogu ?hind|^total|^amount/.test(s) && !/ühiku? ?(hind|maksumus)|^ühiku\b/.test(s)) return 's';
  if (/ühiku? ?hind|ühikuhind|^hind\b|^üh? ?hind|^unit price|^price/.test(s) || /^ühiku? ?maksumus/.test(s)) return 'p';
  if (/^(mõõt ?)?ühik|^mõõt|^ük$|^unit\b|^m ?ü$|^ü ?\/ ?m$/.test(s)) return 'u';
  if (/^(kogus|maht|hulk|kogused|arv)\b|^qty|^quantity|\b(kogus|maht)$|^(tellija|pakkuja|projekti|eelarve|hinnanguline|esialgne)\s+(kogus|maht)/.test(s)) return 'q';
  if (/nimetus|kirjeldus|^tööd?(e|de)?\b|^teenus|^toode|^artikkel$|^sisu|tööliik|^tegevus|^description|^name/.test(s)) return 'nm';
  return null;
}

// Päiserida idx? → { r, used (1 või 2 rida), col, extra (nimetuse lisaveerud), sub (alamkoodi veerg) } või null
function headerAt(sh, idx) {
  const row = sh.rows[idx]; const roles = {};
  for (const [c, v] of Object.entries(row.cells)) { if (typeof v === 'string' && !sh.colHidden[c]) { const ro = roleOf(v); if (ro) roles[c] = ro; } }
  const have = new Set(Object.values(roles));
  if (!have.has('nm') || !(have.has('q') || have.has('p') || have.has('u')) || have.size < 3) return null;
  const inMergeH = (c, r) => sh.merges.find(m => m.r1 === r && m.c1 < m.c2 && m.c1 <= colNum(c) && colNum(c) <= m.c2);
  // Kaherealine päis: alamrida liidetud ülemise lahtri all või tühja päiselahtri all (nt „Maksumus, EUR“ → „Ühikuhind | Kokku“)
  const nx = sh.rows[idx + 1]; let used = 1;
  if (nx && nx.r === row.r + 1 && !Object.values(nx.cells).some(v => typeof v === 'number')) {
    const sub = Object.entries(nx.cells).filter(([c, v]) => typeof v === 'string' && !sh.colHidden[c] && roleOf(v) && (!roles[c] || inMergeH(c, row.r)));
    if (sub.length) { for (const [c, v] of sub) roles[c] = roleOf(v); used = 2; }
  }
  const col = {}; const extra = [];
  // Mitu hinna-/summaveergu (nt „Eelarve ühikhind“ ja „Pakkuja ühikhind“): eelista pakkuja oma, mitte tellija eelarvet
  // Ka koguse veerge võib olla mitu (nt „Projekti maht“ ja „Pakkuja kogus“): eelista pakkuja oma, muidu esimene ja märgi kahtlus
  const head = c => low([row.cells[c], nx && used === 2 ? nx.cells[c] : ''].filter(Boolean).join(' '));
  const pref = c => { const t = head(c); return /pakku|pakkumus/.test(t) ? 2 : /eelarve|eeldatav|tellija|hinnanguline|projekteerija|projekti|esialgne/.test(t) ? -2 : 0; };
  const qCols = [];
  for (const [c, ro] of Object.entries(roles).sort((a, b) => colNum(a[0]) - colNum(b[0]))) {
    if (ro === 'q') qCols.push(c);
    if (!col[ro]) col[ro] = c;
    else if (ro === 'nm' || ro === 'par') extra.push(c);
    else if ((ro === 'p' || ro === 's' || ro === 'q') && pref(c) > pref(col[ro])) col[ro] = c;
  }
  const qAlt = qCols.filter(c => c !== col.q);
  const qAmbig = qAlt.length && qAlt.some(c => pref(c) === pref(col.q)) ? qCols.map(c => `${c} „${norm(row.cells[c] || (nx && nx.cells[c]) || '')}“`) : null;
  if (!col.art && col.nr) col.art = col.nr;
  delete col.nr;
  // Liidetud päiselahtri (nt „Nimetus“ B:C) teised veerud = nimetuse täpsustus
  for (const mg of sh.merges) {
    if (mg.r1 !== row.r || mg.c2 === mg.c1) continue;
    const ro = roles[colName(mg.c1)];
    if (ro === 'nm' || ro === 'par') for (let c = mg.c1 + 1; c <= mg.c2; c++) if (!roles[colName(c)] && !sh.colHidden[colName(c)]) extra.push(colName(c));
  }
  // Pealkirjata veerg koodi ja nimetuse vahel = alamkood (a, b, c …)
  let sub = null;
  if (col.art && colNum(col.nm) - colNum(col.art) > 1) { const c = colName(colNum(col.art) + 1); if (!roles[c] && !extra.includes(c)) sub = c; }
  return { r: row.r, used, col, extra: [...new Set(extra)], sub, qAlt, qAmbig };
}

// Peatüki pealkiri: „KULUDE LOEND NR 7: …“, „7 LIIKLUSKORRALDUS“, „3. Mullatööd“ (mitte „Tellija: …“ ega „Tähtaeg 16.12“)
const isSecTitle = t => t.length > 3 && t.length < 160 && !SUBTOTAL_RE.test(t) && !/^[^:]{1,25}:\s/.test(t.replace(/^(kulude loend|peatükk|osa)\b[^:]*:/i, '')) &&
  (/kulude loend|peatükk|^\d+(\.\d+)*\.?\s+\p{L}/iu.test(t) || (t.match(/\p{Lu}/gu) || []).length > (t.match(/\p{Ll}/gu) || []).length);
const SUBTOTAL_RE = /^(kokku|summa|vahesumma|kõik kokku|kantud|total|subtotal)\b|summa kantud|kokku ?(km|eur|€|ilma|koos)|^(sh |s\.h\. )?käibemaks|^reserv/i;

// Leia kululoendi struktuur: päiserida, veerud ja kollased read (kõigilt nähtavatelt lehtedelt)
function parseKululoend(buf) {
  const sheets = readXlsx(buf);
  const ctx = makeCtx(sheets);
  const cfCells = applyCondYellow(sheets, ctx);
  const found = [];
  for (const sh of sheets) {
    if (sh.state && sh.state !== 'visible') continue;
    const r = analyseSheet(sh, ctx);
    if (r && r.rows.length) found.push(r);
  }
  if (!found.length) return null;
  const main = found[0];
  // xr = rea number põhilehel; teistel lehtedel k*100000 + rida (k = sheets[] indeks), vt fillKululoend
  const rows = [];
  found.forEach((f, k) => { for (const row of f.rows) rows.push(Object.assign({ xr: k * 100000 + row.row }, row, k ? { sheet: f.sheet } : {})); });
  const notes = [];
  if (!main.col.p) notes.push('Ühikhinna veergu ei leitud – täidetud Excelit ei saa teha (kasuta CSV-d või kopeeri hinnad).');
  const nq = rows.filter(r => r.qPuudu).length; if (nq) notes.push(`${nq} real puudub kogus (arvestatud 1).`);
  if (found.length > 1) notes.push(`Kollaseid ridu on ${found.length} lehel: ${found.map(f => f.sheet).join(', ')}.`);
  const skipped = found.reduce((n, f) => n + f.hiddenSkipped, 0); if (skipped) notes.push(`${skipped} peidetud kollast rida jäeti välja.`);
  const lkp = found.filter(f => f.mode === 'lk-peatükk'); if (lkp.length) notes.push(`Kollaseid lahtreid ei ole – võetud ainult liikluskorralduse peatüki read (${lkp.map(f => f.sheet).join(', ')}). Kontrolli, kas tellija ootab hinda ka muudele ridadele.`);
  if (found.some(f => f.mode === 'hinnalahter')) notes.push('Kollased on ainult hinnalahtrid – võetud kõik read, kus hinnalahter on kollane.');
  const ncf = found.reduce((n, f) => n + f.cfRows, 0); if (cfCells && ncf) notes.push(`${ncf} rida on kollased tingimusvormingu (conditional formatting) järgi – kontrolli, et need on õiged read.`);
  for (const f of found) if (f.qAmbig) notes.push(`${found.length > 1 ? f.sheet + ': ' : ''}Mitu koguse veergu (${f.qAmbig.join(', ')}) – kasutasin veergu ${f.col.q}; kontrolli kogused.`);
  const nqa = rows.filter(r => r.qAlt).length; if (nqa) notes.push(`${nqa} real oli kogus ainult teises koguse veerus – kasutasin seda.`);
  return {
    sheet: main.sheet, sheetPath: main.sheetPath, title: main.title, col: main.col, rows, note: notes.join(' '),
    sheets: found.map(f => ({ name: f.sheet, path: f.sheetPath, col: f.col, mode: f.mode })),
    subtotals: found.flatMap(f => f.subtotals.map(s => Object.assign({ sheet: f.sheet }, s))),
  };
}

function analyseSheet(sh, ctx) {
  const heads = [];
  for (let i = 0; i < sh.rows.length; i++) { const h = headerAt(sh, i); if (h) { heads.push(h); i += h.used - 1; } }
  if (!heads.length) return null;
  const byR = new Map(sh.rows.map(r => [r.r, r]));
  const merged = (c, r) => sh.merges.find(m => m.c1 <= c && c <= m.c2 && m.r1 <= r && r <= m.r2);
  let title = '';
  for (const row of sh.rows) { if (row.r >= heads[0].r) break; const v = Object.values(row.cells).find(x => typeof x === 'string' && norm(x)); if (v) { title = norm(v); break; } }
  const items = [], subtotals = [];
  let sec = '';
  heads.forEach((h, hi) => {
    const end = hi + 1 < heads.length ? heads[hi + 1].r : Infinity;
    const col = h.col;
    // peatüki pealkiri: viimane ühe tekstiga rida enne päist (kuid mitte lehe pealkiri)
    for (const row of sh.rows) {
      if (row.r >= h.r) break; if (hi && row.r < heads[hi - 1].r) continue;
      const vals = Object.values(row.cells).filter(v => norm(v));
      if (vals.length === 1 && typeof vals[0] === 'string' && isSecTitle(norm(vals[0])) && norm(vals[0]) !== title) sec = norm(vals[0]);
    }
    const descCols = [col.art, h.sub, col.nm, col.par, col.u, col.q, ...h.extra].filter(Boolean);
    const isYellowCol = (row, c) => {
      if (row.yc[c]) return true;
      if (row.s[c] !== undefined) return false;
      const st = row.rs !== null ? row.rs : sh.colStyle[c]; // puuduv lahter: rea või veeru stiil
      return st !== undefined && !!sh.yellowStyle[st];
    };
    let body = []; let lastArt = '';
    for (const row of sh.rows) {
      if (row.r < h.r + h.used || row.r >= end) continue;
      const texts = Object.values(row.cells).filter(v => typeof v === 'string' && norm(v)).map(norm);
      const nums = Object.values(row.cells).map(v => toNum(v));
      if (nums.length >= 4 && nums.every((v, i) => v === i + 1)) continue; // veergude numeratsioon 1 | 2 | 3 | …
      const nmv = norm(row.cells[col.nm]);
      const qv = col.q !== undefined ? row.cells[col.q] : undefined;
      let art = col.art && row.cells[col.art] !== undefined ? norm(row.cells[col.art]) : '';
      if (!art && col.art) { const mg = merged(colNum(col.art), row.r); if (mg && mg.r1 < row.r) { const top = byR.get(mg.r1); if (top) art = norm(top.cells[col.art]); } }
      // vahesumma rida
      const subLabel = texts.find(t => SUBTOTAL_RE.test(t));
      if (subLabel && (!nmv || nmv === subLabel) && qv === undefined && !/^\d{3}/.test(art)) {
        const prev = body;
        subtotals.push({ row: row.r, label: subLabel, sc: col.s ? col.s + row.r : null, empty: col.s ? row.cells[col.s] === undefined && row.f[col.s] === undefined : false,
          from: prev.length ? prev[0] : null, to: prev.length ? prev[prev.length - 1] : null, items: prev.slice() });
        body = []; continue;
      }
      if (!nmv) { // peatüki pealkiri tabeli sees (nt liidetud „7 LIIKLUSKORRALDUS“)
        if (texts.length === 1 && texts[0].length > 3 && !SUBTOTAL_RE.test(texts[0]) && qv === undefined) sec = texts[0];
        continue;
      }
      if (art && /\d/.test(art) && art.length <= 24) lastArt = /^\d{3,6}\s+\S/.test(art) ? art.split(/\s/)[0] : art;
      const qOf = c => { const v = row.cells[c]; return typeof v === 'number' ? v : row.f[c] !== undefined ? toNum(ctx(sh.name, c + row.r)) : toNum(v); };
      let q = null, qAltUsed = null;
      if (col.q) q = qOf(col.q);
      if (q === null) for (const c of h.qAlt || []) { const v = qOf(c); if (v !== null) { q = v; qAltUsed = c; break; } }
      const subv = h.sub && row.cells[h.sub] !== undefined ? norm(row.cells[h.sub]) : '';
      // Kollane rida ilma koodi ja koguseta, aga täidetava hinnalahtri või oma rea hinda korrutava summavalemiga = kululoendi rida, mitte peatüki pealkiri
      const priceCell = col.p && (isYellowCol(row, col.p) && descCols.some(c => isYellowCol(row, c)) && row.s[col.p] !== undefined && !merged(colNum(col.p), row.r) && !isSecTitle(nmv)
        || (col.s && row.f[col.s] !== undefined && new RegExp(`(?:^|[^A-Z$])\\$?${col.p}\\$?${row.r}(?!\\d)`).test(row.f[col.s]) && /[*]/.test(row.f[col.s])));
      const isItem = q !== null || (col.u && norm(row.cells[col.u])) || (col.p && row.cells[col.p] !== undefined) || priceCell || /\d/.test(art) || (subv && subv.length <= 3);
      if (!isItem) { if (qv === undefined && !(col.u && row.cells[col.u])) sec = nmv; continue; }
      body.push(row.r);
      let code = art && /\d/.test(art) ? (/^\d{3,6}\s+\S/.test(art) ? art.split(/\s/)[0] : art) : (art || lastArt);
      if (subv && subv.length <= 3) code += subv;
      const parts = [col.par, ...h.extra].filter(Boolean).map(c => norm(row.cells[c])).filter(Boolean);
      items.push({
        row: row.r, hidden: row.hidden, qAlt: qAltUsed, cf: !!(row.cfc && descCols.concat([col.p, col.s]).some(c => c && row.cfc[c])),
        yDesc: descCols.some(c => isYellowCol(row, c)), yPrice: [col.p, col.s].filter(Boolean).some(c => isYellowCol(row, c)),
        art: code, nm: parts.length ? `${nmv} – ${parts.join(', ')}` : nmv,
        u: norm(col.u ? row.cells[col.u] : ''), q: q === null ? 1 : q, qPuudu: q === null,
        pc: col.p ? col.p + row.r : null, sc: col.s ? col.s + row.r : null, qc: col.q ? col.q + row.r : null,
        sec, col,
      });
    }
  });
  // Kollased read: kirjelduse veergudes kollane; kui seda pole üheski reas, siis kollane hinna-/summalahter (täidetav väli)
  const anyDesc = items.some(it => it.yDesc);
  // Kollaseid lahtreid pole üldse (nt peatöövõtja koondkululoend): võta liikluskorralduse peatüki read ja 70xxx artiklid
  const anyYellow = anyDesc || items.some(it => it.yPrice);
  const LK_SEC = /liikluskorraldus|ohutusvahend|liiklusmärg|teekattemärgis/i;
  const picked = anyYellow ? items.filter(it => anyDesc ? it.yDesc : it.yPrice) : items.filter(it => LK_SEC.test(it.sec || '') || /^70\d{3}\b/.test(it.art || ''));
  const vis = picked.filter(it => !it.hidden);
  return {
    sheet: sh.name, sheetPath: sh.path, title, col: Object.assign({}, (vis[0] || picked[0] || { col: heads[0].col }).col),
    mode: anyDesc ? 'rida' : anyYellow ? 'hinnalahter' : 'lk-peatükk', hiddenSkipped: picked.length - vis.length, cfRows: vis.filter(it => it.cf).length,
    qAmbig: (heads.find(h => h.qAmbig) || {}).qAmbig || null,
    rows: vis.map(it => { const o = { row: it.row, art: it.art, nm: it.nm, u: it.u, q: it.q, pc: it.pc, sc: it.sc, qc: it.qc }; if (it.sec) o.sec = it.sec; if (it.qPuudu) o.qPuudu = true; if (it.qAlt) { o.qAlt = it.qAlt; o.qc = it.qAlt + it.row; } return o; }),
    subtotals,
  };
}

// ---------- kululoendi täitmine ----------
// Lehe sheetData lahtiharutamine ridadeks ja lahtriteks; muu XML jääb puutumata
function sheetModel(xml) {
  const rows = []; const byR = new Map();
  const sd = /<sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/sheetData>)/.exec(xml);
  if (sd && sd[1]) {
    let rowNo = 0;
    for (const rm of sd[1].matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const ra = attr('<row' + rm[1] + '>', 'r'); const r = ra ? +ra : rowNo + 1; rowNo = r;
      const cells = []; let colNo = 0;
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const rr = attr('<c' + cm[1] + '>', 'r'); colNo = rr ? colNum(rr.replace(/\d+/g, '')) : colNo + 1;
        cells.push({ c: colNo, a: cm[1].replace(/\s+r="[^"]*"/, '').replace(/\s*\/$/, ''), inner: cm[2] || '' });
      }
      const row = { r, a: rm[1].replace(/\s+r="[^"]*"/, '').replace(/\s*\/$/, ''), cells };
      rows.push(row); byR.set(r, row);
    }
  }
  return {
    rows,
    cell(ref, create) {
      const [c, r] = splitRef(ref); const cn = colNum(c);
      let row = byR.get(r);
      if (!row) { if (!create) return null; row = { r, a: '', cells: [] }; const i = rows.findIndex(x => x.r > r); rows.splice(i < 0 ? rows.length : i, 0, row); byR.set(r, row); }
      let cell = row.cells.find(x => x.c === cn);
      if (!cell && create) { cell = { c: cn, a: '', inner: '' }; const i = row.cells.findIndex(x => x.c > cn); row.cells.splice(i < 0 ? row.cells.length : i, 0, cell); row.touched = true; }
      return cell;
    },
    toXml(orig) {
      const body = rows.map(row => {
        const ra = row.touched ? row.a.replace(/\s+spans="[^"]*"/, '') : row.a;
        const cs = row.cells.map(cl => `<c r="${colName(cl.c)}${row.r}"${cl.a}${cl.inner ? `>${cl.inner}</c>` : '/>'}`).join('');
        return cs ? `<row r="${row.r}"${ra}>${cs}</row>` : `<row r="${row.r}"${ra}/>`;
      }).join('');
      return orig.replace(/<sheetData\b[^>]*?(?:\/>|>[\s\S]*?<\/sheetData>)/, () => `<sheetData>${body}</sheetData>`);
    },
  };
}
const cellAttr = (cl, name) => attr('<c ' + cl.a + '>', name);
const setAttr = (a, name, val) => { a = a.replace(new RegExp(`\\s+${name}="[^"]*"`), ''); return val === null ? a : `${a} ${name}="${val}"`; };
const fmtNum = n => String(Math.round(n * 1e9) / 1e9);

// Valemiarvutuseks: lehe väärtused + valemid (fresh → arvuta valem alati uuesti)
function calcSheet(name, xml, ss) {
  const rows = []; const shared = {};
  for (const row of sheetModel(xml).rows) {
    const cells = {}, f = {};
    for (const cl of row.cells) {
      const cn = colName(cl.c);
      const ft = cellFormula(cl.inner, cn, row.r, cl.c, shared); if (ft !== undefined) f[cn] = ft;
      const v = cellValue(cl.inner, cellAttr(cl, 't'), ss);
      if (v !== undefined && v !== '') cells[cn] = v;
    }
    rows.push({ r: row.r, cells, f, fresh: true });
  }
  return { name, rows };
}

// Kirjuta ühikhinnad (ja maksumuse valem) tagasi originaalfaili.
// info: { sheetPath, col } (parseKululoend-ist); items: [{ xr, p, q } | { xr, text: 'ei paku' }].
// xr ≥ 100000 → teise lehe rida (parseKululoend().sheets[floor(xr/100000)]).
function fillKululoend(buf, info, items) {
  const z = readZip(buf);
  let P = null; try { P = parseKululoend(buf); } catch (e) { P = null; }
  if (P && info && info.sheetPath && P.sheetPath !== info.sheetPath) P = null; // fail ei vasta salvestatud infole → vana loogika
  const icol = (info && info.col) || (P && P.col) || {};
  if (!(P ? P.rows.some(r => r.pc) : icol.p)) throw new Error('Kliendi kululoendist ei leitud ühikhinna veergu – kasuta CSV-d või kopeeri hinnad käsitsi.');
  const byXr = new Map(P ? P.rows.map(r => [r.xr, r]) : []);
  const sheetsInfo = P ? P.sheets : [{ path: info.sheetPath, name: null }];
  const plan = new Map(); // lehe tee → [{ row, pc, sc, qc, q, it }]
  for (const it of items || []) {
    const xr = +it.xr; if (!Number.isInteger(xr) || xr <= 0) continue;
    const pr = byXr.get(xr); let t = null;
    if (pr) { const k = Math.floor(xr / 100000); t = { path: (sheetsInfo[k] || {}).path, row: pr.row, pc: pr.pc, sc: pr.sc, qc: pr.qc, q: pr.q }; }
    else if (xr < 100000 && icol.p) t = { path: info.sheetPath, row: xr, pc: icol.p + xr, sc: icol.s ? icol.s + xr : null, qc: icol.q ? icol.q + xr : null };
    if (!t || !t.path || !t.pc) continue;
    if (!plan.has(t.path)) plan.set(t.path, []);
    plan.get(t.path).push(Object.assign(t, { it }));
  }
  const list = sheetList(z);
  const nameOf = new Map(list.map(s => [s.path, s.name]));
  const edited = new Map(); // tee → { M, xml0 }
  for (const [path, todo] of plan) {
    const xml0 = zget(z, path); if (!xml0) continue;
    const M = sheetModel(xml0); edited.set(path, { M, xml0 });
    const targets = new Set(); for (const t of todo) { targets.add(t.pc); if (t.sc) targets.add(t.sc); }
    const filledRows = new Set(todo.map(t => t.row));
    const subWrite = (P ? P.subtotals : []).filter(s => s.sheet === nameOf.get(path) && s.sc && s.empty && s.items.length && s.items.every(r => filledRows.has(r)) && todo.some(t => t.sc && t.sc.replace(/\d+/g, '') === s.sc.replace(/\d+/g, '')));
    for (const s of subWrite) targets.add(s.sc);
    // 1) Kui ülekirjutatav lahter on jagatud valemi peamine lahter, muuda kõik sama valemi lahtrid tavavalemiteks
    const masters = new Map();
    for (const row of M.rows) for (const cl of row.cells) {
      const fm = /<f\b([^>]*?)>([^<]+)<\/f>/.exec(cl.inner); if (!fm) continue;
      const fa = '<f' + fm[1] + '>'; if (attr(fa, 't') === 'shared' && attr(fa, 'si') !== null) masters.set(attr(fa, 'si'), { ref: colName(cl.c) + row.r, f: unx(fm[2]) });
    }
    for (const [si, mst] of masters) {
      if (!targets.has(mst.ref)) continue;
      const [mc, mr] = splitRef(mst.ref);
      const re = new RegExp(`<f\\b(?=[^>]*\\bt="shared")(?=[^>]*\\bsi="${si}")[^>]*?(?:/>|>[^<]*</f>)`);
      for (const row of M.rows) for (const cl of row.cells) if (re.test(cl.inner)) cl.inner = cl.inner.replace(re, () => `<f>${esc(shiftFormula(mst.f, row.r - mr, cl.c - colNum(mc)))}</f>`);
    }
    // 2) Hinnad, maksumused; tekstina kogused → arvuks (et maksumuse valem töötaks)
    for (const t of todo) {
      const it = t.it; const pcell = M.cell(t.pc, true);
      if (it.text) {
        pcell.a = setAttr(pcell.a, 't', 'inlineStr'); pcell.inner = `<is><t>${esc(it.text)}</t></is>`;
        if (t.sc) { const sc = M.cell(t.sc, true); sc.a = setAttr(sc.a, 't', null); sc.inner = '<v>0</v>'; } // muidu annaks valem F*G tekstiga #VALUE!
        continue;
      }
      pcell.a = setAttr(pcell.a, 't', null); pcell.inner = `<v>${fmtNum(Math.round((+it.p || 0) * 100) / 100)}</v>`;
      if (t.qc && t.q !== undefined) {
        const qc = M.cell(t.qc, false);
        if (qc && !/<f\b/.test(qc.inner) && ['s', 'inlineStr', 'str'].includes(cellAttr(qc, 't'))) { qc.a = setAttr(qc.a, 't', null); qc.inner = `<v>${fmtNum(t.q)}</v>`; }
      }
      if (t.sc && t.qc) {
        const sc = M.cell(t.sc, true);
        if (!/<f\b/.test(sc.inner)) { sc.a = setAttr(sc.a, 't', null); sc.inner = `<f>${t.qc}*${t.pc}</f>`; } // kliendi enda valem jääb alles
      }
    }
    // 3) Tühi vahesumma peatüki lõpus, mille kõik read täitsime → SUM
    for (const s of subWrite) {
      const c = s.sc.replace(/\d+/g, ''); const cl = M.cell(s.sc, true);
      cl.a = setAttr(cl.a, 't', null); cl.inner = `<f>SUM(${c}${s.from}:${c}${s.to})</f>`;
    }
    // uus lahter saab veeru stiili (numbrivorming), kui endal pole
    const colStyle = {};
    for (const m of ((/<cols>([\s\S]*?)<\/cols>/.exec(xml0) || [])[1] || '').matchAll(/<col\b[^>]*>/g)) { const a = +attr(m[0], 'min'), b = Math.min(+attr(m[0], 'max'), a + 300), s = attr(m[0], 'style'); if (s !== null) for (let c = a; c <= b; c++) colStyle[c] = s; }
    for (const row of M.rows) for (const cl of row.cells) if (!/\ss="/.test(cl.a) && colStyle[cl.c] && targets.has(colName(cl.c) + row.r)) cl.a = setAttr(cl.a, 's', colStyle[cl.c]);
  }
  // 4) Valemite vahemälu: arvuta valemid (korrutised, SUM, ROUND, IF …) uuesti, et ka eelvaade (Quick Look, Outlook, telefon)
  //    näitaks õiget summat; mida ei oska arvutada, sellelt võta vana väärtus maha – Excel/LibreOffice arvutavad avamisel.
  if (edited.size) {
    const ss = sharedStrings(z);
    const all = list.map(s => { const e = edited.get(s.path); return { s, xml: e ? e.M.toXml(e.xml0) : zget(z, s.path) }; });
    const ctx = makeCtx(all.map(({ s, xml }) => calcSheet(s.name, xml, ss)));
    for (const { s, xml } of all) {
      if (!/<f\b/.test(xml) && !edited.has(s.path)) continue;
      const M = sheetModel(xml); let changed = edited.has(s.path);
      for (const row of M.rows) for (const cl of row.cells) {
        if (!/<f\b/.test(cl.inner)) continue;
        const v = ctx(s.name, colName(cl.c) + row.r);
        const old = cl.inner + cl.a;
        cl.inner = cl.inner.replace(/<v>[\s\S]*?<\/v>|<v\/>/g, '');
        if (typeof v === 'number') { cl.a = setAttr(cl.a, 't', null); cl.inner += `<v>${fmtNum(v)}</v>`; }
        else if (typeof v === 'string' && v !== '') { cl.a = setAttr(cl.a, 't', 'str'); cl.inner += `<v>${esc(v)}</v>`; }
        else if (typeof v === 'boolean') { cl.a = setAttr(cl.a, 't', 'b'); cl.inner += `<v>${v ? 1 : 0}</v>`; }
        else cl.a = setAttr(cl.a, 't', null); // ei oska arvutada → Excel/LibreOffice arvutavad avamisel
        if (cl.inner + cl.a !== old) changed = true;
      }
      if (changed) z.set(s.path, M.toXml(xml));
    }
  }
  // Excel arvutab valemid avamisel ümber
  let wb = zget(z, 'xl/workbook.xml');
  if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)\/?>/, (m, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`);
  else wb = wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  z.set('xl/workbook.xml', wb);
  z.delete('xl/calcChain.xml');
  z.set('[Content_Types].xml', z.get('[Content_Types].xml').toString('utf8').replace(/<Override[^>]*calcChain[^>]*\/>/, ''));
  const rels = z.get('xl/_rels/workbook.xml.rels');
  if (rels) z.set('xl/_rels/workbook.xml.rels', rels.toString('utf8').replace(/<Relationship[^>]*calcChain[^>]*\/>/, ''));
  return writeZip(z);
}

// ---------- docx ----------
function numberingInfo(z) {
  const x = (z.get('word/numbering.xml') || '').toString('utf8');
  const abs = {}, nums = {};
  for (const m of x.matchAll(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const lv = {};
    for (const l of m[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      const g = n => { const r = new RegExp(`<w:${n}\\b[^>]*w:val="([^"]*)"`).exec(l[2]); return r ? unx(r[1]) : undefined; };
      lv[+l[1]] = { fmt: g('numFmt') || 'decimal', text: g('lvlText') ?? '', start: +(g('start') || 1), style: g('pStyle') };
    }
    abs[m[1]] = { lv, link: (/<w:numStyleLink\b[^>]*w:val="([^"]*)"/.exec(m[2]) || [])[1] };
  }
  for (const m of x.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const ov = {}; for (const o of m[2].matchAll(/<w:lvlOverride\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) { const s = /<w:startOverride\b[^>]*w:val="(\d+)"/.exec(o[2]); if (s) ov[+o[1]] = +s[1]; }
    nums[m[1]] = { abs: (/<w:abstractNumId\b[^>]*w:val="(\d+)"/.exec(m[2]) || [])[1], ov };
  }
  return { abs, nums };
}
function styleNum(z) {
  const x = (z.get('word/styles.xml') || '').toString('utf8'); const st = {};
  for (const m of x.matchAll(/<w:style\b[^>]*w:styleId="([^"]*)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const g = n => (new RegExp(`<w:${n}\\b[^>]*w:val="([^"]*)"`).exec(m[2]) || [])[1];
    st[m[1]] = { numId: g('numId'), ilvl: g('ilvl') !== undefined ? +g('ilvl') : undefined, based: g('basedOn') };
  }
  return st;
}
const roman = n => { let s = ''; for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += r; n -= v; } return s; };
const letters = n => { let s = ''; while (n > 0) { s = String.fromCharCode(97 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
const fmtListNum = (n, fmt) => fmt === 'lowerLetter' ? letters(n) : fmt === 'upperLetter' ? letters(n).toUpperCase() : fmt === 'lowerRoman' ? roman(n) : fmt === 'upperRoman' ? roman(n).toUpperCase() : fmt === 'decimalZero' ? String(n).padStart(2, '0') : fmt === 'none' ? '' : String(n);

// Tekst docx-ist: lõigud, tabelid (rida = üks rida, lahtrid „ | “), automaatnummerdus (1.2, a), •), reavahetused,
// tekstikastid (ilma mc:Fallback topeltkoopiata), joonealused/lõpumärkused. Kustutatud (jälitatud) ja väljakoodi tekst jääb välja.
function docxText(buf) {
  const z = readZip(buf);
  const N = numberingInfo(z), S = styleNum(z);
  const counters = {}; const started = new Set();
  const absOf = numId => { const n = N.nums[numId]; let a = n && N.abs[n.abs]; if (a && !Object.keys(a.lv).length && a.link && S[a.link] && S[a.link].numId) { const n2 = N.nums[S[a.link].numId]; if (n2 && N.abs[n2.abs]) return [n2.abs, N.abs[n2.abs]]; } return a ? [n.abs, a] : [null, null]; };
  const label = (numId, ilvl) => {
    if (!numId || numId === '0' || !N.nums[numId]) return '';
    const [key, a] = absOf(numId); if (!a) return '';
    const c = counters[key] || (counters[key] = []);
    if (!started.has(numId)) { started.add(numId); for (const [l, v] of Object.entries(N.nums[numId].ov)) c[+l] = v - 1; }
    const lv = a.lv[ilvl] || { fmt: 'decimal', text: `%${ilvl + 1}.`, start: 1 };
    c[ilvl] = (c[ilvl] === undefined ? lv.start - 1 : c[ilvl]) + 1;
    for (let l = ilvl + 1; l < 10; l++) c[l] = undefined;
    if (lv.fmt === 'bullet') return '•';
    return lv.text.replace(/%(\d)/g, (m, d) => { const L = +d - 1; const lvl = a.lv[L] || { fmt: 'decimal', start: 1 }; return fmtListNum(c[L] === undefined ? lvl.start : c[L], lvl.fmt); }).trim();
  };
  const styleNumPr = id => {
    const first = id; const seen = new Set();
    while (id && S[id] && !seen.has(id)) {
      seen.add(id);
      if (S[id].numId) {
        let il = S[id].ilvl;
        if (il === undefined) { const [, a] = absOf(S[id].numId); if (a) for (const [l, v] of Object.entries(a.lv)) if (v.style === first || v.style === id) il = +l; }
        return { numId: S[id].numId, ilvl: il || 0 };
      }
      id = S[id].based;
    }
    return null;
  };
  function partText(xml) {
    xml = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '').replace(/<w:moveFrom\b[^>]*>[\s\S]*?<\/w:moveFrom>/g, '').replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '');
    const out = []; const tbls = []; const paras = [];
    let inPPr = 0, inT = false;
    const emit = line => { const t = tbls[tbls.length - 1]; if (t && t.cell) t.cell.push(line); else out.push(line); };
    for (const m of xml.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
      if (m[5] !== undefined) { if (inT && paras.length) paras[paras.length - 1].t += unx(m[5]); continue; }
      const close = m[1] === '/', self = m[4] === '/', name = m[2], a = m[3];
      const P = paras[paras.length - 1];
      switch (name) {
        case 'w:p':
          if (self) break;
          if (!close) { paras.push({ t: '', num: null, style: null }); break; }
          { const p = paras.pop(); if (!p) break;
            let t = p.t.replace(/[ \u00a0]+\n/g, '\n').replace(/\n[ ]+/g, '\n').trim();
            const np = p.num && p.num.numId !== undefined ? p.num : (p.style ? styleNumPr(p.style) : null);
            if (np && t) { const lb = label(np.numId, np.ilvl || 0); if (lb) t = lb + ' ' + t; }
            if (t) for (const l of t.split('\n')) if (l.trim()) emit(l.trim()); }
          break;
        case 'w:pPr': if (!self) inPPr += close ? -1 : 1; break;
        case 'w:pStyle': if (inPPr && P) P.style = attr(a, 'w:val'); break;
        case 'w:numId': if (inPPr && P) P.num = Object.assign(P.num || {}, { numId: attr(a, 'w:val') }); break;
        case 'w:ilvl': if (inPPr && P) P.num = Object.assign(P.num || {}, { ilvl: +attr(a, 'w:val') || 0 }); break;
        case 'w:t': inT = !close && !self; break;
        case 'w:tab': if (!inPPr && P) P.t += ' '; break;
        case 'w:br': case 'w:cr': if (!inPPr && P) P.t += '\n'; break;
        case 'w:noBreakHyphen': if (P) P.t += '-'; break;
        case 'w:tbl': if (!close && !self) tbls.push({ rows: [], row: null, cell: null }); else if (close) { const t = tbls.pop(); for (const r of t.rows) emit(r); } break;
        case 'w:tr': { const t = tbls[tbls.length - 1]; if (!t || self) break;
          if (!close) t.row = [];
          else { const cells = t.row || []; while (cells.length && !cells[cells.length - 1]) cells.pop(); if (cells.some(Boolean)) t.rows.push(cells.join(' | ')); t.row = null; }
          break; }
        case 'w:tc': { const t = tbls[tbls.length - 1]; if (!t || self) break;
          if (!close) t.cell = [];
          else { if (t.row) t.row.push((t.cell || []).reduce((s, l) => !s ? l : s + (/[.!?:;,]$/.test(s) ? ' ' : '; ') + l, '').replace(/\s\|\s/g, ' / ')); t.cell = null; }
          break; }
        default: break;
      }
    }
    return out;
  }
  const lines = partText((z.get('word/document.xml') || '').toString('utf8'));
  const notes = [];
  for (const nm of ['word/footnotes.xml', 'word/endnotes.xml']) {
    const x = (z.get(nm) || '').toString('utf8');
    for (const fm of x.matchAll(/<w:(footnote|endnote)\b([^>]*)>([\s\S]*?)<\/w:\1>/g)) {
      if (/w:type="(separator|continuationSeparator|continuationNotice)"/.test(fm[2])) continue;
      const t = partText(fm[3]).join(' ').trim(); if (t) notes.push(t);
    }
  }
  if (notes.length) lines.push('Märkused:', ...notes);
  return lines.join('\n');
}

// Exceli tekst (kui see pole kululoend, nt nõuete tabel või ajakava): nähtavad lehed, read „ | “ eraldajaga
function xlsxText(buf, max = 150000) {
  const out = []; let n = 0;
  for (const sh of readXlsx(buf)) {
    if (sh.state && sh.state !== 'visible') continue;
    const lines = sh.rows.filter(r => !r.hidden).map(r => Object.keys(r.cells).filter(c => !sh.colHidden[c]).sort((a, b) => colNum(a) - colNum(b)).map(c => norm(r.cells[c])).filter(Boolean).join(' | ')).filter(Boolean);
    if (!lines.length) continue;
    out.push(`[${sh.name}]`, ...lines); n += lines.join('\n').length; if (n > max) break;
  }
  return out.join('\n').slice(0, max);
}

// ---------- OpenDocument (.odt tekst, .ods tabel) ----------
// content.xml → read: lõigud/pealkirjad eraldi real, tabeli rida = üks rida (lahtrid „ | “), loendi punktid „• “.
// Kustutatud muudatused (text:tracked-changes) ja märkused (office:annotation) jäävad välja.
function odfText(buf, max = 150000) {
  const z = readZip(buf);
  const raw = z.get('content.xml');
  if (!raw) throw new Error('OpenDocumenti faili sisu (content.xml) puudub – salvesta .docx/.xlsx-ina.');
  let x = raw.toString('utf8')
    .replace(/<text:tracked-changes\b[\s\S]*?<\/text:tracked-changes>/g, '')
    .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, '')
    .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (m, c) => ' '.repeat(+c || 1))
    .replace(/<text:(?:tab|line-break)\s*\/>/g, ' ');
  const out = [], isSheet = /<office:spreadsheet\b/.test(x);
  const cellText = c => unx(c.replace(/<\/text:(?:p|h)>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  // tabelid: iga rida eraldi; korduvaid tühje ridu/veerge ei laienda
  x = x.replace(/<table:table\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table>)/g, (m, body) => {
    const name = (/table:name="([^"]*)"/.exec(m) || [])[1];
    const rows = [];
    for (const r of String(body || '').matchAll(/<table:table-row\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)) {
      const cells = [...String(r[1] || '').matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)]
        .map(c => { const t = cellText(c[2] || ''); if (t) return t; const v = /office:(?:value|date-value)="([^"]*)"/.exec(c[1]); return v ? v[1] : ''; }).filter(Boolean);
      if (cells.length) rows.push(cells.join(' | '));
    }
    return '\u0000T' + (rows.length ? (name && isSheet ? '[' + unx(name) + ']\n' : '') + rows.join('\n') : '') + '\u0000';
  });
  x = x.replace(/<text:list-item\b[^>]*>/g, '\u0000•');
  for (const part of x.split('\u0000')) {
    if (!part) continue;
    if (part[0] === 'T') { const t = part.slice(1).trim(); if (t) out.push(t); continue; }
    const bullet = part[0] === '•';
    const t = unx((bullet ? part.slice(1) : part).replace(/<\/text:(?:p|h)>/g, '\n').replace(/<[^>]+>/g, ''));
    const lines = t.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
    lines.forEach((l, i) => out.push(bullet && i === 0 ? '• ' + l : l));
  }
  return out.join('\n').slice(0, max);
}

module.exports = { parseKululoend, fillKululoend, docxText, odfText, xlsxText, readXlsx, toNum, evalFormula, isYellowRgb, applyTint, roleOf };
