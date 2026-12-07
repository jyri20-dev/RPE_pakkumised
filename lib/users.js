'use strict';
// Kasutajad: admin ja tavakasutajad, sessioonid ja parooli taastamise lingid.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function makeUsers(dataDir) {
  const FILE = path.join(dataDir, 'kasutajad.json');
  const SESS = path.join(dataDir, 'sessioonid.json');
  const SESSION_MS = 30 * 24 * 3600 * 1000;
  const RESET_MS = 2 * 3600 * 1000, INVITE_MS = 7 * 24 * 3600 * 1000;
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const write = (f, v) => { const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); };
  const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
  let sessions = new Map(Object.entries(read(SESS, {})));
  const saveSess = () => { try { write(SESS, Object.fromEntries(sessions)); } catch (e) { /* ei ole kriitiline */ } };

  const all = () => read(FILE, []);
  const save = list => write(FILE, list);
  const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: crypto.scryptSync(String(pw), salt, 32).toString('hex') }; };
  const checkPw = (pw, h) => { if (!h || !h.salt) return false; const x = crypto.scryptSync(String(pw || ''), h.salt, 32); return crypto.timingSafeEqual(x, Buffer.from(h.hash, 'hex')); };
  const pub = u => u && { id: u.id, nimi: u.nimi, email: u.email, roll: u.roll, aktiivne: u.aktiivne !== false, loodud: u.loodud, viimati: u.viimati || null, paroolita: !u.pw };
  const norm = e => String(e || '').trim().toLowerCase();
  const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(e);
  const pwRule = pw => String(pw || '').length >= 8 ? '' : 'Parool peab olema vähemalt 8 märki';

  return {
    pub, validEmail, pwRule,
    count: () => all().length,
    list: () => all().map(pub),
    byId: id => all().find(u => u.id === id) || null,
    byEmail: e => all().find(u => u.email === norm(e)) || null,
    create({ nimi, email, roll, password }) {
      const list = all(); email = norm(email);
      if (!validEmail(email)) throw Object.assign(new Error('Vigane e-posti aadress'), { code: 400 });
      if (list.some(u => u.email === email)) throw Object.assign(new Error('Selle e-postiga kasutaja on juba olemas'), { code: 409 });
      if (password && pwRule(password)) throw Object.assign(new Error(pwRule(password)), { code: 400 });
      const u = { id: crypto.randomBytes(6).toString('hex'), nimi: String(nimi || email.split('@')[0]).slice(0, 80), email, roll: roll === 'admin' ? 'admin' : 'kasutaja', aktiivne: true, loodud: new Date().toISOString(), pw: password ? hashPw(password) : null };
      list.push(u); save(list); return u;
    },
    update(id, ch) {
      const list = all(); const u = list.find(x => x.id === id); if (!u) throw Object.assign(new Error('Kasutajat ei leitud'), { code: 404 });
      const admins = list.filter(x => x.roll === 'admin' && x.aktiivne !== false);
      if (ch.email !== undefined) { const e = norm(ch.email); if (!validEmail(e)) throw Object.assign(new Error('Vigane e-posti aadress'), { code: 400 }); if (list.some(x => x.email === e && x.id !== id)) throw Object.assign(new Error('Selle e-postiga kasutaja on juba olemas'), { code: 409 }); u.email = e; }
      if (ch.nimi !== undefined) u.nimi = String(ch.nimi).slice(0, 80);
      const losingAdmin = (ch.roll !== undefined && ch.roll !== 'admin' && u.roll === 'admin') || (ch.aktiivne === false && u.roll === 'admin');
      if (losingAdmin && admins.length <= 1 && admins[0] && admins[0].id === id) throw Object.assign(new Error('Vähemalt üks aktiivne admin peab jääma'), { code: 400 });
      if (ch.roll !== undefined) u.roll = ch.roll === 'admin' ? 'admin' : 'kasutaja';
      if (ch.aktiivne !== undefined) { u.aktiivne = !!ch.aktiivne; if (!u.aktiivne) this.logoutUser(id); }
      if (ch.password) { const r = pwRule(ch.password); if (r) throw Object.assign(new Error(r), { code: 400 }); u.pw = hashPw(ch.password); delete u.reset; }
      save(list); return u;
    },
    remove(id) {
      const list = all(); const u = list.find(x => x.id === id); if (!u) return;
      if (u.roll === 'admin' && list.filter(x => x.roll === 'admin' && x.aktiivne !== false).length <= 1) throw Object.assign(new Error('Viimast admini ei saa kustutada'), { code: 400 });
      save(list.filter(x => x.id !== id)); this.logoutUser(id);
    },
    login(email, password) {
      const list = all(); const u = list.find(x => x.email === norm(email));
      if (!u || u.aktiivne === false || !checkPw(password, u.pw)) return null;
      u.viimati = new Date().toISOString(); save(list);
      const tok = crypto.randomBytes(24).toString('hex');
      sessions.set(sha(tok), { uid: u.id, exp: Date.now() + SESSION_MS }); saveSess();
      return { tok, user: u, maxAge: SESSION_MS / 1000 };
    },
    session(tok) {
      if (!tok) return null;
      const s = sessions.get(sha(tok)); if (!s || s.exp < Date.now()) return null;
      const u = this.byId(s.uid); return u && u.aktiivne !== false ? u : null;
    },
    logout(tok) { if (tok) { sessions.delete(sha(tok)); saveSess(); } },
    logoutUser(id, exceptTok) { for (const [k, v] of sessions) if (v.uid === id && k !== (exceptTok ? sha(exceptTok) : '')) sessions.delete(k); saveSess(); },
    // Taastamis- või kutselink: token saadetakse e-postiga, salvestatakse ainult räsi
    resetToken(id, invite) {
      const list = all(); const u = list.find(x => x.id === id); if (!u) return null;
      const tok = crypto.randomBytes(24).toString('hex');
      u.reset = { h: sha(tok), exp: Date.now() + (invite ? INVITE_MS : RESET_MS) }; save(list);
      return tok;
    },
    useReset(tok, password) {
      const r = pwRule(password); if (r) throw Object.assign(new Error(r), { code: 400 });
      const list = all(); const u = list.find(x => x.reset && x.reset.h === sha(tok) && x.reset.exp > Date.now());
      if (!u) throw Object.assign(new Error('Link on aegunud või vale. Telli uus parooli taastamise link.'), { code: 400 });
      u.pw = hashPw(password); delete u.reset; u.aktiivne = u.aktiivne !== false; save(list);
      this.logoutUser(u.id);
      return u;
    },
    checkPw
  };
}

module.exports = { makeUsers };
