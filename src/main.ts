import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { project, type CityData } from './types';
import { PLACES, type Label, type Place } from './places';
import { TourPath } from './tour';
import { clock, colomboNow, sunTimes } from './sun';
import { FEED_URL, assess, loadRiver, metres, type RiverState } from './river';
import { U } from './scene/shared';
import { Sky } from './scene/sky';
import { buildBuildings } from './scene/buildings';
import { buildGround } from './scene/ground';
import { buildLotus, LOTUS_HEIGHT } from './scene/lotus';
import { buildGauge, GAUGE_SCALE } from './scene/gauge';
import { $, paintSlider, renderAbout, renderLegend, renderPick, renderRiver } from './ui';

const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(max-width: 640px)').matches;
const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const maxRatio = Math.min(devicePixelRatio, 1.5);
let ratio = maxRatio;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, 4, 24000);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 60, maxDistance: 4200, maxPolarAngle: 1.5, zoomToCursor: true, screenSpacePanning: false });
const sky = new Sky(scene, phone ? 1024 : 2048);

interface World {
  place: Place; city: CityData; group: THREE.Group; buildings: ReturnType<typeof buildBuildings>;
  lotus: ReturnType<typeof buildLotus> | null; gauge: ReturnType<typeof buildGauge> | null; tour: TourPath | null;
  labels: { el: HTMLElement; pos: THREE.Vector3; gauge: boolean }[];
}
let world: World | null = null;
let river: RiverState = { kind: 'loading' };
let day = colomboNow().day;
let shadowsDirty = true;
type Mode = { kind: 'free' } | { kind: 'opening'; t: number } | { kind: 'tour'; t: number; stop: number; blend: number; from: THREE.Vector3; fromLook: THREE.Vector3 };
let mode: Mode = { kind: 'free' };

const world3 = ([lat, lon, h]: [number, number, number], o: { lat: number; lon: number }) => { const [x, y] = project(lat, lon, o); return new THREE.Vector3(x, h, -y); };

function setHour(h: number) {

  sky.setTime(day, h % 24);
  $<HTMLInputElement>('hour').value = String(h);
  $('clock').textContent = clock(h);
}

// Loading and switching places

function disposeWorld() {
  if (!world) return;
  scene.remove(world.group);
  world.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); for (const m of [o.material].flat()) (m as THREE.Material).dispose(); } });
  world = null;
  $('labels').replaceChildren();
}

let loadId = 0;
async function openPlace(id: Place['id'], opening: boolean) {
  const mine = ++loadId, place = PLACES[id], load = $('loading');
  load.textContent = `Loading ${place.title}`;
  load.classList.remove('done');
  for (const b of document.querySelectorAll<HTMLElement>('#places button')) b.setAttribute('aria-current', String(b.dataset.place === id));
  let city: CityData;
  try {
    const res = await fetch(`data/${id}.json`);
    if (!res.ok) throw new Error(String(res.status));
    city = await res.json();
  } catch {
    if (mine === loadId) load.textContent = `The map of ${place.title} could not be loaded. Check your connection and reload the page.`;
    return;
  }
  if (mine !== loadId) return;
  disposeWorld();
  stopTour();
  const o = city.meta.origin, group = new THREE.Group();
  const buildings = buildBuildings(city, project(place.center[0], place.center[1], o));
  const lotus = city.lotus ? buildLotus(city.lotus) : null, gauge = place.gauge ? buildGauge() : null;
  group.add(buildGround(city), buildings.group);
  if (lotus) group.add(lotus.group);
  if (gauge) { group.add(gauge.group); gauge.setState(river); }
  scene.add(group);
  const labels = place.labels.map((l: Label) => {
    const el = document.createElement('div');
    el.className = 'label';
    el.textContent = l.name;
    if (l.sub) el.append(Object.assign(document.createElement('small'), { textContent: l.sub }));
    return { el, pos: world3(l.at, o), gauge: false };
  });
  if (gauge) labels.unshift({ el: Object.assign(document.createElement('div'), { className: 'label gauge' }), pos: new THREE.Vector3(gauge.group.position.x, 2.6 * GAUGE_SCALE + 14, gauge.group.position.z), gauge: true });
  $('labels').replaceChildren(...labels.map((l) => l.el));
  world = { place, city, group, buildings, lotus, gauge, labels, tour: place.stops.length ? new TourPath(place.stops, o) : null };
  $('river').hidden = !place.gauge;
  $('fly').hidden = !world.tour;
  $('pick').hidden = true;
  document.title = place.gauge ? 'Colombo in 3D, with the live Kelani River level' : `${place.title} in 3D`;
  renderLegend(city); renderAbout(city); showRiver();
  const view = innerHeight > innerWidth ? place.tallView : place.view;
  camera.position.copy(world3(view.at, o));
  controls.target.copy(world3(view.look, o));
  controls.update();
  shadowsDirty = true;
  if (opening && !calm) startOpening(); else { U.uRise.value = 1; setHour(params.has('hour') ? Number(params.get('hour')) : 18.6); }
  load.classList.add('done');
}

