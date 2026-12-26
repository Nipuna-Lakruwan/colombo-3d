// Reads the live river feed and decides what can honestly be said about it.
export const FEED_URL = 'https://nipuna-lakruwan.github.io/lanka-flood-forecast/forecast.json';
export const STATION = 'Nagalagam Street';
/** Past this age a reading is called old. It is also the shortest forecast, so by then that has expired too. */
export const STALE_HOURS = 6;
const HOUR = 3600e3;

export type LevelStatus = 'below' | 'alert' | 'minor' | 'major' | 'unknown';
export interface Thresholds { alert: number; minor: number; major: number }
export interface Reading {
  time: number; level: number; thresholds: Thresholds | null;
  forecast: { hours: number; level: number }[]; possibleHigh12h: number | null;
  history: { time: number; level: number }[];
}
export type RiverState =
  | { kind: 'loading' }
  | { kind: 'fresh' | 'stale'; reading: Reading }
  | { kind: 'offline'; reading: Reading | null; reason: string };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Takes the whole feed, returns the one station, or throws with a plain reason. */
export function parseFeed(json: unknown): Reading {
  const stations = (json as { stations?: unknown })?.stations;
  if (!Array.isArray(stations)) throw new Error('The feed is not in the expected format');
  const s = stations.find((x) => x?.station === STATION);
  if (!s) throw new Error(`${STATION} is missing from the feed`);
  const level = num(s.level_m), time = Date.parse(s.time);
  if (level === null || Number.isNaN(time)) throw new Error(`${STATION} has no usable reading`);
  const t = s.thresholds_m ?? {};
  const [alert, minor, major] = [num(t.alert), num(t.minor), num(t.major)];
  const forecast = Object.entries((s.forecast_m ?? {}) as Record<string, unknown>)
    .map(([k, v]) => ({ hours: Number.parseInt(k, 10), level: num(v) }))
    .filter((f): f is { hours: number; level: number } => Number.isFinite(f.hours) && f.level !== null)
    .sort((a, b) => a.hours - b.hours);
  const history = (Array.isArray(s.history) ? s.history : [])
    .map((h: unknown) => (Array.isArray(h) ? { time: Date.parse(h[0]), level: num(h[1]) } : { time: NaN, level: null }))
    .filter((h: { time: number; level: number | null }): h is { time: number; level: number } => !Number.isNaN(h.time) && h.level !== null);
  return {
    time, level, forecast, history, possibleHigh12h: num(s.possible_high_12h_m),
    thresholds: alert !== null && minor !== null && major !== null ? { alert, minor, major } : null,
  };
}

/**
 * Age comes from the clock, not the feed's `hours_since_reading`: that field counts from the feed's own
 * newest reading, so it stays at 0 even when the whole feed has stopped updating.
 */
export const ageHours = (r: Reading, now: number): number => (now - r.time) / HOUR;

export function assess(r: Reading, now: number): RiverState {
  const age = ageHours(r, now);
  return { kind: age > STALE_HOURS || age < -1 ? 'stale' : 'fresh', reading: r };
}

export function statusOf(level: number, t: Thresholds | null): LevelStatus {
  if (!t) return 'unknown';
  return level >= t.major ? 'major' : level >= t.minor ? 'minor' : level >= t.alert ? 'alert' : 'below';
}

/** Forecasts count from the reading, so each gets a clock time and is marked once that time is gone. */
export const forecastPoints = (r: Reading, now: number) =>
  r.forecast.map((f) => ({ ...f, time: r.time + f.hours * HOUR, passed: r.time + f.hours * HOUR <= now }));

const CACHE = 'colombo3d.river';
export async function loadRiver(url = FEED_URL, now = Date.now()): Promise<RiverState> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(25_000), cache: 'no-cache' });
    if (!res.ok) throw new Error(`The feed answered with an error (${res.status})`);
    const reading = parseFeed(await res.json());
    try { localStorage.setItem(CACHE, JSON.stringify(reading)); } catch { /* storage can be blocked */ }
    return assess(reading, now);
  } catch (e) {
    let saved: Reading | null = null;
    try { saved = JSON.parse(localStorage.getItem(CACHE) ?? 'null'); } catch { /* ignore a broken cache */ }
    const network = e instanceof TypeError || (e as Error).name === 'TimeoutError' || (e as Error).name === 'SyntaxError';
    return { kind: 'offline', reading: saved, reason: network ? 'The river feed could not be reached' : (e as Error).message };
  }
}

export const metres = (v: number) => `${v.toFixed(2)} m`;
export const feet = (v: number) => `${(v / 0.3048).toFixed(1)} ft`;
export function colomboTime(ms: number, withDay = true): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}),
  }).format(ms).replace(',', '');
}
export function ageText(h: number): string {
  if (h < 0) return 'ahead of this device’s clock';
  if (h < 1) return 'less than an hour old';
  if (h < 48) return `${Math.round(h)} ${Math.round(h) === 1 ? 'hour' : 'hours'} old`;
  return `${Math.round(h / 24)} days old`;
}
