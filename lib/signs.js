'use strict';
// Liiklusmärkide loendur: liikluskorralduse skeemi (PDF) tekstikihis on iga märgi juures selle tähis
// (351, 158, 421, 686a ...). Sama tähisega tekstide arv on selle märgi kogus. Legend ja tiitliplokk jäetakse välja.
// Loogika on sama mis RPE UTG Abilise programmis (SignCounter.vb).
const fs = require('fs');
const path = require('path');
const { writeZip } = require('./zip');

const CODE = /^[1-6][0-9]{2}[a-z]{0,2}$/;
const LEGEND_WORDS = ['tingmärgid', 'märkused', 'projekteeritud', 'kontrollis', 'koostas', 'kuupäev', 'tellija', 'asukoht', 'aluskaart', 'joonise', 'joonis'];
const ANGLE_TOL = 8, SIZE_TOL = 0.12, LABEL_SIZE_TOL = 0.4;

const GROUPS = { 1: 'Hoiatusmärgid', 2: 'Eesõigusmärgid', 3: 'Keelu- ja mõjualamärgid', 4: 'Kohustusmärgid', 5: 'Osutusmärgid', 6: 'Juhatusmärgid', 7: 'Teeninduskohamärgid' };
const COLOURS = { s: 'sinine taust', v: 'valge taust', k: 'kollane taust (ajutine)' };

// Nimed: kinnitatud = ametlikust määrusest või rpe.ee lehelt; muud on eeldatavad ja tabelis märgitud „kinnitamata“.
const BUILT_IN = [
  ['111', 'Tõkkepuuga raudteeülesõidukoht', 'Hoiatab lähenemisest tõkkepuuga raudteeülesõidukohale.', true],
  ['112', 'Tõkkepuuta raudteeülesõidukoht', 'Hoiatab lähenemisest tõkkepuuta raudteeülesõidukohale.', true],
  ['121', 'Üherööpmeline raudtee', 'Hoiatab ühe rööpapaariga tõkkepuuta raudteeülesõidukohast.', true],
  ['122', 'Mitmerööpmeline raudtee', 'Hoiatab kahe või enama rööpapaariga tõkkepuuta raudteeülesõidukohast.', true],
  ['131', 'Lõikumine trammiteega', 'Hoiatab tee lõikumisest trammiteega.', true],
  ['132', 'Samaliigiliste teede ristmik', 'Hoiatab ristmikust, kus tuleb anda teed paremalt lähenevale.', true],
  ['136', 'Ringristmik', 'Hoiatab märgiga 424 tähistatud ringristmikust.', true],
  ['143', 'Ohtlikud kurvid', 'Hoiatab ohtlikest kurvidest.', true],
  ['144', 'Ohtlikud kurvid', 'Hoiatab ohtlikest kurvidest.', true],
  ['146', 'Järsk tõus', 'Hoiatab järsu tõusuga teelõigust.', true],
  ['151', 'Libe tee', 'Hoiatab libedast teelõigust.', true],
  ['157', 'Ohtlik teepeenar', 'Hoiatab ohtlikust teepeenrast (157a, 157b).', true],
  ['158', 'Teetööd', 'Hoiatab teetöödest; piirab töötsooni (tööpiirkond jääb märkide 158 vahele).', true],
  ['351', 'Kiiruspiirang', 'Number märgil on lubatud kiirus km/h. Ajutisel töötsoonil kollane taust (351k).', false],
  ['421', 'Sõidusuund (nool)', 'Sinine kohustusmärk noolega; kasutatakse ka masina esi- ja tagaküljel.', false],
  ['422', 'Sõidusuund (nool)', 'Sinine kohustusmärk noolega; kasutatakse ka masina esi- ja tagaküljel.', false],
  ['424', 'Ringliiklus', 'Tähistab ringristmikku; sõita tuleb nooltega osutatud suunas.', true],
  ['537', 'Jalakäijate suunamärk (teetöödel kollane)', 'Osutusmärk jalakäijatele; teetöödel kollase taustaga (537ak, 537bk).', false],
  ['684', 'Tõkestustahvel', 'Punakollase triibuga tahvel töökoha tõkestamiseks.', false],
  ['686', 'Püsttähis', 'Punakollane peegeldav püsttähis (686a, 686b) kaalualusega; madalam linnatänavatele, kõrgem maanteedele. Asendatav tähiskoonustega. (Nimetus rpe.ee lehelt.)', true]
];

