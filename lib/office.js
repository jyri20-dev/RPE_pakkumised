'use strict';
// xlsx (kululoend) ja docx (eritingimused) lugemine ning kululoendi hindade tagasi kirjutamine.
const { readZip, writeZip } = require('./zip');

const unx = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const colNum = c => c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? unx(m[1]) : null; };

// Teema värvid (xl/theme/theme1.xml): Exceli indeks 0=lt1, 1=dk1, 2=lt2, 3=dk2, 4..9=accent1..6, 10=hlink, 11=folHlink
function themeColors(z) {
  const x = (z.get('xl/theme/theme1.xml') || '').toString('utf8');
  const get = n => { const m = new RegExp(`<a:${n}>([\\s\\S]*?)</a:${n}>`).exec(x); if (!m) return null; const v = /(?:srgbClr val|lastClr)="([0-9A-Fa-f]{6})"/.exec(m[1]); return v ? v[1] : null; };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map(get);
}
const INDEXED = { 5: 'FFFF00', 13: 'FFFF00', 26: 'FFFFCC', 43: 'FFFF99', 51: 'FFCC00', 34: 'FFFF99', 22: 'C0C0C0' };
function isYellowRgb(hex) {
  if (!hex) return false;
  const h = hex.slice(-6), r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return r >= 200 && g >= 180 && b < Math.min(r, g) - 30;
}
function isYellow(fillXml, theme) {
  if (!/patternType="solid"/.test(fillXml)) return false;
  const fg = /<fgColor\b[^>]*\/?>/.exec(fillXml); if (!fg) return false;
  const rgb = attr(fg[0], 'rgb'), idx = attr(fg[0], 'indexed'), th = attr(fg[0], 'theme'), tint = parseFloat(attr(fg[0], 'tint') || '0');
  let hex = rgb ? rgb.slice(-6) : idx !== null ? INDEXED[+idx] : th !== null && theme ? theme[+th] : null;
  if (!hex) return false;
  if (tint) hex = [0, 2, 4].map(i => { const c = parseInt(hex.slice(i, i + 2), 16); const v = tint < 0 ? c * (1 + tint) : c + (255 - c) * tint; return Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0'); }).join('');
  return isYellowRgb(hex);
}

function sheetList(z) {
  const wb = z.get('xl/workbook.xml').toString('utf8');
  const rels = (z.get('xl/_rels/workbook.xml.rels') || '').toString('utf8');
  const relMap = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
  return [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => {
    let t = relMap[attr(m[0], 'r:id')] || ''; t = t.replace(/^\/?xl\//, '').replace(/^\//, '');
    return { name: attr(m[0], 'name'), path: 'xl/' + t };
  });
}

function readXlsx(buf) {
  const z = readZip(buf);
  const ss = []; const sx = z.get('xl/sharedStrings.xml');
  if (sx) for (const m of sx.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(unx([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  const st = (z.get('xl/styles.xml') || '').toString('utf8');
  const theme = themeColors(z);
  const fills = [...((/<fills[^>]*>([\s\S]*?)<\/fills>/.exec(st) || [])[1] || '').matchAll(/<fill>([\s\S]*?)<\/fill>|<fill\/>/g)].map(m => isYellow(m[0], theme));
  const xfs = [...((/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st) || [])[1] || '').matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m => !!fills[+(attr(m[0], 'fillId') || 0)]);
  const sheets = [];
  for (const sh of sheetList(z)) {
    const xml = (z.get(sh.path) || '').toString('utf8');
    const rows = [];
    let rowNo = 0;
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const ra = attr('<row' + rm[1] + '>', 'r'); const r = ra ? +ra : rowNo + 1; rowNo = r;
      const cells = {}; let yellow = false; let colNo = 0;
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const head = '<c' + cm[1] + '>';
        const rr = attr(head, 'r'); colNo = rr ? colNum(rr.replace(/\d+/g, '')) : colNo + 1;
        const ref = colName(colNo) + r, t = attr(head, 't'), s = attr(head, 's');
        if (s && xfs[+s]) yellow = true;
        const inner = cm[2] || '';
        let v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        if (t === 's' && v !== undefined) v = ss[+v];
        else if (t === 'inlineStr') v = unx([...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
        else if (v !== undefined) v = t === 'str' ? unx(v) : (isNaN(+v) ? unx(v) : +v);
        if (v !== undefined && v !== '') cells[ref.replace(/\d+/g, '')] = v;
      }
      rows.push({ r, cells, yellow });
    }
    sheets.push({ name: sh.name, path: sh.path, rows });
  }
  return sheets;
}

// Leia kululoendi struktuur: päiserida, veerud ja kollased read
function parseKululoend(buf) {
  const sheets = readXlsx(buf);
  for (const sh of sheets) {
    const head = sh.rows.find(r => Object.values(r.cells).some(v => /^\s*artikli/i.test(String(v))));
    if (!head) continue;
    const col = {};
    for (const [c, v] of Object.entries(head.cells)) {
      const s = String(v).toLowerCase();
      if (/^\s*artikli/.test(s)) col.art = c; else if (/nimetus|kirjeldus/.test(s)) col.nm = c;
      else if (/parameet/.test(s)) col.par = c;
      else if (/ühiku?\s*hind|^\s*hind/.test(s)) col.p = c;
      else if (/^\s*ühik|mõõt/.test(s)) col.u = c;
      else if (/^\s*maht|kogus/.test(s)) col.q = c; else if (/maksumus|summa/.test(s)) col.s = c;
    }
    if (!col.art || !col.nm) continue;
    const subCol = colNum(col.nm) - colNum(col.art) > 1 ? colName(colNum(col.art) + 1) : null;
    const title = (sh.rows[0] && Object.values(sh.rows[0].cells)[0]) || '';
    const rows = []; let lastArt = '';
    for (const r of sh.rows) {
      if (r.r <= head.r) continue;
      const a = r.cells[col.art];
      if (/^\d{4,6}/.test(String(a ?? ''))) lastArt = String(a).trim().split(/\s/)[0];
      if (!r.yellow || !r.cells[col.nm]) continue;
      const art = (/^\d/.test(String(a ?? '')) ? String(a).trim().split(/\s/)[0] : lastArt) + (subCol && r.cells[subCol] ? String(r.cells[subCol]).trim() : '');
      const nm = String(r.cells[col.nm]).replace(/\s+/g, ' ').trim();
      const par = col.par && r.cells[col.par] ? String(r.cells[col.par]).replace(/\s+/g, ' ').trim() : '';
      rows.push({ xr: r.r, art, nm: par ? `${nm} – ${par}` : nm, u: String(r.cells[col.u] ?? '').replace(/ /g, ' ').trim(), q: +r.cells[col.q] || 1 });
    }
    if (rows.length) return { sheet: sh.name, sheetPath: sh.path, title: String(title), col, rows, note: col.p ? '' : 'Ühikhinna veergu ei leitud – täidetud Excelit ei saa teha (kasuta CSV-d või kopeeri hinnad).' };
  }
  return null;
}

// Jagatud valemi (t="shared") viidete nihutamine konkreetsele lahtrile
function shiftFormula(f, dr, dc) {
  return f.replace(/(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])/g, (m, a, c, b, r) => (a ? c : colName(colNum(c) + dc)).replace(/^/, a) + b + (b ? r : String(+r + dr)));
}
// Kirjuta ühikhinnad (ja maksumuse valem) tagasi originaalfaili
function fillKululoend(buf, info, items) {
  const pc = info.col.p, sc = info.col.s, qc = info.col.q;
  if (!pc) throw new Error('Kliendi kululoendist ei leitud ühikhinna veergu – kasuta CSV-d või kopeeri hinnad käsitsi.');
  const z = readZip(buf);
  let xml = z.get(info.sheetPath).toString('utf8');
  const targets = new Set();
  for (const it of items) { targets.add(pc + it.xr); if (sc) targets.add(sc + it.xr); }
  // 1) Kui ülekirjutatav lahter on jagatud valemi peamine lahter, muuda kõik sama valemi lahtrid tavavalemiteks
  const masters = new Map();
  for (const m of xml.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>(?:(?!<\/c>)[\s\S])*?<f\b([^>]*)>([^<]+)<\/f>/g)) {
    const fa = '<f' + m[2] + '>'; if (attr(fa, 't') === 'shared' && attr(fa, 'si') !== null) masters.set(attr(fa, 'si'), { ref: m[1], f: unx(m[3]) });
  }
  const hit = [...masters.entries()].filter(([, v]) => targets.has(v.ref));
  for (const [si, mst] of hit) {
    const mr = +mst.ref.replace(/[A-Z]+/g, ''), mc = colNum(mst.ref.replace(/\d+/g, ''));
    xml = xml.replace(new RegExp(`(<c\\b[^>]*\\br="([A-Z]+)(\\d+)"[^>]*>(?:(?!</c>)[\\s\\S])*?)<f\\b[^>]*\\bsi="${si}"[^>]*?(?:/>|>[^<]*</f>)`, 'g'),
      (m, pre, c, r) => `${pre}<f>${shiftFormula(mst.f, +r - mr, colNum(c) - mc).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</f>`);
  }
  const setCell = (rowXml, r, c, inner, t) => {
    const ref = c + r;
    const re = new RegExp(`<c\\b([^>]*\\br="${ref}"[^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    const m = re.exec(rowXml);
    const tt = t ? ` t="${t}"` : '';
    if (m) { const s = attr('<c ' + m[1] + '>', 's'); return rowXml.replace(re, `<c r="${ref}"${s ? ` s="${s}"` : ''}${tt}>${inner}</c>`); }
    const n = colNum(c); let pos = rowXml.lastIndexOf('</row>');
    for (const cm of rowXml.matchAll(/<c\b[^>]*\br="([A-Z]+)\d+"/g)) if (colNum(cm[1]) > n) { pos = cm.index; break; }
    return rowXml.slice(0, pos) + `<c r="${ref}"${tt}>${inner}</c>` + rowXml.slice(pos);
  };
  for (const it of items) {
    const re = new RegExp(`<row\\b[^>]*\\br="${it.xr}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
    const m = re.exec(xml); if (!m) continue;
    let rx = m[0];
    if (/\/>$/.test(rx) && !/<\/row>$/.test(rx)) rx = rx.replace(/\s*\/>$/, '></row>');
    if (it.text) {
      rx = setCell(rx, it.xr, pc, `<is><t>${it.text}</t></is>`, 'inlineStr');
      if (sc) rx = setCell(rx, it.xr, sc, '<v>0</v>'); // muidu annaks valem F*G tekstiga #VALUE!
    } else {
      rx = setCell(rx, it.xr, pc, `<v>${Math.round(it.p * 100) / 100}</v>`);
      if (sc && qc) rx = setCell(rx, it.xr, sc, `<f>${qc}${it.xr}*${pc}${it.xr}</f><v>${Math.round(it.p * it.q * 100) / 100}</v>`);
    }
    xml = xml.replace(m[0], rx);
  }
  z.set(info.sheetPath, xml);
  // Excel arvutab valemid avamisel ümber
  let wb = z.get('xl/workbook.xml').toString('utf8');
  if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)\/?>/, (m, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`);
  else wb = wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  z.set('xl/workbook.xml', wb);
  z.delete('xl/calcChain.xml');
  let ct = z.get('[Content_Types].xml').toString('utf8').replace(/<Override[^>]*calcChain[^>]*\/>/, '');
  z.set('[Content_Types].xml', ct);
  const rels = z.get('xl/_rels/workbook.xml.rels');
  if (rels) z.set('xl/_rels/workbook.xml.rels', rels.toString('utf8').replace(/<Relationship[^>]*calcChain[^>]*\/>/, ''));
  return writeZip(z);
}

function docxText(buf) {
  const z = readZip(buf);
  const x = (z.get('word/document.xml') || '').toString('utf8');
  return x.split(/<\/w:p>/).map(p => unx([...p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>/g)].map(m => m[1] ?? ' ').join(''))).map(s => s.trim()).filter(Boolean).join('\n');
}

module.exports = { parseKululoend, fillKululoend, docxText, readXlsx };
