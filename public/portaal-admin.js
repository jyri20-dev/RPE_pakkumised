// RPE Pakkumiste osa „Portaal“: klientide portaali tellimused, kliendikontod, dokumendid ja seaded (õigus „portaal“).
(function (root) {
  'use strict';
  let X = null, META = null;
  const E = s => X.esc(s);
  const el = id => document.getElementById(id);
  const fmtD = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
  const fmtT = s => { const d = new Date(s); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const nl = s => E(s).replace(/\n/g, '<br>');
  const J = (p, body, method) => X.api('portaal-admin/' + p, body === undefined ? {} : { method: method || 'POST', body });
  const stB = k => `<span class="pbadge pst-${E(k)}">${E((META && META.staatused[k]) || k)}</span>`;
  const readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data: String(r.result).split(',')[1] }); r.onerror = () => rej(new Error('Faili ei saa lugeda')); r.readAsDataURL(f); });
  async function view(ctx, part, id) {
    X = ctx; const app = X.app;
    app.innerHTML = '<div class="wrap portal-admin"><div id="pa_body"><p class="hint" role="status">Laadin portaali…</p></div></div>';
    META = await J('kokkuvote');
    const cur = part || 'tellimused';
    try {
      if (cur === 'tellimused') return id ? await orderView(id) : await ordersView();
      if (cur === 'kliendid') return await clientsView();
      if (cur === 'dokumendid') return await docsView();
      if (cur === 'seaded') return await settingsView();
      return await ordersView();
    } catch (e) { if (e.message !== 'login') el('pa_body').innerHTML = `<p>Viga: ${E(e.message)}</p>`; }
  }
  const body = h => {
    const root = el('pa_body');
    if (!root) return;
    root.innerHTML = h;
    root.querySelectorAll('.ptab').forEach(table => {
      const wrapper = document.createElement('div');
      wrapper.className = 'scroll';
      wrapper.tabIndex = 0;
      wrapper.role = 'region';
      wrapper.setAttribute('aria-label', root.querySelector('h1')?.textContent || 'Portaali tabel');
      table.before(wrapper);
      wrapper.appendChild(table);
    });
  };

  // ---- tellimused ----
  let FILT = 'aktiivsed', ordersRequest = 0;
  async function ordersView() {
    const request = ++ordersRequest;
    const route = location.hash;
    const j = await J('tellimused?staatus=' + encodeURIComponent(FILT === 'koik' ? '' : FILT));
    if (request !== ordersRequest || route !== location.hash || !el('pa_body')) return;
    body(`<div class="phead"><h1>Portaali tellimused</h1></div><div class="card"><div class="row portal-filters"><label>Tellimuse staatus<select id="pf">${[['aktiivsed', 'Aktiivsed'], ['uus', 'Uued'], ['kinnitatud', 'Kinnitatud'], ['toos', 'Töös'], ['tehtud', 'Tehtud'], ['tuhistatud', 'Tühistatud'], ['koik', 'Kõik']].map(([v, t]) => `<option value="${v}"${v === FILT ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <p class="hint">${META.ootabPakkumist ? META.ootabPakkumist + ' pakkumist ootab kliendi vastust' : ''}</p></div>
      ${j.tellimused.length ? `<table class="ptab"><thead><tr><th>Nr</th><th>Klient</th><th>Teenus</th><th>Asukoht</th><th>Soovitud aeg</th><th>Staatus</th></tr></thead><tbody>${j.tellimused.map(o => `<tr><td><a href="#/portaal/tellimused/${o.id}">${E(o.nr)}</a></td><td>${E(o.klient)}</td><td>${E(o.teenusNimi)}${o.kordus && o.kordus.tyyp !== 'ei' ? `<br><small>${E(META.kordused[o.kordus.tyyp])}</small>` : ''}</td><td>${E(o.asukoht)}</td><td>${fmtD(o.soov && o.soov.alates) || '–'}</td><td>${stB(o.staatus)}</td></tr>`).join('')}</tbody></table>` : '<p class="portal-empty">Selle staatusega tellimusi pole.</p>'}</div>`);
    el('pf').onchange = e => { FILT = e.target.value; ordersView().then(() => el('pf')?.focus()).catch(error => X.toast(error.message)); };
  }
  async function orderView(id) {
    const j = await J('tellimused/' + id); const o = j.tellimus;
    const vrows = Object.entries(o.valjad || {}).filter(([, v]) => v !== '' && v !== false).map(([k, v]) => `<tr><th>${E(k)}</th><td>${E(v === true ? 'Jah' : v)}</td></tr>`).join('');
    body(`<p><a href="#/portaal">← Tellimused</a></p><div class="phead"><h1>${E(o.nr)} · ${E(o.teenusNimi)} ${stB(o.staatus)}</h1></div>
      <div class="card"><table class="ptab"><tr><th>Klient</th><td>${E(o.klient)} <small>${E(o.klientEmail)}</small></td></tr><tr><th>Kontakt</th><td>${E(o.kontakt.nimi)}, ${E(o.kontakt.tel)}, ${E(o.kontakt.email)}</td></tr><tr><th>Asukoht</th><td>${E(o.asukoht)}</td></tr>${vrows}${o.kirjeldus ? `<tr><th>Lisainfo</th><td>${nl(o.kirjeldus)}</td></tr>` : ''}
        <tr><th>Soovitud aeg</th><td>${fmtD(o.soov.alates) || '–'} – ${fmtD(o.soov.kuni) || '–'}${o.soov.paindlik ? ' (paindlik)' : ''}</td></tr>${o.kordus && o.kordus.tyyp !== 'ei' ? `<tr><th>Kordus</th><td>${E(META.kordused[o.kordus.tyyp])} ${fmtD(o.kordus.algus)} – ${fmtD(o.kordus.lopp)}</td></tr>` : ''}<tr><th>Esitatud</th><td>${fmtT(o.loodud)}</td></tr></table>
        ${(o.fotod || []).length ? `<div class="pph">${o.fotod.map(f => `<a href="/api/portaal-admin/fail/${f.id}" target="_blank" rel="noopener"><img alt="Foto" src="/api/portaal-admin/fail/${f.id}"></a>`).join('')}</div>` : ''}</div>
      <form class="card" id="of"><h2>Staatus ja vastus kliendile</h2><div class="pgrid"><label>Staatus<select id="o_st">${Object.entries(META.staatused).map(([k, t]) => `<option value="${k}"${k === o.staatus ? ' selected' : ''}>${E(t)}</option>`).join('')}</select></label><label>Hinnang / hind (klient näeb)<input id="o_h" maxlength="200" value="${E(o.hinnang)}"></label></div>
        <label>Märkus kliendile (klient näeb)<textarea id="o_m" maxlength="1000">${E(o.rpeMarkus)}</textarea></label><label>Sõnum ajalukku (klient saab e-kirja)<input id="o_s" maxlength="500"></label><label>Sisemine märkus (klient ei näe)<textarea id="o_i" maxlength="2000">${E(o.sisemine)}</textarea></label>
        <button class="pri">Salvesta</button> <span class="muted">Staatuse või märkuse muutmisel saadetakse kliendile e-kiri (kui SMTP on seadistatud).</span></form>
      ${(o.kaigud || []).length ? `<div class="card"><h2>Käigud</h2><table class="ptab">${o.kaigud.map((k, i) => `<tr><td>${fmtD(k.kuup)}</td><td>${E(k.staatus)}</td><td><button data-k="${i}" data-s="tehtud">Tehtud</button> <button data-k="${i}" data-s="jaetud">Ära jäetud</button> <button data-k="${i}" data-s="ootel">Ootel</button></td></tr>`).join('')}</table></div>` : ''}
      <div class="card"><h2>Dokumendid</h2>${j.dokumendid.length ? j.dokumendid.map(d => `<p><a href="/api/portaal-admin/fail/${d.fail.id}">${E(d.nimi)}</a> · ${E(META.liigid[d.liik])} · ${E(d.staatus)}</p>`).join('') : '<p class="muted">Pole.</p>'}<p><a href="#/portaal/dokumendid">Lisa dokument →</a></p></div>
      <div class="card"><h2>Ajalugu</h2><ul>${(o.ajalugu || []).slice().reverse().map(h => `<li><b>${h.kes === 'rpe' ? 'RPE' : 'Klient'}</b> ${h.staatus ? E(META.staatused[h.staatus] || h.staatus) : ''} ${nl(h.markus)} <small>${fmtT(h.t)}</small></li>`).join('')}</ul></div>`);
    el('of').onsubmit = async e => { e.preventDefault(); try { await J('tellimused/' + id, { staatus: el('o_st').value, hinnang: el('o_h').value, rpeMarkus: el('o_m').value, sonum: el('o_s').value, sisemine: el('o_i').value }); X.toast('Salvestatud'); orderView(id); } catch (er) { X.toast(er.message); } };
    document.querySelectorAll('[data-k]').forEach(b => b.onclick = async () => { try { await J(`tellimused/${id}/kaik`, { i: +b.dataset.k, staatus: b.dataset.s, teavita: b.dataset.s !== 'ootel' }); orderView(id); } catch (er) { X.toast(er.message); } });
  }

  // ---- kliendid ----
  async function clientsView() {
    const j = await J('kliendid');
    body(`<div class="phead"><h1>Portaali kliendid</h1></div>
      <form class="card" id="cf"><h2>Lisa klient</h2><div class="pgrid"><label>Kontaktisik *<input id="c_n" required maxlength="80"></label><label>E-post *<input id="c_e" type="email" required></label><label>Ettevõte<input id="c_f" maxlength="100"></label><label>Telefon<input id="c_t" maxlength="40"></label></div>
        <label class="inline"><input type="checkbox" id="c_s" ${META && X.smtpOk ? 'checked' : 'disabled'}> Saada kutse e-kirjaga${X.smtpOk ? '' : ' (SMTP pole seadistatud – kopeeri link ise)'}</label><button class="pri">Loo konto</button><div id="c_out"></div></form>
      <div class="card">${j.kliendid.length ? `<table class="ptab"><tr><th>Klient</th><th>E-post</th><th>Tellimusi</th><th>Viimati sees</th><th></th></tr>${j.kliendid.map(c => `<tr><td><b>${E(c.firma || c.nimi)}</b><br><small>${E(c.firma ? c.nimi : '')} ${E(c.tel)}</small></td><td>${E(c.email)}</td><td><a href="#/portaal">${c.aktiivseid} / ${c.tellimusi}</a></td><td>${c.viimati ? fmtT(c.viimati) : c.paroolita ? 'parool määramata' : '–'}</td><td><button data-inv="${c.id}">Kutse / parooli link</button> <button data-tg="${c.id}" data-on="${c.aktiivne ? 1 : 0}">${c.aktiivne ? 'Lülita välja' : 'Lülita sisse'}</button></td></tr>`).join('')}</table>` : '<p class="muted">Kliente pole veel.</p>'}</div>`);
    el('cf').onsubmit = async e => { e.preventDefault(); try { const r = await J('kliendid', { nimi: el('c_n').value, email: el('c_e').value, firma: el('c_f').value, tel: el('c_t').value, saada: el('c_s').checked }); el('c_out').innerHTML = `<p>Konto loodud.${r.saadetud ? ' Kutse saadeti e-kirjaga.' : ''}${r.link ? ' Parooli määramise link (kehtib 7 päeva):' : ''}</p>${r.link ? `<div class="plink">${E(r.link)}</div>` : ''}`; X.toast('Klient loodud'); setTimeout(() => { const o = el('c_out').innerHTML; clientsView().then(() => { el('c_out').innerHTML = o; }); }, 50); } catch (er) { X.toast(er.message); } };
    document.querySelectorAll('[data-inv]').forEach(b => b.onclick = async () => { try { const r = await J(`kliendid/${b.dataset.inv}/kutse`, { saada: X.smtpOk && confirm('Saada link ka e-kirjaga?') }); prompt(r.saadetud ? 'Saadetud. Link:' : 'Kopeeri link ja saada kliendile:', r.link); } catch (er) { X.toast(er.message); } });
    document.querySelectorAll('[data-tg]').forEach(b => b.onclick = async () => { try { await J('kliendid/' + b.dataset.tg, { aktiivne: b.dataset.on !== '1' }); clientsView(); } catch (er) { X.toast(er.message); } });
  }

  // ---- dokumendid ----
  async function docsView() {
    const [j, k] = await Promise.all([J('dokumendid'), J('kliendid')]);
    body(`<div class="phead"><h1>Portaali dokumendid</h1></div>
      <form class="card" id="df"><h2>Lisa pakkumine, leping, akt või arve</h2><div class="pgrid"><label>Klient *<select id="d_k" required><option value="">– vali –</option>${k.kliendid.map(c => `<option value="${c.id}">${E(c.firma || c.nimi)} (${E(c.email)})</option>`).join('')}</select></label><label>Liik<select id="d_l">${Object.entries(META.liigid).map(([v, t]) => `<option value="${v}">${E(t)}</option>`).join('')}</select></label>
        <label>Tellimus (valikuline)<select id="d_o"><option value="">–</option></select></label><label>Nimi<input id="d_n" maxlength="120" placeholder="nt Pakkumine talihooldus 2026/27"></label><label>Summa<input id="d_s" maxlength="40" placeholder="nt 1 250 € + km"></label><label>Pakkumine kehtib kuni<input id="d_a" type="date"></label></div>
        <label>Fail * (PDF, Excel, Word, pilt; max 15 MB)<input type="file" id="d_f" required></label><label class="inline"><input type="checkbox" id="d_t" checked> Teavita klienti e-kirjaga</label><button class="pri">Lisa portaali</button></form>
      <div class="card">${j.dokumendid.length ? `<table class="ptab"><tr><th>Klient</th><th>Dokument</th><th>Liik</th><th>Staatus</th><th>Lisatud</th><th></th></tr>${j.dokumendid.map(d => `<tr><td>${E(d.klient)}</td><td><a href="/api/portaal-admin/fail/${d.fail.id}">${E(d.nimi)}</a>${d.summa ? `<br><small>${E(d.summa)}</small>` : ''}</td><td>${E(META.liigid[d.liik])}</td><td>${d.liik === 'pakkumine' ? ({ ootab: 'Ootab vastust', kinnitatud: 'Kinnitatud', tagasi: 'Tagasi lükatud' }[d.staatus] || '') + (d.vastus && d.vastus.markus ? `<br><small>${E(d.vastus.markus)}</small>` : '') : ''}</td><td>${fmtD(d.loodud)}</td><td><button data-del="${d.id}">Kustuta</button></td></tr>`).join('')}</table>` : '<p class="muted">Dokumente pole.</p>'}</div>`);
    el('d_k').onchange = async () => { const sel = el('d_o'); sel.innerHTML = '<option value="">–</option>'; if (!el('d_k').value) return; try { const r = await J('tellimused?klient=' + el('d_k').value); sel.innerHTML += r.tellimused.map(o => `<option value="${o.id}">${E(o.nr)} ${E(o.teenusNimi)}</option>`).join(''); } catch (e) { /* */ } };
    el('df').onsubmit = async e => { e.preventDefault(); const f = el('d_f').files[0]; if (!f) return; try { const fail = await readFile(f); await J('dokumendid', { kliendiId: el('d_k').value, liik: el('d_l').value, tellimusId: el('d_o').value, nimi: el('d_n').value, summa: el('d_s').value, aegub: el('d_a').value, teavita: el('d_t').checked, fail }); X.toast('Dokument lisatud'); docsView(); } catch (er) { X.toast(er.message); } };
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Kustutad dokumendi? Klient ei näe seda enam.')) return; try { await J('dokumendid/' + b.dataset.del, {}, 'DELETE'); docsView(); } catch (er) { X.toast(er.message); } });
  }

  // ---- seaded ----
  async function settingsView() {
    const j = await J('seaded'); const s = j.seaded;
    body(`<div class="phead"><h1>Portaali seaded</h1></div><form class="card" id="sf">
      <label class="inline"><input type="checkbox" id="s_on" ${s.sees ? 'checked' : ''}> Portaal on avatud (väljalülitamisel ei pääse kliendid sisse)</label>
      <label>Uute tellimuste teavituste e-posti aadress(id), komadega<input id="s_t" value="${E(s.teavita)}" placeholder="info@rpehaldus.ee"></label>
      <label class="inline"><input type="checkbox" id="s_k" ${s.teavitaKlienti ? 'checked' : ''}> Saada kliendile e-kiri staatuse ja märkuste muutumisel</label>
      <label>Portaali avalik aadress (linkide jaoks e-kirjades)<input id="s_u" value="${E(s.url)}" placeholder="https://portaal.rpehaldus.ee"></label>
      <label>Ainult portaali port (soovitatav, kui avad portaali internetti; 0 = välja)<input id="s_p" type="number" min="0" max="65535" value="${s.port || 0}"></label>
      <label>Tervitustekst kliendile<input id="s_w" maxlength="400" value="${E(s.tervitus)}"></label>
      <button class="pri">Salvesta</button></form>
      <div class="card"><h2>Kliendi aadress</h2><p>Praegune portaali aadress: <span class="plink">${E(j.aadress || '–')}</span></p><p class="muted">E-kirjad ${j.smtp ? 'on seadistatud' : 'POLE seadistatud (Seaded → E-post) – teavitused ei lähe teele'}. Porti muutes taaskäivita rakendus. Internetti ava ainult portaali port (pöördproksi või pordisuunamisega), mitte sisemist rakendust.</p></div>`);
    el('sf').onsubmit = async e => { e.preventDefault(); try { await J('seaded', { sees: el('s_on').checked, teavita: el('s_t').value, teavitaKlienti: el('s_k').checked, url: el('s_u').value, port: +el('s_p').value || 0, tervitus: el('s_w').value }); X.toast('Salvestatud'); } catch (er) { X.toast(er.message); } };
  }
  root.RPEPortaal = { view };
})(window);
