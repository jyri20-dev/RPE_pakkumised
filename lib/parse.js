'use strict';
// Hinnapäringu e-kirja (Outlookist kopeeritud kirjavahetus) ja manuste lahtilugemine.
// Reeglipõhine: leiab hanke nr, objekti, kliendi, kontakti, tähtaja, ehitusaja,
// sulgemise kestuse, sobiva lahenduse ja olulised laused. Kõik tuleb kasutajal üle vaadata.

const KEY_RE = /liiklus|ümbersõit|ümbersuuna|sulge|foor|eesõigus|gabariit|ühistransport|buss|kooskõlast|ajutis|jalakäij|kergliiklu|ööpäev|öösi|reguleeri/i;
const NOISE_RE = /huvitatud|vormistamisel|hinnapakkumuse koostamisest|ekslikult|projektdokumentatsiooniga|soovime teie hinnapakkumust|tutvuda|kollasega/i;
const MONTHS = /(\d+(?:[.,]\d+)?)\s*(?:kuu|kuud|kuuks|kuu jooksul)/i;

function clean(t) {
  return String(t || '')
    .replace(/\r/g, '')
    .replace(/\[([^\]]*)\]\((?:mailto:|tel:)?[^)]*\)/g, '$1') // markdown-lingid → tekst
    .replace(/ /g, ' ');
}
const uniq = a => [...new Set(a)];
const EMAIL_RE = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g;
const Q_OPEN = '„“"”\'‘’«‹', Q_CLOSE = '“”"„\'’‘»›';
const ET_MONTHS = { jaan: 1, veebr: 2, märts: 3, mär: 3, apr: 4, mai: 5, juun: 6, juul: 7, aug: 8, sept: 9, sep: 9, okt: 10, nov: 11, dets: 12, dec: 12 };
const sentences = t => clean(t).split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/^[\s*•\-–a-z]\.?\s+(?=[A-ZÕÄÖÜ])/, '').replace(/\s+/g, ' ').trim()).filter(s => s.length > 25 && /[a-zõäöü]{3}/.test(s) && (s.match(/[A-ZÕÄÖÜ]/g) || []).length < s.length * 0.4 && !/^\d{4,6}\s+\S+\s+\S+$/.test(s));

