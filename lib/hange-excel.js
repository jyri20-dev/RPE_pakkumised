'use strict';
// Hanke ülevaade Excelina – sama ülesehitus mis käsitsi koostatud ülevaatel (Rapla haljasalade hooldus 2027–2029):
//   Lühidalt            – sagedus, niitmise maht (valemitega), masinad osade kaupa, referentsid ja nende summa
//   Kokkuvõte           – põhiandmed, mida pakkumusega esitada, suurimad riskid, küsimused hankijale
//   Kohustused          – Teema | Nõue | Allikas | Mida see tähendab / kontroll, rühmade kaupa
//   Pindalad ja masinad – eeldused (kollased), pindalad ja töötunnid, niidukite arv, vajalik tehnika
//   Hinna arvutus       – €/ühik/kord (kollane) → aasta, kogu leping, keskmine €/m², kõik osad kokku
// Tehisaru olemasolul võetakse tekstiosad (põhiandmed, kohustused, masinad, referentsid) tehisarult; numbrid ja valemid alati rakenduselt.
const { Book, col } = require('./xlsxs');

const CL = ['I', 'II', 'III', 'IV', 'V'];
const C = { title: '224354', head: '476776', sec: 'D9E2EA', yel: 'FFF2C9', mut: '555555', blue: '0000FF', green: '008000' };
const EUR = '#,##0.00 "€";-#,##0.00 "€";"-"', INT = '#,##0';
const ST = {
  title: { b: true, sz: 14, color: 'FFFFFF', fill: C.title, v: 'center' }, titleFill: { fill: C.title },
  sub: { i: true, sz: 9, color: C.mut, wrap: true }, sec: { b: true, fill: C.sec }, secFill: { fill: C.sec },
  k: { b: true, wrap: true }, v: { wrap: true }, small: { sz: 9, color: C.mut, wrap: true },
  head: { b: true, color: 'FFFFFF', fill: C.head, wrap: true, h: 'center', v: 'center', border: true },
  cell: { sz: 10, wrap: true, border: true }, num: { sz: 10, border: true, fmt: INT }, eur: { sz: 10, border: true, fmt: EUR },
  inp: { color: C.blue, fill: C.yel, border: true }, inpEur: { color: C.blue, fill: C.yel, border: true, fmt: EUR }, inpPct: { color: C.blue, fill: C.yel, border: true, fmt: '0%' },
  inpDec: { color: C.blue, fill: C.yel, border: true, fmt: '0.0000' }, link: { color: C.green, border: true }, bold: { b: true }, boldNum: { b: true, fmt: INT }, boldEur: { b: true, fmt: EUR }, big: { b: true, sz: 12, fmt: EUR },
};

// Lehe kirjutaja: rida-realt nagu käsitsi tehtud tabelis
class W {
  constructor(sh, widths) { this.sh = sh; this.w = widths; this.n = widths.length; this.r = 1; }
  lines(text, cols) { const w = cols.reduce((t, c) => t + (this.w[c - 1] || 10), 0) * 1.15; return String(text || '').split('\n').reduce((t, l) => t + Math.max(1, Math.ceil(l.length / w)), 0); }
  fit(r, text, cols, min = 15) { const n = this.lines(text, cols); if (n > 1) this.sh.height(r, Math.max(min, n * 13 + 3)); }
  title(t, sub) {
    for (let c = 1; c <= this.n; c++) this.sh.set(this.r, c, null, ST.titleFill);
    this.sh.set(this.r, 1, t, ST.title).height(this.r, 24); this.r++;
    if (sub) { this.sh.set(this.r, 1, sub, ST.sub).merge(this.r, 1, this.r, this.n); this.fit(this.r, sub, [...Array(this.n)].map((_, i) => i + 1)); this.r++; }
    this.r++;
  }
  sec(t) { for (let c = 1; c <= this.n; c++) this.sh.set(this.r, c, null, ST.secFill); this.sh.set(this.r, 1, t, ST.sec); this.r++; }
  kv(k, v) {
    if (v === undefined || v === null || v === '') return;
    this.sh.set(this.r, 1, k, ST.k).set(this.r, 2, String(v), ST.v); if (this.n > 2) this.sh.merge(this.r, 2, this.r, this.n);
    this.fit(this.r, String(v), [...Array(this.n - 1)].map((_, i) => i + 2)); this.r++;
  }
  line(t, st = ST.v) { this.sh.set(this.r, 1, t, st).merge(this.r, 1, this.r, this.n); this.fit(this.r, t, [...Array(this.n)].map((_, i) => i + 1)); this.r++; }
  head(arr) { arr.forEach((h, i) => this.sh.set(this.r, i + 1, h, ST.head)); this.sh.height(this.r, 30); this.r++; }
  row(arr, sts = []) { arr.forEach((v, i) => this.sh.set(this.r, i + 1, v, sts[i] || ST.cell)); return this.r++; }
  blank(n = 1) { this.r += n; }
}

// ---------- abifunktsioonid ----------
const short = (s, n = 260) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const srcOf = s => {
  const n = String(s.src || '');
  const ab = /tehnili/i.test(n) ? 'TK' : /leping/i.test(n) ? 'L' : /hankepass|espd/i.test(n) ? 'Hankepass' : /vastavus/i.test(n) ? 'Vastavustingimused' : /pakkum\w*.?tabel|maksumustabel/i.test(n) ? 'Pakkumustabel' : /hindamis/i.test(n) ? 'Hindamiskriteeriumid' : n.replace(/\.[^.]+$/, '').slice(0, 22);
  return (ab + (s.nr ? ' ' + s.nr : '')).trim();
};
function years(S) {
  const I = S.info || {};
  const m = /(20\d{2})\s*[-–]\s*(20\d{2})/.exec(`${I.nimi || ''} ${S.teema || ''}`);
  if (m && +m[2] >= +m[1]) return +m[2] - +m[1] + 1;
  if (I.algus && I.lopp) { const y = (new Date(I.lopp) - new Date(I.algus)) / 3.156e10; if (y > 0.5) return Math.round(y); }
  return 1;
}
const osaKey = osa => (/Osa\s*\d+/i.exec(osa) || [''])[0].replace(/\s+/, ' ');

