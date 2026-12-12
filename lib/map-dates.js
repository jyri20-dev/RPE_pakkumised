'use strict';

const TZ = 'Europe/Tallinn';
const DAY = 86_400_000;
const localFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, calendar: 'gregory', numberingSystem: 'latn', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const localParts = ms => Object.fromEntries(localFormat.formatToParts(ms).map(({ type, value }) => [type, value]));
const dayOf = ms => {
  const { year, month, day } = localParts(ms);
  return `${year.padStart(4, '0')}-${month}-${day}`;
};
function dateMs(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return NaN;
  const ms = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? ms : NaN;
}
const moveDay = (day, offset) => new Date(dateMs(day) + offset * DAY).toISOString().slice(0, 10);
const durationDays = (from, to) => (dateMs(to) - dateMs(from)) / DAY + 1;
function localMidnight(day) {
  const utc = dateMs(day), before = utc - 3 * 3600e3;
  if (!Number.isFinite(before)) return NaN;
  const { year, month, day: date, hour, minute, second } = localParts(before);
  const local = `${year.padStart(4, '0')}-${month}-${date}T${hour}:${minute}:${second}Z`;
  return utc - (Date.parse(local) - before);
}

module.exports = { TZ, DAY, dayOf, dateMs, moveDay, durationDays, localMidnight };
