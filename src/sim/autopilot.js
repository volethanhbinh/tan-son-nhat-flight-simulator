import { DEG, KT, FT, FPM, G, NM, clamp, lerp, smoothstep, wrapPi, approach } from './units.js';
import { Engine } from './aircraft.js';
import { machToIas, routeSpeed, descentRate, profileAlt, turnRadius, turnLead } from './route.js';

/** Điểm nằm trên trục tiếp cận, cách ngưỡng out dặm và lệch phải off mét. */
export const ilsPoint = (rw, out = 8, off = 0) => ({
  x: rw.thr.x - rw.dir.x * out * NM + rw.right.x * off,
  z: rw.thr.z - rw.dir.z * out * NM + rw.right.z * off,
});
const BASE_OUT = 11,
  BASE_OFF = 3.5 * NM;
const AP_MACH = 0.79; // ga tự động không vượt số Mach này
const LEAVE = 40000; // rời sân bay đi chừng này mét thì chuyển sang đường băng đến

/** Autopilot + Autothrust + ILS/autoland. */
export class Autopilot {
  constructor() {
    this.reset();
  }
  reset() {
    this.engaged = false;
    this.athr = false;
    this.sel = { spd: 180, hdg: 250, alt: 3000, vs: 0 };
    this.mode = { lat: 'HDG', vert: 'ALT', armLoc: false, armGs: false, athr: '' };
    this.bankCmd = 0;
    this.pedal = 0;
    this.gammaCmd = 0;
    this.leverOut = 0;
    this.ils = null;
    this.runway = null;
    this.nav = null;
    this.plan = null;
    this.retard = false;
    this.flare = false;
    this.events = [];
  }
  setRunway(rw) {
    this.runway = rw;
  }

  /** Tính độ lệch ILS so với đường băng đang chọn. */
  computeIls(ac) {
    const rw = this.runway;
    if (!rw) {
      this.ils = null;
      return;
    }
    const i = this.ils || (this.ils = {});
    const dx = ac.pos.x - rw.thr.x,
      dz = ac.pos.z - rw.thr.z;
    const along = dx * rw.dir.x + dz * rw.dir.z; // + = đã qua ngưỡng
    const cross = dx * rw.right.x + dz * rw.right.z; // + = lệch phải
    const toLoc = rw.length + 300 - along; // đài LOC ở cuối đường băng
    const toGs = rw.gsOffset - along;
    const h = Math.max(ac.d.wheelY - (rw.y || 0), 0); // so với ngưỡng đường băng, không phải mặt đất bên dưới
    const locDev = Math.atan2(cross, Math.max(toLoc, 50)) / DEG;
    const gsAng = Math.atan2(h, Math.max(toGs, 1)) / DEG;
    const headingOk = Math.abs(wrapPi(ac.d.track - rw.course)) < 110 * DEG;
    i.along = along;
    i.cross = cross;
    i.dist = toGs;
    i.locDots = clamp(locDev / 0.8, -2.5, 2.5); // + = máy bay lệch phải
    i.gsDots = clamp((gsAng - 3) / 0.35, -2.5, 2.5); // + = cao hơn
    i.gsH = Math.max(toGs, 0) * Math.tan(3 * DEG);
    i.h = h;
    i.valid = headingOk && toLoc > 0 && toLoc < 46000 && Math.abs(locDev) < 35;
    i.gsValid = i.valid && toGs > 0 && toGs < 37000 && Math.abs(locDev) < 8;
  }

