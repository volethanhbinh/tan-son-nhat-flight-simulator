import { clamp, lerp } from '../sim/units.js';

// Ghi lại trạng thái máy bay với nhịp cố định rồi nạp ngược vào chính đối tượng Aircraft khi xem lại.
// Nhờ vậy mô hình 3D, camera, đồng hồ và âm thanh không cần biết đang bay thật hay đang phát lại.

const STEP_HZ = 120; // nhịp của vật lý
export const REC_HZ = 60;
const EVERY = STEP_HZ / REC_HZ;
const SECONDS = 100;
const STRIDE = 42;
/** Phần giữ lại quanh thời điểm chạm đất (giây). */
export const PRE = 20,
  POST = 14;

const isPrimitive = (v) => v === null || (typeof v !== 'object' && typeof v !== 'function');
const pickPrimitives = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => isPrimitive(v)));

export class Recorder {
  constructor(seconds = SECONDS) {
    this.cap = seconds * REC_HZ;
    this.buf = new Float32Array(this.cap * STRIDE);
    this.meta = new Array(this.cap);
    this.reset();
  }

  reset() {
    this.steps = 0;
    this.count = 0;
    this.events = [];
    this.touchdownAt = null;
    this.crashAt = null;
  }

  /** Thời gian đã ghi (giây). */
  get t() {
    return this.steps / STEP_HZ;
  }
  /** Đã ghi đủ đoạn sau khi chạm đất thì dừng, để không đè mất đoạn trước đó. */
  get frozen() {
    return this.crashAt === null && this.touchdownAt !== null && this.t > this.touchdownAt + POST + 1;
  }
  timeOf(k) {
    return (k + 1) / REC_HZ;
  }
  get first() {
    return Math.max(0, this.count - this.cap);
  }

  /** Gọi ngay sau mỗi bước vật lý. */
  tick(ac, ap, wind, trafficT) {
    if (this.frozen) return;
    this.steps++;
    if (this.steps % EVERY) return;
    const i = this.count++ % this.cap,
      s = ac.surf,
      [g0, g1, g2] = ac.gear,
      [e0, e1] = ac.engines;
    this.buf.set(
      [
        ...ac.pos.toArray(),
        ...ac.quat.toArray(),
        ...ac.vel.toArray(),
        ...ac.accel.toArray(),
        s.elev,
        s.ail,
        s.rud,
        s.ths,
        s.spoiler,
        s.slat,
        s.flap,
        ac.gearPos,
        g0.comp,
        g1.comp,
        g2.comp,
        g0.spin,
        g1.spin,
        g2.spin,
        g0.steerAngle,
        e0.n1,
        e1.n1,
        e0.reverse,
        e1.reverse,
        ...wind.vec.toArray(),
        ac.nzF,
        ac.lever,
        ap.gammaCmd,
        ap.bankCmd,
        trafficT,
        ac.roughness,
        ac.scraping,
      ],
      i * STRIDE,
    );
    this.meta[i] = {
      ac: {
        onGround: ac.onGround,
        airTime: ac.airTime,
        flapLever: ac.flapLever,
        gearDown: ac.gearDown,
        spoilerLever: ac.spoilerLever,
        spoilerArmed: ac.spoilerArmed,
        groundSpoilers: ac.groundSpoilers,
        autobrake: ac.autobrake,
        parkBrake: ac.parkBrake,
        revLever: ac.revLever,
        alphaProt: ac.alphaProt,
        alphaFloor: ac.alphaFloor,
        landed: ac.landed,
        afloat: ac.afloat,
        spray: ac.spray,
        ditchValves: ac.ditchValves,
      },
      input: { pitch: ac.input.pitch, roll: ac.input.roll },
      skid: [g0.skid, g1.skid, g2.skid],
      ap: { engaged: ap.engaged, athr: ap.athr, flare: ap.flare, retard: ap.retard },
      mode: { ...ap.mode },
      sel: { ...ap.sel },
    };
  }

  /** Gốc toạ độ vừa được dời: tịnh tiến cả đoạn đã ghi để phim không bị gãy. */
  onShift({ dx, dy, dz }) {
    for (let i = 0, n = Math.min(this.count, this.cap); i < n; i++) {
      this.buf[i * STRIDE] += dx;
      this.buf[i * STRIDE + 1] += dy;
      this.buf[i * STRIDE + 2] += dz;
    }
  }

  /** type: 'contact' | 'say' | 'crash'. at: thời điểm xảy ra. */
  event(type, data = {}, at = this.t) {
    if (!this.frozen) this.events.push({ type, at, ...data });
  }

