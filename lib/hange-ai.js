'use strict';
// Hanke ülevaate tehisaru (v2): kaks paralleelset kõnet sunnitud tööriistaga (A = ülevaade, B = kohustused),
// süsteemiviip + näidisvastus (lib/hange-naide.json), rakenduse faktid, kordused, vahemälu, kontroll (tsitaadid, numbrid).
// Rakendus arvutab pindalad, summad ja valemid ise – tehisaru annab tekstid ja dokumentidest leitud faktid.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PROMPT_VERSION = 'hange-v3.0';
const NAIDE = JSON.parse(fs.readFileSync(path.join(__dirname, 'hange-naide.json'), 'utf8'));
const VIIP = fs.readFileSync(path.join(__dirname, 'hange-viip.txt'), 'utf8');
const GRUPID = ['Põhitöö', 'Niitmine', 'Materjalid ja kvaliteet', 'Prügi ja jäätmed', 'Puud, põõsad, lehed', 'Ohutus ja teavitamine', 'Tähtajad ja etapid', 'Tähtajad', 'Järelevalve ja aruandlus', 'Maksmine ja garantii', 'Muud kohustused'];

const PAIR = { type: 'array', items: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 2 } };
const TOOL_A = {
  name: 'hanke_ylevaade', description: 'Hanke ülevaate tekstid ja dokumentidest leitud faktid Exceli/PDF-i jaoks (kõik peale kohustuste)',
  input_schema: {
    type: 'object', required: ['pealkiri', 'allikas', 'kokkuvote', 'pohiandmed', 'esitada', 'riskid', 'mahud', 'tahtajad', 'masinad_nb', 'referentsid', 'tehnika', 'kusimused'],
    properties: {
      pealkiri: { type: 'string' }, allikas: { type: 'string' }, kokkuvote: { type: 'string' }, liik: { type: 'string' },
      mahud: PAIR, tahtajad: PAIR, hinnastamine: PAIR, hinda_sisse: PAIR,
      pohiandmed: PAIR, esitada: PAIR,
      riskid: { type: 'array', items: { type: 'object', required: ['tekst', 'tsitaat'], properties: { tekst: { type: 'string' }, tsitaat: { type: 'string' } } } },
      osad: { type: 'array', items: { type: 'object', required: ['osa', 'nimi'], properties: { osa: { type: 'string' }, nimi: { type: 'string' }, prygikastid: { type: ['integer', 'null'] }, paviljonid: { type: ['integer', 'null'] } } } },
      sagedus_allikas: { type: 'string' }, sagedus: PAIR,
      eeldused: { type: 'object', properties: {
        kordi: { type: 'array', items: { type: 'object', required: ['klass', 'n'], properties: { klass: { type: 'string', enum: ['I', 'II', 'III', 'IV', 'V'] }, n: { type: 'integer' }, selgitus: { type: 'string' }, hinna_markus: { type: 'string' } } } },
        tootlikkus: { type: 'array', items: { type: 'object', required: ['klass', 'ha_h'], properties: { klass: { type: 'string', enum: ['I', 'II', 'III', 'IV', 'V'] }, ha_h: { type: 'number' }, selgitus: { type: 'string' } } } },
        trimm_osa: { type: 'number' }, nadalaid: { type: 'integer' }, nadalaid_selgitus: { type: 'string' }, niiduk_h_nadalas: { type: 'number' } } },
      masinad_nb: { type: 'string' }, tehnika_osad: PAIR, referentsid: PAIR, tehnika: PAIR,
      hind: { type: 'object', properties: { prygikastid_kordi: { type: 'integer' }, prygikastid_markus: { type: 'string' },
        lisaread: { type: 'array', items: { type: 'object', required: ['osa', 'too', 'kogus', 'kordi'], properties: { osa: { type: 'string' }, too: { type: 'string' }, kogus: { type: 'number' }, kordi: { type: 'number' }, markus: { type: 'string' }, enne: { type: 'string' } } } } } },
      kusimused: { type: 'array', items: { type: 'string' } },
    },
  },
};
const TOOL_B = {
  name: 'hanke_kohustused', description: 'Kõik töövõtja kohustused teemade kaupa (üks rida teema kohta)',
  input_schema: { type: 'object', required: ['kohustused'], properties: { kohustused: { type: 'array', items: { type: 'object', required: ['grupp', 'teema', 'noue', 'allikas'],
    properties: { grupp: { type: 'string', enum: GRUPID }, teema: { type: 'string' }, noue: { type: 'string' }, allikas: { type: 'string' }, tahendus: { type: 'string' }, tsitaat: { type: 'string' } } } } } },
};

