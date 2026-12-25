// Đóng gói mặt nước ngoài vùng sân bay: hồ lớn cả nước (OpenStreetMap) và mặt nạ biển (từ lưới độ cao).
//   npm run water:build      cần npm run water:fetch và npm run dem:fetch trước; chạy TRƯỚC dem:build
// Kết quả: public/data/VN/water.binz
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ShapeUtils, Vector2 } from 'three';
import { Dem, COUNTRY_BOX } from './dem.mjs';
import { packWater, SEA_K } from '../src/world/water.js';

const MIN = 3e6, // hồ từ 3 km² trở lên
  ISLE = 6e4, // đảo từ 6 ha
  TOL = 40; // sai lệch cho phép khi bớt điểm (m)
const { s: S, w: W, n: N, e: E } = COUNTRY_BOX;
const els = JSON.parse(fs.readFileSync('.cache/VN/lakes.json')).elements;

/** Nối các đoạn thành vòng kín; đoạn được phép đảo chiều. */
function join(parts) {
  const left = parts.map((p) => p.slice()),
    out = [],
    eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  while (left.length) {
    let c = left.pop();
    for (let go = true; go && !eq(c[0], c.at(-1)); ) {
      go = false;
      for (let i = 0; i < left.length; i++) {
        const q = left[i],
          e = c.at(-1);
        if (eq(e, q[0])) c = c.concat(q.slice(1));
        else if (eq(e, q.at(-1))) c = c.concat(q.slice(0, -1).reverse());
        else continue;
        left.splice(i, 1);
        go = true;
        break;
      }
    }
    if (c.length > 3 && eq(c[0], c.at(-1))) out.push(c.slice(0, -1));
  }
  return out;
}
const area = (p) => {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(a / 2);
};
/** Douglas-Peucker cho vòng kín: cắt tại điểm xa nhất rồi rút từng nửa. */
function simplify(p, tol) {
  let far = 0,
    m = 0;
  p.forEach((q, i) => {
    const d = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]);
    if (d > m) (m = d), (far = i);
  });
  const run = (a) => {
    const keep = new Uint8Array(a.length),
      st = [[0, a.length - 1]];
    keep[0] = keep[a.length - 1] = 1;
    while (st.length) {
      const [i, j] = st.pop(),
        dx = a[j][0] - a[i][0],
        dz = a[j][1] - a[i][1],
        l = Math.hypot(dx, dz) || 1;
      let b = tol,
        k = -1;
      for (let q = i + 1; q < j; q++) {
        const d = Math.abs((a[q][0] - a[i][0]) * dz - (a[q][1] - a[i][1]) * dx) / l;
        if (d > b) (b = d), (k = q);
      }
      if (k > 0) (keep[k] = 1), st.push([i, k], [k, j]);
    }
    return a.filter((_, i) => keep[i]);
  };
  return [...run(p.slice(0, far + 1)).slice(0, -1), ...run([...p.slice(far), p[0]]).slice(0, -1)];
}
function inside(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i],
      [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const dem = new Dem(true),
  lakes = [],
  seen = new Set();
for (const e of els) {
  const pts = (g) => g.map((p) => [p.lon, p.lat]),
    parts = (role) => e.members.filter((m) => m.geometry && (m.role || 'outer') === role).map((m) => pts(m.geometry)),
    outer = join(e.type === 'way' ? [pts(e.geometry)] : parts('outer')),
    inner = e.type === 'way' ? [] : join(parts('inner'));
  for (const o0 of outer) {
    const lat0 = o0.reduce((a, p) => a + p[1], 0) / o0.length,
      lon0 = o0.reduce((a, p) => a + p[0], 0) / o0.length,
      kx = 111320 * Math.cos((lat0 * Math.PI) / 180),
      kz = 110600,
      M = (r) => r.map(([lo, la]) => [(lo - lon0) * kx, (la - lat0) * kz]),
      om = M(o0),
      size = area(om),
      key = `${lat0.toFixed(3)},${lon0.toFixed(3)}`;
    if (size < MIN || seen.has(key)) continue;
    seen.add(key);
    const o = simplify(om, TOL),
      holes = inner
        .map(M)
        .filter((h) => area(h) > ISLE && inside(h[0][0], h[0][1], om))
        .map((h) => simplify(h, TOL))
        .filter((h) => h.length > 2);
    // mực nước: trung vị độ cao trong lòng hồ
    const xs = o.map((p) => p[0]),
      zs = o.map((p) => p[1]),
      hs = [],
      [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let i = 0; i < 60; i++)
      for (let j = 0; j < 60; j++) {
        const x = x0 + ((x1 - x0) * (i + 0.5)) / 60,
          z = z0 + ((z1 - z0) * (j + 0.5)) / 60;
        if (inside(x, z, o) && !holes.some((h) => inside(x, z, h))) hs.push(dem.at(lat0 + z / kz, lon0 + x / kx));
      }
    if (!hs.length) continue;
    hs.sort((a, b) => a - b);
    const v = (r, cw) => {
        const q = r.map((p) => new Vector2(p[0], p[1]));
        if (ShapeUtils.isClockWise(q) !== cw) q.reverse();
        return q;
      },
      so = v(o, false),
      sh = holes.map((h) => v(h, true)),
      tris = ShapeUtils.triangulateShape(so, sh).flat(),
      rings = [so, ...sh].map((r) => r.map((p) => [Math.round((lon0 + p.x / kx) * 1e5), Math.round((lat0 + p.y / kz) * 1e5)]));
    lakes.push({ name: e.tags?.name || '', level: Math.max(0, Math.round(hs[hs.length >> 1] * 10) / 10), km2: (size - holes.reduce((a, h) => a + area(h), 0)) / 1e6, rings, tris });
  }
}
lakes.sort((a, b) => b.km2 - a.km2);

// ---- biển: ô có độ cao đúng 0, liền với vùng biển ngoài khơi ----
const w = (E - W) * SEA_K,
  h = (N - S) * SEA_K,
  zero = new Uint8Array(w * h),
  sea = new Uint8Array(w * h),
  st = [];
for (let j = 0; j < h; j++)
  for (let i = 0; i < w; i++) {
    const la = N - (j + 0.5) / SEA_K,
      lo = W + (i + 0.5) / SEA_K,
      t = dem.tile(Math.floor(la), Math.floor(lo));
    if (!t) (zero[j * w + i] = 1), (sea[j * w + i] = 1), st.push(j * w + i);
    else zero[j * w + i] = t.d[Math.floor((Math.floor(la) + 1 - la) * t.h) * t.w + Math.floor((lo - Math.floor(lo)) * t.w)] === 0 ? 1 : 0;
  }
while (st.length) {
  const q = st.pop(),
    i = q % w;
  for (const n of [i ? q - 1 : -1, i < w - 1 ? q + 1 : -1, q - w, q + w])
    if (n >= 0 && n < sea.length && zero[n] && !sea[n]) (sea[n] = 1), st.push(n);
}
const z = zlib.gzipSync(packWater({ lakes, sea, w, h }), { level: 9 });
fs.writeFileSync('public/data/VN/water.binz', z);
console.log(`${lakes.length} hồ, ${lakes.reduce((a, l) => a + l.km2, 0).toFixed(0)} km², ${lakes.reduce((a, l) => a + l.rings.flat().length, 0)} điểm, ${lakes.reduce((a, l) => a + l.tris.length / 3, 0)} tam giác; biển ${((sea.reduce((a, v) => a + v, 0) / sea.length) * 100).toFixed(1)}%; ${(z.length / 1e6).toFixed(2)} MB`);
for (const l of lakes.slice(0, 30)) console.log(' ', l.name || '(không tên)', l.km2.toFixed(0) + ' km²', l.level + ' m');
for (const n of ['Dầu Tiếng', 'Thác Bà', 'Hòa Bình', 'Trị An', 'Tây']) console.log(' có', n + ':', lakes.filter((l) => l.name.includes(n)).map((l) => `${l.name} ${l.km2.toFixed(0)} km² ${l.level} m`).join('; ') || 'KHÔNG');
