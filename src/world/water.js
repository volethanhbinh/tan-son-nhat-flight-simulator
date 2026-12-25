// Mặt nước, dùng chung cho vật lý và cảnh báo. Không phụ thuộc đồ hoạ, chạy được trong Node.
// Quanh sân bay: sông, hồ, biển lấy đúng các đa giác đang vẽ (city.binz), đánh dấu sẵn lên lưới ô vuông.
// Nơi khác: hồ lớn và biển của cả nước (VN/water.binz). Sông ở xa sân bay thì không có.

export const SEA_K = 300; // số ô mặt nạ biển trên một độ (khoảng 370 m)
const FINE = 10, // cạnh ô đánh dấu sông hồ (m)
  WIDE = 40; // cạnh ô đánh dấu biển
const BOX = { s: 8, w: 102, n: 24, e: 110 };

/** Gói hồ và mặt nạ biển: phần đầu JSON, toạ độ (1e-5 độ, hiệu với điểm trước), chỉ số tam giác, bit biển. */
export function packWater({ lakes, sea, w, h }) {
  const pts = [],
    idx = [],
    meta = [];
  for (const l of lakes) {
    let [x, y] = [0, 0];
    for (const r of l.rings)
      for (const [a, b] of r) {
        pts.push(a - x, b - y);
        [x, y] = [a, b];
      }
    idx.push(...l.tris);
    meta.push({ n: l.name, y: l.level, a: Math.round(l.km2 * 10) / 10, r: l.rings.map((r) => r.length), t: l.tris.length });
  }
  const bits = new Uint8Array(Math.ceil((w * h) / 8));
  for (let i = 0; i < sea.length; i++) if (sea[i]) bits[i >> 3] |= 1 << (i & 7);
  let head = JSON.stringify({ w, h, pts: pts.length, idx: idx.length, lakes: meta });
  let hb = new TextEncoder().encode(head);
  const pad = (4 - (hb.length % 4)) % 4;
  hb = new TextEncoder().encode(head + ' '.repeat(pad));
  const out = new Uint8Array(4 + hb.length + (pts.length + idx.length) * 4 + bits.length);
  new DataView(out.buffer).setUint32(0, hb.length, true);
  out.set(hb, 4);
  out.set(new Uint8Array(Int32Array.from(pts).buffer), 4 + hb.length);
  out.set(new Uint8Array(Uint32Array.from(idx).buffer), 4 + hb.length + pts.length * 4);
  out.set(bits, 4 + hb.length + (pts.length + idx.length) * 4);
  return out;
}
export function unpackWater(src) {
  const b = src.byteOffset % 4 ? src.slice() : src,
    n = new DataView(b.buffer, b.byteOffset).getUint32(0, true),
    m = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))),
    o = b.byteOffset + 4 + n,
    pts = new Int32Array(b.buffer, o, m.pts),
    idx = new Uint32Array(b.buffer, o + m.pts * 4, m.idx);
  let p = 0,
    t = 0;
  const lakes = m.lakes.map((l) => {
    let x = 0,
      y = 0;
    const rings = l.r.map((k) => {
      const r = new Float64Array(k * 2);
      for (let i = 0; i < k * 2; i += 2) {
        r[i] = (x += pts[p++]) / 1e5;
        r[i + 1] = (y += pts[p++]) / 1e5;
      }
      return r; // kinh độ, vĩ độ xen kẽ
    });
    const box = { w: 1e9, e: -1e9, s: 1e9, n: -1e9 };
    for (let i = 0; i < rings[0].length; i += 2) {
      box.w = Math.min(box.w, rings[0][i]);
      box.e = Math.max(box.e, rings[0][i]);
      box.s = Math.min(box.s, rings[0][i + 1]);
      box.n = Math.max(box.n, rings[0][i + 1]);
    }
    return { name: l.n, level: l.y, km2: l.a, rings, box, tris: idx.subarray(t, (t += l.t)) };
  });
  return { lakes, w: m.w, h: m.h, sea: b.subarray(4 + n + (m.pts + m.idx) * 4) };
}
/** Điểm (kinh độ, vĩ độ) có nằm trên mặt hồ không; đảo là vòng trong. */
export function inLake({ box, rings }, lon, lat) {
  if (lon < box.w || lon > box.e || lat < box.s || lat > box.n) return false;
  let c = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
      if (r[i + 1] > lat !== r[j + 1] > lat && lon < ((r[j] - r[i]) * (lat - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c;
  return c;
}

/** Lưới bit đánh dấu các ô có tâm nằm trong tam giác. */
export class Mask {
  constructor(half, cell) {
    this.half = half;
    this.cell = cell;
    this.n = Math.ceil((half * 2) / cell);
    this.row = Math.ceil(this.n / 8);
    this.b = new Uint8Array(this.row * this.n);
  }
  fill(p, ix) {
    const { half: H, cell: C, n } = this;
    for (let t = 0; t < ix.length; t += 3) {
      const ax = p[ix[t] * 2],
        az = p[ix[t] * 2 + 1],
        bx = p[ix[t + 1] * 2],
        bz = p[ix[t + 1] * 2 + 1],
        cx = p[ix[t + 2] * 2],
        cz = p[ix[t + 2] * 2 + 1],
        j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) + H) / C - 0.5)),
        j1 = Math.min(n - 1, Math.floor((Math.max(az, bz, cz) + H) / C - 0.5));
      for (let j = j0; j <= j1; j++) {
        const z = (j + 0.5) * C - H;
        let lo = Infinity,
          hi = -Infinity;
        const cut = (x0, z0, x1, z1) => {
          if (z0 <= z === z1 <= z) return;
          const x = x0 + ((x1 - x0) * (z - z0)) / (z1 - z0);
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        };
        cut(ax, az, bx, bz);
        cut(bx, bz, cx, cz);
        cut(cx, cz, ax, az);
        this.span(j, Math.max(0, Math.ceil((lo + H) / C - 0.5)), Math.min(n - 1, Math.floor((hi + H) / C - 0.5)));
      }
    }
    return this;
  }
  span(j, a, b) {
    const o = j * this.row;
    for (; a <= b && a & 7; a++) this.b[o + (a >> 3)] |= 1 << (a & 7);
    for (; a + 7 <= b; a += 8) this.b[o + (a >> 3)] = 255;
    for (; a <= b; a++) this.b[o + (a >> 3)] |= 1 << (a & 7);
  }
  at(x, z) {
    const i = Math.floor((x + this.half) / this.cell),
      j = Math.floor((z + this.half) / this.cell);
    return i >= 0 && j >= 0 && i < this.n && j < this.n && (this.b[j * this.row + (i >> 3)] >> (i & 7) & 1) === 1;
  }
}
const extent = (p) => {
  let m = 0;
  for (let i = 0; i < p.length; i++) m = Math.max(m, Math.abs(p[i]));
  return m;
};

