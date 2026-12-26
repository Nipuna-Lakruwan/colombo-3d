import * as THREE from 'three';
import { U, HAZE_GLSL } from './shared';
import { sunAt } from '../sun';

// Light by the sun's altitude. Colours are chosen for the look, positions are calculated.
interface Key { alt: number; haze: string; sun: string; zenith: string; light: string; power: number; ambient: number; sky: string; ground: string; fog: number }
const KEYS: Key[] = [
  { alt: -14, haze: '#2b3048', sun: '#2f3148', zenith: '#070c1a', light: '#93a9d8', power: 0.5, ambient: 0.8, sky: '#4a63a0', ground: '#22222c', fog: 8500 },
  { alt: -6, haze: '#414867', sun: '#8d5b66', zenith: '#101c3d', light: '#93a9d8', power: 0.12, ambient: 1.05, sky: '#5468a8', ground: '#33303c', fog: 8200 },
  { alt: -1, haze: '#988a9f', sun: '#eb9a6a', zenith: '#2c4878', light: '#ffa56c', power: 0.4, ambient: 1.7, sky: '#8c97c4', ground: '#5d4a48', fog: 8000 },
  { alt: 6, haze: '#d9b79c', sun: '#ffbd76', zenith: '#4b7fae', light: '#ffc083', power: 2.1, ambient: 1.25, sky: '#b4c6dd', ground: '#87705c', fog: 8200 },
  { alt: 25, haze: '#c7d9df', sun: '#dfe3da', zenith: '#3f87bd', light: '#fff0d6', power: 2.9, ambient: 1.55, sky: '#cfe2ef', ground: '#9a8d76', fog: 9500 },
  { alt: 60, haze: '#c4dbe4', sun: '#cfe0e4', zenith: '#2f7ab8', light: '#fffaf0', power: 3.1, ambient: 1.65, sky: '#d4e6f2', ground: '#a0947e', fog: 10000 },
];

export class Sky {
  readonly light = new THREE.DirectionalLight();
  readonly ambient = new THREE.HemisphereLight();
  readonly dome: THREE.Mesh;
  private dir = new THREE.Vector3(0, 1, 0);
  private shadowKey = '';

  constructor(scene: THREE.Scene, shadowSize: number) {
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthTest: false, depthWrite: false, uniforms: { ...U },
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uZenith, uSunColor; uniform float uNight;
        ${HAZE_GLSL}
        float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        void main() {
          vec3 d = normalize(vD);
          float up = max(d.y, 0.);
          vec3 c = mix(hazeColor(d), uZenith, 1. - exp(-up * 3.4));
          float s = dot(d, uSunDir);
          c += uSunColor * (smoothstep(.99985, .99993, s) * 3. + pow(max(s, 0.), 350.) * .25) * step(-.02, uSunDir.y);
          vec3 q = d * 240., i = floor(q);
          float star = step(.9965, h31(i)) * (1. - smoothstep(.1, .45, length(fract(q) - .5)));
          c += star * uNight * smoothstep(.06, .5, d.y) * .7;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -20;
    const sh = this.light.shadow;
    this.light.castShadow = true;
    sh.mapSize.set(shadowSize, shadowSize);
    sh.camera.near = 100; sh.camera.far = 6000;
    sh.normalBias = 2.5; sh.bias = -0.0006;
    scene.add(this.dome, this.light, this.light.target, this.ambient);
  }

  setTime(day: number, hour: number) {
    const { altitude, azimuth } = sunAt(day, hour);
    let i = 0;
    while (i < KEYS.length - 2 && altitude > KEYS[i + 1].alt) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((altitude - a.alt) / (b.alt - a.alt), 0, 1);
    const mix = (c: THREE.Color, k: 'haze' | 'sun' | 'zenith' | 'light' | 'sky' | 'ground') => c.set(a[k]).lerp(new THREE.Color(b[k]), t);
    const n = (k: 'power' | 'ambient' | 'fog') => a[k] + (b[k] - a[k]) * t;
    mix(U.uHaze.value, 'haze'); mix(U.uHazeSun.value, 'sun'); mix(U.uZenith.value, 'zenith');
    U.uFogFar.value = n('fog');
    const al = THREE.MathUtils.degToRad(altitude), az = THREE.MathUtils.degToRad(azimuth);
    const sun = U.uSunDir.value.set(Math.cos(al) * Math.sin(az), Math.sin(al), -Math.cos(al) * Math.cos(az));
    // Below the horizon a dim, fixed light stands in for moon and sky glow, so night buildings keep their shape.
    if (altitude > -3) this.dir.copy(sun).setY(Math.max(sun.y, 0.16)).normalize(); else this.dir.set(-0.5, 0.75, 0.35).normalize();
    this.light.intensity = n('power') * (altitude > -6 && altitude < -1 ? Math.abs(altitude + 3) / 3 : 1);
    // Low sun would put the whole city in one long shadow, so shadows soften towards sunset.
    this.light.shadow.intensity = 0.3 + 0.62 * THREE.MathUtils.smoothstep(altitude, 2, 16);
    mix(this.light.color, 'light');
    U.uSunColor.value.copy(this.light.color).multiplyScalar(altitude > -1 ? Math.min(1.4, n('power') / 2) : 0);
    mix(this.ambient.color, 'sky'); mix(this.ambient.groundColor, 'ground');
    this.ambient.intensity = n('ambient');
    U.uNight.value = 1 - THREE.MathUtils.smoothstep(altitude, -5, 3);
    U.uLate.value = hour > 12 ? THREE.MathUtils.smoothstep(hour, 21.5, 24) : 1 - THREE.MathUtils.smoothstep(hour, 4.6, 6);
    return altitude;
  }

  /** Aims the shadow camera at what the viewer looks at. True when the shadow map needs drawing again. */
  follow(focus: THREE.Vector3, distance: number): boolean {
    const size = THREE.MathUtils.clamp(distance * 1.3, 1000, 2750);
    const half = Math.ceil(size / 250) * 250, step = half / 8;
    const x = Math.round(focus.x / step) * step, z = Math.round(focus.z / step) * step;
    const key = `${half},${x},${z},${this.dir.x.toFixed(3)},${this.dir.y.toFixed(3)},${this.dir.z.toFixed(3)}`;
    if (key === this.shadowKey) return false;
    this.shadowKey = key;
    this.light.target.position.set(x, 0, z);
    this.light.position.copy(this.light.target.position).addScaledVector(this.dir, 3000);
    const c = this.light.shadow.camera;
    c.left = c.bottom = -half; c.right = c.top = half;
    c.updateProjectionMatrix();
    return true;
  }
}
