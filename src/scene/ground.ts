import * as THREE from 'three';
import { decodeLine, type CityData, type P2 } from '../types';
import { U, HAZE_GLSL, hazePatch } from './shared';

/** Everything flat is drawn first, in order, without depth. That avoids flicker between layers a few centimetres apart. */
const FLAT = { depthTest: false, depthWrite: false } as const;

class Mesher {
  pos: number[] = []; col: number[] = []; uv: number[] = []; idx: number[] = [];
  private v(x: number, y: number, c: THREE.Color, u = 0, w = 0) {
    this.pos.push(x, 0, -y); this.col.push(c.r, c.g, c.b); this.uv.push(u, w);
    return this.pos.length / 3 - 1;
  }
  polygon(rings: P2[][], color: string) {
    const c = new THREE.Color(color);
    const start = this.pos.length / 3;
    for (const r of rings) for (const p of r) this.v(p[0], p[1], c);
    const vec = rings.map((r) => r.map((p) => new THREE.Vector2(...p)));
    for (const t of THREE.ShapeUtils.triangulateShape(vec[0], vec.slice(1))) this.idx.push(start + t[0], start + t[1], start + t[2]);
  }
  /** A line with width and mitred joints. uv.x runs in metres along it, uv.y from -1 to 1 across it. */
  ribbon(line: P2[], width: number, color: string) {
    const c = new THREE.Color(color), n = line.length;
    let u = 0, prev = -1;
    for (let i = 0; i < n; i++) {
      const p = line[i], a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)];
      const dir = (s: P2, e: P2) => { const l = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1; return [(e[0] - s[0]) / l, (e[1] - s[1]) / l]; };
      const d1 = i ? dir(a, p) : dir(p, b), d2 = i < n - 1 ? dir(p, b) : d1;
      let mx = -(d1[1] + d2[1]), my = d1[0] + d2[0];
      const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
      const k = (width / 2) * Math.min(1.8, 1 / Math.max(0.3, mx * -d1[1] + my * d1[0]));
      if (i) u += Math.hypot(p[0] - a[0], p[1] - a[1]);
      const l = this.v(p[0] + mx * k, p[1] + my * k, c, u, 1);
      this.v(p[0] - mx * k, p[1] - my * k, c, u, -1);
      if (i) this.idx.push(prev, prev + 1, l, prev + 1, l + 1, l);
      prev = l;
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(this.idx);
    return g;
  }
}

export function buildGround(city: CityData) {
  const group = new THREE.Group();
  const [x0, y0, x1, y1] = city.meta.box;
  U.uBox.value.set(x0, -y1, x1, -y0);
  const add = (m: Mesher | THREE.BufferGeometry, mat: THREE.Material, order: number, shadow = false) => {
    const mesh = new THREE.Mesh(m instanceof Mesher ? m.geometry() : m, mat);
    mesh.renderOrder = order; mesh.receiveShadow = shadow; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };
  const polys = (m: Mesher, list: number[][][], color: string) => { for (const p of list) m.polygon(p.map(decodeLine), color); };

  // Sea to the horizon, then the unmapped country beyond the edge of the data.
  const sea = new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2);
  add(sea, waterMaterial('#0d5566', '#2f93a0', true), -10);
  const far = new Mesher();
  const R = 30000;
  if (city.meta.inland) far.polygon([[[-R, -R], [R, -R], [R, R], [-R, R]]], '#8d9a7c');
  else {
    const north = decodeLine(city.land[0]).filter((p) => p[1] > y1 - 1).reduce((a, p) => Math.min(a, p[0]), x1);
    const south = decodeLine(city.land[0]).filter((p) => p[1] < y0 + 1).reduce((a, p) => Math.min(a, p[0]), x1);
    far.polygon([[[x1, y0], [R, y0], [R, y1], [x1, y1]]], '#8d9a7c');
    far.polygon([[[north, y1], [R, y1], [R, R], [north + 4000, R]]], '#8d9a7c');
    far.polygon([[[south, y0], [south + 9000, -R], [R, -R], [R, y0]]], '#8d9a7c');
  }
  add(far, flatMaterial(), -9);

  if (city.coast.length) {
    const foam = new Mesher();
    for (const c of city.coast) foam.ribbon(decodeLine(c), 26, '#ffffff');
    add(foam, foamMaterial(), -8);
  }

  const land = new Mesher();
  for (const l of city.land) land.polygon([decodeLine(l)], city.meta.inland ? '#a3a37f' : '#b9ad95');
  polys(land, city.fields, '#93a765');
  polys(land, city.wetland, '#6f8760');
  polys(land, city.piers, '#a49c8c');
  polys(land, city.green, '#7f9660');
  polys(land, city.sand, '#dcc79c');
  add(land, flatMaterial(), -7, true);

  const water = new Mesher();
  polys(water, city.water, '#ffffff');
  for (const c of city.canals) water.ribbon(decodeLine(c), 10, '#ffffff');
  if (water.idx.length) add(water, waterMaterial('#2c5a50', '#5c8c78', false), -6);

  const top = new Mesher();
  polys(top, city.islets, '#7f9660');
  if (top.idx.length) add(top, flatMaterial(), -5, true);

  const rails = new Mesher();
  for (const r of city.rails) rails.ribbon(decodeLine(r), 3, '#6d6259');
  if (rails.idx.length) add(rails, flatMaterial(), -5, true);

  const roads = new Mesher();
  const tone = ['#5b5d5e', '#66686a', '#77766f', '#8a867b'];
  for (const cls of [3, 2, 1, 0]) for (const [c, w, line] of city.roads) if (c === cls) roads.ribbon(decodeLine(line), w, tone[cls]);
  add(roads, roadMaterial(), -4, true);
  return group;
}

function flatMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...FLAT, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    hazePatch(s);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .68, .42) * uNight * .085;');
  };
  return m;
}

function roadMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...FLAT, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    hazePatch(s);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vR;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vR; uniform float uNight;')
      .replace('#include <emissivemap_fragment>', `
        float a = (fract(vR.x / 30.) - .5) * 2.;
        float pool = exp(-a * a * 5.) * (1. - .45 * vR.y * vR.y);
        pool = mix(.42 + .5 * pool, .66, smoothstep(.12, .5, fwidth(vR.x) / 30.));
        totalEmissiveRadiance += vec3(1., .57, .24) * pool * uNight * .34;`);
  };
  return m;
}

const NOISE = /* glsl */ `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const WORLD_VERT = /* glsl */ `varying vec3 vW; varying vec2 vR;
void main() { vR = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const OUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>';

function waterMaterial(deep: string, shallow: string, sea: boolean) {
  return new THREE.ShaderMaterial({
    ...FLAT, side: THREE.DoubleSide,
    uniforms: { ...U, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) } },
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      varying vec3 vW; uniform float uTime, uNight; uniform vec3 uDeep, uShallow, uZenith, uSunColor;
      ${HAZE_GLSL}${NOISE}
      void main() {
        vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 v = toCam / dist;
        float calm = 1. / (1. + dist / 700.);
        vec2 p = vW.xz;
        float e = 1.2, t = uTime;
        #define H(q) (noise((q) * .045 + vec2(t * .12, t * .07)) * ${sea ? '3.2' : '1.0'} + noise((q) * .16 - vec2(t * .22, -t * .16)) * .8)
        float h = H(p);
        vec3 n = normalize(vec3((h - H(p + vec2(e, 0.))) * .16 * calm, 1., (h - H(p + vec2(0., e))) * .16 * calm));
        float fres = .03 + .97 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        vec3 sky = mix(hazeColor(r), uZenith, pow(clamp(r.y, 0., 1.), .55));
        float lightness = dot(uSunColor, vec3(.33)) * max(uSunDir.y, 0.) * .5 + .05;
        vec3 body = mix(uDeep, uShallow, noise(p * .0022) * .55 + .1) * (lightness + dot(uZenith, vec3(.4)));
        vec3 c = mix(body, sky, min(fres, .82));
        c += uSunColor * pow(max(dot(r, uSunDir), 0.), 260.) * .9 * step(0., uSunDir.y);
        gl_FragColor = vec4(applyHaze(c, vW, ${!sea}), 1.);
        ${OUT}
      }`,
  });
}

function foamMaterial() {
  return new THREE.ShaderMaterial({
    ...FLAT, side: THREE.DoubleSide, transparent: true, uniforms: { ...U }, vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying vec2 vR; uniform float uTime; uniform vec3 uSunColor, uZenith;
      ${HAZE_GLSL}${NOISE}
      void main() {
        float d = abs(vR.y);
        float wave = noise(vec2(vR.x * .03, uTime * .25)) * .5 + .35;
        float a = (1. - smoothstep(wave - .25, wave + .15, d)) * (.55 + .45 * noise(vW.xz * .3 + uTime * .3));
        vec3 c = vec3(.9) * (uSunColor * max(uSunDir.y, 0.) * .4 + uZenith * .5 + .05);
        gl_FragColor = vec4(applyHaze(c, vW, true), a * .75);
        ${OUT}
      }`,
  });
}
