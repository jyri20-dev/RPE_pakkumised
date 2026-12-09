// Seaded-paneeli jaotised „Kaardi seaded“, „Diagnostika“ ja „Ajalugu“ (kaardimoodul „Kaart / Tööjaotus“).
// Registreerivad end: window.RPETOO_SETTINGS.{kaart,diag,ajalugu}; ühised klassid tulevad map.css „Seaded-paneel“ plokist.
(function () {
  'use strict';
  const R = (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {});

  // ---------- oma CSS (klassid stg-kk-) ----------
  if (!document.getElementById('stg-css-kaart')) {
    const st = document.createElement('style'); st.id = 'stg-css-kaart';
    st.textContent = `
.stg-kk-t{font-size:16px;margin:0 0 4px}
.stg-kk-fs{border:0;margin:14px 0 0;padding:0;min-width:0}
.stg-kk-fs>legend{padding:0;float:left;width:100%;margin:0 0 8px}
.stg-kk-fs>legend+*{clear:both}
.stg-kk-opts{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.stg-kk-opt{position:relative;display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line,#e3e6ea);border-radius:10px;padding:10px 12px;background:#fff;cursor:pointer;transition:border-color .15s,box-shadow .15s,background .15s}
.stg-kk-opt:hover{border-color:#cfc3b3;background:#fffdfa}
.stg-kk-opt.on{border-color:var(--or2,#e48d05);background:#fff8ea;box-shadow:0 0 0 2px #faa21c55}
.stg-kk-opt:focus-within{outline:3px solid var(--focus,#8a4f00);outline-offset:2px}
.stg-kk-opt input{margin-top:2px;flex:none}
.stg-kk-opt b{display:block;font-size:14px;line-height:1.3}
.stg-kk-opt small{display:block;color:var(--mut,#5b6573);font-size:12.5px;line-height:1.35;margin-top:2px}
.stg-kk-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.stg-kk-tags .stg-chip{font-size:11.5px;padding:1px 8px}
.stg-kk-ok{background:#e3f4e6;color:#1d5b2b}
.stg-kk-no{background:#fdeceb;color:#8f2a1b}
.stg-kk-wn{background:#fff1d6;color:#7a4a00}
.stg-kk-url{margin-top:12px;padding-top:12px;border-top:1px dashed var(--line,#e3e6ea)}
.stg-kk-hint{font-size:12.5px;color:var(--mut,#5b6573);margin:2px 0 0}
.stg-kk-bad{font-size:12.5px;color:#a3261a;margin:2px 0 0;font-weight:600}
.stg-kk-keys{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px}
.stg-kk-keys .stg-card{margin:0;display:flex;flex-direction:column;gap:8px}
.stg-kk-kh{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.stg-kk-kh b{font-size:15px}
.stg-kk-kr{display:flex;gap:8px;align-items:stretch}
.stg-kk-kr input{flex:1;min-width:0}
.stg-kk-kr input:not(:placeholder-shown){font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:.03em}
.stg-kk-kr button{flex:none;min-height:42px}
.stg-kk-lnk{font-size:13px;font-weight:600;color:var(--head,#592e01)}
.stg-kk-lnk:focus-visible,.stg-kk-opt input:focus-visible{outline:3px solid var(--focus,#8a4f00);outline-offset:2px}
.stg-kk-bar{position:sticky;bottom:-30px;margin:18px -8px -8px;padding:12px 8px;background:#fff;border-top:1px solid var(--line,#e3e6ea);box-shadow:0 -8px 12px -8px #0001;display:flex;align-items:center;gap:12px;flex-wrap:wrap;z-index:2}
.stg-kk-bar .stg-kk-msg{flex:1;min-width:160px;font-size:13.5px;color:var(--mut,#5b6573)}
.stg-kk-bar .stg-kk-msg.dirty{color:#7a4a00;font-weight:600}
.stg-kk-bar .stg-kk-msg.bad{color:#a3261a;font-weight:600}
/* diagnostika */
.stg-kk-sum{display:flex;align-items:center;gap:16px;border:1px solid;border-radius:12px;padding:16px 18px;flex-wrap:wrap}
.stg-kk-sum.ok{background:#eaf7ed;border-color:#a8d9b2}
.stg-kk-sum.warn{background:#fff6e0;border-color:#f0cf86}
.stg-kk-sum.bad{background:#fdeeec;border-color:#f1b5ad}
.stg-kk-sum.load{background:#f6f7f9;border-color:var(--line,#e3e6ea)}
.stg-kk-big{width:52px;height:52px;border-radius:50%;display:grid;place-items:center;font-size:28px;font-weight:700;flex:none;color:#fff}
.stg-kk-sum.ok .stg-kk-big{background:#2e7d3c}
.stg-kk-sum.warn .stg-kk-big{background:#c77600}
.stg-kk-sum.bad .stg-kk-big{background:#c0341d}
.stg-kk-sum.load .stg-kk-big{background:transparent}
.stg-kk-sum .stg-kk-st{flex:1;min-width:200px}
.stg-kk-sum h3{font-size:18px;margin:0 0 2px}
.stg-kk-sum p{margin:0;font-size:14px;color:#3d4550}
.stg-kk-spin{width:30px;height:30px;border-radius:50%;border:4px solid #d8dce2;border-top-color:var(--or2,#e48d05);animation:stg-kk-r .8s linear infinite;display:inline-block}
.stg-kk-spin.sm{width:14px;height:14px;border-width:2px;vertical-align:-2px}
@keyframes stg-kk-r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.stg-kk-spin{animation-duration:2.4s}}
.stg-kk-note{margin:12px 0 0;padding:10px 14px;border-radius:10px;font-size:14px;background:#eef6ff;border:1px solid #c5dcf5;color:#1f4a78}
.stg-kk-svcs{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px}
.stg-kk-svc{display:grid;grid-template-columns:34px 1fr auto;gap:12px;align-items:start;border:1px solid var(--line,#e3e6ea);border-left-width:4px;border-radius:10px;padding:10px 14px;background:#fff}
.stg-kk-svc.ok{border-left-color:#2e7d3c}.stg-kk-svc.warn{border-left-color:#c77600}.stg-kk-svc.bad{border-left-color:#c0341d}
.stg-kk-dot{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-size:16px;font-weight:700;color:#fff;margin-top:1px}
.ok>.stg-kk-dot{background:#2e7d3c}.warn>.stg-kk-dot{background:#c77600}.bad>.stg-kk-dot{background:#c0341d}
.stg-kk-svc b{font-size:14.5px}
.stg-kk-w{display:inline-block;margin-left:8px;font-size:12px;font-weight:700;padding:1px 8px;border-radius:999px}
.ok .stg-kk-w{background:#e3f4e6;color:#1d5b2b}.warn .stg-kk-w{background:#fff1d6;color:#7a4a00}.bad .stg-kk-w{background:#fdeceb;color:#8f2a1b}
.stg-kk-svc p{margin:3px 0 0;font-size:13.5px;color:#3d4550;overflow-wrap:anywhere}
.stg-kk-svc code{font-size:12px;background:#f1f2f4;border-radius:4px;padding:0 5px;overflow-wrap:anywhere}
.stg-kk-ms{font-size:13px;font-variant-numeric:tabular-nums;color:var(--mut,#5b6573);white-space:nowrap;padding-top:2px}
.stg-kk-logh{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:20px 0 8px}
.stg-kk-logh .stg-h{margin:0}
.stg-kk-logpre{margin:0;max-height:240px;overflow:auto;background:#1e2227;color:#d7dce2;border-radius:10px;padding:10px 12px;font:12px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.stg-kk-logpre .e{color:#ff9d8f}
.stg-kk-ck{display:inline-flex;align-items:center;gap:6px;font-size:13px}
/* ajalugu */
.stg-kk-hb{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.stg-kk-hb input[type=search]{flex:1;min-width:200px;max-width:420px}
.stg-kk-cnt{font-size:13px;color:var(--mut,#5b6573)}
.stg-kk-day{margin:18px 0 6px;display:flex;align-items:baseline;gap:10px;position:sticky;top:-22px;background:#fff;padding:6px 0;z-index:1}
.stg-kk-day h3{font-size:16px;margin:0}
.stg-kk-day span{font-size:13px;color:var(--mut,#5b6573)}
.stg-kk-tl{list-style:none;margin:0 0 0 6px;padding:0 0 0 18px;border-left:2px solid #e3e6ea}
.stg-kk-ev{position:relative;padding:8px 0 10px;display:grid;grid-template-columns:48px 1fr;gap:10px}
.stg-kk-ev::before{content:"";position:absolute;left:-25px;top:15px;width:10px;height:10px;border-radius:50%;background:#fff;border:2px solid var(--or2,#e48d05)}
.stg-kk-tm{font-size:13px;font-variant-numeric:tabular-nums;color:var(--mut,#5b6573);padding-top:1px}
.stg-kk-ev b{font-size:14.5px}
.stg-kk-ev .i{font-size:14px;color:#3d4550;overflow-wrap:anywhere}
.stg-kk-ev .k{font-size:12.5px;color:var(--mut,#5b6573);margin-left:8px;font-weight:400}
.stg-kk-ev mark{background:#ffe9a8;color:inherit;border-radius:3px}
.stg-kk-more{display:flex;justify-content:center;margin:14px 0 4px}
@media (max-width:760px){
  .stg-kk-opts,.stg-kk-keys{grid-template-columns:1fr}
  .stg-kk-svc{grid-template-columns:30px 1fr}
  .stg-kk-ms{grid-column:2;padding:0}
  .stg-kk-sum{padding:14px}
  .stg-kk-ev{grid-template-columns:42px 1fr;gap:8px}
  .stg-kk-bar{bottom:-24px}
  .stg-kk-day{top:-16px}
}`;
    document.head.appendChild(st);
  }

  // ---------- ühised abid ----------
  const enc = encodeURIComponent;
  const MON = ['jaan', 'veebr', 'märts', 'apr', 'mai', 'juuni', 'juuli', 'aug', 'sept', 'okt', 'nov', 'dets'];
  const WD = ['pühapäev', 'esmaspäev', 'teisipäev', 'kolmapäev', 'neljapäev', 'reede', 'laupäev'];
  const z2 = n => String(n).padStart(2, '0');
  const dayKey = d => `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}`;
  const hhmm = d => `${z2(d.getHours())}:${z2(d.getMinutes())}`;
  const dateEt = d => `${d.getDate()}. ${MON[d.getMonth()]} ${d.getFullYear()}`;
  async function copyText(text, ctx) {
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) { ok = false; }
    if (!ok) {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove();
    }
    ctx.toast(ok ? 'Kopeeritud' : 'Kopeerimine ei õnnestunud. Vali tekst ja kopeeri käsitsi.');
  }

  // ================= 1. KAARDI SEADED =================
  const BASE_DESC = {
    maaamet: 'Eesti ametlik tänavakaart. Kiire ja täpne, soovitatud vaikimisi.',
    foto: 'Õhufoto koos tänavanimedega. Sobib objektide täpseks vaatamiseks.',
    carto: 'Neutraalne tänavakaart (OpenStreetMap), hästi loetav.',
    cartol: 'Väga hele ja vaikne taust, millel lõikude värvid paistavad selgelt.',
    esri_sat: 'Satelliidipilt ilma tänavanimedeta.',
    maptiler: 'Selge ja puhas tänavakaart.',
    stadia: 'Rahulik, kontrastne tänavakaart.',
    here: 'Detailne tänavakaart, hea ka linnades.',
    thunderforest: 'Atlase stiilis kaart reljeefi ja teedega.',
    mapbox: 'Mapboxi tänavakaart.',
    oma: 'Oma plaadiserver, aadress kujul https://…/{z}/{x}/{y}.png.'
  };
  const URL_RE = /^https:\/\/.+\{z\}.+\{x\}.+\{y\}/;

  R.kaart = {
    title: 'Kaardi seaded', icon: '🗺',
    desc: 'Vaikimisi taustakaart (kehtib kõigile, ka avalikule kaardile) ja kaarditeenuste API võtmed.',
    count: () => '',
    render(host, ctx) {
      const box = document.createElement('div'); host.innerHTML = ''; host.appendChild(box);
      const E = ctx.E, D = ctx.D() || {};
      const cur = D.kaart || { taust: 'maaamet', url: '' };
      const bases = D.taustad || [], keys = D.votmed || [];
      if (!bases.length) { box.innerHTML = '<p class="stg-empty">Taustakaartide nimekirja ei saanud laadida.</p>'; return; }
      const orig = { taust: cur.taust || 'maaamet', url: cur.url || '', keys: {} };
      keys.forEach(k => { orig.keys[k.id] = k.voti || ''; });
      const st = { taust: orig.taust, url: orig.url, keys: { ...orig.keys }, busy: false };
      const baseBy = id => bases.find(b => b.id === id);
      const keyName = id => (keys.find(k => k.id === id) || {}).nimi || id;
      const hasKey = id => !!(st.keys[id] || '').trim();

      const opt = b => {
        const need = b.g === 'voti' && !b.oma;
        const tags = b.oma ? '<span class="stg-chip">Oma server</span>' : need
          ? `<span class="stg-chip stg-kk-wn">API võti vajalik</span><span class="stg-chip ${hasKey(b.v) ? 'stg-kk-ok' : 'stg-kk-no'}" data-kt="${E(b.v)}">${hasKey(b.v) ? '✓ Võti olemas' : 'Võti puudub'}</span>`
          : '<span class="stg-chip stg-kk-ok">Tasuta</span>';
        return `<label class="stg-kk-opt${st.taust === b.id ? ' on' : ''}" data-b="${E(b.id)}"><input type="radio" name="kk_taust" value="${E(b.id)}"${st.taust === b.id ? ' checked' : ''}><span><b>${E(b.nimi)}</b><small>${E(BASE_DESC[b.id] || '')}</small><span class="stg-kk-tags">${tags}</span></span></label>`;
      };
      const free = bases.filter(b => b.g !== 'voti' && !b.oma), paid = bases.filter(b => b.g === 'voti' && !b.oma), own = bases.filter(b => b.oma);
      const grp = (title, list) => list.length ? `<fieldset class="stg-kk-fs"><legend class="stg-h" style="margin:0 0 8px">${E(title)}</legend><div class="stg-kk-opts">${list.map(opt).join('')}</div></fieldset>` : '';

      box.innerHTML = `
        <section class="stg-card" aria-labelledby="kk_h1">
          <h3 class="stg-kk-t" id="kk_h1">Taustakaart</h3>
          <p class="stg-note" style="margin:0">Valitud kaart on vaikimisi taust kõigile kasutajatele, ka avalikul kaardil. Kui kaart ei lae, vahetub see automaatselt CARTO varukaardile.</p>
          ${grp('Tasuta kaardid', free)}${grp('Vajavad API võtit', paid)}${grp('Oma server', own)}
          <div class="stg-kk-url" id="kk_urlw" hidden>
            <label class="stg-field"><span>Oma kaardiserveri URL</span><input id="kk_url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…/{z}/{x}/{y}.png" value="${E(st.url)}" aria-describedby="kk_urlh"></label>
            <p class="stg-kk-hint" id="kk_urlh">Peab algama https:// ja sisaldama {z}, {x} ja {y}.</p>
          </div>
        </section>
        <h3 class="stg-h">API võtmed</h3>
        <p class="stg-note" style="margin:0 0 10px">Üks võti kehtib kõigile sama teenuse kaartidele. Võti salvestatakse serveris ja siin näidatakse seda maskeeritult. Kaardiplaatide laadimiseks vajab võtit ka brauser, seega piira see teenusepakkuja juures oma aadressiga. Maa-ameti, CARTO ja Esri kaardid ei vaja võtit. Tühi väli kustutab võtme.</p>
        <div class="stg-kk-keys">${keys.map(k => {
          const users = bases.filter(b => b.v === k.id).map(b => b.nimi);
          return `<section class="stg-card" data-k="${E(k.id)}" aria-labelledby="kk_kn_${E(k.id)}">
            <div class="stg-kk-kh"><b id="kk_kn_${E(k.id)}">${E(k.nimi)}</b><span class="stg-chip" data-ks></span></div>
            <p class="stg-kk-hint" style="margin:0">${E(k.info || '')}${users.length ? `<br>Kasutab: ${users.map(E).join(', ')}` : ''}</p>
            <div class="stg-kk-kr"><input type="password" autocomplete="off" spellcheck="false" data-vk="${E(k.id)}" value="${E(st.keys[k.id])}" placeholder="Kleebi võti siia" aria-label="${E(k.nimi)} API võti"><button type="button" data-clr="${E(k.id)}" class="stg-dang" aria-label="Eemalda ${E(k.nimi)} võti">Eemalda</button></div>
            ${k.reg ? `<a class="stg-kk-lnk" href="${E(k.reg)}" target="_blank" rel="noopener noreferrer">Hangi võti ↗<span style="position:absolute;left:-9999px"> (avaneb uues aknas)</span></a>` : ''}
          </section>`;
        }).join('') || '<p class="stg-empty">API võtmeid pole vaja seadistada.</p>'}</div>
        <div class="stg-kk-bar"><span class="stg-kk-msg" id="kk_msg" role="status" aria-live="polite"></span><button type="button" id="kk_rst" hidden>Tühista muudatused</button><button type="button" class="pri" id="kk_save" disabled>Salvesta</button></div>`;

      const q = s => box.querySelector(s), qa = s => [...box.querySelectorAll(s)];
      function problem() {
        const b = baseBy(st.taust); if (!b) return 'Vali taustakaart.';
        if (b.oma && !URL_RE.test(st.url.trim())) return 'Sisesta oma kaardiserveri URL (https://…/{z}/{x}/{y}).';
        if (b.g === 'voti' && !b.oma && !hasKey(b.v)) return `Taustaks „${b.nimi}“ lisa enne ${keyName(b.v)} API võti.`;
        return '';
      }
      const isDirty = () => st.taust !== orig.taust || (baseBy(st.taust) && baseBy(st.taust).oma && st.url !== orig.url) || keys.some(k => (st.keys[k.id] || '') !== orig.keys[k.id]);
      function sync() {
        qa('.stg-kk-opt').forEach(l => l.classList.toggle('on', l.dataset.b === st.taust));
        const b = baseBy(st.taust), oma = !!(b && b.oma);
        q('#kk_urlw').hidden = !oma;
        const uBad = oma && st.url.trim() && !URL_RE.test(st.url.trim());
        const uh = q('#kk_urlh'); uh.className = uBad ? 'stg-kk-bad' : 'stg-kk-hint'; uh.textContent = uBad ? 'URL peab algama https:// ja sisaldama {z}, {x} ja {y}.' : 'Peab algama https:// ja sisaldama {z}, {x} ja {y}.';
        q('#kk_url').setAttribute('aria-invalid', uBad ? 'true' : 'false');
        qa('[data-kt]').forEach(c => { const on = hasKey(c.dataset.kt); c.textContent = on ? '✓ Võti olemas' : 'Võti puudub'; c.className = 'stg-chip ' + (on ? 'stg-kk-ok' : 'stg-kk-no'); });
        keys.forEach(k => {
          const card = q(`[data-k="${k.id}"]`), chip = card.querySelector('[data-ks]'), now = (st.keys[k.id] || ''), was = orig.keys[k.id];
          let txt, cls;
          if (!now.trim() && was) { txt = 'Eemaldatakse salvestamisel'; cls = 'stg-kk-wn'; }
          else if (!now.trim()) { txt = 'Puudub'; cls = 'stg-kk-no'; }
          else if (now !== was) { txt = 'Uus võti, salvestamata'; cls = 'stg-kk-wn'; }
          else { txt = '✓ Võti olemas'; cls = 'stg-kk-ok'; }
          chip.textContent = txt; chip.className = 'stg-chip ' + cls;
          card.querySelector('[data-clr]').disabled = !now;
        });
        const d = isDirty(), p = problem(), msg = q('#kk_msg');
        q('#kk_save').disabled = st.busy || !d || !!p; q('#kk_rst').hidden = !d || st.busy;
        msg.className = 'stg-kk-msg' + (d && p ? ' bad' : d ? ' dirty' : '');
        msg.textContent = st.busy ? 'Salvestan…' : d ? (p || 'Salvestamata muudatused') : 'Muudatusi pole';
      }
      box.addEventListener('change', e => { if (e.target.name === 'kk_taust') { st.taust = e.target.value; sync(); } });
      box.addEventListener('input', e => {
        const t = e.target;
        if (t.id === 'kk_url') st.url = t.value;
        else if (t.dataset && t.dataset.vk) st.keys[t.dataset.vk] = t.value;
        else return;
        sync();
      });
      box.addEventListener('focusin', e => { const t = e.target; if (t.dataset && t.dataset.vk && t.value.startsWith('••••')) t.select(); });
      box.addEventListener('click', e => {
        const c = e.target.closest('[data-clr]');
        if (c) { const i = q(`[data-vk="${c.dataset.clr}"]`); i.value = ''; st.keys[c.dataset.clr] = ''; sync(); i.focus(); }
      });
      q('#kk_rst').onclick = () => { ctx.rerender(); };
      q('#kk_save').onclick = async () => {
        if (st.busy || problem() || !isDirty()) return;
        st.busy = true; sync(); q('#kk_save').textContent = 'Salvestan…';
        try {
          const votmed = {}; keys.forEach(k => { votmed[k.id] = (st.keys[k.id] || '').trim(); });
          await ctx.J('kaardiseaded', { taust: st.taust, url: st.url.trim(), votmed });
          try { localStorage.removeItem('rpe_taust'); } catch (er) { /* privaatrežiim */ }
          await ctx.changed();
          // rakenda uus vaikimisi taust kaardil kohe (isiklik valik on eemaldatud, seega kehtib serveri vaikimisi)
          try { const t = (ctx.D() || {}).taust; if (ctx.fn && ctx.fn.switchBase && t) { ctx.fn.switchBase(t.id); localStorage.removeItem('rpe_taust'); } } catch (er) { /* kaart pole avatud */ }
          ctx.toast('Kaardi seaded salvestatud');
          ctx.rerender();
        } catch (er) {
          st.busy = false; q('#kk_save').textContent = 'Salvesta'; sync();
          const m = q('#kk_msg'); m.className = 'stg-kk-msg bad'; m.textContent = 'Salvestamine ebaõnnestus: ' + (er && er.message || er);
          ctx.toast(er && er.message || 'Salvestamine ebaõnnestus');
        }
      };
      sync();
    }
  };

  // ================= 2. DIAGNOSTIKA =================
  function humanErr(raw) {
    const s = String(raw || '');
    if (!s) return '';
    if (/aegus/i.test(s) && /Vastus/.test(s)) return 'Server ei vastanud 10 sekundi jooksul.';
    if (/ENOTFOUND|EAI_AGAIN/.test(s)) return 'Serveri nime ei leitud. Kontrolli, kas serveril (NAS-il) on internetiühendus.';
    if (/ECONNREFUSED/.test(s)) return 'Server keeldus ühendusest.';
    if (/ECONNRESET|UND_ERR_SOCKET|socket hang up/i.test(s)) return 'Ühendus katkes poole pealt.';
    if (/ETIMEDOUT|CONNECT_TIMEOUT|EHOSTUNREACH|ENETUNREACH/.test(s)) return 'Serveriga ei saanud ühendust (aegus või võrk puudub).';
    if (/CERT|SSL|TLS|SELF_SIGNED/i.test(s)) return 'Turvalise ühenduse (sertifikaadi) viga.';
    if (/HTTP 429/.test(s)) return 'Server on ülekoormatud (HTTP 429). Proovi mõne minuti pärast uuesti.';
    if (/HTTP 5\d\d/.test(s)) return 'Teenuse server tõrgub (' + (s.match(/HTTP 5\d\d/) || [''])[0] + ').';
    if (/HTTP 4\d\d/.test(s)) return 'Teenus keeldus päringust (' + (s.match(/HTTP 4\d\d/) || [''])[0] + ').';
    if (/fetch failed/i.test(s)) return 'Ühendus teenusega ebaõnnestus.';
    return '';
  }

  R.diag = {
    title: 'Diagnostika', icon: '🩺',
    desc: 'Kontrollib, kas kaardiandmete teenused (teed, kohaotsing, taustakaart, ilm) vastavad.',
    count: () => '',
    render(host, ctx) {
      const box = document.createElement('div'); host.innerHTML = ''; host.appendChild(box);
      const E = ctx.E, X = ctx.X;
      let run = 0, logTxt = null, logOnly = false;
      box.innerHTML = `<div id="dg_sum"></div><div id="dg_note"></div><ul class="stg-kk-svcs" id="dg_list" aria-label="Teenuste olek"></ul><div id="dg_log"></div>`;
      const sum = box.querySelector('#dg_sum'), note = box.querySelector('#dg_note'), list = box.querySelector('#dg_list'), logBox = box.querySelector('#dg_log');
      const sumHtml = (cls, big, title, sub, busy) => `<div class="stg-kk-sum ${cls}"${busy ? ' aria-busy="true"' : ''}><div class="stg-kk-big" aria-hidden="true">${big}</div><div class="stg-kk-st" role="status" aria-live="polite"><h3>${E(title)}</h3><p>${E(sub)}</p></div><button type="button" id="dg_re"${busy ? ' disabled' : ''}>${busy ? '<span class="stg-kk-spin sm" aria-hidden="true"></span> Kontrollin…' : 'Kontrolli uuesti'}</button></div>`;

      function showResult(r) {
        const rows = r.read || [];
        const ov = rows.filter(x => /^OpenStreetMap/.test(x.nimi)), okOv = ov.filter(x => x.ok).length;
        const etakOk = rows.some(x => /ETAK/.test(x.nimi) && x.ok);
        // kui vähemalt üks OpenStreetMapi server vastab, on teiste mittevastamine ainult hoiatus
        const lv = x => x.ok ? 'ok' : (/^OpenStreetMap/.test(x.nimi) && okOv ? 'warn' : 'bad');
        const bad = rows.filter(x => lv(x) === 'bad'), warn = rows.filter(x => lv(x) === 'warn'), okN = rows.filter(x => x.ok).length;
        const when = new Date(), t = `${z2(when.getHours())}:${z2(when.getMinutes())}:${z2(when.getSeconds())}`;
        if (!rows.length) sum.innerHTML = sumHtml('warn', '!', 'Teenuseid ei leitud', 'Server ei andnud kontrollitavate teenuste nimekirja.', false);
        else if (bad.length) sum.innerHTML = sumHtml('bad', '✕', bad.length === 1 ? 'Üks teenus ei vasta' : `${bad.length} teenust ei vasta`, `${okN} / ${rows.length} teenust töötab. Kontrollitud kell ${t}.`, false);
        else if (warn.length) sum.innerHTML = sumHtml('warn', '!', 'Kaart töötab, varuserver ei vasta', `${okN} / ${rows.length} teenust vastab. Kontrollitud kell ${t}.`, false);
        else sum.innerHTML = sumHtml('ok', '✓', 'Kõik teenused töötavad', `${okN} / ${rows.length} teenust vastab. Kontrollitud kell ${t}.`, false);
        let n = '';
        if (etakOk && ov.length && !okOv) n = 'Teed tulevad Maa- ja Ruumiameti ETAK-ist ja töötavad. OpenStreetMap (kõnniteed, parklad, peatused) ei vasta praegu, proovi neid mõne minuti pärast uuesti.';
        else if (ov.length > 1 && okOv) n = `Kaardiandmed töötavad: ${okOv} / ${ov.length} OpenStreetMapi serverist vastab. Rakendus kasutab töötavat serverit automaatselt, midagi pole vaja teha.`;
        else if (ov.length > 1) n = 'Ükski OpenStreetMapi andmeserver ei vasta. Proovi mõne minuti pärast uuesti.';
        note.innerHTML = n ? `<p class="stg-kk-note" role="${okOv || etakOk ? 'status' : 'alert'}">${E(n)}</p>` : '';
        const word = { ok: 'Korras', warn: 'Varu ei vasta', bad: 'Viga' }, mark = { ok: '✓', warn: '!', bad: '✕' };
        list.innerHTML = [...rows].sort((a, b) => ['bad', 'warn', 'ok'].indexOf(lv(a)) - ['bad', 'warn', 'ok'].indexOf(lv(b))).map(x => {
          const l = lv(x), h = l === 'ok' ? '' : humanErr(x.viga);
          const expl = l === 'ok' ? (x.viga ? E(x.viga) : 'Vastab ootuspäraselt.') : (h ? `${E(h)}${x.viga && h !== x.viga ? `<br><small>Tehniline info: <code>${E(x.viga)}</code></small>` : ''}` : (x.viga ? `<code>${E(x.viga)}</code>` : 'Põhjus pole teada.'));
          return `<li class="stg-kk-svc ${l}"><span class="stg-kk-dot" aria-hidden="true">${mark[l]}</span><div><b>${E(x.nimi)}</b><span class="stg-kk-w">${word[l]}</span><p>${expl}</p></div><span class="stg-kk-ms">${Number(x.ms) || 0} ms</span></li>`;
        }).join('');
      }

      async function check() {
        const my = ++run;
        sum.innerHTML = sumHtml('load', '<span class="stg-kk-spin" aria-hidden="true"></span>', 'Kontrollin kaarditeenuseid…', 'See võtab kuni 10 sekundit.', true);
        note.innerHTML = ''; list.innerHTML = '';
        const area = ctx.S && ctx.S.piirkond;
        try {
          const r = await ctx.J('diagnostika' + (area ? '?piirkond=' + enc(area) : ''));
          if (my !== run || !box.isConnected) return;
          showResult(r);
        } catch (e) {
          if (my !== run || !box.isConnected) return;
          sum.innerHTML = sumHtml('bad', '✕', 'Diagnostikat ei saanud käivitada', (e && e.message) || 'Tundmatu viga', false);
        }
        bindRe(); loadLog();
      }
      function bindRe() { const b = box.querySelector('#dg_re'); if (b) b.onclick = check; }

      // kaardi logi: serveri logi read, mis sisaldavad „[kaart]“ (lõpp-punkt on ainult administraatorile)
      function drawLog() {
        if (logTxt === null) { logBox.innerHTML = ''; return; }
        const all = logTxt.split('\n').filter(l => l.includes('[kaart]'));
        const isErr = l => /VIGA/.test(l);
        const lines = all.filter(l => !logOnly || isErr(l)).slice(-60);
        logBox.innerHTML = `<div class="stg-kk-logh"><h3 class="stg-h">Kaardi logi</h3><div class="stg-actions"><label class="stg-kk-ck"><input type="checkbox" id="lg_err"${logOnly ? ' checked' : ''}> Ainult vead</label><button type="button" id="lg_cp"${lines.length ? '' : ' disabled'}>Kopeeri logi</button></div></div>
          ${lines.length ? `<pre class="stg-kk-logpre" tabindex="0" aria-label="Kaardi logi, viimased ${lines.length} rida">${lines.map(l => isErr(l) ? `<span class="e">${E(l)}</span>` : E(l)).join('\n')}</pre>` : `<p class="stg-empty">${all.length ? 'Vigu ei leitud.' : 'Kaardi logikirjeid pole veel.'}</p>`}`;
        const pre = logBox.querySelector('pre'); if (pre) pre.scrollTop = pre.scrollHeight;
        logBox.querySelector('#lg_err').onchange = e => { logOnly = e.target.checked; drawLog(); const c = logBox.querySelector('#lg_err'); if (c) c.focus(); };
        logBox.querySelector('#lg_cp').onclick = () => copyText(lines.join('\n'), ctx);
      }
      async function loadLog() {
        try { const r = await X.api('logi/server'); if (!box.isConnected) return; logTxt = String(r.tekst || ''); } catch (e) { logTxt = null; }
        if (box.isConnected) drawLog();
      }
      check();
    }
  };

  // ================= 3. AJALUGU =================
  const PAGE = 100;
  R.ajalugu = {
    title: 'Ajalugu', icon: '🕘',
    desc: 'Viimased muudatused tööjaotuses: kes, mida ja millal tegi.',
    count: () => '',
    async render(host, ctx) {
      const box = document.createElement('div'); host.innerHTML = ''; host.appendChild(box);
      const E = ctx.E;
      box.innerHTML = '<p class="stg-note" role="status"><span class="stg-kk-spin sm" aria-hidden="true"></span> Laen ajalugu…</p>';
      let items;
      try { const r = await ctx.J('ajalugu'); items = (r.ajalugu || []).map(h => ({ ...h, d: new Date(h.t) })); }
      catch (e) { if (box.isConnected) box.innerHTML = `<p class="stg-empty">Ajalugu ei laadinud: ${E(e && e.message || e)}</p>`; return; }
      if (!box.isConnected) return;
      items.sort((a, b) => (isNaN(b.d) ? 0 : b.d) - (isNaN(a.d) ? 0 : a.d));
      if (!items.length) { box.innerHTML = '<p class="stg-empty">Muudatusi pole veel tehtud.</p>'; return; }
      let q = '', shown = PAGE;
      box.innerHTML = `<div class="stg-kk-hb"><input type="search" id="hi_q" placeholder="Otsi tegevust, infot või kasutajat" aria-label="Otsi ajaloost" autocomplete="off"><button type="button" id="hi_r">Värskenda</button><span class="stg-kk-cnt" id="hi_c" role="status" aria-live="polite"></span></div><div id="hi_l"></div>`;
      const listEl = box.querySelector('#hi_l'), cnt = box.querySelector('#hi_c');
      const now = new Date(), tk = dayKey(now), yk = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
      const hl = (s, toks) => {
        let out = E(s);
        for (const t of toks) { if (!t) continue; const re = new RegExp(E(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); out = out.replace(re, m => `<mark>${m}</mark>`); }
        return out;
      };
      function draw() {
        const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
        const flt = toks.length ? items.filter(h => { const s = `${h.tegevus} ${h.info} ${h.kes}`.toLowerCase(); return toks.every(t => s.includes(t)); }) : items;
        const part = flt.slice(0, shown);
        cnt.textContent = toks.length ? `Leitud ${flt.length} / ${items.length}` : `${items.length} kirjet`;
        if (!flt.length) { listEl.innerHTML = '<p class="stg-empty">Otsingule ei vastanud ükski kirje.</p>'; return; }
        const groups = []; let last = null;
        for (const h of part) {
          const k = isNaN(h.d) ? '?' : dayKey(h.d);
          if (!last || last.k !== k) { last = { k, d: h.d, items: [] }; groups.push(last); }
          last.items.push(h);
        }
        listEl.innerHTML = groups.map(g => {
          const valid = g.k !== '?', title = !valid ? 'Aeg teadmata' : g.k === tk ? 'Täna' : g.k === yk ? 'Eile' : dateEt(g.d);
          const sub = !valid ? '' : (g.k === tk || g.k === yk) ? dateEt(g.d) : WD[g.d.getDay()];
          return `<div class="stg-kk-day"><h3>${E(title)}</h3>${sub ? `<span>${E(sub)}</span>` : ''}</div><ul class="stg-kk-tl">${g.items.map(h => `<li class="stg-kk-ev"><span class="stg-kk-tm">${isNaN(h.d) ? '–' : hhmm(h.d)}</span><div><b>${hl(h.tegevus || '', toks)}</b><span class="k">· ${hl(h.kes || 'Tundmatu', toks)}</span>${h.info ? `<div class="i">${hl(h.info, toks)}</div>` : ''}</div></li>`).join('')}</ul>`;
        }).join('') + (flt.length > shown ? `<div class="stg-kk-more"><button type="button" id="hi_m">Näita rohkem (${Math.min(PAGE, flt.length - shown)} kirjet)</button></div>` : '');
        const m = listEl.querySelector('#hi_m'); if (m) m.onclick = () => { shown += PAGE; draw(); };
      }
      box.querySelector('#hi_q').oninput = e => { q = e.target.value; shown = PAGE; draw(); };
      box.querySelector('#hi_r').onclick = () => ctx.rerender();
      draw();
    }
  };
})();
