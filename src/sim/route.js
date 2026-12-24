import { FT, NM, KT, DEG, clamp, tasToCas } from './units.js';

// Kế hoạch bay một chặng: các điểm phải qua, độ cao hành trình, hồ sơ lên xuống và tốc độ.
// Phần tính toán thuần, autopilot dùng nó để tự bay.

const M_LAT = 110600,
  M_LON = 111320;
/** Khoảng cách (m) giữa hai điểm { lat, lon }, theo cùng phép chiếu với GeoFrame lấy tại vĩ độ giữa. */
export const geoDist = (a, b) =>
  Math.hypot((b.lat - a.lat) * M_LAT, (b.lon - a.lon) * M_LON * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180));

export const JOIN_AGL = 2500, // ft trên mặt sân khi tới điểm đón ILS
  // độ dốc hạ (ft mỗi mét) đủ thoải để ga nhỏ vẫn giữ được 290 kt ở trên và 250 kt dưới 10.000 ft
  SLOPE_HIGH = 260 / NM,
  SLOPE_LOW = 220 / NM,
  LEVEL_JOIN = 6 * NM, // bay bằng trước điểm đón ILS để giảm tốc
  LEVEL_10 = 5 * NM, // bay bằng ở 10.000 ft để về 250 kt
  SLOW_AT = 12 * NM, // cách điểm đón ILS chừng này thì về tốc độ tiếp cận
  MACH = 0.78,
  CLIMB_KT = 290;

/** Độ cao hành trình (ft MSL) vừa với độ dài chặng: đủ chỗ lên, chỗ xuống và một đoạn bay bằng. */
export function cruiseFor(dist, eastbound) {
  const nm = dist / NM,
    top = clamp(((nm - 25) * 0.8) / (1 / 330 + 1 / 250), 5000, 33000);
  let fl = Math.floor(top / 1000);
  // hướng đông bay mực lẻ, hướng tây bay mực chẵn
  if ((fl % 2 === 1) !== eastbound) fl -= 1;
  return fl * 1000;
}

/**
 * Độ cao (ft MSL) phải có khi còn cách điểm đón ILS s mét. join: độ cao ở điểm đón.
 * kLow, kHigh: tỉ lệ độ dốc dưới và trên 10.000 ft; nhỏ hơn 1 khi có gió xuôi, vì máy bay đi được xa hơn trong cùng thời gian hạ.
 */
export function profileAlt(s, join, kLow = 1, kHigh = 1) {
  const base = Math.max(10000, join),
    slope = SLOPE_LOW * kLow,
    level = LEVEL_JOIN / kLow,
    low = join + Math.max(0, s - level) * slope,
    over = s - level - (base - join) / slope - LEVEL_10 / kLow; // quãng còn ở trên 10.000 ft
  return over > 0 ? base + over * SLOPE_HIGH * kHigh : Math.min(low, base);
}
const windK = (tas, tail) => clamp(tas / (tas + tail), 0.6, 1);

export class FlightPlan {
  /**
   * from, to: Airport. dep, arr: đầu đường băng đi và đến. via: các điểm { n, name, lat, lon }.
   */
  constructor({ from, to, dep, arr, via = [], cruise = 0 }) {
    this.from = from;
    this.to = to;
    this.dep = dep;
    this.arr = arr;
    this.points = via.map((p) => ({ n: p.n, name: p.name || p.n, lat: p.lat, lon: p.lon, x: 0, z: 0 }));
    const all = [{ lat: from.rec.lat, lon: from.rec.lon }, ...this.points, { lat: to.rec.lat, lon: to.rec.lon }];
    this.dist = 0;
    for (let i = 1; i < all.length; i++) this.dist += geoDist(all[i - 1], all[i]);
    this.cruise = cruise || cruiseFor(this.dist, to.rec.lon >= from.rec.lon);
    this.join = to.level(JOIN_AGL);
    this.i = 0; // điểm đang bay tới; bằng points.length nghĩa là đang ra trục đường băng đến
    this.on = true; // autopilot đang theo lộ trình
    this.vert = true; // tự quản lý độ cao
    this.spd = true; // tự quản lý tốc độ
    this.down = false; // đã bắt đầu hạ độ cao
    this.arriving = false; // đã chuyển sang đường băng đến
    this.k = [1, 1]; // tỉ lệ độ dốc hạ theo gió: dưới và trên 10.000 ft
  }
  /** Tính lại độ dốc hạ theo gió trên đường từ (x, z) tới điểm đón ILS c. */
  setWind(wind, x, z, c) {
    if (Math.hypot(c.x - x, c.z - z) < 8000) return; // sát nơi thì hướng này không còn đại diện cho đường hạ
    const brg = Math.atan2(c.x - x, -(c.z - z));
    this.k[0] = windK(145, wind.along(1900, brg));
    this.k[1] = windK(215, wind.along(7000, brg));
  }
  /** Độ cao (ft MSL) phải có khi còn cách điểm đón ILS s mét, theo gió hiện tại. */
  profile(s) {
    return profileAlt(s, this.join, ...this.k);
  }
  /** Tính toạ độ các điểm theo gốc hiện hành. */
  place(frame) {
    for (const p of this.points) Object.assign(p, frame.toLocal(p.lat, p.lon));
    return this;
  }
  get next() {
    return this.points[this.i] || null;
  }
  /** Quãng đường còn lại (m) từ (x, z) tới điểm đón ILS c, qua các điểm chưa bay. */
  toJoin(x, z, c) {
    let s = 0;
    for (const p of [...this.points.slice(this.i), c]) {
      s += Math.hypot(p.x - x, p.z - z);
      x = p.x;
      z = p.z;
    }
    return s;
  }
}

