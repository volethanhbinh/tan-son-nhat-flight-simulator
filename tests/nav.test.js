import test from 'node:test';
import assert from 'node:assert/strict';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';
import { runwayEnd, onRunway } from '../src/world/runways.js';
import { NM } from '../src/sim/units.js';
import { MapView } from '../src/ui/map.js';

const DT = 1 / 120;

function fly({ x = 0, z = 0, hdg = 90, alt = 2000, ias = 210, runway = '25L', wind = 0 }) {
  const w = new Wind();
  w.set(330, wind, 0);
  const ac = new Aircraft({ wind: w, paved: (a, b) => !!onRunway(a, b, 5), obstacle: () => 0, wet: 0 });
  const ap = (ac.ap = new Autopilot());
  ap.setRunway(runwayEnd(runway));
  ac.place({ x, z, agl: alt * 0.3048 - 6, hdg, ias, gear: false, fuel: 6000 });
  ap.sel.alt = alt;
  ap.athr = true;
  ap.sel.spd = ias;
  ac.lever = ap.leverOut = 0.3;
  ap.toggleAp(ac);
  return { ac, ap };
}
/** Chạy tới khi fn trả về true; trả về số giây. */
function until(ac, max, fn) {
  for (let i = 0; i < max / DT; i++) {
    ac.step(DT);
    assert.ok(!ac.crashed, 'máy bay rơi: ' + ac.crashReason);
    if (fn()) return i * DT;
  }
  return null;
}

for (const [name, x, z] of [
  ['trước mặt', 12000, 800],
  ['sau lưng', -9000, 500],
  ['ngay sát bên cạnh, lọt trong vòng lượn', 300, 2200],
  ['ngay sau đuôi', -1500, 0],
])
  test('NAV bay tới điểm ' + name, () => {
    const { ac, ap } = fly({ wind: 15 });
    ap.setNav({ x, z, n: 'X' });
    let min = 1e9;
    const t = until(ac, 600, () => {
      min = Math.min(min, Math.hypot(ac.pos.x - x, ac.pos.z - z));
      return !ap.nav;
    });
    assert.ok(t !== null, 'không tới nơi, gần nhất ' + min);
    assert.ok(min < 900, 'lệch ' + min);
    assert.equal(ap.mode.lat, 'HDG');
    assert.ok(ap.engaged && ap.events.includes('nav-done'));
    assert.ok(Math.abs(ac.d.alt - 2000) < 200, 'độ cao ' + ac.d.alt);
  });

test('NAV ra trục ILS từ mọi phía rồi bắt được ILS', () => {
  for (const runway of ['25L', '07R'])
    for (const [x, z] of [
      [0, 0],
      [14800, 5400],
      [16000, -7000],
      [26000, -9000],
      [-15000, 9000],
      [-15000, -9000],
      [3000, 16000],
      [30000, 9000],
      [-30000, 3000],
    ])
      for (const hdg of [70, 160, 250, 340]) {
        const tag = `${runway} ${x},${z} hdg ${hdg}`,
          { ac, ap } = fly({ x, z, hdg, runway, wind: 12 });
        ap.setNav({ ils: true, n: 'ILS' });
        assert.ok(until(ac, 1500, () => ap.nav?.told || !ap.nav) !== null && ap.nav, tag + ': không ra được trục');
        assert.ok(ap.ils.dist > 5.8 * NM, `${tag}: vào trục quá gần ${(ap.ils.dist / NM).toFixed(1)} NM`);
        ap.toggleApproach();
        assert.ok(until(ac, 200, () => ap.mode.lat === 'LOC' && ap.mode.vert === 'GS') !== null, tag + ': không bắt được ILS');
        assert.equal(ap.nav, null);
      }
});

test('NAV: đặt trên mặt đất thì giữ hướng băng, xoay HDG hoặc hủy thì xóa điểm đến', () => {
  const { ac, ap } = fly({});
  ap.setNav({ x: 5000, z: 9000, n: 'X' });
  assert.equal(ap.navPath().length, 1);
  ap.setHdg(120);
  assert.equal(ap.nav, null);
  assert.equal(ap.mode.lat, 'HDG');
  ap.setNav({ ils: true });
  ap.toggleAp(ac); // tắt rồi bật lại vẫn nhớ điểm đến
  ap.toggleAp(ac);
  assert.equal(ap.mode.lat, 'NAV');
  ap.clearNav(ac);
  assert.equal(ap.mode.lat, 'HDG');
  assert.deepEqual(ap.navPath(), []);

  const rw = runwayEnd('25L');
  ac.place({ x: rw.start.x + rw.dir.x * 60, z: rw.start.z + rw.dir.z * 60, hdg: rw.hdgDeg });
  ap.sel.hdg = Math.round(rw.hdgDeg);
  ap.bankCmd = 0;
  ap.setNav({ x: 5000, z: 9000, n: 'X' });
  for (let i = 0; i < 240; i++) ac.step(DT);
  assert.ok(ac.onGround && Math.abs(ap.bankCmd) < 0.02);
});

test('phép chiếu bản đồ: đổi qua lại khớp nhau, phóng to giữ nguyên điểm dưới con trỏ', () => {
  const v = new MapView();
  Object.assign(v, { x: 1200, z: -800, mpp: 12, rot: 0.7, w: 900, h: 600 });
  const p = v.toWorld(100, 450),
    [x, y] = v.toScreen(p.x, p.z);
  assert.ok(Math.hypot(x - 100, y - 450) < 1e-6);
  v.zoomAt(0.5, 100, 450);
  const q = v.toWorld(100, 450);
  assert.ok(Math.hypot(q.x - p.x, q.z - p.z) < 1e-6 && v.mpp === 6);
  v.pan(30, -20);
  const [a, b] = v.toScreen(p.x, p.z);
  assert.ok(Math.hypot(a - 130, b - 430) < 1e-6);
  v.rot = 0; // bắc ở trên: đi về bắc (-z) là lên trên màn hình
  assert.ok(v.toScreen(v.x, v.z - 100)[1] < 300);
});
