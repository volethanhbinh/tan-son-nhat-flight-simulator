import { DEG, FT, FPM, NM, clamp, lerp, wrapPi } from './units.js';

// Cảnh báo địa hình kiểu EGPWS, rút gọn. Hàm thuần: chỉ cần trạng thái máy bay và hàm độ cao mặt đất.
// Khoảng hở tối thiểu theo TSO-C151: bay đường dài 700 ft (đang hạ 500), vùng sân bay 350 (300), tiếp cận 150 (100).

const LOOK = 62, // giây nhìn trước
  RED = 32,
  STEP = 220, // m giữa hai điểm dò
  HOLD = 2.5; // giữ cảnh báo thêm chừng này giây cho khỏi nhấp nháy

/** Khoảng cách từ một điểm tới đường băng gần nhất, và mức nới khi nằm trên đường tiếp cận. */
function nearRunway(airport, x, z) {
  let dist = Infinity,
    allow = Infinity;
  for (const e of airport?.ends || []) {
    const dx = x - e.thr.x,
      dz = z - e.thr.z,
      along = dx * e.dir.x + dz * e.dir.z,
      cross = Math.abs(dx * e.right.x + dz * e.right.z);
    dist = Math.min(dist, Math.hypot(Math.max(-along, along - e.length, 0), cross));
    // trong phễu tiếp cận: chấp nhận thấp dần theo đường dốc 3 độ
    if (along < 200 && cross < Math.max(350, -along * 0.12)) allow = Math.min(allow, Math.max(0, -along) * Math.tan(3 * DEG) * 0.4);
  }
  return { dist, allow };
}

/** Điểm này nằm ngay trước hoặc trên một đường băng và hướng bay thẳng theo băng đó. */
const landsAt = (airport, x, z, trk) =>
  (airport?.ends || []).some((e) => {
    const dx = x - e.thr.x,
      dz = z - e.thr.z,
      along = dx * e.dir.x + dz * e.dir.z;
    return along > -900 && along < e.length && Math.abs(dx * e.right.x + dz * e.right.z) < 250 && Math.abs(wrapPi(trk - e.course)) < 20 * DEG;
  });

/** Khoảng hở cần có (m) tại một điểm. */
export function clearance(airport, x, z, descending) {
  const { dist, allow } = nearRunway(airport, x, z),
    nm = dist / NM,
    en = descending ? 500 : 700,
    te = descending ? 300 : 350,
    need = nm > 15 ? en : nm > 12 ? lerp(te, en, (nm - 12) / 3) : nm > 5 ? te : te * clamp((nm - 0.6) / 4.4, 0, 1);
  return Math.min(need * FT, allow);
}

export class Taws {
  constructor() {
    this.reset();
  }
  reset() {
    this.t = 0;
    this.ahead = null; // { level, time, top, safe }
    this.keep = 0;
    this.armed = false; // đã lên trên 700 ft sau khi cất cánh
    this.peak = null; // độ cao lớn nhất kể từ lúc rời đất (m)
    this.lastRa = null;
    this.close = 0; // tốc độ áp sát mặt đất, đã lọc (m/s)
    this.terrT = 0;
  }

