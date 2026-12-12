(function (root) {
  'use strict';
  const key = p => p.map(n => n.toFixed(7)).join(',');
  const feet = new Set(['footway', 'cycleway', 'path', 'pedestrian', 'steps']);
  const surface = way => feet.has(way.h) ? 'konnitee' : 'tee';

  function nearest(ways, point, project, dist, origin, type, pixels) {
    let best, limit = pixels;
    for (const way of ways) {
      if (way.area || (type && surface(way) !== type)) continue;
      for (let i = 1; i < way.g.length; i++) {
        const a = way.g[i - 1], b = way.g[i], p = project(a), q = project(b);
        const dx = q.x - p.x, dy = q.y - p.y, size = dx * dx + dy * dy;
        if (!size) continue;
        const t = Math.max(0, Math.min(1, ((point.x - p.x) * dx + (point.y - p.y) * dy) / size));
        const d = Math.hypot(point.x - p.x - t * dx, point.y - p.y - t * dy);
        if (d >= limit) continue;
        const location = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        if (dist(origin, location) > 12) continue;
        limit = d;
        best = { a, b, point: location, name:way.n, type: surface(way) };
      }
    }
    return best;
  }

  function route(ways, from, to, dist) {
    const direct = dist(from.point, to.point);
    if (direct < 0.3 || direct > 500) return null;
    if ([key(from.a), key(from.b)].includes(key(to.a)) && [key(from.a), key(from.b)].includes(key(to.b))) return [from.point, to.point];
    const maxLength = direct * 2.4 + 12;
    const graph = new Map(), points = new Map([['start', from.point], ['end', to.point]]);
    const add = (a, b) => {
      const weight = dist(points.get(a), points.get(b));
      const neighbors = graph.get(a) || [];
      neighbors.push({ id: b, weight });
      graph.set(a, neighbors);
    };
    for (const way of ways) {
      if (surface(way) !== from.type || way.area) continue;
      for (let i = 1; i < way.g.length; i++) {
        const a = way.g[i - 1], b = way.g[i];
        if (dist(from.point, a) > maxLength || dist(from.point, b) > maxLength) continue;
        const aKey = key(a), bKey = key(b);
        points.set(aKey, a);
        points.set(bKey, b);
        add(aKey, bKey);
        add(bKey, aKey);
      }
    }
    for (const p of [from.a, from.b]) { points.set(key(p), p); add('start', key(p)); }
    for (const p of [to.a, to.b]) { points.set(key(p), p); add(key(p), 'end'); }

    const frontier = new Map([['start', 0]]), known = new Map(frontier), previous = new Map();
    while (frontier.size) {
      let id, length = Infinity;
      for (const [node, value] of frontier) if (value < length) { id = node; length = value; }
      if (id === 'end') {
        const path = [];
        for (let node = id; node; node = previous.get(node)) path.push(points.get(node));
        return path.reverse().filter((p, i, all) => i === 0 || key(p) !== key(all[i - 1]));
      }
      frontier.delete(id);
      for (const edge of graph.get(id) || []) {
        const next = length + edge.weight;
        if (next > maxLength || next >= (known.get(edge.id) ?? Infinity)) continue;
        known.set(edge.id, next);
        frontier.set(edge.id, next);
        previous.set(edge.id, id);
      }
    }
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { nearest, route };
  else root.RPETOO_SNAP = { nearest, route };
})(globalThis);
