import { Vector3, Quaternion, Euler } from 'three';
import { DEG, RAD, KT, FT, G, FIELD_ELEV, clamp, lerp, smoothstep, table, approach, isa, tasToCas } from './units.js';
import { Ditch } from './ditch.js';
import { A320, GEAR, HARD_POINTS, FLAP_CONF, AERO } from './a320data.js';

const _v = new Vector3(),
  _w = new Vector3(),
  _f = new Vector3(),
  _t = new Vector3(),
  _r = new Vector3();
const _fwd = new Vector3(),
  _side = new Vector3(),
  _q = new Quaternion(),
  _e = new Euler();
const UP = new Vector3(0, 1, 0);

const thrustLapse = (air, mach) => Math.pow(air.rho / 1.225, 0.85) * (1 - 0.5 * mach + 0.22 * mach * mach);
const idleN1 = (mach) => 20 + 9 * clamp(mach / 0.35, 0, 1);
const N1_MAX = 92;

export class Engine {
  constructor() {
    this.n1 = 20;
    this.target = 20;
    this.running = true;
    this.starter = false; // khí nén đang quay động cơ (chỉ dùng khi có ac.sys)
    this.spool = false; // vừa bén lửa, đang lên ga nhỏ
    this.reverse = 0;
    this.egt = 420;
    this.ff = 0.1;
    this.thrust = 0;
  }
  step(dt, lever, revCmd, air, mach, tas) {
    this.reverse = approach(this.reverse, revCmd > 0 ? 1 : 0, 0.7, dt);
    const idle = idleN1(mach);
    let cmd;
    if (revCmd > 0) cmd = this.reverse > 0.8 ? lerp(idle, 78, revCmd) : idle;
    else cmd = this.reverse > 0.1 ? idle : lerp(idle, N1_MAX, Math.pow(lever, 0.72));
    this.target = this.running ? cmd : this.starter || mach > 0.1 ? 8 : 0;
    // Động cơ phản lực tăng tốc chậm ở vòng tua thấp
    const up = this.starter || this.spool ? 0.7 : clamp(2.2 + (this.n1 - 20) * 0.28, 2.2, 15);
    this.n1 += clamp((this.target - this.n1) * 1.6, -13, up) * dt;
    const x = clamp((this.n1 - 18) / 74, 0, 1.05);
    const gross = A320.thrustMax * (0.025 * Math.min(1, this.n1 / 20) + 0.975 * Math.pow(x, 1.75)) * thrustLapse(air, mach);
    this.thrust = this.reverse > 0.5 ? -gross * 0.42 * this.reverse * smoothstep(8, 40, tas) : gross * (1 - this.reverse);
    this.ff = this.running ? 0.09 + (gross / A320.thrustMax) * 1.12 : 0; // kg/s
    const egtT = this.running ? 400 + 470 * Math.pow(x, 1.2) + (this.spool ? 150 : 0) : 60;
    this.egt += (egtT - this.egt) * clamp(dt * 0.6, 0, 1);
  }
  /** Vị trí cần ga cần thiết để tạo ra lực đẩy T (N). */
  static leverFor(T, air, mach) {
    const f = clamp(T / (A320.thrustMax * thrustLapse(air, mach)), 0.02, 1.02);
    const x = Math.pow(clamp((f - 0.025) / 0.975, 0, 1), 1 / 1.75);
    const n1 = 18 + 74 * x,
      idle = idleN1(mach);
    return Math.pow(clamp((n1 - idle) / (N1_MAX - idle), 0, 1), 1 / 0.72);
  }
}

export class Aircraft {
  /**
   * env: { wind, paved(x,z) -> bool, obstacle(x,z) -> chiều cao so với mặt đất (m), wet: 0..1,
   *        elev: độ cao MSL của mặt phẳng y = 0 (m), ground(x,z) -> cao độ y của mặt đất,
   *        water(x,z) -> { y, kind } mặt nước, hoặc null }
   */
  constructor(env) {
    this.env = env;
    this.ditch = new Ditch();
    this.ditchValves = false; // nút DITCHING: đóng các van dưới bụng
    env.elev ??= FIELD_ELEV;
    env.ground ??= () => 0;
    this.groundY = 0; // cao độ y của mặt đất ngay dưới máy bay
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.quat = new Quaternion();
    this.omega = new Vector3();
    this.accel = new Vector3();
    this.engines = [new Engine(), new Engine()];
    this.input = { pitch: 0, roll: 0, yaw: 0, brake: 0 };
    this.lever = 0;
    this.revLever = 0;
    this.flapLever = 0;
    this.gearDown = true;
    this.spoilerLever = 0;
    this.spoilerArmed = false;
    this.parkBrake = false;
    this.autobrake = 0; // 0 tắt, 1 LO, 2 MED, 3 MAX
    this.ap = null;
    this.sys = null; // Systems khi bay chuyến đầy đủ
    this.fuel = 7000;
    this.payload = 14500;
    this.mass = A320.oew + 21500;
    this.mScale = 1;
    this.resetState();
  }

