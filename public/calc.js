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
  // Rea hind: pakkumises käsitsi sisestatud (r.hind) või hinnakirjast
  const hasOwn = r => r && r.hind !== undefined && r.hind !== null && r.hind !== '';
  const rowPrice = (r, prices) => hasOwn(r) ? num(r.hind) : num(priceOf(prices, r && r.pid).p);
  const has = (prices, id) => (prices || []).some(p => p.id === id);
  const savedPrices = (c, prices) => Array.isArray(c.snap?.hinnad) && !c.snapLive
    && ['saadetud', 'voidetud', 'kaotatud'].includes(c.staatus) ? c.snap.hinnad : prices;

  // ---------- arvutus ----------
  // Rea 70901 kogusumma = rent + transport + töö (sh sõiduaeg) + ühekordsed kulud + lisateenused + juurdehindlus.
  // Paigaldus, demontaaž ja etapimuudatused tehakse kogu brigaadiga (br), hoolduskäigud hoolduse inimestega (hb; puudumisel = br).
  function calc(c, prices) {
    const pp = id => num(priceOf(prices, id).p);
    const to = pp('too'), kmp = pp('km');
    const rentRows = Array.isArray(c.rent) ? c.rent : [];
    const rp = r => hasOwn(r) ? num(r.hind) : pp(r.pid);
    const rent = rentRows.reduce((s, r) => s + num(r.q) * num(r.m) * rp(r), 0);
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
    const tk = c.tk === undefined || c.tk === null || c.tk === '' ? 1 : (num(c.tk) || 1); // öötöö lisa (variant „Öine töö“)
    const labour = (travelH + workH) * to * tk;
    const once = (c.lkp ? pp('lkp') : 0) + (c.koo ? pp('koo') : 0) + num(c.it) * pp('info');
    const lisa = (Array.isArray(c.lisa) ? c.lisa : []).reduce((s, x) => s + num(x.q) * rp(x), 0);
    const sub = rent + transport + labour + once + lisa;
    const mkp = num(c.mk) / 100;
    const mk = sub * mkp;
    const lk = sub + mk;
    const monthRent = rentRows.reduce((s, r) => s + num(r.q) * rp(r), 0);
    const visitCost = 2 * km * kmp + (tripH + hh) * hb * to; // üks hoolduskäik (transport + sõit + töö)
    const monthMaint = num(c.hk) * visitCost;
    const ext = (monthRent + monthMaint) * (1 + mkp);
    const callout = visitCost * (1 + mkp);
    let tot = 0;
    const kl = Array.isArray(c.kl_rows) ? c.kl_rows : [];
    const rows = kl.map(r => {
      const q0 = num(r.q) || 0; const q = r.auto && q0 <= 0 ? 1 : q0;
      // käsitsi hind; kui puudub, hinnakirja vaste (ka hiljem lisatud hind jõuab vanadesse pakkumistesse)
      // p0 = kasutaja sisestas teadlikult 0 € (nt tellija enda rida) – siis hinnakirjast ei võeta
      const own = r.p0 ? 0 : num(r.p) || (r.auto ? 0 : r.pid ? pp(r.pid) : num((matchPrice(r, prices) || {}).p));
      const p = r2(r.auto ? lk / q : own); const s = r.on ? r2(p * q) : 0; tot += s;
      return Object.assign({}, r, { pp: p, s, zero: !!(r.on && !r.auto && !p && !r.p0) });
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

  // ---------- variandid ----------
  // c.variandid = [{ nimi, la, on, rent, hk?, lisa?, ph?, dh?, et?, oolisa? }] – iga variant on sama pakkumine (kululoend, projekt,
  // sõidud) teiste vahendite / lahendusega. Väli puudub → põhipakkumise väärtus. Vana c.alt → üks variant (migrate).
  const VAR_NUM = ['hk', 'hh', 'ph', 'dh', 'br', 'hb', 'et', 'eth', 'it', 'mk'];
  const variantsOf = c => Array.isArray(c.variandid) ? c.variandid : (c.alt && Array.isArray(c.alt.rent) ? [{ nimi: c.alt.la, la: c.alt.la, on: c.alt.on !== false, rent: c.alt.rent, hk: c.alt.hk }] : []);
  function variantOffer(c, v) {
    const a = Object.assign({}, c, { la: v.la || c.la, rent: Array.isArray(v.rent) ? v.rent : c.rent });
    for (const k of VAR_NUM) if (v[k] !== undefined && v[k] !== null && v[k] !== '') a[k] = v[k];
    if (Array.isArray(v.lisa)) a.lisa = v.lisa;
    if (num(v.oolisa)) a.tk = 1 + num(v.oolisa) / 100;
    return a;
  }
  const calcVariant = (c, v, prices) => calc(variantOffer(c, v), prices);
  // Vana pakkumine (c.alt) → c.variandid; summa ei muutu (põhipakkumise arvutus alt-ist ei sõltu)
  function migrate(c) {
    if (!c || typeof c !== 'object') return c;
    if (!Array.isArray(c.variandid)) c.variandid = c.alt && Array.isArray(c.alt.rent) ? variantsOf(c).map(v => Object.assign({}, v, { rent: v.rent.map(x => Object.assign({}, x)) })) : [];
    c.alt = null;
    return c;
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

  // Soovitatavad variandid. on = kaaskirja (foorid ↔ eesõigusmärgid ja tehisaru alternatiiv kohe; reguleerijad ja öötöö soovitusena)
  const REG_DAY_H = 8, REG_N = 2;
  function suggestVariants(o, x) {
    x = x || {};
    const g = x.g || {}, ai = x.ai, prices = x.prices || [], allText = x.allText || '';
    const opt = { ymb: x.ymb, jala: x.jala };
    const out = [];
    const add = v => { if (out.length < 4 && !out.some(y => y.la === v.la && !!num(y.oolisa) === !!num(v.oolisa))) out.push(v); };
    const forLa = (la, on, why, rent) => { const d = defaultsFor(la, { km: o.km, sulg: o.sulg, ku: o.ku }); return { nimi: la, la, on, pohjendus: why || '', rent: rent || suggestRent(la, o.ku, o.sulg, prices, opt), hk: d.hk, ph: d.ph, dh: d.dh }; };
    const pair = ['Ajutised foorid', 'Eesõigusmärgid'];
    // Kui projekt näeb ette sulgemise (sild lammutatakse / ehitatakse uus), ei ole ühe raja lahendused (foorid, eesõigus, reguleerijad) võimalikud
    const mustClose = o.la === 'Sulgemine ja ümbersõit' && /lammuta|demonteeri|ette nähtud (?:liikluse |tee |silla )?sulgemine|sulgemine (?:on )?lubatud|silla sulgemine/i.test(allText);
    if (ai && ai.alternatiiv && LA.includes(ai.alternatiiv.la) && ai.alternatiiv.la !== o.la && !(mustClose && ai.alternatiiv.la !== 'Sulgemine ja ümbersõit')) {
      const v = forLa(ai.alternatiiv.la, true, ai.alternatiiv.pohjendus, Array.isArray(ai.alternatiiv.vahendid) && ai.alternatiiv.vahendid.length ? ai.alternatiiv.vahendid.map(v => Object.assign({}, v)) : null);
      add(v);
    }
    const both = /foor/i.test(allText) && /eesõigus/i.test(allText) || (g.found || []).some(f => /kahte varianti/.test(f));
    if (both && pair.includes(o.la)) add(forLa(pair[1 - pair.indexOf(o.la)], true, 'Klient mainib nii foore kui eesõigusmärke'));
    const regMention = !!g.reguleerijad || /reguleerija/i.test(allText) && !/reguleerija\w*\s+(?:ei|pole)\b|(?:ei|pole)[^.\n]{0,20}reguleerija/i.test(allText);
    if (regMention && (pair.includes(o.la) || o.la === 'Töömaa tähistus') && has(prices, 'reg')) {
      const v = forLa('Liiklusreguleerijad', false, `Hinnanguliselt ${REG_N} reguleerijat × ${REG_DAY_H} h tööpäeval`);
      const days = Math.max(1, Math.round((num(o.ku) || 1) * 21));
      v.lisa = [...(o.lisa || []).filter(l => l.pid !== 'reg').map(l => Object.assign({}, l)), { pid: 'reg', q: REG_N * REG_DAY_H * days, nm: `Liiklusreguleerijad ${REG_N} × ${REG_DAY_H} h × ${days} tööpäeva` }];
      add(v);
    }
    if (o.la === 'Liiklusreguleerijad') add(forLa('Ajutised foorid', false, 'Pikemal tööl on foorid tavaliselt soodsamad kui reguleerijad'));
    if (g.oo) add({ nimi: 'Öine töö', la: o.la, on: false, oolisa: 50, pohjendus: 'Päringus on mainitud öötööd – paigaldus, ümberseadistused ja demontaaž öösel (öölisa)' });
    return out;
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

  // ---------- õppimine kasutaja parandustest ----------
  // o.soovitus = buildOfferi esialgne soovitus (enne kohandusi); saatmisel võrreldakse lõplikuga (lib/learn.js → opitud.json).
  // Server annab reeglid (sama parandus ≥ 2 korda ja enamikul juhtudel); applyLearned rakendab need ja jätab tagasivõtmise info.
  const LEARN_NUM = { hk: 'Hooldusi kuus', hb: 'Inimesi hoolduskäigul', hh: 'Töötunde hoolduse kohta', ph: 'Paigaldus, töötunde', dh: 'Demontaaž, töötunde' };
  const klKey = s => String(s || '').toLowerCase().replace(/(?<![0-9a-zõäöüšž])(oü|as|aktsiaselts|osaühing|mtü)(?![0-9a-zõäöüšž])/g, ' ').replace(/[^0-9a-zõäöüšž]+/g, ' ').trim();
  const klRowKey = r => String((r && r.nm) || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
  const sumBy = rows => { const m = {}; for (const r of Array.isArray(rows) ? rows : []) if (r && r.pid) m[r.pid] = Math.round(((m[r.pid] || 0) + num(r.q)) * 100) / 100; return m; };
  const cloneJ = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  function suggestionOf(o) {
    const s = { la: o.la, kl: o.kl || '', rent: sumBy(o.rent), lisa: sumBy(o.lisa), kl_on: {} };
    for (const k of Object.keys(LEARN_NUM)) s[k] = num(o[k]);
    for (const r of o.kl_rows || []) if (!r.auto && klRowKey(r) && !(klRowKey(r) in s.kl_on)) s.kl_on[klRowKey(r)] = !!r.on;
    return s;
  }
  // Soovitus vs lõplik pakkumine: kõik võrreldavad väljad (ka muutmata – enamuse arvestamiseks)
  function diffSuggestion(sug, o) {
    if (!sug || !o) return [];
    const out = [{ f: 'la', from: sug.la, to: o.la }];
    for (const k of Object.keys(LEARN_NUM)) if (sug[k] !== undefined) out.push({ f: k, from: num(sug[k]), to: num(o[k]) });
    // Märgiloendist lisatud read (allikas: 'margid') tulevad skeemist, mitte soovituse parandusest – õppimisse ei lähe
    const own = rows => (Array.isArray(rows) ? rows : []).filter(r => !r || r.allikas !== 'margid');
    for (const [f, cur] of [['rent', sumBy(own(o.rent))], ['lisa', sumBy(own(o.lisa))]]) {
      const a = sug[f] || {};
      for (const pid of [...new Set([...Object.keys(a), ...Object.keys(cur)])]) out.push({ f, pid, from: num(a[pid]), to: num(cur[pid]) });
    }
    for (const [key, on] of Object.entries(sug.kl_on || {})) {
      const r = (o.kl_rows || []).find(x => !x.auto && klRowKey(x) === key);
      if (r) out.push({ f: 'kl', key, nm: String(r.nm || '').slice(0, 120), from: !!on, to: !!r.on });
    }
    return out;
  }
  const ruleKey = r => [r.f, r.pid || '', r.key || '', JSON.stringify(r.from)].join('|');
  // learned = { reeglid: [{ la, kl ('' = kõik kliendid), f, pid?, key?, nm?, from, to, n, kokku }] }; aux = { ymb, jala, aiRent, aiLisa }
  function applyLearned(o, learned, prices, aux) {
    aux = aux || {};
    const all = (learned && Array.isArray(learned.reeglid) ? learned.reeglid : []).filter(r => r && r.la === o.la && (r.kl === '' || r.kl === klKey(o.kl)));
    // kliendi reegel enne üldist
    const rules = []; const seen = new Set();
    for (const r of all.slice().sort((a, b) => (b.kl ? 1 : 0) - (a.kl ? 1 : 0))) { const k = ruleKey(r); if (!seen.has(k)) { seen.add(k); rules.push(r); } }
    const ch = [];
    const who = r => `${r.n} korda${r.kl ? ' sellel kliendil' : ''}`;
    const laR = rules.find(r => r.f === 'la' && r.from === o.la && LA.includes(r.to) && r.to !== o.la);
    if (laR) {
      const prev = cloneJ({ la: o.la, rent: o.rent, lisa: o.lisa, variandid: o.variandid, ph: o.ph, dh: o.dh, hk: o.hk, hh: o.hh, eth: o.eth });
      const old = o.la; o.la = laR.to;
      const d = defaultsFor(o.la, { km: o.km, sulg: o.sulg, ku: o.ku });
      for (const k of ['ph', 'dh', 'hk', 'hh', 'eth']) o[k] = d[k];
      if (!aux.aiRent) o.rent = suggestRent(o.la, o.ku, o.sulg, prices, { ymb: aux.ymb, jala: aux.jala });
      if (!aux.aiLisa) o.lisa = suggestLisa(o.la, prices);
      for (const v of o.variandid || []) if (v.la === o.la && !num(v.oolisa)) Object.assign(v, { nimi: old, la: old, rent: cloneJ(prev.rent), hk: prev.hk, ph: prev.ph, dh: prev.dh });
      ch.push({ f: 'la', from: old, to: o.la, t: `Lahendus: ${old} → ${o.la} (${who(laR)})`, prev });
    }
    for (const r of rules) {
      if (r.f in LEARN_NUM) {
        if (num(o[r.f]) !== num(r.from) || num(r.to) === num(r.from) || num(r.to) < 0) continue;
        o[r.f] = num(r.to); ch.push({ f: r.f, from: num(r.from), to: num(r.to), t: `${LEARN_NUM[r.f]}: ${fmtN(r.from)} → ${fmtN(r.to)} (${who(r)})` });
      } else if (r.f === 'rent' || r.f === 'lisa') {
        const list = Array.isArray(o[r.f]) ? o[r.f] : (o[r.f] = []);
        const cur = sumBy(list)[r.pid] || 0, to = Math.max(0, num(r.to));
        if (num(cur) !== num(r.from) || to === num(r.from) || (r.f === 'rent' && !has(prices, r.pid))) continue;
        const prev = cloneJ(list.filter(x => x.pid === r.pid)); const at = list.findIndex(x => x.pid === r.pid);
        const rest = list.filter(x => x.pid !== r.pid);
        let rows = [];
        if (to > 0 && prev.length && cur > 0) {
          rows = prev.map(x => Object.assign({}, x, { q: Math.round(num(x.q) * to / cur) }));
          const diff = to - rows.reduce((s2, x) => s2 + x.q, 0); const big = rows.reduce((b, x, i) => (x.q > rows[b].q ? i : b), 0); rows[big].q = Math.max(0, rows[big].q + diff);
          rows = rows.filter(x => x.q > 0);
        } else if (to > 0) rows = [r.f === 'rent' ? { pid: r.pid, q: to, m: num(o.ku) || 1, nm: `${priceOf(prices, r.pid).nm} (varasemate pakkumiste põhjal)` } : { pid: r.pid, q: to, nm: `${priceOf(prices, r.pid).nm} (varasemate pakkumiste põhjal)` }];
        rest.splice(at < 0 ? rest.length : Math.min(at, rest.length), 0, ...rows); o[r.f] = rest;
        const nm = priceOf(prices, r.pid).nm || r.pid;
        ch.push({ f: r.f, pid: r.pid, from: num(r.from), to, prev, t: `${r.f === 'rent' ? 'Rent' : 'Lisateenus'} „${nm}“: ${to === 0 ? 'eemaldatud' : num(r.from) === 0 ? 'lisatud ' + fmtN(to) : fmtN(r.from) + ' → ' + fmtN(to)} (${who(r)})` });
      } else if (r.f === 'kl') {
        const rows = (o.kl_rows || []).filter(x => !x.auto && klRowKey(x) === r.key && !!x.on === !!r.from);
        if (!rows.length || !!r.to === !!r.from) continue;
        rows.forEach(x => { x.on = !!r.to; });
        ch.push({ f: 'kl', key: r.key, from: !!r.from, to: !!r.to, t: `Kululoendi rida „${rows[0].nm}“: ${r.to ? 'pakun' : 'ei paku'} (${who(r)})` });
      }
    }
    return ch;
  }
  // Võta kohandus tagasi (i = indeks; undefined = kõik, tagurpidi järjekorras). Lahenduse tagasivõtmine taastab kõik.
  function undoLearned(o, i) {
    const list = Array.isArray(o.kohandused) ? o.kohandused : [];
    if (i === undefined || (list[i] && list[i].f === 'la')) { for (let k = list.length - 1; k >= 0; k--) undoOne(o, list[k]); o.kohandused = []; return o; }
    const k = list[i]; if (!k) return o;
    undoOne(o, k); list.splice(i, 1); return o;
  }
  function undoOne(o, k) {
    if (k.f === 'la') { Object.assign(o, cloneJ(k.prev)); return; }
    if (k.f in LEARN_NUM) { o[k.f] = k.from; return; }
    if (k.f === 'rent' || k.f === 'lisa') {
      const list = Array.isArray(o[k.f]) ? o[k.f] : []; const at = list.findIndex(x => x.pid === k.pid);
      const rest = list.filter(x => x.pid !== k.pid); rest.splice(at < 0 ? rest.length : Math.min(at, rest.length), 0, ...cloneJ(k.prev || [])); o[k.f] = rest; return;
    }
    if (k.f === 'kl') (o.kl_rows || []).forEach(x => { if (!x.auto && klRowKey(x) === k.key) x.on = !!k.from; });
  }

  function blankOffer(set) {
    return { staatus: 'mustand', rh: '', kl: '', ki: '', email: '', dl: '', nm: '', tl: '', la: 'Töömaa tähistus', ku: 3, sulg: 0, ymb: 0, km: 0, ph: 4, dh: 3, hk: 4, hh: 1, br: 2, hb: 1, et: 0, eth: 4, kk: 70, it: 2, mk: 0, lkp: true, koo: true, ee: '', ei: (set && set.ei_sisalda) || '', markus: '', kysimused: '', rent: [], lisa: [], alt: null, kl_rows: [row70901()], summa: 0 };
  }

  function documentReview(files) {
    return (files || []).map(f => {
      const d = f.doc || {}, facts = [];
      if (f.kl) facts.push(`Kollaseid kululoendiridu ${f.kl.rows.length}: ${f.kl.rows.map(row => row.art).filter(Boolean).join(', ')}.`);
      if (d.sulg) facts.push(`Dokumendis märgitud sulgemise kestus: ${fmtN(d.sulg)} kuud.`);
      if (d.ymbersoit_km) facts.push(`Ümbersõit ca ${fmtN(d.ymbersoit_km)} km${d.teed?.length ? ' teedel ' + d.teed.join(', ') : ''}.`);
      if (d.kooskolastab_toovotja) facts.push('Ümbersuunamise kooskõlastused hangib töövõtja.');
      if (d.jalakaijad_kogu_ehitus) facts.push('Jalakäijate ülepääs tuleb tagada kogu ehituse vältel.');
      else if (d.jalakaijad) facts.push('Dokumendis on jalakäijate liikluskorralduse nõue.');
      for (const mark of d.margid || []) facts.push(`Dokumendis märgitud liiklusmärk ${mark.code}: ${mark.count} tk${mark.spec ? '. ' + mark.spec : ''}.`);
      if (d.tahisposte) facts.push(`Dokumendis nimetatud tähisposte ${d.tahisposte} tk. Võrdle kululoendi mahtudega.`);
      if (f.skeem?.length) facts.push(`Jooniselt tuvastatud tähised: ${f.skeem.map(row => row.code + (row.variant ? ' ' + row.variant : '') + ' × ' + row.count).join(', ')}. Kontrolli, kas need on püsivad või ajutised.`);
      return { nimi: f.name, liik: f.kind, info: f.note || '', faktid: facts };
    });
  }

  // g = päringu analüüs (parse + valikuliselt tehisaru), files = sellele päringule määratud manused
  // Vahendite loogika kontroll (eriti tehisaru soovituse järel):
  //  • sulgemine ja ümbersõit: foore/akusid ei ole (liiklus ei läbi töömaad); püsttähised 686 ainult sulgemiseta perioodil;
  //    kui ehitus kestab kauem kui sulgemine, peavad olema töömaa märgid ülejäänud ajaks;
  //  • ükski rendiaeg ei ole pikem kui ehituse kestus;
  //  • lisateenused, mis on tegelikult kululoendi read (püsimärgid, tähispostid, piirded), eemaldatakse – muidu topelt.
  function tidyOffer(o, prices, opt) {
    opt = opt || {};
    const notes = [];
    const ku = num(o.ku), closure = o.la === 'Sulgemine ja ümbersõit', s = closure ? Math.min(num(o.sulg) || ku, ku || 99) : 0;
    o.rent = Array.isArray(o.rent) ? o.rent : [];
    if (closure) {
      const n0 = o.rent.length;
      o.rent = o.rent.filter(r => r.pid !== 'foor' && r.pid !== 'aku');
      if (o.rent.length < n0) notes.push('Ajutised foorid eemaldati – tee on suletud ja liiklus suunatakse ümbersõidule, foore pole vaja.');
      const open = ku > s ? Math.round((ku - s) * 10) / 10 : 0;
      for (let i = o.rent.length - 1; i >= 0; i--) {
        const r = o.rent[i];
        if (r.pid !== 'ptah') continue;
        if (!open) { o.rent.splice(i, 1); notes.push('Püsttähised 686 eemaldati – suletud teel neid ei vajata.'); }
        else if (num(r.m) > open && num(r.m) <= s) { r.m = open; if (!/sulgemiseta/.test(r.nm || '')) r.nm = (r.nm || 'Püsttähised 686') + ' (sulgemiseta perioodil)'; }
      }
      if (open && !o.rent.some(r => num(r.m) > s) && has(prices, 'mark')) {
        o.rent.push({ pid: 'mark', q: 4, m: ku, nm: 'Töömaa hoiatusmärgid (158, kiirus) sulgemiseta perioodil' });
        notes.push(`Lisatud töömaa hoiatusmärgid ehituse lõpuni (${fmtN(ku)} kuud) – sulgemine kestab ${fmtN(s)} kuud, ülejäänud ajal on tee avatud ja töömaa tähistatud.`);
      }
    }
    if (ku) for (const r of o.rent) if (num(r.m) > ku) r.m = ku;
    // kululoendi ridadega kattuvad lisateenused
    const klOn = (o.kl_rows || []).filter(r => r.on && !r.auto);
    const words = klOn.flatMap(r => String(r.nm || '').toLowerCase().match(/[a-zõäöüšž]{7,}/g) || []).filter(w => !/^(ajutine|liikluskorraldus|paigaldus|valmistamine|kollane|muldesse|piirdel)$/.test(w));
    if (Array.isArray(o.lisa) && klOn.length) {
      const keep = [];
      for (const l of o.lisa) {
        const n = String(l.nm || '').toLowerCase();
        const hit = klOn.find(r => (r.art && n.includes(String(r.art).toLowerCase())) ) || (words.some(w => n.includes(w)) ? klOn.find(r => words.some(w => n.includes(w) && String(r.nm || '').toLowerCase().includes(w))) : null);
        if (hit) notes.push(`Lisateenus „${String(l.nm || '').slice(0, 60)}“ eemaldati – see on kululoendi real ${hit.art} eraldi hinnaga.`); else keep.push(l);
      }
      o.lisa = keep;
    }
    return notes;
  }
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
    // Etapiviisiline sulgemine: suletud etappide kogukestus = sulgemise vahendite rendiaeg, iga etapivahetus = ümberseadistus
    const etapid = (Array.isArray(g.etapid) && g.etapid.length ? g.etapid : (docs.find(d => Array.isArray(d.etapid) && d.etapid.length) || {}).etapid) || null;
    const etKnown = etapid && etapid.every(e => num(e.kestus_kuud) > 0);
    const closedSum = etapid ? etapid.filter(e => e.sulgemine).reduce((s, e) => s + num(e.kestus_kuud), 0) : 0;
    const closedTotal = etapid && etapid.some(e => e.sulgemine) && etapid.filter(e => e.sulgemine).every(e => num(e.kestus_kuud) > 0) ? Math.round(closedSum * 10) / 10 : 0;
    if (etapid) {
      o.etapid = etapid.map(e => Object.assign({ nimi: String(e.nimi || ''), kestus_kuud: num(e.kestus_kuud) || null, sulgemine: !!e.sulgemine }, e.kestus ? { kestus: String(e.kestus) } : {}));
      if (!num(g.ku) && etKnown) o.ku = Math.max(0.5, Math.ceil(etapid.reduce((s, e) => s + num(e.kestus_kuud), 0) * 2 - 1e-9) / 2);
    }
    const sulg = closedTotal || num(g.sulg) || num((docs.find(d => d.sulg) || {}).sulg);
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
    if (etapid && etapid.length > 1) o.et = Math.min(10, Math.max(num(o.et), etapid.length - 1));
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
    const tidyNotes = tidyOffer(o, prices, { jala });
    // Variandid: foorid ↔ eesõigusmärgid ↔ reguleerijad, päevane ↔ öine töö (kaaskirjas võrdlustabel)
    o.variandid = suggestVariants(o, { g, ai, allText, prices, ymb, jala });

    // Esialgne soovitus (õppimiseks) ja varasemate pakkumiste parandused (ctx.learned, vt applyLearned)
    o.soovitus = suggestionOf(o);
    if (ctx.learned) { const ch = applyLearned(o, ctx.learned, prices, { ymb, jala, aiRent: !!(ai && rentOk(ai.vahendid)), aiLisa: !!(ai && rentOk(ai.lisateenused)) }); if (ch.length) o.kohandused = ch; }

    const closure = o.la === 'Sulgemine ja ümbersõit';
    o.ee = [
      closure && o.sulg ? `Ehituse ja rendi kestus kuni ${fmtN(o.ku)} kuud, sellest liiklus suletud ja ümbersõidul kuni ${fmtN(o.sulg)} kuud` : `Ehituse ja rendi kestus kuni ${fmtN(o.ku)} kuud`,
      closure && (ymb || teed.length) ? `Ümbersõit${teed.length ? ' mööda teid nr ' + teed.join(', ') : ''}${ymb ? `, pikkus ca ${fmtN(ymb)} km` : ''}; ümbersõidu marsruut kooskõlastatakse tellijaga` : '',
      rajatis ? 'Ajutise möödasõidutee / rajatise ehitab ja hooldab peatöövõtja; RPE tähistab selle ja korraldab liikluse vastavalt kooskõlastatud skeemile' : '',
      jala ? 'Jalakäijate läbipääsu lahendus ja tööjaotus täpsustatakse enne paigaldust' : '',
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
      ...tidyNotes,
      ...(o.kohandused ? ['Kohandatud varasemate pakkumiste põhjal: ' + o.kohandused.map(k => k.t).join('; ')] : []),
      ...(o.etapid ? [`Etapid: ${o.etapid.map(e => `${e.nimi}${e.kestus ? ' ' + e.kestus : ''}${e.sulgemine ? ' (suletud)' : ''}`).join(', ')}`] : []),
      ...sent.map(s => '• ' + s), ...(g.links || []).map(l => 'Link: ' + l),
      ai && ai.vahendid && ai.vahendid.length ? 'Vahendid soovitas tehisaru – kontrolli kogused üle.' : 'Vahendite kogused on tüüpskeemi järgi soovituslikud – kontrolli üle.',
      num(o.km) ? '' : 'Sisesta kaugus baasist – transport ja sõiduaeg sõltuvad sellest.'].filter(Boolean).join('\n');
    o.kuupaev = ctx.today || new Date().toISOString().slice(0, 10);
    o.allikas = { kiri: String(text || '').slice(0, 60000), failid: files.map(f => f.name), dokumendid: documentReview(files),
      rendiallikas: ai && rentOk(ai.vahendid) ? 'tehisaru' : 'tuupskeem' };
    if (g.asukoht) o.asukoht = g.asukoht;
    if (g.rhr) o.rhr = g.rhr;
    o.margidKontrollitud = false;
    o.soov = requestOf(text, o, ai);
    try { o.summa = calc(o, prices).tot; } catch (e) { /* hinnakiri laadimata */ }
    return o;
  }

  const shorten = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n); const i = c.lastIndexOf(' '); return (i > n * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:–-]+$/, '') + '…'; };
  // ---------- mida klient RPE-lt soovib (lühidalt) ----------
  // Ainult meie töö ulatus päringukirjast (mitte kogu ehitusobjekt): palve lause, kululoendi read, kestus, tähtaeg.
  function requestOf(text, o, ai) {
    if (ai && ai.kokkuvote && String(ai.kokkuvote).trim()) return String(ai.kokkuvote).trim().slice(0, 600);
    const t = String(text || '').split(/\n-{3,}\s*Original Message|\nFrom:\s.*\n(?:Sent|Saadetud):/i)[0];
    const sents = t.replace(/\r/g, '').split(/(?<=[.!?])\s+|\n{2,}/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    let ask = sents.find(x => /\b(soovime|sooviksime|palume|palun|ootame|küsime|vajame)\b/i.test(x) && /(hinnapakkum|pakkumus|pakkumis|hinda)/i.test(x) && !/(tähtaeg|hiljemalt|esimesel võimalusel|huvitatud|ekslikult)/i.test(x)) || '';
    if (ask) {
      ask = ask.replace(/^.*?\b(soovime|sooviksime|palume|palun|ootame|küsime|vajame)\b\s*/i, '').replace(/\bTeie(lt)?\s+/gi, '').replace(/\bhinnapakkumus(t|e)?\b/i, 'hinnapakkumine').replace(/\bhinnapakkumist\b/i, 'hinnapakkumine').replace(/[.!]+$/, '');
      ask = ask.charAt(0).toUpperCase() + ask.slice(1);
      if (/\bLKV\b/.test(ask) && !/liikluskorraldus/i.test(ask)) ask += ' (ajutine liikluskorraldus)';
    } else ask = 'Hinnapakkumine ajutisele liikluskorraldusele';
    const parts = [ask + (o.rh ? ` hankel ${o.rh}` : '') + (o.tl ? `, tellija ${o.tl}` : '') + '.'];
    const rows = (o.kl_rows || []).filter(r => r.on && !(r.auto && !o.xlsx));
    if (o.xlsx && rows.length) parts.push(`Kululoendi ${/kollas/i.test(t) ? 'kollased ' : ''}read: ${rows.slice(0, 6).map(r => `${r.art} ${shorten(r.nm, 70)}`.trim()).join('; ')}${rows.length > 6 ? ` ja veel ${rows.length - 6}` : ''}.`);
    else if (/kululoend/i.test(t) && /kollas/i.test(t)) parts.push('Kululoendi kollasega märgitud read.');
    const tail = [num(o.ku) ? `ehitus kuni ${fmtN(o.ku)} kuud` : '', o.dl ? `pakkumise tähtaeg ${fmtDate(o.dl)}` : ''].filter(Boolean);
    if (tail.length) parts.push(tail.join('; ').replace(/^./, c => c.toUpperCase()) + '.');
    return parts.join(' ');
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
    const vars = variantsOf(c).filter(v => v && v.on);
    const varRows = vars.map(v => ({ v, o: variantOffer(c, v), r: calcVariant(c, v, prices) }));
    const descOf = (o, v) => {
      const e = equipmentSummary(o.rent, prices);
      return esc(solutionText(o, o.la) + (num(v && v.oolisa) ? `; paigaldus, ümberseadistused ja demontaaž öösel (öölisa ${fmtN(v.oolisa)}%)` : '')) + (e ? `<br><small>${esc(e)}</small>` : '');
    };
    const varTable = varRows.length ? `<p><b>Variandid (hinnad km-ta):</b></p>
<table style="border-collapse:collapse"><tr><th>Variant</th><th>Mis sisaldub</th><th>Pakkumine kokku</th><th>Pikendus kuus</th></tr>
<tr><td>Põhilahendus: ${esc(c.la)}</td><td>${descOf(c)}</td><td style="text-align:right;white-space:nowrap">${eur(r.tot)}</td><td style="text-align:right;white-space:nowrap">${r.ext > 0 ? eur(r.ext) : '—'}</td></tr>
${varRows.map((x, i) => `<tr><td>Variant ${i + 1}: ${esc(x.v.nimi || x.o.la)}</td><td>${descOf(x.o, x.v)}</td><td style="text-align:right;white-space:nowrap">${eur(x.r.tot)}</td><td style="text-align:right;white-space:nowrap">${x.r.ext > 0 ? eur(x.r.ext) : '—'}</td></tr>`).join('')}</table>
${varRows.some(x => x.o.la === 'Eesõigusmärgid') && c.la !== 'Eesõigusmärgid' ? '<p>Eesõigusmärgid on lubatud lühikesel kitsendusel väikese liiklussageduse ja hea nähtavuse korral (Transpordiameti juhend KT 025 J30, tabel 5); lõplik lahendus selgub kooskõlastamisel.</p>' : ''}` : '';
    const st = Array.isArray(c.etapid) ? c.etapid.filter(e => e && (e.nimi || num(e.kestus_kuud))) : [];
    const stTxt = st.length ? `<p>Tööd toimuvad ${st.length} etapis: ${st.map(e => esc(`${e.nimi || ''}${e.kestus ? ' – ' + e.kestus : num(e.kestus_kuud) ? ' – ' + fmtN(e.kestus_kuud) + (num(e.kestus_kuud) === 1 ? ' kuu' : ' kuud') : ''}${e.sulgemine ? ', liiklus suletud ja ümbersõidul' : ', liiklus avatud'}`)).join('; ')}.${r.et ? ` Iga etapivahetusega kaasneb liikluskorralduse ümberseadistus (arvestatud ${r.et} ${r.et === 1 ? 'kord' : 'korda'}).` : ''}</p>` : '';
    const ee = [...lines(c.ee).map(esc),
      r.ext > 0 ? `Rendi pikendamine ${eur(r.ext)} iga järgneva kuu eest (km-ta)` : '',
      r.callout > 0 && num(c.km) ? `Lisakäik väljakutsel (nt kolmandate isikute kahjustatud vahendite taastamine) ${eur(r.callout)} (km-ta)` : ''].filter(Boolean);
    const valid = num(set.kehtivus) || 30, d0 = c.kuupaev || ctx.today || '';
    return `<p>Tere${c.ki ? ' ' + esc(String(c.ki).split(' ')[0]) : ''}!</p>
<p>Täname hinnapäringu eest. ${esc(set.firma || 'RPE Liikluskorraldus OÜ')} esitab hinnapakkumise ${c.rh ? 'riigihanke ' + esc(c.rh) + ' ' : ''}${c.nm ? '„' + esc(c.nm) + '“ ' : ''}ajutise liikluskorralduse töödele${c.tl ? ' (tellija ' + esc(c.tl) + ')' : ''}.</p>
<p>Pakkumises on arvestatud lahendus: ${esc(solutionText(c))}.</p>
${stTxt}<p style="font-size:13px;color:#555">Pakkumise nr ${esc(c.nr || '')}, ${fmtDate(d0)}</p>
<table style="border-collapse:collapse"><tr><th>Art</th><th>Nimetus</th><th>Maht</th><th>Ühik</th><th>Ühikhind</th><th>Maksumus</th></tr>${rows}
<tr><td colspan="5"><b>Kokku (km-ta)</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot)}</b></td></tr>
<tr><td colspan="5">Käibemaks ${esc(vat)}%</td><td style="text-align:right;white-space:nowrap">${eur(r.tot * vat / 100)}</td></tr>
<tr><td colspan="5"><b>Kokku koos km-ga</b></td><td style="text-align:right;white-space:nowrap"><b>${eur(r.tot * (1 + vat / 100))}</b></td></tr></table>
${inc.length ? `<p><b>Rida ${esc(autoRow.art)} sisaldab:</b></p><ul>${inc.map(s => `<li>${s}</li>`).join('')}</ul>` : ''}
${varTable}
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
    if (r.rows.some(x => x.on && x.auto)) {
      const z = new Set();
      const checkPrice = (row, label) => {
        if (rowPrice(row, prices)) return;
        const catalog = priceOf(prices, row.pid);
        z.add(label || (!hasOwn(row) && catalog.nm !== '?' ? catalog.nm : row.nm || row.pid || 'Nimetu rida'));
      };
      if (r.workH || r.travelH) checkPrice({ pid: 'too' }, 'Töötund');
      if (r.drive) checkPrice({ pid: 'km' }, 'Transport (km)');
      if (c.lkp) checkPrice({ pid: 'lkp' }, 'Liikluskorralduse projekt');
      if (c.koo) checkPrice({ pid: 'koo' }, 'Kooskõlastus');
      if (num(c.it)) checkPrice({ pid: 'info' }, 'Infotahvel');
      for (const x of c.rent || []) if (num(x.q) && num(x.m)) checkPrice(x);
      for (const x of c.lisa || []) if (num(x.q)) checkPrice(x);
      if (z.size) w.push({ k: 'price', t: `Sisesta hind ${[...z].join(', ')}.` });
      if (c.allikas?.rendiallikas && !c.margidKontrollitud) w.push({ k: 'skeem', t: 'Kinnita ajutiste märkide ja muude vahendite kogused ning rendikestus skeemi või kontrollitud loendi järgi. Püsiv asendiplaan ja ümbersõidu kaart annavad lähteinfo.' });
    }
    const z0 = r.rows.filter(x => x.on && !x.pp).map(x => x.art || x.nm || 'nimetu rida');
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

  function draftChecks(c, r, prices, issues = warnings(c, r, prices)) {
    const blockers = issues.filter(w => ['price', 'kl', 'skeem'].includes(w.k));
    if (r.tot <= 0) blockers.push({ k: 'total', t: 'Pakkumise summa peab olema üle 0 €.' });
    return blockers;
  }

  const api = { rowPrice, hasOwn, num, r2, esc, eur, fmtN, fmtDate, addDays, LA, calc, calcAlt, calcVariant, variantOffer, variantsOf, suggestVariants, migrate, suggestionOf, diffSuggestion, applyLearned, undoLearned, klKey, klRowKey, suggestRent, suggestLisa, defaultsFor, row70901, blankOffer, buildOffer, documentReview, tidyOffer, matchPrice, letterHTML, letterText, solutionText, equipmentSummary, warnings, draftChecks, savedPrices, requestOf };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RPECalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
