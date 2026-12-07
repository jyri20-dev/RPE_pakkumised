'use strict';
// Tööaegade arvestus WhatsAppi vestluste ekspordist (Android ja iPhone, .txt või .zip).
// Kellaajad on seinakella ajad (hoitakse UTC-na), nii et kellakeeramise öö ega serveri ajavöönd tunde ei muuda.
// Sõnumid: "Alustan" / "Lõpetan" (aeg sõnumist või tekstist), vahemik "19.00-00.00", "Eile tegin 17-22",
// teise nimel "Aadu alustas tööd kell 13.00", mitu nime "Aadu ja Mart alustasid 8.00", kestus "tegin 8h" (kontrollimiseks).
const { readZip } = require('./zip');

const H = 3600e3, D = 864e5;
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const hm = d => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const mk = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(Date.UTC(y, mo - 1, d, h, mi, s));
const atTime = (base, h, m) => new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()) + (h * 60 + (m || 0)) * 60e3);

// ---- sõnastus ----
const LET = 'a-zõäöüšžA-ZÕÄÖÜŠŽ';
// „kohal / valmis / koju“ väljendid on reeglitega välja lülitatavad (Tööajad → Reeglid)
const KW_RE = (base, kv) => new RegExp(`(?:^|[^a-zõäöüšž])(${base}${kv ? '|' + kv : ''})(?![a-zõäöüšž])`, 'i');
const START_BASE = 'alusta\\w*|alustan|alustas\\w*|algus|algas|start|startisin|tööle|asun tööle', START_KV = 'olen kohal|kohal olen|jõudsin objektile';
const END_BASE = 'lõpeta\\w*|lõpetan|lõpetas\\w*|lõpp|lõppes|lahkun|lahkusin|töö läbi|tööpäev läbi|töötas kella|töötasin kella', END_KV = 'lähen koju|läksin koju|jõudsin koju|töö valmis|olen valmis';
const START_RE = KW_RE(START_BASE, START_KV), END_RE = KW_RE(END_BASE, END_KV);
const START_RE0 = KW_RE(START_BASE, ''), END_RE0 = KW_RE(END_BASE, '');

// ---- arvestusreeglid (Tööajad → Reeglid); vaikimisi = senine käitumine ----
const DEFAULT_RULES = Object.freeze({
  louna: false, lounaMin: 30, lounaPeale: 6,   // lõuna mahaarvamine: X min, kui vahetus on üle Y tunni
  aeg: 'tekst',                                 // 'tekst' = tekstis kirjutatud kellaaeg (kui on), 'sonum' = alati sõnumi saatmise aeg
  oo: 'algus',                                  // üle südaöö: 'algus' = kõik tunnid alguspäevale, 'jaga' = jagatakse päevade vahel
  teiseEest: 'koik', brigadirid: [],            // kes võib teise eest teatada: 'koik' või ainult 'brigadirid' (nimekiri)
  kohalValmis: true,                            // „olen kohal“ = algus, „töö valmis / läksin koju“ = lõpp
  maxVahetus: 16,                               // pikim vahetus tundides (pikem algus–lõpp paar ei seota)
  kestus: 'kontrolli'                           // ainult kestus („tegin 8h“): 'kontrolli' | 'arvesta' | 'eira'
});
function normRules(r) {
  r = r && typeof r === 'object' ? r : {};
  const d = DEFAULT_RULES, n = (v, lo, hi, def) => { const x = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(x) && x >= lo && x <= hi ? x : def; };
  const pick = (v, list, def) => list.includes(v) ? v : def;
  return {
    louna: r.louna === true || r.louna === 'true', lounaMin: Math.round(n(r.lounaMin, 0, 120, d.lounaMin)), lounaPeale: n(r.lounaPeale, 0, 24, d.lounaPeale),
    aeg: pick(r.aeg, ['tekst', 'sonum'], d.aeg), oo: pick(r.oo, ['algus', 'jaga'], d.oo),
    teiseEest: pick(r.teiseEest, ['koik', 'brigadirid'], d.teiseEest),
    brigadirid: (Array.isArray(r.brigadirid) ? r.brigadirid : String(r.brigadirid || '').split(/[\n,;]/)).map(x => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 100),
    kohalValmis: r.kohalValmis === undefined ? d.kohalValmis : !(r.kohalValmis === false || r.kohalValmis === 'false'),
    maxVahetus: n(r.maxVahetus, 4, 24, d.maxVahetus), kestus: pick(r.kestus, ['kontrolli', 'arvesta', 'eira'], d.kestus)
  };
}
const FIRST_STOP = /^\s*stopp?\s*(kell\s*|kl\.?\s*)?(\d{1,2}([.:]\d{2})?)?\s*$/i;
const NOT_WORK = /\?|\b(homme|ülehomme|plaan\w*|kehtib|kehtiv|suletud|avatud|avame|sulgeme|lõuna|lõunapaus|paus|küsitlus|poll|graafik\w*|ajakava|tellisin|tellida|ootan)\b/i;
const FUTURE = /\b(alustab|alustame|alustavad|lõpetab|lõpetame|lõpetavad|tulen|hakkan|hakkab|algab)\b/i;
const PAST = /\b(\w+(sin|sime|site|sid)|alustas|lõpetas|töötas|tegi|oli|eile|öösel)\b/i;
const ADDR = /\b(mnt|maantee|tn|tänav|tee|pst|puiestee|km|nr|maja|korter|krt|tel|telefon|reg)\.?\s*$/i;
const STOPWORDS = /^(Ma|Mina|Me|Meie|Täna|Homme|Eile|Töö|Tööd|Olen|Alustan|Lõpetan|Kas|Kes|Kui|Ja|Aga|Ok|Okei|Tere|Palun|Nüüd|Siis|Objekt|Märgid|Auto|Hommikul|Õhtul|Öösel)$/i;

