// Tööportaal: tööjaotus kaardil (Leaflet). Planeerija valib tänava kaardil ja määrab sellele tööliigi ning auto (värv),
// vaataja näeb kogu kaarti, juht näeb ainult oma auto lõike ja märgib need tehtuks.
(function (root) {
  'use strict';
  let X = null, D = null, map = null, roadsLayer = null, segLayer = null, selLayer = null, drawLayer = null, baseLayers = null;
  const S = { piirkond: '', toolaad: '', varvi: 'tehnika', mode: 'vaata', sel: null, draw: [], teed: null, edit: null, base: 'orto' };
  const E = s => X.esc(s);
  const el = id => document.getElementById(id);
  const J = (p, body, method) => X.api('too/' + p, body === undefined ? {} : { method: method || 'POST', body });
  const fmtT = s => { const d = new Date(s); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const carOf = id => D.autod.find(a => a.id === id);
  const carName = a => a ? `${a.nimi}${a.number ? ' ' + a.number : ''}` : 'Määramata';
  const thOf = l => { const c = carOf(l.autoId); const id = l.tehnikaId || (c && c.tehnikaId); return D.tehnika.find(t => t.id === id); };
  const colorOf = l => S.varvi === 'staatus' ? (l.staatus === 'tehtud' ? '#16a34a' : '#dc2626') : S.varvi === 'tehnika' ? (thOf(l) || carOf(l.autoId) || { varv: '#9ca3af' }).varv : (carOf(l.autoId) ? carOf(l.autoId).varv : '#9ca3af');
  const canEdit = () => D && D.roll.muuda;
  const css = `<style>
  .tw{display:grid;grid-template-columns:350px 1fr;height:calc(100vh - 118px);min-height:520px}
  .tw aside{overflow:auto;padding:10px 12px;background:#fff;border-right:1px solid #e3e6ea}
  .tw #tmap{height:100%;width:100%;background:#cfd6dd}
  .tw h3{margin:12px 0 6px;font-size:.95em}.tw label{display:block;font-size:.85em;margin:6px 0 2px;font-weight:600}
  .tw select,.tw input[type=text],.tw input[type=number],.tw input:not([type]){width:100%;box-sizing:border-box}
  .tw .seg{display:flex;gap:4px;flex-wrap:wrap;margin:4px 0}.tw .seg button.on{background:#1b1d20;color:#fff}
  .tw .lg{display:flex;align-items:center;gap:6px;margin:2px 0;font-size:.9em}.tw .cw{width:14px;height:14px;border-radius:3px;display:inline-block;border:1px solid #0003}
  .tw .li{display:flex;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid #eef0f3;cursor:pointer}.tw .li:hover{background:#f6f7f9}.tw .li.done b{text-decoration:line-through;opacity:.6}
  .tw .li small{color:#66707a;display:block}.tw .box{border:1px solid #e3e6ea;border-radius:8px;padding:8px;margin:8px 0;background:#fafbfc}
  .tw .big{padding:10px 14px;font-size:1em}.tw .row2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  @media(max-width:800px){.tw{grid-template-columns:1fr;grid-template-rows:46vh auto;height:auto}.tw #tmap{height:46vh;order:-1}}
  </style>`;

  async function view(ctx) {
    X = ctx; destroy();
    X.app.innerHTML = `${css}<p class="pad">Laen…</p>`;
    D = await J('andmed');
    if (!S.piirkond || !D.piirkonnad.some(p => p.id === S.piirkond)) S.piirkond = (D.piirkonnad[0] || {}).id || '';
    if (S.toolaad && !D.toolaadid.some(t => t.id === S.toolaad)) S.toolaad = '';
    ensureLeaflet(() => { drawShell(); initMap(); refreshMap(true); });
  }
  function destroy() { if (map) { try { map.remove(); } catch (e) { /* */ } } map = roadsLayer = segLayer = selLayer = drawLayer = null; S.sel = null; S.draw = []; S.mode = 'vaata'; S.teed = null; S.edit = null; }
  function ensureLeaflet(cb) {
    if (root.L) return cb();
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/leaflet/leaflet.css'; document.head.appendChild(l);
    const s = document.createElement('script'); s.src = 'vendor/leaflet/leaflet.js'; s.onload = cb; s.onerror = () => { X.app.innerHTML = '<p class="pad">Kaardiraamatukogu laadimine ebaõnnestus.</p>'; }; document.head.appendChild(s);
  }
  const curArea = () => D.piirkonnad.find(p => p.id === S.piirkond);
  const visible = () => D.loigud.filter(l => l.piirkondId === S.piirkond && (!S.toolaad || l.toolaadId === S.toolaad));

  // ---------- kest ----------
  function drawShell() {
    const ed = canEdit();
    X.app.innerHTML = `${css}<div class="tw"><aside id="tside"></aside><div id="tmap"></div></div>`;
    side();
  }
  function side() {
    const ed = canEdit(), a = curArea(), ls = visible();
    const legend = D.autod.map(c => ({ c, n: ls.filter(l => l.autoId === c.id).length })).filter(x => x.n || ed);
    const unassigned = ls.filter(l => !l.autoId).length;
    el('tside').innerHTML = `
      <label for="t_p">Piirkond</label>
      <div class="row2" style="grid-template-columns:1fr auto"><select id="t_p">${D.piirkonnad.length ? D.piirkonnad.map(p => `<option value="${p.id}"${p.id === S.piirkond ? ' selected' : ''}>${E(p.nimi)}</option>`).join('') : '<option value="">– piirkondi pole –</option>'}</select>${ed ? '<button id="t_np" title="Lisa piirkond">+</button>' : ''}</div>
      <div class="seg" id="t_chips">${D.piirkonnad.map(p => `<button data-pc="${p.id}" class="${p.id === S.piirkond ? 'on' : ''}">${E(p.nimi)}</button>`).join('')}</div>
      <label for="t_t">Tööliik</label><select id="t_t"><option value="">Kõik tööliigid</option>${['talv', 'suvi', 'aastaring'].map(h => { const g = D.toolaadid.filter(t => t.hooaeg === h); return g.length ? `<optgroup label="${E(D.hooajad[h])}">${g.map(t => `<option value="${t.id}"${t.id === S.toolaad ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>
      <div class="seg"><button data-v="tehnika" class="${S.varvi === 'tehnika' ? 'on' : ''}">Tehnika järgi</button><button data-v="auto" class="${S.varvi === 'auto' ? 'on' : ''}">Auto järgi</button><button data-v="staatus" class="${S.varvi === 'staatus' ? 'on' : ''}">Tehtud / ootel</button></div>
      <div class="seg" id="t_base">${[['orto', 'Ortofoto + nimed'], ['kaart', 'Maa-ameti kaart'], ['osm', 'OSM']].map(([k, t]) => `<button data-b="${k}" class="${S.base === k ? 'on' : ''}">${t}</button>`).join('')}<button id="t_loc" title="Minu asukoht">📍</button></div>
      <div id="t_pan"></div>
      ${a && a.kirjeldus ? `<details class="box"><summary><b>Töö kirjeldus</b></summary><p style="white-space:pre-wrap;font-size:.85em;margin:6px 0">${E(a.kirjeldus)}</p></details>` : ''}${ed && a ? '<div class="seg"><button id="t_imp">Impordi nimekiri…</button><button id="t_desc">Muuda kirjeldust</button></div>' : ''}
      <h3>Tehnika</h3>${D.tehnika.map(t => ({ t, n: ls.filter(l => (thOf(l) || {}).id === t.id).length })).map(({ t, n }) => `<div class="lg"><span class="cw" style="background:${S.varvi === 'tehnika' ? E(t.varv) : '#ccc'}"></span><b>${E(t.nimi)}</b><span style="margin-left:auto">${n}</span></div>`).join('')}
      <h3>Autod</h3>${legend.map(({ c, n }) => `<div class="lg"><span class="cw" style="background:${S.varvi === 'auto' ? E(c.varv) : '#ccc'}"></span><span><b>${E(c.nimi)}</b> ${E(c.number)} <small>${E(c.liik || '')}</small></span><span style="margin-left:auto">${n}</span></div>`).join('')}${unassigned ? `<div class="lg"><span class="cw" style="background:#9ca3af"></span>Määramata<span style="margin-left:auto">${unassigned}</span></div>` : ''}
      ${ed ? '<div class="seg"><button id="t_car">Autod…</button><button id="t_tl">Tööliigid…</button></div>' : ''}
      <h3>Lõigud (${ls.length})</h3><div id="t_list">${ls.sort((x, y) => x.jrk - y.jrk).map(l => `<div class="li${l.staatus === 'tehtud' ? ' done' : ''}" data-l="${l.id}"><span class="cw" style="background:${colorOf(l)}"></span><span style="flex:1"><b>${l.nr ? E(l.nr) : l.jrk}. ${E(l.nimi)}</b>${l.geom.length ? '' : ' <span title="Kaardil määramata">⚠</span>'}<small>${E(carName(carOf(l.autoId)))}${l.laius ? ' · ' + String(l.laius).replace('.', ',') + ' m' : ''}${l.pikkus ? ' · ' + l.pikkus + ' m' : ''}${l.markus ? ' · ' + E(l.markus) : ''}</small></span><input type="checkbox" class="t_done" data-l="${l.id}" ${l.staatus === 'tehtud' ? 'checked' : ''} ${(ed || D.roll.juht) ? '' : 'disabled'} title="Tehtud" aria-label="Tehtud"></div>`).join('') || '<p class="muted">Lõike pole.</p>'}</div>
      <div class="seg" style="margin-top:10px">${a && (ed || D.roll.kaik) ? `<a class="btn" id="t_pdf" href="/api/too/pdf?piirkond=${S.piirkond}${S.toolaad ? '&toolaad=' + S.toolaad : ''}">PDF väljavõte</a>` : ''}${ed || D.roll.kaik ? '<button id="t_hist">Ajalugu</button>' : ''}</div>`;
    const sidePan = el('t_pan'); sidePan.innerHTML = editorHtml();
    bindSide();
  }
  function editorHtml() {
    if (!canEdit()) return D.roll.juht ? '<p class="muted">Sa näed ainult oma auto lõike. Märgi tehtud töö linnukesega.</p>' : '';
    const a = curArea(); if (!a) return '<div class="box">Alusta: lisa piirkond nupust <b>+</b>.</div>';
    const modes = `<div class="seg"><button data-m="vaata" class="${S.mode === 'vaata' ? 'on' : ''}">Vaata</button><button data-m="vali" class="${S.mode === 'vali' ? 'on' : ''}">Vali tänav</button><button data-m="joonista" class="${S.mode === 'joonista' ? 'on' : ''}">Joonista</button></div>`;
    let box = '';
    if (S.mode === 'vali' && !S.teed) box = '<div class="box">Laen tänavaid…</div>';
    if ((S.mode === 'vali' && S.sel) || S.edit || (S.mode === 'joonista' && S.draw.length > 1)) {
      const e = S.edit, nm = e ? e.nimi : (S.sel ? S.sel.nimi : ''), tl = e ? e.toolaadId : (S.toolaad || (D.toolaadid[0] || {}).id), au = e ? e.autoId : (S.lastCar || '');
      box = `<div class="box"><b>${e ? 'Muuda lõiku' : 'Uus lõik'}</b>${S.sel ? `<div class="muted">${S.sel.ways.length} teelõiku, ~${S.sel.m} m. Shift+klõps lisab/eemaldab teelõigu.</div>` : ''}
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
    el('t_p').onchange = e => { S.piirkond = e.target.value; S.teed = null; S.sel = null; S.edit = null; refreshMap(true); side(); };
    el('t_t').onchange = e => { S.toolaad = e.target.value; refreshMap(); side(); };
    document.querySelectorAll('#tside [data-v]').forEach(b => b.onclick = () => { S.varvi = b.dataset.v; refreshMap(); side(); });
    document.querySelectorAll('#t_base [data-b]').forEach(b => b.onclick = () => { S.base = b.dataset.b; setBase(); side(); });
    el('t_loc').onclick = () => map.locate({ setView: true, maxZoom: 17 });
    document.querySelectorAll('#tside [data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
    document.querySelectorAll('#t_list .li').forEach(r => r.onclick = e => { if (e.target.classList.contains('t_done')) return; focusLoik(r.dataset.l); });
    document.querySelectorAll('.t_done').forEach(c => c.onchange = async () => { try { await J('tehtud/' + c.dataset.l, { tehtud: c.checked }); await reload(); } catch (er) { X.toast(er.message); c.checked = !c.checked; } });
    document.querySelectorAll('#t_chips [data-pc]').forEach(b => b.onclick = () => { S.piirkond = b.dataset.pc; S.teed = null; S.sel = null; S.edit = null; refreshMap(true); side(); });
    if (el('t_np')) el('t_np').onclick = areaDialog;
    if (el('t_imp')) el('t_imp').onclick = importDialog;
    if (el('t_desc')) el('t_desc').onclick = descDialog;
    if (el('t_car')) el('t_car').onclick = carsDialog;
    if (el('t_tl')) el('t_tl').onclick = typesDialog;
    if (el('t_hist')) el('t_hist').onclick = histDialog;
    if (el('e_s')) el('e_s').onclick = saveLoik;
    if (el('e_c')) el('e_c').onclick = () => { S.sel = null; S.edit = null; S.draw = []; refreshMap(); side(); };
    if (el('e_d')) el('e_d').onclick = async () => { if (!confirm('Kustutad lõigu?')) return; try { await J('loik/' + S.edit.id, undefined, 'DELETE'); S.edit = null; await reload(); } catch (er) { X.toast(er.message); } };
    if (el('d_undo')) el('d_undo').onclick = () => { S.draw.pop(); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
    if (el('d_clr')) el('d_clr').onclick = () => { S.draw = []; drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); };
  }
  async function reload() { D = await J('andmed'); refreshMap(); side(); }

  // ---------- kaart ----------
  // Maa-ameti WMS (fotokaart, kaart) toetab ainult L-EST97 (EPSG:3301), seega kasutame sama teenuse Web Mercatori plaate (TMS, „@GMC“).
  const MA = (kiht, extra) => L.tileLayer(`https://tiles.maaamet.ee/tm/tms/1.0.0/${kiht}@GMC/{z}/{x}/{y}.png&ASUTUS=MAAAMET&KESKKOND=LIVE&IS=TMSNAIDE`, Object.assign({ tms: true, maxZoom: 20, maxNativeZoom: 18, attribution: 'Kaardiandmed: Maa- ja Ruumiamet' }, extra || {}));
  function mkBase() {
    const custom = D.tile;
    return {
      orto: custom ? L.tileLayer(custom, { maxZoom: 20, attribution: 'Kaardiandmed: Maa- ja Ruumiamet' }) : L.layerGroup([MA('foto'), MA('hybriid', { opacity: 0.95 })]),
      kaart: MA('kaart'),
      osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' })
    };
  }
  function setBase() { Object.values(baseLayers).forEach(l => map.removeLayer(l)); baseLayers[S.base].addTo(map); watchTiles(); }
  // Kui Maa-ameti plaadid ei lae (ei ole võrku, teenus muutunud), lülitub kaart ise OSM-ile
  function watchTiles() {
    if (S.base === 'osm') return; let ok = 0, bad = 0; const layers = [];
    baseLayers[S.base].eachLayer ? baseLayers[S.base].eachLayer(l => layers.push(l)) : layers.push(baseLayers[S.base]);
    for (const l of layers) { l.on('tileload', () => { ok++; }); l.on('tileerror', () => { bad++; if (bad >= 8 && ok === 0 && S.base !== 'osm') { S.base = 'osm'; setBase(); side(); X.toast('Maa-ameti kaart ei laadi – lülitasin OpenStreetMapile.'); } }); }
  }
  function initMap() {
    map = L.map('tmap', { zoomControl: true, preferCanvas: true }).setView([58.7, 25.3], 7);
    baseLayers = mkBase(); setBase();
    roadsLayer = L.layerGroup().addTo(map); segLayer = L.layerGroup().addTo(map); selLayer = L.layerGroup().addTo(map); drawLayer = L.layerGroup().addTo(map);
    map.on('click', e => { if (S.mode === 'joonista' && canEdit()) { S.draw.push([e.latlng.lat, e.latlng.lng]); drawTemp(); el('t_pan').innerHTML = editorHtml(); bindSide(); } });
    map.on('locationerror', () => X.toast('Asukohta ei saa määrata'));
  }
  function refreshMap(fit) {
    if (!map) return;
    const a = curArea(); if (a && fit) map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
    segLayer.clearLayers();
    for (const l of visible().filter(x => x.geom.length)) {
      const done = l.staatus === 'tehtud';
      const pl = L.polyline(l.geom, { color: colorOf(l), weight: 6, opacity: done ? 0.55 : 0.92, dashArray: done && S.varvi === 'auto' ? '2 8' : null, lineCap: 'round' }).addTo(segLayer);
      pl.bindTooltip(`${l.jrk}. ${l.nimi} · ${carName(carOf(l.autoId))}${done ? ' ✔' : ''}`, { sticky: true });
      pl.on('click', ev => { L.DomEvent.stopPropagation(ev); if (S.mode === 'vali' && canEdit() && ev.originalEvent.shiftKey) return; focusLoik(l.id, true); });
    }
    drawRoads();
  }
  async function focusLoik(id, fromMap) {
    const l = D.loigud.find(x => x.id === id); if (!l) return;
    if (!l.geom.length) { if (!canEdit()) return; await setMode('vali'); S.edit = l; side(); X.toast('Klõpsa kaardil tänaval, mis sellele objektile vastab'); return; }
    if (!fromMap) map.fitBounds(L.polyline(l.geom).getBounds().pad(0.3));
    if (canEdit()) { S.edit = l; S.sel = null; S.draw = []; side(); }
    else L.popup().setLatLng(L.polyline(l.geom).getBounds().getCenter()).setContent(`<b>${E(l.nimi)}</b><br>${E(carName(carOf(l.autoId)))}`).openOn(map);
  }
  async function setMode(m) {
    S.mode = m; S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers();
    side(); drawRoads();
    if (m === 'vali' && !S.teed && curArea()) { try { const t = await J('teed?piirkond=' + S.piirkond); S.teed = t; drawRoads(); side(); } catch (e) { X.toast(e.message); S.mode = 'vaata'; side(); } }
  }
  function drawRoads() {
    roadsLayer.clearLayers(); if (S.mode !== 'vali' || !S.teed) return;
    const rend = L.canvas({ tolerance: 8 });
    for (const w of S.teed.teed) {
      const foot = ['footway', 'cycleway', 'path', 'pedestrian'].includes(w.h);
      const pl = L.polyline(w.g, { color: foot ? '#f5d90a' : '#ffffff', weight: foot ? 2 : 3, opacity: 0.75, renderer: rend }).addTo(roadsLayer);
      pl.on('mouseover', () => pl.setStyle({ color: '#38bdf8', weight: 5, opacity: 1 })); pl.on('mouseout', () => pl.setStyle({ color: foot ? '#f5d90a' : '#ffffff', weight: foot ? 2 : 3, opacity: 0.75 }));
      if (w.n || w.h) pl.bindTooltip(w.n || ({ footway: 'jalgtee / kõnnitee', cycleway: 'kergliiklustee', path: 'rada' }[w.h] || w.h), { sticky: true });
      pl.on('click', ev => { L.DomEvent.stopPropagation(ev); pickWay(w, ev.originalEvent.shiftKey || ev.originalEvent.ctrlKey || ev.originalEvent.metaKey); });
    }
  }
  function pickWay(w, add) {
    const all = S.teed.teed;
    if (add && S.sel) { const i = S.sel.ways.findIndex(x => x.i === w.i); if (i >= 0) S.sel.ways.splice(i, 1); else S.sel.ways.push(w); }
    else S.sel = { nimi: w.n || 'Nimetu teelõik', ways: w.n ? all.filter(x => x.n === w.n) : [w] };
    if (!S.sel.ways.length) S.sel = null; else S.sel.m = Math.round(S.sel.ways.reduce((s, x) => s + len(x.g), 0));
    if (!(S.edit && !S.edit.geom.length)) S.edit = null; showSel(); el('t_pan').innerHTML = editorHtml(); bindSide();
  }
  const len = g => { let s = 0; for (let i = 1; i < g.length; i++) s += map.distance(g[i - 1], g[i]); return s; };
  function showSel() { selLayer.clearLayers(); if (!S.sel) return; for (const w of S.sel.ways) L.polyline(w.g, { color: '#0ea5e9', weight: 8, opacity: 0.9 }).addTo(selLayer); }
  function drawTemp() { drawLayer.clearLayers(); if (S.draw.length) { L.polyline(S.draw, { color: '#0ea5e9', weight: 5, dashArray: '6 6' }).addTo(drawLayer); S.draw.forEach(p => L.circleMarker(p, { radius: 4, color: '#0ea5e9' }).addTo(drawLayer)); } }

  async function saveLoik() {
    const e = S.edit; const body = { id: e ? e.id : undefined, piirkondId: S.piirkond, toolaadId: el('e_t').value, autoId: el('e_a').value, tehnikaId: el('e_h').value, nimi: el('e_n').value, laius: el('e_w').value, markus: el('e_m').value };
    if (!e) body.geom = S.mode === 'joonista' ? [S.draw] : S.sel.ways.map(w => w.g);
    else if (!e.geom.length) { if (!S.sel) return X.toast('Vali kaardilt tänav (klõps tänaval)'); body.geom = S.sel.ways.map(w => w.g); }
    try { await J('loik', body); S.lastCar = body.autoId; S.lastTh = body.tehnikaId; X.toast('Lõik salvestatud'); S.sel = null; S.edit = null; S.draw = []; selLayer.clearLayers(); drawLayer.clearLayers(); await reload(); drawRoads(); } catch (er) { X.toast(er.message); }
  }

  // ---------- dialoogid (paneel kaardi kohal) ----------
  function modal(html) {
    let m = el('t_modal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 't_modal'; m.style.cssText = 'position:fixed;inset:0;background:#0006;z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `<div style="background:#fff;border-radius:10px;max-width:640px;width:100%;max-height:88vh;overflow:auto;padding:18px"><div style="text-align:right"><button id="m_x" aria-label="Sulge">✕</button></div>${html}</div>`;
    document.body.appendChild(m); m.onclick = e => { if (e.target === m) m.remove(); }; el('m_x').onclick = () => m.remove(); return m;
  }
  function areaDialog() {
    const m = modal(`<h2>Piirkonnad</h2>${D.piirkonnad.map(p => `<div class="li" data-pid="${p.id}" style="cursor:default"><span style="flex:1"><b>${E(p.nimi)}</b></span><button data-act="go">Ava</button><button data-act="frame" title="Kasuta kaardi praegust kaadrit">Uuenda kaadriga</button><button data-act="ren">Nimeta</button><button data-act="del">Kustuta</button></div>`).join('') || '<p class="muted">Piirkondi pole veel.</p>'}<h3>Lisa uus piirkond</h3><p class="muted">Otsi linn, vald või maakond. Tänavaandmed laaditakse OpenStreetMapist (kuni ~25 × 35 km ala korraga).</p><form id="a_f" class="row"><input id="a_q" placeholder="nt Keila" style="flex:1"><button class="pri">Otsi</button></form><div id="a_r"></div>
      <p>Kiirvalik (praegused tööpiirkonnad):</p><div class="seg"><button data-q="Keila" data-b="59.285,24.37,59.325,24.46">Keila linn</button><button data-q="Viimsi vald" data-b="59.46,24.75,59.58,24.98">Viimsi vald</button></div><hr><p>Või kasuta kaardi praegust kaadrit:</p><div class="row"><input id="a_n" placeholder="Piirkonna nimi" style="flex:1"><button id="a_cur">Salvesta kaader piirkonnana</button></div>`);
    const save = async (nimi, bbox) => { try { const r = await J('piirkond', { nimi, bbox, zoom: map.getZoom() }); S.piirkond = r.piirkond.id; S.teed = null; m.remove(); await reload(); refreshMap(true); } catch (er) { X.toast(er.message); } };
    m.querySelectorAll('[data-pid]').forEach(row => row.querySelectorAll('button').forEach(b => b.onclick = async () => {
      const p = D.piirkonnad.find(x => x.id === row.dataset.pid); const act = b.dataset.act;
      try {
        if (act === 'go') { S.piirkond = p.id; S.teed = null; m.remove(); refreshMap(true); side(); return; }
        if (act === 'frame') { const bb = map.getBounds(); await J('piirkond', { id: p.id, nimi: p.nimi, bbox: [bb.getSouth(), bb.getWest(), bb.getNorth(), bb.getEast()], zoom: map.getZoom() }); S.teed = null; X.toast('Kaader salvestatud'); }
        if (act === 'ren') { const n = prompt('Piirkonna uus nimi:', p.nimi); if (!n) return; await J('piirkond', { id: p.id, nimi: n }); }
        if (act === 'del') { if (!confirm(`Kustutad piirkonna „${p.nimi}“?`)) return; await J('piirkond/' + p.id, undefined, 'DELETE'); if (S.piirkond === p.id) S.piirkond = ''; }
        await reload(); if (!S.piirkond && D.piirkonnad[0]) S.piirkond = D.piirkonnad[0].id; refreshMap(true); side(); areaDialog();
      } catch (er) { X.toast(er.message); }
    }));
    el('a_f').onsubmit = async e => { e.preventDefault(); el('a_r').innerHTML = 'Otsin…'; try { const r = await J('otsi?q=' + encodeURIComponent(el('a_q').value)); el('a_r').innerHTML = r.tulemused.map((t, i) => `<div class="li" data-i="${i}">${E(t.nimi)}</div>`).join('') || 'Ei leidnud.'; el('a_r').querySelectorAll('.li').forEach(d => d.onclick = () => save(r.tulemused[d.dataset.i].nimi.split(',')[0], r.tulemused[d.dataset.i].bbox)); } catch (er) { el('a_r').innerHTML = E(er.message); } };
    m.querySelectorAll('[data-q]').forEach(b => b.onclick = () => save(b.dataset.q, b.dataset.b.split(',').map(Number)));
    el('a_cur').onclick = () => { const b = map.getBounds(); save(el('a_n').value, [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]); };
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
