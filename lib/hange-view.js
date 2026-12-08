'use strict';
// Hanke ülevaate ühine mudel: ekraanivaade, kopeeritav tekst ja PDF kasutavad sama sisu mis Excel.
// Tehisaru olemasolul tulevad tekstid sealt, muidu koostatakse need reeglitega (kõigi hangete liikide jaoks).
const { themeOf, machinesFor, years } = require('./hange-excel');

const CL = ['I', 'II', 'III', 'IV', 'V'];
const short = (s, n = 320) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const srcOf = s => {
  const n = String(s.src || '');
  const ab = /tehnili/i.test(n) ? 'TK' : /leping/i.test(n) ? 'L' : /hankepass|espd/i.test(n) ? 'Hankepass' : /vastavus/i.test(n) ? 'Vastavustingimused' : /pakkum\w*.?tabel|maksumustabel/i.test(n) ? 'Pakkumustabel' : /hindamis/i.test(n) ? 'Hindamiskriteeriumid' : n.replace(/\.[^.]+$/, '').slice(0, 22);
  return (ab + (s.nr ? ' ' + s.nr : '')).trim();
};
const eur = n => Number(n).toLocaleString('et-EE') + ' €';
const dt = v => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(String(v || '')); return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? ' kell ' + m[4] : ''}` : String(v || ''); };

// Hanke liik dokumentide ja nime järgi (ainult sildiks ja sektsioonide valikuks)
function liik(S) {
  const t = `${(S.info || {}).nimi || ''} ${S.teema || ''} ${(S.allText || '').slice(0, 20000)}`.toLowerCase();
  if (/haljasal|niitmi|muru|hooldusklass/.test(t)) return 'Haljasalade hooldus';
  if (/talvehoold|lumetõrje|libeduse tõrje/.test(t)) return 'Talvine teehooldus';
  if (/liikluskorralduse|ajutine liikluskorraldus|liiklusmärk|teemärgi|märgistus/.test(t)) return 'Liikluskorraldus ja märgistus';
  if (/teehoold|teede hoold|tee korrashoid/.test(t)) return 'Teehooldus';
  if (/ehitus|ehitamine|rekonstru|remont|projekteeri/.test(t)) return 'Ehitus / remont';
  return '';
}

function build(S) {
  const I = S.info || {}; const ai = S.ai && S.ai.ok ? S.ai : null;
  const A = f => ai && Array.isArray(ai[f]) && ai[f].length ? ai[f] : null;
  const Y = years(S);
  const all = S.allText || '';
  const kl = S.mahud.klassid || [];
  const used = CL.filter(c => kl.some(k => k[c]));
  const m = { liik: liik(S), pealkiri: (ai && ai.pealkiri) || I.nimi || S.teema || 'Hange', allikas: (ai && ai.allikas) || S.docs.map(d => d.name).slice(0, 8).join(', ') + (S.docs.length > 8 ? ' …' : ''), ai: !!ai, aiOsaline: !!(ai && ai.osaline), sektsioonid: [] };
  const add = (id, t, body) => { if (body && (body.kv ? body.kv.length : body.items ? body.items.length : body.groups ? body.groups.length : body.rows ? body.rows.length : body.text)) m.sektsioonid.push(Object.assign({ id, t }, body)); };
  const ids = [I.id ? `RHR ${I.id}` : '', I.viitenumber ? `viitenr ${I.viitenumber}` : ''].filter(Boolean).join(', '); m.ids = ids;
  m.kokkuvote = (ai && ai.kokkuvote) || '';
  if (!m.kokkuvote && (I.kirjeldus || S.teema)) m.kokkuvote = short(I.kirjeldus || '', 500);

  // Põhiandmed
  let pk = A('pohiandmed');
  if (!pk) {
    pk = [['Hankija', [I.hankija ? I.hankija + (I.hankijaKood ? ` (${I.hankijaKood})` : '') : '', S.pohi.kontakt ? `kontakt ${S.pohi.kontakt}` : ''].filter(Boolean).join('; ')],
      ['Menetlus', [S.pohi.menetlus, S.osad.length ? `${S.osad.length} osa${S.pohi.osadeArv ? `, pakkuda võib kõigile ${S.pohi.osadeArv} osale` : ''}` : ''].filter(Boolean).join('. ')],
      ['Eeldatav maksumus', I.maksumus ? eur(I.maksumus) + ' km-ta' + (S.osad.length > 1 || Y > 1 ? ` (${[S.osad.length > 1 ? 'kõik osad' : '', Y > 1 ? Y + ' aastat' : ''].filter(Boolean).join(', ')})` : '') : ''],
      ['Pakkumuse tähtaeg', I.tahtaeg ? dt(I.tahtaeg) + (S.pohi.avamine ? ` (avamine ${S.pohi.avamine})` : '') : ''],
      ['Küsimused', S.pohi.paus ? `Hankija paus ${S.pohi.paus} → küsimused esita ENNE ${S.pohi.paus.split('–')[0]}.` : ''],
      ['Hindamine', short(S.pohi.hindamine, 400)], ['Lepingu periood', S.pohi.periood], ['Hooaja nihe', S.pohi.nihe], ['Hind', S.pohi.hind], ['Maksmine', S.pohi.maksmine], ['Kohtualluvus', S.pohi.kohus]].filter(x => x[1]);
  }
  add('pohi', 'Põhiandmed', { kv: pk });

  // Mida pakkumusega esitada
  let es = A('esitada');
  if (!es) {
    es = [];
    const tabs = S.docs.filter(d => /pakkum\w*.?tabel|maksumustabel|kululoend|hinnatabel/i.test(d.name)).map(d => d.name);
    if (tabs.length) es.push(['Pakkumustabelid', tabs.join(', ') + ' – täida kollased lahtrid km-ta.']);
    if (S.docs.some(d => /hankepass|espd/i.test(d.name))) es.push(['Hankepass (ESPD)', 'Täidetakse registris: kõrvaldamise alused, referentsid, spetsialistid.']);
    const seen = new Set();
    for (const s of S.kvalifikatsioon) { const th = /vastutav/i.test(s.t) ? 'Vastutav isik (CV)' : /referents|leping|nimekiri|sarnas|teostanud/i.test(s.t) ? 'Referentsid' : /haridus|spetsialist|kutse/i.test(s.t) ? 'Spetsialist' : /käive/i.test(s.t) ? 'Käive' : srcOf(s); if (seen.has(th + s.t)) continue; seen.add(th + s.t); es.push([th, short(s.t, 500)]); }
  }
  add('esitada', 'Mida pakkumusega esitada', { kv: es });

  // Tähtajad ja etapid
  let th = A('tahtajad');
  if (!th) th = [...(S.tahtajad || []), ...(S.tahtajadRel || [])].slice(0, 18).map(s => [srcOf(s), short(s.t, 320)]);
  add('tahtajad', 'Tähtajad ja etapid', { kv: th });

  // Mahud ja sagedused
  const mah = [];
  if (A('mahud')) mah.push(...ai.mahud);
  else {
    if (S.hinnang) for (const e of S.hinnang) mah.push([e.osa, `pind ${(e.pindala / 1e4).toFixed(1).replace('.', ',')} ha → niita hooajas ≈ ${Math.round(e.m2).toLocaleString('et-EE')} m², ~${e.h} töötundi, tipus ~${e.niidukid} niidukit (RPE hinnang)`]);
    else { for (const r of (S.mahud.rows || []).slice(0, 14)) mah.push([srcOf({ src: r.src }), short(r.t, 300)]); for (const x of (S.mahudTekst || []).slice(0, 10)) mah.push([srcOf(x), short(x.t, 300)]); }
  }
  add('mahud', 'Mahud', { kv: mah });
  const sag = A('sagedus') || (Object.keys(S.sagedusKlass).length ? Object.entries(S.sagedusKlass).map(([k, v]) => [`${k} hooldusklass`, `${v.how}${v.n ? ` → arvestuses ${v.n} korda hooajas` : ''}`]) : (S.sagedus || []).slice(0, 8).map(s => [srcOf(s), short(s.t, 300)]));
  add('sagedus', 'Sagedused', { kv: sag });

  // Tehnika ja masinad
  const teh = [];
  const nb = (ai && ai.masinad_nb) || (S.tehnika.some(s => /masinapark|nõutav tehnika|peab omama[^.]{0,40}(masin|tehnika)/i.test(s.t)) ? 'Dokumentides on tehnika nõuded – vt allpool.' : '');
  if (nb) teh.push(['NB', nb]);
  if (A('tehnika_osad')) teh.push(...ai.tehnika_osad);
  else if (S.hinnang && used.length) kl.forEach((k, i) => { const mm = machinesFor(k, S.hinnang[i], S, all); teh.push([mm.label, mm.text]); });
  if (A('tehnika')) teh.push(...ai.tehnika);
  else for (const s of (S.tehnika || []).slice(0, 12)) teh.push([srcOf(s), short(s.t, 400)]);
  add('tehnika', 'Tehnika ja masinad', { kv: teh });

  // Referentsid ja kvalifikatsioon
  let rf = A('referentsid');
  if (!rf) {
    rf = [];
    const refs = S.kvalifikatsioon.filter(s => /referents|samamahuli|sarnas|nimekirja|teostanud/i.test(s.t) && !/vastutav/i.test(s.t));
    const money = s => /\d[\d\s]*(?:[.,]\d+)?\s*(?:€|eur)/i.test(s.t);
    if (refs.length) rf.push(['Mis on kirjas', refs.slice(0, 3).map(s => short(s.t, 400)).join(' ') + (refs.some(money) ? '' : ' EURO SUMMAT EI OLE KIRJAS.')]);
    const vi = S.kvalifikatsioon.find(s => /vastutav/i.test(s.t) && money(s)); if (vi) rf.push(['Vastutav isik', 'Siin on summa: ' + short(vi.t, 400)]);
    if (refs.length && !refs.some(money)) rf.push(['Soovitus', `Küsi RHR teabevahetuses${S.pohi.paus ? ` enne ${S.pohi.paus.split('–')[0]}` : ''}: kas „samamahulisust“ hinnatakse mahu või lepingu maksumuse järgi ja milline on miinimum.`]);
    if (!refs.length) for (const s of S.kvalifikatsioon.slice(0, 8)) rf.push([srcOf(s), short(s.t, 400)]);
  }
  add('referentsid', 'Referentsid ja kvalifikatsioon', { kv: rf });

  // Kohustused rühmade kaupa
  let rows;
  if (A('kohustused')) rows = ai.kohustused.map(x => ({ grupp: x.grupp, teema: x.teema, noue: x.noue, allikas: x.allikas, tahendus: x.tahendus || '', kontroll: !!x.kontroll }));
  else {
    const by = new Map(), seen = new Set();
    const addS = (s, grp) => {
      if (seen.has(s.t) || /^[\p{Lu}\s\d.]+$/u.test(s.t)) return; seen.add(s.t);
      const t = themeOf(s, S); if (!t && grp !== 'Muud kohustused') return;
      const key = t ? t.teema : 'Muu: ' + srcOf(s);
      const r = by.get(key) || { grupp: t ? t.grupp : grp, teema: t ? t.teema : srcOf(s), noue: [], allikas: new Set(), tahendus: t ? t.hint : '' };
      r.noue.push(short(s.t, 260)); r.allikas.add(srcOf(s)); by.set(key, r);
    };
    for (const v of Object.values(S.kohustused || {})) for (const s of v) addS(s, 'Muud kohustused');
    for (const s of [...S.sagedus, ...S.tehnika, ...S.raha, ...S.tahtajad, ...S.riskid]) addS(s, 'Tähtajad');
    rows = [...by.values()].map(r => { let t = ''; for (const x of r.noue) { if ((t + ' ' + x).length > 700) { t += ' …'; break; } t = (t ? t + ' ' : '') + x; } return { grupp: r.grupp, teema: r.teema, noue: t, allikas: [...r.allikas].join(' / '), tahendus: r.tahendus }; });
    rows = rows.filter(r => r.grupp !== 'Muud kohustused').concat(rows.filter(r => r.grupp === 'Muud kohustused').slice(0, 12));
  }
  const gm = new Map(); for (const r of rows) { if (!gm.has(r.grupp)) gm.set(r.grupp, []); gm.get(r.grupp).push(r); }
  add('kohustused', 'Kohustused', { groups: [...gm.entries()].map(([g, rs]) => ({ g, rows: rs })) });

  // Hinda sisse kuuluv
  const hs = A('hinda_sisse') || (S.hindaSisse || []).slice(0, 16).map(x => [srcOf(x), short(x.t, 320)]);
  add('hinda_sisse', 'Hinna sisse kuuluv (arvesta pakkumuses)', { kv: hs });

  // Raha / hinnastamine
  const hn = A('hinnastamine');
  if (hn) add('hinnastamine', 'Mida hinnastada', { kv: hn });
  else if ((S.raha || []).length) add('raha', 'Raha, maksed ja kindlustus', { kv: S.raha.slice(0, 12).map(s => [srcOf(s), short(s.t, 320)]) });

  // Riskid
  const ms = (S.mittesiduv || []).slice(0, 2).map(x => ({ t: `⚠ Mahud ei pruugi olla siduvad – pakkuja kontrollib ise ja kannab vea (${srcOf(x)}): ${short(x.t, 260)}`, warn: true }));
  const rk0 = A('riskid') ? ai.riskid.map(r => ({ t: r.tekst, warn: !!r.kontroll })) : S.riskid.filter(s => !/^.{0,60}omal kulul\.?$/i.test(s.t)).slice(0, 12).map(s => ({ t: `⚠ ${short(s.t, 400)} (${srcOf(s)})` }));
  const rk = ai ? rk0 : [...ms, ...rk0];
  add('riskid', 'Suurimad riskid', { items: rk });
  const q = ai ? (ai.kusimused || []) : S.kusimused;
  add('kusimused', 'Küsi hankijalt', { items: q.map(t => ({ t })) });
  const notes = [...(S.teated || []), ...((ai && ai.flags) || [])];
  add('markused', 'Märkused', { items: notes.map(t => ({ t, warn: false })) });
  m.markused = notes;
  return m;
}

// Kopeeritav tekst (e-kirja või messengeri jaoks)
function toText(m) {
  const o = [`${m.pealkiri}${m.ids ? ` (${m.ids})` : ''}`];
  if (m.liik) o.push(`Liik: ${m.liik}`);
  if (m.kokkuvote) o.push('', m.kokkuvote);
  for (const s of m.sektsioonid) {
    o.push('', s.t.toUpperCase());
    if (s.kv) for (const [k, v] of s.kv) o.push(`• ${k}: ${v}`);
    if (s.items) for (const i of s.items) o.push(`• ${i.t}`);
    if (s.groups) for (const g of s.groups) { o.push(`${g.g}:`); for (const r of g.rows) o.push(`• ${r.teema ? r.teema + ': ' : ''}${r.noue}${r.allikas ? ` (${r.allikas})` : ''}${r.tahendus ? ` → ${r.tahendus}` : ''}`); }
  }
  return o.join('\n');
}

module.exports = { build, toText, liik };
