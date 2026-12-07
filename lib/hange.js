'use strict';
// Hanke ülevaade: riigihanke (või muu hinnapäringu) dokumentidest lühike ülevaade PDF-ina –
// põhiandmed, tähtajad, kvalifikatsioon ja referentsid, kohustused teemade kaupa, sagedused, mahud,
// tehnika nõuded (+ niitmise hinnang, kui pindalad ja sagedused on dokumentides), rahalised tingimused, riskid, küsimused.
// Reeglipõhine (töötab ilma tehisaruta); tehisaru olemasolul lisatakse eraldi kokkuvõte ja tehnikasoovitus.
const path = require('path');
const { readZip } = require('./zip');
const { docxText, odfText, xlsxText } = require('./office');
const { xlsText } = require('./xls');
const { pdfText } = require('./pdf');
const { Pdf, wrap } = require('./pdfw');

// kuude tüved (oktoober → oktoobrini, mai → maist)
const KUUD = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juun', 'juul', 'august', 'septemb', 'oktoob', 'novemb', 'detsemb'];
const KUU_RE = KUUD.join('|');
const kuuIdx = w => KUUD.findIndex(k => w.toLowerCase().startsWith(k));

// ---------- 1. failid → tekstid ----------
const unx = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');

// ESPD (hankepass) XML: ainult kvalifitseerimistingimused (CRITERION.SELECTION…) ja hankija selgitused
function espdText(buf) {
  const x = buf.toString('utf8'); const out = [];
  for (const m of x.matchAll(/<cac:TenderingCriterion>([\s\S]*?)<\/cac:TenderingCriterion>/g)) {
    const body = m[1]; const type = (/<cbc:CriterionTypeCode[^>]*>([^<]*)</.exec(body) || [])[1] || '';
    if (!/SELECTION|OTHER\.(?!EO)/i.test(type)) continue;
    const name = unx((/<cbc:Name>([\s\S]*?)<\/cbc:Name>/.exec(body) || [])[1] || '').trim();
    const desc = [...body.matchAll(/<cbc:Description>([\s\S]*?)<\/cbc:Description>/g)].map(d => unx(d[1]).replace(/\s+/g, ' ').trim()).filter(d => d.length > 15);
    const vals = [...body.matchAll(/<cbc:ExpectedAmount[^>]*currencyID="([^"]*)"[^>]*>([^<]*)</g)].map(v => `${v[2]} ${v[1]}`)
      .concat([...body.matchAll(/<cbc:ExpectedQuantity[^>]*>([^<]*)</g)].map(v => 'kogus ' + v[1]));
    if (name || desc.length) out.push(['Kvalifitseerimistingimus: ' + name, ...[...new Set(desc)], vals.length ? 'Nõutud väärtus: ' + vals.join(', ') : ''].filter(Boolean).join('\n'));
  }
  return out.join('\n\n');
}

function textOf(name, buf) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.docx') return docxText(buf);
  if (ext === '.odt' || ext === '.ods') return odfText(buf);
  if (ext === '.xlsx' || ext === '.xlsm') return xlsxText(buf);
  if (ext === '.xls') return xlsText(buf);
  if (ext === '.pdf') return pdfText(buf, 300);
  if (ext === '.xml') return /ESPD|urn:oasis:names:specification:ubl/.test(buf.slice(0, 4000).toString('utf8')) ? espdText(buf) : '';
  if (['.txt', '.md', '.csv'].includes(ext)) return buf.toString('utf8');
  return null;
}

