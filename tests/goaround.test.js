import test from 'node:test';
import assert from 'node:assert/strict';
import { ilsPoint } from '../src/sim/autopilot.js';
import { rig, pick, configure, cleanUp, DIRS, NM, FT } from './matrix.js';

/** Đang trên ILS, ổn định, ở độ cao h ft trên ngưỡng. */
function onFinal(o, h) {
  const r = rig(o),
    { ac, ap } = r,
    rw = ap.runway,
    from = Math.max(h + 700, 1300),
    p = ilsPoint(rw, (from * FT) / Math.tan((3 * Math.PI) / 180) / NM - 0.16);
  if (o.rnp) ap.setRnp(true);
  r.place({ x: p.x, z: p.z, agl: from * FT + 3, hdg: rw.hdgDeg, ias: 140, flaps: 4, gamma: -0.05, lever: 0.45 });
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  ap.setSpd(Math.round(ac.d.vapp));
  ap.toggleApproach();
  ac.spoilerArmed = true;
  return r;
}

const cases = [1000, 400, 200, 100, 50, 30].flatMap((h, i) =>
  DIRS.flatMap((dir, j) => [50, 64, 76].map((tons, k) => ({ h, tons, wind: [dir, [8, 20, 30][(i + j + k) % 3], 0.12], n: i * 100 + j }))),
);
for (const c of pick(cases, 11))
  test(`bay lại từ ${c.h} ft, gió ${c.wind[0]}/${c.wind[1]}, ${c.tons} tấn, rồi quay lại hạ cánh`, () => {
    const r = onFinal(c, c.h),
      { ac, ap } = r,
      d = ac.d;
    r.until(() => d.raFt <= c.h, 200, 'xuống tới độ cao thử');
    assert.equal(ap.mode.vert, 'GS');
    assert.ok(ap.canGoAround(ac));
    ap.goAround(ac);
    let low = 1e9;
    r.until(() => ap.mode.vert !== 'SRS', 200, 'lên tới 1.500 ft', () => {
      low = Math.min(low, d.raFt);
      cleanUp(r);
      assert.ok(Math.abs(d.phi) < 0.2, 'nghiêng khi bay lại ' + d.phi);
    });
    assert.ok(!r.scrape, 'quệt đuôi');
    if (c.h >= 100) assert.equal(r.contact, 0, 'chạm đất khi bay lại');
    if (c.h >= 200) assert.ok(c.h - low < 90, `mất ${c.h - low} ft`);
    assert.ok(ap.engaged && ap.athr && !ap.toga && ap.mode.vert === 'OP');
    r.until(() => r.ev.includes('ga-nav'), 200, 'lên tới 3.000 ft', () => cleanUp(r));
    r.td = null;
    r.until(() => r.td, 1500, 'hạ cánh lại', () => configure(r));
    assert.ok(r.td.along > 100 && r.td.along < 1000 && Math.abs(r.td.cross) < 9, JSON.stringify(r.td));
    r.until(() => d.gs < 5, 120, 'dừng', () => (ac.input.brake = 0.5));
    assert.ok(!ap.around);
  });

test('TOGA chỉ là bay lại khi đang tiếp cận', () => {
  const r = rig(),
    { ac, ap } = r,
    rw = ap.runway;
  r.place({ x: rw.start.x, z: rw.start.z, hdg: rw.hdgDeg, flaps: 1 });
  assert.ok(!ap.canGoAround(ac), 'trên đường băng là cất cánh');
  r.place({ x: 0, z: 0, agl: 3000 * FT, hdg: 0, ias: 220, gear: false });
  assert.ok(!ap.canGoAround(ac), 'đang bay đường dài');
});

test('autopilot tắt: Flight Director vẫn dẫn bay lại, ga tự động nhận lại ở 1.500 ft', () => {
  const r = onFinal({}, 500),
    { ac, ap } = r;
  r.until(() => ac.d.raFt < 500, 200, 'xuống 500 ft');
  ap.toggleAp(ac);
  ap.goAround(ac);
  assert.ok(!ap.engaged && ap.toga && ac.lever === 1);
  r.until(() => !ap.toga, 200, 'hết TOGA', () => {
    ac.input.pitch = Math.max(-0.5, Math.min(0.7, (ap.gammaCmd - ac.d.gamma) * 5 - ac.gammaDot * 4));
    cleanUp(r);
  });
  assert.ok(ap.athr && ac.d.raFt > 1500 && !r.contact);
});

test('đang bay lại mà người lái xoay HDG thì theo người lái, không tự vòng lại', () => {
  const r = onFinal({}, 500),
    { ac, ap } = r;
  r.until(() => ac.d.raFt < 500, 200, 'xuống 500 ft');
  ap.goAround(ac);
  ap.setHdg(300);
  r.until(() => ap.mode.vert === 'ALT', 300, 'lên tới độ cao', () => cleanUp(r));
  assert.equal(ap.mode.lat, 'HDG');
  assert.ok(!r.ev.includes('ga-nav'));
});