/** Tốc độ chỉ thị (kt) ứng với số Mach ở điều kiện hiện tại. */
export const machToIas = (mach, air) => tasToCas(mach * air.a, air) / KT;

/** Tốc độ (kt) nên giữ khi đang tiếp cận, theo nấc cánh tà. */
export function flapSpeed(ac) {
  const { d, flapLever: f } = ac;
  return Math.round(
    f === 4
      ? d.vapp
      : f === 3
        ? d.vapp + 10
        : f === 2
          ? Math.max(d.fSpeed, d.vapp + 18)
          : f === 1
            ? Math.min(Math.max(d.sSpeed, d.vls + 5), 195) // máy bay nặng: vẫn phải đủ chậm để thả được nấc 2
            : Math.max(d.greenDot, 210),
  );
}

/** Tốc độ (kt) autopilot giữ khi theo lộ trình. s: mét còn lại tới điểm đón ILS. */
export function routeSpeed(ac, s, arriving) {
  const d = ac.d;
  if (arriving && s < SLOW_AT) return flapSpeed(ac);
  // vừa cất cánh: giữ V2 + 15 tới 1.500 ft rồi tăng tốc để thu cánh tà
  if (ac.flapLever > 0) return Math.round(d.raFt < 1500 ? d.v2 + 15 : Math.min(d.vmax - 8, 250));
  if (!arriving && d.raFt < 1500) return Math.round(Math.max(d.greenDot, d.v2 + 15)); // thu cánh tà sớm: ưu tiên leo
  if (d.alt < 10000 || (arriving && d.alt < 10600 && d.vs < 1)) return 250;
  return Math.round(Math.min(CLIMB_KT, machToIas(MACH, d.air)));
}

/**
 * Tốc độ xuống (m/s, âm) để bám hồ sơ hạ độ cao. spd: tốc độ đang giữ (kt).
 * Nhanh quá thì xuống chậm lại cho hãm bớt, chịu cao hơn hồ sơ.
 */
export function descentRate(ac, plan, spd) {
  const d = ac.d,
    s = plan.left,
    want = plan.profile(s),
    err = (want - d.alt) * FT, // âm: đang cao hơn hồ sơ
    ahead = plan.profile(Math.max(0, s - d.gs * 10)),
    path = ((ahead - want) * FT) / 10;
  return clamp(path + err * 0.05, -3500 * (FT / 60), 0) * clamp(1 - (d.ias - spd - 4) / 14, 0.25, 1);
}

/** Bán kính lượn (m) ở góc nghiêng 25 độ. */
export const turnRadius = (gs) => Math.max(1200, (gs * gs) / (9.80665 * Math.tan(25 * DEG)));
/** Khoảng cách phải bắt đầu lượn trước một điểm khi đổi hướng turn (rad). */
export const turnLead = (gs, turn) =>
  Math.max(700, Math.min(turnRadius(gs) * Math.tan(Math.min(Math.abs(turn), 2.4) / 2) + gs * 4, 15000));
