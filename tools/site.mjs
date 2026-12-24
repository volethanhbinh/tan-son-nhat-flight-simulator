// Sân bay mà công cụ đang làm việc: node tools/<công cụ>.mjs [ICAO] [thư mục ra]
import path from 'node:path';
import records from '../src/data/airports.json' with { type: 'json' };
import areas from './areas.json' with { type: 'json' };
import { Airport } from '../src/world/airports.js';

const icao = (process.argv[2] || 'VVTS').toUpperCase();
const rec = records.find((r) => r.icao === icao);
if (!rec || !areas[icao]) {
  console.error(`Chưa có ${icao} trong ${rec ? 'tools/areas.json' : 'src/data/airports.json'}`);
  process.exit(1);
}
export const site = new Airport(rec),
  area = areas[icao],
  CACHE = path.resolve('.cache', icao),
  OUT = path.resolve(process.argv[3] || path.join('public/data', icao));
