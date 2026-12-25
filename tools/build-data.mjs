// Chuyển dữ liệu gốc trong .cache/<ICAO>/ thành file gọn cho game: public/data/<ICAO>/{airport.json, city.binz, sat_*.jpg}
// Cách dùng: node tools/build-data.mjs [ICAO] [thư mục ra]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import jpeg from 'jpeg-js';
import { ShapeUtils, Vector2 } from 'three';
import { site, CACHE as C, OUT } from './site.mjs';
import { seaRings } from './coast.mjs';

const RUNWAYS = site.runways,
  toLocal = (lat, lon) => site.frame.toLocal(lat, lon),
  onRunway = (x, z, m) => site.onRunway(x, z, m);
fs.mkdirSync(OUT, { recursive: true });
const load = (n) =>
  fs.existsSync(path.join(C, n + '.json'))
    ? JSON.parse(fs.readFileSync(path.join(C, n + '.json'))).elements
    : (console.warn('THIẾU', n), []);
const L = (g) =>
  g.map((p) => {
    const q = toLocal(p.lat, p.lon);
    return [q.x, q.z];
  });
const r1 = (v) => Math.round(v * 10) / 10;
const R1 = (pts) => pts.map(([x, z]) => [r1(x), r1(z)]);
let seed = 12345;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

