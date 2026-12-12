(function (root) {
  'use strict';
  const categories = {
    tee2: 'Sõiduteed · 2. seisunditase',
    tee3: 'Sõiduteed · 3. seisunditase',
    konnitee: 'Kõnniteed',
    parkla: 'Parklad',
    plats: 'Platsid',
    peatus: 'Bussipeatused',
    ylekaik: 'Ülekäigurajad'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = categories;
  else root.RPETOO_HOOLDUS = categories;
})(globalThis);
