import test from 'node:test';
import assert from 'node:assert/strict';
import records from '../src/data/airports.json' with { type: 'json' };
import navdata from '../src/data/navaids.json' with { type: 'json' };
import routes from '../src/data/routes.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Space, GeoFrame } from '../src/world/geo.js';
import { planRoute, routeVia } from '../src/world/routes.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { FlightPlan, cruiseFor, profileAlt, geoDist, turnLead } from '../src/sim/route.js';
import { Wind } from '../src/sim/wind.js';
import { Ground } from './dem.js';
import { FT, NM, FPM } from '../src/sim/units.js';

const DT = 1 / 120;
const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} khác ${b} quá ${e}`);

function rig({ dep = 'VVTS', arr = 'VVDN', depRw, arrRw, wind = [240, 8, 0.05] } = {}) {
  const airports = new Airports(records),
    from = airports.get(dep),
    to = airports.get(arr),
    space = new Space(airports, from);
  const env = {
    wind: new Wind(),
    paved: (x, z) => !!airports.onRunway(x, z, 3),
    obstacle: () => 0,
    ground: () => 0,
    elev: space.frame.elev,
    wet: 0,
  };
  env.wind.set(...wind);
  const ac = new Aircraft(env),
    ap = new Autopilot();
  ac.ap = ap;
  const plan = planRoute(from, to, from.end(depRw) || from.defaultEnd, to.end(arrRw) || to.defaultEnd).place(space.frame);
  ap.setRunway(plan.dep);
  ap.setPlan(plan);
  const land = new Ground({ airports, space, env, ac, ap });
  const step = () => {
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
  return { airports, from, to, space, env, ac, ap, plan, step, land };
}

test('dữ liệu lộ trình: điểm có thật trong danh sách đài, chiều về là đảo của chiều đi', () => {
  for (const n of navdata.navaids) assert.ok(n.lat > 8 && n.lat < 23.5 && n.lon > 102 && n.lon < 118, n.n);
  for (const r of routes) {
    assert.ok(records.some((a) => a.icao === r.from) && records.some((a) => a.icao === r.to));
    assert.ok(r.simulated);
    for (const v of r.via) assert.ok(navdata.navaids.some((n) => n.n === v), v);
  }
  assert.deepEqual(routeVia('VVTS', 'VVDN').map((p) => p.n), ['BMT', 'PK']);
  assert.deepEqual(routeVia('VVDN', 'VVTS').map((p) => p.n), ['PK', 'BMT']);
  assert.deepEqual(routeVia('VVTS', 'ZZZZ'), []);
});

test('độ cao hành trình theo độ dài chặng, mực lẻ khi bay về đông', () => {
  assert.equal(cruiseFor(340 * NM, true), 33000);
  assert.equal(cruiseFor(340 * NM, false), 32000);
  for (let nm = 60; nm < 900; nm += 20) {
    const alt = cruiseFor(nm * NM, true);
    assert.ok(alt >= 5000 && alt <= 33000 && (alt / 1000) % 2 === 1, nm + ': ' + alt);
    assert.ok(alt <= cruiseFor((nm + 20) * NM, true));
  }
});

test('hồ sơ hạ độ cao: liên tục, không bao giờ đi lên khi tới gần, có đoạn bằng ở 10.000 ft', () => {
  let prev = profileAlt(0, 2500);
  assert.equal(prev, 2500);
  for (let s = 0; s < 150 * NM; s += 100) {
    const h = profileAlt(s, 2500);
    assert.ok(h >= prev && h - prev < 30);
    prev = h;
  }
  let level = 0;
  for (let s = 0; s < 150 * NM; s += 100) if (profileAlt(s, 2500) === 10000) level += 100;
  near(level / NM, 5, 0.3, 'đoạn bằng ở 10.000 ft');
});

test('lượn đón đầu: đổi hướng càng nhiều, bay càng nhanh thì bắt đầu càng sớm', () => {
  assert.ok(turnLead(230, 0.5) > turnLead(230, 0.1));
  assert.ok(turnLead(240, 0.5) > turnLead(120, 0.5));
  assert.ok(turnLead(240, 3.1) <= 15000);
});

test('dời gốc không làm điểm lộ trình trôi', () => {
  const { plan } = rig();
  const f = new GeoFrame(13, 108, 10);
  plan.place(new GeoFrame(11, 107, 10)).place(f);
  for (const p of plan.points) {
    const g = f.toGeo(p.x, p.z);
    near(g.lat, p.lat, 1e-9);
    near(g.lon, p.lon, 1e-9);
  }
  near(plan.dist / NM, 343, 6, 'độ dài chặng');
  near(geoDist({ lat: 10, lon: 106 }, { lat: 11, lon: 106 }), 110600, 1);
});

test('xoay HDG, chỉnh ALT, SPD thì rời phần tương ứng của lộ trình, bấm theo lại thì tiếp tục', () => {
  const { ac, ap, plan, from } = rig();
  ac.place({ x: 0, z: 0, agl: 1500, hdg: 40, ias: 250, lever: 0.7 });
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  assert.equal(ap.mode.lat, 'NAV');
  assert.equal(ap.mode.vert, 'CLB');
  ap.setAlt(8000);
  assert.ok(!plan.vert && plan.on && ap.mode.vert === 'OP');
  ap.setSpd(260);
  ac.step(DT);
  assert.ok(!plan.spd);
  assert.equal(ap.sel.spd, 260);
  ap.setHdg(90);
  assert.ok(!plan.on && ap.mode.lat === 'HDG');
  ap.setNav({ x: 5000, z: 5000, n: 'X' });
  assert.ok(!plan.on && ap.navPath().length === 1);
  ap.followPlan();
  assert.ok(plan.on && plan.vert && plan.spd);
  assert.equal(ap.mode.lat, 'NAV');
  assert.equal(ap.navPath().length, 4);
  assert.equal(ap.runway.airport, from);
});

/** Phi công: cất cánh bằng tay, bật autopilot, rồi chỉ thả càng và cánh tà. */
function flyRoute(o, log) {
  const r = rig(o),
    { ac, ap, plan, step } = r,
    d = ac.d,
    rw = plan.dep,
    ev = [],
    max = { ias: 0, mach: 0, vsDown: 0, low: 0 },
    passed = [];
  ac.place({ x: rw.start.x + rw.dir.x * 42, z: rw.start.z + rw.dir.z * 42, hdg: rw.hdgDeg, flaps: 1, fuel: 8200 });
  ac.lever = 1;
  let t = 0,
    i0 = 0,
    top = 0;
  for (; t < 6000; t += DT) {
    ac.input.pitch = !ap.engaged && d.ias > d.vr && d.theta < 0.22 ? 0.6 : 0;
    if (!ac.onGround && d.raFt > 60) ac.gearDown = plan.arriving && ap.ils?.dist < 9 * NM && ap.mode.lat === 'LOC';
    if (!ap.engaged && !ac.landed && d.raFt > 400 && !plan.arriving) {
      ap.toggleAp(ac);
      ap.toggleAthr(ac);
    }
    if (!plan.arriving) {
      if (ac.flapLever && d.raFt > 1500 && d.ias > d.sSpeed + 5) ac.flapLever = 0;
    } else if (plan.left < 11 * NM) {
      if (ac.flapLever < 1 && d.ias < 225) ac.flapLever = 1;
      if (ap.mode.lat === 'LOC' && ap.ils.dist < 9 * NM) {
        if (ac.flapLever === 1 && d.ias < 195) ac.flapLever = 2;
        if (ac.flapLever === 2 && ac.gearPos > 0.9 && d.ias < 180) ac.flapLever = 3;
        if (ac.flapLever === 3 && d.ias < 172) ac.flapLever = 4;
      }
    }
    if (ac.onGround && t > 300 && !ac.landed) {
      ac.landed = true;
      r.td = { vs: ac.vel.y, t };
      const e = plan.arr,
        dx = ac.pos.x - e.thr.x,
        dz = ac.pos.z - e.thr.z;
      r.td.along = dx * e.dir.x + dz * e.dir.z;
      r.td.cross = dx * e.right.x + dz * e.right.z;
      ac.input.brake = 0.5;
    }
    step();
    if (Math.round(t / DT) % 12 === 0) r.land.tick(DT * 12);
    for (const e of ap.events.splice(0)) ev.push([Math.round(t), e]);
    assert.ok(!ac.crashed, `máy bay rơi ở giây ${t.toFixed(0)}: ${ac.crashReason}`);
    if (plan.i > i0) {
      const p = plan.points[i0];
      passed.push([p.n, Math.hypot(p.x - ac.pos.x, p.z - ac.pos.z)]);
      i0 = plan.i;
    }
    top = Math.max(top, d.alt);
    max.ias = Math.max(max.ias, d.ias);
    if (d.alt < 9500) max.low = Math.max(max.low, d.ias);
    max.mach = Math.max(max.mach, d.mach);
    if (t > 60) max.vsDown = Math.min(max.vsDown, d.vs / FPM);
    if (log && Math.round(t / DT) % 7200 === 0)
      console.log(Math.round(t), ap.mode.lat, ap.mode.vert, 'alt', Math.round(d.alt), 'ias', Math.round(d.ias), '/', ap.sel.spd, 'M', d.mach.toFixed(2), 'vs', Math.round(d.vs / FPM), 'left', (plan.left / NM).toFixed(1), 'prof', Math.round(profileAlt(plan.left, plan.join)), 'fuel', Math.round(ac.fuel), 'fl', ac.flapLever);
    if (ac.landed && d.gs < 5) break;
  }
  return Object.assign(r, { t, ev, top, max, passed });
}

for (const o of [
  {},
  { depRw: '07R', arrRw: '17L', wind: [120, 18, 0.15] },
  { dep: 'VVDN', arr: 'VVTS', depRw: '35R', arrRw: '25L' },
])
  test(`bay trọn chặng ${o.dep || 'VVTS'} ${o.depRw || '25L'} đến ${o.arr || 'VVDN'} ${o.arrRw || 'mặc định'}, tự hạ cánh`, { timeout: 120000 }, () => {
    const r = flyRoute(o, !!process.env.LOG),
      { ac, plan, td, max, passed, space, to } = r;
    if (process.env.LOG) console.log(r.t, r.ev.join(' | '), passed, td, max, r.top, r.land.log, r.land.gap);
    assert.equal(passed.length, 2, 'phải qua đủ điểm');
    for (const [n, off] of passed) assert.ok(off < 15000, `${n}: chuyển điểm khi còn cách ${off.toFixed(0)} m`);
    near(r.top, plan.cruise, 150, 'độ cao hành trình');
    assert.equal(r.ev.filter((e) => e[1] === 'plan-des').length, 1);
    assert.ok(max.low < 275, 'dưới 10.000 ft bay ' + max.low);
    assert.ok(max.ias < 312 && max.mach < 0.81, `nhanh nhất ${max.ias} kt, M${max.mach}`);
    assert.ok(max.vsDown > -3800, 'xuống quá nhanh: ' + max.vsDown);
    assert.equal(space.origin, to);
    assert.ok(td, 'chưa chạm đất');
    assert.ok(td.along > 100 && td.along < 1000, 'chạm đất ở ' + td.along);
    near(td.cross, 0, 8, 'lệch tim');
    assert.ok(ac.onGround && ac.d.gs < 5 && to.onRunway(ac.pos.x, ac.pos.z, 0), 'phải dừng trên đường băng');
    assert.ok(ac.fuel > 3000, 'còn ' + ac.fuel);
    // chỉ được báo vàng, và chỉ khi vào Đà Nẵng, nơi đường tới vượt núi sát
    assert.deepEqual(r.land.log.filter((e) => o.arr === 'VVTS' || e.k !== 'amber'), [], 'báo nhầm địa hình');
  });
