'use strict';
// Outlook (Microsoft 365) postkast „Uus päringust“ lehel: kasutaja logib oma Microsofti kontoga sisse
// (seadmekoodiga – NAS ei vaja avalikku aadressi ega HTTPS-i), valib kausta ja kirja, rakendus loeb kirja
// koos manustega sama teed pidi nagu salvestatud .eml-faili.
//
// Microsoft Graph, delegeeritud õigused: Mail.Read, User.Read, offline_access. Ainult lugemine – kirju ei muudeta.
// Ühendus on iga rakenduse kasutaja oma: igaüks näeb ainult enda postkasti.
// Tokenid on ainult NAS-is (outlook-tokenid.json, õigused 600); brauserisse ega logisse neid ei saadeta.
const fs = require('fs');
const path = require('path');
const mime = require('./mime');

const LOGIN = () => (process.env.RPE_MS_LOGIN || 'https://login.microsoftonline.com').replace(/\/+$/, '');
const GRAPH = () => (process.env.RPE_MS_GRAPH || 'https://graph.microsoft.com').replace(/\/+$/, '');
const SCOPE = 'offline_access User.Read Mail.Read';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TENANT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|organizations|common|[a-z0-9][a-z0-9.-]{1,200}\.[a-z]{2,})$/i;
const MAX_MIME = 35e6;

class OlError extends Error { constructor(msg, code, kind) { super(msg); this.code = code || 502; this.kind = kind || ''; } }

