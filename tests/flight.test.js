import test from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';
import { runwayEnd, onRunway, RUNWAYS } from '../src/world/runways.js';
import { DEG, RAD, FPM, FT } from '../src/sim/units.js';

const DT = 1 / 120;
const LOG = !!process.env.LOG;

function make({ dir = 250, spd = 0, turb = 0 } = {}) {
  const wind = new Wind();
  wind.set(dir, spd, turb);
  const ac = new Aircraft({ wind, paved: (x, z) => !!onRunway(x, z, 5), obstacle: () => 0, wet: 0 });
  ac.ap = new Autopilot();
  return ac;
}
function run(ac, seconds, fn) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    if (fn && fn(i * DT, ac) === false) return i * DT;
    ac.step(DT);
    assert.ok(!ac.crashed, 'máy bay rơi: ' + ac.crashReason);
  }
  return seconds;
}
const show = (tag, t, ac) => {
  if (!LOG) return;
  const d = ac.d;
  console.log(
    tag,
    t.toFixed(1),
    `ias ${d.ias.toFixed(0)} alt ${d.alt.toFixed(0)} ra ${d.raFt.toFixed(1)} vs ${(d.vs / FPM).toFixed(0)} th ${(d.theta * RAD).toFixed(1)} a ${(d.alpha * RAD).toFixed(1)} phi ${(d.phi * RAD).toFixed(1)} hdg ${d.hdg.toFixed(1)} n1 ${d.n1.toFixed(0)} el ${(ac.surf.elev * RAD).toFixed(1)} nz ${d.nz.toFixed(2)} lev ${ac.lever.toFixed(2)}`,
  );
};

test('đứng yên ổn định trên đường băng', () => {
  const ac = make({ spd: 12, dir: 340 });
  const rw = runwayEnd('25L');
  ac.place({ x: rw.start.x + rw.dir.x * 60, z: rw.start.z + rw.dir.z * 60, hdg: rw.hdgDeg });
  ac.parkBrake = true;
  const x0 = ac.pos.x,
    z0 = ac.pos.z;
  run(ac, 20);
  show('park', 20, ac);
  assert.ok(Math.hypot(ac.pos.x - x0, ac.pos.z - z0) < 0.5, 'trôi ' + Math.hypot(ac.pos.x - x0, ac.pos.z - z0));
  assert.ok(Math.abs(ac.d.theta * RAD) < 1.2 && Math.abs(ac.d.phi * RAD) < 0.5);
  assert.ok(Math.abs(ac.vel.y) < 0.02);
});

test('cất cánh bằng tay từ 25L, quãng chạy đà hợp lý', () => {
  const ac = make({ spd: 8 });
  const rw = runwayEnd('25L');
  ac.place({ x: rw.start.x + rw.dir.x * 60, z: rw.start.z + rw.dir.z * 60, hdg: rw.hdgDeg, flaps: 1 });
  ac.lever = 1;
  let lift = null,
    maxPitchGround = 0;
  run(ac, 90, (t) => {
    if (Math.round(t / DT) % 600 === 0) show('to', t, ac);
    const d = ac.d;
    if (ac.onGround) maxPitchGround = Math.max(maxPitchGround, d.theta * RAD);
    if (d.ias > d.vr && d.theta < 14 * DEG) ac.input.pitch = 0.45;
    else ac.input.pitch = 0;
    for (const e of ac.events.splice(0)) {
      assert.notEqual(e.t, 'tailstrike');
      if (e.t === 'liftoff' && !lift) lift = { t, dist: Math.hypot(ac.pos.x - rw.start.x, ac.pos.z - rw.start.z), ias: e.ias };
    }
    if (lift && d.raFt > 100) ac.gearDown = false;
  });
  if (LOG) console.log('liftoff', lift, 'maxPitch', maxPitchGround);
  assert.ok(lift && lift.dist > 900 && lift.dist < 2300, JSON.stringify(lift));
  assert.ok(lift.ias > 125 && lift.ias < 165);
  assert.ok(ac.d.alt > 1500);
});

