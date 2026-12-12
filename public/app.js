'use strict';
(() => {
// ---------- abifunktsioonid ----------
const $ = id => document.getElementById(id);
const app = $('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const eur = n => (Math.round(n * 100) / 100).toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const clone = o => JSON.parse(JSON.stringify(o));
const KIND = { kuu: '€/tk/kuu', tk: '€/tk', h: '€/h', km: '€/km', m2: '€/m²' };
const STAT = { mustand: 'Mustand', saadetud: 'Saadetud', voidetud: 'Võidetud', kaotatud: 'Kaotatud' };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = s => s ? s.slice(0, 10).split('-').reverse().join('.') : '';

let toastT;
// Teade all keskel; veateated (Viga…, ebaõnnestus…) punase äärisega ja kauem nähtaval
function toast(t) {
  const e = $('toast'); const err = /^viga|ebaõnnestu|ei õnnestu|ei ühti|puudub|pole lubatud|sisesta|vali /i.test(String(t));
  e.textContent = t; e.classList.toggle('err', err); e.classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => e.classList.remove('show'), Math.min(9000, 2800 + String(t).length * 45 + (err ? 1500 : 0)));
}

async function api(path, opt = {}) {
  const r = await fetch('/api/' + path, { signal: opt.signal, method: opt.method || 'GET', headers: (opt.method || 'GET') !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: opt.body ? JSON.stringify(opt.body) : undefined, credentials: 'same-origin' });
  if (r.status === 401 && !['login', 'mina', 'seadistus', 'taasta', 'unustasin'].includes(path)) { ME = null; showLogin(); throw new Error('login'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || ('Viga ' + r.status)), { status: r.status, data: d });
  return d;
}

// Kopeerimine töötab ka http-aadressil (NAS-i kohtvõrgus), kus navigator.clipboard puudub
function copyEl(el) {
  const sel = getSelection(), rg = document.createRange();
  rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
  const ok = document.execCommand('copy'); sel.removeAllRanges();
  toast(ok ? 'Kopeeritud.' : 'Kopeerimine ei õnnestunud. Vali tekst ja kopeeri käsitsi.');
  return ok;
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
let SET = {}, PRICES = [], ME = null, PRICES_LIVE = null;
const isAdmin = () => !!(ME && ME.roll === 'admin');
// Osad, kuhu kasutaja ligi pääseb (admin määrab)
const MODS = [['pakkumised', 'Pakkumised'], ['margid', 'Märgiloendaja'], ['tooajad', 'Tööajad'], ['hinnakiri', 'Hinnakiri'], ['logi', 'Analüüsi logi'], ['portaal', 'Kliendiportaal'], ['toojaotus', 'Kaart: planeerija'], ['tookaart', 'Kaart: vaataja'], ['toojuht', 'Kaart: juht'], ['toolinn', 'Kaart: linn / tellija']];
const MAP_MODS = ['toojaotus', 'tookaart', 'toojuht', 'toolinn']; // kaardi tasemed: kasutaja saab neist ühe
const can = m => !!(ME && (ME.roll === 'admin' || (ME.oigused || []).includes(m)));
const cityOnly = () => !isAdmin() && can('toolinn');
const extCtx = () => ({ api, toast, esc, $, app, me: ME, smtpOk: !!SET.smtpOk }); // ext.js vaadetele
// Ülemine menüü = osad; iga osa all oma alamvahekaardid
const SECTIONS = {
  pak: { t: 'Pakkumised', tabs: [['#/', 'Nimekiri', () => can('pakkumised')], ['#/uus', 'Uus päringust', () => can('pakkumised')], ['#/hange', 'Hanke ülevaade', () => can('pakkumised')], ['#/kliendid', 'Kliendid', () => can('pakkumised')], ['#/statistika', 'Statistika', () => can('pakkumised')], ['#/hinnakiri', 'Hinnakiri', () => can('hinnakiri') || can('pakkumised')], ['#/pseaded', 'Kaaskirja seaded', () => isAdmin()]] },
  mar: { t: 'Märgiloend', tabs: [['#/margid', 'Skeemi lugemine', () => can('margid')], ['#/mall', 'Exceli mall', () => isAdmin()]] },
  too: { t: 'Töötajad', tabs: [['#/tooajad', 'Kuu ülevaade', () => can('tooajad')], ['#/tooajad/import', 'Impordi WhatsAppist', isAdmin], ['#/tooajad/nimed', 'Seo töötajate nimed', isAdmin], ['#/tooajad/hooldus', 'Hooldustööde reeglid', isAdmin], ['#/tooajad/reeglid', 'Reeglid', () => isAdmin()], ['#/tooajad/telegram', 'Telegram', () => isAdmin()]] },
  toop: { t: 'Kaart', tabs: [['#/toojaotus', 'Kaart', () => MAP_MODS.some(can)]] },
  por: { t: 'Portaal', tabs: [['#/portaal', 'Tellimused', () => can('portaal')], ['#/portaal/kliendid', 'Kliendid', () => can('portaal')], ['#/portaal/dokumendid', 'Dokumendid', () => can('portaal')], ['#/portaal/seaded', 'Seaded', () => can('portaal')]] },
  set: { t: 'Seaded', tabs: [['#/seaded', 'Ülevaade', () => isAdmin()], ['#/haldus', 'Rakenduse seisund', () => isAdmin()], ['#/kasutajad', 'Kasutajad', () => isAdmin()], ['#/seaded/epost', 'E-post', () => isAdmin()], ['#/seaded/paringud', 'Sissetulevad päringud', () => isAdmin()], ['#/seaded/teavitused', 'Teavitused', () => isAdmin()], ['#/seaded/ai', 'Tehisaru', () => isAdmin()], ['#/seaded/susteem', 'Varukoopiad ja uuendused', () => isAdmin()], ['#/logi', 'Logid', () => can('logi')]] }
};
const SECTION_OF = { haldus: 'set', '': 'pak', list: 'pak', p: 'pak', uus: 'pak', hange: 'pak', hinnakiri: 'pak', pseaded: 'pak', kliendid: 'pak', statistika: 'pak', margid: 'mar', mall: 'mar', tooajad: 'too', portaal: 'por', toojaotus: 'toop', kasutajad: 'set', seaded: 'set', logi: 'set' };
const visTabs = k => SECTIONS[k].tabs.filter(t => t[2]());
// „Aita mõista“: selgitavad tekstid (klass .aita ja .hint) on nähtavad, kui lüliti on sees. Vaikimisi sees; salvestub selles brauseris.
const aitaOn = () => { try { return localStorage.getItem('rpe_aita') !== '0'; } catch (e) { return true; } };
const applyAita = () => { document.body.classList.toggle('aita-off', !aitaOn()); document.querySelectorAll('.aita-cb').forEach(c => { c.checked = aitaOn(); }); };
const setAita = on => { try { localStorage.setItem('rpe_aita', on ? '1' : '0'); } catch (e) { /* privaatrežiim */ } applyAita(); };
document.addEventListener('change', e => { if (e.target.classList && e.target.classList.contains('aita-cb')) setAita(e.target.checked); });
applyAita();
// Isiklik menüü: osi (nt Pakkumised, Portaal) saab oma menüüst peita – õigused ei muutu, Seaded jäävad alati nähtavale. Salvestub selles brauseris.
const menuHidden = () => { try { const a = JSON.parse(localStorage.getItem('rpe_menu_peidus') || '[]'); return Array.isArray(a) ? a.filter(k => k !== 'set') : []; } catch (e) { return []; } };
const setMenuHidden = a => { try { localStorage.setItem('rpe_menu_peidus', JSON.stringify(a)); } catch (e) { /* privaatrežiim */ } };
const firstView = () => { for (const k of Object.keys(SECTIONS)) { const t = visTabs(k)[0]; if (t && k !== 'set' && !menuHidden().includes(k)) return t[0].slice(2); } for (const k of Object.keys(SECTIONS)) { const t = visTabs(k)[0]; if (t && k !== 'set') return t[0].slice(2); } return (visTabs('set')[0] || ['#/konto'])[0].slice(2); };
function drawSub(view) {
  const el = $('sub'); const k = SECTION_OF[view || ''];
  const cur0 = (a, on) => { a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); };
  document.querySelectorAll('#nav [data-sec]').forEach(a => cur0(a, a.dataset.sec === k));
  document.querySelectorAll('nav.me [data-nav]').forEach(a => cur0(a, view === a.dataset.nav));
  $('account-menu').open = false;
  $('nav_me').classList.toggle('on', view === 'konto' || view === 'abi');
  if (!k || !ME) { el.hidden = true; document.title = (view === 'abi' ? 'Abi – ' : view === 'konto' ? 'Minu konto – ' : '') + 'RPE Haldus'; return; }
  const cur = location.hash || '#/';
  const tabs = visTabs(k);
  const match = h => h === '#/' ? (view === '' || view === 'p' || view === 'list') : (cur === h || cur.startsWith(h + '/'));
  const act = tabs.filter(t => match(t[0])).sort((a, b) => b[0].length - a[0].length)[0];
  el.hidden = tabs.length < 2;
  const shown = k === 'set' ? tabs.filter(t => t[0].split('/').length === 2 || t === act) : tabs;
  el.innerHTML = `<div class="subin">${shown.map(t => `<a href="${t[0]}"${act === t ? ' class="on" aria-current="page"' : ''}>${esc(t[1])}</a>`).join('')}</div>`;
  document.title = (act && act[1] !== SECTIONS[k].t ? act[1] + ' · ' : '') + SECTIONS[k].t + ' – RPE Haldus';
  stripFocus(el.querySelector('.subin'));
}
// Päise kõrgus muutub vaadete, ekraanilaiuse ja brauseri suurenduse järgi.
const header = document.querySelector('.app-header');
new ResizeObserver(() => document.documentElement.style.setProperty('--toph', header.offsetHeight + 'px')).observe(header);
window.addEventListener('resize', () => stripFocus($('sub').querySelector('.subin')));
document.addEventListener('click', e => {
  const menu = $('account-menu');
  if (menu.open && !menu.contains(e.target)) menu.open = false;
});
$('account-menu').addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  e.preventDefault();
  $('account-menu').open = false;
  $('nav_me').focus();
});
// Kitsal ekraanil keritav menüüriba: aktiivne vahekaart nähtavale, servas hääbumine näitab, et ridu on veel
function stripFocus(s) {
  if (!s) return;
  const on = s.querySelector('.on');
  if (on && s.scrollWidth > s.clientWidth) s.scrollLeft = Math.max(0, on.offsetLeft - s.offsetLeft - (s.clientWidth - on.offsetWidth) / 2);
  const f = () => { s.classList.toggle('fl', s.scrollLeft > 2); s.classList.toggle('fr', s.scrollLeft + s.clientWidth < s.scrollWidth - 2); };
  if (!s.dataset.fx) { s.dataset.fx = 1; s.addEventListener('scroll', f, { passive: true }); }
  f();
}
const P = id => PRICES.find(p => p.id === id) || { p: 0, nm: '?' };

// ---------- arvutus ----------
// Arvutus, vaikimisi vahendid ja kaaskiri on failis calc.js (ühine testidega)
const RC = window.RPECalc;
const procurementDeadline = value => {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? String(value) : new Intl.DateTimeFormat('et-EE', { timeZone: 'Europe/Tallinn', dateStyle: 'medium', timeStyle: 'short' }).format(date);
};
function calc(c) { return RC.calc(c, PRICES); }

// ---------- salvestamata muudatuste hoiatus ----------
// Vaade registreerib LEAVE = { hash, msg(kind) }; msg tagastab hoiatuse teksti, kui midagi on salvestamata.
// kind: 'nav' (rakenduse sees teisele lehele) või 'unload' (leht suletakse / laaditakse uuesti).
let LEAVE = null;
function leaveOk() {
  if (!LEAVE || location.hash === LEAVE.hash) return true;
  const m = LEAVE.msg('nav');
  if (m && !confirm(m)) { history.replaceState(null, '', LEAVE.hash); drawSub((LEAVE.hash.replace(/^#\/?/, '').split('/')[0]) || ''); return false; }
  LEAVE = null; return true;
}
window.addEventListener('beforeunload', e => { const m = LEAVE && LEAVE.msg('unload'); if (m) { e.preventDefault(); e.returnValue = m; } });
const mobile = () => matchMedia('(max-width: 760px)').matches;

// ---------- marsruudid ----------
// Vaated laevad andmed asünkroonselt: kiirel vahetamisel ei tohi vanem vaade uuemat üle joonistada → üks korraga, viimane võidab
let ROUTING = null, ROUTE_AGAIN = false;
async function route() {
  if (ROUTING) { ROUTE_AGAIN = true; return ROUTING; }
  ROUTING = (async () => { do { ROUTE_AGAIN = false; await routeOnce(); } while (ROUTE_AGAIN); })();
  try { await ROUTING; } finally { ROUTING = null; }
}
async function routeOnce() {
  if (!leaveOk()) return;
  if ($('svd')) {
    if (saveT) await saveNow();
    else await offerWrite;
  }
  if ($('psv')) await flushPriceSave();
  if ($('tt_body')) await flushWorkSave();
  const h = location.hash.replace(/^#\/?/, '');
  const [view, id, part] = h.split('/');
  app.oninput = app.onchange = app.onclick = null;
  // vaated, kuhu kasutajal pole õigust → esimene lubatud vaade
  const need = { p: 'pakkumised', uus: 'pakkumised', hange: 'pakkumised', '': 'pakkumised', list: 'pakkumised', kliendid: 'pakkumised', statistika: 'pakkumised', logi: 'logi', margid: 'margid', tooajad: 'tooajad', portaal: 'portaal' }[view || ''];
  if (ME && view === 'toojaotus' && !MAP_MODS.some(can)) { location.hash = '#/' + firstView(); return; }
  const admOnly = ['seaded', 'kasutajad', 'pseaded', 'mall', 'haldus'].includes(view);
  if (view === 'hinnakiri' && ME && !can('hinnakiri') && !can('pakkumised')) { location.hash = '#/' + firstView(); return; }
  if (ME && ((need && !can(need)) || (admOnly && !isAdmin()))) { const f = firstView(); if ((f || '') !== (view || '')) { location.hash = '#/' + f; return; } }
  if (view !== 'toojaotus' && document.body.classList.contains('too-top')) {
    RPETOO.destroy();
    document.body.classList.remove('too-top');
  }
  if (view !== 'toojaotus') window.RPETOO_CITY?.close();
  drawSub(view);
  // Saadetud pakkumise redaktor kasutas saatmise hetke hinnakirja – teistes vaadetes jälle praegune
  if (PRICES_LIVE) { PRICES = PRICES_LIVE; PRICES_LIVE = null; }
  // Uus vaade algab ülevalt (räsi-navigeerimisel jääks muidu eelmise lehe kerimisasend)
  const where = [view, id, part].join('/');
  if (where !== lastWhere) { if (lastWhere !== null) window.scrollTo(0, 0); lastWhere = where; }
  try {
    if (view === 'p' && id) return await editView(id, part === 'arvutus' ? 'calc' : part === 'kiri' ? 'kiri' : 'info');
    if (view === 'haldus') return await adminHome();
    if (view === 'pseaded') return await offerSettingsView();
    if (view === 'mall') return await mallView();
    if (view === 'uus') return await importView();
    if (view === 'hange') return hangeView();
    if (view === 'logi') return await logView(id);
    if (view === 'hinnakiri') return await pricesView();
    if (view === 'kliendid') return await clientsView(id);
    if (view === 'statistika') return await statsView();
    if (view === 'margid') return await signsView();
    if (view === 'seaded') return id ? await settingsView(id) : settingsHome();
    if (view === 'kasutajad') return await usersView(id, {}, part === 'tootajad');
    if (view === 'abi') return helpView(id);
    if (view === 'konto') return await accountView();
    if (view === 'tooajad') return await workView(id);
    if (view === 'toojaotus') {
      if (cityOnly()) return await RPETOO_CITY.view(extCtx());
      document.body.classList.add('too-top');
      return await RPETOO.view(extCtx(), id === 'tootaja' ? part : '', id === 'demo' && isAdmin());
    }
    if (view === 'portaal') return await RPEPortaal.view(extCtx(), id, part);
    return await listView();
  } catch (e) { if (e.message !== 'login') app.innerHTML = `<p class="pad">Viga: ${esc(e.message)}</p>`; }
}
let lastWhere = null;
window.addEventListener('hashchange', async () => {
  const previous = app.firstElementChild;
  await route();
  const active = document.activeElement;
  if (!ME || previous === app.firstElementChild || (active !== document.body && !active?.closest('.top, .sub'))) return;
  const heading = app.querySelector('h1') || app;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
});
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
function sgSteps() {
  const el = $('sg_steps'); if (!el) return;
  if ($('sg_reset')) $('sg_reset').hidden = !(SG.file || SG.rows.length || (SG.unmapped && SG.unmapped.length));
  const hasRows = SG.rows.length > 0;
  const hasMapping = !!SG.unmapped?.length;
  const missing = SG._miss || 0;
  const steps = [
    ['sg_up', 'Lae fail', SG.file || 'PDF, DXF, CSV või Excel', true],
    ['sg_res', 'Kontrolli märke', hasMapping ? `${SG.unmapped.length} plokki siduda` : '', hasRows || hasMapping],
    ['sg_quote', 'Exceli hinnapakkumine', missing ? `${missing} hinda puudu` : '', hasRows]
  ];
  el.innerHTML = steps.map(([id, title, detail, enabled], i) => `<li><button type="button" data-go="${id}"${enabled ? '' : ' disabled'}><span class="mg-n" aria-hidden="true">${i + 1}</span><span class="mg-t"><b>${title}</b><small>${esc(detail)}</small></span></button></li>`).join('');
  el.onclick = e => {
    const target = e.target.closest('[data-go]');
    if (target) goToSignsSection(target.dataset.go);
  };
}
function goToSignsSection(id) {
  const section = $(id);
  if (!section) return;
  section.tabIndex = -1;
  section.scrollIntoView({ block: 'start' });
  section.focus({ preventScroll: true });
}
async function signsView() {
  if (saveT) await saveNow();
  const started = !!(SG.file || SG.rows.length || (SG.unmapped && SG.unmapped.length));
  app.innerHTML = `<div class="wrap mg"><div class="phead"><h1>Märgiloend</h1><button type="button" id="sg_reset" title="Tühjenda loend ja alusta uue skeemiga"${started ? '' : ' hidden'}>Alusta uuesti</button><a class="btn" href="#/abi/margid">Abi</a></div>
  <ol class="mg-steps" id="sg_steps" aria-label="Töö sammud"></ol>
  <div class="card" id="sg_up"><h2>Lae üles skeem või plokkide loend</h2>
    <div id="sg_drop" class="drop mg-drop"><div class="row" style="justify-content:center"><input type="file" id="sg_file" aria-label="Skeem või plokkide loend" accept=".pdf,.dxf,.dwg,.csv,.txt,.xlsx,.xls,.png,.jpg,.jpeg,.webp" style="max-width:420px"><button class="pri" id="sg_go">Loe märgid</button></div><p class="hint" style="margin:8px 0 0">PDF, DXF, CSV või Excel · saad faili ka siia lohistada <span class="saved" id="sg_st" aria-live="polite"></span></p></div>
    <details class="upload-guide"><summary>Failivormingud ja AutoCADi juhised</summary><div class="mg-help">
    <details><summary><b>Kuidas PDF-i lugemine töötab</b></summary><p class="hint" style="margin-top:8px">Programm loeb joonise tekstikihist iga märgi juures oleva tähise (351, 158, 686a, 2x158 …) ja loendab need kokku, ka CAD-plokkide sees. Legend, legendi veerg ja tiitliplokk jäetakse välja, samuti kaugused (200 m). Töötab vektor-PDF-iga; skaneeritud joonist ei saa lugeda. Märki, mille juures tähist pole, ei loeta – kontrolli arvud skeemi vastu.</p></details>
    <details><summary><b>Skaneeritud skeem või märgid pildina (tehisaru)</b></summary><p class="hint" style="margin-top:8px">${aiOn() ? 'Kui PDF-is pole märkide tähiseid tekstina (skaneering või märgid ainult pildina), vajuta pärast lugemist <b>Loe tehisaruga</b> – või lae üles skeemi pilt (PNG, JPG). Tehisaru loeb märgid kokku ja lisab need tabelisse märkega „tehisaru“; kontrolli arvud skeemi vastu.' : 'Skaneeritud skeemi ja pildina joonistatud märke loeb ainult tehisaru. ' + (isAdmin() ? 'Lülita see sisse: <a href="#/seaded/ai">Seaded → Tehisaru</a>.' : 'Palu adminil see sisse lülitada (Seaded → Tehisaru).')}</p></details>
    <details><summary><b>AutoCADi joonis (DXF / DWG)</b></summary><ol class="hint" style="margin:8px 0 0">
      <li>AutoCADis <code>SAVEAS</code> (Salvesta nimega) → failitüüp <i>AutoCAD 2018 DXF (*.dxf)</i> → salvesta.</li>
      <li>Lae .dxf fail siia. Programm loeb joonise plokid (koos atribuutidega TÄHIS, KIIRUS, MÕÕT) ja tekstid, ka plokkide sees, ning loendab märgid.</li>
      <li>Plokid, mille nimest või atribuudist tähist ei leia, saad allpool ühe korra märgiga siduda – seos jääb meelde.</li></ol>
      <p class="hint">DWG (AutoCAD 2000 kuni 2018+) loetakse otse – plokid, atribuudid ja tekstid nagu DXF-ist, ka dünaamilised plokid. Ainult AutoCAD 2007 vormingus DWG tuleb enne salvestada uuemas vormingus või DXF-ina.</p></details>
    <details><summary><b>Täpseim viis: AutoCADi plokkide loend (DATAEXTRACTION)</b></summary><ol class="hint" style="margin:8px 0 0">
      <li>AutoCADis käsk <code>DATAEXTRACTION</code> → <i>Create a new data extraction</i> → vali joonis (või valitud objektid).</li>
      <li><i>Display blocks only</i> (ainult plokid), vali märkide plokid.</li>
      <li>Omadustest jäta alles <b>Name</b> ja <b>Count</b> ning plokkide atribuudid (nt TÄHIS, MÕÕT, KIIRUS, kui need on olemas).</li>
      <li>Väljund: <i>Output data to external file</i> → .csv või .xlsx → lae see fail siia üles.</li></ol>
      <p class="hint">Tähis võetakse atribuudist (TÄHIS/KOOD) või ploki nimest (nt „LM_351“, „Märk 158“). Plokid, mille nimes tähist pole, saad allpool ühe korra märgiga siduda – seos jääb meelde. Atribuut MÕÕT läheb hinnapakkumisse, KIIRUS 351 märgi juurde.</p></details></div></details></div>
  <div id="sg_res"></div></div>`;
  $('sg_go').onclick = async () => {
    const f = $('sg_file').files[0]; if (!f) { toast('Vali skeemi fail (PDF, DXF, CSV, Excel või pilt).'); return; }
    if (f.size > 80e6) { toast('Fail on liiga suur (max 80 MB).'); return; }
    const isPdf = /\.pdf$/i.test(f.name), isImg = /\.(png|jpe?g|webp)$/i.test(f.name);
    if (isImg && !aiOn()) { toast('Pilti loeb ainult tehisaru – ' + (isAdmin() ? 'lülita see sisse: Seaded → Tehisaru.' : 'palu adminil see sisse lülitada.')); return; }
    if (SG.qDirty && SG.rows.length && !confirm('Praeguse skeemi hinnapakkumise muudatused pole salvestatud. Kas loen uue faili?')) return;
    const btn = $('sg_go'); btn.disabled = true; $('sg_st').textContent = '– loen faili ' + f.name + '…';
    try {
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
      if (isImg) { SG = { rows: [], file: f.name, src: { data, name: f.name }, allikas: 'tehisaru', kat: SG.kat || [], check: [], unmapped: [], warnings: [] }; drawSigns(); await sgAi(); return; }
      let d;
      try { d = isPdf ? await api('margid', { method: 'POST', body: { data } }) : await api('margid/plokid', { method: 'POST', body: { data, name: f.name } }); }
      catch (e) { if (e.data && e.data.dwg) { sgDwg(f.name, e.data); return; } throw e; }
      if (d && d.dwg) { sgDwg(f.name, d); return; }
      SG = { lastBlocks: isPdf ? null : { data, name: f.name }, src: isPdf ? { data, name: f.name } : null, unmapped: d.unmapped || [], ignored: d.ignored || [], allikas: d.allikas || 'pdf', columns: d.columns, warnings: d.warnings || [], rows: (d.rows || []).map(r => Object.assign(r, { use: true })), file: f.name, note: d.note, legend: d.legend, other: d.other, check: d.check || [], pages: d.pages, postid: d.postid || 0, postidelMarke: d.postidelMarke || 0, kat: d.kataloog || [] };
      drawSigns();
      const r0 = $('sg_res'); if (r0 && r0.getBoundingClientRect().top > innerHeight * .6) r0.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { if (e.message !== 'login') toast('Viga: ' + e.message); }
    finally { const b = $('sg_go'); if (b) b.disabled = false; const st = $('sg_st'); if (st) st.textContent = ''; }
  };
  // lohistamine: fail läheb failivalijasse ja lugemine algab kohe
  const dz = $('sg_drop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  if ($('sg_reset')) $('sg_reset').onclick = () => {
    if (SG.rows.length && !confirm('Tühjendan märgiloendi (' + SG.rows.length + ' rida) ja alustad uuesti. Jätkan?')) return;
    SG = { rows: [], file: '', kat: SG.kat || [] };
    signsView(); toast('Märgiloend tühjendatud – lae uus skeem.');
  };
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); const f = e.dataTransfer.files[0]; if (!f) return; try { const dt = new DataTransfer(); dt.items.add(f); $('sg_file').files = dt.files; $('sg_file').dispatchEvent(new Event('change')); } catch (er) { /* vanem brauser */ } $('sg_go').click(); };
  sgSteps();
  // salvestamata hinnapakkumise muudatused: hoiatus lehe sulgemisel; rakenduse sees küsitakse üks kord (tabel jääb seansi ajaks alles)
  LEAVE = { hash: location.hash, msg: kind => !SG.qDirty || !SG.rows.length ? '' : kind === 'unload' ? 'Märgiloendi hinnapakkumise muudatused pole salvestatud.' : SG.navAsked ? '' : (SG.navAsked = true, 'Hinnapakkumise muudatused (hinnad, lisaread, andmed) pole veel salvestatud – need jäävad meelde alles Exceli allalaadimisel või pakkumisse lisamisel. Tabel jääb selle seansi ajaks alles. Kas lähed teisele lehele?') };
  if (SG.file) drawSigns();
}
const aiOn = () => !!(SET.hasAiKey && SET.ai_on);
const sgDirty = () => { SG.qDirty = true; SG.navAsked = false; };
// DWG, mida ei õnnestunud lugeda: versioon, joonisesse salvestatud eelvaade (kui on), põhjus ja juhis
function sgDwg(name, d) {
  const el = $('sg_res'); if (!el) return;
  el.innerHTML = `<div class="card mg-attn mg-dwg"><h2>DWG-joonis: ${esc(name)}</h2><p class="note mg-bad"><b>Märke ei loetud.</b> ${esc(d.juhis || 'Salvesta joonis AutoCAD 2018 DWG- või DXF-vormingus ja lae see uuesti.')}${d.versioon ? ` <span class="mut">Faili versioon: ${esc(d.versioon)}.</span>` : ''}</p>
    <div class="mg-dwgb">${d.eelvaade ? `<figure class="mg-pv"><img src="${esc(d.eelvaade)}" alt="Joonise eelvaade (AutoCADi salvestatud pisipilt)"><figcaption class="hint">Eelvaade failist – kontrolliks, et see on õige joonis.</figcaption></figure>` : '<p class="hint mg-pv0">Failis pole eelvaadet (pisipilti).</p>'}
    <div><b>Nii saad märgid kätte</b><ol class="steps"><li>Ava joonis AutoCADis (või DWG TrueView / BricsCAD / LibreCAD).</li><li><code>SAVEAS</code> (Salvesta nimega) → failitüüp <b>AutoCAD 2018 Drawing (*.dwg)</b> või <b>AutoCAD 2018 DXF (*.dxf)</b> → salvesta.</li><li>Lae saadud fail ülal uuesti – plokid, atribuudid ja tekstid loetakse täpselt.</li></ol>
    <p class="hint" style="margin:0">Teine võimalus: prindi joonis PDF-iks (vektor-PDF, mitte skaneering) või tee AutoCADis plokkide loend (DATAEXTRACTION).</p></div></div></div>`;
  SG.rows = []; SG.file = ''; SG.src = null; sgSteps();
}
// Tehisaru: PDF (ka skaneeritud) või pilt → märkide loend; liidetakse tabelisse allikaga „tehisaru“
async function sgAi() {
  if (!SG.src) { toast('Lae enne skeemi fail (PDF või pilt).'); return; }
  const b = $('sg_ai'); if (b) { b.disabled = true; b.textContent = 'Tehisaru loeb…'; }
  const st = $('sg_st'); if (st) st.textContent = '– tehisaru loeb skeemi (kuni paar minutit)…';
  try {
    const d = await api('margid/tehisaru', { method: 'POST', body: SG.src });
    if (d.kataloog && d.kataloog.length) SG.kat = d.kataloog;
    const key = r => (String(r.code).trim() + '|' + (r.variant || '')).toLowerCase();
    let added = 0, diff = 0;
    for (const a of d.rows || []) {
      const ex = SG.rows.find(r => key(r) === key(a));
      if (!ex) { SG.rows.push(Object.assign(a, { use: true, allikas: 'tehisaru' })); added++; }
      else if (Math.round(num(ex.count)) !== a.count) { ex.aiCount = a.count; diff++; }
      else ex.aiCount = a.count;
    }
    SG.aiNote = `Tehisaru luges ${(d.rows || []).reduce((t, r) => t + r.count, 0)} märki (${(d.rows || []).length} liiki)` + (SG.rows.length > added ? `: ${added} uut rida lisatud, ${diff} rea kogus erineb (vt „tehisaru: N“)` : '') + '. Kontrolli arvud skeemi vastu.' + (d.markus ? ' ' + d.markus : '');
    if (!SG.allikas || SG.allikas === 'pdf' && !SG.rows.some(r => r.allikas !== 'tehisaru')) SG.allikas = 'tehisaru';
    sgDirty(); drawSigns(); toast(SG.aiNote);
  } catch (e) { if (e.message !== 'login') toast('Viga: ' + e.message); }
  finally { const b2 = $('sg_ai'); if (b2) { b2.disabled = false; b2.textContent = 'Loe tehisaruga'; } const s2 = $('sg_st'); if (s2) s2.textContent = ''; }
}
function drawSigns() {
  const el = $('sg_res'); if (!el) return;
  const total = () => SG.rows.reduce((s, r) => s + (r.use ? Math.max(0, Math.round(Number(r.count) || 0)) : 0), 0);
  const aiBtn = SG.src && aiOn() ? '<button id="sg_ai" title="Saada skeem tehisarule – loeb ka skaneeritud ja pildina joonistatud märgid">Loe tehisaruga</button>' : '';
  if (!SG.rows.length && !SG.unmapped?.length) { el.innerHTML = `<div class="card"><p class="empty">${esc(SG.note || (SG.allikas === 'tehisaru' ? 'Tehisaru pole veel skeemi lugenud.' : 'Märke ei leitud.'))}<br><span class="hint">${SG.src && aiOn() ? 'Skaneeritud skeemi või pildina joonistatud märgid loeb tehisaru:' : SG.src ? 'Kontrolli, kas PDF sisaldab märgitähiseid tekstina. Skaneeritud skeemi saab lugeda tehisaruga.' : 'Kontrolli, kas failis on plokkide nimed, kogused ja märgitähised.'}</span>${aiBtn ? '<br><br>' + aiBtn.replace('<button', '<button class="pri"') : ''}</p></div>`; if ($('sg_ai')) $('sg_ai').onclick = sgAi; sgSteps(); return; }
  const unknown = SG.rows.filter(r => !r.known && !r.manual).length;
  const src = [SG.allikas === 'tehisaru' ? 'Loetud tehisaruga – kontrolli iga rida skeemi vastu.' : SG.allikas === 'dxf' || SG.allikas === 'dwg' ? esc(SG.note || 'AutoCADi joonisest.') : SG.allikas === 'plokid' ? `AutoCADi plokkide loendist (veerud: ${esc(Object.values(SG.columns || {}).filter(Boolean).join(', '))}).` : '', SG.pages ? `Lehti: ${SG.pages}.` : '', SG.legend ? `Legendist/tiitliplokist välja jäetud ${SG.legend} tähist.` : '', SG.other ? `Teise kirjasuurusega ${SG.other} numbrit jäeti välja.` : ''].filter(Boolean).join(' ');
  const unm = SG.unmapped && SG.unmapped.length ? `<div class="card mg-attn" id="sg_unc"><h2>Seo plokid märkidega (${SG.unmapped.length})</h2><p class="hint">Seo tundmatud plokid enne koguste kontrollimist. Kirjuta iga ploki juurde märgi tähis (näiteks 537a) või „-“, kui see pole märk (puu, nool, kirjanurk), ja vajuta <b>Seo</b> (või Enter). Seos jääb meelde ja loend arvutatakse kohe uuesti.</p>
      <div class="scroll"><table class="stack mg-un" id="sg_un"><thead><tr><th>Ploki nimi</th><th class="n">Kogus</th><th>Tähis</th></tr></thead><tbody>${SG.unmapped.map((u, i) => `<tr data-i="${i}"><td>${esc(u.name)}</td><td class="n">${esc(u.count)}</td><td><div class="mg-map"><input data-map value="" placeholder="nt 537a või -" aria-label="Ploki ${esc(u.name)} tähis"><button data-mapok>Seo</button></div></td></tr>`).join('')}</tbody></table></div></div>` : '';
  el.innerHTML = `${unm}${SG.rows.length ? `<div class="card"><div class="row mg-head"><h2 class="sp"><span class="mg-sn">2</span>Kontrolli märke <span class="mg-tot"><b id="sg_tot">${total()}</b> märki</span></h2>${aiBtn}<button id="sg_add">+ Rida</button><button id="sg_cp" title="Kopeeri tabel lõikelauale (Outlooki/Excelisse kleepimiseks)">Kopeeri tabel</button><button id="sg_xl" title="Ainult märkide loend (ilma hindadeta)">Laadi märgiloend Excelina</button></div>
    <p class="hint"><b>${esc(SG.file)}</b>${src ? ' · ' + src : ''} Jäta linnuke nende ridade juurde, mida soovid pakkumises või Excelis kasutada.</p>
    ${SG.aiNote ? `<p class="note mg-ainote">${esc(SG.aiNote)}</p>` : ''}${unknown ? `<p class="note mg-bad"><b>${unknown} tähist pole kataloogis</b> (punasega) – kontrolli, kas need on märgid (nt majanumber). Nime parandamisel jääb tähis meelde.</p>` : ''}${(SG.warnings || []).map(w => `<p class="note mg-bad">${esc(w)}</p>`).join('')}
    <div class="scroll"><table id="sg_tb" class="stack mg-tb"><thead><tr><th>Arvesta</th><th>Märk</th><th>Nimetus</th><th>Rühm</th><th class="n">Kogus</th><th>Info</th><th></th></tr></thead><tbody>${SG.rows.map((r, i) => `<tr data-i="${i}"${!r.known && !r.manual ? ' class="mg-unk" title="Tähist pole kataloogis"' : r.allikas === 'tehisaru' && !r.manual ? ' class="mg-ai" title="Tehisaru leitud – kontrolli"' : ''}${r.use ? '' : ' data-off'}>
      <td><input type="checkbox" data-f="use"${r.use ? ' checked' : ''} aria-label="Arvesta"></td>
      <td><input data-f="code" value="${esc(r.code)}" class="mg-code" aria-label="Märk"></td><td><input data-f="name" value="${esc(r.name)}" class="mg-name" aria-label="Nimetus"></td><td data-grp>${esc(r.group)}</td>
      <td class="n"><input class="w-q" data-f="count" type="number" min="0" step="1" value="${esc(r.count)}" aria-label="Kogus">${r.aiCount !== undefined && r.aiCount !== Math.round(num(r.count)) ? `<button type="button" class="mg-aic" data-aic="${i}" title="Tehisaru loendas ${esc(r.aiCount)} – klõpsa, et võtta see kogus">tehisaru: ${esc(r.aiCount)}</button>` : r.allikas === 'tehisaru' ? '<span class="mg-aic" aria-label="allikas tehisaru">tehisaru</span>' : ''}</td><td><input data-f="info" value="${esc(r.info)}" class="mg-info" title="${esc(r.info)}" aria-label="Info"></td><td><button class="x" data-del="${i}" title="Eemalda" aria-label="Eemalda">✕</button></td></tr>`).join('')}</tbody></table></div>
    ${SG.check && SG.check.length ? `<details style="margin-top:12px"><summary>Välja jäetud numbrid, mida kontrollida (${SG.check.length})</summary><ul>${SG.check.map(c => `<li>${esc(c.text)} – leht ${esc(c.page)}, ${esc(c.reason)}</li>`).join('')}</ul></details>` : ''}
    ${SG.ignored && SG.ignored.length ? `<p class="hint" style="margin-top:10px">Märgiks mitte loetud plokid: ${SG.ignored.map(x => esc(x.name) + ' (' + esc(x.count) + ')').join(', ')}</p>` : ''}</div>
    <section class="card sign-options" aria-label="Pakkumise tüüp">
      <div><h2>Exceli hinnapakkumine</h2><p class="hint">Sisesta tükihinnad ja lisateenused ning laadi kliendile Excel.</p><button type="button" class="pri" id="sg_price">Sisesta Exceli hinnad</button></div>
      ${can('pakkumised') ? '<div><h2>Rendipakkumine</h2><p class="hint">Lisa valitud märgid rendivahenditena. Kuuhind tuleb pakkumise hinnakirjast.</p><button type="button" id="q_offer">Lisa märgid rendipakkumisse</button></div>' : ''}
    </section>
    <div id="sg_quote"></div><dialog id="q_dlg" class="dlg" aria-labelledby="q_dlg_t"></dialog>` : ''}`;
  if ($('sg_un')) {
    $('sg_un').onclick = async e => {
      const b = e.target.closest('[data-mapok]'); if (!b) return; const tr = b.closest('tr'); const u = SG.unmapped[+tr.dataset.i];
      const kood = tr.querySelector('[data-map]').value.trim(); if (!kood) { toast('Kirjuta tähis või „-“.'); tr.querySelector('[data-map]').focus(); return; }
      b.disabled = true;
      try {
        await api('margid/plokk', { method: 'PUT', body: { nimi: u.name, kood } });
        const keep = { mem: SG.mem, q: SG.q, extras: SG.extras, offers: SG.offers, meta: SG.meta, lastBlocks: SG.lastBlocks };
        const d = await api('margid/plokid', { method: 'POST', body: SG.lastBlocks });
        SG = Object.assign(keep, { unmapped: d.unmapped || [], ignored: d.ignored || [], allikas: 'plokid', columns: d.columns, warnings: d.warnings || [], rows: (d.rows || []).map(r => Object.assign(r, { use: true })), file: SG.file, kat: d.kataloog || [], check: [], pages: 0 });
        drawSigns(); toast(kood === '-' ? 'Plokk jäetakse edaspidi välja.' : `Plokk „${u.name}“ = ${kood}.`);
        const nx = document.querySelector('#sg_un [data-map]'); if (nx) nx.focus();
      } catch (er) { b.disabled = false; if (er.message !== 'login') toast(er.message); }
    };
    $('sg_un').onkeydown = e => { if (e.key === 'Enter' && e.target.matches('[data-map]')) { e.preventDefault(); e.target.closest('tr').querySelector('[data-mapok]').click(); } };
  }
  labelCells();
  sgSteps();
  const tb = $('sg_tb');
  if (!tb) return;
  drawQuote();
  $('sg_price').onclick = () => goToSignsSection('sg_quote');
  if ($('q_offer')) $('q_offer').onclick = async () => {
    const button = $('q_offer');
    const state = SG;
    button.disabled = true;
    try {
      await quoteMem();
      if (button.isConnected && state === SG) sgToOffer();
    } finally { button.disabled = false; }
  };
  tb.oninput = e => {
    const tr = e.target.closest('tr'), f = e.target.dataset.f; if (!tr || !f) return;
    const r = SG.rows[+tr.dataset.i];
    if (f === 'use') { r.use = e.target.checked; tr.toggleAttribute('data-off', !r.use); }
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
    if (f !== 'use') { r.manual = true; tr.classList.remove('mg-unk', 'mg-ai'); }
    sgDirty();
    $('sg_tot').textContent = total();
    clearTimeout(SG.qt); SG.qt = setTimeout(drawQuote, 400);
  };
  tb.onchange = e => { if (e.target.type === 'checkbox') tb.oninput(e); };
  tb.onclick = e => {
    const a = e.target.closest('[data-aic]'); if (a) { const r = SG.rows[+a.dataset.aic]; r.count = r.aiCount; r.manual = true; sgDirty(); drawSigns(); return; }
    const b = e.target.closest('[data-del]'); if (b) { SG.rows.splice(+b.dataset.del, 1); sgDirty(); drawSigns(); }
  };
  if ($('sg_ai')) $('sg_ai').onclick = sgAi;
  $('sg_add').onclick = () => { SG.rows.push({ code: '', name: '', group: '', info: '', count: 1, manual: true, known: true, use: true }); drawSigns(); const c = document.querySelector('#sg_tb tbody tr:last-child [data-f="code"]'); if (c) c.focus(); };
  $('sg_cp').onclick = () => { const t = document.createElement('table'); t.innerHTML = SG.rows.filter(r => r.use).map(r => `<tr><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.count)}</td></tr>`).join(''); t.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(t); copyEl(t); t.remove(); };
  $('sg_xl').onclick = async () => {
    try {
      const r = await fetch('/api/margid/xlsx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: SG.rows, file: SG.file }), credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) throw new Error('Viga ' + r.status);
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = 'Margid_' + SG.file.replace(/\.[^.]+$/, '') + '.xlsx'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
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
  const state = SG;
  if (state.loading) return state.loading;
  if (state.mem) return state.mem;
  state.loading = (async () => {
    const d = await api('margid/hinnad');
    state.mem = d; state.q = state.q || {};
    state.extras = state.extras || ((d.hinnad && d.hinnad.lisad) || DEFAULT_EXTRAS).map(x => Object.assign({ kogus: 0 }, x));
    state.meta = state.meta || { nr: d.jargmine_nr, kuupaev: fmtDate(today()), objekt: (state.file || '').replace(/\.(pdf|csv|xlsx?|txt|dxf|png|jpe?g|webp)$/i, ''), km: SET.km };
    state.offers = can('pakkumised') ? await api('pakkumised').catch(() => []) : [];
    return d;
  })().finally(() => { delete state.loading; });
  return state.loading;
}
const qKey = r => (String(r.code || '').trim() + (r.variant ? '|' + r.variant : '')).toLowerCase();
function quoteLine(r) {
  const code = qKey(r);
  if (!SG.q[code]) {
    const kk = (SG.mem.hinnad || {}).koodid || {};
    const m = kk[code] || kk[String(r.code || '').trim().toLowerCase()] || {};
    SG.q[code] = { auto: !m.teenus, teenus: m.teenus || '', mood: r.mood || m.mood || '', materjal: m.materjal || 'tsink', hind: m.hind || 0 };
  }
  if (SG.q[code].auto) SG.q[code].teenus = (/^8\d\d/.test(String(r.code)) ? 'Lisatahvel' : 'Liiklusmärk') + (r.name && !/Tundmatu/.test(r.name) ? ' – ' + r.name : '');
  return SG.q[code];
}
function signQuoteLines() {
  return SG.rows.filter(r => r.use && String(r.code || '').trim() && Math.round(num(r.count)) > 0)
    .map(r => Object.assign({ kood: String(r.code).trim(), variant: r.variant || '', key: qKey(r), kogus: Math.round(num(r.count)) }, quoteLine(r)));
}
const signUnitPrice = value => Math.max(0, Math.round(num(value) * 100) / 100);
const signExtraRows = () => SG.extras.filter(row => num(row.kogus) > 0 && String(row.teenus || '').trim());
function signQuoteTotals(lines) {
  const miss = lines.filter(l => !signUnitPrice(l.hind)).length;
  const sum = lines.reduce((t, l) => t + l.kogus * signUnitPrice(l.hind), 0) + signExtraRows().reduce((t, l) => t + num(l.kogus) * signUnitPrice(l.hind), 0);
  const vat = num(SG.meta.km);
  return { miss, sum, vat, tax: sum * vat / 100 };
}
function refreshQuoteTotals(el) {
  const { miss, sum, vat, tax } = signQuoteTotals(signQuoteLines());
  SG._miss = miss;
  SG._sum = sum;
  const missing = $('q_missing');
  missing.hidden = !miss;
  missing.querySelector('b').textContent = miss + ' märgireal puudub hind';
  $('q_net').textContent = eur(sum);
  $('q_tax_label').textContent = 'Käibemaks ' + vat + '%';
  $('q_tax').textContent = eur(tax);
  $('q_gross').textContent = eur(sum + tax);
  for (const tr of el.querySelectorAll('#q_signs tr[data-c]')) {
    const price = signUnitPrice(SG.q[tr.dataset.c].hind);
    const input = tr.querySelector('[data-q="hind"]');
    if (input !== document.activeElement) input.value = SG.q[tr.dataset.c].hind;
    input.classList.toggle('zero', !price);
    tr.lastElementChild.textContent = eur(num(tr.dataset.qty) * price);
  }
  for (const tr of el.querySelectorAll('#q_extra tr[data-i]')) {
    const extra = SG.extras[+tr.dataset.i];
    const included = num(extra.kogus) > 0 && String(extra.teenus || '').trim();
    tr.classList.toggle('mg-dim', !included);
    tr.querySelector('[data-subtotal]').textContent = included ? eur(num(extra.kogus) * signUnitPrice(extra.hind)) : '–';
  }
  sgSteps();
}
async function drawQuote() {
  const el = $('sg_quote'), state = SG; if (!el) return;
  try { await quoteMem(); }
  catch (e) {
    if (e.message !== 'login' && el.isConnected) {
      el.innerHTML = '<div class="card"><p class="hint" role="alert">Hinnapakkumise andmeid ei õnnestunud laadida.</p><button type="button" class="btn" id="sg_retry_quote">Proovi uuesti</button></div>';
      el.querySelector('button').onclick = () => drawQuote();
    }
    return;
  }
  if (!el.isConnected || SG !== state) return;
  const lines = signQuoteLines();
  const open = id => el.querySelector('#' + id)?.open ? ' open' : '';
  const inp = (k, lab, cls, extra = '') => `<label class="${cls}">${lab}<input data-m="${k}" value="${esc(SG.meta[k] ?? '')}" ${extra}></label>`;
  el.innerHTML = `<div class="card mg-q"><div class="row"><h2 class="sp">Exceli hinnapakkumise hinnad</h2><span class="saved">Exceli mall: ${SG.mem.oma_mall ? 'oma' : 'vaikimisi'}${isAdmin() ? ' · <a href="#/mall">muuda</a>' : ''}</span></div>
    <p class="hint">Exceli faili lähevad siinsed tükihinnad ja lisaread. Faili allalaadimisel jäävad hinnad, mõõdud ja materjal järgmiseks korraks meelde.</p>
    <details class="hint" style="margin:-4px 0 12px"><summary>Suurusgrupid ja kiled (EVS 613)</summary><b>0</b> – parklad ja hoovid, alla 30 km/h · <b>I</b> – tänavad ja kõrvalteed (asulas 30–50, väljaspool 30–60 km/h) · <b>II</b> – kiiremad teed (asulas üle 50, väljaspool üle 60 km/h) · <b>III</b> – kiirteed, üle 90 km/h. Kiled Avery Dennison I, II, III klass ja fluorestseeruv. Ajutised märgid PVC-st (alus + raskused), püsimärgid tsink- või alumiiniumplekist betoneeritud postil. Tootmine EN 12899, paigaldus EVS 613.</details>
    <datalist id="dl_mood"><option value="0 grupp"><option value="I grupp"><option value="II grupp"><option value="III grupp"></datalist>
    <datalist id="dl_mat"><option value="tsink"><option value="alumiinium"><option value="PVC (ajutine)"><option value="kile I kl"><option value="kile II kl"><option value="kile III kl"><option value="fluorestseeruv kile"></datalist>
    <details class="quote-group" id="q_details"${open('q_details')}><summary>Pakkumise andmed <span class="mut" id="q_client_label">${esc(SG.meta.klient || 'Klient määramata')}</span></summary><div class="mg-from"><label>Täida andmed olemasolevast pakkumisest<select id="qo"><option value="">– vali pakkumine –</option>${(SG.offers || []).map(o => `<option value="${esc(o.id)}">${esc(o.nr + ' ' + (o.nm || '').slice(0, 40))}</option>`).join('')}</select></label><p class="hint">Toob kliendi, kontaktisiku ja objekti nime – võid ka käsitsi kirjutada.</p></div>
    <div class="qmeta">${inp('klient', 'Klient', 'c3')}${inp('regkood', 'Registrikood', 'c1')}${inp('kontakt', 'Kontaktisik', 'c2')}${inp('objekt', 'Objekt', 'c3')}${inp('nr', 'Pakkumise nr', 'c1')}${inp('kuupaev', 'Kuupäev', 'c1')}${inp('km', 'Käibemaks, %', 'c1', 'type="number" min="0"')}</div></details>
    <h3 class="mg-h3">Märgid <span class="hint">${lines.length} rida</span></h3>
    <p class="note mg-bad" id="q_missing" hidden><b></b>. Täida punase raamiga hinnalahtrid.</p>
    <div class="scroll"><table class="stack mg-qt" id="q_signs"><thead><tr><th>Kood</th><th>Teenus / toode</th><th>Mõõt</th><th>Materjal</th><th class="n">Kogus</th><th class="n">Hind, €</th><th class="n">Summa</th></tr></thead><tbody>${lines.map(l => `<tr data-c="${esc(l.key)}" data-qty="${l.kogus}"><td><b>${esc(l.kood)}</b>${l.variant ? ` <span class="hint">(${esc(l.variant)})</span>` : ''}</td>
      <td><input data-q="teenus" value="${esc(l.teenus)}" class="mg-name" aria-label="Teenus / toode"></td><td><input data-q="mood" value="${esc(l.mood)}" class="mg-sm" placeholder="II grupp" list="dl_mood" aria-label="Mõõt"></td><td><input data-q="materjal" value="${esc(l.materjal)}" class="mg-sm" list="dl_mat" aria-label="Materjal"></td>
      <td class="n">${l.kogus}</td><td class="n"><input class="w-p${num(l.hind) ? '' : ' zero'}" data-q="hind" type="number" min="0" step="0.01" value="${esc(l.hind)}" aria-label="Hind"></td><td class="n">${eur(l.kogus * num(l.hind))}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Märke pole valitud – vali märgid ülal olevas tabelis.</td></tr>'}</tbody></table></div>
    <details class="quote-group" id="q_extras"${open('q_extras')}><summary>Lisateenused ja tarvikud</summary>
    <p class="hint">Excelisse lähevad read, mille kogus on suurem kui 0.</p>
    <div class="scroll"><table class="stack mg-qt" id="q_extra"><thead><tr><th>Teenus / toode</th><th>Mõõt</th><th>Materjal</th><th class="n">Kogus</th><th class="n">Hind, €</th><th class="n">Summa</th><th></th></tr></thead><tbody>${SG.extras.map((x, i) => `<tr data-i="${i}"${num(x.kogus) > 0 ? '' : ' class="mg-dim"'}>
      <td><input data-x="teenus" value="${esc(x.teenus)}" class="mg-name" aria-label="Teenus / toode"></td><td><input data-x="mood" value="${esc(x.mood)}" class="mg-sm" list="dl_mood" aria-label="Mõõt"></td><td><input data-x="materjal" value="${esc(x.materjal)}" class="mg-sm" list="dl_mat" aria-label="Materjal"></td>
      <td class="n"><input class="w-q" data-x="kogus" type="number" min="0" step="any" value="${esc(x.kogus)}" aria-label="Kogus"></td><td class="n"><input class="w-p" data-x="hind" type="number" min="0" step="0.01" value="${esc(x.hind)}" aria-label="Hind"></td><td class="n" data-subtotal>${num(x.kogus) > 0 ? eur(num(x.kogus) * num(x.hind)) : '<span class="hint">–</span>'}</td><td><button class="x" data-xdel="${i}" aria-label="Eemalda" title="Eemalda">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="margin-top:12px"><button id="q_add">+ Lisarida</button><select id="q_quick" style="width:auto" aria-label="Lisa kandur või teenus"><option value="">+ Kandur / teenus…</option>${['Post', 'Vundament', 'Klamber', 'Alus (ajutine märk)', 'Raskus (liivakott/kumm)', 'Paigaldus', 'Demontaaž', 'Transport', 'Märkide rent (kuu)'].map(t => `<option>${t}</option>`).join('')}</select>${SG.postid ? `<button type="button" id="q_est" title="Post, vundament, klambrid ja paigaldus skeemi hinnangu järgi">Täida lisaread hinnanguga</button>` : ''}</div>
    ${SG.postid ? `<p class="hint" style="margin-top:8px">Skeemi järgi hinnanguliselt <b>${SG.postid} märgikohta (posti)</b> ja neil ${SG.postidelMarke} märki – lähestikku olevad tähised loetakse üheks kohaks, tõkkepiirded ja püsttähised (68x) mitte.</p>` : ''}
    </details>
    <div class="mg-bar" id="sg_quote_bar"><div class="mg-sum"><span>Käibemaksuta <b id="q_net"></b></span><span><span id="q_tax_label"></span> <b id="q_tax"></b></span><span class="mg-grand">Kokku <b id="q_gross"></b></span></div><button class="pri" id="q_dl">Laadi Exceli hinnapakkumine</button></div></div>`;
  labelCells();
  refreshQuoteTotals(el);
  el.oninput = e => {
    const t = e.target, d = t.dataset;
    if (d.m) {
      SG.meta[d.m] = t.value;
      if (d.m === 'klient') $('q_client_label').textContent = t.value.trim() || 'Klient määramata';
    }
    else if (d.q) {
      const row = SG.q[t.closest('tr').dataset.c];
      row[d.q] = d.q === 'hind' ? num(t.value) : t.value;
      if (d.q === 'teenus') row.auto = false;
    } else if (d.x) {
      SG.extras[+t.closest('tr').dataset.i][d.x] = (d.x === 'hind' || d.x === 'kogus') ? num(t.value) : t.value;
    } else return;
    sgDirty();
    if (d.q === 'hind' || d.x === 'hind' || d.x === 'kogus' || d.x === 'teenus' || d.m === 'km') refreshQuoteTotals(el);
  };
  el.onclick = e => { const b = e.target.closest('[data-xdel]'); if (b) { SG.extras.splice(+b.dataset.xdel, 1); sgDirty(); drawQuote(); } };
  $('qo').onchange = async e => {
    const id = e.target.value; if (!id) return;
    const o = await api('pakkumised/' + id);
    Object.assign(SG.meta, { klient: o.kl || SG.meta.klient, kontakt: o.ki || SG.meta.kontakt, objekt: o.nm || SG.meta.objekt });
    sgDirty();
    drawQuote();
  };
  if ($('q_est')) $('q_est').onclick = () => {
    sgDirty();
    const set = (re, v) => { const x = SG.extras.find(e => re.test(e.teenus)); if (x) x.kogus = v; };
    set(/^post/i, SG.postid); set(/^vundament|^alus/i, SG.postid); set(/^klamber/i, SG.postidelMarke * 2); set(/^paigaldus/i, SG.postid);
    toast('Post, vundament, klambrid (2 märgi kohta) ja paigaldus täidetud hinnanguga – kontrolli.'); drawQuote();
  };
  $('q_quick').onchange = e => { const t = e.target.value; if (!t) return; sgDirty(); const last = ((SG.mem && SG.mem.hinnad && SG.mem.hinnad.lisad) || DEFAULT_EXTRAS).find(x => x.teenus === t) || {}; SG.extras.push({ teenus: t, mood: last.mood || '', materjal: last.materjal || '', kogus: /^(Post|Vundament|Paigaldus|Demontaaž)/.test(t) && SG.postid ? SG.postid : 1, hind: last.hind || 0 }); drawQuote(); };
  $('q_add').onclick = () => { sgDirty(); SG.extras.push({ teenus: '', mood: '', materjal: '', kogus: 1, hind: 0 }); drawQuote().then(() => { const n = document.querySelector('#q_extra tbody tr:last-child [data-x="teenus"]'); if (n) n.focus(); }); };
  $('q_dl').onclick = async () => {
    const current = signQuoteLines();
    const { miss } = signQuoteTotals(current);
    const items = current.map(l => ({ kood: l.kood, variant: l.variant, teenus: SG.q[l.key].teenus, mood: SG.q[l.key].mood, materjal: SG.q[l.key].materjal, kogus: l.kogus, hind: num(SG.q[l.key].hind) }))
      .concat(signExtraRows().map(x => ({ kood: '', teenus: x.teenus, mood: x.mood, materjal: x.materjal, kogus: num(x.kogus), hind: num(x.hind) })));
    if (!items.length) { toast('Pakkumises pole ridu.'); return; }
    if (miss && !confirm(`${miss} märgil puudub hind (0 €). Kas laadin pakkumise ikkagi alla?`)) return;
    const b = $('q_dl'); b.disabled = true;
    try {
      const r = await fetch('/api/margid/pakkumine', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ items, meta: SG.meta, lisad: SG.extras.map(({ teenus, mood, materjal, hind }) => ({ teenus, mood, materjal, hind })) }) });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'Viga ' + r.status); }
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = `Hinnapakkumine_${(SG.meta.nr || '')}${SG.meta.objekt ? '_' + SG.meta.objekt : ''}.xlsx`.replace(/[\\/:*?"<>|]+/g, '_'); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Exceli hinnapakkumine laaditi alla. Hinnad jäid meelde.'); SG.qDirty = false;
      if (/^\d+$/.test(String(SG.meta.nr))) { SG.meta.nr = String(+SG.meta.nr + 1); SG.mem = null; await drawQuote(); }
    } catch (er) { toast('Viga: ' + er.message); }
    finally { const bb = $('q_dl'); if (bb) bb.disabled = false; }
  };
}

// Märgid → pakkumine (Pakkumised): märgid rendivahenditeks, postid/alused lisateenusteks; server lisab read ja avame pakkumise
function sgToOffer() {
  const d = $('q_dlg'); if (!d) return;
  const signs = SG.rows.filter(r => r.use && String(r.code || '').trim() && Math.round(num(r.count)) > 0);
  if (!signs.length) { toast('Vali märgid (linnuke ja kogus üle 0).'); return; }
  const lp = PRICES.filter(p => !p.fix && p.k !== 'kuu');
  const guess = re => (lp.find(p => re.test(p.nm) && !/tähispost/i.test(p.nm)) || {}).id || '';
  const ex = re => SG.extras.find(x => re.test(x.teenus) && num(x.kogus) > 0);
  const qPost = num((ex(/^post/i) || {}).kogus) || SG.postid || 0, qAlus = num((ex(/^vundament|^alus/i) || {}).kogus) || 0;
  const opt = sel => `<option value="">– jäta välja –</option>${lp.map(p => `<option value="${esc(p.id)}"${p.id === sel ? ' selected' : ''}>${esc(p.nm)} (${esc(KIND[p.k] || p.k)})</option>`).join('')}`;
  const total = signs.reduce((t, r) => t + Math.round(num(r.count)), 0);
  const offers = (SG.offers || []).filter(o => o.staatus !== 'kaotatud');
  d.innerHTML = `<form method="dialog" id="q_dform"><div class="dhead"><h2 id="q_dlg_t">Lisa märgid rendipakkumisse</h2><button type="button" class="dclose" aria-label="Sulge" title="Sulge (Esc)">✕</button></div>
    <div class="dbody">
      <p class="hint" style="margin:0"><b>${total} märki</b> (${signs.length} rida) lisatakse pakkumise <b>rendivahenditeks</b> (hinnakirja „Ajutine liiklusmärk“, 684 → tõkestustahvel, 686 → püsttähis). Kuurent arvutatakse rendipakkumise hinnakirja järgi. Exceli pakkumise tükihinnad jäävad Excelisse.</p>
      <label>Pakkumine<select name="id"><option value="uus">+ Uus pakkumine${SG.meta && SG.meta.objekt ? ' – ' + esc(SG.meta.objekt) : ''}</option>${offers.map(o => `<option value="${esc(o.id)}">${esc(o.nr + ' ' + (o.nm || '').slice(0, 50) + ' · ' + (STAT[o.staatus] || o.staatus))}</option>`).join('')}</select></label>
      <div class="g2"><label>Rendi kestus, kuud<input name="m" type="number" min="0.5" step="0.5" placeholder="pakkumise ehitusaeg" aria-describedby="q_mh"><span class="hint fh" id="q_mh">Tühi = pakkumise ehitusaeg (uuel 3 kuud).</span></label>
        <label class="ck" id="q_replace" hidden><input type="checkbox" name="asenda" checked> Asenda kõik selle pakkumise varasemad märgiloendi read</label></div>
      <div class="dsec"><b>Postid ja alused (valikuline)</b><p class="hint" style="margin:4px 0 8px">Ajutise märgi kuuhind sisaldab tavaliselt alust/posti. Püsimärkide postid ja vundamendid lisa siin – vali hinnakirja rida.${lp.length ? '' : ' Hinnakirjas pole ühekordseid teenuseid – lisa need lehel Hinnakiri.'}</p>
        <div class="g2"><label>Postid, tk<input name="q_post" type="number" min="0" step="1" value="${esc(qPost)}"></label><label>Hinnakirja rida<select name="p_post">${opt(guess(/(^|\s|-)(märgi)?post/i))}</select></label>
        <label>Vundamendid / alused, tk<input name="q_alus" type="number" min="0" step="1" value="${esc(qAlus)}"></label><label>Hinnakirja rida<select name="p_alus">${opt(guess(/vundament|alus|betoon/i))}</select></label></div></div>
    </div>
    <div class="dfoot"><span class="sp"></span><button type="button" class="dclose2">Tühista</button><button class="pri" type="submit" id="q_dgo">Lisa ja ava pakkumine</button></div></form>`;
  const close = () => d.close();
  d.querySelector('.dclose').onclick = close; d.querySelector('.dclose2').onclick = close;
  d.onclick = e => { if (e.target === d) close(); };
  const form = $('q_dform');
  const updateDestination = () => {
    $('q_replace').hidden = form.elements.id.value === 'uus';
    form.elements.asenda.disabled = $('q_replace').hidden;
    $('q_dgo').textContent = $('q_replace').hidden ? 'Loo ja ava rendipakkumine' : 'Lisa ja ava rendipakkumine';
  };
  form.elements.id.onchange = updateDestination;
  updateDestination();
  form.onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    const lisad = [['post', 'Märgipostid'], ['alus', 'Vundamendid / alused']].map(([k, nm]) => ({ pid: f.get('p_' + k), q: num(f.get('q_' + k)), nm })).filter(x => x.pid && x.q > 0);
    const id = f.get('id'); const b = $('q_dgo'); b.disabled = true;
    try {
      const r = await api('pakkumised/' + encodeURIComponent(id) + '/margid', { method: 'POST', body: { rows: signs.map(r => ({ code: r.code, name: r.name, variant: r.variant || '', count: Math.round(num(r.count)), use: true })), m: num(f.get('m')) || undefined, asenda: !!f.get('asenda'), lisad, meta: SG.meta } });
      close(); SG.qDirty = false; SG.offers = null; SG.mem = null;
      toast(`${r.nr}: lisatud ${r.lisatud.marke} märki (${r.lisatud.rent} rida, ${r.lisatud.m} kuud)${r.lisatud.lisa ? ' ja ' + r.lisatud.lisa + ' lisateenust' : ''}. Kontrolli kuuhindu ja rendi kestust.`);
      location.hash = '#/p/' + r.id + '/arvutus';
    } catch (er) { b.disabled = false; if (er.message !== 'login') toast(er.message); }
  };
  d.showModal();
}

// ---------- sisselogimine, esimene admin, parooli taastamine ----------
function authShell(inner) {
  if (document.body.classList.contains('too-top')) {
    RPETOO.destroy();
    document.body.classList.remove('too-top');
  }
  $('nav').hidden = true; document.querySelector('nav.me').hidden = true; document.body.classList.add('auth'); if ($('sub')) $('sub').hidden = true;
  document.title = 'RPE Haldus';
  app.innerHTML = `<div class="card login"><div class="login-brand"><picture><source srcset="logo-hele.png" media="(prefers-color-scheme: dark)"><img class="login-logo" src="logo.png" alt="RPE"></picture><span>Haldus</span></div>${inner}</div>
    <p class="login-foot">RPE Liikluskorraldus OÜ</p>`;
}
function showLogin(msg) {
  authShell(`<form id="lf" class="aform"><h2>Logi sisse</h2>${msg ? `<p class="note">${esc(msg)}</p>` : ''}
    <label>E-post või kasutajanimi<input type="text" id="lem" autocapitalize="none" spellcheck="false" autocomplete="username" required autofocus></label>
    <label>Parool<input type="password" id="lpw" autocomplete="current-password" required></label>
    <p class="ferr" id="lerr" role="alert"></p><button class="pri wide">Logi sisse</button>
    <p class="alt"><a href="#" id="lforgot">Unustasid parooli?</a></p></form>`);
  $('lf').onsubmit = async e => {
    e.preventDefault();
    try { await api('login', { method: 'POST', body: { email: $('lem').value, password: $('lpw').value } }); if (/^#\/taasta/.test(location.hash)) location.hash = '#/'; await boot(); }
    catch (er) { $('lerr').textContent = er.message; }
  };
  $('lforgot').onclick = e => { e.preventDefault(); showForgot($('lem').value); };
}
function showForgot(email) {
  authShell(`<form id="ff" class="aform"><h2>Parooli taastamine</h2><p class="hint lead">Sisesta oma e-post. Saadame sinna lingi, millega saad uue parooli määrata.</p>
    <label>E-post<input type="email" id="fem" value="${esc(email || '')}" required autofocus></label>
    <p class="ferr" id="ferr" role="alert"></p><button class="pri wide">Saada link</button>
    <p class="alt"><a href="#" id="fback">← Tagasi sisselogimisse</a></p></form>`);
  $('fback').onclick = e => { e.preventDefault(); showLogin(); };
  $('ff').onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
    try { const r = await api('unustasin', { method: 'POST', body: { email: $('fem').value } }); $('ferr').className = 'ferr ok'; $('ferr').textContent = r.teade + ' Vaata ka rämpsposti kausta.'; }
    catch (er) { $('ferr').className = 'ferr'; $('ferr').textContent = er.message; }
    finally { b.disabled = false; }
  };
}
function showReset(token) {
  authShell(`<form id="rf" class="aform"><h2>Määra uus parool</h2>
    <label>Uus parool (vähemalt 8 märki)<input type="password" id="rp1" autocomplete="new-password" minlength="8" required autofocus></label>
    <label>Korda parooli<input type="password" id="rp2" autocomplete="new-password" required></label>
    <p class="ferr" id="rerr" role="alert"></p><button class="pri wide">Salvesta ja logi sisse</button>
    <p class="alt"><a href="#/" id="rback">← Tagasi sisselogimisse</a></p></form>`);
  $('rback').onclick = e => { e.preventDefault(); history.replaceState(null, '', '#/'); showLogin(); };
  $('rf').onsubmit = async e => {
    e.preventDefault();
    if ($('rp1').value !== $('rp2').value) { $('rerr').textContent = 'Paroolid ei ühti.'; return; }
    try { await api('taasta', { method: 'POST', body: { token, password: $('rp1').value } }); location.hash = '#/'; toast('Parool on määratud.'); await boot(); }
    catch (er) { $('rerr').textContent = er.message; }
  };
}
function showSetup(oldPw, pakett) {
  if (pakett && !oldPw) return authShell(`<h2>Admin on veel loomata</h2><p class="hint lead">Turvalisuse huvides luuakse esimene admin ainult Synology DSM-is, mitte veebis.</p>
    <ol class="steps"><li>Ava DSM-is <b>Package Center</b> → <b>Manual Install</b>.</li><li>Vali sama RPE Pakkumiste SPK-fail.</li><li>Viisardis sisesta admini nimi, e-post ja parool.</li><li>Kui paigaldus on lõppenud, vajuta allolevat nuppu ja logi sisse.</li></ol>
    <button class="pri wide" onclick="location.reload()">Kontrolli uuesti</button>`);
  authShell(`<form id="sf1" class="aform"><h2>Loo admini konto</h2><p class="hint lead">Rakendusel pole veel kasutajaid. Esimene kasutaja on admin: tema saab lisada teisi kasutajaid ja muuta seadeid.</p>
    ${oldPw ? '<label>Senine rakenduse parool<input type="password" id="sold" required></label>' : ''}
    <label>Nimi<input id="snm" required autofocus autocomplete="name"></label>
    <label>E-post<input type="email" id="sem" required autocomplete="username"></label>
    <label>Parool (vähemalt 8 märki)<input type="password" id="sp1" minlength="8" required autocomplete="new-password"></label>
    <label>Korda parooli<input type="password" id="sp2" required autocomplete="new-password"></label>
    <p class="ferr" id="serr" role="alert"></p><button class="pri wide">Loo admin ja logi sisse</button></form>`);
  $('sf1').onsubmit = async e => {
    e.preventDefault();
    if ($('sp1').value !== $('sp2').value) { $('serr').textContent = 'Paroolid ei ühti.'; return; }
    try { await api('seadistus', { method: 'POST', body: { nimi: $('snm').value, email: $('sem').value, password: $('sp1').value, oldPassword: oldPw ? $('sold').value : undefined } }); await boot(); }
    catch (er) { $('serr').textContent = er.message; }
  };
}
$('logout').onclick = async () => { const lm = LEAVE && LEAVE.msg('unload'); if (lm && !confirm(lm)) return; LEAVE = null; await api('logout', { method: 'POST' }); ME = null; showLogin(); };

// ---------- minu konto ----------
async function accountView() {
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Minu konto</h1></div>
  <form class="card" id="acf"><h2>Andmed</h2><div class="g"><label>Nimi<input name="nimi" value="${esc(ME.nimi)}" required autocomplete="name"></label><label>E-post<input value="${esc(ME.email)}" disabled></label><label>Roll<input value="${ME.roll === 'admin' ? 'Admin' : 'Kasutaja'}" disabled></label></div>
    <p class="hint" style="margin-top:8px">E-posti ja rolli muudab admin${isAdmin() ? ' (lehel <a href="#/kasutajad">Kasutajad</a> või <a href="#/haldus">Haldus</a>)' : ''}.</p>
    <button class="pri">Salvesta</button></form>
  <form class="card" id="apf"><h2>Muuda parooli</h2><div class="g"><label>Praegune parool<input type="password" name="old" autocomplete="current-password" required></label><label>Uus parool (vähemalt 8 märki)<input type="password" name="p1" autocomplete="new-password" minlength="8" required></label><label>Korda uut parooli<input type="password" name="p2" autocomplete="new-password" required></label></div>
    <p class="hint" style="margin-top:8px">Pärast parooli muutmist logitakse sinu teised seadmed välja.</p><button class="pri">Muuda parooli</button></form>
  <section class="card" id="amn"><h2>Minu menüü</h2><p class="hint">Peida osad, mida sa praegu ei vaja – menüü läheb lühemaks. See muudab ainult sinu vaadet selles brauseris, õigused jäävad samaks. Seaded on alati nähtaval.</p>
    <div class="mods">${Object.keys(SECTIONS).filter(k => k !== 'set' && visTabs(k).length).map(k => `<label class="modopt"><input type="checkbox" data-mn="${k}"${menuHidden().includes(k) ? '' : ' checked'}><span class="sw"></span><span><b>${esc(SECTIONS[k].t)}</b><small>${menuHidden().includes(k) ? 'peidetud' : 'nähtav'}</small></span></label>`).join('')}</div></section></div>`;
  document.querySelectorAll('#amn [data-mn]').forEach(cb => cb.onchange = () => {
    const h = new Set(menuHidden()); if (cb.checked) h.delete(cb.dataset.mn); else h.add(cb.dataset.mn);
    const left = Object.keys(SECTIONS).filter(k => k !== 'set' && visTabs(k).length && !h.has(k));
    if (!left.length && !isAdmin()) { cb.checked = true; h.delete(cb.dataset.mn); toast('Vähemalt üks osa peab jääma nähtavale.'); return; }
    setMenuHidden([...h]); navUser(); cb.closest('label').querySelector('small').textContent = cb.checked ? 'nähtav' : 'peidetud';
  });
  $('acf').onsubmit = async e => { e.preventDefault(); const r = await api('mina', { method: 'PUT', body: { nimi: new FormData(e.target).get('nimi') } }); ME = r.kasutaja; navUser(); toast('Salvestatud.'); };
  $('apf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    if (f.get('p1') !== f.get('p2')) { toast('Uued paroolid ei ühti.'); return; }
    try { await api('mina', { method: 'PUT', body: { oldPassword: f.get('old'), newPassword: f.get('p1') } }); e.target.reset(); toast('Parool muudetud.'); } catch (er) { if (er.message !== 'login') toast(er.message); }
  };
}

// ---------- abi ----------
function helpView(open) {
  const sec = (id, title, body, show = true) => show ? `<details class="card" id="abi_${id}"${open === id ? ' open' : ''}><summary><h2>${title}</h2></summary><div class="abi">${body}</div></details>` : '';
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Abi</h1></div><p class="hint lead">Lühijuhendid programmi osade kohta. Klõpsa pealkirjal, et juhend avada.</p>
  <label class="aita-sw keep"><input type="checkbox" class="aita-cb"><span class="sw"></span><span><b>Aita mõista</b><small>Näitab programmis selgitavaid väikeseid tekste. Kui lüliti on väljas, on need peidus.</small></span></label>
  ${sec('pakkumine', 'Pakkumise koostamine päringust', `<ol>
    <li>Ava <b>Pakkumised → + Uus päringust → Võta Outlookist</b> ja vali kiri. Rakendus alustab analüüsi kohe. Võid ka kleepida kirja teksti või lohistada salvestatud .eml-faili ja vajutada <b>Analüüsi päringut</b>.</li>
    <li>Kontrolli kliendi tähtaega, kululoendit ja tööde kestust. Kui lingitud failid on laaditud, saad analüüsi nendega korrata. Jaotises <b>Mis failidest leiti</b> on loetud andmed koos failinimedega.</li>
    <li>Vali <b>Loo mustand ja ava kontroll</b>. Kontrolli ühikhindu ja kinnita ajutiste märkide kogused. Kaardilt pakutud sõidukauguse saad lisada jaotises <b>Arvuta hind</b> pärast ligipääsu kontrolli.</li>
    <li>Vaates <b>Vaata ja saada</b> laadi alla hinnapakkumise PDF ja kliendi kululoend ning lisa need e-kirjale. Kui lähteinfo puudub, saad samast vaatest kopeerida küsimused kliendile või alla laadida mustandi.</li></ol>
    <h3>Kuidas saada ajutiste märkide kogused?</h3>
    <p>Kasuta ehitusaegse liikluskorralduse skeemi või kinnitatud märkide loendit. AutoCADis salvesta joonis <b>SAVEAS → DXF</b> või ekspordi plokkide nimed ja kogused käsuga <b>DATAEXTRACTION</b>. Märgiloendis laadi fail üles, kontrolli koguseid ja vali <b>Lisa märgid rendipakkumisse</b>.</p>
    <p>Rakendus loeb toetatud DWG-d, tekstipõhist DXF-i ja tekstikihiga PDF-i kohapeal. AutoCAD 2007 DWG puhul salvesta DXF või uuem DWG. Skaneeringu või pildi puhul saad lubada tehisaru lehel <b>Seaded → Tehisaru</b> ja valida analüüsis <b>Kasuta tehisaru</b>. Kontrolli kogused ning kihid originaali järgi.</p>

    <h3>Outlooki ühendus (Microsoft 365)</h3>
    <p>Admin registreerib ühe korra Microsoft Entra ID-s rakenduse (juhend avaneb, kui vajutad esimest korda <b>Võta Outlookist</b>) ja sisestab selle ID-d. Iga kasutaja logib seejärel ühe korra oma Microsofti kontoga sisse: programm näitab koodi, see sisestatakse lehel microsoft.com/devicelogin. Igaüks näeb ainult oma postkasti. Programm ainult loeb kirju – midagi ei saadeta, muudeta ega kustutata. Ühenduse saab katkestada samas aknas („Katkesta ühendus“).</p>`, can('pakkumised'))}
  ${sec('margid', 'Märgiloendaja ja märkide hinnapakkumine', `<ol>
    <li><b>Märgid</b> → lae liikluskorralduse skeem (PDF). Tähised loetakse joonise tekstist; legend ja tiitliplokk jäetakse välja.</li>
    <li>Täpseim: AutoCADis <b>DATAEXTRACTION</b> → plokkide nimed ja kogused CSV/Excelina → lae sama koha peal. Tundmatu ploki nimele määra tähis üks kord – see jääb meelde.</li>
    <li>Kontrolli kogused. Kui vajad kliendile tükihindadega faili, vali <b>Sisesta Exceli hinnad</b>. Rendiks vali <b>Lisa märgid rendipakkumisse</b> ja kontrolli kuuhindu pakkumises.</li></ol>`, can('margid'))}
  ${sec('tooajad', 'Tööajad WhatsAppi gruppidest (ilma botita)', `<p>Töötab ilma igasuguse botita – piisab kord kuus vestluste eksportimisest.</p><ol>
    <li>Telefonis ava objekti grupp → <b>⋮ → Veel → Ekspordi vestlus</b> (Android) või grupi nimi → <b>Ekspordi vestlus</b> (iPhone) → <b>Ilma meediata</b>.</li>
    <li>Saada fail endale e-postiga või salvesta. Tee sama iga grupiga.</li>
    <li><b>Tööajad</b> → lohista .txt/.zip failid → kontrolli grupi (objekti) nimesid → <b>Loe sisse ja arvuta tunnid</b>.</li>
    <li>Punased read vajavad kontrolli (algus või lõpp puudub, kattuvad ajad, ainult kestus). Paranda lahtris – käsitsi muudetud rida ei kirjutata järgmisel impordil üle.</li>
    <li><b>Nimed</b>: seo sama inimese eri nimed („Aadu“, „Aadu Tamm“, telefoninumber) üheks; „-“ = mitte töötaja.</li>
    <li><b>Laadi Excel</b> – kokkuvõte töötajate ja objektide kaupa ning kõik vahetused koos algse sõnumiga.</li></ol>
    <p class="hint">Mida programm mõistab: „Alustan“, „Lõpetan“ (aeg sõnumi kellast või tekstist, nt „alustasin 7.30“), „19.00–00.00“, „Eile tegin 17–22“, „Aadu alustas kell 13“, „Aadu ja Mart alustasid 8.00“, „3.12 tegin 8–17“. Ei loe tööajaks: küsimusi, „homme…“, aadresse (Pärnu mnt 15–17), teede sulgemise aegu, lõunapausi. Sama kuu uuesti importimine asendab ainult selle vestluse ajavahemiku automaatsed read.</p>`, can('tooajad'))}
  ${sec('bot', 'Automaatne kogumine Telegrami botiga – valikuline', `<p>Bot pole kohustuslik: ilma selleta töötab kõik ülaltoodud ekspordi kaudu. Kui objektide grupid on Telegramis, kogub bot „Alustan“ / „Lõpetan“ sõnumid ise ja tunnid ilmuvad kuu ülevaatesse (allikas „Telegram“). NAS ühendub Telegramiga ise – porte avama ega domeeni vaja pole.</p><ol>
    <li>Telegramis <b>@BotFather</b> → <code>/newbot</code> → nimi ja kasutajanimi (lõpeb „bot“) → kopeeri token.</li>
    <li>@BotFatheris <code>/setprivacy</code> → vali bot → <b>Disable</b> (muidu ei näe bot grupi tavalisi sõnumeid).</li>
    <li>${isAdmin() ? '<a href="#/tooajad/telegram">Tööajad → Telegram</a>' : 'Tööajad → Telegram (admin)'}: kleebi token, lülita „Kogu tööajad Telegramist“ sisse ja salvesta.</li>
    <li>Lisa bot iga objekti gruppi ja kirjuta grupis <code>/objekt Viimsi</code> (sama nimi nagu WhatsAppi impordis).</li></ol>
    <p class="hint">WhatsAppi ametlik API ei luba botil tavalise grupi liige olla, seega WhatsAppi gruppide puhul jääb kord kuus eksport. Sama vahetust ei arvestata kaks korda: kui sama inimese sama päeva algus ja lõpp on nii WhatsAppist kui Telegramist, jääb üks. Enne automaatset kogumist teavita töötajaid, milleks gruppide sõnumeid kasutatakse (tööaja arvestus), kui kaua andmeid hoitakse ja kes neid näeb. Tööaegadele ligipääsu saab anda ainult valitud kasutajatele (Kasutajad → Ligipääs).</p>`, can('tooajad'))}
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
let TT = null;
let workSaveTimer = null;
let workWrite = Promise.resolve();
let pendingWorkSave = null;
const hhmm = value => {
  const match = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(String(value || '').trim());
  if (!match) return '';
  const hours = +match[1], minutes = +(match[2] || 0);
  if (hours > 24 || minutes > 59 || hours === 24 && minutes) return '';
  return String(hours % 24).padStart(2, '0') + ':' + (match[2] || '00');
};
const diffH = (a, b) => { if (!a || !b) return 0; const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); let d = (h2 * 60 + m2) - (h1 * 60 + m1); if (d <= 0) d += 1440; return Math.round(d / 60 * 100) / 100; };
async function workView(id) {
  if (id === 'hooldus' && isAdmin()) {
    const data = await api('too/andmed');
    const rules = [
      ['gpsLopp','GPS-i lõpetamisreegel',{'':'Navireci üldseade',kinnita:'Töötaja kinnitab',osaline:'Mõõda läbitud osa',auto:'Lõpeta GPS-i põhjal'}],
      ['gpsAlgus','Töö algus',{kasitsi:'Töötaja alustab',auto:'GPS võib alustada'}],
      ['toosoit','Sõiduaeg',{jah:'Arvesta tööajaks',ei:'Arva tuvastatud sõit maha'}],
      ['toopaus','Seisak',{selgita:'Küsi töötajalt põhjust',auto:'Arvesta pikk seisak pausiks'}]
    ];
    app.innerHTML = '<h1>Hooldustööde reeglid</h1>' + (data.toolaadid.map(t => `<form class="card" data-rule-id="${esc(t.id)}">
      <h2>${esc(data.hooajad[t.hooaeg])} · ${esc(t.nimi)}</h2><div class="g2">
      ${rules.map(([k,label,options])=>`<label>${label}<select name="${k}">${Object.entries(options).map(([v,n])=>`<option value="${v}"${t[k]===v?' selected':''}>${n}</option>`).join('')}</select></label>`).join('')}</div>
      <button class="pri">Salvesta</button></form>`).join('') || '<p>Lisa tööliik tööplaanis.</p>');
    app.querySelectorAll('[data-rule-id]').forEach(form=>form.onsubmit=async e=>{
      e.preventDefault();
      await api('too/toolaad',{method:'POST',body:{id:form.dataset.ruleId, ainultReeglid:true,...Object.fromEntries(new FormData(form))}});
      toast('Reeglid salvestatud');
    });
    return;
  }
  if (id === 'reeglid') return workRules();
  if (id === 'telegram') return workTelegram();
  const part = id === 'import' || id === 'nimed' ? id : 'kuu';
  const list = await api('tooajad');
  if (part === 'import') return workImport(list);
  if (part === 'nimed') return workNames(list);
  const current = today().slice(0, 7);
  const kuu = id || current;
  const [tt, rr] = await Promise.all([api('tooajad/' + kuu), api('tooajad/reeglid').catch(() => ({}))]);
  TT = tt; TT.kuu = kuu; TT.kuud = list.kuud; TT.rules = rr.reeglid || { maxVahetus: 16 };
  // Mobiilis näita suure kuu puhul alustuseks kontrolli vajavaid vahetusi.
  const vis = (TT.kirjed || []).filter(e => !e.peidetud);
  TT.limit = 50; TT.fwarn = mobile() && vis.length > 60 && vis.some(e => e.warn); TT.autoWarn = TT.fwarn;
  const shiftMonth = delta => {
    const date = new Date(kuu + '-01T12:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + delta);
    return date.toISOString().slice(0, 7);
  };
  const older = shiftMonth(-1), newer = shiftMonth(1);
  const all = [...new Set([current, kuu, ...list.kuud])].sort().reverse();
  app.innerHTML = `<div class="wrap"><div class="phead tt-head work-cover"><h1>Tööajad</h1>
    <div class="tt-month">
      <button type="button" id="tt_prev" aria-label="Eelmine kuu" title="${esc(kuuNimi(older))}">‹</button>
      <select id="tt_m" aria-label="Kuu">${all.map(k => `<option value="${k}"${k === kuu ? ' selected' : ''}>${esc(kuuNimi(k))}</option>`).join('')}</select>
      <button type="button" id="tt_next" aria-label="Järgmine kuu" title="${esc(kuuNimi(newer))}">›</button>
    </div>
    ${isAdmin() ? '<a href="#/kasutajad/tootajad" class="btn">Töötajate haldus</a>' : ''}
    <label>Exceli algus<input id="tt_export_from" type="date" value="${kuu}-01"></label><label>Exceli lõpp<input id="tt_export_until" type="date"></label><button type="button" class="pri" id="tt_export" hidden>Laadi Excel</button>
  </div><div id="tt_body"></div></div>`;
  const openMonth = k => { location.hash = '#/tooajad/' + k; };
  $('tt_m').onchange = e => openMonth(e.target.value);
  $('tt_prev').onclick = () => openMonth(older);
  $('tt_next').onclick = () => openMonth(newer);
  $('tt_export').onclick = async e => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      await flushWorkSave();
      if (!button.isConnected || TT.saveState === 'err') return;
      const filters = new URLSearchParams({ tootaja: TT.filt || '', algus: $('tt_export_from')?.value || '', lopp: $('tt_export_until')?.value || '' });
      const response = await fetch('/api/tooajad/' + kuu + '/xlsx?' + filters, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Tööaja Exceli faili ei õnnestunud alla laadida.');
      download('Tooajad_' + kuu + '.xlsx', await response.blob(), response.headers.get('Content-Type'));
    } catch (error) { toast(error.message); }
    finally { button.disabled = false; }
  };
  drawWork();
}
const KUUD = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const kuuNimi = k => { const [y, m] = String(k).split('-'); return KUUD[+m - 1] ? KUUD[+m - 1] + ' ' + y : k; };
function workImport(list) {
  app.innerHTML = `<div class="wrap"><div class="row" style="margin-bottom:16px"><h1 class="sp">Impordi WhatsAppi vestlused</h1><a class="btn" href="#/abi/tooajad">Abi</a></div>
  <section class="card work-upload"><h2>Vali vestluste failid</h2>
  <details class="upload-guide"><summary>Kuidas vestlusi WhatsAppist eksportida?</summary><ol class="tt-steps">
    <li><span class="wn">1</span><div><b>Ekspordi</b> iga objekti grupp: WhatsAppis ava grupp → ⋮ → Veel → <b>Ekspordi vestlus</b> (Android) või grupi nimi → <b>Ekspordi vestlus</b> (iPhone) → <b>Ilma meediata</b>.</div></li>
    <li><span class="wn">2</span><div><b>Lohista</b> saadud .txt või .zip failid alloleva kasti sisse (mitu korraga) või vali need.</div></li>
    <li><span class="wn">3</span><div><b>Kontrolli</b> objektide (gruppide) nimesid ja vajuta „Arvuta töötunnid“. Tulemus avaneb kuu ülevaates.</div></li></ol></details>
    <div id="tt_drop" class="drop tt-drop"><div class="tt-dropic" aria-hidden="true">⇪</div><p style="margin:0 0 10px;font-weight:600">Vali WhatsAppist eksporditud .txt- või .zip-failid</p><input type="file" id="tt_f" aria-label="WhatsAppi vestluste failid" multiple accept=".txt,.zip" style="max-width:360px"></div>
    <div id="tt_files"></div></section>
  ${list.kuud.length ? `<div class="card"><h2>Arvestatud kuud</h2><div class="chips">${list.kuud.map(k => `<a class="btn" href="#/tooajad/${esc(k)}">${esc(kuuNimi(k))}</a>`).join('')}</div></div>` : ''}</div>`;
  let picked = [];
  const showPicked = () => {
    $('tt_files').innerHTML = picked.length ? `<h3 class="mg-h3">Valitud failid (${picked.length})</h3><div class="scroll"><table class="stack tt-imp"><thead><tr><th>Fail</th><th>Objekt (grupp)</th><th></th></tr></thead><tbody>${picked.map((f, i) => `<tr><td>${esc(f.name)}</td><td><input data-tg="${i}" value="${esc(f.group)}" aria-label="Objekt failile ${esc(f.name)}"></td><td><button class="x" data-rm="${i}" aria-label="Eemalda" title="Eemalda">✕</button></td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:12px"><button class="pri" id="tt_go">Arvuta töötunnid</button><span class="saved" id="tt_st" aria-live="polite"></span></div>` : '';
    labelCells();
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
  const add = fl => { let skip = 0; for (const f of fl) { if (!/\.(txt|zip)$/i.test(f.name)) { skip++; continue; } if (!picked.some(p => p.name === f.name && p.file.size === f.size)) picked.push({ name: f.name, file: f, group: groupOf(f.name) || 'Grupp' }); } if (skip) toast(`${skip} faili jäeti vahele – sobivad ainult .txt ja .zip.`); showPicked(); };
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
  const fh = RPEUI.fh; // 10,33 (koma brauseri keelest sõltumata)
  // Soovitus: lühem nimi, millega mõni teine nimi algab (nt „Aadu“ → „Aadu Tamm“)
  const sugg = w => al[w] ? '' : (names.find(n => n !== w && n.toLowerCase().startsWith(w.toLowerCase() + ' ')) || '');
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Seo töötajate nimed</h1>
  <div class="card"><p class="hint">Kui sama inimene on gruppides eri nimega (nt „Aadu“, „Aadu Tamm“, telefoninumber), kirjuta kõigile sama nimi. „-“ = pole töötaja (nt juhataja, kes ainult kirjutab) – tema tunde ei arvestata. Kehtib kõigil kuudel, ka varem imporditutel.</p>
    ${names.length ? `<div class="scroll"><table class="stack tt-names"><thead><tr><th>Nimi vestluses</th><th class="n">Tunnid (viimased kuud)</th><th>Arvesta nime all</th></tr></thead><tbody>${names.map(w => { const s = sugg(w); return `<tr${al[w] ? ' class="tt-set"' : ''}><td>${esc(w)}</td><td class="n">${raw.get(w) ? fh(raw.get(w)) : ''}</td><td><div class="tt-al"><input data-al="${esc(w)}" value="${esc(al[w] || '')}" placeholder="sama nimi" list="tt_wl" aria-label="Arvesta nime ${esc(w)} all">${s ? `<button type="button" class="tt-sug" data-sug="${esc(s)}" title="Sama inimene?">= ${esc(s)}?</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>
    <datalist id="tt_wl">${targets.map(w => `<option value="${esc(w)}">`).join('')}<option value="-"></datalist>
    <div class="row tt-savebar"><button class="pri" id="tt_als">Salvesta nimeseosed</button><span class="saved" id="tt_alst"></span></div>` : '<p class="empty">Nimesid veel pole – lae esmalt vestlused.<br><br><a class="btn pri" href="#/tooajad/import">Impordi WhatsAppist</a></p>'}</div></div>`;
  labelCells();
  const card = app.querySelector('.card');
  card.onclick = e => { const b = e.target.closest('[data-sug]'); if (!b) return; const i = b.closest('td').querySelector('[data-al]'); i.value = b.dataset.sug; i.dispatchEvent(new Event('input', { bubbles: true })); b.remove(); };
  card.oninput = e => { if (!e.target.dataset.al) return; e.target.closest('tr').classList.toggle('tt-chg', e.target.value.trim() !== (al[e.target.dataset.al] || '')); const n = card.querySelectorAll('tr.tt-chg').length; const st = $('tt_alst'); if (st) st.textContent = n ? `${n} muudatust salvestamata` : ''; };
  LEAVE = { hash: location.hash, msg: () => { const n = card.isConnected ? card.querySelectorAll('tr.tt-chg').length : 0; return n ? `${n} nimeseose muudatust on salvestamata. Kas lahkud ilma salvestamata?` : ''; } };
  if ($('tt_als')) $('tt_als').onclick = async () => {
    const cur = {}; document.querySelectorAll('[data-al]').forEach(i => { const v = i.value.trim(); if (v && v !== i.dataset.al) cur[i.dataset.al] = v; });
    await api('tooajad/tootajad', { method: 'PUT', body: { aliases: cur } }); card.querySelectorAll('tr.tt-chg').forEach(tr => tr.classList.remove('tt-chg')); toast('Nimeseosed salvestatud.'); workView('nimed');
  };
}
function workSaveStatus(month, text, state) {
  month.saveText = text;
  month.saveState = state;
  const status = TT === month && $('tt_sv');
  if (status) { status.textContent = text; status.dataset.st = state; }
}
function flushWorkSave() {
  clearTimeout(workSaveTimer);
  if (!pendingWorkSave) return workWrite;
  const { month, kirjed } = pendingWorkSave;
  pendingWorkSave = null;
  workWrite = workWrite.then(async () => {
    try {
      const r = await api('tooajad/' + month.kuu, { method: 'PUT', body: { kirjed, ver: month.ver, tgSeq: month.tgSeq } });
      month.ver = r.ver;
      if (!pendingWorkSave) workSaveStatus(month, 'Salvestatud', 'ok');
    } catch (e) {
      workSaveStatus(month, 'Salvestamata', 'err');
      if (e.message !== 'login') toast(e.status === 409 ? 'Keegi teine muutis vahepeal seda kuud. Lae leht uuesti.' : 'Salvestamine ebaõnnestus: ' + e.message);
    }
  });
  return workWrite;
}
function ttSave() {
  pendingWorkSave = { month: TT, kirjed: clone(TT.kirjed) };
  workSaveStatus(TT, 'Salvestamata…', 'wait');
  clearTimeout(workSaveTimer);
  workSaveTimer = setTimeout(flushWorkSave, 700);
}
function addWorkShift() {
  TT.kirjed.push({ worker: TT.filt || '', group: TT.fgrp || '', date: today().startsWith(TT.kuu) ? today() : TT.kuu + '-01', start: '', end: '', hours: 0, manual: true, src: [], warn: 'Puudub algus- ja lõpuaeg.' });
  TT.fwarn = false;
  drawWork();
  const field = document.querySelector(`#tt_t tr[data-i="${TT.kirjed.length - 1}"] [data-k="${TT.filt ? 'date' : 'worker'}"]`);
  if (field) {
    field.scrollIntoView({ block: 'center' });
    field.focus({ preventScroll: true });
  }
}
function drawWork() {
  const el = $('tt_body'); if (!el) return;
  const K = (TT.kirjed || []).filter(e => !e.peidetud);
  $('tt_export').hidden = !K.length;
  if (!K.length) {
    const latest = TT.kuud[0];
    el.innerHTML = `<section class="card work-empty"><h2>${esc(kuuNimi(TT.kuu))} vahetused</h2>
      <p class="hint">Sel kuul pole vahetusi. Lisa vahetus käsitsi või impordi vestlus, et lugeda sõnumitest töö algus- ja lõpuajad.</p>
      <div class="row"><a class="btn pri" href="#/tooajad/import">Impordi WhatsAppist</a><button type="button" id="tt_add">Lisa vahetus käsitsi</button>
      ${latest && latest !== TT.kuu ? `<a class="btn" href="#/tooajad/${esc(latest)}">Viimane andmetega kuu · ${esc(kuuNimi(latest))}</a>` : ''}</div></section>`;
    $('tt_add').onclick = addWorkShift;
    return;
  }
  const workers = [...new Set(K.map(e => e.worker))].sort((a, b) => a.localeCompare(b)), groups = [...new Set(K.map(e => e.group))].sort();
  const tally = () => {
    const all = { hours: 0, groups: new Map() };
    const people = new Map();
    for (const row of K) {
      if (!people.has(row.worker)) people.set(row.worker, { hours: 0, groups: new Map(), days: new Set() });
      const person = people.get(row.worker);
      const hours = +row.hours || 0;
      if (hours > 0) person.days.add(row.date);
      for (const entry of [all, person]) {
        entry.hours += hours;
        entry.groups.set(row.group, (entry.groups.get(row.group) || 0) + hours);
      }
    }
    return { all, people };
  };
  let hoursBy = tally();
  const sum = (worker, group) => {
    const entry = worker === undefined ? hoursBy.all : hoursBy.people.get(worker);
    const hours = group === undefined ? entry?.hours : entry?.groups.get(group);
    return Math.round((hours || 0) * 100) / 100;
  };
  const warns = K.filter(e => e.warn).length;
  if (TT.filt === '!') { TT.filt = ''; TT.fwarn = true; }
  const f = TT.filt || '', fg = TT.fgrp || '', fw = !!TT.fwarn;
  const rows = (TT.kirjed || []).map((e, i) => Object.assign({ i }, e)).filter(e => !e.peidetud).filter(e => (!f || e.worker === f) && (!fg || e.group === fg) && (!fw || e.warn)).sort((a, b) => a.worker.localeCompare(b.worker) || a.date.localeCompare(b.date) || String(a.start).localeCompare(String(b.start)));
  const fh = RPEUI.fh; // 10,33 (koma brauseri keelest sõltumata)
  const wWarn = w => K.filter(e => e.worker === w && e.warn).length;
  const totH = sum();
  // ridade vahele töötaja vahepealkiri (nimi, vahetused, tunnid)
  let body = '', prev = null;
  const lim = mobile() && rows.length > (TT.limit || 50) ? (TT.limit || 50) : rows.length;
  for (const e of rows.slice(0, lim)) {
    if (e.worker !== prev) { prev = e.worker; const my = rows.filter(x => x.worker === e.worker), ww = my.filter(x => x.warn).length;
      body += `<tr class="tt-grp"><td colspan="8" data-l=""><b>${esc(e.worker || '(nimeta)')}</b><span>${my.length} vahetust · ${fh(my.reduce((t, x) => t + (+x.hours || 0), 0))} h</span>${ww ? `<span class="tt-wc">${ww} kontrollida</span>` : ''}</td></tr>`; }
    const miss = k => e.warn && !hhmm(e[k]) ? ' zero' : '';
    body += `<tr data-i="${e.i}"${e.warn ? ' class="tt-warn"' : ''}>
      <td><input data-k="worker" value="${esc(e.worker)}" class="tt-w" placeholder="nimi" aria-label="Töötaja" list="tt_wl"></td><td><input data-k="group" value="${esc(e.group)}" class="tt-g" aria-label="Objekt"></td>
      <td><input data-k="date" ${RPEUI.dAttr(e.date)} class="tt-d" aria-label="Kuupäev"></td><td><input data-k="start" value="${esc(e.start)}" class="tt-t${miss('start')}" placeholder="hh:mm" inputmode="numeric" aria-label="Algus"></td><td><input data-k="end" value="${esc(e.end)}" class="tt-t${miss('end')}" placeholder="hh:mm" inputmode="numeric" aria-label="Lõpp"></td>
      <td class="n"><input data-k="hours" type="text" inputmode="decimal" value="${esc(RPEUI.nShow(e.hours))}" class="tt-h" aria-label="Tunnid"></td>
      <td><span class="tt-wmsg"${e.warn ? '' : ' hidden'}>${esc(e.warn)}</span><input data-k="markus" value="${esc(e.markus || '')}" placeholder="märkus" class="tt-m" aria-label="Märkus">${(e.src || []).length || e.louna || e.allikas === 'kaart' ? `<div class="tt-src" title="${esc((e.src || []).join('\n'))}">${e.allikas === 'kaart' ? `<span class="tt-srcb">Kaart${e.pausid ? ' · paus ' + esc(e.pausid) + ' h' : ''}</span> ` : e.allikas === 'telegram' ? '<span class="tt-srcb">Telegram</span> ' : ''}${e.louna ? `<span class="tt-srcb">lõuna −${esc(String(e.louna).replace('.', ','))} h</span> ` : ''}${esc((e.src || []).join(' · '))}</div>` : ''}</td>
      <td><button class="x" data-del="${e.i}" aria-label="Kustuta vahetus" title="Kustuta">✕</button></td></tr>`;
  }
  el.innerHTML = `<div class="kpis tt-kpis">
      <div class="kpi"><small>Töötajaid</small><b>${workers.length}</b><span>${groups.length} objekti</span></div>
      <div class="kpi good"><small>Tunde kokku</small><b id="tt_tot_hours">${fh(totH)}</b><span>${K.length} vahetust</span></div>
      <button type="button" class="kpi ${warns ? 'warnk' : 'good'} tt-kw" data-fwarn="1" id="tt_warn_card"${warns ? '' : ' disabled'}>
        <small>Kontrolli vahetusi</small><b id="tt_warn_count">${warns}</b><span id="tt_warn_text">${warns ? 'Näita kontrolli vajavaid vahetusi' : 'Kõik korras'}</span>
      </button>
    </div>
    <div class="card"><h2>Kokkuvõte – ${esc(kuuNimi(TT.kuu))}</h2>
    <div class="scroll"><table class="stack tt-sum"><thead><tr><th>Töötaja</th>${groups.map(g => `<th class="n">${esc(g)}</th>`).join('')}<th class="n">Kokku, h</th><th class="n">Päevi</th></tr></thead><tbody>${workers.map(w => { const ww = wWarn(w); return `<tr data-worker="${esc(w)}"><td><a href="#" data-fw="${esc(w)}">${esc(w)}</a> <a href="#" class="tt-wc" data-fw="${esc(w)}" data-fwarn="1" title="Näita kontrollimist vajavaid"${ww ? '' : ' hidden'}>${ww} kontrollida</a></td>${groups.map(g => `<td class="n" data-hours-group="${esc(g)}">${sum(w, g) ? fh(sum(w, g)) : ''}</td>`).join('')}<td class="n"><b data-hours-worker>${fh(sum(w))}</b></td><td class="n" data-workdays>${hoursBy.people.get(w).days.size}</td></tr>`; }).join('')}
      <tr class="tt-total"><td><b>Kokku</b></td>${groups.map(g => `<td class="n"><b data-hours-group="${esc(g)}">${fh(sum(undefined, g))}</b></td>`).join('')}<td class="n"><b id="tt_sum_total">${fh(totH)}</b></td><td></td></tr></tbody></table></div>
    <p class="hint" style="margin:10px 0 0">Klõpsa nimel, et näha ainult selle töötaja vahetusi. Sama inimese eri nimed saab siduda vahekaardil <a href="#/tooajad/nimed">Seo töötajate nimed</a>.</p></div>
  <div class="card" id="tt_sh"><div class="row" style="margin-bottom:10px"><h2 class="sp" style="margin:0">Vahetused <span class="hint">${rows.length} / ${K.length}</span></h2><span class="saved tt-sv" id="tt_sv" data-st="${esc(TT.saveState || '')}" aria-live="polite">${esc(TT.saveText || '')}</span><button id="tt_add">+ Lisa vahetus käsitsi</button></div>
    <div class="tt-filt"><label>Töötaja<select id="tt_fw"><option value="">Kõik töötajad</option>${workers.map(w => `<option${w === f ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select></label>
      <label>Objekt<select id="tt_fg"><option value="">Kõik objektid</option>${groups.map(g => `<option${g === fg ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select></label>
      <label class="ck tt-fwarn"><input type="checkbox" id="tt_fwarn"${fw ? ' checked' : ''}${warns || fw ? '' : ' disabled'}> Ainult kontrolli vajavad (<span id="tt_warn_filter">${warns}</span>)</label>
      ${f || fg || fw ? '<button type="button" id="tt_fclr" class="link tt-clr">Näita kõiki</button>' : ''}</div>
    ${TT.autoWarn && fw ? `<p class="note">Kuus on ${K.length} vahetust – näidatakse ainult kontrollimist vajavaid. <button type="button" class="link2" id="tt_fall">Näita kõiki vahetusi</button></p>` : ''}
    <p class="hint">Muuda algust/lõppu – tunnid arvutatakse uuesti (üle südaöö arvestatakse${TT.rules && TT.rules.louna ? `, lõuna ${esc(TT.rules.lounaMin)} min arvatakse maha, kui vahetus on üle ${esc(String(TT.rules.lounaPeale).replace('.', ','))} h` : ''}). Tunde võib ka otse muuta. Punasega märgitud read vajavad kontrolli.</p>
    <div class="scroll"><table class="stack tt-sh" id="tt_t"><thead><tr><th>Töötaja</th><th>Objekt</th><th>Kuupäev</th><th>Algus</th><th>Lõpp</th><th class="n">Tunnid</th><th>Märkus / sõnum</th><th></th></tr></thead><tbody>${body || '<tr><td colspan="8" class="empty" data-l="">Valitud filtriga vahetusi pole.</td></tr>'}</tbody></table></div>
    ${lim < rows.length ? `<div class="row tt-more"><button type="button" id="tt_more">Näita rohkem (${rows.length - lim} veel)</button><span class="hint" style="margin:0">Näidatud ${lim} / ${rows.length}</span></div>` : ''}</div>
  <datalist id="tt_wl">${workers.map(w => `<option value="${esc(w)}">`).join('')}</datalist>`;
  labelCells();
  const reFilter = () => { drawWork(); const s = $('tt_sh'); if (s) s.scrollIntoView({ block: 'start' }); };
  const filterChanged = e => {
    const id = e.target.id;
    drawWork();
    $(id)?.focus({ preventScroll: true });
  };
  el.onclick = async e => {
    const a = e.target.closest('[data-fw],[data-fwarn]');
    if (a && a.tagName !== 'INPUT') { e.preventDefault(); TT.filt = a.dataset.fw || ''; TT.fgrp = ''; TT.fwarn = !!a.dataset.fwarn; TT.limit = 50; TT.autoWarn = false; reFilter(); return; }
    const d = e.target.closest('[data-del]'); if (d) { TT.kirjed.splice(+d.dataset.del, 1); drawWork(); ttSave(); return; }
  };
  $('tt_fw').onchange = e => { TT.filt = e.target.value; TT.limit = 50; TT.autoWarn = false; filterChanged(e); };
  $('tt_fg').onchange = e => { TT.fgrp = e.target.value; TT.limit = 50; TT.autoWarn = false; filterChanged(e); };
  $('tt_fwarn').onchange = e => { TT.fwarn = e.target.checked; TT.limit = 50; TT.autoWarn = false; filterChanged(e); };
  if ($('tt_fclr')) $('tt_fclr').onclick = () => { TT.filt = ''; TT.fgrp = ''; TT.fwarn = false; TT.limit = 50; TT.autoWarn = false; drawWork(); };
  if ($('tt_fall')) $('tt_fall').onclick = () => $('tt_fclr').click();
  if ($('tt_more')) $('tt_more').onclick = () => { const y = scrollY; TT.limit = (TT.limit || 50) + 50; drawWork(); scrollTo(0, y); };
  $('tt_t').oninput = e => {
    const tr = e.target.closest('tr'); const k = e.target.dataset.k; if (!tr || !k) return;
    const r = TT.kirjed[+tr.dataset.i];
    r[k] = k === 'hours' ? Math.min(48, Math.max(0, num(e.target.value))) : RPEUI.val(e.target);
    r.manual = true;
    if (k === 'start' || k === 'end') {
      r[k] = hhmm(r[k]);
      const start = hhmm(r.start), end = hhmm(r.end);
      const full = diffH(start, end);
      const rules = TT.rules || {};
      const limit = num(rules.maxVahetus) || 16;
      const lunch = rules.louna && full > num(rules.lounaPeale) ? Math.min(full, Math.max(0, num(rules.lounaMin)) / 60) : 0;
      r.hours = Math.round((full - lunch) * 100) / 100;
      if (lunch) r.louna = Math.round(lunch * 100) / 100;
      else delete r.louna;
      if (!start || !end) r.warn = !start && !end ? 'Sisesta algus- ja lõpuaeg.' : start ? 'Sisesta kehtiv lõpuaeg.' : 'Sisesta kehtiv algusaeg.';
      else r.warn = full > limit ? `Üle ${String(limit).replace('.', ',')} tunni – kontrolli.` : '';
      tr.querySelector('[data-k="hours"]').value = RPEUI.nShow(r.hours);
      tr.classList.toggle('tt-warn', !!r.warn);
      for (const field of tr.querySelectorAll('.tt-t')) field.classList.toggle('zero', !r[field.dataset.k]);
      const message = tr.querySelector('.tt-wmsg');
      message.textContent = r.warn;
      message.hidden = !r.warn;
      const warnings = K.filter(shift => shift.warn).length;
      const badge = $('tt_warn_card');
      badge.disabled = !warnings;
      badge.classList.toggle('warnk', !!warnings);
      badge.classList.toggle('good', !warnings);
      $('tt_warn_count').textContent = $('tt_warn_filter').textContent = warnings;
      $('tt_warn_text').textContent = warnings ? 'Näita kontrolli vajavaid vahetusi' : 'Kõik korras';
      $('tt_fwarn').disabled = !warnings && !$('tt_fwarn').checked;
      const workerWarning = el.querySelector(`tr[data-worker="${CSS.escape(r.worker)}"] .tt-wc`);
      if (workerWarning) {
        const count = wWarn(r.worker);
        workerWarning.hidden = !count;
        workerWarning.textContent = count + ' kontrollida';
      }
    }
    if (['start', 'end', 'hours'].includes(k)) {
      hoursBy = tally();
      $('tt_tot_hours').textContent = $('tt_sum_total').textContent = fh(sum());
      for (const cell of el.querySelectorAll('[data-hours-group]')) {
        const worker = cell.closest('tr').dataset.worker;
        const hours = sum(worker, cell.dataset.hoursGroup);
        cell.textContent = hours || worker === undefined ? fh(hours) : '';
      }
      for (const row of el.querySelectorAll('tr[data-worker]')) {
        const worker = row.dataset.worker;
        row.querySelector('[data-hours-worker]').textContent = fh(sum(worker));
        row.querySelector('[data-workdays]').textContent = hoursBy.people.get(worker)?.days.size || 0;
      }
    }
    ttSave();
  };
  $('tt_t').onchange = e => { const k = e.target.dataset.k; if (k === 'start' || k === 'end') { const v = hhmm(e.target.value); if (v) e.target.value = v; } };
  $('tt_add').onclick = addWorkShift;
}
// Tööaegade arvestusreeglid (admin): lõuna, kellaaeg, südaöö, teise eest teatamine, kohal/valmis, max vahetus, kestus
async function workRules() {
  const d = await api('tooajad/reeglid'); const R = d.reeglid, V = d.vaikimisi || {};
  const ro = !isAdmin() ? ' disabled' : '';
  const radio = (name, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, t, h]) => `<label class="segopt"><input type="radio" name="${name}" value="${v}"${R[name] === v ? ' checked' : ''}${ro}><span><b>${t}</b><small>${h}${V[name] === v ? ' (vaikimisi)' : ''}</small></span></label>`).join('')}</div>`;
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Tööaegade reeglid</h1></div>
  <p class="hint lead">Reeglid kehtivad uutele WhatsAppi importidele, Telegrami boti andmetele (arvutatakse kohe uuesti) ja kuu ülevaates käsitsi muudetud aegadele. Varem imporditud WhatsAppi kuude tunnid muutuvad, kui laed need vestlused uuesti.</p>
  <form id="rf" class="setf">
    <div class="card"><h2>Lõuna</h2><label class="ck"><input type="checkbox" name="louna"${R.louna ? ' checked' : ''}${ro}> Arva lõuna maha</label>
      <div class="g g-fill" style="margin-top:10px"><label>Mitu minutit<input name="lounaMin" type="number" min="0" max="120" value="${esc(R.lounaMin)}"${ro}></label><label>Kui vahetus on pikem kui, h<input name="lounaPeale" type="number" min="0" max="24" step="0.5" value="${esc(R.lounaPeale)}"${ro}></label></div>
      <p class="hint fh">Nt 30 min, kui vahetus on üle 6 h. Ainult kestusega teateid („tegin 8h“) ei vähendata.</p></div>
    <div class="card"><h2>Milline kellaaeg loeb</h2>${radio('aeg', [['tekst', 'Tekstis kirjutatud aeg', '„Alustasin 7.30“ → 7.30, ilma ajata sõnumi kellaaeg'], ['sonum', 'Sõnumi saatmise aeg', 'Tekstis olevat kellaaega ei arvestata (vahemik „8–17“ siiski loeb)']])}</div>
    <div class="card"><h2>Üle südaöö</h2>${radio('oo', [['algus', 'Kõik tunnid alguspäevale', '22.00–06.00 = 8 h alguspäeval'], ['jaga', 'Jaga päevade vahel', '22.00–24.00 alguspäeval, 00.00–06.00 järgmisel päeval']])}</div>
    <div class="card"><h2>Kes võib teise eest teatada</h2>${radio('teiseEest', [['koik', 'Kõik', '„Aadu alustas 13.00“ loeb igaühelt'], ['brigadirid', 'Ainult brigadirid', 'Teiste kohta käivad teated loetakse ainult nimekirjas olevatelt']])}
      <label style="margin-top:10px">Brigadirid (üks nimi rea kohta – nagu vestluses või nimeseoses)<textarea name="brigadirid" rows="3"${ro}>${esc((R.brigadirid || []).join('\n'))}</textarea></label></div>
    <div class="card"><h2>Sõnastus</h2><label class="ck"><input type="checkbox" name="kohalValmis"${R.kohalValmis ? ' checked' : ''}${ro}> „Olen kohal“ = algus, „töö valmis“, „läksin koju“ = lõpp</label>
      <div class="g g-fill" style="margin-top:10px"><label>Pikim vahetus, h<input name="maxVahetus" type="number" min="4" max="24" step="0.5" value="${esc(R.maxVahetus)}"${ro}></label></div>
      <p class="hint fh">Pikemat algus–lõpp paari ei seota (lõpp jääb eraldi kontrollimiseks) ja pikem vahemik märgitakse kontrollimiseks.</p>
      <h3 class="mg-h3">Ainult kestus („tegin 8h“)</h3>${radio('kestus', [['kontrolli', 'Arvesta, märgi kontrollimiseks', 'Rida tuleb punasega'], ['arvesta', 'Arvesta', 'Ilma hoiatuseta'], ['eira', 'Ära arvesta', 'Ainult algus/lõpp ja vahemikud']])}</div>
    ${isAdmin() ? '<div class="row savebar"><button class="pri">Salvesta reeglid</button><button type="button" id="rf_def">Taasta vaikimisi</button><span class="saved" id="rf_st" role="status"></span></div>' : '<p class="hint">Reegleid muudab admin.</p>'}</form></div>`;
  const f = $('rf');
  LEAVE = { hash: location.hash, msg: () => f.isConnected && f.dataset.dirty ? 'Reeglite muudatused on salvestamata. Kas lahkud?' : '' };
  f.oninput = f.onchange = () => { f.dataset.dirty = 1; const st = $('rf_st'); if (st) st.textContent = 'Salvestamata muudatused'; };
  const save = async body => {
    const r = await api('tooajad/reeglid', { method: 'PUT', body: { reeglid: body } }); delete f.dataset.dirty;
    toast('Reeglid salvestatud.' + (r.uuendatud && r.uuendatud.length ? ` Telegrami andmed arvutati uuesti (${r.uuendatud.map(kuuNimi).join(', ')}).` : '')); workRules();
  };
  if (!isAdmin()) return;
  f.onsubmit = e => { e.preventDefault(); const fd = new FormData(f); save({ louna: !!fd.get('louna'), lounaMin: num(fd.get('lounaMin')), lounaPeale: num(fd.get('lounaPeale')), aeg: fd.get('aeg'), oo: fd.get('oo'), teiseEest: fd.get('teiseEest'), brigadirid: String(fd.get('brigadirid') || '').split('\n'), kohalValmis: !!fd.get('kohalValmis'), maxVahetus: num(fd.get('maxVahetus')), kestus: fd.get('kestus') }); };
  $('rf_def').onclick = () => { if (confirm('Taastan vaikimisi reeglid?')) save(V); };
}
// Telegrami bot (admin): token, sisse/välja, juhend, grupid → objektid
async function workTelegram() {
  if (!isAdmin()) { app.innerHTML = '<div class="wrap"><p class="empty">Telegrami boti seadistab admin.</p></div>'; return; }
  const T = await api('tooajad/telegram');
  const ok = T.on && T.hasToken && !T.viga;
  const when = t => t ? `${fmtDate(t)} ${new Date(t).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' })}` : '–';
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Telegrami bot</h1></div>
  <p class="hint lead">Valikuline: bot loeb objektide Telegrami gruppidest töötajate „Alustan“ / „Lõpetan“ sõnumid ja lisab tunnid kuu ülevaatesse (allikas „Telegram“). WhatsAppi vestluste laadimine töötab edasi nagu enne. NAS ühendub ise Telegramiga – porte avama ega domeeni vaja pole.</p>
  <div class="card aistat ${ok ? 'ok' : T.hasToken ? 'half' : 'none'}"><div class="aidot" aria-hidden="true"></div><div class="sp"><b>${ok ? 'Bot kogub tööaegu' : T.viga ? 'Bot ei tööta' : T.hasToken ? 'Bot on välja lülitatud' : 'Bot pole seadistatud'}</b>
    <div class="hint" style="margin:0">${T.bot ? 'Bot: @' + esc(T.bot.username) + ' · ' : ''}${T.viga ? '<b style="color:var(--red)">' + esc(T.viga) + '</b>' : T.viimaneOk ? 'Viimane ühendus ' + esc(when(T.viimaneOk)) : T.on ? 'Ühendun…' : 'Sisse lülitamiseks lisa token ja vajuta „Salvesta“.'}</div></div></div>
  <div class="card"><h2>Seadistamine</h2><ol class="wiz">
    <li><div class="wn">1</div><div><b>Loo bot</b><p class="hint">Ava Telegramis <b>@BotFather</b> → kirjuta <code>/newbot</code> → anna nimi (nt „RPE tööajad“) ja kasutajanimi, mis lõpeb sõnaga „bot“ (nt <code>rpe_tooajad_bot</code>). BotFather saadab <b>tokeni</b> (kujul <code>123456789:AA…</code>).</p></div></li>
    <li><div class="wn">2</div><div><b>Luba bot gruppide sõnumeid lugeda</b><p class="hint">@BotFatheris <code>/setprivacy</code> → vali oma bot → <b>Disable</b>. Muidu näeb bot grupis ainult käske, mitte „Alustan“ sõnumeid.</p></div></li>
    <li><div class="wn">3</div><div><b>Kleebi token siia ja lülita sisse</b>
      <form id="tgf" style="margin-top:8px"><label style="max-width:520px">Boti token ${T.hasToken ? '<span class="lopt">(määratud – jäta tühjaks, kui ei muuda)</span>' : ''}<input name="token" type="password" autocomplete="off" placeholder="${T.hasToken ? '••••••••' : '123456789:AA…'}"></label>
      <label class="ck" style="margin-top:10px"><input type="checkbox" name="on"${T.on ? ' checked' : ''}> Kogu tööajad Telegramist</label>
      <label class="ck"><input type="checkbox" name="vastused"${T.vastused ? ' checked' : ''}> Bot kinnitab grupis lühidalt (nt „✓ 07:58 alustas“)</label>
      <div class="row" style="margin-top:12px"><button class="pri">Salvesta</button>${T.hasToken ? '<button type="button" class="dang" id="tg_del">Eemalda token</button>' : ''}<span class="saved" id="tg_st" role="status"></span></div></form></div></li>
    <li><div class="wn">4</div><div><b>Lisa bot iga objekti gruppi</b><p class="hint">Telegrami grupis: grupi nimi → <b>Lisa liikmeid</b> → otsi boti kasutajanimi. Kui lisasid boti enne 2. sammu, eemalda see grupist ja lisa uuesti.</p></div></li>
    <li><div class="wn">5</div><div><b>Nimeta objekt</b><p class="hint">Kirjuta grupis <code>/objekt Viimsi</code>. Kasuta sama nime nagu WhatsAppi impordis – siis on kokkuvõttes üks veerg. Nime saab muuta ka allolevas tabelis.</p></div></li>
    <li><div class="wn">6</div><div><b>Töötajad kirjutavad nagu varem</b><p class="hint">„Alustan“, „Lõpetan“, „Alustasin 7.30“, „Aadu alustas 13.00“, „19.00–00.00“ … Tunnid ilmuvad kuu ülevaatesse mõne minuti jooksul ja kuu avamisel. Kehtivad samad <a href="#/tooajad/reeglid">reeglid</a> ja <a href="#/tooajad/nimed">nimeseosed</a>.</p></div></li></ol>
    <p class="hint">Teavita töötajaid, et gruppide sõnumeid kasutatakse tööaja arvestuseks. Sõnumid hoitakse NAS-is (andmekaust, kaust tooajad-telegram) ja need on varukoopias.</p></div>
  <div class="card"><div class="row" style="margin-bottom:10px"><h2 class="sp" style="margin:0">Grupid</h2><button type="button" id="tg_sync"${T.chats.length ? '' : ' disabled title="Gruppe pole veel"'}>Arvuta tunnid uuesti</button></div>
    ${T.chats.length ? `<div class="scroll"><table class="stack" id="tg_t"><thead><tr><th>Telegrami grupp</th><th>Objekt</th><th class="n">Sõnumeid</th><th>Viimane</th></tr></thead><tbody>${T.chats.map(c => `<tr><td>${esc(c.title || c.id)}</td><td><div class="tt-al"><input data-tgc="${esc(c.id)}" value="${esc(c.nimi)}" placeholder="${esc(c.title || 'objekti nimi')}" aria-label="Objekt grupile ${esc(c.title)}"><button type="button" data-tgs="${esc(c.id)}">Salvesta</button></div></td><td class="n">${esc(c.sonumeid)}</td><td>${esc(when(c.viimane))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">Gruppe pole veel – lisa bot gruppi ja kirjuta seal <code>/objekt nimi</code>.</p>'}</div></div>`;
  labelCells();
  $('tgf').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target); const body = { on: !!fd.get('on'), vastused: !!fd.get('vastused') };
    const t = String(fd.get('token') || '').trim(); if (t) body.token = t;
    if (body.on && !t && !T.hasToken) { toast('Sisesta boti token.'); return; }
    $('tg_st').textContent = t ? 'Kontrollin tokenit…' : 'Salvestan…';
    try { const r = await api('tooajad/telegram', { method: 'PUT', body }); toast(r.bot ? `Salvestatud. Bot @${r.bot.username}${r.on ? ' kogub tööaegu.' : ' on välja lülitatud.'}` : 'Salvestatud.'); workTelegram(); }
    catch (er) { $('tg_st').textContent = ''; if (er.message !== 'login') toast(er.message); }
  };
  if ($('tg_del')) $('tg_del').onclick = async () => { if (!confirm('Eemaldan tokeni ja lülitan boti välja? Kogutud andmed jäävad alles.')) return; await api('tooajad/telegram', { method: 'PUT', body: { token_remove: true, on: false } }); toast('Token eemaldatud.'); workTelegram(); };
  $('tg_sync').onclick = async () => { const r = await api('tooajad/telegram/sync', { method: 'POST' }); toast(r.uuendatud.length ? 'Uuendatud: ' + r.uuendatud.map(kuuNimi).join(', ') : 'Kõik on juba ajakohane.'); };
  const tb = $('tg_t'); if (tb) tb.onclick = async e => { const b = e.target.closest('[data-tgs]'); if (!b) return; const inp = tb.querySelector(`[data-tgc="${CSS.escape(b.dataset.tgs)}"]`); await api('tooajad/telegram/grupp', { method: 'PUT', body: { id: b.dataset.tgs, nimi: inp.value } }); toast('Objekti nimi salvestatud.'); };
}
// ---------- kasutajad (admin) ----------
const MOD_INFO = { pakkumised: 'Päringud, pakkumised, kaaskirjad', margid: 'Skeemidelt märkide lugemine ja märkide hinnapakkumine', tooajad: 'WhatsAppi ja Telegrami tööaegade arvestus ja Excel', hinnakiri: 'Vahendite hindade vaatamine', logi: 'Päringute analüüside logi', portaal: 'Klientide portaal: tellimused, kliendikontod, dokumendid', toojaotus: 'Haldab kaarti: värvib tänavad, muudab tööliike, autosid, tehnikat ja piirkondi, näeb ajalugu', tookaart: 'Näeb kogu kaarti ja tööjaotust, ei muuda midagi', toojuht: 'Töötaja näeb talle määratud lõike ning saab tööd alustada ja lõpetada', toolinn: 'Näeb valitud piirkondade tööseisu, esitab teateid ja jälgib nende lahendamist' };
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase() || '?';
const ago = d => { if (!d) return 'pole veel sisse loginud'; const m = (Date.now() - new Date(d)) / 60000; if (m < 2) return 'just praegu'; if (m < 60) return Math.round(m) + ' min tagasi'; if (m < 1440) return Math.round(m / 60) + ' h tagasi'; if (m < 2880) return 'eile'; return fmtDate(d); };
const PEOPLE_TABS = [['', 'Kontod ja õigused'], ['tootajad', 'Töötajad'], ['tehnika', 'Kategooriad ja värvid'], ['autod', 'Autod ja juhid']];
function peopleShell(tab, content) {
  app.innerHTML = `<div class="wrap people-admin"><header class="phead"><h1>Inimeste ja tehnika haldus</h1>
    <div class="people-actions"><a class="btn" href="#/toojaotus">Ava kaart</a>${tab === '' ? '<button type="button" class="pri" id="u_new">Lisa kasutaja</button>' : ''}</div></header>
    <nav class="people-tabs" aria-label="Haldusjaotised">${PEOPLE_TABS.map(([id, title]) => `<a href="#/kasutajad${id ? '/' + id : ''}"${tab === id ? ' aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
    ${content}</div>`;
}
async function peopleSection(tab) {
  const section = window.RPETOO_SETTINGS[tab], X = extCtx();
  let data = await api('too/andmed');
  peopleShell(tab, `<section class="people-panel" aria-labelledby="people_title"><h2 id="people_title">${esc(section.title)}</h2><p class="people-description">${esc(section.desc)}</p><div id="people_body"></div></section>`);
  const body = $('people_body');
  const ctx = {
    X, E: esc, toast, D: () => data, close: () => {},
    J: (path, body, method) => api('too/' + path, { method: method || (body === undefined ? 'GET' : 'POST'), body }),
    changed: async () => { data = await api('too/andmed'); },
    rerender: () => { if (body.isConnected) section.render(body, ctx); },
    go: id => { location.hash = '#/kasutajad/' + id; }
  };
  ctx.rerender();
}
const accountMapRole = u => u.roll === 'admin' ? 'admin' : (u.oigused || []).find(id => MAP_MODS.includes(id)) || '';
const accountState = u => !u.aktiivne ? 'disabled' : u.paroolita ? 'pending' : 'active';
async function usersView(id, filters = {}, returnToWorkers = false) {
  if (id && PEOPLE_TABS.some(([tab]) => id === tab)) return peopleSection(id);
  const [accounts, city, fleetData] = await Promise.all([api('kasutajad'), api('too/linn/piirkonnad'), api('too/andmed')]);
  const list = accounts.sort((a, b) => a.nimi.localeCompare(b.nimi, 'et') || a.email.localeCompare(b.email));
  const smtp = SET.smtpOk;
  const states = { active: 'Aktiivne', pending: 'Ootab parooli', disabled: 'Välja lülitatud' };
  const roles = { admin: 'Administraator', toojaotus: 'Planeerija', tookaart: 'Vaataja', toojuht: 'Juht', toolinn: 'Tellija', none: 'Kaardiõigus puudub' };
  const counts = [['Kõik kontod', list.length], ['Aktiivsed', list.filter(u => accountState(u) === 'active').length], ['Kaardi juhid', list.filter(u => accountMapRole(u) === 'toojuht' && u.aktiivne).length], ['Ootavad parooli', list.filter(u => accountState(u) === 'pending').length]];
  peopleShell('', `<div class="people-stats">${counts.map(([label, count]) => `<div><span>${label}</span><strong>${count}</strong></div>`).join('')}</div>
    <section class="people-panel" aria-label="Kasutajakontod">
      <div class="people-toolbar">
        <label>Nimi või e-post<input id="u_search" type="search" placeholder="Otsi kasutajat" value="${esc(filters.query || '')}"></label>
        <label>Kaardiõigus<select id="u_role"><option value="">Kõik</option>${Object.entries(roles).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <label>Konto olek<select id="u_state"><option value="">Kõik</option>${Object.entries(states).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
        <p id="u_count" role="status"></p>
      </div>
      <table class="people-table"><thead><tr><th scope="col">Kasutaja</th><th scope="col">Kaardiõigus</th><th scope="col">Konto olek</th><th scope="col">Viimane sisselogimine</th><th scope="col"><span class="people-desktop-action">Toiming</span></th></tr></thead>
      <tbody>${list.map(u => {
        const role = accountMapRole(u), state = accountState(u);
        return `<tr data-id="${esc(u.id)}"><td><div class="people-person"><span class="people-avatar" aria-hidden="true">${esc(initials(u.nimi))}</span><div><strong>${esc(u.nimi)}${u.id === ME.id ? ' <small>(sina)</small>' : ''}</strong><span>${esc(u.email)}</span></div></div></td>
          <td><span class="people-tag">${roles[role || 'none']}</span></td><td><span class="people-state" data-state="${state}">${states[state]}</span></td>
          <td class="people-login">${esc(ago(u.viimati))}</td><td><button type="button" data-edit="${esc(u.id)}" aria-label="Muuda kasutajat ${esc(u.nimi)}">Muuda</button></td></tr>`;
      }).join('')}</tbody></table>
      <p class="empty" id="u_empty" hidden>Valikule ei vasta ükski kasutaja.</p>
    </section>
    <dialog id="udlg" class="dlg people-dialog"></dialog>`);
  const byId = new Map(list.map(u => [u.id, u]));
  const search = $('u_search'), roleSelect = $('u_role'), stateSelect = $('u_state');
  roleSelect.value = filters.role || ''; stateSelect.value = filters.state || '';
  const readFilters = () => ({ query: search.value, role: roleSelect.value, state: stateSelect.value });
  const filterUsers = () => {
    const { query, role, state } = readFilters();
    const term = query.trim().toLocaleLowerCase('et');
    let shown = 0;
    for (const row of app.querySelectorAll('.people-table tr[data-id]')) {
      const user = byId.get(row.dataset.id);
      row.hidden = ![user.nimi, user.email, user.kasutajanimi].join(' ').toLocaleLowerCase('et').includes(term)
        || Boolean(role && (accountMapRole(user) || 'none') !== role)
        || Boolean(state && accountState(user) !== state);
      if (!row.hidden) shown++;
    }
    $('u_count').textContent = `${shown} / ${list.length} kontot`;
    $('u_empty').hidden = shown > 0;
  };
  search.oninput = roleSelect.onchange = stateSelect.onchange = filterUsers;
  filterUsers();
  app.querySelector('.people-table').onclick = e => { const b = e.target.closest('[data-edit]'); if (b) openUser(byId.get(b.dataset.edit)); };
  $('u_new').onclick = () => openUser(null);
  if (id === 'uus-tootaja' || byId.has(id)) {
    history.replaceState(null, '', '#/kasutajad');
    openUser(byId.get(id) || null, id === 'uus-tootaja', returnToWorkers);
  }
  function openUser(u, employee = false, goBack = false) {
    const isNew = !u; const self = u && u.id === ME.id;
    employee = employee || (goBack && u?.roll !== 'admin');
    const profile = u?.profiil || {};
    const staff = employee || Boolean(u?.profiil) || u?.oigused?.includes('toojuht') && u.roll !== 'admin';
    const useLoginName = staff || Boolean(u?.kasutajanimi);
    const d = $('udlg');
    const rights = isNew ? (employee ? ['toojuht'] : ['pakkumised', 'margid', 'hinnakiri', 'logi']) : (u.oigused || []);
    d.setAttribute('aria-labelledby', 'udlg_t');
    d.innerHTML = `<form method="dialog" id="uform">
      <div class="dhead">${isNew ? `<h2 id="udlg_t">${employee ? 'Lisa töötaja' : 'Lisa kasutajakonto'}</h2>` : `<div class="av${u.roll === 'admin' ? ' adm' : ''}" aria-hidden="true">${esc(initials(u.nimi))}</div><div><h2 id="udlg_t" style="margin:0">${esc(u.nimi)}</h2><div class="hint" style="margin:0">${esc(u.email || u.kasutajanimi)}</div></div>`}<button type="button" class="dclose" aria-label="Sulge" title="Sulge (Esc)">✕</button></div>
      <div class="dbody">
        <h3 class="people-form-heading">Isikuandmed</h3><div class="g2">${staff ? `<label>Eesnimi<input name="nimi" required maxlength="40" value="${esc(profile.eesnimi || u?.nimi || '')}"></label>
          <label>Perekonnanimi<input name="perenimi" maxlength="39" value="${esc(profile.perenimi)}"></label>
          <label>Telefon<input type="tel" name="telefon" value="${esc(profile.telefon)}"></label>
          <label>Juhiloa number<input name="juhiluba" value="${esc(profile.juhiluba)}"></label>
          <label>Kategooria<select name="kategooria"><option value="">Määramata</option>${fleetData.tehnika.map(t=>`<option value="${esc(t.id)}"${t.id===profile.kategooria?' selected':''}>${esc(t.nimi)}</option>`).join('')}</select></label>
          <label>Sektor<select name="sektor"><option value="">Määramata</option>${[...new Set(['Teehooldus','Haljastus','Transport',...accounts.map(a=>a.profiil?.sektor).filter(Boolean)])].map(n=>`<option${n===profile.sektor?' selected':''}>${esc(n)}</option>`).join('')}<option value="+">Lisa uus…</option></select></label>
          <label>Profiilipilt<input type="file" name="pilt" accept="image/jpeg,image/png"><img id="uFoto" width="72" ${profile.foto?`src="${esc(profile.foto)}"`:'hidden'} alt="Profiilipilt"></label>` : `<label>Nimi<input name="nimi" required value="${esc(u?.nimi)}"></label>`}<label>E-post${useLoginName ? ' (valikuline)' : ''}<input name="email" type="email"${useLoginName ? '' : ' required'} value="${esc(u?.email || '')}"></label>
          ${useLoginName ? `<label>Kasutajanimi<input name="kasutajanimi" maxlength="40" autocapitalize="none" spellcheck="false" value="${esc(u?.kasutajanimi || '')}" placeholder="nt alar"><small>Kasuta sisselogimiseks, kui e-post puudub.</small></label>` : ''}</div>
        ${employee || rights.includes('toojuht') ? `<label>Sõiduaeg tööajaarvestuses<select name="toosoit"><option value="">Tööliigi järgi</option><option value="jah"${u?.toosoit === 'jah' ? ' selected' : ''}>Arvesta</option><option value="ei"${u?.toosoit === 'ei' ? ' selected' : ''}>Arva tuvastatud sõit maha</option></select></label>` : ''}
        <div class="dsec"><h3 class="people-form-heading">Konto roll</h3><div class="seg" role="radiogroup" aria-label="Roll">${[['kasutaja', 'Kasutaja', 'Näeb ainult valitud osi'], ['admin', 'Admin', 'Kõik osad, kasutajad ja seaded']].map(([v, t, h]) => `<label class="segopt"><input type="radio" name="roll" value="${v}"${(u ? u.roll : 'kasutaja') === v ? ' checked' : ''}${self ? ' disabled' : ''}><span><b>${t}</b><small>${h}</small></span></label>`).join('')}</div></div>
        <div class="dsec" id="u_rights"><div id="u_main_rights"><h3 class="people-form-heading">Rakenduse õigused</h3><div class="mods">${MODS.filter(([m]) => !MAP_MODS.includes(m)).map(([m, t]) => `<label class="modopt"><input type="checkbox" name="oig_${m}"${rights.includes(m) ? ' checked' : ''}><span class="sw"></span><span><b>${t}</b><small>${MOD_INFO[m]}</small></span></label>`).join('')}</div></div>
          <h3 class="people-form-heading">Kaardiõigus</h3><small class="people-description">Planeerija haldab kaarti. Juht näeb talle määratud töid.</small>
          <div class="mods" id="u_map">${MODS.filter(([m]) => MAP_MODS.includes(m)).map(([m, t]) => `<label class="modopt"><input type="checkbox" name="oig_${m}"${rights.includes(m) ? ' checked' : ''}><span class="sw"></span><span><b>${t}</b><small>${MOD_INFO[m]}</small></span></label>`).join('')}</div>
          <fieldset id="u_city_areas" class="user-city-areas" hidden><legend>Tellija lubatud piirkonnad</legend>${city.piirkonnad.length ? city.piirkonnad.map(p => `<label><input type="checkbox" name="linnapiirkond" value="${esc(p.id)}"${u?.linnapiirkonnad?.includes(p.id) ? ' checked' : ''}> ${esc(p.nimi)}</label>`).join('') : '<p class="hint">Loo piirkond kaardi seadetes.</p>'}</fieldset></div>
        ${isNew ? `<div class="dsec"><b>Parool</b><div class="seg" role="radiogroup" aria-label="Parool">
          <label class="segopt"><input type="radio" name="pw_mode" value="kutse"${!smtp ? ' disabled' : employee ? '' : ' checked'}><span><b>Saada kutse e-postiga</b><small>${smtp ? 'Kasutaja määrab ise parooli' : 'E-post on seadistamata'}</small></span></label>
          <label class="segopt"><input type="radio" name="pw_mode" value="pw"${smtp && !employee ? '' : ' checked'}><span><b>Määra parool ise</b><small>Ütle parool kasutajale ise</small></span></label></div>
          <input name="password" type="password" minlength="8" placeholder="Parool (vähemalt 8 märki)" aria-label="Parool" autocomplete="new-password" style="margin-top:8px"></div>`
        : `<div class="dsec"><b>Konto</b>
          <label class="modopt"><input type="checkbox" name="aktiivne"${u.aktiivne ? ' checked' : ''}${self ? ' disabled' : ''}><span class="sw"></span><span><b>Aktiivne</b><small>Välja lülitatud kasutaja ei saa sisse logida</small></span></label>
          <div class="row" style="margin-top:10px"><button type="button" id="u_mail"${smtp && u.email ? '' : ' disabled title="Kutseks on vaja e-posti"'}>${u.paroolita ? 'Saada kutse uuesti' : 'Saada parooli taastamise link'}</button><button type="button" id="u_pwb">Määra uus parool</button></div>
          <div class="row" id="u_pwrow" hidden style="margin-top:8px"><input type="password" id="u_pw" minlength="8" placeholder="Uus parool (vähemalt 8 märki)" autocomplete="new-password" style="max-width:260px"><span class="hint" style="margin:0">salvestub koos muudatustega</span></div></div>`}
      </div>
      <div class="dfoot">${!isNew && !self ? '<button type="button" class="dang" id="u_del">Kustuta kasutaja</button>' : ''}<span class="sp"></span><button type="button" class="dclose2">Tühista</button><button class="pri" type="submit">${isNew ? 'Lisa kasutaja' : 'Salvesta'}</button></div></form>`;
    const f = $('uform');
    if (employee) {
      f.querySelector('[name=roll]').closest('.dsec').outerHTML = '<input type="hidden" name="roll" value="kasutaja">';
    }
    if (staff) {
      f.sektor.onchange = () => {
        if (f.sektor.value !== '+') return;
        const name = prompt('Sektori nimi')?.trim();
        if (name) f.sektor.add(new Option(name,name,true,true)); else f.sektor.value='';
      };
      f.pilt.onchange = async () => {
        const file = f.pilt.files[0]; if (!file) return;
        const submit = f.querySelector('[type=submit]'); submit.disabled=true;
        try {
          if (file.size>10000000 || !['image/jpeg','image/png'].includes(file.type)) throw Error();
          const img = await createImageBitmap(file), canvas=document.createElement('canvas');
          const scale=Math.min(1,256/Math.max(img.width,img.height));
          canvas.width=img.width*scale; canvas.height=img.height*scale;
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height); img.close();
          $('uFoto').src=canvas.toDataURL('image/jpeg',.82); $('uFoto').hidden=false;
        } catch { f.pilt.value=''; toast('Vali kuni 10 MB JPG või PNG.'); }
        finally { submit.disabled=false; }
      };
    }
    const syncRole = () => {
      const adm = f.roll.value === 'admin', cityMode = !adm && f.oig_toolinn.checked;
      $('u_rights').hidden = adm;
      $('u_main_rights').hidden = cityMode;
      $('u_city_areas').hidden = !cityMode;
      $('u_rights').querySelectorAll('input').forEach(i => {
        i.disabled = adm || (cityMode && $('u_main_rights').contains(i)) || (!cityMode && $('u_city_areas').contains(i));
      });
    };
    const syncPw = () => {
      const needsEmail = !useLoginName || self || f.roll.value === 'admin';
      f.email.required = needsEmail;
      if (f.kasutajanimi) f.kasutajanimi.required = !needsEmail && !f.email.value.trim();
      if (!isNew) return;
      const invite = f.querySelector('[value="kutse"]');
      invite.disabled = !smtp || (useLoginName && !f.email.value.trim());
      if (invite.disabled && invite.checked) f.pw_mode.value = 'pw';
      f.password.hidden = f.pw_mode.value !== 'pw';
    };
    f.email.oninput = syncPw;
    f.addEventListener('change', e => {
      const name = e.target.name;
      if (name?.startsWith('oig_') && MAP_MODS.includes(name.slice(4))) {
        if (e.target.checked) MAP_MODS.forEach(m => { if ('oig_' + m !== name) f['oig_' + m].checked = false; });
        syncRole();
      }
      if (name === 'roll') { syncRole(); syncPw(); }
      if (name === 'pw_mode') { syncPw(); if (!f.password.hidden) f.password.focus(); }
    });
    syncRole(); syncPw();
    const close = () => d.close();
    if (goBack) d.addEventListener('close', () => { if (location.hash === '#/kasutajad' && d.isConnected) location.hash = '#/kasutajad/tootajad'; }, { once: true });
    d.querySelector('.dclose').onclick = close; d.querySelector('.dclose2').onclick = close;
    d.onclick = e => { if (e.target === d) close(); };
    if ($('u_pwb')) $('u_pwb').onclick = () => { $('u_pwrow').hidden = false; $('u_pw').focus(); };
    if ($('u_mail')) $('u_mail').onclick = async () => { $('u_mail').disabled = true; try { await api('kasutajad/' + u.id + '/kutse', { method: 'POST' }); toast('Kiri saadetud: ' + u.email); } finally { $('u_mail').disabled = false; } };
    if ($('u_del')) $('u_del').onclick = async () => { const b = $('u_del'); if (!b.dataset.ok) { b.dataset.ok = 1; b.classList.add('armed'); b.textContent = 'Jah, kustuta ' + u.nimi; return; } await api('kasutajad/' + u.id, { method: 'DELETE' }); close(); toast('Kasutaja kustutatud.'); await usersView('', readFilters()); };
    f.onsubmit = async e => {
      e.preventDefault();
      const submit = f.querySelector('[type=submit]');
      if (submit.disabled) return;
      const fd = new FormData(f); const roll = self ? u.roll : fd.get('roll');
      const oigused = MODS.map(([m]) => m).filter(m => fd.get('oig_' + m));
      const profiil = staff ? {eesnimi:fd.get('nimi').trim(),perenimi:fd.get('perenimi').trim(),telefon:fd.get('telefon'),juhiluba:fd.get('juhiluba'),kategooria:fd.get('kategooria'),sektor:fd.get('sektor'),foto:$('uFoto').getAttribute('src')} : undefined;
      if (staff) fd.set('nimi',[profiil.eesnimi,profiil.perenimi].join(' ').trim());
      const cityScope = oigused.includes('toolinn') ? { linnapiirkonnad: fd.getAll('linnapiirkond') } : {};
      submit.disabled = true;
      try {
        if (isNew) {
          const kutse = fd.get('pw_mode') === 'kutse';
          if (!kutse && String(fd.get('password') || '').length < 8) { toast('Määra vähemalt 8-märgiline parool või saada kutse.'); return; }
          const r = await api('kasutajad', { method: 'POST', body: { profiil, nimi: fd.get('nimi'), email: fd.get('email'), kasutajanimi: fd.get('kasutajanimi') ?? undefined, toosoit: fd.get('toosoit') ?? undefined, roll, password: kutse ? '' : fd.get('password'), kutse, oigused, ...cityScope } });
          toast(r.kiri === 'saadetud' ? 'Kasutaja lisatud, kutse saadetud.' : r.kiri ? 'Kasutaja lisatud. ' + r.kiri : 'Kasutaja lisatud.');
        } else {
          const body = { profiil, nimi: fd.get('nimi'), email: fd.get('email'), kasutajanimi: fd.get('kasutajanimi') ?? undefined, toosoit: fd.get('toosoit') ?? undefined, roll, oigused, ...cityScope };
          if (!self) body.aktiivne = !!fd.get('aktiivne');
          const pw = $('u_pw') && $('u_pw').value; if (pw) body.password = pw;
          await api('kasutajad/' + u.id, { method: 'PUT', body }); toast('Salvestatud.');
          if (self) { ME = (await api('mina')).kasutaja; navUser(); }
        }
        if (!d.isConnected) return;
        close();
        if (goBack || (employee && accountMapRole({ roll, oigused }) === 'toojuht')) location.hash = '#/kasutajad/tootajad';
        else await usersView('', readFilters());
      } catch (er) { if (er.message !== 'login') toast(er.message); }
      finally { submit.disabled = false; }
    };
    d.showModal();
    setTimeout(() => f.nimi.focus(), 30);
  }
}

// ---------- nimekiri ----------
let filt = { q: '', st: '' };
// Nimekirja järjestus jääb meelde (brauseris); vaikimisi tähtaja järgi, lähim enne
const LSORT = 'rpe_pak_sort';
const listSort = () => { try { const s = JSON.parse(localStorage.getItem(LSORT) || 'null'); if (s && s.k) return s; } catch (e) { /* */ } return { k: 'dl', d: 'asc' }; };
const RL = window.RPEList;
async function listView() {
  const list = await api('pakkumised');
  const td = today();
  const sumOf = status => list.filter(o => o.staatus === status).reduce((total, o) => total + num(o.summa), 0);
  const countOf = status => list.filter(o => o.staatus === status).length;
  const tile = (status, label, value, detail, cls = '') => `<button type="button" class="kpi ${cls}" data-kpi="${status}">
    <small>${label}</small><b>${value}</b>${detail ? `<span>${detail}</span>` : ''}</button>`;
  app.innerHTML = `<div class="wrap offer-list">
    <header class="offer-list-head offer-cover">
      <h1>Pakkumised</h1>
      <div class="offer-create">
        <button type="button" id="newBlank">Loo tühi mustand</button>
        <a class="btn pri" href="#/uus">+ Uus päringust</a>
      </div>
    </header>
    <div class="kpis offer-metrics" id="offer_metrics" role="group" aria-label="Pakkumiste kiirfiltrid"></div>
    <div id="offer_deadlines"></div>
    <section class="card offer-list-table" aria-labelledby="offer-list-title">
      <div class="offer-table-head"><h2 id="offer-list-title">Pakkumiste nimekiri</h2>
        <label class="offer-search"><span class="vh">Otsi pakkumisi</span><input id="q" type="search" placeholder="Otsi objekti, hanke nr või klienti" value="${esc(filt.q)}"></label>
      </div>
      <div class="chips offer-filters" id="chips" role="group" aria-label="Staatuse filter">${[['', 'Kõik'], ...Object.entries(STAT), ['_trash', 'Kustutatud']].map(([k, v]) => `<button type="button" data-st="${k}">${v}</button>`).join('')}</div>
      <div id="soonbar" class="note soonbar" hidden><span>Näitan mustandeid ja saadetud pakkumisi, mille <b>tähtaeg on 7 päeva jooksul</b>.</span><button type="button" id="soonx" class="link">Näita kõiki ✕</button></div>
      <div class="row" id="selbar" hidden><span id="selcnt" class="hint" style="margin:0"></span><button class="dang" id="seldel">Kustuta valitud</button><button id="selnone">Tühista valik</button></div>
      <div class="scroll"><table class="list stack"><thead><tr id="lhead"></tr></thead><tbody id="tb"></tbody></table></div>
      <p id="sum" class="hint offer-table-count" role="status"></p>
    </section>
  </div>`;
  $('newBlank').onclick = () => createBlankOffer($('newBlank'));
  const tbody = $('tb');
  const sel = new Set();
  let trash = null, drawing = 0, changing = false;
  const summary = () => {
    const soon = list.filter(o => RL.isSoon(o, td)).sort((a, b) => a.dl.localeCompare(b.dl));
    const late = list.filter(o => RL.isLate(o, td)).length;
    $('offer_metrics').innerHTML = [
      tile('mustand', 'Mustandid', countOf('mustand'), late ? `<em>${late} tähtaeg möödas</em>` : ''),
      tile('_soon', 'Tähtaeg 7 päeva jooksul', soon.length, soon[0] ? 'Lähim ' + esc(fmtDate(soon[0].dl)) : '', 'warnk'),
      tile('saadetud', 'Saadetud, ootel', eur(sumOf('saadetud')), countOf('saadetud') + ' pakkumist'),
      tile('voidetud', 'Võidetud', eur(sumOf('voidetud')), countOf('voidetud') + ' pakkumist', 'good')
    ].join('');
    $('offer_deadlines').innerHTML = RPEExt.dlBanner(list, td, SET.tahtaeg_paevi);
  };
  const objCell = (o, link) => `<td class="obj">${link ? `<a class="rowlink" href="#/p/${esc(o.id)}">${esc(o.nm || 'Nimetu')}</a>` : `<b>${esc(o.nm || 'Nimetu')}</b>`}${o.uusEpost ? ' <span class="badge b-epost">Uus e-postist</span>' : ''}${o.rh ? `<small>RH ${esc(o.rh)}</small>` : ''}</td>`;
  const emptyRow = msg => `<tr><td colspan="7" class="empty">${msg}${filt.q || filt.st ? '<br><button type="button" id="clrf" style="margin-top:10px">Näita kõiki pakkumisi</button>' : (list.length ? '' : '<br><a class="btn pri" href="#/uus" style="margin-top:12px">+ Uus pakkumine päringust</a>')}</td></tr>`;
  const chipsOn = st => app.querySelectorAll('#chips [data-st], .offer-metrics [data-kpi]').forEach(button => {
    const on = (button.dataset.st ?? button.dataset.kpi) === st;
    button.classList.toggle('on', on);
    button.setAttribute('aria-pressed', String(on));
  });
  $('offer_metrics').onclick = e => {
    const btn = e.target.closest('[data-kpi]');
    if (!btn) return;
    filter(btn.dataset.kpi === filt.st ? '' : btn.dataset.kpi);
  };
  // Sorditavad veerupealkirjad (valik jääb meelde)
  const COLS = [['nr', 'Nr'], ['nm', 'Objekt'], ['kl', 'Klient'], ['dl', 'Tähtaeg'], ['staatus', 'Staatus'], ['summa', 'Summa km-ta', 'n']];
  const head = () => {
    if (filt.st === '_trash') { $('lhead').innerHTML = '<th class="cbc"></th><th>Nr</th><th>Objekt</th><th>Klient</th><th>Kustutatud</th><th></th><th class="n">Summa km-ta</th>'; return; }
    const s = listSort();
    $('lhead').innerHTML = `<th class="cbc"><input type="checkbox" id="selall" aria-label="Vali kõik kuvatud pakkumised"></th>` + COLS.map(([k, t, c]) => { const on = s.k === k; return `<th class="${c || ''}${on ? ' sorted' : ''}"${on ? ` aria-sort="${s.d === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" class="thsort" data-sort="${k}" title="${k === 'dl' ? 'Järjesta tähtaja järgi (lähim enne)' : 'Järjesta'}">${t}<span class="sarr" aria-hidden="true">${on ? (s.d === 'asc' ? '▲' : '▼') : '↕'}</span></button></th>`; }).join('');
    $('selall').onchange = e => { tbody.querySelectorAll('[data-sel]').forEach(c => { c.checked = e.target.checked; e.target.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); }); selUi(); };
  };
  $('lhead').onclick = async e => {
    const button = e.target.closest('[data-sort]');
    if (!button) return;
    const previous = listSort(), key = button.dataset.sort;
    const direction = previous.k === key ? (previous.d === 'asc' ? 'desc' : 'asc') : (['summa', 'nr'].includes(key) ? 'desc' : 'asc');
    try { localStorage.setItem(LSORT, JSON.stringify({ k: key, d: direction })); } catch (error) { /* privaatne režiim */ }
    await draw();
    if (tbody.isConnected) $('lhead').querySelector(`[data-sort="${key}"]`)?.focus({ preventScroll: true });
  };
  const selUi = () => {
    $('selbar').hidden = !sel.size;
    $('selcnt').textContent = `Valitud ${sel.size}`;
    const all = $('selall');
    if (all) {
      const shown = tbody.querySelectorAll('[data-sel]').length;
      all.disabled = !shown || changing;
      all.checked = shown > 0 && sel.size === shown;
      all.indeterminate = sel.size > 0 && sel.size < shown;
    }
  };
  const filter = status => {
    filt.st = status;
    sel.clear();
    draw();
  };
  const draw = async () => {
    const version = ++drawing;
    const q = filt.q.trim().toLocaleLowerCase('et');
    head();
    chipsOn(filt.st);
    $('soonbar').hidden = filt.st !== '_soon';
    if (filt.st === '_trash') {
      if (!trash) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty">Laen kustutatud pakkumisi…</td></tr>';
        $('sum').textContent = '';
        trash = api('kustutatud');
      }
      let deleted;
      try { deleted = await trash; }
      catch (e) {
        if (tbody.isConnected && version === drawing) {
          trash = null;
          tbody.innerHTML = '<tr><td colspan="7" class="empty">Kustutatud pakkumisi ei õnnestunud laadida. <button type="button" id="offer_reload_trash">Proovi uuesti</button></td></tr>';
        }
        return;
      }
      if (!tbody.isConnected || version !== drawing) return;
      const rows = deleted.filter(o => !q || [o.nr, o.nm, o.rh, o.kl].join(' ').toLocaleLowerCase('et').includes(q));
      tbody.innerHTML = rows.length ? rows.map(o => `<tr><td></td><td class="nr">${esc(o.nr)}</td>${objCell(o, false)}<td class="kl">${esc(o.kl)}</td><td>${o.kustutatud ? esc(fmtDate(new Date(o.kustutatud).toISOString())) : ''}</td><td><button type="button" data-restore="${esc(o.fail)}"${changing ? ' disabled' : ''}>Taasta</button></td><td class="n">${eur(num(o.summa))}</td></tr>`).join('') : emptyRow(q ? 'Otsingule vastavaid kustutatud pakkumisi pole.' : 'Kustutatud pakkumisi pole.');
      $('sum').textContent = 'Kustutatud pakkumised jäävad serverisse ja neid saab taastada.';
      selUi();
      labelCells();
      return;
    }
    const s = listSort();
    const rows = RL.sortOffers(list.filter(o => (!filt.st || (filt.st === '_soon' ? RL.isSoon(o, td) : o.staatus === filt.st)) && (!q || [o.nr, o.nm, o.rh, o.kl].join(' ').toLocaleLowerCase('et').includes(q))), s.k, s.d, td);
    tbody.innerHTML = rows.length ? rows.map(o => {
      const late = RL.isLate(o, td), soon = RL.isSoon(o, td);
      const left = soon ? RL.days(td, o.dl) : null;
      return `<tr data-id="${esc(o.id)}"${late ? ' class="lrow-late"' : ''}><td class="cbc"><input type="checkbox" data-sel="${esc(o.id)}"${sel.has(o.id) ? ' checked' : ''} aria-label="Vali ${esc(o.nr)}"></td><td class="nr">${esc(o.nr)}</td>${objCell(o, true)}<td class="kl">${esc(o.kl)}</td><td class="dl${late ? ' late' : ''}"${late ? ' title="Tähtaeg on möödas, pakkumine on veel mustand"' : ''}>${esc(fmtDate(o.dl))}${late ? ' <span class="dlwarn">möödas</span>' : soon ? ` <span class="dlsoon">${left === 0 ? 'täna' : left === 1 ? 'homme' : left + ' p'}</span>` : ''}</td><td><span class="badge b-${esc(o.staatus)}">${esc(STAT[o.staatus] || o.staatus)}</span></td><td class="n">${eur(num(o.summa))}</td></tr>`;
    }).join('') : emptyRow(filt.st === '_soon' ? 'Lähema 7 päeva jooksul tähtajaga pakkumisi pole.' : list.length ? 'Otsingule või filtrile vastavaid pakkumisi ei leitud.' : 'Pakkumisi veel pole. Alusta päringu e-kirjast – rakendus loeb sealt välja hanke andmed ja kululoendi.');
    $('sum').textContent = filt.st || q ? `Näidatud ${rows.length} / ${list.length} pakkumist` : `${list.length} pakkumist`;
    selUi();
    labelCells();
  };
  summary();
  draw();
  $('q').oninput = e => { filt.q = e.target.value; sel.clear(); draw(); };
  $('soonx').onclick = () => filter('');
  $('chips').onclick = e => { const b = e.target.closest('[data-st]'); if (b) filter(b.dataset.st); };
  tbody.onclick = async e => {
    if (e.target.id === 'clrf') { filt.q = ''; $('q').value = ''; filter(''); return; }
    if (e.target.id === 'offer_reload_trash') { draw(); return; }
    const rs = e.target.closest('[data-restore]');
    if (rs) {
      if (changing) return;
      changing = true;
      rs.disabled = true;
      try {
        await api('kustutatud/' + encodeURIComponent(rs.dataset.restore), { method: 'POST' });
        trash = null;
        toast('Pakkumine taastatud.');
        list.splice(0, list.length, ...(await api('pakkumised')));
        if (tbody.isConnected) summary();
      } catch (e) {
        if (e.message !== 'login') toast(e.message);
      } finally {
        changing = false;
        if (tbody.isConnected) draw();
      }
      return;
    }
    const cb = e.target.closest('[data-sel]');
    if (cb) { cb.checked ? sel.add(cb.dataset.sel) : sel.delete(cb.dataset.sel); selUi(); return; }
    const td0 = e.target.closest('td');
    if (td0 && td0.cellIndex === 0) { const c = td0.querySelector('[data-sel]'); if (c) c.click(); return; } // kogu lahter on märkeruudu sihtala
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/p/' + tr.dataset.id;
  };
  $('selnone').onclick = () => { sel.clear(); draw(); selUi(); };
  $('seldel').onclick = async () => {
    const button = $('seldel');
    const ids = [...sel];
    if (changing || !ids.length || !confirm(ids.length === 1 ? 'Kas kustutad valitud pakkumise? Saad selle hiljem taastada.' : `Kas kustutad ${ids.length} valitud pakkumist? Saad need hiljem taastada.`)) return;
    changing = true;
    button.disabled = true;
    const deleted = new Set();
    try {
      for (const id of ids) {
        try {
          await api('pakkumised/' + id, { method: 'DELETE' });
          deleted.add(id);
        } catch (e) { if (e.message === 'login') break; }
      }
      const failed = ids.length - deleted.size;
      if (failed) toast(`Kustutati ${deleted.size} pakkumist. ${failed} kustutamine ebaõnnestus.`);
      else toast(`Kustutati ${deleted.size} pakkumist. Taastamiseks vali „Kustutatud“.`);
      for (const id of deleted) {
        sel.delete(id);
        const index = list.findIndex(o => o.id === id);
        if (index >= 0) list.splice(index, 1);
      }
      trash = null;
      if (tbody.isConnected) summary();
    } finally {
      changing = false;
      button.disabled = false;
      if (tbody.isConnected) draw();
    }
  };
}

// ---------- redaktor ----------
const FIELDS = ['rh', 'kl', 'ki', 'email', 'dl', 'nm', 'tl', 'la', 'ku', 'sulg', 'ymb', 'km', 'ph', 'dh', 'hk', 'hh', 'br', 'hb', 'et', 'eth', 'kk', 'it', 'mk', 'ee', 'ei', 'markus', 'kysimused', 'soov'];
const NUMF = ['ku', 'sulg', 'ymb', 'km', 'ph', 'dh', 'hk', 'hh', 'br', 'hb', 'et', 'eth', 'kk', 'it', 'mk'];
let C = null, saveT = null, offerWrite = Promise.resolve(true);

function scheduleSave() {
  $('svd').textContent = 'Salvestamata muudatused…';
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 700);
}
function saveNow() {
  clearTimeout(saveT);
  saveT = null;
  if (!C) return offerWrite;
  const offer = C;
  const prices = snapActive() ? C.snap.hinnad : (PRICES_LIVE || PRICES);
  offerWrite = offerWrite.then(async () => {
    const status = $('svd');
    try {
      const calculation = RC.calc(offer, prices);
      offer.summa = calculation.tot;
      offer.kl_rows.forEach((row, i) => { row.pp = calculation.rows[i].pp; });
      const updated = await api('pakkumised/' + offer.id, { method: 'PUT', body: offer });
      offer.updated = updated.updated;
      if (C === offer) snapAfterSave(updated);
      if (status?.isConnected && !saveT) status.textContent = 'Salvestatud ' + new Date().toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' });
      return true;
    } catch (e) {
      if (status?.isConnected) status.textContent = 'Salvestamine ebaõnnestus';
      if (e.message !== 'login') toast(e.status === 409 ? e.message + ' Sinu viimast muudatust ei salvestatud.' : 'Salvestamine ebaõnnestus: ' + e.message);
      return false;
    }
  });
  return offerWrite;
}
window.addEventListener('beforeunload', e => { if (saveT) { saveNow(); e.preventDefault(); } });

const tip = t => `<span class="tip" tabindex="0" role="note" title="${esc(t)}" aria-label="${esc(t)}">?</span>`;
const inp = (k, lab, type = 'text', extra = '') => `<label>${lab}<input data-f="${k}" ${type === 'date' ? RPEUI.dAttr(C[k]) : `type="${type}" value="${esc(C[k])}"`} ${extra}></label>`;

function documentReviewUI(review) {
  if (!review?.length) return '';
  return `<details class="upload-guide offer-docs"><summary>Mis failidest leiti (${review.length})</summary><ul>${review.map(file => `<li>
    <strong>${esc(file.nimi)}</strong>
    ${file.info ? `<p class="hint">${esc(file.info)}</p>` : ''}
    ${file.faktid.length ? `<ul>${file.faktid.map(fact => `<li>${esc(fact)}</li>`).join('')}</ul>` : ''}
    </li>`).join('')}</ul></details>`;
}

function confirmOfferOutput(message) {
  const warnings = RC.draftChecks(C, calc(C), PRICES).map(w => w.t);
  return !warnings.length || confirm(warnings.join('\n\n') + '\n\n' + message);
}

async function editView(id, step = 'info') {
  if (saveT) await saveNow();
  const raw = await api('pakkumised/' + id);
  C = Object.assign(blankOffer(), raw);
  // Vanad pakkumised: hoolduskäigul sama brigaad (br), etappe pole, lisateenuseid pole – summa jääb samaks
  if (raw.hb === undefined) C.hb = C.br;
  if (raw.et === undefined) C.et = 0;
  if (!Array.isArray(C.rent)) C.rent = [];
  if (!Array.isArray(C.lisa)) C.lisa = [];
  if (C.alt && !Array.isArray(C.alt.rent)) C.alt = null;
  RC.migrate(C); // vana alternatiiv (C.alt) → variandid; summa ei muutu
  if (!Array.isArray(C.kl_rows) || !C.kl_rows.length) C.kl_rows = [row70901()];
  snapPrices();
  HIST = null; loadHist();
  app.innerHTML = `<div class="wrap offer-editor">
  <a class="offer-back noprint" href="#/">← Kõik pakkumised</a>
  <div class="edhead offer-head noprint">
    <div class="edt"><p class="offer-number">Pakkumine ${esc(C.nr)}</p><h1 id="ed_title"></h1><p class="edsub" id="ed_sub"></p></div>
    <div class="edst"><label class="stl">Staatus<select data-f="staatus" class="stsel st-${esc(C.staatus)}">${Object.entries(STAT).map(([k, v]) => `<option value="${k}"${C.staatus === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
    <span class="saved" id="svd" role="status">Salvestatud</span><details class="edmore"><summary aria-label="Rohkem tegevusi" title="Rohkem tegevusi">⋯</summary><div class="edmenu"><button id="dup" title="Tee sellest uus pakkumine (mustand)">Tee koopia</button><button class="dang" id="del">Kustuta</button></div></details></div></div>
  <div id="ed_snap" class="noprint"></div>
  <div class="ed"><div class="edmain">
    <section class="card noprint" data-ek="klient" data-tab="info"><h2>Objekt ja klient <span class="csum" id="cs_klient"></span></h2>
      <label class="offer-object">Objekti nimetus<input data-f="nm" value="${esc(C.nm)}"></label>
      <label class="offer-object">Mida klient minult soovib (lühidalt) <span class="tip" tabindex="0" role="note" title="Läheb Exceli ja PDF-i hinnapakkumise kokkuvõttesse. Ainult sinu töö ulatus – mitte kogu ehitusobjekt." aria-label="Läheb Exceli ja PDF-i hinnapakkumise kokkuvõttesse.">?</span><textarea data-f="soov" rows="3" placeholder="${esc(RC.requestOf(C.allikas && C.allikas.kiri, C))}">${esc(C.soov || '')}</textarea></label>
      <div class="g">${inp('rh', 'Hanke nr')}${inp('kl', 'Klient / peatöövõtja')}${inp('ki', 'Kontaktisik')}${inp('email', 'Kontakti e-post', 'email')}${inp('dl', 'Pakkumise tähtaeg' + (['mustand', 'saadetud'].includes(C.staatus) && C.dl && C.dl < today() ? ' <span class="dlwarn">möödas</span>' : ''), 'date')}${inp('tl', 'Tellija')}</div>
      ${C.rhr?.tahtaeg ? `<p class="hint">Riigihanke tähtaeg registris ${esc(procurementDeadline(C.rhr.tahtaeg))}</p>` : ''}
      <label style="margin-top:12px">Märkused (kirja ei lähe)<textarea data-f="markus" rows="${Math.min(10, 2 + String(C.markus || '').split('\n').length)}">${esc(C.markus)}</textarea></label>
      ${C.epost ? `<p class="hint" style="margin:10px 0 0">E-postiga: ${esc(C.epost.saatja)}${C.epost.aeg ? ', ' + esc(fmtDate(C.epost.aeg)) : ''} – „${esc(C.epost.teema)}“ ${C.epost.fail ? `· <a href="/api/epost/kiri/${esc(C.epost.fail)}">algne kiri (.eml)</a>` : ''}</p>` : ''}
      ${documentReviewUI(C.allikas?.dokumendid)}
      ${C.allikas ? `<details class="srcd" style="margin-top:10px"><summary>Algne päring${C.allikas.failid && C.allikas.failid.length ? ` ja manused (${C.allikas.failid.length} faili)` : ''}</summary>${C.allikas.failid && C.allikas.failid.length ? `<ul class="srcfiles">${C.allikas.failid.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}<pre style="white-space:pre-wrap;font-size:13px;max-height:360px;overflow:auto">${esc(C.allikas.kiri)}</pre></details>` : ''}
      ${C.allikas && C.allikas.kiri ? `<p class="hint" style="margin:8px 0 0"><button type="button" class="link2" id="fbOpen">Päring loeti valesti? Salvesta testjuhtumiks</button></p>${fbPanel('ed')}` : ''}
    </section>
    <section class="card noprint" data-ek="kys" data-tab="info"><h2>Küsimused kliendile ${tip('Üks rida = üks küsimus. Nupp koostab neist kirja, mille saad Outlooki kleepida.')} <span class="csum" id="cs_kys"></span></h2>
      <textarea aria-label="Küsimused kliendile" data-f="kysimused" rows="${Math.min(12, 2 + String(C.kysimused || '').split('\n').length)}">${esc(C.kysimused)}</textarea>
      <div class="row" style="margin-top:10px"><button id="cpQ">Kopeeri küsimused kirjaks</button>${C.logId ? `<a class="btn" href="#/logi/${esc(C.logId)}">Analüüsi logi</a>` : ''}</div></section>
    <section class="card noprint" data-ek="lahend" data-tab="calc"><h2>Lahendus ja kestus <span class="csum" id="cs_lahend"></span></h2>
      <div class="g g-num">
        <label class="span2m">Lahendus<select data-f="la">${[...LA, ...(LA.includes(C.la) ? [] : [C.la])].map(v => `<option${C.la === v ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        ${inp('ku', 'Ehituse kestus, kuud', 'number', 'min="0" step="0.5"')}${inp('km', 'Kaugus baasist (üks suund), km', 'number', 'min="0"')}${inp('sulg', 'Sulgemine, kuud', 'number', 'min="0" step="0.5"').replace('<label>', '<label class="lsulg">')}${inp('ymb', 'Ümbersõidu pikkus, km', 'number', 'min="0"').replace('<label>', '<label class="lsulg">')}</div>
      <div id="etBox" style="margin-top:12px"></div>
    </section>
    <section class="card noprint" data-ek="rent" data-tab="calc"><h2>Rendivahendid ${tip('Summa = kogus × kuud × kuuhind. Tühi hinnalahter = hinnakirja hind. Igal real võib kuude arv olla erinev.')} <span class="csum" id="cs_rent"></span></h2>
      <div class="scroll"><table class="stack erows" id="t_rent"><thead><tr><th>Vahend</th><th class="n">Kogus</th><th class="n">Kuud</th><th class="n">€/kuu</th><th class="n">Summa</th><th></th></tr></thead><tbody></tbody></table></div>
      <div class="row" style="margin-top:10px"><button id="addRent">+ Lisa vahend</button><button id="sugg">Asenda vahendid soovitatud loendiga</button></div>
      ${C.allikas?.rendiallikas ? `<div class="offer-sign-review">
        <p class="hint">Koguste allikas on ${C.allikas.rendiallikas === 'tehisaru' ? 'tehisaru soovitus' : C.allikas.rendiallikas === 'margiloend' ? 'märgiloend' : 'tüüpskeem'}. Kontrolli koguseid ja rendikuid kinnitatud ajutise skeemi järgi. Pärast märkide lisamist eemalda samade märkide varasemad hinnangulised read.</p>
        <label class="ck"><input type="checkbox" data-f="margidKontrollitud"${C.margidKontrollitud ? ' checked' : ''}> Kontrollisin märkide ja vahendite kogused ning rendikuud</label>
        ${can('margid') ? '<a href="#/margid">Loe ajutine skeem märgiloendis</a>' : ''}
      </div>` : ''}
      <div id="o_learn"></div></section>
    <section class="card noprint" data-ek="too" data-tab="calc"><h2>Töö ja sõidud <span class="csum" id="cs_too"></span></h2>
      <div class="fsets">
        <fieldset class="fset"><legend>Paigaldus</legend><div class="g g-num">${inp('ph', 'Paigaldus, h', 'number', 'min="0"')}${inp('dh', 'Demontaaž, h', 'number', 'min="0"')}${inp('br', 'Inimesi', 'number', 'min="1"')}</div></fieldset>
        <fieldset class="fset"><legend>Hooldus</legend><div class="g g-num">${inp('hk', 'Käike kuus', 'number', 'min="0" step="0.5"')}${inp('hh', 'Tunde käigul', 'number', 'min="0" step="0.5"')}${inp('hb', 'Inimesi', 'number', 'min="0"')}</div></fieldset>
        <fieldset class="fset"><legend>Sõidud ja etapid</legend><div class="g g-num">${inp('kk', 'Kiirus, km/h', 'number', 'min="1"')}${inp('et', 'Ümberseadistusi', 'number', 'min="0" title="Lisasõidud kogu brigaadiga, nt sulgemise lõpp → töömaa tähistus"')}${inp('eth', 'Tunde etapil', 'number', 'min="0" step="0.5"')}</div></fieldset>
        <fieldset class="fset"><legend>Ühekordsed ja varu</legend><div class="g g-num">${inp('it', 'Infotahvleid 595a', 'number', 'min="0"')}${inp('mk', 'Riskivaru, %', 'number', 'min="0"')}</div>
          <div class="row" style="margin-top:10px;gap:18px"><label class="ck"><input type="checkbox" data-f="lkp"${C.lkp ? ' checked' : ''}>LK-projekt</label><label class="ck"><input type="checkbox" data-f="koo"${C.koo ? ' checked' : ''}>Kooskõlastamine</label></div></fieldset>
      </div>
      <h3 class="acth" style="margin-top:16px">Lisateenused ${tip('Nt liiklusreguleerijad, TMA-haagis, majutus – kogus × hind. Lisanduvad ajutise liikluskorralduse hinnale.')}</h3>
      <div class="scroll"><table class="stack erows" id="t_lisa"><thead><tr><th>Teenus</th><th class="n">Kogus</th><th class="n">Hind</th><th class="n">Summa</th><th></th></tr></thead><tbody></tbody></table></div>
      <button id="addLisa" style="margin-top:10px">+ Lisa teenus (nt reguleerijad, TMA-haagis)</button>
    </section>
    <section class="card noprint" data-ek="kl" data-tab="kulud"><h2>Kululoendi read ${tip('Kliendi kululoendi read. Rea 70901 ühikhind arvutatakse ülaltoodud andmetest. Eemalda linnuke, kui rida ei paku („ei paku“).')} <span class="csum" id="cs_kl"></span></h2>
      <div class="scroll"><table class="stack erows" id="t_kl"><thead><tr><th>Pakun</th><th>Artikkel</th><th>Nimetus</th><th class="n">Kogus</th><th>Ühik</th><th class="n">Ühikhind</th><th class="n">Summa</th><th></th></tr></thead><tbody></tbody></table></div>
      <button id="addKl" style="margin-top:10px">+ Lisa rida</button></section>
    <section class="card noprint" id="ed_export"><h2>Hinnad kliendi kululoendisse</h2>
      <div class="row">
        ${C.xlsx ? `<button class="pri" id="xls" title="${esc(C.xlsx.nimi || '')}">Laadi kliendi Excel hindadega</button>` : ''}
        <button id="cpX">Kopeeri hinnaveerg</button><button id="csv">Laadi kululoend CSV-na</button>
      </div>
      <p class="hint offer-export-hint">Kleebi kopeeritud hinnad kliendi tabelis esimesse ühikhinna lahtrisse.</p>
    </section>
    <section class="card noprint vcard" id="ed_ver"></section>
    <section class="card noprint" data-ek="var" data-tab="kiri"><h2>Variandid ${tip('Kaaskirja võrdlustabel: sama pakkumine teise lahenduse, vahendite või tööajaga. Linnukesega variandid lähevad kaaskirja.')} <span class="csum" id="cs_var"></span></h2>
      <div id="varBox"></div></section>
    <section class="card noprint" data-ek="ktxt" data-tab="kiri"><h2>Kaaskirja tekstid <span class="csum">eeldused ja välistused</span></h2><div class="g">
      <label>Eeldused (üks rida = üks punkt)<textarea data-f="ee" rows="5">${esc(C.ee)}</textarea></label>
      <label>Pakkumine ei sisalda<textarea data-f="ei" rows="5">${esc(C.ei)}</textarea></label></div></section>
    <section class="card noprint offer-delivery" id="ed_send">
      <h2 id="ed_ready" aria-live="polite"></h2>
      <p class="hint" id="ed_ready_hint"></p>
      <div class="row delivery-actions">
        <button class="pri" id="mail">Ava e-kiri</button>
        <button type="button" class="pri" id="ed_copy_questions" hidden>Kopeeri küsimused kliendile</button>
        <button type="button" id="pdfQ">Hinnapakkumine (.pdf)</button>
        ${C.xlsx ? '<button type="button" id="ed_client_xlsx">Kliendi kululoend (.xlsx)</button>' : ''}
      </div>
      <div class="noprint" id="ed_send_checks"></div>
      <details class="upload-guide delivery-options"><summary>Muud vormingud ja toimingud</summary>
        <div class="row">
          <button type="button" id="xlsQ">RPE hinnapakkumine (.xlsx)</button>
          <label class="xlsqr">Read<select id="xlsQr"><option value="kl">kululoendi read</option><option value="lahti">vahendid ja tööd eraldi</option></select></label>
          <button type="button" id="cpL">Kopeeri kaaskiri</button><button type="button" id="prn">Prindi kaaskiri</button>
        </div>
      </details>
      <div class="row" id="ed_sent_hint"><button type="button" id="ed_mark_sent" class="sendmark">Märgi saadetuks</button><small class="hint">Pärast e-kirja saatmist.</small></div>
    </section>
    <div class="paper" id="o_letter"></div>
    <div class="offer-next noprint" id="ed_next"><button type="button" id="ed_prev_btn" hidden></button><button type="button" class="pri" id="ed_next_btn"></button></div>
  </div>
  <aside class="side offer-summary noprint" aria-label="Pakkumise kokkuvõte">
    <div class="tot" id="o_sum" tabindex="-1">
      <small>Pakkumise summa käibemaksuta</small><div class="big" id="o_tot"></div>
      <small id="o_vat"></small>
      <span class="offer-included" id="o_included"></span>
    </div>
    <div id="ed_summary_checks"><details class="card offer-review" id="ed_review" hidden>
      <summary id="ed_review_label">Enne saatmist</summary>
      <ul id="o_warn" class="offer-warnings"></ul>
    </details></div>
    <details class="card offer-breakdown">
      <summary>Ajutise liikluskorralduse hinna kujunemine</summary>
      <div id="o_brk"></div>
      <p class="hint" id="o_service"></p><p class="hint" id="o_hist"></p>
      <button type="button" id="cpB">Kopeeri arvutus</button>
    </details>
  </aside></div>
  <div class="offer-mobile-total noprint"><div><small>Summa käibemaksuta</small><strong id="o_tot_m"></strong></div><button type="button" id="toSum">Kokkuvõte</button></div></div>`;
  edLayout(step);
  // Hinnakiri tühi → kõik summad 0 €: selge teade kohe pakkumise ülaosas
  if (PRICES.length && PRICES.every(p => !num(p.p))) app.querySelector('.ed').insertAdjacentHTML('beforebegin', `<div class="note warnn noprint nopr" role="alert"><b>Hinnakirjas pole veel ühtegi hinda – pakkumine on 0 €.</b> ${can('hinnakiri') || isAdmin() ? '<a href="#/hinnakiri">Ava hinnakiri</a> ja sisesta oma hinnad (töötund, transport km, vahendite kuurent, projekt, kooskõlastus, tähispost, juhatusmärk m²); pakkumised arvutatakse siis ise ümber.' : 'Palu adminil hinnakiri täita.'}</div>`);
  rentUI(); klUI(); lisaUI(); varUI(); etUI(); learnUI(); out();
  w1Editor();

  app.oninput = e => {
    const t = e.target, d = t.dataset;
    if (d.f === 'staatus' && t.value === 'saadetud' && C.staatus !== 'saadetud' && RC.draftChecks(C, calc(C), PRICES).length) {
      t.value = C.staatus;
      edTab('kiri', true);
      return;
    }
    if (d.f) { C[d.f] = t.type === 'checkbox' ? t.checked : NUMF.includes(d.f) ? num(t.value) : RPEUI.val(t); if (d.f === 'staatus') { t.className = 'stsel st-' + t.value; snapUI(); } }
    else if (d.ri !== undefined) { if (d.k === 'hind') { const v = t.value.trim(); if (v === '') delete C.rent[d.ri].hind; else C.rent[d.ri].hind = num(v.replace(',', '.')); t.classList.toggle('own', v !== ''); t.classList.toggle('zero', !num(v.replace(',', '.')) && !num(P(C.rent[d.ri].pid).p)); } else C.rent[d.ri][d.k] = d.k === 'q' || d.k === 'm' ? num(t.value) : t.value; if (d.k === 'pid') rentUI(); }
    else if (d.ki !== undefined) { C.kl_rows[d.ki][d.k] = t.type === 'checkbox' ? t.checked : (d.k === 'q' || d.k === 'p') ? num(t.value) : t.value; if (d.k === 'p') { if (String(t.value).trim() !== '' && !num(t.value)) C.kl_rows[d.ki].p0 = true; else delete C.kl_rows[d.ki].p0; } }
    else if (d.li !== undefined) { if (d.k === 'hind') { const v = t.value.trim(); if (v === '') delete C.lisa[d.li].hind; else C.lisa[d.li].hind = num(v.replace(',', '.')); t.classList.toggle('own', v !== ''); } else C.lisa[d.li][d.k] = d.k === 'q' ? num(t.value) : t.value; if (d.k === 'pid') lisaUI(); }
    else if (d.vf !== undefined) {
      const v = C.variandid[d.vi]; if (!v) return; const f = d.vf;
      v[f] = t.type === 'checkbox' ? t.checked : ['hk', 'ph', 'dh', 'oolisa'].includes(f) ? num(t.value) : t.value;
      if (f === 'la') { const df = RC.defaultsFor(v.la, { km: C.km, sulg: C.sulg, ku: C.ku }); Object.assign(v, { hk: df.hk, ph: df.ph, dh: df.dh }); if (Array.isArray(v.rent) || v.la !== C.la) v.rent = suggestRent(v.la, C.ku, C.sulg, { ymb: C.ymb }); if (!v.nimiK) v.nimi = v.la; varUI(); }
      if (f === 'on') { const b = t.closest('.vblk'); if (b) b.classList.toggle('voff', !v.on); }
      if (f === 'nimi') { v.nimiK = true; const h = t.closest('.vblk') && t.closest('.vblk').querySelector('.vbn'); if (h) h.textContent = v.nimi; }
    }
    else if (d.vri !== undefined) { const [i, j] = d.vri.split(':').map(Number); const r = C.variandid[i].rent[j]; r[d.k] = d.k === 'q' || d.k === 'm' ? num(t.value) : t.value; if (d.k === 'pid') varUI(); }
    else if (d.ei !== undefined) { const e = C.etapid[d.ei]; e[d.k] = d.k === 'sulgemine' ? t.checked : d.k === 'kestus_kuud' ? (num(t.value) || null) : t.value; if (d.k === 'kestus_kuud') delete e.kestus; }
    else return;
    if ((d.ri !== undefined && ['pid', 'q', 'm'].includes(d.k)) || ['la', 'ku', 'sulg', 'ymb'].includes(d.f)) resetSignReview();
    if (d.f === 'la' || d.f === 'kl') histUI();
    if (d.f === 'staatus' && ['saadetud', 'voidetud', 'kaotatud'].includes(t.value)) learnRec();
    out(); scheduleSave();
  };
  app.onchange = e => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') app.oninput(e); else if (e.target.dataset.k === 'hind') { if (e.target.dataset.ri !== undefined) rentUI(); else if (e.target.dataset.li !== undefined) lisaUI(); out(); } };
  app.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.tohk !== undefined) { const [k, i] = d.tohk.split(':'); await priceToList(k, +i); }
    else if (d.dri !== undefined) { C.rent.splice(+d.dri, 1); resetSignReview(); rentUI(); out(); scheduleSave(); }
    else if (d.dki !== undefined) { C.kl_rows.splice(+d.dki, 1); klUI(); out(); scheduleSave(); }
    else if (d.dli !== undefined) { C.lisa.splice(+d.dli, 1); lisaUI(); out(); scheduleSave(); }
    else if (d.dvi !== undefined) { C.variandid.splice(+d.dvi, 1); varUI(); out(); scheduleSave(); }
    else if (d.dvri !== undefined) { const [i, j] = d.dvri.split(':').map(Number); C.variandid[i].rent.splice(j, 1); varUI(); out(); scheduleSave(); }
    else if (d.avr !== undefined) { const first = PRICES.find(p => p.k === 'kuu'); const v = C.variandid[+d.avr]; if (!Array.isArray(v.rent)) v.rent = clone(C.rent); v.rent.push({ pid: first ? first.id : '', q: 1, m: num(C.ku) || 1, nm: '' }); varUI(); out(); scheduleSave(); }
    else if (d.vcopy !== undefined) { C.variandid[+d.vcopy].rent = clone(C.rent); varUI(); out(); scheduleSave(); }
    else if (d.vadd !== undefined) { varAdd(d.vadd); varUI(); out(); scheduleSave(); }
    else if (b.id === 'varSugg') { const n = varSuggest(); varUI(); out(); scheduleSave(); toast(n ? `Lisatud ${n} soovitatud varianti – kontrolli ja märgi need kaaskirja.` : 'Uusi soovitusi pole.'); }
    else if (d.dei !== undefined) { C.etapid.splice(+d.dei, 1); if (!C.etapid.length) delete C.etapid; etUI(); out(); scheduleSave(); }
    else if (b.id === 'etAdd') { if (!Array.isArray(C.etapid)) C.etapid = []; C.etapid.push({ nimi: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][C.etapid.length] ? ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][C.etapid.length] + ' etapp' : (C.etapid.length + 1) + '. etapp', kestus_kuud: null, sulgemine: C.la === 'Sulgemine ja ümbersõit' }); etUI(); out(); scheduleSave(); }
    else if (b.id === 'etApply') { const cl = C.etapid.filter(e => e.sulgemine); const s0 = cl.reduce((s, e) => s + num(e.kestus_kuud), 0); if (s0 > 0) C.sulg = Math.round(s0 * 10) / 10; C.et = Math.max(0, C.etapid.length - 1); const fs = app.querySelector('[data-f="sulg"]'); if (fs) fs.value = C.sulg; const fe = app.querySelector('[data-f="et"]'); if (fe) fe.value = C.et; out(); scheduleSave(); toast(`Sulgemine ${String(C.sulg).replace('.', ',')} kuud, ümberseadistusi ${C.et}.`); }
    else if (d.undo !== undefined) { learnUndo(d.undo === 'all' ? undefined : +d.undo); }
    else if (b.id === 'fbOpen') { const pn = $('fbp_ed'); pn.hidden = !pn.hidden; if (!pn.hidden) pn.querySelector('textarea').focus(); }
    else if (b.id === 'fbSave_ed') { fbSave('ed'); }
  };
  $('addRent').onclick = () => { const first = PRICES.find(p => p.k === 'kuu'); C.rent.push({ pid: first ? first.id : '', q: 1, m: num(C.ku) || 1, nm: '' }); resetSignReview(); rentUI(); out(); scheduleSave(); };
  $('sugg').onclick = () => {
    if (C.rent.length && !confirm('Kas asendad kõik praegused rendiread koos nende koguste ja hindadega?')) return;
    C.rent = suggestRent(C.la, C.ku, C.sulg, { ymb: C.ymb }); resetSignReview(); rentUI(); out(); scheduleSave(); toast('Vahendid asendatud – kontrolli kogused.'); };
  $('addLisa').onclick = () => { const first = lisaPrices()[0]; if (!first) { toast('Hinnakirjas pole lisateenuseid (ühik €/h, €/tk või €/km) – lisa need hinnakirja.'); return; } C.lisa.push({ pid: first.id, q: 0, nm: '' }); lisaUI(); out(); scheduleSave(); };
  $('addKl').onclick = () => { const i = C.kl_rows.findIndex(r => r.auto); C.kl_rows.splice(i < 0 ? C.kl_rows.length : i, 0, { on: true, art: '', nm: '', q: 1, u: 'tk', p: 0 }); klUI(); out(); scheduleSave(); };
  $('toSum').onclick = () => {
    $('o_sum').scrollIntoView({ block: 'start' });
    $('o_sum').focus({ preventScroll: true });
  };
  $('cpL').onclick = () => { if (confirmOfferOutput('Kas kopeerid kaaskirja kontrollimiseks?') && copyEl($('o_letter'))) learnRec(); };
  $('ed_mark_sent').onclick = async () => {
    if (!confirmOfferOutput('Kas pakkumine on saadetud ja soovid staatuse salvestada?')) return;
    const status = app.querySelector('[data-f="staatus"]');
    status.value = 'saadetud';
    status.dispatchEvent(new Event('input', { bubbles: true }));
    await saveNow();
  };
  $('cpQ').onclick = () => {
    const qs = String(C.kysimused || '').split('\n').map(x => x.trim()).filter(Boolean);
    if (!qs.length) { toast('Küsimusi pole.'); return; }
    copyText(`Tere${C.ki ? ' ' + String(C.ki).split(' ')[0] : ''}!\n\nTäname hinnapäringu eest${C.rh ? ' (RH ' + C.rh + ')' : ''}. Pakkumise koostamiseks palun täpsustage:\n\n${qs.map((x, i) => (i + 1) + '. ' + x).join('\n')}\n\n${SET.allkiri || ''}`);
  };
  $('ed_copy_questions').onclick = $('cpQ').onclick;
  $('prn').onclick = () => { if (confirmOfferOutput('Kas prindid mustandi kontrollimiseks?')) window.print(); };
  $('mail').onclick = () => {
    const subj = `RPE Liikluskorraldus OÜ hinnapakkumine – ${C.rh ? 'RH ' + C.rh + ' ' : ''}${C.nm}`.slice(0, 200);
    const copied = copyEl($('o_letter'));
    if (copied) learnRec();
    location.href = `mailto:${encodeURIComponent(C.email || '')}?subject=${encodeURIComponent(subj)}`;
    if (copied) toast('Kleebi kaaskiri avanenud e-kirja ja lisa allalaaditud failid.');
  };
  if ($('xls')) $('xls').onclick = async () => {
    if (!confirmOfferOutput('Kas laadid kululoendi alla kontrollimiseks?')) return;
    if (!await saveNow()) return;
    try {
      const r = await fetch('/api/pakkumised/' + C.id + '/kululoend', { credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || ('Viga ' + r.status)); }
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = `${r.headers.get('Content-Disposition')?.includes('MUSTAND_') ? 'MUSTAND_' : ''}${C.nr}_kululoend.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { toast('Kululoendit ei saanud teha: ' + e.message); }
  };
  if ($('ed_client_xlsx')) $('ed_client_xlsx').onclick = $('xls').onclick;
  if ($('xlsQr')) { $('xlsQr').value = lsGet('rpe_xlsq_read', 'kl'); $('xlsQr').onchange = () => lsSet('rpe_xlsq_read', $('xlsQr').value); }
  const quoteDl = async fmt => {
    if (!await saveNow()) return;
    if (!confirmOfferOutput('Kas laadid hinnapakkumise alla kontrollimiseks?')) return;
    const read = $('xlsQr').value === 'lahti' ? 'lahti' : 'kl';
    try {
      const r = await fetch('/api/pakkumised/' + C.id + '/' + fmt + '?read=' + read, { credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || ('Viga ' + r.status)); }
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      const draft = r.headers.get('Content-Disposition')?.includes('MUSTAND_');
      a.href = url; a.download = `${draft ? 'MUSTAND_' : ''}Hinnapakkumine_${C.nr}.${fmt === 'pdf' ? 'pdf' : 'xlsx'}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast(draft ? 'Mustand on alla laaditud.' : 'Hinnapakkumine on alla laaditud. Lisa see e-kirjale manusena.');
    } catch (e) { toast((fmt === 'pdf' ? 'PDF-i' : 'Exceli') + ' hinnapakkumist ei saanud teha: ' + e.message); }
  };
  if ($('xlsQ')) $('xlsQ').onclick = () => quoteDl('excel');
  if ($('pdfQ')) $('pdfQ').onclick = () => quoteDl('pdf');
  $('cpX').onclick = () => { if (confirmOfferOutput('Kas kopeerid ühikhinnad kontrollimiseks?')) copyText(calc(C).rows.map(x => x.on ? String(Math.round(x.pp * 100) / 100).replace('.', ',') : '').join('\n')); };
  $('csv').onclick = () => {
    if (!confirmOfferOutput('Kas laadid CSV alla kontrollimiseks?')) return;
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`, f = v => String(Math.round(v * 100) / 100).replace('.', ',');
    const r = calc(C);
    const lines = [['Art', 'Nimetus', 'Maht', 'Ühik', 'Ühikhind', 'Maksumus'].map(q).join(';'), ...r.rows.map(x => [x.art, x.nm, x.on ? x.q : '', x.u, x.on ? f(x.pp) : 'ei paku', x.on ? f(x.s) : ''].map(q).join(';')), ['', 'Kokku km-ta', '', '', '', f(r.tot)].map(q).join(';')];
    download(`${C.nr}_kululoend.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  };
  $('cpB').onclick = () => {
    const r = calc(C);
    copyText([`Ajutine liikluskorraldus – ${C.nr} ${C.rh} ${C.nm}`, ...C.rent.map(x => `${x.nm || P(x.pid).nm}: ${x.q} × ${x.m} kuud × ${eur(RC.rowPrice(x, PRICES))} = ${eur(num(x.q) * num(x.m) * RC.rowPrice(x, PRICES))}`),
      `Töö ja sõiduaeg: ${(r.workH + r.travelH).toFixed(1)} h (sh sõit ${r.travelH.toFixed(1)} h) = ${eur(r.labour)}`, `Transport: ${r.trips} sõitu (paigaldus/demontaaž/etapid ${r.crewTrips}, hooldus ${r.visits}), ${Math.round(r.drive)} km = ${eur(r.transport)}`,
      `Projekt, kooskõlastus, infotahvlid: ${eur(r.once)}`, ...C.lisa.map(x => `${x.nm || P(x.pid).nm}: ${x.q} × ${eur(RC.rowPrice(x, PRICES))} = ${eur(num(x.q) * RC.rowPrice(x, PRICES))}`), `Juurdehindlus ${num(C.mk)}%: ${eur(r.mk)}`, `Ajutise liikluskorralduse hind: ${eur(r.lk)}`, `Pikendus: ${eur(r.ext)}/kuu · lisakäik ${eur(r.callout)}`].join('\n'));
  };
  $('dup').onclick = async () => {
    if (!await saveNow()) return;
    const d = clone(C); delete d.id; delete d.nr; d.staatus = 'mustand'; d.nm = d.nm + ' (koopia)';
    const o = await api('pakkumised', { method: 'POST', body: d }); toast('Koopia tehtud: ' + o.nr); location.hash = '#/p/' + o.id;
  };
  $('del').onclick = async () => {
    if (b_confirm !== C.id) { b_confirm = C.id; $('del').textContent = 'Kinnita kustutamine'; $('del').classList.add('confirm'); setTimeout(() => { b_confirm = null; const e = $('del'); if (e) { e.textContent = 'Kustuta'; e.classList.remove('confirm'); } }, 4000); return; }
    clearTimeout(saveT); saveT = null;
    await api('pakkumised/' + C.id, { method: 'DELETE' }); C = null; toast('Kustutatud (jääb serveris kausta „kustutatud“).'); location.hash = '#/';
  };
}
let b_confirm = null;

// Hind otse pakkumises: tühi = hinnakirja hind; sisestatud hind kehtib sellele reale (admin saab selle hinnakirja salvestada)
function priceCell(kind, i, r) {
  const own = RC.hasOwn(r), list = num(P(r.pid).p), val = own ? num(r.hind) : list;
  const zero = !val;
  return `<input class="w-p pcell${zero ? ' zero' : ''}${own ? ' own' : ''}" data-${kind}="${i}" data-k="hind" type="text" inputmode="decimal" value="${own ? esc(String(r.hind).replace('.', ',')) : ''}" placeholder="${list ? esc(String(list).replace('.', ',')) : '0,00'}" aria-label="Hind (tühi = hinnakirjast)" title="${own ? 'Selle pakkumise hind' + (list ? ' (hinnakirjas ' + eur(list) + ')' : '') : 'Hinnakirjast – sisesta hind, kui see puudub või erineb'}">`
    + (own && isAdmin() && num(r.hind) !== list && P(r.pid).id ? `<button type="button" class="link2 tohk" data-tohk="${kind}:${i}" title="Salvesta see hind hinnakirja (kehtib edaspidi kõigile pakkumistele)">→ hinnakirja</button>` : (own ? '<small class="hint pown">oma hind</small>' : ''));
}
async function priceToList(kind, i) {
  const r = (kind === 'ri' ? C.rent : C.lisa)[i]; const it = PRICES.find(p => p.id === r.pid); if (!it) return;
  if (!confirm(`Salvestada hinnakirja „${it.nm}“ hinnaks ${eur(num(r.hind))}? See kehtib kõigile uutele ja avatud pakkumistele (saadetud pakkumised jäävad saatmise hetke hindadega).`)) return;
  const all = await api('hinnakiri'); const x = all.find(p => p.id === r.pid); if (!x) return;
  x.p = num(r.hind); await api('hinnakiri', { method: 'PUT', body: all }); PRICES = all;
  (kind === 'ri' ? C.rent : C.lisa).forEach(y => { if (y.pid === r.pid && RC.hasOwn(y) && num(y.hind) === x.p) delete y.hind; });
  rentUI(); lisaUI(); out(); scheduleSave(); toast('Hinnakiri uuendatud.');
}
// Rendivahendid rühmadena: liiklusmärgid, tõkked ja tähised, foorid ja valgustus, muu
const RENT_GROUPS = [['mark', 'Liiklusmärgid ja tahvlid', /märk|tahvel|skeem|viit|595|eelinfo/i, ['mark', 'yms', 'pmk']], ['tok', 'Tõkked, piirded ja tähised', /tõke|piire|684|686|tähis|aed|koonus|barjäär/i, ['tok', 'ptah', 'ptp']], ['foor', 'Foorid ja valgustus', /foor|vilk|tuli|lamp|aku/i, ['foor', 'aku', 'vil']], ['muu', 'Muud vahendid', null, []]];
const rentGroup = r => { for (const [k, , re, ids] of RENT_GROUPS) if (ids.includes(r.pid)) return k; const nm = (r.nm || '') + ' ' + (P(r.pid).nm || ''); for (const [k, , re] of RENT_GROUPS) if (re && re.test(nm)) return k; return 'muu'; };
function resetSignReview() {
  C.margidKontrollitud = false;
  const field = app.querySelector('[data-f="margidKontrollitud"]');
  if (field) field.checked = false;
}
function rentUI() {
  const opts = pid => PRICES.filter(p => p.k === 'kuu').map(p => `<option value="${esc(p.id)}"${p.id === pid ? ' selected' : ''}>${esc(p.nm)}</option>`).join('');
  const row = (r, i) => `<tr><td class="nmc"><input data-ri="${i}" data-k="nm" value="${esc(r.nm)}" placeholder="Kirjeldus (nt Sulgemismärgid mõlemal pool)" aria-label="Kirjeldus"><select data-ri="${i}" data-k="pid" style="margin-top:4px" aria-label="Hinnakirja vahend">${opts(r.pid)}</select></td>
    <td class="n"><input class="w-q" data-ri="${i}" data-k="q" type="number" min="0" value="${esc(r.q)}" aria-label="Kogus"></td><td class="n"><input class="w-q" data-ri="${i}" data-k="m" type="number" min="0" step="0.5" value="${esc(r.m)}" aria-label="Kuud"></td>
    <td class="n">${priceCell('ri', i, r)}</td><td class="n" id="rs${i}"></td><td class="xc"><button class="x" data-dri="${i}" aria-label="Eemalda vahend" title="Eemalda vahend">✕</button></td></tr>`;
  const groups = RENT_GROUPS.map(([k, t]) => ({ k, t, rows: C.rent.map((r, i) => [r, i]).filter(([r]) => rentGroup(r) === k) })).filter(g => g.rows.length);
  $('t_rent').tBodies[0].innerHTML = groups.map(g => {
    const kuu = g.rows.reduce((t, [r]) => t + num(r.q) * RC.rowPrice(r, PRICES), 0), tk = g.rows.reduce((t, [r]) => t + num(r.q), 0);
    return `<tr class="rgrp"><td colspan="6"><b>${esc(g.t)}</b> <span>${tk} tk · ${eur(kuu)}/kuu</span></td></tr>` + g.rows.map(([r, i]) => row(r, i)).join('');
  }).join('') || '<tr><td colspan="6" class="empty">Vahendeid pole lisatud. Lisa vahend või vali „Asenda vahendid soovitatud loendiga“.</td></tr>';
  labelCells();
}
function klUI() {
  $('t_kl').tBodies[0].innerHTML = C.kl_rows.map((r, i) => `<tr${r.on ? '' : ' class="off"'}><td class="onc"><input type="checkbox" data-ki="${i}" data-k="on"${r.on ? ' checked' : ''} aria-label="Pakun rida ${esc(r.art)}"></td>
    <td><input class="w-a" data-ki="${i}" data-k="art" value="${esc(r.art)}" aria-label="Art"></td><td class="nmc"><input data-ki="${i}" data-k="nm" value="${esc(r.nm)}" title="${esc(r.nm)}" aria-label="Nimetus"></td>
    <td class="n"><input class="w-q" data-ki="${i}" data-k="q" type="number" min="0" value="${esc(r.q)}" aria-label="Maht"></td><td><input class="w-u" data-ki="${i}" data-k="u" value="${esc(r.u)}" aria-label="Ühik"></td>
    <td class="n">${r.auto ? `<span id="klauto${i}"></span><small class="auto-price">Arvutatud</small><button type="button" class="link2 auto-price" data-offer-check="lahend">Muuda arvutust</button>` : `<input class="w-p" data-ki="${i}" data-k="p" type="number" min="0" step="0.01" value="${esc(r.p)}" aria-label="Ühikhind">`}</td>
    <td class="n" id="ks${i}"></td><td class="xc">${r.auto ? '' : `<button class="x" data-dki="${i}" aria-label="Eemalda rida ${esc(r.art)}" title="Eemalda rida">✕</button>`}</td></tr>`).join('');
  labelCells();
}
// Lisateenuste valik: hinnakirja read, mis pole kuurent ega põhiread (nt reguleerija €/h, TMA €/tk)
const lisaPrices = () => PRICES.filter(p => !p.fix && p.k !== 'kuu');
function lisaUI() {
  const opts = pid => [...lisaPrices(), ...(lisaPrices().some(p => p.id === pid) ? [] : [P(pid)])].map(p => `<option value="${esc(p.id)}"${p.id === pid ? ' selected' : ''}>${esc(p.nm)} (${esc(KIND[p.k] || p.k || '')})</option>`).join('');
  $('t_lisa').tBodies[0].innerHTML = C.lisa.map((r, i) => `<tr><td class="nmc"><input data-li="${i}" data-k="nm" value="${esc(r.nm)}" placeholder="Kirjeldus (nt Reguleerijad silla avamisel)" aria-label="Kirjeldus"><select data-li="${i}" data-k="pid" style="margin-top:4px" aria-label="Hinnakirja teenus">${opts(r.pid)}</select></td>
    <td class="n"><input class="w-q" data-li="${i}" data-k="q" type="number" min="0" step="0.5" value="${esc(r.q)}" aria-label="Kogus"></td><td class="n">${priceCell('li', i, r)}</td><td class="n" id="ls${i}"></td>
    <td class="xc"><button class="x" data-dli="${i}" aria-label="Eemalda teenus" title="Eemalda teenus">✕</button></td></tr>`).join('');
  $('t_lisa').closest('.scroll').hidden = !C.lisa.length;
  labelCells();
}
// Redaktori tööetapid ja kokkupandavad jaotised.
const ED_TABS = [
  ['info', 'Andmed', 'Sisesta või kontrolli objekti, kliendi ja tähtaja andmeid.'],
  ['calc', 'Arvuta hind', 'Määra töö kestus, vahendid ja töömaht. Nende põhjal arvutatakse ajutise liikluskorralduse hind.'],
  ['kulud', 'Kululoend', 'Vali read, mida pakud, ja kontrolli nende hindu.'],
  ['kiri', 'Vaata ja saada', 'Siit saad pakkumise failid ja kliendile mõeldud kirja.']
];
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* privaatne režiim */ } };
const ED_FOLD = lsGet('rpe_ed_fold', {});
function edFold(el, fold) {
  el.classList.toggle('fold', fold);
  el.querySelector('.cfold').setAttribute('aria-expanded', String(!fold));
  ED_FOLD[el.dataset.ek] = fold;
  lsSet('rpe_ed_fold', ED_FOLD);
}
function edCard(el) {
  const key = el.dataset.ek;
  const heading = el.querySelector('h2');
  const body = document.createElement('div');
  body.className = 'cbody';
  body.id = 'ed_body_' + key;
  while (heading.nextSibling) body.appendChild(heading.nextSibling);
  el.appendChild(body);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cfold';
  btn.setAttribute('aria-label', heading.firstChild.textContent.trim());
  btn.setAttribute('aria-controls', body.id);
  heading.classList.add('chead');
  heading.prepend(btn);
  const fold = ED_FOLD[key] ?? (key === 'ktxt' || key === 'var' && !(C.variandid || []).length || key === 'kys' && !C.kysimused);
  el.classList.toggle('fold', fold);
  btn.setAttribute('aria-expanded', String(!fold));
  heading.addEventListener('click', e => {
    if (e.target.closest('a, .tip') || (e.target.closest('button') && e.target !== btn)) return;
    edFold(el, !el.classList.contains('fold'));
  });
}
function edTab(key, focus = false) {
  const idx = ED_TABS.findIndex(([tab]) => tab === key);
  const ed = app.querySelector('.ed');
  ed.dataset.tab = key;
  app.querySelector('.offer-editor').dataset.step = key;
  $('ed_intro').textContent = ED_TABS[idx][2];
  $('ed_tabs').querySelectorAll('button').forEach(b => {
    const active = b.dataset.step === key;
    b.classList.toggle('on', active);
    if (active) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
  const review = $('ed_review');
  const reviewHost = $(key === 'kiri' ? 'ed_send_checks' : 'ed_summary_checks');
  if (review.parentElement !== reviewHost) reviewHost.appendChild(review);
  if (key === 'kiri') review.open = true;
  $('ed_alert_jump').hidden = review.hidden || key === 'kiri';
  for (const [id, step, back] of [['ed_prev_btn', ED_TABS[idx - 1], true], ['ed_next_btn', ED_TABS[idx + 1], false]]) {
    const button = $(id);
    button.hidden = !step;
    if (!step) continue;
    button.textContent = back ? '← ' + step[1] : 'Edasi: ' + step[1] + ' →';
    button.onclick = () => edTab(step[0], true);
  }
  if (focus) {
    $('ed_intro').scrollIntoView({ block: 'start' });
    $('ed_intro').focus({ preventScroll: true });
  }
}
document.addEventListener('click', e => { const d = document.querySelector('details.edmore[open]'); if (d && !d.contains(e.target)) d.open = false; });
function edLayout(step) {
  const ed = app.querySelector('.ed');
  const main = ed.querySelector('.edmain');
  main.querySelectorAll('[data-ek]').forEach(edCard);
  $('ed_ver').dataset.tab = 'info';
  $('ed_export').dataset.tab = 'kulud';
  $('ed_send').dataset.tab = 'kiri';
  main.prepend($('ed_send'));
  $('o_letter').dataset.tab = 'kiri';
  ed.insertAdjacentHTML('beforebegin', `<nav class="edtabs noprint" id="ed_tabs" aria-label="Pakkumise koostamine">
    ${ED_TABS.map(([k, title], i) => `<button type="button" data-step="${k}"><span class="offer-step" aria-hidden="true">${i + 1}</span>${title}</button>`).join('')}
    </nav><div class="offer-guide noprint"><p class="offer-intro" id="ed_intro" tabindex="-1"></p>
    <button type="button" class="link2" id="ed_alert_jump" hidden></button></div>`);
  $('ed_alert_jump').onclick = () => {
    edTab('kiri');
    const review = $('ed_review');
    review.scrollIntoView({ block: 'start' });
    $('ed_review_label').focus({ preventScroll: true });
  };
  $('ed_tabs').onclick = e => {
    const button = e.target.closest('[data-step]');
    if (button) edTab(button.dataset.step);
  };
  app.querySelector('.offer-editor').addEventListener('click', e => {
    const button = e.target.closest('[data-offer-check]');
    if (!button) return;
    const card = main.querySelector(`[data-ek="${button.dataset.offerCheck}"]`);
    edTab(card.dataset.tab);
    edFold(card, false);
    card.scrollIntoView({ block: 'start' });
    card.querySelector('.cfold').focus({ preventScroll: true });
  });
  edTab(step);
}
// sektsioonide lühikokkuvõtted pealkirjas (näha ka kokkupandult)
function edSums(r) {
  const set = (k, v) => { const e = $('cs_' + k); if (e) e.innerHTML = v; };
  const kys = String(C.kysimused || '').split('\n').filter(x => x.trim()).length;
  set('klient', esc([C.kl, C.dl ? 'tähtaeg ' + fmtDate(C.dl) : ''].filter(Boolean).join(' · ')));
  set('kys', kys ? kys + ' küsimust' : '');
  set('lahend', esc([C.la, num(C.ku) ? RC.fmtN(C.ku) + ' kuud' : '', num(C.km) ? RC.fmtN(C.km) + ' km' : '0 km'].filter(Boolean).join(' · ')));
  const tk = C.rent.reduce((t, x) => t + num(x.q), 0), kuu = C.rent.reduce((t, x) => t + num(x.q) * RC.rowPrice(x, PRICES), 0);
  const miss = C.rent.filter(x => !RC.rowPrice(x, PRICES)).length;
  set('rent', `${tk} tk · ${eur(kuu)}/kuu` + (miss ? ` <span class="cbad">${miss} hinda puudu</span>` : ''));
  set('too', `paigaldus ${RC.fmtN(num(C.ph))} h · hooldus ${RC.fmtN(num(C.hk))}×/kuu · ${eur(r.labour + r.transport)}`);
  const on = r.rows.filter(x => x.on);
  set('kl', `${on.length} rida · ${eur(on.reduce((t, x) => t + num(x.s), 0))}` + (r.rows.some(x => x.zero) ? ' <span class="cbad">0-hinnaga read</span>' : ''));
  const nv = (C.variandid || []).length; set('var', nv ? nv + ' varianti' : 'pole');
  app.querySelectorAll('.lsulg').forEach(l => { l.hidden = C.la !== 'Sulgemine ja ümbersõit' && !num(C.sulg) && !num(C.ymb); });
}
// hoiatused lühidalt: pealkiri, täistekst avamisel
const WARN_SHORT = { skeem: 'Märkide kogused vajavad kontrolli', price: 'Hinnakirjas puudub hind', kl: 'Kululoendis 0-hinnaga read', km: 'Kaugus baasist 0 km', rent: 'Rendivahendeid pole', rentm: 'Rent pikem kui ehitus', sulg: 'Sulgemine pikem kui ehitus', day: 'Paigalduspäev liiga pikk', far: 'Kauge objekt – 2 h taastamine', lisa: 'Lisateenuse kogus 0', hb: 'Hoolduskäigul 0 inimest' };


// ---------- variandid (kaaskirja võrdlustabel) ----------
function varUI() {
  const box = $('varBox'); if (!box) return;
  const V = C.variandid || (C.variandid = []);
  const opts = pid => PRICES.filter(p => p.k === 'kuu').map(p => `<option value="${esc(p.id)}"${p.id === pid ? ' selected' : ''}>${esc(p.nm)}</option>`).join('');
  const rentT = (v, i) => Array.isArray(v.rent) ? `<div class="scroll"><table class="stack erows"><thead><tr><th>Vahend</th><th class="n">Kogus</th><th class="n">Kuud</th><th class="n">€/kuu</th><th></th></tr></thead><tbody>${v.rent.map((r, j) => `<tr><td class="nmc"><input data-vri="${i}:${j}" data-k="nm" value="${esc(r.nm)}" aria-label="Kirjeldus"><select data-vri="${i}:${j}" data-k="pid" style="margin-top:4px" aria-label="Hinnakirja vahend">${opts(r.pid)}</select></td>
    <td class="n"><input class="w-q" data-vri="${i}:${j}" data-k="q" type="number" min="0" value="${esc(r.q)}" aria-label="Kogus"></td><td class="n"><input class="w-q" data-vri="${i}:${j}" data-k="m" type="number" min="0" step="0.5" value="${esc(r.m)}" aria-label="Kuud"></td>
    <td class="n">${eur(num(P(r.pid).p))}</td><td class="xc"><button class="x" data-dvri="${i}:${j}" aria-label="Eemalda vahend" title="Eemalda vahend">✕</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Vahendeid pole.</td></tr>'}</tbody></table></div>
    <button data-avr="${i}" style="margin-top:8px">+ Lisa vahend</button>`
    : `<p class="hint" style="margin:6px 0 0">Vahendid on samad, mis põhilahendusel. <button type="button" class="link2" data-vcopy="${i}">Muuda selle variandi vahendeid</button></p>`;
  box.innerHTML = (V.length ? V.map((v, i) => `<div class="vblk${v.on ? '' : ' voff'}">
    <div class="vbh"><label class="ck"><input type="checkbox" data-vi="${i}" data-vf="on"${v.on ? ' checked' : ''}><b>Variant ${i + 1}</b><span class="vbn">${esc(v.nimi || v.la || '')}</span></label><span class="vbs">soovitus – kaaskirja ei lähe</span><output class="vbt" id="vtot${i}" aria-label="Variandi ${i + 1} kokku ja pikendus"></output><button class="x" data-dvi="${i}" aria-label="Eemalda variant ${i + 1}" title="Eemalda variant">✕</button></div>
    ${v.pohjendus ? `<p class="hint" style="margin:4px 0 0">${esc(v.pohjendus)}</p>` : ''}
    <div class="g g-num" style="margin-top:8px"><label class="span2m">Nimetus kaaskirjas<input data-vi="${i}" data-vf="nimi" value="${esc(v.nimi || v.la || '')}"></label>
      <label class="span2m">Lahendus<select data-vi="${i}" data-vf="la">${[...LA, ...(LA.includes(v.la) ? [] : [v.la])].map(x => `<option${(v.la || C.la) === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label>Hooldusi kuus<input data-vi="${i}" data-vf="hk" type="number" min="0" step="0.5" value="${esc(v.hk ?? C.hk)}"></label>
      <label>Paigaldus, h<input data-vi="${i}" data-vf="ph" type="number" min="0" value="${esc(v.ph ?? C.ph)}"></label>
      <label>Demontaaž, h<input data-vi="${i}" data-vf="dh" type="number" min="0" value="${esc(v.dh ?? C.dh)}"></label>
      <label>Öölisa, %<input data-vi="${i}" data-vf="oolisa" type="number" min="0" step="5" value="${esc(v.oolisa || 0)}" title="Paigalduse, ümberseadistuste ja demontaaži töötasu lisa (öine töö)"></label></div>
    ${rentT(v, i)}</div>`).join('') : '<p class="hint">Variante pole. Lisa näiteks eesõigusmärgid foori asemel, reguleerijad või öine töö.</p>') +
    `<div class="row" style="margin-top:10px"><button data-vadd="la">+ Lisa variant (teine lahendus)</button><button data-vadd="oo">+ Öine töö</button><button id="varSugg">Soovita päringu põhjal</button></div>`;
  labelCells();
}
function varAdd(kind) {
  const V = C.variandid || (C.variandid = []);
  if (kind === 'oo') { V.push({ nimi: 'Öine töö', la: C.la, on: true, oolisa: 50 }); return; }
  const pair = { 'Ajutised foorid': 'Eesõigusmärgid', 'Eesõigusmärgid': 'Ajutised foorid', 'Liiklusreguleerijad': 'Ajutised foorid' };
  const la = pair[C.la] || LA.find(x => x !== C.la && !V.some(v => v.la === x)) || LA[0];
  const df = RC.defaultsFor(la, { km: C.km, sulg: C.sulg, ku: C.ku });
  V.push({ nimi: la, la, on: true, rent: suggestRent(la, C.ku, C.sulg, { ymb: C.ymb }), hk: df.hk, ph: df.ph, dh: df.dh });
}
function varSuggest() {
  const text = [C.markus, C.allikas && C.allikas.kiri, C.kysimused].filter(Boolean).join('\n');
  const g = { reguleerijad: /reguleerija/i.test(text) && !/reguleerija\w*\s+(?:ei|pole)\b/i.test(text), oo: /öösiti|öösel|öötö|öise|öisel/i.test(text), found: [] };
  const sug = RC.suggestVariants(C, { g, allText: text, prices: PRICES, ymb: C.ymb });
  const V = C.variandid || (C.variandid = []); let n = 0;
  for (const v of sug) if (!V.some(x => x.la === v.la && !!num(x.oolisa) === !!num(v.oolisa))) { V.push(v); n++; }
  return n;
}
// ---------- etapid ----------
function etUI() {
  const box = $('etBox'); if (!box) return;
  const E = Array.isArray(C.etapid) ? C.etapid : [];
  if (!E.length) { box.innerHTML = `<button type="button" class="link2" id="etAdd">+ Lisa etapid (etapiviisiline sulgemine)</button>`; return; }
  box.innerHTML = `<h3 class="acth">Etapid (kaaskirjas loetelu)</h3><div class="scroll"><table class="stack erows ettb"><thead><tr><th>Etapp</th><th class="n">Kestus, kuud</th><th>Liiklus suletud</th><th></th></tr></thead><tbody>${E.map((e, i) => `<tr><td class="nmc"><input data-ei="${i}" data-k="nimi" value="${esc(e.nimi)}" aria-label="Etapp"></td>
    <td class="n"><input class="w-q" data-ei="${i}" data-k="kestus_kuud" type="number" min="0" step="0.1" value="${esc(e.kestus_kuud ?? '')}" aria-label="Kestus, kuud" title="${esc(e.kestus || '')}"></td>
    <td class="onc"><input type="checkbox" data-ei="${i}" data-k="sulgemine"${e.sulgemine ? ' checked' : ''} aria-label="Liiklus suletud"></td><td class="xc"><button class="x" data-dei="${i}" aria-label="Eemalda etapp" title="Eemalda etapp">✕</button></td></tr>`).join('')}</tbody></table></div>
    <div class="row" style="margin-top:8px"><button id="etAdd">+ Lisa etapp</button><button id="etApply" title="Sulgemise kestus = suletud etappide summa; ümberseadistusi = etappe − 1">Arvuta sulgemine ja ümberseadistused etappidest</button></div>`;
  labelCells();
}
// ---------- õppimine: kohandused, saatmise salvestus, võidetud/kaotatud mediaan ----------
function learnUI() {
  const box = $('o_learn'); if (!box) return;
  const K = Array.isArray(C.kohandused) ? C.kohandused : [];
  box.innerHTML = K.length ? `<div class="note" style="margin-top:14px"><b>Kohandatud varasemate pakkumiste põhjal</b> (sama parandus vähemalt kaks korda):<ul style="margin:6px 0">${K.map((k, i) => `<li>${esc(k.t)} <button type="button" class="link2" data-undo="${i}">Võta tagasi</button></li>`).join('')}</ul>${K.length > 1 ? '<button type="button" class="link2" data-undo="all">Võta kõik tagasi</button>' : ''}</div>` : '';
}
function learnUndo(i) {
  RC.undoLearned(C, i);
  if (!C.kohandused.length) delete C.kohandused;
  for (const k of ['la', 'ph', 'dh', 'hk', 'hh', 'hb', 'eth']) { const e = app.querySelector(`[data-f="${k}"]`); if (e) e.value = C[k]; }
  rentUI(); lisaUI(); klUI(); varUI(); learnUI(); histUI(); out(); scheduleSave(); toast('Kohandus tagasi võetud.');
}
// Saatmisel (staatus, kaaskirja kopeerimine, e-kiri): parandused opitud.json-isse. Viivitusega, et salvestus jõuaks enne (select annab input + change).
let learnT = null;
function learnRec() {
  if (!C || !C.soovitus) return;
  const id = C.id; clearTimeout(learnT);
  learnT = setTimeout(async () => { try { if (saveT && C && C.id === id) await saveNow(); await api('opitud/' + id, { method: 'POST', body: {} }); } catch (e) { /* õppimine on valikuline */ } }, 1500);
}
let HIST = null;
async function loadHist() { const id = C && C.id; try { const r = await api('opitud?id=' + encodeURIComponent(id)); if (C && C.id === id) { HIST = r.tulemused || {}; histUI(); } } catch (e) { HIST = {}; } }
function histUI() {
  const e = $('o_hist'); if (!e) return;
  const h = HIST && HIST[C.la]; const w = h && h.voidetud, l = h && h.kaotatud;
  const md = x => x.n ? `${eur(x.mediaan)} (${x.n} tk)` : 'andmed puuduvad';
  e.textContent = h && (w.n || l.n) ? `Varasemad „${C.la}“ pakkumised, rea 70901 mediaan – võidetud: ${md(w)}; kaotatud: ${md(l)}` : '';
}
// ---------- „See päring loeti valesti“ (testjuhtum) ----------
const fbPanel = id => `<div id="fbp_${id}" class="note" style="margin-top:10px" hidden><b>Salvesta testjuhtumiks</b><p class="hint" style="margin:4px 0 8px">Salvestatakse algne kiri, manuste tekst ja ${id === 'ed' ? 'selle pakkumise' : 'ülal parandatud'} väljad (objekt, klient, kontakt, tähtaeg, kestus, sulgemine, lahendus). Admin laadib need alla lehel Seaded → Logid → Tagasiside.</p>
  <label>Mis läks valesti? (valikuline)<textarea id="fbm_${id}" rows="2" placeholder="nt ehitusaeg loeti vanemast kirjast"></textarea></label>
  <div class="row" style="margin-top:8px"><label class="ck"><input type="checkbox" id="fba_${id}" checked>Anonüümseks (isikute nimed, telefonid ja e-postid asendatakse)</label><span class="sp"></span><button class="pri" id="fbSave_${id}">Salvesta testjuhtum</button></div></div>`;
async function fbSave(id) {
  const btn = $('fbSave_' + id); if (btn.disabled) return; btn.disabled = true;
  const body = { anon: $('fba_' + id).checked, markus: $('fbm_' + id).value, now: today() };
  if (id === 'ed') {
    await saveNow();
    Object.assign(body, { kus: 'redaktor', offerId: C.id, logId: C.logId, rh: C.rh, groups: [{ rh: C.rh, nm: C.nm, kl: C.kl, ki: C.ki, email: C.email, tl: C.tl, dl: C.dl, ku: C.ku, sulg: C.sulg, la: C.la, ymbersoit_km: C.ymb }] });
  } else {
    const klText = k => (k.rows || []).map(r => [r.art, r.nm, r.u, r.q].join(' | ')).join('\n');
    Object.assign(body, { kus: 'import', logId: IMP.logId, text: IMP.text, files: IMP.files.filter(f => f.doc || f.kl).map(f => ({ name: f.name, rh: (IMP.groups[f.guess] || {}).rh || '', text: f.doc ? f.doc.text : 'KULULOEND ' + (f.kl.title || '') + '\n' + klText(f.kl) })), groups: IMP.groups });
  }
  try { const r = await api('tagasiside', { method: 'POST', body }); $('fbp_' + id).hidden = true; toast('Testjuhtum salvestatud (' + r.id + '). Aitäh!'); }
  catch (e) { if (e.message !== 'login') toast('Salvestamine ebaõnnestus: ' + e.message); }
  finally { btn.disabled = false; }
}
function out() {
  const r = calc(C), vat = num(SET.km);
  C.rent.forEach((x, i) => { const e = $('rs' + i); if (e) e.textContent = eur(num(x.q) * num(x.m) * RC.rowPrice(x, PRICES)); });
  C.lisa.forEach((x, i) => { const e = $('ls' + i); if (e) e.textContent = eur(num(x.q) * RC.rowPrice(x, PRICES)); });
  r.rows.forEach((x, i) => { const e = $('ks' + i); if (!e) return; e.textContent = x.on ? eur(x.s) : 'ei paku'; const tr = e.closest('tr'); tr.classList.toggle('off', !x.on); const pi = tr.querySelector('[data-k="p"]'); if (pi) pi.classList.toggle('zero', x.on && !num(x.p)); });
  $('ed_title').textContent = C.nm || 'Nimetu objekt'; $('ed_title').title = C.nm || '';
  $('ed_sub').textContent = [C.kl || 'Klient määramata', C.rh ? 'RH ' + C.rh : '', C.dl ? 'Tähtaeg ' + fmtDate(C.dl) : ''].filter(Boolean).join(' · ');
  r.rows.forEach((row, i) => { const price = $('klauto' + i); if (price) price.textContent = eur(row.pp); });
  $('ed_mark_sent').hidden = $('ed_sent_hint').hidden = C.staatus !== 'mustand';
  (C.variandid || []).forEach((v, i) => { const e = $('vtot' + i); if (!e) return; const vr = RC.calcVariant(C, v, PRICES); e.innerHTML = `<b>${eur(vr.tot)}</b> <small>pikendus ${eur(vr.ext)}/kuu</small>`; });
  histUI();
  $('o_tot').textContent = $('o_tot_m').textContent = eur(r.tot);
  $('o_vat').textContent = `${eur(r.tot * (1 + vat / 100))} koos ${vat}% käibemaksuga`;
  $('o_included').textContent = `Kululoendis pakutud ridu ${r.rows.filter(row => row.on).length}/${r.rows.length}`;
  $('o_service').textContent = `Pikendus ${eur(r.ext)}/kuu · lisakäik ${eur(r.callout)}`;
  const parts = [['Vahendite rent', r.rent], ['Töö ja sõiduaeg', r.labour], ['Transport', r.transport], ['Projekt, kooskõlastus, tahvlid', r.once], ...(r.lisa ? [['Lisateenused', r.lisa]] : []), ['Juurdehindlus', r.mk], ['Ajutise liikluskorralduse hind', r.lk]];
  $('o_brk').innerHTML = '<dl>' + parts.map(([label, amount]) => `<div><dt>${label}</dt><dd>${eur(amount)}</dd></div>`).join('') + '</dl>';
  const W = RC.warnings(C, r, PRICES);
  const draft = RC.draftChecks(C, r, PRICES, W).length > 0;
  const questions = String(C.kysimused || '').trim();
  $('ed_send').classList.toggle('needs-review', draft);
  $('ed_ready').textContent = draft ? 'Pakkumine vajab kontrolli' : 'Failid ja e-kiri';
  $('ed_ready_hint').textContent = draft
    ? 'Vaata allolevaid kontrolle. Praegu saad alla laadida mustandi või kopeerida küsimused kliendile.'
    : `Laadi failid alla ja lisa need e-kirjale. ${C.email ? 'Saaja ' + C.email : 'Lisa e-kirja saaja.'}`;
  $('ed_copy_questions').hidden = !questions;
  $('mail').hidden = draft;
  $('ed_mark_sent').disabled = draft;
  $('pdfQ').textContent = draft ? 'Hinnapakkumise mustand (.pdf)' : 'Hinnapakkumine (.pdf)';
  if ($('ed_client_xlsx')) $('ed_client_xlsx').textContent = draft ? 'Kliendi kululoendi mustand (.xlsx)' : 'Kliendi kululoend (.xlsx)';
  const check = {
    kl: ['kl', 'Kontrolli kululoendi hindu'],
    km: ['lahend', 'Sisesta kaugus'],
    rent: ['rent', 'Ava rendivahendid'],
    skeem: ['rent', 'Kontrolli vahendeid'],
    rentm: ['rent', 'Kontrolli rendi kestust'],
    sulg: ['lahend', 'Kontrolli sulgemise kestust'],
    day: ['too', 'Kontrolli tööaega'],
    far: ['too', 'Vaata töö ja sõitude andmeid'],
    lisa: ['too', 'Kontrolli lisateenuseid'],
    hb: ['too', 'Kontrolli hoolduse andmeid']
  };
  const warn = W.map(w => {
    const [section, label] = check[w.k] || [];
    const action = w.k === 'price' ? '<a href="#/hinnakiri">Ava hinnakiri</a>' : section ? `<button type="button" class="link2" data-offer-check="${section}">${label}</button>` : '';
    return `<li><strong>${esc(WARN_SHORT[w.k] || w.t)}</strong>${action}<p>${esc(w.t)}</p></li>`;
  }).join('');
  const warnings = $('o_warn');
  if (warnings.dataset.content !== warn) {
    warnings.innerHTML = warn;
    warnings.dataset.content = warn;
  }
  $('ed_review').hidden = !W.length;
  $('ed_review_label').textContent = $('ed_alert_jump').textContent = `Kontrolli enne saatmist (${W.length})`;
  // tööetappide nuppudel: mitu kontrollimist selle sammu juures
  const perStep = {};
  for (const w of W) { const sec = (check[w.k] || [])[0]; const card = sec && app.querySelector(`.edmain [data-ek="${sec}"]`); const st = w.k === 'price' ? 'calc' : card ? card.dataset.tab : null; if (st) perStep[st] = (perStep[st] || 0) + 1; }
  app.querySelectorAll('#ed_tabs [data-step]').forEach(b => {
    let m = b.querySelector('.stepwarn'); const n = perStep[b.dataset.step] || 0;
    if (!n) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('span'); m.className = 'stepwarn'; b.appendChild(m); }
    m.textContent = n; m.title = n === 1 ? '1 asi vajab kontrollimist' : n + ' asja vajab kontrollimist';
  });
  $('ed_alert_jump').hidden = !W.length || app.querySelector('.ed').dataset.tab === 'kiri';
  edSums(r);
  $('o_letter').innerHTML = (draft ? '<p><strong>MUSTAND · hinnad või kogused vajavad kontrolli</strong></p>' : '') + letterHTML(r);
}
function letterHTML(r) { return RC.letterHTML(C, r, { set: SET, prices: PRICES, today: today() }); }

// ---------- uus pakkumine päringust ----------
// Vaikimisi vahendid, lahendused ja pakkumise koostamine: calc.js
const LA = RC.LA;
const suggestRent = (la, ku, sulg, opt) => RC.suggestRent(la, ku, sulg, PRICES, opt);
const row70901 = RC.row70901;
const blankOffer = () => RC.blankOffer(SET);
const buildOffer = (g, files, text) => RC.buildOffer(g, files, text, { prices: PRICES, set: SET, today: today(), logId: IMP && IMP.logId, learned: IMP && IMP.learned });

let IMP = null;
async function createBlankOffer(button) {
  button.disabled = true;
  try {
    const offer = await api('pakkumised', { method: 'POST', body: blankOffer() });
    location.hash = '#/p/' + offer.id;
  } catch (e) {
    if (e.message !== 'login') toast('Pakkumise loomine ebaõnnestus: ' + e.message);
  } finally {
    button.disabled = false;
  }
}
let HANGE_PREFILL = '', HANGE_FILES = null, HANGE_AUTO = false;
// Hanke ülevaade: riigihangete registri link ja/või dokumendid → PDF või Excel (kohustused, mahud, tehnika, riskid, hinnaarvutus)
function hangeView(prefill) {
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Hanke ülevaade</h1></div>
  <p class="hint lead">Kleebi riigihangete registri link või lisa hanke dokumendid. Rakendus loeb kõik failid (docx, pdf, xls, xlsx, odt, ZIP, hankepass) ja koostab ülevaate: tähtajad, kvalifikatsioon ja referentsid, kohustused, mahud ja sagedused, tehnika, raha ja riskid. Excelis on ka mahtude, masinate ja hinna arvutus.</p>
  <div class="card"><label>Riigihangete registri link või kogu kiri<textarea id="hg_link" rows="4" placeholder="https://riigihanked.riik.ee/rhr-web/#/procurement/…/general-info&#10;või kleebi siia kolleegi/tellija kiri koos lingiga – küsimus (nt „too välja kohustused ja masinad“) läheb ülevaatesse"></textarea></label>
    <div class="drop" id="hg_drop" style="margin-top:12px"><input type="file" id="hg_files" multiple accept=".zip,.docx,.pdf,.xls,.xlsx,.xlsm,.odt,.ods,.xml,.txt" aria-label="Hanke dokumendid"><p class="hint" style="margin:8px 0 0">või lohista hanke dokumendid / registrist alla laaditud ZIP siia (kui lisad failid, kasutatakse lingist ainult hanke andmeid)</p></div>
    <div class="row" style="margin-top:14px;gap:10px;flex-wrap:wrap"><button class="pri" id="hg_show">Näita ülevaadet</button><button id="hg_pdf">Laadi PDF</button><button id="hg_xls">Laadi Excel</button>${SET.hasAiKey && SET.ai_on ? `<label class="ck"><input type="checkbox" id="hg_ai"${lsGet('rpe_hg_ai', true) !== false ? ' checked' : ''}>Täpne ülevaade tehisaruga (soovitatav)</label>` : '<span class="hint">Tehisaru pole sisse lülitatud – ülevaade tehakse reeglite järgi (Seaded → Tehisaru).</span>'}<span class="saved" id="hg_st" role="status" aria-live="polite"></span></div>
    <p class="hint">Ülevaade on koostatud dokumentide tekstist – kontrolli olulised tingimused alati originaalist. Masinate arv ja mahud on hinnang (eeldusi saab Excelis muuta).</p></div><div id="hg_out"></div></div>`;
  if (prefill || HANGE_PREFILL) { $('hg_link').value = prefill || HANGE_PREFILL; HANGE_PREFILL = ''; }
  if (HANGE_FILES && HANGE_FILES.length) { try { const dt = new DataTransfer(); for (const f of HANGE_FILES) dt.items.add(f); $('hg_files').files = dt.files; } catch (e) { /* vana brauser */ } HANGE_FILES = null; }
  if ($('hg_ai')) $('hg_ai').onchange = () => lsSet('rpe_hg_ai', $('hg_ai').checked);
  if (HANGE_AUTO) { HANGE_AUTO = false; setTimeout(() => $('hg_show') && $('hg_show').click(), 50); }
  const dz = $('hg_drop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer.files.length) $('hg_files').files = e.dataTransfer.files; };
  const show = async btn => {
    const raw = $('hg_link').value.trim(), fl = [...$('hg_files').files];
    const link = /^https?:\/\/\S+$/.test(raw) ? raw : '', text = link ? '' : raw;
    if (!raw && !fl.length) { toast('Lisa hanke link, kiri lingiga või dokumendid.'); return; }
    btn.disabled = true; $('hg_out').innerHTML = ''; $('hg_st').textContent = (raw && !fl.length ? 'Loen registrist ja laen dokumente… ' : 'Loen dokumente… ') + ($('hg_ai') && $('hg_ai').checked ? 'Tehisaru koostab ülevaadet (1–3 min).' : '');
    try {
      const files = await Promise.all(fl.map(f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f); })));
      const r = await fetch('/api/hange/ylevaade', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link, text, files, fmt: 'vaade', ai: !!($('hg_ai') && $('hg_ai').checked) }) });
      if (r.status === 401) { showLogin(); return; }
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || ('Viga ' + r.status));
      $('hg_st').textContent = { ok: 'Valmis (tehisaruga)', osaline: 'Valmis – tehisaru osaliselt, vaata Märkusi', viga: 'Tehisaru viga – ülevaade tehtud reeglite järgi (vaata Märkusi)', valjas: 'Valmis (reeglite järgi)' }[j.aiOlek] || 'Valmis';
      renderHange(j);
    } catch (e) { $('hg_st').textContent = ''; toast('Ülevaadet ei saanud teha: ' + e.message); }
    finally { btn.disabled = false; }
  };
  $('hg_show').onclick = () => show($('hg_show'));
  const go = async (fmt, btn) => {
    const raw = $('hg_link').value.trim(), fl = [...$('hg_files').files];
    const link = /^https?:\/\/\S+$/.test(raw) ? raw : '', text = link ? '' : raw;
    if (!raw && !fl.length) { toast('Lisa hanke link, kiri lingiga või dokumendid.'); return; }
    btn.disabled = true; $('hg_st').textContent = (raw && !fl.length ? 'Loen registrist ja laen dokumente… ' : 'Loen dokumente… ') + ($('hg_ai') && $('hg_ai').checked ? 'Tehisaru koostab ülevaadet (1–3 min).' : '');
    try {
      const files = await Promise.all(fl.map(f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f); })));
      const r = await fetch('/api/hange/ylevaade', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link, text, files, fmt, ai: !!($('hg_ai') && $('hg_ai').checked) }) });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || ('Viga ' + r.status)); }
      const cd = r.headers.get('Content-Disposition') || ''; const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : 'Hanke_ulevaade.' + (fmt === 'xlsx' ? 'xlsx' : 'pdf');
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      const aiSt = r.headers.get('X-RPE-AI');
      $('hg_st').textContent = 'Valmis: ' + name + ({ ok: ' (tehisaruga)', osaline: ' – tehisaru osaliselt, vaata Kokkuvõte → Märkused', viga: ' – tehisaru viga, tehtud reeglite järgi (vaata Märkused)', valjas: ' (reeglite järgi)' }[aiSt] || '');
    } catch (e) { $('hg_st').textContent = ''; toast('Ülevaadet ei saanud teha: ' + e.message); }
    finally { btn.disabled = false; }
  };
  $('hg_pdf').onclick = () => go('pdf', $('hg_pdf'));
  $('hg_xls').onclick = () => go('xlsx', $('hg_xls'));
}
// Hanke ülevaade ekraanil (sama sisu mis Excelis ja PDF-is)
function renderHange(j) {
  const M = j.mudel, out = $('hg_out'); const cp = j.tekst;
  const kv = rows => `<table class="hgkv"><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;
  const body = sec => sec.kv ? kv(sec.kv) : sec.items ? `<ul class="hgl">${sec.items.map(i => `<li${i.warn ? ' class="hgw"' : ''}>${esc(i.t)}</li>`).join('')}</ul>` : sec.groups ? sec.groups.map(g => `<h4>${esc(g.g)}</h4><table class="hgkv hgob"><tbody>${g.rows.map(r => `<tr><th>${esc(r.teema || '')}</th><td>${esc(r.noue)}${r.tahendus ? `<div class="hgm">→ ${esc(r.tahendus)}</div>` : ''}${r.kontroll ? '<div class="hgm hgw">⚠ kontrolli originaalist</div>' : ''}</td><td class="hgs">${esc(r.allikas || '')}</td></tr>`).join('')}</tbody></table>`).join('') : '';
  const open = new Set(['pohi', 'mahud', 'tehnika', 'referentsid', 'riskid', 'kusimused', 'markused']);
  out.innerHTML = `<div class="card hgres"><div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap"><div><h2 style="margin:0">${esc(M.pealkiri)}</h2><div class="hint" style="margin:2px 0 0">${esc([M.liik, M.ids, M.ai ? 'tehisaruga' : 'reeglite järgi'].filter(Boolean).join(' · '))}</div></div><div class="row" style="gap:8px"><button type="button" id="hg_cp">Kopeeri tekstina</button></div></div>
    ${M.kokkuvote ? `<p class="note" style="margin:12px 0">${esc(M.kokkuvote)}</p>` : ''}
    ${M.sektsioonid.map(sec => `<details class="hgsec"${open.has(sec.id) ? ' open' : ''}><summary><b>${esc(sec.t)}</b></summary>${body(sec)}</details>`).join('')}
    <p class="hint" style="margin-top:12px">Loetud: ${esc((j.failid || []).join(', ') || '–')}. ${j.link ? `<a href="${esc(j.link)}" target="_blank" rel="noopener">Hange registris</a>` : ''}</p></div>`;
  $('hg_cp').onclick = async () => { try { await navigator.clipboard.writeText(cp); toast('Ülevaade kopeeritud.'); } catch (e) { toast('Kopeerimine ei õnnestunud – ava Excel või PDF.'); } };
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function importView() {
  if (saveT) await saveNow();
  app.innerHTML = `<div class="wrap request-import"><div class="phead"><h1>Uus pakkumine päringust</h1><button type="button" id="im_blank">Loo tühi mustand</button><a class="btn" href="#/abi/pakkumine">Abi</a></div>
  <p class="hint lead">Lisa päring, kontrolli leitud andmed ja loo pakkumise mustand.</p>
  <div class="card request-source"><h2><span class="stepn">1</span>Lisa päringu tekst või fail</h2><p class="hint">Kleebi siia kogu kirjavahetus või vali allpool päringu failid. Võid kasutada mõlemat.</p>
    <textarea id="im_txt" rows="10" aria-label="Päringu e-kiri" placeholder="Kleebi päringu tekst siia"></textarea>
    <div id="im_hgq" class="note" hidden style="margin-top:8px"><b>See kiri küsib hanke ülevaadet</b> (kohustused, tähtsamad asjad, masinad).<div class="row" style="margin-top:8px"><button type="button" class="pri" id="im_hgq_go">Tee hanke ülevaade</button><span class="hint">või analüüsi edasi hinnapakkumiseks</span></div></div>
    <h3 class="request-files-title">E-kiri ja manused</h3>
    <div class="drop" id="im_drop"><input type="file" id="im_files" multiple accept=".xlsx,.xlsm,.xls,.docx,.odt,.ods,.txt,.pdf,.dxf,.dwg,.zip,.png,.jpg,.jpeg,.webp,.eml,.msg" aria-label="Päringu e-kiri ja manused"><p class="hint" style="margin:8px 0 0">või lohista failid siia</p></div>
    <details class="upload-guide"><summary>Milliseid faile saab lugeda?</summary><p class="hint" id="im_hint"></p>
      <p class="hint">Ajutiste märkide koguste jaoks lisa ehitusaegne märgiskeem või plokkide loend. Püsiv asendiplaan ja ümbersõidu marsruut näitavad eri asju.</p></details>
    <div id="im_extra_w"><details id="im_extra_d" class="upload-guide"><summary>Lisa märkus (valikuline)</summary><label style="margin-top:8px">Lisatekst (nt joonise märkused või muu info)<textarea id="im_extra" rows="3"></textarea></label></details></div></div>
  <div class="card imgo"><h2><span class="stepn">2</span>Loe päringust andmed</h2><div class="row"><button class="pri" id="im_go">Analüüsi päringut</button>${SET.hasAiKey && SET.ai_on ? '<label class="ck"><input type="checkbox" id="im_ai">Kasuta tehisaru</label>' : ''}<span class="saved" id="im_st" role="status" aria-live="polite"></span></div><p class="hint">Esmane analüüs loeb kirja ja olemasolevad failid. Lingitud dokumendid laaditakse samal ajal alla.</p></div>
  <div id="im_res" style="margin-top:28px"></div></div>`;
  const dz = $('im_drop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); if (!e.dataTransfer.files.length) return; $('im_files').files = e.dataTransfer.files; $('im_files').dispatchEvent(new Event('change')); };
  RPEExt.emlHook($('im_files'), $('im_txt'), extCtx()); // salvestatud kiri (.eml) → tekst + manused
  RPELingid.importInit(extCtx()); // kirja lingid → taustal allalaadimine (lingid.js)
  if (window.RPEOutlook) RPEOutlook.importInit(extCtx(), mail => runParse({ text: mail.text, files: mail.files, extra: $('im_extra').value, ai: aiOn() }));
  $('im_blank').onclick = () => createBlankOffer($('im_blank'));
  // Kiri küsib hanke ülevaadet (registri link + „kohustused / masinad / mida pean teadma“) → otse hanke ülevaatesse
  const hgCheck = () => { const t = $('im_txt').value; $('im_hgq').hidden = !(/riigihanked\.riik\.ee\/\S*procurement\/\d{5,}/i.test(t) && /kohustus|tähtsamad asjad|mida (ma )?pean teadma|masinaid|masinad|tehnikat vaja|ülevaade|too (mulle )?(kõik )?(välja|kokku)|tingimused välja|analüüsi (seda )?hanget/i.test(t)); };
  $('im_txt').addEventListener('input', hgCheck);
  $('im_hgq_go').onclick = () => { HANGE_AUTO = true; HANGE_PREFILL = $('im_txt').value; HANGE_FILES = [...$('im_files').files]; location.hash = '#/hange'; };
  // Tehisaruga loeb tehisaru kõik manused ise (ka joonised ja pildid) – lisateksti kast on siis peidetud valikulise lingi taha
  const aiOn = () => !!($('im_ai') && $('im_ai').checked);
  const hintUpd = () => {
    const on = aiOn();
    $('im_hint').textContent = on
      ? 'Tehisaru saab lugeda PDF-e ja pilte, ka skaneeritud jooniseid. DWG-st ja DXF-ist saab tehisaru rakenduse loetud teksti. Kinnita märgid ja kogused skeemi järgi.'
      : 'Kollased .xlsx-read tulevad kululoendisse. Wordi ja PDF-i tekst ning toetatud DWG- ja DXF-joonised loetakse kohapeal. Skaneeringu või pildi puhul kasuta tehisaru, ekspordi plokkide loend või lisa vajalik info käsitsi.';
  };
  if ($('im_ai')) $('im_ai').onchange = hintUpd;
  hintUpd();
  $('im_go').onclick = async () => {
    const text = $('im_txt').value, fl = [...$('im_files').files];
    if (!text.trim() && !fl.length && !$('im_extra').value.trim()) { toast('Kleebi päringu tekst või vali fail.'); $('im_txt').focus(); return; }
    const totalSize = fl.reduce((s, f) => s + f.size, 0);
    if (totalSize > 40e6) { toast(`Failid kokku ${Math.round(totalSize / 1e6)} MB – lubatud kuni 40 MB.`); return; }
    const useAi = !!($('im_ai') && $('im_ai').checked);
    const files = await Promise.all(fl.map(f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, data: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f); })));
    await runParse({ text, files, extra: $('im_extra').value, ai: useAi });
  };
  // Analüüsi edenemine: mida tehakse, kaua on läinud; kauem kui tavaliselt → teade ja valikud; 5 min → katkestus
  async function runParse(body) {
    const st = $('im_st'), go = $('im_go'); if (go.disabled) return; go.disabled = true;
    const learned = api('opitud').catch(() => null);
    const ctl = new AbortController(); const t0 = Date.now(); let aborted = '', readAt = 0;
    const steps = [['ll', 'Lingid'], ['read', 'Failide lugemine'], ...(body.ai ? [['ai', 'Tehisaru'],] : []), ['done', 'Tulemus']];
    st.innerHTML = `<div class="prog" id="im_prog" role="status" aria-live="polite"><span class="spin" aria-hidden="true"></span><div class="pt"><b id="im_ph">Alustan…</b><small id="im_sub"></small><ul class="psteps" id="im_steps">${steps.map(([k, t]) => `<li data-st="${k}">${t}</li>`).join('')}</ul></div><span class="ptime" id="im_tm">0:00</span><span id="im_btns" class="row" style="gap:6px"></span></div>`;
    const setStep = k => { const order = steps.map(x => x[0]); const ix = order.indexOf(k); document.querySelectorAll('#im_steps li').forEach((li, i) => { li.className = i < ix ? 'done' : i === ix ? 'on' : ''; }); };
    const ph = (t, sub) => { const a = $('im_ph'); if (a) a.textContent = t; const b = $('im_sub'); if (b && sub !== undefined) b.textContent = sub; };
    let phase = 'll';
    const tick = setInterval(() => {
      const sec = Math.round((Date.now() - t0) / 1000), tm = $('im_tm'); if (!tm) { clearInterval(tick); return; }
      tm.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      if (phase === 'read' && body.ai && sec - readAt > 6) { phase = 'ai'; setStep('ai'); ph('Tehisaru loeb päringut ja dokumente…', 'Suured PDF-id võivad võtta mitu minutit.'); }
      const pr = $('im_prog');
      if (sec === 120 && pr && !pr.classList.contains('slow')) {
        pr.classList.add('slow'); ph('Võtab tavalisest kauem…', body.ai ? 'Tehisaru võib olla aeglane või ülekoormatud. Võid oodata (kuni 5 min), katkestada või jätkata ilma tehisaruta.' : 'Failide lugemine võtab kaua (suured failid?). Võid oodata kuni 5 min või katkestada.');
        $('im_btns').innerHTML = (body.ai ? '<button type="button" id="im_noai">Jätka ilma tehisaruta</button>' : '') + '<button type="button" class="dang" id="im_abort">Katkesta</button>';
        if ($('im_noai')) $('im_noai').onclick = () => { aborted = 'noai'; ctl.abort(); };
        $('im_abort').onclick = () => { aborted = 'user'; ctl.abort(); };
      }
      if (sec >= 300) { aborted = 'timeout'; ctl.abort(); }
    }, 1000);
    const fail = (msg, retry) => {
      clearInterval(tick); const pr = $('im_prog'); if (!pr) return; pr.classList.remove('slow'); pr.classList.add('fail');
      ph(msg.t, msg.s); $('im_btns').innerHTML = retry ? '<button type="button" class="pri" id="im_retry">Proovi uuesti</button>' + (body.ai ? '<button type="button" id="im_retry2">Proovi ilma tehisaruta</button>' : '') : '';
      if ($('im_retry')) $('im_retry').onclick = () => runParse(body);
      if ($('im_retry2')) $('im_retry2').onclick = () => runParse(Object.assign({}, body, { ai: false }));
    };
    try {
      setStep('ll'); ph('Kontrollin kirjas olevaid linke…', '');
      const lp = await RPELingid.beforeParse(body.text, body.ai);
      phase = 'read'; readAt = Math.round((Date.now() - t0) / 1000); setStep('read');
      ph('Loen kirja ja manuseid…', lp.lingid ? (body.ai ? 'Lingitud dokumente oodatakse kuni minut.' : 'Lingitud dokumendid laaditakse taustal.') : '');
      const result = await api('parsi', { method: 'POST', body: Object.assign({ kaugusTaustal: true }, body, lp), signal: ctl.signal });
      clearInterval(tick);
      if (!go.isConnected) return;
      IMP = Object.assign(result, { text: body.text, learned });
      setStep('done'); st.innerHTML = ''; drawImport(); $('im_review').scrollIntoView({ block: 'start' }); $('im_review').focus({ preventScroll: true });
    } catch (e) {
      if (e.message === 'login') { clearInterval(tick); return; }
      if (aborted === 'noai') { clearInterval(tick); go.disabled = false; return await runParse(Object.assign({}, body, { ai: false })); }
      if (aborted === 'user') fail({ t: 'Analüüs katkestatud.', s: 'Server võib seda veel lõpuni teha – tulemus ilmub analüüsi logisse (Seaded → Logid).' }, true);
      else if (aborted === 'timeout') fail({ t: 'Vastust ei tulnud 5 minuti jooksul.', s: 'Proovi uuesti või ilma tehisaruta. Kui kordub, vaata Seaded → Logid → Serveri logi.' }, true);
      else fail({ t: 'Analüüs ebaõnnestus: ' + e.message, s: e.status === 413 ? 'Failid on liiga suured.' : (e.message === 'Failed to fetch' ? 'Ühendus serveriga katkes – kontrolli võrku või kas NAS töötab.' : '') }, true);
    } finally { go.disabled = false; }
  }
}
function drawImport() {
  const G = IMP.groups;
  // Reeglid ja tehisaru erinevad (g.vastuolud): mõlemad väärtused kiirvalikuna, vaikimisi tehisaru oma
  const fmtV = (k, v) => v === null || v === undefined || v === '' ? 'puudub' : ['ku', 'sulg'].includes(k) ? `${String(v).replace('.', ',')} kuud` : k === 'ymbersoit_km' ? `${String(v).replace('.', ',')} km` : k === 'dl' ? fmtDate(String(v)) : String(v);
  const chips = (i, k) => {
    const c = G[i].vastuolud && G[i].vastuolud[k]; if (!c) return '';
    const cur = String(G[i][k] ?? '');
    return `<div class="chips" style="margin-top:6px" role="group" aria-label="Reeglid ja tehisaru erinevad"><button type="button" data-pick="${i}" data-pk="${esc(k)}" data-pv="r"${String(c.reeglid ?? '') === cur ? ' class="on"' : ''}>Reeglid: ${esc(fmtV(k, c.reeglid))}</button>${c.tehisaru === null || c.tehisaru === undefined ? '' : `<button type="button" data-pick="${i}" data-pk="${esc(k)}" data-pv="a"${String(c.tehisaru) === cur ? ' class="on"' : ''}>Tehisaru: ${esc(fmtV(k, c.tehisaru))}</button>`}</div>${c.pohjus ? `<small class="hint" style="display:block;margin-top:2px">Tehisaru: ${esc(c.pohjus)}</small>` : ''}`;
  };
  const cf = (i, k) => !!(G[i].vastuolud && G[i].vastuolud[k]);
  const field = (i, k, lab, type = 'text') => `<label${cf(i, k) ? ' class="cfl"' : ''}>${lab}${cf(i, k) ? ' <span class="cflag" title="Reeglid ja tehisaru lugesid erinevalt – vali allpool">erineb</span>' : ''}<input data-g="${i}" data-k="${k}" ${type === 'date' ? RPEUI.dAttr(G[i][k]) : `type="${type}" value="${esc(G[i][k] ?? '')}"`}></label>`;
  // Vastuolud välja kaupa kaardi all (lahtrite sees nihutaks ruudustiku joondust)
  const LAB = { rh: 'Hanke nr', nm: 'Objekt', kl: 'Klient', ki: 'Kontaktisik', email: 'E-post', tl: 'Tellija', dl: 'Pakkumise tähtaeg', ku: 'Ehituse kestus', sulg: 'Sulgemine', la: 'Lahendus', ymbersoit_km: 'Ümbersõidu pikkus', algus: 'Tööde algus' };
  const conflicts = i => { const V = G[i].vastuolud || {}; const ks = Object.keys(V); return ks.length ? `<div class="note cfbox"><b>Reeglid ja tehisaru erinevad – vali õige:</b>${ks.map(k => `<div class="cfrow"><span class="cfk">${esc(LAB[k] || k)}</span>${chips(i, k)}</div>`).join('')}</div>` : ''; };
  const nConf = G.reduce((n, g) => n + Object.keys(g.vastuolud || {}).length, 0);
  $('im_res').innerHTML = `<h2 class="reshead" id="im_review" tabindex="-1"><span class="stepn">3</span>Kontrolli andmeid ja loo mustand</h2>
  <p class="hint">Leitud ${G.length === 1 ? '1 päring' : G.length + ' päringut'}. Paranda vajadusel andmeid ja vali, millisest päringust teed pakkumise.</p>
  <p class="hint">${IMP.ai && IMP.ai.kasutatud ? (IMP.ai.ok ? 'Analüüsis tehisaru ja reeglid.' : `<span style="color:var(--red)">Tehisaru analüüs ebaõnnestus. ${esc(IMP.ai.viga)}</span> Tulemus põhineb reeglitel.`) : 'Tulemus põhineb reeglitel.'} <a href="#/logi/${esc(IMP.logId)}">Vaata analüüsi logi</a></p>
  ${IMP.ai && IMP.ai.kasutatud && (IMP.ai.failid || []).some(f => f.kuidas === 'ei saadetud' || f.pohjus) ? `<ul class="note warnn">${IMP.ai.failid.filter(f => f.kuidas === 'ei saadetud' || f.pohjus).map(f => `<li>${esc(f.nimi)}: ${f.kuidas === 'ei saadetud' ? 'tehisarule ei saadetud' : 'saadeti ' + esc(f.kuidas)} – ${esc(f.pohjus)}</li>`).join('')}</ul>` : ''}
  ${IMP.ylevaade ? `<div class="note" style="margin:10px 0 14px"><b>Kiri küsib hanke ülevaadet</b> (kohustused, tähtsamad asjad, masinad) – mitte hinnapakkumist.<div class="row" style="margin-top:8px;gap:8px"><button type="button" class="pri" id="im_hg">Tee hanke ülevaade</button></div></div>` : ''}
  ${RPELingid.resultHtml(IMP)}
  ${nConf ? `<p class="note" style="margin-bottom:14px">Reeglid ja tehisaru lugesid ${nConf === 1 ? 'ühe välja' : nConf + ' välja'} erinevalt – vali õige väärtus (vaikimisi on valitud tehisaru oma).</p>` : ''}
  ${G.map((g, i) => `<div class="card grp"><label class="ck grpck"><input type="checkbox" data-gon="${i}" checked><b>Kaasa see päring${g.rh ? ' – RH ' + esc(g.rh) : ''}</b></label>
    ${(g.found || []).filter(f => /^Ei leidnud|kaalu/.test(f)).length ? `<ul class="note warnn">${g.found.filter(f => /^Ei leidnud|kaalu/.test(f)).map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <label>Objekt<input data-g="${i}" data-k="nm" value="${esc(g.nm)}"></label>
    <div class="g" style="margin-top:12px">${field(i, 'rh', 'Hanke nr')}${field(i, 'kl', 'Klient')}${field(i, 'ki', 'Kontaktisik')}${field(i, 'email', 'E-post', 'email')}${field(i, 'tl', 'Tellija')}${field(i, 'dl', 'Pakkumise tähtaeg', 'date')}</div>
    ${g.rhr?.tahtaeg ? `<p class="hint">Riigihanke tähtaeg registris ${esc(procurementDeadline(g.rhr.tahtaeg))}</p>` : ''}
    <div class="g g-num" style="margin-top:12px"><label class="span2m">Lahendus<select data-g="${i}" data-k="la">${LA.map(v => `<option${g.la === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>${field(i, 'ku', 'Ehituse kestus, kuud', 'number')}${field(i, 'sulg', 'Sulgemine, kuud', 'number')}${field(i, 'ymbersoit_km', 'Ümbersõidu pikkus, km', 'number')}${field(i, 'kaugus', 'Kaugus baasist (üks suund), km', 'number')}</div>
    ${conflicts(i)}
    ${g.ai && g.ai.kokkuvote ? `<p class="note" style="margin-top:10px">${esc(g.ai.kokkuvote)}</p>` : ''}
    <label style="margin-top:12px">Küsimused kliendile (muudetav)<textarea data-g="${i}" data-k="kysimused_t" rows="${Math.min(10, 2 + (g.kysimused || []).length)}">${esc((g.kysimused || []).join('\n'))}</textarea></label>
    ${g.sentences.length ? `<details style="margin-top:8px"><summary>Olulised laused kirjast (${g.sentences.length})</summary><ul>${g.sentences.map(s => `<li>${esc(s)}</li>`).join('')}</ul></details>` : ''}</div>`).join('')}
  ${IMP.files.length ? `<div class="card"><h2>Manused</h2><p class="hint">Vali, millise pakkumise juurde iga fail kuulub. Ava failide ülevaade, et näha loetud andmeid ja lugemata faile.</p>${documentReviewUI(RC.documentReview(IMP.files))}<div class="scroll"><table class="stack"><thead><tr><th>Fail</th><th>Mida leidsin</th><th>Pakkumine</th></tr></thead><tbody>${IMP.files.map((f, j) => `<tr><td>${esc(f.name)}</td><td>${f.kind === 'kululoend' ? `Kululoend „${esc(f.kl.title)}“: ${f.kl.rows.length} kollast rida (${f.kl.rows.map(r => esc(r.art)).join(', ')})` : esc(f.note || '')}${(() => { const a = IMP.ai && IMP.ai.kasutatud && (IMP.ai.failid || []).find(x => x.nimi === f.name); return a ? `<br><small class="hint">Tehisarule: ${esc(a.kuidas)}${a.pohjus ? ' – ' + esc(a.pohjus) : ''}</small>` : ''; })()}</td>
    <td><select aria-label="Pakkumine failile ${esc(f.name)}" data-fj="${j}" style="min-width:150px">${G.map((g, i) => `<option value="${i}"${f.guess === i ? ' selected' : ''}>${esc(g.rh ? 'RH ' + g.rh : 'Päring ' + (i + 1))}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div></div>` : ''}
  ${fbPanel('im')}
  <div class="card makebar"><span class="hint" id="im_cnt" style="margin:0"></span><span class="sp"></span><button type="button" class="link2" id="im_fb" title="Salvesta kiri ja parandatud väljad testjuhtumiks">See päring loeti valesti</button><button class="pri" id="im_make">Loo mustand</button></div>`;
  let creating = false;
  const isSelected = (g, i) => !g.made && document.querySelector(`[data-gon="${i}"]`).checked;
  const cnt = () => {
    const n = G.filter(isSelected).length;
    $('im_make').textContent = n > 1 ? `Loo ${n} mustandit` : 'Loo mustand ja ava kontroll';
    $('im_make').disabled = creating || !n;
    $('im_cnt').textContent = n ? 'Mustandit saad pärast loomist täiendada.' : 'Vali vähemalt üks päring.';
  };
  cnt();
  labelCells();
  const syncChips = (i, k) => document.querySelectorAll(`[data-pick="${i}"][data-pk="${k}"]`).forEach(b => { const c = G[i].vastuolud[k]; b.classList.toggle('on', String((b.dataset.pv === 'r' ? c.reeglid : c.tehisaru) ?? '') === String(G[i][k] ?? '')); });
  $('im_res').oninput = e => { const d = e.target.dataset; if (d.g !== undefined && d.k === 'kysimused_t') { G[d.g].kysimused = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); return; } if (d.g !== undefined) { G[d.g][d.k] = e.target.type === 'number' ? num(e.target.value) : RPEUI.val(e.target); if (G[d.g].vastuolud && G[d.g].vastuolud[d.k]) syncChips(d.g, d.k); } if (d.fj !== undefined) IMP.files[d.fj].guess = +e.target.value; };
  $('im_res').onclick = e => {
    if (e.target.id === 'im_hg') { HANGE_AUTO = true; HANGE_PREFILL = IMP.text || IMP.ylevaade.link; HANGE_FILES = $('im_files') ? [...$('im_files').files] : null; location.hash = '#/hange'; return; }
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pick !== undefined) {
      const i = +b.dataset.pick, k = b.dataset.pk, c = G[i].vastuolud[k]; const v = b.dataset.pv === 'r' ? c.reeglid : c.tehisaru;
      G[i][k] = v; const el = document.querySelector(`[data-g="${i}"][data-k="${k}"]`); if (el) el.value = v ?? ''; syncChips(i, k);
    } else if (b.id === 'im_fb') { const pn = $('fbp_im'); pn.hidden = !pn.hidden; if (!pn.hidden) pn.querySelector('textarea').focus(); }
    else if (b.id === 'fbSave_im') fbSave('im');
  };
  $('im_res').onchange = e => { if (e.target.tagName === 'SELECT') $('im_res').oninput(e); if (e.target.dataset.gon !== undefined) { e.target.closest('.card').classList.toggle('import-excluded', !e.target.checked); cnt(); } };
  $('im_make').onclick = async () => {
    if ($('im_make').disabled) return;
    const include = G.map(isSelected);
    const made = [];
    creating = true;
    cnt();
    IMP.learned = await IMP.learned;
    try {
      for (let i = 0; i < G.length; i++) {
        if (!include[i]) continue;
        const body = withClient(buildOffer(G[i], IMP.files.filter(f => f.guess === i), IMP.text), G[i]);
        const links = RPELingid.forOffer(IMP);
        if (links) body.lingid = Object.assign({}, links, { asukoht: G[i].asukoht || null, rhr: G[i].rhr || null });
        const o = await api('pakkumised', { method: 'POST', body });
        G[i].made = o.id;
        made.push(o);
        const box = document.querySelector(`[data-gon="${i}"]`);
        if (box) {
          const label = box.closest('label');
          label.textContent = 'Mustand loodud. ';
          const link = document.createElement('a');
          link.href = '#/p/' + o.id;
          link.textContent = 'Ava mustand ' + o.nr;
          label.appendChild(link);
        }
      }
    } catch (e) { creating = false; if ($('im_make')) cnt(); if (e.message !== 'login') toast('Pakkumise loomine ebaõnnestus: ' + e.message + (made.length ? ` (${made.length} on juba loodud)` : '')); return; }
    if (!made.length) { toast('Vali vähemalt üks päring.'); return; }
    IMP = null;
    toast(made.length === 1 ? 'Pakkumise mustand loodud.' : `Loodud ${made.length} mustandit.`);
    location.hash = made.length === 1 ? '#/p/' + made[0].id + '/kiri' : '#/';
  };
  w1Import(G);
  RPELingid.resultInit(IMP, () => $('im_go').click());
}

// ---------- kaugus baasist ----------
const fmtKm = n => String(Math.round(num(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
async function geoLookup(g) {
  const qs = new URLSearchParams(g.lat !== undefined && g.lon !== undefined
    ? { lat: g.lat, lon: g.lon, koht: g.allikas || 'Kaardilink', hinnang: g.hinnang ? '1' : '0' }
    : { nm: g.nm || '', aadress: g.aadress || '', teekm: g.teekm || '' });
  try { return await api('kaugus?' + qs); } catch (e) { if (e.message === 'login') throw e; return { viga: e.message }; }
}
function geoHtml(r) {
  if (!r) return '';
  const map = r.kaart ? ` · <a href="${esc(r.kaart)}" target="_blank" rel="noopener noreferrer">Vaata asukohta ↗</a>` : '';
  if (r.viga) return `<span class="geo bad">${r.koht ? esc(r.koht) + ' · ' : ''}${esc(r.viga)}. Sisesta kaugus käsitsi.${map}</span>`;
  return `<span class="geo${r.hinnang ? ' bad' : ''}">${r.hinnang ? 'Ligikaudne asukoht või kaugus' : 'Sõit ühes suunas'} · ${fmtKm(r.km)} km (${esc(r.kuidas)})${map}</span>`;
}
// Analüüsi järel: iga päringu kaugus ja kliendi andmed taustal (analüüsi ega pakkumise loomist ei oota)
async function w1Import(G) {
  for (let i = 0; i < G.length; i++) {
    const g = G[i];
    // klient andmebaasist: ainult puuduvad väljad
    if (g.kl) api('kliendid/leia?nimi=' + encodeURIComponent(g.kl)).then(r => {
      const c = r.klient; if (!c || IMP === null || IMP.groups !== G) return;
      const got = [];
      for (const [k, lab] of [['ki', 'kontaktisik'], ['email', 'e-post']]) if (!g[k] && c[k]) { g[k] = c[k]; const el = document.querySelector(`[data-g="${i}"][data-k="${k}"]`); if (el) el.value = c[k]; got.push(lab); }
      if (!g.tel && c.tel) { g.tel = c.tel; got.push('telefon'); }
      if (!g.regkood && c.regkood) { g.regkood = c.regkood; got.push('registrikood'); }
      const kl = document.querySelector(`[data-g="${i}"][data-k="kl"]`);
      if (kl && !kl.parentNode.querySelector('.clhint')) kl.insertAdjacentHTML('afterend', `<span class="geo clhint">Kliendibaasis: <a href="#/kliendid/${esc(c.id)}">${esc(c.nimi)}</a>${got.length ? ' – täideti ' + esc(got.join(', ')) : ''}</span>`);
    }).catch(() => {});
    const inp = document.querySelector(`[data-g="${i}"][data-k="kaugus"]`);
    if (!inp) continue;
    const box = document.createElement('p'); box.className = 'geo geoline'; box.textContent = 'Otsin objekti asukohta…'; inp.closest('.g').after(box);
    const nm = g.nm;
    const pt = g.asukoht?.hinnang ? null : g.asukoht;
    const r = g.kaugus_info || await geoLookup(pt || { nm, aadress: g.aadress, teekm: g.km });
    if (!box.isConnected || IMP?.groups !== G) return;
    if (g.nm !== nm) { box.textContent = 'Objekti nimi muutus. Kontrolli kaugust pakkumise andmetes.'; continue; }
    box.innerHTML = geoHtml(r) + (r.km > 0 && !g.kaugus ? ` · <button type="button" class="link2">${r.hinnang ? 'Kasuta hinnangut' : 'Kasuta pakkumises'}</button>` : '');
    const button = box.querySelector('button');
    if (button) button.onclick = () => {
      if (g.nm !== nm) { box.textContent = 'Objekti nimi muutus. Kontrolli kaugust pakkumise andmetes.'; return; }
      g.kaugus = r.km;
      inp.value = r.km;
      button.remove();
    };
  }
}
const withClient = (o, g) => { if (g.tel && !o.tel) o.tel = g.tel; if (g.regkood && !o.regkood) o.regkood = g.regkood; return o; };

// ---------- saatmise hetke hinnakiri ja versioonid ----------
const SNAP_ST = ['saadetud', 'voidetud', 'kaotatud'];
const snapActive = () => !!(C && C.snap && Array.isArray(C.snap.hinnad) && SNAP_ST.includes(C.staatus) && !C.snapLive);
const fmtTime = s => s ? fmtDate(s) + ' ' + new Date(s).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }) : '';
function snapPrices() {
  if (snapActive()) { if (!PRICES_LIVE) PRICES_LIVE = PRICES; PRICES = C.snap.hinnad; }
  else if (PRICES_LIVE) { PRICES = PRICES_LIVE; PRICES_LIVE = null; }
}
function snapUI() {
  if (!C || !$('t_rent')) return; // redaktor pole avatud
  snapPrices(); rentUI(); lisaUI(); varUI(); out(); snapBanner();
}
function snapBanner() {
  const el = $('ed_snap'); if (!el) return;
  if (!C.snap || !SNAP_ST.includes(C.staatus)) { el.innerHTML = C.snap ? `<p class="hint snapn">Saadetud ${esc(fmtTime(C.snap.aeg))}. Mustandina arvutatakse praeguse hinnakirjaga; uuesti saatmisel salvestatakse uus versioon.</p>` : ''; return; }
  const live = PRICES_LIVE || PRICES, snapT = RC.calc(C, C.snap.hinnad).tot, liveT = RC.calc(C, live).tot, diff = Math.round((liveT - snapT) * 100) / 100;
  el.innerHTML = snapActive()
    ? `<div class="note snapn"><span><b>Hinnad: saatmise hetke hinnakiri</b> (${esc(fmtTime(C.snap.aeg))}). Hinnakirja hilisemad muudatused seda pakkumist ei muuda.${diff ? ` Praeguse hinnakirjaga oleks kokku ${eur(liveT)} (${diff > 0 ? '+' : ''}${eur(diff)}).` : ' Praegune hinnakiri annab sama summa.'}</span><button type="button" id="snapLive">Arvuta praeguse hinnakirjaga</button></div>`
    : `<div class="note snapn warnn"><span><b>Arvutatud praeguse hinnakirjaga</b> – saatmise hetke hindadega (${esc(fmtTime(C.snap.aeg))}) oli kokku ${eur(snapT)}.</span><button type="button" id="snapBack">Kasuta saatmise hetke hindu</button></div>`;
  const sw = async live => {
    // praegune hinnakiri serverist (võis pärast lehe avamist muutuda)
    if (live) { try { const fresh = await api('hinnakiri'); if (PRICES_LIVE) PRICES_LIVE = fresh; else PRICES = fresh; } catch (e) { if (e.message === 'login') return; } }
    C.snapLive = live; snapUI(); scheduleSave(); toast(live ? 'Arvutatud praeguse hinnakirjaga.' : 'Kasutan saatmise hetke hindu.'); };
  if ($('snapLive')) $('snapLive').onclick = () => sw(true);
  if ($('snapBack')) $('snapBack').onclick = () => sw(false);
}
function snapAfterSave(o) {
  if (!C || !o || o.id !== C.id) return;
  if (o.snap && (!C.snap || o.snap.ts !== C.snap.ts)) {
    C.snap = o.snap; C.snapLive = false; snapUI(); loadVersions();
    toast('Pakkumine on saadetud – salvestati versioon (hinnad, summad ja kaaskiri).');
  }
}
async function loadVersions() {
  const el = $('ed_ver'); if (!el || !C) return;
  const id = C.id;
  let list = []; try { list = await api('pakkumised/' + id + '/versioonid'); } catch (e) { if (e.message === 'login') return; }
  if (!C || C.id !== id || !$('ed_ver')) return;
  el.innerHTML = `<h3 class="acth">Versioonid</h3>${list.length ? `<ul class="vlist">${list.map(v => `<li><div><b>${esc(fmtTime(v.aeg))}</b><small>${esc(v.pohjus || '')}${v.kasutaja ? ' · ' + esc(v.kasutaja) : ''} · ${eur(num(v.kokku))}</small></div><span class="vbtn"><button type="button" class="sm2" data-vview="${esc(v.ts)}">Vaata</button><button type="button" class="sm2" data-vrest="${esc(v.ts)}">Taasta</button></span></li>`).join('')}</ul>` : '<p class="hint" style="margin:0">Versioon (hinnad, summad ja kaaskiri) salvestatakse automaatselt, kui staatuseks saab „Saadetud“.</p>'}
    <button type="button" id="vsave" class="sm2" style="margin-top:8px">Salvesta versioon praegu</button>`;
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'vsave') { await saveNow(); await api('pakkumised/' + id + '/versioonid', { method: 'POST', body: { pohjus: 'käsitsi salvestatud' } }); toast('Versioon salvestatud.'); loadVersions(); return; }
    if (b.dataset.vview) return versionDialog(id, b.dataset.vview);
    if (b.dataset.vrest) {
      if (!b.dataset.ok) { b.dataset.ok = 1; b.classList.add('armed'); b.textContent = 'Kinnita'; setTimeout(() => { if (b.isConnected) { delete b.dataset.ok; b.classList.remove('armed'); b.textContent = 'Taasta'; } }, 4000); return; }
      clearTimeout(saveT); saveT = null;
      await api(`pakkumised/${id}/versioonid/${b.dataset.vrest}/taasta`, { method: 'POST' });
      toast('Versioon taastatud (eelmine seis salvestati samuti versiooniks).'); editView(id);
    }
  };
}
async function versionDialog(id, ts) {
  const v = await api(`pakkumised/${id}/versioonid/${ts}`);
  let d = $('vdlg'); if (!d) { d = document.createElement('dialog'); d.id = 'vdlg'; d.className = 'dlg dlg-wide'; document.body.appendChild(d); }
  const s = v.summad || {};
  d.innerHTML = `<form method="dialog"><div class="dhead"><div><h2 style="margin:0">${esc(v.nr || '')} – versioon ${esc(fmtTime(v.aeg))}</h2><div class="hint" style="margin:0">${esc(v.pohjus || '')}${v.kasutaja ? ' · ' + esc(v.kasutaja) : ''} · staatus ${esc(STAT[v.staatus] || v.staatus || '')}</div></div><button type="button" class="dclose" aria-label="Sulge">✕</button></div>
    <div class="dbody"><div class="kpis vkpis"><div class="kpi"><small>Kokku km-ta</small><b>${eur(num(s.kokku))}</b><span>km-ga ${eur(num(s.kokku_km))}</span></div><div class="kpi"><small>Rida 70901</small><b>${eur(num(s.rida70901))}</b><span>pikendus ${eur(num(s.pikendus_kuus))}/kuu</span></div></div>
    <div class="paper vpaper">${v.kiri_html || ''}</div>
    <details style="margin-top:12px"><summary>Kasutatud hinnakiri (${(v.hinnakiri || []).length} rida)</summary><table class="dense"><tbody>${(v.hinnakiri || []).map(p => `<tr><td>${esc(p.nm)}</td><td>${esc(KIND[p.k] || p.k)}</td><td class="n">${eur(num(p.p))}</td></tr>`).join('')}</tbody></table></details></div>
    <div class="dfoot"><span class="sp"></span><button type="button" class="dclose2">Sulge</button></div></form>`;
  d.querySelector('.dclose').onclick = () => d.close(); d.querySelector('.dclose2').onclick = () => d.close();
  d.onclick = e => { if (e.target === d) d.close(); };
  d.showModal();
}
// Redaktori lisad: hinnakirja teade, versioonid, kaugus kaardilt, kliendi andmed
function w1Editor() {
  snapBanner(); loadVersions();
  RPELingid.editorCard(extCtx(), () => C, () => scheduleSave()).catch(() => {}); // kirja linkidest laaditud dokumendid
  // saadetud pakkumine: võrdluseks värske hinnakiri (võis pärast lehe avamist muutuda)
  if (C.snap) { const id = C.id; api('hinnakiri').then(fresh => { if (!C || C.id !== id || !$('ed_snap')) return; if (PRICES_LIVE) PRICES_LIVE = fresh; else { PRICES = fresh; rentUI(); lisaUI(); varUI(); out(); } snapBanner(); }).catch(() => {}); }
  // kaugus
  const kmI = app.querySelector('[data-f="km"]');
  if (kmI) {
    kmI.closest('.g').insertAdjacentHTML('afterend', '<p class="geo geoline" id="ed_geo">Kaugus baasist: <button type="button" class="link2" id="geo_go">arvuta kaardilt</button></p>');
    const run = async () => {
      const { id, nm } = C; $('ed_geo').textContent = 'Otsin objekti asukohta…';
      const sourcePoint = C.asukoht || C.lingid?.asukoht;
      const pt = sourcePoint && !sourcePoint.hinnang && !['vaate kese', 'lehe kaart'].includes(sourcePoint.kuidas) ? sourcePoint : null;
      const r = await geoLookup(pt || { nm, aadress: C.aadress || '' });
      if (!C || C.id !== id || !$('ed_geo')) return;
      const same = C.nm === nm;
      $('ed_geo').innerHTML = (same ? geoHtml(r) : 'Objekti nimi muutus.') + (same && r.km > 0 ? ` · <button type="button" class="link2" id="geo_apply">${r.hinnang ? 'Kasuta hinnangut' : 'Kasuta pakkumises'}</button>` : '') + ' · <button type="button" class="link2" id="geo_go">Arvuta uuesti</button>';
      $('geo_go').onclick = run;
      if ($('geo_apply')) $('geo_apply').onclick = () => {
        if (C.nm !== nm) return run();
        C.km = r.km;
        kmI.value = r.km;
        $('geo_apply').remove();
        out(); scheduleSave();
      };
    };
    $('geo_go').onclick = run;
    if (!num(C.km) && C.staatus === 'mustand' && String(C.nm || '').trim()) run();
  }
  // klient
  const klI = app.querySelector('[data-f="kl"]');
  if (klI) {
    klI.closest('.g').insertAdjacentHTML('afterend', '<p class="hint clinfo" id="ed_cl"></p>');
    const fill = async (doFill) => {
      const nm = String(C.kl || '').trim(); const el = $('ed_cl'); if (!el) return;
      if (!nm) { el.innerHTML = ''; return; }
      let c = null; try { c = (await api('kliendid/leia?nimi=' + encodeURIComponent(nm))).klient; } catch (e) { return; }
      if (!$('ed_cl') || String(C.kl || '').trim() !== nm) return;
      if (!c) { el.innerHTML = 'Uus klient – lisatakse kliendibaasi pakkumise salvestamisel.'; return; }
      const got = [];
      if (doFill) {
        for (const [k, lab] of [['ki', 'kontaktisik'], ['email', 'e-post']]) if (!C[k] && c[k]) { C[k] = c[k]; const i = app.querySelector(`[data-f="${k}"]`); if (i) i.value = c[k]; got.push(lab); }
        if (!C.tel && c.tel) { C.tel = c.tel; got.push('telefon'); }
        if (!C.regkood && c.regkood) { C.regkood = c.regkood; got.push('registrikood'); }
        if (got.length) { out(); scheduleSave(); }
      }
      el.innerHTML = `Kliendibaasis: <a href="#/kliendid/${esc(c.id)}">${esc(c.nimi)}</a>${C.tel || c.tel ? ' · tel ' + esc(C.tel || c.tel) : ''}${C.regkood || c.regkood ? ' · reg. kood ' + esc(C.regkood || c.regkood) : ''}${got.length ? ' – täideti ' + esc(got.join(', ')) : ''}`;
    };
    klI.addEventListener('change', () => fill(true));
    fill(C.staatus === 'mustand');
  }
}

// ---------- kliendid ----------
async function clientsView(openId) {
  if (saveT) await saveNow();
  const d = await api('kliendid');
  const K = d.kliendid; const byId = id => K.find(c => c.id === id);
  const dups = (d.duplikaadid || []).map(([a, b]) => [byId(a), byId(b)]).filter(x => x[0] && x[1]);
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Kliendid</h1></div>
    ${dups.length ? `<div class="card"><h2>Võimalikud duplikaadid (${dups.length})</h2><p class="hint">Sama klient eri nimega? Ühendamisel jääb teine nimi aliaseks – ka vanad pakkumised lähevad selle kliendi alla.</p><ul class="duplist">${dups.map(([a, b]) => `<li><span><b>${esc(a.nimi)}</b> (${a.pakkumisi}) ja <b>${esc(b.nimi)}</b> (${b.pakkumisi})</span><button type="button" data-merge="${esc(b.id)}" data-into="${esc(a.id)}">Ühenda → ${esc(a.nimi)}</button><button type="button" data-merge="${esc(a.id)}" data-into="${esc(b.id)}">Ühenda → ${esc(b.nimi)}</button></li>`).join('')}</ul></div>` : ''}
    <div class="card"><div class="filter-toolbar"><label>Otsi kliente<input id="cl_q" type="search" placeholder="Nimi, kontakt, e-post või registrikood"></label><p class="hint" id="cl_n" role="status"></p></div>
    <div class="scroll"><table class="list stack lgen cltb"><thead><tr><th>Klient</th><th>Kontakt</th><th>Reg. kood</th><th class="n">Pakkumisi</th><th class="n">Võidetud / kaotatud</th><th class="n">Võiduprotsent</th><th>Viimane pakkumine</th></tr></thead><tbody id="cl_t"></tbody></table></div>
    </div></div><dialog id="cldlg" class="dlg"></dialog>`;
  const draw = () => {
    const q = $('cl_q').value.trim().toLocaleLowerCase('et');
    const rows = K.filter(c => !q || [c.nimi, ...(c.aliased || []), c.ki, c.email, c.tel, c.regkood, ...(c.kontaktid || []).flatMap(k => [k.ki, k.email])].join(' ').toLowerCase().includes(q));
    $('cl_t').innerHTML = rows.map(c => `<tr data-id="${esc(c.id)}"><td class="obj"><a class="rowlink" href="#/kliendid/${esc(c.id)}">${esc(c.nimi)}</a>${(c.aliased || []).length ? `<small>ka: ${esc(c.aliased.join(', '))}</small>` : ''}</td>
      <td>${esc(c.ki || '')}${c.email ? `<br><a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${c.tel ? `<br><span class="mut">${esc(c.tel)}</span>` : ''}</td><td>${esc(c.regkood || '')}</td>
      <td class="n">${c.pakkumisi}</td><td class="n">${c.voidetud} / ${c.kaotatud}</td><td class="n">${c.voiduprotsent === null ? '<span class="mut">–</span>' : c.voiduprotsent + '%'}</td>
      <td>${c.viimane ? `<a href="#/p/${esc(c.viimane.id)}">${esc(c.viimane.nr || '')}</a> <span class="mut">${esc(fmtDate(c.viimane.aeg))}</span> <span class="badge b-${esc(c.viimane.staatus)}">${esc(STAT[c.viimane.staatus] || '')}</span>` : ''}</td></tr>`).join('') || `<tr><td colspan="7" class="empty">${K.length ? 'Otsingule vastavaid kliente pole.' : 'Kliente veel pole – need tekivad pakkumistest.'}</td></tr>`;
    $('cl_n').textContent = `${rows.length} klienti${q ? ' / ' + K.length : ''}`;
    labelCells();
  };
  draw();
  $('cl_q').oninput = draw;
  $('cl_t').onclick = e => { if (e.target.closest('a')) return; const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/kliendid/' + tr.dataset.id; };
  app.querySelectorAll('[data-merge]').forEach(b => { b.onclick = async () => { await api('kliendid/' + b.dataset.merge + '/yhenda', { method: 'POST', body: { into: b.dataset.into } }); toast('Kliendid ühendatud.'); clientsView(); }; });
  if (openId && byId(openId)) clientDialog(byId(openId), K);
}
function clientDialog(c, K) {
  const d = $('cldlg');
  d.innerHTML = `<form method="dialog" id="clf"><div class="dhead"><div><h2 style="margin:0">${esc(c.nimi)}</h2><div class="hint" style="margin:0">${c.pakkumisi} pakkumist · võidetud ${c.voidetud}, kaotatud ${c.kaotatud}${c.voiduprotsent === null ? '' : ' · võiduprotsent ' + c.voiduprotsent + '%'}${c.summa_voidetud ? ' · võidetud ' + eur(c.summa_voidetud) : ''}</div></div><button type="button" class="dclose" aria-label="Sulge" title="Sulge (Esc)">✕</button></div>
    <div class="dbody">
      <div class="g2"><label>Nimi<input name="nimi" required value="${esc(c.nimi)}"></label><label>Registrikood<input name="regkood" inputmode="numeric" pattern="\\d{8}" value="${esc(c.regkood || '')}" placeholder="8 numbrit"></label>
      <label>Kontaktisik<input name="ki" value="${esc(c.ki || '')}" autocomplete="off"></label><label>Telefon<input name="tel" type="tel" value="${esc(c.tel || '')}" autocomplete="off"></label>
      <label class="span2">E-post<input name="email" type="email" value="${esc(c.email || '')}" autocomplete="off"></label></div>
      <label>Märkus<textarea name="markus" rows="2">${esc(c.markus || '')}</textarea></label>
      ${(c.aliased || []).length ? `<p class="hint" style="margin:0">Ka nimed: ${esc(c.aliased.join(', '))}</p>` : ''}
      ${(c.kontaktid || []).length > 1 ? `<div class="dsec"><b>Kontaktid pakkumistest</b><ul class="clk">${c.kontaktid.map(k => `<li>${esc(k.ki || '')}${k.email ? ' · ' + esc(k.email) : ''}${k.tel ? ' · ' + esc(k.tel) : ''}</li>`).join('')}</ul></div>` : ''}
      <div class="dsec"><b>Ühenda teise kliendiga</b><div class="row"><select id="cl_into" style="flex:1 1 220px"><option value="">– vali klient, kellega ühendada –</option>${K.filter(x => x.id !== c.id).map(x => `<option value="${esc(x.id)}">${esc(x.nimi)} (${x.pakkumisi})</option>`).join('')}</select><button type="button" id="cl_merge">Ühenda</button></div><p class="hint" style="margin:6px 0 0">See klient liidetakse valitud kliendiga; tema nimi jääb aliaseks ja pakkumised lähevad valitud kliendi alla.</p></div>
    </div>
    <div class="dfoot">${isAdmin() && !c.pakkumisi ? '<button type="button" class="dang" id="cl_del">Kustuta</button>' : ''}<button type="button" id="cl_off">Näita pakkumisi</button><span class="sp"></span><button type="button" class="dclose2">Tühista</button><button class="pri" type="submit">Salvesta</button></div></form>`;
  const close = () => { d.close(); if (location.hash !== '#/kliendid') history.replaceState(null, '', '#/kliendid'); };
  d.querySelector('.dclose').onclick = close; d.querySelector('.dclose2').onclick = close; d.onclick = e => { if (e.target === d) close(); };
  d.onclose = () => { if (/^#\/kliendid\//.test(location.hash)) history.replaceState(null, '', '#/kliendid'); };
  $('cl_off').onclick = () => { filt.q = c.nimi; filt.st = ''; d.close(); location.hash = '#/'; };
  $('cl_merge').onclick = async () => { const into = $('cl_into').value; if (!into) { toast('Vali klient, kellega ühendada.'); return; } await api('kliendid/' + c.id + '/yhenda', { method: 'POST', body: { into } }); toast('Kliendid ühendatud.'); d.close(); clientsView(); };
  if ($('cl_del')) $('cl_del').onclick = async () => { const b = $('cl_del'); if (!b.dataset.ok) { b.dataset.ok = 1; b.classList.add('armed'); b.textContent = 'Jah, kustuta'; return; } await api('kliendid/' + c.id, { method: 'DELETE' }); toast('Klient kustutatud.'); d.close(); clientsView(); };
  $('clf').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target);
    try { await api('kliendid/' + c.id, { method: 'PUT', body: Object.fromEntries(['nimi', 'regkood', 'ki', 'email', 'tel', 'markus'].map(k => [k, String(f.get(k) || '').trim()])) }); toast('Salvestatud.'); d.close(); clientsView(); }
    catch (er) { if (er.message !== 'login') toast(er.message); }
  };
  d.showModal();
  d.querySelector('[name="nimi"]').focus(); // fookus esimesele väljale, mitte sulgemisnupule
}

// ---------- statistika ----------
let STF = null;
const KUU3 = ['jaan', 'veebr', 'märts', 'apr', 'mai', 'juuni', 'juuli', 'aug', 'sept', 'okt', 'nov', 'dets'];
const kuuLyh = k => { const [y, m] = String(k).split('-'); return (KUU3[+m - 1] || m) + ' ' + String(y).slice(2); };
const STCOL = { mustand: 'var(--stc-m)', saadetud: 'var(--stc-s)', voidetud: 'var(--stc-v)', kaotatud: 'var(--stc-k)' };
// Tulpdiagramm (SVG, virnastatud): data = [{ label, title, v: { seeria: arv } }], series = [{ k, nm, col }]
function svgBars(data, series, opt) {
  opt = opt || {};
  const H = 220, padL = 44, padB = 26, padT = 10, n = Math.max(1, data.length);
  const W = Math.max(opt.w || 560, padL + n * 18), bw = Math.min(34, (W - padL) / n * 0.62);
  const tot = d => series.reduce((s, x) => s + num(d.v[x.k]), 0);
  const max = Math.max(1, ...data.map(tot));
  const step = (() => { const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))); const s = [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= raw) || raw; return opt.int ? Math.max(1, Math.round(s)) : s; })();
  const top = Math.ceil(max / step) * step, y = v => padT + (H - padT - padB) * (1 - v / top);
  const fmt = opt.fmt || (v => String(Math.round(v)));
  let g = '';
  for (let t = 0; t <= top + 1e-9; t += step) g += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="sgrid"/><text x="${padL - 6}" y="${y(t) + 4}" class="sax" text-anchor="end">${esc(opt.axis ? opt.axis(t) : fmt(t))}</text>`;
  const cw = (W - padL) / n;
  data.forEach((d, i) => {
    const x = padL + cw * i + (cw - bw) / 2; let acc = 0;
    const segs = series.filter(s => num(d.v[s.k]) > 0);
    segs.forEach((s, j) => {
      const v = num(d.v[s.k]); const y1 = y(acc + v), y0 = y(acc); acc += v;
      const h = Math.max(0, y0 - y1 - (j < segs.length - 1 ? 2 : 0)); // 2px vahe segmentide vahel
      const rTop = j === segs.length - 1 ? Math.min(4, h / 2, bw / 2) : 0;
      g += rTop ? `<path d="M${x},${y0}V${y1 + rTop}Q${x},${y1} ${x + rTop},${y1}H${x + bw - rTop}Q${x + bw},${y1} ${x + bw},${y1 + rTop}V${y0}Z" style="fill:${s.col}"/>` : `<rect x="${x}" y="${y0 - h}" width="${bw}" height="${h}" style="fill:${s.col}"/>`;
    });
    const tip = d.title || `${d.label}: ${series.map(s => `${s.nm} ${fmt(num(d.v[s.k]))}`).join(', ')}`;
    g += `<rect x="${padL + cw * i}" y="${padT}" width="${cw}" height="${H - padT - padB}" class="shit"><title>${esc(tip)}</title></rect>`;
    // silt igale tulbale, kui ruumi on (~52 px); muidu iga k-s (täpne kuu on vihjes)
    const every = Math.max(1, Math.ceil(52 / cw), Math.ceil(n / 14));
    if (i % every === 0) g += `<text x="${x + bw / 2}" y="${H - 8}" class="sax" text-anchor="middle">${esc(d.label)}</text>`;
  });
  return `<svg class="schart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="${esc(opt.aria || '')}">${g}<line x1="${padL}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="sbase"/></svg>`;
}
// Võiduprotsendi ribad (HTML): read = [{ nimi, voidetud, kaotatud, pakkumisi, voiduprotsent }]
function rateBars(rows) {
  if (!rows.length) return '<p class="empty">Andmeid pole.</p>';
  return `<div class="hbars">${rows.map(r => `<div class="hbar" title="${esc(`${r.nimi}: võidetud ${r.voidetud}, kaotatud ${r.kaotatud}, pakkumisi kokku ${r.pakkumisi}`)}"><span class="hb-l">${esc(r.nimi)}</span><span class="hb-t"><i style="width:${r.voiduprotsent || 0}%"></i></span><span class="hb-v">${r.voiduprotsent === null ? '<span class="mut">otsuseta</span>' : r.voiduprotsent + '%'} <small>${r.voidetud}/${r.voidetud + r.kaotatud}</small></span></div>`).join('')}</div>`;
}
async function statsView() {
  if (saveT) await saveNow();
  const ym = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const now = new Date();
  const PRE = { '12': ['12 kuud', ym(new Date(now.getFullYear(), now.getMonth() - 11, 1)), ym(now)], y: ['See aasta', now.getFullYear() + '-01', ym(now)], py: ['Eelmine aasta', (now.getFullYear() - 1) + '-01', (now.getFullYear() - 1) + '-12'], all: ['Kõik', '', ''] };
  if (!STF) STF = { p: '12', from: PRE['12'][1], to: PRE['12'][2] };
  const S = await api('statistika?' + new URLSearchParams({ from: STF.from, to: STF.to }));
  const k = S.kokku;
  const series = [{ k: 'voidetud', nm: 'Võidetud', col: STCOL.voidetud }, { k: 'kaotatud', nm: 'Kaotatud', col: STCOL.kaotatud }, { k: 'saadetud', nm: 'Saadetud', col: STCOL.saadetud }, { k: 'mustand', nm: 'Mustand', col: STCOL.mustand }];
  const months = S.kuud.map(m => ({ label: kuuLyh(m.kuu), v: m, title: `${kuuNimi(m.kuu)}: ${m.kokku} pakkumist – võidetud ${m.voidetud}, kaotatud ${m.kaotatud}, saadetud ${m.saadetud}, mustand ${m.mustand}` }));
  const rentM = S.kuud.map(m => ({ label: kuuLyh(m.kuu), v: { r: m.rent_kuus || 0 }, title: m.rent_kuus ? `${kuuNimi(m.kuu)}: keskmiselt ${eur(m.rent_kuus)} rendikuu kohta (${m.rent_n} pakkumist)` : `${kuuNimi(m.kuu)}: andmeid pole` }));
  // Kuuvalik eesti keeles (type="month" näitaks brauseri keeles „January 2026“)
  const mOpts = (cur, none) => { const out = [`<option value=""${cur ? '' : ' selected'}>${none}</option>`]; for (let y = now.getFullYear(); y >= now.getFullYear() - 5; y--) for (let m = 12; m >= 1; m--) { const v = `${y}-${String(m).padStart(2, '0')}`; out.push(`<option value="${v}"${v === cur ? ' selected' : ''}>${esc(kuuNimi(v))}</option>`); } return out.join(''); };
  const legend = `<div class="slegend">${series.map(s => `<span><i style="background:${s.col}"></i>${s.nm}</span>`).join('')}</div>`;
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Statistika</h1></div>
    <section class="card stats-filter" aria-labelledby="st_filter_heading"><h2 id="st_filter_heading">Periood</h2><div class="stfilt"><div class="chips" id="st_pre" role="group" aria-label="Periood">${Object.entries(PRE).map(([key, v]) => `<button type="button" data-p="${key}" class="${STF.p === key ? 'on' : ''}" aria-pressed="${STF.p === key}">${v[0]}</button>`).join('')}</div>
      <label>Alates<select id="st_from">${mOpts(STF.from, 'algusest')}</select></label><label>Kuni<select id="st_to">${mOpts(STF.to, 'praeguseni')}</select></label>
      <span class="hint" style="margin:0">Pakkumise kuupäeva järgi${S.vahemik.from ? ` · ${esc(kuuNimi(S.vahemik.from))} – ${esc(kuuNimi(S.vahemik.to))}` : ''}</span></div></section>
    <div class="kpis">
      <div class="kpi"><small>Pakkumisi</small><b>${k.pakkumisi}</b><span>${k.saadetud} ootel · ${k.mustand} mustandit</span></div>
      <div class="kpi good"><small>Võiduprotsent</small><b>${k.voiduprotsent === null ? '–' : k.voiduprotsent + '%'}</b><span>${k.voidetud} võidetud / ${k.voidetud + k.kaotatud} otsustatud</span></div>
      <div class="kpi good"><small>Võidetud kokku</small><b>${eur(k.summa_voidetud)}</b><span>kaotatud ${eur(k.summa_kaotatud)}</span></div>
      <div class="kpi"><small>Rida 70901 rendikuu kohta</small><b>${k.rent_kuus === null ? '–' : eur(k.rent_kuus)}</b><span>keskmine (summa / rendikuud)</span></div></div>
    ${k.pakkumisi ? `<div class="card"><h2>Pakkumised kuude kaupa</h2>${legend}<div class="scroll" id="st_c1"></div>
      <details><summary>Tabelina</summary><div class="scroll"><table class="stack dense"><thead><tr><th>Kuu</th><th class="n">Kokku</th><th class="n">Võidetud</th><th class="n">Kaotatud</th><th class="n">Saadetud</th><th class="n">Mustand</th><th class="n">Summa km-ta</th><th class="n">70901 / rendikuu</th></tr></thead><tbody>${S.kuud.map(m => `<tr><td>${esc(kuuNimi(m.kuu))}</td><td class="n">${m.kokku}</td><td class="n">${m.voidetud}</td><td class="n">${m.kaotatud}</td><td class="n">${m.saadetud}</td><td class="n">${m.mustand}</td><td class="n">${eur(m.summa)}</td><td class="n">${m.rent_kuus === null ? '' : eur(m.rent_kuus)}</td></tr>`).join('')}</tbody></table></div></details></div>
    <div class="card"><h2>Rida 70901 rendikuu kohta</h2><p class="hint">Rea 70901 summa jagatud rendikuudega (pikim rendirida, puudumisel ehituse kestus); kuu keskmine kõigist selle kuu pakkumistest.</p><div class="scroll" id="st_c2"></div></div>
    <div class="g2 stg"><div class="card"><h2>Võiduprotsent kliendi kaupa</h2><p class="hint">Võidetud / (võidetud + kaotatud). Rohkem pakkumisi enne.</p>${rateBars(S.kliendid.slice(0, 15))}${S.kliendid.length > 15 ? `<p class="hint">+ veel ${S.kliendid.length - 15} klienti – vaata <a href="#/kliendid">Kliendid</a>.</p>` : ''}</div>
    <div class="card"><h2>Võiduprotsent lahenduse kaupa</h2><p class="hint">Lahendus (la) pakkumises.</p>${rateBars(S.lahendused)}</div></div>`
    : '<div class="card"><p class="empty">Valitud perioodil pakkumisi pole.</p></div>'}</div>`;
  // SVG laius = kaardi sisu laius (siis tekst ei skaleeru suureks ega väikeseks)
  const charts = () => { const c1 = $('st_c1'), c2 = $('st_c2'); if (!c1) return; const w = Math.max(280, c1.clientWidth);
    c1.innerHTML = svgBars(months, series, { int: true, w, aria: 'Pakkumiste arv kuude kaupa staatuse järgi' });
    c2.innerHTML = svgBars(rentM, [{ k: 'r', nm: '70901 / kuu', col: 'var(--stc-r)' }], { w, fmt: v => eur(v), axis: v => Math.round(v).toLocaleString('et-EE') + ' €', aria: 'Rida 70901 rendikuu kohta' }); };
  charts();
  labelCells();
  $('st_pre').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const v = PRE[b.dataset.p]; STF = { p: b.dataset.p, from: v[1], to: v[2] }; statsView(); };
  const chg = () => { STF = { p: '', from: $('st_from').value, to: $('st_to').value }; if (STF.from && STF.to && STF.from > STF.to) { toast('Vali „Alates“ enne „Kuni“ kuupäeva.'); return; } statsView(); };
  $('st_from').onchange = chg; $('st_to').onchange = chg;
}

// ---------- port ----------
async function portCard() {
  const el = $('portc'); if (!el) return;
  let d; try { d = await api('port'); } catch (e) { el.innerHTML = '<h2>Port</h2><p class="hint">Pordi infot ei saanud.</p>'; return; }
  if (!el.isConnected) return;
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
const logTabs = cur => { const t = [['', 'Päringute analüüsid', true], ['tagasiside', 'Tagasiside', isAdmin()], ['tegevused', 'Tegevused', isAdmin()], ['server', 'Serveri logi', isAdmin()]].filter(x => x[2]); return t.length < 2 ? '' : `<div class="segtabs" role="navigation" aria-label="Logi liik">${t.map(([k, x]) => `<a href="#/logi${k ? '/' + k : ''}"${cur === k ? ' class="on" aria-current="page"' : ''}>${x}</a>`).join('')}</div>`; };
async function logView(id) {
  if (saveT) await saveNow();
  if (id === 'tegevused') return auditView();
  if (id === 'server') return serverLogView();
  if (id === 'tagasiside') return feedbackView();
  if (id) {
    const r = await api('logi/' + id);
    const st = (r.etapid || []).map(e => `<tr><td>${esc(e.etapp)}</td><td>${e.ok ? '✓' : '<b style="color:var(--red)">viga</b>'}</td><td class="n">${e.ms} ms</td><td>${esc(e.viga || '')}</td></tr>`).join('');
    const res = (r.tulemus || []).map(g => `<div class="card"><h2>${esc(g.rh ? 'RH ' + g.rh : 'Päring')}</h2>
      <table><tbody>${[['Objekt', g.nm], ['Klient', g.kl], ['Kontakt', [g.ki, g.email].filter(Boolean).join(', ')], ['Tellija', g.tl], ['Tähtaeg', fmtDate(g.dl)], ['Ehitusaeg, kuud', g.ku], ['Sulgemine, kuud', g.sulg], ['Lahendus', g.la]].map(([k, v]) => `<tr><td style="width:180px;color:var(--mut)">${k}</td><td>${v === undefined || v === null || v === '' ? '<b style="color:var(--red)">ei leitud</b>' : esc(v)}</td></tr>`).join('')}</tbody></table>
      ${(g.kysimused || []).length ? `<p><b>Küsimused:</b></p><ul>${g.kysimused.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}
      ${g.ai ? `<p><b>Tehisaru kokkuvõte:</b> ${esc(g.ai.kokkuvote)}</p>` : ''}</div>`).join('');
    const fl = ((r.sisend || {}).failid || []).map(f => `<tr><td>${esc(f.nimi)}</td><td>${esc(f.liik)}</td><td class="n">${Math.round((f.baite || 0) / 1024)} kB</td><td>${esc(f.markus)}${f.tekst ? `<details><summary>Loetud tekst</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:300px;overflow:auto">${esc(f.tekst)}</pre></details>` : ''}</td></tr>`).join('');
    app.innerHTML = `<div class="wrap"><a class="back" href="#/logi">← Päringute analüüsid</a><div class="phead"><h1>Analüüs ${esc(fmtDate(r.aeg))} <span class="h1sub">kell ${esc(new Date(r.aeg).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }))}</span></h1><button id="cpLog">Kopeeri logi (saatmiseks)</button></div>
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
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Logid</h1></div>${logTabs('')}
    <div class="card"><h2>Päringute analüüsid</h2><p class="hint">Iga „Loe päring lahti“ salvestatakse siia: mida leiti, mis jäi puudu ja kas tekkis vigu. Kui midagi tuli valesti, ava analüüs ja vajuta „Kopeeri logi“ – selle saad edasi saata.</p>
    <div class="scroll"><table class="list stack lgen"><thead><tr><th>Aeg</th><th>Päringud</th><th>Tehisaru</th><th>Vead</th></tr></thead><tbody id="lt">${list.map(l => `<tr data-id="${esc(l.id)}"><td>${esc(fmtDate(l.aeg))} ${esc(new Date(l.aeg).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }))}</td><td>${esc(l.kokkuvote)}</td><td>${l.ai ? 'jah' : ''}</td><td>${l.vead ? `<b style="color:var(--red)">${l.vead}</b>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Analüüse veel pole. Need tekivad, kui teed <b>Pakkumised → Uus päringust</b>.</td></tr>'}</tbody></table></div></div>
</div>`;
  labelCells();
  $('lt').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/logi/' + tr.dataset.id; };
}
async function auditView() {
  const A = await api('logi/tegevused?n=2000');
  const users = [...new Set(A.map(r => r.k || '(sisselogimata)'))].sort();
  const acts = [...new Set(A.map(r => r.a))].sort();
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Logid</h1></div>${logTabs('tegevused')}
    <div class="card"><div class="row" style="margin-bottom:12px"><input id="au_q" type="search" aria-label="Otsi" placeholder="Otsi (nimi, tegevus, pakkumise nr…)" style="max-width:320px">
      <select id="au_u" aria-label="Kasutaja" style="width:auto"><option value="">Kõik kasutajad</option>${users.map(u => `<option>${esc(u)}</option>`).join('')}</select>
      <select id="au_a" aria-label="Tegevus" style="width:auto"><option value="">Kõik tegevused</option>${acts.map(a => `<option>${esc(a)}</option>`).join('')}</select>
      <span class="sp"></span><span class="hint" style="margin:0" id="au_n"></span><button id="au_csv">Laadi CSV</button></div>
      <div class="scroll"><table class="stack dense"><thead><tr><th>Aeg</th><th>Kasutaja</th><th>Tegevus</th><th>Täpsemalt</th><th>IP</th></tr></thead><tbody id="au_t"></tbody></table></div>
      <div class="row tt-more"><button type="button" id="au_more" hidden></button></div></div></div>`;
  let rows = A, auLim = 50;
  const draw = () => {
    const q = $('au_q').value.toLowerCase(), u = $('au_u').value, a = $('au_a').value;
    rows = A.filter(r => (!u || (r.k || '(sisselogimata)') === u) && (!a || r.a === a) && (!q || JSON.stringify(r).toLowerCase().includes(q)));
    $('au_n').textContent = `${rows.length} kirjet`;
    const lim = mobile() ? Math.min(rows.length, auLim) : Math.min(rows.length, 800);
    $('au_more').hidden = lim >= rows.length || !mobile(); $('au_more').textContent = `Näita rohkem (${rows.length - lim} veel)`;
    $('au_t').innerHTML = rows.slice(0, lim).map(r => `<tr${/ebaõnnestus|kustutatud|taastatud/i.test(r.a) ? ' class="hl"' : ''}><td class="nw">${esc(fmtDate(r.t))} ${esc(new Date(r.t).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}</td><td class="nw">${esc(r.k || '–')}</td><td><b>${esc(r.a)}</b></td><td>${esc(r.i)}</td><td class="mut nw">${esc(r.ip)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Valitud tingimustele vastavaid kirjeid pole.</td></tr>';
    labelCells();
  };
  const redraw = () => { auLim = 50; draw(); };
  $('au_q').oninput = redraw; $('au_u').onchange = redraw; $('au_a').onchange = redraw;
  $('au_more').onclick = () => { auLim += 50; draw(); };
  $('au_csv').onclick = () => {
    const c = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = '\ufeff' + ['Aeg;Kasutaja;E-post;Tegevus;Täpsemalt;IP'].concat(rows.map(r => [r.t, r.k, r.e, r.a, r.i, r.ip].map(c).join(';'))).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'tegevused-' + today() + '.csv'; a.click();
  };
  draw();
}
// „See päring loeti valesti“ testjuhtumid: nimekiri, kustutamine, kõik zip-ina (→ test/mails või RPE_FEEDBACK_DIR)
async function feedbackView() {
  if (!isAdmin()) { location.hash = '#/logi'; return; }
  const L = await api('tagasiside');
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Logid</h1></div>${logTabs('tagasiside')}
    <div class="card"><div class="row" style="margin-bottom:8px"><h2 class="sp" style="margin:0">Päringute tagasiside</h2><button class="pri" id="fb_zip"${L.length ? '' : ' disabled'}>Laadi kõik alla (zip)</button></div>
    <p class="hint">Kui päring loeti valesti, salvestab kasutaja („See päring loeti valesti“) kirja, manuste teksti ja parandatud väljad testjuhtumiks. Arendaja kontrollib neid käsuga <code>RPE_FEEDBACK_DIR=tagasiside node test/parse.js -v</code> ja lisab kausta <code>test/mails</code> (case.txt + case.json).</p>
    <div class="scroll"><table class="list stack lgen"><thead><tr><th>Aeg</th><th>Kust</th><th>Koostaja</th><th>Hange / objekt</th><th>Mis läks valesti</th><th class="n">Manuseid</th><th></th></tr></thead><tbody id="fb_t">${L.map(c => `<tr><td class="nw">${esc(fmtDate(c.loodud))} ${esc(c.loodud ? new Date(c.loodud).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }) : '')}</td><td>${c.kus === 'redaktor' ? 'Pakkumine' : 'Uus päring'}${c.anonuumne ? ' · anonüümne' : ''}</td><td>${esc(c.koostaja)}</td><td>${esc([c.rh ? 'RH ' + c.rh : '', c.nm].filter(Boolean).join(' · '))}</td><td>${esc(c.markus)}</td><td class="n">${c.manuseid}</td>
      <td class="xc"><button class="x" data-fbdel="${esc(c.id)}" aria-label="Kustuta juhtum" title="Kustuta">✕</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Tagasisidet pole. See tekib, kui keegi vajutab „See päring loeti valesti“ (Uus päringust või pakkumise juures).</td></tr>'}</tbody></table></div></div></div>`;
  labelCells();
  $('fb_zip').onclick = async () => {
    try {
      const r = await fetch('/api/tagasiside/zip', { credentials: 'same-origin' });
      if (r.status === 401) { showLogin(); return; }
      if (!r.ok) throw new Error('Viga ' + r.status);
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = url; a.download = `rpe-tagasiside-${today()}.zip`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { toast('Allalaadimine ebaõnnestus: ' + e.message); }
  };
  $('fb_t').onclick = async e => { const b = e.target.closest('[data-fbdel]'); if (!b) return; if (b.dataset.ok !== '1') { b.dataset.ok = '1'; b.textContent = 'Kinnita'; return; } await api('tagasiside/' + b.dataset.fbdel, { method: 'DELETE' }); toast('Kustutatud.'); feedbackView(); };
}
async function serverLogView() {
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Logid</h1></div>${logTabs('server')}
    <div class="card"><div class="row" style="margin-bottom:10px"><input id="sl_q" type="search" aria-label="Otsi logist" placeholder="Otsi logist" style="max-width:240px"><label class="ck"><input type="checkbox" id="sl_err">Ainult vead</label><span class="sp"></span><span class="hint" style="margin:0" id="sl_f"></span><button id="sl_r">Värskenda</button></div>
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
let priceSaveTimer = null;
let priceWrite = Promise.resolve();
let pendingPriceSave = null;
function flushPriceSave() {
  clearTimeout(priceSaveTimer);
  if (!pendingPriceSave) return priceWrite;
  const { rows, status } = pendingPriceSave;
  pendingPriceSave = null;
  priceWrite = priceWrite.then(async () => {
    try {
      await api('hinnakiri', { method: 'PUT', body: rows });
      if (status.isConnected && !pendingPriceSave) status.textContent = 'Salvestatud ' + new Date().toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      if (status.isConnected) status.textContent = 'Salvestamine ebaõnnestus';
      if (e.message !== 'login') toast('Hinnakirja salvestamine ebaõnnestus: ' + e.message);
    }
  });
  return priceWrite;
}
async function pricesView() {
  if (saveT) await saveNow();
  PRICES = await api('hinnakiri');
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Hinnakiri</h1><span class="saved" id="psv" role="status">${isAdmin() ? 'Muudatused salvestuvad automaatselt' : ''}</span></div>
    <div class="card price-list">
      <div class="filter-toolbar"><label>Otsi hinnakirjast<input id="pr_q" type="search" placeholder="Nimetus või märksõna"></label><p class="hint" id="pr_count" role="status"></p></div>
      <details class="upload-guide"><summary>Kuidas hinnad pakkumist mõjutavad?</summary><p class="hint">Hinnad on käibemaksuta. Muudatus mõjutab mustandeid. Saadetud, võidetud ja kaotatud pakkumistes kasutatakse saatmise hetke hindu, kui versioon on olemas. Punase äärisega hind on 0.</p></details>
    <div class="scroll"><table class="stack erows" id="t_pr"><thead><tr><th>Nimetus</th><th>Ühik</th><th class="n">Hind km-ta</th><th></th></tr></thead><tbody></tbody></table></div>
    ${isAdmin() ? '' : '<p class="hint" style="margin-top:10px">Hinnakirja saab muuta ainult admin.</p>'}</div></div>`;
  const applyFilter = () => {
    const query = $('pr_q').value.trim().toLocaleLowerCase('et');
    const groups = new Set();
    let count = 0;
    for (const tr of $('t_pr').querySelectorAll('[data-price-index]')) {
      const row = PRICES[+tr.dataset.priceIndex];
      tr.hidden = ![row.nm, row.vt, KIND[row.k]].join(' ').toLocaleLowerCase('et').includes(query);
      if (!tr.hidden) {
        count++;
        groups.add(tr.dataset.priceGroup);
      }
    }
    $('t_pr').querySelectorAll('tr.grp').forEach(tr => { tr.hidden = !!query && !groups.has(tr.dataset.priceGroup); });
    $('pr_count').textContent = query ? `Leitud ${count} / ${PRICES.length}` : `${count} hinnakirjarida`;
    $('pr_empty').hidden = !query || count > 0;
  };
  const draw = () => {
    const grp = (key, t, sub, add) => `<tr class="grp" data-price-group="${key}"><td colspan="4"><div class="grph"><div><b>${t}</b><small>${sub}</small></div>${add && isAdmin() ? `<button type="button" class="sm2 grpadd" data-addk="${add}">+ Lisa rida</button>` : ''}</div></td></tr>`;
    // rühmad: põhiread (fix), rendivahendid (kuu), lisateenused (muud ühikud: reguleerija, TMA, majutus, tähispost, püsimärk m²)
    const G3 = [['fix', 'Töö, transport ja ühekordsed kulud', 'Põhiread – kasutatakse rea 70901 arvutuses, neid ei saa eemaldada.', ''], ['rent', 'Rendivahendid (kuu)', 'Pakkumise „Rendivahendid“ valik – hind ühe vahendi kohta kuus.', 'kuu'], ['lisa', 'Lisateenused', 'Ühekordsed teenused (kogus × hind) ja kululoendi ridade hinnad (nt tähispost, püsimärk m²).', 'tk']];
    const gOf = p => p.fix ? 'fix' : p.k === 'kuu' ? 'rent' : 'lisa';
    const rowsOf = gk => PRICES.map((p, i) => [p, i]).filter(([p]) => gOf(p) === gk);
    $('t_pr').tBodies[0].innerHTML = G3.map(([gk, t, sub, add]) => { const rs = rowsOf(gk); return rs.length || add ? grp(gk, t, sub, add) + rs.map(([p, i]) => prRow(p, i, gk)).join('') : ''; }).join('') + '<tr id="pr_empty" hidden><td colspan="4" class="empty" data-l="">Otsingule vastavaid ridu ei leitud.</td></tr>';
    labelCells();
    applyFilter();
    if (!isAdmin()) $('t_pr').querySelectorAll('input,select,button').forEach(el => { el.disabled = true; });
  };
  const prRow = (p, i, group) => `<tr data-price-index="${i}" data-price-group="${group}"><td class="nmc"><input data-pi="${i}" data-k="nm" value="${esc(p.nm)}" aria-label="Nimetus">${p.vt ? `<small class="hint vt" title="Kululoendi sama ühikuga rida, mille nimetus sobib, saab selle hinna automaatselt">Kululoendis: ${esc(String(p.vt).split('|').slice(0, 4).join(', '))}</small>` : ''}</td>
      <td><select data-pi="${i}" data-k="k"${p.fix ? ' disabled' : ''} aria-label="Ühik">${Object.entries(KIND).map(([k, v]) => `<option value="${k}"${p.k === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
      <td class="n"><span class="eurin"><input class="w-p${num(p.p) ? '' : ' zero'}" data-pi="${i}" data-k="p" type="number" min="0" step="0.01" value="${esc(p.p)}" aria-label="Hind km-ta, €"></span></td>
      <td class="xc">${p.fix ? '' : `<button class="x" data-dpi="${i}" aria-label="Eemalda ${esc(p.nm)}" title="Eemalda rida">✕</button>`}</td></tr>`;
  draw();
  $('pr_q').oninput = applyFilter;
  const save = () => {
    const status = $('psv');
    status.textContent = 'Salvestamata…';
    pendingPriceSave = { rows: clone(PRICES), status };
    clearTimeout(priceSaveTimer);
    priceSaveTimer = setTimeout(flushPriceSave, 600);
  };
  app.oninput = e => { const d = e.target.dataset; if (d.pi === undefined) return; const p = PRICES[d.pi]; p[d.k] = d.k === 'p' ? num(e.target.value) : e.target.value; if (d.k === 'p') e.target.classList.toggle('zero', !num(e.target.value)); save(); };
  app.onchange = e => { if (e.target.tagName === 'SELECT') { app.oninput(e); if (e.target.dataset.k === 'k') draw(); } };
  const addRow = k => { $('pr_q').value = ''; PRICES.push({ id: 'u' + Math.random().toString(36).slice(2, 8), nm: k === 'kuu' ? 'Uus vahend' : 'Uus teenus', k, p: 0 }); draw(); save(); const n = [...document.querySelectorAll('#t_pr [data-k="nm"]')].find(x => +x.dataset.pi === PRICES.length - 1); if (n) { n.focus(); n.select(); } };
  app.onclick = e => { const a = e.target.closest('[data-addk]'); if (a) { addRow(a.dataset.addk); return; } const b = e.target.closest('[data-dpi]'); if (!b) return; PRICES.splice(+b.dataset.dpi, 1); draw(); save(); };
}

// ---------- haldus (DSM-i „Ava“ nupp) ----------
async function adminHome() {
  const h = await api('haldus');
  const chk = (ok, t, sub, href, lbl) => `<li class="${ok ? 'okk' : 'bad'}"><span class="vh">${ok ? 'Korras: ' : 'Tähelepanu: '}</span><div><b>${t}</b><small>${sub}</small></div>${href ? `<a class="btn" href="${href}">${lbl}</a>` : ''}</li>`;
  const bkAge = h.varukoopia ? Math.floor((Date.now() - new Date(h.varukoopia)) / 864e5) : null;
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Rakenduse seisund</h1><a class="btn pri" href="#/${esc(firstView())}">Ava programm →</a></div>
  <p class="hint lead">RPE Haldus ${esc(h.versioon)} · port ${esc(h.port)} · ${h.kasutajaid} kasutajat (${h.admine} admin${h.admine === 1 ? '' : 'i'}) · ${h.pakkumisi} pakkumist</p>
  <div class="hgrid">
    <div class="card"><h2>Minu admini konto</h2><form id="hf" class="hform">
      <label>Nimi<input name="nimi" value="${esc(ME.nimi)}" required></label>
      <label>E-post (kasutajanimi)<input name="email" type="email" value="${esc(ME.email)}" required></label>
      <label>Uus parool <span class="lopt">(jäta tühjaks, kui ei muuda)</span><input name="newPassword" type="password" minlength="8" autocomplete="new-password"></label>
      <label>Praegune parool <span class="lopt">(vajalik e-posti või parooli muutmiseks)</span><input name="oldPassword" type="password" autocomplete="current-password"></label>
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
    ${RPEExt.haldusCard(h)}
  </div></div>`;
  RPEExt.haldusInit(extCtx(), adminHome);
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
  return `<div class="card aistat ${on ? 'ok' : SET.hasAiKey ? 'half' : 'none'}"><div class="aidot" aria-hidden="true"></div><div class="sp"><b>${on ? 'Tehisaru on sisse lülitatud' : SET.hasAiKey ? 'Võti on olemas, aga tehisaru on välja lülitatud' : 'Tehisaru pole seadistatud'}</b>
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
          <div class="row"><input id="ai_key" type="password" autocomplete="off" aria-label="API võti" placeholder="sk-ant-api03-…" style="flex:1 1 320px"><button class="pri" id="ai_go">Kontrolli ja seadista</button></div>
          <ul class="checks" id="ai_steps" aria-live="polite"></ul></div></li>
      </ol></div>
    <details class="card"><summary><h2>Täpsemad seaded</h2></summary>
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
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:6px">Kaaskirja seaded</h1>
  <p class="hint" style="margin-bottom:18px">Firma andmed, käibemaks, kehtivus, tingimused ja allkiri kehtivad kõikide pakkumiste kaaskirjades (ka olemasolevate). „Ei sisalda“ tekst lisatakse ainult uutele pakkumistele. Vahendite hinnad on vahekaardil <a href="#/hinnakiri">Hinnakiri</a>.</p>
  <form id="sf" class="setf"><div class="card"><h2>Firma ja tingimused</h2><div class="g">
    <label>Firma nimi<input name="firma" value="${esc(SET.firma)}" autocomplete="organization"></label>
    <label>Käibemaks, %<input name="km" type="number" min="0" value="${esc(SET.km)}"></label>
    <label>Pakkumine kehtib, päeva<input name="kehtivus" type="number" min="1" value="${esc(SET.kehtivus)}"></label></div>
    <label style="margin-top:12px">Hinnapakkumise tingimuste link<input name="tingimused" value="${esc(SET.tingimused)}" placeholder="https://…" aria-describedby="h_ting"></label>
    <p class="hint fh" id="h_ting">Lisatakse kirja lõppu: „Hinnapakkumise tingimused: …“.</p>
    <div class="g" style="margin-top:4px"><label>Baasi aadress<input name="baas" value="${esc(SET.baas)}" aria-describedby="h_baas"><span class="hint fh" id="h_baas">Sellest arvutatakse objekti sõidukaugus (OpenStreetMap). Võib anda ka koordinaadid, nt „59.4296, 24.5480“. <button type="button" class="link2" id="baas_chk">Kontrolli kaardil</button> <span id="baas_st"></span></span></label>
    <label>Oma e-posti domeen<input name="domeen" value="${esc(SET.domeen)}" placeholder="rpe.ee" aria-describedby="h_dom"><span class="hint fh" id="h_dom">Selle domeeni aadresse ei loeta päringust kliendiks.</span></label></div></div>
    <div class="card"><h2>Kaaskirja tekstid</h2><div class="g g-wide"><label>Allkiri (kirja lõpus)<textarea name="allkiri" rows="5">${esc(SET.allkiri)}</textarea></label>
    <label>„Pakkumine ei sisalda“ – vaikimisi uutel pakkumistel<textarea name="ei_sisalda" rows="5" aria-describedby="h_ei">${esc(SET.ei_sisalda)}</textarea><span class="hint fh" id="h_ei">Üks rida = üks punkt. Iga pakkumise juures saab seda muuta.</span></label></div></div>
    <div class="row savebar"><button class="pri">Salvesta seaded</button><span class="saved" id="sf_st" role="status"></span></div></form></div>`;
  $('sf').oninput = () => { $('sf_st').textContent = 'Salvestamata muudatused'; };
  $('baas_chk').onclick = async () => {
    $('baas_st').textContent = 'Otsin…';
    try { const r = await api('kaugus/baas'); $('baas_st').innerHTML = r.viga ? `<b class="late">${esc(r.viga)}</b>` : `leitud: ${esc(r.nimi || '')} (${esc(r.lat)}, ${esc(r.lon)}) <a href="${esc(r.kaart)}" target="_blank" rel="noopener">kaart ↗</a>${r.baas !== $('sf').baas.value ? ' – <i>salvesta enne kontrolli</i>' : ''}`; }
    catch (e) { $('baas_st').textContent = e.message; }
  };
  $('sf').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); const b = Object.fromEntries(f); b.km = num(b.km); b.kehtivus = num(b.kehtivus); SET = await api('seaded', { method: 'PUT', body: b }); $('sf_st').textContent = 'Salvestatud ' + new Date().toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }); toast('Seaded salvestatud.'); };
}
async function mallView() {
  let oma = null; try { oma = !!(await api('margid/hinnad')).oma_mall; } catch (e) { if (e.message === 'login') return; }
  const cols = [['A', 'Kood'], ['B–F', 'Teenus / toode'], ['G', 'Mõõt'], ['H', 'Materjal'], ['I', 'Kogus'], ['J', 'Hind'], ['K', 'Summa']];
  app.innerHTML = `<div class="wrap"><h1 style="margin-bottom:16px">Märgipakkumise Exceli mall</h1>
  <div class="card"><div class="row"><h2 class="sp">Praegune põhi</h2>${oma === null ? '' : `<span class="badge ${oma ? 'b-voidetud' : 'b-mustand'}">${oma ? 'Oma põhi kasutusel' : 'Vaikimisi põhi'}</span>`}</div>
    <p class="hint">Märgiloendaja hinnapakkumine tehakse selle põhja järgi: logo, rekvisiidid ja kokkuvõtte valemid jäävad, tabeli read täidetakse alates <b>reast 15</b>. Kui muudad põhja, hoia sama veergude paigutust:</p>
    <div class="mall-cols" role="list">${cols.map(c => `<span role="listitem"><b>${c[0]}</b>${c[1]}</span>`).join('')}</div>
    <div class="row" style="margin-top:14px"><a class="btn" href="/api/mall">Laadi praegune põhi alla</a>${oma ? '<button id="mall_rs" class="dang">Taasta vaikimisi põhi</button>' : '<button id="mall_rs" class="dang" hidden>Taasta vaikimisi põhi</button>'}</div></div>
  <div class="card"><h2>Vaheta põhi</h2><p class="hint">Lae alla praegune põhi, muuda seda Excelis (logo, tekstid, tingimused) ja lae siia tagasi. Uus põhi hakkab kehtima kõigile järgmistele pakkumistele.</p>
    <div class="row"><input type="file" id="mall_f" accept=".xlsx" style="max-width:340px"><button class="pri" id="mall_up">Laadi üles uus põhi</button></div></div></div>`;
  $('mall_up').onclick = async () => {
    const f = $('mall_f').files[0]; if (!f) { toast('Vali xlsx-fail.'); return; }
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
    try { await api('mall', { method: 'PUT', body: { data } }); SG.mem = null; toast('Uus põhi on kasutusel.'); mallView(); } catch (er) { if (er.message !== 'login') toast(er.message); }
  };
  $('mall_rs').onclick = async () => { if (!confirm('Kas taastan vaikimisi põhja? Sinu üles laetud põhi kustutatakse.')) return; await api('mall', { method: 'DELETE' }); SG.mem = null; toast('Vaikimisi põhi taastatud.'); mallView(); };
}
function settingsHome() {
  const groups = [
    ['E-post ja päringud', [
      ['#/seaded/epost', 'E-posti saatmine', 'Määra, kuidas rakendus kirju saadab, ja saada testkiri.'],
      ['#/seaded/paringud', 'Sissetulevad päringud', 'Loe postkastist hinnapäringuid ja loo mustandid.'],
      ['#/seaded/teavitused', 'Teavitused', 'Määra meeldetuletused ja nende saajad.'],
      ['#/seaded/ai', 'Tehisaru', 'Seadista manuste ja päringute analüüs.']
    ]],
    ['Süsteem', [
      ['#/toojaotus/demo', 'Sõidudemo', 'Käivita kaardil kahe masina näidissõit Keilas.'],
      ['#/haldus', 'Rakenduse seisund', 'Vaata rakenduse seisundit ja halda admini kontot.'],
      ['#/seaded/susteem', 'Varukoopiad ja uuendused', 'Halda varukoopiaid, uuendusi ja ühendusi.'],
      ['#/logi', 'Logid', 'Vaata päringute analüüsi ja rakenduse tegevusi.']
    ]],
    ['Kasutajad ja ligipääs', [
      ['#/kasutajad', 'Kasutajad', 'Lisa kasutajaid ja määra ligipääsuõigused.'],
      ['#/konto', 'Minu konto', 'Muuda oma nime ja parooli.']
    ]],
    ['Pakkumiste mallid', [
      ['#/pseaded', 'Kaaskirja seaded', 'Muuda allkirja, tingimusi ja vaikimisi välistusi.'],
      ['#/mall', 'Märgipakkumise Exceli mall', 'Muuda faili, millele rakendus märkide hinnad lisab.']
    ]]
  ];
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>Seaded</h1></div>
    <div class="settings-grid">${groups.map(([title, links]) => `<section class="card settings-group"><h2>${title}</h2>
      <ul>${links.map(([href, label, description]) => `<li><a href="${href}"><span><strong>${label}</strong><small>${description}</small></span><span class="settings-arrow" aria-hidden="true">→</span></a></li>`).join('')}</ul></section>`).join('')}</div></div>`;
}

async function settingsView(part) {
  if (saveT) await saveNow();
  SET = await api('seaded');
  if (part === 'paringud' || part === 'teavitused') return RPEExt.settings(part, extCtx());
  const title = { epost: 'E-post', ai: 'Tehisaru', susteem: 'Varukoopiad ja uuendused' }[part] || 'Seaded';
  let body = '';
  if (part === 'ai') body = aiSetupHtml();
  else if (part === 'susteem') body = `<div class="card" id="portc"><h2>Port</h2><p class="hint">Laen…</p></div>
  <div class="card"><h2>Varukoopia</h2><p class="hint">Kogu andmekaust ühe zip-failina: pakkumised koos kliendi failidega, kustutatud pakkumised, kasutajad, tööajad, märkide mälu, Exceli põhi ja seaded (sh paroolide räsid ja võtmed – hoia turvaliselt). Andmeid saab varundada ka Hyper Backupiga.</p>
    <p class="note" style="margin:0 0 14px"><b>NB! Paketi eemaldamisel kustutab DSM andmed</b> – lae enne varukoopia alla.</p>
    <div class="g2 bk"><div class="sub2"><b>Varunda</b><p class="hint">Laadi kogu andmekaust oma arvutisse.</p><a class="btn pri" href="/api/varukoopia">Laadi varukoopia alla</a> <a class="btn" href="/api/varukoopia/kasutajad">Varunda ainult kasutajad</a></div>
    <div class="sub2"><b>Taasta</b><p class="hint">Kirjutab praegused andmed varukoopia omadega üle.</p><div class="row"><input type="file" id="bk_f" accept=".zip" style="max-width:300px"><button id="bk_go" class="dang">Taasta varukoopiast</button></div><span class="saved" id="bk_st" role="status"></span></div></div></div>
  <div id="w4_sys"></div><div id="ll_sys"></div>`;
  else body = `<div class="card aistat ${SET.smtpOk ? 'ok' : 'none'}"><div class="aidot" aria-hidden="true"></div><div class="sp"><b>${SET.smtpOk ? 'E-posti saatmine on seadistatud' : 'E-post on seadistamata'}</b>
      <div class="hint" style="margin:0">${SET.smtpOk ? 'Kasutajate kutsed ja parooli taastamise lingid saadetakse e-postiga.' : 'Ilma selleta ei saa kasutajatele kutseid ega parooli taastamise linke saata – paroolid määrab siis admin ise.'}</div></div></div>
    <form class="card" id="mf"><h2>SMTP-server</h2>
    <p class="hint">Server, mille kaudu rakendus saadab kirju. Näiteks Zone: smtp.zone.eu, 465, SSL; Microsoft 365: smtp.office365.com, 587, STARTTLS (tenantis peab SMTP AUTH olema lubatud); Gmail: smtp.gmail.com, 465, rakenduse parooliga.</p>
    <div class="g"><label>SMTP server<input name="smtp_host" value="${esc(SET.smtp_host || '')}" placeholder="smtp.zone.eu"></label>
      <label>Port<input name="smtp_port" type="number" value="${esc(SET.smtp_port || '')}" placeholder="465"></label>
      <label>Krüpteerimine<select name="smtp_secure">${[['ssl', 'SSL/TLS (465)'], ['starttls', 'STARTTLS (587)'], ['none', 'Puudub (25)']].map(([k, v]) => `<option value="${k}"${(SET.smtp_secure || 'starttls') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Kasutajanimi<input name="smtp_user" value="${esc(SET.smtp_user || '')}" autocomplete="off"></label>
      <label>Parool ${SET.hasSmtpPass ? '(määratud – jäta tühjaks)' : ''}<input name="smtp_pass" type="password" autocomplete="new-password"></label>
      <label>Saatja aadress<input name="smtp_from" value="${esc(SET.smtp_from || '')}" placeholder="info@rpe.ee"></label></div>
    <label style="margin-top:12px">Rakenduse aadress kirjade linkides (tühjaks jättes kasutatakse brauseri aadressi)<input name="app_url" value="${esc(SET.app_url || '')}" placeholder="http://192.168.1.10:8573"></label>
    <label class="ck" style="margin-top:10px"><input type="checkbox" name="smtp_selfsigned"${SET.smtp_selfsigned ? ' checked' : ''}>Luba iseallkirjastatud sertifikaat (ainult sisevõrgu serveri puhul)</label>
    <div class="row" style="margin-top:14px"><button class="pri">Salvesta</button></div></form>
    <div class="card"><h2>Testkiri</h2><p class="hint">Salvesta seaded enne testimist. Kiri saadetakse salvestatud seadetega.</p>
    <div class="row"><input id="mtto" type="email" aria-label="Testkirja aadress" placeholder="Testkirja aadress" value="${esc(ME.email)}" style="max-width:300px"><button type="button" id="mtest">Saada testkiri</button><span class="saved" id="mst" role="status"></span></div></div>`;
  app.innerHTML = `<div class="wrap"><div class="phead"><h1>${title}</h1></div>${body}</div>`;
  if (part === 'susteem') {
  $('bk_go').onclick = async () => {
    const f = $('bk_f').files[0]; if (!f) { toast('Vali varukoopia zip-fail.'); return; }
    if (!confirm('Taastamine kirjutab praegused andmed üle varukoopia omadega. Jätkata?')) return;
    $('bk_st').textContent = 'Taastan…';
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(f); });
    try { const r = await api('varukoopia/taasta', { method: 'POST', body: { data } }); $('bk_st').textContent = `Taastatud ${r.faile} faili.`; toast('Varukoopia taastatud – lae leht uuesti.'); } catch (er) { $('bk_st').textContent = ''; throw er; }
  };
    portCard(); RPEExt.settings('susteem', extCtx()).catch(() => {}); RPELingid.settings(extCtx()).catch(() => {});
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
  $('nav_me').innerHTML = `<span class="av sm" aria-hidden="true">${esc(initials(ME.nimi))}</span><span class="nm">${esc(ME.nimi)}</span>`;
  $('nav_me').setAttribute('aria-label', 'Kasutajamenüü, ' + ME.nimi);
  for (const a of document.querySelectorAll('#nav [data-sec]')) { const t = visTabs(a.dataset.sec); a.hidden = !t.length || menuHidden().includes(a.dataset.sec); if (t.length) a.setAttribute('href', t[0][0]); }
}
// „Jäta menüü vahele“: räsilink muudaks marsruuti, seega fookus käsitsi
{ const sk = document.querySelector('.skip'); if (sk) sk.onclick = e => { e.preventDefault(); const h = app.querySelector('h1'); (h || app).setAttribute('tabindex', '-1'); (h || app).focus(); }; }
async function boot() {
  const tm = /^#\/taasta\/([a-f0-9]{48})$/.exec(location.hash);
  const m = await api('mina');
  if (m.seadistus) return showSetup(m.vanaParool, m.pakett);
  if (tm) return showReset(tm[1]);
  if (!m.kasutaja) return showLogin();
  ME = m.kasutaja;
  [SET, PRICES] = await Promise.all([cityOnly() ? {} : api('seaded'), can('hinnakiri') || can('pakkumised') ? api('hinnakiri').catch(() => []) : []]);
  navUser();
  route();
}
boot().catch(e => { if (e.message !== 'login') app.innerHTML = `<p class="pad">Serveriga ei saa ühendust: ${esc(e.message)}</p>`; });
})();
