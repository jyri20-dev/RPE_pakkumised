'use strict';
// Hinnakirja uuendus: uue versiooni vaikimisi read (seed.js) lisatakse olemasolevasse hinnakirja id järgi.
// Olemasolevaid ridu (hinnad, nimed) ei muudeta. Kord pakutud vaikimisi rida, mille admin on kustutanud,
// tagasi ei tule (meeles failis hinnakiri-seed.json).

// Hinnakirja rühm: põhiread (fix), rent (kuu), muud = lisateenused / kululoendi read
const groupOf = p => p && p.fix ? 'fix' : p && p.k === 'kuu' ? 'rent' : 'lisa';

function migratePrices(cur, seed, seen) {
  const prices = Array.isArray(cur) ? cur.slice() : [];
  const have = new Set(prices.map(p => p && p.id));
  const known = new Set(Array.isArray(seen) ? seen : prices.map(p => p && p.id));
  const added = [];
  for (const s of seed || []) {
    if (!s || !s.id || have.has(s.id) || known.has(s.id)) continue;
    // sama rühma viimase rea järele (rühmade järjekord jääb alles)
    let at = -1; prices.forEach((p, i) => { if (groupOf(p) === groupOf(s)) at = i; });
    if (at < 0) { const order = ['fix', 'rent', 'lisa']; const gi = order.indexOf(groupOf(s)); prices.forEach((p, i) => { if (order.indexOf(groupOf(p)) < gi) at = i; }); }
    prices.splice(at + 1, 0, Object.assign({}, s));
    have.add(s.id); added.push(s.id);
  }
  return { prices, added, seen: [...new Set([...known, ...(seed || []).map(s => s.id)])].filter(Boolean) };
}

module.exports = { migratePrices, groupOf };
