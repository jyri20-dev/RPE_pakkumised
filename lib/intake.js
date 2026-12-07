'use strict';
// Päringud e-postist: IMAP-postkastist uued kirjad → sama analüüs mis „Uus päringust“ (POST /api/parsi) →
// iga leitud hanke kohta pakkumise mustand (koostaja „E-post“). Algne kiri salvestatakse (.eml), toiming läheb tegevuste logisse.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mime = require('./mime');
const { Imap } = require('./imap');
const RC = require('../public/calc.js');

const MAX_FILES = 20, MAX_TOTAL = 38e6, MAX_MSG = 35e6;
const PRIO = [/\.(xlsx|xlsm)$/i, /\.pdf$/i, /\.docx$/i, /\.zip$/i, /\.dxf$/i, /\.(txt|csv|md)$/i, /\.(png|jpe?g|webp)$/i];
const prio = n => { const i = PRIO.findIndex(r => r.test(n)); return i < 0 ? PRIO.length : i; };

// Kiri → { text, files: [{ name, data(base64) }], notes } nagu kasutaja kleebiks selle Outlookist
function mailToInput(msg) {
  const block = (m, sep) => {
    const h = [
      m.from ? 'From: ' + mime.addrText(m.from) : '',
      m.date ? 'Sent: ' + m.date : '',
      m.to && m.to.length ? 'To: ' + m.to.map(mime.addrText).join('; ') : '',
      m.cc && m.cc.length ? 'Cc: ' + m.cc.map(mime.addrText).join('; ') : '',
      'Subject: ' + (m.subject || '')
    ].filter(Boolean).join('\n');
    let out = (sep ? '\n\n-----Original Message-----\n' : '') + h + '\n\n' + String(m.text || '').trim();
    for (const f of m.forwarded || []) out += block(f, true);
    return out;
  };
  const text = block(msg, false).slice(0, 300000);
  const notes = [...(msg.notes || [])];
  for (const f of msg.forwarded || []) notes.push(...(f.notes || []));
  const html = [msg.html, ...(msg.forwarded || []).map(f => f.html)].join('\n');
  const seen = new Set(); const files = []; let total = 0;
  const cand = (msg.attachments || []).filter(a => {
    const n = a.filename || '';
    if (/^application\/(pkcs7-signature|x-pkcs7-signature)$/i.test(a.contentType) || /\.(p7s|vcf|ics)$/i.test(n)) return false;
    // allkirja logod ja HTML-i sisse põimitud väikesed pildid
    if (/^image\//i.test(a.contentType) && (a.size < 20000 || (a.cid && html.includes('cid:' + a.cid) && a.size < 300000))) return false;
    if (/\.msg$/i.test(n)) { notes.push(`Manus ${n} on Outlooki .msg-vormingus – seda ei loeta. Edasta kiri manusena (Forward as attachment) või salvesta .eml-ina.`); return false; }
    const k = n.toLowerCase() + '|' + a.size; if (seen.has(k)) return false; seen.add(k);
    return a.size > 0;
  }).sort((a, b) => prio(a.filename) - prio(b.filename));
  for (const a of cand) {
    if (files.length >= MAX_FILES) { notes.push(`Manuseid oli üle ${MAX_FILES} – ${a.filename} jäi lugemata.`); continue; }
    if (total + a.size > MAX_TOTAL) { notes.push(`Manus ${a.filename} jäi lugemata (manused kokku üle ${Math.round(MAX_TOTAL / 1e6)} MB).`); continue; }
    total += a.size; files.push({ name: a.filename, data: a.data.toString('base64'), size: a.size });
  }
  return { text, files, notes };
}

// Lubatud saatjad: „@firma.ee, mari@x.ee, firma2.ee“ (tühi = kõik)
function senderAllowed(list, email) {
  const rules = String(list || '').toLowerCase().split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  if (!rules.length) return true;
  const e = String(email || '').toLowerCase(); if (!e) return false;
  const dom = e.split('@')[1] || '';
  return rules.some(r => r.includes('@') && !r.startsWith('@') ? r === e : (r.replace(/^@/, '') === dom || dom.endsWith('.' + r.replace(/^@/, ''))));
}

// ctx: { dataDir, cfg: () => seaded, call(method, path, body) → { status, data }, readJSON, settingsFile, pricesFile, audit(act, info), today() }
function makeIntake(ctx) {
  const dir = path.join(ctx.dataDir, 'epost');
  const STATE = path.join(dir, 'olek.json');
  fs.mkdirSync(dir, { recursive: true });
  const readState = () => { const s = ctx.readJSON(STATE, {}); s.kirjad = Array.isArray(s.kirjad) ? s.kirjad : []; s.uids = s.uids || {}; s.katsed = s.katsed || {}; return s; };
  const writeState = s => { s.kirjad = s.kirjad.slice(0, 300); for (const k of Object.keys(s.uids)) s.uids[k] = s.uids[k].slice(-3000); const keys = Object.keys(s.katsed); if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete s.katsed[k]; const t = STATE + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(s, null, 1)); fs.renameSync(t, STATE); };
  let busy = null;

  // Üks kiri (Buffer) → pakkumiste mustandid. meta: { allikas: 'imap'|'üleslaadimine', uid }
  async function processRaw(raw, meta = {}) {
    const msg = mime.parse(raw);
    const input = mailToInput(msg);
    if (!input.text.replace(/\s/g, '') && !input.files.length) throw new Error('Kirjas pole teksti ega manuseid');
    const emlName = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex') + '.eml';
    fs.writeFileSync(path.join(dir, emlName), raw);
    // lingid: 'auto' → kirja linkidest (projektdokumentatsioon, hanke alusdokumendid, asukoht) laaditakse failid alla ja loetakse koos manustega (lib/lingid.js)
    const p = await ctx.call('POST', 'parsi', { text: input.text, files: input.files, lingid: 'auto' });
    if (p.status !== 200 || !p.data || !Array.isArray(p.data.groups)) throw new Error('Analüüs ebaõnnestus: ' + ((p.data && p.data.error) || 'HTTP ' + p.status));
    const set = ctx.readJSON(ctx.settingsFile, {}), prices = ctx.readJSON(ctx.pricesFile, []);
    const from = mime.addrText(msg.from);
    const offers = [];
    // varasemate pakkumiste parandused (õppimine) – samamoodi nagu „Uus päringust“ lehel
    let learned = null; try { const l = await ctx.call('GET', 'opitud'); if (l.status === 200 && l.data && Array.isArray(l.data.reeglid)) learned = { reeglid: l.data.reeglid }; } catch (e) { /* õppimine on valikuline */ }
    const groups = p.data.groups.length ? p.data.groups : [{}];
    for (let i = 0; i < groups.length; i++) {
      const o = RC.buildOffer(groups[i], (p.data.files || []).filter(f => f.kind !== 'muu' && f.guess === i), input.text, { prices, set, today: ctx.today(), logId: p.data.logId, learned });
      o.staatus = 'mustand';
      if (p.data.lingidPakkumisele) o.lingid = p.data.lingidPakkumisele;
      o.epost = { saatja: from, teema: msg.subject || '', aeg: msg.dateObj ? msg.dateObj.toISOString() : null, msgId: msg.messageId || '', fail: emlName, manused: input.files.map(f => f.name), markused: input.notes };
      o.markus = [`Päring saabus e-postiga: ${from}${msg.dateObj ? ', ' + msg.dateObj.toISOString().slice(0, 16).replace('T', ' ') : ''} – „${msg.subject || ''}“`, ...input.notes.map(n => '⚠ ' + n), o.markus].filter(Boolean).join('\n');
      const r = await ctx.call('POST', 'pakkumised', o);
      if (r.status !== 201 || !r.data || !r.data.id) throw new Error('Pakkumise loomine ebaõnnestus: ' + ((r.data && r.data.error) || 'HTTP ' + r.status));
      offers.push({ id: r.data.id, nr: r.data.nr, nm: r.data.nm || '' });
    }
    ctx.audit('Päring e-postist', `${meta.allikas === 'üleslaadimine' ? '(.eml) ' : ''}${from} „${String(msg.subject || '').slice(0, 120)}“ → ${offers.map(o => o.nr).join(', ')}`);
    return { offers, logId: p.data.logId, from, subject: msg.subject || '', msgId: msg.messageId, fail: emlName, notes: input.notes };
  }

  const cfgOf = () => {
    const c = ctx.cfg();
    return { host: String(c.imap_host || '').trim(), port: +c.imap_port || (c.imap_secure === 'ssl' || !c.imap_secure ? 993 : 143), secure: c.imap_secure || 'ssl', user: c.imap_user, pass: c.imap_pass, allowSelfSigned: !!c.imap_selfsigned,
      folder: c.imap_kaust || 'INBOX', after: c.imap_parast === 'kausta' ? 'kausta' : 'loetuks', done: c.imap_valmis || 'Töödeldud', allowed: c.imap_lubatud || '', on: !!c.imap_on, timeout: ctx.imapTimeout || 60000 };
  };
  async function connect(c) {
    if (!c.host || !c.user) throw new Error('IMAP server või kasutaja on määramata');
    const im = await Imap.connect({ host: c.host, port: c.port, secure: c.secure, allowSelfSigned: c.allowSelfSigned, timeout: c.timeout });
    try { await im.login(c.user, c.pass); } catch (e) { im.destroy(); throw e; }
    return im;
  }
  // „Testi ühendust“: sisselogimine, kausta avamine, lugemata kirjade arv
  async function test() {
    const c = cfgOf(); const im = await connect(c);
    try { const box = await im.select(c.folder); const unseen = await im.search(c.after === 'kausta' ? 'UNDELETED' : 'UNSEEN'); return { ok: true, kaust: c.folder, kirju: box.exists, ootel: unseen.length, voimekus: [...im.caps].filter(x => /^(MOVE|UIDPLUS|IDLE|AUTH=PLAIN|SASL-IR)$/.test(x)) }; }
    finally { await im.logout(); }
  }

  // Postkasti kontroll (ajastaja või „Kontrolli kohe“). Ei käivitu topelt.
  function poll(opt = {}) {
    if (busy) return busy;
    if (!cfgOf().on && !opt.force) return Promise.resolve({ t: new Date().toISOString(), ok: true, valjas: true });
    busy = (async () => {
      const c = cfgOf(); const st = readState(); const t0 = Date.now();
      const sum = { t: new Date().toISOString(), ok: true, uusi: 0, pakkumisi: 0, vahele: 0, vigu: 0 };
      let im;
      try {
        im = await connect(c);
        const box = await im.select(c.folder);
        const uv = box.uidvalidity || '0';
        const known = new Set(st.uids[uv] || []);
        const all = (await im.search(c.after === 'kausta' ? 'UNDELETED' : 'UNSEEN')).filter(u => !known.has(u));
        const batch = all.slice(0, opt.max || 10);
        const sizes = await im.sizes(batch);
        const done = [];
        const record = (uid, rec) => { st.kirjad.unshift(Object.assign({ t: new Date().toISOString(), uid }, rec)); (st.uids[uv] = st.uids[uv] || []).push(uid); done.push(uid); };
        const ok = batch.filter(u => { if ((sizes.get(u) || 0) > MAX_MSG) { record(u, { viga: `Kiri on liiga suur (${Math.round(sizes.get(u) / 1e6)} MB, lubatud ${MAX_MSG / 1e6} MB)` }); sum.vigu++; return false; } return true; });
        for (let i = 0; i < ok.length; i += 3) {
          const msgs = await im.fetch(ok.slice(i, i + 3), 3);
          for (const { uid, raw } of msgs) {
            let head; try { head = mime.parse(raw.slice(0, Math.min(raw.length, 65536))); } catch (e) { head = { from: null, subject: '' }; }
            const from = head.from ? head.from.email : '';
            const key = crypto.createHash('sha1').update(head.messageId || raw).digest('hex').slice(0, 16);
            if (!senderAllowed(c.allowed, from)) { record(uid, { saatja: mime.addrText(head.from), teema: head.subject, vahele: 'Saatja pole lubatud saatjate hulgas' }); sum.vahele++; continue; }
            if (st.kirjad.some(k => k.key === key && k.pakkumised && k.pakkumised.length)) { record(uid, { saatja: mime.addrText(head.from), teema: head.subject, key, vahele: 'Sama kiri on juba töödeldud' }); sum.vahele++; continue; }
            try {
              const r = await processRaw(raw, { allikas: 'imap', uid });
              record(uid, { saatja: r.from, teema: r.subject, key, pakkumised: r.offers, logId: r.logId, fail: r.fail, markused: r.notes });
              sum.uusi++; sum.pakkumisi += r.offers.length; delete st.katsed[key];
            } catch (e) {
              const n = (st.katsed[key] || 0) + 1; st.katsed[key] = n; sum.vigu++;
              console.error(new Date().toISOString(), 'E-posti päring', uid, 'ebaõnnestus:', e.message);
              if (n >= 3) { record(uid, { saatja: mime.addrText(head.from), teema: head.subject, key, viga: e.message }); ctx.audit('E-posti päringu töötlemine ebaõnnestus', `${mime.addrText(head.from)} „${head.subject || ''}“: ${e.message}`); }
            }
          }
        }
        if (done.length) {
          if (c.after === 'kausta') { const f = await im.ensureFolder(c.done); await im.move(done, f); }
          else await im.addFlags(done, '\\Seen');
        }
        sum.ootel = all.length - batch.length;
      } catch (e) {
        sum.ok = false; sum.viga = e.message;
        throw Object.assign(e, { summary: sum });
      } finally {
        if (im) await im.logout().catch(() => {});
        sum.ms = Date.now() - t0; st.viimane = sum;
        try { writeState(st); } catch (e) { console.error('E-posti oleku salvestamine ebaõnnestus:', e.message); }
        busy = null;
      }
      return sum;
    })();
    return busy;
  }
  const status = () => { const s = readState(); return { viimane: s.viimane || null, kirjad: s.kirjad.slice(0, 40) }; };
  const emlPath = name => /^\d{14}-[a-f0-9]{6}\.eml$/.test(name) ? path.join(dir, name) : null;
  return { processRaw, poll, test, status, emlPath, mailToInput };
}

module.exports = { makeIntake, mailToInput, senderAllowed };
