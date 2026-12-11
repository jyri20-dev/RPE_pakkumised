// Seaded → „Tehnika ja värvid“: tehnika (nt Džiip, Hako / Avant) määrab lõigu värvi kaardil.
(function () {
  'use strict';
  const FALLBACK = ['#16a34a', '#dc2626', '#2563eb', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569', '#0d9488', '#7c3aed'];
  const HEX = /^#[0-9a-f]{6}$/i;
  const CSS = `
.stg-th-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.stg-th-add .stg-th-addrow{display:grid;grid-template-columns:minmax(180px,1fr) auto;gap:12px;align-items:end}
.stg-th-add h3,.stg-th-card h3{margin:0;font-size:16px;line-height:1.25;overflow-wrap:anywhere}
.stg-th-add h3{margin-bottom:10px}
.stg-th-list{display:grid;gap:10px}
.stg-th-card{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 16px;align-items:start}
.stg-th-card.is-edit{grid-template-columns:1fr}
.stg-th-card.is-edit>.stg-th-sw{display:none}
.stg-th-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px 16px}
.stg-th-card.is-edit{border-color:var(--or,#f59e0b);box-shadow:0 0 0 3px rgb(250 162 28/.18)}
.stg-th-sw{width:64px;height:64px;border-radius:12px;border:1px solid rgb(0 0 0/.18);box-shadow:inset 0 0 0 3px rgb(255 255 255/.35);flex:none}
.stg-th-main{min-width:0;display:grid;gap:10px}
.stg-th-head{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.stg-th-head>div:first-child{min-width:0;flex:1 1 220px}
.stg-th-desc{margin:3px 0 0;font-size:14px;color:var(--mut,#5b6573);overflow-wrap:anywhere}
.stg-th-stats{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
.stg-th-sec{display:grid;gap:5px}
.stg-th-chips{display:flex;gap:6px;flex-wrap:wrap}
.stg-th-chips .stg-chip{max-width:100%;overflow-wrap:anywhere}
.stg-th-none{font-size:13px;color:var(--mut,#5b6573)}
.stg-th-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px 10px;max-height:190px;overflow:auto;border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:8px;background:#fff}
.stg-th-pick label{display:flex;gap:8px;align-items:flex-start;font-size:14px;font-weight:500;padding:3px 4px;border-radius:6px;cursor:pointer;min-width:0}
.stg-th-pick label:hover{background:#f3f4f6}
.stg-th-pick label span{min-width:0;overflow-wrap:anywhere}
.stg-th-pick small{display:block;color:var(--mut,#5b6573);font-size:12px}
.stg-th-cp{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.stg-th-big{position:relative;width:56px;height:56px;border-radius:12px;border:1px solid rgb(0 0 0/.2);box-shadow:inset 0 0 0 3px rgb(255 255 255/.35);cursor:pointer;flex:none;display:block}
.stg-th-big input{position:absolute;inset:0;width:100%;height:100%;min-height:0;opacity:0;cursor:pointer;border:0;padding:0}
.stg-th-big::after{content:'✎';position:absolute;right:-6px;bottom:-6px;width:22px;height:22px;border-radius:50%;background:#fff;border:1px solid var(--line,#d5d9de);display:grid;place-items:center;font-size:12px;color:#1b1d20;pointer-events:none}
.stg-th-big:focus-within{outline:3px solid var(--focus,#2563eb);outline-offset:2px}
.stg-th-pal{display:flex;gap:6px;flex-wrap:wrap;flex:1 1 200px;min-width:0}
.stg-th-pal button{width:28px;height:28px;min-height:0;padding:0;border-radius:8px;border:2px solid #fff;box-shadow:0 0 0 1px rgb(0 0 0/.25);position:relative}
.stg-th-pal button:hover{border-color:#fff;transform:scale(1.1)}
.stg-th-pal button[aria-pressed=true]{box-shadow:0 0 0 2px #1b1d20}
.stg-th-pal button[aria-pressed=true]::after{content:'✓';position:absolute;inset:0;display:grid;place-items:center;color:#fff;font-size:14px;font-weight:700;text-shadow:0 0 3px #000}
.stg-th-hex{width:104px!important;font-family:ui-monospace,Consolas,monospace;text-transform:lowercase}
.stg-th-hexw{display:grid;gap:3px}
.stg-th-hexw>span{font-size:12px;font-weight:600;color:var(--mut,#5b6573)}
.stg-th-form{display:grid;gap:14px}
.stg-th-warn{font-size:13px;margin:0 0 10px;display:flex;gap:8px;align-items:flex-start;padding:8px 12px;border-radius:10px;background:#f3f4f6}
.stg-th-warn.bad{background:#fff7e6;border:1px solid #f5c26b;color:#5a3a00}
.stg-th-err{color:#b42318;font-size:13px;font-weight:600;margin:0}
@media (max-width:760px){
  .stg-th-add .stg-th-addrow{grid-template-columns:1fr}
  .stg-th-card{grid-template-columns:1fr}
  .stg-th-sw{width:100%;height:14px;border-radius:7px}
  .stg-th-pick{grid-template-columns:1fr}
}`;

  function injectCss() {
    if (document.getElementById('stg-css-tehnika')) return;
    const st = document.createElement('style'); st.id = 'stg-css-tehnika'; st.textContent = CSS; document.head.appendChild(st);
  }

  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).tehnika = {
    title: 'Kategooriad ja värvid', icon: '◈',
    desc: 'Tehnika (nt Džiip, Hako / Avant) määrab lõigu värvi kaardil, legendis ja avalikus kaardivaates. Siin lisad tehnikat, muudad värvi ja nime ning seod töötajad ja autod.',
    count: ctx => ctx.D().tehnika.length,
    render(box, ctx) {
      injectCss();
      const E = ctx.E, D = ctx.D();
      const pal = ((D.palett && D.palett.length ? D.palett : FALLBACK).filter(c => HEX.test(c))).slice(0, 12);
      const cars = D.autod || [], users = D.kasutajad || [], tehs = D.tehnika || [], loigud = D.loigud || [];
      const carOf = id => cars.find(a => a.id === id);
      // lõigu tehnika: oma tehnika või auto tehnika (nagu kaart)
      const thIdOf = l => { const c = carOf(l.autoId); const id = l.tehnikaId || (c && c.tehnikaId); return tehs.some(t => t.id === id) ? id : ''; };
      const segCount = {}; let noTech = 0;
      for (const l of loigud) { const id = thIdOf(l); if (id) segCount[id] = (segCount[id] || 0) + 1; else noTech++; }
      const carLbl = a => (a.nimi || '') + (a.number ? ' ' + a.number : '');
      const userOf = id => users.find(u => u.id === id);
      const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

      // ---- värvivalija (suur ruut + paletinupud + hex) ----
      const cpHtml = (val, uid) => `<div class="stg-th-cp" data-cp>
        <label class="stg-th-big" title="Vali oma värv" style="background:${E(val)}"><input type="color" value="${E(val)}" aria-label="Värv (värvivalija)"></label>
        <div class="stg-th-pal" role="group" aria-label="Eelseatud värvid">${pal.map(c => `<button type="button" data-c="${E(c)}" style="background:${E(c)}" aria-pressed="${c.toLowerCase() === val.toLowerCase()}" aria-label="Värv ${E(c)}" title="${E(c)}"></button>`).join('')}</div>
        <label class="stg-th-hexw"><span>Hex-kood</span><input class="stg-th-hex" type="text" value="${E(val)}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Värvi hex-kood" id="stg_th_hex_${E(uid)}"></label></div>`;
      function bindCp(root) {
        const big = root.querySelector('.stg-th-big'), col = root.querySelector('input[type=color]'), hex = root.querySelector('.stg-th-hex');
        const set = (v, fromHex) => {
          v = v.toLowerCase(); root.dataset.val = v; big.style.background = v; col.value = v; if (!fromHex) hex.value = v; hex.removeAttribute('aria-invalid');
          root.querySelectorAll('.stg-th-pal button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c.toLowerCase() === v)));
        };
        root.querySelectorAll('.stg-th-pal button').forEach(b => b.onclick = () => set(b.dataset.c));
        col.oninput = () => set(col.value);
        hex.oninput = () => { let v = hex.value.trim(); if (v && v[0] !== '#') v = '#' + v; if (HEX.test(v)) set(v, true); else hex.setAttribute('aria-invalid', 'true'); };
        hex.onblur = () => { hex.value = root.dataset.val; hex.removeAttribute('aria-invalid'); };
        set(col.value);
        return { get: () => root.dataset.val };
      }
      const nextColor = () => { const used = new Set(tehs.map(t => (t.varv || '').toLowerCase())); return pal.find(c => !used.has(c.toLowerCase())) || pal[tehs.length % pal.length] || '#16a34a'; };

      async function send(body, okMsg) {
        try { await ctx.J('tehnika', body); await ctx.changed(); ctx.toast(okMsg); ctx.rerender(); return true; }
        catch (er) { ctx.toast(er && er.message ? er.message : 'Salvestamine ebaõnnestus'); return false; }
      }

      // ---- ülemine „Lisa tehnika“ kaart ----
      const addCard = `<form class="stg-card add stg-th-add" id="stg_th_add" novalidate aria-labelledby="stg_th_addh">
        <h3 id="stg_th_addh">Lisa kategooria</h3>
        <div class="stg-th-form">
          <div class="stg-th-addrow">
            <label class="stg-field"><span>Nimi</span><input type="text" id="stg_th_nimi" maxlength="60" placeholder="nt Džiip või Hako / Avant" autocomplete="off" required></label>
            <button type="submit" class="pri" id="stg_th_addb">Lisa</button>
          </div>
          <div><div class="stg-lbl" style="margin-bottom:6px">Värv kaardil</div>${cpHtml(nextColor(), 'new')}</div>
        </div></form>`;

      // ---- tehnika kaardi vaade ----
      function viewHtml(t) {
        const n = segCount[t.id] || 0, myCars = cars.filter(a => a.tehnikaId === t.id), ws = (t.tootajad || []).map(userOf).filter(Boolean);
        return `<div class="stg-th-sw" style="background:${E(t.varv)}" role="img" aria-label="Värv ${E(t.varv)}"></div>
        <div class="stg-th-main">
          <div class="stg-th-head"><div><h3>${E(t.nimi)}</h3>${t.kirjeldus ? `<p class="stg-th-desc">${E(t.kirjeldus)}</p>` : ''}
            <div class="stg-th-stats"><span class="stg-chip"><span class="stg-sw" style="background:${E(t.varv)}"></span>${E(t.varv)}</span><span class="stg-chip">${plural(n, 'lõik', 'lõiku')}</span><span class="stg-chip">${plural(myCars.length, 'auto', 'autot')}</span></div></div>
            <div class="stg-actions"><button type="button" data-act="edit" aria-label="Muuda tehnikat ${E(t.nimi)}">✎ Muuda</button><button type="button" class="stg-dang" data-act="del" aria-label="Kustuta tehnika ${E(t.nimi)}">Kustuta</button></div></div>
          <div class="stg-th-two"><div class="stg-th-sec"><span class="stg-lbl">Töötajad</span>${users.length || ws.length ? `<div class="stg-th-chips">${ws.map(u => `<span class="stg-chip">${E(u.nimi)}</span>`).join('') || '<span class="stg-th-none">Töötajaid pole seotud</span>'}</div>` : '<span class="stg-th-none">Kasutajate nimekiri pole saadaval</span>'}</div>
          <div class="stg-th-sec"><span class="stg-lbl">Autod</span><div class="stg-th-chips">${myCars.map(a => `<span class="stg-chip">${E(carLbl(a))}</span>`).join('') || '<span class="stg-th-none">Autosid pole seotud</span>'}</div></div></div>
        </div>`;
      }

      // ---- tehnika kaardi muutmisvorm (sama kaardi sees) ----
      function editHtml(t) {
        const wsel = new Set(t.tootajad || []);
        return `<div class="stg-th-sw" style="background:${E(t.varv)}" aria-hidden="true"></div>
        <form class="stg-th-main stg-th-form" novalidate aria-label="Muuda tehnikat ${E(t.nimi)}">
          <div class="stg-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
            <label class="stg-field"><span>Nimi</span><input type="text" name="nimi" value="${E(t.nimi)}" maxlength="60" autocomplete="off" required></label>
            <label class="stg-field"><span>Lühikirjeldus</span><input type="text" name="kirjeldus" value="${E(t.kirjeldus || '')}" maxlength="200" placeholder="nt Džiip lumesahaga, kõnniteed ja parklad" autocomplete="off"></label>
          </div>
          <div><div class="stg-lbl" style="margin-bottom:6px">Värv kaardil</div>${cpHtml(t.varv, t.id)}</div>
          <div class="stg-th-sec"><span class="stg-lbl" id="stg_thw_${E(t.id)}">Töötajad</span>${users.length ? `<div class="stg-th-pick" role="group" aria-labelledby="stg_thw_${E(t.id)}" data-k="w">${users.map(u => `<label><input type="checkbox" value="${E(u.id)}"${wsel.has(u.id) ? ' checked' : ''}><span>${E(u.nimi)}${u.email ? `<small>${E(u.email)}</small>` : ''}</span></label>`).join('')}</div>` : '<span class="stg-th-none">Kasutajate nimekiri pole saadaval, töötajaid siin ei muuda.</span>'}</div>
          <div class="stg-th-sec"><span class="stg-lbl" id="stg_tha_${E(t.id)}">Autod</span>${cars.length ? `<div class="stg-th-pick" role="group" aria-labelledby="stg_tha_${E(t.id)}" data-k="a">${cars.map(a => { const o = a.tehnikaId && a.tehnikaId !== t.id ? tehs.find(x => x.id === a.tehnikaId) : null; return `<label><input type="checkbox" value="${E(a.id)}"${a.tehnikaId === t.id ? ' checked' : ''}><span>${E(carLbl(a))}${a.liik || o ? `<small>${E(a.liik || '')}${a.liik && o ? ' · ' : ''}${o ? 'praegu: ' + E(o.nimi) : ''}</small>` : ''}</span></label>`; }).join('')}</div>` : '<span class="stg-th-none">Autosid pole. Lisa need jaotises „Autod“.</span>'}</div>
          <p class="stg-th-err" role="alert" hidden></p>
          <div class="stg-actions"><button type="submit" class="pri">Salvesta</button><button type="button" data-act="cancel">Tühista</button></div>
        </form>`;
      }

      const listHtml = tehs.length
        ? `<div class="stg-th-list">${tehs.map(t => `<section class="stg-card stg-th-card" data-id="${E(t.id)}" aria-label="${E(t.nimi)}">${viewHtml(t)}</section>`).join('')}</div>`
        : '<p class="stg-empty">Tehnikat pole veel. Lisa esimene ülal, nt „Džiip“ või „Hako / Avant“.</p>';

      box.innerHTML = addCard
        + `<h3 class="stg-h">Tehnika (${tehs.length})</h3>`
        + `<p class="stg-note stg-th-warn${noTech ? ' bad' : ''}" role="status"><span aria-hidden="true">${noTech ? '⚠️' : 'ℹ️'}</span><span><b>Tehnikata lõike: ${noTech}.</b> ${noTech ? 'Neil pole tehnikat (ega tehnikaga autot), seetõttu on need kaardil hallid.' : 'Kõigil lõikudel on tehnika.'}</span></p>`
        + listHtml;

      // ---- lisamine ----
      const addForm = box.querySelector('#stg_th_add'), addCp = bindCp(addForm.querySelector('[data-cp]')), nimiIn = addForm.querySelector('#stg_th_nimi'), addB = addForm.querySelector('#stg_th_addb');
      addForm.onsubmit = async e => {
        e.preventDefault(); const nimi = nimiIn.value.trim();
        if (!nimi) { ctx.toast('Sisesta tehnika nimi'); nimiIn.focus(); return; }
        addB.disabled = true; const ok = await send({ nimi, varv: addCp.get() }, 'Tehnika „' + nimi + '“ lisatud'); if (!ok) addB.disabled = false;
      };

      // ---- kaardid ----
      box.querySelectorAll('.stg-th-card').forEach(card => {
        const t = tehs.find(x => x.id === card.dataset.id); if (!t) return;
        const showView = focusAct => { card.classList.remove('is-edit'); card.innerHTML = viewHtml(t); bindView(); if (focusAct) { const b = card.querySelector(`[data-act=${focusAct}]`); if (b) b.focus(); } };
        function bindView() {
          card.querySelector('[data-act=edit]').onclick = showEdit;
          card.querySelector('[data-act=del]').onclick = async () => {
            const n = segCount[t.id] || 0, c = cars.filter(a => a.tehnikaId === t.id).length;
            const msg = `Kustutad tehnika „${t.nimi}“?\n\n` + (n ? `${plural(n, 'lõik', 'lõiku')} jääb ilma tehnikata (kaardil hall). Lõigud ise ei kustu.` : 'Ükski lõik seda tehnikat praegu ei kasuta.') + (c ? `\n${plural(c, 'auto', 'autot')} kaotab selle tehnika sidumise (autod ise ei kustu).` : '') + '\n\nSeda ei saa tagasi võtta.';
            if (!confirm(msg)) return;
            try {
              await ctx.J('tehnika/' + encodeURIComponent(t.id), undefined, 'DELETE');
              const S = ctx.S; if (S) { if (S.brush === t.id) S.brush = 'auto'; if (S.thFilter === t.id) S.thFilter = ''; }
              await ctx.changed(); ctx.toast('Tehnika „' + t.nimi + '“ kustutatud'); ctx.rerender();
            } catch (er) { ctx.toast(er && er.message ? er.message : 'Kustutamine ebaõnnestus'); }
          };
        }
        function showEdit() {
          card.classList.add('is-edit'); card.innerHTML = editHtml(t);
          const f = card.querySelector('form'), cpEl = f.querySelector('[data-cp]'), cp = bindCp(cpEl), err = f.querySelector('.stg-th-err'), sw = card.querySelector('.stg-th-sw');
          const syncSw = () => { sw.style.background = cp.get(); }; cpEl.addEventListener('click', syncSw); cpEl.addEventListener('input', syncSw);
          f.querySelector('[data-act=cancel]').onclick = () => showView('edit');
          f.nimi.focus(); f.nimi.select();
          f.onsubmit = async e => {
            e.preventDefault(); err.hidden = true;
            const nimi = f.nimi.value.trim(); if (!nimi) { err.textContent = 'Tehnika nimi ei tohi olla tühi.'; err.hidden = false; f.nimi.focus(); return; }
            const body = { id: t.id, nimi, kirjeldus: f.kirjeldus.value.trim(), varv: cp.get(), autod: [...f.querySelectorAll('[data-k=a] input:checked')].map(x => x.value) };
            if (users.length) { // tundmatud (nt mitteaktiivsed) töötajad jäävad alles
              const keep = (t.tootajad || []).filter(id => !userOf(id));
              body.tootajad = [...f.querySelectorAll('[data-k=w] input:checked')].map(x => x.value).concat(keep);
            }
            const btn = f.querySelector('button.pri'); btn.disabled = true;
            try { await ctx.J('tehnika', body); await ctx.changed(); ctx.toast('Tehnika salvestatud'); ctx.rerender(); }
            catch (er) { btn.disabled = false; const m = er && er.message ? er.message : 'Salvestamine ebaõnnestus'; ctx.toast(m); err.textContent = m; err.hidden = false; }
          };
        }
        bindView();
      });
    }
  };
})();
