'use strict';
// Taustatööde vaated (laaditakse enne app.js-i): Seaded → Sissetulevad päringud, Teavitused, automaatne varukoopia ja
// uuenduste kontroll (Süsteem), halduse kokkuvõte, tähtaegade bänner nimekirjas ja .eml-faili lugemine „Uus päringust“ lehel.
// app.js annab kaasa ctx = { api, toast, esc, $, app, me }.
(function (root) {
  const fmtD = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
  const fmtDT = t => { if (!t) return ''; const d = new Date(t); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const mb = n => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' kB');
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const status = (ok, title, sub) => `<div class="card aistat ${ok === true ? 'ok' : ok === 'half' ? 'half' : 'none'}"><div class="aidot" aria-hidden="true"></div><div class="sp"><b>${title}</b><div class="hint" style="margin:0">${sub}</div></div></div>`;
  const sel = (name, val, opts) => `<select name="${name}">${opts.map(([k, v]) => `<option value="${E(k)}"${String(val) === String(k) ? ' selected' : ''}>${E(v)}</option>`).join('')}</select>`;
  const errMsg = (ctx, e) => { if (e.message !== 'login') ctx.toast(e.message); };

  // ---------- Seaded → Sissetulevad päringud ----------
  function inboxHtml(d) {
    const s = d.seaded, ep = d.epost || {}, v = ep.viimane;
    const st = !s.imap_on ? status(false, 'Päringute vastuvõtt e-postist on välja lülitatud', 'Seadista postkast ja lülita sisse – iga uus kiri muutub pakkumise mustandiks.')
      : v && v.ok === false ? status('half', 'Postkasti kontroll ebaõnnestus', E(v.viga) + ' · ' + E(fmtDT(v.t)))
        : status(true, 'Päringute vastuvõtt e-postist on sees', v ? `Viimati kontrollitud ${E(fmtDT(v.t))}: ${v.uusi || 0} uut kirja, ${v.pakkumisi || 0} pakkumist${v.vahele ? `, ${v.vahele} vahele jäetud` : ''}${v.vigu ? `, ${v.vigu} viga` : ''}.` : 'Postkasti pole veel kontrollitud.');
    const res = k => k.pakkumised && k.pakkumised.length ? k.pakkumised.map(o => `<a href="#/p/${E(o.id)}">${E(o.nr)}</a>`).join(', ') : k.vahele ? `<span class="hint" style="margin:0">Vahele jäetud: ${E(k.vahele)}</span>` : k.viga ? `<b style="color:var(--red)">Viga:</b> ${E(k.viga)}` : '';
    return `${st}
    <form class="card" id="ix_f"><h2>Postkast (IMAP)</h2>
      <p class="hint">Saada või suuna hinnapäringud eraldi postkasti (nt <b>paringud@rpe.ee</b>). Rakendus kontrollib seda regulaarselt, loeb kirja ja manused (xlsx, pdf, docx, zip …) samamoodi nagu „Uus päringust“ ja loob iga hanke kohta <b>pakkumise mustandi</b> (koostaja „E-post“, nimekirjas märk „Uus e-postist“). Edastatud kirjad (ka „Forward as attachment“) loetakse koos algse kirja ja selle manustega.</p>
      <label class="ck"><input type="checkbox" name="imap_on"${s.imap_on ? ' checked' : ''}>Kontrolli postkasti automaatselt</label>
      <div class="g" style="margin-top:12px"><label>IMAP server<input name="imap_host" value="${E(s.imap_host)}" placeholder="imap.zone.eu" autocomplete="off"></label>
        <label>Port<input name="imap_port" type="text" inputmode="numeric" value="${E(s.imap_port)}" placeholder="993"></label>
        <label>Krüpteerimine${sel('imap_secure', s.imap_secure, [['ssl', 'SSL/TLS (993)'], ['starttls', 'STARTTLS (143)'], ['none', 'Puudub (143)']])}</label>
        <label>Kasutajanimi<input name="imap_user" value="${E(s.imap_user)}" autocomplete="off" placeholder="paringud@rpe.ee"></label>
        <label>Parool ${s.has_imap_pass ? '(määratud – jäta tühjaks)' : ''}<input name="imap_pass" type="password" autocomplete="new-password"></label>
        <label>Kaust<input name="imap_kaust" value="${E(s.imap_kaust)}" placeholder="INBOX"></label>
        <label>Kontrolli iga (minutit)<input name="imap_intervall" type="text" inputmode="numeric" value="${E(s.imap_intervall)}"></label>
        <label>Pärast töötlemist${sel('imap_parast', s.imap_parast, [['loetuks', 'Märgi loetuks'], ['kausta', 'Tõsta kausta']])}</label>
        <label>Kaust töödeldud kirjadele<input name="imap_valmis" value="${E(s.imap_valmis)}" placeholder="Töödeldud"></label></div>
      <label style="margin-top:12px">Lubatud saatjad <span class="lopt">(valikuline – tühi = kõik)</span><input name="imap_lubatud" value="${E(s.imap_lubatud)}" placeholder="@rpe.ee, nordecon.ee, mari@merko.ee"></label>
      <p class="hint fh">Aadressid või domeenid komaga. Teiste saatjate kirjad märgitakse loetuks ja jäetakse vahele.</p>
      <label class="ck" style="margin-top:6px"><input type="checkbox" name="imap_selfsigned"${s.imap_selfsigned ? ' checked' : ''}>Luba iseallkirjastatud sertifikaat (ainult sisevõrgu serveri puhul)</label>
      ${s.has_imap_pass ? '<label class="ck" style="margin-top:6px"><input type="checkbox" name="imap_pass_remove">Eemalda salvestatud parool</label>' : ''}
      <div class="row" style="margin-top:14px"><button class="pri">Salvesta</button><button type="button" id="ix_test">Testi ühendust</button><button type="button" id="ix_now">Kontrolli kohe</button><span class="saved" id="ix_st" role="status" aria-live="polite"></span></div>
      <ul class="note" style="margin-top:14px;padding-left:28px;font-size:14px">
        <li><b>Zone:</b> imap.zone.eu, 993, SSL/TLS, kasutajanimi = e-posti aadress.</li>
        <li><b>Gmail:</b> imap.gmail.com, 993, SSL/TLS, rakenduse parool (Google'i konto → Turvalisus → Rakenduste paroolid).</li>
        <li><b>Microsoft 365 / Outlook.com</b> ei luba IMAP-i tavalise parooliga (ainult OAuth2) – suuna päringud Outlooki reegliga edasi mõnda teise postkasti (nt Zone) ja seadista see siia.</li>
        <li>„Märgi loetuks“ puhul loetakse ainult lugemata kirju – kui keegi avab kirja enne Outlookis, jääb see vahele. Kindlam on „Tõsta kausta“ (kaust luuakse ise), aga siis töödeldakse <b>kõik</b> kaustas olevad kirjad (ka varem loetud, kuni 10 korraga) – kasuta selleks eraldi postkasti või kausta.</li>
        <li>Salvestatud kirja (.eml) saab lohistada ka lehele <a href="#/uus">Uus päringust</a>. Outlooki .msg-faile ei loeta.</li></ul>
    </form>
    <div class="card"><h2>Viimased kirjad</h2>${(ep.kirjad || []).length ? `<div class="scroll"><table class="stack"><thead><tr><th>Aeg</th><th>Saatja</th><th>Teema</th><th>Tulemus</th><th></th></tr></thead><tbody>${ep.kirjad.map(k => `<tr><td class="nw">${E(fmtDT(k.t))}</td><td>${E(k.saatja)}</td><td>${E(k.teema)}</td><td>${res(k)}</td><td>${k.fail ? `<a href="/api/epost/kiri/${E(k.fail)}">.eml</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint" style="margin:0">Kirju pole veel töödeldud.</p>'}</div>`;
  }
  function inboxInit(ctx, reload) {
    const $ = ctx.$;
    $('ix_f').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      const b = { imap_on: !!f.get('imap_on'), imap_host: f.get('imap_host').trim(), imap_port: f.get('imap_port').trim(), imap_secure: f.get('imap_secure'), imap_user: f.get('imap_user').trim(), imap_kaust: f.get('imap_kaust').trim(), imap_intervall: f.get('imap_intervall').trim() || 5,
        imap_parast: f.get('imap_parast'), imap_valmis: f.get('imap_valmis').trim(), imap_lubatud: f.get('imap_lubatud').trim(), imap_selfsigned: !!f.get('imap_selfsigned'), imap_pass: f.get('imap_pass') || '', imap_pass_remove: !!f.get('imap_pass_remove') };
      try { await ctx.api('automaatika', { method: 'PUT', body: b }); ctx.toast('Postkasti seaded salvestatud.'); reload(); } catch (er) { errMsg(ctx, er); }
    };
    $('ix_test').onclick = async () => {
      $('ix_st').textContent = 'Ühendan…';
      try { const r = await ctx.api('epost/test', { method: 'POST' }); $('ix_st').textContent = `Töötab: kaustas „${r.kaust}“ ${r.kirju} kirja, töötlemata ${r.ootel}.`; } catch (er) { $('ix_st').textContent = er.message === 'login' ? '' : 'Viga: ' + er.message; }
    };
    $('ix_now').onclick = async () => {
      $('ix_st').textContent = 'Kontrollin postkasti (tehisaruga võib võtta mõne minuti)…'; $('ix_now').disabled = true;
      try { const r = await ctx.api('epost/kontrolli', { method: 'POST' }); ctx.toast(`Uusi kirju ${r.uusi || 0}, pakkumisi ${r.pakkumisi || 0}.`); reload(); } catch (er) { $('ix_st').textContent = er.message === 'login' ? '' : 'Viga: ' + er.message; } finally { const b = $('ix_now'); if (b) b.disabled = false; }
    };
  }

  // ---------- Seaded → Teavitused ----------
  function remindHtml(d, ctx) {
    const s = d.seaded, o = (d.olek || {}).meeldetuletus || {};
    const st = !s.tv_on ? status(false, 'Tähtaegade meeldetuletused on välja lülitatud', 'Pakkumiste nimekirja kohal näidatakse lähenevaid ja möödunud tähtaegu siiski kõigile.')
      : o.error ? status('half', 'Viimane meeldetuletus ebaõnnestus', E(o.error))
        : status(true, `Meeldetuletus saadetakse igal päeval kell ${E(s.tv_kell)}`, o.last ? `Viimati ${E(fmtDT(o.last))}${o.info && o.info.saadetud ? ': ' + E(o.info.saadetud.length ? o.info.saadetud.join(', ') : 'polnud midagi saata') : ''}.` : 'Veel pole saadetud.');
    return `${st}${ctx.smtpOk ? '' : '<p class="note warnn nwarn">E-posti saatmine on seadistamata – meeldetuletused vajavad seda. <a href="#/seaded/epost">Seadista e-post →</a></p>'}
    <form class="card" id="tv_f"><h2>Tähtaegade meeldetuletused</h2>
      <p class="hint">Igal hommikul saadetakse kiri pakkumistest, mille tähtaeg on lähiajal: <b>mustandid</b>, mille tähtaeg on N päeva jooksul või juba möödas (kuni 30 päeva), ja <b>saadetud</b> pakkumised, mille tähtaeg on N päeva jooksul. Kui nimekiri on tühi, kirja ei saadeta.</p>
      <label class="ck"><input type="checkbox" name="tv_on"${s.tv_on ? ' checked' : ''}>Saada meeldetuletused e-postiga</label>
      <div class="g" style="margin-top:12px"><label>Mitu päeva ette<input name="tv_paevi" type="text" inputmode="numeric" value="${E(s.tv_paevi)}"></label>
        <label>Kellaaeg (Eesti aeg)<input name="tv_kell" value="${E(s.tv_kell)}" placeholder="08:00" inputmode="numeric"></label>
        <label>Kellele${sel('tv_kellele', s.tv_kellele, [['koostaja', 'Pakkumise koostajale'], ['adminid', 'Ainult adminidele'], ['molemad', 'Koostajale ja adminidele']])}</label></div>
      <p class="hint fh">Koostaja leitakse kasutajate hulgast nime või e-posti järgi. Kui koostajat ei leita (nt „E-post“), saavad kirja adminid.</p>
      <label style="margin-top:8px">Lisaks saada aadressidele <span class="lopt">(valikuline)</span><input name="tv_lisa" value="${E(s.tv_lisa)}" placeholder="pakkumised@rpe.ee"></label>
      <div class="row" style="margin-top:14px"><button class="pri">Salvesta</button><button type="button" id="tv_pre">Eelvaade</button><button type="button" id="tv_send">Saada kohe</button><span class="saved" id="tv_st" role="status" aria-live="polite"></span></div>
      <div id="tv_out"></div></form>`;
  }
  function remindInit(ctx, reload) {
    const $ = ctx.$;
    $('tv_f').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      try { await ctx.api('automaatika', { method: 'PUT', body: { tv_on: !!f.get('tv_on'), tv_paevi: f.get('tv_paevi').trim(), tv_kell: f.get('tv_kell').trim(), tv_kellele: f.get('tv_kellele'), tv_lisa: f.get('tv_lisa').trim() } }); ctx.toast('Teavituste seaded salvestatud.'); reload(); } catch (er) { errMsg(ctx, er); }
    };
    $('tv_pre').onclick = async () => {
      try { const r = await ctx.api('teavitused/eelvaade'); $('tv_out').innerHTML = `<p class="hint" style="margin-top:12px">${r.pakkumisi} pakkumist, ${r.saajad.length} saajat (salvestatud seadetega):</p>${r.saajad.length ? `<ul>${r.saajad.map(x => `<li>${E(x.nimi ? x.nimi + ' <' + x.email + '>' : x.email)}: ${E(x.nr.join(', '))}</li>`).join('')}</ul>` : ''}`; } catch (er) { errMsg(ctx, er); }
    };
    $('tv_send').onclick = async () => {
      $('tv_st').textContent = 'Saadan…';
      try { const r = await ctx.api('teavitused/saada', { method: 'POST' }); $('tv_st').textContent = r && r.saadetud ? (r.saadetud.length ? 'Saadetud: ' + r.saadetud.join(', ') : 'Polnud midagi saata.') + (r.vead && r.vead.length ? ' Vead: ' + r.vead.join('; ') : '') : 'Valmis.'; } catch (er) { $('tv_st').textContent = er.message === 'login' ? '' : 'Viga: ' + er.message; }
    };
  }

  // ---------- Süsteem: automaatne varukoopia ja uuenduste kontroll ----------
  function systemHtml(d) {
    const s = d.seaded, b = d.varukoopia || {}, v = b.viimane, u = d.uuendus;
    const bst = !s.bk_on ? status(false, 'Automaatne varukoopia on välja lülitatud', 'Lülita sisse – iga öö tehakse kogu andmekaustast zip-fail valitud kausta.')
      : v && v.ok === false ? status('half', 'Viimane varukoopia ebaõnnestus', E(v.viga) + (v.vigaAeg ? ' · ' + E(fmtDT(v.vigaAeg)) : ''))
        : status(true, `Varukoopia tehakse igal ööl kell ${E(s.bk_kell)}`, v && v.t ? `Viimane: ${E(fmtDT(v.t))}, ${E(mb(v.suurus))} (${E(v.fail)})` : 'Varukoopiat pole veel tehtud.');
    const ust = u && u.uusim ? (u.uuem || (u.uusim && cmp(u.uusim, d.versioon) > 0) ? `<p class="note" style="margin:10px 0 0"><b>Uus versioon ${E(u.uusim)} saadaval</b> – lae SPK GitHubist ja paigalda Package Centeris (Manual Install). ${u.fail ? `<a href="${E(u.fail.url)}" target="_blank" rel="noopener">Lae ${E(u.fail.nimi)} ↗</a>` : `<a href="${E(u.url)}" target="_blank" rel="noopener">Ava GitHub ↗</a>`}</p>` : `<p class="hint" style="margin:10px 0 0">Kasutusel on uusim versioon (${E(u.uusim)}), kontrollitud ${E(fmtDT(u.t))}.</p>`) : '';
    return `<div class="card"><h2>RPE logo ja paigaldus</h2>
      <label>Rakenduse logo (PNG, kuni 500 kB)<input type="file" id="sysLogo" accept="image/png"></label><button id="sysReset">Taasta algne logo</button>
      <form id="sysSetup"><p class="hint">IP, port ja andmekaust rakenduvad pärast kinnitamist DSM-i järgmises paketi uuendusviisardis. Praegune ühendus jääb alles.</p>
      <div class="g"><label>Konteineri IPv4<input required name="ip"></label><label>Port<input type="number" min="1024" max="65535" required name="port"></label>
      <label>Jagatud kaust<input name="share" required placeholder="/volume2/RpeHaldus"></label></div>
      <button>Salvesta DSM-i jaoks</button></form></div>
      <div class="card" id="bk_auto"><h2>Automaatne varukoopia</h2>${bst}
      <form id="bk_af"><label class="ck"><input type="checkbox" name="bk_on"${s.bk_on ? ' checked' : ''}>Tee igal ööl varukoopia</label>
      <div class="g" style="margin-top:12px"><label>Kaust<input name="bk_kaust" value="${E(s.bk_kaust)}" placeholder="${E(s.bk_vaikimisi)}"></label>
        <label>Hoia alles viimased<input name="bk_hoia" type="text" inputmode="numeric" value="${E(s.bk_hoia)}"></label>
        <label>Kellaaeg (Eesti aeg)<input name="bk_kell" value="${E(s.bk_kell)}" inputmode="numeric" placeholder="02:30"></label></div>
      <details${s.bk_url?' open':''}><summary>Lisakoopia HTTPS-serverisse</summary>
      <p>Server peab toetama PUT-päringut. Koopia sisaldab isikuandmeid ja ühenduste võtmeid. Kasuta ainult oma kaitstud serverit. Tühi aadress lülitab saatmise välja.</p>
      <label>Sihtkaust<input type="url" name="bk_url" placeholder="https://server.ee/varundus/" value="${E(s.bk_url||'')}"></label>
      <label>Port<input type="number" name="bk_port" required min="1" max="65535" value="${E(s.bk_port||443)}"></label>
      <label>Bearer-token ${s.has_bk_token?'(salvestatud)':''}<input name="bk_token" type="password" autocomplete="off"></label>
      <label><input type="checkbox" name="bk_remove">Eemalda salvestatud token</label></details>
      <p class="hint fh">Tühi = <code>${E(s.bk_vaikimisi)}</code> (NB! paketi eemaldamisel kustutab DSM ka selle). Kindlam on NAS-i ühiskaust, nt <code>/volume1/backup/rpe</code>.</p>
      <p class="note" style="margin:10px 0">Ühiskausta kasutamiseks anna paketile kirjutusõigus: DSM → <b>Juhtpaneel → Jagatud kaust</b> → vali kaust → <b>Muuda → Õigused</b> → rippmenüüst <b>Süsteemi sisekasutaja</b> → <b>RPEPakkumised</b> → <b>Loe/Kirjuta</b> → Salvesta. Seejärel saab sama kausta varundada ka <b>Hyper Backupiga</b> (nt teise kettale või pilve).</p>
      <div class="row"><button class="pri">Salvesta</button><button type="button" id="bk_now">Tee varukoopia kohe</button><span class="saved" id="bk_ast" role="status" aria-live="polite"></span></div></form>
      ${(b.failid || []).length ? `<details style="margin-top:12px"><summary>Varukoopiad kaustas (${b.failid.length})</summary><ul>${b.failid.map(f => `<li>${E(f.nimi)} – ${E(mb(f.suurus))}</li>`).join('')}</ul></details>` : ''}</div>
    <div class="card" id="upd_c"><h2>Uuenduste kontroll</h2><p class="hint">Paigaldatud versioon <b>${E(d.versioon)}</b>. Kui lubatud, kontrollib rakendus kord päevas GitHubist, kas on uus versioon.</p>
      <form id="upd_f"><label class="ck"><input type="checkbox" name="upd_on"${s.upd_on ? ' checked' : ''}>Kontrolli uuendusi</label>
      <div class="g" style="margin-top:12px"><label>GitHubi repo<input name="upd_repo" value="${E(s.upd_repo)}" placeholder="jyri20-dev/RPE_pakkumised"></label>
        <label>Token ${s.has_upd_token ? '(määratud – jäta tühjaks)' : '<span class="lopt">(privaatse repo jaoks)</span>'}<input name="upd_token" type="password" autocomplete="off" placeholder="github_pat_…"></label></div>
      <details style="margin-top:8px"><summary>Kuidas tokenit teha?</summary><ol class="hint" style="margin:8px 0 0">
        <li>GitHub → profiilipilt → <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>.</li>
        <li>Nimi nt „RPE NAS“, aegumine nt 1 aasta. <b>Repository access: Only select repositories</b> → RPE_pakkumised.</li>
        <li><b>Permissions → Repository permissions → Contents: Read-only</b> (Metadata: Read-only lisandub ise). <b>Generate token</b>, kopeeri (algab <code>github_pat_</code>) ja kleebi siia.</li>
        <li>Token jääb ainult NAS-i. SPK allalaadimiseks pead brauseris olema GitHubi sisse logitud.</li></ol></details>
      ${s.has_upd_token ? '<label class="ck" style="margin-top:8px"><input type="checkbox" name="upd_token_remove">Eemalda token</label>' : ''}
      <div class="row" style="margin-top:12px"><button class="pri">Salvesta</button><button type="button" id="upd_now">Kontrolli kohe</button><span class="saved" id="upd_st" role="status" aria-live="polite">${u && u.ok === false && u.viga ? 'Viimane kontroll: ' + E(u.viga) : ''}</span></div></form>${ust}</div>`;
  }
  const cmp = (a, b) => { const x = String(a).replace(/^v/, '').split('.').map(Number), y = String(b).replace(/^v/, '').split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; return 0; };
  function systemInit(ctx, reload) {
    const $ = ctx.$;
    const setup=$('sysSetup');
    ctx.api('paigaldus').then(data=>{for(const key of ['ip','port','share']) setup.elements[key].value=data[key] || '';});
    setup.onsubmit=async e=>{
      e.preventDefault();
      const body=Object.fromEntries(new FormData(setup)); body.port=Number(body.port);
      await ctx.api('paigaldus',{method:'POST',body}); ctx.toast('Salvestatud järgmiseks DSM-i uuenduseks.');
    };
    const setLogo=async logo=>{await ctx.api('paigaldus',{method:'POST',body:{logo}});location.reload();};
    $('sysReset').onclick=()=>setLogo('');
    $('sysLogo').onchange=e=>{
      const file=e.target.files[0]; if(!file)return;
      if(file.size>500000 || file.type!=='image/png')return ctx.toast('Vali kuni 500 kB PNG.');
      const reader=new FileReader();reader.onload=()=>setLogo(reader.result);reader.readAsDataURL(file);
    };
    $('bk_af').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target); $('bk_ast').textContent = 'Kontrollin kausta…';
      try { await ctx.api('automaatika', { method: 'PUT', body: { bk_url:f.get('bk_url'),bk_token:f.get('bk_token'),bk_port:f.get('bk_port'),bk_remove:!!f.get('bk_remove'),bk_on: !!f.get('bk_on'), bk_kaust: f.get('bk_kaust').trim(), bk_hoia: f.get('bk_hoia').trim(), bk_kell: f.get('bk_kell').trim() } }); ctx.toast('Varukoopia seaded salvestatud.'); reload(); } catch (er) { $('bk_ast').textContent = ''; errMsg(ctx, er); }
    };
    $('bk_now').onclick = async () => {
      $('bk_ast').textContent = 'Teen varukoopiat…'; $('bk_now').disabled = true;
      try { const r = await ctx.api('varukoopia/kohe', { method: 'POST' }); ctx.toast(`Varukoopia tehtud: ${r.fail} (${mb(r.suurus)}).`); reload(); } catch (er) { $('bk_ast').textContent = ''; errMsg(ctx, er); } finally { const b = $('bk_now'); if (b) b.disabled = false; }
    };
    $('upd_f').onsubmit = async e => {
      e.preventDefault(); const f = new FormData(e.target);
      try { await ctx.api('automaatika', { method: 'PUT', body: { upd_on: !!f.get('upd_on'), upd_repo: f.get('upd_repo').trim(), upd_token: f.get('upd_token') || '', upd_token_remove: !!f.get('upd_token_remove') } }); ctx.toast('Salvestatud.'); reload(); } catch (er) { errMsg(ctx, er); }
    };
    $('upd_now').onclick = async () => {
      $('upd_st').textContent = 'Kontrollin…';
      try { const r = await ctx.api('uuendus/kontrolli', { method: 'POST' }); if (r.ok === false) $('upd_st').textContent = 'Ei õnnestunud: ' + r.viga; else reload(); } catch (er) { $('upd_st').textContent = er.message === 'login' ? '' : 'Viga: ' + er.message; }
    };
  }

  async function settings(part, ctx) {
    const d = await ctx.api('automaatika');
    const reload = () => settings(part, ctx);
    const title = { paringud: 'Sissetulevad päringud', teavitused: 'Teavitused' }[part];
    if (title) {
      ctx.app.innerHTML = `<div class="wrap"><div class="phead"><h1>${title}</h1></div>${part === 'paringud' ? inboxHtml(d) : remindHtml(d, ctx)}</div>`;
      if (part === 'paringud') inboxInit(ctx, reload); else remindInit(ctx, reload);
      return;
    }
    // Süsteem: kaardid lisatakse olemasoleva lehe lõppu
    const host = ctx.$('w4_sys'); if (!host) return;
    host.innerHTML = systemHtml(d); systemInit(ctx, () => settings(part, ctx));
  }

  // ---------- Haldus: versioon, uuendus, varukoopia, taustatööd ----------
  function haldusCard(h) {
    const a = h.autoVarukoopia || {}, u = h.uuendus || {}, ep = h.epost || {}, tv = h.teavitused || {};
    const li = (ok, t, sub, href, lbl) => `<li class="${ok ? 'okk' : 'bad'}"><span class="vh">${ok ? 'Korras: ' : 'Tähelepanu: '}</span><div><b>${t}</b><small>${sub}</small></div>${href ? `<a class="btn" href="${href}">${lbl}</a>` : ''}</li>`;
    return `<div class="card"><h2>Versioon ja taustatööd</h2>
      ${u.uuem ? `<p class="note" style="margin:0 0 10px"><b>Uus versioon ${E(u.uusim)} saadaval</b> – lae SPK GitHubist ja paigalda Package Centeris (Manual Install). ${u.fail ? `<a href="${E(u.fail.url)}" target="_blank" rel="noopener">Lae ${E(u.fail.nimi)} ↗</a>` : u.url ? `<a href="${E(u.url)}" target="_blank" rel="noopener">Ava GitHub ↗</a>` : ''}</p>` : ''}
      <ul class="hchk">
      ${li(!u.on || !u.uuem, 'Versioon ' + E(h.versioon), u.on ? (u.uusim ? (u.uuem ? 'Saadaval ' + E(u.uusim) + '.' : 'Uusim versioon (kontrollitud ' + E(fmtDT(u.t)) + ').') : 'Uuendusi pole veel kontrollitud.') : 'Uuenduste kontroll on välja lülitatud.', '#/seaded/susteem', 'Seadista')}
      ${li(a.on && a.ok !== false && a.t, 'Automaatne varukoopia ' + (a.on ? 'sees' : 'väljas'), a.ok === false ? 'Viimane ebaõnnestus: ' + E(a.viga) : a.t ? `Viimane ${E(fmtDT(a.t))}, ${E(mb(a.suurus))} → ${E(a.kaust)}` : 'Varukoopiat pole veel tehtud.', '', '')}
      ${li(!ep.on || !ep.viga, 'Päringud e-postist ' + (ep.on ? 'sees' : 'väljas'), ep.viga ? 'Viga: ' + E(ep.viga) : ep.viimane ? 'Viimati kontrollitud ' + E(fmtDT(ep.viimane.t)) + '.' : 'Valikuline – päringud postkastist otse mustanditeks.', '#/seaded/paringud', 'Seadista')}
      ${li(!tv.on || (!tv.viga && h.smtp), 'Tähtaegade meeldetuletused ' + (tv.on ? 'sees' : 'väljas'), tv.on && !h.smtp ? 'E-post on seadistamata – kirju ei saa saata.' : tv.viga ? 'Viga: ' + E(tv.viga) : tv.viimane ? 'Viimati ' + E(fmtDT(tv.viimane)) + '.' : 'Igahommikune kiri lähenevatest tähtaegadest.', '#/seaded/teavitused', 'Seadista')}
      </ul><div class="row" style="margin-top:10px"><button type="button" id="hx_bk">Tee varukoopia kohe</button><span class="saved" id="hx_st" role="status" aria-live="polite"></span></div></div>`;
  }
  function haldusInit(ctx, reload) {
    const b = ctx.$('hx_bk'); if (!b) return;
    b.onclick = async () => {
      ctx.$('hx_st').textContent = 'Teen varukoopiat…'; b.disabled = true;
      try { const r = await ctx.api('varukoopia/kohe', { method: 'POST' }); ctx.toast(`Varukoopia tehtud: ${r.fail} (${mb(r.suurus)}).`); reload(); } catch (er) { ctx.$('hx_st').textContent = ''; errMsg(ctx, er); } finally { b.disabled = false; }
    };
  }

  // ---------- Pakkumiste nimekiri: tähtaegade bänner ----------
  function dlBanner(list, today, days) {
    days = Number.isFinite(+days) ? +days : 3;
    const diff = dl => Math.round((Date.parse(dl + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5);
    const it = (list || []).filter(o => /^\d{4}-\d{2}-\d{2}/.test(o.dl || '')).map(o => Object.assign({ d: diff(String(o.dl).slice(0, 10)) }, o))
      .filter(o => (o.staatus === 'mustand' && o.d <= days && o.d >= -30) || (o.staatus === 'saadetud' && o.d >= 0 && o.d <= days)).sort((a, b) => a.d - b.d);
    if (!it.length) return '';
    const late = it.filter(o => o.d < 0).length;
    const w = d => d < 0 ? `möödas ${-d} p` : d === 0 ? 'täna' : d === 1 ? 'homme' : `${d} p pärast`;
    // Üks rida pakkumise kohta: märk (sama stiil nagu nimekirja tähtaja veerus), number + objekt, kuupäev – kitsal ekraanil murdub
    return `<details class="note dlban${late ? ' dlate' : ''}"><summary>${late ? `${late} pakkumise tähtaeg on möödas` : ''}${late && it.length > late ? ', ' : ''}${it.length > late ? `${it.length - late} pakkumise tähtaeg ${days ? `${days} päeva jooksul` : 'täna'}` : ''}</summary>
      <ul class="dll">${it.slice(0, 6).map(o => `<li class="dli"><span class="${o.d < 0 ? 'dlwarn' : 'dlsoon'}">${w(o.d)}</span> <a href="#/p/${E(o.id)}"><span class="dln">${E(o.nr)}</span> ${E(String(o.nm || 'Nimetu').slice(0, 60))}</a> <span class="dld">${E(fmtD(o.dl))}</span></li>`).join('')}${it.length > 6 ? `<li class="dli dlmore">… ja veel ${it.length - 6}</li>` : ''}</ul></details>`;
  }

  // ---------- „Uus päringust“: .eml → tekst + manused, .msg → selgitus ----------
  function emlHook(input, textarea, ctx) {
    if (!input || input.dataset.eml) return; input.dataset.eml = '1';
    input.addEventListener('change', async () => {
      const all = [...input.files]; const eml = all.filter(f => /\.(eml|msg)$/i.test(f.name)); if (!eml.length) return;
      const keep = all.filter(f => !eml.includes(f)); const add = [];
      for (const f of eml) {
        if (/\.msg$/i.test(f.name)) { ctx.toast(`${f.name}: Outlooki .msg-faili ei saa lugeda. Kleebi kirja tekst ja lisa manused eraldi või salvesta kiri .eml-ina.`); continue; }
        try {
          const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
          const r = await ctx.api('eml', { method: 'POST', body: { name: f.name, data } });
          textarea.value = (textarea.value.trim() ? textarea.value.trimEnd() + '\n\n-----Original Message-----\n' : '') + r.text;
          for (const a of r.files) { const bin = atob(a.data); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); add.push(new File([u8], a.name)); }
          ctx.toast(`Kiri „${r.teema || f.name}“ loetud: tekst ja ${r.files.length} manust lisatud.${r.notes && r.notes.length ? ' ' + r.notes.join(' ') : ''}`);
        } catch (er) { errMsg(ctx, er); }
      }
      try { const dt = new DataTransfer(); for (const f of keep.concat(add)) dt.items.add(f); input.files = dt.files; } catch (e) { /* vana brauser */ }
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  root.RPEExt = { settings, haldusCard, haldusInit, dlBanner, emlHook };
})(window);