function simplify(p, tol) {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const st = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let m = 0,
      k = -1;
    const [ax, az] = p[a],
      dx = p[b][0] - ax,
      dz = p[b][1] - az,
      l = Math.hypot(dx, dz);
    for (let i = a + 1; i < b; i++) {
      const d = l < 1e-6 ? Math.hypot(p[i][0] - ax, p[i][1] - az) : Math.abs((p[i][0] - ax) * dz - (p[i][1] - az) * dx) / l;
      if (d > m) {
        m = d;
        k = i;
      }
    }
    if (m > tol) {
      keep[k] = 1;
      st.push([a, k], [k, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}
const area = (p) => {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
  return s / 2;
};
function inside(p, x, z) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
const open = (p) => (p.length > 2 && Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 0.05 ? p.slice(0, -1) : p);
const centroid = (p) => {
  let x = 0,
    z = 0;
  for (const q of p) {
    x += q[0];
    z += q[1];
  }
  return [x / p.length, z / p.length];
};
function segDist(x, z, a, b) {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return [Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), a[0] + dx * t, a[1] + dz * t, dx, dz];
}

/** Ghép các đoạn của một relation thành vòng kín. */
const joinRings = (members, role) => {
  const w = members.filter((m) => m.geometry && (m.role || 'outer') === role).map((m) => L(m.geometry)),
    out = [];
  while (w.length) {
    let c = w.pop();
    for (let go = true; go;) {
      go = false;
      if (Math.hypot(c[0][0] - c.at(-1)[0], c[0][1] - c.at(-1)[1]) < 0.5) break;
      for (let i = 0; i < w.length; i++) {
        const s = w[i],
          e2 = c.at(-1);
        if (Math.hypot(s[0][0] - e2[0], s[0][1] - e2[1]) < 0.5) {
          c = c.concat(s.slice(1));
          w.splice(i, 1);
          go = true;
          break;
        }
        if (Math.hypot(s.at(-1)[0] - e2[0], s.at(-1)[1] - e2[1]) < 0.5) {
          c = c.concat(s.slice(0, -1).reverse());
          w.splice(i, 1);
          go = true;
          break;
        }
      }
    }
    if (c.length > 3) out.push(open(c));
  }
  return out;
};

// ================= SÂN BAY =================
const ap = load('airport');
const A = (k) => ap.filter((e) => e.tags?.aeroway === k);
const taxi = [...A('taxiway'), ...A('taxilane')]
  .filter((e) => e.geometry)
  .map((e) => ({
    ref: e.tags.ref || '',
    lane: e.tags.aeroway === 'taxilane' ? 1 : 0,
    pts: R1(simplify(L(e.geometry), 0.15)),
  }));
const aprons = A('apron')
  .filter((e) => e.geometry && e.tags.surface !== 'ground')
  .map((e) => R1(open(L(e.geometry))));
const field = A('aerodrome').find((e) => e.geometry || e.members);
const boundary = R1(field.geometry ? open(L(field.geometry)) : joinRings(field.members, 'outer').sort((p, q) => Math.abs(area(q)) - Math.abs(area(p)))[0]);
const terminals = A('terminal')
  .filter((e) => e.geometry)
  .map((e) => ({
    name: e.tags.name || '',
    // có nơi mã nhà ga chỉ nằm trong tên ("Nhà ga Quốc nội T1")
    ref: e.tags.ref || e.tags.name?.match(/\bT\d\b/)?.[0] || '',
    levels: +(e.tags['building:levels'] || 2),
    pts: R1(open(L(e.geometry))),
  }));
const hangars = A('hangar')
  .filter((e) => e.geometry)
  .map((e) => R1(open(L(e.geometry))));
// có nơi đài chỉ huy chỉ được ghi là man_made=tower
const tw = A('tower')[0] || ap.find((e) => e.geometry && e.tags?.['tower:type'] === 'aircraft_control');
const tower = tw ? centroid(open(L(tw.geometry))).map(r1) : null;
const bridges = A('jet_bridge')
  .filter((e) => e.geometry)
  .map((e) => R1(L(e.geometry)));
const windsock = A('windsock').map((e) => {
  const q = toLocal(e.lat, e.lon);
  return [r1(q.x), r1(q.z)];
});
const holds = A('holding_position')
  .filter((e) => e.lat)
  .map((e) => {
    const q = toLocal(e.lat, e.lon);
    let best = [1e9];
    for (const t of taxi)
      for (let i = 1; i < t.pts.length; i++) {
        const d = segDist(q.x, q.z, t.pts[i - 1], t.pts[i]);
        if (d[0] < best[0]) best = [...d, t.ref];
      }
    return { x: r1(q.x), z: r1(q.z), dir: Math.atan2(best[3], -best[4]), ref: best[5] };
  });
const svc = ap.filter((e) => e.tags?.highway === 'service' && e.geometry).map((e) => R1(simplify(L(e.geometry), 0.4)));
const stands = A('parking_position').map((e) => {
  const q = e.lat
    ? toLocal(e.lat, e.lon)
    : (() => {
        const g = L(e.geometry);
        return { x: g.at(-1)[0], z: g.at(-1)[1] };
      })();
  let hdg = null,
    kind = 'remote';
  // ưu tiên: đầu cuối của một taxiway trùng với vị trí đỗ
  for (const t of taxi) {
    const n = t.pts.length;
    for (const [i, j] of [
      [n - 1, n - 2],
      [0, 1],
    ]) {
      const p = t.pts[i];
      if (Math.hypot(p[0] - q.x, p[1] - q.z) < 8) hdg = Math.atan2(p[0] - t.pts[j][0], -(p[1] - t.pts[j][1]));
    }
  }
  let bt = [1e9];
  for (const t of terminals.filter((t) => t.ref))
    for (let i = 0; i < t.pts.length; i++) {
      const d = segDist(q.x, q.z, t.pts[i], t.pts[(i + 1) % t.pts.length]);
      if (d[0] < bt[0]) bt = d;
    }
  if (bt[0] < 75) {
    kind = 'gate';
    if (hdg === null) hdg = Math.atan2(bt[1] - q.x, -(bt[2] - q.z));
  }
  if (hdg === null) {
    let b = [1e9];
    for (const t of taxi)
      for (let i = 1; i < t.pts.length; i++) {
        const d = segDist(q.x, q.z, t.pts[i - 1], t.pts[i]);
        if (d[0] < b[0]) b = d;
      }
    hdg = b[0] > 6 ? Math.atan2(q.x - b[1], -(q.z - b[2])) : Math.atan2(b[3], -b[4]);
  }
  return { ref: e.tags.ref || '', x: r1(q.x), z: r1(q.z), hdg: Math.round(hdg * 1000) / 1000, kind };
});
fs.writeFileSync(
  path.join(OUT, 'airport.json'),
  JSON.stringify({ taxi, aprons, boundary, terminals, hangars, tower, bridges, windsock, holds, svc, stands }),
);
console.log(
  'sân bay: taxi',
  taxi.length,
  'apron',
  aprons.length,
  'bến đỗ',
  stands.length,
  'ống lồng',
  bridges.length,
  'nhà ga',
  terminals.map((t) => t.ref || '-').join(),
);

// ================= ẢNH VỆ TINH =================
for (const n of ['sat_near', 'sat_far']) fs.copyFileSync(path.join(C, n + '.jpg'), path.join(OUT, n + '.jpg'));
const sat = jpeg.decode(fs.readFileSync(path.join(C, 'sat_near.jpg')), {
  useTArray: true,
  maxMemoryUsageInMB: 1024,
  maxResolutionInMP: 200,
});
const SH = 20480;
const px = (x, z) => {
  const i = Math.max(0, Math.min(sat.width - 1, (((x + SH) / (2 * SH)) * sat.width) | 0)),
    j = Math.max(0, Math.min(sat.height - 1, (((z + SH) / (2 * SH)) * sat.height) | 0));
  const k = (j * sat.width + i) * 4;
  return [sat.data[k], sat.data[k + 1], sat.data[k + 2]];
};
const green = (x, z) => {
  const [r, g, b] = px(x, z);
  return (2 * g - r - b) / (r + g + b + 1);
};

// ================= THÀNH PHỐ =================
const GX = 14000,
  CELL = 4,
  GN = (GX * 2) / CELL;
const occ = new Uint8Array(GN * GN); // 1 đường, 2 nhà, 4 nước, 8 sân bay
const gi = (v) => Math.floor((v + GX) / CELL);
const mark = (x, z, f) => {
  const i = gi(x),
    j = gi(z);
  if (i >= 0 && j >= 0 && i < GN && j < GN) occ[j * GN + i] |= f;
};
const at = (x, z) => {
  const i = gi(x),
    j = gi(z);
  return i >= 0 && j >= 0 && i < GN && j < GN ? occ[j * GN + i] : 255;
};
function fillPoly(p, f) {
  let z0 = 1e9,
    z1 = -1e9;
  for (const q of p) {
    z0 = Math.min(z0, q[1]);
    z1 = Math.max(z1, q[1]);
  }
  for (let j = Math.max(0, gi(z0)); j <= Math.min(GN - 1, gi(z1)); j++) {
    const z = (j + 0.5) * CELL - GX,
      xs = [];
    for (let i = 0, k = p.length - 1; i < p.length; k = i++)
      if (p[i][1] > z !== p[k][1] > z) xs.push(((p[k][0] - p[i][0]) * (z - p[i][1])) / (p[k][1] - p[i][1]) + p[i][0]);
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.max(0, gi(xs[i])); x <= Math.min(GN - 1, gi(xs[i + 1])); x++) occ[j * GN + x] |= f;
  }
}
fillPoly(boundary, 8);

// --- đường ---
const CLS = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3 };
const WID = [24, 18, 13, 9, 5.5];
const seen = new Set(),
  roads = [];
