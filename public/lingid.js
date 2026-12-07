'use strict';
// E-kirja lingid (laaditakse enne app.js-i): „Uus päringust“ lehe kaart „Lingid kirjas“ (tuvastamine, taustal allalaadimine,
// parool, failide valik, kaardi asukoht ja kaugus), analüüsi tulemuse teade, pakkumise kaart „Lingitud dokumendid“
// (avamine, „Jäta alles“, „Laadi uuesti lingilt“) ja admini seaded (Seaded → Süsteem ja varukoopia → Allalaadimised).
// app.js annab kaasa ctx = { api, toast, esc, $, app, me }. Server: lib/lingid.js.
(function (root) {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mb = n => !n ? '' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' kB';
  const fmtD = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
  const ll = (lat, lon) => `${Number(lat).toFixed(5).replace('.', ',')}; ${Number(lon).toFixed(5).replace('.', ',')}`;
  const OLEK = { ootel: ['ootel', ''], 'töös': ['laen…', 'run'], valmis: ['valmis', 'ok'], parool: ['vajab parooli', 'warn'], viga: ['ebaõnnestus', 'bad'], vahele: ['vahele jäetud', ''] };
  const FOLEK = { loetelus: '', laen: 'laen…', olemas: 'allalaaditud', viga: 'ebaõnnestus', kustutatud: 'kustutatud' };
  const HAS_URL = /(?:https?:\/\/|www\.)\S/i;

  (function css() {
    if (document.getElementById('ll-css')) return;
    const s = document.createElement('style'); s.id = 'll-css';
    s.textContent = `.ll-link{border-top:1px solid var(--line,#e3e6ea);padding:10px 0}.ll-link:first-child{border-top:0}.ll-h{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.ll-t{font-size:12px;padding:1px 7px;border-radius:9px;background:var(--bg2,#eef1f4);white-space:nowrap}.ll-st{font-size:12px;padding:1px 7px;border-radius:9px;white-space:nowrap;background:#eef1f4}
.ll-st.ok{background:#e3f4e8;color:#17663a}.ll-st.warn{background:#fff3d6;color:#7a5600}.ll-st.bad{background:#fde6e6;color:#9b1c1c}.ll-st.run{background:#e6effc;color:#1d4f9b}
.ll-url{font-size:12px;color:var(--muted,#66707a);word-break:break-all}.ll-msg{font-size:13px;margin-top:3px}.ll-pw{display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;align-items:center}.ll-pw input{max-width:220px}
.ll-files{margin-top:6px}.ll-files table{font-size:13px}.ll-files td{padding:3px 6px;vertical-align:top}.ll-files small{color:var(--muted,#66707a)}.ll-geo{margin-top:4px;font-size:13px}
.ll-res{margin:0 0 14px}`;
    document.head.appendChild(s);
  })();

  // ---------- „Uus päringust“ ----------
  let JOB = null, ctxI = null, pollT = null, lastText = '', creating = null, openSet = new Set(), afterParse = null, km = {};
  function linkRow(l, opt = {}) {
    const [st, cls] = OLEK[l.olek] || [l.olek, ''];
    const files = (l.failid || []).filter(f => !f.genereeritud);
    const got = files.filter(f => f.olek === 'olemas' && f.valitud && !f.pakitud).length;
    const geo = l.asukoht && l.asukoht.lat !== undefined ? `<div class="ll-geo">Objekti asukoht: <b>${E(ll(l.asukoht.lat, l.asukoht.lon))}</b> (${E(l.tyyp)}${l.asukoht.nimi ? ' – ' + E(l.asukoht.nimi) : ''}) · <a href="https://www.openstreetmap.org/?mlat=${E(l.asukoht.lat)}&mlon=${E(l.asukoht.lon)}#map=14/${E(l.asukoht.lat)}/${E(l.asukoht.lon)}" target="_blank" rel="noopener noreferrer">kaart ↗</a> <span data-km="${E(l.asukoht.lat)},${E(l.asukoht.lon)}">${km[l.asukoht.lat + ',' + l.asukoht.lon] || ''}</span></div>` : '';
    const rhr = l.info ? `<div class="ll-geo">RH ${E(l.info.viitenumber)}: ${E(l.info.nimi)} · hankija ${E(l.info.hankija)}${l.info.tahtpaev ? ' · pakkumuste tähtaeg ' + E(fmtD(l.info.tahtpaev)) : ''}${l.info.maksumus ? ' · eeldatav maksumus ' + E(Math.round(l.info.maksumus).toLocaleString('et-EE')) + ' €' : ''}</div>` : '';
    const pw = !opt.readonly && l.olek === 'parool' ? `<div class="ll-pw"><input data-llu="${l.i}" placeholder="Kasutaja (kui vaja)" autocomplete="off" aria-label="Kasutaja"><input data-llp="${l.i}" type="password" placeholder="Parool kirjast" autocomplete="new-password" aria-label="Parool"><button type="button" class="sm2" data-llpw="${l.i}">Proovi uuesti</button></div>` : '';
    const retry = !opt.readonly && ['viga', 'vahele'].includes(l.olek) ? ` <button type="button" class="link2" data-llre="${l.i}">${l.olek === 'vahele' ? 'Laadi siiski' : 'Proovi uuesti'}</button>` : '';
    const key = (opt.job || '') + ':' + l.i;
    const ft = files.length ? `<details class="ll-files" data-llo="${E(key)}"${openSet.has(key) ? ' open' : ''}><summary>Failid: ${got} allalaaditud${files.length > got ? `, loetelus kokku ${files.filter(f => !f.pakitud).length}` : ''}${l.baite && l.olek === 'töös' ? ' · ' + mb(l.baite) : ''}</summary>
      <div class="scroll"><table><tbody>${files.map(f => `<tr><td>${opt.readonly || f.pakitud ? '' : `<input type="checkbox" data-llf="${E(f.id)}"${f.valitud ? ' checked' : ''}${f.readable || f.konteiner ? '' : ' disabled'} aria-label="Kasuta analüüsis">`}</td>
        <td>${f.olek === 'olemas' && opt.job ? `<a href="/api/lingid/${E(opt.job)}/fail/${E(f.id)}" target="_blank" rel="noopener">${E(f.name || 'fail')}</a>` : E(f.name || 'fail')}${f.path ? `<br><small>${E(f.path)}</small>` : ''}</td>
        <td class="n">${E(mb(f.size))}</td><td><small>${E(f.pakitud ? 'ZIP – lahti pakitud' : FOLEK[f.olek] || f.olek)}${f.teade && !f.pakitud ? ' – ' + E(f.teade) : ''}</small></td></tr>`).join('')}</tbody></table></div></details>` : '';
    return `<div class="ll-link"><div class="ll-h"><b>${E(l.label || l.tyyp)}</b><span class="ll-t">${E(l.tyyp)}</span><span class="ll-st ${cls}">${E(st)}</span>${l.parool ? `<span class="ll-t" title="Parool võeti kirjast${l.paroolOletus ? ' (kirjas oli üks parool – kasutati seda)' : ''}">🔑 parool</span>` : ''}</div>
      <div class="ll-url"><a href="${E(l.url)}" target="_blank" rel="noopener noreferrer">${E(l.url.length > 110 ? l.url.slice(0, 107) + '…' : l.url)}</a></div>
      ${l.teade && !geo ? `<div class="ll-msg">${E(l.teade)}${retry}</div>` : retry ? `<div class="ll-msg">${retry}</div>` : ''}${geo}${rhr}${pw}${ft}</div>`;
  }
  function render() {
    const card = document.getElementById('ll_card'); if (!card) return;
    if (!JOB || !JOB.lingid || !JOB.lingid.length) { card.hidden = true; return; }
    card.hidden = false;
    // ära kirjuta üle, kui kasutaja trükib parooli
    if (card.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox') return;
    const n = JOB.lingid.length, busy = JOB.pooleli;
    document.getElementById('ll_sum').textContent = `${n} ${n === 1 ? 'link' : 'linki'}${busy ? ' – laen taustal alla…' : JOB.allalaaditud ? ` – ${JOB.allalaaditud} faili analüüsiks (${mb(JOB.baite)})` : ''}`;
    document.getElementById('ll_list').innerHTML = JOB.lingid.map(l => linkRow(l, { job: JOB.job })).join('');
    for (const el of document.querySelectorAll('#ll_list [data-km]')) if (!el.textContent) distance(el);
    if (afterParse) afterParse();
  }
  async function distance(el) {
    const k = el.dataset.km; if (km[k] !== undefined) { el.innerHTML = km[k]; return; }
    km[k] = '≈ … km';
    const [lat, lon] = k.split(',');
    try { const r = await ctxI.api(`kaugus?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&koht=${encodeURIComponent('Google Maps link')}`); km[k] = r.km ? `<b>≈ ${E(r.km)} km</b> baasist${r.hoiatus ? ' (umbkaudne)' : ''}` : `– kaugust ei saanud: ${E(r.viga || '')}`; }
    catch (e) { km[k] = ''; }
    document.querySelectorAll(`[data-km="${CSS.escape(k)}"]`).forEach(x => { x.innerHTML = km[k]; });
  }
  function poll() {
    clearTimeout(pollT);
    if (!JOB || !JOB.job || !JOB.pooleli) return;
    pollT = setTimeout(async () => {
      if (!document.getElementById('ll_card')) { JOB = null; return; }
      try { JOB = await ctxI.api('lingid/' + JOB.job); render(); } catch (e) { if (e.message === 'login') return; }
      poll();
    }, 1500);
  }
  async function detect(text) {
    if (text === lastText && JOB) return JOB;
    lastText = text;
    if (!HAS_URL.test(text)) { JOB = null; render(); return null; }
    const p = creating = ctxI.api('lingid', { method: 'POST', body: { text } }).catch(e => { if (e.message !== 'login') ctxI.toast('Lingid: ' + e.message); return null; });
    const r = await p; if (creating !== p) return JOB; creating = null;
    JOB = r && r.job ? r : null; render(); poll();
    return JOB;
  }
  function importInit(ctx) {
    ctxI = ctx; JOB = null; lastText = ''; openSet = new Set(); afterParse = null;
    const go = document.querySelector('.imgo'); const txt = document.getElementById('im_txt');
    if (!go || !txt) return;
    go.insertAdjacentHTML('beforebegin', `<div class="card" id="ll_card" hidden><h2><span class="stepn">🔗</span>Lingid kirjas <span class="opt" id="ll_sum"></span></h2>
      <p class="hint">Programm avab kirjas olevad lingid (projektdokumentatsioon, hanke alusdokumendid, objekti asukoht) ja laadib olulised failid ise alla – need loetakse koos manustega. Kirjas antud parool kasutatakse ainult selle lingi jaoks ega salvestata. Failid on ajutised (kustuvad mõne päeva pärast); pakkumise juurde jääb kliendi kululoend ja failid, mille märgid „Jäta alles“.</p>
      <div id="ll_list"></div></div>`);
    let deb = null;
    txt.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => detect(txt.value), 900); });
    const card = document.getElementById('ll_card');
    card.addEventListener('toggle', e => { const d = e.target.closest && e.target.closest('details[data-llo]'); if (d) { if (d.open) openSet.add(d.dataset.llo); else openSet.delete(d.dataset.llo); } }, true);
    card.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b || !JOB) return;
      try {
        if (b.dataset.llpw !== undefined) { const i = b.dataset.llpw; const p = card.querySelector(`[data-llp="${i}"]`).value; if (!p) { ctx.toast('Sisesta parool.'); return; } JOB = await ctx.api(`lingid/${JOB.job}/${i}/parool`, { method: 'POST', body: { kasutaja: card.querySelector(`[data-llu="${i}"]`).value, parool: p } }); document.activeElement.blur(); }
        else if (b.dataset.llre !== undefined) JOB = await ctx.api(`lingid/${JOB.job}/${b.dataset.llre}/uuesti`, { method: 'POST', body: {} });
        else return;
        render(); poll();
      } catch (er) { if (er.message !== 'login') ctx.toast(er.message); }
    });
    card.addEventListener('change', async e => {
      const c = e.target; if (!c.dataset || c.dataset.llf === undefined || !JOB) return;
      try { JOB = await ctx.api(`lingid/${JOB.job}/lae`, { method: 'POST', body: c.checked ? { failid: [c.dataset.llf] } : { eemalda: [c.dataset.llf] } }); render(); poll(); }
      catch (er) { if (er.message !== 'login') ctx.toast(er.message); }
    });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset && e.target.dataset.llp !== undefined) { e.preventDefault(); card.querySelector(`[data-llpw="${e.target.dataset.llp}"]`).click(); } });
    if (txt.value) detect(txt.value);
  }
  // „Loe päring lahti“: töö olemas (või luuakse); server ootab allalaadimisi kuni ~60 s ja jätkab siis olemasolevaga
  async function beforeParse(text, stEl) {
    const j = await detect(text);
    if (!j || !j.job) return {};
    if (j.pooleli && stEl) { const upd = () => { if (JOB && JOB.pooleli && stEl.isConnected && stEl.textContent) stEl.textContent = `Laen lingitud dokumente (${JOB.lingid.reduce((n, l) => n + (l.failid || []).filter(f => f.olek === 'olemas' && f.valitud && !f.genereeritud).length, 0)} faili valmis) ja analüüsin… kuni 1 min`; }; upd(); const t = setInterval(() => { if (!JOB || !JOB.pooleli || !stEl.isConnected) clearInterval(t); else upd(); }, 1000); }
    return { lingid: j.job, lingidOota: 60000 };
  }
  // Tulemuse kohal: kas kõik lingitud failid jõudsid analüüsi
  function resultHtml(IMP) {
    const L = IMP && IMP.lingid; if (!L || !L.lingid || !L.lingid.length) return '';
    const used = (IMP.files || []).filter(f => f.allikas).length;
    const bad = L.lingid.filter(l => ['parool', 'viga'].includes(l.olek));
    return `<div class="note ll-res" id="ll_res">${used ? `Kirja linkidest loeti ${used} faili (${E([...new Set(IMP.files.filter(f => f.allikas).map(f => f.allikas.link))].join(', '))}).` : 'Kirja linkidest ei loetud ühtegi faili.'}
      ${L.pooleli ? ' <b>Osa lingitud dokumente laaditakse veel alla.</b>' : ''}${bad.length ? ` <b>${E(bad.map(l => (l.label || l.tyyp) + ': ' + (OLEK[l.olek] || [l.olek])[0]).join('; '))}</b> – vaata „Lingid kirjas“.` : ''}
      <span id="ll_rerun"></span></div>`;
  }
  function resultInit(IMP, rerun) {
    const upd = () => {
      const el = document.getElementById('ll_rerun'); if (!el || !IMP.lingid || !JOB || JOB.job !== IMP.lingid.job) return;
      const now = JOB.lingid.flatMap(l => l.failid || []).filter(f => f.olek === 'olemas' && f.valitud && !f.genereeritud).map(f => f.id).sort().join();
      const was = IMP.lingid.lingid.flatMap(l => l.failid || []).filter(f => f.olek === 'olemas' && f.valitud && !f.genereeritud).map(f => f.id).sort().join();
      el.innerHTML = !JOB.pooleli && now !== was ? ' <button type="button" class="pri sm2" id="ll_rr">Analüüsi uuesti koos lingitud failidega</button>' : '';
      const b = document.getElementById('ll_rr'); if (b) b.onclick = rerun;
    };
    afterParse = upd; upd();
  }
  const forOffer = IMP => IMP && IMP.lingidPakkumisele ? IMP.lingidPakkumisele : null;

  // ---------- pakkumine: lingitud dokumendid ----------
  async function editorCard(ctx, getC, onChange) {
    const C = getC(); if (!C || !C.lingid || !C.lingid.lingid || !C.lingid.lingid.length) return;
    const host = document.getElementById('ed_ver'); if (!host) return;
    host.insertAdjacentHTML('afterend', '<div class="card noprint vcard" id="ed_ll" data-tab="info"></div>');
    const id = C.id;
    let folded = false;
    const draw = (msg) => {
      const C = getC(); const el = document.getElementById('ed_ll'); if (!el || !C || C.id !== id) return;
      const L = C.lingid; const fl = L.failid || [];
      el.innerHTML = `<h3 class="acth chead"><button type="button" class="cfold" aria-label="Lingitud dokumendid" aria-expanded="${!folded}" aria-controls="ed_ll_body"></button>Lingitud dokumendid${fl.length ? ` <span class="opt">${fl.length} faili</span>` : ''}</h3><div class="cbody" id="ed_ll_body">
        ${L.asukoht && L.asukoht.lat !== undefined ? `<p class="hint" style="margin:0 0 6px">Objekti asukoht: ${E(ll(L.asukoht.lat, L.asukoht.lon))} (Google Maps link) · <a href="https://www.openstreetmap.org/?mlat=${E(L.asukoht.lat)}&mlon=${E(L.asukoht.lon)}#map=14/${E(L.asukoht.lat)}/${E(L.asukoht.lon)}" target="_blank" rel="noopener noreferrer">kaart ↗</a></p>` : ''}
        ${L.rhr ? `<p class="hint" style="margin:0 0 6px">RH ${E(L.rhr.viitenumber)} · ${E(L.rhr.hankija)}${L.rhr.tahtaeg ? ' · tähtaeg ' + E(fmtD(L.rhr.tahtaeg)) : ''}</p>` : ''}
        <ul class="vlist">${L.lingid.map(l => `<li><div><b><a href="${E(l.url)}" target="_blank" rel="noopener noreferrer">${E(l.label || l.tyyp)}</a></b><small>${E(l.tyyp)}${l.teade ? ' · ' + E(l.teade) : ''}</small></div></li>`).join('')}</ul>
        ${fl.length ? `<ul class="vlist">${fl.map(f => `<li data-fid="${E(f.id)}"><div><a href="#" data-llopen="${E(f.id)}">${E(f.name)}</a><small>${E(f.link || '')}${f.size ? ' · ' + mb(f.size) : ''}${f.kululoend ? ' · kliendi kululoend (alles)' : f.fileId ? ' · alles hoitud' : ' · ajutine'}${f.aegunud ? ' · <b>kustutatud (allalaadimine aegus) – laadi uuesti lingilt</b>' : ''}</small></div>${f.fileId || f.aegunud ? '' : `<span class="vbtn"><button type="button" class="sm2" data-llkeep="${E(f.id)}" title="Kopeeri fail pakkumise juurde (ei kustu)">Jäta alles</button></span>`}</li>`).join('')}</ul>` : '<p class="hint">Faile ei laaditud.</p>'}
        <div class="row" style="margin-top:8px"><button type="button" class="sm2" id="ll_again">Laadi uuesti lingilt</button><span class="saved" id="ll_st" role="status">${E(msg || '')}</span></div></div>`;
    };
    draw();
    const el = document.getElementById('ed_ll');
    el.addEventListener('click', async e => {
      const a = e.target.closest('[data-llopen]'), k = e.target.closest('[data-llkeep]'), again = e.target.closest('#ll_again');
      const C = getC(); if (!C || C.id !== id) return;
      const fold = e.target.closest('.cfold');
      if (fold) {
        folded = !folded;
        el.classList.toggle('fold', folded);
        fold.setAttribute('aria-expanded', String(!folded));
      } else if (a) {
        e.preventDefault();
        const f = C.lingid.failid.find(x => x.id === a.dataset.llopen);
        const r = await fetch(`/api/pakkumised/${encodeURIComponent(id)}/lingifailid/${encodeURIComponent(f.id)}`, { credentials: 'same-origin' });
        if (r.status === 410) { f.aegunud = true; draw(); ctx.toast('Fail on kustutatud (allalaadimine aegus) – laadi uuesti lingilt.'); return; }
        if (!r.ok) { ctx.toast('Faili ei saanud avada (' + r.status + ')'); return; }
        const url = URL.createObjectURL(await r.blob());
        const x = document.createElement('a'); x.href = url; x.download = f.name; if (/\.pdf$/i.test(f.name)) { x.target = '_blank'; x.removeAttribute('download'); } document.body.appendChild(x); x.click(); setTimeout(() => { URL.revokeObjectURL(url); x.remove(); }, 60000);
      } else if (k) {
        try { const r = await ctx.api(`pakkumised/${id}/lingifailid/${k.dataset.llkeep}/hoia`, { method: 'POST', body: {} }); C.lingid = r.lingid; if (onChange) onChange(); draw('Fail jääb pakkumise juurde.'); }
        catch (er) { if (er.status === 410) { const f = C.lingid.failid.find(x => x.id === k.dataset.llkeep); if (f) f.aegunud = true; draw(); } if (er.message !== 'login') ctx.toast(er.message); }
      } else if (again) {
        again.disabled = true; draw('Laen…');
        try {
          let s = await ctx.api(`pakkumised/${id}/lingid/uuesti`, { method: 'POST', body: {} });
          for (let i = 0; i < 400 && s.pooleli; i++) { await new Promise(r => setTimeout(r, 1500)); s = await ctx.api('lingid/' + s.job); const st = document.getElementById('ll_st'); if (st) st.textContent = `Laen… ${s.lingid.reduce((n, l) => n + (l.failid || []).filter(f => f.olek === 'olemas').length, 0)} faili`; }
          const r = await ctx.api(`pakkumised/${id}/lingid/seo`, { method: 'POST', body: { job: s.job } });
          const C2 = getC(); if (C2 && C2.id === id) { C2.lingid = r.lingid; if (onChange) onChange(); }
          const pw = s.lingid.filter(l => l.olek === 'parool');
          draw(pw.length ? `${pw.map(l => l.label || l.tyyp).join(', ')}: vajab parooli – ava „Uus päringust“, kleebi kiri ja sisesta parool.` : 'Uuesti alla laaditud.');
        } catch (er) { if (er.message !== 'login') { ctx.toast(er.message); draw(); } }
      }
    });
  }

  // ---------- Seaded → Süsteem ja varukoopia → Allalaadimised (admin) ----------
  async function settings(ctx) {
    const box = document.getElementById('ll_sys'); if (!box) return;
    const d = await ctx.api('lingid-seaded');
    const o = d.olek || {};
    const num = (n, lab, lo, hi, hint) => `<label>${lab}<input name="${n}" type="number" min="${lo}" max="${hi}" value="${E(d[n])}">${hint ? `<span class="hint fh">${hint}</span>` : ''}</label>`;
    box.innerHTML = `<form class="card" id="ll_f"><h2>Allalaadimised (e-kirja lingid)</h2>
      <p class="hint">Kirjas olevatest linkidest (pilv, riigihangete register, Drive, Dropbox …) alla laaditud failid on <b>ajutised</b>: need kustutatakse automaatselt pärast määratud päevade arvu (igal ööl ja käivitusel). Pakkumise juurde jäävad kliendi kululoend ja failid, mille kasutaja märkis „Jäta alles“ (andmekausta, varukoopiasse). Ajutisi faile varukoopiasse ei võeta.</p>
      <p class="hint" style="margin:0 0 10px">Praegu: <b>${E(o.kaust || d.kaust)}</b> – ${E(o.tood || 0)} allalaadimist, ${E(o.faile || 0)} faili, ${E(mb(o.baite) || '0 kB')}${o.vanim ? ', vanim ' + E(fmtD(o.vanim)) : ''}.</p>
      <label>Kaust (tühi = vaikimisi andmekausta kõrval)<input name="ll_kaust" value="${E(d.ll_kaust)}" placeholder="${E(d.vaikimisi)}"><span class="hint fh">Nt NAS-i ühiskaust <code>/volume1/pakkumised/allalaadimised</code>. Õigus: ${E(d.dsm)}</span></label>
      <div class="g" style="margin-top:12px">${num('ll_paevad', 'Hoia päevi', 1, 30, '1–30 (vaikimisi 7)')}${num('ll_max_failid', 'Faile ühe kirja kohta', 1, 200)}${num('ll_max_mb', 'Maht kokku, MB', 5, 2000)}${num('ll_fail_mb', 'Ühe faili piir, MB', 1, 500)}${num('ll_pakett_mb', 'Paketi (ZIP) piir, MB', 10, 4000)}${num('ll_oota_s', 'Analüüs ootab allalaadimist, s', 0, 300)}</div>
      <label class="ck" style="margin-top:10px"><input type="checkbox" name="ll_epost"${d.ll_epost ? ' checked' : ''}>Laadi lingid alla ka e-postist saabunud päringutel</label>
      <div class="row" style="margin-top:14px"><button class="pri">Salvesta</button><button type="button" class="dang" id="ll_del">Kustuta kõik kohe</button><span class="saved" id="ll_fst" role="status"></span></div></form>`;
    document.getElementById('ll_f').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target); const b = { ll_kaust: String(f.get('ll_kaust') || '').trim(), ll_epost: !!f.get('ll_epost') };
      for (const k of ['ll_paevad', 'll_max_failid', 'll_max_mb', 'll_fail_mb', 'll_pakett_mb', 'll_oota_s']) b[k] = f.get(k);
      try { await ctx.api('lingid-seaded', { method: 'PUT', body: b }); ctx.toast('Allalaadimiste seaded salvestatud.'); settings(ctx); } catch (er) { if (er.message !== 'login') ctx.toast(er.message); }
    };
    document.getElementById('ll_del').onclick = async () => {
      if (!confirm('Kustutada kõik ajutised allalaadimised? Pakkumiste juurde alles hoitud failid ja kululoendid jäävad.')) return;
      try { const r = await ctx.api('lingid-seaded/kustuta', { method: 'POST', body: {} }); ctx.toast(`Kustutati ${r.kustutatud} allalaadimist (${mb(r.baite) || '0 kB'}).`); settings(ctx); } catch (er) { if (er.message !== 'login') ctx.toast(er.message); }
    };
  }

  root.RPELingid = { importInit, beforeParse, resultHtml, resultInit, forOffer, editorCard, settings, linkRow, _state: () => JOB };
})(typeof window !== 'undefined' ? window : globalThis);