export class Water {
  constructor(terrain) {
    this.terrain = terrain;
    this.near = new Map(); // ICAO -> { site, m: sông hồ, sea: biển | null }
    this.country = null;
  }
  /** city: dữ liệu city.binz của sân bay. */
  setNear(site, city) {
    if (this.near.has(site.icao)) return;
    const has = city.waterIdx?.length;
    this.near.set(site.icao, {
      site,
      m: has ? new Mask(extent(city.waterPts) + FINE, FINE).fill(city.waterPts, city.waterIdx) : null,
      sea: city.seaIdx?.length ? new Mask(extent(city.seaPts), WIDE).fill(city.seaPts, city.seaIdx) : null,
    });
  }
  setCountry(data) {
    this.country = data;
  }
  /**
   * Mặt nước tại (x, z) theo gốc hiện hành: { y, kind: 'sông' | 'biển' | 'hồ', name } hoặc null nếu là đất.
   * Đối tượng trả về được dùng lại ở lần gọi sau.
   */
  at(x, z) {
    const { terrain: T } = this,
      { frame } = T,
      sea = T.on ? -frame.elev : 0; // mặt đất phẳng thì biển cũng vẽ ở y = 0
    let local = false;
    for (const g of this.near.values()) {
      const lx = ((x - g.site.off.x) * g.site.frame.kx) / frame.kx,
        lz = z - g.site.off.z;
      if (g.m?.at(lx, lz)) return this.out(T.heightAt(x, z), 'sông', '');
      if (g.sea && Math.max(Math.abs(lx), Math.abs(lz)) < g.sea.half) {
        if (g.sea.at(lx, lz)) return T.heightAt(x, z) > sea + 0.6 ? null : this.out(sea, 'biển', '');
        local = true; // bờ biển quanh sân này đã có đường chính xác
      }
    }
    const c = this.country;
    if (!c) return null;
    const { lat, lon } = frame.toGeo(x, z);
    for (const l of c.lakes) if (inLake(l, lon, lat)) return this.out(T.on ? l.level - frame.elev : 0, 'hồ', l.name);
    if (local) return null;
    if (lon >= BOX.e || lat < BOX.s) return this.out(sea, 'biển', '');
    if (lon < BOX.w || lat >= BOX.n) return null;
    const q = Math.floor((BOX.n - lat) * SEA_K) * c.w + Math.floor((lon - BOX.w) * SEA_K);
    return (c.sea[q >> 3] >> (q & 7)) & 1 ? this.out(sea, 'biển', '') : null;
  }
  out(y, kind, name) {
    const o = (this._o ||= {});
    o.y = y;
    o.kind = kind;
    o.name = name;
    return o;
  }
}

/** Tải file hồ và biển cả nước (nén gzip). */
export async function loadWater(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không tải được dữ liệu mặt nước');
  let b = new Uint8Array(await res.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b)
    b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return unpackWater(b);
}
