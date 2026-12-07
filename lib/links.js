'use strict';
// E-kirja lingid: leidmine (ka Outlooki SafeLinks, markdown-lingid, <…>, lõpumärgid), liik (Google Maps, Nextcloud,
// riigihangete register, Google Drive, Dropbox, OneDrive/SharePoint, WeTransfer, otsene fail, veebileht),
// silt/roll („Objekti asukoht“, „Tellija projektdokumentatsioon“, „Hanke alusdokumendid“…) ja lingi juures olevad
// kasutajanimi/parool. Lisaks: paroolide peitmine logides ja failide asjakohasuse hinne (mida automaatselt alla laadida).

const NOISE_HOST = /(^|\.)(facebook\.com|linkedin\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|youtu\.be|tiktok\.com|aka\.ms|outlook\.(?:com|office\.com|live\.com)|teams\.microsoft\.com|microsoft\.com|office\.com|w3\.org|schemas\.openxmlformats\.org|schemas\.microsoft\.com|gravatar\.com)$/i;

// Ümbritsevad turva-/jälgimislingid lahti
function unwrap(u) {
  for (let i = 0; i < 4; i++) {
    let url; try { url = new URL(u); } catch (e) { return u; }
    const h = url.hostname.toLowerCase();
    if (/safelinks\.protection\.outlook\.com$/.test(h) && url.searchParams.get('url')) { u = url.searchParams.get('url'); continue; }
    if (/(^|\.)google\.[a-z.]+$/.test(h) && url.pathname === '/url' && (url.searchParams.get('q') || url.searchParams.get('url'))) { const q = url.searchParams.get('q') || url.searchParams.get('url'); if (/^https?:/i.test(q)) { u = q; continue; } }
    if (/(^|\.)urldefense\.(com|proofpoint\.com)$/.test(h)) { const m = /\/v3\/__(.+?)__;/.exec(url.pathname + url.search); if (m) { u = m[1]; continue; } }
    break;
  }
  return u;
}