function decode(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.slice(3);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) { const b = Buffer.from(buf.slice(2)); b.swap16(); return b.toString('utf16le'); }
  return buf.toString('utf8');
}

// Grupi nimi failinimest: "WhatsApp Chat with Viimsi.txt", "WhatsAppi vestlus grupiga Keila.txt", "WhatsApp Chat - Viimsi.zip"
function groupFromName(name) {
  let n = String(name || '').replace(/^.*[\\/]/, '').replace(/\.(txt|zip)$/i, '').replace(/\s*\(\d+\)$/, '');
  n = n.replace(/^(WhatsApp\S*\s+(chat|vestlus)\S*\s*(with|grupiga|kasutajaga|-)?\s*)/i, '').replace(/^_?chat$/i, '').trim();
  return n || '';
}

// Rea algus: Android "03.12.2026, 13:00 - " / "12/3/26, 1:00 PM - ", iPhone "[03.12.2026, 13:00:12] "
const HEAD_RE = /^\[?(\d{1,4})[./-](\d{1,2})[./-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:[-–]\s*)?([\s\S]*)$/;
const SYSTEM = /\b(changed the subject|changed this group|muutis teema|muutis grupi|lisas|added|removed|eemaldas|left|lahkus|joined|liitus|created group|lõi grupi)\b/i;

function parseChat(text, opts = {}) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const raw = [];
  for (const line of lines) {
    const l = line.replace(/[‎‏‪-‮⁦-⁩]/g, '');
    const m = HEAD_RE.exec(l);
    if (m) {
      const sm = /^([^:]{1,60}?):\s([\s\S]*)$/.exec(m[8]);
      // "Nimi:"-ta rida on süsteemiteade (lisas, lahkus, muutis teemat) – eraldi kirje, mida ei arvestata
      if (sm && !SYSTEM.test(sm[1])) raw.push({ p: m.slice(1, 8), sender: sm[1].trim(), text: sm[2] });
      else raw.push({ p: m.slice(1, 8), system: true, text: m[8] });
    } else if (raw.length) raw[raw.length - 1].text += '\n' + l;
  }
  if (!raw.length) return [];
  const toDate = (r, dayFirst) => {
    const [a, b, c, Hh, M, S, ap] = r.p; let y, mo, d;
    if (a.length === 4) { y = +a; mo = +b; d = +c; } else { y = +c; if (y < 100) y += 2000; if (dayFirst) { d = +a; mo = +b; } else { mo = +a; d = +b; } }
    let h = +Hh; if (ap) { const pm = /p/i.test(ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return mk(y, mo, d, h, +M, +(S || 0));
  };
  // Kuupäeva järjekord: üheselt (>12), muidu see, mille korral ajad ei lähe tagasi; võrdsel juhul AM/PM → USA järjekord
  let dayFirst;
  if (opts.dateOrder) dayFirst = opts.dateOrder !== 'mdy';
  else if (raw.some(r => r.p[0].length < 4 && +r.p[0] > 12)) dayFirst = true;
  else if (raw.some(r => r.p[0].length < 4 && +r.p[1] > 12)) dayFirst = false;
  else {
    const back = df => { let n = 0, prev = 0; for (const r of raw) { const t = toDate(r, df); if (!t) { n += 5; continue; } if (t < prev - H) n++; prev = +t; } return n; };
    const bd = back(true), bm = back(false);
    dayFirst = bd < bm ? true : bm < bd ? false : !raw.some(r => r.p[6]);
  }
  const out = [], seen = new Set();
  for (const r of raw) {
    if (r.system) continue;
    const t = toDate(r, dayFirst); if (!t) continue;
    const txt = r.text.replace(/<(attached|manus):[^>]*>/gi, ' ').replace(/\b(IMG|VID|PTT|AUD|DOC|STK)-\d{8}-WA\d+\.\w+/g, ' ').replace(/\b\d{8}-(PHOTO|VIDEO|AUDIO|STICKER)-[\d-]+\.\w+/gi, ' ')
      .replace(/\((file attached|fail lisatud)\)/gi, ' ').replace(/<(media omitted|meedia välja jäetud|meedium jäeti välja|this message was edited|seda sõnumit muudeti)>/gi, ' ')
      .replace(/^(this message was deleted|sõnum kustutati|see sõnum kustutati|you deleted this message|kustutasid selle sõnumi)\.?$/i, '').replace(/^(image|video|audio|sticker|gif|pilt|kleebis) (omitted|välja jäetud)$/i, '').trim();
    if (!txt || /^(location|asukoht|live location)\b/i.test(txt) || (/maps\.google\.com\/\?q=/.test(txt) && txt.length < 80)) continue;
    const sender = r.sender.replace(/^~\s*/, '').trim();
    const key = +t + '|' + sender + '|' + txt;
    if (seen.has(key)) continue; seen.add(key);
    out.push({ time: t, sender, text: txt });
  }
  return out;
}

// ---- kellaajad ja kuupäevad tekstis ----
const T = '(2[0-4]|[01]?\\d)(?:[.:,](\\d{2}))?';
const SUFFIX = '(?:-?(?:ni|ini|st|ks))?';
const RANGE_RE = new RegExp(`(?<![\\d.,:/\\-])(?:(kella|kell|kl\\.?)\\s*)?${T}\\s*(?:-|–|—|kuni|to)\\s*(?:kella\\s*|kell\\s*|kl\\.?\\s*)?${T}${SUFFIX}(?![\\d]|[.,:]\\d|[${LET}])`, 'gi');
const TIME_RE = new RegExp(`(?<![\\d.,:/\\-])(kella|kell|kl\\.?|@)?\\s*${T}${SUFFIX}(?![\\d]|[.,:]\\d|[${LET}])`, 'gi');

// Kuupäev tekstis ("3.12 tegin 8-17", "lõpetasin 19.12 kell 17", "03.12.2026"): eemalda tekstist, tagasta päev
function stripDates(body, msgTime) {
  let base = null;
  // kuupäevade vahemik "10.12-12.12" ei ole kellaaeg
  body = body.replace(/(?<![\d.])\d{1,2}\.(0?[1-9]|1[0-2])\.?\s*[-–]\s*\d{1,2}\.(0?[1-9]|1[0-2])\.?(\d{2,4})?(?![\d])/g, ' KUUPÄEVAD ');
  const re = /(?<![\d.,:])(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2})?)?(?![\d]|[.,:]\d)/g;
  for (const m of body.matchAll(re)) {
    const d = +m[1], mo = +m[2];
    if (d < 1 || d > 31 || mo < 1 || mo > 12 || m[2] === '00') continue;
    const rest = body.slice(m.index + m[0].length);
    const yearOrDot = m[3] !== undefined || /\.$/.test(m[0]);
    const timeLater = new RegExp(`(kell|kl|tegin|töötasin|olin)?\\s*${T}`, 'i').test(rest) && /\d/.test(rest);
    if (!(yearOrDot || timeLater) || /^\s*[-–]/.test(rest)) continue;
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : msgTime.getUTCFullYear();
    base = mk(y, mo, d);
    if (!m[3] && base - msgTime > 60 * D) base = mk(y - 1, mo, d);
    body = body.slice(0, m.index) + ' ' + body.slice(m.index + m[0].length);
    break;
  }
  return { body, base };
}

