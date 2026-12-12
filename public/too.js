// Tööportaal: tööjaotus kaardil (Leaflet). Planeerija valib tänava kaardil – tänav (koos kõnniteedega) värvub kohe tehnika värvi;
// nimekirja objektidele (nt Keila PDF) leitakse tänav nime järgi automaatselt. Vaataja näeb kogu kaarti, juht ainult oma auto lõike.
(function (root) {
  'use strict';
  let X = null, D = null, map = null, segLbl = null, featLayer = null, roadsLayer = null, nameLayer = null, zebraLayer = null, mkLayer = null, segLayer = null, selLayer = null, drawLayer = null, baseLayers = null;
  const S = { layerCars: {}, piirkond: '', hooaeg: '', toolaad: '', drawSurface: null, varvi: 'tehnika', mode: 'vaata', sel: null, draw: [], teed: null, edit: null, lay: { tood: true, margid: true, gps: false, sõidu: false, kõnni: false, pk_linn: false, pk_era: false, plats: false, buss: false, ülek: false, foor: false, asut: false, kataster: false }, taust: '', kihid: null, brush: 'auto', brushCar: '', brushWorker: '', sidewalks: true, thFilter: '', ootel: false, warn: '', pickMode: false, tq: '', pick: new Set(), bulkUndo: null, myI: 0, myUndo: '', segPl: new Map(), undo: null, layers: new Map(), prev: [] };
  // Vaate eelistused (kihid, värvi alus, ainult ootel, piirkond) jäävad selles brauseris meelde
  try { const v = JSON.parse(localStorage.getItem('rpe_kaart_vaade') || '{}'); if (v.lay) for (const k of Object.keys(S.lay)) if (typeof v.lay[k] === 'boolean') S.lay[k] = v.lay[k]; S.ootel = !!v.ootel; if (typeof v.piirkond === 'string') S.piirkond = v.piirkond; if (typeof v.hooaeg === 'string') S.hooaeg = v.hooaeg; if (typeof v.toolaad === 'string') S.toolaad = v.toolaad; } catch (e) { /* Privaatrežiim. */ }
  const saveView = () => { try { localStorage.setItem('rpe_kaart_vaade', JSON.stringify({ lay: S.lay, varvi: S.varvi, ootel: S.ootel, piirkond: S.piirkond, hooaeg: S.hooaeg, toolaad: S.toolaad })); } catch (e) { /* Privaatrežiim. */ } };
  const wayCache = new Map();
  let reportLayer = null, reportPrefs = {}, gpsFilter = null;
  let shiftLayer = null;
  const E = s => X.esc(s);
  const el = id => document.getElementById(id);
  // Kaardi tegevused ja vead salvestuvad serveri logisse (Seaded → Logid → Serveri logi, read algavad „[kaart]“)
  const logAdd = (ok, txt) => { try { X.api('too/logi', { method: 'POST', body: { ok, t: String(txt).slice(0, 400) } }).catch(() => {}); } catch (e) { /* logi pole kriitiline */ } };
  const J = async (p, body, method) => {
    const m = method || (body === undefined ? 'GET' : 'POST'), q = String(p).split('?')[0];
    try { const r = await X.api('too/' + p, m === 'GET' ? {} : { method: m, body: body === undefined ? {} : body }); if (m !== 'GET') logAdd(true, `${m} ${q} – korras`); return r; }
    catch (e) { logAdd(false, `${m} ${q} – ${e && e.message ? e.message : e}`); throw e; }
  };
  const fmtT = s => { const d = new Date(s); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const carOf = id => D.autod.find(a => a.id === id);
  const carName = a => a ? `${a.nimi}${a.number ? ' ' + a.number : ''}` : 'Määramata';
  const thOf = l => { const c = carOf(l.autoId); const id = l.tehnikaId || (c && c.tehnikaId); return D.tehnika.find(t => t.id === id); };
  // Värvimõõde: millise tunnuse järgi lõik kaardil, legendis ja nimekirjas värvitakse
  const GRAY = '#9ca3af', VARV_NIMI = { tehnika: 'tehnika', auto: 'auto', tootaja: 'töötaja', toolaad: 'tööliik', staatus: 'staatus' };
  const palC = i => { const p = D.palett || ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569']; return p[((i % p.length) + p.length) % p.length]; };
  const workerState = l => root.RPETOO_SHIFT?.current()?.loikId === l.id ? { nimi: 'Töös', c: '#b87415' } : l.staatus === 'tehtud' ? { nimi: 'Tehtud', c: '#137b57' } : workerReportArea === l.piirkondId && workerReports.has(l.id) ? { nimi: 'Probleem', c: '#b87415' } : { nimi: 'Tegemata', c: '#c6323a' };
  const dim = l => {
    if (D.roll.juht) return workerState(l);
    const teamIndex = D.brigaadid.findIndex(b=>teamMatches(l,b.id));
    if (teamIndex>=0 && (!thOf(l) || S.filterKind==='team')) {
      const team = D.brigaadid[teamIndex];
      return {id:'team-'+team.id,nimi:team.nimi,c:palC(teamIndex)};
    }
    if (S.varvi === 'staatus') return l.staatus === 'tehtud' ? { id: 't', nimi: 'Tehtud', c: '#16a34a' } : { id: 'o', nimi: 'Ootel', c: '#dc2626' };
    if (S.varvi === 'tootaja') { const drivers = carOf(l.autoId)?.kasutajad || [], id = l.juhtId || (drivers.length === 1 ? drivers[0] : ''), i = (D.kasutajad || []).findIndex(u => u.id === id); return i >= 0 ? { id, nimi: D.kasutajad[i].nimi, c: palC(i) } : { id: '-', nimi: 'Töötaja määramata', c: GRAY }; }
    if (S.varvi === 'toolaad') { const i = D.toolaadid.findIndex(t => t.id === l.toolaadId); return i >= 0 ? { id: l.toolaadId, nimi: D.toolaadid[i].nimi, c: palC(i) } : { id: '-', nimi: 'Tööliik määramata', c: GRAY }; }
    const c = carOf(l.autoId);
    if (S.varvi === 'auto') return c ? { id: c.id, nimi: carName(c), c: c.varv } : { id: '-', nimi: 'Auto määramata', c: GRAY };
    const t = thOf(l); return t ? { id: t.id, nimi: t.nimi, c: t.varv } : c ? { id: 'a' + c.id, nimi: carName(c), c: c.varv } : { id: '-', nimi: 'Tehnika määramata', c: GRAY };
  };
  const colorOf = l => dim(l).c;
  const canEdit = () => D && D.roll.muuda;
  const fmtM = m => m >= 1000 ? (m / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(m) + ' m';
  let viewGeneration = 0, leafletLoad = null, stopDensity = null;
  let weatherTimer = 0, weatherRequest = 0;
  async function view(ctx, workerId, demo) {
    destroy();
    X = ctx;
    const generation = viewGeneration;
    X.app.innerHTML = '<p class="pad">Laen kaarti…</p>';
    const data = await J('andmed');
    if (generation !== viewGeneration) return;
    D = data;
    if (!S.piirkond || !D.piirkonnad.some(p => p.id === S.piirkond)) S.piirkond = (D.piirkonnad[0] || {}).id || '';
    syncSeason();
    try { await ensureLeaflet(); }
    catch (e) { if (generation === viewGeneration) X.app.innerHTML = '<p class="pad" role="alert">Kaardiraamatukogu laadimine ebaõnnestus. Värskenda lehte.</p>'; return; }
    if (generation !== viewGeneration) return;
    const worker = canEdit() && D.kasutajad.find(u => u.id === workerId && u.juht);
    if (worker) S.brushWorker = worker.id;
    drawShell(); initMap(); refreshMap(true);
    if (worker) {
      if (el('t_tools').hidden) el('t_fold').click();
      el('t_work').open = true;
      el('t_season')?.focus({ preventScroll: true });
    }
    if (!D.roll.juht) applyLayers();
    mountHeaderBtn(); cityAlerts();
    if (demo) startDemo();
  }
  function startDemo() {
    if (!map || X.me?.roll !== 'admin' || !canEdit()) return;
    root.RPETOO_DEMO.start(mkBase().main, stripes);
  }
  // „Seaded“ nupp rakenduse päises (konto menüü kõrval), ainult kaardivaates ja muutmisõigusega
  function mountHeaderBtn() {
    unmountHeaderBtn();
    const me = document.querySelector('.app-header .me'); if (!me || !canEdit()) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'st_b'; b.className = 'hdr-set';
    b.setAttribute('aria-haspopup', 'dialog'); b.title = 'Kaardi seaded ja haldus: tööliigid, tehnika, autod, piirkonnad';
    b.innerHTML = '<span aria-hidden="true">⚙︎</span><span class="hdr-set-t">Kaardi seaded</span>';
    b.onclick = () => openSettings();
    me.insertBefore(b, me.firstChild);
  }
  function unmountHeaderBtn() { const b = document.getElementById('st_b'); if (b) b.remove(); }
  function destroy() {
    root.RPETOO_DEMO?.stop();
    S.layerCars = {};
    el('t_modal')?.dispatchEvent(new Event('mapdismiss'));
    root.RPETOO_SHELL?.close();
    viewGeneration++; unmountHeaderBtn();
    el('map_nav_toggle')?.remove();
    root.RPETOO_PHONE_GPS?.destroy();
    root.RPETOO_SHIFT?.destroy();
    root.RPETOO_CITY?.operatorStop();
    stopDensity?.();
    stopDensity = null;
    clearInterval(weatherTimer);
    clearTimeout(layerMoveTimer);
    activeLayerScope = '';
    weatherRequest++;
    el('t_modal')?.remove();
    if (map) map.remove();
    reportLayer = shiftLayer = null; reportPrefs = {}; gpsFilter = null;
    if (root.RPETOO_KAM) root.RPETOO_KAM.destroy();
    if (root.RPETOO_GPS) root.RPETOO_GPS.destroy();
    S.boundary = S.outlinePoints = S.outline = null;
    map = segLbl = featLayer = roadsLayer = nameLayer = zebraLayer = mkLayer = segLayer = selLayer = drawLayer = katLayer = null;
    S.kihid = S.teed = S.sel = S.edit = S.undo = null;
    workerReports.clear(); workerReportArea = '';
    S.draw = []; S.drawSurface = null; S.target = ''; S.brush = 'auto'; S.team = S.brushCar = S.brushWorker = ''; S.mode = 'vaata'; S.layers = new Map(); S.prev = []; wayCache.clear();
  }
  function ensureLeaflet() {
    if (root.L) return Promise.resolve();
    if (!leafletLoad) {
      leafletLoad = new Promise((resolve, reject) => {
        if (!document.querySelector('link[href="/vendor/leaflet/leaflet.css"]')) {
          const style = document.createElement('link');
          style.rel = 'stylesheet'; style.href = '/vendor/leaflet/leaflet.css';
          document.head.appendChild(style);
        }
        const script = document.createElement('script');
        script.src = '/vendor/leaflet/leaflet.js';
        script.onload = resolve;
        script.onerror = () => { script.remove(); leafletLoad = null; reject(new Error('Leafleti laadimine ebaõnnestus')); };
        document.head.appendChild(script);
      });
    }
    return leafletLoad;
  }
  const curArea = () => D.piirkonnad.find(p => p.id === S.piirkond);
  const workSeason = tool => tool?.hooaeg || 'aastaring';
  const seasonTools = () => D.toolaadid.filter(t => !S.hooaeg || workSeason(t) === S.hooaeg);
  function plannedCars() {
    const plan=planForWork(), kits=plan.komplektid || {};
    const byCar=new Map();
    for (const [type,kit] of Object.entries(kits)) {
      if (!plan.tehnika?.includes(type)) continue;
      for (const [id,ids] of Object.entries(kit.autod)) byCar.set(id,{tehnikaId:type,kasutajad:ids});
    }
    return D.autod.filter(a=>byCar.has(a.id) || (!kits[a.tehnikaId] &&
      (plan.autod?.includes(a.id) || plan.tehnika?.includes(a.tehnikaId)))).map(a=>({...a,...byCar.get(a.id)}));
  }
  const planForWork = () => D.toolaadid.find(t => t.id === S.toolaad)?.plaanid?.[S.piirkond] || {};
  function syncSeason() {
    if (!Object.hasOwn(D.hooajad, S.hooaeg)) S.hooaeg = '';
    if (!S.hooaeg || S.toolaad && !seasonTools().some(t => t.id === S.toolaad)) S.toolaad = '';
  }
  const inArea = () => {
    const allowed = new Set(seasonTools().map(t => t.id));
    return D.loigud.filter(l => l.piirkondId === S.piirkond && (D.roll.juht ||
      (S.toolaad ? l.toolaadId === S.toolaad : !S.hooaeg || allowed.has(l.toolaadId))));
  };
  const inWork = () => {
    const tool = defaultTool();
    return inArea().filter(l => (!S.toolaad && !S.hooaeg) || !tool || l.toolaadId === tool);
  };
  const teamMatches = (l,id) => l.maarangud?.some(m=>m.brigaadId===id || m.liik==='brigaad' && m.id===id);
  const populated = b => b.kasutajad?.length || b.autoIds?.length || b.autoId;
  const matchesFilter = l => !S.thFilter || (S.filterKind==='team' ? teamMatches(l,S.thFilter) :
    thOf(l)?.id===S.thFilter || l.maarangud?.some(m=>m.liik==='auto' && carOf(m.id)?.tehnikaId===S.thFilter));
  const base = () => inArea().filter(matchesFilter);
  const visible = () => base().filter(l => !S.ootel || S.mode === 'vali' || l.staatus !== 'tehtud');
  const defaultTool = () => S.toolaad || (seasonTools().find(t => /kergliiklus/.test(t.nimi)) || seasonTools()[0] || {}).id;

  // ---------- nimed ja tänavate valik ----------
  const SIDEW = new Set(['footway', 'cycleway', 'path', 'pedestrian', 'steps']);
  const norm = s => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\bmnt\b/g, 'maantee').replace(/\bpst\b/g, 'puiestee').replace(/\btn\b/g, 'tänav').replace(/\b(kahepoolne|kõnnitee|kõnniteed|kergliiklustee|jalgtee|kinnistu|sillaga|plats|piirkond|tänav)\b/g, ' ').replace(/[.,;:–—-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const lenM = g => { let s = 0; for (let i = 1; i < g.length; i++) { const dy = (g[i][0] - g[i - 1][0]) * 111320, dx = (g[i][1] - g[i - 1][1]) * 111320 * Math.cos(g[i][0] * Math.PI / 180); s += Math.hypot(dx, dy); } return s; };
  function indexTeed(t) {
    const byName = new Map(), ends = new Map(); const key = p => p[0].toFixed(5) + ',' + p[1].toFixed(5);
    for (const w of t.teed) {
      if (w.n) (byName.get(w.n) || byName.set(w.n, []).get(w.n)).push(w);
      if (SIDEW.has(w.h) && !w.n) for (const p of [w.g[0], w.g[w.g.length - 1]]) (ends.get(key(p)) || ends.set(key(p), []).get(key(p))).push(w);
    }
    return { teed: t.teed, byName, ends, key };
  }
  // tänava lähedal kulgevad kõnni- ja kergliiklusteed (≥70% punktidest ≤22 m tänavast)
  function nearFoot(ways) {
    const pts = ways.flatMap(x => x.g); if (!pts.length) return [];
    const la0 = pts.reduce((s, p) => s + p[0], 0) / pts.length, kx = 111320 * Math.cos(la0 * Math.PI / 180), ky = 111320, P = p => [p[1] * kx, p[0] * ky];
    const segs = []; for (const x of ways) for (let i = 1; i < x.g.length; i++) segs.push([P(x.g[i - 1]), P(x.g[i])]);
    let mnLa = 90, mxLa = -90, mnLn = 180, mxLn = -180; for (const p of pts) { mnLa = Math.min(mnLa, p[0]); mxLa = Math.max(mxLa, p[0]); mnLn = Math.min(mnLn, p[1]); mxLn = Math.max(mxLn, p[1]); }
    const pad = 0.0004, out = [];
    const d2 = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy; let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); const qx = a[0] + t * dx - p[0], qy = a[1] + t * dy - p[1]; return qx * qx + qy * qy; };
    for (const f of S.teed.teed) {
      if (!SIDEW.has(f.h) || f.k === 'crossing' || ways.includes(f)) continue;
      if (f.g.every(p => p[0] < mnLa - pad || p[0] > mxLa + pad || p[1] < mnLn - pad || p[1] > mxLn + pad)) continue;
      let near = 0; for (const p of f.g) { const q = P(p); for (const s of segs) if (d2(q, s[0], s[1]) <= 484) { near++; break; } }
      if (near / f.g.length >= 0.7 && lenM(f.g) >= 8) out.push(f);
    }
    return out;
  }
  function chain(w) { // nimeta kõnnitee: ühendatud teelõigud, kuni hargnemiseni
    const out = [w], seen = new Set([w.i]), q = [w];
    while (q.length && out.length < 80) { const f = q.shift(); for (const p of [f.g[0], f.g[f.g.length - 1]]) { const lst = S.teed.ends.get(S.teed.key(p)) || []; if (lst.length === 2) { const o = lst[0] === f ? lst[1] : lst[0]; if (o && !seen.has(o.i)) { seen.add(o.i); out.push(o); q.push(o); } } } }
    return out;
  }
  function collect(w) {
    const ck = w.i + (S.sidewalks ? 's' : ''); if (wayCache.has(ck)) return wayCache.get(ck);
    let ways;
    if (w.n) { ways = S.teed.byName.get(w.n).slice(); if (S.sidewalks && !SIDEW.has(w.h)) for (const e of nearFoot(ways)) if (!ways.includes(e)) ways.push(e); }
    else if (SIDEW.has(w.h)) ways = chain(w); else ways = [w];
    const r = { nimi: w.n || '', ways, m: Math.round(ways.reduce((s, x) => s + lenM(x.g), 0)) }; wayCache.set(ck, r); return r;
  }
  function candidates(name) {
    const k = norm(name); if (!k) return { ex: [], pre: [] };
    const ls = S.toolaad || S.hooaeg ? inWork() : inArea(); const pick = a => { const free = a.filter(l => !l.geom.length); return free.length ? free : a; };
    const ex = ls.filter(l => norm(l.nimi) === k), pre = ls.filter(l => { const n = norm(l.nimi); return n !== k && n && (n.startsWith(k + ' ') || k.startsWith(n + ' ')); });
    return { ex: pick(ex), pre: pick(pre) };
  }

  // ---------- kest ----------
  const commandIcon = path => `<svg class="map-command-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  function drawShell() {
    X.app.innerHTML = `<div class="tw${D.roll.juht ? ' tw-driver' : ''}">
      <header class="map-toolbar map-cover">
        <div class="map-heading">
          <button type="button" class="map-control" id="t_fold" aria-controls="t_tools" aria-expanded="true"></button>
          <h1>${D.roll.juht ? 'Minu tööd' : 'Kaart'} <span id="t_area"></span></h1><button type="button" id="t_loc" aria-label="Minu asukoht" title="Minu asukoht" style="border-radius:50%;min-width:36px;width:36px;height:36px;padding:0;font-size:23px">◎</button>
          <small class="map-version">v${E(document.querySelector('meta[name="rpe-version"]')?.content || '')}</small>
        </div>
        <div class="map-commands">
          <button type="button" class="map-control" id="t_mobile_options" aria-controls="t_bar" aria-expanded="false">Valikud</button>
          <button type="button" class="map-control" id="t_density" aria-pressed="false" aria-label="Kompaktne vaade" title="Kompaktne vaade">${commandIcon('M2.5 4h11m-11 4h11m-11 4h11')}Kompaktne</button>
          <section id="t_bar" class="map-bar" aria-label="Kaardikihid, taust ja failid"></section>
        </div>
      </header>
      <aside class="map-tools" id="t_tools" aria-label="Kaardi tööriistad">
        <details id="tside" class="map-work">
          <summary id="t_area_toggle"><span class="mt-ic" aria-hidden="true">⌖</span><span class="mt-t">Piirkonnad</span><span id="t_area_current" class="area-current"></span></summary>
          <div id="t_area_fields"></div>
        </details>
        <div id="t_work_area"></div>
      </aside>
      <div class="map-stage">
        <div id="tmap" role="region" aria-label="Piirkonna kaart"></div>
        ${canEdit() ? '<button type="button" class="pri" id="t_draw_open" hidden>Joonise andmed</button>' : ''}
        <div id="t_wx"></div><section id="t_cam" aria-label="Kaamerad" hidden></section><aside id="t_city_alerts" aria-label="Teehoiatused" hidden></aside><section id="t_pl" role="status" hidden></section><section id="t_leg" aria-labelledby="t_leg_title" hidden></section><div id="t_cand"></div>
      </div>
      <footer class="map-status">
        <p id="t_tot" role="status"></p>
        ${D.roll.kaik ? '<div class="map-report-actions"><button type="button" class="pg_f" id="t_shift_ops" aria-haspopup="dialog">Töökäik</button><button type="button" class="pg_f" id="t_shift_off" hidden>Peida tööjälg</button><button type="button" class="pg_f" id="t_report" aria-haspopup="dialog">Tööde ülevaade</button><details id="t_report_legend" hidden><summary>Ajalookihi legend</summary><div></div></details><button type="button" class="pg_f" id="t_report_off" hidden>Peida ajalookiht</button><small id="t_report_label"></small></div>' : ''}
        ${D.roll.juht ? '<section id="t_shift" aria-label="Aktiivne töö" hidden></section>' : ''}
        <div id="t_phone_share" class="map-phone-share" hidden>
          <span role="status"></span><button type="button" aria-haspopup="dialog">Jaga GPS-i</button>
        </div>
      </footer>
    </div>`;
    const areas = el('tside');
    let collapsed = false;
    try { collapsed = localStorage.getItem('rpe_kaart_piirkonnad_peidus') === '1'; } catch (e) { /* Privaatrežiim. */ }
    areas.open = !collapsed;
    areas.ontoggle = () => {
      try { localStorage.setItem('rpe_kaart_piirkonnad_peidus', areas.open ? '0' : '1'); } catch (e) { /* Privaatrežiim. */ }
    };
    if (el('t_draw_open')) el('t_draw_open').onclick = () => {
      if (el('t_tools').hidden) el('t_fold').click();
      el('d_save')?.focus();
    };
    if (el('t_report')) el('t_report').onclick = openReport;
    if (el('t_report_off')) el('t_report_off').onclick = clearReport;
    if (el('t_shift_ops')) el('t_shift_ops').onclick = shiftOverview;
    if (el('t_shift_off')) el('t_shift_off').onclick = () => drawShiftTrace(null);
    mobileMapControls();
    side(); bar(); densityInit(); foldInit(); phoneGpsMount();
    if (!D.roll.juht) {
      weather(); weatherTimer = setInterval(() => { if (!document.hidden) weather(true); }, 5 * 60e3);
    }
  }
  function mobileMapControls() {
    const nav = document.querySelector('.app-header .me');
    if (nav) {
      const menu = document.createElement('button');
      menu.id = 'map_nav_toggle'; menu.type = 'button'; menu.textContent = 'Menüü';
      menu.setAttribute('aria-controls', 'nav'); menu.setAttribute('aria-expanded', 'false');
      menu.onclick = () => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') === 'false'));
      nav.prepend(menu);
    }
    const options = el('t_mobile_options');
    options.onclick = () => {
      const open = options.getAttribute('aria-expanded') === 'false';
      if (!open) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      options.setAttribute('aria-expanded', String(open));
      if (!open) options.focus();
    };
    el('tmap').addEventListener('pointerdown', () => {
      el('map_nav_toggle')?.setAttribute('aria-expanded', 'false');
      options.setAttribute('aria-expanded', 'false');
    });
  }
  function resizeMapLayout(w) {
    if (!map) return;
    requestAnimationFrame(() => {
      if (!map || !w.isConnected) return;
      map.invalidateSize();
      placeLegend();
    });
  }
  function densityInit() {
    const b = el('t_density'), w = b.closest('.tw');
    const smaller = matchMedia('(max-height: 950px), (max-width: 800px)');
    let preference = null;
    try { preference = localStorage.getItem('rpe_kaart_tihedus'); } catch (e) { /* Privaatrežiim. */ }
    const apply = () => {
      const compact = preference === null ? smaller.matches : preference === '1';
      w.classList.toggle('compact', compact);
      b.setAttribute('aria-pressed', String(compact));
      resizeMapLayout(w);
    };
    b.onclick = () => {
      preference = w.classList.contains('compact') ? '0' : '1';
      try { localStorage.setItem('rpe_kaart_tihedus', preference); } catch (e) { /* Privaatrežiim. */ }
      apply();
    };
    smaller.addEventListener('change', apply);
    stopDensity = () => smaller.removeEventListener('change', apply);
    apply();
  }
  function foldInit() {
    const b = el('t_fold'), tools = el('t_tools'), w = tools.parentElement;
    const compact = matchMedia('(max-width: 800px)');
    const key = () => D.roll.juht ? 'too_fold_worker' : compact.matches ? 'too_fold_phone' : 'too_fold';
    let preference = null;
    try { preference = localStorage.getItem(key()); } catch (e) { /* Privaatrežiim. */ }
    const set = fold => {
      w.classList.toggle('fold', fold);
      tools.hidden = fold;
      const label = D.roll.juht ? (fold ? 'Näita tööde nimekirja' : 'Peida tööde nimekiri') : fold ? 'Näita tööriistu' : 'Peida tööriistad';
      b.innerHTML = `<span class="pane-icon" aria-hidden="true"></span><span class="fold-label">${label}</span><span class="fold-label-short" aria-hidden="true">${D.roll.juht ? 'Tööd' : 'Tööriistad'}</span>`;
      b.setAttribute('aria-label', label);
      b.title = label;
      b.setAttribute('aria-expanded', String(!fold));
      resizeMapLayout(w);
    };
    b.onclick = () => {
      const fold = !tools.hidden;
      try { localStorage.setItem(key(), fold ? '1' : '0'); } catch (e) { /* Privaatrežiim. */ }
      set(fold);
    };
    set(preference === null ? compact.matches && !D.roll.juht : preference === '1');
  }
  // Liiklusmärkide osa (külgriba sektsioon, kaardikiht, märkide joonistus) on vaikimisi peidus; lüliti: Seaded → Kaart
  const signsOn = () => { try { return localStorage.getItem('rpe_kaart_margid') === '1'; } catch (e) { return false; } };
  const roadClass = l => {
    const tool=D.toolaadid.find(t=>t.id===l.toolaadId);
    return l.kiht || tool?.plaanid?.[l.piirkondId]?.ryhmad?.[l.tehnikaId] || tool?.hooldusklass;
  };
  const LAYERS = [
    { k: 'tood', t: 'Töölõigud', c: '#16a34a', ic: 'line' },
    { k: 'margid', t: 'Liiklusmärgid', c: '#d52b1e', mk: 'sg', mark: '' },
    { k: 'gps', t: 'Autod reaalajas (GPS)', c: '#0284c7', mk: 'gp', mark: '▲' },
    { k: 'sõidu', t: 'Sõiduteed', c: '#335b91', ic: 'line' },
    { k: 'kõnni', t: 'Kõnni- ja kergliiklusteed', c: '#ac426d', ic: 'dash' },
    { k: 'pk_linn', t: 'Linna parklad', c: '#286e98', ic: 'fill' },
    { k: 'pk_era', t: 'Era parklad', c: '#7762a4', ic: 'fill' },
    { k: 'plats', t: 'Platsid', c: '#aa5b27', ic: 'fill' },
    { k: 'buss', t: 'Bussipeatused', c: '#276951', mk: 'bs', mark: 'B' },
    { k: 'ülek', t: 'Ülekäigurajad', c: '#af7714', mk: 'zb', ic: 'dash' },
    { k: 'foor', t: 'Foorid', c: '#9e444d', mk: 'fo' },
    { k: 'asut', t: 'Koolid, lasteaiad, haiglad ja päästeasutused', c: '#665198', mk: 'as', mark: 'K', legend: 'Kool (K), lasteaed (L), haigla (H), päästeasutus (P)' },
    { k: 'kataster', t: 'Katastripiirid', c: '#827259', ic: 'boundary' }
  ];
  const layerColors = Object.fromEntries(LAYERS.map(layer => [layer.k, layer.c]));
  const sw = (c, ic) => `<i class="sw2 ${ic}" style="--c:${c}" aria-hidden="true"></i>`;
  const mkH = (cls, txt = '') => `<span class="mk ${cls}" aria-hidden="true">${txt}</span>`;
  const layerSymbol = l => l.mk ? mkH(l.mk, l.mark) : sw(l.c, l.ic);
  function cnt(k) {
    if (k === 'margid') return areaSigns().length || '';
    if (k === 'gps') return root.RPETOO_GPS ? root.RPETOO_GPS.count() : '';
    if (k === 'tood') return visible().filter(l => l.geom.length).length || '';
    if (['sõidu', 'kõnni', 'ülek'].includes(k) && S.teed) { const t = S.teed.teed; return k === 'sõidu' ? t.filter(w => !SIDEW.has(w.h)).length : k === 'ülek' ? t.filter(w => w.k === 'crossing').length + (S.kihid ? S.kihid.items.filter(x => x.t === 'ul').length : 0) : t.filter(w => SIDEW.has(w.h) && w.k !== 'crossing').length; }
    if (!S.kihid) return ''; const it = S.kihid.items;
    return { pk_linn: it.filter(x => x.t === 'pk' && x.a === 'linn').length, pk_era: it.filter(x => x.t === 'pk' && x.a === 'era').length, plats: it.filter(x => x.t === 'pl').length, buss: it.filter(x => x.t === 'bp').length, foor: it.filter(x => x.t === 'fo').length, asut: it.filter(x => x.t === 'as').length }[k] ?? '';
  }
  function bar() {
    const host = el('t_bar'); if (!host) return;
    if (D.roll.juht) return;
    if (!el('t_bg')) {
      const bgOpts = ['tasuta', 'voti'].map(g => {
        const options = D.taustad.filter(x => x.valmis && (g === 'voti' ? x.g === 'voti' : x.g !== 'voti'));
        return options.length ? `<h4>${g === 'voti' ? 'API võtmega' : 'Võtmeta'}</h4>${options.map(x => `<label class="ddr"><input type="radio" name="t_bg" value="${E(x.id)}"><span class="ddt">${E(x.nimi)}</span></label>`).join('')}` : '';
      }).join('');
      const menu = (k, label, shortLabel, icon, body, detail = '') => `<section class="map-layer-tools map-dd"><h2><button type="button" id="${k}_b" class="ddb map-control" aria-label="${label}" aria-controls="${k}_p" aria-expanded="false" ${detail ? `aria-describedby="${detail}"` : ''}>${commandIcon(icon)}<span class="map-label">${label}</span><span class="map-label-short" aria-hidden="true">${shortLabel}</span>${detail ? `<span class="ddn" id="${detail}"></span>` : ''}</button></h2><div id="${k}_p" class="ddpanel" hidden>${body}</div></section>`;
      host.innerHTML = menu('dd', 'Kaardikihid', 'Kihid', 'm1.5 5.5 6.5-3 6.5 3-6.5 3zm0 3 6.5 3 6.5-3m-13 3 6.5 3 6.5-3', `
          <div class="map-layer-list">${LAYERS.filter(l => l.k !== 'margid' || signsOn()).map(l => `<label class="ddr">
            <input type="checkbox" data-ly="${l.k}"><span class="map-layer-symbol">${layerSymbol(l)}</span>
            <span class="ddt">${l.t}</span><span class="ddc" aria-hidden="true"></span>
          </label>`).join('')}</div>
          <p id="dd_kat_zoom" hidden>Katastripiirid ilmuvad lähemale suumides.</p>
          <div class="ddf">
            <button type="button" id="dd_off">Peida kõik</button>
            <button type="button" id="dd_leg" aria-controls="t_leg" aria-expanded="false">Legend</button>
            <button type="button" id="dd_ref">Värskenda kihte</button>
          </div>`, 'dd_n')
        + menu('bg', 'Taustakaart', 'Taust', 'M1.5 4.5 6 2.5l4 2 4.5-2v9L10 13.5l-4-2-4.5 2zm4.5-2v9m4-7v9', `<div class="map-layer-list" id="t_bg">${bgOpts}</div>`, 'bg_n')
        + menu('ax', 'Import ja eksport', 'Failid', 'M5 2.5v10m-3-3 3 3 3-3m3 4v-10m-3 3 3-3 3 3', '');
      el('t_bg').onchange = e => { if (e.target.name === 't_bg') switchBase(e.target.value); };
      const MENUS = ['dd', 'bg', 'ax'];
      const shut = (except) => { for (const k of MENUS) { const p = el(k + '_p'); if (k !== except && p && !p.hidden) { p.hidden = true; el(k + '_b').setAttribute('aria-expanded', 'false'); } } };
      for (const k of MENUS) if (el(k + '_b')) {
        el(k + '_b').onclick = () => {
          const panel = el(k + '_p'), open = panel.hidden; shut(k);
          if (open && k === 'ax') exportMenu();
          panel.hidden = !open; el(k + '_b').setAttribute('aria-expanded', String(open));
          if (open) { const f = panel.querySelector('input:checked, input, button, a'); if (f && !matchMedia('(pointer: coarse)').matches) f.focus(); }
        };
        el(k + '_b').closest('section').addEventListener('focusout', e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) shut(); });
        el(k + '_p').addEventListener('click', e => {
          if (!e.target.closest('button, a[href]') || e.target.closest('.ddf, .map-layer-list')) return;
          shut();
          if (!el('t_modal')) el(k + '_b').focus();
        });
      }
      if (!window.__ddClose) { window.__ddClose = true;
        document.addEventListener('click', e => { const t = el('t_bar'); if (t && !t.contains(e.target)) shut(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') { const open = MENUS.find(k => el(k + '_p') && !el(k + '_p').hidden); if (open) { shut(); el(open + '_b').focus(); } } }); }
      host.querySelectorAll('[data-ly]').forEach(c => c.onchange = () => {
        S.lay[c.dataset.ly] = c.checked;
        const layerChoice={'sõidu':'tee','kõnni':'konnitee',pk_linn:'pk_linn',pk_era:'pk_era',plats:'plats',buss:'peatus','ülek':'ylekaik',foor:'foor',asut:'asut'}[c.dataset.ly];
        if (layerChoice && c.checked && !S.draw.length && paintGroups().includes(layerChoice)) {
          S.paintLayer=layerChoice; S.drawSurface=null;
          if (S.mode==='vali' || S.mode==='joonista') { S.found=null; showSel(); side(); }
        }
        if (c.dataset.ly === 'gps') gpsFilter = null;
        if (c.dataset.ly === 'tood') refreshMap();
        bar();
        return applyLayers(true);
      });
      el('dd_off').onclick = () => {
        for (const k of Object.keys(S.lay)) S.lay[k] = false;
        refreshMap();
        bar();
        return applyLayers(true);
      };
      el('dd_ref').onclick = () => applyLayers(true, true);
      el('dd_leg').onclick = () => legend(undefined, false, el('dd_leg'));
    }
    const n = Object.values(S.lay).filter(Boolean).length;
    el('dd_n').textContent = n === 1 ? '1 kiht' : n + ' kihti';
    const ct = curTaust();
    host.querySelectorAll('input[name=t_bg]').forEach(r => { r.checked = r.value === ct.id; });
    el('bg_n').textContent = ct.nimi.replace(/\s*\(.*\)\s*$/, '');
    el('bg_b').title = ct.nimi;
    host.querySelectorAll('[data-ly]').forEach(c => {
      c.checked = S.lay[c.dataset.ly];
      c.closest('label').querySelector('.ddc').textContent = cnt(c.dataset.ly);
    });
    mapLayerHints();
    totals(); saveView();
  }
  function mapLayerHints() {
    const note = el('dd_kat_zoom');
    const minZoom = D.katted?.find(x => x.id === 'kataster')?.kihid?.[0]?.minZoom || 14;
    if (note) note.hidden = !S.lay.kataster || !map || map.getZoom() >= minZoom;
  }
  const areaKey = () => JSON.stringify(curArea()?.bbox || []);
  const wideArea = () => !!curArea() && root.RPETOO_ALA.large(curArea().bbox);
  const scopeMessages = {
    outside: 'Liiguta kaart tagasi tööpiirkonda, et näha teid ja objekte.',
    zoom: 'Suurenda tööala vaadet, et näha teid ja objekte.'
  };
  function layerScope() {
    const key = S.piirkond + ':' + areaKey();
    if (!map || !wideArea()) return { key };
    const b = map.getBounds();
    const scope = root.RPETOO_ALA.viewport(curArea().bbox, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]);
    return { ...scope, key: key + ':' + (scope.reason || scope.bbox.join(',')) };
  }
  let layerGeneration = 0, layerMoveTimer = 0, activeLayerScope = '';
  async function applyLayers(_keepOpen, refresh) {
    if (!map) return;
    const generation = ++layerGeneration, viewMap = map, id = S.piirkond, scope = layerScope(), layers = S.lay;
    const shifted = activeLayerScope !== scope.key;
    if (shifted) {
      activeLayerScope = scope.key;
      S.teed = S.kihid = S.found = S.hoverW = null;
      wayCache.clear();
    }
    const needRoads = !!id && (layers.sõidu || layers.kõnni || layers.ülek || S.mode === 'vali' || S.mode === 'joonista');
    const needItems = !!id && (layers.pk_linn || layers.pk_era || layers.plats || layers.buss || layers.ülek || layers.foor || layers.asut);
    const current = () => generation === layerGeneration && map === viewMap && layerScope().key === scope.key;
    const drawable = () => { drawRoads(); drawFeat(); drawZebra(); drawSigns(); gpsSync(); };
    drawable();
    syncKat();
    if (scope.reason || (!needRoads && !needItems)) {
      if (shifted && S.mode === 'vali' && el('t_pan')) { el('t_pan').innerHTML = editorHtml(); bindSide(); }
      bar();
      showErr((needRoads || needItems) ? scopeMessages[scope.reason] : '', 'info');
      return;
    }
    if (shifted) showErr('');
    const tot = el('t_tot');
    if (tot && ((needRoads && !S.teed) || (needItems && !S.kihid) || refresh)) tot.textContent = 'Laen teid ja kihte…';
    const load = async fn => {
      try {
        const warning = await fn(refresh);
        if (current()) drawable();
        return { warning };
      } catch (e) { return { error: e.message }; }
    };
    const results = await Promise.all([needRoads ? load(loadTeed) : {}, needItems ? load(loadKihid) : {}]);
    if (!current()) return;
    drawable(); bar();
    // tänavad laetud: pintsliriba asendab teate „Laen tänavaid…“
    if (S.mode === 'vali' && S.teed && el('t_pan') && (shifted || !el('t_pan').querySelector('.brush'))) { el('t_pan').innerHTML = editorHtml(); bindSide(); }
    const legendBox = el('t_leg');
    if (legendBox && !legendBox.hidden) legend(true, true);
    const errors = [...new Set(results.map(r => r.error).filter(Boolean))];
    const warnings = [...new Set(results.map(r => r.warning).filter(Boolean))];
    // sama lause ei kordu (mitu kihti annavad sageli sama hoiatuse)
    const uniq = list => { const seen = new Set(), out = []; for (const part of list.join(' ').split(/(?<=[.!?])\s+/)) { const k = part.toLowerCase().replace(/kaardikihti/g, 'kaardikihi').trim(); if (k && !seen.has(k)) { seen.add(k); out.push(part.trim()); } } return out.join(' '); };
    showErr(uniq([...errors, ...warnings]), errors.length ? 'error' : 'warning');
  }
  function showErr(msg, type = 'error') {
    let b = el('t_err'); if (!msg) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 't_err'; b.setAttribute('role', 'status');
      el('tmap').parentNode.appendChild(b);
    }
    if (b.dataset.message === msg && b.classList.contains(type)) return;
    b.dataset.message = msg;
    b.className = 'map-layer-status ' + type;
    b.innerHTML = type === 'info' ? `<span>${E(msg)}</span>`
      : `<details><summary>${type === 'error' ? 'Mõni kaardikiht jäi laadimata' : 'Osa kaardiandmeid puudub või on varem salvestatud'}</summary><p>${E(msg)}</p></details>
        <button type="button" class="pg_f" id="er_r">Proovi uuesti</button>
        ${canEdit() ? '<button type="button" class="pg_f" id="er_d">Diagnostika</button>' : ''}
        <button type="button" id="er_x" aria-label="Sulge kaardikihi teade">✕</button>`;
    if (el('er_d')) el('er_d').onclick = () => (root.RPETOO_SHELL ? openSettings('diag') : diag());
    if (el('er_r')) el('er_r').onclick = () => { b.remove(); return applyLayers(true, true); };
    if (el('er_x')) el('er_x').onclick = () => b.remove();
  }
  async function diag() {
    modal('<h2>Diagnostika</h2><div id="dg_b"><p class="muted">Kontrollin kaarditeenuste vastuseid…</p></div>');
    const body = el('dg_b');
    try {
      const r = await J('diagnostika' + (S.piirkond ? '?piirkond=' + encodeURIComponent(S.piirkond) : ''));
      if (body.isConnected) {
        const ov = r.read.filter(x => /^OpenStreetMap/.test(x.nimi)), okOv = ov.filter(x => x.ok).length;
        const etakOk = r.read.some(x => /ETAK/.test(x.nimi) && x.ok);
        const note = etakOk && ov.length && !okOv ? '<p class="dg_ok" role="status">Teed tulevad Maa- ja Ruumiameti ETAK-ist ja töötavad. OpenStreetMap (kõnniteed, parklad, peatused) ei vasta praegu, proovi neid mõne minuti pärast uuesti.</p>' : ov.length > 1 ? (okOv ? `<p class="dg_ok" role="status">Kaardiandmed töötavad: ${okOv} / ${ov.length} serverist vastab. Rakendus kasutab töötavat serverit automaatselt, midagi pole vaja teha.</p>` : '<p class="dg_bad" role="alert">Ükski OpenStreetMapi andmeserver ei vasta. Proovi mõne minuti pärast uuesti.</p>') : '';
        body.innerHTML = note + `<table class="dgt">${r.read.map(x => `<tr><td>${x.ok ? 'Korras' : (/^OpenStreetMap/.test(x.nimi) && okOv ? 'Varu ei vasta' : 'Viga')}</td><td>${E(x.nimi)}</td><td>${x.ms} ms</td><td>${E(x.viga)}</td></tr>`).join('')}</table>`;
      }
    } catch (e) { if (body.isConnected) body.textContent = e.message; }
  }
  const layerRequests = new Map();
  async function loadLayer(field, endpoint, refresh, normalize = value => value) {
    const viewMap = map, scope = layerScope(), id = S.piirkond;
    if (!viewMap || !curArea()) return;
    if (scope.reason) throw new Error(scopeMessages[scope.reason]);
    if (!refresh && S[field]?.bounds === scope.key) return S[field].hoiatus;
    const query = endpoint + '?piirkond=' + encodeURIComponent(id) + (refresh ? '&varskenda=1' : '') + (scope.bbox ? '&vaade=' + encodeURIComponent(scope.bbox.join(',')) : '');
    const key = query + ':' + scope.key;
    let pending = layerRequests.get(key);
    if (!pending) {
      pending = J(query).finally(() => layerRequests.delete(key));
      layerRequests.set(key, pending);
    }
    const result = await pending;
    if (map !== viewMap || layerScope().key !== scope.key) return;
    if (result.vaade) throw new Error(scopeMessages[result.vaade]);
    S[field] = { ...normalize(result), bounds: scope.key, hoiatus: result.hoiatus };
    return result.hoiatus;
  }
  const loadKihid = refresh => loadLayer('kihid', 'kihid', refresh);
  const polyCenter = g => { let la = 0, lo = 0; for (const p of g) { la += p[0]; lo += p[1]; } return [la / g.length, lo / g.length]; };
  const mk = (cls, text, width = 16, height = width) => L.divIcon({
    className: 'map-point-icon',
    html: mkH(cls, text),
    iconSize: [width, height],
    iconAnchor: [width / 2, height / 2]
  });
  function drawFeat() {
    if (!featLayer) return;
    featLayer.clearLayers(); if (!S.kihid || !map) return;
    const zoom = map.getZoom();
    const marker = (point, cls, text, label, color, size, height) => {
      if (zoom < 15) {
        return L.circleMarker(point, {
          pane: 'map-points', radius: 2.7, color: '#fff', weight: 1, fillColor: color,
          fillOpacity: .88, interactive: true
        }).bindTooltip(E(label));
      }
      return L.marker(point, { pane: 'map-points', icon: mk(cls, text, size, height), title: label })
        .bindTooltip(E(label));
    };
    for (const f of S.kihid.items) {
      const tip = t => t + (f.n ? ': ' + f.n : '');
      if (f.t === 'pk') {
        const era = f.a === 'era', layer = era ? 'pk_era' : 'pk_linn';
        if (!S.lay[layer]) continue;
        const c = layerColors[layer], label = tip(era ? 'Eraparkla' : 'Linna parkla') + (f.c ? ` (${f.c} kohta)` : '') + (f.f ? ' · tasuline' : '');
        if (f.g) {
          L.polygon(f.g, { pane: 'map-areas', color: c, weight: 1.4, opacity: .84, fillColor: c, fillOpacity: .14 })
            .bindTooltip(E(label), { sticky: true }).addTo(featLayer);
          if (zoom >= 16) marker(polyCenter(f.g), era ? 'pe' : 'pl2', 'P', label, c).addTo(featLayer);
        } else if (f.p) marker(f.p, era ? 'pe' : 'pl2', 'P', label, c).addTo(featLayer);
      } else if (f.t === 'pl' && S.lay.plats && f.g) {
        const c = layerColors.plats;
        L.polygon(f.g, { pane: 'map-areas', color: c, weight: 1.4, opacity: .82, fillColor: c, fillOpacity: .17 })
          .bindTooltip(E(tip('Plats')), { sticky: true }).addTo(featLayer);
      } else if (f.t === 'bp' && S.lay.buss && f.p) {
        marker(f.p, 'bs', 'B', tip('Bussipeatus'), layerColors.buss).addTo(featLayer);
      } else if (f.t === 'fo' && S.lay.foor && f.p) {
        marker(f.p, 'fo', '', 'Foor', layerColors.foor, 12, 16).addTo(featLayer);
      } else if (f.t === 'as' && S.lay.asut && f.p) {
        const [name, letter] = AS[f.s] || ['Asutus', 'A'];
        marker(f.p, 'as', letter, tip(name), layerColors.asut).addTo(featLayer);
      }
    }
  }
  const AS = { school: ['Kool', 'K'], kindergarten: ['Lasteaed', 'L'], hospital: ['Haigla', 'H'], fire_station: ['Päästeamet', 'P'] };
  // Legend kirjeldab ainult praegu nähtavaid kihte.
  let legendTrigger = null;
  // Valitud värvimõõtme väärtused (värv + nimi + lõikude arv ja pikkus) – legend ja küljepaneeli värvikiibid
  function dimItems(all) {
    const g = new Map();
    if (all && S.varvi === 'tehnika') for (const t of D.tehnika) g.set(t.id, { id: t.id, nimi: t.nimi, c: t.varv, k: 0, m: 0 });
    for (const l of base().filter(x => x.geom.length)) { const d = dim(l), e = g.get(d.id) || { ...d, k: 0, m: 0 }; e.k++; e.m += l.pikkus || 0; g.set(d.id, e); }
    return [...g.values()];
  }
  // Tööjaotuse legend: päris värvid valitud mõõtme järgi + joone kuju tähendus
  function toodLegend() {
    const g = new Map(dimItems(false).map(e => [e.id, e]));
    const line = (w, op, dots) => `<svg width="24" height="10" aria-hidden="true"><line x1="2" x2="22" y1="5" y2="5" stroke="#4b5563" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>${dots ? '<line x1="2" x2="22" y1="5" y2="5" stroke="#fff" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="1 4"/>' : ''}</svg>`;
    return `<li class="lg_h"><b>Töölõigud</b> <small>värv = ${VARV_NIMI[S.varvi] || 'tehnika'}</small></li>`
      + [...g.values()].sort((x, y) => y.k - x.k).map(e => `<li><span class="lgi"><i class="sw2 line" style="--c:${E(e.c)}"></i></span><span>${E(e.nimi)} <small>${e.k} · ${fmtM(e.m)}</small></span></li>`).join('')
      + `<li><span class="lgi">${line(5, 1)}</span><span>Ootel – täisjoon</span></li><li><span class="lgi">${line(3, .6, true)}</span><span>Tehtud – õhem, täpiline keskjoon</span></li>`;
  }
  function legend(show, silent, trigger) {
    const b = el('t_leg'); if (!b) return;
    const rows = LAYERS.filter(l => S.lay[l.k] && (l.k !== 'margid' || signsOn()));
    const old = !b.hidden, focusWasInside = b.contains(document.activeElement);
    const visible = (show === undefined ? !old : show) && rows.length > 0;
    if (trigger) legendTrigger = trigger;
    b.hidden = !visible;
    el('dd_leg')?.setAttribute('aria-expanded', String(visible));
    el('wx_help')?.setAttribute('aria-expanded', String(visible));
    if (!visible) {
      if (old && focusWasInside) (legendTrigger?.isConnected ? legendTrigger : el('dd_leg'))?.focus();
      if (!old && !rows.length && !silent && show !== false) X.toast('Legendi vaatamiseks lülita mõni kaardikiht sisse.');
      return;
    }
    if (!old || !el('t_leg_title')) {
      b.innerHTML = '<header><h2 id="t_leg_title" tabindex="-1">Legend</h2><button type="button" id="lg_x" aria-label="Sulge legend">✕</button></header><ul id="lg_rows"></ul>';
      el('lg_x').onclick = () => legend(false);
      b.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); legend(false); } };
    }
    el('lg_rows').innerHTML = rows.map(l => l.k === 'tood' ? toodLegend() : `<li><span class="lgi">${layerSymbol(l)}${l.mk && l.ic ? sw(l.c, l.ic) : ''}</span><span>${l.legend || l.t}</span></li>`).join('');
    placeLegend();
    if (!silent) el('t_leg_title').focus();
  }
  // Legend avaneb paremal üleval ilmakaardi alla (seal, kus ilmakaart on), mitte nurka alla
  function placeLegend() {
    const cm = el('t_cam'), w0 = el('t_wx'), wb = w0 && w0.offsetHeight ? w0.offsetTop + w0.offsetHeight + 8 : 12;
    if (cm && !cm.hidden) cm.style.top = wb + 'px';
    const b = el('t_leg'); if (!b || b.hidden) return;
    const top = cm && !cm.hidden && cm.offsetHeight ? cm.offsetTop + cm.offsetHeight + 8 : wb;
    b.style.top = top + 'px'; b.style.bottom = 'auto'; b.style.maxHeight = 'calc(100% - ' + (top + 44) + 'px)';
  }
  function totals() {
    const t = el('t_tot'); if (!t || !D) return;
    if (D.roll.juht) {
      const works = inArea();
      t.textContent = works.length ? `${works.filter(x => x.staatus === 'tehtud').length} / ${works.length} tehtud` : 'Piirkonnas pole määratud töid';
      return;
    }
    const placed = base().filter(l => l.geom.length), m = placed.reduce((x, l) => x + (l.pikkus || 0), 0), dl = placed.filter(l => l.staatus === 'tehtud'), dm = dl.reduce((x, l) => x + (l.pikkus || 0), 0), pct = m ? Math.round(dm / m * 100) : 0;
    t.innerHTML = placed.length ? `<span class="pg" title="Tehtud kilomeetrid kaardile märgitud lõikudest"><span class="pg_bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span><b>${pct} %</b></span> <span class="pg_t" title="Tehtud / kokku: ${fmtM(dm)} / ${fmtM(m)}, ${dl.length} / ${placed.length} lõiku">${(dm / 1000).toFixed(1).replace('.', ',')} / ${(m / 1000).toFixed(1).replace('.', ',')} km</span> <button type="button" class="pg_f${S.ootel ? ' on' : ''}" data-pg>${S.ootel ? 'Näita kõiki' : 'Ainult ootel'}</button>` : `Kaardil lõike veel pole${base().length ? ` (${base().length} nimekirjas)` : ''}`;
    const f = t.querySelector('[data-pg]'); if (f) f.onclick = () => { S.ootel = !S.ootel; refreshMap(); side(); };
  }
  // Autod reaalajas: Navirec ja juhi telefon kasutavad sama kaardikihti.
  function showCar(id) {
    if (gpsFilter) return gpsFilter.has(id);
    if (!canEdit()) return true;
    if (!S.hooaeg || !S.toolaad) return false;
    const plan = planForWork();
    const inTeam = b => (b.autoIds || [b.autoId]).includes(id);
    if (S.team) return D.brigaadid.some(b=>b.id===S.team && inTeam(b));
    if (S.brushCar) return id===S.brushCar;
    if (S.brush!=='auto') return plannedCars().some(a=>a.id===id && a.tehnikaId===S.brush);
    return plannedCars().some(a=>a.id===id) ||
      D.brigaadid.some(b=>plan.brigaadid?.includes(b.id) && inTeam(b));
  }
  const gpsApi = () => ({ map: () => map, J, E, trail: D.roll.kaik && !reportLayer, visible: showCar, carIcon: id => carOf(id)?.ikoon, carColor: id => (carOf(id) || {}).varv || '', reload });
  function gpsSync() { if (root.RPETOO_GPS && map) root.RPETOO_GPS.sync(gpsApi(), !!S.lay.gps); }
  function clearReport() {
    if (map && reportLayer) map.removeLayer(reportLayer);
    reportLayer = null;
    if (el('t_report_off')) el('t_report_off').hidden = true;
    if (el('t_report_label')) el('t_report_label').textContent = '';
    if (el('t_report_legend')) { el('t_report_legend').hidden = true; el('t_report_legend').open = false; }
    gpsSync();
  }
  function drawReport(trips, rows, from, to) {
    if (!map) return;
    clearReport();
    const color = { done: '#0d7e58', partial: '#b56812', todo: '#c53b3f', unknown: '#66758a' };
    const palette = ['#1555a4', '#994e78', '#207868', '#936125', '#5a57a0', '#985046'];
    const machineColor = (trip, i) => /^#[0-9a-f]{6}$/i.test(trip.varv) && trips.filter(t => t.varv === trip.varv).length === 1 ? trip.varv : palette[i % palette.length];
    const data = new Map(D.loigud.filter(l => l.piirkondId === S.piirkond).map(l => [l.id, l]));
    reportLayer = L.featureGroup().addTo(map);
    for (const row of rows) {
      const item = data.get(row.id);
      if (!item?.geom.length) continue;
      L.polyline(item.geom, { pane: 'map-report', color: color[row.status], weight: 8, opacity: .93,
        dashArray: row.status === 'unknown' ? '4 6' : null }).bindTooltip(E(row.nimi) + (row.percent === null ? '' : ' · ' + wxFormat.format(row.percent) + '%')).addTo(reportLayer);
    }
    trips.forEach((trip, i) => trip.paths.forEach(line => {
      const col = machineColor(trip, i);
      const stroke = line.state === 1 ? 3.5 : 2.5;
      L.polyline(line.points, { pane: 'map-report-track', color: '#fff', weight: stroke + 2, opacity: .86, interactive: false }).addTo(reportLayer);
      L.polyline(line.points, { pane: 'map-report-track', color: col, weight: stroke, opacity: .98, dashArray: line.state === 1 ? null : line.state === 0 ? '3 6' : '1 5' })
        .bindTooltip(E(trip.nimi) + (line.state === 1 ? ' · töö' : line.state === 0 ? ' · sõit' : ' · olek teadmata')).addTo(reportLayer);
    }));
    const bounds = reportLayer.getBounds();
    if (!bounds.isValid()) { clearReport(); X.toast('Selle valiku jaoks pole kaardijälgi ega töögeomeetriat.'); return; }
    el('t_report_off').hidden = false;
    el('t_report_label').textContent = `${from} – ${to}`;
    const key = el('t_report_legend');
    key.querySelector('div').innerHTML = (trips.some(t => t.paths.length) ? '<b>GPS-jäljed</b><ul>' + trips.map((t, i) => t.paths.length ? `<li>${sw(machineColor(t, i), 'line')} ${E(t.nimi)}</li>` : '').join('') + '</ul><small>Täisjoon · töö<br>Katkendjoon · sõit<br>Punktiir · olek teadmata</small>' : '') +
      (rows.length ? '<b>Töökatvus</b><ul>' + Object.entries({ done: 'Tehtud', partial: 'Osaliselt', todo: 'Tegemata', unknown: 'Andmed puuduvad' }).map(([id, name]) => `<li>${sw(color[id], 'line')} ${name}</li>`).join('') + '</ul>' : '');
    key.hidden = false;
    gpsSync();
    map.fitBounds(bounds, { maxZoom: 16, padding: [36, 36] });
  }
  function openReport() {
    const area = curArea();
    if (!area) { X.toast('Vali tööpiirkond'); return; }
    root.RPETOO_TOOD.open({
      E, J, modal, area, prefs: reportPrefs, canEdit: canEdit(), hasMap: () => !!reportLayer, notice: m => X.toast(m),
      getLive: () => S.lay.gps, clearMap: clearReport, showMap: drawReport, openSettings: () => openSettings('gps'),
      setLive: (on, ids) => {
        S.lay.gps = on; gpsFilter = on ? new Set(ids) : null;
        bar(); gpsSync();
      },
      focus: id => {
        const row = D.loigud.find(x => x.id === id);
        if (!row?.geom.length) { X.toast('Objektil puudub kaardigeomeetria.'); return false; }
        focusLoik(id); return true;
      }
    });
  }
  function phoneGpsMount() {
    const host = el('t_phone_share');
    if (D.roll.juht && D.loigud.length) { host.hidden = true; return; }
    root.RPETOO_PHONE_GPS?.mount({
      host, cars: D.gpsAutod || [], api: X.api, E, modal,
      onShare: () => {
        S.lay.gps = true;
        bar();
        gpsSync();
      }
    });
  }
  const roadReadings = new Map();
  let wxReading = null, wxArea = '';
  const wxTime = v => typeof v === 'number' ? v : Date.parse(v);
  const wxFresh = v => { const age = Date.now() - wxTime(v); return age >= -5 * 60e3 && age <= 60 * 60e3; };
  function showWeatherCard() {
    const metrics = el('wx_metrics'), alerts = el('wx_alerts'), road = el('wx_road'), source = el('wx_source');
    if (!metrics || !alerts || !road || !source) return;
    const j = wxReading?.current || {}, current = wxReading && !wxReading.stale;
    const rows = [...roadReadings.values()];
    const latest = rows.filter(r => Number.isFinite(r.teeTemp) && Number.isFinite(wxTime(r.ilmaAeg)))
      .sort((a, b) => wxTime(b.ilmaAeg) - wxTime(a.ilmaAeg))[0];
    const slippery = rows.find(r => r.teeHoiatus === 'Libe tee' && wxFresh(r.ilmaAeg));
    const snowy = rows.find(r => r.teeHoiatus === 'Lumine tee' && wxFresh(r.ilmaAeg));
    const observedSnow = rows.find(r => wxFresh(r.lumeAeg));
    const messages = [];
    if (observedSnow || (current && j.lumesadu)) {
      const start = current && wxReading.snowSince;
      const title = start ? 'Lumesadu algas ' + start.slice(11, 16) : observedSnow ? 'Lumesadu tuvastatud' : 'Sajab lund';
      messages.push([title, observedSnow && !start ? `TarkTee · ${observedSnow.jaam || observedSnow.nimi}` : 'Open-Meteo']);
    }
    if (slippery || snowy) {
      const r = slippery || snowy;
      messages.push([r.teeHoiatus, `TarkTee · ${r.jaam || r.nimi}`]);
    } else if (current && j.jaide) messages.push(['Jäätuv sadu · libedusoht', 'Open-Meteo']);
    const html = messages.map(([label, detail]) => `<div class="wx-risk risk-2"><b>${E(label)}</b><small>${E(detail)}</small></div>`).join('');
    if (alerts.innerHTML !== html) alerts.innerHTML = html;
    alerts.hidden = !messages.length;
    const stationAir = !Number.isFinite(j.temp) && latest && wxFresh(latest.ilmaAeg) && Number.isFinite(latest.ohuTemp) ? latest.ohuTemp : null;
    const chip = el('wx_mobile_value'), temp = j.temp ?? stationAir;
    chip.textContent = messages[0]?.[0] || (Number.isFinite(temp) ? wxFormat.format(temp) + ' °C' : 'Ilm');
    chip.classList.toggle('has-alert', messages.length > 0);
    metrics.innerHTML = wxMetric('Õhutemp.', j.temp ?? stationAir, '°C') + wxMetric('Tuul', Number.isFinite(j.tuul) ? Math.round(j.tuul * 36) / 10 : null, 'km/h') +
      wxMetric('Sadu', j.sadu, 'mm', current && j.tugevSadu ? 'Tugev' : '') +
      wxMetric('Lumi', j.lumi, 'cm', current && j.tugevLumesadu ? 'Tugev' : (observedSnow || (current && j.lumesadu)) ? 'Sajab' : '');
    road.hidden = !latest;
    road.textContent = latest ? `Tee ${wxFormat.format(latest.teeTemp)} °C · ${latest.jaam || 'TarkTee'} · ${root.RPETOO_TALV_UI.time(wxTime(latest.ilmaAeg))}` : '';
    source.textContent = j.aeg ? `${wxReading.stale ? 'Viimane näit · ' : ''}Open-Meteo · ${String(j.aeg).replace('T', ' ')}`
      : stationAir !== null ? 'Õhutemperatuur · TarkTee' : wxReading?.error ? 'Ilma hetkenäidud pole saadaval' : 'Laen ilma hetkenäite…';
    source.title = j.intervall ? `Saju ja lume kogus ${wxFormat.format(j.intervall / 60)} minuti jooksul` : '';
    placeLegend();
  }
  function updateRoadReading(area, camera, info) {
    if (area !== curArea()?.id || wxArea !== `${area}|${areaKey()}`) return;
    if (info) roadReadings.set(camera.id, { ...info, nimi: camera.nimi });
    else roadReadings.delete(camera.id);
    showWeatherCard();
  }
  const kamApi = () => ({ map: () => map, area: curArea, J, E, canEdit, toast: m => X.toast(m), place: () => placeLegend(), road: updateRoadReading });
  const wxFormat = new Intl.NumberFormat('et-EE', { maximumFractionDigits: 2 });
  function wxMetric(label, value, unit, warning = '') {
    const text = Number.isFinite(value) ? `${wxFormat.format(value)} ${unit}` : '—';
    return `<span${warning ? ' class="wx-strong"' : ''}>${label}<b>${text}${warning ? `<small>${warning}</small>` : ''}</b></span>`;
  }
  async function weather(refresh = false) {
    const request = ++weatherRequest, a = curArea(), w = el('t_wx');
    if (!w) return;
    if (!a) { w.innerHTML = ''; return; }
    const bounds = areaKey();
    const key = `${a.id}|${bounds}`;
    if (!refresh || !el('wx_metrics')) {
      if (wxArea !== key) { wxArea = key; wxReading = null; roadReadings.clear(); }
      w.classList.remove('mobile-wx-open');
      w.innerHTML = `<button type="button" id="wx_mobile_toggle" aria-expanded="false" aria-label="Ilma kiirvaade">${commandIcon('M8 1.5v2m0 9v2M1.5 8h2m9 0h2M3.3 3.3l1.4 1.4m6.6 6.6 1.4 1.4m0-9.4-1.4 1.4m-6.6 6.6-1.4 1.4M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z')}<span id="wx_mobile_value">Ilm</span><span aria-hidden="true">⌄</span></button><b class="wx-area">${E(a.nimi)}</b><div class="wx" id="wx_metrics"></div><small id="wx_road" hidden></small><div id="wx_alerts" role="status" hidden></div><small id="wx_source"></small>
        <div class="wxf"><button type="button" id="wx_more" aria-haspopup="dialog">Ilm ja teeolud</button><button type="button" id="wx_help" aria-controls="t_leg">Legend</button></div>`;
      const button = el('wx_help');
      button.setAttribute('aria-expanded', String(!el('t_leg').hidden)); button.onclick = () => legend(undefined, false, button);
      el('wx_more').onclick = () => root.RPETOO_ILM.open({ area: a, E, J, modal });
      el('wx_mobile_toggle').onclick = () => {
        const open = w.classList.toggle('mobile-wx-open');
        el('wx_mobile_toggle').setAttribute('aria-expanded', String(open));
        if (open) root.RPETOO_KAM?.closeMobile();
        placeLegend();
      };
      showWeatherCard();
      root.RPETOO_KAM?.sync(kamApi());
    }
    try {
      const result = await X.api('too/ilm?mode=now&piirkond=' + encodeURIComponent(a.id));
      if (request !== weatherRequest || !w.isConnected || wxArea !== key) return;
      wxReading = result;
    } catch (e) {
      if (request !== weatherRequest || !w.isConnected || wxArea !== key) return;
      wxReading = { ...wxReading, error: true, stale: true };
    }
    showWeatherCard();
  }
  // Lõikude nimekirja saab peita (jääb meelde selles brauseris)
  const lstFold = () => { try { return localStorage.getItem('rpe_kaart_lst_peidus') === '1'; } catch (e) { return false; } };
  function side() {
    if (D.roll.juht) { workerSide(); return; }
    const ed = canEdit(), a = curArea(), ls = visible(), all = inArea();
    const bl = base(), wGeom = bl.filter(l => !l.geom.length).length, wTh = bl.filter(l => !thOf(l)).length, wCar = bl.filter(l => !l.autoId).length;
    const conf = l => { const c = carOf(l.autoId); return !l.komplektiJuhid && !!(c && c.tehnikaId && l.tehnikaId && c.tehnikaId !== l.tehnikaId); };
    const warnF = l => !S.warn || (S.warn === 'geom' ? !l.geom.length : S.warn === 'th' ? !thOf(l) : S.warn === 'conf' ? conf(l) : !l.autoId), lsl = ls.filter(warnF);
    S.pick = new Set([...S.pick].filter(id => bl.some(l => l.id === id)));
    const chip = (k, n, txt) => (n || S.warn === k) ? `<button type="button" class="wchip${S.warn === k ? ' on' : ''}" data-w="${k}">${txt}</button>` : '';
    const apBtn = ed && wGeom ? `<button type="button" id="t_ap" class="tj-ap"><span class="tj-ap-i" aria-hidden="true">✨</span><span class="tj-ap-t"><b>${wideArea() ? 'Paiguta kaadris' : `Paiguta ${wGeom} objekti kaardile`}</b><small>${wideArea() ? 'Otsib tänavanimesid laaditud kaardialalt' : 'Leiab tänavad nime järgi ja värvib need'}</small></span></button>` : '';
    const chkBtn = ed && all.length ? `<button type="button" id="t_chk" class="tj-ib tj-chk">🔍 ${wideArea() ? 'Kontrolli kaadri tänavaid' : 'Kontrolli, kas kõik on värvitud'}</button>` : '';
    const chips = ed ? `<div class="wchips">${chip('geom', wGeom, '⚠ ' + wGeom + ' kaardil määramata')}${chip('th', wTh, wTh + ' ilma tehnikata')}${chip('auto', wCar, wCar + ' ilma autota')}${chip('conf', bl.filter(conf).length, bl.filter(conf).length + ' tehnika ≠ auto tehnika')}</div>` : '';
    const doneN = lsl.filter(l => l.staatus === 'tehtud').length, donePct = lsl.length ? Math.round(doneN * 100 / lsl.length) : 0;
    const workOpen = S.edit || (el('t_work') ? el('t_work').open : ed);
    const active = document.activeElement, focusId = active.closest('#t_area_fields, #t_work_area') && active.id;
    el('t_area').textContent = a ? a.nimi : '';
    el('t_area').title = el('t_area_current').textContent = a ? a.nimi : '';
    const areas = D.piirkonnad.length
      ? `<label class="area-picker" for="t_area_pick">Aktiivne piirkond<select id="t_area_pick">${D.piirkonnad.map(p => `<option value="${E(p.id)}"${p.id === S.piirkond ? ' selected' : ''}>${E(p.nimi)}</option>`).join('')}</select></label>`
      : '';
    el('t_area_fields').innerHTML = `
      ${ed ? `<form id="t_sf" autocomplete="off"><input id="t_sq" type="search" required minlength="2" maxlength="100" aria-label="Otsi piirkonda" placeholder="Linn, vald või alevik"><button class="pri" type="submit">Otsi</button></form><div id="t_sr"></div>` : ''}
      <div class="seg keep" id="t_chips">${areas}
        ${a ? `<div class="map-work-scope">
          <label for="t_season">Hooaeg<select id="t_season"><option value="">Vali hooaeg</option>${Object.entries(D.hooajad).map(([id, name]) => `<option value="${E(id)}"${id === S.hooaeg ? ' selected' : ''}>${E(name)}</option>`).join('')}</select></label>
          ${S.hooaeg ? `<label for="t_t">Tööliik<select id="t_t"${seasonTools().length ? '' : ' disabled'}><option value="">${seasonTools().length ? 'Vali tööliik' : 'Tööliike pole'}</option>${seasonTools().map(t => `<option value="${E(t.id)}"${t.id === S.toolaad ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select></label>` : ''}
        </div>` : ''}
        ${ed ? '<button type="button" id="t_manage">Halda piirkondi</button>' : ''}

      </div>
      ${!D.piirkonnad.length ? `<p class="muted map-no-area">${ed ? 'Otsi ülal linn või vald, vali see kaardil ja vajuta „Vali piirkonnaks“.' : 'Piirkondi pole veel lisatud.'}</p>` : ''}`;
    el('t_work_area').innerHTML = `<details class="map-work" id="t_work"${workOpen ? ' open' : ''}><summary>${commandIcon('M2 5h12v8H2zM5 5V3h6v2M2 8h12')}<span class="mt-t">Tööalade haldamine</span></summary>
      <div id="t_pan"></div>
      ${ed ? '' : '<p class="fleet-readonly">Kaardi lõike ja nende tehnika värve näed jaotises „Töölõigud“.</p>'}
    </details>
    <details class="map-work" id="t_sections"${el('t_sections')?.open || S.pickMode ? ' open' : ''}><summary>${commandIcon('M4 3h10M4 8h10M4 13h10M1.5 3h.1m-.1 5h.1m-.1 5h.1')}<span class="mt-t">Töölõigud</span><small class="mt-n">${ls.length}</small></summary>
      <div class="tj-filters">
      ${sectionFilter()}</div>
      ${apBtn}${chkBtn}
      <section class="tj-sec${lstFold() ? ' fold' : ''}" id="t_lsec" aria-label="Lõigud">
        <div class="map-th-head"><h3><button type="button" id="t_lfold" class="tj-fold" aria-expanded="${!lstFold()}" aria-controls="t_list" title="Peida või näita lõikude nimekirja"><span aria-hidden="true">▾</span> Lõigud</button><span class="tj-n">${lsl.length}${S.warn ? ' / ' + ls.length : ''}</span></h3>${ls.length ? `<span class="tj-act">${ed ? `<button type="button" id="t_pm" class="tj-ib${S.pickMode ? ' on' : ''}" aria-pressed="${S.pickMode}" title="Vali mitu lõiku ja muuda neid korraga">${S.pickMode ? '✔ Valmis' : 'Vali mitu'}</button>` : ''}<button type="button" id="t_csv" class="tj-ib" title="Laadi lõigud alla CSV-failina (Excel)" aria-label="Laadi lõigud alla CSV-failina">CSV</button></span>` : ''}</div>
        ${ls.length > 6 ? `<div class="tj-bar"><input type="search" id="t_q" placeholder="Otsi lõiku…" aria-label="Otsi lõiku" autocomplete="off" value="${E(S.tq || '')}"></div>` : ''}
        ${lsl.length ? `<div class="tj-sum" role="img" aria-label="${doneN} / ${lsl.length} tehtud"><span><b>${doneN}</b> / ${lsl.length} tehtud</span><span class="tj-pbar" aria-hidden="true"><i style="width:${donePct}%"></i></span><span class="tj-pct">${donePct}%</span></div>` : ''}
        ${chips}
        ${S.pickMode && ed ? bulkHtml() : ''}
        <div id="t_list"${S.pickMode ? ' class="pm"' : ''} tabindex="-1">${lsl.sort((x, y) => x.jrk - y.jrk).map(l => { const ttl = (l.nr ? l.nr : l.jrk) + '. ' + l.nimi, done = l.staatus === 'tehtud', m1 = [thOf(l)?.nimi, l.autoId && carName(carOf(l.autoId)), D.kasutajad.find(u => u.id === l.juhtId)?.nimi].filter(Boolean).join(' · '), m2 = [l.laius ? String(l.laius).replace('.', ',') + ' m' : '', l.pikkus ? l.pikkus + ' m' : ''].filter(Boolean).join(' · ');
          return `<div class="li${done ? ' done' : ''}${S.pick.has(l.id) ? ' sel' : ''}${l.geom.length ? '' : ' nogeom'}" data-l="${l.id}" data-s="${E((l.nimi + ' ' + (l.nr || '')).toLowerCase())}">${S.pickMode && ed ? `<input type="checkbox" class="li_p" data-lp="${l.id}" ${S.pick.has(l.id) ? 'checked' : ''} aria-label="Vali lõik: ${E(ttl)}">` : ''}${ed ? `<button type="button" class="li_c" data-lc="${l.id}" title="Muuda värvi (tehnikat)" aria-label="Muuda värvi: ${E(ttl)}"><span class="cw" style="background:${colorOf(l)}"></span></button>` : `<span class="cw" style="background:${colorOf(l)}"></span>`}<span class="li_t"><b title="${E(ttl)}">${E(ttl)}</b><small title="${E([m1, m2].filter(Boolean).join(' · '))}">${l.geom.length ? '' : '<span class="li_w" title="Kaardil määramata – klõpsa ja seejärel kaardil tänaval">⚠ kaardil määramata</span>'}${m1 ? `<span class="li_m">${E(m1)}</span>` : ''}${m2 ? `<span class="li_n">${m1 ? '· ' : ''}${E(m2)}</span>` : ''}</small></span><label class="li_d" title="${done ? 'Tehtud' : 'Märgi tehtuks'}"><input type="checkbox" class="t_done" data-l="${l.id}" ${done ? 'checked' : ''} ${ed && !l.maarangud?.length ? '' : 'disabled'} aria-label="Tehtud: ${E(ttl)}"><span class="li_ck" aria-hidden="true"></span></label>${ed ? `<button type="button" class="li_x" data-lx="${l.id}" title="Kustuta lõik" aria-label="Kustuta lõik: ${E(ttl)}">✕</button>` : ''}</div>`; }).join('') || '<p class="muted tj-none">Lõike pole.</p>'}<p class="muted tj-none tj-nores" hidden>Otsingule ei vasta ükski lõik.</p></div>
      </section>
    </details>${signsOn() ? signsHtml() : ''}`;
    el('t_pan').innerHTML = editorHtml();
    bindSide(); bindSigns(); exportMenu(); saveView();
    if (focusId) el(focusId)?.focus();
  }
  // Otsitud tänav: kaart suumib sinna, tänav on esile tõstetud ja ühe klõpsuga saab selle värvida
  const foundHtml = () => !S.found ? '' : `<div class="box found"><b>${E(S.found.name)}</b> <small>${fmtM(S.found.m)}</small>
        <div class="seg"><button type="button" class="pri" id="t_found_apply">Salvesta valik</button><button type="button" id="t_found_cancel">Tühista</button></div></div>`;
  async function focusStreet(name) {
    if (!canEdit()) return;
    if (!S.toolaad) return X.toast('Vali esmalt hooaeg ja tööliik.');
    if (S.mode !== 'vali') return;
    const ways = S.teed && S.teed.byName.get(name);
    if (!ways || !map) { X.toast('Tänavat ei leitud'); return; }
    if (!['sõidu','kõnni','ülek'].includes(surfaceLayer())) {
      map.fitBounds(L.latLngBounds(ways.flatMap(w=>w.g)),{maxZoom:18,padding:[50,50]});
      return X.toast('Vali tänava juures kaardilt hooldatav objekt.');
    }
    const matching=ways.filter(acceptsWay);
    if (!matching.length && surfaceLayer()==='kõnni') matching.push(...nearFoot(ways).filter(w=>!w.n && acceptsWay(w)));
    if (!matching.length) return X.toast('Selle tänava valitud kihti ei leitud.');
    const g={ways:matching};
    S.streetQuery=name;
    S.found = {name,ways:matching,m:Math.round(matching.reduce((sum,w)=>sum+lenM(w.g),0))};
    selLayer.clearLayers();
    for (const x of matching) {
      L.polyline(x.g,{smoothFactor:0,color:previewColor({nimi:name}),weight:9,opacity:.85,interactive:false}).addTo(selLayer);
      if (surfaceLayer()==='kõnni') stripes(x.g,9,1,selLayer);
    }
    map.fitBounds(L.latLngBounds(g.ways.flatMap(x => x.g)), { maxZoom: 18, padding: [50, 50] });
    el('t_pan').innerHTML = editorHtml(); bindSide();
    el('t_found_apply')?.scrollIntoView({block:'nearest'});
  }
  let stTimer = 0;
  async function stSearch(enter=false) {
    const inp = el('t_st'), out = el('t_str'); if (!inp || !out) return;
    const q = inp.value.trim();
    if (q.length < 2) { out.innerHTML = ''; return; }
    if (S.teed?.bounds !== layerScope().key) {
      out.innerHTML = '<p class="muted">Laen tänavaid…</p>';
      try { await loadTeed(); } catch (e) { if (el('t_str')) el('t_str').innerHTML = `<p class="muted">${E(e.message)}</p>`; return; }
      if (!el('t_st') || el('t_st').value.trim() !== q) return;
      if (!S.teed) { el('t_str').innerHTML = '<p class="muted">Tänavaid ei saanud laadida</p>'; return; }
    }
    const ql = q.toLowerCase(), k = norm(q);
    const res = [...S.teed.byName.entries()].filter(([n]) => n.toLowerCase().includes(ql) || (k && norm(n).includes(k)))
      .map(([n, ws]) => ({ n, m: Math.round(ws.reduce((x, w) => x + lenM(w.g), 0)), st: n.toLowerCase().startsWith(ql) ? 0 : 1 }))
      .sort((x, y) => x.st - y.st || x.n.length - y.n.length || x.n.localeCompare(y.n, 'et')).slice(0, 8);
    if (inp!==el('t_st') || inp.value.trim()!==q) return;
    if (res.length && ((enter && res.length===1) || res[0].n.toLowerCase()===ql || (res.length===1 && norm(res[0].n)===k))) return focusStreet(res[0].n);
    out.innerHTML = res.length ? res.map((r, i) => `<button type="button" class="st_r" data-i="${i}">${E(r.n)} <small>${fmtM(r.m)}</small></button>`).join('') : '<p class="muted">Tänavat ei leitud</p>';
    out.querySelectorAll('.st_r').forEach(b => b.onclick = () => { const n = res[+b.dataset.i].n; out.innerHTML = ''; inp.value = n; focusStreet(n); });
  }
  function groupSelect(id,teams,kind) {
    return `<select id="${id}" aria-label="Valiku liik"><option value="type">Tehnika</option>${teams.length?`<option value="team"${kind==='team'?' selected':''}>Brigaadid</option>`:''}</select>`;
  }
  function sectionFilter() {
    const rows = inArea(), plan = planForWork();
    const teams = D.brigaadid.filter(b=>populated(b) && (plan.brigaadid?.includes(b.id) || rows.some(l=>teamMatches(l,b.id))));
    const items = teams.length && S.filterKind==='team' ? teams : D.tehnika.filter(t=>plan.tehnika?.includes(t.id) || D.autod.some(a=>a.tehnikaId===t.id && plan.autod?.includes(a.id)) ||
      rows.some(l=>thOf(l)?.id===t.id || l.maarangud?.some(m=>m.liik==='auto' && carOf(m.id)?.tehnikaId===t.id)));
    const selector=teams.length ? groupSelect('sectionKind',teams,S.filterKind) : '<strong>Tehnika</strong>';
    return selector+`<div class="vchips"><button type="button" class="vchip" data-filter="" aria-pressed="${!S.thFilter}">Kõik lõigud <small>${rows.length}</small></button>${items.map(t=>`<button type="button" class="vchip" data-filter="${E(t.id)}" aria-pressed="${S.thFilter===t.id}"><i style="background:${E(t.varv || palC(D.brigaadid.indexOf(t)))}"></i>${E(t.nimi)}</button>`).join('')}</div>`;
  }
  function fleet() {
    const plan = planForWork();
    const teams = D.brigaadid.filter(b => populated(b) && plan.brigaadid?.includes(b.id));
    if (!teams.length) S.fleetKind='type';
    const cars = plannedCars();
    const types = D.tehnika.filter(t => plan.tehnika?.includes(t.id) || cars.some(a => a.tehnikaId === t.id));
    if (!teams.some(b=>b.id===S.team)) S.team = '';
    if (!cars.some(a=>a.id===S.brushCar)) S.brushCar = '';
    if (!types.some(t=>t.id===S.brush)) S.brush = 'auto';
    const memberNames = row => D.kasutajad.filter(u=>row.kasutajad?.includes(u.id)).map(u=>u.nimi).join(', ');
    const car = a => `<button type="button" data-car="${E(a.id)}" aria-pressed="${S.brushCar===a.id}">${E(carName(a))}<small>${E(memberNames(a) || 'Töötajad määramata')}</small></button>`;
    const type = t => {
      const children = cars.filter(a=>a.tehnikaId===t.id), open = S.expanded===t.id;
      return `<div class="fleet-row"><button type="button" data-type="${E(t.id)}" aria-pressed="${S.brush===t.id&&!S.brushCar}"><i style="background:${E(t.varv)}"></i>${E(t.nimi)}</button>
        ${children.length?`<button type="button" data-expand="${E(t.id)}" aria-label="${E(t.nimi)} – autod ja töötajad" aria-expanded="${open}">${open?'▴':'▾'}</button>`:''}</div>
        ${open?children.map(car).join(''):''}`;
    };
    const team = b => `<button type="button" data-team="${E(b.id)}" aria-pressed="${S.team===b.id}">${E(b.nimi)}
      <small>${E(memberNames(b))}</small>${D.autod.filter(a=>(b.autoIds || [b.autoId]).includes(a.id)).map(a=>`<small>${E([D.tehnika.find(t=>t.id===a.tehnikaId)?.nimi,carName(a),memberNames(a)].filter(Boolean).join(' · '))}</small>`).join('')}</button>`;
    const empty = '<small>Tööplaanis valikuid pole.</small>';
    return `<div class="scope-fleet">${S.brushWorker ? `<small>Töötaja · ${E(D.kasutajad.find(u=>u.id===S.brushWorker)?.nimi)}</small>` : ''}${groupSelect('fleetKind',teams,S.fleetKind)}
      ${S.fleetKind==='team'?teams.map(team).join(''):types.map(type).join('') + cars.filter(a=>!a.tehnikaId).map(car).join('') || empty}
      <button type="button" data-map-admin="planeerimine">Muuda tööplaani</button></div>`;
  }
  function layerCars() {
    if (S.team || S.target || S.brushWorker || S.brush === 'auto' ||
        !['tee','tee2','tee3','konnitee'].includes(surfaceGroup())) return [];
    return plannedCars().filter(a => a.tehnikaId === S.brush);
  }
  function carForLayer(cars) {
    const id = S.layerCars[surfaceGroup()] ?? S.brushCar;
    return cars.some(a => a.id === id) ? id : '';
  }
  function layerCarHtml() {
    const cars = layerCars();
    if (!cars.length) return '';
    const selected = carForLayer(cars);
    return `<label for="layerCar">${surfaceGroup()==='konnitee'?'Kõnnitee':'Sõidutee'} masin</label>
      <select id="layerCar"><option value="">Ainult tehnika</option>${cars.map(a =>
        `<option value="${E(a.id)}"${selected===a.id?' selected':''}>${E(carName(a))}</option>`).join('')}</select>`;
  }
  function assignmentHtml() {
    if (S.boundary) return `<p>Märgi tööala piir kaardil. Punkte ${S.boundary.length}</p>
      <button id="pointUndo">Võta tagasi</button><button id="areaCancel">Tühista</button>
      <button class="pri" id="areaSave" ${S.boundary.length<3?'disabled':''}>Salvesta piir</button>`;
    const mode = (id, name) => `<button type="button" data-m="${id}" aria-pressed="${S.mode === id}">${name}</button>`;
    return `<div class="fleet-plan">
      ${S.hooaeg && S.toolaad ? fleet()+`<div class="fleet-modes">${mode('vali','Vali tänav')}${mode('joonista','Joonista')}${mode('vaata','Vaata')}</div>` : '<small>Tehnika ja töölõikude valimiseks vali hooaeg ning tööliik.</small>'}
      ${S.mode==='vali' ? `<div class="stsearch"><label for="t_st">Otsi tänavat</label>
        <div class="street-input"><input id="t_st" type="search" placeholder="nt Tervise tänav" value="${E(S.streetQuery || '')}" autocomplete="off" aria-controls="t_str">
        <button type="button" id="streetGo">Otsi</button></div>
        <div id="t_str" aria-live="polite"></div>
        <div class="road-pick">${paintGroups().filter(k=>['tee','tee2','tee3','konnitee'].includes(k)).map(k=>`<button type="button" data-road-layer="${k}" aria-pressed="${k===surfaceGroup()}"><i style="--road:${E(D.tehnika.find(t=>t.id===S.brush)?.varv || '#2563eb')}"></i>${({tee:'Sõidutee',konnitee:'Kõnnitee'})[k] || E(root.RPETOO_HOOLDUS[k])}</button>`).join('')}</div>
        <select id="paintLayer" aria-label="Kaardikiht">${paintGroups().map(k=>`<option value="${E(k)}"${k===surfaceGroup()?' selected':''}>${E(root.RPETOO_HOOLDUS[k])}</option>`).join('')}</select>
        ${layerCarHtml()}${foundHtml()}</div>`:''}
      ${S.mode==='vaata'?`      <button id="areaDraw">${curArea().piir ? 'Joonista piir uuesti' : 'Joonista piirkonna piir'}</button>`:''}
    </div>`;
  }
  function drawBoundary() {
    S.outline?.remove();
    const points = S.boundary || curArea()?.piir;
    S.outline = points && L.polygon(points,{weight:3,interactive:false,dashArray:'6 5',fillOpacity:0.06}).addTo(map);
    if (S.boundary) for (const pt of points) L.circleMarker(pt,{radius:4,interactive:false}).addTo(S.outlinePoints ||= L.layerGroup().addTo(map));
  }
  function boundaryEdit(points) {
    S.boundary = points; S.outlinePoints?.clearLayers(); drawBoundary(); side();
  }
  function editorHtml() {
    if (!canEdit()) return '';
    const a = curArea(); if (!a) return '<div class="box">Vali kaardil töötamiseks kõigepealt piirkond.</div>';
    if (!D.tehnika.some(t => t.id === S.brush)) S.brush = 'auto';
    const tgt = inArea().find(l => l.id === S.target) || null;
    if (!tgt && S.target !== 'new') S.target = '';
    const modes = assignmentHtml();
    let box = '';
    if (S.mode === 'vali') {
      box = !S.teed ? `<div class="box">${E(scopeMessages[layerScope().reason] || 'Laen tänavaid…')}</div>` : `<div class="brush"><button id="t_fin" class="pri">Salvesta ja lõpeta</button></div>`;
    }
    if (S.sel || S.edit || (S.mode === 'joonista' && S.draw.length > 1 && S.drawMore && !tgt)) {
      const e = S.edit, tools = e ? D.toolaadid : seasonTools(), nm = e ? e.nimi : (S.sel ? S.sel.nimi : ''), tl = e ? e.toolaadId : defaultTool(), au = e ? e.autoId : (S.brushCar === '-' ? '' : S.brushCar);
      box += `<div class="box"><b>${e ? 'Muuda lõiku' : 'Uus lõik'}</b>${S.sel ? `<div class="muted">${S.sel.ways.length} teelõiku, ~${S.sel.m} m.</div>` : ''}${e && !e.geom.length ? '<div class="note">Klõpsa kaardil tänaval, mis sellele objektile vastab.</div>' : ''}
        <label>Nimi</label><input id="e_n" value="${E(nm)}" maxlength="120"><label>Tööliik</label>${tools.length ? '' : '<div class="note">Lisa tööliik kaardi seadete tööplaanist.</div>'}<select id="e_t">${tools.map(t => `<option value="${t.id}"${t.id === tl ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>
        <label>Tehnika (värv kaardil)</label><select id="e_h"><option value="">– auto järgi –</option>${D.tehnika.map(t => `<option value="${t.id}"${t.id === (e ? e.tehnikaId : S.brush) ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>
        <label>Auto</label><select id="e_a"><option value="">– määramata –</option>${D.autod.map(c => `<option value="${c.id}"${c.id === au ? ' selected' : ''}>${E(carName(c))} ${E(c.liik)}</option>`).join('')}</select>
        <label for="e_j">Töötaja</label><select id="e_j">${workerOptions(e ? e.juhtId || '' : S.brushWorker === '-' ? '' : S.brushWorker)}</select>
        <div class="row2"><div><label>Laius (m)</label><input id="e_w" type="number" step="0.01" min="0" value="${e ? e.laius || '' : ''}"></div><div><label>Märkus</label><input id="e_m" maxlength="300" value="${E(e ? e.markus : '')}"></div></div>
        <div class="seg"><button class="pri" id="e_s">Salvesta</button><button id="e_c">Tühista</button>${e ? '<button id="e_d" style="color:#9b1c1c">Kustuta</button>' : ''}</div></div>`;
    }
    if (S.mode === 'joonista') {
      const col = S.brush !== 'auto' ? S.brush : '', ok = S.draw.length > 1;
      box = `<div class="box brush draw">
        <label for="d_surface">Järgi kaardil</label>
        <select id="d_surface">${[['', 'Lähim tee või kõnnitee'], ['tee', 'Sõidutee'], ['konnitee', 'Kõnnitee või kergliiklustee']].filter(([id])=>!id || !drawSurface() || id===drawSurface() || paintGroups().some(k=>id==='tee'?['tee','tee2','tee3'].includes(k):k==='konnitee')).map(([id, name]) =>
          `<option value="${id}"${drawSurface() === id ? ' selected' : ''}>${name}</option>`).join('')}</select>
        ${tgt ? '' : `<label for="d_n">Nimi (valikuline)</label><input id="d_n" maxlength="120" placeholder="nt Heina tänav" value="${E(S.drawName || '')}">`}
        <div class="muted"><b>${S.draw.length}</b> punkti${ok ? '' : ' – vaja vähemalt 2'}</div>
        <div class="seg"><button class="pri" id="d_save"${ok ? '' : ' disabled'}>${tgt ? 'Lisa joon lõiku' : 'Salvesta joon'}${col ? ' selle värviga' : ''}</button><button id="d_undo"${S.draw.length ? '' : ' disabled'}>Võta viimane tagasi</button><button id="d_clr"${S.draw.length ? '' : ' disabled'}>Tühjenda</button></div>
        ${tgt ? '' : `<div class="seg"><button id="d_more" aria-pressed="${!!S.drawMore}">${S.drawMore ? 'Peida täpsemad andmed' : 'Täpsemad andmed (tööliik, auto, laius)…'}</button></div>`}</div>` + box;
    }
    return modes + box;
  }
  async function selectArea(id, fetchAreas = false) {
    const activeMap = map;
    if (!activeMap) return;
    if (fetchAreas) await reload();
    if (map !== activeMap || !D.piirkonnad.some(area => area.id === id)) return;
    clearCand();
    activeMap.closePopup();
    clearReport();
    S.piirkond = id; gpsFilter = null;
    S.team = S.brushCar = S.brushWorker = ''; S.brush = 'auto'; S.boundary = null; S.outlinePoints?.clearLayers();
    S.teed = S.kihid = S.sel = S.edit = S.undo = S.found = null;
    S.draw = []; S.drawSurface = null; S.target = '';
    S.pick.clear();
    S.pickMode = false;
    S.layerCars={}; S.paintLayer=S.fleetKind=S.filterKind=S.expanded=S.warn = S.thFilter = S.tq = '';
    wayCache.clear();
    selLayer.clearLayers();
    drawTemp();
    showErr('');
    refreshMap(true);
    side();
    cityAlerts(); drawShiftTrace(root.RPETOO_SHIFT?.current());
    if (!D.roll.juht) { weather(); applyLayers(); }
  }
  function bindSide() {
    if (el('t_sf')) el('t_sf').onsubmit = placeSearch;
    if (el('t_manage')) el('t_manage').onclick = () => openSettings('piirkonnad');
    if (el('t_area_pick')) el('t_area_pick').onchange = e => selectArea(e.target.value);
    if (el('t_th_filter')) el('t_th_filter').onchange = e => { S.thFilter = e.target.value; refreshMap(); side(); };
    const changeWork = () => {
      S.target = ''; S.sel = S.edit = S.undo = S.found = null; S.draw = [];
      S.mode = 'vaata'; S.streetQuery=''; S.drawSurface = null; S.pick.clear(); S.pickMode = false; S.layerCars={}; S.paintLayer=S.fleetKind=S.filterKind=S.expanded=S.thFilter = S.warn = '';
      S.brush = 'auto'; S.team = S.brushCar = S.brushWorker = '';
      gpsFilter = null; gpsSync(); map.closePopup(); clearPreview(); clearCand(); showSel(); drawTemp(); refreshMap(); side();
    };
    if (el('t_season')) el('t_season').onchange = e => {
      S.hooaeg = e.target.value;
      S.toolaad = '';
      changeWork();
    };
    if (el('t_t')) el('t_t').onchange = e => { S.toolaad = e.target.value; changeWork(); };
    const filter = id => {
      S.thFilter = id; S.pick.clear(); S.warn=''; S.tq=''; S.ootel=false; refreshMap(); side();
    };
    if (el('sectionKind')) el('sectionKind').onchange = e=>{ S.filterKind=e.target.value; filter(''); };
    document.querySelectorAll('#t_sections [data-filter]').forEach(b=>b.onclick=()=>
      filter(S.thFilter===b.dataset.filter?'':b.dataset.filter));
    if (el('fleetKind')) el('fleetKind').onchange = e=>{
      S.layerCars={}; S.paintLayer=''; S.found=null; showSel(); S.fleetKind=e.target.value; S.team=S.brushCar=S.brushWorker=S.expanded=''; S.brush='auto';
      gpsFilter=null; gpsSync(); side(); applyLayers();
    };
    el('t_pan').querySelectorAll('[data-expand]').forEach(b=>b.onclick=()=>{
      S.expanded=S.expanded===b.dataset.expand?'':b.dataset.expand; side();
    });
    document.querySelectorAll('#t_work_area [data-m]').forEach(b => b.onclick = () => {
      if (b.dataset.m === S.mode) return;
      setMode(b.dataset.m);
      if (b.dataset.m==='vali') el('t_st')?.scrollIntoView({block:'nearest'});
    });
    el('t_pan').querySelectorAll('.scope-fleet button[aria-pressed]').forEach(button => button.onclick = () => {
      S.layerCars={};
      const active = button.getAttribute('aria-pressed')==='true';
      S.brushWorker = '';
      S.team = active ? '' : button.dataset.team || '';
      S.brushCar = active ? '' : button.dataset.car || '';
      S.brush = active ? 'auto' : button.dataset.type || plannedCars().find(a=>a.id===S.brushCar)?.tehnikaId || 'auto';
      S.paintLayer=''; S.found=null; showSel();
      const layer = surfaceLayer();
      if (layer) S.lay[layer]=true;
      if (surfaceGroup()==='parkla') S.lay.pk_linn=S.lay.pk_era=true;
      S.drawSurface=null;
      gpsFilter = null; gpsSync(); side(); applyLayers();
    });
    if (el('areaDraw')) el('areaDraw').onclick = async () => { await setMode('vaata'); boundaryEdit([]); };
    if (el('areaCancel')) el('areaCancel').onclick = () => boundaryEdit(null);
    if (el('pointUndo')) el('pointUndo').onclick = () => boundaryEdit(S.boundary.slice(0,-1));
    if (el('areaSave')) el('areaSave').onclick = async () => {
      const {id,nimi} = curArea();
      try { await J('piirkond',{id,nimi,piir:S.boundary}); boundaryEdit(null); await reload(); X.toast('Tööala piir salvestatud'); }
      catch(e) { X.toast(e.message); }
    };
    document.querySelectorAll('#t_work_area [data-map-admin]').forEach(b => b.onclick = () => openSettings(b.dataset.mapAdmin));
    if (el('t_lfold')) el('t_lfold').onclick = () => {
      const sec = el('t_lsec'), f = !sec.classList.contains('fold'); sec.classList.toggle('fold', f); el('t_lfold').setAttribute('aria-expanded', String(!f));
      try { localStorage.setItem('rpe_kaart_lst_peidus', f ? '1' : '0'); } catch (e) { /* privaatrežiim */ }
    };
    if (el('t_ap')) el('t_ap').onclick = () => autoPlace();
    if (el('t_chk')) el('t_chk').onclick = checkMap;
    if (el('t_undo')) el('t_undo').onclick = () => planWrite(undo);
    if (el('t_fin')) el('t_fin').onclick = async () => { const n = visible().filter(l => l.geom.length).length; await setMode('vaata'); X.toast(`Salvestatud – kaardil ${n} lõiku`); };
    document.querySelectorAll('#t_list .li').forEach(r => r.onclick = e => { if (e.target.closest('.t_done, .li_d, .li_c, .li_x, .li_p')) return; if (S.pickMode && canEdit()) { togglePick(r.dataset.l); return; } focusLoik(r.dataset.l); });
    document.querySelectorAll('#t_list .li').forEach(r => { r.onmouseenter = () => hlLoik(r.dataset.l, true, false); r.onmouseleave = () => hlLoik(r.dataset.l, false); });
    document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { S.warn = S.warn === b.dataset.w ? '' : b.dataset.w; side(); });
    document.querySelectorAll('[data-road-layer]').forEach(b=>b.onclick=()=>{
      const sel=el('paintLayer'); sel.value=b.dataset.roadLayer; sel.onchange({target:sel});
    });
    if (el('layerCar')) el('layerCar').onchange = e => { S.layerCars[surfaceGroup()] = e.target.value; };
    if (el('paintLayer')) el('paintLayer').onchange=async e=>{
      const street=S.found?.name;
      S.paintLayer=e.target.value; S.drawSurface=null; S.sel=S.found=null; showSel(); clearPreview();
      const layer=surfaceLayer();
      if (layer) S.lay[layer]=true;
      if (surfaceGroup()==='parkla') S.lay.pk_linn=S.lay.pk_era=true;
      side(); await applyLayers();
      if (street && S.mode==='vali' && S.streetQuery===street) focusStreet(street);
    };
    if (el('t_st')) {
      el('streetGo').onclick=()=>{ clearTimeout(stTimer); stSearch(true); };
      el('t_st').oninput=()=>{
        S.streetQuery=el('t_st').value; clearTimeout(stTimer); S.found=null; showSel(); el('t_str').innerHTML='';
        el('t_found_apply')?.closest('.found')?.remove();
        stTimer=setTimeout(()=>stSearch(),220);
      };
      el('t_st').onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); clearTimeout(stTimer); stSearch(true); } };
    }
    if (el('t_found_cancel')) el('t_found_cancel').onclick = () => { S.streetQuery=''; S.found = null; showSel(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('t_found_apply')) el('t_found_apply').onclick = () => {
      const found = S.found;
      if (!found) return;
      const target=inArea().find(l=>l.id===S.target);
      if (target) return planWrite(()=>attach(target,{ways:found.ways},{kiht:surfaceGroup()}));
      if (!brushReady()) return X.toast('Vali enne salvestamist tehnika, auto või brigaad.');
      return markWays(found.ways.map(w=>({...w,n:w.n||found.name})),true);
    };
    bindBulk();
    document.querySelectorAll('.li_c').forEach(b => b.onclick = e => { e.stopPropagation(); colorMenu(b, D.loigud.find(x => x.id === b.dataset.lc)); });
    document.querySelectorAll('.li_x').forEach(b => b.onclick = e => { e.stopPropagation(); delLoik(D.loigud.find(x => x.id === b.dataset.lx)); });
    const filterQ = () => { const q = (S.tq || '').trim().toLowerCase(); let n = 0; document.querySelectorAll('#t_list .li').forEach(r => { r.hidden = !!q && !r.dataset.s.includes(q); if (!r.hidden) n++; }); const nr = document.querySelector('#t_list .tj-nores'); if (nr) nr.hidden = !q || n > 0; };
    if (el('t_q')) { el('t_q').oninput = e => { S.tq = e.target.value; filterQ(); }; filterQ(); }
    if (el('t_csv')) el('t_csv').onclick = csvExport;
    document.querySelectorAll('.t_done').forEach(c => c.onchange = async () => { try { await J('tehtud/' + c.dataset.l, { tehtud: c.checked }); await reload(); } catch (er) { X.toast(er.message); c.checked = !c.checked; } });
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('e_s')) el('e_s').onclick = saveLoik;
    if (el('e_c')) el('e_c').onclick = () => { S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawTemp(); side(); };
    if (el('e_d')) el('e_d').onclick = async () => { if (!confirm('Kustutad lõigu?')) return; try { await J('loik/' + S.edit.id, undefined, 'DELETE'); S.edit = null; await reload(); } catch (er) { X.toast(er.message); } };
    if (el('d_surface')) el('d_surface').onchange = e => {
      S.drawSurface = e.target.value; S.draw = [];
      if (S.drawSurface==='tee') S.paintLayer=paintGroups().find(k=>['tee','tee2','tee3'].includes(k)) || 'tee';
      if (S.drawSurface==='konnitee') S.paintLayer='konnitee';
      drawTemp(); drawRoads(); el('t_pan').innerHTML = editorHtml(); bindSide(); el('d_surface')?.focus();
    };
    if (el('d_n')) el('d_n').oninput = e => { S.drawName = e.target.value; };
    if (el('d_more')) el('d_more').onclick = () => { S.drawMore = !S.drawMore; el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('d_save')) el('d_save').onclick = () => planWrite(saveDrawn);
    if (el('d_undo')) el('d_undo').onclick = () => { S.draw.pop(); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('d_clr')) el('d_clr').onclick = () => { S.draw = []; drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
  }
  async function reload() {
    const generation = viewGeneration, data = await J('andmed');
    if (!map || generation !== viewGeneration) return;
    D = data;
    syncSeason();
    if (!curArea()) S.piirkond = D.piirkonnad[0]?.id || '';
    refreshMap(); drawSigns(); side(); phoneGpsMount(); cityAlerts();
  }

  // ---------- kaart ----------
  // Taustakaart tuleb serverist (seaded: Maa-amet, CARTO, OSM, MapTiler, … või oma URL + API võti); tõrke korral vahetub CARTO-le
  const BACKUP = () => L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { pane: 'map-background', subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap, © CARTO' });
  function curTaust() { let id = ''; try { id = localStorage.getItem('rpe_taust') || ''; } catch (e) { /* */ } const t = D.taustad.find(x => x.id === id && x.valmis); return t || D.taust; }
  const mapKeyNeedsOrigin = id => ['maptiler', 'stadia', 'here', 'thunderforest', 'mapbox', 'oma'].includes(id) ? 'strict-origin' : false;
  function mkBase() {
    const t = curTaust(), ls = t.kihid.map(k => L.tileLayer(k.url, { pane: 'map-background', tms: !!k.tms, maxZoom: 20, maxNativeZoom: k.nz || 19, subdomains: k.sub || 'abc', opacity: k.op ?? 1, attribution: t.attr, referrerPolicy: mapKeyNeedsOrigin(t.id) }));
    const quiet = !['foto', 'esri_sat', 'oma'].includes(t.id);
    return { main: L.layerGroup(ls), layers: ls, backup: BACKUP(), quiet };
  }
  function setBase() {
    const viewMap = map, layers = baseLayers;
    map.getPane('map-background').classList.toggle('base-quiet', layers.quiet);
    const primary = layers.layers[0];
    if (primary) {
      let loaded = false, failed = false;
      primary.on('loading', () => { loaded = failed = false; });
      primary.on('tileload', () => { loaded = true; });
      primary.on('tileerror', () => { failed = true; });
      primary.on('load', () => {
        if (loaded || !failed || viewMap !== map || baseLayers !== layers || !map.hasLayer(layers.main)) return;
        logAdd(false, 'Taustakaart ei laadinud. Kasutan varukaarti CARTO.');
        // eemaldamine järgmisse tsüklisse: Leaflet kasutab kaarti veel 'load' sündmuse lõpus
        setTimeout(() => {
          if (viewMap !== map || baseLayers !== layers || !map.hasLayer(layers.main)) return;
          layers.layers.forEach(layer => ['loading', 'tileload', 'tileerror', 'load'].forEach(ev => layer.off(ev)));
          map.removeLayer(layers.main);
          layers.backup.addTo(map).bringToBack();
          map.getPane('map-background').classList.add('base-quiet');
        }, 0);
      });
    }
    layers.main.addTo(map);
  }
  let katLayer = null;
  function syncKat() {
    if (!map) return;
    const k = (D.katted || []).find(x => x.id === 'kataster');
    if (!k) return;
    if (S.lay.kataster && !katLayer) {
      katLayer = L.layerGroup(k.kihid.map(layer => {
        const options = { minZoom: layer.minZoom || 16, maxZoom: 20, pane: 'map-cadastre', opacity: .68, attribution: k.attr };
        if (layer.wms) return L.tileLayer.wms(layer.url, { ...options, layers: layer.wms, format: 'image/png', transparent: true, version: '1.3.0' });
        return L.tileLayer(layer.url, { ...options, tms: !!layer.tms, maxNativeZoom: layer.nz || 19 });
      })).addTo(map);
    }
    if (!S.lay.kataster && katLayer) { map.removeLayer(katLayer); katLayer = null; }
  }
  function switchBase(id) {
    try { localStorage.setItem('rpe_taust', id); } catch (e) { /* */ }
    if (map.hasLayer(baseLayers.main)) map.removeLayer(baseLayers.main); if (map.hasLayer(baseLayers.backup)) map.removeLayer(baseLayers.backup);
    baseLayers = mkBase(); setBase(); baseLayers.main.eachLayer(l => l.bringToBack()); bar();
  }
  function initMap() {
    map = L.map('tmap', { zoomControl: true, preferCanvas: true, renderer: L.canvas({ tolerance: matchMedia('(pointer: coarse)').matches ? 14 : 7 }) }).setView([58.7, 25.3], 7);
    map.attributionControl.addAttribution('Teed: Maa- ja Ruumiamet (ETAK, CC BY 4.0) · kõnniteed ja kihid © OpenStreetMap');
    for (const [pane, z] of [['map-background', 200], ['map-cadastre', 340], ['map-areas', 360], ['map-roads', 375], ['map-crossings', 390], ['map-report', 430], ['map-report-track', 440], ['map-names', 550], ['map-points', 600]]) {
      const node = map.createPane(pane);
      node.style.zIndex = z;
      if (pane === 'map-names') node.style.pointerEvents = 'none';
    }
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    baseLayers = mkBase(); setBase();
    featLayer = L.layerGroup().addTo(map);
    roadsLayer = L.layerGroup().addTo(map);
    nameLayer = L.layerGroup().addTo(map);
    zebraLayer = L.layerGroup().addTo(map);
    mkLayer = L.layerGroup().addTo(map);
    segLayer = L.layerGroup().addTo(map);
    segLbl = L.layerGroup().addTo(map);
    selLayer = L.layerGroup().addTo(map);
    drawLayer = L.layerGroup().addTo(map);
    if (!D.roll.juht && root.RPETOO_KAM) root.RPETOO_KAM.sync(kamApi());
    if (root.RPETOO_GPS && (canEdit() || (D.roll && D.roll.kaik))) root.RPETOO_GPS.watch(gpsApi());
    map.on('zoomend', () => { drawSigns(); refreshMap(); restyleRoads(); drawNames(); drawFeat(); drawZebra(); mapLayerHints(); });
    map.on('moveend', () => {
      drawNames(); drawSegLabels();
      clearTimeout(layerMoveTimer);
      if (wideArea()) layerMoveTimer = setTimeout(() => {
        if (map && !D.roll.juht && layerScope().key !== activeLayerScope) applyLayers();
      }, 180);
    });
    // Vali tänav: hiirega liikudes esile tõstetakse lähim tänav (sama, mille klõps värvib)
    let hoverT = 0;
    map.on('mousemove', e => {
      if (S.mode !== 'vali' || !canEdit() || !S.teed || matchMedia('(pointer: coarse)').matches) return;
      const now = Date.now(); if (now - hoverT < 70) return; hoverT = now;
      if (S.teed.bounds !== layerScope().key) return;
      const w = nearestWay(e.containerPoint);
      if (!w) { if (S.hoverW) { S.hoverW = null; clearPreview(); } return; }
      if (S.hoverW !== w) { S.hoverW = w; clearPreview(); preview(w); }
    });
    map.on('mouseout', () => { S.hoverW = null; clearPreview(); });
    bindRectangle(map.getContainer());
    map.on('click', e => { if (S.boundary && canEdit()) return boundaryEdit([...S.boundary,[e.latlng.lat,e.latlng.lng]]); if (S.place && canEdit()) { addSign(e.latlng); return; } if (S.mode === 'vali' && canEdit() && S.teed) { if (brushReady() && !e.originalEvent.shiftKey && !e.originalEvent.ctrlKey && !e.originalEvent.metaKey) {
      const feature = surfaceItems().find(w=>inRing([e.latlng.lat,e.latlng.lng],w.g));
      const hit = feature || nearestWay(e.containerPoint);
      if (hit) onWayClick(hit,false); else X.toast('Vali hooldusrühma kuuluv objekt või joonista lõik.');
      return;
    }
    const pk = (e.originalEvent.shiftKey || e.originalEvent.ctrlKey || e.originalEvent.metaKey) ? null : parkAt(e.latlng, e.containerPoint); if (pk) { clearPreview(); planWrite(() => parkPaint(pk)); return; } const w = nearestWay(e.containerPoint); if (w) { clearPreview(); onWayClick(w, e.originalEvent.shiftKey || e.originalEvent.ctrlKey || e.originalEvent.metaKey); } else X.toast('Siin ei ole tänavat. Klõpsa tänava lähedal, lülita parkla märkimiseks sisse kiht „Linna parklad“ / „Era parklad“ või vali „Joonista“.'); return; } if (S.mode === 'joonista' && canEdit()) { addDrawAnchor(e); } });
    let position;
    el('t_loc').onclick = () => map.locate({setView:true, maxZoom:17, enableHighAccuracy:true, timeout:12000});
    map.on('locationfound', e => {
      position?.remove();
      position = L.layerGroup([L.circle(e.latlng,{radius:e.accuracy,interactive:false}),
        L.circleMarker(e.latlng,{color:'white',fillColor:'#1756cc',fillOpacity:1,radius:8}).bindTooltip('Minu asukoht')]).addTo(map);
    });
    map.on('locationerror', () => X.toast('Asukohta ei leitud. Kontrolli GPS-i, brauseri asukohaluba ja HTTPS-ühendust.'));
    if (!D.roll.juht) mkCatalog().then(() => { if (map) { drawSigns(); side(); } }).catch(() => {});
    if (!window.__mkEsc) { window.__mkEsc = true; document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.place) endPlace(); }); }
  }
  function assignmentEditor(row) {
    const groups = [
      ['tootaja', 'Töötajad', D.kasutajad.filter(u => u.juht)],
      ['brigaad', 'Brigaadid', D.brigaadid],
      ['auto', 'Autod ja masinad', D.autod]
    ];
    const saved = new Map((row.maarangud || []).map(m => [m.liik + ':' + m.id, m]));
    const dialog = modal(`<h2>Töö tegijad</h2><p>${E(row.nimi)}</p><form class="section-assignees">
      ${groups.map(([id, title, rows]) => `<fieldset><legend>${title}</legend>${rows.map(entry => {
        const key = id + ':' + entry.id, assignment = saved.get(key);
        return `<div class="assignee-row"><label class="keep"><input type="checkbox" name="tegija" value="${E(key)}"${assignment ? ' checked' : ''}> ${E(entry.nimi)}${id === 'auto' && entry.number ? ' · ' + E(entry.number) : ''}${assignment?.gps ? ' · ' + E(assignment.gps.protsent) + '% GPS' : ''}</label>
          ${assignment?.gps?.geom?.length ? `<button type="button" data-assignment-track="${E(key)}">Näita läbitud osa</button>` : ''}
          ${assignment ? `<button type="button" data-assignment-state="${E(key)}" data-complete="${assignment.tehtud ? 'false' : 'true'}">${assignment.tehtud ? 'Tehtud · muuda ootele' : 'Märgi tehtuks'}</button>` : ''}</div>`;
      }).join('') || '<p>Valikuid pole.</p>'}</fieldset>`).join('')}
      <p role="status"></p><button class="pri" type="submit">Salvesta määrangud</button></form>`);
    const form = dialog.querySelector('form');
    const save = async body => {
      const controls = [...form.querySelectorAll('button,input')];
      controls.forEach(button => button.disabled = true);
      try { await J('loigu-maarangud/' + row.id, body); dialog.querySelector('#m_x').click(); await reload(); }
      catch (error) { form.querySelector('[role=status]').textContent = error.message; controls.forEach(button => button.disabled = false); }
    };
    form.onsubmit = e => {
      e.preventDefault();
      const maarangud = new FormData(form).getAll('tegija').map(value => {
        const [liik, id] = value.split(':');
        return { liik, id };
      });
      save({ maarangud });
    };
    form.querySelectorAll('[data-assignment-track]').forEach(button => button.onclick = () => {
      const match = saved.get(button.dataset.assignmentTrack);
      if (!match?.gps.geom.length) return;
      dialog.querySelector('#m_x').click();
      clearReport();
      reportLayer = L.featureGroup().addTo(map);
      L.polyline(row.geom, { pane: 'map-report', color: '#bd5d15', weight: 8, opacity: .8, dashArray: '4 5' }).addTo(reportLayer);
      L.polyline(match.gps.geom, { pane: 'map-report-track', color: '#137b57', weight: 6, opacity: .98 }).addTo(reportLayer);
      el('t_report_off').hidden = false;
      el('t_report_label').textContent = `${row.nimi} · ${match.gps.protsent}% läbitud`;
      const bounds = reportLayer.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds.pad(.18), { maxZoom: 18 });
      gpsSync();
    });
    form.querySelectorAll('[data-assignment-state]').forEach(button => button.onclick = () => save({ maarang: button.dataset.assignmentState, tehtud: button.dataset.complete === 'true' }));
  }
  function popupHtml(l) {
    const th = thOf(l), c = carOf(l.autoId), worker = D.kasutajad.find(u => u.id === l.juhtId);
    const done = l.staatus === 'tehtud';
    const work = D.toolaadid.find(t => t.id === l.toolaadId);
    const meta = [
      ['Tööliik', work?.nimi],
      ['Pikkus', l.pikkus ? fmtM(l.pikkus) : ''],
      ['Laius', l.laius ? String(l.laius).replace('.', ',') + ' m' : ''],
      ['Auto', c && carName(c)],
      ['Töötaja', worker?.nimi]
    ];
    return `<article class="pk section-card">
      <header class="section-title"><strong>${E(l.nr || l.jrk)}. ${E(l.nimi)}</strong><span class="section-status${done ? ' done' : ''}">${done ? 'Tehtud' : 'Ootel'}</span></header>
      ${th ? `<span class="section-category"><i style="--fleet-color:${E(th.varv)}" aria-hidden="true"></i>${E(th.nimi)}</span>` : ''}
      <dl class="section-meta">${meta.filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${E(value)}</dd></div>`).join('')}</dl>
      ${l.markus ? `<p class="section-note">${E(l.markus)}</p>` : ''}
      ${done && l.tehtud ? `<p class="section-note">${E(l.tehtud.kes)} · ${fmtT(l.tehtud.t)}</p>` : ''}
      ${l.maarangud?.length ? `<p class="section-note">${l.maarangud.filter(m => m.tehtud).length} / ${l.maarangud.length} määrangut tehtud</p>` : ''}
      ${canEdit() ? `<div class="section-actions">${l.maarangud?.length ? '' : `<button type="button" class="${done ? '' : 'pri'}" data-pa="done">${done ? 'Märgi ootele' : 'Märgi tehtuks'}</button>`}<button type="button" data-pa="assign">Määra tegijad</button><button type="button" data-pa="edit">Muuda lõiku</button></div>
        <details class="section-more"><summary>Asukoht, värv ja muud toimingud</summary>
          <div class="section-actions"><button type="button" data-pa="add">Lisa tänav</button><button type="button" data-pa="move">Muuda asukohta</button><button type="button" data-pa="del" class="dang">Kustuta</button></div>
          ${D.tehnika.length ? `<div class="pk_th" aria-label="Muuda kategooriat">${D.tehnika.map(t => `<button type="button" data-pt="${E(t.id)}" aria-label="${E(t.nimi)}" title="${E(t.nimi)}" style="background:${E(t.varv)}"${t.id === th?.id ? ' class="on"' : ''}></button>`).join('')}</div>` : ''}
        </details>` : ''}
    </article>`;
  }
  function openPopup(l, latlng) {
    if (D.roll.juht) {
      root.RPETOO_SHIFT?.select(l.id); workerList();
      const t = D.toolaadid.find(item => item.id === l.toolaadId);
      L.popup({ maxWidth: 280 }).setLatLng(latlng).setContent(`<div class="pk"><b>${E(l.nimi)}</b><br>${E(workerState(l).nimi)}${t ? ' · ' + E(t.nimi) : ''}${l.markus ? '<br>' + E(l.markus) : ''}</div>`).openOn(map);
      return;
    }
    const p = L.popup({ maxWidth: 345, minWidth: 220, className: 'rpe-section-popup' }).setLatLng(latlng).setContent(popupHtml(l)).openOn(map);
    const root2 = p.getElement(); if (!root2) return;
    root2.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { map.closePopup(); if (b.dataset.pt !== (l.tehnikaId || '')) setTh(l, b.dataset.pt); });
    root2.querySelectorAll('[data-pa]').forEach(b => b.onclick = async () => {
      if (b.dataset.pa === 'assign') { map.closePopup(); assignmentEditor(l); return; }
      if (b.dataset.pa === 'add') { map.closePopup(); S.target = l.id; await setMode('vali'); X.toast(`Klõpsa tänaval – see lisatakse lõiku „${l.nimi}“`); return; }
      if (b.dataset.pa === 'move') { map.closePopup(); placeFlow(l); return; }
      if (b.dataset.pa === 'edit') { map.closePopup(); S.edit = l; S.sel = null; side(); return; }
      if (b.dataset.pa === 'del') { delLoik(l); return; }
      try { await J('tehtud/' + l.id, { tehtud: l.staatus !== 'tehtud' }); map.closePopup(); await reload(); } catch (er) { X.toast(er.message); }
    });
  }
  // Lõigu joone paksus sõltub suumist; tehtud lõik on õhem (värv = mõõde, joone kuju = staatus)
  const segW = () => Math.max(3, Math.min(9, (map ? map.getZoom() : 14) - 8)) + (D && D.roll.juht ? 2 : 0);
  function hlLoik(id, on, scroll) {
    const e = S.segPl.get(id);
    if (e) { e.setStyle(on ? { weight: e._base.weight + 3, opacity: 1 } : e._base); if (on) { e.bringToFront(); e.stripes?.forEach(line => line.bringToFront()); } }
    const r = document.querySelector(`#t_list .li[data-l="${id}"]`); if (r) { r.classList.toggle('hl', on); if (on && scroll) r.scrollIntoView({ block: 'nearest' }); }
  }
  function drawSegLabels() {
    if (!segLbl) return; segLbl.clearLayers();
    if (!map || S.mode === 'vali' || map.getZoom() < 16) return;
    const bnd = map.getBounds(), seen = new Set(); let n = 0;
    for (const l of loikList()) {
      const gg = l.geom.reduce((a, g) => g.length > a.length ? g : a, l.geom[0]), p = gg[Math.floor(gg.length / 2)];
      if (!bnd.contains(p)) continue;
      const pt = map.latLngToContainerPoint(p), k = Math.round(pt.x / 34) + ':' + Math.round(pt.y / 20);
      if (seen.has(k) || ++n > 150) continue; seen.add(k);
      L.marker(p, { pane: 'map-names', interactive: false, keyboard: false, icon: L.divIcon({ className: 'seg-lbl', html: `<b style="--c:${E(colorOf(l))}">${E(l.nr || l.jrk)}</b>`, iconSize: [0, 0] }) }).addTo(segLbl);
    }
  }
  // Kaardil joonistatavad värvitud lõigud (tänava valimisel kõik piirkonna lõigud, muidu filtrite järgi)
  function loikList() {
    if (!map || !D) return [];
    if (D.roll.juht) return inArea().filter(row => row.geom.length);
    if (S.mode === 'vali') return inArea().filter(x => x.geom.length && matchesFilter(x));
    return visible().filter(x => x.geom.length && S.lay.tood);
  }
  // Värvitud tänava nimi jääb alati loetavaks: silt on joone peal (nimede paan on joonte kohal)
  function loikNames(placed, named) {
    if (map.getZoom() < 15) return;
    const screen = map.getSize(), viewport = L.bounds([12, 12], [screen.x - 12, screen.y - 12]), font = map.getZoom() >= 17 ? 13 : 12;
    const cands = [];
    for (const l of loikList()) {
      const nm = String(l.nimi || '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
      if (!nm || /^Nimetu teelõik/i.test(nm)) continue;
      let best = null;
      for (const g of l.geom) {
        if (g.length < 2) continue;
        let a = map.latLngToContainerPoint(g[0]);
        for (let i = 1; i < g.length; i++) {
          const b = map.latLngToContainerPoint(g[i]), seg = L.LineUtil.clipSegment(a, b, viewport); a = b;
          if (!seg) continue; const len = seg[0].distanceTo(seg[1]);
          if (!best || len > best.len) best = { len, seg };
        }
      }
      if (best && best.len >= 10) cands.push({ l, nm, ...best });
    }
    cands.sort((x, y) => y.len - x.len);
    const centers=new Map();
    for (const c of cands.slice(0, 160)) {
      const [a, b] = c.seg, center = a.add(b).divideBy(2), angle = Math.atan2(b.y - a.y, b.x - a.x);
      const w2 = c.nm.length * font * .3 + 8, h2 = font / 2 + 6;
      const dx = Math.abs(Math.cos(angle)) * w2 + Math.abs(Math.sin(angle)) * h2, dy = Math.abs(Math.sin(angle)) * w2 + Math.abs(Math.cos(angle)) * h2;
      const box = [center.x - dx, center.y - dy, center.x + dx, center.y + dy];
      if (box[0]<2 || box[1]<2 || box[2]>screen.x-2 || box[3]>screen.y-2) continue;
      if (placed.some(r => r[0] < box[2] && r[2] > box[0] && r[1] < box[3] && r[3] > box[1])) continue;
      const key=norm(c.nm), previous=centers.get(key) || [];
      if (previous.some(pt=>pt.distanceTo(center)<320)) continue;
      centers.set(key,[...previous,center]);
      placed.push(box); named.add(key);
      let deg = angle * 180 / Math.PI; if (deg > 90) deg -= 180; if (deg < -90) deg += 180;
      L.marker(map.containerPointToLatLng(center), { pane: 'map-names', interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0],
        html: `<span class="rn lk" style="font-size:${font}px;transform:translate(-50%,-50%) rotate(${deg.toFixed(1)}deg)">${E(c.nm)}</span>` }) }).addTo(nameLayer);
    }
  }
  function stripes(geom,w,opacity,layer) {
    const stripe={smoothFactor:0,weight:Math.max(1.5,w*.38),opacity,lineCap:'butt',interactive:false};
    return [L.polyline(geom,{...stripe,color:'#111'}).addTo(layer),
      L.polyline(geom,{...stripe,color:'#fff',dashArray:'6 6'}).addTo(layer)];
  }
  function refreshMap(fit) {
    if (!map) return;
    const a = curArea(); if (a && fit) map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
    if (!S.boundary) drawBoundary();
    totals(); segLayer.clearLayers(); S.segPl = new Map(); const inspect = S.mode === 'vaata', w0 = segW();
    // „Töölõigud“ kiht (päise rippmenüüs): värvitud lõigud; tänava valimisel on need alati nähtaval
    const list = loikList(), wOf = l => l.staatus === 'tehtud' ? Math.max(2.5, w0 * .6) : w0;
    if (D.roll.juht) for (const l of list) {
      if (!['parkla','pk_linn','pk_era','plats'].includes(roadClass(l)) && !/parkla|plats/i.test(l.nimi)) continue;
      for (const ring of l.geom) {
        const first = ring[0], last = ring.at(-1);
        if (ring.length < 4 || first[0] !== last[0] || first[1] !== last[1]) continue;
        L.polygon(ring, { stroke: false, fillColor: colorOf(l), fillOpacity: .24 }).on('click', ev => {
          L.DomEvent.stopPropagation(ev); openPopup(l, ev.latlng);
        }).addTo(segLayer);
      }
    }
    for (const l of list) { const sel = S.pick.has(l.id); L.polyline(l.geom, { smoothFactor:0, color: sel ? '#0ea5e9' : '#fff', weight: wOf(l) + (sel ? 7 : 3), opacity: sel ? .9 : .85, lineCap: 'round', interactive: false }).addTo(segLayer); }
    for (const l of list) {
      const done = l.staatus === 'tehtud', w = wOf(l), o = done ? 0.6 : 0.95;
      const pl = L.polyline(l.geom, { smoothFactor:0, color: colorOf(l), weight: w, opacity: o, lineCap: 'round', interactive: inspect }).addTo(segLayer);
      pl._base = { weight: w, opacity: o }; S.segPl.set(l.id, pl);
      if (roadClass(l)==='konnitee') pl.stripes=stripes(l.geom,w,o,segLayer); else if (done) L.polyline(l.geom, { smoothFactor:0, color: '#fff', weight: Math.max(1, w * .3), opacity: .95, dashArray: '1 5', lineCap: 'round', interactive: false }).addTo(segLayer);
      if (inspect) {
        pl.bindTooltip(E(`${l.nr || l.jrk}. ${l.nimi}${(thOf(l) ? ' · ' + thOf(l).nimi : '')}${done ? ' ✔' : ''}`), { sticky: true });
        pl.on('click', ev => { L.DomEvent.stopPropagation(ev); if (S.pickMode && canEdit()) { togglePick(l.id); return; } openPopup(l, ev.latlng); });
        pl.on('mouseover', () => hlLoik(l.id, true, true)); pl.on('mouseout', () => hlLoik(l.id, false));
      }
    }
    drawSegLabels(); drawNames(); selLayer.eachLayer(x => x.bringToFront && x.bringToFront());
    const lb = el('t_leg'); if (lb && !lb.hidden) legend(true, true);
  }
  // Lõigu asukoha leidmine ja parandamine: tänav leitakse nime järgi, kaart suumib sinna ja küsib kinnitust.
  // Sobimatu tulemuse korral saab valida teise pakutud tänava, otsida ise või valida tänava kaardilt.
  function streetsMatching(q, limit = 6) {
    const k = norm(q), toks = k.split(' ').filter(x => x.length > 2); if (!k || !S.teed) return [];
    return [...S.teed.byName.keys()].map(n => { const nk = norm(n); return { n, s: nk === k ? 0 : nk.startsWith(k) || k.startsWith(nk) ? 1 : nk.includes(k) ? 2 : toks.length && toks.every(t => nk.includes(t)) ? 3 : toks.some(t => nk.includes(t)) ? 4 : 9 }; })
      .filter(x => x.s < 9).sort((a, b) => a.s - b.s || a.n.length - b.n.length || a.n.localeCompare(b.n, 'et')).slice(0, limit).map(x => x.n);
  }
  function waysOfName(name,foot) {
    const all=S.teed.byName.get(name) || [];
    const exact=all.filter(w=>w.k!=='crossing' && SIDEW.has(w.h)===foot);
    return foot && !exact.length ? nearFoot(all).filter(w=>!w.n) : exact;
  }
  let placeHl = [];
  const clearPlaceHl = () => { placeHl.forEach(x => { if (selLayer) selLayer.removeLayer(x); }); placeHl = []; };
  async function placeFlow(l, q) {
    if (!canEdit() || !map) return; const viewMap = map;
    if (!S.teed) { X.toast('Laen tänavaid…'); try { await loadTeed(); } catch (e) { X.toast(e.message); return; } }
    if (map !== viewMap) return;
    if (!S.teed) { X.toast('Tänavaid ei saanud laadida – proovi hiljem uuesti'); return; }
    const best = q === undefined ? streetFinder()(l.nimi) : null;
    const cand = [...new Set([...(best ? [best] : []), ...streetsMatching(q === undefined ? l.nimi : q)])].slice(0, 6);
    let foot=roadClass(l)==='konnitee';
    const show = (name, others, query) => {
      if (map !== viewMap) return; clearPlaceHl(); map.closePopup();
      let ways = null, m = 0, center = map.getCenter();
      if (name) ways=waysOfName(name,foot);
      if (ways?.length) {
        m = Math.round(ways.reduce((t, x) => t + lenM(x.g), 0)); const bounds = L.latLngBounds(ways.flatMap(x => x.g)); center = bounds.getCenter();
        for (const x of ways) placeHl.push(L.polyline(x.g, { smoothFactor:0, color: '#0ea5e9', weight: 14, opacity: .45, lineCap: 'round', interactive: false }).addTo(selLayer));
        map.fitBounds(bounds, { maxZoom: 18, padding: [70, 70] });
      }
      const d = document.createElement('div'); d.className = 'pk pf';
      d.innerHTML = `<b>${l.nr ? E(l.nr) + '. ' : ''}${E(l.nimi)}</b><br>`
        + (name ? `<select aria-label="Asukoha kaardikiht" data-place-layer><option value="tee">Sõidutee</option><option value="konnitee"${foot?' selected':''}>Kõnnitee või kergliiklustee</option></select>`:'')
        + (ways?.length ? `<small>${l.geom.length ? 'Uus asukoht (praegune asendatakse):' : 'Kaardil asukohta polnud. Leitud tänav:'}</small><br><b>${E(name)}</b> <small>${fmtM(m)}</small><div class="seg" style="margin:6px 0"><button type="button" data-x="ok">✔ Kasuta seda</button><button type="button" data-x="map" title="Klõpsa kaardil tänaval, mis lõiku lisatakse">Vali kaardilt</button></div>`
          : `<small>Sellel kihil sobivat tänavat ei leitud.</small><div class="seg" style="margin:6px 0"><button type="button" data-x="map">Vali kaardilt</button></div>`)
        + (others.length ? `<div class="pf_o"><small>Teised sarnased:</small><div class="seg">${others.map((n, i) => `<button type="button" data-o="${i}">${E(n)}</button>`).join('')}</div></div>` : '')
        + `<form class="pf_f" style="display:flex;gap:4px;margin-top:6px"><input name="q" placeholder="Otsi tänavat nime järgi…" value="${E(query || '')}" autocomplete="off" style="flex:1;min-width:0"><button type="submit">Otsi</button></form>`;
      const pop = L.popup({ maxWidth: 340, minWidth: 250, closeOnClick: false }).setLatLng(center).setContent(d).openOn(map);
      pop.on('remove', clearPlaceHl);
      const ok = d.querySelector('[data-x="ok"]'), mp = d.querySelector('[data-x="map"]');
      const select=d.querySelector('[data-place-layer]');
      if (select) select.onchange=()=>{ foot=select.value==='konnitee'; show(name,others,query); };
      if (ok) ok.onclick = () => planWrite(async () => { map.closePopup(); await attach(l, { ways },{kiht:foot?'konnitee':'tee'}); const nl = D.loigud.find(x => x.id === l.id); if (map && nl?.geom.length) focusLoik(nl.id); });
      if (mp) mp.onclick = async () => { map.closePopup(); S.target = l.id; await setMode('vali'); X.toast(`Klõpsa tänaval – see lisatakse lõiku „${l.nimi}“`); };
      d.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { const i = +b.dataset.o, rest = [name, ...others.filter((_, j) => j !== i)].filter(Boolean); show(others[i], rest, query); });
      d.querySelector('.pf_f').onsubmit = e => { e.preventDefault(); const v = d.querySelector('[name=q]').value.trim(); if (v.length < 2) return; const r = streetsMatching(v); if (!r.length) { X.toast('Tänavat ei leitud'); return; } show(r[0], r.slice(1), v); };
    };
    show(cand[0], cand.slice(1), q === undefined ? '' : q);
  }
  async function focusLoik(id, point) {
    const l = D.loigud.find(x => x.id === id), viewMap = map;
    if (!l || !viewMap) return;
    if (!l.geom.length) { if (!canEdit()) return; return placeFlow(l); }
    const bounds = L.polyline(l.geom).getBounds();
    viewMap.fitBounds(bounds.pad(.4), { maxZoom: 18 });
    setTimeout(() => { if (map === viewMap && S.piirkond === l.piirkondId) openPopup(l, point || bounds.getCenter()); }, 250);
  }
  async function loadTeed(refresh) {
    const before = S.teed;
    const warning = await loadLayer('teed', 'teed', refresh, indexTeed);
    if (S.teed && S.teed !== before) wayCache.clear();
    return warning;
  }
  // Nimekirja objektid paigutatakse kaardile automaatselt: tänav leitakse nime järgi (koos lähedal kulgevate kõnni- ja kergliiklusteedega),
  // värv tuleb objekti tehnikast. Leidmata jäänud (nt „Tervisekeskus“) jäävad märgiga ⚠ käsitsi paigutamiseks.
  // Lõigu nimele vastav tänavanimi ETAK/OSM andmetes: täpne (normaliseeritud), eesliide või kõik sõnad sisalduvad (ainult kui üheselt)
  function streetFinder() {
    const strict = wideArea();
    const keys = new Map(); for (const n of S.teed.byName.keys()) { const k = norm(n); if (k) (keys.get(k) || keys.set(k, []).get(k)).push(n); }
    const toks = k => k.split(' ').filter(x => x.length > 2);
    return nimi => {
      const k = norm(nimi); if (!k) return null;
      if (keys.has(k)) return keys.get(k)[0];
      if (strict) return null;
      const pre = [...keys.keys()].filter(x => x.startsWith(k + ' ') || k.startsWith(x + ' ')); if (pre.length === 1) return keys.get(pre[0])[0];
      const t = toks(k); if (!t.length) return null;
      const all = [...keys.keys()].filter(x => { const u = toks(x); return u.length && (t.every(w => u.includes(w)) || u.every(w => t.includes(w))); });
      return all.length === 1 ? keys.get(all[0])[0] : null;
    };
  }
  // Kontroll: mis on kaardil määramata ja millistel värvitud tänavatel on osi värvimata (sama nimega teelõigud, mis pole üheski lõigus)
  async function checkMap() {
    if (!canEdit() || !S.piirkond) return;
    X.toast('Kontrollin tänavaid…');
    try { await loadTeed(); } catch (e) { X.toast(e.message); return; }
    const checkScope = layerScope().key, checkView = map, scoped = wideArea();
    const checkCurrent = () => checkView === map && checkScope === layerScope().key;
    if (S.teed?.bounds !== checkScope) return;
    const find = streetFinder(), owned = ownedKeys(), ls = inArea().slice().sort((a, b) => a.jrk - b.jrk);
    const place = [], miss = [], more = [];
    for (const l of ls) {
      const n = find(l.nimi);
      if (!l.geom.length) { if (n) place.push({ l, n }); else if (!scoped) miss.push({ l, n }); continue; }
      if (!n) continue;
      const have = new Set(l.geom.filter(g => g.length > 1).map(wk)), add = waysOfName(n,roadClass(l)==='konnitee').filter(w => !have.has(wk(w.g)) && !owned.has(wk(w.g)));
      if (add.length) more.push({ l, n, add, m: Math.round(add.reduce((t, w) => t + lenM(w.g), 0)) });
    }
    const li = (a, f) => a.length ? `<ul style="margin:4px 0 10px;padding-left:18px">${a.map(f).join('')}</ul>` : '';
    const m = modal(`<h2>Kaardi kontroll</h2>
      ${scoped ? '<p class="muted">Kontrollitakse laaditud kaardiala tänavaid.</p>' : ''}
      <p>${place.length ? `<b>${place.length}</b> objekti pole kaardil, aga tänav leiti nime järgi.` : 'Kõik leitavad objektid on kaardil.'}</p>${li(place, x => `<li>${E(x.l.nimi)} → ${E(x.n)}</li>`)}
      <p>${more.length ? `<b>${more.length}</b> värvitud tänaval on osi, mis pole värvitud (kokku ${fmtM(more.reduce((t, x) => t + x.m, 0))}).` : 'Värvitud tänavatel pole värvimata osi.'}</p>${li(more, x => `<li>${E(x.l.nimi)} <small>+${fmtM(x.m)}</small></li>`)}
      ${scoped ? '' : `<p>${miss.length ? `<b>${miss.length}</b> objekti ei leidnud nime järgi – värvi need käsitsi („Vali tänav“ või „Joonista“):` : 'Käsitsi paigutada pole midagi.'}</p>${li(miss, x => `<li><a href="#" data-f="${x.l.id}">${E(x.l.nimi)}</a></li>`)}`}
      <div class="seg">${place.length || more.length ? '<button class="pri" id="ck_go">Paiguta ja täienda</button>' : ''}<button id="ck_x">Sulge</button></div>`);
    m.querySelectorAll('[data-f]').forEach(a => a.onclick = e => { e.preventDefault(); m.remove(); focusLoik(a.dataset.f); });
    el('ck_x').onclick = () => m.remove();
    if (el('ck_go')) el('ck_go').onclick = async () => {
      m.remove(); let ok = 0, bad = 0;
      for (const { l, n } of place) {
        if (!checkCurrent() || S.teed?.bounds !== checkScope) break;
        const ways = waysOfName(n,roadClass(l)==='konnitee').filter(w => !owned.has(wk(w.g)));
        if (!ways.length) { bad++; continue; }
        try { await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: ways.map(x => x.g).slice(0, 380) }); ok++; } catch (e) { bad++; }
      }
      for (const { l, add } of more) {
        if (!checkCurrent()) break;
        try { await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: [...l.geom, ...add.map(x => x.g)].slice(0, 380) }); ok++; } catch (e) { bad++; }
      }
      await reload(); if (map) refreshMap();
      X.toast(`Uuendatud ${ok} lõiku${bad ? `, ${bad} ebaõnnestus` : ''}`);
    };
  }
  async function autoPlace(quiet) {
    if (!canEdit() || !S.piirkond) return;
    const scoped = wideArea();
    if (scoped && quiet) return;
    const todo = inArea().filter(l => !l.geom.length); if (!todo.length) { if (!quiet) X.toast('Kõik objektid on juba kaardil'); return; }
    X.toast('Paigutan objekte kaardile…');
    try { await loadTeed(); } catch (e) { X.toast(e.message); return; }
    const startScope = layerScope().key;
    if (S.teed?.bounds !== startScope) return;
    const find = streetFinder();
    let ok = 0, miss = 0;
    for (const l of todo) {
      if (layerScope().key !== startScope || S.teed?.bounds !== startScope) break;
      const n = find(l.nimi); if (!n) { miss++; continue; }
      const ways = waysOfName(n,roadClass(l)==='konnitee');
      try { await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: ways.map(x => x.g).slice(0, 380) }); ok++; } catch (e) { miss++; }
    }
    await reload(); if (map) refreshMap();
    X.toast(`Kaardile paigutatud ${ok} objekti${miss ? (scoped ? `, ${miss} jäi paigutamata` : `, ${miss} jäi käsitsi paigutada (⚠)`) : ''}`);
  }
  // Värvimisel peab kaart näitama tehnika värve; muu „Värvi järgi“ (nt Töötaja) jätaks värvitud tänava halliks
  function tehnikaView() {
    let ch = false;
    if (S.varvi !== 'tehnika') { S.varvi = 'tehnika'; const v = el('t_vm'); if (v) v.value = 'tehnika'; ch = true; }
    // kaart näitab ainult ühe tehnika värvi, aga värvime teisega: tulemus jääks nähtamatuks
    if (S.thFilter) { S.thFilter = ''; const filter = el('t_th_filter'); if (filter) filter.value = ''; ch = true; }
    if (ch) X.toast('Kaart näitab nüüd kõiki tehnika värve, et värvitud tänav oleks nähtav');
    return ch;
  }
  async function setMode(m) {
    if (m === 'vali' || m === 'joonista') {
      tehnikaView();
      if (el('t_work')) el('t_work').open = true;
    }
    if (m === 'vali' && S.mode !== 'vali') S.savedN = 0;
    S.streetQuery='';
    if (m === 'vaata') S.target = '';
    S.mode = m; S.found = null; S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawTemp(); roadsLayer.clearLayers(); S.layers = new Map();
    refreshMap(); side();
    await applyLayers();
    if (map && S.mode === m) refreshMap();
  }
  // Magistraalid, kohalikud tänavad ja kõrvalteed saavad eri kaaluga joone.
  const majorRoad = h => /^(motorway|trunk|primary|secondary)(?:_link)?$/.test(h);
  const localRoad = h => /^(tertiary|residential|unclassified|living_street)$/.test(h);
  function roadStyle(w) {
    const foot = SIDEW.has(w.h), z = map ? map.getZoom() : 14;
    if (S.mode === 'vali') { const zz = Math.max(0, z - 15); return { color: foot ? '#e5c25c' : '#f5f8fc', weight: foot ? Math.min(10, 3 + zz * 1.2) : Math.min(16, 4 + zz * 2.4), opacity: .86 }; }
    if (foot) return { color: layerColors.kõnni, weight: z >= 17 ? 2 : 1.5, opacity: .86, dashArray: '4 3' };
    const rank = majorRoad(w.h) ? 2 : localRoad(w.h) ? 1 : 0;
    const scale = Math.max(0, Math.min(4, z - 13));
    return { color: layerColors.sõidu, weight: 1.4 + rank * .62 + scale * (.48 + rank * .1), opacity: .64 + rank * .09 };
  }
  // Kuvame pikemaid tänavanimesid kõigepealt ning jätame kattuvad sildid välja.
  function drawNames() {
    if (!nameLayer) return;
    nameLayer.clearLayers();
    if (!map) return;
    const placed = [], named = new Set();
    loikNames(placed, named);
    if (!S.teed || map.getZoom() < 15 || !(S.lay.sõidu || S.lay.kõnni || S.mode === 'vali' || S.mode==='joonista')) return;
    const bounds = map.getBounds(), byName = new Map(), screen = map.getSize();
    const viewport = L.bounds([12, 12], [screen.x - 12, screen.y - 12]);
    const font = map.getZoom() >= 17 ? 12 : 11;
    for (const w of S.teed.teed) {
      if (!w.n || w.k === 'crossing' || named.has(norm(w.n)) || !bounds.intersects(L.latLngBounds(w.g))) continue;
      let start = map.latLngToContainerPoint(w.g[0]);
      for (let i = 1; i < w.g.length; i++) {
        const end = map.latLngToContainerPoint(w.g[i]);
        const segment = L.LineUtil.clipSegment(start, end, viewport);
        start = end;
        if (!segment) continue;
        const len = segment[0].distanceTo(segment[1]);
        const old = byName.get(w.n);
        if (len >= 10 && (!old || old.len < len)) byName.set(w.n, { w, len, segment });
      }
    }
    const labels = [...byName.values()].sort((a, b) => Number(majorRoad(b.w.h)) - Number(majorRoad(a.w.h)) || b.len - a.len);
    for (const { w, segment: [a, b] } of labels) {
      if (placed.length >= 100) break;
      const center = a.add(b).divideBy(2), pos = map.containerPointToLatLng(center);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      const w2 = w.n.length * font * .28 + 6, h2 = font / 2 + 5;
      const dx = Math.abs(Math.cos(angle)) * w2 + Math.abs(Math.sin(angle)) * h2;
      const dy = Math.abs(Math.sin(angle)) * w2 + Math.abs(Math.cos(angle)) * h2;
      const box = [center.x - dx, center.y - dy, center.x + dx, center.y + dy];
      if (box[0]<2 || box[1]<2 || box[2]>screen.x-2 || box[3]>screen.y-2) continue;
      if (placed.some(r => r[0] < box[2] && r[2] > box[0] && r[1] < box[3] && r[3] > box[1])) continue;
      placed.push(box);
      let deg = angle * 180 / Math.PI;
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      L.marker(pos, { pane: 'map-names', interactive: false, keyboard: false, icon: L.divIcon({
        className: '', iconSize: [0, 0],
        html: `<span class="rn" style="font-size:${font}px;transform:translate(-50%,-50%) rotate(${deg.toFixed(1)}deg)">${E(w.n)}</span>`
      }) }).addTo(nameLayer);
    }
  }
  // Lähedalt sebra, kaugemalt väike kollane joone- või punktmärk.
  function drawZebra() {
    if (!zebraLayer) return; zebraLayer.clearLayers(); if (!S.lay.ülek || S.mode === 'vali' || !map) return;
    const z = map.getZoom(), lat0 = map.getCenter().lat, cos = Math.cos(lat0 * Math.PI / 180), mpp = 156543.03 * cos / Math.pow(2, z), px = m => m / mpp;
    const options = { pane: 'map-crossings', lineCap: 'butt', interactive: false };
    const stripe = g => {
      if (z < 17) {
        L.polyline(g, { ...options, color: layerColors.ülek, weight: z < 15 ? 2 : 3, opacity: .94, dashArray: '2 2' }).addTo(zebraLayer);
        return;
      }
      const width = Math.max(3, Math.min(10, px(3))), step = Math.max(1.5, Math.min(4, px(.5)));
      L.polyline(g, { ...options, color: '#434c59', weight: width + 1, opacity: .84 }).addTo(zebraLayer);
      L.polyline(g, { ...options, color: '#fff', weight: width, opacity: .98, dashArray: `${step} ${step}` }).addTo(zebraLayer);
    };
    const cw = S.teed ? S.teed.teed.filter(w => w.k === 'crossing') : [], mid = cw.map(w => w.g[Math.floor(w.g.length / 2)]);
    for (const w of cw) stripe(w.g);
    const roads = S.teed ? S.teed.teed.filter(w => !SIDEW.has(w.h) && w.k !== 'crossing') : [], kx = 111320 * cos, ky = 111320;
    for (const f of (S.kihid ? S.kihid.items : [])) {
      if (f.t !== 'ul' || !f.p) continue; if (mid.some(m => Math.abs(m[0] - f.p[0]) * ky < 12 && Math.abs(m[1] - f.p[1]) * kx < 12)) continue;
      if (z < 17) {
        L.circleMarker(f.p, { ...options, radius: z < 15 ? 2 : 2.8, weight: 1, color: '#fff', fillColor: layerColors.ülek, fillOpacity: .95 }).addTo(zebraLayer);
        continue;
      }
      let best = null, bd = 25;
      for (const r of roads) { const g = r.g; for (let i = 1; i < g.length; i++) { const ax = (g[i - 1][1] - f.p[1]) * kx, ay = (g[i - 1][0] - f.p[0]) * ky, bx = (g[i][1] - f.p[1]) * kx, by = (g[i][0] - f.p[0]) * ky, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)), d = Math.hypot(ax + dx * t, ay + dy * t); if (d < bd) { bd = d; best = [dx, dy]; } } }
      if (!best) { L.marker(f.p, { pane: 'map-crossings', icon: mk('zb', '', 13, 10), interactive: false, keyboard: false }).addTo(zebraLayer); continue; }
      const L2 = Math.hypot(best[0], best[1]) || 1, nx = -best[1] / L2 * 3.5, ny = best[0] / L2 * 3.5;
      stripe([[f.p[0] - ny / ky, f.p[1] - nx / kx], [f.p[0] + ny / ky, f.p[1] + nx / kx]]);
    }
  }
  function restyleRoads() { if (S.layers) for (const pl of S.layers.values()) if (pl._w) pl.setStyle(roadStyle(pl._w)); }
  function drawRoads() {
    roadsLayer.clearLayers(); S.layers = new Map(); const vali = S.mode === 'vali', drawing = S.mode === 'joonista', anyL = S.lay.sõidu || S.lay.kõnni || S.lay.ülek; if ((!vali && !drawing && !anyL) || !S.teed) return;
    for (const w of S.teed.teed) {
      if (vali && !acceptsWay(w)) continue;
      if (drawing && drawSurface() && (SIDEW.has(w.h) ? 'konnitee' : 'tee') !== drawSurface()) continue;
      if (!vali && !drawing) { const foot = SIDEW.has(w.h), cr = w.k === 'crossing'; if (cr || (foot ? !S.lay.kõnni : !S.lay.sõidu)) continue; }
      const pl = L.polyline(w.g, { smoothFactor:0, ...roadStyle(w), pane: vali ? 'overlayPane' : 'map-roads', lineCap: 'round', interactive: !drawing }).addTo(roadsLayer);
      S.layers.set(w.i, pl); pl._w = w;
      pl.bindTooltip(E(w.n || ({ footway: 'Jalgtee või kõnnitee', cycleway: 'Kergliiklustee', path: 'Rada', pedestrian: 'Jalakäijate tee', steps: 'Trepp' }[w.h] || w.h)), { sticky: true });
      if (vali) { pl.on('mouseover', () => preview(w)); pl.on('mouseout', clearPreview); }
      if (vali) pl.on('click', ev => { L.DomEvent.stopPropagation(ev); clearPreview(); onWayClick(w, ev.originalEvent.shiftKey || ev.originalEvent.ctrlKey || ev.originalEvent.metaKey); });
    }
    drawNames();
  }
  // Lähim tee klõpsukohale (kuni ~30 px): tänava keskjoonele ei pea täpselt sihtima
  function brushReady() { return !S.target && !S.edit && hasAssignment(assignment()); }
  function paintGroups() {
    const plan=planForWork(), kit=plan.komplektid?.[S.brush];
    if (kit?.kihid.length) return kit.kihid;
    const group=(!kit && plan.ryhmad?.[S.brush]) || D.toolaadid.find(t=>t.id===S.toolaad)?.hooldusklass;
    const roads=S.lay.kõnni && !S.lay.sõidu ? ['konnitee','tee'] : ['tee','konnitee'];
    return group ? [group] : [...roads,'parkla','plats','ylekaik'];
  }
  function surfaceGroup() {
    const groups=paintGroups();
    return groups.includes(S.paintLayer) ? S.paintLayer : groups[0];
  }
  function surfaceLayer() {
    const group = surfaceGroup();
    return ({tee:'sõidu',tee2:'sõidu',tee3:'sõidu',konnitee:'kõnni',peatus:'buss',ylekaik:'ülek',parkla:''})[group] ?? group;
  }
  function acceptsWay(w) {
    switch (surfaceLayer()) {
      case 'sõidu': return !SIDEW.has(w.h) && w.k!=='crossing';
      case 'kõnni': return SIDEW.has(w.h) && w.k!=='crossing';
      case 'ülek': return w.k==='crossing';
      default: return !surfaceGroup();
    }
  }
  function surfaceItems() {
    const group=surfaceGroup(), layer=surfaceLayer();
    return (S.kihid?.items || []).filter(f=>{
      const key=f.t==='pk'?(f.a==='era'?'pk_era':'pk_linn'):({pl:'plats',bp:'buss',fo:'foor',as:'asut'})[f.t];
      return key && S.lay[key] && (f.g || f.p) && (key===layer || f.t==='pk' && (!group || group==='parkla'));
    }).map(f=>({n:f.n || LAYERS.find(l=>l.k===layer)?.t || 'Parkla',g:parkRing(f)}));
  }
  function markWays(ways,ala) {
    clearPreview();
    if (!ways.length) return X.toast('Valitud alal pole sobivaid lõike.');
    if (ways.length>400) return X.toast('Vali väiksem ala, korraga saab märkida kuni 400 lõiku.');
    const cars = layerCars();
    const pick = plan();
    if (cars.length) pick.car = carForLayer(cars);
    const body = {piirkondId:S.piirkond,toolaadId:S.toolaad,...assignment(null,pick),ala,read:ways.map(({g,n})=>({g,n,kiht:surfaceGroup()}))};
    return planWrite(async()=>{
      const result = await J('margi',body);
      S.streetQuery='';
      S.found=null; showSel();
      await reload();
      if (ala) X.toast('Lisatud lõike: '+result.added);
    });
  }
  function bindRectangle(node) {
    let drag;
    const enabled = ()=>S.mode==='vali' && canEdit() && S.teed && brushReady();
    node.addEventListener('contextmenu',e=>{ if (enabled()) e.preventDefault(); });
    node.addEventListener('pointerdown',e=>{
      if (e.button!==2 || !enabled() || e.target.closest('.leaflet-control')) return;
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      const box = L.DomUtil.create('div','road-rectangle',node);
      drag={id:e.pointerId,start:map.mouseEventToContainerPoint(e),box};
    },true);
    node.addEventListener('pointermove',e=>{
      if (drag?.id!==e.pointerId) return;
      const bounds=L.bounds(drag.start,map.mouseEventToContainerPoint(e)), size=bounds.getSize();
      Object.assign(drag.box.style,{left:bounds.min.x+'px',top:bounds.min.y+'px',width:size.x+'px',height:size.y+'px'});
    });
    function finish(e) {
      if (drag?.id!==e.pointerId) return;
      const {start,box}=drag;
      drag=null; box.remove();
      if (e.type!=='pointerup' || !enabled()) return;
      const end=map.mouseEventToContainerPoint(e), bounds=L.bounds(start,end);
      if (start.distanceTo(end)<6) return;
      const intersects = w=>{
        let a;
        for (const q of w.g) {
          const b=map.latLngToContainerPoint(q);
          if (a && L.LineUtil.clipSegment(a,b,bounds)) return true;
          a=b;
        }
        return false;
      };
      markWays([...S.teed.teed.filter(acceptsWay),...surfaceItems()].filter(intersects),true);
    }
    for (const name of ['pointerup','pointercancel','lostpointercapture']) node.addEventListener(name,finish);
  }
  function nearestWay(pt) {
    const lim = matchMedia('(pointer: coarse)').matches ? 42 : 30; let best = null, bd = lim;
    for (const w of S.teed.teed) {
      if (S.mode==='vali' && !acceptsWay(w)) continue;
      let prev = null;
      for (const q of w.g) {
        const cur = map.latLngToContainerPoint(q);
        if (prev) { const d = L.LineUtil.pointToSegmentDistance(pt, prev, cur); if (d < bd) { bd = d; best = w; } }
        prev = cur;
      }
    }
    return best;
  }
  function previewColor(g) {
    if (S.brush !== 'auto') return (D.tehnika.find(t => t.id === S.brush) || {}).varv || '#0ea5e9';
    const c = candidates(g.nimi); const l = c.ex.length === 1 ? c.ex[0] : null; return l && thOf(l) ? thOf(l).varv : '#0ea5e9';
  }
  function preview(w) {
    clearPreview(); if (!canEdit() || !S.teed) return; const g = {ways:[w],nimi:w.n}, c = previewColor(g);
    for (const x of g.ways) { const pl = S.layers.get(x.i); if (pl) { pl.setStyle({ color: c, weight: 7, opacity: 1 }); pl.bringToFront(); S.prev.push(x); } }
  }
  function clearPreview() { for (const x of S.prev) { const pl = S.layers.get(x.i); if (pl) pl.setStyle(roadStyle(x)); } S.prev = []; }

  // klõps tänaval: Shift = käsitsi valik + vorm; muidu pintsliga kohe värvi
  function onWayClick(w, add) {
    if (!canEdit()) return;
    if (add) {
      if (S.sel) { const i = S.sel.ways.findIndex(x => x.i === w.i); if (i >= 0) S.sel.ways.splice(i, 1); else S.sel.ways.push(w); } else S.sel = { nimi: w.n || 'Nimetu teelõik', ways: [w] };
      if (!S.sel.ways.length) S.sel = null; else S.sel.m = Math.round(S.sel.ways.reduce((s, x) => s + lenM(x.g), 0));
      showSel(); el('t_pan').innerHTML = editorHtml(); bindSide(); return;
    }
    return brushReady() ? markWays([w],false) : planWrite(() => paint(w));
  }
  // Teelõigu võti (otspunktid + punktide arv): leiab, kas tänav on juba mõne lõigu osa
  const wk = g => g.length + ':' + g[0].map(v => v.toFixed(5)).join(',') + ':' + g[g.length - 1].map(v => v.toFixed(5)).join(',');
  const nimetu = () => { const base = 'Nimetu teelõik', used = new Set(D.loigud.filter(l => l.piirkondId === S.piirkond).map(l => l.nimi)); if (!used.has(base)) return base; let n = 2; while (used.has(`${base} ${n}`)) n++; return `${base} ${n}`; };
  // Teelõigud, mis juba kuuluvad mõnda piirkonna lõiku (tööliigi filtrist sõltumata)
  const ownedKeys = () => { const k = new Set(); for (const l of inWork()) for (const gg of l.geom) if (gg.length > 1) k.add(wk(gg)); return k; };
  const ownerOfWay = w => { const k = wk(w.g); return inWork().find(l => l.geom.some(gg => gg.length > 1 && wk(gg) === k)); };
  // ---------- parklad ----------
  // Parkla märkimine: klõps nähtava parkla (kihid „Linna parklad“ / „Era parklad“) sees värvib selle ääriku lõiguks, nagu tänava
  const inRing = (pt, ring) => { let ins = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[0] > pt[0]) !== (b[0] > pt[0]) && pt[1] < (b[1] - a[1]) * (pt[0] - a[0]) / (b[0] - a[0]) + a[1]) ins = !ins; } return ins; };
  function parkAt(ll, cp) {
    if (!S.kihid || (!S.lay.pk_linn && !S.lay.pk_era) || (map && map.getZoom() < 15)) return null;
    let best = null, bd = 1e9;
    for (const f of S.kihid.items) {
      if (f.t !== 'pk' || !S.lay[f.a === 'era' ? 'pk_era' : 'pk_linn']) continue;
      if (f.g) { if (inRing([ll.lat, ll.lng], f.g)) { const c = polyCenter(f.g), d = Math.hypot(c[0] - ll.lat, c[1] - ll.lng); if (d < bd) { bd = d; best = f; } } }
      else if (f.p) { const d = map.latLngToContainerPoint(f.p).distanceTo(cp); if (d < 20 && d < bd) { bd = d; best = f; } }
    }
    return best;
  }
  function parkRing(f) {
    if (f.g) { const g = f.g.map(p => [p[0], p[1]]), a = g[0], b = g[g.length - 1]; if (a[0] !== b[0] || a[1] !== b[1]) g.push([a[0], a[1]]); return g; }
    const [la, lo] = f.p, dy = 7 / 111320, dx = 7 / (111320 * Math.cos(la * Math.PI / 180));      // ainult punktina teada parkla: ~14 m ruut
    return [[la - dy, lo - dx], [la - dy, lo + dx], [la + dy, lo + dx], [la + dy, lo - dx], [la - dy, lo - dx]];
  }
  let planBusy = false;
  async function planWrite(action) {
    if (planBusy) { X.toast('Eelmine muudatus salvestub.'); return; }
    planBusy = true;
    try { return await action(); }
    catch (e) { X.toast(e.message); }
    finally { planBusy = false; }
  }
  const plan = () => ({ team: S.team, category: S.brush, car: S.brushCar, worker: S.brushWorker });
  function assignment(row, pick = plan()) {
    const autoId = pick.car ? (pick.car === '-' ? '' : pick.car) : row?.autoId || '';
    const tehnikaId = pick.category !== 'auto' ? pick.category : pick.car && pick.car !== '-' ? carOf(autoId)?.tehnikaId || '' : row?.tehnikaId || '';
    const previousWorker = row?.juhtId || '';
    const compatible = autoId === (row?.autoId || '') || carOf(autoId)?.kasutajad?.includes(previousWorker);
    const juhtId = pick.worker ? (pick.worker === '-' ? '' : pick.worker) : compatible ? previousWorker : '';
    return { tehnikaId, autoId, juhtId, ...(pick.team ? {brigaadId:pick.team} : {}) };
  }
  const hasAssignment = ({ tehnikaId, autoId, juhtId, brigaadId }) => !!(brigaadId || tehnikaId || autoId || juhtId);

  async function parkPaint(f) {
    tehnikaView();
    const ring = parkRing(f), w = { g: ring }, own = ownerOfWay(w);
    const target = D.loigud.find(l => l.id === S.target) || (S.edit && !S.edit.geom.length ? S.edit : null);
    if (own && (S.target === 'new' || (target && target.id !== own.id))) return X.toast(`Parkla kuulub juba lõiku „${own.nimi}“.`);
    const row = own || target;
    if (row) return extend(row, own ? [] : [ring], assignment(row));
    const base = f.n || 'Parkla', used = new Set(inArea().map(l => l.nimi));
    let name = base, n = 2;
    while (used.has(name)) name = `${base} ${n++}`;
    const fields = assignment();
    if (!hasAssignment(fields)) return X.toast('Parkla määramiseks vali kategooria, auto või töötaja.');
    return create({ ways: [w], m: Math.round(lenM(ring)) }, name, fields);
  }
  async function paint(w) {
    tehnikaView();
    const generation = viewGeneration, area = S.piirkond, pick = plan();
    const g0 = {ways:[w],nimi:w.n}, nm = g0.nimi || nimetu(), owned = ownedKeys();
    const ways = g0.ways.filter(x => !owned.has(wk(x.g)));
    const g = { ways, m: Math.round(ways.reduce((m, x) => m + lenM(x.g), 0)) };
    const own = ownerOfWay(w);
    const target = D.loigud.find(l => l.id === S.target) || (S.edit && !S.edit.geom.length ? S.edit : null);
    if (own && (S.target === 'new' || (target && target.id !== own.id))) return X.toast(`Tänav kuulub juba lõiku „${own.nimi}“. Vali see töölõik.`);
    const row = target || own;
    if (row) return extend(row, ways.map(x => x.g), {...assignment(row, pick),kiht:surfaceGroup()});
    const fields = assignment(null, pick);
    if (S.target !== 'new' && g0.nimi) {
      const c = candidates(nm), list = c.ex.length ? c.ex : c.pre;
      if (c.ex.length === 1) return extend(c.ex[0], ways.map(x => x.g), assignment(c.ex[0], pick));
      if (list.length) {
        const chosen = await chooser(nm, list, hasAssignment(fields));
        if (!chosen || generation !== viewGeneration || area !== S.piirkond) return;
        if (chosen !== 'uus') return extend(chosen, ways.map(x => x.g), assignment(chosen, pick));
      }
    }
    if (!hasAssignment(fields)) return X.toast('Uue tänava määramiseks vali kategooria, auto või töötaja.');
    return create(g, nm, fields);
  }
  async function extend(row, geoms, fields) {
    const have = new Set(row.geom.map(wk));
    const add = geoms.filter(gg => gg.length > 1 && !have.has(wk(gg)));
    if (!add.length && Object.entries(fields).every(([key, value]) => value === (row[key] || ''))) {
      X.toast(`„${row.nimi}“ on juba selle määranguga.`);
      return false;
    }
    return attach(row, { ways: [...row.geom, ...add].map(g => ({ g })) }, fields);
  }
  const sectionBody = l => ({ id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId || '', juhtId: l.juhtId || '', tehnikaId: l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: l.geom });
  async function attach(row, g, fields = {}) {
    const prev = sectionBody(row), generation = viewGeneration;
    await J('loik', { ...prev, ...fields, geom: g.ways.map(x => x.g) });
    if (!map || generation !== viewGeneration) return true;
    S.found = null; showSel();
    S.undo = { kind: 'attach', nimi: row.nimi, prev }; S.edit = null; S.savedN = (S.savedN || 0) + 1;
    await reload(); X.toast(`„${row.nimi}“ salvestatud`);
    return true;
  }
  async function create(g, name, fields) {
    if (!g.ways.length) return false;
    if (S.hooaeg && !defaultTool()) { X.toast('Lisa või vali selle hooaja tööliik.'); return false; }
    const generation = viewGeneration;
    const r = await J('loik', { piirkondId: S.piirkond, toolaadId: defaultTool(), ...fields, nimi: name, geom: g.ways.map(x => x.g) });
    if (!map || generation !== viewGeneration) return true;
    S.found = null; showSel();
    S.undo = { kind: 'create', id: r.loik.id, nimi: name }; S.savedN = (S.savedN || 0) + 1;
    await reload(); X.toast(`„${name}“ lisatud (${fmtM(g.m)})`);
    return true;
  }
  // Päise rippmenüü „Import ja eksport“: töö kirjeldus, import, eksport, autod ja ajalugu
  function exportMenu() {
    const box = el('ax_p'); if (!box) return;
    const ed = canEdit(), a = curArea(), all = inArea(), kaik = ed || D.roll.kaik;
    const row = (id, t, d, href = '', format = '') => {
      const tag = href ? 'a' : 'button';
      return `<${tag} class="axr" id="${id}" ${href ? `href="${href}"` : 'type="button"'}><span><b>${t}</b><small>${d}</small></span>${format ? `<span class="ax-format" aria-hidden="true">${format}</span>` : ''}</${tag}>`;
    };
    const scope = new URLSearchParams({ piirkond: S.piirkond, toolaad: S.toolaad, hooaeg: S.hooaeg }).toString();
    box.innerHTML = `
      ${!a ? '<div class="axs"><h4>Import ja eksport</h4><p class="keep" style="font-size:.9em;margin:2px 0 4px">Piirkond on valimata. Otsi vasakult linn või vald ja vajuta „Vali piirkonnaks“ (või lisa piirkond Kaardi seaded → Piirkonnad). Siis saab nimekirja importida ja eksportida.</p></div>' : ''}
      ${a && a.kirjeldus ? `<div class="axs"><h4>Töö kirjeldus</h4><p style="white-space:pre-wrap;font-size:.85em;margin:2px 0 4px">${E(a.kirjeldus)}</p></div>` : ''}
      ${ed && a ? `<div class="axs"><h4>Import</h4>${row('t_imp', 'Impordi nimekiri…', 'Tänavad failist (Excel, CSV või PDF) – nimed ja värvid')}${row('t_desc', 'Muuda töö kirjeldust', 'Märkus, mida näevad ka teised')}</div>` : ''}
      ${a && kaik ? `<div class="axs"><h4>Ekspordi fail</h4>${row('t_xlsx', 'Excel värvidega', 'Nimekiri, mida saab uuesti importida', `/api/too/excel?${scope}`, 'XLSX')}${row('t_pdf', 'Prinditav ülevaade', 'Piirkonna lõigud ja tööjaotus', `/api/too/pdf?${scope}`, 'PDF')}${all.length ? row('t_csv2', 'CSV tabel', 'Lõigud arvutustabelisse', '', 'CSV') : ''}</div>` : ''}`;
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('t_csv2')) el('t_csv2').onclick = csvExport;
  }
  // ---------- Seaded-paneel (too-settings.js + too-set-*.js) ----------
  function settingsCtx() {
    const fn = { startDemo, applyLayers, refreshMap, side, loadTeed, setBase, switchBase, diag, drawSigns };
    return {
      D: () => D, S, J, X, E, el, reload, canEdit, curArea, fn, toast: m => X.toast(m),
      signs: { on: signsOn, set: v => { try { localStorage.setItem('rpe_kaart_margid', v ? '1' : '0'); } catch (e) { /* privaatrežiim */ } if (!v) { S.place = null; } if (map) { drawSigns(); bar(); refreshMap(); } side(); } },
      // piirkonna valimine (nagu külgriba nupp): lähtestab tänavad ja kihid ning laeb andmed uuesti
      selectArea: id => selectArea(id, true),
      // kaardi praegune kaader (piirkonna kaadri salvestamiseks)
      mapView: () => { if (!map) return null; const b = map.getBounds(); return { bbox: [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()], zoom: map.getZoom() }; },
      // kui andmed (tehnika, autod, piirkonnad…) muutusid: laeb andmed uuesti ja värskendab kaardi ning külgriba
      kam: { reload: async () => { if (root.RPETOO_KAM) { if (!root.RPETOO_KAM.ready()) root.RPETOO_KAM.sync(kamApi()); await root.RPETOO_KAM.reload(); } }, count: () => { const d = root.RPETOO_KAM && root.RPETOO_KAM.data(); return d ? d.kaamerad.length : ''; } },
      changed: async () => { await reload(); if (map) refreshMap(); window.RPETOO_SHELL && window.RPETOO_SHELL.refreshNav(); }
    };
  }
  function openSettings(id) { if (!canEdit()) return; if (!root.RPETOO_SHELL) { X.toast('Seadete paneel ei laadinud'); return; } root.RPETOO_SHELL.open(settingsCtx(), id); }
  // ---------- liiklusmärgid (rpe.ee märgikoostaja kataloog) ----------
  const MK_URL = nr => '/api/too/margipilt/' + encodeURIComponent(nr) + '.svg';
  const areaSigns = () => (D && D.margid || []).filter(m => m.piirkondId === S.piirkond);
  const mkInfo = nr => S.mk && S.mk.margid.find(m => m.nr === nr);
  const mkUnit = i => i ? (i.kiirus ? 'km/h' : i.ühik) : '';
  async function mkCatalog() { if (!S.mk) S.mk = await J('margid'); return S.mk; }
  function drawSigns() {
    if (!mkLayer) return; mkLayer.clearLayers();
    if (!S.lay.margid || !map || !signsOn()) return;
    const z = map.getZoom(), size = z >= 18 ? 54 : z >= 17 ? 44 : z >= 16 ? 36 : z >= 15 ? 28 : 22, ed = canEdit();
    for (const m of areaSigns()) {
      const i = mkInfo(m.nr), unit = mkUnit(i);
      const icon = L.divIcon({ className: 'mk-sign', html: `<img src="${MK_URL(m.nr)}" alt="" draggable="false">${m.vaartus ? `<span class="mkv">${E(m.vaartus)}</span>` : ''}${(m.kogus || 1) > 1 ? `<span class="mkn">${m.kogus}</span>` : ''}`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
      const mk = L.marker([m.lat, m.lng], { icon, draggable: ed, keyboard: true, title: `nr ${m.nr} ${i ? i.nimi : ''}${m.vaartus ? ' ' + m.vaartus + (unit ? ' ' + unit : '') : ''}`, zIndexOffset: 800 });
      mk.bindPopup(() => signPopup(m), { minWidth: 220 });
      mk.on('popupopen', ev => bindSignPopup(ev.popup, m, mk));
      if (ed) mk.on('dragend', async () => { const ll = mk.getLatLng(); try { await J('mark', { id: m.id, piirkondId: m.piirkondId, lat: ll.lat, lng: ll.lng, vaartus: m.vaartus, markus: m.markus, kogus: m.kogus }); await reload(); } catch (e) { X.toast(e.message); drawSigns(); } });
      mk.addTo(mkLayer);
    }
  }
  function signPopup(m) {
    const i = mkInfo(m.nr) || { nimi: '' }, ed = canEdit(), unit = mkUnit(i);
    const head = `<div class="mkh"><img src="${MK_URL(m.nr)}" alt=""><div><b>nr ${E(m.nr)}</b><br>${E(i.nimi)}</div></div>`;
    if (!ed) return `<div class="pk mkp">${head}${m.vaartus ? `<div>Väärtus: ${E(m.vaartus)}${unit ? ' ' + unit : ''}</div>` : ''}${m.markus ? `<div>${E(m.markus)}</div>` : ''}<div>Kogus: ${m.kogus || 1}</div></div>`;
    return `<div class="pk mkp">${head}<label>Väärtus${unit ? ' (' + unit + ')' : ''}<input id="mk_v" value="${E(m.vaartus)}" maxlength="12"></label><label>Märkus<input id="mk_m" value="${E(m.markus)}" maxlength="200" placeholder="nt paigalduskoht, kinnitus"></label><label>Kogus<input id="mk_k" type="number" min="1" max="999" value="${m.kogus || 1}"></label>
      <div class="seg" style="margin-top:6px"><button type="button" data-mk="save">Salvesta</button><button type="button" data-mk="del" class="dang">Kustuta</button></div><small class="muted aita">Märki saab lohistada.</small></div>`;
  }
  function bindSignPopup(popup, m, mk) {
    const box = popup.getElement(); if (!box) return;
    const sv = box.querySelector('[data-mk=save]'), dl = box.querySelector('[data-mk=del]');
    if (sv) sv.onclick = async () => { try { await J('mark', { id: m.id, piirkondId: m.piirkondId, lat: m.lat, lng: m.lng, vaartus: box.querySelector('#mk_v').value, markus: box.querySelector('#mk_m').value, kogus: box.querySelector('#mk_k').value }); mk.closePopup(); await reload(); X.toast('Märk salvestatud'); } catch (e) { X.toast(e.message); } };
    if (dl) dl.onclick = async () => { if (!confirm('Kustutad selle märgi kaardilt?')) return; try { await J('mark/' + m.id, undefined, 'DELETE'); mk.closePopup(); await reload(); X.toast('Märk kustutatud'); } catch (e) { X.toast(e.message); } };
  }
  async function addSign(ll) {
    const pl = S.place; if (!pl || !S.piirkond) return;
    try { await J('mark', { piirkondId: S.piirkond, nr: pl.nr, lat: ll.lat, lng: ll.lng, vaartus: pl.vaartus || '', kogus: 1 }); await reload(); X.toast('Märk lisatud ✔ salvestatud'); } catch (e) { X.toast(e.message); }
  }
  function startPlace(nr, vaartus) { S.place = { nr, vaartus }; S.lay.margid = true; placeBar(); drawSigns(); el('tmap') && el('tmap').classList.add('placing'); bar(); }
  function endPlace() { S.place = null; placeBar(); el('tmap') && el('tmap').classList.remove('placing'); }
  function placeBar() {
    const b = el('t_pl'); if (!b) return;
    if (!S.place) { b.hidden = true; b.innerHTML = ''; return; }
    const i = mkInfo(S.place.nr); b.hidden = false;
    b.innerHTML = `<img src="${MK_URL(S.place.nr)}" alt=""><span><b>nr ${E(S.place.nr)}</b> ${E(i ? i.nimi : '')}${S.place.vaartus ? ' · ' + E(S.place.vaartus) : ''}<small>Klõpsa kaardil, kuhu märk läheb. Võid lisada mitu.</small></span><button type="button" id="pl_x" class="pri">Valmis</button>`;
    el('pl_x').onclick = endPlace;
  }
  async function signPicker() {
    let cat;
    try { cat = await mkCatalog(); } catch (e) { X.toast(e.message); return; }
    if (!S.piirkond) { X.toast('Vali kõigepealt piirkond'); return; }
    const st = { k: '__pop', q: '', pick: null };
    const m = modal(`<style>#t_modal .mkg{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;margin:10px 0}#t_modal .mkt{display:grid;gap:4px;justify-items:center;padding:6px;border:2px solid #e3e6ea;border-radius:6px;background:#fff;cursor:pointer;font-size:12px;text-align:center}#t_modal .mkt img{width:64px;height:64px;object-fit:contain}#t_modal .mkt[aria-pressed=true]{border-color:#f59e0b;background:#fff7e6}#t_modal .mkt b{font-size:12px}#t_modal .mkt span{color:#5b6573;line-height:1.2}#t_modal .mkc{display:flex;flex-wrap:wrap;gap:6px}#t_modal .mkc button[aria-pressed=true]{background:#1f2937;color:#fff}</style>
      <h3 style="margin:0 0 6px">Lisa liiklusmärk kaardile</h3><p class="muted aita" style="margin:0 0 8px">Märgid on rpe.ee märgikoostaja kataloogist (${cat.margid.length} märki). Vali märk, siis klõpsa kaardil.</p>
      <input type="search" id="mk_q" placeholder="Otsi nime või numbri järgi, nt 351 või parkimine" aria-label="Otsi märki" style="width:100%">
      <div class="mkc" id="mk_c" style="margin-top:8px"></div><div class="mkg" id="mk_g" role="listbox" aria-label="Märgid"></div>
      <div id="mk_f" style="position:sticky;bottom:0;background:#fff;padding-top:8px;border-top:1px solid #e3e6ea;display:flex;gap:8px;align-items:center;flex-wrap:wrap"></div>`);
    const draw = () => {
      el('mk_c').innerHTML = [['__pop', '★ Populaarsed'], ['*', 'Kõik'], ...Object.entries(cat.kat)].map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${st.k === k}">${E(t)}</button>`).join('');
      const q = st.q.toLowerCase().trim();
      const list = cat.margid.filter(x => q ? (x.nr + ' ' + x.nimi).toLowerCase().includes(q) : st.k === '__pop' ? cat.pop.includes(x.nr) : st.k === '*' || x.kat === st.k);
      if (!q && st.k === '__pop') list.sort((a, b) => cat.pop.indexOf(a.nr) - cat.pop.indexOf(b.nr));
      el('mk_g').innerHTML = list.length ? list.map(x => `<button type="button" class="mkt" data-nr="${x.nr}" aria-pressed="${st.pick === x.nr}" title="${E(x.nimi)}"><img src="${MK_URL(x.nr)}" alt="" loading="lazy"><b>nr ${E(x.nr)}</b><span>${E(x.nimi)}</span></button>`).join('') : '<p class="muted">Sobivat märki ei leitud.</p>';
      const i = st.pick && cat.margid.find(x => x.nr === st.pick), unit = mkUnit(i);
      el('mk_f').innerHTML = i ? `<span><b>nr ${E(i.nr)}</b> ${E(i.nimi)}</span>${i.kiirus || i.ühik ? `<label style="margin:0">Väärtus${unit ? ' (' + unit + ')' : ''} <input id="mk_val" maxlength="12" style="width:90px"></label>` : ''}<button type="button" class="pri" id="mk_go" style="margin-left:auto">Aseta kaardile</button>` : '<small class="muted">Vali märk.</small>';
      if (el('mk_go')) el('mk_go').onclick = () => { const v = el('mk_val') ? el('mk_val').value.trim() : ''; m.remove(); startPlace(st.pick, v); };
    };
    el('mk_c').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { st.k = b.dataset.k; st.q = ''; el('mk_q').value = ''; draw(); } };
    el('mk_g').onclick = e => { const b = e.target.closest('[data-nr]'); if (b) { st.pick = b.dataset.nr; draw(); } };
    el('mk_q').oninput = e => { st.q = e.target.value; draw(); };
    draw(); el('mk_q').focus();
  }
  function signsHtml() {
    const all = areaSigns(), ed = canEdit(), open = el('t_signs') ? el('t_signs').open : false;
    const by = new Map(); for (const x of all) { const g = by.get(x.nr) || { nr: x.nr, n: 0 }; g.n += x.kogus || 1; by.set(x.nr, g); }
    const rows = [...by.values()].sort((a, b) => a.nr.localeCompare(b.nr, 'et', { numeric: true }));
    return `<details class="map-work" id="t_signs"${open ? ' open' : ''}><summary><span class="mt-ic" aria-hidden="true">🪧</span><span class="mt-t">Liiklusmärgid</span><small class="mt-n">${all.reduce((n, x) => n + (x.kogus || 1), 0)}</small></summary>
      <div class="map-th-head"><small>${ed ? 'Märgid asetatakse kaardile ja neist saab märgiloendi.' : 'Kaardile asetatud märgid.'}</small><span class="seg">${ed ? '<button type="button" id="t_mkadd" class="pri">+ Lisa märk</button>' : ''}${all.length ? '<button type="button" id="t_mkcsv" title="Märgiloend CSV-failina (Excel)">CSV</button>' : ''}</span></div>
      ${rows.length ? rows.map(g => { const i = mkInfo(g.nr); return `<button type="button" class="lgb mkrow" data-mkn="${g.nr}"><img src="${MK_URL(g.nr)}" alt="" width="26" height="26" style="object-fit:contain"><span>nr ${E(g.nr)} ${E(i ? i.nimi : '')}</span><span>${g.n}</span></button>`; }).join('') : '<p class="muted" style="margin:6px 0">Märke pole veel lisatud.</p>'}
    </details>`;
  }
  function bindSigns() {
    if (el('t_mkadd')) el('t_mkadd').onclick = signPicker;
    if (el('t_mkcsv')) el('t_mkcsv').onclick = signsCsv;
    document.querySelectorAll('.mkrow').forEach(b => b.onclick = () => {
      const g = areaSigns().filter(x => x.nr === b.dataset.mkn); if (!g.length || !map) return;
      S.mkI = (S.mkLast === b.dataset.mkn ? (S.mkI || 0) + 1 : 0) % g.length; S.mkLast = b.dataset.mkn;
      const x = g[S.mkI]; S.lay.margid = true; bar(); drawSigns(); map.setView([x.lat, x.lng], Math.max(map.getZoom(), 17));
    });
  }
  function signsCsv() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', a = curArea();
    const rows = [['Märgi nr', 'Nimetus', 'Väärtus', 'Kogus', 'Märkus', 'Laiuskraad', 'Pikkuskraad']];
    for (const x of areaSigns().sort((p, r) => p.nr.localeCompare(r.nr, 'et', { numeric: true }))) { const i = mkInfo(x.nr); rows.push([x.nr, i ? i.nimi : '', x.vaartus, x.kogus || 1, x.markus, x.lat, x.lng]); }
    const blob = new Blob(['﻿' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(blob), x = document.createElement('a');
    x.href = u; x.download = `margid-${(a ? a.nimi : 'kaart').replace(/[^\p{L}\d]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  // ---------- mitme lõigu valik ja massmuutmine ----------
  function togglePick(id, on) {
    if (on === undefined) on = !S.pick.has(id);
    if (on) S.pick.add(id); else S.pick.delete(id);
    refreshMap(); side();
  }
  function bulkHtml() {
    const n = S.pick.size, opt = (arr, f) => arr.map(f).join('');
    return `<div class="bulk" role="region" aria-label="Valitud lõigud"><div class="bulk_h"><b>${n} valitud</b><span class="seg"><button type="button" data-b="all">Vali kõik</button><button type="button" data-b="none"${n ? '' : ' disabled'}>Tühjenda</button></span></div>
      ${n ? `<div class="bulk_a"><label>Tehnika<select id="b_th"><option value="?">Vali…</option>${opt(D.tehnika, t => `<option value="${t.id}">${E(t.nimi)}</option>`)}<option value="">Tehnikata</option></select></label>
      <label>Auto<select id="b_au"><option value="?">Vali…</option>${opt(D.autod, c => `<option value="${c.id}">${E(carName(c))}</option>`)}<option value="">Määramata</option></select></label>
      <label>Töötaja<select id="b_juht"><option value="?" selected>Vali…</option>${workerOptions('?', 'Auto järgi')}</select></label>
      <label>Tööliik<select id="b_tl"><option value="?">Vali…</option>${opt(D.toolaadid, t => `<option value="${t.id}">${E(t.nimi)}</option>`)}</select></label>
      <div class="seg"><button type="button" data-b="done">✔ Märgi tehtuks</button><button type="button" data-b="undone">Eemalda tehtud</button><button type="button" data-b="del" class="dang">Kustuta</button></div></div>` : '<small class="muted">Märgi lõigud nimekirjas või klõpsa neil kaardil.</small>'}
      ${S.bulkUndo ? `<div class="seg"><button type="button" data-b="undo">↶ Võta tagasi: ${E(S.bulkUndo.txt)}</button></div>` : ''}</div>`;
  }
  async function bulkApply(fields, txt) {
    const ids = [...S.pick]; if (!ids.length) return;
    const prev = ids.map(id => { const l = D.loigud.find(x => x.id === id); return l && { id, tehnikaId: l.tehnikaId || '', autoId: l.autoId || '', juhtId: l.juhtId || '', toolaadId: l.toolaadId, tehtud: l.staatus === 'tehtud' }; }).filter(Boolean);
    try {
      await J('maara', { ids, ...fields });
      S.bulkUndo = { txt: `${txt} (${ids.length})`, prev, keys: Object.keys(fields) };
      await reload(); X.toast(`${txt}: ${ids.length} lõiku ✔ salvestatud`);
    } catch (e) { X.toast(e.message); }
  }
  async function bulkUndo() {
    const u = S.bulkUndo; if (!u) return; S.bulkUndo = null;
    try {
      const groups = new Map();
      for (const p of u.prev) { const f = {}; for (const k of u.keys) f[k] = p[k]; const key = JSON.stringify(f); (groups.get(key) || groups.set(key, { f, ids: [] }).get(key)).ids.push(p.id); }
      for (const g of groups.values()) await J('maara', { ids: g.ids, ...g.f });
      await reload(); X.toast('Tagasi võetud');
    } catch (e) { X.toast(e.message); }
  }
  function bindBulk() {
    if (el('t_pm')) el('t_pm').onclick = () => { S.pickMode = !S.pickMode; if (!S.pickMode) { S.pick = new Set(); S.bulkUndo = null; } refreshMap(); side(); };
    document.querySelectorAll('.li_p').forEach(c => c.onchange = () => togglePick(c.dataset.lp, c.checked));
    const sel = (id, f, txt) => { if (el(id)) el(id).onchange = e => { const v = e.target.value; if (v === '?') return; bulkApply(f(v), txt); }; };
    sel('b_th', v => ({ tehnikaId: v }), 'Tehnika muudetud'); sel('b_au', v => ({ autoId: v }), 'Auto muudetud'); sel('b_tl', v => ({ toolaadId: v }), 'Tööliik muudetud'); sel('b_juht', v => ({ juhtId: v }), 'Töötaja määratud');
    document.querySelectorAll('[data-b]').forEach(b => b.onclick = async () => {
      const a = b.dataset.b;
      if (a === 'all') { S.pick = new Set([...document.querySelectorAll('#t_list .li:not([hidden])')].map(r => r.dataset.l)); refreshMap(); side(); }
      else if (a === 'none') { S.pick = new Set(); refreshMap(); side(); }
      else if (a === 'done') bulkApply({ tehtud: true }, 'Märgitud tehtuks');
      else if (a === 'undone') bulkApply({ tehtud: false }, 'Tehtud märge eemaldatud');
      else if (a === 'undo') bulkUndo();
      else if (a === 'del') {
        const n = S.pick.size; if (!n || !confirm(`Kustutad ${n} lõiku? Seda ei saa tagasi võtta.`)) return;
        try { await J('maara', { ids: [...S.pick], kustuta: true }); S.pick = new Set(); S.bulkUndo = null; await reload(); X.toast(`${n} lõiku kustutatud`); } catch (e) { X.toast(e.message); }
      }
    });
  }
  function workerOptions(selected, blank = 'Auto järgi') {
    const workers = D.kasutajad.filter(u => u.juht);
    return `<option value="">${blank}</option>${selected && selected !== '?' && !workers.some(u => u.id === selected) ? `<option selected value="${E(selected)}">Varem määratud töötaja</option>` : ''}${workers.map(u => `<option value="${E(u.id)}"${u.id === selected ? ' selected' : ''}>${E(u.nimi)}</option>`).join('')}`;
  }
  function cityAlerts() {
    root.RPETOO_CITY?.operator({ host: el('t_city_alerts'), api: X.api, esc: E, areaId: curArea()?.id, planner: D.roll.muuda, focus: focusLoik });
  }
  let workerReports = new Set(), workerReportArea = '';
  async function loadWorkerReports() {
    const area = S.piirkond, view = map;
    if (!area) return;
    try {
      const result = await J('linn/teated?piirkond=' + encodeURIComponent(area));
      if (view !== map || !D.roll.juht || S.piirkond !== area) return;
      workerReports = new Set(result.teated.filter(report => report.liik === 'takistus' && report.olek !== 'lahendatud').map(report => report.loikId));
      workerReportArea = area;
      workerList(); refreshMap();
    } catch (e) { /* Ühenduse katkemisel jääb tööde nimekiri avatuks. */ }
  }
  function workerList() {
    const host = el('worker_list');
    if (!host) return;
    const rows = inArea().slice().sort((a, b) => (a.staatus === 'tehtud') - (b.staatus === 'tehtud') || a.jrk - b.jrk);
    const selected = root.RPETOO_SHIFT?.selected();
    host.innerHTML = rows.length ? rows.map(row => {
      const state = workerState(row), tool = D.toolaadid.find(t => t.id === row.toolaadId);
      return `<button type="button" class="worker-row" data-worker-row="${E(row.id)}" aria-pressed="${row.id === selected}"><span class="worker-swatch" style="--work-color:${state.c}"></span><span><b>${E(row.nimi)}</b><small>${state.nimi}${tool ? ' · ' + E(tool.nimi) : ''}${row.pikkus ? ' · ' + fmtM(row.pikkus) : ''}${row.geom.length ? '' : ' · asukoht määramata'}</small></span></button>`;
    }).join('') : '<p class="muted">Planeerija pole sulle selles piirkonnas töid määranud.</p>';
    host.querySelectorAll('[data-worker-row]').forEach(button => button.onclick = () => {
      root.RPETOO_SHIFT?.select(button.dataset.workerRow);
      workerList();
      focusLoik(button.dataset.workerRow);
    });
  }
  function workerSide() {
    const area = curArea();
    el('t_area').textContent = area?.nimi || '';
    el('t_area_current').textContent = area?.nimi || '';
    el('t_area_fields').innerHTML = D.piirkonnad.length ? `<label class="area-picker" for="t_area_pick">Tööpiirkond<select id="t_area_pick">${D.piirkonnad.map(p => `<option value="${E(p.id)}"${p.id === S.piirkond ? ' selected' : ''}>${E(p.nimi)}</option>`).join('')}</select></label>` : '';
    if (el('t_area_pick')) el('t_area_pick').onchange = e => selectArea(e.target.value);
    const host = el('t_work_area');
    if (!el('worker_list')) host.innerHTML = '<section class="worker-card" aria-label="Minu töölõigud"><h2>Minu töölõigud</h2><div id="worker_list"></div></section>';
    root.RPETOO_SHIFT?.mount({
      host: el('t_shift'), rows: () => D.loigud, tool: id => D.toolaadid.find(t => t.id === id), areaId: () => S.piirkond, api: X.api, E, modal, focus: focusLoik, reload,
      onReport: () => { loadWorkerReports(); cityAlerts(); },
      onChange(session, changed) {
        if (changed && session?.piirkondId && S.piirkond !== session.piirkondId) { selectArea(session.piirkondId); return; }
        drawShiftTrace(session);
        if (changed) { refreshMap(); workerList(); }
      }
    });
    if (workerReportArea !== S.piirkond) {
      workerReports = new Set();
      workerReportArea = S.piirkond;
      loadWorkerReports();
    }
    workerList(); saveView();
  }
  function drawShiftTrace(session) {
    if (!map) return;
    if (shiftLayer) map.removeLayer(shiftLayer);
    shiftLayer = null;
    const hide = el('t_shift_off');
    if (hide) hide.hidden = true;
    if (!session || session.piirkondId !== S.piirkond) return;
    shiftLayer = L.featureGroup().addTo(map);
    for (const trail of session.jaljed || []) {
      if (trail.length > 1) L.polyline(trail, { pane: 'map-report-track', color: '#1558c1', weight: 4, opacity: .94, interactive: false }).addTo(shiftLayer);
    }
    const p = session.asukoht;
    if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Date.now() - p.ms < 120000) {
      L.circleMarker([p.lat, p.lon], { pane: 'map-report-track', color: '#fff', weight: 2, fillColor: '#1558c1', fillOpacity: 1, radius: 7, interactive: false }).addTo(shiftLayer);
    }
    if (hide) hide.hidden = shiftLayer.getLayers().length === 0;
  }
  function shiftOverview() {
    const report = modal('<h2>Töökäik</h2><div class="winter-bar"><button type="button" data-shift-view="aktiivsed" aria-pressed="true">Aktiivsed tööd</button><button type="button" data-shift-view="ajalugu" aria-pressed="false">Lõpetatud tööd</button><button type="button" data-shift-refresh>Värskenda</button></div><div class="shift-summary" role="status"></div>');
    report.classList.add('winter-window');
    const panel = report.querySelector('.shift-summary');
    const labels = { labidatoo: 'Labidatöö', puhkepaus: 'Puhkepaus', muu: 'Muu' };
    const time = root.RPETOO_TALV_UI.time, duration = root.RPETOO_TALV_UI.duration;
    let mode = 'aktiivsed', request = 0;
    async function load() {
      const seq = ++request;
      panel.textContent = 'Laen tööseansse…';
      try {
        const { seansid } = await J('tooseanss/' + mode);
        if (!report.isConnected || seq !== request) return;
        panel.innerHTML = seansid.length ? seansid.map(item => {
          const area = D.piirkonnad.find(a => a.id === item.piirkondId);
          const ended = !!item.lopp;
          const state = ended ? item.tulemus === 'tehtud' ? 'Tehtud' : item.tulemus === 'pooleli' ? 'Pooleli' : 'Katkenud' : item.vajabPohjust ? 'Seisak vajab põhjust' : item.seisak?.pohjus ? labels[item.seisak.pohjus] : 'Töö käib';
          const pauses = item.seisakud?.length ? `<details><summary>Seisakud (${item.seisakud.length})</summary><ul>${item.seisakud.map(p => `<li>${E(time(p.algas))} · ${E(labels[p.pohjus] || 'Põhjus määramata')}${p.lopp ? ' · ' + E(duration(p.lopp - p.algas)) : ''}${p.markus ? ' · ' + E(p.markus) : ''}</li>`).join('')}</ul></details>` : '';
          return `<article class="shift-ops-row"><div><b>${E(item.loik)}</b><small>${E(item.juht)}${area ? ' · ' + E(area.nimi) : ''}</small><small>${E(state)} · algus ${E(time(item.algas))}${ended ? ' · kestus ' + E(duration(item.lopp - item.algas)) : ' · viimane GPS ' + E(time(item.viimaneGps)) + (item.viimaneGps && Date.now() - item.viimaneGps > 120000 ? ' (aegunud)' : '')}</small>${pauses}</div>${area ? `<button type="button" data-shift-track="${E(item.id)}">Näita kaardil</button>` : ''}</article>`;
        }).join('') : '<p class="winter-empty">Selles vaates tööseansse pole.</p>';
        panel.querySelectorAll('[data-shift-track]').forEach(b => b.onclick = async () => {
          const item = seansid.find(s => s.id === b.dataset.shiftTrack);
          if (!item) return;
          b.disabled = true;
          try {
            const result = item.lopp ? (await J('tooseanss/' + item.id)).seanss : item;
            if (!report.isConnected || !result) return;
            report.querySelector('#m_x').click();
            if (S.piirkond !== result.piirkondId) await selectArea(result.piirkondId);
            drawShiftTrace(result); focusLoik(result.loikId);
          } catch (e) { X.toast(e.message); b.disabled = false; }
        });
      } catch (e) { if (report.isConnected && seq === request) panel.textContent = e.message; }
    }
    report.querySelectorAll('[data-shift-view]').forEach(b => b.onclick = () => {
      mode = b.dataset.shiftView;
      report.querySelectorAll('[data-shift-view]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === b)));
      load();
    });
    report.querySelector('[data-shift-refresh]').onclick = load;
    load();
  }
  // lõigu värvi (tehnika) vahetus ja kustutamine nimekirjast / hüpikaknast
  async function setTh(l, thId) {
    try {
      await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: thId, nimi: l.nimi, laius: l.laius, markus: l.markus });
      await reload(); X.toast(`${l.nimi} → ${(D.tehnika.find(t => t.id === thId) || { nimi: 'tehnikata' }).nimi} ✔ salvestatud`);
    } catch (e) { X.toast(e.message); }
  }
  function colorMenu(anchor, l) {
    document.querySelectorAll('.li_menu').forEach(x => x.remove());
    if (!l) return;
    const m = document.createElement('div'); m.className = 'li_menu'; m.setAttribute('role', 'menu');
    m.innerHTML = D.tehnika.map(t => `<button type="button" role="menuitem" data-t="${t.id}"${t.id === l.tehnikaId ? ' class="on"' : ''}><span class="cw" style="background:${E(t.varv)}"></span>${E(t.nimi)}</button>`).join('') + `<button type="button" role="menuitem" data-t=""${l.tehnikaId ? '' : ' class="on"'}><span class="cw" style="background:#9ca3af"></span>Tehnikata</button>`;
    anchor.closest('.li').after(m);
    const close = () => { m.remove(); document.removeEventListener('click', away, true); };
    const away = e => { if (!m.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener('click', away, true), 0);
    m.querySelectorAll('button').forEach(b => b.onclick = () => { close(); if (b.dataset.t !== (l.tehnikaId || '')) setTh(l, b.dataset.t); });
    m.querySelector('button').focus();
  }
  async function delLoik(l) {
    if (!l) return;
    if (!confirm(`Kustutad lõigu „${l.nimi}“?${l.geom.length ? ' Joon kaardilt kaob.' : ''}`)) return;
    try { await J('loik/' + l.id, undefined, 'DELETE'); map && map.closePopup(); await reload(); X.toast(`„${l.nimi}“ kustutatud`); } catch (e) { X.toast(e.message); }
  }
  function csvExport() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', a = curArea();
    const rows = [['Nr', 'Nimi', 'Tehnika', 'Auto', 'Töötajad', 'Laius m', 'Pikkus m', 'Staatus', 'Märkus']];
    for (const l of visible().sort((x, y) => x.jrk - y.jrk)) { const t = thOf(l), c = carOf(l.autoId); rows.push([l.nr || l.jrk, l.nimi, t ? t.nimi : '', c ? carName(c) : '', D.kasutajad.find(u => u.id === l.juhtId)?.nimi || '', l.laius || '', l.pikkus || '', l.staatus === 'tehtud' ? 'tehtud' : 'ootel', l.markus || '']); }
    const blob = new Blob(['\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(blob), x = document.createElement('a');
    x.href = u; x.download = `loigud-${(a ? a.nimi : 'kaart').replace(/[^\p{L}\d]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  async function undo() {
    const u = S.undo; if (!u) return; S.undo = null;
    try {
      if (u.kind === 'create') await J('loik/' + u.id, undefined, 'DELETE');
      else await J('loik', u.prev);
      await reload(); X.toast('Tagasi võetud');
    } catch (e) { X.toast(e.message); }
  }
  function chooser(nm, list, allowNew) {
    return new Promise(res => {
      const m = modal(`<h2>Mis objektile „${E(nm)}“ vastab?</h2><p class="muted aita">Nimekirjas on mitu sobivat objekti. Vali õige.</p>${list.map(l => `<div class="li" data-id="${l.id}"><span class="cw" style="background:${E((thOf(l) || { varv: '#9ca3af' }).varv)}"></span><span style="flex:1"><b>${l.nr ? E(l.nr) + '. ' : ''}${E(l.nimi)}</b>${l.geom.length ? ' (juba kaardil)' : ''}<small>${E(l.markus)} · ${l.laius ? String(l.laius).replace('.', ',') + ' m' : ''}</small></span></div>`).join('')}${allowNew ? '<div class="seg"><button id="ch_new">Loo uus lõik selle tänava nimega</button></div>' : ''}`);
      let done = false; const fin = v => { if (!done) { done = true; m.remove(); res(v); } };
      m.querySelectorAll('[data-id]').forEach(r => r.onclick = () => fin(list.find(x => x.id === r.dataset.id)));
      if (el('ch_new')) el('ch_new').onclick = () => fin('uus');
      m.addEventListener('keydown', e => { if (e.key === 'Escape') fin(null); }, true);
      m.addEventListener('mapdismiss', () => fin(null), { once: true });
      el('m_x').onclick = () => fin(null); m.onclick = e => { if (e.target === m) fin(null); };
    });
  }
  function showSel() { selLayer.clearLayers(); if (!S.sel) return; for (const w of S.sel.ways) L.polyline(w.g, { color: '#0ea5e9', weight: 8, opacity: 0.9, interactive: false }).addTo(selLayer); }
  function addDrawAnchor(event) {
    if (!S.teed?.teed.length) return X.toast('Teeandmed pole saadaval. Suumi tööpiirkonnas lähemale või värskenda kihte.');
    const previous = S.draw.at(-1), ways = S.teed.teed;
    const dist = (a, b) => map.distance(a, b);
    const anchor = root.RPETOO_SNAP.nearest(ways, event.containerPoint, p => map.project(p).subtract(map.getPixelOrigin()).add(map.layerPointToContainerPoint(L.point(0,0))),
      dist, [event.latlng.lat, event.latlng.lng], previous?.type || drawSurface(), matchMedia('(pointer: coarse)').matches ? 24 : 16);
    if (!anchor) return X.toast('Puuduta valitud tee või kõnnitee joone lähedal.');
    if (previous) {
      anchor.line = root.RPETOO_SNAP.route(ways, previous, anchor, dist);
      if (!anchor.line) return X.toast('Siin ei leitud tehtavat ühendust. Vali järgmine punkt samal teel ja veidi lähemal.');
    }
    S.draw.push(anchor);
    drawTemp();
    el('t_pan').innerHTML = editorHtml();
    bindSide();
  }
  const drawSurface = () => S.drawSurface ?? (surfaceLayer()==='kõnni' ? 'konnitee' : surfaceLayer()==='sõidu' ? 'tee' : '');
  const drawLine = () => S.draw.flatMap((step, i) => i ? step.line.slice(1) : [step.point]);
  function drawTemp() { if (el('t_draw_open')) el('t_draw_open').hidden = S.mode !== 'joonista' || S.draw.length < 2; drawLayer.clearLayers(); if (S.draw.length) { L.polyline(drawLine(), { color: '#0ea5e9', smoothFactor: 0, weight: 5, dashArray: '6 6', interactive: false }).addTo(drawLayer); S.draw.forEach(p => L.circleMarker(p.point, { radius: 4, color: '#0ea5e9', interactive: false }).addTo(drawLayer)); } }

  // Käsitsi joonistatud joon salvestub kohe valitud värviga
  async function saveDrawn() {
    tehnikaView();
    if (S.draw.length < 2) return X.toast('Märgi kaardil vähemalt kaks punkti');
    const line = drawLine(), steps = S.draw.length, area = S.piirkond;
    const target = inArea().find(l => l.id === S.target);
    const generation = viewGeneration;
    const kiht=S.draw[0].type==='tee' && surfaceLayer()==='sõidu' ? surfaceGroup() : S.draw[0].type;
    if (target?.kiht && target.kiht!==kiht && !(['tee','tee2','tee3'].includes(target.kiht) && S.draw[0].type==='tee')) return X.toast('Vali sama kaardikiht või salvesta uue lõiguna.');
    const saved = target
      ? await extend(target, [line], {...assignment(target),kiht})
      : await create({ ways: [{ g: line }], m: Math.round(lenM(line)) }, (S.drawName || '').trim() || S.draw[0].name || nimetu(), {...assignment(),kiht});
    if (!saved || !map || generation !== viewGeneration || S.piirkond !== area || S.mode !== 'joonista') return;
    S.draw.splice(0, steps); S.drawName = '';
    drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide();
  }
  async function saveLoik() {
    if (!S.edit && S.hooaeg && !el('e_t').value) return X.toast('Lisa või vali selle hooaja tööliik.');
    const e = S.edit; const body = { brigaadId: !e ? S.team : undefined, id: e ? e.id : undefined, piirkondId: S.piirkond, toolaadId: el('e_t').value, autoId: el('e_a').value, juhtId: el('e_j').value, tehnikaId: el('e_h').value, nimi: el('e_n').value, laius: el('e_w').value, markus: el('e_m').value };
    if (!e) body.geom = S.mode === 'joonista' ? [drawLine()] : S.sel.ways.map(w => w.g);
    else if (!e.geom.length) { if (!S.sel) return X.toast('Vali kaardilt tänav (klõps tänaval)'); body.geom = S.sel.ways.map(w => w.g); }
    try { await J('loik', body); X.toast('Lõik salvestatud'); S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawTemp(); await reload(); } catch (er) { X.toast(er.message); }
  }

  // ---------- dialoogid (paneel kaardi kohal) ----------
  function modal(html) {
    let m = el('t_modal'); if (m) { m.dispatchEvent(new Event('mapdismiss')); m.remove(); }
    m = document.createElement('div'); m.id = 't_modal'; m.className = 'map-dialog';
    m.innerHTML = `<div class="map-dialog-window" role="dialog" aria-modal="true"><div class="map-dialog-close"><button id="m_x" aria-label="Sulge">✕</button></div>${html}</div>`;
    const title = m.querySelector('h2');
    if (title) { title.id = 't_modal_title'; m.firstElementChild.setAttribute('aria-labelledby', title.id); }
    const previous = document.activeElement;
    const close = () => {
      m.remove();
      (previous?.getClientRects().length ? previous : el('ax_b'))?.focus();
    };
    document.body.appendChild(m);
    m.onclick = e => { if (e.target === m) close(); };
    m.onkeydown = e => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      if (e.key !== 'Tab') return;
      const controls = [...m.querySelectorAll('button, a[href], input, select, textarea, summary')].filter(node => !node.disabled && node.getClientRects().length);
      const edge = e.shiftKey ? controls.at(0) : controls.at(-1);
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? controls.at(-1) : controls.at(0)).focus(); }
    };
    el('m_x').onclick = close;
    el('m_x').focus();
    return m;
  }
  // ---------- koha otsing kaardil → „Vali piirkonnaks“ ----------
  let candRect = null;
  function clearCand() { if (candRect && map) { map.removeLayer(candRect); } candRect = null; if (el('t_cand')) el('t_cand').innerHTML = ''; }
  async function placeSearch(e) {
    e.preventDefault(); const r0 = el('t_sr'); r0.innerHTML = '<p class="muted">Otsin…</p>';
    try {
      const r = await J('otsi?q=' + encodeURIComponent(el('t_sq').value)), seen = new Set(), res = r.tulemused.filter(t => { const k = t.nimi + t.liik; if (seen.has(k)) return false; seen.add(k); return true; });
      if (!r0.isConnected) return;
      r0.innerHTML = res.map((t, i) => `<button type="button" class="li area-result" data-i="${i}"><span><b>${E(t.nimi)}</b> <small style="display:inline">${E(t.liik)}</small><small>${E(t.kirjeldus || '')}</small></span></button>`).join('') || '<p class="muted">Ei leidnud.</p>';
      r0.querySelectorAll('[data-i]').forEach(d => d.onclick = () => { r0.innerHTML = ''; showCand(res[+d.dataset.i]); });
    } catch (er) { r0.innerHTML = `<p class="muted">${E(er.message)}</p>`; }
  }
  const grow = (bb, km) => { if (!km) return bb.slice(); const dla = km / 111.32, dlo = km / (111.32 * Math.cos(((bb[0] + bb[2]) / 2) * Math.PI / 180)); return [bb[0] - dla, bb[1] - dlo, bb[2] + dla, bb[3] + dlo]; };
  function showCand(t, km = 0) {
    clearCand(); const bb = grow(t.bbox, km), b = [[bb[0], bb[1]], [bb[2], bb[3]]];
    candRect = L.rectangle(b, { color: '#faa21c', weight: 3, dashArray: '8 6', fillOpacity: 0.08, interactive: false }).addTo(map); map.fitBounds(b, { padding: [40, 40] });
    const nm = km ? `${t.nimi} + ümbrus` : t.nimi;
    el('t_cand').innerHTML = `<div class="cd" style="flex-direction:column;align-items:stretch;gap:8px"><span><b>${E(t.nimi)}</b>${t.liik ? ' · ' + E(t.liik) : ''}</span>
      <div class="seg" style="margin:0">${[[0, 'Ainult ' + (t.liik ? t.liik.toLowerCase() : 'ala')], [3, '+ lähiümbrus 3 km'], [10, '+ ümbrus 10 km']].map(([k, tx]) => `<button data-k="${k}" class="${k === km ? 'on' : ''}">${E(tx)}</button>`).join('')}</div>
      <div class="seg" style="margin:0"><button class="pri" id="c_ok">Vali piirkonnaks: ${E(nm)}</button><button id="c_no">Tühista</button></div></div>`;
    el('t_cand').querySelectorAll('[data-k]').forEach(x => x.onclick = () => showCand(t, +x.dataset.k));
    el('c_no').onclick = clearCand;
    el('c_ok').onclick = async () => {
      const ex = D.piirkonnad.find(p => p.nimi.toLowerCase() === nm.toLowerCase());
      const currentMap = map;
      const button = el('c_ok'); button.disabled = true;
      try {
        const r = await J('piirkond', { id: ex ? ex.id : undefined, nimi: nm, bbox: bb, zoom: 14 });
        if (map !== currentMap) return;
        await selectArea(r.piirkond.id, true);
        if (map === currentMap) X.toast(`Piirkond „${nm}“ valitud`);
      } catch (er) { X.toast(er.message); }
      finally { if (button.isConnected) button.disabled = false; }
    };
  }

  function importDialog() {
    const area = curArea(), generation = viewGeneration;
    if (!area) return;
    const m = modal(`<h2>Impordi tänavad failist</h2>
      <p class="map-import-area">Piirkond <strong>${E(area.nimi)}</strong></p>
      <form class="map-import-form">
        <div class="map-import-file">
          <label for="i_f">Tänavate nimekiri</label>
          <input type="file" id="i_f" accept=".xlsx,.xlsm,.csv,.txt,.pdf" aria-describedby="i_hint" required>
          <small id="i_hint">Excel, CSV, TXT või PDF · kuni 25 MB</small>
        </div>
        <div><label for="${D.toolaadid.length ? 'i_l' : 'i_ln'}">Tööliik</label>${D.toolaadid.length ? `<select id="i_l">${D.toolaadid.map(t => `<option value="${E(t.id)}"${t.id === defaultTool() ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>` : '<input id="i_ln" placeholder="nt Kõnniteede talihooldus" maxlength="60">'}</div>
        <p id="i_status" class="map-import-status" role="status"></p>
        <footer><a href="/api/too/impordi-naidis" download>Laadi Exceli näidis</a><button type="submit" class="pri" id="i_go">Impordi tänavad</button></footer>
      </form>`);
    const submit = el('i_go'), status = el('i_status');
    m.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      if (submit.disabled) return;
      const file = el('i_f').files[0];
      if (!file) return;
      status.classList.toggle('error', file.size > 25e6);
      if (file.size > 25e6) { status.textContent = 'Fail on liiga suur. Lubatud on kuni 25 MB.'; return; }
      const workType = { toolaadId: el('i_l')?.value || '', toolaadNimi: el('i_ln')?.value || '' };
      status.textContent = 'Loen faili…';
      submit.disabled = true;
      try {
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Faili lugemine ebaõnnestus.')); r.readAsDataURL(file); });
        if (!m.isConnected) return;
        const p = await J('impordi-fail', { name: file.name, data });
        if (!m.isConnected) return;
        status.textContent = 'Lisan tänavad piirkonda…';
        const r = await J('impordi', { piirkondId: area.id, ...workType, read: p.read, varvid: p.varvid });
        X.toast(`Imporditud ${r.lisatud}${r.vahele ? ', vahele jäetud ' + r.vahele : ''}${r.tehnika.length ? '; lisati tehnika: ' + r.tehnika.join(', ') : ''}`);
        if (m.isConnected) el('m_x').click();
        if (generation !== viewGeneration) return;
        await reload();
        if (generation === viewGeneration && S.piirkond === area.id) await autoPlace(true);
      } catch (er) {
        if (!m.isConnected) { if (generation === viewGeneration) X.toast(er.message); return; }
        status.classList.add('error');
        status.textContent = er.message;
      } finally { submit.disabled = false; }
    };
  }
  function descDialog() {
    const a = curArea(); const m = modal(`<h2>Töö kirjeldus – ${E(a.nimi)}</h2><textarea id="k_t" style="min-height:200px;width:100%;box-sizing:border-box" maxlength="1500">${E(a.kirjeldus || '')}</textarea><div class="seg"><button class="pri" id="k_s">Salvesta</button></div>`);
    el('k_s').onclick = async () => { try { await J('piirkond', { id: a.id, nimi: a.nimi, kirjeldus: el('k_t').value }); m.remove(); await reload(); } catch (er) { X.toast(er.message); } };
  }
  root.RPETOO = { view, destroy, loadLeaflet: ensureLeaflet, _dbg: () => ({ map, S, D }) };
})(window);
