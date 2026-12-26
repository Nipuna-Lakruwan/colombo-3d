// Turns a raw Overpass extract into the compact file the app loads.
import { makeProjection, signedArea, centroid, pointInRing, cleanRing, stitch, isClosed, clipPolygon, clipLine, landFromCoast } from './geo.mjs';
import { resolveHeight, parseMetres, estimateHeight, SOURCE } from './heights.mjs';

/** Building looks. Only affects colour and whether windows are drawn. */
export const KIND = { PLAIN: 0, SHED: 1, WORSHIP: 2, TANK: 3 };
const SHEDS = new Set(['industrial', 'warehouse', 'roof', 'hangar', 'shed', 'garage', 'garages', 'bridge', 'stadium', 'grandstand', 'train_station']);
const WORSHIP = new Set(['church', 'chapel', 'mosque', 'temple', 'shrine', 'cathedral', 'religious']);

const kindOf = (t) => {
  const b = t.building ?? t['building:part'];
  if (b === 'storage_tank' || t.man_made === 'storage_tank') return KIND.TANK;
  if (WORSHIP.has(b) || t.amenity === 'place_of_worship') return KIND.WORSHIP;
  return SHEDS.has(b) ? KIND.SHED : KIND.PLAIN;
};

// Road widths are typical values for each class, not surveyed ones.
const ROAD = {
  motorway: [0, 18], trunk: [0, 18], primary: [0, 15], secondary: [1, 12], tertiary: [1, 10],
  residential: [2, 6], unclassified: [2, 6], living_street: [2, 5], pedestrian: [2, 5], service: [3, 4],
};
const roadStyle = (h) => ROAD[h] ?? ROAD[h.replace('_link', '')] ?? ROAD.service;

/** Outer and inner rings of a way or multipolygon relation, projected. */
export function ringsOf(el, project) {
  if (el.type === 'way') return el.geometry?.length > 3 ? { outer: [el.geometry.map(project)], inner: [] } : { outer: [], inner: [] };
  const pick = (role) => stitch((el.members ?? [])
    .filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role)
    .map((m) => m.geometry.map(project))).filter(isClosed);
  return { outer: pick('outer'), inner: pick('inner') };
}

// Some names in the data are placeholders ("a") or house numbers ("9/20").
const goodName = (n) => (/\p{L}{3}/u.test(n ?? '') ? n : '');

function collectBuildings(elements, project, cited, rule) {
  const solids = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    const part = !!t['building:part'];
    if (!part && !t.building) continue;
    if (t.building === 'no' || t.location === 'underground') continue;
    const { outer, inner } = ringsOf(el, project);
    for (const o of outer) {
      const ring = cleanRing(o, true);
      if (!ring) continue;
      const holes = inner.filter((h) => pointInRing(h[0], ring)).map((h) => cleanRing(h, false)).filter(Boolean);
      const area = signedArea(ring) + holes.reduce((s, h) => s + signedArea(h), 0);
      if (area < 12) continue;
      const id = `${el.type}/${el.id}`;
      const { height, source } = resolveHeight(t, area, cited.get(id), rule);
      solids.push({
        id, part, ring, holes, area, height, source, tags: t,
        base: parseMetres(t.min_height) ?? 0, kind: kindOf(t), name: goodName(t['name:en'] ?? t.name),
      });
    }
  }
  return solids;
}

/**
 * Buildings mapped in 3D have an outline plus parts. If the parts fill the outline, the outline is dropped.
 * If they do not, it stays as the lower block the parts stand on.
 */
export function mergeParts(solids) {
  const parts = solids.filter((s) => s.part);
  const drop = new Set();
  for (const o of solids) {
    if (o.part) continue;
    const mine = parts.filter((p) => pointInRing(centroid(p.ring), o.ring));
    if (!mine.length) continue;
    for (const p of mine) if (!p.name) p.name = o.name;
    // Parts can overlap each other at different heights, so only count those that start on the ground.
    const cover = mine.filter((p) => p.base === 0).reduce((s, p) => s + p.area, 0) / o.area;
    if (cover >= 0.6) drop.add(o);
  }
  return solids.filter((s) => !drop.has(s) && s.height > s.base);
}

const dm = (v) => Math.round(v * 10);
/** Points to one flat list of decimetre integers, each point relative to the one before. */
export function encodeLine(points) {
  const out = [];
  let px = 0, py = 0;
  for (const [x, y] of points) {
    const ix = dm(x), iy = dm(y);
    out.push(ix - px, iy - py);
    px = ix; py = iy;
  }
  return out;
}

