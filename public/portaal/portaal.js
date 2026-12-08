'use strict';
// Kliendiportaal (RPE Haldus): sisselogimine, teenuse tellimine, tellimused ja staatus, korduvad tellimused, dokumendid.
(() => {
  const $app = document.getElementById('app');
  const S = { klient: null, teenused: [], staatused: {}, kordused: {}, liigid: {}, firma: '', tervitus: '', smtp: false };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = s => esc(s).replace(/\n/g, '<br>');
  const fmtD = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
  const fmtT = s => { const d = new Date(s); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const $ = (sel, root = document) => root.querySelector(sel);
  let toastT; const toast = m => { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); };

  async function api(path, body, method) {
    const r = await fetch('../api/portaal/' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    let j = {}; try { j = await r.json(); } catch (e) { /* */ }
    if (!r.ok) { const e = new Error(j.error || `Viga ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  const stBadge = k => `<span class="st ${esc(k)}">${esc(S.staatused[k] || k)}</span>`;
  async function load() { const j = await api('mina'); Object.assign(S, { klient: j.klient, teenused: j.teenused || [], staatused: j.staatused, kordused: j.kordused, liigid: j.liigid, firma: j.firma, tervitus: j.tervitus, smtp: j.smtp }); document.title = `Kliendiportaal – ${S.firma}`; }

  function shell(active, inner) {
    const nav = [['#/', 'Tellimused', 'tell'], ['#/dokumendid', 'Dokumendid', 'dok'], ['#/profiil', 'Profiil', 'prof']].map(([h, t, k]) => `<a href="${h}" class="${active === k ? 'on' : ''}">${t}</a>`).join('');
    $app.innerHTML = `<header class="top"><div class="in"><div class="brand"><b>${esc(S.firma)}</b> kliendiportaal</div><nav class="m"><a href="#/telli" class="cta ${active === 'telli' ? 'on' : ''}">+ Telli teenus</a>${nav}<button class="lnk" id="out">Logi välja</button></div></div></header><main>${inner}</main>`;
    $('#out').onclick = async () => { try { await api('logout', {}); } catch (e) { /* */ } S.klient = null; location.hash = '#/'; route(); };
  }

  // ---------- sisselogimine / parooli taastamine ----------
  function viewLogin(msg) {
    $app.innerHTML = `<div class="login"><div class="card"><h1>${esc(S.firma || 'Kliendiportaal')}</h1><p class="mut" style="text-align:center">Kliendiportaal – telli teenuseid ja jälgi oma tellimusi</p>
      <form id="f"><label>E-post</label><input type="email" id="em" autocomplete="username" required><label>Parool</label><input type="password" id="pw" autocomplete="current-password" required>
      <div class="err" id="er">${esc(msg || '')}</div><button class="pri" style="width:100%;margin-top:6px">Logi sisse</button></form>
      <p style="text-align:center;margin-top:14px"><a href="#/unustasin">Unustasin parooli</a></p>
      <p class="mut" style="text-align:center">Konto loob ${esc(S.firma || 'RPE')}. Kui sul veel ligipääsu pole, võta meiega ühendust.</p></div></div>`;
    $('#f').onsubmit = async e => { e.preventDefault(); const b = $('#f button'); b.disabled = true; try { await api('login', { email: $('#em').value, password: $('#pw').value }); await load(); location.hash = '#/'; route(); } catch (er) { $('#er').textContent = er.message; b.disabled = false; } };
  }
  function viewForgot() {
    $app.innerHTML = `<div class="login"><div class="card"><h1>Parooli taastamine</h1><form id="f"><label>E-post</label><input type="email" id="em" required><div class="err" id="er"></div><button class="pri" style="width:100%">Saada taastamise link</button></form><p style="text-align:center;margin-top:14px"><a href="#/">Tagasi</a></p></div></div>`;
    $('#f').onsubmit = async e => { e.preventDefault(); try { const j = await api('unustasin', { email: $('#em').value }); $('#f').innerHTML = `<div class="note ok">${esc(j.teade)}</div>`; } catch (er) { $('#er').textContent = er.message; } };
  }
  function viewReset(tok) {
    $app.innerHTML = `<div class="login"><div class="card"><h1>Määra parool</h1><form id="f"><label>Uus parool (vähemalt 8 märki)</label><input type="password" id="p1" autocomplete="new-password" minlength="8" required><label>Korda parooli</label><input type="password" id="p2" autocomplete="new-password" required><div class="err" id="er"></div><button class="pri" style="width:100%">Salvesta ja logi sisse</button></form></div></div>`;
    $('#f').onsubmit = async e => { e.preventDefault(); if ($('#p1').value !== $('#p2').value) { $('#er').textContent = 'Paroolid ei ühti'; return; } try { await api('taasta', { token: tok, password: $('#p1').value }); await load(); location.hash = '#/'; route(); } catch (er) { $('#er').textContent = er.message; } };
  }

  // ---------- tellimused ----------
  let ordTab = 'aktiivsed';
  async function viewOrders() {
    const j = await api('tellimused'); const all = j.tellimused;
    const act = all.filter(o => ['uus', 'kinnitatud', 'toos'].includes(o.staatus)); const list = ordTab === 'aktiivsed' ? act : all;
    shell('tell', `<h1>Minu tellimused</h1>${S.tervitus ? `<div class="note">${esc(S.tervitus)}</div>` : ''}<div class="tabs"><button class="${ordTab === 'aktiivsed' ? 'on' : ''}" data-t="aktiivsed">Aktiivsed (${act.length})</button><button class="${ordTab === 'koik' ? 'on' : ''}" data-t="koik">Kõik (${all.length})</button></div>
      ${list.length ? list.map(o => `<a class="card ord" href="#/tellimus/${o.id}"><div class="row sp"><b>${esc(o.teenusNimi)}</b>${stBadge(o.staatus)}</div><div class="mut">${esc(o.nr)} · ${esc(o.asukoht)}${o.kordus && o.kordus.tyyp !== 'ei' ? ' · ' + esc(S.kordused[o.kordus.tyyp]) : ''}</div><div class="mut">Esitatud ${fmtT(o.loodud)}</div></a>`).join('') : `<div class="card"><p>${all.length ? 'Aktiivseid tellimusi pole.' : 'Sul pole veel tellimusi.'}</p><a class="btn pri" href="#/telli">Telli esimene teenus</a></div>`}`);
    document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => { ordTab = b.dataset.t; viewOrders(); });
  }

  // ---------- tellimisvorm ----------
  function viewCatalog() {
    shell('telli', `<h1>Vali teenus</h1><div class="grid">${S.teenused.map(t => `<button class="svc" data-id="${esc(t.id)}"><b>${esc(t.nimi)}</b><span>${esc(t.kirjeldus || '')}</span></button>`).join('')}</div>`);
    document.querySelectorAll('.svc').forEach(b => b.onclick = () => { location.hash = '#/telli/' + b.dataset.id; });
  }
  const fieldHtml = (f, v) => {
    const id = 'v_' + f.k, val = v === undefined ? '' : v;
    if (f.tyyp === 'valik') return `<label for="${id}">${esc(f.t)}</label><select id="${id}"><option value="">– vali –</option>${f.valikud.map(o => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (f.tyyp === 'jah') return `<label class="ck"><input type="checkbox" id="${id}"${val === true || val === 'jah' ? ' checked' : ''}> ${esc(f.t)}</label>`;
    if (f.tyyp === 'arv') return `<label for="${id}">${esc(f.t)}${f.uhik ? ' (' + esc(f.uhik) + ')' : ''}</label><input type="number" id="${id}" inputmode="decimal" step="any" min="${f.min ?? 0}"${f.max ? ` max="${f.max}"` : ''} value="${esc(val)}">`;
    if (f.tyyp === 'kuupaev') return `<label for="${id}">${esc(f.t)}</label><input type="date" id="${id}" value="${esc(val)}">`;
    return `<label for="${id}">${esc(f.t)}</label><input type="text" id="${id}" maxlength="200" value="${esc(val)}">`;
  };
  async function viewOrderForm(tid, prefillId) {
    const t = S.teenused.find(x => x.id === tid); if (!t) return viewCatalog();
    let pre = null; if (prefillId) { try { pre = (await api('tellimused/' + prefillId)).tellimus; if (pre.teenus !== tid) pre = null; } catch (e) { pre = null; } }
    const k = S.klient, pv = pre ? pre.valjad || {} : {};
    shell('telli', `<p><a href="#/telli">← Kõik teenused</a></p><h1>${esc(t.nimi)}</h1><p class="mut">${esc(t.kirjeldus || '')}</p>${pre ? `<div class="note">Andmed on eelmisest tellimusest ${esc(pre.nr)} – kontrolli ja täpsusta.</div>` : ''}
      <form id="f" class="card">
      <label for="asu">Töö asukoht *</label><input id="asu" maxlength="200" required placeholder="Aadress või kirjeldus" value="${esc(pre ? pre.asukoht : '')}">
      ${(t.valjad || []).map(f => fieldHtml(f, pv[f.k])).join('')}
      <label for="kir">Lisainfo${t.id === 'muu' ? ' *' : ''}</label><textarea id="kir" maxlength="3000" placeholder="Mida täpselt vaja, juurdepääs, eripärad…">${esc(pre ? pre.kirjeldus : '')}</textarea>
      <div class="two"><div><label for="al">Soovin alustada alates</label><input type="date" id="al" min="${today()}"></div><div><label for="ku">Hiljemalt</label><input type="date" id="ku" min="${today()}"></div></div>
      <label class="ck"><input type="checkbox" id="pai"> Aeg on paindlik</label>
      ${t.kordus ? `<h3>Ühekordne või korduv?</h3><label for="kor">Tellimuse liik</label><select id="kor">${Object.entries(S.kordused).map(([x, n]) => `<option value="${esc(x)}"${x === ((pre && pre.kordus && pre.kordus.tyyp) || 'ei') ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>
        <div id="korx" style="display:none" class="two"><div><label for="ka">Perioodi algus</label><input type="date" id="ka" min="${today()}"></div><div><label for="kl">Perioodi lõpp</label><input type="date" id="kl" min="${today()}"></div></div>` : ''}
      <h3>Fotod (valikuline)</h3><input type="file" id="fo" accept="image/*" multiple><div class="mut">Kuni 8 pilti – aitab meil töö mahtu hinnata.</div><div class="photos" id="prev"></div>
      <h3>Kontakt</h3><div class="two"><div><label for="kn">Kontaktisik</label><input id="kn" maxlength="80" value="${esc(k.nimi)}"></div><div><label for="kt">Telefon *</label><input id="kt" type="tel" maxlength="40" required value="${esc(k.tel)}"></div></div>
      <div class="err" id="er"></div><button class="pri" id="sub">Saada tellimus</button></form>`);
    const korEl = $('#kor'); const upd = () => { if (!korEl) return; $('#korx').style.display = ['ei', 'ajutine'].includes(korEl.value) ? 'none' : 'grid'; }; if (korEl) { korEl.onchange = upd; upd(); }
    const files = [];
    $('#fo').onchange = async e => {
      for (const f of [...e.target.files]) { if (files.length >= 8) break; try { files.push(await prepImage(f)); } catch (er) { toast(er.message); } }
      e.target.value = ''; $('#prev').innerHTML = files.map(f => `<img alt="" src="${f.url}">`).join('');
    };
    $('#f').onsubmit = async e => {
      e.preventDefault(); const er = $('#er'); er.textContent = '';
      const valjad = {}; for (const f of t.valjad || []) { const el = $('#v_' + f.k); valjad[f.k] = f.tyyp === 'jah' ? el.checked : el.value; }
      const body = { teenus: t.id, asukoht: $('#asu').value, kirjeldus: $('#kir').value, valjad, soov: { alates: $('#al').value, kuni: $('#ku').value, paindlik: $('#pai').checked }, kontakt: { nimi: $('#kn').value, tel: $('#kt').value }, fotod: files.map(f => ({ name: f.name, data: f.data })), korratud: prefillId || '' };
      if (korEl && korEl.value !== 'ei') body.kordus = { tyyp: korEl.value, algus: $('#ka') ? $('#ka').value : '', lopp: $('#kl') ? $('#kl').value : '' };
      const b = $('#sub'); b.disabled = true; b.textContent = 'Saadan…';
      try { const j = await api('tellimused', body); toast('Tellimus esitatud: ' + j.tellimus.nr); location.hash = '#/tellimus/' + j.tellimus.id; }
      catch (ex) { er.textContent = ex.message; b.disabled = false; b.textContent = 'Saada tellimus'; }
    };
  }
  // pilt → JPEG (max 1600 px), et üleslaadimine oleks väike; HEIC jms, mida brauser ei loe, saadetakse sellisena
  function prepImage(f) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(f); const img = new Image();
      img.onload = () => {
        const sc = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); const d = c.toDataURL('image/jpeg', 0.82);
        res({ name: (f.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg', data: d.split(',')[1], url: d });
      };
      img.onerror = () => { const r = new FileReader(); r.onload = () => { if (f.size > 6e6) return rej(new Error('Pilt on liiga suur')); res({ name: f.name, data: String(r.result).split(',')[1], url: '' }); }; r.onerror = () => rej(new Error('Faili ei saa lugeda')); r.readAsDataURL(f); };
      img.src = url;
    });
  }

  // ---------- tellimuse vaade ----------
  async function viewOrder(id) {
    const j = await api('tellimused/' + id); const o = j.tellimus, docs = j.dokumendid || [];
    const t = S.teenused.find(x => x.id === o.teenus) || { valjad: [] }; const labels = {}; (t.valjad || []).forEach(f => { labels[f.k] = f; });
    const vrows = Object.entries(o.valjad || {}).filter(([, v]) => v !== '' && v !== false && v != null).map(([k, v]) => { const f = labels[k]; return `<tr><th>${esc(f ? f.t : k)}</th><td>${esc(v === true ? 'Jah' : v)}${f && f.uhik && v !== true ? ' ' + esc(f.uhik) : ''}</td></tr>`; }).join('');
    const canCancel = ['uus', 'kinnitatud'].includes(o.staatus) && !(o.kaigud || []).some(k => k.staatus === 'tehtud');
    shell('tell', `<p><a href="#/">← Tellimused</a></p><div class="row sp"><h1>${esc(o.teenusNimi)} <small class="mut">${esc(o.nr)}</small></h1>${stBadge(o.staatus)}</div>
      ${o.rpeMarkus ? `<div class="note"><b>Meie märkus:</b> ${nl(o.rpeMarkus)}</div>` : ''}${o.hinnang ? `<div class="note ok"><b>Hinnang:</b> ${esc(o.hinnang)}</div>` : ''}
      <div class="card"><table class="kv"><tr><th>Asukoht</th><td>${esc(o.asukoht)}</td></tr>${vrows}${o.kirjeldus ? `<tr><th>Lisainfo</th><td>${nl(o.kirjeldus)}</td></tr>` : ''}
        <tr><th>Soovitud aeg</th><td>${o.soov && (o.soov.alates || o.soov.kuni) ? `${fmtD(o.soov.alates) || '…'} – ${fmtD(o.soov.kuni) || '…'}${o.soov.paindlik ? ' (paindlik)' : ''}` : 'Määramata'}</td></tr>
        ${o.kordus && o.kordus.tyyp !== 'ei' ? `<tr><th>Kordus</th><td>${esc(S.kordused[o.kordus.tyyp])}${o.kordus.algus ? `, ${fmtD(o.kordus.algus)} – ${fmtD(o.kordus.lopp)}` : ''}</td></tr>` : ''}
        <tr><th>Kontakt</th><td>${esc(o.kontakt.nimi)}, ${esc(o.kontakt.tel)}</td></tr></table>
        ${(o.fotod || []).length ? `<div class="photos" style="margin-top:10px">${o.fotod.map(f => `<a href="../api/portaal/fail/${f.id}" target="_blank" rel="noopener"><img alt="Foto" loading="lazy" src="../api/portaal/fail/${f.id}"></a>`).join('')}</div>` : ''}</div>
      ${(o.kaigud || []).length ? `<div class="card"><h3>Käigud</h3>${o.kaigud.map(k => `<div class="visit"><b>${fmtD(k.kuup)}</b>${stBadge(k.staatus === 'tehtud' ? 'tehtud' : k.staatus === 'jaetud' ? 'tagasi' : 'uus').replace(/>[^<]*</, `>${{ ootel: 'Ootel', tehtud: 'Tehtud', jaetud: 'Ära jäetud' }[k.staatus] || esc(k.staatus)}<`)}<span class="mut">${esc(k.markus || '')}</span></div>`).join('')}</div>` : ''}
      ${docs.length ? `<div class="card"><h3>Dokumendid</h3>${docs.map(docRow).join('')}</div>` : ''}
      <div class="card"><h3>Ajalugu ja sõnumid</h3><ul class="tl">${(o.ajalugu || []).slice().reverse().map(h => `<li class="${h.kes === 'rpe' ? 'rpe' : ''}"><b>${h.kes === 'rpe' ? esc(S.firma) : 'Mina'}</b>${h.staatus ? ' · ' + esc(S.staatused[h.staatus] || h.staatus) : ''}${h.markus ? `<div>${nl(h.markus)}</div>` : ''}<small>${fmtT(h.t)}</small></li>`).join('')}</ul>
        <form id="msg"><label for="sm">Kirjuta meile</label><textarea id="sm" maxlength="1000" style="min-height:64px"></textarea><div class="err" id="er"></div><button>Saada sõnum</button></form></div>
      <div class="row"><a class="btn" href="#/telli/${esc(o.teenus)}/${o.id}">Korda tellimust</a>${canCancel ? '<button class="dng" id="cx">Tühista tellimus</button>' : ''}</div>`);
    $('#msg').onsubmit = async e => { e.preventDefault(); try { await api(`tellimused/${id}/sonum`, { markus: $('#sm').value }); toast('Sõnum saadetud'); viewOrder(id); } catch (er) { $('#er').textContent = er.message; } };
    if ($('#cx')) $('#cx').onclick = async () => { if (!confirm('Kas tühistad selle tellimuse?')) return; try { await api(`tellimused/${id}/tuhista`, {}); toast('Tellimus tühistatud'); viewOrder(id); } catch (er) { toast(er.message); } };
    bindDocs(() => viewOrder(id));
  }

  // ---------- dokumendid ----------
  function docRow(d) {
    const stTxt = d.liik === 'pakkumine' ? ({ ootab: 'Ootab vastust', kinnitatud: 'Kinnitatud', tagasi: 'Tagasi lükatud' }[d.staatus] || '') : '';
    const expired = d.liik === 'pakkumine' && d.staatus === 'ootab' && d.aegub && d.aegub < today();
    return `<div class="visit" style="flex-wrap:wrap"><div style="flex:1;min-width:200px"><b>${esc(d.nimi)}</b><div class="mut">${esc(S.liigid[d.liik] || d.liik)}${d.summa ? ' · ' + esc(d.summa) : ''} · ${fmtD(d.loodud)}${d.aegub ? ' · kehtib kuni ' + fmtD(d.aegub) : ''}${stTxt ? ' · ' + esc(stTxt) : ''}${expired ? ' (aegunud)' : ''}</div></div>
      <a class="btn" href="../api/portaal/fail/${esc(d.fail.id)}">Laadi alla</a>
      ${d.liik === 'pakkumine' && d.staatus === 'ootab' && !expired ? `<button class="pri" data-ans="kinnita" data-d="${esc(d.id)}">Kinnita</button><button data-ans="keeldu" data-d="${esc(d.id)}">Keeldu</button>` : ''}</div>`;
  }
  function bindDocs(done) {
    document.querySelectorAll('[data-ans]').forEach(b => b.onclick = async () => {
      const kin = b.dataset.ans === 'kinnita'; let markus = '';
      if (!kin) { markus = prompt('Põhjus (valikuline):') ?? null; if (markus === null) return; } else if (!confirm('Kinnitad pakkumise?')) return;
      try { await api(`dokumendid/${b.dataset.d}/vasta`, { otsus: b.dataset.ans, markus }); toast(kin ? 'Pakkumine kinnitatud' : 'Vastus saadetud'); done(); } catch (er) { toast(er.message); }
    });
  }
  async function viewDocs() {
    const j = await api('dokumendid');
    shell('dok', `<h1>Dokumendid</h1><div class="card">${j.dokumendid.length ? j.dokumendid.map(docRow).join('') : '<p class="mut">Dokumente pole veel. Siia ilmuvad pakkumised, lepingud, aktid ja arved.</p>'}</div>`);
    bindDocs(viewDocs);
  }

  // ---------- profiil ----------
  function viewProfile() {
    const k = S.klient;
    shell('prof', `<h1>Profiil</h1><form id="pf" class="card"><div class="two"><div><label>Kontaktisik</label><input id="n" maxlength="80" value="${esc(k.nimi)}"></div><div><label>Ettevõte</label><input id="f" maxlength="100" value="${esc(k.firma)}"></div><div><label>Telefon</label><input id="t" type="tel" maxlength="40" value="${esc(k.tel)}"></div><div><label>Aadress</label><input id="a" maxlength="200" value="${esc(k.aadress)}"></div></div><p class="mut">E-post: ${esc(k.email)} (muutmiseks võta meiega ühendust)</p><div class="err" id="er"></div><button class="pri">Salvesta</button></form>
      <form id="pw" class="card"><h3>Vaheta parool</h3><div class="two"><div><label>Praegune parool</label><input type="password" id="o" autocomplete="current-password"></div><div><label>Uus parool (min 8 märki)</label><input type="password" id="u" autocomplete="new-password" minlength="8"></div></div><div class="err" id="er2"></div><button>Vaheta parool</button></form>`);
    $('#pf').onsubmit = async e => { e.preventDefault(); try { const j = await api('profiil', { nimi: $('#n').value, firma: $('#f').value, tel: $('#t').value, aadress: $('#a').value }); S.klient = j.klient; toast('Salvestatud'); } catch (er) { $('#er').textContent = er.message; } };
    $('#pw').onsubmit = async e => { e.preventDefault(); try { await api('parool', { vana: $('#o').value, uus: $('#u').value }); toast('Parool vahetatud'); $('#o').value = $('#u').value = ''; $('#er2').textContent = ''; } catch (er) { $('#er2').textContent = er.message; } };
  }

  // ---------- marsruutimine ----------
  async function route() {
    const h = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    try {
      if (h[0] === 'taasta' && h[1]) return viewReset(h[1]);
      if (h[0] === 'unustasin') return viewForgot();
      if (!S.klient) { try { await load(); } catch (e) { return $app.innerHTML = `<div class="login"><div class="card"><h1>Portaal pole saadaval</h1><p>${esc(e.message)}</p></div></div>`; } }
      if (!S.klient) return viewLogin();
      window.scrollTo(0, 0);
      if (h[0] === 'telli') return h[1] ? await viewOrderForm(h[1], h[2]) : viewCatalog();
      if (h[0] === 'tellimus' && h[1]) return await viewOrder(h[1]);
      if (h[0] === 'dokumendid') return await viewDocs();
      if (h[0] === 'profiil') return viewProfile();
      return await viewOrders();
    } catch (e) {
      if (e.status === 401) { S.klient = null; return viewLogin('Sessioon aegus – logi uuesti sisse.'); }
      toast(e.message);
    }
  }
  window.addEventListener('hashchange', route);
  route();
})();
