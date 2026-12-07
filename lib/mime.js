'use strict';
// RFC 822 / MIME kirja lugeja ilma sõltuvusteta: päised (ka =?…?= kodeeritud sõnad), multipart (mixed/alternative/related),
// base64 ja quoted-printable, kooditabelid (utf-8, iso-8859-1/-13/-15, windows-1252/-1257 jt), HTML → tekst,
// manused (ka RFC 2231 failinimed) ja edastatud kirjad (message/rfc822 ning .eml manusena).

// Ühebaidiliste kooditabelite ülemine pool (0x80–0xFF); Node ilma täieliku ICU-ta neid ei tunne
const SB = {
  'windows-1257': '\u20ac\u0081\u201a\u0083\u201e\u2026\u2020\u2021\u0088\u2030\u008a\u2039\u008c\u00a8\u02c7\u00b8\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u0098\u2122\u009a\u203a\u009c\u00af\u02db\u009f\u00a0\ufffd\u00a2\u00a3\u00a4\ufffd\u00a6\u00a7\u00d8\u00a9\u0156\u00ab\u00ac\u00ad\u00ae\u00c6\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00f8\u00b9\u0157\u00bb\u00bc\u00bd\u00be\u00e6\u0104\u012e\u0100\u0106\u00c4\u00c5\u0118\u0112\u010c\u00c9\u0179\u0116\u0122\u0136\u012a\u013b\u0160\u0143\u0145\u00d3\u014c\u00d5\u00d6\u00d7\u0172\u0141\u015a\u016a\u00dc\u017b\u017d\u00df\u0105\u012f\u0101\u0107\u00e4\u00e5\u0119\u0113\u010d\u00e9\u017a\u0117\u0123\u0137\u012b\u013c\u0161\u0144\u0146\u00f3\u014d\u00f5\u00f6\u00f7\u0173\u0142\u015b\u016b\u00fc\u017c\u017e\u02d9',
  'windows-1252': '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff',
  'iso-8859-13': '\u0080\u0081\u0082\u0083\u0084\u0085\u0086\u0087\u0088\u0089\u008a\u008b\u008c\u008d\u008e\u008f\u0090\u0091\u0092\u0093\u0094\u0095\u0096\u0097\u0098\u0099\u009a\u009b\u009c\u009d\u009e\u009f\u00a0\u201d\u00a2\u00a3\u00a4\u201e\u00a6\u00a7\u00d8\u00a9\u0156\u00ab\u00ac\u00ad\u00ae\u00c6\u00b0\u00b1\u00b2\u00b3\u201c\u00b5\u00b6\u00b7\u00f8\u00b9\u0157\u00bb\u00bc\u00bd\u00be\u00e6\u0104\u012e\u0100\u0106\u00c4\u00c5\u0118\u0112\u010c\u00c9\u0179\u0116\u0122\u0136\u012a\u013b\u0160\u0143\u0145\u00d3\u014c\u00d5\u00d6\u00d7\u0172\u0141\u015a\u016a\u00dc\u017b\u017d\u00df\u0105\u012f\u0101\u0107\u00e4\u00e5\u0119\u0113\u010d\u00e9\u017a\u0117\u0123\u0137\u012b\u013c\u0161\u0144\u0146\u00f3\u014d\u00f5\u00f6\u00f7\u0173\u0142\u015b\u016b\u00fc\u017c\u017e\u2019',
  'iso-8859-15': '\u0080\u0081\u0082\u0083\u0084\u0085\u0086\u0087\u0088\u0089\u008a\u008b\u008c\u008d\u008e\u008f\u0090\u0091\u0092\u0093\u0094\u0095\u0096\u0097\u0098\u0099\u009a\u009b\u009c\u009d\u009e\u009f\u00a0\u00a1\u00a2\u00a3\u20ac\u00a5\u0160\u00a7\u0161\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u017d\u00b5\u00b6\u00b7\u017e\u00b9\u00ba\u00bb\u0152\u0153\u0178\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff',
  'iso-8859-4': '\u0080\u0081\u0082\u0083\u0084\u0085\u0086\u0087\u0088\u0089\u008a\u008b\u008c\u008d\u008e\u008f\u0090\u0091\u0092\u0093\u0094\u0095\u0096\u0097\u0098\u0099\u009a\u009b\u009c\u009d\u009e\u009f\u00a0\u0104\u0138\u0156\u00a4\u0128\u013b\u00a7\u00a8\u0160\u0112\u0122\u0166\u00ad\u017d\u00af\u00b0\u0105\u02db\u0157\u00b4\u0129\u013c\u02c7\u00b8\u0161\u0113\u0123\u0167\u014a\u017e\u014b\u0100\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u012e\u010c\u00c9\u0118\u00cb\u0116\u00cd\u00ce\u012a\u0110\u0145\u014c\u0136\u00d4\u00d5\u00d6\u00d7\u00d8\u0172\u00da\u00db\u00dc\u0168\u016a\u00df\u0101\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u012f\u010d\u00e9\u0119\u00eb\u0117\u00ed\u00ee\u012b\u0111\u0146\u014d\u0137\u00f4\u00f5\u00f6\u00f7\u00f8\u0173\u00fa\u00fb\u00fc\u0169\u016b\u02d9',
  'iso-8859-2': '\u0080\u0081\u0082\u0083\u0084\u0085\u0086\u0087\u0088\u0089\u008a\u008b\u008c\u008d\u008e\u008f\u0090\u0091\u0092\u0093\u0094\u0095\u0096\u0097\u0098\u0099\u009a\u009b\u009c\u009d\u009e\u009f\u00a0\u0104\u02d8\u0141\u00a4\u013d\u015a\u00a7\u00a8\u0160\u015e\u0164\u0179\u00ad\u017d\u017b\u00b0\u0105\u02db\u0142\u00b4\u013e\u015b\u02c7\u00b8\u0161\u015f\u0165\u017a\u02dd\u017e\u017c\u0154\u00c1\u00c2\u0102\u00c4\u0139\u0106\u00c7\u010c\u00c9\u0118\u00cb\u011a\u00cd\u00ce\u010e\u0110\u0143\u0147\u00d3\u00d4\u0150\u00d6\u00d7\u0158\u016e\u00da\u0170\u00dc\u00dd\u0162\u00df\u0155\u00e1\u00e2\u0103\u00e4\u013a\u0107\u00e7\u010d\u00e9\u0119\u00eb\u011b\u00ed\u00ee\u010f\u0111\u0144\u0148\u00f3\u00f4\u0151\u00f6\u00f7\u0159\u016f\u00fa\u0171\u00fc\u00fd\u0163\u02d9',
  'windows-1250': '\u20ac\u0081\u201a\u0083\u201e\u2026\u2020\u2021\u0088\u2030\u0160\u2039\u015a\u0164\u017d\u0179\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u0098\u2122\u0161\u203a\u015b\u0165\u017e\u017a\u00a0\u02c7\u02d8\u0141\u00a4\u0104\u00a6\u00a7\u00a8\u00a9\u015e\u00ab\u00ac\u00ad\u00ae\u017b\u00b0\u00b1\u02db\u0142\u00b4\u00b5\u00b6\u00b7\u00b8\u0105\u015f\u00bb\u013d\u02dd\u013e\u017c\u0154\u00c1\u00c2\u0102\u00c4\u0139\u0106\u00c7\u010c\u00c9\u0118\u00cb\u011a\u00cd\u00ce\u010e\u0110\u0143\u0147\u00d3\u00d4\u0150\u00d6\u00d7\u0158\u016e\u00da\u0170\u00dc\u00dd\u0162\u00df\u0155\u00e1\u00e2\u0103\u00e4\u013a\u0107\u00e7\u010d\u00e9\u0119\u00eb\u011b\u00ed\u00ee\u010f\u0111\u0144\u0148\u00f3\u00f4\u0151\u00f6\u00f7\u0159\u016f\u00fa\u0171\u00fc\u00fd\u0163\u02d9',};
