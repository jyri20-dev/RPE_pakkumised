// Avalik kaart: näeb ilma sisselogimiseta tänavaid ja värve (ei näita autosid, töötajaid ega märkusi).
(async () => {
  const D = await (await fetch('/api/kaart/avalik')).json();
  const map = L.map('map'), esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const main = D.tile ? L.tileLayer(D.tile, { maxZoom: 20 }) : L.tileLayer('https://tiles.maaamet.ee/tm/tms/1.0.0/kaart@GMC/{z}/{x}/{y}.png&ASUTUS=MAAAMET&KESKKOND=LIVE&IS=TMSNAIDE', { tms: true, maxZoom: 20, maxNativeZoom: 18, attribution: 'Kaardiandmed: Maa- ja Ruumiamet' });
  const backup = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap, © CARTO' });
  main.addTo(map); let ok = 0, bad = 0;
  main.on('tileload', () => ok++); main.on('tileerror', () => { if (++bad >= 6 && !ok && !map.hasLayer(backup)) { map.removeLayer(main); backup.addTo(map).bringToBack(); } });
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
  sel.onchange = () => draw(true); if (D.piirkonnad.length) draw(true); else map.setView([58.7, 25.3], 7);
})();
