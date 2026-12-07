'use strict';
// Märgid → pakkumine, tehisaru märgiloend, DWG eelvaade, tööaegade reeglid, Telegrami bot (võlts-API, võrku ei kasutata).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const wt = require('../lib/worktime');
const tg = require('../lib/telegram');
const ta = require('../lib/tooajad');
const mp = require('../lib/margid-pakkumisse');
const aim = require('../lib/ai-margid');
const cad = require('../lib/cad');
const SEED = require('../seed.js');

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const T = (d, h, mi) => new Date(Date.UTC(2026, 11, d, h, mi));
const chat = (group, lines) => ({ group, messages: lines.map(([d, h, mi, sender, text]) => ({ time: T(d, h, mi), sender, text })) });
const row = s => [s.worker, s.date, s.start, s.end, s.hours];

// ---------- 21. tööaegade reeglid ----------
{
  const wf = fs.readdirSync(path.join(__dirname, 'whatsapp')).map(nm => ({ name: nm, data: fs.readFileSync(path.join(__dirname, 'whatsapp', nm)) }));
  const chats = wt.readExports(wf);
  const strip = l => l.map(s => JSON.stringify(s));
  // vaikimisi reeglid = senine käitumine (sama tulemus kui ilma reegliteta)
  eq(strip(wt.buildShifts(chats, { rules: wt.DEFAULT_RULES })), strip(wt.buildShifts(chats)), 'vaikimisi reeglid ei muuda tulemust');
  eq(wt.normRules({ louna: 'x', lounaMin: 999, aeg: 'muu', oo: 'jaga', maxVahetus: 'abc', kestus: 'eira', brigadirid: 'Jüri, Mart\nAadu' }),
    Object.assign({}, wt.DEFAULT_RULES, { oo: 'jaga', kestus: 'eira', brigadirid: ['Jüri', 'Mart', 'Aadu'] }), 'vigased väärtused → vaikimisi');

  // lõuna: 30 min maha, kui vahetus > 6 h
  const c1 = [chat('Viimsi', [[3, 7, 0, 'Aadu', 'Alustan'], [3, 16, 30, 'Aadu', 'Lõpetan'], [4, 8, 0, 'Aadu', 'Alustan'], [4, 13, 0, 'Aadu', 'Lõpetan']])];
  const L = wt.buildShifts(c1, { rules: { louna: true, lounaMin: 30, lounaPeale: 6 } });
  eq(L.map(row), [['Aadu', '2026-12-03', '07:00', '16:30', 9], ['Aadu', '2026-12-04', '08:00', '13:00', 5]], 'lõuna ainult pikal vahetusel');
  eq(L[0].louna, 0.5, 'lõuna märgitud'); ok(!L[1].louna, 'lühikesel lõunat pole');
  eq(wt.buildShifts(c1).map(s => s.hours), [9.5, 5], 'vaikimisi lõunat ei arvata');

  // kellaaeg: tekst vs sõnum
  const c2 = [chat('Viimsi', [[3, 8, 10, 'Mart', 'Alustasin 7.30'], [3, 21, 30, 'Mart', 'Lõpetasin kell 21.00']])];
  eq(wt.buildShifts(c2).map(row), [['Mart', '2026-12-03', '07:30', '21:00', 13.5]], 'tekstis olev aeg');
  eq(wt.buildShifts(c2, { rules: { aeg: 'sonum' } }).map(row), [['Mart', '2026-12-03', '08:10', '21:30', 13.33]], 'sõnumi aeg');
  // vahemik loeb ka „sõnumi aja“ reegliga
  eq(wt.buildShifts([chat('V', [[3, 22, 0, 'Mart', 'Täna tegin 8-17']])], { rules: { aeg: 'sonum' } }).map(row), [['Mart', '2026-12-03', '08:00', '17:00', 9]]);

  // üle südaöö: alguspäevale vs jagatud
  const c3 = [chat('Keila', [[7, 18, 0, 'Aadu', 'alustan'], [8, 1, 15, 'Aadu', 'lõpetasin']])];
  eq(wt.buildShifts(c3).map(row), [['Aadu', '2026-12-07', '18:00', '01:15', 7.25]], 'kõik alguspäevale');
  const J = wt.buildShifts(c3, { rules: { oo: 'jaga', louna: true } });
  eq(J.map(row), [['Aadu', '2026-12-07', '18:00', '00:00', 5.5], ['Aadu', '2026-12-08', '00:00', '01:15', 1.25]], 'jagatud päevade vahel, lõuna pikemast osast');
  ok(J[0].key !== J[1].key, 'jagatud osadel eri võtmed');

  // teise eest teatamine
  const c4 = [chat('Viimsi', [[4, 12, 0, 'Jüri', 'Aadu alustas tööd kell 13.00'], [4, 20, 5, 'Jüri', 'Aadu töötas kella 20.00ni'], [4, 8, 0, 'Mart', 'Mina ja Aadu alustasime 8.00'], [4, 17, 0, 'Mart', 'Lõpetan']])];
  const who = r => wt.buildShifts(c4, { rules: r }).map(s => s.worker + ' ' + s.start + '-' + s.end).sort();
  eq(who(), ['Aadu 08:00-', 'Aadu 13:00-20:00', 'Mart 08:00-17:00'].sort(), 'kõik võivad teatada');
  eq(who({ teiseEest: 'brigadirid', brigadirid: [] }), ['Mart 08:00-17:00'], 'brigadire pole → ainult enda eest');
  eq(who({ teiseEest: 'brigadirid', brigadirid: ['jüri'] }), ['Aadu 13:00-20:00', 'Mart 08:00-17:00'], 'brigadir Jüri');
  eq(wt.buildShifts(c4, { rules: { teiseEest: 'brigadirid', brigadirid: ['Jüri Tamm'] }, foremanAliases: { 'Jüri': 'Jüri Tamm' } }).filter(s => s.worker === 'Aadu').length, 1, 'brigadir nimeseose järgi');

  // „kohal / valmis / koju“
  const c5 = [chat('V', [[3, 7, 45, 'Mart', 'Olen kohal'], [3, 16, 0, 'Mart', 'Töö valmis']])];
  eq(wt.buildShifts(c5).map(row), [['Mart', '2026-12-03', '07:45', '16:00', 8.25]], 'kohal/valmis loeb');
  eq(wt.buildShifts(c5, { rules: { kohalValmis: false } }), [], 'kohal/valmis välja lülitatud');
  eq(wt.classify({ time: T(3, 16, 0), sender: 'Mart', text: 'Lõpetan, lähen koju' }, [], { kohalValmis: false }).map(e => e.kind), ['end'], 'lõpetan loeb ikka');

  // pikim vahetus
  const c6 = [chat('V', [[3, 5, 0, 'Aadu', 'Alustan'], [3, 19, 0, 'Aadu', 'Lõpetan']])];
  eq(wt.buildShifts(c6).map(row), [['Aadu', '2026-12-03', '05:00', '19:00', 14]]);
  const M = wt.buildShifts(c6, { rules: { maxVahetus: 12 } });
  eq(M.length, 2, 'üle 12 h ei seota'); ok(M.every(s => s.warn), 'mõlemad kontrollida');
  ok(/Üle 16 tunni/.test(wt.buildShifts([chat('V', [[3, 23, 0, 'Aadu', 'Täna tegin 4-22']])])[0].warn), 'pikk vahemik hoiatusega');

  // ainult kestus
  const c7 = [chat('V', [[3, 18, 0, 'Aadu', 'Täna tegin 8h']])];
  ok(wt.buildShifts(c7)[0].warn, 'kestus → kontrolli');
  eq(wt.buildShifts(c7, { rules: { kestus: 'arvesta' } })[0].warn, '', 'kestus → arvesta');
  eq(wt.buildShifts(c7, { rules: { kestus: 'eira' } }), [], 'kestus → eira');
  eq(wt.buildShifts(c7, { rules: { louna: true } })[0].hours, 8, 'kestusest lõunat ei arvata');
}

