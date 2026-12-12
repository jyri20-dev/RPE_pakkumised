'use strict';

const GAP = 150_000;
const link = (a, b) => b[0] - a[0] <= GAP && Math.hypot((b[1] - a[1]) * 111320, (b[2] - a[2]) * 111320 * Math.cos(a[1] * Math.PI / 180)) <= 500;
const label = (kind, state) => {
  if (state === null) return 'Olek teadmata';
  if (kind === 'sahk') return state ? 'Sahk all' : 'Sahk üleval';
  if (kind === 'puistur') return state ? 'Puistur töötab' : 'Puistur väljas';
  return state ? 'Töösignaal aktiivne' : 'Töösignaal väljas';
};
const evenly = (points, max) => {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]);
};

function summarizeTrack(points, kind, inScope = () => true) {
  const totals = { on: 0, off: 0, unknown: 0 }, intervals = [], paths = [];
  const scope = points.map(inScope);
  for (let i = 0; i + 1 < points.length; i++) {
    if (!scope[i] || !scope[i + 1]) continue;
    const a = points[i], b = points[i + 1], span = b[0] - a[0];
    if (span <= 0) continue;
    const connected = link(a, b), state = connected ? a[5] ?? null : null;
    totals[state === 1 ? 'on' : state === 0 ? 'off' : 'unknown'] += span;
    const prev = intervals.at(-1);
    if (prev?.state === state && prev.to === a[0]) prev.to = b[0];
    else intervals.push({ from: a[0], to: b[0], state, label: label(kind, state) });
    if (!connected) continue;
    const pv = paths.at(-1), coords = [b[1], b[2]];
    if (pv?.state === state && pv.last === a[0]) { pv.points.push(coords); pv.last = b[0]; }
    else paths.push({ state, last: b[0], points: [[a[1], a[2]], coords] });
  }
  const step = Math.max(2, Math.floor(4000 / Math.max(paths.length, 1)));
  const first = scope.indexOf(true), last = scope.lastIndexOf(true);
  return {
    totals, intervals: intervals.slice(-500), intervalCount: intervals.length,
    paths: paths.slice(-2000).map(p => ({ state: p.state, points: evenly(p.points, step) })),
    count: scope.filter(Boolean).length, first: points[first]?.[0], last: last >= 0 ? points[last][0] : undefined
  };
}

function workCoverage({ data, area, series, coverageTogether, radius, threshold }) {
  const rows = [], all = data.loigud.filter(row => row.piirkondId === area.id);
  const types = new Map((data.toolaadid || []).map(t => [t.id, t]));
  for (const row of all) {
    const candidates = series.filter(s => row.autoId ? s.auto.id === row.autoId : row.tehnikaId && (row.komplektiAutod ? row.komplektiAutod.includes(s.auto.id) : s.auto.tehnikaId === row.tehnikaId));
    const points = (row.geom || []).flat();
    let percent = null;
    if (points.length && candidates.some(s => s.points.length)) {
      const bounds = points.reduce(([s, w, n, e], [lat, lon]) => [Math.min(s, lat), Math.min(w, lon), Math.max(n, lat), Math.max(e, lon)], [90, 180, -90, -180]);
      const [s, w, n, e] = bounds, latPad = (radius + 150) / 111320, lonPad = latPad / Math.cos((s + n) / 2 * Math.PI / 180);
      const near = p => p[1] >= s - latPad && p[1] <= n + latPad && p[2] >= w - lonPad && p[2] <= e + lonPad;
      const tracks = candidates.filter(s => s.work.size).map(s => ({ points: s.points, qualifies: p => near(p) && s.work.has(p) }));
      const signalMissing = candidates.some(s => s.signal && !s.points.some(p => p[5] != null));
      const share = tracks.length ? coverageTogether(row.geom, tracks, radius) : 0;
      if (share > 0) percent = share * 100;
      else if (!signalMissing && !candidates.some(s => s.error)) percent = 0;
    }
    const type = types.get(row.toolaadId);
    rows.push({ id: row.id, nimi: row.nimi, toolaad: type?.nimi || 'Määramata tööliik', toolaadId: row.toolaadId,
      kategooria: row.kiht || type?.plaanid?.[row.piirkondId]?.ryhmad?.[row.tehnikaId] || type?.hooldusklass || '', percent, status: percent === null ? 'unknown' : percent >= threshold ? 'done' : percent > 0 ? 'partial' : 'todo' });
  }
  return rows.sort((a, b) => a.nimi.localeCompare(b.nimi, 'et'));
}

module.exports = { summarizeTrack, workCoverage, signalLabel: label };
