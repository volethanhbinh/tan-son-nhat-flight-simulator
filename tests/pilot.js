import { clamp, wrapPi, DEG } from '../src/sim/units.js';

// Phi công ảo cho chuyến đầy đủ. Chỉ biết làm đúng điều lời nhắc trên màn hình bảo: bấm công tắc đang sáng,
// nhấn phím được nêu; cộng thêm kỹ năng cầm lái (theo vạch xanh, chạy đà, nâng mũi).
// Dùng chung cho test Node và chạy thử trong trình duyệt.

/** Tay lái đoạn cuối khi autopilot đã ngắt: bám trục và dốc 3 độ, kéo bằng. Trả về { pitch, roll, yaw }. */
export function handFly({ ac, ap }) {
  const d = ac.d,
    i = ap.ils,
    rw = ap.runway,
    trk = wrapPi(rw.course - clamp(i.cross / 330, -1, 1) * 35 * DEG - d.track),
    bank = clamp(Math.atan((d.tas * 0.2 * trk) / 9.81), -15 * DEG, 15 * DEG),
    base = -d.gs * Math.tan(3 * DEG),
    low = d.raFt < 60,
    vs = low ? Math.max(-(d.ra * 0.2 + 0.5), base) : base + clamp((i.gsH - i.h) * 0.2, -3, 3);
  return {
    roll: clamp((bank - d.phi) * 4 - d.p * 2, -1, 1),
    yaw: d.raFt < 30 ? clamp(wrapPi(rw.course - d.psi) * 4, -0.7, 0.7) : 0,
    pitch: clamp(((vs - d.vs) / d.tas) * (low ? 28 : 9) - ac.gammaDot * 5, -0.6, 1),
  };
}

/** io: { key(code), sw(id), set({ yaw, pitch, roll, brake, rev, lever }) } */
export class Pilot {
  constructor(flight, io) {
    this.f = flight;
    this.io = io;
    this.wait = 0;
    this.presses = 0;
    this.readback = false;
  }
  update(dt) {
    const { f } = this;
    if (f.ended) return;
    this.hands();
    this.wait -= dt;
    if (this.wait > 0) return;
    // chế độ Thực tế: phải tự nhắc lại huấn lệnh
    if (this.readback && f.pend?.stage === 'back') {
      this.io.key('KeyQ');
      return this.act(2);
    }
    const g = f.guide(),
      id = f.current()?.id;
    if (!g) return;
    const keys = [...g.t.matchAll(/<kbd>(.*?)<\/kbd>/g)].map((m) => m[1]);
    // các bước cầm lái đã có hands() lo
    if (!f.around && ['roll', 'toga', 'vr', 'rot', 'slow', 'line'].includes(id) && !keys.includes('N')) return;
    if (!f.around && !f.ap.hold && (id === 'td' || (id === 'full' && f.ac.gearPos < 0.9))) return;
    if (g.hi) {
      this.io.sw(g.hi);
      this.act(1);
      return;
    }
    const one = keys.find((q) => ['Q', 'E', 'U', 'N', 'F', 'V', 'J', 'O', 'G', 'Z', 'T', 'I'].includes(q));
    if (!one) return;
    if (id === 'dock' && one !== 'Q' && (f.nav?.route.length - f.nav?.s > 6 || f.d.gs > 0.3)) return;
    if (one === 'N' && f.d.gs > 0.3) return;
    this.io.key('Key' + one);
    this.act(one === 'Q' ? 6 : 1);
  }
  act(t) {
    this.presses++;
    this.wait = t;
  }
  hands() {
    const { f } = this,
      { ac, d } = f,
      o = { yaw: 0, pitch: 0, roll: 0, brake: 0, rev: 0, lever: null };
    if (f.pushing) return this.io.set(o);
    const ph = f.phase.id;
    if (!ac.onGround) {
      if (!f.ap.engaged && ph !== 'approach') {
        o.pitch = clamp((13 * DEG - d.theta) * 4, -0.5, 0.6);
        o.lever = 1;
      }
      if (!f.ap.engaged && ph === 'approach' && f.ap.mode.vert === 'GS') Object.assign(o, handFly(f));
      return this.io.set(o);
    }
    if (ph === 'takeoff' && f.linedUp() && !ac.parkBrake) {
      const e = f.plan.dep,
        cr = (ac.pos.x - e.start.x) * e.right.x + (ac.pos.z - e.start.z) * e.right.z;
      o.lever = 1;
      o.yaw = clamp(wrapPi(e.course - clamp(cr / 60, -0.15, 0.15) - d.psi) * 6 - d.r * 2, -1, 1);
      if (d.ias > d.vr) o.pitch = 0.6;
      return this.io.set(o);
    }
    if (ac.parkBrake) {
      o.lever = 0;
      return this.io.set(o);
    }
    if (ph === 'landing' && d.gs > 20) {
      // tự hạ cánh thì phải tự giữ tim
      const i = f.ap.ils;
      if (!f.ap.engaged) o.yaw = clamp(wrapPi(f.ap.runway.course - clamp(i.cross / 60, -1, 1) * 6 * DEG - d.track) * 7 - d.r * 2, -1, 1);
      o.rev = d.gs > 35 ? 1 : 0;
      return this.io.set(o);
    }
    const n = f.nav;
    if (n) this.taxi(n, o);
    else if (f.landedOnce || f.pushed) o.brake = 1;
    this.io.set(o);
  }
  taxi(n, o) {
    const { f } = this,
      { ac, d } = f,
      r = n.route,
      { x, z } = f.local(n.airport),
      look = 13 + d.gs * 1.1,
      [tx, tz] = r.at(Math.min(r.length, n.s + look)),
      err = r.length - n.s < 4 ? wrapPi(r.heading(r.length) - d.psi) : wrapPi(Math.atan2(tx - x, -(tz - z)) - d.psi);
    o.yaw = clamp(err * 2.6, -1, 1);
    let v = f.landedOnce && !f.vacated ? 16 : 10;
    for (let q = 0; q < 110; q += 8) {
      const bend = Math.abs(wrapPi(r.heading(Math.min(r.length, n.s + q + 25)) - r.heading(Math.min(r.length, n.s + q)))),
        lim = bend > 0.5 ? 4 : bend > 0.2 ? 7 : 20;
      v = Math.min(v, Math.sqrt(lim * lim + 2 * 0.7 * q));
    }
    const h = f.nextHold(),
      stop = Math.min(h ? h.s - 6 : Infinity, r.stand ? r.length : Infinity, f.vacated && !f.clr['taxi-in'] ? 0 : Infinity) - n.s;
    v = Math.min(v, stop < 1.2 ? 0 : Math.max(0.8, Math.sqrt(2 * 0.5 * Math.max(0, stop - 1))));
    const e = v - d.gs;
    o.lever = v === 0 ? 0 : clamp(e * 0.12 + 0.03, 0, 0.32);
    o.brake = v === 0 ? 1 : clamp(-e * 0.35 - 0.1, 0, 1);
    if (ac.autobrakeActive && d.gs < 18) o.brake = 1;
  }
}

