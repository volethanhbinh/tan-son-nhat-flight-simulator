import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CG_FROM_NOSE, AXIS_Y, GEAR } from '../sim/a320data.js';
import { patch } from '../gfx/atmosphere.js';
import { DEG, clamp, lerp, smoothstep } from '../sim/units.js';
import {
  LIVERIES,
  FUS_LEN,
  FIN,
  FIN_VIEW,
  COWL_LEN,
  fuselageTexture,
  finTexture,
  wingTexture,
  cowlTexture,
  bellyTexture,
  sharkletTexture,
} from './livery.js';

// Mô hình A320 dựng hoàn toàn bằng hình học theo kích thước thật (dài 37.57 m, sải 35.8 m với sharklet).
// s = khoảng cách từ mũi (m); z = s - CG_FROM_NOSE.

const Z = (s) => s - CG_FROM_NOSE;

// trạm: [s, nửa rộng, đỉnh, đáy] so với trục thân
const FUS = [
  [0, 0.001, -0.419, -0.421],
  [0.05, 0.25, -0.2, -0.65],
  [0.18, 0.46, 0.0, -0.86],
  [0.45, 0.74, 0.2, -1.1],
  [0.9, 1.04, 0.4, -1.34],
  [1.4, 1.27, 0.56, -1.52],
  [1.75, 1.39, 0.67, -1.62],
  [2.15, 1.51, 0.98, -1.71],
  [2.6, 1.62, 1.34, -1.79],
  [3.05, 1.71, 1.62, -1.86],
  [3.6, 1.79, 1.82, -1.92],
  [4.4, 1.88, 1.96, -1.985],
  [5.4, 1.945, 2.04, -2.035],
  [6.6, 1.975, 2.07, -2.07],
  [9, 1.975, 2.07, -2.07],
  [13, 1.975, 2.07, -2.07],
  [18, 1.975, 2.07, -2.07],
  [22, 1.975, 2.07, -2.07],
  [24.4, 1.975, 2.07, -2.05],
  [26.2, 1.95, 2.07, -1.9],
  [28, 1.87, 2.06, -1.6],
  [29.8, 1.7, 2.03, -1.2],
  [31.6, 1.45, 1.97, -0.73],
  [33.4, 1.13, 1.86, -0.2],
  [35, 0.8, 1.71, 0.3],
  [36.3, 0.51, 1.54, 0.7],
  [37.2, 0.32, 1.39, 0.93],
  [37.57, 0.24, 1.3, 1.02],
];
export function fusProfile(s) {
  s = clamp(s, 0, FUS_LEN);
  let i = 1;
  while (i < FUS.length - 1 && s > FUS[i][0]) i++;
  const p0 = FUS[Math.max(0, i - 2)],
    p1 = FUS[i - 1],
    p2 = FUS[i],
    p3 = FUS[Math.min(FUS.length - 1, i + 1)];
  const h = p2[0] - p1[0],
    t = (s - p1[0]) / h,
    out = [];
  for (let k = 1; k < 4; k++) {
    const d = (p2[k] - p1[k]) / h;
    let m1 = i > 1 ? (d + (p1[k] - p0[k]) / (p1[0] - p0[0])) / 2 : d,
      m2 = i < FUS.length - 1 ? (d + (p3[k] - p2[k]) / (p3[0] - p2[0])) / 2 : d;
    if (i === 1) m1 = d * 2.2; // mũi tròn
    if (Math.abs(d) < 1e-9) m1 = m2 = 0;
    const t2 = t * t,
      t3 = t2 * t;
    out.push((2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * h * m2);
  }
  return { w: Math.max(0.001, out[0]), top: out[1], bot: out[2] };
}

/** Nối các tiết diện thành bề mặt; tự sửa chiều pháp tuyến. rings[i][j] = [x,y,z] */
function loft(rings, { closed = true, cap0 = false, cap1 = false, uv = null } = {}) {
  const M = rings.length,
    N = rings[0].length,
    pos = [],
    uvs = [],
    idx = [],
    C = closed ? N + 1 : N;
  for (let i = 0; i < M; i++)
    for (let j = 0; j < C; j++) {
      const p = rings[i][j % N];
      pos.push(...p);
      const q = uv ? uv(i, j, M, C) : [j / (C - 1), i / (M - 1)];
      uvs.push(q[0], q[1]);
    }
  for (let i = 0; i < M - 1; i++)
    for (let j = 0; j < C - 1; j++) {
      const a = i * C + j,
        b = a + 1,
        c = a + C,
        d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const cap = (i, flip) => {
    const k = pos.length / 3;
    let x = 0,
      y = 0,
      z = 0;
    for (const p of rings[i]) {
      x += p[0] / N;
      y += p[1] / N;
      z += p[2] / N;
    }
    const q = uv ? uv(i, 0, M, C) : [0.5, i ? 1 : 0];
    for (const p of rings[i]) {
      pos.push(...p);
      uvs.push(...q);
    }
    pos.push(x, y, z);
    uvs.push(...q);
    for (let j = 0; j < N; j++) {
      const a = k + j,
        b = k + ((j + 1) % N),
        c = k + N;
      if (flip) idx.push(a, b, c);
      else idx.push(b, a, c);
    }
  };
  if (cap0) cap(0, true);
  if (cap1) cap(M - 1, false);
  // thể tích có dấu -> hướng mặt
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    vol +=
      pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) -
      pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) +
      pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0)
    for (let t = 0; t < idx.length; t += 3) {
      const q = idx[t];
      idx[t] = idx[t + 1];
      idx[t + 1] = q;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    // hàn đường nối
    const n = g.attributes.normal;
    for (let i = 0; i < M; i++) {
      const a = i * C,
        b = a + C - 1,
        x = n.getX(a) + n.getX(b),
        y = n.getY(a) + n.getY(b),
        z = n.getZ(a) + n.getZ(b),
        l = Math.hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l);
      n.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}

function fuselage(segs, step) {
  const rings = [],
    ss = [0, 0.012, 0.035, 0.07, 0.12, 0.18, 0.26, 0.36, 0.48, 0.62, 0.8, 1, 1.25];
  for (let s = 1.5; s < 6.6; s += step * 0.4) ss.push(s);
  for (let s = 6.6; s < 24; s += step * 3) ss.push(s);
  for (let s = 24; s < FUS_LEN; s += step) ss.push(s);
  ss.push(FUS_LEN);
  for (const s of ss) {
    const p = fusProfile(s),
      yc = (p.top + p.bot) / 2,
      h = (p.top - p.bot) / 2,
      r = [];
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      r.push([Math.sin(a) * p.w, AXIS_Y + yc - Math.cos(a) * h, Z(s)]);
    } // từ bụng, qua mạn phải
    rings.push(r);
  }
  return loft(rings, { uv: (i, j, M, C) => [ss[i] / FUS_LEN, j / (C - 1)], cap1: true });
}

// ---------- Biên dạng cánh ----------
const thick = (x, t) => 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
const camber = (x, m, p = 0.45) =>
  x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / (1 - p) ** 2) * (1 - 2 * p + 2 * p * x - x * x);
