// Seaded-paneeli jaotis „GPS (Navirec)“: Navireci ühendus (token), autode seos RPE Halduse autodega ja automaatse „tehtud“ märke reeglid.
(function () {
  'use strict';
  const CSS = `
.stg-gp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:8px 0}
.stg-gp-grid input{width:100%;box-sizing:border-box}
.stg-gp-on,.stg-gp-ck{display:flex;gap:8px;align-items:flex-start;font-size:14px;cursor:pointer;margin:6px 0}
.stg-gp-act{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.stg-gp-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.4fr);gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)}
.stg-gp-row select{width:100%;box-sizing:border-box;min-width:0}
.stg-gp-row small{color:var(--mut)}
.stg-gp-st{font-size:13px;margin:6px 0}
.stg-gp-st b.ok{color:#15803d}.stg-gp-st b.bad{color:#b45309}
@media (max-width:700px){.stg-gp-row{grid-template-columns:1fr}}`;
  function injectCss() { if (document.getElementById('stg-gp-css')) return; const s = document.createElement('style'); s.id = 'stg-gp-css'; s.textContent = CSS; document.head.appendChild(s); }
  const fmt = ms => { if (!ms) return '–'; const d = new Date(ms), z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };

  async function render(box, ctx) {
    injectCss(); const E = ctx.E, ed = ctx.canEdit(), dis = ed ? '' : ' disabled';
    box.innerHTML = '<p class="stg-note">Laen…</p>';
    let r; try { r = await ctx.J('gps'); } catch (e) { box.innerHTML = `<p class="stg-empty">${E(e && e.message || String(e))}</p>`; return; }
    const S = r.seaded || {}, o = r.olek || {};
    const status = !S.on ? '<b>Väljas</b>' : !S.tokenSet ? '<b class="bad">Token puudub</b>' : r.ühendatud ? '<b class="ok">Ühendatud</b>' : `<b class="bad">Ühendus puudub</b>${o.viga ? ' – ' + E(o.viga) : ' (proovin ühendada…)'}`;
    box.innerHTML = `
<section class="stg-card" aria-label="Navireci ühendus">
  <h3 class="stg-h">Navireci ühendus</h3>
  <p class="stg-note">Navirec saadab autode asukohad serverisse reaalajas. Token jääb ainult serverisse. Selle teed Navireci veebirakenduses: <b>Profiil → Konto seaded → API ligipääs</b>.</p>
  <label class="stg-field"><span>API token ${S.tokenSet ? `<small>(salvestatud ${E(S.tokenLõpp || '')} – jäta tühjaks, et see jääks samaks)</small>` : ''}</span><input id="gp_tok" type="password" autocomplete="off" spellcheck="false" placeholder="${S.tokenSet ? '••••••••' : 'navirec_…'}"${dis}></label>
  <label class="stg-field" style="margin-top:6px"><span>Konto ID <small>(tavaliselt pole vaja – leitakse ise)</small></span><input id="gp_acc" maxlength="60" autocomplete="off" value="${E(S.account || '')}"${dis}></label>
  <label class="stg-gp-on"><input type="checkbox" id="gp_on"${S.on ? ' checked' : ''}${dis}><span><b>Jälgi autosid Navirecist</b><br><small>Server hoiab ühenduse lahti ka siis, kui keegi ei ole programmis.</small></span></label>
  <div class="stg-gp-st" id="gp_st">Seis: ${status}${r.viimane ? ' · viimane signaal ' + E(fmt(r.viimane)) : ''}${o.autosid != null && o.autosid ? ' · Navireci autosid ' + o.autosid + ', RPE Halduse autodega seotud ' + (o.seotud || 0) : ''}</div>
  <div class="stg-gp-act"><button type="button" class="pri" id="gp_save"${dis}>Salvesta</button><button type="button" id="gp_test"${dis}>Testi ühendust</button>${S.tokenSet ? `<button type="button" class="stg-dang" id="gp_del"${dis}>Eemalda token</button>` : ''}</div>
  <div class="stg-note" id="gp_res" role="status" hidden></div>
</section>
<section class="stg-card" aria-label="Automaatne tehtud märge">
  <h3 class="stg-h">Automaatne „tehtud“</h3>
  <p class="stg-note">Kui auto sõidab lõigu läbi, märgitakse lõik sama päeva jooksul tehtuks. Arvesse lähevad ainult need Navireci autod, mis on seotud RPE Halduse auto (registrinumbriga). Kui lõigule on auto määratud, loeb ainult selle auto sõit.</p>
  <label class="stg-gp-ck"><input type="checkbox" id="gp_auto"${S.autoOn ? ' checked' : ''}${dis}><span><b>Märgi lõigud automaatselt tehtuks</b></span></label>
  <div class="stg-gp-grid">
    <label class="stg-field"><span>Katvus (%)</span><input id="gp_share" type="number" min="40" max="100" step="5" value="${E(S.share != null ? S.share : 80)}"${dis}></label>
    <label class="stg-field"><span>Kaugus teest (m)</span><input id="gp_rad" type="number" min="8" max="60" step="2" value="${E(S.radius != null ? S.radius : 20)}"${dis}></label>
    <label class="stg-field"><span>Vähim kiirus (km/h)</span><input id="gp_spd" type="number" min="0" max="30" step="1" value="${E(S.minSpeed != null ? S.minSpeed : 3)}"${dis}></label>
  </div>
  <label class="stg-gp-ck"><input type="checkbox" id="gp_reset"${S.resetDaily ? ' checked' : ''}${dis}><span><b>Lähtesta automaatsed märked järgmisel päeval</b><br><small>Käsitsi pandud märkeid ei puututa. Märget, mille võtad ise tagasi, ei panda sama päeva jooksul uuesti.</small></span></label>
  <div class="stg-gp-act"><button type="button" id="gp_chk"${dis}>Kontrolli kohe</button></div>
  <p class="stg-note">${o.märgitud ? `Seni märgitud automaatselt: ${o.märgitud} lõiku${o.viimaneMärge ? ' · viimati ' + E(fmt(o.viimaneMärge)) : ''}.` : 'Automaatseid märkeid pole veel tehtud.'}</p>
</section>
<section class="stg-card" aria-label="Autode seos">
  <h3 class="stg-h">Autode seos</h3>
  <p class="stg-note">Navireci autod seotakse RPE Halduse autodega registrinumbri järgi. Kui number ei lange kokku, vali auto käsitsi.</p>
  <div id="gp_cars"><p class="stg-empty">Vajuta „Testi ühendust“, et Navireci autod nähtavale tuua.</p></div>
</section>`;
    const $ = s => box.querySelector(s), res = $('#gp_res');
    const say = (t, bad) => { res.hidden = false; res.textContent = t; res.style.color = bad ? '#b45309' : ''; };
    const cfg = () => ({ on: $('#gp_on').checked, token: $('#gp_tok').value, account: $('#gp_acc').value, autoOn: $('#gp_auto').checked, share: $('#gp_share').value, radius: $('#gp_rad').value, minSpeed: $('#gp_spd').value, resetDaily: $('#gp_reset').checked });
    const save = async () => { await ctx.J('gps/seaded', cfg()); };
    const cars = list => {
      const area = $('#gp_cars'), mine = ctx.D().autod;
      area.innerHTML = !list.length ? '<p class="stg-empty">Navirecis aktiivseid autosid ei leitud.</p>' : list.map(c => `<div class="stg-gp-row" data-v="${E(c.vid)}"><div><b>${E(c.nimi)}</b><br><small>${E(c.reg || 'registrinumbrita')}</small></div><div>${c.autoId ? `<b style="color:#15803d">✓ seotud</b>${c.käsitsi ? ' <small>(käsitsi)</small>' : ''}` : '<span style="color:#b45309">ei ole seotud</span>'}</div>
        <select aria-label="RPE Halduse auto"${dis}><option value="">– automaatselt registrinumbri järgi –</option>${mine.map(a => `<option value="${E(a.id)}"${c.käsitsi && a.id === c.autoId ? ' selected' : ''}>${E(a.nimi)}${a.number ? ' · ' + E(a.number) : ''}</option>`).join('')}</select></div>`).join('');
      area.querySelectorAll('.stg-gp-row select').forEach(sel => sel.onchange = async () => {
        try { await ctx.J('gps/seo', { vid: sel.closest('.stg-gp-row').dataset.v, autoId: sel.value }); const t = await ctx.J('gps/test', {}); cars(t.autod); } catch (e) { ctx.toast(e && e.message || String(e)); }
      });
    };
    $('#gp_save').onclick = async () => { try { await save(); ctx.toast('GPS seaded salvestatud'); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
    $('#gp_test').onclick = async () => {
      say('Ühendun Navireciga…');
      try { await save(); const t = await ctx.J('gps/test', {}); say(`Ühendus töötab: Navirecis on ${t.autosid} aktiivset autot, neist ${t.autod.filter(x => x.autoId).length} seotud RPE Halduse autoga.`); cars(t.autod); }
      catch (e) { say(e && e.message || String(e), true); }
    };
    const del = $('#gp_del'); if (del) del.onclick = async () => { if (!confirm('Eemaldad Navireci tokeni? GPS lülitub välja.')) return; try { await ctx.J('gps/seaded', { eemaldaToken: true, on: false }); ctx.toast('Token eemaldatud'); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
    $('#gp_chk').onclick = async () => {
      say('Kontrollin…');
      try { await save(); const o2 = await ctx.J('gps/kontrolli', {}); say(o2.märgitud.length ? `Märgiti tehtuks: ${o2.märgitud.map(x => `${x.nimi} (${x.auto}, ${x.katvus}%)`).join(', ')}` : 'Praegu ei ole ühtegi lõiku, mis oleks läbi sõidetud ja veel märkimata.'); if (o2.märgitud.length || o2.lähtestatud) await ctx.changed(); }
      catch (e) { say(e && e.message || String(e), true); }
    };
    if (S.tokenSet && ed) { try { const t = await ctx.J('gps/test', {}); cars(t.autod); } catch (e) { /* ühendust pole: nähtav olekust */ } }
  }
  const R = (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {});
  R.gps = { title: 'GPS (Navirec)', icon: '🛰', desc: 'Autod kaardil reaalajas Navireci GPS-ist ja lõikude automaatne märkimine tehtuks.', count: () => '', render };
})();
