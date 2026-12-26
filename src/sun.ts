// Sun position over Colombo, from the usual low-precision formulas (good to about half a degree).
const RAD = Math.PI / 180;
export const COLOMBO = { lat: 6.9337, lon: 79.85, utcOffset: 5.5 };

/** Altitude and azimuth in degrees (azimuth clockwise from north) for a day of the year and a Colombo clock hour. */
export function sunAt(dayOfYear: number, hour: number): { altitude: number; azimuth: number } {
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hour - 12) / 24);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const solarMinutes = hour * 60 + eqTime + 4 * COLOMBO.lon - 60 * COLOMBO.utcOffset;
  const ha = (solarMinutes / 4 - 180) * RAD;
  const lat = COLOMBO.lat * RAD;
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const east = -Math.cos(dec) * Math.sin(ha);
  const north = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha);
  return { altitude: Math.asin(sinAlt) / RAD, azimuth: (Math.atan2(east, north) / RAD + 360) % 360 };
}

/** Clock hours of sunrise and sunset, using the standard -0.833 degree horizon. */
export function sunTimes(dayOfYear: number): { rise: number; set: number } {
  const find = (lo: number, hi: number, up: boolean) => {
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (sunAt(dayOfYear, mid).altitude > -0.833 === up) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  };
  return { rise: find(3, 9, true), set: find(15, 21, false) };
}

/** Day of the year and decimal hour in Colombo, whatever the visitor's own time zone. */
export function colomboNow(now = new Date()): { day: number; hour: number } {
  const t = new Date(now.getTime() + COLOMBO.utcOffset * 3600e3);
  const day = Math.floor((Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5) + 1;
  return { day, hour: t.getUTCHours() + t.getUTCMinutes() / 60 };
}

export function clock(hour: number): string {
  const m = Math.floor((((hour % 24) + 24) % 24) * 60 + 1e-6);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
