import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import records from '../src/data/airports.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Space } from '../src/world/geo.js';
import { Mask, packWater, unpackWater, inLake } from '../src/world/water.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Wind } from '../src/sim/wind.js';
import { gradeDitch } from '../src/sim/ditch.js';
import { Euler } from 'three';
import { DEG, KT } from '../src/sim/units.js';
import { realTerrain, realWater } from './dem.js';
import { Coach } from '../src/game/coach.js';
import { missionsAt } from '../src/game/config.js';
import { Recorder } from '../src/game/recorder.js';
import { Autopilot } from '../src/sim/autopilot.js';

const list = () => new Airports(records);

test('gói hồ và biển: mở ra đúng, đảo không phải là nước', () => {
  const sq = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]],
    sea = Uint8Array.from({ length: 24 }, (_, i) => (i % 5 === 0 ? 1 : 0)),
    d = unpackWater(packWater({ lakes: [{ name: 'Hồ thử', level: 61.5, km2: 12.34, rings: [sq(10700000, 1100000, 9000), sq(10700000, 1100000, 1000)], tris: [0, 1, 2] }], sea, w: 6, h: 4 }));
  const [l] = d.lakes;
  assert.deepEqual([l.name, l.level, l.rings.length, [...l.tris]], ['Hồ thử', 61.5, 2, [0, 1, 2]]);
  assert.ok(inLake(l, 107.05, 11.05));
  assert.ok(!inLake(l, 107.0, 11.0), 'giữa đảo');
  assert.ok(!inLake(l, 107.2, 11.0));
  for (let i = 0; i < 24; i++) assert.equal((d.sea[i >> 3] >> (i & 7)) & 1, sea[i]);
});

test('lưới đánh dấu khớp với tam giác', () => {
  const m = new Mask(1000, 10).fill([-500, -500, 500, -500, 500, 500, -500, 500], [0, 1, 2, 0, 2, 3]);
  for (let x = -905; x < 1000; x += 70) for (let z = -905; z < 1000; z += 70) assert.equal(m.at(x, z), Math.abs(x) < 500 && Math.abs(z) < 500, `${x},${z}`);
  assert.equal(m.at(5000, 0), false);
});

for (const icao of ['VVTS', 'VVDN', 'VVNB'])
  test(`mặt nước quanh ${icao}: đường băng khô, sông không có bậc, hồ và biển đúng chỗ`, () => {
    const airports = list(),
      site = airports.get(icao),
      space = new Space(airports, site),
      t = realTerrain(airports, space.frame),
      flat = icao === 'VVTS',
      w = realWater(t, [site]);
    if (flat) t.on = false; // bay quanh Tân Sơn Nhất
    const ap = JSON.parse(fs.readFileSync(new URL(`../public/data/${icao}/airport.json`, import.meta.url)));
    for (const r of site.runways)
      for (let s = 0; s <= r.length; s += 10)
        for (const o of [-30, 0, 30]) assert.equal(w.at(r.a.x + r.dir.x * s - r.dir.z * o, r.a.z + r.dir.z * s + r.dir.x * o), null, `${r.names[0]} ở ${s} m`);
    for (const k of ap.taxi) for (const p of k.pts) assert.equal(w.at(p[0], p[1]), null, 'đường lăn');
    for (const s of ap.stands) assert.equal(w.at(s.x, s.z), null, 'bến ' + s.ref);
    // giữa dòng sông rộng: mặt nước gần như ngang
    const { m } = w.near.get(icao);
    let n = 0,
      steep = 0;
    for (let x = -30000; x < 30000; x += 130)
      for (let z = -30000; z < 30000; z += 130) {
        if (![[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]].every(([a, b]) => m.at(x + a, z + b))) continue;
        const y = w.at(x, z).y;
        n++;
        if (Math.max(Math.abs((w.at(x + 50, z)?.y ?? y) - y), Math.abs((w.at(x, z + 50)?.y ?? y) - y)) > 0.5) steep++;
      }
    assert.ok(n > 1000);
    assert.ok(steep / n < 0.005, `${steep}/${n} chỗ dốc trên 1%`);
    const at = (lat, lon) => {
      const p = space.frame.toLocal(lat, lon),
        q = w.at(p.x, p.z);
      return q && { ...q, msl: q.y + space.frame.elev, ground: t.heightAt(p.x, p.z) - q.y };
    };
    for (const [name, lat, lon, msl] of [['Trị An', 11.15, 107.1, 61.5], ['Dầu Tiếng', 11.4, 106.35, 21.6], ['Thác Bà', 21.8, 104.95, 55.9]]) {
      const q = at(lat, lon);
      assert.equal(q?.kind, 'hồ', name);
      assert.ok(q.name.includes(name));
      if (!flat) assert.ok(Math.abs(q.msl - msl) < 0.2 && q.ground <= 0.01, `${name}: ${q.msl} m, đất ${q.ground}`);
      else assert.equal(q.y, 0);
    }
    const sea = at(16.2, 109.5);
    assert.equal(sea.kind, 'biển');
    assert.ok(Math.abs(sea.y - (flat ? 0 : -site.elev)) < 1e-9);
    assert.equal(at(12.67, 108.04), null, 'Buôn Ma Thuột');
    assert.equal(at(21.03, 105.85), null, 'phố Hà Nội');
  });

