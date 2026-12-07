'use strict';
// Pakkumise arvutus, vaikimisi vahendid ja kaaskiri – ühine brauserile (window.RPECalc) ja testidele (require).
// Sõltuvusteta puhtad funktsioonid: hinnakiri, seaded ja kuupäev antakse argumendina.
(function (root) {
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const r2 = v => Math.round(v * 100) / 100;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => (Math.round(n * 100) / 100).toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const fmtN = n => String(Math.round(num(n) * 100) / 100).replace('.', ',');
  const fmtDate = s => s ? String(s).slice(0, 10).split('-').reverse().join('.') : '';
  const addDays = (iso, d) => { const t = new Date(String(iso).slice(0, 10) + 'T12:00:00Z'); if (isNaN(t)) return ''; t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  const lines = t => String(t || '').split('\n').map(s => s.trim()).filter(Boolean);

  // Lahendused (vana nelja väärtusega pakkumised jäävad kehtima)
  const LA = ['Sulgemine ja ümbersõit', 'Ajutised foorid', 'Eesõigusmärgid', 'Töömaa tähistus', 'Liiklusreguleerijad', 'Liikuv töökoht (TMA)'];

  const priceOf = (prices, id) => (prices || []).find(p => p.id === id) || { p: 0, nm: '?' };
  const has = (prices, id) => (prices || []).some(p => p.id === id);

  // ---------- arvutus ----------
  // Rea 70901 kogusumma = rent + transport + töö (sh sõiduaeg) + ühekordsed kulud + lisateenused + juurdehindlus.
  // Paigaldus, demontaaž ja etapimuudatused tehakse kogu brigaadiga (br), hoolduskäigud hoolduse inimestega (hb; puudumisel = br).
  function calc(c, prices) {
    const pp = id => num(priceOf(prices, id).p);
    const to = pp('too'), kmp = pp('km');
    const rentRows = Array.isArray(c.rent) ? c.rent : [];
    const rent = rentRows.reduce((s, r) => s + num(r.q) * num(r.m) * pp(r.pid), 0);
    const br = num(c.br);
    const hb = c.hb === undefined || c.hb === null || c.hb === '' ? br : num(c.hb);
    const km = num(c.km), kk = num(c.kk), hh = num(c.hh);
    // 1e-9: ujukomaviga (0,1 × 30 = 3,0000000000000004 ei tohi anda 4 käiku)
    const visits = Math.max(0, Math.ceil(num(c.hk) * num(c.ku) - 1e-9));
    const et = Math.max(0, Math.round(num(c.et)));
    const eth = c.eth === undefined || c.eth === null || c.eth === '' ? 4 : num(c.eth);
    const crewTrips = 2 + et; // paigaldus + demontaaž + ümberseadistused
    const trips = crewTrips + visits;
    const drive = trips * 2 * km;
    const transport = drive * kmp;
    const tripH = kk > 0 ? 2 * km / kk : 0; // edasi-tagasi sõiduaeg ühel käigul
    const travelH = tripH * (crewTrips * br + visits * hb);
    const workH = (num(c.ph) + num(c.dh) + et * eth) * br + visits * hh * hb;
    const labour = (travelH + workH) * to;
    const once = (c.lkp ? pp('lkp') : 0) + (c.koo ? pp('koo') : 0) + num(c.it) * pp('info');
    const lisa = (Array.isArray(c.lisa) ? c.lisa : []).reduce((s, x) => s + num(x.q) * pp(x.pid), 0);
    const sub = rent + transport + labour + once + lisa;
    const mkp = num(c.mk) / 100;
    const mk = sub * mkp;
    const lk = sub + mk;
    const monthRent = rentRows.reduce((s, r) => s + num(r.q) * pp(r.pid), 0);
    const visitCost = 2 * km * kmp + (tripH + hh) * hb * to; // üks hoolduskäik (transport + sõit + töö)
    const monthMaint = num(c.hk) * visitCost;
    const ext = (monthRent + monthMaint) * (1 + mkp);
    const callout = visitCost * (1 + mkp);
    let tot = 0;
    const kl = Array.isArray(c.kl_rows) ? c.kl_rows : [];
    const rows = kl.map(r => {
      const q0 = num(r.q) || 0; const q = r.auto && q0 <= 0 ? 1 : q0;
      const p = r2(r.auto ? lk / q : num(r.p)); const s = r.on ? r2(p * q) : 0; tot += s;
      return Object.assign({}, r, { pp: p, s, zero: !!(r.on && !r.auto && !p) });
    });
    return { rent, transport, labour, once, lisa, mk, lk, ext, callout, visitCost, monthRent, monthMaint, visits, trips, crewTrips, drive, tripH, travelH, workH, hb, et, rows, tot: r2(tot) };
  }
  // Alternatiivne lahendus (nt eesõigusmärgid foori asemel): sama pakkumine teiste rendivahendite ja hooldussagedusega
  function calcAlt(c, prices) {
    if (!c.alt || !Array.isArray(c.alt.rent)) return null;
    const a = Object.assign({}, c, { rent: c.alt.rent });
    if (c.alt.hk !== undefined && c.alt.hk !== '') a.hk = c.alt.hk;
    return calc(a, prices);
  }

  // ---------- vaikimisi vahendid lahenduse järgi ----------
  // Kogused on kahesuunalise maantee tüüpskeemi järgi (mõlemas suunas): Transpordiameti juhend KT 025 J30
  // „Riigiteede ajutine liikluskorraldus“ (595a teave, 684/686 tähised, 591 stoppjoon, tabel 5 foorid/eesõigusmärgid).
  function suggestRent(la, ku, sulg, prices, opt) {
    opt = opt || {};
    const m = num(ku) || 3, s = Math.min(num(sulg) || m, m);
    const R = (pid, q, mm, nm, alt) => has(prices, pid) ? [{ pid, q, m: mm, nm }] : alt && has(prices, alt) ? [{ pid: alt, q, m: mm, nm }] : [];
    const ymb = num(opt.ymb);
    const detourSigns = ymb > 0 ? Math.max(8, 2 * Math.ceil(ymb / 3)) : 12; // u 1 ristmik 3 km kohta, mõlemas suunas
    const out = [];
    if (la === 'Sulgemine ja ümbersõit') {
      out.push(...R('tok', 8, s, 'Sulgemiskohad: tõkkepiirded / tõkestustahvlid 684 (2 kohta × 4)'), ...R('vil', 8, s, 'Vilkurid tõketel'),
        ...R('mark', 6, s, 'Sulgemiskoha märgid mõlemal pool (sissesõidukeeld, ümbersõit, 158)'), ...R('yms', 4, s, 'Ümbersõidu eelinfo- ja skeemitahvlid'),
        ...R('mark', detourSigns, s, `Ümbersõidu suunamärgid ristmikel mõlemas suunas${ymb ? ` (ümbersõit ca ${fmtN(ymb)} km)` : ''}`));
      if (s < m) out.push(...R('mark', 4, m, 'Töömaa hoiatusmärgid (158, kiirus) sulgemiseta perioodil'));
    } else if (la === 'Ajutised foorid') {
      out.push(...R('foor', 1, m, 'Ajutine foorikomplekt (2 foori, sekundinäidik / detektor)'), ...R('aku', 1, m, 'Foori toide (akude vahetus ja laadimine)'),
        ...R('mark', 10, m, 'Hoiatus- ja piirangumärgid mõlemas suunas (158, foor, kitsendus, kiirus, 591)'),
        ...R('tok', 6, m, 'Tõkkepiirded / tõkestustahvlid 684 kitsenduse otstes'), ...R('vil', 6, m, 'Vilkurid'),
        ...R('ptah', 10, m, 'Püsttähised 686 kitsenduse servas', 'mark'));
    } else if (la === 'Eesõigusmärgid') {
      out.push(...R('mark', 2, m, 'Eesõigusmärgid kitsenduse otstes (paar)'), ...R('mark', 8, m, 'Hoiatus- ja piirangumärgid mõlemas suunas (158, kitsendus, kiirus)'),
        ...R('tok', 6, m, 'Tõkkepiirded / tõkestustahvlid 684 kitsenduse otstes'), ...R('vil', 6, m, 'Vilkurid'),
        ...R('ptah', 10, m, 'Püsttähised 686 kitsenduse servas', 'mark'));
    } else if (la === 'Liiklusreguleerijad') {
      out.push(...R('mark', 8, m, 'Hoiatus- ja piirangumärgid mõlemas suunas (158, kiirus, reguleerija)'), ...R('tok', 4, m, 'Tõkkepiirded'), ...R('vil', 4, m, 'Vilkurid'));
    } else if (la === 'Liikuv töökoht (TMA)') {
      out.push(...R('mark', 4, m, 'Eelhoiatusmärgid (158, kiirus) mõlemas suunas'));
    } else {
      out.push(...R('mark', 6, m, 'Töömaa märgid mõlemas suunas (158, kiirus, lõpp)'), ...R('tok', 4, m, 'Tõkkepiirded / tõkestustahvlid 684'), ...R('vil', 4, m, 'Vilkurid'),
        ...R('ptah', 6, m, 'Püsttähised 686 töökoha ääres', 'mark'));
    }
    if (opt.jala) out.push(...R('mark', 4, m, 'Jalakäijate suunamärgid (537k) ajutisel ülepääsul'));
    return out;
  }
  // Lisateenused (ühekordsed, kogus × hind) lahenduse järgi – kogus 0 = täpsustada
  function suggestLisa(la, prices) {
    if (la === 'Liiklusreguleerijad' && has(prices, 'reg')) return [{ pid: 'reg', q: 0, nm: 'Liiklusreguleerijad (töötunnid)' }];
    if (la === 'Liikuv töökoht (TMA)' && has(prices, 'tma')) return [{ pid: 'tma', q: 0, nm: 'TMA-haagis koos juhiga (vahetused)' }];
    return [];
  }
  // Töö ja hoolduse vaikeväärtused lahenduse ja kauguse järgi
  function defaultsFor(la, opt) {
    opt = opt || {};
    const far = num(opt.km) > 100; // kaugel objektil hooldus 2× kuus (igapäevane ülevaatus on peatöövõtja kohapealse vastutaja töö)
    const d = { ph: 4, dh: 3, hk: far ? 2 : 4, hh: 1, br: 2, hb: 1, it: 2, et: 0, eth: 4 };
    if (la === 'Sulgemine ja ümbersõit') Object.assign(d, { ph: 8, dh: 6, hh: 2, et: num(opt.sulg) && num(opt.ku) && num(opt.sulg) < num(opt.ku) ? 1 : 0, eth: 6 });
    else if (la === 'Ajutised foorid') Object.assign(d, { ph: 6, dh: 4, hk: 4 }); // akude vahetus iga nädal
    else if (la === 'Eesõigusmärgid') Object.assign(d, { ph: 5, dh: 3 });
    else if (la === 'Liiklusreguleerijad') Object.assign(d, { ph: 3, dh: 2, hk: far ? 1 : 2 });
    else if (la === 'Liikuv töökoht (TMA)') Object.assign(d, { ph: 0, dh: 0, hk: 0, hh: 0, it: 0 });
    return d;
  }

  // ---------- kululoendi read ----------
  const row70901 = () => ({ on: true, art: '70901', nm: 'Ajutine liikluskorraldus (s.h. infotahvlid ja liikluskorraldusprojekt)', q: 1, u: 'kogusumma', p: 0, auto: true });
  // Püsivad põrkepiirded (EN 1317) paigaldab tavaliselt spetsialiseeritud alltöövõtja – vaikimisi „ei paku“
  const NOT_OURS = /põrkepiir|mahaviik|teepiirde|sillapiir|müratõke|truup|tänavavalgust|valgusti/i;
  const unitKey = u => String(u || '').toLowerCase().replace(/[\s .]/g, '').replace('²', '2').replace(/^tükk?i?$/, 'tk');
  // Hinnakirja rida, mille märksõnad (vt) ja ühik sobivad kululoendi reaga
  function matchPrice(row, prices) {
    const u = unitKey(row.u);
    return (prices || []).find(p => p.vt && p.k !== 'kuu' && !p.fix && unitKey(p.k) === u && (() => { try { return new RegExp(p.vt, 'i').test(row.nm); } catch (e) { return false; } })()) || null;
  }

  function blankOffer(set) {
    return { staatus: 'mustand', rh: '', kl: '', ki: '', email: '', dl: '', nm: '', tl: '', la: 'Töömaa tähistus', ku: 3, sulg: 0, ymb: 0, km: 0, ph: 4, dh: 3, hk: 4, hh: 1, br: 2, hb: 1, et: 0, eth: 4, kk: 70, it: 2, mk: 0, lkp: true, koo: true, ee: '', ei: (set && set.ei_sisalda) || '', markus: '', kysimused: '', rent: [], lisa: [], alt: null, kl_rows: [row70901()], summa: 0 };
  }

  // g = päringu analüüs (parse + valikuliselt tehisaru), files = sellele päringule määratud manused
  function buildOffer(g, files, text, ctx) {
    ctx = ctx || {};
    const prices = ctx.prices || [], set = ctx.set || {};
    const o = blankOffer(set);
    files = files || [];
    for (const k of ['rh', 'nm', 'kl', 'ki', 'email', 'tl', 'dl']) if (g[k]) o[k] = g[k];
    if (num(g.ku)) o.ku = num(g.ku);
    if (num(g.kaugus)) o.km = num(g.kaugus); // g.km on tee kilomeeter (nt 7,193), mitte kaugus baasist
    const docs = files.filter(f => f.doc).map(f => f.doc);
    const ai = g.ai || null;
    const sulg = num(g.sulg) || num((docs.find(d => d.sulg) || {}).sulg);
    const ymb = num(g.ymbersoit_km) || num((docs.find(d => d.ymbersoit_km) || {}).ymbersoit_km);
    o.la = g.la && g.la !== 'Töömaa tähistus' ? g.la : ((docs.find(d => d.la) || {}).la || g.la || 'Töömaa tähistus');
    if (!o.nm) o.nm = (docs.find(d => d.nm) || {}).nm || '';
    o.sulg = sulg && o.la === 'Sulgemine ja ümbersõit' ? Math.min(sulg, num(o.ku) || sulg) : (sulg || 0);
    o.ymb = ymb || 0;
    const sentences = [...(g.sentences || []), ...docs.flatMap(d => d.sentences || [])].join(' ');
    // Ainult selle hanke laused ja manused (kirjavahetuses võib olla mitu hanget – kogu kiri ei sobi)
    const allText = [sentences, ...docs.map(d => d.lk || '')].join('\n');
    const jala = !!(ai && ai.jalakaijad) || docs.some(d => d.jalakaijad && /jalakäijate\s+(ülepääs|läbipääs|liikumi)/i.test(d.text || d.lk || '')) || /jalakäijate\s+(ülepääs|läbipääs)/i.test(sentences);
    const rajatis = !!(ai && ai.ajutine_rajatis) || /ajutis\w*\s+(rajatis|möödasõi|sil[dl])/i.test(allText);
    const teed = [...new Set(docs.flatMap(d => d.teed || []))];

    Object.assign(o, defaultsFor(o.la, { km: o.km, sulg: o.sulg, ku: o.ku }));
    if (ai && num(ai.etapid) > 0) o.et = Math.min(10, Math.round(num(ai.etapid)));
    if (ai && ai.infotahvlid !== undefined && ai.infotahvlid !== null && num(ai.infotahvlid) >= 0 && num(ai.infotahvlid) <= 10) o.it = Math.round(num(ai.infotahvlid));

    const xl = files.find(f => f.kind === 'kululoend' && f.kl && Array.isArray(f.kl.rows));
    const offNotes = [];
    if (xl) {
      // Ainult üks rida saab rea 70901 kogusumma (esimene 70901, muidu esimene „ajutine liikluskorraldus“)
      let ai0 = xl.kl.rows.findIndex(r => /^70901/.test(String(r.art))); if (ai0 < 0) ai0 = xl.kl.rows.findIndex(r => /ajutine liikluskorraldus/i.test(r.nm));
      o.kl_rows = xl.kl.rows.map((r, i) => {
        const row = { on: true, art: r.art, nm: r.nm, q: r.q, u: r.u, p: 0, xr: r.xr, auto: i === ai0 };
        if (!row.auto) {
          if (NOT_OURS.test(r.nm)) { row.on = false; offNotes.push(r.art); }
          const mp = matchPrice(row, prices); if (mp) { row.p = num(mp.p); row.pid = mp.id; }
        }
        return row;
      });
      if (!o.kl_rows.some(r => r.auto)) o.kl_rows.push(row70901());
      o.xlsx = { fileId: xl.fileId, info: { sheetPath: xl.kl.sheetPath, col: xl.kl.col }, nimi: xl.name };
    }
    if (ai && ai.kululoend_read && ai.kululoend_read.length) for (const r of o.kl_rows) { const a = ai.kululoend_read.find(x => String(x.art).replace(/\s/g, '') === String(r.art).replace(/\s/g, '')); if (a && !r.auto && typeof a.pakume === 'boolean') { r.on = a.pakume; const i = offNotes.indexOf(r.art); if (i >= 0) offNotes.splice(i, 1); } }

    const rentOk = v => Array.isArray(v) && v.length;
    o.rent = ai && rentOk(ai.vahendid) ? ai.vahendid.map(v => Object.assign({}, v)) : suggestRent(o.la, o.ku, o.sulg, prices, { ymb, jala });
    o.lisa = ai && rentOk(ai.lisateenused) ? ai.lisateenused.map(v => Object.assign({}, v)) : suggestLisa(o.la, prices);
    // Klient pakub ise kahte lahendust (foorid või eesõigusmärgid) → alternatiiv kaaskirja
    const both = /foor/i.test(allText) && /eesõigus/i.test(allText) || (g.found || []).some(f => /kahte varianti/.test(f));
    if (ai && ai.alternatiiv && LA.includes(ai.alternatiiv.la) && ai.alternatiiv.la !== o.la) {
      o.alt = { on: true, la: ai.alternatiiv.la, rent: rentOk(ai.alternatiiv.vahendid) ? ai.alternatiiv.vahendid.map(v => Object.assign({}, v)) : suggestRent(ai.alternatiiv.la, o.ku, o.sulg, prices, { ymb, jala }), hk: defaultsFor(ai.alternatiiv.la, { km: o.km }).hk };
    } else if (both && (o.la === 'Ajutised foorid' || o.la === 'Eesõigusmärgid')) {
      const la2 = o.la === 'Ajutised foorid' ? 'Eesõigusmärgid' : 'Ajutised foorid';
      o.alt = { on: true, la: la2, rent: suggestRent(la2, o.ku, o.sulg, prices, { ymb, jala }), hk: defaultsFor(la2, { km: o.km }).hk };
    }

    const closure = o.la === 'Sulgemine ja ümbersõit';
    o.ee = [
      closure && o.sulg ? `Ehituse ja rendi kestus kuni ${fmtN(o.ku)} kuud, sellest liiklus suletud ja ümbersõidul kuni ${fmtN(o.sulg)} kuud` : `Ehituse ja rendi kestus kuni ${fmtN(o.ku)} kuud`,
      closure && (ymb || teed.length) ? `Ümbersõit${teed.length ? ' mööda teid nr ' + teed.join(', ') : ''}${ymb ? `, pikkus ca ${fmtN(ymb)} km` : ''}; ümbersõidu marsruut kooskõlastatakse tellijaga` : '',
      rajatis ? 'Ajutise möödasõidutee / rajatise ehitab ja hooldab peatöövõtja; RPE tähistab selle ja korraldab liikluse vastavalt kooskõlastatud skeemile' : '',
      jala ? 'Jalakäijate ajutise ülepääsu rajab peatöövõtja; RPE tähistab jalakäijate suunamise' : '',
      g.algus ? `Tööde algus: ${g.algus}` : 'Tööde algus täpsustatakse; vahendid paigaldatakse ühe korraga vastavalt kooskõlastatud skeemile',
      'Ööpäevane ülevaatus ja liikluskorralduse päevik (Transpordiameti juhend KT 025 J30 p 8.3.4) on peatöövõtja kohapealse vastutaja ülesanne',
      'Koguste aluseks on esialgne hinnang; täpsustub liikluskorralduse projekti koostamisel ja kooskõlastamisel',
      ...(ai && Array.isArray(ai.eeldused) ? ai.eeldused.slice(0, 6) : [])
    ].filter(Boolean).join('\n');
    const ei = lines(set.ei_sisalda || '');
    if (rajatis && !ei.some(x => /möödasõi/i.test(x))) ei.unshift('Ajutise möödasõidutee / ajutise silla ehitus, hooldus ja lammutamine');
    if (o.la === 'Liiklusreguleerijad') for (let i = ei.length - 1; i >= 0; i--) if (/reguleerija/i.test(ei[i])) ei.splice(i, 1);
    if (ai && Array.isArray(ai.ei_sisalda)) for (const x of ai.ei_sisalda.slice(0, 6)) if (!ei.some(y => y.toLowerCase() === String(x).toLowerCase())) ei.push(String(x));
    o.ei = ei.join('\n');

    const sent = ai ? [] : [...new Set([...(g.sentences || []), ...docs.flatMap(d => d.sentences || [])])];
    o.kysimused = (g.kysimused || []).join('\n');
    o.logId = ctx.logId;
    o.markus = [...(ai && ai.kokkuvote ? ['Kokkuvõte (tehisaru): ' + ai.kokkuvote] : []), ...(ai ? (ai.hoiatused || []).map(h => '⚠ ' + h) : []), ...(ai ? (ai.olulised || []).map(x => '• ' + x) : []),
      ...(ai && num(ai.liiklussagedus) ? [`Liiklussagedus ca ${num(ai.liiklussagedus)} autot/ööp`] : []),
      ...(g.found || []).filter(f => /^Ei leidnud|kaalu/.test(f)).filter(f => !(sulg && /sulgemise/.test(f))),
      ...(offNotes.length ? [`Read ${offNotes.join(', ')} (püsivad põrkepiirded) on vaikimisi „ei paku“ – lülita sisse, kui pakud.`] : []),
      ...sent.map(s => '• ' + s), ...(g.links || []).map(l => 'Link: ' + l),
      ai && ai.vahendid && ai.vahendid.length ? 'Vahendid soovitas tehisaru – kontrolli kogused üle.' : 'Vahendite kogused on tüüpskeemi järgi soovituslikud – kontrolli üle.',
      num(o.km) ? '' : 'Sisesta kaugus baasist – transport ja sõiduaeg sõltuvad sellest.'].filter(Boolean).join('\n');
    o.kuupaev = ctx.today || new Date().toISOString().slice(0, 10);
    o.allikas = { kiri: String(text || '').slice(0, 60000), failid: files.map(f => f.name) };
    try { o.summa = calc(o, prices).tot; } catch (e) { /* hinnakiri laadimata */ }
    return o;
  }

  // ---------- kaaskiri ----------
  const SHORT = { mark: 'liiklusmärgid ja -tahvlid alustel', yms: 'ümbersõidu eelinfo- ja skeemitahvlid', tok: 'tõkkepiirded / tõkestustahvlid', vil: 'vilkurid', foor: 'ajutine foorikomplekt', aku: 'foori toide (akud)', ptah: 'püsttähised 686' };
  function equipmentSummary(rent, prices) {
    const m = new Map();
    for (const r of rent || []) { if (!num(r.q)) continue; const k = r.pid; m.set(k, (m.get(k) || 0) + num(r.q)); }
    return [...m].map(([pid, q]) => `${SHORT[pid] || String(priceOf(prices, pid).nm || pid).toLowerCase()} ${fmtN(q)}${pid === 'foor' ? ' kompl' : ' tk'}`).join(', ');
  }
  const isBridge = c => /\bsil(d|la|lad)\b|viadukt/i.test(String(c.nm || ''));
  function solutionText(c, la) {
    la = la || c.la; const ku = num(c.ku), sulg = num(c.sulg), ymb = num(c.ymb);
    const obj = isBridge(c) ? 'silla' : 'tee';
    let t;
    if (la === 'Sulgemine ja ümbersõit') t = `${obj} sulgemine ja liikluse suunamine ümbersõidule${ymb ? ` (ca ${fmtN(ymb)} km)` : ''}${sulg ? ` kuni ${fmtN(sulg)} kuud` : ''}${sulg && ku > sulg ? ', ülejäänud ehitusajal töömaa tähistus' : ''}`;
    else if (la === 'Ajutised foorid') t = 'vahelduv ühesuunaline liiklus ühel sõidurajal, juhitud ajutiste valgusfooridega';
    else if (la === 'Eesõigusmärgid') t = 'vahelduv ühesuunaline liiklus ühel sõidurajal, reguleeritud eesõigusmärkidega';
    else if (la === 'Liiklusreguleerijad') t = 'liikluse juhtimine liiklusreguleerijatega';
    else if (la === 'Liikuv töökoht (TMA)') t = 'liikuva töökoha kaitse hoiatustõkkega haagisel (TMA)';
    else t = 'töömaa tähistus liiklust sulgemata';
    return t + (ku ? `; ehituse kestus kuni ${fmtN(ku)} kuud` : '');
  }
  // ctx: { set, prices, today }; r = calc(c)
  function letterHTML(c, r, ctx) {
    ctx = ctx || {};
    const set = ctx.set || {}, prices = ctx.prices || [];
    const vat = num(set.km);
    const autoRow = r.rows.find(x => x.auto && x.on);
    const cell = (x, k) => !x.on ? (k === 'p' ? 'ei paku' : '') : x.zero ? (k === 'p' ? '—' : '') : eur(k === 'p' ? x.pp : x.s);
    const rows = r.rows.map(x => `<tr><td>${esc(x.art)}</td><td>${esc(x.nm)}</td><td style="text-align:right">${x.on ? esc(fmtN(x.q)) : ''}</td><td>${x.on ? esc(x.u) : ''}</td><td style="text-align:right;white-space:nowrap">${cell(x, 'p')}</td><td style="text-align:right;white-space:nowrap">${cell(x, 's')}</td></tr>`).join('');
    const tr = set.tingimused ? (/^https?:\/\//i.test(set.tingimused) ? `<a href="${esc(set.tingimused)}">${esc(set.tingimused)}</a>` : esc(set.tingimused)) : '';
    const rentM = Math.max(0, ...(c.rent || []).map(x => num(x.m)));
    const eq = equipmentSummary(c.rent, prices);
    const lisaTxt = (c.lisa || []).filter(x => num(x.q) && num(priceOf(prices, x.pid).p)).map(x => `${esc(x.nm || priceOf(prices, x.pid).nm)} (${esc(fmtN(x.q))} ${esc(priceOf(prices, x.pid).k === 'h' ? 'h' : 'tk')})`);
    const inc = autoRow ? [
      ...(c.lkp || c.koo ? [[c.lkp ? 'ajutise liikluskorralduse projekti koostamine' : '', c.koo ? 'kooskõlastamine' : ''].filter(Boolean).join(' ja ')] : []),
      eq ? `liikluskorraldusvahendite rent${rentM ? ` kuni ${fmtN(rentM)} kuud` : ''}: ${esc(eq)}` : '',
      `vahendite transport, paigaldus${r.et ? `, ümberseadistus (${r.et} ${r.et === 1 ? 'kord' : 'korda'})` : ''} ja demontaaž`,
      r.visits ? `hooldus- ja kontrollkäigud ${esc(fmtN(c.hk))} korda kuus (kokku ${r.visits}), kahjustatud või kadunud vahendite taastamine hoolduskäikudel` : '',
      num(c.it) && num(priceOf(prices, 'info').p) ? `ehitusobjekti infotahvlid 595a (${esc(fmtN(c.it))} tk)` : '',
      ...lisaTxt
    ].filter(Boolean) : [];
    const ar = c.alt && c.alt.on ? calcAlt(c, prices) : null;
    const altRow = ar && ar.rows.find(x => x.auto && x.on);
    const ee = [...lines(c.ee).map(esc),
      r.ext > 0 ? `Rendi pikendamine ${eur(r.ext)} iga järgneva kuu eest (km-ta)` : '',
      r.callout > 0 && num(c.km) ? `Lisakäik väljakutsel (nt kolmandate isikute kahjustatud vahendite taastamine) ${eur(r.callout)} (km-ta)` : ''].filter(Boolean);
    const valid = num(set.kehtivus) || 30, d0 = c.kuupaev || ctx.today || '';
    return `<p>Tere${c.ki ? ' ' + esc(String(c.ki).split(' ')[0]) : ''}!</p>
<p>Täname hinnapäringu eest. ${esc(set.firma || 'RPE Liikluskorraldus OÜ')} esitab hinnapakkumise ${c.rh ? 'riigihanke ' + esc(c.rh) + ' ' : ''}${c.nm ? '„' + esc(c.nm) + '“ ' : ''}ajutise liikluskorralduse töödele${c.tl ? ' (tellija ' + esc(c.tl) + ')' : ''}.</p>
<p>Pakkumises on arvestatud lahendus: ${esc(solutionText(c))}.</p>
<p style="font-size:13px;color:#555">Pakkumise nr ${esc(c.nr || '')}, ${fmtDate(d0)}</p>
<table style="border-collapse:collapse"><tr><th>Art</th><th>Nimetus</th><th>Maht</th><th>Ühik</th><th>Ühikhind</th><th>Maksumus</th></tr>${rows}
<tr><td colspan="5"><b>Kokku (km-ta)</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot)}</b></td></tr>
<tr><td colspan="5">Käibemaks ${esc(vat)}%</td><td style="text-align:right;white-space:nowrap">${eur(r.tot * vat / 100)}</td></tr>
<tr><td colspan="5"><b>Kokku koos km-ga</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot * (1 + vat / 100))}</b></td></tr></table>
${inc.length ? `<p><b>Rida ${esc(autoRow.art)} sisaldab:</b></p><ul>${inc.map(s => `<li>${s}</li>`).join('')}</ul>` : ''}
${altRow ? `<p><b>Alternatiiv:</b> ${esc(solutionText(c, c.alt.la))} – rea ${esc(altRow.art)} hind ${eur(altRow.s)} (km-ta)${ar.ext > 0 ? `, pikendus ${eur(ar.ext)} kuus` : ''}.${c.alt.la === 'Eesõigusmärgid' ? ' Eesõigusmärgid on lubatud lühikesel kitsendusel väikese liiklussageduse ja hea nähtavuse korral (Transpordiameti juhend KT 025 J30, tabel 5); lõplik lahendus selgub kooskõlastamisel.' : ''}</p>` : ''}
<p><b>Eeldused:</b></p><ul>${ee.map(s => `<li>${s}</li>`).join('')}</ul>
${lines(c.ei).length ? `<p><b>Pakkumine ei sisalda:</b></p><ul>${lines(c.ei).map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
<p>Hinnad on eurodes ja käibemaksuta, kui pole märgitud teisiti. Pakkumine kehtib ${esc(valid)} päeva${d0 ? ` (kuni ${fmtDate(addDays(d0, valid))})` : ''}.${tr ? ' Hinnapakkumise tingimused: ' + tr : ''}</p>
<p>${esc(set.allkiri || '').replace(/\n/g, '<br>')}</p>`;
  }
  // HTML → lihttekst (testid ja kontroll)
  const letterText = html => String(html).replace(/<li>/g, '\n• ').replace(/<\/(p|tr|table|ul)>/g, '\n').replace(/<\/t[dh]>/g, '\t').replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/ /g, ' ').replace(/\n{2,}/g, '\n').trim();

  // Hoiatused redaktorile (lihttekst; app.js lisab lingid)
  function warnings(c, r, prices) {
    const w = [];
    const z = (prices || []).filter(p => !num(p.p) && (p.id === 'too' || (p.id === 'km' && num(c.km)) || (c.rent || []).some(x => x.pid === p.id) || (c.lisa || []).some(x => x.pid === p.id) || (p.id === 'lkp' && c.lkp) || (p.id === 'koo' && c.koo) || (p.id === 'info' && num(c.it))));
    if (z.length) w.push({ k: 'price', t: `Hinnakirjas puudub hind: ${z.map(p => p.nm).join(', ')}.` });
    const z0 = r.rows.filter(x => x.zero).map(x => x.art);
    if (z0.length) w.push({ k: 'kl', t: `Kululoendi ridadel ${z0.join(', ')} on ühikhind 0 – sisesta hind või võta linnuke ära („ei paku“). Kaaskirjas on nende hind „—“.` });
    if (!num(c.km)) w.push({ k: 'km', t: 'Kaugus baasist on 0 km – transport ja sõiduaeg jäävad arvestamata.' });
    if (!(c.rent || []).length && c.la !== 'Liikuv töökoht (TMA)') w.push({ k: 'rent', t: 'Rendivahendeid pole – rea 70901 hinnas on ainult töö ja ühekordsed kulud.' });
    const longM = (c.rent || []).filter(x => num(x.m) > num(c.ku) && num(c.ku) > 0);
    if (longM.length) w.push({ k: 'rentm', t: `Mõne vahendi rendikestus on pikem kui ehituse kestus (${fmtN(c.ku)} kuud) – kontrolli kuud.` });
    if (c.la === 'Sulgemine ja ümbersõit' && num(c.sulg) > num(c.ku) && num(c.ku)) w.push({ k: 'sulg', t: 'Sulgemise kestus on pikem kui ehituse kestus.' });
    const day = r.tripH + num(c.ph);
    if (num(c.km) && day > 12) w.push({ k: 'day', t: `Paigalduspäev koos sõiduga on ~${fmtN(Math.round(day * 10) / 10)} h – kaalu paigaldust kahel päeval või majutust (lisa lisateenusena).` });
    if (num(c.km) > 60 && ['Sulgemine ja ümbersõit', 'Ajutised foorid', 'Eesõigusmärgid'].includes(c.la)) w.push({ k: 'far', t: `Objekt on ${fmtN(c.km)} km kaugusel: hoiatus-, eesõigus- ja keelumärgi puudus tuleb kõrvaldada 2 h jooksul (KT 025 J30 p 8.3.6) – lepi kokku, et esmase taastamise teeb peatöövõtja kohapealne vastutaja${num(c.hk) > 2 && c.la !== 'Ajutised foorid' ? ', ja kaalu hoolduskäike 2× kuus' : ''}.` });
    if ((c.lisa || []).some(x => !num(x.q))) w.push({ k: 'lisa', t: 'Lisateenuse kogus on 0 – sisesta kogus või eemalda rida.' });
    if (num(c.hk) && num(c.hb) === 0 && c.hb !== undefined) w.push({ k: 'hb', t: 'Hoolduskäigu inimeste arv on 0 – hoolduse töö jääb arvestamata.' });
    return w;
  }

  const api = { num, r2, esc, eur, fmtN, fmtDate, addDays, LA, calc, calcAlt, suggestRent, suggestLisa, defaultsFor, row70901, blankOffer, buildOffer, matchPrice, letterHTML, letterText, solutionText, equipmentSummary, warnings };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RPECalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
