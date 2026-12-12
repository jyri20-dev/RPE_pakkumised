(function (root) {
  'use strict';
  const steps = [0.03, 0.06];
  const precision = 1e-8;
  const large = b => b[2] - b[0] > 0.25 || b[3] - b[1] > 0.5;

  // Suurel alal küsitakse ainult nähtavat osa, ruudustik algab salvestatud ala nurgast.
  function viewport(b, view) {
    const south = Math.max(b[0], view[0]), west = Math.max(b[1], view[1]);
    const north = Math.min(b[2], view[2]), east = Math.min(b[3], view[3]);
    if (north <= south || east <= west) return { reason: 'outside' };
    const start = [south, west].map((p, i) => Math.floor((p - b[i] + precision) / steps[i]));
    const end = [north, east].map((p, i) => Math.max(start[i] + 1, Math.ceil((p - b[i] - precision) / steps[i])));
    if ((end[0] - start[0]) * (end[1] - start[1]) > 12) return { reason: 'zoom' };
    const coord = (i, n) => Math.round(Math.min(b[i + 2], b[i] + n * steps[i]) * 1e6) / 1e6;
    const tiles = [];
    for (let y = start[0]; y < end[0]; y++) {
      for (let x = start[1]; x < end[1]; x++) tiles.push([coord(0, y), coord(1, x), coord(0, y + 1), coord(1, x + 1)]);
    }
    return { bbox: [coord(0, start[0]), coord(1, start[1]), coord(0, end[0]), coord(1, end[1])], tiles };
  }

  const area = { large, viewport };
  if (typeof module !== 'undefined' && module.exports) module.exports = area;
  else root.RPETOO_ALA = area;
})(globalThis);
