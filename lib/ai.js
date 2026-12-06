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

async function aiAnalyse({ key, model, text, files, prices }) {
  const content = [];
  content.push({ type: 'text', text: 'HINNAKIRJA ID-D (vahendid.pid): ' + JSON.stringify(prices.filter(p => p.k === 'kuu').map(p => ({ id: p.id, nimetus: p.nm }))) });
  content.push({ type: 'text', text: 'E-KIRI / KIRJAVAHETUS:\n' + String(text || '(puudub)').slice(0, 60000) });
  let budget = 400000;
  for (const f of files) {
    if (f.pdfBase64 && f.pdfBase64.length < 25e6) {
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
      body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 6000, system: SYSTEM, messages: [{ role: 'user', content }] })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    const out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    const m = /\{[\s\S]*\}/.exec(out);
    if (!m) throw new Error('Vastus ei sisaldanud JSON-it');
    const data = JSON.parse(m[0]);
    return { ok: true, data, usage: j.usage, model: j.model, ms: Date.now() - t0, raw: out.slice(0, 20000) };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Aegus (3 min)' : e.message, ms: Date.now() - t0 };
  } finally { clearTimeout(tm); }
}

// Liida tehisaru tulemus reeglipõhisele (tehisaru väärtus võidab, kui see on olemas)
function mergeAi(groups, ai, prices) {
  const ids = new Set(prices.map(p => p.id));
  for (const a of (ai.paringud || [])) {
    let g = groups.find(x => x.rh && a.rh && String(x.rh) === String(a.rh));
    if (!g && groups.length === 1 && (!groups[0].rh || !a.rh)) g = groups[0];
    if (!g) { g = { rh: a.rh || '', found: [], sentences: [], links: [] }; groups.push(g); }
    for (const k of ['rh', 'nm', 'kl', 'ki', 'email', 'tl', 'dl', 'algus']) if (a[k]) g[k] = String(a[k]);
    for (const k of ['ku', 'sulg', 'ymbersoit_km']) if (typeof a[k] === 'number' && a[k] > 0) g[k] = a[k];
    if (LA.includes(a.la)) g.la = a.la;
    g.ai = {
      kokkuvote: a.kokkuvote || '', olulised: a.olulised || [], kysimused: a.kysimused || [], hoiatused: a.hoiatused || [],
      vahendid: (a.vahendid || []).filter(v => ids.has(v.pid)).map(v => ({ pid: v.pid, q: +v.q || 1, m: +v.m || 1, nm: String(v.nm || '') })),
      kululoend_read: a.kululoend_read || []
    };
    g.found = (g.found || []).filter(f => { const k = { objekt: 'nm', klient: 'kl', kontaktisik: 'ki', 'e-post': 'email', tellija: 'tl', tähtaeg: 'dl', 'ehitusaeg (kuud)': 'ku', 'sulgemise kestus (kuud)': 'sulg' }[(f.match(/^Ei leidnud: (.*)$/) || [])[1]]; return !k || !g[k]; });
  }
  return groups;
}

module.exports = { aiAnalyse, mergeAi };
