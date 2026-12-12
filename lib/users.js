'use strict';
// Kasutajad: admin ja tavakasutajad, sessioonid ja parooli taastamise lingid.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function makeUsers(dataDir, storage) {
  const FILE = path.join(dataDir, 'kasutajad.json');
  const SESS = path.join(dataDir, 'sessioonid.json');
  const SESSION_MS = 30 * 24 * 3600 * 1000;
  const RESET_MS = 2 * 3600 * 1000, INVITE_MS = 7 * 24 * 3600 * 1000;
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const write = (f, v) => {
    const t = f + '.' + process.pid + '.tmp';
    const fd = fs.openSync(t, 'w'); try { fs.writeSync(fd, JSON.stringify(v, null, 2)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (f === FILE) { try { fs.copyFileSync(f, f + '.bak'); } catch (e) { /* esimene kord */ } }
    fs.renameSync(t, f);
  };
  // Kasutajate fail: puudub → tühi; rikutud → proovi varukoopiat, muidu viga (et seadistus ei avaneks uuesti kõigile)
  const readUsers = () => {
    let txt; try { txt = fs.readFileSync(FILE, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    try { const v = JSON.parse(txt); if (Array.isArray(v)) return v; } catch (e) { /* allpool */ }
    try { const v = JSON.parse(fs.readFileSync(FILE + '.bak', 'utf8')); if (Array.isArray(v) && v.length) { console.error('kasutajad.json oli rikutud – kasutan varukoopiat kasutajad.json.bak'); return v; } } catch (e) { /* */ }
    throw Object.assign(new Error('Kasutajate fail (kasutajad.json) on rikutud – taasta see varukoopiast'), { code: 500 });
  };
  const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
  let sessions = new Map(Object.entries(read(SESS, {})).filter(([, v]) => v && v.exp > Date.now()));
  const saveSess = () => { try { write(SESS, Object.fromEntries(sessions)); } catch (e) { /* ei ole kriitiline */ } };

  const all = storage ? () => storage.read('kasutajad.json', readUsers) : readUsers;
  const save = storage ? list => storage.write('kasutajad.json', list) : list => write(FILE, list);
  const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: crypto.scryptSync(String(pw), salt, 32).toString('hex') }; };
  let DUMMY;
  const checkPw = (pw, h) => { if (!h || !h.salt) return false; const x = crypto.scryptSync(String(pw || ''), h.salt, 32); return crypto.timingSafeEqual(x, Buffer.from(h.hash, 'hex')); };
  DUMMY = hashPw('x' + Math.random());
  // Osad, kuhu kasutaja ligi pääseb (admin pääseb kõikjale)
  const MODULES = ['pakkumised', 'margid', 'tooajad', 'hinnakiri', 'logi', 'portaal', 'toojaotus', 'tookaart', 'toojuht', 'toolinn'];
  const DEFAULT_RIGHTS = ['pakkumised', 'margid', 'hinnakiri', 'logi'];
  const cleanRights = rights => Array.isArray(rights) ? (rights.includes('toolinn') ? ['toolinn'] : rights.filter(m => MODULES.includes(m))) : DEFAULT_RIGHTS.slice();
  const cleanCityAreas = ids => Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && /^[a-f0-9]{10}$/.test(id)))].slice(0, 100) : [];
  const rightsOf = u => !u ? [] : u.roll === 'admin' ? MODULES.slice() : cleanRights(u.oigused);
  const pub = u => u && { id: u.id, nimi: u.nimi, email: u.email, kasutajanimi: u.kasutajanimi || '', toosoit: u.toosoit || '', roll: u.roll, aktiivne: u.aktiivne !== false, loodud: u.loodud, viimati: u.viimati || null, paroolita: !u.pw, oigused: rightsOf(u), ...(u.roll !== 'admin' && rightsOf(u).includes('toolinn') ? { linnapiirkonnad: cleanCityAreas(u.linnapiirkonnad) } : {}) };
  const norm = e => String(e || '').trim().toLowerCase();
  const validEmail = e => /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(e);
  const validLogin = name => /^[a-z0-9][a-z0-9._-]{2,39}$/.test(name);
  function profile(input) {
    const out = {};
    for (const k of ['eesnimi','perenimi','telefon','juhiluba','kategooria','sektor']) out[k] = String(input?.[k] || '').trim().slice(0,80);
    if (input?.foto) {
      if (typeof input.foto !== 'string' || input.foto.length > 150000 || !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/=]+$/.test(input.foto)) throw Object.assign(new Error('Vigane profiilipilt'), {code:400});
      out.foto = input.foto;
    }
    return out;
  }
  function checkIdentity(list, id, email, name, roll) {
    if (email && !validEmail(email)) throw Object.assign(new Error('Vigane e-posti aadress'), { code: 400 });
    if (name && !validLogin(name)) throw Object.assign(new Error('Kasutajanimi peab olema 3–40 märki (tähed a–z, numbrid, punkt, sidekriips või alakriips)'), { code: 400 });
    if (!email && (roll === 'admin' || !name)) throw Object.assign(new Error(roll === 'admin' ? 'Admini e-post on kohustuslik' : 'Sisesta e-post või kasutajanimi'), { code: 400 });
    if (list.some(u => u.id !== id && ((email && u.email === email) || (name && u.kasutajanimi === name)))) throw Object.assign(new Error('E-post või kasutajanimi on juba kasutusel'), { code: 409 });
  }
  const pwRule = pw => String(pw || '').length >= 8 ? '' : 'Parool peab olema vähemalt 8 märki';

  return {
    pub, validEmail, pwRule, rightsOf, MODULES,
    can: (u, mod) => rightsOf(u).includes(mod),
    count: () => all().length,
    list: () => all().map(pub),
    staff: () => all().map(u => ({...pub(u), profiil:u.profiil})),
    byId: id => all().find(u => u.id === id) || null,
    byEmail: e => norm(e) ? all().find(u => u.email === norm(e)) || null : null,
    create({ profiil, nimi, email, kasutajanimi, toosoit, roll, password, oigused, linnapiirkonnad }) {
      const list = all();
      email = norm(email);
      kasutajanimi = norm(kasutajanimi);
      checkIdentity(list, null, email, kasutajanimi, roll);
      if (!email && !password) throw Object.assign(new Error('E-postita kontole tuleb määrata parool'), { code: 400 });
      if (password && pwRule(password)) throw Object.assign(new Error(pwRule(password)), { code: 400 });
      const u = { id: crypto.randomBytes(6).toString('hex'), nimi: String(nimi || kasutajanimi || email.split('@')[0]).slice(0, 80), email, kasutajanimi, roll: roll === 'admin' ? 'admin' : 'kasutaja', aktiivne: true, loodud: new Date().toISOString(), pw: password ? hashPw(password) : null, oigused: cleanRights(oigused) };
      if (profiil) u.profiil = profile(profiil);
      if (['jah', 'ei'].includes(toosoit)) u.toosoit = toosoit;
      if (u.roll !== 'admin' && u.oigused.includes('toolinn')) u.linnapiirkonnad = cleanCityAreas(linnapiirkonnad);
      list.push(u); save(list); return u;
    },
    update(id, ch) {
      const list = all(); const u = list.find(x => x.id === id); if (!u) throw Object.assign(new Error('Kasutajat ei leitud'), { code: 404 });
      const admins = list.filter(x => x.roll === 'admin' && x.aktiivne !== false);
      if (ch.email !== undefined || ch.kasutajanimi !== undefined || ch.roll !== undefined) {
        const email = ch.email === undefined ? u.email : norm(ch.email);
        const name = ch.kasutajanimi === undefined ? u.kasutajanimi || '' : norm(ch.kasutajanimi);
        checkIdentity(list, id, email, name, ch.roll ?? u.roll);
        if (!email && !u.pw && !ch.password) throw Object.assign(new Error('E-postita kontole tuleb määrata parool'), { code: 400 });
        if (u.email !== email) delete u.reset;
        u.email = email;
        u.kasutajanimi = name;
      }
      if (ch.profiil) u.profiil = profile(ch.profiil);
      if (ch.toosoit !== undefined) { if (['jah', 'ei'].includes(ch.toosoit)) u.toosoit = ch.toosoit; else delete u.toosoit; }
      if (ch.nimi !== undefined) u.nimi = String(ch.nimi).slice(0, 80);
      const losingAdmin = (ch.roll !== undefined && ch.roll !== 'admin' && u.roll === 'admin') || (ch.aktiivne === false && u.roll === 'admin');
      if (losingAdmin && admins.length <= 1 && admins[0] && admins[0].id === id) throw Object.assign(new Error('Vähemalt üks aktiivne admin peab jääma'), { code: 400 });
      if (ch.roll !== undefined) u.roll = ch.roll === 'admin' ? 'admin' : 'kasutaja';
      if (Array.isArray(ch.oigused)) u.oigused = cleanRights(ch.oigused);
      if (u.roll !== 'admin' && rightsOf(u).includes('toolinn')) {
        if (ch.linnapiirkonnad !== undefined) u.linnapiirkonnad = cleanCityAreas(ch.linnapiirkonnad);
      } else delete u.linnapiirkonnad;
      if (ch.aktiivne !== undefined) { u.aktiivne = !!ch.aktiivne; if (!u.aktiivne) this.logoutUser(id); }
      if (ch.password) { const r = pwRule(ch.password); if (r) throw Object.assign(new Error(r), { code: 400 }); u.pw = hashPw(ch.password); delete u.reset; }
      save(list); return u;
    },
    remove(id) {
      const list = all(); const u = list.find(x => x.id === id); if (!u) return;
      if (u.roll === 'admin' && list.filter(x => x.roll === 'admin' && x.aktiivne !== false).length <= 1) throw Object.assign(new Error('Viimast admini ei saa kustutada'), { code: 400 });
      save(list.filter(x => x.id !== id)); this.logoutUser(id);
    },
    login(identity, password) {
      const list = all(), name = norm(identity);
      const u = name && list.find(x => x.email === name || x.kasutajanimi === name);
      // ka olematu kasutaja korral sama pikk kontroll (vastuse aeg ei reeda, kas e-post on olemas)
      if (!u || !u.pw) { checkPw(password, DUMMY); return null; }
      if (u.aktiivne === false || !checkPw(password, u.pw)) return null;
      for (const [k, v] of sessions) if (v.exp < Date.now()) sessions.delete(k);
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
    hasSessionKey(key, userId) {
      const session = sessions.get(key);
      return session?.uid === userId && session.exp > Date.now();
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
      if (u.aktiivne === false) { delete u.reset; save(list); throw Object.assign(new Error('Konto on välja lülitatud – pöördu admini poole'), { code: 403 }); }
      u.pw = hashPw(password); delete u.reset; save(list);
      this.logoutUser(u.id);
      return u;
    },
    checkPw
  };
}

module.exports = { makeUsers };
