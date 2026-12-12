'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const TYPES = Object.freeze({
  'lumi': { nimi: 'Tee lükkamata', tase: 'probleem' },
  'libe': { nimi: 'Libe tee', tase: 'oht' },
  'takistus': { nimi: 'Takistus teel', tase: 'oht' },
  'markus': { nimi: 'Märkus', tase: 'info' },
  'soovitus': { nimi: 'Soovitus', tase: 'info' }
});
const STATES = { uus: 'Uus', toos: 'Töös', lahendatud: 'Lahendatud' };
const error = (text, code = 400) => Object.assign(new Error(text), { code });
const inBounds = (p, box) => p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3];
const areaInfo = ({ id, nimi, bbox }) => ({ id, nimi, bbox });

// Kaardiklõps salvestatakse lähimasse kohta lõigul. Vaate pikslitäpsuse tõttu on lubatud väike kõrvalekalle.
function snapToSegment(coords, geometry, radius = 25) {
  const [lat, lng] = coords;
  const x = Math.cos(lat * Math.PI / 180) * 111320;
  const y = 111320;
  let best = null;
  let shortest = radius ** 2;
  for (const line of geometry) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const dx = (b[1] - a[1]) * x, dy = (b[0] - a[0]) * y;
      const px = (lng - a[1]) * x, py = (lat - a[0]) * y;
      const length = dx * dx + dy * dy;
      const t = length ? Math.max(0, Math.min(1, (px * dx + py * dy) / length)) : 0;
      const distance = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (distance <= shortest) {
        shortest = distance;
        best = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      }
    }
  }
  return best && best.map(value => Math.round(value * 1e6) / 1e6);
}