  /** Trả về true/false, hoặc null nếu chưa đủ điều kiện bật. */
  toggleAp(ac) {
    if (this.engaged) {
      this.engaged = false;
      this.events.push('ap-off');
      return false;
    }
    if (ac.onGround || ac.d.raFt < 100) return null;
    this.engaged = true;
    this.flare = false;
    this.retard = false;
    if (this.mode.lat !== 'LOC' && !(this.mode.lat === 'NAV' && this.nav)) {
      this.mode.lat = 'HDG';
      this.sel.hdg = Math.round(ac.d.hdg) || 360;
    }
    if (this.mode.vert !== 'GS') {
      const dAlt = this.sel.alt - ac.d.alt;
      this.mode.vert = Math.abs(dAlt) < 150 ? 'ALT' : 'OP';
      if (this.plan?.on && this.plan.vert) this.manageAlt(ac);
    }
    this.bankCmd = clamp(ac.d.phi, -25 * DEG, 25 * DEG);
    return true;
  }
  toggleAthr(ac) {
    this.athr = !this.athr;
    this.retard = false;
    if (this.athr) {
      this.sel.spd = clamp(Math.round(ac.d.ias), 100, 340);
      this.leverOut = ac.lever;
    }
    return this.athr;
  }
  toggleApproach() {
    const on = !(this.mode.armLoc || this.mode.lat === 'LOC');
    if (on) {
      this.mode.armLoc = true;
      this.mode.armGs = true;
    } else {
      this.mode.armLoc = this.mode.armGs = false;
      if (this.mode.lat === 'LOC') {
        this.mode.lat = 'HDG';
        if (this.runway) this.sel.hdg = Math.round(this.runway.hdgDeg);
      }
      if (this.mode.vert === 'GS') this.mode.vert = 'OP';
    }
    return on;
  }
  setSpd(v) {
    if (this.plan) this.plan.spd = false;
    this.sel.spd = clamp(v, 100, 340);
  }
  setHdg(v) {
    this.sel.hdg = ((Math.round(v) % 360) + 360) % 360;
    if (this.mode.lat !== 'LOC') this.mode.lat = 'HDG';
    this.nav = null;
    this.leavePlan();
  }
  setAlt(v) {
    this.sel.alt = clamp(v, 500, 39000);
    if (this.plan) this.plan.vert = false;
    if (['ALT', 'CLB', 'DES'].includes(this.mode.vert)) this.mode.vert = 'OP';
  }
  setVs(v) {
    this.sel.vs = clamp(v, -6000, 6000);
    if (this.plan) this.plan.vert = false;
    if (this.mode.vert !== 'GS') this.mode.vert = 'VS';
  }

  // ---------- Dẫn đường (NAV) ----------
  /** Bay tới { x, z, n }, hoặc { ils: true, n } để ra trục tiếp cận của đường băng đang chọn. */
  setNav(p) {
    this.leavePlan();
    this.startNav(p);
  }
  startNav(p) {
    if (this.mode.armLoc || this.mode.lat === 'LOC') this.toggleApproach();
    this.nav = { ...p, phase: '', side: 0, close: false, away: false, told: false };
    this.mode.lat = 'NAV';
  }
  clearNav(ac) {
    this.nav = null;
    this.leavePlan();
    if (this.mode.lat !== 'NAV') return;
    this.mode.lat = 'HDG';
    this.sel.hdg = Math.round(ac.d.hdg) % 360;
  }