const addRoads = (els) => {
  for (const e of els) {
    if (seen.has(e.id) || !e.geometry) continue;
    seen.add(e.id);
    const h = e.tags.highway.replace('_link', '');
    let c = CLS[h] ?? 4;
    if (e.tags.highway.endsWith('_link')) c = Math.min(4, c + 2);
    const raw = L(e.geometry);
    if (raw.some((p) => Math.abs(p[0]) > 32000 || Math.abs(p[1]) > 32000)) continue;
    const p = simplify(raw, c < 3 ? 0.8 : 0.6);
    if (p.length < 2) continue;
    roads.push({ c, p, lanes: +(e.tags.lanes || 0), bridge: !!e.tags.bridge, tunnel: !!e.tags.tunnel });
  }
};
for (const q of ['00', '01', '10', '11']) addRoads(load('roads_' + q));
addRoads(load('roads_wide'));
const live = roads.filter((r) => !r.tunnel);
for (const r of live)
  for (let i = 1; i < r.p.length; i++) {
    const [a, b] = [r.p[i - 1], r.p[i]],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = Math.ceil(l / 2),
      w = WID[r.c] / 2;
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n,
        z = a[1] + ((b[1] - a[1]) * k) / n;
      for (let u = -w; u <= w; u += 2.5) mark(x - ((b[1] - a[1]) / (l || 1)) * u, z + ((b[0] - a[0]) / (l || 1)) * u, 1);
    }
  }

