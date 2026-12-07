'use strict';
// Tööaegade arvestus WhatsAppi vestluste ekspordist (Android ja iPhone, .txt või .zip).
// Sõnumid: "Alustan" / "Lõpetan" (aeg sõnumi kellaajast või tekstist), vahemik "19.00-00.00",
// teise nimel "Aadu alustas tööd kell 13". Grupi nimi = objekt. Üle südaöö mineva vahetuse tunnid lähevad alguspäevale.
const { readZip } = require('./zip');

const START_RE = /\b(alust\w*|algus\w*|algas|algab|start\w*|tööle|olen kohal|kohal olen|jõudsin|asun tööle)\b/i;
const END_RE = /\b(lõpet\w*|lõpp\w*|lõppes|valmis|lahkun|lahkusin|lähen koju|läksin koju|koju|töö läbi|stop\w*|töötas kella)\b/i;
const THIRD_RE = /^([A-ZÕÄÖÜŠŽ][a-zõäöüšž]+(?:\s+[A-ZÕÄÖÜŠŽ][a-zõäöüšž]+)?)\s+(alustas|alustab|lõpetas|lõpetab|töötas|tuli|läks|oli|on)\b/;
const TIME = '(2[0-4]|[01]?\\d)(?:[.:,](\\d{2}))?(?!\\d)';
const RANGE_RE = new RegExp(`(?:kell(?:a)?\\s*)?${TIME}\\s*(?:-|–|—|kuni|to)\\s*(?:kell(?:a)?\\s*)?${TIME}(?:\\s*(?:ni|ini|ni\\b))?`, 'i');
const ONE_TIME_RE = new RegExp(`(?:kell(?:a)?|kl\\.?|@)?\\s*\\b${TIME}\\b(?:\\s*(?:ni|ini))?`, 'i');

const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

function decode(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) buf = buf.slice(3);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  return buf.toString('utf8');
}

// Grupi nimi failinimest: "WhatsApp Chat with Viimsi.txt", "WhatsAppi vestlus grupiga Keila.txt", "WhatsApp Chat - Viimsi.zip"
function groupFromName(name) {
  let n = String(name || '').replace(/^.*[\\/]/, '').replace(/\.(txt|zip)$/i, '').replace(/\s*\(\d+\)$/, '');
  n = n.replace(/^(WhatsApp\S*\s+(chat|vestlus)\S*\s*(with|grupiga|kasutajaga|-)?\s*)/i, '').replace(/^_?chat$/i, '').trim();
  return n || '';
}

