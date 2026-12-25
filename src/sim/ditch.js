import { Vector3 } from 'three';
import { DEG, G, FPM, clamp } from './units.js';

// Hạ cánh trên nước: lực nổi, lực lướt, lực cản của nước lên thân máy bay, và máy bay chịu được tới đâu.
// Mốc có nguồn: US Airways 1549 (NTSB AAR-10/03) chạm nước ở 125 kt, mũi ngóc 9,5 độ, chìm 12,5 ft/giây: vỡ bụng sau nhưng vẫn nổi.
// Mọi ngưỡng khác và tốc độ ngập nước là mô phỏng.

const RHO = 1000,
  R = 2.07; // bán kính thân (m)
/** Các khúc thân: z, đáy so với trọng tâm, chiều dài. Đuôi vát lên nên khúc cuối ít bám nước. */
const HULL = [
  [-14, -1.1, 3],
  [-11, -1.6, 4],
  [-7, -1.75, 4],
  [-3, -1.75, 4],
  [1, -1.75, 4],
  [5, -1.75, 4],
  [9, -1.55, 4],
  [13, -1.05, 4],
];
/** Gốc cánh và giữa cánh: nâng nổi và chống lắc ngang. [x, z, đáy, diện tích, dày] */
const WING = [
  [-5, 1, -0.95, 22, 0.55],
  [5, 1, -0.95, 22, 0.55],
  [-11, 3, -0.3, 14, 0.35],
  [11, 3, -0.3, 14, 0.35],
];
const NACELLE = [-5.75, 5.75].map((x) => new Vector3(x, -2.45, -2.2));
const TIP = [-17, 17].map((x) => new Vector3(x, 0.35, 4.4));

export const LIMITS = {
  soft: 2.5, // chìm tới đây thì thân còn nguyên (m/s, khoảng 490 ft/phút)
  hard: 6.5, // quá đây thì vỡ (m/s, khoảng 1.280 ft/phút)
  fast: 150, // nhanh hơn thì hư hại (kt)
  max: 185, // nhanh hơn thì vỡ (kt)
};
/** Mức ngập nước (kg/giây) và chỗ nước vào. */
const LEAK = { whole: 90, torn: 420 };
const FLOOD_MAX = 260000;

/** Diện tích hình viên phân của mặt cắt thân chìm sâu h. */
const segment = (h) => {
  h = Math.min(h, 2 * R);
  return R * R * Math.acos(clamp(1 - h / R, -1, 1)) - (R - h) * Math.sqrt(Math.max(0, 2 * R * h - h * h));
};
const _p = new Vector3(),
  _r = new Vector3(),
  _w = new Vector3(),
  _F = new Vector3(),
  _up = new Vector3(),
  _fwd = new Vector3();

/** Vì sao cú chạm này làm vỡ máy bay; null: còn nổi. m: { vs m/s xuống, pitch, bank rad, ias kt, gear } */
export function fatal(m) {
  if (m.vs > LIMITS.hard) return 'Chạm nước quá mạnh, thân máy bay vỡ';
  if (m.gear && m.gs > 25) return 'Càng đang thả vướng nước, máy bay lộn nhào';
  if (m.pitch < 1 * DEG && m.gs > 40) return 'Mũi cắm xuống nước';
  if (m.ias > LIMITS.max) return 'Chạm nước quá nhanh, thân máy bay vỡ';
  return null;
}
/** Các hư hại của một cú chạm còn nổi được. */
export function damage(m) {
  const out = [];
  if (m.vs > LIMITS.soft) out.push('Chìm nhanh, bụng máy bay nứt');
  if (m.pitch < 5 * DEG && m.gs > 40) out.push('Mũi quá thấp');
  if (m.pitch > 14 * DEG) out.push('Đuôi đập nước');
  if (Math.abs(m.bank) > 5 * DEG) out.push('Cánh nghiêng, một động cơ chạm nước trước');
  if (m.ias > LIMITS.fast) out.push('Tốc độ còn cao');
  return out;
}

