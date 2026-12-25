// Độ cao mặt đất, dùng chung cho vật lý, cảnh báo và hình vẽ. Không phụ thuộc đồ hoạ, chạy được trong Node.
// Hai lưới: quanh từng sân bay (ô 100 m, theo hệ riêng của sân bay) và cả nước (ô 1/120 độ, khoảng 900 m).
// Giá trị lưu là số nguyên, đơn vị 0,1 m trên mực nước biển.

/** Vùng của lưới cả nước (độ). */
export const DEM_BOX = { s: 8, w: 102, n: 24, e: 110 };
export const DEM_CELL = 100; // cạnh ô của lưới quanh sân bay (m)
/** Lưới quanh sân bay nhường dần cho lưới cả nước trong khoảng này (tỉ lệ nửa cạnh). */
export const EDGE = [0.85, 0.99];
/** Nơi không có lưới riêng: bán kính phẳng ngang mặt sân, và nơi trở về địa hình thật (m). */
const PAD = [3000, 7000];

const smooth = (a, b, v) => ((v = Math.min(1, Math.max(0, (v - a) / (b - a)))), v * v * (3 - 2 * v));

/** Gói lưới thành byte: mỗi số trừ đi giá trị đoán từ ba ô bên cạnh, tách byte cao và thấp để nén tốt. */
export function packDem({ w, h, d }) {
  const n = w * h,
    b = new Uint8Array(8 + n * 2);
  new DataView(b.buffer).setUint32(0, 0x44454d31);
  new DataView(b.buffer).setUint16(4, w, true);
  new DataView(b.buffer).setUint16(6, h, true);
  for (let j = 0, i = 0; j < h; j++)
    for (let k = 0; k < w; k++, i++) {
      const l = k ? d[i - 1] : 0,
        u = j ? d[i - w] : 0,
        q = k && j ? d[i - w - 1] : 0,
        v = d[i] - (l + u - q),
        z = (v << 1) ^ (v >> 31);
      b[8 + i] = z & 255;
      b[8 + n + i] = (z >> 8) & 255;
    }
  return b;
}
export function unpackDem(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) !== 0x44454d31) throw new Error('Dữ liệu độ cao không đúng định dạng');
  const w = v.getUint16(4, true),
    h = v.getUint16(6, true),
    n = w * h,
    d = new Int16Array(n);
  for (let j = 0, i = 0; j < h; j++)
    for (let k = 0; k < w; k++, i++) {
      const z = b[8 + i] | (b[8 + n + i] << 8);
      d[i] = ((z >>> 1) ^ -(z & 1)) + (k ? d[i - 1] : 0) + (j ? d[i - w] : 0) - (k && j ? d[i - w - 1] : 0);
    }
  return { w, h, d };
}

/** Lấy độ cao (m) tại toạ độ lưới u, v. Mỗi ô chia hai tam giác theo cùng đường chéo với hình vẽ, nên bánh xe chạm đúng mặt đất nhìn thấy. */
export function sampleDem({ w, h, d }, u, v) {
  u = Math.min(w - 1.001, Math.max(0, u));
  v = Math.min(h - 1.001, Math.max(0, v));
  const i = Math.floor(u),
    j = Math.floor(v),
    x = u - i,
    y = v - j,
    k = j * w + i,
    b = d[k + 1],
    c = d[k + w];
  if (x + y <= 1) {
    const a = d[k];
    return (a + (b - a) * x + (c - a) * y) / 10;
  }
  const e = d[k + w + 1];
  return (e + (c - e) * (1 - x) + (b - e) * (1 - y)) / 10;
}

