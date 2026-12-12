'use strict';
const { createHash, randomBytes } = require('crypto');

const EXPIRES_MS = 60_000;
const canShare = user => !!(user?.aktiivne && user.oigused?.some(right => ['toojuht', 'tookaart', 'toojaotus'].includes(right)));
const hasAssignedDriver = (car, userId) => car.gpsJuhtId === userId && (car.kasutajad || []).includes(userId);
const sessionKey = token => createHash('sha256').update(token).digest('hex');
const invalid = (message, code = 400) => Object.assign(new Error(message), { code });

function makePhoneGps({ too, users, now = Date.now, requiresWork = () => false }) {
  const live = new Map();
  function remove(userId) {
    clearTimeout(live.get(userId)?.timer);
    live.delete(userId);
  }
  const currentCar = (data, share, id) => data.autod.find(car => car.id === share.carId && car.gpsSeos === share.binding && hasAssignedDriver(car, id));

  function positions(data, me, all) {
    if (!live.size) return [];
    const drivers = new Map(users.list().filter(canShare).map(user => [user.id, user.nimi]));
    const rows = [];
    for (const [id, share] of live) {
      const car = currentCar(data, share, id);
      if (!car || !drivers.has(id) || requiresWork(data, car.id, id) || !users.hasSessionKey(share.session, id) || now() - share.point.ms >= EXPIRES_MS) { remove(id); continue; }
      if (!all && id !== me.id) continue;
      rows.push({ autoId: car.id, auto: car.nimi, reg: car.number, allikas: 'telefon', juhtId: id, juht: drivers.get(id), asukoht: share.point });
    }
    return rows;
  }

  async function route({ req, res, send, readBody, parts, method, me, token }) {
    const action = parts[0];
    if (method !== 'POST' || parts.length !== 1 || !['alusta', 'asukoht', 'lopeta'].includes(action)) throw invalid('Ei leitud', 404);
    if (!token) throw invalid('Logi sisse', 403);
    const body = await readBody(req, 2048);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Vigane GPS-päring');
    const session = sessionKey(token);
    const existing = live.get(me.id);
    const owned = existing?.id === body.jagamine && existing?.session === session;
    if (action === 'lopeta') {
      if (owned) remove(me.id);
      return send(res, 200, { ok: true });
    }
    const driver = users.session(token);
    if (driver?.id !== me.id || !canShare(users.pub(driver))) throw invalid('GPS-i jagamiseks vajad kaardiõigust', 403);
    const data = too.load();
    const car = action === 'alusta'
      ? data.autod.find(car => car.id === body.autoId && hasAssignedDriver(car, me.id))
      : (owned && now() - existing.point.ms < EXPIRES_MS && currentCar(data, existing, me.id));
    if (!car) {
      if (owned) remove(me.id);
      throw invalid(action === 'alusta' ? 'Sind pole sellele autole GPS-juhiks määratud' : 'GPS-i jagamine on lõppenud. Alusta uuesti.', action === 'alusta' ? 403 : 409);
    }
    if (requiresWork(data, car.id, me.id)) {
      if (owned) remove(me.id);
      throw invalid('Vali kaardil määratud lõik ja vajuta „Alustasin tööd“.', 409);
    }
    const { lat, lon, accuracy } = body;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) throw invalid('Vigane GPS-asukoht');
    const point = { lat, lon, accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null, ms: now() };
    const id = action === 'alusta' ? randomBytes(16).toString('hex') : existing.id;
    remove(me.id);
    const timer = setTimeout(() => remove(me.id), EXPIRES_MS);
    timer.unref();
    live.set(me.id, { id, session, carId: car.id, binding: car.gpsSeos, point, timer });
    return send(res, 200, action === 'alusta' ? { jagamine: id } : { ok: true });
  }

  function logout(token) {
    if (!token) return;
    const session = sessionKey(token);
    for (const [id, share] of live) if (share.session === session) remove(id);
  }
  return { positions, route, logout };
}

module.exports = { makePhoneGps, canShare, hasAssignedDriver };
