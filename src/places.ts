import { COLOMBO_STOPS, KANDANA_STOPS, type Stop } from './tour';

export interface Label { at: [number, number, number]; name: string; sub?: string }
interface View { at: [number, number, number]; look: [number, number, number] }
export interface Place {
  id: 'colombo' | 'kandana'; title: string;
  /** Camera at rest: [latitude, longitude, metres up]. */
  view: View;
  /** A tall screen needs its landmarks one behind the other. */
  tallView: View;
  /** The opening rises outward from here. */
  center: [number, number];
  centerName: string;
  labels: Label[]; stops: Stop[]; gauge: boolean;
}

export const PLACES: Record<Place['id'], Place> = {
  colombo: {
    id: 'colombo', title: 'Colombo', center: [6.9334, 79.85034], centerName: 'Fort Railway Station', gauge: true, stops: COLOMBO_STOPS,
    view: { at: [6.9225, 79.8325, 430], look: [6.9318, 79.8495, 50] },
    tallView: { at: [6.9412, 79.8262, 560], look: [6.9318, 79.8475, 60] },
    labels: [
      { at: [6.92695, 79.85832, 365], name: 'Lotus Tower', sub: '351.5 m' },
      { at: [6.93275, 79.84395, 165], name: 'World Trade Center', sub: '152 m' },
      { at: [6.9324, 79.8427, 116], name: 'Bank of Ceylon', sub: '105 m' },
      { at: [6.9190, 79.8549, 252], name: 'Altair', sub: '240 m' },
      { at: [6.9348, 79.8428, 42], name: 'Clock Tower', sub: '29 m' },
      { at: [6.9334, 79.85034, 26], name: 'Fort Station' },
      { at: [6.9385, 79.8535, 32], name: 'Pettah' },
      { at: [6.9240, 79.8449, 22], name: 'Galle Face Green' },
      { at: [6.9330, 79.8330, 20], name: 'Port City' },
      { at: [6.9480, 79.8465, 20], name: 'Port of Colombo' },
      { at: [6.9275, 79.8535, 14], name: 'Beira Lake' },
      { at: [6.9640, 79.8790, 14], name: 'Kelani River' },
    ],
  },
  kandana: {
    id: 'kandana', title: 'Kandana', center: [7.0493, 79.9015], centerName: 'Kandana Railway Station', gauge: false, stops: KANDANA_STOPS,
    view: { at: [7.0385, 79.8905, 330], look: [7.0488, 79.8990, 10] },
    tallView: { at: [7.0375, 79.8925, 420], look: [7.0490, 79.8995, 10] },
    labels: [
      { at: [7.0493, 79.9015, 20], name: 'Kandana Station' },
      { at: [7.0532, 79.8959, 16], name: 'Negombo Road' },
      { at: [7.0361, 79.8961, 24], name: 'John the Baptist Church' },
      { at: [7.0354, 79.9141, 14], name: 'Peralanda Lake' },
      { at: [7.0381, 79.9122, 18], name: 'Peralanda' },
      { at: [7.0629, 79.8960, 18], name: 'Kapuwatta' },
      { at: [7.0503, 79.8811, 18], name: 'Expressway' },
      { at: [7.0545, 79.8848, 14], name: 'Muthurajawela' },
    ],
  },
};
