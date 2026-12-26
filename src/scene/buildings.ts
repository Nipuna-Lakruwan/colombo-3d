import * as THREE from 'three';
import type { CityData, P2 } from '../types';
import { U, hazePatch } from './shared';

export interface BuildingInfo { name: string; height: number; base: number; source: number }
interface Chunk { mesh: THREE.Mesh; triStart: number[]; ids: number[] }

/** Colours used when the scene shows where heights come from. Same order as SOURCE in scripts/lib/heights.mjs. */
export const SOURCE_COLORS = ['#8b98a0', '#e8b04a', '#3fb6a8', '#e0559b'];
const CELL = 1100;

const srgb = (hex: string) => new THREE.Color(hex).convertLinearToSRGB().toArray().map((v) => Math.round(v * 255));
const PLASTER = ['#efe6d6', '#e9dcc6', '#e3e0d6', '#f1ead9', '#dfd3bf', '#e8d9cb', '#d9dcd8'].map(srgb);
const TOWER = ['#d9dee0', '#cfd6d9', '#e4e4df', '#c3cdd2'].map(srgb);
const TILE = ['#a9573c', '#b4674a', '#98503b', '#a87358', '#8f6b5a', '#b9a893'].map(srgb);
const METAL = ['#a9b0ae', '#b8b6aa', '#96a5a6', '#a88f7c'].map(srgb);
const SLAB = ['#c9c6bd', '#bdbdb7', '#d2cec3'].map(srgb);

export function buildBuildings(city: CityData, center: P2) {
  const b = city.buildings;
  const n = b.h.length;
  type Item = { id: number; rings: P2[][]; cx: number; cy: number };
  const cells = new Map<string, Item[]>();
  let cur = 0;
  for (let id = 0; id < n; id++) {
    const lens = typeof b.rings[id] === 'number' ? [b.rings[id] as number] : (b.rings[id] as number[]);
    const rings = lens.map((len) => {
      const ring: P2[] = [];
      let x = 0, y = 0;
      for (let i = 0; i < len; i++, cur += 2) { x += b.xy[cur]; y += b.xy[cur + 1]; ring.push([x / 10, y / 10]); }
      return ring;
    });
    let cx = 0, cy = 0;
    for (const p of rings[0]) { cx += p[0]; cy += p[1]; }
    cx /= rings[0].length; cy /= rings[0].length;
    const key = `${Math.floor(cx / CELL)},${Math.floor(cy / CELL)}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = []));
    cell.push({ id, rings, cx, cy });
  }

  const material = buildingMaterial();
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (s) => { s.uniforms.uRise = U.uRise; riseVertex(s); };
  const group = new THREE.Group();
  const chunks: Chunk[] = [];

  for (const items of cells.values()) {
    let verts = 0;
    for (const it of items) for (const r of it.rings) verts += r.length * 5;
    const pos = new Float32Array(verts * 3), nor = new Int8Array(verts * 4), col = new Uint8Array(verts * 4), inf = new Uint8Array(verts * 4), wall = new Float32Array(verts);
    const index: number[] = [], triStart: number[] = [], ids: number[] = [];
    let v = 0;
    for (const { id, rings, cx, cy } of items) {
      const top = b.h[id] / 10, base = b.base[id] / 10, kind = b.kind[id], src = b.src[id];
      const seed = (Math.imul(id + 1, 2654435761) >>> 0) / 2 ** 32;
      const pick = (list: number[][]) => list[Math.floor(seed * 9973) % list.length];
      const wallCol = kind === 1 || kind === 3 ? pick(METAL) : top > 30 ? pick(TOWER) : pick(PLASTER);
      const roofCol = kind === 1 || kind === 3 ? pick(METAL) : top > 14 ? pick(SLAB) : pick(TILE);
      // The city rises outward from the station; towers wait until the ring has passed.
      const d = Math.hypot(cx - center[0], cy - center[1]);
      const birth = Math.min(1, (d / 4600) * 0.62 + (top > 60 ? 0.34 : top > 30 ? 0.16 : 0) + seed * 0.04);
      triStart.push(index.length / 3); ids.push(id);
      const put = (x: number, h: number, y: number, nx: number, ny: number, nz: number, c: number[], u: number, roof: number) => {
        pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = -y;
        nor[v * 4] = nx * 127; nor[v * 4 + 1] = ny * 127; nor[v * 4 + 2] = nz * 127;
        col[v * 4] = c[0]; col[v * 4 + 1] = c[1]; col[v * 4 + 2] = c[2]; col[v * 4 + 3] = birth * 255;
        inf[v * 4] = seed * 255; inf[v * 4 + 1] = src; inf[v * 4 + 2] = roof ? 9 : kind; inf[v * 4 + 3] = Math.min(255, top);
        wall[v] = u;
        return v++;
      };
      for (const ring of rings) {
        let u = seed * 40;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i], q = ring[(i + 1) % ring.length];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const nx = (q[1] - p[1]) / len, ny = -(q[0] - p[0]) / len;
          const a = put(p[0], base, p[1], nx, 0, -ny, wallCol, u, 0);
          put(q[0], base, q[1], nx, 0, -ny, wallCol, u + len, 0);
          put(q[0], top, q[1], nx, 0, -ny, wallCol, u + len, 0);
          put(p[0], top, p[1], nx, 0, -ny, wallCol, u, 0);
          index.push(a, a + 1, a + 2, a, a + 2, a + 3);
          u += len;
        }
      }
      const flat = rings.map((r) => r.map((p) => new THREE.Vector2(p[0], p[1])));
      const first = v;
      for (const r of rings) for (const p of r) put(p[0], top, p[1], 0, 1, 0, roofCol, 0, 1);
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) index.push(first + i, first + j, first + k);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('aInf', new THREE.BufferAttribute(inf, 4));
    g.setAttribute('aU', new THREE.BufferAttribute(wall, 1));
    g.setIndex(new THREE.BufferAttribute(verts > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    chunks.push({ mesh, triStart, ids });
  }

  const info = (id: number): BuildingInfo => ({ name: city.names[b.name[id]], height: b.h[id] / 10, base: b.base[id] / 10, source: b.src[id] });
  return {
    group,
    /** The building under a ray, if any. */
    pick(ray: THREE.Raycaster): { info: BuildingInfo; point: THREE.Vector3 } | null {
      const hit = ray.intersectObjects(chunks.map((c) => c.mesh), false)[0];
      if (!hit) return null;
      const c = chunks.find((k) => k.mesh === hit.object)!;
      let lo = 0, hi = c.triStart.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c.triStart[m] <= hit.faceIndex!) lo = m; else hi = m - 1; }
      return { info: info(c.ids[lo]), point: hit.point };
    },
  };
}

function riseVertex(s: THREE.WebGLProgramParametersWithUniforms) {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aCol; uniform float uRise;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      float grow = clamp((uRise * 1.16 - aCol.a) / .16, 0., 1.);
      transformed.y *= 1. - pow(1. - grow, 3.);
      if (grow <= 0.) transformed.y = -4.;`);
}

