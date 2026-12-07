'use strict';
// Valikuline tehisaru analüüs Anthropic Claude API kaudu.
// Võti hoitakse ainult NAS-is (seaded.json) ja seda ei saadeta kunagi brauserisse.
// Tehisaru saab KÕIK manused: PDF dokumendiplokina (ka joonised ja skaneeritud lehed), pildid pildiplokina,
// Word/Excel/tekst loetud tekstina. Mis jäi saatmata (suurus, vorming), see tagastatakse failide nimekirjas.
const { LA } = require('../public/calc.js');
let readXlsx = null; try { ({ readXlsx } = require('./office')); } catch (e) { /* Exceli tekst puudub – kollased read jäävad */ }

const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const MAX_AI_IMAGE = 3.75e6;   // API piir 5 MB pildi kohta (base64) → toorbaite kuni 3,75 MB; vähendamiseks pole sõltuvusteta võimalust
const MAX_AI_BINARY = 22e6;    // PDF-id + pildid kokku base64-na (API päringu piir 32 MB)
const MAX_PDF_PAGES = 100;     // API piir PDF-i lehekülgedele
const MAX_IMAGES = 20;

const SYSTEM = `Sa oled RPE Liikluskorraldus OÜ (Tabasalu) kogenud eelarvestaja abiline. RPE teeb ajutist liikluskorraldust: liikluskorraldusprojekt ja kooskõlastus, liiklusmärkide, tõkete, püsttähiste, vilkurite, ajutiste valgusfooride rent, paigaldus, hooldus ja demontaaž, liiklusreguleerijad, hoiatustõkked haagisel (TMA), vajadusel püsivad märgid ja tähispostid. Põrkepiirdeid (EN 1317), sillatöid ega ajutisi möödasõiduteid/sildu RPE ei ehita.
Sulle antakse peatöövõtja hinnapäringu e-kiri (võib olla terve kirjavahetus, UUSIM kiri eespool) ja KÕIK manused: kululoend, eritingimused, seletuskiri, joonised ja skeemid (PDF või pilt), fotod. Loe kõik läbi, ka joonised.
Ülesanne: koosta iga eraldi hanke (riigihanke nr) kohta pakkumise lähteandmed.

Reeglid:
- Kasuta ainult dokumentides olevat infot. Kui midagi ei leia, pane null – ära oleta. Uuem kiri täpsustab vanemat (nt ehitusaeg).
- "ku" = ehituse / rendi kestus kuudes; "sulg" = kui kaua tee või sild on liikluseks suletud (kuud), muidu null.
- "la" (põhilahendus) üks järgmistest: ${LA.join(' | ')}. Kui klient pakub kahte lahendust (nt foorid VÕI eesõigusmärgid), vali põhilahenduseks turvalisem/sobivam ja pane teine "alternatiiv" alla.
- "vahendid" = rendivahendid (kuurent). "pid" peab olema üks RENDIVAHENDITE id-dest (allpool). "q" = tükkide arv kokku (täisarv), "m" = kuud, mille jooksul vahend on vajalik (sulgemise vahendid sulgemise ajaks, töömaa märgid kogu ehituse ajaks; m ei tohi ületada "ku"). "nm" = lühike põhjendus koos märgi numbritega (nt "Ümbersõidu suunamärgid 682/683, 6 ristmikku × 2 suunda").
  Loe ajutiste märkide kogused ainult konkreetselt ehitusaegse liikluskorralduse skeemilt. Püsivaid märke asendiplaanilt, legendi tähiseid ja marsruudikaardi numbreid ei arvestata rendivahenditeks. Kui ajutist skeemi ei ole, märgi hoiatuses, et kogused on tüüpskeemi hinnangud, ning küsi skeemi või kinnitatud loendit. Tüüpskeemi lähtekohad (kahesuunaline maantee, mõlemad suunad):
  • Töömaa: 158 Teetööd + kiiruspiirang + lõpp mõlemas suunas (~6 märki), 684 tõkestustahvlid/tõkked 4, vilkurid 4, püsttähised 686 töökoha ääres.
  • Sulgemine ja ümbersõit: igas sulgemiskohas tõkked/684 (~4) + vilkurid + sissesõidukeeld ja ümbersõidu märk; ümbersõidu alguses eelinfo-/skeemitahvlid; ümbersõidu marsruudil kollased suunamärgid igal ristmikul mõlemas suunas (ristmike arv marsruudi kirjeldusest/joonisest).
  • Ajutised foorid / eesõigusmärgid (üks sõidurada, vahelduv liiklus): foorikomplekt (2 foori) + toide, 591 stoppjoon, hoiatusmärgid 158, kitsendus, kiirus mõlemas suunas, 684 tõkked kitsenduse otstes, püsttähised 686 kitsenduse servas. Eesõigusmärgid on lubatud lühikesel lõigul väikese liiklussageduse korral (Transpordiameti juhend KT 025 J30 tabel 5).
  • Jalakäijate ülepääs: jalakäijate suunamärgid.
  • 595a infotahvleid ("infotahvlid") vähemalt 2 (mõlemast suunast), kui piirang kestab üle 3 päeva.
- SULGEMINE JA ÜMBERSÕIT (nt sild lammutatakse ja ehitatakse uus, projekt näeb ette liikluse sulgemise): foore, akusid, eesõigusmärke, reguleerijaid ega püsttähiseid 686 sulgemise ajaks ÄRA pane ning ära paku neid ka "alternatiiv" alla – liiklus ei läbi töömaad. Sulgemise vahendid (tõkked 684 mõlemas sulgemiskohas teelaiuse järgi, vilkur igal tõkkel, sulgemis- ja ümbersõidumärgid, ümbersõidu suunamärgid igal ristmikul mõlemas suunas, eelinfo-/skeemitahvlid ümbersõidu algustes) m = sulgemise kestus. Kui ehitus kestab kauem kui sulgemine, lisa töömaa hoiatusmärgid (158, kiirus) ülejäänud ajaks (m = ehituse kestus).
- KULULOENDI READ (nt püsiv tekstiline juhatusmärk 641, tähispostid, põrkepiirded) on kliendi kululoendis eraldi ridadena oma hinnaga – ÄRA pane neid "vahendid" ega "lisateenused" alla (muidu läheb hind topelt). "vahendid" on ainult ajutise liikluskorralduse renditavad vahendid.
- "lisateenused" = ühekordsed teenused LISATEENUSTE id-dest (nt reguleerija tunnid, TMA vahetused, majutus): ainult siis, kui dokumendid seda nõuavad; "q" kogus.
- "etapid" = mitu korda tuleb liikluskorraldust vahepeal ümber seadistada kogu brigaadiga (nt sulgemise lõpp → töömaa tähistus = 1). Paigaldust ja lõplikku demontaaži ära loe.
- "liiklussagedus" = AKÖL autot/ööp, kui dokumentides on.
- "jalakaijad" = true, kui tuleb tagada jalakäijate läbipääs; "ajutine_rajatis" = true, kui peatöövõtja ehitab ajutise möödasõidutee/silla.
- "kysimused": konkreetsed küsimused kliendile, mis on hinnastamiseks vajalikud (puuduv info, vastuolud kululoendi ja projekti vahel, kes teeb mida). Ära küsi asju, mis dokumentides juba on.
- "kokkuvote": 1–2 lühikest lauset, MIDA PÄRINGU SAATJA RPE-LT SOOVIB – ainult meie töö ulatus (nt "Hinnapakkumine LKV töödele kululoendi kollastel ridadel 70901 ja 70905, esitada kliendi kululoendi vormis; ehitus kuni 5 kuud, tähtaeg 14.12.2026"). Ära kirjelda kogu ehitusobjekti (silla remont vms) ega teiste alltöövõtjate töid.
- "olulised": kuni 10 lühikest punkti, mis mõjutavad liikluskorralduse hinda (kestus, ümbersõit ja selle pikkus, teede numbrid, jalakäijad, ühistransport, nõuded, kes kooskõlastab, liiklussagedus).
- "hoiatused": riskid ja vastuolud (nt kululoendis on 70901 kogusumma, aga nõutakse ka ajutise rajatise kulusid).
- "eeldused" ja "ei_sisalda": kuni 5 lühikest punkti kaaskirja jaoks, mis on selle hanke eripära (mitte üldised).
- "kululoend_read": iga kululoendi (kollase) rea kohta, kas see on RPE tegevusala (pakume=true: ajutine liikluskorraldus, liiklusmärgid, tähispostid) või mitte (pakume=false: põrkepiirded, mahaviigud, sillatööd), ja märkus vastuolu kohta.
- "REEGLITE TULEMUS" on programmi reeglipõhine lugemine (võib eksida). Kontrolli iga seal toodud välja ja pane "kontroll" objekti iga välja kohta {"ok": true}, kui see on õige, või {"ok": false, "vaartus": <õige väärtus või null>, "pohjus": "<lühike põhjus, nt uuem kiri täpsustab: 4 kuud>"}. Põhiväljad täida ikka oma parima teadmise järgi.
- Vasta AINULT ühe JSON-objektiga, ilma selgituse ja koodiplokita, kujul:
{"paringud":[{"rh":"","nm":"","kl":"","ki":"","email":"","tl":"","dl":"YYYY-MM-DD","ku":0,"sulg":null,"la":"","ymbersoit_km":null,"algus":"","liiklussagedus":null,"kokkuvote":"","olulised":[],"kysimused":[],"hoiatused":[],"etapid":0,"infotahvlid":2,"jalakaijad":false,"ajutine_rajatis":false,"vahendid":[{"pid":"","q":0,"m":0,"nm":""}],"lisateenused":[{"pid":"","q":0,"nm":""}],"alternatiiv":null,"eeldused":[],"ei_sisalda":[],"kululoend_read":[{"art":"","pakume":true,"markus":""}],"kontroll":{"ku":{"ok":true},"sulg":{"ok":false,"vaartus":null,"pohjus":""}}}]}
"alternatiiv" kuju, kui on: {"la":"","pohjendus":"","vahendid":[{"pid":"","q":0,"m":0,"nm":""}]}`;