function makeOutlook({ dataDir, mailToInput, fetchImpl }) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const CFG = path.join(dataDir, 'outlook.json');
  const TOK = path.join(dataDir, 'outlook-tokenid.json');
  const pending = new Map(); // kasutaja id → seadmekoodi sisselogimine pooleli
  const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const writeJ = (f, v, mode) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 1), { mode: mode || 0o644 }); fs.renameSync(t, f); if (mode) try { fs.chmodSync(f, mode); } catch (e) { /* */ } };
  const cfg = () => { const c = readJ(CFG, {}); return { tenant: c.tenant || 'organizations', clientId: c.clientId || '' }; };
  const tokens = () => readJ(TOK, {});
  const saveTok = (uid, t) => { const all = tokens(); if (t) all[uid] = t; else delete all[uid]; writeJ(TOK, all, 0o600); };

  async function form(url, fields) {
    let r;
    try { r = await doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString(), signal: AbortSignal.timeout(20000) }); }
    catch (e) { throw new OlError('Microsofti sisselogimisserveriga ei saanud ühendust – kas NAS-il on internet?', 502, 'net'); }
    const j = await r.json().catch(() => ({}));
    return { status: r.status, j };
  }
  const msErr = j => {
    const d = String(j.error_description || '').split(/\r?\n/)[0];
    const code = (/AADSTS\d+/.exec(d) || [''])[0];
    const known = {
      AADSTS700016: 'Rakenduse (client) ID-d ei leitud selles Microsoft 365 kontos – kontrolli Outlooki seadetes rakenduse ID-d ja tenant ID-d.',
      AADSTS7000218: 'Rakenduse registreerimisel on „Allow public client flows“ välja lülitatud – lülita see Entra ID-s sisse (Authentication → Advanced settings).',
      AADSTS65001: 'Rakendusele pole antud nõusolekut. Microsoft 365 admin peab Entra ID-s rakendusele „Grant admin consent“ vajutama.',
      AADSTS90002: 'Tenant ID-d ei leitud – kontrolli Outlooki seadetes.',
      AADSTS50020: 'See konto ei kuulu sellesse Microsoft 365 organisatsiooni.'
    };
    return known[code] || (d ? 'Microsoft: ' + d.replace(/\s*Trace ID[\s\S]*$/i, '') : 'Microsofti sisselogimine ebaõnnestus (' + (j.error || 'tundmatu viga') + ').');
  };

  // ---- sisselogimine seadmekoodiga ----
  async function connectStart(uid) {
    const c = cfg(); if (!c.clientId) throw new OlError('Outlooki ühendus pole seadistatud (rakenduse ID puudub).', 400, 'config');
    const { status, j } = await form(`${LOGIN()}/${encodeURIComponent(c.tenant)}/oauth2/v2.0/devicecode`, { client_id: c.clientId, scope: SCOPE });
    if (status !== 200 || !j.device_code) throw new OlError(msErr(j), 400, 'ms');
    pending.set(uid, { device: j.device_code, interval: Math.max(2, +j.interval || 5), until: Date.now() + (+j.expires_in || 900) * 1000, next: 0 });
    return { kood: j.user_code, aadress: j.verification_uri || 'https://microsoft.com/devicelogin', aegub: +j.expires_in || 900, intervall: Math.max(2, +j.interval || 5) };
  }
  async function connectPoll(uid) {
    const p = pending.get(uid); if (!p) return { olek: 'puudub' };
    if (Date.now() > p.until) { pending.delete(uid); return { olek: 'aegus' }; }
    if (Date.now() < p.next) return { olek: 'ootel' };
    p.next = Date.now() + p.interval * 1000 - 300;
    const c = cfg();
    const { status, j } = await form(`${LOGIN()}/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: c.clientId, device_code: p.device });
    if (status === 200 && j.access_token) {
      pending.delete(uid);
      const t = { access: j.access_token, refresh: j.refresh_token || '', exp: Date.now() + ((+j.expires_in || 3600) - 120) * 1000, konto: null };
      saveTok(uid, t);
      try { const me = await graph(uid, '/v1.0/me?$select=displayName,mail,userPrincipalName'); t.konto = { nimi: me.displayName || '', email: me.mail || me.userPrincipalName || '' }; saveTok(uid, Object.assign(tokens()[uid] || t, { konto: t.konto })); } catch (e) { /* konto nimi pole hädavajalik */ }
      return { olek: 'valmis', konto: t.konto };
    }
    if (j.error === 'authorization_pending') return { olek: 'ootel' };
    if (j.error === 'slow_down') { p.interval += 5; return { olek: 'ootel' }; }
    pending.delete(uid);
    if (j.error === 'expired_token') return { olek: 'aegus' };
    if (j.error === 'access_denied' || j.error === 'authorization_declined') return { olek: 'keeldus' };
    throw new OlError(msErr(j), 400, 'ms');
  }

  // ---- Graph ----
  async function accessToken(uid) {
    const t = tokens()[uid]; if (!t) throw new OlError('Outlook pole ühendatud.', 409, 'notconnected');
    if (t.access && Date.now() < t.exp) return t.access;
    if (!t.refresh) { saveTok(uid, null); throw new OlError('Outlooki sisselogimine on aegunud – ühenda uuesti.', 409, 'notconnected'); }
    const c = cfg();
    const { status, j } = await form(`${LOGIN()}/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, { grant_type: 'refresh_token', client_id: c.clientId, refresh_token: t.refresh, scope: SCOPE });
    if (status !== 200 || !j.access_token) {
      if (j.error === 'invalid_grant' || j.error === 'interaction_required') { saveTok(uid, null); throw new OlError('Outlooki sisselogimine on aegunud või tühistatud – ühenda uuesti.', 409, 'notconnected'); }
      throw new OlError(msErr(j), 502, 'ms');
    }
    saveTok(uid, Object.assign({}, t, { access: j.access_token, refresh: j.refresh_token || t.refresh, exp: Date.now() + ((+j.expires_in || 3600) - 120) * 1000 }));
    return j.access_token;
  }
  async function graphRaw(uid, p, retry = true) {
    const tok = await accessToken(uid);
    let r;
    try { r = await doFetch(GRAPH() + p, { headers: { Authorization: 'Bearer ' + tok, Prefer: 'outlook.body-content-type="text"' }, signal: AbortSignal.timeout(60000) }); }
    catch (e) { throw new OlError('Microsoft Graphiga ei saanud ühendust – kas NAS-il on internet?', 502, 'net'); }
    if (r.status === 401 && retry) { const t = tokens()[uid]; if (t) saveTok(uid, Object.assign({}, t, { exp: 0 })); return graphRaw(uid, p, false); }
    if (r.status === 403) throw new OlError('Postkasti lugemiseks puudub õigus (Mail.Read). Microsoft 365 admin peab rakendusele nõusoleku andma.', 403, 'ms');
    if (r.status === 404) throw new OlError('Kirja või kausta ei leitud (võib-olla kustutati või liigutati).', 404, 'ms');
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new OlError('Microsoft Graph: ' + ((j.error && j.error.message) || r.status), 502, 'ms'); }
    return r;
  }
  const graph = async (uid, p) => (await graphRaw(uid, p)).json();

  const SEL = '$select=id,subject,from,receivedDateTime,hasAttachments,bodyPreview,isRead';
  const msgOut = m => ({ id: m.id, teema: m.subject || '(teemata)', saatja: (m.from && m.from.emailAddress && (m.from.emailAddress.name || m.from.emailAddress.address)) || '', saatjaEmail: (m.from && m.from.emailAddress && m.from.emailAddress.address) || '', aeg: m.receivedDateTime || '', manused: !!m.hasAttachments, eelvaade: String(m.bodyPreview || '').replace(/\s+/g, ' ').slice(0, 160), loetud: !!m.isRead });
  const safeId = s => /^[A-Za-z0-9=_\-+/]{10,400}$/.test(String(s || ''));

  async function folders(uid) {
    const top = await graph(uid, '/v1.0/me/mailFolders?$top=100&$select=id,displayName,totalItemCount,childFolderCount');
    const out = [];
    const inbox = await graph(uid, '/v1.0/me/mailFolders/inbox?$select=id,displayName');
    for (const f of top.value || []) {
      out.push({ id: f.id, nimi: f.displayName, arv: f.totalItemCount || 0, postkast: f.id === inbox.id });
      if (f.id === inbox.id && f.childFolderCount) {
        const ch = await graph(uid, `/v1.0/me/mailFolders/${encodeURIComponent(f.id)}/childFolders?$top=100&$select=id,displayName,totalItemCount`);
        for (const c of ch.value || []) out.push({ id: c.id, nimi: f.displayName + ' › ' + c.displayName, arv: c.totalItemCount || 0 });
      }
    }
    return out;
  }
  async function list(uid, { kaust, otsi, top }) {
    const n = Math.min(50, Math.max(5, +top || 30));
    const q = String(otsi || '').replace(/["\\]/g, ' ').trim().slice(0, 100);
    if (kaust && kaust !== 'inbox' && !safeId(kaust)) throw new OlError('Vigane kaust', 400);
    const base = kaust && kaust !== 'inbox' ? `/v1.0/me/mailFolders/${encodeURIComponent(kaust)}/messages` : q ? '/v1.0/me/messages' : '/v1.0/me/mailFolders/inbox/messages';
    const p = q ? `${base}?$search=${encodeURIComponent('"' + q + '"')}&$top=${n}&${SEL}` : `${base}?$top=${n}&$orderby=receivedDateTime%20desc&${SEL}`;
    const j = await graph(uid, p);
    const v = (j.value || []).map(msgOut);
    if (q) v.sort((a, b) => String(b.aeg).localeCompare(String(a.aeg)));
    return v;
  }
  async function read(uid, id) {
    if (!safeId(id)) throw new OlError('Vigane kirja id', 400);
    const r = await graphRaw(uid, `/v1.0/me/messages/${encodeURIComponent(id)}/$value`);
    const len = +r.headers.get('content-length') || 0;
    if (len > MAX_MIME) throw new OlError(`Kiri koos manustega on ${Math.round(len / 1e6)} MB – suurim lubatud on ${MAX_MIME / 1e6} MB.`, 413);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_MIME) throw new OlError(`Kiri koos manustega on liiga suur (üle ${MAX_MIME / 1e6} MB).`, 413);
    const m = mime.parse(buf);
    const inp = mailToInput(m);
    return { text: inp.text, files: inp.files.map(f => ({ name: f.name, data: f.data, size: f.size })), notes: inp.notes, teema: m.subject || '', saatja: mime.addrText(m.from), aeg: m.date || '' };
  }

  function status(uid) {
    const c = cfg(); const t = tokens()[uid];
    return { seadistatud: !!c.clientId, tenant: c.tenant, clientId: c.clientId, uhendatud: !!t, konto: t ? t.konto || null : null, pooleli: pending.has(uid) };
  }
  function setConfig(b) {
    const clientId = String(b.clientId || '').trim(), tenant = String(b.tenant || '').trim() || 'organizations';
    if (clientId && !GUID.test(clientId)) throw new OlError('Rakenduse (client) ID on kujul xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx.', 400);
    if (!TENANT.test(tenant)) throw new OlError('Tenant ID on kujul xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx või domeen (nt rpe.ee).', 400);
    const old = cfg();
    writeJ(CFG, { clientId, tenant });
    // teine rakendus või organisatsioon → vanad ühendused ei kehti
    if (old.clientId !== clientId || old.tenant !== tenant) { writeJ(TOK, {}, 0o600); pending.clear(); }
    return cfg();
  }

  // /api/outlook/... – x: { req, res, parts, method, me, isAdmin, can, A, send, readBody }
  async function route(x) {
    const [p0, p1, p2] = x.parts;
    if (p0 !== 'outlook') return undefined;
    const { send, method, me } = x;
    if (!x.can('pakkumised')) return send(x.res, 403, { error: 'Sul pole pakkumiste õigust.' });
    const uid = String(me && me.id || '');
    try {
      if (!p1 && method === 'GET') return send(x.res, 200, status(uid));
      if (p1 === 'seaded' && method === 'PUT') {
        if (!x.isAdmin) return send(x.res, 403, { error: 'Ainult admin saab Outlooki ühendust seadistada.' });
        const c = setConfig(await x.readBody(x.req)); x.A('Outlooki ühenduse seaded muudetud', c.clientId ? 'rakendus ' + c.clientId.slice(0, 8) + '…' : 'välja lülitatud');
        return send(x.res, 200, status(uid));
      }
      if (p1 === 'uhenda' && method === 'POST') return send(x.res, 200, await connectStart(uid));
      if (p1 === 'uhenda' && method === 'GET') { const r = await connectPoll(uid); if (r.olek === 'valmis') x.A('Outlook ühendatud', r.konto ? r.konto.email : ''); return send(x.res, 200, r); }
      if (p1 === 'uhenda' && method === 'DELETE') { pending.delete(uid); saveTok(uid, null); x.A('Outlooki ühendus katkestatud'); return send(x.res, 200, status(uid)); }
      if (p1 === 'kaustad' && method === 'GET') return send(x.res, 200, await folders(uid));
      if (p1 === 'kirjad' && !p2 && method === 'GET') { const q = new URL(x.req.url, 'http://x').searchParams; return send(x.res, 200, await list(uid, { kaust: q.get('kaust'), otsi: q.get('otsi'), top: q.get('top') })); }
      if (p1 === 'kirjad' && p2 && method === 'POST') { const r = await read(uid, decodeURIComponent(p2)); x.A('Päring Outlookist', (r.teema || '').slice(0, 120)); return send(x.res, 200, r); }
    } catch (e) {
      if (e instanceof OlError) return send(x.res, e.code, { error: e.message, kind: e.kind });
      return send(x.res, 500, { error: 'Outlook: ' + e.message });
    }
    return send(x.res, 404, { error: 'Tundmatu Outlooki päring' });
  }
  return { route, status, setConfig, connectStart, connectPoll, list, read, folders };
}

module.exports = { makeOutlook, OlError };
