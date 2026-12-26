// The places in the app. `estimate` picks the rule for heights nobody has mapped (scripts/lib/heights.mjs). `origin` is each scene's zero point, at its main railway station.
export const PLACES = {
  // Fort, Pettah, the port, Port City, Galle Face, Beira Lake, and up to the Nagalagam Street gauge.
  colombo: { bbox: { south: 6.912, west: 79.826, north: 6.968, east: 79.886 }, origin: { lat: 6.9337, lon: 79.85 } },
  // Kandana town and the edge of the Muthurajawela wetland.
  kandana: { bbox: { south: 7.028, west: 79.872, north: 7.068, east: 79.916 }, origin: { lat: 7.0493, lon: 79.9015 }, estimate: 'town' },
};
