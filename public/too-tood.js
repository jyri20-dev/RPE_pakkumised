(function () {
  'use strict';
  const { day, offset, time, number, duration } = window.RPETOO_TALV_UI;
  const labels = { done: 'Tehtud', partial: 'Osaliselt', todo: 'Tegemata', unknown: 'Andmed puuduvad' };
  const titleOf = trip => [trip.nimi, trip.number].filter(Boolean).join(' · ');
  const groupName = row => window.RPETOO_HOOLDUS[row.kategooria] || row.toolaad;
  function downloadCsv(name, rows) {
    const cell = value => {
      const raw = String(value ?? '');
      const text = typeof value === 'string' && /^\s*[=+\-@\t\r]/.test(raw) ? "'" + raw : raw;
      return '"' + text.replaceAll('"', '""') + '"';
    };
    const bytes = '\ufeff' + rows.map(row => row.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function open(ctx) {
    const { E, J, area, modal } = ctx;
    const m = modal(`<h2>Tööde ülevaade <small>${E(area.nimi)}</small></h2>
      <div class="winter-bar" role="group" aria-label="GPS-vaade">
        <button type="button" data-report-tab="work" aria-pressed="true">Töökatvus</button>
        <button type="button" data-report-tab="signal" aria-pressed="false">Saha ja töösignaali ajad</button>
        <button type="button" data-report-tab="diag" aria-pressed="false">GPS diagnostika</button>
      </div>
      <details class="winter-report-config" open><summary>Kuupäevad ja masinad <span data-selection-summary></span></summary><form class="winter-report-form">
        <div class="winter-fields">
          <label>Algus<input type="date" name="from" required value="${day()}" max="${day()}"></label>
          <label>Lõpp<input type="date" name="to" required value="${day()}" max="${day()}"></label>
          <label>GPS-koridor<select name="radius">${[10, 15, 20, 30].map(n => `<option value="${n}"${n === 15 ? ' selected' : ''}>±${n} m</option>`).join('')}</select></label>
          <label class="winter-check"><input type="checkbox" name="live"${ctx.getLive() ? ' checked' : ''}> Asukohad reaalajas</label>
          <label class="winter-check"><input type="checkbox" name="areaOnly"${ctx.prefs.areaOnly === false ? '' : ' checked'}> GPS-jäljed ainult tööpiirkonnas</label>
        </div>
        <div class="winter-bar winter-presets"><button type="button" data-preset="0">Täna</button><button type="button" data-preset="1">Eile</button><button type="button" data-preset="6">7 päeva</button></div>
        <details class="winter-machine-pick" open><summary>Masinad <span data-machine-count></span></summary>
          <div class="winter-bar"><button type="button" data-pick="all">Vali kõik</button><button type="button" data-pick="none">Tühista valik</button></div>
          <div class="winter-choices" data-machines><span class="winter-note">Laen masinaid…</span></div>
        </details>
        <div class="winter-bar"><button type="submit" class="pri" disabled>Analüüsi valitud masinaid</button>
          <button type="button" data-map-clear hidden>Eemalda ajalookiht</button>${ctx.canEdit ? '<button type="button" data-gps-setup>Navireci seaded</button>' : ''}</div>
      </form></details>
      <div data-report-status class="winter-note" role="status"></div>
      <div data-report-result></div>`);
    m.classList.add('winter-window');
    const $ = sel => m.querySelector(sel);
    const close = () => $('#m_x').click();
    const form = $('form'), settings = $('.winter-report-config'), machines = $('[data-machines]'), output = $('[data-report-result]'), status = $('[data-report-status]');
    const submit = $('button[type=submit]'), clear = $('[data-map-clear]');
    const today = day();
    let active = 'work', generation = 0, data = null, catalog = [];
    let statuses = new Set(Object.keys(labels)), categories = new Set(), search = '', trackOnly = true, showCoverage = true;
    const selected = () => [...machines.querySelectorAll('input:checked')].map(x => x.value);
    const group = row => row.kategooria || row.toolaadId || '_';
    const rowsForMap = () => (data?.rows || []).filter(r => (!categories.size || categories.has(group(r))) && statuses.has(r.status) && r.nimi.toLocaleLowerCase('et').includes(search.toLocaleLowerCase('et')));
    const show = () => {
      if (!data) return;
      ctx.showMap(trackOnly ? data.trips : [], showCoverage ? rowsForMap() : [], data.from, data.to);
      close();
    };
    const syncLive = () => ctx.setLive(form.elements.live.checked, catalog.filter(item => selected().includes(item.vid)).map(item => item.id));
    const countMachines = (updateLive = false) => {
      const count = selected().length;
      $('[data-machine-count]').textContent = count ? count + ' valitud' : '';
      submit.disabled = count === 0 || analyzing;
      if (updateLive && form.elements.live.checked) syncLive();
    };
    function renderCatalog(items) {
      const old = new Set(ctx.prefs.autod || selected());
      catalog = items;
      machines.innerHTML = items.length ? items.map(c => `<label class="winter-check"><input type="checkbox" value="${E(c.vid)}"${old.has(c.vid) || (items.length === 1 && !old.size) ? ' checked' : ''}> ${E(titleOf(c))}</label>`).join('')
        : '<p class="winter-empty">Jälgitavaid Navireci autosid pole. Seo ja lülita masinad jälgimisele GPS-i seadetes.</p>';
      countMachines();
    }
    const badge = key => `<span class="winter-badge ${key}">${labels[key]}</span>`;
    function renderRows() {
      const target = $('[data-work-table]');
      if (!target) return;
      const rows = rowsForMap(), counts = Object.fromEntries(Object.keys(labels).map(k => [k, rows.filter(x => x.status === k).length]));
      $('[data-work-n]').textContent = 'Kuvatud ' + rows.length + ' / ' + data.rows.length + ' objekti';
      $('[data-work-counts]').innerHTML = Object.entries(counts).map(([k, n]) => `<div class="winter-metric"><span>${labels[k]}</span><strong>${n}</strong></div>`).join('');
      target.innerHTML = rows.length ? `<div class="winter-table"><table><thead><tr><th>Olek</th><th>Tee või objekt</th><th>Hooldusrühm</th><th>Katvus</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td data-label="Olek">${badge(r.status)}</td><td data-label="Objekt"><button class="winter-open-segment" type="button" data-wloc="${E(r.id)}">${E(r.nimi)}</button></td><td data-label="Hooldus">${E(groupName(r))}</td><td data-label="Katvus">${number(r.percent, '%')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="winter-empty">Selle valikuga tööobjekte ei leitud.</p>';
      target.querySelectorAll('[data-wloc]').forEach(b => b.onclick = () => { if (ctx.focus(b.dataset.wloc)) close(); });
    }
    function mapButtons() {
      return `<div class="winter-bar"><label class="winter-check"><input type="checkbox" data-map-kind="tracks"${trackOnly ? ' checked' : ''}> GPS-jäljed</label>
        <label class="winter-check"><input type="checkbox" data-map-kind="coverage"${showCoverage ? ' checked' : ''}> Töökatvus</label>
        <button type="button" data-map-show class="pri">Näita kaardil</button><button type="button" data-report-csv>${active === 'signal' ? 'Olekuvahemikud CSV' : 'Töökatvus CSV'}</button></div>`;
    }
    function bindMap() {
      $('[data-map-show]').onclick = show;
      $('[data-report-csv]').onclick = () => {
        if (active === 'signal') {
          const columns = ['Piirkond', 'Masin', 'Registrinumber', 'Algus (Eesti aeg)', 'Lõpp (Eesti aeg)', 'Olek', 'Kestus (sekundit)'];
          const intervals = data.trips.filter(t => t.signal).flatMap(t => t.intervals.map(i => [area.nimi, t.nimi, t.number, time(i.from), time(i.to), i.label, Math.round((i.to - i.from) / 1000)]));
          if (!intervals.length) return ctx.notice('Ekspordiks pole mõõdetud olekuvahemikke.');
          downloadCsv('rpe-toosignaal-' + data.from + '.csv', [columns, ...intervals]);
        } else {
          const columns = ['Piirkond', 'Alates', 'Kuni', 'Tee või objekt', 'Hooldusrühm', 'Olek', 'Katvus (%)', 'Tehtud lävi (%)'];
          const rows = rowsForMap().map(r => [area.nimi, data.from, data.to, r.nimi, groupName(r), labels[r.status], r.percent === null ? '' : number(r.percent), data.threshold]);
          if (!rows.length) return ctx.notice('Ekspordiks pole valitud tööobjekte.');
          downloadCsv('rpe-tookatvus-' + data.from + '.csv', [columns, ...rows]);
        }
      };
      const check = () => {
        trackOnly = $('[data-map-kind=tracks]').checked;
        showCoverage = $('[data-map-kind=coverage]').checked;
        $('[data-map-show]').disabled = !trackOnly && !showCoverage;
      };
      output.querySelectorAll('[data-map-kind]').forEach(c => c.onchange = check);
      check();
    }
    function work() {
      const groups = new Map(data.rows.map(row => [group(row), groupName(row)]));
      output.innerHTML = `${mapButtons()}<div class="winter-grid" data-work-counts></div>
        <fieldset class="winter-filters"><legend>Hooldusrühmad</legend>${[...groups].map(([id, name]) => `<label class="winter-check"><input type="checkbox" data-wcategory value="${E(id)}"${categories.has(id) ? ' checked' : ''}> ${E(name)}</label>`).join('')}</fieldset>
        <fieldset class="winter-filters"><legend>Olekud</legend>${Object.keys(labels).map(k => `<label class="winter-check"><input type="checkbox" data-wstatus value="${k}"${statuses.has(k) ? ' checked' : ''}> ${labels[k]}</label>`).join('')}</fieldset>
        <label class="winter-search">Otsi objekti<input type="search" data-wsearch value="${E(search)}"></label><p class="winter-note" data-work-n></p>
        <div data-work-table></div><p class="winter-note">Katvus ühendab objekti juurde määratud masinate jäljed. Tehtud lävi on ${data.threshold}%. Töösignaalita masinal arvestatakse sõitu.</p>`;
      const update = () => {
        statuses = new Set([...output.querySelectorAll('[data-wstatus]:checked')].map(x => x.value));
        categories = new Set([...output.querySelectorAll('[data-wcategory]:checked')].map(x => x.value));
        search = $('[data-wsearch]').value;
        renderRows();
      };
      output.querySelectorAll('[data-wcategory], [data-wstatus]').forEach(c => c.onchange = update);
      $('[data-wsearch]').oninput = update;
      bindMap(); renderRows();
    }
    function signals() {
      output.innerHTML = mapButtons() + data.trips.map(t => {
        const [on, off] = t.kind === 'sahk' ? ['Sahk all', 'Sahk üleval'] : t.kind === 'puistur' ? ['Puistur töötab', 'Puistur väljas'] : ['Signaal aktiivne', 'Signaal väljas'];
        const item = (name, value) => `<div class="winter-metric"><span>${name}</span><strong>${E(duration(value))}</strong></div>`;
        return `<section class="winter-result-card"><h3>${E(titleOf(t))}</h3>
          <p class="winter-note">${t.count} GPS-punkti${t.count ? ' · ' + E(time(t.first)) + ' – ' + E(time(t.last)) : ''}${t.error ? ' · ' + E(t.error) : ''}</p>
          ${t.signal ? `<div class="winter-grid">${item(on, t.totals.on)}${item(off, t.totals.off)}${item('Olek teadmata', t.totals.unknown)}</div>
          <details><summary>Olekuvahemikud (${t.intervalCount})</summary>${t.intervalCount > t.intervals.length ? '<p class="winter-note">Kuvatud on viimased 500 olekuvahemikku.</p>' : ''}
          <div class="winter-table"><table><thead><tr><th>Algus</th><th>Lõpp</th><th>Olek</th><th>Kestus</th></tr></thead><tbody>${t.intervals.map(i => `<tr><td data-label="Algus">${E(time(i.from))}</td><td data-label="Lõpp">${E(time(i.to))}</td><td data-label="Olek">${E(i.label)}</td><td data-label="Kestus">${E(duration(i.to-i.from))}</td></tr>`).join('')}</tbody></table></div></details>`
          : '<p class="winter-empty">Selle masina töösignaal on määramata. Anduri saad valida Navireci seadetes.</p>'}</section>`;
      }).join('') + `<p class="winter-note">Kestus arvestatakse GPS-signaalide vahelt. Pikema katkestuse ajal on olek teadmata.${data.areaOnly ? ' Arvesse lähevad mõõtepunktide vahemikud, mille mõlemad otsad jäävad tööpiirkonna kaadrisse.' : ''}</p>`;
      bindMap();
    }
    async function diagnostics() {
      const seq = ++generation;
      output.innerHTML = '<p class="winter-note">Kontrollin Navireci olekut…</p>';
      try {
        const d = await J('gps/diagnostika');
        if (!m.isConnected || seq !== generation || active !== 'diag') return;
        const connection = !d.seadistatud ? 'API token puudub' : !d.on ? 'Jälgimine välja lülitatud' : d.ühendatud ? 'Navirec ühendatud' : 'Navireci ühendus puudub';
        output.innerHTML = `<div class="winter-meta"><strong>${E(connection)}</strong><button type="button" data-diag-refresh>Värskenda</button></div>
          <p class="winter-note">Viimane teade ${E(time(d.viimane))} · ühenduse algus ${E(time(d.ühenduseAeg))}${d.viga ? ' · ' + E(d.viga) : ''}</p>
          ${d.autod.length ? `<div class="winter-table"><table><thead><tr><th>Masin</th><th>Viimane GPS</th><th>Süüde</th><th>Töösignaal</th></tr></thead><tbody>
          ${d.autod.map(t => `<tr><td data-label="Masin">${E([t.auto, t.reg].filter(Boolean).join(' · '))}</td><td data-label="GPS">${E(time(t.viimane))}</td><td data-label="Süüde">${t.syyde === 1 ? 'Sees' : t.syyde === 0 ? 'Väljas' : 'Teadmata'}</td><td data-label="Töösignaal">${E(t.signaal)}</td></tr>`).join('')}</tbody></table></div>`
          : '<p class="winter-empty">Navireci jälgitavaid masinaid ei leitud.</p>'}`;
        $('[data-diag-refresh]').onclick = diagnostics;
      } catch (e) { if (m.isConnected && seq === generation) output.textContent = e.message; }
    }
    function render() {
      settings.hidden = active === 'diag';
      if (active === 'diag') { status.textContent = ''; diagnostics(); }
      else if (!data) output.replaceChildren();
      else if (active === 'signal') signals();
      else work();
    }
    m.querySelectorAll('[data-report-tab]').forEach(b => b.onclick = () => {
      active = b.dataset.reportTab;
      m.querySelectorAll('[data-report-tab]').forEach(x => x.setAttribute('aria-pressed', x === b));
      render();
    });
    m.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      machines.querySelectorAll('input').forEach(c => { c.checked = b.dataset.pick === 'all'; });
      countMachines(true);
    });
    m.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
      const offsetDays = Number(b.dataset.preset);
      form.elements.from.value = offset(today, -offsetDays);
      form.elements.to.value = offset(today, offsetDays === 1 ? -1 : 0);
    });
    machines.onchange = () => countMachines(true);
    form.elements.live.onchange = syncLive;
    clear.hidden = !ctx.hasMap();
    clear.onclick = () => { ctx.clearMap(); clear.hidden = true; };
    if ($('[data-gps-setup]')) $('[data-gps-setup]').onclick = () => { close(); ctx.openSettings(); };
    form.elements.from.value = ctx.prefs.from || today;
    form.elements.to.value = ctx.prefs.to || today;
    form.elements.radius.value = ctx.prefs.radius || '15';
    let analyzing = false;
    form.onsubmit = async e => {
      e.preventDefault();
      if (analyzing) return;
      const autod = selected();
      if (!autod.length) return;
      analyzing = true; submit.disabled = true;
      output.replaceChildren();
      status.textContent = 'Loen Navireci ajalugu ja mõõdan töökatvust…';
      const body = { piirkond: area.id, from: form.elements.from.value, to: form.elements.to.value, radius: Number(form.elements.radius.value), areaOnly: form.elements.areaOnly.checked, autod };
      Object.assign(ctx.prefs, body);
      try {
        const result = await J('gps/analuus', body);
        if (!m.isConnected) return;
        data = result;
        if (active === 'diag') return;
        const count = result.trips.reduce((n, t) => n + t.count, 0), errors = result.trips.filter(t => t.error).length;
        $('[data-selection-summary]').textContent = `${result.trips.length} valitud`;
        status.textContent = `${result.from} – ${result.to} · ${count} GPS-punkti${errors ? ' · ' + errors + ' masina serveriajalugu oli osaline või puudus' : ''}`;
        if (matchMedia('(max-width: 600px)').matches) {
          settings.open = false;
          if (form.contains(document.activeElement)) settings.querySelector('summary').focus();
        }
        render();
      } catch (e) { if (m.isConnected) status.textContent = e.message; }
      finally { analyzing = false; if (m.isConnected) countMachines(); }
    };
    J('gps/analuus?piirkond=' + encodeURIComponent(area.id)).then(result => {
      if (!m.isConnected) return;
      renderCatalog(result.catalog);
      if (result.connectionError) status.textContent = result.connectionError;
    }).catch(e => { if (m.isConnected) status.textContent = e.message; });
  }
  window.RPETOO_TOOD = { open };
})();