export class Ditch {
  constructor() {
    this.reset();
  }
  reset() {
    this.wet = false; // đang chạm nước
    this.hit = null; // số liệu lúc chạm nước lần đầu
    this.flood = 0;
    this.t = 0;
    this.depth = 0;
    this.dry = 0;
    this.spray = 0; // 0..1, độ mạnh của bọt nước
  }
  /** Còn nổi được bao lâu (giây). */
  timeLeft(closed) {
    return (FLOOD_MAX - this.flood) / this.rate(closed);
  }
  rate(closed) {
    return (this.hit?.damage.length ? LEAK.torn : LEAK.whole) * (closed ? 0.35 : 1);
  }
  /**
   * Cộng lực của nước vào F, T (hệ thân). Trả về lý do nếu máy bay vỡ.
   * ac: máy bay; water(x, z): mặt nước tại một điểm hoặc null.
   */
  apply(ac, water, F, T, inv, dt) {
    const was = this.wet,
      { d } = ac;
    this.wet = false;
    this.depth = 0;
    this.t += dt;
    let wetSum = 0,
      kind = '',
      name = '';
    _up.set(0, 1, 0).applyQuaternion(ac.quat);
    _fwd.set(0, 0, -1).applyQuaternion(ac.quat);
    const push = (p) => {
      // _F đang ở hệ mặt đất; cộng lực và mô men vào hệ thân
      _F.applyQuaternion(inv);
      F.add(_F);
      T.add(_w.copy(p).cross(_F));
    };
    /** Độ chìm của điểm p; _r: vị trí, _w: vận tốc của điểm đó. */
    const dip = (p) => {
      _r.copy(p).applyQuaternion(ac.quat).add(ac.pos);
      const s = water(_r.x, _r.z);
      if (!s) return 0;
      const amp = s.kind === 'biển' ? 0.14 : s.kind === 'hồ' ? 0.04 : 0.015,
        h = s.y + amp * Math.sin(this.t * 1.1 + _r.x * 0.11 + _r.z * 0.07) - _r.y;
      if (h <= 0) return 0;
      kind = s.kind;
      name = s.name;
      _w.copy(ac.omega).cross(p).applyQuaternion(ac.quat).add(ac.vel);
      return h;
    };
    for (const [z, y, L] of HULL) {
      _p.set(0, y, z);
      const h = dip(_p);
      if (!h) continue;
      const a = segment(h),
        b = 2 * Math.sqrt(Math.max(0, 2 * R * Math.min(h, R) - Math.min(h, R) ** 2)),
        vx = _w.x,
        vz = _w.z,
        vh = Math.hypot(vx, vz),
        vn = -_w.dot(_up), // tốc độ ép vào nước theo phương vuông góc với bụng
        lift = vn > 0 && z < 11 ? Math.min(0.5 * RHO * 0.32 * b * L * vn * vn, 6e5) : 0,
        cd = 0.5 * RHO * vh * (0.0032 * (b + h) * L + 0.009 * a);
      wetSum += Math.min(1, h);
      this.depth = Math.max(this.depth, h);
      const vy = _w.y;
      _F.set(-cd * vx, RHO * G * a * L - 5.5e4 * Math.min(1, h) * vy, -cd * vz).addScaledVector(_up, lift);
      // cản khi trôi ngang hoặc quay
      const side = vx * -_fwd.z + vz * _fwd.x,
        cs = Math.min(1, h) * L * (1500 + 260 * Math.abs(side)) * side;
      _F.x -= cs * -_fwd.z;
      _F.z -= cs * _fwd.x;
      push(_p);
    }
    for (const [x, z, y, S, thick] of WING) {
      _p.set(x, y, z);
      const h = dip(_p);
      if (!h) continue;
      const vn = -_w.dot(_up);
      _F.set(0, RHO * G * S * 0.6 * Math.min(h, thick) - 3e4 * Math.min(1, h) * _w.y, 0).addScaledVector(_up, vn > 0 ? Math.min(0.5 * RHO * 0.08 * S * vn * vn, 2.5e5) : 0);
      push(_p);
    }
    for (const p of NACELLE) {
      const h = dip(p);
      if (!h) continue;
      const vh = Math.hypot(_w.x, _w.z),
        q = Math.min(0.5 * RHO * 0.35 * 2.6 * Math.min(1, h / 1.6) * vh * vh, 1.5e5) / (vh + 0.01); // chốt giữ động cơ chỉ chịu được tới đây
      wetSum += 0.3 * Math.min(1, h);
      _F.set(-q * _w.x, RHO * G * 2.4 * Math.min(1, h / 2) - 1.5e4 * _w.y, -q * _w.z);
      push(p);
    }
    const now = wetSum > 0;
    this.wet = now;
    if (now) {
      T.x -= ac.omega.x * 1.6e6 * Math.min(1, wetSum / 4);
      T.y -= ac.omega.y * 2.2e6 * Math.min(1, wetSum / 4);
      T.z -= ac.omega.z * 1.4e6 * Math.min(1, wetSum / 4);
// nước trong khoang dồn xuống thấp: máy bay chìm dần, đuôi thấp hơn mũi, chứ không lật hay dựng đứng
      const keep = (ac.mass + this.flood) * G * Math.min(1, wetSum / 4);
      T.z += 3.2 * keep * Math.sin(d.phi) * Math.cos(d.theta);
      if (d.theta > 10 * DEG) T.x -= 14 * keep * Math.sin(d.theta - 10 * DEG);
      if (!was && (!this.hit || this.dry > 0.4)) {
        const m = { vs: -ac.vel.y, pitch: d.theta, bank: d.phi, ias: d.ias, gs: d.gs, gear: ac.gearPos > 0.5, flaps: ac.flapLever, kind, name };
        ac.events.push({ t: 'splash', first: !this.hit, ...m });
        const bad = fatal(m);
        if (bad) return bad;
        const dm = damage(m);
        if (!this.hit) this.hit = { ...m, damage: dm, skips: 0, x: ac.pos.x, z: ac.pos.z };
        else {
          this.hit.skips++;
          this.hit.vs = Math.max(this.hit.vs, m.vs);
          for (const q of dm) if (!this.hit.damage.includes(q)) this.hit.damage.push(q);
        }
      }
      this.dry = 0;
      if (d.gs > 25) for (const p of TIP) if (dip(p) > 0.15) return 'Đầu cánh cắm xuống nước, máy bay xoay lộn';
      // nước tràn vào làm tắt động cơ, rồi ngập dần
      if (wetSum > 1.2) for (const e of ac.engines) e.running = false;
      this.flood = Math.min(FLOOD_MAX, this.flood + this.rate(ac.ditchValves) * dt);
      _p.set(0, 0, this.hit?.damage.length ? 6 : 2);
      _F.set(0, -this.flood * G, 0);
      push(_p);
    } else this.dry += dt;
    this.spray = now ? clamp(d.gs / 55, 0, 1) * Math.min(1, wetSum / 2) : 0;
    return null;
  }
}