function findTimes(body) {
  const out = [];
  for (const m of body.matchAll(TIME_RE)) {
    if (ADDR.test(body.slice(0, m.index))) continue;
    const h = +m[2], mi = +(m[3] || 0);
    if (h > 24 || mi > 59) continue;
    out.push({ h, m: mi, kw: !!m[1], minutes: m[3] !== undefined, idx: m.index });
  }
  return out;
}

function matchRoster(w, roster) {
  const lw = w.toLowerCase();
  for (const r of roster) { const lr = r.toLowerCase(); if (lr === lw || lr.split(/\s+/)[0] === lw) return r; }
  return null;
}
// Kelle kohta: "Aadu alustas", "Aadu ja Mart alustasid", "Mina ja Aadu lõpetasime" (nimed tuntud saatjate/seoste järgi)
function workersIn(text, sender, roster) {
  const verb = /^(alustas|alustasid|alustasime|lõpetas|lõpetasid|lõpetasime|töötas|töötasid|töötasime|tuli|tulid|läks|läksid|tegi|tegid|tegime)$/i;
  const words = text.split(/[\s,;:!()]+/).filter(Boolean);
  const vi = words.findIndex(w => verb.test(w)); if (vi < 0) return null;
  const before = words.slice(0, vi);
  const names = [];
  if (/(sime)$/i.test(words[vi]) || before.some(w => /^(mina|ma|me|meie)$/i.test(w))) names.push(sender);
  for (let i = 0; i < before.length; i++) {
    const w = before[i]; if (/^(ja|ning|ka|mina|ma|me|meie)$/i.test(w) || STOPWORDS.test(w)) continue;
    const two = i + 1 < before.length ? w + ' ' + before[i + 1] : null;
    const hit2 = two && matchRoster(two, roster);
    if (hit2) { names.push(hit2); i++; continue; }
    const hit = matchRoster(w, roster);
    if (hit) names.push(hit);
    else if (/^[A-ZÕÄÖÜŠŽ][a-zõäöüšž]+(-[A-ZÕÄÖÜŠŽ][a-zõäöüšž]+)?$/.test(w)) names.push(w);
  }
  return names.length ? [...new Set(names)] : [];
}