// ---------- 20. Telegram: aeg, uuenduste töötlus, offset, vead ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpew3-'));
{
  eq(tg.wallClock(Date.UTC(2026, 11, 3, 5, 58) / 1000).toISOString(), '2026-12-03T07:58:00.000Z', 'talveaeg +2');
  eq(tg.wallClock(Date.UTC(2026, 6, 1, 5, 0) / 1000).toISOString(), '2026-07-01T08:00:00.000Z', 'suveaeg +3');
  eq(tg.wallClock(Date.UTC(2026, 2, 29, 0, 59) / 1000).toISOString(), '2026-03-29T02:59:00.000Z', 'enne kellakeeramist');
  eq(tg.wallClock(Date.UTC(2026, 2, 29, 1, 0) / 1000).toISOString(), '2026-03-29T04:00:00.000Z', 'pärast kellakeeramist');
  for (let t = Date.UTC(2025, 0, 1); t < Date.UTC(2028, 0, 1); t += 3.7 * 3600e3) assert.strictEqual(+tg.wallClock(t / 1000) - t, tg.tallinnOffsetRule(t) * 60e3, 'Intl = EL-i reegel ' + new Date(t).toISOString());
  n++;
}
function fakeFetch(handler) {
  const calls = [];
  const f = async (url, opt) => {
    const m = /\/bot([^/]+)\/(\w+)$/.exec(url); const body = JSON.parse(opt.body || '{}'); calls.push({ token: m[1], method: m[2], body });
    const r = await handler(m[2], body, m[1]);
    if (r instanceof Error) throw r;
    return { ok: (r.status || 200) < 400, status: r.status || 200, json: async () => r.json };
  };
  f.calls = calls; return f;
}
const TOKEN = '123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-ab';
const upd = (id, m) => ({ update_id: id, message: Object.assign({ message_id: id, chat: { id: -100, type: 'group', title: 'Viimsi objekt' }, from: { id: 1, first_name: 'Aadu', last_name: 'Tamm' } }, m) });
(async () => {
  {
    const dir = tmp(); const months = [];
    let queue = [upd(1, { text: '/objekt@rpe_bot Viimsi', date: Date.UTC(2026, 11, 3, 5, 0) / 1000 }), upd(2, { text: 'Alustan', date: Date.UTC(2026, 11, 3, 5, 58) / 1000 }),
      { update_id: 3, edited_message: { message_id: 2, chat: { id: -100, type: 'group' }, from: { id: 1, first_name: 'Aadu', last_name: 'Tamm' }, date: Date.UTC(2026, 11, 3, 5, 58) / 1000, text: 'Alustan kell 7.30' } },
      upd(4, { text: 'Lõpetan', date: Date.UTC(2026, 11, 3, 15, 2) / 1000 }), { update_id: 5, message: { message_id: 9, chat: { id: 55, type: 'private' }, from: { id: 3, first_name: 'X' }, text: 'Alustan', date: 1 } },
      upd(6, { text: '', date: 1 })];
    const f = fakeFetch((method, body) => {
      if (method === 'getUpdates') { const out = queue.filter(u => u.update_id >= (body.offset || 0)); queue = []; return { json: { ok: true, result: out } }; }
      if (method === 'sendMessage') return { json: { ok: true, result: {} } };
      return { json: { ok: false, error_code: 404, description: 'Not Found' }, status: 404 };
    });
    const bot = tg.makeTelegram({ dataDir: dir, fetch: f, onMessages: m => months.push(...m), replyFor: msg => /alustan/i.test(msg.text) ? '✓ alustas' : '', log: { error() {} } });
    bot.setConfig({ token: TOKEN, on: true, vastused: true });
    const r = await bot.pollOnce();
    eq(r.stored, 3, 'kolm sõnumit (muudetud kaasa arvatud)'); eq(months, ['2026-12']);
    const gu = f.calls.find(c => c.method === 'getUpdates'); eq(gu.body.timeout, 50, 'long polling 50 s'); eq(gu.body.offset, 0);
    eq(bot.readCfg().offset, 7, 'offset salvestatud');
    eq(bot.chatName(-100), 'Viimsi', '/objekt nimetas grupi');
    const ch = bot.readChats(['2026-12']); eq(ch.length, 1); eq(ch[0].group, 'Viimsi');
    eq(ch[0].messages.map(m => [m.time.toISOString().slice(11, 16), m.sender, m.text]), [['07:58', 'Aadu Tamm', 'Alustan kell 7.30'], ['17:02', 'Aadu Tamm', 'Lõpetan']], 'muudetud sõnum asendab, Tallinna aeg');
    const sent = f.calls.filter(c => c.method === 'sendMessage');
    ok(sent.some(c => /Selle grupi objekt: Viimsi/.test(c.body.text)), '/objekt kinnitus');
    ok(!sent.some(c => c.body.chat_id === 55), 'privaatvestlusele vastust ei tule (ainult /start-ile)');
    // restart: uus eksemplar jätkab salvestatud offsetist
    const bot2 = tg.makeTelegram({ dataDir: dir, fetch: f, log: { error() {} } });
    await bot2.pollOnce(); eq(f.calls.filter(c => c.method === 'getUpdates').pop().body.offset, 7, 'offset taaskäivitusel');
    ok(sent.some(c => c.body.text === '✓ alustas' && c.body.reply_to_message_id === 2), 'vastus sõnumile');
    // vastuste piirang: grupi kohta kuni 15 minutis
    queue = Array.from({ length: 20 }, (x, i) => upd(10 + i, { text: 'Alustan', date: Date.UTC(2026, 11, 4, 6, i) / 1000 }));
    await bot.pollOnce();
    eq(f.calls.filter(c => c.method === 'sendMessage' && c.body.chat_id === -100).length, 15, 'vastuste piirang');
    // grupp muudeti supergrupiks
    queue = [{ update_id: 40, message: { message_id: 40, chat: { id: -100, type: 'group' }, migrate_to_chat_id: -1009, date: 1 } }, { update_id: 41, message: { message_id: 1, chat: { id: -1009, type: 'supergroup', title: 'Viimsi objekt' }, from: { id: 1, first_name: 'Aadu', last_name: 'Tamm' }, text: 'Lõpetan', date: Date.UTC(2026, 11, 4, 15, 0) / 1000 } }];
    await bot.pollOnce(); eq(bot.chatName(-1009), 'Viimsi', 'supergrupp sama objekt');
    eq(bot.status().chats.map(c => c.nimi), ['Viimsi'], 'vana id peidetud');
    ok(!JSON.stringify(bot.status()).includes(TOKEN), 'token ei tule staatusesse');
  }
  { // vead: 401 → ei korda; 429 → retry_after; võrguviga → kordab; 409 webhook → deleteWebhook
    const dir = tmp(); let mode = 'net', n429 = 0;
    const f = fakeFetch(method => {
      if (method === 'deleteWebhook') { mode = 'ok'; return { json: { ok: true, result: true } }; }
      if (mode === 'net') { mode = '429'; return new TypeError('fetch failed'); }
      if (mode === '429') { n429++; mode = 'hook'; return { status: 429, json: { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 1 } } }; }
      if (mode === 'hook') return { status: 409, json: { ok: false, error_code: 409, description: "Conflict: can't use getUpdates method while webhook is active" } };
      if (mode === 'ok') { mode = 'bad'; return { json: { ok: true, result: [upd(1, { text: 'Alustan', date: Date.UTC(2026, 11, 3, 6, 0) / 1000 })] } }; }
      return { status: 401, json: { ok: false, error_code: 401, description: 'Unauthorized' } };
    });
    const errs = [];
    const bot = tg.makeTelegram({ dataDir: dir, fetch: f, backoffScale: 0.01, log: { error: (...a) => errs.push(a.join(' ')) } });
    bot.setConfig({ token: TOKEN, on: true }); bot.start();
    for (let i = 0; i < 100 && !/ei kehti/.test(bot.status().viga); i++) await new Promise(r => setTimeout(r, 30));
    const st = bot.status(); ok(/ei kehti/.test(st.viga), '401 → token ei kehti'); ok(!st.tootab, 'vale tokeniga ei tööta');
    const calls = f.calls.length; await new Promise(r => setTimeout(r, 200));
    eq(f.calls.length, calls, '401 järel ei korrata'); eq(n429, 1);
    ok(f.calls.some(c => c.method === 'deleteWebhook'), 'webhook eemaldati');
    eq(bot.readChats(['2026-12'])[0].messages.length, 1, 'sõnum jõudis kohale');
    ok(errs.some(e => /Ühendus Telegramiga/.test(e)), 'võrguviga logiti, server ei kukkunud');
    await bot.stop();
  }

  // ---------- Telegram + WhatsApp liitmine, kustutatud ridu ei taastata ----------
  {
    const sh = wt.buildShifts([chat('Viimsi', [[3, 7, 0, 'Aadu', 'Alustan'], [3, 16, 0, 'Aadu', 'Lõpetan'], [4, 7, 0, 'Aadu', 'Alustan'], [4, 15, 0, 'Aadu', 'Lõpetan']])]);
    const cur = { kuu: '2026-12', kirjed: [{ id: 'w1', worker: 'Aadu T', group: 'Viimsi', date: '2026-12-03', start: '07:00', end: '16:00', hours: 9, key: 'x' }] };
    let i = 0; const id = () => 'id' + (++i);
    ok(ta.mergeTelegram(cur, sh, { Aadu: 'Aadu T' }, id), 'muutus');
    eq(cur.kirjed.filter(e => e.allikas === 'telegram').map(e => e.date), ['2026-12-04'], 'WhatsAppi topelt jäi välja');
    ok(!ta.mergeTelegram(cur, sh, { Aadu: 'Aadu T' }, id), 'teist korda ei muutu');
    // kasutaja kustutas Telegrami rea (tgSeq laadimisel = 1) → ei tule tagasi
    const old = cur.kirjed.slice(); const tgSeq = cur.tgSeq;
    const after = ta.keepTelegramOnPut(old, old.filter(e => e.allikas !== 'telegram'), cur, tgSeq); cur.kirjed = after;
    ok(!ta.mergeTelegram(cur, sh, { Aadu: 'Aadu T' }, id), 'kustutatud rida ei taastu');
    // pärast laadimist lisandunud rida jääb salvestamisel alles
    const sh2 = sh.concat(wt.buildShifts([chat('Viimsi', [[5, 7, 0, 'Mart', 'Alustan'], [5, 15, 0, 'Mart', 'Lõpetan']])]));
    ok(ta.mergeTelegram(cur, sh2, {}, id));
    const kept = ta.keepTelegramOnPut(cur.kirjed, cur.kirjed.filter(e => e.worker !== 'Mart'), cur, tgSeq);
    ok(kept.some(e => e.worker === 'Mart'), 'vahepeal lisandunud jääb alles');
    // lõpp saabub hiljem → rida uueneb kohapeal (sama id)
    const c0 = { kirjed: [] }; ta.mergeTelegram(c0, wt.buildShifts([chat('V', [[6, 7, 0, 'Aadu', 'Alustan']])]), {}, id);
    const id0 = c0.kirjed[0].id; ta.mergeTelegram(c0, wt.buildShifts([chat('V', [[6, 7, 0, 'Aadu', 'Alustan'], [6, 15, 0, 'Aadu', 'Lõpetan']])]), {}, id);
    eq([c0.kirjed.length, c0.kirjed[0].id, c0.kirjed[0].end, c0.kirjed[0].hours], [1, id0, '15:00', 8], 'uuendus kohapeal');
  }

  // ---------- 13. märgid → pakkumine ----------
  {
    const prices = SEED.prices.concat([{ id: 'mpost', nm: 'Märgipost, paigaldus', k: 'tk', p: 30 }]);
    const o = { ku: 4, rent: [{ pid: 'foor', q: 1, m: 4, nm: 'Foor' }], lisa: [] };
    const rows = [{ code: '351', name: 'Kiiruspiirang 30 km/h', variant: '30', count: 2 }, { code: '351', name: 'Kiiruspiirang 30 km/h', variant: '30', count: 1 }, { code: '158', name: 'Teetööd', count: 3 },
      { code: '684', name: 'Tõkkepiire', count: 4 }, { code: '686a', name: 'Püsttähis', count: 6 }, { code: '891b', count: 1 }, { code: 'abc', count: 3 }, { code: '422', count: 0 }, { code: '421', count: 2, use: false }];
    const r = mp.addSignsToOffer(o, { rows, lisad: [{ pid: 'mpost', q: 5, nm: 'Märgipostid' }, { pid: 'mark', q: 1 }, { pid: 'ptp', q: 0 }] }, prices);
    eq(r, { rent: 5, lisa: 1, marke: 17, m: 4 });
    eq(o.rent.map(x => [x.pid, x.q, x.m]), [['foor', 1, 4], ['mark', 3, 4], ['mark', 3, 4], ['tok', 4, 4], ['ptah', 6, 4], ['mark', 1, 4]]);
    eq(o.rent[1].nm, 'Liiklusmärk 351 Kiiruspiirang (30 km/h) – 3 tk');
    eq(o.rent[3].nm, 'Tõkestustahvel 684 Tõkkepiire – 4 tk'); eq(o.rent[5].nm, 'Lisatahvel 891b – 1 tk');
    eq(o.lisa, [{ pid: 'mpost', q: 5, nm: 'Märgipostid – 5 tk', allikas: 'margid' }]);
    // uuesti lisamine asendab varasemad märgiloendi read, käsitsi read jäävad
    mp.addSignsToOffer(o, { rows: [{ code: '158', count: 2 }], m: 2 }, prices);
    eq(o.rent.map(x => [x.pid, x.q, x.m]), [['foor', 1, 4], ['mark', 2, 2]]); eq(o.lisa, []);
    mp.addSignsToOffer(o, { rows: [{ code: '158', count: 1 }], asenda: false }, prices); eq(o.rent.length, 3, 'asenda: false lisab juurde');
    eq(mp.guessLisa(prices, 'post'), 'mpost'); eq(mp.guessLisa(SEED.prices, 'post'), '', 'tähisposti ei valita');
    assert.throws(() => mp.addSignsToOffer({}, { rows: [{ code: '158', count: 1 }] }, []), /rendivahendit/); n++;
    const RC = require('../public/calc.js'); ok(RC.calc(o, prices).rent >= 0, 'calc toimib ridadega');
  }

  // ---------- 14. tehisaru märgiloend (võlts-API) ----------
  {
    eq(aim.parseReply('Siin:\n```json\n{"margid":[{"kood":"351","kogus":2,"markus":"30 km/h"},],}\n```').margid.length, 1, 'koodiplokk ja lõpukomad');
    eq(aim.parseReply('[{"kood":"158","kogus":1}]').margid[0].kood, '158'); eq(aim.parseReply('ei tea'), null);
    const rows = aim.toRows([{ kood: '351', kogus: 2, markus: '30 km/h' }, { kood: '351', kogus: 1, markus: '50 km/h' }, { kood: ' 158 ', kogus: '3' }, { kood: '158', kogus: 1, markus: 'ebaselge' }, { kood: 'X1', kogus: 2 }, { kood: '999', kogus: 1 }, { kood: '537AK', kogus: 1 }]);
    eq(rows.map(r => [r.code, r.variant || '', r.count, r.allikas]), [['158', '', 4, 'tehisaru'], ['351', '30', 2, 'tehisaru'], ['351', '50', 1, 'tehisaru'], ['537ak', '', 1, 'tehisaru']]);
    ok(/Tehisaru: ebaselge/.test(rows[0].info) && rows[0].name === 'Teetööd', 'kataloogi nimi ja märkus');
    ok(/50 km\/h/.test(rows[2].name), 'kiirus nimes');
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page>>endobj\n' + 'x'.repeat(200));
    let req = null;
    const fetchOk = async (url, opt) => { req = { url, body: JSON.parse(opt.body), headers: opt.headers }; return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{"margid":[{"kood":"684","kogus":4},{"kood":"351","kogus":2,"markus":"30 km/h"}],"markus":"2 märki ebaselged"}' }], stop_reason: 'end_turn', usage: { input_tokens: 10 } }) }; };
    const a = await aim.aiReadSigns({ key: 'sk-ant-test', model: 'm1', buf: pdf, name: 'skeem.pdf', fetch: fetchOk });
    ok(a.ok, 'tehisaru vastus loetud'); eq(a.rows.map(r => r.code + ':' + r.count), ['351:2', '684:4']); eq(a.markus, '2 märki ebaselged');
    ok(/\/v1\/messages$/.test(req.url) && req.headers['x-api-key'] === 'sk-ant-test', 'päring Anthropicule');
    eq(req.body.messages[0].content[1].type, 'document', 'PDF dokumendina'); ok(/legendi/.test(req.body.system), 'legend välja');
    const png = fs.readFileSync(path.join(__dirname, '..', 'public', 'icon-32.png'));
    await aim.aiReadSigns({ key: 'k', buf: png, name: 'skeem.png', fetch: fetchOk }); eq(req.body.messages[0].content[1].source.media_type, 'image/png', 'pilt');
    const bad = await aim.aiReadSigns({ key: 'k', buf: pdf, name: 'a.pdf', fetch: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) }) });
    ok(!bad.ok && /invalid/.test(bad.error), 'API viga');
    const junk = await aim.aiReadSigns({ key: 'k', buf: pdf, name: 'a.pdf', fetch: async () => ({ ok: true, json: async () => ({ content: [{ type: 'text', text: 'Ei oska.' }] }) }) });
    ok(!junk.ok && /loetavat/.test(junk.error), 'vastuses pole JSON-it');
    await assert.rejects(() => aim.aiReadSigns({ key: 'k', buf: Buffer.from('tere'.repeat(40)), name: 'a.txt', fetch: fetchOk }), /PDF-i ja pilte/); n++;
  }

  // ---------- 12. DWG versioon ja eelvaade ----------
  {
    const SENT = Buffer.from([0x1F, 0x25, 0x6D, 0x07, 0xD4, 0x36, 0x28, 0x28, 0x9D, 0x57, 0xCA, 0x3F, 0x9D, 0x44, 0x10, 0x2B]);
    const mkDwg = (ver, entries, at = 0x80) => {
      const head = Buffer.alloc(at); head.write(ver, 0, 'latin1'); head.writeUInt32LE(at, 0x0D);
      const dir = Buffer.alloc(5 + entries.length * 9); dir.writeUInt32LE(0, 0); dir[4] = entries.length;
      let off = at + 16 + dir.length; const datas = [];
      entries.forEach(([code, data], i) => { dir[5 + i * 9] = code; dir.writeUInt32LE(off, 5 + i * 9 + 1); dir.writeUInt32LE(data.length, 5 + i * 9 + 5); off += data.length; datas.push(data); });
      return Buffer.concat([head, SENT, dir, ...datas, Buffer.alloc(64)]);
    };
    // 2×2 24-bitine DIB
    const dib = Buffer.alloc(40 + 16); dib.writeUInt32LE(40, 0); dib.writeInt32LE(2, 4); dib.writeInt32LE(2, 8); dib.writeUInt16LE(1, 12); dib.writeUInt16LE(24, 14); dib.fill(0xff, 40);
    const i1 = cad.dwgInfo(mkDwg('AC1018', [[1, Buffer.alloc(80)], [2, dib]]));
    ok(/AutoCAD 2004/.test(i1.versioon) && /AC1018/.test(i1.versioon), 'versioon');
    ok(/^data:image\/bmp;base64,/.test(i1.eelvaade), 'BMP eelvaade');
    const bmp = Buffer.from(i1.eelvaade.split(',')[1], 'base64'); eq([bmp.toString('latin1', 0, 2), bmp.readUInt32LE(2), bmp.readUInt32LE(10)], ['BM', 14 + dib.length, 54], 'BMP päis');
    const png = fs.readFileSync(path.join(__dirname, '..', 'public', 'icon-32.png'));
    const i2 = cad.dwgInfo(mkDwg('AC1032', [[2, dib], [6, png]]));
    ok(/^data:image\/png/.test(i2.eelvaade) && /2018/.test(i2.versioon), 'PNG eelistatakse');
    eq(cad.dwgInfo(Buffer.concat([Buffer.from('AC1027'), Buffer.alloc(200)])).eelvaade, null, 'eelvaateta');
    eq(cad.dwgPreview(Buffer.from('AC1009' + 'x'.repeat(100))), null, 'R12 eelvaadet ei loe');
    // vale aadress päises → otsitakse algusmärki
    const d3 = mkDwg('AC1024', [[2, dib]]); d3.writeUInt32LE(999999, 0x0D); ok(cad.dwgInfo(d3).eelvaade, 'algusmärgi otsing');
  }

  await integration();
  console.log(`OK – w3 testid läbitud (${n} kontrolli)`);
})().catch(e => { console.error(e); process.exit(1); });

