'use strict';
// „See päring loeti valesti“: kasutaja parandatud väljad + algne kiri + manuste tekst → testjuhtum
// DATA_DIR/tagasiside/<aeg>/case.txt, doc-N.txt, case.json (sama kuju nagu test/mails/*.json, vt test/parse.js).
// Valikuliselt anonüümseks: isikute nimed, telefonid ja e-postid asendatakse kohatäitjatega (ka kuldstandardis),
// kuid nii, et need näevad välja nagu nimed/numbrid/aadressid (parser peab neid samamoodi leidma).
const fs = require('fs');
const path = require('path');
const { splitMessages } = require('./parse');

const GOLD_KEYS = ['rh', 'nm', 'kl', 'ki', 'email', 'tel', 'tl', 'dl', 'ku', 'sulg', 'la', 'ymbersoit_km', 'algus'];
const FIRST = ['Mari', 'Jaan', 'Kati', 'Peeter', 'Liis', 'Toomas', 'Anne', 'Rein', 'Tiina', 'Marko', 'Kadri', 'Urmas', 'Piret', 'Andres', 'Merle', 'Tarmo'];
const LAST = ['Tamm', 'Saar', 'Sepp', 'Mägi', 'Kask', 'Kukk', 'Rebane', 'Ilves', 'Lepp', 'Koppel', 'Kuusk', 'Raud', 'Pärn', 'Kivi', 'Org', 'Lill'];
const UP = 'A-ZÕÄÖÜŠŽ', LO = 'a-zõäöüšž';
const EMAIL_RE = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g;
const GENERIC = /^(hanked|hange|info|procurement|tender|tenders|pakkumised|offers|noreply|no-reply|office|kontor|post|mail|admin|myyk|müük|sales|raamatupidamine|arved)$/i;
const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PERSON = new RegExp(`^[${UP}][${LO}'’-]+(?:[ \\t]+[${UP}][${LO}'’-]+){1,2}$`);

