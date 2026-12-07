'use strict';
// Hanke ülevaate tehisaru tee (lib/hange-ai.js) võlts-API-ga: kaks kõnet sunnitud tööriistaga, kordused, kontroll,
// osaline õnnestumine, aegumine, vahemälu; Excel kasutab tehisaru välju.
// Kui test/private/rapla on olemas ja LibreOffice on paigaldatud: Rapla näidisvastusega Excel peab olema väärtuste poolest
// identne käsitsi koostatud näidisega (test/private/rapla/NAIDIS_*.xlsx).
// Käivita: node test/hange-ai.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

let n = 0; const results = [];
const t = async (name, fn) => { await fn(); n++; results.push(name); };
const NAIDE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'hange-naide.json'), 'utf8'));

// võlts-API: vastab tööriista kutsega; plan[] = järgmiste vastuste muutjad
function fakeApi() {
  const st = { calls: [], plan: [] };
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', c => b += c); req.on('end', async () => {
      const j = JSON.parse(b); st.calls.push(j);
      const name = j.tool_choice && j.tool_choice.name;
      const step = st.plan.length ? st.plan.shift() : null;
      if (step && step.status) { res.writeHead(step.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'ülekoormus' } })); }
      if (step && step.delay) await new Promise(r => setTimeout(r, step.delay));
      let input;
      if (name === 'hanke_kohustused') input = { kohustused: JSON.parse(JSON.stringify(NAIDE.kohustused)) };
      else { input = JSON.parse(JSON.stringify(NAIDE)); delete input.kohustused; }
      if (step && step.mut) step.mut(input, name);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ content: [{ type: 'tool_use', id: 't1', name, input }], stop_reason: step && step.maxTokens ? 'max_tokens' : 'tool_use' }));
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { st.srv = srv; process.env.RPE_AI_BASE = `http://127.0.0.1:${srv.address().port}`; r(st); }));
}

