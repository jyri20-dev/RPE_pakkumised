'use strict';
(() => {
// ---------- abifunktsioonid ----------
const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const eur = n => (Math.round(n * 100) / 100).toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const clone = o => JSON.parse(JSON.stringify(o));
const KIND = { kuu: '€/tk/kuu', tk: '€/tk', h: '€/h', km: '€/km' };
const STAT = { mustand: 'Mustand', saadetud: 'Saadetud', voidetud: 'Võidetud', kaotatud: 'Kaotatud' };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = s => s ? s.slice(0, 10).split('-').reverse().join('.') : '';

let toastT;
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('show'), 3200); }

async function api(path, opt = {}) {
  const r = await fetch('/api/' + path, { method: opt.method || 'GET', headers: (opt.method || 'GET') !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && !['login', 'mina', 'seadistus', 'taasta', 'unustasin'].includes(path)) { ME = null; showLogin(); throw new Error('login'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || ('Viga ' + r.status)), { status: r.status });
  return d;
}

// Kopeerimine töötab ka http-aadressil (NAS-i kohtvõrgus), kus navigator.clipboard puudub
function copyEl(el) {
  const sel = getSelection(), rg = document.createRange();
  rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
  const ok = document.execCommand('copy'); sel.removeAllRanges();
  toast(ok ? 'Kopeeritud – kleebi Outlooki.' : 'Kopeerimine ei õnnestunud, märgista käsitsi.');
}
function copyText(t) {
  const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove();
  toast(ok ? 'Kopeeritud.' : 'Kopeerimine ei õnnestunud.');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function labelCells() {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) {
    let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan;
    c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
  }
}

// ---------- olek ----------
let SET = {}, PRICES = [], ME = null;
const isAdmin = () => !!(ME && ME.roll === 'admin');
// Osad, kuhu kasutaja ligi pääseb (admin määrab)
const MODS = [['pakkumised', 'Pakkumised'], ['margid', 'Märgiloendaja'], ['tooajad', 'Tööajad'], ['hinnakiri', 'Hinnakiri'], ['logi', 'Analüüsi logi']];
const can = m => !!(ME && (ME.roll === 'admin' || (ME.oigused || []).includes(m)));
// Ülemine menüü = osad; iga osa all oma alamvahekaardid
const SECTIONS = {
  pak: { t: 'Pakkumised', tabs: [['#/', 'Kõik pakkumised', () => can('pakkumised')], ['#/uus', 'Uus päringust', () => can('pakkumised')], ['#/hinnakiri', 'Hinnakiri', () => can('hinnakiri') || can('pakkumised')], ['#/pseaded', 'Kaaskirja seaded', () => isAdmin()]] },
  mar: { t: 'Märgiloend', tabs: [['#/margid', 'Loe märgid ja tee pakkumine', () => can('margid')], ['#/mall', 'Exceli põhi', () => isAdmin()]] },
  too: { t: 'Tööajad', tabs: [['#/tooajad', 'Kuu ülevaade', () => can('tooajad')], ['#/tooajad/import', 'Lae WhatsAppi vestlused', () => can('tooajad')], ['#/tooajad/nimed', 'Töötajate nimed', () => can('tooajad')]] },
  set: { t: 'Seaded', tabs: [['#/haldus', 'Ülevaade', () => isAdmin()], ['#/kasutajad', 'Kasutajad', () => isAdmin()], ['#/seaded/epost', 'E-post', () => isAdmin()], ['#/seaded/ai', 'Tehisaru', () => isAdmin()], ['#/seaded/susteem', 'Süsteem ja varukoopia', () => isAdmin()], ['#/logi', 'Logid', () => can('logi')], ['#/konto', 'Minu konto', () => true]] }
};
const SECTION_OF = { haldus: 'set', '': 'pak', p: 'pak', uus: 'pak', hinnakiri: 'pak', pseaded: 'pak', margid: 'mar', mall: 'mar', tooajad: 'too', kasutajad: 'set', seaded: 'set', logi: 'set', konto: 'set' };
const visTabs = k => SECTIONS[k].tabs.filter(t => t[2]());
const firstView = () => { for (const k of Object.keys(SECTIONS)) { const t = visTabs(k)[0]; if (t && k !== 'set') return t[0].slice(2); } return (visTabs('set')[0] || ['#/konto'])[0].slice(2); };
function drawSub(view) {
  const el = $('sub'); const k = SECTION_OF[view || ''];
  document.querySelectorAll('#nav [data-sec]').forEach(a => a.classList.toggle('on', a.dataset.sec === k));
  document.querySelectorAll('nav.me [data-nav]').forEach(a => a.classList.toggle('on', view === a.dataset.nav));
  if (!el) return;
  if (!k || !ME) { el.hidden = true; return; }
  const cur = location.hash || '#/';
  const tabs = visTabs(k);
  const match = h => h === '#/' ? (view === '' || view === 'p') : (cur === h || cur.startsWith(h + '/'));
  const act = tabs.filter(t => match(t[0])).sort((a, b) => b[0].length - a[0].length)[0];
  el.hidden = tabs.length < 2 && !(act && k === 'set');
  el.innerHTML = `<div class="subin"><span class="subt">${SECTIONS[k].t}</span>${tabs.map(t => `<a href="${t[0]}"${act === t ? ' class="on"' : ''}>${esc(t[1])}</a>`).join('')}</div>`;
}
const P = id => PRICES.find(p => p.id === id) || { p: 0, nm: '?' };

// ---------- arvutus ----------
function calc(c) {
  const to = P('too').p, kmp = P('km').p;
  const rent = c.rent.reduce((s, r) => s + num(r.q) * num(r.m) * P(r.pid).p, 0);
  const visits = Math.ceil(num(c.hk) * num(c.ku));
  const trips = 2 + visits;
  const drive = trips * 2 * num(c.km);
  const transport = drive * kmp;
  const travelH = num(c.kk) > 0 ? drive / num(c.kk) * num(c.br) : 0;
  const workH = (num(c.ph) + num(c.dh)) * num(c.br) + visits * num(c.hh) * num(c.br);
  const labour = (travelH + workH) * to;
  const once = (c.lkp ? P('lkp').p : 0) + (c.koo ? P('koo').p : 0) + num(c.it) * P('info').p;
  const sub = rent + transport + labour + once;
  const mk = sub * num(c.mk) / 100;
  const lk = sub + mk;
  const monthRent = c.rent.reduce((s, r) => s + num(r.q) * P(r.pid).p, 0);
  const tripH = num(c.kk) > 0 ? 2 * num(c.km) / num(c.kk) : 0;
  const monthMaint = num(c.hk) * (2 * num(c.km) * kmp + (tripH + num(c.hh)) * num(c.br) * to);
  const ext = (monthRent + monthMaint) * (1 + num(c.mk) / 100);
  let tot = 0;
  const r2 = v => Math.round(v * 100) / 100;
  const rows = c.kl_rows.map(r => { const q0 = num(r.q) || 0; const q = r.auto && q0 <= 0 ? 1 : q0; const p = r2(r.auto ? lk / q : num(r.p)); const s = r.on ? r2(p * q) : 0; tot += s; return Object.assign({}, r, { pp: p, s }); });
  return { rent, transport, labour, once, mk, lk, ext, visits, trips, drive, travelH, workH, rows, tot };
}

// ---------- marsruudid ----------
async function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [view, id] = h.split('/');
  // vaated, kuhu kasutajal pole õigust → esimene lubatud vaade
  const need = { p: 'pakkumised', uus: 'pakkumised', '': 'pakkumised', list: 'pakkumised', logi: 'logi', margid: 'margid', tooajad: 'tooajad' }[view || ''];
  const admOnly = ['seaded', 'kasutajad', 'pseaded', 'mall', 'haldus'].includes(view);
  if (view === 'hinnakiri' && ME && !can('hinnakiri') && !can('pakkumised')) { location.hash = '#/' + firstView(); return; }
  if (ME && ((need && !can(need)) || (admOnly && !isAdmin()))) { const f = firstView(); if ((f || '') !== (view || '')) { location.hash = '#/' + f; return; } }
  drawSub(view);
  try {
    if (view === 'p' && id) return await editView(id);
    if (view === 'haldus') return await adminHome();
    if (view === 'pseaded') return await offerSettingsView();
    if (view === 'mall') return await mallView();
    if (view === 'uus') return await importView();
    if (view === 'logi') return await logView(id);
    if (view === 'hinnakiri') return await pricesView();
    if (view === 'margid') return await signsView();
    if (view === 'seaded') return await settingsView(id || 'epost');
    if (view === 'kasutajad') return await usersView();
    if (view === 'abi') return helpView(id);
    if (view === 'konto') return await accountView();
    if (view === 'tooajad') return await workView(id);
    return await listView();
  } catch (e) { if (e.message !== 'login') app.innerHTML = `<p class="pad">Viga: ${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);
// Failivalija eesti keeles ja ühtses stiilis (brauseri oma nupp on inglise keeles)
function fancyFiles(root) {
  root.querySelectorAll('input[type=file]:not([data-fx])').forEach(inp => {
    inp.dataset.fx = 1;
    const lab = document.createElement('label'); lab.className = 'fileb'; if (inp.style.maxWidth) lab.style.maxWidth = inp.style.maxWidth;
    const multi = inp.multiple;
    lab.innerHTML = `<span class="fb-btn">${multi ? 'Vali failid' : 'Vali fail'}</span><span class="fb-name">${multi ? 'Faile pole valitud' : 'Faili pole valitud'}</span>`;
    inp.parentNode.insertBefore(lab, inp); lab.appendChild(inp);
    inp.addEventListener('change', () => { const n = [...inp.files].map(f => f.name); lab.querySelector('.fb-name').textContent = n.length ? (n.length > 2 ? n.length + ' faili' : n.join(', ')) : (multi ? 'Faile pole valitud' : 'Faili pole valitud'); lab.classList.toggle('has', !!n.length); });
  });
}
new MutationObserver(() => fancyFiles(document.body)).observe(document.body, { childList: true, subtree: true });
// Nuppude ja vormide vead, mida käsitleja ise ei püüa, näidatakse teatena (muidu jääks kasutaja teadmatusse)
window.addEventListener('unhandledrejection', e => { const m = e.reason && e.reason.message; if (m && m !== 'login') { toast(m); e.preventDefault(); } });


// ---------- märgiloendaja ----------
let SG = { rows: [], file: '', kat: [] };
async function signsView() {
  if (saveT) await saveNow();
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Märgiloend</h1></div>
  <div class="card"><h2>Lae üles skeem (PDF) või AutoCADi plokkide loend (CSV/Excel)</h2><p class="hint">Programm loeb joonise tekstikihist iga märgi juures oleva tähise (351, 158, 686a, 2x158 …) ja loendab need kokku, ka CAD-plokkide sees. Legend, legendi veerg ja tiitliplokk jäetakse välja, samuti kaugused (200 m). Töötab vektor-PDF-iga; skaneeritud joonist ei saa lugeda. Märki, mille juures tähist pole, ei loeta – kontrolli arvud skeemi vastu.</p>
    <details style="margin-bottom:12px"><summary><b>Täpseim viis: AutoCADi plokkide loend (DATAEXTRACTION)</b></summary><ol class="hint" style="margin:8px 0 0">
      <li>AutoCADis käsk <code>DATAEXTRACTION</code> → <i>Create a new data extraction</i> → vali joonis (või valitud objektid).</li>
      <li><i>Display blocks only</i> (ainult plokid), vali märkide plokid.</li>
      <li>Omadustest jäta alles <b>Name</b> ja <b>Count</b> ning plokkide atribuudid (nt TÄHIS, MÕÕT, KIIRUS, kui need on olemas).</li>
      <li>Väljund: <i>Output data to external file</i> → .csv või .xlsx → lae see fail siia üles.</li></ol>
      <p class="hint">Tähis võetakse atribuudist (TÄHIS/KOOD) või ploki nimest (nt „LM_351“, „Märk 158“). Plokid, mille nimes tähist pole, saad allpool ühe korra märgiga siduda – seos jääb meelde. Atribuut MÕÕT läheb hinnapakkumisse, KIIRUS 351 märgi juurde.</p></details>
    <div class="row"><input type="file" id="sg_file" accept=".pdf,.csv,.txt,.xlsx,.xls" style="max-width:420px"><button class="pri" id="sg_go">Loe märgid</button><span class="saved" id="sg_st"></span></div></div>
  <div id="sg_res"></div></div>`;
  $('sg_go').onclick = async () => {
    const f = $('sg_file').files[0]; if (!f) { toast('Vali PDF-fail.'); return; }
    if (f.size > 80e6) { toast('Fail on liiga suur (max 80 MB).'); return; }
    const isPdf = /\.pdf$/i.test(f.name);
    const btn = $('sg_go'); btn.disabled = true; $('sg_st').textContent = 'Loen…';
    try {
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
      const d = isPdf ? await api('margid', { method: 'POST', body: { data } }) : await api('margid/plokid', { method: 'POST', body: { data, name: f.name } });
      SG = { lastBlocks: isPdf ? null : { data, name: f.name }, unmapped: d.unmapped || [], ignored: d.ignored || [], allikas: d.allikas || 'pdf', columns: d.columns, warnings: d.warnings || [], mem: SG.mem, q: SG.q, extras: SG.extras, offers: SG.offers, meta: SG.meta ? Object.assign({}, SG.meta, { objekt: f.name.replace(/\.(pdf|csv|xlsx?|txt)$/i, '') }) : null, rows: (d.rows || []).map(r => Object.assign(r, { use: true })), file: f.name, note: d.note, legend: d.legend, other: d.other, check: d.check || [], pages: d.pages, postid: d.postid || 0, postidelMarke: d.postidelMarke || 0, kat: d.kataloog || [] };
      drawSigns();
    } catch (e) { if (e.message !== 'login') toast('Viga: ' + e.message); }
    finally { const b = $('sg_go'); if (b) b.disabled = false; const st = $('sg_st'); if (st) st.textContent = ''; }
  };
  if (SG.rows.length) drawSigns();
}
function drawSigns() {
  const el = $('sg_res'); if (!el) return;
  const total = () => SG.rows.reduce((s, r) => s + (r.use ? Math.max(0, Math.round(Number(r.count) || 0)) : 0), 0);
  if (!SG.rows.length) { el.innerHTML = `<div class="card"><p>${esc(SG.note || 'Märke ei leitud.')}</p></div>`; return; }
  const unknown = SG.rows.filter(r => !r.known && !r.manual).length;
  el.innerHTML = `<div class="card"><div class="row"><h2 class="sp">${esc(SG.file)} – kokku <span id="sg_tot">${total()}</span> märki</h2><button id="sg_add">+ Rida</button><button id="sg_cp">Kopeeri</button><button class="pri" id="sg_xl">Salvesta Excel</button></div>
    <p class="hint">${SG.allikas === 'plokid' ? `AutoCADi plokkide loendist (veerud: ${esc(Object.values(SG.columns || {}).filter(Boolean).join(', '))}). ` : ''}${SG.pages ? `Lehti: ${SG.pages}. ` : ''}${SG.legend ? `Legendist/tiitliplokist välja jäetud ${SG.legend} tähist. ` : ''}${SG.other ? `Teise kirjasuurusega ${SG.other} numbrit jäeti välja. ` : ''}${unknown ? `<b style="color:var(--red)">${unknown} tähist pole kataloogis – kontrolli, kas need on märgid (nt majanumber).</b> ` : ''}Linnukeseta rida Excelisse ei lähe.</p>${(SG.warnings || []).map(w => `<p class="hint" style="color:var(--red)">${esc(w)}</p>`).join('')}
    <div class="scroll"><table id="sg_tb" class="stack"><thead><tr><th>Arvesta</th><th>Märk</th><th>Nimetus</th><th>Rühm</th><th style="width:90px">Kogus</th><th>Info</th><th></th></tr></thead><tbody>${SG.rows.map((r, i) => `<tr data-i="${i}"${!r.known && !r.manual ? ' style="background:light-dark(#fdecea,#3a1c19)"' : ''}>
      <td><input type="checkbox" data-f="use"${r.use ? ' checked' : ''} aria-label="Arvesta"></td>
      <td><input data-f="code" value="${esc(r.code)}" style="width:90px"></td><td><input data-f="name" value="${esc(r.name)}" style="min-width:200px"></td><td data-grp>${esc(r.group)}</td>
      <td><input data-f="count" type="number" min="0" step="1" value="${esc(r.count)}"></td><td><input data-f="info" value="${esc(r.info)}" style="min-width:200px"></td><td><button class="x" data-del="${i}" title="Eemalda" aria-label="Eemalda">✕</button></td></tr>`).join('')}</tbody></table></div>
    ${SG.check && SG.check.length ? `<details style="margin-top:12px"><summary>Välja jäetud numbrid, mida kontrollida (${SG.check.length})</summary><ul>${SG.check.map(c => `<li>${esc(c.text)} – leht ${esc(c.page)}, ${esc(c.reason)}</li>`).join('')}</ul></details>` : ''}</div>
    ${SG.unmapped && SG.unmapped.length ? `<div class="card"><h2>Plokid, millest tähist ei leitud (${SG.unmapped.length})</h2><p class="hint">Kirjuta iga ploki juurde märgi tähis (nt 537a) või „-“, kui see pole märk (puu, nool, kirjanurk). Seos jääb meelde ja loend arvutatakse kohe uuesti.</p>
      <div class="scroll"><table class="stack" id="sg_un"><thead><tr><th>Ploki nimi</th><th class="n">Kogus</th><th>Tähis</th><th></th></tr></thead><tbody>${SG.unmapped.map((u, i) => `<tr data-i="${i}"><td>${esc(u.name)}</td><td class="n">${esc(u.count)}</td><td><input data-map value="" placeholder="nt 537a või -" style="max-width:140px"></td><td><button data-mapok>Seo</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    ${SG.ignored && SG.ignored.length ? `<p class="hint">Märgiks mitte loetud plokid: ${SG.ignored.map(x => esc(x.name) + ' (' + esc(x.count) + ')').join(', ')}</p>` : ''}
    <div id="sg_quote"></div>`;
  if ($('sg_un')) $('sg_un').onclick = async e => {
    const b = e.target.closest('[data-mapok]'); if (!b) return; const tr = b.closest('tr'); const u = SG.unmapped[+tr.dataset.i];
    const kood = tr.querySelector('[data-map]').value.trim(); if (!kood) { toast('Kirjuta tähis või „-“.'); return; }
    try {
      await api('margid/plokk', { method: 'PUT', body: { nimi: u.name, kood } });
      const keep = { mem: SG.mem, q: SG.q, extras: SG.extras, offers: SG.offers, meta: SG.meta, lastBlocks: SG.lastBlocks };
      const d = await api('margid/plokid', { method: 'POST', body: SG.lastBlocks });
      SG = Object.assign(keep, { unmapped: d.unmapped || [], ignored: d.ignored || [], allikas: 'plokid', columns: d.columns, warnings: d.warnings || [], rows: (d.rows || []).map(r => Object.assign(r, { use: true })), file: SG.file, kat: d.kataloog || [], check: [], pages: 0 });
      drawSigns(); toast(kood === '-' ? 'Plokk jäetakse edaspidi välja.' : `Plokk „${u.name}“ = ${kood}.`);
    } catch (er) { if (er.message !== 'login') toast(er.message); }
  };
  drawQuote();
  labelCells();
  const tb = $('sg_tb');
  tb.oninput = e => {
    const tr = e.target.closest('tr'), f = e.target.dataset.f; if (!tr || !f) return;
    const r = SG.rows[+tr.dataset.i];
    if (f === 'use') r.use = e.target.checked;
    else if (f === 'count') r.count = Math.max(0, Math.round(num(e.target.value)));
    else r[f] = e.target.value;
    if (f === 'code') {
      const c = String(r.code).trim().toLowerCase(); let k = c, hit = null;
      while (k.length >= 3 && !hit) { hit = SG.kat.find(x => x.code === k); k = k.slice(0, -1); }
      r.group = hit ? hit.group : ({ 1: 'Hoiatusmärgid', 2: 'Eesõigusmärgid', 3: 'Keelu- ja mõjualamärgid', 4: 'Kohustusmärgid', 5: 'Osutusmärgid', 6: 'Juhatusmärgid', 7: 'Teeninduskohamärgid', 8: 'Lisatahvlid' }[c[0]] || '');
      if (hit && !r.nameManual) { r.name = hit.name; tr.querySelector('[data-f="name"]').value = hit.name; }
      tr.querySelector('[data-grp]').textContent = r.group;
    }
    if (f === 'name') { r.nameManual = true; if (!r.known && signCode(r.code)) { clearTimeout(r._kt); r._kt = setTimeout(() => api('margid/kataloog', { method: 'PUT', body: { kood: r.code, nimi: r.name } }).then(() => { r.known = true; toast(`Tähise ${r.code} nimi jäi meelde.`); }).catch(() => {}), 1200); } }
    if (f !== 'use') r.manual = true;
    $('sg_tot').textContent = total();
    clearTimeout(SG.qt); SG.qt = setTimeout(drawQuote, 400);
  };
  tb.onchange = e => { if (e.target.type === 'checkbox') tb.oninput(e); };
  tb.onclick = e => { const b = e.target.closest('[data-del]'); if (b) { SG.rows.splice(+b.dataset.del, 1); drawSigns(); } };
  $('sg_add').onclick = () => { SG.rows.push({ code: '', name: '', group: '', info: '', count: 1, manual: true, known: true, use: true }); drawSigns(); };
  $('sg_cp').onclick = () => { const t = document.createElement('table'); t.innerHTML = SG.rows.filter(r => r.use).map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.count)}</td></tr>`).join(''); t.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(t); copyEl(t); t.remove(); };
  $('sg_xl').onclick = async () => {
    try {
      const r = await fetch('/api/margid/xlsx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: SG.rows, file: SG.file }), credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) throw new Error('Viga ' + r.status);
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = 'Margid_' + SG.file.replace(/\.pdf$/i, '') + '.xlsx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { toast('Viga: ' + e.message); }
  };
}

const signCode = c => /^[1-8]\d{2}[a-e]?[ksv]?$/i.test(String(c || '').trim());
// ---------- märkide hinnapakkumine (RPE Exceli põhi) ----------
const DEFAULT_EXTRAS = [
  { teenus: 'Kujundus', mood: '', materjal: '', hind: 15 }, { teenus: 'Klamber', mood: '', materjal: '', hind: 3.5 },
  { teenus: 'Post', mood: '', materjal: '', hind: 62.4 }, { teenus: 'Vundament', mood: '10kg', materjal: 'betoon', hind: 24.2 },
  { teenus: 'Paigaldus', mood: '', materjal: '', hind: 55 }, { teenus: 'Transport', mood: '', materjal: '', hind: 25 }];
async function quoteMem() {
  if (SG.mem) return SG.mem;
  const d = await api('margid/hinnad');
  SG.mem = d; SG.q = SG.q || {};
  SG.extras = SG.extras || ((d.hinnad && d.hinnad.lisad) || DEFAULT_EXTRAS).map(x => Object.assign({ kogus: 0 }, x));
  SG.meta = SG.meta || { nr: d.jargmine_nr, kuupaev: fmtDate(today()), objekt: (SG.file || '').replace(/\.pdf$/i, ''), km: SET.km };
  try { SG.offers = await api('pakkumised'); } catch (e) { SG.offers = []; }
  return d;
}
const qKey = r => (String(r.code || '').trim() + (r.variant ? '|' + r.variant : '')).toLowerCase();
function quoteLine(r) {
  const code = qKey(r);
  if (!SG.q[code]) {
    const kk = (SG.mem.hinnad || {}).koodid || {};
    const m = kk[code] || kk[String(r.code || '').trim().toLowerCase()] || {};
    const isPlate = /^8\d\d/.test(String(r.code));
    SG.q[code] = { auto: !m.teenus, teenus: m.teenus || '', mood: r.mood || m.mood || '', materjal: m.materjal || 'tsink', hind: m.hind || 0 };
  }
  if (SG.q[code].auto) SG.q[code].teenus = (/^8\d\d/.test(String(r.code)) ? 'Lisatahvel' : 'Liiklusmärk') + (r.name && !/Tundmatu/.test(r.name) ? ' – ' + r.name : '');
  return SG.q[code];
}
async function drawQuote() {
  const el = $('sg_quote'); if (!el) return;
  try { await quoteMem(); } catch (e) { el.innerHTML = ''; return; }
  const signs = SG.rows.filter(r => r.use && String(r.code || '').trim() && Math.round(num(r.count)) > 0);
  const lines = signs.map(r => Object.assign({ kood: String(r.code).trim(), variant: r.variant || '', key: qKey(r), kogus: Math.round(num(r.count)) }, quoteLine(r)));
  const sum = lines.reduce((t, l) => t + l.kogus * num(l.hind), 0) + SG.extras.reduce((t, l) => t + num(l.kogus) * num(l.hind), 0);
  const km = num(SG.meta.km);
  const inp = (k, lab, extra = '') => `<label>${lab}<input data-m="${k}" value="${esc(SG.meta[k] ?? '')}" ${extra}></label>`;
  el.innerHTML = `<div class="card"><div class="row"><h2 class="sp">Hinnapakkumine (RPE Exceli põhi)</h2><span class="saved">${SG.mem.oma_mall ? 'Oma põhi' : 'Vaikimisi põhi'} · <a href="#/seaded">muuda</a></span></div>
    <p class="hint">Märgid tulevad ülal olevast tabelist (linnukesega read). Hinnad, mõõdud ja materjal jäävad iga märgi kohta meelde. Lisaridadest lähevad Excelisse need, mille kogus on üle 0.</p>
    <details class="hint" style="margin:-4px 0 12px"><summary>Suurusgrupid ja kiled (EVS 613)</summary><b>0</b> – parklad ja hoovid, alla 30 km/h · <b>I</b> – tänavad ja kõrvalteed (asulas 30–50, väljaspool 30–60 km/h) · <b>II</b> – kiiremad teed (asulas üle 50, väljaspool üle 60 km/h) · <b>III</b> – kiirteed, üle 90 km/h. Kiled Avery Dennison I, II, III klass ja fluorestseeruv. Ajutised märgid PVC-st (alus + raskused), püsimärgid tsink- või alumiiniumplekist betoneeritud postil. Tootmine EN 12899, paigaldus EVS 613.</details>
    <datalist id="dl_mood"><option value="0 grupp"><option value="I grupp"><option value="II grupp"><option value="III grupp"></datalist>
    <datalist id="dl_mat"><option value="tsink"><option value="alumiinium"><option value="PVC (ajutine)"><option value="kile I kl"><option value="kile II kl"><option value="kile III kl"><option value="fluorestseeruv kile"></datalist>
    <div class="g">${inp('nr', 'Pakkumise nr')}<label>Andmed pakkumisest<select id="qo"><option value="">– vali –</option>${(SG.offers || []).map(o => `<option value="${esc(o.id)}">${esc(o.nr + ' ' + (o.nm || '').slice(0, 40))}</option>`).join('')}</select></label>${inp('klient', 'Klient')}${inp('regkood', 'Registrikood')}${inp('kontakt', 'Kontaktisik')}${inp('kuupaev', 'Kuupäev')}${inp('km', 'Käibemaks, %', 'type="number" min="0"')}</div>
    <label style="margin-top:12px">Objekt<input data-m="objekt" value="${esc(SG.meta.objekt || '')}"></label>
    <h3 style="margin:16px 0 8px;font-size:18px">Märgid</h3>
    <div class="scroll"><table class="stack" id="q_signs"><thead><tr><th>Kood</th><th>Teenus / toode</th><th>Mõõt</th><th>Materjal</th><th class="n">Kogus</th><th class="n">Hind, €</th><th class="n">Summa</th></tr></thead><tbody>${lines.map(l => `<tr data-c="${esc(l.key)}"><td>${esc(l.kood)}${l.variant ? ` <span class="hint">(${esc(l.variant)})</span>` : ''}</td>
      <td><input data-q="teenus" value="${esc(l.teenus)}" style="min-width:200px"></td><td><input data-q="mood" value="${esc(l.mood)}" style="width:110px" placeholder="II grupp" list="dl_mood"></td><td><input data-q="materjal" value="${esc(l.materjal)}" style="width:120px" list="dl_mat"></td>
      <td class="n">${l.kogus}</td><td class="n"><input class="w-p${num(l.hind) ? '' : ' zero'}" data-q="hind" type="number" min="0" step="0.01" value="${esc(l.hind)}"></td><td class="n">${eur(l.kogus * num(l.hind))}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Märke pole valitud.</td></tr>'}</tbody></table></div>
    <h3 style="margin:16px 0 8px;font-size:18px">Lisaread</h3>
    <div class="scroll"><table class="stack" id="q_extra"><thead><tr><th>Teenus / toode</th><th>Mõõt</th><th>Materjal</th><th class="n">Kogus</th><th class="n">Hind, €</th><th class="n">Summa</th><th></th></tr></thead><tbody>${SG.extras.map((x, i) => `<tr data-i="${i}">
      <td><input data-x="teenus" value="${esc(x.teenus)}" style="min-width:160px"></td><td><input data-x="mood" value="${esc(x.mood)}" style="width:110px" list="dl_mood"></td><td><input data-x="materjal" value="${esc(x.materjal)}" style="width:120px" list="dl_mat"></td>
      <td class="n"><input class="w-q" data-x="kogus" type="number" min="0" step="any" value="${esc(x.kogus)}"></td><td class="n"><input class="w-p" data-x="hind" type="number" min="0" step="0.01" value="${esc(x.hind)}"></td><td class="n">${eur(num(x.kogus) * num(x.hind))}</td><td><button class="x" data-xdel="${i}" aria-label="Eemalda">✕</button></td></tr>`).join('')}</tbody></table></div>
    ${SG.postid ? `<p class="hint" style="margin-top:10px">Skeemi järgi hinnanguliselt <b>${SG.postid} märgikohta (posti)</b> ja neil ${SG.postidelMarke} märki – lähestikku olevad tähised loetakse üheks kohaks, tõkkepiirded ja püsttähised (68x) mitte. <button type="button" id="q_est">Täida lisaread hinnanguga</button></p>` : ''}
    <div class="row" style="margin-top:12px"><button id="q_add">+ Lisarida</button><select id="q_quick" style="width:auto"><option value="">+ Kandur / teenus…</option>${['Post', 'Vundament', 'Klamber', 'Alus (ajutine märk)', 'Raskus (liivakott/kumm)', 'Paigaldus', 'Demontaaž', 'Transport', 'Märkide rent (kuu)'].map(t => `<option>${t}</option>`).join('')}</select><span class="sp"></span><b>Vahesumma ${eur(sum)} · km ${eur(sum * km / 100)} · kokku ${eur(sum * (1 + km / 100))}</b><button class="pri" id="q_dl">Laadi hinnapakkumine (Excel)</button></div></div>`;
  labelCells();
  el.oninput = e => {
    const t = e.target, d = t.dataset;
    if (d.m) SG.meta[d.m] = t.value;
    else if (d.q) { const c = t.closest('tr').dataset.c; SG.q[c][d.q] = d.q === 'hind' ? num(t.value) : t.value; if (d.q === 'teenus') SG.q[c].auto = false; if (d.q === 'hind') t.classList.toggle('zero', !num(t.value)); }
    else if (d.x) { SG.extras[+t.closest('tr').dataset.i][d.x] = (d.x === 'hind' || d.x === 'kogus') ? num(t.value) : t.value; }
    else return;
    if (d.q === 'hind' || d.x === 'hind' || d.x === 'kogus' || d.m === 'km') { clearTimeout(SG.qt); SG.qt = setTimeout(() => { const f = document.activeElement; const key = f && (f.dataset.q || f.dataset.x); const row = f && f.closest('tr'); const rid = row && (row.dataset.c || row.dataset.i); drawQuote().then(() => { if (!key) return; const sel = row && row.dataset.c !== undefined ? `#q_signs tr[data-c="${CSS.escape(rid)}"] [data-q="${key}"]` : `#q_extra tr[data-i="${rid}"] [data-x="${key}"]`; const n = document.querySelector(sel); if (n) { n.focus(); const v = n.value; n.value = ''; n.value = v; } }); }, 700); }
  };
  el.onclick = e => { const b = e.target.closest('[data-xdel]'); if (b) { SG.extras.splice(+b.dataset.xdel, 1); drawQuote(); } };
  $('qo').onchange = async e => {
    const id = e.target.value; if (!id) return;
    const o = await api('pakkumised/' + id);
    Object.assign(SG.meta, { klient: o.kl || SG.meta.klient, kontakt: o.ki || SG.meta.kontakt, objekt: o.nm || SG.meta.objekt });
    drawQuote();
  };
  if ($('q_est')) $('q_est').onclick = () => {
    const set = (re, v) => { const x = SG.extras.find(e => re.test(e.teenus)); if (x) x.kogus = v; };
    set(/^post/i, SG.postid); set(/^vundament|^alus/i, SG.postid); set(/^klamber/i, SG.postidelMarke * 2); set(/^paigaldus/i, SG.postid);
    toast('Post, vundament, klambrid (2 märgi kohta) ja paigaldus täidetud hinnanguga – kontrolli.'); drawQuote();
  };
  $('q_quick').onchange = e => { const t = e.target.value; if (!t) return; const last = ((SG.mem && SG.mem.hinnad && SG.mem.hinnad.lisad) || DEFAULT_EXTRAS).find(x => x.teenus === t) || {}; SG.extras.push({ teenus: t, mood: last.mood || '', materjal: last.materjal || '', kogus: /^(Post|Vundament|Paigaldus|Demontaaž)/.test(t) && SG.postid ? SG.postid : 1, hind: last.hind || 0 }); drawQuote(); };
  $('q_add').onclick = () => { SG.extras.push({ teenus: '', mood: '', materjal: '', kogus: 1, hind: 0 }); drawQuote(); };
  $('q_dl').onclick = async () => {
    const items = lines.map(l => ({ kood: l.kood, variant: l.variant, teenus: SG.q[l.key].teenus, mood: SG.q[l.key].mood, materjal: SG.q[l.key].materjal, kogus: l.kogus, hind: num(SG.q[l.key].hind) }))
      .concat(SG.extras.filter(x => num(x.kogus) > 0 && x.teenus).map(x => ({ kood: '', teenus: x.teenus, mood: x.mood, materjal: x.materjal, kogus: num(x.kogus), hind: num(x.hind) })));
    if (!items.length) { toast('Pakkumises pole ridu.'); return; }
    const b = $('q_dl'); b.disabled = true;
    try {
      const r = await fetch('/api/margid/pakkumine', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ items, meta: SG.meta, lisad: SG.extras.map(({ teenus, mood, materjal, hind }) => ({ teenus, mood, materjal, hind })) }) });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Viga ' + r.status); }
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = `Hinnapakkumine_${(SG.meta.nr || '')}${SG.meta.objekt ? '_' + SG.meta.objekt : ''}.xlsx`.replace(/[\\/:*?"<>|]+/g, '_'); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Hinnapakkumine salvestatud. Hinnad jäid meelde.');
      if (/^\d+$/.test(String(SG.meta.nr))) { SG.meta.nr = String(+SG.meta.nr + 1); SG.mem = null; await quoteMem(); }
    } catch (er) { toast('Viga: ' + er.message); }
    finally { const bb = $('q_dl'); if (bb) bb.disabled = false; }
  };
}

// ---------- sisselogimine, esimene admin, parooli taastamine ----------
function authShell(inner) { $('nav').hidden = true; document.querySelector('nav.me').hidden = true; document.body.classList.add('auth'); if ($('sub')) $('sub').hidden = true; app.innerHTML = `<div class="card login"><picture><source srcset="logo-hele.png" media="(prefers-color-scheme: dark)"><img class="login-logo" src="logo.png" alt="RPE"></picture>${inner}</div>`; }
function showLogin(msg) {
  authShell(`<form id="lf"><h2>Logi sisse</h2>${msg ? `<p class="note">${esc(msg)}</p>` : ''}
    <label>E-post<input type="email" id="lem" autocomplete="username" required autofocus></label>
    <label style="margin-top:10px">Parool<input type="password" id="lpw" autocomplete="current-password" required></label>
    <p class="hint" id="lerr" style="color:var(--red)"></p><button class="pri" style="width:100%">Sisene</button>
    <p class="hint" style="margin-top:14px;text-align:center"><a href="#" id="lforgot">Unustasid parooli?</a></p></form>`);
  $('lf').onsubmit = async e => {
    e.preventDefault();
    try { await api('login', { method: 'POST', body: { email: $('lem').value, password: $('lpw').value } }); if (/^#\/taasta/.test(location.hash)) location.hash = '#/'; await boot(); }
    catch (er) { $('lerr').textContent = er.message; }
  };
  $('lforgot').onclick = e => { e.preventDefault(); showForgot($('lem').value); };
}
function showForgot(email) {
  authShell(`<form id="ff"><h2>Parooli taastamine</h2><p class="hint">Sisesta oma e-post. Saadame sinna lingi, millega saad uue parooli määrata.</p>
    <label>E-post<input type="email" id="fem" value="${esc(email || '')}" required autofocus></label>
    <p class="hint" id="ferr"></p><button class="pri" style="width:100%">Saada link</button>
    <p class="hint" style="margin-top:14px;text-align:center"><a href="#" id="fback">← Tagasi sisselogimisse</a></p></form>`);
  $('fback').onclick = e => { e.preventDefault(); showLogin(); };
  $('ff').onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
    try { const r = await api('unustasin', { method: 'POST', body: { email: $('fem').value } }); $('ferr').style.color = ''; $('ferr').textContent = r.teade + ' Vaata ka rämpsposti kausta.'; }
    catch (er) { $('ferr').style.color = 'var(--red)'; $('ferr').textContent = er.message; }
    finally { b.disabled = false; }
  };
}
function showReset(token) {
  authShell(`<form id="rf"><h2>Määra uus parool</h2>
    <label>Uus parool (vähemalt 8 märki)<input type="password" id="rp1" autocomplete="new-password" minlength="8" required autofocus></label>
    <label style="margin-top:10px">Korda parooli<input type="password" id="rp2" autocomplete="new-password" required></label>
    <p class="hint" id="rerr" style="color:var(--red)"></p><button class="pri" style="width:100%">Salvesta ja logi sisse</button></form>`);
  $('rf').onsubmit = async e => {
    e.preventDefault();
    if ($('rp1').value !== $('rp2').value) { $('rerr').textContent = 'Paroolid ei ühti.'; return; }
    try { await api('taasta', { method: 'POST', body: { token, password: $('rp1').value } }); location.hash = '#/'; toast('Parool on määratud.'); await boot(); }
    catch (er) { $('rerr').textContent = er.message; }
  };
}
function showSetup(oldPw, pakett) {
  if (pakett && !oldPw) return authShell(`<h2>Admin puudub</h2><p class="hint" style="text-align:center">Turvalisuse huvides luuakse admin ainult Synology DSM-is, mitte veebis.</p>
    <ol class="steps"><li>Ava DSM-is <b>Package Center</b> → <b>Manual Install</b>.</li><li>Vali sama RPE Pakkumiste SPK fail.</li><li>Viisardis sisesta admini nimi, e-post ja parool.</li><li>Pärast paigaldust ava see leht uuesti ja logi sisse.</li></ol>
    <button class="pri" style="width:100%" onclick="location.reload()">Kontrolli uuesti</button>`);
  authShell(`<form id="sf1"><h2>Loo admin kasutaja</h2><p class="hint">Rakendusel pole veel kasutajaid. Esimene kasutaja on admin: tema saab lisada teisi kasutajaid ja muuta seadeid.</p>
    ${oldPw ? '<label>Senine rakenduse parool<input type="password" id="sold" required></label>' : ''}
    <label style="margin-top:10px">Nimi<input id="snm" required autofocus></label>
    <label style="margin-top:10px">E-post<input type="email" id="sem" required autocomplete="username"></label>
    <label style="margin-top:10px">Parool (vähemalt 8 märki)<input type="password" id="sp1" minlength="8" required autocomplete="new-password"></label>
    <label style="margin-top:10px">Korda parooli<input type="password" id="sp2" required autocomplete="new-password"></label>
    <p class="hint" id="serr" style="color:var(--red)"></p><button class="pri" style="width:100%">Loo admin ja logi sisse</button></form>`);
  $('sf1').onsubmit = async e => {
    e.preventDefault();
    if ($('sp1').value !== $('sp2').value) { $('serr').textContent = 'Paroolid ei ühti.'; return; }
    try { await api('seadistus', { method: 'POST', body: { nimi: $('snm').value, email: $('sem').value, password: $('sp1').value, oldPassword: oldPw ? $('sold').value : undefined } }); await boot(); }
    catch (er) { $('serr').textContent = er.message; }
  };
}
$('logout').onclick = async () => { await api('logout', { method: 'POST' }); ME = null; showLogin(); };

// ---------- minu konto ----------
async function accountView() {
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Minu konto</h1>
  <form class="card" id="acf"><h2>Andmed</h2><div class="g"><label>Nimi<input name="nimi" value="${esc(ME.nimi)}"></label><label>E-post<input value="${esc(ME.email)}" disabled></label><label>Roll<input value="${ME.roll === 'admin' ? 'Admin' : 'Kasutaja'}" disabled></label></div>
    <button class="pri" style="margin-top:12px">Salvesta</button></form>
  <form class="card" id="apf"><h2>Muuda parooli</h2><div class="g"><label>Praegune parool<input type="password" name="old" autocomplete="current-password" required></label><label>Uus parool (vähemalt 8 märki)<input type="password" name="p1" autocomplete="new-password" minlength="8" required></label><label>Korda uut parooli<input type="password" name="p2" autocomplete="new-password" required></label></div>
    <p class="hint" style="margin-top:8px">Pärast parooli muutmist logitakse sinu teised seadmed välja.</p><button class="pri">Muuda parooli</button></form></div>`;
  $('acf').onsubmit = async e => { e.preventDefault(); const r = await api('mina', { method: 'PUT', body: { nimi: new FormData(e.target).get('nimi') } }); ME = r.kasutaja; navUser(); toast('Salvestatud.'); };
  $('apf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (f.get('p1') !== f.get('p2')) { toast('Uued paroolid ei ühti.'); return; }
    try { await api('mina', { method: 'PUT', body: { oldPassword: f.get('old'), newPassword: f.get('p1') } }); e.target.reset(); toast('Parool muudetud.'); } catch (er) { if (er.message !== 'login') toast(er.message); }
  };
}

// ---------- abi ----------
function helpView(open) {
  const sec = (id, title, body, show = true) => show ? `<details class="card" id="abi_${id}"${open === id ? ' open' : ''}><summary><h2 style="display:inline">${title}</h2></summary><div class="abi">${body}</div></details>` : '';
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Abi</h1>
  ${sec('pakkumine', 'Pakkumise koostamine päringust', `<ol>
    <li><b>Pakkumised → + Uus päringust</b>. Kleebi e-kirja tekst (kogu kirjavahetus, ka edasisaadetud osa) ja lisa manused: kululoend (.xlsx), eritingimused (.docx), seletuskiri ja joonised (.pdf).</li>
    <li>Programm leiab RH numbri(d), tähtaja, kliendi, tööde kestuse, teed ja kollased read kululoendis. Mitu hanget ühes kirjas → igaühest eraldi pakkumine.</li>
    <li>Kontrolli analüüsi (punased märkused ja <b>küsimused kliendile</b>), vajuta <b>Koosta pakkumine</b>. Kaaskiri ja täidetud kliendi kululoend tulevad pakkumise lehelt.</li>
    <li>Kui midagi jäi leidmata: <b>Logi</b> näitab, mida igast failist loeti ja miks.</li></ol>`, can('pakkumised'))}
  ${sec('margid', 'Märgiloendaja ja märkide hinnapakkumine', `<ol>
    <li><b>Märgid</b> → lae liikluskorralduse skeem (PDF). Tähised loetakse joonise tekstist; legend ja tiitliplokk jäetakse välja.</li>
    <li>Täpseim: AutoCADis <b>DATAEXTRACTION</b> → plokkide nimed ja kogused CSV/Excelina → lae sama koha peal. Tundmatu ploki nimele määra tähis üks kord – see jääb meelde.</li>
    <li>Kontrolli read, sisesta hinnad (jäävad meelde) ja <b>Laadi hinnapakkumine (Excel)</b> – täidetakse ettevõtte Exceli põhi.</li></ol>`, can('margid'))}
  ${sec('tooajad', 'Tööajad WhatsAppi gruppidest (ilma botita)', `<p>Töötab ilma igasuguse botita – piisab kord kuus vestluste eksportimisest.</p><ol>
    <li>Telefonis ava objekti grupp → <b>⋮ → Veel → Ekspordi vestlus</b> (Android) või grupi nimi → <b>Ekspordi vestlus</b> (iPhone) → <b>Ilma meediata</b>.</li>
    <li>Saada fail endale e-postiga või salvesta. Tee sama iga grupiga.</li>
    <li><b>Tööajad</b> → lohista .txt/.zip failid → kontrolli grupi (objekti) nimesid → <b>Loe sisse ja arvuta tunnid</b>.</li>
    <li>Punased read vajavad kontrolli (algus või lõpp puudub, kattuvad ajad, ainult kestus). Paranda lahtris – käsitsi muudetud rida ei kirjutata järgmisel impordil üle.</li>
    <li><b>Nimed</b>: seo sama inimese eri nimed („Aadu“, „Aadu Tamm“, telefoninumber) üheks; „-“ = mitte töötaja.</li>
    <li><b>Laadi Excel</b> – kokkuvõte töötajate ja objektide kaupa ning kõik vahetused koos algse sõnumiga.</li></ol>
    <p class="hint">Mida programm mõistab: „Alustan“, „Lõpetan“ (aeg sõnumi kellast või tekstist, nt „alustasin 7.30“), „19.00–00.00“, „Eile tegin 17–22“, „Aadu alustas kell 13“, „Aadu ja Mart alustasid 8.00“, „3.12 tegin 8–17“. Ei loe tööajaks: küsimusi, „homme…“, aadresse (Pärnu mnt 15–17), teede sulgemise aegu, lõunapausi. Sama kuu uuesti importimine asendab ainult selle vestluse ajavahemiku automaatsed read.</p>`, can('tooajad'))}
  ${sec('bot', 'Automaatne kogumine (bot) – valikuline', `<p>Bot pole kohustuslik: ilma selleta töötab kõik ülaltoodud ekspordi kaudu. Bot lisab ainult selle, et sõnumid jõuavad programmi ise. Seda <b>ei ole veel ehitatud</b>; valikud on:</p>
    <ul><li><b>Telegrami bot (soovitus)</b> – tasuta, lisatakse olemasolevasse Telegrami gruppi nagu liige, NAS-is ei pea porte avama ega domeeni olema. Töötajad kirjutavad gruppi nagu praegu.</li>
    <li><b>WhatsAppi ametlik Cloud API</b> – eraldi telefoninumber ja Meta ettevõtte konto; bot <b>ei saa olla tavalise WhatsAppi grupi liige</b>, töötajad saadaksid sõnumi botile otse („Alustan“). Vajab avalikku https-aadressi (nt Cloudflare Tunnel).</li>
    <li><b>Eraldi WhatsAppi kasutaja grupis</b> (telefon/WhatsApp Web, mis loeb kõiki gruppe) – tehniliselt võimalik, aga ainult mitteametlike tööriistadega; WhatsApp võib numbri blokeerida ja see on vastuolus WhatsAppi tingimustega, seega töökindlaks lahenduseks ei soovita. Ohutu variant: eraldi telefon, mis on gruppides, ja sealt kord kuus eksport (nagu ülal) – siis ei sõltu see töötajate telefonidest.</li></ul>
    <p class="hint">Enne automaatset kogumist teavita töötajaid, milleks gruppide sõnumeid kasutatakse (tööaja arvestus), kui kaua andmeid hoitakse ja kes neid näeb. Tööaegadele ligipääsu saab anda ainult valitud kasutajatele (Kasutajad → Ligipääs).</p>`, can('tooajad'))}
  ${sec('ai', 'Tehisaru (AI) lisamine – valikuline', `<p>Ilma tehisaruta töötab kõik reeglite põhjal. Tehisaru lisab parema arusaamise segastest kirjadest ja PDF-joonistest (loeb ka pildina olevaid lehti).</p><ol>
    <li><b>Seaded → Tehisaru</b> – seal on 3-sammuline juhend koos otselinkidega Claude Console'i (platform.claude.com): konto ja makseviis, API võtme loomine.</li>
    <li>Kleebi võti – programm kontrollib selle, valib mudeli, teeb testpäringu, salvestab ja lülitab tehisaru ise sisse.</li>
    <li>Edaspidi kasutab <b>Uus päringust</b> tehisaru automaatselt; kui see ei vasta, tehakse analüüs reeglite põhjal. Võtme saab igal ajal eemaldada.</li></ol>
    <p class="hint">Tehisaru kasutamisel saadetakse kirja tekst ja manused Anthropicu teenusesse analüüsiks. Võti hoitakse ainult NAS-is ega tule kunagi brauserisse tagasi. Seadistab admin.</p>`, isAdmin())}
  ${sec('kasutajad', 'Kasutajad ja ligipääs', `<ul><li><b>Kasutajad → Lisa kasutaja</b>: nimi, e-post ja linnukesed, millele ta ligi pääseb (nt ainult Märgiloendaja). Tööajad on vaikimisi suletud.</li>
    <li>Kutse e-postiga: kasutaja määrab ise parooli. E-posti saatmine seadistatakse <b>Seaded → E-post</b> (sh rakenduse aadress, mida linkides kasutatakse).</li>
    <li>Parool ununes → sisselogimise lehel „Unustasin parooli“ (kui e-post on seadistatud) või admin määrab uue.</li>
    <li><b>Varukoopia</b> (Seaded): lae regulaarselt alla – paketi eemaldamisel kustutab DSM andmed.</li></ul>`, isAdmin())}
  </div>`;
  if (open) { const el = $('abi_' + open); if (el) el.scrollIntoView(); }
}

// ---------- tööajad (admin) ----------
let TT = null, ttSaveT = null;
const hhmm = v => { const m = /^(\d{1,2})[:.]?(\d{2})?$/.exec(String(v || '').trim()); if (!m || +m[1] > 24 || +(m[2] || 0) > 59) return ''; return String(+m[1] % 24).padStart(2, '0') + ':' + (m[2] || '00'); };
const diffH = (a, b) => { if (!a || !b) return 0; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); let d = (h2 * 60 + m2) - (h1 * 60 + m1); if (d <= 0) d += 1440; return Math.round(d / 60 * 100) / 100; };
async function workView(id) {
  const part = id === 'import' || id === 'nimed' ? id : 'kuu';
  const list = await api('tooajad');
  if (part === 'import') return workImport(list);
  if (part === 'nimed') return workNames(list);
  const kuu = id || list.kuud[0] || today().slice(0, 7);
  TT = await api('tooajad/' + kuu); TT.kuu = kuu; TT.kuud = list.kuud;
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Tööajad – ${esc(kuuNimi(kuu))}</h1>
    <select id="tt_m" style="width:auto">${[...new Set([kuu, ...list.kuud])].sort().reverse().map(k => `<option value="${k}"${k === kuu ? ' selected' : ''}>${esc(kuuNimi(k))}</option>`).join('')}</select>
    <a class="btn" href="#/tooajad/import">+ Lae vestlused</a><a class="btn pri" href="/api/tooajad/${esc(kuu)}/xlsx">Laadi Excel</a></div>
  <div id="tt_body"></div></div>`;
  $('tt_m').onchange = e => { location.hash = '#/tooajad/' + e.target.value; };
  drawWork();
}
const KUUD = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const kuuNimi = k => { const [y, m] = String(k).split('-'); return KUUD[+m - 1] ? KUUD[+m - 1] + ' ' + y : k; };
function workImport(list) {
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Lae WhatsAppi vestlused</h1><a class="btn" href="#/abi/tooajad">Abi</a></div>
  <div class="card"><ol class="steps">
    <li><b>Ekspordi</b> iga objekti grupp: WhatsAppis ava grupp → ⋮ → Veel → <b>Ekspordi vestlus</b> (Android) või grupi nimi → <b>Ekspordi vestlus</b> (iPhone) → <b>Ilma meediata</b>.</li>
    <li><b>Lohista</b> saadud .txt või .zip failid siia (mitu korraga).</li>
    <li><b>Kontrolli</b> objektide (gruppide) nimesid ja vajuta „Loe sisse“. Tulemus avaneb kuu ülevaates.</li></ol>
    <div id="tt_drop" class="drop"><input type="file" id="tt_f" multiple accept=".txt,.zip" style="max-width:360px"><p class="hint" style="margin:8px 0 0">või lohista failid siia</p></div>
    <div id="tt_files"></div></div>
  ${list.kuud.length ? `<div class="card"><h2>Arvestatud kuud</h2><div class="chips">${list.kuud.map(k => `<a class="btn" href="#/tooajad/${esc(k)}">${esc(kuuNimi(k))}</a>`).join('')}</div></div>` : ''}</div>`;
  let picked = [];
  const showPicked = () => {
    $('tt_files').innerHTML = picked.length ? `<table style="margin-top:12px"><thead><tr><th>Fail</th><th>Objekt (grupp)</th><th></th></tr></thead><tbody>${picked.map((f, i) => `<tr><td>${esc(f.name)}</td><td><input data-tg="${i}" value="${esc(f.group)}"></td><td><button class="x" data-rm="${i}" aria-label="Eemalda">✕</button></td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:10px"><button class="pri" id="tt_go">Loe sisse ja arvuta tunnid</button><span class="saved" id="tt_st"></span></div>` : '';
    if (!picked.length) return;
    $('tt_files').oninput = e => { const i = e.target.dataset.tg; if (i !== undefined) picked[+i].group = e.target.value; };
    $('tt_files').onclick = e => { const b = e.target.closest('[data-rm]'); if (b) { picked.splice(+b.dataset.rm, 1); showPicked(); } };
    $('tt_go').onclick = async () => {
      $('tt_go').disabled = true; $('tt_st').textContent = 'Loen…';
      try {
        const files = await Promise.all(picked.map(f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, group: f.group, data: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f.file); })));
        const r = await api('tooajad/import', { method: 'POST', body: { files } });
        toast(`Loetud ${r.grupid.reduce((t, g) => t + g.sonumeid, 0)} sõnumit, ${r.vahetusi} vahetust.`);
        const k = r.kuud[0] ? r.kuud[0].kuu : (list.kuud[0] || ''); location.hash = '#/tooajad' + (k ? '/' + k : '');
      } catch (er) { if (er.message !== 'login') toast(er.message); $('tt_go').disabled = false; $('tt_st').textContent = ''; }
    };
  };
  const groupOf = n => n.replace(/^.*[\\/]/, '').replace(/\.(txt|zip)$/i, '').replace(/\s*\(\d+\)$/, '').replace(/^_?chat$/i, '').replace(/^(WhatsApp\S*\s+(chat|vestlus)\S*\s*(with|grupiga|kasutajaga|-)?\s*)/i, '').trim();
  const add = fl => { for (const f of fl) if (/\.(txt|zip)$/i.test(f.name)) picked.push({ name: f.name, file: f, group: groupOf(f.name) || 'Grupp' }); showPicked(); };
  $('tt_f').onchange = e => add([...e.target.files]);
  const dz = $('tt_drop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); add([...e.dataTransfer.files]); };
}
async function workNames(list) {
  const months = await Promise.all(list.kuud.slice(0, 6).map(k => api('tooajad/' + k).catch(() => ({ kirjed: [] }))));
  const al = (await api('tooajad/tootajad')).aliases || {};
  const raw = new Map();
  for (const m of months) for (const e of m.kirjed || []) { const r = e.raw || e.worker; if (!raw.has(r)) raw.set(r, 0); raw.set(r, raw.get(r) + (+e.hours || 0)); }
  for (const k of Object.keys(al)) if (!raw.has(k)) raw.set(k, 0);
  const names = [...raw.keys()].sort((a, b) => a.localeCompare(b));
  const targets = [...new Set(names.map(n => al[n] && al[n] !== '-' ? al[n] : n))].sort((a, b) => a.localeCompare(b));
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Töötajate nimed</h1>
  <div class="card"><p class="hint">Kui sama inimene on gruppides eri nimega (nt „Aadu“, „Aadu Tamm“, telefoninumber), kirjuta kõigile sama nimi. „-“ = pole töötaja (nt juhataja, kes ainult kirjutab) – tema tunde ei arvestata. Kehtib kõigil kuudel, ka varem imporditutel.</p>
    ${names.length ? `<div class="scroll"><table><thead><tr><th>Nimi vestluses</th><th class="n">Tunnid (viimased kuud)</th><th>Arvesta nime all</th></tr></thead><tbody>${names.map(w => `<tr><td>${esc(w)}</td><td class="n">${raw.get(w) ? (Math.round(raw.get(w) * 100) / 100).toLocaleString('et-EE') : ''}</td><td><input data-al="${esc(w)}" value="${esc(al[w] || '')}" placeholder="sama" style="max-width:240px" list="tt_wl"></td></tr>`).join('')}</tbody></table></div>
    <datalist id="tt_wl">${targets.map(w => `<option value="${esc(w)}">`).join('')}<option value="-"></datalist>
    <button class="pri" id="tt_als" style="margin-top:12px">Salvesta nimeseosed</button>` : '<p class="empty">Nimesid veel pole – lae esmalt vestlused.</p>'}</div></div>`;
  labelCells();
  if ($('tt_als')) $('tt_als').onclick = async () => {
    const cur = {}; document.querySelectorAll('[data-al]').forEach(i => { const v = i.value.trim(); if (v && v !== i.dataset.al) cur[i.dataset.al] = v; });
    await api('tooajad/tootajad', { method: 'PUT', body: { aliases: cur } }); toast('Nimeseosed salvestatud.'); workView('nimed');
  };
}
function ttSave() {
  clearTimeout(ttSaveT); const st = $('tt_sv'); if (st) st.textContent = 'Salvestamata…';
  ttSaveT = setTimeout(async () => { try { const r = await api('tooajad/' + TT.kuu, { method: 'PUT', body: { kirjed: TT.kirjed, ver: TT.ver } }); TT.ver = r.ver; const s2 = $('tt_sv'); if (s2) s2.textContent = 'Salvestatud'; } catch (e) { toast(e.status === 409 ? 'Keegi teine muutis vahepeal seda kuud – lae leht uuesti (sinu viimast muudatust ei salvestatud).' : 'Salvestamine ebaõnnestus: ' + e.message); } }, 700);
}
function drawWork() {
  const el = $('tt_body'); if (!el) return;
  const K = (TT.kirjed || []).filter(e => !e.peidetud);
  if (!K.length) { el.innerHTML = `<div class="card"><p class="empty">${esc(kuuNimi(TT.kuu))} kohta andmeid pole.<br><br><a class="btn pri" href="#/tooajad/import">Lae WhatsAppi vestlused</a></p></div>`; return; }
  const workers = [...new Set(K.map(e => e.worker))].sort((a, b) => a.localeCompare(b)), groups = [...new Set(K.map(e => e.group))].sort();
  const sum = (w, g) => Math.round(K.filter(e => e.worker === w && (!g || e.group === g)).reduce((t, e) => t + (+e.hours || 0), 0) * 100) / 100;
  const warns = K.filter(e => e.warn).length;
  const f = TT.filt || '';
  const rows = (TT.kirjed || []).map((e, i) => Object.assign({ i }, e)).filter(e => !e.peidetud).filter(e => !f || e.worker === f || (f === '!' && e.warn)).sort((a, b) => a.worker.localeCompare(b.worker) || a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)));
  const fh = n => (Math.round(n * 100) / 100).toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  el.innerHTML = `<div class="card"><h2>Kokkuvõte – ${esc(kuuNimi(TT.kuu))}</h2>
    <div class="scroll"><table class="stack"><thead><tr><th>Töötaja</th>${groups.map(g => `<th class="n">${esc(g)}</th>`).join('')}<th class="n">Kokku, h</th><th class="n">Päevi</th></tr></thead><tbody>${workers.map(w => `<tr><td><a href="#" data-fw="${esc(w)}">${esc(w)}</a>${K.some(e => e.worker === w && e.warn) ? ' <span class="badge b-kaotatud">kontrolli</span>' : ''}</td>${groups.map(g => `<td class="n">${sum(w, g) ? fh(sum(w, g)) : ''}</td>`).join('')}<td class="n"><b>${fh(sum(w))}</b></td><td class="n">${new Set(K.filter(e => e.worker === w && e.hours > 0).map(e => e.date)).size}</td></tr>`).join('')}
      <tr><td><b>Kokku</b></td>${groups.map(g => `<td class="n"><b>${fh(K.filter(e => e.group === g).reduce((t, e) => t + (+e.hours || 0), 0))}</b></td>`).join('')}<td class="n"><b>${fh(K.reduce((t, e) => t + (+e.hours || 0), 0))}</b></td><td></td></tr></tbody></table></div>
    ${warns ? `<p class="hint" style="color:var(--red);margin-top:10px">${warns} kirjet vajab kontrolli (puudub algus või lõpp, väga pikk vahetus vms). <a href="#" data-fw="!">Näita ainult neid</a></p>` : ''}</div>
  <div class="card"><div class="row" style="margin-bottom:8px"><h2 class="sp">Vahetused${f ? ' – ' + esc(f === '!' ? 'kontrollimist vajavad' : f) + ' <a href="#" data-fw="" style="font-size:14px">(näita kõiki)</a>' : ''}</h2><span class="saved" id="tt_sv"></span><button id="tt_add">+ Lisa käsitsi</button></div>
    <p class="hint">Muuda algust/lõppu – tunnid arvutatakse uuesti (üle südaöö arvestatakse). Tunde võib ka otse muuta. Punane = kontrolli.</p>
    <div class="scroll"><table class="stack" id="tt_t"><thead><tr><th>Töötaja</th><th>Objekt</th><th>Kuupäev</th><th>Algus</th><th>Lõpp</th><th class="n">Tunnid</th><th>Märkus / sõnum</th><th></th></tr></thead><tbody>${rows.map(e => `<tr data-i="${e.i}"${e.warn ? ' style="background:light-dark(#fdecea,#3a1c19)"' : ''}>
      <td><input data-k="worker" value="${esc(e.worker)}" style="min-width:120px"></td><td><input data-k="group" value="${esc(e.group)}" style="min-width:90px"></td>
      <td><input data-k="date" type="date" value="${esc(e.date)}"></td><td><input data-k="start" value="${esc(e.start)}" style="width:76px" placeholder="13:00"></td><td><input data-k="end" value="${esc(e.end)}" style="width:76px" placeholder="20:00"></td>
      <td class="n"><input data-k="hours" type="number" step="0.25" min="0" value="${esc(e.hours)}" style="width:80px"></td>
      <td>${e.warn ? `<b style="color:var(--red)">${esc(e.warn)}</b><br>` : ''}<input data-k="markus" value="${esc(e.markus || '')}" placeholder="märkus" style="min-width:140px"><div class="hint" style="margin:2px 0 0;font-size:12px">${esc((e.src || []).join(' · '))}</div></td>
      <td><button class="x" data-del="${e.i}" aria-label="Kustuta">✕</button></td></tr>`).join('')}</tbody></table></div></div>
  <div hidden>
    <div hidden><table><tbody id="tt_al">${[...new Set((TT.kirjed || []).map(e => e.raw || e.worker))].sort((a, b) => a.localeCompare(b)).map(w => { const sh = (TT.kirjed.find(e => (e.raw || e.worker) === w) || {}); const cur = sh.peidetud ? '-' : sh.worker !== w ? sh.worker : ''; return `<tr><td>${esc(w)}</td><td><input data-al="${esc(w)}" value="${esc(cur)}" placeholder="sama" style="max-width:220px" list="tt_wl"></td></tr>`; }).join('')}</tbody></table></div>
    <datalist id="tt_wl">${workers.map(w => `<option value="${esc(w)}">`).join('')}</datalist>
</div>
  <p class="hint">Sama inimese eri nimed saab siduda vahekaardil <a href="#/tooajad/nimed">Töötajate nimed</a>.</p>`;
  labelCells();
  el.onclick = async e => {
    const a = e.target.closest('[data-fw]'); if (a) { e.preventDefault(); TT.filt = a.dataset.fw; drawWork(); return; }
    const d = e.target.closest('[data-del]'); if (d) { TT.kirjed.splice(+d.dataset.del, 1); ttSave(); drawWork(); return; }
  };
  $('tt_t').oninput = e => {
    const tr = e.target.closest('tr'); const k = e.target.dataset.k; if (!tr || !k) return;
    const r = TT.kirjed[+tr.dataset.i]; r[k] = k === 'hours' ? num(e.target.value) : e.target.value; r.manual = true;
    if (k === 'start' || k === 'end') { const a = hhmm(r.start), b = hhmm(r.end); if (a && b) { r.hours = diffH(a, b); tr.querySelector('[data-k="hours"]').value = r.hours; r.warn = r.hours > 16 ? 'Üle 16 tunni – kontrolli.' : ''; } }
    ttSave();
  };
  $('tt_t').onchange = e => { const k = e.target.dataset.k; if (k === 'start' || k === 'end') { const v = hhmm(e.target.value); if (v) { e.target.value = v; TT.kirjed[+e.target.closest('tr').dataset.i][k] = v; ttSave(); } } };
  $('tt_add').onclick = () => { TT.kirjed.push({ worker: TT.filt && TT.filt !== '!' ? TT.filt : '', group: '', date: TT.kuu + '-01', start: '', end: '', hours: 0, manual: true, src: [], warn: '' }); ttSave(); drawWork(); };
}

// ---------- kasutajad (admin) ----------
const MOD_INFO = { pakkumised: 'Päringud, pakkumised, kaaskirjad', margid: 'Skeemidelt märkide lugemine ja märkide hinnapakkumine', tooajad: 'WhatsAppi tööaegade arvestus ja Excel', hinnakiri: 'Vahendite hindade vaatamine', logi: 'Päringute analüüside logi' };
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase() || '?';
const ago = d => { if (!d) return 'pole veel sisse loginud'; const m = (Date.now() - new Date(d)) / 60000; if (m < 2) return 'just praegu'; if (m < 60) return Math.round(m) + ' min tagasi'; if (m < 1440) return Math.round(m / 60) + ' h tagasi'; if (m < 2880) return 'eile'; return fmtDate(d); };
async function usersView() {
  const list = await api('kasutajad');
  const smtp = SET.smtpOk;
  const admins = list.filter(u => u.roll === 'admin').length;
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:6px"><h1 class="sp">Kasutajad</h1><button class="pri" id="u_new">+ Lisa kasutaja</button></div>
  <p class="hint" style="margin-bottom:18px">${list.length} kasutajat · ${admins} admin${admins === 1 ? '' : 'i'}. Admin pääseb kõikjale; tavakasutajale vali, milliseid osi ta näeb.${smtp ? '' : ' <a href="#/seaded/epost">Seadista e-post</a>, et saata kutseid ja parooli taastamise linke.'}</p>
  <div class="ulist">${list.map(u => `<div class="ucard${u.aktiivne ? '' : ' off'}" data-id="${esc(u.id)}">
      <div class="av${u.roll === 'admin' ? ' adm' : ''}">${esc(initials(u.nimi))}</div>
      <div class="uinfo"><div class="uname">${esc(u.nimi)}${u.id === ME.id ? ' <span class="hint" style="margin:0">(sina)</span>' : ''}</div><div class="umail">${esc(u.email)}</div>
        <div class="utags"><span class="badge ${u.roll === 'admin' ? 'b-adm' : 'b-mustand'}">${u.roll === 'admin' ? 'Admin' : 'Kasutaja'}</span>${!u.aktiivne ? '<span class="badge b-kaotatud">Välja lülitatud</span>' : u.paroolita ? '<span class="badge b-saadetud">Ootab parooli</span>' : ''}
        ${u.roll === 'admin' ? '<span class="mod all">Kõik osad</span>' : MODS.map(([m, t]) => (u.oigused || []).includes(m) ? `<span class="mod">${t}</span>` : '').join('') || '<span class="mod none">Ligipääs puudub</span>'}</div></div>
      <div class="umeta">${esc(ago(u.viimati))}</div>
      <button class="uedit" data-edit="${esc(u.id)}">Muuda</button></div>`).join('')}</div></div>
  <dialog id="udlg" class="dlg"></dialog>`;
  const byId = id => list.find(u => u.id === id);
  app.querySelector('.ulist').onclick = e => { const c = e.target.closest('.ucard'); if (c) openUser(byId(c.dataset.id)); };
  $('u_new').onclick = () => openUser(null);
  function openUser(u) {
    const isNew = !u; const self = u && u.id === ME.id;
    const d = $('udlg');
    const rights = isNew ? MODS.map(([m]) => m).filter(m => m !== 'tooajad') : (u.oigused || []);
    d.innerHTML = `<form method="dialog" id="uform">
      <div class="dhead">${isNew ? '<h2>Uus kasutaja</h2>' : `<div class="av${u.roll === 'admin' ? ' adm' : ''}">${esc(initials(u.nimi))}</div><div><h2 style="margin:0">${esc(u.nimi)}</h2><div class="hint" style="margin:0">${esc(u.email)}</div></div>`}<button type="button" class="dclose" aria-label="Sulge">✕</button></div>
      <div class="dbody">
        <div class="g2"><label>Nimi<input name="nimi" required value="${esc(u ? u.nimi : '')}"></label><label>E-post<input name="email" type="email" required value="${esc(u ? u.email : '')}"></label></div>
        <div class="dsec"><b>Roll</b><div class="seg" role="radiogroup">${[['kasutaja', 'Kasutaja', 'Näeb ainult valitud osi'], ['admin', 'Admin', 'Kõik osad, kasutajad ja seaded']].map(([v, t, h]) => `<label class="segopt"><input type="radio" name="roll" value="${v}"${(u ? u.roll : 'kasutaja') === v ? ' checked' : ''}${self ? ' disabled' : ''}><span><b>${t}</b><small>${h}</small></span></label>`).join('')}</div></div>
        <div class="dsec" id="u_rights"><b>Ligipääs</b><div class="mods">${MODS.map(([m, t]) => `<label class="modopt"><input type="checkbox" name="oig_${m}"${rights.includes(m) ? ' checked' : ''}><span class="sw"></span><span><b>${t}</b><small>${MOD_INFO[m]}</small></span></label>`).join('')}</div></div>
        ${isNew ? `<div class="dsec"><b>Parool</b>
          <label class="ck"><input type="radio" name="pw_mode" value="kutse"${smtp ? ' checked' : ' disabled'}>Saada kutse e-postiga – kasutaja määrab ise parooli${smtp ? '' : ' (e-post seadistamata)'}</label>
          <label class="ck"><input type="radio" name="pw_mode" value="pw"${smtp ? '' : ' checked'}>Määra parool ise</label>
          <input name="password" type="password" minlength="8" placeholder="Parool (vähemalt 8 märki)" autocomplete="new-password" style="margin-top:6px"></div>`
        : `<div class="dsec"><b>Konto</b>
          <label class="modopt"><input type="checkbox" name="aktiivne"${u.aktiivne ? ' checked' : ''}${self ? ' disabled' : ''}><span class="sw"></span><span><b>Aktiivne</b><small>Välja lülitatud kasutaja ei saa sisse logida</small></span></label>
          <div class="row" style="margin-top:10px"><button type="button" id="u_mail"${smtp ? '' : ' disabled title="E-post pole seadistatud"'}>${u.paroolita ? 'Saada kutse uuesti' : 'Saada parooli taastamise link'}</button><button type="button" id="u_pwb">Määra uus parool</button></div>
          <div class="row" id="u_pwrow" hidden style="margin-top:8px"><input type="password" id="u_pw" minlength="8" placeholder="Uus parool (vähemalt 8 märki)" autocomplete="new-password" style="max-width:260px"><span class="hint" style="margin:0">salvestub koos muudatustega</span></div></div>`}
      </div>
      <div class="dfoot">${!isNew && !self ? '<button type="button" class="dang" id="u_del">Kustuta kasutaja</button>' : ''}<span class="sp"></span><button type="button" class="dclose2">Tühista</button><button class="pri" type="submit">${isNew ? 'Lisa kasutaja' : 'Salvesta'}</button></div></form>`;
    const f = $('uform');
    const syncRole = () => { const adm = f.roll.value === 'admin'; $('u_rights').classList.toggle('dis', adm); $('u_rights').querySelectorAll('input').forEach(i => { i.disabled = adm; }); };
    f.addEventListener('change', e => { if (e.target.name === 'roll') syncRole(); });
    syncRole();
    const close = () => d.close();
    d.querySelector('.dclose').onclick = close; d.querySelector('.dclose2').onclick = close;
    d.onclick = e => { if (e.target === d) close(); };
    if ($('u_pwb')) $('u_pwb').onclick = () => { $('u_pwrow').hidden = false; $('u_pw').focus(); };
    if ($('u_mail')) $('u_mail').onclick = async () => { $('u_mail').disabled = true; try { await api('kasutajad/' + u.id + '/kutse', { method: 'POST' }); toast('Kiri saadetud: ' + u.email); } finally { $('u_mail').disabled = false; } };
    if ($('u_del')) $('u_del').onclick = async () => { const b = $('u_del'); if (!b.dataset.ok) { b.dataset.ok = 1; b.textContent = 'Kinnita kustutamine'; return; } await api('kasutajad/' + u.id, { method: 'DELETE' }); close(); toast('Kasutaja kustutatud.'); usersView(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(f); const roll = self ? u.roll : fd.get('roll');
      const oigused = MODS.map(([m]) => m).filter(m => fd.get('oig_' + m));
      try {
        if (isNew) {
          const kutse = fd.get('pw_mode') === 'kutse';
          if (!kutse && String(fd.get('password') || '').length < 8) { toast('Määra vähemalt 8-märgiline parool või saada kutse.'); return; }
          const r = await api('kasutajad', { method: 'POST', body: { nimi: fd.get('nimi'), email: fd.get('email'), roll, password: kutse ? '' : fd.get('password'), kutse, oigused } });
          toast(r.kiri === 'saadetud' ? 'Kasutaja lisatud, kutse saadetud.' : r.kiri ? 'Kasutaja lisatud. ' + r.kiri : 'Kasutaja lisatud.');
        } else {
          const body = { nimi: fd.get('nimi'), email: fd.get('email'), roll, oigused };
          if (!self) body.aktiivne = !!fd.get('aktiivne');
          const pw = $('u_pw') && $('u_pw').value; if (pw) body.password = pw;
          await api('kasutajad/' + u.id, { method: 'PUT', body }); toast('Salvestatud.');
          if (self) { ME = (await api('mina')).kasutaja; navUser(); }
        }
        close(); usersView();
      } catch (er) { if (er.message !== 'login') toast(er.message); }
    };
    d.showModal();
    setTimeout(() => f.nimi.focus(), 30);
  }
}

// ---------- nimekiri ----------
let filt = { q: '', st: '' };
async function listView() {
  const list = await api('pakkumised');
  app.innerHTML = `<div class="wrap">
    <div class="row" style="margin-bottom:16px"><h1 class="sp">Pakkumised</h1><a class="btn pri" href="#/uus">+ Uus pakkumine päringust</a></div>
    ${(() => { const td = today(); const soon = list.filter(o => ['mustand', 'saadetud'].includes(o.staatus) && o.dl && o.dl >= td && (new Date(o.dl) - new Date(td)) / 864e5 <= 7);
      const late = list.filter(o => o.staatus === 'mustand' && o.dl && o.dl < td);
      const sumOf = st => list.filter(o => o.staatus === st).reduce((t, o) => t + num(o.summa), 0);
      const tile = (lab, val, sub, st, cls = '') => `<button class="kpi${cls}" data-kpi="${st}"><small>${lab}</small><b>${val}</b><span>${sub}</span></button>`;
      return `<div class="kpis">${tile('Mustandid', list.filter(o => o.staatus === 'mustand').length, late.length ? `<em>${late.length} tähtaeg möödas</em>` : 'koostamisel', 'mustand')}${tile('Tähtaeg 7 päeva jooksul', soon.length, soon[0] ? esc(fmtDate(soon.sort((a, b) => a.dl.localeCompare(b.dl))[0].dl)) + ' lähim' : 'midagi pakilist pole', '', soon.length ? ' warnk' : '')}${tile('Saadetud, ootel', eur(sumOf('saadetud')), list.filter(o => o.staatus === 'saadetud').length + ' pakkumist', 'saadetud')}${tile('Võidetud', eur(sumOf('voidetud')), list.filter(o => o.staatus === 'voidetud').length + ' pakkumist', 'voidetud', ' good')}</div>`; })()}
    <div class="card"><div class="row" style="margin-bottom:12px"><input id="q" placeholder="Otsi objekti, hanke nr või klienti" style="flex:1 1 260px" value="${esc(filt.q)}">
      <div class="chips" id="chips">${[['', 'Kõik'], ...Object.entries(STAT), ['_trash', 'Kustutatud']].map(([k, v]) => `<button data-st="${k}" class="${filt.st === k ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <div class="row" id="selbar" style="margin-bottom:8px" hidden><span id="selcnt" class="hint" style="margin:0"></span><button class="dang" id="seldel">Kustuta valitud</button><button id="selnone">Tühista valik</button></div>
      <div class="scroll"><table class="list stack"><thead><tr><th style="width:36px"><input type="checkbox" id="selall" aria-label="Vali kõik"></th><th>Nr</th><th>Objekt</th><th>Klient</th><th>Tähtaeg</th><th>Staatus</th><th class="n">Summa</th></tr></thead><tbody id="tb"></tbody></table></div>
      <div id="sum" class="hint" style="margin-top:10px"></div></div></div>`;
  const sel = new Set(); let trash = null;
  app.querySelectorAll('[data-kpi]').forEach(b => { b.onclick = () => { const c = document.querySelector(`#chips [data-st="${b.dataset.kpi}"]`); if (c) c.click(); }; });
  const selUi = () => { $('selbar').hidden = !sel.size; $('selcnt').textContent = `Valitud ${sel.size}`; $('seldel').textContent = 'Kustuta valitud'; delete $('seldel').dataset.ok; };
  const draw = async () => {
    const q = filt.q.toLowerCase();
    const th = $('tb').closest('table').tHead.rows[0].cells; th[4].textContent = filt.st === '_trash' ? 'Kustutatud' : 'Tähtaeg'; th[5].textContent = filt.st === '_trash' ? '' : 'Staatus';
    document.querySelectorAll('#tb td[data-l]').forEach(td => td.removeAttribute('data-l'));
    if (filt.st === '_trash') {
      if (!trash) trash = await api('kustutatud');
      const rows = trash.filter(o => !q || [o.nr, o.nm, o.rh, o.kl].join(' ').toLowerCase().includes(q));
      $('tb').innerHTML = rows.length ? rows.map(o => `<tr><td></td><td>${esc(o.nr)}</td><td>${esc(o.rh ? 'RH ' + o.rh + ' · ' : '')}${esc(o.nm || 'Nimetu')}</td><td>${esc(o.kl)}</td><td>${o.kustutatud ? esc(fmtDate(new Date(o.kustutatud).toISOString())) : ''}</td><td><button data-restore="${esc(o.fail)}">Taasta</button></td><td class="n">${eur(num(o.summa))}</td></tr>`).join('') : `<tr><td colspan="7" class="empty">Kustutatud pakkumisi pole.</td></tr>`;
      $('sum').textContent = 'Kustutatud pakkumised jäävad serverisse; siit saad need tagasi tuua.'; $('selall').hidden = true; labelCells(); return;
    }
    $('selall').hidden = false;
    const rows = list.filter(o => (!filt.st || o.staatus === filt.st) && (!q || [o.nr, o.nm, o.rh, o.kl].join(' ').toLowerCase().includes(q)));
    $('tb').innerHTML = rows.length ? rows.map(o => {
      const late = o.dl && o.staatus === 'mustand' && o.dl < today();
      return `<tr data-id="${esc(o.id)}"><td><input type="checkbox" data-sel="${esc(o.id)}"${sel.has(o.id) ? ' checked' : ''} aria-label="Vali"></td><td>${esc(o.nr)}</td><td>${esc(o.rh ? 'RH ' + o.rh + ' · ' : '')}${esc(o.nm || 'Nimetu')}</td><td>${esc(o.kl)}</td><td class="${late ? 'late' : ''}">${esc(fmtDate(o.dl))}</td><td><span class="badge b-${esc(o.staatus)}">${esc(STAT[o.staatus] || o.staatus)}</span></td><td class="n">${eur(num(o.summa))}</td></tr>`;
    }).join('') : `<tr><td colspan="7" class="empty">Pakkumisi ei leitud.</td></tr>`;
    const won = list.filter(o => o.staatus === 'voidetud').reduce((s, o) => s + num(o.summa), 0);
    const open = list.filter(o => o.staatus === 'saadetud').reduce((s, o) => s + num(o.summa), 0);
    $('sum').textContent = `Kokku ${list.length} pakkumist · ootel ${eur(open)} · võidetud ${eur(won)}`;
    labelCells();
  };
  draw();
  $('q').oninput = e => { filt.q = e.target.value; draw(); };
  $('chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; filt.st = b.dataset.st; sel.clear(); selUi(); $('chips').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  $('tb').onclick = async e => {
    const rs = e.target.closest('[data-restore]');
    if (rs) { await api('kustutatud/' + encodeURIComponent(rs.dataset.restore), { method: 'POST' }); toast('Pakkumine taastatud.'); trash = null; list.splice(0, list.length, ...(await api('pakkumised'))); draw(); return; }
    const cb = e.target.closest('[data-sel]');
    if (cb) { cb.checked ? sel.add(cb.dataset.sel) : sel.delete(cb.dataset.sel); selUi(); return; }
    if (e.target.closest('td') && e.target.closest('td').cellIndex === 0) return;
    const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/p/' + tr.dataset.id;
  };
  $('selall').onchange = e => { document.querySelectorAll('[data-sel]').forEach(c => { c.checked = e.target.checked; e.target.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); }); selUi(); };
  $('selnone').onclick = () => { sel.clear(); $('selall').checked = false; draw(); selUi(); };
  $('seldel').onclick = async () => {
    const b = $('seldel');
    if (!b.dataset.ok) { b.dataset.ok = '1'; b.textContent = `Kinnita: kustuta ${sel.size} pakkumist`; setTimeout(() => { if ($('seldel')) selUi(); }, 4000); return; }
    for (const id of [...sel]) { try { await api('pakkumised/' + id, { method: 'DELETE' }); } catch (er) { /* jätka */ } }
    toast(`Kustutatud ${sel.size} – taastamiseks vali „Kustutatud“.`); sel.clear(); trash = null;
    list.splice(0, list.length, ...(await api('pakkumised'))); $('selall').checked = false; selUi(); draw();
  };
}

// ---------- redaktor ----------
const FIELDS = ['rh', 'kl', 'ki', 'email', 'dl', 'nm', 'tl', 'la', 'ku', 'km', 'ph', 'dh', 'hk', 'hh', 'br', 'kk', 'it', 'mk', 'ee', 'ei', 'markus', 'kysimused'];
const NUMF = ['ku', 'km', 'ph', 'dh', 'hk', 'hh', 'br', 'kk', 'it', 'mk'];
let C = null, saveT = null;

function scheduleSave() {
  $('svd').textContent = 'Salvestamata muudatused…';
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 700);
}
async function saveNow() {
  clearTimeout(saveT); saveT = null;
  if (!C) return;
  const cr = calc(C); C.summa = cr.tot; C.kl_rows.forEach((r, i) => { r.pp = cr.rows[i].pp; });
  try { const o = await api('pakkumised/' + C.id, { method: 'PUT', body: C }); C.updated = o.updated; const e = $('svd'); if (e) e.textContent = 'Salvestatud ' + new Date().toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }); }
  catch (e) { if (e.message !== 'login') toast(e.status === 409 ? e.message + ' Sinu viimast muudatust ei salvestatud.' : 'Salvestamine ebaõnnestus: ' + e.message); }
}
window.addEventListener('beforeunload', e => { if (saveT) { saveNow(); e.preventDefault(); } });