// ---------- server: õigused, marsruudid, Telegram võlts-API kaudu ----------
async function integration() {
  // võlts-Telegram (getMe, getUpdates long poll, sendMessage) ja võlts-Anthropic
  let queue = []; const sent = [];
  const tgs = http.createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => {
    const m = /\/bot([^/]+)\/(\w+)$/.exec(q.url) || []; const body = b ? JSON.parse(b) : {};
    const out = j => { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(j)); };
    if (m[1] !== TOKEN) { s.writeHead(401); return s.end(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' })); }
    if (m[2] === 'getMe') return out({ ok: true, result: { id: 1, is_bot: true, first_name: 'RPE', username: 'rpe_test_bot' } });
    if (m[2] === 'sendMessage') { sent.push(body); return out({ ok: true, result: {} }); }
    if (m[2] === 'getUpdates') { const go = () => { const r = queue.filter(u => u.update_id >= (body.offset || 0)); if (r.length) { queue = []; out({ ok: true, result: r }); } else setTimeout(() => out({ ok: true, result: [] }), 150); }; return go(); }
    out({ ok: false, error_code: 404, description: 'Not Found' });
  }); });
  let aiReq = null;
  const ais = http.createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { aiReq = JSON.parse(b); s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ content: [{ type: 'text', text: '{"margid":[{"kood":"158","kogus":2}]}' }], stop_reason: 'end_turn' })); }); });
  await new Promise(r => tgs.listen(0, '127.0.0.1', r)); await new Promise(r => ais.listen(0, '127.0.0.1', r));
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'seaded.json'), JSON.stringify({}));
  const port = 19000 + Math.floor(Math.random() * 900);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: Object.assign({}, process.env, { PORT: port, DATA_DIR: dir, TELEGRAM_API_BASE: `http://127.0.0.1:${tgs.address().port}`, RPE_AI_BASE: `http://127.0.0.1:${ais.address().port}` }), stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; srv.stderr.on('data', d => { stderr += d; });
  for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 100)); try { await fetch(`http://127.0.0.1:${port}/api/mina`); break; } catch (e) { /* käivitub */ } }
  const B = `http://127.0.0.1:${port}/api/`; const jar = {};
  const call = async (who, p, method = 'GET', body) => {
    const r = await fetch(B + p, { method, headers: Object.assign({ cookie: jar[who] || '' }, method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar[who] = (/rpe_sid=([^;]*)/.exec(sc) || [])[0] || '';
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  try {
    eq((await call('a', 'seadistus', 'POST', { nimi: 'Admin', email: 'admin@rpe.ee', password: 'salasona1' })).s, 200);
    eq((await call('a', 'kasutajad', 'POST', { nimi: 'Mari', email: 'mari@rpe.ee', roll: 'kasutaja', password: 'marisala1', oigused: ['margid'] })).s, 201);
    eq((await call('a', 'kasutajad', 'POST', { nimi: 'Toomas', email: 'toomas@rpe.ee', roll: 'kasutaja', password: 'toomsala1', oigused: ['pakkumised', 'margid', 'tooajad'] })).s, 201);
    eq((await call('m', 'login', 'POST', { email: 'mari@rpe.ee', password: 'marisala1' })).s, 200);
    eq((await call('t', 'login', 'POST', { email: 'toomas@rpe.ee', password: 'toomsala1' })).s, 200);

    // 13: märgid → pakkumine
    const o = (await call('t', 'pakkumised', 'POST', { nm: 'Test', ku: 5, rent: [], lisa: [], kl_rows: [] })).j;
    const rows = [{ code: '158', name: 'Teetööd', count: 3, use: true }, { code: '351', variant: '30', name: 'Kiiruspiirang 30 km/h', count: 2, use: true }];
    eq((await call('m', `pakkumised/${o.id}/margid`, 'POST', { rows })).s, 403, 'ilma pakkumiste õiguseta ei saa');
    let r = await call('t', `pakkumised/${o.id}/margid`, 'POST', { rows, lisad: [{ pid: 'ptp', q: 4, nm: 'Postid' }] });
    eq(r.s, 200); eq(r.j.lisatud.marke, 5);
    let og = (await call('t', 'pakkumised/' + o.id)).j;
    eq(og.rent.map(x => [x.pid, x.q, x.m, x.allikas]), [['mark', 3, 5, 'margid'], ['mark', 2, 5, 'margid']]); eq(og.lisa.length, 1); ok(og.muutja === 'Toomas' && og.updated !== o.updated, 'muutja ja aeg');
    eq((await call('t', `pakkumised/${o.id}`, 'PUT', Object.assign({}, o, { nm: 'vana' }))).s, 409, 'avatud redaktor saab konflikti');
    r = await call('t', 'pakkumised/uus/margid', 'POST', { rows, m: 2, meta: { objekt: 'Tulika tn', klient: 'Nordecon AS' } });
    eq(r.s, 201); og = (await call('t', 'pakkumised/' + r.j.id)).j; eq([og.nm, og.kl, og.ku, og.rent.length, og.koostaja, og.staatus], ['Tulika tn', 'Nordecon AS', 2, 2, 'Toomas', 'mustand']);
    eq((await call('t', `pakkumised/${o.id}/margid`, 'POST', { rows: [] })).s, 400);
    eq((await call('t', 'pakkumised/../x/margid', 'POST', { rows })).s, 404);

    // 14: tehisaru – väljas → 400; sees → võlts-API
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page>>endobj\n' + 'x'.repeat(200)).toString('base64');
    eq((await call('m', 'margid/tehisaru', 'POST', { data: pdf, name: 's.pdf' })).s, 400, 'tehisaru välja lülitatud');
    eq((await call('a', 'seaded', 'PUT', { ai_key: 'sk-ant-test-key', ai_on: true })).s, 200);
    r = await call('m', 'margid/tehisaru', 'POST', { data: pdf, name: 's.pdf' });
    eq(r.s, 200); eq(r.j.rows.map(x => [x.code, x.count, x.allikas]), [['158', 2, 'tehisaru']]); eq(aiReq.messages[0].content[1].type, 'document');

    // 12: DWG
    r = await call('m', 'margid/plokid', 'POST', { data: Buffer.concat([Buffer.from('AC1032'), Buffer.alloc(300)]).toString('base64'), name: 'a.dwg' });
    eq(r.s, 400); ok(r.j.dwg && /2018/.test(r.j.versioon) && r.j.eelvaade === null && /DXF/.test(r.j.juhis), 'DWG info');

    // 21: reeglid
    eq((await call('t', 'tooajad/reeglid')).j.reeglid.maxVahetus, 16);
    eq((await call('t', 'tooajad/reeglid', 'PUT', { reeglid: { louna: true } })).s, 403, 'reegleid muudab admin');
    eq((await call('m', 'tooajad/reeglid')).s, 403, 'ilma tööaegade õiguseta');
    eq((await call('a', 'tooajad/reeglid', 'PUT', { reeglid: { louna: true, lounaMin: 30, lounaPeale: 6 } })).j.reeglid.louna, true);

    // 20: Telegram
    eq((await call('t', 'tooajad/telegram')).s, 403, 'Telegrami seaded admin');
    eq((await call('a', 'tooajad/telegram', 'PUT', { token: 'vale' })).s, 400);
    eq((await call('a', 'tooajad/telegram', 'PUT', { token: '123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-xx', on: true })).s, 400, 'Telegram ei tunne tokenit');
    queue = [upd(1, { text: '/objekt Viimsi', date: Date.UTC(2026, 11, 3, 5, 0) / 1000 }), upd(2, { text: 'Alustan', date: Date.UTC(2026, 11, 3, 5, 0) / 1000 }), upd(3, { text: 'Lõpetan', date: Date.UTC(2026, 11, 3, 15, 30) / 1000 }),
      upd(4, { text: 'Alustan', date: Date.UTC(2026, 11, 4, 5, 0) / 1000 }), upd(5, { text: 'Lõpetan', date: Date.UTC(2026, 11, 4, 9, 0) / 1000 })];
    r = await call('a', 'tooajad/telegram', 'PUT', { token: TOKEN, on: true, vastused: true });
    eq([r.s, r.j.on, r.j.bot && r.j.bot.username, r.j.hasToken], [200, true, 'rpe_test_bot', true]); ok(!JSON.stringify(r.j).includes(TOKEN), 'token ei tule tagasi');
    for (let i = 0; i < 60 && !(await call('a', 'tooajad/telegram')).j.chats.length; i++) await new Promise(x => setTimeout(x, 100));
    eq((await call('a', 'tooajad/telegram')).j.chats.map(c => c.nimi), ['Viimsi']);
    ok((await call('t', 'tooajad')).j.kuud.includes('2026-12'), 'kuu nimekirjas');
    let mon = (await call('t', 'tooajad/2026-12')).j;
    eq(mon.kirjed.map(e => [e.worker, e.date, e.start, e.end, e.hours, e.allikas, e.louna || 0]), [['Aadu Tamm', '2026-12-03', '07:00', '17:30', 10, 'telegram', 0.5], ['Aadu Tamm', '2026-12-04', '07:00', '11:00', 4, 'telegram', 0]], 'Telegrami vahetused kuu ülevaates, lõuna reegel');
    ok(sent.some(x => /Selle grupi objekt: Viimsi/.test(x.text)) && sent.some(x => /✓ 07:00 alustas/.test(x.text)), 'boti vastused');
    // WhatsAppi import samale päevale: topelt ei teki, Telegrami read jäävad
    const wa = Buffer.from('03.12.2026, 07:00 - Aadu Tamm: Alustan\n03.12.2026, 17:30 - Aadu Tamm: Lõpetan\n05.12.2026, 08:00 - Aadu Tamm: Alustan\n05.12.2026, 16:00 - Aadu Tamm: Lõpetan\n').toString('base64');
    eq((await call('t', 'tooajad/import', 'POST', { files: [{ name: 'WhatsApp Chat with Viimsi.txt', data: wa }] })).s, 200);
    mon = (await call('t', 'tooajad/2026-12')).j;
    eq(mon.kirjed.map(e => e.date + ' ' + (e.allikas || 'wa')).sort(), ['2026-12-03 telegram', '2026-12-04 telegram', '2026-12-05 wa'], 'ilma topeltita');
    // kasutaja kustutab Telegrami rea → ei tule tagasi; Excelis allika veerg
    const keep = mon.kirjed.filter(e => e.date !== '2026-12-04');
    eq((await call('t', 'tooajad/2026-12', 'PUT', { kirjed: keep, ver: mon.ver, tgSeq: mon.tgSeq })).s, 200);
    eq((await call('a', 'tooajad/telegram/sync', 'POST')).s, 200);
    mon = (await call('t', 'tooajad/2026-12')).j; eq(mon.kirjed.length, 2, 'kustutatud Telegrami rida ei taastunud');
    const xl = await fetch(B + 'tooajad/2026-12/xlsx', { headers: { cookie: jar.t } }); eq(xl.status, 200);
    const zip = require('../lib/zip'); const z = zip.readZip(Buffer.from(await xl.arrayBuffer())); const shared = [...z.entries()].map(([k, v]) => k.includes('sharedStrings') || k.includes('sheet') ? v.toString() : '').join('');
    ok(shared.includes('Allikas') && shared.includes('Telegram'), 'Excelis allikas');
    // objekti nime muutmine
    r = await call('a', 'tooajad/telegram/grupp', 'PUT', { id: '-100', nimi: 'Viimsi tee' }); eq(r.j.chats[0].nimi, 'Viimsi tee');
    eq((await call('a', 'tooajad/telegram', 'PUT', { on: false })).j.on, false);
    ok(!/uncaught|unhandled/i.test(stderr), 'serveris käsitlemata vigu pole: ' + stderr.slice(0, 300));
  } finally { srv.kill(); tgs.close(); ais.close(); }
}
