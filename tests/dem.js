// Địa hình thật cho các bài test: đọc thẳng các file trong public/data.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Taws } from '../src/sim/taws.js';
import { Terrain, unpackDem } from '../src/world/terrain.js';
import { Water, unpackWater } from '../src/world/water.js';

const read = (id) => {
  const f = new URL(`../public/data/${id}/dem.binz`, import.meta.url);
  return fs.existsSync(f) ? unpackDem(zlib.gunzipSync(fs.readFileSync(f))) : null;
};
/** airports: danh bạ đang dùng trong bài test; frame: gốc hiện hành. */
export function realTerrain(airports, frame, { country = true } = {}) {
  const t = new Terrain(airports);
  for (const a of airports.list) {
    const g = read(a.icao);
    if (g) t.setNear(a.icao, g);
  }
  if (country) t.setCountry(read('VN'));
  t.on = true;
  t.place(frame);
  return t;
}

/** Dữ liệu nước trong city.binz của một sân bay. */
export function cityWater(icao) {
  const b = zlib.gunzipSync(fs.readFileSync(new URL(`../public/data/${icao}/city.binz`, import.meta.url))),
    n = b.readUInt32LE(0),
    { arrays } = JSON.parse(b.subarray(4, 4 + n)),
    out = {};
  for (const k of ['waterPts', 'waterIdx', 'seaPts', 'seaIdx']) {
    if (!arrays[k]) continue;
    const [t, o, l] = arrays[k];
    out[k] = new { Float32Array, Uint32Array }[t](new Uint8Array(b.subarray(4 + n + o, 4 + n + o + l)).buffer);
  }
  return out;
}
/** Mặt nước thật quanh các sân bay đã cho và của cả nước. */
export function realWater(terrain, sites) {
  const w = new Water(terrain);
  for (const s of sites) w.setNear(s, cityWater(s.icao));
  w.setCountry(unpackWater(zlib.gunzipSync(fs.readFileSync(new URL('../public/data/VN/water.binz', import.meta.url)))));
  return w;
}

/**
 * Gắn mặt đất thật và bộ cảnh báo địa hình vào một chuyến bay dàn dựng.
 * obey: làm đúng lời cảnh báo như người chơi: vàng thì chọn độ cao được nhắc, đỏ thì thêm kéo tay hết cỡ;
 * hết cảnh báo 20 giây thì bấm theo lại lộ trình.
 */
export class Ground {
  constructor({ airports, space, env, ac, ap }, { obey = true } = {}) {
    Object.assign(this, { airports, space, ac, ap, obey });
    this.terrain = realTerrain(airports, space.frame);
    this.taws = new Taws();
    this.log = []; // { t, k, ... } mỗi lần một cảnh báo bắt đầu
    this.on = {};
    this.t = 0;
    this.quiet = 0;
    this.gap = Infinity; // khoảng hở nhỏ nhất so với đất khi ở xa sân bay hơn 12 km (m)
    env.ground = (x, z) => this.terrain.heightAt(x, z);
  }
  /** Gọi ngay sau khi dời gốc, trước khi tính lại số liệu máy bay. */
  shift() {
    this.terrain.place(this.space.frame);
  }
  tick(dt) {
    const { ac, ap } = this,
      { x, z } = ac.pos,
      near = this.airports.nearest(x, z).ap;
    this.t += dt;
    if (!ac.onGround && Math.hypot(x - near.off.x, z - near.off.z) > 12000) this.gap = Math.min(this.gap, ac.d.ra);
    const w = this.taws.update(dt, { ac, ap, ground: ac.env.ground, airport: near }),
      now = { red: w.ahead?.level === 2, amber: w.ahead?.level === 1, close: !!w.terrain, low: w.low, sink: w.sink };
    for (const k in now) {
      if (now[k] && !this.on[k]) this.log.push({ t: Math.round(this.t), k, alt: Math.round(ac.d.alt), ra: Math.round(ac.d.raFt), nm: +(Math.hypot(x - near.off.x, z - near.off.z) / 1852).toFixed(1), at: near.icao, mode: ap.mode.lat + '/' + ap.mode.vert, time: w.ahead?.time.toFixed(0), safe: w.ahead?.safe });
      this.on[k] = now[k];
    }
    this.w = w;
    if (!this.obey) return w;
    if (w.ahead && ap.engaged && ap.mode.vert !== 'GS') {
      if (ap.sel.alt < w.ahead.safe || ap.plan?.vert) ap.setAlt(Math.max(w.ahead.safe, this.up ? ap.sel.alt : 0));
      this.up = true;
      this.quiet = 0;
    } else if (this.up && (this.quiet += dt) > 20) {
      this.up = false;
      ap.followPlan();
    }
    return w;
  }
  count(...k) {
    return this.log.filter((e) => k.includes(e.k)).length;
  }
}