// Lõpus olevad kirjavahemärgid ja tasakaalustamata sulud ära
function trimUrl(s) {
  let u = String(s || '');
  while (u.length) {
    const ch = u[u.length - 1];
    if (ch === ')') { if ((u.match(/\)/g) || []).length <= (u.match(/\(/g) || []).length) break; u = u.slice(0, -1); continue; }
    if (/[.,;:!?'"»”“’\]}>*]/.test(ch)) { u = u.slice(0, -1); continue; }
    break;
  }
  return u;
}

// Liik ja parameetrid
function classify(raw) {
  let url; try { url = new URL(raw); } catch (e) { return { type: 'vigane' }; }
  const h = url.hostname.toLowerCase(), p = url.pathname, full = url.toString();
  if (h === 'maps.app.goo.gl' || (h === 'goo.gl' && /^\/maps/.test(p)) || /^maps\.google\./.test(h) || (/(^|\.)google\.[a-z.]+$/.test(h) && /^\/maps\b/.test(p)) || h === 'g.co' && /^\/kgs/.test(p)) return { type: 'gmaps' };
  // muud kaardid: koordinaadid aadressist (OpenStreetMap, Apple, Maa-amet, Delfi kaart, Waze …)
  if (/(^|\.)(openstreetmap\.org|osm\.org|maps\.apple\.com|xgis\.maaamet\.ee|geoportaal\.maaamet\.ee|kaart\.delfi\.ee|waze\.com|bing\.com)$/.test(h) && (h !== 'bing.com' && h !== 'www.bing.com' || /^\/maps/.test(p)) && (h !== 'waze.com' && h !== 'www.waze.com' || /\/(ul|live-map)/.test(p))) return { type: 'kaart' };
  if (h === 'riigihanked.riik.ee' || h === 'www.riigihanked.riik.ee') {
    const m = /procurement\/(\d{5,})/.exec(url.hash + ' ' + p);
    return { type: 'rhr', id: m ? m[1] : '' };
  }
  if (h === 'drive.google.com' || h === 'docs.google.com' || h === 'drive.usercontent.google.com') {
    let m;
    if ((m = /\/folders\/([\w-]{10,})/.exec(p))) return { type: 'gdrive', kind: 'folder', id: m[1] };
    if ((m = /\/(document|spreadsheets|presentation)\/d\/([\w-]{10,})/.exec(p))) return { type: 'gdrive', kind: m[1], id: m[2] };
    if ((m = /\/file\/d\/([\w-]{10,})/.exec(p))) return { type: 'gdrive', kind: 'file', id: m[1] };
    const id = url.searchParams.get('id'); if (id) return { type: 'gdrive', kind: 'file', id };
    return { type: 'web' };
  }
  if (/(^|\.)dropbox\.com$/.test(h) || h === 'dl.dropboxusercontent.com') return { type: 'dropbox', folder: /^\/(sh|scl\/fo)\//.test(p) };
  if (h === '1drv.ms' || /(^|\.)onedrive\.live\.com$/.test(h) || /\.sharepoint\.com$/.test(h)) return { type: 'onedrive' };
  if (h === 'we.tl' || /(^|\.)wetransfer\.com$/.test(h)) return { type: 'wetransfer' };
  const nc = /^(.*?)(?:\/index\.php)?\/s\/([A-Za-z0-9]{8,64})(\/download)?\/?$/.exec(p);
  if (nc) return { type: 'nextcloud', base: url.origin + nc[1], token: nc[2] };
  if (/\.(pdf|zip|xlsx|xlsm|xls|docx|doc|dwg|dxf|txt|csv|7z|rar|png|jpe?g)$/i.test(p)) return { type: 'fail' };
  return { type: 'web', noise: NOISE_HOST.test(h) || /\.(png|gif|jpe?g|svg|ico|css|js)$/i.test(p) };
}

const TYPE_LABEL = { gmaps: 'Google Maps', kaart: 'Kaardilink', rhr: 'Riigihangete register', nextcloud: 'Pilv (Nextcloud)', gdrive: 'Google Drive', dropbox: 'Dropbox', onedrive: 'OneDrive / SharePoint', wetransfer: 'WeTransfer', fail: 'Fail', web: 'Veebileht' };

// Roll sildi/konteksti järgi
function roleOf(label, type) {
  const s = String(label || '').toLowerCase();
  if (type === 'gmaps' || type === 'kaart' || /asukoh|kaardil|location|\bkaart\b/.test(s)) return 'asukoht';
  if (/kululoend|maksumus|hinnatabel|eelarve/.test(s)) return 'kululoend';
  if (type === 'rhr' || /alusdokument|hankedokument|hanke\s*dok|riigihang|hanke\s*materjal/.test(s)) return 'hange';
  if (/projekt|joonis|dokumentatsioon|seletuskiri|skeem|liikluskorraldus|failid|materjalid|dokumendid/.test(s)) return 'projekt';
  return 'muu';
}

// Kasutajanimi ja parool tekstilõigust
const VAL = `["„“'«]?([^\\s"“”'»,;]{1,80})`;
const RE_USER = new RegExp(`\\b(?:kasutaja(?:nimi|tunnus)?|user(?:name)?|login|konto)\\s*(?::|=|-|–|\\bon\\b)\\s*${VAL}`, 'i');
const RE_PASS = new RegExp(`\\b(?:parool|salas[õo]na|password|passwd|pass(?:code)?|pin(?:-?kood)?|ligip[äa]su\\s*kood|juurdep[äa][äa]su\\s*kood)\\s*(?::|=|-|–|\\bon\\b)\\s*${VAL}`, 'i');
const RE_PIN = /\bPIN\s*(\d{3,10})\b/i;
function credsIn(s) {
  s = String(s || '');
  const u = RE_USER.exec(s), p = RE_PASS.exec(s) || RE_PIN.exec(s);
  const clean = v => String(v || '').replace(/[.]+$/, '');
  const out = {};
  if (u && !/^https?:/i.test(u[1])) out.user = clean(u[1]);
  if (p && !/^https?:/i.test(p[1]) && !/^(on|ei|puudub|-|kaitstud|vajalik)$/i.test(clean(p[1]))) out.pass = clean(p[1]);
  return out;
}

// Peida paroolid (logi, audit)
function maskSecrets(text) {
  return String(text || '')
    .replace(new RegExp(RE_PASS.source, 'gi'), (m, v) => m.slice(0, m.length - v.length) + '••••')
    .replace(/\bPIN\s*\d{3,10}\b/gi, 'PIN ••••')
    .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1••••@');
}

const HAS_URL = /(?:https?:\/\/|www\.)\S/i;
const NO_CREDS = ['gmaps', 'kaart', 'rhr'];
// Kirja tekst → lingid [{ url, raw, type, ..., label, role, line, creds }]
function extractLinks(text, opt = {}) {
  const src = String(text || '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  const found = new Map();
  // reaalgused (positsioon → reanumber)
  const starts = []; { let pos = 0; for (const l of lines) { starts.push(pos); pos += l.length + 1; } }
  const lineOf = pos => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo; };
  const re = /\[([^\]\n]{0,200})\]\(\s*<?((?:https?:\/\/|www\.)[^\s)>]+)>?\s*\)|<((?:https?:\/\/|www\.)[^\s<>]+)>|((?:https?:\/\/|www\.)[^\s<>"'`\[\]{}|\\^]+)/gi;
  let m;
  while ((m = re.exec(src))) {
    let raw = m[2] || m[3] || m[4] || '';
    const mdLabel = m[1] && !/^(?:https?:\/\/|www\.)/i.test(m[1].trim()) ? m[1].trim() : '';
    raw = trimUrl(raw);
    if (/^www\./i.test(raw)) raw = 'https://' + raw;
    let url = unwrap(raw);
    try { url = new URL(url).toString(); } catch (e) { continue; }
    if (!/^https?:/i.test(url)) continue;
    const c = classify(url);
    if (c.type === 'vigane') continue;
    const li = lineOf(m.index), line = lines[li] || '';
    const col = m.index - starts[li];
    // silt: sama rea tekst lingi ees, muidu eelmine mittetühi rida (kui see lõpeb kooloniga või on lühike)
    let label = mdLabel || line.slice(0, col).replace(/^[\s*•\-–>(]+/, '').replace(/[\s:–\-=]+$/, '').replace(/\[[^\]]*\]\([^)]*\)/g, '').trim();
    if (!label) { for (let k = li - 1; k >= Math.max(0, li - 2); k--) { const t = lines[k].trim(); if (!t) continue; if (!HAS_URL.test(t) && !/\]\(|tel:|mailto:|@|\+?\d[\d ]{6,}/.test(t) && (/:\s*$/.test(t) || t.length < 80)) label = t.replace(/^[\s*•\-–>]+/, '').replace(/[\s:]+$/, ''); break; } }
    label = label.slice(-120);
    // mandaadid: sama rida lingi järel, järgmised 3 rida ja eelmine rida
    // (aken lõpeb järgmise lingiga real – teise lingi parool ei kuulu sellele)
    const rest = line.slice(col + m[0].length); const win = [HAS_URL.test(rest) ? rest.split(HAS_URL)[0] : rest];
    if (!HAS_URL.test(rest)) for (const l2 of lines.slice(li + 1, li + 4)) { if (HAS_URL.test(l2)) break; win.push(l2); }
    let creds = NO_CREDS.includes(c.type) ? {} : credsIn(win.join('\n'));
    // eelmine rida („Parool: … \n https://…“) – ainult siis, kui see ei kuulu eelmise lingi juurde
    if (!creds.pass && !creds.user && !NO_CREDS.includes(c.type) && !HAS_URL.test(lines[li - 1] || '') && !HAS_URL.test(lines[li - 2] || '')) creds = credsIn(lines[li - 1] || '');
    const key = c.type === 'rhr' && c.id ? 'rhr:' + c.id : url.replace(/#.*$/, '').replace(/\/+$/, '');
    if (found.has(key)) { const f = found.get(key); if (!f.label && label) f.label = label; if (!f.creds.pass && creds.pass) f.creds = creds; continue; }
    found.set(key, Object.assign({ url, raw: m[0], label, line: line.trim().slice(0, 300), creds, kust: opt.kust || 'kiri' }, c));
  }
  const list = [...found.values()];
  // Kogu kirja ainus parool (nt „Parool kõigile failidele: …“) → paroolita pilvelinkidele oletusena
  const all = [...src.matchAll(new RegExp(RE_PASS.source, 'gi'))].map(x => credsIn(x[0]).pass).filter(Boolean);
  const claimed = new Set(list.map(l => l.creds.pass).filter(Boolean));
  const uniqPass = [...new Set(all)].filter(p => !claimed.has(p));
  for (const l of list) {
    l.role = roleOf(l.label + ' ' + l.line, l.type);
    l.tyyp = TYPE_LABEL[l.type] || l.type;
    if (!l.creds.pass && uniqPass.length === 1 && all.length && new Set(all).size === 1 && ['nextcloud', 'onedrive', 'dropbox', 'wetransfer', 'web', 'fail'].includes(l.type)) l.creds = Object.assign({}, l.creds, { pass: uniqPass[0], oletus: true });
    // tavaline veebileht ilma sisulise sildita (allkirjad, kodulehed) → ei laeta automaatselt
    l.auto = !(l.type === 'web' && (l.noise || l.role === 'muu'));
    delete l.noise;
  }
  return list;
}

// Faili asjakohasus pakkumise jaoks: { score 0–100, why, readable }
const READ_EXT = /\.(pdf|docx|xlsx|xlsm|txt|csv|dxf|dwg|md)$/i;
const RULES = [
  [/seletuskiri|seletus/i, 100, 'seletuskiri'],
  [/liikluskorr|liikl\.?\s*korr|ajutine\s*liikl|\balk\b|\btlk\b|(^|[\s_\-./])lk[\s_\-.]|liikluskorralduse|ümbersõi|umbersoi|möödasõi|moodasoi|liiklusskeem/i, 95, 'liikluskorraldus'],
  [/kululoend|kulude\s*loend|maksumus|hinnatabel|eelarve|\bboq\b|mahutabel|mahtude/i, 90, 'kululoend'],
  [/eritingimus|tehniline\s*kirjeldus|tehn\.?\s*kirj|lähteülesanne|lahteulesanne|hankedokument|hanke\s*alus|pakkumuse\s*kutse|hanke\s*tingimus|\bhd\b|töövõtuleping|lepingu\s*projekt|ajakava|tööde\s*kirjeldus/i, 80, 'hanke tingimused'],
  [/asendiplaan|üldplaan|uldplaan|situatsioon|asukohaskeem|asukoha\s*skeem|ülevaateplaan|plaan/i, 70, 'plaan'],
  [/üldosa|uldosa|\bteed?\b|teeosa|liiklus|märgi|margi|foor/i, 55, 'teeosa']
];
const NEG = /geoloog|geotehn|uuring|sarrus|armatuur|tugevusarvut|konstruktsioon|elektri|valgust|vesi|kanalisatsioon|sademevee|haljastus|dendro|keskkonnam|muinsus|foto\b|pildid|\.(dwg|jpe?g|png|tif|ifc|rvt|nwd|las|xml)$/i;
function relevance(name) {
  const s = String(name || '');
  const readable = READ_EXT.test(s) || /\.zip$/i.test(s);
  let score = 20, why = '';
  for (const [re, sc, w] of RULES) if (re.test(s)) { score = sc; why = w; break; }
  if (/\.pdf$/i.test(s) && score === 20) score = 35;
  if (/\.(xlsx|xlsm)$/i.test(s) && score < 60) score = Math.max(score, 50);
  if (NEG.test(s)) { score = Math.min(score, 15); why = 'muu valdkond'; }
  if (!readable) { score = Math.min(score, 10); why = /\.dwg$/i.test(s) ? 'DWG-joonis (ei loe)' : 'vorming, mida ei loe'; }
  return { score, why, readable };
}

module.exports = { extractLinks, classify, unwrap, trimUrl, credsIn, maskSecrets, relevance, roleOf, TYPE_LABEL };
