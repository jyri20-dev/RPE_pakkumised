// Kaardikiht „Autod reaalajas (GPS)“ näitab Navireci või juhi telefoni asukohta. Päeva jälg tuleb Navirecist.
// too.js kutsub: RPETOO_GPS.sync(api, sees) kihi lülitamisel/kaardi vahetumisel, RPETOO_GPS.destroy() vaatest lahkudes, RPETOO_GPS.count() kihtide loendi jaoks.
(function () {
  'use strict';
  const root = window;
  const CSS = `
.gp-mk{background:none;border:0}
.gp-mk .gp-b{position:relative;width:34px;height:34px;display:grid;place-items:center}
.gp-mk .gp-ar{width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:20px solid var(--c);filter:drop-shadow(0 0 2px #fff) drop-shadow(0 1px 3px #0007)}
.gp-mk .gp-dot{width:16px;height:16px;border-radius:50%;background:var(--c);border:3px solid #fff;box-shadow:0 1px 5px #0006}
.gp-mk.old{opacity:.55}
.gp-mk .gp-nm{position:absolute;left:30px;top:6px;white-space:nowrap;font:600 12px/1.2 system-ui,sans-serif;color:#17202b;background:#fffe;border:1px solid var(--c);border-radius:5px;padding:1px 5px;box-shadow:0 1px 3px #0003}
.gp-pop b{display:block}
.gp-pop small{color:#5b6673}
.mk.gp{background:#0284c7}`;
  let api = null, mapRef = null, layer = null, trails = null, timer = 0, trailT = 0, gen = 0, cars = [], first = true;

  function css() { if (document.getElementById('gp-css')) return; const s = document.createElement('style'); s.id = 'gp-css'; s.textContent = CSS; document.head.appendChild(s); }
  const hm = ms => { const d = new Date(ms), z = n => String(n).padStart(2, '0'); return `${z(d.getHours())}:${z(d.getMinutes())}`; };
  const ago = ms => { const m = Math.round((Date.now() - ms) / 60e3); return m < 1 ? 'praegu' : m < 60 ? m + ' min tagasi' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min tagasi'; };
  function color(c) { const a = api && api.carColor ? api.carColor(c.autoId) : ''; return a || '#0284c7'; }

  function draw() {
    if (!layer || !mapRef || !api) return;
    layer.clearLayers();
    for (const c of cars) {
      if (api.visible && !api.visible(c.autoId)) continue;
      const l = c.asukoht; if (!l) continue;
      const phone = c.allikas === 'telefon', age = Date.now() - l.ms;
      if (phone && age >= 60_000) continue;
      const old = age > 10 * 60e3, moving = l.speed >= 3 && !old, col = '#174389', E = api.E;
      const icon = L.divIcon({ className: 'gp-mk' + (old ? ' old' : ''), iconSize: [34, 34], iconAnchor: [17, 17],
        html: `<div class="gp-b" style="--c:${E(col)}">${moving ? `<div class="gp-ar" style="transform:rotate(${Math.round(l.heading || 0)}deg)"></div>` : '<div class="gp-dot"></div>'}<span class="gp-nm">${(window.rpeCarIcons?.[api.carIcon?.(c.autoId)] || "🚗").split(" ")[0]} ${E(phone ? (c.juht || c.auto) + ' · telefon' : c.auto)}${moving ? ' · ' + Math.round(l.speed) + ' km/h' : ''}</span></div>` });
      const detail = phone
        ? `Juhi telefon · ${E(c.juht)}${Number.isFinite(l.accuracy) ? `<br><small>Täpsus ±${l.accuracy} m</small>` : ''}`
        : `${Number.isFinite(l.speed) ? Math.round(l.speed) + ' km/h' : 'Kiirus teadmata'} · Süüde ${c.syyde === 1 ? 'sees' : c.syyde === 0 ? 'väljas' : 'teadmata'}${c.tooSignaal ? '<br>' + E(c.tooSignaal) : ''}`;
      L.marker([l.lat, l.lon], { icon, pane: 'map-points', zIndexOffset: 800, title: c.auto + (c.reg ? ' ' + c.reg : '') })
        .bindPopup(`<div class="gp-pop"><b>${E(c.auto)}</b>${c.reg ? `<small>${E(c.reg)}</small><br>` : ''}${detail}<br><small>Viimane signaal ${hm(l.ms)} (${ago(l.ms)})</small></div>`)
        .addTo(layer);
    }
  }
  async function pullTrails() {
    if (!trails || !api?.trail) return;
    const current = trails;
    try {
      const j = await api.J('gps/jalg');
      if (trails !== current || !api?.trail) return;
      trails.clearLayers();
      for (const [id, pts] of Object.entries(j.jäljed || {})) { if (pts.length < 2 || (api.visible && !api.visible(id))) continue; const col = api.carColor ? api.carColor(id) || '#0284c7' : '#0284c7'; L.polyline(pts, { pane: 'map-areas', color: col, weight: 3.5, opacity: .6, dashArray: '2 7', lineCap: 'round', interactive: false }).addTo(trails); }
    } catch (e) { /* jälg pole oluline */ }
  }
  async function pull(my) {
    try {
      const j = await api.J('gps/asukohad'); if (my !== gen) return;
      cars = j.autod || []; draw();
      const shown = cars.filter(c => !api.visible || api.visible(c.autoId));
      if (first && shown.length && mapRef) { first = false; const b = L.latLngBounds(shown.map(c => [c.asukoht.lat, c.asukoht.lon])); if (!mapRef.getBounds().intersects(b)) mapRef.fitBounds(b.pad(0.4), { maxZoom: 15 }); }
    } catch (e) { if (my === gen && cars.some(car => car.allikas === 'telefon' && Date.now() - car.asukoht.ms >= 60_000)) draw(); }
  }
  function stop() { gen++; if (timer) clearInterval(timer); if (trailT) clearInterval(trailT); timer = trailT = 0; if (layer && mapRef) { try { mapRef.removeLayer(layer); mapRef.removeLayer(trails); } catch (e) { /* kaart kadunud */ } } layer = trails = null; cars = []; }
  function sync(a, on) {
    api = a; css(); const m = a.map();
    if (!on || !m) { if (layer) stop(); mapRef = m; first = true; return; }
    if (layer && mapRef === m) {
      if (!a.trail) trails.clearLayers();
      else { trails.clearLayers(); pullTrails(); }
      draw();
      return;
    }
    stop(); mapRef = m; first = true;
    trails = L.layerGroup().addTo(m); layer = L.layerGroup().addTo(m);
    const my = ++gen; pull(my); pullTrails();
    timer = setInterval(() => { if (!document.hidden) pull(my); }, 5000); trailT = setInterval(() => { if (!document.hidden) pullTrails(); }, 30000);
  }
  // Taustavaatleja: kui server on lõike automaatselt märkinud (või lähtestanud), laeb kaart andmed uuesti (kaardikiht ei pea sees olema)
  let watchT = 0, seen = null;
  function watch(a) {
    api = a; if (watchT) return; seen = null;
    const tick = async () => { if (document.hidden || !api) return; try { const j = await api.J('gps'); if (!j.on) return; if (seen !== null && j.märge > seen && api.reload) await api.reload(); seen = j.märge; } catch (e) { /* hiljem */ } };
    tick(); watchT = setInterval(tick, 30000);
  }
  root.RPETOO_GPS = { sync, watch, destroy() { stop(); if (watchT) clearInterval(watchT); watchT = 0; seen = null; api = mapRef = null; }, count: () => cars.length || '' };
})();