/** Điểm vòng quanh phần [a,b] của dây cung (0..1). Trả về [x/c, y/c]. */
function airfoil(a, b, t, m, n, round = false) {
  const up = [],
    lo = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n,
      x = a + (b - a) * (a === 0 ? 1 - Math.cos((k * Math.PI) / 2) : 0.5 - 0.5 * Math.cos(k * Math.PI));
    let th = thick(x, t);
    if (round && k < 0.35) th *= Math.sqrt(1 - ((0.35 - k) / 0.35) ** 2);
    const c = camber(x, m) - (round && k < 0.35 ? 0.012 * (1 - k / 0.35) : 0);
    up.push([x, c + th]);
    lo.push([x, c - th]);
  }
  return [...up.reverse(), ...lo.slice(1)];
}

// Hình chiếu bằng của cánh: x -> { le, c } theo trạm s
export function wingAt(x) {
  const le = 12.45 + 0.516 * x;
  const c = x < 6.4 ? lerp(6.1, 3.75, (x - 1.98) / 4.42) : lerp(3.75, 1.5, (x - 6.4) / 10.65);
  const y = -1.42 + (x - 1.98) * 0.0915,
    t = x < 6.4 ? lerp(0.15, 0.118, (x - 1.98) / 4.42) : lerp(0.118, 0.108, (x - 6.4) / 10.65);
  return { le, c, y: y + AXIS_Y, t, tw: lerp(3.2, -0.6, clamp((x - 1.98) / 15, 0, 1)) * DEG, m: 0.02 };
}
/** Tiết diện phần [a,b] dây cung tại vị trí sải x (cánh phải). */
function wingSection(x, a, b, n, round, dy = 0) {
  const w = wingAt(x),
    cs = Math.cos(w.tw),
    sn = Math.sin(w.tw);
  return airfoil(a, b, w.t, w.m, n, round).map(([u, v]) => {
    const X = (u - 0.25) * w.c,
      Y = v * w.c + dy;
    return [x, w.y + Y * cs - X * sn, Z(w.le + 0.25 * w.c + X * cs + Y * sn)];
  });
}
const flexAttr = (g, off = 0) => {
  const p = g.attributes.position,
    a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) a[i] = Math.abs(p.getX(i) + off);
  g.setAttribute('aSpan', new THREE.BufferAttribute(a, 1));
  return g;
};
const mirror = (g) => {
  const q = g.clone();
  const p = q.attributes.position,
    n = q.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    p.setX(i, -p.getX(i));
    n.setX(i, -n.getX(i));
  }
  const ix = q.index.array;
  for (let i = 0; i < ix.length; i += 3) {
    const t = ix[i];
    ix[i] = ix[i + 1];
    ix[i + 1] = t;
  }
  return q;
};

function spanRange(a, b, n) {
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}
const FL = 0.72; // đường cắt cánh tà

/** u theo dây cung (0 mép trước), v theo chiều dài khối. */
const chordUv = (i, j, M, C) => [Math.abs((j / (C - 1)) * 2 - 1), i / (M - 1)];

function wingMain(n) {
  const parts = [],
    uv = (xs) => (i, j, M, C) => [Math.abs((j / (C - 1)) * 2 - 1), xs[i] / 17];
  const A = [1.2, 2, 3.4, 5, 6.4, 8, 10, 12, 14, 15.4, 16.5];
  parts.push(
    loft(
      A.map((x) => wingSection(Math.max(x, 1.2), 0, FL + 0.02, n, false)),
      { uv: uv(A), cap1: true, cap0: true },
    ),
  );
  // đầu cánh + sharklet
  const tip = [],
    T = wingAt(16.5),
    sec = (x, y, le, c, cant, t) =>
      airfoil(0, 1, t, 0.015, n, false).map(([u, v]) => {
        const q = v * c;
        return [x - Math.sin(cant) * q, y + Math.cos(cant) * q, Z(le + u * c)];
      });
  tip.push(sec(16.5, T.y, T.le, T.c, 0, T.t));
  tip.push(sec(16.95, T.y + 0.06, T.le + 0.27, T.c - 0.1, 0.16, 0.105));
  for (const [x, y, dl, c, ca] of [
    [17.3, 0.19, 0.5, 1.42, 0.55],
    [17.55, 0.43, 0.75, 1.3, 0.95],
    [17.7, 0.8, 1.06, 1.15, 1.22],
    [17.8, 1.35, 1.5, 0.95, 1.33],
    [17.89, 1.95, 2.02, 0.74, 1.36],
    [17.95, 2.38, 2.42, 0.5, 1.36],
  ])
    tip.push(sec(x, T.y + y, T.le + dl, c, ca, 0.095));
  parts.push(loft(tip, { uv: chordUv, cap1: true }));
  return parts; // [cánh chính, đầu cánh + sharklet]
}

/** Bề mặt chuyển động: dựng ở vị trí thu, gốc dời về trục quay. */
function surface(x0, x1, a, b, n, round, hingeU, dy = 0, steps = 4) {
  const xs = spanRange(x0, x1, steps),
    g = loft(
      xs.map((x) => wingSection(x, a, b, n, round, dy)),
      { cap0: true, cap1: true, uv: (i, j, M, C) => [a + Math.abs((j / (C - 1)) * 2 - 1) * (b - a), xs[i] / 17] },
    );
  flexAttr(g);
  const P = (x) => {
    const w = wingAt(x);
    return new THREE.Vector3(x, w.y + camber(hingeU, w.m) * w.c + dy, Z(w.le + hingeU * w.c));
  };
  const p0 = P(x0),
    p1 = P(x1),
    axis = p1.clone().sub(p0).normalize();
  g.translate(-p0.x, -p0.y, -p0.z);
  return { g, origin: p0, axis, chord: wingAt((x0 + x1) / 2).c };
}

function stabSection(le0, c0, x0, y0, le1, c1, x1, y1, a, b, k, n, t = 0.11) {
  const le = lerp(le0, le1, k),
    c = lerp(c0, c1, k),
    x = lerp(x0, x1, k),
    y = lerp(y0, y1, k);
  return airfoil(a, b, t, 0, n, a > 0).map(([u, v]) => [x, y + v * c, Z(le + u * c)]);
}

function lathe(profile, segs, z0) {
  // profile [[r, z]...]
  const g = new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r, z)),
    segs,
  );
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, z0);
  return g;
}