  resetState() {
    this.surf = { elev: 0, ail: 0, rud: 0, ths: 0, spoiler: 0, slat: 0, flap: 0 };
    this.gearPos = this.gearDown ? 1 : 0;
    this.gear = GEAR.map((g) => ({
      ...g,
      p: new Vector3(...g.pos),
      comp: 0,
      load: 0,
      onGround: false,
      spin: 0,
      steerAngle: 0,
      skid: 0,
    }));
    this.hard = HARD_POINTS.map((h) => ({ ...h, p: new Vector3(...h.pos) }));
    this.gammaRef = 0;
    this.phiRef = 0;
    this.pitchHeld = false;
    this.rollHeld = false;
    this.crashed = false;
    this.crashReason = '';
    this.events = [];
    this.onGround = true;
    this.airTime = 0;
    this.groundTime = 10;
    this.autobrakeActive = false;
    this.groundSpoilers = false;
    this.nz = 1;
    this.nzF = 1;
    this.gammaDot = 0;
    this.roughness = 0;
    this.scraping = 0;
    this.scraped = false;
    this.ditch.reset();
    this.ditchValves = false;
    this.afloat = false; // đang chạm mặt nước
    this.spray = 0;
    this.crashWet = false;
    this.alphaFloor = false;
    this.alphaProt = false;
    this.dragN = 0;
    this._ab = 0;
    this.accel.set(0, 0, 0);
    this.computeDerived();
  }

  /** Đặt máy bay: hdg độ, ias knot, agl = độ cao trọng tâm so với mặt đất (m). */
  place({ x, z, agl = 3.38, hdg, ias = 0, gamma = 0, flaps = 0, gear = true, fuel = 7000, payload = 14500, lever = 0 }) {
    this.fuel = fuel;
    this.payload = payload;
    this.mass = A320.oew + fuel + payload;
    this.mScale = this.mass / 64000;
    this.flapLever = flaps;
    this.gearDown = gear;
    this.lever = lever;
    this.revLever = 0;
    this.spoilerLever = 0;
    this.spoilerArmed = false;
    this.parkBrake = false;
    this.autobrake = 0;
    Object.assign(this.input, { pitch: 0, roll: 0, yaw: 0, brake: 0 });
    this.pos.set(x, this.env.ground(x, z) + agl, z);
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    const air = isa(this.pos.y + this.env.elev);
    const tas = (ias * KT) / Math.sqrt(air.rho / 1.225);
    this.resetState();
    const conf = this.confTarget(flaps, ias);
    this.surf.slat = conf.slat;
    this.surf.flap = conf.flap;
    let alpha = 0;
    if (ias > 60) {
      const qbar = 0.5 * air.rho * tas * tas;
      const CL = (this.mass * G * Math.cos(gamma)) / (qbar * A320.S);
      alpha = (CL - AERO.CL0 - table(AERO.dCLflap, conf.flap)) / AERO.CLa;
      this.surf.ths = -(AERO.Cm0 + AERO.Cma * alpha) / AERO.Cmih;
    }
    this.quat.setFromEuler(_e.set(gamma + alpha, -hdg * DEG, 0, 'YXZ'));
    this.vel
      .set(Math.sin(hdg * DEG) * Math.cos(gamma), Math.sin(gamma), -Math.cos(hdg * DEG) * Math.cos(gamma))
      .multiplyScalar(tas);
    if (ias > 60) {
      this.vel.add(this.env.wind.update(0.016, agl, tas));
      this.onGround = false;
      this.airTime = 60;
    }
    this.gammaRef = gamma;
    this.pitchHeld = true;
    this.rollHeld = true;
    for (const e of this.engines) {
      e.running = true;
      e.starter = e.spool = false;
      e.reverse = 0;
      e.n1 = ias > 60 ? 52 : 20;
      e.egt = ias > 60 ? 600 : 420;
    }
    this.computeDerived();
    return this;
  }

  confTarget(lever, ias) {
    if (lever === 0) return FLAP_CONF[0];
    if (lever === 1) return ias < 100 || (this.surf.flap > 0.5 && ias < 210) ? FLAP_CONF[2] : FLAP_CONF[1];
    return FLAP_CONF[lever + 1];
  }

  get confName() {
    return this.confTarget(this.flapLever, this.d.ias).name;
  }

