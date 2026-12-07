'use strict';
// Hankepass (ESPD) XML → loetav tekst hanke ülevaatele. ESPD-EDM 1.x/2.x (CRITERION.*), 3.x/4.x (crime-org…), 5.x (slc-*/exg-*).
// Hankija nõuded (REQUIREMENT: ExpectedDescription, summad, arvud, perioodid), kvalifitseerimistingimused, riiklikud kõrvaldamise alused, osad.
// Ettevõtja vastuseväljad (QUESTION) ja kohatäited („[…]“) jäetakse välja.
const unx = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
// tiny XML → tree, namespace prefixes dropped (cac:/cbc:/default ns all work)
function tree(x) {
  x = x.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, c) => c.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
  const root = { n: '#', c: [], t: '' }, st = [root];
  for (const m of x.matchAll(/<(\/?)([\w.-]+:)?([\w.-]+)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g)) {
    const top = st[st.length - 1];
    if (m[6] !== undefined) { top.t += unx(m[6]); continue; }
    if (m[1]) { if (st.length > 1) st.pop(); continue; }
    const a = {}; for (const q of (m[4] || '').matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[q[1].replace(/^\w+:/, '')] = unx(q[2] ?? q[3]);
    const el = { n: m[3], a, c: [], t: '' }; top.c.push(el); if (!m[5]) st.push(el);
  }
  return root;
}
const kids = (e, n) => e.c.filter(k => k.n === n);
const val = (e, n) => { const k = e.c.find(k => k.n === n); return k ? k.t.replace(/\s+/g, ' ').trim() : ''; };
const all = (e, n, out = []) => { for (const k of e.c) { if (k.n === n) out.push(k); else all(k, n, out); } return out; };
const placeholder = s => !s || /^\[.*\]$/.test(s) || /^(your answer|sinu vastus)$/i.test(s);

const SEL3 = /^(prof-regist|trade-regist|autorisation|membership|gen-year-to|aver-year-to|spec-aver-to|spec-year-to|finan-rat|indem-insu|finan-requ|work-perform|supply-perform|service-perform|qual-cont-tech|work-tech|qual-facil|research-fac|chain-manage|qualification|envir-measure|tech-equip|spec-req-check|manage-staff|year-manpower|suncont-port|wo-autent|w-autent|qa-certif-inst|qu-certif-indep|envir-certif-indep)$/;
const EO = /EO_DATA|EO_SME|^(shelt-worksh|registered|eo-group|relied|subco-ent|staff-red|sme)$/i;
const kind = code => EO.test(code) ? 'eo' : /SELECTION|^slc-/i.test(code) || SEL3.test(code) ? 'sel' : /CA_DATA/i.test(code) ? 'ca' : 'excl';
const NATIONAL = /EXCLUSION\.NATIONAL|^nati-ground$|^exg-natl/i;

// one REQUIREMENT/CAPTION property → text (QUESTION = what the bidder answers → skipped)
function propText(p) {
  const type = val(p, 'TypeCode').toUpperCase(), d = val(p, 'Description');
  if (type === 'QUESTION') return '';
  if (type === 'CAPTION') return placeholder(d) ? '' : d;
  const v = [];
  const ed = val(p, 'ExpectedDescription'); if (ed) v.push(ed);
  for (const n of ['ExpectedAmount', 'MinimumAmount', 'MaximumAmount']) for (const k of kids(p, n)) if (k.t.trim()) v.push((n === 'MaximumAmount' ? '≤ ' : n === 'MinimumAmount' ? '≥ ' : '') + k.t.trim() + ' ' + (k.a.currencyID || ''));
  for (const n of ['ExpectedValueNumeric', 'MinimumValueNumeric', 'MaximumValueNumeric', 'ExpectedQuantity', 'MinimumQuantity', 'MaximumQuantity']) { const t = val(p, n); if (t) v.push((/^Max/.test(n) ? '≤ ' : /^Min/.test(n) ? '≥ ' : '') + t); }
  for (const n of ['ExpectedCode', 'ExpectedID', 'CertificationLevelDescription']) { const t = val(p, n); if (t && !placeholder(t)) v.push(t); }
  for (const per of kids(p, 'ApplicablePeriod')) { const a = val(per, 'StartDate'), b = val(per, 'EndDate'), q = val(per, 'DurationMeasure'); if (a || b || q) v.push([a, b].filter(Boolean).join(' – ') + (q ? ` (${q})` : '')); }
  if (!v.length) return placeholder(d) || /^(requirement|nõue)$/i.test(d) ? '' : d;
  return (placeholder(d) || /^(requirement|nõue)$/i.test(d) ? '' : d + ': ') + v.join(', ');
}
function groupLines(g, out, lots) {
  for (const p of kids(g, 'TenderingCriterionProperty')) {
    if (/LOT_IDENTIFIER/i.test(val(p, 'ValueDataTypeCode'))) { const id = val(p, 'ExpectedID'); if (id && !placeholder(id)) lots.add(id); continue; }
    const t = propText(p); if (t) out.push(t);
  }
  for (const s of kids(g, 'SubsidiaryTenderingCriterionPropertyGroup')) groupLines(s, out, lots);
}
function espdText(buf) {
  const R = tree(buf.toString('utf8'));
  const head = [];
  const cf = all(R, 'ContractFolderID')[0]; if (cf && cf.t.trim()) head.push('Viitenumber (ESPD): ' + cf.t.trim());
  const lotIds = all(R, 'ProcurementProjectLot').map(l => val(l, 'ID')).filter(x => x && x !== '0');
  if (lotIds.length) head.push('Hanke osad (ESPD): ' + lotIds.join(', '));
  const sel = [], excl = [], exclNames = [];
  for (const c of all(R, 'TenderingCriterion')) {
    const code = val(c, 'CriterionTypeCode'), k = kind(code); if (k === 'eo') continue;
    const name = val(c, 'Name'), desc = val(c, 'Description');
    const lines = [], lots = new Set();
    for (const sc of kids(c, 'SubTenderingCriterion')) { const n = val(sc, 'Name'), d = val(sc, 'Description'); if (!placeholder(n)) lines.push(n); if (!placeholder(d)) lines.push(d); for (const g of kids(sc, 'TenderingCriterionPropertyGroup')) groupLines(g, lines, lots); }
    for (const g of kids(c, 'TenderingCriterionPropertyGroup')) groupLines(g, lines, lots);
    const uniq = [...new Set(lines.filter(l => l && l !== desc && l.length > 2))];
    const block = [(k === 'sel' ? 'Kvalifitseerimistingimus: ' : k === 'ca' ? 'Hankija teave: ' : 'Kõrvaldamise alus: ') + name,
      desc ? 'Kirjeldus: ' + desc : '', ...uniq.map(l => 'Nõue: ' + l), lots.size ? 'Osad: ' + [...lots].join(', ') : ''].filter(Boolean).join('\n');
    if (k === 'excl' && !NATIONAL.test(code) && !uniq.length) { exclNames.push(name); continue; } // standard EU ground, nothing CA-specific
    (k === 'excl' ? excl : sel).push(block);
  }
  if (exclNames.length) excl.unshift('Kõrvaldamise alused (standardsed, ' + exclNames.length + '): ' + exclNames.join('; '));
  return [head.join('\n'), ...sel, ...excl].filter(Boolean).join('\n\n');
}
module.exports = { espdText, tree };
