// Tööportaal: tööjaotus kaardil (Leaflet). Planeerija valib tänava kaardil – tänav (koos kõnniteedega) värvub kohe tehnika värvi;
// nimekirja objektidele (nt Keila PDF) leitakse tänav nime järgi automaatselt. Vaataja näeb kogu kaarti, juht ainult oma auto lõike.
(function (root) {
  'use strict';
  let X = null, D = null, map = null, segLbl = null, featLayer = null, roadsLayer = null, nameLayer = null, zebraLayer = null, mkLayer = null, segLayer = null, selLayer = null, drawLayer = null, baseLayers = null;
  const S = { piirkond: '', toolaad: '', varvi: 'tehnika', mode: 'vaata', sel: null, draw: [], teed: null, edit: null, lay: { tood: true, margid: true, sõidu: false, kõnni: false, pk_linn: false, pk_era: false, plats: false, buss: false, ülek: false, foor: false, asut: false, kataster: false }, taust: '', kihid: null, brush: 'auto', sidewalks: true, thFilter: '', ootel: false, warn: '', pickMode: false, pick: new Set(), bulkUndo: null, myI: 0, myUndo: '', segPl: new Map(), undo: null, layers: new Map(), prev: [] };
  // Vaate eelistused (kihid, värvi alus, ainult ootel, piirkond) jäävad selles brauseris meelde
  try { const v = JSON.parse(localStorage.getItem('rpe_kaart_vaade') || '{}'); if (v.lay) for (const k of Object.keys(S.lay)) if (typeof v.lay[k] === 'boolean') S.lay[k] = v.lay[k]; if (['tehnika', 'auto', 'tootaja', 'toolaad', 'staatus'].includes(v.varvi)) S.varvi = v.varvi; S.ootel = !!v.ootel; if (typeof v.piirkond === 'string') S.piirkond = v.piirkond; } catch (e) { /* Privaatrežiim. */ }
  const saveView = () => { try { localStorage.setItem('rpe_kaart_vaade', JSON.stringify({ lay: S.lay, varvi: S.varvi, ootel: S.ootel, piirkond: S.piirkond })); } catch (e) { /* Privaatrežiim. */ } };
  const wayCache = new Map();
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
  const workerOf = l => { const t = thOf(l), c = carOf(l.autoId); return ((t && t.tootajad) || [])[0] || ((c && c.kasutajad) || [])[0] || ''; };
  const dim = l => {
    if (S.varvi === 'staatus') return l.staatus === 'tehtud' ? { id: 't', nimi: 'Tehtud', c: '#16a34a' } : { id: 'o', nimi: 'Ootel', c: '#dc2626' };
    if (S.varvi === 'tootaja') { const id = workerOf(l), i = (D.kasutajad || []).findIndex(u => u.id === id); return i >= 0 ? { id, nimi: D.kasutajad[i].nimi, c: palC(i) } : { id: '-', nimi: 'Töötaja määramata', c: GRAY }; }
    if (S.varvi === 'toolaad') { const i = D.toolaadid.findIndex(t => t.id === l.toolaadId); return i >= 0 ? { id: l.toolaadId, nimi: D.toolaadid[i].nimi, c: palC(i) } : { id: '-', nimi: 'Tööliik määramata', c: GRAY }; }
    const c = carOf(l.autoId);
    if (S.varvi === 'auto') return c ? { id: c.id, nimi: carName(c), c: c.varv } : { id: '-', nimi: 'Auto määramata', c: GRAY };
    const t = thOf(l); return t ? { id: t.id, nimi: t.nimi, c: t.varv } : c ? { id: 'a' + c.id, nimi: carName(c), c: c.varv } : { id: '-', nimi: 'Tehnika määramata', c: GRAY };
  };
  const colorOf = l => dim(l).c;
  const canEdit = () => D && D.roll.muuda;
  // tehnikaga seotud vastutavad töötajad ja autod (nähtavad ainult neile, kellel on õigus kõike näha)
  const thWho = t => { const w = (t.tootajad || []).map(id => (D.kasutajad || []).find(u => u.id === id)).filter(Boolean).map(u => E(u.nimi)), c = D.autod.filter(a => a.tehnikaId === t.id).map(a => E(a.number || a.nimi)); return [w.length ? 'Töötajad: ' + w.join(', ') : '', c.length ? 'Autod: ' + c.join(', ') : ''].filter(Boolean).join(' · '); };
  const fmtM = m => m >= 1000 ? (m / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(m) + ' m';
  let viewGeneration = 0, leafletLoad = null;
  async function view(ctx) {
    destroy();
    X = ctx;
    const generation = viewGeneration;
    X.app.innerHTML = '<p class="pad">Laen kaarti…</p>';
    const data = await J('andmed');
    if (generation !== viewGeneration) return;
    D = data;
    if (!S.piirkond || !D.piirkonnad.some(p => p.id === S.piirkond)) S.piirkond = (D.piirkonnad[0] || {}).id || '';
    if (S.toolaad && !D.toolaadid.some(t => t.id === S.toolaad)) S.toolaad = '';
    try { await ensureLeaflet(); }
    catch (e) { if (generation === viewGeneration) X.app.innerHTML = '<p class="pad" role="alert">Kaardiraamatukogu laadimine ebaõnnestus. Värskenda lehte.</p>'; return; }
    if (generation !== viewGeneration) return;
    drawShell(); initMap(); refreshMap(true);
    applyLayers();
  }
  function destroy() {
    viewGeneration++;
    if (map) map.remove();
    map = segLbl = featLayer = roadsLayer = nameLayer = zebraLayer = mkLayer = segLayer = selLayer = drawLayer = katLayer = null;
    S.kihid = S.teed = S.sel = S.edit = S.undo = null;
    S.draw = []; S.mode = 'vaata'; S.layers = new Map(); S.prev = []; wayCache.clear();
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
  const inArea = () => D.loigud.filter(l => l.piirkondId === S.piirkond && (!S.toolaad || l.toolaadId === S.toolaad));
  // pintslirežiimis (Vali tänav) on kõik värvitud lõigud alati nähtavad, tehnikafilter kehtib ainult vaatamisel
  const base = () => inArea().filter(l => !S.thFilter || S.mode === 'vali' || (thOf(l) || {}).id === S.thFilter);
  const visible = () => base().filter(l => !S.ootel || S.mode === 'vali' || l.staatus !== 'tehtud');
  const defaultTool = () => S.toolaad || (D.toolaadid.find(t => /kergliiklus/.test(t.nimi)) || D.toolaadid[0] || {}).id;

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
    const ls = inArea(); const pick = a => { const free = a.filter(l => !l.geom.length); return free.length ? free : a; };
    const ex = ls.filter(l => norm(l.nimi) === k), pre = ls.filter(l => { const n = norm(l.nimi); return n !== k && n && (n.startsWith(k + ' ') || k.startsWith(n + ' ')); });
    return { ex: pick(ex), pre: pick(pre) };
  }

  // ---------- kest ----------
  function drawShell() {
    X.app.innerHTML = `<div class="tw">
      <header class="map-toolbar">
        <h1>Kaart<span id="t_area"></span></h1>
        <p id="t_tot" role="status"></p>
        <section id="t_bar" class="map-bar" aria-label="Kaardikihid ja taust"></section>
        <button type="button" id="t_fold" aria-controls="t_tools" aria-expanded="true"></button>
      </header>
      <aside class="map-tools" id="t_tools" aria-label="Kaardi tööriistad">
        <div id="tside"></div>
        <div id="t_work_area"></div>
      </aside>
      <div class="map-stage">
        <div id="tmap" role="region" aria-label="Piirkonna kaart"></div>
        <div id="t_wx"></div><section id="t_my" aria-label="Minu lõigud" hidden></section><section id="t_pl" role="status" hidden></section><section id="t_leg" aria-labelledby="t_leg_title" hidden></section><div id="t_cand"></div>
      </div>
    </div>`;
    side(); bar(); weather(); foldInit();
  }
  function foldInit() {
    const b = el('t_fold'), tools = el('t_tools'), w = tools.parentElement;
    const compact = matchMedia('(max-width: 800px)');
    let preference = null;
    try { preference = localStorage.getItem('too_fold'); } catch (e) { /* Privaatrežiim. */ }
    const set = fold => {
      w.classList.toggle('fold', fold);
      tools.hidden = fold;
      b.textContent = fold ? 'Näita tööriistu' : 'Peida tööriistad';
      b.setAttribute('aria-expanded', String(!fold));
      if (map) requestAnimationFrame(() => { if (map && w.isConnected) map.invalidateSize(); });
    };
    b.onclick = () => {
      const fold = !tools.hidden;
      try { localStorage.setItem('too_fold', fold ? '1' : '0'); } catch (e) { /* Privaatrežiim. */ }
      set(fold);
    };
    set(preference === null ? compact.matches : preference === '1');
  }
  const LAYERS = [
    { k: 'tood', t: 'Tööjaotus', c: '#16a34a', ic: 'line' },
    { k: 'margid', t: 'Liiklusmärgid', c: '#d52b1e', mk: 'sg', mark: '' },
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
    if (k === 'tood') return visible().filter(l => l.geom.length).length || '';
    if (['sõidu', 'kõnni', 'ülek'].includes(k) && S.teed) { const t = S.teed.teed; return k === 'sõidu' ? t.filter(w => !SIDEW.has(w.h)).length : k === 'ülek' ? t.filter(w => w.k === 'crossing').length + (S.kihid ? S.kihid.items.filter(x => x.t === 'ul').length : 0) : t.filter(w => SIDEW.has(w.h) && w.k !== 'crossing').length; }
    if (!S.kihid) return ''; const it = S.kihid.items;
    return { pk_linn: it.filter(x => x.t === 'pk' && x.a === 'linn').length, pk_era: it.filter(x => x.t === 'pk' && x.a === 'era').length, plats: it.filter(x => x.t === 'pl').length, buss: it.filter(x => x.t === 'bp').length, foor: it.filter(x => x.t === 'fo').length, asut: it.filter(x => x.t === 'as').length }[k] ?? '';
  }
  function bar() {
    const host = el('t_bar'); if (!host) return;
    if (!el('t_bg')) {
      const bgOpts = ['tasuta', 'voti'].map(g => {
        const options = D.taustad.filter(x => x.valmis && (g === 'voti' ? x.g === 'voti' : x.g !== 'voti'));
        return options.length ? `<h4>${g === 'voti' ? 'API võtmega' : 'Võtmeta'}</h4>${options.map(x => `<label class="ddr"><input type="radio" name="t_bg" value="${E(x.id)}"><span class="ddt">${E(x.nimi)}</span></label>`).join('')}` : '';
      }).join('');
      const menu = (k, label, body, cls = '') => `<section class="map-layer-tools map-dd ${cls}"><h2><button type="button" id="${k}_b" class="ddb" aria-controls="${k}_p" aria-expanded="false" aria-haspopup="true">${label}</button></h2><div id="${k}_p" class="ddpanel" hidden>${body}</div></section>`;
      host.innerHTML = menu('dd', 'Kaardikihid <span class="ddn" id="dd_n"></span>', `
          <div class="map-layer-list">${LAYERS.map(l => `<label class="ddr">
            <input type="checkbox" data-ly="${l.k}"><span class="map-layer-symbol">${layerSymbol(l)}</span>
            <span class="ddt">${l.t}</span><span class="ddc" aria-hidden="true"></span>
          </label>`).join('')}</div>
          <p id="dd_kat_zoom" hidden>Katastripiirid ilmuvad lähemale suumides.</p>
          <div class="ddf">
            <button type="button" id="dd_off">Peida kõik</button>
            <button type="button" id="dd_leg" aria-controls="t_leg" aria-expanded="false">Legend</button>
            <button type="button" id="dd_ref">Värskenda kihte</button>
          </div>`)
        + menu('bg', 'Taustakaart <span class="ddn" id="bg_n"></span>', `<div class="map-layer-list" id="t_bg">${bgOpts}</div>`)
        + menu('ax', 'Import ja eksport', '', 'ax')
        + (canEdit() ? menu('mg', 'Haldus', '', 'ax') : '')
        + (canEdit() ? menu('st', 'Seaded', `<div class="axs"><button type="button" class="axr" id="t_ks"><b>Kaardi seaded</b><small>Taustakaardi võtmed, kihtide eelistused</small></button><button type="button" class="axr" id="dd_dg"><b>Diagnostika</b><small>Kaardi ja andmete kontroll, logid</small></button></div>`, 'ax') : '');
      if (el('t_ks')) el('t_ks').onclick = mapDialog;
      el('t_bg').onchange = e => { if (e.target.name === 't_bg') switchBase(e.target.value); };
      const MENUS = ['dd', 'bg', 'ax', 'mg', 'st'];
      const shut = (except) => { for (const k of MENUS) { const p = el(k + '_p'); if (k !== except && p && !p.hidden) { p.hidden = true; el(k + '_b').setAttribute('aria-expanded', 'false'); } } };
      for (const k of MENUS) if (el(k + '_b')) {
        el(k + '_b').onclick = () => {
          const panel = el(k + '_p'), open = panel.hidden; shut(k);
          if (open && k === 'ax') exportMenu();
          if (open && k === 'mg') adminMenu();
          panel.hidden = !open; el(k + '_b').setAttribute('aria-expanded', String(open));
          if (open) { const f = panel.querySelector('input:checked, input, button, a'); if (f && !matchMedia('(pointer: coarse)').matches) f.focus(); }
        };
        el(k + '_b').closest('section').addEventListener('focusout', e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) shut(); });
        el(k + '_p').addEventListener('click', e => { if (e.target.closest('button, a.btn') && !e.target.closest('.ddf, .map-layer-list')) shut(); });
      }
      if (!window.__ddClose) { window.__ddClose = true;
        document.addEventListener('click', e => { const t = el('t_bar'); if (t && !t.contains(e.target)) shut(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') { const open = MENUS.find(k => el(k + '_p') && !el(k + '_p').hidden); if (open) { shut(); el(open + '_b').focus(); } } }); }
      host.querySelectorAll('[data-ly]').forEach(c => c.onchange = () => {
        S.lay[c.dataset.ly] = c.checked;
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
      el('dd_ref').onclick = () => { S.teed = null; S.kihid = null; wayCache.clear(); return applyLayers(true, true); };
      el('dd_leg').onclick = () => legend(undefined, false, el('dd_leg'));
      if (el('dd_dg')) el('dd_dg').onclick = diag;
    }
    const n = Object.values(S.lay).filter(Boolean).length;
    el('dd_n').textContent = n === 1 ? '1 kiht' : n + ' kihti';
    { const ct = curTaust(); host.querySelectorAll('input[name=t_bg]').forEach(r => { r.checked = r.value === ct.id; }); if (el('bg_n')) el('bg_n').textContent = ct.nimi.replace(/\s*\(.*\)\s*$/, ''); }
    host.querySelectorAll('[data-ly]').forEach(c => {
      c.checked = S.lay[c.dataset.ly];
      c.closest('label').querySelector('.ddc').textContent = cnt(c.dataset.ly);
    });
    mapLayerHints();
    totals(); saveView();
  }
  function mapLayerHints() {
    const note = el('dd_kat_zoom');
    if (note) note.hidden = !S.lay.kataster || !map || map.getZoom() >= 14;
  }
  const areaKey = () => JSON.stringify(curArea()?.bbox || []);
  let layerGeneration = 0;
  async function applyLayers(_keepOpen, refresh) {
    if (!map) return;
    const generation = ++layerGeneration, viewMap = map, id = S.piirkond, bounds = areaKey(), layers = S.lay;
    const needRoads = !!id && (layers.sõidu || layers.kõnni || layers.ülek || S.mode === 'vali');
    const needItems = !!id && (layers.pk_linn || layers.pk_era || layers.plats || layers.buss || layers.ülek || layers.foor || layers.asut);
    const current = () => generation === layerGeneration && map === viewMap && S.piirkond === id && areaKey() === bounds;
    const drawable = () => { drawRoads(); drawFeat(); drawZebra(); drawSigns(); };
    drawable();
    syncKat();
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
    if (S.mode === 'vali' && S.teed && el('t_pan') && !el('t_pan').querySelector('.brush')) { el('t_pan').innerHTML = editorHtml(); bindSide(); }
    const legendBox = el('t_leg');
    if (legendBox && !legendBox.hidden) legend(true, true);
    const errors = [...new Set(results.map(r => r.error).filter(Boolean))];
    const warnings = [...new Set(results.map(r => r.warning).filter(Boolean))];
    if (errors.length) {
      logAdd(false, 'kihid – ' + errors.join(' '));
      if (el('t_tot')) el('t_tot').textContent = 'Mõni kaardikiht jäi laadimata';
    }
    showErr([...errors, ...warnings].join(' '), !errors.length && warnings.length);
  }
  function showErr(msg, stale) {
    let b = el('t_err'); if (!msg) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 't_err'; b.setAttribute('role', 'status');
      el('tmap').parentNode.appendChild(b);
    }
    b.innerHTML = `<button class="lx" id="er_x" aria-label="Sulge">✕</button><b>${stale ? 'Kuvatud on salvestatud kaardikiht' : 'Kaardikihi laadimine ebaõnnestus'}</b><p>${E(msg)}</p><div class="seg">${canEdit() ? '<button id="er_d">Diagnostika</button>' : ''}<button id="er_r" class="pri">Proovi uuesti</button></div>`;
    el('er_x').onclick = () => b.remove();
    if (el('er_d')) el('er_d').onclick = diag;
    el('er_r').onclick = () => { b.remove(); return applyLayers(true, true); };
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
    const viewMap = map, bounds = areaKey(), id = S.piirkond;
    if (!viewMap || !curArea()) return;
    if (!refresh && S[field]?.region === id && S[field].bounds === bounds) return S[field].hoiatus;
    const query = endpoint + '?piirkond=' + encodeURIComponent(id) + (refresh ? '&varskenda=1' : '');
    const key = query + ':' + bounds;
    let pending = layerRequests.get(key);
    if (!pending) {
      pending = J(query).finally(() => layerRequests.delete(key));
      layerRequests.set(key, pending);
    }
    const result = await pending;
    if (map !== viewMap || S.piirkond !== id || areaKey() !== bounds) return;
    S[field] = { ...normalize(result), bounds, region: id, hoiatus: result.hoiatus };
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
    return `<li class="lg_h"><b>Tööjaotus</b> <small>värv = ${VARV_NIMI[S.varvi] || 'tehnika'}</small></li>`
      + [...g.values()].sort((x, y) => y.k - x.k).map(e => `<li><span class="lgi"><i class="sw2 line" style="--c:${E(e.c)}"></i></span><span>${E(e.nimi)} <small>${e.k} · ${fmtM(e.m)}</small></span></li>`).join('')
      + `<li><span class="lgi">${line(5, 1)}</span><span>Ootel – täisjoon</span></li><li><span class="lgi">${line(3, .6, true)}</span><span>Tehtud – õhem, täpiline keskjoon</span></li>`;
  }
  function legend(show, silent, trigger) {
    const b = el('t_leg'); if (!b) return;
    const rows = LAYERS.filter(l => S.lay[l.k]);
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
    if (!silent) el('t_leg_title').focus();
  }
  function totals() {
    const t = el('t_tot'); if (!t || !D) return;
    const placed = base().filter(l => l.geom.length), m = placed.reduce((x, l) => x + (l.pikkus || 0), 0), dl = placed.filter(l => l.staatus === 'tehtud'), dm = dl.reduce((x, l) => x + (l.pikkus || 0), 0), pct = m ? Math.round(dm / m * 100) : 0;
    t.innerHTML = placed.length ? `<span class="pg" title="Tehtud kilomeetrid kaardile märgitud lõikudest"><span class="pg_bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></span><b>${pct} %</b></span> <span class="pg_t" title="Tehtud / kokku: ${fmtM(dm)} / ${fmtM(m)}, ${dl.length} / ${placed.length} lõiku">${(dm / 1000).toFixed(1).replace('.', ',')} / ${(m / 1000).toFixed(1).replace('.', ',')} km</span> <button type="button" class="pg_f${S.ootel ? ' on' : ''}" data-pg>${S.ootel ? 'Näita kõiki' : 'Ainult ootel'}</button>` : `Kaardil lõike veel pole${base().length ? ` (${base().length} nimekirjas)` : ''}`;
    const f = t.querySelector('[data-pg]'); if (f) f.onclick = () => { S.ootel = !S.ootel; refreshMap(); side(); };
  }
  async function weather() {
    const a = curArea(), w = el('t_wx'); if (!w) return; if (!a) { w.innerHTML = ''; return; }
    const foot = '<div class="wxf"><button type="button" id="wx_help" aria-controls="t_leg">Legend</button></div>', bindH = () => {
      const button = el('wx_help');
      if (button) { button.setAttribute('aria-expanded', String(!el('t_leg').hidden)); button.onclick = () => legend(undefined, false, button); }
    };
    w.innerHTML = `<b>● ${E(a.nimi)}</b>${foot}`; bindH();
    const la = (a.bbox[0] + a.bbox[2]) / 2, lo = (a.bbox[1] + a.bbox[3]) / 2;
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(3)}&longitude=${lo.toFixed(3)}&current=temperature_2m,wind_speed_10m,precipitation,snowfall&timezone=auto`); const j = (await r.json()).current;
      w.innerHTML = `<b>● ${E(a.nimi)}</b><div class="wx"><span>Õhutemp.<b>${j.temperature_2m} °C</b></span><span>Tuul<b>${j.wind_speed_10m} km/h</b></span><span>Sadu<b>${j.precipitation} mm</b></span><span>Lumi<b>${j.snowfall} cm</b></span></div><small>Open-Meteo, ${E(String(j.time).replace('T', ' '))}</small>${foot}`; bindH();
    } catch (e) { /* ilma jääb ära, legend jääb */ }
  }
  function side() {
    const ed = canEdit(), a = curArea(), ls = visible(), all = inArea();
    const cnt = t => all.filter(l => (thOf(l) || {}).id === t.id).length, noTh = all.filter(l => !thOf(l)).length;
    const bl = base(), wGeom = bl.filter(l => !l.geom.length).length, wTh = bl.filter(l => !thOf(l)).length, wCar = bl.filter(l => !l.autoId).length;
    const conf = l => { const c = carOf(l.autoId); return !!(c && c.tehnikaId && l.tehnikaId && c.tehnikaId !== l.tehnikaId); };
    const warnF = l => !S.warn || (S.warn === 'geom' ? !l.geom.length : S.warn === 'th' ? !thOf(l) : S.warn === 'conf' ? conf(l) : !l.autoId), lsl = ls.filter(warnF);
    S.pick = new Set([...S.pick].filter(id => bl.some(l => l.id === id)));
    const chip = (k, n, txt) => (n || S.warn === k) ? `<button type="button" class="wchip${S.warn === k ? ' on' : ''}" data-w="${k}">${txt}</button>` : '';
    const apBtn = ed && wGeom ? `<button type="button" id="t_ap" class="pri" style="width:100%;margin:6px 0" title="Leiab tänavad nime järgi ja värvib need tehnika värviga">✨ Paiguta ${wGeom} objekti kaardile</button>` : '';
    const chips = ed ? `<div class="wchips">${chip('geom', wGeom, '⚠ ' + wGeom + ' kaardil määramata')}${chip('th', wTh, wTh + ' ilma tehnikata')}${chip('auto', wCar, wCar + ' ilma autota')}${chip('conf', bl.filter(conf).length, bl.filter(conf).length + ' tehnika ≠ auto tehnika')}</div>` : '';
    const workOpen = el('t_work')?.open || S.mode !== 'vaata' || S.edit;
    const active = document.activeElement, focusId = active.closest('#tside, #t_work_area') && active.id, areaId = active.dataset.pc;
    el('t_area').textContent = a ? ' · ' + a.nimi : '';
    el('tside').innerHTML = `<h2>Piirkond</h2>
      ${ed ? `<form id="t_sf" autocomplete="off"><input id="t_sq" type="search" aria-label="Otsi piirkonda" placeholder="Linn, vald või alevik"><button class="pri" type="submit">Otsi</button></form><div id="t_sr"></div>` : ''}
      <div class="seg keep" id="t_chips">${D.piirkonnad.map(p => `<button data-pc="${p.id}" class="${p.id === S.piirkond ? 'on' : ''}" aria-pressed="${p.id === S.piirkond}">${E(p.nimi)}</button>`).join('')}${ed && D.piirkonnad.length ? '<button type="button" id="t_np">Halda piirkondi</button>' : ''}<button type="button" id="t_loc">Minu asukoht</button></div>
      ${ed && a ? '<div class="stsearch"><label for="t_st">Otsi tänavat</label><input id="t_st" type="search" placeholder="nt Haapsalu mnt" autocomplete="off" aria-controls="t_str"><div id="t_str" aria-live="polite"></div></div>' : ''}
      ${!D.piirkonnad.length ? `<p class="muted map-no-area">${ed ? 'Otsi ülal linn või vald, vali see kaardil ja vajuta „Vali piirkonnaks“.' : 'Piirkondi pole veel lisatud.'}</p>` : ''}`;
    el('t_work_area').innerHTML = `<details class="map-work" id="t_work"${workOpen ? ' open' : ''}><summary>Tööjaotus</summary>
      <label for="t_t">Tööliik</label><select id="t_t"><option value="">Kõik tööliigid</option>${['talv', 'suvi', 'aastaring'].map(h => { const g = D.toolaadid.filter(t => t.hooaeg === h); return g.length ? `<optgroup label="${E(D.hooajad[h])}">${g.map(t => `<option value="${t.id}"${t.id === S.toolaad ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>
      <div class="vrow"><label for="t_vm">Värvi järgi</label><select id="t_vm">${[['tehnika', 'Tehnika'], ['auto', 'Auto'], ...(ed ? [['tootaja', 'Töötaja']] : []), ['toolaad', 'Tööliik'], ['staatus', 'Tehtud / ootel']].map(([k, t]) => `<option value="${k}"${S.varvi === k ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="vchips" aria-label="Kaardil kasutatavad värvid">${dimItems(true).sort((x, y) => (y.k - x.k) || x.nimi.localeCompare(y.nimi, 'et')).map(e => `<span class="vchip" title="${E(e.nimi)}${e.k ? ': ' + e.k + ' lõiku, ' + fmtM(e.m) : ''}"><i style="background:${E(e.c)}"></i>${E(e.nimi)}</span>`).join('') || '<small class="muted">Kaardil värvitud lõike veel pole</small>'}</div>
      ${ed ? `<div class="seg">${S.varvi === 'tehnika' ? '<button type="button" data-mg="th">⚙ Halda tehnikat</button>' : S.varvi === 'auto' ? '<button type="button" data-mg="car">⚙ Halda autosid</button>' : S.varvi === 'toolaad' ? '<button type="button" data-mg="tl">⚙ Halda tööliike</button>' : S.varvi === 'tootaja' ? '<small class="muted">Töötajad määratakse tehnika all („Halda tehnikat“).</small>' : ''}</div>` : ''}
      <div id="t_pan"></div>
      <div class="map-th-head"><h3>Lõigud (${lsl.length}${S.warn ? ' / ' + ls.length : ''})</h3><span class="seg">${ed && ls.length ? `<button type="button" id="t_pm" class="${S.pickMode ? 'on' : ''}" aria-pressed="${S.pickMode}" title="Vali mitu lõiku ja muuda neid korraga">${S.pickMode ? 'Valmis' : 'Vali mitu'}</button>` : ''}${ls.length ? '<button type="button" id="t_csv" title="Laadi lõigud alla CSV-failina (Excel)">CSV</button>' : ''}</span></div>
      ${ls.length > 6 ? '<input type="search" id="t_q" placeholder="Otsi lõiku…" aria-label="Otsi lõiku" autocomplete="off">' : ''}
      ${apBtn}${chips}
      ${S.pickMode && ed ? bulkHtml() : ''}
      <div id="t_list"${S.pickMode ? ' class="pm"' : ''}>${lsl.sort((x, y) => x.jrk - y.jrk).map(l => `<div class="li${l.staatus === 'tehtud' ? ' done' : ''}${S.pick.has(l.id) ? ' sel' : ''}" data-l="${l.id}" data-s="${E((l.nimi + ' ' + (l.nr || '')).toLowerCase())}">${S.pickMode && ed ? `<input type="checkbox" class="li_p" data-lp="${l.id}" ${S.pick.has(l.id) ? 'checked' : ''} aria-label="Vali lõik">` : ''}${ed ? `<button type="button" class="li_c" data-lc="${l.id}" title="Muuda värvi (tehnikat)" aria-label="Muuda värvi"><span class="cw" style="background:${colorOf(l)}"></span></button>` : `<span class="cw" style="background:${colorOf(l)}"></span>`}<span style="flex:1"><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b>${l.geom.length ? '' : ' <span title="Kaardil määramata – klõpsa ja seejärel kaardil tänaval">⚠</span>'}<small>${E((thOf(l) || {}).nimi || carName(carOf(l.autoId)))}${l.laius ? ' · ' + String(l.laius).replace('.', ',') + ' m' : ''}${l.pikkus ? ' · ' + l.pikkus + ' m' : ''}</small></span><input type="checkbox" class="t_done" data-l="${l.id}" ${l.staatus === 'tehtud' ? 'checked' : ''} ${(ed || D.roll.juht) ? '' : 'disabled'} title="Tehtud" aria-label="Tehtud">${ed ? `<button type="button" class="li_x" data-lx="${l.id}" title="Kustuta lõik" aria-label="Kustuta lõik">✕</button>` : ''}</div>`).join('') || '<p class="muted">Lõike pole.</p>'}</div>
    </details>
    <details class="map-work" id="t_tech"${el('t_tech') && !el('t_tech').open ? '' : ' open'}><summary>Tehnika <small>(${D.tehnika.length})</small></summary>
      <div class="map-th-head"><small>${S.mode === 'vali' && ed ? 'Klõpsa värvil = pintsel' : 'Klõpsa värvil = andmed'}</small>${ed ? '<button type="button" id="t_thm" title="Lisa, muuda või eemalda tehnikat">⚙ Halda tehnikat</button>' : ''}</div>
      ${D.tehnika.map(t => `<button class="lgb${(S.mode === 'vali' ? S.brush === t.id : S.thFilter === t.id) ? ' on' : ''}" data-th="${t.id}"${t.kirjeldus ? ` title="${E(t.kirjeldus)}"` : ''}><span class="cw" style="background:${E(t.varv)}"></span><b>${E(t.nimi)}</b><span>${cnt(t)}</span>${thWho(t) ? `<small class="lgw">${thWho(t)}</small>` : ''}</button>`).join('')}
      ${noTh ? `<div class="lgb" style="cursor:default"><span class="cw" style="background:#9ca3af"></span>Tehnika määramata<span>${noTh}</span></div>` : ''}
      ${S.thFilter ? '<button id="t_thall">Näita kõiki tehnikaid</button>' : ''}
    </details>${signsHtml()}`;
    el('t_pan').innerHTML = editorHtml();
    bindSide(); bindSigns(); myCard(); exportMenu(); adminMenu(); saveView();
    if (focusId) el(focusId)?.focus();
    else if (areaId) [...el('t_chips').querySelectorAll('[data-pc]')].find(button => button.dataset.pc === areaId)?.focus();
  }
  // Otsitud tänav: kaart suumib sinna, tänav on esile tõstetud ja ühe klõpsuga saab selle värvida
  const foundHtml = () => !S.found ? '' : `<div class="box found"><b>${E(S.found.name)}</b> <small>${fmtM(S.found.m)}</small>
        <div class="seg"><button type="button" data-fp="auto" title="Leiab nimekirjast sobiva objekti ja värvib selle nimekirja tehnikaga">✨ Nimekirjast</button>${D.tehnika.map(t => `<button type="button" data-fp="${t.id}"><span class="cw" style="background:${E(t.varv)}"></span>${E(t.nimi)}</button>`).join('')}<button type="button" data-fp="">Tühista</button></div></div>`;
  async function focusStreet(name) {
    if (!canEdit()) return;
    if (S.mode !== 'vali') await setMode('vali');
    const ways = S.teed && S.teed.byName.get(name);
    if (!ways || !map) { X.toast('Tänavat ei leitud'); return; }
    const w = ways[0], g = collect(w); S.found = { name, w, m: g.m };
    selLayer.clearLayers(); for (const x of g.ways) L.polyline(x.g, { color: '#0ea5e9', weight: 16, opacity: .4, lineCap: 'round', interactive: false }).addTo(selLayer);
    map.fitBounds(L.latLngBounds(g.ways.flatMap(x => x.g)), { maxZoom: 18, padding: [50, 50] });
    el('t_pan').innerHTML = editorHtml(); bindSide();
  }
  let stTimer = 0;
  async function stSearch() {
    const inp = el('t_st'), out = el('t_str'); if (!inp || !out) return;
    const q = inp.value.trim();
    if (q.length < 2) { out.innerHTML = ''; return; }
    if (!S.teed) {
      out.innerHTML = '<p class="muted">Laen tänavaid…</p>';
      try { await loadTeed(); } catch (e) { if (el('t_str')) el('t_str').innerHTML = `<p class="muted">${E(e.message)}</p>`; return; }
      if (!el('t_st') || el('t_st').value.trim() !== q) return;
      if (!S.teed) { el('t_str').innerHTML = '<p class="muted">Tänavaid ei saanud laadida</p>'; return; }
    }
    const ql = q.toLowerCase(), k = norm(q);
    const res = [...S.teed.byName.entries()].filter(([n]) => n.toLowerCase().includes(ql) || (k && norm(n).includes(k)))
      .map(([n, ws]) => ({ n, m: Math.round(ws.reduce((x, w) => x + lenM(w.g), 0)), st: n.toLowerCase().startsWith(ql) ? 0 : 1 }))
      .sort((x, y) => x.st - y.st || x.n.length - y.n.length || x.n.localeCompare(y.n, 'et')).slice(0, 8);
    out.innerHTML = res.length ? res.map((r, i) => `<button type="button" class="st_r" data-i="${i}">${E(r.n)} <small>${fmtM(r.m)}</small></button>`).join('') : '<p class="muted">Tänavat ei leitud</p>';
    out.querySelectorAll('.st_r').forEach(b => b.onclick = () => { const n = res[+b.dataset.i].n; out.innerHTML = ''; inp.value = n; focusStreet(n); });
  }
  function editorHtml() {
    if (!canEdit()) return D.roll.juht ? '<p class="muted">Sa näed ainult oma auto lõike. Märgi tehtud töö linnukesega.</p>' : '';
    const a = curArea(); if (!a) return '<div class="box">Vali kaardil töötamiseks kõigepealt piirkond.</div>';
    const modes = `<div class="seg"><span style="font-size:12px;color:var(--mut)">Režiim:</span><button data-m="vaata" class="${S.mode === 'vaata' ? 'on' : ''}">Vaata</button><button data-m="vali" class="${S.mode === 'vali' ? 'on' : ''}">Vali tänav</button><button data-m="joonista" class="${S.mode === 'joonista' ? 'on' : ''}">Joonista</button></div>`;
    let box = '';
    if (S.mode === 'vali') {
      box = !S.teed ? '<div class="box">Laen tänavaid…</div>' : `${foundHtml()}<div class="box brush"><b>Pintsel</b> <small>– klõpsa tänaval, see värvub kohe</small>
        <div class="seg"><button data-br="auto" class="${S.brush === 'auto' ? 'on' : ''}" title="Leiab tänavale vastava objekti nimekirjast ja värvib selle nimekirja tehnikaga">✨ Automaatselt nimekirjast</button>${D.tehnika.map(t => `<button data-br="${t.id}" class="${S.brush === t.id ? 'on' : ''}"><span class="cw" style="background:${E(t.varv)}"></span>${E(t.nimi)}</button>`).join('')}</div>
        <label style="font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" id="t_sw" ${S.sidewalks ? 'checked' : ''} style="width:auto"> Kõnniteed ja kergliiklusteed tänavaga kaasa</label>
        <small class="muted">Shift + klõps: lisa / eemalda üksik teelõik ja täida vorm käsitsi.</small> <button type="button" id="t_thm2" class="lnk">Lisa / muuda tehnikat</button>
        <div class="seg brush-save"><span class="sv" role="status">✔ ${S.savedN ? `Salvestatud (${S.savedN} värvimist)` : 'Muudatused salvestuvad kohe'}</span></div>
        <div class="seg">${S.undo ? `<button id="t_undo">↶ Võta tagasi: ${E(S.undo.nimi)}</button>` : ''}<button id="t_fin" class="pri">Salvesta ja lõpeta</button></div></div>`;
    }
    if (S.sel || S.edit || (S.mode === 'joonista' && S.draw.length > 1)) {
      const e = S.edit, nm = e ? e.nimi : (S.sel ? S.sel.nimi : ''), tl = e ? e.toolaadId : defaultTool(), au = e ? e.autoId : (S.lastCar || '');
      box += `<div class="box"><b>${e ? 'Muuda lõiku' : 'Uus lõik'}</b>${S.sel ? `<div class="muted">${S.sel.ways.length} teelõiku, ~${S.sel.m} m.</div>` : ''}${e && !e.geom.length ? '<div class="note">Klõpsa kaardil tänaval, mis sellele objektile vastab.</div>' : ''}
        <label>Nimi</label><input id="e_n" value="${E(nm)}" maxlength="120"><label>Tööliik</label>${D.toolaadid.length ? '' : '<div class="note">Tööliike pole veel – lisa need menüüst Haldus → Tööliigid.</div>'}<select id="e_t">${D.toolaadid.map(t => `<option value="${t.id}"${t.id === tl ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>
        <label>Tehnika (värv kaardil)</label><select id="e_h"><option value="">– auto järgi –</option>${D.tehnika.map(t => `<option value="${t.id}"${t.id === (e ? e.tehnikaId : S.lastTh) ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>
        <label>Auto</label><select id="e_a"><option value="">– määramata –</option>${D.autod.map(c => `<option value="${c.id}"${c.id === au ? ' selected' : ''}>${E(carName(c))} ${E(c.liik)}</option>`).join('')}</select>
        <div class="row2"><div><label>Laius (m)</label><input id="e_w" type="number" step="0.01" min="0" value="${e ? e.laius || '' : ''}"></div><div><label>Märkus</label><input id="e_m" maxlength="300" value="${E(e ? e.markus : '')}"></div></div>
        <div class="seg"><button class="pri" id="e_s">Salvesta</button><button id="e_c">Tühista</button>${e ? '<button id="e_d" style="color:#9b1c1c">Kustuta</button>' : ''}</div></div>`;
    }
    if (S.mode === 'joonista') box = `<div class="box">Klõpsa kaardil punktid. <b>${S.draw.length}</b> punkti. <div class="seg"><button id="d_undo">Võta viimane tagasi</button><button id="d_clr">Tühjenda</button></div></div>` + box;
    return modes + box;
  }
  function bindSide() {
    if (el('t_sf')) el('t_sf').onsubmit = placeSearch;
    el('t_t').onchange = e => { S.toolaad = e.target.value; refreshMap(); side(); };
    if (el('t_vm')) el('t_vm').onchange = e => { S.varvi = e.target.value; refreshMap(); side(); };
    document.querySelectorAll('[data-mg]').forEach(b => b.onclick = () => ({ th: () => techDialog(), car: carsDialog, tl: typesDialog })[b.dataset.mg]());
    el('t_loc').onclick = () => map.locate({ setView: true, maxZoom: 17 });
    document.querySelectorAll('#t_work_area [data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
    document.querySelectorAll('#t_work_area [data-br]').forEach(b => b.onclick = () => { S.brush = b.dataset.br; el('t_pan').innerHTML = editorHtml(); bindSide(); });
    if (el('t_ap')) el('t_ap').onclick = () => autoPlace();
    if (el('t_sw')) el('t_sw').onchange = e => { S.sidewalks = e.target.checked; wayCache.clear(); };
    if (el('t_undo')) el('t_undo').onclick = undo;
    if (el('t_fin')) el('t_fin').onclick = async () => { const n = visible().filter(l => l.geom.length).length; await setMode('vaata'); X.toast(`Salvestatud – kaardil ${n} lõiku`); };
    document.querySelectorAll('#t_chips [data-pc]').forEach(b => b.onclick = () => { S.piirkond = b.dataset.pc; S.teed = null; S.kihid = null; S.sel = null; S.edit = null; wayCache.clear(); roadsLayer.clearLayers(); refreshMap(true); side(); applyLayers(); weather(); });
    document.querySelectorAll('#t_work_area [data-th]').forEach(b => b.onclick = () => {
      // Vali tänav: klõps tehnika värvil valib pintslivärvi (ei peida muid värvitud tänavaid)
      if (S.mode === 'vali' && canEdit()) { S.brush = b.dataset.th; el('t_pan').innerHTML = editorHtml(); bindSide(); side(); return; }
      thDialog(b.dataset.th);
    });
    if (el('t_thall')) el('t_thall').onclick = () => { S.thFilter = ''; refreshMap(); side(); };
    document.querySelectorAll('#t_list .li').forEach(r => r.onclick = e => { if (e.target.closest('.t_done, .li_c, .li_x, .li_p')) return; if (S.pickMode && canEdit()) { togglePick(r.dataset.l); return; } focusLoik(r.dataset.l); });
    document.querySelectorAll('#t_list .li').forEach(r => { r.onmouseenter = () => hlLoik(r.dataset.l, true, false); r.onmouseleave = () => hlLoik(r.dataset.l, false); });
    document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { S.warn = S.warn === b.dataset.w ? '' : b.dataset.w; side(); });
    if (el('t_st')) { el('t_st').oninput = () => { clearTimeout(stTimer); stTimer = setTimeout(stSearch, 180); }; el('t_st').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const f = document.querySelector('.st_r'); if (f) f.click(); } }; }
    document.querySelectorAll('[data-fp]').forEach(b => b.onclick = async () => {
      const f = S.found; if (!f) return; S.found = null; selLayer.clearLayers();
      if (!b.dataset.fp) { el('t_pan').innerHTML = editorHtml(); bindSide(); return; }
      S.brush = b.dataset.fp; await paint(f.w);
    });
    bindBulk();
    document.querySelectorAll('.li_c').forEach(b => b.onclick = e => { e.stopPropagation(); colorMenu(b, D.loigud.find(x => x.id === b.dataset.lc)); });
    document.querySelectorAll('.li_x').forEach(b => b.onclick = e => { e.stopPropagation(); delLoik(D.loigud.find(x => x.id === b.dataset.lx)); });
    if (el('t_q')) el('t_q').oninput = e => { const q = e.target.value.trim().toLowerCase(); document.querySelectorAll('#t_list .li').forEach(r => { r.hidden = !!q && !r.dataset.s.includes(q); }); };
    if (el('t_csv')) el('t_csv').onclick = csvExport;
    document.querySelectorAll('.t_done').forEach(c => c.onchange = async () => { try { await J('tehtud/' + c.dataset.l, { tehtud: c.checked }); await reload(); } catch (er) { X.toast(er.message); c.checked = !c.checked; } });
    if (el('t_np')) el('t_np').onclick = areaDialog;
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('t_car')) el('t_car').onclick = carsDialog;
    if (el('t_tl')) el('t_tl').onclick = typesDialog;
    if (el('t_thm')) el('t_thm').onclick = () => techDialog();
    if (el('t_thm2')) el('t_thm2').onclick = () => techDialog();
    if (el('t_hist')) el('t_hist').onclick = histDialog;
    if (el('e_s')) el('e_s').onclick = saveLoik;
    if (el('e_c')) el('e_c').onclick = () => { S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); side(); };
    if (el('e_d')) el('e_d').onclick = async () => { if (!confirm('Kustutad lõigu?')) return; try { await J('loik/' + S.edit.id, undefined, 'DELETE'); S.edit = null; await reload(); } catch (er) { X.toast(er.message); } };
    if (el('d_undo')) el('d_undo').onclick = () => { S.draw.pop(); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('d_clr')) el('d_clr').onclick = () => { S.draw = []; drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
  }
  async function reload() {
    const generation = viewGeneration, data = await J('andmed');
    if (!map || generation !== viewGeneration) return;
    D = data; refreshMap(); drawSigns(); side();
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
  function mapDialog() {
    const cur = D.kaart || { taust: 'maaamet' }, bases = D.taustad;
    const m = modal(`<h2>Kaardi seaded</h2><label>Vaikimisi taustakaart (kõigile, ka avalikule kaardile)</label><select id="k_t">${bases.map(t => `<option value="${t.id}"${t.id === cur.taust ? ' selected' : ''}>${E(t.nimi)}${t.g === 'voti' ? ' · vajab võtit' : ''}</option>`).join('')}</select>
      <div id="k_o" style="display:none"><label>Oma kaardiserveri URL (peab sisaldama {z}/{x}/{y})</label><input id="k_u" value="${E(cur.url || '')}" placeholder="https://…/{z}/{x}/{y}.png"></div>
      <h3>API võtmed</h3><p class="muted" style="font-size:.85em">Üks võti kehtib kõigile sama teenuse kaartidele. Võti salvestatakse serveris ja seadetes näidatakse seda maskeeritult. Kaardiplaatide laadimiseks vajab võtit ka brauser, seega piira see teenusepakkuja juures oma aadressiga. Maa-ameti, CARTO ja Esri kaardid ei vaja võtit.</p>
      ${D.votmed.map(v => `<div class="vm"><label>${E(v.nimi)} <a href="${E(v.reg)}" target="_blank" rel="noopener">hangi võti ↗</a></label><input data-vk="${v.id}" type="password" autocomplete="off" value="${E(v.voti)}" placeholder="kleebi võti siia"><small class="muted">${E(v.info)}</small></div>`).join('')}
      <div class="seg"><button class="pri" id="k_s">Salvesta</button></div>`);
    const upd = () => { el('k_o').style.display = bases.find(x => x.id === el('k_t').value).oma ? '' : 'none'; };
    el('k_t').onchange = upd; upd();
    el('k_s').onclick = async () => { try { const votmed = {}; m.querySelectorAll('[data-vk]').forEach(i => { votmed[i.dataset.vk] = i.value; }); await J('kaardiseaded', { taust: el('k_t').value, url: el('k_u').value, votmed }); try { localStorage.removeItem('rpe_taust'); } catch (e) { /* */ } m.remove(); X.toast('Kaart salvestatud – laen uuesti'); await view(X); } catch (er) { X.toast(er.message); } };
  }
  function initMap() {
    map = L.map('tmap', { zoomControl: true, preferCanvas: true, renderer: L.canvas({ tolerance: matchMedia('(pointer: coarse)').matches ? 14 : 7 }) }).setView([58.7, 25.3], 7);
    map.attributionControl.addAttribution('Teed: Maa- ja Ruumiamet (ETAK, CC BY 4.0) · kõnniteed ja kihid © OpenStreetMap');
    for (const [pane, z] of [['map-background', 200], ['map-cadastre', 340], ['map-areas', 360], ['map-roads', 375], ['map-crossings', 390], ['map-names', 550], ['map-points', 600]]) {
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
    map.on('zoomend', () => { drawSigns(); refreshMap(); if (S.mode !== 'vali') restyleRoads(); drawNames(); drawFeat(); drawZebra(); mapLayerHints(); });
    map.on('moveend', () => { drawNames(); drawSegLabels(); });
    map.on('click', e => { if (S.place && canEdit()) { addSign(e.latlng); return; } if (S.mode === 'joonista' && canEdit()) { S.draw.push([e.latlng.lat, e.latlng.lng]); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); } });
    map.on('locationerror', () => X.toast('Asukohta ei saa määrata'));
    mkCatalog().then(() => { if (map) { drawSigns(); side(); } }).catch(() => {});
    if (!window.__mkEsc) { window.__mkEsc = true; document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.place) endPlace(); }); }
  }
  function popupHtml(l) {
    const th = thOf(l), c = carOf(l.autoId);
    return `<div class="pk"><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b>${th ? `<span class="cw" style="background:${E(th.varv)};display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:4px;vertical-align:-1px"></span>${E(th.nimi)}<br>` : ''}
      ${l.markus ? E(l.markus) + '<br>' : ''}Laius: ${l.laius ? String(l.laius).replace('.', ',') + ' m' : '–'} · Pikkus: ${l.pikkus ? l.pikkus + ' m' : '–'}<br>Auto: ${E(carName(c))}${c && c.liik ? ' (' + E(c.liik) + ')' : ''}<br>${th && thWho(th) ? thWho(th) + '<br>' : ''}${c && c.kasutajad && c.kasutajad.length ? 'Töötaja: ' + c.kasutajad.map(id => { const u = (D.kasutajad || []).find(x => x.id === id); return E(u ? u.nimi : '') }).filter(Boolean).join(', ') + '<br>' : ''}Staatus: ${l.staatus === 'tehtud' ? 'tehtud' + (l.tehtud ? ' (' + E(l.tehtud.kes) + ', ' + fmtT(l.tehtud.t) + ')' : '') : 'ootel'}
      <div style="margin-top:6px;display:flex;gap:6px">${(canEdit() || D.roll.juht) ? `<button data-pa="done">${l.staatus === 'tehtud' ? 'Eemalda tehtud' : 'Märgi tehtuks ✓'}</button>` : ''}${canEdit() ? '<button data-pa="edit">Muuda</button><button data-pa="del" class="dang" title="Kustuta lõik">Kustuta</button>' : ''}</div>${canEdit() ? `<div class="pk_th" aria-label="Muuda värvi">${D.tehnika.map(t => `<button type="button" data-pt="${t.id}" title="${E(t.nimi)}" style="background:${E(t.varv)}"${t.id === l.tehnikaId ? ' class="on"' : ''}></button>`).join('')}</div>` : ''}</div>`;
  }
  function openPopup(l, latlng) {
    const p = L.popup({ maxWidth: 330 }).setLatLng(latlng).setContent(popupHtml(l)).openOn(map);
    const root2 = p.getElement(); if (!root2) return;
    root2.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { map.closePopup(); if (b.dataset.pt !== (l.tehnikaId || '')) setTh(l, b.dataset.pt); });
    root2.querySelectorAll('[data-pa]').forEach(b => b.onclick = async () => {
      if (b.dataset.pa === 'edit') { map.closePopup(); S.edit = l; S.sel = null; side(); return; }
      if (b.dataset.pa === 'del') { delLoik(l); return; }
      try { await J('tehtud/' + l.id, { tehtud: l.staatus !== 'tehtud' }); map.closePopup(); await reload(); } catch (er) { X.toast(er.message); }
    });
  }
  // Lõigu joone paksus sõltub suumist; tehtud lõik on õhem (värv = mõõde, joone kuju = staatus)
  const segW = () => Math.max(3, Math.min(9, (map ? map.getZoom() : 14) - 8)) + (D && D.roll.juht ? 2 : 0);
  function hlLoik(id, on, scroll) {
    const e = S.segPl.get(id);
    if (e) { e.setStyle(on ? { weight: e._base.weight + 3, opacity: 1 } : e._base); if (on) e.bringToFront(); }
    const r = document.querySelector(`#t_list .li[data-l="${id}"]`); if (r) { r.classList.toggle('hl', on); if (on && scroll) r.scrollIntoView({ block: 'nearest' }); }
  }
  function drawSegLabels() {
    if (!segLbl) return; segLbl.clearLayers();
    if (!map || S.mode === 'vali' || !S.lay.tood || map.getZoom() < 16) return;
    const bnd = map.getBounds(), seen = new Set(); let n = 0;
    for (const l of visible()) {
      if (!l.geom.length) continue;
      const gg = l.geom.reduce((a, g) => g.length > a.length ? g : a, l.geom[0]), p = gg[Math.floor(gg.length / 2)];
      if (!bnd.contains(p)) continue;
      const pt = map.latLngToContainerPoint(p), k = Math.round(pt.x / 34) + ':' + Math.round(pt.y / 20);
      if (seen.has(k) || ++n > 150) continue; seen.add(k);
      L.marker(p, { pane: 'map-names', interactive: false, keyboard: false, icon: L.divIcon({ className: 'seg-lbl', html: `<b style="--c:${E(colorOf(l))}">${E(l.nr || l.jrk)}</b>`, iconSize: [0, 0] }) }).addTo(segLbl);
    }
  }
  function refreshMap(fit) {
    if (!map) return;
    const a = curArea(); if (a && fit) map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
    totals(); segLayer.clearLayers(); S.segPl = new Map(); const vali = S.mode === 'vali', w0 = segW();
    // „Tööjaotus“ kiht (päise rippmenüüs): värvitud lõigud; tänava valimisel on need alati nähtaval
    const list = (S.lay.tood || vali) ? visible().filter(x => x.geom.length) : [], wOf = l => l.staatus === 'tehtud' ? Math.max(2.5, w0 * .6) : w0;
    for (const l of list) { const sel = S.pick.has(l.id); L.polyline(l.geom, { color: sel ? '#0ea5e9' : '#fff', weight: wOf(l) + (sel ? 7 : 3), opacity: sel ? .9 : .85, lineCap: 'round', interactive: false }).addTo(segLayer); }
    for (const l of list) {
      const done = l.staatus === 'tehtud', w = wOf(l), o = done ? 0.6 : 0.95;
      const pl = L.polyline(l.geom, { color: colorOf(l), weight: w, opacity: o, lineCap: 'round', interactive: !vali }).addTo(segLayer);
      pl._base = { weight: w, opacity: o }; S.segPl.set(l.id, pl);
      if (done) L.polyline(l.geom, { color: '#fff', weight: Math.max(1, w * .3), opacity: .95, dashArray: '1 5', lineCap: 'round', interactive: false }).addTo(segLayer);
      if (!vali) {
        pl.bindTooltip(`${l.nr || l.jrk}. ${l.nimi}${(thOf(l) ? ' · ' + thOf(l).nimi : '')}${done ? ' ✔' : ''}`, { sticky: true });
        pl.on('click', ev => { L.DomEvent.stopPropagation(ev); if (S.pickMode && canEdit()) { togglePick(l.id); return; } openPopup(l, ev.latlng); });
        pl.on('mouseover', () => hlLoik(l.id, true, true)); pl.on('mouseout', () => hlLoik(l.id, false));
      }
    }
    drawSegLabels(); selLayer.eachLayer(x => x.bringToFront && x.bringToFront());
    const lb = el('t_leg'); if (lb && !lb.hidden) legend(true, true);
  }
  async function focusLoik(id) {
    const l = D.loigud.find(x => x.id === id), viewMap = map;
    if (!l || !viewMap) return;
    if (!l.geom.length) {
      if (!canEdit()) return;
      await setMode('vali');
      if (map !== viewMap || S.piirkond !== l.piirkondId || S.mode !== 'vali') return;
      S.edit = l; el('t_pan').innerHTML = editorHtml(); bindSide();
      if (S.teed?.teed.length) X.toast('Klõpsa kaardil tänaval, mis sellele objektile vastab');
      return;
    }
    const bounds = L.polyline(l.geom).getBounds();
    viewMap.fitBounds(bounds.pad(.4));
    setTimeout(() => { if (map === viewMap && S.piirkond === l.piirkondId) openPopup(l, bounds.getCenter()); }, 250);
  }
  async function loadTeed(refresh) {
    const before = S.teed;
    const warning = await loadLayer('teed', 'teed', refresh, indexTeed);
    if (S.teed && S.teed !== before) wayCache.clear();
    return warning;
  }
  // Nimekirja objektid paigutatakse kaardile automaatselt: tänav leitakse nime järgi (koos lähedal kulgevate kõnni- ja kergliiklusteedega),
  // värv tuleb objekti tehnikast. Leidmata jäänud (nt „Tervisekeskus“) jäävad märgiga ⚠ käsitsi paigutamiseks.
  async function autoPlace(quiet) {
    if (!canEdit() || !S.piirkond) return;
    const todo = D.loigud.filter(l => l.piirkondId === S.piirkond && !l.geom.length); if (!todo.length) { if (!quiet) X.toast('Kõik objektid on juba kaardil'); return; }
    X.toast('Paigutan objekte kaardile…');
    try { if (!S.teed) await loadTeed(); } catch (e) { X.toast(e.message); return; }
    if (!S.teed) { X.toast('Tänavaid ei saanud laadida – proovi hiljem uuesti'); return; }
    const keys = new Map(); for (const n of S.teed.byName.keys()) { const k = norm(n); if (k) (keys.get(k) || keys.set(k, []).get(k)).push(n); }
    const find = nimi => {
      const k = norm(nimi); if (!k) return null;
      if (keys.has(k)) return keys.get(k)[0];
      const pre = [...keys.keys()].filter(x => x.startsWith(k + ' ') || k.startsWith(x + ' ')); return pre.length === 1 ? keys.get(pre[0])[0] : null;
    };
    let ok = 0, miss = 0;
    for (const l of todo) {
      const n = find(l.nimi); if (!n) { miss++; continue; }
      const ways = S.teed.byName.get(n).slice(); for (const e of nearFoot(ways)) if (!ways.includes(e)) ways.push(e);
      try { await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: ways.map(x => x.g).slice(0, 380) }); ok++; } catch (e) { miss++; }
    }
    await reload(); if (map) refreshMap();
    X.toast(`Kaardile paigutatud ${ok} objekti${miss ? `, ${miss} jäi käsitsi paigutada (⚠)` : ''}`);
  }
  async function setMode(m) {
    if (m === 'vali' && S.mode !== 'vali') S.savedN = 0;
    S.mode = m; S.found = null; S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); roadsLayer.clearLayers(); S.layers = new Map();
    refreshMap(); side();
    await applyLayers();
    if (map && S.mode === m) refreshMap();
  }
  // Magistraalid, kohalikud tänavad ja kõrvalteed saavad eri kaaluga joone.
  const majorRoad = h => /^(motorway|trunk|primary|secondary)(?:_link)?$/.test(h);
  const localRoad = h => /^(tertiary|residential|unclassified|living_street)$/.test(h);
  function roadStyle(w) {
    const foot = SIDEW.has(w.h), z = map ? map.getZoom() : 14;
    if (S.mode === 'vali') return { color: foot ? '#e5c25c' : '#f5f8fc', weight: foot ? 3 : 4, opacity: .86 };
    if (foot) return { color: layerColors.kõnni, weight: z >= 17 ? 2 : 1.5, opacity: .86, dashArray: '4 3' };
    const rank = majorRoad(w.h) ? 2 : localRoad(w.h) ? 1 : 0;
    const scale = Math.max(0, Math.min(4, z - 13));
    return { color: layerColors.sõidu, weight: 1.4 + rank * .62 + scale * (.48 + rank * .1), opacity: .64 + rank * .09 };
  }
  // Kuvame pikemaid tänavanimesid kõigepealt ning jätame kattuvad sildid välja.
  function drawNames() {
    if (!nameLayer) return;
    nameLayer.clearLayers();
    if (!map || !S.teed || map.getZoom() < 15 || !(S.lay.sõidu || S.mode === 'vali')) return;
    const bounds = map.getBounds(), byName = new Map(), screen = map.getSize();
    const viewport = L.bounds([12, 12], [screen.x - 12, screen.y - 12]);
    const font = map.getZoom() >= 17 ? 12 : 11, placed = [];
    for (const w of S.teed.teed) {
      if (!w.n || SIDEW.has(w.h) || w.k === 'crossing' || !bounds.intersects(L.latLngBounds(w.g))) continue;
      let start = map.latLngToContainerPoint(w.g[0]);
      for (let i = 1; i < w.g.length; i++) {
        const end = map.latLngToContainerPoint(w.g[i]);
        const segment = L.LineUtil.clipSegment(start, end, viewport);
        start = end;
        if (!segment) continue;
        const len = segment[0].distanceTo(segment[1]);
        const old = byName.get(w.n);
        if (len >= Math.max(28, w.n.length * font * .45) && (!old || old.len < len)) byName.set(w.n, { w, len, segment });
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
    roadsLayer.clearLayers(); S.layers = new Map(); const vali = S.mode === 'vali', anyL = S.lay.sõidu || S.lay.kõnni || S.lay.ülek; if ((!vali && !anyL) || !S.teed) return;
    for (const w of S.teed.teed) {
      if (!vali) { const foot = SIDEW.has(w.h), cr = w.k === 'crossing'; if (cr || (foot ? !S.lay.kõnni : !S.lay.sõidu)) continue; }
      const pl = L.polyline(w.g, { ...roadStyle(w), pane: vali ? 'overlayPane' : 'map-roads', lineCap: 'round' }).addTo(roadsLayer);
      S.layers.set(w.i, pl); pl._w = w;
      pl.bindTooltip(E(w.n || ({ footway: 'Jalgtee või kõnnitee', cycleway: 'Kergliiklustee', path: 'Rada', pedestrian: 'Jalakäijate tee', steps: 'Trepp' }[w.h] || w.h)), { sticky: true });
      if (vali) { pl.on('mouseover', () => preview(w)); pl.on('mouseout', clearPreview); }
      if (vali) pl.on('click', ev => { L.DomEvent.stopPropagation(ev); clearPreview(); onWayClick(w, ev.originalEvent.shiftKey || ev.originalEvent.ctrlKey || ev.originalEvent.metaKey); });
    }
    drawNames();
  }
  function previewColor(g) {
    if (S.brush !== 'auto') return (D.tehnika.find(t => t.id === S.brush) || {}).varv || '#0ea5e9';
    const c = candidates(g.nimi); const l = c.ex.length === 1 ? c.ex[0] : null; return l && thOf(l) ? thOf(l).varv : '#0ea5e9';
  }
  function preview(w) {
    clearPreview(); if (!canEdit() || !S.teed) return; const g = collect(w), c = previewColor(g);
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
    return paint(w);
  }
  // Teelõigu võti (otspunktid + punktide arv): leiab, kas tänav on juba mõne lõigu osa
  const wk = g => g.length + ':' + g[0].map(v => v.toFixed(5)).join(',') + ':' + g[g.length - 1].map(v => v.toFixed(5)).join(',');
  const ownerOf = g => { const ks = new Set(g.ways.map(x => wk(x.g))); return D.loigud.find(l => l.piirkondId === S.piirkond && l.geom.some(gg => gg.length > 1 && ks.has(wk(gg)))); };
  const nimetu = () => { const base = 'Nimetu teelõik', used = new Set(D.loigud.filter(l => l.piirkondId === S.piirkond).map(l => l.nimi)); if (!used.has(base)) return base; let n = 2; while (used.has(`${base} ${n}`)) n++; return `${base} ${n}`; };
  async function paint(w) {
    const g = collect(w), nm = g.nimi || nimetu(), th = S.brush === 'auto' ? null : S.brush;
    if (S.edit && !S.edit.geom.length) return attach(S.edit, g, th);
    // tänav on juba värvitud: uus klõps vahetab ainult värvi, joont ei muuda ega kirjuta teist lõiku üle
    const own = ownerOf(g);
    if (own) {
      if (!th || own.tehnikaId === th) { X.toast(`${own.nimi} on juba kaardil${th ? ' selle värviga' : ''}`); return; }
      return attach(own, { ways: own.geom.map(gg => ({ g: gg })), m: own.pikkus || 0 }, th);
    }
    // nimeta teelõigud ei kuulu ühegi nimekirja objekti alla – igaüks on eraldi lõik
    const c = g.nimi ? candidates(nm) : { ex: [], pre: [] }, list = c.ex.length ? c.ex : c.pre;
    if (c.ex.length === 1) return attach(c.ex[0], g, th);
    if (list.length) { const l = await chooser(nm, list, !!th); if (l === 'uus') return create(g, nm, th); if (l) return attach(l, g, th); return; }
    if (!th) { S.sel = { nimi: nm, ways: g.ways, m: g.m }; showSel(); el('t_pan').innerHTML = editorHtml(); bindSide(); X.toast(g.nimi ? `Nimekirjas pole „${nm}“. Vali pintsliks tehnika (värv) või täida vorm.` : 'Nimeta teelõik. Vali pintsliks tehnika (värv) või täida vorm.'); return; }
    return create(g, nm, th);
  }
  async function attach(l, g, th) {
    const prev = { geom: l.geom, tehnikaId: l.tehnikaId || '' };
    try {
      await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: th || l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: g.ways.map(x => x.g) });
      S.undo = { kind: 'attach', id: l.id, nimi: l.nimi, prev, l }; S.edit = null; S.savedN = (S.savedN || 0) + 1; await reload();
      const t = D.tehnika.find(x => x.id === (th || l.tehnikaId)); X.toast(`${l.nr ? l.nr + '. ' : ''}${l.nimi} → ${t ? t.nimi : 'tehnikata'} (${fmtM(g.m)})`);
    } catch (e) { X.toast(e.message); }
  }
  async function create(g, nm, th) {
    try { const r = await J('loik', { piirkondId: S.piirkond, toolaadId: defaultTool(), tehnikaId: th || '', nimi: nm, geom: g.ways.map(x => x.g) }); S.undo = { kind: 'create', id: r.loik.id, nimi: nm }; S.savedN = (S.savedN || 0) + 1; await reload(); X.toast(`${nm} lisatud (${fmtM(g.m)})`); } catch (e) { X.toast(e.message); }
  }
  // Päise rippmenüü „Import ja eksport“: töö kirjeldus, import, eksport, autod ja ajalugu
  function exportMenu() {
    const box = el('ax_p'); if (!box) return;
    const ed = canEdit(), a = curArea(), all = inArea(), kaik = ed || D.roll.kaik;
    const row = (id, t, d, tag = 'button', extra = '') => `<${tag} ${tag === 'a' ? `class="axr" href="${extra}"` : 'type="button" class="axr"'} id="${id}"><b>${t}</b><small>${d}</small></${tag}>`;
    box.innerHTML = `
      ${a && a.kirjeldus ? `<div class="axs"><h4>Töö kirjeldus</h4><p style="white-space:pre-wrap;font-size:.85em;margin:2px 0 4px">${E(a.kirjeldus)}</p></div>` : ''}
      ${ed && a ? `<div class="axs"><h4>Import</h4>${row('t_imp', 'Impordi nimekiri…', 'Tänavad failist (Excel, CSV või PDF) – nimed ja värvid')}${row('t_desc', 'Muuda töö kirjeldust', 'Märkus, mida näevad ka teised')}</div>` : ''}
      ${a && kaik ? `<div class="axs"><h4>Eksport</h4>${row('t_xlsx', 'Excel (värvidega)', 'Nimekiri, mida saab uuesti importida', 'a', `/api/too/excel?piirkond=${S.piirkond}${S.toolaad ? '&toolaad=' + S.toolaad : ''}`)}${row('t_pdf', 'PDF väljavõte', 'Prinditav ülevaade piirkonna lõikudest', 'a', `/api/too/pdf?piirkond=${S.piirkond}${S.toolaad ? '&toolaad=' + S.toolaad : ''}`)}${all.length ? row('t_csv2', 'CSV (Excel)', 'Kõik lõigud tabelina') : ''}</div>` : ''}`;
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('t_csv2')) el('t_csv2').onclick = csvExport;
  }
  // Päise rippmenüü „Haldus“: tööliigid, tehnika, autod, piirkonnad, ajalugu – kõik ühes kohas
  function adminMenu() {
    const box = el('mg_p'); if (!box) return;
    const row = (id, t, d) => `<button type="button" class="axr" id="${id}"><b>${t}</b><small>${d}</small></button>`;
    box.innerHTML = `<div class="axs"><h4>Seadista</h4>
      ${row('mg_tl', `Tööliigid (${D.toolaadid.length})`, 'Lisa, nimeta ümber, vali hooaeg, kustuta')}
      ${row('mg_th', `Tehnika ja värvid (${D.tehnika.length})`, 'Masinad / värvid, mida kaardil kasutatakse')}
      ${row('mg_car', `Autod (${D.autod.length})`, 'Autod, juhid ja nende tehnika')}
      ${row('mg_ar', `Piirkonnad (${D.piirkonnad.length})`, 'Ava, nimeta, kustuta')}</div>
      <div class="axs"><h4>Muudatused</h4>${row('mg_hist', 'Ajalugu', 'Kes ja mida on muutnud')}</div>`;
    el('mg_tl').onclick = typesDialog; el('mg_th').onclick = () => techDialog(); el('mg_car').onclick = () => carsDialog(); el('mg_ar').onclick = areaDialog; el('mg_hist').onclick = histDialog;
  }
  // ---------- liiklusmärgid (rpe.ee märgikoostaja kataloog) ----------
  const MK_URL = nr => '/api/too/margipilt/' + encodeURIComponent(nr) + '.svg';
  const areaSigns = () => (D && D.margid || []).filter(m => m.piirkondId === S.piirkond);
  const mkInfo = nr => S.mk && S.mk.margid.find(m => m.nr === nr);
  const mkUnit = i => i ? (i.kiirus ? 'km/h' : i.ühik) : '';
  async function mkCatalog() { if (!S.mk) S.mk = await J('margid'); return S.mk; }
  function drawSigns() {
    if (!mkLayer) return; mkLayer.clearLayers();
    if (!S.lay.margid || !map) return;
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
      <div class="seg" style="margin-top:6px"><button type="button" data-mk="save">Salvesta</button><button type="button" data-mk="del" class="dang">Kustuta</button></div><small class="muted">Märki saab lohistada.</small></div>`;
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
      <h3 style="margin:0 0 6px">Lisa liiklusmärk kaardile</h3><p class="muted" style="margin:0 0 8px">Märgid on rpe.ee märgikoostaja kataloogist (${cat.margid.length} märki). Vali märk, siis klõpsa kaardil.</p>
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
    return `<details class="map-work" id="t_signs"${open ? ' open' : ''}><summary>Liiklusmärgid <small>(${all.reduce((n, x) => n + (x.kogus || 1), 0)})</small></summary>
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
      <label>Tööliik<select id="b_tl"><option value="?">Vali…</option>${opt(D.toolaadid, t => `<option value="${t.id}">${E(t.nimi)}</option>`)}</select></label>
      <div class="seg"><button type="button" data-b="done">✔ Märgi tehtuks</button><button type="button" data-b="undone">Eemalda tehtud</button><button type="button" data-b="del" class="dang">Kustuta</button></div></div>` : '<small class="muted">Märgi lõigud nimekirjas või klõpsa neil kaardil.</small>'}
      ${S.bulkUndo ? `<div class="seg"><button type="button" data-b="undo">↶ Võta tagasi: ${E(S.bulkUndo.txt)}</button></div>` : ''}</div>`;
  }
  async function bulkApply(fields, txt) {
    const ids = [...S.pick]; if (!ids.length) return;
    const prev = ids.map(id => { const l = D.loigud.find(x => x.id === id); return l && { id, tehnikaId: l.tehnikaId || '', autoId: l.autoId || '', toolaadId: l.toolaadId, tehtud: l.staatus === 'tehtud' }; }).filter(Boolean);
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
    sel('b_th', v => ({ tehnikaId: v }), 'Tehnika muudetud'); sel('b_au', v => ({ autoId: v }), 'Auto muudetud'); sel('b_tl', v => ({ toolaadId: v }), 'Tööliik muudetud');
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
  // ---------- väljatöötaja kaart: järgmine lõik ja suur „TEHTUD“ nupp ----------
  function myCard() {
    const box = el('t_my'); if (!box) return;
    const all = D.roll.juht ? inArea().slice().sort((x, y) => x.jrk - y.jrk) : [];
    if (!all.length) { box.hidden = true; box.innerHTML = ''; return; }
    const pend = all.filter(l => l.staatus !== 'tehtud'), done = all.length - pend.length;
    S.myI = Math.max(0, Math.min(S.myI, pend.length - 1));
    const l = pend[S.myI], th = l && thOf(l), undo = S.myUndo && all.find(x => x.id === S.myUndo && x.staatus === 'tehtud');
    box.hidden = false;
    box.innerHTML = `<div class="my_h"><b>${done} / ${all.length} tehtud</b>${pend.length > 1 ? `<span class="my_nav"><button type="button" id="my_p" aria-label="Eelmine lõik">‹</button><span>${S.myI + 1} / ${pend.length}</span><button type="button" id="my_n" aria-label="Järgmine lõik">›</button></span>` : ''}</div>`
      + (l ? `<div class="my_b"><span class="cw" style="background:${E(colorOf(l))}"></span><div><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b><small>${E([th && th.nimi, l.pikkus ? fmtM(l.pikkus) : '', l.laius ? String(l.laius).replace('.', ',') + ' m lai' : ''].filter(Boolean).join(' · '))}</small>${l.markus ? `<small>${E(l.markus)}</small>` : ''}</div></div>
        <div class="my_a"><button type="button" id="my_f"${l.geom.length ? '' : ' disabled'}>Näita kaardil</button><button type="button" id="my_d" class="pri">✔ TEHTUD</button></div>` : '<div class="my_b"><b>✔ Kõik lõigud on tehtud</b></div>')
      + (undo ? `<div class="my_u">✔ ${E(undo.nimi)} märgitud tehtuks <button type="button" id="my_u">Võta tagasi</button></div>` : '');
    const go = () => { const x = pend[S.myI]; if (x && x.geom.length && map) { map.fitBounds(L.latLngBounds(x.geom.flat()), { maxZoom: 18, padding: [40, 40] }); hlLoik(x.id, true); setTimeout(() => hlLoik(x.id, false), 1800); } };
    if (el('my_p')) el('my_p').onclick = () => { S.myI = (S.myI - 1 + pend.length) % pend.length; myCard(); go(); };
    if (el('my_n')) el('my_n').onclick = () => { S.myI = (S.myI + 1) % pend.length; myCard(); go(); };
    if (el('my_f')) el('my_f').onclick = go;
    if (el('my_d')) el('my_d').onclick = async () => { el('my_d').disabled = true; try { await J('tehtud/' + l.id, { tehtud: true }); S.myUndo = l.id; await reload(); const nx = inArea().filter(x => x.staatus !== 'tehtud').sort((a, b) => a.jrk - b.jrk)[Math.min(S.myI, Math.max(0, pend.length - 2))]; if (nx && nx.geom.length && map) map.fitBounds(L.latLngBounds(nx.geom.flat()), { maxZoom: 18, padding: [40, 40] }); } catch (e) { X.toast(e.message); el('my_d') && (el('my_d').disabled = false); } };
    if (el('my_u')) el('my_u').onclick = async () => { try { await J('tehtud/' + S.myUndo, { tehtud: false }); S.myUndo = ''; await reload(); } catch (e) { X.toast(e.message); } };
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
    for (const l of visible().sort((x, y) => x.jrk - y.jrk)) { const t = thOf(l), c = carOf(l.autoId); rows.push([l.nr || l.jrk, l.nimi, t ? t.nimi : '', c ? carName(c) : '', (t && t.tootajad || []).map(id => ((D.kasutajad || []).find(u => u.id === id) || {}).nimi).filter(Boolean).join(', '), l.laius || '', l.pikkus || '', l.staatus === 'tehtud' ? 'tehtud' : 'ootel', l.markus || '']); }
    const blob = new Blob(['\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), u = URL.createObjectURL(blob), x = document.createElement('a');
    x.href = u; x.download = `loigud-${(a ? a.nimi : 'kaart').replace(/[^\p{L}\d]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  async function undo() {
    const u = S.undo; if (!u) return; S.undo = null;
    try {
      if (u.kind === 'create') await J('loik/' + u.id, undefined, 'DELETE');
      else await J('loik', { id: u.id, piirkondId: u.l.piirkondId, toolaadId: u.l.toolaadId, autoId: u.l.autoId, tehnikaId: u.prev.tehnikaId, nimi: u.l.nimi, laius: u.l.laius, markus: u.l.markus, geom: u.prev.geom });
      await reload(); X.toast('Tagasi võetud');
    } catch (e) { X.toast(e.message); }
  }
  function chooser(nm, list, allowNew) {
    return new Promise(res => {
      const m = modal(`<h2>Mis objektile „${E(nm)}“ vastab?</h2><p class="muted">Nimekirjas on mitu sobivat objekti. Vali õige.</p>${list.map(l => `<div class="li" data-id="${l.id}"><span class="cw" style="background:${E((thOf(l) || { varv: '#9ca3af' }).varv)}"></span><span style="flex:1"><b>${l.nr ? E(l.nr) + '. ' : ''}${E(l.nimi)}</b>${l.geom.length ? ' (juba kaardil)' : ''}<small>${E(l.markus)} · ${l.laius ? String(l.laius).replace('.', ',') + ' m' : ''}</small></span></div>`).join('')}${allowNew ? '<div class="seg"><button id="ch_new">Loo uus lõik selle tänava nimega</button></div>' : ''}`);
      let done = false; const fin = v => { if (!done) { done = true; m.remove(); res(v); } };
      m.querySelectorAll('[data-id]').forEach(r => r.onclick = () => fin(list.find(x => x.id === r.dataset.id)));
      if (el('ch_new')) el('ch_new').onclick = () => fin('uus');
      el('m_x').onclick = () => fin(null); m.onclick = e => { if (e.target === m) fin(null); };
    });
  }
  function showSel() { selLayer.clearLayers(); if (!S.sel) return; for (const w of S.sel.ways) L.polyline(w.g, { color: '#0ea5e9', weight: 8, opacity: 0.9, interactive: false }).addTo(selLayer); }
  function drawTemp() { drawLayer.clearLayers(); if (S.draw.length) { L.polyline(S.draw, { color: '#0ea5e9', weight: 5, dashArray: '6 6', interactive: false }).addTo(drawLayer); S.draw.forEach(p => L.circleMarker(p, { radius: 4, color: '#0ea5e9', interactive: false }).addTo(drawLayer)); } }

  async function saveLoik() {
    const e = S.edit; const body = { id: e ? e.id : undefined, piirkondId: S.piirkond, toolaadId: el('e_t').value, autoId: el('e_a').value, tehnikaId: el('e_h').value, nimi: el('e_n').value, laius: el('e_w').value, markus: el('e_m').value };
    if (!e) body.geom = S.mode === 'joonista' ? [S.draw] : S.sel.ways.map(w => w.g);
    else if (!e.geom.length) { if (!S.sel) return X.toast('Vali kaardilt tänav (klõps tänaval)'); body.geom = S.sel.ways.map(w => w.g); }
    try { await J('loik', body); S.lastCar = body.autoId; S.lastTh = body.tehnikaId; X.toast('Lõik salvestatud'); S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); await reload(); } catch (er) { X.toast(er.message); }
  }

  // ---------- tehnika andmed (klõps värvil) ----------
  function thDialog(id) {
    const t = D.tehnika.find(x => x.id === id); if (!t) return;
    const ls = inArea().filter(l => (thOf(l) || {}).id === id).sort((a, b) => a.jrk - b.jrk), placed = ls.filter(l => l.geom.length), tot = placed.reduce((s, l) => s + (l.pikkus || 0), 0);
    const m = modal(`<h2><span class="cw" style="background:${E(t.varv)};display:inline-block;width:16px;height:16px;border-radius:4px;vertical-align:-2px"></span> ${E(t.nimi)}</h2>
      ${t.kirjeldus ? `<p class="muted">${E(t.kirjeldus)}</p>` : ''}${thWho(t) ? `<p><b>${thWho(t)}</b></p>` : ''}<p>${ls.length} objekti${curArea() ? ' piirkonnas „' + E(curArea().nimi) + '“' : ''} · kaardil ${placed.length} (kokku ${fmtM(tot)}) · tehtud ${ls.filter(l => l.staatus === 'tehtud').length}</p>
      <div class="seg">${canEdit() ? '<button id="th_brush" class="pri">Värvi selle värviga (pintsel)</button>' : ''}<button id="th_filter">${S.thFilter === id ? 'Näita kõiki tehnikaid' : 'Näita kaardil ainult seda'}</button></div>
      <table class="tt"><tr><th>Nr</th><th>Kõnnitee / tänav</th><th>Märkus</th><th>Laius</th><th>Pikkus</th><th>Kaardil</th><th>Tehtud</th></tr>${ls.map(l => `<tr data-id="${l.id}" style="cursor:pointer"><td>${l.nr ? E(l.nr) : l.jrk}</td><td>${E(l.nimi)}</td><td>${E(l.markus)}</td><td>${l.laius ? String(l.laius).replace('.', ',') + ' m' : ''}</td><td>${l.pikkus ? l.pikkus + ' m' : ''}</td><td>${l.geom.length ? '✓' : '⚠'}</td><td>${l.staatus === 'tehtud' ? '✔' : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Selle tehnikaga objekte pole.</td></tr>'}</table>`);
    m.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => { m.remove(); focusLoik(r.dataset.id); });
    el('th_filter').onclick = () => { S.thFilter = S.thFilter === id ? '' : id; m.remove(); refreshMap(); side(); };
    if (el('th_brush')) el('th_brush').onclick = async () => { S.brush = id; m.remove(); await setMode('vali'); };
  }

  // ---------- dialoogid (paneel kaardi kohal) ----------
  function modal(html) {
    let m = el('t_modal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 't_modal'; m.style.cssText = 'position:fixed;inset:0;background:#0006;z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `<div style="background:#fff;border-radius:10px;max-width:640px;width:100%;max-height:88vh;overflow:auto;padding:18px"><div style="text-align:right"><button id="m_x" aria-label="Sulge">✕</button></div>${html}</div>`;
    document.body.appendChild(m); m.onclick = e => { if (e.target === m) m.remove(); }; el('m_x').onclick = () => m.remove(); return m;
  }
  // ---------- koha otsing kaardil → „Vali piirkonnaks“ ----------
  let candRect = null;
  function clearCand() { if (candRect && map) { map.removeLayer(candRect); } candRect = null; if (el('t_cand')) el('t_cand').innerHTML = ''; }
  async function placeSearch(e) {
    e.preventDefault(); const r0 = el('t_sr'); r0.innerHTML = '<p class="muted">Otsin…</p>';
    try {
      const r = await J('otsi?q=' + encodeURIComponent(el('t_sq').value)), seen = new Set(), res = r.tulemused.filter(t => { const k = t.nimi + t.liik; if (seen.has(k)) return false; seen.add(k); return true; });
      r0.innerHTML = res.map((t, i) => `<div class="li" data-i="${i}"><span style="flex:1"><b>${E(t.nimi)}</b> <small style="display:inline">${E(t.liik)}</small><small>${E(t.kirjeldus || '')}</small></span></div>`).join('') || '<p class="muted">Ei leidnud.</p>';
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
      try { const r = await J('piirkond', { id: ex ? ex.id : undefined, nimi: nm, bbox: bb, zoom: 14 }); S.piirkond = r.piirkond.id; S.teed = null; S.kihid = null; wayCache.clear(); clearCand(); await reload(); refreshMap(true); weather(); applyLayers(); X.toast(`Piirkond „${nm}“ valitud`); } catch (er) { X.toast(er.message); }
    };
  }

  function areaDialog() {
    const rows = D.piirkonnad.map(p => `<div class="ar" data-pid="${p.id}"><b>${E(p.nimi)}</b><span class="bt"><button class="sq go" data-act="go">Ava</button><button class="sq" data-act="ren">Nimeta</button><button class="sq" data-act="frame" title="Salvesta kaardi praegune kaader piirkonna raamiks">Kaader</button><button class="sq dn" data-act="del" title="Kustuta piirkond">✕</button></span></div>`).join('');
    const m = modal(`<style>#t_modal .ar{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid #d5d9de;border-left:4px solid #1b1d20;margin:5px 0;background:#fff}#t_modal .ar .bt{margin-left:auto;display:flex;gap:4px}#t_modal .sq{flex:none;border-radius:2px;padding:4px 10px;border:1px solid #1b1d20;background:#fff;color:#1b1d20;font-weight:600;cursor:pointer}#t_modal .sq.go,#t_modal .sq.add{background:#1b1d20;color:#fff}#t_modal .sq.dn{border-color:#c0392b;color:#c0392b}#t_modal .sq:hover{box-shadow:2px 2px 0 #faa21c}#t_modal .rs{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid #e3e6ea;margin:4px 0}#t_modal .rs small{color:#66707a;display:block}#t_modal .tg{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;padding:2px 6px;background:#faa21c22;border:1px solid #faa21c;min-width:58px;text-align:center}</style>
      <h2>Piirkonnad</h2>${rows || '<p class="muted">Piirkondi pole veel. Otsi allpool linn või vald ja lisa.</p>'}
      <h3>Lisa piirkond</h3><form id="a_f" class="seg" style="flex-wrap:nowrap"><input id="a_q" placeholder="Otsi linna, valda, alevit… (nt Keila, Viimsi)" autocomplete="off" style="flex:1"><button class="sq add" type="submit">Otsi</button></form>
      <div id="a_r"></div>
      <details style="margin-top:10px"><summary>Või kasuta kaardi praegust kaadrit</summary><div class="seg" style="flex-wrap:nowrap"><input id="a_n" placeholder="Piirkonna nimi" style="flex:1"><button class="sq" id="a_cur">Salvesta kaader</button></div></details>`);
    const save = async (nimi, bbox) => { try { const r = await J('piirkond', { nimi, bbox, zoom: 14 }); S.piirkond = r.piirkond.id; S.teed = null; m.remove(); await reload(); refreshMap(true); side(); } catch (er) { X.toast(er.message); } };
    m.querySelectorAll('[data-pid] button').forEach(b => b.onclick = async () => {
      const row = b.closest('[data-pid]'), p = D.piirkonnad.find(x => x.id === row.dataset.pid), act = b.dataset.act;
      try {
        if (act === 'go') { S.piirkond = p.id; S.teed = null; m.remove(); refreshMap(true); side(); return; }
        if (act === 'frame') { const bb = map.getBounds(); await J('piirkond', { id: p.id, nimi: p.nimi, bbox: [bb.getSouth(), bb.getWest(), bb.getNorth(), bb.getEast()], zoom: map.getZoom() }); S.teed = null; X.toast('Kaader salvestatud'); }
        if (act === 'ren') { const n = prompt('Piirkonna uus nimi:', p.nimi); if (!n) return; await J('piirkond', { id: p.id, nimi: n }); }
        if (act === 'del') { const n = D.loigud.filter(l => l.piirkondId === p.id).length; if (!confirm(`Kustutad piirkonna „${p.nimi}“${n ? ' koos ' + n + ' lõigu / objektiga' : ''}? Seda ei saa tagasi võtta.`)) return; await J('piirkond/' + p.id + '?koos=1', undefined, 'DELETE'); if (S.piirkond === p.id) S.piirkond = ''; }
        await reload(); if (!S.piirkond && D.piirkonnad[0]) S.piirkond = D.piirkonnad[0].id; refreshMap(true); side(); areaDialog();
      } catch (er) { X.toast(er.message); }
    });
    el('a_f').onsubmit = async e => {
      e.preventDefault(); el('a_r').innerHTML = '<p class="muted">Otsin…</p>';
      try {
        const r = await J('otsi?q=' + encodeURIComponent(el('a_q').value)), seen = new Set(), res = r.tulemused.filter(t => { const k = t.nimi + t.liik; if (seen.has(k)) return false; seen.add(k); return true; });
        el('a_r').innerHTML = res.map((t, i) => `<div class="rs"><span class="tg">${E(t.liik || 'Koht')}</span><span style="flex:1"><b>${E(t.nimi)}</b><small>${E(t.kirjeldus || '')}</small></span><button class="sq add" data-i="${i}">Lisa</button></div>`).join('') || '<p class="muted">Ei leidnud.</p>';
        el('a_r').querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const t = res[+b.dataset.i]; save(t.nimi, t.bbox); });
      } catch (er) { el('a_r').innerHTML = `<p class="muted">${E(er.message)}</p>`; }
    };
    el('a_cur').onclick = () => { if (!el('a_n').value.trim()) return X.toast('Sisesta piirkonna nimi'); const b = map.getBounds(); save(el('a_n').value, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]); };
    el('a_q').focus();
  }
  function importDialog() {
    const m = modal(`<h2>Impordi tänavad failist</h2>
      <p style="margin:0 0 10px"><a href="/api/too/impordi-naidis" download>⬇ Lae alla näidisfail (Excel)</a></p>
      <input type="file" id="i_f" accept=".xlsx,.xlsm,.csv,.txt,.pdf" aria-label="Fail" style="width:100%">
      <label for="i_l">Tööliik</label>${D.toolaadid.length ? `<select id="i_l">${D.toolaadid.map(t => `<option value="${t.id}"${/kergliiklus/.test(t.nimi) ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>` : '<input id="i_ln" placeholder="nt Kõnniteede talihooldus" maxlength="60">'}
      <div class="seg"><button class="pri" id="i_go">Impordi piirkonda „${E(curArea().nimi)}“</button></div>`);
    el('i_go').onclick = async () => {
      const f = el('i_f').files[0]; if (!f) return X.toast('Vali fail');
      if (f.size > 25e6) return X.toast('Fail on liiga suur (max 25 MB)');
      el('i_go').disabled = true;
      try {
        const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
        const p = await J('impordi-fail', { name: f.name, data });
        const r = await J('impordi', { piirkondId: S.piirkond, toolaadId: el('i_l') ? el('i_l').value : '', toolaadNimi: el('i_ln') ? el('i_ln').value : '', read: p.read, varvid: p.varvid });
        X.toast(`Imporditud ${r.lisatud}${r.vahele ? ', vahele jäetud ' + r.vahele : ''}${r.tehnika.length ? '; lisati tehnika: ' + r.tehnika.join(', ') : ''}`); m.remove(); await reload(); await autoPlace(true);
      } catch (er) { X.toast(er.message); el('i_go') && (el('i_go').disabled = false); }
    };
  }
  function descDialog() {
    const a = curArea(); const m = modal(`<h2>Töö kirjeldus – ${E(a.nimi)}</h2><textarea id="k_t" style="min-height:200px;width:100%;box-sizing:border-box" maxlength="1500">${E(a.kirjeldus || '')}</textarea><div class="seg"><button class="pri" id="k_s">Salvesta</button></div>`);
    el('k_s').onclick = async () => { try { await J('piirkond', { id: a.id, nimi: a.nimi, kirjeldus: el('k_t').value }); m.remove(); await reload(); } catch (er) { X.toast(er.message); } };
  }
  function carsDialog(editId) {
    const c = typeof editId === 'string' ? carOf(editId) : null;
    const m = modal(`<h2>Autod</h2>${D.autod.map(a => `<div class="li" data-id="${a.id}"><span class="cw" style="background:${E(a.varv)}"></span><span style="flex:1"><b>${E(a.nimi)}</b> ${E(a.number)} <small>${E(a.mark)} ${E(a.liik)}</small></span><button data-del="${a.id}">Kustuta</button></div>`).join('') || '<p class="muted">Autosid pole.</p>'}
      <h3>${c ? 'Muuda autot' : 'Lisa auto'}</h3><form id="c_f"><div class="row2"><div><label>Nimi *</label><input id="c_n" placeholder="Džiip, Hako, Avant" value="${E(c ? c.nimi : '')}"></div><div><label>Number</label><input id="c_nr" placeholder="123 ABC" value="${E(c ? c.number : '')}"></div><div><label>Mark</label><input id="c_m" value="${E(c ? c.mark : '')}"></div><div><label>Masina liik</label><input id="c_l" placeholder="traktor, väikelaadur…" value="${E(c ? c.liik : '')}"></div></div>
      <label>Tehnika</label><select id="c_h"><option value="">–</option>${D.tehnika.map(t => `<option value="${t.id}"${c && c.tehnikaId === t.id ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select><label>Värv kaardil (kui värvid auto järgi)</label><input type="color" id="c_c" value="${E(c ? c.varv : D.palett[D.autod.length % D.palett.length])}" style="width:80px;height:34px">
      <label>Juhid, kes seda autot näevad (kontod, kellel on õigus „Juht“)</label><div style="max-height:130px;overflow:auto;border:1px solid #e3e6ea;border-radius:6px;padding:4px">${D.kasutajad.map(u => `<label style="font-weight:400;display:flex;gap:6px"><input type="checkbox" class="c_u" value="${u.id}"${c && (c.kasutajad || []).includes(u.id) ? ' checked' : ''}> ${E(u.nimi)} <small>${E(u.email)}</small></label>`).join('')}</div>
      <div class="seg"><button class="pri">Salvesta auto</button></div></form>`);
    m.querySelectorAll('[data-id]').forEach(r => r.onclick = ev => { if (ev.target.dataset.del) return; carsDialog(r.dataset.id); });
    m.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Kustutad auto? Selle lõigud jäävad määramata.')) return; try { await J('auto/' + b.dataset.del, undefined, 'DELETE'); await reload(); carsDialog(); } catch (er) { X.toast(er.message); } });
    el('c_f').onsubmit = async e => { e.preventDefault(); try { await J('auto', { id: c ? c.id : undefined, nimi: el('c_n').value, number: el('c_nr').value, mark: el('c_m').value, liik: el('c_l').value, tehnikaId: el('c_h').value, varv: el('c_c').value, kasutajad: [...m.querySelectorAll('.c_u:checked')].map(x => x.value) }); await reload(); carsDialog(); } catch (er) { X.toast(er.message); } };
  }
  // Tehnika haldus: lisa, nimeta ümber, kirjelda (mis see on), vali kaardivärv, eemalda
  function techDialog(focusId) {
    const area = curArea(), all = D.loigud || [], inA = id => inArea().filter(l => (thOf(l) || {}).id === id);
    const stat = t => { const ls = inA(t.id), placed = ls.filter(l => l.geom.length); return { n: ls.length, m: placed.reduce((s, l) => s + (l.pikkus || 0), 0), kogu: all.filter(l => l.tehnikaId === t.id).length }; };
    const sw = (D.palett || ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569']);
    const row = (t, i) => { const st = t.id ? stat(t) : { n: 0, m: 0, kogu: 0 }; return `<fieldset class="th_row" data-id="${t.id || ''}"><legend class="sr">Tehnika ${i + 1}</legend>
      <div class="th_top"><input type="color" class="th_c" value="${E(t.varv)}" aria-label="Värv kaardil"><input class="th_n" value="${E(t.nimi)}" maxlength="60" placeholder="Nimi, nt Džiip" aria-label="Nimi"><button type="button" class="th_x" title="Eemalda see tehnika">Eemalda</button></div>
      <div class="th_sw" role="group" aria-label="Kiirvalik värvidest">${sw.map(c => `<button type="button" class="th_p" data-c="${E(c)}" style="background:${E(c)}" aria-label="Värv ${E(c)}"></button>`).join('')}</div>
      <input class="th_k" value="${E(t.kirjeldus || '')}" maxlength="200" placeholder="Mis see on? nt Džiip lumesahaga, kõnniteed ja parklad" aria-label="Kirjeldus">
      <div class="th_who"><b>Vastutavad töötajad</b><div class="th_chips" data-k="w">${(D.kasutajad || []).map(u => `<label><input type="checkbox" value="${E(u.id)}"${(t.tootajad || []).includes(u.id) ? ' checked' : ''}> ${E(u.nimi)}</label>`).join('') || '<small class="muted">Kasutajaid pole</small>'}</div>
      <b>Autod</b><div class="th_chips" data-k="a">${D.autod.map(c => `<label title="${E(c.liik || '')}"><input type="checkbox" value="${E(c.id)}"${c.tehnikaId === t.id && t.id ? ' checked' : ''}> ${E(c.nimi)} ${E(c.number || '')}</label>`).join('') || '<small class="muted">Autosid pole – lisa need „Autod…“ alt</small>'}</div></div>
      <small class="muted">${t.id ? `${st.n} objekti${area ? ' piirkonnas „' + E(area.nimi) + '“' : ''} · kaardil ${fmtM(st.m)}${st.kogu !== st.n ? ' · kokku kõigis piirkondades ' + st.kogu : ''}` : 'Uus tehnika – salvestamisel lisatakse'}</small></fieldset>`; };
    const m = modal(`<h2>Tehnika ja värvid</h2><p class="muted">Siin lisad, nimetad ümber ja eemaldad tehnikat. Värv ja kirjeldus kehtivad kaardil, legendis, pintslis ja avalikus kaardivaates.</p>
      <div id="th_list">${D.tehnika.map(row).join('')}</div>
      <div class="seg"><button type="button" id="th_add">+ Lisa tehnika</button><button type="button" class="pri" id="th_save">Salvesta</button></div><p id="th_msg" role="status" class="muted"></p>`);
    const list = el('th_list');
    const bind = f => {
      f.querySelectorAll('.th_p').forEach(b => b.onclick = () => { f.querySelector('.th_c').value = b.dataset.c; });
      f.querySelector('.th_x').onclick = async () => {
        const id = f.dataset.id; if (!id) { f.remove(); return; }
        const t = D.tehnika.find(x => x.id === id), st = stat(t); if (!confirm(`Eemaldad tehnika „${t.nimi}“?${st.kogu ? ` ${st.kogu} lõiku jääb tehnikata (värv hall), lõigud ise ei kustu.` : ''}`)) return;
        try { await J('tehnika/' + id, undefined, 'DELETE'); if (S.brush === id) S.brush = 'auto'; if (S.thFilter === id) S.thFilter = ''; await reload(); m.remove(); techDialog(); } catch (er) { X.toast(er.message); }
      };
    };
    list.querySelectorAll('.th_row').forEach(bind);
    el('th_add').onclick = () => { const used = new Set([...list.querySelectorAll('.th_c')].map(c => c.value)); const c = sw.find(x => !used.has(x)) || sw[0]; list.insertAdjacentHTML('beforeend', row({ id: '', nimi: '', varv: c, kirjeldus: '', tootajad: [] }, list.children.length)); const f = list.lastElementChild; bind(f); f.querySelector('.th_n').focus(); f.scrollIntoView({ block: 'nearest' }); };
    el('th_save').onclick = async () => {
      const msg = el('th_msg'); msg.textContent = '';
      try {
        for (const f of list.querySelectorAll('.th_row')) {
          const nimi = f.querySelector('.th_n').value.trim(), id = f.dataset.id, old = id && D.tehnika.find(x => x.id === id);
          if (!nimi) { if (id) throw new Error('Tehnika nimi ei tohi olla tühi'); continue; }
          const varv = f.querySelector('.th_c').value, kirjeldus = f.querySelector('.th_k').value;
          const tootajad = [...f.querySelectorAll('[data-k=w] input:checked')].map(c => c.value), autod = [...f.querySelectorAll('[data-k=a] input:checked')].map(c => c.value);
          const same = (x, y) => x.length === y.length && x.every(v => y.includes(v));
          if (old && old.nimi === nimi && old.varv === varv && (old.kirjeldus || '') === kirjeldus && same(old.tootajad || [], tootajad) && same(D.autod.filter(c => c.tehnikaId === id).map(c => c.id), autod)) continue;
          await J('tehnika', { id: id || undefined, nimi, varv, kirjeldus, tootajad, autod });
        }
        await reload(); m.remove(); X.toast('Tehnika salvestatud');
      } catch (er) { msg.textContent = er.message; }
    };
    if (focusId) { const f = list.querySelector(`[data-id="${focusId}"] .th_n`); if (f) f.focus(); }
  }
  function typesDialog() {
    const hs = Object.entries(D.hooajad), hopt = cur => hs.map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${E(v)}</option>`).join('');
    const m = modal(`<h2>Tööliigid</h2><p class="muted" style="margin:0 0 8px">Tööliigid jagavad lõigud rühmadesse (nt „Kõnniteede talihooldus“). Muuda nime või hooaega ja vajuta Salvesta.</p>
      ${D.toolaadid.map(t => `<form class="li tl" data-id="${t.id}" style="cursor:default;gap:6px;flex-wrap:wrap"><input name="n" value="${E(t.nimi)}" maxlength="60" aria-label="Nimi" style="flex:1;min-width:160px"><select name="h" aria-label="Hooaeg">${hopt(t.hooaeg)}</select><button class="pri">Salvesta</button><button type="button" data-del="${t.id}">Kustuta</button></form>`).join('') || '<p class="muted">Tööliike pole veel. Lisa esimene allpool.</p>'}
      <h3>Lisa tööliik</h3><form id="t_f" class="row"><input id="t_n" placeholder="nt Kõnniteede talihooldus" style="flex:1" maxlength="60"><select id="t_h">${hopt('talv')}</select><button class="pri">Lisa</button></form>`);
    m.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Kustutad selle tööliigi?')) return; try { await J('toolaad/' + b.dataset.del, undefined, 'DELETE'); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } });
    m.querySelectorAll('form.tl').forEach(f => f.onsubmit = async e => { e.preventDefault(); try { await J('toolaad', { id: f.dataset.id, nimi: f.n.value, hooaeg: f.h.value }); X.toast('Salvestatud'); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } });
    el('t_f').onsubmit = async e => { e.preventDefault(); try { await J('toolaad', { nimi: el('t_n').value, hooaeg: el('t_h').value }); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } };
  }
  async function histDialog() {
    const r = await J('ajalugu'); modal(`<h2>Muudatuste ajalugu</h2>${r.ajalugu.map(h => `<div class="li" style="cursor:default"><span style="flex:1"><b>${E(h.tegevus)}</b> ${E(h.info)}<small>${E(h.kes)} · ${fmtT(h.t)}</small></span></div>`).join('') || '<p class="muted">Tühi.</p>'}`);
  }
  root.RPETOO = { view, destroy };
})(window);