const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input data-f="${k}" type="${type}" value="${esc(C[k])}" ${extra}></label>`;

async function editView(id) {
  if (saveT) await saveNow();
  C = Object.assign(blankOffer(), await api('pakkumised/' + id));
  if (!Array.isArray(C.rent)) C.rent = [];
  if (!Array.isArray(C.kl_rows) || !C.kl_rows.length) C.kl_rows = [row70901()];
  app.innerHTML = `<div class="wrap">
  <div class="edhead noprint"><a class="btn" href="#/">← Nimekiri</a><h1>${esc(C.nr)}</h1>
    <select data-f="staatus" aria-label="Staatus">${Object.entries(STAT).map(([k, v]) => `<option value="${k}"${C.staatus === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
    <span class="saved" id="svd">Salvestatud</span></div>
  <div class="ed noprint"><div>
    <section class="card"><h2>Objekt ja päring</h2>
      <div class="g">${inp('rh', 'Hanke nr')}${inp('kl', 'Klient / peatöövõtja')}${inp('ki', 'Kontaktisik')}${inp('email', 'Kontakti e-post', 'email')}${inp('dl', 'Pakkumise tähtaeg', 'date')}${inp('tl', 'Tellija')}</div>
      <label style="margin-top:12px">Objekti nimetus<input data-f="nm" value="${esc(C.nm)}"></label>
      <div class="g" style="margin-top:12px">
        <label>Lahendus<select data-f="la">${['Sulgemine ja ümbersõit', 'Ajutised foorid', 'Eesõigusmärgid', 'Töömaa tähistus'].map(v => `<option${C.la === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
        ${inp('ku', 'Ehituse kestus, kuud', 'number', 'min="0" step="0.5"')}${inp('km', 'Kaugus baasist (üks suund), km', 'number', 'min="0"')}</div>
      <label style="margin-top:12px">Päringust leitud info ja märkused (kirja ei lähe)<textarea data-f="markus" rows="${Math.min(12, 2 + String(C.markus || '').split('\n').length)}">${esc(C.markus)}</textarea></label>
      ${C.allikas ? `<details style="margin-top:10px"><summary>Algne päring${C.allikas.failid && C.allikas.failid.length ? ' ja manused: ' + esc(C.allikas.failid.join(', ')) : ''}</summary><pre style="white-space:pre-wrap;font-size:13px;max-height:360px;overflow:auto">${esc(C.allikas.kiri)}</pre></details>` : ''}
    </section>
    <section class="card"><h2>Küsimused kliendile</h2><p class="hint">Üks rida = üks küsimus. Nupp koostab neist kirja, mille saad Outlooki kleepida.</p>
      <textarea data-f="kysimused" rows="${Math.min(12, 2 + String(C.kysimused || '').split('\n').length)}">${esc(C.kysimused)}</textarea>
      <div class="row" style="margin-top:10px"><button id="cpQ">Kopeeri küsimused kirjaks</button>${C.logId ? `<a class="btn" href="#/logi/${esc(C.logId)}">Analüüsi logi</a>` : ''}</div></section>
    <section class="card"><h2>Rendivahendid</h2><p class="hint">Kogus × kuuhind × kuud. Igal real võivad kuud olla erinevad.</p>
      <div class="scroll"><table class="stack" id="t_rent"><thead><tr><th>Vahend</th><th class="n">Kogus</th><th class="n">Kuud</th><th class="n">€/kuu</th><th class="n">Summa</th><th></th></tr></thead><tbody></tbody></table></div>
      <div class="row" style="margin-top:10px"><button id="addRent">+ Lisa vahend</button><button id="sugg">Asenda soovitusega lahenduse järgi</button></div></section>
    <section class="card"><h2>Töö, sõidud ja ühekordsed kulud</h2>
      <div class="g">${inp('ph', 'Paigaldus, töötunde', 'number', 'min="0"')}${inp('dh', 'Demontaaž, töötunde', 'number', 'min="0"')}${inp('hk', 'Hooldusi kuus', 'number', 'min="0" step="0.5"')}${inp('hh', 'Töötunde hoolduse kohta', 'number', 'min="0" step="0.5"')}${inp('br', 'Inimesi brigaadis', 'number', 'min="1"')}${inp('kk', 'Keskm. sõidukiirus, km/h', 'number', 'min="1"')}${inp('it', 'Infotahvleid, tk', 'number', 'min="0"')}${inp('mk', 'Juurdehindlus / riskivaru, %', 'number', 'min="0"')}</div>
      <div class="row" style="margin-top:12px;gap:24px"><label class="ck"><input type="checkbox" data-f="lkp"${C.lkp ? ' checked' : ''}>LK-projekti koostamine</label><label class="ck"><input type="checkbox" data-f="koo"${C.koo ? ' checked' : ''}>Kooskõlastamine</label></div>
    </section>
    <section class="card"><h2>Kululoendi read</h2><p class="hint">Kliendi vormi read. Rea 70901 hind arvutatakse ülalt. Linnukeseta rida = „ei paku“.</p>
      <div class="scroll"><table class="stack" id="t_kl"><thead><tr><th>Pakun</th><th>Art</th><th>Nimetus</th><th class="n">Maht</th><th>Ühik</th><th class="n">Ühikhind</th><th class="n">Summa</th><th></th></tr></thead><tbody></tbody></table></div>
      <button id="addKl" style="margin-top:10px">+ Lisa rida</button></section>
    <section class="card"><h2>Kaaskirja tekstid</h2><div class="g">
      <label>Eeldused (üks rida = üks punkt)<textarea data-f="ee" rows="5">${esc(C.ee)}</textarea></label>
      <label>Pakkumine ei sisalda<textarea data-f="ei" rows="5">${esc(C.ei)}</textarea></label></div></section>
  </div>
  <aside class="side">
    <div class="tot"><small>Pakkumine kokku, km-ta</small><div class="big" id="o_tot"></div><small id="o_vat"></small><div class="brk" id="o_brk"></div><div class="warn" id="o_warn"></div></div>
    <div class="card acts">
      <button class="pri" id="cpL">Kopeeri kaaskiri (Outlooki)</button>
      <button id="mail">Ava e-kiri</button>
      <button id="prn">Prindi / salvesta PDF</button>
      <button id="cpX">Kopeeri ühikhinnad Excelisse</button>
      ${C.xlsx ? '<button id="xls">Laadi täidetud kliendi kululoend (xlsx)</button>' : ''}
      <button id="csv">Laadi kululoend CSV-na</button>
      <button id="cpB">Kopeeri 70901 lahtikirjutus</button>
      <p class="hint" style="margin:0">Ühikhinnad tulevad ühe veeruna ridade järjekorras – kleebi kliendi vormil esimese rea „Ühikhind“ lahtrisse.</p>
    </div>
    <div class="card acts"><button id="dup">Tee koopia (uueks pakkumiseks)</button><button class="dang" id="del">Kustuta pakkumine</button></div>
  </aside></div>
  <h2 class="noprint" style="margin-top:8px">Kaaskiri</h2>
  <div class="paper" id="o_letter"></div></div>`;
  rentUI(); klUI(); out();

  app.oninput = e => {
    const t = e.target, d = t.dataset;
    if (d.f) C[d.f] = t.type === 'checkbox' ? t.checked : NUMF.includes(d.f) ? num(t.value) : t.value;
    else if (d.ri !== undefined) { C.rent[d.ri][d.k] = d.k === 'q' || d.k === 'm' ? num(t.value) : t.value; if (d.k === 'pid') rentUI(); }
    else if (d.ki !== undefined) { C.kl_rows[d.ki][d.k] = t.type === 'checkbox' ? t.checked : (d.k === 'q' || d.k === 'p') ? num(t.value) : t.value; }
    else return;
    out(); scheduleSave();
  };
  app.onchange = e => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') app.oninput(e); };
  app.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.dri !== undefined) { C.rent.splice(+d.dri, 1); rentUI(); out(); scheduleSave(); }
    else if (d.dki !== undefined) { C.kl_rows.splice(+d.dki, 1); klUI(); out(); scheduleSave(); }
  };
  $('addRent').onclick = () => { const first = PRICES.find(p => p.k === 'kuu'); C.rent.push({ pid: first ? first.id : '', q: 1, m: num(C.ku) || 1, nm: '' }); rentUI(); out(); scheduleSave(); };
  $('sugg').onclick = () => { C.rent = suggestRent(C.la, C.ku); rentUI(); out(); scheduleSave(); toast('Vahendid asendatud – kontrolli kogused.'); };
  $('addKl').onclick = () => { const i = C.kl_rows.findIndex(r => r.auto); C.kl_rows.splice(i < 0 ? C.kl_rows.length : i, 0, { on: true, art: '', nm: '', q: 1, u: 'tk', p: 0 }); klUI(); out(); scheduleSave(); };
  $('cpL').onclick = () => copyEl($('o_letter'));
  $('cpQ').onclick = () => {
    const qs = String(C.kysimused || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (!qs.length) { toast('Küsimusi pole.'); return; }
    copyText(`Tere${C.ki ? ' ' + String(C.ki).split(' ')[0] : ''}!\n\nTäname hinnapäringu eest${C.rh ? ' (RH ' + C.rh + ')' : ''}. Pakkumise koostamiseks palun täpsustage:\n\n${qs.map((x, i) => (i + 1) + '. ' + x).join('\n')}\n\n${SET.allkiri || ''}`);
  };
  $('prn').onclick = () => window.print();
  $('mail').onclick = () => {
    const subj = `RPE Liikluskorraldus OÜ hinnapakkumine – ${C.rh ? 'RH ' + C.rh + ' ' : ''}${C.nm}`.slice(0, 200);
    copyEl($('o_letter'));
    location.href = `mailto:${encodeURIComponent(C.email || '')}?subject=${encodeURIComponent(subj)}`;
    toast('Kiri on kopeeritud – kleebi see avanenud e-kirja (Ctrl+V).');
  };
  if ($('xls')) $('xls').onclick = async () => {
    await saveNow();
    try {
      const r = await fetch('/api/pakkumised/' + C.id + '/kululoend', { credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || ('Viga ' + r.status)); }
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = `${C.nr}_kululoend.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { toast('Kululoendit ei saanud teha: ' + e.message); }
  };
  $('cpX').onclick = () => copyText(calc(C).rows.map(x => x.on ? String(Math.round(x.pp * 100) / 100).replace('.', ',') : '').join('\n'));
  $('csv').onclick = () => {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`, f = v => String(Math.round(v * 100) / 100).replace('.', ',');
    const r = calc(C);
    const lines = [['Art', 'Nimetus', 'Maht', 'Ühik', 'Ühikhind', 'Maksumus'].map(q).join(';'), ...r.rows.map(x => [x.art, x.nm, x.on ? x.q : '', x.u, x.on ? f(x.pp) : 'ei paku', x.on ? f(x.s) : ''].map(q).join(';')), ['', 'Kokku km-ta', '', '', '', f(r.tot)].map(q).join(';')];
    download(`${C.nr}_kululoend.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('cpB').onclick = () => {
    const r = calc(C);
    copyText([`Ajutine liikluskorraldus – ${C.nr} ${C.rh} ${C.nm}`, ...C.rent.map(x => `${x.nm || P(x.pid).nm}: ${x.q} × ${x.m} kuud × ${eur(P(x.pid).p)} = ${eur(num(x.q) * num(x.m) * P(x.pid).p)}`),
      `Töö ja sõiduaeg: ${(r.workH + r.travelH).toFixed(1)} h = ${eur(r.labour)}`, `Transport: ${r.trips} sõitu, ${Math.round(r.drive)} km = ${eur(r.transport)}`,
      `Projekt, kooskõlastus, infotahvlid: ${eur(r.once)}`, `Juurdehindlus ${num(C.mk)}%: ${eur(r.mk)}`, `KOKKU 70901: ${eur(r.lk)}`].join('\n'));
  };
  $('dup').onclick = async () => {
    await saveNow();
    const d = clone(C); delete d.id; delete d.nr; d.staatus = 'mustand'; d.nm = d.nm + ' (koopia)';
    const o = await api('pakkumised', { method: 'POST', body: d }); toast('Koopia tehtud: ' + o.nr); location.hash = '#/p/' + o.id;
  };
  $('del').onclick = async () => {
    if (b_confirm !== C.id) { b_confirm = C.id; $('del').textContent = 'Vajuta uuesti kinnitamiseks'; setTimeout(() => { b_confirm = null; const e = $('del'); if (e) e.textContent = 'Kustuta pakkumine'; }, 4000); return; }
    clearTimeout(saveT); saveT = null;
    await api('pakkumised/' + C.id, { method: 'DELETE' }); C = null; toast('Kustutatud (jääb serveris kausta „kustutatud“).'); location.hash = '#/';
  };
}
let b_confirm = null;

function rentUI() {
  const opts = pid => PRICES.filter(p => p.k === 'kuu').map(p => `<option value="${esc(p.id)}"${p.id === pid ? ' selected' : ''}>${esc(p.nm)}</option>`).join('');
  $('t_rent').tBodies[0].innerHTML = C.rent.map((r, i) => `<tr><td><input data-ri="${i}" data-k="nm" value="${esc(r.nm)}" placeholder="Kirjeldus"><select data-ri="${i}" data-k="pid" style="margin-top:4px">${opts(r.pid)}</select></td>
    <td class="n"><input class="w-q" data-ri="${i}" data-k="q" type="number" min="0" value="${esc(r.q)}"></td><td class="n"><input class="w-q" data-ri="${i}" data-k="m" type="number" min="0" step="0.5" value="${esc(r.m)}"></td>
    <td class="n">${eur(P(r.pid).p)}</td><td class="n" id="rs${i}"></td><td><button class="x" data-dri="${i}" aria-label="Eemalda">✕</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Vahendeid pole lisatud.</td></tr>';
  labelCells();
}
function klUI() {
  $('t_kl').tBodies[0].innerHTML = C.kl_rows.map((r, i) => `<tr><td><input type="checkbox" data-ki="${i}" data-k="on"${r.on ? ' checked' : ''} aria-label="Pakun"></td>
    <td><input class="w-a" data-ki="${i}" data-k="art" value="${esc(r.art)}"></td><td><input data-ki="${i}" data-k="nm" value="${esc(r.nm)}" style="min-width:220px" title="${esc(r.nm)}"></td>
    <td class="n"><input class="w-q" data-ki="${i}" data-k="q" type="number" min="0" value="${esc(r.q)}"></td><td><input class="w-a" data-ki="${i}" data-k="u" value="${esc(r.u)}"></td>
    <td class="n">${r.auto ? '<span id="klauto"></span>' : `<input class="w-p" data-ki="${i}" data-k="p" type="number" min="0" step="0.01" value="${esc(r.p)}">`}</td>
    <td class="n" id="ks${i}"></td><td>${r.auto ? '' : `<button class="x" data-dki="${i}" aria-label="Eemalda">✕</button>`}</td></tr>`).join('');
  labelCells();
}
function out() {
  const r = calc(C), vat = num(SET.km);
  C.rent.forEach((x, i) => { const e = $('rs' + i); if (e) e.textContent = eur(num(x.q) * num(x.m) * P(x.pid).p); });
  r.rows.forEach((x, i) => { const e = $('ks' + i); if (e) e.textContent = x.on ? eur(x.s) : 'ei paku'; });
  if ($('klauto')) { const a = r.rows.find(x => x.auto); $('klauto').textContent = eur(a ? a.pp : r.lk); }
  $('o_tot').textContent = eur(r.tot);
  $('o_vat').textContent = `Koos km ${vat}%: ${eur(r.tot * (1 + vat / 100))} · pikendus ${eur(r.ext)}/kuu`;
  const parts = [['Vahendite rent', r.rent], ['Töö ja sõiduaeg', r.labour], ['Transport', r.transport], ['Projekt, kooskõlastus, tahvlid', r.once], ['Juurdehindlus', r.mk]];
  const mx = Math.max(1, ...parts.map(p => p[1]));
  $('o_brk').innerHTML = '<small>Rea 70901 lahtikirjutus</small>' + parts.map(([n, v]) => `<div><span>${n}</span><span>${eur(v)}</span><i><b style="width:${(v / mx * 100).toFixed(1)}%"></b></i></div>`).join('');
  const z = PRICES.filter(p => !num(p.p) && (p.id === 'too' || (p.id === 'km' && num(C.km)) || C.rent.some(x => x.pid === p.id) || (p.id === 'lkp' && C.lkp) || (p.id === 'koo' && C.koo) || (p.id === 'info' && num(C.it))));
  const z0 = C.kl_rows.filter(x => x.on && !x.auto && !num(x.p)).map(x => esc(x.art));
  $('o_warn').innerHTML = (z.length ? `Hinnakirjas puudub hind: ${z.map(p => esc(p.nm)).join(', ')}. <a href="#/hinnakiri" style="color:#fff">Ava hinnakiri</a><br>` : '') + (z0.length ? `Kululoendi ridadel ${z0.join(', ')} on hind 0 – sisesta ühikhind või võta linnuke ära („ei paku“).` : '');
  $('o_letter').innerHTML = letterHTML(r);
}
function letterHTML(r) {
  const c = C, vat = num(SET.km), lst = t => String(t || '').split('\n').map(s => s.trim()).filter(Boolean);
  const ee = [...lst(c.ee).map(esc), `Hooldus- ja kontrollkäike ${esc(num(c.hk))} korda kuus (kokku ${r.visits})`, `Rendi pikendamine ${eur(r.ext)} kuus (km-ta)`];
  const rows = r.rows.map(x => `<tr><td>${esc(x.art)}</td><td>${esc(x.nm)}</td><td style="text-align:right">${x.on ? esc(x.q) : ''}</td><td>${x.on ? esc(x.u) : ''}</td><td style="text-align:right;white-space:nowrap">${x.on ? eur(x.pp) : 'ei paku'}</td><td style="text-align:right;white-space:nowrap">${x.on ? eur(x.s) : ''}</td></tr>`).join('');
  const tr = SET.tingimused ? (/^https?:\/\//i.test(SET.tingimused) ? `<a href="${esc(SET.tingimused)}">${esc(SET.tingimused)}</a>` : esc(SET.tingimused)) : '';
  const autoRow = r.rows.find(x => x.auto && x.on);
  return `<p>Tere${c.ki ? ' ' + esc(String(c.ki).split(' ')[0]) : ''}!</p>
<p>Täname hinnapäringu eest. ${esc(SET.firma || 'RPE Liikluskorraldus OÜ')} esitab hinnapakkumise ${c.rh ? 'riigihanke ' + esc(c.rh) + ' ' : ''}${c.nm ? '„' + esc(c.nm) + '“ ' : ''}liikluskorraldustöödele.${c.tl ? ' Tellija: ' + esc(c.tl) + '.' : ''}${c.la ? ' Lahendus: ' + esc(String(c.la).toLowerCase()) + '.' : ''}</p>
<p style="font-size:13px;color:#555">Pakkumise nr ${esc(c.nr)}, ${fmtDate(c.kuupaev || today())}</p>
<table style="border-collapse:collapse"><tr><th>Art</th><th>Nimetus</th><th>Maht</th><th>Ühik</th><th>Ühikhind</th><th>Maksumus</th></tr>${rows}
<tr><td colspan="5"><b>Kokku (km-ta)</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot)}</b></td></tr>
<tr><td colspan="5">Käibemaks ${vat}%</td><td style="text-align:right;white-space:nowrap">${eur(r.tot * vat / 100)}</td></tr>
<tr><td colspan="5"><b>Kokku koos km-ga</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot * (1 + vat / 100))}</b></td></tr></table>
${autoRow ? `<p><b>Rida ${esc(autoRow.art)} sisaldab:</b> ajutise liikluskorralduse vahendite renti, paigaldust ja demontaaži, hooldust ja kontrollkäike${c.lkp ? ', liikluskorralduse projekti koostamist' : ''}${c.koo ? ', kooskõlastamist' : ''}${num(c.it) ? `, ehitusobjekti infotahvleid (${num(c.it)} tk)` : ''}.</p>` : ''}
<p><b>Eeldused:</b></p><ul>${ee.map(s => `<li>${s}</li>`).join('')}</ul>
${lst(c.ei).length ? `<p><b>Pakkumine ei sisalda:</b></p><ul>${lst(c.ei).map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
<p>Pakkumine kehtib ${esc(num(SET.kehtivus) || 30)} päeva.${tr ? ' Hinnapakkumise tingimused: ' + tr : ''}</p>
<p>${esc(SET.allkiri).replace(/\n/g, '<br>')}</p>`;
}