function engineParts(hi) {
  const S = hi ? 48 : 20,
    out = {};
  const outer = [
    [0.98, 0.02],
    [1.03, -0.02],
    [1.09, 0.02],
    [1.13, 0.14],
    [1.17, 0.4],
    [1.195, 0.85],
    [1.2, 1.4],
    [1.18, 2.0],
    [1.12, 2.6],
    [1.02, 3.1],
    [0.95, 3.36],
  ];
  out.cowl = lathe(outer, S, 0);
  setUv(out.cowl, (x, y, z, u) => [u, clamp(z / COWL_LEN, 0, 1)]);
  out.lip = lathe(
    [
      [0.9, 0.24],
      [0.915, 0.12],
      [0.95, 0.03],
      [1.0, -0.035],
      [1.05, -0.02],
      [1.095, 0.03],
      [1.125, 0.13],
      [1.14, 0.22],
    ],
    S,
    0,
  );
  out.duct = lathe(
    [
      [0.95, 3.35],
      [0.9, 2.9],
      [0.89, 1.6],
      [0.87, 0.9],
      [0.885, 0.5],
      [0.9, 0.2],
    ],
    S,
    0,
  );
  out.core = lathe(
    [
      [0.02, 1.2],
      [0.62, 1.25],
      [0.66, 2.2],
      [0.66, 3.0],
      [0.6, 3.6],
      [0.5, 4.15],
      [0.47, 4.3],
    ],
    S,
    0,
  );
  out.nozzle = lathe(
    [
      [0.46, 4.3],
      [0.42, 4.0],
      [0.4, 3.6],
    ],
    S,
    0,
  );
  out.plug = lathe(
    [
      [0.36, 3.7],
      [0.34, 4.2],
      [0.22, 4.65],
      [0.08, 4.95],
      [0.001, 5.0],
    ],
    S,
    0,
  );
  // quạt 36 cánh
  const bl = [],
    nB = hi ? 36 : 18;
  for (let i = 0; i < nB; i++) {
    const a = (i / nB) * Math.PI * 2,
      rings = [];
    for (let k = 0; k <= 4; k++) {
      const r = lerp(0.26, 0.865, k / 4),
        tw = lerp(0.35, 1.05, k / 4),
        w = lerp(0.085, 0.13, k / 4) * (hi ? 1 : 1.7),
        dx = Math.sin(tw) * w,
        dz = Math.cos(tw) * w,
        b = a + 0.05 * Math.sin((k / 4) * Math.PI);
      rings.push([
        [Math.cos(b) * r - Math.sin(b) * -dx, Math.sin(b) * r + Math.cos(b) * -dx, 0.78 - dz],
        [Math.cos(b) * r - Math.sin(b) * dx, Math.sin(b) * r + Math.cos(b) * dx, 0.78 + dz],
      ]);
    }
    bl.push(loft(rings, { closed: false }));
  }
  out.fan = mergeGeometries(bl);
  out.spinner = lathe(
    [
      [0.001, 0.38],
      [0.07, 0.42],
      [0.16, 0.55],
      [0.24, 0.74],
      [0.27, 0.9],
    ],
    hi ? 28 : 12,
    0,
  );
  return out;
}

function wheelGeo(r, w, hi) {
  const t = [
    [r * 0.55, -w / 2],
    [r * 0.82, -w / 2],
    [r * 0.94, -w * 0.42],
    [r, -w * 0.22],
    [r, w * 0.22],
    [r * 0.94, w * 0.42],
    [r * 0.82, w / 2],
    [r * 0.55, w / 2],
  ];
  const a = new THREE.LatheGeometry(
    t.map(([x, y]) => new THREE.Vector2(x, y)),
    hi ? 30 : 14,
  );
  a.rotateZ(Math.PI / 2);
  const h = new THREE.LatheGeometry(
    [
      [0.001, -w * 0.34],
      [r * 0.2, -w * 0.4],
      [r * 0.5, -w * 0.28],
      [r * 0.56, -w * 0.48],
      [r * 0.56, w * 0.48],
      [r * 0.5, w * 0.28],
      [r * 0.2, w * 0.4],
      [0.001, w * 0.34],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    hi ? 24 : 10,
  );
  h.rotateZ(Math.PI / 2);
  return [a, h];
}
const cyl = (r0, r1, a, b, seg = 12) => {
  // trụ nối 2 điểm
  const A = new THREE.Vector3(...a),
    B = new THREE.Vector3(...b),
    d = B.clone().sub(A),
    g = new THREE.CylinderGeometry(r1, r0, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  const m = A.add(B).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
};

const FLEX = {
  vPars: 'attribute float aSpan; uniform float uFlex;',
  vBegin: 'transformed.y += uFlex*pow(clamp((aSpan-2.)/15.5,0.,1.2),2.);',
};

/** Ánh sáng rọi nhẹ lên thân về đêm (như đèn logo), sáng hơn ở mặt quay về phía người xem. */
const FILL = {
  key: 'fill',
  fPars: 'uniform float uFill;',
  fEmissive: 'totalEmissiveRadiance += diffuseColor.rgb*uFill*(.35+.65*abs(dot(normal,normalize(vViewPosition))));',
};

const LIVERY_KEYS = ['body', 'fin', 'belly', 'bellyDoor', 'tip', 'engine', 'engineD'];

function buildLiveryMaterials(liv, hi, uFlex, uFill) {
  const L = LIVERIES[liv] || LIVERIES.hcmut,
    tex = fuselageTexture(L, fusProfile, hi ? 4096 : 2048),
    std = (o, p = {}) => patch(new THREE.MeshStandardMaterial(o), hi ? { ...FILL, ...p, uniforms: { uFill, ...p.uniforms } } : p),
    flex = hi ? { key: 'wing', ...FLEX, uniforms: { uFlex } } : undefined;
  return {
    body: std({ map: tex.map, roughnessMap: tex.rough, roughness: 1, metalness: 0, envMapIntensity: 1 }, { key: 'body' }),
    fin:
      L.style === 'hcmut'
        ? [std({ map: finTexture(L, -1), roughness: 0.28 }), std({ map: finTexture(L, 1), roughness: 0.28 })]
        : std({ map: finTexture(L), roughness: 0.28 }),
    belly: std({ map: bellyTexture(L), roughness: 0.3 }),
    bellyDoor: std({ color: L.belly, roughness: 0.32 }),
    tip: std({ map: sharkletTexture(L), roughness: 0.3, metalness: 0.1 }, flex),
    engine: std({ map: cowlTexture(L), roughness: 0.24 }),
    engineD: std({ color: L.engine, roughness: 0.26, side: THREE.DoubleSide }),
  };
}

export function makeMaterials(liv, hi = true) {
  const wt = wingTexture(),
    uFlex = { value: 0 },
    uFill = { value: 0 },
    std = (o, p = {}) => patch(new THREE.MeshStandardMaterial(o), hi ? { ...FILL, ...p, uniforms: { uFill, ...p.uniforms } } : p),
    flex = hi ? { key: 'wing', ...FLEX, uniforms: { uFlex } } : undefined; // máy bay đỗ không cần uốn cánh
  return {
    uFlex,
    uFill,
    ...buildLiveryMaterials(liv, hi, uFlex, uFill),
    wing: std({ map: wt, roughness: 0.36, metalness: 0.25 }, flex),
    tail: std({ color: 0xd9dde0, roughness: 0.32 }),
    chrome: std({ color: 0xdfe4e8, roughness: 0.16, metalness: 1 }),
    titan: std({ color: 0x8d8479, roughness: 0.42, metalness: 0.85 }),
    dark: std({ color: 0x23272b, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }),
    fan: std({ color: 0x4a5058, roughness: 0.34, metalness: 0.85, side: THREE.DoubleSide }),
    duct: std({ color: 0x9aa0a5, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }),
    tire: std({ color: 0x17181a, roughness: 0.92 }),
    strut: std({ color: 0xc9ccce, roughness: 0.35, metalness: 0.6 }),
    white: std({ color: 0xeef0f1, roughness: 0.3 }),
    red: std({ color: 0xb3261c, roughness: 0.5 }),
  };
}

/** Các phần tĩnh không có cơ cấu: dùng cho cả máy bay chính và máy bay đỗ. */
function staticParts(hi) {
  const P = { body: [], fin: [], belly: [], tail: [], white: [], dark: [] };
  P.body.push(fuselage(hi ? 64 : 28, hi ? 0.45 : 1.2));
  // bụng giữa
  const bf = [];
  for (let i = 0; i <= 18; i++) {
    const k = i / 18,
      s = lerp(11.6, 22.6, k),
      b = Math.pow(Math.sin(k * Math.PI), 0.42),
      r = [];
    for (let j = 0; j < 24; j++) {
      const a = (j / 24) * Math.PI * 2,
        c = Math.cos(a),
        q = Math.sin(a);
      r.push([
        Math.sign(c) * Math.pow(Math.abs(c), 0.8) * (1.3 + 0.78 * b),
        AXIS_Y - 1.28 + q * (0.5 + 0.56 * b) * (q < 0 ? 1 : 0.6),
        Z(s),
      ]);
    }
    bf.push(r);
  }
  const bg = loft(bf, { cap0: true, cap1: true });
  setUv(bg, (x, y) => [0.5, clamp((y - AXIS_Y + 3) / 3, 0, 1)]);
  P.belly.push(bg);
  // đuôi đứng (phần cố định, trừ bánh lái)
  const fin = [],
    N = hi ? 8 : 4;
  for (let i = 0; i <= N; i++) {
    const k = i / N,
      le = lerp(FIN.le0, FIN.le1, k),
      c = lerp(FIN.c0, FIN.c1, k),
      y = AXIS_Y + lerp(FIN.y0, FIN.y1, k);
    fin.push(airfoil(0, 0.72, 0.1, 0, hi ? 14 : 7).map(([u, v]) => [v * c, y, Z(le + u * c)]));
  }
  const fg = loft(fin, { cap1: true });
  finUv(fg);
  P.fin.push(fg);
  const dors = [];
  for (let i = 0; i <= 10; i++) {
    const k = i / 10,
      s = lerp(26.9, 30.6, k),
      b = fusProfile(s).top,
      h = 1.22 * Math.pow(k, 2.3) + 0.02,
      w = lerp(0.03, 0.17, k);
    dors.push(
      [
        [w, -0.12],
        [w * 0.7, h * 0.55],
        [w * 0.25, h],
        [-w * 0.25, h],
        [-w * 0.7, h * 0.55],
        [-w, -0.12],
      ].map(([x, y]) => [x, AXIS_Y + b + y, Z(s)]),
    );
  }
  const dg = loft(dors, {});
  finUv(dg);
  P.fin.push(dg);
  return P;
}
/** Gán lại uv theo toạ độ đỉnh: f(x, y, z, u, v) -> [u, v]. */
function setUv(g, f) {
  const p = g.attributes.position,
    u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) u.setXY(i, ...f(p.getX(i), p.getY(i), p.getZ(i), u.getX(i), u.getY(i)));
}
/** Tách tam giác mạn trái (nhóm 0) và mạn phải (nhóm 1) trên đuôi đứng để chữ/logo hai mặt đọc xuôi. */
function splitFinSides(g) {
  const idx = g.index.array,
    p = g.attributes.position,
    left = [],
    right = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i],
      b = idx[i + 1],
      c = idx[i + 2];
    (p.getX(a) + p.getX(b) + p.getX(c) >= 0 ? right : left).push(a, b, c);
  }
  const out = new idx.constructor(left.length + right.length);
  out.set(left, 0);
  out.set(right, left.length);
  g.setIndex(new THREE.BufferAttribute(out, 1));
  g.clearGroups();
  g.addGroup(0, left.length, 0);
  g.addGroup(left.length, right.length, 1);
}

