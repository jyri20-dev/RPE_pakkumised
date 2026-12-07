// „Uus päringust“: päringu valimine otse Outlooki (Microsoft 365) postkastist.
// Esimesel korral logib kasutaja oma Microsofti kontoga sisse (kood + microsoft.com/devicelogin),
// siis näeb kaustu ja kirju, valib kirja → tekst ja manused lähevad päringu vormi nagu .eml-failist.
(function (root) {
  'use strict';
  let X = null, ST = null, POLL = null, LIST = [], FOLDERS = null, busy = false;
  const E = s => X.esc(s);
  const el = id => document.getElementById(id);
  const fmt = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const t = new Date(); const same = d.toDateString() === t.toDateString();
    return same ? d.toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }) : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}${d.getFullYear() !== t.getFullYear() ? '.' + d.getFullYear() : ''} ${d.toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' })}`; };
  const isAdmin = () => X.me && X.me.roll === 'admin';

  function importInit(ctx) {
    X = ctx; clearInterval(POLL); POLL = null; LIST = []; FOLDERS = null;
    const head = document.querySelector('.request-import .phead'); const src = document.querySelector('.request-source');
    if (!head || !src) return;
    head.querySelector('h1').insertAdjacentHTML('afterend', '<button type="button" class="pri" id="ol_open" aria-expanded="false" aria-controls="ol_box">Võta Outlookist</button>');
    src.insertAdjacentHTML('beforebegin', '<section class="card olbox" id="ol_box" hidden aria-labelledby="ol_h"><div class="row olhead"><h2 id="ol_h" class="sp">Vali päring Outlookist</h2><button type="button" class="link2" id="ol_close">Sulge</button></div><div id="ol_body"></div></section>');
    el('ol_open').onclick = () => toggle(true);
    el('ol_close').onclick = () => toggle(false);
    el('ol_box').addEventListener('click', onClick);
    el('ol_box').addEventListener('submit', onSubmit);
    el('ol_box').addEventListener('change', e => { if (e.target.id === 'ol_kaust') loadList(); });
  }
  function toggle(open) {
    const box = el('ol_box'); if (!box) return;
    box.hidden = !open; el('ol_open').setAttribute('aria-expanded', String(open));
    if (!open) { clearInterval(POLL); POLL = null; return; }
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    refresh();
  }
  async function refresh() {
    try { ST = await X.api('outlook'); } catch (e) { body(`<p class="err">${E(e.message)}</p>`); return; }
    if (!ST.seadistatud) return renderSetup();
    if (!ST.uhendatud) return renderConnect();
    renderMail();
  }
  const body = h => { el('ol_body').innerHTML = h; };

  // ---- 1. Admin: Microsoft 365 rakenduse andmed ----
  function renderSetup() {
    if (!isAdmin()) { body('<p>Outlooki ühendus pole veel seadistatud. Palu adminil see üks kord seadistada (Uus päringust → Võta Outlookist).</p><p class="hint">Seni saad kirja Outlookist kleepida (Ctrl+A, Ctrl+C) või salvestada .eml-failina ja lohistada allolevasse kasti.</p>'); return; }
    body(`<p>Ühenduse jaoks registreerib Microsoft 365 admin <b>ühe korra</b> rakenduse (5 minutit). Iga kasutaja logib hiljem oma kontoga sisse ja näeb ainult oma postkasti. Rakendus ainult loeb kirju – midagi ei saadeta, muudeta ega kustutata.</p>
      <details class="upload-guide" open><summary>Kuidas rakendus registreerida</summary><ol class="steps">
        <li>Ava <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noopener">entra.microsoft.com → App registrations</a> ja vali <b>New registration</b>.</li>
        <li>Nimi: <b>RPE Pakkumised</b>. Supported account types: <b>Accounts in this organizational directory only</b>. Redirect URI jäta tühjaks → <b>Register</b>.</li>
        <li>Kopeeri lehelt <b>Application (client) ID</b> ja <b>Directory (tenant) ID</b> allolevatesse väljadesse.</li>
        <li><b>Authentication</b> → <b>Advanced settings</b> → <b>Allow public client flows: Yes</b> → Save.</li>
        <li><b>API permissions</b> → Add a permission → Microsoft Graph → Delegated → <b>Mail.Read</b> (User.Read on juba olemas) → <b>Grant admin consent for …</b>.</li>
      </ol><p class="hint">Kliendi saladust (client secret) pole vaja. NAS vajab väljuvat ühendust aadressidele login.microsoftonline.com ja graph.microsoft.com.</p></details>
      <form id="ol_cfg" class="g" style="margin-top:12px">
        <label>Application (client) ID<input name="clientId" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value="${E(ST.clientId || '')}" autocomplete="off" spellcheck="false"></label>
        <label>Directory (tenant) ID<input name="tenant" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx või rpe.ee" value="${E(ST.tenant && ST.tenant !== 'organizations' ? ST.tenant : '')}" autocomplete="off" spellcheck="false"></label>
        <div class="row" style="grid-column:1/-1"><button class="pri" type="submit">Salvesta ja ühenda</button><span class="saved" id="ol_cfg_st" role="status"></span></div>
      </form>`);
  }
  // ---- 2. Sisselogimine koodiga ----
  function renderConnect(msg) {
    body(`${msg ? `<p class="err" role="alert">${E(msg)}</p>` : ''}<p>Logi sisse oma Microsofti (Outlooki) kontoga. Seda on vaja teha ainult esimesel korral – hiljem näed oma kirju kohe.</p>
      <div class="row"><button type="button" class="pri" data-ol="login">Logi Microsoftiga sisse</button>${isAdmin() ? '<button type="button" class="link2" data-ol="setup">Muuda ühenduse seadeid</button>' : ''}</div>`);
  }
  async function startLogin() {
    let r; try { r = await X.api('outlook/uhenda', { method: 'POST' }); } catch (e) { renderConnect(e.message); return; }
    body(`<div class="olcode"><p>1. Ava <a href="${E(r.aadress)}" target="_blank" rel="noopener"><b>${E(r.aadress.replace(/^https?:\/\//, ''))}</b></a> (uus aken)</p>
      <p>2. Sisesta kood</p><div class="row"><output class="olcodev" id="ol_code">${E(r.kood)}</output><button type="button" data-ol="copy">Kopeeri kood</button></div>
      <p>3. Logi sisse oma tööaadressiga ja kinnita.</p>
      <p class="hint" id="ol_wait" role="status"><span class="spin" aria-hidden="true"></span> Ootan sisselogimist… (kood kehtib ${Math.round(r.aegub / 60)} minutit)</p>
      <button type="button" class="link2" data-ol="cancel">Katkesta</button></div>`);
    try { window.open(r.aadress, '_blank', 'noopener'); } catch (e) { /* hüpikaken keelatud – link on olemas */ }
    clearInterval(POLL);
    const until = Date.now() + r.aegub * 1000;
    POLL = setInterval(async () => {
      if (!el('ol_wait')) { clearInterval(POLL); return; }
      if (Date.now() > until) { clearInterval(POLL); renderConnect('Kood aegus. Proovi uuesti.'); return; }
      let s; try { s = await X.api('outlook/uhenda'); } catch (e) { clearInterval(POLL); renderConnect(e.message); return; }
      if (s.olek === 'valmis') { clearInterval(POLL); X.toast('Outlook ühendatud' + (s.konto && s.konto.email ? ': ' + s.konto.email : '') + '.'); refresh(); }
      else if (s.olek === 'aegus') { clearInterval(POLL); renderConnect('Kood aegus. Proovi uuesti.'); }
      else if (s.olek === 'keeldus') { clearInterval(POLL); renderConnect('Sisselogimine katkestati.'); }
      else if (s.olek === 'puudub') { clearInterval(POLL); renderConnect(); }
    }, Math.max(2, r.intervall) * 1000);
  }
  // ---- 3. Kaustad ja kirjad ----
  function renderMail() {
    const k = ST.konto || {};
    body(`<div class="row olacc"><span class="hint" style="margin:0">Postkast: <b>${E(k.nimi || '')}</b> ${E(k.email || '')}</span><span class="sp"></span><button type="button" class="link2" data-ol="logout">Katkesta ühendus</button></div>
      <form class="row olsearch" id="ol_q" role="search"><label class="olk">Kaust<select id="ol_kaust"><option value="inbox">Postkast</option></select></label>
        <label class="olq">Otsi<input type="search" id="ol_otsi" placeholder="saatja, teema või sõna kirjast" autocomplete="off"></label><button type="submit">Otsi</button><button type="button" data-ol="reload" title="Laadi uuesti" aria-label="Laadi kirjad uuesti">↻</button></form>
      <div id="ol_list" class="ollist" aria-live="polite"><p class="hint"><span class="spin" aria-hidden="true"></span> Laadin kirju…</p></div>`);
    loadFolders(); loadList();
  }
  async function loadFolders() {
    try {
      if (!FOLDERS) FOLDERS = await X.api('outlook/kaustad');
      const sel = el('ol_kaust'); if (!sel) return;
      const cur = sel.value;
      sel.innerHTML = '<option value="inbox">Postkast</option>' + FOLDERS.filter(f => !f.postkast).map(f => `<option value="${E(f.id)}">${E(f.nimi)}${f.arv ? ` (${f.arv})` : ''}</option>`).join('');
      sel.value = cur;
    } catch (e) { /* kaustad pole hädavajalikud */ }
  }
  async function loadList() {
    const box = el('ol_list'); if (!box) return;
    const kaust = el('ol_kaust').value, otsi = el('ol_otsi').value.trim();
    box.innerHTML = '<p class="hint"><span class="spin" aria-hidden="true"></span> Laadin kirju…</p>';
    try { LIST = await X.api(`outlook/kirjad?kaust=${encodeURIComponent(kaust)}&otsi=${encodeURIComponent(otsi)}`); }
    catch (e) { if (e.data && e.data.kind === 'notconnected') { ST.uhendatud = false; renderConnect(e.message); return; } box.innerHTML = `<p class="err">${E(e.message)}</p>`; return; }
    if (!LIST.length) { box.innerHTML = `<p class="hint">${otsi ? 'Otsingule vastavaid kirju ei leitud.' : 'Selles kaustas pole kirju.'}</p>`; return; }
    box.innerHTML = '<ul class="olmsgs">' + LIST.map((m, i) => `<li><button type="button" class="olmsg${m.loetud ? '' : ' unread'}" data-oli="${i}">
      <span class="olfrom">${E(m.saatja)}</span><span class="oldate">${E(fmt(m.aeg))}</span>
      <span class="olsubj">${m.manused ? '<span class="olatt" title="Manustega" aria-label="Manustega">📎</span>' : ''}${E(m.teema)}</span>
      <span class="olprev">${E(m.eelvaade)}</span></button></li>`).join('') + '</ul>';
  }
  async function pick(i) {
    const m = LIST[i]; if (!m || busy) return;
    busy = true;
    const btn = document.querySelector(`[data-oli="${i}"]`); if (btn) btn.classList.add('loading');
    el('ol_list').setAttribute('aria-busy', 'true');
    X.toast(`Loen kirja „${m.teema}“…`);
    try {
      const r = await X.api('outlook/kirjad/' + encodeURIComponent(m.id), { method: 'POST' });
      const txt = el('im_txt'), inp = el('im_files');
      txt.value = r.text;
      try {
        const dt = new DataTransfer();
        for (const a of r.files) { const bin = atob(a.data); const u8 = new Uint8Array(bin.length); for (let j = 0; j < bin.length; j++) u8[j] = bin.charCodeAt(j); dt.items.add(new File([u8], a.name)); }
        inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) { /* väga vana brauser – manused jäävad lisamata */ }
      txt.dispatchEvent(new Event('input', { bubbles: true }));
      toggle(false);
      const go = el('im_go'); go.scrollIntoView({ block: 'center', behavior: 'smooth' }); go.focus({ preventScroll: true });
      go.classList.add('pulse'); setTimeout(() => go.classList.remove('pulse'), 2400);
      X.toast(`Kiri „${r.teema || m.teema}“ lisatud${r.files.length ? ` koos ${r.files.length} manusega` : ''}. Vajuta „Analüüsi päringut“.${r.notes && r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
    } catch (e) {
      if (e.data && e.data.kind === 'notconnected') { ST.uhendatud = false; renderConnect(e.message); } else X.toast('Kirja ei saanud lugeda: ' + e.message);
    } finally { busy = false; if (btn) btn.classList.remove('loading'); const l = el('ol_list'); if (l) l.removeAttribute('aria-busy'); }
  }
  async function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.oli !== undefined) return pick(+b.dataset.oli);
    const a = b.dataset.ol; if (!a) return;
    if (a === 'login') return startLogin();
    if (a === 'setup') return renderSetup();
    if (a === 'reload') { FOLDERS = null; loadFolders(); return loadList(); }
    if (a === 'copy') {
      const c = el('ol_code'); let ok = false;
      try { await navigator.clipboard.writeText(c.textContent); ok = true; } catch (er) { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(c); sel.removeAllRanges(); sel.addRange(rg); ok = document.execCommand('copy'); sel.removeAllRanges(); }
      X.toast(ok ? 'Kood kopeeritud.' : 'Kopeeri kood käsitsi.'); return;
    }
    if (a === 'cancel') { clearInterval(POLL); try { await X.api('outlook/uhenda', { method: 'DELETE' }); } catch (er) { /* */ } return refresh(); }
    if (a === 'logout') { if (!confirm('Katkesta Outlooki ühendus? Järgmisel korral pead uuesti sisse logima.')) return; try { ST = await X.api('outlook/uhenda', { method: 'DELETE' }); } catch (er) { X.toast(er.message); } FOLDERS = null; return refresh(); }
  }
  async function onSubmit(e) {
    e.preventDefault();
    if (e.target.id === 'ol_q') return loadList();
    if (e.target.id === 'ol_cfg') {
      const f = new FormData(e.target); el('ol_cfg_st').textContent = 'Salvestan…';
      try { ST = await X.api('outlook/seaded', { method: 'PUT', body: { clientId: f.get('clientId').trim(), tenant: f.get('tenant').trim() } }); el('ol_cfg_st').textContent = ''; X.toast('Outlooki ühenduse seaded salvestatud.'); refresh(); }
      catch (er) { el('ol_cfg_st').textContent = er.message; }
    }
  }
  root.RPEOutlook = { importInit };
})(window);
