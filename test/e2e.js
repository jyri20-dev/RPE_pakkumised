'use strict';
// Läbiv test (end-to-end): kogu rakendus päris serverina ajutises andmekaustas, välisteenused võlts-serveritena
// (Telegram, Anthropic, GitHub, Nominatim/OSRM, IMAP, SMTP). Kontrollib funktsioonide koostööd:
// õigused igal uuel teel, päring → pakkumised → saatmine (versioon + õppimine) → hinnakirja muutus → taastamine,
// märgiloend → pakkumine (uus/olemasolev, 409), e-posti päringud → mustandid → kliendid → meeldetuletused,
// varukoopia (sisu, taastamine teise serverisse), salasõnad ei lähe ühegi GET-iga välja, Telegram + WhatsApp,
// samaaegsed muudatused, taaskäivitus ja serveri logi (käsitlemata vead).
// Käivita: node test/e2e.js
const assert = require('assert');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startApp, fakeSmtp, freePort, t, done } = require('./_w4abi');
const RC = require('../public/calc.js');
const { readZip } = require('../lib/zip');

const T = p => path.join(__dirname, p);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clone = v => JSON.parse(JSON.stringify(v));
const SECRETS = { ai: 'sk-ant-e2e-SALAJANE-AI-VOTI-1234567890', smtp: 'SmtpSalaParool-e2e-77', imap: 'ImapSalaParool-e2e-88', upd: 'github_pat_E2ESALAJANETOKEN1234567890', tg: '123456789:AAE2E_salajane_telegrami_token_abcdefXYZ' };

// ---------- võlts-välisteenused (üks HTTP server, tee järgi) ----------
function fakeServices() {
  const st = { tgQueue: [], tgSent: [], ai: [], geo: [], gh: 0 };
  const srv = http.createServer((q, s) => {
    let b = ''; q.on('data', d => { b += d; });
    q.on('end', () => {
      const out = (j, code = 200) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(j)); };
      const u = new URL(q.url, 'http://x');
      // Telegram
      const tg = /^\/tg\/bot([^/]+)\/(\w+)$/.exec(u.pathname);
      if (tg) {
        const body = b ? JSON.parse(b) : {};
        if (tg[1] !== SECRETS.tg) return out({ ok: false, error_code: 401, description: 'Unauthorized' }, 401);
        if (tg[2] === 'getMe') return out({ ok: true, result: { id: 1, is_bot: true, first_name: 'RPE', username: 'rpe_e2e_bot' } });
        if (tg[2] === 'sendMessage') { st.tgSent.push(body); return out({ ok: true, result: {} }); }
        if (tg[2] === 'deleteWebhook') return out({ ok: true, result: true });
        if (tg[2] === 'getUpdates') { const r = st.tgQueue.filter(x => x.update_id >= (body.offset || 0)); if (r.length) { st.tgQueue = st.tgQueue.filter(x => !r.includes(x)); return out({ ok: true, result: r }); } return setTimeout(() => out({ ok: true, result: [] }), 100); }
        return out({ ok: false, error_code: 404, description: 'Not Found' }, 404);
      }
      // Anthropic
      if (u.pathname === '/ai/v1/models') return out({ data: [{ id: 'claude-sonnet-test', display_name: 'Sonnet test', created_at: '2026-01-01' }] });
      if (u.pathname === '/ai/v1/messages') {
        const body = JSON.parse(b || '{}'); st.ai.push(body);
        const text = /skeemide lugeja/.test(body.system || '') ? '{"margid":[{"kood":"158","kogus":2},{"kood":"351","kogus":1,"markus":"30 km/h"}],"markus":""}' : '{"paringud":[]}';
        return out({ content: [{ type: 'text', text }], stop_reason: 'end_turn', model: body.model, usage: { input_tokens: 1, output_tokens: 1 } });
      }
      // GitHub
      if (/^\/gh\/repos\/[^/]+\/[^/]+\/releases\/latest$/.test(u.pathname)) { st.gh++; return out({ tag_name: 'v9.9.9', html_url: 'https://github.com/x/y/releases/tag/v9.9.9', name: 'v9.9.9', assets: [{ name: 'RPEPakkumised-9.9.9.spk', browser_download_url: 'https://example.invalid/x.spk', size: 1000 }] }); }
      // Nominatim / OSRM
      if (u.pathname === '/geo/search') {
        const qq = u.searchParams.get('q') || ''; st.geo.push(qq);
        if (/olematu/i.test(qq)) return out([]);
        let h = 0; for (const c of qq) h = (h * 31 + c.charCodeAt(0)) % 1000;
        return out([{ lat: String(58 + h / 1000), lon: String(25 + h / 1000), display_name: qq + ', Eesti' }]);
      }
      if (u.pathname.startsWith('/osrm/route/v1/driving/')) return out({ code: 'Ok', routes: [{ distance: 187400, duration: 8100 }] });
      out({ error: 'tundmatu ' + u.pathname }, 404);
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { st.port = srv.address().port; st.base = `http://127.0.0.1:${st.port}`; st.close = () => new Promise(z => { srv.close(() => z()); if (srv.closeAllConnections) srv.closeAllConnections(); }); r(st); }));
}
const tgUpd = (id, text, date, from = { id: 7, first_name: 'Aadu', last_name: 'Tamm' }) => ({ update_id: id, message: { message_id: id, date, chat: { id: -100, type: 'supergroup', title: 'Viimsi objekt' }, from, text } });

