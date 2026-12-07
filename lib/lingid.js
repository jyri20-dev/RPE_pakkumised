'use strict';
// E-kirja lingid → allalaaditud dokumendid analüüsi jaoks (taustatöö).
// POST /api/lingid { text } → töö (job) lingid; taustal: loetelu → asjakohased failid alla (piirid) → olek
// GET  /api/lingid/<job>                          → olek ja failide loetelu (brauser küsib iga ~1,5 s)
// POST /api/lingid/<job>/<i>/parool { kasutaja, parool }  → sama link uuesti kirjas puudunud parooliga
// POST /api/lingid/<job>/<i>/uuesti               → sama link uuesti
// POST /api/lingid/<job>/lae { failid:[id], eemalda:[id] } → kasutaja valib juurde / eemaldab analüüsist
// GET  /api/lingid/<job>/fail/<id>                → fail brauserisse
// DELETE /api/lingid/<job>                        → töö katki ja failid kustu
// /api/pakkumised/<id>/lingifailid/<fid>[/hoia]   → pakkumise juurde salvestatud lingifail; „Jäta alles“ → DATA_DIR/failid
// /api/pakkumised/<id>/lingid/uuesti, …/lingid/seo { job } → laadi pakkumise lingid uuesti (fail aegunud)
// /api/lingid-seaded (admin): kaust, säilitamise päevad, piirid; …/kustuta = kustuta kõik kohe
// POST /api/parsi { lingid: <job> | 'auto', lingidOota: ms } → forParse() + applyToGroups() (server.js)
//
// Allalaaditud failid on AJUTISED (vaikimisi DATA_DIR/allalaadimised, seadetes NAS-i kaust), igaüks oma töö kaustas
// <kaust>/<job>/ koos manifestiga _lingid.json. Vanemad kui N päeva kustutatakse (käivitusel ja igal ööl).
// Pakkumisega jäävad alles ainult kliendi kululoend (nagu manusena, DATA_DIR/failid) ja „Jäta alles“ failid.
// Paroole hoitakse ainult mälus selle töö ajal; logidesse, manifesti ega pakkumisse neid ei kirjutata.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const H = require('./fetchers/http');
const Z = require('./fetchers/zipfile');
const L = require('./links');
const gmaps = require('./fetchers/gmaps');
const nextcloud = require('./fetchers/nextcloud');
const rhr = require('./fetchers/rhr');
const pilved = require('./fetchers/pilved');
const veeb = require('./fetchers/veeb');

const DEF = { ll_kaust: '', ll_paevad: 7, ll_max_failid: 40, ll_max_mb: 150, ll_fail_mb: 40, ll_pakett_mb: 500, ll_oota_s: 60, ll_epost: true };
const LIM = { ll_paevad: [1, 30], ll_max_failid: [1, 200], ll_max_mb: [5, 2000], ll_fail_mb: [1, 500], ll_pakett_mb: [10, 4000], ll_oota_s: [0, 300] };
const READABLE = /\.(xlsx|xlsm|xls|docx|odt|ods|pdf|txt|md|csv|dxf|dwg|png|jpe?g|webp)$/i; // sama mis /api/parsi
const DSM = 'DSM-is: Juhtpaneel → Jagatud kaust → vali kaust → Muuda → Õigused → vali rippmenüüst „Süsteemi sisekasutaja“ → RPEPakkumised → Loe/Kirjuta.';
const MANIFEST = '_lingid.json';
const idOk = id => /^[a-f0-9]{16}$/.test(String(id || ''));
const fidOk = id => /^\d{1,2}-\d{1,5}$/.test(String(id || ''));
const ofidOk = id => /^[a-f0-9]{8}-\d{1,2}-\d{1,5}$/.test(String(id || ''));
const err = (msg, code) => Object.assign(new Error(msg), { code: code || 400 });
const mb = n => (n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace('.', ',') + ' MB';
const ROLE_ORDER = { kululoend: 0, projekt: 1, hange: 2, asukoht: 3, muu: 4 };

function rmrf(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* */ } }
function dirSize(p) {
  let n = 0, c = 0;
  const walk = d => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { try { n += fs.statSync(f).size; c++; } catch (x) { /* */ } } } };
  walk(p); return { baite: n, faile: c };
}

