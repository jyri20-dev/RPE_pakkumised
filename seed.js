'use strict';
// Esmakäivituse andmed: hinnakiri (kõik hinnad 0 – täida ise), seaded ja kaks näidispakkumist.
// fix = põhiread rea 70901 arvutuses; k: kuu = rent €/tk/kuu (pakkumise „Rendivahendid“),
// tk/h/km = ühekordne teenus (pakkumise „Lisateenused“). vt = märksõnad (regex), millega kliendi
// kululoendi sama ühikuga rida saab selle hinna automaatselt (nt „Tähispost“, tk).
const prices = [
  { id: 'lkp', nm: 'Liikluskorralduse projekti (skeemi) koostamine', k: 'tk', p: 0, fix: true },
  { id: 'koo', nm: 'Kooskõlastamine (Transpordiamet, KOV)', k: 'tk', p: 0, fix: true },
  { id: 'info', nm: 'Ehitusobjekti infotahvel 595a (valmistamine ja paigaldus)', k: 'tk', p: 0, fix: true },
  { id: 'too', nm: 'Töötund (paigaldus, hooldus, sõiduaeg)', k: 'h', p: 0, fix: true },
  { id: 'km', nm: 'Transport (sõiduk + haagis)', k: 'km', p: 0, fix: true },
  { id: 'mark', nm: 'Ajutine liiklusmärk koos aluse või postiga', k: 'kuu', p: 0 },
  { id: 'yms', nm: 'Ümbersõidu skeemi / eelinfo tahvel', k: 'kuu', p: 0 },
  { id: 'tok', nm: 'Tõkkepiire / tõkestustahvel 684 alusel', k: 'kuu', p: 0 },
  { id: 'ptah', nm: 'Püsttähis 686 alusel', k: 'kuu', p: 0 },
  { id: 'vil', nm: 'Vilkur / hoiatustuli', k: 'kuu', p: 0 },
  { id: 'foor', nm: 'Ajutine foorikomplekt (2 foori)', k: 'kuu', p: 0 },
  { id: 'aku', nm: 'Foori akude vahetus / laadimine', k: 'kuu', p: 0 },
  { id: 'reg', nm: 'Liiklusreguleerija (töötund)', k: 'h', p: 0 },
  { id: 'tma', nm: 'TMA-haagis / nooltahvliga hoiatustõke koos juhiga (vahetus)', k: 'tk', p: 0 },
  { id: 'maj', nm: 'Majutus ja päevaraha (inimene/öö)', k: 'tk', p: 0 },
  { id: 'ptp', nm: 'Tähispost (püsiv), tarne ja paigaldus', k: 'tk', p: 0, vt: 'tähispost' },
  // püsimärgid tekstiga (nt kululoendi rida 70102 „Tekstiline juhatusmärk … m2“) – hind ruutmeetri kohta
  { id: 'pmk', nm: 'Püsimärk tekstiga / juhatusmärk (valmistamine ja paigaldus)', k: 'm2', p: 0, vt: 'juhatusmärk|tekstiline|tekstiga|püsimärk|püsiv\\w* (liiklus)?märk|suunaviit|teeviit' }
];

const settings = {
  firma: 'RPE Liikluskorraldus OÜ',
  allkiri: 'Parimate soovidega,\nHando Hanschmidt\nRPE Liikluskorraldus OÜ\nTel (+372) 646 16 16',
  km: 24,
  kehtivus: 30,
  baas: 'Ranna tee 13, Tabasalu',
  tingimused: 'https://www.rpe.ee/wp-content/uploads/2024/10/Hinnapakkumise-tingimused.pdf',
  domeen: 'rpe.ee',
  ei_sisalda: 'Liikluse reguleerijad\nJalakäijate ajutine sild või rajatis\nAjutiste möödasõiduteede ja rajatiste ehitus ning talihooldus\nPüsivate liiklusmärkide ja piirete paigaldus, kui pole eraldi hinnastatud\nVahendite kahjustused kolmandate isikute poolt'
};

module.exports = { prices, settings };