// Isikunimed tekstist: saatjad ja adressaadid, allkirjad pöördumise järel, „Nimi Perenimi, e-post“, kontaktisik: …, lisaks teadaolevad
function personNames(texts, known) {
  const names = new Set((known || []).filter(n => PERSON.test(String(n || '').trim())).map(n => n.trim()));
  const NOT = /amet|valitsus|teed?$|tänav|silla|sild|ehitus|oü|as$|liiklus|projekt|hange|riigi|maantee|linn|vald|keskus|eesti|tallinn|tartu|pärnu|viljandi|narva|rakvere|keila|jüri|transpordiamet|lugupidamisega|parimate|tervitades|hinnapäring|päring|pakkumine/i;
  const add = s => { s = String(s || '').replace(/["'“”]/g, '').replace(/\s+/g, ' ').trim(); if (PERSON.test(s) && !NOT.test(s)) names.add(s); };
  for (const t of texts) {
    if (!t) continue;
    for (const m of splitMessages(t)) {
      add(m.fromName);
      for (const x of String(m.to || '').split(/[;,](?![^<]*>)/)) add(x.replace(/<.*$/, '').replace(/\S+@\S+/, ''));
      const lines = m.body.split('\n');
      lines.forEach((l, i) => {
        if (/^\s*(?:lugupidamisega|parimate soovidega|parimat|tervitades|tervitustega|heade soovidega|aitäh|tänan|best regards|kind regards|regards)\b[\s,.!]*(.*)$/i.test(l)) {
          const same = /^\s*\S+(?:\s+soovidega)?[\s,.!]*(.*)$/i.exec(l)[1]; if (same) add(same);
          for (let k = i + 1; k < Math.min(lines.length, i + 4); k++) if (lines[k].trim()) { add(lines[k]); break; }
        }
      });
    }
    for (const m of t.matchAll(new RegExp(`([${UP}][${LO}]+[ \\t]+[${UP}][${LO}]+(?:-[${UP}][${LO}]+)?)[ \\t]*[,(<]?[ \\t]*[\\w.+-]+@`, 'g'))) add(m[1]);
    for (const m of t.matchAll(new RegExp(`(?:kontaktisik|kontakt|contact person|projektijuht|objektijuht|insener|eelarvestaja|järelevalve)[ \\t]*:?[ \\t]*([${UP}][${LO}]+[ \\t]+[${UP}][${LO}]+)`, 'gi'))) add(m[1]);
  }
  return [...names].sort((a, b) => b.length - a.length);
}

// Asendaja: { text(s), value(k, v) } – sama isik / number / aadress saab alati sama kohatäitja
function makeAnonymizer(texts, known) {
  const names = personNames(texts, known);
  const map = new Map(); // nimeosa → kohatäitja osa
  names.forEach((n, i) => {
    const parts = n.split(/\s+/);
    const fn = FIRST[i % FIRST.length] + (i >= FIRST.length ? String(Math.floor(i / FIRST.length) + 1) : '');
    const ln = LAST[i % LAST.length];
    parts.forEach((p, j) => { if (!map.has(p)) map.set(p, j === 0 ? fn : j === parts.length - 1 ? ln : LAST[(i + 7) % LAST.length]); });
  });
  const parts = [...map.keys()].filter(p => p.length >= 3).sort((a, b) => b.length - a.length);
  const nameRe = parts.length ? new RegExp(`(?<![${UP}${LO}\\w])(${parts.map(reEsc).join('|')})(?![${UP}${LO}\\w])`, 'g') : null;
  const foldMap = new Map([...map].map(([k, v]) => [fold(k), fold(v)]));
  const emails = new Map(); let en = 0;
  const email = e => {
    const k = e.toLowerCase(); if (emails.has(k)) return emails.get(k);
    const [loc, dom] = e.split('@');
    let out;
    if (GENERIC.test(loc)) out = e;
    else {
      const toks = loc.split(/([._-])/); let hit = false;
      const nt = toks.map(t => { const f = foldMap.get(fold(t)); if (f) { hit = true; return f; } return t; });
      out = (hit ? nt.join('') : 'kontakt' + (++en)) + '@' + dom;
    }
    emails.set(k, out); return out;
  };
  const phones = new Map(); let pn = 0;
  const phone = (pre, digits) => {
    const key = digits.replace(/\D/g, '');
    if (!phones.has(key)) { pn++; const d = key.split(''); const keep = 1; const fill = String(pn).padStart(d.length - keep, '0'); phones.set(key, d.slice(0, keep).join('') + fill); }
    const nd = phones.get(key).split(''); let k = 0;
    return pre + digits.replace(/\d/g, () => nd[k++] || '0');
  };
  const PHONE_RE = /(?<![\d\w.,/])(\(?\+?(?:00)?372\)?[ \t-]*)?([3-9]\d{2}[ \t-]?\d{1,2}[ \t-]?\d{2,4}|[3-9]\d{6,7})(?![\d.,/]\d|\d)/g;
  const text = t => {
    // Markdown-lingid ([nähtav](tel:…), [x](mailto:…)) → nähtav tekst nagu parse.clean teeb, et tükeldatud number/aadress asenduks tervikuna
    let s = String(t || '').replace(/\[([^\]\n]*)\]\((?:mailto:|tel:)[^)\n]*\)/g, '$1').replace(/<mailto:[^>]*>/gi, '');
    s = s.replace(EMAIL_RE, e => email(e));
    s = s.replace(PHONE_RE, (m, pre, d) => { const n = d.replace(/\D/g, ''); return n.length >= 7 && n.length <= 8 ? phone(pre || '', d) : m; });
    if (nameRe) s = s.replace(nameRe, m => map.get(m) || m);
    return s;
  };
  const value = (k, v) => {
    if (v === null || v === undefined || typeof v !== 'string') return v;
    if (k === 'email') return v.replace(EMAIL_RE, e => email(e));
    if (k === 'tel') return text(v);
    if (k === 'ki') return nameRe ? v.replace(nameRe, m => map.get(m) || m) : v;
    return v;
  };
  return { text, value, names, count: () => ({ nimesid: names.length, e_posti: emails.size, telefone: phones.size }) };
}

// Kasutaja väljad (impordi rühm või pakkumine) → kuldstandardi rühm
function goldOf(x) {
  const g = {};
  for (const k of GOLD_KEYS) {
    let v = x[k];
    if (k === 'ymbersoit_km' && v === undefined) v = x.ymb;
    if (v === undefined || v === '') v = null;
    if (['ku', 'sulg', 'ymbersoit_km'].includes(k)) { const n = parseFloat(String(v ?? '').replace(',', '.')); v = isFinite(n) && n > 0 ? n : null; }
    else if (v !== null) v = String(v).trim().slice(0, 300) || null;
    g[k] = v;
  }
  if (g.la === 'Sulgemine ja ümbersõit' && !g.sulg) delete g.sulg; // sulgemise kestus teadmata (ei tohi olla vale väärtus, aga võib puududa)
  if (!g.tel) delete g.tel; if (!g.algus) delete g.algus;
  return g;
}

// b = { text, files: [{ name, text }], groups: [...kasutaja väljad], rh? (ainult see hange), anon, markus, kus, now, logId, offerId }
function saveCase(dataDir, b, user) {
  const base = path.join(dataDir, 'tagasiside');
  const now = new Date();
  const id = now.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-') + '-' + Math.random().toString(36).slice(2, 6);
  const dir = path.join(base, id);
  const text = String(b.text || '').slice(0, 300000);
  const files = (Array.isArray(b.files) ? b.files : []).filter(f => f && String(f.text || '').trim()).slice(0, 30).map(f => ({ name: String(f.name || 'manus').slice(0, 120), text: String(f.text).slice(0, 200000), rh: String(f.rh || '').replace(/\D/g, '').slice(0, 6) }));
  const groups = (Array.isArray(b.groups) ? b.groups : []).filter(g => g && typeof g === 'object').slice(0, 20).map(goldOf);
  if (!text.trim() && !files.length) throw Object.assign(new Error('Päringu tekst puudub'), { code: 400 });
  if (!groups.length) throw Object.assign(new Error('Parandatud väljad puuduvad'), { code: 400 });
  let A = null;
  if (b.anon) {
    A = makeAnonymizer([text, ...files.map(f => f.text)], groups.map(g => g.ki).filter(Boolean));
    groups.forEach(g => { for (const k of Object.keys(g)) g[k] = A.value(k, g[k]); });
  }
  const T = s => A ? A.text(s) : s;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'case.txt'), T(text));
  const docs = files.map((f, i) => { const fn = `doc-${i + 1}.txt`; fs.writeFileSync(path.join(dir, fn), T(f.text)); return fn; });
  const rh = String(b.rh || '').replace(/\D/g, '').slice(0, 6);
  // doc_rh: millise hanke juurde manus kuulub (impordi valik); tühi = kõigi juurde
  const c = Object.assign({ file: 'case.txt' }, rh ? { kind: 'combo', rh } : {}, docs.length ? { docs, merge_docs: true } : {}, files.some(f => f.rh) ? { doc_rh: files.map(f => f.rh || null) } : {},
    { groups, now: /^\d{4}-\d{2}-\d{2}$/.test(b.now || '') ? b.now : now.toISOString().slice(0, 10) });
  c.tagasiside = { loodud: now.toISOString(), kus: b.kus === 'redaktor' ? 'redaktor' : 'import', koostaja: user ? user.nimi || user.email || '' : '', markus: String(b.markus || '').slice(0, 2000), anonuumne: !!b.anon,
    manused: files.map(f => T(f.name)), logId: b.logId ? String(b.logId).slice(0, 40) : undefined, pakkumine: b.offerId ? String(b.offerId).slice(0, 40) : undefined };
  if (A) c.tagasiside.asendatud = A.count();
  fs.writeFileSync(path.join(dir, 'case.json'), JSON.stringify(c, null, 1) + '\n');
  return { id, dir, case: c };
}

