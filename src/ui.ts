import { ageHours, ageText, colomboTime, feet, forecastPoints, metres, statusOf, type LevelStatus, type Reading, type RiverState } from './river';
import type { CityData } from './types';
import type { BuildingInfo } from './scene/buildings';
import { SOURCE_COLORS } from './scene/buildings';
import { sunAt } from './sun';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const STATUS_TEXT: Record<LevelStatus, string> = {
  below: 'Below the alert level', alert: 'At or above the alert level', minor: 'At or above the minor flood level',
  major: 'At or above the major flood level', unknown: 'No thresholds in the feed',
};
const TONE: Record<LevelStatus, string> = { below: '#fff', alert: 'var(--alert)', minor: 'var(--minor)', major: 'var(--major)', unknown: '#fff' };

function staff(r: Reading): string {
  const H = 168, top = Math.max(2.6, r.level * 1.1), y = (m: number) => H - (Math.max(0, m) / top) * H;
  const t = r.thresholds;
  const band = (a: number, b: number, c: string) => `<rect x="0" y="${y(b)}" width="9" height="${y(a) - y(b)}" fill="${c}"/>`;
  let ticks = '';
  for (let i = 0; i <= top * 10; i++) ticks += `<rect x="9" y="${y(i / 10) - 0.5}" width="${i % 10 ? (i % 5 ? 4 : 8) : 13}" height="1" fill="#15191b"/>${i % 10 || !i ? '' : `<text x="36" y="${y(i / 10) + 4}" font-size="12" font-weight="700" text-anchor="end" fill="#15191b">${i / 10}</text>`}`;
  return `<svg width="62" height="${H + 8}" viewBox="0 -4 62 ${H + 8}" role="img" aria-label="Gauge board showing ${metres(r.level)}">
    <rect x="0" y="0" width="40" height="${H}" fill="#f6f4ec"/>${t ? band(t.alert, t.minor, '#f0b429') + band(t.minor, t.major, '#e8743b') + band(t.major, top, '#c8362f') : ''}
    <rect x="9" y="${y(r.level)}" width="31" height="${H - y(r.level)}" fill="#2aa7d6" opacity=".55"/>${ticks}
    <path d="M42 ${y(r.level)}l9-6v12z" fill="#49c7f0"/></svg>`;
}

