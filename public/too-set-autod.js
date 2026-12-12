// Seaded → Autod: masinad/autod (nimi, mark, number, liik, värv, tehnika, juhid). Ülal „Lisa auto“ vorm, all autode kaardid.
(function () {
  'use strict';
  const icons = window.rpeCarIcons = { auto:'🚗 Sõiduauto', kaubik:'🚐 Kaubik', maastur:'🚙 Maastur', traktor:'🚜 Traktor', eri:'🚛 Eritehnika' };
  const MAX_JUHID = 10; // server salvestab kuni 10 juhti auto kohta
  let lastBox = null, editId = '', draft = null, busy = false;

  function css() {
    if (document.getElementById('stg-css-autod')) return;
    const s = document.createElement('style'); s.id = 'stg-css-autod';
    s.textContent = `
.stg-car-form .stg-grid{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.stg-car-form .stg-wide{grid-column:1/-1}
.stg-car-form .stg-field{align-content:start}
.stg-car-form input[type=color]{width:46px;height:38px;padding:2px;border-radius:8px;flex:none;cursor:pointer}
.stg-car-colorrow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.stg-car-pal{width:26px;height:26px;min-height:26px;padding:0;border-radius:7px;border:2px solid #fff;box-shadow:0 0 0 1px #0004;cursor:pointer}
.stg-car-pal[aria-pressed=true]{box-shadow:0 0 0 2px var(--head,#1b1d20)}
.stg-car-pal[aria-pressed=true]::after{content:"✓";color:#fff;font-size:13px;font-weight:800;text-shadow:0 0 2px #000}
.stg-car-pal:focus-visible,.stg-car-form input:focus-visible,.stg-car-form select:focus-visible,.stg-car-u input:focus-visible+span{outline:2px solid var(--or,#f59e0b);outline-offset:2px}
.stg-car-users{display:flex;flex-wrap:wrap;gap:6px;max-height:150px;overflow:auto;padding:2px}
.stg-car-u{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#e3e6ea);border-radius:999px;padding:5px 12px 5px 9px;background:#fff;cursor:pointer;font-size:13px;font-weight:600;min-height:34px}
.stg-car-u:hover{background:#f3f4f6}
.stg-car-u:has(input:checked){background:#fff4e0;border-color:var(--or,#f59e0b)}
.stg-car-u input{margin:0;width:16px;height:16px;flex:none}
.stg-car-u small{font-weight:400;color:var(--mut,#5b6573);margin-left:2px}
.stg-car-cnt{font-size:12px;font-weight:600;color:var(--mut,#5b6573);font-style:normal}
.stg-car-gps{padding:10px 12px;border:1px solid var(--stroke);border-radius:6px;background:var(--surface)}
.stg-car-gps select{max-width:380px}
.stg-car-gps .stg-note{margin:2px 0 0}
.stg-car-err{color:#b42318;font-size:13px;font-weight:600;margin:8px 0 0}
.stg-car-err:empty{display:none}
.stg-car-form .stg-actions{margin-top:12px}
.stg-car-card{display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap}
.stg-car-badge{width:46px;height:46px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;flex:none;border:1px solid #0003;box-shadow:0 1px 0 #fff6 inset}
.stg-car-main{flex:1;min-width:210px}
.stg-car-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.stg-car-name{font-size:18px;font-weight:700;margin:0;line-height:1.2;overflow-wrap:anywhere}
.stg-car-nr{font:700 14px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;border:2px solid var(--head,#1b1d20);border-radius:6px;padding:4px 8px;background:#fff}
.stg-car-nr.none{border-style:dashed;border-color:#c5cad1;color:var(--mut,#5b6573);font-weight:600;letter-spacing:0}
.stg-car-sub{font-size:13px;color:var(--mut,#5b6573);margin:3px 0 0}
.stg-car-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
.stg-car-chips .lbl{font-size:12px;font-weight:600;color:var(--mut,#5b6573)}
.stg-car-chip-o{background:#fff;border:1px dashed #b8bfc9;color:var(--mut,#5b6573)}
.stg-car-loik{background:#e8f0fe;color:#1d4ed8}
.stg-car-btns{display:flex;gap:8px;flex:none;margin-left:auto}
.stg-car-btns button{min-height:38px;padding:6px 14px}
.stg-car-edit{border-color:var(--or,#f59e0b)}
.stg-car-edit h3{margin:0 0 12px;font-size:16px}
@media (max-width:760px){
  .stg-car-color{grid-column:1/-1}
  .stg-car-btns{width:100%;margin-left:0}
  .stg-car-btns button{flex:1}
  .stg-car-badge{width:40px;height:40px;font-size:19px}
  .stg-car-name{font-size:17px}
}`;
    document.head.appendChild(s);
  }

  const norm = v => String(v == null ? '' : v);

  // Vormi väljad (sama nii lisamisel kui muutmisel). v = praegused väärtused, ed = auto id (muutmisel) või ''.
  function formHtml(ctx, v, ed) {
    const E = ctx.E, D = ctx.D(), pal = D.palett || [];
    const sel = new Set(v.kasutajad || []);
    const users = (D.kasutajad || []).filter(u => u.juht || sel.has(u.id));
    const px = ed ? 'e' : 'a';
    return `<form class="stg-car-form" novalidate>
      <div class="stg-grid">
        <label class="stg-field"><span>Nimi *</span><input name="nimi" maxlength="60" required placeholder="nt Džiip, Hako" autocomplete="off" value="${E(v.nimi)}"></label>
        <label class="stg-field"><span>Registrinumber</span><input name="number" maxlength="20" placeholder="123 ABC" autocomplete="off" style="text-transform:uppercase" value="${E(v.number)}"></label>
        <label class="stg-field"><span>Mark</span><input name="mark" maxlength="40" placeholder="Suzuki, Hako…" autocomplete="off" value="${E(v.mark)}"></label>
        <label class="stg-field"><span>Masina liik</span><input name="liik" maxlength="40" placeholder="maastur, traktor…" autocomplete="off" value="${E(v.liik)}"></label>
        <label class="stg-field stg-car-color"><span>Kategooria</span><select name="tehnikaId"><option value="">– määramata –</option>${(D.tehnika || []).map(t => `<option value="${E(t.id)}"${v.tehnikaId === t.id ? ' selected' : ''}>${E(t.nimi)}</option>`).join('')}</select></label>
        <label class="stg-field">Kaardiikoon<select name="ikoon">${Object.entries(icons).map(([id,label]) => `<option value="${id}"${id===v.ikoon?' selected':''}>${label}</option>`).join('')}</select></label>
        <div class="stg-field stg-wide"><span id="stg-car-jl-${px}">Auto juhid <em class="stg-car-cnt" data-cnt></em></span>
          ${users.length ? `<div class="stg-car-users" role="group" aria-labelledby="stg-car-jl-${px}">${users.map(u => `<label class="stg-car-u"><input type="checkbox" name="u" value="${E(u.id)}"${sel.has(u.id) ? ' checked' : ''}><span>${E(u.nimi)}<small>${u.juht ? E(u.email) : 'Varasem seos · juhiõigus puudub'}</small></span></label>`).join('')}</div>`
            : '<p class="stg-note" style="margin:0">Juhtide valimiseks lisa töötaja, kellel on õigus „Kaart: juht“.</p>'}
          <button type="button" data-drivers>Vaata töötajaid</button></div>
        <div class="stg-field stg-wide stg-car-gps">
          <label for="stg-car-gps-${px}">GPS-allikas kaardil</label>
          <select id="stg-car-gps-${px}" name="gpsJuhtId" data-driver="${E(v.gpsJuhtId || '')}" aria-describedby="stg-car-gps-help-${px}"></select>
          <p class="stg-note" id="stg-car-gps-help-${px}">Märgi auto juht ja vali siit tema telefon. Juht alustab jagamist ise kaardivaates.</p>
        </div>
      </div>
      <p class="stg-car-err" role="alert" data-err></p>
      <div class="stg-actions"><button type="submit" class="pri">${ed ? 'Salvesta' : '+ Lisa auto'}</button>${ed ? '<button type="button" data-cancel>Tühista</button>' : ''}</div>
    </form>`;
  }

  function readForm(f, keep) {
    const g = n => f.elements[n].value;
    const ids = [...f.querySelectorAll('input[name=u]:checked')].map(x => x.value);
    return { nimi: g('nimi').trim(), number: g('number').trim().toUpperCase(), mark: g('mark').trim(), liik: g('liik').trim(), tehnikaId: g('tehnikaId'), ikoon: g('ikoon'), kasutajad: ids.concat(keep || []), gpsJuhtId: g('gpsJuhtId') };
  }

  // Seob vormi sündmused: värvivalik, juhtide arv/piirang
  function wireForm(f, ctx, onDraft) {
    const cnt = f.querySelector('[data-cnt]');
    const gps = f.elements.gpsJuhtId;
    f.querySelector('[data-drivers]').onclick = () => ctx.go('tootajad');
    const users = () => [...f.querySelectorAll('input[name=u]')];
    const upd = () => { const n = users().filter(x => x.checked).length; if (cnt) cnt.textContent = users().length ? `(valitud ${n}/${MAX_JUHID})` : ''; };
    const gpsDrivers = selected => {
      const checked = new Set(users().filter(u => u.checked).map(u => u.value));
      const allowed = (ctx.D().kasutajad || []).filter(u => u.gps && checked.has(u.id));
      gps.replaceChildren(new Option('Navirec, kui autoga seotud', ''), ...allowed.map(u => new Option(`Juhi telefon · ${u.nimi}`, u.id)));
      if (allowed.some(u => u.id === selected)) gps.value = selected;
    };
    f.addEventListener('change', e => {
      if (e.target.name === 'u') {
        if (e.target.checked && users().filter(x => x.checked).length > MAX_JUHID) { e.target.checked = false; ctx.toast(`Ühel autol saab olla kuni ${MAX_JUHID} juhti`); }
        gpsDrivers(gps.value);
      }
      upd(); onDraft && onDraft();
    });
    f.addEventListener('input', () => { const er = f.querySelector('[data-err]'); if (er && er.textContent && f.elements.nimi.value.trim()) er.textContent = ''; onDraft && onDraft(); });
    upd(); gpsDrivers(gps.dataset.driver);
  }

  function check(f, ctx) {
    const er = f.querySelector('[data-err]');
    if (!f.elements.nimi.value.trim()) { er.textContent = 'Auto nimi puudub (nt Džiip, Hako).'; f.elements.nimi.focus(); ctx.toast('Auto nimi puudub'); return false; }
    er.textContent = ''; return true;
  }

  async function save(ctx, payload, okMsg, btn) {
    if (busy) return false; busy = true; if (btn) btn.disabled = true;
    try { await ctx.J('auto', payload); await ctx.changed(); if (okMsg) ctx.toast(okMsg); return true; }
    catch (e) { ctx.toast(e && e.message || String(e)); return false; }
    finally { busy = false; if (btn) btn.disabled = false; }
  }

  function carCard(a, ctx) {
    const E = ctx.E, D = ctx.D();
    const teh = (D.tehnika || []).find(t => t.id === a.tehnikaId);
    const byId = new Map((D.kasutajad || []).map(u => [u.id, u]));
    const juhid = a.kasutajad || [];
    const known = juhid.filter(id => byId.has(id)), other = juhid.length - known.length;
    const nLoik = (D.loigud || []).filter(l => l.autoId === a.id).length;
    const sub = [a.mark, a.liik].filter(Boolean).map(E).join(' · ');
    return `<div class="stg-card stg-car-card" data-car="${E(a.id)}">
      <div class="stg-car-badge" style="font-size:28px;text-align:center" aria-hidden="true">${(icons[a.ikoon] || icons.auto).split(" ")[0]}</div>
      <div class="stg-car-main">
        <div class="stg-car-title"><h3 class="stg-car-name">${E(a.nimi)}</h3>${a.number ? `<span class="stg-car-nr" title="Registrinumber">${E(a.number)}</span>` : '<span class="stg-car-nr none">number puudub</span>'}</div>
        ${sub ? `<p class="stg-car-sub">${sub}</p>` : ''}
        <div class="stg-car-chips">
          ${teh ? `<span class="stg-chip" title="Seotud tehnika"><span class="stg-sw" style="background:${E(teh.varv || '#999')}"></span>${E(teh.nimi)}</span>` : '<span class="stg-chip stg-car-chip-o">tehnika määramata</span>'}
          <span class="stg-chip stg-car-loik" title="Sellele autole määratud lõigud">${nLoik} lõiku</span>
          ${a.gpsJuhtId ? `<span class="stg-chip">Telefoni GPS · ${E(byId.get(a.gpsJuhtId)?.nimi || 'juht puudub')}</span>` : ''}
        </div>
        <div class="stg-car-chips">
          <span class="lbl">Juhid:</span>
          ${known.map(id => `<span class="stg-chip">${E(byId.get(id).nimi)}</span>`).join('')}
          ${other ? `<span class="stg-chip stg-car-chip-o">${other} mitteaktiivset kontot</span>` : ''}
          ${juhid.length ? '' : '<span class="stg-note">määramata</span>'}
        </div>
      </div>
      <div class="stg-car-btns"><button type="button" data-edit="${E(a.id)}" aria-label="Muuda: ${E(a.nimi)}">Muuda</button><button type="button" class="stg-dang" data-del="${E(a.id)}" aria-label="Kustuta: ${E(a.nimi)}">Kustuta</button></div>
    </div>`;
  }

  function editCard(a, ctx) {
    const E = ctx.E;
    const known = new Set((ctx.D().kasutajad || []).map(u => u.id));
    return `<div class="stg-card stg-car-edit" data-car="${E(a.id)}"><h3>Muuda autot: ${E(a.nimi)}</h3>${formHtml(ctx, { ...a, kasutajad: (a.kasutajad || []).filter(id => known.has(id)) }, a.id)}</div>`;
  }

  function render(box, ctx) {
    css();
    const D = ctx.D();
    if (box !== lastBox) { lastBox = box; editId = ''; draft = null; busy = false; }
    const cars = D.autod || [];
    if (editId && !cars.some(a => a.id === editId)) editId = '';
    const pal = D.palett && D.palett.length ? D.palett : ['#16a34a'];
    if (!draft) draft = { nimi: '', number: '', mark: '', liik: '', tehnikaId: '', varv: pal[cars.length % pal.length], kasutajad: [] };
    box.innerHTML = `<div class="stg-card add"><div class="stg-h" style="margin:0 0 10px">Lisa auto</div><div data-addform></div></div>
      <div class="stg-h">Autod (${cars.length})</div>
      <div data-list>${cars.length ? cars.map(a => a.id === editId ? editCard(a, ctx) : carCard(a, ctx)).join('') : '<p class="stg-empty">Autosid pole veel. Lisa esimene ülal olevast vormist, siis saad lõike autodele määrata.</p>'}</div>
      <p class="stg-note">Auto kustutamisel jäävad talle määratud lõigud määramata.</p>`;

    // lisamise vorm
    const addHost = box.querySelector('[data-addform]'); addHost.innerHTML = formHtml(ctx, draft, '');
    const af = addHost.querySelector('form');
    wireForm(af, ctx, () => { draft = readForm(af); });
    af.onsubmit = async e => {
      e.preventDefault(); if (!check(af, ctx)) return;
      if (await save(ctx, readForm(af), 'Auto lisatud', af.querySelector('button[type=submit]'))) { draft = null; ctx.rerender(); }
    };

    // muutmise vorm (kaardi sees)
    const ef = box.querySelector('[data-list] .stg-car-edit form');
    if (ef) {
      const a = cars.find(x => x.id === editId), known = new Set((D.kasutajad || []).map(u => u.id));
      const keep = (a.kasutajad || []).filter(id => !known.has(id)); // mitteaktiivsed kontod jäävad alles
      wireForm(ef, ctx);
      const panel = document.createElement('fieldset');
      panel.className='stg-wide';
      panel.innerHTML=`<legend>Navireci ühendus</legend><p role="status"></p>
        <label>Ühendus<select data-source><option value="">Üldühendus</option><option value="own">Auto oma API token</option></select></label>
        <input hidden type="password" maxlength="2000" autocomplete="off" placeholder="Uus API token" aria-label="Auto API token">
        <button type="button" data-test>Kontrolli ühendust ja laadi autod</button>
        <select hidden data-vehicles aria-label="Navireci sõiduk"></select>
        <button type="button" data-link hidden>Salvesta GPS-seos</button>
        <button type="button" data-remove>Eemalda seos</button>`;
      ef.querySelector('.stg-car-gps').after(panel);
      const q = key=>panel.querySelector(key), path='gps/seos/'+a.id;
      const source=q('[data-source]'), token=q('input'), vehicles=q('[data-vehicles]'), link=q('[data-link]');
      const reset = () => { token.hidden=!source.value; vehicles.hidden=link.hidden=true; };
      source.onchange=token.oninput=reset;
      async function bind(action) {
        const out=q('p');
        out.textContent='Kontrollin…';
        try {
          const info=await ctx.J(path,action==='read'?undefined:{oma:!!source.value,token:token.value,vid:action==='save'?vehicles.value:'',eemalda:action==='remove'});
          if (info.list) {
            vehicles.replaceChildren(...info.list.map(v=>new Option([v.nimi,v.reg].filter(Boolean).join(' · '),v.id)));
            link.hidden=vehicles.hidden=!info.list.length;
            out.textContent='Ühendus töötab. Sõidukeid '+info.list.length;
          } else {
            source.value=info.oma?'own':''; token.value=''; reset();
            out.textContent=info.id ? (info.nimi || info.id)+' · '+(info.viimane?new Date(info.viimane).toLocaleString('et-EE'):info.oma?'Ootan GPS-signaali':'Kontrolli üldühenduse jälgimist'):'Seos puudub';
          }
        } catch (e) {out.textContent=e.message;}
      }
      q('[data-test]').onclick=()=>bind('test');
      link.onclick=()=>bind('save');
      q('[data-remove]').onclick=()=>bind('remove');
      bind('read');
      ef.querySelector('[data-cancel]').onclick = () => { editId = ''; ctx.rerender(); };
      ef.onsubmit = async e => {
        e.preventDefault(); if (!check(ef, ctx)) return;
        const p = readForm(ef, keep); p.id = a.id;
        if (await save(ctx, p, 'Auto salvestatud', ef.querySelector('button[type=submit]'))) { editId = ''; ctx.rerender(); }
      };
      ef.elements.nimi.focus();
    }

    box.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { editId = b.dataset.edit; ctx.rerender(); });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      const a = cars.find(x => x.id === b.dataset.del); if (!a || busy) return;
      const n = (D.loigud || []).filter(l => l.autoId === a.id).length;
      if (!confirm(`Kustutad auto „${a.nimi}“${a.number ? ' ' + a.number : ''}?${n ? ` Selle ${n} lõiku jäävad määramata.` : ''}`)) return;
      busy = true; b.disabled = true;
      try { await ctx.J('auto/' + encodeURIComponent(a.id), undefined, 'DELETE'); await ctx.changed(); ctx.toast('Auto kustutatud'); if (editId === a.id) editId = ''; busy = false; ctx.rerender(); }
      catch (er) { busy = false; b.disabled = false; ctx.toast(er && er.message || String(er)); }
    });
  }

  (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {}).autod = {
    title: 'Autod ja juhid', icon: '▰',
    desc: 'Masinad ja autod: nimi, number, tehnika ja juhid, kes autot kaardil näevad.',
    count: ctx => (ctx.D().autod || []).length,
    render
  };
})();