// JSON vastusest: eemalda koodiplokid; leia tasakaalus sulgudega objektid (välimised), paranda lõpukomad.
// Eelistatakse objekti, kus on "paringud"; sisemisi alamobjekte eraldi ei proovita (need annaksid vale tulemuse).
function extractJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const tryParse = s => { try { return JSON.parse(s); } catch (e) { try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return undefined; } } };
  const found = [];
  let st = t.search(/[{[]/);
  while (st >= 0 && st < t.length) {
    let depth = 0, inStr = false, esc = false, end = -1;
    for (let i = st; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{' || c === '[') depth++; else if ((c === '}' || c === ']') && --depth === 0) { end = i; break; }
    }
    if (end < 0) break; // katkenud vastus
    const v = tryParse(t.slice(st, end + 1));
    if (v !== undefined) found.push(v);
    const nx = t.slice(end + 1).search(/[{[]/); st = nx < 0 ? -1 : end + 1 + nx;
  }
  const norm = v => Array.isArray(v) ? (v.length && v[0] && typeof v[0] === 'object' ? { paringud: v } : null) : v && typeof v === 'object' ? (Array.isArray(v.paringud) ? v : (v.rh || v.nm || v.vahendid) ? { paringud: [v] } : v.paringud && typeof v.paringud === 'object' ? { paringud: [v.paringud] } : null) : null;
  for (const v of found) { const n = norm(v); if (n && n.paringud) return n; }
  return null;
}

const mediaOf = (buf, ext) => {
  if (buf.length > 8 && buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG') return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  if (buf.length > 6 && /^GIF8/.test(buf.slice(0, 4).toString())) return 'image/gif';
  return '';
};
const pdfPages = buf => (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
const xlsxText = buf => {
  if (!readXlsx) return '';
  try {
    const x = readXlsx(buf); const sheets = Array.isArray(x) ? x : (x && x.sheets) || [];
    return sheets.map(sh => `[${sh.name || 'leht'}]\n` + (sh.rows || []).map(r => { const v = Object.values(r.cells || {}).filter(x => x !== '' && x !== null && x !== undefined && typeof x !== 'object').join(' | '); return v ? (r.yellow ? '[KOLLANE] ' : '') + v : ''; }).filter(Boolean).join('\n')).join('\n').slice(0, 30000);
  } catch (e) { return ''; }
};

// Failid → API sisuplokid. Tagastab { content, files: [{ nimi, kuidas, pohjus }] } (logi ja kasutaja jaoks)
// Reeglipõhise analüüsi väljad, mida tehisaru kontrollib (vihjed) ja mille erinevus märgitakse vastuoluks
const CHECK_KEYS = ['rh', 'nm', 'kl', 'ki', 'email', 'tl', 'dl', 'ku', 'sulg', 'la', 'ymbersoit_km', 'algus'];
const NUM_KEYS = ['ku', 'sulg', 'ymbersoit_km'];
const emptyV = v => v === undefined || v === null || v === '' || (typeof v === 'number' && !v);
// Reeglite tulemus vihjeteks: ainult leitud väärtused (vaikimisi lahendus „Töömaa tähistus“ ilma kindluseta jääb välja)
function hintsOf(groups) {
  return (groups || []).map(g => {
    const h = {};
    for (const k of CHECK_KEYS) { if (k === 'la' && g.la_kindel === false) continue; if (!emptyV(g[k])) h[k] = g[k]; }
    if (g.la_lisa) h.la_lisa = g.la_lisa;
    if (Array.isArray(g.etapid) && g.etapid.length) h.etapid = g.etapid.map(e => ({ nimi: e.nimi, kestus_kuud: e.kestus_kuud, sulgemine: e.sulgemine }));
    return h;
  }).filter(h => Object.keys(h).length);
}

function buildContent({ text, files, prices, hints }) {
  const content = [], log = [];
  const rent = (prices || []).filter(p => p.k === 'kuu').map(p => ({ id: p.id, nimetus: p.nm }));
  const lisa = (prices || []).filter(p => p.k !== 'kuu' && !p.fix).map(p => ({ id: p.id, nimetus: p.nm, uhik: p.k }));
  let bin = 0, imgs = 0, budget = 400000;
  const addText = (f, t, how) => { const s = String(t || '').slice(0, Math.min(80000, Math.max(0, budget))); budget -= s.length; if (!s) return false; content.push({ type: 'text', text: `MANUS (${how}): ${f.name}\n${s}` }); return true; };
  for (const f of files || []) {
    const buf = Buffer.isBuffer(f.aiBuf) ? f.aiBuf : f.pdfBase64 ? Buffer.from(f.pdfBase64, 'base64') : null;
    const ext = (/\.[^.]+$/.exec(String(f.name || '').toLowerCase()) || [''])[0];
    const L = (kuidas, pohjus) => log.push({ nimi: f.name, kuidas, pohjus: pohjus || '' });
    if (ext === '.pdf' && buf) {
      const b64 = Math.ceil(buf.length / 3) * 4, pages = pdfPages(buf);
      if (buf.slice(0, 5).toString() !== '%PDF-') { if (addText(f, f.doc && f.doc.text, 'tekst')) L('tekstina', 'ei ole korrektne PDF'); else L('ei saadetud', 'ei ole korrektne PDF'); continue; }
      if (pages > MAX_PDF_PAGES || bin + b64 > MAX_AI_BINARY) {
        const why = pages > MAX_PDF_PAGES ? `${pages} lehekülge (lubatud ${MAX_PDF_PAGES})` : `mahupiir täis (PDF-e ja pilte kokku kuni ~${Math.round(MAX_AI_BINARY / 1.34 / 1e6)} MB)`;
        if (addText(f, f.doc && f.doc.text, 'PDF-i tekst')) L('tekstina', why + ' – saadeti ainult tekst, joonised jäid välja'); else L('ei saadetud', why);
        continue;
      }
      bin += b64;
      content.push({ type: 'text', text: `MANUS (PDF${pages ? ', ' + pages + ' lk' : ''}): ${f.name}` });
      content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } });
      L('PDF dokumendina');
    } else if (IMAGE_EXT.includes(ext) && buf) {
      const mt = mediaOf(buf, ext), b64 = Math.ceil(buf.length / 3) * 4;
      if (!mt) L('ei saadetud', 'fail ei ole PNG, JPG ega WEBP pilt');
      else if (buf.length > MAX_AI_IMAGE) L('ei saadetud', `pilt ${(buf.length / 1e6).toFixed(1)} MB – lubatud kuni ${MAX_AI_IMAGE / 1e6} MB (vähenda pilti või salvesta PDF-ina)`);
      else if (imgs >= MAX_IMAGES) L('ei saadetud', `piltide arv üle ${MAX_IMAGES}`);
      else if (bin + b64 > MAX_AI_BINARY) L('ei saadetud', 'mahupiir täis');
      else { bin += b64; imgs++; content.push({ type: 'text', text: `MANUS (pilt): ${f.name}` }); content.push({ type: 'image', source: { type: 'base64', media_type: mt, data: buf.toString('base64') } }); L('pildina'); }
    } else if (f.kl) {
      content.push({ type: 'text', text: `MANUS (kululoend, kliendi tähistatud kollased read; kontrolli töö ulatust): ${f.name}\n` + JSON.stringify(f.kl.rows.map(r => ({ art: r.art, nimetus: r.nm, uhik: r.u, maht: r.q }))) });
      const all = buf ? xlsxText(buf) : ''; if (all) addText(f, all, 'kogu kululoendi tekst');
      L('kululoend (kollased read' + (all ? ' + kogu tekst' : '') + ')');
    } else if (f.doc && f.doc.text) {
      if (addText(f, f.doc.text, 'tekst')) L('tekstina'); else L('ei saadetud', 'tekstimaht täis');
    } else if ((ext === '.xlsx' || ext === '.xlsm') && buf) {
      const t = xlsxText(buf); if (t && addText(f, t, 'Exceli tekst')) L('tekstina'); else L('ei saadetud', 'Exceli sisu ei saanud lugeda');
    } else if (ext === '.dwg') {
      content.push({ type: 'text', text: `MANUS: ${f.name} – DWG-joonis, ${f.note || 'sisu ei õnnestunud lugeda'}` }); L('ei saadetud', f.note || 'Lisa DXF- või PDF-koopia.');
    } else {
      content.push({ type: 'text', text: `MANUS: ${f.name} – sisu ei loetud (${f.note || 'tundmatu vorming'})` }); L('ei saadetud', f.note || 'tundmatu vorming');
    }
  }
  content.push({ type: 'text', text: 'RENDIVAHENDITE ID-D (vahendid.pid): ' + JSON.stringify(rent) + '\nLISATEENUSTE ID-D (lisateenused.pid): ' + JSON.stringify(lisa) });
  const hs = hintsOf(hints);
  if (hs.length) content.push({ type: 'text', text: 'REEGLITE TULEMUS (kontrolli iga välja, vt "kontroll"):\n' + JSON.stringify(hs).slice(0, 20000) });
  content.push({ type: 'text', text: 'E-KIRI / KIRJAVAHETUS (uusim eespool):\n' + String(text || '(puudub)').slice(0, 60000) });
  return { content, files: log };
}

async function aiAnalyse({ key, model, text, files, prices, hints }) {
  const { content, files: sent } = buildContent({ text, files, prices, hints });
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 180000);
  const t0 = Date.now();
  try {
    const r = await fetch(String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    const out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    if (j.stop_reason === 'max_tokens') throw new Error('Tehisaru vastus katkes (liiga pikk) – proovi vähemate manustega');
    const data = extractJson(out);
    if (!data) throw new Error('Vastus ei sisaldanud loetavat JSON-it');
    return { ok: true, data, usage: j.usage, model: j.model, ms: Date.now() - t0, raw: out.slice(0, 20000), files: sent };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Aegus (3 min)' : e.message, ms: Date.now() - t0, files: sent };
  } finally { clearTimeout(tm); }
}

// Liida tehisaru tulemus reeglipõhisele (tehisaru väärtus võidab, kui see on olemas ja mõistlik)
function mergeAi(groups, ai, prices) {
  const rentIds = new Set((prices || []).filter(p => p.k === 'kuu').map(p => p.id));
  const lisaIds = new Set((prices || []).filter(p => p.k !== 'kuu' && !p.fix).map(p => p.id));
  const n = v => { const x = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(x) ? x : NaN; };
  const arr = v => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined) : (v && typeof v === 'object') ? [v] : (v ? [String(v)] : []);
  const strs = (v, max = 15) => arr(v).map(x => typeof x === 'string' ? x : JSON.stringify(x)).map(s => s.trim().slice(0, 400)).filter(Boolean).slice(0, max);
  const bool = v => v === true || v === 'true' || v === 1 || v === 'jah';
  const isoDate = v => { v = String(v || '').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v; const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
  const rentList = (v, ku) => {
    const out = [];
    for (const x of arr(v)) {
      if (!x || typeof x !== 'object' || !rentIds.has(x.pid)) continue;
      const q = Math.round(n(x.q)); if (!(q > 0)) continue;
      let m = n(x.m); if (!(m > 0)) m = ku || 1; if (ku > 0 && m > ku) m = ku; m = Math.min(60, Math.max(0.5, Math.round(m * 2) / 2));
      out.push({ pid: x.pid, q: Math.min(500, q), m, nm: String(x.nm || '').slice(0, 200) });
    }
    return out;
  };
  const int = (v, lo, hi) => { const x = Math.round(n(v)); return x >= lo && x <= hi ? x : null; };
  for (const a of arr(ai && ai.paringud)) {
    if (!a || typeof a !== 'object') continue;
    const rh = String(a.rh || '').replace(/\D/g, '').slice(0, 6);
    let g = groups.find(x => x.rh && rh && String(x.rh) === rh);
    if (!g && groups.length === 1 && (!groups[0].rh || !rh)) g = groups[0];
    if (!g) { g = { rh, found: [], sentences: [], links: [], la: 'Töömaa tähistus' }; groups.push(g); }
    // reeglite väärtused enne tehisaru (vastuolude jaoks); vaikimisi lahendus ilma kindluseta ei ole reeglite otsus
    const rule = {}; for (const k of CHECK_KEYS) rule[k] = k === 'la' && g.la_kindel === false ? undefined : g[k];
    if (rh) g.rh = rh;
    for (const k of ['nm', 'kl', 'ki', 'email', 'tl', 'algus']) if (a[k] && typeof a[k] !== 'object') g[k] = String(a[k]).slice(0, 300);
    const dl = isoDate(a.dl); if (dl) g.dl = dl;
    for (const k of ['ku', 'sulg', 'ymbersoit_km']) { const v = n(a[k]); if (v > 0 && v < 1000) g[k] = v; }
    if (LA.includes(a.la)) g.la = a.la; else if (!g.la) g.la = 'Töömaa tähistus';
    // Tehisaru kontroll (kinnitus/parandus põhjusega) ja vastuolud: mõlemad väärtused jäävad alles (g.vastuolud), valib kasutaja
    const kontroll = {};
    if (a.kontroll && typeof a.kontroll === 'object' && !Array.isArray(a.kontroll)) for (const k of CHECK_KEYS) {
      const c = a.kontroll[k]; if (!c || typeof c !== 'object') continue;
      kontroll[k] = { ok: c.ok === undefined ? undefined : bool(c.ok), pohjus: String(c.pohjus || '').slice(0, 300) };
      if (c.vaartus !== undefined && c.vaartus !== null && typeof c.vaartus !== 'object') kontroll[k].vaartus = c.vaartus;
    }
    const normV = (k, v) => emptyV(v) ? '' : NUM_KEYS.includes(k) ? String(Math.round(n(v) * 10) / 10) : k === 'dl' ? isoDate(v) || String(v) : String(v).toLowerCase().normalize('NFC').replace(/[„“"”'’‘«»]/g, '').replace(/\s*[–—-]\s*/g, '-').replace(/\s+/g, ' ').trim();
    const vast = {};
    for (const k of CHECK_KEYS) {
      const r = rule[k], c = kontroll[k];
      let v = g[k];
      // tehisaru ütles „vale“, andis õige väärtuse, aga põhiväljas seda polnud
      if (c && c.ok === false && c.vaartus !== undefined && normV(k, v) === normV(k, r)) {
        const cv = NUM_KEYS.includes(k) ? n(c.vaartus) : k === 'dl' ? isoDate(c.vaartus) : k === 'la' ? (LA.includes(c.vaartus) ? c.vaartus : '') : String(c.vaartus).slice(0, 300);
        if (!emptyV(cv) && !(NUM_KEYS.includes(k) && !(cv > 0 && cv < 1000))) { g[k] = cv; v = cv; }
      }
      if (emptyV(r)) continue;
      const aiEmpty = normV(k, v) === normV(k, r) && c && c.ok === false && c.vaartus === undefined; // „reeglite väärtus on vale“, õiget ei tea
      const nv = normV(k, v), nr = normV(k, r);
      if (['nm', 'kl', 'tl'].includes(k) && nv && nr && (nv.includes(nr) || nr.includes(nv)) && !aiEmpty) continue; // sama nimi lühemalt/pikemalt
      if (nv !== nr || aiEmpty) vast[k] = { reeglid: r, tehisaru: aiEmpty ? null : v, pohjus: c && c.pohjus || '' };
    }
    if (Object.keys(vast).length) g.vastuolud = vast; else delete g.vastuolud;
    const ku = n(g.ku) > 0 ? n(g.ku) : 0;
    const alt = a.alternatiiv && typeof a.alternatiiv === 'object' && LA.includes(a.alternatiiv.la) && a.alternatiiv.la !== g.la
      ? { la: a.alternatiiv.la, pohjendus: String(a.alternatiiv.pohjendus || '').slice(0, 300), vahendid: rentList(a.alternatiiv.vahendid, ku) } : null;
    g.ai = {
      kokkuvote: typeof a.kokkuvote === 'string' ? a.kokkuvote.slice(0, 1500) : '', olulised: strs(a.olulised, 12), kysimused: strs(a.kysimused, 15), hoiatused: strs(a.hoiatused, 10),
      vahendid: rentList(a.vahendid, ku),
      lisateenused: arr(a.lisateenused).filter(v => v && typeof v === 'object' && lisaIds.has(v.pid)).map(v => ({ pid: v.pid, q: Math.max(0, Math.min(10000, n(v.q) || 0)), nm: String(v.nm || '').slice(0, 200) })),
      alternatiiv: alt, etapid: int(a.etapid, 0, 10), infotahvlid: int(a.infotahvlid, 0, 10), liiklussagedus: int(a.liiklussagedus, 1, 200000),
      jalakaijad: bool(a.jalakaijad), ajutine_rajatis: bool(a.ajutine_rajatis), eeldused: strs(a.eeldused, 6), ei_sisalda: strs(a.ei_sisalda, 6),
      kululoend_read: arr(a.kululoend_read).filter(v => v && typeof v === 'object' && v.art !== undefined).map(v => ({ art: String(v.art), pakume: v.pakume === undefined || v.pakume === null ? undefined : bool(v.pakume), markus: String(v.markus || '').slice(0, 300) })),
      kontroll
    };
    const has = { objekt: 'nm', klient: 'kl', kontaktisik: 'ki', 'e-post': 'email', tellija: 'tl', tähtaeg: 'dl', 'ehitusaeg (kuud)': 'ku', 'sulgemise kestus (kuud)': 'sulg' };
    g.found = (g.found || []).filter(f => { const k = has[(f.match(/^Ei leidnud: (.*)$/) || [])[1]]; return !k || !g[k]; });
  }
  return groups;
}

module.exports = { aiAnalyse, mergeAi, extractJson, buildContent, hintsOf, CHECK_KEYS, IMAGE_EXT, MAX_AI_IMAGE, SYSTEM };