// ---------- võlts-IMAP (LOGIN, SELECT, UID SEARCH/FETCH/STORE) ----------
function fakeImap(user, pass) {
  const box = { msgs: [], next: 1 };
  const srv = net.createServer(sock => {
    let buf = '', authed = false;
    const w = s => sock.write(s);
    w('* OK [CAPABILITY IMAP4rev1] e2e IMAP\r\n');
    sock.on('error', () => {});
    sock.on('data', d => {
      buf += d.toString('latin1'); let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const m = /^(\S+) (?:(UID) )?(\S+) ?(.*)$/i.exec(line); if (!m) continue;
        const tag = m[1], cmd = (m[2] ? 'UID ' : '') + m[3].toUpperCase(), a = m[4] || '';
        const toks = [...a.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map(x => x[1] !== undefined ? x[1].replace(/\\(.)/g, '$1') : x[2]);
        const inSet = (set, uid) => set.split(',').some(p => { const [lo, hi] = p.split(':'); return uid >= +lo && uid <= (hi === undefined ? +lo : hi === '*' ? 1e9 : +hi); });
        if (cmd === 'CAPABILITY') w(`* CAPABILITY IMAP4rev1\r\n${tag} OK\r\n`);
        else if (cmd === 'LOGIN') { if (toks[0] === user && toks[1] === pass) { authed = true; w(`${tag} OK Logged in\r\n`); } else w(`${tag} NO [AUTHENTICATIONFAILED] bad\r\n`); }
        else if (!authed) w(`${tag} NO login first\r\n`);
        else if (cmd === 'SELECT') w(`* ${box.msgs.length} EXISTS\r\n* OK [UIDVALIDITY 42] ok\r\n${tag} OK [READ-WRITE] done\r\n`);
        else if (cmd === 'UID SEARCH') { const r = box.msgs.filter(x => /UNSEEN/i.test(a) ? !x.flags.has('\\Seen') : true).map(x => x.uid); w(`* SEARCH${r.length ? ' ' + r.join(' ') : ''}\r\n${tag} OK\r\n`); }
        else if (cmd === 'UID FETCH') {
          box.msgs.forEach((x, k) => {
            if (!inSet(toks[0], x.uid)) return;
            if (/BODY\.PEEK\[\]/i.test(a)) { w(`* ${k + 1} FETCH (UID ${x.uid} BODY[] {${x.raw.length}}\r\n`); sock.write(x.raw); w(')\r\n'); }
            else w(`* ${k + 1} FETCH (UID ${x.uid} RFC822.SIZE ${x.raw.length})\r\n`);
          });
          w(`${tag} OK\r\n`);
        } else if (cmd === 'UID STORE') { for (const x of box.msgs) if (inSet(toks[0], x.uid)) x.flags.add('\\Seen'); w(`${tag} OK\r\n`); }
        else if (cmd === 'LOGOUT') { w(`* BYE\r\n${tag} OK\r\n`); sock.end(); }
        else w(`${tag} BAD unknown\r\n`);
      }
    });
  });
  box.add = raw => { box.msgs.push({ uid: box.next++, raw: Buffer.from(raw), flags: new Set() }); };
  return new Promise(r => srv.listen(0, '127.0.0.1', () => { box.port = srv.address().port; box.close = () => new Promise(z => { srv.close(() => z()); setTimeout(z, 200); }); r(box); }));
}

// ---------- serveri kõik GET JSON vastused (salasõnade kontroll) ----------
const GETS = [];
function wrap(app) {
  const orig = app.call;
  app.call = async (p, method = 'GET', body, ck) => {
    const r = await orig(p, method, body, ck);
    if (method === 'GET' && r.data && typeof r.data === 'object') GETS.push({ p, text: JSON.stringify(r.data) });
    if (method !== 'GET' && r.data && typeof r.data === 'object') GETS.push({ p: method + ' ' + p, text: JSON.stringify(r.data) });
    return r;
  };
  return app;
}
const BAD_LOG = /unhandledRejection|uncaughtException|ERR_HTTP_HEADERS_SENT|headers already sent|Cannot set headers|TypeError|ReferenceError/i;