  /** Các thông số dẫn xuất dùng chung cho đồng hồ, FBW và autopilot. */
  computeDerived() {
    const d = this.d || (this.d = {});
    this.groundY = this.env.ground(this.pos.x, this.pos.z);
    const air = isa(this.pos.y + this.env.elev);
    _v.copy(this.vel).sub(this.env.wind.vec);
    if (this.onGround && this.vel.lengthSq() < 1) _v.copy(this.vel);
    const vb = _v.applyQuaternion(_q.copy(this.quat).conjugate());
    const V = vb.length();
    d.air = air;
    d.tas = V;
    d.alpha = V > 8 ? Math.atan2(-vb.y, Math.max(-vb.z, 0.01)) : 0;
    d.beta = V > 8 ? Math.asin(clamp(vb.x / V, -1, 1)) : 0;
    d.mach = V / air.a;
    d.ias = tasToCas(V, air) / KT;
    d.qbar = 0.5 * air.rho * V * V;
    _e.setFromQuaternion(this.quat, 'YXZ');
    d.theta = _e.x;
    d.phi = -_e.z;
    d.psi = -_e.y;
    d.hdg = (((d.psi * RAD) % 360) + 360) % 360;
    d.gs = Math.hypot(this.vel.x, this.vel.z);
    d.track = d.gs > 2 ? Math.atan2(this.vel.x, -this.vel.z) : d.psi;
    d.gamma = V > 8 ? Math.atan2(this.vel.y, Math.max(d.gs, 1)) : 0;
    d.vs = this.vel.y;
    // Độ cao radio: khoảng cách từ bánh chính tới đất
    d.wheelY = this.pos.y + _r.copy(this.gear[1].p).setX(0).applyQuaternion(this.quat).y;
    d.ra = d.wheelY - this.groundY;
    d.raFt = d.ra / FT;
    d.alt = (this.pos.y - 3.4 + this.env.elev) / FT;
    d.p = -this.omega.z;
    d.q = this.omega.x;
    d.r = -this.omega.y;
    const m = this.mass;
    d.La = (d.qbar * A320.S * AERO.CLa) / (m * Math.max(V, 30));
    // Tốc độ đặc trưng (kt) theo khối lượng và cấu hình
    const aS = table(AERO.stallSlat, this.surf.slat);
    const CLmax = AERO.CL0 + table(AERO.dCLflap, this.surf.flap) + AERO.CLa * aS;
    const vs1g = (CL) => Math.sqrt((2 * m * G) / (1.225 * A320.S * CL)) / KT;
    d.alphaStall = aS;
    d.vs1g = vs1g(CLmax);
    d.vls = d.vs1g * (this.flapLever === 0 ? 1.28 : 1.23);
    d.vAlphaProt = d.vs1g * 1.1;
    d.vAlphaMax = d.vs1g * 1.03;
    d.vapp = vs1g(2.66) * 1.23 + 5;
    d.vr = vs1g(2.15) * 1.07;
    d.v2 = vs1g(2.15) * 1.14;
    d.v1 = d.vr - 4;
    d.fSpeed = vs1g(2.15) * 1.24;
    d.sSpeed = vs1g(1.41) * 1.23;
    d.greenDot = (2 * m) / 1000 + 85;
    const conf = this.confTarget(this.flapLever, d.ias);
    d.vmax = Math.min(A320.vmo, conf.vfe, this.gearPos > 0.05 ? A320.vle : 999);
    d.n1 = (this.engines[0].n1 + this.engines[1].n1) / 2;
    d.nz = this.nzF;
    return d;
  }

  /**
   * Trợ lái đáp nước (của trò chơi, A320 thật không có): chỉ khi đã bật DITCHING, càng thu, thấp hơn 100 ft.
   * Đang chìm nhanh thì vào sớm hơn. Đẩy ga lên cao để bay lại thì thôi trợ lái.
   */
  get ditchAid() {
    const d = this.d;
    return this.ditchValves && !this.gearDown && this.gearPos < 0.1 && this.lever < 0.7 && d.ra < Math.max(30, -6 * d.vs);
  }

