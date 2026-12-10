// Seaded-paneeli jaotis „GPS (Navirec)“: Navireci ühendus (token), autode seos RPE Halduse autodega ja automaatse „tehtud“ märke reeglid.
(function () {
  'use strict';
  const CSS = `
.stg-gp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:8px 0}
.stg-gp-grid input{width:100%;box-sizing:border-box}
.stg-gp-on,.stg-gp-ck{display:flex;gap:8px;align-items:flex-start;font-size:14px;cursor:pointer;margin:6px 0}
.stg-gp-act{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.stg-gp-car{padding:10px 0;border-bottom:1px solid var(--line)}
.stg-gp-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.4fr);gap:8px;align-items:center}
.stg-gp-sig{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:6px;margin-top:6px}
.stg-gp-sig select,.stg-gp-sig input{width:100%;box-sizing:border-box;min-width:0}
.stg-gp-tm{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0}
.stg-gp-tm input[type=time]{width:auto}
.stg-gp-row select{width:100%;box-sizing:border-box;min-width:0}
.stg-gp-row small{color:var(--mut)}
.stg-gp-st{font-size:13px;margin:6px 0}
.stg-gp-st b.ok{color:#15803d}.stg-gp-st b.bad{color:#b45309}
@media (max-width:700px){.stg-gp-row,.stg-gp-sig{grid-template-columns:1fr}}`;
  function injectCss() { if (document.getElementById('stg-gp-css')) return; const s = document.createElement('style'); s.id = 'stg-gp-css'; s.textContent = CSS; document.head.appendChild(s); }
  const fmt = ms => { if (!ms) return '–'; const d = new Date(ms), z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };

  async function render(box, ctx) {
    injectCss(); const E = ctx.E, ed = ctx.canEdit(), dis = ed ? '' : ' disabled';
    box.innerHTML = '<p class="stg-note">Laen…</p>';
    let r; try { r = await ctx.J('gps'); } catch (e) { box.innerHTML = `<p class="stg-empty">${E(e && e.message || String(e))}</p>`; return; }
    const S = r.seaded || {}, o = r.olek || {};
    const status = !S.tokenSet ? '<b class="bad">API token puudub</b>' : !S.on ? '<b>Token salvestatud · jälgimine väljas</b>' : r.ühendatud ? '<b class="ok">Ühendatud</b>' : `<b class="bad">Ühendus puudub</b>${o.viga ? ' – ' + E(o.viga) : ' (proovin ühendada…)'}`;
    box.innerHTML = `
<section class="stg-card" aria-label="Navireci ühendus">
  <h3 class="stg-h">Navireci ühendus</h3>
  <p class="stg-note">Loo oma Navireci kontol API token ja sisesta see siia. RPE Haldus kontrollib uut tokenit enne salvestamist. Token jääb serverisse.</p>
  <label class="stg-field"><span>API token ${S.tokenSet ? `<small>(salvestatud ${E(S.tokenLõpp || '')} – jäta tühjaks, et see jääks samaks)</small>` : ''}</span><input id="gp_tok" type="password" autocomplete="off" spellcheck="false" placeholder="${S.tokenSet ? '••••••••' : 'Sinu Navireci API token'}"${dis}></label>
  <label class="stg-field" style="margin-top:6px"><span>Konto ID <small>(tavaliselt pole vaja – leitakse ise)</small></span><input id="gp_acc" maxlength="60" autocomplete="off" value="${E(S.account || '')}"${dis}></label>
  <label class="stg-gp-on"><input type="checkbox" id="gp_on"${S.on ? ' checked' : ''}${dis}><span><b>Jälgi autosid Navirecist</b><br><small>Server hoiab ühenduse lahti ka siis, kui keegi ei ole programmis.</small></span></label>
  <div class="stg-gp-st" id="gp_st">Seis: ${status}${r.viimane ? ' · viimane signaal ' + E(fmt(r.viimane)) : ''}${o.autosid != null && o.autosid ? ' · Navireci autosid ' + o.autosid + ', jälgitavaid ' + (o.seotud || 0) : ''}</div>
  <div class="stg-gp-act"><button type="button" class="pri" id="gp_save"${dis}>Salvesta</button><button type="button" id="gp_test"${dis}>Salvesta ja testi ühendust</button>${S.tokenSet ? `<button type="button" class="stg-dang" id="gp_del"${dis}>Eemalda token</button>` : ''}</div>
  <div class="stg-note" id="gp_res" role="status" hidden></div>
</section>
<section class="stg-card" aria-label="Automaatne tehtud märge">
  <h3 class="stg-h">Automaatne „tehtud“</h3>
  <p class="stg-note">Kui auto sõidab lõigu läbi, märgitakse lõik tehtuks. Arvesse lähevad ainult autod, millel on allpool „Jälgi“. Lõigu märgib sellele määratud auto; kui autot pole määratud, siis lõigu värvi (tehnika) autod – autod seod värviga kaardi seadetes <b>Tehnika → Autod</b>. Ilma auto ja värvita lõiku GPS ei märgi.</p>
  <label class="stg-gp-ck"><input type="checkbox" id="gp_auto"${S.autoOn ? ' checked' : ''}${dis}><span><b>Märgi lõigud automaatselt tehtuks</b></span></label>
  <div class="stg-gp-grid">
    <label class="stg-field"><span>Katvus (%)</span><input id="gp_share" type="number" min="40" max="100" step="5" value="${E(S.share != null ? S.share : 80)}"${dis}></label>
    <label class="stg-field"><span>Kaugus teest (m)</span><input id="gp_rad" type="number" min="8" max="60" step="2" value="${E(S.radius != null ? S.radius : 20)}"${dis}></label>
    <label class="stg-field"><span>Vähim kiirus (km/h)</span><input id="gp_spd" type="number" min="0" max="60" step="1" value="${E(S.minSpeed != null ? S.minSpeed : 5)}"${dis}></label>
    <label class="stg-field"><span>Suurim kiirus (km/h)</span><input id="gp_max" type="number" min="0" max="130" step="5" title="0 = piiranguta" value="${E(S.maxSpeed != null ? S.maxSpeed : 40)}"${dis}></label>
    <label class="stg-field"><span>Tööpäev algab (h)</span><input id="gp_ds" type="number" min="0" max="12" step="1" value="${E(S.dayStart != null ? S.dayStart : 5)}"${dis}></label>
  </div>
  <label class="stg-gp-ck"><input type="checkbox" id="gp_win"${S.winOn ? ' checked' : ''}${dis}><span><b>Arvesta sõitu ainult tööaknas</b><br><small>Sõit väljaspool seda kellaaega ei märgi lõike (nt tavaline liiklus teel).</small></span></label>
  <div class="stg-gp-tm"><span>Alates</span><input type="time" id="gp_wf" value="${E(S.winFrom || '05:00')}"${dis}><span>kuni</span><input type="time" id="gp_wt" value="${E(S.winTo || '22:00')}"${dis}></div>
  <label class="stg-gp-ck"><input type="checkbox" id="gp_reset"${S.resetDaily ? ' checked' : ''}${dis}><span><b>Lähtesta automaatsed märked uue tööpäeva alguses</b><br><small>Käsitsi pandud märkeid ei puututa. Märget, mille võtad ise tagasi, ei panda sama päeva jooksul uuesti.</small></span></label>
  <div class="stg-gp-act"><button type="button" id="gp_chk"${dis}>Kontrolli kohe</button></div>
  <p class="stg-note">${o.märgitud ? `Seni märgitud automaatselt: ${o.märgitud} lõiku${o.viimaneMärge ? ' · viimati ' + E(fmt(o.viimaneMärge)) : ''}.` : 'Automaatseid märkeid pole veel tehtud.'}</p>
</section>
<section class="stg-card" aria-label="Autode seos">
  <h3 class="stg-h">Autod</h3>
  <p class="stg-note">Vali, milliseid Navireci autosid jälgida. Jälgitav auto on kaardil nähtav ja märgib lõike. Navireci auto seotakse RPE Halduse autoga registrinumbri järgi – kui numbrit pole või see ei lange kokku, vali auto käsitsi või lisa see RPE Halduse autodesse.</p>
  <div id="gp_cars"><p class="stg-empty">Vajuta „Testi ühendust“, et Navireci autod nähtavale tuua.</p></div>
</section>`;
    const $ = s => box.querySelector(s), res = $('#gp_res');
    const say = (t, bad) => { res.hidden = false; res.textContent = t; res.style.color = bad ? '#b45309' : ''; };
    const cfg = () => ({ on: $('#gp_on').checked, token: $('#gp_tok').value, account: $('#gp_acc').value, autoOn: $('#gp_auto').checked, share: $('#gp_share').value, radius: $('#gp_rad').value, minSpeed: $('#gp_spd').value, maxSpeed: $('#gp_max').value, dayStart: $('#gp_ds').value, winOn: $('#gp_win').checked, winFrom: $('#gp_wf').value, winTo: $('#gp_wt').value, resetDaily: $('#gp_reset').checked });
    const save = async () => { await ctx.J('gps/seaded', { ...cfg(), kontrolliToken: true }); };
    const OPS = [['on', 'on sees (tõene / ≠ 0)'], ['off', 'on väljas (0)'], ['gt', 'on suurem kui'], ['lt', 'on väiksem kui']];
    const load = async () => { const t = await ctx.J('gps/test', {}); cars(t.autod); return t; };
    const act = async (path, body, after) => { try { await ctx.J(path, body); if (after) await after(); await load(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
    const cars = list => {
      const area = $('#gp_cars'), mine = ctx.D().autod;
      area.innerHTML = !list.length ? '<p class="stg-empty">Navirecis aktiivseid autosid ei leitud.</p>' : list.map(c => {
        const sg = c.signaal || {}, keys = Object.keys(c.signaalid || {}).sort();
        return `<div class="stg-gp-car" data-v="${E(c.vid)}"><div class="stg-gp-row"><div><b>${E(c.nimi)}</b><br><small>${E(c.reg || 'registrinumbrita')}</small></div>
        <div>${c.autoId ? `<b style="color:#15803d">✓ ${E(c.auto)}</b>${c.käsitsi ? ' <small>(käsitsi)</small>' : ''}${c.tehnika ? `<br><small>Värv/tehnika: ${E(c.tehnika)}${c.loike ? ' · ' + c.loike + ' lõiku' : ''}</small>` : '<br><small style="color:#b45309">Tehnikat pole – määra Tehnika → Autod</small>'}` : `<span style="color:#b45309">ei ole seotud</span><br><button type="button" class="gp-add"${dis}>Lisa RPE Halduse autodesse</button>`}</div>
        <select aria-label="RPE Halduse auto"${dis}><option value="">– automaatselt registrinumbri järgi –</option>${mine.map(a => `<option value="${E(a.id)}"${c.käsitsi && a.id === c.autoId ? ' selected' : ''}>${E(a.nimi)}${a.number ? ' · ' + E(a.number) : ''}</option>`).join('')}</select></div>
        <label class="stg-gp-ck"><input type="checkbox" class="gp-on"${c.jälgi ? ' checked' : ''}${c.autoId ? '' : ' disabled'}${dis}><span><b>Jälgi seda autot</b> <small>(kaardil ja automaatseks märkimiseks${c.autoId ? '' : '; vaja on seotud RPE Halduse autot'})</small></span></label>
        ${c.jälgi ? `<div class="stg-gp-sig">
        <label class="stg-field"><span>Anduri tähendus</span><select class="gp-kind"${dis}>${[['muu','Muu töösignaal'],['sahk','Sahk'],['puistur','Puistur']].map(([id, name]) => `<option value="${id}"${sg.liik === id ? ' selected' : ''}>${name}</option>`).join('')}</select></label>
        <label class="stg-field"><span>Navireci andmeväli</span><input class="gp-f" list="sig-${E(c.vid)}" value="${E(sg.f || '')}" maxlength="40" placeholder="nt digital_input_3" autocomplete="off"${dis}></label>
        <datalist class="gp-signaal-list" id="sig-${E(c.vid)}">${keys.map(k => `<option value="${E(k)}">${E(String(c.signaalid[k]))}</option>`).join('')}</datalist>
        <label class="stg-field"><span>Töö on aktiivne, kui väärtus</span><select class="gp-op"${sg.f ? '' : ' disabled'}${dis}>${OPS.map(([k, t]) => `<option value="${k}"${(sg.op || 'on') === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="stg-field gp-threshold"${sg.op === 'gt' || sg.op === 'lt' ? '' : ' hidden'}><span>Lävi</span><input class="gp-v" type="number" step="any" value="${E(sg.v ?? 0)}"${dis}></label></div>
        <div class="stg-gp-act"><button type="button" class="gp-save-signal"${dis}>Salvesta andur</button><small>Saha puhul tähendab aktiivne signaal, et sahk on all. Navirecist on nähtud ${keys.length} andmevälja.</small></div>` : ''}</div>`;
      }).join('');
      area.querySelectorAll('.stg-gp-car').forEach(row => {
        const vid = row.dataset.v, sel = row.querySelector('.stg-gp-row select');
        sel.onchange = () => act('gps/seo', { vid, autoId: sel.value });
        const on = row.querySelector('.gp-on'); on.onchange = () => { act('gps/auto', { vid, on: on.checked }); if (on.checked) [2500, 7000].forEach(ms => setTimeout(() => { if (box.isConnected && !box.querySelector('.gp-signaal-list option')) load().catch(() => {}); }, ms)); };
        const add = row.querySelector('.gp-add'); if (add) add.onclick = () => act('gps/lisa-auto', { vid }, ctx.changed);
        const f = row.querySelector('.gp-f'); if (f) {
          const op = row.querySelector('.gp-op'), v = row.querySelector('.gp-v'), kind = row.querySelector('.gp-kind');
          const change = () => {
            v.closest('label').hidden = !(op.value === 'gt' || op.value === 'lt');
            const field = f.value.trim();
            op.disabled = !field;
          };
          row.querySelector('.gp-save-signal').onclick = () => {
            const field = f.value.trim();
            act('gps/auto', { vid, signaal: field ? { f: field, op: op.value, v: v.value, liik: kind.value } : null });
          };
          f.oninput = op.onchange = change;
        }
      });
    };
    $('#gp_save').onclick = async () => { try { await save(); ctx.toast('GPS seaded salvestatud'); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); } };
    $('#gp_test').onclick = async () => {
      say('Ühendun Navireciga…');
      try { await save(); const t = await ctx.J('gps/test', {}); say(`Ühendus töötab: Navirecis on ${t.autosid} aktiivset autot, neist ${t.autod.filter(x => x.autoId).length} seotud RPE Halduse autoga ja ${t.autod.filter(x => x.jälgi).length} jälgitavat.`); cars(t.autod); }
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
