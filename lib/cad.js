'use strict';
// AutoCADi DXF-joonise lugemine ilma lisatarkvarata:
//  - plokid (INSERT) koos atribuutidega (ATTRIB) → sama tabel nagu DATAEXTRACTION
//  - tekstid (TEXT/MTEXT, ka plokkide sees) → märgi tähised asukohaga, nagu PDF-ist
// DWG loetakse otse (lib/dwg.js: AutoCAD 2000–2018+); kui ei õnnestu (2007 vorming, kahjustatud fail), näitame eelvaadet ja juhist.
const { countBlocks } = require('./blocks');
const signs = require('./signs');
const { parseDwg, DwgError } = require('./dwg');

const isDxf = (buf, name) => /\.dxf$/i.test(name || '') || /^\s*0\s*\r?\n\s*SECTION/.test(buf.slice(0, 64).toString('latin1'));
const isDwg = (buf, name) => /\.dwg$/i.test(name || '') || /^AC10\d\d/.test(buf.slice(0, 6).toString('latin1'));
const DWG_VER = { AC1006: 'R10', AC1009: 'R11/R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000–2002', AC1018: '2004–2006', AC1021: '2007–2009', AC1024: '2010–2012', AC1027: '2013–2017', AC1032: '2018–2025' };

function decode(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  if (/^AutoCAD Binary DXF/.test(buf.slice(0, 22).toString('latin1'))) throw new Error('Binaarne DXF – salvesta AutoCADis DXF-ina tekstivormingus (ASCII)');
  const head = buf.slice(0, 4000).toString('latin1');
  const ver = (/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(head) || [])[1] || '';
  // AutoCAD 2007+ (AC1021+) DXF on UTF-8; vanemad koodilehega (Eestis tavaliselt ANSI_1257)
  if (ver >= 'AC1021') return buf.toString('utf8');
  const cp = (/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d+)/.exec(head) || [])[1] || '1257';
  try { return new TextDecoder('windows-' + cp).decode(buf); } catch (e) { return buf.toString('latin1'); }
}

// MTEXT vormingukoodid ja \U+XXXX → puhas tekst
function cleanText(t) {
  return String(t || '')
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+\d([0-9A-Fa-f]{4})/g, '')
    .replace(/\\[Pp]/g, ' ').replace(/\\~/g, ' ')
    .replace(/\\[ACcFfHhQqTtWw][^;\\{}]*;/g, '').replace(/\\[LlOoKkNn]/g, '')
    .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, '$1/$2')
    .replace(/[{}]/g, '').replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[uUoO]/g, '')
    .replace(/\s+/g, ' ').trim();
}

