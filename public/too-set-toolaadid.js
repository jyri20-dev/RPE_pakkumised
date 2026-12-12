// Seaded-paneeli jaotis „Tööliigid“: lisamisvorm üleval, all tööliigid hooaja kaupa grupeeritult.
(function () {
  'use strict';
  const CSS = `
.stg-tl-add{display:grid;grid-template-columns:minmax(170px,1fr) minmax(110px,.5fr) minmax(150px,1fr) auto;gap:12px;align-items:end}
.stg-tl-add .stg-field{margin:0}
.stg-tl-gh{display:flex;align-items:center;gap:8px}
.stg-tl-gh .stg-chip{text-transform:none;letter-spacing:0}
.stg-tl-list{display:grid;gap:8px}
.stg-tl-card{margin:0;display:grid;grid-template-columns:minmax(145px,1fr) minmax(100px,.5fr) minmax(140px,1fr) auto auto;gap:10px 12px;align-items:end;transition:border-color .15s,box-shadow .15s,background .15s}
.stg-tl-card.dirty{border-color:var(--or,#f59e0b);background:#fffaf0;box-shadow:0 0 0 2px #f59e0b33}
.stg-tl-card input,.stg-tl-card select,.stg-tl-add input,.stg-tl-add select{width:100%;box-sizing:border-box;min-width:0}
.stg-tl-use{white-space:nowrap;align-self:center;justify-self:start;justify-content:center;min-width:70px;box-sizing:border-box}
.stg-tl-use.zero{color:var(--mut,#5b6573);background:transparent;border:1px dashed var(--line,#d5d9df)}
.stg-tl-act{display:flex;gap:8px;align-items:center;justify-content:flex-end}
.stg-tl-act button{white-space:nowrap}
.stg-tl-act button[hidden]{display:none}
.stg-tl-act button[disabled]{opacity:.45;cursor:not-allowed}
.stg-tl-rule{grid-column:span 2}
.stg-tl-gps{grid-column:1/-1;max-width:330px}
.stg-tl-hint{grid-column:1/-1;margin:-2px 0 0}
.stg-tl-card :focus-visible,.stg-tl-add :focus-visible{outline:2px solid var(--or,#f59e0b);outline-offset:2px}
@media (max-width:1100px){
  .stg-tl-add{grid-template-columns:1fr 1fr}
  .stg-tl-add .stg-tl-n{grid-column:1/-1}
  .stg-tl-add button{width:100%;grid-column:1/-1}
  .stg-tl-card{grid-template-columns:minmax(0,1fr) auto}
  .stg-tl-card .stg-tl-nm{grid-column:1/-1}
  .stg-tl-card .stg-tl-hs{grid-column:1}
  .stg-tl-card .stg-tl-cat{grid-column:1/-1}
  .stg-tl-card .stg-tl-use{grid-column:2;justify-self:end}
  .stg-tl-card .stg-tl-act{grid-column:1/-1;justify-content:stretch}
  .stg-tl-card .stg-tl-act button{flex:1}
}`;
  function injectCss() {
    if (document.getElementById('stg-css-toolaadid')) return;
    const s = document.createElement('style'); s.id = 'stg-css-toolaadid'; s.textContent = CSS; document.head.appendChild(s);
  }

  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).toolaadid = {
    title: 'Tööliigid', icon: '🗂',
    desc: 'Tööliigid jagavad lõigud rühmadesse (nt „Kõnni- ja kergliiklusteede talihooldus“). Hooaeg määrab, millal tööliiki kasutatakse.',
    count: ctx => ctx.D().toolaadid.length,
    render(box, ctx) {
      injectCss();
      const D = ctx.D(), E = ctx.E;
      const hooajad = D.hooajad || { talv: 'Talv', suvi: 'Suvi', aastaring: 'Aastaring' };
      const keys = Object.keys(hooajad);
      const useOf = t => D.loigud.filter(l => l.toolaadId === t.id).length;
      const opts = cur => keys.map(k => `<option value="${E(k)}"${k === cur ? ' selected' : ''}>${E(hooajad[k])}</option>`).join('');
      const catOpts = cur => '<option value="">Määramata</option>' + Object.entries(window.RPETOO_HOOLDUS).map(([id, name]) => `<option value="${E(id)}"${id === cur ? ' selected' : ''}>${E(name)}</option>`).join('');
      const gpsOpts = cur => [['', 'Kasuta Navireci üldseadet'], ['kinnita', 'Töötaja kinnitab'], ['osaline', 'Mõõda läbitud osa'], ['auto', 'Lõpeta GPS-i põhjal']].map(([id, name]) =>
        `<option value="${id}"${id === (cur || '') ? ' selected' : ''}>${name}</option>`).join('');
      const rules = [
        ['gpsAlgus', 'Töö algus', [['kasitsi', 'Töötaja alustab'], ['auto', 'GPS võib alustada']]],
        ['toosoit', 'Sõiduaeg', [['jah', 'Arvesta tööajaks'], ['ei', 'Arva tuvastatud sõit maha']]],
        ['toopaus', 'Seisak', [['selgita', 'Küsi töötajalt põhjust'], ['auto', 'Arvesta pikk seisak pausiks']]]
      ];
      const editable = ctx.canEdit();
      const dis = editable ? '' : ' disabled';

      // rühmad hooaja kaupa (tundmatu hooaeg läheb viimaseks rühmaks)
      const groups = keys.map(k => [k, hooajad[k], D.toolaadid.filter(t => t.hooaeg === k)]);
      const other = D.toolaadid.filter(t => !keys.includes(t.hooaeg));
      if (other.length) groups.push(['', 'Muu', other]);
      const nLoik = n => n + (n === 1 ? ' lõik' : ' lõiku');

      const card = t => {
        const n = useOf(t), locked = n > 0;
        return `<div class="stg-card stg-tl-card" data-id="${E(t.id)}" role="group" aria-label="Tööliik ${E(t.nimi)}">
  <label class="stg-field stg-tl-nm"><span>Nimi</span><input class="stg-tl-in" type="text" maxlength="60" value="${E(t.nimi)}" data-o="${E(t.nimi)}"${dis}></label>
  <label class="stg-field stg-tl-hs"><span>Hooaeg</span><select class="stg-tl-hs-s" data-o="${E(t.hooaeg)}"${dis}>${opts(t.hooaeg)}</select></label>
  <label class="stg-field stg-tl-cat"><span>Hooldusrühm</span><select data-cat data-o="${E(t.hooldusklass || '')}"${dis}>${catOpts(t.hooldusklass)}</select></label>
  <span class="stg-chip stg-tl-use${n ? '' : ' zero'}" title="Selle tööliigiga seotud lõikude arv">${E(nLoik(n))}</span>
  <div class="stg-tl-act">
    <button type="button" class="pri stg-tl-save" hidden${dis}>Salvesta</button>
    <button type="button" class="stg-dang stg-tl-del" aria-label="Kustuta tööliik ${E(t.nimi)}"${locked || !editable ? ' disabled' : ''}${locked ? ' title="Kustuta või liiguta lõigud enne"' : ''}>Kustuta</button>
  </div>
  <label class="stg-field stg-tl-gps"><span>GPS-i lõpetamisreegel</span><select data-gps data-o="${E(t.gpsLopp || '')}"${dis}>${gpsOpts(t.gpsLopp)}</select></label>
  ${rules.map(([id, title, opts]) => `<label class="stg-field stg-tl-rule"><span>${title}</span><select data-rule="${id}" data-o="${E(t[id] || opts[0][0])}"${dis}>${opts.map(([value, name]) => `<option value="${value}"${value === (t[id] || opts[0][0]) ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`).join('')}
  ${locked ? '<div class="stg-note keep stg-tl-hint">Kustuta või liiguta lõigud enne.</div>' : ''}
</div>`;
      };

      box.innerHTML = `
<form class="stg-card add stg-tl-add" id="stg_tl_add" autocomplete="off" novalidate>
  <label class="stg-field stg-tl-n"><span>Uue tööliigi nimi</span><input id="stg_tl_n" type="text" maxlength="60" placeholder="nt Kõnni- ja kergliiklusteede talihooldus"${dis}></label>
  <label class="stg-field"><span>Hooaeg</span><select id="stg_tl_h"${dis}>${opts(keys.includes('talv') ? 'talv' : keys[0])}</select></label>
  <label class="stg-field"><span>Hooldusrühm</span><select id="stg_tl_cat"${dis}>${catOpts('')}</select></label>
  <button type="submit" class="pri"${dis}>Lisa</button>
</form>
${D.toolaadid.length ? groups.filter(g => g[2].length).map(([k, nm, arr]) => `<section aria-label="${E(nm)}">
  <h3 class="stg-h stg-tl-gh">${E(nm)} <span class="stg-chip">${arr.length}</span></h3>
  <div class="stg-tl-list">${arr.map(card).join('')}</div>
</section>`).join('') : '<p class="stg-empty">Tööliike pole veel – lisa esimene ülal</p>'}`;

      const run = async fn => {
        try { await fn(); await ctx.changed(); ctx.rerender(); } catch (e) { ctx.toast(e && e.message || String(e)); }
      };

      // lisamine
      const f = box.querySelector('#stg_tl_add'), inp = box.querySelector('#stg_tl_n');
      f.onsubmit = e => {
        e.preventDefault();
        const nimi = inp.value.trim();
        if (!nimi) { ctx.toast('Sisesta tööliigi nimi'); inp.focus(); return; }
        run(() => ctx.J('toolaad', { nimi, hooaeg: box.querySelector('#stg_tl_h').value, hooldusklass: box.querySelector('#stg_tl_cat').value }));
      };

      // muutmine / kustutamine
      box.querySelectorAll('.stg-tl-card').forEach(c => {
        const id = c.dataset.id, t = D.toolaadid.find(x => x.id === id); if (!t) return;
        const n = c.querySelector('.stg-tl-in'), h = c.querySelector('.stg-tl-hs-s'), sv = c.querySelector('.stg-tl-save'), del = c.querySelector('.stg-tl-del');
        const cat = c.querySelector('[data-cat]'), gps = c.querySelector('[data-gps]');
        const fields = [...c.querySelectorAll('[data-rule]')];
        const dirty = () => [n, h, cat, gps, ...fields].some(input => input.value !== input.dataset.o);
        const upd = () => { const d = dirty(); sv.hidden = !d; c.classList.toggle('dirty', d); };
        const save = () => {
          if (!dirty()) return;
          const nimi = n.value.trim();
          if (!nimi) { ctx.toast('Tööliigi nimi ei tohi olla tühi'); n.focus(); return; }
          run(async () => { await ctx.J('toolaad', { id, nimi, hooaeg: h.value, hooldusklass: cat.value, gpsLopp: gps.value, ...Object.fromEntries(fields.map(input => [input.dataset.rule, input.value])) }); ctx.toast('Salvestatud'); });
        };
        fields.forEach(input => input.onchange = upd);
        n.oninput = upd; h.onchange = cat.onchange = gps.onchange = upd; sv.onclick = save;
        n.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
        del.onclick = () => {
          if (del.disabled) return;
          if (!confirm(`Kustutad tööliigi „${t.nimi}“?`)) return;
          run(() => ctx.J('toolaad/' + id, undefined, 'DELETE'));
        };
      });
    }
  };
})();
