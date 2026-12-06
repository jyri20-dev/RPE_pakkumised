'use strict';
// Küsimused kliendile: puuduv info ja vastuolud päringu, kululoendi ja dokumentide vahel.
function questions(g, files) {
  const q = [];
  const docs = files.filter(f => f.doc).map(f => f.doc);
  const all = docs.map(d => d.text || '').join('\n');
  const kl = (files.find(f => f.kind === 'kululoend') || {}).kl;
  const sulg = g.sulg || (docs.find(d => d.sulg) || {}).sulg;
  const ku = g.ku;
  const la = g.la;
  const jala = docs.some(d => d.jalakaijad) || /jalakäij/i.test(g.sentences.join(' '));
  const buss = docs.some(d => d.buss) || /ühistransport|buss/i.test(g.sentences.join(' '));

  if (!ku) q.push('Kui kaua kestab ehitus ja millal on planeeritud tööde algus?');
  else q.push('Millal on planeeritud tööde algus? (Talveperiood mõjutab hooldust ja märkide paigaldust.)');
  if (/ümbersõit/.test(la || '') && !sulg) q.push('Kui kauaks tee/sild liikluseks suletakse (ümbersõidu kestus)?');
  if (sulg && ku && sulg < ku) q.push(`Liiklus on suletud kuni ${sulg} kuud, ehitus kestab kuni ${ku} kuud – kas ülejäänud ajaks on vaja ainult töömaa tähistust?`);
  if (jala) q.push('Projekt nõuab jalakäijate ülepääsu kogu ehituse vältel – kes ehitab ajutise ülepääsu (sild/rajatis)? Kas meie pakkumine katab ainult selle tähistuse?');
  if (buss) q.push('Kas lõigul liigub ühistransport? Kas bussipeatusi on vaja ajutiselt ümber tõsta ja kes selle kooskõlastab?');
  if (la === 'Ajutised foorid' && /eesõigus/i.test(g.sentences.join(' '))) q.push('Kas eelistate foore või eesõigusmärke? Võime esitada mõlemad variandid.');
  if (/foor/.test(la || '')) q.push('Kas fooride juures on vaja ka öist valgustust või liikluse reguleerijat tipptundidel?');

  if (kl) {
    for (const r of kl.rows) {
      if (/m2|m²/i.test(r.u) && /märk|tahvel|silt/i.test(r.nm)) q.push(`Rida ${r.art} (${r.nm.split(' – ')[0]}): ühik on m², maht ${r.q}. Kas hind tuleb anda m² kohta või tükihinnana ning kas see sisaldab poste ja vundamente?`);
    }
    // Koguste vastuolud kululoendi ja dokumentide vahel (nt tähispostid 21 vs 23)
    const groups = {};
    for (const r of kl.rows) { const kw = (r.nm.match(/^[A-ZÕÄÖÜa-zõäöüšž]{5,}/) || [])[0]; if (kw && /tk/.test(r.u)) (groups[kw.toLowerCase().slice(0, 8)] = groups[kw.toLowerCase().slice(0, 8)] || []).push(r); }
    for (const [kw, rows] of Object.entries(groups)) {
      const m = new RegExp(kw + '[a-zõäöü]*[^.\\n]{0,60}?(\\d+)\\s*tk', 'i').exec(all);
      const sum = rows.reduce((s, r) => s + (+r.q || 0), 0);
      if (m && +m[1] !== sum) q.push(`Kululoendis on ${rows.map(r => r.art).join(' + ')} kokku ${sum} tk, aga projektis on „${m[0].trim()}“. Kumba kogust arvestada?`);
    }
    if (!kl.rows.some(r => /liikluskorraldusprojekt/i.test(r.nm))) q.push('Kas ajutise liikluskorralduse projekt on olemas või koostame selle meie?');
  }
  if (docs.some(d => d.teed && d.teed.length)) {
    const teed = [...new Set(docs.flatMap(d => d.teed || []))];
    q.push(`Kas ümbersõidumarsruut (teed ${teed.join(', ')}) on juba tellijaga kokku lepitud, või tuleb see meil kooskõlastada?`);
  }
  if (/talihool|lumetõrj/i.test(all)) q.push('Kas ajutise liikluskorralduse alal tuleb tagada ka talihooldus?');
  return [...new Set(q)];
}
module.exports = { questions };
