// Phần dùng chung của hai công cụ độ cao: đọc GeoTIFF của Copernicus DEM và lấy mẫu theo vĩ độ, kinh độ.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const DEM_CACHE = path.resolve('.cache/DEM');
/** Nửa cạnh vùng địa hình riêng của mỗi sân bay (m), bằng vùng ảnh vệ tinh lớn. */
export const NEAR_HALF = 51200;
/** Vùng địa hình cả nước (độ, chẵn). Ngoài vùng này coi là biển. */
export const COUNTRY_BOX = { s: 8, w: 102, n: 24, e: 110 };

const two = (v, n) => String(v).padStart(n, '0');
export const tileName = (lat, lon) => `Copernicus_DSM_COG_30_N${two(lat, 2)}_00_E${two(lon, 3)}_00_DEM`;

/** Vừa đủ GeoTIFF để đọc kho này: một kênh float32, nén Deflate, dự đoán kiểu 3. */
export class GeoTiff {
  constructor(buf) {
    this.buf = buf;
    this.images = [];
    for (let o = buf.readUInt32LE(4); o && o < buf.length - 2; ) {
      const n = buf.readUInt16LE(o),
        T = {};
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12,
          tag = buf.readUInt16LE(e),
          type = buf.readUInt16LE(e + 2),
          m = buf.readUInt32LE(e + 4),
          sz = { 3: 2, 4: 4 }[type];
        if (!sz) continue;
        const p = m * sz > 4 ? buf.readUInt32LE(e + 8) : e + 8;
        if (p + m * sz <= buf.length) T[tag] = Array.from({ length: m }, (_, k) => (sz === 2 ? buf.readUInt16LE(p + k * 2) : buf.readUInt32LE(p + k * 4)));
      }
      this.images.push({ w: T[256][0], h: T[257][0], tw: T[322][0], pred: T[317]?.[0] ?? 1, offs: T[324], lens: T[325] });
      o = buf.readUInt32LE(o + 2 + n * 12);
    }
  }
}

/** Giải mã một khối ảnh (mọi ô của kho này chỉ có một khối). */
export function decode({ w, h, tw, pred }, data) {
  if (pred !== 3) throw new Error('Kiểu dự đoán lạ: ' + pred);
  const d = zlib.inflateSync(data),
    out = new Float32Array(w * h),
    f = Buffer.alloc(4);
  for (let y = 0; y < h; y++) {
    const r = d.subarray(y * tw * 4, (y + 1) * tw * 4);
    for (let i = 1; i < r.length; i++) r[i] = (r[i] + r[i - 1]) & 255;
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 4; k++) f[k] = r[k * tw + x];
      out[y * w + x] = f.readFloatBE(0);
    }
  }
  return out;
}

/** Bộ lấy mẫu độ cao (m MSL). small: dùng lớp thu nhỏ. Ô không có trong kho là biển, độ cao 0. */
export class Dem {
  constructor(small = false) {
    this.small = small;
    this.tiles = new Map();
  }
  tile(la, lo) {
    const k = la * 1000 + lo;
    let t = this.tiles.get(k);
    if (t !== undefined) return t;
    const file = path.join(DEM_CACHE, `${tileName(la, lo)}${this.small ? '.300.json.bin' : '.tif'}`);
    if (!fs.existsSync(file)) {
      // ngoài vùng cả nước: người gọi tự giới hạn, đây chỉ là mép nội suy
      const { s, w, n, e } = COUNTRY_BOX;
      if (this.small && (la < s || la >= n || lo < w || lo >= e)) return this.tiles.set(k, null), null;
      throw new Error(`Thiếu ${path.basename(file)}: chạy tools/fetch-dem.mjs trước`);
    }
    const b = fs.readFileSync(file);
    if (!b.length) t = null;
    else if (this.small) {
      const n = b.readUInt32LE(0),
        im = JSON.parse(b.subarray(4, 4 + n));
      t = { ...im, d: decode(im, b.subarray(4 + n)) };
    } else {
      const im = new GeoTiff(b).images[0];
      t = { ...im, d: decode(im, b.subarray(im.offs[0], im.offs[0] + im.lens[0])) };
    }
    this.tiles.set(k, t);
    return t;
  }
  /** Điểm lưới thứ (i, j) tính từ góc tây bắc của ô, được phép tràn sang ô bên cạnh. */
  px(la, lo, i, j, n) {
    if (i < 0) (i += n), lo--;
    else if (i >= n) (i -= n), lo++;
    if (j < 0) (j += n), la++;
    else if (j >= n) (j -= n), la--;
    const t = this.tile(la, lo);
    return t ? t.d[j * t.w + i] : 0;
  }
  at(lat, lon) {
    const la = Math.floor(lat),
      lo = Math.floor(lon),
      n = this.small ? 300 : 1200,
      x = (lon - lo) * n - 0.5,
      y = (la + 1 - lat) * n - 0.5,
      i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      p = (a, b) => this.px(la, lo, i + a, j + b, n);
    return (p(0, 0) * (1 - u) + p(1, 0) * u) * (1 - v) + (p(0, 1) * (1 - u) + p(1, 1) * u) * v;
  }
}