  /** Dò theo đường bay sắp tới. ground(x, z): độ cao mặt đất theo hệ hiện hành. */
  scan(ac, ap, ground, airport) {
    const { pos, vel, d } = ac,
      gs = Math.hypot(vel.x, vel.z);
    if (gs < 35) return null;
    // máy bay sẽ tự giữ bằng ở độ cao đã chọn
    const hold = ap?.engaged && ap.mode.vert !== 'GS' ? ap.sel.alt * FT - ac.env.elev : -Infinity,
      floor = vel.y < 0 && pos.y > hold ? hold : -Infinity,
      turn = Math.abs(d.phi) > 3 * DEG ? (9.81 * Math.tan(clamp(d.phi, -0.6, 0.6))) / gs : 0,
      dt = STEP / gs;
    let x = pos.x,
      z = pos.z,
      trk = Math.atan2(vel.x, -vel.z),
      hit = null,
      top = -Infinity;
    for (let t = dt; t < LOOK * 1.7; t += dt) {
      if (t < 25) trk += turn * dt;
      const sx = Math.sin(trk),
        cz = -Math.cos(trk);
      x += sx * STEP;
      z += cz * STEP;
      if (vel.y < 1 && landsAt(airport, x, z, trk)) break; // đang hạ xuống đúng đường băng thì chuyến bay dừng ở đó
      const w = 180 + t * gs * 0.02,
        h = Math.max(ground(x, z), ground(x - cz * w, z + sx * w), ground(x + cz * w, z - sx * w)),
        y = Math.max(pos.y + vel.y * t, floor);
      top = Math.max(top, h);
      if (!hit && t <= LOOK && y - h < clearance(airport, x, z, vel.y < -1.5)) hit = t;
    }
    if (!hit) return null;
    const msl = top + ac.env.elev;
    return { level: hit <= RED ? 2 : 1, time: hit, top: msl, safe: Math.ceil((msl / FT + 1000) / 500) * 500 };
  }

  /**
   * Trả về { ahead, terrain, low, sink }:
   * ahead: núi phía trước { level: 1 vàng | 2 đỏ, time, safe (ft MSL nên chọn) }; terrain: 0 | 1 | 2 áp sát mặt đất quá nhanh;
   * low: quá thấp khi chưa sẵn sàng hạ cánh; sink: mất độ cao ngay sau khi cất cánh.
   */
  update(dt, { ac, ap = null, ground, airport = null }) {
    const { d } = ac,
      ra = d.raFt,
      out = { ahead: null, terrain: 0, low: false, sink: false };
    if (ac.onGround || ac.airTime < 3 || ac.crashed) {
      this.reset();
      return out;
    }
    // ---- nhìn trước, 4 lần mỗi giây ----
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.25;
      const s = this.scan(ac, ap, ground, airport);
      if (s && (!this.ahead || s.level >= this.ahead.level || this.keep <= 0)) this.ahead = s;
      if (s && s.level >= this.ahead.level) this.keep = HOLD;
    }
    this.keep -= dt;
    if (this.keep <= 0) this.ahead = null;
    out.ahead = this.ahead;

    const { dist, allow } = nearRunway(airport, ac.pos.x, ac.pos.z),
      final = allow < Infinity && dist < 12 * NM,
      landing = ac.gearPos > 0.9 && ac.flapLever >= 3;
    // ---- áp sát mặt đất ----
    const rate = this.lastRa === null ? 0 : (this.lastRa - ra) / dt;
    this.lastRa = ra;
    this.close += (rate - this.close) * clamp(dt * 1.6, 0, 1);
    const fpm = this.close * 60,
      lim = ra < 1220 ? 2038 + 1.15 * ra : 3440 + 1.97 * (ra - 1220),
      // phần nhìn trước thấy đường bay còn hở thì vùng này thu hẹp, cho khỏi báo nhầm khi vượt đồi đúng quy trình
      near = ra < (landing || !this.ahead ? 500 : 950) && ra > 30 && fpm > lim && d.vs < 2.5 && !final && dist > 1500; // đang leo thì phần nhìn trước đã lo
    this.terrT = near ? this.terrT + dt : 0;
    out.terrain = this.terrT > 1.8 ? 2 : this.terrT > 0.3 ? 1 : 0;
    // ---- quá thấp khi chưa thả càng, cánh tà ----
    if (ra > 700) this.armed = true;
    const kt = d.ias;
    out.low = this.armed && ra < 500 && d.vs < 2 && ac.gearPos < 0.9 && kt >= 200;
    // ---- chìm sau khi cất cánh hoặc bay lại ----
    if (ra > 1500) this.peak = null;
    else if (!this.armed || ap?.toga) this.peak = Math.max(this.peak ?? -Infinity, ac.pos.y);
    if (this.armed && !ap?.toga) this.peak = null;
    out.sink = this.peak !== null && !landing && d.vs < -200 * FPM && (this.peak - ac.pos.y) / FT > 10 + 0.092 * ra;
    return out;
  }
}
