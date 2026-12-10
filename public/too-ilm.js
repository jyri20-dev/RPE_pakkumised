(function () {
  'use strict';
  const { day, offset, time, number, localHour } = window.RPETOO_TALV_UI;
  const modes = { live: 'Praegu ja 48 h', day: 'Üks päev', range: 'Ajavahemik', history: 'Ilmaajalugu', cameras: 'Kaamerad ja teeolud' };
  const riskNames = ['Madal', 'Keskmine', 'Kõrge'];
  const conditions = new Map([
    [0, 'Selge'], [1, 'Enamasti selge'], [2, 'Vahelduv pilvisus'], [3, 'Pilves'], [45, 'Udu'], [48, 'Härmaudu'],
    [51, 'Uduvihm'], [53, 'Uduvihm'], [55, 'Uduvihm'], [56, 'Jäätuv uduvihm'], [57, 'Jäätuv uduvihm'],
    [61, 'Vihm'], [63, 'Vihm'], [65, 'Tugev vihm'], [66, 'Jäätuv vihm'], [67, 'Jäätuv vihm'],
    [71, 'Lumi'], [73, 'Lumi'], [75, 'Tugev lumesadu'], [77, 'Lumeterad'], [80, 'Hoovihm'],
    [81, 'Hoovihm'], [82, 'Tugev hoovihm'], [85, 'Lumehood'], [86, 'Tugevad lumehood'], [95, 'Äike'], [96, 'Äike ja rahe'], [99, 'Äike ja rahe']
  ]);
  const metric = (label, value, note = '') => `<div class="winter-metric"><span>${label}</span><strong>${value}</strong>${note ? `<small>${note}</small>` : ''}</div>`;
  const columns = ['Aeg', 'Ilm', 'Õhk', 'Pinnamudel', 'Saju tõenäosus', 'Sadu', 'Lumi', 'Tuul', 'Puhang', 'Risk'];
  function open({ area, J, E, modal, openCameras }) {
    const m = modal(`<h2>Ilm ja teeolud <small>${E(area.nimi)}</small></h2>
      <div class="winter-bar" role="group" aria-label="Ilmavaade">${Object.entries(modes).map(([id, label]) => `<button type="button" data-weather="${id}" aria-pressed="${id === 'live'}">${label}</button>`).join('')}</div>
      <form class="winter-fields" hidden>
        <label>Algus<input type="date" name="from" required></label>
        <label data-end> Lõpp<input type="date" name="to" required></label>
        <button type="submit" class="pri">Näita perioodi</button>
      </form>
      <div class="winter-meta"><span role="status" data-weather-status></span><button type="button" data-weather-refresh>Värskenda</button></div>
      <div data-weather-result></div>`);
    m.classList.add('winter-window');
    const form = m.querySelector('form'), out = m.querySelector('[data-weather-result]'), status = m.querySelector('[data-weather-status]');
    const today = day(), endpoint = 'ilm?piirkond=' + encodeURIComponent(area.id);
    const options = { live: [], day: [today, today], range: [today, offset(today, 3)], history: [offset(today, -7), offset(today, -1)], cameras: [] };
    let mode = 'live', numberOfRequest = 0, selectedDay = '', last = null, timer;
    const risk = row => riskNames[row.risk?.aste] || '—';
    function hourly(data) {
      const rows = selectedDay ? data.rows.filter(r => r.aeg.startsWith(selectedDay)) : data.rows;
      return rows.length ? `<div class="winter-table"><table><thead><tr>${columns.map(c => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>
      ${rows.map(r => {
        const cells = [localHour(r.aeg), conditions.get(r.kood) || '—', number(r.temp, '°C'), number(r.pind, '°C'),
          number(r.tõenäosus, '%'), number(r.sadu, 'mm'), number(r.lumi, 'cm'), number(r.tuul, 'm/s'), number(r.puhang, 'm/s'),
          `<b>${risk(r)}</b>${r.risk?.pohjus.length ? '<small>' + E(r.risk.pohjus.join(' · ')) + '</small>' : ''}`];
        return `<tr>${cells.map((v, i) => {
          const level = i === 9 ? r.risk?.aste : (i === 5 && r.sadu >= 4) || (i === 6 && r.lumi >= 1) ? 2 : 0;
          return `<td data-label="${columns[i]}"${level ? ` class="risk-${level}"` : ''}>${v}</td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody></table></div>` : '<p class="winter-empty">Selle perioodi tunniandmed puuduvad.</p>';
    }
    function weather(data) {
      const c = data.current, next = data.next;
      const banner = next && (next.jaaAlgus || next.lumeAlgus) ? `<div class="winter-risk risk-${next.tase}">
        <b>${E(riskNames[next.tase] || 'Talihoolduse risk')}</b>
        ${next.jaaAlgus ? `<span>Libeduse või jäite oht alates ${localHour(next.jaaAlgus)}</span>` : ''}
        ${next.lumeAlgus ? `<span>Lume või lörtsi võimalus alates ${localHour(next.lumeAlgus)}</span>` : ''}</div>` : '';
      out.innerHTML = (data.hoiatus ? `<p class="winter-note">${E(data.hoiatus)}</p>` : '') + banner +
        (c ? `<div class="winter-grid">${metric('Õhk praegu', number(c.temp, '°C'), (conditions.get(c.kood) || '') + ' · tajutav ' + number(c.tajutav, '°C'))}
          ${metric('Sadu 24 h', number(next?.sadu, 'mm'))}${metric('Lumi 24 h', number(next?.lumi, 'cm'))}
          ${metric('Tuul praegu', number(c.tuul, 'm/s'), 'Puhang ' + number(c.puhang, 'm/s'))}</div>` : '') +
        (data.days.length > 1 ? `<div class="winter-days" role="group" aria-label="Vali kuupäev">${data.days.map(d => `<button type="button" data-wday="${E(d.day)}" aria-pressed="${d.day === selectedDay}">
          <strong>${E(new Date(d.day + 'T12:00:00Z').toLocaleDateString('et-EE', { day: 'numeric', month: 'short' }))}</strong><span>${number(d.min, '°C')} … ${number(d.max, '°C')}</span><small>Lumi ${number(d.lumi, 'cm')}</small></button>`).join('')}</div>` : '') +
        hourly(data) + '<p class="winter-note">Pinnamudel ja hooldusrisk on arvutuslikud hinnangud. Tee tegelikud mõõtmised leiad kaamerate ja teeolude vaates.</p>';
      out.querySelectorAll('[data-wday]').forEach(button => button.onclick = () => {
        selectedDay = selectedDay === button.dataset.wday ? '' : button.dataset.wday;
        weather(data);
        out.querySelector(`[data-wday="${button.dataset.wday}"]`)?.focus();
      });
    }
    function cameras(data) {
      out.innerHTML = `<h3>Teekaamerad</h3>
        ${data.kaamerad.length ? `<div class="winter-cameras">${data.kaamerad.map(c => `<article><h4>${E(c.nimi)}</h4>${c.pilt ? `<a href="/api/too/kaamerad/${encodeURIComponent(c.id)}/pilt" target="_blank" rel="noopener"><img src="/api/too/kaamerad/${encodeURIComponent(c.id)}/pilt?t=${data.updated}" alt="Kaamera ${E(c.nimi)}" loading="lazy"></a>` : ''}
          <small>${c.info?.piltAeg ? 'Võtteaeg ' + E(time(c.info.piltAeg)) : ''}${c.viga ? E(c.viga) : ''}</small>
          ${c.info ? `<p>Tee ${number(c.info.teeTemp, '°C')} · õhk ${number(c.info.ohuTemp, '°C')}<br>${E(c.info.teeNimi || 'Seisund teadmata')}${c.info.jaam ? ' · ' + E(c.info.jaam) : ''}</p>` : ''}</article>`).join('')}</div>` : '<p class="winter-empty">Sellesse piirkonda pole teekaameraid lisatud.</p>'}
        <h3>Teeilmajaamad</h3>${data.jaamad.length ? `<div class="winter-grid">${data.jaamad.map(j => `<article class="winter-metric"><span>${E(j.nimi)}</span><strong>Tee ${number(j.teeTemp, '°C')}</strong><small>${E(j.tee)} · õhk ${number(j.ohuTemp, '°C')}</small>
          <small>Niiskus ${number(j.niiskus, '%')} · kastepunkt ${number(j.kaste, '°C')} (arvutuslik)</small><small>Mõõdetud ${E(time(j.aeg))}</small></article>`).join('')}</div>`
        : `<p class="winter-note">${E(data.stationError || 'Piirkonnaga seotud mõõtejaamu ei leitud.')}</p>`}
        <div class="winter-bar">${openCameras ? '<button type="button" data-cam-settings>Kaamerate seaded</button>' : ''}<a class="btn" href="https://tarktee.transpordiamet.ee/" target="_blank" rel="noopener">Ava TarkTee</a><a class="btn" href="https://www.ilmateenistus.ee/ilm/ilmavaatlused/radar/" target="_blank" rel="noopener">Ava sademeradar</a></div>`;
      const setup = out.querySelector('[data-cam-settings]');
      if (setup) setup.onclick = () => { m.querySelector('#m_x').click(); openCameras(); };
      out.querySelectorAll('img').forEach(img => img.onerror = () => {
        const text = document.createElement('span'); text.className = 'winter-empty'; text.textContent = 'Kaamerapilt pole saadaval.';
        img.closest('a').replaceWith(text);
      });
    }
    async function load() {
      const seq = ++numberOfRequest, currentMode = mode, [from, to] = options[mode];
      status.textContent = 'Laen andmeid…';
      try {
        const path = mode === 'cameras' ? 'kaamerad/teeolud?piirkond=' + encodeURIComponent(area.id)
          : endpoint + '&' + new URLSearchParams({ mode, ...(from ? { from, to } : {}) });
        const data = await J(path);
        if (!m.isConnected || seq !== numberOfRequest) return;
        last = currentMode;
        if (data.days?.length > 7 && !selectedDay) selectedDay = data.days[0].day;
        status.textContent = `${data.source} · ${time(data.updated)}${data.rows ? ' · ' + data.rows.length + ' tunniandmed' : ''}`;
        if (mode === 'cameras') cameras(data); else weather(data);
      } catch (e) {
        if (!m.isConnected || seq !== numberOfRequest) return;
        status.textContent = e.message;
        if (last !== currentMode) out.replaceChildren();
      }
    }
    function configure() {
      form.hidden = mode === 'live' || mode === 'cameras';
      const [from, to] = options[mode];
      form.elements.from.value = from || ''; form.elements.to.value = to || '';
      form.querySelector('[data-end]').hidden = mode === 'day';
      form.elements.to.disabled = mode === 'day';
      for (const input of form.querySelectorAll('input')) {
        input.min = mode === 'history' || mode === 'day' ? '1940-01-01' : today;
        input.max = mode === 'history' ? offset(today, -1) : offset(today, 15);
      }
    }
    m.querySelectorAll('[data-weather]').forEach(b => b.onclick = () => {
      mode = b.dataset.weather; selectedDay = '';
      m.querySelectorAll('[data-weather]').forEach(btn => btn.setAttribute('aria-pressed', btn === b));
      configure(); out.replaceChildren(); load();
    });
    form.onsubmit = e => { e.preventDefault(); selectedDay = ''; options[mode] = [form.elements.from.value, form.elements.to.disabled ? form.elements.from.value : form.elements.to.value]; load(); };
    m.querySelector('[data-weather-refresh]').onclick = load;
    timer = setInterval(() => { if (!m.isConnected) clearInterval(timer); else if (!document.hidden && (mode === 'live' || mode === 'cameras')) load(); }, 5 * 60e3);
    configure(); load();
  }
  window.RPETOO_ILM = { open };
})();
