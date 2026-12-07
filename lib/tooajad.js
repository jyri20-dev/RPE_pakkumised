'use strict';
// Tööaegade lisad: arvestusreeglid (DATA_DIR/tooajad-reeglid.json) ja Telegrami boti andmete liitmine kuu ülevaatesse.
// Telegrami vahetused arvutatakse samast worktime.buildShifts torust ja kirjutatakse kuu faili (allikas: 'telegram'),
// nii et kuu ülevaade ja Excel näevad neid nagu WhatsAppi impordi ridu. Käsitsi muudetud ja kustutatud ridu ei taastata.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const worktime = require('./worktime');
const { makeTelegram } = require('./telegram');

const pad = n => String(n).padStart(2, '0');
const shiftMonth = (k, d) => { let [y, m] = k.split('-').map(Number); m += d; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
const FIELDS = ['worker', 'group', 'date', 'start', 'end', 'endDate', 'hours', 'src', 'warn', 'louna'];
const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

// Topelt = sama inimene (nimeseose järgi), kuupäev, algus ja lõpp – sõltumata grupi nimest
function dupKey(e, al) { const w = e.raw || e.worker; const a = al && al[w]; return [a && a !== '-' ? a : w, e.date, e.start || '', e.end || ''].join('|'); }

// Telegrami vahetused kuu andmetesse. Tagastab true, kui midagi muutus.
function mergeTelegram(cur, shifts, al, newId) {
  newId = newId || (() => crypto.randomBytes(5).toString('hex'));
  cur.kirjed = Array.isArray(cur.kirjed) ? cur.kirjed : [];
  const manualKeys = new Set(cur.kirjed.filter(e => e.manual && e.origKey).map(e => e.origKey));
  const pois = new Set(cur.tgPois || []);
  const byKey = new Map(shifts.map(s => [s.key, s]));
  const seq = (cur.tgSeq || 0) + 1;
  let changed = false;
  const next = [];
  for (const e of cur.kirjed) {
    if (e.allikas === 'telegram' && !e.manual) {
      const c = byKey.get(e.key);
      if (!c) { changed = true; continue; }       // sõnum muudeti / vahetus ei teki enam
      for (const f of FIELDS) if (!same(e[f], c[f])) { if (c[f] === undefined) delete e[f]; else e[f] = c[f]; changed = true; }
    }
    next.push(e);
  }
  const have = new Set(next.filter(e => e.allikas === 'telegram').map(e => e.key));
  const other = new Set(next.filter(e => e.allikas !== 'telegram').map(e => dupKey(e, al)));
  for (const c of shifts) {
    if (have.has(c.key) || manualKeys.has(c.key) || pois.has(c.key) || other.has(dupKey(c, al))) continue;
    next.push(Object.assign({ id: newId() }, c, { allikas: 'telegram', tgAt: seq }));
    have.add(c.key); changed = true;
  }
  if (changed) { cur.kirjed = next; cur.tgSeq = seq; }
  return changed;
}

// Kuu salvestamine brauserist: Telegrami rida, mida kasutaja kustutas, ei lisata uuesti; vahepeal lisandunud jäävad alles
function keepTelegramOnPut(oldKirjed, newKirjed, cur, tgSeq) {
  if (tgSeq === undefined || tgSeq === null || tgSeq === '') return newKirjed;
  const ids = new Set(newKirjed.map(e => e.id));
  const pois = new Set(cur.tgPois || []);
  for (const o of oldKirjed || []) {
    if (o.allikas !== 'telegram' || o.manual || ids.has(o.id)) continue;
    if ((o.tgAt || 0) > +tgSeq) newKirjed.push(o); else if (o.key) pois.add(o.key);
  }
  cur.tgPois = [...pois].slice(-5000);
  return newKirjed;
}

function makeTooajad({ dataDir, ttDir, readJSON, writeJSON, aliases, log = console, fetch, apiBase, autostart = true }) {
  const RULES = path.join(dataDir, 'tooajad-reeglid.json');
  const monthFile = k => path.join(ttDir, k + '.json');
  const rules = () => worktime.normRules(readJSON(RULES, {}));
  const newId = () => crypto.randomBytes(5).toString('hex');
  const hm = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

  // Boti vastus (ainult kui seadetes lubatud): „✓ 07:58 alustas“
  const replyFor = (msg) => {
    const evs = worktime.classify(msg, [msg.sender], rules());
    const out = evs.slice(0, 3).map(e => {
      const who = e.worker !== msg.sender ? e.worker + ': ' : '';
      if (e.kind === 'start') return `${who}✓ ${hm(e.at)} alustas`;
      if (e.kind === 'end') return `${who}✓ ${hm(e.at)} lõpetas`;
      if (e.kind === 'range') return `${who}✓ ${hm(e.start)}–${hm(e.end)}`;
      if (e.kind === 'duration') return `${who}✓ ${String(e.hours).replace('.', ',')} h`;
      return '';
    }).filter(Boolean);
    return out.join('\n');
  };

  let pending = new Set(), timer = null;
  const schedule = months => {
    for (const k of months) { pending.add(k); pending.add(shiftMonth(k, -1)); }
    clearTimeout(timer); timer = setTimeout(() => { const ks = [...pending]; pending = new Set(); for (const k of ks) { try { syncMonth(k); } catch (e) { log.error('Telegram → tööajad:', e.message); } } }, 15000);
    if (timer.unref) timer.unref();
  };
  const telegram = makeTelegram({ dataDir, onMessages: schedule, replyFor, log, fetch, apiBase });

  // Ühe kuu Telegrami vahetused (sõnumid eelmisest, samast ja järgmisest kuust – südaöö ja kuuvahetus)
  function syncMonth(k) {
    if (!/^\d{4}-\d{2}$/.test(k)) return false;
    const have = new Set(telegram.monthsWithData());
    const ms = [shiftMonth(k, -1), k, shiftMonth(k, 1)].filter(m => have.has(m));
    const file = monthFile(k);
    const exists = fs.existsSync(file);
    if (!ms.length && !exists) return false;
    const cur = readJSON(file, { kuu: k, kirjed: [], failid: [] });
    if (!ms.length && !(cur.kirjed || []).some(e => e.allikas === 'telegram')) return false;
    const al = aliases();
    const chats = telegram.readChats(ms);
    const shifts = chats.length ? worktime.buildShifts(chats, { aliases: {}, rules: rules(), foremanAliases: al }).filter(s => s.date.slice(0, 7) === k) : [];
    if (!exists && !shifts.length) return false;
    const changed = mergeTelegram(cur, shifts, al, newId);
    if (!changed) return false;
    cur.tgSync = new Date().toISOString();
    fs.mkdirSync(ttDir, { recursive: true });
    writeJSON(file, cur);
    return true;
  }
  function syncAll() {
    const ks = new Set(); for (const k of telegram.monthsWithData()) { ks.add(k); ks.add(shiftMonth(k, 1)); }
    try { for (const f of fs.readdirSync(ttDir)) if (/^\d{4}-\d{2}\.json$/.test(f)) { const c = readJSON(path.join(ttDir, f), null); if (c && (c.kirjed || []).some(e => e.allikas === 'telegram')) ks.add(f.slice(0, 7)); } } catch (e) { /* kausta pole */ }
    const changed = []; for (const k of [...ks].sort()) if (syncMonth(k)) changed.push(k);
    return changed;
  }

  // Marsruudid /api/tooajad/reeglid ja /api/tooajad/telegram (õigus 'tooajad' on juba kontrollitud)
  async function handle(parts, c) {
    const { method, readBody, send, isAdmin, A } = c;
    const adminOnly = () => send(403, { error: 'Selleks on vaja admini õigusi' });
    if (parts[1] === 'reeglid') {
      if (method === 'GET') return send(200, { reeglid: rules(), vaikimisi: worktime.DEFAULT_RULES });
      if (method === 'PUT') {
        if (!isAdmin) return adminOnly();
        const b = await readBody(); const r = worktime.normRules(b.reeglid || b);
        writeJSON(RULES, r); A('Tööaegade reeglid muudetud', JSON.stringify(r).slice(0, 250));
        let kuud = []; try { kuud = syncAll(); } catch (e) { log.error('Reeglite rakendamine Telegrami andmetele:', e.message); }
        return send(200, { reeglid: r, uuendatud: kuud });
      }
    }
    if (parts[1] === 'telegram') {
      if (parts[2] === 'sync' && method === 'POST') { let kuud = []; try { kuud = syncAll(); } catch (e) { return send(500, { error: e.message }); } return send(200, { ok: true, uuendatud: kuud }); }
      if (!isAdmin) return adminOnly();
      if (!parts[2] && method === 'GET') return send(200, telegram.status());
      if (!parts[2] && method === 'PUT') {
        const b = await readBody(); const ch = {};
        if (typeof b.token === 'string' && b.token.trim()) {
          const t = b.token.trim().replace(/\s+/g, '');
          if (!telegram.TOKEN_RE.test(t)) return send(400, { error: 'See ei paista boti tokenina – token on kujul 123456789:AA… (kopeeri see @BotFatheri sõnumist tervikuna).' });
          try { ch.bot = await telegram.check(t); } catch (e) { return send(400, { error: e.code === 401 || e.code === 404 ? 'Telegram ei tunne seda tokenit – kontrolli, et kopeerisid selle @BotFatherist õigesti.' : 'Telegramiga ei saanud ühendust: ' + e.message }); }
          ch.token = t;
        }
        if (b.token_remove) ch.token_remove = true;
        if (b.on !== undefined) ch.on = !!b.on;
        if (b.vastused !== undefined) ch.vastused = !!b.vastused;
        const cfg = telegram.setConfig(ch);
        if (b.on && !cfg.token) return send(400, { error: 'Sisesta enne sisselülitamist boti token.' });
        telegram.reload();
        A('Telegrami bot muudetud', [ch.token ? 'token (salajane)' : '', ch.token_remove ? 'token eemaldatud' : '', b.on !== undefined ? 'sees=' + !!cfg.on : '', b.vastused !== undefined ? 'vastused=' + !!b.vastused : ''].filter(Boolean).join(', '));
        return send(200, telegram.status());
      }
      if (parts[2] === 'grupp' && method === 'PUT') {
        const b = await readBody(); const id = String(b.id || '');
        if (!/^-?\d{1,20}$/.test(id)) return send(400, { error: 'Vigane grupi id' });
        if (!telegram.renameChat(id, b.nimi)) return send(404, { error: 'Gruppi ei leitud' });
        A('Telegrami grupi objekt muudetud', `${id} → ${String(b.nimi || '').slice(0, 80)}`);
        try { syncAll(); } catch (e) { /* järgmisel avamisel */ }
        return send(200, telegram.status());
      }
    }
    return send(404, { error: 'Tundmatu päring' });
  }

  if (autostart) { try { telegram.start(); } catch (e) { log.error('Telegrami boti käivitus ebaõnnestus:', e.message); } }
  return { rules, syncMonth, syncAll, handle, telegram, dupKey, mergeTelegram, keepTelegramOnPut };
}

module.exports = { makeTooajad, mergeTelegram, keepTelegramOnPut, dupKey, shiftMonth };
