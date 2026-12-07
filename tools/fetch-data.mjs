// Tải dữ liệu bản đồ gốc (OpenStreetMap qua Overpass, ảnh vệ tinh Sentinel-2 cloudless 2016 của EOX)
// vào thư mục .cache/. Chỉ cần chạy lại khi muốn cập nhật bản đồ.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('.cache');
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

// Ảnh vệ tinh: hệ toạ độ cục bộ tâm ARP (10.8185N 106.6520E), vuông theo mét.
const LAT0 = 10.8185,
  LON0 = 106.652;
const kx = 111320 * Math.cos((LAT0 * Math.PI) / 180),
  ky = 110600;
const box = (half) => [LON0 - half / kx, LAT0 - half / ky, LON0 + half / kx, LAT0 + half / ky];
await image('sat_near', box(20480), 4096, 4096);
await image('sat_far', box(102400), 4096, 4096);

const A = '10.790,106.610,10.845,106.700';
await overpass(
  'airport',
  `(nwr["aeroway"](${A});nwr["building"](10.805,106.630,10.832,106.678);way["highway"="service"](10.805,106.630,10.832,106.678););out geom;`,
);
const HW = '["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street)(_link)?$"]';
const S = 10.73,
  N = 10.91,
  W = 106.56,
  E = 106.77;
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
await overpass('roads_wide', `way["highway"~"^(motorway|trunk|primary)(_link)?$"](10.60,106.42,11.04,106.98);out tags geom qt;`);
await overpass(
  'water',
  `(way["natural"="water"](10.60,106.45,11.02,106.95);relation["natural"="water"](10.60,106.45,11.02,106.95);way["waterway"="riverbank"](10.60,106.45,11.02,106.95););out geom;`,
);
console.log(failed.length ? 'CÒN THIẾU: ' + failed.join(', ') + ' (chạy lại lệnh này để tải tiếp)' : 'Xong.');
