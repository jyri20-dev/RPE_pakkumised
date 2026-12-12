'use strict';
// Taustatööd ja nende seaded: päringud e-postist (IMAP), tähtaegade meeldetuletused, öine varukoopia, uuenduste kontroll.
// Seaded on failis lisaseaded.json (salasõnad – IMAP-i parool ja GitHubi token – ainult kirjutatavad, neid ei saadeta brauserisse).
// server.js kutsub välja: route() iga sisselogitud API päringu alguses, haldus() halduse lehe jaoks, start() käivitusel.
const fs = require('fs');
const path = require('path');
const { makeScheduler, tallinn, parseHHMM } = require('./scheduler');
const { makeIntake } = require('./intake');
const backup = require('./backup');
const update = require('./update');
const notify = require('./notify');
const mime = require('./mime');

const SECRET = ['bk_token', 'imap_pass', 'upd_token'];
const HOST_RE = /^[A-Za-z0-9.\-:[\]]{1,253}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

// d: { dataDir, version, pakett, readJSON, writeJSON, settingsFile, pricesFile, users, index, audit(u, ip, act, info), sendMail, smtpCfg, call }
function makeAutomation(d) {
  const FILE = path.join(d.dataDir, 'lisaseaded.json');
  const DEF = {
    imap_on: false, imap_host: '', imap_port: '', imap_secure: 'ssl', imap_user: '', imap_kaust: 'INBOX', imap_intervall: 5, imap_lubatud: '', imap_parast: 'loetuks', imap_valmis: 'Töödeldud', imap_selfsigned: false,
    tv_on: false, tv_paevi: 3, tv_kell: '08:00', tv_kellele: 'koostaja', tv_lisa: '',
    bk_on: !!d.pakett, bk_kaust: '', bk_hoia: 14, bk_kell: '02:30',
    upd_on: false, upd_repo: update.DEFAULT_REPO
  };
  const raw = () => d.readJSON(FILE, {});
  const cfg = () => Object.assign({}, DEF, raw());
  const sys = { nimi: 'Süsteem', email: '' };
  const audit = (act, info) => d.audit(sys, 'NAS', act, info);
  const today = () => tallinn(Date.now()).date;
  const BK_STATE = path.join(d.dataDir, 'varukoopia-olek.json');
  const UPD_STATE = path.join(d.dataDir, 'uuendus.json');

  const intake = makeIntake({ dataDir: d.dataDir, cfg, call: d.call, readJSON: d.readJSON, settingsFile: d.settingsFile, pricesFile: d.pricesFile, today, audit: (a, i) => d.audit({ nimi: 'E-post', email: '' }, 'e-post', a, i) });

  // ---- tööd ----
  const appUrl = () => { const s = d.readJSON(d.settingsFile, {}); return s.app_url && /^https?:\/\//.test(s.app_url) ? s.app_url.replace(/\/+$/, '') : ''; };
  async function reminders() {
    const c = cfg(); const s = d.readJSON(d.settingsFile, {});
    return notify.runReminders({ list: d.index.list(), users: d.users.list(), cfg: { paevi: c.tv_paevi, kellele: c.tv_kellele, lisa: c.tv_lisa }, today: today(), appUrl: appUrl(), firma: s.firma || 'RPE Liikluskorraldus OÜ', send: m => d.sendMail(d.smtpCfg(), m) });
  }
  async function doBackup(why) {
    const c = cfg();
    try {
      const r = backup.runBackup({ dataDir: d.dataDir, dir: process.env.RPE_BACKUP_DIR || c.bk_kaust, keep: c.bk_hoia, version: d.version });
      if (c.bk_url) {
        const dest=new URL(c.bk_url);
        dest.port=String(c.bk_port || 443);
        dest.pathname=dest.pathname.replace(/\/$/,'')+'/'+encodeURIComponent(r.fail);
        const headers={'Content-Type':'application/zip','Content-Length':String(r.suurus)};
        if (c.bk_token) headers.Authorization='Bearer '+c.bk_token;
        try {
          const response=await fetch(dest,{method:'PUT',redirect:'error',headers,body:fs.createReadStream(path.join(r.kaust,r.fail)),duplex:'half',signal:AbortSignal.timeout(120000)});
          await response.body?.cancel();
          if (!response.ok) throw Error();
        } catch { throw new Error('Kohalik koopia valmis, HTTPS-sihtkoht ei kinnitanud salvestamist.'); }
      }
      d.writeJSON(BK_STATE, Object.assign({ ok: true, viga: '' }, r));
      audit(why === 'käsitsi' ? 'Varukoopia tehtud (käsitsi)' : 'Automaatne varukoopia', `${r.fail}, ${(r.suurus / 1e6).toFixed(1)} MB, ${r.faile} faili → ${r.kaust}`);
      return r;
    } catch (e) {
      const prev = d.readJSON(BK_STATE, {});
      d.writeJSON(BK_STATE, Object.assign(prev, { ok: false, viga: e.message, vigaAeg: new Date().toISOString() }));
      audit('Varukoopia ebaõnnestus', e.message);
      throw e;
    }
  }
  async function doUpdate() {
    const c = cfg();
    try {
      const r = await update.check({ repo: c.upd_repo, token: c.upd_token, current: d.version });
      d.writeJSON(UPD_STATE, Object.assign({ ok: true }, r));
      return r;
    } catch (e) {
      // võrguühenduseta ebaõnnestub vaikselt: jäetakse eelmine tulemus ja märgitakse viga
      const prev = d.readJSON(UPD_STATE, {});
      d.writeJSON(UPD_STATE, Object.assign(prev, { ok: false, viga: e.message, vigaAeg: new Date().toISOString() }));
      if (!e.offline) throw e;
      return { offline: true };
    }
  }
  const sched = makeScheduler({
    stateFile: path.join(d.dataDir, 'ajastaja.json'),
    onError: (job, e) => {
      const m = String(e && e.message || e); console.error(new Date().toISOString(), `Taustatöö „${job}“ ebaõnnestus:`, m);
      // sama viga (nt server maas) läheb tegevuste logisse ainult üks kord
      if ((job === 'meeldetuletus' || job === 'epost') && lastErr[job] !== m) audit(job === 'epost' ? 'E-posti kontroll ebaõnnestus' : 'Meeldetuletuste saatmine ebaõnnestus', m);
      lastErr[job] = m;
    }
  });
  const lastErr = {};
  sched.add({ name: 'epost', every: () => { const c = cfg(); return c.imap_on && c.imap_host ? Math.max(1, Math.min(1440, +c.imap_intervall || 5)) * 60000 : null; },
    run: async c => { const r = await intake.poll({ force: c.why === 'käsitsi' }); lastErr.epost = ''; return r; } });
  sched.add({ name: 'meeldetuletus', daily: () => { const c = cfg(); return c.tv_on ? c.tv_kell : null; }, catchUpH: 4, run: reminders });
  sched.add({ name: 'varukoopia', daily: () => { const c = cfg(); return c.bk_on ? c.bk_kell : null; }, catchUpH: 20, run: c => doBackup(c.why) });
  sched.add({ name: 'uuendus', daily: () => cfg().upd_on ? '06:17' : null, catchUpH: 23, run: doUpdate });

  // ---- seaded ----
  function pubCfg() {
    const c = cfg(); const out = Object.assign({}, c);
    for (const k of SECRET) { delete out[k]; out['has_' + k] = !!c[k]; }
    out.bk_vaikimisi = backup.defaultDir(d.dataDir);
    if (process.env.RPE_BACKUP_DIR) out.bk_kaust = out.bk_vaikimisi;
    return out;
  }
  function saveCfg(b) {
    const s = raw(); const err = m => { throw Object.assign(new Error(m), { code: 400 }); };
    const str = (k, max) => { if (k in b) s[k] = String(b[k] ?? '').trim().slice(0, max); };
    const bool = k => { if (k in b) s[k] = !!b[k]; };
    const int = (k, lo, hi, name) => { if (k in b) { const n = parseInt(b[k], 10); if (!(n >= lo && n <= hi)) err(`${name} peab olema ${lo}–${hi}`); s[k] = n; } };
    const oneOf = (k, list) => { if (k in b) { if (!list.includes(b[k])) err('Vigane väärtus: ' + k); s[k] = b[k]; } };
    const hhmm = (k, name) => { if (k in b) { const m = parseHHMM(b[k]); if (!m) err(name + ' peab olema kujul HH:MM, nt 08:00'); s[k] = String(m[0]).padStart(2, '0') + ':' + String(m[1]).padStart(2, '0'); } };
    bool('imap_on'); bool('imap_selfsigned'); str('imap_host', 253); str('imap_user', 254); str('imap_kaust', 100); str('imap_valmis', 100); str('imap_lubatud', 1000);
    if ('imap_port' in b) { if (b.imap_port === '' || b.imap_port === null) s.imap_port = ''; else int('imap_port', 1, 65535, 'Port'); }
    oneOf('imap_secure', ['ssl', 'starttls', 'none']); oneOf('imap_parast', ['loetuks', 'kausta']); int('imap_intervall', 1, 1440, 'Kontrollimise intervall (min)');
    if (s.imap_host && !HOST_RE.test(s.imap_host)) err('Vigane IMAP serveri aadress');
    if ('imap_kaust' in b && !s.imap_kaust) s.imap_kaust = 'INBOX';
    if ('imap_valmis' in b && !s.imap_valmis) s.imap_valmis = 'Töödeldud';
    if (typeof b.imap_pass === 'string' && b.imap_pass) s.imap_pass = b.imap_pass.slice(0, 500);
    if (b.imap_pass_remove) delete s.imap_pass;
    if (s.imap_on && (!s.imap_host || !s.imap_user)) err('Sisselülitamiseks määra IMAP server ja kasutaja');

    bool('tv_on'); int('tv_paevi', 0, 60, 'Päevade arv'); hhmm('tv_kell', 'Kellaaeg'); oneOf('tv_kellele', ['koostaja', 'adminid', 'molemad']); str('tv_lisa', 500);
    if (s.tv_lisa) { const bad = s.tv_lisa.split(/[\s,;]+/).filter(Boolean).filter(x => !EMAIL_RE.test(x)); if (bad.length) err('Vigane e-posti aadress: ' + bad.join(', ')); }

    if ('bk_url' in b) {
      const old=s.bk_url, oldPort=s.bk_port;
      str('bk_url',500); int('bk_port',1,65535,'Varundusport');
      if (s.bk_url) {
        let url; try { url=new URL(s.bk_url); } catch { err('Vigane varundusaadress'); }
        if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || url.port) err('Sisesta HTTPS-kausta aadress ilma parooli, päringu ja pordita');
      }
      if (!s.bk_url || old!==s.bk_url || oldPort!==s.bk_port || b.bk_remove) delete s.bk_token;
      if (s.bk_url && b.bk_token) str('bk_token',2000);
    }
    bool('bk_on'); int('bk_hoia', 1, 365, 'Alles hoitavate varukoopiate arv'); hhmm('bk_kell', 'Varukoopia kellaaeg'); str('bk_kaust', 500);
    // kaust kontrollitakse (luuakse, kirjutustest) sisselülitamisel ja muutmisel
    if (('bk_kaust' in b || b.bk_on) && ('bk_on' in s ? s.bk_on : DEF.bk_on)) { const abs = backup.checkDir(s.bk_kaust, d.dataDir); s.bk_kaust = s.bk_kaust ? abs : ''; }

    bool('upd_on'); str('upd_repo', 201);
    if ('upd_repo' in b && !s.upd_repo) s.upd_repo = update.DEFAULT_REPO;
    if (s.upd_repo && !update.validRepo(s.upd_repo)) err('Repo nimi peab olema kujul omanik/nimi, nt ' + update.DEFAULT_REPO);
    if (typeof b.upd_token === 'string' && b.upd_token.trim()) { const t = b.upd_token.trim(); if (!/^[A-Za-z0-9_]{20,255}$/.test(t)) err('See ei paista GitHubi tokenina (algab tavaliselt github_pat_ või ghp_)'); s.upd_token = t; }
    if (b.upd_token_remove) delete s.upd_token;
    d.writeJSON(FILE, s);
    return Object.keys(b).filter(k => !/pass|token/.test(k) || b[k]).map(k => /pass|token/.test(k) ? k + ' (salajane)' : k).join(', ');
  }
  function backupInfo() {
    const c = cfg(); const st = d.readJSON(BK_STATE, null);
    const dir = process.env.RPE_BACKUP_DIR || c.bk_kaust || backup.defaultDir(d.dataDir);
    return { on: !!c.bk_on, kaust: dir, kell: c.bk_kell, hoia: c.bk_hoia, viimane: st, failid: backup.listBackups(dir).slice(0, 60) };
  }

  // ---- API ----
  // ctx: { req, res, parts, method, me, isAdmin, can, A, send, readBody }. Tagastab undefined, kui tee pole siin.
  async function route(x) {
    const { parts, method, send, isAdmin } = x; const p0 = parts[0], p1 = parts[1];
    const adminOnly = () => send(x.res, 403, { error: 'Selleks on vaja admini õigusi' });
    const noRight = () => send(x.res, 403, { error: 'Sul pole sellele osale ligipääsu – küsi adminilt' });
    if (p0 === 'automaatika') {
      if (!isAdmin) return adminOnly();
      if (method === 'PUT') { const b = await x.readBody(x.req); const ch = saveCfg(b); x.A('Seaded muudetud', ch); }
      else if (method !== 'GET') return undefined;
      return send(x.res, 200, { seaded: pubCfg(), olek: sched.status(), epost: intake.status(), varukoopia: backupInfo(), uuendus: d.readJSON(UPD_STATE, null), versioon: d.version, tana: today() });
    }
    if (p0 === 'epost') {
      if (p1 === 'kiri' && method === 'GET') {
        if (!x.can('pakkumised')) return noRight();
        const f = intake.emlPath(String(parts[2] || '')); if (!f || !fs.existsSync(f)) return send(x.res, 404, { error: 'Kirja ei leitud' });
        x.res.writeHead(200, { 'Content-Type': 'message/rfc822', 'Content-Disposition': `attachment; filename="${path.basename(f)}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return x.res.end(fs.readFileSync(f));
      }
      if (!isAdmin) return adminOnly();
      if (p1 === 'test' && method === 'POST') { try { return send(x.res, 200, await intake.test()); } catch (e) { return send(x.res, 502, { error: e.message }); } }
      if (p1 === 'kontrolli' && method === 'POST') {
        x.A('E-posti kontroll käivitatud');
        try { const r = await sched.run('epost', 'käsitsi'); return send(x.res, 200, r || {}); } catch (e) { return send(x.res, 502, { error: e.message }); }
      }
      return undefined;
    }
    // Salvestatud kiri (.eml) „Uus päringust“ lehel: tekst ja manused
    if (p0 === 'eml' && method === 'POST') {
      if (!x.can('pakkumised')) return noRight();
      const b = await x.readBody(x.req); const name = String(b.name || 'kiri.eml');
      const buf = Buffer.from(String(b.data || ''), 'base64');
      if (/\.msg$/i.test(name) || (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0)) return send(x.res, 400, { error: 'Outlooki .msg-faili ei saa lugeda (suletud vorming). Kleebi kirja tekst (Ctrl+A, Ctrl+C) ja lisa manused eraldi või salvesta kiri .eml-ina (uus Outlook / Outlook veebis: ⋯ → Salvesta → .eml).', msg: true });
      if (buf.length < 10) return send(x.res, 400, { error: 'Fail on tühi' });
      let m; try { m = mime.parse(buf); } catch (e) { return send(x.res, 400, { error: '.eml-faili ei saanud lugeda: ' + e.message }); }
      const inp = intake.mailToInput(m);
      return send(x.res, 200, { text: inp.text, files: inp.files.map(f => ({ name: f.name, data: f.data, size: f.size })), notes: inp.notes, teema: m.subject, saatja: mime.addrText(m.from) });
    }
    if (p0 === 'teavitused' && method === 'POST' && p1 === 'saada') {
      if (!isAdmin) return adminOnly();
      x.A('Meeldetuletused saadetud käsitsi');
      try { return send(x.res, 200, await sched.run('meeldetuletus', 'käsitsi')); } catch (e) { return send(x.res, 502, { error: e.message }); }
    }
    if (p0 === 'teavitused' && method === 'GET' && p1 === 'eelvaade') {
      if (!isAdmin) return adminOnly();
      const c = cfg(); const items = notify.dueOffers(d.index.list(), today(), +c.tv_paevi);
      const rec = notify.recipients(items, d.users.list(), { kellele: c.tv_kellele, lisa: c.tv_lisa });
      return send(x.res, 200, { pakkumisi: items.length, saajad: rec.map(r => ({ email: r.email, nimi: r.nimi, pakkumisi: r.items.length, nr: r.items.map(i => i.nr) })) });
    }
    if (p0 === 'varukoopia' && p1 === 'kohe' && method === 'POST') {
      if (!isAdmin) return adminOnly();
      try { const r = await sched.run('varukoopia', 'käsitsi'); return send(x.res, 200, r); } catch (e) { return send(x.res, e.code === 400 ? 400 : 500, { error: e.message }); }
    }
    if (p0 === 'uuendus' && p1 === 'kontrolli' && method === 'POST') {
      if (!isAdmin) return adminOnly();
      try { await sched.run('uuendus', 'käsitsi'); } catch (e) { /* tulemus failis */ }
      return send(x.res, 200, d.readJSON(UPD_STATE, {}));
    }
    return undefined;
  }

  // Halduse lehe kokkuvõte
  function haldus() {
    const c = cfg(); const bk = d.readJSON(BK_STATE, null); const up = d.readJSON(UPD_STATE, null); const st = sched.status();
    return {
      autoVarukoopia: { on: !!c.bk_on, t: bk && bk.t || null, suurus: bk && bk.suurus || 0, ok: bk ? bk.ok !== false : null, viga: bk && bk.ok === false ? bk.viga : '', kaust: process.env.RPE_BACKUP_DIR || c.bk_kaust || backup.defaultDir(d.dataDir) },
      uuendus: { on: !!c.upd_on, uusim: up && up.uusim || null, uuem: !!(up && up.uusim && update.cmpVer(up.uusim, d.version) > 0), url: up && up.url || '', fail: up && up.fail || null, t: up && up.t || null, viga: up && up.ok === false ? up.viga : '' },
      epost: { on: !!c.imap_on, viimane: (intake.status().viimane) || null, viga: st.epost && st.epost.error || '' },
      teavitused: { on: !!c.tv_on, viimane: st.meeldetuletus && st.meeldetuletus.last || null, viga: st.meeldetuletus && st.meeldetuletus.error || '' }
    };
  }
  const publicPart = () => ({ tahtaeg_paevi: +cfg().tv_paevi });

  return { route, haldus, publicPart, start: ms => sched.start(ms), stop: () => sched.stop(), scheduler: sched, intake, cfg, saveCfg, doBackup };
}

module.exports = { makeAutomation };