// ---------- uus pakkumine päringust ----------
const LA = ['Sulgemine ja ümbersõit', 'Ajutised foorid', 'Eesõigusmärgid', 'Töömaa tähistus'];
function suggestRent(la, ku, sulg) {
  const m = num(ku) || 3, s = num(sulg) || m;
  const has = id => PRICES.some(p => p.id === id);
  const R = (pid, q, mm, nm) => has(pid) ? [{ pid, q, m: mm, nm }] : [];
  if (la === 'Sulgemine ja ümbersõit') return [...R('tok', 8, s, 'Sulgemine, tõkkepiirded'), ...R('vil', 8, s, 'Vilkurid tõketel'), ...R('mark', 6, s, 'Sulgemismärgid mõlemal pool'), ...R('yms', 4, s, 'Ümbersõidu eelinfo ja skeemi tahvlid'), ...R('mark', 12, s, 'Ümbersõidu suunamärgid ristmikel'), ...(s < m ? R('mark', 4, m, 'Töömaa hoiatusmärgid') : [])];
  if (la === 'Ajutised foorid') return [...R('foor', 1, m, 'Ajutine foorikomplekt'), ...R('aku', 1, m, 'Foori toide'), ...R('mark', 8, m, 'Hoiatus- ja piirangumärgid'), ...R('tok', 6, m, 'Tõkkepiirded'), ...R('vil', 6, m, 'Vilkurid')];
  if (la === 'Eesõigusmärgid') return [...R('mark', 2, m, 'Eesõigusmärgid'), ...R('mark', 8, m, 'Hoiatus- ja piirangumärgid'), ...R('tok', 6, m, 'Tõkkepiirded'), ...R('vil', 6, m, 'Vilkurid')];
  return [...R('mark', 6, m, 'Töömaa märgid'), ...R('tok', 4, m, 'Tõkkepiirded'), ...R('vil', 4, m, 'Vilkurid')];
}
const row70901 = () => ({ on: true, art: '70901', nm: 'Ajutine liikluskorraldus (s.h. infotahvlid ja liikluskorraldusprojekt)', q: 1, u: 'kogusumma', p: 0, auto: true });
function blankOffer() {
  return { staatus: 'mustand', rh: '', kl: '', ki: '', email: '', dl: '', nm: '', tl: '', la: 'Töömaa tähistus', ku: 3, km: 0, ph: 8, dh: 6, hk: 4, hh: 1, br: 2, kk: 70, it: 2, mk: 0, lkp: true, koo: true, ee: '', ei: SET.ei_sisalda || '', markus: '', kysimused: '', rent: [], kl_rows: [row70901()], summa: 0 };
}
function buildOffer(g, files, text) {
  const o = blankOffer();
  for (const k of ['rh', 'nm', 'kl', 'ki', 'email', 'tl', 'dl']) if (g[k]) o[k] = g[k];
  if (g.ku) o.ku = g.ku;
  const docs = files.filter(f => f.doc).map(f => f.doc);
  const sulg = g.sulg || (docs.find(d => d.sulg) || {}).sulg;
  const ymb = g.ymbersoit_km || (docs.find(d => d.ymbersoit_km) || {}).ymbersoit_km;
  o.la = g.la !== 'Töömaa tähistus' ? g.la : ((docs.find(d => d.la) || {}).la || g.la);
  if (!o.nm) o.nm = (docs.find(d => d.nm) || {}).nm || '';
  const xl = files.find(f => f.kind === 'kululoend');
  if (xl) {
    // Ainult üks rida saab rea 70901 kogusumma (esimene 70901, muidu esimene „ajutine liikluskorraldus“)
    let ai0 = xl.kl.rows.findIndex(r => /^70901/.test(r.art)); if (ai0 < 0) ai0 = xl.kl.rows.findIndex(r => /ajutine liikluskorraldus/i.test(r.nm));
    o.kl_rows = xl.kl.rows.map((r, i) => ({ on: true, art: r.art, nm: r.nm, q: r.q, u: r.u, p: 0, xr: r.xr, auto: i === ai0 }));
    if (!o.kl_rows.some(r => r.auto)) o.kl_rows.push(row70901());
    o.xlsx = { fileId: xl.fileId, info: { sheetPath: xl.kl.sheetPath, col: xl.kl.col }, nimi: xl.name };
  }
  const ai = g.ai || null;
  if (ai && ai.kululoend_read && ai.kululoend_read.length) for (const r of o.kl_rows) { const a = ai.kululoend_read.find(x => String(x.art).replace(/\s/g, '') === String(r.art).replace(/\s/g, '')); if (a && !r.auto) r.on = a.pakume !== false; }
  o.rent = ai && ai.vahendid && ai.vahendid.length ? ai.vahendid : suggestRent(o.la, o.ku, sulg);
  o.ee = [`Ehituse kestus kuni ${num(o.ku)} kuud`, sulg ? `Liiklus on suletud / ümber suunatud kuni ${sulg} kuud` : '', ymb ? `Ümbersõidu pikkus ca ${ymb} km` : '', g.algus ? `Tööde algus: ${g.algus}` : '', 'Koguste aluseks on esialgne hinnang, täpsustub liikluskorralduse projekti koostamisel'].filter(Boolean).join('\n');
  const sent = ai ? [] : [...new Set([...(g.sentences || []), ...docs.flatMap(d => d.sentences || [])])];
  o.kysimused = (g.kysimused || []).join('\n');
  o.logId = IMP && IMP.logId;
  o.markus = [...(ai && ai.kokkuvote ? ['Kokkuvõte (tehisaru): ' + ai.kokkuvote] : []), ...(ai ? (ai.hoiatused || []).map(h => '⚠ ' + h) : []), ...(ai ? (ai.olulised || []).map(x => '• ' + x) : []), ...(g.found || []).filter(f => /^Ei leidnud|kaalu/.test(f)).filter(f => !(sulg && /sulgemise/.test(f))), ...sent.map(s => '• ' + s), ...(g.links || []).map(l => 'Link: ' + l), ai && ai.vahendid && ai.vahendid.length ? 'Vahendid soovitas tehisaru – kontrolli kogused üle ja lisa kaugus baasist.' : 'Vahendite kogused on soovituslikud – kontrolli üle ja lisa kaugus baasist.'].join('\n');
  o.kuupaev = today();
  o.allikas = { kiri: String(text || '').slice(0, 60000), failid: files.map(f => f.name) };
  try { o.summa = calc(o).tot; } catch (e) { /* hinnakiri laadimata */ }
  return o;
}