function makeCityFeedback({ dataDir, too, readJSON, writeJSON, now = Date.now }) {
  const file = path.join(dataDir, 'too', 'linnateated.json');
  const config = { liigid: TYPES, olekud: STATES };
  const photos = path.join(dataDir, 'too', 'teate-fotod');
  const photoFile = id => path.join(photos, id + '.jpg');
  const current = () => readJSON(file, []);
  const assigned = (me, data) => data.piirkonnad.filter(row => me.linnapiirkonnad?.includes(row.id));
  const publicReport = (row, isPlanner) => {
    const { id, piirkondId, loikId, loik, asukoht, liik, kirjeldus, olek, aeg, muudetud } = row;
    return { id, piirkondId, loikId, loik, asukoht, liik, kirjeldus, olek, aeg, muudetud, ...(isPlanner ? { esitaja: row.esitaja, allikas: row.allikas } : {}), ...(row.foto ? { foto: '/api/too/linn/foto/' + row.id } : {}) };
  };
  // Võõra piirkonna kohta tagastame sama vastuse nagu tundmatu piirkonna puhul.
  const findArea = (areas, id) => {
    const area = areas.find(item => item.id === id);
    if (!area) throw error('Piirkonda ei leitud', 404);
    return area;
  };
  const limit = 150;
  const sortReports = (a, b) => a.olek === 'lahendatud' && b.olek !== 'lahendatud' ? 1 :
    b.olek === 'lahendatud' && a.olek !== 'lahendatud' ? -1 : b.aeg - a.aeg;

  async function route({ req, res, method, parts, send, readBody, me, A, rights, admin }) {
    const [action, id, extra] = parts.slice(1);
    if (extra) return send(res, 404, { error: 'Tegevust ei leitud' });
    const data = too.load();
    const { linn, muuda, kaik, juht } = rights;
    const q = new URL(req.url, 'http://x').searchParams;

    if (action === 'piirkonnad' && !id && method === 'GET') {
      if (!admin) throw error('Piirkondi määrab administraator', 403);
      return send(res, 200, { piirkonnad: data.piirkonnad.map(areaInfo) });
    }
    if (action === 'kaart' && !id && method === 'GET') {
      if (!linn) throw error('See vaade on mõeldud linna või tellija kontole', 403);
      const areas = assigned(me, data), selected = q.get('piirkond');
      const area = selected ? findArea(areas, selected) : areas[0];
      const types = new Map(data.toolaadid.map(type => [type.id, type.nimi]));
      const loigud = area ? data.loigud.filter(row => row.piirkondId === area.id && row.geom?.length).map(row => ({
        id: row.id, nimi: row.nimi, geom: row.geom, staatus: row.staatus === 'tehtud' ? 'tehtud' : 'ootel',
        liik: types.get(row.toolaadId) || ''
      })) : [];
      return send(res, 200, {
        ...config, piirkonnad: areas.map(areaInfo), piirkond: area?.id || '', loigud,
        teated: area ? current().filter(row => row.piirkondId === area.id && row.esitajaId === me.id)
          .sort(sortReports).slice(0, limit).map(row => publicReport(row, false)) : []
      });
    }
    if (action === 'teated' && !id && method === 'GET') {
      if (!muuda && !kaik && !juht) throw error('Selleks on vaja töökaardi õigusi', 403);
      const area = findArea(data.piirkonnad, q.get('piirkond'));
      const allowed = muuda || kaik ? null : new Set(data.loigud.filter(row => too.canDrive(row, me, data)).map(row => row.id));
      const rows = current().filter(row => row.piirkondId === area.id && (!allowed || (allowed.has(row.loikId) && (row.allikas !== 'tootaja' || row.esitajaId === me.id)))).sort(sortReports);
      return send(res, 200, {
        ...config, aktiivseid: rows.reduce((n, row) => n + (row.olek !== 'lahendatud' ? 1 : 0), 0),
        teated: rows.slice(0, limit).map(row => publicReport(row, muuda))
      });
    }
    if (action === 'foto' && /^[a-f0-9]{16}$/.test(id || '') && method === 'GET') {
      const row = current().find(report => report.id === id && report.foto);
      if (!row || (!muuda && (!juht || row.esitajaId !== me.id))) throw error('Fotot ei leitud', 404);
      const file = photoFile(row.id);
      if (!fs.existsSync(file)) throw error('Fotot ei leitud', 404);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(fs.readFileSync(file));
    }
    if (action === 'tootaja-teade' && !id && method === 'POST') {
      if (!juht || muuda || kaik) throw error('Töötajateateks on vaja töötajaõigust', 403);
      const body = await readBody(req, 900000), live = too.load();
      const line = live.loigud.find(row => row.id === body?.loikId && row.geom?.length && too.canDrive(row, me, live));
      if (!line) throw error('Töölõiku ei leitud', 404);
      const description = typeof body.kirjeldus === 'string' ? body.kirjeldus.trim() : '';
      if (description.length < 3 || description.length > 500) throw error('Lisa 3–500 märgi pikkune kirjeldus');
      if (!['markus', 'takistus'].includes(body.liik)) throw error('Vali teate liik');
      let photo;
      if (body.foto) {
        if (typeof body.foto !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(body.foto)) throw error('Vali JPEG-foto');
        photo = Buffer.from(body.foto.slice('data:image/jpeg;base64,'.length), 'base64');
        if (photo.length < 4 || photo.length > 650000 || photo[0] !== 255 || photo[1] !== 216 || photo.at(-2) !== 255 || photo.at(-1) !== 217) throw error('Foto on liiga suur või vigane');
      }
      const stamp = now(), rows = current();
      const duplicate = rows.find(row => row.esitajaId === me.id && row.loikId === line.id && row.kirjeldus === description && row.liik === body.liik && stamp - row.aeg < 120000);
      if (duplicate) return send(res, 200, { teade: publicReport(duplicate, false) });
      if (rows.filter(row => row.esitajaId === me.id && stamp - row.aeg < 60000).length >= 5) throw error('Proovi minuti pärast', 429);
      const report = { id: crypto.randomBytes(8).toString('hex'), piirkondId: line.piirkondId, loikId: line.id, loik: line.nimi,
        asukoht: line.geom[0][0], liik: body.liik, kirjeldus: description, olek: 'uus', aeg: stamp, muudetud: stamp, esitaja: me.nimi, esitajaId: me.id, allikas: 'tootaja', foto: !!photo };
      if (photo) { fs.mkdirSync(photos, { recursive: true }); fs.writeFileSync(photoFile(report.id), photo, { mode: 0o600 }); }
      writeJSON(file, [report, ...rows]);
      A('Töötaja teade', report.id + ' · ' + line.nimi);
      return send(res, 201, { teade: publicReport(report, false) });
    }
    if (action === 'teated' && !id && method === 'POST') {
      if (!linn) throw error('Teate esitamiseks on vaja linna või tellija kontot', 403);
      const body = await readBody(req, 4096);
      if (!body || typeof body !== 'object') throw error('Teate andmed puuduvad');
      const live = too.load(), area = findArea(assigned(me, live), body.piirkondId);
      const line = live.loigud.find(row => row.piirkondId === area.id && row.id === body.loikId && row.geom?.length);
      if (!line) throw error('Teelõiku ei leitud', 404);
      if (typeof body.liik !== 'string' || !Object.hasOwn(TYPES, body.liik)) throw error('Vali teate liik');
      const description = typeof body.kirjeldus === 'string' ? body.kirjeldus.trim() : '';
      if (description.length < 3 || description.length > 500) throw error('Lisa 3–500 märgi pikkune kirjeldus');
      const coords = body.asukoht;
      if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite) || !inBounds(coords, area.bbox)) throw error('Vali teate asukoht tööpiirkonna kaardil');
      const point = snapToSegment(coords, line.geom);
      if (!point || !inBounds(point, area.bbox)) throw error('Asukoht peab olema valitud teelõigul');
      const stamp = now(), rows = current();
      const duplicate = row => row.esitajaId === me.id && row.loikId === line.id && row.liik === body.liik &&
        row.kirjeldus === description && stamp - row.aeg < 120000 && row.asukoht[0] === point[0] && row.asukoht[1] === point[1];
      const found = rows.find(duplicate);
      if (found) return send(res, 200, { teade: publicReport(found, false) });
      if (rows.filter(row => row.esitajaId === me.id && stamp - row.aeg < 60000).length >= 5) throw error('Saadetud on liiga palju teateid. Proovi minuti pärast.', 429);
      const report = {
        id: crypto.randomBytes(8).toString('hex'), piirkondId: area.id, loikId: line.id, loik: line.nimi,
        asukoht: point, liik: body.liik, kirjeldus: description, olek: 'uus', aeg: stamp, muudetud: stamp, esitaja: me.nimi, esitajaId: me.id
      };
      rows.unshift(report);
      writeJSON(file, rows);
      A('Teehoiatus esitatud', report.id + ' · ' + line.nimi + ' · ' + body.liik);
      return send(res, 201, { teade: publicReport(report, false) });
    }
    if (action === 'teated' && id && method === 'PUT') {
      if (!muuda) throw error('Teate olekut muudab planeerija', 403);
      const body = await readBody(req, 2048);
      if (!body || typeof body !== 'object') throw error('Teate andmed puuduvad');
      if (typeof body.olek !== 'string' || !Object.hasOwn(STATES, body.olek)) throw error('Vigane teate olek');
      const rows = current(), report = rows.find(row => row.id === id);
      if (!report) throw error('Teadet ei leitud', 404);
      if (body.olek !== report.olek) {
        report.olek = body.olek;
        report.muudetud = now();
        writeJSON(file, rows);
        A('Teehoiatuse olek', report.id + ' · ' + body.olek);
      }
      return send(res, 200, { teade: publicReport(report, true) });
    }
    return send(res, 404, { error: 'Tegevust ei leitud' });
  }

  return { route };
}

module.exports = { makeCityFeedback, snapToSegment };
