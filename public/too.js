// Tööportaal: tööjaotus kaardil (Leaflet). Planeerija valib tänava kaardil – tänav (koos kõnniteedega) värvub kohe tehnika värvi;
// nimekirja objektidele (nt Keila PDF) leitakse tänav nime järgi automaatselt. Vaataja näeb kogu kaarti, juht ainult oma auto lõike.
(function (root) {
  'use strict';
  let X = null, D = null, map = null, featLayer = null, roadsLayer = null, nameLayer = null, zebraLayer = null, segLayer = null, selLayer = null, drawLayer = null, baseLayers = null;
  const S = { piirkond: '', toolaad: '', varvi: 'tehnika', mode: 'vaata', sel: null, draw: [], teed: null, edit: null, lay: { sõidu: false, kõnni: false, pk_linn: false, pk_era: false, plats: false, buss: false, ülek: false, foor: false, asut: false, kataster: false }, taust: '', kihid: null, brush: 'auto', sidewalks: true, thFilter: '', undo: null, layers: new Map(), prev: [] };
  const wayCache = new Map();
  const E = s => X.esc(s);
  const el = id => document.getElementById(id);
  const LOG = [];
  const logAdd = (ok, txt) => { LOG.unshift({ t: new Date(), ok, txt }); if (LOG.length > 300) LOG.pop(); const b = document.getElementById('t_logb'); if (b) b.textContent = `⤓ logi (${LOG.length})`; };
  const logText = () => LOG.slice().reverse().map(x => `${x.t.toLocaleString('et-EE')}  ${x.ok ? 'OK ' : 'VIGA'}  ${x.txt}`).join('\n') || '(logi on tühi)';
  const logDownload = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([logText() + '\n'], { type: 'text/plain;charset=utf-8' })); a.download = 'kaardi-logi-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.txt'; document.body.appendChild(a); a.click(); a.remove(); };
  const J = async (p, body, method) => {
    const m = method || (body === undefined ? 'GET' : 'POST'), q = String(p).split('?')[0];
    try { const r = await X.api('too/' + p, m === 'GET' ? {} : { method: m, body: body === undefined ? {} : body }); if (m !== 'GET') logAdd(true, `${m} ${q} – korras`); return r; }
    catch (e) { logAdd(false, `${m} ${q} – ${e && e.message ? e.message : e}`); throw e; }
  };
  const fmtT = s => { const d = new Date(s); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const carOf = id => D.autod.find(a => a.id === id);
  const carName = a => a ? `${a.nimi}${a.number ? ' ' + a.number : ''}` : 'Määramata';
  const thOf = l => { const c = carOf(l.autoId); const id = l.tehnikaId || (c && c.tehnikaId); return D.tehnika.find(t => t.id === id); };
  const colorOf = l => S.varvi === 'staatus' ? (l.staatus === 'tehtud' ? '#16a34a' : '#dc2626') : S.varvi === 'tehnika' ? (thOf(l) || carOf(l.autoId) || { varv: '#9ca3af' }).varv : (carOf(l.autoId) ? carOf(l.autoId).varv : '#9ca3af');
  const canEdit = () => D && D.roll.muuda;
  const fmtM = m => m >= 1000 ? (m / 1000).toFixed(2).replace('.', ',') + ' km' : Math.round(m) + ' m';
  const css = `<style>
  .tw{display:grid;grid-template-columns:330px 1fr;height:calc(100vh - var(--toph,48px));min-height:520px}.tw.fold{grid-template-columns:1fr}.tw.fold aside{display:none}
  #t_fold{position:absolute;top:50%;left:0;z-index:1200;transform:translateY(-50%);width:20px;height:56px;padding:0!important;border:1px solid #1b1d20;border-left:0;border-radius:0 8px 8px 0;background:#fff;cursor:pointer;font-size:14px!important;box-shadow:2px 2px 0 #faa21c}
  .tw aside>:not(.keep){display:none!important}
  #t_logb{position:sticky;bottom:0;margin-top:auto;font-size:11px!important;padding:2px 8px!important;background:#f3f4f6;border:1px solid #d5d9de;color:#4b5563;align-self:flex-start}
  .tw aside{display:flex;flex-direction:column;overflow:auto;padding:8px 10px;background:#fff;border-right:1px solid #e3e6ea;font-size:14px}
  .tw #tmap{height:100%;width:100%;background:#cfd6dd}
  .tw h3{margin:10px 0 4px;font-size:.9em}.tw label{display:block;font-size:.8em;margin:5px 0 2px;font-weight:600}
  .tw button,.tw .btn{padding:4px 10px;font-size:13px;min-height:0;line-height:1.4}
  .tw select,.tw input[type=text],.tw input[type=number],.tw input:not([type]){width:100%;box-sizing:border-box;padding:5px 8px;font-size:14px;min-height:0}
  .tw .seg{display:flex;gap:4px;flex-wrap:wrap;margin:4px 0;align-items:center}.tw .seg button.on,.tw .lgb.on{background:#1b1d20;color:#fff;border-color:#1b1d20}
  .tw .cw{width:14px;height:14px;border-radius:3px;display:inline-block;border:1px solid #0003;flex:none}
  .tw .lgb{display:flex;align-items:center;gap:8px;width:100%;margin:3px 0;text-align:left;padding:6px 8px;background:#fff;border:1px solid #d5d9de;border-radius:8px;cursor:pointer}.tw .lgb:hover{border-color:#1b1d20}.tw .lgb span:last-child{margin-left:auto;opacity:.7}
  .tw .li{display:flex;gap:8px;align-items:center;padding:5px 3px;border-bottom:1px solid #eef0f3;cursor:pointer}.tw .li:hover{background:#f6f7f9}.tw .li.done b{text-decoration:line-through;opacity:.6}
  .tw .li small{color:#66707a;display:block}.tw .box{border:1px solid #e3e6ea;border-radius:8px;padding:7px;margin:6px 0;background:#fafbfc}
  .tw .row2{display:grid;grid-template-columns:1fr 1fr;gap:6px}.tw .g1{grid-template-columns:1fr auto}
  .tw .brush button{display:inline-flex;align-items:center;gap:5px}.tw .brush button.on{box-shadow:0 0 0 2px #faa21c;background:#fff7e6;color:#1b1d20;border-color:#faa21c}
  .tw details summary{cursor:pointer;font-weight:600;margin:4px 0}
  #t_bar{display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:6px 12px;background:#fff;border-bottom:1px solid #e3e6ea}#t_bar label{display:flex;gap:5px;align-items:center;margin:0;font-weight:400;font-size:13px}#t_bar input{width:auto}
  #t_cand{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1000}#t_cand:empty{display:none}#t_cand .cd{background:#fff;min-width:280px;border:2px solid #1b1d20;padding:8px 12px;display:flex;gap:10px;align-items:center;box-shadow:3px 3px 0 #faa21c}
  .ddb{background:#fff;border:1px solid #1b1d20;border-radius:3px;padding:5px 12px!important;font-weight:700;cursor:pointer;font-size:14px!important}.ddb:hover{box-shadow:2px 2px 0 #faa21c}.ddn{background:#1b1d20;color:#fff;border-radius:9px;padding:0 7px;font-size:12px}
  .dd{position:relative}.ddp{position:absolute;top:calc(100% + 6px);left:0;z-index:1500;width:360px;max-width:92vw;background:#fff;border:2px solid #1b1d20;box-shadow:4px 4px 0 #faa21c;padding:6px}
  .ddr label{display:flex;align-items:center;gap:10px;padding:7px 8px;margin:0;font-weight:400;cursor:pointer;border-radius:3px}.ddr label:hover{background:#f6f7f9}.ddr.ddsub{margin-left:26px}.ddr input{width:auto;margin:0}
  .ddt{display:flex;flex-direction:column;flex:1}.ddt b{font-size:14px}.ddt small{color:#66707a;font-size:12px}.ddc{color:#66707a;font-size:12px;min-width:30px;text-align:right}
  .ddf{display:flex;gap:6px;border-top:1px solid #e3e6ea;margin-top:6px;padding-top:6px}
  .sw2{display:inline-block;width:26px;height:14px;flex:none;border-radius:2px;background:var(--c);border:1px solid #0004;box-sizing:border-box}.sw2.line{height:5px;border:0;border-radius:3px}.sw2.dash{height:5px;border:0;background:repeating-linear-gradient(90deg,var(--c) 0 6px,transparent 6px 10px)}
  .sw2.fill{background:color-mix(in srgb,var(--c) 45%,transparent);border:2px solid var(--c)}.sw2.dot{width:16px;height:16px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #0006}.sw2.zebra{background:repeating-linear-gradient(90deg,var(--c) 0 4px,#111 4px 8px);height:10px}
  #t_err{position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:1200;background:#fff;border:2px solid #dc2626;box-shadow:3px 3px 0 #dc2626;padding:10px 14px;max-width:560px;font-size:13px}#t_err p{margin:6px 0;word-break:break-word}#t_err .lx{float:right;border:0;background:none;cursor:pointer}.dgt{border-collapse:collapse;width:100%;font-size:13px}.dgt td{padding:5px 8px;border-bottom:1px solid #eef0f3}
  .rn{white-space:nowrap;font-family:system-ui,sans-serif;font-weight:700;color:#111;text-shadow:-1.5px -1.5px 0 #fff,1.5px -1.5px 0 #fff,-1.5px 1.5px 0 #fff,1.5px 1.5px 0 #fff,0 0 4px #fff;pointer-events:none;transform-origin:center}
  .bgs{max-width:230px;padding:4px 6px;font-size:13px}.vm{margin:6px 0}.vm input{width:100%}.vm small{display:block;font-size:11px}
  .mk{width:18px;height:18px;border-radius:4px;color:#fff;font:700 12px/18px system-ui;text-align:center;border:1.5px solid #fff;box-shadow:0 0 0 1px #0006}.mk.pl2{background:#0284c7}.mk.pe{background:#7c3aed}.mk.bs{background:#16a34a;border-radius:50%}.mk.fo{width:12px;height:18px;border-radius:4px;background:linear-gradient(#dc2626 0 33%,#f59e0b 33% 66%,#16a34a 66%)}.mk.as{background:#9333ea;border-radius:50%}.mk.zb{width:12px;height:12px;border-radius:2px;background:repeating-linear-gradient(90deg,#eab308 0 3px,#111 3px 6px);border:1px solid #111}
  .lgi{display:inline-flex;gap:4px;align-items:center;min-width:52px}
  #t_leg{position:absolute;top:10px;right:10px;z-index:1100;background:#fff;border:2px solid #1b1d20;box-shadow:3px 3px 0 #faa21c;padding:10px 12px;width:260px;max-height:80%;overflow:auto;font-size:13px}#t_leg[hidden]{display:none}#t_leg .lx{float:right;border:0;background:none;cursor:pointer}.lgt{margin:8px 0 3px;font-size:11px;font-weight:700;text-transform:uppercase;color:#66707a}.lgr{display:flex;align-items:center;gap:8px;margin:3px 0}
  #t_wx .wxf{margin-top:4px;text-align:right}#t_wx .wxf button{border:0;background:none;color:#2563eb;font-size:12px!important;cursor:pointer;padding:0}
  #t_wx{position:absolute;top:10px;right:10px;z-index:1000;background:#fffffff2;border-radius:10px;padding:8px 12px;box-shadow:0 2px 8px #0003;font-size:13px}#t_wx:empty{display:none}#t_wx .wx{display:flex;gap:12px;margin:4px 0}#t_wx .wx span{display:flex;flex-direction:column;font-size:11px;color:#66707a}#t_wx .wx b{font-size:15px;color:#1b1d20}
  .tw table.tt{width:100%;border-collapse:collapse;font-size:13px}.tw table.tt td,.tw table.tt th{padding:4px 6px;border-bottom:1px solid #eef0f3;text-align:left;vertical-align:top}
  .tw .pk b{display:block;margin-bottom:2px}
  @media(max-width:800px){.tw{grid-template-columns:1fr;grid-template-rows:46vh auto;height:auto}.tw #tmap{height:46vh;order:-1}}
  </style>`;

  async function view(ctx) {
    X = ctx; destroy();
    X.app.innerHTML = `${css}<p class="pad">Laen…</p>`;
    D = await J('andmed');
    if (!S.piirkond || !D.piirkonnad.some(p => p.id === S.piirkond)) S.piirkond = (D.piirkonnad[0] || {}).id || '';
    if (S.toolaad && !D.toolaadid.some(t => t.id === S.toolaad)) S.toolaad = '';
    if (!D.toolaadid.length) S.toolaad = '';
    ensureLeaflet(() => { drawShell(); initMap(); refreshMap(true); });
  }
  function destroy() { if (map) { try { map.remove(); } catch (e) { /* */ } } map = featLayer = roadsLayer = nameLayer = zebraLayer = segLayer = selLayer = drawLayer = null; S.kihid = null; S.sel = null; S.draw = []; S.mode = 'vaata'; S.teed = null; S.edit = null; S.undo = null; S.layers = new Map(); S.prev = []; wayCache.clear(); }
  function ensureLeaflet(cb) {
    if (root.L) return cb();
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'vendor/leaflet/leaflet.js'; s.onload = cb; s.onerror = () => { X.app.innerHTML = '<p class="pad">Kaardiraamatukogu laadimine ebaõnnestus.</p>'; }; document.head.appendChild(s);
  }
  const curArea = () => D.piirkonnad.find(p => p.id === S.piirkond);
  const inArea = () => D.loigud.filter(l => l.piirkondId === S.piirkond && (!S.toolaad || l.toolaadId === S.toolaad));
  const visible = () => inArea().filter(l => !S.thFilter || (thOf(l) || {}).id === S.thFilter);
  const defaultTool = () => S.toolaad || (D.toolaadid.find(t => /kergliiklus/.test(t.nimi)) || D.toolaadid[0] || {}).id;

  // ---------- nimed ja tänavate valik ----------
  const SIDEW = new Set(['footway', 'cycleway', 'path', 'pedestrian']);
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
  function drawShell() { X.app.innerHTML = `${css}<div class="tw"><aside id="tside"></aside><div style="display:flex;flex-direction:column;min-width:0;height:100%"><div id="t_bar"></div><div style="position:relative;flex:1;min-height:0"><div id="tmap"></div><button id="t_fold" title="Peida / näita külgpaneeli" aria-label="Külgpaneel">❮</button><div id="t_wx"></div><div id="t_leg" hidden></div><div id="t_cand"></div></div></div></div>`; side(); bar(); weather(); foldInit(); }
  function foldInit() {
    const w = document.querySelector('.tw'), b = el('t_fold'); let f = false; try { f = localStorage.getItem('too_fold') === '1'; } catch (e) { /* */ }
    const set = v => { w.classList.toggle('fold', v); b.textContent = v ? '❯' : '❮'; try { localStorage.setItem('too_fold', v ? '1' : '0'); } catch (e) { /* */ } if (map) setTimeout(() => map.invalidateSize(), 50); };
    b.onclick = () => set(!w.classList.contains('fold')); set(f);
  }
  const LAYERS = [
    { k: 'sõidu', t: 'Sõiduteed', c: '#1e3a8a', ic: 'line', h: 'Tänavad ja teed sõidukitele' },
    { k: 'kõnni', t: 'Kõnniteed ja kergliiklusteed', c: '#db2777', ic: 'dash', h: 'Kõnniteed, jalg- ja jalgrattateed' },
    { k: 'pk', t: 'Parklad', c: '#0284c7', ic: 'fill', h: 'Vali linna ja/või era parklad', sub: [{ k: 'pk_linn', t: 'Linna parklad (avalikud)', c: '#0284c7' }, { k: 'pk_era', t: 'Era parklad', c: '#7c3aed' }] },
    { k: 'plats', t: 'Platsid', c: '#ea580c', ic: 'fill', h: 'Väljakud ja jalakäijate platsid' },
    { k: 'buss', t: 'Bussipeatused', c: '#16a34a', ic: 'dot', h: 'Bussipeatuste asukohad' },
    { k: 'ülek', t: 'Ülekäigurajad', c: '#eab308', ic: 'zebra', h: 'Ülekäigurajad (jalakäijate ülekäigukohad)' },
    { k: 'foor', t: 'Foorid', c: '#dc2626', ic: 'fill', h: 'Liiklusfooridega ristmikud' },
    { k: 'asut', t: 'Koolid, lasteaiad, haiglad', c: '#9333ea', ic: 'dot', h: 'Tähtsad asutused (ka päästeamet) – lumetõrjel prioriteet' },
    { k: 'kataster', t: 'Katastripiirid', c: '#b45309', ic: 'dash', h: 'Maa-ameti katastriüksuste piirid (taustakiht)' }
  ];
  const sw = (c, ic) => `<i class="sw2 ${ic || ''}" style="--c:${c}"></i>`;
  const swk = { buss: '<div class="mk bs">B</div>', ülek: '<div class="mk zb"></div>', foor: '<div class="mk fo"></div>', asut: '<div class="mk as">K</div>' };
  const layOn = l => l.sub ? l.sub.some(x => S.lay[x.k]) : S.lay[l.k];
  function cnt(k) {
    if (['sõidu', 'kõnni', 'ülek'].includes(k) && S.teed) { const t = S.teed.teed; return k === 'sõidu' ? t.filter(w => !SIDEW.has(w.h)).length : k === 'ülek' ? t.filter(w => w.k === 'crossing').length + (S.kihid ? S.kihid.items.filter(x => x.t === 'ul').length : 0) : t.filter(w => SIDEW.has(w.h) && w.k !== 'crossing').length; }
    if (!S.kihid) return ''; const it = S.kihid.items;
    return { pk_linn: it.filter(x => x.t === 'pk' && x.a === 'linn').length, pk_era: it.filter(x => x.t === 'pk' && x.a === 'era').length, plats: it.filter(x => x.t === 'pl').length, buss: it.filter(x => x.t === 'bp').length, foor: it.filter(x => x.t === 'fo').length, asut: it.filter(x => x.t === 'as').length }[k] ?? '';
  }
  function bar() {
    const n = Object.values(S.lay).filter(Boolean).length;
    el('t_bar').innerHTML = `<div class="dd"><button id="dd_b" class="ddb" aria-haspopup="true" aria-expanded="false">☰ Kaardikihid${n ? ` <span class="ddn">${n}</span>` : ''} ▾</button>
      <div id="dd_p" class="ddp" hidden>${LAYERS.map(l => l.sub ? `<div class="ddr"><label>${sw(l.c, l.ic)}<span class="ddt"><b>${l.t}</b><small>${l.h}</small></span></label></div>${l.sub.map(x => `<div class="ddr ddsub"><label><input type="checkbox" data-ly="${x.k}" ${S.lay[x.k] ? 'checked' : ''}>${sw(x.c, 'fill')}<span class="ddt">${x.t}</span><span class="ddc">${cnt(x.k)}</span></label></div>`).join('')}` : `<div class="ddr"><label><input type="checkbox" data-ly="${l.k}" ${S.lay[l.k] ? 'checked' : ''}>${swk[l.k] || sw(l.c, l.ic)}<span class="ddt"><b>${l.t}</b><small>${l.h}</small></span><span class="ddc">${cnt(l.k)}</span></label></div>`).join('')}
      <div class="ddf"><button id="dd_off">Peida kõik</button><button id="dd_leg">Legend</button><button id="dd_ref" title="Lae kihtide andmed OpenStreetMapist uuesti">Värskenda</button><button id="dd_dg" title="Kontrolli serveri internetiühendust">Diagnostika</button></div></div></div>
      <select id="t_bg" title="Taustakaart" class="bgs">${['tasuta', 'voti'].map(g => { const l = D.taustad.filter(x => x.valmis && (g === 'voti' ? x.g === 'voti' : x.g !== 'voti')); return l.length ? `<optgroup label="${g === 'voti' ? 'API võtmega' : 'Tasuta'}">${l.map(x => `<option value="${x.id}"${x.id === curTaust().id ? ' selected' : ''}>${E(x.nimi)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>
      <span id="t_tot" class="muted" style="margin-left:auto;font-size:13px"></span>${canEdit() ? '<button id="t_ks" title="Kaardi seaded: taustakaart ja API võtmed">⚙ Kaart</button>' : ''}`;
    if (el('t_ks')) el('t_ks').onclick = mapDialog;
    el('t_bg').onchange = e => switchBase(e.target.value);
    const pn = el('dd_p'), bt = el('dd_b');
    bt.onclick = e => { e.stopPropagation(); pn.hidden = !pn.hidden; bt.setAttribute('aria-expanded', String(!pn.hidden)); };
    pn.onclick = e => e.stopPropagation(); if (!bar.bound) { document.addEventListener('click', () => { const q = el('dd_p'); if (q) q.hidden = true; }); bar.bound = true; }
    pn.querySelectorAll('[data-ly]').forEach(c => c.onchange = async () => { S.lay[c.dataset.ly] = c.checked; await applyLayers(true); });
    el('dd_off').onclick = async () => { for (const k of Object.keys(S.lay)) S.lay[k] = false; await applyLayers(true); };
    el('dd_ref').onclick = async () => { S.teed = null; S.kihid = null; wayCache.clear(); await applyLayers(true, true); };
    el('dd_leg').onclick = () => { pn.hidden = true; legend(true); };
    el('dd_dg').onclick = () => { pn.hidden = true; diag(); };
    totals();
  }
  async function applyLayers(keepOpen, refresh) {
    const L2 = S.lay, needT = L2.sõidu || L2.kõnni || L2.ülek || S.mode === 'vali', needK = L2.pk_linn || L2.pk_era || L2.plats || L2.buss || L2.ülek || L2.foor || L2.asut;
    const open = keepOpen && el('dd_p') && !el('dd_p').hidden, tot = el('t_tot');
    if ((needT && !S.teed) || (needK && !S.kihid) || refresh) { if (tot) tot.textContent = 'Laen kihte OpenStreetMapist…'; }
    let fail = '';
    const part = async fn => { try { await fn(); drawRoads(); drawFeat(); drawZebra(); } catch (e) { fail = e.message; } };
    await Promise.all([needT ? part(() => loadTeed(refresh)) : 0, needK ? part(() => loadKihid(refresh)) : 0]);
    if (fail) logAdd(false, 'kihid – ' + fail);
    drawRoads(); drawFeat(); drawZebra(); syncKat(); bar(); { const lg = el('t_leg'); if (lg && !lg.hidden) legend(true, true); } if (open && el('dd_p')) { el('dd_p').hidden = false; el('dd_b').setAttribute('aria-expanded', 'true'); }
    if (fail && el('t_tot')) el('t_tot').textContent = 'Kihtide laadimine ebaõnnestus';
    showErr(fail);
  }
  function showErr(msg) {
    let b = el('t_err'); if (!msg) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('div'); b.id = 't_err'; el('tmap').parentNode.appendChild(b); }
    b.innerHTML = `<button class="lx" id="er_x" aria-label="Sulge">✕</button><b>Kihte ei saanud laadida</b><p>${E(msg)}</p><div class="seg"><button id="er_d" class="pri">Diagnostika</button><button id="er_r">Proovi uuesti</button></div>`;
    el('er_x').onclick = () => b.remove(); el('er_d').onclick = diag; el('er_r').onclick = async () => { b.remove(); S.teed = null; S.kihid = null; await applyLayers(true, true); };
  }
  async function diag() {
    modal('<h2>Diagnostika</h2><div id="dg_b"><p class="muted">Kontrollin, kas server pääseb internetis vajalike teenusteni…</p></div>');
    try { const r = await J('diagnostika' + (S.piirkond ? '?piirkond=' + encodeURIComponent(S.piirkond) : '')); el('dg_b').innerHTML = `<table class="dgt">${r.read.map(x => `<tr><td>${x.ok ? '✅' : '❌'}</td><td>${E(x.nimi)}</td><td>${x.ms} ms</td><td>${E(x.viga)}</td></tr>`).join('')}</table><p class="muted" style="font-size:.85em">❌ Overpass: server ei pääse kihtide andmeteni (kontrolli NAS-i DNS-i, tulemüüri ja proxyt). ❌ Maa-amet: taust vahetub CARTO-le.</p>`; } catch (e) { el('dg_b').textContent = e.message; }
  }
  async function loadKihid(refresh) {
    if (S.kihid || !curArea()) return;
    const id = S.piirkond; try { const k = await J('kihid?piirkond=' + id + (refresh ? '&varskenda=1' : '')); if (id === S.piirkond) S.kihid = k; } catch (e) { X.toast(e.message); throw e; }
  }
  const polyCenter = g => { let la = 0, lo = 0; for (const p of g) { la += p[0]; lo += p[1]; } return [la / g.length, lo / g.length]; };
  const mk = (cls, txt, sz) => L.divIcon({ className: '', html: `<div class="mk ${cls}">${txt}</div>`, iconSize: [sz || 18, sz || 18], iconAnchor: [(sz || 18) / 2, (sz || 18) / 2] });
  function drawFeat() {
    featLayer.clearLayers(); if (!S.kihid) return;
    for (const f of S.kihid.items) {
      const tip = (t) => `${t}${f.n ? ': ' + f.n : ''}`;
      if (f.t === 'pk') {
        const era = f.a === 'era'; if (!(era ? S.lay.pk_era : S.lay.pk_linn)) continue; const c = era ? '#7c3aed' : '#0284c7', lab = tip(era ? 'Era parkla' : 'Linna parkla') + (f.c ? ` (${f.c} kohta)` : '') + (f.f ? ' · tasuline' : '');
        if (f.g) { L.polygon(f.g, { color: c, weight: 2, fillColor: c, fillOpacity: 0.35 }).bindTooltip(lab, { sticky: true }).addTo(featLayer); L.marker(polyCenter(f.g), { icon: mk(era ? 'pe' : 'pl2', 'P'), interactive: false }).addTo(featLayer); }
        else if (f.p) L.marker(f.p, { icon: mk(era ? 'pe' : 'pl2', 'P') }).bindTooltip(lab).addTo(featLayer);
      } else if (f.t === 'pl' && S.lay.plats && f.g) { L.polygon(f.g, { color: '#ea580c', weight: 2, fillColor: '#fb923c', fillOpacity: 0.4 }).bindTooltip(tip('Plats'), { sticky: true }).addTo(featLayer); }
      else if (f.t === 'bp' && S.lay.buss && f.p) L.marker(f.p, { icon: mk('bs', 'B') }).bindTooltip(tip('Bussipeatus')).addTo(featLayer);
      else if (f.t === 'fo' && S.lay.foor && f.p) L.marker(f.p, { icon: mk('fo', '', 14) }).bindTooltip('Foor').addTo(featLayer);
      else if (f.t === 'as' && S.lay.asut && f.p) { const a = AS[f.s] || ['Asutus', 'A']; L.marker(f.p, { icon: mk('as', a[1], 20) }).bindTooltip(`${a[0]}${f.n ? ': ' + f.n : ''}`).addTo(featLayer); }
    }
  }
  const AS = { school: ['Kool', 'K'], kindergarten: ['Lasteaed', 'L'], hospital: ['Haigla', 'H'], fire_station: ['Päästeamet', 'P'] };
  const mkH = (cls, txt) => `<div class="mk ${cls}">${txt}</div>`;
  const LEGEND = () => [['sõidu', sw('#1e3a8a', 'line'), 'Sõiduteed'], ['kõnni', sw('#db2777', 'dash'), 'Kõnniteed ja kergliiklusteed'], ['pk_linn', sw('#0284c7', 'fill') + mkH('pl2', 'P'), 'Linna parklad'], ['pk_era', sw('#7c3aed', 'fill') + mkH('pe', 'P'), 'Era parklad'], ['plats', sw('#ea580c', 'fill'), 'Platsid'], ['buss', mkH('bs', 'B'), 'Bussipeatused'], ['ülek', mkH('zb', '') + sw('#eab308', 'dash'), 'Ülekäigurajad (märk ja joon)'], ['foor', mkH('fo', ''), 'Foorid'], ['asut', mkH('as', 'K'), 'Kool (K), lasteaed (L), haigla (H), päästeamet (P)'], ['kataster', sw('#b45309', 'dash'), 'Katastripiirid']];
  // Legend näitab ainult sisselülitatud kihte; kui ühtegi pole, on legend peidus
  function legend(show, silent) {
    const b = el('t_leg'); if (!b) return; const rows = LEGEND().filter(r => S.lay[r[0]]);
    if (show === undefined) show = b.hidden; if (!rows.length) { b.hidden = true; if (show && !silent) X.toast('Lülita kaardikihid sisse, siis näed legendi'); return; }
    b.hidden = !show; if (b.hidden) return;
    b.innerHTML = `<b>Legend</b><button class="lx" id="lg_x" aria-label="Sulge">✕</button><div class="lgt">Kaardikihid</div>${rows.map(([, ic, t]) => `<div class="lgr"><span class="lgi">${ic}</span>${t}</div>`).join('')}`;
    el('lg_x').onclick = () => { b.hidden = true; };
  }
  function totals() { const ls = visible().filter(l => l.geom.length), m = ls.reduce((a, l) => a + (l.pikkus || 0), 0), t = el('t_tot'); if (t) t.textContent = `Kaardil ${ls.length} / ${visible().length} objekti · ${fmtM(m)} · tehtud ${visible().filter(l => l.staatus === 'tehtud').length}`; }
  async function weather() {
    const a = curArea(), w = el('t_wx'); if (!w) return; if (!a) { w.innerHTML = ''; return; }
    const foot = '<div class="wxf"><button id="wx_help" title="Näita legendi">Abi · legend</button></div>', bindH = () => { if (el('wx_help')) el('wx_help').onclick = () => legend(); };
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
    el('tside').innerHTML = `
      ${ed ? `<form id="t_sf" class="keep" autocomplete="off" style="display:flex;gap:4px"><input id="t_sq" placeholder="Otsi linna, valda, alevit…" style="flex:1"><button class="pri" type="submit">Otsi</button></form><div id="t_sr" class="keep"></div>` : ''}
      <div class="seg keep" id="t_chips">${D.piirkonnad.map(p => `<button data-pc="${p.id}" class="${p.id === S.piirkond ? 'on' : ''}">${E(p.nimi)}</button>`).join('')}${ed && D.piirkonnad.length ? '<button id="t_np" title="Nimeta, kustuta, uuenda kaader">⚙</button>' : ''}</div>
      ${!D.piirkonnad.length ? `<p class="muted keep">${ed ? 'Otsi ülal linn või vald, vali see kaardil ja vajuta „Vali piirkonnaks“.' : 'Piirkondi pole veel lisatud.'}</p>` : ''}
      <select id="t_t" aria-label="Tööliik"><option value="">Kõik tööliigid</option>${['talv', 'suvi', 'aastaring'].map(h => { const g = D.toolaadid.filter(t => t.hooaeg === h); return g.length ? `<optgroup label="${E(D.hooajad[h])}">${g.map(t => `<option value="${t.id}"${t.id === S.toolaad ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>
      <div class="seg"><span style="font-size:12px">Värv:</span><button data-v="tehnika" class="${S.varvi === 'tehnika' ? 'on' : ''}">tehnika</button><button data-v="auto" class="${S.varvi === 'auto' ? 'on' : ''}">auto</button><button data-v="staatus" class="${S.varvi === 'staatus' ? 'on' : ''}">tehtud</button>
        <button id="t_loc" style="margin-left:auto" title="Minu asukoht">📍</button></div>
      <div id="t_pan"></div>
      <h3>Tehnika <small style="font-weight:400">– klõpsa värvil, et näha andmeid</small></h3>
      ${D.tehnika.map(t => `<button class="lgb${S.thFilter === t.id ? ' on' : ''}" data-th="${t.id}"><span class="cw" style="background:${E(t.varv)}"></span><b>${E(t.nimi)}</b><span>${cnt(t)}</span></button>`).join('')}
      ${noTh ? `<div class="lgb" style="cursor:default"><span class="cw" style="background:#9ca3af"></span>Tehnika määramata<span>${noTh}</span></div>` : ''}
      ${S.thFilter ? '<button id="t_thall">Näita kõiki tehnikaid</button>' : ''}
      ${a && a.kirjeldus ? `<details class="box"><summary>Töö kirjeldus</summary><p style="white-space:pre-wrap;font-size:.85em;margin:6px 0">${E(a.kirjeldus)}</p></details>` : ''}
      ${ed && a ? '<div class="seg"><button id="t_imp">Impordi nimekiri…</button><button id="t_desc">Muuda kirjeldust</button></div>' : ''}
      <h3>Lõigud (${ls.length})</h3><div id="t_list">${ls.sort((x, y) => x.jrk - y.jrk).map(l => `<div class="li${l.staatus === 'tehtud' ? ' done' : ''}" data-l="${l.id}"><span class="cw" style="background:${colorOf(l)}"></span><span style="flex:1"><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b>${l.geom.length ? '' : ' <span title="Kaardil määramata – klõpsa ja seejärel kaardil tänaval">⚠</span>'}<small>${E((thOf(l) || {}).nimi || carName(carOf(l.autoId)))}${l.laius ? ' · ' + String(l.laius).replace('.', ',') + ' m' : ''}${l.pikkus ? ' · ' + l.pikkus + ' m' : ''}</small></span><input type="checkbox" class="t_done" data-l="${l.id}" ${l.staatus === 'tehtud' ? 'checked' : ''} ${(ed || D.roll.juht) ? '' : 'disabled'} title="Tehtud" aria-label="Tehtud"></div>`).join('') || '<p class="muted">Lõike pole.</p>'}</div>
      <details><summary>Autod (${D.autod.length})</summary>${D.autod.map(c => `<div class="lg" style="display:flex;gap:6px;align-items:center;margin:2px 0"><span class="cw" style="background:${E(c.varv)}"></span><b>${E(c.nimi)}</b> ${E(c.number)} <small>${E(c.liik || '')}</small><span style="margin-left:auto">${all.filter(l => l.autoId === c.id).length}</span></div>`).join('')}${ed ? '<div class="seg"><button id="t_car">Autod…</button><button id="t_tl">Tööliigid ja tehnika…</button></div>' : ''}</details>
      <div class="seg" style="margin-top:8px">${a && (ed || D.roll.kaik) ? `<a class="btn" id="t_pdf" href="/api/too/pdf?piirkond=${S.piirkond}${S.toolaad ? '&toolaad=' + S.toolaad : ''}">PDF väljavõte</a>` : ''}${ed || D.roll.kaik ? '<button id="t_hist">Ajalugu</button>' : ''}</div>`;
    el('t_pan').innerHTML = editorHtml();
    const lg = document.createElement('button'); lg.className = 'keep'; lg.id = 't_logb'; lg.title = 'Lae alla logi (tegevused ja vead)'; lg.textContent = `⤓ logi (${LOG.length})`; lg.onclick = logDownload; el('tside').appendChild(lg);
    bindSide();
  }
  function editorHtml() {
    if (!canEdit()) return D.roll.juht ? '<p class="muted">Sa näed ainult oma auto lõike. Märgi tehtud töö linnukesega.</p>' : '';
    const a = curArea(); if (!a) return '<div class="box">Alusta: lisa piirkond nupust <b>＋ Piirkond</b>.</div>';
    const modes = `<div class="seg"><button data-m="vaata" class="${S.mode === 'vaata' ? 'on' : ''}">Vaata</button><button data-m="vali" class="${S.mode === 'vali' ? 'on' : ''}">Vali tänav</button><button data-m="joonista" class="${S.mode === 'joonista' ? 'on' : ''}">Joonista</button></div>`;
    let box = '';
    if (S.mode === 'vali') {
      box = !S.teed ? '<div class="box">Laen tänavaid…</div>' : `<div class="box brush"><b>Pintsel</b> <small>– klõpsa tänaval, see värvub kohe</small>
        <div class="seg"><button data-br="auto" class="${S.brush === 'auto' ? 'on' : ''}" title="Leiab tänavale vastava objekti nimekirjast ja värvib selle nimekirja tehnikaga">✨ Automaatselt nimekirjast</button>${D.tehnika.map(t => `<button data-br="${t.id}" class="${S.brush === t.id ? 'on' : ''}"><span class="cw" style="background:${E(t.varv)}"></span>${E(t.nimi)}</button>`).join('')}</div>
        <label style="font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" id="t_sw" ${S.sidewalks ? 'checked' : ''} style="width:auto"> Kõnniteed ja kergliiklusteed tänavaga kaasa</label>
        <small class="muted">Shift + klõps: lisa / eemalda üksik teelõik ja täida vorm käsitsi.</small>
        ${S.undo ? `<div class="seg"><button id="t_undo">↶ Võta tagasi: ${E(S.undo.nimi)}</button></div>` : ''}</div>`;
    }
    if (S.sel || S.edit || (S.mode === 'joonista' && S.draw.length > 1)) {
      const e = S.edit, nm = e ? e.nimi : (S.sel ? S.sel.nimi : ''), tl = e ? e.toolaadId : defaultTool(), au = e ? e.autoId : (S.lastCar || '');
      box += `<div class="box"><b>${e ? 'Muuda lõiku' : 'Uus lõik'}</b>${S.sel ? `<div class="muted">${S.sel.ways.length} teelõiku, ~${S.sel.m} m.</div>` : ''}${e && !e.geom.length ? '<div class="note">Klõpsa kaardil tänaval, mis sellele objektile vastab.</div>' : ''}
        <label>Nimi</label><input id="e_n" value="${E(nm)}" maxlength="120"><label>Tööliik</label><select id="e_t">${D.toolaadid.map(t => `<option value="${t.id}"${t.id === tl ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select>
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
    document.querySelectorAll('#tside [data-v]').forEach(b => b.onclick = () => { S.varvi = b.dataset.v; refreshMap(); side(); });
    el('t_loc').onclick = () => map.locate({ setView: true, maxZoom: 17 });
    document.querySelectorAll('#tside [data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
    document.querySelectorAll('#tside [data-br]').forEach(b => b.onclick = () => { S.brush = b.dataset.br; el('t_pan').innerHTML = editorHtml(); bindSide(); });
    if (el('t_sw')) el('t_sw').onchange = e => { S.sidewalks = e.target.checked; wayCache.clear(); };
    if (el('t_undo')) el('t_undo').onclick = undo;
    document.querySelectorAll('#t_chips [data-pc]').forEach(b => b.onclick = () => { S.piirkond = b.dataset.pc; S.teed = null; S.kihid = null; S.sel = null; S.edit = null; wayCache.clear(); roadsLayer.clearLayers(); refreshMap(true); side(); applyLayers(); weather(); });
    document.querySelectorAll('#tside [data-th]').forEach(b => b.onclick = () => thDialog(b.dataset.th));
    if (el('t_thall')) el('t_thall').onclick = () => { S.thFilter = ''; refreshMap(); side(); };
    document.querySelectorAll('#t_list .li').forEach(r => r.onclick = e => { if (e.target.classList.contains('t_done')) return; focusLoik(r.dataset.l); });
    document.querySelectorAll('.t_done').forEach(c => c.onchange = async () => { try { await J('tehtud/' + c.dataset.l, { tehtud: c.checked }); await reload(); } catch (er) { X.toast(er.message); c.checked = !c.checked; } });
    if (el('t_np')) el('t_np').onclick = areaDialog;
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('t_car')) el('t_car').onclick = carsDialog;
    if (el('t_tl')) el('t_tl').onclick = typesDialog;
    if (el('t_hist')) el('t_hist').onclick = histDialog;
    if (el('e_s')) el('e_s').onclick = saveLoik;
    if (el('e_c')) el('e_c').onclick = () => { S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); side(); };
    if (el('e_d')) el('e_d').onclick = async () => { if (!confirm('Kustutad lõigu?')) return; try { await J('loik/' + S.edit.id, undefined, 'DELETE'); S.edit = null; await reload(); } catch (er) { X.toast(er.message); } };
    if (el('d_undo')) el('d_undo').onclick = () => { S.draw.pop(); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('d_clr')) el('d_clr').onclick = () => { S.draw = []; drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
  }
  async function reload() { D = await J('andmed'); refreshMap(); side(); }

  // ---------- kaart ----------
  // Taustakaart tuleb serverist (seaded: Maa-amet, CARTO, OSM, MapTiler, … või oma URL + API võti); tõrke korral vahetub CARTO-le
  const BACKUP = () => L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap, © CARTO' });
  function curTaust() { let id = ''; try { id = localStorage.getItem('rpe_taust') || ''; } catch (e) { /* */ } const t = D.taustad.find(x => x.id === id && x.valmis); return t || D.taust; }
  function mkBase() {
    const t = curTaust(), ls = t.kihid.map(k => L.tileLayer(k.url, { tms: !!k.tms, maxZoom: 20, maxNativeZoom: k.nz || 19, subdomains: k.sub || 'abc', opacity: k.op || 1, attribution: t.attr }));
    return { main: L.layerGroup(ls), layers: ls, backup: BACKUP() };
  }
  function setBase() {
    baseLayers.main.addTo(map); let ok = 0, bad = 0;
    for (const l of baseLayers.layers) { l.on('tileload', () => { ok++; }); l.on('tileerror', () => { bad++; if (bad >= 6 && ok === 0 && !map.hasLayer(baseLayers.backup)) { logAdd(false, 'taustakaart ei lae – vahetasin CARTO kaardile'); map.removeLayer(baseLayers.main); baseLayers.backup.addTo(map).bringToBack(); } }); }
  }
  let katLayer = null;
  function syncKat() {
    if (!map) return; const k = (D.katted || []).find(x => x.id === 'kataster'); if (!k) return;
    if (S.lay.kataster && !katLayer) katLayer = L.layerGroup(k.kihid.map(x => L.tileLayer(x.url, { tms: !!x.tms, maxZoom: 20, maxNativeZoom: x.nz || 19, opacity: 0.9, attribution: k.attr }))).addTo(map);
    if (!S.lay.kataster && katLayer) { map.removeLayer(katLayer); katLayer = null; }
  }
  function switchBase(id) {
    try { localStorage.setItem('rpe_taust', id); } catch (e) { /* */ }
    if (map.hasLayer(baseLayers.main)) map.removeLayer(baseLayers.main); if (map.hasLayer(baseLayers.backup)) map.removeLayer(baseLayers.backup);
    baseLayers = mkBase(); setBase(); baseLayers.main.eachLayer(l => l.bringToBack());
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
    map = L.map('tmap', { zoomControl: true, renderer: L.canvas({ tolerance: 7 }) }).setView([58.7, 25.3], 7);
    baseLayers = mkBase(); setBase();
    featLayer = L.layerGroup().addTo(map); roadsLayer = L.layerGroup().addTo(map); map.createPane('names').style.zIndex = 640; map.getPane('names').style.pointerEvents = 'none'; nameLayer = L.layerGroup().addTo(map); zebraLayer = L.layerGroup().addTo(map); map.on('zoomend', () => { if (S.mode !== 'vali') restyleRoads(); drawNames(); drawZebra(); }); map.on('moveend', drawNames); segLayer = L.layerGroup().addTo(map); selLayer = L.layerGroup().addTo(map); drawLayer = L.layerGroup().addTo(map);
    map.on('click', e => { if (S.mode === 'joonista' && canEdit()) { S.draw.push([e.latlng.lat, e.latlng.lng]); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); } });
    map.on('locationerror', () => X.toast('Asukohta ei saa määrata'));
  }
  function popupHtml(l) {
    const th = thOf(l), c = carOf(l.autoId);
    return `<div class="pk"><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b>${th ? `<span class="cw" style="background:${E(th.varv)};display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:4px;vertical-align:-1px"></span>${E(th.nimi)}<br>` : ''}
      ${l.markus ? E(l.markus) + '<br>' : ''}Laius: ${l.laius ? String(l.laius).replace('.', ',') + ' m' : '–'} · Pikkus: ${l.pikkus ? l.pikkus + ' m' : '–'}<br>Auto: ${E(carName(c))}${c && c.liik ? ' (' + E(c.liik) + ')' : ''}<br>${c && c.kasutajad && c.kasutajad.length ? 'Töötaja: ' + c.kasutajad.map(id => { const u = (D.kasutajad || []).find(x => x.id === id); return E(u ? u.nimi : '') }).filter(Boolean).join(', ') + '<br>' : ''}Staatus: ${l.staatus === 'tehtud' ? 'tehtud' + (l.tehtud ? ' (' + E(l.tehtud.kes) + ', ' + fmtT(l.tehtud.t) + ')' : '') : 'ootel'}
      <div style="margin-top:6px;display:flex;gap:6px">${(canEdit() || D.roll.juht) ? `<button data-pa="done">${l.staatus === 'tehtud' ? 'Eemalda tehtud' : 'Märgi tehtuks ✓'}</button>` : ''}${canEdit() ? '<button data-pa="edit">Muuda</button>' : ''}</div></div>`;
  }
  function openPopup(l, latlng) {
    const p = L.popup({ maxWidth: 330 }).setLatLng(latlng).setContent(popupHtml(l)).openOn(map);
    const root2 = p.getElement(); if (!root2) return;
    root2.querySelectorAll('[data-pa]').forEach(b => b.onclick = async () => {
      if (b.dataset.pa === 'edit') { map.closePopup(); S.edit = l; S.sel = null; side(); return; }
      try { await J('tehtud/' + l.id, { tehtud: l.staatus !== 'tehtud' }); map.closePopup(); await reload(); } catch (er) { X.toast(er.message); }
    });
  }
  function refreshMap(fit) {
    if (!map) return;
    const a = curArea(); if (a && fit) map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
    segLayer.clearLayers(); const vali = S.mode === 'vali';
    for (const l of visible().filter(x => x.geom.length)) {
      const done = l.staatus === 'tehtud';
      const pl = L.polyline(l.geom, { color: colorOf(l), weight: 6, opacity: done ? 0.55 : 0.92, dashArray: done && S.varvi === 'auto' ? '2 8' : null, lineCap: 'round', interactive: !vali }).addTo(segLayer);
      if (!vali) {
        pl.bindTooltip(`${l.nr || l.jrk}. ${l.nimi}${(thOf(l) ? ' · ' + thOf(l).nimi : '')}${done ? ' ✔' : ''}`, { sticky: true });
        pl.on('click', ev => { L.DomEvent.stopPropagation(ev); openPopup(l, ev.latlng); });
      }
    }
  }
  async function focusLoik(id) {
    const l = D.loigud.find(x => x.id === id); if (!l) return;
    if (!l.geom.length) { if (!canEdit()) return; await setMode('vali'); S.edit = l; el('t_pan').innerHTML = editorHtml(); bindSide(); X.toast('Klõpsa kaardil tänaval, mis sellele objektile vastab'); return; }
    const b = L.polyline(l.geom).getBounds(); map.fitBounds(b.pad(0.4)); setTimeout(() => openPopup(l, b.getCenter()), 250);
  }
  async function loadTeed(refresh) {
    if (S.teed || !curArea()) return;
    try { const t = await J('teed?piirkond=' + S.piirkond + (refresh ? '&varskenda=1' : '')); S.teed = indexTeed(t); wayCache.clear(); drawRoads(); el('t_pan').innerHTML = editorHtml(); bindSide(); } catch (e) { X.toast(e.message); if (S.mode === 'vali') { S.mode = 'vaata'; side(); } throw e; }
  }
  async function setMode(m) {
    S.mode = m; S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); roadsLayer.clearLayers(); S.layers = new Map();
    refreshMap(); side();
    if (m === 'vali') { try { await loadTeed(); } catch (e) { return; } drawRoads(); refreshMap(); } else await applyLayers();
  }
  // Tee joone paksus kasvab suumiga (tee värv on selgelt näha), poolläbipaistev, et aluskaardi tänavanimi paistab läbi
  const zw = () => { const z = map ? map.getZoom() : 14; return Math.max(3, Math.min(26, 3 + (z - 13) * 3.2)); };
  const roadStyle = w => {
    if (S.mode !== 'vali') { const cr = w.k === 'crossing', foot = SIDEW.has(w.h), k = zw(); return cr ? { color: '#eab308', weight: Math.max(5, k * 0.6), opacity: 0.95, dashArray: '3 3' } : foot ? { color: '#db2777', weight: Math.max(3, k * 0.4), opacity: 0.8, dashArray: '7 4' } : { color: '#1e3a8a', weight: k, opacity: 0.5 }; }
    const foot = SIDEW.has(w.h); return { color: foot ? '#f5d90a' : '#ffffff', weight: foot ? 3 : 4, opacity: 0.8 };
  };
  // Tänavanimed jooksevad mööda teed ja jäävad värvi peal loetavaks (valge äärisega tekst)
  function drawNames() {
    if (!nameLayer) return; nameLayer.clearLayers(); if (!map || !S.teed || map.getZoom() < 15 || !(S.lay.sõidu || S.mode === 'vali')) return;
    const bb = map.getBounds().pad(0.1), byName = new Map();
    for (const w of S.teed.teed) { if (!w.n || SIDEW.has(w.h) || w.k === 'crossing') continue; if (!w.g.some(q => bb.contains(q))) continue; let len = 0; for (let i = 1; i < w.g.length; i++) len += map.distance(w.g[i - 1], w.g[i]); if (len < 40) continue; (byName.get(w.n) || byName.set(w.n, []).get(w.n)).push({ w, len }); }
    const z = map.getZoom(), fs = z >= 17 ? 14 : z >= 16 ? 12.5 : 11; let n = 0;
    for (const [name, arr] of byName) {
      arr.sort((a, b) => b.len - a.len);
      for (const { w } of arr.slice(0, z >= 17 ? 3 : 1)) {
        if (n++ > 220) return; let tot = 0; for (let i = 1; i < w.g.length; i++) tot += map.distance(w.g[i - 1], w.g[i]); let acc = 0, i0 = 1; for (; i0 < w.g.length - 1; i0++) { const d = map.distance(w.g[i0 - 1], w.g[i0]); if (acc + d >= tot / 2) break; acc += d; }
        const p0 = w.g[i0 - 1], p1 = w.g[i0], dd = map.distance(p0, p1) || 1, f = Math.max(0, Math.min(1, (tot / 2 - acc) / dd)), pos = [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f], a = map.latLngToContainerPoint(p0), b = map.latLngToContainerPoint(p1); let ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
        L.marker(pos, { pane: 'names', interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="rn" style="font-size:${fs}px;transform:translate(-50%,-50%) rotate(${ang.toFixed(1)}deg)">${E(name)}</div>` }) }).addTo(nameLayer);
      }
    }
  }
  // Ülekäigurajad: sebra (valge-must triibuline riba risti teega); suumiga kasvab päris mõõtmeni (~3 m lai)
  function drawZebra() {
    if (!zebraLayer) return; zebraLayer.clearLayers(); if (!S.lay.ülek || S.mode === 'vali' || !map) return;
    const z = map.getZoom(), lat0 = map.getCenter().lat, cos = Math.cos(lat0 * Math.PI / 180), mpp = 156543.03 * cos / Math.pow(2, z), px = m => m / mpp;
    const stripe = g => {
      if (z < 16) { L.polyline(g, { color: '#eab308', weight: 5, opacity: 0.95, dashArray: '3 3', interactive: false }).addTo(zebraLayer); return; }
      const W = Math.max(5, px(3)), st = Math.max(2, px(0.5));
      L.polyline(g, { color: '#1f2937', weight: W + 2, opacity: 0.85, lineCap: 'butt', interactive: false }).addTo(zebraLayer);
      L.polyline(g, { color: '#ffffff', weight: W, opacity: 1, lineCap: 'butt', dashArray: `${st} ${st}`, interactive: false }).addTo(zebraLayer);
    };
    const cw = S.teed ? S.teed.teed.filter(w => w.k === 'crossing') : [], mid = cw.map(w => w.g[Math.floor(w.g.length / 2)]);
    for (const w of cw) stripe(w.g);
    const roads = S.teed ? S.teed.teed.filter(w => !SIDEW.has(w.h) && w.k !== 'crossing') : [], kx = 111320 * cos, ky = 111320;
    for (const f of (S.kihid ? S.kihid.items : [])) {
      if (f.t !== 'ul' || !f.p) continue; if (mid.some(m => Math.abs(m[0] - f.p[0]) * ky < 12 && Math.abs(m[1] - f.p[1]) * kx < 12)) continue;
      let best = null, bd = 25;
      for (const r of roads) { const g = r.g; for (let i = 1; i < g.length; i++) { const ax = (g[i - 1][1] - f.p[1]) * kx, ay = (g[i - 1][0] - f.p[0]) * ky, bx = (g[i][1] - f.p[1]) * kx, by = (g[i][0] - f.p[0]) * ky, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)), d = Math.hypot(ax + dx * t, ay + dy * t); if (d < bd) { bd = d; best = [dx, dy]; } } }
      if (!best) { L.marker(f.p, { icon: mk('zb', '', 12), interactive: false }).addTo(zebraLayer); continue; }
      const L2 = Math.hypot(best[0], best[1]) || 1, nx = -best[1] / L2 * 3.5, ny = best[0] / L2 * 3.5;
      stripe([[f.p[0] - ny / ky, f.p[1] - nx / kx], [f.p[0] + ny / ky, f.p[1] + nx / kx]]);
    }
  }
  function restyleRoads() { if (S.layers) for (const pl of S.layers.values()) if (pl._w) pl.setStyle(roadStyle(pl._w)); }
  function drawRoads() {
    roadsLayer.clearLayers(); S.layers = new Map(); const vali = S.mode === 'vali', anyL = S.lay.sõidu || S.lay.kõnni || S.lay.ülek; if ((!vali && !anyL) || !S.teed) return;
    for (const w of S.teed.teed) {
      if (!vali) { const foot = SIDEW.has(w.h), cr = w.k === 'crossing'; if (cr || (foot ? !S.lay.kõnni : !S.lay.sõidu)) continue; }
      const pl = L.polyline(w.g, Object.assign(roadStyle(w), { lineCap: 'round' })).addTo(roadsLayer); S.layers.set(w.i, pl); pl._w = w;
      pl.bindTooltip(w.n || ({ footway: 'jalgtee / kõnnitee', cycleway: 'kergliiklustee', path: 'rada', pedestrian: 'jalakäijate tee' }[w.h] || w.h), { sticky: true });
      if (!vali) pl.options.interactive = false;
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
  async function paint(w) {
    const g = collect(w), nm = g.nimi || 'Nimetu teelõik', th = S.brush === 'auto' ? null : S.brush;
    if (S.edit && !S.edit.geom.length) return attach(S.edit, g, th);
    const c = candidates(nm), list = c.ex.length ? c.ex : c.pre;
    if (c.ex.length === 1) return attach(c.ex[0], g, th);
    if (list.length) { const l = await chooser(nm, list, !!th); if (l === 'uus') return create(g, nm, th); if (l) return attach(l, g, th); return; }
    if (!th) { S.sel = { nimi: nm, ways: g.ways, m: g.m }; showSel(); el('t_pan').innerHTML = editorHtml(); bindSide(); X.toast(`Nimekirjas pole „${nm}“. Vali pintsliks tehnika (värv) või täida vorm.`); return; }
    return create(g, nm, th);
  }
  async function attach(l, g, th) {
    const prev = { geom: l.geom, tehnikaId: l.tehnikaId || '' };
    try {
      await J('loik', { id: l.id, piirkondId: l.piirkondId, toolaadId: l.toolaadId, autoId: l.autoId, tehnikaId: th || l.tehnikaId || '', nimi: l.nimi, laius: l.laius, markus: l.markus, geom: g.ways.map(x => x.g) });
      S.undo = { kind: 'attach', id: l.id, nimi: l.nimi, prev, l }; S.edit = null; await reload();
      const t = D.tehnika.find(x => x.id === (th || l.tehnikaId)); X.toast(`${l.nr ? l.nr + '. ' : ''}${l.nimi} → ${t ? t.nimi : 'tehnikata'} (${fmtM(g.m)})`);
    } catch (e) { X.toast(e.message); }
  }
  async function create(g, nm, th) {
    try { const r = await J('loik', { piirkondId: S.piirkond, toolaadId: defaultTool(), tehnikaId: th || '', nimi: nm, geom: g.ways.map(x => x.g) }); S.undo = { kind: 'create', id: r.loik.id, nimi: nm }; await reload(); X.toast(`${nm} lisatud (${fmtM(g.m)})`); } catch (e) { X.toast(e.message); }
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
      <p>${ls.length} objekti${curArea() ? ' piirkonnas „' + E(curArea().nimi) + '“' : ''} · kaardil ${placed.length} (kokku ${fmtM(tot)}) · tehtud ${ls.filter(l => l.staatus === 'tehtud').length}</p>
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
  async function importDialog() {
    const pre = await J('eelseadistus');
    const m = modal(`<h2>Impordi objektide nimekiri</h2><p class="muted">Üks objekt reale: <code>nr; kõnnitee / tänav; masin; laius; märkus</code>. Objektid tulevad nimekirja märgiga ⚠ (kaardil määramata); klõpsa objektil ja seejärel kaardil tänaval, et see sinna paigutada. Masin „Džiip“ → roheline, „Hako / Avant“ → punane; küsimärgi, kaksiku või labidaga → segatöö / täpsustada (kollane).</p>
      <button id="i_k">Täida Keila kõnniteede nimekirjaga (PDF-ist, 58 objekti)</button><label>Nimekiri</label><textarea id="i_t" style="min-height:200px;width:100%;box-sizing:border-box;font-family:monospace;font-size:.8em"></textarea>
      <label>Tööliik</label><select id="i_l">${D.toolaadid.map(t => `<option value="${t.id}"${/kergliiklus/.test(t.nimi) ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select><div class="seg"><button class="pri" id="i_go">Impordi piirkonda „${E(curArea().nimi)}“</button></div>`);
    el('i_k').onclick = () => { el('i_t').value = pre.read.map(r => r.join('; ')).join('\n'); };
    el('i_go').onclick = async () => {
      const read = el('i_t').value.split('\n').map(x => x.trim()).filter(Boolean).map(x => { const c = x.split(';').map(y => y.trim()); return [c[0], c[1], c[2], c[3], c.slice(4).join('; ')]; });
      try { const r = await J('impordi', { piirkondId: S.piirkond, toolaadId: el('i_l').value, read, kirjeldus: el('i_t').value.includes('Keila') || pre.read.some(x => el('i_t').value.includes(x[1])) ? pre.kirjeldus : '' }); X.toast(`Imporditud ${r.lisatud}, vahele jäetud ${r.vahele}`); m.remove(); await reload(); } catch (er) { X.toast(er.message); }
    };
  }
  function descDialog() {
    const a = curArea(); const m = modal(`<h2>Töö kirjeldus – ${E(a.nimi)}</h2><textarea id="k_t" style="min-height:200px;width:100%;box-sizing:border-box" maxlength="1500">${E(a.kirjeldus || '')}</textarea><div class="seg"><button id="k_k">Täida Keila kirjeldusega</button><button class="pri" id="k_s">Salvesta</button></div>`);
    el('k_k').onclick = async () => { el('k_t').value = (await J('eelseadistus')).kirjeldus; };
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
  function typesDialog() {
    const m = modal(`<h2>Tööliigid</h2>${D.toolaadid.map(t => `<div class="li"><span style="flex:1">${E(t.nimi)} <small>${E(D.hooajad[t.hooaeg])}</small></span><button data-del="${t.id}">Kustuta</button></div>`).join('')}
      <h3>Lisa tööliik</h3><form id="t_f" class="row"><input id="t_n" placeholder="nt Kõnniteede lumelükkamine" style="flex:1"><select id="t_h">${Object.entries(D.hooajad).map(([k, v]) => `<option value="${k}">${E(v)}</option>`).join('')}</select><button class="pri">Lisa</button></form>`);
    m.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { try { await J('toolaad/' + b.dataset.del, undefined, 'DELETE'); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } });
    m.querySelector('#t_f').insertAdjacentHTML('afterend', `<h2 style="margin-top:18px">Tehnika ja värvid</h2>${D.tehnika.map(t => `<form class="row th_f" data-id="${t.id}" style="margin:4px 0"><input type="color" value="${E(t.varv)}" style="width:50px"><input value="${E(t.nimi)}" style="flex:1" maxlength="60"><button class="pri">Salvesta</button><button type="button" class="th_d">Kustuta</button></form>`).join('')}<form class="row th_f" style="margin:4px 0"><input type="color" value="#2563eb" style="width:50px"><input placeholder="Uus tehnika" style="flex:1" maxlength="60"><button class="pri">Lisa</button></form>`);
    m.querySelectorAll('.th_f').forEach(f => { f.onsubmit = async e => { e.preventDefault(); try { await J('tehnika', { id: f.dataset.id, varv: f.children[0].value, nimi: f.children[1].value }); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } }; const d = f.querySelector('.th_d'); if (d) d.onclick = async () => { if (!confirm('Kustutad tehnika? Lõigud jäävad ilma tehnikata.')) return; try { await J('tehnika/' + f.dataset.id, undefined, 'DELETE'); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } }; });
    el('t_f').onsubmit = async e => { e.preventDefault(); try { await J('toolaad', { nimi: el('t_n').value, hooaeg: el('t_h').value }); await reload(); typesDialog(); } catch (er) { X.toast(er.message); } };
  }
  async function histDialog() {
    const r = await J('ajalugu'); modal(`<h2>Muudatuste ajalugu</h2>${r.ajalugu.map(h => `<div class="li" style="cursor:default"><span style="flex:1"><b>${E(h.tegevus)}</b> ${E(h.info)}<small>${E(h.kes)} · ${fmtT(h.t)}</small></span></div>`).join('') || '<p class="muted">Tühi.</p>'}`);
  }
  root.RPETOO = { view, destroy };
})(window);