function splitMessages(text) {
  const t = clean(text).slice(0, 300000);
  // Outlook: From:/Saatja:; Gmail/Thunderbird: "On … wrote:" / "… kirjutas:"; edastatud kiri
  const parts = t.split(/\n(?=\s*(?:From|Saatja|Kellelt|Von|От):)|\n(?=[^\n]{0,160}(?:wrote|kirjutas|schrieb):[ \t]*\n)|\n(?=-{2,}\s*(?:Original Message|Edastatud kiri|Forwarded message)\s*-{2,})/i)
    .map(p => p.replace(/^[ \t]*>[ \t]?/gm, ''));
  return parts.map((p, i) => {
    const from = (/^\s*(?:From|Saatja|Kellelt|Von|От):\s*(.*)$/im.exec(p) || [])[1] || '';
    const subject = (/^\s*(?:Subject|Teema|Betreff|Тема):\s*(.*)$/im.exec(p) || [])[1] || '';
    const date = (/^\s*(?:Date|Sent|Saadetud|Kuupäev):\s*(.*)$/im.exec(p) || [])[1] || '';
    let body = p;
    const sm = /^\s*(?:Subject|Teema|Betreff|Тема):.*$/im.exec(p);
    if (sm) body = p.slice(sm.index + sm[0].length);
    let fromLine = from;
    if (!fromLine) { const w = /^([^\n]{0,160})(?:wrote|kirjutas|schrieb):/im.exec(p); if (w) fromLine = w[1].replace(/^.*?(\d{1,2}:\d{2}|\d{4})[,\s]*/, ''); }
    const fromEmail = (new RegExp(EMAIL_RE.source).exec(fromLine) || [])[0] || '';
    return { i, from: fromLine, fromEmail, fromName: fromLine.replace(/<.*$/, '').replace(/["']/g, '').trim(), subject, date, body };
  });
}

const RH_RE = /(?:\bRHR?|riigihan\w*|hange\w*|hanke\w*|hankel)\s*(?:viite)?(?:nr\.?|number)?\s*:?\s*(\d{6})\b/gi;
function rhAll(s) { return uniq([...String(s).matchAll(RH_RE)].map(m => m[1])); }
function rhOf(s) { return rhAll(s)[0] || ''; }

function nameOf(s) {
  let best = '';
  const re = new RegExp(`\\b\\d{6}\\s+[${Q_OPEN}]*\\s*([^\\n${Q_OPEN}${Q_CLOSE}]{12,260}?)\\s*[${Q_CLOSE}]`, 'g');
  for (const m of s.matchAll(re)) {
    const v = m[1].replace(/\s+/g, ' ').trim();
    if (v.length > best.length) best = v;
  }
  return best;
}

function contactOf(body) {
  const m = /(?:Lugupidamisega|Parimate soovidega|Parimat|Tervitades|Tervitustega|Heade soovidega|Best regards|Kind regards|Regards)[,.!]?[ \t]*(?:\n+[> \t]*)?([A-ZÕÄÖÜŠŽ][^\n@,]{2,40})(?:\n|$)/.exec(body);
  if (!m) return '';
  const n = m[1].trim();
  return /^(OÜ|AS|Tel|Mob|E-post|www)\b/i.test(n) || /\d{3}/.test(n) ? '' : n;
}

// Pakkumise tähtaeg: "hiljemalt 16.12.2026", "tähtaeg: 16.12.26", "kuni 16. detsember 2026", "esitada 16.12"
function deadlineOf(all, now = new Date()) {
  const fix = (d, mo, y) => {
    d = +d; mo = +mo; if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return '';
    if (!y) { y = now.getFullYear(); if (new Date(y, mo - 1, d) < new Date(now.getFullYear(), now.getMonth(), now.getDate())) y++; }
    else if (String(y).length === 2) y = 2000 + +y;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const date = '(\\d{1,2})\\.\\s*(?:(\\d{1,2})\\.?(?:\\s*(\\d{4}|\\d{2})(?!\\d))?|([a-zõäöü]{3,})\\w*\\s*(\\d{4})?)';
  const re = new RegExp(`(?:hiljemalt|tähtaeg\\w*|esitada|saata|esitamise|kuni)\\b[^.\\n\\d]{0,30}?${date}`, 'gi');
  for (const m of all.matchAll(re)) {
    // "01.03.2027 kuni 31.07.2027" on vahemik, mitte tähtaeg
    const before = all.slice(Math.max(0, m.index - 14), m.index);
    if (/^kuni/i.test(m[0]) && /\d{1,2}\.\d{1,2}\.?\d{0,4}\s*$/.test(before)) continue;
    if (m[4]) { const k = Object.keys(ET_MONTHS).find(x => m[4].toLowerCase().startsWith(x)); if (k) { const v = fix(m[1], ET_MONTHS[k], m[5]); if (v) return v; } continue; }
    const v = fix(m[1], m[2], m[3]); if (v) return v;
  }
  // varuvariant: kuupäev samal real sõnaga "pakkum"
  const line = all.split('\n').find(l => /pakkum/i.test(l) && /\d{1,2}\.\d{1,2}\.\d{2,4}/.test(l));
  if (line) { const m = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})/.exec(line); return fix(m[1], m[2], m[3]); }
  return '';
}

// Kui ühes kirjas on mitu hanget, võta iga hanke kohta lõik selle numbrist järgmise numbrini
function sectionFor(body, rh, list) {
  const i = body.indexOf(rh); if (i < 0) return body;
  let end = body.length, start = Math.max(0, i - 80);
  for (const o of list) { if (o === rh) continue; const j = body.indexOf(o, i + 6); if (j > i && j < end) end = j; const k = body.lastIndexOf(o, i); if (k >= 0 && k + 6 > start) start = k + 6; }
  return body.slice(start, end) + '\n' + body.slice(end).split('\n').filter(l => /Tellija|hiljemalt|tähtaeg|Lugupidamisega|@/i.test(l)).join('\n');
}

function analyse(text, opts = {}) {
  const own = (opts.ownDomain || 'rpe.ee').toLowerCase();
  const msgs = splitMessages(text);
  const isOwn = m => (m.fromEmail && m.fromEmail.toLowerCase().endsWith('@' + own)) || (!m.from && m.i === 0);
  const groups = new Map();
  const orphan = [];
  for (const m of msgs) {
    const subj = rhAll(m.subject);
    const list = subj.length ? subj : rhAll(m.body);
    if (!list.length) { orphan.push(m); continue; }
    for (const rh of list) { if (!groups.has(rh)) groups.set(rh, []); groups.get(rh).push(list.length > 1 ? Object.assign({}, m, { body: sectionFor(m.body, rh, list) }) : m); }
  }
  // Kui hanke numbrit ei leitud, käsitle kogu teksti ühe päringuna
  if (groups.size === 0) groups.set('', msgs);
  else if (groups.size === 1) groups.get([...groups.keys()][0]).push(...orphan.filter(m => !isOwn(m)));

  const out = [];
  for (const [rh, list] of groups) {
    const client = list.filter(m => !isOwn(m));
    const src = client.length ? client : list;
    const all = src.map(m => m.subject + '\n' + m.body).join('\n');
    const found = [];
    const d = { rh, found, sentences: [], links: [] };

    d.nm = nameOf(src.map(m => m.body).join('\n')) || nameOf(src.map(m => m.subject).join('\n'));
    if (!d.nm) {
      const s = ((src[0] || {}).subject || '').replace(/^((re|fw|fwd|vs|vast|edasi)\s*:\s*)+/i, '');
      const v = (/\d{6}/.test(s) ? s.replace(/.*?\d{6}\s*/, '') : s).replace(new RegExp(`[${Q_OPEN}${Q_CLOSE}]`, 'g'), '').trim();
      d.nm = /^(hinnapäring|päring|pakkumine|hinnapakkumine)?$/i.test(v) ? '' : v;
    }
    let kl = (/([A-ZÕÄÖÜ][\w&.\- ]{1,40}?\s(?:OÜ|AS|MTÜ|SA))\s+(?:on\s+osalemas|osaleb|kuulutas|soovib)/.exec(all) || [])[1];
    if (!kl) kl = (/^\s*([A-ZÕÄÖÜ][\w&.\- ]{1,40}\s(?:OÜ|AS))\s*$/m.exec(src.map(m => m.body).join('\n')) || [])[1];
    if (!kl && src[0]) kl = src[0].fromName;
    d.kl = (kl || '').trim();
    d.ki = src.map(m => contactOf(m.body)).find(Boolean) || '';
    const emails = uniq([...all.matchAll(EMAIL_RE)].map(m => m[0])).filter(e => !e.toLowerCase().endsWith('@' + own));
    const last = d.ki.split(/\s+/).pop().toLowerCase();
    d.email = (last && emails.find(e => e.toLowerCase().includes(last))) || (src[0] && src[0].fromEmail) || emails[0] || '';
    d.tl = ((/Tellija\s*:\s*([^\n]+)/i.exec(all) || [])[1] || '').trim();
    d.dl = deadlineOf(all, opts.now) || undefined;

    // Ehitusaeg: uusim kiri (teksti alguses) on kõige täpsem
    for (const m of src) {
      const mm = /(?:ehituse\s*aeg|ehitusaeg|ehitustöö[^.\n]{0,40}tähtaeg[^.\n]{0,15}|ehitus\w*\s+(?:kestab|kestavad|kestus|võtab)?|kestus|kestab|kestavad)[^.\n\d]{0,25}(\d+(?:[.,]\d+)?)\s*kuu/i.exec(m.body);
      if (mm) { d.ku = parseFloat(mm[1].replace(',', '.')); break; }
    }
    const cl = /sulge\w*[^.\n]{0,80}?(?:maksimaalselt|kuni|max\.?)?\s*(\d+(?:[.,]\d+)?)\s*kuu/i.exec(all);
    if (cl) d.sulg = parseFloat(cl[1].replace(',', '.'));

    const low = all.toLowerCase();
    d.la = /foor/.test(low) ? 'Ajutised foorid' : /eesõigus/.test(low) ? 'Eesõigusmärgid' : /ümbersõit|ümbersuuna|sulge/.test(low) ? 'Sulgemine ja ümbersõit' : 'Töömaa tähistus';
    if (/foor/.test(low) && /eesõigus/.test(low)) found.push('Klient pakub välja nii foorid kui ka eesõigusmärgid – kaalu kahte varianti.');

    d.links = uniq([...all.matchAll(/https?:\/\/[^\s<>)\]]+/g)].map(m => m[0].replace(/[.,]$/, '')));
    d.sentences = uniq(src.flatMap(m => sentences(m.body)).filter(s => KEY_RE.test(s) && !NOISE_RE.test(s)));

    if (d.rh) found.push('Hanke nr ' + d.rh);
    for (const [k, l] of [['nm', 'objekt'], ['kl', 'klient'], ['ki', 'kontaktisik'], ['email', 'e-post'], ['tl', 'tellija'], ['dl', 'tähtaeg'], ['ku', 'ehitusaeg (kuud)'], ['sulg', 'sulgemise kestus (kuud)']]) {
      if (d[k] === undefined || d[k] === '') found.push('Ei leidnud: ' + l);
    }
    out.push(d);
  }
  return out;
}