  /** Luật điều khiển fly-by-wire: đầu vào cần lái -> góc cánh lái. */
  fbw(dt) {
    const d = this.d,
      s = this.surf,
      inp = this.input,
      ap = this.ap;
    const V = Math.max(d.tas, 30);
    const airborne = !this.onGround && !this.afloat && this.airTime > 0.15;
    const apOn = ap && ap.engaged;
    const qS = Math.max(d.qbar, 60) * A320.S;
    let elevCmd, ailCmd, rudCmd;

    if (airborne) {
      const phiC = clamp(d.phi, -33 * DEG, 33 * DEG);
      // ---- PITCH: yêu cầu hệ số tải, tự giữ quỹ đạo khi thả cần ----
      const nmax = this.flapLever > 0 ? 2.0 : 2.5,
        nmin = this.flapLever > 0 ? 0 : -1;
      const qTurn = (G / V) * Math.tan(phiC) * Math.sin(phiC);
      const sp = inp.pitch;
      const gammaPred = d.gamma + this.gammaDot / Math.max(d.La, 0.2);
      let qc;
      const aid = this.ditchAid;
      if (apOn) {
        qc = qTurn + ap.pitchRate(d, this);
        this.pitchHeld = false;
      } else if (aid) {
        // Trợ lái đáp nước: cần lái chọn tốc độ chìm thay vì hệ số tải, nên kéo quá tay cũng không vọt lên lại
        const vs = clamp(-0.8 - 0.09 * Math.max(d.ra, 0) + sp * (sp > 0 ? 2 : 1.5), -4.5, -0.4);
        qc = qTurn + clamp(1.3 * (vs / V - gammaPred), -4 * DEG, 4 * DEG);
        this.pitchHeld = false;
      } else if (Math.abs(sp) > 0.02) {
        const soft = this.airTime > 8 ? lerp(0.5, 1, smoothstep(30, 110, d.raFt)) : 1; // sát đất cần lái êm hơn, tránh vọt lên khi kéo bằng
        const dn = (sp > 0 ? sp * (nmax - 1) : sp * (1 - nmin)) * soft;
        qc = qTurn + (dn * G) / V;
        this.pitchHeld = false;
      } else {
        if (!this.pitchHeld) {
          this.gammaRef = gammaPred;
          this.pitchHeld = true;
        }
        if (d.raFt < 50 && this.vel.y < 0) {
          // Chế độ flare: giữ tư thế, hơi chúi nhẹ để phi công phải kéo cần
          qc = -0.25 * DEG;
          this.gammaRef = gammaPred;
        } else if (this.airTime < 4) {
          qc = 0;
          this.gammaRef = gammaPred;
        } else {
          qc = qTurn + clamp(1.1 * (this.gammaRef - gammaPred), -3 * DEG, 3 * DEG);
        }
      }
      // Bảo vệ góc tấn
      const aLim = d.alphaStall - (sp > 0.6 ? 1.2 : 3.2) * DEG;
      const aProt = Math.max(1.6 * (aLim - d.alpha) + this.gammaDot, -8 * DEG);
      this.alphaProt = aProt < qc && d.alpha > aLim - 1 * DEG;
      qc = Math.min(qc, aProt);
      // Bảo vệ tư thế và quá tốc
      qc = Math.min(qc, 30 * DEG - d.theta);
      qc = Math.max(qc, -15 * DEG - d.theta);
      const over = Math.max(d.ias - (A320.vmo + 6), (d.mach - (A320.mmo + 0.01)) * 500);
      if (over > 0) qc += clamp(over * 0.08 * DEG, 0, 2.5 * DEG);
      const qdot = clamp(4.0 * (qc - d.q), -0.22, 0.22);
      const M = A320.Ipitch * this.mScale * qdot;
      const CmNow = AERO.Cm0 + AERO.Cma * d.alpha + (AERO.Cmq * d.q * A320.c) / (2 * V) + AERO.Cmih * s.ths;
      const Mth = (this.engines[0].thrust + this.engines[1].thrust) * -A320.engine.y;
      elevCmd = (M - Mth) / (qS * A320.c * AERO.Cmde) - CmNow / AERO.Cmde;
      // Tự động trim đuôi ngang
      if (d.raFt > 50) s.ths = clamp(s.ths + clamp(s.elev * 0.35, -0.6 * DEG, 0.6 * DEG) * dt, -4 * DEG, 13.5 * DEG);

      // ---- ROLL: yêu cầu tốc độ lăn, giữ nghiêng khi thả cần ----
      const sr = inp.roll;
      let pc;
      if (apOn) {
        pc = clamp(1.3 * (ap.bankCmd - d.phi), -6 * DEG, 6 * DEG);
        this.rollHeld = false;
      } else if (Math.abs(sr) > 0.02) {
        pc = sr * 15 * DEG;
        this.rollHeld = false;
        if (d.phi * sr > 0) pc *= clamp((67 * DEG - Math.abs(d.phi)) / (14 * DEG), 0, 1);
      } else {
        if (!this.rollHeld) {
          let ref = d.phi + d.p * 0.25;
          if (Math.abs(ref) < 2.5 * DEG || aid) ref = 0; // sát mặt nước thì tự về cánh ngang
          this.phiRef = clamp(ref, -33 * DEG, 33 * DEG);
          this.rollHeld = true;
        }
        pc = clamp(1.4 * (this.phiRef - d.phi), -10 * DEG, 10 * DEG);
      }
      const pdot = clamp(4 * (pc - d.p), -0.6, 0.6);
      const ClNow = AERO.Clb * d.beta + ((AERO.Clp * d.p + AERO.Clr * d.r) * A320.b) / (2 * V);
      ailCmd = ((A320.Iroll * this.mScale * pdot) / (qS * A320.b) - ClNow) / AERO.Clda;

      // ---- YAW: phối hợp vòng + giảm chấn ----
      const pedal = apOn ? ap.pedal : inp.yaw;
      const rc = (G / V) * Math.sin(d.phi) * Math.cos(d.theta) + 0.9 * (d.beta + pedal * 9 * DEG);
      const rdot = clamp(2.2 * (rc - d.r), -0.2, 0.2);
      const CnNow = AERO.Cnb * d.beta + ((AERO.Cnp * d.p + AERO.Cnr * d.r) * A320.b) / (2 * V);
      rudCmd = ((A320.Iyaw * this.mScale * rdot) / (qS * A320.b) - CnNow) / AERO.Cndr;
    } else {
      // ---- MẶT ĐẤT: điều khiển trực tiếp, thêm phản hồi tốc độ ngóc khi đã nhanh ----
      const fast = smoothstep(70, 110, d.ias);
      // autopilot đang bay lại mà bánh chạm thoáng qua: giữ mũi vừa đủ để rời đất, không quệt đuôi
      const stick = !apOn ? inp.pitch : ap.mode.vert === 'SRS' ? clamp((8 * DEG - d.theta) * 6, -0.1, 0.5) : -0.15;
      const qc = stick * 5.5 * DEG;
      const active = stick > 0 || d.theta > 1 * DEG ? 1 : 0;
      elevCmd = stick * 20 * DEG + fast * active * 3.2 * (qc - d.q);
      elevCmd -= smoothstep(8 * DEG, 10.5 * DEG, d.theta) * (10 * DEG + 2.5 * Math.max(d.q, 0)); // chống quệt đuôi
      s.ths = approach(s.ths, 0, 0.6 * DEG, dt);
      ailCmd = inp.roll * 20 * DEG - d.phi * 0.8 * fast;
      rudCmd = this.groundPedal() * 18 * DEG - d.r * 1.8 * fast;
      this.pitchHeld = false;
      this.rollHeld = false;
      this.alphaProt = false;
    }
    s.elev = approach(s.elev, clamp(elevCmd, -17 * DEG, 30 * DEG), 45 * DEG, dt);
    s.ail = approach(s.ail, clamp(ailCmd, -25 * DEG, 25 * DEG), 55 * DEG, dt);
    s.rud = approach(s.rud, clamp(rudCmd, -25 * DEG, 25 * DEG), 35 * DEG, dt);
  }

