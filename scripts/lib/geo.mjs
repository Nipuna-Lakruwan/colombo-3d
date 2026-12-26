// Small planar geometry helpers. Coordinates are [east, north] in metres from the local origin.
const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON_EQ = 111320;

/** Equirectangular projection. Under 0.1% distortion across this 6 km area. */
export function makeProjection(origin) {
  const kx = M_PER_DEG_LON_EQ * Math.cos((origin.lat * Math.PI) / 180);
  return (p) => [(p.lon - origin.lon) * kx, (p.lat - origin.lat) * M_PER_DEG_LAT];
}

export function signedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function centroid(ring) {
  let x = 0, y = 0;
  for (const p of ring) { x += p[0]; y += p[1]; }
  return [x / ring.length, y / ring.length];
}

export function pointInRing([px, py], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Drops the closing point, repeats and points on a straight line; returns a ring wound as asked. */
export function cleanRing(ring, ccw = true) {
  let r = ring.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  r = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  r = r.filter((p, i) => {
    const a = r[(i + r.length - 1) % r.length], b = r[(i + 1) % r.length];
    const cross = (p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0]);
    return Math.abs(cross) > 0.02 * Math.hypot(b[0] - a[0], b[1] - a[1]);
  });
  if (r.length < 3) return null;
  if (signedArea(r) > 0 !== ccw) r.reverse();
  return r;
}

const same = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;

/** Joins ways that share end points. With `directed`, ways are never reversed (coastlines carry meaning in their direction). */
export function stitch(ways, directed = false) {
  const left = ways.map((w) => w.slice());
  const out = [];
  while (left.length) {
    let chain = left.shift();
    for (let grew = true; grew && !same(chain[0], chain.at(-1)); ) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        let w = left[i];
        if (!directed && (same(w.at(-1), chain.at(-1)) || same(w[0], chain[0]))) w = w.slice().reverse();
        if (same(w[0], chain.at(-1))) chain = chain.concat(w.slice(1));
        else if (same(w.at(-1), chain[0])) chain = w.concat(chain.slice(1));
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(chain);
  }
  return out;
}

export const isClosed = (chain) => chain.length > 3 && same(chain[0], chain.at(-1));

/** Sutherland-Hodgman clip of a polygon to a box {x0,y0,x1,y1}. */
export function clipPolygon(ring, box) {
  const edges = [
    [(p) => p[0] >= box.x0, 0, box.x0], [(p) => p[0] <= box.x1, 0, box.x1],
    [(p) => p[1] >= box.y0, 1, box.y0], [(p) => p[1] <= box.y1, 1, box.y1],
  ];
  let r = ring;
  for (const [inside, axis, v] of edges) {
    const out = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const cut = () => {
        const t = (v - a[axis]) / (b[axis] - a[axis]);
        const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        p[axis] = v;
        return p;
      };
      if (inside(a)) { out.push(a); if (!inside(b)) out.push(cut()); }
      else if (inside(b)) out.push(cut());
    }
    r = out;
    if (!r.length) return [];
  }
  return r;
}

/** Clips a line to a box, returning the pieces inside it (Liang-Barsky per segment). */
export function clipLine(line, box) {
  const out = [];
  let cur = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const d = [b[0] - a[0], b[1] - a[1]];
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-d[0], a[0] - box.x0], [d[0], box.x1 - a[0]], [-d[1], a[1] - box.y0], [d[1], box.y1 - a[1]]]) {
      if (p === 0) { if (q < 0) ok = false; }
      else { const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); }
    }
    if (!ok || t0 >= t1) { cur = null; continue; }
    const at = (t) => [a[0] + d[0] * t, a[1] + d[1] * t];
    if (!cur || t0 > 0) out.push((cur = [at(t0)]));
    cur.push(at(t1));
    if (t1 < 1) cur = null;
  }
  return out;
}

/**
 * Turns the mainland coastline into a land polygon. OSM coastlines keep land on the left,
 * so this north-to-south chain has land to the east and closes along the east edge of the box.
 */
export function landFromCoast(chain, box) {
  const [first, last] = [chain[0], chain.at(-1)];
  if (first[1] < box.y1 || last[1] > box.y0) throw new Error('coastline does not cross the whole area');
  if (first[1] < last[1]) throw new Error('coastline runs the wrong way');
  const closed = [...chain, [box.x1 + 10, last[1]], [box.x1 + 10, first[1]]];
  return clipPolygon(closed, box);
}
