'use strict';
// Failide lugemise ja täitmise täpsuse test: kululoend (xlsx), eritingimused (docx), seletuskiri/joonised (pdf).
// node test/office.js  — LibreOffice'i (soffice) olemasolul kontrollitakse täidetud Exceli valemeid ka sõltumatu arvutusega.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { parseKululoend, fillKululoend, docxText, readXlsx } = require('../lib/office');
const { pdfText } = require('../lib/pdf');
const { readZip, writeZip } = require('../lib/zip');

const D = path.join(__dirname, 'kululoend');
const results = []; let failed = 0;
function check(name, fn) {
  try { fn(); results.push(['OK  ', name]); } catch (e) { failed++; results.push(['VIGA', name + ' — ' + (e.message || e).split('\n')[0]]); }
}
const near = (a, b, msg) => assert.ok(typeof a === 'number' && Math.abs(a - b) < 0.005, `${msg}: ${JSON.stringify(a)} ≠ ${b}`);

// ---------- 1. Päris kululoend (HD IV, Kulli sild) ----------
// Päris kliendifailid on ainult kohalikult (test/private on .gitignore'is – repo on avalik); puudumisel need kontrollid vahele
const REAL = [path.join(__dirname, 'private', 'HD_IV_kululoend.xlsx'), '/mnt/user-data/uploads/05911ae2-HD_IV_kululoend.xlsx'].find(f => fs.existsSync(f));
const realBuf = REAL ? fs.readFileSync(REAL) : null;
const checkReal = (name, fn) => realBuf ? check(name, fn) : results.push(['--  ', name + ' – päris fail puudub, vahele jäetud']);
const REAL_ROWS = [
  [61, '70102', 'Tekstiline juhatusmärk (II klassi kile) – 641-"Halliste jõgi"', 'm2', 2],
  [62, '70401a', 'Ühepoolne põrkepiire (sh üleminekudetailid) – N2W5', 'm', 320],
  [63, '70401b', 'Põrkepiire sillal – H2W3, ankurdatud, hmin=1,1 katte pinnast', 'm', 56],
  [64, '70405', 'Ankurdav mahaviik – L-12m-3tk, L-4m-1tk', 'tk', 4],
  [65, '70500a', 'Tähispost – kollane, piirdel', 'tk', 2],
  [66, '70501b', 'Tähispost – kollane, muldesse', 'tk', 21],
  [67, '70901', 'Ajutine liikluskorraldus (s.h. infotahvlid ja liikluskorraldusprojekt)', 'kogusumma', 1],
];
let realK = null;
checkReal('HD IV: 7 kollast rida, kood/nimetus/ühik/kogus/rida', () => {
  realK = parseKululoend(realBuf);
  assert.ok(realK, 'kululoendit ei leitud');
  assert.strictEqual(realK.sheet, 'KULULOEND');
  assert.strictEqual(realK.title, 'Kulli silla remondi põhiprojekt');
  assert.deepStrictEqual(realK.rows.map(r => [r.xr, r.art, r.nm, r.u, r.q]), REAL_ROWS);
  assert.deepStrictEqual([realK.col.art, realK.col.nm, realK.col.u, realK.col.q, realK.col.p, realK.col.s], ['A', 'C', 'E', 'F', 'G', 'H']);
});
checkReal('HD IV: hinna-/summalahtrid ja peatükk', () => {
  const k = realK || parseKululoend(realBuf);
  assert.deepStrictEqual(k.rows.map(r => [r.pc, r.sc]), REAL_ROWS.map(r => ['G' + r[0], 'H' + r[0]]));
  assert.ok(k.rows.every(r => r.sec === 'KULUDE LOEND NR 7: LIIKLUSKORRALDUS- JA OHUTUSVAHENDID'), 'peatükk');
});