// Teema ja praktiline tähendus lause järgi
const THEMES = [
  [/trimm/i, 'Trimmerdamine', 'Niitmine', 'Trimmerid igas brigaadis.'],
  [/pärast niitmist|murujää|niitmisjää/i, 'Puhastus pärast niitmist', 'Niitmine', 'Puhur + harjad; niide kogumine teede äärest.'],
  [/tonni/i, 'Masina mass', 'Niitmine', 'Suured traktorid ainult teedelt väljas.'],
  [/üritus/i, 'Üritused', 'Niitmine', ''],
  [/lasteaed|lasteasutus|lõunaun|spordiväljak/i, 'Lasteasutused', 'Niitmine', ''],
  [/kraavi|elurikkus|tolmeldaja|põuaperiood/i, 'Elurikkus ja niitmise peatamine', 'Niitmine', 'Peatatud niitmise eest makstakse täies ulatuses.'],
  [/^(IV|V|I{1,3})\s+hooldus|(muru|rohu)\s+kõrgus|niitmist teostada|niitmine kaks korda/i, s => s.cls ? s.cls + ' hooldusklass' : 'Niitmine', 'Niitmine', ''],
  [/kahju(de|st)? tekitamist|kahjustuste eest|kahju(st)? (põhjust|tekita)/i, 'Kahjud', 'Ohutus ja teavitamine', ''],
  [/kindlustus|poliis/i, 'Kindlustus', 'Ohutus ja teavitamine', 'Lisa poliis enne hooaega.'],
  [/herbitsiid|taimekaitse/i, 'Herbitsiidid', 'Prügi ja jäätmed', 'Umbrohi ainult mehaaniliselt.'],
  [/prügikast/i, 'Prügikastid', 'Prügi ja jäätmed', ''],
  [/jäätme|segaolme|konteiner/i, 'Jäätmed', 'Prügi ja jäätmed', 'Arvesta haljastusjäätmete veo ja vastuvõtu hinnaga.'],
  [/praht|prügi/i, 'Prahi koristus', 'Prügi ja jäätmed', 'Korista enne niitmist.'],
  [/paviljon/i, 'Bussipaviljonid', 'Puud, põõsad, lehed', 'Survepesur.'],
  [/vaba kõrgus|vaba ruum|nähtavus/i, 'Vaba ruum', 'Puud, põõsad, lehed', 'Oksasaag/teleskooplõikur; liiklusmärkide nähtavus.'],
  [/põõsa|hekk/i, 'Põõsad', 'Puud, põõsad, lehed', 'Hekikäärid.'],
  [/ohtlik\w*\s+(oks|puu)|kuivanud|murdunud|tõstuk|rinnasdiameeter/i, 'Ohtlikud oksad ja puud', 'Puud, põõsad, lehed', ''],
  [/lehtede|lehti\b|lehed|lehekogus|puulehe/i, 'Lehed', 'Puud, põõsad, lehed', 'Puhurid, lehe-imur, kogumisega niiduk.'],
  [/liiklemine|liiklusohutus|tähistada|liikluskorraldus/i, 'Liiklusohutus', 'Ohutus ja teavitamine', 'RPE LK vahendid: teeäärsel tööl 158, tõkkepiire, nooletahvel.'],
  [/teavita|teatama/i, 'Teavitamine', 'Ohutus ja teavitamine', ''],
  [/päevik|fotod/i, 'Hoolduspäevik', 'Järelevalve ja aruandlus', 'Ilma päevikukirjeta ei ole tööd tõendatud.'],
  [/puudus|kõrvalda|asendustäit/i, 'Puuduste kõrvaldamine', 'Järelevalve ja aruandlus', 'Muidu asendustäitmine sinu kulul või tasu vähendamine.'],
  [/koosolek|nõupidami/i, 'Koosolekud', 'Järelevalve ja aruandlus', ''],
  [/peatöövõt|alltöövõt|isiklikult/i, 'Peatöövõtt', 'Järelevalve ja aruandlus', 'Alltöövõtt lubatud, aga vastutad ise.'],
  [/\bakt\w*\b|e-arve|tasub/i, 'Akt ja arve', 'Järelevalve ja aruandlus', ''],
  [/hooldusperiood|periood kestab|hooaeg kestab/i, 'Hooldusperiood', 'Niitmine', ''],
  [/garantii/i, 'Garantii', 'Maksmine ja garantii', 'Garantiiaja pikkus ja tagatis – arvesta hinnas.'],
  [/leppetrah|viivis|trahv/i, 'Leppetrahvid', 'Maksmine ja garantii', ''],
  [/ettemaks|tagatis|pangagarantii/i, 'Ettemaks / tagatis', 'Maksmine ja garantii', ''],
  [/ajagraafik|tööde graafik|etapp|alustada tuleb|valmis(tada|ima)|üleandmine/i, 'Ajagraafik ja etapid', 'Tähtajad ja etapid', 'Kontrolli, kas tähtajad mahuvad ressurssidesse.'],
  [/kooskõlast|tööluba|ehitusluba|kaevetöö|projekt(i|eeri)/i, 'Kooskõlastused ja load', 'Tähtajad ja etapid', 'Load ja kooskõlastused enne tööde algust.'],
  [/materjal|standard|\bEVS\b|nõuetele vastama|sertifikaat|kvaliteet/i, 'Materjalid ja kvaliteet', 'Materjalid ja kvaliteet', ''],
  [/liiklusmärk|märgistus|piire|tõkend|valgusfoor|ajutine liikluskorraldus|ümbersõit/i, 'Liikluskorraldus', 'Ohutus ja teavitamine', 'RPE LK vahendid: märgid, tõkkepiirded, nooletahvel, foorid.'],
  [/lumetõrje|libedus|liivatamine|soolatamine|talvehoold/i, 'Talvehooldus', 'Põhitöö', 'Tehnika: kallur/ader, soola- ja liivapuisti; valmisolek.'],
  [/aruand|dokumenteeri|täitedokument|mõõdistus/i, 'Aruandlus ja dokumendid', 'Järelevalve ja aruandlus', ''],
  [/niit|muru|rohu/i, 'Niitmine', 'Niitmine', ''],
];
const GROUPS = ['Põhitöö', 'Niitmine', 'Materjalid ja kvaliteet', 'Prügi ja jäätmed', 'Puud, põõsad, lehed', 'Ohutus ja teavitamine', 'Tähtajad ja etapid', 'Järelevalve ja aruandlus', 'Maksmine ja garantii', 'Muud kohustused'];
function themeOf(sent, S) {
  const t = typeof sent === 'string' ? sent : sent.t; const so = typeof sent === 'string' ? { t } : sent;
  for (const [re, lab, grp, hint] of THEMES) {
    if (!re.test(t)) continue;
    const label = typeof lab === 'function' ? lab(so) : lab; let h = hint;
    if (label === 'Prügikastid' && Object.keys(S.fakt.prygikastid).length) h = Object.entries(S.fakt.prygikastid).map(([k, v]) => `${k}: ${v}`).join(', ') + ' prügikasti.' + (S.fakt.prygiLisa ? ` Tellija võib lisada ${S.fakt.prygiLisa} tk osa kohta tasuta.` : '');
    if (label === 'Ohtlikud oksad ja puud') h = [S.fakt.tostukEi ? 'Korvtõstukit ei ole vaja.' : '', S.fakt.ohtlikudPuud ? `Hinnas kuni ${S.fakt.ohtlikudPuud} ohtlikku puud osa/aasta – ${S.fakt.ohtlikudPuud} × ${Object.keys(S.fakt.prygikastid).length || S.mahud.klassid.length || 1} osa × aastad hinda sisse!` : ''].filter(Boolean).join(' ');
    if (label === 'Lehed' && S.fakt.lehtedeLopp) h = `${h} ${S.fakt.paviljonOsa && /Osa 1/.test(t) ? 'Osa 1 ' : ''}lehed kuni ${S.fakt.lehtedeLopp}.`.trim();
    if (label === 'Puuduste kõrvaldamine' && /10\s*%/.test(t)) h = 'Muidu asendustäitmine sinu kulul või tasu vähendamine kuni 10%.';
    if (/hooldusklass$/.test(label)) { const f = S.sagedusKlass[label.split(' ')[0]]; if (f && f.n) h = `≈ ${f.how.replace(/^iga /, 'iga ')} → arvestuses ${f.n} korda hooajas.`; }
    return { teema: label, grupp: grp, hint: h };
  }
  return null;
}