let IMP = null;
async function importView() {
  if (saveT) await saveNow();
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Uus pakkumine päringust</h1><a class="btn" href="#/abi/pakkumine">Abi</a></div>
  <div class="card"><h2>1. Kleebi päringu e-kiri</h2><p class="hint">Kopeeri Outlookist kogu kirjavahetus (Ctrl+A, Ctrl+C) ja kleebi siia. Kui ühes kirjas on mitu hanget, tehakse igaühe jaoks eraldi pakkumine.</p>
    <textarea id="im_txt" rows="12" placeholder="From: …&#10;Subject: …&#10;&#10;Tere …"></textarea></div>
  <div class="card"><h2>2. Lisa manused</h2><p class="hint">Lisa kõik päringu failid. Kululoendi (.xlsx) kollased read loetakse pakkumise ridadeks ja hiljem saad sama faili hindadega tagasi. Word (.docx), PDF ja .txt loetakse tekstina. Joonist (DWG) ja skaneeritud PDF-i ei loe – sealt kopeeri vajalik info alumisse kasti.</p>
    <input type="file" id="im_files" multiple accept=".xlsx,.xlsm,.docx,.txt,.pdf,.dwg">
    <label style="margin-top:12px">Lisatekst (nt joonise märkused või muu info)<textarea id="im_extra" rows="4"></textarea></label></div>
  <div class="row">${SET.hasAiKey && SET.ai_on ? '<label class="ck"><input type="checkbox" id="im_ai" checked>Kasuta tehisaru</label>' : ''}<button class="pri" id="im_go">Loe päring lahti</button><button id="im_blank">Alusta tühjalt</button><span class="saved" id="im_st"></span></div>
  <div id="im_res" style="margin-top:20px"></div></div>`;
  $('im_blank').onclick = async () => { const o = await api('pakkumised', { method: 'POST', body: blankOffer() }); location.hash = '#/p/' + o.id; };
  $('im_go').onclick = async () => {
    const text = $('im_txt').value, fl = [...$('im_files').files];
    if (!text.trim() && !fl.length && !$('im_extra').value.trim()) { toast('Kleebi kiri või lisa manus.'); return; }
    const totalSize = fl.reduce((s, f) => s + f.size, 0);
    if (totalSize > 80e6) { toast(`Failid kokku ${Math.round(totalSize / 1e6)} MB – lubatud kuni 80 MB.`); return; }
    $('im_go').disabled = true;
    $('im_st').textContent = $('im_ai') && $('im_ai').checked ? 'Loen ja analüüsin tehisaruga (kuni 1–2 min)…' : 'Loen…';
    const files = await Promise.all(fl.map(f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f); })));
    try { IMP = await api('parsi', { method: 'POST', body: { text, files, extra: $('im_extra').value, ai: !!($('im_ai') && $('im_ai').checked) } }); IMP.text = text; $('im_st').textContent = ''; drawImport(); }
    catch (e) { $('im_st').textContent = ''; if (e.message !== 'login') toast('Viga: ' + e.message); }
    finally { const b = $('im_go'); if (b) b.disabled = false; }
  };
}
function drawImport() {
  const G = IMP.groups;
  const field = (i, k, lab, type = 'text') => `<label>${lab}<input data-g="${i}" data-k="${k}" type="${type}" value="${esc(G[i][k] ?? '')}"></label>`;
  $('im_res').innerHTML = `<h2>Leitud ${G.length === 1 ? 'päring' : G.length + ' päringut'}</h2>
  <p class="hint">${IMP.ai && IMP.ai.kasutatud ? (IMP.ai.ok ? 'Analüüsis tehisaru + reeglid.' : `<span style="color:var(--red)">Tehisaru analüüs ebaõnnestus: ${esc(IMP.ai.viga)}</span> – kasutati ainult reegleid.`) : 'Analüüsisid reeglid (tehisaru pole sisse lülitatud).'} <a href="#/logi/${esc(IMP.logId)}">Vaata analüüsi logi</a></p>
  ${G.map((g, i) => `<div class="card"><label class="ck" style="margin-bottom:10px"><input type="checkbox" data-gon="${i}" checked><b>Loo pakkumine${g.rh ? ' – RH ' + esc(g.rh) : ''}</b></label>
    <div class="g">${field(i, 'rh', 'Hanke nr')}${field(i, 'kl', 'Klient')}${field(i, 'ki', 'Kontaktisik')}${field(i, 'email', 'E-post')}${field(i, 'dl', 'Tähtaeg', 'date')}${field(i, 'tl', 'Tellija')}${field(i, 'ku', 'Ehitusaeg, kuud', 'number')}${field(i, 'sulg', 'Sulgemine, kuud', 'number')}${field(i, 'ymbersoit_km', 'Ümbersõit, km', 'number')}
      <label>Lahendus<select data-g="${i}" data-k="la">${LA.map(v => `<option${g.la === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label></div>
    <label style="margin-top:12px">Objekt<input data-g="${i}" data-k="nm" value="${esc(g.nm)}"></label>
    ${(g.found || []).filter(f => /^Ei leidnud|kaalu/.test(f)).length ? `<p class="hint" style="color:var(--red);margin-top:10px">${g.found.filter(f => /^Ei leidnud|kaalu/.test(f)).map(esc).join(' · ')}</p>` : ''}
    ${g.ai && g.ai.kokkuvote ? `<p class="note" style="margin-top:10px">${esc(g.ai.kokkuvote)}</p>` : ''}
    <label style="margin-top:12px">Küsimused kliendile (muudetav)<textarea data-g="${i}" data-k="kysimused_t" rows="${Math.min(10, 2 + (g.kysimused || []).length)}">${esc((g.kysimused || []).join('\n'))}</textarea></label>
    ${g.sentences.length ? `<details style="margin-top:8px"><summary>Olulised laused kirjast (${g.sentences.length})</summary><ul>${g.sentences.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>` : ''}</div>`).join('')}
  ${IMP.files.length ? `<div class="card"><h2>Manused</h2><table class="stack"><thead><tr><th>Fail</th><th>Mida leidsin</th><th>Pakkumine</th></tr></thead><tbody>${IMP.files.map((f, j) => `<tr><td>${esc(f.name)}</td><td>${f.kind === 'kululoend' ? `Kululoend „${esc(f.kl.title)}“: ${f.kl.rows.length} kollast rida (${f.kl.rows.map(r => esc(r.art)).join(', ')})` : f.kind === 'doc' ? `Tekst: ${f.doc.sulg ? 'sulgemine kuni ' + f.doc.sulg + ' kuud, ' : ''}${f.doc.sentences.length} olulist lauset` : esc(f.note || '')}</td>
    <td>${f.kind === 'muu' ? '' : `<select data-fj="${j}" style="min-width:150px">${G.map((g, i) => `<option value="${i}"${f.guess === i ? ' selected' : ''}>${esc(g.rh ? 'RH ' + g.rh : 'Päring ' + (i + 1))}</option>`).join('')}</select>`}</td></tr>`).join('')}</tbody></table></div>` : ''}
  <button class="pri" id="im_make">Loo pakkumised</button>`;
  labelCells();
  $('im_res').oninput = e => { const d = e.target.dataset; if (d.g !== undefined && d.k === 'kysimused_t') { G[d.g].kysimused = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); return; } if (d.g !== undefined) G[d.g][d.k] = e.target.type === 'number' ? num(e.target.value) : e.target.value; if (d.fj !== undefined) IMP.files[d.fj].guess = +e.target.value; };
  $('im_res').onchange = e => { if (e.target.tagName === 'SELECT') $('im_res').oninput(e); };
  $('im_make').onclick = async () => {
    const made = []; const btn = $('im_make'); if (btn.disabled) return; btn.disabled = true;
    try {
      for (let i = 0; i < G.length; i++) {
        if (G[i].made || !document.querySelector(`[data-gon="${i}"]`).checked) continue;
        const o = await api('pakkumised', { method: 'POST', body: buildOffer(G[i], IMP.files.filter(f => f.kind !== 'muu' && f.guess === i), IMP.text) });
        G[i].made = o.id; made.push(o);
      }
    } catch (e) { btn.disabled = false; if (e.message !== 'login') toast('Pakkumise loomine ebaõnnestus: ' + e.message + (made.length ? ` (${made.length} on juba loodud)` : '')); return; }
    if (!made.length) { toast('Vali vähemalt üks päring.'); return; }
    IMP = null;
    toast(made.length === 1 ? 'Pakkumine loodud.' : `Loodud ${made.length} pakkumist.`);
    location.hash = made.length === 1 ? '#/p/' + made[0].id : '#/';
  };
}

// ---------- port ----------
async function portCard() {
  const el = $('portc'); if (!el) return;
  let d; try { d = await api('port'); } catch (e) { el.innerHTML = '<h2>Port</h2><p class="hint">Pordi infot ei saanud.</p>'; return; }
  el.innerHTML = `<h2>Port</h2><p class="hint">Rakendus töötab praegu pordil <b>${esc(d.praegune)}</b> (aadress <code>${esc(location.protocol + '//' + location.hostname)}:${esc(d.praegune)}</code>).${d.muudetav ? '' : ' Pordi salvestamine on võimalik ainult NAS-i paketis; Dockeris muuda porti docker-compose.yml failis.'}</p>
    <p class="hint" style="margin-bottom:6px">Vabad pordid – klõpsa valimiseks:</p>
    <div class="chips" id="pfree">${d.vabad.map(p => `<button type="button" data-p="${p}">${p}</button>`).join('') || '<span class="hint">Soovitatud pordid on kõik kasutusel – sisesta muu.</span>'}</div>
    <div class="row" style="margin-top:12px"><input id="pnew" type="number" min="1024" max="65535" placeholder="nt 8590" style="max-width:160px"><button type="button" id="pchk">Kontrolli</button><button type="button" class="pri" id="pset"${d.muudetav ? '' : ' disabled'}>Muuda porti</button><span class="saved" id="pst"></span></div>`;
  $('pfree').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; $('pnew').value = b.dataset.p; $('pst').textContent = `Port ${b.dataset.p} on vaba.`; };
  $('pchk').onclick = async () => { const p = num($('pnew').value); if (!p) return; const r = await api('port/kontroll?p=' + p); $('pst').textContent = r.vaba ? `Port ${p} on vaba.` : `Port ${p} on kasutusel või lubamatu (lubatud 1024–65535).`; };
  $('pset').onclick = async () => {
    const p = num($('pnew').value); if (!p) { toast('Vali või sisesta port.'); return; }
    $('pst').textContent = 'Vahetan…';
    try {
      await api('port', { method: 'PUT', body: { port: p } });
      const url = `${location.protocol}//${location.hostname}:${p}/#/seaded/susteem`;
      el.innerHTML = `<h2>Port</h2><p>Port on nüüd <b>${p}</b>. Uus aadress: <a href="${esc(url)}">${esc(url)}</a></p><p class="hint">Suunan ümber… Kui NAS-il on tulemüür, luba seal ka port ${p}. Ka DSM-i menüü ikoon kasutab uut porti pärast DSM-i lehe värskendamist.</p>`;
      setTimeout(() => { location.href = url; }, 2500);
    } catch (er) { $('pst').textContent = er.message; }
  };
}

// ---------- logi ----------
const logTabs = cur => `<div class="chips" style="margin-bottom:16px">${[['', 'Päringute analüüsid', true], ['tegevused', 'Tegevused (kes mida tegi)', isAdmin()], ['server', 'Serveri logi', isAdmin()]].filter(t => t[2]).map(([k, t]) => `<a class="btn${cur === k ? ' on' : ''}" href="#/logi${k ? '/' + k : ''}">${t}</a>`).join('')}</div>`;
async function logView(id) {
  if (saveT) await saveNow();
  if (id === 'tegevused') return auditView();
  if (id === 'server') return serverLogView();
  if (id) {
    const r = await api('logi/' + id);
    const st = (r.etapid || []).map(e => `<tr><td>${esc(e.etapp)}</td><td>${e.ok ? '✓' : '<b style="color:var(--red)">viga</b>'}</td><td class="n">${e.ms} ms</td><td>${esc(e.viga || '')}</td></tr>`).join('');
    const res = (r.tulemus || []).map(g => `<div class="card"><h2>${esc(g.rh ? 'RH ' + g.rh : 'Päring')}</h2>
      <table><tbody>${[['Objekt', g.nm], ['Klient', g.kl], ['Kontakt', [g.ki, g.email].filter(Boolean).join(', ')], ['Tellija', g.tl], ['Tähtaeg', fmtDate(g.dl)], ['Ehitusaeg, kuud', g.ku], ['Sulgemine, kuud', g.sulg], ['Lahendus', g.la]].map(([k, v]) => `<tr><td style="width:180px;color:var(--mut)">${k}</td><td>${v === undefined || v === null || v === '' ? '<b style="color:var(--red)">ei leitud</b>' : esc(v)}</td></tr>`).join('')}</tbody></table>
      ${(g.kysimused || []).length ? `<p><b>Küsimused:</b></p><ul>${g.kysimused.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}
      ${g.ai ? `<p><b>Tehisaru kokkuvõte:</b> ${esc(g.ai.kokkuvote)}</p>` : ''}</div>`).join('');
    const fl = ((r.sisend || {}).failid || []).map(f => `<tr><td>${esc(f.nimi)}</td><td>${esc(f.liik)}</td><td class="n">${Math.round((f.baite || 0) / 1024)} kB</td><td>${esc(f.markus)}${f.tekst ? `<details><summary>Loetud tekst</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:300px;overflow:auto">${esc(f.tekst)}</pre></details>` : ''}</td></tr>`).join('');
    app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><a class="btn" href="#/logi">← Logid</a><h1 class="sp">Analüüs ${esc(fmtDate(r.aeg))} ${esc(new Date(r.aeg).toLocaleTimeString('et-EE'))}</h1><button id="cpLog">Kopeeri logi (saatmiseks)</button></div>
      <div class="card"><h2>Etapid</h2><p class="hint">Kokku ${r.kestus_ms} ms. ${r.ai && r.ai.kasutatud ? `Tehisaru: ${r.ai.ok ? 'õnnestus' : 'ebaõnnestus – ' + esc(r.ai.viga)}${r.ai.tokenid ? ` (sisend ${r.ai.tokenid.input_tokens}, väljund ${r.ai.tokenid.output_tokens} tokenit)` : ''}` : 'Tehisaru ei kasutatud.'}</p>
      <div class="scroll"><table class="stack"><thead><tr><th>Etapp</th><th>Tulemus</th><th class="n">Aeg</th><th>Viga</th></tr></thead><tbody>${st}</tbody></table></div></div>
      <div class="card"><h2>Failid</h2><div class="scroll"><table class="stack"><thead><tr><th>Fail</th><th>Liik</th><th class="n">Suurus</th><th>Mida loeti</th></tr></thead><tbody>${fl || '<tr><td colspan="4" class="empty">Faile polnud.</td></tr>'}</tbody></table></div></div>
      ${res}
      <details class="card"><summary>Sisestatud e-kiri</summary><pre style="white-space:pre-wrap;font-size:13px">${esc((r.sisend || {}).kiri)}</pre></details>
      ${r.ai && r.ai.vastus ? `<details class="card"><summary>Tehisaru toorvastus</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(r.ai.vastus)}</pre></details>` : ''}</div>`;
    labelCells();
    $('cpLog').onclick = () => { const c = clone(r); if (c.sisend) c.sisend.failid = (c.sisend.failid || []).map(f => Object.assign({}, f, { tekst: f.tekst ? f.tekst.slice(0, 1500) : undefined })); copyText(JSON.stringify(c, null, 1)); };
    return;
  }
  const list = await api('logi');
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Logid</h1>${logTabs('')}
    <div class="card"><h2>Päringute analüüsid</h2><p class="hint">Iga „Loe päring lahti“ salvestatakse siia: mida leiti, mis jäi puudu ja kas tekkis vigu. Kui midagi tuli valesti, ava analüüs ja vajuta „Kopeeri logi“ – selle saad edasi saata.</p>
    <div class="scroll"><table class="list stack"><thead><tr><th>Aeg</th><th>Päringud</th><th>Tehisaru</th><th>Vead</th></tr></thead><tbody id="lt">${list.map(l => `<tr data-id="${esc(l.id)}"><td>${esc(fmtDate(l.aeg))} ${esc(new Date(l.aeg).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(l.kokkuvote)}</td><td>${l.ai ? 'jah' : ''}</td><td>${l.vead ? `<b style="color:var(--red)">${l.vead}</b>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Analüüse veel pole.</td></tr>'}</tbody></table></div></div>
</div>`;
  labelCells();
  $('lt').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/logi/' + tr.dataset.id; };
}
async function auditView() {
  const A = await api('logi/tegevused?n=2000');
  const users = [...new Set(A.map(r => r.k || '(sisselogimata)'))].sort();
  const acts = [...new Set(A.map(r => r.a))].sort();
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Logid</h1>${logTabs('tegevused')}
    <div class="card"><div class="row" style="margin-bottom:12px"><input id="au_q" placeholder="Otsi (nimi, tegevus, pakkumise nr…)" style="max-width:320px">
      <select id="au_u" style="width:auto"><option value="">Kõik kasutajad</option>${users.map(u => `<option>${esc(u)}</option>`).join('')}</select>
      <select id="au_a" style="width:auto"><option value="">Kõik tegevused</option>${acts.map(a => `<option>${esc(a)}</option>`).join('')}</select>
      <span class="sp"></span><span class="hint" style="margin:0" id="au_n"></span><button id="au_csv">Laadi CSV</button></div>
      <div class="scroll"><table class="stack"><thead><tr><th>Aeg</th><th>Kasutaja</th><th>Tegevus</th><th>Täpsemalt</th><th>IP</th></tr></thead><tbody id="au_t"></tbody></table></div></div></div>`;
  let rows = A;
  const draw = () => {
    const q = $('au_q').value.toLowerCase(), u = $('au_u').value, a = $('au_a').value;
    rows = A.filter(r => (!u || (r.k || '(sisselogimata)') === u) && (!a || r.a === a) && (!q || JSON.stringify(r).toLowerCase().includes(q)));
    $('au_n').textContent = `${rows.length} kirjet`;
    $('au_t').innerHTML = rows.slice(0, 800).map(r => `<tr${/ebaõnnestus|kustutatud|taastatud/i.test(r.a) ? ' class="hl"' : ''}><td style="white-space:nowrap">${esc(fmtDate(r.t))} ${esc(new Date(r.t).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}</td><td>${esc(r.k || '–')}</td><td><b>${esc(r.a)}</b></td><td>${esc(r.i)}</td><td class="hint" style="margin:0">${esc(r.ip)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Kirjeid pole.</td></tr>';
    labelCells();
  };
  $('au_q').oninput = draw; $('au_u').onchange = draw; $('au_a').onchange = draw;
  $('au_csv').onclick = () => {
    const c = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = '\ufeff' + ['Aeg;Kasutaja;E-post;Tegevus;Täpsemalt;IP'].concat(rows.map(r => [r.t, r.k, r.e, r.a, r.i, r.ip].map(c).join(';'))).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'tegevused-' + today() + '.csv'; a.click();
  };
  draw();
}
async function serverLogView() {
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Logid</h1>${logTabs('server')}
    <div class="card"><div class="row" style="margin-bottom:10px"><label class="ck"><input type="checkbox" id="sl_err">Ainult vead</label><input id="sl_q" placeholder="Otsi" style="max-width:240px"><span class="sp"></span><span class="hint" style="margin:0" id="sl_f"></span><button id="sl_r">Värskenda</button></div>
    <pre id="slp" class="logpre"></pre></div></div>`;
  let txt = '';
  const draw = () => {
    const q = $('sl_q').value.toLowerCase(), er = $('sl_err').checked;
    const lines = txt.split('\n').filter(l => (!er || /viga|error|ebaõnnestus|exception|fail/i.test(l)) && (!q || l.toLowerCase().includes(q)));
    $('slp').innerHTML = lines.map(l => /viga|error|ebaõnnestus|exception/i.test(l) ? `<span class="lerr">${esc(l)}</span>` : esc(l)).join('\n') || 'Ridu pole.';
    $('slp').scrollTop = $('slp').scrollHeight;
  };
  const load = async () => { const r = await api('logi/server'); txt = r.tekst; $('sl_f').textContent = r.fail ? 'Fail: ' + r.fail : 'Rakenduse mälust (viimased 600 rida)'; draw(); };
  $('sl_r').onclick = load; $('sl_q').oninput = draw; $('sl_err').onchange = draw;
  load();
}

// ---------- hinnakiri ----------
let prT = null;
async function pricesView() {
  if (saveT) await saveNow();
  PRICES = await api('hinnakiri');
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Hinnakiri</h1><span class="saved" id="psv"></span></div>
    <div class="card"><p class="hint">Ühikhinnad km-ta. Kehtivad kõikidele pakkumistele – muudatus mõjutab ka vanade pakkumiste arvutust, kui need uuesti avad. Punase äärisega hind on 0.</p>
    <div class="scroll"><table class="stack" id="t_pr"><thead><tr><th>Nimetus</th><th>Liik</th><th class="n">Hind, €</th><th></th></tr></thead><tbody></tbody></table></div>
    ${isAdmin() ? '<button id="addPr" style="margin-top:10px">+ Lisa hinnakirja rida</button>' : '<p class="hint" style="margin-top:10px">Hinnakirja saab muuta ainult admin.</p>'}</div></div>`;
  const draw = () => {
    $('t_pr').tBodies[0].innerHTML = PRICES.map((p, i) => `<tr><td><input data-pi="${i}" data-k="nm" value="${esc(p.nm)}"></td>
      <td><select data-pi="${i}" data-k="k"${p.fix ? ' disabled' : ''}>${Object.entries(KIND).map(([k, v]) => `<option value="${k}"${p.k === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
      <td class="n"><input class="w-p${num(p.p) ? '' : ' zero'}" data-pi="${i}" data-k="p" type="number" min="0" step="0.01" value="${esc(p.p)}"></td>
      <td>${p.fix ? '' : `<button class="x" data-dpi="${i}" aria-label="Eemalda">✕</button>`}</td></tr>`).join('');
    labelCells();
    if (!isAdmin()) $('t_pr').querySelectorAll('input,select,button').forEach(el => { el.disabled = true; });
  };
  draw();
  const save = () => { $('psv').textContent = 'Salvestamata…'; clearTimeout(prT); prT = setTimeout(async () => { await api('hinnakiri', { method: 'PUT', body: PRICES }); $('psv').textContent = 'Salvestatud'; }, 600); };
  app.oninput = e => { const d = e.target.dataset; if (d.pi === undefined) return; const p = PRICES[d.pi]; p[d.k] = d.k === 'p' ? num(e.target.value) : e.target.value; if (d.k === 'p') e.target.classList.toggle('zero', !num(e.target.value)); save(); };
  app.onchange = e => { if (e.target.tagName === 'SELECT') app.oninput(e); };
  app.onclick = e => { const b = e.target.closest('[data-dpi]'); if (!b) return; PRICES.splice(+b.dataset.dpi, 1); draw(); save(); };
  if ($('addPr')) $('addPr').onclick = () => { PRICES.push({ id: 'u' + Math.random().toString(36).slice(2, 8), nm: 'Uus vahend', k: 'kuu', p: 0 }); draw(); save(); };
}

// ---------- haldus (DSM-i „Ava“ nupp) ----------
async function adminHome() {
  const h = await api('haldus');
  const chk = (ok, t, sub, href, lbl) => `<li class="${ok ? 'okk' : 'bad'}"><div><b>${t}</b><small>${sub}</small></div>${href ? `<a class="btn" href="${href}">${lbl}</a>` : ''}</li>`;
  const bkAge = h.varukoopia ? Math.floor((Date.now() - new Date(h.varukoopia)) / 864e5) : null;
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:6px"><h1 class="sp">Haldus</h1><a class="btn pri" href="#/">Ava programm →</a></div>
  <p class="hint" style="margin-bottom:18px">RPE Pakkumised ${esc(h.versioon)} · port ${esc(h.port)} · ${h.kasutajaid} kasutajat (${h.admine} admin${h.admine === 1 ? '' : 'i'}) · ${h.pakkumisi} pakkumist</p>
  <div class="hgrid">
    <div class="card"><h2>Minu admini konto</h2><form id="hf" class="hform">
      <label>Nimi<input name="nimi" value="${esc(ME.nimi)}" required></label>
      <label>E-post (kasutajanimi)<input name="email" type="email" value="${esc(ME.email)}" required></label>
      <label>Uus parool <span class="hint">(jäta tühjaks, kui ei muuda)</span><input name="newPassword" type="password" minlength="8" autocomplete="new-password"></label>
      <label>Praegune parool <span class="hint">(vajalik e-posti või parooli muutmiseks)</span><input name="oldPassword" type="password" autocomplete="current-password"></label>
      <div class="row"><button class="pri">Salvesta</button><span class="saved" id="hst"></span></div></form>
      <p class="hint" style="margin-top:12px">Unustasid admini parooli? DSM-is: <b>Package Center → Manual Install</b> → vali sama SPK fail → viisardis sisesta admini e-post ja uus parool. Andmed jäävad alles.</p></div>
    <div class="card"><h2>Turvalisus ja seisund</h2><ul class="hchk">
      ${chk(h.pakett, 'Admin luuakse ainult DSM-is', h.pakett ? 'Veebis ei saa keegi end ise adminiks teha.' : 'Rakendus ei tööta NAS-i paketina (Docker/arendus).', '', '')}
      ${chk(h.admine >= 1 && h.admine <= 3, 'Adminid: ' + h.admine, h.admine > 3 ? 'Adminiõigusi võiks olla vähematel.' : 'Kasutajatele anna ainult vajalikud osad.', '#/kasutajad', 'Kasutajad')}
      ${chk(h.smtp && h.app_url, 'E-post ' + (h.smtp ? 'seadistatud' : 'seadistamata'), h.smtp ? (h.app_url ? 'Kutsed ja parooli taastamine töötavad (' + esc(h.app_url) + ').' : 'Määra rakenduse aadress, muidu taastamislinke ei saadeta.') : 'Ilma e-postita ei saa kutseid ega taastamislinke saata.', '#/seaded/epost', 'E-post')}
      ${chk(bkAge !== null && bkAge <= 30, 'Varukoopia', bkAge === null ? 'Varukoopiat pole veel alla laaditud.' : 'Viimati ' + (bkAge ? bkAge + ' päeva tagasi' : 'täna') + '.', '#/seaded/susteem', 'Varukoopia')}
      ${chk(h.valesid7 < 10, 'Valed sisselogimised (7 päeva): ' + h.valesid7, h.valesid7 >= 10 ? 'Kontrolli tegevuste logi.' : 'Midagi kahtlast pole.', '#/logi/tegevused', 'Logi')}
      ${chk(h.ootel === 0, 'Kutsed ootel: ' + h.ootel, h.ootel ? 'Need kasutajad pole veel parooli määranud.' : 'Kõigil kasutajatel on parool.', h.ootel ? '#/kasutajad' : '', 'Vaata')}
      ${chk(h.ai, 'Tehisaru ' + (h.ai ? 'sees' : 'väljas'), h.ai ? 'Päringud analüüsitakse tehisaruga.' : 'Valikuline – töötab ka ilma.', '#/seaded/ai', 'Seadista')}
    </ul></div>
  </div></div>`;
  $('hf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target); const b = { nimi: f.get('nimi') };
    if (f.get('email').trim().toLowerCase() !== ME.email) b.email = f.get('email').trim();
    if (f.get('newPassword')) b.newPassword = f.get('newPassword');
    if ((b.email || b.newPassword) && !f.get('oldPassword')) { toast('Sisesta praegune parool.'); return; }
    b.oldPassword = f.get('oldPassword');
    const r = await api('mina', { method: 'PUT', body: b }); ME = r.kasutaja; navUser(); toast('Salvestatud.' + (b.newPassword ? ' Teised seadmed logiti välja.' : '')); adminHome();
  };
}

// ---------- tehisaru seadistus ----------
const CONSOLE = 'https://platform.claude.com';
function aiSetupHtml() {
  const on = SET.hasAiKey && SET.ai_on;
  const ext = (href, t, pri) => `<a class="btn${pri ? ' pri' : ''}" href="${href}" target="_blank" rel="noopener">${t} ↗</a>`;
  return `<div class="card aistat ${on ? 'ok' : SET.hasAiKey ? 'half' : 'none'}"><div class="aidot"></div><div class="sp"><b>${on ? 'Tehisaru on sisse lülitatud' : SET.hasAiKey ? 'Võti on olemas, aga tehisaru on välja lülitatud' : 'Tehisaru pole seadistatud'}</b>
      <div class="hint" style="margin:0">${on ? 'Mudel: ' + esc(SET.ai_model || '') + '. „Uus päringust“ kasutab seda automaatselt.' : 'Ilma tehisaruta töötab kõik reeglite põhjal. Tehisaru loeb lisaks segased kirjad ja PDF-joonised paremini läbi.'}</div></div>
      ${SET.hasAiKey ? '<button id="aitest">Testi ühendust</button>' : ''}<span class="saved" id="aist"></span></div>
    <div class="card"><h2>Seadistamine – 3 sammu</h2>
      <ol class="wiz">
        <li><div class="wn">1</div><div><b>Loo konto ja lisa makseviis</b>
          <p class="hint">Logi sisse Claude Console'i (Google'i konto või e-postiga; vana aadress console.anthropic.com suunab samale lehele). Ava <b>Billing</b> ja lisa kaart või osta krediiti – tasu käib kasutuse järgi. Soovi korral pane seal ka kuulimiit.</p>
          <div class="row">${ext(CONSOLE, 'Ava Claude Console')}${ext(CONSOLE + '/settings/billing', 'Ava Billing')}</div></div></li>
        <li><div class="wn">2</div><div><b>Loo API võti</b>
          <p class="hint">Ava <b>API keys</b> → <b>Create key</b> → nimeks nt „RPE NAS“ → <b>Create</b>. Kopeeri võti (algab <code>sk-ant-</code>) – seda näidatakse ainult üks kord.</p>
          <div class="row">${ext(CONSOLE + '/settings/keys', 'Ava API keys', true)}</div></div></li>
        <li><div class="wn">3</div><div><b>Kleebi võti siia – ülejäänu teeb programm ise</b>
          <p class="hint">Programm kontrollib võtit, valib parima mudeli, teeb testpäringu, salvestab ja lülitab tehisaru sisse. Võti jääb ainult NAS-i.</p>
          <div class="row"><input id="ai_key" type="password" autocomplete="off" placeholder="sk-ant-api03-…" style="flex:1 1 320px"><button class="pri" id="ai_go">Kontrolli ja seadista</button></div>
          <ul class="checks" id="ai_steps"></ul></div></li>
      </ol></div>
    <details class="card"><summary><h2 style="display:inline">Täpsemad seaded</h2></summary>
      <form id="af" style="margin-top:12px"><label class="ck"><input type="checkbox" name="ai_on"${SET.ai_on ? ' checked' : ''}${SET.hasAiKey ? '' : ' disabled'}>Kasuta tehisaru päringute analüüsimisel</label>
      <label style="margin-top:12px;max-width:420px">Mudel<select name="ai_model" id="ai_model"><option>${esc(SET.ai_model || 'claude-sonnet-5-5')}</option></select></label>
      <div class="row" style="margin-top:12px"><button class="pri">Salvesta</button>${SET.hasAiKey ? '<button type="button" class="dang" id="aidel">Eemalda võti</button>' : ''}<a class="btn" href="${CONSOLE}/settings/keys" target="_blank" rel="noopener">Halda võtmeid ↗</a></div></form></details>`;
}
function aiSetupInit() {
  const steps = (list, bad) => { $('ai_steps').innerHTML = (list || []).map(t => `<li class="okk">${esc(t)}</li>`).join('') + (bad ? `<li class="bad">${bad}</li>` : ''); };
  const go = async () => {
    const key = $('ai_key').value.trim(); if (!key) { $('ai_key').focus(); return; }
    $('ai_go').disabled = true; $('ai_steps').innerHTML = '<li class="run">Kontrollin võtit ja ühendust…</li>';
    try {
      const r = await fetch('/api/ai-seadista', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ key }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { steps(d.sammud, esc(d.error || 'Viga') + (d.raha ? ` <a href="${CONSOLE}/settings/billing" target="_blank" rel="noopener">Ava Billing ↗</a>` : '')); return; }
      steps(d.sammud); $('ai_key').value = ''; toast('Tehisaru on seadistatud ja sisse lülitatud.');
      SET = await api('seaded'); setTimeout(() => settingsView('ai'), 1800);
    } catch (e) { steps([], esc(e.message)); } finally { $('ai_go').disabled = false; }
  };
  $('ai_go').onclick = go;
  $('ai_key').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  // kleepimisel käivitub seadistus ise
  $('ai_key').addEventListener('paste', () => setTimeout(() => { if (/^sk-ant-\S{20,}$/.test($('ai_key').value.trim())) go(); }, 50));
  if (SET.hasAiKey) api('ai-mudelid').then(d => { if (!d.mudelid.length) return; $('ai_model').innerHTML = d.mudelid.map(m => `<option value="${esc(m.id)}"${m.id === SET.ai_model ? ' selected' : ''}>${esc(m.nimi)} (${esc(m.id)})</option>`).join(''); }).catch(() => {});
  $('af').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); SET = await api('seaded', { method: 'PUT', body: { ai_on: !!f.get('ai_on'), ai_model: f.get('ai_model') || SET.ai_model } }); toast('Salvestatud.'); settingsView('ai'); };
  if ($('aitest')) $('aitest').onclick = async () => { $('aist').textContent = 'Testin…'; try { const r = await api('ai-test', { method: 'POST' }); $('aist').textContent = `Töötab (${Math.round(r.ms / 100) / 10} s)`; } catch (er) { $('aist').textContent = 'Viga: ' + er.message; } };
  if ($('aidel')) $('aidel').onclick = async () => { SET = await api('seaded', { method: 'PUT', body: { ai_key_remove: true, ai_on: false } }); toast('Võti eemaldatud.'); settingsView('ai'); };
}

// ---------- seaded ----------
async function offerSettingsView() {
  if (saveT) await saveNow();
  SET = await api('seaded');
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Kaaskirja seaded</h1>
  <p class="hint" style="margin-top:-8px">Kehtivad kõikidele uutele pakkumistele: firma andmed, käibemaks, kehtivus, allkiri ja vaikimisi „ei sisalda“ tekst. Vahendite hinnad on vahekaardil <a href="#/hinnakiri">Hinnakiri</a>.</p>
  <form class="card" id="sf"><h2>Kaaskiri</h2><div class="g">
    <label>Firma nimi<input name="firma" value="${esc(SET.firma)}"></label>
    <label>Käibemaks, %<input name="km" type="number" min="0" value="${esc(SET.km)}"></label>
    <label>Pakkumine kehtib, päeva<input name="kehtivus" type="number" min="1" value="${esc(SET.kehtivus)}"></label>
    <label>Baasi aadress<input name="baas" value="${esc(SET.baas)}"></label>
    <label>Oma e-posti domeen<input name="domeen" value="${esc(SET.domeen)}" placeholder="rpe.ee"></label></div>
    <label style="margin-top:12px">Hinnapakkumise tingimuste link<input name="tingimused" value="${esc(SET.tingimused)}"></label>
    <div class="g" style="margin-top:12px"><label>Allkiri<textarea name="allkiri" rows="5">${esc(SET.allkiri)}</textarea></label>
    <label>„Ei sisalda“ vaikimisi uutel pakkumistel<textarea name="ei_sisalda" rows="5">${esc(SET.ei_sisalda)}</textarea></label></div>
    <button class="pri" style="margin-top:12px">Salvesta seaded</button></form></div>`;
  $('sf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); const b = Object.fromEntries(f); b.km = num(b.km); b.kehtivus = num(b.kehtivus); SET = await api('seaded', { method: 'PUT', body: b }); toast('Seaded salvestatud.'); };
}
async function mallView() {
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Märkide hinnapakkumise Exceli põhi</h1>
  <div class="card"><h2>Hinnapakkumise Exceli põhi</h2><p class="hint">Märgiloendaja hinnapakkumine tehakse selle põhja järgi: logo, rekvisiidid ja kokkuvõtte valemid jäävad, tabeli read täidetakse alates reast 15. Kui muudad põhja, hoia sama paigutust (Kood A, Teenus B–F, Mõõt G, Materjal H, Kogus I, Hind J, Summa K).</p>
    <div class="row"><a class="btn" href="/api/mall">Laadi praegune põhi alla</a><input type="file" id="mall_f" accept=".xlsx" style="max-width:300px"><button id="mall_up">Laadi üles uus põhi</button><button id="mall_rs">Taasta vaikimisi põhi</button></div></div></div>`;
  $('mall_up').onclick = async () => {
    const f = $('mall_f').files[0]; if (!f) { toast('Vali xlsx-fail.'); return; }
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
    try { await api('mall', { method: 'PUT', body: { data } }); SG.mem = null; toast('Uus põhi on kasutusel.'); } catch (er) { if (er.message !== 'login') toast(er.message); }
  };
  $('mall_rs').onclick = async () => { await api('mall', { method: 'DELETE' }); SG.mem = null; toast('Vaikimisi põhi taastatud.'); };
}
async function settingsView(part) {
  if (saveT) await saveNow();
  SET = await api('seaded');
  const title = { epost: 'E-post', ai: 'Tehisaru', susteem: 'Süsteem ja varukoopia' }[part] || 'Seaded';
  let body = '';
  if (part === 'ai') body = aiSetupHtml();
  else if (part === 'susteem') body = `<div class="card" id="portc"><h2>Port</h2><p class="hint">Laen…</p></div>
  <div class="card"><h2>Varukoopia</h2><p class="hint">Kogu andmekaust ühe zip-failina: pakkumised koos kliendi failidega, kustutatud pakkumised, kasutajad, tööajad, märkide mälu, Exceli põhi ja seaded (sh paroolide räsid ja võtmed – hoia turvaliselt). <b>NB! Paketi eemaldamisel kustutab DSM andmed</b> – lae enne varukoopia alla. Andmeid saab varundada ka Hyper Backupiga.</p>
    <div class="row"><a class="btn" href="/api/varukoopia">Laadi varukoopia alla</a><input type="file" id="bk_f" accept=".zip" style="max-width:300px"><button id="bk_go">Taasta varukoopiast</button><span class="saved" id="bk_st"></span></div></div>`;
  else body = `<form class="card" id="mf"><h2>E-post (parooli taastamine ja kutsed)</h2>
    <p class="hint">SMTP server, mille kaudu rakendus saadab kirju. Näiteks Zone: smtp.zone.eu, 465, SSL; Microsoft 365: smtp.office365.com, 587, STARTTLS (tenantis peab SMTP AUTH olema lubatud); Gmail: smtp.gmail.com, 465, rakenduse parooliga.</p>
    <div class="g"><label>SMTP server<input name="smtp_host" value="${esc(SET.smtp_host || '')}" placeholder="smtp.zone.eu"></label>
      <label>Port<input name="smtp_port" type="number" value="${esc(SET.smtp_port || '')}" placeholder="465"></label>
      <label>Krüpteerimine<select name="smtp_secure">${[['ssl', 'SSL/TLS (465)'], ['starttls', 'STARTTLS (587)'], ['none', 'Puudub (25)']].map(([k, v]) => `<option value="${k}"${(SET.smtp_secure || 'starttls') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Kasutajanimi<input name="smtp_user" value="${esc(SET.smtp_user || '')}" autocomplete="off"></label>
      <label>Parool ${SET.hasSmtpPass ? '(määratud – jäta tühjaks)' : ''}<input name="smtp_pass" type="password" autocomplete="new-password"></label>
      <label>Saatja aadress<input name="smtp_from" value="${esc(SET.smtp_from || '')}" placeholder="info@rpe.ee"></label></div>
    <label style="margin-top:12px">Rakenduse aadress kirjade linkides (tühjaks jättes kasutatakse brauseri aadressi)<input name="app_url" value="${esc(SET.app_url || '')}" placeholder="http://192.168.1.10:8573"></label>
    <label class="ck" style="margin-top:10px"><input type="checkbox" name="smtp_selfsigned"${SET.smtp_selfsigned ? ' checked' : ''}>Luba iseallkirjastatud sertifikaat (ainult sisevõrgu serveri puhul)</label>
    <div class="row" style="margin-top:12px"><button class="pri">Salvesta</button><input id="mtto" type="email" placeholder="Testkirja aadress" value="${esc(ME.email)}" style="max-width:240px"><button type="button" id="mtest">Saada testkiri</button><span class="saved" id="mst"></span></div></form>`;
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">${title}</h1>${body}</div>`;
  if (part === 'susteem') {
  $('bk_go').onclick = async () => {
    const f = $('bk_f').files[0]; if (!f) { toast('Vali varukoopia zip-fail.'); return; }
    if (!confirm('Taastamine kirjutab praegused andmed üle varukoopia omadega. Jätkata?')) return;
    $('bk_st').textContent = 'Taastan…';
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
    try { const r = await api('varukoopia/taasta', { method: 'POST', body: { data } }); $('bk_st').textContent = `Taastatud ${r.faile} faili.`; toast('Varukoopia taastatud – lae leht uuesti.'); } catch (er) { $('bk_st').textContent = ''; throw er; }
  };
    portCard();
  } else if (part === 'ai') {
    aiSetupInit();
  } else {
  $('mf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { SET = await api('seaded', { method: 'PUT', body: { smtp_host: f.get('smtp_host').trim(), smtp_port: num(f.get('smtp_port')) || '', smtp_secure: f.get('smtp_secure'), smtp_user: f.get('smtp_user').trim(), smtp_pass: f.get('smtp_pass') || '', smtp_from: f.get('smtp_from').trim(), app_url: f.get('app_url').trim(), smtp_selfsigned: !!f.get('smtp_selfsigned') } }); toast('E-posti seaded salvestatud.'); settingsView('epost'); }
    catch (er) { if (er.message !== 'login') toast(er.message); }
  };
  $('mtest').onclick = async () => { $('mst').textContent = 'Saadan…'; try { await api('smtp-test', { method: 'POST', body: { to: $('mtto').value } }); $('mst').textContent = 'Saadetud – kontrolli postkasti.'; } catch (er) { $('mst').textContent = 'Viga: ' + er.message; } };
  }
}

function navUser() {
  document.querySelector('nav.me').hidden = !ME; $('nav').hidden = !ME; document.body.classList.toggle('auth', !ME);
  if (!ME) return;
  $('nav_me').innerHTML = `${esc(ME.nimi)}${isAdmin() ? ' <span class="role">admin</span>' : ''}`;
  for (const a of document.querySelectorAll('#nav [data-sec]')) { const t = visTabs(a.dataset.sec); a.hidden = !t.length || (a.dataset.sec === 'set' && false); if (t.length) a.setAttribute('href', t[0][0]); }
}
async function boot() {
  const tm = /^#\/taasta\/([a-f0-9]{48})$/.exec(location.hash);
  const m = await api('mina');
  if (m.seadistus) return showSetup(m.vanaParool, m.pakett);
  if (tm) return showReset(tm[1]);
  if (!m.kasutaja) return showLogin();
  ME = m.kasutaja;
  [SET, PRICES] = await Promise.all([api('seaded'), can('hinnakiri') || can('pakkumised') ? api('hinnakiri').catch(() => []) : []]);
  navUser();
  route();
}
boot().catch(e => { if (e.message !== 'login') app.innerHTML = `<p class="pad">Serveriga ei saa ühendust: ${esc(e.message)}</p>`; });
})();