  /** Trên mặt đất, cần lái ngang cũng điều khiển bánh mũi cho dễ chơi bằng bàn phím. */
  groundPedal() {
    return this.ap?.engaged ? this.ap.pedal : clamp(this.input.yaw + this.input.roll * 0.8, -1, 1);
  }

  systems(dt) {
    const d = this.d,
      s = this.surf;
    const conf = this.confTarget(this.flapLever, d.ias);
    s.slat = approach(s.slat, conf.slat, 1.9, dt);
    s.flap = approach(s.flap, conf.flap, 1.6, dt);
    this.gearPos = approach(this.gearPos, this.gearDown || this.onGround ? 1 : 0, 1 / 9, dt);

    // Cánh cản: tự bung khi chạm đất nếu đã ARM hoặc kéo reverse
    const idle = this.lever < 0.06;
    this.groundSpoilers = this.onGround && idle && d.gs > 12 && (this.spoilerArmed || this.revLever > 0);
    const manual = this.spoilerLever * (this.onGround ? 1 : this.flapLever >= 4 ? 0 : 0.55);
    s.spoiler = approach(s.spoiler, this.groundSpoilers ? 1 : manual, this.groundSpoilers ? 2.2 : 0.9, dt);

    // Autobrake kích hoạt khi cánh cản mặt đất bung
    if (this.autobrake > 0 && this.onGround && idle) {
      if (this.groundSpoilers && this.groundTime > (this.autobrake === 1 ? 2 : 1)) this.autobrakeActive = true;
      if (this.input.brake > 0.35 && this.autobrakeActive) {
        this.autobrake = 0;
        this.autobrakeActive = false;
        this.events.push({ t: 'abrk-off' });
      }
    } else this.autobrakeActive = false;

    this.fuel = Math.max(0, this.fuel - (this.engines[0].ff + this.engines[1].ff) * dt);
    if (this.fuel <= 0) for (const e of this.engines) e.running = false;
    this.mass = A320.oew + this.fuel + this.payload;
    this.mScale = this.mass / 64000;
  }

