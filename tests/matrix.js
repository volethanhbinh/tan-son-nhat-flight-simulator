// Khung test theo gió, khối lượng và vị trí bắt đầu. Mặc định chạy bộ rút gọn, FULL=1 thì chạy đủ tổ hợp.
import assert from 'node:assert/strict';
import records from '../src/data/airports.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Space } from '../src/world/geo.js';
import { planRoute } from '../src/world/routes.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { handFly } from './pilot.js';
import { flapSpeed } from '../src/sim/route.js';
import { Wind } from '../src/sim/wind.js';
import { FT, NM, KT, FPM, DEG } from '../src/sim/units.js';

export const DT = 1 / 120;
export const FULL = !!process.env.FULL;
// SHARD=0/4 chạy một phần tư bộ đủ, để chia ra nhiều tiến trình
const [SHARD, OF] = (process.env.SHARD || '0/1').split('/').map(Number);
/** Bộ đủ tổ hợp, hoặc cứ n phần tử lấy một nhưng lệch pha để vẫn gặp mọi giá trị của từng trục. */
export const pick = (list, n) => list.filter((_, i) => (FULL ? i % OF === SHARD : i % n === 0));
export const DIRS = [...Array(12)].map((_, i) => i * 30);

/** Số ngẫu nhiên cố định, để nhiễu động lặp lại y hệt giữa các lần chạy. */
export function seed(s) {
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** tons: khối lượng cất cánh/tiếp cận (tấn). plan: { to, depRw, arrRw } thì bay theo lộ trình. */
export function rig({ at = 'VVTS', rw, wind = [240, 8, 0.05], tons = 64, plan, n = 1 } = {}) {
  seed(n * 7919 + wind[0] * 31 + tons);
  const airports = new Airports(records),
    from = airports.get(at),
    space = new Space(airports, from),
    env = {
      wind: new Wind(),
      paved: (x, z) => !!airports.onRunway(x, z, 3),
      obstacle: () => 0,
      ground: () => 0,
      elev: space.frame.elev,
      wet: 0,
    };
  env.wind.set(...wind);
  const ac = new Aircraft(env),
    ap = new Autopilot(),
    r = { airports, from, space, env, ac, ap, t: 0, ev: [], scrape: false, contact: 0 };
  ac.ap = ap;
  ap.setRunway(from.end(rw) || from.defaultEnd);
  if (plan) {
    const to = airports.get(plan.to);
    r.plan = planRoute(from, to, from.end(plan.depRw) || from.defaultEnd, to.end(plan.arrRw) || to.defaultEnd).place(space.frame);
  }
  const fuel = Math.min(8000, Math.max(3000, (tons - 42.6 - 8) * 1000));
  r.load = { fuel, payload: 0 };
  /** Đặt máy bay đúng khối lượng tons. */
  r.place = (o) => {
    ac.place({ ...o, fuel, payload: 0 });
    const payload = tons * 1000 - ac.mass;
    ac.place({ ...o, fuel, payload });
    ap.computeIls(ac);
    return r;
  };
  r.step = () => {
    ac.step(DT);
    r.t += DT;
    const s = space.follow(ac.pos);
    if (s) {
      s.move(ac.pos);
      env.elev = space.frame.elev;
      ap.onShift(s);
      r.onShift?.(s);
      ac.computeDerived();
      ap.computeIls(ac);
    }
    for (const e of ap.events.splice(0)) r.ev.push(e);
    for (const e of ac.events.splice(0)) {
      if (e.t === 'tailstrike' || e.t === 'belly') r.scrape = true;
      if (e.t === 'contact') r.contact++;
      if (e.t === 'touchdown' && !r.td) {
        const q = ap.runway,
          dx = ac.pos.x - q.thr.x,
          dz = ac.pos.z - q.thr.z;
        r.td = { along: dx * q.dir.x + dz * q.dir.z, cross: dx * q.right.x + dz * q.right.z, vs: e.vs / FPM };
      }
    }
    assert.ok(!ac.crashed, `máy bay rơi ở giây ${r.t.toFixed(0)}: ${ac.crashReason}`);
  };
  /** Bay tới khi done() đúng; quá giây max mà chưa xong thì báo lỗi. */
  r.until = (done, max, what, each) => {
    const end = r.t + max;
    while (!done()) {
      assert.ok(r.t < end, `quá ${max} giây mà chưa ${what}`);
      each?.();
      r.step();
    }
    return r;
  };
  return r;
}

/** Việc của phi công khi tiếp cận: thả cánh tà và càng theo khoảng cách và tốc độ. */
export function configure({ ac, ap }) {
  const d = ac.d,
    dist = ap.ils?.dist ?? 1e9;
  if (ap.mode.vert === 'SRS' || !(ap.mode.lat === 'LOC' || ap.nav?.ils)) return;
  if (Math.hypot(ac.pos.x - ap.runway.thr.x, ac.pos.z - ap.runway.thr.z) < 16 * NM && ac.flapLever < 1 && d.ias < 225) ac.flapLever = 1;
  if (ap.mode.lat !== 'LOC' || dist > 9.5 * NM) return;
  if (ac.flapLever === 1 && d.ias < 195) ac.flapLever = 2;
  if (dist < 8 * NM && d.ias < 245) ac.gearDown = true;
  if (ac.flapLever === 2 && ac.gearPos > 0.9 && d.ias < 180) ac.flapLever = 3;
  if (ac.flapLever === 3 && d.ias < 172) ac.flapLever = 4;
}

/** Phi công khi bay lại: thu một nấc cánh tà, thu càng, rồi thu dần khi đủ tốc độ. */
export function cleanUp({ ac, ap }) {
  const d = ac.d;
  if (ap.around?.t < 2 || d.vs < 1) return;
  if (ac.flapLever === 4) ac.flapLever = 3;
  if (d.raFt > 60) ac.gearDown = false;
  if (ap.mode.vert === 'SRS') return;
  if (ac.flapLever === 3 && d.ias > d.fSpeed) ac.flapLever = 2;
  if (ac.flapLever === 2 && d.ias > d.fSpeed + 3) ac.flapLever = 1;
}

/** Tốc độ theo nấc cánh tà, như người chơi bấm N. */
export const manage = ({ ac, ap }) => ap.setSpd(flapSpeed(ac));

/** Tay lái cho đoạn cuối khi autopilot đã ngắt: bám trục và dốc, kéo bằng, giữ tim. */
export function handLand({ ac, ap }) {
  const d = ac.d,
    i = ap.ils,
    rw = ap.runway,
    inp = ac.input;
  if (ac.onGround) {
    inp.pitch = d.theta > 1 * DEG ? -0.1 : 0;
    inp.roll = 0;
    inp.yaw = Math.max(-1, Math.min(1, (rw.course - (i.cross / 60) * 6 * DEG - d.track) * 7 - d.r * 2));
    inp.brake = d.gs > 2 ? 0.5 : 1;
    ac.lever = 0;
    ap.athr = false;
    return;
  }
  Object.assign(inp, handFly({ ac, ap }));
}
export { FT, NM, KT, FPM, DEG };