/** Đuôi đứng: chiếu ngang theo khung FIN_VIEW nên hình sơn không bị méo. */
const finUv = (g) => {
  setUv(g, (x, y, z) => [
    clamp((z + CG_FROM_NOSE - FIN_VIEW.s0) / (FIN_VIEW.s1 - FIN_VIEW.s0), 0, 1),
    clamp((y - AXIS_Y - FIN_VIEW.y0) / (FIN_VIEW.y1 - FIN_VIEW.y0), 0, 1),
  ]);
  splitFinSides(g);
};

const HT = [31.75, 4.15, 0.55, 0.92 + AXIS_Y, 35.15, 1.32, 6.22, 1.5 + AXIS_Y]; // đuôi ngang: le0,c0,x0,y0, le1,c1,x1,y1

/** Máy bay chính với toàn bộ cơ cấu chuyển động. */
export class A320Model {
  constructor(liv = 'hcmut') {
    const root = (this.root = new THREE.Group()),
      M = (this.mats = makeMaterials(liv, true));
    this.livery = LIVERIES[liv] ? liv : 'hcmut';
    this.liveryMeshes = Object.fromEntries(LIVERY_KEYS.map((k) => [k, []]));
    this.anim = {};
    const add = (g, m, parent = root, cast = true) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = cast;
      o.receiveShadow = true;
      parent.add(o);
      for (const k of LIVERY_KEYS) if (M[k] === m) this.liveryMeshes[k].push(o);
      return o;
    };
    this.fus = new THREE.Group();
    root.add(this.fus);
    const P = staticParts(true);
    add(P.body[0], M.body, this.fus);
    add(mergeGeometries(P.belly), M.belly, this.fus);
    for (const g of P.fin) add(g, M.fin, this.fus);

    // ---- Bánh lái hướng ----
    {
      const r = [];
      for (let i = 0; i <= 6; i++) {
        const k = lerp(0.03, 0.985, i / 6),
          le = lerp(FIN.le0, FIN.le1, k),
          c = lerp(FIN.c0, FIN.c1, k),
          y = AXIS_Y + lerp(FIN.y0, FIN.y1, k);
        r.push(airfoil(0.7, 1, 0.1, 0, 8, true).map(([u, v]) => [v * c, y, Z(le + u * c)]));
      }
      const g = loft(r, { cap0: true, cap1: true });
      finUv(g);
      const H = (k) =>
        new THREE.Vector3(0, AXIS_Y + lerp(FIN.y0, FIN.y1, k), Z(lerp(FIN.le0, FIN.le1, k) + 0.715 * lerp(FIN.c0, FIN.c1, k)));
      const o = H(0.03),
        ax = H(0.985).sub(o).normalize();
      g.translate(-o.x, -o.y, -o.z);
      const m = add(g, M.fin, this.fus);
      m.position.copy(o);
      this.anim.rudder = { m, ax };
    }
    // ---- Đuôi ngang (xoay cả khối theo THS) + bánh lái độ cao ----
    this.anim.elev = [];
    this.ths = new THREE.Group();
    this.ths.position.set(0, HT[3], Z(34.4));
    this.fus.add(this.ths);
    for (const side of [1, -1]) {
      const sec = (k, a, b) => stabSection(...HT, a, b, k, 12);
      let g = loft(
        [0, 0.35, 0.7, 1].map((k) => sec(k, 0, 0.71)),
        { cap0: true, cap1: true },
      );
      if (side < 0) g = mirror(g);
      g.translate(0, -HT[3], -Z(34.4));
      add(g, M.tail, this.ths);
      const tipR = loft(
        [
          sec(1, 0, 1),
          stabSection(HT[0], HT[1], HT[2], HT[3], HT[4] + 0.35, 0.75, HT[6] + 0.14, HT[7] + 0.01, 0, 1, 1, 12, 0.06),
        ],
        { cap1: true },
      );
      const tg = side < 0 ? mirror(tipR) : tipR;
      tg.translate(0, -HT[3], -Z(34.4));
      add(tg, M.tail, this.ths);
      let e = loft(
        [0.06, 0.35, 0.7, 0.98].map((k) => sec(k, 0.69, 1)),
        { cap0: true, cap1: true },
      );
      const H = (k) =>
        new THREE.Vector3(lerp(HT[2], HT[6], k), lerp(HT[3], HT[7], k), Z(lerp(HT[0], HT[4], k) + 0.71 * lerp(HT[1], HT[5], k)));
      const o = H(0.06),
        ax = H(0.98).sub(o).normalize();
      if (side < 0) {
        e = mirror(e);
        o.x *= -1;
        ax.x *= -1;
      }
      e.translate(-o.x, -o.y, -o.z);
      const m = add(e, M.tail, this.ths);
      m.position.copy(o).sub(this.ths.position);
      this.anim.elev.push({ m, ax, side });
    }