test('biển ở Đà Nẵng có thật, bán đảo Sơn Trà là đất', () => {
  const airports = list(),
    site = airports.get('VVDN'),
    space = new Space(airports, site),
    w = realWater(realTerrain(airports, space.frame), [site]),
    at = (la, lo) => {
      const p = space.frame.toLocal(la, lo);
      return w.at(p.x, p.z);
    };
  assert.equal(at(16.06, 108.29)?.kind, 'biển');
  assert.equal(at(16.13, 108.18)?.kind, 'biển');
  assert.equal(at(16.12, 108.28), null);
});

// ---------- Vật lý ----------
/** Cho máy bay chạm nước theo đúng các số đã cho, rồi để trôi. */
function ditch({ ias = 125, vs = 3.8, pitch = 9.5, bank = 0, gear = false, flaps = 3, dt = 1 / 120, T = 45, valves = false, kind = 'sông', shore = Infinity } = {}) {
  const wind = new Wind();
    wind.set(240, 8, 0);
    const ac = new Aircraft({ wind, paved: () => false, obstacle: () => 0, wet: 0, elev: 0, ground: () => 0, water: (x, z) => (-z < shore ? { y: 0, kind } : null) });
  ac.place({ x: 0, z: 0, agl: 6, hdg: 0, ias, flaps, gear, fuel: 4000 });
  ac.ditchValves = valves;
  ac.quat.setFromEuler(new Euler(pitch * DEG, 0, -bank * DEG, 'YXZ'));
  const v = ias * KT;
  ac.vel.set(0, -vs, -Math.sqrt(v * v - vs * vs));
  ac.pos.y = 0.15 + Math.max(...[[-1.1, -14], [-1.75, -7], [-1.75, 5], [-1.55, 9], [-1.05, 13]].map(([y, z]) => -y * Math.cos(pitch * DEG) + z * Math.sin(pitch * DEG)));
  const ev = [];
  let stop = null;
  for (let t = 0; t < T && !ac.crashed; t += dt) {
    ac.step(dt);
    ev.push(...ac.events.splice(0));
    if (stop === null && ac.d.gs < 5) stop = t;
    assert.ok(Number.isFinite(ac.pos.y));
  }
  return { ac, ev, stop, hit: ac.ditch.hit };
}

test('đáp nước đúng số liệu chuyến US Airways 1549: hư hại nhưng nổi', () => {
  const { ac, hit, stop, ev } = ditch();
  assert.equal(ac.crashed, false, ac.crashReason);
  assert.ok(hit.damage.length > 0);
  assert.ok(ac.afloat && Math.abs(ac.pos.y) < 1.5 && Math.abs(ac.d.phi) < 3 * DEG && Math.abs(ac.d.theta) < 6 * DEG);
  assert.ok(stop > 4 && stop < 30, `dừng sau ${stop} s`);
  assert.equal(ev.filter((e) => e.t === 'splash' && e.first).length, 1);
  assert.ok(ac.engines.every((e) => !e.running), 'nước vào làm tắt động cơ');
  assert.equal(ac.onGround, false);
});

