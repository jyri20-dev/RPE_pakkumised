'use strict';
// Pakkumiste nimekirja järjestus ja filtrid – ühine brauserile (window.RPEList) ja testidele (require).
(function (root) {
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const ST_ORDER = { mustand: 0, saadetud: 1, voidetud: 2, kaotatud: 3 };
  const days = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
  // Tähtaeg 7 päeva jooksul: koostamisel või saadetud, tähtaeg täna … +7 päeva
  const isSoon = (o, today) => ['mustand', 'saadetud'].includes(o.staatus) && !!o.dl && o.dl >= today && days(today, o.dl) <= 7;
  // Tähtaeg möödas, aga pakkumine on alles mustand
  const isLate = (o, today) => o.staatus === 'mustand' && !!o.dl && o.dl < today;

  // Veerud: dl (tähtaeg), nr, nm (objekt), kl (klient), staatus, summa. dir: 'asc' | 'desc'
  // Tähtaeg kasvavalt = „lähim enne“: tulevased tähtajad lähimast, siis möödunud (värskeim enne), siis ilma tähtajata.
  function sortOffers(list, key, dir, today) {
    key = key || 'dl'; const asc = dir !== 'desc';
    const s = (list || []).slice();
    const txt = (a, b) => String(a || '').localeCompare(String(b || ''), 'et', { numeric: true, sensitivity: 'base' });
    let cmp;
    if (key === 'dl') {
      const rank = o => !o.dl ? 2 : o.dl >= today ? 0 : 1;
      cmp = asc
        ? (a, b) => rank(a) - rank(b) || (rank(a) === 0 ? txt(a.dl, b.dl) : rank(a) === 1 ? txt(b.dl, a.dl) : 0)
        : (a, b) => (!a.dl) - (!b.dl) || txt(b.dl, a.dl);
    } else if (key === 'summa') cmp = (a, b) => (num(a.summa) - num(b.summa)) * (asc ? 1 : -1);
    else if (key === 'staatus') cmp = (a, b) => ((ST_ORDER[a.staatus] ?? 9) - (ST_ORDER[b.staatus] ?? 9)) * (asc ? 1 : -1);
    else cmp = (a, b) => (!String(a[key] || '')) - (!String(b[key] || '')) || txt(a[key], b[key]) * (asc ? 1 : -1);
    // võrdsed: viimati muudetud enne
    return s.sort((a, b) => cmp(a, b) || String(b.updated || '').localeCompare(String(a.updated || '')));
  }

  const api = { sortOffers, isSoon, isLate, days };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RPEList = api;
})(typeof window !== 'undefined' ? window : globalThis);