test('bay bằng: thả cần thì giữ quỹ đạo và giữ nghiêng', () => {
  const ac = make({ spd: 10, turb: 0.1 });
  ac.place({ x: 0, z: 0, agl: 1500, hdg: 90, ias: 250, gear: false });
  ac.ap.athr = true;
  ac.ap.sel.spd = 250;
  ac.lever = ac.ap.leverOut = 0.35;
  run(ac, 60, (t) => {
    if (Math.round(t / DT) % 1200 === 0) show('lvl', t, ac);
  });
  assert.ok(Math.abs(ac.d.alt - (1500 + 6.6) / FT) < 250, 'alt ' + ac.d.alt);
  assert.ok(Math.abs(ac.d.ias - 250) < 6, 'ias ' + ac.d.ias);
  ac.input.roll = 0.8;
  run(ac, 2.2);
  ac.input.roll = 0;
  run(ac, 4);
  const b = ac.d.phi * RAD;
  assert.ok(b > 15 && b < 33.5, 'bank ' + b);
  const a0 = ac.d.alt;
  run(ac, 25);
  assert.ok(Math.abs(ac.d.phi * RAD - b) < 2);
  assert.ok(Math.abs(ac.d.alt - a0) < 250, 'mất độ cao khi vòng ' + (ac.d.alt - a0));
});

test('bảo vệ thất tốc: kéo hết cần ở ga nhỏ không rơi vào stall', () => {
  const ac = make();
  ac.place({ x: 0, z: 0, agl: 2500, hdg: 90, ias: 190, gear: false });
  ac.lever = 0;
  ac.input.pitch = 1;
  let maxA = 0,
    floor = false;
  run(ac, 60, () => {
    maxA = Math.max(maxA, ac.d.alpha - ac.d.alphaStall);
    floor ||= ac.alphaFloor;
  });
  show('stall', 60, ac);
  assert.ok(maxA < 0.5 * DEG, 'vượt góc tấn ' + maxA * RAD);
  assert.ok(floor);
});

for (const [name, w] of [
  ['lặng gió', { spd: 0 }],
  ['gió ngang 18kt, nhiễu động', { spd: 18, dir: 330, turb: 0.35 }],
]) {
  test('autoland ILS 25R, ' + name, () => {
    const ac = make(w);
    const rw = runwayEnd('25R');
    const dist = 17000,
      off = 2500;
    ac.place({
      x: rw.thr.x - rw.dir.x * dist + rw.right.x * off,
      z: rw.thr.z - rw.dir.z * dist + rw.right.z * off,
      agl: 600,
      hdg: rw.hdgDeg - 35,
      ias: 180,
      flaps: 1,
      gear: false,
      fuel: 5000,
    });
    const ap = ac.ap;
    ap.setRunway(rw);
    ap.sel.alt = 2000;
    ap.sel.spd = 180;
    ap.athr = true;
    ap.leverOut = ac.lever = 0.3;
    ap.toggleAp(ac);
    ap.setHdg(rw.hdgDeg - 35);
    ap.toggleApproach();
    ac.spoilerArmed = true;
    ac.autobrake = 2;
    ac.step(DT);
    let td = null,
      stop = null;
    run(ac, 420, (t) => {
      if (Math.round(t / DT) % 1200 === 0 || (ac.d.raFt < 60 && !ac.onGround && Math.round(t / DT) % 60 === 0)) {
        show('ils', t, ac);
        if (LOG)
          console.log(
            '   ',
            ap.mode.lat,
            ap.mode.vert,
            'cross',
            ap.ils.cross.toFixed(1),
            'dh',
            (ap.ils.h - ap.ils.gsH).toFixed(1),
            'dist',
            ap.ils.dist.toFixed(0),
          );
      }
      const dme = ap.ils.dist;
      if (dme < 13000) {
        ac.flapLever = Math.max(ac.flapLever, 2);
        ap.sel.spd = 160;
      }
      if (dme < 10500) ac.gearDown = true;
      if (dme < 9500 && ac.d.ias < 180) ac.flapLever = 3;
      if (dme < 8500 && ac.d.ias < 172) {
        ac.flapLever = 4;
        ap.sel.spd = Math.round(ac.d.vapp);
      }
      for (const e of ac.events.splice(0))
        if (e.t === 'touchdown' && !td)
          td = {
            vsFpm: e.vs / FPM,
            ias: e.ias,
            bank: e.bank * RAD,
            pitch: e.pitch * RAD,
            along: ap.ils.along,
            cross: ap.ils.cross,
          };
      if (td && ac.d.gs < 8) {
        stop = { along: ap.ils.along, cross: ap.ils.cross };
        return false;
      }
    });
    if (LOG) console.log(td, stop);
    assert.ok(td, 'không chạm đất');
    assert.ok(td.vsFpm > -330 && td.vsFpm < -20, JSON.stringify(td));
    assert.ok(td.along > 150 && td.along < 1000, JSON.stringify(td));
    assert.ok(Math.abs(td.cross) < 9, JSON.stringify(td));
    assert.ok(stop && stop.along < rw.length - 200 && Math.abs(stop.cross) < 15, JSON.stringify(stop));
  });
}