  step(dt) {
    if (this.crashed) return;
    this.env.wind.update(dt, this.pos.y - this.env.ground(this.pos.x, this.pos.z), this.d.tas);
    this.computeDerived();
    const d = this.d,
      s = this.surf;
    if (this.ap) this.ap.update(dt, this);
    if (this.sys) this.sys.update(dt, this);
    this.systems(dt);
    this.fbw(dt);

    // ---- Động cơ ----
    const lev = this.alphaFloor ? 1 : this.lever;
    const rev = this.onGround && this.lever < 0.06 ? this.revLever : 0;
    for (const e of this.engines) e.step(dt, lev, rev, d.air, d.mach, d.tas);
    if (!this.onGround && d.raFt > 100 && d.alpha > d.alphaStall - 2.2 * DEG && d.ias < d.vAlphaProt + 4) {
      if (!this.alphaFloor) this.events.push({ t: 'alpha-floor' });
      this.alphaFloor = true;
    } else if (this.alphaFloor && d.ias > d.vls + 8) this.alphaFloor = false;

    // ---- Khí động ----
    const { alpha, beta } = d,
      V = Math.max(d.tas, 20);
    const qS = d.qbar * A320.S;
    const pg = 1 / Math.pow(Math.max(0.2, 1 - (d.mach * 0.906) ** 2), 0.25);
    const aS = d.alphaStall;
    let CL = AERO.CL0 + table(AERO.dCLflap, s.flap) + AERO.CLa * pg * Math.min(alpha, aS);
    if (alpha > aS) CL *= Math.max(0.35, 1 - (alpha - aS) * 3.2);
    CL = Math.max(CL, -0.9);
    CL -= s.spoiler * (this.onGround ? 0.85 : 0.32) * clamp(CL, 0, 1.5);
    const ge = ((16 * Math.max(this.pos.y - this.groundY - 0.6, 0.5)) / A320.b) ** 2;
    const geK = ge / (1 + ge); // hiệu ứng mặt đất
    CL *= 1 + 0.07 * (1 - geK);
    let CD =
      AERO.CD0 +
      AERO.k * CL * CL * lerp(0.35, 1, geK) +
      table(AERO.dCDslat, s.slat) +
      table(AERO.dCDflap, s.flap) +
      AERO.CDgear * this.gearPos +
      s.spoiler * (this.onGround ? 0.095 : 0.075) +
      22 * Math.max(0, d.mach - 0.785) ** 2 +
      0.5 * beta * beta;
    if (alpha > aS) CD += 1.6 * (alpha - aS);
    const CY = AERO.CYb * beta + AERO.CYdr * s.rud;
    const tr = this.env.wind.rates;
    const p = d.p + tr.z * 3,
      q = d.q + tr.x,
      r = d.r + tr.y;
    const hb = A320.b / (2 * V),
      hc = A320.c / (2 * V);
    const Cm = AERO.Cm0 + AERO.Cma * alpha + AERO.Cmq * q * hc + AERO.Cmde * s.elev + AERO.Cmih * s.ths;
    const Cl = AERO.Clb * beta + (AERO.Clp * p + AERO.Clr * r) * hb + AERO.Clda * s.ail;
    const Cn = AERO.Cnb * beta + (AERO.Cnp * p + AERO.Cnr * r) * hb + AERO.Cndr * s.rud;
    const L = qS * CL,
      D = qS * CD,
      ca = Math.cos(alpha),
      sa = Math.sin(alpha);
    const T0 = this.engines[0].thrust,
      T1 = this.engines[1].thrust;
    this.dragN = D;
    _f.set(qS * CY, L * ca + D * sa, -(L * sa - D * ca + T0 + T1));
    _t.set(qS * A320.c * Cm + (T0 + T1) * -A320.engine.y, -(qS * A320.b * Cn + (T0 - T1) * A320.engine.x), -(qS * A320.b * Cl));

    // ---- Càng đáp và mặt đất ----
    const wasGround = this.onGround;
    let contact = 0,
      mainContact = 0,
      rough = 0;
    _q.copy(this.quat).conjugate();
    const water = this.env.water && this.pos.y - this.groundY < 16 ? this.env.water : null; // chỉ hỏi mặt nước khi đã sát
    const steerMax = lerp(62, 5, smoothstep(6, 60, d.gs)) * DEG;
    for (const g of this.gear) {
      g.load = 0;
      g.skid = 0;
      const wasOn = g.onGround;
      g.onGround = false;
      if (this.gearPos < 0.98) {
        g.comp = 0;
        continue;
      }
      _r.copy(g.p).applyQuaternion(this.quat);
      const y = this.pos.y + _r.y - this.env.ground(this.pos.x + _r.x, this.pos.z + _r.z);
      if (y >= 0) {
        g.comp = Math.max(0, g.comp - dt * 1.5);
        g.spin *= 1 - 0.1 * dt;
        continue;
      }
      if (water && (this.afloat || water(this.pos.x + _r.x, this.pos.z + _r.z))) {
        g.comp = 0; // bánh xe không đứng được trên mặt nước
        continue;
      }
      g.onGround = true;
      contact++;
      if (!g.steer) mainContact++;
      const comp = -y;
      _w.copy(this.omega).cross(g.p).applyQuaternion(this.quat).add(this.vel); // vận tốc điểm tiếp xúc
      if (this.hitSlope(_w, this.pos.x + _r.x, this.pos.z + _r.z, wasOn ? 7 : 5.3)) return;
      let N = g.k * comp + g.c * -_w.y * (_w.y < 0 ? 1 : 0.6);
      if (comp > g.travel) N += (comp - g.travel) * g.k * 9;
      N = Math.max(0, N);
      g.comp = Math.min(comp, g.travel + 0.1);
      g.load = N;
      if (!wasOn) {
        this.events.push({ t: 'contact', id: g.id, v: -_w.y, gs: d.gs });
        if (-_w.y > (g.steer ? 6.5 : 5.3)) {
          this.crash('Chạm đất quá mạnh, gãy càng đáp');
          return;
        } // khoảng 1.050 ft/phút
      }
      _fwd.set(0, 0, -1).applyQuaternion(this.quat).setY(0).normalize();
      if (g.steer) {
        g.steerAngle = approach(g.steerAngle, this.groundPedal() * steerMax, 35 * DEG, dt);
        _fwd.applyAxisAngle(UP, -g.steerAngle);
      }
      _side.set(-_fwd.z, 0, _fwd.x); // bên phải
      const vf = _w.dot(_fwd),
        vs = _w.dot(_side);
      const paved = this.env.paved(this.pos.x + _r.x, this.pos.z + _r.z);
      const mu = paved ? lerp(0.75, 0.48, this.env.wet) : 0.5;
      if (!paved) rough = Math.max(rough, Math.abs(vf));
      const slip = vs / (Math.abs(vf) * 0.09 + 0.25);
      let Fy = -mu * N * Math.tanh(slip);
      let Fx = -Math.tanh(vf / 0.15) * N * (paved ? 0.013 : 0.09);
      if (g.brake) {
        let br = Math.max(this.input.brake, this.parkBrake ? 1 : 0);
        if (this.autobrakeActive) {
          const tgt = [0, 1.7, 3.0, 5.0][this.autobrake];
          const dec = -this.accel.dot(_fwd);
          this._ab = clamp(this._ab + (tgt - dec) * 0.5 * dt, 0, 1);
          br = Math.max(br, this._ab);
        } else this._ab = 0;
        Fx += -Math.tanh(vf / 0.2) * br * Math.min(mu * 0.62 * N, 1.35e5);
      }
      const lim = mu * N,
        mag = Math.hypot(Fx, Fy);
      if (mag > lim) {
        Fx *= lim / mag;
        Fy *= lim / mag;
      }
      g.skid = Math.abs(slip) > 1.5 && Math.abs(vs) > 1.5 ? 1 : 0;
      g.spin = vf / 0.58;
      _w.set(0, N, 0).addScaledVector(_fwd, Fx).addScaledVector(_side, Fy).applyQuaternion(_q);
      _f.add(_w);
      _t.add(
        _v
          .copy(g.p)
          .setY(g.p.y + g.comp)
          .cross(_w),
      );
    }
    this.roughness = rough;

    // ---- Mặt nước ----
    if (water) {
      const bad = this.ditch.apply(this, water, _f, _t, _q, dt);
      if (bad) return this.crash(bad, true);
      this.afloat = this.ditch.wet;
      this.spray = this.ditch.spray;
      if (this.afloat && this.ap) this.ap.engaged = this.ap.athr = false;
    } else if (this.afloat) {
      this.afloat = false;
      this.spray = 0;
    }

    // ---- Điểm kết cấu chạm đất ----
    this.scraping = 0;
    for (const h of this.hard) {
      _r.copy(h.p).applyQuaternion(this.quat);
      const y = this.pos.y + _r.y - this.env.ground(this.pos.x + _r.x, this.pos.z + _r.z);
      if (y >= 0 || (water && water(this.pos.x + _r.x, this.pos.z + _r.z))) continue;
      _w.copy(this.omega).cross(h.p).applyQuaternion(this.quat).add(this.vel);
      if (this.afloat) {
        // đang nổi mà trôi vào bờ
        if (d.gs > 20) return this.crash('Máy bay đâm vào bờ', true);
        const N = Math.min(-y * 2e5, 1.5e5);
        _w.set(-_w.x * 6e4, N - _w.y * 4e4, -_w.z * 6e4).applyQuaternion(_q);
        _f.add(_w);
        _t.add(_v.copy(h.p).cross(_w));
        continue;
      }
      if (this.hitSlope(_w, this.pos.x + _r.x, this.pos.z + _r.z, 4.5)) return;
      const gearUp = this.gearPos < 0.98;
      if (-_w.y > (gearUp ? 3 : 4.5) || (h.id === 'nose' && d.gs > 25) || (h.id.startsWith('wing') && d.gs > 25)) {
        this.crash(`Máy bay va chạm mặt đất (${h.name})`);
        return;
      }
      if (h.id === 'tail' && !h.hit) {
        h.hit = true;
        this.events.push({ t: 'tailstrike' });
      }
      if (gearUp && !this.scraped) {
        this.scraped = true;
        this.events.push({ t: 'belly' });
      }
      const N = Math.max(0, -y * 3e6 - _w.y * 3e5);
      const sp = Math.hypot(_w.x, _w.z) + 0.01;
      const fr = (N * 0.4 * Math.min(1, sp)) / sp;
      this.scraping = Math.max(this.scraping, Math.min(1, sp / 30));
      _w.set(-_w.x * fr, N, -_w.z * fr).applyQuaternion(_q);
      _f.add(_w);
      _t.add(_v.copy(h.p).cross(_w));
    }

    // ---- Tích phân ----
    _f.multiplyScalar(1 / this.mass);
    this.nz = _f.y / G;
    this.nzF += (this.nz - this.nzF) * clamp(dt * 6, 0, 1);
    _f.applyQuaternion(this.quat);
    _f.y -= G;
    this.accel.lerp(_f, clamp(dt * 10, 0, 1));
    const g0 = Math.atan2(this.vel.y, Math.max(Math.hypot(this.vel.x, this.vel.z), 1));
    this.vel.addScaledVector(_f, dt);
    const g1 = Math.atan2(this.vel.y, Math.max(Math.hypot(this.vel.x, this.vel.z), 1));
    this.gammaDot += ((g1 - g0) / dt - this.gammaDot) * clamp(dt * 8, 0, 1);
    this.pos.addScaledVector(this.vel, dt);
    const Ix = A320.Ipitch * this.mScale,
      Iy = A320.Iyaw * this.mScale,
      Iz = A320.Iroll * this.mScale;
    const { x: wx, y: wy, z: wz } = this.omega;
    this.omega.x += ((_t.x - (Iz - Iy) * wy * wz) / Ix) * dt;
    this.omega.y += ((_t.y - (Ix - Iz) * wz * wx) / Iy) * dt;
    this.omega.z += ((_t.z - (Iy - Ix) * wx * wy) / Iz) * dt;
    const wl = this.omega.length();
    if (wl > 1e-9) {
      _q.setFromAxisAngle(_v.copy(this.omega).multiplyScalar(1 / wl), wl * dt);
      this.quat.multiply(_q).normalize();
    }
    if (contact === 3 && this.parkBrake && d.gs < 0.25 && d.n1 < 45) {
      this.vel.x *= 0.9;
      this.vel.z *= 0.9;
      this.omega.y *= 0.9;
    }

    this.onGround = mainContact > 0;
    if (this.onGround) {
      this.groundTime += dt;
      if (!wasGround) {
        this.groundTime = 0;
        this.events.push({ t: 'touchdown', vs: d.vs, gs: d.gs, ias: d.ias, pitch: d.theta, bank: d.phi, air: this.airTime });
      }
      this.airTime = 0;
    } else {
      this.airTime = this.afloat ? 0 : this.airTime + dt;
      if (wasGround) this.events.push({ t: 'liftoff', ias: d.ias });
    }

    // ---- Va chạm nhà cửa ----
    const agl = this.pos.y - this.groundY;
    if (agl < 480) {
      const ob = this.env.obstacle(this.pos.x, this.pos.z);
      if (ob > 0 && agl - 2.5 < ob) this.crash(ob > 120 ? 'Máy bay va vào nhà cao tầng' : 'Máy bay rơi xuống khu dân cư');
    }
    if (!Number.isFinite(this.pos.x + this.quat.w)) this.crash('Lỗi tính toán vật lý');
  }

  /** Đâm vào sườn dốc: vận tốc v của điểm chạm, chiếu theo pháp tuyến mặt đất, vượt max (m/s). Mặt đất phẳng thì không xét. */
  hitSlope(v, x, z, max) {
    const { ground } = this.env,
      E = 8,
      sx = (ground(x + E, z) - ground(x - E, z)) / (2 * E),
      sz = (ground(x, z + E) - ground(x, z - E)) / (2 * E);
    if (sx === 0 && sz === 0) return false;
    const into = (v.x * sx + v.z * sz - v.y) / Math.hypot(sx, 1, sz);
    if (into < max) return false;
    this.crash(Math.hypot(sx, sz) > 0.06 ? 'Máy bay đâm vào sườn núi' : 'Máy bay va chạm mặt đất');
    return true;
  }

  /** wet: vỡ trên mặt nước. */
  crash(reason, wet = false) {
    if (this.crashed) return;
    this.crashWet = wet;
    this.crashed = true;
    this.crashReason = reason;
    this.events.push({ t: 'crash', reason, vs: this.vel.y });
  }
}