// Masinad ühe osa kohta (reeglipõhine hinnang)
function machinesFor(k, e, S, all) {
  const riders = e ? e.niidukid : 1, IVha = (k.IV || 0) / 1e4, ha = CL.reduce((t, c) => t + (k[c] || 0), 0) / 1e4;
  const out = [`${riders} rider/frontniiduk${riders > 1 ? 'it' : ''}${S.fakt.maxTonni ? ` (≤ ${S.fakt.maxTonni} t)` : ''}`, riders >= 2 ? '1–2 käruniidukit' : '1 käruniiduk', `${riders + 1} trimmerit`];
  if (/lehe|lehti/i.test(all)) out.push(riders >= 2 ? '2 seljapuhurit + lehe-imur' : 'puhur');
  if (IVha >= 5) out.push(`traktor + purustav niiduk IV klassi ${IVha.toFixed(1).replace('.', ',')} ha jaoks (ainult niitmiskuudel)`);
  else if (IVha > 0) out.push(`IV klass ${IVha.toFixed(1).replace('.', ',')} ha – võsaniiduk/purustaja (rent)`);
  out.push(ha > 20 ? 'kallurhaagis + kaubik' : 'haagis + kaubik');
  if (/puu|oks/i.test(all)) out.push('mootorsaag, teleskoop-oksasaag');
  const pv = /Osa\s*(\d+)[^.]{0,120}paviljon/i.exec(all); if (pv && osaKey(k.osa) === 'Osa ' + pv[1]) out.push('survepesur (bussipaviljonid)');
  return { label: `${k.osa} (${ha.toFixed(0)} ha)`, text: out.join(', ') + '.', riders, tractor: IVha >= 5 };
}

