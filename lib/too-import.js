'use strict';
// Objektide nimekirja lugemine failist (PDF, Excel, CSV/tekst). Tulemus: [{ nr, nimi, tehnika, laius }] + valikuline värvitabel { nimi: '#rrggbb' }.
// Tekste (kirjeldused, märkused, allikaviited) ei loeta – ainult number, nimi, tehnika ja laius.
const { pdfText } = require('./pdf');
const { readXlsx } = require('./office');
const { writeZip } = require('./zip');

const clean = s => String(s == null ? '' : s).replace(/[\s ]+/g, ' ').trim();
const toLaius = v => { const n = parseFloat(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) && n > 0 && n < 100 ? Math.round(n * 100) / 100 : 0; };
// Nimi ilma selgitava tekstita: „Keskväljaku piirkond: kuni Haapsalu mnt…“ → „Keskväljaku piirkond“
const nameOf = s => clean(s).split(/\s*:\s/)[0].replace(/[.;,\s]+$/, '').slice(0, 120);
const HEX = /^#?([0-9a-f]{6})$/i;

// --- PDF: tabel veergude x-koordinaatide järgi (Nr | nimi | masin | laius) ---
function fromPdf(buf) {
  const runs = []; pdfText(buf, 60, runs);
  const rows = [];
  for (const pg of [...new Set(runs.map(r => r.page))]) {
    const rs = runs.filter(r => r.page === pg && r.text && !r.image && !r.angle);
    const hd = rs.find(r => clean(r.text) === 'Nr'); if (!hd) continue;
    const head = rs.filter(r => Math.abs(r.y - hd.y) < 2).sort((a, b) => a.x - b.x); if (head.length < 3) continue;
    const xs = head.map(r => r.x - 4), colOf = x => { let c = 0; for (let i = 0; i < xs.length; i++) if (x >= xs[i]) c = i; return c; };
    const body = rs.filter(r => r.y < hd.y - 3);
    const nrs = body.filter(r => colOf(r.x) === 0 && /^\d{1,3}$/.test(clean(r.text))).sort((a, b) => b.y - a.y);
    const cells = nrs.map(n => ({ nr: clean(n.text), y: n.y, c: [[], [], [], []] }));
    for (const r of body) {
      const c = colOf(r.x); if (c === 0 || !cells.length) continue;
      let best = cells[0]; for (const k of cells) if (Math.abs(k.y - r.y) < Math.abs(best.y - r.y)) best = k;
      (best.c[Math.min(c, 3)]).push(r);
    }
    const col = list => list.sort((a, b) => b.y - a.y || a.x - b.x).map(r => clean(r.text)).join(' ');
    for (const k of cells) rows.push({ nr: k.nr, nimi: nameOf(col(k.c[1])), tehnika: clean(col(k.c[2])), laius: toLaius(col(k.c[3])) });
    // „Lisatud objektid“: rida kujul „Nimi – Masin | Nimi – Masin (täpsustus)“ tabeli all
    for (const r of body) if (colOf(r.x) === 0 && !/^\d+$/.test(clean(r.text)) && /\s[–-]\s/.test(r.text) && r.text.includes('|')) {
      for (const part of r.text.split('|')) { const m = /^\s*(.+?)\s+[–-]\s+([^(]+)/.exec(part); if (m) rows.push({ nr: '', nimi: nameOf(m[1]), tehnika: clean(m[2]), laius: 0 }); }
    }
  }
  return { rows: rows.filter(r => r.nimi), varvid: {} };
}

// --- tabel (Excel / CSV): päisest leitakse veerud; ilma päiseta järjekord nr; nimi; tehnika; laius ---
function fromMatrix(m) {
  m = m.map(r => r.map(clean)).filter(r => r.some(Boolean));
  const idx = (h, re) => h.findIndex(x => re.test(x.toLowerCase()));
  let hi = m.findIndex(r => idx(r, /^(nimi|tänav|kõnnitee|objekt)/) >= 0 && (idx(r, /tehnika|masin|värv/) >= 0 || idx(r, /laius/) >= 0));
  const h = hi >= 0 ? m[hi] : [], body = m.slice(hi + 1);
  const ci = hi >= 0 ? { nr: idx(h, /^(nr|jrk|#)/), nimi: idx(h, /^(nimi|tänav|kõnnitee|objekt)/), teh: idx(h, /tehnika|masin/), lai: idx(h, /laius/) } : { nr: 0, nimi: 1, teh: 2, lai: 3 };
  return body.map(r => ({ nr: ci.nr >= 0 ? r[ci.nr] || '' : '', nimi: nameOf(r[ci.nimi]), tehnika: ci.teh >= 0 ? r[ci.teh] || '' : '', laius: ci.lai >= 0 ? toLaius(r[ci.lai]) : 0 })).filter(r => r.nimi && !/^(nr|nimi)$/i.test(r.nimi));
}
function fromXlsx(buf) {
  const sheets = readXlsx(buf).filter(s => !s.state || s.state === 'visible');
  const mat = sh => sh.rows.filter(r => !r.hidden).map(r => { const out = []; for (const [c, v] of Object.entries(r.cells)) { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; out[n - 1] = v; } return Array.from(out, x => x == null ? '' : x); });
  const varvid = {}; let rows = [];
  for (const sh of sheets) {
    const m = mat(sh);
    if (/värv|tehnika/i.test(sh.name) && m.some(r => HEX.test(clean(r[1])))) { for (const r of m) { const hx = HEX.exec(clean(r[1])); if (hx && clean(r[0])) varvid[clean(r[0])] = '#' + hx[1].toLowerCase(); } continue; }
    if (!rows.length) rows = fromMatrix(m);
  }
  return { rows, varvid };
}
function fromText(txt) {
  const lines = String(txt).replace(/^﻿/, '').split(/\r?\n/).filter(x => x.trim()); const sep = lines.some(l => l.includes(';')) ? ';' : lines.some(l => l.includes('\t')) ? '\t' : ',';
  return { rows: fromMatrix(lines.map(l => l.split(sep).map(x => x.replace(/^"|"$/g, '').replace(/""/g, '"')))), varvid: {} };
}

function parseFile(buf, name) {
  const ext = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1] || ''; const e = ext.toLowerCase();
  let r;
  if (e === 'pdf' || buf.slice(0, 5).toString() === '%PDF-') r = fromPdf(buf);
  else if (e === 'xlsx' || e === 'xlsm' || (buf[0] === 0x50 && buf[1] === 0x4b)) r = fromXlsx(buf);
  else r = fromText(buf.toString('utf8'));
  return r;
}

// --- Exceli eksport (sama kuju, mida import loeb): leht „Tööjaotus“ (tehnika lahter värvitud) + leht „Värvid“ ---
const X = v => String(v).replace(/[&<>"\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || ''));
const lum = h => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)); };
function toXlsx(rows, tehnika) {
  const cols = [...new Set([...tehnika.map(t => t.varv), ...rows.map(r => r.varv)].filter(c => /^#[0-9a-f]{6}$/i.test(c || '')))];
  const fillIx = c => cols.indexOf(c) + 3; // fillId 0,1 on reserveeritud; 2 = päis
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', '<fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/></patternFill></fill>', ...cols.map(c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c.slice(1).toUpperCase()}"/></patternFill></fill>`)];
  // stiilid: 0 tavaline, 1 päis, 2 number 0.00, 3+i värvitud (fill i, valge/must kiri)
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>', '<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
    ...cols.map((c, i) => `<xf numFmtId="0" fontId="${lum(c) > 150 ? 3 : 2}" fillId="${i + 3}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`)];
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font></fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`;
  const cell = (ref, v, st) => v === '' || v == null ? `<c r="${ref}" s="${st || 0}"/>` : typeof v === 'number' ? `<c r="${ref}" s="${st || 0}"><v>${v}</v></c>` : `<c r="${ref}" s="${st || 0}" t="inlineStr"><is><t>${X(v)}</t></is></c>`;
  const sheet = (data, widths, freeze) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data.map((row, ri) => `<row r="${ri + 1}">${row.map((c, ci) => cell('ABCD'[ci] + (ri + 1), c.v, c.s)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const H = v => ({ v, s: 1 });
  const s1 = [[H('Nr'), H('Nimi'), H('Tehnika'), H('Laius (m)')], ...rows.map(r => [{ v: /^\d+$/.test(r.nr) ? +r.nr : r.nr }, { v: r.nimi }, { v: r.tehnika, s: r.varv && cols.includes(r.varv) ? fillIx(r.varv) : 0 }, { v: r.laius || '', s: 2 }])];
  const s2 = [[H('Tehnika'), H('Värv')], ...tehnika.map(t => [{ v: t.nimi }, { v: t.varv, s: fillIx(t.varv) }])];
  return writeZip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Tööjaotus" sheetId="1" r:id="rId1"/><sheet name="Värvid" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', styles], ['xl/worksheets/sheet1.xml', sheet(s1, [6, 66, 24, 11], true)], ['xl/worksheets/sheet2.xml', sheet(s2, [26, 12], false)]]);
}
module.exports = { toXlsx, parseFile, fromMatrix, nameOf };
