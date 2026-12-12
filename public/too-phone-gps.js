(function () {
  'use strict';
  const UPDATE_MS = 10_000;
  const endpoint = 'too/telefoni-gps/';
  let context = null, ride = null;

  function setStatus(text) {
    if (!context?.host.isConnected) return;
    const button = context.host.querySelector('button');
    button.textContent = ride ? 'Lõpeta GPS-i jagamine' : 'Jaga GPS-i';
    button.classList.toggle('pri', !!ride);
    if (ride) button.removeAttribute('aria-haspopup');
    else button.setAttribute('aria-haspopup', 'dialog');
    const status = context.host.querySelector('[role=status]');
    if (status.textContent !== text) status.textContent = text;
  }
  function revoke(id) {
    return fetch('/api/' + endpoint + 'lopeta', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jagamine: id })
    }).then(response => response.ok).catch(() => false);
  }
  function stop(message = '', notify = false) {
    const current = ride;
    if (!current) return;
    ride = null;
    clearTimeout(current.timer);
    setStatus(message);
    if (current.share) revoke(current.share).then(ok => {
      if (notify && !ok && !ride) setStatus('Jagamine lõpetati telefonis. Viimane märge aegub kuni minutiga.');
    });
  }

  async function sendFix(current) {
    if (ride !== current || current.pending || document.hidden) return;
    if (!context?.host.isConnected) { stop(); return; }
    current.pending = true;
    try {
      const { coords } = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 3000, timeout: 12_000 });
      });
      if (ride !== current || document.hidden) return;
      const fix = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
      const call = context.api;
      if (current.share) {
        await call(endpoint + 'asukoht', { method: 'POST', body: { ...fix, jagamine: current.share } });
      } else {
        const answer = await call(endpoint + 'alusta', { method: 'POST', body: { ...fix, autoId: current.car.id } });
        if (ride !== current) { revoke(answer.jagamine); return; }
        current.share = answer.jagamine;
        context.onShare();
      }
      if (ride === current) setStatus(`GPS jagamisel · ${current.car.nimi}`);
    } catch (error) {
      if (ride !== current) return;
      if (error.code === 1) stop('Asukoha luba puudub. Luba brauseris juurdepääs asukohale.');
      else if (!current.share || error.status === 403 || error.status === 409 || error.message === 'login') {
        stop(error.code === 2 || error.code === 3 ? 'GPS-asukohta ei leitud. Proovi uuesti.' : error.message || 'GPS-i jagamine ebaõnnestus.');
      } else setStatus('Ootan GPS-i või ühendust…');
    } finally {
      current.pending = false;
      if (ride === current) current.timer = setTimeout(() => sendFix(current), UPDATE_MS);
    }
  }

  function askToShare() {
    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus('Telefoni GPS-i jagamiseks ava RPE Haldus HTTPS-aadressil.');
      return;
    }
    const { cars, E, modal } = context;
    const dialog = modal(`<h2>Jaga auto GPS-asukohta</h2>
      <p class="muted">Sinu telefoni asukohta näevad töökaardi vaatajad ja planeerijad. Hoia kaart jagamise ajal avatuna.</p>
      <form class="map-import-form">
        <div><label for="gps_car">Auto</label><select id="gps_car">${cars.map(car => `<option value="${E(car.id)}">${E(car.nimi)}${car.number ? ' · ' + E(car.number) : ''}</option>`).join('')}</select></div>
        <footer><button type="submit" class="pri">Alusta jagamist</button></footer>
      </form>`);
    dialog.querySelector('form').onsubmit = event => {
      event.preventDefault();
      const car = context?.cars.find(item => item.id === dialog.querySelector('select').value);
      if (!car || ride) return;
      dialog.querySelector('#m_x').click();
      ride = { car, share: '', pending: false, timer: 0 };
      setStatus('Otsin telefoni asukohta…');
      sendFix(ride);
    };
  }

  function mount(ctx) {
    context = ctx;
    if (ride && !ctx.cars.some(car => car.id === ride.car.id)) stop('GPS-juhi määrang on muutunud.');
    ctx.host.hidden = !ctx.cars.length;
    ctx.host.querySelector('button').onclick = () => ride ? stop('GPS-i jagamine lõpetatud.', true) : askToShare();
  }
  window.addEventListener('pagehide', () => stop('GPS-i jagamine lõpetatud.'));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ride && !ride.pending) {
      clearTimeout(ride.timer);
      sendFix(ride);
    }
  });
  window.RPETOO_PHONE_GPS = { mount, destroy() { stop(); context = null; } };
})();
