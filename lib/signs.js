'use strict';
// Liiklusmärkide loendur: liikluskorralduse skeemi (PDF) tekstikihis on iga märgi juures selle tähis
// (351, 158, 421, 686a ...). Sama tähisega tekstide arv on selle märgi kogus. Legend ja tiitliplokk jäetakse välja.
// Loogika on sama mis RPE UTG Abilise programmis (SignCounter.vb).
const fs = require('fs');
const path = require('path');
const { writeZip } = require('./zip');

// Tähis: rühm 1–7, kaks numbrit, valikuliselt variant (a–e) ja värv (k = kollane ajutine, s = sinine, v = valge)
const CODE = /^[1-8][0-9]{2}[a-e]?[ksv]?$/;
// Tiitliploki sõnad (kast ümber nende jäetakse välja) ja legendi pealkirjad (pealkirja all olev veerg jäetakse välja)
const TITLE_WORDS = ['projekteeritud', 'projekteeris', 'kontrollis', 'koostas', 'kuupäev', 'tellija', 'aluskaart', 'joonise', 'staadium', 'töö nr', 'mõõtkava', 'reg.kood', 'registrikood', 'tel.', 'e-post', 'info@'];
const LEGEND_HEADS = /^(tingm|legend|tähis(ed|tus)|märkide (loetelu|selgitus)|kasutatud märgid)/i;
const ANGLE_TOL = 8, SIZE_TOL = 0.12, LABEL_SIZE_TOL = 0.4;

const GROUPS = { 1: 'Hoiatusmärgid', 2: 'Eesõigusmärgid', 3: 'Keelu- ja mõjualamärgid', 4: 'Kohustusmärgid', 5: 'Osutusmärgid', 6: 'Juhatusmärgid', 7: 'Teeninduskohamärgid', 8: 'Lisatahvlid' };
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
  ['641', 'Tekstiline juhatusmärk', 'Kontrolli tahvli teksti, mõõtu ja paigaldust projekti järgi.', true],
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
  runs.forEach((r, ri) => {
    if (r.image) return;
    const ux = Math.cos(r.angle * Math.PI / 180), uy = Math.sin(r.angle * Math.PI / 180);
    const chars = [...String(r.text)];
    for (let i = 0; i < chars.length; i++) {
      if (!chars[i].trim()) continue;
      out.push({ page: r.page, text: chars[i], x: r.x + i * r.size * 0.55 * ux, y: r.y + i * r.size * 0.55 * uy, angle: r.angle, size: r.size, run: r.text });
    }
  });
  return out;
}

function buildPieces(glyphs) {
  const pieces = [];
  const byPage = new Map();
  for (const g of glyphs) { if (!byPage.has(g.page)) byPage.set(g.page, []); byPage.get(g.page).push(g); }
  for (const [page, list] of byPage) {
    const parent = list.map((_, i) => i);
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const sizes = list.map(g => g.size).sort((a, b) => a - b);
    const cell = Math.max(1, sizes[Math.floor(sizes.length * 0.9)] || 1);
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
          // liida ainult sama rea (baasjoone) suunas: üksteise all olevad read jäävad eraldi
          const ux = Math.cos(a.angle * Math.PI / 180), uy = Math.sin(a.angle * Math.PI / 180), dx = b.x - a.x, dy = b.y - a.y, h = Math.max(a.size, b.size);
          if (Math.abs(dx * ux + dy * uy) <= h && Math.abs(-dx * uy + dy * ux) <= 0.3 * h) parent[find(i)] = find(j);
        }
      }
    });
    const groups = new Map();
    list.forEach((g, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(g); });
    for (const m of groups.values()) {
      const sin = m.reduce((s, g) => s + Math.sin(g.angle * Math.PI / 180), 0), cos = m.reduce((s, g) => s + Math.cos(g.angle * Math.PI / 180), 0);
      const angle = Math.atan2(sin, cos) * 180 / Math.PI, ux = Math.cos(angle * Math.PI / 180), uy = Math.sin(angle * Math.PI / 180);
      const ordered = m.slice().sort((p, q) => (p.x * ux + p.y * uy) - (q.x * ux + q.y * uy));
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const g of m) { if (g.x < minX) minX = g.x; if (g.x > maxX) maxX = g.x; if (g.y < minY) minY = g.y; if (g.y > maxY) maxY = g.y; }
      pieces.push({
        page, text: ordered.map(g => g.text).join(''), angle, size: m.reduce((s, g) => s + g.size, 0) / m.length,
        minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, runs: [...new Set(m.map(g => g.run))]
      });
    }
  }
  return pieces;
}

