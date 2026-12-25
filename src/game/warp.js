import { DEG, FPM, NM } from '../sim/units.js';

// Tua nhanh thời gian: khi nào được phép và khi nào phải tự về x1.

export const RATES = [1, 2, 4, 8, 16];
export const NEAR = 20 * NM; // gần sân bay hơn chừng này thì luôn chạy x1
const HIGH = 9800, // ft MSL: dưới mức này chưa tua khi đang leo
  LEVEL_AGL = 3000; // ft: thấp hơn mức này thì không tua

/**
 * Lý do không được tua, hoặc null nếu được.
 * g: { ac, ap, alerts (số cảnh báo đang hiện), stick (đang chạm cần lái, cần ga), dist (m tới sân bay gần nhất) }
 */
export function warpBlock({ ac, ap, alerts = 0, stick = false, dist = Infinity }) {
  const d = ac.d;
  if (ac.crashed || ac.onGround || ac.afloat) return 'Chỉ tua được khi đang bay';
  if (alerts) return 'đang có cảnh báo';
  if (stick) return 'bạn đang cầm lái';
  if (!ap.engaged || !ap.athr) return 'cần bật autopilot (Z) và ga tự động (T)';
  if (dist < NEAR) return 'đang ở gần sân bay';
  if (ap.mode.lat === 'LOC' || ap.mode.vert === 'GS') return 'đang tiếp cận hạ cánh';
  if (ap.around && ap.mode.lat === 'GA') return 'đang bay lại';
  if (Math.abs(d.phi) > 35 * DEG) return 'máy bay đang nghiêng nhiều';
  if (d.alt < HIGH && d.raFt < LEVEL_AGL) return 'đang bay thấp';
  if (d.alt < HIGH && d.vs > 300 * FPM) return 'đang leo dưới 10.000 ft';
  return Math.abs(d.vs) < 4500 * FPM ? null : 'lên xuống chưa ổn định';
}

export class Warp {
  constructor() {
    this.rate = 1;
  }
  reset() {
    this.rate = 1;
  }
  /** Người chơi bấm tua: lên nấc kế, hết nấc thì về x1. Trả về lý do nếu không được. */
  cycle(g) {
    if (this.rate === RATES.at(-1)) {
      this.rate = 1;
      return null;
    }
    const why = warpBlock(g);
    if (!why) this.rate = RATES[RATES.indexOf(this.rate) + 1];
    return why;
  }
  /** Gọi mỗi khung hình; trả về lý do nếu vừa bị đưa về x1. */
  check(g) {
    if (this.rate === 1) return null;
    const why = warpBlock(g);
    if (why) this.rate = 1;
    return why;
  }
}