(async () => {
  const svc = await fakeServices();
  const smtp = await fakeSmtp();
  const im = await fakeImap('paringud@rpe.ee', SECRETS.imap);
  const ENV = { RPE_AJASTAJA_MS: '0', TELEGRAM_API_BASE: svc.base + '/tg', RPE_AI_BASE: svc.base + '/ai', RPE_GITHUB_API: svc.base + '/gh', RPE_NOMINATIM_URL: svc.base + '/geo/search', RPE_OSRM_URL: svc.base + '/osrm/route/v1/driving/' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-e2e-'));
  const bkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpe-e2e-bk-'));
  let app = wrap(await startApp({ dir, env: ENV }));
  const logs = [app.out];
  const ck = {}; // kasutaja → küpsis
  const as = who => (p, m, b) => app.call(p, m, b, ck[who]);
  const A = (p, m, b) => app.call(p, m, b);
  let PRICES = null, SET = null;

  try {
    // ===================== 1. kasutajad ja õigused =====================
    await t('admin + kasutajad eri õigustega', async () => {
      const mk = async (nimi, email, oigused, roll = 'kasutaja') => { const r = await A('kasutajad', 'POST', { nimi, email, roll, password: 'parool123', oigused }); assert.strictEqual(r.status, 201, JSON.stringify(r.data)); ck[nimi] = await app.login(email, 'parool123'); assert.ok(ck[nimi]); };
      await mk('Mari', 'mari@rpe.ee', ['margid']);                          // ainult märgid
      await mk('Toomas', 'toomas@rpe.ee', ['pakkumised', 'margid', 'tooajad']);
      await mk('Liis', 'liis@rpe.ee', ['pakkumised']);                      // pakkumised ilma märkideta
      await mk('Peeter', 'peeter@rpe.ee', ['logi']);                        // mitte midagi muud
      PRICES = (await A('hinnakiri')).data; SET = (await A('seaded')).data;
      assert.ok(Array.isArray(PRICES) && PRICES.length > 5);
    });

    let anyOffer = null;
    await t('iga uus tee kontrollib õigusi (tavakasutaja / admin / sisselogimata)', async () => {
      anyOffer = (await A('pakkumised', 'POST', Object.assign(RC.blankOffer(SET), { nm: 'Õiguste test', kl: 'Õigus OÜ' }))).data;
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page>>endobj\n' + 'x'.repeat(200)).toString('base64');
      // [tee, meetod, keha, kellel on õigus (403 teistele)]
      const R = [
        ['kliendid', 'GET', undefined, ['Toomas', 'Liis']],
        ['kliendid/leia?nimi=x', 'GET', undefined, ['Toomas', 'Liis']],
        ['statistika', 'GET', undefined, ['Toomas', 'Liis']],
        ['kaugus?nm=Tartu', 'GET', undefined, ['Toomas', 'Liis']],
        ['opitud', 'GET', undefined, ['Toomas', 'Liis']],
        ['tagasiside', 'POST', { text: '' }, ['Toomas', 'Liis'], 400],
        ['tagasiside', 'GET', undefined, []],
        ['tagasiside/zip', 'GET', undefined, []],
        ['automaatika', 'GET', undefined, []],
        ['teavitused/eelvaade', 'GET', undefined, []],
        ['epost/kiri/20261207000000-abcdef.eml', 'GET', undefined, ['Toomas', 'Liis'], 404],
        ['eml', 'POST', { name: 'a.eml', data: '' }, ['Toomas', 'Liis'], 400],
        ['epost/kontrolli', 'POST', {}, []],
        ['tooajad/reeglid', 'GET', undefined, ['Toomas']],
        ['tooajad/reeglid', 'PUT', { reeglid: {} }, []],
        ['tooajad/telegram', 'GET', undefined, []],
        ['tooajad', 'GET', undefined, ['Toomas']],
        ['margid/tehisaru', 'POST', { data: pdf, name: 's.pdf' }, ['Mari', 'Toomas'], 400],
        ['pakkumised/' + anyOffer.id + '/margid', 'POST', { rows: [] }, ['Toomas'], 400],
        ['pakkumised/uus/margid', 'POST', { rows: [] }, ['Toomas'], 400],
        ['pakkumised/' + anyOffer.id + '/versioonid', 'GET', undefined, ['Toomas', 'Liis']],
        ['varukoopia', 'GET', undefined, []],
        ['varukoopia/kohe', 'POST', {}, []],
        ['varukoopia/taasta', 'POST', { data: '' }, []],
        ['uuendus/kontrolli', 'POST', {}, []],
        ['haldus', 'GET', undefined, []],
        ['logi/tegevused', 'GET', undefined, []],
        ['logi/server', 'GET', undefined, []],
        ['hinnakiri', 'PUT', [], [], 'ainult-keeld'],
        ['pakkumised', 'GET', undefined, ['Toomas', 'Liis']],
        ['parsi', 'POST', { text: 'x' }, ['Toomas', 'Liis']],
        ['kasutajad', 'GET', undefined, []],
        ['ai-mudelid', 'GET', undefined, []],
      ];
      const bad = [];
      for (const [p, m, b, ok, okCode] of R) {
        for (const who of ['Mari', 'Toomas', 'Liis', 'Peeter']) {
          const r = await app.call(p, m, b, ck[who]);
          const allowed = ok.includes(who);
          if (allowed ? r.status === 403 || r.status === 401 : r.status !== 403) bad.push(`${who} ${m} ${p} → ${r.status} (oodati ${allowed ? (okCode || '200') : 403})`);
          if (allowed && okCode && okCode !== 'ainult-keeld' && r.status !== okCode && r.status !== 200 && r.status !== 201) bad.push(`${who} ${m} ${p} → ${r.status} (oodati ${okCode})`);
        }
        const anon = await app.call(p, m, b, '');
        if (anon.status !== 401) bad.push(`sisselogimata ${m} ${p} → ${anon.status}`);
        if (okCode === 'ainult-keeld') continue; // admini päring muudaks andmeid (tühi hinnakiri)
        const adm = await A(p, m, b);
        if (adm.status === 403 || adm.status === 401) bad.push(`admin ${m} ${p} → ${adm.status}`);
      }
      assert.deepStrictEqual(bad, []);
    });

    // ===================== 2. päring → pakkumised → saatmine → versioonid/õppimine =====================
    let P = null, offers = [];
    await t('POST /api/parsi (näidiskiri + kululoend) → kaks pakkumist nagu brauser teeb', async () => {
      const xl = fs.readFileSync(T('kululoend/v1_kood_rgb.xlsx')).toString('base64');
      const r = await as('Liis')('parsi', 'POST', { text: fs.readFileSync(T('naidis-kiri.txt'), 'utf8'), files: [{ name: 'Kulli 318466 kululoend.xlsx', data: xl }] });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data).slice(0, 300)); P = r.data;
      assert.strictEqual(P.groups.length, 2); assert.ok(P.logId);
      const kf = P.files.find(f => f.kind === 'kululoend'); assert.ok(kf && kf.fileId, 'kululoend loetud');
      const learned = (await as('Liis')('opitud')).data;
      for (let i = 0; i < P.groups.length; i++) {
        const o = RC.buildOffer(P.groups[i], P.files.filter(f => f.kind !== 'muu' && f.guess === i), 'kiri', { prices: PRICES, set: SET, today: '2026-12-07', logId: P.logId, learned });
        const c = await as('Liis')('pakkumised', 'POST', o); assert.strictEqual(c.status, 201); offers.push(c.data);
      }
      const list = (await as('Liis')('pakkumised')).data;
      for (const o of offers) { const x = list.find(y => y.id === o.id); assert.ok(x, 'nimekirjas'); assert.strictEqual(x.summa, o.summa); assert.strictEqual(x.koostaja, 'Liis'); }
      const kulli = offers.find(o => o.rh === '318466'); assert.ok(kulli.xlsx, 'kululoend pakkumises'); assert.ok(kulli.soovitus, 'soovitus õppimiseks');
    });

    let kulli = null, sentSum = 0, sentTs = '';
    await t('variandid ja etapid → saatmine teeb versiooni ja õppimise kirje; hinnakirja muutus saadetut ei muuda', async () => {
      kulli = (await as('Liis')('pakkumised/' + offers.find(o => o.rh === '318466').id)).data;
      kulli.km = 150; kulli.hk = 2;  // parandus (õppimiseks)
      kulli.variandid = [{ nimi: 'Foorid', la: 'Ajutised foorid', on: true, rent: RC.suggestRent('Ajutised foorid', kulli.ku, 0, PRICES), hk: 4 }];
      kulli.etapid = [{ nimi: 'I etapp', kestus_kuud: 2, sulgemine: true }, { nimi: 'II etapp', kestus_kuud: 3, sulgemine: false }];
      kulli.summa = RC.calc(kulli, PRICES).tot;
      let r = await as('Liis')('pakkumised/' + kulli.id, 'PUT', kulli); assert.strictEqual(r.status, 200); kulli = r.data;
      assert.strictEqual(kulli.snap, undefined, 'mustandil hinnakirja koopiat pole');
      kulli.staatus = 'saadetud'; sentSum = kulli.summa = RC.calc(kulli, PRICES).tot;
      r = await as('Liis')('pakkumised/' + kulli.id, 'PUT', kulli); assert.strictEqual(r.status, 200); kulli = r.data;
      assert.ok(kulli.snap && kulli.snap.ts && Array.isArray(kulli.snap.hinnad) && kulli.snap.hinnad.length > 5, 'saatmisel hinnakirja koopia ' + JSON.stringify(kulli.snap).slice(0, 200)); sentTs = kulli.snap.ts;
      const vl = (await as('Liis')('pakkumised/' + kulli.id + '/versioonid')).data; assert.strictEqual(vl.length, 1); assert.strictEqual(vl[0].pohjus, 'saadetud'); assert.strictEqual(vl[0].kokku, sentSum);
      const v = (await as('Liis')(`pakkumised/${kulli.id}/versioonid/${vl[0].ts}`)).data;
      assert.strictEqual(v.pakkumine.variandid.length, 1); assert.strictEqual(v.pakkumine.etapid.length, 2); assert.ok(/Variandid/.test(v.kiri_html) && /2 etapis/.test(v.kiri_html), 'kaaskirjas variandid ja etapid');
      // brauser: õppimise kirje
      r = await as('Liis')('opitud/' + kulli.id, 'POST', {}); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.salvestatud, true); assert.ok(r.data.muudatusi >= 1);
      const op = JSON.parse(fs.readFileSync(path.join(dir, 'opitud.json'), 'utf8')); assert.ok(op.pakkumised[kulli.id]);
      // hinnakirja muutus
      const p2 = clone(PRICES); for (const p of p2) if (p.id === 'mark' || p.id === 'too') p.p = num(p.p) + 10;
      assert.strictEqual((await A('hinnakiri', 'PUT', p2)).status, 200);
      const again = (await as('Liis')('pakkumised/' + kulli.id)).data;
      assert.deepStrictEqual(again.snap.hinnad, PRICES, 'saatmise hetke hinnad alles');
      assert.strictEqual(RC.calc(again, again.snap.hinnad).tot, sentSum, 'saadetud summa ei muutu');
      assert.notStrictEqual(RC.calc(again, p2).tot, sentSum, 'uue hinnakirjaga oleks teine summa');
      PRICES = p2;
    });
    function num(v) { return RC.num(v); }

    await t('versiooni taastamine: variandid/etapid tagasi, nimekiri uueneb kohe, eelmine seis versiooniks', async () => {
      let o = (await as('Liis')('pakkumised/' + kulli.id)).data;
      o.variandid = []; delete o.etapid; o.nm = 'Muudetud nimi'; o.summa = 1;
      let r = await as('Liis')('pakkumised/' + kulli.id, 'PUT', o); assert.strictEqual(r.status, 200);
      assert.strictEqual((await as('Liis')('pakkumised')).data.find(x => x.id === kulli.id).nm, 'Muudetud nimi');
      r = await as('Liis')(`pakkumised/${kulli.id}/versioonid/${sentTs}/taasta`, 'POST', {}); assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.variandid.length, 1); assert.strictEqual(r.data.etapid.length, 2); assert.strictEqual(r.data.snap.ts, sentTs);
      const li = (await as('Liis')('pakkumised')).data.find(x => x.id === kulli.id);
      assert.strictEqual(li.nm, kulli.nm, 'nimekiri näitab taastatud nime'); assert.strictEqual(li.summa, sentSum, 'nimekiri näitab taastatud summat');
      assert.strictEqual((await as('Liis')('pakkumised/' + kulli.id + '/versioonid')).data.length, 2);
      kulli = r.data;
    });

    await t('koopia ei päri hinnakirja koopiat ega e-posti märki', async () => {
      const d = clone(kulli); delete d.id; delete d.nr; d.staatus = 'mustand'; d.nm += ' (koopia)';
      const r = await as('Liis')('pakkumised', 'POST', d); assert.strictEqual(r.status, 201);
      assert.strictEqual(r.data.snap, undefined); assert.strictEqual(r.data.snapLive, undefined);
      assert.strictEqual((await as('Liis')('pakkumised/' + r.data.id + '/versioonid')).data.length, 0);
      assert.notStrictEqual(r.data.nr, kulli.nr);
    });

    await t('õppimine: sama parandus kaks korda → uus pakkumine kohandatakse', async () => {
      // teine pakkumine (Uru) sama parandusega ja saatmine
      let uru = (await as('Liis')('pakkumised/' + offers.find(o => o.rh === '318356').id)).data;
      const kulliRec = JSON.parse(fs.readFileSync(path.join(dir, 'opitud.json'), 'utf8')).pakkumised[kulli.id];
      assert.ok(kulliRec.v.some(c => c.f === 'hk' && c.to === 2));
      // kolmas pakkumine sama lahendusega kui Kulli: kasuta Kulli soovitust
      const g = clone(P.groups.find(x => x.rh === '318466')); g.rh = '999001';
      const learned0 = (await as('Liis')('opitud')).data;
      const o3 = RC.buildOffer(g, [], 'kiri', { prices: PRICES, set: SET, today: '2026-12-07', learned: learned0 });
      let c = (await as('Liis')('pakkumised', 'POST', o3)).data; c.hk = 2; c.staatus = 'saadetud';
      assert.strictEqual((await as('Liis')('pakkumised/' + c.id, 'PUT', c)).status, 200);
      assert.strictEqual((await as('Liis')('opitud/' + c.id, 'POST', {})).data.salvestatud, true);
      const learned = (await as('Liis')('opitud')).data;
      const rule = learned.reeglid.find(r => r.f === 'hk' && r.to === 2 && r.la === kulli.soovitus.la);
      assert.ok(rule, 'reegel tekkis: ' + JSON.stringify(learned.reeglid));
      const o4 = RC.buildOffer(Object.assign(clone(g), { rh: '999002' }), [], 'kiri', { prices: PRICES, set: SET, today: '2026-12-07', learned });
      assert.strictEqual(o4.hk, 2); assert.ok(o4.kohandused && o4.kohandused.some(k => k.f === 'hk'));
      RC.undoLearned(o4, o4.kohandused.findIndex(k => k.f === 'hk')); assert.notStrictEqual(o4.hk, 2, 'tagasivõtmine');
      uru = null;
    });

    // ===================== 3. märgiloend → pakkumine =====================
    let sgOffer = null;
    await t('märgiloend → uus pakkumine ja olemasolev; nimekiri kohe; avatud redaktor saab 409', async () => {
      const rows = [{ code: '158', name: 'Teetööd', count: 3, use: true }, { code: '684', name: 'Tõkestustahvel', count: 2, use: true }, { code: '351', variant: '30', name: 'Kiiruspiirang', count: 2, use: true }];
      assert.strictEqual((await as('Liis')('pakkumised/uus/margid', 'POST', { rows })).status, 403, 'Liisil pole märgiloendi õigust');
      let r = await as('Toomas')('pakkumised/uus/margid', 'POST', { rows, m: 2, meta: { objekt: 'Tulika tn', klient: 'Märgi Klient OÜ' } });
      assert.strictEqual(r.status, 201, JSON.stringify(r.data)); sgOffer = r.data;
      const li = (await as('Toomas')('pakkumised')).data.find(x => x.id === sgOffer.id);
      assert.ok(li, 'uus pakkumine nimekirjas kohe'); assert.ok(li.summa > 0, 'summa arvutatud'); assert.strictEqual(li.kl, 'Märgi Klient OÜ');
      // olemasolev pakkumine, mille redaktor on lahti
      const open = (await as('Toomas')('pakkumised/' + offers.find(o => o.rh === '318356').id)).data;
      r = await as('Toomas')(`pakkumised/${open.id}/margid`, 'POST', { rows, lisad: [] }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      const after = (await as('Toomas')('pakkumised/' + open.id)).data;
      assert.ok(after.rent.filter(x => x.allikas === 'margid').length === 3);
      const li2 = (await as('Toomas')('pakkumised')).data.find(x => x.id === open.id);
      assert.strictEqual(li2.summa, after.summa); assert.strictEqual(li2.updated, after.updated);
      const stale = Object.assign(clone(open), { nm: 'vana redaktor' });
      assert.strictEqual((await as('Toomas')('pakkumised/' + open.id, 'PUT', stale)).status, 409, 'vana redaktor → konflikt');
      // uuesti lisamine asendab
      r = await as('Toomas')(`pakkumised/${open.id}/margid`, 'POST', { rows: rows.slice(0, 1) }); assert.strictEqual(r.status, 200);
      assert.strictEqual((await as('Toomas')('pakkumised/' + open.id)).data.rent.filter(x => x.allikas === 'margid').length, 1);
    });

    await t('märgiloendi read ei lähe õppimisse parandusena', async () => {
      const open = (await as('Toomas')('pakkumised/' + offers.find(o => o.rh === '318356').id)).data;
      open.staatus = 'saadetud';
      let r = await as('Toomas')('pakkumised/' + open.id, 'PUT', open); assert.strictEqual(r.status, 200);
      r = await as('Toomas')('opitud/' + open.id, 'POST', {}); assert.strictEqual(r.status, 200);
      const rec = JSON.parse(fs.readFileSync(path.join(dir, 'opitud.json'), 'utf8')).pakkumised[open.id];
      const markCh = rec.v.filter(c => c.f === 'rent' && JSON.stringify(c.from) !== JSON.stringify(c.to));
      assert.deepStrictEqual(markCh, [], 'märgiloendist lisatud read pole kasutaja parandus: ' + JSON.stringify(markCh));
    });

    await t('märgid saadetud pakkumisse: summa saatmise hetke hindadega', async () => {
      const o = (await as('Liis')('pakkumised/' + kulli.id)).data; assert.ok(o.snap && !o.snapLive);
      const r = await as('Toomas')(`pakkumised/${kulli.id}/margid`, 'POST', { rows: [{ code: '158', count: 1, use: true }] }); assert.strictEqual(r.status, 200);
      const o2 = (await as('Liis')('pakkumised/' + kulli.id)).data;
      assert.strictEqual(o2.summa, RC.calc(o2, o2.snap.hinnad).tot, 'summa saatmise hindadega (mitte praeguse hinnakirjaga)');
    });

    await t('märgid tehisaruga (võlts-Anthropic) ja tehisaru seadistus', async () => {
      let r = await A('ai-seadista', 'POST', { key: SECRETS.ai }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Page>>endobj\n' + 'x'.repeat(200)).toString('base64');
      r = await as('Mari')('margid/tehisaru', 'POST', { data: pdf, name: 's.pdf' }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      assert.deepStrictEqual(r.data.rows.map(x => [x.code, x.count, x.allikas]), [['158', 2, 'tehisaru'], ['351', 1, 'tehisaru']]);
      // /api/parsi tehisaruga ei kuku (võlts-vastus tühi)
      r = await as('Liis')('parsi', 'POST', { text: fs.readFileSync(T('naidis-kiri.txt'), 'utf8') }); assert.strictEqual(r.status, 200); assert.strictEqual(r.data.ai.kasutatud, true);
      assert.ok(svc.ai.some(x => !/skeemide lugeja/.test(x.system || '')), 'parsi läks võlts-tehisarule (RPE_AI_BASE)');
      assert.strictEqual((await A('seaded', 'PUT', { ai_on: false })).status, 200);
    });

    // ===================== 4. kaugus, kliendid, statistika, tagasiside =====================
    await t('kaugus (võlts-Nominatim/OSRM), kliendid ja statistika', async () => {
      let r = await as('Liis')('kaugus?nm=' + encodeURIComponent('Riigimaantee 24180 Veelikse – Vana-Kariste km 7,193 asuv Kulli (664) silla ümberehitus'));
      assert.strictEqual(r.data.km, 187, JSON.stringify(r.data)); assert.ok(/OSRM/.test(r.data.kuidas));
      r = await as('Liis')('kaugus?nm=olematu'); assert.ok(r.data.viga, 'leidmata → viga');
      const kl = (await as('Liis')('kliendid')).data; const inf = kl.kliendid.find(c => /INF Infra/i.test(c.nimi));
      assert.ok(inf, 'klient pakkumistest'); assert.ok(inf.pakkumisi >= 2); assert.ok(inf.ki, 'kontaktisik');
      r = await as('Liis')('kliendid/leia?nimi=' + encodeURIComponent('INF INFRA OÜ')); assert.strictEqual(r.data.klient.id, inf.id, 'teine kirjapilt leiab sama kliendi');
      r = await as('Liis')('kliendid/' + inf.id, 'PUT', { tel: '5555 1234', regkood: '12345678' }); assert.strictEqual(r.status, 200);
      const st = (await as('Liis')('statistika')).data; assert.ok(st.kokku.pakkumisi >= 4); assert.ok(st.kokku.saadetud >= 1);
      assert.strictEqual((await as('Liis')('kliendid/' + inf.id, 'DELETE')).status, 403, 'kustutab admin');
      assert.strictEqual((await A('kliendid/' + inf.id, 'DELETE')).status, 409, 'pakkumistega klienti ei kustutata');
    });

    await t('tagasiside redaktorist (pakkumise kiri ja logi), admin näeb ja laadib alla', async () => {
      const r = await as('Liis')('tagasiside', 'POST', { kus: 'redaktor', offerId: kulli.id, anon: true, groups: [{ rh: kulli.rh, nm: kulli.nm, kl: kulli.kl, ki: kulli.ki, la: kulli.la }] });
      assert.strictEqual(r.status, 201, JSON.stringify(r.data));
      const l = (await A('tagasiside')).data; assert.strictEqual(l.length, 1); assert.ok(l[0].anonuumne);
      const z = await app.raw('tagasiside/zip'); assert.strictEqual(z.status, 200);
      const zz = readZip(Buffer.from(await z.arrayBuffer())); assert.ok([...zz.keys()].some(k => /case\.json$/.test(k)));
    });

    // ===================== 5. e-posti päringud → mustandid → kliendid → meeldetuletused =====================
    await t('e-post (võlts-IMAP) → mustandid märgiga, kliendibaas, meeldetuletus (võlts-SMTP)', async () => {
      // õpitud reegel lahendusele „Sulgemine ja ümbersõit“: paigalduse tunnid parandatud kaks korda
      for (const rh of ['777001', '777002']) {
        const o = RC.buildOffer({ rh, nm: 'Sulgemine ' + rh, la: 'Sulgemine ja ümbersõit', kl: 'Kolmas Klient AS' }, [], 'kiri', { prices: PRICES, set: SET, today: '2026-12-07' });
        const c = (await as('Liis')('pakkumised', 'POST', o)).data; c.ph = o.ph + 3; c.staatus = 'saadetud';
        assert.strictEqual((await as('Liis')('pakkumised/' + c.id, 'PUT', c)).status, 200);
        assert.strictEqual((await as('Liis')('opitud/' + c.id, 'POST', {})).data.salvestatud, true);
      }
      im.add(fs.readFileSync(T('mime/outlook-multipart.eml')));
      im.add(fs.readFileSync(T('mime/win1257.eml')));
      let r = await A('automaatika', 'PUT', { imap_on: true, imap_host: '127.0.0.1', imap_port: String(im.port), imap_secure: 'none', imap_user: 'paringud@rpe.ee', imap_pass: SECRETS.imap, imap_intervall: 60 });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      const before = (await A('pakkumised')).data.length;
      r = await A('epost/kontrolli', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.uusi, 2, JSON.stringify(r.data));
      const list = (await as('Liis')('pakkumised')).data; assert.strictEqual(list.length, before + r.data.pakkumisi);
      const em = list.filter(o => o.koostaja === 'E-post'); assert.ok(em.length >= 2); assert.ok(em.every(o => o.uusEpost === true), 'märk „Uus e-postist“');
      const kl = (await as('Liis')('kliendid')).data.kliendid; assert.ok(kl.some(c => /Nordecon/i.test(c.nimi)), 'e-posti klient kliendibaasis');
      // e-posti mustand saab ka õpitud kohandused (kui reegel sobib) – vähemalt peab olema soovitus
      const eo = (await A('pakkumised/' + em[0].id)).data; assert.ok(eo.soovitus, 'e-posti mustandil on soovitus (õppimine)'); assert.ok(eo.epost && eo.epost.fail);
      const ek = (await A('pakkumised/' + list.find(o => o.koostaja === 'E-post' && o.rh === '318466').id)).data;
      assert.strictEqual(ek.la, 'Sulgemine ja ümbersõit');
      assert.ok(ek.kohandused && ek.kohandused.some(k => k.f === 'ph') && ek.ph === ek.soovitus.ph + 3, 'e-posti mustand kohandatakse õpitud reeglitega: ' + JSON.stringify(ek.kohandused));
      // meeldetuletused
      r = await A('seaded', 'PUT', { smtp_host: '127.0.0.1', smtp_port: smtp.port, smtp_secure: 'none', smtp_from: 'rpe@rpe.ee', smtp_user: 'rpe@rpe.ee', smtp_pass: SECRETS.smtp, app_url: 'http://nas.local:8573' }); assert.strictEqual(r.status, 200);
      r = await A('automaatika', 'PUT', { tv_on: true, tv_paevi: 30, tv_kellele: 'koostaja' }); assert.strictEqual(r.status, 200);
      r = await A('teavitused/eelvaade'); assert.ok(r.data.pakkumisi >= 2, JSON.stringify(r.data));
      r = await A('teavitused/saada', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      const adm = smtp.mails.find(m => m.to[0] === 'admin@rpe.ee'); assert.ok(adm, 'admin sai kirja (koostaja „E-post“ → adminid)');
      assert.ok(em.some(o => smtp.textOf(adm).includes(o.nr)), 'e-posti mustand meeldetuletuses');
      const liis = smtp.mails.find(m => m.to[0] === 'liis@rpe.ee'); assert.ok(liis && /RPE-/.test(smtp.textOf(liis)), 'koostaja Liis sai oma pakkumised');
    });

    // ===================== 6. Telegram + WhatsApp + reeglid =====================
    await t('Telegram (võlts-API) → kuu ülevaade allikaga; WhatsAppi import ei dubleeri; reeglite muutus sünkroonib', async () => {
      const d = (h, m, day = 3) => Date.UTC(2026, 11, day, h - 2, m) / 1000; // Tallinna aeg (UTC+2)
      svc.tgQueue.push(tgUpd(1, '/objekt Viimsi', d(7, 0)), tgUpd(2, 'Alustan', d(7, 0)), tgUpd(3, 'Lõpetan', d(17, 30)), tgUpd(4, 'Alustan', d(8, 0, 4)), tgUpd(5, 'Lõpetan', d(12, 0, 4)));
      let r = await A('tooajad/telegram', 'PUT', { token: SECRETS.tg, on: true });
      assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.strictEqual(r.data.bot.username, 'rpe_e2e_bot');
      for (let i = 0; i < 80 && !((await A('tooajad/telegram')).data.chats || []).some(c => c.sonumeid >= 4); i++) await sleep(100);
      let mon = (await as('Toomas')('tooajad/2026-12')).data;
      assert.deepStrictEqual(mon.kirjed.map(e => [e.worker, e.date, e.start, e.end, e.allikas]), [['Aadu Tamm', '2026-12-03', '07:00', '17:30', 'telegram'], ['Aadu Tamm', '2026-12-04', '08:00', '12:00', 'telegram']]);
      const h0 = mon.kirjed[0].hours;
      const wa = Buffer.from('03.12.2026, 07:00 - Aadu Tamm: Alustan\n03.12.2026, 17:30 - Aadu Tamm: Lõpetan\n05.12.2026, 08:00 - Aadu Tamm: Alustan\n05.12.2026, 16:00 - Aadu Tamm: Lõpetan\n').toString('base64');
      assert.strictEqual((await as('Toomas')('tooajad/import', 'POST', {})).status,403, 'Tööaja muutmine on administraatori õigus');
      r = await A('tooajad/import', 'POST', { files: [{ name: 'WhatsApp Chat with Viimsi.txt', data: wa }] }); assert.strictEqual(r.status, 200);
      r = await A('tooajad/import', 'POST', { files: [{ name: 'WhatsApp Chat with Viimsi.txt', data: wa }] }); assert.strictEqual(r.status, 200, 'sama faili teine import');
      mon = (await as('Toomas')('tooajad/2026-12')).data;
      assert.deepStrictEqual(mon.kirjed.map(e => e.date + ' ' + (e.allikas || 'wa')).sort(), ['2026-12-03 telegram', '2026-12-04 telegram', '2026-12-05 wa'], 'topelt pole');
      r = await A('tooajad/reeglid', 'PUT', { reeglid: { louna: true, lounaMin: 30, lounaPeale: 6 } }); assert.strictEqual(r.status, 200);
      assert.ok(r.data.uuendatud.includes('2026-12'), 'reeglite muutus sünkroonis kuu');
      mon = (await as('Toomas')('tooajad/2026-12')).data;
      const e3 = mon.kirjed.find(e => e.date === '2026-12-03'); assert.strictEqual(e3.hours, h0 - 0.5, 'lõuna maha'); assert.strictEqual(e3.louna, 0.5);
      // kuu salvestus brauserist (ver + tgSeq) ja uus Telegrami sõnum vahepeal
      svc.tgQueue.push(tgUpd(6, 'Alustan', d(9, 0, 6)), tgUpd(7, 'Lõpetan', d(15, 0, 6)));
      for (let i = 0; i < 50 && svc.tgQueue.length; i++) await sleep(100);
      await sleep(300);
      assert.strictEqual((await as('Toomas')('tooajad/2026-12', 'PUT', {})).status,403, 'Tööaja muutmine on administraatori õigus');
      r = await A('tooajad/2026-12', 'PUT', { kirjed: mon.kirjed, ver: mon.ver, tgSeq: mon.tgSeq }); assert.strictEqual(r.status, 200);
      assert.strictEqual((await A('tooajad/telegram/sync', 'POST', {})).status, 200);
      mon = (await as('Toomas')('tooajad/2026-12')).data;
      assert.ok(mon.kirjed.some(e => e.date === '2026-12-06' && e.allikas === 'telegram'), 'vahepeal tulnud Telegrami vahetus jäi alles');
      // Excel kohe pärast uut sõnumit (enne kuu avamist): Telegrami vahetus on sees
      svc.tgQueue.push(tgUpd(8, 'Alustan', d(7, 30, 8)), tgUpd(9, 'Lõpetan', d(16, 0, 8)));
      for (let i = 0; i < 50 && svc.tgQueue.length; i++) await sleep(100);
      await sleep(400);
      const xl = await app.raw('tooajad/2026-12/xlsx', 'GET', undefined, ck.Toomas); assert.strictEqual(xl.status, 200);
      const xz = readZip(Buffer.from(await xl.arrayBuffer())); const xs = [...xz.entries()].map(([k, v]) => /sheet|shared/.test(k) ? v.toString() : '').join('');
      assert.ok(xs.includes('08.12.2026') && xs.includes('Telegram'), 'Excelis värske Telegrami vahetus');
    });

    // ===================== 7. samaaegsus, kustutamine/taastamine =====================
    await t('kaks kiiret PUT-i samast seisust: üks õnnestub, teine 409; indeks järjepidev', async () => {
      const o = (await as('Liis')('pakkumised/' + sgOffer.id)).data;
      const [a, b] = await Promise.all([as('Liis')('pakkumised/' + o.id, 'PUT', Object.assign(clone(o), { nm: 'A' })), as('Toomas')('pakkumised/' + o.id, 'PUT', Object.assign(clone(o), { nm: 'B' }))]);
      assert.deepStrictEqual([a.status, b.status].sort(), [200, 409]);
      const win = a.status === 200 ? 'A' : 'B';
      assert.strictEqual((await A('pakkumised/' + o.id)).data.nm, win); assert.strictEqual((await A('pakkumised')).data.find(x => x.id === o.id).nm, win);
    });
    await t('kustutamine ja taastamine: nimekiri, number ja kustutatud nimekiri', async () => {
      const n0 = (await A('pakkumised')).data.length;
      assert.strictEqual((await as('Liis')('pakkumised/' + sgOffer.id, 'DELETE')).status, 200);
      assert.strictEqual((await A('pakkumised')).data.length, n0 - 1);
      const tr = (await as('Liis')('kustutatud')).data; const f = tr.find(x => x.id === sgOffer.id); assert.ok(f);
      const nNew = (await A('pakkumised', 'POST', RC.blankOffer(SET))).data; assert.ok(nNew.nr > sgOffer.nr, 'kustutatu numbrit ei kasutata uuesti');
      assert.strictEqual((await as('Liis')('kustutatud/' + f.fail, 'POST', {})).status, 200);
      const l = (await A('pakkumised')).data; assert.strictEqual(l.length, n0 + 1); assert.ok(l.some(x => x.id === sgOffer.id));
      assert.strictEqual((await as('Liis')('kustutatud/' + f.fail, 'POST', {})).status, 404);
    });

    // ===================== 8. varukoopia, uuendused =====================
    let zipBuf = null;
    await t('varukoopia: sisu (kõigi funktsioonide failid), automaatne kausta, uuenduste kontroll', async () => {
      const del = (await A('pakkumised', 'POST', Object.assign(RC.blankOffer(SET), { nm: 'Kustutamiseks' }))).data;
      assert.strictEqual((await A('pakkumised/' + del.id, 'DELETE')).status, 200);
      let r = await A('automaatika', 'PUT', { bk_on: true, bk_kaust: bkDir, bk_hoia: 3, upd_on: true, upd_token: SECRETS.upd }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
      r = await A('varukoopia/kohe', 'POST', {}); assert.strictEqual(r.status, 200, JSON.stringify(r.data)); assert.ok(fs.readdirSync(bkDir).some(f => /\.zip$/.test(f)));
      const z = await app.raw('varukoopia'); assert.strictEqual(z.status, 200); zipBuf = Buffer.from(await z.arrayBuffer());
      const names = [...readZip(zipBuf).keys()];
      const need = [/^kliendid\.json$/, /^versioonid\/[a-f0-9]+\/\d{8}T\d{9}Z\.json$/, /^opitud\.json$/, /^tagasiside\/[^/]+\/case\.json$/, /^telegram\.json$/, /^lisaseaded\.json$/, /^epost\/\d{14}-[a-f0-9]{6}\.eml$/, /^epost\/olek\.json$/, /^tooajad\/2026-12\.json$/, /^tooajad-telegram\/2026-12\.jsonl$/, /^tooajad-reeglid\.json$/, /^pakkumised\/[a-f0-9]+\.json$/, /^kustutatud\//, /^kasutajad\.json$/, /^seaded\.json$/, /^hinnakiri\.json$/, /^failid\/[a-f0-9]{16}\.xlsx$/];
      const miss = need.filter(re => !names.some(n => re.test(n))).map(String); assert.deepStrictEqual(miss, [], 'varukoopias puudu');
      assert.ok(!names.some(n => /sessioonid|\.tmp$/.test(n)), 'sessioonid ja ajutised failid välja');
      r = await A('uuendus/kontrolli', 'POST', {}); assert.strictEqual(r.data.uusim, '9.9.9'); assert.ok(svc.gh >= 1);
      const h = (await A('haldus')).data; assert.ok(h.uuendus.uuem && h.autoVarukoopia.ok && h.varukoopia);
    });

    await t('taastamine teise serverisse: indeks, kliendid, versioonid, tööajad ja Telegram', async () => {
      const app2 = wrap(await startApp({ env: ENV })); logs.push(app2.out);
      try {
        const r = await app2.call('varukoopia/taasta', 'POST', { data: zipBuf.toString('base64') }); assert.strictEqual(r.status, 200, JSON.stringify(r.data));
        // taastatud kasutajad: admin sama parooliga
        const c2 = await app2.login('admin@rpe.ee', 'salasona123'); assert.ok(c2);
        const l1 = (await A('pakkumised')).data, l2 = (await app2.call('pakkumised', 'GET', undefined, c2)).data;
        assert.deepStrictEqual(l2.map(x => x.id + x.summa + x.staatus).sort(), l1.map(x => x.id + x.summa + x.staatus).sort(), 'indeks taastatud');
        assert.strictEqual((await app2.call('pakkumised/' + kulli.id + '/versioonid', 'GET', undefined, c2)).data.length, 2);
        assert.ok((await app2.call('kliendid', 'GET', undefined, c2)).data.kliendid.some(c => c.regkood === '12345678'));
        assert.ok((await app2.call('tooajad/2026-12', 'GET', undefined, c2)).data.kirjed.some(e => e.allikas === 'telegram'));
        const tg = (await app2.call('tooajad/telegram', 'GET', undefined, c2)).data; assert.ok(tg.hasToken && tg.chats.length);
        const nn = (await app2.call('pakkumised', 'POST', RC.blankOffer(SET), c2)).data; assert.ok(!l1.some(x => x.nr === nn.nr), 'järgmine number taastatud indeksist');
        await app2.call('tooajad/telegram', 'PUT', { on: false }, c2);
      } finally { await app2.stop(); }
    });

    // ===================== 9. salasõnad =====================
    await t('salasõnad ei tule ühestki vastusest', async () => {
      // kõik GET-teed veel kord (admin)
      for (const p of ['seaded', 'automaatika', 'haldus', 'tooajad/telegram', 'kasutajad', 'logi', 'logi/tegevused', 'logi/server', 'mina', 'hinnakiri', 'kliendid', 'statistika', 'opitud', 'tagasiside', 'tooajad/reeglid', 'teavitused/eelvaade', 'ai-mudelid', 'pakkumised']) await A(p);
      for (const o of (await A('pakkumised')).data) { await A('pakkumised/' + o.id); for (const v of (await A('pakkumised/' + o.id + '/versioonid')).data) await A(`pakkumised/${o.id}/versioonid/${v.ts}`); }
      for (const l of (await A('logi')).data.slice(0, 10)) await A('logi/' + l.id);
      const leaks = [];
      for (const g of GETS) for (const [k, s] of Object.entries(SECRETS)) if (g.text.includes(s) || g.text.includes(s.slice(-14))) leaks.push(k + ' @ ' + g.p);
      assert.deepStrictEqual(leaks, []);
      assert.ok(GETS.length > 50);
    });

    // ===================== 10. taaskäivitus =====================
    await t('taaskäivitus samas andmekaustas: seis ja sessioonid jäävad', async () => {
      await A('tooajad/telegram', 'PUT', { on: false });
      const l1 = (await A('pakkumised')).data; const cookie = app.cookie;
      await app.stop();
      app = wrap(await startApp({ dir, env: ENV, admin: false })); logs.push(app.out); app.cookie = cookie;
      const l2 = (await A('pakkumised')).data;
      assert.deepStrictEqual(l2.map(x => x.id + x.nr + x.summa).sort(), l1.map(x => x.id + x.nr + x.summa).sort());
      assert.strictEqual((await as('Liis')('pakkumised')).status, 200, 'tavakasutaja sessioon kehtib');
      const a = (await A('automaatika')).data; assert.ok(a.seaded.imap_on && a.seaded.has_imap_pass && a.seaded.tv_on, JSON.stringify(a).slice(0, 600));
      assert.strictEqual((await A('tooajad/telegram')).data.hasToken, true);
      assert.strictEqual((await as('Liis')('pakkumised/' + kulli.id + '/versioonid')).data.length, 2);
    });

    await t('vigased päringud uutele teedele: 4xx, mitte serveri viga', async () => {
      const o = (await A('pakkumised')).data[0]; const kl = (await A('kliendid')).data.kliendid[0];
      const bodies = [null, [], 'x', 5, { a: 1 }, { rows: 'x', lisad: 'y', m: 'abc', meta: 'z' }, { rows: [null, 1, 'x', { code: 351, count: '3' }], lisad: [null, { pid: {}, q: 'NaN' }] },
        { groups: 'x', text: 5, files: {} }, { reeglid: 'x' }, { token: 5, on: 'yes' }, { id: {}, nimi: [] }, { into: [] }, { nimi: 5, regkood: 5, tel: {}, ki: [] }, { pohjus: {} }, { data: 5, name: {} },
        { imap_port: {}, tv_kell: [], bk_kaust: 5, upd_repo: 5 }, { kirjed: 'x', ver: 'y' }, { kirjed: [null, 1, { date: 5 }], tgSeq: {} }];
      const routes = [['kliendid/' + kl.id, 'PUT'], ['kliendid/' + kl.id + '/yhenda', 'POST'], ['opitud/' + o.id, 'POST'], ['tagasiside', 'POST'], ['pakkumised/' + o.id + '/versioonid', 'POST'],
        ['pakkumised/' + o.id + '/versioonid/20261207T000000000Z/taasta', 'POST'], ['pakkumised/' + o.id + '/margid', 'POST'], ['pakkumised/uus/margid', 'POST'], ['margid/tehisaru', 'POST'],
        ['tooajad/reeglid', 'PUT'], ['tooajad/telegram/grupp', 'PUT'], ['tooajad/2027-01', 'PUT'], ['tooajad/import', 'POST'], ['automaatika', 'PUT'], ['eml', 'POST'], ['varukoopia/taasta', 'POST']];
      const bad = [];
      for (const [p, m] of routes) for (const b of bodies) { const r = await A(p, m, b); if (r.status >= 500) bad.push(`${m} ${p} ${JSON.stringify(b)} → ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`); }
      for (const p of ['statistika?from=xx&to=2026-99', 'kaugus', 'kaugus?nm=%25E0', 'kliendid/leia?nimi=', 'opitud?id=..', 'epost/kiri/', 'pakkumised/' + o.id + '/versioonid/x']) { const r = await A(p); if (r.status >= 500) bad.push(`GET ${p} → ${r.status}`); }
      assert.deepStrictEqual(bad, []);
      assert.ok(app.alive());
    });

    await t('serveri logis pole käsitlemata vigu ega topelt vastuseid', async () => {
      await sleep(200);
      const all = logs.map(o => o.join('')).join('\n');
      const bad = all.split('\n').filter(l => BAD_LOG.test(l));
      assert.deepStrictEqual(bad, []);
    });
  } finally {
    try { await A('tooajad/telegram', 'PUT', { on: false }); } catch (e) { /* */ }
    await app.stop(); await svc.close(); await smtp.close(); await im.close();
  }
  done('e2e');
})().catch(e => { console.error(e); process.exit(1); });