// Tähis koos kogusega: "2x158", "158(2tk)", "351+158", "158/351"
function parseLabel(text) {
  const t = text.toLowerCase().replace(/\s+/g, '');
  if (CODE.test(t)) return [[t, 1]];
  let m = /^(\d{1,2})[x×*]([1-8]\d{2}[a-e]?[ksv]?)$/.exec(t); if (m && CODE.test(m[2])) return [[m[2], +m[1]]];
  m = /^([1-8]\d{2}[a-e]?[ksv]?)\((\d{1,2})tk\)$/.exec(t); if (m && CODE.test(m[1])) return [[m[1], +m[2]]];
  if (/^[1-8]\d{2}[a-e]?[ksv]?([+/][1-8]\d{2}[a-e]?[ksv]?)+$/.test(t)) { const parts = t.split(/[+/]/); if (parts.every(x => CODE.test(x))) return parts.map(x => [x, 1]); }
  return null;
}

// Lähedased tiitliploki sõnad kokku kastideks (eraldi iga ploki kohta, mitte üks kast üle lehe)
function clusterBoxes(items, gap) {
  const boxes = [];
  for (const p of items) {
    let hit = null;
    for (const b of boxes) if (p.minX <= b.maxX + gap && p.maxX >= b.minX - gap && p.minY <= b.maxY + gap && p.maxY >= b.minY - gap) { hit = b; break; }
    if (hit) { hit.minX = Math.min(hit.minX, p.minX); hit.minY = Math.min(hit.minY, p.minY); hit.maxX = Math.max(hit.maxX, p.maxX); hit.maxY = Math.max(hit.maxY, p.maxY); }
    else boxes.push({ minX: p.minX, minY: p.minY, maxX: p.maxX, maxY: p.maxY });
  }
  return boxes;
}