// files: [{ name, buf }] (ZIP-id pakitakse lahti ühe taseme võrra) → [{ name, text, note }]
function readDocs(files) {
  const docs = [];
  const add = (name, buf, depth) => {
    if (/\.zip$/i.test(name) && depth < 2) {
      let z; try { z = readZip(buf); } catch (e) { docs.push({ name, text: '', note: 'ZIP-i ei saanud lahti pakkida' }); return; }
      for (const [n, b] of z) if (!/(^|\/)__MACOSX\/|\/$/.test(n)) add(n.split('/').pop(), b, depth + 1);
      return;
    }
    let text = null, note = '';
    try { text = textOf(name, buf); } catch (e) { note = 'ei saanud lugeda: ' + e.message; }
    if (text === null && !note) note = 'seda failitüüpi ei loe';
    else if (text !== null && text.replace(/\s/g, '').length < 30 && !note) note = 'tekst puudub (skaneering?)';
    docs.push({ name, text: text || '', note });
  };
  for (const f of files) add(f.name, f.buf, 0);
  return docs;
}

// ---------- 2. laused ja liigitus ----------
const norm = s => String(s).replace(/\s+/g, ' ').trim();
function sentencesOf(docs) {
  const out = []; const seen = new Set();
  for (const d of docs) {
    let cls = '';
    for (const raw of d.text.split(/\n+/)) {
      const line = norm(raw); if (!line) continue;
      const cm = /\b(IV|V|I{1,3})\s+hooldus\w*klass/i.exec(line) || /hooldus\w*klass\w*\s+(IV|V|I{1,3})\b/i.exec(line);
      if (cm) cls = cm[1].toUpperCase();
      for (const s of line.split(/(?<=[.!?;])\s+(?=[A-ZÕÄÖÜŠŽ0-9„"(])/)) {
        const t = norm(s.replace(/^[•\-–·▪]\s*/, ''));
        if (t.length < 25 || t.length > 700 || /\|.*\|.*\|/.test(t) || /:$/.test(t)) continue; // tabeliread ja sissejuhatused („…tuleb tagada:“)
        const key = t.toLowerCase().replace(/[^a-zõäöüšž0-9]+/g, '');
        if (seen.has(key)) continue; seen.add(key);
        out.push({ t, src: d.name, cls, i: out.length });
      }
    }
  }
  return out;
}

const RE = {
  risk: /leppetrahv|trahvi|üles öelda|ülesütle|ennetähtaegselt|asendustäitmi|asendustäimi|vähendada[^.]{0,60}tasu|tasu[^.]{0,30}vähend|omal kulul|ei kuulu (üldjuhul )?muutmisele|indekseeri|ilma lepingu maksumust muutmata|eraldi tasu ei maksta|tasuta|hüvitab[^.]{0,40}(kahju|kulu)|hinnavahe|korduv(aks)? rikkumi/i,
  qual: /referents|kogemus|haridus|kutse(tunnistus|haridus|kvalifikats)|kvalifikats|\bCV\b|käive|samamahuli|sarnas\w*[^.]{0,30}(leping|tööde)|vastutav(a|at)? isik|spetsialist|pädevus|sertifikaat|atesteeri|majandustegevusteade|vastavasisulise kinnituse/i,
  freq: /iga\s+\d+\s*[-–]\s*\d+\s*(päeva|nädala|kuu)|iga\s+\d+\s*(päeva|nädala|kuu)|\b\d+\s*(korda|kord)\b|kord (kuus|nädalas|aastas|hooajal|päevas)|(üks|kaks|kolm|neli|viis) korda|vähemalt (üks|kaks|kolm) kord|igal hoolduskäigul|igapäevaselt|iga päev/i,
  tech: /masin|tehnika|niiduk|traktor|tõstuk|\btonni|sõiduk|kallur|haagis|mootorsaag|puhur|trimmer|survepesur|harjamasin|ekskavaator|laadur|seadme(te|d)? (kasutamine|peavad)|müra- ja heitgaas/i,
  date: /\b\d{1,2}\.\s?\d{1,2}\.\s?(19|20)?\d{2}\b|\b\d{1,2}\.\s+(jaanuar|veebruar|märts|aprill|mai|juun|juul|august|septemb|oktoob|novemb|detsemb)\w*|hiljemalt|\b\d+\s*(\(\w+\)\s*)?(tunni|kalendripäeva|tööpäeva|päeva|nädala|kuu)\s+(jooksul|ette|enne)|\(\d+\)\s*(tunni|kalendri?päeva|tööpäeva|päeva|nädala|kuu)\s+(jooksul|ette|enne)|tähtaeg/i,
  money: /\d[\d\s]*(?:[.,]\d+)?\s*(?:€|eur(?:o|ot|i)?\b)|\d+\s*(?:%|protsenti)/i,
  oblig: /\b(peab|peavad|tuleb|kohustub|kohustatud|on keelatud|ei tohi|ei ole lubatud|tagama|teavitama|esitama|vastutab)\b/i,
};
const TOPICS = [
  ['Põhitööd ja kvaliteet', /niit|muru|rohi|trimm|lehe|lehti|puu|puud|oks|põõsa|hekk|lume|libedus|puhast|koristu|hooldus|paviljon|peenar|istut/i],
  ['Prügi ja jäätmed', /prügi|jäät|praht|konteiner|äravedu/i],
  ['Ohutus, liiklus ja kindlustus', /ohut|liikl|tähista|piirde|tööohutus|kindlustus|kahju|märk/i],
  ['Aruandlus, teavitamine ja koostöö', /päevik|akt\b|akti|arve|teavit|foto|aruan|koosolek|nõupidami|kooskõlast|kontakt|kättesaadav/i],
];

function classify(sents) {
  const r = { riskid: [], kvalifikatsioon: [], sagedus: [], tehnika: [], tahtajad: [], raha: [], kohustused: {} };
  for (const s of sents) {
    const t = s.t;
    if (RE.risk.test(t)) { r.riskid.push(s); continue; }
    if (RE.qual.test(t)) { r.kvalifikatsioon.push(s); continue; }
    if (RE.freq.test(t)) { r.sagedus.push(s); }
    if (RE.tech.test(t)) { r.tehnika.push(s); continue; }
    if (RE.freq.test(t)) continue;
    if (RE.money.test(t) && /kindlust|summa|maksumus|hind|tasu|käibemaks|eurot|€/i.test(t)) { r.raha.push(s); continue; }
    if (RE.date.test(t)) { r.tahtajad.push(s); continue; }
    if (RE.oblig.test(t)) {
      const top = (TOPICS.find(([, re]) => re.test(t)) || ['Muud kohustused'])[0];
      (r.kohustused[top] = r.kohustused[top] || []).push(s);
    }
  }
  return r;
}

// ---------- 3. mahud tabelitest ----------
const num = v => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : null; };
function volumes(docs) {
  const rows = [], klassid = [];
  for (const d of docs) {
    const lines = d.text.split('\n').filter(l => l.includes('|'));
    if (!lines.length) continue;
    const osa = (/\bOsa\s*\d+/i.exec(d.name) || /\bOsa\s*\d+[^|]{0,80}/i.exec(d.text) || [''])[0].trim();
    const cls = {};
    for (const l of lines) {
      const m = /hool\w*klass\w*\s+(IV|V|I{1,3})\b\s*\|\s*([\d\s.,]+)/i.exec(l) || /\b(IV|V|I{1,3})\s+hool\w*klass\w*\s*\|\s*([\d\s.,]+)/i.exec(l);
      if (m && num(m[2]) >= 10 && !cls[m[1].toUpperCase()]) cls[m[1].toUpperCase()] = num(m[2]);
      if (/(pindala|m2|m²|\bha\b|hool\w*klass|kogus|maht|\btk\b|\bjm\b|\bkm\b)/i.test(l) && /\d{2,}/.test(l) && rows.length < 60) rows.push({ t: l.split('|').map(norm).filter(x => x && !/^(0|x)$/i.test(x)).join(' | '), src: d.name });
    }
    if (Object.keys(cls).length) klassid.push({ osa: osa || d.name.replace(/\.[^.]+$/, ''), src: d.name, ...cls });
  }
  // sama osa mitu korda (aastate kaupa korduv tabel) → üks
  const uniq = []; for (const k of klassid) if (!uniq.some(u => u.osa === k.osa && u.II === k.II && u.III === k.III && u.IV === k.IV)) uniq.push(k);
  const seen = new Set();
  return { rows: rows.filter(r => !seen.has(r.t) && seen.add(r.t)), klassid: uniq };
}

// Hooaja pikkus („1. maist kuni 31. oktoobrini“) päevades
function seasonDays(text) {
  const m = new RegExp(`(\\d{1,2})\\.\\s*((?:${KUU_RE})\\w*)\\s+(?:kuni|–|-)\\s+(\\d{1,2})\\.\\s*((?:${KUU_RE})\\w*)`, 'i').exec(text);
  if (!m) return null;
  const a = new Date(2027, kuuIdx(m[2]), +m[1]), b = new Date(2027, kuuIdx(m[4]), +m[3]);
  const d = Math.round((b - a) / 864e5) + 1; return d > 0 && d < 366 ? d : null;
}
// Hooldusklassi sagedus lausetest → kordi hooajas
function classFreq(sents, days) {
  const f = {};
  for (const s of sents) {
    if (!s.cls || f[s.cls]) continue;
    const t = s.t; let n = null, how = '';
    let m;
    if ((m = /iga\s+(\d+)\s*[-–]\s*(\d+)\s*päeva/i.exec(t))) { const avg = (+m[1] + +m[2]) / 2; if (days) n = Math.round(days / avg); how = `iga ${m[1]}–${m[2]} päeva`; }
    else if ((m = /iga\s+(\d+)\s*päeva/i.exec(t))) { if (days) n = Math.round(days / +m[1]); how = `iga ${m[1]} päeva`; }
    else if (/kord\s+nädalas/i.test(t)) { if (days) n = Math.round(days / 7); how = '1× nädalas'; }
    else if (/(üks\s+)?kord\s+kuus/i.test(t)) { if (days) n = Math.round(days / 30.5); how = '1× kuus'; }
    else if ((m = /\b(kaks|kolm|neli|\d+)\s+korda\s+(hooajal|aastas|perioodil)/i.exec(t))) { n = { kaks: 2, kolm: 3, neli: 4 }[m[1].toLowerCase()] || +m[1]; how = `${n}× hooajal`; }
    if (how) f[s.cls] = { n, how, t: s.t };
  }
  return f;
}
// Niitmise maht ja tehnika hinnang (ainult kui on niitmine + pindalad hooldusklassiti)
const PROD = { II: 0.5, III: 0.7, IV: 1.0, I: 0.4, V: 1.0 }; // ha/h, linnaolud koos takistustega
function mowingEstimate(vol, freq, days) {
  if (!vol.klassid.length || !Object.keys(freq).length) return null;
  const weeks = (days || 184) / 7;
  return vol.klassid.map(k => {
    let m2 = 0, h = 0, peak = 0; const parts = [];
    for (const c of ['I', 'II', 'III', 'IV', 'V']) {
      if (!k[c]) continue; const fr = freq[c]; const n = fr && fr.n ? fr.n : null;
      if (n) { m2 += k[c] * n; const hh = k[c] / 1e4 * n / PROD[c] * (c === 'IV' || c === 'V' ? 1 : 1.4); h += hh; if (n >= 4) peak += hh / weeks; }
      parts.push(`${c}: ${Math.round(k[c]).toLocaleString('et-EE')} m²${n ? ' × ' + n : ''}`);
    }
    return { osa: k.osa, pindala: ['I', 'II', 'III', 'IV', 'V'].reduce((t, c) => t + (k[c] || 0), 0), m2, h: Math.round(h), niidukid: Math.max(1, Math.ceil(peak / 32)), parts };
  });
}

// ---------- 4. kokkuvõte ----------
function summarize({ info = {}, docs }) {
  const sents = sentencesOf(docs);
  const all = docs.map(d => d.text).join('\n');
  const c = classify(sents);
  const vol = volumes(docs);
  const days = seasonDays(all);
  const freq = classFreq(sents.filter(s => RE.freq.test(s.t)), days);
  const est = /niit|muru|haljasala/i.test(all) ? mowingEstimate(vol, freq, days) : null;
  const osad = [...new Set((all.match(/^\s*Osa\s+\d+\s*[-–:]?\s*[^\n|]{3,90}/gim) || []).map(norm))].slice(0, 12);
  const kus = [];
  if (c.kvalifikatsioon.some(s => /samamahuli/i.test(s.t)) && !c.kvalifikatsioon.some(s => /samamahuli/i.test(s.t) && RE.money.test(s.t)))
    kus.push('Referentsid peavad olema „samamahulised“, aga summat/mahtu pole kirjas. Küsi: kas hinnatakse pindala või lepingu maksumuse järgi ja mis on miinimum osa kohta?');
  if (!vol.rows.length) kus.push('Mahte (pindalad, kogused) dokumentidest ei leitud – kontrolli pakkumustabelit või joonised.');
  const durations = [...new Set((all.match(/\b\d+\s*(?:\(\w+\)\s*)?(?:kalendri)?kuu(?:d|de|)\b[^.\n]{0,40}/gi) || []).map(norm))];
  return { info, osad, docs: docs.map(d => ({ name: d.name, chars: d.text.length, note: d.note })), hooaegPaevi: days, ...c, mahud: vol, sagedusKlass: freq, hinnang: est, kusimused: kus, kestused: durations.slice(0, 8), lauseid: sents.length };
}

// ---------- 5. tehisaru (valikuline) ----------
const AI_SYSTEM = 'Oled Eesti riigihangete analüütik. Saad hanke dokumentide teksti. Vasta AINULT JSON-iga kujul {"kokkuvote":"3-5 lauset: mida tellitakse, maht, periood, hindamine","kohustused":["…"],"kvalifikatsioon":["…"],"tehnika":["vajalik masin/seade + põhjendus mahtude ja sageduse järgi"],"riskid":["…"],"kusimused":["hankijale esitatav täpsustav küsimus"]}. Kirjuta eesti keeles, lühidalt, ainult dokumentides olevate faktide põhjal; tehnika soovitus võib olla hinnang, märgi see sõnaga „hinnang“.';
async function aiSummary({ key, model, text }) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 180000);
  try {
    const r = await fetch(String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', {
      method: 'POST', signal: ctl.signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 6000, system: AI_SYSTEM, messages: [{ role: 'user', content: text.slice(0, 180000) }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
    const out = (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    const m = /\{[\s\S]*\}/.exec(out); if (!m) throw new Error('vastus ei olnud JSON');
    const d = JSON.parse(m[0]);
    const arr = v => (Array.isArray(v) ? v : []).map(x => String(x).slice(0, 600)).slice(0, 25);
    return { ok: true, kokkuvote: String(d.kokkuvote || '').slice(0, 2000), kohustused: arr(d.kohustused), kvalifikatsioon: arr(d.kvalifikatsioon), tehnika: arr(d.tehnika), riskid: arr(d.riskid), kusimused: arr(d.kusimused) };
  } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'aegus' : e.message }; } finally { clearTimeout(tm); }
}

// ---------- 6. PDF ----------
const ORANGE = '#f39200', INK = '#1d1d1b', MUT = '#6b6760', BG = '#fdf3e4';
function hangePdf(S, opt = {}) {
  const doc = new Pdf({ title: 'Hanke ülevaade ' + (S.info.viitenumber || S.info.nimi || '') });
  const L = 40, R = 555, Wd = R - L, BOTTOM = 790;
  let pg = doc.page(), y = 36, pageNo = 1;
  const foot = () => { pg.text(L, 815, `RPE Pakkumised · hanke ülevaade · koostatud ${new Date().toLocaleDateString('et-EE')} · kontrolli alati originaaldokumentidest`, { size: 7, color: MUT }); pg.text(R, 815, 'Lk ' + pageNo, { size: 7, color: MUT, align: 'right' }); };
  const need = h => { if (y + h > BOTTOM) { foot(); pg = doc.page(); pageNo++; y = 40; } };
  const h1 = t => { need(40); y += 8; pg.rect(L, y, Wd, 20, { fill: ORANGE }); pg.text(L + 8, y + 5, t, { size: 11, bold: true, color: '#ffffff' }); y += 28; };
  const h2 = t => { need(28); pg.text(L, y, t, { size: 9.5, bold: true, color: INK }); y += 14; };
  const para = (t, o = {}) => { const lines = wrap(t, o.size || 9, o.bold, o.width || Wd); for (const l of lines) { need(12); pg.text(o.x || L, y, l, { size: o.size || 9, bold: o.bold, color: o.color || INK }); y += (o.size || 9) * 1.3; } };
  const bullet = (t, src) => {
    const lines = wrap(t, 8.8, false, Wd - 14);
    need(lines.length * 11.4 + (src ? 10 : 2));
    pg.text(L + 2, y, '•', { size: 9, color: ORANGE, bold: true });
    lines.forEach((l, i) => pg.text(L + 12, y + i * 11.4, l, { size: 8.8, color: INK }));
    y += lines.length * 11.4;
    if (src) { pg.text(L + 12, y, src, { size: 6.8, color: MUT }); y += 9; }
    y += 2;
  };
  const list = (arr, max = 40) => { if (!arr.length) { para('– dokumentidest ei leitud –', { color: MUT, size: 8.5 }); return; } for (const s of arr.slice(0, max)) bullet(s.t || s, s.src ? 'Allikas: ' + s.src : ''); if (arr.length > max) para(`… ja veel ${arr.length - max}`, { color: MUT, size: 8 }); };
  const kv = rows => { for (const [k, v] of rows) { if (!v) continue; const lines = wrap(String(v), 9, false, Wd - 130); need(lines.length * 11.7 + 3); pg.text(L, y, k, { size: 9, bold: true, color: INK }); lines.forEach((l, i) => pg.text(L + 130, y + i * 11.7, l, { size: 9, color: INK })); y += lines.length * 11.7 + 3; } };

  const I = S.info || {};
  pg.text(L, y, 'HANKE ÜLEVAADE', { size: 9, bold: true, color: ORANGE }); y += 14;
  para(I.nimi || 'Nimetu hange', { size: 15, bold: true }); y += 2;
  if (I.hankija) para(I.hankija + (I.viitenumber ? ' · viitenumber ' + I.viitenumber : ''), { size: 10, color: MUT });
  y += 6;
  const tt = I.tahtaeg ? String(I.tahtaeg).replace('T', ' ').slice(0, 16) : '';
  kv([['Pakkumuse tähtaeg', tt], ['Eeldatav maksumus', I.maksumus ? Number(I.maksumus).toLocaleString('et-EE') + ' € (km-ta)' : ''], ['CPV', (I.cpv || []).join('; ')],
    ['Lepingu periood', [I.algus, I.lopp].filter(Boolean).join(' – ')], ['Hooaeg', S.hooaegPaevi ? S.hooaegPaevi + ' päeva' : ''], ['Link', I.link || '']]);
  if (I.kirjeldus) { y += 2; para(I.kirjeldus, { size: 8.8, color: INK }); }
  if (S.osad.length) { h2('Hanke osad'); for (const o of S.osad) bullet(o); }

  if (S.ai && S.ai.ok && S.ai.kokkuvote) {
    h1('Kokkuvõte (tehisaru)');
    const lines = wrap(S.ai.kokkuvote, 9, false, Wd - 20); need(lines.length * 12 + 16);
    pg.rect(L, y - 4, Wd, lines.length * 12 + 10, { fill: BG }); pg.rect(L, y - 4, 3, lines.length * 12 + 10, { fill: ORANGE });
    lines.forEach((l, i) => pg.text(L + 10, y + i * 12, l, { size: 9, color: INK })); y += lines.length * 12 + 12;
  }

  h1('Tähtajad ja ajad'); list(S.tahtajad, 25);
  if (S.kestused.length) { h2('Kestused tekstis'); para(S.kestused.join(' · '), { size: 8.5, color: MUT }); }
  h1('Kvalifikatsioon ja referentsid'); list(S.kvalifikatsioon, 25);
  if (S.ai && S.ai.ok && S.ai.kvalifikatsioon.length) { h2('Tehisaru kokkuvõte'); list(S.ai.kvalifikatsioon); }
  h1('Mahud');
  if (S.hinnang) {
    h2('Niitmise maht hooajas (pindala × niitmiskorrad) – hinnang');
    for (const e of S.hinnang) bullet(`${e.osa}: pind ${(e.pindala / 1e4).toFixed(1)} ha (${e.parts.join('; ')}) → niita hooajas ${Math.round(e.m2).toLocaleString('et-EE')} m², ~${e.h} töötundi, tipus ~${e.niidukid} niidukit`);
  }
  if (S.mahud.rows.length) { h2('Tabelitest'); list(S.mahud.rows, 30); } else if (!S.hinnang) para('– tabeleid mahtudega ei leitud –', { color: MUT, size: 8.5 });
  h1('Sagedused');
  const fk = Object.entries(S.sagedusKlass);
  if (fk.length) { h2('Hooldusklassid'); for (const [k, v] of fk) bullet(`${k} hooldusklass: ${v.how}${v.n ? ` → ~${v.n} korda hooajas` : ''}`, ''); }
  list(S.sagedus, 20);
  h1('Tehnika ja masinad');
  list(S.tehnika, 20);
  if (S.hinnang) bullet(`Hinnang tipphooajaks: ${S.hinnang.map(e => `${e.osa} – ${e.niidukid} niidukit`).join('; ')} (eeldus: II kl 0,5 ha/h, III kl 0,7 ha/h koos trimmerdamisega, 32 h nädalas niiduki kohta).`, 'RPE hinnang, mitte hankija nõue');
  if (S.ai && S.ai.ok && S.ai.tehnika.length) { h2('Tehisaru soovitus'); list(S.ai.tehnika); }
  h1('Kohustused');
  const tops = Object.keys(S.kohustused);
  if (!tops.length) para('– kohustusi ei leitud –', { color: MUT, size: 8.5 });
  for (const k of tops) { h2(k); list(S.kohustused[k], 25); }
  h1('Raha, maksed ja kindlustus'); list(S.raha, 20);
  h1('Riskid ja sanktsioonid'); list(S.riskid, 25);
  if (S.ai && S.ai.ok && S.ai.riskid.length) { h2('Tehisaru'); list(S.ai.riskid); }
  const q = S.kusimused.concat(S.ai && S.ai.ok ? S.ai.kusimused : []);
  if (q.length) { h1('Küsi hankijalt'); list(q); }
  h1('Loetud failid');
  for (const d of S.docs) bullet(`${d.name}${d.note ? ' – ' + d.note : ` (${Math.round(d.chars / 100) / 10} tuh märki)`}`);
  if (S.ai && !S.ai.ok) para('Tehisaru kokkuvõtet ei saanud: ' + S.ai.error, { size: 8, color: MUT });
  foot();
  return doc.toBuffer();
}

module.exports = { readDocs, summarize, hangePdf, aiSummary, espdText, sentencesOf, classify, volumes, seasonDays, classFreq };