// Manuse teksti (docx / kleebitud PDF-i tekst) analüüs
function unwrap(t) {
  return t.replace(/\f/g, '\n').replace(/([^\n.:;])\n(?=[a-zõäöüšž0-9(„“"–-])/g, '$1 ');
}
// Liikluskorralduse peatükk(id): pealkirjast kuni järgmise nummerdatud pealkirjani
function lkSections(t) {
  const lines = t.split('\n'); const out = []; let on = false;
  for (const l of lines) {
    const head = /^\s*\d+(\.\d+)*\.?\s+[A-ZÕÄÖÜ]/.test(l) && l.length < 120 && !/\.{5,}/.test(l);
    if (head) on = /liiklus|ümbersõit/i.test(l);
    if (on && !/^\s*(SP\d|Koostaja|Staadium|Projekti nr|\d{2}\.\d{4})/.test(l)) out.push(l);
  }
  return out.join('\n');
}

function analyseDoc(text) {
  const t = unwrap(clean(text));
  const r = { text: t.slice(0, 150000) };
  const cl = /sulge\w*[^.\n]{0,80}?(?:maksimaalselt|kuni|max\.?)?\s*(\d+(?:[.,]\d+)?)\s*kuu/i.exec(t);
  if (cl) r.sulg = parseFloat(cl[1].replace(',', '.'));
  const yms = /ümbersõidu\s+pikkus[^.\n\d]{0,20}(\d+(?:[.,]\d+)?)\s*km/i.exec(t);
  if (yms) r.ymbersoit_km = parseFloat(yms[1].replace(',', '.'));
  r.lk = lkSections(t).slice(0, 8000);
  r.sentences = uniq(sentences(r.lk + '\n' + t).filter(s => KEY_RE.test(s) && !NOISE_RE.test(s) && !/\.{5,}/.test(s) && !/Koostaja:|EVS|(\s-\s.*){2,}/.test(s))).slice(0, 25);
  const roads = [...t.matchAll(/tee\s*nr\.?\s*(\d{4,5})/gi)].map(m => m[1]);
  if (roads.length) r.teed = uniq(roads);
  r.jalakaijad = /jalakäij|kergliiklu/i.test(t);
  r.buss = /ühistransport|bussi|autobuss/i.test(t);
  const low = t.toLowerCase();
  r.la = /foor/.test(low) ? 'Ajutised foorid' : /eesõigus/.test(low) ? 'Eesõigusmärgid' : /ümbersõit|ümbersuuna|sulge/.test(low) ? 'Sulgemine ja ümbersõit' : '';
  r.rh = rhOf(t);
  const nm = /[„“"]\s*([^„“"”\n]{12,260}?)\s*[“”"]/.exec(t);
  r.nm = nm ? nm[1].replace(/\s+/g, ' ').trim() : '';
  return r;
}

module.exports = { analyse, analyseDoc, splitMessages, unwrap, deadlineOf, rhAll };
