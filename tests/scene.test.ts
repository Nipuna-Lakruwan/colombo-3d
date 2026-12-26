import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { clock, colomboNow, sunAt, sunTimes } from '../src/sun';
import { PLACES } from '../src/places';
import { TourPath } from '../src/tour';
import type { CityData, P2 } from '../src/types';
// @ts-expect-error plain JavaScript build script
import { pointInRing } from '../scripts/lib/geo.mjs';

describe('sun over Colombo', () => {
  it('is overhead at the right time of year', () => {
    // Early April and early September the noon sun passes almost straight over Colombo.
    expect(Math.max(...Array.from({ length: 60 }, (_, i) => sunAt(98, 11.7 + i / 60).altitude))).toBeGreaterThan(89);
    expect(sunAt(360, 12.1).altitude).toBeGreaterThan(58);
    expect(sunAt(360, 12.1).altitude).toBeLessThan(62);
  });
  it('rises in the east and sets in the west', () => {
    expect(sunAt(360, 7).azimuth).toBeGreaterThan(90); expect(sunAt(360, 7).azimuth).toBeLessThan(120);
    expect(sunAt(360, 17.5).azimuth).toBeGreaterThan(240); expect(sunAt(360, 17.5).azimuth).toBeLessThan(270);
  });
  it('has a December day of about 11 hours 42 minutes', () => {
    const { rise, set } = sunTimes(360);
    expect(set - rise).toBeGreaterThan(11.6); expect(set - rise).toBeLessThan(11.8);
    expect(rise).toBeGreaterThan(6.2); expect(rise).toBeLessThan(6.5);
  });
  it('uses Colombo time and date', () => {
    expect(colomboNow(new Date('2026-12-31T20:00:00Z'))).toEqual({ day: 1, hour: 1.5 });
    expect([0, 16.5, 24].map(clock)).toEqual(['00:00', '16:30', '00:00']);
  });
});

describe.each(Object.values(PLACES).filter((p) => p.stops.length && existsSync(`public/data/${p.id}.json`)))('flight over $title', (place) => {
  const c: CityData = JSON.parse(readFileSync(`public/data/${place.id}.json`, 'utf8'));
  it('keeps at least 25 m from every building', () => {
    const all: { ring: P2[]; top: number }[] = [];
    let k = 0;
    c.buildings.rings.forEach((r, id) => {
      for (const [ri, len] of [r].flat().entries()) {
        const ring: P2[] = []; let x = 0, y = 0;
        for (let i = 0; i < len; i++, k += 2) { x += c.buildings.xy[k]; y += c.buildings.xy[k + 1]; ring.push([x / 10, y / 10]); }
        if (!ri) all.push({ ring, top: c.buildings.h[id] / 10 });
      }
    });
    if (c.lotus) all.push({ ring: Array.from({ length: 16 }, (_, i) => [c.lotus![0] + 30 * Math.cos(i / 2.546), c.lotus![1] + 30 * Math.sin(i / 2.546)] as P2), top: 351.5 });
    const path = new TourPath(place.stops, c.meta.origin), p = new THREE.Vector3(), l = new THREE.Vector3();
    const close: string[] = [];
    for (let t = 0; t <= path.seconds; t += 0.2) {
      path.sample(t, p, l);
      const q: P2 = [p.x, -p.z];
      for (const b of all) {
        if (b.top < p.y - 25 || Math.abs(b.ring[0][0] - q[0]) > 400 || Math.abs(b.ring[0][1] - q[1]) > 400) continue;
        let d = pointInRing(q, b.ring) ? 0 : Infinity;
        b.ring.forEach((a, i) => {
          const e = b.ring[(i + 1) % b.ring.length], dx = e[0] - a[0], dy = e[1] - a[1];
          const s = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          d = Math.min(d, Math.hypot(a[0] + dx * s - q[0], a[1] + dy * s - q[1]));
        });
        if (d < 25) close.push(`t=${t.toFixed(1)} height ${p.y.toFixed(0)}: ${d.toFixed(0)} m from a ${b.top} m building at ${b.ring[0]}`);
      }
    }
    expect(close).toEqual([]);
  });
});
