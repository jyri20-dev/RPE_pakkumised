(function (root) {
  'use strict';
  const categories = {
    tee: 'Sõiduteed',
    pk_linn: 'Linna parklad',
    pk_era: 'Era parklad',
    foor: 'Foorid',
    asut: 'Koolid, lasteaiad, haiglad ja päästeasutused',
    tee2: 'Sõiduteed · 2. seisunditase',
    tee3: 'Sõiduteed · 3. seisunditase',
    konnitee: 'Kõnni- ja kergliiklusteed',
    parkla: 'Parklad',
    plats: 'Platsid',
    peatus: 'Bussipeatused',
    ylekaik: 'Ülekäigurajad'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = categories;
  else root.RPETOO_HOOLDUS = categories;
})(globalThis);
