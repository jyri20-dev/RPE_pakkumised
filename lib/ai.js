'use strict';
// Valikuline tehisaru analüüs Anthropic Claude API kaudu.
// Võti hoitakse ainult NAS-is (seaded.json) ja seda ei saadeta kunagi brauserisse.

const LA = ['Sulgemine ja ümbersõit', 'Ajutised foorid', 'Eesõigusmärgid', 'Töömaa tähistus'];

const SYSTEM = `Sa oled RPE Liikluskorraldus OÜ eelarvestaja abiline. RPE pakub ajutist liikluskorraldust (liiklusmärkide, tõkete, vilkurite, fooride rent, paigaldus, hooldus, liikluskorraldusprojekt ja kooskõlastus) ning vajadusel püsivaid liikluskorraldusvahendeid.
Sulle antakse peatöövõtja hinnapäringu e-kiri (võib olla terve kirjavahetus, uusim kiri eespool) ja manused (kululoend, eritingimused, seletuskiri jne).
Ülesanne: loe kõik läbi ja koosta iga eraldi hanke kohta pakkumise lähteandmed.
Reeglid:
- Kasuta ainult dokumentides olevat infot. Kui midagi ei leia, pane null – ära oleta.
- Uuem kiri täpsustab vanemat (nt ehitusaeg).
- "la" (lahendus) peab olema üks järgmistest: ${LA.join(' | ')}.
- "vahendid": soovita ajutise liikluskorralduse rendivahendid. "pid" peab olema üks hinnakirja id-dest (antud allpool). "m" = kuud, mille jooksul vahend on vajalik (sulgemise ajaks sulgemise kestus). Kogused põhjenda "nm" väljal lühidalt (nt "Ümbersõidu suunamärgid 4 ristmikul").
- "kysimused": konkreetsed küsimused kliendile, mis on pakkumise hinnastamiseks vajalikud (puuduv info, vastuolud kululoendi ja projekti vahel, kes teeb mida). Ära küsi asju, mis dokumentides juba on.
- "olulised": kuni 10 lühikest punkti, mis mõjutavad liikluskorralduse hinda (kestus, ümbersõit ja selle pikkus, teede numbrid, jalakäijad, ühistransport, nõuded, kes kooskõlastab).
- "kululoend_read": iga kululoendi rea kohta, kas see on RPE tegevusala (pakume=true) või mitte (nt sillatööd), ja märkus vastuolu kohta.
- Vasta AINULT JSON-iga, ilma selgituseta, kujul:
{"paringud":[{"rh":"","nm":"","kl":"","ki":"","email":"","tl":"","dl":"YYYY-MM-DD","ku":0,"sulg":0,"la":"","ymbersoit_km":0,"algus":"","kokkuvote":"","olulised":[],"kysimused":[],"hoiatused":[],"vahendid":[{"pid":"","q":0,"m":0,"nm":""}],"kululoend_read":[{"art":"","pakume":true,"markus":""}]}]}`;

