import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import fs from 'node:fs';
import records from '../src/data/airports.json' with { type: 'json' };
import zzzz from './fixtures/ZZZZ/record.json' with { type: 'json' };
import { GeoFrame, Shift, Space, NEAR_AIRPORT, MAX_AWAY } from '../src/world/geo.js';
import { Airports } from '../src/world/airports.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Recorder } from '../src/game/recorder.js';
import { Wind } from '../src/sim/wind.js';
import { FT, NM, RAD, FIELD_ELEV } from '../src/sim/units.js';

const near = (a, b, e, msg) => assert.ok(Math.abs(a - b) <= e, `${msg || ''} ${a} khác ${b} quá ${e}`);

/** Máy bay, autopilot và gốc toạ độ nối với nhau như trong Game. */
function rig({ ground = () => 0 } = {}) {
  const airports = new Airports([...records, zzzz]);
  const sgn = airports.get('VVTS'),
    zz = airports.get('ZZZZ');
  const space = new Space(airports, sgn);
  const env = {
    wind: new Wind(),
    paved: (x, z) => !!airports.onRunway(x, z, 3),
    obstacle: () => 0,
    ground,
    elev: space.frame.elev,
    wet: 0,
  };
  env.wind.set(0, 0, 0);
  const ac = new Aircraft(env),
    ap = new Autopilot(),
    shifts = [];
  ac.ap = ap;
  const go = (site) => {
    space.start(site);
    env.elev = space.frame.elev;
  };
  const step = (dt = 1 / 120) => {
    ac.step(dt);
    const s = space.follow(ac.pos);
    if (s) {
      s.move(ac.pos);
      env.elev = space.frame.elev;
      ap.onShift(s);
      ac.computeDerived();
      ap.computeIls(ac);
      shifts.push(s);
    }
    return s;
  };
  return { airports, sgn, zz, space, env, ac, ap, shifts, go, step };
}

test('hồ sơ sân bay đủ trường, có nguồn và ghi rõ phần mô phỏng', () => {
  const ids = new Set();
  for (const r of [...records, zzzz]) {
    assert.match(r.icao, /^[A-Z]{4}$/);
    assert.match(r.iata, /^[A-Z]{3}$/);
    assert.ok(!ids.has(r.icao), 'trùng mã ' + r.icao);
    ids.add(r.icao);
    assert.ok(r.name && r.city);
    // trong phạm vi Việt Nam
    assert.ok(r.lat > 8 && r.lat < 23.5 && r.lon > 102 && r.lon < 115, r.icao);
    assert.ok(Number.isFinite(r.elev) && r.elev >= 0);
    assert.ok(r.runways.length > 0);
    for (const w of r.runways) {
      for (const k of ['names', 'ends', 'displaced', 'als', 'gsOffset', 'gsSide'])
        assert.equal(w[k].length, 2, `${r.icao} ${w.names} ${k}`);
      assert.ok(w.width >= 18 && w.width <= 75);
      if (w.ils) assert.ok(w.ils.length === 2 && w.ils.every((q) => typeof q === 'boolean'));
      for (const a of w.als) assert.ok(['full', 'simple', 'none'].includes(a));
    }
    assert.ok(Array.isArray(r.points));
    assert.equal(typeof r.scenery.city, 'boolean');
    assert.equal(typeof r.scenery.sat, 'boolean');
    assert.ok(Object.keys(r.sources).length > 0, r.icao + ' thiếu nguồn');
    assert.ok(r.simulated.length > 0, r.icao + ' chưa ghi phần mô phỏng');
  }
});

test('hướng đường băng khớp với số hiệu, và cảnh sân bay có đủ file', () => {
  for (const a of new Airports([...records, zzzz]).list) {
    for (const e of a.ends) {
      const want = +e.name.slice(0, 2) * 10,
        diff = Math.abs(((e.hdgDeg - want + 540) % 360) - 180);
      assert.ok(diff < 12, `${a.icao} ${e.name}: hướng ${e.hdgDeg.toFixed(1)}`);
      assert.ok(e.length > 1200 && e.length < 4500);
    }
    assert.ok(a.defaultEnd);
    const dir = a.icao === 'ZZZZ' ? 'tests/fixtures/ZZZZ/' : `public/data/${a.icao}/`;
    const ap = JSON.parse(fs.readFileSync(new URL('../' + dir + 'airport.json', import.meta.url)));
    assert.ok(
      ap.stands.some((s) => s.kind === 'gate'),
      a.icao + ' cần ít nhất một bến đỗ',
    );
    for (const [has, files] of [
      [a.rec.scenery.city, ['city.binz']],
      [a.rec.scenery.sat, ['sat_near.jpg', 'sat_far.jpg']],
    ])
      if (has) for (const f of files) assert.ok(fs.existsSync(new URL('../' + dir + f, import.meta.url)), a.icao + ' ' + f);
  }
});

