'use strict';
// Keila linna kõnni- ja kergliiklusteede talihoolduse tööjaotus (Keila_konniteede_toojaotus_uuendatud.pdf, ST3, objektid 1–55 + lisatud).
// Rida: [nr, kõnnitee / kergliiklustee, masin / märkus (nagu PDF-is), laius m, märkus]
const KIRJELDUS = 'Keila linna kõnni- ja kergliiklusteede talihoolduse kaart, millel on hooldatavad teed visuaalselt eristatud nende hooldamiseks kasutatava tehnika järgi. Eesmärk: lihtsustada igapäevast töökorraldust, jagada tööülesandeid masinajuhtidele ning kontrollida hooldatavaid piirkondi. Värvid: roheline – džiip, punane – Hako / Avant, kollane – segatöö või täpsustada. Allikas: AH296053, p 2.3 ja käsitsi tehtud märkmed. Laius on arvutuslik keskmine; kitsastel lõikudel kontrollida masina läbipääsu, vajadusel käsitöö.';
const READ = [
  [1, 'Keskväljaku piirkond', 'Džiip', 2.5, 'Kuni Haapsalu mnt, Paldiski mnt, Pae tn ja Tallinna mnt alguseni ning raudtee ülesõiduni'],
  [2, 'Linnavalitsuse esine kõnnitee', 'Džiip', 5, 'Puhastada 5 m laiuselt, hoone ja kõnnitee vahele valli jätta ei tohi; lipumastide vahelt ei pea koristama'],
  [3, 'Haapsalu mnt', 'Džiip', 2.5, ''], [4, 'Paldiski mnt', 'Džiip', 2.5, ''], [5, 'Pae tänav', 'Hako / Avant', 1.72, ''],
  [6, 'Piiri tänav (kahepoolne kõnnitee)', 'Hako / Avant', 2, ''], [7, 'Uus tänav', 'Džiip / labidas', 2.22, ''],
  [8, 'Jaama tänav (kahepoolne) ja jaamahoone plats kuni Uus tänav', 'Hako / Avant?', 4.64, ''],
  [9, 'Pargi tänav', 'Hako (kooli vastas kõnnitee) / Džiip mujal', 2.4, ''], [10, 'Põhja', 'Džiip ↑ / Hako ↓', 2, ''],
  [11, 'Ülesõidu tänav (v.a Jõe–Koidu paaritute numbrite kitsas kõnnitee)', 'Džiip / Hako? / labidas', 2.03, ''],
  [12, 'Ülesõidu tänav (Jõe tn kuni Koidu tänav paaritud numbrid)', 'Hako / Avant', 0.6, ''], [13, 'Põllu tänav', 'Džiip', 2, ''],
  [14, 'Luha tänav (kahepoolne kõnnitee)', 'Džiip ↑ / Hako ↓ (tagasi)', 2, ''], [15, 'Tallinna mnt kõnnitee', 'Džiip', 1.5, ''],
  [16, 'Tallinna mnt kergliiklustee sillaga', 'Džiip', 4, ''], [17, 'Barsbütteli', 'Hako / Avant', 1.19, ''], [18, 'Sopsu-Tooma tänav', 'Džiip', 2, ''],
  [19, 'Koidu tänav', 'Džiip', 2.06, ''], [20, 'Jõe tänav (Ülesõidu tn kuni Ohtu tee)', 'Džiip', 1.75, ''], [21, 'Aiandi tänav', 'Hako / Avant', 3.12, ''],
  [22, 'Kruusa tänav', 'Džiip', 2, ''], [23, 'Linnamäe tee', 'Džiip', 2.19, ''], [24, 'Liiva tn kõnnitee', 'Hako / Avant', 2, ''], [25, 'Ehitajate tee', 'Džiip?', 2, ''],
  [26, 'Kultuurikeskus', 'Hako (täpsustada)', 2, ''], [27, 'Kalda tänav', 'Hako / Avant', 2, ''], [28, 'Kalda põik', 'Hako / Avant', 2, ''],
  [29, 'Ehitajate tee - Tammesaare', 'Džiip', 3, ''], [30, 'Tööstuse tn', 'Džiip', 2, ''], [31, 'Tuula tee', 'Hako / Avant', 2, ''], [32, 'Vasara tänav', 'Hako / Avant', 1.2, ''],
  [33, 'Mäe tn', 'Hako / Avant', 2, ''], [34, 'Jõe tn (Ülesõidu tn kuni Tuula tee)', 'Hako / Avant', 1.88, ''], [35, 'Uus-Paldiski tee kõnnitee kuni Luha tänavani', 'Hako / Avant', 2, ''],
  [36, 'Põhja tänav T2 kinnistu kergliiklustee (ESPAK kaupluse kõrval)', 'Džiip', 3, ''], [37, 'Põhjakaare', 'Džiip', 2.78, ''], [38, 'Ülejõe tee jalgtee sillaga', 'Hako / Avant', 2.56, ''],
  [39, 'Vaikne tänav kinnistu jalgtee (Kruusa tn ja Barsbütteli vahel)', 'Hako / Avant', 2, ''], [40, 'Ühendustee Tehase tn ja Linnamäe tee vahel', 'Džiip', 3.93, ''],
  [41, 'Ohtu tee (Eha tn kuni Aiandi tn)', 'Džiip / Hako ↓', 2, ''], [42, 'Tähe tänav (Ohtu tee kuni bussipeatus)', 'Hako / Avant', 2, ''],
  [43, 'Männiku tänav (Haapsalu mnt kuni Pargi tn)', 'Džiip', 2.2, ''], [44, 'Tammesaare kergliiklustee', 'Džiip', 3, ''],
  [45, 'Metsa tänav (Pargi tn kuni Metsa tn parkimistasku)', 'Hako / Avant', 1.84, ''], [46, 'Raba tänav', 'Hako / Avant', 2, ''], [47, 'Sügise tänav', 'Hako / Avant', 2, ''],
  [48, 'Kevade tänav', 'Hako / Avant', 2, ''], [49, 'Suve tänav', 'Hako / Avant', 2, ''], [50, 'Roheline tänav', 'Džiip', 2, ''], [51, 'Nurme tänav', 'Hako / Avant', 1.5, ''],
  [52, 'Allika tänav', 'Hako / Avant', 2, ''], [53, 'Tervisekeskus', 'Džiip', 3, ''], [54, 'Jõe promenaadi kergliiklustee', 'Džiip', 3, ''], [55, 'Männipargi tänav', 'Džiip', 2.5, ''],
  ['', 'Põhjatähe', 'Džiip', 0, 'Lisatud käsitsi märkmete järgi; lepingumaht täpsustada'], ['', 'Linnus', 'Džiip', 0, 'Lisatud käsitsi märkmete järgi; lepingumaht täpsustada'],
  ['', 'Männiku (lisalõik)', 'Džiip', 0, 'Lisatud käsitsi märkmete järgi; lisalõik täpsustada']
];
module.exports = { KIRJELDUS, READ };
