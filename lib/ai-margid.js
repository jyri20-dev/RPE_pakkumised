'use strict';
// Märgiloend + tehisaru: skaneeritud skeem või joonis, kus märgid on pildina (tähiseta), saadetakse Claude'ile,
// kes tagastab märkide loendi JSON-ina. Tulemus liidetakse tabelisse allikaga „tehisaru“ – kasutaja kontrollib.
// Kasutab sama API-d, võtit, mudelit ja failipiire nagu lib/ai.js (päringu analüüs).
const { IMAGE_EXT, MAX_AI_IMAGE } = require('./ai');
const signs = require('./signs');

const API = () => String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '');
const MAX_PDF = 22e6 / 1.34;   // PDF toorbaite (base64 piir ~22 MB, nagu ai.js)
const MAX_PAGES = 100;

const SYSTEM = `Sa oled Eesti ajutise liikluskorralduse skeemide lugeja (RPE Liikluskorraldus OÜ). Sulle antakse liikluskorralduse skeem (PDF või pilt, võib olla skaneeritud või joonisel on märgid ainult pildina, ilma numbrita).
Ülesanne: loe kokku kõik skeemile paigaldatavad liiklusmärgid ja muud liikluskorraldusvahendid ning anna iga liigi kogus.
Reeglid:
- Kasuta Eesti liiklusmärkide numbritähiseid (2018. aasta liikluskorraldusvahendite määruse järgi), nt 158 Teetööd, 191 Muu oht, 211 Anna teed, 231 Peatu ja anna teed, 311 Sissesõidu keeld, 351 Suurim kiirus, 352 Suurima kiiruse piirangu lõpp, 361 Möödasõidukeeld, 411/412/413/414 sõidusuuna kohustus, 421/422 möödumissuund, 537a/537b jalakäijate ajutine suunamine, 6xx juhatusmärgid (nt 684 tõkkepiire / tõkestustahvel, 686a/686b püsttähis), 8xx lisatahvlid. Ajutise (kollase taustaga) märgi tähisele lisa „k“ ainult siis, kui skeemil on nii märgitud.
- Ära loe legendi, tingmärkide tabelit, tiitliplokki, kirjanurka ega selgitavaid näidiseid – ainult skeemile paigaldatud märgid.
- Kui sama märki on mitu, liida kogus kokku. Kahepoolne märk (mõlemas suunas) on 2 märki, kui skeemil on kaks.
- Kiiruspiirangu (351) puhul pane kiirus „markus“ välja (nt "30 km/h"); erinevad kiirused eraldi ridadena.
- Kui tähis on ebakindel, pane parim pakkumine ja kirjuta „markus“ välja põhjus (nt "ebaselge, kontrolli").
- Vasta AINULT ühe JSON-objektiga, ilma selgituseta ja koodiplokita, kujul:
{"margid":[{"kood":"351","kogus":2,"markus":"30 km/h"}],"markus":""}`;

