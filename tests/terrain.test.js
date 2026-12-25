import test from 'node:test';
import assert from 'node:assert/strict';
import records from '../src/data/airports.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Space, GeoFrame } from '../src/world/geo.js';
import { packDem, unpackDem, sampleDem, Terrain, DEM_CELL } from '../src/world/terrain.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Wind } from '../src/sim/wind.js';
import { realTerrain } from './dem.js';
import { trace } from './sgn-trace.js';
import fs from 'node:fs';
import { FILE } from './sgn-trace.js';

const airports = new Airports(records),
  world = (icao, opt) => {
    const space = new Space(airports, airports.get(icao));
    return { space, site: airports.get(icao), t: realTerrain(airports, space.frame, opt) };
  },
  hilly = airports.list.filter((a) => fs.existsSync(new URL(`../public/data/${a.icao}/dem.binz`, import.meta.url)));

test('lưới độ cao: gói rồi mở ra y nguyên, nội suy đúng', () => {
  const w = 37,
    h = 23,
    d = Int16Array.from({ length: w * h }, (_, i) => ((i * 7919) % 31000) - 300);
  const g = unpackDem(packDem({ w, h, d }));
  assert.deepEqual([g.w, g.h], [w, h]);
  assert.deepEqual(g.d, d);
  const q = { w: 2, h: 2, d: Int16Array.of(0, 100, 200, 500) };
  assert.equal(sampleDem(q, 0, 0), 0);
  assert.ok(Math.abs(sampleDem(q, 0.5, 0.5) - 15) < 1e-9, 'trên đường chéo là trung bình hai góc');
  assert.ok(Math.abs(sampleDem(q, 0.998, 0.998) - 50) < 0.2);
});

test('đường băng, đường lăn, bến đỗ của mọi sân bay nằm đúng độ cao sân', () => {
  for (const a of airports.list) {
    const { t, site } = world(a.icao),
      ap = JSON.parse(fs.readFileSync(new URL(`../public/data/${a.icao}/airport.json`, import.meta.url)));
    const flat = (x, z, what) => assert.ok(Math.abs(t.heightAt(x, z)) <= 0.01, `${a.icao} ${what}: ${t.heightAt(x, z)}`);
    for (const r of site.runways)
      for (let s = -400; s <= r.length + 400; s += 25)
        for (const o of [-150, -30, 0, 30, 150]) flat(r.a.x + r.dir.x * s - r.dir.z * o, r.a.z + r.dir.z * s + r.dir.x * o, r.names[0]);
    for (const k of ap.taxi) for (const p of k.pts) flat(p[0], p[1], 'đường lăn');
    for (const s of ap.stands) flat(s.x, s.z, 'bến ' + s.ref);
  }
});

test('ra khỏi khu sân bay không có bậc gãy', () => {
  for (const a of hilly) {
    const { t, site } = world(a.icao);
    for (const e of site.ends) {
      let p = 0;
      for (let s = 0; s < 6000; s += 20) {
        const y = t.heightAt(e.start.x - e.dir.x * s, e.start.z - e.dir.z * s);
        assert.ok(Math.abs(y - p) < 4, `${a.icao} ${e.name} cách ${s} m: ${p} -> ${y}`);
        p = y;
      }
    }
  }
});

test('núi quanh Đà Nẵng: Sơn Trà và Bà Nà có độ cao gần đúng, biển ngang mực nước', () => {
  const { t, space } = world('VVDN'),
    at = (la, lo, r) => {
      const p = space.frame.toLocal(la, lo);
      let m = -99;
      for (let x = -r; x <= r; x += 100) for (let z = -r; z <= r; z += 100) m = Math.max(m, t.heightAt(p.x + x, p.z + z));
      return m + 10;
    };
  assert.ok(Math.abs(at(16.12, 108.27, 5000) - 690) < 60, 'Sơn Trà ' + at(16.12, 108.27, 5000));
  assert.ok(Math.abs(at(15.995, 107.99, 4000) - 1470) < 80, 'Bà Nà ' + at(15.995, 107.99, 4000));
  assert.ok(Math.abs(at(16.0, 108.5, 1000)) < 0.1, 'biển');
});

test('dời gốc: độ cao so với mặt đất không nhảy', () => {
  const { t, space } = world('VVDN'),
    p = { x: 0, y: 3000, z: 0 };
  let n = 0;
  // bay về hướng tây nam qua vùng núi, 150 km
  for (let i = 0; i < 1500; i++) {
    p.x -= 60;
    p.z += 80;
    const before = p.y - t.heightAt(p.x, p.z),
      s = space.follow(p);
    if (!s) continue;
    s.move(p);
    t.place(space.frame);
    assert.ok(Math.abs(p.y - t.heightAt(p.x, p.z) - before) < 1, `lệch ${p.y - t.heightAt(p.x, p.z) - before}`);
    n++;
  }
  assert.ok(n >= 2);
});

test('mép giữa lưới sân bay và lưới cả nước nối liền', () => {
  const { t } = world('VVDN');
  let p = t.heightAt(40000, 30000);
  for (let x = 40000; x < 56000; x += 50) {
    const y = t.heightAt(x, 30000);
    assert.ok(Math.abs(y - p) < 60);
    p = y;
  }
  // tắt địa hình thì phẳng tuyệt đối
  t.on = false;
  assert.equal(t.heightAt(-20000, 0), 0);
});

test('Tân Sơn Nhất: bật địa hình cả nước cũng không đổi vết bay', () => {
  const { t } = world('VVTS'),
    want = JSON.parse(fs.readFileSync(FILE)),
    got = trace((x, z) => t.heightAt(x, z));
  for (const k in want) want[k].forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(got[k][i][j] - v) < 1e-6, `${k} ${i} ${j}`)));
});

/** Dốc phẳng nghiêng về phía bắc, bắt đầu từ z = -500. */
const slope = (k) => (x, z) => Math.max(0, (-500 - z) * k);
const craft = (ground) => {
  const env = { wind: new Wind(), paved: () => false, obstacle: () => 0, ground, elev: 0, wet: 0 };
  env.wind.set(0, 0, 0);
  return new Aircraft(env);
};
test('bay ngang vào sườn núi là rơi, ở mọi tốc độ và mọi độ dốc núi', () => {
  for (const k of [0.15, 0.3, 0.7, 1.5])
    for (const ias of [140, 210, 300])
      for (const gear of [true, false]) {
        const ac = craft(slope(k));
        ac.place({ x: 0, z: 0, agl: 60, hdg: 0, ias, flaps: ias < 180 ? 3 : 0, gear, lever: 0.6 });
        for (let i = 0; i < 120 * 30 && !ac.crashed; i++) ac.step(1 / 120);
        assert.ok(ac.crashed, `dốc ${k}, ${ias} kt, càng ${gear}`);
        assert.match(ac.crashReason, /núi|mặt đất/);
        assert.ok(ac.pos.y > -5 && ac.pos.y - ac.env.ground(ac.pos.x, ac.pos.z) > -12, 'không chui xuyên qua núi');
      }
});
test('đỗ và lăn trên mặt đất hơi dốc thì không sao', () => {
  const ac = craft((x) => x * 0.02);
  ac.env.paved = () => true;
  ac.place({ x: 0, z: 0, hdg: 90, flaps: 1 });
  ac.lever = 0.3;
  for (let i = 0; i < 120 * 25; i++) ac.step(1 / 120);
  assert.ok(!ac.crashed, ac.crashReason);
  assert.ok(ac.onGround && ac.pos.x > 20);
});