/** Chấm điểm một lần đáp nước; h: Ditch.hit. */
export function gradeDitch(h) {
  const part = (v, good, bad) => clamp(1 - (v - good) / (bad - good), 0, 1),
    items = [];
  const add = (label, val, s, w) => items.push({ label, val, s, w, cls: s > 0.8 ? 'good' : s > 0.4 ? 'mid' : 'bad' });
  add('Tốc độ chìm', `${Math.round(h.vs / FPM)} ft/phút`, part(h.vs, 1.3, LIMITS.hard), 42);
  add('Góc ngóc mũi', `${(h.pitch / DEG).toFixed(1)}°`, part(Math.abs(h.pitch / DEG - 10), 2, 8), 22);
  add('Nghiêng cánh', `${Math.abs(h.bank / DEG).toFixed(1)}°`, part(Math.abs(h.bank / DEG), 1.5, 9), 16);
  add('Tốc độ chạm nước', `${Math.round(h.ias)} kt`, part(h.ias, 135, LIMITS.max - 10), 14);
  add('Cánh tà', h.flaps ? `Nấc ${h.flaps}` : 'Chưa thả', h.flaps >= 3 ? 1 : h.flaps / 4, 6);
  let score = items.reduce((a, i) => a + i.s * i.w, 0) - Math.min(2, h.skips) * 5;
  if (h.skips) items.push({ label: 'Nảy trên mặt nước', val: `${h.skips} lần`, cls: 'mid' });
  const hurt = h.damage.length > 0;
  items.push({ label: 'Thân máy bay', val: hurt ? h.damage.join('. ') : 'Còn nguyên', cls: hurt ? 'bad' : 'good' });
  if (hurt) score = Math.min(score, 84);
  score = Math.max(0, Math.round(score));
  return {
    score,
    items,
    title: !hurt ? 'Đáp nước hoàn hảo' : score >= 60 ? 'Máy bay hư hại nhưng nổi' : 'Đáp nước nguy hiểm',
    text: !hurt
      ? 'Máy bay còn nguyên và đang nổi, mọi người có đủ thời gian ra ngoài.'
      : h.vs > LIMITS.soft
        ? 'Nước đang tràn vào phần đuôi. Lần sau kéo mũi sớm hơn để chìm chậm hơn trước khi chạm nước.'
        : 'Nước đang tràn vào khoang. Lần sau giữ cánh ngang và mũi ngóc khoảng 10 độ.',
  };
}
