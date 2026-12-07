'use strict';
// Päringu lahtilugemise täpsuse hindamine kuldstandardi vastu.
// Juhtumid: test/mails/*.json (e-kiri, valikuliselt koos manustega = "combo") ja test/docs/*.json (manuse tekst).
// Iga välja kohta: TP (õige), FP (leitud vale/üleliigne väärtus), FN (puudu või vale) → täpsus, saagis, F1.
// Väljad, mida JSON-is pole, jäetakse hindamata; null / false = väärtust ei tohi olla.
// Käivita: node test/parse.js [-v] [--update]   (RPE_FEEDBACK_DIR=kaust – lisaks kasutajate tagasiside juhtumid)
//   -v        näita kõiki erinevusi
//   --update  salvesta praegune tulemus test/parse-score.json (regressioonide piir)
// Väljumiskood ≠ 0, kui mõne välja TP väheneb või FP kasvab võrreldes parse-score.json-iga.
const fs = require('fs');
const path = require('path');
const parse = require('../lib/parse');
const Q = require('../lib/questions');

const VERBOSE = process.argv.includes('-v');
const ONLY = process.argv.slice(2).filter(a => !a.startsWith('-')); // juhtumite filter nime osa järgi, nt "ho-"

const UPDATE = process.argv.includes('--update');
const SCORE_FILE = path.join(__dirname, 'parse-score.json');

