'use strict';
// Minimaalne IMAP klient ilma sõltuvusteta (RFC 3501): SSL (993), STARTTLS (143) või krüpteerimata.
// LOGIN / AUTHENTICATE PLAIN, SELECT, UID SEARCH, UID FETCH BODY.PEEK[] (osade kaupa), UID STORE, UID MOVE või COPY+EXPUNGE.
// Vastuste literaalid ({n}\r\n + n baiti) loetakse baitidena; igal käsul on aegumine.
const net = require('net');
const tls = require('tls');

const quote = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
// Kaustade nimed: IMAP-i muudetud UTF-7 („Töödeldud“ → „T&APYA9g-deldud“)
const mutf7 = s => String(s).replace(/&/g, '&-').replace(/[^\x20-\x7e]+/g, m => '&' + Buffer.from(m, 'utf16le').swap16().toString('base64').replace(/=+$/, '').replace(/\//g, ',') + '-');
const unmutf7 = s => String(s).replace(/&([^-]*)-/g, (m, b) => { if (!b) return '&'; const buf = Buffer.from(b.replace(/,/g, '/'), 'base64'); return buf.length % 2 ? m : buf.swap16().toString('utf16le'); });
const uidSet = uids => uids.map(Number).filter(n => n > 0).join(',');

class ImapError extends Error { constructor(msg, kind) { super(msg); this.kind = kind || 'imap'; } }

class Imap {
  constructor(opts) {
    this.opts = Object.assign({ timeout: 60000, connectTimeout: 20000 }, opts);
    this.buf = Buffer.alloc(0); this.lit = 0; this.cur = null; this.pending = null; this.tagN = 0;
    this.caps = new Set(); this.closed = false; this.greeting = null; this.log = [];
  }
  static async connect(opts) {
    const c = new Imap(opts); await c._open(); return c;
  }
  _open() {
    const o = this.opts; const secure = o.secure || 'ssl';
    const port = +o.port || (secure === 'ssl' ? 993 : 143);
    if (!o.host) return Promise.reject(new ImapError('IMAP server pole määratud', 'config'));
    return new Promise((resolve, reject) => {
      let done = false;
      const fin = e => { if (done) return; done = true; clearTimeout(t); if (e) { this.destroy(); reject(e); } else resolve(); };
      const t = setTimeout(() => fin(new ImapError(`Ühendus serveriga ${o.host}:${port} aegus`, 'net')), o.connectTimeout);
      const tlsOpt = { host: o.host, port, servername: net.isIP(o.host) ? undefined : o.host, rejectUnauthorized: !o.allowSelfSigned };
      try { this.sock = secure === 'ssl' ? tls.connect(tlsOpt) : net.connect({ host: o.host, port }); } catch (e) { return fin(e); }
      this._wire(this.sock, fin);
      this.onGreeting = r => {
        const txt = r.text;
        if (/^\* (OK|PREAUTH)/i.test(txt)) { this.greeting = txt; this._capsFrom(txt); fin(); }
        else fin(new ImapError('Server keeldus ühendusest: ' + txt.slice(0, 200), 'net'));
      };
    }).then(async () => {
      if (!this.caps.size) await this.capability();
      if (secure === 'starttls') {
        if (!this.caps.has('STARTTLS')) throw new ImapError('Server ei toeta STARTTLS-i – vali SSL/TLS (port 993)', 'config');
        await this.cmd('STARTTLS');
        await this._upgrade();
        await this.capability();
      }
    });
  }
  _wire(sock, onErr) {
    sock.on('data', d => { try { this._onData(d); } catch (e) { this._fail(e); } });
    sock.on('error', e => { const er = new ImapError(this._netMsg(e), 'net'); if (onErr) onErr(er); this._fail(er); });
    sock.on('close', () => { this.closed = true; this._fail(new ImapError('Server sulges ühenduse', 'net')); });
    sock.setTimeout(this.opts.timeout, () => { this._fail(new ImapError('IMAP server ei vasta (aegus)', 'net')); this.destroy(); });
  }
  _netMsg(e) {
    if (/ENOTFOUND|EAI_AGAIN/.test(e.code || '')) return `Serverit ${this.opts.host} ei leitud – kontrolli aadressi`;
    if (/ECONNREFUSED/.test(e.code || '')) return `Server ${this.opts.host} ei võta ühendust vastu (port ${this.opts.port || ''}) – kontrolli porti ja krüpteerimist`;
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|altnames/i.test((e.code || '') + e.message)) return 'Serveri sertifikaat ei kehti: ' + e.message + ' (sisevõrgu serveri puhul luba iseallkirjastatud sertifikaat)';
    return 'Ühendus IMAP serveriga ebaõnnestus: ' + e.message;
  }
  _upgrade() {
    return new Promise((resolve, reject) => {
      const raw = this.sock; raw.removeAllListeners('data'); raw.removeAllListeners('error'); raw.removeAllListeners('close'); raw.setTimeout(0);
      const o = this.opts;
      const s = tls.connect({ socket: raw, servername: net.isIP(o.host) ? undefined : o.host, rejectUnauthorized: !o.allowSelfSigned }, () => resolve());
      this.sock = s; this.buf = Buffer.alloc(0);
      this._wire(s, reject);
    });
  }
  _fail(e) {
    const p = this.pending; this.pending = null;
    if (p) { clearTimeout(p.timer); p.reject(e); }
    if (this.onGreeting && !this.greeting) { const g = this.onGreeting; this.onGreeting = null; g({ text: '* BYE ' + e.message }); }
  }
  destroy() { this.closed = true; try { this.sock && this.sock.destroy(); } catch (e) { /* */ } }

  // ---- vastuste lugemine ----
  _onData(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      if (!this.cur) this.cur = { parts: [], text: '' };
      if (this.lit) {
        if (this.buf.length < this.lit) return;
        this.cur.parts.push(this.buf.slice(0, this.lit)); this.buf = this.buf.slice(this.lit); this.lit = 0;
        continue;
      }
      const i = this.buf.indexOf(10);
      if (i < 0) { if (this.buf.length > 1e6) throw new ImapError('IMAP vastuse rida on liiga pikk'); return; }
      const line = this.buf.toString('latin1', 0, i).replace(/\r$/, ''); this.buf = this.buf.slice(i + 1);
      this.cur.parts.push(line); this.cur.text += (this.cur.text ? ' ' : '') + line;
      const m = /\{(\d+)\+?\}$/.exec(line);
      if (m) { this.lit = +m[1]; if (this.lit > 200e6) throw new ImapError('Kiri on liiga suur'); continue; }
      const r = this.cur; this.cur = null; this._handle(r);
    }
  }
  _capsFrom(t) { const m = /\[CAPABILITY ([^\]]*)\]/i.exec(t) || /^\* CAPABILITY (.*)$/i.exec(t); if (m) this.caps = new Set(m[1].toUpperCase().split(/\s+/).filter(Boolean)); }
  _handle(r) {
    const t = r.text;
    if (!this.greeting && this.onGreeting) { const g = this.onGreeting; this.onGreeting = null; return g(r); }
    if (t.startsWith('+')) { const p = this.pending; if (p && p.onCont) { try { p.onCont(t.slice(1).trim()); } catch (e) { this._fail(e); } } else if (p) this.sock.write('*\r\n'); return; }
    if (t.startsWith('* ')) {
      if (/^\* CAPABILITY /i.test(t) || /\[CAPABILITY /i.test(t)) this._capsFrom(t);
      if (/^\* BYE/i.test(t) && !(this.pending && /LOGOUT/i.test(this.pending.cmd))) { /* server sulgeb */ }
      if (this.pending) this.pending.untagged.push(r);
      return;
    }
    const p = this.pending;
    const m = /^(\S+) (OK|NO|BAD)\b ?(.*)$/i.exec(t);
    if (!p || !m || m[1] !== p.tag) return;
    this.pending = null; clearTimeout(p.timer);
    this._capsFrom(m[3]);
    const res = { status: m[2].toUpperCase(), text: m[3], untagged: p.untagged };
    if (res.status === 'OK' || p.allowNo) p.resolve(res);
    else p.reject(new ImapError(`${p.cmd.split(' ')[0]} ebaõnnestus: ${m[3].slice(0, 300)}`, /AUTHENTICATE|LOGIN/i.test(p.cmd) ? 'auth' : 'imap'));
  }
  cmd(command, opt = {}) {
    if (this.closed) return Promise.reject(new ImapError('Ühendus on suletud', 'net'));
    if (this.pending) return Promise.reject(new ImapError('Eelmine käsk on pooleli'));
    return new Promise((resolve, reject) => {
      const tag = 'A' + String(++this.tagN).padStart(3, '0');
      const p = { tag, cmd: command, resolve, reject, untagged: [], onCont: opt.onCont, allowNo: opt.allowNo };
      p.timer = setTimeout(() => { if (this.pending === p) { this.pending = null; this.destroy(); reject(new ImapError(`IMAP käsk ${command.split(' ')[0]} aegus`, 'net')); } }, opt.timeout || this.opts.timeout);
      this.pending = p;
      this.sock.write(tag + ' ' + command + '\r\n');
    });
  }

  // ---- käsud ----
  capability() { return this.cmd('CAPABILITY'); }
  async login(user, pass) {
    user = String(user || ''); pass = String(pass || '');
    if (!user) throw new ImapError('Kasutajanimi puudub', 'config');
    const ascii = /^[\x20-\x7e]*$/.test(user + pass);
    try {
      if (this.caps.has('AUTH=PLAIN')) {
        const b64 = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
        if (this.caps.has('SASL-IR')) await this.cmd('AUTHENTICATE PLAIN ' + b64);
        else await this.cmd('AUTHENTICATE PLAIN', { onCont: () => this.sock.write(b64 + '\r\n') });
      } else {
        if (this.caps.has('LOGINDISABLED')) throw new ImapError('Server ei luba krüpteerimata sisselogimist – vali SSL/TLS või STARTTLS', 'config');
        if (!ascii) throw new ImapError('Kasutajanimes või paroolis on täpitähti, aga server ei toeta AUTH=PLAIN-i', 'config');
        await this.cmd(`LOGIN ${quote(user)} ${quote(pass)}`);
      }
    } catch (e) {
      if (e.kind === 'auth') throw new ImapError('Sisselogimine ebaõnnestus – kontrolli kasutajanime ja parooli (Microsoft 365/Gmail: IMAP peab olema lubatud, vajadusel rakenduse parool). Serveri vastus: ' + e.message.replace(/^\S+ ebaõnnestus: /, ''), 'auth');
      throw e;
    }
    await this.capability().catch(() => {});
  }
  async select(folder) {
    const r = await this.cmd('SELECT ' + quote(mutf7(folder || 'INBOX')), { allowNo: true });
    if (r.status !== 'OK') throw new ImapError(`Kausta „${folder}“ ei saa avada: ${r.text}`, 'config');
    const out = { exists: 0, uidvalidity: '' };
    for (const u of r.untagged) { let m; if ((m = /^\* (\d+) EXISTS/i.exec(u.text))) out.exists = +m[1]; if ((m = /\[UIDVALIDITY (\d+)\]/i.exec(u.text))) out.uidvalidity = m[1]; }
    return out;
  }
  async search(criteria) {
    const r = await this.cmd('UID SEARCH ' + (criteria || 'UNSEEN'));
    const out = [];
    for (const u of r.untagged) { const m = /^\* SEARCH ?(.*)$/i.exec(u.text); if (m) for (const n of m[1].trim().split(/\s+/)) if (/^\d+$/.test(n)) out.push(+n); }
    return out.sort((a, b) => a - b);
  }
  async sizes(uids) {
    const out = new Map(); if (!uids.length) return out;
    for (let i = 0; i < uids.length; i += 200) {
      const r = await this.cmd(`UID FETCH ${uidSet(uids.slice(i, i + 200))} (UID RFC822.SIZE)`);
      for (const u of r.untagged) { const a = /\bUID (\d+)/i.exec(u.text), b = /RFC822\.SIZE (\d+)/i.exec(u.text); if (a) out.set(+a[1], b ? +b[1] : 0); }
    }
    return out;
  }
  // Kirjad baitidena; BODY.PEEK ei märgi kirja loetuks. Osade kaupa (chunk), et mälu ei täituks.
  async fetch(uids, chunk = 5) {
    const out = [];
    for (let i = 0; i < uids.length; i += chunk) {
      const r = await this.cmd(`UID FETCH ${uidSet(uids.slice(i, i + chunk))} (UID BODY.PEEK[])`, { timeout: Math.max(this.opts.timeout, 180000) });
      for (const u of r.untagged) {
        if (!/^\* \d+ FETCH/i.test(u.parts[0] || '')) continue;
        const strs = u.parts.filter(p => typeof p === 'string').join(' ');
        const um = /\bUID (\d+)/i.exec(strs); let raw = null;
        for (let j = 0; j < u.parts.length - 1; j++) if (typeof u.parts[j] === 'string' && /BODY\[\](?:<\d+>)? \{\d+\+?\}$/i.test(u.parts[j]) && Buffer.isBuffer(u.parts[j + 1])) { raw = u.parts[j + 1]; break; }
        if (um && raw) out.push({ uid: +um[1], raw });
      }
    }
    return out;
  }
  addFlags(uids, flags) { return uids.length ? this.cmd(`UID STORE ${uidSet(uids)} +FLAGS.SILENT (${flags})`) : Promise.resolve(); }
  async ensureFolder(name) {
    const l = await this.cmd('LIST "" ' + quote(mutf7(name)), { allowNo: true });
    if (l.untagged.some(u => /^\* LIST/i.test(u.text))) return name;
    const c = await this.cmd('CREATE ' + quote(mutf7(name)), { allowNo: true });
    if (c.status === 'OK' || /ALREADYEXISTS/i.test(c.text)) return name;
    // mõnel serveril (Courier, vana Dovecot) peavad kaustad olema INBOX-i all
    const d = await this.cmd('LIST "" ""', { allowNo: true });
    const delim = ((d.untagged.map(u => /^\* LIST \([^)]*\) "(.)"/i.exec(u.text)).find(Boolean)) || [])[1] || '.';
    const alt = 'INBOX' + delim + name;
    const c2 = await this.cmd('CREATE ' + quote(mutf7(alt)), { allowNo: true });
    if (c2.status === 'OK' || /ALREADYEXISTS/i.test(c2.text)) return alt;
    throw new ImapError(`Kausta „${name}“ ei saanud luua: ${c.text}`);
  }
  async move(uids, folder) {
    if (!uids.length) return;
    const set = uidSet(uids), f = quote(mutf7(folder));
    if (this.caps.has('MOVE')) { await this.cmd(`UID MOVE ${set} ${f}`); return; }
    await this.cmd(`UID COPY ${set} ${f}`);
    await this.addFlags(uids, '\\Deleted \\Seen');
    // ilma UIDPLUS-ita jäetakse kirjad \Deleted lipuga (EXPUNGE kustutaks ka teiste kustutatuks märgitud kirjad)
    if (this.caps.has('UIDPLUS')) await this.cmd(`UID EXPUNGE ${set}`);
  }
  async logout() {
    if (this.closed) return;
    try { await this.cmd('LOGOUT', { timeout: 5000 }); } catch (e) { /* ükskõik */ }
    this.destroy();
  }
}

module.exports = { Imap, ImapError, mutf7, unmutf7, quote };