test('hai đường băng song song, chiều dài đúng', () => {
  assert.ok(Math.abs(RUNWAYS[0].length - 3048) < 30 && Math.abs(RUNWAYS[1].length - 3800) < 40);
});

test('chạm đất quá mạnh thì gãy càng', () => {
  const ac = make();
  const rw = runwayEnd('25R');
  ac.place({
    x: rw.thr.x + rw.dir.x * 300,
    z: rw.thr.z + rw.dir.z * 300,
    agl: 60,
    hdg: rw.hdgDeg,
    ias: 135,
    gamma: -7 * DEG,
    flaps: 4,
  });
  ac.input.pitch = -0.3;
  for (let i = 0; i < 1500 && !ac.crashed; i++) ac.step(DT);
  assert.ok(ac.crashed);
});

for (const flaps of [0, 1, 2, 3, 4])
  test(`autoland cánh tà nấc ${flaps}: ga tự đóng và dừng trong đường băng`, () => {
    const ac = make({ spd: 8, dir: 240 }),
      ap = ac.ap,
      rw = runwayEnd('25L'),
      dist = 12000;
    ac.place({
      x: rw.thr.x - rw.dir.x * dist,
      z: rw.thr.z - rw.dir.z * dist,
      agl: 600,
      hdg: rw.hdgDeg,
      ias: 185,
      flaps,
      gear: true,
      fuel: 5000,
    });
    ap.setRunway(rw);
    ap.sel.alt = 2000;
    ap.athr = true;
    ap.sel.spd = [190, 175, 157, 145, 138][flaps];
    ap.leverOut = ac.lever = 0.3;
    ap.toggleAp(ac);
    ap.toggleApproach();
    ac.autobrake = 2;
    ac.spoilerArmed = true;
    let td = null;
    run(ac, 260, () => {
      for (const e of ac.events.splice(0)) if (e.t === 'touchdown') td ??= e;
      return !(td && ac.d.gs < 13);
    });
    const along = (ac.pos.x - rw.thr.x) * rw.dir.x + (ac.pos.z - rw.thr.z) * rw.dir.z;
    if (LOG) console.log('flaps', flaps, 'dừng ở', along.toFixed(0), '/', rw.length.toFixed(0), 'vs', td && (td.vs / FPM).toFixed(0));
    assert.ok(td, 'chưa chạm đất');
    assert.ok(ac.d.gs < 13, `không dừng: ${ac.d.gs.toFixed(0)} m/s, ga ${ac.lever.toFixed(2)}`);
    assert.ok(along < rw.length, 'chạy quá đường băng: ' + along.toFixed(0));
  });
