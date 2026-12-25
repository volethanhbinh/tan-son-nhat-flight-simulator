// Dàn dựng một chuyến đầy đủ trong Node, dùng chung cho các test quy trình.
import assert from 'node:assert/strict';
import records from '../src/data/airports.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Space } from '../src/world/geo.js';
import { planRoute } from '../src/world/routes.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';
import { fuelPlan } from '../src/sim/fuel.js';
import { FullFlight } from '../src/game/flow.js';
import { Pilot, keyboard } from './pilot.js';
import { netOf } from './nets.js';
import { Ground } from './dem.js';

const DT = 1 / 120;

export function rig({ dep = 'VVTS', arr = 'VVDN', depRw, arrRw, mode = 'guide', wind = [240, 8, 0.05], fuel, busy = () => false } = {}) {
  const airports = new Airports(records),
    from = airports.get(dep),
    to = airports.get(arr),
    space = new Space(airports, from),
    A = netOf(from.rec),
    B = netOf(to.rec),
    inNet = (n, a, x, z) => n.net.paved(x - a.off.x, z - a.off.z),
    env = {
      wind: new Wind(),
      // tra mạng đường lăn khá chậm nên chỉ tra khi đang ở gần sân bay
      paved: (x, z) => inNet(airports.nearest(x, z).ap === from ? A : B, airports.nearest(x, z).ap, x, z),
      obstacle: () => 0,
      ground: () => 0,
      elev: space.frame.elev,
      wet: 0,
    };
  env.wind.set(...wind);
  const ac = new Aircraft(env),
    ap = new Autopilot();
  ac.ap = ap;
  const land = new Ground({ airports, space, env, ac, ap });
  const plan = planRoute(from, to, from.end(depRw) || from.defaultEnd, to.end(arrRw) || to.defaultEnd).place(space.frame),
    fp = fuelPlan(plan, airports.list),
    stop = A.net.stopPoint(A.stand);
  ap.setRunway(plan.dep);
  ac.place({ x: stop.x, z: stop.z, hdg: (stop.hdg * 180) / Math.PI, fuel: fuel ?? fp.block });
  const f = new FullFlight({ ac, ap, plan, mode, dep: A, arr: B, lights: {}, fuel: fp, livery: 'hcmut', wdir: wind[0], wind: wind[1], busy });
  const notes = [],
    key = keyboard(f, notes),
    evs = [];
  const step = () => {
    f.step(DT);
    ac.step(DT);
    const s = space.follow(ac.pos);
    if (!s) return;
    s.move(ac.pos);
    env.elev = space.frame.elev;
    land.shift();
    ap.onShift(s);
    ac.computeDerived();
    ap.computeIls(ac);
  };
  const io = {
    key,
    sw: (id) => {
      const m = f.press(id);
      if (m) notes.push(m);
    },
    set: ({ yaw, pitch, roll = 0, brake, rev, lever }) => {
      Object.assign(ac.input, { yaw, pitch, roll, brake });
      ac.revLever = rev && ac.onGround && ac.lever < 0.06 ? 1 : 0;
      if (lever !== null) ac.lever = lever;
    },
  };
  /** Chạy tối đa sec giây; fn(t) trả về true thì dừng. */
  const run = (sec, fn, pilot) => {
    for (let i = 0; i < sec * 20; i++) {
      pilot?.update(0.05);
      for (let j = 0; j < 6; j++) step();
      land.tick(0.05);
      f.update(0.05);
      evs.push(...f.events.splice(0));
      ap.events.length = 0;
      ac.events.length = 0;
      assert.ok(!ac.crashed, `rơi ở pha ${f.phase.n}, giây ${f.t.toFixed(0)}: ${ac.crashReason}`);
      if (fn?.(i / 20)) return i / 20;
    }
    return null;
  };
  return { airports, from, to, ac, ap, plan, f, fp, key, io, run, notes, evs, land };
}

/** Bay trọn một chuyến, phi công ảo chỉ làm theo lời nhắc, rồi kiểm báo cáo. each(r): việc người chơi tự chủ động. */
export function flyFull(o, each) {
  const r = rig(o),
    { f, ac, fp } = r,
    p = new Pilot(f, r.io);
  let ph = '',
    since = 0,
    cur = '';
  r.run(
    12000,
    () => {
      each?.(r);
      if (f.phase.id !== ph) {
        ph = f.phase.id;
        if (process.env.LOG) console.log(f.t.toFixed(0), ph, 'alt', Math.round(f.d.alt), 'fuel', Math.round(ac.fuel));
      }
      const c = f.current()?.key;
      if (c !== cur) {
        cur = c;
        since = f.t;
      }
      assert.ok(f.t - since < 5000, `kẹt ở ${c}: ${f.guide()?.t} gs ${f.d.gs.toFixed(1)} s ${f.nav?.s.toFixed(0)}/${f.nav?.route.length.toFixed(0)}`);
      return f.ended;
    },
    p,
  );
  const rep = f.report();
  if (process.env.LOG) console.log(JSON.stringify(rep), 'bấm', p.presses, r.notes.join(' | '), '\n', JSON.stringify(r.land.log), 'hở', r.land.gap.toFixed(0));
  assert.ok(f.ended, `chưa xong, đang ở ${f.phase.n}: ${f.guide()?.t}`);
  assert.equal(rep.fail, null);
  assert.deepEqual(rep.faults.map((q) => q.n), [], 'làm theo lời nhắc thì không được có lỗi');
  assert.deepEqual(rep.missed, []);
  assert.ok(!ac.engines.some((e) => e.running));
  // chỉ được báo vàng, và chỉ khi vào Đà Nẵng, nơi đường tới vượt núi sát (17L, 17R chỉ hở khoảng 100 ft, 35L, 35R khoảng 800 ft)
  const hills = r.plan.to.icao === 'VVDN';
  assert.deepEqual(r.land.log.filter((e) => !hills || e.k !== 'amber'), [], 'báo nhầm địa hình');
  if (each) return { ...r, rep }; // bay chờ, bay lại thì tốn hơn kế hoạch
  assert.ok(Math.abs(rep.tripUsed / fp.trip - 1) < 0.1, `nhiên liệu dùng ${rep.tripUsed}, kế hoạch ${fp.trip}`);
  assert.ok(rep.left > fp.hold + fp.altnFuel - 300, 'còn ' + rep.left);
}
