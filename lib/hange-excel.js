'use strict';
// Hanke ülevaade Excelina (sama sisu mis PDF, aga arvutatav):
//   Lühidalt – põhiandmed, osad, sagedused, küsimused
//   Kohustused – kõik leitud nõuded teemade kaupa koos allikaga
//   Mahud ja masinad – pindalad hooldusklassiti, kordi hooajas (muudetav), niitmise maht, töötunnid, niidukite arv
//   Hinna arvutus – €/m² ühe korra kohta (kollane) → aasta ja kogu lepingu summa osade kaupa
const { writeXlsx, colName } = require('./xlsxw');

const CL = ['I', 'II', 'III', 'IV', 'V'];
const IN = v => ({ v, st: 'in' }), W = v => ({ v, st: 'w' }), B = v => ({ v, st: 'b' }), BW = v => ({ v, st: 'bw' });

function years(S) {
  const t = `${S.info.nimi || ''} ${S.info.algus || ''} ${S.info.lopp || ''}`;
  const m = /(20\d{2})\s*[-–]\s*(20\d{2})/.exec(t);
  if (m && +m[2] >= +m[1]) return +m[2] - +m[1] + 1;
  if (S.info.algus && S.info.lopp) { const y = (new Date(S.info.lopp) - new Date(S.info.algus)) / 3.156e10; if (y > 0.5) return Math.round(y); }
  return 1;
}