    // ---- Cánh ----
    this.wings = new THREE.Group();
    root.add(this.wings);
    wingMain(16).forEach((g, i) => {
      const wr = flexAttr(g);
      for (const q of [wr, mirror(wr)]) add(q, i ? M.tip : M.wing, this.wings);
    });
    const A = this.anim;
    A.flaps = [];
    A.slats = [];
    A.ail = [];
    A.spoil = [];
    const put = (d, side, list, extra = {}) => {
      const g = side > 0 ? d.g : mirror(d.g),
        m = add(g, M.wing, this.wings),
        o = d.origin.clone(),
        ax = d.axis.clone();
      if (side < 0) {
        o.x *= -1;
        ax.x *= -1;
      }
      m.position.copy(o);
      list.push({ m, ax, side, o, chord: d.chord, ...extra });
    };
    const F1 = surface(2.05, 6.35, 0.7, 1, 10, true, 0.74),
      F2 = surface(6.45, 13.35, 0.7, 1, 10, true, 0.74, 0, 6),
      AL = surface(13.42, 16.45, FL, 1, 8, true, 0.745);
    const S1 = surface(2.5, 5.1, 0, 0.155, 10, false, 0.06, 0.012),
      S2 = surface(6.55, 16.4, 0, 0.17, 10, false, 0.06, 0.01, 10);
    for (const side of [1, -1]) {
      put(F1, side, A.flaps);
      put(F2, side, A.flaps);
      put(AL, side, A.ail);
      put(S1, side, A.slats);
      put(S2, side, A.slats);
      for (const [i, [a, b]] of [
        [2.4, 4.6],
        [6.7, 8.2],
        [8.3, 9.8],
        [9.9, 11.5],
        [11.6, 13.2],
      ].entries()) {
        const u0 = 0.56,
          u1 = 0.735,
          r = [a, b].map((x) => {
            const w = wingAt(x),
              q = (u, h) => {
                const X = (u - 0.25) * w.c,
                  Y = (camber(u, w.m) + thick(u, w.t)) * w.c + h;
                return [x, w.y + Y * Math.cos(w.tw) - X * Math.sin(w.tw), Z(w.le + 0.25 * w.c + X)];
              };
            return [q(u0, 0.012), q(u1, 0.014), q(u1, 0.0), q(u0, -0.01)];
          });
        const g = flexAttr(loft(r, { cap0: true, cap1: true, uv: (i2, j) => [0.6 + (j % 2) * 0.1, (i2 ? b : a) / 17] })),
          o = new THREE.Vector3(...r[0][0]),
          ax = new THREE.Vector3(...r[1][0]).sub(o).normalize();
        g.translate(-o.x, -o.y, -o.z);
        put({ g, origin: o, axis: ax, chord: 1 }, side, A.spoil, { i });
      }
      // ống bao ray cánh tà
      const pods = [];
      for (const x of [4.1, 8.0, 11.7]) {
        const w = wingAt(x),
          k = x < 6 ? 1 : 0.8,
          r = [];
        for (let i = 0; i <= 10; i++) {
          const t = i / 10,
            R = Math.sin(Math.pow(t, 0.72) * Math.PI) * 0.21 * k + 0.004,
            s = w.le + w.c * 0.5 + t * (w.c * 0.36 + 1.55 * k);
          r.push(
            Array.from({ length: 10 }, (_, j) => {
              const a = (j / 10) * 6.2832;
              return [x + Math.cos(a) * R * 0.72, w.y - 0.2 * k - t * 0.22 + Math.sin(a) * R * 1.25, Z(s)];
            }),
          );
        }
        const g = flexAttr(loft(r, { uv: () => [0.5, 0.5] }));
        pods.push(side > 0 ? g : mirror(g));
      }
      const pm = add(mergeGeometries(pods), M.wing, this.wings);
      pm.name = 'pods';
    }

