(function (root) {
  'use strict';
  const endpoint = 'too/tooseanss', fixInterval = 10_000;
  let context, session, selected = '', reasons = [], timer, busy, pending, reading = '', wakeLock;
  let viewVersion = 0, formKey = '', armed = null, armTimer;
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

  async function report(row) {
    const { modal, E } = context;
    const dialog = modal(`<h2>Teade töölõigu kohta</h2><p>${E(row.nimi)}</p><form class="shift-report">
      <label>Liik<select name="liik"><option value="takistus">Probleem või takistus</option><option value="markus">Märkus</option></select></label>
      <label>Kirjeldus<textarea name="kirjeldus" rows="4" minlength="3" maxlength="500" required></textarea></label>
      <label>Foto (valikuline)<input type="file" name="foto" accept="image/*"></label>
      <p role="status"></p><button class="pri" type="submit">Saada teade</button></form>`);
    const form = dialog.querySelector('form');
    form.onsubmit = async e => {
      e.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const file = form.elements.foto.files[0];
        let foto;
        if (file) {
          if (file.size > 20000000) throw new Error('Vali väiksem foto (kuni 20 MB).');
          const picture = await createImageBitmap(file);
          const canvas = document.createElement('canvas'), scale = Math.min(1, 960 / Math.max(picture.width, picture.height));
          canvas.width = Math.max(1, Math.round(picture.width * scale));
          canvas.height = Math.max(1, Math.round(picture.height * scale));
          canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
          picture.close();
          foto = canvas.toDataURL('image/jpeg', .72);
        }
        await context.api('too/linn/tootaja-teade', { method: 'POST', body: { loikId: row.id, liik: form.elements.liik.value, kirjeldus: form.elements.kirjeldus.value, foto } });
        reading = 'Teade saadetud.';
        paint();
        dialog.querySelector('#m_x').click();
        context.onReport?.();
      } catch (error) { form.querySelector('[role=status]').textContent = error.message; button.disabled = false; }
    };
  }

  async function showHours() {
    const { modal, E, api } = context;
    const dialog = modal('<h2>Minu töötunnid</h2><div class="worker-hours" role="status">Laen…</div>');
    try {
      const data = await api(endpoint + '/tunnid');
      dialog.querySelector('.worker-hours').innerHTML = `<p><b>${E(data.nadal)} h</b> sel nädalal · <b>${E(data.kuu)} h</b> sel kuul</p>
        <ul>${data.vahetused.map(row => `<li><strong>${E(row.too)}</strong><br>${E(row.kuupaev)} · ${E(row.algus)}–${E(row.lopp)} · ${E(row.tunnid)} h${row.pausid ? ' · paus ' + E(row.pausid) + ' h' : ''}</li>`).join('')}</ul>`;
    } catch (error) { dialog.querySelector('.worker-hours').textContent = error.message; }
  }

  function paint() {
    if (!context?.host.isConnected) return;
    const { host, E } = context, row = section(), active = !!session;
    const auto = context.tool?.(row?.toolaadId)?.gpsAlgus === 'auto';
    const slots = (row?.maarangud || []).filter(m => !m.tehtud);
    const status = !row ? 'Vali töö kaardilt või nimekirjast.' : row.staatus === 'tehtud' && !active ? 'Töö on lõpetatud.' : !active ? 'Ootel' : session.vajabPohjust ? 'Seisak vajab põhjust' : session.seisak?.pohjus ? reasons.find(r => r.id === session.seisak.pohjus)?.nimi || 'Seisak' : 'Töö käib';
    host.hidden = false;
    const key = [row?.id, active, status, busy, auto, Boolean(armed), session?.vajabPohjust, session?.seisak?.pohjus, ...slots.map(m => m.liik + m.id)].join('|');
    if (formKey !== key) {
      formKey = key;
      host.innerHTML = `<div class="shift-command"><div class="shift-current"><strong>${E(row?.nimi || 'Minu tööd')}</strong><span>${E(status)}${active ? ' · algus ' + E(clock(session.algas)) : ''}</span></div>
        <div class="shift-buttons">${row?.geom.length ? '<button type="button" data-shift-focus>Näita kaardil</button>' : ''}${active ? `<button type="button" class="pri" data-shift-end${busy ? ' disabled' : ''}>Lõpeta töö</button>` : `<button type="button" class="pri" data-shift-start${!row?.geom.length || row.staatus === 'tehtud' || busy ? ' disabled' : ''}>Alusta tööd</button>`}</div></div>
        ${!active && slots.length > 1 ? `<label class="shift-assignment">Töömäärang<select data-shift-assignment>${slots.map(m => `<option value="${E(m.liik + ':' + m.id)}">${E(m.nimi)}</option>`).join('')}</select></label>` : ''}
        <div class="shift-buttons">${!active && auto && row?.geom.length && row.staatus !== 'tehtud' ? `<button type="button" data-shift-arm aria-pressed="${!!armed}">${armed ? 'Peata GPS-iga alustamine' : 'Alusta GPS-i järgi'}</button>` : ''}${active && !session.seisak ? '<button type="button" data-shift-pause>Alusta pausi</button>' : ''}${row?.geom.length ? '<button type="button" data-shift-report>Teata probleemist</button>' : ''}<button type="button" data-shift-hours>Minu tunnid</button></div>
        <p data-shift-reading class="shift-reading" role="status"></p>
        ${session?.vajabPohjust ? `<form class="shift-pause"><label>Vali seisaku põhjus<select name="pohjus" required><option value="">Vali põhjus</option>${reasons.map(r => `<option value="${E(r.id)}">${E(r.nimi)}</option>`).join('')}</select></label><label data-shift-note hidden>Selgitus<input name="markus" maxlength="180" autocomplete="off"></label><button type="submit"${busy ? ' disabled' : ''}>Salvesta põhjus</button></form>` : session?.seisak?.pohjus ? '<button type="button" class="shift-resume" data-shift-resume>Jätka tööd</button>' : ''}`;
      host.querySelector('[data-shift-arm]')?.addEventListener('click', arm);
      host.querySelector('[data-shift-pause]')?.addEventListener('click', () => action('paus'));
      host.querySelector('[data-shift-report]')?.addEventListener('click', () => report(row));
      host.querySelector('[data-shift-hours]')?.addEventListener('click', showHours);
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
    const progress = active && session.katvus ? ' · GPS ' + session.katvus + '% (' + session.labitud + ' m)' : '';
    if (line.textContent !== message + progress) line.textContent = message + progress;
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

  function disarm() { clearTimeout(armTimer); armed = null; }
  function arm() {
    if (armed) { disarm(); reading = ''; paint(); return; }
    if (!secure()) { reading = 'Telefoni GPS töötab HTTPS-aadressil.'; paint(); return; }
    const current = { loikId: selected, maarang: context.host.querySelector('[data-shift-assignment]')?.value };
    armed = current;
    reading = 'Ootan liikumist valitud töölõigul. Hoia töövaade avatuna.';
    paint();
    const check = async () => {
      if (armed !== current || session) return;
      if (!document.hidden) {
        try {
          const measured = point(await fix());
          if (armed !== current || session) return;
          const result = await post('gps-alusta', { ...current, ...measured });
          if (armed !== current) return;
          if (result.seanss) {
            disarm(); reading = ''; apply(result); keepScreen(); sendFix(measured);
            return;
          }
        } catch (e) {
          if (armed !== current) return;
          reading = problem(e);
          if (e.status) disarm();
          paint();
        }
      }
      if (armed === current) armTimer = setTimeout(check, fixInterval);
    };
    void check();
  }

  async function start() {
    if (session || busy || !section()) return;
    disarm();
    const version = viewVersion, loikId = selected, maarang = context.host.querySelector('[data-shift-assignment]')?.value;
    busy = true; reading = ''; paint();
    try {
      const result = await post('alusta', { loikId, maarang });
      if (viewVersion !== version) return;
      busy = false; reading = secure() ? '' : 'Telefoni GPS töötab HTTPS-aadressil.';
      apply(result); keepScreen(); sendFix();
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
  function select(id) { if (selected !== id && armed) { disarm(); reading = ''; } selected = id; paint(); }
  function destroy() {
    disarm();
    viewVersion++; clearTimeout(timer); releaseScreen();
    context = null; session = null; selected = ''; reasons = []; busy = false; pending = false; reading = ''; formKey = '';
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else if (session) { keepScreen(); sendFix(); }
  });
  root.RPETOO_SHIFT = { mount, select, destroy, selected: () => session?.loikId || selected, current: () => session };
})(window);
