'use strict';
// Küsimused kliendile: ainult see, mis on päringust, kululoendist ja dokumentidest puudu või vastuoluline.
// questionList() tagastab [{ id, ids?, text }] (id = teema, nt 'kestus', 'lahendus'); questions() ainult tekstid.

const WINTER = [11, 12, 1, 2];
const MONTHS = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const fmt = n => String(n).replace('.', ',');
// Kas ehitusperiood ulatub talve (nov–veebr)? Teadmata algusega: ainult kui kestus ≥ 8 kuud.
function spansWinter(algus, ku) {
  ku = +ku || 0; if (!ku) return false;
  let mo = 0;
  if (algus) {
    let m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(algus); if (m) mo = +m[2];
    m = /^([a-zõäöü]+) (\d{4})$/.exec(algus); if (m) mo = MONTHS.indexOf(m[1]) + 1;
  }
  if (!mo) return ku >= 8;
  for (let k = 0; k < Math.ceil(ku); k++) if (WINTER.includes(((mo - 1 + k) % 12) + 1)) return true;
  return false;
}

function questionList(g, files) {
  files = files || [];
  const q = [];
  const add = (id, text, ids) => { if (!q.some(x => x.id === id)) q.push(ids ? { id, ids, text } : { id, text }); };
  const docs = files.filter(f => f.doc).map(f => f.doc);
  const all = docs.map(d => d.text || '').join('\n');
  const kl = (files.find(f => f.kind === 'kululoend') || {}).kl;
  const any = k => !!g[k] || docs.some(d => d[k]);
  const sentAll = (g.sentences || []).join(' ');
  const sulg = g.sulg || (docs.find(d => d.sulg) || {}).sulg;
  const ku = g.ku;
  const las = [g.la, g.la_lisa, ...docs.flatMap(d => [d.la, d.la_lisa])].filter(Boolean);
  const la = g.la && g.la !== 'Töömaa tähistus' ? g.la : ((docs.find(d => d.la) || {}).la || g.la);
  // Vanemad analüüsi tulemused (ilma la_kindel väljata): lahendus on teada, kui see pole vaikeväärtus
  const kindel = g.la_kindel !== undefined ? g.la_kindel || docs.some(d => d.la) : (la && la !== 'Töömaa tähistus');
  const closure = las.includes('Sulgemine ja ümbersõit');
  const foor = las.includes('Ajutised foorid');
  const ees = las.includes('Eesõigusmärgid');
  const teed = [...new Set(docs.flatMap(d => d.teed || []))];
  const tl = g.tl || (docs.find(d => d.tl) || {}).tl || '';

  // Üldandmed
  if (!g.nm && !g.rh && !g.aadress) add('objekt', 'Palun täpsustage objekti nimetus ja asukoht (aadress või tee nr ja km).');
  if (!g.dl) add('tahtaeg', 'Mis kuupäevaks ootate meie hinnapakkumist?');
  if (!ku && !g.algus) add('kestus', 'Milline on ehitustööde planeeritud kestus ja eeldatav algusaeg?', ['kestus', 'algus']);
  else if (!ku) add('kestus', `Kui kaua ehitustööd kestavad (tööde algus ${g.algus})? Vahendite rendi arvestame kestuse järgi.`);
  else if (!g.algus) add('algus', `Millal on tööde algus planeeritud (vähemalt kuu ja aasta)? Ehitus kestab ${fmt(ku)} kuud – talveperiood mõjutab vahendite hooldust ja hinda.`);

  // Liikluskorralduse lahendus
  if (!kindel) add('lahendus', 'Milline on liikluskorralduse põhimõte: kas tee/tänav suletakse ja liiklus suunatakse ümbersõidule või jääb liiklus avatuks (vahelduv liiklus ühel sõidurajal fooride või eesõigusmärkidega, töömaa tähistus)?');
  const ajutineSkeem = files.some(f => f.skeem?.length && /(?:ajutine|ehitusaegne).*skeem/i.test(f.name));
  if (closure && !ajutineSkeem && docs.some(d => d.ymbersoit_km) && kl?.rows.some(r => /^70901/.test(r.art))) add('ajutised_margid', 'Palun saatke ehitusaegse liikluskorralduse ja ümbersõidu märgiskeem või kinnitatud märkide loend koos koguste ja kasutusajaga.');
  if (closure && !sulg && !any('etapid')) add('sulg', 'Kui kauaks tee liiklusele suletakse (sulgemise kestus nädalates või kuudes)?');
  if (closure && !g.ymb_tee && !g.ymbersoit_km && !docs.some(d => d.ymbersoit_km) && !teed.length && g.lkp !== 'olemas')
    add('ymbersoit', 'Kas ümbersõidu marsruut on ette nähtud (millised teed/tänavad ja ligikaudne pikkus)? Sellest sõltub suunamärkide ja infotahvlite arv.');
  if (la === 'Sulgemine ja ümbersõit' && sulg && ku && sulg < ku && !g.la_lisa && !any('etapid'))
    add('faasid', `Liiklus on suletud kuni ${fmt(sulg)} kuud, ehitus kestab ${fmt(ku)} kuud – kuidas on liiklus korraldatud ülejäänud ajal (ainult töömaa tähistus, vahelduv liiklus fooride või eesõigusmärkidega)?`);
  if (foor && ees) add('variandid', 'Kas eelistate ajutisi foore või eesõigusmärke? Võime pakkuda mõlemad variandid eraldi hinnaga.');
  if (foor) add('foor', 'Fooride hinnastamiseks: kui pikk on ühe sõidurajaga lõik ja kas foorid peavad töötama ööpäevaringselt kogu ehitusaja?');
  if (any('moodasoit')) {
    const gab = (docs.find(d => d.gabariit) || {}).gabariit || ((/gabariit[^.\d]{0,40}(\d+(?:[.,]\d+)?)\s*m\b/i.exec(sentAll) || [])[1]);
    add('moodasoit', `Kas ajutise möödasõidu (rajatise${gab ? ', gabariit ' + fmt(gab) + ' m' : ''}) ehitab peatöövõtja ja meie pakkumine hõlmab ainult selle liikluskorraldust (märgid, ${foor || ees ? 'foorid/eesõigusmärgid, ' : ''}piirded, vilkurid)?`);
  }

  // Liiklejad ja tööaeg
  if (any('jalakaijad') && !any('jalakaijad_lahendus'))
    add('jalakaijad', 'Kuidas tuleb tagada jalakäijate (ja jalgratturite) liikumine ehituse ajal – kas ajutise läbipääsu/ülekäigu rajab peatöövõtja või kuulub selle tähistus ja piirded meie pakkumisse?');
  if (any('buss') && !any('buss_lahendus'))
    add('buss', 'Kas lõigul olevad bussipeatused tuleb ajutiselt ümber tõsta või sulgeda ja kes kooskõlastab muudatused ühistranspordi korraldajaga? Kas ajutised peatused kuuluvad meie pakkumisse?');
  if (any('oo')) add('oo', 'Mitu öist vahetust on planeeritud ja kas ajutised märgid ja piirded tuleb iga vahetuse järel paigaldada ning eemaldada?');
  if (any('reguleerijad')) add('reguleerija', 'Mitu päeva ja mitu liikluse reguleerijat on vaja (tööaeg päevas)? Reguleerimise arvestame tunnihinnaga.');
  if (!any('talv') && spansWinter(g.algus, ku) && !/talihool|lumetõrj/i.test(all))
    add('talv', 'Ehitusperiood jääb osaliselt talve – kas ajutise liikluskorralduse vahendite talihooldus (lumest puhastamine) kuulub meie pakkumisse või teeb seda peatöövõtja?');

  // Kululoend: ühikud ja koguste vastuolud
  if (kl) {
    for (const r of kl.rows) {
      if (/m2|m²/i.test(r.u) && /märk|tahvel|silt/i.test(r.nm)) add('m2:' + r.art, `Rida ${r.art} (${r.nm.split(' – ')[0]}): ühik on m², maht ${r.q}. Kas hind tuleb anda m² kohta või tükihinnana ning kas see sisaldab poste ja vundamente?`);
    }
    // Koguste vastuolud kululoendi ja dokumentide vahel (nt tähispostid 21 vs 23)
    const groups = {};
    for (const r of kl.rows) { const kw = (r.nm.match(/^[A-ZÕÄÖÜa-zõäöüšž]{5,}/) || [])[0]; if (kw && /tk/.test(r.u)) (groups[kw.toLowerCase().slice(0, 8)] = groups[kw.toLowerCase().slice(0, 8)] || []).push(r); }
    for (const [kw, rows] of Object.entries(groups)) {
      const m = new RegExp(kw + '[a-zõäöü]*[^.\\n]{0,60}?(\\d+)\\s*tk', 'i').exec(all);
      const sum = rows.reduce((s, r) => s + (+r.q || 0), 0);
      if (m && +m[1] !== sum) add('kogus:' + kw, `Kululoendis on ${rows.map(r => r.art).join(' + ')} kokku ${sum} tk, aga projektis on „${m[0].trim()}“. Kumba kogust arvestada?`);
    }
  }
  // Liikluskorralduse projekt: küsi ainult siis, kui sellest pole kuskil juttu
  const lkpKnown = g.lkp || docs.some(d => d.lkp) || (kl && kl.rows.some(r => /liikluskorraldusprojekt|liikluskorralduse projekt/i.test(r.nm)));
  if (!lkpKnown) add('lkp', `Kas ajutise liikluskorralduse projekt (skeem) on olemas või koostame selle meie ja kooskõlastame ${/transpordiamet/i.test(tl) ? 'Transpordiametiga' : 'tee omanikuga'}?`);
  if (teed.length && closure && !/kooskõlastused hangib töövõtja|ümbersuunamisega seotud kooskõlastused/i.test(all))
    add('ymbersoit_kooskolastus', `Kas ümbersõidumarsruut (teed ${teed.join(', ')}) on tellijaga juba kokku lepitud või tuleb see meil kooskõlastada?`);
  return q;
}
function questions(g, files) { return [...new Set(questionList(g, files).map(x => x.text))]; }
module.exports = { questions, questionList, spansWinter };