const lc = v => String(v || '').trim().toLowerCase();
function isForeman(R, sender) {
  if (R.isForeman) return !!R.isForeman(sender);
  const list = (R.brigadirid || []).map(lc);
  return list.includes(lc(sender)) || list.includes(lc(sender).split(/\s+/)[0]);
}
// Sõnumist sündmused: [{ kind: 'range'|'start'|'end'|'duration', worker, start, end, at, hours, check }]
function classify(msg, roster = [], rules) {
  const R = rules && rules._norm ? rules : Object.assign(normRules(rules), { _norm: true, isForeman: rules && rules.isForeman });
  const SRE = R.kohalValmis ? START_RE : START_RE0, ERE = R.kohalValmis ? END_RE : END_RE0;
  const msgTimeOnly = R.aeg === 'sonum';
  const text = msg.text.replace(/\s+/g, ' ').trim();
  if (!text || NOT_WORK.test(text)) return [];
  const sd = msgTimeOnly ? { body: text, base: null } : stripDates(text, msg.time);
  const body = sd.body, dbase = sd.base;
  const yesterday = !dbase && /\beile\b/i.test(body);
  const base = dbase || (yesterday ? new Date(+msg.time - D) : msg.time);
  let who = workersIn(text, msg.sender, roster);
  // teise eest teatamine ainult brigadiridele (kui reegel nii ütleb): teiste nimed jäetakse välja
  if (who && who.length && R.teiseEest === 'brigadirid' && !isForeman(R, msg.sender)) {
    const own = who.filter(w => w === msg.sender);
    if (!own.length) return [];
    who = own;
  }
  const thirdPerson = who !== null;
  const workers = who && who.length ? who : [msg.sender];
  const past = PAST.test(body) || yesterday;
  if (FUTURE.test(body) && !past) return [];
  const check = thirdPerson && (!who || !who.length) ? 'Kontrolli, kelle kohta' : '';
  const evs = [];
  const emit = e => { for (const w of workers) evs.push(Object.assign({ worker: w, at: msg.time, check }, e)); };

  // 1) vahemik "19.00-00.00", "8-16:30", "kl 7-15"
  for (const m of body.matchAll(RANGE_RE)) {
    if (ADDR.test(body.slice(0, m.index))) continue;
    const h1 = +m[2], m1 = +(m[3] || 0), h2 = +m[4], m2 = +(m[5] || 0);
    if (h1 > 24 || h2 > 24 || m1 > 59 || m2 > 59) continue;
    if (!(m[3] !== undefined || m[5] !== undefined || m[1] || /\b(tegin|töötasin|töötas|olin|oli|tööl|töö|tööd|vahetus|öötöö|tegi|tegid|tegime|töötasime)\b/i.test(body) || SRE.test(body))) continue;
    let s = atTime(base, h1 % 24, m1), e = atTime(base, h2, m2);
    if (e <= s) e = new Date(+e + D);
    // hommikul saadetud vahetus, mis veel ei ole lõppenud → eelmise päeva (öö)vahetus
    if (!dbase && !yesterday && e > msg.time && msg.time.getUTCHours() < 12 && +s - +msg.time > -H) { s = new Date(+s - D); e = new Date(+e - D); }
    if (e - s > Math.max(20, R.maxVahetus) * H) return [];
    emit({ kind: 'range', start: s, end: e });
    return evs;
  }
  const isStart = SRE.test(body) && !/\bjõudsin koju\b/i.test(body);
  const isEnd = ERE.test(body) || FIRST_STOP.test(body);
  // 2) ainult kestus: "tegin 8h", "töötasin 8 tundi"
  const dur = /(?<![\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*(h|t|tundi|tund)\b/i.exec(body);
  if (dur && !isStart && /\b(tegin|töötasin|töötas|tegi|tööd|tööl|olin)\b/i.test(body)) {
    const hours = parseFloat(dur[1].replace(',', '.'));
    if (hours > 0 && hours <= R.maxVahetus) {
      if (R.kestus === 'eira') return [];
      emit({ kind: 'duration', date: base, hours, check: R.kestus === 'arvesta' ? (check || '') : 'Ainult kestus, kellaajad puuduvad – kontrolli' }); return evs;
    }
  }
  if (!isStart && !isEnd) return [];
  // 3) üksik aeg: eelista "kell/kl/@" järel olevat või minutitega aega; märksõna järel ka paljas tund ("Alustan 7", "Lõpp 17ni")
  const times = msgTimeOnly ? [] : findTimes(body);
  let pick = times.find(t => t.kw) || times.find(t => t.minutes);
  if (!pick && times.length) {
    const kwm = (isStart ? SRE : ERE).exec(body);
    if (kwm) pick = times.find(t => t.idx >= kwm.index && t.idx - (kwm.index + kwm[0].length) <= 6);
  }
  let at = msg.time, explicit = false;
  if (pick) {
    at = atTime(base, pick.h, pick.m); explicit = true;
    // minevikuvorm ("lõpetasin 23.30" saadetud 00.15) → eelmine päev; tulevikku ei arvestata
    if (!dbase && !yesterday && at - msg.time > 2 * H) { if (past || (isEnd && !isStart)) at = new Date(+at - D); else return []; }
  } else if (yesterday) at = new Date(+msg.time - D);
  if (isStart && isEnd) {
    const ts = times.filter(t => t.minutes || t.kw);
    if (ts.length >= 2) { const s = atTime(base, ts[0].h, ts[0].m); let e = atTime(base, ts[1].h, ts[1].m); if (e <= s) e = new Date(+e + D); emit({ kind: 'range', start: s, end: e }); return evs; }
    const si = body.search(SRE), ei = FIRST_STOP.test(body) ? 0 : body.search(ERE);
    emit({ kind: ei >= 0 && ei < si ? 'end' : 'start', at, explicit });
    return evs;
  }
  emit({ kind: isStart ? 'start' : 'end', at, explicit });
  return evs;
}

// Sündmused → vahetused. aliases: { "Aadu Tamm": "Aadu", "+372 5555 1111": "Aadu", "Jüri": "-" }
function buildShifts(chats, opts = {}) {
  const aliases = opts.aliases || {};
  const alias = n => { const a = aliases[n]; return a !== undefined && a !== '' ? a : n; };
  const R = Object.assign(normRules(opts.rules), { _norm: true });
  // brigadiri tunneb ära nii vestluse nime kui ka nimeseose järgi (opts.foremanAliases = tootajad.json)
  if (R.teiseEest === 'brigadirid') { const fa = opts.foremanAliases || aliases; const list = R.brigadirid.map(lc); R.isForeman = s => list.includes(lc(s)) || list.includes(lc(s).split(/\s+/)[0]) || (fa[s] && fa[s] !== '-' && list.includes(lc(fa[s]))); }
  const MAXH = R.maxVahetus * H;
  const roster = [...new Set(chats.flatMap(c => c.messages.map(m => m.sender)).concat(Object.keys(aliases), Object.values(aliases).filter(v => v && v !== '-')))];
  const evs = [], seen = new Set();
  for (const ch of chats) {
    for (const m of ch.messages) {
      const k = ch.group + '|' + (+m.time) + '|' + m.sender + '|' + m.text;
      if (seen.has(k)) continue; seen.add(k);
      for (const e of classify(m, roster, R)) {
        e.worker = alias(e.worker); if (!e.worker || e.worker === '-') continue;
        evs.push(Object.assign(e, { group: ch.group, msg: `${ymd(m.time).slice(8)}.${ymd(m.time).slice(5, 7)} ${hm(m.time)} ${m.sender}: ${m.text}`.slice(0, 220), sort: +(e.start || e.at || e.date) }));
      }
    }
  }
  evs.sort((a, b) => a.sort - b.sort);
  const shifts = [], open = new Map();
  const push = (w, group, s, e, src, warn, hours) => { const x = { worker: w, group, start: s, end: e, hours: hours !== undefined ? hours : (s && e ? (e - s) / H : 0), src, warn: warn || '' }; shifts.push(x); return x; };
  for (const e of evs) {
    const w = e.worker;
    if (e.kind === 'duration') { push(w, e.group, atTime(e.date, 0, 0), null, [e.msg], e.check, e.hours).durationOnly = true; continue; }
    if (e.kind === 'range') { push(w, e.group, e.start, e.end, [e.msg], e.check); continue; }
    const o = open.get(w);
    if (e.kind === 'start') {
      if (o) {
        // teine algus 4 h jooksul samas grupis = parandus (eelista selgesõnalist aega)
        if (e.at - o.start < 4 * H && o.group === e.group) { if (e.explicit || !o.explicit) { o.start = e.at; o.explicit = e.explicit; } o.msg2 = e.msg; continue; }
        open.delete(w); push(w, o.group, o.start, null, [o.msg], 'Lõpetamise aeg puudub');
      }
      open.set(w, { start: e.at, group: e.group, msg: e.msg, explicit: e.explicit, check: e.check });
    } else {
      if (o && e.at > o.start && e.at - o.start <= MAXH) {
        open.delete(w);
        const warn = [o.group !== e.group ? `Algus grupis „${o.group}“, lõpp grupis „${e.group}“.` : '', o.check, e.check].filter(Boolean).join(' ');
        push(w, o.group, o.start, e.at, [o.msg, o.msg2, e.msg].filter(Boolean), warn);
      } else {
        if (o) { open.delete(w); push(w, o.group, o.start, null, [o.msg], 'Lõpetamise aeg puudub'); }
        // sama aja vahemik juba olemas → see on kinnitus, mitte uus vahetus
        if (!shifts.some(s => s.worker === w && s.end && Math.abs(s.end - e.at) <= H)) push(w, e.group, null, e.at, [e.msg], 'Alustamise aeg puudub');
      }
    }
  }
  for (const [w, o] of open) push(w, o.group, o.start, null, [o.msg], 'Lõpetamise aeg puudub');
  // Sama töötaja kattuv aeg arvestatakse üks kord
  const by = new Map(); for (const s of shifts) { if (!s.start || !s.end) continue; (by.get(s.worker) || by.set(s.worker, []).get(s.worker)).push(s); }
  for (const list of by.values()) {
    list.sort((a, b) => a.start - b.start); let maxEnd = null;
    for (const s of list) {
      if (maxEnd && s.start < maxEnd) {
        const counted = Math.max(0, (s.end - Math.max(+s.start, +maxEnd)) / H);
        s.warn = (s.warn ? s.warn + ' ' : '') + `Kattub teise vahetusega – arvestatud ${Math.round(counted * 100) / 100} h.`;
        s.hours = counted;
      }
      if (!maxEnd || s.end > maxEnd) maxEnd = s.end;
    }
  }
  const out = [];
  for (const s of shifts) {
    const ref = s.start || s.end;
    const timed = s.start && s.end && !s.durationOnly;
    if (timed && (s.end - s.start) > MAXH + 60e3 && !/Üle \d/.test(s.warn)) s.warn = (s.warn ? s.warn + ' ' : '') + `Üle ${R.maxVahetus} tunni – kontrolli.`;
    // lõuna: X min maha, kui vahetus (algus–lõpp) on pikem kui lävi; ainult kestusega teateid ei vähendata
    let lunch = 0;
    if (R.louna && timed && R.lounaMin > 0 && (s.end - s.start) / H > R.lounaPeale) lunch = Math.min(s.hours, R.lounaMin / 60);
    const base = { worker: s.worker, group: s.group, src: s.src, warn: s.warn };
    const key0 = [s.worker, s.group, ymd(ref), (s.src[0] || '').slice(0, 80)].join('|');
    // üle südaöö: jaga tunnid päevade vahel (lõuna arvatakse pikemast osast)
    const mid = timed && R.oo === 'jaga' ? new Date(Date.UTC(s.start.getUTCFullYear(), s.start.getUTCMonth(), s.start.getUTCDate() + 1)) : null;
    if (mid && s.end > mid) {
      const full = (s.end - s.start) / H, k = full > 0 ? s.hours / full : 1;
      const h1 = (mid - s.start) / H * k, h2 = (s.end - mid) / H * k;
      const l1 = h1 >= h2 ? lunch : 0, l2 = lunch - l1;
      const part = s.start.getUTCHours() === 0 && s.start.getUTCMinutes() === 0;
      if (!part) out.push(Object.assign({}, base, { date: ymd(s.start), start: hm(s.start), end: '00:00', endDate: ymd(mid), hours: Math.round((h1 - l1) * 100) / 100, key: key0, osa: 1 }, l1 ? { louna: Math.round(l1 * 100) / 100 } : {}));
      out.push(Object.assign({}, base, { date: ymd(mid), start: '00:00', end: hm(s.end), endDate: ymd(s.end), hours: Math.round((h2 - l2) * 100) / 100, key: part ? key0 : key0 + '|2', osa: part ? undefined : 2 }, l2 ? { louna: Math.round(l2 * 100) / 100 } : {}));
      continue;
    }
    const r = Object.assign(base, { date: ymd(ref), start: s.start && !s.durationOnly ? hm(s.start) : '', end: s.end ? hm(s.end) : '', endDate: s.end ? ymd(s.end) : '', hours: Math.round((s.hours - lunch) * 100) / 100, key: key0 });
    if (lunch) r.louna = Math.round(lunch * 100) / 100;
    out.push(r);
  }
  return out.map(r => { const o = { worker: r.worker, group: r.group, date: r.date, start: r.start, end: r.end, endDate: r.endDate, hours: r.hours, src: r.src, warn: r.warn }; if (r.louna) o.louna = r.louna; if (r.osa) o.osa = r.osa; o.key = r.key; return o; }).sort((a, b) => a.worker.localeCompare(b.worker) || a.date.localeCompare(b.date) || String(a.start || a.end).localeCompare(String(b.start || b.end)));
}

// Failid → vestlused (zipist pakitakse lahti ainult vestluse .txt, meediat mitte)
function readExports(files) {
  const chats = [];
  for (const f of files) {
    const buf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data || ''), 'base64');
    let text = '';
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      const ents = [...readZip(buf, n => /\.txt$/i.test(n) && !/(^|\/)(__MACOSX|\._)/.test(n))];
      const e = ents.find(([n]) => /(^|\/)_chat\.txt$/i.test(n)) || ents.find(([n]) => /whatsapp/i.test(n)) || ents[0];
      text = e ? decode(e[1]) : '';
    } else text = decode(buf);
    const messages = parseChat(text, { dateOrder: f.dateOrder });
    const group = (f.group || groupFromName(f.name) || 'Grupp').trim();
    const span = messages.length ? [ymd(messages[0].time), ymd(messages[messages.length - 1].time)] : null;
    chats.push({ group, file: f.name, messages, span });
  }
  return chats;
}

module.exports = { parseChat, classify, buildShifts, readExports, groupFromName, stripDates, normRules, DEFAULT_RULES };
