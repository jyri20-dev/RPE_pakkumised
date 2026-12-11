// Kaardi kaamerad: märgid kaardil (klõps → pilt), kuni 3 väikest elavat pilti ilmakaardi all, valik ja suur vaade.
// too.js kutsub: RPETOO_KAM.sync(api) piirkonna/kaardi muutudes, RPETOO_KAM.destroy() vaatest lahkudes, RPETOO_KAM.bottom() legendi paigutuseks.
(function () {
  'use strict';
  const root = window;
  const CSS = `
#t_cam{position:absolute;right:12px;z-index:1000;width:300px;max-width:calc(100% - 24px);box-sizing:border-box;padding:8px 10px;background:var(--card);border:1px solid var(--line);border-radius:10px;box-shadow:0 3px 14px #19293620;color:var(--ink);font-size:13px}
#t_cam[hidden]{display:none}
#t_cam .cm-h{display:flex;align-items:center;gap:4px}
#t_cam .cm-h #cm_gallery{flex:1;min-width:0;text-align:left;background:none;border-color:transparent;font-weight:700}
#t_cam .cm-h button{min-height:28px;padding:2px 7px;font-size:12.5px;white-space:nowrap}
#t_cam .cm-g{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px}
#t_cam.fold .cm-g,#t_cam.fold .cm-pl,#t_cam.fold .cm-em{display:none}
#t_cam .cm-t{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:2px;min-width:0;border-radius:6px}
#t_cam .cm-t:focus-visible,#t_cam .cm-h button:focus-visible{outline:2px solid var(--or,#f59e0b);outline-offset:2px}
#t_cam .cm-t .im{aspect-ratio:4/3;width:100%;border-radius:6px;overflow:hidden;background:#1d2733;display:grid;place-items:center;color:#9aa7b5;font-size:11px;text-align:center}
#t_cam .cm-t img{width:100%;height:100%;object-fit:cover;display:block}
#t_cam .cm-t span.nm{font-size:11px;line-height:1.2;color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#t_cam .cm-t .st{font-size:10.5px;line-height:1.25;color:var(--mut);min-height:13px;display:grid;gap:2px;overflow-wrap:anywhere}
#t_cam .cm-t .st .w{color:light-dark(#a02628,#ffb9b8);font-weight:700}
#t_cam .cm-pl{margin-top:6px;max-height:190px;overflow:auto;border-top:1px solid var(--line);padding-top:4px}
#t_cam .cm-pl label{display:flex;gap:8px;align-items:center;padding:3px 0;font-size:13px;cursor:pointer}
#t_cam .cm-pl small{color:var(--mut)}
#t_cam .cm-em{margin:6px 0 0;font-size:12.5px;color:var(--mut)}
.cm-mk{background:none;border:0}
.cm-mk span{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#1d2733;color:#fff;border:2px solid #fff;box-shadow:0 1px 6px #0005;font-size:13px}
.cm-pop{width:260px}
.cm-pop img{width:100%;border-radius:6px;display:block;background:#1d2733;min-height:120px}
.cm-pop .cm-pi{font-size:12.5px;margin:4px 0;color:var(--mut)}
.cm-modal{position:fixed;inset:0;z-index:5000;background:#0009;display:grid;place-items:center;padding:12px}
.cm-box{background:var(--card,#fff);color:var(--ink,#111);border-radius:12px;max-width:min(1100px,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden}
.cm-box header{display:flex;gap:8px;align-items:center;padding:8px 12px}
.cm-box header h2{margin:0;font-size:17px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cm-box .im{background:#10171f;display:grid;place-items:center;min-height:200px;overflow:auto}
.cm-box .im img{max-width:100%;max-height:calc(100vh - 170px);display:block}
.cm-box footer{padding:8px 12px;font-size:13px;color:var(--mut);display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.cm-box button{min-height:34px}
@media (max-width:800px){#t_cam{width:calc(100% - 24px)}}`;
  const SEL = a => 'rpe_kaart_kam_' + a.id, FOLD = 'rpe_kaart_kam_peidus', MARKS = 'rpe_kaart_kam_margid';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* privaatrežiim */ } } };
  let api = null, data = null, loading = null, layer = null, layerMap = null, timer = 0, picking = false, modal = null, modalT = 0, gen = 0;
  const phone = matchMedia('(max-width: 800px)');
  let mobileOpen = false;
  let mobileAreaId;
  phone.addEventListener('change', () => { if (api) render(); });

  function css() { if (document.getElementById('cm-css')) return; const s = document.createElement('style'); s.id = 'cm-css'; s.textContent = CSS; document.head.appendChild(s); }
  const E = s => api.E(s);
  const inBox = (c, b) => b && c.lat >= b[0] && c.lat <= b[2] && c.lon >= b[1] && c.lon <= b[3];
  function areaCams(a) {
    if (!a || !data) return [];
    const la = (a.bbox[0] + a.bbox[2]) / 2, lo = (a.bbox[1] + a.bbox[3]) / 2, d2 = c => (c.lat - la) ** 2 + (c.lon - lo) ** 2;
    return data.kaamerad.filter(c => c.piirkondId === a.id || inBox(c, a.bbox)).sort((x, y) => (y.pilt - x.pilt) || d2(x) - d2(y));
  }
  function picks(a, cams) {
    let ids = []; try { ids = JSON.parse(ls.get(SEL(a)) || '[]'); } catch (e) { ids = []; }
    let p = ids.map(id => cams.find(c => c.id === id)).filter(Boolean);
    if (!p.length) p = cams.filter(c => c.pilt).slice(0, 3);
    return p.slice(0, 3);
  }
  const imgUrl = (c, bust) => '/api/too/kaamerad/' + encodeURIComponent(c.id) + '/pilt' + (bust ? '?t=' + Date.now() : '');
  const fmtAeg = ms => { if (!ms) return ''; const d = new Date(ms), z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  async function load(force) {
    if (data && !force) return data;
    if (!loading) loading = api.J('kaamerad').then(r => { data = r; return r; }).catch(() => { data = data || { kaamerad: [] }; return data; }).finally(() => { loading = null; });
    return loading;
  }
  async function infoHtml(c, box) {
    try { const r = await api.J('kaamerad/' + encodeURIComponent(c.id) + '/info'), i = r.info; if (!i || !box.isConnected) return;
      box.textContent = `${c.olek && c.olek.ai && c.olek.ai.kommentaar ? 'AI: ' + c.olek.ai.kommentaar + ' · ' : ''}Tee: ${i.tee}${i.teeTemp != null ? ', ' + String(i.teeTemp).replace('.', ',') + ' °C' : ''}${i.ohuTemp != null ? ' · õhk ' + String(i.ohuTemp).replace('.', ',') + ' °C' : ''}${i.pildiAeg ? ' · pilt ' + fmtAeg(i.pildiAeg) : ''}`;
    } catch (e) { /* info pole kohustuslik */ }
  }

  // ---------- suur vaade ----------
  function galleryStatus(c, node) {
    fillSt(c, node, null, true);
    return api.J('kaamerad/' + encodeURIComponent(c.id) + '/info').then(r => {
      if (node.isConnected) fillSt(c, node, r.info, true);
    }).catch(() => {});
  }
  function openGallery(cams, focus = document.activeElement) {
    closeModal();
    const d = document.createElement('dialog');
    modal = d; d.prev = focus; d.className = 'cm-gallery'; d.setAttribute('aria-labelledby', 'cm_gallery_title');
    d.innerHTML = `<header><div><h2 id="cm_gallery_title">Kaamerad</h2><p>${E(api.area()?.nimi || '')}</p></div><button type="button" class="cm-close" autofocus aria-label="Sulge kaamerad">✕</button></header>
      <div class="cm-wall">${cams.map(c => `<article data-cam="${E(c.id)}"><button type="button" aria-label="Ava suurelt: ${E(c.nimi)}"><img alt="${E(c.nimi)}" loading="lazy" src="${imgUrl(c, true)}"></button><h3>${E(c.nimi)}</h3><div class="st" aria-live="polite"></div>${api.canEdit() && data?.seire?.ai ? '<button type="button" class="cm-analyse">Analüüsi värsket pilti</button><small class="cm-result" role="status"></small>' : ''}</article>`).join('') || '<p>Selles piirkonnas pole pildiga kaameraid.</p>'}</div>`;
    document.body.appendChild(d); d.showModal();
    d.querySelector('.cm-close').onclick = closeModal;
    d.addEventListener('cancel', e => { e.preventDefault(); closeModal(); });
    const refresh = () => {
      if (modal !== d || document.hidden) return;
      d.querySelectorAll('[data-cam]').forEach((row, i) => {
        const c = areaCams(api.area()).find(x => x.id === cams[i].id) || cams[i];
        galleryStatus(c, row.querySelector('.st'));
      });
    };
    d.querySelectorAll('[data-cam]').forEach((row, i) => {
      row.querySelector('button').onclick = () => openModal(cams[i], cams, () => openGallery(cams, focus));
      const analyse = row.querySelector('.cm-analyse');
      if (analyse) analyse.onclick = async () => {
        analyse.disabled = true; const status = row.querySelector('.cm-result');
        status.textContent = 'Analüüsin…';
        try {
          const result = await api.J('kaamerad/' + encodeURIComponent(cams[i].id) + '/analuusi', {});
          await galleryStatus({ ...cams[i], olek: { ai: result.ai } }, row.querySelector('.st'));
          status.textContent = 'Pildihinnang värskendatud';
        } catch (e) { status.textContent = e.message; }
        finally { analyse.disabled = false; }
      };
      row.querySelector('img').onerror = e => { e.target.alt = 'Pilti ei saanud laadida'; };
    });
    refresh();
    modalT = setInterval(async () => {
      if (modal !== d || document.hidden) return;
      d.querySelectorAll('img').forEach((img, i) => { img.src = imgUrl(cams[i], true); });
      await load(true); refresh();
    }, 60000);
  }
  function closeModal(restore = true) { if (!modal) return; clearInterval(modalT); document.removeEventListener('keydown', onKey, true); const prev = modal.prev; modal.remove(); modal = null; if (restore && prev?.isConnected) prev.focus(); }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); const back = modal?.back; closeModal(); back?.(); } else if (e.key === 'ArrowRight') nav(1); else if (e.key === 'ArrowLeft') nav(-1); }
  let modalCams = [], modalIdx = 0;
  function nav(d) { if (!modal || modalCams.length < 2) return; modalIdx = (modalIdx + d + modalCams.length) % modalCams.length; paintModal(); }
  function paintModal() {
    const c = modalCams[modalIdx]; if (!c || !modal) return;
    modal.querySelector('h2').textContent = c.nimi;
    const im = modal.querySelector('.im'); im.innerHTML = `<img alt="Kaamera „${E(c.nimi)}“ pilt" src="${imgUrl(c, true)}">`;
    im.querySelector('img').onerror = () => { im.innerHTML = '<p style="padding:30px;color:#9aa7b5">Pilti ei saanud laadida. Proovi hiljem uuesti.</p>'; };
    modal.querySelector('.cm-pg').textContent = modalCams.length > 1 ? `${modalIdx + 1} / ${modalCams.length}` : '';
    const inf = modal.querySelector('.cm-in'); galleryStatus(c, inf);
  }
  function openModal(c, list, back) {
    closeModal(!back); const prev = document.activeElement;
    modalCams = (list && list.length ? list : [c]); modalIdx = Math.max(0, modalCams.findIndex(x => x.id === c.id));
    modal = document.createElement('div'); modal.className = 'cm-modal'; modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-label', 'Kaamera pilt'); modal.prev = prev; modal.back = back;
    modal.innerHTML = `<div class="cm-box"><header><h2></h2><span class="cm-pg"></span><button type="button" id="cm_pv" aria-label="Eelmine kaamera">‹</button><button type="button" id="cm_nx" aria-label="Järgmine kaamera">›</button><button type="button" id="cm_x" aria-label="Sulge">✕</button></header><div class="im"></div><footer><span class="cm-in"></span><span>Pilt uueneb ise ~30 s järel</span></footer></div>`;
    document.body.appendChild(modal);
    modal.onclick = e => { if (e.target === modal) closeModal(); };
    modal.querySelector('#cm_x').onclick = () => { closeModal(); back?.(); }; modal.querySelector('#cm_pv').onclick = () => nav(-1); modal.querySelector('#cm_nx').onclick = () => nav(1);
    modal.querySelectorAll('#cm_pv,#cm_nx').forEach(b => { b.hidden = modalCams.length < 2; });
    document.addEventListener('keydown', onKey, true);
    paintModal(); modal.querySelector('#cm_x').focus();
    modalT = setInterval(() => { if (modal && !document.hidden) { const img = modal.querySelector('.im img'); if (img) img.src = imgUrl(modalCams[modalIdx], true); } }, 30000);
  }

  // ---------- kaardi märgid ----------
  function popup(c, list) {
    const d = document.createElement('div'); d.className = 'cm-pop';
    d.innerHTML = `<b>📷 ${E(c.nimi)}</b>${c.pilt ? `<img alt="" src="${imgUrl(c, true)}" loading="lazy"><div class="cm-pi"></div><button type="button" class="cm-big">Suurelt</button>` : '<p>Sellel kaameral pole pildi aadressi.</p>'}`;
    const big = d.querySelector('.cm-big'); if (big) { big.onclick = () => openModal(c, list); infoHtml(c, d.querySelector('.cm-pi')); }
    return d;
  }
  function drawMarkers(cams) {
    const map = api.map(); if (!map) return;
    if (layer && layerMap !== map) { layer = null; }
    if (!layer) { layer = L.layerGroup().addTo(map); layerMap = map; }
    layer.clearLayers();
    if (ls.get(MARKS) === '0') return;
    cams.forEach(c => {
      const m = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: 'cm-mk', html: '<span aria-hidden="true">📷</span>', iconSize: [26, 26], iconAnchor: [13, 13] }), title: 'Kaamera: ' + c.nimi, keyboard: true, zIndexOffset: 700 });
      m.bindPopup(() => popup(c, cams), { minWidth: 260 }); m.addTo(layer);
    });
  }

  // ---------- pisipildid ----------
  function render() {
    css(); const a = api && api.area(), box = document.getElementById('t_cam'); if (!box) return;
    const cams = areaCams(a);
    if (!a || !data) { box.hidden = true; if (layer) layer.clearLayers(); api && api.place && api.place(); return; }
    if (!cams.length) {
      if (layer) layer.clearLayers();
      box.hidden = true;
      box.replaceChildren();
      api.place && api.place(); return;
    }
    const sel = picks(a, cams), foldPreference = ls.get(FOLD), marks = ls.get(MARKS) !== '0';
    const folded = phone.matches ? !mobileOpen : foldPreference === '1';
    box.hidden = false; box.className = folded ? 'fold' : '';
    box.innerHTML = `<div class="cm-h"><button type="button" id="cm_gallery" aria-haspopup="dialog">Kaamerad <small>${cams.length}</small></button>${cams.length > 3 ? `<button type="button" id="cm_pick" aria-expanded="${picking}">Vali</button>` : ''}<button type="button" id="cm_mk" aria-pressed="${marks}" title="Näita või peida kaamerate märgid kaardil">${marks ? 'Märgid ✓' : 'Märgid'}</button><button type="button" id="cm_fold" aria-expanded="${!folded}" aria-label="Peida või näita kaameraid"><span aria-hidden="true">${folded ? '⌄' : '⌃'}</span></button></div>
<div class="cm-g">${sel.map(c => `<button type="button" class="cm-t" data-cam="${E(c.id)}" title="${E(c.nimi)} – ava suurelt"><span class="im">${c.pilt ? `<img alt="" src="${imgUrl(c, true)}" data-id="${E(c.id)}">` : 'pilti pole'}</span><span class="nm">${E(c.nimi)}</span><span class="st" data-st="${E(c.id)}"></span></button>`).join('')}</div>
${picking ? `<div class="cm-pl" role="group" aria-label="Vali kuni 3 kaamerat">${cams.map(c => `<label><input type="checkbox" data-pk="${E(c.id)}"${sel.some(s => s.id === c.id) ? ' checked' : ''}${c.pilt ? '' : ' disabled'}> ${E(c.nimi)}${c.pilt ? '' : ' <small>(pilti pole)</small>'}</label>`).join('')}<small>Korraga kuni 3.</small></div>` : ''}`;
    box.querySelectorAll('.cm-t').forEach(b => { b.onclick = () => openModal(cams.find(c => c.id === b.dataset.cam), cams.filter(c => c.pilt)); });
    box.querySelectorAll('.cm-t img').forEach(i => { i.onerror = () => { i.parentNode.textContent = 'pilt puudub'; }; });
    const q = id => document.getElementById(id);
    q('cm_gallery').onclick = () => openGallery(cams.filter(c => c.pilt), q('cm_gallery'));
    q('cm_fold').onclick = () => {
      if (phone.matches) {
        mobileOpen = folded;
        const weather = q('wx_mobile_toggle');
        if (mobileOpen && weather?.getAttribute('aria-expanded') === 'true') weather.click();
      } else ls.set(FOLD, folded ? '0' : '1');
      render(); q('cm_fold')?.focus();
    };
    if (q('cm_mk')) q('cm_mk').onclick = () => { ls.set(MARKS, ls.get(MARKS) === '0' ? '1' : '0'); render(); };
    if (q('cm_pick')) q('cm_pick').onclick = () => { picking = !picking; render(); };
    box.querySelectorAll('[data-pk]').forEach(cb => cb.onchange = () => {
      let ids = [...box.querySelectorAll('[data-pk]:checked')].map(x => x.dataset.pk);
      if (ids.length > 3) { cb.checked = false; api.toast('Korraga saab näha kuni 3 kaamerat'); return; }
      if (!ids.length) { cb.checked = true; return; }
      ls.set(SEL(a), JSON.stringify(ids)); render();
    });
    paintSt(sel); drawMarkers(cams); api.place && api.place();
  }
  function fillSt(c, node, info, detailed = false) {
    if (!node) return;
    const raw = c.olek?.ai, age = Date.now() - Date.parse(raw?.aeg);
    const ai = age >= -5 * 60e3 && age <= 45 * 60e3 ? raw : null;
    const rows = [];
    if (info?.teeHoiatus) rows.push([info.teeHoiatus, true, 'TarkTee']);
    else if (info?.tee && info.tee !== 'teadmata') {
      const measured = typeof info.ilmaAeg === 'number' ? info.ilmaAeg : Date.parse(info.ilmaAeg);
      if (Date.now() - measured <= 60 * 60e3) rows.push([`Tee ${info.tee}${info.teeTemp != null ? ' · ' + String(info.teeTemp).replace('.', ',') + ' °C' : ''}`, false, `TarkTee · ${fmtAeg(info.ilmaAeg)}`]);
      else if (detailed) rows.push(['TarkTee värske mõõtmine puudub', false, info.ilmaAeg ? 'Viimane mõõtmine · ' + fmtAeg(info.ilmaAeg) : 'TarkTee']);
    }
    if (ai?.tee && (detailed || !info?.tee || info.tee === 'teadmata')) rows.push([/jäine/.test(ai.tee) ? 'Võimalik jää · pildihinnang' : `Tee ${ai.tee} · pildihinnang`, /jäine|lumine|lörts/.test(ai.tee), 'Pildianalüüs']);
    if (detailed && ai?.kommentaar) rows.push([ai.kommentaar, false, 'Pildianalüüs · ' + fmtAeg(ai.aeg)]);
    if (info?.lumeAeg || ai?.lumi) rows.push([info?.lumeAeg ? 'Lumesadu tuvastatud' : 'Võimalik lumesadu · pildihinnang', true, info?.lumeAeg ? `TarkTee · ${info.jaam || ''}` : 'Pildianalüüs']);
    if (ai?.nahtavus === 'halb') rows.push(['Halb nähtavus', true, 'Pildianalüüs']);
    if (detailed && !rows.length) rows.push(['Värskeid teeolude andmeid pole', false, '']);
    node.innerHTML = rows.map(([text, alert, title]) => `<span${alert ? ' class="w"' : ''} title="${E(title)}">${E(text)}${detailed && title ? ` <small>${E(title)}</small>` : ''}</span>`).join('');
    node.title = rows.map(([text, , title]) => text + ' · ' + title).join('\n');
  }
  function paintSt(cams) {
    const area = api.area()?.id;
    cams.forEach(c => {
      const selector = `#t_cam [data-st="${CSS_ESC(c.id)}"]`;
      const el = document.querySelector(selector);
      if (el && !el.firstChild) fillSt(c, el, null);
      if (c.pilt) api.J('kaamerad/' + encodeURIComponent(c.id) + '/info').then(r => {
        if (api?.area()?.id !== area) return;
        fillSt(c, document.querySelector(selector), r.info);
        api.road?.(area, c, r.info);
        api.place?.();
      }).catch(() => {});
    });
  }
  const CSS_ESC = v => String(v).replace(/[^\w-]/g, '');
  let ticks = 0;
  function tick() {
    if (document.hidden) return; document.querySelectorAll('#t_cam .cm-t img').forEach(i => { i.src = imgUrl({ id: i.dataset.id }, true); });
    if (++ticks % 5 === 0) load(true).then(() => { const a = api && api.area(); if (a) paintSt(picks(a, areaCams(a))); });
  }

  function sync(a) {
    const areaId = a.area()?.id;
    if (!api || mobileAreaId !== areaId) { mobileOpen = false; closeModal(); }
    mobileAreaId = areaId;
    api = a; clearInterval(timer); const g = ++gen;
    load().then(() => { if (g !== gen || !api) return; render(); timer = setInterval(tick, 60000); });
  }
  function destroy() { gen++; clearInterval(timer); timer = 0; closeModal(); if (layer && layerMap) { try { layerMap.removeLayer(layer); } catch (e) { /* kaart on juba läinud */ } } layer = layerMap = null; picking = false; data = null; api = null; }
  // ridade kõrgus legendi paigutamiseks
  function bottom() { const b = document.getElementById('t_cam'); return b && !b.hidden && b.offsetHeight ? b.offsetTop + b.offsetHeight : 0; }
  root.RPETOO_KAM = { sync, destroy, bottom, closeMobile: () => { if (mobileOpen && api) { mobileOpen = false; render(); } }, ready: () => !!api, reload: async () => { if (!api) return; await load(true); render(); }, data: () => data };
})();