function hangeExcel(S) {
  const I = S.info || {};
  const sheets = [];

  // ---- Lühidalt
  const L = [['HANKE ÜLEVAADE', '']];
  const kv = (k, v) => { if (v !== undefined && v !== null && v !== '') L.push([B(k), W(String(v))]); };
  kv('Hange', I.nimi); kv('Hankija', I.hankija); kv('Viitenumber', I.viitenumber);
  kv('Pakkumuse tähtaeg', I.tahtaeg ? String(I.tahtaeg).replace('T', ' ').slice(0, 16) : '');
  kv('Eeldatav maksumus, € km-ta', I.maksumus); kv('CPV', (I.cpv || []).join('; ')); kv('Lepingu periood', [I.algus, I.lopp].filter(Boolean).join(' – '));
  kv('Hooaeg, päeva', S.hooaegPaevi); kv('Link', I.link); kv('Lühikirjeldus', I.kirjeldus);
  if (S.ai && S.ai.ok && S.ai.kokkuvote) kv('Kokkuvõte (tehisaru)', S.ai.kokkuvote);
  if (S.osad.length) { L.push(['', ''], [B('Hanke osad'), '']); for (const o of S.osad) L.push(['', W(o)]); }
  const fk = Object.entries(S.sagedusKlass);
  if (fk.length) { L.push(['', ''], [B('Sagedus hooldusklassiti'), '']); for (const [k, v] of fk) L.push([k + ' hooldusklass', W(`${v.how}${v.n ? ' → ~' + v.n + ' korda hooajas' : ''}`)]); }
  const q = S.kusimused.concat(S.ai && S.ai.ok ? S.ai.kusimused : []);
  if (q.length) { L.push(['', ''], [B('Küsi hankijalt'), '']); for (const x of q) L.push(['', W(x)]); }
  if ((S.teated || []).length) { L.push(['', ''], [B('Märkused'), '']); for (const x of S.teated) L.push(['', W(x)]); }
  L.push(['', ''], [B('Loetud failid'), '']); for (const d of S.docs) L.push(['', W(d.name + (d.note ? ' – ' + d.note : ''))]);
  L.push(['', ''], ['', W('Koostas RPE Pakkumised automaatselt dokumentide tekstist. Kontrolli alati originaaldokumentidest.')]);
  sheets.push({ name: 'Lühidalt', rows: L, widths: [28, 110] });

  // ---- Kohustused
  const K = [['Teema', 'Nõue / tingimus', 'Allikas']];
  const add = (teema, arr) => { for (const s of arr) K.push([BW(teema), W(s.t || s), W(s.src || (s.t ? '' : 'tehisaru'))]); };
  add('Tähtajad', S.tahtajad); add('Kvalifikatsioon ja referentsid', S.kvalifikatsioon);
  for (const [k, v] of Object.entries(S.kohustused)) add(k, v);
  add('Sagedus', S.sagedus); add('Tehnika ja masinad', S.tehnika); add('Raha, maksed, kindlustus', S.raha); add('Riskid ja sanktsioonid', S.riskid);
  if (S.ai && S.ai.ok) { add('Tehisaru: kohustused', S.ai.kohustused); add('Tehisaru: tehnika', S.ai.tehnika); add('Tehisaru: riskid', S.ai.riskid); }
  sheets.push({ name: 'Kohustused', rows: K, widths: [26, 100, 34] });

  // ---- Mahud ja masinad
  const kl = S.mahud.klassid;
  const used = CL.filter(c => kl.some(k => k[c]));
  const M = [['Mahud ja masinad', '', '', '', '', '', '']];
  let ref = null;
  if (kl.length && used.length) {
    M.push(['', '', '', '', '', '', ''], [B('Eeldused (kollased lahtrid saad muuta)'), '', '', '', '', '', '']);
    ref = {};
    const PROD = { I: 0.4, II: 0.5, III: 0.7, IV: 1.0, V: 1.0 };
    for (const c of used) {
      const fr = S.sagedusKlass[c];
      M.push([`${c} klass – kordi hooajas`, IN(fr && fr.n ? fr.n : null), W(fr ? fr.how : 'sagedust ei leitud – sisesta'), '', '', '', '']); ref['n' + c] = `$B$${M.length}`;
    }
    for (const c of used) { M.push([`${c} klass – tootlikkus, ha/h`, IN(PROD[c]), W(c === 'IV' || c === 'V' ? 'traktor + purustav niiduk' : 'rider/frontniiduk koos takistustega'), '', '', '', '']); ref['p' + c] = `$B$${M.length}`; }
    M.push(['Trimmerdamine + puhastus, osa niitmisajast', IN(0.4), W('II–III klass'), '', '', '', '']); ref.trim = `$B$${M.length}`;
    M.push(['Hooaja nädalaid', IN(Math.round((S.hooaegPaevi || 184) / 7)), '', '', '', '', '']); ref.wk = `$B$${M.length}`;
    M.push(['Ühe niiduki töötunde nädalas', IN(32), '', '', '', '', '']); ref.h = `$B$${M.length}`;
    M.push(['', '', '', '', '', '', '']);
    const head = ['Osa', ...used.map(c => c + ' klass m²'), 'Kokku ha', 'Niita hooajas, m²', 'Töötunde hooajas', 'Niidukeid (tipp)'];
    M.push(head.map(B)); const r0 = M.length + 1;
    kl.forEach((k, i) => {
      const r = r0 + i; const cols = used.map((c, j) => colName(1 + j));
      const area = cols.map(cn => `${cn}${r}`);
      const often = used.map((c, j) => ({ c, a: `${cols[j]}${r}` }));
      const m2 = often.map(o => `${o.a}*${ref['n' + o.c]}`).join('+');
      const hours = often.map(o => `${o.a}/10000*${ref['n' + o.c]}/${ref['p' + o.c]}${o.c === 'IV' || o.c === 'V' ? '' : '*(1+' + ref.trim + ')'}`).join('+');
      const peak = often.filter(o => o.c !== 'IV' && o.c !== 'V').map(o => `${o.a}/10000*${ref['n' + o.c]}/${ref['p' + o.c]}*(1+${ref.trim})`).join('+') || '0';
      M.push([k.osa, ...used.map(c => k[c] || 0), { f: `(${area.join('+')})/10000` }, { f: m2 }, { f: `ROUND(${hours},0)` }, { f: `MAX(1,ROUNDUP((${peak})/${ref.wk}/${ref.h},0))` }]);
    });
    const rN = r0 + kl.length - 1;
    M.push([B('Kokku'), ...used.map((c, j) => ({ f: `SUM(${colName(1 + j)}${r0}:${colName(1 + j)}${rN})` })), ...[0, 1, 2, 3].map(j => ({ f: `SUM(${colName(1 + used.length + j)}${r0}:${colName(1 + used.length + j)}${rN})` }))]);
    ref.rows = { r0, rN, used };
  } else M.push(['', '', '', '', '', '', ''], [W('Hooldusklasside pindalasid ei leitud. Allpool on tabelitest leitud mahud.'), '', '', '', '', '', '']);
  if (S.mahud.rows.length) { M.push(['', '', '', '', '', '', ''], [B('Mahud tabelitest'), '', '', '', '', '', '']); for (const r of S.mahud.rows) M.push([W(r.t), '', '', '', '', '', W(r.src)]); }
  if (S.tehnika.length) { M.push(['', '', '', '', '', '', ''], [B('Tehnika nõuded dokumentidest'), '', '', '', '', '', '']); for (const s of S.tehnika) M.push([W(s.t), '', '', '', '', '', W(s.src)]); }
  if (S.ai && S.ai.ok && S.ai.tehnika.length) { M.push(['', '', '', '', '', '', ''], [B('Tehisaru tehnikasoovitus'), '', '', '', '', '', '']); for (const t of S.ai.tehnika) M.push([W(t), '', '', '', '', '', '']); }
  sheets.push({ name: 'Mahud ja masinad', rows: M, widths: [44, 14, 14, 14, 14, 16, 30], numFmt: {}, header: false, bold: [0] });

  // ---- Hinna arvutus
  if (ref) {
    const Y = years(S);
    const P = [['Hinna arvutus', '', '', '', '', ''], ['Lepingu aastaid', IN(Y), W('muuda vajadusel'), '', '', ''],
      [W('Kollane = sisesta oma hind km-ta (€ ühe ruutmeetri kohta ühe hoolduskorra eest). Kordi tulevad lehelt „Mahud ja masinad“.'), '', '', '', '', ''], ['', '', '', '', '', '']];
    const yRef = '$B$2'; const totals = [];
    kl.forEach((k, i) => {
      P.push([B(k.osa), '', '', '', '', ''], ['Töö', 'Kogus', 'Kordi', '€ / ühik / kord', 'Aasta, €', 'Märkus'].map(B));
      const f0 = P.length + 1;
      for (const c of ref.rows.used) if (k[c]) P.push([`${c} hooldusklass, m²`, k[c], { f: `'Mahud ja masinad'!${ref['n' + c]}` }, { v: null, st: 'inn' }, { f: `IF(ISNUMBER(D${P.length + 1}),B${P.length + 1}*C${P.length + 1}*D${P.length + 1},0)` }, '']);
      for (const [lab, qq, nn, note] of [['Muud tööd (prügi, lehed, puud, jäätmed) – kogusumma', 1, 1, 'vt Kohustused'], ['Juhtimine, päevik, kindlustus – kogusumma', 1, 1, '']])
        P.push([lab, qq, nn, { v: null, st: 'inn' }, { f: `IF(ISNUMBER(D${P.length + 1}),B${P.length + 1}*C${P.length + 1}*D${P.length + 1},0)` }, note]);
      const fN = P.length;
      P.push(['', '', '', B('Aasta kokku'), { f: `SUM(E${f0}:E${fN})`, st: 'n' }, '']);
      P.push(['', '', '', B('Kogu leping'), { f: `E${P.length}*${yRef}`, st: 'n' }, '']); totals.push(`E${P.length}`);
      P.push(['', '', '', '€/m² aastas', { f: `IF(SUM(B${f0}:B${f0 + ref.rows.used.filter(c => k[c]).length - 1})>0,E${P.length - 1}/SUM(B${f0}:B${f0 + ref.rows.used.filter(c => k[c]).length - 1}),0)`, st: 'n' }, '']);
      P.push(['', '', '', '', '', '']);
    });
    P.push(['', '', '', B('KÕIK OSAD KOKKU'), { f: totals.join('+'), st: 'n' }, '']);
    if (I.maksumus) P.push(['', '', '', 'Hankija eeldatav maksumus', I.maksumus, '']);
    sheets.push({ name: 'Hinna arvutus', rows: P, widths: [52, 12, 9, 15, 16, 26], header: false, bold: [0] });
  }
  return writeXlsx(sheets);
}

module.exports = { hangeExcel, years };
