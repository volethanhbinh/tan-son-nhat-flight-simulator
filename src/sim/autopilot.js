import { DEG, KT, FT, FPM, G, NM, clamp, lerp, smoothstep, wrapPi, wrap360, RAD, approach } from './units.js';
import { Engine } from './aircraft.js';
import { JOIN_AGL, machToIas, routeSpeed, flapSpeed, descentRate, turnRadius, turnLead } from './route.js';
import { newHold, holdSpeed, flyHold } from './hold.js';

/** Điểm nằm trên trục tiếp cận, cách ngưỡng out dặm và lệch phải off mét. */
export const ilsPoint = (rw, out = 8, off = 0) => ({
  x: rw.thr.x - rw.dir.x * out * NM + rw.right.x * off,
  z: rw.thr.z - rw.dir.z * out * NM + rw.right.z * off,
});
const BASE_OUT = 11, // dặm, gần nhất; bay cao hơn thì vòng rộng hơn
  BASE_CUT = 5.6, // dặm dọc trục cần để cắt từ chân đế vào trục
  BASE_OFF = 3.5 * NM;
const AP_MACH = 0.79; // ga tự động không vượt số Mach này
const LEAVE = 40000; // rời sân bay đi chừng này mét thì chuyển sang đường băng đến
export const RNP_MIN = 400, // ft trên ngưỡng: độ cao tối thiểu của tiếp cận RNP (số mô phỏng)
  GA_ACCEL = 1500, // ft trên mặt sân: hết TOGA, bắt đầu tăng tốc
  GA_ALT = 3000; // ft trên mặt sân: độ cao bay lại (số mô phỏng)
const HOLD_NEAR = 25 * NM; // điểm kế tiếp của lộ trình gần hơn thế thì chờ tại đó, xa hơn thì chờ ngay tại chỗ

