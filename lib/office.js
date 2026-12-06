'use strict';
// xlsx (kululoend) ja docx (eritingimused) lugemine ning kululoendi hindade tagasi kirjutamine.
const { readZip, writeZip } = require('./zip');

const unx = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const colNum = c => c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? unx(m[1]) : null; };

function isYellow(fillXml) {
  if (!/patternType="solid"/.test(fillXml)) return false;
  const fg = /<fgColor\b[^>]*\/?>/.exec(fillXml); if (!fg) return false;
  const rgb = attr(fg[0], 'rgb'), idx = attr(fg[0], 'indexed');
  if (idx && ['13', '43', '51', '26'].includes(idx)) return true;
  if (rgb) {
    const h = rgb.slice(-6), r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return r >= 220 && g >= 190 && b <= 140;
  }
  return false;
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
  const fills = [...((/<fills[^>]*>([\s\S]*?)<\/fills>/.exec(st) || [])[1] || '').matchAll(/<fill>([\s\S]*?)<\/fill>|<fill\/>/g)].map(m => isYellow(m[0]));
  const xfs = [...((/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st) || [])[1] || '').matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m => !!fills[+(attr(m[0], 'fillId') || 0)]);
  const sheets = [];
  for (const sh of sheetList(z)) {
    const xml = (z.get(sh.path) || '').toString('utf8');
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = +attr(rm[0].slice(0, rm[0].indexOf('>') + 1), 'r');
      const cells = {}; let yellow = false;
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(cm[0], 'r'), t = attr(cm[0], 't'), s = attr(cm[0], 's');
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
      else if (/parameet/.test(s)) col.par = c; else if (/ühik(?!hind)|mõõt/.test(s)) col.u = c;
      else if (/^maht|kogus/.test(s)) col.q = c; else if (/ühikhind/.test(s)) col.p = c; else if (/maksumus|summa/.test(s)) col.s = c;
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
    if (rows.length) return { sheet: sh.name, sheetPath: sh.path, title: String(title), col, rows };
  }
  return null;
}

// Kirjuta ühikhinnad (ja maksumuse valem) tagasi originaalfaili
function fillKululoend(buf, info, items) {
  const z = readZip(buf);
  let xml = z.get(info.sheetPath).toString('utf8');
  const pc = info.col.p, sc = info.col.s, qc = info.col.q;
  const setCell = (rowXml, r, c, inner) => {
    const ref = c + r;
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    const m = re.exec(rowXml);
    if (m) { const s = attr('<c' + m[1] + '>', 's'); return rowXml.replace(re, `<c r="${ref}"${s ? ` s="${s}"` : ''}>${inner}</c>`); }
    const n = colNum(c); let pos = rowXml.lastIndexOf('</row>');
    for (const cm of rowXml.matchAll(/<c r="([A-Z]+)\d+"/g)) if (colNum(cm[1]) > n) { pos = cm.index; break; }
    return rowXml.slice(0, pos) + `<c r="${ref}">${inner}</c>` + rowXml.slice(pos);
  };
  for (const it of items) {
    const re = new RegExp(`<row\\b[^>]*\\br="${it.xr}"[^>]*>[\\s\\S]*?</row>`);
    const m = re.exec(xml); if (!m) continue;
    let rx = m[0];
    if (it.text) rx = setCell(rx, it.xr, pc, `<is><t>${it.text}</t></is>`).replace(`<c r="${pc + it.xr}"`, `<c r="${pc + it.xr}" t="inlineStr"`);
    else {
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

module.exports = { parseKululoend, fillKululoend, docxText };
