// Tải độ cao mặt đất (Copernicus DEM GLO-90, kho mở trên AWS) vào .cache/DEM/.
//   node tools/fetch-dem.mjs          bản thu nhỏ của cả nước (lưới 12 giây cung, khoảng 360 m)
//   node tools/fetch-dem.mjs VVDN     các ô đầy đủ (3 giây cung, khoảng 90 m) quanh một sân bay
import fs from 'node:fs';
import path from 'node:path';
import { GeoTiff, tileName, NEAR_HALF, COUNTRY_BOX, DEM_CACHE } from './dem.mjs';
import records from '../src/data/airports.json' with { type: 'json' };
import { GeoFrame } from '../src/world/geo.js';

const UA = 'flight-sim-data-tool/1.0',
  HOST = 'https://copernicus-dem-90m.s3.amazonaws.com';
fs.mkdirSync(DEM_CACHE, { recursive: true });

async function get(url, range) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, ...(range && { Range: `bytes=${range[0]}-${range[1]}` }) },
        signal: AbortSignal.timeout(120000),
      });
      if (r.status === 404) return null; // ô toàn biển không có file
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === 4) throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
    }
  }
}

/** small: chỉ lấy lớp thu nhỏ 300 x 300 bằng hai lần đọc từng phần. */
async function tile(lat, lon, small) {
  const n = tileName(lat, lon),
    url = `${HOST}/${n}/${n}.tif`,
    file = path.join(DEM_CACHE, `${n}${small ? '.300.json.bin' : '.tif'}`);
  if (fs.existsSync(file)) return 'có sẵn';
  if (!small) {
    const b = await get(url);
    fs.writeFileSync(file, b || Buffer.alloc(0));
    return b ? 'tải' : 'biển';
  }
  const head = await get(url, [0, 32767]);
  if (!head) return fs.writeFileSync(file, Buffer.alloc(0)), 'biển';
  const im = new GeoTiff(head).images.find((q) => q.w <= 300);
  const data = await get(url, [im.offs[0], im.offs[0] + im.lens[0] - 1]);
  // tự gói lại: 4 byte độ dài phần đầu, phần đầu JSON, rồi khối nén gốc
  const h = Buffer.from(JSON.stringify({ w: im.w, h: im.h, tw: im.tw, pred: im.pred })),
    l = Buffer.alloc(4);
  l.writeUInt32LE(h.length);
  fs.writeFileSync(file, Buffer.concat([l, h, data]));
  return 'tải';
}

const icao = process.argv[2]?.toUpperCase(),
  jobs = [];
if (icao) {
  const rec = records.find((r) => r.icao === icao);
  if (!rec) throw new Error('Không có sân bay ' + icao);
  const f = new GeoFrame(rec.lat, rec.lon),
    a = f.toGeo(-NEAR_HALF - 500, NEAR_HALF + 500),
    b = f.toGeo(NEAR_HALF + 500, -NEAR_HALF - 500);
  for (let la = Math.floor(a.lat); la <= Math.floor(b.lat); la++) for (let lo = Math.floor(a.lon); lo <= Math.floor(b.lon); lo++) jobs.push([la, lo, false]);
} else {
  const { s, n, w, e } = COUNTRY_BOX;
  for (let la = s; la < n; la++) for (let lo = w; lo < e; lo++) jobs.push([la, lo, true]);
}
const count = {};
await Promise.all(
  [...Array(6)].map(async () => {
    for (let j; (j = jobs.shift()); ) {
      const r = await tile(...j);
      count[r] = (count[r] || 0) + 1;
    }
  }),
);
console.log(icao || 'cả nước', count);
