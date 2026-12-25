// Cảnh báo địa hình: từng loại, và ca hạ cánh Đà Nẵng 17L, 17R mà đường autopilot chui vào núi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Taws, clearance } from '../src/sim/taws.js';
import { terrainColour } from '../src/aircraft/displays.js';
import { Ground } from './dem.js';
import { rig, configure, DT, FT, NM, KT, FPM, DEG } from './matrix.js';

const flat = () => 0;
/** Máy bay giả, chỉ có các số mà bộ cảnh báo cần. Bay về hướng bắc. */
function dummy({ y = 1000, vs = 0, kt = 250, ground = flat, gear = 0, flap = 0, x = 0, z = 0, phi = 0 }) {
  const ac = {
    pos: { x, y, z },
    vel: { x: 0, y: vs, z: -kt * KT },
    env: { elev: 0 },
    onGround: false,
    airTime: 100,
    gearPos: gear,
    flapLever: flap,
    d: { phi, ias: kt, vs, raFt: 0 },
  };
  const w = new Taws();
  return {
    ac,
    w,
    /** Bay sec giây, trả về mọi loại cảnh báo đã thấy: { loại: giây đầu tiên }. */
    fly(sec, o = {}) {
      const seen = {};
      for (let t = 0; t < sec; t += 0.05) {
        ac.pos.z += ac.vel.z * 0.05;
        ac.pos.y += ac.vel.y * 0.05;
        ac.d.raFt = (ac.pos.y - ground(ac.pos.x, ac.pos.z)) / FT;
        const r = w.update(0.05, { ac, ground, ...o });
        for (const [k, v] of Object.entries({ amber: r.ahead?.level === 1, red: r.ahead?.level === 2, close: r.terrain, low: r.low, sink: r.sink })) if (v) seen[k] ??= t;
        this.last = r;
      }
      return seen;
    },
  };
}
/** Dãy núi cao h chắn ngang ở cách d mét về phía bắc, sườn dài 3 km. */
const ridge = (h, d) => (x, z) => h * Math.max(0, 1 - Math.abs(-z - d) / 3000);

test('bay bằng vào núi: báo vàng rồi báo đỏ, kèm độ cao nên chọn', () => {
  const f = dummy({ y: 900, ground: ridge(1200, 20000) }),
    s = f.fly(135);
  const hit = (20000 - 750) / (250 * KT); // sườn núi tới độ cao 900 m
  assert.ok(hit - s.amber > 50, 'vàng sớm ' + (hit - s.amber));
  assert.ok(hit - s.red > 25, 'đỏ sớm ' + (hit - s.red));
  assert.ok(s.amber < s.red);
  assert.equal(f.last.ahead.safe, 5000); // 1.200 m là 3.937 ft, thêm 1.000 ft, làm tròn lên
});
test('bay trên núi đủ cao, hoặc autopilot sẽ giữ bằng trước khi chạm: không báo', () => {
  assert.deepEqual(dummy({ y: 1500, ground: ridge(1200, 12000) }).fly(80), {});
  const ap = { engaged: true, mode: { vert: 'OP' }, sel: { alt: 5000 } };
  assert.deepEqual(dummy({ y: 1700, vs: -8, ground: ridge(1200, 12000) }).fly(20, { ap }), {});
  assert.ok(dummy({ y: 1700, vs: -8, ground: ridge(1200, 12000) }).fly(45).amber !== undefined, 'không có autopilot thì phải báo');
});
test('núi nằm bên cạnh thì chỉ báo khi lượn về phía nó', () => {
  const east = (x) => (x > 4000 ? 2000 : 0);
  assert.deepEqual(dummy({ y: 1000, ground: east }).fly(10), {});
  assert.ok(dummy({ y: 1000, ground: east, phi: 25 * DEG }).fly(10).amber !== undefined);
});
test('mặt đất dâng nhanh dưới bụng', () => {
  const s = dummy({ y: 550, kt: 260, ground: (x, z) => Math.max(0, -z - 2000) * 0.2 }).fly(25);
  assert.ok(s.close !== undefined);
});
test('quá thấp khi chưa thả càng; thả càng thì thôi', () => {
  const g = dummy({ y: 400, kt: 230 });
  g.fly(2);
  g.ac.pos.y = 150;
  assert.ok(g.fly(3).low !== undefined);
  const h = dummy({ y: 400, kt: 230, gear: 1 });
  h.fly(2);
  h.ac.pos.y = 150;
  assert.equal(h.fly(3).low, undefined);
});
test('chìm sau khi cất cánh', () => {
  const f = dummy({ y: 20, vs: 6, kt: 160, flap: 1 });
  assert.equal(f.fly(15).sink, undefined);
  f.ac.vel.y = f.ac.d.vs = -4;
  assert.ok(f.fly(8).sink !== undefined);
});
test('khoảng hở cần có giảm dần khi về gần đường băng, bằng 0 ở ngưỡng', () => {
  const { from: ap } = rig({ at: 'VVDN' }),
    e = ap.end('35R'),
    at = (nm, side = 0) => clearance(ap, e.thr.x - e.dir.x * nm * NM + e.right.x * side * NM, e.thr.z - e.dir.z * nm * NM + e.right.z * side * NM, true);
  assert.equal(at(0), 0);
  assert.ok(at(30) > at(10, 6) && at(10, 6) > at(2, 1));
  for (let nm = 1; nm < 12; nm++) assert.ok(at(nm) < nm * NM * Math.tan(3 * DEG) * 0.5, 'dốc 3 độ phải qua được ở ' + nm);
});
test('màu địa hình trên ND: đỏ trên đầu, vàng ngang tầm, xanh bên dưới, xa bên dưới thì trống', () => {
  assert.ok(terrainColour(2500)[0] > 200 && terrainColour(2500)[1] < 80);
  assert.ok(terrainColour(500)[0] > 200 && terrainColour(500)[1] > 120);
  assert.ok(terrainColour(-800)[1] > terrainColour(-800)[0]);
  assert.equal(terrainColour(-3000)[3], 0);
});