// --- nước ---
const wEls = load('water'),
  rings = [];
for (const e of wEls) {
  if (e.type === 'way' && e.geometry?.length > 3) rings.push({ o: [open(L(e.geometry))], h: [] });
  if (e.type === 'relation') {
    rings.push({ o: joinRings(e.members, 'outer'), h: joinRings(e.members, 'inner') });
  }
}
const wv = [],
  wi = [];
for (const r of rings)
  for (const o0 of r.o) {
    const o = simplify(o0, 2);
    if (o.length < 3 || Math.abs(area(o)) < 250) continue;
    const holes = r.h
      .filter((h) => inside(o, h[0][0], h[0][1]))
      .map((h) => simplify(h, 2))
      .filter((h) => h.length > 2);
    const V = (p, cw) => {
      const v = p.map((q) => new Vector2(q[0], q[1]));
      if (ShapeUtils.isClockWise(v) !== cw) v.reverse();
      return v;
    };
    const sv = V(o, false),
      hv = holes.map((h) => V(h, true));
    let tris;
    try {
      tris = ShapeUtils.triangulateShape(sv, hv);
    } catch {
      continue;
    }
    const base = wv.length / 2;
    for (const p of [sv, ...hv].flat()) wv.push(p.x, p.y);
    for (const t of tris) wi.push(base + t[0], base + t[1], base + t[2]);
    fillPoly(o, 4);
  }

// --- biển: vùng nước bên phải đường bờ biển, cắt theo ô vuông quanh sân bay ---
const sea = fs.existsSync(path.join(C, 'coast.json')) ? seaRings(load('coast').map((e) => L(e.geometry)), 60000) : [],
  sv = [],
  si = [];
for (const { o, h } of sea) {
  const outer = simplify(o, 6).map((q) => new Vector2(q[0], q[1])),
    holes = h.map((q) => simplify(q, 6)).filter((q) => q.length > 2).map((q) => q.map((p) => new Vector2(p[0], p[1])));
  if (ShapeUtils.isClockWise(outer)) outer.reverse();
  for (const q of holes) if (!ShapeUtils.isClockWise(q)) q.reverse();
  const base = sv.length / 2;
  for (const t of ShapeUtils.triangulateShape(outer, holes)) si.push(base + t[0], base + t[1], base + t[2]);
  for (const p of [outer, ...holes].flat()) sv.push(p.x, p.y);
  // đánh dấu nước để không dựng nhà, trồng cây ngoài biển (đảo vẫn là đất)
  fillPoly(o, 4);
  for (const q of h) fillPoly(q, 16);
  if (h.length) for (let i = 0; i < occ.length; i++) if (occ[i] & 16) occ[i] &= ~20;
}