// runs: pdfText(buf, 300, runs) tulemus. Tagastab { rows, total, legendLabels, otherSizeLabels, check, pages }.
function countSigns(runs) {
  const glyphs = glyphsFromRuns(runs);
  const pieces = buildPieces(glyphs);
  const result = { rows: [], total: 0, legendLabels: 0, otherSizeLabels: 0, check: [], pages: new Set(glyphs.map(g => g.page)).size };
  const cand = [];
  for (const p of pieces) { const lab = parseLabel(p.text); if (lab) cand.push(Object.assign(p, { lab })); }
  const byPage = new Map();
  for (const p of pieces) { if (!byPage.has(p.page)) byPage.set(p.page, []); byPage.get(p.page).push(p); }

  const excluded = new Set();
  for (const [page, list] of byPage) {
    const pc = cand.filter(c => c.page === page);
    // ruudustik kiireks naabrite otsimiseks
    const G = 60, grid = new Map();
    for (const p of list) { const k = Math.floor(p.minX / G) + ',' + Math.floor(p.minY / G); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
    const near = (p, r) => { const out = []; const x0 = Math.floor((p.minX - r) / G), x1 = Math.floor((p.maxX + r) / G), y0 = Math.floor((p.minY - r) / G), y1 = Math.floor((p.maxY + r) / G);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return list;
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const q of grid.get(x + ',' + y) || []) out.push(q); return out; };
    // 1) tiitliplokk
    const tw = list.filter(p => { const l = p.text.toLowerCase(); return TITLE_WORDS.some(w => l.includes(w.replace(' ', ''))) || TITLE_WORDS.some(w => l.includes(w)); });
    for (const b of clusterBoxes(tw, 60)) for (const c of pc) { const cx = (c.minX + c.maxX) / 2, cy = (c.minY + c.maxY) / 2; if (cx >= b.minX - 8 && cx <= b.maxX + 8 && cy >= b.minY - 8 && cy <= b.maxY + 8) excluded.add(c); }
    // 2) legendi pealkiri: selle all olev plokk kuni suurema vaheni
    // Pealkirja enda koordinaatides (joonis võib olla pööratud: tiitliplokk ja legend 90°)
    for (const h of list.filter(p => LEGEND_HEADS.test(p.text))) {
      const ux = Math.cos(h.angle * Math.PI / 180), uy = Math.sin(h.angle * Math.PI / 180);
      const fr = p => { const dx = p.cx - h.cx, dy = p.cy - h.cy; return { u: dx * ux + dy * uy, v: -dx * uy + dy * ux }; };
      const hw = Math.hypot(h.maxX - h.minX, h.maxY - h.minY);
      const below = list.filter(p => p !== h && angDiff(p.angle, h.angle) < 20).map(p => Object.assign({ p }, fr(p))).filter(o => o.v < -0.3 * h.size && o.u >= -hw / 2 - 3 * h.size && o.u <= hw / 2 + 300).sort((a, b) => b.v - a.v);
      let v = 0; const pitch = Math.max(3 * h.size, 25);
      for (const o of below) { if (v - o.v > pitch) break; v = Math.min(v, o.v); if (o.p.lab) excluded.add(o.p); }
    }
    // 3) legendi veerg: ≥3 tähist ühel joonel ühtlase sammuga, igaühe kõrval kirjeldus
    const cols = new Map();
    for (const c of pc) { const a = Math.round(c.angle / 90) * 90; if (angDiff(c.angle, a) > 3) continue; const ux = Math.cos(a * Math.PI / 180), uy = Math.sin(a * Math.PI / 180); const u = c.cx * ux + c.cy * uy, v = -c.cx * uy + c.cy * ux; c._v = v; const k = a + ':' + Math.round((u - (c.maxX - c.minX) / 2 * Math.abs(ux) - (c.maxY - c.minY) / 2 * Math.abs(uy)) / 3); cols.set(k, (cols.get(k) || []).concat([c])); }
    for (const col of cols.values()) {
      if (col.length < 3) continue;
      col.sort((a, b) => b._v - a._v);
      const steps = col.slice(1).map((c, i) => col[i]._v - c._v);
      const med = steps.slice().sort((a, b) => a - b)[Math.floor(steps.length / 2)];
      if (!(med > 0 && med <= 4 * col[0].size)) continue;
      const withText = col.filter(c => near(c, 150).some(p => p !== c && !p.lab && /[a-zõäöü]{4,}/i.test(p.text) && Math.abs(p.minY - c.minY) < c.size && p.minX > c.maxX && p.minX - c.maxX < 150)).length;
      if (withText >= Math.ceil(col.length * 0.6)) col.forEach(c => excluded.add(c));
    }
    // 3a) tähis lause sees (nt "Tel. +372 646 1616", "Leht 1/3"): kõik selle tekstijupid sisaldavad muud teksti
    for (const c of pc) {
      if (excluded.has(c)) continue;
      const other = c.runs.every(t => { const rest = String(t).toLowerCase().replace(c.text.toLowerCase(), ' ').replace(/\s+/g, ' ').trim(); return /[a-zõäöüšž]{3,}|[+:@=]|\d{3,}/i.test(rest); });
      if (other && c.runs.length) { excluded.add(c); c.sentence = true; }
    }
    // 3b) mõõtühik järel ("200 m", "150 km"): see on kaugus, mitte märk
    for (const c of pc) {
      if (excluded.has(c)) continue;
      const ux = Math.cos(c.angle * Math.PI / 180), uy = Math.sin(c.angle * Math.PI / 180);
      const unit = near(c, 2 * c.size).find(p => p !== c && /^(m|km|mm|cm|tk|kg|t|%|°)(\b|$|[^a-zõäöü])/i.test(p.text) && angDiff(p.angle, c.angle) < 8 && (() => { const dx = p.minX - c.maxX, dy = p.minY - c.minY, along = dx * ux + dy * uy, across = -dx * uy + dy * ux; return along > 0 && along < 1.8 * c.size && Math.abs(across) < 0.5 * c.size; })());
      if (unit) { excluded.add(c); c.unit = unit.text; }
    }
    // 4) kirjasuurus: lehe enamuse tähiste suurus (tuntud märkide järgi, muidu kõige sagedasem)
    const onMap = pc.filter(c => !excluded.has(c));
    const known = onMap.filter(c => c.lab.some(([code]) => findEntry(code))).map(c => c.size);
    let ref = 0;
    if (known.length) ref = known.sort((a, b) => a - b)[Math.floor(known.length / 2)];
    else if (onMap.length) { const h = new Map(); for (const c of onMap) { const k = Math.round(c.size * 10) / 10; h.set(k, (h.get(k) || 0) + 1); } ref = [...h.entries()].sort((a, b) => b[1] - a[1])[0][0]; }
    for (const c of onMap) if (ref > 0 && Math.abs(c.size - ref) > LABEL_SIZE_TOL * ref) { excluded.add(c); c.otherSize = true; }
  }

  // Kiiruspiirangu märgi (351/352) number: märgi sees olev "30" on tavaliselt tähise lähedal ja suurem kiri
  for (const c of cand) {
    if (excluded.has(c) || !c.lab.some(([code]) => /^35[12]/.test(code))) continue;
    let best = null, bd = Infinity;
    for (const p of byPage.get(c.page) || []) {
      if (!/^(5|10|20|30|40|50|60|70|80|90|100|110|120)$/.test(p.text) || angDiff(p.angle || 0, c.angle || 0) > 15 || p.size < 1.2 * c.size) continue;
      const d = Math.hypot(p.cx - c.cx, p.cy - c.cy);
      if (d < bd && d <= Math.max(6 * c.size, 3 * p.size) + 6) { bd = d; best = p; }
    }
    if (best) c.speed = best.text;
  }
  const counts = new Map();
  for (const c of cand) {
    if (excluded.has(c)) {
      if (c.otherSize) { result.otherSizeLabels++; result.check.push({ text: c.text, page: c.page, reason: 'teine kirjasuurus' }); }
      else if (c.unit) result.check.push({ text: c.text + ' ' + c.unit, page: c.page, reason: 'mõõtühik järel (kaugus)' });
      else if (c.sentence) result.check.push({ text: c.runs.join(' / ').slice(0, 80), page: c.page, reason: 'osa tekstist (nt telefon, aadress)' });
      else result.legendLabels++;
      continue;
    }
    for (const [code, n] of c.lab) { const k = code + (c.speed && /^35[12]/.test(code) ? '|' + c.speed : ''); counts.set(k, (counts.get(k) || 0) + n); }
  }
  for (const key of [...counts.keys()].sort()) {
    const [code, speed] = key.split('|');
    const row = makeRow(code, counts.get(key));
    if (speed) { row.variant = speed; row.name = (row.name || 'Kiiruspiirang') + ' ' + speed + ' km/h'; }
    result.rows.push(row);
  }
  // Postide hinnang: lähestikku olevad tähised (nt 158 + 351 ühel postil) on üks koht. Tõkkepiirded ja püsttähised (68x) ei ole postil.
  const onPost = cand.filter(c => !excluded.has(c) && !c.lab.every(([code]) => /^68/.test(code)));
  const par = onPost.map((_, i) => i); const fnd = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  // rühm ei tohi venida pikaks ahelaks (rida märke tee ääres = mitu posti): rühma läbimõõt kuni ~2× naabrikaugus
  const members = onPost.map((c, i) => [i]);
  const pairs = [];
  for (let i = 0; i < onPost.length; i++) for (let j = i + 1; j < onPost.length; j++) {
    const a2 = onPost[i], b2 = onPost[j]; if (a2.page !== b2.page) continue;
    const d = Math.hypot(a2.cx - b2.cx, a2.cy - b2.cy), lim = 8.5 * Math.max(a2.size, b2.size);
    if (d <= lim) pairs.push([d, i, j, lim]);
  }
  pairs.sort((x, y) => x[0] - y[0]);
  for (const [, i, j, lim] of pairs) {
    const ri = fnd(i), rj = fnd(j); if (ri === rj) continue;
    const all = members[ri].concat(members[rj]);
    let far = 0; for (const x of all) for (const y of all) far = Math.max(far, Math.hypot(onPost[x].cx - onPost[y].cx, onPost[x].cy - onPost[y].cy));
    if (far > 2 * lim) continue;
    par[ri] = rj; members[rj] = all; members[ri] = [];
  }
  result.posts = new Set(onPost.map((_, i) => fnd(i))).size;
  result.signsOnPosts = onPost.reduce((t, c) => t + c.lab.reduce((u, [, n]) => u + n, 0), 0);
  // Pildina lisatud piktogrammid, mille juures tähist pole (nt jalakäijate või jalgratturite märk): ainult hoiatusena
  const titleBoxes = new Map();
  for (const [page, list] of byPage) titleBoxes.set(page, clusterBoxes(list.filter(p => { const l = p.text.toLowerCase(); return TITLE_WORDS.some(w => l.includes(w)) || LEGEND_HEADS.test(p.text); }), 80));
  result.unlabeledImages = [];
  for (const im of runs.filter(r => r.image)) {
    const sz = Math.max(im.w, im.h);
    if (sz < 3 || sz > 60 || (im.px && Math.max(...im.px) > 1500)) continue;
    if (!((im.yellow || 0) > 0.15 || (im.red || 0) > 0.15)) continue; // töötsooni sinised tähised jms ei ole märgid
    const cx = im.x + im.w / 2, cy = im.y + im.h / 2;
    if ((titleBoxes.get(im.page) || []).some(b => cx >= b.minX - 60 && cx <= b.maxX + 60 && cy >= b.minY - 60 && cy <= b.maxY + 60)) continue;
    const near = cand.some(c => c.page === im.page && !excluded.has(c) && Math.hypot(c.cx - cx, c.cy - cy) <= 2.5 * sz + 10);
    if (!near) result.unlabeledImages.push({ page: im.page, x: Math.round(cx), y: Math.round(cy), size: Math.round(sz), color: (im.yellow || 0) >= (im.red || 0) ? 'kollane' : 'punane' });
  }
  result.total = result.rows.reduce((s, r) => s + r.count, 0);
  return result;
}

// ---- Exceli fail (xlsx) ilma sõltuvusteta ----
const X = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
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
    sheet += `<row r="${r}">${cell(r, 0, row.code, 2)}${cell(r, 1, row.name)}${cell(r, 2, row.group)}${cell(r, 3, Math.max(0, Math.round(Number(row.count) || 0)), 2)}${cell(r, 4, row.info, 3)}</row>`;
  });
  const last = rows.length + 1, total = rows.reduce((s, r) => s + Math.max(0, Math.round(Number(r.count) || 0)), 0), tr = last + 1;
  sheet += `<row r="${tr}">${cell(tr, 2, 'Kokku', 2)}<c r="D${tr}" s="2"><f>SUM(D2:D${Math.max(last, 2)})</f><v>${total}</v></c></row>`;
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

function catalogList() { return [...loadCatalog().values()].map(e => ({ code: e.code, name: e.name, group: GROUPS[e.code[0]] || '' })); }
module.exports = { catalogList, parseLabel, countSigns, signsXlsx, findEntry, makeRow, setUserFile, isCode: t => CODE.test(String(t || '').toLowerCase()) };
