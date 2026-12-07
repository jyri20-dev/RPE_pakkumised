'use strict';
// Hinnapäringu e-kirja (Outlookist/Gmailist kopeeritud kirjavahetus) ja manuste lahtilugemine.
// Reeglipõhine: leiab hanke nr, objekti, kliendi, kontakti (nimi, e-post, telefon), tellija, tähtaja,
// ehitusaja, sulgemise kestuse, lahenduse, tee nr ja km, jalakäijad, bussid, öö-/nädalavahetuse tööd jms.
// Kõik tuleb kasutajal üle vaadata.

const KEY_RE = /liiklus|ümbersõi|ümbersuuna|sulge|foor|eesõigus|gabariit|ühistransport|buss|kooskõlast|ajutis|jalakäij|kergliiklu|ööpäev|öösi|reguleeri|möödasõit|nädalavahetus/i;
const NOISE_RE = /huvitatud|vormistamisel|hinnapakkumuse koostamisest|ekslikult|projektdokumentatsiooniga|soovime teie hinnapakkumust|tutvuda|kollasega|konfidentsiaal|confidential/i;

// ---------- tähestik ja üldabi ----------
const UP = 'A-ZÕÄÖÜŠŽ', LO = 'a-zõäöüšž', L = UP + LO;
const uniq = a => [...new Set(a)];
const EMAIL_RE = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g;
const Q_OPEN = '„“"”\'‘’«‹', Q_CLOSE = '“”"\'’‘»›';
const r1 = x => Math.round(x * 10) / 10;
const num = s => parseFloat(String(s).replace(',', '.'));
const titleCase = s => /[a-zõäöü]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s-])([a-zõäöüšž])/g, (m, a, b) => a + b.toUpperCase());

// Quoted-printable ja MIME päise kodeeritud sõnad (=?utf-8?Q?...?=)
function decodeWords(s) {
  return s.replace(/=\?([\w-]+)\?([QB])\?([^?]*)\?=(\s+(?==\?))?/gi, (m, cs, enc, data) => {
    try {
      const buf = enc.toUpperCase() === 'B' ? Buffer.from(data, 'base64') : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
      return buf.toString(/utf-?8/i.test(cs) ? 'utf8' : 'latin1');
    } catch (e) { return m; }
  });
}
function decodeQP(t) {
  const qp = /Content-Transfer-Encoding:\s*quoted-printable/i.test(t) || (t.match(/=[C-F][0-9A-F]=[89AB][0-9A-F]/g) || []).length >= 3;
  if (!qp) return t;
  return t.replace(/=\r?\n/g, '').replace(/(?:=[0-9A-F]{2})+/g, m => { try { return Buffer.from(m.replace(/=/g, ''), 'hex').toString('utf8'); } catch (e) { return m; } });
}
function clean(t) {
  t = String(t || '').replace(/\r/g, '');
  t = decodeWords(decodeQP(t));
  return t
    .replace(/\[([^\]]*)\]\((?:mailto:|tel:)?[^)]*\)/g, '$1') // markdown-lingid → tekst
    .replace(/<mailto:[^>]*>/gi, '').replace(/\[cid:[^\]]*\]/gi, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[\u200b-\u200d\ufeff]/g, '');
}
const sentences = t => clean(t).split(/(?<=[.!?])\s+|\n+/).map(s => s.replace(/^[\s*•\-–a-z]\.?\s+(?=[A-ZÕÄÖÜ])/, '').replace(/\s+/g, ' ').trim()).filter(s => s.length > 25 && /[a-zõäöü]{3}/.test(s) && (s.match(/[A-ZÕÄÖÜ]/g) || []).length < s.length * 0.4 && !/^\d{4,6}\s+\S+\s+\S+$/.test(s));
// Lause osad (eitus kehtib ainult oma osalauses: „öötöid ei tehta, foorid on vajalikud“)
const clauses = t => t.split(/(?<=[.!?])\s+|\n+/).flatMap(s => s.split(/[,;]|\s(?:aga|kuid|samas|however|but)\s/i)).map(s => s.trim()).filter(Boolean);
const NEG_RE = /(?:^|[^a-zõäöü])(?:ei|pole|ega|mitte|ilma|keelatud|not|no|without|none)(?![a-zõäöü])/i;
const has = (t, re) => clauses(t).some(c => re.test(c) && !NEG_RE.test(c));