(async () => {
  const api = await fakeApi();
  const H = require('../lib/hange');
  const { hangeExcel, years } = require('../lib/hange-excel');
  const { aiOverview } = require('../lib/hange-ai');
  const { readXlsx } = require('../lib/office');
  const PRIV = path.join(__dirname, 'private', 'rapla');
  const hasPriv = fs.existsSync(path.join(PRIV, 'TEHNILINE KIRJELDUS_30112026.txt'));
  // sisend: päris Rapla tekstid, kui olemas; muidu lühike näide
  const files = hasPriv ? fs.readdirSync(PRIV).filter(f => f.endsWith('.txt')).map(f => ({ name: f, buf: fs.readFileSync(path.join(PRIV, f)) }))
    : [{ name: 'TEHNILINE KIRJELDUS.txt', buf: Buffer.from('Hooldusperiood kestab igal aastal 1. maist kuni 31. oktoobrini.\nII hooldusklassi alad\nmuru kõrgus on maksimaalset kuni 10 cm maapinnast. Nõude täitmiseks tuleb niitmist teostada eelduslikult iga 7-12 päeva tagant.\nKõnni- ja kergliiklusteedel on lubatud sõita maksimaalselt 3,5 tonnise masinaga.\n') },
      { name: 'lisa 1 - Osa 1_pakkumuse tabel.txt', buf: Buffer.from('Jrk nr | OSA | HOOLDUSKLASS | PINDALA M2\n1 | Osa 1 Rapla linna piirkond | Hoolusklass II | 168498\n2 | Hoolusklass III | 66186\n3 | Hoolusklass IV | 147797\n') }];
  const docs = H.readDocs(files);
  const info = { id: '11121684', nimi: 'Rapla valla haljasalade hooldus 2027-2029', hankija: 'Rapla Varahaldus', hankijaKood: '75032029', viitenumber: '318326', tahtaeg: '2027-01-13T10:00:00+02:00', maksumus: 500000 };
  const mk = () => { const S = H.summarize({ docs, info, paring: 'Palun too mulle kõik kohustused välja ja mis masinaid vaja.' }); S.teated = []; return S; };

  await t('kaks paralleelset kõnet: sunnitud tööriist, näide süsteemiviibas, faktid ja dokumendid sõnumis', async () => {
    const S = mk(); api.calls.length = 0;
    S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    assert.ok(S.ai.ok && !S.ai.osaline, JSON.stringify(S.ai).slice(0, 200));
    assert.deepStrictEqual(api.calls.map(c => c.tool_choice.name).sort(), ['hanke_kohustused', 'hanke_ylevaade']);
    const c = api.calls[0];
    assert.ok(/<naide>/.test(c.system[0].text) && c.system[0].cache_control, 'näide ja vahemälu');
    assert.ok(/<rakenduse_faktid>[\s\S]*"pindalad_m2"[\s\S]*<dokumendid>/.test(c.messages[0].content), 'faktid + dokumendid');
    assert.ok(/<kusimus>Palun too mulle/.test(c.messages[0].content));
    assert.strictEqual(S.ai.kohustused.length, NAIDE.kohustused.length);
  });

  await t('Excel kasutab tehisaru välju (pealkiri, osade nimed, eeldused, riskid, Kohustused 4 veergu)', async () => {
    const S = mk(); S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    const sh = readXlsx(hangeExcel(S));
    const flat = x => x.rows.map(r => Object.values(r.cells).join(' | ')).join('\n');
    assert.ok(/Rapla valla haljasalade hooldus 2027–2029 \(RHR 11121684, viitenr 318326\)/.test(flat(sh[1])));
    assert.ok(/⚠ Tellija võib lepingu pärast iga hooaega üles öelda/.test(flat(sh[1])));
    assert.ok(/II hooldusklass \| Muru max 10 cm; niitmine eeldatavalt iga 7–12 päeva järel/.test(flat(sh[2])));
    assert.ok(/II klassi niitmiskordi hooajas \(iga ~10 p\) \| 18/.test(flat(sh[3])), flat(sh[3]).slice(0, 400));
    assert.ok(/Osa 1 Rapla linn \| 168498/.test(flat(sh[3])));
  });

  await t('kontroll: vale tsitaat märgitakse, kordi väljaspool vahemikku → dokumendi väärtus, vale grupp parandatakse', async () => {
    api.plan.push({ mut: (i, nm) => { if (nm === 'hanke_ylevaade') { i.riskid[0].tsitaat = 'seda lauset dokumendis ei ole'; i.eeldused.kordi[0].n = 40; } else i.kohustused[0].grupp = 'Puud ja lehed'; } },
      { mut: (i, nm) => { if (nm === 'hanke_ylevaade') { i.riskid[0].tsitaat = 'seda lauset dokumendis ei ole'; i.eeldused.kordi[0].n = 40; } else i.kohustused[0].grupp = 'Puud ja lehed'; } });
    const S = mk(); S.paring = 'kontroll 1'; S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    assert.ok(S.ai.flags.some(f => /Risk 1: tsitaati ei leitud/.test(f)), S.ai.flags.join('\n'));
    assert.ok(S.ai.flags.some(f => /Kordi II 40 ei sobi \(lubatud 15–26\) – kasutatud 18/.test(f)));
    assert.strictEqual(S.ai.eeldused.kordi[0].n, 18);
    assert.strictEqual(S.ai.kohustused[0].grupp, 'Puud, põõsad, lehed');
    const flat = readXlsx(hangeExcel(S))[1].rows.map(r => Object.values(r.cells).join(' | ')).join('\n');
    assert.ok(/Märkused/.test(flat) && /kontrolli – tsitaati ei leitud/.test(flat), 'Märkused ja hoiatus Excelis');
  });

  await t('529 → kordus; max_tokens → kordus lühendamise palvega; üks kõne ebaõnnestub → osaline, reeglid asendavad', async () => {
    api.plan.push({ status: 529 }, {}, {});
    let S = mk(); S.paring = 'kordus'; S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    assert.ok(S.ai.ok && !S.ai.osaline);
    api.calls.length = 0; api.plan.push({ maxTokens: true }, {}, {});
    S = mk(); S.paring = 'lühenda'; S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    assert.ok(api.calls.some(c => /Lühenda:/.test(c.messages[0].content)), 'lühendamise palve');
    api.plan.push({ status: 400 }, {});
    S = mk(); S.paring = 'osaline'; S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    assert.ok(S.ai.ok && S.ai.osaline && S.ai.flags.some(f => /ebaõnnestus/.test(f)), JSON.stringify(S.ai.flags));
  });

  await t('aegumine ja vahemälu (sama sisend → sama vastus ilma uue kõneta)', async () => {
    api.plan.push({ delay: 400 }, { delay: 400 });
    let S = mk(); S.paring = 'aegumine'; S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S), timeoutMs: 100 });
    assert.ok(!S.ai.ok && /aegus/.test(S.ai.error), JSON.stringify(S.ai));
    await new Promise(r => setTimeout(r, 500)); api.plan.length = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hai-'));
    S = mk(); S.paring = 'vahemälu'; await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S), cacheDir: dir });
    const before = api.calls.length;
    S = mk(); S.paring = 'vahemälu'; const c2 = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S), cacheDir: dir });
    assert.strictEqual(api.calls.length, before); assert.ok(c2.vahemalust && c2.ok);
  });

  // Rapla: Excel peab olema väärtuste poolest identne käsitsi koostatud näidisega
  let soffice = false; try { execFileSync('soffice', ['--version'], { stdio: 'ignore', timeout: 30000 }); soffice = true; } catch (e) { /* pole */ }
  if (hasPriv && soffice) await t('Rapla: tehisaru näidisvastusega Excel = käsitsi koostatud näidis (kõik lahtrid pärast ümberarvutust)', async () => {
    const S = mk(); S.ai = await aiOverview({ key: 'k', model: 'm', S, docs, Y: years(S) });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hcmp-')); const out = path.join(dir, 'out'); fs.mkdirSync(out);
    fs.writeFileSync(path.join(dir, 'prog.xlsx'), hangeExcel(S));
    fs.copyFileSync(path.join(PRIV, 'NAIDIS_RHR_11121684_Rapla_haljasalad_ylevaade.xlsx'), path.join(dir, 'ref.xlsx'));
    for (const f of ['prog.xlsx', 'ref.xlsx']) execFileSync('soffice', ['--headless', '--calc', '--convert-to', 'xlsx', '--outdir', out, path.join(dir, f)], { stdio: 'ignore', timeout: 120000 });
    const val = f => { const o = {}; for (const sh of readXlsx(fs.readFileSync(path.join(out, f)))) for (const r of sh.rows) for (const [c, v] of Object.entries(r.cells)) { if (v === '' || v === null || v === undefined) continue; o[`${sh.name}!${c}${r.r}`] = typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : String(v).replace(/Loetud \d\d\.\d\d\.\d{4}/, 'Loetud X'); } return o; };
    const a = val('ref.xlsx'), b = val('prog.xlsx');
    const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => String(a[k]) !== String(b[k]));
    assert.deepStrictEqual(diff.slice(0, 10).map(k => `${k}: ${String(a[k]).slice(0, 60)} ≠ ${String(b[k]).slice(0, 60)}`), [], `${diff.length} erinevat lahtrit`);
    assert.ok(Object.keys(a).length > 400);
  });
  else results.push('-- Rapla võrdlus vahele jäetud (test/private/rapla või LibreOffice puudub)');

  api.srv.close();
  for (const r of results) console.log('  ✓', r);
  console.log(`hange-ai: ${n} kontrolli OK`);
})().catch(e => { console.error(e); process.exit(1); });
