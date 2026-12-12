'use strict';

const keys = new Map([['tootaja', 'tootajad'], ['brigaad', 'brigaadid'], ['auto', 'autod']]);
const key = (kind, id) => kind + ':' + id;
const getError = (msg, code = 400) => Object.assign(new Error(msg), { code });

function teamCars(data, id) {
  const b = data.brigaadid?.find(t => t.id === id);
  return b?.autoIds || (b?.autoId ? [b.autoId] : []);
}

function assignmentsFor(data, section, driver) {
  return (section.maarangud || []).filter(item => {
    if (item.liik === 'tootaja') return item.id === driver;
    if (item.liik === 'brigaad' && data.autod.some(a => teamCars(data, item.id).includes(a.id) && a.kasutajad?.includes(driver))) return true;
    const source = item.liik === 'brigaad' ? data.brigaadid : data.autod;
    return source?.some(row => row.id === item.id && (row.kasutajad || []).includes(driver));
  });
}

function replaceAssignments(section, input, data, workers) {
  if (!Array.isArray(input) || input.length > 50) throw getError('Vali kuni 50 töö tegijat');
  const current = new Map((section.maarangud || []).map(item => [key(item.liik, item.id), item]));
  const lists = { tootajad: workers, brigaadid: data.brigaadid, autod: data.autod };
  const changed = new Map();
  for (const { liik, id } of input.map(row => row || {})) {
    const row = lists[keys.get(liik)]?.find(candidate => candidate.id === id);
    if (!row) throw getError('Töötajat, brigaadi või masinat ei leitud');
    if (liik === 'brigaad' && row.autoIds?.length > 1) {
      // Fikseeri masinad töö määramise seisuga. Iga masin vajab eraldi kinnitust.
      for (const car of row.autoIds) {
        const k = key('auto', car);
        changed.set(k,current.get(k) || {liik:'auto', id:car, brigaadId:id, alates:new Date().toISOString()});
      }
      for (const uid of row.kasutajad || []) {
        if (data.autod.some(a => row.autoIds.includes(a.id) && a.kasutajad?.includes(uid))) continue;
        if (!workers.some(u=>u.id===uid)) continue;
        const k = key('tootaja',uid);
        changed.set(k,current.get(k) || {liik:'tootaja', id:uid, brigaadId:id, alates:new Date().toISOString()});
      }
      continue;
    }
    const k = key(liik, id);
    changed.set(k, current.get(k) || { liik, id, alates: new Date().toISOString() });
  }
  if (changed.size>50) throw getError('Vali kuni 50 töö tegijat');
  if (!changed.size) delete section.maarangud;
  else section.maarangud = [...changed.values()];
  if (![...changed.keys()].every(k => current.has(k)) || current.size !== changed.size) {
    section.staatus = 'ootel';
    section.tehtud = null;
    aggregate(section);
  }
}

function aggregate(section) {
  if (!section.maarangud?.length) return;
  const complete = section.maarangud.every(item => item.tehtud);
  section.staatus = complete ? 'tehtud' : 'ootel';
  section.tehtud = complete ? section.maarangud.map(item => item.tehtud).sort((a, b) => b.t.localeCompare(a.t))[0] : null;
}

function vehicleIds(data, section, driver) {
  if (!section.maarangud?.length) return section.autoId ? [section.autoId] : [];
  return assignmentsFor(data, section, driver).flatMap(item => {
    if (item.liik === 'auto') return [item.id];
    return item.liik === 'brigaad' ? teamCars(data, item.id) : [];
  });
}
module.exports = { teamCars, vehicleIds, assignmentsFor, replaceAssignments, key, aggregate };
