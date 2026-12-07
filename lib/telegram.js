'use strict';
// Telegrami bot tööaegade automaatseks kogumiseks (valikuline, WhatsAppi ekspordi kõrval).
// Ainult väljuvad päringud: long polling (getUpdates, timeout 50 s) – NAS-is ei pea porte avama ega webhooki seadistama.
// Seis (token, offset, gruppide nimed) on failis DATA_DIR/telegram.json, sõnumid DATA_DIR/tooajad-telegram/<YYYY-MM>.jsonl.
// Sõnumi aeg salvestatakse Tallinna seinakella ajana UTC-kujul (nagu worktime.js WhatsAppi aegu hoiab).
const fs = require('fs');
const path = require('path');

const API = 'https://api.telegram.org';
const POLL_TIMEOUT = 50;          // s, Telegrami long polling
const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,}$/;
const pad = n => String(n).padStart(2, '0');

// ---- Tallinna aeg ----
// EL-i suveaeg: viimane märtsi pühapäev 01:00 UTC kuni viimane oktoobri pühapäev 01:00 UTC → +3 h, muidu +2 h
function tallinnOffsetRule(ms) {
  const y = new Date(ms).getUTCFullYear();
  const lastSun = m => { const d = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, d.getUTCDate() - d.getUTCDay(), 1); };
  return ms >= lastSun(2) && ms < lastSun(9) ? 180 : 120;
}
let fmt = null;
try { fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }); } catch (e) { fmt = null; }
// unix sekundid → Date, mille UTC väljad = Tallinna seinakell
function wallClock(unixSec) {
  const ms = Math.round(Number(unixSec) * 1000);
  if (fmt) {
    try {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
      const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second));
      if (!isNaN(d)) return d;
    } catch (e) { /* tsooniandmed puuduvad – reegel */ }
  }
  return new Date(ms + tallinnOffsetRule(ms) * 60e3);
}
const monthOf = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
const senderOf = f => { if (!f) return ''; const n = [f.first_name, f.last_name].filter(Boolean).join(' ').trim(); return (n || (f.username ? '@' + f.username : '') || String(f.id || '')).slice(0, 80); };
const sleepMs = (ms, signal) => new Promise(res => { const t = setTimeout(res, ms); if (t.unref) t.unref(); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });

