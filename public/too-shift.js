(function (root) {
  'use strict';
  const endpoint = 'too/tooseanss', fixInterval = 10_000;
  let context, session, selected = '', reasons = [], timer, busy, pending, reading = '', wakeLock;
  let viewVersion = 0, formKey = '';
  const secure = () => window.isSecureContext && !!navigator.geolocation;
  const fix = () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 2500, timeout: 12_000 }));
  const point = ({ coords }) => ({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, speed: coords.speed });
  const clock = value => value ? new Date(value).toLocaleTimeString('et-EE', { hour: '2-digit', minute: '2-digit' }) : '—';
  const problem = error => error?.code === 1 ? 'Asukoha luba puudub. Luba telefonis GPS-i kasutamine.' : [2, 3].includes(error?.code) ? 'GPS-i asukohta ei leitud. Proovi lagedamas kohas.' : (error?.message || 'Ühendus serveriga katkes.');
  const post = (action, body) => context.api(endpoint + '/' + action, { method: 'POST', body });
  const section = () => context?.rows().find(row => row.id === (session?.loikId || selected));

  async function keepScreen() {
    if (!session || wakeLock || document.hidden || !navigator.wakeLock) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!session) { await lock.release(); return; }
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
    } catch (e) { /* GPS töötab ka ilma ekraanilukuta. */ }
  }
  function releaseScreen() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }

  function apply(result) {
    const changed = session?.loikId !== result.seanss?.loikId || session?.seisak?.pohjus !== result.seanss?.seisak?.pohjus || session?.vajabPohjust !== result.seanss?.vajabPohjust;
    if (result.pohjused) reasons = result.pohjused;
    session = result.seanss;
    if (!session) releaseScreen();
    paint();
    context?.onChange(session, changed);
  }

  function paint() {
    if (!context?.host.isConnected) return;
    const { host, E } = context, row = section(), active = !!session;
    const status = !row ? 'Vali töö kaardilt või nimekirjast.' : row.staatus === 'tehtud' && !active ? 'Töö on lõpetatud.' : !active ? 'Ootel' : session.vajabPohjust ? 'Seisak vajab põhjust' : session.seisak?.pohjus ? reasons.find(r => r.id === session.seisak.pohjus)?.nimi || 'Seisak' : 'Töö käib';
    host.hidden = false;
    const key = [row?.id, active, status, busy, session?.vajabPohjust, session?.seisak?.pohjus].join('|');
    if (formKey !== key) {
      formKey = key;
      host.innerHTML = `<div class="shift-command"><div class="shift-current"><strong>${E(row?.nimi || 'Minu tööd')}</strong><span>${E(status)}${active ? ' · algus ' + E(clock(session.algas)) : ''}</span></div>
        <div class="shift-buttons">${row?.geom.length ? '<button type="button" data-shift-focus>Näita kaardil</button>' : ''}${active ? `<button type="button" class="pri" data-shift-end${busy ? ' disabled' : ''}>Lõpeta töö</button>` : `<button type="button" class="pri" data-shift-start${!row?.geom.length || row.staatus === 'tehtud' || busy ? ' disabled' : ''}>Alusta tööd</button>`}</div></div>
        <p data-shift-reading class="shift-reading" role="status"></p>
        ${session?.vajabPohjust ? `<form class="shift-pause"><label>Vali seisaku põhjus<select name="pohjus" required><option value="">Vali põhjus</option>${reasons.map(r => `<option value="${E(r.id)}">${E(r.nimi)}</option>`).join('')}</select></label><label data-shift-note hidden>Selgitus<input name="markus" maxlength="180" autocomplete="off"></label><button type="submit"${busy ? ' disabled' : ''}>Salvesta põhjus</button></form>` : session?.seisak?.pohjus ? '<button type="button" class="shift-resume" data-shift-resume>Jätka tööd</button>' : ''}`;
      host.querySelector('[data-shift-focus]')?.addEventListener('click', () => context.focus(row.id));
      host.querySelector('[data-shift-start]')?.addEventListener('click', start);
      host.querySelector('[data-shift-end]')?.addEventListener('click', finish);
      host.querySelector('[data-shift-resume]')?.addEventListener('click', () => action('jatka'));
      const form = host.querySelector('form');
      if (form) {
        form.elements.pohjus.onchange = () => {
          const other = form.elements.pohjus.value === 'muu';
          form.elements.markus.closest('label').hidden = !other;
          form.elements.markus.required = other;
        };
        form.onsubmit = e => { e.preventDefault(); action('seisak', { seisakId: session.seisak.id, pohjus: form.elements.pohjus.value, markus: form.elements.markus.value }, false); };
      }
    }
    const message = reading || (active ? session.viimaneGps ? 'GPS jälgimisel · ' + clock(session.viimaneGps) : 'Ootan GPS-asukohta…' : '');
    const line = host.querySelector('[data-shift-reading]');
    line.hidden = !message;
    if (line.textContent !== message) line.textContent = message;
  }

  async function sendFix(measured) {
    if (!session || pending || busy || document.hidden || !secure()) return;
    pending = true;
    const version = viewVersion, id = session.id;
    const valid = () => viewVersion === version && session?.id === id;
    try {
      const payload = measured || point(await fix());
      if (!valid() || busy || document.hidden) return;
      const result = await post('asukoht', { id, ...payload });
      if (!valid() || busy) return;
      reading = ''; apply(result);
    } catch (e) {
      if (!valid() || busy) return;
      reading = problem(e); paint();
      if (e.status === 403 || e.status === 409) {
        try {
          const result = await context.api(endpoint);
          if (valid() && !busy) apply(result);
        } catch (error) { /* Veateade jääb nähtavale ja GPS proovib uuesti. */ }
      }
    } finally {
      if (viewVersion === version) {
        pending = false;
        schedule();
      }
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (session && !document.hidden) timer = setTimeout(sendFix, fixInterval);
  }

  async function start() {
    if (session || busy || !section()) return;
    if (!secure()) { reading = 'Telefoni GPS töötab RPE Halduse HTTPS-aadressil.'; paint(); return; }
    busy = true; reading = 'Otsin GPS-asukohta…'; paint();
    const version = viewVersion, loikId = selected;
    try {
      const measured = point(await fix());
      if (viewVersion !== version) return;
      const result = await post('alusta', { loikId });
      if (viewVersion !== version) return;
      busy = false; reading = ''; apply(result); keepScreen(); sendFix(measured);
    } catch (e) {
      if (viewVersion === version) { busy = false; reading = problem(e); paint(); }
    }
  }

  async function action(name, details = {}, repaintBusy = true) {
    if (!session || busy) return false;
    busy = true;
    if (repaintBusy) paint();
    const version = viewVersion;
    try {
      const result = await post(name, { id: session.id, ...details });
      if (version !== viewVersion) return false;
      busy = false; reading = ''; apply(result); schedule();
      return true;
    } catch (e) {
      if (version === viewVersion) { busy = false; reading = problem(e); paint(); schedule(); }
      return false;
    }
  }

  function finish() {
    if (session.vajabPohjust) { context.host.querySelector('.shift-pause select')?.focus(); return; }
    const { modal, E } = context;
    const dialog = modal(`<h2>Lõpeta töö</h2><p>${E(section()?.nimi || 'Aktiivne töö')}</p><div class="shift-buttons"><button type="button" data-shift-incomplete>Jäta töö ootele</button><button type="button" class="pri" data-shift-complete>Märgi töö tehtuks</button></div>`);
    for (const [selector, tehtud] of [['[data-shift-complete]', true], ['[data-shift-incomplete]', false]]) {
      dialog.querySelector(selector).onclick = async () => {
        dialog.querySelectorAll('[data-shift-complete],[data-shift-incomplete]').forEach(b => b.disabled = true);
        const done = await action('lopeta', { tehtud });
        dialog.querySelector('#m_x').click();
        if (done) context?.reload();
      };
    }
  }

  async function mount(ctx) {
    const first = context?.host !== ctx.host;
    context = ctx;
    if (!session && section()?.piirkondId !== ctx.areaId()) selected = ctx.rows().find(r => r.piirkondId === ctx.areaId() && r.staatus !== 'tehtud')?.id || '';
    paint();
    if (!first) return;
    const version = viewVersion;
    try {
      const result = await ctx.api(endpoint);
      if (viewVersion !== version || busy || !context?.host.isConnected) return;
      apply(result);
      if (session) {
        if (secure()) { keepScreen(); sendFix(); }
        else { reading = 'Jätka telefoni GPS-i HTTPS-aadressil.'; paint(); }
      }
    } catch (error) {
      if (viewVersion === version) { reading = problem(error); paint(); }
    }
  }
  function select(id) { selected = id; paint(); }
  function destroy() {
    viewVersion++; clearTimeout(timer); releaseScreen();
    context = null; session = null; selected = ''; reasons = []; busy = false; pending = false; reading = ''; formKey = '';
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else if (session) { keepScreen(); sendFix(); }
  });
  root.RPETOO_SHIFT = { mount, select, destroy, selected: () => session?.loikId || selected, current: () => session };
})(window);
