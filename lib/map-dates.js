'use strict';

const TZ = 'Europe/Tallinn';
const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = ms => dayFormat.format(ms);
function dateMs(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return NaN;
  const ms = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : NaN;
}
const moveDay = (day, offset) => new Date(dateMs(day) + offset * DAY).toISOString().slice(0, 10);
const durationDays = (from, to) => (dateMs(to) - dateMs(from)) / DAY + 1;
function localMidnight(day) {
  const utc = dateMs(day), before = utc - 3 * 3600e3;
  const local = new Date(before).toLocaleString('sv-SE', { timeZone: TZ }).replace(' ', 'T');
  return utc - (Date.parse(local + 'Z') - before);
}

module.exports = { TZ, DAY, dayOf, dateMs, moveDay, durationDays, localMidnight };