// Vastusest JSON (koodiplokid, lisatekst ja lõpukomad ei sega)
function parseReply(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const st = t.search(/[{[]/); if (st < 0) return null;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = st; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{' || c === '[') depth++; else if ((c === '}' || c === ']') && --depth === 0) { end = i; break; }
  }
  if (end < 0) return null;
  const s = t.slice(st, end + 1);
  let v; try { v = JSON.parse(s); } catch (e) { try { v = JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; } }
  const list = Array.isArray(v) ? v : v && (v.margid || v.signs || v.rows);
  return Array.isArray(list) ? { margid: list, markus: v && typeof v.markus === 'string' ? v.markus : '' } : null;
}

// Tehisaru loend → märgiloendi read (kataloogi nimed, kiirus variandiks, allikas „tehisaru“)
function toRows(list) {
  const by = new Map();
  for (const x of list || []) {
    if (!x || typeof x !== 'object') continue;
    const code = String(x.kood ?? x.code ?? '').toLowerCase().replace(/\s+/g, '').replace(/^nr\.?/, '').slice(0, 10);
    const n = Math.round(parseFloat(String(x.kogus ?? x.count ?? 1).replace(',', '.')));
    if (!/^[1-8]\d{2}[a-z]{0,3}$/.test(code) || !(n > 0)) continue;
    const note = String(x.markus ?? x.info ?? '').trim().slice(0, 200);
    const sp = /^35[12]/.test(code) ? (/(\d{2,3})\s*km/i.exec(note) || [])[1] || '' : '';
    const k = code + '|' + sp; const o = by.get(k);
    if (o) { o.count += Math.min(n, 999); if (note && !o.notes.includes(note)) o.notes.push(note); continue; }
    by.set(k, { code, sp, count: Math.min(n, 999), notes: note ? [note] : [] });
  }
  return [...by.values()].map(r => {
    const row = signs.isCode(r.code) ? signs.makeRow(r.code, r.count) : { code: r.code, count: r.count, group: '', known: false, name: 'Tundmatu tähis – kontrolli', info: '', manual: false };
    if (r.sp) { row.variant = r.sp; row.name = (row.known ? row.name : 'Kiiruspiirang') + ' ' + r.sp + ' km/h'; }
    const extra = r.notes.filter(n => !(r.sp && new RegExp('^' + r.sp + '\\s*km/?h$', 'i').test(n))).join('; ');
    row.info = ['Tehisaru' + (extra ? ': ' + extra : ''), row.info].filter(Boolean).join(' · ').slice(0, 300);
    row.allikas = 'tehisaru';
    return row;
  }).sort((a, b) => a.code.localeCompare(b.code));
}

// Faili kontroll ja API sisuplokk
function contentFor(buf, name) {
  const ext = (/\.[^.]+$/.exec(String(name || '').toLowerCase()) || [''])[0];
  if (buf.slice(0, 5).toString() === '%PDF-') {
    if (buf.length > MAX_PDF) throw Object.assign(new Error(`PDF on tehisarule liiga suur (${(buf.length / 1e6).toFixed(1)} MB, lubatud ~${Math.floor(MAX_PDF / 1e6)} MB).`), { code: 400 });
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    if (pages > MAX_PAGES) throw Object.assign(new Error(`PDF-is on ${pages} lehekülge (tehisaru loeb kuni ${MAX_PAGES}).`), { code: 400 });
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } };
  }
  const mt = buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG' ? 'image/png' : buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg' : buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
  if (!mt || (ext && !IMAGE_EXT.includes(ext) && ext !== '.pdf')) throw Object.assign(new Error('Tehisaru loeb ainult PDF-i ja pilte (PNG, JPG, WEBP).'), { code: 400 });
  if (buf.length > MAX_AI_IMAGE) throw Object.assign(new Error(`Pilt on liiga suur (${(buf.length / 1e6).toFixed(1)} MB, lubatud kuni ${MAX_AI_IMAGE / 1e6} MB) – vähenda pilti või salvesta PDF-ina.`), { code: 400 });
  return { type: 'image', source: { type: 'base64', media_type: mt, data: buf.toString('base64') } };
}

async function aiReadSigns({ key, model, buf, name, fetch: doFetch = (...a) => fetch(...a), timeoutMs = 180000 }) {
  const block = contentFor(buf, name);   // viskab arusaadava vea (code 400)
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs); const t0 = Date.now();
  try {
    const r = await doFetch(API() + '/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 8000, system: SYSTEM, messages: [{ role: 'user', content: [{ type: 'text', text: `Skeem: ${String(name || 'skeem').slice(0, 120)}` }, block, { type: 'text', text: 'Loe skeemilt märgid ja vasta JSON-iga.' }] }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    const out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    if (j.stop_reason === 'max_tokens') throw new Error('Tehisaru vastus katkes (liiga pikk).');
    const d = parseReply(out); if (!d) throw new Error('Tehisaru vastuses polnud loetavat märkide loendit.');
    return { ok: true, rows: toRows(d.margid), markus: d.markus, ms: Date.now() - t0, usage: j.usage, model: j.model, raw: out.slice(0, 5000) };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Tehisaru ei vastanud 3 minuti jooksul.' : e.message, ms: Date.now() - t0 };
  } finally { clearTimeout(tm); }
}

module.exports = { aiReadSigns, parseReply, toRows, contentFor, SYSTEM };
