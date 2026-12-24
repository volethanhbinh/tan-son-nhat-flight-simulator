import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, pick, DIRS, NM, FT, DEG } from './matrix.js';
import { entryKind, holdSpeed } from '../src/sim/hold.js';

const start = (r, dir, alt, dist = 9) => {
  const fix = { x: 30000, z: -30000, n: 'X' },
    b = dir * DEG;
  r.place({ x: fix.x - Math.sin(b) * dist * NM, z: fix.z + Math.cos(b) * dist * NM, agl: alt * FT, hdg: dir, ias: 230, gear: false, lever: 0.5 });
  r.ap.toggleAp(r.ac);
  r.ap.toggleAthr(r.ac);
  r.ap.setAlt(Math.round(r.ac.d.alt / 100) * 100);
  return fix;
};

test('kiểu nhập vòng chờ theo hướng tới', () => {
  const kind = (deg) => entryKind(deg * DEG, 0);
  assert.deepEqual([0, 60, 100, 300].map(kind), ['direct', 'direct', 'direct', 'direct']);
  assert.deepEqual([120, 150, 180].map(kind), ['tear', 'tear', 'tear']);
  assert.deepEqual([200, 250, 280].map(kind), ['par', 'par', 'par']);
});

test('tốc độ bay chờ không vượt giới hạn theo độ cao', () => {
  for (const [alt, lim] of [[8000, 230], [18000, 240], [30000, 265]]) {
    const r = rig({ tons: 77 });
    r.place({ x: 0, z: 0, agl: alt * FT, hdg: 0, ias: 250, gear: false });
    const v = holdSpeed(r.ac);
    assert.ok(v <= lim && v > r.ac.d.vls, `${alt}: ${v}`);
  }
});

const cases = DIRS.flatMap((dir) => [
  { dir, wind: [0, 0, 0], tons: 64, alt: 5000 },
  { dir, wind: [(dir * 7) % 360, 35, 0.1], tons: 50, alt: 6000 },
  { dir, wind: [(dir * 5 + 90) % 360, 35, 0.1], tons: 76, alt: 16000 },
]);
for (const c of pick(cases, 4))
  test(`bay chờ: tới từ ${c.dir}°, gió ${c.wind[0]}/${c.wind[1]}, ${c.tons} tấn, ${c.alt} ft`, () => {
    const r = rig(c),
      { ac, ap } = r,
      fix = start(r, c.dir, c.alt),
      n = ap.startHold(ac, fix);
    n.hold.course = 0; // cố định hướng vòng để gặp đủ các kiểu nhập
    let miss = 1e9,
      laps = 0;
    r.until(() => n.hold.laps >= 3, 3600, 'xong 3 vòng', () => {
      assert.ok(Math.abs(ac.d.phi) < 30 * DEG, 'nghiêng ' + ac.d.phi / DEG);
      assert.ok(Math.abs(ac.d.alt - ap.sel.alt) < 200, 'độ cao ' + ac.d.alt);
      if (n.hold.phase === 'in' || n.hold.phase === 't1') miss = Math.min(miss, Math.hypot(n.x - ac.pos.x, n.z - ac.pos.z));
      else if (miss < 1e9) {
        assert.ok(miss < 0.3 * NM, 'lệch điểm chờ ' + miss);
        laps++;
        miss = 1e9;
      }
    });
    assert.ok(laps >= 2);
    assert.ok(!ac.alphaFloor && r.ev.includes('hold-in') && r.ev.filter((e) => e === 'hold-lap').length === 3);
    ap.exitHold(ac);
    r.until(() => ap.mode.lat === 'HDG', 900, 'về điểm chờ');
    assert.ok(Math.hypot(fix.x - ac.pos.x, fix.z - ac.pos.z) < 1500);
  });

test('bay chờ giữa lộ trình: đứng yên hồ sơ hạ độ cao, thoát ra thì bay tiếp và hạ cánh đón đúng điểm', () => {
  const r = rig({ at: 'VVTS', plan: { to: 'VVDN' }, wind: [220, 25, 0.05] }),
    { ac, ap, plan, space } = r,
    p = planPoint(r, 0.72);
  r.place({ x: p.x, z: p.z, agl: 28000 * FT, hdg: p.hdg, ias: 280, gear: false, lever: 0.6 });
  plan.cruise = 29000;
  plan.i = 2;
  ap.setPlan(plan);
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  r.until(() => r.t > 60, 90, 'ổn định');
  const n = ap.startHold(ac);
  assert.ok(n.hold.here, 'điểm kế tiếp còn xa thì chờ tại chỗ');
  r.until(() => n.hold.laps >= 2, 3000, 'xong 2 vòng');
  const left = plan.left;
  assert.equal(ap.mode.lat, 'NAV');
  assert.ok(ap.hold && plan.on && plan.vert);
  assert.ok(Math.hypot(n.x - ac.pos.x, n.z - ac.pos.z) < 3000, 'dời gốc không làm điểm chờ trôi');
  ap.exitHold(ac);
  assert.ok(!ap.hold && plan.on && ap.nav.ils);
  r.until(() => ap.mode.lat === 'LOC', 4000, 'bắt LOC', () => {
    if (ap.nav?.ils && plan.left < 11 * NM && ac.d.ias < 225 && !ac.flapLever) ac.flapLever = 1;
  });
  assert.ok(left > 20 * NM && space.origin?.icao === 'VVDN');
  assert.ok(Math.abs(ac.d.alt - plan.join) < 300, 'độ cao khi đón ILS ' + ac.d.alt);
});

/** Điểm nằm trên đường thẳng tới sân bay đến, đã đi được phần k của chặng. */
function planPoint({ plan, space }, k) {
  const q = space.frame.toLocal(plan.to.rec.lat, plan.to.rec.lon);
  return { x: q.x * k, z: q.z * k, hdg: (Math.atan2(q.x, -q.z) / DEG + 360) % 360 };
}