export class Terrain {
  /** airports: danh bạ Airports; vị trí site.off của nó luôn theo gốc hiện hành. */
  constructor(airports) {
    this.airports = airports;
    this.near = new Map(); // ICAO -> lưới, kèm site
    this.country = null;
    this.frame = null;
    this.map = { kx: 0, kz: 0, ox: 0, oz: 0 };
    /** Tắt: mặt đất phẳng ở y = 0, như khi bay quanh Tân Sơn Nhất. */
    this.on = false;
  }
  setNear(icao, grid) {
    this.near.set(icao, { ...grid, site: this.airports.get(icao), half: (grid.w * DEM_CELL) / 2 });
  }
  /** Nhận lưới cả nước và san phẳng quanh mọi sân bay, để đường băng ở đâu cũng khớp mặt đất. */
  setCountry(grid) {
    const { s, w, n, e } = DEM_BOX,
      cx = grid.w / (e - w),
      cz = grid.h / (n - s);
    for (const site of this.airports.list) {
      const [r0, r1] = site.rec.terrain?.flat || PAD,
        f = site.frame,
        at = (la, lo) => [(lo - w) * cx - 0.5, (n - la) * cz - 0.5],
        a = f.toGeo(-r1, -r1),
        b = f.toGeo(r1, r1),
        [i0, j0] = at(a.lat, a.lon),
        [i1, j1] = at(b.lat, b.lon);
      for (let j = Math.max(0, Math.floor(j0)); j <= Math.min(grid.h - 1, Math.ceil(j1)); j++)
        for (let i = Math.max(0, Math.floor(i0)); i <= Math.min(grid.w - 1, Math.ceil(i1)); i++) {
          const p = f.toLocal(n - (j + 0.5) / cz, w + (i + 0.5) / cx),
            k = smooth(r0, r1, Math.hypot(p.x, p.z)),
            q = j * grid.w + i;
          if (k < 1) grid.d[q] = Math.round(site.elev * 10 + (grid.d[q] - site.elev * 10) * k);
        }
    }
    this.country = grid;
    if (this.frame) this.place(this.frame);
  }
  /** Gọi mỗi khi đổi gốc toạ độ. */
  place(frame) {
    this.frame = frame;
    const g = this.country;
    if (!g) return;
    const { s, w, n, e } = DEM_BOX,
      a = frame.toLocal(n, w), // góc tây bắc
      kx = g.w / (e - w) / frame.kx,
      kz = g.h / (n - s) / frame.kz;
    this.map = { kx, kz, ox: -a.x * kx - 0.5, oz: -a.z * kz - 0.5 };
  }
  /** Độ cao mặt đất (m, theo y của gốc hiện hành). */
  heightAt(x, z) {
    if (!this.on) return 0;
    const { elev, kx } = this.frame;
    let best = null,
      w = 0,
      u = 0;
    for (const g of this.near.values()) {
      // mét theo kinh độ ở gốc hiện hành và ở sân bay hơi khác nhau
      const lx = ((x - g.site.off.x) * g.site.frame.kx) / kx,
        e = Math.max(Math.abs(lx), Math.abs(z - g.site.off.z)) / g.half;
      if (e >= EDGE[1]) continue;
      const k = 1 - smooth(EDGE[0], EDGE[1], e);
      if (k > w) {
        w = k;
        u = lx;
        best = g;
      }
    }
    const n = best ? sampleDem(best, (u + best.half) / DEM_CELL, (z - best.site.off.z + best.half) / DEM_CELL) : 0;
    if (w === 1) return n - elev;
    const m = this.map,
      c = this.country ? sampleDem(this.country, x * m.kx + m.ox, z * m.kz + m.oz) : elev;
    return c + (n - c) * w - elev;
  }
  /** Độ cao theo hệ riêng của một sân bay (m so với mặt sân), dùng khi dựng cảnh. Chỉ xét lưới của chính sân đó. */
  localAt(icao, x, z) {
    const g = this.near.get(icao);
    return g ? sampleDem(g, (x + g.half) / DEM_CELL, (z + g.half) / DEM_CELL) - g.site.elev : 0;
  }
  /** Điểm cao nhất trên đoạn thẳng, lấy mẫu mỗi step mét. */
  maxAlong(x0, z0, x1, z1, step = 200) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
    let m = -1e9;
    for (let i = 0; i <= n; i++) m = Math.max(m, this.heightAt(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n));
    return m;
  }
}

/** Tải một file lưới độ cao (nén gzip). */
export async function loadDem(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không tải được dữ liệu độ cao');
  let b = new Uint8Array(await res.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b)
    b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  return unpackDem(b);
}
