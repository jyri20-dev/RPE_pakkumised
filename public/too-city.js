(function (root) {
  'use strict';
  const BASE = 'too/linn/';
  const date = new Intl.DateTimeFormat('et-EE', { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short' });
  let city = null, ops = null;
  const label = (values, id) => values[id] || '';
  const typeClass = (data, id) => data.liigid[id]?.tase || 'info';
  const stamp = row => date.format(row.muudetud || row.aeg);
  const desc = (data, row, esc) => `<span class="city-level city-${esc(typeClass(data, row.liik))}">${esc(data.liigid[row.liik]?.nimi || 'Teade')}</span>
    <span class="city-status">${esc(label(data.olekud, row.olek))}</span>`;

  function close() {
    if (!city) return;
    clearInterval(city.timer);
    clearTimeout(city.tileTimer);
    city.map?.remove();
    city.dialog?.close();
    city = null;
  }

  async function view({ app, api, esc, toast }) {
    close();
    const state = city = { sequence: 0 };
    app.innerHTML = '<div class="wrap"><p class="pad" role="status">Laen tellija kaarti…</p></div>';
    const initial = await api(BASE + 'kaart');
    if (city !== state) return;
    if (!initial.piirkonnad.length) {
      app.innerHTML = '<div class="wrap city-shell"><h1>Tellija kaart</h1><p class="card">Sinu kontole pole kaardipiirkonda määratud. Piirkonna määrab administraator.</p></div>';
      return;
    }

    await root.RPETOO.loadLeaflet();
    if (city !== state) return;
    app.innerHTML = `<section class="wrap city-shell">
      <header class="city-header"><h1>Tellija kaart</h1>
      <label>Piirkond<select data-city-area>${initial.piirkonnad.map(p => `<option value="${esc(p.id)}">${esc(p.nimi)}</option>`).join('')}</select></label></header>
      <div class="city-layout">
        <div class="city-map-wrap">
          <div class="city-map-bar"><label>Teelõik<select data-city-line required></select></label><button type="button" class="pri" data-city-new disabled>Lisa teade</button></div>
          <div class="city-map" aria-label="Tellija piirkonna kaart"></div>
          <p class="city-legend"><span data-state="ootel">Ootel</span><span data-state="tehtud">Tehtud</span></p>
        </div>
        <aside class="city-inbox" aria-label="Minu teated"><h2>Minu teated</h2><p data-city-info class="city-help" role="status"></p><div data-city-inbox></div></aside>
      </div>
      <dialog class="dlg city-form-dialog" aria-labelledby="city-form-title">
        <form><div class="dhead"><h2 id="city-form-title">Lisa teade</h2><button class="dclose" data-city-close type="button" aria-label="Sulge">×</button></div>
          <div class="dbody"><p data-city-location class="city-location"></p>
          <label>Teate liik<select name="liik" required></select></label>
          <label>Kirjeldus<textarea name="kirjeldus" rows="4" minlength="3" maxlength="500" required></textarea></label>
          <p class="city-help" data-city-form-info role="status"></p></div>
          <div class="dfoot"><button type="submit" class="pri">Saada teade</button></div>
        </form></dialog>
      </section>`;
    const shell = app.querySelector('.city-shell');
    const el = name => shell.querySelector(name);
    const select = el('[data-city-area]'), lineSelect = el('[data-city-line]'), newButton = el('[data-city-new]');
    const info = el('[data-city-info]'), inbox = el('[data-city-inbox]');
    const dialog = state.dialog = el('dialog'), form = dialog.querySelector('form');
    const formInfo = el('[data-city-form-info]'), submit = form.querySelector('button[type="submit"]');
    const map = state.map = root.L.map(el('.city-map'), { minZoom: 7, maxZoom: 19, maxBoundsViscosity: 0.9 });
    const tiles = root.L.tileLayer('https://tiles.maaamet.ee/tm/tms/1.0.0/kaart@GMC/{z}/{x}/{y}.png', { tms: true, maxNativeZoom: 18, attribution: 'Maa- ja Ruumiamet' });
    const useBackup = () => {
      if (city !== state || !map.hasLayer(tiles) || el('.leaflet-tile-loaded')) return;
      map.removeLayer(tiles);
      root.L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxNativeZoom: 19, attribution: '© OpenStreetMap · © CARTO' }).addTo(map);
    };
    tiles.on('load', () => setTimeout(useBackup, 0)).addTo(map);
    state.tileTimer = setTimeout(useBackup, 8000);
    root.L.control.scale({ imperial: false }).addTo(map);
    const pinLayer = root.L.layerGroup().addTo(map), streets = root.L.layerGroup().addTo(map);
    let data, target = null;

    function openReport(row, point) {
      const last = row.geom[0];
      const coord = point ? [point.lat, point.lng] : last[Math.floor(last.length / 2)];
      target = { piirkondId: data.piirkond, loikId: row.id, asukoht: coord };
      el('[data-city-location]').textContent = row.nimi;
      formInfo.textContent = '';
      form.liik.innerHTML = '<option value="">Vali liik…</option>' + Object.entries(data.liigid).map(([id, type]) => `<option value="${esc(id)}">${esc(type.nimi)}</option>`).join('');
      form.kirjeldus.value = '';
      dialog.showModal();
    }

    function draw(reposition) {
      select.value = data.piirkond;
      const area = data.piirkonnad.find(p => p.id === data.piirkond);
      if (!area) { close(); return; }
      const bounds = root.L.latLngBounds([area.bbox[0], area.bbox[1]], [area.bbox[2], area.bbox[3]]);
      if (reposition) {
        map.setMaxBounds(bounds.pad(0.35));
        map.fitBounds(bounds, { padding: [14, 14], maxZoom: 16 });
      }
      const oldLine = lineSelect.value;
      lineSelect.innerHTML = '<option value="">Vali loendist või kaardilt…</option>' +
        data.loigud.slice().sort((a, b) => a.nimi.localeCompare(b.nimi, 'et')).map(row => `<option value="${esc(row.id)}">${esc(row.nimi)}</option>`).join('');
      lineSelect.value = oldLine;
      newButton.disabled = !lineSelect.value;
      info.textContent = data.loigud.length ? 'Teate lisamiseks vali kaardil teelõik.' : 'Selles piirkonnas pole kaardile kantud teelõike.';
      streets.clearLayers();
      for (const row of data.loigud) {
        const color = row.staatus === 'tehtud' ? '#15804e' : '#c53643';
        root.L.polyline(row.geom, { color: '#fff', weight: 10, interactive: false }).addTo(streets);
        const line = root.L.polyline(row.geom, { color, weight: 6, opacity: 0.94 }).addTo(streets);
        line.bindTooltip(esc(row.nimi));
        line.on('click', event => { lineSelect.value = row.id; newButton.disabled = false; openReport(row, event.latlng); });
      }
      pinLayer.clearLayers();
      for (const row of data.teated.filter(row => row.olek !== 'lahendatud')) {
        root.L.circleMarker(row.asukoht, { radius: 5, color: '#fff', weight: 2, fillColor: '#1d4ed8', fillOpacity: 1 })
          .bindTooltip(esc(data.liigid[row.liik]?.nimi || 'Teade') + ' · ' + esc(row.loik)).addTo(pinLayer);
      }
      inbox.innerHTML = data.teated.length ? data.teated.map(row => `<article class="city-message">
        <div class="city-tags">${desc(data, row, esc)}</div>
        <button type="button" class="city-jump" data-report="${esc(row.id)}">${esc(row.loik)}</button>
        <p>${esc(row.kirjeldus)}</p><time>${esc(stamp(row))}</time>
      </article>`).join('') : '<p class="city-empty">Sul pole selles piirkonnas veel teateid.</p>';
    }

    async function refresh(id, reposition) {
      const request = ++state.sequence;
      try {
        const loaded = await api(BASE + 'kaart?piirkond=' + encodeURIComponent(id));
        if (city !== state || request !== state.sequence) return;
        if (!reposition && JSON.stringify(loaded) === JSON.stringify(data)) return;
        data = loaded;
        draw(reposition);
      } catch (e) {
        if (city !== state || request !== state.sequence) return;
        if (e.message === 'login') { close(); return; }
        if (e.status === 403 || e.status === 404) {
          close();
          app.innerHTML = '<div class="wrap city-shell"><h1>Tellija kaart</h1><p class="card">Selle piirkonna ligipääs on muutunud. Laadi leht uuesti.</p></div>';
          return;
        }
        info.textContent = e.message;
      }
    }
    select.onchange = () => refresh(select.value, true);
    lineSelect.onchange = () => { newButton.disabled = !lineSelect.value; };
    newButton.onclick = () => {
      const row = data.loigud.find(item => item.id === lineSelect.value);
      if (row) openReport(row);
    };
    el('[data-city-close]').onclick = () => dialog.close();
    inbox.onclick = event => {
      const id = event.target.closest('[data-report]')?.dataset.report, row = data.teated.find(item => item.id === id);
      if (row) map.setView(row.asukoht, Math.max(map.getZoom(), 16));
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const details = { ...target, liik: form.liik.value, kirjeldus: form.kirjeldus.value };
      submit.disabled = true;
      formInfo.textContent = '';
      try {
        await api(BASE + 'teated', { method: 'POST', body: details });
        if (city !== state) return;
        dialog.close();
        toast('Teade saadetud');
        await refresh(details.piirkondId, false);
      } catch (e) { formInfo.textContent = e.message; }
      finally { submit.disabled = false; }
    };
    data = initial;
    draw(true);
    state.timer = setInterval(() => {
      if (!document.hidden && !dialog.open) refresh(data.piirkond, false);
    }, 30000);
  }

  function operatorStop() {
    if (!ops) return;
    clearInterval(ops.timer);
    ops = null;
  }

  function operator({ host, api, areaId, planner, focus, esc }) {
    if (!host) return;
    if (ops?.host === host && ops.areaId === areaId && ops.planner === planner) {
      ops.focus = focus;
      return;
    }
    operatorStop();
    host.hidden = true;
    host.replaceChildren();
    if (!areaId) return;
    const state = ops = { host, areaId, planner, focus, busy: false, value: null, archived: false };
    host.innerHTML = `<details class="city-alert-box"${matchMedia('(min-width: 950px)').matches ? ' open' : ''}>
      <summary><strong>Teehoiatused</strong><span data-city-count></span></summary>
      <div class="city-alert-body"><div class="city-alert-actions">
      <button type="button" data-city-archive aria-pressed="false">Kuva lahendatud</button></div>
      <p data-city-error class="city-help" role="status" hidden></p>
      <div data-city-rows aria-live="polite"></div></div></details>`;
    const rows = host.querySelector('[data-city-rows]'), badge = host.querySelector('[data-city-count]');
    const archive = host.querySelector('[data-city-archive]');
    const notice = host.querySelector('[data-city-error]');
    function draw() {
      if (!state.value) return;
      const data = state.value, items = data.teated.filter(row => state.archived || row.olek !== 'lahendatud');
      badge.hidden = data.aktiivseid === 0;
      badge.textContent = data.aktiivseid;
      rows.innerHTML = items.length ? items.map(row => `<article class="city-message">
        <div class="city-tags">${desc(data, row, esc)}</div>
        <button type="button" class="city-jump" data-city-jump="${esc(row.id)}">${esc(row.loik)}</button>
        <p>${esc(row.kirjeldus)}</p>${planner && row.foto ? `<a href="${esc(row.foto)}" target="_blank" rel="noopener">Ava foto</a>` : ''}<time>${esc(stamp(row))}${row.esitaja ? ' · ' + esc(row.esitaja) : ''}</time>
        ${planner && row.olek !== 'lahendatud' ? `<div class="city-actions">
          ${row.olek === 'uus' ? `<button type="button" data-city-put="toos" data-id="${esc(row.id)}">Võta töösse</button>` : ''}
          <button type="button" data-city-put="lahendatud" data-id="${esc(row.id)}">Märgi lahendatuks</button></div>` : ''}
      </article>`).join('') : '<p class="city-empty">Selles piirkonnas pole aktiivseid teateid.</p>';
    }
    async function poll(force = false) {
      if (state.busy || ops !== state || !host.isConnected || (!force && document.hidden)) return;
      state.busy = true;
      try {
        const data = await api(BASE + 'teated?piirkond=' + encodeURIComponent(areaId));
        if (ops !== state || !host.isConnected || JSON.stringify(data) === JSON.stringify(state.value)) return;
        state.value = data;
        host.hidden = false;
        draw();
      } catch (e) {
        if (ops !== state) return;
        if (!state.value) rows.textContent = e.message;
      } finally { state.busy = false; }
    }
    archive.onclick = () => {
      state.archived = !state.archived;
      archive.setAttribute('aria-pressed', String(state.archived));
      archive.textContent = state.archived ? 'Peida lahendatud' : 'Kuva lahendatud';
      draw();
    };
    rows.onclick = async event => {
      const jump = event.target.closest('[data-city-jump]');
      if (jump) {
        const row = state.value.teated.find(item => item.id === jump.dataset.cityJump);
        if (row) {
          state.focus?.(row.loikId, row.asukoht);
          if (innerWidth < 950) host.querySelector('details').open = false;
        }
        return;
      }
      const button = event.target.closest('[data-city-put]');
      if (!button) return;
      button.disabled = true;
      notice.hidden = true;
      try {
        const answer = await api(BASE + 'teated/' + encodeURIComponent(button.dataset.id), { method: 'PUT', body: { olek: button.dataset.cityPut } });
        if (ops !== state) return;
        state.value.teated = state.value.teated.map(row => row.id === answer.teade.id ? answer.teade : row);
        if (answer.teade.olek === 'lahendatud') state.value.aktiivseid--;
        draw();
        poll(true);
      } catch (e) {
        if (ops === state) { notice.textContent = e.message; notice.hidden = false; }
      }
      finally { button.disabled = false; }
    };
    state.timer = setInterval(poll, 20000);
    poll(true);
  }

  root.RPETOO_CITY = { view, close, operator, operatorStop };
})(window);
