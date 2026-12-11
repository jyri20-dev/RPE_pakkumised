'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PAUSE_REASONS = [
  { id: 'labidatoo', nimi: 'Labidatöö' },
  { id: 'puhkepaus', nimi: 'Puhkepaus' },
  { id: 'muu', nimi: 'Muu põhjus' }
];
const LIVE_MS = 60_000;
const FIX_INTERVAL = 6_000;
const MAX_GAP = 90_000;
const TRACK_LIMIT = 1_200;
const RETENTION_MS = 30 * 24 * 60 * 60_000;
const validId = id => typeof id === 'string' && /^[a-f0-9]{10,32}$/.test(id);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const err = (msg, code = 400) => Object.assign(new Error(msg), { code });
const distance = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));
const cleanNote = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
const activePause = s => s.seisakud.find(pause => pause.lopp === null);
const pendingPause = s => s.seisakud.find(pause => !pause.pohjus);

function makeDriverWork({ dataDir, readJSON, writeJSON, too, users, now = Date.now, idleMs = 5 * 60_000 }) {
  const dir = path.join(dataDir, 'too', 'tooseansid');
  const liveDir = path.join(dir, 'aktiivsed'), historyDir = path.join(dir, 'lopetatud');
  for (const folder of [liveDir, historyDir]) fs.mkdirSync(folder, { recursive: true });
  const livePath = id => path.join(liveDir, digest(id) + '.json');
  const historyPath = id => path.join(historyDir, id + '.json');
  const loadActive = file => {
    const item = readJSON(file, null);
    return item && validId(item.id) && !fs.existsSync(historyPath(item.id)) ? item : null;
  };
  const own = id => loadActive(livePath(id));
  const all = () => fs.readdirSync(liveDir).filter(n => /^[a-f0-9]{64}\.json$/.test(n)).map(n => loadActive(path.join(liveDir, n))).filter(Boolean);
  const save = item => writeJSON(livePath(item.juhtId), item);
  const assigned = (data, section, driver) => !!section && too.assignedTo(data, section, driver);
  const sectionFor = (data, item) => data.loigud.find(section => section.id === item.loikId);
  const enoughAccuracy = point => point.accuracy !== null && point.accuracy <= 55;
  let lastCleanup;
  function cleanup(t) {
    if (lastCleanup !== undefined && t - lastCleanup < 60 * 60_000) return;
    lastCleanup = t;
    const entries = fs.readdirSync(historyDir, { withFileTypes: true })
      .filter(e => e.isFile() && /^[a-f0-9]{24}\.json$/.test(e.name))
      .map(e => path.join(historyDir, e.name))
      .map(file => ({ file, time: fs.statSync(file).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    entries.forEach((entry, i) => { if (i >= 500 || t - entry.time > RETENTION_MS) fs.unlinkSync(entry.file); });
  }
  function trackOf(item) {
    const groups = [];
    for (const point of item.jalg) {
      if (groups.at(-1)?.part !== point.part) groups.push({ part: point.part, coords: [] });
      groups.at(-1).coords.push([point.lat, point.lon]);
    }
    return groups.map(gr => gr.coords);
  }
  function publicItem(item) {
    if (!item) return null;
    const pending = pendingPause(item), jaljed = trackOf(item);
    return {
      id: item.id, loikId: item.loikId, loik: item.loik, piirkondId: item.piirkondId,
      juhtId: item.juhtId, juht: item.juht, autoId: item.autoId,
      algas: item.algas, lopp: item.lopp || null, tulemus: item.tulemus || '',
      viimaneGps: item.point?.ms || null, asukoht: item.point || null,
      seisak: pending || activePause(item) || null, vajabPohjust: !!pending, seisakud: item.seisakud,
      jalg: jaljed.flat(), jaljed
    };
  }
  const reply = (send, res, item) => send(res, 200, { seanss: publicItem(item), pohjused: PAUSE_REASONS, seisakuMs: idleMs });

  function closePause(item, t) {
    const open = activePause(item);
    if (open) open.lopp = t;
  }

  function addFix(item, body, session, t) {
    const { lat, lon, accuracy } = body;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) throw err('Vigane GPS-asukoht');
    const previous = item.point;
    if (previous && t - previous.ms < FIX_INTERVAL) return;
    const point = {
      lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null, ms: t
    };
    if (Number.isFinite(body.speed) && body.speed >= 0 && body.speed <= 80) point.speed = Math.round(body.speed * 3.6);
    item.point = point;
    item.gpsSession = session;
    if (enoughAccuracy(point)) {
      const last = item.jalg.at(-1), gap = !last || t - last.ms > MAX_GAP;
      const gapOrJump = gap || distance(last, point) > 1000;
      const moveThreshold = Math.max(20, Math.min(60, ((item.ankur?.accuracy ?? 10) + (point.accuracy ?? 10)) * .7));
      const moved = !!item.ankur && distance(item.ankur, point) >= moveThreshold;
      if (moved || gap) closePause(item, gap ? last?.ms ?? t : t);
      if (!item.ankur || gapOrJump || moved) item.ankur = point;
      if (!activePause(item) && t - item.ankur.ms >= idleMs) {
        item.seisakud.push({ id: crypto.randomBytes(6).toString('hex'), algas: item.ankur.ms, lopp: null, pohjus: '', markus: '' });
      }
      if (item.jalg.length >= TRACK_LIMIT) {
        item.jalg = item.jalg.filter((_, i) => i % 2 === 0 || i === item.jalg.length - 1);
      }
      item.jalg.push({ ...point, part: (last?.part ?? 0) + Number(gapOrJump) });
    }
    save(item);
  }

  function archive(item, t, result) {
    cleanup(t);
    const last = item.jalg.at(-1);
    closePause(item, last && t - last.ms > MAX_GAP ? last.ms : t);
    item.lopp = t;
    item.tulemus = result;
    delete item.gpsSession;
    delete item.ankur;
    writeJSON(historyPath(item.id), item);
    try { fs.unlinkSync(livePath(item.juhtId)); } catch (e) { /* Arhiivifail välistab aktiivsena kuvamise ka pärast katkestust. */ }
    return item;
  }

  function markDone(item, me, t) {
    let finished = false;
    too.update((data, hist) => {
      const section = sectionFor(data, item);
      if (!assigned(data, section, me.id)) return false;
      finished = true;
      if (section.tehtud?.seanssId === item.id) return false;
      const date = new Date(t).toISOString();
      section.staatus = 'tehtud';
      section.tehtud = { t: date, kes: me.nimi || me.email, seanssId: item.id };
      section.muudetud = date;
      hist(me, 'Töö lõpetatud', section.nimi);
      return true;
    });
    return finished;
  }

  function current(data, me, A, t) {
    const item = own(me.id);
    if (!item || assigned(data, sectionFor(data, item), me.id)) return item;
    archive(item, t, 'maarang-muutunud');
    A?.('Tööseanss peatatud', item.loik);
    return null;
  }

  function canBeTracked(user) {
    return user.aktiivne && user.oigused?.includes('toojuht');
  }
  function positions(data, me, everyone) {
    const items = (everyone ? all() : [own(me.id)]).filter(Boolean);
    if (!items.length) return [];
    const t = now();
    const workers = new Map(users.list().filter(canBeTracked).map(user => [user.id, user.nimi]));
    return items.flatMap(item => {
      if (!item.point || t - item.point.ms >= LIVE_MS || !workers.has(item.juhtId) ||
          !users.hasSessionKey(item.gpsSession, item.juhtId) || !assigned(data, sectionFor(data, item), item.juhtId)) return [];
      const car = data.autod.find(a => a.id === item.autoId);
      return [{
        autoId: item.autoId || item.id, auto: car ? car.nimi : workers.get(item.juhtId), reg: car?.number || '',
        allikas: 'telefon', juht: workers.get(item.juhtId), loikId: item.loikId, tooseanssId: item.id, asukoht: item.point
      }];
    });
  }

  async function route({ req, res, method, parts, me, token, rights, send, readBody, A }) {
    const action = parts[0];
    if (parts.length > 1 || !token) throw err('Ei leitud', 404);
    const t = now();
    if (method === 'GET' && ['aktiivsed', 'ajalugu'].includes(action)) {
      if (!rights.muuda && !rights.kaik) throw err('Pole õigust', 403);
      const data = too.load();
      cleanup(t);
      if (action === 'aktiivsed') {
        const workers = new Set(users.list().filter(canBeTracked).map(user => user.id));
        return send(res, 200, { seansid: all().filter(item => workers.has(item.juhtId) && assigned(data, sectionFor(data, item), item.juhtId)).map(publicItem) });
      }
      // Lühike väljavõte, et jäljed ei koormaks ajaloo nimekirja.
      const recent = fs.readdirSync(historyDir).filter(n => /^[a-f0-9]{24}\.json$/.test(n))
        .map(n => path.join(historyDir, n)).map(file => ({ file, time: fs.statSync(file).mtimeMs }))
        .sort((a, b) => b.time - a.time).slice(0, 100)
        .map(({ file }) => readJSON(file, null)).filter(Boolean).sort((a, b) => b.lopp - a.lopp);
      return send(res, 200, { seansid: recent.map(item => ({
        id: item.id, loikId: item.loikId, loik: item.loik, piirkondId: item.piirkondId, juht: item.juht,
        autoId: item.autoId, algas: item.algas, lopp: item.lopp, tulemus: item.tulemus, seisakud: item.seisakud
      })) });
    }
    if (method === 'GET' && validId(action)) {
      if (!rights.muuda && !rights.kaik) throw err('Pole õigust', 403);
      const item = readJSON(historyPath(action), null);
      if (!item) throw err('Tööseanssi ei leitud', 404);
      return reply(send, res, item);
    }
    if (!rights.juht) throw err('Tööseansiks vajad töötegija õigust', 403);
    if (method === 'GET' && !action) return reply(send, res, current(too.load(), me, A, t));
    if (method !== 'POST' || !['alusta', 'asukoht', 'seisak', 'jatka', 'lopeta'].includes(action)) throw err('Ei leitud', 404);
    const body = await readBody(req, 2048);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw err('Vigane tööseansi päring');
    if (users.session(token)?.id !== me.id) throw err('Logi uuesti sisse', 401);
    const stamp = now(), data = too.load();
    let item = current(data, me, A, stamp);
    if (action === 'alusta') {
      if (item?.loikId === body.loikId) return reply(send, res, item);
      if (item) throw err('Lõpeta eelmine töö enne uue alustamist', 409);
      const section = data.loigud.find(candidate => candidate.id === body.loikId);
      if (!assigned(data, section, me.id)) throw err('See töö ei ole sulle määratud', 403);
      if (!section.geom?.length) throw err('Töölõik peab olema kaardile paigutatud', 409);
      if (section.staatus === 'tehtud') throw err('See töö on juba lõpetatud', 409);
      const workers = new Set(users.list().filter(canBeTracked).map(user => user.id));
      for (const previous of all().filter(s => s.loikId === section.id)) {
        if (workers.has(previous.juhtId) && assigned(data, section, previous.juhtId)) throw err('Selle lõigu tööseanss juba käib', 409);
        archive(previous, stamp, 'maarang-muutunud');
      }
      item = {
        id: crypto.randomBytes(12).toString('hex'), juhtId: me.id, juht: me.nimi,
        loikId: section.id, loik: section.nimi, piirkondId: section.piirkondId, autoId: section.autoId || '',
        algas: stamp, point: null, jalg: [], seisakud: []
      };
      save(item);
      A?.('Töö alustatud', section.nimi);
      return reply(send, res, item);
    }
    if (action === 'lopeta' && !item && validId(body.id)) {
      const previous = readJSON(historyPath(body.id), null);
      if (previous?.juhtId === me.id) return send(res, 200, { seanss: null, lopp: publicItem(previous) });
    }
    if (!item || item.id !== body.id) throw err('Alusta tööd enne GPS-i saatmist või töö muutmist', 409);
    if (action === 'asukoht') {
      addFix(item, body, digest(token), stamp);
    } else if (action === 'seisak') {
      const reason = PAUSE_REASONS.find(p => p.id === body.pohjus);
      const pause = body.seisakId ? item.seisakud.find(p => p.id === body.seisakId) : pendingPause(item) || activePause(item);
      if (!reason) throw err('Vali seisaku põhjus');
      if (!pause) throw err('Aktiivset seisakut ei leitud', 409);
      const note = cleanNote(body.markus);
      if (reason.id === 'muu' && !note) throw err('Kirjelda seisaku muud põhjust');
      pause.pohjus = reason.id;
      pause.markus = note;
      save(item);
      A?.('Seisaku põhjus', `${item.loik} · ${reason.nimi}`);
    } else if (action === 'jatka') {
      if (pendingPause(item)) throw err('Märgi esmalt seisaku põhjus', 409);
      closePause(item, stamp);
      item.ankur = null;
      save(item);
    } else {
      if (pendingPause(item)) throw err('Märgi enne töö lõpetamist seisaku põhjus', 409);
      if (typeof body.tehtud !== 'boolean') throw err('Vali, kas töö sai valmis');
      if (body.tehtud && !markDone(item, me, stamp)) throw err('See töö ei ole enam sulle määratud', 403);
      archive(item, stamp, body.tehtud ? 'tehtud' : 'pooleli');
      A?.(body.tehtud ? 'Töö lõpetatud' : 'Töö lõpetatud pooleli', item.loik);
      return send(res, 200, { seanss: null, lopp: publicItem(item) });
    }
    return reply(send, res, item);
  }
  return { route, positions };
}

module.exports = { makeDriverWork };
