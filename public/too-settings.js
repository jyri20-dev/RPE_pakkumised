// Kaardi „Seaded“ paneel: vasakul jaotiste nimekiri (Haldus / Seaded), paremal valitud jaotis.
// Jaotised on eraldi failides (too-set-*.js) ja registreerivad end:  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).<id> = { title, icon, desc, count(ctx), render(box, ctx) }
(function (root) {
  'use strict';
  const REG = root.RPETOO_SETTINGS = root.RPETOO_SETTINGS || {};
  const GROUPS = [['Haldus', ['toolaadid', 'tehnika', 'autod', 'tootajad', 'piirkonnad', 'kaamerad', 'gps']], ['Seaded', ['kaart', 'teavitused', 'diag', 'ajalugu']]];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let host = null, cur = '', ctxG = null, prevFocus = null;

  function close() {
    if (!host) return; document.removeEventListener('keydown', onKey, true); host.remove(); host = null;
    document.body.classList.remove('stg-open'); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* ei loe */ }
  }
  function onKey(e) {
    if (!host) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key === 'Tab') { // fookus jääb paneeli sisse
      const f = [...host.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]')].filter(x => x.offsetParent !== null);
      if (!f.length) return; const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  function navHtml(ctx) {
    return GROUPS.map(([g, ids]) => `<div class="stg-ng"><div class="stg-nh">${esc(g)}</div>${ids.filter(id => REG[id]).map(id => {
      const s = REG[id]; let n = ''; try { n = s.count ? s.count(ctx) : ''; } catch (e) { n = ''; }
      return `<button type="button" role="tab" class="stg-ni" data-sec="${id}" aria-selected="${id === cur}" aria-controls="stg_main"><span class="stg-ic" aria-hidden="true">${s.icon || '•'}</span><span class="stg-nt">${esc(s.title)}</span>${n !== '' && n != null ? `<span class="stg-cn">${esc(n)}</span>` : ''}</button>`;
    }).join('')}</div>`).join('');
  }
  function show(id) {
    const ctx = ctxG, s = REG[id]; if (!host || !s) return; cur = id;
    const main = host.querySelector('#stg_main'); main.setAttribute('aria-labelledby', 'stg_t');
    main.innerHTML = `<header class="stg-sh"><h2 id="stg_t">${esc(s.title)}</h2>${s.desc ? `<p class="aita">${esc(s.desc)}</p>` : ''}</header><div class="stg-body" id="stg_body"></div>`;
    const body = main.querySelector('#stg_body');
    const sec = Object.assign({}, ctx, { rerender: () => { if (host && cur === id) { const st = main.scrollTop; renderBody(); main.scrollTop = st; host.querySelector('.stg-nav').innerHTML = navHtml(ctx); bindNav(); } }, go: show, close });
    const renderBody = () => { try { const r = s.render(body, sec); if (r && r.catch) r.catch(e => { body.innerHTML = `<p class="stg-empty">${esc(e && e.message || e)}</p>`; }); } catch (e) { body.innerHTML = `<p class="stg-empty">${esc(e && e.message || e)}</p>`; } };
    body.innerHTML = ''; renderBody(); main.scrollTop = 0;
    host.querySelector('.stg-nav').innerHTML = navHtml(ctx); bindNav();
  }
  function bindNav() { host.querySelectorAll('.stg-ni').forEach(b => b.onclick = () => show(b.dataset.sec)); }
  function open(ctx, start) {
    if (host) close(); ctxG = ctx; prevFocus = document.activeElement;
    const first = GROUPS.flatMap(g => g[1]).find(id => REG[id]);
    host = document.createElement('div'); host.className = 'stg-ov'; host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true'); host.setAttribute('aria-label', 'Seaded');
    host.innerHTML = `<div class="stg-win"><aside class="stg-side"><div class="stg-top"><h1>Seaded</h1><button type="button" class="stg-x" id="stg_x" aria-label="Sulge">✕</button></div><nav class="stg-nav" role="tablist" aria-orientation="vertical" aria-label="Jaotised"></nav></aside><main class="stg-main" id="stg_main" role="tabpanel" tabindex="-1"></main></div>`;
    document.body.appendChild(host); document.body.classList.add('stg-open');
    host.addEventListener('mousedown', e => { if (e.target === host) close(); });
    host.querySelector('#stg_x').onclick = close; document.addEventListener('keydown', onKey, true);
    show(REG[start] ? start : first);
    const b = host.querySelector('.stg-ni[aria-selected=true]'); if (b) b.focus();
  }
  REG.tootajad = {
    title: 'Töötajad', icon: '♙',
    desc: 'Kaardi juhid ning nende seosed kategooriate, autode ja töölõikudega.',
    count: ctx => ctx.D().kasutajad.filter(u => u.juht).length,
    render(box, ctx) {
      const { kasutajad, autod, tehnika, loigud, piirkonnad } = ctx.D(), E = ctx.E;
      const workers = kasutajad.filter(u => u.juht).sort((a, b) => a.nimi.localeCompare(b.nimi, 'et'));
      const admin = ctx.X.me?.roll === 'admin';
      const carName = a => [a.nimi, a.number].filter(Boolean).join(' ');
      const cats = new Map(tehnika.map(t => [t.id, t])), areas = new Map(piirkonnad.map(p => [p.id, p.nimi]));
      const employeeData = new Map(workers.map(u => {
        const cars = autod.filter(a => a.kasutajad?.includes(u.id));
        const carIds = new Set(cars.map(a => a.id));
        const categories = tehnika.filter(t => t.tootajad?.includes(u.id));
        const sections = loigud.filter(l => l.juhtId ? l.juhtId === u.id : carIds.has(l.autoId));
        return [u.id, { u, cars, carIds, categories, sections }];
      }));
      const chip = (label, color = '') => `<span class="people-tag">${color ? `<i style="--people-color:${E(color)}" aria-hidden="true"></i>` : ''}${E(label)}</span>`;
      box.innerHTML = `<div class="people-toolbar people-roster-tools"><label>Nimi või e-post<input type="search" data-worker-search placeholder="Otsi töötajat" value="${E(box.dataset.query || '')}"></label>
        <label>Auto<select data-worker-car><option value="">Kõik autod</option><option value="-">Ilma autota</option>${autod.map(a => `<option value="${E(a.id)}">${E(carName(a))}</option>`).join('')}</select></label>
        <p role="status" data-worker-count></p>${admin ? '<a href="#/kasutajad/uus-tootaja" class="btn pri" data-accounts>Lisa töötaja</a>' : ''}</div>
      <div class="people-roster">${[...employeeData.values()].map(({ u, cars, categories, sections }) => `<details class="people-worker" data-worker="${E(u.id)}"><summary>
        <div class="people-person"><span class="people-avatar" aria-hidden="true">${E(u.nimi.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase())}</span><div><strong>${E(u.nimi)}</strong><span>${E(u.email)}</span></div></div>
        <div class="people-worker-cars">${cars.length ? cars.map(car => chip(carName(car), car.varv)).join('') : '<small>Autot pole määratud</small>'}</div>
        <span class="people-worker-count">${sections.length} töölõiku</span></summary>
        <div class="people-worker-body">
          <div class="people-worker-title"><div>${categories.length ? categories.map(t => chip(t.nimi, t.varv)).join('') : '<small>Kategooriat pole määratud</small>'}</div>
          <div class="people-actions"><a href="#/toojaotus/tootaja/${E(u.id)}" class="btn" data-accounts>Määra töö kaardil</a>
          ${admin ? `<a href="#/kasutajad/${E(u.id)}/tootajad" class="btn" data-accounts>Muuda kontot ja õigusi</a>` : ''}</div></div>
          <div data-worker-fields></div>
          ${sections.length ? `<details class="people-worker-sections"><summary>Töölõigud (${sections.length})</summary><ul>${sections.map(l => `<li><strong>${E(l.nimi)}</strong><small>${E([areas.get(l.piirkondId), l.juhtId ? 'Nimeline määrang' : 'Auto kaudu', l.staatus === 'tehtud' ? 'Tehtud' : 'Ootel'].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul></details>` : ''}
        </div></details>`).join('')}</div>
      <p class="stg-empty" data-worker-empty hidden>${workers.length ? 'Valikule ei vasta ükski töötaja.' : 'Lisa kasutajakonto õigusega „Kaart: juht“.'}</p>`;
      const search = box.querySelector('[data-worker-search]'), carFilter = box.querySelector('[data-worker-car]');
      carFilter.value = [...carFilter.options].some(o => o.value === box.dataset.car) ? box.dataset.car : '';
      function filter() {
        box.dataset.query = search.value; box.dataset.car = carFilter.value;
        const term = search.value.trim().toLocaleLowerCase('et');
        let shown = 0;
        box.querySelectorAll('[data-worker]').forEach(row => {
          const { u, carIds } = employeeData.get(row.dataset.worker), selected = carFilter.value;
          const matchesCar = !selected || (selected === '-' ? carIds.size === 0 : carIds.has(selected));
          row.hidden = !matchesCar || !`${u.nimi} ${u.email}`.toLocaleLowerCase('et').includes(term);
          if (!row.hidden) shown++;
        });
        box.querySelector('[data-worker-count]').textContent = `${shown} / ${workers.length} töötajat`;
        box.querySelector('[data-worker-empty]').hidden = shown > 0;
      }
      search.oninput = carFilter.onchange = filter;
      filter();
      box.querySelectorAll('[data-accounts]').forEach(a => a.addEventListener('click', ctx.close));
      box.querySelectorAll('[data-worker]').forEach(row => {
        row.ontoggle = () => {
          const target = row.querySelector('[data-worker-fields]');
          if (!row.open || target.firstElementChild) return;
          const { u, carIds, categories } = employeeData.get(row.dataset.worker);
          const categoryIds = new Set(categories.map(t => t.id));
          const field = (name, id, label, checked) => `<label class="people-check"><input type="checkbox" name="${name}" value="${E(id)}"${checked ? ' checked' : ''}><span>${E(label)}</span></label>`;
          target.innerHTML = `<form class="people-worker-form">
            <fieldset><legend>Autod, mida töötaja juhib</legend>${autod.length ? autod.map(a => field('autod', a.id, [carName(a), cats.get(a.tehnikaId)?.nimi].filter(Boolean).join(' · '), carIds.has(a.id))).join('') : '<small>Lisa esmalt auto.</small>'}</fieldset>
            <fieldset><legend>Tehnika kategooriad</legend>${tehnika.length ? tehnika.map(t => field('kategooriad', t.id, t.nimi, categoryIds.has(t.id))).join('') : '<small>Lisa esmalt kategooria.</small>'}</fieldset>
            <p class="people-description">Auto kaudu näeb juht selle auto töölõike, kui lõigul pole nimeliselt määratud teist töötajat.</p>
            <div class="people-worker-save"><button type="submit" class="pri" disabled>Salvesta seosed</button><span data-worker-status role="status"></span></div>
          </form>`;
          const form = target.firstElementChild, submit = form.querySelector('button'), status = form.querySelector('[data-worker-status]');
          const changes = (name, before) => [...form.querySelectorAll(`input[name="${name}"]`)].filter(input => input.checked !== before.has(input.value)).map(input => ({ id: input.value, seotud: input.checked }));
          form.onchange = () => { submit.disabled = !changes('autod', carIds).length && !changes('kategooriad', categoryIds).length; status.textContent = ''; };
          form.onsubmit = async e => {
            e.preventDefault();
            if (submit.disabled) return;
            const body = { autod: changes('autod', carIds), kategooriad: changes('kategooriad', categoryIds) };
            submit.disabled = true;
            form.querySelectorAll('fieldset').forEach(f => f.disabled = true);
            try {
              await ctx.J('tootaja-seosed/' + u.id, body);
              await ctx.changed();
              if (!box.isConnected) return;
              ctx.rerender();
              const updated = [...box.querySelectorAll('[data-worker]')].find(item => item.dataset.worker === u.id);
              if (updated && !updated.hidden) { updated.open = true; updated.querySelector('summary').focus(); }
              ctx.toast('Töötaja seosed salvestatud');
            } catch (error) {
              status.textContent = error.message;
              submit.disabled = false;
              form.querySelectorAll('fieldset').forEach(f => f.disabled = false);
            }
          };
        };
      });
    }
  };
  root.RPETOO_SHELL = { open, close, isOpen: () => !!host, current: () => cur, refreshNav: () => { if (host) { host.querySelector('.stg-nav').innerHTML = navHtml(ctxG); bindNav(); } } };
})(window);