  // ---------- Bay theo lộ trình ----------
  /** Nhận kế hoạch bay (FlightPlan) và theo từ điểm kế tiếp. */
  setPlan(plan) {
    this.plan = plan;
    this.followPlan();
  }
  /** Theo (lại) lộ trình: hướng, độ cao, tốc độ đều do lộ trình quyết định. */
  followPlan() {
    const p = this.plan;
    if (!p) return;
    p.on = p.vert = p.spd = true;
    if (!p.arriving || p.next) this.sel.alt = p.cruise;
    this.nextLeg();
    if (this.engaged) this.mode.vert = 'CLB';
  }
  /** Người lái tự chọn hướng hay điểm đến khác: tạm rời lộ trình, vẫn giữ để có thể quay lại. */
  leavePlan() {
    const p = this.plan;
    if (!p?.on) return;
    p.on = p.vert = p.spd = false;
    if (this.mode.vert === 'CLB' || this.mode.vert === 'DES') this.mode.vert = 'OP';
  }
  nextLeg() {
    const p = this.plan.next;
    this.startNav(p ? { ...p } : { ils: true, n: 'ILS ' + this.plan.arr.name });
  }
  /** Mét còn lại tới điểm đón ILS theo đường đang bay. */
  planLeft(ac) {
    const p = this.plan,
      c = ilsPoint(p.arr);
    if (this.nav?.ils || !p.on || this.mode.lat === 'LOC') {
      const rw = p.arr,
        out = -((ac.pos.x - rw.thr.x) * rw.dir.x + (ac.pos.z - rw.thr.z) * rw.dir.z) - 8 * NM;
      // đang vòng ra chân đế thì cộng cả hai đoạn, đã trên trục thì tính dọc trục
      if (this.nav?.phase === 'base') {
        const b = ilsPoint(rw, BASE_OUT, this.nav.side * BASE_OFF);
        return Math.hypot(b.x - ac.pos.x, b.z - ac.pos.z) + Math.hypot(c.x - b.x, c.z - b.z);
      }
      if (this.mode.lat === 'LOC' || this.nav?.phase === 'final') return Math.max(0, out);
    }
    return p.toJoin(ac.pos.x, ac.pos.z, c);
  }
  /** Chọn lên, giữ hay xuống theo hồ sơ độ cao của lộ trình. */
  manageAlt(ac) {
    const p = this.plan,
      m = this.mode,
      d = ac.d;
    if (m.vert === 'GS') return;
    p.left = this.planLeft(ac);
    if (!p.down && profileAlt(p.left, p.join) < Math.min(d.alt, p.cruise) - 40) {
      p.down = true;
      this.events.push('plan-des');
    }
    if (p.down) {
      this.sel.alt = p.join;
      if (m.vert !== 'ALT' || d.alt > p.join + 300) m.vert = 'DES';
    } else {
      this.sel.alt = p.cruise;
      if (m.vert !== 'ALT' || Math.abs(p.cruise - d.alt) > 300) m.vert = 'CLB';
    }
  }
  /** Việc của lộ trình mỗi bước: đổi điểm, đổi đường băng, tốc độ, độ cao. */
  updatePlan(ac) {
    const p = this.plan,
      m = this.mode,
      d = ac.d;
    if (ac.onGround) return;
    const from = p.from.off;
    if (!p.arriving && (Math.hypot(ac.pos.x - from.x, ac.pos.z - from.z) > LEAVE || !p.next)) {
      p.arriving = true;
      this.setRunway(p.arr);
      this.computeIls(ac);
      this.events.push('plan-arr');
    }
    if (p.on && m.lat === 'NAV' && p.next) {
      // lượn đón đầu để ra khỏi điểm là đã nằm trên chặng sau
      const q = p.next,
        r = p.points[p.i + 1] || ilsPoint(p.arr),
        turn = wrapPi(Math.atan2(r.x - q.x, -(r.z - q.z)) - d.track);
      if (!this.nav || Math.hypot(q.x - ac.pos.x, q.z - ac.pos.z) < turnLead(d.gs, turn)) this.passPoint();
    }
    p.left = this.planLeft(ac);
    if (p.vert) this.manageAlt(ac);
    if (p.spd) this.sel.spd = clamp(routeSpeed(ac, p.left, p.arriving), 100, 340);
    if (p.on && this.nav?.told && !m.armLoc && m.lat === 'NAV') m.armLoc = m.armGs = true;
  }
  passPoint() {
    this.lastNav = this.plan.next.name;
    this.plan.i++;
    this.events.push('plan-next');
    this.nextLeg();
  }
  /** Gốc toạ độ vừa được dời: điểm đến phải theo sang hệ mới. */
  onShift(shift) {
    this.plan?.place(shift.to);
    if (this.nav && !this.nav.ils) shift.point(this.nav);
  }
  /** Các điểm còn phải đi qua, để vẽ lên bản đồ và ND. */
  navPath() {
    const n = this.nav,
      p = this.plan,
      rw = p?.on ? p.arr : this.runway;
    if (!n) return [];
    if (!n.ils) return p?.on ? [...p.points.slice(p.i), ilsPoint(rw), rw.thr] : [n];
    const end = [rw.thr];
    if (n.phase !== 'final') end.unshift(ilsPoint(rw));
    if (n.phase === 'base') end.unshift(ilsPoint(rw, BASE_OUT, n.side * BASE_OFF));
    return end;
  }
  /** Sai lệch hướng để bay thẳng tới p; null khi đã tới. */
  steer(p, ac) {
    const n = this.nav,
      d = ac.d,
      dx = p.x - ac.pos.x,
      dz = p.z - ac.pos.z,
      dist = Math.hypot(dx, dz),
      e = wrapPi(Math.atan2(dx, -dz) - d.track),
      ahead = Math.abs(e) < 90 * DEG,
      R = turnRadius(d.gs),
      side = Math.abs(Math.sin(e)) * dist;
    if (dist < 700 || (n.close && !ahead)) return null;
    n.close = ahead && dist < 1200;
    // điểm nằm lọt trong vòng lượn thì vòng mãi cũng không tới: bay thẳng ra xa rồi mới quay lại
    if (n.away) n.away = dist < 2.6 * R;
    else n.away = (side > 500 || !ahead) && Math.hypot(Math.cos(e) * dist, side - R) < R * 0.95;
    return n.away ? 0 : e;
  }
  /** Luật bám trục đường băng, dùng chung cho LOC và chặng cuối của NAV. */
  trackCentre(d) {
    const { ils, runway: rw } = this,
      k = clamp(Math.abs(ils.dist) / 12000, 0, 1),
      cut = clamp(ils.cross / lerp(330, 1100, k), -1, 1) * 35 * DEG;
    return wrapPi(rw.course - cut - d.track);
  }
  navError(ac) {
    const n = this.nav,
      rw = this.runway,
      d = ac.d,
      done = (hdg) => {
        this.events.push('nav-done');
        this.lastNav = n.n;
        this.nav = null;
        this.mode.lat = 'HDG';
        this.sel.hdg = ((Math.round(hdg) % 360) + 360) % 360;
        return 0;
      };
    if (!n.ils) {
      const e = this.steer(n, ac);
      if (e !== null) return e;
      if (!this.plan?.on) return done(d.hdg);
      this.passPoint();
      return 0;
    }
    const { cross, dist } = this.ils;
    if (!n.phase) {
      // đang ở phía ngoài thì vào thẳng, còn lại thì vòng ra chân đế cùng phía với máy bay
      const c = ilsPoint(rw),
        brg = Math.atan2(c.x - ac.pos.x, -(c.z - ac.pos.z)),
        // đủ chỗ để quay mũi, hoặc mũi đã hướng sẵn vào sân bay
        room = Math.hypot(c.x - ac.pos.x, c.z - ac.pos.z) > 5 * NM || Math.abs(wrapPi(rw.course - d.track)) < 60 * DEG;
      n.phase = room && Math.abs(wrapPi(brg - rw.course)) < 60 * DEG ? 'join' : 'base';
      n.side = Math.abs(cross) > NM ? Math.sign(cross) : rw.right.z < 0 ? 1 : -1; // mặc định phía bắc, tránh trung tâm
    }
    if (n.phase === 'base') {
      const e = this.steer(ilsPoint(rw, BASE_OUT, n.side * BASE_OFF), ac);
      if (e !== null) return e;
      n.phase = 'final';
    }
    if (n.phase === 'join') {
      const closing = -(ac.vel.x * rw.right.x + ac.vel.z * rw.right.z) * Math.sign(cross),
        e = Math.abs(cross) < Math.max(300, closing * 15) ? null : this.steer(ilsPoint(rw), ac);
      if (e !== null) return e;
      n.phase = 'final';
    }
    if (dist < 0) return done(rw.hdgDeg);
    let e = this.trackCentre(d);
    // đang quay lưng lại sân bay và còn xa trục: luôn vòng về phía trục
    if (Math.abs(e) > 90 * DEG && Math.abs(cross) > 3000) e = Math.abs(e) * Math.sign(cross);
    if (!n.told && Math.abs(cross) < 300 && Math.abs(e) < 15 * DEG) {
      n.told = true;
      this.events.push('nav-ils');
    }
    return e;
  }