// JSON vastusest: eemalda koodiplokid ja leia tasakaalus sulgudega objekt esimesest "{"-st
function extractJson(text) {
  const t = String(text).replace(/```(?:json)?/gi, '');
  for (let st = t.indexOf('{'); st >= 0; st = t.indexOf('{', st + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = st; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(st, i + 1)); } catch (e) { break; } }
    }
  }
  return null;
}

async function aiAnalyse({ key, model, text, files, prices }) {
  const content = [];
  content.push({ type: 'text', text: 'HINNAKIRJA ID-D (vahendid.pid): ' + JSON.stringify(prices.filter(p => p.k === 'kuu').map(p => ({ id: p.id, nimetus: p.nm }))) });
  content.push({ type: 'text', text: 'E-KIRI / KIRJAVAHETUS:\n' + String(text || '(puudub)').slice(0, 60000) });
  let budget = 400000, pdfBytes = 0;
  for (const f of files) {
    if (f.pdfBase64 && f.pdfBase64.length < 25e6 && pdfBytes + f.pdfBase64.length < 20e6) {
      pdfBytes += f.pdfBase64.length;
      content.push({ type: 'text', text: `MANUS (PDF): ${f.name}` });
      content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.pdfBase64 } });
    } else if (f.kl) {
      content.push({ type: 'text', text: `MANUS (kululoend, kollased read): ${f.name}\n` + JSON.stringify(f.kl.rows.map(r => ({ art: r.art, nimetus: r.nm, uhik: r.u, maht: r.q }))) });
    } else if (f.doc && f.doc.text) {
      const t = f.doc.text.slice(0, Math.min(80000, budget)); budget -= t.length;
      content.push({ type: 'text', text: `MANUS (tekst): ${f.name}\n${t}` });
    } else {
      content.push({ type: 'text', text: `MANUS: ${f.name} – sisu ei loetud (${f.note || 'tundmatu vorming'})` });
    }
  }
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 180000);
  const t0 = Date.now();
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    const out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    if (j.stop_reason === 'max_tokens') throw new Error('Tehisaru vastus katkes (liiga pikk) – proovi vähemate manustega');
    const data = extractJson(out);
    if (!data) throw new Error('Vastus ei sisaldanud loetavat JSON-it');
    return { ok: true, data, usage: j.usage, model: j.model, ms: Date.now() - t0, raw: out.slice(0, 20000) };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Aegus (3 min)' : e.message, ms: Date.now() - t0 };
  } finally { clearTimeout(tm); }
}

// Liida tehisaru tulemus reeglipõhisele (tehisaru väärtus võidab, kui see on olemas)
function mergeAi(groups, ai, prices) {
  const ids = new Set(prices.map(p => p.id));
  const arr = v => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined).map(x => typeof x === 'string' ? x : (typeof x === 'object' ? x : String(x))) : (v ? [String(v)] : []);
  const strs = v => arr(v).map(x => typeof x === 'string' ? x : JSON.stringify(x));
  const isoDate = v => { v = String(v || '').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v; const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
  for (const a of arr(ai && ai.paringud)) {
    if (!a || typeof a !== 'object') continue;
    const rh = String(a.rh || '').replace(/\D/g, '').slice(0, 6);
    let g = groups.find(x => x.rh && rh && String(x.rh) === rh);
    if (!g && groups.length === 1 && (!groups[0].rh || !rh)) g = groups[0];
    if (!g) { g = { rh, found: [], sentences: [], links: [], la: 'Töömaa tähistus' }; groups.push(g); }
    if (rh) g.rh = rh;
    for (const k of ['nm', 'kl', 'ki', 'email', 'tl', 'algus']) if (a[k] && typeof a[k] !== 'object') g[k] = String(a[k]).slice(0, 300);
    const dl = isoDate(a.dl); if (dl) g.dl = dl;
    for (const k of ['ku', 'sulg', 'ymbersoit_km']) { const n = +a[k]; if (n > 0 && n < 1000) g[k] = n; }
    if (LA.includes(a.la)) g.la = a.la; else if (!g.la) g.la = 'Töömaa tähistus';
    g.ai = {
      kokkuvote: typeof a.kokkuvote === 'string' ? a.kokkuvote : '', olulised: strs(a.olulised), kysimused: strs(a.kysimused), hoiatused: strs(a.hoiatused),
      vahendid: arr(a.vahendid).filter(v => v && typeof v === 'object' && ids.has(v.pid)).map(v => ({ pid: v.pid, q: Math.max(0, +v.q || 1), m: Math.max(0, +v.m || 1), nm: String(v.nm || '') })),
      kululoend_read: arr(a.kululoend_read).filter(v => v && typeof v === 'object')
    };
    const has = { objekt: 'nm', klient: 'kl', kontaktisik: 'ki', 'e-post': 'email', tellija: 'tl', tähtaeg: 'dl', 'ehitusaeg (kuud)': 'ku', 'sulgemise kestus (kuud)': 'sulg' };
    g.found = (g.found || []).filter(f => { const k = has[(f.match(/^Ei leidnud: (.*)$/) || [])[1]]; return !k || !g[k]; });
  }
  return groups;
}

module.exports = { aiAnalyse, mergeAi, extractJson };
