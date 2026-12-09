// Seaded-paneeli jaotis „Kaamerad ja hoiatused“: kaamerate register (käsitsi + Transpordiameti TarkTee import) ning ilma/teeolude e-posti hoiatused.
(function () {
  'use strict';
  const CSS = `
.stg-km-row{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1.6fr) 150px auto;gap:8px;align-items:end;margin:0 0 8px}
.stg-km-row input,.stg-km-row select,.stg-km-add input,.stg-km-add select{width:100%;box-sizing:border-box;min-width:0}
.stg-km-add{display:grid;grid-template-columns:minmax(0,1.2fr) 110px 110px minmax(0,1.6fr) 150px auto;gap:8px;align-items:end}
.stg-km-act{display:flex;gap:6px}
.stg-km-rules{display:grid;gap:6px;margin:8px 0}
.stg-km-rules label,.stg-km-on{display:flex;gap:8px;align-items:flex-start;font-size:14px;cursor:pointer}
.stg-km-rules small{color:var(--mut,#5b6573)}
.stg-km-two{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}
.stg-km-warn{background:#fff6e0;border:1px solid #f0cf85;border-radius:8px;padding:8px 10px;font-size:13px;margin:8px 0}
.stg-km-hist{display:grid;gap:4px;font-size:13px;margin:6px 0 0;padding:0;list-style:none}
.stg-km-hist li{display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line,#e3e6ea);padding:4px 0}
.stg-km-hist time{color:var(--mut,#5b6573);white-space:nowrap}
.stg-km-res{font-size:13px;margin:8px 0 0;padding:8px 10px;background:#f3f6f9;border-radius:8px}
@media (max-width:980px){.stg-km-row,.stg-km-add{grid-template-columns:1fr 1fr}.stg-km-two{grid-template-columns:1fr}}`;
  function injectCss() { if (document.getElementById('stg-css-kaamerad')) return; const s = document.createElement('style'); s.id = 'stg-css-kaamerad'; s.textContent = CSS; document.head.appendChild(s); }
  const fmt = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`; };

  const make = mode => async function (box, ctx) {
      const K = mode === 'k', T = mode === 't';
      injectCss(); const E = ctx.E, ed = ctx.canEdit(), dis = ed ? '' : ' disabled';
      box.innerHTML = '<p class="stg-note">Laen…</p>';
      let r; try { r = await ctx.J('kaamerad'); } catch (e) { box.innerHTML = `<p class="stg-empty">${E(e && e.message || String(e))}</p>`; return; }
      const areas = ctx.D().piirkonnad, H = r.hoiatused || {}, cams = r.kaamerad || [], seis = r.seis || {};
      const aOpts = cur => '<option value="">– piirkond –</option>' + areas.map(a => `<option value="${E(a.id)}"${a.id === cur ? ' selected' : ''}>${E(a.nimi)}</option>`).join('');
      const done = async fn => { try { await fn(); await ctx.kam.reload(); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
      const ck = (k, t, h) => `<label><input type="checkbox" data-r="${k}"${H[k] ? ' checked' : ''}${dis}><span>${t}${h ? `<br><small>${h}</small>` : ''}</span></label>`;
      const ilm = Object.values(seis.ilm || {});
      const nowCard = `<section class="stg-card" aria-label="Praegune seis"><h3 class="stg-h">Praegune seis</h3>
  ${ilm.length ? `<ul class="stg-km-hist">${ilm.map(i => `<li><b>${E(i.nimi)}</b><span>õhk ${E(i.temp)} °C · sadu ${E(i.sadu)} mm · lumi ${E(i.lumi)} cm/h · tuul ${E(i.tuul)} m/s</span></li>`).join('')}</ul>` : '<p class="stg-note">Ilma andmeid pole veel – vajuta „Kontrolli kohe“.</p>'}
  ${cams.filter(c => c.olek && c.olek.ai).length ? `<h4 class="stg-h">Tehisaru kaamerapiltidel nägi</h4><ul class="stg-km-hist">${cams.filter(c => c.olek && c.olek.ai).slice(0, 12).map(c => { const a = c.olek.ai; return `<li><b>${E(c.nimi)}</b><span>${a.lumi ? '❄ lumi sajab · ' : ''}tee ${E(a.tee || 'ei tea')}${a.nahtavus ? ' · nähtavus ' + E(a.nahtavus) : ''}${a.kommentaar ? ' – ' + E(a.kommentaar) : ''}</span><time>${E(fmt(a.aeg))}</time></li>`; }).join('')}</ul>` : ''}
  <p class="stg-note">Kaamera pildi all näitab väike rida viimast olekut (⚠ hoiatus, ❄ lumi, tee seis).</p></section>`;
      box.innerHTML = `
${K ? `<section class="stg-card" aria-label="Transpordiameti teekaamerad">
  <h3 class="stg-h">Transpordiameti teekaamerad (TarkTee)</h3>
  <p class="stg-note">Avalikud riigimaanteede kaamerad koos teeilmajaama teeseisuga. Vali piirkond – impordin kõik kaamerad selle piirkonna kaardikaadris. Pilt uueneb umbes iga 5–10 minuti järel.</p>
  <div class="stg-km-act" style="margin-top:8px"><select id="km_ia" aria-label="Piirkond"${dis}>${aOpts(ctx.curArea && ctx.curArea() && ctx.curArea().id)}</select><button type="button" class="pri" id="km_imp"${dis}>Impordi teekaamerad</button></div>
  <div class="stg-km-res" id="km_ires" hidden></div>
</section>
<form class="stg-card add stg-km-add" id="km_add" autocomplete="off" novalidate aria-label="Lisa oma kaamera">
  <label class="stg-field"><span>Kaamera nimi</span><input id="km_n" maxlength="80" placeholder="nt Keskväljak"${dis}></label>
  <label class="stg-field"><span>Laius</span><input id="km_la" inputmode="decimal" placeholder="59.303"${dis}></label>
  <label class="stg-field"><span>Pikkus</span><input id="km_lo" inputmode="decimal" placeholder="24.411"${dis}></label>
  <label class="stg-field"><span>Pildi aadress (jpg/png)</span><input id="km_u" maxlength="600" placeholder="https://…/pilt.jpg"${dis}></label>
  <label class="stg-field"><span>Piirkond</span><select id="km_a"${dis}>${aOpts(ctx.curArea && ctx.curArea() && ctx.curArea().id)}</select></label>
  <button type="submit" class="pri"${dis}>Lisa</button>
</form>
<section aria-label="Kaamerate nimekiri">
  <h3 class="stg-h">Kaamerad <span class="stg-chip">${cams.length}</span></h3>
  ${cams.length > 8 ? '<label class="stg-field" style="max-width:320px;margin-bottom:8px"><span>Otsi</span><input id="km_q" type="search" placeholder="nimi…"></label>' : ''}
  <div id="km_list"></div>
</section>
<p class="stg-note">Teavitused (lumi, libedus, teeolud): vaata jaotist „Teavitused“.</p>` : ''}
${T ? `${nowCard}
<section class="stg-card" aria-label="E-posti hoiatused">
  <h3 class="stg-h">E-posti hoiatused</h3>
  ${r.smtpOk ? '' : '<div class="stg-km-warn">E-posti server pole seadistatud – kirju ei saa saata. Seadista see: Seaded → E-post.</div>'}
  <label class="stg-km-on"><input type="checkbox" data-r="on"${H.on ? ' checked' : ''}${dis}><span><b>Saada hoiatusi e-postiga</b><br><small>Server vaatab ilma automaatselt ka siis, kui keegi ei ole programmis.</small></span></label>
  <label class="stg-field" style="margin-top:8px"><span>Saajad (komaga või eraldi ridadel)</span><textarea id="km_sj" rows="2" placeholder="nimi@firma.ee, teine@firma.ee"${dis}>${E((H.saajad || []).join(', '))}</textarea></label>
  <div class="stg-km-rules" role="group" aria-label="Millal hoiatada">
    ${ck('tee', 'Teeolud halvenesid (teeilmajaamad)', 'Transpordiameti kaamerate juures mõõdetud teepind on külmunud, lumine või jäine.')}
    ${ck('lumi', 'Lumi hakkas sadama', 'Open-Meteo ilmaandmed piirkonna keskpunktis.')}
    ${ck('lumiEnne', 'Lähitundidel tuleb lund', 'Prognoos järgmise 3 tunni kohta.')}
    ${ck('jaa', 'Libedusoht', 'Jäävihm või sadu külmal õhul.')}
    ${ck('tuul', 'Tugev tuul', 'Tuul või puhangud üle piiri (allpool).')}
    ${ck('ai', 'Tehisaru vaatab kaamerapilte', r.aiOk ? 'Claude loeb kuni 6 kaamera pilti piirkonna kohta, kui on külm või sajab, ning märkab lumesadu, libedat teed ja halba nähtavust.' : 'Vajab tehisaru võtit (Seaded → Tehisaru).')}
  </div>
  <div class="stg-km-two">
    <label class="stg-field"><span>Tuule piir (m/s)</span><input id="km_tw" type="number" min="5" max="40" step="1" value="${E(H.tuulMs)}"${dis}></label>
    <label class="stg-field"><span>Lumesaju piir (cm/h)</span><input id="km_lc" type="number" min="0.05" max="5" step="0.05" value="${E(H.lumiCm)}"${dis}></label>
    <label class="stg-field"><span>Kontrolli iga (min)</span><input id="km_iv" type="number" min="5" max="180" step="5" value="${E(H.intervall)}"${dis}></label>
    <label class="stg-field"><span>Sama hoiatust mitte sagedamini kui (min)</span><input id="km_vk" type="number" min="10" max="1440" step="10" value="${E(H.vaikus)}"${dis}></label>
  </div>
  <div class="stg-km-act" style="margin-top:10px;flex-wrap:wrap"><button type="button" class="pri" id="km_save"${dis}>Salvesta</button><button type="button" id="km_test"${dis}>Saada testkiri</button><button type="button" id="km_chk"${dis}>Kontrolli kohe (kirja ei saada)</button></div>
  <div class="stg-km-res" id="km_cres" hidden></div>
  <p class="stg-note" style="margin-top:8px">${seis.viimane ? 'Viimane kontroll: ' + E(fmt(seis.viimane)) + ' · aktiivseid hoiatusi: ' + (seis.aktiivsed || 0) : 'Kontrolli pole veel tehtud.'}${ilm.length ? ' · ilm: ' + ilm.map(i => `${E(i.nimi)} ${i.temp} °C`).join(', ') : ''}</p>
  ${r.ajalugu && r.ajalugu.length ? `<h4 class="stg-h">Viimased hoiatused</h4><ul class="stg-km-hist">${r.ajalugu.map(h => `<li><time>${E(fmt(h.aeg))}</time><b>${E(h.pealkiri)}</b><span>${h.saadetud ? 'saadetud ' + h.saadetud + ' aadressile' : E(h.markus || 'ei saadetud')}${h.viga && h.viga.length ? ' · viga: ' + E(h.viga[0]) : ''}</span></li>`).join('')}</ul>` : ''}
</section>` : ''}`;

      if (K) {
      // nimekiri (kuni 40 vastet korraga)
      const listBox = box.querySelector('#km_list');
      const drawList = () => {
        const q = ((box.querySelector('#km_q') || {}).value || '').toLowerCase(), m = cams.filter(c => !q || c.nimi.toLowerCase().includes(q)), shown = m.slice(0, 40);
        listBox.innerHTML = !cams.length ? '<p class="stg-empty">Kaameraid pole veel – impordi teekaamerad või lisa oma kaamera ülal</p>'
          : shown.map(c => `<div class="stg-card stg-km-row" data-id="${E(c.id)}"><label class="stg-field"><span>Nimi${c.allikas === 'tarktee' ? ' · Transpordiamet' : ''}</span><input class="kn" maxlength="80" value="${E(c.nimi)}"${dis}></label>${c.allikas === 'tarktee' ? '<div class="stg-note">Pilt tuleb TarkTee teenusest</div>' : `<label class="stg-field"><span>Pildi aadress</span><input class="ku" maxlength="600" value="${E(c.url || '')}"${dis}></label>`}<label class="stg-field"><span>Piirkond</span><select class="ka"${dis}>${aOpts(c.piirkondId)}</select></label><div class="stg-km-act"><button type="button" class="ks"${dis}>Salvesta</button><button type="button" class="stg-dang kd"${dis} aria-label="Kustuta kaamera ${E(c.nimi)}">Kustuta</button></div></div>`).join('') + (m.length > shown.length ? `<p class="stg-note">Näitan ${shown.length} / ${m.length}. Täpsusta otsingut.</p>` : '');
        listBox.querySelectorAll('.stg-km-row').forEach(row => {
          const id = row.dataset.id, c = cams.find(x => x.id === id);
          row.querySelector('.ks').onclick = () => done(async () => { await ctx.J('kaamerad', { id, nimi: row.querySelector('.kn').value, lat: c.lat, lon: c.lon, url: row.querySelector('.ku') ? row.querySelector('.ku').value : (c.url || ''), piirkondId: row.querySelector('.ka').value }); ctx.toast('Salvestatud'); });
          row.querySelector('.kd').onclick = () => { if (confirm(`Kustutad kaamera „${c.nimi}“?`)) done(() => ctx.J('kaamerad/' + id, undefined, 'DELETE')); };
        });
      };
      drawList(); const qi = box.querySelector('#km_q'); if (qi) qi.oninput = drawList;

      // import ja lisamine
      box.querySelector('#km_imp').onclick = async () => {
        const pid = box.querySelector('#km_ia').value; if (!pid) { ctx.toast('Vali piirkond'); return; }
        const res = box.querySelector('#km_ires'); res.hidden = false; res.textContent = 'Impordin…';
        try { const o = await ctx.J('kaamerad/impordi-tarktee', { piirkondId: pid }); await ctx.kam.reload(); res.textContent = `Leitud ${o.leitud}, lisatud ${o.lisatud}, uuendatud ${o.uuendatud}.`; setTimeout(() => ctx.rerender(), 1200); }
        catch (e) { res.textContent = e && e.message || String(e); }
      };
      box.querySelector('#km_add').onsubmit = e => {
        e.preventDefault(); const v = id => box.querySelector('#' + id).value;
        done(async () => { await ctx.J('kaamerad', { nimi: v('km_n'), lat: v('km_la'), lon: v('km_lo'), url: v('km_u'), piirkondId: v('km_a') }); ctx.toast('Kaamera lisatud'); });
      };

      }
      if (T) {
      // hoiatused
      const collect = () => { const o = { saajad: box.querySelector('#km_sj').value, tuulMs: box.querySelector('#km_tw').value, lumiCm: box.querySelector('#km_lc').value, intervall: box.querySelector('#km_iv').value, vaikus: box.querySelector('#km_vk').value }; box.querySelectorAll('[data-r]').forEach(c => { o[c.dataset.r] = c.checked; }); return o; };
      const save = async () => { await ctx.J('kaamerad/seaded', collect()); };
      box.querySelector('#km_save').onclick = async () => { try { await save(); ctx.toast('Salvestatud'); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
      box.querySelector('#km_test').onclick = async () => { const res = box.querySelector('#km_cres'); res.hidden = false; res.textContent = 'Saadan…'; try { await save(); const o = await ctx.J('kaamerad/test', {}); res.textContent = 'Testkiri saadetud: ' + o.ok.join(', ') + (o.viga.length ? ' · vead: ' + o.viga.join('; ') : ''); } catch (e) { res.textContent = e && e.message || String(e); } };
      box.querySelector('#km_chk').onclick = async () => {
        const res = box.querySelector('#km_cres'); res.hidden = false; res.textContent = 'Kontrollin ilma' + (H.ai ? ' ja kaamerapilte' : '') + '…';
        try { await save(); const o = await ctx.J('kaamerad/kontrolli', {});
          const rows = o.tulemus.map(t => t.hoiatus ? `⚠ ${t.hoiatus}${t.vaikusel ? ' (vaikuse aeg)' : ''}` : t.viga ? `${t.kaamera || t.piirkond}: ${t.viga}` : t.kaamera ? `${t.kaamera}: tee ${t.tee == null ? 'teadmata' : t.tee}` : '').filter(Boolean);
          res.innerHTML = rows.length ? rows.slice(0, 40).map(x => ctx.E(x)).join('<br>') : 'Praegu pole midagi, millest hoiatada.'; } catch (e) { res.textContent = e && e.message || String(e); }
      };
      }
  };
  const R = (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {});
  R.kaamerad = { title: 'Kaamerad', icon: '📷', desc: 'Avalikud teekaamerad ja oma kaamerad kaardil: märgid, pisipildid ja suur vaade. E-posti teavitused seadistad jaotises „Teavitused“.', count: ctx => { try { return ctx.kam.count(); } catch (e) { return ''; } }, render: make('k') };
  R.teavitused = { title: 'Teavitused', icon: '🔔', desc: 'Automaatne jälgimine: ilm ja kaamerapildid (tehisaru) – lume, libeduse või teeolude halvenemise korral saadetakse e-kiri.', render: make('t') };
})();
