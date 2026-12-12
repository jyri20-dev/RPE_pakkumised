'use strict';

const { TZ, dayOf, dateMs, moveDay, durationDays } = require('./map-dates');
const FORECAST = () => process.env.RPE_METEO_URL || 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE = () => process.env.RPE_METEO_ARCHIVE_URL || 'https://archive-api.open-meteo.com/v1/archive';
const FIELDS = {
  temperature_2m: 'temp', dew_point_2m: 'kaste', soil_temperature_0cm: 'pind', precipitation_probability: 'tõenäosus',
  precipitation: 'sadu', rain: 'vihm', showers: 'hoovihm', snowfall: 'lumi', weather_code: 'kood',
  wind_speed_10m: 'tuul', wind_gusts_10m: 'puhang'
};
const freezeCodes = new Set([56, 57, 66, 67]);
const snowCodes = new Set([71, 73, 75, 77, 85, 86]);
const CURRENT = 'temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m';
const finite = n => Number.isFinite(n) ? n : null;
const err = (m, code = 400) => Object.assign(new Error(m), { code });

function risk(row) {
  if (row.temp === null) return { aste: null, pohjus: [] };
  const ground = row.pind ?? row.temp;
  const snow = row.lumi >= .1 || snowCodes.has(row.kood);
  const ice = freezeCodes.has(row.kood) || (ground <= .5 && (row.sadu > 0 || (row.kaste !== null && Math.abs(ground - row.kaste) <= 1)));
  const sleet = snow && row.temp > -.5 && row.temp < 2;
  const wind = row.puhang >= 15;
  return {
    aste: ice || row.lumi >= .5 ? 2 : snow || wind ? 1 : 0,
    pohjus: [ice && 'Libeduse või jäite oht', (snow || sleet) && (sleet ? 'Lörtsi võimalus' : 'Lumesadu'), wind && 'Tugevad tuulepuhangud'].filter(Boolean),
    lumi: snow, jaa: ice
  };
}
function rowsOf(hourly) {
  return (hourly?.time || []).map((aeg, i) => {
    const row = { aeg };
    for (const [field, key] of Object.entries(FIELDS)) row[key] = finite(hourly[field]?.[i]);
    row.risk = risk(row);
    return row;
  });
}
function sum(rows, key) {
  const good = rows.map(r => r[key]).filter(Number.isFinite);
  return good.length ? good.reduce((a, b) => a + b, 0) : null;
}
function daysOf(rows) {
  const groups = new Map();
  for (const row of rows) {
    const day = row.aeg.slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(row);
  }
  return [...groups].map(([day, hours]) => {
    const temp = hours.map(r => r.temp).filter(Number.isFinite), gust = hours.map(r => r.puhang).filter(Number.isFinite);
    const levels = hours.map(r => r.risk.aste).filter(Number.isFinite);
    return { day, min: temp.length ? Math.min(...temp) : null, max: temp.length ? Math.max(...temp) : null,
      lumi: sum(hours, 'lumi'), sadu: sum(hours, 'sadu'), puhang: gust.length ? Math.max(...gust) : null,
      risk: levels.length ? Math.max(...levels) : null };
  });
}
function currentOf(data) {
  const c = data.current;
  if (typeof c?.time !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(c.time)) return null;
  const interval = c.interval > 0 ? c.interval : 900;
  return {
    aeg: c.time, temp: finite(c.temperature_2m), tajutav: finite(c.apparent_temperature),
    tuul: finite(c.wind_speed_10m), puhang: finite(c.wind_gusts_10m), kood: finite(c.weather_code),
    sadu: finite(c.precipitation), lumi: finite(c.snowfall), intervall: interval,
    lumesadu: c.snowfall > 0 || snowCodes.has(c.weather_code),
    tugevLumesadu: c.snowfall * 3600 / interval >= 1 || [75, 86].includes(c.weather_code),
    tugevSadu: c.precipitation * 3600 / interval >= 4,
    jaide: freezeCodes.has(c.weather_code)
  };
}

