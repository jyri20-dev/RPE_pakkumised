// Eraldi Leafleti kaart. Näidissõidud ei kasuta tööde ega GPS-i API-t.
(function (root) {
  'use strict';
  const settings = root.RPETOO_SETTINGS = root.RPETOO_SETTINGS || {};
  settings.demo = {
    title: 'Sõidudemo', icon: '▶',
    render(box, ctx) {
      if (ctx.X.me?.roll !== 'admin') return;
      box.innerHTML = `<h3>Keila · Haapsalu maantee</h3>
        <p>Vaata, kuidas kaks masinat hooldavad kõrvuti sõiduteed ja kõnniteed. Mõlemad kasutavad sama tehnikavärvi.</p>
        <p>Demo on nähtav ainult sulle. GPS-asukohad ja töölõikude seis jäävad muutmata.</p>
        <button class="btn pri" type="button">Käivita sõidudemo</button>`;
      box.querySelector('button').onclick = () => { ctx.close(); ctx.fn.startDemo(); };
    }
  };

  // Maa- ja Ruumiamet, ETAK. Kaks eraldi telgjoont läänest itta.
  const routes = [[[59.30756813, 24.40480506], [59.30756126, 24.40500103], [59.30755709, 24.40532113], [59.30756307, 24.40593803], [59.30757051, 24.40636403], [59.3075776, 24.40688547], [59.30758992, 24.40752518], [59.30759523, 24.40782282]], [[59.30751379, 24.40480684], [59.30751537, 24.40493152], [59.30751171, 24.40550374], [59.3075225, 24.40631397], [59.30754657, 24.4077412], [59.30754624, 24.40782844]]];
  function vehicle(small) {
    const cab = small ? '#fbac25' : '#2371da';
    const html = `<svg viewBox="0 0 46 28" width="100%" height="100%" stroke="#142b40" stroke-width="1.5">
      <g fill="#132331"><rect x="6" y="2" width="9" height="24" rx="3"/><rect x="25" y="3" width="8" height="22" rx="3"/></g>
      <rect x="2" y="5" width="34" height="18" rx="4" fill="white"/>
      <rect x="4" y="7" width="14" height="14" rx="2" fill="${cab}"/>
      <rect x="20" y="5" width="16" height="18" rx="3" fill="${cab}"/>
      <path d="M28 7h5v14h-5z" fill="#d2f3ff"/>
      <path d="M36 14h5M39 2l5 23" stroke-width="4"/><path d="M39 2l5 23" stroke="#ffcc58" stroke-width="2"/></svg>`;
    return L.divIcon({html, className:'demo-truck',iconSize:small?[31,19]:[42,26]});
  }
  let dispose;
  function stop() { dispose?.(); }
  function start(base, stripes) {
    stop();
    const box = document.createElement('dialog');
    box.className = 'drive-demo';
    box.setAttribute('aria-labelledby','drive-title');
    box.innerHTML = `<header><div><small>SÕIDUDEMO · KEILA</small><h2 id="drive-title">Haapsalu maantee</h2></div>
      <button type="button" data-stop>Lõpeta demo</button></header>
      <div class="drive-map"></div>
      <div class="drive-status">${['Sõidutee · Džiip','Kõnnitee · Hako'].map((name,i)=>`<div><b><i></i>${name}</b>
        <progress aria-label="${name}" max="100" value="0"></progress><span></span></div>`).join('')}</div>
      <footer><button type="button" class="pri" data-pause>Paus</button><button type="button" data-reset>Algusest</button>
      <select aria-label="Demo kiirus"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option></select>
      <small>Näidissõit ei muuda tööde seisu ega GPS-andmeid.</small></footer>`;
    document.body.append(box);
    box.showModal();
    const find = s => box.querySelector(s);
    const map = L.map(find('.drive-map'), {zoomSnap:.1, maxZoom:20, minZoom:15});
    map.createPane('map-background').style.zIndex = 200;
    base.addTo(map);
    map.attributionControl.addAttribution('Teed © Maa- ja Ruumiamet, ETAK');
    const fit = () => {
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(routes.flat()), {padding:[36,34], animate:false});
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(find('.drive-map'));
    const tracks = routes.map((path,i) => {
      const row = box.querySelectorAll('.drive-status > div')[i];
      const points = path.map(p=>L.latLng(p));
      const dist = [0];
      points.slice(1).forEach((p,j)=>dist.push(dist[j]+points[j].distanceTo(p)));
      const size = map.getSize().x < 500 ? (i ? 6 : 7) : (i ? 9 : 11);
      const style = {interactive:false,smoothFactor:0};
      L.polyline(path,{...style,color:'white',weight:size+3}).addTo(map);
      L.polyline(path,{...style,color:'#11964c',weight:size}).addTo(map);
      const trail = L.polyline([],{...style,color:'#075e33',weight:size}).addTo(map);
      if (i) stripes(path,size,1,map);
      const marker = L.marker(points[0],{icon:vehicle(i),interactive:false,keyboard:false}).addTo(map);
      const speed = i ? 12 : 22;
      const total = dist.at(-1);
      return time => {
        const d = Math.min(total,time*speed/3.6);
        const j = dist.findIndex((v,k)=>k && v>=d);
        const t = (d-dist[j-1])/(dist[j]-dist[j-1]);
        const a = points[j-1], b = points[j];
        const p = L.latLng(a.lat+(b.lat-a.lat)*t,a.lng+(b.lng-a.lng)*t);
        marker.setLatLng(p);
        marker.getElement().firstChild.style.transform = 'rotate('+Math.atan2(a.lat-b.lat,(b.lng-a.lng)*Math.cos(a.lat*Math.PI/180))+'rad)';
        trail.setLatLngs([...points.slice(0,j),p]);
        const pct = Math.floor(d/total*100);
        row.querySelector('progress').value = pct;
        row.querySelector('span').textContent = (d===total?'Tehtud':speed+' km/h')+' · '+pct+'%';
        return d===total;
      };
    });
    let time=0, frame, last, done=false, paused=false;
    const pause = find('[data-pause]');
    function tick(now) {
      if (last!=null) time += Math.min(250,now-last)*Number(find('select').value)/1000;
      last = now;
      done = tracks.map(draw=>draw(time)).every(Boolean);
      if (done) pause.textContent='Sõida uuesti';
      else frame=requestAnimationFrame(tick);
    }
    function restart() {
      cancelAnimationFrame(frame);
      time=0; last=null; paused=false; pause.textContent='Paus';
      fit(); tick(performance.now());
    }
    pause.onclick=()=>{
      if (done) return restart();
      paused=!paused;
      pause.textContent=paused?'Jätka':'Paus';
      if (paused) cancelAnimationFrame(frame);
      else { last=null; tick(performance.now()); }
    };
    dispose=()=>{
      dispose=null;
      cancelAnimationFrame(frame);
      resize.disconnect();
      map.remove();
      box.close(); box.remove();
    };
    find('[data-stop]').onclick=stop;
    box.oncancel=e=>{ e.preventDefault(); stop(); };
    find('[data-reset]').onclick=restart;
    tick(performance.now());
  }
  root.RPETOO_DEMO = {start,stop};
})(window);
