import fs from 'node:fs';
import { Airport } from '../src/world/airports.js';
import { TaxiNet } from '../src/world/taxi.js';

/** Mạng đường lăn và bến nhà của một sân bay, đọc từ dữ liệu cảnh như World làm trong game. */
export function netOf(rec) {
  const data = JSON.parse(fs.readFileSync(new URL(`../public/data/${rec.icao}/airport.json`, import.meta.url))),
    a = new Airport(rec),
    [hx, hz] = rec.homeStand || [],
    gate = (s) => s.kind === 'gate',
    stand = data.stands.find((s) => gate(s) && Math.abs(s.x - hx) < 1 && Math.abs(s.z - hz) < 1) || data.stands.find(gate);
  return { a, data, stand, net: new TaxiNet(data, a) };
}
