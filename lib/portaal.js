'use strict';
// Klientide portaal: kliendikontod (loob RPE), teenuste tellimine, tellimuste staatus, korduvad tellimused ja
// hooajalepingud, pakkumised / aktid / arved. Kliendid logivad sisse eraldi sessiooniga (küpsis rpe_cid) ja näevad
// ainult enda andmeid. Admini osa (marsruudid /api/portaal-admin/…) kuulub RPE Pakkumiste õigusesüsteemi (õigus „portaal“).
// Andmed: DATA_DIR/portaal/ (kasutajad.json = kliendikontod, profiilid, tellimused, dokumendid, failid/).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { makeUsers } = require('./users');
const CAT = require('./portaal-teenused');

const SID = /(?:^|;\s*)rpe_cid=([a-f0-9]+)/;
const IMG = { jpg: [0xff, 0xd8], jpeg: [0xff, 0xd8], png: [0x89, 0x50], webp: [0x52, 0x49], heic: null };
const DOCX = new Set(['pdf', 'xlsx', 'xls', 'docx', 'doc', 'odt', 'ods', 'jpg', 'jpeg', 'png', 'txt', 'csv']);
const MIMES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet' };
const LIIGID = { pakkumine: 'Pakkumine', leping: 'Leping', akt: 'Tööde akt', arve: 'Arve', muu: 'Muu dokument' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const cl = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const clMulti = (v, n) => String(v ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const err = (m, code = 400) => Object.assign(new Error(m), { code });
const isoDay = (d = new Date()) => d.toISOString().slice(0, 10);

function makePortal({ dataDir, readJSON, writeJSON, sendMail, smtpCfg, smtpOk, firma, appUrl, audit }) {
  const DIR = path.join(dataDir, 'portaal'); const FILES = path.join(DIR, 'failid');
  fs.mkdirSync(FILES, { recursive: true });
  const accounts = makeUsers(DIR);
  const F = n => path.join(DIR, n);
  const profiles = () => readJSON(F('profiilid.json'), {});
  const orders = () => readJSON(F('tellimused.json'), { jrk: 0, list: [] });
  const docs = () => readJSON(F('dokumendid.json'), []);
  const saveOrders = d => writeJSON(F('tellimused.json'), d);
  const saveDocs = d => writeJSON(F('dokumendid.json'), d);
  const settings = () => Object.assign({ sees: true, teavita: '', teavitaKlienti: true, url: '', port: 0, tervitus: '' }, readJSON(F('seaded.json'), {}));
  const newId = () => crypto.randomBytes(6).toString('hex');
  const cookieTok = req => (SID.exec(req.headers.cookie || '') || [])[1] || '';
  const firmaNimi = () => firma() || 'RPE Haldus';

  // ---------- konto ja profiil ----------
  const pubClient = u => { if (!u) return null; const p = profiles()[u.id] || {}; return { id: u.id, nimi: u.nimi, email: u.email, firma: p.firma || '', tel: p.tel || '', aadress: p.aadress || '', aktiivne: u.aktiivne !== false, loodud: u.loodud, viimati: u.viimati || null, paroolita: !u.pw }; };
  const setProfile = (id, b) => { const all = profiles(); const p = all[id] || {}; for (const k of ['firma', 'tel', 'aadress']) if (b[k] !== undefined) p[k] = cl(b[k], k === 'aadress' ? 200 : 100); all[id] = p; writeJSON(F('profiilid.json'), all); };
  const clientName = id => { const u = accounts.byId(id); const p = profiles()[id] || {}; return u ? (p.firma ? `${p.firma} (${u.nimi})` : u.nimi) : '(kustutatud klient)'; };

  // ---------- teavitused ----------
  const portalUrl = (req, trust) => { const s = settings(); if (s.url && /^https?:\/\//.test(s.url)) return s.url.replace(/\/+$/, '') + '/'; const b = appUrl(req, trust); return b ? b + '/portaal/' : null; };
  function mailLater(to, subject, lines, btn) {
    try {
      if (!to || !smtpOk()) return;
      const text = lines.join('\n'); const html = lines.map(l => `<p>${esc(l)}</p>`).join('') + (btn ? `<p><a href="${esc(btn.url)}" style="background:#ffc400;color:#1b1d20;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">${esc(btn.t)}</a></p>` : '');
      sendMail(smtpCfg(), { to, subject, text: text + (btn ? `\n${btn.url}` : ''), html }).catch(e => console.error(new Date().toISOString(), 'Portaali kirja saatmine ebaõnnestus:', e.message));
    } catch (e) { console.error('Portaali kiri:', e.message); }
  }
  const staffMail = (subject, lines) => { for (const to of settings().teavita.split(/[,;\s]+/).filter(x => /@/.test(x))) mailLater(to, subject, lines); };
  const clientMail = (cid, req, subject, lines) => { const s = settings(); if (!s.teavitaKlienti) return; const u = accounts.byId(cid); if (u && u.aktiivne !== false) { const url = portalUrl(req, false); mailLater(u.email, subject, [`Tere${u.nimi ? ', ' + u.nimi : ''}!`, ...lines, '', firmaNimi()], url ? { t: 'Ava portaal', url } : null); } };

  // ---------- failid ----------
  function saveFile(f, allowed, maxBytes) {
    const name = cl(String(f && f.name || '').split(/[\\/]/).pop(), 120).replace(/[^\p{L}\p{N} ._()\-]+/gu, '_') || 'fail';
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(name) || [])[1];
    const e = String(ext || '').toLowerCase();
    if (!allowed.includes(e)) throw err(`Faili tüüp ei sobi (${e || 'tundmatu'}). Lubatud: ${allowed.join(', ')}`);
    const buf = Buffer.from(String(f.data || ''), 'base64');
    if (!buf.length) throw err('Fail on tühi');
    if (buf.length > maxBytes) throw err(`Fail on liiga suur (max ${Math.round(maxBytes / 1e6)} MB)`, 413);
    if (e in IMG && IMG[e] && !(buf[0] === IMG[e][0] && buf[1] === IMG[e][1])) throw err('Fail ei ole sobiv pilt');
    if (e === 'heic' && buf.slice(4, 8).toString('latin1') !== 'ftyp') throw err('Fail ei ole sobiv pilt');
    if (e === 'pdf' && buf.slice(0, 4).toString('latin1') !== '%PDF') throw err('Fail ei ole PDF');
    const id = crypto.randomBytes(10).toString('hex');
    fs.writeFileSync(path.join(FILES, id + '.' + e), buf);
    return { id, nimi: name, tyyp: e, suurus: buf.length };
  }
  const fileDelete = f => { try { fs.unlinkSync(path.join(FILES, f.id + '.' + f.tyyp)); } catch (e) { /* puudub */ } };
  function serveFile(res, f, send, inline) {
    let data; try { data = fs.readFileSync(path.join(FILES, f.id + '.' + f.tyyp)); } catch (e) { return send(res, 404, { error: 'Faili ei leitud' }); }
    const asciiName = f.nimi.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
    res.writeHead(200, { 'Content-Type': MIMES[f.tyyp] || 'application/octet-stream', 'Content-Disposition': `${inline && /^image\//.test(MIMES[f.tyyp] || '') ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(f.nimi)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.end(data);
  }
  const findFile = fid => {
    for (const o of orders().list) { const f = (o.fotod || []).find(x => x.id === fid); if (f) return { f, kliendiId: o.kliendiId }; }
    for (const d of docs()) if (d.fail && d.fail.id === fid) return { f: d.fail, kliendiId: d.kliendiId, dok: d };
    return null;
  };

  // ---------- tellimuste vaated ----------
  const clientOrder = o => { const { sisemine, ...rest } = o; return rest; };
  const addHist = (o, kes, staatus, markus) => { o.ajalugu = o.ajalugu || []; o.ajalugu.push({ t: new Date().toISOString(), kes, staatus: staatus || '', markus: clMulti(markus, 1000) }); if (o.ajalugu.length > 200) o.ajalugu.splice(1, o.ajalugu.length - 200); o.muudetud = new Date().toISOString(); };
  const dayOf = () => isoDay();

  // ===================== KLIENDI API =====================
  // ctx: { req, res, parts (pärast „portaal“), method, ip, send, readBody, limited, fail, audit }
  async function clientRoute(c) {
    const { req, res, method, send, readBody, limited, fail, ip } = c; const p = c.parts;
    const st = settings();
    const tok = cookieTok(req);
    const setCookie = (t, age) => res.setHeader('Set-Cookie', `rpe_cid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}`);
    const SMALL = 65536;
    if (!st.sees) return send(res, 503, { error: 'Portaal ei ole hetkel avatud' });
    const A = (u, act, info) => audit({ nimi: 'Klient ' + (u ? u.nimi : ''), email: u ? u.email : '' }, ip, 'Portaal: ' + act, info);

    if (p[0] === 'mina' && method === 'GET') {
      const u = accounts.session(tok);
      return send(res, 200, { klient: pubClient(u), firma: firmaNimi(), tervitus: st.tervitus || '', teenused: u ? CAT.TEENUSED : [], staatused: CAT.STAATUSED, kordused: CAT.KORDUSED, liigid: LIIGID, smtp: smtpOk() });
    }
    if (p[0] === 'login' && method === 'POST') {
      const b = await readBody(req, SMALL); const em = cl(b.email, 254).toLowerCase(); const key = 'pl:' + ip, ekey = 'pe:' + em;
      if (limited(key, 10) || limited(ekey, 8)) return send(res, 429, { error: 'Liiga palju valesid katseid – oota 5 minutit.' });
      const l = accounts.login(em, String(b.password || '').slice(0, 200));
      if (!l) { fail(key); fail(ekey); await new Promise(r => setTimeout(r, 700)); return send(res, 401, { error: 'Vale e-post või parool' }); }
      setCookie(l.tok, l.maxAge); A(l.user, 'sisselogimine');
      return send(res, 200, { klient: pubClient(l.user) });
    }
    if (p[0] === 'logout' && method === 'POST') { accounts.logout(tok); setCookie('', 0); return send(res, 200, { ok: true }); }
    if (p[0] === 'unustasin' && method === 'POST') {
      const b = await readBody(req, SMALL); const key = 'pr:' + ip;
      if (limited(key)) return send(res, 429, { error: 'Liiga palju päringuid – oota 5 minutit.' });
      fail(key);
      const u = accounts.byEmail(cl(b.email, 254));
      const url = portalUrl(req, false);
      if (!smtpOk() || !url) return send(res, 400, { error: 'E-posti saatmine pole seadistatud – palu RPE-l parool lähtestada.' });
      if (u && u.aktiivne !== false) { const t = accounts.resetToken(u.id, false); mailLater(u.email, `${firmaNimi()} – portaali parooli taastamine`, [`Tere${u.nimi ? ', ' + u.nimi : ''}!`, 'Keegi (loodetavasti sina) palus portaali parooli taastada. Link kehtib 2 tundi.', 'Kui sa seda ei palunud, ignoreeri seda kirja.'], { t: 'Määra uus parool', url: `${url}#/taasta/${t}` }); }
      return send(res, 200, { ok: true, teade: 'Kui selle e-postiga konto on olemas, saadeti sinna parooli taastamise link.' });
    }
    if (p[0] === 'taasta' && method === 'POST') {
      const b = await readBody(req, SMALL); const key = 'pt:' + ip;
      if (limited(key, 20)) return send(res, 429, { error: 'Liiga palju katseid – oota 5 minutit.' });
      fail(key);
      const u = accounts.useReset(cl(b.token, 100), String(b.password || '').slice(0, 200));
      const l = accounts.login(u.email, b.password); if (!l) return send(res, 403, { error: 'Konto on välja lülitatud' });
      setCookie(l.tok, l.maxAge); A(u, 'parool määratud lingiga');
      return send(res, 200, { klient: pubClient(u) });
    }

    // --- sisselogitud klient ---
    const me = accounts.session(tok);
    if (!me) return send(res, 401, { error: 'Logi sisse' });
    const mine = list => list.filter(x => x.kliendiId === me.id);

    if (p[0] === 'profiil' && method === 'POST') {
      const b = await readBody(req, SMALL);
      if (b.nimi !== undefined) { const n = cl(b.nimi, 80); if (n.length < 2) throw err('Nimi puudub'); accounts.update(me.id, { nimi: n }); }
      setProfile(me.id, b); A(me, 'profiil muudetud');
      return send(res, 200, { klient: pubClient(accounts.byId(me.id)) });
    }
    if (p[0] === 'parool' && method === 'POST') {
      const b = await readBody(req, SMALL); const key = 'pp:' + me.id;
      if (limited(key, 6)) return send(res, 429, { error: 'Liiga palju katseid – oota 5 minutit.' });
      if (!accounts.checkPw(String(b.vana || ''), me.pw)) { fail(key); throw err('Praegune parool on vale', 403); }
      accounts.update(me.id, { password: String(b.uus || '').slice(0, 200) }); accounts.logoutUser(me.id, tok); A(me, 'parool muudetud');
      return send(res, 200, { ok: true });
    }
    if (p[0] === 'tellimused' && !p[1] && method === 'GET') return send(res, 200, { tellimused: mine(orders().list).map(clientOrder).sort((a, b) => String(b.loodud).localeCompare(String(a.loodud))) });
    if (p[0] === 'tellimused' && !p[1] && method === 'POST') {
      const b = await readBody(req, 40e6);
      const teenus = CAT.BY_ID.get(String(b.teenus || '')); if (!teenus) throw err('Vali teenus');
      const asukoht = cl(b.asukoht, 200); if (asukoht.length < 3) throw err('Sisesta töö asukoht (aadress või kirjeldus)');
      const kirjeldus = clMulti(b.kirjeldus, 3000); if (teenus.id === 'muu' && kirjeldus.length < 10) throw err('Kirjelda soovi lühidalt');
      const tel = cl((b.kontakt && b.kontakt.tel) || (pubClient(me) || {}).tel, 40); if (tel.replace(/\D/g, '').length < 6) throw err('Sisesta telefoninumber, millel sinuga ühendust võtta');
      const day = dayOf(); const soov = b.soov && typeof b.soov === 'object' ? b.soov : {};
      const alates = DATE.test(soov.alates) ? soov.alates : '', kuni = DATE.test(soov.kuni) ? soov.kuni : '';
      if (alates && alates < day) throw err('Soovitud aeg ei saa olla minevikus');
      if (alates && kuni && kuni < alates) throw err('Soovitud ajavahemiku lõpp on enne algust');
      let kordus = { tyyp: 'ei' };
      if (b.kordus && b.kordus.tyyp && b.kordus.tyyp !== 'ei') {
        if (!teenus.kordus) throw err('Seda teenust ei saa korduvalt tellida');
        const ty = String(b.kordus.tyyp); if (!CAT.KORDUSED[ty]) throw err('Vigane kordus');
        if (ty === 'ajutine') kordus = { tyyp: ty, algus: DATE.test(b.kordus.algus) ? b.kordus.algus : '', lopp: DATE.test(b.kordus.lopp) ? b.kordus.lopp : '' };
        else {
          if (!DATE.test(b.kordus.algus) || !DATE.test(b.kordus.lopp)) throw err('Korduva tellimuse algus- ja lõppkuupäev on kohustuslikud');
          if (b.kordus.algus < day) throw err('Korduva tellimuse algus ei saa olla minevikus');
          if (b.kordus.lopp < b.kordus.algus) throw err('Korduva tellimuse lõpp on enne algust');
          if (Date.parse(b.kordus.lopp) - Date.parse(b.kordus.algus) > 400 * 864e5) throw err('Korduva tellimuse periood on liiga pikk (max ~13 kuud)');
          kordus = { tyyp: ty, algus: b.kordus.algus, lopp: b.kordus.lopp };
        }
      }
      const data = orders(); const since = Date.now() - 864e5;
      if (data.list.filter(o => o.kliendiId === me.id && Date.parse(o.loodud) > since).length >= 30) throw err('Päevane tellimuste limiit on täis – helista meile.', 429);
      const fotod = [];
      try {
        for (const f of (Array.isArray(b.fotod) ? b.fotod : []).slice(0, 8)) fotod.push(saveFile(f, ['jpg', 'jpeg', 'png', 'webp', 'heic'], 8e6));
      } catch (e) { fotod.forEach(fileDelete); throw e; }
      data.jrk = (data.jrk || 0) + 1;
      const now = new Date().toISOString();
      const o = { id: newId(), nr: `T-${new Date().getFullYear()}-${String(data.jrk).padStart(4, '0')}`, kliendiId: me.id, teenus: teenus.id, teenusNimi: teenus.nimi, asukoht, kirjeldus,
        valjad: CAT.cleanFields(teenus, b.valjad), soov: { alates, kuni, paindlik: !!soov.paindlik }, kontakt: { nimi: cl((b.kontakt && b.kontakt.nimi) || me.nimi, 80), tel, email: cl((b.kontakt && b.kontakt.email) || me.email, 254) },
        fotod, staatus: 'uus', kordus, kaigud: [], ajalugu: [], rpeMarkus: '', hinnang: '', sisemine: '', loodud: now, muudetud: now, korratudTellimusest: /^[a-f0-9]{12}$/.test(String(b.korratud || '')) ? b.korratud : '' };
      addHist(o, 'klient', 'uus', 'Tellimus esitatud');
      data.list.push(o); saveOrders(data);
      A(me, 'tellimus', `${o.nr} ${teenus.nimi}`);
      staffMail(`Uus portaali tellimus ${o.nr}: ${teenus.nimi}`, [`Klient: ${clientName(me.id)}`, `Teenus: ${teenus.nimi}`, `Asukoht: ${asukoht}`, `Soovitud aeg: ${alates || 'määramata'}${kuni ? ' – ' + kuni : ''}${kordus.tyyp !== 'ei' ? ` · ${CAT.KORDUSED[kordus.tyyp]}` : ''}`, `Telefon: ${tel}`, kirjeldus ? `Kirjeldus: ${kirjeldus.slice(0, 500)}` : '', 'Vaata RPE Pakkumistes: Portaal → Tellimused.'].filter(Boolean));
      return send(res, 200, { tellimus: clientOrder(o) });
    }
    if (p[0] === 'tellimused' && p[1] && /^[a-f0-9]{12}$/.test(p[1])) {
      const data = orders(); const o = data.list.find(x => x.id === p[1] && x.kliendiId === me.id);
      if (!o) return send(res, 404, { error: 'Tellimust ei leitud' });
      if (!p[2] && method === 'GET') return send(res, 200, { tellimus: clientOrder(o), dokumendid: mine(docs()).filter(d => d.tellimusId === o.id).map(d => ({ ...d })) });
      if (p[2] === 'tuhista' && method === 'POST') {
        if (!['uus', 'kinnitatud'].includes(o.staatus) || (o.kaigud || []).some(k => k.staatus === 'tehtud')) throw err('Seda tellimust enam ei saa tühistada – helista meile.');
        const b = await readBody(req, SMALL); o.staatus = 'tuhistatud'; addHist(o, 'klient', 'tuhistatud', b.markus || 'Klient tühistas tellimuse'); saveOrders(data); A(me, 'tellimus tühistatud', o.nr);
        staffMail(`Klient tühistas tellimuse ${o.nr}`, [`Klient: ${clientName(me.id)}`, `Teenus: ${o.teenusNimi}`]);
        return send(res, 200, { tellimus: clientOrder(o) });
      }
      if (p[2] === 'sonum' && method === 'POST') {
        const b = await readBody(req, SMALL); const m = clMulti(b.markus, 1000); if (m.length < 2) throw err('Kirjuta sõnum');
        if ((o.ajalugu || []).filter(h => h.kes === 'klient').length > 80) throw err('Sõnumite limiit on täis – helista meile.', 429);
        addHist(o, 'klient', '', m); saveOrders(data);
        staffMail(`Sõnum tellimuse ${o.nr} kohta`, [`Klient: ${clientName(me.id)}`, m]);
        return send(res, 200, { tellimus: clientOrder(o) });
      }
    }
    if (p[0] === 'dokumendid' && !p[1] && method === 'GET') return send(res, 200, { dokumendid: mine(docs()).sort((a, b) => String(b.loodud).localeCompare(String(a.loodud))) });
    if (p[0] === 'dokumendid' && p[1] && p[2] === 'vasta' && method === 'POST') {
      const all = docs(); const d = all.find(x => x.id === p[1] && x.kliendiId === me.id);
      if (!d || d.liik !== 'pakkumine') return send(res, 404, { error: 'Pakkumist ei leitud' });
      if (d.staatus !== 'ootab') throw err('Sellele pakkumisele on juba vastatud.');
      if (d.aegub && d.aegub < dayOf()) throw err('Pakkumine on aegunud – küsi uut.');
      const b = await readBody(req, SMALL); const otsus = b.otsus === 'kinnita' ? 'kinnitatud' : b.otsus === 'keeldu' ? 'tagasi' : '';
      if (!otsus) throw err('Vali kinnita või keeldu');
      d.staatus = otsus; d.vastus = { otsus, kes: `${me.nimi} <${me.email}>`, t: new Date().toISOString(), markus: clMulti(b.markus, 500) }; saveDocs(all);
      const data = orders(); const o = data.list.find(x => x.id === d.tellimusId);
      if (o) { addHist(o, 'klient', '', otsus === 'kinnitatud' ? `Pakkumine „${d.nimi}“ kinnitatud` : `Pakkumisest „${d.nimi}“ keelduti${d.vastus.markus ? ': ' + d.vastus.markus : ''}`); saveOrders(data); }
      A(me, otsus === 'kinnitatud' ? 'pakkumine kinnitatud' : 'pakkumisest keelduti', d.nimi);
      staffMail(`Pakkumine ${otsus === 'kinnitatud' ? 'KINNITATUD' : 'tagasi lükatud'}: ${d.nimi}`, [`Klient: ${clientName(me.id)}`, `Dokument: ${d.nimi}${d.summa ? ` (${d.summa})` : ''}`, d.vastus.markus ? `Märkus: ${d.vastus.markus}` : ''].filter(Boolean));
      return send(res, 200, { dokument: d });
    }
    if (p[0] === 'fail' && p[1] && method === 'GET') {
      const hit = findFile(p[1]); if (!hit || hit.kliendiId !== me.id) return send(res, 404, { error: 'Faili ei leitud' });
      return serveFile(res, hit.f, send, true);
    }
    return send(res, 404, { error: 'Tundmatu päring' });
  }

  // ===================== ADMINI API =====================
  async function adminRoute(c) {
    const { req, res, method, send, readBody, me, A } = c; const p = c.parts; // p = pärast „portaal-admin“
    const BIG = 40e6;
    if (p[0] === 'kokkuvote' && method === 'GET') {
      const l = orders().list;
      return send(res, 200, { uued: l.filter(o => o.staatus === 'uus').length, ootabPakkumist: docs().filter(d => d.liik === 'pakkumine' && d.staatus === 'ootab').length, kliente: accounts.count(), teenused: CAT.TEENUSED.map(t => ({ id: t.id, nimi: t.nimi })), staatused: CAT.STAATUSED, kordused: CAT.KORDUSED, liigid: LIIGID });
    }
    if (p[0] === 'seaded') {
      if (method === 'GET') return send(res, 200, { seaded: settings(), smtp: smtpOk(), aadress: portalUrl(req, true) });
      if (method === 'POST') {
        const b = await readBody(req, 65536); const s = settings();
        if (b.sees !== undefined) s.sees = !!b.sees;
        if (b.teavita !== undefined) { const v = cl(b.teavita, 300); if (v && !v.split(/[,;\s]+/).filter(Boolean).every(x => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x))) throw err('Teavituste e-posti aadress on vigane'); s.teavita = v; }
        if (b.teavitaKlienti !== undefined) s.teavitaKlienti = !!b.teavitaKlienti;
        if (b.url !== undefined) { const v = cl(b.url, 200); if (v && !/^https?:\/\/[^\s]+$/.test(v)) throw err('Portaali aadress peab algama http:// või https://'); s.url = v; }
        if (b.port !== undefined) { const n = Number(b.port) || 0; if (n && (!Number.isInteger(n) || n < 1024 || n > 65535)) throw err('Vigane port'); s.port = n; }
        if (b.tervitus !== undefined) s.tervitus = cl(b.tervitus, 400);
        writeJSON(F('seaded.json'), s); A('Portaali seaded muudetud'); return send(res, 200, { seaded: s });
      }
    }
    // ---- kliendid ----
    if (p[0] === 'kliendid') {
      const cnt = id => { const o = orders().list.filter(x => x.kliendiId === id); return { tellimusi: o.length, aktiivseid: o.filter(x => ['uus', 'kinnitatud', 'toos'].includes(x.staatus)).length }; };
      if (!p[1] && method === 'GET') return send(res, 200, { kliendid: accounts.list().map(u => Object.assign(pubClient(accounts.byId(u.id)), cnt(u.id))) });
      if (!p[1] && method === 'POST') {
        const b = await readBody(req, 65536);
        const nimi = cl(b.nimi, 80); if (nimi.length < 2) throw err('Kontaktisiku nimi puudub');
        const u = accounts.create({ nimi, email: b.email, roll: 'kasutaja' }); setProfile(u.id, b);
        A('Portaali klient loodud', u.email);
        const t = accounts.resetToken(u.id, true); const url = portalUrl(req, true); const link = url ? `${url}#/taasta/${t}` : '';
        let saadetud = false;
        if (b.saada !== false && link && smtpOk()) { mailLater(u.email, `${firmaNimi()} – ligipääs kliendiportaali`, [`Tere, ${nimi}!`, `${firmaNimi()} lõi sulle kliendiportaali konto (${u.email}). Portaalis saad tellida teenuseid, jälgida tellimusi ning vaadata pakkumisi, akte ja arveid.`, 'Parooli määramiseks vajuta nuppu (link kehtib 7 päeva).'], { t: 'Määra parool ja ava portaal', url: link }); saadetud = true; }
        return send(res, 200, { klient: pubClient(u), link, saadetud });
      }
      if (p[1] && /^[a-f0-9]{12}$/.test(p[1])) {
        const u = accounts.byId(p[1]); if (!u) return send(res, 404, { error: 'Klienti ei leitud' });
        if (!p[2] && method === 'POST') {
          const b = await readBody(req, 65536); const ch = {};
          if (b.nimi !== undefined) ch.nimi = cl(b.nimi, 80); if (b.email !== undefined) ch.email = b.email; if (b.aktiivne !== undefined) ch.aktiivne = !!b.aktiivne;
          accounts.update(u.id, ch); setProfile(u.id, b); A('Portaali klient muudetud', u.email + (b.aktiivne === false ? ' (välja lülitatud)' : ''));
          return send(res, 200, { klient: pubClient(accounts.byId(u.id)) });
        }
        if (p[2] === 'kutse' && method === 'POST') {
          const t = accounts.resetToken(u.id, true); const url = portalUrl(req, true); const link = url ? `${url}#/taasta/${t}` : '';
          let saadetud = false; const b = await readBody(req, 65536);
          if (b.saada && link && smtpOk()) { mailLater(u.email, `${firmaNimi()} – parooli määramine kliendiportaalis`, [`Tere, ${u.nimi}!`, 'Parooli määramiseks vajuta nuppu (link kehtib 7 päeva).'], { t: 'Määra parool', url: link }); saadetud = true; }
          A('Portaali kutse link', u.email); return send(res, 200, { link, saadetud });
        }
      }
    }
    // ---- tellimused ----
    if (p[0] === 'tellimused') {
      if (!p[1] && method === 'GET') {
        const u = new URL(req.url, 'http://x'); const st = u.searchParams.get('staatus') || ''; const kid = u.searchParams.get('klient') || '';
        const l = orders().list.filter(o => (!st || (st === 'aktiivsed' ? ['uus', 'kinnitatud', 'toos'].includes(o.staatus) : o.staatus === st)) && (!kid || o.kliendiId === kid))
          .sort((a, b) => (a.staatus === 'uus' ? 0 : 1) - (b.staatus === 'uus' ? 0 : 1) || String(b.loodud).localeCompare(String(a.loodud))).slice(0, 500);
        return send(res, 200, { tellimused: l.map(o => Object.assign({}, o, { klient: clientName(o.kliendiId) })) });
      }
      if (p[1] && /^[a-f0-9]{12}$/.test(p[1])) {
        const data = orders(); const o = data.list.find(x => x.id === p[1]); if (!o) return send(res, 404, { error: 'Tellimust ei leitud' });
        if (!p[2] && method === 'GET') return send(res, 200, { tellimus: Object.assign({}, o, { klient: clientName(o.kliendiId), klientEmail: (accounts.byId(o.kliendiId) || {}).email || '' }), dokumendid: docs().filter(d => d.tellimusId === o.id) });
        if (!p[2] && method === 'POST') {
          const b = await readBody(req, 65536); const before = o.staatus; let notify = '';
          if (b.staatus !== undefined) {
            if (!CAT.STAATUSED[b.staatus]) throw err('Vigane staatus');
            if (b.staatus !== o.staatus) { o.staatus = b.staatus; addHist(o, 'rpe', b.staatus, b.sonum || ''); notify = `Tellimuse ${o.nr} (${o.teenusNimi}) staatus: ${CAT.STAATUSED[b.staatus]}.`; }
          }
          if (b.rpeMarkus !== undefined) { const m = clMulti(b.rpeMarkus, 1000); if (m !== o.rpeMarkus) { o.rpeMarkus = m; if (m && !notify) notify = `Meie märkus tellimusele ${o.nr}: ${m}`; } }
          if (b.hinnang !== undefined) o.hinnang = cl(b.hinnang, 200);
          if (b.sisemine !== undefined) o.sisemine = clMulti(b.sisemine, 2000);
          if (b.sonum && o.staatus === before && b.staatus === undefined) { addHist(o, 'rpe', '', b.sonum); notify = notify || `Sõnum tellimuse ${o.nr} kohta: ${clMulti(b.sonum, 500)}`; }
          if (o.staatus === 'kinnitatud' && (o.kaigud || []).length === 0 && CAT.KORDUS_PAEVI[o.kordus && o.kordus.tyyp]) o.kaigud = CAT.visits(o.kordus.algus, o.kordus.lopp, CAT.KORDUS_PAEVI[o.kordus.tyyp]);
          o.muudetud = new Date().toISOString(); saveOrders(data); A('Portaali tellimus', `${o.nr} → ${o.staatus}`);
          if (notify) clientMail(o.kliendiId, req, `${firmaNimi()}: tellimus ${o.nr}`, [notify]);
          return send(res, 200, { tellimus: Object.assign({}, o, { klient: clientName(o.kliendiId) }) });
        }
        if (p[2] === 'kaik' && method === 'POST') {
          const b = await readBody(req, 65536); const i = Number(b.i); const k = (o.kaigud || [])[i]; if (!k) throw err('Käiku ei leitud', 404);
          if (!['ootel', 'tehtud', 'jaetud'].includes(b.staatus)) throw err('Vigane staatus');
          k.staatus = b.staatus; k.markus = cl(b.markus, 300);
          if (b.staatus === 'tehtud' && o.staatus === 'kinnitatud') { o.staatus = 'toos'; addHist(o, 'rpe', 'toos', ''); }
          if (o.kaigud.every(x => x.staatus !== 'ootel')) { o.staatus = 'tehtud'; addHist(o, 'rpe', 'tehtud', 'Kõik käigud tehtud'); }
          o.muudetud = new Date().toISOString(); saveOrders(data); A('Portaali käik', `${o.nr} ${k.kuup} ${k.staatus}`);
          if (b.teavita) clientMail(o.kliendiId, req, `${firmaNimi()}: ${o.teenusNimi} ${k.kuup}`, [b.staatus === 'tehtud' ? `Töö on tehtud: ${o.teenusNimi}, ${k.kuup}.` : `${k.kuup} käik (${o.teenusNimi}) jäeti ära${k.markus ? ': ' + k.markus : ''}.`]);
          return send(res, 200, { tellimus: Object.assign({}, o, { klient: clientName(o.kliendiId) }) });
        }
      }
    }
    // ---- dokumendid ----
    if (p[0] === 'dokumendid') {
      if (!p[1] && method === 'GET') { const u = new URL(req.url, 'http://x'); const kid = u.searchParams.get('klient') || ''; return send(res, 200, { dokumendid: docs().filter(d => !kid || d.kliendiId === kid).sort((a, b) => String(b.loodud).localeCompare(String(a.loodud))).map(d => Object.assign({}, d, { klient: clientName(d.kliendiId) })).slice(0, 500) }); }
      if (!p[1] && method === 'POST') {
        const b = await readBody(req, BIG); const cli = accounts.byId(String(b.kliendiId || '')); if (!cli) throw err('Vali klient');
        if (!LIIGID[b.liik]) throw err('Vali dokumendi liik');
        let tellimusId = ''; if (b.tellimusId) { const o = orders().list.find(x => x.id === b.tellimusId && x.kliendiId === cli.id); if (!o) throw err('Tellimus ei kuulu sellele kliendile'); tellimusId = o.id; }
        const fail = saveFile(b.fail || {}, [...DOCX], 15e6);
        const aegub = DATE.test(b.aegub) ? b.aegub : '';
        const d = { id: newId(), kliendiId: cli.id, tellimusId, liik: b.liik, nimi: cl(b.nimi, 120) || fail.nimi, summa: cl(b.summa, 40), aegub, fail, staatus: b.liik === 'pakkumine' ? 'ootab' : 'uus', loodud: new Date().toISOString() };
        const all = docs(); all.push(d); saveDocs(all);
        if (tellimusId) { const data = orders(); const o = data.list.find(x => x.id === tellimusId); if (o) { addHist(o, 'rpe', '', `${LIIGID[d.liik]} lisatud: ${d.nimi}`); saveOrders(data); } }
        A('Portaali dokument', `${LIIGID[d.liik]} ${d.nimi} → ${cli.email}`);
        if (b.teavita !== false) clientMail(cli.id, req, `${firmaNimi()}: uus dokument (${LIIGID[d.liik]})`, [`Portaali on lisatud ${LIIGID[d.liik].toLowerCase()}: ${d.nimi}${d.summa ? ` (${d.summa})` : ''}.`, d.liik === 'pakkumine' ? 'Pakkumise saad portaalis kinnitada või sellest keelduda.' : '']);
        return send(res, 200, { dokument: d });
      }
      if (p[1] && /^[a-f0-9]{12}$/.test(p[1]) && method === 'DELETE') {
        const all = docs(); const d = all.find(x => x.id === p[1]); if (!d) return send(res, 404, { error: 'Dokumenti ei leitud' });
        fileDelete(d.fail); saveDocs(all.filter(x => x.id !== d.id)); A('Portaali dokument kustutatud', d.nimi); return send(res, 200, { ok: true });
      }
    }
    if (p[0] === 'fail' && p[1] && method === 'GET') { const hit = findFile(p[1]); if (!hit) return send(res, 404, { error: 'Faili ei leitud' }); return serveFile(res, hit.f, send, true); }
    return send(res, 404, { error: 'Tundmatu päring' });
  }

  return { clientRoute, adminRoute, settings, accounts, DIR, orders, docs };
}

module.exports = { makePortal, LIIGID };