// ---------- 2. Sünteetilised variandid (test/kululoend/gen.py) ----------
const EXP = JSON.parse(fs.readFileSync(path.join(D, 'expected.json'), 'utf8'));
const parsed = {};
for (const [file, exp] of Object.entries(EXP)) {
  check(`parse ${file}`, () => {
    const k = parseKululoend(fs.readFileSync(path.join(D, file)));
    parsed[file] = k;
    if (exp === null) { assert.strictEqual(k, null, 'ei tohi leida kollaseid ridu'); return; }
    assert.ok(k, 'kululoendit ei leitud');
    assert.strictEqual(k.sheet, exp.sheet, 'leht');
    for (const [r, c] of Object.entries(exp.col)) assert.strictEqual(k.col[r], c, `veerg ${r}`);
    assert.strictEqual(k.rows.length, exp.rows.length, `ridu ${k.rows.map(r => r.xr)}`);
    exp.rows.forEach((e, i) => {
      const g = k.rows[i];
      if (e.xr) assert.strictEqual(g.xr, e.xr, 'rida');
      if (e.sheet) assert.ok(g.sheet === e.sheet && g.row === e.row, `teise lehe rida ${g.sheet}!${g.row}`);
      assert.strictEqual(g.art, e.art, 'kood'); assert.strictEqual(g.nm, e.nm, 'nimetus');
      assert.strictEqual(g.u, e.u, 'ühik'); assert.strictEqual(g.q, e.q, 'kogus');
      if (e.sec) assert.strictEqual(g.sec, e.sec, 'peatükk');
    });
  });
}
// Nõrgad kohad (gen_w2.py): tingimusvorming, mitu koguse veergu, kollane rida ilma koodi ja koguseta
check('v11/v12: kollane tingimusvormingust (valem, tühi hinnalahter), punane reegel ei loe, märkus', () => {
  const a = parsed['v11_cond_expr.xlsx'], b = parsed['v12_cond_blanks.xlsx'];
  assert.ok(a && /3 rida on kollased tingimusvormingu/.test(a.note), a && a.note);
  assert.ok(b && b.sheets[0].mode === 'hinnalahter' && /tingimusvormingu/.test(b.note));
  const sh = readXlsx(fs.readFileSync(path.join(D, 'v11_cond_expr.xlsx')))[0];
  assert.strictEqual(sh.cf.length, 1, 'ainult kollane reegel jäi alles');
});
check('v13/v14: mitu koguse veergu – pakkuja oma, tühja korral teine veerg; võrdsed → esimene + märkus', () => {
  const a = parsed['v13_two_qty_bidder.xlsx'], b = parsed['v14_two_qty_ambig.xlsx'];
  assert.deepStrictEqual(a.rows.map(r => [r.q, r.qc, !!r.qAlt]), [[1, 'E2', false], [24, 'E3', false], [8, 'D4', true]]);
  assert.ok(/1 real oli kogus ainult teises koguse veerus/.test(a.note) && !/Mitu koguse veergu/.test(a.note), a.note);
  assert.ok(/Mitu koguse veergu \(D „Kogus“, E „Maht“\) – kasutasin veergu D/.test(b.note), b.note);
});
check('v15: kollane rida ilma koodi/koguseta, aga hinnalahtriga ei ole peatüki pealkiri; kollane pealkiri jääb pealkirjaks', () => {
  const k = parsed['v15_yellow_no_code.xlsx'];
  assert.deepStrictEqual(k.rows.map(r => r.xr), [3, 4, 5]); assert.ok(k.rows.every(r => r.sec === 'LIIKLUSKORRALDUS'));
  assert.ok(k.rows[0].qPuudu && k.rows[1].qPuudu);
});
check('RPE enda pakkumise põhi (hinnad täidetud, kollast pole) → null', () => {
  const f = path.join(__dirname, '..', 'templates', 'hinnapakkumine.xlsx');
  if (fs.existsSync(f)) assert.strictEqual(parseKululoend(fs.readFileSync(f)), null);
});

check('päise sõnastused → veeru roll', () => {
  const { roleOf } = require('../lib/office');
  const R = { art: ['Artikli nr', 'Kood', 'Pos.', 'Positsioon', 'Kuluartikkel', 'Tähis'], nr: ['Nr', 'Jrk', 'Jrk nr', 'Nr.'], nm: ['Nimetus', 'Makseartikli nimetus', 'Töö kirjeldus', 'Tööde nimetus', 'Teenus / Toode / Kirjeldus'],
    par: ['Parameetrid', 'Spetsifikatsioon'], u: ['Ühik', 'Mõõtühik', 'Mõõt', 'Ü/M', 'ühik'], q: ['Kogus', 'Maht', 'Kogus ', 'Hulk'],
    p: ['Ühikhind', 'Ühiku hind', 'Ühikuhind (EUR)', 'Hind', 'Hind, €', 'Hind km-ta', 'Ühiku maksumus'], s: ['Summa', 'Maksumus', 'Maksumus kokku (EUR)', 'Kokku', 'Hind kokku', 'Summa km-ta'] };
  for (const [ro, list] of Object.entries(R)) for (const h of list) assert.strictEqual(roleOf(h), ro, `„${h}“`);
  for (const h of ['Kulli silla remondi põhiprojekt', 'SUMMA KANTUD KOKKUVÕTTESSE x', 'Tellija: Transpordiamet']) assert.ok(roleOf(h) !== 'q' && roleOf(h) !== 'p', h);
});

