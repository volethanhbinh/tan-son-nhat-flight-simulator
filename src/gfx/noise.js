import * as THREE from 'three';

/** Bộ sinh số ngẫu nhiên có hạt giống. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise 2D lặp được, n ô mỗi cạnh. */
function valueGrid(n, rand) {
  const g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return (x, y) => {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    let fx = x - xi,
      fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const X0 = ((xi % n) + n) % n,
      X1 = (X0 + 1) % n,
      Y0 = (((yi % n) + n) % n) * n,
      Y1 = ((((yi + 1) % n) + n) % n) * n;
    const a = g[X0 + Y0] * (1 - fx) + g[X1 + Y0] * fx,
      b = g[X0 + Y1] * (1 - fx) + g[X1 + Y1] * fx;
    return a * (1 - fy) + b * fy;
  };
}
export function fbm2(size, baseCells, octaves, seed) {
  const rand = rng(seed),
    out = new Float32Array(size * size);
  let amp = 1,
    tot = 0;
  for (let o = 0; o < octaves; o++) {
    const n = baseCells << o,
      f = valueGrid(n, rand),
      s = n / size;
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) out[i] += f(x * s, y * s) * amp;
    tot += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
/** Worley 2D lặp được (khoảng cách tới điểm gần nhất, 0..1). */
function worley2(size, cells, seed) {
  const rand = rng(seed),
    px = new Float32Array(cells * cells),
    py = new Float32Array(cells * cells),
    out = new Float32Array(size * size);
  for (let i = 0; i < px.length; i++) {
    px[i] = rand();
    py[i] = rand();
  }
  for (let y = 0, i = 0; y < size; y++)
    for (let x = 0; x < size; x++, i++) {
      const u = (x / size) * cells,
        v = (y / size) * cells,
        cx = Math.floor(u),
        cy = Math.floor(v);
      let m = 9;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const k = ((cx + a + cells) % cells) + ((cy + b + cells) % cells) * cells;
          const dx = cx + a + px[k] - u,
            dy = cy + b + py[k] - v,
            d = dx * dx + dy * dy;
          if (d < m) m = d;
        }
      out[i] = Math.min(1, Math.sqrt(m));
    }
  return out;
}
/** Cân bằng phân bố về đều 0..1 để độ phủ mây đúng tỉ lệ. */
function equalize(a) {
  const N = 4096,
    h = new Uint32Array(N);
  let lo = Infinity,
    hi = -Infinity;
  for (const v of a) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const s = (N - 1) / (hi - lo);
  for (const v of a) h[((v - lo) * s) | 0]++;
  const c = new Float32Array(N);
  let t = 0;
  for (let i = 0; i < N; i++) {
    t += h[i];
    c[i] = t / a.length;
  }
  for (let i = 0; i < a.length; i++) a[i] = c[((a[i] - lo) * s) | 0];
  return a;
}

/** Bản đồ thời tiết: R = cụm mây, G = biến thiên lớn, B = chi tiết. */
export function makeWeatherMap() {
  const S = 512,
    p = fbm2(S, 5, 5, 11),
    w = worley2(S, 14, 5),
    w2 = worley2(S, 34, 9),
    g = equalize(fbm2(S, 4, 6, 77)),
    b = equalize(fbm2(S, 12, 5, 31));
  const r = new Float32Array(S * S);
  for (let i = 0; i < r.length; i++) r[i] = p[i] * 0.9 + (1 - w[i]) * 0.36 + (1 - w2[i]) * 0.14;
  equalize(r);
  const d = new Uint8Array(S * S * 4);
  for (let i = 0; i < r.length; i++) {
    d[i * 4] = r[i] * 255;
    d[i * 4 + 1] = g[i] * 255;
    d[i * 4 + 2] = b[i] * 255;
    d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Nhiễu 3D kiểu Worley-FBM lặp được cho mây thể tích. */
export function makeCloudNoise(size = 48) {
  const out = new Uint16Array(size ** 3),
    acc = new Float32Array(size ** 3);
  let amp = 0.6;
  for (const [cells, seed] of [
    [4, 3],
    [8, 8],
    [16, 21],
  ]) {
    const rand = rng(seed),
      P = new Float32Array(cells ** 3 * 3);
    for (let i = 0; i < P.length; i++) P[i] = rand();
    for (let z = 0, i = 0; z < size; z++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++, i++) {
          const u = (x / size) * cells,
            v = (y / size) * cells,
            w = (z / size) * cells;
          const cx = u | 0,
            cy = v | 0,
            cz = w | 0;
          let m = 9;
          for (let c = -1; c <= 1; c++) {
            const Z = ((cz + c + cells) % cells) * cells * cells;
            for (let b = -1; b <= 1; b++) {
              const Y = ((cy + b + cells) % cells) * cells;
              for (let a = -1; a <= 1; a++) {
                const k = (((cx + a + cells) % cells) + Y + Z) * 3;
                const dx = cx + a + P[k] - u,
                  dy = cy + b + P[k + 1] - v,
                  dz = cz + c + P[k + 2] - w,
                  d = dx * dx + dy * dy + dz * dz;
                if (d < m) m = d;
              }
            }
          }
          acc[i] += (1 - Math.min(1, Math.sqrt(m))) * amp;
        }
    amp *= 0.5;
  }
  let lo = 9,
    hi = -9;
  for (const v of acc) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  for (let i = 0; i < acc.length; i++) out[i] = THREE.DataUtils.toHalfFloat((acc[i] - lo) / (hi - lo));
  const t = new THREE.Data3DTexture(out, size, size, size);
  t.format = THREE.RedFormat;
  t.type = THREE.HalfFloatType;
  t.unpackAlignment = 2;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
