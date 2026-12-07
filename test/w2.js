'use strict';
// Tagasiside (testjuhtumid), tehisaru + reeglid (vastuolud), õppimine parandustest, etapid, variandid.
// Käivita: node test/w2.js  (tehisaru vastus on võltsitud JSON – päris API-d ei kutsuta)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const RC = require('../public/calc.js');
const seed = require('../seed.js');
const parse = require('../lib/parse');
const { mergeAi, buildContent, hintsOf } = require('../lib/ai');
const feedback = require('../lib/feedback');
const { makeLearn } = require('../lib/learn');

let n = 0; const T = (name, fn) => { try { fn(); n++; } catch (e) { console.error('VIGA: ' + name); throw e; } };
const near = (a, b, msg, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const PR = { lkp: 300, koo: 100, info: 150, too: 40, km: 1, mark: 10, yms: 25, tok: 6, ptah: 4, vil: 5, foor: 900, aku: 150, reg: 35, tma: 450, maj: 70, ptp: 28 };
const prices = seed.prices.map(p => Object.assign({}, p, { p: PR[p.id] || 0 }));
const ctx = { prices, set: seed.settings, today: '2026-12-07' };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpew2-'));
const MAIL = fs.readFileSync(path.join(__dirname, 'naidis-kiri.txt'), 'utf8');
const NOW = { now: new Date(2026, 11, 7) };

// ---------- 6. tagasiside ----------
T('6a: anonüümseks – nimed, telefonid, e-postid asendatud; parser leiab samad (asendatud) väärtused', () => {
  const g0 = parse.analyse(MAIL, NOW);
  const A = feedback.makeAnonymizer([MAIL], g0.map(g => g.ki));
  const out = A.text(MAIL);
  assert.ok(!/Lodjak|Lauri|Hanschmidt|521 3806|3725213806/.test(out), 'isikuandmed jäid alles');
  const g1 = parse.analyse(out, NOW);
  assert.strictEqual(g1.length, g0.length);
  g0.forEach((g, i) => { for (const k of ['ki', 'email', 'tel', 'kl', 'nm', 'dl', 'ku', 'rh']) assert.strictEqual(String(g1[i][k]), String(A.value(k, g[k])), k); });
  assert.ok(/@inf\.ee$/.test(A.value('email', 'Lauri.Lodjak@inf.ee')), 'domeen jääb (kliendi tuvastus)');
});
T('6b: saveCase → case.txt + doc-N.txt + case.json (test/mails kuju), nimekiri ja zip', () => {
  const dir = tmp();
  const groups = parse.analyse(MAIL, NOW).map(g => Object.assign({}, g, g.rh === '318356' ? { la: 'Ajutised foorid', ku: 3 } : { la: 'Sulgemine ja ümbersõit', ku: 5, sulg: 4 }));
  const r = feedback.saveCase(dir, { text: MAIL, files: [{ name: 'eritingimused.docx', rh: '318466', text: 'Liiklus suletakse 4 kuuks. Kontakt: Lauri Lodjak, tel 521 3806' }], groups, anon: true, markus: 'sulgemine puudus', kus: 'import', now: '2026-12-07' }, { nimi: 'Testija' });
  const c = JSON.parse(fs.readFileSync(path.join(r.dir, 'case.json'), 'utf8'));
  assert.strictEqual(c.file, 'case.txt'); assert.deepStrictEqual(c.docs, ['doc-1.txt']); assert.strictEqual(c.merge_docs, true); assert.deepStrictEqual(c.doc_rh, ['318466']); assert.strictEqual(c.now, '2026-12-07');
  assert.strictEqual(c.groups.length, 2); assert.ok(!/Lodjak/.test(JSON.stringify(c.groups)) && !/Lodjak/.test(fs.readFileSync(path.join(r.dir, 'doc-1.txt'), 'utf8')));
  const kulli = c.groups.find(g => g.rh === '318466'); assert.strictEqual(kulli.sulg, 4); assert.strictEqual(kulli.la, 'Sulgemine ja ümbersõit');
  assert.strictEqual(c.tagasiside.markus, 'sulgemine puudus'); assert.strictEqual(c.tagasiside.koostaja, 'Testija');
  const L = feedback.listCases(dir); assert.strictEqual(L.length, 1); assert.strictEqual(L[0].rh, '318466, 318356');
  const z = feedback.zipEntries(dir); assert.ok(z.has(`tagasiside/${r.id}/case.json`) && z.has(`tagasiside/${r.id}/case.txt`) && z.has(`tagasiside/${r.id}/doc-1.txt`));
  // test/parse.js loeb juhtumid RPE_FEEDBACK_DIR-ist (eraldi „tagasiside.“ eesliitega, piiri ei mõjuta)
  const outp = execFileSync(process.execPath, [path.join(__dirname, 'parse.js')], { env: Object.assign({}, process.env, { RPE_FEEDBACK_DIR: path.join(dir, 'tagasiside') }), encoding: 'utf8' });
  assert.ok(/tagasiside\.grupid\s+2\s+0\s+0/.test(outp), 'kaks gruppi leitud');
  assert.ok(/tagasiside\.sulg\s+1\s+0\s+0/.test(outp), 'sulgemine 4 kuud manusest (merge_docs)');
  assert.ok(/OK – regressioone pole/.test(outp));
  assert.ok(feedback.removeCase(dir, r.id) && !feedback.listCases(dir).length);
});
T('6c: pakkumisest (combo, ainult üks hange) ja tühja sisendi viga', () => {
  const dir = tmp();
  const r = feedback.saveCase(dir, { text: MAIL, rh: '318356', groups: [{ rh: '318356', la: 'Ajutised foorid', ku: 3, sulg: 0, ymb: 0 }], kus: 'redaktor' }, null);
  assert.strictEqual(r.case.kind, 'combo'); assert.strictEqual(r.case.rh, '318356'); assert.strictEqual(r.case.groups[0].sulg, null, '0 → ei tohi olla');
  assert.throws(() => feedback.saveCase(dir, { text: '', groups: [{}] }), /tekst puudub/);
});

// ---------- 7. tehisaru + reeglid ----------
T('7a: buildContent annab reeglite tulemuse vihjeks (ilma vaikelahenduseta)', () => {
  const groups = parse.analyse(MAIL, NOW);
  const r = buildContent({ text: MAIL, files: [], prices, hints: groups });
  const h = r.content.find(c => c.type === 'text' && /^REEGLITE TULEMUS/.test(c.text));
  assert.ok(h, 'vihjed puuduvad'); const j = JSON.parse(h.text.split('\n').slice(1).join('\n'));
  assert.strictEqual(j.length, 2); assert.strictEqual(j.find(x => x.rh === '318466').ku, 5);
  assert.ok(!('la' in j.find(x => x.rh === '318466')), 'Kulli lahendus ei ole kindel → ei saadeta');
  assert.strictEqual(hintsOf([{ la: 'Töömaa tähistus', la_kindel: false }]).length, 0);
});
T('7b: mergeAi – erinevus jääb mõlemaga alles (vastuolud), sama väärtus ei ole vastuolu, kontroll ok=false ilma põhiväljata', () => {
  const groups = [{ rh: '318356', ku: 5, sulg: 2, la: 'Ajutised foorid', la_kindel: true, nm: 'Uru silla remont', dl: '2026-12-14', kl: 'INF Infra OÜ', found: [], sentences: [], links: [] },
    { rh: '318466', ku: 5, la: 'Töömaa tähistus', la_kindel: false, found: [], sentences: [], links: [] }];
  const ai = { paringud: [
    { rh: '318356', ku: 4, la: 'Ajutised foorid', nm: 'Riigitee nr 19270 Uru silla remont', dl: '14.12.2026', kl: 'INF Infra OÜ', sulg: null,
      kontroll: { ku: { ok: false, vaartus: 4, pohjus: 'uuem kiri: 4 kuud' }, sulg: { ok: false, pohjus: 'sulgemist pole, ainult foorid' }, la: { ok: true }, dl: { ok: true } } },
    { rh: '318466', la: 'Sulgemine ja ümbersõit', ku: 5, kontroll: { ku: { ok: true } } }] };
  mergeAi(groups, ai, prices);
  const [u, k] = groups;
  assert.deepStrictEqual(u.vastuolud.ku, { reeglid: 5, tehisaru: 4, pohjus: 'uuem kiri: 4 kuud' }); assert.strictEqual(u.ku, 4, 'vaikimisi tehisaru väärtus');
  assert.deepStrictEqual(u.vastuolud.sulg, { reeglid: 2, tehisaru: null, pohjus: 'sulgemist pole, ainult foorid' }); assert.strictEqual(u.sulg, 2, 'reeglite väärtus jääb');
  assert.ok(!u.vastuolud.la && !u.vastuolud.dl && !u.vastuolud.kl, 'samad väärtused');
  assert.ok(!u.vastuolud.nm, 'sama nimi pikemalt ei ole vastuolu');
  assert.strictEqual(u.ai.kontroll.ku.pohjus, 'uuem kiri: 4 kuud');
  assert.ok(!k.vastuolud, 'reeglite lahendus polnud kindel → tehisaru lahendus ilma vastuoluta'); assert.strictEqual(k.la, 'Sulgemine ja ümbersõit');
});
T('7c: kontroll ok=false koos väärtusega, kui põhiväli on tühi → parandatud väärtus ja vastuolu', () => {
  const g = [{ rh: '1', ku: 6, la: 'Eesõigusmärgid', la_kindel: true, found: [], sentences: [], links: [] }];
  mergeAi(g, { paringud: [{ rh: '1', kontroll: { ku: { ok: false, vaartus: '3,5', pohjus: 'p' }, la: { ok: false, vaartus: 'Ajutised foorid', pohjus: 'foorid nõutud' } } }] }, prices);
  assert.strictEqual(g[0].ku, 3.5); assert.strictEqual(g[0].la, 'Ajutised foorid');
  assert.deepStrictEqual([g[0].vastuolud.ku.reeglid, g[0].vastuolud.ku.tehisaru, g[0].vastuolud.la.reeglid], [6, 3.5, 'Eesõigusmärgid']);
});

// ---------- 8. õppimine ----------
const G1 = { rh: '', nm: 'Test', kl: 'Nordecon AS', la: 'Ajutised foorid', ku: 3, kaugus: 40, found: [], sentences: [], links: [] };
T('8a: soovitus salvestatakse; diff näitab muudetud ja muutmata välju', () => {
  const o = RC.buildOffer(G1, [], '', ctx);
  assert.ok(o.soovitus && o.soovitus.la === 'Ajutised foorid' && o.soovitus.hk === 4 && o.soovitus.rent.foor === 1);
  o.hk = 2; o.rent = o.rent.filter(r => r.pid !== 'vil');
  const d = RC.diffSuggestion(o.soovitus, o);
  assert.deepStrictEqual(d.find(x => x.f === 'hk'), { f: 'hk', from: 4, to: 2 }); assert.deepStrictEqual(d.find(x => x.f === 'rent' && x.pid === 'vil'), { f: 'rent', pid: 'vil', from: 6, to: 0 });
  assert.deepStrictEqual(d.find(x => x.f === 'la'), { f: 'la', from: 'Ajutised foorid', to: 'Ajutised foorid' });
});
T('8b: sama parandus ≥ 2 korda → reegel; buildOffer kohandab, tagasivõtmine taastab; 1 kord → ei kohanda', () => {
  const dir = tmp(); const L = makeLearn(dir);
  const mk = (id, kl, f) => { const o = RC.buildOffer(Object.assign({}, G1, { kl }), [], '', ctx); o.id = id; f(o); return o; };
  const fix = o => { o.hk = 2; o.rent = o.rent.filter(r => r.pid !== 'vil'); o.rent.find(r => r.pid === 'mark').q = 14; };
  assert.strictEqual(L.record(mk('a1', 'Nordecon AS', fix)), 3);
  assert.strictEqual(L.rules().length, 0, 'üks kord ei ole reegel');
  L.record(mk('a1', 'Nordecon AS', fix)); assert.strictEqual(L.rules().length, 0, 'sama pakkumine uuesti ei loe');
  L.record(mk('a2', 'Nordecon AS', fix));
  const R = L.rules();
  assert.ok(R.some(r => r.kl === 'nordecon' && r.f === 'hk' && r.from === 4 && r.to === 2 && r.n === 2));
  assert.ok(R.some(r => r.kl === '' && r.f === 'rent' && r.pid === 'vil' && r.to === 0));
  const o = RC.buildOffer(Object.assign({}, G1, { kl: 'Nordecon AS' }), [], '', Object.assign({ learned: { reeglid: R } }, ctx));
  assert.strictEqual(o.hk, 2); assert.ok(!o.rent.some(r => r.pid === 'vil')); assert.strictEqual(o.rent.filter(r => r.pid === 'mark').reduce((s, r) => s + r.q, 0), 14);
  assert.strictEqual(o.kohandused.length, 3); assert.ok(/Kohandatud varasemate pakkumiste põhjal/.test(o.markus));
  assert.strictEqual(o.soovitus.hk, 4, 'soovitus = enne kohandust');
  const sum0 = RC.calc(RC.buildOffer(G1, [], '', ctx), prices).lk;
  RC.undoLearned(o, o.kohandused.findIndex(k => k.f === 'hk')); assert.strictEqual(o.hk, 4); assert.strictEqual(o.kohandused.length, 2);
  RC.undoLearned(o); assert.ok(o.rent.some(r => r.pid === 'vil')); near(RC.calc(o, prices).lk, sum0, 'kõik tagasi = algne soovitus');
  // teine klient: ainult üldised reeglid (rent), mitte Nordeconi hk
  const o2 = RC.buildOffer(Object.assign({}, G1, { kl: 'Merko Ehitus Eesti AS' }), [], '', Object.assign({ learned: { reeglid: R } }, ctx));
  assert.strictEqual(o2.hk, 2, 'hk muutus ka üldiselt 2/2 korda'); assert.ok(!o2.rent.some(r => r.pid === 'vil'));
  // enamus: kolmas pakkumine ilma paranduseta → 2 / 3 on endiselt enamus; neljas ja viies → mitte
  L.record(mk('a3', 'Merko', () => {})); assert.ok(L.rules().some(r => r.kl === '' && r.f === 'hk'));
  L.record(mk('a4', 'Merko', () => {})); assert.ok(!L.rules().some(r => r.kl === '' && r.f === 'hk'), '2/4 ei ole enamus');
  assert.ok(L.rules().some(r => r.kl === 'nordecon' && r.f === 'hk'), 'kliendi reegel jääb');
});
T('8c: lahenduse vahetus (foorid → eesõigusmärgid) ja kululoendi rida „ei paku“', () => {
  const R = [{ la: 'Ajutised foorid', kl: 'nordecon', f: 'la', from: 'Ajutised foorid', to: 'Eesõigusmärgid', n: 2, kokku: 2 }];
  const g = Object.assign({}, G1, { found: ['Klient pakub välja nii foorid kui ka eesõigusmärgid – kaalu kahte varianti.'] });
  const o = RC.buildOffer(g, [], '', Object.assign({ learned: { reeglid: R } }, ctx));
  assert.strictEqual(o.la, 'Eesõigusmärgid'); assert.ok(!o.rent.some(r => r.pid === 'foor')); assert.strictEqual(o.variandid[0].la, 'Ajutised foorid', 'variant vahetati');
  RC.undoLearned(o, 0); assert.strictEqual(o.la, 'Ajutised foorid'); assert.ok(o.rent.some(r => r.pid === 'foor')); assert.strictEqual(o.variandid[0].la, 'Eesõigusmärgid');
  const files = [{ name: 'kl.xlsx', kind: 'kululoend', kl: { rows: [{ art: '70901', nm: 'Ajutine liikluskorraldus', u: 'kogusumma', q: 1, xr: 5 }, { art: '70500', nm: 'Tähispost', u: 'tk', q: 10, xr: 6 }] } }];
  const R2 = [{ la: 'Ajutised foorid', kl: '', f: 'kl', key: 'tähispost', from: true, to: false, n: 3, kokku: 3 }];
  const o2 = RC.buildOffer(G1, files, '', Object.assign({ learned: { reeglid: R2 } }, ctx));
  assert.strictEqual(o2.kl_rows.find(r => r.art === '70500').on, false);
});
T('8d: võidetud/kaotatud mediaan lahenduse kaupa (praegune välja)', () => {
  const L = makeLearn(tmp());
  const off = (id, st, la, v) => ({ id, staatus: st, la, kl_rows: [{ auto: true, on: true, q: 1, pp: v }] });
  const r = L.outcomes([off('a', 'voidetud', 'Ajutised foorid', 5000), off('b', 'voidetud', 'Ajutised foorid', 7000), off('c', 'voidetud', 'Ajutised foorid', 6000), off('d', 'kaotatud', 'Ajutised foorid', 9000), off('e', 'mustand', 'Ajutised foorid', 1), off('f', 'kaotatud', 'Ajutised foorid', 8000)], prices, 'f');
  assert.deepStrictEqual(r['Ajutised foorid'], { voidetud: { n: 3, mediaan: 6000 }, kaotatud: { n: 1, mediaan: 9000 } });
});

// ---------- 10. etapid ----------
T('10a: etapid → sulgemise vahendid kogu suletud aja, iga etapivahetus = ümberseadistus, kiri loetleb etapid', () => {
  const t = fs.readFileSync(path.join(__dirname, 'mails', 'syn-17-etapid-loetelu.txt'), 'utf8');
  const g = parse.analyse(t, NOW)[0];
  assert.deepStrictEqual(g.etapid.map(e => [e.nimi, e.kestus_kuud, e.sulgemine]), [['I etapp', 0.69, true], ['II etapp', 1.38, false], ['III etapp', 0.46, true]]);
  const o = RC.buildOffer(Object.assign({}, g, { la: 'Sulgemine ja ümbersõit', kaugus: 30 }), [], t, ctx);
  assert.strictEqual(o.sulg, 1.2); assert.strictEqual(o.et, 2); assert.ok(o.rent.filter(r => r.pid === 'tok').every(r => r.m === 1.2));
  const L = RC.letterText(RC.letterHTML(o, RC.calc(o, prices), ctx)).replace(/ /g, ' ');
  assert.ok(L.includes('Tööd toimuvad 3 etapis: I etapp – 3 nädalat, liiklus suletud ja ümbersõidul; II etapp – 6 nädalat, liiklus avatud; III etapp – 2 nädalat, liiklus suletud ja ümbersõidul.'), L);
  assert.ok(L.includes('ümberseadistus (arvestatud 2 korda)') || L.includes('(arvestatud 2 korda)'));
  // ilma etappideta pakkumine: kirjas pole etappe
  const o0 = RC.buildOffer(Object.assign({}, G1), [], '', ctx); assert.ok(!o0.etapid && !/etapis/.test(RC.letterText(RC.letterHTML(o0, RC.calc(o0, prices), ctx))));
});
T('10b: „kolmes etapis“ (kestus teadmata) ja „4 etappi × 2 nädalat“', () => {
  assert.deepStrictEqual(parse.etapidOf('Sild remonditakse kolmes etapis, liiklus jääb avatuks fooridega.').map(e => [e.kestus_kuud, e.sulgemine]), [[null, false], [null, false], [null, false]]);
  const e = parse.etapidOf('Tänav suletakse lõikude kaupa, 4 etappi × 2 nädalat.'); assert.strictEqual(e.length, 4); assert.ok(e.every(x => x.sulgemine && x.kestus_kuud === 0.46 && x.kestus === '2 nädalat'));
  assert.deepStrictEqual(parse.etapidOf('Ehitus kestab 4 kuud. Liiklus suletakse 2 kuuks.'), []);
  const o = RC.buildOffer({ la: 'Sulgemine ja ümbersõit', etapid: e, found: [], sentences: [], links: [] }, [], '', ctx);
  assert.strictEqual(o.ku, 2, 'kestus etappidest (1,84 → 2)'); assert.strictEqual(o.sulg, 1.8); assert.strictEqual(o.et, 3);
});

// ---------- 11. variandid ----------
T('11a: vana pakkumine (alt) → variandid; summa sama, kaaskirjas võrdlustabel', () => {
  const old = { la: 'Ajutised foorid', ku: 3, km: 50, ph: 6, dh: 4, hk: 4, hh: 1, br: 2, kk: 50, it: 2, mk: 10, lkp: true, koo: true, rent: [{ pid: 'foor', q: 1, m: 3 }, { pid: 'mark', q: 10, m: 3 }], kl_rows: [RC.row70901()],
    alt: { on: true, la: 'Eesõigusmärgid', rent: [{ pid: 'mark', q: 12, m: 3 }], hk: 2 } };
  const before = RC.calc(old, prices), altBefore = RC.calcAlt(old, prices);
  const c = RC.migrate(JSON.parse(JSON.stringify(old)));
  assert.strictEqual(c.alt, null); assert.strictEqual(c.variandid.length, 1);
  assert.deepStrictEqual([c.variandid[0].la, c.variandid[0].on, c.variandid[0].hk], ['Eesõigusmärgid', true, 2]);
  assert.strictEqual(RC.calc(c, prices).tot, before.tot, 'põhisumma sama');
  near(RC.calcVariant(c, c.variandid[0], prices).lk, altBefore.lk, 'variant = vana alternatiiv');
  const L1 = RC.letterText(RC.letterHTML(old, before, ctx)), L2 = RC.letterText(RC.letterHTML(c, before, ctx));
  assert.strictEqual(L1, L2, 'kaaskiri sama enne ja pärast migreerimist');
  assert.ok(L2.includes('Variandid (hinnad km-ta)') && L2.includes('Põhilahendus: Ajutised foorid') && L2.includes('Variant 1: Eesõigusmärgid') && L2.includes('KT 025 J30, tabel 5'));
  assert.strictEqual(RC.migrate(c).variandid.length, 1, 'kordne migreerimine ei muuda');
  const off = Object.assign({}, c, { variandid: [Object.assign({}, c.variandid[0], { on: false })] });
  assert.ok(!/Variandid/.test(RC.letterText(RC.letterHTML(off, before, ctx))), 'välja lülitatud variant ei lähe kirja');
});
T('11b: soovitused – foorid ↔ eesõigusmärgid ↔ reguleerijad, öine töö (öölisa ainult tööle)', () => {
  const g = { la: 'Ajutised foorid', ku: 1, kaugus: 40, reguleerijad: true, oo: true, found: ['Klient pakub välja nii foorid kui ka eesõigusmärgid – kaalu kahte varianti.'], sentences: ['Vajadusel liiklusreguleerijad tööde ajal.'], links: [] };
  const o = RC.buildOffer(g, [], '', ctx);
  assert.deepStrictEqual(o.variandid.map(v => [v.la, v.on, !!v.oolisa]), [['Eesõigusmärgid', true, false], ['Liiklusreguleerijad', false, false], ['Ajutised foorid', false, true]]);
  const reg = o.variandid[1]; assert.strictEqual(reg.lisa.find(l => l.pid === 'reg').q, 2 * 8 * 21);
  const night = o.variandid[2], r = RC.calc(o, prices), rn = RC.calcVariant(o, night, prices);
  near(rn.labour, r.labour * 1.5, 'öölisa 50%'); near(rn.rent, r.rent, 'rent sama'); near(rn.ext, r.ext, 'pikendus sama');
  const o2 = RC.buildOffer(Object.assign({}, g, { la: 'Liiklusreguleerijad', reguleerijad: false, oo: false, found: [] }), [], '', ctx);
  assert.deepStrictEqual(o2.variandid.map(v => v.la), ['Ajutised foorid']);
  const o3 = RC.buildOffer(Object.assign({}, g, { reguleerijad: false, oo: false, found: [], sentences: [] }), [], '', ctx);
  assert.strictEqual(o3.variandid.length, 0);
});

// ---------- serveri teed (/api/tagasiside, /api/opitud) ----------
(async () => {
  const dir = tmp();
  const port = 19000 + Math.floor(Math.random() * 900);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: port, DATA_DIR: dir }), stdio: 'ignore' });
  try {
    await new Promise(r => setTimeout(r, 900));
    const B = `http://127.0.0.1:${port}/api/`; let cookie = '';
    const call = async (p, method = 'GET', body) => {
      const r = await fetch(B + p, { method, headers: Object.assign({ cookie }, method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      const buf = Buffer.from(await r.arrayBuffer());
      let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch (e) { /* zip */ }
      return { s: r.status, j, buf, type: r.headers.get('content-type') };
    };
    assert.strictEqual((await call('seadistus', 'POST', { nimi: 'Admin', email: 'a@b.ee', password: 'Parool123!' })).s, 200);
    const fb = await call('tagasiside', 'POST', { text: MAIL, groups: parse.analyse(MAIL, NOW), anon: true, kus: 'import', now: '2026-12-07' });
    assert.strictEqual(fb.s, 201, JSON.stringify(fb.j)); assert.ok(fb.j.id);
    const list = await call('tagasiside'); assert.strictEqual(list.j.length, 1);
    const z = await call('tagasiside/zip'); assert.ok(/zip/.test(z.type) && z.buf.slice(0, 2).toString() === 'PK');
    // õppimine: pakkumine soovitusega → muuda → POST opitud/<id>
    const o = RC.buildOffer(G1, [], '', ctx);
    const cr = await call('pakkumised', 'POST', o); assert.strictEqual(cr.s, 201);
    const ed = Object.assign({}, cr.j, { hk: 2, staatus: 'voidetud' }); ed.kl_rows[0].pp = 4321;
    assert.strictEqual((await call('pakkumised/' + cr.j.id, 'PUT', ed)).s, 200);
    const rec = await call('opitud/' + cr.j.id, 'POST', {}); assert.deepStrictEqual(rec.j, { ok: true, salvestatud: true, muudatusi: 1 });
    const op = await call('opitud'); assert.ok(Array.isArray(op.j.reeglid)); assert.deepStrictEqual(op.j.tulemused['Ajutised foorid'].voidetud, { n: 1, mediaan: 4321 });
    assert.ok(fs.existsSync(path.join(dir, 'opitud.json')));
    const ed2 = await call('opitud?id=' + cr.j.id); assert.ok(!ed2.j.tulemused['Ajutised foorid'], 'praegune pakkumine välja');
    assert.strictEqual((await call('tagasiside/' + fb.j.id, 'DELETE', {})).s, 200);
    n++;
  } finally { srv.kill(); }
  console.log(`w2 testid OK (${n})`);
})().catch(e => { console.error(e); process.exit(1); });
