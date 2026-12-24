// Tải ảnh nền cả nước (đất liền, Hoàng Sa, Trường Sa) vào public/data/VN/sat.jpg.
// Vùng ảnh nằm trong src/data/country.json, dùng chung cho công cụ và game. Cách dùng: npm run data:country
import fs from 'node:fs';
import path from 'node:path';
import country from '../src/data/country.json' with { type: 'json' };

const { s, w, n, e } = country.box,
  H = 4096,
  W = Math.round((H * (e - w)) / (n - s) / 4) * 4,
  OUT = path.resolve('public/data/VN');
const r = await fetch(
  'https://tiles.maps.eox.at/wms?service=wms&request=getmap&version=1.1.1&layers=s2cloudless&styles=' +
    `&format=image/jpeg&srs=epsg:4326&bbox=${w},${s},${e},${n}&width=${W}&height=${H}`,
  { headers: { 'User-Agent': 'flight-sim-data-tool/1.0' }, signal: AbortSignal.timeout(180000) },
);
if (!r.ok || !r.headers.get('content-type')?.includes('jpeg')) throw new Error('Không tải được ảnh: HTTP ' + r.status);
fs.mkdirSync(OUT, { recursive: true });
const b = Buffer.from(await r.arrayBuffer());
fs.writeFileSync(path.join(OUT, 'sat.jpg'), b);
console.log(`${W} x ${H}, ${(b.length / 1e6).toFixed(1)}MB`);