// Üks rida: Android "03.12.2026, 13:00 - Aadu: tekst", "12/3/26, 1:00 PM - Aadu: tekst"; iPhone "[03.12.2026, 13:00:12] Aadu: tekst"
const LINE_RE = /^‎?\[?(\d{1,4})[./-](\d{1,2})[./-](\d{1,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:[-–]\s*)?([^:]{1,60}?):\s([\s\S]*)$/;

function parseChat(text, opts = {}) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const raw = [];
  for (const line of lines) {
    const l = line.replace(/[‎‏‪-‮]/g, '');
    const m = LINE_RE.exec(l);
    if (m) raw.push({ p: m.slice(1, 8), sender: m[8].trim(), text: m[9] });
    else if (raw.length) raw[raw.length - 1].text += '\n' + l;
  }
  if (!raw.length) return [];
  // Kuupäeva järjekord: päev.kuu.aasta (Eesti) või kuu/päev/aasta (USA): otsusta kogu faili järgi
  let dayFirst = true;
  if (raw.some(r => +r.p[1] > 12 && +r.p[0] <= 12)) dayFirst = false;
  if (raw.some(r => +r.p[0] > 12)) dayFirst = true;
  if (opts.dateOrder === 'mdy') dayFirst = false;
  const out = [];
  for (const r of raw) {
    let [a, b, c, H, M, S, ap] = r.p;
    let y, mo, d;
    if (a.length === 4) { y = +a; mo = +b; d = +c; } else { y = +c; if (y < 100) y += 2000; if (dayFirst) { d = +a; mo = +b; } else { mo = +a; d = +b; } }
    let h = +H;
    if (ap) { const pm = /p/i.test(ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    const t = new Date(y, mo - 1, d, h, +M, +(S || 0));
    if (isNaN(t)) continue;
    if (/^(messages and calls are end-to-end|sõnumid ja kõned on|.* (created group|lisas|added|left|lahkus|removed|eemaldas))/i.test(r.text)) continue;
    if (/<(media omitted|meedia välja jäetud|meedium jäeti välja)>|image omitted|pilt välja jäetud/i.test(r.text) && r.text.length < 40) continue;
    out.push({ time: t, sender: r.sender.replace(/^~\s*/, ''), text: r.text.trim() });
  }
  return out;
}

function atTime(base, h, m) { const d = new Date(base); d.setHours(0, 0, 0, 0); d.setMinutes(h * 60 + (m || 0)); return d; }

// Sõnumist sündmus: { kind: 'range'|'start'|'end', worker, start, end, at }
function classify(msg) {
  const text = msg.text.replace(/\s+/g, ' ');
  let worker = msg.sender, body = text;
  const third = THIRD_RE.exec(text);
  if (third && !/^(Ma|Mina|Me|Meie|Täna|Homme|Eile|Töö|Tööd|Olen|Alustan|Lõpetan)$/i.test(third[1].split(' ')[0])) { worker = third[1]; }
  // Kuupäev tekstis ("3.12" või "03.12.2026") – kasuta seda päeva
  let base = msg.time;
  const dm = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?\b(?!\s*[-–]|\d)/.exec(text);
  if (dm && +dm[1] <= 31 && +dm[2] <= 12 && !/^\d{1,2}\.\d{2}$/.test(dm[0])) { const yy = dm[3] ? (dm[3].length === 2 ? 2000 + +dm[3] : +dm[3]) : msg.time.getFullYear(); base = new Date(yy, +dm[2] - 1, +dm[1], msg.time.getHours(), msg.time.getMinutes()); body = text.replace(dm[0], ' '); }
  if (!dm && /\beile\b/i.test(body)) base = new Date(base.getTime() - 864e5);
  const rg = RANGE_RE.exec(body);
  if (rg) {
    const h1 = +rg[1], m1 = +(rg[2] || 0), h2 = +rg[3], m2 = +(rg[4] || 0);
    if (h1 <= 24 && h2 <= 24 && m1 < 60 && m2 < 60 && (rg[2] || rg[4] || /kell|tööd|töö|tegin|olin|töötas|töötasin/i.test(body))) {
      let s = atTime(base, h1 % 24, m1), e = atTime(base, h2 === 24 ? 24 : h2, m2);
      if (e <= s) e = new Date(e.getTime() + 864e5);
      // Hiljem (öösel/hommikul) saadetud sõnum eelmise päeva vahetuse kohta
      if (!dm && !/\beile\b/i.test(body) && s > msg.time && msg.time.getHours() < 8) { s = new Date(s.getTime() - 864e5); e = new Date(e.getTime() - 864e5); }
      return { kind: 'range', worker, start: s, end: e, at: msg.time };
    }
  }
  const isStart = START_RE.test(body), isEnd = END_RE.test(body) && !/alust/i.test(body.split(/\s+/)[0] || '');
  if (!isStart && !isEnd) return null;
  let at = msg.time;
  const t1 = ONE_TIME_RE.exec(body.replace(/\b\d{1,2}\s*(h|tundi|min)\b/gi, ' '));
  if (t1 && (t1[2] || /kell|kl|@|ni\b|ini\b/i.test(t1[0]))) {
    const h = +t1[1], m = +(t1[2] || 0);
    if (h <= 24 && m < 60) {
      at = atTime(base, h === 24 ? 24 : h, m);
      // "lõpetasin 23.30" saadetud kell 00.15 → eelmine päev
      if (at.getTime() - msg.time.getTime() > 6 * 3600e3) at = new Date(at.getTime() - 864e5);
    }
  }
  if (isStart && isEnd) {
    // "alustas 13.00 ja töötas kella 20.00" ilma kriipsuta
    const times = [...body.matchAll(new RegExp(`\\b${TIME}\\b`, 'g'))].filter(x => x[2]);
    if (times.length >= 2) { let s = atTime(base, +times[0][1], +times[0][2]), e = atTime(base, +times[1][1], +times[1][2]); if (e <= s) e = new Date(e.getTime() + 864e5); return { kind: 'range', worker, start: s, end: e, at: msg.time }; }
    return { kind: /lõpet|lõpp|koju|lahku|töötas kella/i.test(body) && body.search(/lõpet|lõpp|koju|lahku|töötas kella/i) < body.search(START_RE) ? 'end' : 'start', worker, at };
  }
  return { kind: isStart ? 'start' : 'end', worker, at };
}

// Sündmused → vahetused töötaja kaupa. aliases: { "Aadu Tamm": "Aadu", "+372 5555 1111": "Aadu" }
function buildShifts(chats, opts = {}) {
  const alias = n => { const a = (opts.aliases || {})[n]; return a !== undefined ? a : n; };
  const evs = [];
  for (const ch of chats) {
    for (const m of ch.messages) {
      const e = classify(m); if (!e) continue;
      e.worker = alias(e.worker); if (!e.worker || e.worker === '-') continue;
      evs.push(Object.assign(e, { group: ch.group, msg: `${hm(m.time)} ${m.sender}: ${m.text}`.slice(0, 200), sort: e.start || e.at }));
    }
  }
  evs.sort((a, b) => a.sort - b.sort);
  const shifts = [], open = new Map();
  const close = (w, endAt, ev) => {
    const o = open.get(w); if (!o) return false;
    open.delete(w);
    const hours = (endAt - o.start) / 3600e3;
    const s = { worker: w, group: o.group, date: ymd(o.start), start: o.start, end: endAt, hours, src: [o.msg, ev.msg], warn: '' };
    if (hours > 16) s.warn = 'Üle 16 tunni – kas lõpetamine jäi kirjutamata?';
    if (ev.group !== o.group) s.warn = (s.warn ? s.warn + ' ' : '') + `Algus grupis „${o.group}“, lõpp grupis „${ev.group}“.`;
    shifts.push(s); return true;
  };
  for (const e of evs) {
    if (e.kind === 'range') {
      shifts.push({ worker: e.worker, group: e.group, date: ymd(e.start), start: e.start, end: e.end, hours: (e.end - e.start) / 3600e3, src: [e.msg], warn: '' });
    } else if (e.kind === 'start') {
      if (open.has(e.worker)) { const o = open.get(e.worker); if (e.at - o.start < 3600e3 && o.group === e.group) continue; open.delete(e.worker); shifts.push({ worker: e.worker, group: o.group, date: ymd(o.start), start: o.start, end: null, hours: 0, src: [o.msg], warn: 'Lõpetamise aeg puudub' }); }
      open.set(e.worker, { start: e.at, group: e.group, msg: e.msg });
    } else {
      if (!close(e.worker, e.at, e)) shifts.push({ worker: e.worker, group: e.group, date: ymd(e.at), start: null, end: e.at, hours: 0, src: [e.msg], warn: 'Alustamise aeg puudub' });
    }
  }
  for (const [w, o] of open) shifts.push({ worker: w, group: o.group, date: ymd(o.start), start: o.start, end: null, hours: 0, src: [o.msg], warn: 'Lõpetamise aeg puudub' });
  // Kattuvad vahetused samal töötajal (sama aeg kahes grupis)
  const by = new Map(); for (const s of shifts) { if (!s.start || !s.end) continue; (by.get(s.worker) || by.set(s.worker, []).get(s.worker)).push(s); }
  for (const list of by.values()) { list.sort((a, b) => a.start - b.start); for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].end) { list[i].warn = (list[i].warn ? list[i].warn + ' ' : '') + 'Kattub eelmise vahetusega.'; } }
  return shifts.sort((a, b) => a.worker.localeCompare(b.worker) || a.date.localeCompare(b.date) || ((a.start || a.end) - (b.start || b.end)))
    .map(s => ({ worker: s.worker, group: s.group, date: s.date, start: s.start ? hm(s.start) : '', end: s.end ? hm(s.end) : '', endDate: s.end ? ymd(s.end) : '', hours: Math.round(s.hours * 100) / 100, src: s.src, warn: s.warn }));
}

// Failid → vestlused
function readExports(files) {
  const chats = [];
  for (const f of files) {
    const buf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data || ''), 'base64');
    let text = null, name = f.name;
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      const z = readZip(buf);
      for (const [n, b] of z) if (/\.txt$/i.test(n)) { text = decode(b); if (/_chat\.txt$/i.test(n) || !text) continue; else break; }
    } else text = decode(buf);
    const group = (f.group || groupFromName(name) || 'Grupp').trim();
    chats.push({ group, file: name, messages: parseChat(text || '') });
  }
  return chats;
}

module.exports = { parseChat, classify, buildShifts, readExports, groupFromName };