function makeTalveilm({ now = Date.now, fetchImpl = fetch } = {}) {
  const cache = new Map(), pending = new Map(), readings = new Map();
  function coords([s, w, n, e]) {
    return { latitude: ((s + n) / 2).toFixed(4), longitude: ((w + e) / 2).toFixed(4), timezone: TZ, wind_speed_unit: 'ms' };
  }
  async function get(url, params, needHourly = true) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    const r = await fetchImpl(u, { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) throw err('Ilmateenus vastas veaga (HTTP ' + r.status + ')', 502);
    const data = await r.json();
    if (data.error || (needHourly && !Array.isArray(data.hourly?.time))) throw err('Ilmateenus ei andnud tunniandmeid', 502);
    return data;
  }
  async function current(area) {
    const base = coords(area.bbox), key = [area.id, base.latitude, base.longitude].join('|');
    const previous = readings.get(key);
    if (previous && now() - previous.updated < 3 * 60e3) return previous;
    if (!pending.has(key)) {
      const request = (async () => {
        const row = currentOf(await get(FORECAST(), { ...base, current: CURRENT }, false));
        if (!row) throw err('Ilmateenus ei andnud hetkenäite', 502);
        const old = previous?.current;
        let snowSince;
        if (row.lumesadu && old && old.aeg <= row.aeg) {
          const gap = Date.parse(row.aeg + 'Z') - Date.parse(old.aeg + 'Z');
          if (gap <= 45 * 60e3) snowSince = old.lumesadu ? previous.snowSince : gap > 0 ? row.aeg : undefined;
        }
        const result = { current: row, updated: now(), snowSince, source: 'Open-Meteo' };
        readings.set(key, result);
        if (readings.size > 64) readings.delete(readings.keys().next().value);
        return result;
      })().catch(e => {
        if (previous) return { ...previous, stale: true };
        throw typeof e.code === 'number' ? e : err('Ilma hetkenäite ei saanud laadida.', 502);
      }).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    return pending.get(key);
  }
  async function period(area, { mode = 'live', from, to } = {}) {
    const today = dayOf(now());
    if (!['live', 'day', 'range', 'history'].includes(mode)) throw err('Vali ilmavaade');
    from = mode === 'live' ? today : (from || today);
    to = mode === 'live' ? moveDay(today, 2) : (mode === 'day' ? from : (to || from));
    const length = durationDays(from, to), history = mode === 'history' || (mode === 'day' && from < today);
    if (!(length >= 1 && length <= (history ? 93 : 16))) throw err(history ? 'Vali kuni 93-päevane ajalugu' : 'Vali kuni 16-päevane periood');
    if (history ? to >= today || from < '1940-01-01' : from < today || to > moveDay(today, 15)) {
      throw err(history ? 'Ilmaajaloos vali möödunud kuupäevad' : 'Prognoos on saadaval tänasest kuni 16 päeva ette');
    }
    const [s, w, n, e] = area.bbox;
    const key = [area.id, s, w, n, e, from, to, mode].join('|');
    const saved = cache.get(key);
    if (saved && now() - saved.t < (history ? 60 : 5) * 60e3) return saved.data;
    if (!pending.has(key)) {
      const request = (async () => {
        const base = { ...coords(area.bbox), start_date: from, end_date: to };
        const hourly = Object.keys(FIELDS);
        const archiveFields = hourly.filter(k => !['precipitation_probability', 'soil_temperature_0cm'].includes(k));
        let data, source;
        if (history) {
          // Arhiivil on viivitus; viimased päevad on kaetud jooksva prognoosimudeli tagasivaatega.
          const archiveEnd = moveDay(today, -7);
          const parts = [];
          if (from <= archiveEnd) {
            parts.push({ source: 'Open-Meteo Archive', data: await get(ARCHIVE(), { ...base, end_date: to < archiveEnd ? to : archiveEnd, hourly: archiveFields.join(',') }) });
          }
          if (to > archiveEnd) {
            const first = moveDay(archiveEnd, 1);
            parts.push({ source: 'Open-Meteo Forecast (möödunud päevad)', data: await get(FORECAST(), { ...base, start_date: from > first ? from : first, hourly: hourly.join(',') }) });
          }
          const rows = parts.flatMap(part => rowsOf(part.data.hourly));
          data = { rows, days: daysOf(rows), source: parts.map(part => part.source).join(' ja '), from, to, history };
        } else {
          const raw = await get(FORECAST(), { ...base, hourly: hourly.join(','), ...(mode === 'live' ? { current: CURRENT } : {}) });
          source = 'Open-Meteo Forecast';
          const all = rowsOf(raw.hourly), cur = currentOf(raw);
          const firstHour = cur ? cur.aeg.slice(0, 13) : null;
          const rows = mode === 'live' && firstHour ? all.filter(r => r.aeg.slice(0, 13) >= firstHour).slice(0, 48) : all;
          const near = rows.slice(0, 24);
          data = { rows, days: daysOf(rows), source, from, to, current: cur,
            next: { sadu: sum(near, 'sadu'), lumi: sum(near, 'lumi'), jaaAlgus: rows.find(r => r.risk.jaa)?.aeg,
              lumeAlgus: rows.find(r => r.risk.lumi)?.aeg, tase: rows.length ? Math.max(...rows.map(r => r.risk.aste ?? -1)) : -1 } };
        }
        data.updated = now();
        cache.set(key, { t: now(), data });
        if (cache.size > 64) cache.delete(cache.keys().next().value);
        return data;
      })().catch(e => {
        if (saved) return { ...saved.data, hoiatus: 'Viimane salvestatud ilmavaade. Ilmateenuse värskendus ebaõnnestus.' };
        throw typeof e.code === 'number' ? e : err('Talihoolduse ilmaandmeid ei saanud laadida.', 502);
      }).finally(() => pending.delete(key));
      pending.set(key, request);
    }
    return pending.get(key);
  }
  return { current, period };
}

module.exports = { makeTalveilm, risk };