/** Autopilot + Autothrust + ILS/autoland. */
export class Autopilot {
  constructor() {
    this.reset();
  }
  reset() {
    this.engaged = false;
    this.athr = false;
    this.sel = { spd: 180, hdg: 250, alt: 3000, vs: 0 };
    // cap: đang bay bằng dần vào độ cao đã chọn. rnp: tiếp cận bằng GPS thay cho ILS. drag: cần thêm lực cản
    this.mode = { lat: 'HDG', vert: 'ALT', armLoc: false, armGs: false, athr: '', thr: '', cap: false, rnp: false, drag: false };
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
    this.toga = false; // ga đang ở TOGA vì go-around
    this.around = null; // { trk, t, spd, rnp } từ lúc go-around tới khi hạ cánh
    this.wantRnp = false;
    this.events = [];
  }
  setRunway(rw) {
    this.runway = rw;
    this.mode.rnp = this.wantRnp || rw?.ils === false;
  }
  /** Chọn kiểu tiếp cận. Trả về kiểu thật sự dùng: đường băng không có ILS thì luôn là RNP. */
  setRnp(on) {
    this.wantRnp = on;
    this.setRunway(this.runway);
    return this.mode.rnp;
  }
  /** Đang bay chờ (hoặc đang bay tới điểm chờ). */
  get hold() {
    return this.nav?.hold || null;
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
    if (this.mode.rnp && this.mode.vert === 'GS' && this.ils?.h < RNP_MIN * FT) return null; // dưới độ cao tối thiểu phải bay tay
    this.engaged = true;
    this.flare = false;
    this.retard = false;
    if (!['LOC', 'GA'].includes(this.mode.lat) && !(this.mode.lat === 'NAV' && this.nav)) {
      this.mode.lat = 'HDG';
      this.sel.hdg = Math.round(ac.d.hdg) || 360;
    }
    if (this.mode.vert !== 'GS' && this.mode.vert !== 'SRS') {
      const dAlt = this.sel.alt - ac.d.alt;
      this.mode.vert = Math.abs(dAlt) < 150 ? 'ALT' : 'OP';
      if (this.plan?.on && this.plan.vert) this.manageAlt(ac);
    }
    this.bankCmd = clamp(ac.d.phi, -25 * DEG, 25 * DEG);
    return true;
  }
  toggleAthr(ac) {
    this.athr = this.toga || !this.athr; // đang ở TOGA mà bấm thì ga tự động nhận lại ngay
    this.toga = false;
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
    if (this.hold) this.hold.spd = false;
    if (this.around) this.around.spd = false;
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
    if (['ALT', 'CRZ', 'CLB', 'DES'].includes(this.mode.vert)) this.mode.vert = 'OP';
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

  // ---------- Bay chờ ----------
  /**
   * Bay chờ. p: điểm { x, z, n }; không có thì chờ tại điểm đang bay tới nếu còn gần, xa quá hoặc
   * chưa có điểm nào thì chờ ngay tại chỗ.
   */
  startHold(ac, p = null) {
    const h = newHold(0, false),
      from = this.nav,
      plan = this.plan?.on ? this.plan : null,
      dist = (q) => Math.hypot(q.x - ac.pos.x, q.z - ac.pos.z);
    if (this.hold) return this.nav;
    h.was = this.sel.spd;
    h.spd = true;
    if (p) this.setNav(p);
    else if (!from || from.ils || dist(from) > HOLD_NEAR) {
      h.over = h.here = true;
      h.back = this.mode.lat === 'NAV' && from ? { ...from, phase: '', close: false, away: false, told: false } : null;
      this.startNav({ x: ac.pos.x, z: ac.pos.z, n: 'vị trí hiện tại' });
    } else if (this.mode.armLoc) this.toggleApproach();
    if (plan?.on) h.vert = plan.vert; // thoát ra thì quản lý độ cao như trước
    const n = this.nav;
    h.course = h.over || dist(n) < 1500 ? ac.d.track : Math.atan2(n.x - ac.pos.x, -(n.z - ac.pos.z));
    n.hold = h;
    this.mode.lat = 'NAV';
    return n;
  }
  /** Thoát vòng chờ: về điểm chờ rồi bay tiếp; chờ tại chỗ thì đi tiếp ngay. */
  exitHold(ac) {
    const n = this.nav,
      h = this.hold;
    if (!h) return;
    n.hold = null;
    n.close = n.away = false;
    if (h.here) {
      if (h.back) this.nav = h.back;
      else this.clearNav(ac);
    }
    if (this.plan?.on) {
      if (h.vert) this.plan.vert = true;
    } else if (h.spd) this.sel.spd = h.was;
  }

  // ---------- Go-around ----------
  /** Đang tiếp cận hạ cánh thì TOGA nghĩa là bay lại, không phải cất cánh. */
  canGoAround(ac) {
    const m = this.mode;
    if (this.toga || ac.d.raFt > 5000 || ac.flapLever < 1) return false;
    if (ac.onGround && m.vert !== 'SRS') return false;
    return m.vert === 'GS' || m.lat === 'LOC' || m.armLoc || (ac.gearDown && ac.airTime > 30 && m.vert !== 'SRS');
  }
  goAround(ac) {
    const m = this.mode,
      rw = this.runway,
      d = ac.d;
    this.leavePlan();
    const on = rw && (m.lat === 'LOC' || m.armLoc || (this.ils?.valid && Math.abs(this.ils.cross) < 1500));
    this.around = { trk: on ? rw.course : d.track, t: 0, spd: true };
    this.sel.hdg = Math.round(wrap360(this.around.trk * RAD)) % 360;
    this.nav = null;
    m.armLoc = m.armGs = false;
    m.lat = 'GA';
    m.vert = 'SRS';
    this.srs = clamp(d.ias, d.vapp, Math.max(d.vls + 25, d.vapp));
    const level = rw?.airport?.level ? rw.airport.level(GA_ALT) : Math.round((d.alt - d.raFt + GA_ALT) / 100) * 100;
    this.sel.alt = Math.max(level, Math.round(d.alt / 500) * 500);
    this.toga = this.athr = true;
    this.retard = this.flare = false;
    this.leverOut = ac.lever = 1;
    ac.revLever = 0;
    ac.spoilerLever = 0;
    ac.spoilerArmed = false;
    this.events.push('ga');
  }
  /** Các bước sau khi bay lại: hết TOGA, đủ cao thì vòng về đúng kiểu tiếp cận cũ. */
  updateAround(dt, ac) {
    const a = this.around,
      m = this.mode,
      d = ac.d;
    a.t += dt;
    if (ac.onGround) {
      if (m.vert !== 'SRS' && ac.groundTime > 2) this.around = null;
      return;
    }
    if (m.vert === 'SRS' && d.raFt > GA_ACCEL && a.t > 5) {
      m.vert = 'OP';
      if (this.toga) this.events.push('ga-acc');
      this.toga = false;
    }
    if (m.vert !== 'SRS' && a.spd) this.sel.spd = clamp(flapSpeed(ac), 100, 340);
    if (m.lat === 'GA' && m.vert === 'ALT' && this.runway && Math.abs(d.alt - this.sel.alt) < 200) {
      this.startNav({ ils: true, n: `${m.rnp ? 'RNP' : 'ILS'} ${this.runway.name}` });
      if (this.runway.airport?.level) this.sel.alt = this.runway.airport.level(JOIN_AGL);
      m.vert = 'OP';
      this.events.push('ga-nav');
    }
    if (this.nav?.told && !m.armLoc && m.lat === 'NAV') m.armLoc = m.armGs = true;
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
    if (['CLB', 'CRZ', 'DES'].includes(this.mode.vert)) this.mode.vert = 'OP';
  }
  nextLeg() {
    const p = this.plan.next;
    this.startNav(p ? { ...p } : { ils: true, n: 'ILS ' + this.plan.arr.name });
  }
  /** Mét còn lại tới điểm đón ILS theo đường đang bay. */
  planLeft(ac) {
    const p = this.plan,
      c = ilsPoint(p.arr);
    if (this.hold?.entry) return p.toJoin(this.nav.x, this.nav.z, c); // đang vòng chờ: tính từ điểm chờ
    if (this.nav?.ils || !p.on || this.mode.lat === 'LOC') {
      const rw = p.arr,
        out = -((ac.pos.x - rw.thr.x) * rw.dir.x + (ac.pos.z - rw.thr.z) * rw.dir.z) - 8 * NM;
      // đang vòng ra chân đế thì cộng cả hai đoạn, đã trên trục thì tính dọc trục
      if (this.nav?.phase === 'base') {
        const b = ilsPoint(rw, this.nav.out, this.nav.side * BASE_OFF);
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
    if (!p.down && p.profile(p.left) < Math.min(d.alt, p.cruise) - 40) {
      p.down = true;
      this.events.push('plan-des');
    }
    if (p.down) {
      const h = this.hold;
      let to = p.join;
      if (h?.entry) {
        // vòng chờ: xuống tới mức mà từ điểm chờ còn hạ tiếp được bình thường
        h.alt ??= Math.max(p.join, Math.min(Math.ceil(p.profile(p.left) / 500), Math.round(d.alt / 500)) * 500);
        to = h.alt;
      }
      this.sel.alt = to;
      if (m.vert !== 'ALT' || d.alt > to + 300) m.vert = 'DES';
    } else {
      this.sel.alt = p.cruise;
      if (!['ALT', 'CRZ'].includes(m.vert) || Math.abs(p.cruise - d.alt) > 300) m.vert = 'CLB';
      else m.vert = 'CRZ';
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
    if (p.on && m.lat === 'NAV' && p.next && !this.hold) {
      // lượn đón đầu để ra khỏi điểm là đã nằm trên chặng sau
      const q = p.next,
        r = p.points[p.i + 1] || ilsPoint(p.arr),
        turn = wrapPi(Math.atan2(r.x - q.x, -(r.z - q.z)) - d.track);
      if (!this.nav || Math.hypot(q.x - ac.pos.x, q.z - ac.pos.z) < turnLead(d.gs, turn)) this.passPoint();
    }
    p.left = this.planLeft(ac);
    p.setWind(ac.env.wind, ac.pos.x, ac.pos.z, ilsPoint(p.arr));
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
    for (const n of [this.nav, this.hold?.back]) if (n && !n.ils) shift.point(n);
  }
  /** Các điểm còn phải đi qua, để vẽ lên bản đồ và ND. */
  navPath() {
    const n = this.nav,
      p = this.plan,
      rw = p?.on ? p.arr : this.runway;
    if (!n) return [];
    if (!n.ils) {
      if (!p?.on) return [n];
      return [...(n.hold?.here ? [n] : []), ...p.points.slice(p.i), ilsPoint(rw), rw.thr];
    }
    const end = [rw.thr];
    if (n.phase !== 'final') end.unshift(ilsPoint(rw, n.join));
    if (n.phase === 'base') end.unshift(ilsPoint(rw, n.out, n.side * BASE_OFF));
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
    if (n.hold) {
      const { err, ff } = flyHold(n, ac, () => this.steer(n, ac));
      this.bankFF = ff;
      if (n.hold.laps > (n.hold.told || 0)) {
        n.hold.told = n.hold.laps;
        this.events.push('hold-lap');
      } else if (n.hold.entry && !n.hold.in) {
        n.hold.in = true;
        this.events.push('hold-in');
      }
      return err;
    }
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
        apart = (ac.vel.x * rw.right.x + ac.vel.z * rw.right.z) * Math.sign(cross) > 5 && Math.abs(cross) > 800, // đang bay xa dần khỏi trục
        room = Math.hypot(c.x - ac.pos.x, c.z - ac.pos.z) > 5 * NM || (!apart && Math.abs(wrapPi(rw.course - d.track)) < 60 * DEG),
        h = Math.min(d.alt, this.sel.alt) * FT - ac.env.elev - (rw.y || 0);
      n.phase = room && Math.abs(wrapPi(brg - rw.course)) < 60 * DEG ? 'join' : 'base';
      // vào tới trục khi còn ở dưới đường dốc 3 độ
      n.out = clamp(h / Math.tan(3 * DEG) / NM + BASE_CUT, BASE_OUT, 16);
      n.side = Math.abs(cross) > NM ? Math.sign(cross) : rw.right.z < 0 ? 1 : -1; // mặc định phía bắc, tránh trung tâm
    }
    if (n.phase === 'base') {
      const e = this.steer(ilsPoint(rw, n.out, n.side * BASE_OFF), ac);
      if (e !== null) return e;
      n.phase = 'final';
    }
    if (n.phase === 'join') {
      const closing = -(ac.vel.x * rw.right.x + ac.vel.z * rw.right.z) * Math.sign(cross),
        p = ilsPoint(rw);
      // cắt vào trục càng vuông góc thì phải vào càng xa, để lượn xong vẫn còn ở dưới đường dốc
      if (Math.abs(cross) > 4000) {
        const a = Math.abs(wrapPi(Math.atan2(p.x - ac.pos.x, -(p.z - ac.pos.z)) - rw.course));
        n.join = 8 + 3 * clamp(a / DEG / 35 - 0.7, 0, 1);
      }
      const e = Math.abs(cross) < Math.max(300, closing * 15) ? null : this.steer(ilsPoint(rw, n.join), ac);
      if (e !== null) return e;
      n.phase = 'final';
    }
    if (dist < 0) return done(rw.hdgDeg);
    // cắt vào trục ở chỗ này thì đã cao quá đường dốc, không bắt được nữa: vòng ra chân đế làm lại
    const low = Math.min(this.ils.h, this.sel.alt * FT - ac.env.elev - (rw.y || 0)),
      at = dist - Math.abs(cross) / Math.tan(35 * DEG);
    if (!n.told && (n.tries || 0) < 2 && low > 300 && at * Math.tan(3 * DEG) < low - 140) {
      n.tries = (n.tries || 0) + 1;
      n.phase = 'base';
      n.out = clamp(low / Math.tan(3 * DEG) / NM + BASE_CUT + 1, BASE_OUT, 17);
      n.side = Math.abs(cross) > 600 ? Math.sign(cross) : n.side;
      n.close = n.away = false;
      return this.steer(ilsPoint(rw, n.out, n.side * BASE_OFF), ac) ?? 0;
    }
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
    if (this.around) this.updateAround(dt, ac);
    const h = this.hold;
    if (h?.spd && (!this.plan?.on || this.plan.spd)) {
      const n = this.nav;
      if (h.entry || Math.hypot(n.x - ac.pos.x, n.z - ac.pos.z) < 10 * NM) this.sel.spd = holdSpeed(ac);
    }
    const ils = this.ils,
      rw = this.runway;

    // ---- Autothrust ----
    m.athr = m.thr = '';
    if (this.toga) {
      ac.lever = this.leverOut = 1;
      m.athr = m.thr = 'TOGA';
    } else if (this.athr && !ac.onGround) {
      // đang theo G/S thì chắc chắn là hạ cánh, cánh tà nấc nào cũng phải đóng ga; nếu không ga kẹt lại sau khi chạm đất
      const landing = m.vert === 'GS' || ac.flapLever >= 3;
      // đáp nước thì đóng ga sớm hơn: chậm lại thì mũi mới ngóc đủ cao
      if (!this.retard && d.raFt < (this.engaged ? 30 : ac.ditchAid ? 70 : 20) && d.vs < 0 && landing) {
        this.retard = true;
        this.events.push('retard');
      }
      if (d.raFt > 400) this.retard = false;
      let want = 0;
      m.athr = this.retard ? 'RETARD' : 'SPEED';
      if (!this.retard) {
        const byMach = machToIas(AP_MACH, d.air),
          tgt = clamp(Math.min(this.sel.spd, byMach), d.vls - 1, d.vmax - 3);
        const acc = clamp((tgt - d.ias) * KT * 0.14, -1.1, 1.1);
        const T = ac.mass * (acc + G * Math.sin(d.gamma)) + ac.dragN;
        want = Math.min(Engine.leverFor(T / 2, d.air, d.mach), 0.9);
        const up = m.vert === 'CLB' || (m.vert === 'OP' && this.sel.alt > d.alt);
        this.idling = this.leverOut < (this.idling ? 0.12 : 0.04);
        m.thr = up ? 'THR CLB' : m.vert === 'OP' || (m.vert === 'DES' && this.idling) ? 'THR IDLE' : d.alt > 24000 && this.sel.spd >= byMach - 12 ? 'MACH' : 'SPEED';
      } else m.thr = 'RETARD';
      this.leverOut = clamp(this.leverOut + clamp((want - this.leverOut) * 2, -0.35, 0.35) * dt, 0, 1);
      ac.lever = this.leverOut;
    } else if (this.athr && this.retard) {
      ac.lever = this.leverOut = 0;
      m.athr = m.thr = 'RETARD';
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
    // vào trục muộn, đang cao hơn đường dốc một chút mà còn xa thì bắt luôn rồi xuống nhanh hơn để nhập vào
    const above = ils ? ils.h - ils.gsH : 0;
    if (m.armGs && m.lat === 'LOC' && ils?.gsValid && above > -28 && above < (ils.dist > 4 * NM ? 150 : 28)) {
      m.vert = 'GS';
      m.armGs = false;
      this.events.push('gs');
    }
    if (m.rnp && m.vert === 'GS' && this.engaged && ils && ils.h < RNP_MIN * FT) {
      this.engaged = false; // tới độ cao tối thiểu: phần còn lại bay tay
      this.events.push('rnp-min');
    }

    // ---- Kênh ngang ----
    let err;
    this.bankFF = 0;
    if (m.lat === 'LOC' && rw) err = this.trackCentre(d);
    else if (m.lat === 'NAV' && this.nav && !ac.onGround) err = this.navError(ac);
    else if (m.lat === 'GA') err = wrapPi(this.around.trk - d.track);
    else err = wrapPi(this.sel.hdg * DEG - d.psi);
    const lim = (d.raFt < 200 ? 8 : this.hold?.entry ? 28 : 25) * DEG;
    const want = clamp(Math.atan((V * 0.2 * err) / G) + this.bankFF, -lim, lim);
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
    } else if (m.vert === 'SRS') {
      // giữ tốc độ bằng độ chúc ngóc: góc lên vừa bằng lực đẩy dư, cộng phần sửa tốc độ; không bao giờ cho xuống
      const climb = (ac.engines[0].thrust + ac.engines[1].thrust - ac.dragN) / (ac.mass * G),
        g = clamp(climb + (d.ias - this.srs) * 0.45 * DEG, 0.5 * DEG, 12 * DEG);
      vs = V * Math.sin(Math.min(g, 17 * DEG - d.alpha));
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
        vs = h?.entry ? clamp(dA * 0.08, -1500 * FPM, 0) : descentRate(ac, this.plan, this.sel.spd);
        if (d.alt - this.sel.alt < 60) m.vert = 'ALT';
      }
      if (m.vert === 'ALT' || m.vert === 'CRZ') vs = clamp(dA * 0.11, -11, 13);
      if (vs > 0 && d.ias < d.vls + 3) vs *= clamp((d.ias - d.vls + 8) / 11, 0, 1); // ưu tiên tốc độ
    }
    const level = m.vert === 'ALT' || m.vert === 'CRZ';
    if (level && !this.level) m.cap = true;
    if (!level || (Math.abs(this.sel.alt - d.alt) < 40 && Math.abs(d.vs) < 200 * FPM)) m.cap = false;
    this.level = level;
    const high = m.vert === 'DES' && !h?.entry ? d.alt - this.plan.profile(this.plan.left) : 0,
      fast = m.vert === 'DES' ? d.ias - this.sel.spd : 0;
    m.drag = m.drag ? high > 300 || fast > 8 : high > 900 || fast > 16;
    this.gammaCmd = clamp(Math.asin(clamp(vs / V, -0.3, 0.35)) + lead, -10 * DEG, 15 * DEG);

    if (ac.onGround && (this.engaged || (this.athr && this.retard)) && d.gs < 20) {
      const was = this.engaged;
      this.engaged = false;
      this.athr = false;
      this.retard = false;
      m.vert = 'ALT';
      m.lat = 'HDG';
      if (was) this.events.push('ap-off');
    }
  }

  /** Tốc độ chúc ngóc yêu cầu (rad/s), chưa gồm bù lượn vòng. */
  pitchRate(d, ac) {
    const k = this.flare ? 2.4 : 1.15;
    return clamp(k * (this.gammaCmd - d.gamma - ac.gammaDot / Math.max(d.La, 0.25)), -3.2 * DEG, 3.2 * DEG);
  }
}