let catalog = null, userFile = null;
// userFile: valikuline JSON [{ "kood": "684", "nimi": "...", "info": "..." }] (nt DATA_DIR/margikataloog.json)
function setUserFile(f) { userFile = f; catalog = null; }
function loadCatalog() {
  if (catalog) return catalog;
  catalog = new Map(BUILT_IN.map(([code, name, info, verified]) => [code, { code, name, info, verified }]));
  try {
    if (userFile && fs.existsSync(userFile)) {
      const arr = JSON.parse(fs.readFileSync(userFile, 'utf8'));
      if (Array.isArray(arr)) for (const it of arr) { const code = String((it && it.kood) || '').trim().toLowerCase(); if (code) catalog.set(code, { code, name: String(it.nimi || ''), info: String(it.info || ''), verified: true }); }
    }
  } catch (e) { /* vigane kasutaja fail ei sega: sisseehitatud nimekiri jääb */ }
  return catalog;
}
// 537bk → 537b → 537; 351k → 351
function findEntry(code) {
  const cat = loadCatalog(); let key = String(code || '').trim().toLowerCase();
  while (key.length >= 3) { if (cat.has(key)) return cat.get(key); key = key.slice(0, -1); }
  return null;
}
function makeRow(code, count) {
  const e = findEntry(code);
  const row = { code, count, group: GROUPS[code[0]] || '', known: !!e, name: '', info: '', manual: false };
  if (!e) { row.name = 'Tundmatu tähis – kontrolli'; return row; }
  row.name = e.name;
  const parts = [];
  if (e.info) parts.push(e.info);
  const colour = code.length >= 4 ? COLOURS[code[code.length - 1]] : '';
  if (colour) parts.push(colour[0].toUpperCase() + colour.slice(1) + '.');
  if (!e.verified) parts.push('Nimetus kinnitamata – kontrolli.');
  row.info = parts.join(' ');
  return row;
}

// ---- tähtede (tekstijuppide) liitmine sõnadeks ----
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// Tekstijupp lahutatakse tähtedeks (iga täht ligikaudu 0,55 × suurus eelmisest eemal), nii liituvad ka tähthaaval joonistatud sildid.
function glyphsFromRuns(runs) {
  const out = [];
  for (const r of runs) {
    const ux = Math.cos(r.angle * Math.PI / 180), uy = Math.sin(r.angle * Math.PI / 180);
    const chars = [...String(r.text)];
    for (let i = 0; i < chars.length; i++) {
      if (!chars[i].trim()) continue;
      out.push({ page: r.page, text: chars[i], x: r.x + i * r.size * 0.55 * ux, y: r.y + i * r.size * 0.55 * uy, angle: r.angle, size: r.size });
    }
  }
  return out;
}

function buildPieces(glyphs) {
  const pieces = [];
  const byPage = new Map();
  for (const g of glyphs) { if (!byPage.has(g.page)) byPage.set(g.page, []); byPage.get(g.page).push(g); }
  for (const [page, list] of byPage) {
    const parent = list.map((_, i) => i);
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const cell = Math.max(1, ...list.map(g => g.size));
    const grid = new Map();
    list.forEach((g, i) => { const k = Math.floor(g.x / cell) + ',' + Math.floor(g.y / cell); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
    list.forEach((a, i) => {
      const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get((cx + dx) + ',' + (cy + dy)) || []) {
          if (j <= i) continue;
          const b = list[j];
          if (angDiff(a.angle, b.angle) > ANGLE_TOL) continue;
          if (Math.abs(a.size - b.size) > SIZE_TOL * Math.max(a.size, b.size)) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) <= Math.max(a.size, b.size)) parent[find(i)] = find(j);
        }
      }
    });
    const groups = new Map();
    list.forEach((g, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(g); });
    for (const m of groups.values()) {
      const sin = m.reduce((s, g) => s + Math.sin(g.angle * Math.PI / 180), 0), cos = m.reduce((s, g) => s + Math.cos(g.angle * Math.PI / 180), 0);
      const angle = Math.atan2(sin, cos) * 180 / Math.PI, ux = Math.cos(angle * Math.PI / 180), uy = Math.sin(angle * Math.PI / 180);
      const ordered = m.slice().sort((p, q) => (p.x * ux + p.y * uy) - (q.x * ux + q.y * uy));
      const xs = m.map(g => g.x), ys = m.map(g => g.y);
      pieces.push({
        page, text: ordered.map(g => g.text).join(''), angle, size: m.reduce((s, g) => s + g.size, 0) / m.length,
        minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys)
      });
    }
  }
  return pieces;
}