// --- võrdlemine ---
const normS = v => String(v).normalize('NFC').toLowerCase().replace(/[„“"”'’‘«»]/g, '').replace(/\s*[–—-]\s*/g, '-').replace(/\s+/g, ' ').replace(/[.,;]$/, '').trim();
const normTel = v => String(v).replace(/\D/g, '').replace(/^372/, '');
const empty = v => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length) || (typeof v === 'number' && !v);
// Objektide massiiv (nt etapid [{ nimi, kestus_kuud, sulgemine }]): sama pikkus ja iga element kuldstandardi võtmete järgi sama
const sameObj = (a, b) => Object.entries(b).every(([k, v]) => v === null ? (a[k] === null || a[k] === undefined) : same(k, a[k], v));
function same(k, a, b) {
  if (Array.isArray(b) && b.some(x => x && typeof x === 'object')) return Array.isArray(a) && a.length === b.length && b.every((x, i) => a[i] && typeof a[i] === 'object' && sameObj(a[i], x));
  if (Array.isArray(b)) { const A = [].concat(a || []).map(x => normS(x)).sort(), B = b.map(x => normS(x)).sort(); return A.join('|') === B.join('|'); }
  if (typeof b === 'number') return Math.abs(parseFloat(String(a).replace(',', '.')) - b) < 0.051;
  if (typeof b === 'boolean') return !!a === b;
  if (k === 'tel') return normTel(a) === normTel(b);
  if (k === 'email') return String(a).toLowerCase() === String(b).toLowerCase();
  return normS(a) === normS(b);
}

// Vana küsimuste moodul tagastab ainult tekste – liigita need teemadeks (ainult võrdlusbaasi jaoks)
function classify(t) {
  const ids = [];
  const add = (re, id) => { if (re.test(t)) ids.push(id); };
  add(/Kui kaua kestab ehitus|ehitustööde planeeritud kestus/i, 'kestus');
  add(/tööde algus|algusaeg/i, 'algus');
  add(/Kui kauaks tee\/sild liikluseks suletakse/i, 'sulg');
  add(/suletud kuni .* ehitus kestab/i, 'faasid');
  add(/jalakäijate/i, 'jalakaijad');
  add(/ühistransport|bussipeatus/i, 'buss');
  add(/foore või eesõigusmärke/i, 'variandid');
  add(/fooride juures/i, 'foor');
  add(/liikluskorralduse projekt/i, 'lkp');
  add(/ümbersõidumarsruut/i, 'ymbersoit');
  add(/talihooldus/i, 'talv');
  add(/ühik on m²/i, 'm2');
  add(/Kumba kogust/i, 'kogus');
  return ids;
}
function questionIds(g, files) {
  if (Q.questionList) return [...new Set(Q.questionList(g, files).flatMap(x => (x.ids || [x.id]).map(i => i.split(':')[0])))];
  return [...new Set(Q.questions(g, files).flatMap(classify))];
}

// --- juhtumid ---
const cases = [];
const addCase = (d, f, name, extra) => {
  const c = Object.assign(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')), extra || {});
  c.name = name;
  if (ONLY.length && !ONLY.some(o => c.name.includes(o))) return;
  c.path = path.join(d, c.file || f.replace(/\.json$/, '.txt'));
  c.kind = c.kind || 'mail';
  if (c.docs) c.docPaths = c.docs.map(x => path.join(d, x));
  cases.push(c);
};
for (const dir of ['mails', 'docs', 'private']) { // private = päris kliendikirjad/dokumendid ainult kohalikult (repo on avalik)
  const d = path.join(__dirname, dir);
  if (!fs.existsSync(d)) continue;
  for (const f of fs.readdirSync(d).filter(x => x.endsWith('.json')).sort()) addCase(d, f, dir + '/' + f.replace(/\.json$/, ''));
}
// Kasutajate tagasiside („See päring loeti valesti“, Seaded → Logid → Tagasiside → zip): RPE_FEEDBACK_DIR=kaust
// Kaustas on alamkaustad <aeg>/case.json + case.txt (või otse *.json). Hinnatakse eraldi („tagasiside.“ eesliide), regressiooni piiri ei mõjuta.
const FEEDBACK_DIR = process.env.RPE_FEEDBACK_DIR;
if (FEEDBACK_DIR) {
  if (!fs.existsSync(FEEDBACK_DIR)) { console.error('RPE_FEEDBACK_DIR kausta ei ole: ' + FEEDBACK_DIR); process.exit(2); }
  const walk = (d, rel, depth) => {
    for (const f of fs.readdirSync(d).sort()) {
      const fp = path.join(d, f);
      if (fs.statSync(fp).isDirectory()) { if (depth < 3) walk(fp, rel ? rel + '/' + f : f, depth + 1); }
      else if (f.endsWith('.json')) addCase(d, f, 'tagasiside/' + (rel ? rel + '/' : '') + f.replace(/\.json$/, ''), { feedback: true });
    }
  };
  walk(path.resolve(FEEDBACK_DIR), '', 0);
}

const stats = {}; // field → {tp, fp, fn}
const S = k => (stats[k] = stats[k] || { tp: 0, fp: 0, fn: 0 });
const diffs = [];
function score(prefix, caseName, got, exp) {
  for (const [k, want] of Object.entries(exp)) {
    if (k === 'kysimused') continue;
    const key = prefix + k, have = got ? got[k] : undefined, s = S(key);
    const ok = !empty(want) && !empty(have) && same(k, have, want);
    if (ok) { s.tp++; continue; }
    if (!empty(have)) s.fp++;
    if (!empty(want)) s.fn++;
    if (!empty(have) || !empty(want)) diffs.push(`${caseName} ${key}: oodatud ${JSON.stringify(want)}, saadud ${JSON.stringify(have === undefined ? null : have)}`);
  }
  if (exp.kysimused) {
    const have = new Set(got ? got._q || [] : []), want = new Set(exp.kysimused), s = S(prefix + 'kysimused');
    for (const id of have) if (want.has(id)) s.tp++; else { s.fp++; diffs.push(`${caseName} ${prefix}kysimused: üleliigne „${id}“`); }
    for (const id of want) if (!have.has(id)) { s.fn++; diffs.push(`${caseName} ${prefix}kysimused: puudu „${id}“`); }
  }
}

const NOW = c => { const [y, m, d] = (c.now || '2026-12-07').split('-').map(Number); return new Date(y, m - 1, d); };
for (const c of cases) {
  const text = fs.readFileSync(c.path, 'utf8');
  if (c.kind === 'doc') {
    const r = parse.analyseDoc(text);
    score('doc.', c.name, Object.assign({}, r, { lk: !!(r.lk && r.lk.trim()) }), c.expect);
    continue;
  }
  let groups;
  try { groups = parse.analyse(text, { now: NOW(c) }); } catch (e) { console.error(c.name, e); groups = []; }
  const files = (c.docPaths || []).map(p => ({ name: path.basename(p), kind: 'doc', doc: parse.analyseDoc(fs.readFileSync(p, 'utf8')) }));
  if (c.kind === 'combo' || c.merge_docs) {
    if (c.kind === 'combo') groups = groups.filter(g => g.rh === c.rh);
    // sama liitmine nagu server.js /api/parsi
    for (const g of groups) {
      const docs = files.filter((f, j) => !c.doc_rh || !c.doc_rh[j] || c.doc_rh[j] === g.rh).map(f => f.doc); // doc_rh: tagasiside juhtumi manuse hange
      if (!g.sulg) { const d = docs.find(x => x.sulg); if (d) g.sulg = d.sulg; }
      if (!g.ymbersoit_km) { const d = docs.find(x => x.ymbersoit_km); if (d) g.ymbersoit_km = d.ymbersoit_km; }
      if (!g.la || g.la === 'Töömaa tähistus') { const d = docs.find(x => x.la); if (d) g.la = d.la; }
      if (!g.nm) { const d = docs.find(x => x.nm); if (d) g.nm = d.nm; }
    }
  }
  for (const g of groups) g._q = questionIds(g, c.doc_rh ? files.filter((f, j) => !c.doc_rh[j] || c.doc_rh[j] === g.rh) : files);
  const pre = (c.feedback ? 'tagasiside.' : '') + (c.kind === 'combo' ? 'combo.' : '');
  // grupid: rh järgi, ilma rh-ta järjekorras
  const used = new Set();
  const s = S(pre + 'grupid');
  for (const e of c.groups) {
    let gi = e.rh ? groups.findIndex((g, i) => !used.has(i) && g.rh === e.rh) : groups.findIndex((g, i) => !used.has(i) && !g.rh);
    if (gi < 0 && !e.rh) gi = groups.findIndex((g, i) => !used.has(i));
    if (gi >= 0) { used.add(gi); s.tp++; } else { s.fn++; diffs.push(`${c.name}: grupp ${e.rh || '(nr-ta)'} puudu`); }
    score(pre, c.name + (c.groups.length > 1 ? '#' + (e.rh || '') : ''), gi >= 0 ? groups[gi] : null, e);
  }
  groups.forEach((g, i) => { if (!used.has(i)) { s.fp++; diffs.push(`${c.name}: üleliigne grupp ${g.rh || '(nr-ta)'}`); } });
}

// --- tulemus ---
const pct = x => (isNaN(x) ? '   –  ' : (x * 100).toFixed(1).padStart(5) + '%');
const rows = Object.keys(stats).sort((a, b) => (a.split('.').length - b.split('.').length) || a.localeCompare(b));
let T = { tp: 0, fp: 0, fn: 0 };
console.log('väli                  TP  FP  FN  täpsus  saagis     F1');
for (const k of rows) {
  const { tp, fp, fn } = stats[k]; T.tp += tp; T.fp += fp; T.fn += fn;
  const p = tp / (tp + fp), r = tp / (tp + fn), f = 2 * tp / (2 * tp + fp + fn);
  console.log(`${k.padEnd(20)} ${String(tp).padStart(4)}${String(fp).padStart(4)}${String(fn).padStart(4)}  ${pct(p)}  ${pct(r)}  ${pct(f)}`);
}
const P = T.tp / (T.tp + T.fp), R = T.tp / (T.tp + T.fn), F = 2 * T.tp / (2 * T.tp + T.fp + T.fn);
console.log(`${'KOKKU'.padEnd(20)} ${String(T.tp).padStart(4)}${String(T.fp).padStart(4)}${String(T.fn).padStart(4)}  ${pct(P)}  ${pct(R)}  ${pct(F)}   (${cases.length} juhtumit)`);
if (VERBOSE || !fs.existsSync(SCORE_FILE)) { console.log('\nErinevused:'); for (const d of diffs) console.log('  ' + d); }

if (UPDATE && FEEDBACK_DIR) { console.error('\n--update ei ole RPE_FEEDBACK_DIR-iga lubatud (tagasiside juhtumid ei kuulu piiri sisse) – lisa need enne test/mails kausta.'); process.exit(2); }
if (UPDATE && !ONLY.length) { fs.writeFileSync(SCORE_FILE, JSON.stringify(stats, null, 1) + '\n'); console.log('\nSalvestatud ' + path.relative(process.cwd(), SCORE_FILE)); process.exit(0); }
if (fs.existsSync(SCORE_FILE) && !ONLY.length) {
  const base = JSON.parse(fs.readFileSync(SCORE_FILE, 'utf8'));
  const bad = [];
  for (const [k, b] of Object.entries(base)) {
    if (k.startsWith('tagasiside.')) continue;
    const s = stats[k] || { tp: 0, fp: 0, fn: 0 };
    if (s.tp < b.tp) bad.push(`${k}: õigeid ${s.tp} < ${b.tp}`);
    if (s.fp > b.fp) bad.push(`${k}: valesid ${s.fp} > ${b.fp}`);
  }
  if (bad.length) { console.error('\nREGRESSIOON:\n  ' + bad.join('\n  ') + '\n\nErinevused:\n  ' + diffs.join('\n  ')); process.exit(1); }
  console.log('\nOK – regressioone pole (piir: test/parse-score.json)');
}
