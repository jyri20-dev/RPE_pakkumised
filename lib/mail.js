'use strict';
// Väike SMTP klient ilma sõltuvusteta: SSL (465), STARTTLS (587) või krüpteerimata (25).
// Autentimine AUTH PLAIN / LOGIN. Sõnum UTF-8, tekst + HTML.
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const os = require('os');

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const wrap76 = s => s.replace(/.{1,76}/g, m => m + '\r\n');
const addr = s => (/<([^>]+)>/.exec(s) || [null, s])[1].trim();

function sendMail(cfg, { to, subject, text, html }) {
  return new Promise((resolve, reject) => {
    const host = cfg.host, port = +cfg.port || (cfg.secure === 'ssl' ? 465 : 587);
    if (!host) return reject(new Error('SMTP server pole seadistatud'));
    const from = cfg.from || cfg.user;
    if (!from) return reject(new Error('Saatja aadress puudub'));
    let sock, buf = '', step = 0, done = false;
    const timer = setTimeout(() => fail(new Error('SMTP aegus')), 30000);
    const fail = e => { if (done) return; done = true; clearTimeout(timer); try { sock.destroy(); } catch (x) { /* */ } reject(e); };
    const ok = () => { if (done) return; done = true; clearTimeout(timer); try { sock.end(); } catch (x) { /* */ } resolve(); };
    const write = l => sock.write(l + '\r\n');
    const boundary = 'b' + crypto.randomBytes(8).toString('hex');
    const msg = [
      `From: ${encWord(cfg.fromName || 'RPE Pakkumised')} <${addr(from)}>`, `To: <${addr(to)}>`, `Subject: ${encWord(subject)}`,
      `Date: ${new Date().toUTCString()}`, `Message-ID: <${crypto.randomBytes(12).toString('hex')}@${addr(from).split('@')[1] || 'localhost'}>`,
      'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
      `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text || '')),
      ...(html ? [`--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(html))] : []),
      `--${boundary}--`, ''
    ].join('\r\n');
    const ehloName = os.hostname().replace(/[^\w.-]/g, '') || 'localhost';
    let caps = '', tlsDone = cfg.secure === 'ssl';

    const onLine = async (code, text, last) => {
      if (!last) { caps += text + '\n'; return; }
      const expect = (want) => { if (!want.includes(code)) throw new Error(`SMTP viga (${code}): ${text}`); };
      try {
        switch (step) {
          case 0: expect([220]); caps = ''; write('EHLO ' + ehloName); step = 1; break;
          case 1: expect([250]); caps += text;
            if (!tlsDone && cfg.secure !== 'none' && /STARTTLS/i.test(caps)) { write('STARTTLS'); step = 2; break; }
            if (!tlsDone && cfg.secure === 'starttls') throw new Error('Server ei toeta STARTTLS-i');
            if (cfg.user) { if (/AUTH[^\n]*PLAIN/i.test(caps)) { write('AUTH PLAIN ' + b64(`\0${cfg.user}\0${cfg.pass || ''}`)); step = 5; } else { write('AUTH LOGIN'); step = 3; } }
            else { write(`MAIL FROM:<${addr(from)}>`); step = 6; }
            break;
          case 2: expect([220]);
            sock.removeAllListeners('data');
            sock = tls.connect({ socket: sock, servername: host, rejectUnauthorized: cfg.allowSelfSigned ? false : true }, () => { tlsDone = true; caps = ''; write('EHLO ' + ehloName); step = 1; });
            sock.on('data', onData); sock.on('error', fail);
            break;
          case 3: expect([334]); write(b64(cfg.user)); step = 4; break;
          case 4: expect([334]); write(b64(cfg.pass || '')); step = 5; break;
          case 5: if (code === 535 || code === 534) throw new Error('SMTP sisselogimine ebaõnnestus – kontrolli kasutajat ja parooli (Microsoft 365 puhul peab SMTP AUTH olema lubatud)'); expect([235]); write(`MAIL FROM:<${addr(from)}>`); step = 6; break;
          case 6: expect([250]); write(`RCPT TO:<${addr(to)}>`); step = 7; break;
          case 7: expect([250, 251]); write('DATA'); step = 8; break;
          case 8: expect([354]); sock.write(msg.replace(/^\./gm, '..') + '\r\n.\r\n'); step = 9; break;
          case 9: expect([250]); write('QUIT'); step = 10; ok(); break;
        }
      } catch (e) { fail(e); }
    };
    function onData(d) {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        const m = /^(\d{3})([ -])(.*)$/.exec(line); if (!m) continue;
        onLine(+m[1], m[3], m[2] === ' ');
      }
    }
    try {
      sock = cfg.secure === 'ssl' ? tls.connect({ host, port, servername: host, rejectUnauthorized: cfg.allowSelfSigned ? false : true }) : net.connect({ host, port });
    } catch (e) { return fail(e); }
    sock.on('data', onData);
    sock.on('error', e => fail(new Error('Ühendus SMTP serveriga ebaõnnestus: ' + e.message)));
  });
}

module.exports = { sendMail };
