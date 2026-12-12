// Kaardi „Seaded“ paneel: vasakul jaotiste nimekiri (Haldus / Seaded), paremal valitud jaotis.
// Jaotised on eraldi failides (too-set-*.js) ja registreerivad end:  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).<id> = { title, icon, desc, count(ctx), render(box, ctx) }
(function (root) {
  'use strict';
  const REG = root.RPETOO_SETTINGS = root.RPETOO_SETTINGS || {};
  const GROUPS = [['Haldus', ['planeerimine', 'piirkonnad', 'kaamerad', 'gps', 'demo']], ['Seaded', ['kaart', 'teavitused', 'diag', 'ajalugu']]];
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
    return GROUPS.map(([g, ids]) => `<div class="stg-ng"><div class="stg-nh">${esc(g)}</div>${ids.filter(id => REG[id] && (id !== 'demo' || ctx.X.me?.roll === 'admin')).map(id => {
      const s = REG[id]; let n = ''; try { n = s.count ? s.count(ctx) : ''; } catch (e) { n = ''; }
      return `<button type="button" role="tab" class="stg-ni" data-sec="${id}" aria-selected="${id === cur}" aria-controls="stg_main"><span class="stg-ic" aria-hidden="true">${s.icon || '•'}</span><span class="stg-nt">${esc(s.title)}</span>${n !== '' && n != null ? `<span class="stg-cn">${esc(n)}</span>` : ''}</button>`;
    }).join('')}</div>`).join('');
  }
  function show(id) {
    const ctx = ctxG, s = REG[id]; if (!host || !s) return; cur = id;
    const main = host.querySelector('#stg_main'); main.setAttribute('aria-labelledby', 'stg_t');
    host.classList.toggle('stg-planning', id === 'planeerimine');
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
    if (planningTabs.some(([id]) => id === start)) {
      ctxG.planTab = start;
      start = 'planeerimine';
    }
    show(REG[start] ? start : first);
    const b = host.querySelector('.stg-ni[aria-selected=true]'); if (b) b.focus();
  }
  const planningTabs = [
    ['plaan', 'Tööplaan'], ['toolaadid', 'Tööliigid'], ['tehnika', 'Tehnika ja värvid'],
    ['autod', 'Autod'], ['brigaadid', 'Brigaadid'], ['tootajad', 'Töötajad']
  ];

  REG.planeerimine = {
    title: 'Töö planeerimine', icon: '▤',
    render(box, ctx) {
      const initialArea = ctx.S.piirkond;
      const selection = { tab: ctx.planTab || 'plaan', area: initialArea, season: ctx.S.hooaeg || '', tool: ctx.S.toolaad || '', busy: false };
      const mount = () => {
        box.innerHTML = `<nav class="plan-nav" aria-label="Planeerimine">${planningTabs.map(([id, name]) =>
          `<button type="button" data-plan-tab="${id}" aria-pressed="${selection.tab === id}">${name}</button>`).join('')}</nav>
          <div data-plan-content></div>`;
        box.querySelectorAll('[data-plan-tab]').forEach(button => button.onclick = () => {
          if (selection.busy) return;
          selection.tab = button.dataset.planTab;
          mount();
          box.querySelector('[aria-pressed="true"]').focus();
        });
        const content = box.querySelector('[data-plan-content]');
        if (selection.tab === 'plaan') return renderPlan(content, ctx, selection);
        const section = REG[selection.tab];
        if (section) {
          const rerender = () => section.render(content, { ...ctx, selection, rerender });
          return rerender();
        }
      };
      return mount();
    }
  };

  function renderPlan(box, ctx, state) {
    const D = ctx.D(), E = ctx.E, seasons = D.hooajad;
    if (!D.piirkonnad.some(a => a.id === state.area)) state.area = D.piirkonnad[0]?.id || '';
    const tools = D.toolaadid.filter(t => (t.hooaeg || 'aastaring') === state.season);
    const tool = tools.find(t => t.id === state.tool);
    state.tool = tool?.id || '';
    const plan = tool?.plaanid?.[state.area] || {};
    const option = (id, name, selected) => `<option value="${E(id)}"${id === selected ? ' selected' : ''}>${E(name)}</option>`;
    const resources = [
      { id: 'tehnika', title: 'Tehnika', rows: D.tehnika, label: t => t.nimi },
      { id: 'autod', title: 'Autod', rows: D.autod, label: a => [a.nimi, a.number].filter(Boolean).join(' · ') },
      { id: 'brigaadid', title: 'Brigaadid', rows: D.brigaadid, label: b => b.nimi },
      { id: 'tootajad', title: 'Töötajad', rows: D.kasutajad.filter(u => u.juht), label: u => u.nimi }
    ];
    const column = ({ id, title, rows, label }) => {
      const assigned = new Set(plan[id] || []);
      const card = (row, selected) => `<li draggable="true" data-plan-item="${E(row.id)}" data-kind="${id}">
        ${id === "autod" ? (window.rpeCarIcons?.[row.ikoon] || "🚗").split(" ")[0] : row.varv ? `<i class="plan-color" style="--plan-color:${E(row.varv)}" aria-hidden="true"></i>` : ''}
        <span>${E(label(row))}</span><button type="button" data-plan-set="${selected ? '0' : '1'}" aria-label="${selected ? 'Eemalda' : 'Lisa'} ${E(label(row))}">${selected ? 'Eemalda' : 'Lisa'}</button>
      </li>`;
      return `<section class="plan-column"><h3>${title}</h3>
        <div class="plan-target" data-plan-drop="${id}"><h4>Tööplaanis</h4>
          <ul>${rows.filter(row => assigned.has(row.id)).map(row => card(row, true)).join('')}</ul>
          ${rows.some(row => assigned.has(row.id)) ? '' : '<p>Lohista siia või vajuta „Lisa“.</p>'}
        </div><div class="plan-library"><h4>Saadaval</h4>
          <ul>${rows.filter(row => !assigned.has(row.id)).map(row => card(row, false)).join('')}</ul>
          ${rows.some(row => !assigned.has(row.id)) ? '' : '<p>Valikuid pole.</p>'}
        </div></section>`;
    };
    const assembly = () => {
      const picker = (kind,id,rows,title) => `<select aria-label="${title}" data-join="${kind}" data-parent="${E(id)}">
        <option value="">${title}</option>${rows.map(r=>option(r.id,resources.find(k=>k.id===kind).label(r),'')).join('')}</select>`;
      const unlink = (kind,parent,id,name) => `<button type="button" data-unlink="${kind}" data-parent="${E(parent)}" data-child="${E(id)}" aria-label="Eemalda seos – ${E(name)}">×</button>`;
      const kits=plan.komplektid || {}, groups=root.RPETOO_HOOLDUS;
      const used = new Set(Object.values(kits).flatMap(k=>Object.keys(k.autod)));
      const car = (a,t,ids) => `<div class="kit-car" data-receive="tootajad" data-parent="${E(a.id)}">
        <div class="kit-row"><strong>${E(resources[1].label(a))} ${E(a.liik || a.ikoon || '')}</strong>${unlink('autod',t.id,a.id,a.nimi)}</div>
        ${resources[3].rows.filter(u=>ids.includes(u.id)).map(u=>`<div class="kit-row kit-person">${E(u.nimi)} ${unlink('tootajad',a.id,u.id,u.nimi)}</div>`).join('')}
        ${picker('tootajad',a.id,resources[3].rows.filter(u=>!ids.includes(u.id)),'Lisa töötaja')}</div>`;
      const type = t => {
        const {kihid,autod}=kits[t.id];
        return `<article data-receive="autod" data-parent="${E(t.id)}" style="--kit-color:${E(t.varv)}">
          <h4 class="kit-row">${E(t.nimi)} ${unlink('tehnika','',t.id,t.nimi)}</h4>
          <div class="kit-row"><strong>Hooldusrühmad</strong><button type="button" data-plus aria-expanded="false" aria-label="Lisa hooldusrühm">+</button></div>
          <select hidden data-layer="${E(t.id)}" aria-label="Hooldusrühm"><option value="">Vali hooldusrühm</option>
            ${Object.entries(groups).filter(([id])=>!kihid.includes(id)).map(([id,name])=>option(id,name,'')).join('')}</select>
          ${kihid.map(id=>`<div class="kit-row kit-layer">${E(groups[id])}${unlink('layer',t.id,id,groups[id])}</div>`).join('')}
          ${D.autod.filter(a=>autod[a.id]).map(a=>car(a,t,autod[a.id])).join('')}
          ${picker('autod',t.id,D.autod.filter(a=>!used.has(a.id)),'Lisa auto')}</article>`;
      };
      return `<section class="plan-kit" data-kit-drop="tehnika"><h3>Tehnika komplekteerimine</h3>
        <p>Lohista auto tehnika alla ja töötaja auto alla. Hooldusrühmi saad lisada plussist.</p>
        <div class="kit-grid">${D.tehnika.filter(t=>kits[t.id]).map(type).join('')}</div>
        ${picker('tehnika','',D.tehnika.filter(t=>!kits[t.id]),'Lisa tehnika')}</section>`;
    };
    box.innerHTML = `<div class="plan-filters">
      <label>Piirkond<select data-plan-field="area">${D.piirkonnad.map(a => option(a.id, a.nimi, state.area)).join('')}</select></label>
      <label>Hooaeg<select data-plan-field="season"><option value="">Vali hooaeg</option>${Object.entries(seasons).map(([id, name]) => option(id, name, state.season)).join('')}</select></label>
      ${state.season ? `<label>Tööliik<select data-plan-field="tool"${tools.length ? '' : ' disabled'}><option value="">Vali tööliik</option>${tools.map(t => option(t.id, t.nimi, state.tool)).join('') || '<option>Tööliike pole</option>'}</select></label>` : ''}
    </div>
    ${state.area && state.season ? `<form class="plan-add"><label>Lisa tööliik hooajale „${E(seasons[state.season])}“<input name="name" required maxlength="60" placeholder="nt Lumelükkamine"></label>
      <label>Hooldusrühm<select name="group"><option value="">Määramata</option>${Object.entries(root.RPETOO_HOOLDUS).map(([id, name]) => option(id, name, '')).join('')}</select></label><button type="submit" class="pri">Lisa tööliik</button></form>` : ''}
    <div data-plan-status role="status"></div>
    ${tool && state.area ? `<div class="plan-board">${resources.map(column).join('')}</div>${assembly()}
      <p class="aita plan-note">Tööplaan pakub kaardil selle töö jaoks sobivaid valikuid. Konkreetse töölõigu saad kaardil määrata autole või töötajale.</p>`
      : `<p class="stg-empty">${state.area ? !state.season ? 'Vali hooaeg.' : tools.length ? 'Vali tööliik.' : 'Lisa sellele hooajale esimene tööliik.' : 'Lisa esmalt piirkond.'}</p>`}`;
    box.querySelectorAll('[data-plan-field]').forEach(input => input.onchange = () => {
      state[input.dataset.planField] = input.value;
      renderPlan(box, ctx, state);
      box.querySelector(`[data-plan-field="${input.dataset.planField}"]`)?.focus();
    });
    const commit = async (fn, focus) => {
      if (state.busy) return;
      state.busy = true;
      const controls = [...box.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled)')];
      controls.forEach(control => control.disabled = true);
      try {
        await fn();
        await ctx.changed();
        if (!box.isConnected) return;
        renderPlan(box, ctx, state);
        box.querySelector('[data-plan-status]').textContent = 'Tööplaan salvestatud.';
        (focus?.() || box.querySelector('[data-plan-field="tool"]'))?.focus();
      } catch (e) {
        box.querySelector('[data-plan-status]').textContent = e.message;
        controls.forEach(control => control.disabled = false);
      } finally { state.busy = false; }
    };
    const assign = (item, seotud) => commit(() => ctx.J('tooplaan/' + tool.id, {
      piirkondId: state.area, liik: item.dataset.kind, id: item.dataset.planItem, seotud
    }), () => [...box.querySelectorAll('[data-plan-item]')].find(row => row.dataset.planItem === item.dataset.planItem && row.dataset.kind === item.dataset.kind)?.querySelector('button'));
    const form = box.querySelector('.plan-add');
    if (form) form.onsubmit = e => {
      e.preventDefault();
      const nimi = form.elements.name.value.trim(), hooldusklass = form.elements.group.value;
      if (!nimi) return;
      commit(async () => {
        const result = await ctx.J('toolaad', { nimi, hooaeg: state.season, hooldusklass });
        state.tool = result.toolaad.id;
      });
    };
    let dragged;
    box.querySelectorAll('[data-plan-item]').forEach(item => {
      const button = item.querySelector('button');
      button.onclick = () => assign(item, button.dataset.planSet === '1');
      item.ondragstart = e => {
        if (state.busy) return e.preventDefault();
        dragged = item;
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', item.dataset.planItem);
      };
      item.ondragend = () => {
        dragged = null;
        box.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
      };
    });
    const compose = payload=>commit(()=>ctx.J('tooplaan/'+tool.id,{piirkondId:state.area,...payload}),
      ()=>box.querySelector('.plan-kit [data-join]'));
    const link = (kind,parent,id,remove=false)=>{
      if (kind==='tehnika') {
        if (remove && !confirm('Eemaldan selle komplekti koos autode ja töötajate seostega sellest plaanist?')) return;
        return compose({koosta:'type',type:id,remove});
      }
      if (kind==='layer') return compose({koosta:'layer',type:parent,layer:id,remove});
      if (kind==='tootajad') {
        const type=Object.keys(plan.komplektid || {}).find(k=>plan.komplektid[k].autod[parent]);
        return compose({koosta:'person',type,car:parent,person:id,remove});
      }
      compose({koosta:'car',car:id,type:parent,remove});
    };
    box.querySelectorAll('[data-plus]').forEach(x=>x.onclick=()=>{
      const select=x.closest('article').querySelector('[data-layer]');
      select.hidden=!select.hidden;
      x.setAttribute('aria-expanded',String(!select.hidden));
      if (!select.hidden) select.focus();
    });
    box.querySelectorAll('[data-layer]').forEach(x=>x.onchange=()=>compose({koosta:'layer',type:x.dataset.layer,layer:x.value}));
    box.querySelectorAll('[data-join]').forEach(x=>x.onchange=()=>x.value && link(x.dataset.join,x.dataset.parent,x.value));
    box.querySelectorAll('[data-unlink]').forEach(x=>x.onclick=()=>link(x.dataset.unlink,x.dataset.parent,x.dataset.child,true));
    box.querySelectorAll('[data-receive]').forEach(target=>{
      const kind=target.dataset.receive || (target.dataset.kind==='tehnika'?'autod':'tootajad');
      const accepts=()=>dragged?.dataset.kind===kind && !state.busy;
      target.ondragover=e=>{
        if (!accepts()) return;
        e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect='copy'; target.classList.add('over');
      };
      target.ondragleave=e=>{ if (!target.contains(e.relatedTarget)) target.classList.remove('over'); };
      target.ondrop=e=>{
        if (!accepts()) return;
        e.preventDefault(); e.stopPropagation(); target.classList.remove('over');
        link(kind,target.dataset.parent || target.dataset.planItem,dragged.dataset.planItem);
      };
    });
    box.querySelectorAll('[data-plan-drop],[data-kit-drop]').forEach(target => {
      const accepts = () => dragged?.dataset.kind === (target.dataset.planDrop || target.dataset.kitDrop) && !state.busy;
      target.ondragover = e => {
        if (!accepts()) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        target.classList.add('over');
      };
      target.ondragleave = e => { if (!target.contains(e.relatedTarget)) target.classList.remove('over'); };
      target.ondrop = e => {
        e.preventDefault();
        target.classList.remove('over');
        if (accepts()) target.dataset.kitDrop ? link('tehnika','',dragged.dataset.planItem) : assign(dragged,true);
      };
    });
  }

  REG.brigaadid = {
    title: 'Brigaadid',
    render(box, ctx) {
      const { brigaadid, kasutajad, autod } = ctx.D(), E = ctx.E;
      const workers = kasutajad.filter(u => u.juht);
      const carName = a => [a.nimi, a.number].filter(Boolean).join(' · ');
      const form = (team = {}) => `<form class="team-form" data-team="${E(team.id || '')}">
        <div class="plan-filters"><label>Nimi<input name="nimi" value="${E(team.nimi || '')}" maxlength="80" required></label>
        </div><fieldset class="team-workers"><legend>Brigaadi autod</legend>${autod.map(a => `<label><input type="checkbox" name="autoIds" value="${E(a.id)}"${(team.autoIds || [team.autoId]).includes(a.id) ? ' checked' : ''}> ${E(a.nimi)} · ${E(kasutajad.filter(u=>a.kasutajad?.includes(u.id)).map(u=>u.nimi).join(', ') || 'Töötajad määramata')}</label>`).join('') || 'Lisa esmalt auto.'}</fieldset>
        <fieldset class="team-workers"><legend>Töötajad</legend>${workers.map(u => `<label class="keep"><input type="checkbox" name="kasutajad" value="${E(u.id)}"${team.kasutajad?.includes(u.id) ? ' checked' : ''}> ${E(u.nimi)}</label>`).join('') || '<p>Lisa töötaja õigusega „Kaart: juht“.</p>'}</fieldset>
        <div class="section-actions"><button type="submit" class="pri">${team.id ? 'Salvesta brigaad' : 'Lisa brigaad'}</button>${team.id ? '<button type="button" class="dang" data-delete-team>Kustuta</button>' : ''}</div>
      </form>`;
      box.innerHTML = `<section class="team-list"><details open><summary>Uus brigaad</summary>${ctx.selection?.tool ? `<small>Lisatakse tööplaani · ${E(ctx.D().toolaadid.find(t=>t.id===ctx.selection.tool)?.nimi)}</small>` : '<small>Lisa brigaad pärast salvestamist sobivasse tööplaani.</small>'}${form()}</details>
        ${brigaadid.map(team => `<details><summary>${E(team.nimi)} <small>${team.kasutajad.length} töötajat</small></summary>${form(team)}</details>`).join('')}</section>`;
      box.querySelectorAll('form').forEach(item => {
        const run = async action => {
          item.querySelectorAll('button').forEach(b => b.disabled = true);
          try { await action(); await ctx.changed(); ctx.rerender(); }
          catch (error) { ctx.toast(error.message); item.querySelectorAll('button').forEach(b => b.disabled = false); }
        };
        item.onsubmit = e => {
          e.preventDefault();
          const fields = new FormData(item);
          run(() => ctx.J('brigaad', { id: item.dataset.team || undefined, nimi: fields.get('nimi'), autoIds: fields.getAll('autoIds'), kasutajad: fields.getAll('kasutajad'),
            plaan: !item.dataset.team && ctx.selection?.tool ? {area:ctx.selection.area, tool:ctx.selection.tool} : undefined }));
        };
        const del = item.querySelector('[data-delete-team]');
        if (del) del.onclick = () => { if (confirm('Kustuta see brigaad?')) run(() => ctx.J('brigaad/' + item.dataset.team, undefined, 'DELETE')); };
      });
    }
  };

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
        const teams = new Set(ctx.D().brigaadid.filter(b=>b.kasutajad.includes(u.id) || (b.autoIds || [b.autoId]).some(a=>carIds.has(a))).map(b=>b.id));
        const sections = loigud.filter(l => l.maarangud?.length ? l.maarangud.some(m=>m.liik==='auto'?carIds.has(m.id):m.liik==='brigaad'?teams.has(m.id):m.id===u.id) : l.juhtId ? l.juhtId === u.id : carIds.has(l.autoId));
        return [u.id, { u, cars, carIds, categories, sections }];
      }));
      const chip = (label, color = '') => `<span class="people-tag">${color ? `<i style="--people-color:${E(color)}" aria-hidden="true"></i>` : ''}${E(label)}</span>`;
      box.innerHTML = `<div class="people-toolbar people-roster-tools"><label>Nimi või e-post<input type="search" data-worker-search placeholder="Otsi töötajat" value="${E(box.dataset.query || '')}"></label>
        <label>Auto<select data-worker-car><option value="">Kõik autod</option><option value="-">Ilma autota</option>${autod.map(a => `<option value="${E(a.id)}">${E(carName(a))}</option>`).join('')}</select></label>
        <p role="status" data-worker-count></p>${admin ? '<a href="#/kasutajad/uus-tootaja" class="btn pri" data-accounts>Lisa töötaja</a>' : ''}</div>
      <div class="people-roster">${[...employeeData.values()].map(({ u, cars, categories, sections }) => `<details class="people-worker" data-worker="${E(u.id)}"><summary>
        <div class="people-person"><span class="people-avatar" aria-hidden="true">${E(u.nimi.trim().split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase())}</span><div><strong>${E(u.nimi)}</strong><span>${E(u.email || u.kasutajanimi)}</span></div></div>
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
          row.hidden = !matchesCar || !`${u.nimi} ${u.email} ${u.kasutajanimi || ''}`.toLocaleLowerCase('et').includes(term);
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