  /** Đoạn phim để xem lại, hoặc null nếu chưa có gì đáng xem. */
  clip() {
    if (this.count < REC_HZ) return null;
    const mark = this.crashAt ?? this.touchdownAt;
    if (mark === null) return null;
    const t0 = Math.max(this.timeOf(this.first), mark - PRE),
      last = this.timeOf(this.count - 1);
    if (t0 > mark) return null;
    return { t0, t1: this.crashAt !== null ? last : Math.min(last, mark + POST), mark, crash: this.crashAt !== null };
  }

  /** Nạp trạng thái tại thời điểm t vào máy bay. Trả về thời gian của máy bay khác trên sân. */
  apply(t, ac, ap, wind) {
    const f = clamp(t * REC_HZ - 1, this.first, this.count - 1),
      k = Math.min(Math.floor(f), Math.max(this.first, this.count - 2)),
      a = clamp(f - k, 0, 1),
      A = (k % this.cap) * STRIDE,
      B = (Math.min(k + 1, this.count - 1) % this.cap) * STRIDE,
      b = this.buf;
    let n = 0;
    const next = () => {
      const v = lerp(b[A + n], b[B + n], a);
      n++;
      return v;
    };
    ac.pos.set(next(), next(), next());
    // nội suy quaternion: chọn chiều ngắn rồi chuẩn hoá
    let dot = 0;
    for (let j = 0; j < 4; j++) dot += b[A + n + j] * b[B + n + j];
    const sg = dot < 0 ? -1 : 1,
      q = [0, 1, 2, 3].map((j) => lerp(b[A + n + j], b[B + n + j] * sg, a));
    ac.quat.set(...q).normalize();
    n += 4;
    ac.vel.set(next(), next(), next());
    ac.accel.set(next(), next(), next());
    const s = ac.surf;
    for (const key of ['elev', 'ail', 'rud', 'ths', 'spoiler', 'slat', 'flap']) s[key] = next();
    ac.gearPos = next();
    for (const g of ac.gear) g.comp = next();
    for (const g of ac.gear) g.spin = next();
    ac.gear[0].steerAngle = next();
    for (const e of ac.engines) e.n1 = next();
    for (const e of ac.engines) e.reverse = next();
    wind.vec.set(next(), next(), next());
    ac.nzF = next();
    ac.lever = next();
    ap.gammaCmd = next();
    ap.bankCmd = next();
    const A40 = b[A + n],
      B40 = b[B + n],
      trafficT = B40 < A40 ? A40 : lerp(A40, B40, a); // vòng lặp của máy bay kia quay về 0
    n++;
    ac.roughness = next();
    ac.scraping = next();

    const m = this.meta[(a < 0.5 ? k : Math.min(k + 1, this.count - 1)) % this.cap];
    Object.assign(ac, m.ac);
    Object.assign(ac.input, m.input);
    ac.gear.forEach((g, i) => (g.skid = m.skid[i]));
    Object.assign(ap, m.ap);
    Object.assign(ap.mode, m.mode);
    Object.assign(ap.sel, m.sel);
    ac.crashed = this.crashAt !== null && t >= this.crashAt;
    ac.computeDerived();
    ap.computeIls(ac);
    return trafficT;
  }
}

/** Chụp toàn bộ trạng thái bay hiện tại; trả về hàm khôi phục. */
export function snapshot(ac, ap, wind) {
  const vecs = ['pos', 'vel', 'quat', 'omega', 'accel'].map((k) => [k, ac[k].clone()]),
    own = pickPrimitives(ac),
    surf = { ...ac.surf },
    input = { ...ac.input },
    gear = ac.gear.map(pickPrimitives),
    engines = ac.engines.map(pickPrimitives),
    apOwn = pickPrimitives(ap),
    mode = { ...ap.mode },
    sel = { ...ap.sel },
    w = wind.vec.clone();
  return () => {
    for (const [k, v] of vecs) ac[k].copy(v);
    Object.assign(ac, own);
    Object.assign(ac.surf, surf);
    Object.assign(ac.input, input);
    ac.gear.forEach((g, i) => Object.assign(g, gear[i]));
    ac.engines.forEach((e, i) => Object.assign(e, engines[i]));
    Object.assign(ap, apOwn);
    Object.assign(ap.mode, mode);
    Object.assign(ap.sel, sel);
    wind.vec.copy(w);
    ac.computeDerived();
    ap.computeIls(ac);
  };
}
