'use strict';
// Klientide portaali teenuste kataloog (vastab rpehaldus.ee teenustele ja tehnika rendile).
// Iga teenus: id, nimi, kirjeldus, valjad (lisaküsimused vormil), kordus (kas sobib korduvaks tellimuseks).
// tyyp: tekst | arv | valik | kuupaev | jah
const T = (k, t, extra) => Object.assign({ k, t, tyyp: 'tekst' }, extra);
const N = (k, t, uhik, extra) => Object.assign({ k, t, tyyp: 'arv', uhik }, extra);
const V = (k, t, valikud, extra) => Object.assign({ k, t, tyyp: 'valik', valikud }, extra);
const J = (k, t) => ({ k, t, tyyp: 'jah' });

const TEENUSED = [
  { id: 'haljasala', nimi: 'Haljasalade hooldus', kirjeldus: 'Muru niitmine, õhutamine ja väetamine, trimmerdamine, aia korrastus. Ühekordne või regulaarne.', kordus: true,
    valjad: [N('pindala', 'Ligikaudne pindala', 'm²'), V('tegevus', 'Mida vaja', ['Niitmine', 'Niitmine ja trimmerdamine', 'Õhutamine / väetamine', 'Aia korrastus', 'Muu']), J('korjamine', 'Niidetud rohu äravedu')] },
  { id: 'talihooldus', nimi: 'Talihooldus', kirjeldus: 'Lume eemaldus õuedelt, parklatest, kõnniteedelt ja sissesõitudelt, libeduse tõrje, lume äravedu. Ühekordne või hooajaleping.', kordus: true,
    valjad: [N('pindala', 'Ligikaudne pindala', 'm²'), V('tegevus', 'Mida vaja', ['Lume lükkamine', 'Libeduse tõrje', 'Lume äravedu', 'Kõik kokku']), V('valmidus', 'Valmidus', ['Tööpäevadel', 'Ööpäevaringselt', 'Vajaduse järgi'])] },
  { id: 'tanavapuhastus', nimi: 'Tänavapuhastus ja imurdamine', kirjeldus: 'Tänavate, platside ja parklate imurpuhastus ja survepesu. Hooajaline suurpuhastus või regulaarne hooldus.', kordus: true,
    valjad: [N('pindala', 'Ligikaudne pindala või pikkus', 'm² / m'), V('tegevus', 'Mida vaja', ['Imurpuhastus', 'Survepesu', 'Mõlemad']), V('tyyp', 'Tüüp', ['Hooajaline suurpuhastus', 'Regulaarne hooldus'])] },
  { id: 'teed-pinnas', nimi: 'Teed ja pinnasetööd', kirjeldus: 'Teede ja platside ehitus, teepeenarde taastamine, kaevetööd ja planeerimine, objekti korrastus.',
    valjad: [N('pindala', 'Ligikaudne maht või pindala', 'm² / m³'), V('tegevus', 'Töö liik', ['Tee / plats', 'Teepeenra taastamine', 'Kaevetööd', 'Planeerimine', 'Objekti korrastus']), J('projekt', 'Projekt või joonised olemas')] },
  { id: 'jaatmed', nimi: 'Jäätmete äravedu', kirjeldus: 'Ehitus- ja koristusjäätmete äravedu, ruumide tühjendus, vajadusel laadimisabi.',
    valjad: [V('jaatmeliik', 'Jäätmete liik', ['Ehitusjäätmed', 'Koristusjäätmed', 'Ruumide tühjendus', 'Muu']), N('maht', 'Ligikaudne maht', 'm³'), J('laadimine', 'Vajan laadimisabi')] },
  { id: 'konteiner', nimi: 'Konteinerite rent ja vedu', kirjeldus: 'Multilift-vedu; 15, 20 ja 30 m³ konteinerid.',
    valjad: [V('suurus', 'Konteineri suurus', ['15 m³', '20 m³', '30 m³', 'Ei oska öelda']), N('kogus', 'Konteinerite arv', 'tk', { min: 1, max: 20 }), V('tegevus', 'Mida vaja', ['Rent koos vedudega', 'Täis konteineri äravedu', 'Ainult vedu'])] },
  { id: 'puud', nimi: 'Puude raie ja hooldus', kirjeldus: 'Puude hooldus ja kokkulepitud raie, okste ja tüvede äravedu.',
    valjad: [N('arv', 'Puude arv', 'tk', { min: 1, max: 500 }), N('korgus', 'Ligikaudne kõrgus', 'm'), V('tegevus', 'Mida vaja', ['Raie', 'Hooldus / kärpimine', 'Raie ja äravedu']), J('juurdepaas', 'Puu juurde pääseb tehnikaga')] },
  { id: 'postiaugud', nimi: 'Postiaukude puurimine', kirjeldus: 'Augud aiapostidele ja istutamiseks. Tehnika koos operaatoriga.',
    valjad: [N('arv', 'Aukude arv', 'tk', { min: 1, max: 5000 }), N('labimoot', 'Läbimõõt', 'mm'), N('sugavus', 'Sügavus', 'cm')] },
  { id: 'rammimine', nimi: 'Postide rammimine', kirjeldus: 'Puit- ja metallpostide rammimine maasse. Ramm ja operaator koos.',
    valjad: [N('arv', 'Postide arv', 'tk', { min: 1, max: 5000 }), V('materjal', 'Posti materjal', ['Puit', 'Metall', 'Muu']), N('labimoot', 'Posti läbimõõt', 'mm')] },
  { id: 'ohutu-too', nimi: 'Ohutu töö teel', kirjeldus: 'Tee äärte puhastus, niitmine ja puutööd koos TMA (liikluskorralduse) autoga, mis kaitseb töötajaid.',
    valjad: [V('tegevus', 'Töö liik', ['Tee ääre puhastus', 'Niitmine', 'Puutööd', 'Muu']), N('pikkus', 'Teelõigu pikkus', 'm'), J('tma', 'Vajan TMA autot')] },
  { id: 'tehnika', nimi: 'Tehnika rent (koos operaatoriga)', kirjeldus: 'Avant 640 / 760i / 860i mini-laadur (tõstevõime 1 100–1 900 kg), Raideri muruniiduk, postirammija.', tehnika: true,
    valjad: [V('masin', 'Masin', ['Avant 640', 'Avant 760i', 'Avant 860i', 'Raideri muruniiduk', 'Postirammija', 'Ei oska öelda']), N('kestus', 'Ligikaudne kestus', 'h / päeva'), V('uhik', 'Kestuse ühik', ['tundi', 'päeva'])] },
  { id: 'muu', nimi: 'Muu / ei oska öelda', kirjeldus: 'Kirjelda soovi, soovitame sobiva lahenduse.', valjad: [] }
];
const BY_ID = new Map(TEENUSED.map(t => [t.id, t]));