export function buildCity(raw, { bbox, origin, landmarks, estimate = 'city' }) {
  const project = makeProjection(origin);
  const [x0, y0] = project({ lat: bbox.south, lon: bbox.west });
  const [x1, y1] = project({ lat: bbox.north, lon: bbox.east });
  const box = { x0, y0, x1, y1 };
  const els = raw.elements;
  const tag = (e, k) => e.tags?.[k];

  const cited = new Map(landmarks.heights.filter((h) => !h.keepParts).map((h) => [h.osm, h.height_m]));
  const lotusId = 'way/728831229';
  const all = collectBuildings(els, project, cited, estimate);
  const lotus = all.find((s) => s.id === lotusId);
  const solids = mergeParts(all).filter((s) => {
    const [cx, cy] = centroid(s.ring);
    if (cx < x0 || cx > x1 || cy < y0 || cy > y1) return false;
    // The Lotus Tower is modelled separately, so its extruded parts are left out.
    return !(lotus && s.name && s.name === lotus.name);
  });

  // Coast
  const coastWays = els.filter((e) => tag(e, 'natural') === 'coastline').map((e) => e.geometry.map(project));
  const chains = stitch(coastWays, true);
  const main = chains.filter((c) => !isClosed(c)).sort((a, b) => b.length - a.length)[0];
  // An inland place has no coastline: all of it is land.
  const mainland = main ? landFromCoast(main, box) : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const land = [mainland, ...chains.filter(isClosed).map((c) => clipPolygon(c.slice(0, -1), box))];
  const coast = chains.flatMap((c) => clipLine(c, box));

  // Water, green, sand
  const polys = (match) => els.filter(match).flatMap((e) => {
    const { outer, inner } = ringsOf(e, project);
    return outer.filter((o) => isClosed(o)).map((o) => {
      const ring = cleanRing(clipPolygon(o.slice(0, -1), box), true);
      if (!ring) return null;
      const holes = inner.filter((h) => pointInRing(h[0], o)).map((h) => cleanRing(h, false)).filter(Boolean);
      return [encodeLine(ring), ...holes.map(encodeLine)];
    }).filter(Boolean);
  });
  const water = polys((e) => tag(e, 'natural') === 'water' && !tag(e, 'tunnel'));
  const green = polys((e) => /^(park|garden|pitch)$/.test(tag(e, 'leisure') ?? '') || /^(grass|recreation_ground|forest|cemetery)$/.test(tag(e, 'landuse') ?? ''));
  const wetland = polys((e) => tag(e, 'natural') === 'wetland');
  const fields = polys((e) => /^(farmland|meadow)$/.test(tag(e, 'landuse') ?? ''));
  const sand = polys((e) => /^(beach|sand)$/.test(tag(e, 'natural') ?? ''));
  const islets = polys((e) => /^(islet|island)$/.test(tag(e, 'place') ?? '') && e.type === 'way');
  const piers = polys((e) => /^(pier|breakwater|groyne)$/.test(tag(e, 'man_made') ?? '') && tag(e, 'natural') !== 'coastline' && e.type === 'way');

  // Lines
  const lines = (match, style) => els.filter((e) => e.type === 'way' && match(e))
    .flatMap((e) => clipLine(e.geometry.map(project), box).map((l) => [...style(e), encodeLine(l)]));
  const roads = lines((e) => tag(e, 'highway') && tag(e, 'area') !== 'yes' && tag(e, 'tunnel') !== 'yes', (e) => roadStyle(tag(e, 'highway')));
  const rails = lines((e) => tag(e, 'railway') && tag(e, 'tunnel') !== 'yes', () => []);
  const canals = lines((e) => tag(e, 'waterway') === 'canal' && tag(e, 'tunnel') !== 'yes', () => []);

  const names = [''];
  const nameIx = new Map([['', 0]]);
  const ixOf = (n) => { if (!nameIx.has(n)) { nameIx.set(n, names.length); names.push(n); } return nameIx.get(n); };

  const counts = [0, 0, 0, 0];
  const buildings = { h: [], base: [], src: [], kind: [], name: [], rings: [], xy: [] };
  for (const s of solids) {
    counts[s.source]++;
    buildings.h.push(dm(s.height));
    buildings.base.push(dm(s.base));
    buildings.src.push(s.source);
    buildings.kind.push(s.kind);
    buildings.name.push(ixOf(s.name));
    buildings.rings.push(s.holes.length ? [s.ring, ...s.holes].map((r) => r.length) : s.ring.length);
    for (const r of [s.ring, ...s.holes]) buildings.xy.push(...encodeLine(r));
  }

  return {
    meta: {
      attribution: '© OpenStreetMap contributors, ODbL 1.0',
      osmDate: raw.osm3s?.timestamp_osm_base ?? null,
      box: [x0, y0, x1, y1].map((v) => Math.round(v * 10) / 10),
      origin, inland: !main, counts: { estimated: counts[0], floors: counts[1], mapped: counts[2], cited: counts[3], total: solids.length },
      estimate, check: checkEstimates(solids, estimate),
    },
    lotus: lotus ? centroid(lotus.ring).map((v) => Math.round(v * 10) / 10) : null,
    names, buildings,
    land: land.map((r) => encodeLine(cleanRing(r, true))), coast: coast.map(encodeLine),
    water, green, wetland, fields, sand, islets, piers, roads, rails: rails.map((r) => r[0]), canals: canals.map((r) => r[0]),
  };
}

/** How far the estimate rule is from buildings whose height or floor count is mapped. These lean tall, so this is a worst case. */
export function checkEstimates(solids, rule = 'city') {
  const err = { low: [], tall: [] };
  for (const s of solids) {
    if (s.source === SOURCE.ESTIMATED || s.part) continue;
    const type = s.tags.building !== 'yes' ? s.tags.building : undefined;
    (s.height <= 20 ? err.low : err.tall).push(estimateHeight(type, s.area, rule) - s.height);
  }
  const sum = (v) => {
    if (!v.length) return null;
    const abs = v.map(Math.abs).sort((a, b) => a - b), sorted = [...v].sort((a, b) => a - b);
    const r = (x) => Math.round(x * 10) / 10;
    return { n: v.length, withinHalfFloor: Math.round((abs.filter((x) => x <= 1.7).length / v.length) * 100) / 100, medianAbsErrorM: r(abs[abs.length >> 1]), medianErrorM: r(sorted[sorted.length >> 1]) };
  };
  return { upTo20m: sum(err.low), over20m: sum(err.tall) };
}
