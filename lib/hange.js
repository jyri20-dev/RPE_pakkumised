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

const { espdText } = require('./espd');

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
    let cls = '', sec = '', intro = '';
    for (const raw of d.text.split(/\n+/)) {
      let line = norm(raw); if (!line) continue;
      const nm = /^(\d{1,2}(?:\.\d{1,2}){1,3})\.?\s+(?=\S)/.exec(line); const nr = nm ? nm[1] : '';
      if (nm && line.length - nm[0].length > 20) line = line.slice(nm[0].length);
      const cm = /(?<![\p{L}\d])(IV|V|I{1,3})\s+[Hh]ooldus\p{L}*klass/u.exec(line) || /[Hh]ooldus\p{L}*klass\p{L}*\s+(IV|V|I{1,3})(?![\p{L}\d])/u.exec(line);
      // pealkiri (lühike rida suure tähega, lõpus pole kirjavahemärki) lõpetab hooldusklassi konteksti
      const heading = line.length < 70 && /^\p{Lu}/u.test(line) && !/[.,;:!?]$/.test(line) && !/\d{3,}/.test(line);
      if (cm) cls = cm[1]; else if (heading) cls = '';
      if (heading) sec = line;
      for (const s of line.split(/(?<=[.!?;])\s+(?=[A-ZÕÄÖÜŠŽ0-9„"(])/)) {
        const t = norm(s.replace(/^[•\-–·▪]\s*/, ''));
        if (/:$/.test(t)) { intro = t; if (!cm) continue; } // sissejuhatus („…tuleb tagada:“) → järgmiste ridade kontekst
        if (t.length < 25 || t.length > 700 || /\|.*\|.*\|/.test(t)) continue; // tabeliread
        const key = t.toLowerCase().replace(/[^a-zõäöüšž0-9]+/g, '');
        if (seen.has(key)) continue; seen.add(key);
        out.push({ t, src: d.name, nr, cls, sec, intro: heading ? '' : intro, prev: out.length && out[out.length - 1].src === d.name ? out[out.length - 1].t : '', i: out.length });
        if (heading) intro = '';
      }
    }
  }
  return out;
}

const RE = {
  risk: /leppetrahv|trahvi|garantii(aeg|periood)?\b|üles öelda|ülesütle|ennetähtaegselt|asendustäitmi|asendustäimi|vähendada[^.]{0,60}tasu|tasu[^.]{0,30}vähend|omal kulul|ei kuulu (üldjuhul )?muutmisele|indekseeri|ilma lepingu maksumust muutmata|eraldi tasu ei maksta|tasuta|hüvitab[^.]{0,40}(kahju|kulu)|hinnavahe|korduv(aks)? rikkumi/i,
  qual: /referents|kogemus|haridus|kutse(tunnistus|haridus|kvalifikats)|kvalifikats|\bCV\b|käive|samamahuli|sarnas\w*[^.]{0,30}(leping|tööde)|vastutav(a|at)? isik|spetsialist|pädevus|sertifikaat|atesteeri|majandustegevusteade|vastavasisulise kinnituse/i,
  freq: /iga\s+\d+\s*[-–]\s*\d+\s*(päeva|nädala|kuu)|iga\s+\d+\s*(päeva|nädala|kuu)|\b\d+\s*(korda|kord)\b|kord (kuus|nädalas|aastas|hooajal|päevas)|(üks|kaks|kolm|neli|viis) korda|vähemalt (üks|kaks|kolm) kord|igal hoolduskäigul|igapäevaselt|iga päev/i,
  tech: /masin|tehnika|niiduk|traktor|tõstuk|\btonni|sõiduk|kallur|haagis|mootorsaag|puhur|trimmer|survepesur|harjamasin|ekskavaator|laadur|seadme(te|d)? (kasutamine|peavad)|müra- ja heitgaas/i,
  date: /\b\d{1,2}\.\s?\d{1,2}\.\s?(19|20)?\d{2}\b|\b\d{1,2}\.\s+(jaanuar|veebruar|märts|aprill|mai|juun|juul|august|septemb|oktoob|novemb|detsemb)\w*|hiljemalt|\b\d+\s*(\(\w+\)\s*)?(tunni|kalendripäeva|tööpäeva|päeva|nädala|kuu)\s+(jooksul|ette|enne)|\(\d+\)\s*(tunni|kalendri?päeva|tööpäeva|päeva|nädala|kuu)\s+(jooksul|ette|enne)|tähtaeg/i,
  money: /\d[\d\s]*(?:[.,]\d+)?\s*(?:€|eur(?:o|ot|i)?\b)|\d+\s*(?:%|protsenti)/i,
  oblig: /(?<!\p{L})(peab|peavad|tuleb|tagada|kohustub|kohustatud|on keelatud|ei tohi|ei ole lubatud|on lubatud|tagama|teavitama|esitama|vastutab|osalema|andma|arvestama|teatama|sisaldub|kuulub|võimaldab|ei nähta ette|on õigus|tasub|esitab)(?!\p{L})/iu,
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
    if (RE.oblig.test(t) || (/\d/.test(t) && /\b(cm|m|tk|kell|kg|tonni|päeva|kuni)\b/.test(t) && /tehnili|tk\b/i.test(s.src))) {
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
    if ((m = /iga\s+(\d+)\s*[-–]\s*(\d+)\s*päeva/i.exec(t))) { const avg = Math.ceil((+m[1] + +m[2]) / 2); if (days) n = Math.round(days / avg); how = `iga ${m[1]}–${m[2]} päeva`; if (days) how += ` (${Math.round(days / +m[2])}–${Math.round(days / +m[1])} korda)`; }
    else if ((m = /iga\s+(\d+)\s*päeva/i.exec(t))) { if (days) n = Math.round(days / +m[1]); how = `iga ${m[1]} päeva`; }
    else if (/kord\s+nädalas/i.test(t)) { if (days) n = Math.round(days / 7); how = '1× nädalas'; }
    else if (/(üks\s+)?kord\s+kuus/i.test(t)) { if (days) n = Math.round(days / 30.5); how = '1× kuus'; }
    else if ((m = /\b(kaks|kolm|neli|\d+)\s+korda\s+(hooajal|aastas|perioodil)/i.exec(t))) { n = { kaks: 2, kolm: 3, neli: 4 }[m[1].toLowerCase()] || +m[1]; how = `${n}× hooajal`; }
    if (how) { const lim = /kõrgus[^.]{0,40}?kuni\s+(\d+)\s*cm/i.exec(t + ' ' + (s.prev || '')); f[s.cls] = { n, how, t: s.t, maxCm: lim ? +lim[1] : null }; }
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

const I_KIRJ = i => String((i && i.kirjeldus) || '');
// ---------- 3b. arvud tekstist ----------
const SONAD = { üks: 1, ühe: 1, kaks: 2, kahe: 2, kolm: 3, kolme: 3, neli: 4, nelja: 4, viis: 5, viie: 5, kuus: 6, kuue: 6, seitse: 7, seitsme: 7, kaheksa: 8, üheksa: 9, kümme: 10, kümne: 10 };
const arv = w => /^\d+$/.test(w) ? +w : SONAD[String(w).toLowerCase()] || null;
function facts(all) {
  const f = { prygikastid: {}, paviljonid: null, ohtlikudPuud: null, lehtedeLopp: '' };
  for (const m of all.matchAll(/Osa\s*(\d+)[^\n]{0,80}?[–-]\s*(\d+)\s*prügikasti/gi)) f.prygikastid['Osa ' + m[1]] = +m[2];
  const pv = /(?<!\p{L})(ühe|kahe|kolme|nelja|viie|kuue|seitsme|kaheksa|kümne)\s+[^.\n]{0,160}?paviljon/iu.exec(all) || /(\d+)\s*(?:tk\s+)?(?:\p{L}+\s+){0,3}\p{L}*paviljon/iu.exec(all); if (pv) f.paviljonid = arv(pv[1]);
  const po = /Osa\s*(\d+)[^.\n]{0,160}paviljon/i.exec(all); f.paviljonOsa = po ? 'Osa ' + po[1] : '';
  const lisa = /kuni\s+(kaks|kolm|\d+)\s*(?:\(\d+\)\s*)?prügikasti/i.exec(all); f.prygiLisa = lisa ? arv(lisa[1]) || +lisa[1] : null;
  const pu = /kuni\s+(\d+|ühe|kahe|kolme|nelja|viie|kuue|seitsme|kümne)\s+ohtliku\s+puu/i.exec(all); if (pu) f.ohtlikudPuud = arv(pu[1]);
  const le = /(lehtede|puulehtede)[^.\n]{0,80}?kuni\s+(\d{1,2}\.\s*\w+)/i.exec(all); if (le) f.lehtedeLopp = le[2];
  f.tostukEi = /tõstukiga\s+(töid\s+)?ei\s+(nähta|ole)/i.test(all) || /(ei nähta ette|ei ole ette nähtud)[^.]{0,40}tõstuk/i.test(all);
  const t = /(\d+(?:,\d+)?)\s*-?\s*tonni\w*\s+masin/i.exec(all); f.maxTonni = t ? t[1] : '';
  return f;
}
// E-kirjast küsimus (mida tellija/kolleeg soovib): laused „palun / soovin / too välja / vaja“
function requestOf(text) {
  const body = String(text || '').split(/\n(?:Parimate soovidega|Lugupidamisega|Tervitustega|Best regards|--)\b/i)[0];
  const lines = body.split('\n').map(norm).filter(l => l && !/^(saatja|saatmisaeg|adressaat|koopia|teema|from|sent|to|cc|subject|date)\s*:/i.test(l) && !/^https?:\/\//.test(l));
  return lines.filter(l => /\b(palun|soovin|soovime|too (mulle )?välja|vaja|tahan|ootan)\b/i.test(l)).join(' ').slice(0, 600);
}
function subjectOf(text) { const m = /^(?:Teema|Subject)\s*:\s*(.+)$/im.exec(String(text || '')); return m ? norm(m[1]).replace(/^(re|fw|fwd|vs)\s*:\s*/i, '').replace(/^Riigihanke nimetus\s*:\s*/i, '') : ''; }
// Kiri küsib hanke ülevaadet (mitte hinnapakkumist): registri link + „kohustused / masinad / mida pean teadma / ülevaade“
function overviewRequest(text) {
  const t = String(text || ''); const m = /https?:\/\/riigihanked\.riik\.ee\/[^\s<>)"\]]*procurement\/(\d{5,})[^\s<>)"\]]*/i.exec(t);
  if (!m) return null;
  const want = /kohustus|tähtsamad asjad|mida (ma )?pean teadma|masinaid|masinad|tehnikat vaja|ülevaade|too (mulle )?(kõik )?(välja|kokku)|tingimused välja|analüüsi (seda )?hanget/i.test(t);
  return want ? { link: m[0].replace(/[.,;]+$/, ''), id: m[1] } : null;
}
const pick = (sents, re) => (sents.find(s => re.test(s.t)) || {}).t || '';


// Üldised faktitüübid kõigile hangetele: hinda sisse kuuluv, suhtelised tähtajad, mahud jutust, mittesiduvad mahud
const NUMW = '(?:\\d+|ühe|kahe|kolme|nelja|viie|kuue|seitsme|kaheksa|üheksa|kümne|kahekümne)';
function extras(sents) {
  const out = { hindaSisse: [], tahtajadRel: [], mahudTekst: [], mittesiduv: [] };
  const seen = new Set(); const once = (k, t) => { const key = k + t.toLowerCase().slice(0, 80); if (seen.has(key)) return false; seen.add(key); return true; };
  for (const s of sents) {
    const t = s.t;
    if (/(sisse kuulub|kuulub[^.]{0,70}(maksumus|hind)|(arvesta\w*|sisalda\w*)[^.]{0,50}(maksumus|hind|pakkumus)\w*[^.]{0,20}(hulka|sisse)|hinna sisse|maksumuse sisse|maksumuse hulka|omal kulul|oma kulul|kannab (kõik|Pakkuja)|ei hüvita)/i.test(t) && once('h', t)) out.hindaSisse.push(s);
    const dur = new RegExp(`${NUMW}[\\s-]*(\\(\\d+\\)\\s*)?(tööpäeva|kalendripäeva|päeva|nädala|nädalat|kuu|kuud|kuuline|aasta)\\p{L}*`, 'iu');
    if (dur.test(t) && /(alates|jooksul|enne|ette|pärast|peale|hiljemalt|vähemalt|kuni|jooksul|kuuline|aastane)/i.test(t) && !/\d{1,2}\.\d{1,2}\.\d{4}\s*(kell|$)/.test(t.slice(0, 20)) && once('d', t)) out.tahtajadRel.push(s);
    if (/(umbes|ligikaudu|\bca\b\.?|kokku|ulatuses|mahus|hulgas)[^.]{0,50}\d[\d\s.,]*\s*(m²|m2|m³|m3|\bm\b|km|\btk\b|\bt\b|ha\b|liiklusmärki|posti|kasti|meetrit)/i.test(t) && once('m', t)) out.mahudTekst.push(s);
    if (/(mahud?|kogus\w*)[^.]{0,120}(abimaterjal|ei ole siduv|orienteeruv|informatiivne|täpsustatakse|kontrollima)|(kontrollima|veenduma)[^.]{0,60}(mahtu|mahud|koguseid)/i.test(t) && once('s', t)) out.mittesiduv.push(s);
  }
  return out;
}

// ---------- 4. kokkuvõte ----------
function summarize({ info = {}, docs, paring = '' }) {
  const sents = sentencesOf(docs);
  const all = docs.map(d => d.text).join('\n');
  const c = classify(sents);
  const X = extras(sents);
  const vol = volumes(docs);
  const days = seasonDays(all);
  const freq = classFreq(sents.filter(s => RE.freq.test(s.t)), days);
  const est = /niit|muru|haljasala/i.test(all) ? mowingEstimate(vol, freq, days) : null;
  const osadM = new Map(); for (const m of all.matchAll(/^\s*Osa\s+(\d+)\s*[-–:]?\s*([^\n|]{3,90})$/gim)) { if (/prügikast|\d{3,}|m2|m²/i.test(m[2])) continue; if (!osadM.has(m[1])) osadM.set(m[1], `Osa ${m[1]} ${norm(m[2]).replace(/^[-–:]\s*/, '')}`); }
  const osad = [...osadM.values()].slice(0, 12);
  const kus = [];
  if (c.kvalifikatsioon.some(s => /samamahuli/i.test(s.t)) && !c.kvalifikatsioon.some(s => /samamahuli/i.test(s.t) && RE.money.test(s.t)))
    kus.push('Referentsid peavad olema „samamahulised“, aga summat/mahtu pole kirjas. Küsi: kas hinnatakse pindala või lepingu maksumuse järgi ja mis on miinimum osa kohta?');
  if (!vol.rows.length) kus.push('Mahte (pindalad, kogused) dokumentidest ei leitud – kontrolli pakkumustabelit või joonised.');
  const durations = [...new Set((all.match(/\b\d+\s*(?:\(\w+\)\s*)?(?:kalendri)?kuu(?:d|de|)\b[^.\n]{0,40}/gi) || []).map(norm))];
  const fc = facts(all);
  const evalDoc = docs.find(d => /hindamis/i.test(d.name));
  const after = (re, n = 1) => { const i = sents.findIndex(x => re.test(x.t)); if (i < 0) return ''; return sents.slice(i, i + 1 + n).filter(x => x.src === sents[i].src).map(x => x.t).join(' '); };
  const kv = k => { const m = new RegExp('^\\s*' + k + '\\s*:\\s*(.+)$', 'im').exec(all); return m ? norm(m[1]) : ''; };
  const pausM = /(\d{1,2}\.\d{1,2}\.\d{2,4})\s*(?:[-–]|kuni)\s*(\d{1,2}\.\d{1,2}\.\d{2,4})[^.\n]{0,80}(puhkus|jõulu)|(puhkus|jõulu)[^.\n]{0,80}?(\d{1,2}\.\d{1,2}\.\d{2,4})\s*(?:[-–]|kuni)\s*(\d{1,2}\.\d{1,2}\.\d{2,4})/i.exec(all + '\n' + I_KIRJ(info));
  const pohi = {
    periood: pick(sents.filter(x => /20\d{2}/.test(x.t)), /teostamise periood|hooldusperiood|lepingu tähtaeg|periood on alates/i) || pick(sents, /(tööde teostamise|hooldus)periood|lepingu tähtaeg|tööde valmimise tähtaeg|hooaeg kestab|periood kestab/i),
    nihe: after(/(algust|lõppu)[^.]{0,40}(muuta|nihuta)|kuni \d+ kalendripäeva võrra/i),
    hind: after(/hind ei kuulu|ei kuulu (üldjuhul )?muutmisele|hind on lõplik|indekseeri|hinnaindeks/i),
    maksmine: sents.filter(x => /leping/i.test(x.src) && /(\bakt\w*\b[^.]{0,60}(esitab|hiljemalt|vaatab)|e-arve|tasub)/i.test(x.t)).map(x => x.t).slice(0, 4).join(' '),
    kohus: ((/(\p{Lu}\p{L}+) (Maa|Ringkonna|Haldus)kohtu?\p{L}*/u.exec(all) || []).slice(1, 3).join(' ').replace(/ (\S+)$/, ' $1kohus') || ''),
    hindamine: pick(sents, /vähim on parim|osakaal|madalaim(a)? hinna|maksumus kokku/i) || (evalDoc ? norm(evalDoc.text).slice(0, 400) : pick(sents, /hindamiskriteer/i)),
    paus: pausM ? (pausM[1] ? `${pausM[1]}–${pausM[2]}` : `${pausM[5]}–${pausM[6]}`) : '',
    menetlus: kv('Menetlus') || kv('Menetluse liik'), kontakt: kv('Kontaktisik'), avamine: (/avamine\s*(\d{1,2}[:.]\d{2})/i.exec(all) || [])[1] || '',
    osadeArv: (/pakkumusi võib esitada kõigile\s*(\d+)\s*osale|maksimaalne osade arv[^\d]{0,60}(\d+)/i.exec(all) || []).slice(1).find(Boolean) || '',
  };
  return { info, allText: all.slice(0, 400000), paring: requestOf(paring), teema: subjectOf(paring), osad, fakt: fc, pohi, docs: docs.map(d => ({ name: d.name, chars: d.text.length, note: d.note })), hooaegPaevi: days, ...c, hindaSisse: X.hindaSisse, tahtajadRel: X.tahtajadRel, mahudTekst: X.mahudTekst, mittesiduv: X.mittesiduv, mahud: vol, sagedusKlass: freq, hinnang: est, kusimused: kus, kestused: durations.slice(0, 8), lauseid: sents.length };
}

// ---------- 5. tehisaru (valikuline) ----------
const AI_SYSTEM = `Oled Eesti riigihangete analüütik ja koostad ettevõttele hanke ülevaate Exceli jaoks. Saad hanke dokumentide teksti, kolleegi küsimuse ja rakenduse arvutatud mahud.
Vasta AINULT ühe JSON-objektiga, eesti keeles, lühidalt ja konkreetselt, ainult dokumentides olevate faktide põhjal (hinnangud märgi sõnaga „hinnang“). Väljad:
{"kokkuvote":"3–5 lauset: mida tellitakse, maht, periood, hindamine",
 "pohiandmed":[["Hankija","…"],["Menetlus","…"],["Eeldatav maksumus","…"],["Pakkumuse tähtaeg","…"],["Küsimused","millal küsida, pausid"],["Hindamine","…"],["Lepingu periood","…"],["Hind","fikseeritud? indeks?"],["Maksmine","…"],["Kohtualluvus","…"]],
 "esitada":[["Dokument või nõue","mida täpselt esitada"]],
 "riskid":["⚠ … (viide punktile)"],
 "kohustused":[{"grupp":"teemade rühm (nt Niitmine, Prügi ja jäätmed, Puud ja lehed, Ohutus ja teavitamine, Järelevalve ja aruandlus)","teema":"lühike nimetus","noue":"nõue lühidalt numbritega","allikas":"TK 1.6 / L 7.13","tahendus":"mida see praktikas tähendab / mida kontrollida"}],
 "sagedus":[["II hooldusklass","nõue → sagedus → kordi hooajas"]],
 "tehnika_osad":[["Osa nimi (pindala)","masinad ja arv tipphooajaks"]],
 "tehnika":[["Masinarühm","milleks ja mis nõuded (nt max mass)"]],
 "referentsid":[["Mis on kirjas","…"],["Summa","kas euro summa on kirjas; kui ei, siis hinnang osade kaupa"],["Soovitus","küsimus hankijale"]],
 "kusimused":["küsimus hankijale"]}
Ära jäta välja tähtaegu, summasid, protsente, leppetrahve, kindlustussummasid ega masinate piiranguid.`;
async function aiSummary({ key, model, text, extra = '' }) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 240000);
  try {
    const r = await fetch(String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '') + '/v1/messages', {
      method: 'POST', signal: ctl.signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 16000, system: AI_SYSTEM, messages: [{ role: 'user', content: (extra ? extra + '\n\n' : '') + text.slice(0, 180000) }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
    const out = (j.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
    const m = /\{[\s\S]*\}/.exec(out); if (!m) throw new Error('vastus ei olnud JSON');
    const d = JSON.parse(m[0]);
    const str = (x, n = 800) => String(x ?? '').slice(0, n);
    const arr = v => (Array.isArray(v) ? v : []).map(x => str(x)).filter(Boolean).slice(0, 40);
    const pairs = v => (Array.isArray(v) ? v : []).filter(x => Array.isArray(x) && x.length >= 2).map(x => [str(x[0], 120), str(x[1], 1200)]).slice(0, 40);
    const koh = (Array.isArray(d.kohustused) ? d.kohustused : []).filter(x => x && x.noue).map(x => ({ grupp: str(x.grupp, 80) || 'Muu', teema: str(x.teema, 80), noue: str(x.noue, 1000), allikas: str(x.allikas, 60), tahendus: str(x.tahendus, 600) })).slice(0, 80);
    return { ok: true, kokkuvote: str(d.kokkuvote, 2000), pohiandmed: pairs(d.pohiandmed), esitada: pairs(d.esitada), riskid: arr(d.riskid), kohustused: koh, sagedus: pairs(d.sagedus), tehnika_osad: pairs(d.tehnika_osad),
      tehnikaR: pairs(d.tehnika), tehnika: pairs(d.tehnika).map(x => x[0] + ': ' + x[1]), referentsid: pairs(d.referentsid), kusimused: arr(d.kusimused), kvalifikatsioon: pairs(d.referentsid).map(x => x[0] + ': ' + x[1]) };
  } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'aegus' : e.message }; } finally { clearTimeout(tm); }
}
// Tehisarule kaasa: rakenduse arvutatud mahud, et masinate soovitus põhineks samadel numbritel
function aiExtra(S) {
  const l = [];
  if (S.paring) l.push('Kolleegi küsimus: ' + S.paring);
  if (S.mahud.klassid.length) l.push('Pindalad hooldusklassiti (pakkumustabelitest): ' + S.mahud.klassid.map(k => `${k.osa}: ` + ['I', 'II', 'III', 'IV', 'V'].filter(c => k[c]).map(c => `${c} ${k[c]} m²`).join(', ')).join('; '));
  if (S.hinnang) l.push('Rakenduse hinnang: ' + S.hinnang.map(e => `${e.osa} ~${e.h} h hooajas, ${e.niidukid} niidukit`).join('; '));
  return l.join('\n');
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

  const M = require('./hange-view').build(S);
  if (M.liik) para('Hanke liik: ' + M.liik, { size: 9, color: MUT });
  if (M.kokkuvote) {
    h1(M.ai ? 'Kokkuvõte (tehisaru)' : 'Kokkuvõte');
    const lines = wrap(M.kokkuvote, 9, false, Wd - 20); need(lines.length * 12 + 16);
    pg.rect(L, y - 4, Wd, lines.length * 12 + 10, { fill: BG }); pg.rect(L, y - 4, 3, lines.length * 12 + 10, { fill: ORANGE });
    lines.forEach((l, i) => pg.text(L + 10, y + i * 12, l, { size: 9, color: INK })); y += lines.length * 12 + 12;
  }
  for (const sec of M.sektsioonid) {
    h1(sec.t);
    if (sec.kv) for (const [k, v] of sec.kv) bullet(`${k}: ${v}`);
    if (sec.items) for (const it of sec.items) bullet(it.t);
    if (sec.groups) for (const g of sec.groups) { h2(g.g); for (const r of g.rows) bullet(`${r.teema ? r.teema + ': ' : ''}${r.noue}${r.tahendus ? ' → ' + r.tahendus : ''}`, [r.allikas ? 'Allikas: ' + r.allikas : '', r.kontroll ? '⚠ kontrolli originaalist' : ''].filter(Boolean).join(' · ')); }
  }
  h1('Loetud failid');
  for (const d of S.docs) bullet(`${d.name}${d.note ? ' – ' + d.note : ` (${Math.round(d.chars / 100) / 10} tuh märki)`}`);
  if (S.ai && !S.ai.ok) para('Tehisaru kokkuvõtet ei saanud: ' + S.ai.error, { size: 8, color: MUT });
  foot();
  return doc.toBuffer();
}

module.exports = { aiExtra, overviewRequest, requestOf, facts, readDocs, summarize, hangePdf, aiSummary, espdText, sentencesOf, classify, volumes, seasonDays, classFreq };