test('đáp êm thì còn nguyên và điểm cao hơn', () => {
  const soft = ditch({ vs: 1.2, pitch: 10 });
  assert.equal(soft.ac.crashed, false);
  assert.deepEqual(soft.hit.damage, []);
  assert.ok(gradeDitch(soft.hit).score > 85 && gradeDitch(soft.hit).score > gradeDitch(ditch().hit).score + 15);
});

test('sai cách thì vỡ, đúng lý do', () => {
  for (const [c, why] of [
    [{ gear: true }, /Càng/],
    [{ pitch: 0, vs: 1.5 }, /Mũi/],
    [{ vs: 7.5 }, /quá mạnh/],
    [{ bank: 16, vs: 1.5 }, /Đầu cánh/],
  ]) {
    const { ac } = ditch(c);
    assert.ok(ac.crashed && ac.crashWet, JSON.stringify(c));
    assert.match(ac.crashReason, why);
  }
});

test('kết quả không đổi theo bước thời gian', () => {
  const [a, b, c] = [1 / 60, 1 / 120, 1 / 240].map((dt) => ditch({ dt }));
  for (const q of [a, c]) {
    assert.equal(q.ac.crashed, false);
    assert.deepEqual(q.hit.damage, b.hit.damage);
    assert.ok(Math.abs(q.stop - b.stop) < 1.5, `${q.stop} và ${b.stop}`);
    assert.ok(Math.abs(q.ac.pos.z - b.ac.pos.z) < Math.abs(b.ac.pos.z) * 0.06);
  }
});

test('ngập dần, không lật; DITCHING giúp nổi lâu hơn', () => {
  const a = ditch({ T: 300, dt: 1 / 60 }),
    b = ditch({ T: 300, dt: 1 / 60, valves: true });
  assert.ok(a.ac.pos.y < b.ac.pos.y && a.ac.ditch.flood > b.ac.ditch.flood * 2);
  assert.ok(a.ac.ditch.timeLeft(false) < b.ac.ditch.timeLeft(true));
  const c = ditch({ T: 800, dt: 1 / 60 });
  assert.ok(Math.abs(c.ac.d.phi) < 20 * DEG, `nghiêng ${c.ac.d.phi / DEG}`);
  assert.ok(c.ac.pos.y < -2, 'cuối cùng chìm');
});

/** Bay từ trên không xuống nước với cần lái giữ nguyên; trả về cú chạm và độ cao vọt lên lại. */
function glide({ valves = true, stick = 0, ias = 145, gamma = -2.5, agl = 90, bank = 0, lever = 0, athr = true, gear = false } = {}) {
  const wind = new Wind();
  wind.set(240, 8, 0);
  const ac = new Aircraft({ wind, paved: () => false, obstacle: () => 0, wet: 0, elev: 0, ground: () => 0, water: () => ({ y: 0, kind: 'sông' }) }),
    ap = new Autopilot();
  ac.ap = ap;
  ac.place({ x: 0, z: 0, agl, hdg: 0, ias, gamma: gamma * DEG, flaps: 3, gear, fuel: 3000, lever: 0.1 });
  if (bank) ac.quat.setFromEuler(new Euler(ac.d.theta, 0, -bank * DEG, 'YXZ'));
  if (athr) {
    ap.toggleAthr(ac);
    ap.setSpd(Math.round(ac.d.vapp + 10));
  } else ac.lever = lever;
  ac.ditchValves = valves;
  let low = Infinity,
    up = 0;
  for (let t = 0; t < 150 && !ac.crashed && !ac.afloat; t += 1 / 120) {
    ac.input.pitch = ac.d.raFt < 90 ? stick : 0;
    ac.step(1 / 120);
    low = Math.min(low, ac.d.ra);
    up = Math.max(up, ac.d.ra - low);
  }
  for (let t = 0; t < 30 && !ac.crashed && ac.afloat; t += 1 / 120) ac.step(1 / 120);
  return { ac, up, hit: ac.ditch.hit };
}

test('trợ lái đáp nước: buông tay, kéo hết hay đẩy hết cần đều nổi, không vọt lên lại', () => {
  for (const c of [{}, { stick: 0.8 }, { stick: 0.4 }, { stick: -0.8 }, { gamma: -5, agl: 150 }, { bank: 12 }, { athr: false }, { ias: 165 }]) {
    const { ac, up, hit } = glide(c),
      n = JSON.stringify(c);
    assert.ok(!ac.crashed && hit, `${n} ${ac.crashReason}`);
    assert.ok(up < 1, `${n} vọt lên ${up.toFixed(1)} m`);
    assert.ok(Math.abs(hit.bank) < 3 * DEG, n);
  }
  assert.deepEqual(glide().hit.damage, []);
});