// ---------- 3. Täitmine ----------
// Lahtri väärtus täidetud failis (meie vahemälu) ja valem
function cellsOf(buf) {
  const out = {}; const z = readZip(buf);
  for (const sh of readXlsx(buf)) {
    for (const r of sh.rows) for (const c of Object.keys(r.cells)) out[sh.name + '!' + c + r.r] = { v: r.cells[c] };
    // valemid otse XML-ist (sõltumatult lugejast)
    const xml = z.get(sh.path).toString('utf8').replace(/<(\/?)x:/g, '<$1');
    for (const m of xml.matchAll(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const f = /<f\b[^>]*>([^<]+)<\/f>/.exec(m[2] || ''); if (!f) continue;
      const k = sh.name + '!' + m[1]; out[k] = Object.assign(out[k] || {}, { f: f[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') });
    }
  }
  return out;
}
const filled = {};
function doFill(name, buf, k, spec) {
  const items = spec.map(s => {
    const row = k.rows.find(r => (s.sheet ? r.sheet === s.sheet && r.row === s.row : r.xr === s.xr));
    assert.ok(row, 'täidetavat rida ei leitud: ' + JSON.stringify(s));
    return s.text ? { xr: row.xr, text: s.text } : { xr: row.xr, p: s.p, q: row.q };
  });
  const out = fillKululoend(buf, { sheetPath: k.sheetPath, col: k.col }, items);
  filled[name] = { out, sheet: k.sheet };
  return out;
}
const val = (cells, sheet, ref) => { const key = ref.includes('!') ? ref : sheet + '!' + ref; return cells[key] ? cells[key].v : undefined; };
for (const [file, exp] of Object.entries(EXP)) {
  if (!exp || !exp.fill) continue;
  check(`fill ${file}: hinnad õigetes lahtrites, summad, valemid alles`, () => {
    const buf = fs.readFileSync(path.join(D, file));
    const k = parsed[file] || parseKululoend(buf); assert.ok(k, 'parse');
    const out = doFill(file, buf, k, exp.fill);
    const cells = cellsOf(out);
    for (const [ref, want] of Object.entries(exp.expect)) {
      const got = val(cells, k.sheet, ref);
      if (want === null) assert.ok(got === undefined, `${ref} peab jääma tühjaks, on ${got}`);
      else if (typeof want === 'number') near(got, want, ref);
      else assert.strictEqual(got, want, ref);
    }
    // kliendi valemid jäävad alles; muu XML (veerud, liitmised) puutumata
    const zi = readZip(buf), zo = readZip(out);
    for (const [n, b] of zi) {
      if (!/^xl\/worksheets\/sheet\d+\.xml$/.test(n)) continue;
      const strip = x => x.toString('utf8').replace(/<(\/?)x:/g, '<$1').replace('xmlns:x=', 'xmlns=').replace(/<sheetData[\s\S]*<\/sheetData>|<sheetData\/>/, '');
      assert.strictEqual(strip(zo.get(n)), strip(b), n + ' väljaspool sheetData muutus');
      const fi = [...b.toString('utf8').matchAll(/<c r="([A-Z]+\d+)"[^>]*>(?:(?!<\/c>).)*?<f>([^<]+)<\/f>/g)];
      const co = cellsOf(out);
      const shName = readXlsx(buf).find(s => s.path === n).name;
      const eiPaku = new Set(exp.fill.filter(f => f.text).map(f => { const r = k.rows.find(x => (f.sheet ? x.sheet === f.sheet && x.row === f.row : x.xr === f.xr)); return r && r.sc; }));
      for (const m of fi) { if (eiPaku.has(m[1])) continue; const c = co[shName + '!' + m[1]]; assert.ok(c && c.f === m[2], `valem ${m[1]}=${m[2]} kadus (${c && c.f})`); }
    }
  });
}
check('fill v6: jagatud valemi peamine lahter üle kirjutatud → teised read said tavavalemid', () => {
  const c = cellsOf(filled['v6_shared_formulas.xlsx'].out);
  assert.strictEqual(c['KULULOEND!G5'].f, 'E5*F5'); assert.strictEqual(c['KULULOEND!G6'].f, 'E6*F6');
  assert.strictEqual(c['KULULOEND!F4'].v, 'ei paku'); near(c['KULULOEND!G4'].v, 0, 'G4');
});
check('fill v7: tekstina kogus „1 218,50“ muudeti arvuks', () => {
  const c = cellsOf(filled['v7_pricecol_yellow.xlsx'].out);
  near(c['Hinnad!D4'].v, 1218.5, 'D4'); near(c['Hinnad!D3'].v, 2.5, 'D3');
});
let realOut = null;
checkReal('fill HD IV: G/H lahtrid, „ei paku“, tühi vahesumma H68 = SUM', () => {
  const k = realK || parseKululoend(realBuf);
  const items = k.rows.map((r, i) => i === 2 ? { xr: r.xr, text: 'ei paku' } : { xr: r.xr, p: 10 * (i + 1), q: r.q });
  realOut = fillKululoend(realBuf, { sheetPath: k.sheetPath, col: k.col }, items);
  filled.real = { out: realOut, sheet: 'KULULOEND' };
  const c = cellsOf(realOut); const S = 'KULULOEND!';
  near(c[S + 'G61'].v, 10, 'G61'); near(c[S + 'H61'].v, 20, 'H61'); assert.strictEqual(c[S + 'H61'].f, 'F61*G61');
  near(c[S + 'H62'].v, 6400, 'H62'); assert.strictEqual(c[S + 'G63'].v, 'ei paku'); near(c[S + 'H63'].v, 0, 'H63');
  near(c[S + 'H67'].v, 70, 'H67');
  assert.strictEqual(c[S + 'H68'] && c[S + 'H68'].f, 'SUM(H61:H67)', 'vahesumma valem');
  near(c[S + 'H68'].v, 20 + 6400 + 160 + 100 + 1260 + 70, 'H68');
  assert.ok(!c[S + 'H11'] || c[S + 'H11'].f === undefined, 'teiste peatükkide vahesummasid ei puututa');
  assert.strictEqual(c[S + 'A75'].v, 'KULUDE LOEND NR 1: ÜLDISED', 'valemi =A4 tekstiväärtus alles');
});
checkReal('fill: vana salvestatud info (ainult sheetPath + col) töötab endiselt', () => {
  const out = fillKululoend(realBuf, { sheetPath: 'xl/worksheets/sheet1.xml', col: { art: 'A', nm: 'C', u: 'E', q: 'F', p: 'G', s: 'H' } }, [{ xr: 67, p: 5000, q: 1 }]);
  const c = cellsOf(out); near(c['KULULOEND!G67'].v, 5000, 'G67'); near(c['KULULOEND!H67'].v, 5000, 'H67');
});
check('fill: vananenud vahemälu (Exceli salvestatud fail) arvutatakse ümber', () => {
  // Excelis salvestatud failil on valemite tulemused vahemälus; LibreOffice/eelvaade näitavad neid ümber arvutamata.
  const z = readZip(fs.readFileSync(path.join(D, 'v6_shared_formulas.xlsx')));
  z.set('xl/worksheets/sheet1.xml', Buffer.from(z.get('xl/worksheets/sheet1.xml').toString('utf8').replace(/<f>SUM\(G2:G6\)<\/f>(<v><\/v>)?/, '<f>SUM(G2:G6)</f><v>999</v>')));
  const buf = writeZip(z); const k = parseKululoend(buf);
  const out = fillKululoend(buf, { sheetPath: k.sheetPath, col: k.col }, [{ xr: 2, p: 3000, q: 1 }, { xr: 3, p: 150, q: 2 }, { xr: 4, text: 'ei paku' }]);
  near(cellsOf(out)['KULULOEND!G7'].v, 8600, 'G7');
  filled.stale = { out, sheet: 'KULULOEND', expect: { G7: 8600, G5: 5000 } };
});

// ---------- 4. LibreOffice: sõltumatu ümberarvutus ----------
let soffice = null; try { execFileSync('soffice', ['--version'], { stdio: 'pipe', timeout: 30000 }); soffice = 'soffice'; } catch (e) { soffice = null; }
function parseCsv(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
if (soffice && Object.keys(filled).length) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-lo-'));
  const names = Object.keys(filled);
  names.forEach((n, i) => fs.writeFileSync(path.join(dir, `f${i}.xlsx`), filled[n].out));
  let ok = true;
  try { execFileSync(soffice, ['--headless', `-env:UserInstallation=file://${dir}/profile`, '--convert-to', 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1', '--outdir', dir, ...names.map((n, i) => path.join(dir, `f${i}.xlsx`))], { stdio: 'pipe', timeout: 180000 }); } catch (e) { ok = false; }
  const lo = (i, sheet) => { const f = path.join(dir, `f${i}-${sheet}.csv`); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : null; };
  const loVal = (i, sheet, ref) => { const t = lo(i, sheet); if (!t) return undefined; const m = /^([A-Z]+)(\d+)$/.exec(ref); const c = m[1].split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0); const v = (t[+m[2] - 1] || [])[c - 1]; return v === undefined || v === '' ? undefined : (isNaN(+v) ? v : +v); };
  names.forEach((n, i) => {
    const exp = n === 'real' ? { G61: 10, H61: 20, H62: 6400, G63: 'ei paku', H63: 0, H68: 8010 } : n === 'stale' ? filled.stale.expect : EXP[n].expect;
    check(`LibreOffice arvutab ${n}: ${Object.keys(exp).join(', ')}`, () => {
      assert.ok(ok, 'LibreOffice teisendus ebaõnnestus');
      for (const [ref, want] of Object.entries(exp)) {
        const [sh, r] = ref.includes('!') ? ref.split('!') : [filled[n].sheet, ref];
        const got = loVal(i, sh, r);
        if (want === null) assert.ok(got === undefined, `${ref} peab olema tühi (${got})`);
        else if (typeof want === 'number') near(got, want, ref); else assert.strictEqual(got, want, ref);
      }
    });
  });
  fs.rmSync(dir, { recursive: true, force: true });
} else results.push(['--  ', 'LibreOffice puudub – sõltumatu valemikontroll vahele jäetud']);

// ---------- 5. docx ----------
const REAL_DOCX = [path.join(__dirname, 'private', 'HD_III-1_eritingimused.docx'), '/mnt/user-data/uploads/7771a185-HD_III-1_Teetoode_tehnilise_kirjelduse_eritingimused.docx'].find(f => fs.existsSync(f));
if (REAL_DOCX) check('docx päris eritingimused: 70901 lõik terviklik, täpitähed', () => {
  const t = docxText(fs.readFileSync(REAL_DOCX));
  const L = t.split('\n');
  const i = L.indexOf('KULUDE LOEND NR 7: LIIKLUSKORRALDUS- JA OHUTUSVAHENDID');
  assert.ok(i > 0 && L[i + 1] === '70901 Ajutine liikluskorraldus', 'pealkiri ja artikkel järjest');
  assert.ok(/^a\. Ümberehituse ajal on silla sulgemine\s+lubatud maksimaalselt 4 kuud\. .*kuluartikkel 70901 „Ajutine liikluskorraldus“ all$/.test(L[i + 2]), L[i + 2]);
  assert.ok(t.includes('„Riigimaantee 24180 Veelikse – Vana-Kariste km 7,193 asuv Kulli (664) silla'));
});
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const p = (t, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const num = (id, lvl = 0) => `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`;
function mkDocx(body, extra = {}) {
  const files = new Map([['word/document.xml', Buffer.from(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`)]]);
  for (const [k, v] of Object.entries(extra)) files.set(k, Buffer.from(v));
  return writeZip(files);
}
const NUMBERING = `<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pStyle w:val="Pealkiri1"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/><w:pStyle w:val="Pealkiri2"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val=""/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num></w:numbering>`;
const STYLES = `<w:styles ${W}><w:style w:type="paragraph" w:styleId="Pealkiri1"><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Pealkiri2"><w:basedOn w:val="Pealkiri1"/><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>`;
check('docx: automaatnummerdusega pealkirjad (1., 1.1, 2.1) ja loendid (a), •)', () => {
  const body = p('Üldosa', '<w:pStyle w:val="Pealkiri1"/>') + p('Lähteülesanne', '<w:pStyle w:val="Pealkiri2"/>') + p('Ehitusaegne liikluskorraldus', '<w:pStyle w:val="Pealkiri1"/>') +
    p('Ajutine liikluskorraldus', '<w:pStyle w:val="Pealkiri2"/>') + p('sulgemine kuni 4 kuud;', num(2)) + p('ümbersõit 17 km.', num(2)) + p('jalakäijate ülepääs', num(3));
  const t = docxText(mkDocx(body, { 'word/numbering.xml': NUMBERING, 'word/styles.xml': STYLES }));
  assert.strictEqual(t, '1. Üldosa\n1.1 Lähteülesanne\n2. Ehitusaegne liikluskorraldus\n2.1 Ajutine liikluskorraldus\na) sulgemine kuni 4 kuud;\nb) ümbersõit 17 km.\n• jalakäijate ülepääs');
});
check('docx: tabel ridadena, reavahetus, tekstikast ühekordselt, kustutatud tekst ja väljakood välja, joonealune märkus', () => {
  const cell = t => `<w:tc>${p(t)}</w:tc>`;
  const body = `<w:tbl><w:tr>${cell('Kood')}${cell('Nimetus')}${cell('Kogus')}</w:tr><w:tr>${cell('70901')}<w:tc>${p('Ajutine')}${p('liikluskorraldus')}</w:tc>${cell('1')}</w:tr></w:tbl>` +
    '<w:p><w:r><w:t>Esimene rida</w:t><w:br/><w:t>teine rida</w:t></w:r></w:p>' +
    '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:txbxContent>' + p('Kasti tekst') + '</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>' + p('Kasti tekst') + '</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">Sulgemine </w:t></w:r><w:del w:id="1"><w:r><w:delText>6</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t>4</w:t></w:r></w:ins><w:r><w:t xml:space="preserve"> kuud</w:t></w:r>' +
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
  const notes = `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1">${p('Vt Riigiteede liikluskorralduse juhis.')}</w:footnote></w:footnotes>`;
  const t = docxText(mkDocx(body, { 'word/footnotes.xml': notes }));
  assert.strictEqual(t, 'Kood | Nimetus | Kogus\n70901 | Ajutine; liikluskorraldus | 1\nEsimene rida\nteine rida\nKasti tekst\nSulgemine 4 kuud\nMärkused:\nVt Riigiteede liikluskorralduse juhis.');
});

// ---------- 6. pdf ----------
// Minimaalne PDF (pakkimata vood); fonts: { F1: '<< … >>' }, extra: lisaobjektid (nt ToUnicode)
function mkPdf(pages, fonts, extra = []) {
  const objs = []; const add = s => { objs.push(s); return objs.length; };
  const cat = add(''), pagesId = add('');
  const fontIds = {}; for (const [k, v] of Object.entries(fonts)) fontIds[k] = add(v);
  const extraIds = extra.map(add);
  const res = `<< /Font << ${Object.entries(fontIds).map(([k, id]) => `/${k} ${id} 0 R`).join(' ')} >> >>`;
  const kids = pages.map(c => { const sid = add(`<< /Length ${Buffer.byteLength(c, 'latin1')} >>\nstream\n${c}\nendstream`); return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources ${res} /Contents ${sid} 0 R >>`); });
  objs[cat - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o.replace(/\{(\d+)\}/g, (m, n) => extraIds[+n] + ' 0 R')}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const HELV = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [' + Array(224).fill(500).join(' ') + '] >>';
const T = (x, y, s, f = 'F1', sz = 10) => `BT /${f} ${sz} Tf 1 0 0 1 ${x} ${y} Tm (${s}) Tj ET`;
check('pdf: lehe päis/jalus korduvad → alles ainult esimene; lause üle lehevahetuse', () => {
  const page = (n, body) => [T(50, 800, 'SP2403 Kulli silla seletuskiri'), T(50, 785, 'Koostaja: Valeri Volkov'), ...body.map((l, i) => T(50, 700 - i * 14, l)), T(50, 40, `01.2024 ${n} | 4`)].join('\n');
  const buf = mkPdf([page(1, ['1. \xDCLDOSA', 'Objekt asub Mulgi vallas.']), page(2, ['5. Ehitusaegne liikluskorraldus', 'Ehitamise ajal juhinduda juhisest ning']),
    page(3, ['Majandus- ja taristuministri m\xE4\xE4rusest nr 43.', '\xDCmbers\xF5idu pikkus on ca 17 km.']), page(4, ['Lisad'])], { F1: HELV });
  const t = pdfText(buf);
  assert.strictEqual((t.match(/Koostaja: Valeri Volkov/g) || []).length, 1, 'päis üks kord');
  assert.strictEqual((t.match(/\| 4$/gm) || []).length, 1, 'lehenumber üks kord');
  assert.ok(/juhisest ning\nMajandus- ja taristuministri määrusest nr 43\./.test(t), 'lause jätkub järgmisel lehel ilma päiseta');
  assert.ok(t.includes('Ümbersõidu pikkus on ca 17 km.'), 'täpitähed');
});
check('pdf: sõnavahed asukoha järgi (CAD: iga sõna eraldi), ühe sõna tükid kokku', () => {
  const buf = mkPdf([[T(100, 500, 'Kontrollis'), T(170, 500, 'Koostas'), T(100, 480, 'Tingm'), T(125, 480, '\xE4rgid'), T(100, 460, 'OÜ'.replace('Ü', '\xDC')), T(100, 446, 'Reg nr 14723009'), T(300, 446, 'Ranna tee 13')].join('\n')], { F1: HELV });
  assert.deepStrictEqual(pdfText(buf).split('\n'), ['Kontrollis Koostas', 'Tingmärgid', 'OÜ', 'Reg nr 14723009 Ranna tee 13']);
});
check('pdf: fondi Differences (otilde, scaron …) ja MacRoman kodeering', () => {
  const diff = '<< /Type /Font /Subtype /Type1 /BaseFont /Arial /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [128 /otilde /adieresis /odieresis /udieresis /scaron /zcaron /Otilde /Scaron /quotedblbase /quotedblleft] >> >>';
  const mac = '<< /Type /Font /Subtype /TrueType /BaseFont /Arial /Encoding /MacRomanEncoding >>';
  const buf = mkPdf([[T(50, 700, 'V\\200\\201\\202\\203\\204\\205 \\206\\207 \\210tekst\\211', 'F1'), T(50, 680, '\\233\\212\\232\\237 \\200\\205\\206', 'F2')].join('\n')], { F1: diff, F2: mac });
  assert.deepStrictEqual(pdfText(buf).split('\n'), ['Võäöüšž ÕŠ „tekst“', 'õäöü ÄÖÜ']);
});
check('pdf: ligatuur (ToUnicode → U+FB01) ja poolitusmärk rea lõpus', () => {
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <00> <FF> endcodespacerange\n2 beginbfchar <01> <FB01> <02> <00AD> endbfchar\n1 beginbfrange <20> <7E> <0020> endbfrange\nendcmap end end';
  const f = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode {0} >>`;
  const buf = mkPdf([[T(50, 700, '\\001nantseerimine ja koosk\\365las\\002'), T(50, 686, 'tada')].join('\n')], { F1: f }, [`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`]);
  assert.strictEqual(pdfText(buf), 'finantseerimine ja kooskõlastada');
});
const REAL_PDF = ['/mnt/user-data/uploads/b5ab8ecf-SP2403_PP_TS-3-01_v01_seletuskiri.pdf', path.join(__dirname, 'private', 'seletuskiri.pdf')].find(f => fs.existsSync(f));
if (REAL_PDF) check('pdf päris seletuskiri: LK peatükk terviklik ja järjekorras, päised/jalused ei katkesta', () => {
  const t = pdfText(fs.readFileSync(REAL_PDF));
  assert.strictEqual((t.match(/Koostaja: Valeri Volkov/g) || []).length, 1, 'päis kordub');
  const i = t.indexOf('5. Ehitusaegne liikluskorraldus ja ajutine ümbersõit'); assert.ok(i > 0, 'LK pealkiri');
  const lk = t.slice(i);
  const order = ['Töövõtjal tuleb koostada tööde organiseerimise kava', 'Töövõtja peab tagama jalakäijate ülepääsu kogu ehituse vältel.', 'Sarja-Abja-Paluoja (tee nr 24181)', 'Ümbersõidu pikkus on ca 17 km.', 'korrashoiutöödel“ ning\nMajandus- ja taristuministri 13.07.2018. a. määrusest nr 43'];
  let pos = 0; for (const s of order) { const j = lk.indexOf(s, pos); assert.ok(j >= pos, 'puudub/vales järjekorras: ' + s); pos = j; }
});
else results.push(['--  ', 'päris seletuskirja PDF puudub – vahele jäetud']);

check('odt/ods: lõigud, loendid, tabelid, tühikud (text:s), muudatuste ajalugu välja', () => {
  const { writeZip } = require('../lib/zip');
  const { odfText } = require('../lib/office');
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="t" xmlns:table="tb"';
  const odt = writeZip(new Map([['mimetype', 'application/vnd.oasis.opendocument.text'], ['content.xml', `<?xml version="1.0"?><office:document-content ${ns}><office:body><office:text>`
    + '<text:tracked-changes><text:changed-region><text:p>KUSTUTATUD</text:p></text:changed-region></text:tracked-changes>'
    + '<text:h>4. Tööde korraldus</text:h><text:p>Piirdeaedade ja<text:s/>väravaautomaatika &amp; märgid</text:p>'
    + '<text:list><text:list-item><text:p>Liiklusmärgid 4 tk</text:p></text:list-item></text:list>'
    + '<table:table table:name="Tabel1"><table:table-row><table:table-cell><text:p>70101</text:p></table:table-cell><table:table-cell office:value="4"><text:p>4</text:p></table:table-cell></table:table-row></table:table>'
    + '</office:text></office:body></office:document-content>']]));
  const t = odfText(odt);
  assert.ok(t.includes('Piirdeaedade ja väravaautomaatika & märgid'), t);
  assert.ok(t.includes('• Liiklusmärgid 4 tk')); assert.ok(t.includes('70101 | 4')); assert.ok(!t.includes('KUSTUTATUD')); assert.ok(!t.includes('[Tabel1]'), 'odt tabeli nime ei näita');
  const ods = writeZip(new Map([['content.xml', `<office:document-content ${ns}><office:body><office:spreadsheet><table:table table:name="Kululoend"><table:table-row><table:table-cell><text:p>Märgid</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="21"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`]]));
  assert.strictEqual(odfText(ods), '[Kululoend]\nMärgid | 21');
  assert.throws(() => odfText(writeZip(new Map([['x.txt', 'a']]))), /content\.xml/);
});
check('kululoend ilma kollaseta: LK peatüki read, „Spets.nr.“/„Üh. Hind“ päis, veerunumbrite rida vahele', () => {
  const { writeXlsx } = require('../lib/xlsxw');
  const buf = writeXlsx([{ name: '2.TL', header: false, rows: [
    ['KULUDE LOEND NR 2: TL TEEDE OSA'], ['KULUTUSED Nr. 4: KATEND'], ['Spets.nr.', 'Tööde kirjeldus', 'Mõõtühik', 'Maht', 'Üh. Hind', 'Summa'], [1, 2, 3, 4, 5, 6],
    ['4.1', 'Killustikalus', 'm²', 3611], [], ['KULUTUSED Nr.6: LIIKLUSKORRALDUS- JA OHUTUSVAHENDID'], ['Spets.nr.', 'Tööde kirjeldus', 'Mõõtühik', 'Maht', 'Üh. Hind', 'Summa'], [1, 2, 3, 4, 5, 6],
    ['6.1', 'Liiklusmärgid (I gr)', 'tk', 4], ['', 'postid', 'tk', 2], ['6.2', 'Markeering (valuplast)', 'm²', 29.03], ['6.3', 'Ajutine liikluskorraldus', 'tk', 1]] }]);
  const k = parseKululoend(buf);
  assert.deepStrictEqual(k.rows.map(r => [r.art, r.nm, r.q, r.pc]), [['6.1', 'Liiklusmärgid (I gr)', 4, 'E10'], ['6.1', 'postid', 2, 'E11'], ['6.2', 'Markeering (valuplast)', 29.03, 'E12'], ['6.3', 'Ajutine liikluskorraldus', 1, 'E13']]);
  assert.match(k.note, /Kollaseid lahtreid ei ole – võetud ainult liikluskorralduse peatüki read \(2\.TL\)/);
  assert.strictEqual(k.col.p, 'E');
});
for (const [s, n] of results) console.log(s, n);
const okN = results.filter(r => r[0] === 'OK  ').length;
console.log(`\n${okN}/${okN + failed} kontrolli läbitud`);
if (failed) { console.error(`VIGA – ${failed} kontrolli ebaõnnestus`); process.exit(1); }
console.log('OK – failide lugemise/täitmise testid läbitud');