function buildingMaterial() {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    riseVertex(s);
    hazePatch(s);
    s.uniforms.uSrc = { value: SOURCE_COLORS.map((c) => new THREE.Color(c)) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInf; attribute float aU; varying vec3 vCol; varying float vU; flat varying vec4 vInf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol = aCol.rgb; vU = aU; vInf = aInf;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight, uLate, uSource; uniform vec3 uSrc[4];
        varying vec3 vCol; varying float vU; flat varying vec4 vInf;
        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `
        vec3 base = pow(vCol, vec3(2.2));
        float roof = step(8.5, vInf.z), plain = (1. - roof) * step(vInf.z, .5);
        // Windows are decoration: a regular grid, not surveyed openings.
        vec2 g = vec2(vU / 2.9, vW.y / 3.3), cell = floor(g), f = fract(g);
        vec2 fw = fwidth(g);
        float near = 1. - smoothstep(.35, 1.1, max(fw.x, fw.y));
        vec2 aa = fw * .75 + .01;
        float pane = smoothstep(.2 - aa.x, .2 + aa.x, f.x) * (1. - smoothstep(.8 - aa.x, .8 + aa.x, f.x))
                   * smoothstep(.28 - aa.y, .28 + aa.y, f.y) * (1. - smoothstep(.8 - aa.y, .8 + aa.y, f.y));
        pane = mix(.31, pane, near) * plain;
        float tall = smoothstep(18., 70., vInf.w);
        vec3 glass = mix(vec3(.10, .13, .15), vec3(.13, .21, .26), tall);
        base = mix(base, glass, pane * mix(.42, .72, tall) * (1. - uSource * .7));
        base *= mix(1., .8, (1. - roof) * (1. - smoothstep(0., 7., vW.y)));
        vec3 srcCol = uSrc[int(vInf.y + .5)];
        base = mix(base, srcCol * mix(.8, 1., roof), uSource * .88);
        diffuseColor.rgb = base;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float r = h21(cell + vInf.x * 7.13), lit = mix(.17, .34, tall) * mix(1., .3, uLate) * mix(.45, 1.4, h21(vec2(vInf.x * 3.1, floor(cell.y / 3.))));
        float on = mix(lit, step(1. - lit, r), near);
        float pick = h21(cell.yx + vInf.x * 3.7);
        vec3 lamp = mix(vec3(1., .62, .27), vec3(.92, .93, 1.), step(.72, pick)) * mix(.55, 1.15, pick);
        totalEmissiveRadiance += lamp * pane * on * uNight * (1. - uSource * .85) * 1.1;
        // Street light catching the lowest floors.
        totalEmissiveRadiance += base * vec3(1., .66, .38) * uNight * (.34 * (1. - roof) * exp(-vW.y / 11.) + .035);
        totalEmissiveRadiance += srcCol * uSource * uNight * .16;`);
  };
  return m;
}