// runs: pdfText(buf, 300, runs) tulemus. Tagastab { rows, total, legendLabels, otherSizeLabels, pages }.
function countSigns(runs) {
  const glyphs = glyphsFromRuns(runs);
  const pieces = buildPieces(glyphs);
  const result = { rows: [], total: 0, legendLabels: 0, otherSizeLabels: 0, pages: new Set(glyphs.map(g => g.page)).size };
  const cand = pieces.filter(p => CODE.test(p.text.toLowerCase()));

  // Legend ja tiitliplokk: joonise raami tüüpsõnade ümbrus
  const legend = new Map();
  for (const p of pieces) {
    const low = p.text.toLowerCase();
    if (!LEGEND_WORDS.some(w => low.includes(w))) continue;
    const a = legend.get(p.page);
    legend.set(p.page, a ? { minX: Math.min(a.minX, p.minX), minY: Math.min(a.minY, p.minY), maxX: Math.max(a.maxX, p.maxX), maxY: Math.max(a.maxY, p.maxY) } : { minX: p.minX, minY: p.minY, maxX: p.maxX, maxY: p.maxY });
  }
  const onMap = [];
  for (const p of cand) {
    const a = legend.get(p.page), cx = (p.minX + p.maxX) / 2, cy = (p.minY + p.maxY) / 2, pad = 8;
    if (a && cx >= a.minX - pad && cx <= a.maxX + pad && cy >= a.minY - pad && cy <= a.maxY + pad) result.legendLabels++;
    else onMap.push(p);
  }

  // Märgitähistel on üks kirjasuurus; teise suurusega kolmekohaline number on majanumber, kaugus vms.
  const known = onMap.filter(p => findEntry(p.text)).map(p => p.size).sort((x, y) => x - y);
  const ref = known.length ? known[Math.floor(known.length / 2)] : 0;
  const counts = new Map();
  for (const p of onMap) {
    if (ref > 0 && Math.abs(p.size - ref) > LABEL_SIZE_TOL * ref) { result.otherSizeLabels++; continue; }
    const code = p.text.toLowerCase(); counts.set(code, (counts.get(code) || 0) + 1);
  }
  for (const code of [...counts.keys()].sort()) result.rows.push(makeRow(code, counts.get(code)));
  result.total = result.rows.reduce((s, r) => s + r.count, 0);
  return result;
}

// ---- Exceli fail (xlsx) ilma sõltuvusteta ----
const X = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colName = i => String.fromCharCode(65 + i);
function signsXlsx(rows, meta = {}) {
  const cell = (r, c, v, s) => {
    const ref = colName(c) + r, st = s ? ` s="${s}"` : '';
    if (typeof v === 'number') return `<c r="${ref}"${st}><v>${v}</v></c>`;
    return `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
  };
  const head = ['Märk', 'Nimetus', 'Rühm', 'Kogus', 'Info'];
  let sheet = `<row r="1" ht="24" customHeight="1">${head.map((h, i) => cell(1, i, h, 1)).join('')}</row>`;
  rows.forEach((row, i) => {
    const r = i + 2;
    sheet += `<row r="${r}">${cell(r, 0, row.code, 2)}${cell(r, 1, row.name)}${cell(r, 2, row.group)}${cell(r, 3, Number(row.count) || 0, 2)}${cell(r, 4, row.info, 3)}</row>`;
  });
  const last = rows.length + 1, total = rows.reduce((s, r) => s + (Number(r.count) || 0), 0), tr = last + 1;
  sheet += `<row r="${tr}">${cell(tr, 2, 'Kokku', 2)}<c r="D${tr}" s="2"><f>SUM(D2:D${last})</f><v>${total}</v></c></row>`;
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="10" customWidth="1"/><col min="2" max="2" width="38" customWidth="1"/><col min="3" max="3" width="24" customWidth="1"/><col min="4" max="4" width="10" customWidth="1"/><col min="5" max="5" width="70" customWidth="1"/></cols><sheetData>${sheet}</sheetData><autoFilter ref="A1:E${Math.max(last, 1)}"/></worksheet>`;
  let info = '';
  [['Joonis', meta.file || ''], ['Koostatud', meta.date || new Date().toISOString().slice(0, 16).replace('T', ' ')], ['Märke kokku', total], ['Märkus', 'Märgid loetud joonise tekstikihist (märgi juures olev tähis); kontrolli arvud skeemi vastu.']]
    .forEach(([k, v], i) => { info += `<row r="${i + 1}">${cell(i + 1, 0, k, 2)}${cell(i + 1, 1, v)}</row>`; });
  const infoXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="90" customWidth="1"/></cols><sheetData>${info}</sheetData></worksheet>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E1915"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"><alignment vertical="center"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`;
  const files = new Map([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Märgid" sheetId="1" r:id="rId1"/><sheet name="Joonis" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', stylesXml], ['xl/worksheets/sheet1.xml', sheetXml], ['xl/worksheets/sheet2.xml', infoXml]
  ]);
  return writeZip(files);
}

module.exports = { countSigns, signsXlsx, findEntry, makeRow, setUserFile, isCode: t => CODE.test(String(t || '').toLowerCase()) };
