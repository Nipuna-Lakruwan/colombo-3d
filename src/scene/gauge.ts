import * as THREE from 'three';
import { project } from '../types';
import type { Reading, RiverState } from '../river';

export const GAUGE = project(6.96027242132317, 79.87858326530204);
/** The board is drawn far larger than life so it can be seen from the air: one metre of river is 45 m of board. */
export const GAUGE_SCALE = 45;
const TOP = 2.6, W = 128, H = 1024, WIDTH = 14;
export const BAND = { alert: '#f0b429', minor: '#e8743b', major: '#c8362f' };

export function buildGauge() {
  const group = new THREE.Group();
  group.position.set(GAUGE[0], 0, -GAUGE[1]);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, TOP * GAUGE_SCALE), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
  board.position.y = (TOP * GAUGE_SCALE) / 2;
  const marker = new THREE.Mesh(new THREE.TorusGeometry(15, 1.5, 10, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#49c7f0', toneMapped: false }));
  group.add(board, marker);

  const draw = (r: Reading | null, dim: boolean) => {
    const c = canvas.getContext('2d')!;
    const y = (m: number) => H - (m / TOP) * H;
    c.globalAlpha = 1;
    c.fillStyle = dim ? '#c9cccb' : '#f6f4ec';
    c.fillRect(0, 0, W, H);
    const t = r?.thresholds;
    if (t) for (const [from, to, color] of [[t.alert, t.minor, BAND.alert], [t.minor, t.major, BAND.minor], [t.major, TOP, BAND.major]] as const) {
      c.globalAlpha = dim ? 0.55 : 1;
      c.fillStyle = color; c.fillRect(0, y(to), 44, y(from) - y(to));
    }
    c.globalAlpha = 1;
    c.fillStyle = '#15191b'; c.font = '700 54px system-ui'; c.textAlign = 'right'; c.textBaseline = 'middle';
    for (let i = 0; i <= TOP * 10; i++) {
      const whole = i % 10 === 0;
      c.fillRect(44, y(i / 10) - (whole ? 4 : 2), whole ? 40 : i % 5 ? 14 : 26, whole ? 8 : 4);
      if (whole && i) c.fillText(String(i / 10), W - 8, y(i / 10));
    }
    if (r) { c.fillStyle = dim ? '#7f9aa6' : '#2aa7d6'; c.globalAlpha = 0.75; c.fillRect(84, y(r.level), W - 84, H - y(r.level)); }
    tex.needsUpdate = true;
  };
  draw(null, true);
  marker.visible = false;

  return {
    group,
    setState(s: RiverState) {
      const r = s.kind === 'loading' ? null : s.reading;
      const dim = s.kind !== 'fresh';
      draw(r, dim);
      marker.visible = !!r;
      if (r) marker.position.y = THREE.MathUtils.clamp(r.level, 0, TOP) * GAUGE_SCALE;
      (marker.material as THREE.MeshBasicMaterial).color.set(dim ? '#8fa3ab' : '#49c7f0');
    },
    face(cam: THREE.Vector3) { board.rotation.y = Math.atan2(cam.x - group.position.x, cam.z - group.position.z); },
  };
}
