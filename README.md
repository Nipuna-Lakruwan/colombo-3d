# Colombo in 3D

Fly over central Colombo in the browser: 17,141 building outlines from OpenStreetMap, the sun on its true path from day to night, and the current Kelani River level on a gauge board at Nagalagam Street. Kandana, a town 13 km to the north, is a second place you can switch to, with 20,231 buildings.

**Live: https://nipuna-lakruwan.github.io/colombo-3d/**

![Fort and Galle Face in the afternoon](docs/day.jpg)
![The Lotus Tower at dusk during the fly-through](docs/night.jpg)
![Kandana](docs/kandana.jpg)

> **Not a flood warning service.** The river level is one gauge, often several hours old, and the forecasts come from a research model. Follow the [Disaster Management Centre](https://www.dmc.gov.lk) and the Irrigation Department.

## What you can do

- Watch the city rise outward from Fort Railway Station as evening falls, then drag to look around.
- Move the time slider, or press **Now** for the current time in Colombo.
- Take the guided flight. It ends at the river gauge, then turns back over the city. Kandana has its own.
- Press **Height sources** to colour every building by where its height came from, or tap one building to see its own.

## What is real and what is estimated

| | Source |
|---|---|
| Building outlines, roads, railways, water, coast | OpenStreetMap, downloaded 26 December 2026 |
| Sun position, sunrise and sunset | Calculated for today's date |
| River level, thresholds and forecast | Live feed, see below |
| Heights | Mixed, see below |
| Wall and roof colours, windows, which lights are on, street lamps, road widths | Decoration |
| Ground | Flat. There is no terrain |

### Heights

Few buildings have a mapped height, so the app uses the first of these that exists and records which one it was:

| Source | Colombo | Kandana |
|---|---|---|
| Published height, cited | 4 | 0 |
| `height` in OpenStreetMap | 95 | 0 |
| `building:levels` in OpenStreetMap, at 3.3 m a floor, or 3.6 m from 12 floors up | 297 | 2,958 |
| Estimate | 16,745 (98%) | 17,273 (85%) |

The Lotus Tower is counted separately. Its 351.5 m height is cited, and its shape is drawn by hand.

**The estimate for Colombo** is one to four floors by footprint area, or a typical figure for types such as schools and warehouses. **For Kandana** it is one floor, because that is what 83% of the buildings with a mapped floor count have.

Checked against buildings whose height or floor count is mapped:

- Colombo, up to 20 m (181 buildings): typically 3.3 m out, about one floor.
- Colombo, over 20 m (177 buildings): typically 30 m too low. **A tower nobody has tagged will look far too short.** Mappers mostly tag tall buildings, so their average would make ordinary streets far too tall, and it is not used.
- Kandana (2,958 buildings): right for 82%. The rule was set from these same buildings, so this describes the fit and is not an independent test.

Cited heights, with links, are in [`data/landmarks.json`](data/landmarks.json). Most are from the [Council on Vertical Urbanism](https://www.skyscrapercenter.com/city/colombo/buildings). Where OpenStreetMap differs, the published figure is used: Colombo City Center is 183 m, not 152 m.

### Missing buildings

OpenStreetMap is incomplete here. Pettah, one of the densest parts of the city, looks half empty because many of its buildings have not been mapped. Nothing has been invented to fill the gaps.

## The river

The level comes from [Lanka Flood Forecast](https://nipuna-lakruwan.github.io/lanka-flood-forecast/), which uses Irrigation Department readings collected by [nuuuwan/lk_irrigation](https://github.com/nuuuwan/lk_irrigation) (MIT). The alert, minor and major flood levels are the official 4, 5 and 7 feet for this gauge.

- **Readings are on the gauge's own scale.** They are not depth in the streets and not height above sea level.
- **Old readings are marked.** After 6 hours the panel and the board turn grey and say how old the reading is. Age is worked out from the clock, because the feed's `hours_since_reading` stays at 0 when the whole feed stops.
- **Forecasts** show the time they are for, and are dimmed once that time has passed.
- **Offline**, the app shows the last reading saved on the device with its age, or says the level is unknown.
- **The board in the scene is enlarged:** one metre of river is 45 m of board. The water itself does not move.

There is no flood map. A gauge reading alone does not say which streets or buildings would flood. That needs ground levels, drainage, flood defences and official hazard maps, and this project has none of them.

## Performance

Measured on an 8 GB Apple M1 in headless Chrome, 1440 × 900 window drawn at 2160 × 1350, production build, with other programs running:

| | Average | 95% of frames within |
|---|---|---|
| Opening animation | 52 fps | 16.8 ms |
| Colombo flight | 60 fps | 16.8 ms |
| Kandana flight | 60 fps | 16.8 ms |

60 fps is the ceiling of that test. If a device cannot keep up, the app lowers its resolution. Phone layouts were checked in an emulated window at 375 and 390 px wide, not on a real phone.

The first visit downloads about 550 KB compressed: 164 KB of code and 390 KB of map. Kandana is another 350 KB, fetched only when chosen. The river feed is 110 KB before compression. Visitors never contact the map servers.

## Run it

```bash
npm install
npm run dev
npm test
npm run build
```

To refresh the map (Node 20 or newer):

```bash
node scripts/fetch-osm.mjs colombo && node scripts/build-city.mjs colombo
node scripts/fetch-osm.mjs kandana && node scripts/build-city.mjs kandana
```

Finished downloads are kept in `data/raw/parts/`, so an interrupted fetch carries on where it stopped. Delete that folder to download everything again.

The tests cover the geometry, the height rules, the shipped map files, the river feed with fresh, old, broken and offline cases, the sun, and that both flights stay at least 25 m from every building.

## Credits and licences

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The files in `public/data/` are derived from it and carry the same licence.
- River readings: Sri Lanka Irrigation Department, via [nuuuwan/lk_irrigation](https://github.com/nuuuwan/lk_irrigation).
- [Three.js](https://threejs.org), MIT.
- The idea of a city that rises from map data before a fly-through came from [a post about central Tokyo by @godofprompt](https://www.instagram.com/p/Dg0u91SnABi/). The code, design and text here are original.
- Code: MIT, see [LICENSE](LICENSE).