  update(dt, ac) {
    const d = ac.d,
      m = this.mode,
      V = Math.max(d.tas, 40);
    this.computeIls(ac);
    if (this.plan) this.updatePlan(ac);
    const ils = this.ils,
      rw = this.runway;

    // ---- Autothrust ----
    m.athr = '';
    if (this.athr && !ac.onGround) {
      // đang theo G/S thì chắc chắn là hạ cánh, cánh tà nấc nào cũng phải đóng ga; nếu không ga kẹt lại sau khi chạm đất
      const landing = m.vert === 'GS' || ac.flapLever >= 3;
      if (!this.retard && d.raFt < (this.engaged ? 30 : 20) && d.vs < 0 && landing) {
        this.retard = true;
        this.events.push('retard');
      }
      if (d.raFt > 400) this.retard = false;
      let want = 0;
      m.athr = this.retard ? 'RETARD' : 'SPEED';
      if (!this.retard) {
        const tgt = clamp(Math.min(this.sel.spd, machToIas(AP_MACH, d.air)), d.vls - 1, d.vmax - 3);
        const acc = clamp((tgt - d.ias) * KT * 0.14, -1.1, 1.1);
        const T = ac.mass * (acc + G * Math.sin(d.gamma)) + ac.dragN;
        want = Math.min(Engine.leverFor(T / 2, d.air, d.mach), 0.9);
      }
      this.leverOut = clamp(this.leverOut + clamp((want - this.leverOut) * 2, -0.35, 0.35) * dt, 0, 1);
      ac.lever = this.leverOut;
    } else if (this.athr && this.retard) {
      ac.lever = this.leverOut = 0;
      m.athr = 'RETARD';
    } else if (this.athr) this.leverOut = ac.lever;

    // ---- Bắt ILS (kể cả khi tắt AP, để Flight Director chỉ dẫn) ----
    if (m.armLoc && ils?.valid) {
      const closing = -(ac.vel.x * rw.right.x + ac.vel.z * rw.right.z) * Math.sign(ils.cross);
      if (Math.abs(ils.cross) < Math.max(150, closing * 15)) {
        m.lat = 'LOC';
        m.armLoc = false;
        this.nav = null;
        this.events.push('loc');
      }
    }
    if (m.armGs && m.lat === 'LOC' && ils?.gsValid && Math.abs(ils.h - ils.gsH) < 28) {
      m.vert = 'GS';
      m.armGs = false;
      this.events.push('gs');
    }

    // ---- Kênh ngang ----
    let err;
    if (m.lat === 'LOC' && rw) err = this.trackCentre(d);
    else if (m.lat === 'NAV' && this.nav && !ac.onGround) err = this.navError(ac);
    else err = wrapPi(this.sel.hdg * DEG - d.psi);
    const lim = (d.raFt < 200 ? 8 : 25) * DEG;
    const want = clamp(Math.atan((V * 0.2 * err) / G), -lim, lim);
    this.bankCmd = approach(this.bankCmd, want, 6 * DEG, dt);
    this.pedal = 0;
    if (m.lat === 'LOC' && rw) {
      if (ac.onGround) {
        const tErr = wrapPi(rw.course - clamp(ils.cross / 60, -1, 1) * 6 * DEG - d.track);
        this.pedal = clamp(tErr * 7 - d.r * 2, -1, 1);
      } else if (d.raFt < 35) {
        this.pedal = clamp(wrapPi(rw.course - d.psi) / (9 * DEG), -0.9, 0.9) * (1 - smoothstep(12, 35, d.raFt));
      }
    }

    // ---- Kênh dọc ----
    this.flare = false;
    let vs = 0,
      lead = 0;
    if (m.vert === 'GS' && rw) {
      const base = -d.gs * Math.tan(3 * DEG);
      vs = base + clamp((ils.gsH - ils.h) * 0.22, -4, 4);
      if (d.raFt < 100) vs = base + clamp((ils.gsH - ils.h) * 0.12, -0.8, 0.8);
      if (d.raFt < 55) {
        // kéo bằng theo hàm mũ
        this.flare = true;
        vs = Math.max(-(Math.max(d.ra, 0) * 0.235 + 0.55), base);
        if (vs > base) lead = ((0.235 * Math.max(-d.vs, 0)) / V) * (1 / Math.max(d.La, 0.3) + 0.42);
      }
    } else {
      const dA = (this.sel.alt - d.alt) * FT;
      const near = Math.abs(dA) < Math.max(40, Math.abs(d.vs) * 9);
      if (m.vert === 'VS') {
        vs = this.sel.vs * FPM;
        if (near && Math.sign(dA) === Math.sign(vs || dA)) m.vert = 'ALT';
      } else if (m.vert === 'OP') {
        vs = (dA > 0 ? 2000 : -1500) * FPM;
        if (near) m.vert = 'ALT';
      }
      if (m.vert === 'CLB') {
        // lên nhanh nhất có thể mà vẫn giữ được tốc độ, càng cao càng thoải dần
        vs = dA > 0 ? 2500 * FPM * clamp((d.ias - Math.min(this.sel.spd, machToIas(AP_MACH, d.air)) + 14) / 12, 0.12, 1) : 0;
        if (near) m.vert = 'ALT';
      } else if (m.vert === 'DES') {
        vs = descentRate(ac, this.plan.left, this.plan.join);
        if (d.alt - this.plan.join < 60) m.vert = 'ALT';
      }
      if (m.vert === 'ALT') vs = clamp(dA * 0.11, -11, 13);
      if (vs > 0 && d.ias < d.vls + 3) vs *= clamp((d.ias - d.vls + 8) / 11, 0, 1); // ưu tiên tốc độ
    }
    this.gammaCmd = clamp(Math.asin(clamp(vs / V, -0.3, 0.35)) + lead, -10 * DEG, 15 * DEG);

    if (ac.onGround && this.engaged && d.gs < 20) {
      this.engaged = false;
      this.athr = false;
      this.retard = false;
      m.vert = 'ALT';
      m.lat = 'HDG';
      this.events.push('ap-off');
    }
  }

  /** Tốc độ chúc ngóc yêu cầu (rad/s), chưa gồm bù lượn vòng. */
  pitchRate(d, ac) {
    const k = this.flare ? 2.4 : 1.15;
    return clamp(k * (this.gammaCmd - d.gamma - ac.gammaDot / Math.max(d.La, 0.25)), -3.2 * DEG, 3.2 * DEG);
  }
}
