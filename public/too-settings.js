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
      const { kasutajad, autod, tehnika, loigud } = ctx.D(), E = ctx.E;
      const workers = kasutajad.filter(u => u.juht).sort((a, b) => a.nimi.localeCompare(b.nimi, 'et'));
      box.innerHTML = `<div class="stg-actions">
        ${ctx.X.me?.roll === 'admin' ? '<a href="#/kasutajad" class="btn pri" data-accounts>Halda kasutajakontosid</a>' : ''}
        <button type="button" data-sec-go="autod">Seo juhid autodega</button>
        <button type="button" data-sec-go="tehnika">Seo töötajad kategooriatega</button>
      </div>
      <p class="stg-note">Töölõigule saab määrata aktiivse kasutaja, kellel on õigus „Kaart: juht“.</p>
      <div class="fleet-roster">${workers.map(u => {
        const cars = autod.filter(a => a.kasutajad?.includes(u.id)).map(a => [a.nimi, a.number].filter(Boolean).join(' '));
        const categories = tehnika.filter(t => t.tootajad?.includes(u.id)).map(t => t.nimi);
        const count = loigud.filter(l => l.juhtId === u.id).length;
        return `<article class="stg-card"><h3>${E(u.nimi)}</h3><p>${E(u.email)}</p>
          <p>Autod · ${E(cars.join(', ') || 'Määramata')}</p>
          <p>Kategooriad · ${E(categories.join(', ') || 'Määramata')}</p><small>Nimeliselt määratud töölõike ${count}</small></article>`;
      }).join('') || '<p class="stg-empty">Ühelgi aktiivsel kasutajal pole veel juhi kaardiõigust.</p>'}</div>`;
      box.querySelector('[data-accounts]')?.addEventListener('click', ctx.close);
      box.querySelectorAll('[data-sec-go]').forEach(b => b.onclick = () => ctx.go(b.dataset.secGo));
    }
  };
  root.RPETOO_SHELL = { open, close, isOpen: () => !!host, current: () => cur, refreshNav: () => { if (host) { host.querySelector('.stg-nav').innerHTML = navHtml(ctxG); bindNav(); } } };
})(window);