test('phép chiếu Tân Sơn Nhất giữ đúng công thức cũ, đổi đi đổi lại không lệch', () => {
  const f = new GeoFrame(10.8185, 106.652, 10),
    kx = 111320 * Math.cos((10.8185 * Math.PI) / 180);
  for (const [lat, lon] of [
    [10.8185, 106.652],
    [10.795, 106.7219],
    [12.4, 108.3],
    [21.2, 105.8],
  ]) {
    const p = f.toLocal(lat, lon);
    assert.equal(p.x, (lon - 106.652) * kx);
    near(p.z, -(lat - 10.8185) * 110600, 1e-9);
    const g = f.toGeo(p.x, p.z);
    near(g.lat, lat, 1e-10);
    near(g.lon, lon, 1e-10);
  }
});

test('dời gốc giữ nguyên vĩ độ, kinh độ, độ cao MSL và khoảng cách quanh máy bay', () => {
  const a = new GeoFrame(10.8185, 106.652, 10),
    b = new GeoFrame(12.4, 108.3, 620),
    pos = new THREE.Vector3(120000, 3000, -150000),
    g = a.toGeo(pos.x, pos.z);
  const s = new Shift(a, b, pos);
  const cam = pos.clone().add(new THREE.Vector3(30, 5, -40)),
    far = { x: 60000, z: -90000 },
    gf = a.toGeo(far.x, far.z),
    gap = cam.distanceTo(pos);
  s.move(pos);
  s.move(cam);
  s.point(far);
  const q = b.toGeo(pos.x, pos.z),
    qf = b.toGeo(far.x, far.z);
  near(q.lat, g.lat, 1e-9);
  near(q.lon, g.lon, 1e-9);
  near(qf.lat, gf.lat, 1e-9);
  near(qf.lon, gf.lon, 1e-9);
  near(pos.y + b.elev, 3010, 1e-6, 'độ cao MSL');
  near(cam.distanceTo(pos), gap, 1e-6, 'camera so với máy bay');
});

test('gốc chỉ dời khi cần: đứng yên quanh sân bay nhà, dời ở giữa đường, về đúng sân bay đến', () => {
  const { space, sgn, zz } = rig();
  assert.equal(space.origin, sgn);
  assert.equal(space.follow({ x: 30000, y: 1000, z: -40000 }), null);
  assert.equal(space.follow({ x: MAX_AWAY - 1, y: 1000, z: 0 }), null);
  const p = new THREE.Vector3(MAX_AWAY + 1, 1000, 0);
  const s = space.follow(p);
  assert.ok(s);
  assert.equal(space.origin, null);
  s.move(p);
  near(Math.hypot(p.x, p.z), 0, 1e-6, 'gốc mới nằm tại máy bay');
  near(p.y + space.frame.elev, 1010, 1e-9);
  near(Math.hypot(sgn.off.x, sgn.off.z), MAX_AWAY + 1, 1500, 'sân bay cũ vẫn ở đúng khoảng cách');
  assert.equal(space.follow(p), null, 'không dời lại ngay');
  // tới gần sân bay kia
  const q = new THREE.Vector3(zz.off.x + NEAR_AIRPORT - 500, 2000, zz.off.z);
  const t = space.follow(q);
  assert.ok(t);
  assert.equal(space.origin, zz);
  t.move(q);
  near(q.y + zz.elev, 2010, 1e-9);
  near(zz.off.x, 0, 1e-9);
  assert.equal(zz.ends[0].y, 0);
  assert.equal(space.follow(q), null);
});