function makeLingid(ctx) {
  const { dataDir, filesDir, readJSON, writeJSON, settingsFile } = ctx;
  const now = ctx.now || (() => Date.now());
  const defaultDir = path.join(path.resolve(dataDir), 'allalaadimised');
  const jobs = new Map();

  // ---------- seaded ----------
  const cfg = () => { const s = readJSON(settingsFile, {}); const c = {}; for (const k of Object.keys(DEF)) c[k] = s[k] === undefined || s[k] === null || s[k] === '' ? DEF[k] : s[k]; return c; };
  const root = () => { const k = String(cfg().ll_kaust || '').trim(); return k ? path.resolve(k) : defaultDir; };
  const caps = () => { const c = cfg(); return { files: Math.max(1, c.ll_max_failid | 0), total: c.ll_max_mb * 1e6, file: c.ll_fail_mb * 1e6, pakett: c.ll_pakett_mb * 1e6 }; };

  // Kausta kontroll: täielik tee, kirjutatav, andmekausta sees ainult vaikimisi kaust
  function checkFolder(dir) {
    const d = String(dir || '').trim();
    if (!d) { fs.mkdirSync(defaultDir, { recursive: true }); return ''; }
    if (/\0/.test(d) || !path.isAbsolute(d)) throw err('Kausta tee peab olema täielik, nt /volume1/pakkumised/allalaadimised');
    const abs = path.resolve(d), dd = path.resolve(dataDir);
    if (abs === defaultDir) return '';
    if (abs === dd || abs.startsWith(dd + path.sep)) throw err('Andmekausta sees saab kasutada ainult vaikimisi kausta – vali NAS-i ühiskaust, nt /volume1/pakkumised/allalaadimised.');
    if (dd.startsWith(abs + path.sep)) throw err('See kaust sisaldab andmekausta – vali eraldi alamkaust, nt /volume1/pakkumised/allalaadimised.');
    if (abs.split(path.sep).filter(Boolean).length < 2) throw err('Vali eraldi alamkaust (nt /volume1/pakkumised/allalaadimised), mitte ketta juurkaust.');
    try { fs.mkdirSync(abs, { recursive: true }); } catch (e) { throw err(`Kausta ${abs} ei saa luua (${e.code || e.message}). ${DSM}`); }
    const probe = path.join(abs, '.rpe-kirjutustest-' + crypto.randomBytes(4).toString('hex'));
    try { fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); } catch (e) { throw err(`Kausta ${abs} ei saa kirjutada (${e.code || e.message}). ${DSM}`); }
    return abs;
  }
  function saveSettings(b) {
    const s = readJSON(settingsFile, {});
    for (const [k, [lo, hi]] of Object.entries(LIM)) if (k in b) {
      const v = Number(String(b[k]).replace(',', '.'));
      if (!isFinite(v) || v < lo || v > hi) throw err(`${({ ll_paevad: 'Säilitamise päevad', ll_max_failid: 'Failide arv', ll_max_mb: 'Maht kokku (MB)', ll_fail_mb: 'Ühe faili piir (MB)', ll_pakett_mb: 'Paketi piir (MB)', ll_oota_s: 'Ootamise aeg (s)' })[k]} peab olema ${lo}–${hi}`);
      s[k] = Math.round(v);
    }
    if ('ll_epost' in b) s.ll_epost = !!b.ll_epost;
    if ('ll_kaust' in b) s.ll_kaust = checkFolder(b.ll_kaust);
    writeJSON(settingsFile, s);
    return publicCfg();
  }
  function stats() {
    const r = root(); let tood = 0, vanim = null;
    try { for (const n of fs.readdirSync(r)) if (idOk(n)) { tood++; const st = fs.statSync(path.join(r, n)); if (!vanim || st.mtimeMs < vanim) vanim = st.mtimeMs; } } catch (e) { /* kausta pole veel */ }
    const s = dirSize(r);
    return { kaust: r, tood, faile: s.faile, baite: s.baite, vanim: vanim ? new Date(vanim).toISOString() : null };
  }
  const publicCfg = () => Object.assign(cfg(), { vaikimisi: defaultDir, kaust: root(), dsm: DSM, olek: stats() });

  // Koristus: töökaustad, mille viimane muudatus on vanem kui N päeva (kõik = kõik peale käimasolevate)
  function cleanup(o = {}) {
    const r = root(), days = Math.max(1, Math.min(30, cfg().ll_paevad | 0 || 7)), t = now();
    let kustutatud = 0, baite = 0;
    let names = []; try { names = fs.readdirSync(r); } catch (e) { return { kustutatud, baite, kaust: r }; }
    for (const n of names) {
      if (!idOk(n)) continue; // ainult rakenduse enda töökaustad – muud failid jäävad puutumata
      const p = path.join(r, n);
      const j = jobs.get(n); if (j && j.active > 0) continue;
      const m = readJSON(path.join(p, MANIFEST), null);
      let last = m && m.uuendatud ? Date.parse(m.uuendatud) : NaN;
      if (!isFinite(last)) { try { last = fs.statSync(p).mtimeMs; } catch (e) { continue; } }
      if (!o.koik && t - last < days * 864e5) continue;
      baite += dirSize(p).baite; rmrf(p); jobs.delete(n); kustutatud++;
    }
    return { kustutatud, baite, kaust: r, paevad: days };
  }

  // ---------- töö ----------
  const linkDir = (job, l) => path.join(job.dir, String(l.i));
  function summaryFile(f) { return { id: f.id, name: f.name, path: f.path || '', size: f.size, score: f.score, why: f.why, readable: f.readable, valitud: !!f.valitud, olek: f.olek, teade: f.teade || '', otse: !!f.otse, genereeritud: !!f.gen, pakitud: !!f.pakitud, konteiner: !!f.konteiner, fileId: f.fileId, failinimi: f.failinimi, kululoend: f.kululoend }; }
  function summary(job) {
    const ls = job.lingid.map(l => ({ i: l.i, url: l.url, label: l.label, role: l.role, type: l.type, tyyp: l.tyyp, olek: l.olek, teade: l.teade || '', parool: !!(l.creds && l.creds.pass), paroolOletus: !!(l.creds && l.creds.oletus), kasutaja: !!(l.creds && l.creds.user), asukoht: l.asukoht || null, info: l.info || null, baite: l.baite || 0, failid: l.failid.map(summaryFile) }));
    const all = ls.flatMap(l => l.failid);
    return { job: job.id, pooleli: job.active > 0, loodud: new Date(job.loodud).toISOString(), lingid: ls,
      asukoht: (ls.find(l => l.asukoht && l.asukoht.lat !== undefined) || {}).asukoht || null, rhr: (ls.find(l => l.info) || {}).info || null,
      allalaaditud: all.filter(f => f.olek === 'olemas' && f.valitud).length, baite: job.lingid.reduce((s, l) => s + l.failid.filter(f => f.olek === 'olemas').reduce((a, f) => a + (f.size || 0), 0), 0) };
  }
  let saveT = new Map();
  function saveManifest(job, immediate) {
    const w = () => {
      saveT.delete(job.id);
      if (!fs.existsSync(job.dir)) return;
      const m = summary(job); m.uuendatud = new Date(job.uuendatud).toISOString();
      // kettal ka failide suhteline tee (pärast taaskäivitust saab analüüs neid kasutada); paroole ega päiseid mitte
      m.lingid.forEach((l, k) => l.failid.forEach((f, q) => { const src = job.lingid[k].failid[q]; if (src.file) f.rel = path.relative(job.dir, src.file); }));
      try { const tmp = path.join(job.dir, MANIFEST + '.' + process.pid + '.tmp'); fs.writeFileSync(tmp, JSON.stringify(m)); fs.renameSync(tmp, path.join(job.dir, MANIFEST)); } catch (e) { /* kaust kustutati */ }
    };
    if (immediate) { clearTimeout(saveT.get(job.id)); return w(); }
    if (!saveT.has(job.id)) { const t = setTimeout(w, 400); if (t.unref) t.unref(); saveT.set(job.id, t); }
  }
  const touch = job => { job.uuendatud = now(); saveManifest(job); };

  function loadJob(id) {
    if (!idOk(id)) return null;
    if (jobs.has(id)) return jobs.get(id);
    const dir = path.join(root(), id);
    const m = readJSON(path.join(dir, MANIFEST), null);
    if (!m || !Array.isArray(m.lingid)) return null;
    const job = { id, dir, loodud: Date.parse(m.loodud) || now(), uuendatud: Date.parse(m.uuendatud) || now(), active: 0, waiters: [], ctl: new AbortController(), key: '',
      lingid: m.lingid.map(l => Object.assign({}, l, { creds: {}, params: {}, failid: (l.failid || []).map(f => Object.assign({}, f, { gen: f.genereeritud, file: f.rel ? path.join(dir, f.rel) : null, dl: null })) })) };
    for (const l of job.lingid) for (const f of l.failid) if (f.file && !path.resolve(f.file).startsWith(dir + path.sep)) f.file = null;
    jobs.set(id, job);
    return job;
  }
  const idle = job => job.active > 0 ? new Promise(r => job.waiters.push(r)) : Promise.resolve();
  function begin(job, fn) {
    job.active++;
    const p = (async () => { try { await fn(); } catch (e) { console.error(new Date().toISOString(), '[lingid]', H.netMsg(e)); } finally { job.active--; touch(job); if (job.active === 0) { saveManifest(job, true); const w = job.waiters.splice(0); w.forEach(r => r()); } } })();
    return p;
  }

  function create(text, opt = {}) {
    const list = L.extractLinks(text).slice(0, 15);
    if (!list.length) return null;
    // lõppenud tööd mälust välja (paroolid kaovad; failid ja manifest jäävad kettale kuni koristuseni)
    for (const [k, j] of jobs) if (j.active === 0 && now() - j.uuendatud > 6 * 3600e3) jobs.delete(k);
    const key = crypto.createHash('sha1').update(JSON.stringify(list.map(l => [l.url, l.creds]))).digest('hex');
    for (const j of jobs.values()) if (j.key === key && now() - j.loodud < 30 * 60000 && fs.existsSync(j.dir)) return j; // sama kiri uuesti → sama töö
    const id = crypto.randomBytes(8).toString('hex');
    const job = { id, key, dir: path.join(root(), id), loodud: now(), uuendatud: now(), active: 0, waiters: [], ctl: new AbortController(),
      lingid: list.map((l, i) => ({ i, url: l.url, label: l.label, role: l.role, type: l.type, tyyp: l.tyyp, params: { id: l.id, base: l.base, token: l.token, kind: l.kind, folder: l.folder }, creds: l.creds || {},
        olek: l.auto ? 'ootel' : 'vahele', teade: l.auto ? '' : 'Tavaline veebileht – ei laeta automaatselt.', failid: [] })) };
    fs.mkdirSync(job.dir, { recursive: true });
    jobs.set(id, job);
    saveManifest(job, true);
    const order = job.lingid.filter(l => l.olek === 'ootel').sort((a, b) => (ROLE_ORDER[a.role] ?? 5) - (ROLE_ORDER[b.role] ?? 5));
    begin(job, () => Promise.all(order.map(l => runLink(job, l))));
    if (opt.audit) opt.audit('Kirja lingid', `${job.lingid.length} linki (${[...new Set(job.lingid.map(l => l.tyyp))].join(', ')}) – töö ${id}`);
    return job;
  }

  function addFile(job, l, f, extra) {
    l.seq = (l.seq || 0) + 1;
    const full = (f.path ? f.path + '/' : '') + (f.name || '');
    const rel = f.name ? L.relevance(full) : { score: 60, why: 'otselink', readable: true };
    const F = Object.assign({ konteiner: /\.zip$/i.test(f.name || ''), id: `${l.i}-${l.seq}`, key: f.key, name: f.name || '', path: f.path || '', size: f.size === undefined ? null : f.size, score: rel.score, why: rel.why, readable: rel.readable, valitud: false, olek: f.file ? 'olemas' : 'loetelus', teade: '', dl: f.dl || null, zip: f.zip || null, file: f.file || null }, extra || {});
    l.failid.push(F);
    return F;
  }
  function writeText(job, l, t) {
    const dir = linkDir(job, l); fs.mkdirSync(dir, { recursive: true });
    const file = H.uniquePath(dir, H.safeName(t.name));
    fs.writeFileSync(file, t.text);
    return addFile(job, l, { key: 'txt:' + t.name, name: path.basename(file), size: Buffer.byteLength(t.text), file }, { valitud: true, gen: true, score: 100, why: 'hanke andmed', readable: true });
  }
  const isArchive = (name, file) => /\.zip$/i.test(name || '') || (!/\.(xlsx|xlsm|docx|docm|pptx|odt|ods|odp|jar)$/i.test(name || '') && isZipFile(file));
  const isZipFile = file => { try { const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.readUInt32LE(0) === 0x04034b50; } catch (e) { return false; } };
  function listZipInto(job, l, zipFile, prefix, depth) {
    let ents; try { ents = Z.listZip(zipFile); } catch (e) { return 'ZIP-i ei saanud avada: ' + e.message; }
    let n = 0;
    for (const e of ents) {
      if (e.dir || /(^|\/)__MACOSX\//.test(e.name) || /(^|\/)(\.[^/]*|Thumbs\.db|desktop\.ini)$/i.test(e.name)) continue;
      const parts = e.name.split('/'); const name = parts.pop();
      addFile(job, l, { key: 'zip:' + prefix + e.name, name, path: [prefix, ...parts].filter(Boolean).join('/'), size: e.usize, zip: { file: zipFile, entry: e, depth } });
      if (++n >= 5000) break;
    }
    return '';
  }

  // Asjakohased failid valituks (piirid: arv, maht kokku, ühe faili maht; duplikaadid vahele)
  function autoSelect(job, l) {
    const c = caps();
    const all = job.lingid.flatMap(x => x.failid);
    const real = all.filter(f => f.valitud && !f.gen && !f.konteiner);
    let count = real.length, total = real.reduce((s, f) => s + (f.size || 0), 0);
    const cand = l.failid.filter(f => !f.valitud && !f.kasitsi && f.olek === 'loetelus');
    const readable = cand.filter(f => f.readable);
    const small = readable.length <= 12 && readable.reduce((s, f) => s + (f.size || 0), 0) <= c.total / 2;
    const thr = small ? 25 : 50;
    const seen = new Set(all.filter(f => f.valitud).map(f => f.name.toLowerCase() + '|' + f.size));
    for (const f of cand.sort((a, b) => b.score - a.score || (a.size || 0) - (b.size || 0))) {
      if (f.konteiner) { // ZIP: lahti pakkimiseks (sisu valitakse eraldi), ei loe failide ega mahu piiri hulka
        if (f.score >= 20 && (!f.size || f.size <= c.pakett)) { f.valitud = true; f.teade = ''; } else if (f.size > c.pakett) f.teade = `ZIP on suurem kui ${mb(c.pakett)}`;
        continue;
      }
      if (!f.readable) { f.teade = f.teade || f.why; continue; }
      if (f.score < thr && !f.otse) continue;
      if (f.size && f.size > c.file) { f.teade = `suurem kui ${mb(c.file)} – vali käsitsi, kui vaja`; continue; }
      const k = f.name.toLowerCase() + '|' + f.size;
      if (f.name && seen.has(k)) { f.teade = 'sama fail on juba valitud'; continue; }
      if (count >= c.files) { f.teade = `failide arvu piir (${c.files}) täis`; continue; }
      if (f.size && total + f.size > c.total) { f.teade = `mahupiir (${mb(c.total)}) täis`; continue; }
      f.valitud = true; f.teade = ''; count++; total += f.size || 0; seen.add(k);
    }
  }

  async function getFile(job, l, f, signal, manual) {
    const c = caps();
    const used = job.lingid.flatMap(x => x.failid).filter(x => x.olek === 'olemas' && !x.gen && !x.pakitud).reduce((s, x) => s + (x.size || 0), 0);
    const maxBytes = manual || f.konteiner ? Math.max(c.file, c.pakett) : Math.max(1, Math.min(c.file, c.total - used));
    const dir = linkDir(job, l);
    fs.mkdirSync(dir, { recursive: true });
    f.olek = 'laen'; f.teade = ''; touch(job);
    const prog = n => { f.baite = n; l.baite = n; touch(job); };
    try {
      let got;
      if (f.zip) {
        if (!fs.existsSync(f.zip.file)) throw err('Pakett on kustutatud – laadi link uuesti');
        const file = H.uniquePath(dir, H.safeName(f.name));
        const n = await Z.extractTo(f.zip.file, f.zip.entry, file, f.konteiner ? c.pakett : maxBytes); got = { file, name: path.basename(file), size: n };
      } else if (!f.dl) throw err('Allalaadimise aadress pole enam teada (server taaskäivitus) – vajuta „Proovi uuesti“');
      else if (f.dl.kind === 'gdrive') got = await pilved.gdriveGet(f, dir, { signal, maxBytes, onProgress: prog });
      else if (f.dl.kind === 'html-check' || f.dl.kind === 'gdoc') got = await pilved.checkedGet(f, dir, { signal, maxBytes, onProgress: prog });
      else got = await H.download(f.dl.url, dir, { name: f.name, headers: f.dl.headers, signal, maxBytes, onProgress: prog });
      f.file = got.file; f.size = got.size; f.olek = 'olemas';
      if (!f.name) { f.name = got.name; const r = L.relevance(got.name); Object.assign(f, { readable: r.readable, why: f.why || r.why }); }
      // ZIP → sisu loeteluks (kuni 2 taset), asjakohased valituks
      if (isArchive(f.name, f.file) && ((f.zip && f.zip.depth) || 0) < 2) {
        const e = listZipInto(job, l, f.file, (f.path ? f.path + '/' : '') + f.name.replace(/\.zip$/i, ''), ((f.zip && f.zip.depth) || 0) + 1);
        f.olek = 'olemas'; f.valitud = false; f.pakitud = true; f.teade = e || 'lahti pakitud';
      }
    } catch (e) {
      f.olek = 'viga'; f.teade = H.netMsg(e);
      if (e.status === 401) { f.teade = 'vajab parooli'; }
    }
    touch(job);
  }

  async function downloadSelected(job, l, signal) {
    for (let round = 0; round < 3; round++) {
      const todo = l.failid.filter(f => f.valitud && f.olek === 'loetelus');
      if (!todo.length) break;
      let k = 0;
      for (const f of todo) {
        if (signal.aborted) return;
        l.teade = `Laen alla ${++k}/${todo.length}: ${f.name || 'fail'}`; touch(job);
        await getFile(job, l, f, signal, !!f.kasitsi);
      }
      autoSelect(job, l); // ZIP-ide sisu
    }
  }

  async function fetchPackage(job, l, pk, signal) {
    const c = caps();
    l.teade = 'Laen dokumendipaketti…'; touch(job);
    const got = await H.download(pk.url, path.join(linkDir(job, l), '_pakett'), { name: pk.name || '', headers: pk.headers, signal, maxBytes: c.pakett, onProgress: n => { l.baite = n; l.teade = `Laen dokumendipaketti… ${mb(n)}`; touch(job); } });
    if (isArchive(got.name, got.file)) {
      l.pakett = { name: got.name, size: got.size };
      const e = listZipInto(job, l, got.file, '', 1);
      if (e) throw err(e);
    } else {
      // üksik fail (nt ühe faili jagamine)
      const dest = H.uniquePath(linkDir(job, l), H.safeName(got.name));
      fs.renameSync(got.file, dest);
      addFile(job, l, { key: 'pk:' + got.name, name: path.basename(dest), size: got.size, file: dest }, { valitud: true, otse: true });
    }
  }

  async function runLink(job, l) {
    const lc = new AbortController();
    const onAbort = () => lc.abort(); job.ctl.signal.addEventListener('abort', onAbort);
    const tm = setTimeout(() => lc.abort(), 20 * 60000); if (tm.unref) tm.unref();
    const signal = lc.signal;
    l.olek = 'töös'; l.teade = 'Avan linki…'; touch(job);
    const p = Object.assign({ url: l.url }, l.params);
    const ctxF = { signal, creds: l.creds || {} };
    try {
      let res;
      switch (l.type) {
        case 'gmaps': res = await gmaps.resolve(p, ctxF); l.asukoht = res.asukoht || null; break;
        case 'kaart': res = gmaps.resolveOther(p); l.asukoht = res.asukoht || null; break;
        case 'nextcloud': res = await nextcloud.list(p, ctxF); break;
        case 'rhr': res = await rhr.list(p, ctxF); l.info = res.info || null; break;
        case 'gdrive': res = await pilved.gdriveList(p, ctxF); break;
        case 'dropbox': res = pilved.dropboxList(p, ctxF); break;
        case 'onedrive': res = await pilved.onedriveList(p, ctxF); break;
        case 'wetransfer': res = await pilved.wetransferList(p, ctxF); break;
        case 'fail': res = veeb.fileList(p); break;
        default: res = await veeb.webList(p, Object.assign({}, ctxF, { save: r => { fs.mkdirSync(linkDir(job, l), { recursive: true }); return pilved.saveResp(r, linkDir(job, l), {}, { maxBytes: caps().file }); } }));
      }
      l.olek = res.olek; l.teade = res.teade || '';
      if (res.olek !== 'valmis') return;
      for (const t of res.tekstid || []) writeText(job, l, t);
      const direct = (res.failid || []).length === 1 && !res.pakett && l.type !== 'web';
      for (const f of res.failid || []) { const F = addFile(job, l, f, f.file ? { valitud: true } : {}); if (direct) F.otse = true; }
      if (res.pakett) await fetchPackage(job, l, res.pakett, signal);
      autoSelect(job, l);
      await downloadSelected(job, l, signal);
      const ok = l.failid.filter(f => f.olek === 'olemas' && f.valitud && !f.gen).length, bad = l.failid.filter(f => f.olek === 'viga').length;
      const listed = l.failid.filter(f => !f.gen && !f.pakitud).length;
      if (l.type !== 'gmaps' && l.type !== 'kaart') l.teade = [res.teade, listed ? `allalaaditud ${ok} faili${listed > ok ? ` (loetelus ${listed})` : ''}` : '', bad ? `${bad} ebaõnnestus` : ''].filter(Boolean).join(' · ');
      if (bad && !ok && l.failid.some(f => f.teade === 'vajab parooli')) { l.olek = 'parool'; l.teade = 'Failide allalaadimine vajab parooli.'; }
    } catch (e) {
      l.olek = 'viga'; l.teade = signal.aborted ? 'Katkestatud või aegus' : H.netMsg(e);
    } finally { clearTimeout(tm); job.ctl.signal.removeEventListener('abort', onAbort); touch(job); }
  }

  function resetLink(job, l) { rmrf(linkDir(job, l)); l.failid = []; l.seq = 0; l.asukoht = null; l.info = null; l.baite = 0; l.pakett = null; l.olek = 'ootel'; l.teade = ''; }

  // ---------- analüüs ----------
  async function forParse(ref, o = {}) {
    let job = null;
    if (ref === 'auto') { if (!cfg().ll_epost) return null; job = create(o.text || '', { audit: o.audit }); }
    else if (idOk(ref)) job = loadJob(ref);
    if (!job) return null;
    const waitMs = Math.max(0, Math.min(300000, o.wait === undefined || o.wait === null ? cfg().ll_oota_s * 1000 : +o.wait || 0));
    if (job.active > 0 && waitMs) await Promise.race([idle(job), new Promise(r => { const t = setTimeout(r, waitMs); if (t.unref) t.unref(); })]);
    const inputs = []; let bytes = 0; const maxB = caps().total * 1.2;
    const missing = [];
    for (const l of job.lingid) for (const f of l.failid) {
      if (!f.valitud || f.olek !== 'olemas' || !f.file || !READABLE.test(f.name)) continue;
      let buf; try { buf = fs.readFileSync(f.file); } catch (e) { missing.push(f.name); continue; }
      if (bytes + buf.length > maxB) break;
      bytes += buf.length;
      inputs.push({ name: f.name, buf, allikas: { job: job.id, fid: f.id, link: l.label || l.tyyp, tyyp: l.tyyp, url: l.url, tee: f.path || '' } });
    }
    return { job, inputs, missing, summary: summary(job) };
  }

  // Lingide info päringutesse: Google Maps → asukoht (ja kaugus baasist), riigihangete register → hanke nr, tellija, objekt, tähtaeg
  async function applyToGroups(groups, LJ, o = {}) {
    if (!LJ || !groups || !groups.length) return;
    const norm = u => { try { const x = new URL(L.unwrap(L.trimUrl(u))); return (x.origin + x.pathname).replace(/\/+$/, '') + x.search + (x.hash || ''); } catch (e) { return String(u); } };
    const groupsFor = l => {
      if (groups.length === 1) return groups;
      if (l.info?.viitenumber) {
        const byNumber = groups.filter(g => String(g.rh) === String(l.info.viitenumber));
        if (byNumber.length === 1) return byNumber;
      }
      const n = norm(l.url);
      const byLink = groups.filter(g => (g.links || []).some(u => norm(u) === n));
      return byLink.length === 1 ? byLink : [];
    };
    for (const l of LJ.job.lingid) for (const g of groupsFor(l)) {
      g.found = g.found || [];
      g.lingid = (g.lingid || []).concat(l.i);
      if (l.asukoht && l.asukoht.lat !== undefined && !g.asukoht) {
        const { lat, lon, nimi, kuidas } = l.asukoht;
        g.asukoht = { lat, lon, nimi, kuidas, allikas: l.type === 'gmaps' ? 'Google Maps link' : l.tyyp || 'Kaardilink', hinnang: ['vaate kese', 'lehe kaart'].includes(kuidas), url: l.url };
      }
      else if (l.asukoht && l.asukoht.nimi && !g.aadress) g.aadress = l.asukoht.nimi;
      if (l.info) applyRhr(g, l.info);
    }
    if (o.geo && o.baas) {
      for (const g of groups) {
        if (!g.asukoht || +g.kaugus > 0) continue;
        let r; try { r = await Promise.race([o.geo.distancePoint(g.asukoht, o.baas, g.asukoht.allikas), new Promise(res => setTimeout(() => res({ viga: 'kaarditeenus ei vastanud' }), 20000).unref())]); } catch (e) { r = { viga: e.message }; }
        g.kaugus_info = r;
        if (r && r.km > 0 && !r.hinnang && !r.hoiatus) g.kaugus = r.km;
      }
    }
  }
  function applyRhr(g, i) {
    g.rhr = { viitenumber: i.viitenumber, nimi: i.nimi, hankija: i.hankija, tahtaeg: i.tahtaeg, maksumus: i.maksumus, cpv: i.cpv, link: i.link };
    const filled = [];
    const drop = l => { g.found = g.found.filter(f => f !== 'Ei leidnud: ' + l); };
    if (!g.rh && /^\d{4,7}$/.test(i.viitenumber || '')) { g.rh = i.viitenumber; filled.push('hanke nr'); }
    else if (g.rh && i.viitenumber && String(g.rh) !== String(i.viitenumber)) g.found.push(`Kontrolli: kirjas on hange RH ${g.rh}, aga registri link on hankele RH ${i.viitenumber} („${i.nimi}“).`);
    if (!g.tl && i.hankija) { g.tl = i.hankija; filled.push('tellija'); drop('tellija'); }
    if (!g.nm && i.nimi) { g.nm = i.nimi; filled.push('objekt'); drop('objekt'); }
    if (filled.length) g.found.push('Riigihangete registrist täideti: ' + filled.join(', ') + '.');
  }

  // Analüüsi järel: kululoendi koopia (fileId) lingifaili juurde, et pakkumine teaks, et see on püsivalt alles
  function noteParsed(LJ, files) {
    if (!LJ) return;
    for (const r of files) if (r.allikas && r.fileId) {
      for (const l of LJ.summary.lingid) for (const f of l.failid) if (f.id === r.allikas.fid) Object.assign(f, { fileId: r.fileId, failinimi: r.fileId + '.xlsx', kululoend: true });
      for (const l of LJ.job.lingid) for (const f of l.failid) if (f.id === r.allikas.fid) Object.assign(f, { fileId: r.fileId, failinimi: r.fileId + '.xlsx', kululoend: true });
    }
  }

  // ---------- pakkumise lingifailid ----------
  function offerLink(o) { return o && o.lingid && typeof o.lingid === 'object' ? o.lingid : null; }
  const keptIds = o => { const ol = offerLink(o); return ol && Array.isArray(ol.failid) ? ol.failid.map(f => f && /^[a-f0-9]{16}$/.test(f.fileId || '') ? f.fileId : null).filter(Boolean) : []; };
  function offerFilePath(o, fid) {
    const ol = offerLink(o); if (!ol) return null;
    const f = (ol.failid || []).find(x => x && x.id === fid);
    if (!f) return null;
    if (/^[a-f0-9]{16}$/.test(f.fileId || '')) {
      const fn = String(f.failinimi || f.fileId + (path.extname(f.name || '') || '')).replace(/[^\w.\-]/g, '');
      const p = path.join(filesDir, fn);
      if (fn.startsWith(f.fileId) && fs.existsSync(p)) return { f, file: p, kept: true };
    }
    const job = idOk(f.job) ? loadJob(f.job) : null;
    if (job) for (const l of job.lingid) for (const x of l.failid) if (x.id === f.fid && x.file && fs.existsSync(x.file)) return { f, file: x.file, kept: false };
    return { f, file: null };
  }
  // Analüüsi kokkuvõte → pakkumisse salvestatav osa (ainult allalaaditud/kasutatud failid, ilma paroolideta)
  function forOffer(s) {
    if (!s || !idOk(s.job)) return null;
    return { job: s.job, aeg: new Date(now()).toISOString(), asukoht: s.asukoht || null, rhr: s.rhr || null,
      lingid: (s.lingid || []).map(l => ({ i: l.i, url: l.url, label: l.label, tyyp: l.tyyp, olek: l.olek, teade: l.teade })),
      failid: (s.lingid || []).flatMap(l => (l.failid || []).filter(f => f.olek === 'olemas' && (f.valitud || f.fileId) && !f.pakitud).map(f => ({ id: s.job.slice(0, 8) + '-' + f.id, fid: f.id, job: s.job, name: f.name, path: f.path, size: f.size, link: l.label || l.tyyp, fileId: f.fileId || undefined, failinimi: f.failinimi || undefined, kululoend: f.kululoend || undefined }))) };
  }

  // ---------- API ----------
  async function route(x) {
    const { req, res, parts, method, can, isAdmin, A, send, readBody } = x;
    const P0 = parts[0];
    if (P0 === 'lingid-seaded') {
      if (!isAdmin) return send(res, 403, { error: 'Selleks on vaja admini õigusi' });
      if (method === 'GET' && !parts[1]) return send(res, 200, publicCfg());
      if (method === 'PUT' && !parts[1]) { const b = await readBody(req); try { const r = saveSettings(b); A('Allalaadimiste seaded muudetud', Object.keys(b).join(', ')); return send(res, 200, r); } catch (e) { return send(res, e.code || 500, { error: e.message }); } }
      if (method === 'POST' && (parts[1] === 'kustuta' || parts[1] === 'koristus')) { const r = cleanup({ koik: parts[1] === 'kustuta' }); A('Allalaadimised kustutatud', `${r.kustutatud} töökausta, ${mb(r.baite)}${parts[1] === 'kustuta' ? ' (kõik)' : ''}`); return send(res, 200, Object.assign(r, { olek: stats() })); }
      return send(res, 404, { error: 'Tundmatu päring' });
    }
    if (P0 === 'pakkumised' && parts[1] && (parts[2] === 'lingifailid' || parts[2] === 'lingid')) {
      if (!can('pakkumised')) return send(res, 403, { error: 'Sul pole sellele osale ligipääsu – küsi adminilt' });
      const f = ctx.offerFile(parts[1]); if (!f || !fs.existsSync(f)) return send(res, 404, { error: 'Pakkumist ei leitud' });
      const o = readJSON(f, {});
      if (parts[2] === 'lingifailid') {
        const fid = parts[3]; if (!ofidOk(fid)) return send(res, 400, { error: 'Vigane faili id' });
        const hit = offerFilePath(o, fid); if (!hit) return send(res, 404, { error: 'Faili ei leitud' });
        if (!hit.file) return send(res, 410, { error: 'Fail on kustutatud (allalaadimine aegus) – laadi uuesti lingilt.', aegunud: true });
        if (method === 'GET' && !parts[4]) return sendFile(res, hit.file, hit.f.name);
        if (method === 'POST' && parts[4] === 'hoia') {
          if (!hit.kept) {
            const id = crypto.randomBytes(8).toString('hex'), ext = (path.extname(hit.f.name || '').toLowerCase().replace(/[^.\w]/g, '') || '.bin').slice(0, 8);
            fs.copyFileSync(hit.file, path.join(filesDir, id + ext));
            hit.f.fileId = id; hit.f.failinimi = id + ext;
            writeJSON(f, o); A('Lingifail jäeti pakkumise juurde', `${o.nr || parts[1]}: ${hit.f.name}`);
          }
          return send(res, 200, { lingid: o.lingid });
        }
        return send(res, 404, { error: 'Tundmatu päring' });
      }
      // …/lingid/uuesti → uus töö pakkumise linkidest; …/lingid/seo { job } → uus loetelu pakkumisse (alles hoitud failid jäävad)
      const ol = offerLink(o);
      if (method === 'POST' && parts[3] === 'uuesti') {
        if (!ol || !Array.isArray(ol.lingid) || !ol.lingid.length) return send(res, 400, { error: 'Pakkumisel pole salvestatud linke' });
        const b = await readBody(req);
        const text = ol.lingid.map(l => `${l.label || ''}: ${l.url}`).join('\n') + (b.parool ? `\nparool: ${String(b.parool).slice(0, 200)}` : '');
        const job = create(text, { audit: A }); if (!job) return send(res, 400, { error: 'Linke ei leitud' });
        return send(res, 200, summary(job));
      }
      if (method === 'POST' && parts[3] === 'seo') {
        const b = await readBody(req); const job = idOk(b.job) ? loadJob(b.job) : null;
        if (!job) return send(res, 404, { error: 'Allalaadimist ei leitud' });
        const nw = forOffer(summary(job));
        const kept = ((ol && ol.failid) || []).filter(x => x && x.fileId);
        nw.failid = [...kept, ...nw.failid.filter(x => !kept.some(k => k.id === x.id || (k.name === x.name && k.size === x.size)))];
        o.lingid = nw; writeJSON(f, o);
        return send(res, 200, { lingid: o.lingid });
      }
      return send(res, 404, { error: 'Tundmatu päring' });
    }
    if (P0 !== 'lingid') return undefined;
    if (!can('pakkumised')) return send(res, 403, { error: 'Sul pole sellele osale ligipääsu – küsi adminilt' });
    if (method === 'POST' && !parts[1]) {
      const b = await readBody(req);
      const text = String(b.text || '').slice(0, 400000);
      if (b.tuvasta) return send(res, 200, { lingid: L.extractLinks(text).slice(0, 15).map(l => ({ url: l.url, label: l.label, role: l.role, tyyp: l.tyyp, auto: l.auto, parool: !!l.creds.pass })) });
      const job = create(text, { audit: A });
      return send(res, 200, job ? summary(job) : { job: null, lingid: [] });
    }
    const job = loadJob(parts[1]);
    if (!job) return send(res, 404, { error: 'Allalaadimist ei leitud (aegus või kustutati)' });
    if (method === 'GET' && !parts[2]) return send(res, 200, summary(job));
    if (method === 'DELETE' && !parts[2]) { job.ctl.abort(); jobs.delete(job.id); rmrf(job.dir); return send(res, 200, { ok: true }); }
    if (method === 'GET' && parts[2] === 'fail' && fidOk(parts[3])) {
      const fl = job.lingid.flatMap(l => l.failid).find(f => f.id === parts[3]);
      if (!fl || !fl.file || !fs.existsSync(fl.file)) return send(res, 410, { error: 'Fail on kustutatud (allalaadimine aegus) – laadi uuesti lingilt.' });
      return sendFile(res, fl.file, fl.name);
    }
    if (method === 'POST' && /^\d{1,2}$/.test(parts[2] || '') && (parts[3] === 'parool' || parts[3] === 'uuesti')) {
      const l = job.lingid[+parts[2]]; if (!l) return send(res, 404, { error: 'Linki ei leitud' });
      if (l.olek === 'töös') return send(res, 409, { error: 'Link on veel pooleli' });
      const b = await readBody(req);
      if (parts[3] === 'parool') { l.creds = { user: String(b.kasutaja || '').slice(0, 200), pass: String(b.parool || '').slice(0, 200) }; if (!l.creds.user) delete l.creds.user; }
      if (!l.params) l.params = L.classify(l.url);
      if (!l.params.token && l.type === 'nextcloud') Object.assign(l.params, L.classify(l.url));
      if (l.type === 'rhr' && !l.params.id) Object.assign(l.params, L.classify(l.url));
      resetLink(job, l);
      begin(job, () => runLink(job, l));
      return send(res, 200, summary(job));
    }
    if (method === 'POST' && parts[2] === 'lae') {
      const b = await readBody(req);
      const want = new Set((Array.isArray(b.failid) ? b.failid : []).map(String)), drop = new Set((Array.isArray(b.eemalda) ? b.eemalda : []).map(String));
      const touched = new Set();
      for (const l of job.lingid) for (const f of l.failid) {
        if (drop.has(f.id)) { f.valitud = false; f.kasitsi = true; }
        if (want.has(f.id)) { f.valitud = true; f.kasitsi = true; if (f.olek === 'loetelus' || f.olek === 'viga') { f.olek = 'loetelus'; touched.add(l); } }
      }
      for (const l of touched) begin(job, async () => { const lc = new AbortController(); await downloadSelected(job, l, lc.signal); const ok = l.failid.filter(f => f.olek === 'olemas' && f.valitud && !f.gen).length; l.teade = `allalaaditud ${ok} faili`; });
      touch(job);
      return send(res, 200, summary(job));
    }
    return send(res, 404, { error: 'Tundmatu päring' });
  }
  function sendFile(res, file, name) {
    const st = fs.statSync(file);
    const fn = H.safeName(name || path.basename(file));
    const ext = path.extname(fn).toLowerCase();
    const type = { '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Content-Disposition': `${ext === '.pdf' ? 'inline' : 'attachment'}; filename="${fn.replace(/[^\w.\-]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fn)}`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" });
    fs.createReadStream(file).pipe(res);
  }

  return { route, create, forParse, applyToGroups, noteParsed, forOffer, cleanup, stats, checkFolder, saveSettings, publicCfg, keptIds, root, summary, loadJob, idle, jobs, cfg };
}

module.exports = { makeLingid, DEF };