const CS_ALIAS = {
  'utf8': 'utf-8', 'unicode-1-1-utf-8': 'utf-8', 'us-ascii': 'us-ascii', 'ascii': 'us-ascii', 'ansi_x3.4-1968': 'us-ascii',
  'latin1': 'iso-8859-1', 'latin-1': 'iso-8859-1', 'iso8859-1': 'iso-8859-1', 'iso_8859-1': 'iso-8859-1', 'l1': 'iso-8859-1', 'cp819': 'iso-8859-1',
  'cp1252': 'windows-1252', 'x-cp1252': 'windows-1252', 'win-1252': 'windows-1252',
  'cp1257': 'windows-1257', 'x-cp1257': 'windows-1257', 'win-1257': 'windows-1257', 'baltic': 'windows-1257',
  'cp1250': 'windows-1250', 'x-cp1250': 'windows-1250',
  'latin7': 'iso-8859-13', 'iso8859-13': 'iso-8859-13', 'iso_8859-13': 'iso-8859-13', 'l7': 'iso-8859-13',
  'latin9': 'iso-8859-15', 'iso8859-15': 'iso-8859-15', 'iso_8859-15': 'iso-8859-15', 'latin-9': 'iso-8859-15',
  'latin4': 'iso-8859-4', 'iso8859-4': 'iso-8859-4', 'latin2': 'iso-8859-2', 'iso8859-2': 'iso-8859-2',
  'ucs-2': 'utf-16le', 'utf-16': 'utf-16le', 'unicode': 'utf-16le'
};
const normCs = cs => { const c = String(cs || '').trim().toLowerCase().replace(/^["']+|["']+$/g, '').replace(/\*.*$/, ''); return CS_ALIAS[c] || c; };
const sbDecode = (buf, table) => { let s = ''; for (let i = 0; i < buf.length; i++) { const c = buf[i]; s += c < 128 ? String.fromCharCode(c) : table[c - 128]; } return s; };
const hasBad = s => s.includes('�');

// Baidid → tekst; tundmatu/vale kooditabel → utf-8, kui see ei sobi, siis windows-1252
function decodeBytes(buf, charset) {
  if (!buf || !buf.length) return '';
  const cs = normCs(charset);
  if (cs === 'iso-8859-1') return sbDecode(buf, SB['windows-1252']); // nagu brauserid (WHATWG)
  if (SB[cs]) return sbDecode(buf, SB[cs]);
  if (cs === 'utf-16le' || cs === 'utf-16be') { try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf16le'); } }
  if (!cs || cs === 'utf-8' || cs === 'us-ascii') {
    const u = buf.toString('utf8');
    return hasBad(u) && cs !== 'utf-8' ? sbDecode(buf, SB['windows-1252']) : u;
  }
  try { return new TextDecoder(cs).decode(buf); } catch (e) { /* tundmatu kooditabel */ }
  const u = buf.toString('utf8');
  return hasBad(u) ? sbDecode(buf, SB['windows-1252']) : u;
}

// ---------- päised ----------
const EW = /=\?([^?\s]+)\?([bBqQ])\?([^?]*)\?=/g;
function ewBytes(enc, txt) {
  if (enc.toUpperCase() === 'B') return Buffer.from(txt.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  return Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
}
// =?utf-8?B?…?= sõnad; kõrvuti olevad sama kooditabeli sõnad liidetakse baitidena (mitmebaidine täht võib olla kahe sõna vahel)
function decodeWords(s) {
  s = String(s || '');
  if (!s.includes('=?')) return s;
  const out = []; let last = 0, run = null;
  const flush = () => { if (run) { out.push(decodeBytes(Buffer.concat(run.bufs), run.cs)); run = null; } };
  EW.lastIndex = 0; let m;
  while ((m = EW.exec(s))) {
    const gap = s.slice(last, m.index);
    const cs = normCs(m[1]);
    if (run && /^\s*$/.test(gap) && run.cs === cs) run.bufs.push(ewBytes(m[2], m[3]));
    else if (run && /^\s*$/.test(gap)) { flush(); run = { cs, bufs: [ewBytes(m[2], m[3])] }; }
    else { flush(); out.push(gap); run = { cs, bufs: [ewBytes(m[2], m[3])] }; }
    last = EW.lastIndex;
  }
  flush(); out.push(s.slice(last));
  return out.join('');
}
// 8-bitised päised (ilma kodeeringuta): utf-8, kui sobib, muidu windows-1252/kirja vaikimisi kooditabel
const rawHeader = (v, cs) => {
  if (!/[\x80-\xff]/.test(v)) return v;
  const b = Buffer.from(v, 'latin1'), u = b.toString('utf8');
  return hasBad(u) ? decodeBytes(b, cs || 'windows-1252') : u;
};

function parseHeaderBlock(str) {
  const list = [];
  for (const line of str.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && list.length) list[list.length - 1][1] += ' ' + line.trim();
    else { const i = line.indexOf(':'); if (i > 0) list.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]); }
  }
  return {
    list,
    get: n => { const x = list.find(h => h[0] === n); return x ? x[1] : ''; },
    all: n => list.filter(h => h[0] === n).map(h => h[1])
  };
}
// "Content-Type: text/plain; charset=utf-8; name*0*=utf-8''L%C3%A4..." → { value, params }
function parseParams(v) {
  v = String(v || '');
  const segs = []; let cur = '', q = false;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (c === '"' && v[i - 1] !== '\\') q = !q;
    if (c === ';' && !q) { segs.push(cur); cur = ''; } else cur += c;
  }
  segs.push(cur);
  const value = segs.shift().trim().toLowerCase();
  const params = {}, ext = {};
  for (const s of segs) {
    const i = s.indexOf('='); if (i < 0) continue;
    const k = s.slice(0, i).trim().toLowerCase(); let val = s.slice(i + 1).trim();
    if (/^".*"$/s.test(val)) val = val.slice(1, -1).replace(/\\(.)/g, '$1');
    const m = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(k); if (!m) continue;
    if (m[2] === undefined && !m[3]) { if (!(m[1] in params)) params[m[1]] = val; continue; }
    (ext[m[1]] = ext[m[1]] || []).push({ n: m[2] === undefined ? 0 : +m[2], enc: !!m[3], val });
  }
  // RFC 2231: jätkuread ja charset'keel'%XX
  for (const [k, list] of Object.entries(ext)) {
    list.sort((a, b) => a.n - b.n);
    let cs = ''; const bufs = [];
    list.forEach((p, j) => {
      let val = p.val;
      if (p.enc && j === 0) { const m = /^([^']*)'[^']*'(.*)$/s.exec(val); if (m) { cs = m[1]; val = m[2]; } }
      bufs.push(p.enc ? Buffer.from(val.replace(/%([0-9A-Fa-f]{2})/g, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1') : Buffer.from(val, 'latin1'));
    });
    params[k] = decodeBytes(Buffer.concat(bufs), cs || 'utf-8');
  }
  for (const k of Object.keys(params)) if (!ext[k]) params[k] = decodeWords(rawHeader(params[k]));
  return { value, params };
}
// "Mari Maasikas" <mari@x.ee>, info@y.ee → [{ name, email }]
function parseAddrs(v) {
  const out = []; let cur = '', q = false, a = false;
  for (const c of String(v || '') + ',') {
    if (c === '"') q = !q; else if (c === '<' && !q) a = true; else if (c === '>' && !q) a = false;
    if (c === ',' && !q && !a) { const t = cur.trim(); if (t) out.push(t); cur = ''; } else cur += c;
  }
  return out.map(t => {
    const m = /^(.*?)<([^>]*)>\s*$/.exec(t);
    const email = (m ? m[2] : (/[^\s<>"]+@[^\s<>"]+/.exec(t) || [''])[0]).trim().toLowerCase();
    const name = (m ? m[1] : t.replace(email, '')).trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1').replace(/^\(|\)$/g, '').trim();
    return { name, email };
  }).filter(x => x.email || x.name);
}
const addrText = a => a ? (a.name && a.email ? `${a.name} <${a.email}>` : a.email || a.name) : '';

// ---------- keha ----------
function splitHead(buf) {
  const s = buf.toString('latin1', 0, Math.min(buf.length, 2e6));
  if (/^\r?\n/.test(s)) return { head: '', body: buf.slice(s[0] === '\r' ? 2 : 1) };
  const m = /\r?\n\r?\n/.exec(s);
  if (!m) return { head: s, body: Buffer.alloc(0) };
  return { head: s.slice(0, m.index), body: buf.slice(m.index + m[0].length) };
}
function decodeTE(buf, te) {
  te = String(te || '').trim().toLowerCase();
  if (te === 'base64') return Buffer.from(buf.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (te === 'quoted-printable') return Buffer.from(buf.toString('latin1').replace(/[ \t]+(?=\r?\n)/g, '').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
  return buf;
}
function splitMultipart(buf, boundary) {
  const s = buf.toString('latin1'); const d = '--' + boundary; const parts = [];
  let pos = 0, start = -1;
  for (;;) {
    const i = s.indexOf(d, pos); if (i < 0) break;
    pos = i + d.length;
    if (i > 0 && s[i - 1] !== '\n') continue;
    const close = s.startsWith('--', i + d.length);
    if (!close && i + d.length < s.length && !/[ \t\r\n]/.test(s[i + d.length])) continue;
    if (start >= 0) { let end = i; if (s[end - 1] === '\n') end--; if (s[end - 1] === '\r') end--; parts.push(buf.slice(start, Math.max(start, end))); }
    if (close) { start = -1; break; }
    const nl = s.indexOf('\n', i + d.length); if (nl < 0) { start = -1; break; }
    start = nl + 1; pos = start;
    if (parts.length > 500) break;
  }
  if (start >= 0 && start < s.length) parts.push(buf.slice(start)); // lõpupiir puudub
  return parts;
}

// ---------- HTML → tekst ----------
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', euro: '€', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', bull: '•', middot: '·', copy: '©', reg: '®', deg: '°', sect: '§', times: '×', shy: '', zwnj: '', zwj: '', ensp: ' ', emsp: ' ', thinsp: ' ',
  auml: 'ä', ouml: 'ö', uuml: 'ü', otilde: 'õ', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', Otilde: 'Õ', scaron: 'š', Scaron: 'Š', zcaron: 'ž', Zcaron: 'Ž', eacute: 'é', Eacute: 'É', aring: 'å', szlig: 'ß', frac12: '½', plusmn: '±', sup2: '²', sup3: '³', micro: 'µ', para: '¶' };
const decodeEntities = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } catch (x) { return ''; } }
  return ENT[e] !== undefined ? ENT[e] : ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
});
function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(head|style|script|title|xml|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  // <pre> hoiab reavahetused
  const pres = []; s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (m, x) => { pres.push(x); return `\u0000${pres.length - 1}\u0000`; });
  s = s.replace(/[\r\n]+/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|blockquote|section|article|header|footer|ul|ol|dd|dt)\s*>/gi, '\n')
    .replace(/<(h[1-6]|table|blockquote|ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/t[dh]\s*>/gi, '\t')
    .replace(/<hr\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/\u0000(\d+)\u0000/g, (m, i) => '\n' + pres[+i].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '') + '\n');
  s = decodeEntities(s).replace(/ /g, ' ');
  s = s.split('\n').map(l => l.split('\t').map(c => c.replace(/[ \f\v]+/g, ' ').trim()).filter(Boolean).join(' | ')).join('\n');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- kirja lugemine ----------
const EXT = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'text/plain': '.txt', 'text/html': '.html', 'text/csv': '.csv', 'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx', 'application/msword': '.doc', 'application/vnd.ms-excel': '.xls', 'message/rfc822': '.eml' };
const safeName = n => String(n || '').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').trim().slice(0, 180);

function parse(raw, depth = 0) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw || ''), 'utf8');
  const { head, body } = splitHead(buf);
  const h = parseHeaderBlock(head);
  const ct0 = parseParams(h.get('content-type'));
  const cs0 = ct0.params.charset || '';
  const hv = n => decodeWords(rawHeader(h.get(n), cs0));
  const from = parseAddrs(hv('from'))[0] || null;
  const date = h.get('date');
  const dt = date ? new Date(date.replace(/\s*\([^)]*\)\s*$/, '')) : null;
  const msg = {
    headers: h, subject: hv('subject'), from, to: parseAddrs(hv('to')), cc: parseAddrs(hv('cc')), replyTo: parseAddrs(hv('reply-to'))[0] || null,
    date, dateObj: dt && !isNaN(dt) ? dt : null, messageId: (/<[^>]+>/.exec(h.get('message-id')) || [''])[0],
    text: '', html: '', attachments: [], forwarded: [], notes: [], size: buf.length
  };
  const col = { texts: [], htmls: [], atts: [], fwd: [], notes: [], n: 0 };
  walk(h, body, col, depth, cs0);
  msg.html = col.htmls.join('\n');
  msg.text = (col.texts.join('\n\n').trim() || htmlToText(msg.html)).replace(/\r\n?/g, '\n');
  msg.attachments = col.atts; msg.forwarded = col.fwd; msg.notes = col.notes;
  // nimed korduvad (image001.png) → lisa number
  const seen = new Map();
  for (const a of msg.attachments) { const k = a.filename.toLowerCase(); const c = seen.get(k) || 0; seen.set(k, c + 1); if (c) a.filename = a.filename.replace(/(\.[^.]*)?$/, m => ` (${c + 1})${m}`); }
  return msg;
}

