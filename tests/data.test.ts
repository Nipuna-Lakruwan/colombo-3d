import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
// @ts-expect-error plain JavaScript build script
import * as geo from '../scripts/lib/geo.mjs';
// @ts-expect-error plain JavaScript build script
import * as heights from '../scripts/lib/heights.mjs';
// @ts-expect-error plain JavaScript build script
import { buildCity, encodeLine, mergeParts } from '../scripts/lib/city.mjs';
import { decodeLine, project, type CityData } from '../src/types';

const sq = (x: number, y: number, s: number) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

describe('geometry', () => {
  it('winds rings and drops repeats and straight points', () => {
    const r = geo.cleanRing([[0, 0], [0, 10], [0, 10], [10, 10], [10, 5], [10, 0], [0, 0]], true);
    expect(r).toHaveLength(4);
    expect(geo.signedArea(r)).toBe(100);
    expect(geo.cleanRing([[0, 0], [1, 0], [2, 0]], true)).toBeNull();
  });
  it('joins ways in any order, but never reverses a coastline', () => {
    const [c] = geo.stitch([[[2, 0], [1, 0]], [[0, 0], [1, 0]]]);
    expect(c).toHaveLength(3);
    expect(geo.stitch([[[2, 0], [1, 0]], [[0, 0], [1, 0]]], true)).toHaveLength(2);
  });
  it('clips polygons and lines to the box', () => {
    const box = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(geo.signedArea(geo.clipPolygon(sq(5, 5, 20), box))).toBeCloseTo(25);
    expect(geo.clipPolygon(sq(50, 50, 5), box)).toEqual([]);
    expect(geo.clipLine([[-5, 5], [15, 5], [15, 8], [-5, 8]], box)).toEqual([[[0, 5], [10, 5]], [[10, 8], [0, 8]]]);
  });
  it('puts land on the east side of a coast that runs north to south', () => {
    const box = { x0: -10, y0: -10, x1: 10, y1: 10 };
    const land = geo.landFromCoast([[0, 20], [0, -20]], box);
    expect(geo.pointInRing([5, 0], land)).toBe(true);
    expect(geo.pointInRing([-5, 0], land)).toBe(false);
    expect(() => geo.landFromCoast([[0, 5], [0, -20]], box)).toThrow();
  });
  it('projects the same way in the build and in the app', () => {
    const p = { lat: 6.96027, lon: 79.87858 }, o = { lat: 6.9337, lon: 79.85 };
    const a = geo.makeProjection(o)(p), b = project(p.lat, p.lon, o);
    expect(a[0]).toBeCloseTo(b[0]); expect(a[1]).toBeCloseTo(b[1]);
  });
});

describe('heights', () => {
  const { resolveHeight: h, SOURCE } = heights;
  it('prefers cited, then mapped, then floors, then an estimate', () => {
    const tags = { building: 'yes', height: '152 m', 'building:levels': '40' };
    expect(h(tags, 500, 160)).toEqual({ height: 160, source: SOURCE.CITED });
    expect(h(tags, 500)).toEqual({ height: 152, source: SOURCE.MAPPED });
    expect(h({ building: 'yes', 'building:levels': '40' }, 500)).toEqual({ height: 144, source: SOURCE.FLOORS });
    expect(h({ building: 'yes' }, 100)).toEqual({ height: 6.6, source: SOURCE.ESTIMATED });
  });
  it('never treats bad tags as measurements', () => {
    for (const bad of ['qq', '', '0', '-5', '12;14', "40'"]) expect(heights.parseMetres(bad)).toBeNull();
    expect(h({ building: 'yes', height: 'qq' }, 100).source).toBe(SOURCE.ESTIMATED);
  });
});

describe('building parts', () => {
  const solid = (o: object) => ({ part: false, holes: [], base: 0, name: '', height: 10, ...o });
  it('drops an outline its parts fill, and keeps one they only stand on', () => {
    const tower = solid({ part: true, ring: sq(0, 0, 10), area: 100, height: 90 });
    expect(mergeParts([solid({ ring: sq(0, 0, 11), area: 121, name: 'A' }), tower])).toEqual([{ ...tower, name: 'A' }]);
    expect(mergeParts([solid({ ring: sq(0, 0, 40), area: 1600 }), { ...tower }])).toHaveLength(2);
  });
});

it('round-trips coordinates to 10 cm', () => {
  const line = [[-2652.14, 3792.66], [0.04, -0.06], [812.3, 5]];
  decodeLine(encodeLine(line)).forEach((p, i) => { expect(Math.abs(p[0] - line[i][0])).toBeLessThan(0.051); expect(Math.abs(p[1] - line[i][1])).toBeLessThan(0.051); });
});

it('handles an inland place with no coastline', () => {
  const g = (lat: number, lon: number) => ({ lat, lon });
  const way = { type: 'way', id: 1, tags: { building: 'house' }, geometry: [g(7.05, 79.89), g(7.05, 79.8902), g(7.0502, 79.8902), g(7.0502, 79.89), g(7.05, 79.89)] };
  const c = buildCity({ elements: [way] }, { bbox: { south: 7.04, west: 79.88, north: 7.06, east: 79.9 }, origin: { lat: 7.05, lon: 79.89 }, landmarks: { heights: [] } });
  expect(c.meta.inland).toBe(true);
  expect(c.land).toHaveLength(1);
  expect(c.meta.counts.total).toBe(1);
});

describe.each(['colombo', 'kandana'].filter((p) => existsSync(`public/data/${p}.json`)))('shipped file: %s', (place) => {
  const c: CityData = JSON.parse(readFileSync(`public/data/${place}.json`, 'utf8'));
  it('is complete and consistent', () => {
    const b = c.buildings, n = c.meta.counts;
    expect(n.total).toBeGreaterThan(1000);
    for (const k of ['h', 'base', 'src', 'kind', 'name', 'rings'] as const) expect(b[k]).toHaveLength(n.total);
    expect(n.estimated + n.floors + n.mapped + n.cited).toBe(n.total);
    expect(b.xy).toHaveLength(2 * b.rings.flat().reduce((a, x) => a + x, 0));
    expect(b.h.every((h, i) => h > b.base[i] && h <= 3515)).toBe(true);
    expect(b.src.every((s) => s >= 0 && s <= 3)).toBe(true);
    expect(c.meta.attribution).toContain('OpenStreetMap');
  });
});

it('gives cited landmarks their cited height', () => {
  const c: CityData = JSON.parse(readFileSync('public/data/colombo.json', 'utf8'));
  const { heights: list } = JSON.parse(readFileSync('data/landmarks.json', 'utf8'));
  expect(list.every((l: { url: string }) => l.url.startsWith('https://'))).toBe(true);
  const cited = c.buildings.h.filter((_, i) => c.buildings.src[i] === 3).sort((a, b) => a - b);
  expect(cited).toEqual([1050, 1820, 1820, 1830]);
  expect(c.lotus).not.toBeNull();
});
