// Đóng gói độ cao mặt đất từ .cache/DEM thành lưới số nguyên (đơn vị 0,1 m trên mực nước biển).
//   node tools/build-dem.mjs          cả nước: public/data/VN/dem.binz
//   node tools/build-dem.mjs VVDN     quanh một sân bay: public/data/VVDN/dem.binz (cần airport.json có sẵn)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Dem, NEAR_HALF, COUNTRY_BOX } from './dem.mjs';
import { packDem } from '../src/world/terrain.js';
import { GeoFrame } from '../src/world/geo.js';
import { Mask, unpackWater, inLake } from '../src/world/water.js';
import records from '../src/data/airports.json' with { type: 'json' };

const smooth = (a, b, v) => ((v = Math.min(1, Math.max(0, (v - a) / (b - a)))), v * v * (3 - 2 * v));

/** Lọc một chiều theo hàng rồi theo cột. f(mảng, đầu, cuối bao gồm) */
function filter(src, w, h, r, kind) {
  let a = src;
  for (const horiz of [true, false]) {
    const o = new Float32Array(w * h),
      n = horiz ? w : h,
      m = horiz ? h : w,
      st = horiz ? 1 : w,
      ln = horiz ? w : 1;
    for (let k = 0; k < m; k++) {
      const b = k * ln;
      if (kind === 'mean') {
        let s = 0;
        const at = (i) => a[b + Math.min(n - 1, Math.max(0, i)) * st];
        for (let i = -r; i <= r; i++) s += at(i);
        for (let i = 0; i < n; i++) {
          o[b + i * st] = s / (2 * r + 1);
          s += at(i + r + 1) - at(i - r);
        }
      } else
        for (let i = 0; i < n; i++) {
          let v = a[b + i * st];
          for (let q = Math.max(0, i - r); q <= Math.min(n - 1, i + r); q++) {
            const t = a[b + q * st];
            if (kind === 'min' ? t < v : t > v) v = t;
          }
          o[b + i * st] = v;
        }
    }
    a = o;
  }
  return a;
}

/** Nguồn là mô hình bề mặt (gồm cả nhà và cây): chỗ bằng phẳng thì bỏ gồ ghề và làm mượt, chỗ đồi núi giữ nguyên. */
function bareFlat(raw, w, h, cell) {
  const r = (m) => Math.max(1, Math.round(m / cell)),
    calm = filter(raw, w, h, r(100), 'mean'),
    hi = filter(calm, w, h, r(700), 'max'),
    lo = filter(calm, w, h, r(700), 'min');
  let g = filter(filter(raw, w, h, r(200), 'min'), w, h, r(200), 'max');
  for (let i = 0; i < 3; i++) g = filter(g, w, h, r(250), 'mean');
  const relief = filter(Float32Array.from(hi, (v, i) => v - lo[i]), w, h, r(300), 'mean'),
    out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const k = smooth(22, 60, relief[i]);
    out[i] = raw[i] === 0 ? 0 : g[i] + (raw[i] - g[i]) * k; // đúng 0 là biển
  }
  return out;
}

const seg = (x, z, a, b) => {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};
function inside(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i],
      [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** Đọc một mảng trong city.binz. */
function cityArrays(file, names) {
  const b = zlib.gunzipSync(fs.readFileSync(file)),
    n = b.readUInt32LE(0),
    { arrays } = JSON.parse(b.subarray(4, 4 + n)),
    T = { Float32Array, Uint32Array };
  return names.map((k) => {
    const [t, o, l] = arrays[k] || [];
    return t ? new T[t](new Uint8Array(b.subarray(4 + n + o, 4 + n + o + l)).buffer) : null;
  });
}
/**
 * Mặt sông, hồ đủ rộng (từ khoảng 80 m) phải trơn, không nhấp nhô theo lưới độ cao; biển đúng 0.
 * Mọi góc của ô lưới có nước đều theo mực nước, nên mặt nước phẳng ra tới tận bờ.
 */
function levelWater(g, w, dir) {
  const [wp, wi, sp, si] = cityArrays(dir + 'city.binz', ['waterPts', 'waterIdx', 'seaPts', 'seaIdx']),
    m = new Mask(NEAR_HALF, 20).fill(wp, wi),
    sea = sp && new Mask(NEAR_HALF, 20).fill(sp, si),
    cover = new Float32Array(w * w),
    wet = [];
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      let c = 0,
        s = 0;
      for (let a = -90; a <= 90; a += 20)
        for (let b = -90; b <= 90; b += 20) {
          const x = -NEAR_HALF + i * 100 + b,
            z = -NEAR_HALF + j * 100 + a;
          if (m.at(x, z)) c++;
          if (sea?.at(x, z)) s++;
        }
      cover[j * w + i] = c / 100;
      if (s === 100) g[j * w + i] = 0;
    }
  const lev = new Float32Array(w * w).fill(NaN);
  for (let j = 2; j < w - 2; j++)
    for (let i = 2; i < w - 2; i++) {
      const q = j * w + i;
      if (!cover[q]) continue;
      let core = false,
        lo = Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) core ||= cover[q + a * w + b] >= 0.4;
      if (!core) continue;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (cover[q + a * w + b] >= 0.2) lo = Math.min(lo, g[q + a * w + b]);
      lev[q] = Math.min(lo, g[q]);
      wet.push(q);
    }
  for (let k = 0; k < 400; k++) {
    const nx = new Float32Array(wet.length);
    wet.forEach((q, n) => {
      let t = 0,
        c = 0;
      for (const o of [-w - 1, -w, -w + 1, -1, 0, 1, w - 1, w, w + 1]) if (!Number.isNaN(lev[q + o])) (t += lev[q + o]), c++;
      nx[n] = t / c;
    });
    wet.forEach((q, n) => (lev[q] = nx[n]));
  }
  for (const q of wet) g[q] = lev[q];
  console.log(`làm phẳng ${wet.length} ô mặt nước`);
}