// ---------- Excel ----------
function hangeExcel(S) {
  const I = S.info || {}; const ai = S.ai && S.ai.ok ? S.ai : null;
  const A = f => ai && ai[f] !== undefined && !(Array.isArray(ai[f]) && !ai[f].length) ? ai[f] : null; // tehisaru väli, kui olemas
  const book = new Book({ font: 'Arial', size: 10 });
  const osaName = o => {
    const key = osaKey(o); const an = ai && (ai.osad || []).find(x => x.osa === key); if (an && an.nimi) return an.nimi;
    const n = (/Osa\s*(\d+)/i.exec(o) || [])[1]; const f = n && S.osad.find(x => new RegExp('^Osa ' + n + '\\b').test(x));
    return f ? f.replace(/\s*\(sh [^)]*\)/g, '').replace(/\s+piirkon\p{L}*$/u, '').replace(/ linna$/, ' linn') : o;
  };
  const kl = S.mahud.klassid.map(k => Object.assign({}, k, { osa: osaName(k.osa), key: osaKey(k.osa) })); const used = CL.filter(c => kl.some(k => k[c]));
  const hasMow = kl.length > 0 && used.length > 0;
  const allText = S.allText || [S.info.kirjeldus || '', ...Object.values(S.kohustused || {}).flat().map(s => s.t), ...S.sagedus.map(s => s.t), ...S.tehnika.map(s => s.t), ...S.riskid.map(s => s.t)].join('\n');
  const Y = years(S);
  const PROD = { I: 0.4, II: 0.5, III: 0.7, IV: 1.0, V: 1.0 };
  const est = S.hinnang || [];
  const E = (ai && ai.eeldused) || {};
  const kordi = c => { const a = (E.kordi || []).find(x => x.klass === c); const f = S.sagedusKlass[c]; return { n: a && a.n ? a.n : f && f.n ? f.n : null, sel: a ? a.selgitus || '' : f ? f.how.replace(/\s*\(\d+–\d+ korda\)/, '') : '', mark: a ? a.hinna_markus || '' : (c === 'IV' && f && /juuni[^.]*august/i.test(f.t) ? 'juuni + august' : '') }; };
  const prod = c => { const a = (E.tootlikkus || []).find(x => x.klass === c); return { v: a ? a.ha_h : PROD[c], sel: a ? a.selgitus || '' : (c === 'IV' || c === 'V' ? 'traktor + purustav niiduk' : c === used[0] ? 'rider/frontniiduk, takistused' : '') }; };

  const shL = book.sheet('Lühidalt'), shK = book.sheet('Kokkuvõte'), shO = book.sheet('Kohustused', { freeze: 'A4' }), shP = book.sheet(hasMow ? 'Pindalad ja masinad' : 'Mahud ja tehnika');
  const shH = hasMow ? book.sheet('Hinna arvutus') : null;

  // ===== Pindalad ja masinad =====
  const ref = {};
  {
    const widths = [40, 13, 13, 13, 13, 13, 13]; shP.widths = widths; const w = new W(shP, widths);
    if (hasMow) {
      w.title('Pindalad (pakkumuse tabelitest) ja masinavajaduse hinnang', 'Sinised väärtused on eeldused – muuda oma tehnika järgi.');
      w.sec('Eeldused');
      for (const c of used) { const k = kordi(c); w.row([`${c} klassi niitmiskordi hooajas${k.sel ? ` (${k.sel})` : ''}`, k.n], [ST.v, ST.inp]); ref['n' + c] = `$B$${w.r - 1}`; }
      for (const c of used) { const p = prod(c); w.row([`${c} klass – tootlikkus, ha/h${p.sel ? ` (${p.sel})` : ''}`, p.v], [ST.v, ST.inp]); ref['p' + c] = `$B$${w.r - 1}`; }
      const mowC = used.filter(c => c !== 'IV' && c !== 'V');
      w.row([`Trimmerdamine + puhastus, % niitmisajast (${mowC.join(', ')})`, E.trimm_osa !== undefined ? E.trimm_osa : 0.4], [ST.v, ST.inpPct]); ref.trim = `$B$${w.r - 1}`;
      const ns = E.nadalaid_selgitus || (S.hooaegPaevi && /1\.\s*mai/i.test(allText) && /31\.\s*oktoob/i.test(allText) ? 'mai–okt' : '');
      w.row([`Hooaja nädalaid${ns ? ` (${ns})` : ''}`, E.nadalaid || Math.round((S.hooaegPaevi || 184) / 7)], [ST.v, ST.inp]); ref.wk = `$B$${w.r - 1}`;
      w.row(['Ühe niiduki tunde nädalas (sh sõit)', E.niiduk_h_nadalas || 32], [ST.v, ST.inp]); ref.h = `$B$${w.r - 1}`;
      w.blank();
      w.head(['Osa', ...used.map(c => c + ' klass m²'), 'Kokku ha', 'Niitmise h hooajas', 'Niidukeid (tipp)']);
      const r0 = w.r;
      kl.forEach(k => {
        const r = w.r; const cols = used.map((c, j) => col(2 + j));
        const hours = used.map((c, j) => `${cols[j]}${r}/10000*${ref['n' + c]}/${ref['p' + c]}${c === 'IV' || c === 'V' ? '' : '*(1+' + ref.trim + ')'}`).join('+');
        // tipp: sage klass iga nädal, kord kuus klass /4.3, IV/V niidetakse eraldi
        const peak = mowC.map(c => { const j = used.indexOf(c); const n = kordi(c).n || 0; return n >= 8 ? `${cols[j]}${r}/10000/${ref['p' + c]}*(1+${ref.trim})*${ref['n' + c]}/${ref.wk}` : `${cols[j]}${r}/10000/${ref['p' + c]}*(1+${ref.trim})/4.3`; }).join('+') || '0';
        w.row([k.osa, ...used.map(c => k[c] || 0), { f: `(${cols.map(x => x + r).join('+')})/10000` }, { f: hours }, { f: `ROUNDUP((${peak})/${ref.h},0)` }],
          [ST.cell, ...used.map(() => ST.num), { sz: 10, border: true, fmt: '0.0' }, ST.num, { sz: 10, border: true, fmt: '0' }]);
      });
      const rN = w.r - 1; const nc = used.length + 4;
      w.row(['Kõik osad', ...[...Array(nc - 1)].map((_, j) => ({ f: `SUM(${col(2 + j)}${r0}:${col(2 + j)}${rN})` }))], [ST.bold, ...[...Array(nc - 1)].map((_, j) => j === used.length ? { b: true, fmt: '0.0' } : ST.boldNum)]);
      ref.rows = { r0, rN };
      w.blank();
      w.sec('Vajalik tehnika ja varustus (tehnilise kirjelduse nõuete järgi)');
      if (A('tehnika')) for (const [k, v] of ai.tehnika) w.kv(k, v);
      else {
        const sumR = kl.reduce((t, k, i) => t + (est[i] ? est[i].niidukid : 1), 0);
        w.kv(`Niidukid ${mowC.join('/')} klass`, `Rider- või frontniidukid${S.fakt.maxTonni ? ` (≤ ${S.fakt.maxTonni} t, kuna sõidetakse kergliiklusteedel)` : ''} + käruniidukid kitsastesse kohtadesse. Arv: vt „Niidukeid (tipp)“ (kokku ~${sumR}).`);
        if (used.includes('IV')) w.kv('IV klass', `Traktor/tööriistakandja + purustav (flail) niiduk või võsaniiduk${/kraavi/i.test(allText) ? '; kraavikallastele nõlvaniiduk' : ''}.${kordi('IV').mark ? ` Ainult ${kordi('IV').mark.replace(' + ', ' ja ').replace('juuni', 'juunis').replace('august', 'augustis')} → võib rentida.` : ''}`);
        w.kv('Trimmerid', '2–3 trimmerit brigaadi kohta (takistuste ümbrus, liiklusmärkide ümbrus).');
        if (/lehe|lehti/i.test(allText)) w.kv('Puhurid / lehed', `Seljapuhurid, lehe-imur või kogumisega niiduk${S.fakt.lehtedeLopp ? `; ${S.fakt.paviljonOsa || ''} lehed kuni ${S.fakt.lehtedeLopp}`.replace(/;\s+lehed/, '; lehed') : ''}.`);
        w.kv('Vedu', 'Kallurhaagis või kallur (niide, lehed, oksad samal päeval minema) + kaubik brigaadile.');
        if (/puu|oks/i.test(allText)) w.kv('Puud/põõsad', `Mootorsaag${S.fakt.ohtlikudPuud ? ` (ohtlikud puud ≤ ${S.fakt.ohtlikudPuud} tk osa/aastas)` : ''}, teleskoop-oksasaag${(/vaba kõrgus[^.]*?(\d,\d|\d) m[^.]*?(\d,\d|\d) m/i.exec(allText) || []).length ? ` (vaba kõrgus ${/vaba kõrgus[^.]*?(\d,\d|\d) m[^.]*?(\d,\d|\d) m/i.exec(allText).slice(1, 3).join('/')} m)` : ''}, hekikäärid.${S.fakt.tostukEi ? ' Tõstukit EI OLE vaja.' : ''}`);
        const vk = /(\p{Lu}\p{L}+ (?:mnt|tn|tee|pst) \d+)[^.]{0,40}konteiner/u.exec(allText); if (/prügi/i.test(allText)) w.kv('Prügi', `Prügikotid, haarad${vk ? `; vedu ${vk[1]} konteinerisse (segaolme)` : ''}.`);
        if (S.fakt.paviljonOsa) w.kv(`${S.fakt.paviljonOsa} lisaks`, `Survepesur bussipaviljonide märgpesuks${/hiljemalt 31\. mai/i.test(allText) ? ' (hiljemalt 31.05)' : ''}.`);
        w.kv('LK ja ohutus', 'Tööala tähistus teeäärsel tööl (158, tõkkepiire, nooletahvel), ohutuslint ohtlike okste/puude juurde, helkurvestid.');
        if (/päevik/i.test(allText)) w.kv('IT', 'Nutitelefon e-hoolduspäevikuks ja fotodeks igas brigaadis.');
      }
    } else {
      w.title('Mahud ja tehnika', 'Hooldusklasside pindalasid ei leitud – allpool on tabelitest leitud mahud ja tehnika nõuded.');
      w.sec('Mahud'); if (A('mahud')) for (const [k, v] of ai.mahud) w.kv(k, v); else { const mt = S.mahudTekst || []; if (!S.mahud.rows.length && !mt.length) w.line('– ei leitud –', ST.small); for (const r of S.mahud.rows) w.kv(srcOf({ src: r.src }), r.t); for (const x of mt.slice(0, 14)) w.kv(srcOf(x), short(x.t, 320)); }
      w.sec('Tehnika'); if (A('tehnika')) for (const [k, v] of ai.tehnika) w.kv(k, v); else if (!S.tehnika.length) w.line('– ei leitud –', ST.small); else for (const s of S.tehnika) w.kv(srcOf(s), short(s.t, 500));
    }
  }

  // ===== Lühidalt =====
  {
    const widths = [34, 14, 14, 14, 16, 60]; shL.widths = widths; const w = new W(shL, widths);
    const sa = (ai && ai.sagedus_allikas) || 'tehniline kirjeldus';
    w.title(hasMow ? 'Lühidalt: niitmise maht, sagedus, masinad, referentsid' : 'Lühidalt: hanke põhiasjad', hasMow ? `Pindalad = hankija pakkumustabelid. Sagedus = ${sa}. Masinate arv = RPE hinnang (dokumendid masinaid ette ei kirjuta).` : 'Koostatud hanke dokumentide tekstist. Kontrolli olulised tingimused originaalist.');
    if (S.paring && !ai) w.kv('Päring', S.paring);
    w.sec(hasMow ? '1. Niitmissagedus (tehniline kirjeldus)' : '1. Sagedused');
    const fq = A('sagedus') || Object.entries(S.sagedusKlass).map(([k, v]) => [`${k} hooldusklass`, `${v.maxCm ? `${k === used[0] ? 'Muru' : 'Rohi'} max ${v.maxCm} cm → ` : ''}niita ${v.how.replace(/^(\d+)× hooajal/, '$1 korda hooajas').replace(/ \((\d+–\d+) korda\)/, ' järel. Hooajal $1 korda')}${v.n ? `; arvestuses ${v.n} korda` : ''}${/juuni|august/.test(v.t) ? ' (' + ((/\d{1,2}\.\s*-\s*\d{1,2}\.\s*juuni[^)]*august/.exec(v.t) || [''])[0] || 'juuni ja august') + ')' : ''}.`]);
    if (fq.length) for (const [k, v] of fq) w.kv(k, v); else if (S.sagedus.length) for (const s of S.sagedus.slice(0, 8)) w.kv(srcOf(s), short(s.t, 300)); else w.line('– sagedusi ei leitud –', ST.small);
    w.blank();
    if (hasMow) {
      w.sec('2. Niitmise maht (m² × kordi hooajas)');
      const nC = used.length;
      w.head(['Osa', ...used.map(c => c + ' klass m²'), 'Niita hooajas, m²', 'Selgitus']);
      const kr = w.row(['Kordi hooajas →', ...used.map(c => ({ f: `'${shP.name}'!${ref['n' + c]}` }))], [{ i: true }, ...used.map(() => ST.link)]);
      const r0 = w.r;
      kl.forEach(k => {
        const r = w.r; const cols = used.map((c, j) => col(2 + j));
        w.row([k.osa, ...used.map(c => k[c] || 0), { f: cols.map(x => `${x}${r}*$${x}$${kr}`).join('+') }, { f: `TEXT((${cols.map(x => x + r).join('+')})/10000,"0.0")&" ha pinda; ühe ${used[0]} klassi ringi pind "&TEXT(${cols[0]}${r}/10000,"0.0")&" ha"` }],
          [ST.cell, ...used.map(() => ST.num), { b: true, border: true, fmt: INT }, { sz: 9, border: true }]);
      });
      w.row(['Kõik osad', ...[...Array(nC + 1)].map((_, j) => ({ f: `SUM(${col(2 + j)}${r0}:${col(2 + j)}${w.r - 1})` }))], [ST.bold, ...[...Array(nC + 1)].map(() => ST.boldNum)]);
      w.blank();
    }
    w.sec(hasMow ? '3. Masinad osade kaupa (RPE hinnang tipphooajaks)' : '2. Tehnika ja masinad');
    const nb = (ai && ai.masinad_nb) || [S.tehnika.some(s => /masinapark|nõutav tehnika|peab omama[^.]{0,40}(masin|tehnika)/i.test(s.t)) ? 'Dokumentides on tehnika nõuded – vt Kohustused.' : 'Hankija ei nõua kindlat masinaparki – nõue on „sobivaim tehnika“' + (/müra- ja heitgaas/i.test(allText) ? ', mis vastab müra- ja heitgaasinormidele' : '') + (S.fakt.maxTonni ? `; kõnni- ja kergliiklusteedel max ${S.fakt.maxTonni} t` : '') + '.', S.fakt.tostukEi ? 'Tõstukit ei ole vaja.' : ''].filter(Boolean).join(' ');
    w.kv('NB', nb);
    if (A('tehnika_osad')) for (const [k, v] of ai.tehnika_osad) w.kv(k, v);
    else if (hasMow) {
      const ms = kl.map((k, i) => machinesFor(k, est[i], S, allText));
      for (const m of ms) w.kv(m.label, m.text);
      if (ms.length > 1) { const R = ms.reduce((t, m) => t + m.riders, 0), T = ms.filter(m => m.tractor).length; w.kv(`Kõik ${ms.length} osa korraga`, `${R} rider/frontniidukit, ${ms.length}–${ms.length + ms.filter(m => m.riders >= 2).length} käruniidukit, ${R + ms.length}–${R + ms.length + 1} trimmerit${T ? `, ${T === 1 ? '1 traktor' : '1–' + T + ' traktorit'} purustava niidukiga${kordi('IV').mark ? ` (${kordi('IV').mark.replace(' + ', '/').replace('juuni', 'juuni').replace('august', 'aug')})` : ''}` : ''}, ${Math.ceil(ms.length * 0.8)}–${ms.length} haagist/kaubikut. Inimesi tipus ~${Math.round(R * 1.4)}–${Math.round(R * 1.7)}.`); }
    } else for (const s of S.tehnika.slice(0, 10)) w.kv(srcOf(s), short(s.t, 400));
    w.blank();
    w.sec(hasMow ? '4. Referentsid – mis summas?' : '3. Referentsid ja kvalifikatsioon');
    if (A('referentsid')) for (const [k, v] of ai.referentsid) w.kv(k, v);
    else {
      const refs = S.kvalifikatsioon.filter(s => /referents|samamahuli|sarnas|nimekirja|teostanud/i.test(s.t) && !/vastutav/i.test(s.t));
      const money = s => /\d[\d\s]*(?:[.,]\d+)?\s*(?:€|eur)/i.test(s.t);
      w.kv('Mis on kirjas', refs.length ? refs.slice(0, 3).map(s => short(s.t, 400)).join(' ') + (refs.some(money) ? '' : ' EURO SUMMAT EI OLE KIRJAS.') : '– referentsi nõuet ei leitud –');
      const vi = S.kvalifikatsioon.find(s => /vastutav/i.test(s.t) && money(s)); if (vi) w.kv('Vastutav isik', 'Siin on summa: ' + short(vi.t, 400));
      if (I.maksumus && hasMow && refs.length && !refs.some(money)) {
        const tot = kl.reduce((t, k) => t + CL.reduce((a, c) => a + (k[c] || 0), 0), 0);
        const fmtE = x => (Math.round(x / 1000) * 1000).toLocaleString('et-EE');
        w.kv('Mida „samamahuline“ võib tähendada', `Hinnang (pindala järgi jagatud ${Number(I.maksumus).toLocaleString('et-EE')} €): ` + kl.map(k => { const a = CL.reduce((x, c) => x + (k[c] || 0), 0); const v = I.maksumus * a / tot; return `${k.key || k.osa} ~${fmtE(v)} €${Y > 1 ? ` / ${Y} a (~${fmtE(v / Y)} €/a)` : ''}`; }).join(', ') + '. Või pindala järgi: ' + kl.map(k => (CL.reduce((x, c) => x + (k[c] || 0), 0) / 1e4).toFixed(0)).join(' / ') + ' ha.');
      }
      if (refs.length && !refs.some(money)) w.kv('Soovitus', `Küsi RHR teabevahetuses${S.pohi.paus ? ` enne ${S.pohi.paus.split('–')[0]}` : ''}: „Kas samamahulisust hinnatakse hooldatava pindala (m²) või lepingu maksumuse järgi ja milline on miinimum osa kohta?“`);
    }
  }

  // ===== Kokkuvõte =====
  {
    const widths = [30, 100]; shK.widths = widths; const w = new W(shK, widths);
    const pk = (ai && ai.pealkiri) || I.nimi || S.teema || 'Hange';
    const ids = [I.id ? `RHR ${I.id}` : '', I.viitenumber ? `viitenr ${I.viitenumber}` : ''].filter(Boolean).join(', ');
    w.title(`${pk}${ids ? ` (${ids})` : ''}`, `Allikas: ${(ai && ai.allikas) || S.docs.map(d => d.name).slice(0, 8).join(', ') + (S.docs.length > 8 ? ' …' : '')}. Loetud ${new Date().toLocaleDateString('et-EE', { day: '2-digit', month: '2-digit', year: 'numeric' })}.`);
    w.sec('Põhiandmed');
    if (A('pohiandmed')) for (const [k, v] of ai.pohiandmed) w.kv(k, v);
    else {
      const tm = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(String(I.tahtaeg || '')); const tt = tm ? `${tm[3]}.${tm[2]}.${tm[1]}${tm[4] ? ' kell ' + tm[4] : ''}` : String(I.tahtaeg || '');
      w.kv('Hankija', [I.hankija ? I.hankija + (I.hankijaKood ? ` (${I.hankijaKood})` : '') : '', S.pohi.kontakt ? `hanke kontakt ${S.pohi.kontakt}` : ''].filter(Boolean).join('; '));
      w.kv('Menetlus', [S.pohi.menetlus ? S.pohi.menetlus.replace(/^./, c => c.toUpperCase()) : '', S.osad.length ? `${S.osad.length} osa${S.pohi.osadeArv ? `, pakkuda võib kõigile ${S.pohi.osadeArv} osale` : ''}` : ''].filter(Boolean).join('. ') + (S.pohi.menetlus || S.osad.length ? '.' : ''));
      w.kv('Eeldatav maksumus', I.maksumus ? Number(I.maksumus).toLocaleString('et-EE') + ' € km-ta' + (S.osad.length > 1 || Y > 1 ? ` (${[S.osad.length > 1 ? 'kõik osad' : '', Y > 1 ? Y + ' aastat' : ''].filter(Boolean).join(', ')})` : '') : '');
      w.kv('Pakkumuse tähtaeg', tt + (S.pohi.avamine ? ` (avamine ${S.pohi.avamine})` : ''));
      if (S.pohi.paus) w.kv('Küsimused', `Hankija paus ${S.pohi.paus} → küsimused esita ENNE ${S.pohi.paus.split('–')[0]}.`);
      w.kv('Hindamine', short(S.pohi.hindamine, 400)); w.kv('Lepingu periood', S.pohi.periood); w.kv('Hooaja nihe', S.pohi.nihe);
      w.kv('Hind', S.pohi.hind); w.kv('Maksmine', S.pohi.maksmine); w.kv('Kohtualluvus', S.pohi.kohus);
    }
    w.blank(); w.sec('Mida pakkumusega esitada');
    if (A('esitada')) for (const [k, v] of ai.esitada) w.kv(k, v);
    else {
      const tabs = S.docs.filter(d => /pakkum\w*.?tabel|maksumustabel|kululoend|hinnatabel/i.test(d.name)).map(d => d.name);
      if (tabs.length) w.kv('Pakkumustabelid', `${tabs.join(', ')} – täida kollased lahtrid km-ta.`);
      if (S.docs.some(d => /hankepass|espd/i.test(d.name))) w.kv('Hankepass (ESPD)', 'Täidetakse registris: kõrvaldamise alused, referentsid, spetsialistid.');
      const seenK = new Set();
      for (const s of S.kvalifikatsioon) { const th = /vastutav/i.test(s.t) ? 'Vastutav isik (CV)' : /referents|leping|nimekiri|sarnas|teostanud/i.test(s.t) ? 'Referentsid' : /haridus|spetsialist|kutse/i.test(s.t) ? 'Spetsialist' : /käive/i.test(s.t) ? 'Käive' : srcOf(s); if (seenK.has(th + s.t)) continue; seenK.add(th + s.t); w.kv(th, short(s.t, 500)); }
      if (!tabs.length && !S.kvalifikatsioon.length) w.line('– ei leitud –', ST.small);
    }
    w.blank(); w.sec('Suurimad riskid');
    const rk = A('riskid') ? ai.riskid.map(r => r.tekst + (r.kontroll ? ' (⚠ kontrolli – tsitaati ei leitud)' : '')) : S.riskid.filter(s => !/^.{0,60}omal kulul\.?$/i.test(s.t)).map(s => `⚠ ${short(s.t, 400)} (${srcOf(s)})`);
    if (!rk.length) w.line('– ei leitud –', ST.small); for (const t of rk) w.line(t);
    if (!hasMow) {
      const th = A('tahtajad') ? ai.tahtajad : [...(S.tahtajad || []), ...(S.tahtajadRel || [])].slice(0, 18).map(x => [srcOf(x), short(x.t, 320)]);
      if (th.length) { w.blank(); w.sec('Tähtajad ja etapid'); for (const [k, v] of th) w.kv(k, v); }
      const hs = A('hinda_sisse') ? ai.hinda_sisse : (S.hindaSisse || []).slice(0, 16).map(x => [srcOf(x), short(x.t, 320)]);
      if (hs.length) { w.blank(); w.sec('Hinna sisse kuuluv (arvesta pakkumuses)'); for (const [k, v] of hs) w.kv(k, v); }
      if (!ai && (S.mittesiduv || []).length) { w.blank(); w.sec('Mahtude siduvus'); for (const x of S.mittesiduv.slice(0, 3)) w.line(`⚠ ${short(x.t, 400)} (${srcOf(x)})`); }
    }
    const q = ai ? (ai.kusimused || []) : S.kusimused;
    if (q.length) { w.blank(); w.sec('Küsi hankijalt'); for (const t of q) w.line('• ' + t); }
    const notes = [...(S.teated || []), ...((ai && ai.flags) || [])];
    if (notes.length) { w.blank(); w.sec('Märkused'); for (const t of notes) w.line(t, ST.small); }
  }

  // ===== Kohustused =====
  {
    const widths = [22, 70, 12, 40]; shO.widths = widths; const w = new W(shO, widths);
    w.title('Töövõtja kohustused (tehniline kirjeldus + leping)', null);
    w.head(['Teema', 'Nõue', 'Allikas', 'Mida see tähendab / kontroll']);
    let rows = [];
    if (A('kohustused')) rows = ai.kohustused.map(x => ({ grupp: x.grupp, teema: x.teema, noue: x.noue, allikas: x.allikas + (x.kontroll ? ' ⚠ kontrolli' : ''), hint: x.tahendus || '' }));
    else {
      const by = new Map(); const seen = new Set();
      const add = (s, grp) => {
        if (seen.has(s.t) || /^[\p{Lu}\s\d.]+$/u.test(s.t)) return; seen.add(s.t);
        const th = themeOf(s, S); if (!th && grp !== 'Muud kohustused') return;
        const key = th ? th.teema : 'Muu: ' + srcOf(s);
        const r = by.get(key) || { grupp: th ? th.grupp : grp, teema: th ? th.teema : '', noue: [], allikas: new Set(), hint: th ? th.hint : '' };
        r.noue.push(short(s.t, 260)); r.allikas.add(srcOf(s)); by.set(key, r);
      };
      for (const v of Object.values(S.kohustused)) for (const s of v) add(s, 'Muud kohustused');
      for (const s of [...S.sagedus, ...S.tehnika, ...S.raha, ...S.tahtajad]) add(s, 'Tähtajad');
      rows = [...by.values()].map(r => { let t = ''; for (const x of r.noue) { if ((t + ' ' + x).length > 900) { t += ' …'; break; } t = (t ? t + ' ' : '') + x; } return { grupp: r.grupp, teema: r.teema, noue: t, allikas: [...r.allikas].join(' / '), hint: r.hint }; });
      rows = rows.filter(r => r.grupp !== 'Muud kohustused').concat(rows.filter(r => r.grupp === 'Muud kohustused').slice(0, 10));
    }
    const groups = [...GROUPS, ...new Set(rows.map(r => r.grupp).filter(g => !GROUPS.includes(g)))];
    for (const g of groups) {
      const gr = rows.filter(r => r.grupp === g); if (!gr.length) continue;
      for (let c = 1; c <= 4; c++) shO.set(w.r, c, null, ST.secFill); shO.set(w.r, 1, g, ST.sec); w.r++;
      for (const r of gr) { const rr = w.row([r.teema, r.noue, r.allikas, r.hint]); const n = Math.max(w.lines(r.noue, [2]), w.lines(r.hint, [4]), w.lines(r.teema, [1])); shO.height(rr, Math.max(28, n * 13 + 3)); }
    }
    if (!rows.length) w.line('– kohustusi ei leitud –', ST.small);
  }

  // ===== Hinna arvutus =====
  if (shH) {
    const widths = [38, 12, 10, 14, 14, 16]; shH.widths = widths; const w = new W(shH, widths);
    w.title('Hinna arvutus osade kaupa (täida kollased)', `€/m² ühe hoolduskorra kohta. Tulemus = aasta hind; ${Y > 1 ? Y + ' aasta' : 'kogu'} summa läheb RHR-i. Pakkumustabelisse kanna kuude kaupa.`);
    shH.set(w.r, 1, 'Kollane lahter', { fill: C.yel, sz: 9 }).set(w.r, 2, '→ sisesta oma hind (km-ta). Kordade arv tuleb lehelt „Pindalad ja masinad“.', { i: true, sz: 9 }); w.r += 2;
    const grand = [];
    const H = (ai && ai.hind) || {};
    const binsN = H.prygikastid_kordi || Math.round((S.hooaegPaevi || 184) / 11);
    const binsNote = H.prygikastid_markus || ((/prügikast[^.]{0,120}iga\s+(\d+)\s*[-–]\s*(\d+)\s*päeva/i.exec(allText) || []).length ? `iga ${(/prügikast[^.]{0,120}iga\s+(\d+)\s*[-–]\s*(\d+)\s*päeva/i.exec(allText)).slice(1, 3).join('–')} p` : 'iga hoolduskäigul');
    kl.forEach(k => {
      w.sec(k.osa);
      w.row(['Töö', 'Kogus', 'Kordi', '€ / ühik / kord', 'Aasta, €', 'Märkus'], [...Array(6)].map(() => ({ b: true, sz: 10, border: true })));
      const f0 = w.r;
      const items = [];
      for (const c of used) if (k[c]) items.push([c === 'IV' || c === 'V' ? `Niitmine, ${c} klass (m²)` : `Niitmine + trimm + puhastus, ${c} klass (m²)`, k[c], { f: `'${shP.name}'!${ref['n' + c]}` }, kordi(c).mark, true]);
      const ao = ai && (ai.osad || []).find(o => o.osa === k.key);
      const bins = (ao && ao.prygikastid) || S.fakt.prygikastid[k.key]; if (bins) items.push(['Prügikastide tühjendus (tk)', bins, binsN, binsNote]);
      if (/lehe|lehti/i.test(allText)) items.push(['Lehtede koristus (kogusumma hooajas)', 1, 1, 'II klass + teede ääred']);
      const pav = ao ? ao.paviljonid : (S.fakt.paviljonOsa === k.key ? S.fakt.paviljonid : null);
      if (pav && !(H.lisaread || []).some(x => x.osa === k.key && /paviljon/i.test(x.too))) items.push(['Bussipaviljonide hooldus + märgpesu (tk)', pav, 1, '']);
      if (S.fakt.ohtlikudPuud) items.push(['Ohtlike puude likvideerimine (tk)', S.fakt.ohtlikudPuud, 1, `kuni ${S.fakt.ohtlikudPuud} / osa / aasta`]);
      if (/jäätme/i.test(allText)) items.push(['Haljastusjäätmete vedu ja vastuvõtt (kogusumma)', 1, 1, 'töövõtja kulu']);
      items.push(['Hoolduspäevik, juhtimine, kindlustus (kogusumma)', 1, 1, '']);
      for (const x of (H.lisaread || []).filter(x => x.osa === k.key)) { const at = items.findIndex(it => it[0] === x.enne); items.splice(at < 0 ? items.length - 1 : at, 0, [x.too, x.kogus, x.kordi, x.markus || '']); }
      for (const [lab, q, n, note, dec] of items) { const r = w.r; w.row([lab, q, n, null, { f: `IF(ISNUMBER(D${r}),B${r}*C${r}*D${r},0)` }, note], [ST.cell, ST.num, typeof n === 'object' ? ST.link : ST.num, dec ? ST.inpDec : ST.inpEur, ST.eur, { sz: 9, color: C.mut, border: true, wrap: true }]); }
      const nCl = used.filter(c => k[c]).length;
      shH.set(w.r, 4, 'Aasta kokku', ST.bold).set(w.r, 5, { f: `SUM(E${f0}:E${w.r - 1})` }, ST.boldEur); const ra = w.r++;
      shH.set(w.r, 4, Y > 1 ? `${Y} aastat (RHR)` : 'Kokku (RHR)', ST.bold).set(w.r, 5, { f: `E${ra}*${Y}` }, ST.boldEur); grand.push(`E${w.r}`); w.r++;
      shH.set(w.r, 4, 'Keskmine €/m² aastas').set(w.r, 5, { f: `IF(${[...Array(nCl)].map((_, j) => `B${f0 + j}`).join('+')}>0,E${ra}/(${[...Array(nCl)].map((_, j) => `B${f0 + j}`).join('+')}),0)` }, { fmt: '0.0000' }); w.r += 2;
    });
    shH.set(w.r, 4, `KÕIK OSAD${Y > 1 ? `, ${Y} aastat` : ''}`, { b: true, sz: 12 }).set(w.r, 5, { f: grand.join('+') }, ST.big); w.r++;
    if (I.maksumus) shH.set(w.r, 4, 'Hankija eeldatav maksumus').set(w.r, 5, I.maksumus, { fmt: EUR });
  }
  // ===== Hinnaread (muud hanked kui niitmine): hinnastamise nimekiri, hind sisestada =====
  if (!hasMow && (A('hinnastamine') || (S.mahudTekst || []).length || (S.hindaSisse || []).length)) {
    const sh = book.sheet('Hinnaread'); const widths = [44, 12, 10, 14, 16, 50]; sh.widths = widths; const w = new W(sh, widths);
    w.title('Hinnaread (täida kollased)', 'Nimekiri tuleb hanke dokumentidest. Sisesta kogus, ühik ja hind km-ta; kogusumma arvutub.');
    w.head(['Töö / kulu', 'Kogus', 'Ühik', '€ / ühik', 'Kokku, €', 'Märkus']);
    const f0 = w.r;
    const lines = A('hinnastamine') ? ai.hinnastamine : [...(S.mahudTekst || []).slice(0, 12).map(x => [short(x.t, 70), `Maht dokumentidest (${srcOf(x)}): ${short(x.t, 200)}`]), ...(S.hindaSisse || []).slice(0, 12).map(x => ['Lisakulu: ' + short(x.t, 60), `Hinna sisse kuuluv (${srcOf(x)})`]), ['Liikluskorraldus (RPE)', 'Ajutise LK vahendid ja paigaldus, kui dokumendid seda nõuavad'], ['Ettenägematud kulud ja riskireserv', '']];
    for (const [k, v] of lines) { const r = w.r; w.row([k, null, null, null, { f: `IF(AND(ISNUMBER(B${r}),ISNUMBER(D${r})),B${r}*D${r},0)` }, v], [ST.cell, ST.inp, ST.inp, ST.inpEur, ST.eur, { sz: 9, color: C.mut, border: true, wrap: true }]); sh.height(r, Math.max(18, w.lines(v, [6]) * 13 + 3)); }
    sh.set(w.r, 4, 'KOKKU', { b: true, sz: 12 }).set(w.r, 5, { f: `SUM(E${f0}:E${w.r - 1})` }, ST.big); w.r++;
    if (I.maksumus) sh.set(w.r, 4, 'Hankija eeldatav maksumus').set(w.r, 5, I.maksumus, { fmt: EUR });
  }
  return book.toBuffer();
}

module.exports = { hangeExcel, years, machinesFor, themeOf };
