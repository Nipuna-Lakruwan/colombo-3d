import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { ageHours, ageText, assess, colomboTime, forecastPoints, loadRiver, parseFeed, statusOf } from '../src/river';

// A copy of the live feed from 26 December 2026, cut down to this station.
const feed = JSON.parse(readFileSync('tests/fixtures/feed.json', 'utf8'));
const readAt = Date.parse('2026-12-25T23:00:00Z');
const H = 3600e3;
const edit = (patch: object) => ({ ...feed, stations: [{ ...feed.stations[0], ...patch }] });

describe('parseFeed', () => {
  it('reads the station from the real feed', () => {
    const r = parseFeed(feed);
    expect(r.level).toBe(0.37);
    expect(r.time).toBe(readAt);
    expect(r.thresholds).toEqual({ alert: 1.2192, minor: 1.524, major: 2.1336 });
    expect(r.forecast).toEqual([{ hours: 6, level: 0.31 }, { hours: 12, level: 0.42 }, { hours: 24, level: 0.43 }]);
    expect(r.possibleHigh12h).toBe(0.48);
    expect(r.history).toHaveLength(72);
  });
  it('refuses a feed it cannot trust', () => {
    expect(() => parseFeed(null)).toThrow(/format/);
    expect(() => parseFeed({ stations: [{ station: 'Hanwella' }] })).toThrow(/missing/);
    expect(() => parseFeed(edit({ level_m: null }))).toThrow(/no usable/);
    expect(() => parseFeed(edit({ level_m: '0.37' }))).toThrow(/no usable/);
    expect(() => parseFeed(edit({ time: 'soon' }))).toThrow(/no usable/);
  });
  it('keeps the level when optional parts are missing or broken', () => {
    const r = parseFeed(edit({ thresholds_m: { alert: 1.2 }, forecast_m: { '6h': null, '12h': 0.4 }, history: [['bad', 1], ['2026-12-25T22:00:00Z', null], 7], possible_high_12h_m: undefined }));
    expect(r.thresholds).toBeNull();
    expect(r.forecast).toEqual([{ hours: 12, level: 0.4 }]);
    expect(r.history).toEqual([]);
    expect(r.possibleHigh12h).toBeNull();
  });
});

describe('age', () => {
  const r = parseFeed(feed);
  it('is fresh up to six hours, then stale', () => {
    expect(assess(r, readAt + 5.9 * H).kind).toBe('fresh');
    expect(assess(r, readAt + 6.1 * H).kind).toBe('stale');
  });
  it('uses the clock, not hours_since_reading, which says 0 in this feed', () => {
    expect(feed.stations[0].hours_since_reading).toBe(0);
    expect(assess(r, readAt + 72 * H).kind).toBe('stale');
    expect(ageHours(r, readAt + 72 * H)).toBe(72);
  });
  it('does not trust a reading from the future', () => expect(assess(r, readAt - 3 * H).kind).toBe('stale'));
  it('describes age in plain words', () => {
    expect([0.4, 1, 10.2, 72].map(ageText)).toEqual(['less than an hour old', '1 hour old', '10 hours old', '3 days old']);
  });
  it('marks forecasts whose time has gone', () => {
    expect(forecastPoints(r, readAt + 10 * H).map((f) => f.passed)).toEqual([true, false, false]);
  });
  it('shows Colombo time wherever the visitor is', () => expect(colomboTime(readAt)).toBe('Sat 26 Dec 04:30'));
});

describe('statusOf', () => {
  const t = { alert: 1.2192, minor: 1.524, major: 2.1336 };
  it('changes exactly at each threshold', () => {
    expect([1.21, 1.2192, 1.53, 2.1336, 3].map((v) => statusOf(v, t))).toEqual(['below', 'alert', 'minor', 'major', 'major']);
  });
  it('says unknown without thresholds', () => expect(statusOf(9, null)).toBe('unknown'));
});

describe('loadRiver', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  it('goes offline with nothing saved, then with the last reading once there is one', async () => {
    vi.stubGlobal('localStorage', store());
    vi.stubGlobal('fetch', async () => { throw new TypeError('failed'); });
    expect(await loadRiver('x', readAt)).toMatchObject({ kind: 'offline', reading: null });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(feed)));
    expect((await loadRiver('x', readAt + H)).kind).toBe('fresh');
    vi.stubGlobal('fetch', async () => { throw new TypeError('failed'); });
    expect(await loadRiver('x', readAt + 2 * H)).toMatchObject({ kind: 'offline', reading: { level: 0.37 } });
  });
  it('reports a server error and a page that is not JSON', async () => {
    vi.stubGlobal('localStorage', store());
    vi.stubGlobal('fetch', async () => new Response('gone', { status: 404 }));
    expect(await loadRiver('x')).toMatchObject({ kind: 'offline', reason: expect.stringContaining('404') });
    vi.stubGlobal('fetch', async () => new Response('<html>'));
    expect(await loadRiver('x')).toMatchObject({ kind: 'offline', reason: expect.stringContaining('could not be reached') });
  });
});