// Opening: the city rises while afternoon turns to night

const OPEN_SECONDS = 13;
function startOpening() { stopTour(); mode = { kind: 'opening', t: 0 }; U.uRise.value = 0; setHour(16.4); }
function endOpening() { if (mode.kind !== 'opening') return; U.uRise.value = 1; mode = { kind: 'free' }; shadowsDirty = true; }

// Guided flight

function startTour() {
  if (!world?.tour) return;
  endOpening();
  $('pick').hidden = true;
  mode = { kind: 'tour', t: 0, stop: -1, blend: 0, from: camera.position.clone(), fromLook: controls.target.clone() };
  controls.enabled = false;
  $('fly').textContent = 'Stop flight';
  if (phone) setPanel(false);
}
function stopTour() {
  if (mode.kind !== 'tour') return;
  mode = { kind: 'free' };
  controls.enabled = true;
  $('caption').hidden = true;
  $('fly').textContent = 'Fly through';
  // Orbit around a point near the ground ahead, not the far focus of the flight.
  controls.update();
}
const tPos = new THREE.Vector3(), tLook = new THREE.Vector3();
function stepTour(m: Extract<Mode, { kind: 'tour' }>, dt: number) {
  const tour = world!.tour!, stops = world!.place.stops;
  m.blend = Math.min(1, m.blend + dt / 2.6);
  if (m.blend > 0.55) m.t += dt;
  const stop = tour.sample(m.t, tPos, tLook);
  const k = m.blend * m.blend * (3 - 2 * m.blend);
  camera.position.lerpVectors(m.from, tPos, k);
  // Leaving a low spot, climb first so the joining move clears the towers.
  if (k < 1) camera.position.y += Math.sin(k * Math.PI) * 260;
  controls.target.lerpVectors(m.fromLook, tLook, k);
  camera.lookAt(controls.target);
  if (stop !== m.stop) {
    m.stop = stop;
    const c = $('caption');
    c.hidden = false;
    c.children[0].textContent = stops[stop].title;
    c.children[1].textContent = stops[stop].text;
  }
  if (m.t >= tour.seconds) stopTour();
}

// River

function showRiver() {
  renderRiver(river, Date.now(), () => void refreshRiver());
  world?.gauge?.setState(river);
  const el = world?.labels.find((l) => l.gauge)?.el;
  if (!el) return;
  const r = river.kind === 'loading' ? null : river.reading;
  el.classList.toggle('old', river.kind !== 'fresh');
  el.textContent = r ? `Kelani gauge ${metres(r.level)}` : 'Kelani gauge';
  el.append(Object.assign(document.createElement('small'), { textContent: river.kind === 'fresh' ? 'board enlarged' : river.kind === 'stale' ? 'old reading, board enlarged' : river.kind === 'offline' ? (r ? 'offline, last saved' : 'no reading') : 'loading' }));
}
// In development only, ?feed=/fixtures/stale.json shows the panel with a prepared feed.
const feedUrl = (import.meta.env.DEV && params.get('feed')) || FEED_URL;
async function refreshRiver() { river = { kind: 'loading' }; showRiver(); river = await loadRiver(feedUrl); showRiver(); }
let lastRiver = Date.now();
setInterval(async () => {
  if (document.hidden) return;
  if (Date.now() - lastRiver > (river.kind === 'offline' ? 1 : 10) * 60e3 - 5e3) { lastRiver = Date.now(); river = await loadRiver(feedUrl); }
  else if (river.kind === 'fresh' || river.kind === 'stale') river = assess(river.reading, Date.now());
  showRiver();
}, 60e3);
function setPanel(open: boolean) { $('river-toggle').setAttribute('aria-expanded', String(open)); }

// Labels

type Rect = [number, number, number, number];
let covers: Rect[] = [], labelTick = 0;
const v = new THREE.Vector3();
function placeLabels(w: number, h: number) {
  // Labels keep clear of each other and of the panels.
  if (++labelTick % 20 === 1) covers = ['river', 'bar', 'places', 'legend', 'pick', 'caption'].map((id) => $(id).getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left, r.top, r.right, r.bottom]);
  const taken = [...covers];
  const show = U.uRise.value > 0.95;
  for (const l of world!.labels) {
    v.copy(l.pos).project(camera);
    const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h, dist = l.pos.distanceTo(camera.position);
    const bw = l.el.offsetWidth / 2 + 5, bh = l.el.offsetHeight + 4;
    const hit = taken.some(([a, b, c, d]) => x - bw < c && x + bw > a && y - bh < d && y > b);
    const on = show && v.z < 1 && x > bw && x < w - bw && y > bh && y < h && !hit && dist < (l.gauge ? 9000 : 4600);
    if (on) taken.push([x - bw, y - bh, x + bw, y]);
    l.el.style.opacity = on ? '1' : '0';
    if (on) l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
}

// Frame loop