/** Bay lộ trình từ Tân Sơn Nhất tới Đà Nẵng. react: làm gì khi có cảnh báo. Trả về giờ báo đỏ và giờ rơi. */
function toDanang(arrRw, react) {
  const r = rig({ at: 'VVTS', plan: { to: 'VVDN', arrRw }, wind: [160, 12, 0.05], tons: 62 }),
    { ac, ap, plan } = r,
    q = plan.points[0],
    out = { amber: null, red: null, crash: null, r };
  r.place({ x: 0, z: 0, agl: 6000 * FT, hdg: (Math.atan2(q.x, -q.z) / DEG + 360) % 360, ias: 250, gear: false, lever: 0.8 });
  ap.setPlan(plan);
  ap.toggleAp(ac);
  ap.toggleAthr(ac);
  const g = (out.g = new Ground(r, { obey: false }));
  r.onShift = () => g.shift();
  try {
    for (let i = 0; !r.td && r.t < 6000; i++) {
      configure(r);
      if (i % 12 === 0) {
        const w = g.tick(DT * 12);
        if (w.ahead) out[w.ahead.level === 2 ? 'red' : 'amber'] ??= r.t;
        react?.(w, out);
        if (out.done) break;
      }
      r.step();
    }
  } catch (e) {
    if (!ac.crashed) throw e;
    out.crash = r.t;
  }
  return out;
}
for (const rw of ['17L', '17R']) {
  test(`SGN-DAD ${rw}: mặc kệ thì sượt qua núi, báo đỏ trước chỗ sát nhất ít nhất 20 giây`, () => {
    let low = Infinity,
      at = 0;
    const o = toDanang(rw, (w, { r, g }) => {
      if (g.gap < low) {
        low = g.gap;
        at = r.t;
      }
    });
    if (process.env.LOG) console.log(rw, o.amber, o.red, at, low / FT, o.g.log);
    assert.ok(!o.crash && low < 400 * FT, 'hở ' + low / FT);
    assert.ok(at - o.amber > 45 && at - o.red >= 20, `vàng ${(at - o.amber).toFixed(0)} s, đỏ ${(at - o.red).toFixed(0)} s`);
  });
  test(`SGN-DAD ${rw}: tới lúc báo đỏ mới kéo lên thì vẫn thoát`, () => {
    const o = toDanang(rw, (w, o) => {
      const { ac, ap } = o.r,
        d = ac.d;
      if (o.red === null) return;
      if (ap.engaged) {
        ap.toggleAp(ac);
        ap.athr = false;
      }
      if (o.r.t < o.red + 3) return; // phản ứng chậm 3 giây
      ac.lever = 1;
      ac.input.pitch = Math.max(-0.5, Math.min(0.8, (15 * DEG - d.theta) * 4 - d.q * 2));
      ac.input.roll = Math.max(-1, Math.min(1, -d.phi * 3));
      if (o.r.t > o.red + 100) o.done = true;
    });
    if (process.env.LOG) console.log(rw, 'thoát', o.g.gap, Math.round(o.r.ac.d.alt), o.g.log);
    assert.ok(!o.crash && o.done, 'vẫn đâm núi');
    assert.ok(o.g.gap > 1000 * FT, 'chỉ hở ' + o.g.gap / FT);
  });
}

test('Đà Nẵng: giữ 3.000 ft bay thẳng vào núi thì rơi, báo đỏ trước đó ít nhất 20 giây; nghe báo vàng thì qua được', () => {
  for (const obey of [false, true]) {
    const r = rig({ at: 'VVDN', wind: [0, 0, 0] }),
      { ac, ap } = r,
      g = new Ground(r, { obey });
    // đỉnh cao nhất trong 20 km quanh sân
    let top = { h: 0 };
    for (let x = -20000; x <= 20000; x += 100) for (let z = -20000; z <= 20000; z += 100) if (g.terrain.heightAt(x, z) > top.h) top = { h: g.terrain.heightAt(x, z), x, z };
    const D = Math.hypot(top.x, top.z),
      far = 20000,
      ux = top.x / D,
      uz = top.z / D;
    r.place({ x: top.x - ux * far, z: top.z - uz * far, agl: 3000 * FT, hdg: (Math.atan2(ux, -uz) / DEG + 360) % 360, ias: 250, gear: false, lever: 0.5 });
    ap.toggleAp(ac);
    ap.toggleAthr(ac);
    ap.setAlt(3000);
    ap.followPlan = () => {};
    let red = null,
      crash = null;
    try {
      for (let i = 0; r.t < 220; i++) {
        if (i % 12 === 0 && g.tick(DT * 12).ahead?.level === 2) red ??= r.t;
        r.step();
      }
    } catch (e) {
      if (!ac.crashed) throw e;
      crash = r.t;
    }
    if (process.env.LOG) console.log(obey, top, red, crash, ac.crashReason, g.log);
    if (obey) assert.ok(crash === null && red === null && ac.d.alt > 4000, 'chọn độ cao được nhắc thì phải qua');
    else {
      assert.match(ac.crashReason, /sườn núi/);
      assert.ok(crash - red >= 20, 'đỏ sớm ' + (crash - red));
    }
  }
});
