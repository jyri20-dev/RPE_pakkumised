// Seaded-paneeli jaotised „Kaardi seaded“, „Diagnostika“ ja „Ajalugu“ (kaardimoodul „Kaart / Tööjaotus“).
// Registreerivad end: window.RPETOO_SETTINGS.{kaart,diag,ajalugu}; ühised klassid tulevad map.css „Seaded-paneel“ plokist.
(function () {
  'use strict';
  const R = (window.RPETOO_SETTINGS = window.RPETOO_SETTINGS || {});

  // ---------- oma CSS (klassid stg-kk-) ----------
  if (!document.getElementById('stg-css-kaart')) {
    const st = document.createElement('style'); st.id = 'stg-css-kaart';
    st.textContent = `
/* kaardi seaded: eelvaate-kaardid */
.stg-kk-hero{display:grid;grid-template-columns:168px 1fr auto;gap:18px;align-items:center;padding:16px 18px;border-radius:16px;color:#fff;background:linear-gradient(120deg,#1d1409 0%,#3d2306 55%,#6b3d06 100%);box-shadow:0 14px 28px -16px #3d2306}
.stg-kk-hp{aspect-ratio:16/10;border-radius:10px;overflow:hidden;border:2px solid #ffffff55;background:#222}
.stg-kk-hp svg,.stg-kk-pv svg{display:block;width:100%;height:100%}
.stg-kk-hl{display:inline-block;font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#ffc766}
.stg-kk-hero h3{margin:3px 0 2px;font-size:22px;line-height:1.2;color:#fff}
.stg-kk-hero h3 small{font-size:14px;font-weight:600;color:#e9d9c0;margin-left:4px}
.stg-kk-hero p{margin:0;font-size:13.5px;color:#e9dcc8;max-width:52ch}
.stg-kk-newl{margin-top:8px!important;font-size:14px!important;color:#fff!important}
.stg-kk-newl b{background:#ffb43a;color:#2b1a05;border-radius:6px;padding:1px 8px}
.stg-kk-pill{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:7px 14px;font-size:13.5px;font-weight:800;white-space:nowrap;border:2px solid transparent}
.stg-kk-pill.dirty{background:#ffd25a;color:#3a2600;border-color:#fff3c4}
.stg-kk-pill.ok{background:#ffffff1f;color:#fff;border-color:#ffffff40}
.stg-kk-flash{display:flex;align-items:center;gap:14px;margin:12px 0 0;padding:12px 16px;border-radius:12px;background:#168a3a;color:#fff;border:2px solid #0e6a2a;animation:stg-kk-in .35s ease-out}
.stg-kk-flash .ic{width:34px;height:34px;border-radius:50%;background:#fff;color:#168a3a;display:grid;place-items:center;font-size:20px;font-weight:900;flex:none}
.stg-kk-flash b{display:block;font-size:17px}
.stg-kk-flash span{font-size:13.5px;opacity:.95}
@keyframes stg-kk-in{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
.stg-kk-sh{display:flex;align-items:center;gap:12px;margin:26px 0 12px}
.stg-kk-sh .n{width:34px;height:34px;border-radius:50%;background:#e48d05;color:#2b1a05;display:grid;place-items:center;font-weight:900;font-size:17px;flex:none}
.stg-kk-sh h3{margin:0;font-size:20px;line-height:1.2}
.stg-kk-sh p{margin:1px 0 0;font-size:13px;color:var(--mut,#5b6573)}
.stg-kk-sh .r{margin-left:auto;font-size:13px;font-weight:700;background:#f1f2f4;border-radius:999px;padding:3px 12px;white-space:nowrap}
.stg-kk-lead{margin:0 0 4px;font-size:13.5px;color:#3d4550;max-width:70ch}
.stg-kk-fs{border:0;margin:16px 0 0;padding:0;min-width:0}
.stg-kk-fs>legend{padding:0;float:left;width:100%;margin:0 0 10px;display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#4a3a22}
.stg-kk-fs>legend::after{content:"";flex:1;height:2px;background:linear-gradient(90deg,#e9d6b4,transparent)}
.stg-kk-fs>legend+*{clear:both}
.stg-kk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:14px}
.stg-kk-card{position:relative;display:flex;flex-direction:column;border:3px solid #e1e4e9;border-radius:16px;background:#fff;cursor:pointer;overflow:hidden;transition:border-color .15s,box-shadow .15s,transform .15s}
.stg-kk-card:hover{border-color:#e6bf84;box-shadow:0 10px 22px -14px #5a3a0a;transform:translateY(-2px)}
.stg-kk-card.on{border-color:#e48d05;background:#fff9ee;box-shadow:0 0 0 4px #faa21c40,0 14px 26px -16px #7a4a00;transform:translateY(-2px)}
.stg-kk-card:focus-within{outline:3px solid var(--focus,#8a4f00);outline-offset:3px}
.stg-kk-rd{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.stg-kk-pv{position:relative;display:block;aspect-ratio:16/9;background:#ddd;overflow:hidden}
.stg-kk-fl{position:absolute;left:8px;top:8px;display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:calc(100% - 56px)}
.stg-kk-flag{display:inline-block;border-radius:6px;padding:3px 8px;font-size:11.5px;font-weight:800;line-height:1.2;box-shadow:0 2px 6px #0004}
.stg-kk-flag[hidden]{display:none}
.stg-kk-flag.cur{background:#1f2328;color:#fff}
.stg-kk-flag.new{background:#ffb43a;color:#2b1a05}
.stg-kk-chk{position:absolute;right:8px;top:8px;width:30px;height:30px;border-radius:50%;background:#e48d05;color:#2b1a05;border:3px solid #fff;display:none;place-items:center;font-size:16px;font-weight:900;box-shadow:0 2px 8px #0005}
.stg-kk-card.on .stg-kk-chk{display:grid}
.stg-kk-cb{display:flex;flex-direction:column;gap:3px;padding:10px 12px 12px;flex:1}
.stg-kk-cb b{font-size:15px;line-height:1.25;color:var(--head,#1b1d20)}
.stg-kk-cb em{font-style:normal;font-size:12px;font-weight:700;color:#7a5a28}
.stg-kk-cb small{font-size:12.5px;line-height:1.4;color:var(--mut,#5b6573)}
.stg-kk-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:auto;padding-top:6px}
.stg-kk-tg{display:inline-flex;flex:none;align-items:center;white-space:nowrap;gap:4px;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:#eef0f3;color:#2f3640}
.stg-kk-tg.s-ok{background:#dff3e3;color:#17542a}
.stg-kk-tg.s-no{background:#fde3e0;color:#8f2a1b}
.stg-kk-tg.s-wn{background:#fff0cf;color:#6e4300}
.stg-kk-urlw{margin-top:14px;padding:14px 16px;border:3px solid #e48d05;border-radius:14px;background:#fff9ee}
.stg-kk-urlw h4{margin:0 0 8px;font-size:15px}
.stg-kk-hint{font-size:12.5px;color:var(--mut,#5b6573);margin:4px 0 0}
.stg-kk-bad{font-size:13px;color:#a3261a;margin:4px 0 0;font-weight:700}
.stg-kk-bad::before{content:"✕ "}
.stg-kk-keyl{display:grid;gap:10px}
.stg-kk-key{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:8px 20px;align-items:start;padding:14px 16px;border:1px solid #e3e6ea;border-left:6px solid #b8bec7;border-radius:12px;background:#fff}
.stg-kk-key.s-ok{border-left-color:#1e8a3b;background:#f6fbf7}
.stg-kk-key.s-wn{border-left-color:#d98a00;background:#fffaf0}
.stg-kk-key.s-no{border-left-color:#c0341d;background:#fff6f5}
.stg-kk-kn{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.stg-kk-kn b{font-size:16px}
.stg-kk-kdot{width:12px;height:12px;border-radius:50%;background:#b8bec7;flex:none}
.stg-kk-key.s-ok .stg-kk-kdot{background:#1e8a3b}.stg-kk-key.s-wn .stg-kk-kdot{background:#d98a00}.stg-kk-key.s-no .stg-kk-kdot{background:#c0341d}
.stg-kk-ks{display:inline-block;margin-top:5px;font-size:12.5px;font-weight:800;border-radius:999px;padding:2px 10px;background:#eef0f3;color:#2f3640}
.stg-kk-key.s-ok .stg-kk-ks{background:#dff3e3;color:#17542a}.stg-kk-key.s-wn .stg-kk-ks{background:#fff0cf;color:#6e4300}.stg-kk-key.s-no .stg-kk-ks{background:#fde3e0;color:#8f2a1b}
.stg-kk-key .stg-kk-hint{margin-top:6px}
.stg-kk-kr{display:flex;gap:8px;align-items:stretch}
.stg-kk-kr input{flex:1;min-width:0;min-height:44px}
.stg-kk-kr input:not(:placeholder-shown){font-family:ui-monospace,Menlo,Consolas,monospace;letter-spacing:.03em}
.stg-kk-kr button{flex:none;min-height:44px;padding:0 16px;font-weight:700}
.stg-kk-lnk{display:inline-flex;align-items:center;gap:4px;margin-top:8px;font-size:13.5px;font-weight:800;color:var(--head,#592e01);text-decoration:underline;text-underline-offset:3px;min-height:32px}
.stg-kk-lnk:focus-visible,.stg-kk-kr input:focus-visible{outline:3px solid var(--focus,#8a4f00);outline-offset:2px}
.stg-kk-sec{margin:12px 0 0;padding:10px 14px;border-radius:10px;background:#f6f1e7;border:1px solid #e6d9bf;font-size:13px;color:#4a3a22}
.stg-kk-bar{position:sticky;bottom:-30px;margin:26px -28px -30px;padding:14px 28px;background:#1f2328;color:#fff;border-top:4px solid #e48d05;box-shadow:0 -12px 24px -10px #0006;display:flex;align-items:center;gap:12px;flex-wrap:wrap;z-index:3}
.stg-kk-msg{flex:1;min-width:180px;font-size:15px;font-weight:700;color:#cfd6dd}
.stg-kk-msg::before{content:"✓ ";color:#7ddc97}
.stg-kk-msg.dirty{color:#ffd25a}.stg-kk-msg.dirty::before{content:"✎ ";color:#ffd25a}
.stg-kk-msg.bad{color:#ffaba0}.stg-kk-msg.bad::before{content:"⚠ ";color:#ffaba0}
.stg-kk-msg.done{color:#8ff0a8}.stg-kk-msg.done::before{content:"✓ ";color:#8ff0a8}
.stg-kk-b{min-height:48px;padding:0 24px;font-size:16px;font-weight:800;border-radius:12px;cursor:pointer;border:2px solid #ffffff66;background:transparent;color:#fff}
.stg-kk-b:hover:not(:disabled){background:#ffffff1f}
.stg-kk-b.pri{background:#ffb43a;border-color:#ffb43a;color:#2b1a05;min-width:150px}
.stg-kk-b.pri:hover:not(:disabled){background:#ffc766}
.stg-kk-bar .stg-kk-b:disabled,.stg-kk-bar .stg-kk-b:disabled:hover{background:#323840;border-color:#323840;color:#9aa3ad;cursor:not-allowed;box-shadow:none}
.stg-kk-b:focus-visible{outline:3px solid #fff;outline-offset:3px}
@media (max-width:760px){
  .stg-kk-hero{grid-template-columns:96px minmax(0,1fr);gap:12px;padding:14px}
  .stg-kk-hero>div:last-child{grid-column:1/-1}
  .stg-kk-hp{aspect-ratio:1/1;align-self:start}
  .stg-kk-hero h3{font-size:19px}
  .stg-kk-hero p{font-size:13px}
  .stg-kk-pill{width:100%;justify-content:center;box-sizing:border-box}
  .stg-kk-grid{grid-template-columns:1fr;gap:10px}
  .stg-kk-card{flex-direction:row}
  .stg-kk-pv{flex:none;width:136px;aspect-ratio:auto;min-height:132px}
  .stg-kk-fl{left:6px;top:6px;max-width:calc(100% - 12px)}
  .stg-kk-flag{font-size:10.5px;padding:2px 6px}
  .stg-kk-chk{right:6px;top:auto;bottom:6px}
  .stg-kk-cb{min-width:0}
  .stg-kk-key{grid-template-columns:minmax(0,1fr)}
  .stg-kk-sh .r{display:none}
  .stg-kk-bar{bottom:-24px;margin:22px -14px -24px;padding:12px 14px}
  .stg-kk-msg{flex-basis:100%}
  .stg-kk-b{flex:1;padding:0 12px}
}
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
  .stg-kk-svc{grid-template-columns:30px 1fr}
  .stg-kk-ms{grid-column:2;padding:0}
  .stg-kk-sum{padding:14px}
  .stg-kk-ev{grid-template-columns:42px 1fr;gap:8px}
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

  // eelvaated: CSS-iga joonistatud inline SVG mini-kaardid (ei vaja võrku)
  const PV_STREET = {
    maaamet: { bg: '#f4efe2', park: '#c9deb0', water: '#a5d0ee', minor: '#ffffff', minorC: '#d9cfb8', main: '#f7c85c', mainC: '#c9993a', bld: '#ddcfb4', v: 0 },
    carto: { bg: '#f2efe9', park: '#c8e6b4', water: '#a6d5f0', minor: '#ffffff', minorC: '#dcd6cc', main: '#fcd581', mainC: '#e0b25a', bld: '#ddd6cb', v: 1 },
    cartol: { bg: '#f3f3f3', park: '#e4eadf', water: '#d3dadd', minor: '#ffffff', minorC: '#e0e0e0', main: '#ffffff', mainC: '#cfcfcf', bld: '#e6e6e6', v: 2 },
    maptiler: { bg: '#eaf1f7', park: '#bfe5c6', water: '#7fc3f0', minor: '#ffffff', minorC: '#c4d1de', main: '#ffe08a', mainC: '#d6b24d', bld: '#d3dfeb', v: 3 },
    stadia: { bg: '#e7eaee', park: '#d0e0c4', water: '#a7c3da', minor: '#ffffff', minorC: '#c9d0d8', main: '#ffffff', mainC: '#9aa5b1', bld: '#d6dbe1', v: 4 },
    here: { bg: '#ece9e1', park: '#b9dfa9', water: '#8fcaf2', minor: '#ffffff', minorC: '#d6d1c4', main: '#ffee8e', mainC: '#dcc24a', bld: '#d9d4c7', v: 5 },
    thunderforest: { bg: '#f2ecd6', park: '#b3d38a', water: '#8cc6e6', minor: '#fffdf5', minorC: '#cdbf98', main: '#ee9a62', mainC: '#b4623a', bld: '#d8c9a0', contour: true, v: 6 },
    mapbox: { bg: '#f6f1ea', park: '#cfe6c2', water: '#9ccdf0', minor: '#ffffff', minorC: '#e0d8cc', main: '#f9b9a0', mainC: '#e0876a', bld: '#e3dbcf', v: 7 }
  };
  const PV_VAR = ['', 'translate(320 0) scale(-1 1)', 'translate(0 180) scale(1 -1)', 'translate(320 180) scale(-1 -1)', 'translate(-26 -14) scale(1.14)', 'translate(320 0) scale(-1.1 1.1) translate(0 -12)', 'translate(0 180) scale(1.1 -1.1) translate(-14 0)', 'translate(-40 0) scale(1.2)'];
  const PV_ROUTE = '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M34 112L118 104L132 60L206 52" stroke="#fff" stroke-width="8" opacity=".9"/><path d="M34 112L118 104L132 60L206 52" stroke="#e11d48" stroke-width="4.5"/><path d="M168 150L226 132L292 138" stroke="#fff" stroke-width="8" opacity=".9"/><path d="M168 150L226 132L292 138" stroke="#2563eb" stroke-width="4.5"/></g>';
  const pvStreet = c => {
    const ln = (d, col, w) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>`;
    const minor = 'M-20 34H340M-20 64H340M-20 96H340M-20 168H340M40 -20V200M96 -20V200M150 -20V200M206 -20V200M262 -20V200M310 -20V200';
    const main = 'M-20 22L340 128M146 -20C138 60 196 104 176 200';
    const blds = [[48, 40, 16, 12], [70, 70, 14, 12], [104, 38, 18, 14], [158, 70, 14, 12], [216, 40, 20, 14], [270, 70, 16, 12], [216, 100, 18, 12], [270, 102, 20, 14], [48, 134, 18, 14], [106, 104, 14, 12], [106, 138, 18, 14], [268, 146, 18, 14], [158, 172, 14, 8]];
    return `<rect width="320" height="180" fill="${c.bg}"/><g transform="${PV_VAR[c.v]}">
      ${c.contour ? '<g fill="none" stroke="#cdb98a" stroke-width="1.2" opacity=".85"><ellipse cx="80" cy="150" rx="120" ry="60"/><ellipse cx="80" cy="150" rx="86" ry="40"/><ellipse cx="80" cy="150" rx="52" ry="20"/><ellipse cx="270" cy="30" rx="80" ry="40"/><ellipse cx="270" cy="30" rx="46" ry="22"/></g>' : ''}
      <rect x="14" y="14" width="104" height="62" rx="10" fill="${c.park}"/><rect x="228" y="124" width="74" height="46" rx="10" fill="${c.park}"/>
      ${ln('M-20 148C60 122 110 172 180 140S290 92 340 102', c.water, 15)}<ellipse cx="258" cy="36" rx="30" ry="16" fill="${c.water}"/>
      ${ln(minor, c.minorC, 5.4)}${ln(minor, c.minor, 3.4)}
      ${ln(main, c.mainC, 11)}${ln(main, c.main, 8)}
      ${blds.map(b => `<rect x="${b[0]}" y="${b[1]}" width="${b[2]}" height="${b[3]}" rx="2" fill="${c.bld}"/>`).join('')}
    </g>${PV_ROUTE}`;
  };
  const pvAerial = (id, u) => {
    const sat = id === 'esri_sat';
    const col = sat ? ['#24402a', '#4f6a36', '#7a6a47', '#35563a', '#2b4a30', '#8c8272'] : ['#3a5a2a', '#6f6c3a', '#4b6e34', '#8d7b4a', '#2c4a26', '#a89a6e'];
    const bg = sat ? '#1f3a2a' : '#35502a';
    const f = `kkn_${id}_${u}`;
    return `<defs><filter id="${f}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${sat ? '.55' : '.8'}" numOctaves="2" seed="${sat ? 7 : 3}"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .75 -.1"/></filter></defs>
      <rect width="320" height="180" fill="${bg}"/>
      <polygon points="0,0 130,0 112,58 0,84" fill="${col[0]}"/><polygon points="130,0 320,0 320,48 190,64 112,58" fill="${col[1]}"/>
      <polygon points="0,84 112,58 150,120 60,180 0,180" fill="${col[3]}"/><polygon points="190,64 320,48 320,120 232,112" fill="${col[2]}"/>
      <polygon points="150,120 232,112 320,120 320,180 120,180 60,180" fill="${col[4]}"/><polygon points="232,112 300,118 296,160 226,156" fill="${col[5]}" opacity=".9"/>
      <g stroke="#0003" stroke-width="1">${[0, 1, 2, 3, 4, 5].map(i => `<line x1="${150 + i * 14}" y1="64" x2="${160 + i * 16}" y2="112"/>`).join('')}</g>
      <path d="M-10 150C50 120 100 168 170 138S280 90 330 100" fill="none" stroke="${sat ? '#1c3b4d' : '#274355'}" stroke-width="12" stroke-linecap="round"/>
      <g fill="none" stroke="${sat ? '#c9bd9f' : '#e8dcc0'}" stroke-linecap="round"><path d="M-10 30L330 96" stroke-width="3"/><path d="M140 -10C130 60 190 110 170 190" stroke-width="2.4"/><path d="M40 -10L70 190M250 -10L262 190" stroke-width="1.3" opacity=".8"/></g>
      <g fill="${sat ? '#cfc7b3' : '#e8dcc0'}" opacity=".9">${[[60, 40], [72, 46], [86, 38], [244, 128], [256, 134], [270, 126], [262, 146], [238, 146]].map(p => `<rect x="${p[0]}" y="${p[1]}" width="9" height="6" rx="1"/>`).join('')}</g>
      <rect width="320" height="180" filter="url(#${f})" opacity=".4"/>
      ${sat ? '' : '<g font-family="sans-serif" font-size="10" font-weight="700" fill="#fff" stroke="#000a" stroke-width="2.4" paint-order="stroke"><text x="196" y="86" transform="rotate(10 196 86)">Tallinna mnt</text><text x="22" y="40">Keila</text></g>'}
      ${PV_ROUTE}`;
  };
  const pvOwn = () => `<defs><linearGradient id="kko_g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f3f6"/><stop offset="1" stop-color="#d9dee5"/></linearGradient></defs><rect width="320" height="180" fill="url(#kko_g)"/><rect x="8" y="8" width="304" height="164" rx="10" fill="none" stroke="#8b95a3" stroke-width="3" stroke-dasharray="9 7"/>
    <g transform="translate(116 30)"><rect width="88" height="26" rx="6" fill="#4a5361"/><rect y="32" width="88" height="26" rx="6" fill="#5b6574"/><rect y="64" width="88" height="26" rx="6" fill="#4a5361"/><g fill="#7ddc97"><circle cx="12" cy="13" r="3.5"/><circle cx="12" cy="45" r="3.5"/><circle cx="12" cy="77" r="3.5"/></g><g stroke="#aeb7c4" stroke-width="3" stroke-linecap="round"><path d="M30 13H74M30 45H74M30 77H74"/></g></g>
    <text x="160" y="146" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="15" font-weight="700" fill="#3d4550">…/{z}/{x}/{y}.png</text>`;
  const pvSvg = (id, u) => {
    const inner = id === 'foto' || id === 'esri_sat' ? pvAerial(id, u) : id === 'oma' ? pvOwn() : pvStreet(PV_STREET[id] || PV_STREET.carto);
    return `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${inner}</svg>`;
  };
  const splitNm = n => { const m = /^(.*?)\s*\((.*)\)\s*$/.exec(String(n || '')); return m ? [m[1], m[2]] : [String(n || ''), '']; };
  let savedTs = 0; // viimane õnnestunud salvestus (roheline kinnitus püsib üle uuesti joonistamise)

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
      const st = { taust: orig.taust, url: orig.url, keys: { ...orig.keys }, busy: false, saved: Date.now() - savedTs < 6000 };
      const baseBy = id => bases.find(b => b.id === id);
      const keyName = id => (keys.find(k => k.id === id) || {}).nimi || id;
      const hasKey = id => !!(st.keys[id] || '').trim();
      const effId = (baseBy(orig.taust) || {}).valmis ? orig.taust : 'maaamet';
      const eff = baseBy(effId) || bases[0], [effN, effS] = splitNm(eff.nimi);

      const card = b => {
        const need = b.g === 'voti' && !b.oma, [n, s] = splitNm(b.nimi), on = st.taust === b.id;
        const tags = b.oma ? '<span class="stg-kk-tg">⚙ Oma server</span>' : need
          ? `<span class="stg-kk-tg s-wn">🔑 API võti vajalik</span><span class="stg-kk-tg ${hasKey(b.v) ? 's-ok' : 's-no'}" data-kt="${E(b.v)}">${hasKey(b.v) ? '✓ Võti olemas' : '✕ Võti puudub'}</span>`
          : '<span class="stg-kk-tg s-ok">✓ Tasuta</span>';
        return `<label class="stg-kk-card${on ? ' on' : ''}" data-b="${E(b.id)}"><input class="stg-kk-rd" type="radio" name="kk_taust" value="${E(b.id)}"${on ? ' checked' : ''}>
          <span class="stg-kk-pv">${pvSvg(b.id, 'c')}<span class="stg-kk-fl"><span class="stg-kk-flag cur" data-fc${b.id === orig.taust ? '' : ' hidden'}>★ Praegune vaikimisi</span><span class="stg-kk-flag new" data-fn hidden>Uus valik</span></span><span class="stg-kk-chk" aria-hidden="true">✓</span></span>
          <span class="stg-kk-cb"><b>${E(n)}</b>${s ? `<em>${E(s)}</em>` : ''}<small>${E(BASE_DESC[b.id] || '')}</small><span class="stg-kk-tags">${tags}</span></span></label>`;
      };
      const free = bases.filter(b => b.g !== 'voti' && !b.oma), paid = bases.filter(b => b.g === 'voti' && !b.oma), own = bases.filter(b => b.oma);
      const grp = (title, list) => list.length ? `<fieldset class="stg-kk-fs"><legend>${E(title)} · ${list.length}</legend><div class="stg-kk-grid">${list.map(card).join('')}</div></fieldset>` : '';

      box.innerHTML = `
        <section class="stg-kk-hero" aria-labelledby="kk_hn">
          <div class="stg-kk-hp" aria-hidden="true">${pvSvg(eff.id, 'h')}</div>
          <div><span class="stg-kk-hl">Praegu kasutusel</span><h3 id="kk_hn">${E(effN)}${effS ? ` <small>(${E(effS)})</small>` : ''}</h3><p>${E(BASE_DESC[eff.id] || '')} Kehtib vaikimisi kõigile kasutajatele.</p><p class="stg-kk-newl" id="kk_new" hidden></p></div>
          <div><span class="stg-kk-pill ok" id="kk_pill"></span></div>
        </section>
        <div id="kk_flash" role="status" aria-live="polite"></div>
        <div class="stg-kk-sh"><span class="n" aria-hidden="true">1</span><div><h3 id="kk_h1">Vali taustakaart</h3><p>Kui kaart ei lae, vahetub see automaatselt CARTO varukaardile.</p></div></div>
        ${grp('Tasuta kaardid', free)}${grp('Vajavad API võtit', paid)}${grp('Oma server', own)}
        <div class="stg-kk-urlw" id="kk_urlw" hidden>
          <h4>⚙ Oma kaardiserver</h4>
          <label class="stg-field"><span>Oma kaardiserveri URL</span><input id="kk_url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…/{z}/{x}/{y}.png" value="${E(st.url)}" aria-describedby="kk_urlh"></label>
          <p class="stg-kk-hint" id="kk_urlh">Peab algama https:// ja sisaldama {z}, {x} ja {y}.</p>
        </div>
        <div class="stg-kk-sh"><span class="n" aria-hidden="true">2</span><div><h3 id="kk_h2">Teenuste võtmed</h3><p>Üks võti kehtib kõigile sama teenuse kaartidele.</p></div><span class="r" id="kk_ksum"></span></div>
        <p class="stg-kk-lead">Võti salvestatakse serveris ja siin näidatakse seda maskeeritult. Kaardiplaatide laadimiseks vajab võtit ka brauser, seega piira see teenusepakkuja juures oma aadressiga. Maa-ameti, CARTO ja Esri kaardid ei vaja võtit. Tühi väli kustutab võtme.</p>
        <div class="stg-kk-keyl" role="group" aria-labelledby="kk_h2">${keys.map(k => {
          const users = bases.filter(b => b.v === k.id).map(b => b.nimi);
          return `<section class="stg-kk-key" data-k="${E(k.id)}" aria-labelledby="kk_kn_${E(k.id)}">
            <div><div class="stg-kk-kn"><span class="stg-kk-kdot" aria-hidden="true"></span><b id="kk_kn_${E(k.id)}">${E(k.nimi)}</b></div><span class="stg-kk-ks" data-ks></span>
            <p class="stg-kk-hint">${E(k.info || '')}${users.length ? `<br>Kasutab: ${users.map(E).join(', ')}` : ''}</p></div>
            <div><div class="stg-kk-kr"><input type="password" autocomplete="off" spellcheck="false" data-vk="${E(k.id)}" value="${E(st.keys[k.id])}" placeholder="Kleebi võti siia" aria-label="${E(k.nimi)} API võti"><button type="button" data-clr="${E(k.id)}" class="stg-dang" aria-label="Eemalda ${E(k.nimi)} võti">Eemalda</button></div>
            ${k.reg ? `<a class="stg-kk-lnk" href="${E(k.reg)}" target="_blank" rel="noopener noreferrer">Hangi võti ↗<span style="position:absolute;left:-9999px"> (avaneb uues aknas)</span></a>` : ''}</div>
          </section>`;
        }).join('') || '<p class="stg-empty">API võtmeid pole vaja seadistada.</p>'}</div>
        ${ctx.signs ? `<div class="stg-kk-sh"><span class="n" aria-hidden="true">3</span><div><h3 id="kk_h3">Liiklusmärgid kaardil</h3><p>Märkide lisamine ja märgiloend on vaikimisi peidus.</p></div></div>
        <label class="stg-kk-sw" for="kk_mk"><input type="checkbox" id="kk_mk"${ctx.signs.on() ? ' checked' : ''}><span><b>Näita liiklusmärkide osa</b><small>Lisab külgribale sektsiooni „Liiklusmärgid“ ja kaardikihtide nimekirja märkide kihi. Lüliti kehtib selles brauseris ja rakendub kohe.</small></span></label>` : ''}
        <div class="stg-kk-bar"><span class="stg-kk-msg" id="kk_msg" role="status" aria-live="polite"></span><button type="button" class="stg-kk-b" id="kk_rst" hidden>Tühista muudatused</button><button type="button" class="stg-kk-b pri" id="kk_save" disabled>Salvesta</button></div>`;

      const q = s => box.querySelector(s), qa = s => [...box.querySelectorAll(s)];
      const mkCb = box.querySelector('#kk_mk'); if (mkCb) mkCb.onchange = () => { ctx.signs.set(mkCb.checked); ctx.toast(mkCb.checked ? 'Liiklusmärgid on külgribal tagasi' : 'Liiklusmärgid peidetud'); };
      function problem() {
        const b = baseBy(st.taust); if (!b) return 'Vali taustakaart.';
        if (b.oma && !URL_RE.test(st.url.trim())) return 'Sisesta oma kaardiserveri URL (https://…/{z}/{x}/{y}).';
        if (b.g === 'voti' && !b.oma && !hasKey(b.v)) return `Taustaks „${b.nimi}“ lisa enne ${keyName(b.v)} API võti.`;
        return '';
      }
      const isDirty = () => st.taust !== orig.taust || (baseBy(st.taust) && baseBy(st.taust).oma && st.url !== orig.url) || keys.some(k => (st.keys[k.id] || '') !== orig.keys[k.id]);
      function sync() {
        const d = isDirty(), p = problem();
        if (d) st.saved = false;
        qa('.stg-kk-card').forEach(l => {
          const on = l.dataset.b === st.taust; l.classList.toggle('on', on);
          l.querySelector('[data-fn]').hidden = !(on && st.taust !== orig.taust);
        });
        const b = baseBy(st.taust), oma = !!(b && b.oma);
        q('#kk_urlw').hidden = !oma;
        const uBad = oma && st.url.trim() && !URL_RE.test(st.url.trim());
        const uh = q('#kk_urlh'); uh.className = uBad ? 'stg-kk-bad' : 'stg-kk-hint'; uh.textContent = uBad ? 'URL peab algama https:// ja sisaldama {z}, {x} ja {y}.' : 'Peab algama https:// ja sisaldama {z}, {x} ja {y}.';
        q('#kk_url').setAttribute('aria-invalid', uBad ? 'true' : 'false');
        qa('[data-kt]').forEach(c => { const on = hasKey(c.dataset.kt); c.textContent = on ? '✓ Võti olemas' : '✕ Võti puudub'; c.className = 'stg-kk-tg ' + (on ? 's-ok' : 's-no'); });
        let nKeys = 0;
        keys.forEach(k => {
          const el = q(`[data-k="${k.id}"]`), chip = el.querySelector('[data-ks]'), now = (st.keys[k.id] || ''), was = orig.keys[k.id];
          const needed = !!(b && b.g === 'voti' && !b.oma && b.v === k.id);
          let txt, cls;
          if (!now.trim() && was) { txt = '✎ Eemaldatakse salvestamisel'; cls = 's-wn'; }
          else if (!now.trim()) { txt = needed ? '✕ Puudub, valitud kaart vajab seda' : '○ Pole seadistatud'; cls = needed ? 's-no' : ''; }
          else if (now !== was) { txt = '✎ Uus võti, salvestamata'; cls = 's-wn'; }
          else { txt = '✓ Võti olemas'; cls = 's-ok'; }
          if (now.trim()) nKeys++;
          chip.textContent = txt; el.className = 'stg-kk-key ' + cls;
          el.querySelector('[data-clr]').disabled = !now;
        });
        q('#kk_ksum').textContent = `${nKeys} / ${keys.length} võtit seadistatud`;
        const pill = q('#kk_pill'); pill.className = 'stg-kk-pill ' + (d ? 'dirty' : 'ok'); pill.textContent = d ? '✎ Salvestamata muudatused' : '✓ Kõik salvestatud';
        const nw = q('#kk_new'); nw.hidden = st.taust === orig.taust || !b; if (b) nw.innerHTML = `Valitud uus taust: <b>${E(splitNm(b.nimi)[0])}</b> (salvestamata)`;
        q('#kk_save').disabled = st.busy || !d || !!p; q('#kk_rst').hidden = !d || st.busy;
        const msg = q('#kk_msg'), done = st.saved && !d;
        msg.className = 'stg-kk-msg' + (done ? ' done' : d && p ? ' bad' : d ? ' dirty' : '');
        msg.textContent = st.busy ? 'Salvestan…' : done ? 'Salvestatud' : d ? (p || 'Salvestamata muudatused') : 'Muudatusi pole';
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
      q('#kk_rst').onclick = () => { savedTs = 0; ctx.rerender(); };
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
          savedTs = Date.now();
          ctx.toast('Kaardi seaded salvestatud');
          ctx.rerender();
        } catch (er) {
          st.busy = false; q('#kk_save').textContent = 'Salvesta'; sync();
          const m = q('#kk_msg'); m.className = 'stg-kk-msg bad'; m.textContent = 'Salvestamine ebaõnnestus: ' + (er && er.message || er);
          ctx.toast(er && er.message || 'Salvestamine ebaõnnestus');
        }
      };
      sync();
      if (st.saved) { // roheline kinnitus mõneks sekundiks (ekraanilugeja saab teate, kui ala on juba lehel)
        const fl = q('#kk_flash'), left = Math.max(500, 6000 - (Date.now() - savedTs));
        setTimeout(() => { if (box.isConnected) fl.innerHTML = `<div class="stg-kk-flash"><div><b>✓ Salvestatud</b><span>Vaikimisi taustakaart on nüüd „${E(eff.nimi)}“ ja see kehtib kõigile kasutajatele.</span></div></div>`; }, 60);
        setTimeout(() => { st.saved = false; if (box.isConnected) { fl.innerHTML = ''; sync(); } }, left);
      }
    }
  };

  // ================= 2. DIAGNOSTIKA =================
  function humanErr(raw) {
    const s = String(raw || '');
    if (!s) return '';
    if (/vastus aegus/i.test(s)) return 'Server ei vastanud enne päringu ajalõppu.';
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
        const searchRows = rows.filter(x => /kohaotsing/.test(x.nimi)), searchOk = searchRows.some(x => x.ok);
        const lv = x => x.ok ? 'ok' : ((/^OpenStreetMap/.test(x.nimi) && okOv) || (/kohaotsing/.test(x.nimi) && searchOk) ? 'warn' : 'bad');
        const bad = rows.filter(x => lv(x) === 'bad'), warn = rows.filter(x => lv(x) === 'warn'), okN = rows.filter(x => x.ok).length;
        const when = new Date(), t = `${z2(when.getHours())}:${z2(when.getMinutes())}:${z2(when.getSeconds())}`;
        if (!rows.length) sum.innerHTML = sumHtml('warn', '!', 'Teenuseid ei leitud', 'Server ei andnud kontrollitavate teenuste nimekirja.', false);
        else if (bad.length) sum.innerHTML = sumHtml('bad', '✕', bad.length === 1 ? 'Üks teenus ei vasta' : `${bad.length} teenust ei vasta`, `${okN} / ${rows.length} teenust töötab. Kontrollitud kell ${t}.`, false);
        else if (warn.length) sum.innerHTML = sumHtml('warn', '!', 'Mõni teenus vastas varuallika kaudu', `${okN} / ${rows.length} teenust vastab. Kontrollitud kell ${t}.`, false);
        else sum.innerHTML = sumHtml('ok', '✓', 'Kõik teenused töötavad', `${okN} / ${rows.length} teenust vastab. Kontrollitud kell ${t}.`, false);
        let n = '';
        if (etakOk && ov.length && !okOv) n = 'Teed tulevad Maa- ja Ruumiameti ETAK-ist ja töötavad. OpenStreetMap (kõnniteed, parklad, peatused) ei vasta praegu, proovi neid mõne minuti pärast uuesti.';
        else if (ov.length > 1 && okOv) n = `${okOv} / ${ov.length} OpenStreetMapi serverist vastas väikese ala proovipäringule. Piirkonna andmete laadimine võib võtta kauem.`;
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
        sum.innerHTML = sumHtml('load', '<span class="stg-kk-spin" aria-hidden="true"></span>', 'Kontrollin kaarditeenuseid…', 'Teenused vastavad eri kiirusega.', true);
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