    // ---- Động cơ ----
    this.engines = [];
    const E = engineParts(true);
    this.ePos = new THREE.Vector3(5.75, -1.62, Z(11.55));
    // chong chóng mũi có vệt xoắn
    for (const side of [1, -1]) {
      const g = new THREE.Group();
      g.position.set(side * this.ePos.x, this.ePos.y, this.ePos.z);
      root.add(g);
      add(E.cowl, M.engine, g);
      add(E.lip, M.chrome, g);
      add(E.duct, M.duct, g);
      add(E.core, M.titan, g);
      add(E.nozzle, M.dark, g);
      add(E.plug, M.titan, g);
      const back = add(new THREE.CircleGeometry(0.89, 32), M.dark, g, false);
      back.position.z = 1.15;
      back.rotation.y = Math.PI;
      const rot = new THREE.Group();
      g.add(rot);
      const fan = add(E.fan, M.fan, rot, false);
      add(E.spinner, M.dark, rot, false);
      const sw = [];
      for (let i = 0; i < 14; i++) {
        const t = i / 13,
          a = t * 4.2,
          r = 0.05 + t * 0.2,
          z = 0.4 + t * t * 0.33;
        sw.push([
          [Math.cos(a) * r, Math.sin(a) * r, z - 0.02],
          [Math.cos(a + 0.28) * (r + 0.012), Math.sin(a + 0.28) * (r + 0.012), z - 0.02],
        ]);
      }
      const sm = add(loft(sw, { closed: false }), M.white, rot, false);
      sm.material = M.white.clone();
      sm.material.side = THREE.DoubleSide;
      sm.material.userData = {};
      patch(sm.material);
      const blur = new THREE.Mesh(
        new THREE.RingGeometry(0.26, 0.868, 48),
        patch(
          new THREE.MeshStandardMaterial({
            color: 0x3a4047,
            metalness: 0.7,
            roughness: 0.45,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
          }),
          { key: 'blur' },
        ),
      );
      blur.position.z = 0.74;
      g.add(blur);
      // cửa đảo chiều lực đẩy (4 cánh)
      const doors = [];
      for (let k = 0; k < 4; k++) {
        const piv = new THREE.Group(),
          a0 = (k * Math.PI) / 2 + Math.PI / 4;
        piv.rotation.z = a0;
        g.add(piv);
        const hinge = new THREE.Group();
        hinge.position.set(1.13, 0, 2.5);
        piv.add(hinge);
        const r = [];
        for (let i = 0; i <= 4; i++) {
          const t = i / 4,
            z = lerp(1.95, 2.95, t),
            R = lerp(1.19, 1.06, t) + 0.006;
          r.push(
            Array.from({ length: 9 }, (_, j) => {
              const a = lerp(-0.62, 0.62, j / 8);
              return [Math.cos(a) * R - 1.13, Math.sin(a) * R, z - 2.5];
            }),
          );
        }
        add(loft(r, { closed: false }), M.engineD, hinge);
        doors.push(hinge);
      }
      // giá treo
      const py = [],
        Y0 = -this.ePos.y;
      for (const [z, y0, y1, w] of [
        [0.9, 1.12, 1.26, 0.07],
        [1.8, 1.12, 1.6, 0.2],
        [2.9, 0.98, Y0 - 1.0 + 0.95, 0.24],
        [4.2, 0.72, Y0 - 0.62, 0.22],
        [5.6, 0.75, Y0 - 0.68, 0.12],
        [6.5, 0.83, Y0 - 0.72, 0.02],
      ])
        py.push([
          [w, y0, z],
          [w, y1, z],
          [w * 0.4, y1 + 0.06, z],
          [-w * 0.4, y1 + 0.06, z],
          [-w, y1, z],
          [-w, y0, z],
        ]);
      add(loft(py, { cap0: true, cap1: true }), M.white, g);
      // vây tạo xoáy
      const st = loft(
        [
          [
            [side * -0.8, 0.86, 0.9],
            [side * -0.8 - side * 0.02, 0.88, 1.9],
          ],
          [
            [side * -1.02, 1.08, 1.2],
            [side * -1.03, 1.1, 1.85],
          ],
        ],
        { closed: false },
      );
      add(st, M.engineD, g);
      this.engines.push({ g, rot, fan, blur, doors, a: 0 });
    }
    this.gear = this.buildGear(add, M);
    this.details(add, M);
  }

  /** Đổi màu sơn (livery) trực tiếp trên mô hình 3D hiện có và giải phóng texture cũ. */
  setLivery(liv) {
    if (!LIVERIES[liv] || liv === this.livery) return;
    const oldMats = this.mats;
    const next = buildLiveryMaterials(liv, true, oldMats.uFlex, oldMats.uFill);
    for (const k of LIVERY_KEYS) {
      const prev = oldMats[k];
      oldMats[k] = next[k];
      for (const o of this.liveryMeshes[k]) o.material = next[k];
      for (const m of Array.isArray(prev) ? prev : [prev]) {
        m.map?.dispose();
        m.roughnessMap?.dispose();
        m.dispose();
      }
    }
    this.livery = liv;
  }

  buildGear(add, M) {
    const out = {};
    // càng chính
    for (const [i, side] of [
      [1, -1],
      [2, 1],
    ]) {
      const G = GEAR[i].pos,
        piv = new THREE.Group();
      piv.position.set(G[0], -1.05, G[2]);
      this.root.add(piv);
      const L = G[1] + 1.05 + 0.585; // tới trục bánh
      add(
        mergeGeometries([
          cyl(0.17, 0.2, [0, -1.35, 0], [0, 0.35, 0], 16),
          cyl(0.07, 0.07, [0, -0.2, 0.05], [0, 0.15, 0.95]),
          cyl(0.06, 0.06, [0, -1.1, 0], [-side * 1.35, 0.25, 0]),
        ]),
        M.strut,
        piv,
      );
      const sl = new THREE.Group();
      piv.add(sl);
      add(
        mergeGeometries([
          cyl(0.12, 0.12, [0, L - 0.1, 0], [0, -1.1, 0], 14),
          cyl(0.09, 0.09, [-0.62, L, 0], [0.62, L, 0], 12),
          cyl(0.035, 0.035, [0, -1.2, 0.2], [0, L * 0.82, 0.42], 8),
          cyl(0.035, 0.035, [0, L, 0.16], [0, L * 0.82, 0.42], 8),
        ]),
        M.chrome,
        sl,
      );
      const wheels = [];
      const [ti, hb] = wheelGeo(0.585, 0.43, true);
      for (const k of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(k * 0.465, L, 0);
        sl.add(w);
        add(ti, M.tire, w);
        add(hb, M.strut, w);
        wheels.push(w);
      }
      const door = add(new THREE.BoxGeometry(0.05, 1.7, 1.15), M.bellyDoor, piv);
      door.position.set(side * 0.42, -0.62, 0);
      door.rotation.z = side * 0.06;
      // cửa khoang trong
      const dp = new THREE.Group();
      dp.position.set(side * 0.12, AXIS_Y - 2.32, G[2] + 0.1);
      this.root.add(dp);
      const dm = add(new THREE.BoxGeometry(1.7, 0.05, 1.9), M.bellyDoor, dp);
      dm.position.x = side * 0.86;
      out[i] = { piv, sl, wheels, side, kind: 'main', dp };
    }
    // càng mũi
    {
      const G = GEAR[0].pos,
        piv = new THREE.Group();
      piv.position.set(0, -1.15, G[2]);
      this.root.add(piv);
      const L = G[1] + 1.15 + 0.38;
      add(
        mergeGeometries([
          cyl(0.12, 0.14, [0, -1.15, 0], [0, 0.3, 0], 14),
          cyl(0.05, 0.05, [0, -0.75, 0], [-0.25, 0.1, -1.1]),
          cyl(0.05, 0.05, [0, -0.75, 0], [0.25, 0.1, -1.1]),
        ]),
        M.strut,
        piv,
      );
      const st = new THREE.Group();
      piv.add(st);
      const sl = new THREE.Group();
      st.add(sl);
      add(
        mergeGeometries([cyl(0.085, 0.085, [0, L, 0], [0, -1.0, 0], 12), cyl(0.06, 0.06, [-0.36, L, 0], [0.36, L, 0], 10)]),
        M.chrome,
        sl,
      );
      const wheels = [];
      const [ti, hb] = wheelGeo(0.38, 0.22, true);
      for (const k of [-1, 1]) {
        const w = new THREE.Group();
        w.position.set(k * 0.25, L, 0);
        sl.add(w);
        add(ti, M.tire, w);
        add(hb, M.strut, w);
        wheels.push(w);
      }
      const lamp = add(new THREE.CylinderGeometry(0.11, 0.09, 0.1, 14).rotateX(Math.PI / 2), M.chrome, st);
      lamp.position.set(0.17, -0.7, -0.16);
      const l2 = add(lamp.geometry, M.chrome, st);
      l2.position.set(-0.17, -0.7, -0.16);
      const ds = [];
      for (const k of [-1, 1]) {
        const dp = new THREE.Group();
        dp.position.set(k * 0.42, AXIS_Y - 2.0, G[2] - 0.6);
        this.root.add(dp);
        const dm = add(new THREE.BoxGeometry(0.4, 0.04, 2.1), M.bellyDoor, dp);
        dm.position.x = -k * 0.2;
        ds.push({ dp, k });
      }
      out[0] = { piv, sl, st, wheels, kind: 'nose', ds };
    }
    return out;
  }

  details(add, M) {
    const top = AXIS_Y + 2.07,
      bl = [];
    const blade = (s, h, up = 1) =>
      loft(
        [0, 1].map((k) =>
          airfoil(0, 1, 0.12, 0, 5).map(([u, v]) => [
            v * 0.35,
            (up > 0 ? top - 0.03 : AXIS_Y - 2.05) + up * k * h,
            Z(s + k * h * 0.6 + u * lerp(0.4, 0.2, k)),
          ]),
        ),
        { cap1: true },
      );
    bl.push(blade(9.5, 0.36), blade(20.5, 0.3), blade(10.8, 0.34, -1), blade(26, 0.3, -1));
    const dome = new THREE.SphereGeometry(0.5, 16, 10);
    dome.scale(0.7, 0.36, 1.9);
    dome.translate(0, top, Z(17));
    bl.push(mergeVertices(dome));
    for (const g of bl)
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    add(mergeGeometries(bl), M.white, this.fus);
    const pit = [];
    for (const [s, y, sd] of [
      [2.1, -0.75, 1],
      [2.1, -0.75, -1],
      [2.5, -0.95, 1],
    ]) {
      const p = fusProfile(s);
      pit.push(
        cyl(
          0.02,
          0.02,
          [sd * (p.w * 0.95 + 0.1), AXIS_Y + y, Z(s - 0.18)],
          [sd * (p.w * 0.95 + 0.1), AXIS_Y + y, Z(s + 0.05)],
          6,
        ),
        cyl(0.02, 0.03, [sd * p.w * 0.9, AXIS_Y + y, Z(s + 0.05)], [sd * (p.w * 0.95 + 0.1), AXIS_Y + y, Z(s + 0.05)], 6),
      );
    }
    add(mergeGeometries(pit), M.chrome, this.fus);
    const apu = add(new THREE.CircleGeometry(0.15, 16), M.dark, this.fus, false);
    apu.position.set(0, AXIS_Y + 1.16, Z(FUS_LEN) + 0.005);

    // đèn phát sáng: [x,y,z, màu, kích thước, loại]
    const T = wingAt(17.05),
      tz = Z(T.le + 0.5);
    this.lampDefs = [
      { p: [-17.2, T.y + 0.1, tz], c: [1, 0.05, 0.03], s: 0.5, k: 'nav' },
      { p: [17.2, T.y + 0.1, tz], c: [0.05, 1, 0.2], s: 0.5, k: 'nav' },
      { p: [0, AXIS_Y + 1.1, Z(37.65)], c: [1, 1, 1], s: 0.4, k: 'nav' },
      { p: [-17.3, T.y + 0.15, tz + 0.8], c: [1, 1, 1], s: 1.6, k: 'strobe' },
      { p: [17.3, T.y + 0.15, tz + 0.8], c: [1, 1, 1], s: 1.6, k: 'strobe' },
      { p: [0, AXIS_Y + 1.3, Z(37.7)], c: [1, 1, 1], s: 1.2, k: 'strobe' },
      { p: [0, top + 0.16, Z(15.4)], c: [1, 0.06, 0.03], s: 1.1, k: 'beacon' },
      { p: [0, AXIS_Y - 2.5, Z(18)], c: [1, 0.06, 0.03], s: 1.1, k: 'beacon' },
      { p: [-2.6, -1.2, Z(13.6)], c: [1, 0.96, 0.86], s: 1.5, k: 'land' },
      { p: [2.6, -1.2, Z(13.6)], c: [1, 0.96, 0.86], s: 1.5, k: 'land' },
      { p: [-0.17, -1.85, GEAR[0].pos[2] - 0.22], c: [1, 0.96, 0.86], s: 1.1, k: 'taxi' },
      { p: [0.17, -1.85, GEAR[0].pos[2] - 0.22], c: [1, 0.96, 0.86], s: 1.1, k: 'taxi' },
    ];
    const n = this.lampDefs.length,
      g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        this.lampDefs.flatMap((l) => l.p),
        3,
      ),
    );
    g.setAttribute(
      'aCol',
      new THREE.Float32BufferAttribute(
        this.lampDefs.flatMap((l) => l.c),
        3,
      ),
    );
    g.setAttribute(
      'aSize',
      new THREE.Float32BufferAttribute(
        this.lampDefs.map((l) => l.s),
        1,
      ),
    );
    g.setAttribute(
      'aFwd',
      new THREE.Float32BufferAttribute(
        this.lampDefs.map((l) => (l.k === 'land' || l.k === 'taxi' ? 1 : 0)),
        1,
      ),
    );
    this.lampI = new THREE.BufferAttribute(new Float32Array(n), 1);
    this.lampI.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aI', this.lampI);
    this.lampMat = new THREE.ShaderMaterial({
      uniforms: { uH: { value: 1000 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aCol; attribute float aSize; attribute float aI; attribute float aFwd; varying vec3 vC; uniform float uH;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); float d = length(mv.xyz); vec3 f = normalize((modelViewMatrix*vec4(0.,0.,-1.,0.)).xyz); float k = mix(1., pow(max(dot(normalize(-mv.xyz),f),0.),6.)*3., aFwd);
        float px = aSize*uH/d; gl_PointSize = clamp(px*(1.+k*aFwd*1.5),aI*k>.01?3.:0.,150.); vC = aCol*aI*k*min(1.,px/2.+.3); gl_Position = projectionMatrix*mv; gl_Position.z -= .0005*gl_Position.w; if(aI*k<.002) gl_Position = vec4(2.); }`,
      fragmentShader:
        'varying vec3 vC; void main(){ float r = length(gl_PointCoord-.5)*2.; if(r>1.) discard; gl_FragColor = vec4(vC*(exp(-r*r*14.)*6.+exp(-r*4.)*.55*(1.-r)),1.); }',
    });
    this.lamps = new THREE.Points(g, this.lampMat);
    this.lamps.frustumCulled = false;
    this.lamps.renderOrder = 60;
    this.root.add(this.lamps);
    // đèn pha chiếu mặt đất
    this.spot = new THREE.SpotLight(0xfff2dc, 0, 420, 0.34, 0.7, 1.1);
    this.spot.position.set(0, -1.1, -4);
    this.spot.target.position.set(0, -13, -95);
    this.rig = new THREE.Group();
    this.rig.add(this.spot, this.spot.target); // tách riêng để vẫn chiếu sáng khi ngồi trong buồng lái
  }

  /** Đồng bộ mô hình với trạng thái mô phỏng. */
  update(ac, dt, time, lights, heightPx, night) {
    const s = ac.surf,
      A = this.anim,
      d = ac.d;
    this.root.position.copy(ac.pos);
    this.root.quaternion.copy(ac.quat);
    const set = (o, ang) => o.m.quaternion.setFromAxisAngle(o.ax, ang);
    set(A.rudder, s.rud); // xoay quanh trục đứng
    this.ths.rotation.x = -s.ths * 0.6;
    for (const e of A.elev) set(e, -e.side * s.elev);
    const fd = s.flap / 35;
    for (const f of A.flaps) {
      f.m.position.copy(f.o);
      const ext = Math.pow(fd, 0.6);
      f.m.position.z += f.chord * 0.145 * ext;
      f.m.position.y -= f.chord * 0.052 * fd + 0.02 * ext;
      set(f, f.side * s.flap * DEG);
    }
    const sd = s.slat / 27;
    for (const q of A.slats) {
      q.m.position.copy(q.o);
      q.m.position.z -= q.chord * 0.072 * sd;
      q.m.position.y -= q.chord * 0.05 * sd;
      set(q, -q.side * s.slat * DEG * 0.85);
    }
    for (const a of A.ail) set(a, a.side * (-a.side * s.ail + (s.flap > 2 ? 5 * DEG : 0)));
    for (const p of A.spoil) {
      const roll = p.i > 0 ? clamp((p.side * s.ail) / (25 * DEG) - 0.25, 0, 1) * 0.5 : 0,
        v = Math.max(s.spoiler * (p.i === 0 && !ac.onGround ? 0.1 : 1), ac.onGround ? 0 : roll);
      set(p, -p.side * v * 48 * DEG);
    }
    // uốn cánh theo lực nâng
    const lift = clamp(d.nz, -0.5, 2.5) * (ac.onGround ? smoothstep(40, 145, d.ias) * 0.8 : 1);
    this.mats.uFlex.value += (lift * 1.15 - 0.25 - this.mats.uFlex.value) * Math.min(1, dt * 4);
    const fy = this.mats.uFlex.value * Math.pow(3.75 / 15.5, 2);
    ac.engines.forEach((e, i) => {
      const m = this.engines[1 - i]; // [0] = phải trong mảng dựng, động cơ 0 = trái
      m.g.position.y = this.ePos.y + fy;
      m.a += ((e.n1 * 0.01 * 5000) / 60) * 6.283 * dt * 0.25;
      m.rot.rotation.z = m.a % 6.2832;
      const b = smoothstep(16, 45, e.n1);
      m.blur.material.opacity = b * 0.72;
      m.blur.visible = b > 0.01;
      for (const dr of m.doors) dr.rotation.y = -e.reverse * 0.95;
    });
    // càng
    const gp = ac.gearPos;
    for (const i of [0, 1, 2]) {
      const g = this.gear[i],
        sg = ac.gear[i],
        k = smoothstep(0.12, 0.92, gp),
        vis = gp > 0.05;
      g.piv.visible = vis;
      if (g.kind === 'main') {
        g.piv.rotation.z = g.side * -(1 - k) * 82 * DEG;
        const open = smoothstep(0.0, 0.15, gp) * (1 - smoothstep(0.9, 1, gp));
        g.dp.rotation.z = g.side * -open * 80 * DEG;
      } else {
        g.piv.rotation.x = (1 - k) * 88 * DEG;
        g.st.rotation.y = -sg.steerAngle * k;
        const open = smoothstep(0, 0.12, gp);
        for (const q of g.ds) q.dp.rotation.z = q.k * open * 86 * DEG;
      }
      g.comp = lerp(g.comp ?? 0, sg.comp, Math.min(1, dt * 20));
      g.sl.position.y = g.comp;
      g.wa = (g.wa || 0) + sg.spin * (g.kind === 'main' ? 1 : 1.5) * dt;
      for (const w of g.wheels) w.rotation.x = -(g.wa % 6.2832);
    }
    // đèn
    const st = time % 1.2,
      bc = time % 1.05,
      I = {
        nav: lights.nav ? 0.55 : 0,
        strobe: lights.strobe && (st < 0.05 || (st > 0.16 && st < 0.21)) ? 5 : 0,
        beacon: lights.beacon && bc < 0.12 ? 2.6 : 0,
        land: lights.land ? 1.2 : 0,
        taxi: lights.taxi && gp > 0.9 ? 1 : 0,
      };
    const day = lerp(0.5, 1, night);
    this.lampDefs.forEach((l, i) => {
      this.lampI.array[i] = I[l.k] * day;
    });
    this.lampI.needsUpdate = true;
    this.lampMat.uniforms.uH.value = heightPx;
    this.spot.intensity =
      (lights.land ? 420 : 0) * smoothstep(0.05, 0.6, night) + (lights.taxi && gp > 0.9 ? 130 : 0) * smoothstep(0.05, 0.6, night);
  }
}

/** Bản gộp ít đa giác cho máy bay đỗ: trả về mảng {geo, mat}. */
export function parkedParts(liv) {
  const M = makeMaterials(liv, false),
    P = staticParts(false),
    L = [];
  const push = (list, mat, post = null) => {
    if (list.length) {
      const geo = mergeGeometries(
        list.map((g) => {
          const q = g.clone();
          q.clearGroups();
          for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
          return q.index ? q : mergeVertices(q);
        }),
      );
      if (post) post(geo);
      L.push({ geo, mat });
    }
  };
  push(P.body, M.body);
  const r = [];
  for (let i = 0; i <= 3; i++) {
    const k = i / 3,
      le = lerp(FIN.le0, FIN.le1, k),
      c = lerp(FIN.c0, FIN.c1, k),
      y = AXIS_Y + lerp(FIN.y0, FIN.y1, k);
    r.push(airfoil(0.68, 1, 0.1, 0, 4).map(([u, v]) => [v * c, y, Z(le + u * c)]));
  }
  const rg = loft(r, { cap1: true });
  finUv(rg);
  push([...P.fin, rg], M.fin, splitFinSides);
  const wing = (() => {
    const xs = [1.2, 3.5, 6.4, 10, 14, 16.5];
    return [
      loft(
        xs.map((x) => wingSection(x, 0, 1, 7, false)),
        { cap1: true, uv: (i, j, A, C) => [Math.abs((j / (C - 1)) * 2 - 1), xs[i] / 17] },
      ),
    ];
  })();
  const T = wingAt(16.5),
    shark = loft(
      [
        [16.5, 0, 0, 1.6, 0],
        [17.35, 0.22, 0.55, 1.4, 0.6],
        [17.75, 0.9, 1.2, 1.1, 1.25],
        [17.95, 2.38, 2.42, 0.5, 1.36],
      ].map(([x, y, dl, c, ca]) =>
        airfoil(0, 1, 0.1, 0.01, 5).map(([u, v]) => [
          x - Math.sin(ca) * v * c,
          T.y + y + Math.cos(ca) * v * c,
          Z(T.le + dl + u * c),
        ]),
      ),
      { cap1: true, uv: chordUv },
    );
  const ht = loft(
    [0, 0.5, 1].map((k) => stabSection(...HT, 0, 1, k, 6)),
    { cap1: true },
  );
  push(
    [...wing, ht].flatMap((g) => [g, mirror(g)]),
    M.wing,
  );
  push([shark, mirror(shark)], M.tip);
  push(P.belly, M.belly);
  const E = engineParts(false),
    at = (g, s) => g.clone().translate(s * 5.75, -1.62, Z(11.55)),
    both = (g) => [at(g, 1), at(g, -1)];
  push(both(E.cowl), M.engine);
  push([...both(E.lip), ...both(E.core), ...both(E.plug)], M.chrome);
  push([...both(E.duct), ...both(E.fan), ...both(E.spinner)], M.fan);
  const gear = [],
    wh = [];
  for (const G of GEAR) {
    const R = G.steer ? 0.38 : 0.585,
      y = G.pos[1] + R + 0.22,
      [t] = wheelGeo(R, G.steer ? 0.22 : 0.43, false);
    gear.push(cyl(0.13, 0.15, [G.pos[0], y, G.pos[2]], [G.pos[0], -0.9, G.pos[2]], 8));
    for (const k of [-1, 1]) wh.push(t.clone().translate(G.pos[0] + k * (G.steer ? 0.25 : 0.465), y, G.pos[2]));
  }
  for (const s of [1, -1])
    gear.push(
      loft(
        [
          [0.9, 1.12, 1.3, 0.07],
          [2.9, 0.98, 1.6, 0.24],
          [5.6, 0.75, 0.95, 0.1],
        ].map(([z, a, b, w]) => [
          [w, a, z],
          [w, b, z],
          [-w, b, z],
          [-w, a, z],
        ]),
        { cap0: true, cap1: true },
      ).translate(s * 5.75, -1.62, Z(11.55)),
    );
  push(gear, M.strut);
  push(wh, M.tire);
  return L;
}

/** Đặt máy bay đỗ vào các bến. stands: [{x,z,hdg}] */
export function parkedAircraft(stands) {
  const g = new THREE.Group(),
    kinds = ['blue', 'green', 'main', 'gold'],
    m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0),
    one = new THREE.Vector3(1, 1, 1);
  kinds.forEach((k, ki) => {
    const list = stands.filter((_, i) => i % kinds.length === ki);
    if (!list.length) return;
    for (const { geo, mat } of parkedParts(k)) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      im.castShadow = im.receiveShadow = true;
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, -s.hdg);
        im.setMatrixAt(i, m4.compose(new THREE.Vector3(s.x - Math.sin(s.hdg) * 12, 3.38, s.z + Math.cos(s.hdg) * 12), q, one));
      });
      im.computeBoundingSphere();
      g.add(im);
    }
  });
  return g;
}
