import { DEG, KT, FT, FPM, G, clamp, lerp, smoothstep, wrapPi, approach } from './units.js';
import { Engine } from './aircraft.js';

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
    const h = Math.max(ac.d.ra, 0);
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
    if (this.mode.lat !== 'LOC') {
      this.mode.lat = 'HDG';
      this.sel.hdg = Math.round(ac.d.hdg) || 360;
    }
    if (this.mode.vert !== 'GS') {
      const dAlt = this.sel.alt - ac.d.alt;
      this.mode.vert = Math.abs(dAlt) < 150 ? 'ALT' : 'OP';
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
    this.sel.spd = clamp(v, 100, 340);
  }
  setHdg(v) {
    this.sel.hdg = ((Math.round(v) % 360) + 360) % 360;
    if (this.mode.lat !== 'LOC') this.mode.lat = 'HDG';
  }
  setAlt(v) {
    this.sel.alt = clamp(v, 500, 39000);
    if (this.mode.vert === 'ALT') this.mode.vert = 'OP';
  }
  setVs(v) {
    this.sel.vs = clamp(v, -6000, 6000);
    if (this.mode.vert !== 'GS') this.mode.vert = 'VS';
  }

  update(dt, ac) {
    const d = ac.d,
      m = this.mode,
      V = Math.max(d.tas, 40);
    this.computeIls(ac);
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
        const tgt = clamp(this.sel.spd, d.vls - 1, d.vmax - 3);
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
    if (m.lat === 'LOC' && rw) {
      const k = clamp(Math.abs(ils.dist) / 12000, 0, 1);
      const cut = clamp(ils.cross / lerp(330, 1100, k), -1, 1) * 35 * DEG;
      err = wrapPi(rw.course - cut - d.track);
    } else err = wrapPi(this.sel.hdg * DEG - d.psi);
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
