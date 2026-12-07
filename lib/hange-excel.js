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
  [/\b(IV|V|I{1,3})\s+hooldusklass/i, m => m[1].toUpperCase() + ' hooldusklass', 'Niitmine', ''],
  [/trimm/i, 'Trimmerdamine', 'Niitmine', 'Trimmerid igas brigaadis.'],
  [/pärast niitmist|murujää|niitmisjää|niide/i, 'Puhastus pärast niitmist', 'Niitmine', 'Puhur + harjad; niide kogumine teede äärest.'],
  [/tonni/i, 'Masina mass', 'Niitmine', 'Suured traktorid ainult teedelt väljas.'],
  [/üritus/i, 'Üritused', 'Niitmine', ''],
  [/lasteaed|lasteasutus|mänguväljak|lõunaun/i, 'Lasteasutused', 'Niitmine', ''],
  [/prügikast/i, 'Prügikastid', 'Prügi ja jäätmed', ''],
  [/herbitsiid|taimekaitse/i, 'Herbitsiidid', 'Prügi ja jäätmed', 'Umbrohi ainult mehaaniliselt.'],
  [/jäätme/i, 'Jäätmed', 'Prügi ja jäätmed', 'Arvesta haljastusjäätmete veo ja vastuvõtu hinnaga.'],
  [/praht|prügi/i, 'Prahi koristus', 'Prügi ja jäätmed', ''],
  [/hooldusperiood|periood kestab|hooaeg kestab/i, 'Hooldusperiood', 'Niitmine', ''],
  [/vaba kõrgus|nähtavus/i, 'Vaba ruum', 'Puud, põõsad, lehed', 'Oksasaag/teleskooplõikur; liiklusmärkide nähtavus.'],
  [/ohtlik\w*\s+(oks|puu)|kuivanud|murdunud/i, 'Ohtlikud oksad ja puud', 'Puud, põõsad, lehed', ''],
  [/põõsa|hekk/i, 'Põõsad', 'Puud, põõsad, lehed', 'Hekikäärid.'],
  [/lehtede|lehti\b|lehed|puulehe/i, 'Lehed', 'Puud, põõsad, lehed', 'Puhurid, lehe-imur, kogumisega niiduk.'],
  [/paviljon/i, 'Bussipaviljonid', 'Puud, põõsad, lehed', 'Survepesur.'],
  [/liiklemine|liiklusohutus|tähistada|liikluskorraldus/i, 'Liiklusohutus', 'Ohutus ja teavitamine', 'RPE LK vahendid: teeäärsel tööl 158, tõkkepiire, nooletahvel.'],
  [/kindlustus/i, 'Kindlustus', 'Ohutus ja teavitamine', 'Lisa poliis enne hooaega.'],
  [/kahju/i, 'Kahjud', 'Ohutus ja teavitamine', ''],
  [/teavita/i, 'Teavitamine', 'Ohutus ja teavitamine', ''],
  [/päevik/i, 'Hoolduspäevik', 'Järelevalve ja aruandlus', 'Ilma päevikukirjeta ei ole tööd tõendatud.'],
  [/puudus|kõrvalda/i, 'Puuduste kõrvaldamine', 'Järelevalve ja aruandlus', 'Muidu asendustäitmine sinu kulul või tasu vähendamine.'],
  [/koosolek|nõupidami/i, 'Koosolekud', 'Järelevalve ja aruandlus', ''],
  [/peatöövõt|alltöövõt/i, 'Peatöövõtt', 'Järelevalve ja aruandlus', ''],
  [/\bakt\b|akti\b|arve/i, 'Akt ja arve', 'Järelevalve ja aruandlus', ''],
  [/niit|muru|rohu/i, 'Niitmine', 'Niitmine', ''],
];
const GROUPS = ['Niitmine', 'Prügi ja jäätmed', 'Puud, põõsad, lehed', 'Ohutus ja teavitamine', 'Järelevalve ja aruandlus', 'Tähtajad', 'Muud kohustused'];
function themeOf(t, S) {
  for (const [re, lab, grp, hint] of THEMES) {
    const m = re.exec(t); if (!m) continue;
    const label = typeof lab === 'function' ? lab(m) : lab; let h = hint;
    if (label === 'Prügikastid' && Object.keys(S.fakt.prygikastid).length) h = Object.entries(S.fakt.prygikastid).map(([k, v]) => `${k}: ${v}`).join(', ') + ' prügikasti.';
    if (label === 'Ohtlikud oksad ja puud') h = [S.fakt.tostukEi ? 'Korvtõstukit ei ole vaja.' : '', S.fakt.ohtlikudPuud ? `Hinnas kuni ${S.fakt.ohtlikudPuud} ohtlikku puud osa/aasta – arvesta hinda.` : ''].filter(Boolean).join(' ');
    if (/hooldusklass$/.test(label)) { const f = S.sagedusKlass[label.split(' ')[0]]; if (f && f.n) h = `≈ ${f.n} korda hooajas.`; }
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
  const book = new Book({ font: 'Arial', size: 10 });
  const kl = S.mahud.klassid; const used = CL.filter(c => kl.some(k => k[c]));
  const hasMow = kl.length > 0 && used.length > 0;
  const allText = [S.info.kirjeldus || '', ...S.kohustused ? Object.values(S.kohustused).flat().map(s => s.t) : [], ...S.sagedus.map(s => s.t), ...S.tehnika.map(s => s.t), ...S.riskid.map(s => s.t)].join('\n');
  const Y = years(S);
  const PROD = { I: 0.4, II: 0.5, III: 0.7, IV: 1.0, V: 1.0 };
  const est = S.hinnang || [];

  // lehtede järjekord nagu näidisel; Pindalad enne arvutatakse viited
  const shL = book.sheet('Lühidalt'), shK = book.sheet('Kokkuvõte'), shO = book.sheet('Kohustused', { freeze: 'A4' }), shP = book.sheet(hasMow ? 'Pindalad ja masinad' : 'Mahud ja tehnika');
  const shH = hasMow ? book.sheet('Hinna arvutus') : null;

  // ===== Pindalad ja masinad =====
  const ref = {};
  {
    const widths = [40, 13, 13, 13, 13, 13, 13].slice(0, Math.max(5, used.length + 4)); while (widths.length < 7) widths.push(13);
    shP.widths = widths; const w = new W(shP, widths);
    if (hasMow) {
      w.title('Pindalad (pakkumuse tabelitest) ja masinavajaduse hinnang', 'Sinised väärtused on eeldused – muuda oma tehnika järgi.');
      w.sec('Eeldused');
      for (const c of used) { const f = S.sagedusKlass[c]; w.row([`${c} klassi niitmiskordi hooajas${f ? ' (' + f.how + ')' : ''}`, f && f.n ? f.n : null], [ST.v, ST.inp]); ref['n' + c] = `'${shP.name}'!$B$${w.r - 1}`; }
      for (const c of used) { w.row([`${c} klass – tootlikkus, ha/h${c === 'IV' || c === 'V' ? ' (traktor + purustav niiduk)' : ' (rider/frontniiduk, takistused)'}`, PROD[c]], [ST.v, ST.inp]); ref['p' + c] = `$B$${w.r - 1}`; }
      w.row([`Trimmerdamine + puhastus, % niitmisajast (${used.filter(c => c !== 'IV' && c !== 'V').join(', ')})`, 0.4], [ST.v, ST.inpPct]); ref.trim = `$B$${w.r - 1}`;
      w.row([`Hooaja nädalaid`, Math.round((S.hooaegPaevi || 184) / 7)], [ST.v, ST.inp]); ref.wk = `$B$${w.r - 1}`;
      w.row(['Ühe niiduki tunde nädalas (sh sõit)', 32], [ST.v, ST.inp]); ref.h = `$B$${w.r - 1}`;
      w.blank();
      w.head(['Osa', ...used.map(c => c + ' klass m²'), 'Kokku ha', 'Niitmise h hooajas', 'Niidukeid (tipp)']);
      const r0 = w.r; const loc = c => `$B$${+ref['n' + c].split('$').pop()}`;
      kl.forEach(k => {
        const r = w.r; const cols = used.map((c, j) => col(2 + j));
        const hours = used.map((c, j) => `${cols[j]}${r}/10000*${loc(c)}/${ref['p' + c]}${c === 'IV' || c === 'V' ? '' : '*(1+' + ref.trim + ')'}`).join('+');
        const peak = used.filter(c => c !== 'IV' && c !== 'V').map(c => { const j = used.indexOf(c); return `${cols[j]}${r}/10000/${ref['p' + c]}*(1+${ref.trim})*${loc(c)}/${ref.wk}`; }).join('+') || '0';
        w.row([k.osa, ...used.map(c => k[c] || 0), { f: `(${cols.map(x => x + r).join('+')})/10000` }, { f: `ROUND(${hours},0)` }, { f: `MAX(1,ROUNDUP((${peak})/${ref.h},0))` }],
          [ST.cell, ...used.map(() => ST.num), { sz: 10, border: true, fmt: '0.0' }, ST.num, { sz: 10, border: true, fmt: '0' }]);
      });
      const rN = w.r - 1; const nc = used.length + 4;
      w.row(['Kõik osad', ...[...Array(nc - 1)].map((_, j) => ({ f: `SUM(${col(2 + j)}${r0}:${col(2 + j)}${rN})` }))], [ST.bold, ...[...Array(nc - 1)].map((_, j) => j === used.length ? { b: true, fmt: '0.0' } : ST.boldNum)]);
      ref.rows = { r0, rN };
      w.blank();
      w.sec('Vajalik tehnika ja varustus (tehnilise kirjelduse nõuete järgi)');
      if (ai && ai.tehnikaR.length) for (const [k, v] of ai.tehnikaR) w.kv(k, v);
      else {
        const sumR = kl.reduce((t, k, i) => t + (est[i] ? est[i].niidukid : 1), 0);
        w.kv('Niidukid II/III klass', `Rider- või frontniidukid${S.fakt.maxTonni ? ` (kõnni- ja kergliiklusteedel max ${S.fakt.maxTonni} t)` : ''} + käruniidukid kitsastesse kohtadesse. Arv kokku tipus ~${sumR}: vt „Niidukeid (tipp)“.`);
        if (used.includes('IV')) w.kv('IV klass', `Traktor/tööriistakandja + purustav (flail) niiduk või võsaniiduk${S.sagedusKlass.IV ? ` – ainult ${S.sagedusKlass.IV.how} → võib rentida` : ''}.`);
        w.kv('Trimmerid', '2–3 trimmerit brigaadi kohta (takistuste ja liiklusmärkide ümbrus).');
        if (/lehe|lehti/i.test(allText)) w.kv('Puhurid / lehed', `Seljapuhurid, lehe-imur või kogumisega niiduk${S.fakt.lehtedeLopp ? `; lehed kuni ${S.fakt.lehtedeLopp}` : ''}.`);
        w.kv('Vedu', 'Kallurhaagis või kallur (niide, lehed, oksad) + kaubik brigaadile.');
        if (/puu|oks/i.test(allText)) w.kv('Puud/põõsad', `Mootorsaag${S.fakt.ohtlikudPuud ? ` (ohtlikud puud ≤ ${S.fakt.ohtlikudPuud} tk osa/aastas)` : ''}, teleskoop-oksasaag, hekikäärid.${S.fakt.tostukEi ? ' Tõstukit EI OLE vaja.' : ''}`);
        if (/paviljon/i.test(allText)) w.kv('Paviljonid', 'Survepesur bussipaviljonide märgpesuks.');
        w.kv('LK ja ohutus', 'Tööala tähistus teeäärsel tööl (158, tõkkepiire, nooletahvel), ohutuslint ohtlike okste/puude juurde, helkurvestid.');
        if (/päevik/i.test(allText)) w.kv('IT', 'Nutitelefon e-hoolduspäevikuks ja fotodeks igas brigaadis.');
        for (const s of S.tehnika) w.kv(srcOf(s), short(s.t, 400));
      }
    } else {
      w.title('Mahud ja tehnika', 'Hooldusklasside pindalasid ei leitud – allpool on tabelitest leitud mahud ja tehnika nõuded.');
      w.sec('Mahud tabelitest'); if (!S.mahud.rows.length) w.line('– ei leitud –', ST.small); for (const r of S.mahud.rows) w.kv(srcOf({ src: r.src }), r.t);
      w.sec('Tehnika nõuded dokumentidest'); if (!S.tehnika.length) w.line('– ei leitud –', ST.small); for (const s of S.tehnika) w.kv(srcOf(s), short(s.t, 500));
      if (ai && ai.tehnikaR.length) { w.sec('Tehnika (tehisaru)'); for (const [k, v] of ai.tehnikaR) w.kv(k, v); }
    }
  }

  // ===== Lühidalt =====
  {
    const widths = [34, 14, 14, 14, 16, 60]; shL.widths = widths; const w = new W(shL, widths);
    w.title(hasMow ? 'Lühidalt: niitmise maht, sagedus, masinad, referentsid' : 'Lühidalt: hanke põhiasjad', hasMow ? 'Pindalad = hankija pakkumustabelid. Sagedus = tehniline kirjeldus. Masinate arv = RPE hinnang (dokumendid masinaid ette ei kirjuta).' : 'Koostatud hanke dokumentide tekstist. Kontrolli olulised tingimused originaalist.');
    if (S.paring) w.kv('Päring', S.paring);
    w.sec(hasMow ? '1. Niitmissagedus (tehniline kirjeldus)' : '1. Sagedused');
    const fq = ai && ai.sagedus.length ? ai.sagedus : Object.entries(S.sagedusKlass).map(([k, v]) => [`${k} hooldusklass`, `${short(v.t, 200)} → ${v.how}${v.n ? `; ~${v.n} korda hooajas` : ''}`]);
    if (fq.length) for (const [k, v] of fq) w.kv(k, v); else if (S.sagedus.length) for (const s of S.sagedus.slice(0, 8)) w.kv(srcOf(s), short(s.t, 300)); else w.line('– sagedusi ei leitud –', ST.small);
    w.blank();
    if (hasMow) {
      w.sec('2. Niitmise maht (m² × kordi hooajas)');
      const nC = used.length; const cE = col(2 + nC), cF = col(3 + nC);
      w.head(['Osa', ...used.map(c => c + ' klass m²'), 'Niita hooajas, m²', 'Selgitus']);
      const kr = w.row(['Kordi hooajas →', ...used.map(c => ({ f: ref['n' + c] }))], [{ i: true }, ...used.map(() => ST.link)]);
      const r0 = w.r;
      kl.forEach(k => {
        const r = w.r; const cols = used.map((c, j) => col(2 + j));
        w.row([k.osa, ...used.map(c => k[c] || 0), { f: cols.map(x => `${x}${r}*$${x}$${kr}`).join('+') }, { f: `TEXT((${cols.map(x => x + r).join('+')})/10000,"0.0")&" ha pinda; ühe ${used[0]} klassi ringi pind "&TEXT(${cols[0]}${r}/10000,"0.0")&" ha"` }],
          [ST.cell, ...used.map(() => ST.num), { b: true, border: true, fmt: INT }, { sz: 9, border: true }]);
      });
      w.row(['Kõik osad', ...[...Array(nC + 1)].map((_, j) => ({ f: `SUM(${col(2 + j)}${r0}:${col(2 + j)}${w.r - 1})` }))], [ST.bold, ...[...Array(nC + 1)].map(() => ST.boldNum)]);
      void cE; void cF;
      w.blank();
    }
    w.sec(hasMow ? '3. Masinad osade kaupa (hinnang tipphooajaks)' : '2. Tehnika ja masinad');
    const nb = [S.tehnika.some(s => /masinapark|nõutav tehnika|peab omama[^.]{0,40}(masin|tehnika)/i.test(s.t)) ? 'Dokumentides on tehnika nõuded – vt Kohustused.' : 'Hankija ei nõua kindlat masinaparki – vali sobivaim tehnika.',
      S.fakt.maxTonni ? `Kõnni- ja kergliiklusteedel max ${S.fakt.maxTonni} t.` : '', /müra- ja heitgaas/i.test(allText) ? 'Tehnika peab vastama müra- ja heitgaasinormidele.' : '', S.fakt.tostukEi ? 'Tõstukit ei ole vaja.' : ''].filter(Boolean).join(' ');
    w.kv('NB', nb);
    if (ai && ai.tehnika_osad.length) for (const [k, v] of ai.tehnika_osad) w.kv(k, v);
    else if (hasMow) {
      const ms = kl.map((k, i) => machinesFor(k, est[i], S, allText));
      for (const m of ms) w.kv(m.label, m.text);
      if (ms.length > 1) { const R = ms.reduce((t, m) => t + m.riders, 0), T = ms.filter(m => m.tractor).length; w.kv(`Kõik ${ms.length} osa korraga`, `${R} rider/frontniidukit, ${ms.length}–${ms.length + ms.filter(m => m.riders >= 2).length} käruniidukit, ${R + ms.length} trimmerit${T ? `, ${T === 1 ? '1 traktor' : '1–' + T + ' traktorit'} purustava niidukiga (IV klassi niitmiskuudel)` : ''}. Inimesi tipus ~${Math.round(R * 1.5)}–${Math.round(R * 1.7)}.`); }
    } else for (const s of S.tehnika.slice(0, 10)) w.kv(srcOf(s), short(s.t, 400));
    w.blank();
    w.sec(hasMow ? '4. Referentsid – mis summas?' : '3. Referentsid ja kvalifikatsioon');
    if (ai && ai.referentsid.length) for (const [k, v] of ai.referentsid) w.kv(k, v);
    else {
      const refs = S.kvalifikatsioon.filter(s => /referents|leping|samamahuli|sarnas|teostanud/i.test(s.t));
      const money = s => /\d[\d\s]*(?:[.,]\d+)?\s*(?:€|eur)/i.test(s.t);
      w.kv('Mis on kirjas', refs.length ? refs.slice(0, 3).map(s => short(s.t, 400)).join(' ') : '– referentsi nõuet ei leitud –');
      if (refs.length) w.kv('Summa', refs.some(money) ? refs.filter(money).map(s => short(s.t, 300)).join(' ') : 'EURO SUMMAT EI OLE KIRJAS.');
      const vi = S.kvalifikatsioon.find(s => /vastutav/i.test(s.t)); if (vi) w.kv('Vastutav isik', short(vi.t, 400));
      const sp = S.kvalifikatsioon.find(s => /haridus|spetsialist|kutse/i.test(s.t)); if (sp && sp !== vi) w.kv('Spetsialist', short(sp.t, 400));
      if (I.maksumus && hasMow && refs.length && !refs.some(money)) {
        const tot = kl.reduce((t, k) => t + CL.reduce((a, c) => a + (k[c] || 0), 0), 0);
        w.kv('Mida „samamahuline“ võib tähendada', 'Hinnang (pindala järgi jagatud eeldatav maksumus): ' + kl.map(k => { const a = CL.reduce((x, c) => x + (k[c] || 0), 0); const v = I.maksumus * a / tot; const fmtE = x => (Math.round(x / 1000) * 1000).toLocaleString('et-EE'); return `${osaKey(k.osa) || k.osa} ~${fmtE(v)} €${Y > 1 ? ` / ${Y} a (~${fmtE(v / Y)} €/a)` : ''}`; }).join(', ') + '. Või pindala järgi: ' + kl.map(k => (CL.reduce((x, c) => x + (k[c] || 0), 0) / 1e4).toFixed(0)).join(' / ') + ' ha.');
      }
      const q = S.kusimused.find(x => /samamahuli/i.test(x)); if (q) w.kv('Soovitus', q.replace(/^Referentsid peavad olema „samamahulised“, aga summat\/mahtu pole kirjas\.\s*/, '') + (S.pohi.paus ? ` Esita enne pausi (${S.pohi.paus}).` : ''));
    }
  }

  // ===== Kokkuvõte =====
  {
    const widths = [30, 100]; shK.widths = widths; const w = new W(shK, widths);
    w.title(`${I.nimi || S.teema || 'Hange'}${I.viitenumber ? ` (viitenr ${I.viitenumber})` : ''}`, `Allikas: ${S.docs.map(d => d.name).slice(0, 8).join(', ')}${S.docs.length > 8 ? ' …' : ''}. Koostatud ${new Date().toLocaleDateString('et-EE')}.`);
    w.sec('Põhiandmed');
    if (ai && ai.kokkuvote) w.kv('Kokkuvõte', ai.kokkuvote);
    if (ai && ai.pohiandmed.length) { for (const [k, v] of ai.pohiandmed) w.kv(k, v); w.kv('Link', I.link); }
    else {
      const tm = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(String(I.tahtaeg || '')); const tt = tm ? `${tm[3]}.${tm[2]}.${tm[1]}${tm[4] ? ' kell ' + tm[4] : ''}` : String(I.tahtaeg || '');
      w.kv('Hankija', I.hankija ? I.hankija + (I.hankijaKood ? ` (${I.hankijaKood})` : '') : ''); w.kv('Viitenumber', I.viitenumber);
      w.kv('Eeldatav maksumus', I.maksumus ? Number(I.maksumus).toLocaleString('et-EE') + ' € km-ta' : ''); w.kv('Pakkumuse tähtaeg', tt);
      if (S.pohi.paus) w.kv('Küsimused', `Hankija paus ${S.pohi.paus} → küsimused esita enne seda.`);
      w.kv('Osad', S.osad.join('; ')); w.kv('CPV', (I.cpv || []).join('; '));
      w.kv('Hindamine', short(S.pohi.hindamine, 400)); w.kv('Lepingu periood', S.pohi.periood); w.kv('Hooaja nihe', S.pohi.nihe);
      w.kv('Hind', S.pohi.hind); w.kv('Maksmine', S.pohi.maksmine); w.kv('Kohtualluvus', S.pohi.kohus); w.kv('Lühikirjeldus', short(I.kirjeldus, 800)); w.kv('Link', I.link);
    }
    w.blank(); w.sec('Mida pakkumusega esitada');
    if (ai && ai.esitada.length) for (const [k, v] of ai.esitada) w.kv(k, v);
    else {
      const tabs = S.docs.filter(d => /pakkum\w*.?tabel|maksumustabel|kululoend|hinnatabel/i.test(d.name)).map(d => d.name);
      if (tabs.length) w.kv('Pakkumustabelid', `${tabs.join(', ')} – täida kollased lahtrid km-ta.`);
      if (S.docs.some(d => /hankepass|espd/i.test(d.name))) w.kv('Hankepass (ESPD)', 'Täidetakse registris: kõrvaldamise alused, referentsid, spetsialistid.');
      for (const s of S.kvalifikatsioon) { const th = /referents|leping|nimekiri|sarnas|teostanud/i.test(s.t) ? 'Referentsid' : /vastutav/i.test(s.t) ? 'Vastutav isik' : /haridus|spetsialist|kutse/i.test(s.t) ? 'Spetsialist' : /\bCV\b/.test(s.t) ? 'CV' : /käive/i.test(s.t) ? 'Käive' : srcOf(s); w.kv(th, short(s.t, 500)); }
      if (!tabs.length && !S.kvalifikatsioon.length) w.line('– ei leitud –', ST.small);
    }
    w.blank(); w.sec('Suurimad riskid');
    const rk = ai && ai.riskid.length ? ai.riskid : S.riskid.map(s => `⚠ ${short(s.t, 400)} (${srcOf(s)})`);
    if (!rk.length) w.line('– ei leitud –', ST.small); for (const t of rk) w.line(t);
    const q = S.kusimused.concat(ai ? ai.kusimused : []);
    if (q.length) { w.blank(); w.sec('Küsi hankijalt'); for (const t of q) w.line('• ' + t); }
    if ((S.teated || []).length) { w.blank(); w.sec('Märkused'); for (const t of S.teated) w.line(t, ST.small); }
  }

  // ===== Kohustused =====
  {
    const widths = [22, 70, 14, 40]; shO.widths = widths; const w = new W(shO, widths);
    w.title('Töövõtja kohustused (tehniline kirjeldus + leping)', null);
    w.head(['Teema', 'Nõue', 'Allikas', 'Mida see tähendab / kontroll']);
    let rows = [];
    if (ai && ai.kohustused.length) rows = ai.kohustused.map(x => ({ grupp: x.grupp, teema: x.teema, noue: x.noue, allikas: x.allikas, hint: x.tahendus }));
    else {
      const seen = new Set();
      const add = (s, grp) => { if (seen.has(s.t)) return; seen.add(s.t); const th = themeOf((s.cls && /niit|muru|rohu/i.test(s.t) && !/\b(IV|V|I{1,3})\s+hooldusklass/i.test(s.t) ? s.cls + ' hooldusklass: ' : '') + s.t, S); rows.push({ grupp: th ? th.grupp : grp, teema: th ? th.teema : grp === 'Tähtajad' ? 'Tähtaeg' : '', noue: short(s.t, 600), allikas: srcOf(s), hint: th ? th.hint : '' }); };
      for (const v of Object.values(S.kohustused)) for (const s of v) add(s, 'Muud kohustused');
      for (const s of S.sagedus) add(s, 'Niitmine'); for (const s of S.tehnika) add(s, 'Niitmine'); for (const s of S.tahtajad) add(s, 'Tähtajad');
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
    w.title('Hinna arvutus osade kaupa (täida kollased)', `€/m² ühe hoolduskorra kohta. Tulemus = aasta hind; ${Y > 1 ? Y + ' aasta summa' : 'kogu summa'} läheb registrisse. Pakkumustabelisse kanna kuude kaupa.`);
    shH.set(w.r, 1, 'Kollane lahter', { fill: C.yel, sz: 9 }).set(w.r, 2, '→ sisesta oma hind (km-ta). Kordade arv tuleb lehelt „Pindalad ja masinad“.', { i: true, sz: 9 }); w.r++;
    shH.set(w.r, 1, 'Lepingu aastaid', ST.bold).set(w.r, 2, Y, ST.inp); const yRef = `$B$${w.r}`; w.r += 2;
    const grand = [];
    const bins = Math.round((S.hooaegPaevi || 184) / 11);
    const pvOsa = (/Osa\s*(\d+)[^.]{0,120}paviljon/i.exec(allText) || [])[1];
    kl.forEach(k => {
      w.sec(k.osa);
      w.row(['Töö', 'Kogus', 'Kordi', '€ / ühik / kord', 'Aasta, €', 'Märkus'], [ST.bold, ST.bold, ST.bold, ST.bold, ST.bold, ST.bold].map(s => Object.assign({ border: true }, s)));
      const f0 = w.r;
      const item = (lab, q, n, note, dec) => { const r = w.r; w.row([lab, q, n, null, { f: `IF(ISNUMBER(D${r}),B${r}*C${r}*D${r},0)` }, note], [ST.cell, ST.num, typeof n === 'object' ? ST.link : ST.num, dec ? ST.inpDec : ST.inpEur, ST.eur, { sz: 9, color: C.mut, border: true, wrap: true }]); };
      for (const c of used) if (k[c]) item(c === 'IV' || c === 'V' ? `Niitmine, ${c} klass (m²)` : `Niitmine + trimm + puhastus, ${c} klass (m²)`, k[c], { f: ref['n' + c] }, S.sagedusKlass[c] ? S.sagedusKlass[c].how : '', true);
      const pk = S.fakt.prygikastid[osaKey(k.osa)]; if (pk) item('Prügikastide tühjendus (tk)', pk, bins, 'iga hoolduskäigul (~10–12 p)');
      if (/lehe|lehti/i.test(allText)) item('Lehtede koristus (kogusumma hooajas)', 1, 1, 'II klass + teede ääred');
      if (pvOsa && osaKey(k.osa) === 'Osa ' + pvOsa && S.fakt.paviljonid) item('Bussipaviljonide hooldus + märgpesu (tk)', S.fakt.paviljonid, 1, '');
      if (S.fakt.ohtlikudPuud) item('Ohtlike puude likvideerimine (tk)', S.fakt.ohtlikudPuud, 1, `kuni ${S.fakt.ohtlikudPuud} / osa / aasta`);
      if (/jäätme/i.test(allText)) item('Haljastusjäätmete vedu ja vastuvõtt (kogusumma)', 1, 1, 'töövõtja kulu');
      item('Hoolduspäevik, juhtimine, kindlustus (kogusumma)', 1, 1, '');
      const fN = w.r - 1; const nCl = used.filter(c => k[c]).length;
      shH.set(w.r, 4, 'Aasta kokku', ST.bold).set(w.r, 5, { f: `SUM(E${f0}:E${fN})` }, ST.boldEur); const ra = w.r++;
      shH.set(w.r, 4, Y > 1 ? `${Y} aastat (register)` : 'Kokku', ST.bold).set(w.r, 5, { f: `E${ra}*${yRef}` }, ST.boldEur); grand.push(`E${w.r}`); w.r++;
      shH.set(w.r, 4, 'Keskmine €/m² aastas').set(w.r, 5, { f: `IF(SUM(B${f0}:B${f0 + nCl - 1})>0,E${ra}/SUM(B${f0}:B${f0 + nCl - 1}),0)` }, { fmt: '0.0000' }); w.r += 2;
    });
    shH.set(w.r, 4, 'KÕIK OSAD', { b: true, sz: 12 }).set(w.r, 5, { f: grand.join('+') }, ST.big); w.r++;
    if (I.maksumus) shH.set(w.r, 4, 'Hankija eeldatav maksumus').set(w.r, 5, I.maksumus, { fmt: EUR });
  }
  return book.toBuffer();
}

module.exports = { hangeExcel, years, machinesFor, themeOf };
