'use strict';
// Riigihangete register (riigihanked.riik.ee) – hanke üldandmed ja dokumendipakett avaliku API kaudu.
// Lõpp-punktid (rhr-web lehe enda API, sisselogimist ei vaja; vt aruanne – kontrollitud avatud lähtekoodiga
// tööriista järgi, mitte ametliku dokumentatsiooni järgi):
//   GET /rhr/api/public/v1/procurement/<id>/header-info      → referenceNumber, procurementName, contractingAuthorityName, submissionDate…
//   GET /rhr/api/public/v1/procurement/<id>/latest-version   → { value: <versiooni id> }
//   GET /rhr/api/public/v1/proc-vers/<ver>/general-info      → cost, procurementCpvDtos, shortDescription, startDate, endDate
//   GET /rhr/api/public/v1/procurement/<id>/documents-temp-url → { value: "/rhr/api/…" } (ajutine link kõigi dokumentide ZIP-ile)
// <id> on registri sisemine number lingist (#/procurement/11125485/…), mitte viitenumber (318356).
// Kui API muutub või ei vasta, tagastatakse selge teade: ava link brauseris ja lisa failid käsitsi.
const H = require('./http');

const BASE = () => (process.env.RPE_RHR_BASE || 'https://riigihanked.riik.ee').replace(/\/+$/, '');
const API = () => BASE() + '/rhr/api/public/v1';
const MANUAL = 'ava link brauseris („Dokumendid“ → „Laadi kõik alla“) ja lisa failid käsitsi.';

async function getJson(url, signal) {
  const r = await H.getText(url, { signal, headers: { Accept: 'application/json' }, limit: 4e6, maxRedirects: 3 });
  if (r.status === 404) throw H.E('Registris sellist hanget ei leitud (404)', 'RPE_404', { status: 404 });
  if (r.status !== 200) throw H.E('Register vastas HTTP ' + r.status, 'RPE_HTTP', { status: r.status });
  try { return JSON.parse(r.text); } catch (e) { throw H.E('Registri vastus ei olnud JSON (API võis muutuda)', 'RPE_FORMAT'); }
}
const s = v => v === null || v === undefined ? '' : String(v).trim();
const day = v => /^\d{4}-\d{2}-\d{2}/.test(s(v)) ? s(v).slice(0, 10) : '';

// Hanke andmed → loetav tekst (läheb analüüsi ja tehisarule nagu manus)
function infoText(i) {
  return [`RIIGIHANGETE REGISTER – hanke üldandmed`, `Viitenumber: ${i.viitenumber}`, `Hanke nimetus: ${i.nimi}`, `Hankija: ${i.hankija}${i.hankijaKood ? ' (' + i.hankijaKood + ')' : ''}`,
    i.tahtaeg ? `Pakkumuste esitamise tähtaeg: ${i.tahtaeg.replace('T', ' ').slice(0, 16)}` : '', i.maksumus ? `Eeldatav maksumus: ${i.maksumus} €` : '',
    i.algus || i.lopp ? `Lepingu kestus: ${i.algus || '?'} – ${i.lopp || '?'}` : '', i.cpv.length ? `CPV: ${i.cpv.join('; ')}` : '', i.kirjeldus ? `Lühikirjeldus: ${i.kirjeldus}` : '', `Link: ${i.link}`]
    .filter(Boolean).join('\n');
}

// → { olek, teade, info, tekstid: [{ name, text }], pakett?: { url, name } }
async function list(link, ctx = {}) {
  const id = link.id;
  if (!/^\d{5,}$/.test(id || '')) return { olek: 'viga', teade: 'Lingist ei leitud hanke numbrit (#/procurement/<number>/…) – ' + MANUAL };
  let h;
  try { h = await getJson(`${API()}/procurement/${id}/header-info`, ctx.signal); }
  catch (e) { return { olek: 'viga', teade: (e.code === 'RPE_404' ? e.message : 'Riigihangete registrist ei saanud andmeid: ' + H.netMsg(e)) + ' – ' + MANUAL }; }
  const info = { id, viitenumber: s(h.referenceNumber), nimi: s(h.procurementName), hankija: s(h.contractingAuthorityName), hankijaKood: s(h.contractingAuthorityCode),
    tahtaeg: s(h.submissionDate), tahtpaev: day(h.submissionDate), maksumus: null, cpv: [], kirjeldus: '', algus: '', lopp: '', link: link.url };
  const notes = [];
  try {
    const ver = (await getJson(`${API()}/procurement/${id}/latest-version`, ctx.signal)).value;
    if (ver !== undefined && ver !== null) {
      const g = await getJson(`${API()}/proc-vers/${encodeURIComponent(ver)}/general-info`, ctx.signal);
      info.maksumus = typeof g.cost === 'number' ? g.cost : null;
      info.cpv = (Array.isArray(g.procurementCpvDtos) ? g.procurementCpvDtos : []).map(c => [s(c.code), s(c.name)].filter(Boolean).join(' ')).filter(Boolean).slice(0, 10);
      info.kirjeldus = s(g.shortDescription).slice(0, 3000); info.algus = day(g.startDate); info.lopp = day(g.endDate);
    }
  } catch (e) { notes.push('üldinfo osaliselt (' + H.netMsg(e) + ')'); }
  const tekstid = [{ name: `Riigihangete register – RH ${info.viitenumber || id} üldandmed.txt`, text: infoText(info) }];
  let docUrl = '';
  try { const d = await getJson(`${API()}/procurement/${id}/documents-temp-url`, ctx.signal); docUrl = s(d.value); }
  catch (e) { notes.push('dokumentide linki ei saanud: ' + H.netMsg(e)); }
  const head = `RH ${info.viitenumber || id}: ${info.nimi || 'nimetu'}${info.hankija ? ' – ' + info.hankija : ''}`;
  if (!docUrl) return { olek: 'valmis', info, tekstid, failid: [], teade: `${head}. Avalikke dokumente ei saadud${notes.length ? ' (' + notes.join('; ') + ')' : ''} – ${MANUAL}` };
  const url = /^https?:/i.test(docUrl) ? docUrl : BASE() + (docUrl.startsWith('/') ? '' : '/') + docUrl;
  return { olek: 'valmis', info, tekstid, failid: [], pakett: { url, name: `RH ${info.viitenumber || id} hankedokumendid.zip` }, teade: notes.length ? notes.join('; ') : '' };
}

module.exports = { list, infoText };
