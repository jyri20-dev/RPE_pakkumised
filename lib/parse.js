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
const sentences = t => clean(t).split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/^[\s*•\-–a-z]\.?\s+(?=[A-ZÕÄÖÜ])/, '').replace(/\s+/g, ' ').trim()).filter(s => s.length > 25 && /[a-zõäöü]{3}/.test(s) && (s.match(/[A-ZÕÄÖÜ]/g) || []).length < s.length * 0.4 && !/^\d{4,6}\s+\S+\s+\S+$/.test(s));

function splitMessages(text) {
  const t = clean(text);
  const parts = t.split(/\n(?=\s*(?:From|Saatja|Kellelt|Von|От):)/i);
  return parts.map((p, i) => {
    const from = (/^\s*(?:From|Saatja|Kellelt|Von|От):\s*(.*)$/im.exec(p) || [])[1] || '';
    const subject = (/^\s*(?:Subject|Teema|Betreff|Тема):\s*(.*)$/im.exec(p) || [])[1] || '';
    const date = (/^\s*(?:Date|Sent|Saadetud|Kuupäev):\s*(.*)$/im.exec(p) || [])[1] || '';
    let body = p;
    const sm = /^\s*(?:Subject|Teema|Betreff|Тема):.*$/im.exec(p);
    if (sm) body = p.slice(sm.index + sm[0].length);
    const fromEmail = (/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(from) || [])[0] || '';
    return { i, from, fromEmail, fromName: from.replace(/<.*$/, '').replace(/["']/g, '').trim(), subject, date, body };
  });
}

function rhOf(s) {
  const m = /(?:\bRH|riigihan\w*|hange\w*|hanke\w*)\s*(?:nr\.?|number)?\s*(\d{6})\b/i.exec(s);
  return m ? m[1] : '';
}

function nameOf(s) {
  let best = '';
  for (const m of s.matchAll(/\b\d{6}\s+[„“"”'‘’]*\s*([^\n„“"”]{12,260}?)\s*[“”"„]/g)) {
    const v = m[1].replace(/\s+/g, ' ').trim();
    if (v.length > best.length) best = v;
  }
  return best;
}

function contactOf(body) {
  const m = /(?:Lugupidamisega|Parimate soovidega|Tervitustega|Heade soovidega|Best regards|Kind regards)[,.]?\s*\n+\s*([A-ZÕÄÖÜŠŽ][^\n@]{2,40})\n/.exec(body);
  return m ? m[1].trim() : '';
}

function analyse(text, opts = {}) {
  const own = (opts.ownDomain || 'rpe.ee').toLowerCase();
  const msgs = splitMessages(text);
  const isOwn = m => (m.fromEmail && m.fromEmail.toLowerCase().endsWith('@' + own)) || (!m.from && m.i === 0);
  const groups = new Map();
  const orphan = [];
  for (const m of msgs) {
    const rh = rhOf(m.subject) || rhOf(m.body);
    if (!rh) { orphan.push(m); continue; }
    if (!groups.has(rh)) groups.set(rh, []);
    groups.get(rh).push(m);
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
    if (!d.nm) { const s = (src[0] || {}).subject || ''; d.nm = s.replace(/^(re|fw|fwd|vs|vast):\s*/i, '').replace(/.*?\d{6}\s*/, '').replace(/[„“"”]/g, '').trim(); }
    let kl = (/([A-ZÕÄÖÜ][\w&.\- ]{1,40}?\s(?:OÜ|AS|MTÜ|SA))\s+(?:on\s+osalemas|osaleb|kuulutas|soovib)/.exec(all) || [])[1];
    if (!kl) kl = (/^\s*([A-ZÕÄÖÜ][\w&.\- ]{1,40}\s(?:OÜ|AS))\s*$/m.exec(src.map(m => m.body).join('\n')) || [])[1];
    if (!kl && src[0]) kl = src[0].fromName;
    d.kl = (kl || '').trim();
    d.ki = src.map(m => contactOf(m.body)).find(Boolean) || '';
    const emails = uniq([...all.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].map(m => m[0])).filter(e => !e.toLowerCase().endsWith('@' + own));
    const last = d.ki.split(/\s+/).pop().toLowerCase();
    d.email = (last && emails.find(e => e.toLowerCase().includes(last))) || (src[0] && src[0].fromEmail) || emails[0] || '';
    d.tl = ((/Tellija\s*:\s*([^\n]+)/i.exec(all) || [])[1] || '').trim();
    const dl = /(?:hiljemalt|tähtaeg(?:ega)?|kuni)\s+(\d{1,2})\.(\d{1,2})\.(\d{4})/i.exec(all) || /(\d{1,2})\.(\d{1,2})\.(20\d\d)/.exec(all);
    if (dl) d.dl = `${dl[3]}-${dl[2].padStart(2, '0')}-${dl[1].padStart(2, '0')}`;

    // Ehitusaeg: uusim kiri (teksti alguses) on kõige täpsem
    for (const m of src) {
      const mm = /(?:ehituse\s*aeg|ehitusaeg|ehitustöö[^.\n]{0,40}tähtaeg[^.\n]{0,15}|kestus|kestab)[^.\n\d]{0,25}(\d+(?:[.,]\d+)?)\s*kuu/i.exec(m.body);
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

module.exports = { analyse, analyseDoc, splitMessages, unwrap };
