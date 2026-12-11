// Seaded → Piirkonnad: töö tehakse piirkonnas (linn / vald). Lisa otsingust või kaardi kaadrist, nimeta ümber, kirjelda, kustuta.
(function () {
  'use strict';
  const CSS = `
.stg-ar-add h3{margin:0 0 2px;font-size:16px}
.stg-ar-add .stg-note{margin:0 0 10px}
.stg-ar-form{display:flex;gap:8px;align-items:flex-end}
.stg-ar-form .stg-field{flex:1}
.stg-ar-res{margin:10px 0 0;display:grid;gap:6px}
.stg-ar-res:empty{display:none}
.stg-ar-msg{margin:0;padding:8px 2px;font-size:14px;color:var(--mut)}
.stg-ar-msg.err{color:var(--red)}
.stg-ar-hit{width:100%;display:flex;align-items:center;gap:10px;text-align:left;justify-content:flex-start;padding:8px 12px;min-height:46px;border-radius:10px;background:var(--card)}
.stg-ar-hit[aria-pressed=true]{border-color:var(--or);background:var(--soft);box-shadow:0 0 0 2px rgb(250 162 28/.35)}
.stg-ar-hit .stg-ar-ht{flex:1;display:grid;gap:1px;line-height:1.25}
.stg-ar-hit b{font-size:15px}
.stg-ar-hit small{color:var(--mut);font-weight:400;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stg-ar-sel{margin-top:12px;padding:12px 14px;border:1px solid var(--or);border-radius:10px;background:var(--card);display:grid;gap:12px}
.stg-ar-selh{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.stg-ar-seg{border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.stg-ar-seg legend{padding:0;margin-bottom:6px}
.stg-ar-seg label{position:relative;cursor:pointer}
.stg-ar-seg input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
.stg-ar-seg span{display:inline-flex;align-items:center;min-height:38px;padding:4px 14px;border:1px solid var(--line);border-radius:999px;font-weight:600;font-size:14px;background:var(--card)}
.stg-ar-seg input:checked+span{background:var(--soft);border-color:var(--or);box-shadow:0 0 0 1px var(--or) inset}
.stg-ar-seg input:focus-visible+span{outline:3px solid var(--focus);outline-offset:2px}
.stg-ar-or{display:flex;align-items:center;gap:10px;margin:16px 0 10px;color:var(--mut);font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.stg-ar-or::before,.stg-ar-or::after{content:"";flex:1;height:1px;background:var(--line)}
.stg-ar-card{padding:14px 16px;border-left:4px solid var(--line)}
.stg-ar-card.on{border-left-color:var(--or);background:linear-gradient(90deg,var(--soft2),#fff 40%)}
.stg-ar-head{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;margin-bottom:6px}
.stg-ar-name{margin:0;font-size:18px;line-height:1.25;overflow-wrap:anywhere}
.stg-ar-on{background:var(--or);color:#2e1600}
.stg-ar-stats{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.stg-ar-desc{margin:0 0 8px;font-size:14px;color:var(--mut);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;white-space:pre-line}
.stg-ar-card .stg-actions{margin-top:8px}
.stg-ar-card .stg-actions button{min-height:38px;padding:4px 12px;font-size:14px}
.stg-ar-card .stg-actions .stg-ar-sp{margin-left:auto}
.stg-ar-panel{margin-top:12px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:#fafbfc;display:grid;gap:10px}
.stg-ar-panel.warn{border-color:#f3b8b3;background:#fdf3f2}
.stg-ar-panel p{margin:0;font-size:14px}
.stg-ar-cnt{font-size:12px;color:var(--mut);text-align:right}
.stg-ar-panel textarea{min-height:130px;resize:vertical}
button.stg-ar-del{background:var(--red);border-color:var(--red);color:#fff}
button.stg-ar-del:hover{background:var(--red);filter:brightness(.92)}
@media (max-width:760px){
  .stg-ar-form{flex-direction:column;align-items:stretch}
  .stg-ar-stats{margin-left:0;width:100%}
  .stg-ar-card .stg-actions{display:grid;grid-template-columns:1fr 1fr}
  .stg-ar-card .stg-actions .stg-ar-go{grid-column:1/-1}
  .stg-ar-card .stg-actions [data-a=desc]{order:2}
  .stg-ar-card .stg-actions [data-a=frame]{order:3;grid-column:1/-1}
  .stg-ar-card .stg-actions .stg-ar-sp{margin-left:0;grid-column:1/-1;order:4}
  .stg-ar-seg span{min-height:42px}
}`;

  let ST = null;
  const fresh = box => ({ box, q: '', res: null, msg: '', err: false, sel: null, km: 0, name: '', touched: false, fnm: '' });
  const grow = (bb, km) => {
    if (!km) return bb.slice();
    const dla = km / 111.32, dlo = km / (111.32 * Math.cos(((bb[0] + bb[2]) / 2) * Math.PI / 180));
    return [bb[0] - dla, bb[1] - dlo, bb[2] + dla, bb[3] + dlo];
  };
  const dims = bb => [(bb[3] - bb[1]) * 111.32 * Math.cos(((bb[0] + bb[2]) / 2) * Math.PI / 180), (bb[2] - bb[0]) * 111.32];
  const km1 = n => n >= 10 ? String(Math.round(n)) : (Math.round(n * 10) / 10).toString().replace('.', ',');
  const sizeTxt = bb => { if (!bb || bb.length < 4) return ''; const [w, h] = dims(bb); return `≈ ${km1(w)} × ${km1(h)} km`; };
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

  function render(box, ctx) {
    if (!ST || ST.box !== box) ST = fresh(box);
    const E = ctx.E, areas = () => ctx.D().piirkonnad || [];
    if (!document.getElementById('stg-css-piirkonnad')) {
      const st = document.createElement('style'); st.id = 'stg-css-piirkonnad'; st.textContent = CSS; document.head.appendChild(st);
    }
    const sameName = (nm, exceptId) => areas().find(p => p.id !== exceptId && p.nimi.trim().toLowerCase() === nm.trim().toLowerCase());
    // nupp lukku kuni toiming valmis; vead toastiks
    const run = async (btn, fn) => {
      if (btn) btn.disabled = true;
      try { return await fn(); } catch (er) { ctx.toast((er && er.message) || String(er)); } finally { if (btn && btn.isConnected) btn.disabled = false; }
    };
    const refreshAll = async () => { await ctx.changed(); ctx.rerender(); };

    box.innerHTML = `
      <section class="stg-card add stg-ar-add" aria-labelledby="ar_h">
        <h3 id="ar_h">Lisa piirkond</h3>
        <p class="stg-note">Otsi linn, vald või alevik, vali sobiv tulemus ja lisa see tööpiirkonnaks.</p>
        <form class="stg-ar-form" id="ar_sf" autocomplete="off">
          <label class="stg-field"><span>Koha otsing</span><input id="ar_q" type="search" required minlength="2" maxlength="100" placeholder="nt Keila, Viimsi vald, Paldiski" value="${E(ST.q)}"></label>
          <button type="submit" class="pri" id="ar_sb">Otsi</button>
        </form>
        <div class="stg-ar-res" id="ar_res" role="status" aria-live="polite"></div>
        <div id="ar_sel"></div>
        <div class="stg-ar-or" aria-hidden="true">või</div>
        <form class="stg-ar-form" id="ar_ff" autocomplete="off">
          <label class="stg-field"><span>Nimi kaardi praegusele kaadrile</span><input id="ar_fn" maxlength="80" placeholder="nt Tööala Põhja-Tallinn" value="${E(ST.fnm)}"></label>
          <button type="submit" id="ar_fb">Kasuta kaardi praegust kaadrit</button>
        </form>
      </section>
      <h3 class="stg-h" id="ar_lh"></h3>
      <div id="ar_list"></div>`;
    const $ = s => box.querySelector(s);
    const candName = () => { const t = ST.sel; return !t ? '' : (ST.km ? `${t.nimi} + ümbrus` : t.nimi); };

    // ---------- otsingutulemused ----------
    function paintRes() {
      const r = $('#ar_res');
      if (ST.msg) { r.innerHTML = `<p class="stg-ar-msg${ST.err ? ' err' : ''}">${E(ST.msg)}</p>`; return; }
      if (!ST.res) { r.innerHTML = ''; return; }
      r.innerHTML = ST.res.map((t, i) => `<button type="button" class="stg-ar-hit" data-i="${i}" aria-pressed="${ST.sel === t}"><span class="stg-ar-ht"><b>${E(t.nimi)}</b>${t.kirjeldus ? `<small>${E(t.kirjeldus)}</small>` : ''}</span>${t.liik ? `<span class="stg-chip">${E(t.liik)}</span>` : ''}</button>`).join('');
      r.querySelectorAll('.stg-ar-hit').forEach(b => b.onclick = () => {
        const t = ST.res[+b.dataset.i]; if (ST.sel !== t) { ST.sel = t; ST.touched = false; }
        ST.name = candName(); paintRes(); paintSel();
        const nb = $(`.stg-ar-hit[data-i="${b.dataset.i}"]`); if (nb) nb.focus();
      });
    }

    // ---------- valitud tulemus: laiendus, nimi, lisa ----------
    function paintSel() {
      const t = ST.sel, c = $('#ar_sel');
      if (!t) { c.innerHTML = ''; return; }
      const lk = t.liik ? t.liik.toLowerCase() : 'ala';
      const opts = [[0, 'Ainult ' + lk], [3, '+ lähiümbrus 3 km'], [10, '+ ümbrus 10 km']];
      c.innerHTML = `<div class="stg-ar-sel">
        <div class="stg-ar-selh"><b>Valitud: ${E(t.nimi)}</b>${t.liik ? `<span class="stg-chip">${E(t.liik)}</span>` : ''}</div>
        <fieldset class="stg-ar-seg"><legend class="stg-lbl">Ala suurus</legend>${opts.map(([k, tx]) => `<label><input type="radio" name="ar_km" value="${k}"${k === ST.km ? ' checked' : ''}><span>${E(tx)}</span></label>`).join('')}</fieldset>
        <label class="stg-field"><span>Piirkonna nimi</span><input id="ar_nm" maxlength="80" value="${E(ST.name)}"></label>
        <p class="stg-note" id="ar_nt"></p>
        <div class="stg-actions"><button type="button" class="pri" id="ar_ok"></button><button type="button" id="ar_no">Tühista</button></div></div>`;
      const upd = () => {
        const bb = grow(t.bbox, ST.km), ex = sameName(ST.name);
        $('#ar_nt').textContent = `Ala suurus ${sizeTxt(bb)}.` + (ex ? ' Sama nimega piirkond on juba olemas – selle ala uuendatakse.' : '');
        $('#ar_ok').textContent = ex ? 'Uuenda piirkonda' : 'Lisa piirkond';
      };
      upd();
      c.querySelectorAll('input[name=ar_km]').forEach(i => i.onchange = () => {
        ST.km = +i.value; if (!ST.touched) { ST.name = candName(); $('#ar_nm').value = ST.name; } upd();
      });
      $('#ar_nm').oninput = e => { ST.name = e.target.value; ST.touched = true; upd(); };
      $('#ar_no').onclick = () => { ST.sel = null; ST.km = 0; ST.touched = false; paintRes(); paintSel(); $('#ar_q').focus(); };
      $('#ar_ok').onclick = e => run(e.currentTarget, async () => {
        const nm = ST.name.trim(); if (nm.length < 2) { ctx.toast('Sisesta piirkonna nimi (vähemalt 2 tähte)'); $('#ar_nm').focus(); return; }
        const ex = sameName(nm);
        await add(nm, grow(t.bbox, ST.km), 14, ex && ex.id);
      });
    }

    // lisa/uuenda piirkond ja tee see aktiivseks
    async function add(nimi, bbox, zoom, id) {
      const r = await ctx.J('piirkond', { id: id || undefined, nimi, bbox, zoom });
      ST = fresh(box); // vorm ja otsing tühjaks
      await ctx.selectArea(r.piirkond.id);
      ctx.toast(`Piirkond „${nimi}“ ${id ? 'uuendatud' : 'lisatud'} ja valitud`);
      await refreshAll();
    }

    $('#ar_q').oninput = e => { ST.q = e.target.value; };
    $('#ar_sf').onsubmit = async e => {
      e.preventDefault(); const q = $('#ar_q').value.trim(); ST.q = q;
      if (q.length < 2) { ST.msg = 'Sisesta vähemalt 2 tähte.'; ST.err = true; ST.res = null; paintRes(); return; }
      ST.msg = 'Otsin…'; ST.err = false; paintRes(); const sb = $('#ar_sb'); sb.disabled = true;
      try {
        const r = await ctx.J('otsi?q=' + encodeURIComponent(q)), seen = new Set();
        ST.res = (r.tulemused || []).filter(t => { const k = t.nimi + '|' + t.liik; if (seen.has(k) || !Array.isArray(t.bbox)) return false; seen.add(k); return true; });
        ST.msg = ST.res.length ? '' : 'Ei leidnud midagi. Proovi teist kirjapilti või lähedasemat kohanime.'; ST.err = false;
        if (ST.sel && !ST.res.includes(ST.sel)) { ST.sel = null; paintSel(); }
      } catch (er) { ST.res = null; ST.msg = (er && er.message) || 'Otsing ebaõnnestus'; ST.err = true; }
      sb.disabled = false; paintRes();
    };
    $('#ar_fn').oninput = e => { ST.fnm = e.target.value; };
    $('#ar_ff').onsubmit = e => {
      e.preventDefault();
      return run($('#ar_fb'), async () => {
        const nm = $('#ar_fn').value.trim(); if (nm.length < 2) { ctx.toast('Sisesta piirkonna nimi (vähemalt 2 tähte)'); $('#ar_fn').focus(); return; }
        const v = ctx.mapView(); if (!v) { ctx.toast('Kaart pole avatud – kaadrit ei saa lugeda'); return; }
        const ex = sameName(nm);
        await add(nm, v.bbox, v.zoom, ex && ex.id);
      });
    };

    // ---------- piirkondade nimekiri ----------
    const list = $('#ar_list');
    function paintList() {
      const D = ctx.D(), as = areas(), act = ctx.S.piirkond;
      $('#ar_lh').textContent = as.length ? `Piirkonnad (${as.length})` : 'Piirkonnad';
      if (!as.length) { list.innerHTML = '<p class="stg-empty">Piirkondi pole veel. Otsi ülalt linn või vald ja lisa see – töö ja märgid tehakse alati mõnes piirkonnas.</p>'; return; }
      list.innerHTML = as.map(p => {
        const nl = (D.loigud || []).filter(l => l.piirkondId === p.id).length, nm = (D.margid || []).filter(m => m.piirkondId === p.id).length;
        return `<article class="stg-card stg-ar-card${act === p.id ? ' on' : ''}" data-id="${E(p.id)}">
          <div class="stg-ar-head"><h4 class="stg-ar-name">${E(p.nimi)}</h4>${act === p.id ? '<span class="stg-chip stg-ar-on">Aktiivne</span>' : ''}
            <div class="stg-ar-stats"><span class="stg-chip">${plural(nl, 'lõik', 'lõiku')}</span><span class="stg-chip">${plural(nm, 'märk', 'märki')}</span>${p.bbox ? `<span class="stg-chip" title="Piirkonna kaader">${E(sizeTxt(p.bbox))}</span>` : ''}</div></div>
          ${p.kirjeldus ? `<p class="stg-ar-desc">${E(p.kirjeldus)}</p>` : ''}
          <div class="stg-actions">
            <button type="button" class="pri stg-ar-go" data-a="go">Ava kaardil</button>
            <button type="button" data-a="ren" aria-expanded="false">Nimeta ümber</button>
            <button type="button" data-a="frame" title="Salvesta kaardil praegu nähtav ala selle piirkonna kaadriks">Salvesta praegune kaader</button>
            <button type="button" data-a="desc" aria-expanded="false">Töö kirjeldus</button>
            <button type="button" data-a="avalik" aria-expanded="false">${p.avalik ? 'Avalik kaart: nähtav' : 'Avalik kaart: peidetud'}</button>
            <button type="button" class="stg-dang stg-ar-sp" data-a="del" aria-expanded="false">Kustuta</button>
          </div>
          <div class="stg-ar-pn" role="region" aria-live="polite"></div></article>`;
      }).join('');
      list.querySelectorAll('.stg-ar-card').forEach(bindCard);
    }

    function bindCard(card) {
      const id = card.dataset.id, pn = card.querySelector('.stg-ar-pn'), P = () => areas().find(x => x.id === id);
      const btn = a => card.querySelector(`[data-a="${a}"]`);
      const closePanel = () => { pn.innerHTML = ''; card.querySelectorAll('[aria-expanded]').forEach(b => b.setAttribute('aria-expanded', 'false')); };
      // avab paneeli (või sulgeb, kui sama paneel on juba lahti)
      const toggle = (a, html, warn) => {
        const was = btn(a).getAttribute('aria-expanded') === 'true'; closePanel(); if (was) return null;
        btn(a).setAttribute('aria-expanded', 'true'); pn.innerHTML = `<div class="stg-ar-panel${warn ? ' warn' : ''}">${html}</div>`;
        const first = pn.querySelector('input,textarea,button'); if (first) first.focus(); return pn.firstElementChild;
      };

      btn('go').onclick = e => run(e.currentTarget, async () => { await ctx.selectArea(id); ctx.close(); });

      btn('ren').onclick = () => {
        const p = P(), el = toggle('ren', `<label class="stg-field"><span>Piirkonna uus nimi</span><input maxlength="80" value="${E(p.nimi)}"></label>
          <div class="stg-actions"><button type="button" class="pri" data-s>Salvesta nimi</button><button type="button" data-c>Tühista</button></div>`);
        if (!el) return; const inp = el.querySelector('input'); inp.select();
        const save = () => run(el.querySelector('[data-s]'), async () => {
          const n = inp.value.trim(); if (n.length < 2) { ctx.toast('Nimi peab olema vähemalt 2 tähte'); inp.focus(); return; }
          if (n === p.nimi) { closePanel(); return; }
          if (sameName(n, id)) { ctx.toast('Selle nimega piirkond on juba olemas'); inp.focus(); return; }
          await ctx.J('piirkond', { id, nimi: n }); ctx.toast('Nimi salvestatud'); await refreshAll();
        });
        el.querySelector('[data-s]').onclick = save; inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
        el.querySelector('[data-c]').onclick = () => { closePanel(); btn('ren').focus(); };
      };

      btn('frame').onclick = e => run(e.currentTarget, async () => {
        const p = P(), v = ctx.mapView(); if (!v) { ctx.toast('Kaart pole avatud – kaadrit ei saa lugeda'); return; }
        await ctx.J('piirkond', { id, nimi: p.nimi, bbox: v.bbox, zoom: v.zoom });
        if (ctx.S.piirkond === id) await ctx.selectArea(id); // lähtestab tänavate vahemälu uue kaadri jaoks
        ctx.toast('Kaader salvestatud'); await refreshAll();
      });

      btn('desc').onclick = () => {
        const p = P(), el = toggle('desc', `<label class="stg-field"><span>Töö kirjeldus – mida selles piirkonnas tehakse</span><textarea maxlength="1500" placeholder="nt Talvine lumetõrje ja libedustõrje kõnniteedel ning parklates">${E(p.kirjeldus || '')}</textarea></label>
          <div class="stg-ar-cnt"></div>
          <div class="stg-actions"><button type="button" class="pri" data-s>Salvesta kirjeldus</button><button type="button" data-c>Tühista</button></div>`);
        if (!el) return; const ta = el.querySelector('textarea'), cnt = el.querySelector('.stg-ar-cnt');
        const upd = () => { cnt.textContent = `${ta.value.length} / 1500`; }; upd(); ta.oninput = upd;
        el.querySelector('[data-s]').onclick = e => run(e.currentTarget, async () => {
          await ctx.J('piirkond', { id, nimi: p.nimi, kirjeldus: ta.value }); ctx.toast('Kirjeldus salvestatud'); await refreshAll();
        });
        el.querySelector('[data-c]').onclick = () => { closePanel(); btn('desc').focus(); };
      };

      btn('avalik').onclick = () => {
        const p = P(), pane = toggle('avalik', `<p>Piirkonna töölõike ja nende olekut näeb avalikul kaardil igaüks, kellel on link.</p><div class="stg-actions"><button type="button" class="pri" data-publish>${p.avalik ? 'Peida avalikult kaardilt' : 'Kuva avalikul kaardil'}</button></div>`);
        if (!pane) return;
        const button = pane.querySelector('[data-publish]');
        button.onclick = () => run(button, async () => {
          await ctx.J('piirkond', { id, nimi: p.nimi, avalik: !p.avalik });
          ctx.toast(p.avalik ? 'Piirkond peidetud avalikult kaardilt' : 'Piirkond avalikul kaardil nähtav');
          await refreshAll();
        });
      };

      btn('del').onclick = () => {
        const p = P(), D = ctx.D(), nl = (D.loigud || []).filter(l => l.piirkondId === id).length, nm = (D.margid || []).filter(m => m.piirkondId === id).length;
        const what = nl || nm ? `Koos piirkonnaga kustuvad lõplikult ka selle <b>${plural(nl, 'lõik', 'lõiku')}</b> ja <b>${plural(nm, 'märk', 'märki')}</b>.` : 'Piirkonnas pole lõike ega märke.';
        const el = toggle('del', `<p>Kustutad piirkonna <b>„${E(p.nimi)}“</b>? ${what} Seda ei saa tagasi võtta.</p>
          <div class="stg-actions"><button type="button" class="stg-ar-del" data-s>${nl || nm ? 'Jah, kustuta koos lõikude ja märkidega' : 'Jah, kustuta piirkond'}</button><button type="button" data-c>Tühista</button></div>`, true);
        if (!el) return;
        el.querySelector('[data-c]').onclick = () => { closePanel(); btn('del').focus(); }; el.querySelector('[data-c]').focus();
        el.querySelector('[data-s]').onclick = e => run(e.currentTarget, async () => {
          await ctx.J('piirkond/' + encodeURIComponent(id) + '?koos=1', undefined, 'DELETE');
          if (ctx.S.piirkond === id) ctx.S.piirkond = '';
          await ctx.changed();
          const left = areas();
          if (!ctx.S.piirkond && left[0]) await ctx.selectArea(left[0].id); // aktiivne piirkond jääb alati mõistlikuks
          ctx.toast(`Piirkond „${p.nimi}“ kustutatud`); ctx.rerender();
        });
      };
    }

    paintRes(); paintSel(); paintList();
  }

  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).piirkonnad = {
    title: 'Piirkonnad', icon: '📍',
    desc: 'Töö tehakse piirkonnas (linn või vald). Lisa piirkond otsingust või kaardi kaadrist, kirjelda tööd ja ava piirkond kaardil.',
    count: ctx => ctx.D().piirkonnad.length,
    render
  };
})();