const stats = { frames: 0, ms: [] as number[] };
Object.assign(window, { __city: { stats, renderer, camera, controls, setHour, startTour, U, seek: (t: number) => { if (mode.kind === 'tour') { mode.t = t; mode.blend = 1; } } } });
let last = performance.now(), slow = 0, fast = 0;
function resize() {
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 62 : 48;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

renderer.setAnimationLoop((now) => {
  const raw = now - last, dt = Math.min(raw / 1000, 0.1);
  last = now;
  if (!world) return;
  stats.frames++; stats.ms.push(raw); if (stats.ms.length > 1200) stats.ms.shift();
  // Drop resolution if the machine cannot keep up, and raise it again when there is room.
  if (raw < 250) { if (raw > 24) { slow++; fast = 0; } else { fast++; slow = Math.max(0, slow - 0.5); } }
  if (slow > 40 && ratio > 0.75) { ratio = Math.max(0.75, ratio - 0.25); slow = 0; resize(); }
  else if (fast > 900 && ratio < maxRatio) { ratio = Math.min(maxRatio, ratio + 0.25); fast = 0; resize(); }

  U.uTime.value += dt;
  if (mode.kind === 'opening') {
    mode.t += dt;
    const k = Math.min(1, mode.t / OPEN_SECONDS);
    U.uRise.value = Math.min(1, k * 1.15);
    setHour(16.4 + 2.3 * THREE.MathUtils.smoothstep(k, 0.25, 1));
    // Redrawing shadows is the costly part, and a third of the frames is enough while everything moves.
    if (stats.frames % 3 === 0) shadowsDirty = true;
    if (k >= 1) endOpening();
  }
  if (mode.kind === 'tour') stepTour(mode, dt);
  else {
    controls.update();
    const [x0, y0, x1, y1] = world.city.meta.box;
    controls.target.set(THREE.MathUtils.clamp(controls.target.x, x0, x1), THREE.MathUtils.clamp(controls.target.y, 0, 300), THREE.MathUtils.clamp(controls.target.z, -y1, -y0));
    camera.position.y = Math.max(camera.position.y, 8);
  }
  world.lotus?.update(U.uTime.value);
  world.gauge?.face(camera.position);
  if (world.gauge) world.gauge.group.visible = U.uRise.value > 0.9;
  camera.updateMatrixWorld();
  const wait = mode.kind === 'opening' && !shadowsDirty;
  if (!wait && (sky.follow(controls.target, camera.position.distanceTo(controls.target)) || shadowsDirty)) { renderer.shadowMap.needsUpdate = true; shadowsDirty = false; }
  renderer.render(scene, camera);
  placeLabels(innerWidth, innerHeight);
});

// Controls

$('hour').addEventListener('input', (e) => { endOpening(); setHour(Number((e.target as HTMLInputElement).value)); });
$('now').addEventListener('click', () => { endOpening(); const n = colomboNow(); day = n.day; paintSlider(day); setHour(n.hour); });
$('fly').addEventListener('click', () => (mode.kind === 'tour' ? stopTour() : startTour()));
$('replay').addEventListener('click', () => { if (calm) { U.uRise.value = 1; setHour(18.6); } else startOpening(); });
$('sources').addEventListener('click', (e) => {
  const on = U.uSource.value === 0;
  U.uSource.value = on ? 1 : 0;
  (e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on));
  $('legend').hidden = !on;
  $('pick').hidden = true;
});
$('about').addEventListener('click', () => $<HTMLDialogElement>('info').showModal());
$('river-toggle').addEventListener('click', () => setPanel($('river-toggle').getAttribute('aria-expanded') !== 'true'));
for (const b of document.querySelectorAll<HTMLElement>('#places button')) b.addEventListener('click', () => { if (b.dataset.place !== world?.place.id) void openPlace(b.dataset.place as Place['id'], true); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { stopTour(); $('pick').hidden = true; } });

let down: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; stopTour(); endOpening(); });
canvas.addEventListener('wheel', () => { stopTour(); endOpening(); }, { passive: true });
canvas.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || !world) return;
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  const hit = world.buildings.pick(ray);
  // The tower is a thin target from afar, so anything within 30 m of its axis counts.
  let tower = false;
  if (world.lotus) {
    const foot = world.lotus.group.position, near = new THREE.Vector3();
    tower = ray.ray.distanceSqToSegment(foot, foot.clone().setY(LOTUS_HEIGHT), near) < 30 ** 2
      && (!hit || near.distanceTo(camera.position) < hit.point.distanceTo(camera.position) + 30);
  }
  if (tower) renderPick({ name: 'Lotus Tower', height: LOTUS_HEIGHT, base: 0, source: 3 });
  else if (hit) renderPick(hit.info);
  $('pick').hidden = !hit && !tower;
});

resize();
paintSlider(day);
$('suns').title = Object.values(sunTimes(day)).map(clock).join(' to ');
if (phone) setPanel(false);
void refreshRiver();
void openPlace(params.get('place') === 'kandana' ? 'kandana' : 'colombo', !params.has('still'));
