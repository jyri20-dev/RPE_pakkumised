'use strict';

const fs = require('node:fs');
const path = require('node:path');
const fmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Tallinn', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const dateTime = ms => fmt.format(ms).replace(',', '').split(' ');
const hours = ms => Math.round(ms / 36000) / 100;
const dateShift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

function makeWorkClock(dir, readJSON, writeJSON) {
  function record(item) {
    if (item.lopp <= item.algas) return;
    fs.mkdirSync(dir, { recursive: true });
    const [date, start] = dateTime(item.algas), [endDate, end] = dateTime(item.lopp);
    const month = date.slice(0, 7), file = path.join(dir, month + '.json');
    const data = readJSON(file, { kuu: month, kirjed: [], failid: [] });
    const key = 'kaart:' + item.id;
    if (data.kirjed.some(row => row.key === key || row.origKey === key)) return;
    const pauseMs = (item.seisakud || []).filter(pause => pause.pohjus === 'puhkepaus')
      .reduce((sum, pause) => sum + Math.max(0, Math.min(item.lopp, pause.lopp) - Math.max(item.algas, pause.algas)), 0);
    data.kirjed.push({
      id: item.id, key, allikas: 'kaart', tootajaId: item.juhtId, loikId: item.loikId,
      worker: item.juht, group: item.loik, date, start, end, endDate,
      hours: hours(Math.max(0, item.lopp - item.algas - pauseMs - (item.soiduMs || 0))), pausid: hours(pauseMs), soiduaeg: hours(item.soiduMs || 0),
      gpsAlgus: item.algas, gpsLopp: item.lopp, tulemus: item.tulemus
    });
    data.ver = (data.ver || 0) + 1;
    writeJSON(file, data);
  }

  function personal(id, t) {
    const [date] = dateTime(t), month = date.slice(0, 7);
    const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
    const monday = dateShift(date, -(weekday + 6) % 7);
    const months = [...new Set([month, monday.slice(0, 7)])];
    const records = months.flatMap(k => readJSON(path.join(dir, k + '.json'), { kirjed: [] }).kirjed)
      .filter(row => row.tootajaId === id && row.date <= date);
    const sum = rows => Math.round(rows.reduce((total, row) => total + (+row.hours || 0), 0) * 100) / 100;
    return {
      nadal: sum(records.filter(row => row.date >= monday)),
      kuu: sum(records.filter(row => row.date.startsWith(month))),
      vahetused: records.slice().sort((a, b) => b.date.localeCompare(a.date) || b.start.localeCompare(a.start)).slice(0, 12)
        .map(row => ({ kuupaev: row.date, algus: row.start, lopp: row.end, tunnid: row.hours, pausid: row.pausid, too: row.group }))
    };
  }
  return { record, personal };
}

module.exports = { makeWorkClock, dateTime };