test('trợ lái chỉ có khi bật DITCHING và thu càng; đẩy ga thì bay lên lại được', () => {
  const pull = { stick: 0.8 };
  assert.ok(glide({ ...pull, valves: false }).up > 3, 'không bật thì cần lái như cũ');
  const { ac } = glide({ stick: 0.5, athr: false, lever: 0.95 });
  assert.ok(!ac.afloat && ac.d.ra > 100, 'bay lại');
  ac.ditchValves = true;
  ac.lever = 0;
  ac.pos.y = 10;
  ac.computeDerived();
  assert.equal(ac.ditchAid, true);
  ac.gearDown = true;
  assert.equal(ac.ditchAid, false);
});

test('trôi vào bờ: nhanh thì vỡ, chậm thì mắc cạn', () => {
  assert.match(ditch({ shore: 150 }).ac.crashReason, /bờ/);
  const slow = ditch({ vs: 1.5, pitch: 10, shore: 480, T: 60 }).ac;
  assert.equal(slow.crashed, false, slow.crashReason);
});

test('lăn chậm khỏi bờ xuống nước thì nổi, không văng lên', () => {
  const wind = new Wind();
    wind.set(240, 8, 0);
    const ac = new Aircraft({ wind, paved: () => true, obstacle: () => 0, wet: 0, elev: 0, ground: () => 0, water: (x, z) => (z < -60 ? { y: 0, kind: 'sông' } : null) });
  ac.place({ x: 0, z: 0, hdg: 0 });
  ac.vel.set(0, 0, -9);
  ac.lever = 0;
  let top = 0;
  for (let t = 0; t < 60; t += 1 / 120) {
    ac.step(1 / 120);
    top = Math.max(top, ac.pos.y);
  }
  assert.ok(top < 5 && Math.abs(ac.vel.y) < 2, `cao nhất ${top}`);
});

test('trong đất liền: có mặt nước khai báo mà không ở gần thì vết bay không đổi', () => {
  const run = (water) => {
    const wind = new Wind();
    wind.set(240, 8, 0);
    const ac = new Aircraft({ wind, paved: () => true, obstacle: () => 0, wet: 0, elev: 10, ground: () => 0, ...(water && { water: () => null }) });
    ac.place({ x: 0, z: 0, agl: 30, hdg: 0, ias: 135, flaps: 4 });
    for (let t = 0; t < 20; t += 1 / 120) ac.step(1 / 120);
    return [...ac.pos.toArray(), ...ac.quat.toArray()];
  };
  assert.deepEqual(run(true), run(false));
});

test('bài Hạ cánh trên nước: chỗ đáp ở mọi sân là mặt nước thẳng, rộng, đường vào trống', () => {
  for (const icao of ['VVTS', 'VVDN', 'VVNB']) {
    const airports = list(),
      site = airports.get(icao),
      space = new Space(airports, site),
      t = realTerrain(airports, space.frame),
      w = realWater(t, [site]),
      { at, hdg } = site.rec.ditch,
      s = Math.sin(hdg * DEG),
      c = -Math.cos(hdg * DEG);
    if (icao === 'VVTS') t.on = false;
    assert.ok(missionsAt(site, null).some((m) => m.id === 'ditch' && m.desc.includes(site.rec.ditch.name)));
    for (let d = 0; d < 6000; d += 50)
      for (const o of [-100, -50, 0, 50, 100]) assert.ok(w.at(at[0] + s * d - c * o, at[1] + c * d + s * o), `${icao} cách ${d} m, lệch ${o} m`);
    const y = w.at(at[0], at[1]).y;
    for (let d = 0; d < 5200; d += 100) {
      const h = y + (330 * d) / 5200;
      assert.ok(h + 30 > t.heightAt(at[0] - s * d, at[1] - c * d), `${icao} đất cao ở ${d} m`);
    }
  }
});

