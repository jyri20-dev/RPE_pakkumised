'use strict';

const keys = new Map([['tootaja', 'tootajad'], ['brigaad', 'brigaadid'], ['auto', 'autod']]);
const key = (kind, id) => kind + ':' + id;
const getError = (msg, code = 400) => Object.assign(new Error(msg), { code });

function assignmentsFor(data, section, driver) {
  return (section.maarangud || []).filter(item => {
    if (item.liik === 'tootaja') return item.id === driver;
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
    const k = key(liik, id);
    changed.set(k, current.get(k) || { liik, id, alates: new Date().toISOString() });
  }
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
    const car = item.liik === 'brigaad' && data.brigaadid?.find(team => team.id === item.id)?.autoId;
    return car ? [car] : [];
  });
}
module.exports = { vehicleIds, assignmentsFor, replaceAssignments, key, aggregate };
