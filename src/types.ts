export interface CityData {
  meta: {
    attribution: string; osmDate: string | null; box: [number, number, number, number];
    origin: { lat: number; lon: number }; inland: boolean; estimate: 'city' | 'town';
    counts: { estimated: number; floors: number; mapped: number; cited: number; total: number };
    check: { upTo20m: ErrorCheck | null; over20m: ErrorCheck | null };
  };
  lotus: [number, number] | null;
  names: string[];
  buildings: { h: number[]; base: number[]; src: number[]; kind: number[]; name: number[]; rings: (number | number[])[]; xy: number[] };
  land: number[][]; coast: number[][];
  water: number[][][]; green: number[][][]; wetland: number[][][]; fields: number[][][]; sand: number[][][]; islets: number[][][]; piers: number[][][];
  roads: [number, number, number[]][]; rails: number[][]; canals: number[][];
}
export interface ErrorCheck { n: number; withinHalfFloor: number; medianAbsErrorM: number; medianErrorM: number }
export type P2 = [number, number];

/** Undoes the delta-coded decimetres written by scripts/lib/city.mjs. */
export function decodeLine(flat: number[]): P2[] {
  const out: P2[] = [];
  let x = 0, y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]; y += flat[i + 1];
    out.push([x / 10, y / 10]);
  }
  return out;
}

export const COLOMBO_ORIGIN = { lat: 6.9337, lon: 79.85 };
/** Same projection as the build script: latitude and longitude to metres east and north. */
export function project(lat: number, lon: number, o: { lat: number; lon: number } = COLOMBO_ORIGIN): P2 {
  return [(lon - o.lon) * 111320 * Math.cos((o.lat * Math.PI) / 180), (lat - o.lat) * 110574];
}
