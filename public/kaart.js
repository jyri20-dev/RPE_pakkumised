// Avalik kaart: näeb ilma sisselogimiseta tänavaid ja värve (ei näita autosid, töötajaid ega märkusi).
(async () => {
  const container = document.getElementById('map');
  const message = (copy) => {
    const node = document.createElement('p');
    node.setAttribute('role', 'status');
    node.textContent = copy;
    document.getElementById('bar').appendChild(node);
  };
  if (!globalThis.L) { message('Kaardiraamatukogu ei laadinud. Värskenda lehte.'); return; }
  let D;
  try {
    const response = await fetch('/api/kaart/avalik', { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    D = await response.json();
  } catch (e) { message('Kaardi andmeid ei saanud laadida. Värskenda lehte.'); return; }
  const map = L.map(container), esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  new ResizeObserver(() => map.invalidateSize()).observe(container);
  const mapKeyNeedsOrigin = id => ['maptiler', 'stadia', 'here', 'thunderforest', 'mapbox', 'oma'].includes(id) ? 'strict-origin' : false;
  const ls = D.taust.kihid.map(k => L.tileLayer(k.url, { tms: !!k.tms, maxZoom: 20, maxNativeZoom: k.nz || 19, subdomains: k.sub || 'abc', opacity: k.op ?? 1, attribution: D.taust.attr, referrerPolicy: mapKeyNeedsOrigin(D.taust.id) }));
  const main = L.layerGroup(ls);
  const backup = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap, © CARTO' });
  if (ls[0]) {
    let loaded = false, failed = false;
    ls[0].on('loading', () => { loaded = failed = false; });
    ls[0].on('tileload', () => { loaded = true; });
    ls[0].on('tileerror', () => { failed = true; });
    ls[0].on('load', () => {
      if (!failed || loaded || !map.hasLayer(main)) return;
      map.removeLayer(main);
      backup.addTo(map).bringToBack();
    });
    main.addTo(map);
  } else backup.addTo(map);
  const layer = L.layerGroup().addTo(map), sel = document.getElementById('p');
  sel.innerHTML = D.piirkonnad.map(p => `<option value="${esc(p.id)}">${esc(p.nimi)}</option>`).join('');
  const draw = (fit) => {
    layer.clearLayers(); const a = D.piirkonnad.find(p => p.id === sel.value); if (a && fit) map.fitBounds([[a.bbox[0], a.bbox[1]], [a.bbox[2], a.bbox[3]]]);
    const used = new Set();
    for (const l of D.loigud.filter(x => x.piirkondId === sel.value)) {
      const t = D.tehnika.find(x => x.id === l.tehnikaId), c = t ? t.varv : '#9ca3af'; used.add(t ? t.id : '');
      const pl = L.polyline(l.geom, { color: c, weight: 6, opacity: l.staatus === 'tehtud' ? .55 : .92, lineCap: 'round' }).addTo(layer);
      pl.bindPopup(`<b>${l.nr ? esc(l.nr) + '. ' : ''}${esc(l.nimi)}</b><br>${t ? esc(t.nimi) + '<br>' : ''}${l.laius ? 'Laius: ' + String(l.laius).replace('.', ',') + ' m<br>' : ''}${l.staatus === 'tehtud' ? 'Tehtud' : 'Ootel'}`);
    }
    document.getElementById('lg').innerHTML = D.tehnika.filter(t => used.has(t.id)).map(t => `<span class="lg"><span class="cw" style="background:${esc(t.varv)}"></span>${esc(t.nimi)}</span>`).join('');
  };
  sel.onchange = () => draw(true);
  if (D.piirkonnad.length) draw(true);
  else {
    sel.closest('label').hidden = true;
    message('Avalikul kaardil pole veel ühtegi piirkonda.');
    map.setView([58.7, 25.3], 7);
  }
})();
