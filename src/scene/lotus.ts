import * as THREE from 'three';
import type { P2 } from '../types';
import { U, hazePatch } from './shared';

/**
 * The Lotus Tower, modelled by hand. The 351.5 m total is the cited height; the levels where the shaft, bud and mast
 * change follow the parts mapped in OpenStreetMap (20, 210, 255, 268 and 295 m). Radii and curves are drawn by eye.
 */
export const LOTUS_HEIGHT = 351.5;

export function buildLotus([x, y]: P2) {
  const group = new THREE.Group();
  group.position.set(x, 0, -y);
  const make = (color: string, glow: string, amount: number) => {
    const m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      hazePatch(s);
      s.uniforms.uGlow = { value: new THREE.Color(glow) };
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight; uniform vec3 uGlow;')
        .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += uGlow * uNight * ${amount.toFixed(2)};`);
    };
    m.customProgramCacheKey = () => `lotus${amount}`;
    return m;
  };
  const lathe = (pts: [number, number][], mat: THREE.Material, seg = 48) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), mat);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const stone = make('#dfe3da', '#5f7fae', 0.22), green = make('#7ea386', '#2f8f62', 0.4), petal = make('#b0457f', '#e0408f', 0.85), gold = make('#e3c37a', '#ffc46a', 0.9);

  lathe([[0, 0], [46, 0], [46, 9], [40, 11], [40, 18], [0, 20]], stone, 64);
  lathe([[15, 20], [12.5, 50], [11, 110], [10.5, 190], [12, 206], [14, 212]], green);
  // The bud: petals open outward and up around a round core.
  lathe([[13, 210], [17, 216], [20, 226], [20.5, 240], [19, 252], [15, 257], [0, 259]], stone);
  const shape = new THREE.Shape();
  shape.moveTo(-5, 0);
  shape.bezierCurveTo(-13, 16, -9, 36, 0, 48);
  shape.bezierCurveTo(9, 36, 13, 16, 5, 0);
  const blade = new THREE.ShapeGeometry(shape, 14);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const px = p.getX(i), h = p.getY(i) / 48;
    const r = 13 + 15 * Math.sin(Math.min(1, h * 1.05) * 1.9) - 3 * h * h;
    p.setXYZ(i, px, 208 + h * 46, r - (px * px) / 26);
  }
  blade.computeVertexNormals();
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(blade, petal);
    m.rotation.y = (i / 8) * Math.PI * 2;
    m.castShadow = true;
    group.add(m);
  }
  lathe([[17, 255], [17.5, 258], [10, 262], [9, 268], [0, 268]], gold, 32);
  lathe([[5, 268], [4, 280], [3, 295], [1.8, 297], [1.2, 325], [0.5, LOTUS_HEIGHT]], stone, 16);

  // Aviation light at the tip.
  const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ff4a3a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  dot.position.y = LOTUS_HEIGHT;
  dot.scale.setScalar(26);
  group.add(dot);
  return {
    group,
    update(t: number) {
      const g = THREE.MathUtils.clamp((U.uRise.value - 0.72) / 0.26, 0, 1);
      group.scale.y = Math.max(0.0001, 1 - (1 - g) ** 3);
      group.visible = g > 0;
      dot.material.opacity = U.uNight.value * (0.35 + 0.65 * Math.max(0, Math.sin(t * 2.2)));
    },
  };
}

export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, '#fff'); g.addColorStop(0.2, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