// ---------- kuupäevad ----------
const MON = { jaan: 1, jan: 1, veebr: 2, veeb: 2, feb: 2, märts: 3, mär: 3, mar: 3, apr: 4, mai: 5, may: 5, juun: 6, jun: 6, juul: 7, jul: 7, aug: 8, sept: 9, sep: 9, okt: 10, oct: 10, nov: 11, dets: 12, dec: 12 };
const MON_KEYS = Object.keys(MON).sort((a, b) => b.length - a.length);
const MON_NOM = ['', 'jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const MONTH = '(?:jaan(?:uar[a-zõäöü]*)?|veebr(?:uar[a-zõäöü]*)?|märts[a-zõäöü]*|aprill[a-zõäöü]*|apr|mai[sl]?|juuni[a-zõäöü]*|juun|juuli[a-zõäöü]*|juul|august[a-zõäöü]*|aug|septemb[a-zõäöü]*|sept?|oktoob[a-zõäöü]*|okt|novemb[a-zõäöü]*|nov|detsemb[a-zõäöü]*|dets|january|february|feb|march|mar|april|may|june|july|october|oct|december|dec|jan|jun|jul)\\.?(?![a-zõäöü])';
const monthNum = w => { w = String(w).toLowerCase(); const k = MON_KEYS.find(x => w.startsWith(x)); return k ? MON[k] : 0; };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const dayOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

// Kõik kuupäevad tekstis koos asukohaga. Aastata kuupäev → järgmine selline kuupäev alates ref-ist.
function findDates(s, ref) {
  const out = [];
  const add = (i, len, y, m, d, hasYear) => {
    m = +m; d = +d; if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return;
    if (!y) { y = ref.getFullYear(); if (new Date(y, m - 1, d) < dayOf(ref)) y++; } else if (String(y).length === 2) y = 2000 + +y;
    if (out.some(o => i < o.end && i + len > o.i)) return;
    out.push({ i, end: i + len, y: +y, m, d, iso: iso(y, m, d), hasYear });
  };
  for (const x of s.matchAll(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/g)) add(x.index, x[0].length, x[1], x[2], x[3], true);
  for (const x of s.matchAll(/(?<![\d.,+])(\d{1,2})\.\s?(\d{1,2})(?:\.\s?(20\d\d|\d\d)(?!\d)|\.(?!\d)|(?![\d.]|,\d))/g)) {
    if (!x[3] && !/\.$/.test(x[0]) && /^\s*(?:m|km|cm|mm|t|%|kN)\b/.test(s.slice(x.index + x[0].length, x.index + x[0].length + 4))) continue;
    add(x.index, x[0].length, x[3], x[2], x[1], !!x[3]);
  }
  for (const x of s.matchAll(new RegExp(`(?<![\\d.,])(\\d{1,2})\\.?\\s*(${MONTH})(?:\\s*,?\\s*(20\\d\\d))?`, 'gi'))) add(x.index, x[0].length, x[3], monthNum(x[2]), x[1], !!x[3]);
  for (const x of s.matchAll(new RegExp(`(${MONTH})\\s+(\\d{1,2}),?\\s+(20\\d\\d)`, 'gi'))) add(x.index, x[0].length, x[3], monthNum(x[1]), x[2], true);
  return out.sort((a, b) => a.i - b.i);
}
// E-kirja päise kuupäev ("Monday, December 7, 2026 9:42 AM", "K, 3. dets 2026 kell 10:15", "Mon, 7 Dec 2026 07:58")
function parseLooseDate(s) {
  if (!s) return null;
  const d = findDates(String(s), new Date(2000, 0, 1)).find(x => x.hasYear);
  return d ? new Date(d.y, d.m - 1, d.d) : null;
}

// ---------- kestused ----------
const UNIT = '(kuu[a-zõäöü]*|month[a-z]*|nädal[a-zõäöü]*|week[a-z]*|tööpäev[a-zõäöü]*|päev[a-zõäöü]*|day[a-z]*)';
function toMonths(n, unit) {
  n = num(n); unit = unit.toLowerCase();
  if (/^(kuu|month)/.test(unit)) return n;
  if (/^(nädal|week)/.test(unit)) return Math.max(0.1, r1(n * 7 / 30.44));
  if (/^tööpäev/.test(unit)) return Math.max(0.1, r1(n * 1.4 / 30.44));
  return Math.max(0.1, r1(n / 30.44));
}
const abbr = t => t.replace(/\b(approx|appr|ca|u|umbes|ligikaudu|nt|vt|max|min)\./gi, '$1');
const sentenceEnd = (t, i) => { const m = /[.!?](?=\s|$)|\n/.exec(t.slice(i)); return m ? t[i + m.index] : ''; };

// Ehitustööde kestus kuudes
function kestusOf(body, ref) {
  const t = abbr(body);
  for (const m of t.matchAll(/(?:ehitus[a-zõäöü]*|t(?:ö|o)ö[a-zõäöü]*|construction|kestus|kestvus|kestab|kestavad|duration)/gi)) {
    const win = t.slice(m.index, m.index + m[0].length + 55);
    const d = new RegExp(`^([^.?!\\n]*?)(\\d+(?:[.,]\\d+)?)[ \\t]*${UNIT}`, 'i').exec(win);
    if (!d) continue;
    const head = d[1];
    if (!/aeg|kestus|kestvus|kestab|kestavad|periood|period|duration|tähtaeg|kokku/i.test(head) && !/^ehitus[ \t]*$/i.test(head)) continue;
    const before = t.slice(Math.max(0, m.index - 50), m.index).split(/[.!?\n]/).pop();
    if (/etapp|etapi|sulge|suletud|suletakse|ümbersõi|closure|closed/i.test(head + ' ' + before)) continue;
    if (sentenceEnd(t, m.index + d[0].length) === '?') continue;
    return toMonths(d[2], d[3]);
  }
  // "umbes nädal", "paar nädalat", "kaks kuud"
  const w = new RegExp(`(?:kestab|kestavad|kestus|aeg|periood)[^.?!\\n]{0,20}?\\b(?:(umbes|ca|u|ligikaudu|üks|ühe)|(paar|kaks|kahe|kolm|kolme|neli|nelja|viis|viie|kuus|kuue))[ \\t]+${UNIT}`, 'i').exec(t);
  if (w) return toMonths(w[1] ? 1 : { paar: 2, kaks: 2, kahe: 2, kolm: 3, kolme: 3, neli: 4, nelja: 4, viis: 5, viie: 5, kuus: 6, kuue: 6 }[w[2].toLowerCase()], w[3]);
  // Kuude vahemik: "Tööde periood: veebruar–aprill 2027"
  const mr = new RegExp(`(?:periood|period|toimuvad|tööd|ehitus)[^.?!\\n]{0,30}?(${MONTH})[ \\t]*(?:[-–—]|kuni)[ \\t]*(${MONTH})`, 'i').exec(t);
  if (mr) { const a = monthNum(mr[1]), b = monthNum(mr[2]); if (a && b) return ((b - a + 12) % 12) + 1; }
  // Vahemik: "01.03.2027 kuni 31.07.2027", "ajavahemikul 01.04.2027–31.08.2027"
  const ds = findDates(t, ref || new Date());
  for (let i = 0; i + 1 < ds.length; i++) {
    const a = ds[i], b = ds[i + 1], mid = t.slice(a.end, b.i);
    if (!/^\s*(?:[-–—]|kuni|to|until)\s*$/i.test(mid) || !a.hasYear && !b.hasYear) continue;
    const ctx = t.slice(Math.max(0, a.i - 60), a.i);
    if (/pakkum|hiljemalt|tähtaeg/i.test(ctx.split(/[.!?\n]/).pop())) continue;
    const days = (new Date(b.y, b.m - 1, b.d) - new Date(a.y, a.m - 1, a.d)) / 864e5;
    if (days > 0 && days < 1500) { const mo = r1(days / 30.44); return Math.abs(mo - Math.round(mo)) <= 0.1 ? Math.round(mo) : mo; }
  }
  return undefined;
}
// Liikluse sulgemise kestus kuudes (mitte sõiduraja sulgemine, mitte etapiviisiline)
function sulgOf(body) {
  const t = abbr(body);
  for (const m of t.matchAll(/(?:sulge[a-zõäöü]*|suletud|suletakse|closed|closure)/gi)) {
    const win = t.slice(m.index, m.index + 90);
    const d = new RegExp(`^([^.?!\\n]*?)(\\d+(?:[.,]\\d+)?)[ \\t]*${UNIT}`, 'i').exec(win);
    if (!d) continue;
    const before = t.slice(Math.max(0, m.index - 60), m.index).split(/[.!?\n]/).pop();
    if (/sõidura|\brada\b|lane|etapp|etapi|peatus|kõnnitee/i.test(d[1] + ' ' + before)) continue;
    if (sentenceEnd(t, m.index + d[0].length) === '?') continue;
    return toMonths(d[2], d[3]);
  }
  return undefined;
}
// Tööde algus: "01.03.2027", "mai 2027"
function algusOf(body, ref) {
  const t = abbr(body);
  for (const s of t.split(/(?<=[.!?])\s+(?=[^a-zõäöü])|\n+/)) {
    if (/hiljemalt|tähtaeg|esitada|saata|pakkum|deadline|quotation|lõpp|valmi/i.test(s) && !/algus|alga/i.test(s)) continue;
    if (!/algus|alga|alates|starting|start|toimuvad|ajavahemik|periood|period|kestavad|kestab|kestus|ehitusaeg|ehitustööd/i.test(s)) continue;
    const d = findDates(s, ref || new Date()).find(x => x.hasYear);
    const mm = new RegExp(`(?:(20\\d\\d)\\.?\\s*a(?:asta|\\.)?\\s+(${MONTH})|(${MONTH})\\s*[-–]?\\s*(?:[a-zõäöü]+\\s+)?(20\\d\\d)?)`, 'i').exec(s);
    const dPos = d ? d.i : Infinity, mPos = mm ? mm.index : Infinity;
    if (d && dPos <= mPos) return `${String(d.d).padStart(2, '0')}.${String(d.m).padStart(2, '0')}.${d.y}`;
    if (mm) {
      const mo = monthNum(mm[2] || mm[3]); if (!mo) continue;
      let y = +(mm[1] || (/(20\d\d)/.exec(s.slice(mm.index)) || [])[1] || 0);
      if (!y) { const r = ref || new Date(); y = r.getFullYear() + (mo <= r.getMonth() + 1 ? 1 : 0); }
      return `${MON_NOM[mo]} ${y}`;
    }
  }
  return undefined;
}

// ---------- pakkumise tähtaeg ----------
const DL_KW = /hiljemalt|enne|tähtaeg|tähtaja|esitada|esitage|esitamise|saata|saatke|oodatakse|ootame|kuni|deadline|due|palume|palun|sooviksime|soovime|by/i;
const DL_NEG = /ehitus|algus|alga|lõpp|valmi|kestab|kestavad|toimuv|ajavahemik|periood|kehtiv|leping|starting|construction|alates|period/i;
function deadlineCands(text, ref) {
  const ds = findDates(text, ref);
  const out = [];
  ds.forEach((d, k) => {
    const from = Math.max(0, d.i - 100, k ? ds[k - 1].end : 0);
    const ctx = text.slice(from, d.i).split(/\n/).pop().split(/[.!?](?=\s+[A-ZÕÄÖÜ])/).pop();
    if (!DL_KW.test(ctx) || DL_NEG.test(ctx.split(/[,;]/).pop())) return;
    if (/^\s*kuni\b/i.test(ctx) && k && text.slice(ds[k - 1].end, d.i).trim().length < 8) return; // vahemik
    let score = 1;
    if (/pakkum|offer|quotation|hinnapakkum/i.test(ctx)) score += 2;
    if (/meile|teie|hiljemalt|sooviksime|ootame|palume/i.test(ctx)) score += 1;
    if (/hanke pakkumuste|hankija|riigihanke(?: pakkumuste)? tähtaeg|pakkumuste esitamise tähtaeg/i.test(ctx)) score -= 3;
    const tm = /^[^\n\d]{0,12}?(\d{1,2})[:.](\d{2})(?!\d)/.exec(text.slice(d.end, d.end + 25));
    const kell = tm && +tm[1] <= 23 ? `${tm[1].padStart(2, '0')}:${tm[2]}` : undefined;
    out.push({ iso: d.iso, kell, score, i: d.i });
  });
  // suhteline tähtaeg: "nädala jooksul", "3 tööpäeva jooksul", "reedeks"
  if (!out.length) {
    const plus = n => { const x = dayOf(ref); x.setDate(x.getDate() + n); return iso(x.getFullYear(), x.getMonth() + 1, x.getDate()); };
    let m;
    if ((m = /(pakkum|saata|esitada)[^.\n]{0,60}?(?:(\d+)\s*(tööpäeva|päeva)|nädala)\s+jooksul/i.exec(text))) out.push({ iso: plus(m[2] ? (/töö/.test(m[3]) ? Math.ceil(+m[2] * 1.4) : +m[2]) : 7), score: 0, i: m.index, rel: true });
    else if ((m = /(pakkum|saata|esitada)[^.\n]{0,60}?\b(esmaspäev|teisipäev|kolmapäev|neljapäev|reede)a?ks\b/i.exec(text))) {
      const wd = { esmaspäev: 1, teisipäev: 2, kolmapäev: 3, neljapäev: 4, reede: 5 }[m[2].toLowerCase()];
      out.push({ iso: plus((wd - ref.getDay() + 7) % 7 || 7), score: 0, i: m.index, rel: true });
    }
  }
  return out;
}
const bestCand = c => c.reduce((b, x) => (!b || x.score > b.score ? x : b), null);
// Ühilduvus: tähtaeg tekstist
function deadlineOf(all, now = new Date()) {
  const b = bestCand(deadlineCands(clean(all), now).filter(c => c.score > 0));
  return b ? b.iso : '';
}

// ---------- e-kirjade eraldamine ----------
const HDR_KEYS = { from: /^(from|saatja|kellelt|von|от)$/i, subject: /^(subject|teema|betreff|тема)$/i, date: /^(date|sent|saadetud|kuupäev|gesendet|datum|отправлено)$/i, to: /^(to|adressaat|kellele|saaja|an|кому)$/i, cc: /^(cc|bcc|koopia|pimekoopia)$/i };
const HDR_RE = /^\s*(From|Sent|To|Cc|Bcc|Subject|Date|Reply-To|Importance|Saatja|Saadetud|Adressaat|Koopia|Pimekoopia|Teema|Kuupäev|Kellelt|Kellele|Saaja|Tähtsus|Von|Gesendet|An|Betreff|Datum|От|Отправлено|Кому|Тема|Content-Type|Content-Transfer-Encoding|MIME-Version|Message-ID)\s*:[ \t]?(.*)$/i;
const SEP_RE = /^\s*(?:-{2,}\s*(?:Original Message|Algne kiri|Algsõnum|Forwarded message|Edastatud kiri|Edasisaadetud kiri|Edastatud sõnum|Weitergeleitete Nachricht|Ursprüngliche Nachricht)\s*-{2,}|Begin forwarded message:|_{10,})\s*$/i;
const WROTE_RE = /^(.{0,220}?)\s(?:wrote|kirjutas|schrieb|написал\w*)\s*:\s*$/i;

function splitMessages(text) {
  const lines = clean(text).slice(0, 300000).replace(/^[ \t]*(?:>[ \t]?)+/gm, '').split('\n');
  const parts = []; let cur = { hdr: {}, lines: [] };
  const push = () => { if (cur.lines.some(l => l.trim()) || cur.hdr.from) parts.push(cur); cur = { hdr: {}, lines: [] }; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (SEP_RE.test(l)) { push(); continue; }
    const w = l.length < 260 && WROTE_RE.exec(l);
    if (w) { push(); cur.hdr.from = w[1].replace(/^.*?(\d{1,2}:\d{2}(?:\s*[AP]M)?|\b20\d\d)[,\s]*/i, ''); cur.hdr.date = w[1]; continue; }
    if (HDR_RE.test(l) && (i === 0 || !HDR_RE.test(lines[i - 1]))) {
      let j = i; const blk = [];
      while (j < lines.length && (HDR_RE.test(lines[j]) || (j > i && /^[ \t]+\S/.test(lines[j]) && blk.length))) {
        const m = HDR_RE.exec(lines[j]); if (m) blk.push([m[1], m[2]]); else blk[blk.length - 1][1] += ' ' + lines[j].trim();
        j++;
      }
      const keys = blk.map(b => b[0]);
      const isHdr = keys.some(k => HDR_KEYS.from.test(k)) || (keys.some(k => HDR_KEYS.subject.test(k)) && keys.length >= 2);
      if (isHdr) {
        if (cur.lines.some(x => x.trim()) || Object.keys(cur.hdr).length) push();
        for (const [k, v] of blk) for (const [name, re] of Object.entries(HDR_KEYS)) if (re.test(k) && cur.hdr[name] === undefined) cur.hdr[name] = v.trim();
        i = j - 1; continue;
      }
    }
    cur.lines.push(l);
  }
  push();
  return parts.map((p, i) => {
    const fromLine = p.hdr.from || '';
    const fromEmail = (new RegExp(EMAIL_RE.source).exec(fromLine) || [])[0] || '';
    return { i, from: fromLine, fromEmail, fromName: fromLine.replace(/<.*$/, '').replace(/\S+@\S+/, '').replace(/["'“”]/g, '').trim(), subject: p.hdr.subject || '', date: p.hdr.date || '', dateObj: parseLooseDate(p.hdr.date), to: p.hdr.to || '', body: p.lines.join('\n') };
  });
}

// ---------- organisatsioonid ja isikud ----------
const W = `[${UP}0-9][${L}0-9&.'’-]{0,40}`; // piiratud pikkus: väldib aeglust pikkadel sõnadel
const CO = `(?:${W}[ \\t]+){0,4}?${W}[ \\t]+(?:OÜ|AS|MTÜ|SA|UÜ|TÜ)(?![${L}0-9])|\\b(?:AS|OÜ)[ \\t]+${W}(?:[ \\t]+${W}){0,3}`;
const PUB = `(?:[${UP}][${L}]{0,30}-?[ \\t]+(?:ja[ \\t]+)?){0,3}[${UP}]?[${L}]{0,30}(?:amet|valitsus|Amet|Valitsus)(?![${L}])`;
const PUB_GEN = `(?:[${UP}][${L}]{0,30}-?[ \\t]+(?:ja[ \\t]+)?){0,3}[${UP}]?[${L}]{0,30}(?:ameti|valitsuse)(?![${L}])`;
const ORG_RE = new RegExp(`(?:${CO}|${PUB})`);
const STOP_LEAD = /^(?:(?:Tere|Palun|Lugupidamisega|Hea|Head|Seoses|Meie|Teie|Ka|Ja|Kui|Nimetatud|Tellija|Hankija|The|For|Hello|Hi|Dear|Lisaks|Samuti|Vastuseks|Täpsustuseks|NB)[ \t]+)+/;
const TITLES = /eelarvestaja|projektijuht|hankejuht|juhataja|spetsialist|insener|direktor|\bjuht\b|manager|estimator|engineer|director|assistent|koordinaator|tegevjuht|objektijuht|ehitusjuht|meister|esindaja|tootejuht|müügi|project|procurement|hanked|^info$/i;
const GENERIC_BOX = /^(hanked|hange|info|procurement|tender|tenders|pakkumised|offers|noreply|no-reply|office|kontor|post|mail|admin)$/i;
const KNOWN = { 'inf.ee': 'INF Infra OÜ', 'merko.ee': 'Merko Ehitus Eesti AS', 'nordecon.ee': 'Nordecon AS', 'grk.ee': 'GRK Eesti AS', 'verston.ee': 'Verston Ehitus OÜ', 'trev2.ee': 'TREV-2 Grupp AS', 'tallinnateed.ee': 'Tallinna Teede AS', 'kmg.ee': 'KMG Inseneriehituse AS', 'yit.ee': 'YIT Eesti AS', 'fundehitus.ee': 'Fund Ehitus OÜ', 'transpordiamet.ee': 'Transpordiamet' };

const cleanOrg = s => titleCase(String(s || '').replace(STOP_LEAD, '').replace(/\s+/g, ' ').trim());
const isPerson = s => {
  s = String(s || '').trim();
  return new RegExp(`^[${UP}][${LO}'’-]+(?:[ \\t]+[${UP}][${LO}'’-]+){0,2}$`).test(s) && !TITLES.test(s) && !ORG_RE.test(s) && !/^(Tere|Aitäh|Tänan|Tervitades|Lugupidamisega|Parimat|Hea|Head|Palun|Info|Hanked|Teema|Saatja|Mob|Tel|Telefon)$/i.test(s);
};
const genToNom = s => s.replace(/ameti$/, 'amet').replace(/valitsuse$/, 'valitsus');

const CLOSE_RE = /^[ \t]*(?:lugupidamisega|parimate soovidega|parimat|tervitades|tervitustega|heade soovidega|head päeva|ilusat päeva|kõike head|aitäh|tänan|tänades|best regards|kind regards|with best regards|regards|br|ystävällisin terveisin|mvh|med vänliga hälsningar)\b[ \t]*[,.!]?[ \t]*(.*)$/im;
// Allkiri: {start, name} – nimi pöördumise järel või allkirjaplokist (nimi + amet/firma/telefon)
function signatureOf(body) {
  const lines = body.split('\n');
  const at = k => (k >= lines.length ? body.length : lines.slice(0, k).reduce((n, l) => n + l.length + 1, 0));
  const S = o => Object.assign(o, { pos: o.pos !== undefined ? o.pos : at(o.start) });
  const m = CLOSE_RE.exec(body);
  if (m) {
    const start = body.slice(0, m.index).split('\n').length - 1;
    const same = m[1].trim().replace(/[,.]$/, '');
    if (isPerson(same)) return S({ start, nameLine: start, name: same });
    for (let k = start + 1; k < Math.min(lines.length, start + 5); k++) {
      const s = lines[k].trim().replace(/^[—–-]+\s*/, '').replace(/[,.]$/, '');
      if (!s) continue;
      if (isPerson(s)) return S({ start, nameLine: k, name: s });
      break;
    }
    return S({ start, nameLine: -1, name: '' });
  }
  // ilma pöördumiseta: nimi, mille järel 1–4 rea jooksul amet / firma / telefon / e-post
  const nonEmpty = lines.map((l, k) => [l.trim(), k]).filter(x => x[0]);
  for (let a = Math.max(0, nonEmpty.length - 9); a < nonEmpty.length; a++) {
    const [s, k] = nonEmpty[a];
    if (!isPerson(s)) continue;
    const next = nonEmpty.slice(a + 1, a + 5).map(x => x[0]).join('\n');
    const prevBlank = k === 0 || !lines[k - 1].trim();
    if ((s.split(/\s+/).length >= 2 && (TITLES.test(next) || ORG_RE.test(next) || /\d{3}[ -]?\d{3,4}|@/.test(next))) || (a === nonEmpty.length - 1 && prevBlank && a > 0)) return S({ start: k, nameLine: k, name: s });
  }
  // ühel real: "Mati, Tref AS, mati@tref.ee"
  const il = new RegExp(`(?:^|[.!?]\\s+)([${UP}][${LO}]+(?:[ \\t][${UP}][${LO}]+)?),[ \\t]*(${CO})`, 'm').exec(body);
  if (il) { const start = body.slice(0, il.index).split('\n').length - 1; return S({ start, nameLine: start, name: il[1], org: il[2], pos: il.index + il[0].indexOf(il[1]) }); }
  return S({ start: lines.length, nameLine: -1, name: '' });
}
// Telefon: Eesti number 7–8 numbrit (v.a registrikood, kuupäevad, postiindeks)
function phonesIn(s) {
  const out = [];
  for (let line of s.split('\n')) {
    line = line.replace(/(?:reg\.?\s*(?:nr|kood)|registrikood|a\/a|arveldus\w*|iban|kmkr|swift|faks|fax)[^,;\n]*/gi, '');
    for (const m of line.matchAll(/(?<!\d[.,/]?)(\(?\+?(?:00)?372\)?[ \t-]*)?(\d[\d \t-]{5,12}\d)(?!\d|[.,/]\d|:\d)/g)) {
      const dg = m[2].replace(/\D/g, '');
      if (dg.length < 7 || dg.length > 8 || !/^[3-9]/.test(dg)) continue;
      out.push(((m[1] ? '+372 ' : '') + m[2].replace(/[ \t-]+/g, ' ')).trim());
    }
  }
  // mobiil (5…/8…) eespool, sest kontaktisikule helistatakse mobiilile
  return out.filter(p => /^(?:\+372 )?[58]/.test(p)).concat(out.filter(p => !/^(?:\+372 )?[58]/.test(p)));
}

// ---------- hanke number ----------
const RH_RE = /(?:\bRHR?|\briigihan(?!kelep)[a-zõäöü]*|\bhan(?:ge|ke)(?!lep|kord|ija)[a-zõäöü]*|\bprocurement|\btender)[ \t]*(?:\(?[ \t]*(?:viite)?(?:nr\.?|number|no\.?|numbriga|viitenumber|id)?[ \t]*[:\-]?[ \t]*)(\d{6})(?!\d)/gi;
function rhAll(s) { return uniq([...String(s).matchAll(RH_RE)].map(m => m[1])); }
function rhOf(s) { return rhAll(s)[0] || ''; }
function rhSubject(s) {
  const l = rhAll(s);
  if (l.length) { for (const m of String(s).matchAll(/(?:,|\bja\b|\band\b|&|\+)\s*(?:RHR?\s*)?(\d{6})(?!\d)/gi)) if (!l.includes(m[1])) l.push(m[1]); return l; }
  const m = /^(?:\s*(?:re|fw|fwd|vs|vast|edasi|sv|aw|wg|tr)\s*:\s*)*(?:hinnapäring[a-zõäöü]*|päring|pakkumise küsimine|rfq)?\s*[-–:]?\s*(\d{6})(?!\d)/i.exec(s);
  return m ? [m[1]] : [];
}
// Möödaminnes mainitud varasem hange („eelmisel aastal hankel 301122“) ei ole uus päring
function rhCurrent(body, list) {
  if (list.length < 2) return list;
  const keep = list.filter(rh => {
    const i = body.indexOf(rh); if (i < 0) return true;
    const a = Math.max(body.lastIndexOf('\n', i), ...['. ', '! ', '? '].map(x => body.lastIndexOf(x, i))) + 1;
    const e = (/[.!?](?=\s)|\n/.exec(body.slice(i + 6)) || { index: body.length }).index + i + 6;
    return !/eelmis|möödunud|varasem|varem|sarnas|eelnev|\bnagu\b|last year|previous/i.test(body.slice(a, e));
  });
  return keep.length ? keep : list;
}

// ---------- objekti nimi ----------
function nameOf(s) {
  let best = '';
  const re = new RegExp(`\\b\\d{6}\\)?[ \\t,]*[${Q_OPEN}]*[ \\t]*([^\\n${Q_OPEN}${Q_CLOSE}]{12,260}?)[ \\t]*[${Q_CLOSE}]`, 'g');
  for (const m of s.matchAll(re)) { const v = m[1].replace(/\s+/g, ' ').trim(); if (v.length > best.length) best = v; }
  return best;
}
const OBJ_WORDS = /tee|sild|silla|tänav|ehitus|remont|rekonstrueerim|ümberehitus|viadukt|ristmik|truup|truubi|maantee|mnt|ringtee|rajamine|pindamine|asendamine|juurdepääs|kergliiklus|torustik|park|väljak/i;
function quotedName(s) {
  const re = new RegExp(`[${Q_OPEN}]([^\\n${Q_OPEN}${Q_CLOSE}]{12,200}?)[${Q_CLOSE}]`, 'g');
  for (const m of s.matchAll(re)) {
    const v = m[1].replace(/\s+/g, ' ').trim();
    const pre = s.slice(Math.max(0, m.index - 40), m.index);
    if (/\.(xlsx?|pdf|docx?|dwg)$/i.test(v) || /^ajutine liikluskorraldus$/i.test(v) || /kuluartik|bussipeatus|peatus\s*$/i.test(pre)) continue;
    if (OBJ_WORDS.test(v) && (/hank|objekt|projekt|tööde|tender|procurement|\d{6}/i.test(pre) || /\b(riigi)?(maan)?tee nr|\bkm\b/i.test(v))) return v;
  }
  return '';
}
function subjectName(subj) {
  let s = String(subj || '').replace(/^(?:\s*(?:re|fw|fwd|vs|vast|edasi|sv|aw|wg|tr)\s*:\s*)+/i, '');
  s = s.replace(/^.{0,60}?\b(?:hinnapäring[a-zõäöü]*|päring|pakkumise küsimine|hinnapakkumise küsimine|rfq|request for quotation)\b(?:\s+seoses\s+riigihankega)?\s*[:\-–]?\s*/i, '');
  s = s.replace(/\(?\b(?:RHR?|riigihan[a-zõäöü]*|han(?:ge|ke)[a-zõäöü]*)\s*(?:viite)?(?:nr\.?|number|viitenumber)?\s*:?\s*\d{6}\)?/gi, '').replace(/\b\d{6}\b/g, '');
  s = s.replace(new RegExp(`[${Q_OPEN}${Q_CLOSE}]`, 'g'), '').replace(/^[\s:,;\-–]+|[\s:,;\-–]+$/g, '').replace(/\s+/g, ' ').trim();
  return /^(liikluskorraldus|ajutine liikluskorraldus|hinnapäring|päring|pakkumine|hinnapakkumine|lkv|lkv tööd|ja|)$/i.test(s) ? '' : s;
}
const ADDR_RE = new RegExp(`\\b([${UP}][${LO}]+(?:-[${UP}]?[${LO}]+)?[ \\t](?:mnt|tn|tänav|pst|puiestee|maantee|põik|tee)\\.?[ \\t]\\d+[a-zA-Z]?)(?![\\d,])`);
const teeOf = s => { const m = /(?:riigi(?:maan)?tee|maantee|\btee)\s*(?:nr\.?\s*)?(\d{1,5})\b/i.exec(s || ''); return m ? [m[1]] : undefined; };
const kmOf = s => { const m = /\bkm\s*(\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?)/i.exec(s || ''); return m ? m[1].replace(/\s*[-–]\s*/, '–') : undefined; };

// ---------- tellija ----------
function tellijaOf(text, kl) {
  const ok = v => {
    v = String(v || '').trim();
    const o = new RegExp(`^(?:${CO}|${PUB})`).exec(v); if (o) return cleanOrg(o[0]);
    const w = new RegExp(`^[${UP}][${L}-]{3,}(?:[ \\t]+[${UP}][${L}-]+){0,2}`).exec(v);
    return w && (!isPerson(w[0]) || /amet|valitsus/.test(w[0]) || !/\s/.test(w[0])) ? cleanOrg(w[0]) : '';
  };
  for (const m of text.matchAll(new RegExp(`(?:^|[\\n(,;.]\\s*)(?:tellija|hankija)(?![${L}])(?:[ \\t]+(?:nimi|mõlemal|mõlemale|on))*[ \\t]*[:\\-–]?[ \\t]*([^\\n,.;()]{3,80})`, 'gi'))) { const v = ok(m[1]); if (v) return v; }
  for (const m of text.matchAll(/^[ \t]*(?:tellija|hankija)[ \t]*\n[ \t]*([^\n]{3,80})$/gim)) { const v = ok(m[1]); if (v) return v; }
  const g = new RegExp(`(${PUB_GEN}|${CO})[ \\t]+(?:tellimusel|riigihankel|hankel|hankele|hankes|poolt korraldatud)`).exec(text);
  if (g) return cleanOrg(genToNom(g[1]));
  const e = new RegExp(`(?:tender|procurement)[ \\t]+for[ \\t]+(${CO}|${PUB})`, 'i').exec(text);
  if (e) return cleanOrg(e[1]);
  if (kl && new RegExp(`^(?:${PUB})$`).test(kl)) return kl;
  return '';
}

// ---------- lahendus ja tingimused ----------
const RX = {
  foor: /foor|traffic light|signal/i,
  ees: /eesõigus|priority sign/i,
  sulg: /ümbersõi|ümbersuuna|sulge|suletud|suletakse|detour|diversion|closed|closure/i,
  notSulg: /sõidura|\brada\b|lane|kõnnitee|peatus/i,
  too: /liiklus jääb avatuks|jääb liiklusele avatuks|ühe sõiduraja kaupa|poolel teel|poole tee|sõidura\w* (?:sulge|suletakse)|suletakse üks sõidurada|liiklust ei piirata|ühele sõiduteele|kiiruspiirang|saateauto|lane closure|traffic remains open|tee servas|kõnniteel|kõnnitee (?:suletakse|sulgemine)|vahelduv liiklus|teepeenral/i,
  mood: /ajutis\w*\s+(?:rajatis\w*|möödasõi\w*|sild\w*|teel?\b|teed\b)|möödasõi\w*|bypass/i,
  jala: /jalakäij|kergliikl|jalgratt|kõnnitee|pedestrian|cyclist|ülekäi/i,
  buss: /ühistranspor|bussipeatus|liinibuss|bussiliin|bussiliiklus|bussid\b(?!\s*\d)|bussi\b|\bbus(?:es)?\b|trammi/i,
  oo: /öösiti|öösel|öötö\w*|öise\w*|öisel|\bnight/i,
  nv: /nädalavahetus\w*|laupäev\w*|pühapäev\w*|weekend\w*/i,
  regul: /reguleerija\w*|liiklusreguleerija|flagger/i
};
function conditions(text) {
  const c = { foor: false, ees: false, sulg: false, too: false, mood: false };
  for (const s of text.split(/(?<=[.!?])\s+|\n+/)) {
    const mood = RX.mood.test(s);
    if (mood) c.mood = true;
    for (const cl of s.split(/[,;]|\s(?:aga|kuid|samas|however|but)\s/i)) {
      const neg = NEG_RE.test(cl);
      if (RX.too.test(cl)) c.too = true;
      if (neg) continue;
      if (RX.foor.test(cl)) c.foor = true;
      if (RX.ees.test(cl)) c.ees = true;
      if (!mood && RX.sulg.test(cl) && !RX.notSulg.test(cl)) c.sulg = true;
    }
  }
  const order = [['foor', 'Ajutised foorid'], ['ees', 'Eesõigusmärgid'], ['sulg', 'Sulgemine ja ümbersõit']].filter(([k]) => c[k]).map(x => x[1]);
  return {
    la: order[0] || (c.too ? 'Töömaa tähistus' : ''), la_lisa: order[1], la_kindel: !!(order.length || c.too), moodasoit: c.mood,
    jalakaijad: has(text, RX.jala), buss: has(text, RX.buss), oo: has(text, RX.oo), nv: has(text, RX.nv), reguleerijad: has(text, RX.regul),
    jalakaijad_lahendus: /jalakäijad suunatakse|suunatakse jalakäijad|jalakäijate ümbersuunami|kõnnitee jääb avatuks/i.test(text),
    buss_lahendus: /peatus[a-zõäöü]*[^.\n]{0,30}(?:jää[a-zõäöü]* kasutusse|ei mõjuta|säilib)|ei tõsteta ümber/i.test(text),
    etapid: /etapivii|etapi[a-zõäöü]*|etapp/i.test(text) && /sulge|suletakse/i.test(text),
    talv: /talihool|talvi\w* (?:ajal|hooldus|perioodil)|lumetõrj|winter maintenance/i.test(text),
    lkp: /(?:liikluskorraldus\w*\s*projekt\w*|liikluskorralduse projekt\w*|LK[- ]?projekt\w*|\bLKP\b|liikluskorralduse skeem\w*)[^.\n]{0,60}(?:on olemas|olemas|koostatud|kooskõlastatud|lisatud|lisas|manuses)|(?:projektis|joonisel)\s+lahendatud|joonis\s+LK|vt joonis LK/i.test(text) ? 'olemas'
      : /liikluskorraldus\w*\s*projekt\w*|liikluskorralduse projekt\w*|traffic management design|LK[- ]?projekt|liikluskorralduse skeem\w*|kooskõlastused hangib töövõtja|töövõtja\w*[^.\n]{0,40}koostada[^.\n]{0,60}liikluskorraldus/i.test(text) ? 'tellida' : '',
    ymb_tee: new RegExp(`(?:[Üü]mbersõi|[Üü]mbersuuna|[Dd]etour)[^.\\n]{0,100}?(?:mööda|kaudu|pidi|via|marsruut)[^.\\n]{0,60}?(?:[${UP}][${LO}]+[ \\t](?:tänav|tee|mnt|pst|maantee)|nr\\.?\\s*\\d)|(?:[Üü]mbersõi|[Üü]mbersuuna)[^.\\n]{0,40}?[${UP}][${LO}]+[ \\t](?:tänava|tee|mnt|pst)[a-zõäöü]*[ \\t](?:kaudu|pidi|mööda)|(?:projektis|joonisel)\\s+lahendatud`).test(text)
  };
}
function ymbKmOf(t) {
  const m = /(?:ümbersõidu\s+pikkus|ümbersõi[^.\n]{0,60}?|detour[^.\n]{0,40}?)[^.\n\d]{0,20}?\(?(?:u|ca|umbes|ligikaudu|approx)?\.?\s*(\d+(?:[.,]\d+)?)\s*km\b/i.exec(abbr(t));
  return m ? num(m[1]) : undefined;
}

// ---------- etapiviisiline sulgemine ----------
// „4 etappi × 3 nädalat“, „iga etapp kestab 3 nädalat, kokku 4 etappi“, „kolmes etapis“, „I etapp … II etapp …“
// → [{ nimi, kestus_kuud (null = teadmata), sulgemine, kestus? (algne tekst) }]; [] kui etappe ei leitud
const CNT_INE = { ühes: 1, kahes: 2, kolmes: 3, neljas: 4, viies: 5, kuues: 6, seitsmes: 7, kaheksas: 8, üheksas: 9, kümnes: 10 };
const CNT_NOM = { kaks: 2, kolm: 3, neli: 4, viis: 5, kuus: 6, seitse: 7, kaheksa: 8, üheksa: 9, kümme: 10, kahe: 2, kolme: 3, nelja: 4, viie: 5, kuue: 6 };
const ORD = { esimene: 1, esimeses: 1, esimesel: 1, teine: 2, teises: 2, teisel: 2, kolmas: 3, kolmandas: 3, kolmandal: 3, neljandas: 4, neljandal: 4, viiendas: 5, viiendal: 5, kuuendas: 6, kuuendal: 6 };
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
const ROMAN_NAME = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const capAlt = list => list.map(w => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
const DUR_RE = new RegExp(`(?:^|[^\\d.,])(\\d+(?:[.,]\\d+)?)(?:[ \\t]*[-–][ \\t]*(\\d+(?:[.,]\\d+)?))?[ \\t]*${UNIT}`, 'i');
function durOf(s) {
  const m = DUR_RE.exec(s); if (!m) return null;
  const n = m[2] || m[1];
  const u = m[3].toLowerCase(), one = num(n) === 1;
  const un = /^(kuu|month)/.test(u) ? (one ? 'kuu' : 'kuud') : /^(nädal|week)/.test(u) ? (one ? 'nädal' : 'nädalat') : /^tööpäev/.test(u) ? (one ? 'tööpäev' : 'tööpäeva') : (one ? 'päev' : 'päeva');
  // kahe komakohaga, et etappide summa ei paisuks ümardamisest (4 × 2 nädalat = 1,84 kuud, mitte 4 × 0,5)
  const x = num(n), days = /^(kuu|month)/.test(u) ? x * 30.44 : /^(nädal|week)/.test(u) ? x * 7 : /^tööpäev/.test(u) ? x * 1.4 : x;
  return { kuud: Math.max(0.03, Math.round(days / 30.44 * 100) / 100), tekst: `${String(n).replace('.', ',')} ${un}` };
}
// Kas lõik räägib tee sulgemisest (mitte sõiduraja sulgemisest ega avatud liiklusest)?
const closedIn = s => clauses(s).some(c => RX.sulg.test(c) && !RX.notSulg.test(c) && !NEG_RE.test(c)) && !RX.too.test(s) && !RX.foor.test(s);
const MARK_RE = new RegExp(`(?:^|[\\s(„"'])(?:([IVX]{1,4}|\\d{1,2})(\\.?)[ \\t]*etap(?:p|i|is|il|ile)?(?![${L}])|[Ee]tapp[ \\t]+(\\d{1,2}|[IVX]{1,4})(?![\\w])|(${capAlt(Object.keys(ORD))})[ \\t]+etap(?:p|is|il|ile)(?![${L}]))`, 'g');
function etapidOf(body) {
  const t = abbr(clean(body));
  // 1) Loetletud etapid: „I etapp“, „1. etapp“, „Etapp 2“, „teises etapis“ (vähemalt kaks eri etappi, alates esimesest)
  for (const p of t.split(/\n[ \t]*\n/)) {
    const marks = [];
    for (const m of p.matchAll(MARK_RE)) {
      const raw = m[1] || m[3] || m[4]; const k = raw.toLowerCase();
      if (m[1] && /^\d+$/.test(m[1]) && !m[2] && /etap(?:pi|is)\b/i.test(m[0])) continue; // „4 etappi“ = arv, mitte järjekord
      const n = /^\d+$/.test(k) ? +k : ROMAN[k] || ORD[k];
      if (!n || n > 12) continue;
      marks.push({ n, i: m.index + (m[0].length - m[0].replace(/^[\s(„"']/, '').length) });
    }
    const ns = [...new Set(marks.map(x => x.n))];
    if (ns.length < 2 || !ns.includes(1)) continue;
    const out = [];
    marks.forEach((mk, j) => {
      let seg = p.slice(mk.i, j + 1 < marks.length ? marks[j + 1].i : Math.min(p.length, mk.i + 400));
      if (j + 1 >= marks.length) { const se = /[.!?](?=\s|$)|\n/.exec(seg.slice(4)); if (se) seg = seg.slice(0, 4 + se.index); }
      const d = durOf(seg.replace(MARK_RE, ' '));
      const have = out.find(x => x.n === mk.n);
      if (have) { if (have.kestus_kuud === null && d) Object.assign(have, { kestus_kuud: d.kuud, kestus: d.tekst }); if (closedIn(seg)) have.sulgemine = true; return; }
      out.push(Object.assign({ n: mk.n, nimi: `${ROMAN_NAME[mk.n] || mk.n} etapp`, kestus_kuud: d ? d.kuud : null, sulgemine: closedIn(seg) }, d ? { kestus: d.tekst } : {}));
    });
    out.sort((a, b) => a.n - b.n);
    return out.map(({ n, ...x }) => x);
  }
  // 2) Etappide arv (+ ühe etapi kestus): „4 etappi × 3 nädalat“, „kolmes etapis“, „iga etapp kestab 3 nädalat, kokku 4 etappi“
  for (const s of t.split(/(?<=[.!?])\s+|\n+/)) {
    if (!/etap/i.test(s)) continue;
    let n = 0, m;
    if ((m = new RegExp(`(?:^|[^\\d.,])(\\d{1,2})[ \\t]*etap(?:pi|is|iks|ina|iga|pideks)(?![${L}])`, 'i').exec(s))) n = +m[1];
    else if ((m = new RegExp(`(?:^|[^${L}])(${Object.keys(CNT_INE).join('|')})[ \\t]+etapis(?![${L}])`, 'i').exec(s))) n = CNT_INE[m[1].toLowerCase()];
    else if ((m = new RegExp(`(?:^|[^${L}])(${Object.keys(CNT_NOM).join('|')})[ \\t]+(?:eri[ \\t]+)?etap(?:pi|iks|ina|iga|pideks|is)(?![${L}])`, 'i').exec(s))) n = CNT_NOM[m[1].toLowerCase()];
    if (!(n >= 2 && n <= 12)) continue;
    const per = new RegExp(`(?:(?<=[\\s\\d])[×x*]|à|á|igaüks|kumbki|kestusega|etapi[ \\t]+kestus(?:[ \\t]+on)?|iga[ \\t]+etapp(?:[ \\t]+kestab)?|iga[ \\t]+etapi[ \\t]+kestus(?:[ \\t]+on)?)[ \\t:]*(?:ca|u|umbes|kuni|ligikaudu)?[ \\t]*(\\d+(?:[.,]\\d+)?(?:[ \\t]*[-–][ \\t]*\\d+(?:[.,]\\d+)?)?[ \\t]*${UNIT})`, 'i').exec(s);
    const d = per ? durOf(per[1]) : null;
    const closed = closedIn(s) || /suletakse etapivii|etapiviisili\w* sulge/i.test(s);
    return Array.from({ length: n }, (x, i) => Object.assign({ nimi: `${ROMAN_NAME[i + 1] || i + 1} etapp`, kestus_kuud: d ? d.kuud : null, sulgemine: closed }, d ? { kestus: d.tekst } : {}));
  }
  return [];
}

// ---------- mitu hanget ühes kirjas ----------
function sectionFor(body, rh, list) {
  const i = body.indexOf(rh); if (i < 0) return body;
  const lineStart = p => body.lastIndexOf('\n', p - 1) + 1;
  let start = lineStart(i);
  for (const o of list) { if (o === rh) continue; const k = body.lastIndexOf(o, i - 1); if (k >= 0 && k + 6 > start) start = k + 6; }
  const sigPos = signatureOf(body).pos;
  let end = Math.max(sigPos, i + 6);
  for (const o of list) {
    if (o === rh) continue; const j = body.indexOf(o, i + 6); if (j < 0 || j >= end) continue;
    const ls = lineStart(j);
    if (ls > i) end = ls; else { const kw = /(?:\b(?:ja|and)\s+)?(?:RHR?|riigihan\w*|han(?:ge|ke)\w*)\s*(?:nr\.?)?\s*$/i.exec(body.slice(i + 6, j)); end = kw ? i + 6 + kw.index : j; }
  }
  const first = Math.min(...list.map(o => body.indexOf(o)).filter(x => x >= 0));
  const intro = body.slice(0, lineStart(first));
  const after = body.slice(end, Math.max(end, sigPos)).split('\n').filter(l => /tellija|hankija|hiljemalt|tähtaeg|mõlema|kõigi|both/i.test(l) && !list.some(o => l.includes(o))).join('\n');
  return [body.slice(start, end), intro, after, body.slice(Math.max(end, sigPos))].join('\n');
}

// ---------- päringu analüüs ----------
function analyse(text, opts = {}) {
  const own = (opts.ownDomain || 'rpe.ee').toLowerCase();
  const now = opts.now || new Date();
  const OWN_NAME = /\bRPE\b/;
  const msgs = splitMessages(text);
  const ownEmail = m => m.fromEmail && m.fromEmail.toLowerCase().endsWith('@' + own);
  const ownTo = msgs.flatMap(m => String(m.to).split(/[;,](?![^<]*>)/)).filter(x => x.toLowerCase().includes('@' + own)).map(x => x.replace(/<.*$/, '').replace(/\S+@\S+/, '').replace(/["'“”]/g, '').trim());
  const ownNames = uniq(msgs.filter(m => ownEmail(m) || OWN_NAME.test(m.fromName)).flatMap(m => [m.fromName, signatureOf(m.body).name]).concat(ownTo).filter(isPerson));
  const isOwn = m => {
    if (ownEmail(m) || OWN_NAME.test(m.fromName)) return true;
    if (m.from) return false;
    // päiseta kiri (tavaliselt kõige ülemine): kas on meie oma vastus/mustand?
    const sig = signatureOf(m.body);
    if (new RegExp(`RPE Liikluskorraldus|@${own.replace(/\./g, '\\.')}`, 'i').test(m.body)) return true;
    if (sig.name && ownNames.some(n => n === sig.name || n.startsWith(sig.name + ' '))) return true;
    if (m.i === 0 && msgs.length > 1 && m.body.trim().length < 400 && /\b(edastan|saadan edasi|edasi saatmiseks|vaata (?:see |palun )?üle|fyi|forwarding)\b/i.test(m.body)) return true;
    const greet = new RegExp(`^\\s*(?:tere|hei|tervist)[ \\t,]+([${UP}][${LO}]+)`, 'i').exec(m.body);
    const next = msgs[m.i + 1];
    if (greet && next && next.fromName && next.fromName.split(/\s+/)[0] === greet[1] && !ownEmail(next)) return true;
    return false;
  };
  msgs.forEach(m => { m.own = isOwn(m); });
  const groups = new Map();
  const orphan = [];
  for (const m of msgs) {
    const subj = rhSubject(m.subject);
    const list = rhCurrent(m.body, m.own ? (subj.length ? subj : rhAll(m.body)) : uniq(subj.concat(rhAll(m.body))));
    if (!list.length) { orphan.push(m); continue; }
    for (const rh of list) { if (!groups.has(rh)) groups.set(rh, []); groups.get(rh).push(list.length > 1 ? Object.assign({}, m, { body: sectionFor(m.body, rh, list) }) : m); }
  }
  // Kui hanke numbrit ei leitud, käsitle kogu teksti ühe päringuna
  if (groups.size === 0) groups.set('', msgs);
  else if (groups.size === 1) groups.get([...groups.keys()][0]).push(...orphan.filter(m => !m.own));

  // Kontaktisiku telefon kogu kirjavahetusest (sama isik võib allkirjastada mitu kirja)
  const telBy = {};
  for (const m of msgs) {
    if (m.own) continue;
    const sig = signatureOf(m.body); if (!sig.name) continue;
    const p = phonesIn(m.body.split('\n').slice(sig.nameLine >= 0 ? sig.nameLine : sig.start).slice(0, 12).join('\n'))[0];
    if (p && !telBy[sig.name]) telBy[sig.name] = p;
  }

  const out = [];
  for (const [rh, list0] of groups) {
    const list = list0.slice().sort((a, b) => a.i - b.i);
    const client = list.filter(m => !m.own);
    const src = client.length ? client : list;
    const bodies = src.map(m => m.body);
    const all = src.map(m => m.subject + '\n' + m.body).join('\n');
    const allBody = bodies.join('\n');
    const found = [];
    const d = { rh, found, sentences: [], links: [] };

    // Objekt
    const sigs = src.map(m => signatureOf(m.body));
    const bodyNoSig = src.map((m, k) => m.body.slice(0, sigs[k].pos)).join('\n');
    d.nm = nameOf(bodyNoSig) || quotedName(bodyNoSig) || '';
    if (!d.nm) { const o = new RegExp(`\\b[Oo]bjekt(?:il|i)?\\s*:?\\s*([${UP}][^\\n]{3,160}?)(?:\\.(?=\\s|$)|\\n|$)`).exec(bodyNoSig); if (o) d.nm = o[1].trim(); }
    if (!d.nm && rh) { const o = new RegExp(`${rh}\\s*[,:–-]\\s*([${UP}][^.\\n,]{3,80})`).exec(bodyNoSig); if (o) d.nm = o[1].trim(); }
    if (!d.nm) d.nm = nameOf(src.map(m => m.subject).join('\n')) || src.map(m => subjectName(m.subject)).find(Boolean) || '';
    const adr = ADDR_RE.exec(bodyNoSig); if (adr) d.aadress = adr[1];
    if (!d.nm && d.aadress) d.nm = d.aadress;
    d.nm = d.nm.replace(/\s+/g, ' ').replace(/[\s„“"”]+$/, '').trim();

    // Klient
    const isOwnOrg = v => OWN_NAME.test(v) || /liikluskorraldus oü/i.test(v);
    let kl = '';
    const subjRe = new RegExp(`(${CO}|${PUB})[ \\t]+(?:on[ \\t]+)?(?:osalemas|osaleb|kuulutas|soovib|palub|koostab|kutsub|teostab|vajab|esitab|otsib|plaanib|ehitab|is preparing|is participating|invites|requests|would like)`, 'g');
    for (const m of allBody.matchAll(subjRe)) { const v = cleanOrg(m[1]); if (!isOwnOrg(v)) { kl = v; break; } }
    if (!kl) for (let k = 0; k < src.length && !kl; k++) {
      const s = sigs[k]; if (s.org) { kl = cleanOrg(s.org); break; }
      for (const line of src[k].body.split('\n').slice(s.start, s.start + 10)) {
        for (const part of line.split(/\s*[|,–—]\s*/)) { const o = new RegExp(`^(?:${CO}|${PUB})$`).exec(part.trim()); if (o && !isOwnOrg(o[0])) { kl = cleanOrg(o[0]); break; } }
        if (kl) break;
      }
    }
    if (!kl) { const o = new RegExp(`^[ \\t]*(${CO})[ \\t]*$`, 'm').exec(allBody); if (o && !isOwnOrg(o[1])) kl = cleanOrg(o[1]); }
    if (!kl) for (const m of src) { const o = new RegExp(`(${CO})`).exec(m.fromName); if (o && !isOwnOrg(o[1])) { kl = cleanOrg(o[1]); break; } }
    if (!kl) { const dom = (src.map(m => m.fromEmail).find(Boolean) || '').split('@')[1]; if (dom && KNOWN[dom.toLowerCase()]) kl = KNOWN[dom.toLowerCase()]; }
    d.kl = kl;

    // Kontaktisik: uusim allkiri; ainult eesnimi → täienda vanemast kirjast
    const names = src.map((m, k) => sigs[k].name || (isPerson(m.fromName) && m.fromName.split(/\s+/).length >= 2 ? m.fromName : '')).filter(Boolean);
    let ki = names[0] || '';
    if (ki && !/\s/.test(ki)) ki = names.find(n => n.startsWith(ki + ' ')) || src.map(m => m.fromName).find(n => isPerson(n) && n.startsWith(ki + ' ')) || ki;
    d.ki = ki;

    // E-post: kontaktisiku oma > saatja (kui pole üldaadress) > muu
    const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const badLine = l => /tellija|hankija|kontaktisik\s*:|projekteerija|objektijuht|järelevalve/i.test(l) && !(ki && l.includes(ki));
    const emails = uniq([...bodies.join('\n').split('\n').filter(l => !badLine(l)).join('\n').matchAll(EMAIL_RE)].map(m => m[0]).concat(src.map(m => m.fromEmail).filter(Boolean)))
      .filter(e => !e.toLowerCase().endsWith('@' + own));
    const parts = ki ? fold(ki).split(/\s+/) : [];
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    const first = parts[0] || '';
    const sender = src.map(m => m.fromEmail).find(e => e && !e.toLowerCase().endsWith('@' + own)) || '';
    d.email = (last && emails.find(e => fold(e.split('@')[0]).includes(last))) || (first && emails.find(e => fold(e.split('@')[0]).split(/[._-]/)[0] === first))
      || (sender && !GENERIC_BOX.test(sender.split('@')[0]) ? sender : '') || sender || emails[0] || '';
    // Telefon kontaktisiku allkirjast
    let tel = '';
    for (let k = 0; k < src.length && !tel; k++) {
      const s = sigs[k]; if (!s.name || (ki && s.name !== ki && !ki.startsWith(s.name))) continue;
      tel = phonesIn(src[k].body.split('\n').slice(s.nameLine >= 0 ? s.nameLine : s.start).slice(0, 12).join('\n'))[0] || '';
    }
    if (!tel && ki) tel = telBy[ki] || '';
    if (!tel) { const ph = uniq(phonesIn(bodies.join('\n').split('\n').filter(l => !badLine(l)).join('\n'))); if (ph.length === 1) tel = ph[0]; }
    if (tel) d.tel = tel;

    // Tellija
    d.tl = tellijaOf(all, d.kl);
    if (!d.tl && rh && /riigi(?:maan)?tee|riigimaantee|\bmaantee nr/i.test(d.nm + ' ' + all)) d.tl = 'Transpordiamet';
    if (d.tl && isOwnOrg(d.tl)) d.tl = '';
    if (d.kl && d.tl && d.kl === d.tl && !new RegExp(`^(?:${PUB})$`).test(d.kl)) d.kl = '';

    // Tähtaeg: uusim kiri, millest tähtaeg leitakse; kirja sees parim kandidaat
    for (const m of src) {
      const ref = m.dateObj || now;
      const b = bestCand(deadlineCands(m.subject + '\n' + m.body.slice(0, signatureOf(m.body).pos), ref).filter(c => c.score > 0 || c.rel));
      if (b) { d.dl = b.iso; if (b.kell) d.dl_kell = b.kell; if (b.rel) found.push('Tähtaeg on arvutatud suhtelisest ajast – kontrolli üle.'); break; }
    }
    if (!d.dl) d.dl = undefined;

    // Ehitusaeg, sulgemine, algus: uusim kiri (teksti alguses) on kõige täpsem
    for (const m of src) { const v = kestusOf(m.body, m.dateObj || now); if (v) { d.ku = v; break; } }
    for (const m of src) { const v = sulgOf(m.body); if (v) { d.sulg = v; break; } }
    for (const m of src) { const v = algusOf(m.body, m.dateObj || now); if (v) { d.algus = v; break; } }
    const yk = ymbKmOf(allBody); if (yk) d.ymbersoit_km = yk;

    // Lahendus ja tingimused (kliendi kirjadest; allkirjad ja lahtiütlused välja)
    const cond = conditions(bodyNoSig);
    d.la = cond.la || 'Töömaa tähistus';
    if (cond.la_lisa) d.la_lisa = cond.la_lisa;
    d.la_kindel = cond.la_kindel;
    for (const k of ['moodasoit', 'jalakaijad', 'buss', 'oo', 'nv', 'reguleerijad', 'jalakaijad_lahendus', 'buss_lahendus', 'etapid', 'talv', 'ymb_tee']) d[k] = cond[k];
    if (cond.lkp) d.lkp = cond.lkp;
    // Etapid: loetelu või arv + kestus; sulgemise kogukestus = suletud etappide summa (kui kõik on teada)
    const et = etapidOf(bodyNoSig);
    if (et.length) {
      d.etapid = et;
      const cl = et.filter(e => e.sulgemine);
      if (!d.sulg && cl.length && cl.every(e => e.kestus_kuud > 0)) d.sulg = r1(cl.reduce((s, e) => s + e.kestus_kuud, 0));
    }
    if (d.etapid && d.sulg) found.push('Liiklus suletakse etappide kaupa – kontrolli sulgemise kogukestust.');
    const tee = teeOf(d.nm); if (tee) d.tee = tee;
    const km = kmOf(d.nm); if (km) d.km = km;

    if (d.la === 'Ajutised foorid' && d.la_lisa === 'Eesõigusmärgid') found.push('Klient pakub välja nii foorid kui ka eesõigusmärgid – kaalu kahte varianti.');
    else if (d.la_lisa) found.push(`Lisaks lahendusele „${d.la}“ on mainitud ka „${d.la_lisa}“ – kontrolli, kas need on eri etapid või variandid (kaalu).`);

    d.links = uniq([...all.matchAll(/https?:\/\/[^\s<>)\]]+/g)].map(m => m[0].replace(/[.,]$/, '')));
    d.sentences = uniq(sentences(bodyNoSig).filter(s => KEY_RE.test(s) && !NOISE_RE.test(s)));

    if (d.rh) found.push('Hanke nr ' + d.rh);
    for (const [k, l] of [['nm', 'objekt'], ['kl', 'klient'], ['ki', 'kontaktisik'], ['email', 'e-post'], ['tl', 'tellija'], ['dl', 'tähtaeg'], ['ku', 'ehitusaeg (kuud)'], ['sulg', 'sulgemise kestus (kuud)']]) {
      if (k === 'sulg' && !/Sulgemine/.test(d.la + ' ' + (d.la_lisa || ''))) continue;
      if (d[k] === undefined || d[k] === '') found.push('Ei leidnud: ' + l);
    }
    out.push(d);
  }
  return out;
}

// ---------- manuse tekst (docx / PDF) ----------
function unwrap(t) {
  return t.replace(/\f/g, '\n').replace(/([^\n.:;])\n(?=[a-zõäöüšž0-9(„“"–-])(?![a-zõäöü][.)]\s)/g, '$1 ');
}
// Liikluskorralduse peatükk(id): pealkirjast kuni järgmise nummerdatud pealkirjani
function lkSections(t) {
  const lines = t.split('\n'); const out = []; let on = false;
  for (const l of lines) {
    const head = (/^\s*\d+(\.\d+)*\.?\s+[A-ZÕÄÖÜ]/.test(l) && l.length < 120 && !/\.{5,}/.test(l)) || /^\s*KULUDE LOEND/i.test(l);
    if (head) on = /liiklus|ümbersõi/i.test(l) || /^\s*709\d\d\b/.test(l);
    if (on && !/^\s*(SP\d|Koostaja|Staadium|Projekti nr|\d{2}\.\d{4})/.test(l)) out.push(l);
  }
  return out.join('\n');
}
function docName(t) {
  const re = new RegExp(`[${Q_OPEN}]\\s*([^${Q_OPEN}${Q_CLOSE}]{12,260}?)\\s*[${Q_CLOSE}]`, 'g');
  for (const m of t.matchAll(re)) {
    let v = m[1].replace(/\s+/g, ' ').trim();
    if (!OBJ_WORDS.test(v) || /^ajutine liikluskorraldus$/i.test(v) || /määrus|juhend|nõuded/i.test(v)) continue;
    if (/\s(?:põhi|eel|töö)?projekti koostamine$/i.test(v)) {
      v = v.replace(/\s(?:põhi|eel|töö)?projekti koostamine$/i, '').replace(/(\S+)$/, w => w.replace(/remondi$/, 'remont').replace(/mise$/, 'mine').replace(/use$/, 'us').replace(/ise$/, 'ine'));
    }
    return v;
  }
  return '';
}

function signRequirements(text) {
  const countWords = ['üks', 'kaks', 'kolm', 'neli', 'viis', 'kuus', 'seitse', 'kaheksa', 'üheksa', 'kümme'];
  const mentions = /\b(\d{1,4}|üks|kaks|kolm|neli|viis|kuus|seitse|kaheksa|üheksa|kümme)\s+(?:[a-zõäöüšž]+\s+){0,3}(?:liiklusmär(?:ki|gi|k)|juhatusmär(?:ki|gi|k))\s*(?:nr\.?\s*)?([1-8]\d{2}[a-e]?[ksv]?)(?![a-z0-9])/gi;
  const rows = new Map();
  for (const match of text.matchAll(mentions)) {
    const count = Number(match[1]) || countWords.indexOf(match[1].toLowerCase()) + 1;
    if (!count) continue;
    const code = match[2].toLowerCase();
    const rest = text.slice(match.index, match.index + 500).split(/\n\s*\n|\n\d+\.\d+\s*[A-ZÕÄÖÜ]/)[0];
    const spec = rest.split(/[.!?](?=\s|$)/).filter(line => /tähe kõrgus|kile|materjal|alumise serva kõrgus/i.test(line)).join('. ').trim();
    rows.set(code + ':' + count, { code, count, spec: spec.slice(0, 360) });
  }
  return [...rows.values()].slice(0, 30);
}

function analyseDoc(text) {
  const raw = clean(text);
  const t = unwrap(raw);
  const r = { text: t.slice(0, 150000) };
  r.lk = lkSections(t).slice(0, 8000);
  const scope = r.lk.trim() ? r.lk : t;
  const tags = signRequirements(t);
  if (tags.length) r.margid = tags;
  const posts = /tähispost\w*\s+(?:koguses\s+|kokku\s+)?(\d{1,5})\s*(?:tk|tükki)/i.exec(t);
  if (posts) r.tahisposte = +posts[1];
  if (/jalakäijate\s+ülepääsu\s+kogu\s+ehituse\s+vältel/i.test(t)) r.jalakaijad_kogu_ehitus = true;
  if (/kooskõlastused\s+hangib\s+töövõtja/i.test(t)) r.kooskolastab_toovotja = true;
  const s = sulgOf(scope) || sulgOf(t); if (s) r.sulg = s;
  const yms = ymbKmOf(scope) || ymbKmOf(t); if (yms) r.ymbersoit_km = yms;
  r.sentences = uniq(sentences(r.lk + '\n' + t).filter(x => KEY_RE.test(x) && !NOISE_RE.test(x) && !/\.{5,}/.test(x) && !/Koostaja:|EVS|(\s-\s.*){2,}/.test(x))).slice(0, 25);
  const teed = uniq(t.split(/(?<=[.!?])\s+|\n+/).filter(x => /ümbersõi|ümbersuuna|marsruut|detour/i.test(x)).flatMap(x => [...x.matchAll(/tee\s*nr\.?\s*(\d{2,5})/gi)].map(m => m[1])));
  if (teed.length) r.teed = teed;
  const c = conditions(scope);
  r.jalakaijad = c.jalakaijad; r.buss = c.buss; r.oo = c.oo; r.nv = c.nv;
  r.la = c.la === 'Töömaa tähistus' ? '' : c.la;
  if (c.la_lisa) r.la_lisa = c.la_lisa;
  for (const k of ['moodasoit', 'reguleerijad', 'jalakaijad_lahendus', 'buss_lahendus', 'etapid', 'talv']) r[k] = c[k];
  const et = etapidOf(scope); if (et.length) r.etapid = et;
  const lkp = conditions(t).lkp; if (lkp) r.lkp = lkp;
  const kiir = /kiiruspiirang\w*\s*(\d{2,3})\s*km\/h/i.exec(scope); if (kiir) r.kiirus = +kiir[1];
  const gab = /gabariit[^.\n\d]{0,40}(\d+(?:[.,]\d+)?)\s*m\b/i.exec(scope); if (gab) r.gabariit = num(gab[1]);
  r.rh = rhOf(t);
  r.nm = docName(t);
  const tee = teeOf(r.nm); if (tee) r.tee = tee;
  const km = kmOf(r.nm); if (km) r.km = km;
  const tl = tellijaOf(raw.slice(0, 20000), ''); if (tl) r.tl = tl;
  const ku = kestusOf(scope); if (ku) r.ku = ku;
  return r;
}

module.exports = { analyse, analyseDoc, splitMessages, unwrap, deadlineOf, rhAll, findDates, etapidOf };