function listCases(dataDir) {
  const base = path.join(dataDir, 'tagasiside');
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).filter(d => /^[\w-]{6,60}$/.test(d)).map(d => {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(base, d, 'case.json'), 'utf8'));
      const g = c.groups || [];
      return { id: d, loodud: (c.tagasiside || {}).loodud || '', kus: (c.tagasiside || {}).kus || '', koostaja: (c.tagasiside || {}).koostaja || '', markus: (c.tagasiside || {}).markus || '',
        anonuumne: !!(c.tagasiside || {}).anonuumne, rh: g.map(x => x.rh).filter(Boolean).join(', '), nm: g.map(x => x.nm).filter(Boolean).join('; ').slice(0, 160), manuseid: (c.docs || []).length };
    } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => String(b.loodud).localeCompare(String(a.loodud)));
}

// Kõik juhtumid zip-failiks: tagasiside/<id>/case.json … (lahti pakituna sobib RPE_FEEDBACK_DIR-iks või test/mails kausta)
function zipEntries(dataDir, ids) {
  const base = path.join(dataDir, 'tagasiside');
  const out = new Map();
  for (const c of listCases(dataDir)) {
    if (ids && !ids.includes(c.id)) continue;
    for (const f of fs.readdirSync(path.join(base, c.id))) if (/^[\w.-]+$/.test(f)) out.set(`tagasiside/${c.id}/${f}`, fs.readFileSync(path.join(base, c.id, f)));
  }
  out.set('tagasiside/LOEMIND.txt', Buffer.from('RPE Pakkumised – päringute tagasiside testjuhtumid.\n\nKontrolli: RPE_FEEDBACK_DIR=tagasiside node test/parse.js -v\nKuldstandardiks: kopeeri <id>/case.txt → test/mails/<nimi>.txt ja case.json → test/mails/<nimi>.json\n(muuda "file": "<nimi>.txt" ja manuste "docs" teed), seejärel node test/parse.js ja node test/parse.js --update.\n'));
  return out;
}
function removeCase(dataDir, id) {
  if (!/^[\w-]{6,60}$/.test(id)) return false;
  const dir = path.join(dataDir, 'tagasiside', id);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true }); return true;
}

module.exports = { saveCase, listCases, zipEntries, removeCase, makeAnonymizer, personNames, goldOf };