// --- nhà từ OSM ---
const num = (s) => {
  const v = parseFloat(String(s ?? '').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
};
// các toà nhà dựng riêng: bỏ nhà bản đồ nằm trong bán kính radius
const marks = (site.rec.landmarks || []).map((l) => ({ ...toLocal(l.lat, l.lon), r: l.radius || 50 }));
const bld = [],
  bseen = new Set(),
  skip = new Set(
    A('terminal')
      .concat(A('hangar'), A('tower'))
      .map((e) => e.id),
  );
let tallest = [];
for (const e of [
  ...load('bld_00'),
  ...load('bld_01'),
  ...load('bld_10'),
  ...load('bld_11'),
  ...ap.filter((e) => e.tags?.building),
]) {
  if (bseen.has(e.id) || skip.has(e.id)) continue;
  bseen.add(e.id);
  const g = e.geometry || e.members?.find((m) => m.role === 'outer' && m.geometry)?.geometry;
  if (!g || g.length < 4) continue;
  let p = simplify(open(L(g)), 0.6);
  if (p.length < 3) continue;
  if (p.length > 60) p = simplify(p, 2);
  const a = Math.abs(area(p));
  if (a < 14 || p.length > 200) continue;
  const [cx, cz] = centroid(p),
    t = e.tags;
  if (Math.abs(cx) > 16000 || Math.abs(cz) > 16000) continue;
  if (onRunway(cx, cz, 60)) continue;
  let h = num(t.height) || (num(t['building:levels']) ? num(t['building:levels']) * 3.4 + 1.5 : 0);
  const b = t.building;
  let kind = 0; // 0 nhà phố, 1 cao tầng/văn phòng, 2 kho xưởng, 3 công cộng
  if (['warehouse', 'industrial', 'hangar', 'roof', 'supermarket', 'shed'].includes(b)) kind = 2;
  else if (['office', 'commercial', 'apartments', 'hotel', 'retail'].includes(b)) kind = 1;
  else if (['school', 'church', 'temple', 'pagoda', 'hospital', 'university', 'public', 'government'].includes(b)) kind = 3;
  if (!h) {
    if (kind === 2) h = 7 + rnd() * 4;
    else if (kind === 1) h = a > 500 ? 22 + rnd() * 34 : 13 + rnd() * 13;
    else if (kind === 3) h = 10 + rnd() * 6;
    else if (a > 1600) {
      h = 8 + rnd() * 4;
      kind = 2;
    } else if (a > 500) {
      h = 9 + rnd() * 8;
    } else h = (2 + Math.floor(rnd() * rnd() * 5)) * 3.4 + 1;
  } else if (h > 30 && kind === 0) kind = 1;
  if (marks.some((m) => Math.hypot(cx - m.x, cz - m.z) < m.r)) continue;
  // gần đường băng: không cho vượt mặt phẳng giới hạn chướng ngại
  for (const r of RUNWAYS) {
    const dx = cx - r.a.x,
      dz = cz - r.a.z,
      al = dx * r.dir.x + dz * r.dir.z,
      cr = Math.abs(-dx * r.dir.z + dz * r.dir.x);
    const beyond = Math.max(-al, al - r.length, 0);
    if (cr < 150 + beyond * 0.15 && beyond < 6000 && !num(t.height)) h = Math.min(h, 6 + beyond * 0.022);
  }
  if (inside(boundary, cx, cz) && !num(t.height)) {
    h = Math.min(h, 5.5);
    kind = 2;
  }
  h = Math.min(h, 460);
  if (h > 100) tallest.push([Math.round(h), t.name || '?']);
  bld.push({ p, h, kind, cx, cz });
  fillPoly(p, 2);
}
tallest.sort((a, b) => b[0] - a[0]);

// --- nhà ống dọc đường (lấp những chỗ OSM chưa vẽ) ---
const houses = [],
  HR = 9500;
const ANG = 256 / (Math.PI * 2);
const free = (x, z, dx, dz, w, d) => {
  for (let u = -0.5; u <= 0.5; u += 0.5)
    for (let v = -0.5; v <= 0.5; v += 0.25) if (at(x + dx * w * u - dz * d * v, z + dz * w * u + dx * d * v)) return false;
  return true;
};
for (const r of live.slice().sort((a, b) => a.c - b.c)) {
  if (r.c === 0 || r.bridge) continue;
  for (let i = 1; i < r.p.length; i++) {
    const [a, b] = [r.p[i - 1], r.p[i]],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 6) continue;
    const dx = (b[0] - a[0]) / l,
      dz = (b[1] - a[1]) / l;
    if (Math.hypot(a[0], a[1]) > HR) continue;
    for (const s of [-1, 1])
      for (let row = 0; row < 3; row++) {
        for (let t = 1 + rnd() * 2; t < l - 3;) {
          const big = rnd() < 0.05,
            w = Math.min(l - t - 1 > 4.6 ? l - t - 1 : 4.6, 4.6 * (big ? 3 : 1 + Math.floor(rnd() * 4))),
            d = big ? 14 + rnd() * 8 : 12 + rnd() * 7;
          const off = WID[r.c] / 2 + 1.8 + row * 19.5 + d / 2;
          const x = a[0] + dx * (t + w / 2) - dz * off * s,
            z = a[1] + dz * (t + w / 2) + dx * off * s;
          t += w + (rnd() < 0.05 ? 3 + rnd() * 6 : 0);
          if (Math.hypot(x, z) > HR || green(x, z) > 0.09 || !free(x, z, dx, dz, Math.max(w - 2, 2), d - 1)) continue;
          let fl = 2 + Math.floor(rnd() * 3.2) + (r.c <= 2 ? Math.floor(rnd() * 3) : 0);
          if (big) fl += Math.floor(rnd() * 3);
          if (rnd() < 0.18) fl = 1;
          let h = fl * 3.4 + 1;
          for (const rw of RUNWAYS) {
            const ex = x - rw.a.x,
              ez = z - rw.a.z,
              al = ex * rw.dir.x + ez * rw.dir.z,
              cr = Math.abs(-ex * rw.dir.z + ez * rw.dir.x),
              bey = Math.max(-al, al - rw.length, 0);
            if (cr < 150 + bey * 0.15) h = Math.min(h, 5 + bey * 0.022);
          }
          houses.push({ x, z, a: Math.atan2(dz, dx), w, d, h });
          for (let u = -0.5; u <= 0.5; u += 0.25)
            for (let v = -0.45; v <= 0.45; v += 0.15) mark(x + dx * w * u - dz * d * v, z + dz * w * u + dx * d * v, 2);
        }
      }
  }
}