test('hai sân bay gần nhau: bay giữa đường không làm gốc nhảy qua nhảy lại', () => {
  const twin = { ...zzzz, icao: 'ZZZY', lat: zzzz.lat, lon: zzzz.lon + 0.55 };
  const list = new Airports([zzzz, twin]),
    space = new Space(list, list.get('ZZZZ')),
    p = new THREE.Vector3(0, 1500, 0);
  let n = 0;
  const w = list.get('ZZZY').off.x;
  for (let k = 0; k < 400; k++) {
    // lượn qua lại quanh điểm giữa
    const goal = w / 2 + Math.sin(k / 9) * 2500;
    p.x = (space.origin.icao === 'ZZZZ' ? 0 : -w) + goal;
    const s = space.follow(p);
    if (s) n++;
  }
  assert.equal(n, 0);
});

test('đường băng, điểm mốc được cập nhật tại chỗ khi dời gốc', () => {
  const { sgn, zz, space } = rig(),
    e = sgn.end('25L'),
    thr = e.thr,
    vor = sgn.vor,
    [x0, z0] = [thr.x, thr.z];
  const len = e.length;
  space.start(zz);
  assert.equal(e.thr, thr);
  assert.equal(sgn.vor, vor);
  assert.ok(Math.hypot(thr.x - x0, thr.z - z0) > 100000);
  near(e.y, 10 - 620, 1e-9);
  assert.equal(e.length, len);
  space.start(sgn);
  near(thr.x, x0, 1e-6);
  near(thr.z, z0, 1e-6);
});

test('độ cao hiển thị đúng ở sân bay cao 620 m, và SGN vẫn như cũ', () => {
  const r = rig();
  for (const [site, msl] of [
    [r.sgn, FIELD_ELEV],
    [r.zz, 620],
  ]) {
    r.go(site);
    const e = site.defaultEnd;
    r.ac.place({ x: e.thr.x, z: e.thr.z, hdg: e.hdgDeg });
    r.ac.parkBrake = true;
    for (let i = 0; i < 240; i++) r.ac.step(1 / 120);
    near(r.ac.d.alt, msl / FT, 25, site.icao + ' đồng hồ độ cao');
    near(r.ac.d.ra, 0, 1, site.icao + ' radio altitude');
    assert.ok(r.ac.onGround && !r.ac.crashed);
  }
  assert.equal(r.sgn.level(3000), 3000);
  assert.equal(r.zz.level(3000), 5000);
});

test('mặt đất không nằm ở y = 0: máy bay đứng yên trên đồi 85 m', () => {
  const { ac, zz, go } = rig({ ground: () => 85 });
  go(zz);
  const e = zz.defaultEnd;
  ac.place({ x: e.thr.x, z: e.thr.z, hdg: e.hdgDeg });
  ac.parkBrake = true;
  for (let i = 0; i < 600; i++) ac.step(1 / 120);
  assert.ok(ac.onGround && !ac.crashed);
  near(ac.pos.y, 85 + 3.4, 1.2, 'cao độ trọng tâm');
  near(ac.d.ra, 0, 1);
  near(ac.d.alt, (620 + 85) / FT, 25);
});

test('phim xem lại không gãy khi gốc dời giữa chừng', () => {
  const { ac, ap, env, step, shifts, sgn } = rig(),
    rec = new Recorder();
  ap.runway = sgn.end('25L');
  ac.place({ x: MAX_AWAY - 1500, z: 0, agl: 900, hdg: 90, ias: 220, lever: 0.6 });
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  for (let i = 0; i < 120 * 30; i++) {
    const s = step();
    if (s) rec.onShift(s);
    rec.tick(ac, ap, env.wind, 0);
  }
  assert.equal(shifts.length, 1);
  // tua lại toàn bộ: mỗi khung hình chỉ được đi đúng quãng đường theo vận tốc
  const v = ac.vel.length(),
    prev = new THREE.Vector3();
  for (let k = 0, t = rec.timeOf(1); t < rec.t - 0.05; t += 1 / 60, k++) {
    rec.apply(t, ac, ap, env.wind);
    if (k) near(ac.pos.distanceTo(prev), v / 60, v / 60 / 4, `giây ${t.toFixed(2)}`);
    prev.copy(ac.pos);
  }
});

