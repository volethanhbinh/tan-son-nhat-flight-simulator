import test from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';
import { Recorder, snapshot, PRE, POST } from '../src/game/recorder.js';
import { runwayEnd, onRunway } from '../src/world/runways.js';
import { NM, DEG } from '../src/sim/units.js';

const DT = 1 / 120;

/** Bay một lượt autoland, ghi hình suốt; trả về mẫu thật để so với bản phát lại. */
function flyApproach(seconds, startNm = 2.2) {
  const wind = new Wind();
  wind.set(300, 10, 0.15);
  const ac = new Aircraft({ wind, paved: (x, z) => !!onRunway(x, z, 5), obstacle: () => 0, wet: 0 }),
    ap = new Autopilot(),
    rec = new Recorder(),
    rw = runwayEnd('25L'),
    D = startNm * NM,
    truth = [];
  ac.ap = ap;
  ap.setRunway(rw);
  const h = (D + rw.gsOffset) * Math.tan(3 * DEG) + 3.6;
  ac.place({
    x: rw.thr.x - rw.dir.x * D,
    z: rw.thr.z - rw.dir.z * D,
    agl: h,
    hdg: rw.hdgDeg,
    ias: 140,
    gamma: -3 * DEG,
    flaps: 4,
    fuel: 4200,
  });
  ac.step(DT);
  ap.toggleAthr(ac);
  ap.toggleAp(ac);
  ap.toggleApproach();
  ac.spoilerArmed = true;
  ac.autobrake = 2;
  ac.events.length = 0;
  for (let i = 0; i < seconds / DT; i++) {
    ac.step(DT);
    rec.tick(ac, ap, wind, i * DT);
    for (const e of ac.events.splice(0)) if (e.t === 'touchdown' && rec.touchdownAt === null) rec.touchdownAt = rec.t;
    truth.push({
      t: rec.t,
      pos: ac.pos.clone(),
      quat: ac.quat.clone(),
      ias: ac.d.ias,
      onGround: ac.onGround,
      spoiler: ac.surf.spoiler,
    });
  }
  return { ac, ap, wind, rec, truth };
}

test('phát lại trùng với chuyến bay thật', () => {
  const { ac, ap, wind, rec, truth } = flyApproach(95),
    c = rec.clip();
  assert.ok(c, 'phải có đoạn phim');
  assert.ok(!c.crash);
  assert.ok(Math.abs(c.mark - c.t0 - PRE) < 0.1 && Math.abs(c.t1 - c.mark - POST) < 0.1, JSON.stringify(c));
  let worst = 0;
  for (const s of truth) {
    if (s.t < c.t0 || s.t > c.t1) continue;
    rec.apply(s.t, ac, ap, wind);
    worst = Math.max(worst, ac.pos.distanceTo(s.pos), ac.quat.angleTo(s.quat) * 10);
    assert.ok(Math.abs(ac.d.ias - s.ias) < 2.5, `ias ${ac.d.ias} / ${s.ias}`);
  }
  assert.ok(worst < 0.06, 'sai lệch lớn nhất ' + worst);
  rec.apply(c.mark - 1, ac, ap, wind);
  assert.equal(ac.onGround, false);
  rec.apply(c.mark + 5, ac, ap, wind);
  assert.equal(ac.onGround, true);
  assert.ok(ac.surf.spoiler > 0.9, 'cánh cản phải bung khi xem lại');
});

test('dừng ghi sau khi chạm đất nên lăn bánh lâu không đè mất đoạn tiếp cận', () => {
  const { rec } = flyApproach(170),
    c = rec.clip();
  assert.ok(rec.frozen);
  assert.ok(Math.abs(c.mark - c.t0 - PRE) < 0.1, JSON.stringify(c));
});

test('bộ nhớ vòng: bay lâu trước khi hạ cánh vẫn giữ đúng đoạn cuối', () => {
  const { rec, ac, ap, wind, truth } = flyApproach(210, 6),
    c = rec.clip();
  assert.ok(rec.count > rec.cap, 'phải quay vòng bộ nhớ');
  assert.ok(c && c.t1 - c.t0 > PRE + POST - 0.2, JSON.stringify(c));
  const s = truth.find((q) => q.t >= c.t0 + 3);
  rec.apply(s.t, ac, ap, wind);
  assert.ok(ac.pos.distanceTo(s.pos) < 0.06);
});

test('xem lại xong thì trạng thái bay được trả nguyên vẹn', () => {
  const { ac, ap, wind, rec } = flyApproach(80),
    plain = () =>
      JSON.stringify([
        ac.pos,
        ac.vel,
        ac.quat,
        ac.omega,
        ac.accel,
        ac.surf,
        ac.input,
        ac.onGround,
        ac.airTime,
        ac.lever,
        ac.crashed,
        ac.autobrake,
        ac.gear.map((g) => [g.comp, g.spin, g.steerAngle, g.onGround]),
        ac.engines.map((e) => [e.n1, e.reverse, e.egt]),
        ap.engaged,
        ap.athr,
        ap.mode,
        ap.sel,
        wind.vec,
      ]),
    before = plain(),
    restore = snapshot(ac, ap, wind);
  rec.apply(rec.clip().t0 + 2, ac, ap, wind);
  assert.notEqual(plain(), before);
  restore();
  assert.equal(plain(), before);
});

test('tai nạn: phim dừng đúng lúc va chạm', () => {
  const { rec, ac, ap, wind } = flyApproach(20);
  rec.crashAt = rec.t - 3;
  const c = rec.clip();
  assert.ok(c.crash && c.mark === rec.crashAt);
  rec.apply(c.mark - 0.5, ac, ap, wind);
  assert.equal(ac.crashed, false);
  rec.apply(c.mark + 0.5, ac, ap, wind);
  assert.equal(ac.crashed, true);
});
