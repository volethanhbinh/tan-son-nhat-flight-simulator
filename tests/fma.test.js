import test from 'node:test';
import assert from 'node:assert/strict';
import { ilsPoint } from '../src/sim/autopilot.js';
import { fma, FmaWatch, unstable } from '../src/sim/fma.js';
import { rig, configure, NM, FT } from './matrix.js';

const show = ({ ac, ap }) => fma(ac, ap);
const cruise = (o = {}, h = 5000, ias = 250) => {
  const r = rig(o);
  r.place({ x: 0, z: 0, agl: h * FT, hdg: 30, ias, gear: false, lever: 0.5 });
  r.ap.toggleAp(r.ac);
  r.ap.toggleAthr(r.ac);
  return r;
};
const wait = (r, s) => {
  const end = r.t + s;
  r.until(() => r.t >= end, s + 1, '');
};

test('FMA: OP CLB, OP DES, V/S, ALT*, ALT và HDG', () => {
  const r = cruise(),
    { ac, ap } = r;
  ap.setAlt(8000);
  wait(r, 1);
  let f = show(r);
  assert.deepEqual([f.thr.t, f.vert.t, f.lat.t, f.sts.t, f.sts.t2], ['THR CLB', 'OP CLB', 'HDG', 'AP1', 'A/THR']);
  r.until(() => ap.mode.vert === 'ALT', 300, 'tới độ cao');
  assert.equal(show(r).vert.t, 'ALT*');
  r.until(() => show(r).vert.t === 'ALT', 60, 'ổn định ở độ cao');
  assert.equal(show(r).thr.t, 'SPEED');
  ap.setAlt(6000);
  wait(r, 1);
  assert.deepEqual([show(r).thr.t, show(r).vert.t], ['THR IDLE', 'OP DES']);
  ap.setVs(-700);
  wait(r, 1);
  assert.equal(show(r).vert.t, 'V/S -700');
  assert.equal(ac.crashed, false);
});

test('FMA: lúc trên đường băng vẫn như cũ', () => {
  const r = rig(),
    { ac, ap } = r;
  r.place({ x: ap.runway.start.x, z: ap.runway.start.z, hdg: ap.runway.hdgDeg, flaps: 1 });
  ap.fd = true;
  assert.deepEqual([show(r).thr.t, show(r).vert.t, show(r).lat.t], ['', '', '']);
  ac.lever = 1;
  assert.equal(show(r).thr.t, 'MAN TOGA');
});

const final = (o, ias = 150, out = 8, flaps = 3) => {
  const r = rig(o),
    rw = r.ap.runway,
    p = ilsPoint(rw, out);
  if (o.rnp) r.ap.setRnp(true);
  r.place({ x: p.x, z: p.z, agl: out * NM * Math.tan(Math.PI / 60) - 100, hdg: rw.hdgDeg, ias, flaps, gear: ias < 240, lever: 0.4 });
  r.ap.toggleAp(r.ac);
  r.ap.toggleAthr(r.ac);
  r.ap.setAlt(Math.round(r.ac.d.alt));
  r.ap.toggleApproach();
  return r;
};

test('FMA: ILS và go-around', () => {
  const r = final({}),
    { ac, ap } = r;
  let f = show(r);
  assert.deepEqual([f.vert.t2, f.lat.t2], ['G/S', 'LOC']);
  r.until(() => ap.mode.vert === 'GS', 60, 'bắt G/S');
  f = show(r);
  assert.deepEqual([f.vert.t, f.lat.t, f.app.t, f.app.t2], ['G/S', 'LOC', 'CAT3', 'DUAL']);
  r.until(() => ac.d.raFt < 900, 200, 'xuống', () => configure(r));
  ap.goAround(ac);
  wait(r, 0.1);
  f = show(r);
  assert.deepEqual([f.thr.t, f.vert.t, f.lat.t, f.app.t], ['MAN TOGA', 'SRS', 'GA TRK', '']);
});

test('FMA: RNP hiện FINAL APP và độ cao tối thiểu', () => {
  const r = final({ rnp: true }),
    { ap } = r;
  assert.deepEqual([show(r).vert.t2, show(r).lat.t2], ['FINAL', 'APP NAV']);
  r.until(() => ap.mode.vert === 'GS', 60, 'bắt dốc');
  const f = show(r);
  assert.deepEqual([f.both, f.vert.t, f.lat.t, f.app.t, f.app.t2], ['FINAL APP', '', '', 'MINIMUM', '400']);
});

test('đường băng không có ILS thì luôn là RNP', () => {
  const r = rig(),
    { ap } = r;
  assert.equal(ap.setRnp(false), false);
  ap.setRunway({ ...ap.runway, ils: false });
  assert.ok(ap.mode.rnp && ap.setRnp(false));
});

test('khung mode vừa đổi hiện trong 10 giây', () => {
  const w = new FmaWatch(),
    f = (t, v) => ({ thr: { t }, vert: { t: v }, lat: { t: 'NAV' }, both: '' });
  assert.ok(!w.update(f('SPEED', 'ALT'), 0).vert);
  assert.ok(w.update(f('SPEED', 'DES'), 1).vert);
  assert.ok(w.update(f('SPEED', 'DES'), 10).vert && !w.update(f('SPEED', 'DES'), 10).thr);
  assert.ok(!w.update(f('SPEED', 'DES'), 11.5).vert);
});

for (const ias of [250, 300])
  test(`vào ILS ở ${ias} kt: chưa ổn định ở 1.000 và 500 ft, TOGA cứu được`, () => {
    const r = final({}, ias, 8.5, 0),
      { ac, ap } = r,
      d = ac.d,
      bad = [];
    r.until(() => d.raFt < 480, 400, 'xuống 500 ft', () => {
      if (d.raFt < 1000 && !bad.length) bad.push(unstable(ac, ap));
    });
    bad.push(unstable(ac, ap));
    for (const b of bad) assert.ok(b.includes('chưa đủ cánh tà') && b.some((x) => x.startsWith('nhanh hơn')), b.join());
    ap.goAround(ac);
    r.until(() => r.ev.includes('ga-nav'), 300, 'bay lại');
    r.until(() => r.td, 1500, 'hạ cánh', () => configure(r));
    assert.ok(r.td.along > 100 && r.td.along < 1000, 'chạm đất ở ' + r.td.along);
  });

test('tiếp cận bình thường thì không bị báo chưa ổn định', () => {
  const r = final({ wind: [250, 25, 0.1] }),
    { ac, ap } = r;
  r.until(() => ac.d.raFt < 1000, 300, 'xuống 1.000 ft', () => {
    configure(r);
    ap.setSpd(Math.round(ac.flapLever === 4 ? ac.d.vapp : ac.d.vapp + 10));
  });
  assert.deepEqual(unstable(ac, ap), []);
  r.until(() => ac.d.raFt < 500, 200, 'xuống 500 ft');
  assert.deepEqual(unstable(ac, ap), []);
});