const SYSTEM = VIIP.replace('{EXAMPLE_JSON}', JSON.stringify(NAIDE));

// Rakenduse kontrollitud faktid tehisarule
function factsBlock(S, Y) {
  const I = S.info || {}; const kl = S.mahud.klassid;
  const pind = {}, ha = {}, nii = {};
  kl.forEach((k, i) => { const key = (/Osa\s*\d+/i.exec(k.osa) || [k.osa])[0]; pind[key] = Object.fromEntries(['I', 'II', 'III', 'IV', 'V'].filter(c => k[c]).map(c => [c, k[c]])); ha[key] = Math.round(['I', 'II', 'III', 'IV', 'V'].reduce((t, c) => t + (k[c] || 0), 0) / 1e3) / 10; if (S.hinnang && S.hinnang[i]) nii[key] = S.hinnang[i].niidukid; });
  return {
    hange: { nimi: I.nimi || S.teema || '', rhr: I.id || '', viitenumber: I.viitenumber || '', hankija: I.hankija || '', hankija_kood: I.hankijaKood || '', tahtaeg: I.tahtaeg || '', maksumus: I.maksumus || null, cpv: I.cpv || [], link: I.link || '' },
    osad: S.osad, pindalad_m2: pind, kokku_ha: ha, hooaeg_paevi: S.hooaegPaevi || null, aastaid: Y,
    sagedus_reeglitest: Object.fromEntries(Object.entries(S.sagedusKlass).map(([k, v]) => [k, v.how + (v.n ? `; arvestuses ${v.n}` : '')])),
    niidukid_tipp: nii, prygikastid: S.fakt.prygikastid, paviljonid: S.fakt.paviljonid, paviljonide_osa: S.fakt.paviljonOsa, ohtlikud_puud_osa_aastas: S.fakt.ohtlikudPuud,
    max_mass_t: S.fakt.maxTonni, tostuk: S.fakt.tostukEi ? 'ei nähta ette' : '', registri_andmed: S.pohi,
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function callTool({ key, model, user, tool, maxTokens, timeoutMs }) {
  const base = String(process.env.RPE_AI_BASE || 'https://api.anthropic.com').replace(/\/+$/, '');
  let extra = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(base + '/v1/messages', {
        method: 'POST', signal: ctl.signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: maxTokens, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
          tools: [tool], tool_choice: { type: 'tool', name: tool.name }, messages: [{ role: 'user', content: user + extra }] }),
      });
      const j = await r.json().catch(() => ({}));
      if ([429, 500, 502, 503, 529].includes(r.status) && attempt < 2) { const ra = +r.headers.get('retry-after'); await sleep(ra > 0 ? Math.min(ra, 30) * 1000 : [2000, 8000][attempt]); continue; }
      if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
      const use = (j.content || []).find(c => c.type === 'tool_use' && c.name === tool.name);
      if (j.stop_reason === 'max_tokens' && !extra) { extra = '\n\nLühenda: noue ≤ 160 märki, tahendus ≤ 100 märki, tekstid kokku võtta.'; continue; }
      if (!use || !use.input) throw new Error('tehisaru ei täitnud tööriista ' + tool.name);
      return use.input;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`aegus (${Math.round(timeoutMs / 1000)} s)`);
      throw e;
    } finally { clearTimeout(tm); }
  }
  throw new Error('tehisaru ei vastanud (kordused otsas)');
}

