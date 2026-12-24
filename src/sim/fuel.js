import { NM, DEG, wrapPi } from './units.js';
import { ilsPoint } from './autopilot.js';

// Kế hoạch nhiên liệu. Hệ số lấy từ chính mô hình bay trong game (đo trên chặng SGN-DAD hai chiều),
// không phải số liệu khai thác thật của A320.

const FIXED = 540, // kg cho cất cánh, lấy độ cao và tiếp cận
  PER_NM = 4.35, // kg mỗi dặm
  REF_FUEL = 6000, // khối lượng nhiên liệu lúc đo
  PER_TONNE = 0.007; // nặng thêm một tấn thì tốn thêm chừng này
export const TAXI_FUEL = 200,
  HOLD_FUEL = 1000, // 30 phút bay chờ
  MAX_FUEL = 18600; // kg, sức chứa thùng tiêu chuẩn A320

export const burnFor = (dist, block = REF_FUEL) => (FIXED + (dist / NM) * PER_NM) * (1 + ((block - REF_FUEL) / 1000) * PER_TONNE);

/** Số phút còn bay chờ được trước khi phải rời đi, chừa lại reserve kg. */
export function holdMinutes(ac, reserve) {
  const ff = ac.engines[0].ff + ac.engines[1].ff;
  return Math.max(0, (ac.fuel - reserve) / Math.max(ff, 0.1) / 60);
}

/** Quãng đường thật sự phải bay (m), gồm cả vòng vào trục đường băng đến. */
export function trackDist(plan) {
  const c = ilsPoint(plan.arr),
    pts = [plan.dep.start, ...plan.points];
  let a = pts.at(-1);
  const brg = Math.atan2(c.x - a.x, -(c.z - a.z));
  if (Math.abs(wrapPi(brg - plan.arr.course)) > 60 * DEG) {
    const right = (a.x - plan.arr.thr.x) * plan.arr.right.x + (a.z - plan.arr.thr.z) * plan.arr.right.z;
    pts.push(ilsPoint(plan.arr, 13.5, Math.sign(right || 1) * 3.5 * NM));
  }
  pts.push(c, plan.arr.thr);
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  return s;
}

/**
 * plan: FlightPlan đã place() theo gốc hiện hành. airports: các sân bay trong game, để chọn sân dự bị.
 * Trả về từng phần (kg) và mức đề nghị (block), mức tối thiểu (min).
 */
export function fuelPlan(plan, airports) {
  const dist = trackDist(plan),
    d = (a) => Math.hypot(a.off.x - plan.to.off.x, a.off.z - plan.to.off.z),
    altn = airports.filter((a) => a !== plan.to).sort((a, b) => d(a) - d(b))[0] || null,
    altnFuel = altn ? burnFor(d(altn)) : 0,
    up = (v) => Math.ceil(v / 100) * 100;
  let trip = burnFor(dist);
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    sum = TAXI_FUEL + trip * 1.05 + altnFuel + HOLD_FUEL;
    trip = burnFor(dist, sum); // chở nhiều nhiên liệu thì tốn thêm nhiên liệu
  }
  const r = Math.round;
  return {
    dist,
    taxi: TAXI_FUEL,
    trip: r(trip),
    contingency: r(trip * 0.05),
    altn,
    altnFuel: r(altnFuel),
    hold: HOLD_FUEL,
    min: Math.min(MAX_FUEL, up(sum)),
    block: Math.min(MAX_FUEL, up(sum + 300)),
  };
}