function makeTelegram(opts = {}) {
  const dataDir = opts.dataDir;
  const CFG = path.join(dataDir, 'telegram.json');
  const MSG_DIR = path.join(dataDir, 'tooajad-telegram');
  const doFetch = opts.fetch || ((...a) => fetch(...a));
  const base = String(opts.apiBase || process.env.TELEGRAM_API_BASE || API).replace(/\/+$/, '');
  const log = opts.log || console;
  const onMessages = opts.onMessages || (() => {});
  const replyFor = opts.replyFor || null;   // (msg, grupp) => vastuse tekst või ''
  let stopped = true, running = null, ctl = null, wake = null, badToken = '', lastError = '', lastOk = null, backoff = 0;

  const readCfg = () => { try { const c = JSON.parse(fs.readFileSync(CFG, 'utf8')); return c && typeof c === 'object' ? c : {}; } catch (e) { return {}; } };
  const writeCfg = c => { const tmp = CFG + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(c, null, 2)); fs.renameSync(tmp, CFG); };
  const update = fn => { const c = readCfg(); const r = fn(c); writeCfg(c); return r; };

  async function call(token, method, body, timeoutMs = 20000) {
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), timeoutMs); if (tm.unref) tm.unref();
    if (method === 'getUpdates') ctl = ac;
    try {
      const r = await doFetch(`${base}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: ac.signal });
      let j; try { j = await r.json(); } catch (e) { j = { ok: false, error_code: r.status, description: 'Vigane vastus (HTTP ' + r.status + ')' }; }
      if (!j || typeof j !== 'object') j = { ok: false, error_code: r.status, description: 'Vigane vastus' };
      if (!j.ok) { const e = new Error(j.description || ('HTTP ' + r.status)); e.code = j.error_code || r.status; e.retry = j.parameters && j.parameters.retry_after; throw e; }
      return j.result;
    } finally { clearTimeout(tm); if (ctl === ac) ctl = null; }
  }

  // ---- vastused (valikulised, minimaalsed) – Telegrami piiridest allpool: grupi kohta kuni 15 minutis, kokku 30 minutis ----
  const perChat = new Map(); let replyWin = [];
  async function reply(token, chatId, text, replyTo) {
    const now = Date.now();
    replyWin = replyWin.filter(t => now - t < 60e3);
    const pc = (perChat.get(chatId) || []).filter(t => now - t < 60e3);
    if (replyWin.length >= 30 || pc.length >= 15) { perChat.set(chatId, pc); return false; }
    replyWin.push(now); pc.push(now); perChat.set(chatId, pc);
    if (perChat.size > 500) for (const [k, v] of perChat) if (!v.length || now - v[v.length - 1] > 60e3) perChat.delete(k);
    try { await call(token, 'sendMessage', Object.assign({ chat_id: chatId, text: String(text).slice(0, 500), disable_notification: true }, replyTo ? { reply_to_message_id: replyTo, allow_sending_without_reply: true } : {})); return true; }
    catch (e) { log.error(new Date().toISOString(), 'Telegram: vastuse saatmine ebaõnnestus:', e.message); return false; }
  }

  const appendMsgs = list => {
    if (!list.length) return [];
    fs.mkdirSync(MSG_DIR, { recursive: true });
    const by = new Map();
    for (const m of list) { const k = m.time.slice(0, 7); (by.get(k) || by.set(k, []).get(k)).push(JSON.stringify(m)); }
    for (const [k, lines] of by) fs.appendFileSync(path.join(MSG_DIR, k + '.jsonl'), lines.join('\n') + '\n');
    return [...by.keys()];
  };

  // Uuenduste töötlemine (eraldi funktsioon, et testida ilma võrguta)
  async function handleUpdates(token, updates) {
    const cfg = readCfg(); cfg.chats = cfg.chats || {};
    const store = [], replies = [];
    let offset = cfg.offset || 0;
    for (const u of Array.isArray(updates) ? updates : []) {
      if (!u || typeof u.update_id !== 'number') continue;
      offset = Math.max(offset, u.update_id + 1);
      const edited = !u.message && !!u.edited_message;
      const m = u.message || u.edited_message; if (!m || !m.chat) continue;
      const chat = m.chat, id = String(chat.id);
      if (chat.type === 'private') {
        if (/^\/(start|abi|help)\b/i.test(m.text || '')) replies.push([chat.id, 'Tere! Lisa mind objekti Telegrami gruppi ja kirjuta seal: /objekt <objekti nimi>. Tööaegu loen ainult gruppidest.', m.message_id]);
        continue;
      }
      if (chat.type !== 'group' && chat.type !== 'supergroup') continue;
      const c = cfg.chats[id] || (cfg.chats[id] = { nimi: '', title: chat.title || '', lisatud: new Date().toISOString(), sonumeid: 0 });
      if (chat.title) c.title = String(chat.title).slice(0, 120);
      // grupp muudeti supergrupiks: uus id, sama objekt
      if (m.migrate_to_chat_id) { const nid = String(m.migrate_to_chat_id); cfg.chats[nid] = Object.assign({}, c, cfg.chats[nid] || {}, { nimi: (cfg.chats[nid] && cfg.chats[nid].nimi) || c.nimi }); c.migreeritud = nid; continue; }
      if (m.migrate_from_chat_id) { const old = cfg.chats[String(m.migrate_from_chat_id)]; if (old && !c.nimi) c.nimi = old.nimi; continue; }
      if (m.new_chat_title) { c.title = String(m.new_chat_title).slice(0, 120); continue; }
      const text = String(m.text || m.caption || '').trim();
      if (!text) continue;
      const cmd = /^\/([a-zõäöü]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text);
      if (cmd) {
        if (edited) continue;
        const name = String(cmd[2] || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (/^objekt$/i.test(cmd[1])) {
          if (name) { c.nimi = name; replies.push([chat.id, `✓ Selle grupi objekt: ${name}`, m.message_id]); }
          else replies.push([chat.id, 'Kirjuta objekti nimi, nt: /objekt Viimsi', m.message_id]);
        } else if (/^(abi|help|start)$/i.test(cmd[1])) replies.push([chat.id, `Kirjuta tööle tulles „Alustan“ ja lõpetades „Lõpetan“ (võib lisada kellaaja, nt „Alustasin 7.30“). Objekt: ${c.nimi || c.title || 'määramata – /objekt <nimi>'}`, m.message_id]);
        continue;
      }
      const t = wallClock(m.date);
      const rec = { id: m.message_id, chat: chat.id, time: t.toISOString(), sender: senderOf(m.from || m.sender_chat), text: text.slice(0, 2000) };
      if (edited) rec.muudetud = true;
      store.push(rec);
      c.sonumeid = (c.sonumeid || 0) + (edited ? 0 : 1); c.viimane = new Date().toISOString();
      if (!edited && cfg.vastused && replyFor) {
        try { const r = replyFor({ time: t, sender: rec.sender, text: rec.text }, c.nimi || c.title || ''); if (r) replies.push([chat.id, r, m.message_id]); } catch (e) { /* vastus pole oluline */ }
      }
    }
    // Enne offseti salvestamist kirjutatakse sõnumid kettale (katkestusel loetakse pigem uuesti – topelt eemaldatakse lugemisel)
    const months = appendMsgs(store);
    const c2 = readCfg(); c2.offset = Math.max(c2.offset || 0, offset); c2.chats = Object.assign(c2.chats || {}, cfg.chats); writeCfg(c2);
    if (months.length) { try { onMessages(months); } catch (e) { log.error('Telegram: sünkroonimine ebaõnnestus:', e.message); } }
    for (const [cid, text, rt] of replies) await reply(token, cid, text, rt);
    return { stored: store.length, months, offset };
  }

  async function pollOnce() {
    const cfg = readCfg();
    if (!cfg.token) throw Object.assign(new Error('Bot token puudub'), { code: 401 });
    let upd;
    try { upd = await call(cfg.token, 'getUpdates', { offset: cfg.offset || 0, timeout: POLL_TIMEOUT, allowed_updates: ['message', 'edited_message'] }, (POLL_TIMEOUT + 15) * 1000); }
    catch (e) {
      // webhook on seatud (nt teise programmi poolt) → eemalda, sest kasutame ainult long pollingut
      if (e.code === 409 && /webhook/i.test(e.message)) { await call(cfg.token, 'deleteWebhook', { drop_pending_updates: false }); return { stored: 0, months: [] }; }
      throw e;
    }
    const r = await handleUpdates(cfg.token, upd);
    lastOk = new Date().toISOString(); lastError = '';
    return r;
  }

  async function loop() {
    while (!stopped) {
      const cfg = readCfg();
      if (!cfg.on || !cfg.token || cfg.token === badToken) {
        await new Promise(res => { wake = res; const t = setTimeout(res, 60e3); if (t.unref) t.unref(); });
        wake = null; continue;
      }
      try { await pollOnce(); backoff = 0; }
      catch (e) {
        if (stopped) break;
        if (e.name === 'AbortError' && !lastError) continue;           // seadete muutus katkestas päringu
        lastError = e.code === 401 || e.code === 404 ? 'Bot token ei kehti (Telegram vastas: ' + e.message + '). Kontrolli tokenit @BotFatheris.' : e.code === 409 ? 'Teine programm loeb sama boti uuendusi (409). Kasuta sellele programmile eraldi botti.' : e.code === 429 ? 'Telegram piiras päringuid (429) – ootan.' : 'Ühendus Telegramiga ebaõnnestus: ' + e.message;
        log.error(new Date().toISOString(), 'Telegram:', lastError);
        if (e.code === 401 || e.code === 404) { badToken = cfg.token; continue; }
        backoff = Math.min(300, Math.max(2, backoff * 2));
        const wait = e.retry ? Math.min(600, Number(e.retry) || 5) : backoff;
        const ac = new AbortController(); wake = () => ac.abort();
        await sleepMs(wait * 1000 * (opts.backoffScale || 1), ac.signal); wake = null;
      }
    }
  }

  function start() {
    if (!stopped) return;
    stopped = false;
    running = loop().catch(e => { log.error('Telegram: tsükkel peatus:', e && e.message); }).finally(() => { running = null; if (!stopped) { stopped = true; setTimeout(start, 30e3).unref(); } });
  }
  async function stop() { stopped = true; if (ctl) ctl.abort(); if (wake) wake(); if (running) await running.catch(() => {}); }
  // seaded muutusid: katkesta pooleliolev päring ja alusta uuesti
  function reload() { badToken = ''; lastError = ''; backoff = 0; if (ctl) ctl.abort(); if (wake) wake(); if (stopped) start(); }

  async function check(token) {
    const me = await call(token, 'getMe', {}, 15000);
    return { username: me.username || '', nimi: me.first_name || '' };
  }

  function status() {
    const c = readCfg();
    const chats = Object.entries(c.chats || {}).filter(([, v]) => !v.migreeritud).map(([id, v]) => ({ id, nimi: v.nimi || '', title: v.title || '', sonumeid: v.sonumeid || 0, viimane: v.viimane || '' }));
    return { on: !!c.on, hasToken: !!c.token, vastused: !!c.vastused, bot: c.bot || null, tootab: !stopped && !!c.on && !!c.token && c.token !== badToken, viga: lastError, viimaneOk: lastOk, chats };
  }
  function setConfig(b) {
    return update(c => {
      if (typeof b.token === 'string' && b.token.trim()) { c.token = b.token.trim(); c.offset = 0; delete c.bot; }
      if (b.token_remove) { delete c.token; delete c.bot; c.on = false; }
      if (b.bot) c.bot = b.bot;
      if (b.on !== undefined) c.on = !!b.on && !!c.token;
      if (b.vastused !== undefined) c.vastused = !!b.vastused;
      return c;
    });
  }
  function renameChat(id, nimi) { return update(c => { c.chats = c.chats || {}; if (!c.chats[id]) return false; c.chats[id].nimi = String(nimi || '').trim().slice(0, 80); return true; }); }

  // Grupi (objekti) nimi: /objekt nimi → grupi pealkiri → „Telegram <id>“; vanad (migreeritud) id-d viivad uuele
  function chatName(id, cfg) {
    cfg = cfg || readCfg(); let c = (cfg.chats || {})[String(id)]; let n = 0;
    while (c && c.migreeritud && !c.nimi && n++ < 3) c = cfg.chats[c.migreeritud];
    return (c && (c.nimi || c.title)) || 'Telegram ' + id;
  }
  const monthsWithData = () => { try { return fs.readdirSync(MSG_DIR).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).map(f => f.slice(0, 7)).sort(); } catch (e) { return []; } };
  // Kuude sõnumid → vestlused worktime.buildShifts jaoks; muudetud sõnum asendab originaali (sama grupp + id)
  function readChats(months) {
    const cfg = readCfg(); const by = new Map();
    for (const k of months) {
      let txt = ''; try { txt = fs.readFileSync(path.join(MSG_DIR, k + '.jsonl'), 'utf8'); } catch (e) { continue; }
      for (const line of txt.split('\n')) { if (!line.trim()) continue; let m; try { m = JSON.parse(line); } catch (e) { continue; } if (!m || !m.time || !m.text) continue; by.set(m.chat + '|' + m.id, m); }
    }
    const groups = new Map();
    for (const m of by.values()) {
      const g = chatName(m.chat, cfg); const t = new Date(m.time); if (isNaN(t)) continue;
      (groups.get(g) || groups.set(g, []).get(g)).push({ time: t, sender: String(m.sender || ''), text: String(m.text) });
    }
    return [...groups].map(([group, messages]) => ({ group, messages: messages.sort((a, b) => a.time - b.time), allikas: 'telegram' }));
  }

  return { start, stop, reload, pollOnce, handleUpdates, status, setConfig, check, renameChat, readChats, monthsWithData, chatName, readCfg, TOKEN_RE };
}

module.exports = { makeTelegram, wallClock, tallinnOffsetRule, TOKEN_RE };