// ---------- kontroll ----------
const nz = s => String(s || '').toLowerCase().replace(/[„“”"«»]/g, '"').replace(/[–—‑]/g, '-').replace(/\s+/g, ' ').trim();
function checkAi(ai, S, allText, flags) {
  const doc = nz(allText);
  const q = (row, where) => { if (row.tsitaat && !doc.includes(nz(row.tsitaat))) { row.kontroll = true; flags.push(`${where}: tsitaati ei leitud dokumendist („${String(row.tsitaat).slice(0, 60)}…“)`); } };
  (ai.riskid || []).forEach((r, i) => q(r, 'Risk ' + (i + 1)));
  (ai.kohustused || []).forEach(r => q(r, 'Kohustus „' + r.teema + '“'));
  (ai.kohustused || []).forEach(r => { if (!GRUPID.includes(r.grupp)) r.grupp = /materjal|kvaliteet/i.test(r.grupp) ? 'Materjalid ja kvaliteet' : /garantii|maks|trahv/i.test(r.grupp) ? 'Maksmine ja garantii' : /tähtaeg|etapp|ajagraafik|luba|kooskõlast/i.test(r.grupp) ? 'Tähtajad ja etapid' : /põhitöö|töö maht|teostus/i.test(r.grupp) ? 'Põhitöö' : /puu|leh|põõs/i.test(r.grupp) ? 'Puud, põõsad, lehed' : /prüg|jäät/i.test(r.grupp) ? 'Prügi ja jäätmed' : /ohut|teavit|kindlust/i.test(r.grupp) ? 'Ohutus ja teavitamine' : /järelev|aruand/i.test(r.grupp) ? 'Järelevalve ja aruandlus' : /niit/i.test(r.grupp) ? 'Niitmine' : 'Muud kohustused'; });
  // kordi peavad jääma dokumendi vahemikku
  const E = ai.eeldused || {};
  for (const k of E.kordi || []) {
    const f = S.sagedusKlass[k.klass]; const m = f && /\((\d+)–(\d+) korda\)/.exec(f.how);
    if (m && (k.n < +m[1] || k.n > +m[2])) { flags.push(`Kordi ${k.klass} ${k.n} ei sobi (lubatud ${m[1]}–${m[2]}) – kasutatud ${f.n}`); k.n = f.n; }
    else if (f && f.n && !m && Math.abs(k.n - f.n) > Math.max(1, f.n * 0.25)) { flags.push(`Kordi ${k.klass} ${k.n} erineb dokumendist (${f.how}) – kasutatud ${f.n}`); k.n = f.n; }
  }
  for (const t of E.tootlikkus || []) if (!(t.ha_h >= 0.1 && t.ha_h <= 3)) { flags.push(`Tootlikkus ${t.klass} ${t.ha_h} ha/h ei sobi – kasutatud vaikeväärtus`); t.ha_h = { I: 0.4, II: 0.5, III: 0.7, IV: 1, V: 1 }[t.klass] || 0.5; }
  if (E.trimm_osa !== undefined && !(E.trimm_osa >= 0 && E.trimm_osa <= 1)) { flags.push('Trimmerdamise osa ei sobi – kasutatud 40%'); E.trimm_osa = 0.4; }
  for (const o of ai.osad || []) {
    const rb = S.fakt.prygikastid[o.osa];
    if (rb && o.prygikastid && o.prygikastid !== rb) { flags.push(`${o.osa}: prügikaste ${o.prygikastid}, dokumendis ${rb} – kasutatud ${rb}`); o.prygikastid = rb; }
    if (o.paviljonid && !/paviljon/i.test(allText)) { flags.push(`${o.osa}: paviljone dokumendis pole – rida eemaldatud`); o.paviljonid = null; }
  }
  // registri faktid: tähtaeg ja maksumus
  const I = S.info || {};
  for (const p of ai.pohiandmed || []) {
    if (/tähtaeg/i.test(p[0]) && I.tahtaeg) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(I.tahtaeg); if (m && !p[1].includes(`${m[3]}.${m[2]}.${m[1]}`)) flags.push(`Pakkumuse tähtaeg tehisarult („${p[1]}“) erineb registrist (${m[3]}.${m[2]}.${m[1]})`); }
    if (/maksumus/i.test(p[0]) && I.maksumus) { const n = String(I.maksumus).replace(/\.0+$/, ''); if (!p[1].replace(/\s/g, '').includes(n)) flags.push(`Eeldatav maksumus tehisarult („${p[1]}“) erineb registrist (${I.maksumus} €)`); }
  }
  return ai;
}

// v1 väljad PDF-ile (stringid)
function compat(ai) {
  ai.ok = true;
  ai.mahud = ai.mahud || []; ai.tahtajad = ai.tahtajad || []; ai.hinda_sisse = ai.hinda_sisse || [];
  ai.kvalifikatsioon = (ai.referentsid || []).map(x => x[0] + ': ' + x[1]);
  ai.tehnikaR = ai.tehnika || [];
  ai.tehnikaStr = (ai.tehnika || []).map(x => x[0] + ': ' + x[1]);
  ai.riskidStr = (ai.riskid || []).map(r => r.tekst);
  return ai;
}

async function aiOverview({ key, model, S, docs, Y, cacheDir, timeoutMs }) {
  const docsText = docs.map(d => `### ${d.name}\n${d.text}`).join('\n\n').slice(0, 200000);
  const facts = factsBlock(S, Y);
  const user = `<rakenduse_faktid>\n${JSON.stringify(facts)}\n</rakenduse_faktid>\n${S.paring ? `<kusimus>${S.paring}</kusimus>\n` : ''}<dokumendid>\n${docsText}\n</dokumendid>\n`;
  const hash = crypto.createHash('sha1').update(PROMPT_VERSION + (model || '') + user).digest('hex');
  const cf = cacheDir ? path.join(cacheDir, hash + '.json') : null;
  if (cf && fs.existsSync(cf) && Date.now() - fs.statSync(cf).mtimeMs < 24 * 3600e3) { try { const c = JSON.parse(fs.readFileSync(cf, 'utf8')); c.vahemalust = true; return c; } catch (e) { /* uuesti */ } }
  const to = timeoutMs || +process.env.RPE_AI_TIMEOUT_MS || 180000;
  const [A, B] = await Promise.allSettled([
    callTool({ key, model, user: user + 'Täida ainult tööriist hanke_ylevaade.', tool: TOOL_A, maxTokens: 8000, timeoutMs: to }),
    callTool({ key, model, user: user + 'Täida ainult tööriist hanke_kohustused.', tool: TOOL_B, maxTokens: 12000, timeoutMs: to }),
  ]);
  if (A.status === 'rejected' && B.status === 'rejected') return { ok: false, error: A.reason.message + (B.reason.message !== A.reason.message ? '; ' + B.reason.message : '') };
  const flags = [];
  const ai = Object.assign({}, A.status === 'fulfilled' ? A.value : {}, B.status === 'fulfilled' ? { kohustused: B.value.kohustused || [] } : {});
  if (A.status === 'rejected') flags.push('Tehisaru ülevaate osa ebaõnnestus (' + A.reason.message + ') – need lehed on reeglite järgi.');
  if (B.status === 'rejected') flags.push('Tehisaru kohustuste osa ebaõnnestus (' + B.reason.message + ') – Kohustused on reeglite järgi.');
  ai.osaline = A.status === 'rejected' || B.status === 'rejected';
  checkAi(ai, S, docsText, flags);
  ai.flags = flags;
  compat(ai);
  if (cf && !ai.osaline) { try { fs.mkdirSync(cacheDir, { recursive: true }); fs.writeFileSync(cf, JSON.stringify(ai)); } catch (e) { /* vahemälu pole kohustuslik */ } }
  return ai;
}

module.exports = { aiOverview, checkAi, factsBlock, TOOL_A, TOOL_B, SYSTEM, PROMPT_VERSION, GRUPID };
