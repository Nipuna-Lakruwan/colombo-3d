// Downloads the raw OpenStreetMap extract once. Visitors never run this.
// Usage: node scripts/fetch-osm.mjs colombo|kandana   (writes data/raw/<place>.json, up to 10 MB, not committed)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { PLACES } from './area.mjs';

const place = process.argv[2];
if (!PLACES[place]) throw new Error(`Name a place: ${Object.keys(PLACES).join(', ')}`);
const BBOX = PLACES[place].bbox;

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const b = `${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}`;
// Several small queries instead of one big one: public servers often refuse the big one when busy.
const QUERIES = {
  buildings: 'way["building"]; relation["building"]["type"="multipolygon"]; way["building:part"];',
  roads: 'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|service)(_link)?$"]; way["railway"~"^(rail|light_rail)$"]; node["railway"="station"];',
  nature: 'way["natural"~"^(coastline|water|beach|sand|wetland)$"]; relation["natural"~"^(water|wetland)$"]; way["waterway"~"^(river|riverbank|canal|dock)$"];',
  land: 'way["leisure"~"^(park|garden|pitch)$"]; way["landuse"~"^(grass|recreation_ground|forest|farmland|meadow|cemetery)$"]; way["man_made"~"^(breakwater|pier|groyne)$"]; way["place"~"^(island|islet)$"];',
};

async function ask(query) {
  let last;
  for (let round = 0; round < 3; round++) {
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'city-3d-build-script/1.0' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json.remark) throw new Error(`Overpass remark: ${json.remark}`);
        return json;
      } catch (e) {
        last = e;
        console.error(`  ${new URL(url).host}: ${e.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 15_000));
  }
  throw last;
}

await mkdir('data/raw/parts', { recursive: true });
const seen = new Map();
let osm3s;
for (const [name, body] of Object.entries(QUERIES)) {
  // Finished parts are kept, so a second run only asks for what is missing.
  const file = `data/raw/parts/${place}-${name}.json`;
  let json = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  if (!json) {
    json = await ask(`[out:json][timeout:55][bbox:${b}];(${body});out body geom;`);
    await writeFile(file, JSON.stringify(json));
  }
  console.log(`${name}: ${json.elements.length} elements`);
  osm3s ??= json.osm3s;
  for (const e of json.elements) seen.set(`${e.type}/${e.id}`, e);
}
if (![...seen.values()].some((e) => e.tags?.building)) throw new Error('no buildings came back');
await writeFile(`data/raw/${place}.json`, JSON.stringify({ osm3s, elements: [...seen.values()] }));
console.log(`${seen.size} elements, OSM data as of ${osm3s?.timestamp_osm_base}`);