test('ILS và NAV không nhảy khi gốc dời', () => {
  const { ac, ap, space, step, shifts, sgn } = rig();
  ap.runway = sgn.end('25L');
  ac.place({ x: MAX_AWAY - 300, z: 500, agl: 1500, hdg: 90, ias: 250, lever: 0.6 });
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  const goal = { lat: 10.9, lon: 107.9 };
  ap.setNav({ ...space.frame.toLocal(goal.lat, goal.lon), n: 'X' });
  let before;
  step();
  for (let i = 0; i < 120 * 20 && !shifts.length; i++) {
    before = { dist: ap.ils.dist, cross: ap.ils.cross, hdg: ac.d.hdg, alt: ac.d.alt, tas: ac.d.tas };
    step();
  }
  assert.equal(shifts.length, 1);
  near(ap.ils.dist, before.dist, 130, 'khoảng cách ILS');
  near(ap.ils.cross, before.cross, 60, 'độ lệch ILS');
  near(ac.d.hdg, before.hdg, 0.05);
  near(ac.d.alt, before.alt, 5);
  near(ac.d.tas, before.tas, 0.5);
  const g = space.frame.toGeo(ap.nav.x, ap.nav.z);
  near(g.lat, goal.lat, 1e-9);
  near(g.lon, goal.lon, 1e-9);
});

test('bay từ Tân Sơn Nhất tới sân bay giả cao 620 m rồi tự hạ cánh', { timeout: 120000 }, () => {
  const { ac, ap, zz, space, shifts, step } = rig(),
    rw = zz.end('21');
  ap.runway = rw;
  ac.place({ x: 9000, z: -9000, agl: 3800, hdg: 40, ias: 270, fuel: 5000, lever: 0.6 });
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  ap.setSpd(280);
  ap.setAlt(zz.level(10000));
  ap.setNav({ x: zz.off.x, z: zz.off.z, n: 'ZZZZ' });
  let t = 0;
  const until = (sec, f) => {
    for (const end = t + sec; t < end; t += 1 / 120) {
      step();
      assert.ok(!ac.crashed, 'máy bay rơi: ' + ac.crashReason);
      assert.ok(Math.hypot(ac.pos.x, ac.pos.z) < MAX_AWAY + 50, 'gốc không theo kịp máy bay');
      if (f()) return true;
    }
    return false;
  };
  const left = () => Math.hypot(ac.pos.x - rw.thr.x, ac.pos.z - rw.thr.z);
  assert.ok(until(2400, () => left() < 24 * NM), 'không tới được gần sân bay');
  assert.ok(shifts.length >= 3, 'chỉ dời gốc ' + shifts.length + ' lần');
  assert.equal(space.origin, zz);
  // giảm độ cao, ra trục ILS
  ap.setAlt(zz.level(2500));
  ap.setSpd(210);
  ap.setNav({ ils: true, n: 'ILS' });
  assert.ok(
    until(1500, () => {
      const d = ac.d;
      if (ap.nav?.told) ap.toggleApproach(); // người chơi nhấn I khi được báo đã vào trục
      if (d.ias < 215 && ac.flapLever < 1) ac.flapLever = 1;
      if (ap.ils.valid && ap.ils.dist < 9 * NM && d.ias < 212) {
        if (ac.flapLever < 2) ac.flapLever = 2;
        if (ap.mode.vert === 'GS' || ap.ils.dist < 7 * NM) {
          ac.gearDown = true;
          if (d.ias < 185) ac.flapLever = Math.max(ac.flapLever, 3);
          if (d.ias < 170) ac.flapLever = 4;
          ap.setSpd(ac.flapLever === 4 ? Math.round(d.vapp) : 160);
        }
      }
      return ac.onGround;
    }),
    `không hạ cánh được: ${ap.mode.lat} ${ap.mode.vert} ra ${ac.d.raFt.toFixed(0)}`,
  );
  const along = (ac.pos.x - rw.thr.x) * rw.dir.x + (ac.pos.z - rw.thr.z) * rw.dir.z,
    cross = (ac.pos.x - rw.thr.x) * rw.right.x + (ac.pos.z - rw.thr.z) * rw.right.z;
  assert.ok(along > 100 && along < 1000, 'chạm đất ở ' + along.toFixed(0) + ' m');
  near(cross, 0, 8, 'lệch tim đường băng');
  near(ac.d.alt, 620 / FT, 40, 'đồng hồ độ cao khi chạm đất');
});
