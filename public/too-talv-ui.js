(function () {
  'use strict';
  const tz = 'Europe/Tallinn';
  const day = (ms = Date.now()) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: tz });
  const offset = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
  const time = ms => ms ? new Date(ms).toLocaleString('et-EE', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }) : '—';
  const dt = new Intl.NumberFormat('et-EE', { maximumFractionDigits: 1 });
  const number = (n, unit = '') => Number.isFinite(n) ? dt.format(n) + (unit ? ' ' + unit : '') : '—';
  const localHour = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '—';
  const duration = ms => {
    const min = Math.round(ms / 60000);
    if (!min && ms > 0) return '< 1 min';
    const h = Math.floor(min / 60);
    return h ? `${h} h ${min % 60} min` : `${min} min`;
  };
  window.RPETOO_TALV_UI = { day, offset, time, number, localHour, duration };
})();