// Grupikoodide paarid → olemid
function parseDxf(buf) {
  const lines = decode(buf).split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const c = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(c)) { i -= 1; continue; } // nihkes rida – proovi järgmisest
    pairs.push([c, lines[i + 1]]);
  }
  const blocks = new Map(); const entities = []; const recs = new Map();
  let section = '', curBlock = null, cur = null, lastInsert = null;
  const flush = () => {
    if (!cur) return;
    const e = cur; cur = null;
    if (section === 'BLOCKS') {
      if (e.type === 'BLOCK') { curBlock = { name: e.name, base: [e.x || 0, e.y || 0], ents: [] }; blocks.set(e.name, curBlock); return; }
      if (e.type === 'ENDBLK') { curBlock = null; return; }
      if (curBlock) curBlock.ents.push(e);
      return;
    }
    if (section === 'TABLES' && e.type === 'BLOCK_RECORD') { if (e.handle) recs.set(e.handle, e); return; }
    if (section !== 'ENTITIES') return;
    if (e.type === 'ATTRIB' && lastInsert) { lastInsert.attrs.push(e); return; }
    if (e.type === 'SEQEND') { lastInsert = null; return; }
    if (e.type === 'INSERT') { e.attrs = []; lastInsert = e.follow ? e : null; }
    entities.push(e);
  };
  for (let i = 0; i < pairs.length; i++) {
    const [c, vRaw] = pairs[i]; const v = vRaw.trim();
    if (c === 0) {
      flush();
      if (v === 'SECTION') { const n = pairs[i + 1]; section = n && n[0] === 2 ? n[1].trim() : ''; i++; continue; }
      if (v === 'ENDSEC') { section = ''; continue; }
      if (v === 'EOF') break;
      cur = { type: v, text: '', x: 0, y: 0, h: 0, rot: 0, sx: 1, sy: 1 };
      continue;
    }
    if (!cur) continue;
    if (section === 'TABLES' && cur.type === 'BLOCK_RECORD') {       // dünaamiline plokk: *U… → algne plokk (AcDbBlockRepBTag 1005)
      if (c === 5) cur.handle = v.toUpperCase(); else if (c === 2) cur.name = v; else if (c === 1005) cur.src = v.toUpperCase();
      continue;
    }
    switch (c) {
      case 1: cur.text += vRaw; break;               // tekst (MTEXT: viimane osa)
      case 3: if (cur.type === 'MTEXT') cur.text += vRaw; break; // MTEXT eelnevad osad
      case 2: cur.name = v; if (cur.type === 'ATTRIB' || cur.type === 'ATTDEF') cur.tag = v; break;
      case 8: cur.layer = v; break;
      case 10: cur.x = +v; break;
      case 20: cur.y = +v; break;
      case 40: cur.h = +v; break;
      case 41: if (cur.type === 'INSERT') cur.sx = +v || 1; break;
      case 42: if (cur.type === 'INSERT') cur.sy = +v || 1; break;
      case 50: cur.rot = +v || 0; break;
      case 66: cur.follow = v === '1'; break;
      case 70: if (cur.type === 'ATTRIB' || cur.type === 'ATTDEF') cur.flags = +v; break;
    }
  }
  flush();
  // dünaamiliste plokkide anonüümsed kujud saavad algse ploki nime (e.block jääb geomeetria jaoks)
  const eff = new Map();
  for (const r of recs.values()) if (r.name && /^\*U/i.test(r.name) && r.src && recs.get(r.src) && recs.get(r.src).name) eff.set(r.name, recs.get(r.src).name);
  if (eff.size) {
    const fix = list => { for (const e of list) if (e.type === 'INSERT' && eff.has(e.name)) { e.block = e.name; e.name = eff.get(e.name); } };
    fix(entities); for (const b of blocks.values()) fix(b.ents);
  }
  return { blocks, entities };
}

// Tekstid koos asukohaga (ka plokkide sees, teisendatud joonise koordinaatidesse)
function collectTexts(dxf) {
  const out = [];
  const tf = (ins, p) => { const a = (ins.rot || 0) * Math.PI / 180, x = (p[0]) * ins.sx, y = (p[1]) * ins.sy; return [ins.x + x * Math.cos(a) - y * Math.sin(a), ins.y + x * Math.sin(a) + y * Math.cos(a)]; };
  const walk = (ents, xf, rot, scale, depth, blockName) => {
    for (const e of ents) {
      if ((e.type === 'TEXT' || e.type === 'MTEXT' || e.type === 'ATTRIB') && e.text) {
        const t = cleanText(e.text); if (!t) continue;
        const [x, y] = xf([e.x, e.y]);
        out.push({ text: t, x, y, angle: (e.rot || 0) + rot, size: (e.h || 1) * scale, block: blockName || '' });
      } else if (e.type === 'INSERT' && depth < 6) {
        const b = dxf.blocks.get(e.block || e.name); if (!b) continue;
        const inner = p => xf(tf(e, [p[0] - b.base[0], p[1] - b.base[1]]));
        walk(b.ents, inner, rot + (e.rot || 0), scale * Math.abs(e.sx || 1), depth + 1, blockName || e.name);
        for (const a of e.attrs || []) if (a.text && !(a.flags & 1)) { const t = cleanText(a.text); if (t) { const [x, y] = xf([a.x, a.y]); out.push({ text: t, x, y, angle: (a.rot || 0) + rot, size: (a.h || 1) * scale, block: blockName || e.name, tag: a.tag }); } }
      }
    }
  };
  walk(dxf.entities, p => p, 0, 1, 0, '');
  return out;
}

const CODE_TAG = /^(t[aä]his|kood|code|m[aä]rk|mark|sign|nr|number|liiklusm[aä]rk)$/i;
const SPEED_TAG = /^(kiirus|speed|km\/?h|v)$/i;