/** Bản rút gọn của Game.cmd cho các phím phi công dùng, để chạy trong Node. */
export function keyboard(f, notes = []) {
  const { ac, ap } = f;
  return (c) => {
    const d = ac.d,
      note = (s) => s && notes.push(s);
    switch (c) {
      case 'KeyQ':
        return note(f.callAtc());
      case 'KeyE':
        return note(f.confirm());
      case 'KeyU':
        return note(f.tug());
      case 'KeyN':
        if (ac.onGround) ac.parkBrake = !ac.parkBrake;
        return;
      case 'KeyG':
        if (!ac.onGround) ac.gearDown = !ac.gearDown;
        return;
      case 'KeyF': {
        const n = Math.min(4, ac.flapLever + 1);
        if (d.ias <= [350, 230, 200, 185, 177][n] + 2) ac.flapLever = n;
        return;
      }
      case 'KeyV':
        if (ac.flapLever > 0 && !(!ac.onGround && ac.flapLever === 1 && d.ias < d.sSpeed - 12)) ac.flapLever--;
        return;
      case 'KeyJ':
        ac.spoilerArmed = !ac.spoilerArmed;
        ac.spoilerLever = 0;
        return;
      case 'KeyO':
        ac.autobrake = (ac.autobrake + 1) % 4;
        return;
      case 'KeyZ':
        return void ap.toggleAp(ac);
      case 'KeyT':
        ap.toggleAthr(ac);
        if (ap.athr && ac.onGround) ap.athr = false;
        return;
      case 'KeyI':
        return void ap.toggleApproach();
      case 'Digit9':
        return void ap.setRnp(!ap.mode.rnp);
      case 'Digit0':
        return void (ap.hold ? ap.exitHold(ac) : ap.startHold(ac));
      case 'Home':
        if (ap.canGoAround(ac)) ap.goAround(ac);
        else ac.lever = 1;
        return;
    }
  };
}
