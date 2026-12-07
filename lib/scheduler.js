'use strict';
// Taustatööde ajastaja: igapäevased tööd kindlal kellaajal (Europe/Tallinn) ja korduvad tööd (iga N minutit).
// Viimase käivituse aeg salvestatakse faili – pärast taaskäivitust ei korrata sama päeva tööd ja vahelejäänud töö tehakse järele.
// Töö viga ei peata serverit: see logitakse ja on näha seisus (status()).
const fs = require('fs');

// Eesti aeg: EET (UTC+2), suveaeg EEST (UTC+3) märtsi viimasest pühapäevast 01:00 UTC kuni oktoobri viimase pühapäevani 01:00 UTC.
// Arvutatakse ise – Synology Node.js-il ei pruugi olla täielikku ICU-d (Intl ajavööndid).
function tallinnOffsetMin(ms) {
  const y = new Date(ms).getUTCFullYear();
  const lastSun = m => { const t = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, t.getUTCDate() - t.getUTCDay(), 1); };
  return ms >= lastSun(2) && ms < lastSun(9) ? 180 : 120;
}
const pad = n => String(n).padStart(2, '0');
function tallinn(ms) {
  const d = new Date(ms + tallinnOffsetMin(ms) * 60000);
  return { date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`, hh: d.getUTCHours(), mm: d.getUTCMinutes(), time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` };
}
// Eesti kohalik kuupäev + kellaaeg → UTC millisekundid
function tallinnToUtc(dateIso, hh, mm) {
  const [y, m, d] = dateIso.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d, hh, mm);
  let ms = base - 120 * 60000; ms = base - tallinnOffsetMin(ms) * 60000;
  return base - tallinnOffsetMin(ms) * 60000;
}
const parseHHMM = v => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(v || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? [+m[1], +m[2]] : null; };

function makeScheduler(opt = {}) {
  const now = opt.now || Date.now;
  const stateFile = opt.stateFile;
  const onError = opt.onError || ((job, e) => console.error(new Date(now()).toISOString(), `Taustatöö „${job}“ ebaõnnestus:`, e && e.message));
  const jobs = new Map();
  let state = {}; let timer = null;
  try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')).jobs || {}; } catch (e) { state = {}; }
  const save = () => {
    if (!stateFile) return;
    try { const t = stateFile + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify({ jobs: state }, null, 1)); fs.renameSync(t, stateFile); } catch (e) { /* seis pole kriitiline */ }
  };

  // job: { name, daily: () => 'HH:MM' | null, every: () => ms | null, run: async ({ now }) => info, catchUpH }
  function add(job) { jobs.set(job.name, job); return api; }
  const addDay = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10); };
  // Järgmine käivitusaeg (ms). Igapäevane töö: täna kell HH:MM; kui see on möödas ja täna pole tehtud, siis kohe
  // (kuni catchUpH tundi hiljem, nt server oli kinni), muidu homme.
  function nextRun(job, t) {
    const st = state[job.name] || {};
    try {
      if (job.daily) {
        const hm = parseHHMM(job.daily()); if (!hm) return null;
        const loc = tallinn(t); const today = tallinnToUtc(loc.date, hm[0], hm[1]);
        if (st.lastDay !== loc.date && t < today + (job.catchUpH || 12) * 3600e3) return today;
        return tallinnToUtc(addDay(loc.date), hm[0], hm[1]);
      }
      if (job.every) { const ev = job.every(); if (!(ev > 0)) return null; return st.last ? st.last + ev : t; }
    } catch (e) { return null; }
    return null;
  }
  const due = (job, t) => { const n = nextRun(job, t); return n !== null && t >= n; };
  async function run(name, why) {
    const job = jobs.get(name); if (!job) throw new Error('Tundmatu töö: ' + name);
    if (job.running) return job.running;
    const t0 = now();
    const st = state[name] = Object.assign({}, state[name], { last: t0, lastDay: tallinn(t0).date, running: true });
    save();
    job.running = (async () => {
      await null; // käivitus pärast job.running omistamist (ka sünkroonse töö puhul)
      try {
        const info = await job.run({ now: t0, why: why || 'ajastus' });
        Object.assign(st, { ok: true, error: '', ms: now() - t0, info: info === undefined ? null : info });
        return info;
      } catch (e) {
        Object.assign(st, { ok: false, error: String(e && e.message || e).slice(0, 500), ms: now() - t0 });
        try { onError(name, e); } catch (x) { /* */ }
        if (why === 'käsitsi') throw e;
        return null;
      } finally { delete st.running; job.running = null; save(); }
    })();
    return job.running;
  }
  async function tick() {
    const t = now(); const started = [];
    for (const job of jobs.values()) {
      let isDue = false; try { isDue = !job.running && due(job, t); } catch (e) { isDue = false; }
      if (isDue) started.push(run(job.name).catch(() => null));
    }
    return Promise.all(started);
  }
  const api = {
    add, run: (name, why) => run(name, why || 'käsitsi'), tick,
    start(ms = 30000) { if (timer) return api; timer = setInterval(() => { tick().catch(e => onError('ajastaja', e)); }, ms); if (timer.unref) timer.unref(); const f = setTimeout(() => tick().catch(() => {}), Math.min(ms, 15000)); if (f.unref) f.unref(); return api; },
    stop() { clearInterval(timer); timer = null; },
    status() {
      const t = now(); const out = {};
      for (const job of jobs.values()) { const st = state[job.name] || {}; const n = nextRun(job, t); out[job.name] = { last: st.last || null, ok: st.ok === undefined ? null : st.ok, error: st.error || '', ms: st.ms || 0, info: st.info || null, running: !!job.running, next: n === null ? null : Math.max(n, t) }; }
      return out;
    },
    reset(name) { delete state[name]; save(); }
  };
  return api;
}

module.exports = { makeScheduler, tallinn, tallinnToUtc, tallinnOffsetMin, parseHHMM };