const icao = process.argv[2]?.toUpperCase();
let grid, file;
if (icao) {
  const rec = records.find((r) => r.icao === icao),
    dir = `public/data/${icao}/`,
    ap = JSON.parse(fs.readFileSync(dir + 'airport.json')),
    f = new GeoFrame(rec.lat, rec.lon),
    dem = new Dem(),
    cell = 100,
    w = (NEAR_HALF * 2) / cell,
    raw = new Float32Array(w * w);
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const g = f.toGeo(-NEAR_HALF + i * cell, -NEAR_HALF + j * cell);
      raw[j * w + i] = Math.max(0, dem.at(g.lat, g.lon));
    }
  const out = bareFlat(raw, w, w, cell);
  levelWater(out, w, dir);
  // san phẳng khu sân bay: ranh giới, đường băng kéo dài 1 km cho đèn tiếp cận, đường lăn, bến đỗ
  const lines = rec.runways.map((r) => {
    const [a, b] = r.ends.map((e) => f.toLocal(...e)),
      l = Math.hypot(b.x - a.x, b.z - a.z),
      ux = ((b.x - a.x) / l) * 1000,
      uz = ((b.z - a.z) / l) * 1000;
    return [[a.x - ux, a.z - uz], [b.x + ux, b.z + uz]];
  });
  for (const t of ap.taxi) for (let i = 1; i < t.pts.length; i++) lines.push([t.pts[i - 1], t.pts[i]]);
  for (const s of ap.stands) lines.push([[s.x, s.z], [s.x + 1, s.z]]);
  const poly = ap.boundary,
    KEEP = 350, // lề giữ phẳng, đủ để mọi ô lưới chạm vào mặt sân đều phẳng
    FADE = 1500;
  let pad = 0;
  for (let j = 0; j < w; j++)
    for (let i = 0; i < w; i++) {
      const x = -NEAR_HALF + i * cell,
        z = -NEAR_HALF + j * cell;
      if (Math.hypot(x, z) > 9000) continue;
      let d = 1e9;
      if (inside(x, z, poly)) d = 0;
      else {
        for (let k = 0; k < poly.length; k++) d = Math.min(d, seg(x, z, poly[k], poly[(k + 1) % poly.length]));
        for (const [a, b] of lines) d = Math.min(d, seg(x, z, a, b));
      }
      if (d <= KEEP) pad++;
      const k = smooth(KEEP, KEEP + FADE, d),
        q = j * w + i;
      out[q] = rec.elev + (out[q] - rec.elev) * k;
    }
  console.log(`san phẳng ${pad} ô ở ${rec.elev} m, cao nhất ${out.reduce((a, v) => Math.max(a, v), 0).toFixed(0)} m`);
  grid = { w, h: w, d: Int16Array.from(out, (v) => Math.round(v * 10)) };
  file = dir + 'dem.binz';
} else {
  const { s, w: west, n, e } = COUNTRY_BOX,
    k = 120,
    w = (e - west) * k,
    h = (n - s) * k,
    dem = new Dem(true),
    raw = new Float32Array(w * h);
  // mỗi điểm lấy trung bình vùng quanh nó, tránh bỏ sót hay bắt nhầm đỉnh nhọn
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const la = n - (j + 0.5) / k,
        lo = west + (i + 0.5) / k;
      let t = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) t += dem.at(Math.min(n - 1 / 600, Math.max(s + 1 / 600, la + a / 360)), Math.min(e - 1 / 600, Math.max(west + 1 / 600, lo + b / 360)));
      raw[j * w + i] = Math.max(0, t / 9);
    }
  grid = { w, h, d: Int16Array.from(raw, (v) => Math.round(v * 10)) };
  // chỉ cần chính xác tới 1 m ở xa: file nhỏ đi nhiều
  for (let i = 0; i < grid.d.length; i++) grid.d[i] = Math.round(grid.d[i] / 10) * 10;
  // lòng hồ và một ô quanh bờ không cao hơn mặt nước, để đất không che mất hồ
  const { lakes } = unpackWater(zlib.gunzipSync(fs.readFileSync('public/data/VN/water.binz')));
  for (const l of lakes) {
    const lv = Math.floor(l.level) * 10,
      i0 = Math.max(1, Math.floor((l.box.w - west) * k) - 1),
      i1 = Math.min(w - 2, Math.ceil((l.box.e - west) * k) + 1),
      j0 = Math.max(1, Math.floor((n - l.box.n) * k) - 1),
      j1 = Math.min(h - 2, Math.ceil((n - l.box.s) * k) + 1);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        let hit = false;
        for (let a = -4; a <= 4 && !hit; a++) for (let b = -4; b <= 4 && !hit; b++) hit = inLake(l, west + (i + 0.5 + b / 4) / k, n - (j + 0.5 + a / 4) / k);
        if (hit) grid.d[j * w + i] = Math.min(grid.d[j * w + i], lv);
      }
  }
  file = 'public/data/VN/dem.binz';
}
const z = zlib.gzipSync(packDem(grid), { level: 9 });
fs.writeFileSync(file, z);
console.log(file, grid.w, 'x', grid.h, (z.length / 1e6).toFixed(2), 'MB');
