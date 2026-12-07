'use strict';
// AutoCADi andmete eksport (DATAEXTRACTION, CSV või Excel): plokkide nimed ja kogused → märkide tabel.
// Tähis võetakse ploki atribuudist (TÄHIS/KOOD/...) või ploki nimest (nt "LM_351k", "Märk 158").
// Plokid, mille nimest tähist ei leia, näidatakse eraldi; kasutaja seos (plokk → tähis) jääb meelde.
const { readXlsx } = require('./office');
const signs = require('./signs');

const CODE_IN = /(?:^|[^0-9a-z])([1-8][0-9]{2}[a-e]?[ksv]?)(?![0-9a-z])/i;
const COL = {
  name: /^(name|block ?name|nimi|ploki ?nimi|plokk|blockname)$/i,
  count: /^(count|kogus|arv|hulk|qty|quantity)$/i,
  code: /^(tähis|tahis|kood|code|märk|mark|sign|liiklusmärk|lm|nr|number)$/i,
  size: /^(mõõt|moot|suurus|size|mõõtmed|grupp|gp|suurusgrupp)$/i,
  speed: /^(kiirus|speed|km\/h|väärtus|vaartus|value|number2|tekst|text)$/i
};

function decodeText(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) { const b = Buffer.from(buf.slice(2)); b.swap16(); return b.toString('utf16le'); }
  const u = buf.toString('utf8');
  if (!u.includes('�')) return u;
  try { return new TextDecoder('windows-1257').decode(buf); } catch (e) { return buf.toString('latin1'); }
}

function parseCsv(text) {
  // eraldaja: see, mis annab esimestel ridadel kõige ühtlasemalt mitu veergu (esimene rida võib olla pealkiri)
  const sample = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 20);
  const score = d => { const n = sample.map(l => l.split(d).length).filter(x => x > 1); if (!n.length) return 0; const m = n.sort((a, b) => a - b)[Math.floor(n.length / 2)]; return n.filter(x => x === m).length * m; };
  const delim = [';', ',', '\t'].map(d => [d, score(d)]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}

function tableFrom(buf, fileName) {
  if (/\.xlsx?$/i.test(fileName || '') || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const sh = readXlsx(buf).find(s => s.rows.length) || { rows: [] };
    const cols = [...new Set(sh.rows.flatMap(r => Object.keys(r.cells)))].sort((a, b) => a.length - b.length || a.localeCompare(b));
    return sh.rows.map(r => cols.map(c => r.cells[c] === undefined ? '' : String(r.cells[c])));
  }
  return parseCsv(decodeText(buf));
}

// mapping: { "ploki nimi": "351" | "-" (ei ole märk) }
function countBlocks(buf, fileName, mapping = {}) {
  const t = tableFrom(buf, fileName);
  const hi = t.findIndex(r => r.some(c => COL.name.test(String(c).trim())) || (r.some(c => COL.count.test(String(c).trim())) && r.some(c => COL.code.test(String(c).trim()))));
  if (hi < 0) throw new Error('Tabelist ei leitud päist (veerg „Name“/„Nimi“ ja „Count“/„Kogus“). Ekspordi DATAEXTRACTION-iga plokkide nimed ja kogused.');
  const head = t[hi].map(c => String(c).trim());
  const idx = k => head.findIndex(h => COL[k].test(h));
  const iN = idx('name'), iC = idx('count'), iK = idx('code'), iS = idx('size'), iV = idx('speed');
  const agg = new Map(), unmapped = new Map(), ignored = new Map();
  let lines = 0;
  for (const r of t.slice(hi + 1)) {
    const name = iN >= 0 ? String(r[iN] || '').trim() : '';
    const cnt = iC >= 0 ? Math.round(parseFloat(String(r[iC]).replace(',', '.'))) : 1;
    if (!(cnt > 0)) continue;
    if (/^(kokku|total|grand total|summa|kokku kogus)\s*:?$/i.test(name)) continue;
    lines++;
    let code = '';
    const attr = iK >= 0 ? String(r[iK] || '').trim().toLowerCase() : '';
    if (attr && signs.isCode(attr)) code = attr;
    else if (attr && CODE_IN.test(attr)) code = CODE_IN.exec(attr)[1].toLowerCase();
    if (!code && name && mapping[name] !== undefined) code = mapping[name];
    if (!code && name && CODE_IN.test(name)) code = CODE_IN.exec(name)[1].toLowerCase();
    if (code === '-') { ignored.set(name, (ignored.get(name) || 0) + cnt); continue; }
    if (!code || !signs.isCode(code)) { const k = name || attr || '(nimeta)'; unmapped.set(k, (unmapped.get(k) || 0) + cnt); continue; }
    const size = iS >= 0 ? String(r[iS] || '').trim() : '';
    let sp = '';
    if (/^35[12]/.test(code)) {
      const v = iV >= 0 ? String(r[iV] || '').trim() : '';
      const m = /^(\d{1,3})(?:\s*km\/h)?$/i.exec(v) || /[_\- ]35[12][a-z]?[_\- ](\d{2,3})(?!\d)/i.exec(name) || /(?:^|[_\- ])(\d{2,3})\s*km\/?h/i.exec(name);
      if (m && +m[1] >= 5 && +m[1] <= 130) sp = String(+m[1]);
    }
    const key = [code, sp, size].join('|');
    const a = agg.get(key) || { code, speed: sp, size, count: 0, blocks: new Set() };
    a.count += cnt; if (name) a.blocks.add(name); agg.set(key, a);
  }
  const rows = [...agg.values()].sort((a, b) => a.code.localeCompare(b.code) || a.speed.localeCompare(b.speed) || a.size.localeCompare(b.size)).map(a => {
    const row = signs.makeRow(a.code, a.count);
    if (a.speed) { row.variant = a.speed; row.name = (row.name && !/Tundmatu/.test(row.name) ? row.name : 'Kiiruspiirang') + ' ' + a.speed + ' km/h'; }
    if (a.size) { row.mood = a.size; row.variant = [row.variant, a.size].filter(Boolean).join(' '); }
    row.blocks = [...a.blocks].slice(0, 5);
    return row;
  });
  const warnings = [];
  if (iC < 0) warnings.push('Tabelis puudub koguse veerg („Count“/„Kogus“) – iga rida loeti üheks märgiks. Kontrolli, et DATAEXTRACTION-is oleks „Count“ veerg kaasas.');
  return {
    rows, total: rows.reduce((s, r) => s + r.count, 0), lines, warnings,
    columns: { name: head[iN] || null, count: head[iC] || null, code: head[iK] || null, size: head[iS] || null, speed: head[iV] || null },
    unmapped: [...unmapped.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    ignored: [...ignored.entries()].map(([name, count]) => ({ name, count }))
  };
}

module.exports = { countBlocks, parseCsv, decodeText };
