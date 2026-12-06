'use strict';
// Esmakäivituse andmed: hinnakiri (kõik hinnad 0 – täida ise), seaded ja kaks näidispakkumist.
const prices = [
  { id: 'lkp', nm: 'Liikluskorralduse projekti koostamine', k: 'tk', p: 0, fix: true },
  { id: 'koo', nm: 'Kooskõlastamine (Transpordiamet, vald)', k: 'tk', p: 0, fix: true },
  { id: 'info', nm: 'Ehitusobjekti infotahvel (paigaldusega)', k: 'tk', p: 0, fix: true },
  { id: 'too', nm: 'Töötund (paigaldus, hooldus, sõiduaeg)', k: 'h', p: 0, fix: true },
  { id: 'km', nm: 'Transport', k: 'km', p: 0, fix: true },
  { id: 'mark', nm: 'Liiklusmärk koos aluse või postiga', k: 'kuu', p: 0 },
  { id: 'yms', nm: 'Ümbersõidu skeemi / eelinfo tahvel', k: 'kuu', p: 0 },
  { id: 'tok', nm: 'Tõkkepiire', k: 'kuu', p: 0 },
  { id: 'vil', nm: 'Vilkur / hoiatustuli', k: 'kuu', p: 0 },
  { id: 'foor', nm: 'Ajutine foorikomplekt (2 foori)', k: 'kuu', p: 0 },
  { id: 'aku', nm: 'Foori akude vahetus / laadimine', k: 'kuu', p: 0 }
];

const settings = {
  firma: 'RPE Liikluskorraldus OÜ',
  allkiri: 'Parimate soovidega,\nHando Hanschmidt\nRPE Liikluskorraldus OÜ\nTel (+372) 646 16 16',
  km: 24,
  kehtivus: 30,
  baas: 'Ranna tee 13, Tabasalu',
  tingimused: 'https://www.rpe.ee/wp-content/uploads/2024/10/Hinnapakkumise-tingimused.pdf',
  domeen: 'rpe.ee',
  ei_sisalda: 'Liikluse reguleerijad\nJalakäijate ajutine sild või rajatis\nPüsivate liiklusmärkide ja piirete paigaldus, kui pole eraldi hinnastatud\nVahendite kahjustused kolmandate isikute poolt'
};

module.exports = { prices, settings };
