import * as THREE from 'three';
import { project } from './types';

type LatLon = { lat: number; lon: number };

export interface Stop { at: [number, number, number]; look: [number, number, number]; title: string; text: string }
/** Camera stops as [latitude, longitude, metres up]. tests/tour.test.ts checks the path keeps clear of every building. */
export const COLOMBO_STOPS: Stop[] = [
  { at: [6.9185, 79.8355, 190], look: [6.9285, 79.8445, 90], title: 'Galle Face', text: 'The green runs along the sea, with the hotel and residential towers behind it.' },
  { at: [6.9262, 79.8408, 120], look: [6.9330, 79.8438, 80], title: 'Fort', text: 'The World Trade Center twins are 152 m in OpenStreetMap. The Bank of Ceylon tower beside them is 105 m.' },
  { at: [6.9300, 79.8480, 230], look: [6.9269, 79.8583, 190], title: 'Beira Lake', text: 'The lake between Fort and Kompannavidiya.' },
  { at: [6.9305, 79.8555, 210], look: [6.9269, 79.8583, 220], title: 'Lotus Tower', text: 'At 351.5 m to the top of its mast, the tallest structure in Sri Lanka.' },
  { at: [6.9335, 79.8575, 170], look: [6.9385, 79.8515, 10], title: 'Pettah', text: 'The market district. It looks emptier than it is: many of its buildings are not in OpenStreetMap yet.' },
  { at: [6.9400, 79.8545, 150], look: [6.9480, 79.8475, 10], title: 'The port', text: 'The harbour sits inside the breakwaters north of Fort.' },
  { at: [6.9500, 79.8640, 190], look: [6.9595, 79.8780, 40], title: 'North to the river', text: 'Past Kotahena towards the Kelani.' },
  { at: [6.9568, 79.8752, 105], look: [6.96027, 79.87858, 50], title: 'Nagalagam Street gauge', text: 'The board is enlarged. It shows the last reading against the official alert and flood levels.' },
  { at: [6.9592, 79.8822, 125], look: [6.96030, 79.87850, 48], title: 'Nagalagam Street gauge', text: 'The board is enlarged. It shows the last reading against the official alert and flood levels.' },
  { at: [6.9520, 79.8720, 480], look: [6.9330, 79.8480, 60], title: 'Back over the city', text: 'Drag to look around on your own.' },
];
export const KANDANA_STOPS: Stop[] = [
  { at: [7.0335, 79.9100, 170], look: [7.0385, 79.9120, 5], title: 'Peralanda', text: 'The railway comes in from the south past Peralanda Lake.' },
  { at: [7.0420, 79.9085, 120], look: [7.0493, 79.9015, 5], title: 'Along the line', text: 'The Puttalam Line runs north through the town.' },
  { at: [7.0468, 79.9045, 95], look: [7.0500, 79.9000, 5], title: 'Kandana station', text: 'The station, with Station Road leading west to the Negombo Road.' },
  { at: [7.0478, 79.8988, 95], look: [7.0530, 79.8955, 5], title: 'Negombo Road', text: 'The A3, the main road through town.' },
  { at: [7.0530, 79.8940, 130], look: [7.0560, 79.8860, 5], title: 'West to the wetland', text: 'Houses thin out where the low ground of Muthurajawela begins.' },
  { at: [7.0530, 79.8850, 150], look: [7.0500, 79.8800, 5], title: 'The expressway', text: 'The Colombo to Katunayake Expressway crosses the wetland.' },
  { at: [7.0420, 79.8850, 420], look: [7.0490, 79.8985, 5], title: 'Back over Kandana', text: 'Drag to look around on your own.' },
];
export const LEG_SECONDS = 7.5;
const vec = ([lat, lon, h]: [number, number, number], o: LatLon) => { const [x, y] = project(lat, lon, o); return new THREE.Vector3(x, h, -y); };

export class TourPath {
  private pos: THREE.CatmullRomCurve3;
  private look: THREE.CatmullRomCurve3;
  readonly seconds: number;
  constructor(private stops: Stop[], origin: LatLon) {
    this.pos = new THREE.CatmullRomCurve3(stops.map((s) => vec(s.at, origin)), false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3(stops.map((s) => vec(s.look, origin)), false, 'centripetal');
    this.seconds = (stops.length - 1) * LEG_SECONDS;
  }
  /** Camera position and focus at a time in seconds. Eases in and out at the two ends only. */
  sample(t: number, pos: THREE.Vector3, look: THREE.Vector3): number {
    const k = THREE.MathUtils.clamp(t / this.seconds, 0, 1), e = 0.06;
    const area = 1 - e;
    const u = k < e ? (k * k) / (2 * e * area) : k > 1 - e ? 1 - ((1 - k) ** 2) / (2 * e * area) : (k - e / 2) / area;
    this.pos.getPoint(u, pos);
    this.look.getPoint(u, look);
    return Math.min(this.stops.length - 1, Math.round(u * (this.stops.length - 1)));
  }
}