test('bài Hạ cánh trên nước: buông tay ở mọi sân, gió nào cũng xuống giữa mặt nước', () => {
  for (const icao of ['VVTS', 'VVDN', 'VVNB'])
    for (const [dir, kt] of [[240, 8], [240, 20], [60, 15], [330, 12]]) {
      const airports = list(),
        site = airports.get(icao),
        space = new Space(airports, site),
        t = realTerrain(airports, space.frame),
        w = realWater(t, [site]),
        { at, hdg } = site.rec.ditch,
        s = Math.sin(hdg * DEG),
        c = -Math.cos(hdg * DEG),
        wind = new Wind();
      if (icao === 'VVTS') t.on = false;
      wind.set(dir, kt, 0);
      const ac = new Aircraft({ wind, paved: () => false, obstacle: () => 0, wet: 0, elev: space.frame.elev, ground: (x, z) => t.heightAt(x, z), water: (x, z) => w.at(x, z) }),
        ap = new Autopilot(),
        x = at[0] - s * 5200,
        z = at[1] - c * 5200;
      ac.ap = ap;
      ac.place({ x, z, agl: w.at(...at).y + 330 - t.heightAt(x, z), hdg: hdg + wind.crab(300, hdg * DEG, 145 * KT) / DEG, ias: 145, gamma: -2.5 * DEG, flaps: 3, gear: false, fuel: 3000, lever: 0.1 });
      ap.toggleAthr(ac);
      ac.ditchValves = true;
      for (let i = 0; i < 150 * 120 && !ac.crashed && !ac.ditch.hit && !ac.onGround; i++) ac.step(1 / 120);
      const h = ac.ditch.hit,
        n = `${icao} gió ${dir}/${kt}`;
      assert.ok(h && !ac.crashed, `${n}: ${ac.crashReason || 'không xuống nước'} ${Math.round(ac.pos.x)} ${Math.round(ac.pos.z)}`);
      const dx = h.x - at[0],
        dz = h.z - at[1];
      assert.ok(Math.abs(dx * -c + dz * s) < 90, `${n}: lệch ${Math.round(dx * -c + dz * s)} m, dọc ${Math.round(dx * s + dz * c)} m`);
      assert.ok(dx * s + dz * c < 5000, `${n}: còn đủ nước phía trước`);
    }
});

test('huấn luyện viên dẫn từ DITCHING tới khi nổi trên nước; chạm nước bất ngờ cũng có lời nhắc', () => {
  const co = new Coach(),
    d = { raFt: 900, ias: 140, vapp: 128, theta: 0.1, vs: -2 },
    ac = { d, ditchValves: false, gearDown: false, flapLever: 2, afloat: false, onGround: false },
    g = { ac, d, ap: { mode: {} } },
    now = () => co.update(0.1, g)?.n;
  co.start('ditch');
  assert.equal(now(), 'Đóng van dưới bụng');
  ac.ditchValves = true;
  assert.equal(now(), 'Cấu hình đáp nước');
  ac.flapLever = 3;
  assert.equal(now(), 'Hạ xuống mặt nước');
  d.raFt = 60;
  assert.equal(now(), 'Kéo bằng');
  ac.afloat = true;
  assert.equal(now(), 'Trên mặt nước');
  co.start('takeoff');
  assert.equal(now(), 'Trên mặt nước');
});

test('phim xem lại giữ trạng thái nổi và bọt nước', () => {
  const rec = new Recorder(20),
    ap = new Autopilot(),
    wind = new Wind();
  wind.set(240, 8, 0);
  const ac = new Aircraft({ wind, paved: () => false, obstacle: () => 0, wet: 0, elev: 0, ground: () => 0, water: () => ({ y: 0, kind: 'sông', name: '' }) });
  ac.place({ x: 0, z: 0, agl: 12, hdg: 0, ias: 130, gamma: -2 * DEG, flaps: 3, gear: false, fuel: 4000 });
  let first = null;
  for (let i = 0; i < 1200; i++) {
    ac.step(1 / 120);
    rec.tick(ac, ap, wind, 0);
    if (ac.afloat) first ??= rec.t;
  }
  assert.ok(first && ac.afloat);
  rec.apply(first + 1, ac, ap, wind);
  assert.ok(ac.afloat && ac.spray > 0.3);
  rec.apply(first - 0.3, ac, ap, wind);
  assert.equal(ac.afloat, false);
  assert.equal(ac.spray, 0);
});
