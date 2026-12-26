// Decides how tall each building is, and records where that number came from.

/** Where a height came from. The app shows this for every building. */
export const SOURCE = { ESTIMATED: 0, FLOORS: 1, MAPPED: 2, CITED: 3 };

// Metres per floor. Towers: Colombo towers on the CVU lists work out between 3.3 (Bank of Ceylon, 105 m / 32)
// and 3.8 m (One Galle Face residences, 194 m / 51), so 3.6. Lower buildings: a working assumption of 3.3.
export const FLOOR_M = 3.3;
export const TOWER_FLOOR_M = 3.6;
export const TOWER_FLOORS = 12;

/** Reads "12", "12.5", "12 m". Anything else (such as "qq", which is in the data) gives null. */
export function parseMetres(v) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*m?\s*$/.exec(v ?? '');
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

export const floorsToMetres = (floors) => floors * (floors >= TOWER_FLOORS ? TOWER_FLOOR_M : FLOOR_M);

const BY_TYPE = {
  roof: 4, storage_tank: 12, warehouse: 9, industrial: 8, hangar: 10, shed: 3, garage: 3, garages: 3, kiosk: 3, hut: 3,
  church: 12, chapel: 8, mosque: 12, temple: 9, shrine: 5, stadium: 10, grandstand: 8, train_station: 8, bridge: 6,
  house: 2 * FLOOR_M, detached: 2 * FLOOR_M, school: 3 * FLOOR_M, hospital: 4 * FLOOR_M, apartments: 4 * FLOOR_M,
};

// Types whose usual figure still makes sense in a town of small houses.
const TOWN_KEEPS = new Set(['church', 'chapel', 'mosque', 'temple', 'shrine', 'warehouse', 'industrial', 'storage_tank', 'roof', 'train_station', 'shed', 'garage']);

/**
 * Estimate for a building with neither a height nor a floor count, from its type, else its footprint.
 * In 'town' areas the guess is one floor: in Kandana 83% of the 2,984 buildings with a mapped floor count
 * have exactly one, and one is the median at every footprint size up to 2,500 m2.
 */
export function estimateHeight(type, areaM2, rule = 'city') {
  if (rule === 'town' && !TOWN_KEEPS.has(type)) return FLOOR_M;
  if (BY_TYPE[type]) return BY_TYPE[type];
  if (areaM2 < 60) return 1 * FLOOR_M;
  if (areaM2 < 250) return 2 * FLOOR_M;
  if (areaM2 < 1000) return 3 * FLOOR_M;
  if (areaM2 < 2500) return 4 * FLOOR_M;
  return 3 * FLOOR_M; // the largest untagged footprints here are mostly sheds, halls and shopping complexes
}

/** Returns { height, source }. Order: cited source, mapped height, mapped floors, estimate. */
export function resolveHeight(tags, areaM2, cited, rule) {
  if (cited) return { height: cited, source: SOURCE.CITED };
  const h = parseMetres(tags.height);
  if (h) return { height: h, source: SOURCE.MAPPED };
  const floors = parseMetres(tags['building:levels']);
  if (floors) return { height: floorsToMetres(floors), source: SOURCE.FLOORS };
  const type = tags.building && tags.building !== 'yes' ? tags.building : tags['building:part'];
  return { height: estimateHeight(type, areaM2, rule), source: SOURCE.ESTIMATED };
}