// --- lấp phần lõi các ô phố ---
{
  const AG = 96,
    an = Math.ceil((GX * 2) / AG),
    ang = new Float32Array(an * an).fill(NaN),
    ai = (x, z) => Math.floor((z + GX) / AG) * an + Math.floor((x + GX) / AG);
  for (const r of live)
    for (let i = 1; i < r.p.length; i++) {
      const [a, b] = [r.p[i - 1], r.p[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        A = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (let t = 0; t < l; t += 40) {
        const x = a[0] + ((b[0] - a[0]) * t) / l,
          z = a[1] + ((b[1] - a[1]) * t) / l;
        if (Math.abs(x) < GX && Math.abs(z) < GX) ang[ai(x, z)] = A;
      }
    }
  const IR = 6500;
  for (let z0 = -IR; z0 < IR; z0 += 10)
    for (let x0 = -IR; x0 < IR; x0 += 10) {
      const x = x0 + rnd() * 4,
        z = z0 + rnd() * 4;
      if (Math.hypot(x, z) > IR || at(x, z) || green(x, z) > 0.07) continue;
      const a = ang[ai(x, z)];
      if (Number.isNaN(a)) continue;
      const dx = Math.cos(a),
        dz = Math.sin(a),
        w = 4.6 * (1 + Math.floor(rnd() * 2.6)),
        d = 9 + rnd() * 6;
      if (!free(x, z, dx, dz, Math.max(w - 3, 2), d - 3)) continue;
      let h = (1 + Math.floor(rnd() * 3.4)) * 3.4 + 1;
      for (const rw of RUNWAYS) {
        const ex = x - rw.a.x,
          ez = z - rw.a.z,
          al = ex * rw.dir.x + ez * rw.dir.z,
          cr = Math.abs(-ex * rw.dir.z + ez * rw.dir.x),
          bey = Math.max(-al, al - rw.length, 0);
        if (cr < 150 + bey * 0.15) h = Math.min(h, 4.5 + bey * 0.02);
      }
      houses.push({ x, z, a, w, d, h });
      for (let u = -0.5; u <= 0.5; u += 0.25)
        for (let v = -0.45; v <= 0.45; v += 0.15) mark(x + dx * w * u - dz * d * v, z + dz * w * u + dx * d * v, 2);
    }
}

// --- cây xanh theo ảnh vệ tinh ---
const trees = [],
  TR = 7800,
  TS = 14;
for (let z = -TR; z < TR; z += TS)
  for (let x = -TR; x < TR; x += TS) {
    const X = x + rnd() * TS,
      Z = z + rnd() * TS;
    const g = green(X, Z);
    if (g < 0.075) continue;
    const o = at(X, Z);
    if (o & 15) continue;
    const [r, gg, b] = px(X, Z);
    if (b > gg) continue;
    const dark = 1 - Math.min(1, (r + gg + b) / 330);
    if (rnd() > 0.14 + dark * 0.95) continue;
    trees.push([X, Z, 5 + rnd() * 5 + dark * 5]);
  }
// cây dọc đường lớn
for (const r of live)
  if (r.c <= 2 && r.c > 0)
    for (let i = 1; i < r.p.length; i++) {
      const [a, b] = [r.p[i - 1], r.p[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let t = rnd() * 14; t < l; t += 16 + rnd() * 14)
        for (const s of [-1, 1]) {
          const o = (WID[r.c] / 2 + 1.2) * s,
            x = a[0] + ((b[0] - a[0]) * t) / l - ((b[1] - a[1]) / l) * o,
            z = a[1] + ((b[1] - a[1]) * t) / l + ((b[0] - a[0]) / l) * o;
          if (Math.hypot(x, z) < TR && !(at(x, z) & 14) && rnd() < 0.6) trees.push([x, z, 6 + rnd() * 5]);
        }
    }

// ================= GHI NHỊ PHÂN =================
const CH = 640; // kích thước ô chia
const chunkKey = (x, z) => (Math.floor(z / CH) + 64) * 128 + Math.floor(x / CH) + 64;
const byChunk = (arr, f) => {
  arr.sort((p, q) => chunkKey(...f(p)) - chunkKey(...f(q)));
  const idx = [];
  let k = -1;
  arr.forEach((o, i) => {
    const c = chunkKey(...f(o));
    if (c !== k) {
      idx.push([c, i]);
      k = c;
    }
  });
  return idx;
};
const i16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));
const u8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const parts = [],
  meta = { chunk: CH };
const put = (name, arr) => {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  parts.push([name, b, arr.constructor.name]);
};

put('roadHead', Uint8Array.from(live.flatMap((r) => [r.c, Math.min(255, r.p.length), r.bridge ? 1 : 0])));
put('roadPts', Int16Array.from(live.flatMap((r) => r.p.slice(0, 255).flatMap((q) => [i16(q[0]), i16(q[1])]))));
meta.bldChunks = byChunk(bld, (o) => [o.cx, o.cz]);
put('bldHead', Uint16Array.from(bld.flatMap((o) => [(o.kind << 8) | Math.min(255, o.p.length), Math.round(o.h * 4)])));
put(
  'bldPts',
  Int16Array.from(
    bld.flatMap((o) =>
      (area(o.p) < 0 ? o.p.slice().reverse() : o.p).slice(0, 255).flatMap((q) => [i16(q[0] * 2), i16(q[1] * 2)]),
    ),
  ),
);
meta.houseChunks = byChunk(houses, (o) => [o.x, o.z]);
put('housePos', Int16Array.from(houses.flatMap((o) => [i16(o.x * 2), i16(o.z * 2)])));
put(
  'houseDim',
  Uint8Array.from(houses.flatMap((o) => [u8(((o.a + Math.PI * 4) * ANG) % 256), u8(o.w * 6), u8(o.d * 6), u8(o.h * 4)])),
);
meta.treeChunks = byChunk(trees, (o) => [o[0], o[1]]);
put('treePos', Int16Array.from(trees.flatMap((o) => [i16(o[0] * 2), i16(o[1] * 2)])));
put('treeH', Uint8Array.from(trees.map((o) => u8(o[2] * 8))));
put('waterPts', Float32Array.from(wv));
put('waterIdx', Uint32Array.from(wi));
if (si.length) {
  put('seaPts', Float32Array.from(sv));
  put('seaIdx', Uint32Array.from(si));
}
let off = 0;
meta.arrays = {};
for (const [n, b, t] of parts) {
  off = Math.ceil(off / 4) * 4;
  meta.arrays[n] = [t, off, b.length];
  off += b.length;
}
const head = Buffer.from(JSON.stringify(meta)),
  hp = Buffer.alloc(Math.ceil((head.length + 4) / 4) * 4, 32);
hp.writeUInt32LE(hp.length - 4, 0);
head.copy(hp, 4);
const body = Buffer.alloc(off);
for (const [n, b] of parts) b.copy(body, meta.arrays[n][1]);
const z = zlib.gzipSync(Buffer.concat([hp, body]), { level: 9 });
fs.writeFileSync(path.join(OUT, 'city.binz'), z);
console.log(
  `đường ${live.length} | nhà OSM ${bld.length} | nhà ống ${houses.length} | cây ${trees.length} | nước ${wi.length / 3} tam giác | biển ${si.length / 3} tam giác | ${(z.length / 1e6).toFixed(2)}MB`,
);
console.log(
  'cao nhất:',
  tallest
    .slice(0, 12)
    .map((t) => t.join('m '))
    .join(' | '),
);