function walk(h, body, col, depth, defCs) {
  if (++col.n > 500 || depth > 8) return;
  const ct = parseParams(h.get('content-type') || 'text/plain');
  const type = ct.value || 'text/plain';
  const cd = parseParams(h.get('content-disposition'));
  const te = h.get('content-transfer-encoding');
  let filename = safeName(cd.params.filename || ct.params.name || '');
  if (type.startsWith('multipart/') && ct.params.boundary) {
    const parts = splitMultipart(body, ct.params.boundary).map(p => { const x = splitHead(p); return { h: parseHeaderBlock(x.head), body: x.body }; });
    if (type === 'multipart/alternative') {
      // tekstiks eelistatakse text/plain varianti, HTML jääb alles; manused kõigist variantidest
      const subs = parts.map(p => { const c = { texts: [], htmls: [], atts: [], fwd: [], notes: [], n: col.n }; walk(p.h, p.body, c, depth + 1, defCs); col.n = c.n; return c; });
      const plain = subs.find(c => c.texts.join('').trim());
      const html = subs.slice().reverse().find(c => c.htmls.join('').trim());
      if (plain) col.texts.push(...plain.texts);
      else if (html) col.texts.push(htmlToText(html.htmls.join('\n')));
      if (html) col.htmls.push(...html.htmls);
      for (const c of subs) { col.atts.push(...c.atts); col.fwd.push(...c.fwd); col.notes.push(...c.notes); }
      return;
    }
    for (const p of parts) walk(p.h, p.body, col, depth + 1, defCs);
    return;
  }
  const data = decodeTE(body, te);
  // edastatud kiri (Outlook „Forward as attachment“ või .eml manusena)
  if (type === 'message/rfc822' || type === 'message/global' || (/\.eml$/i.test(filename) && depth < 6)) {
    const inner = parse(data, depth + 1);
    col.fwd.push(inner);
    for (const a of inner.attachments) col.atts.push(Object.assign({}, a, { forwarded: true }));
    return;
  }
  const disp = cd.value;
  const isText = type === 'text/plain' || type === 'text/html';
  if (isText && !filename && disp !== 'attachment') {
    const t = decodeBytes(data, ct.params.charset || defCs);
    if (type === 'text/html') col.htmls.push(t); else col.texts.push(t);
    return;
  }
  if (type === 'application/ms-tnef' || /^winmail\.dat$/i.test(filename)) { col.notes.push('Kirjas on winmail.dat (Outlooki RTF-vorming) – selle manuseid ei saa lugeda. Palu saatjal saata kiri HTML- või tekstivormingus.'); return; }
  const cid = (/<([^>]+)>/.exec(h.get('content-id')) || [])[1] || '';
  if (!filename) filename = safeName((cid.split('@')[0] || 'manus') + (EXT[type] && !/\.[a-z0-9]{2,5}$/i.test(cid.split('@')[0]) ? EXT[type] : ''));
  col.atts.push({ filename: filename || 'manus', contentType: type, size: data.length, data, inline: disp === 'inline' || (!disp && !!cid), cid });
}

module.exports = { parse, decodeBytes, decodeWords, parseParams, parseAddrs, addrText, htmlToText, decodeTE };
