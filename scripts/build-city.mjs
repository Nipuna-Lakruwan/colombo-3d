// Usage: node scripts/build-city.mjs colombo|kandana   (reads data/raw/<place>.json, writes public/data/<place>.json)
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { PLACES } from './area.mjs';
import { buildCity } from './lib/city.mjs';

const place = process.argv[2];
if (!PLACES[place]) throw new Error(`Name a place: ${Object.keys(PLACES).join(', ')}`);
const read = async (p) => JSON.parse(await readFile(p, 'utf8'));
const city = buildCity(await read(`data/raw/${place}.json`), { ...PLACES[place], landmarks: await read('data/landmarks.json') });
const text = JSON.stringify(city);
await mkdir('public/data', { recursive: true });
await writeFile(`public/data/${place}.json`, text);
console.log(JSON.stringify(city.meta, null, 1));
for (const k of ['land', 'coast', 'water', 'green', 'wetland', 'fields', 'sand', 'islets', 'piers', 'roads', 'rails', 'canals']) console.log(k, city[k].length);
console.log(`${place}.json ${(text.length / 1024).toFixed(0)} KB, gzip ${(gzipSync(text).length / 1024).toFixed(0)} KB, lotus ${city.lotus}`);