// Staatused (klient näeb tekste; sisemine võti ei muutu)
const STAATUSED = { uus: 'Vastuvõetud', kinnitatud: 'Kinnitatud', toos: 'Töös', tehtud: 'Tehtud', tuhistatud: 'Tühistatud', tagasi: 'Ei saa teha' };
const KORDUSED = { ei: 'Ühekordne', nadal: 'Iga nädal', kaks: 'Iga 2 nädala tagant', kuu: 'Kord kuus', ajutine: 'Hooaja jooksul vastavalt vajadusele' };
const KORDUS_PAEVI = { nadal: 7, kaks: 14, kuu: 30 };

// Vormi väljade puhastamine ja kontroll teenuse kirjelduse järgi
function cleanFields(teenus, raw) {
  const out = {}; raw = raw && typeof raw === 'object' ? raw : {};
  for (const f of teenus.valjad) {
    let v = raw[f.k];
    if (f.tyyp === 'jah') out[f.k] = v === true || v === 'jah';
    else if (f.tyyp === 'arv') { if (v === '' || v == null) continue; const n = Number(String(v).replace(',', '.')); if (!Number.isFinite(n) || n < (f.min ?? 0) || n > (f.max ?? 1e9)) throw Object.assign(new Error(`Vigane väärtus: ${f.t}`), { code: 400 }); out[f.k] = n; }
    else if (f.tyyp === 'valik') { if (v == null || v === '') continue; v = String(v); if (!f.valikud.includes(v)) throw Object.assign(new Error(`Vigane valik: ${f.t}`), { code: 400 }); out[f.k] = v; }
    else { v = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300); if (v) out[f.k] = v; }
  }
  return out;
}

// Korduva tellimuse käigud: alates → kuni iga N päeva tagant (max 120)
function visits(algus, lopp, intervall) {
  const out = []; const day = 864e5;
  let t = Date.parse(algus + 'T00:00:00Z'); const end = Date.parse(lopp + 'T00:00:00Z');
  if (!Number.isFinite(t) || !Number.isFinite(end) || end < t) return out;
  for (; t <= end && out.length < 120; t += intervall * day) out.push({ kuup: new Date(t).toISOString().slice(0, 10), staatus: 'ootel', markus: '' });
  return out;
}

module.exports = { TEENUSED, BY_ID, STAATUSED, KORDUSED, KORDUS_PAEVI, cleanFields, visits };