// Peamine: DXF → märgid. Eelistab plokke (täpne), varuvariandina tekstid.
function countDxf(buf, fileName, mapping = {}) { return countModel(parseDxf(buf), mapping, 'DXF'); }
// DWG: sama loendus, joonis loetakse otse DWG-st (lib/dwg.js)
function countDwg(buf, fileName, mapping = {}) {
  const m = parseDwg(buf);
  const r = countModel(m, mapping, `DWG (AutoCAD ${m.info.aasta === 2018 ? '2018+' : m.info.aasta})`);
  r.allikas = 'dwg'; r.dwgInfo = m.info;
  return r;
}
function countModel(dxf, mapping = {}, label = 'DXF') {
  // 1) plokid: INSERT-ide loend nagu DATAEXTRACTION (nimi, kogus, tähis/kiirus atribuutidest)
  const agg = new Map();
  for (const e of dxf.entities) {
    if (e.type !== 'INSERT' || !e.name || /^\*/.test(e.name)) continue; // *Model_Space, anonüümsed (mõõtmed, viirud)
    const at = {}; for (const a of e.attrs || []) if (a.tag) at[a.tag] = cleanText(a.text);
    const code = Object.keys(at).find(k => CODE_TAG.test(k)), speed = Object.keys(at).find(k => SPEED_TAG.test(k));
    const key = [e.name, code ? at[code] : '', speed ? at[speed] : ''].join('\u0001');
    agg.set(key, (agg.get(key) || 0) + (e.count || 1));   // MINSERT: ridu × veerge
  }
  const esc = s => '"' + String(s).replace(/"/g, '""') + '"';
  const csv = ['Name;Count;TÄHIS;KIIRUS'].concat([...agg].map(([k, n]) => { const [nm, c, s] = k.split('\u0001'); return [esc(nm), n, esc(c), esc(s)].join(';'); })).join('\n');
  let blocksRes = null;
  if (agg.size) { try { blocksRes = countBlocks(Buffer.from(csv, 'utf8'), 'dxf.csv', mapping); } catch (e) { blocksRes = null; } }
  // 2) tekstid: märgi tähised, mis on joonisel tekstina (mitte märgiplokkide sees ega nende kõrval – need on juba loetud)
  const texts = collectTexts(dxf);
  const CODE_RE = /(?:^|[^0-9])([1-8]\d{2}[a-e]?[ksv]?)(?![0-9a-z])/i;
  const signIns = [];
  for (const e of dxf.entities) {
    if (e.type !== 'INSERT' || !e.name || /^\*/.test(e.name)) continue;
    const at = {}; for (const a of e.attrs || []) if (a.tag) at[a.tag] = cleanText(a.text);
    const ck = Object.keys(at).find(k => CODE_TAG.test(k));
    let code = ck && signs.isCode(String(at[ck]).toLowerCase()) ? String(at[ck]).toLowerCase() : '';
    if (!code && mapping[e.name] && mapping[e.name] !== '-') code = mapping[e.name];
    if (!code) { const m = CODE_RE.exec(e.name); if (m && signs.isCode(m[1].toLowerCase())) code = m[1].toLowerCase(); }
    if (code) signIns.push({ x: e.x, y: e.y, base: code.slice(0, 3), name: e.name });
  }
  const signBlockNames = new Set(signIns.map(s => s.name));
  // Piketaaž / mõõtkava sammuga numbrid (125, 150, 175 …) ei ole märgitähised: ≥ 5 paljast numbrit, mis on 25 kordsed
  // ja mille naaber (±25/50/100) on samuti joonisel → jäetakse tekstide loendusest välja
  const bareNum = t => { const m = /^\s*(\d{2,4})\s*$/.exec(t.text); return m ? +m[1] : null; };
  const vals = [...new Set(texts.map(bareNum).filter(v => v !== null && v % 25 === 0))];
  const series = new Set(vals.filter(v => [25, 50, 100].some(d => vals.includes(v + d) || vals.includes(v - d))));
  const chain = series.size >= 5 ? series : new Set();
  let chainSkipped = 0;
  const free = texts.filter(t => {
    if (chain.size && chain.has(bareNum(t))) { chainSkipped++; return false; }
    // kõverusraadius (R 300, PR-500.00m), läbimõõt (D 500, DN400, Ø, %%c) – mitte märgid
    if (/(?:^|[\s\\P])(?:R|PR|D|DN|Ø)\s*-?\d|%%c/i.test(t.text)) { chainSkipped++; return false; }
    if (t.block && signBlockNames.has(t.block)) return false;            // märgiploki enda tekst/atribuut
    const m = /^(\d+\s*[x×*]\s*)?([1-8]\d{2})/i.exec(t.text.replace(/\s+/g, ''));
    if (!m) return true;
    const r = Math.max(6 * (t.size || 1), 3);
    return !signIns.some(s => s.base === m[2] && Math.hypot(s.x - t.x, s.y - t.y) <= r);   // tähise silt märgiploki kõrval
  });
  let textRes = null;
  if (free.length) {
    const hs = free.map(t => t.size).filter(h => h > 0).sort((a, b) => a - b);
    const med = hs[Math.floor(hs.length / 2)] || 1, k = 10 / med;
    const runs = free.map(t => ({ page: 1, text: t.text, x: t.x * k, y: t.y * k, angle: ((t.angle % 360) + 360) % 360 > 180 ? (t.angle % 360) - 360 : t.angle % 360, size: t.size * k }));
    try { textRes = signs.countSigns(runs); } catch (e) { textRes = null; }
  }
  const blockSigns = blocksRes ? blocksRes.total : 0, textSigns = textRes ? textRes.total : 0;
  const info = { plokke: [...agg.values()].reduce((a, b) => a + b, 0), plokiliike: new Set([...agg.keys()].map(k => k.split('\u0001')[0])).size, tekste: texts.length, plokkidest: blockSigns, tekstidest: textSigns };
  // 3) liida: plokid + eraldi tekstina olevad tähised
  const rows = new Map();
  const addRows = (list, src) => { for (const r of list || []) { const k = r.code + '|' + (r.variant || ''); const o = rows.get(k); if (o) { o.count += r.count; o.allikas = o.allikas === src ? src : 'plokid+tekst'; } else rows.set(k, Object.assign({}, r, { allikas: src })); } };
  addRows(blocksRes && blocksRes.rows, 'plokk'); addRows(textRes && textRes.rows, 'tekst');
  const out = [...rows.values()].sort((a, b) => String(a.code).localeCompare(String(b.code)) || String(a.variant || '').localeCompare(String(b.variant || '')));
  const note = `AutoCADi ${label}: ${info.plokke} plokki (${info.plokiliike} liiki), ${info.tekste} teksti. Märke ${blockSigns} plokkidest` + (textSigns ? ` ja ${textSigns} tekstina olevatest tähistest` : '') + '. Legend ja tiitliplokk jäetakse välja.' + (chainSkipped ? ` Piketaaži, raadiuse ja läbimõõdu numbreid (${chainSkipped}) ei loetud märkideks.` : '');
  return { rows: out, total: out.reduce((t, r) => t + r.count, 0), unmapped: blocksRes ? blocksRes.unmapped : [], ignored: blocksRes ? blocksRes.ignored : [], lines: blocksRes ? blocksRes.lines : 0, warnings: blocksRes ? blocksRes.warnings.filter(w => !/koguse veerg/.test(w)) : [], columns: {},
    allikas: 'dxf', note, cad: info, legend: textRes ? textRes.legendLabels : 0, check: textRes ? textRes.check.slice(0, 200) : [], postid: textRes ? textRes.posts || 0 : 0, postidelMarke: textRes ? textRes.signsOnPosts || 0 : 0, tekstid: textForAi(texts) };
}

// Joonise tekstid tehisarule / päringu analüüsile (unikaalsed, pikemad ees)
function textForAi(texts, max = 20000) {
  const seen = new Set(); const out = [];
  for (const t of texts.slice().sort((a, b) => b.text.length - a.text.length)) { const k = t.text.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(t.text); }
  return out.join('\n').slice(0, max);
}
function dxfText(buf) { return textForAi(collectTexts(parseDxf(buf)), 60000); }
function dwgText(buf) { return textForAi(collectTexts(parseDwg(buf)), 60000); }

// DWG eelvaade (pisipilt), mille AutoCAD salvestab faili (R13+). Päises baidil 0x0D on eelvaate aadress; seal on
// 16-baidine algusmärk, kogusuurus (RL), kirjete arv (RC) ja iga kirje: kood (1 päis, 2 BMP, 3 WMF, 6 PNG), algus (RL), suurus (RL).
// Eelvaadet näidatakse, kui DWG-d ei õnnestu lugeda.
const DWG_IMG_SENT = Buffer.from([0x1F, 0x25, 0x6D, 0x07, 0xD4, 0x36, 0x28, 0x28, 0x9D, 0x57, 0xCA, 0x3F, 0x9D, 0x44, 0x10, 0x2B]);
function bmpFile(dib) {
  if (dib.length < 16) return null;
  const hs = dib.readUInt32LE(0); if (hs !== 12 && (hs < 40 || hs > 124)) return null;
  const bits = hs === 12 ? dib.readUInt16LE(10) : dib.readUInt16LE(14);
  const comp = hs >= 40 ? dib.readUInt32LE(16) : 0, used = hs >= 40 ? dib.readUInt32LE(32) : 0;
  if (![1, 4, 8, 16, 24, 32].includes(bits)) return null;
  let pal = bits <= 8 ? (used || (1 << bits)) * (hs === 12 ? 3 : 4) : 0;
  if (hs === 40 && (comp === 3 || comp === 6)) pal += comp === 3 ? 12 : 16;   // BI_BITFIELDS maskid
  const fh = Buffer.alloc(14); fh.write('BM', 0, 'latin1'); fh.writeUInt32LE(14 + dib.length, 2); fh.writeUInt32LE(14 + hs + pal, 10);
  return { mime: 'image/bmp', data: Buffer.concat([fh, dib]) };
}
function readDwgImage(buf, a) {
  if (!(a > 0x14) || a + 21 > buf.length || !buf.slice(a, a + 16).equals(DWG_IMG_SENT)) return null;
  const n = buf[a + 20]; if (n < 1 || n > 8 || a + 21 + n * 9 > buf.length) return null;
  let png = null, bmp = null;
  for (let k = 0; k < n; k++) {
    const p = a + 21 + k * 9, code = buf[p], start = buf.readUInt32LE(p + 1), size = buf.readUInt32LE(p + 5);
    if (!size || size > 8e6) continue;
    // algus on faili aadress; mõnel failil suhteline – proovi mõlemat
    const at = [start, a + start].find(x => x > 0 && x + size <= buf.length && (code !== 6 || (buf[x] === 0x89 && buf.toString('latin1', x + 1, x + 4) === 'PNG')) && (code !== 2 || [12, 40, 52, 56, 108, 124].includes(buf.readUInt32LE(x))));
    if (at === undefined) continue;
    if (code === 6) png = buf.slice(at, at + size); else if (code === 2) bmp = buf.slice(at, at + size);
  }
  if (png) return { mime: 'image/png', data: png };
  return bmp ? bmpFile(bmp) : null;
}
function dwgPreview(buf) {
  try {
    if (buf.length < 0x40 || !/^AC10(1[2-9]|[2-9]\d)$/.test(buf.slice(0, 6).toString('latin1'))) return null;
    const r = readDwgImage(buf, buf.readUInt32LE(0x0D));
    if (r) return r;
    // varuvariant: otsi algusmärki faili algusest (eelvaade on tavaliselt esimeste megabaitide hulgas)
    let i = buf.indexOf(DWG_IMG_SENT), tries = 0;
    while (i >= 0 && tries++ < 8) { const x = readDwgImage(buf, i); if (x) return x; i = buf.indexOf(DWG_IMG_SENT, i + 1); }
  } catch (e) { /* vigane fail – eelvaadet pole */ }
  return null;
}

function dwgInfo(buf) {
  const v = buf.slice(0, 6).toString('latin1');
  const pv = dwgPreview(buf);
  return { versioon: DWG_VER[v] ? 'AutoCAD ' + DWG_VER[v] + ' (' + v + ')' : v,
    eelvaade: pv && pv.data.length < 3e6 ? `data:${pv.mime};base64,${pv.data.toString('base64')}` : null,
    juhis: 'Salvesta joonis AutoCADis „AutoCAD 2018 Drawing (*.dwg)“ või DXF-ina (SAVEAS) ja lae see fail uuesti.' };
}

module.exports = { isDxf, isDwg, parseDxf, parseDwg, DwgError, collectTexts, countDxf, countDwg, countModel, dxfText, dwgText, dwgInfo, dwgPreview, cleanText };
