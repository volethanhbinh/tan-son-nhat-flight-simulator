// Tải dữ liệu bản đồ gốc (OpenStreetMap qua Overpass, ảnh vệ tinh Sentinel-2 cloudless 2016 của EOX)
// vào thư mục .cache/<ICAO>/. Chỉ cần chạy lại khi muốn cập nhật bản đồ.
// Cách dùng: node tools/fetch-data.mjs [ICAO]. Vùng tải của mỗi sân bay nằm trong tools/areas.json (nam,tây,bắc,đông).
import fs from 'node:fs';
import path from 'node:path';
import { site, area, CACHE as OUT } from './site.mjs';

fs.mkdirSync(OUT, { recursive: true });
const UA = 'flight-sim-data-tool/1.0';
const MIRRORS = ['https://overpass-api.de/api/interpreter'];
const failed = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(name, body) {
  const file = path.join(OUT, name + '.json');
  if (fs.existsSync(file)) return console.log('đã có', name);
  const q = `[out:json][timeout:170];${body}`;
  for (let i = 0; i < 24; i++) {
    const url = MIRRORS[i % MIRRORS.length];
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      if (r.ok && text.trimStart().startsWith('{')) {
        const j = JSON.parse(text);
        if (j.remark && /error|timed out/i.test(j.remark)) throw new Error(j.remark);
        fs.writeFileSync(file, text);
        console.log('OK', name, j.elements.length, 'phần tử', (text.length / 1e6).toFixed(1) + 'MB');
        return;
      }
      throw new Error('HTTP ' + r.status);
    } catch (e) {
      console.log('  thử lại', name, new URL(url).host, String(e.message).slice(0, 90));
      await sleep(Math.min(30000, 4000 * 1.35 ** i));
    }
  }
  failed.push(name);
}

async function image(name, [w, s, e, n], width, height) {
  const file = path.join(OUT, name + '.jpg');
  if (fs.existsSync(file)) return console.log('đã có', name);
  const url =
    'https://tiles.maps.eox.at/wms?service=wms&request=getmap&version=1.1.1&layers=s2cloudless&styles=' +
    `&format=image/jpeg&srs=epsg:4326&bbox=${w},${s},${e},${n}&width=${width}&height=${height}`;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(180000) }).catch((e) => ({
      ok: false,
      status: e.message,
    }));
    if (r.ok && r.headers.get('content-type')?.includes('jpeg')) {
      const b = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(file, b);
      return console.log('OK', name, (b.length / 1e6).toFixed(1) + 'MB');
    }
    console.log('  thử lại ảnh', name, r.status);
    await sleep(4000);
  }
  throw new Error('Không tải được ' + name);
}

// Ảnh vệ tinh: hệ toạ độ quanh điểm quy chiếu sân bay, vuông theo mét.
const { lat0: LAT0, lon0: LON0, kx, kz: ky } = site.frame;
const box = (half) => [LON0 - half / kx, LAT0 - half / ky, LON0 + half / kx, LAT0 + half / ky];
// hai máy chủ khác nhau nên tải ảnh cùng lúc với bản đồ
const images = Promise.all([image('sat_near', box(20480), 4096, 4096), image('sat_far', box(102400), 4096, 4096)]);
images.catch(() => {}); // lỗi được báo ở cuối, sau khi bản đồ tải xong

const A = area.airport,
  AB = area.airportBuildings;
await overpass(
  'airport',
  `(nwr["aeroway"](${A});nwr["man_made"="tower"]["tower:type"="aircraft_control"](${A});nwr["building"](${AB});way["highway"="service"](${AB}););out geom;`,
);
const HW = '["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street)(_link)?$"]';
const { s: S, n: N, w: W, e: E } = area.city;
const K = 2;
for (let i = 0; i < K; i++)
  for (let j = 0; j < K; j++) {
    const b = [S + ((N - S) * i) / K, W + ((E - W) * j) / K, S + ((N - S) * (i + 1)) / K, W + ((E - W) * (j + 1)) / K]
      .map((v) => v.toFixed(4))
      .join(',');
    await overpass(`roads_${i}${j}`, `way${HW}(${b});out tags geom qt;`);
    await overpass(
      `bld_${i}${j}`,
      `(way["building"](${b});relation["building"]["height"](${b});relation["building"]["building:levels"](${b}););out tags geom qt;`,
    );
  }
await overpass('roads_wide', `way["highway"~"^(motorway|trunk|primary)(_link)?$"](${area.roadsWide});out tags geom qt;`);
await overpass(
  'water',
  `(way["natural"="water"](${area.water});relation["natural"="water"](${area.water});way["waterway"="riverbank"](${area.water}););out geom;`,
);
// sân bay ven biển: đường bờ biển để dựng mặt nước
if (area.coast) await overpass('coast', `way["natural"="coastline"](${area.coast});out geom;`);
await images;
console.log(failed.length ? 'CÒN THIẾU: ' + failed.join(', ') + ' (chạy lại lệnh này để tải tiếp)' : 'Xong.');