function chart(r: Reading): string {
  const h = r.history.slice(-72);
  if (h.length < 3) return '';
  const W = 264, H = 48, t0 = h[0].time, t1 = h.at(-1)!.time, max = Math.max(...h.map((p) => p.level), 0.1) * 1.1, min = Math.min(0, ...h.map((p) => p.level));
  const pts = h.map((p) => `${(((p.time - t0) / (t1 - t0)) * W).toFixed(1)},${(H - 2 - ((p.level - min) / (max - min)) * (H - 4)).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Level over the ${Math.round((t1 - t0) / 3600e3)} hours before the reading, between ${metres(Math.min(...h.map((p) => p.level)))} and ${metres(Math.max(...h.map((p) => p.level)))}"><polyline points="${pts}" fill="none" stroke="#49c7f0" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
    <div class="dim">${Math.round((t1 - t0) / 3600e3)} hours before: ${Math.min(...h.map((p) => p.level)).toFixed(2)} to ${metres(Math.max(...h.map((p) => p.level)))}</div>`;
}

export function renderRiver(s: RiverState, now: number, retry: () => void): void {
  const body = $('river-body'), short = $('r-short');
  if (s.kind === 'loading') { short.textContent = 'Loading'; body.innerHTML = '<p class="dim">Loading the latest reading</p>'; return; }
  const fine = `<p class="fine">Metres on this gauge’s own scale. Not depth in the streets, and not height above sea level. Forecasts come from a research model. This is not an official warning service: follow the <a href="https://www.dmc.gov.lk" target="_blank" rel="noopener">Disaster Management Centre</a> and the Irrigation Department.</p>`;
  const r = s.reading;
  if (s.kind === 'offline' && !r) {
    short.textContent = 'No reading';
    body.innerHTML = `<div class="note off">${esc(s.reason)}, and no earlier reading is saved here. The level is unknown.<button type="button">Try again</button></div>${fine}`;
  } else if (r) {
    const age = ageHours(r, now), old = s.kind !== 'fresh', st = statusOf(r.level, r.thresholds), t = r.thresholds;
    short.textContent = old ? `${metres(r.level)}, ${s.kind === 'offline' ? 'offline' : ageText(age)}` : metres(r.level);
    const note = s.kind === 'offline'
      ? `<div class="note off">${esc(s.reason)}. This is the last reading saved on this device, ${ageText(age)}.<button type="button">Try again</button></div>`
      : old ? `<div class="note">This reading is ${ageText(age)}. The river may have changed since.</div>` : '';
    const rows = forecastPoints(r, now).map((f) => `<tr class="${f.passed ? 'passed' : ''}"><th>${colomboTime(f.time)}${f.passed ? ' (passed)' : ''}</th><td>${metres(f.level)}</td></tr>`).join('');
    body.innerHTML = `<div class="dim where">Gauge at Nagalagam Street</div>${note}<div class="now ${old ? 'old' : ''}">${staff(r)}<div>
      <div class="big">${r.level.toFixed(2)}<small>m (${feet(r.level)})</small></div>
      <div class="state" style="color:${TONE[st]}">${old && st !== 'unknown' ? 'Was ' + STATUS_TEXT[st].toLowerCase() : STATUS_TEXT[st]}</div>
      <div class="dim">Read ${colomboTime(r.time)}, Colombo time</div>
      ${t ? `<table><tr><th>Alert</th><td>${metres(t.alert)}</td></tr><tr><th>Minor flood</th><td>${metres(t.minor)}</td></tr><tr><th>Major flood</th><td>${metres(t.major)}</td></tr></table>` : ''}</div></div>
      ${chart(r)}${rows ? `<table aria-label="Forecast"><caption>Forecast from that reading</caption>${rows}${r.possibleHigh12h !== null ? `<tr><th>High estimate, first 12 h</th><td>${metres(r.possibleHigh12h)}</td></tr>` : ''}</table>` : ''}${fine}`;
  }
  body.querySelector('button')?.addEventListener('click', retry);
}

const SOURCE_NAME = ['Estimated from type and footprint', 'Worked out from mapped floors', 'Height in OpenStreetMap', 'Published height, cited'];
export function renderPick(b: BuildingInfo): void {
  $('pick').innerHTML = `<strong>${b.name ? esc(b.name) : 'Unnamed building'}</strong>${b.source < 2 ? 'About ' : ''}${b.source < 2 ? Math.round(b.height) : b.height} m tall<br><span class="sw" style="background:${SOURCE_COLORS[b.source]}"></span> <span class="dim">${SOURCE_NAME[b.source]}</span>`;
}
export function renderLegend(c: CityData): void {
  const n = c.meta.counts;
  const rows = [n.estimated, n.floors, n.mapped, n.cited].map((v, i) => !v ? '' : `<li><span class="sw" style="background:${SOURCE_COLORS[i]}"></span>${SOURCE_NAME[i]}<b>${v.toLocaleString('en')}</b></li>`).reverse();
  $('legend').innerHTML = `<strong>Where each height comes from</strong><ul>${rows.join('')}</ul><p class="fine">${Math.round((n.estimated / n.total) * 100)}% are estimates. Tap a building for its own.</p>`;
}

export function renderAbout(c: CityData): void {
  const k = c.meta.check, d = c.meta.osmDate?.slice(0, 10);
  $('info-body').innerHTML = `<h2>What is real here</h2>
  <p>Building outlines, roads, railways, water and coast are from OpenStreetMap${d ? `, downloaded ${d}` : ''}. The sun follows its true path for today’s date in Sri Lanka.</p>
  ${c.meta.estimate === 'town' ? '' : '<p>Some buildings are missing. Pettah is far denser than it looks here, because many of its buildings are not in OpenStreetMap yet.</p>'}
  <h3>Heights</h3>
  <p>Most buildings here have no mapped height. In order, the app uses a published height for a few landmarks, a height in OpenStreetMap, the mapped floor count (3.3 m a floor, 3.6 m from 12 floors up), and otherwise an estimate: ${c.meta.estimate === 'town' ? 'one floor, or a typical figure for a church or warehouse' : 'one to four floors by footprint size, or a typical figure for the type, such as a school or warehouse'}.</p>
  ${c.meta.estimate === 'town' && k.upTo20m ? `<p>Checked against the ${k.upTo20m.n.toLocaleString('en')} buildings with mapped floors, the estimate is right for ${Math.round(k.upTo20m.withinHalfFloor * 100)}%. The rest are nearly all taller, so two-storey homes nobody has tagged will look too low.</p>` : ''}
  ${k.upTo20m && k.over20m ? `<p>Tested on buildings with known heights or floors: for those up to 20 m the rule is typically ${k.upTo20m.medianAbsErrorM} m out (${k.upTo20m.n} buildings). For taller ones it falls about ${Math.abs(k.over20m.medianErrorM)} m short (${k.over20m.n}), so a tower nobody has tagged will look far too low.</p>` : ''}
  <h3>Drawn for looks</h3>
  <p>Wall and roof colours, windows, which lights are on, street lamps and road widths are decoration. The ground is flat.${c.lotus ? ' The Lotus Tower’s height is cited but its shape is drawn by hand.' : ''}</p>
  ${c.lotus ? `<h3>The river</h3>
  <p>The level is one gauge at Nagalagam Street, from the <a href="https://nipuna-lakruwan.github.io/lanka-flood-forecast/" target="_blank" rel="noopener">Lanka Flood Forecast</a> project, using Irrigation Department readings collected by <a href="https://github.com/nuuuwan/lk_irrigation" target="_blank" rel="noopener">lk_irrigation</a>. The board in the scene is enlarged. The water itself does not move with the reading.</p>
  <p>No flooded areas are shown. A gauge reading says nothing about which streets would flood without ground levels, drainage and flood defences, and this map has none of them.</p>` : ''}
  <h3>Credits</h3>
  <p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, under the ODbL.</p>`;
}

/** Paints the slider with the sky through the day and marks sunrise and sunset. */
export function paintSlider(day: number): void {
  const stops: string[] = [];
  for (let h = 0; h <= 24; h += 0.5) {
    const a = sunAt(day, h).altitude;
    stops.push(`${a < -8 ? '#26345e' : a < -1 ? '#7a5b86' : a < 8 ? '#f0a35e' : '#9fd0e6'} ${((h / 24) * 100).toFixed(1)}%`);
  }
  $('hour').style.setProperty('--track', `linear-gradient(90deg, ${stops.join(',')})`);
}
