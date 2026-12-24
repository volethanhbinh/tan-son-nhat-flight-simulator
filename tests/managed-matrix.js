// Bay theo lộ trình với gió mạnh và nhiều khối lượng: tốc độ, độ cao, chuỗi mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ilsPoint } from '../src/sim/autopilot.js';
import { fma } from '../src/sim/fma.js';
import { rig, pick, configure, DIRS, NM, FT, DEG } from './matrix.js';

export function managed(from, to, every, skip) {
  const cases = DIRS.flatMap((dir, i) => [50, 65, 76].map((tons, k) => ({ at: from, plan: { to }, wind: [dir, 35, 0.05], tons, n: i * 10 + k })));
  for (const c of pick(cases.slice(process.env.FULL ? 0 : skip), every))
    test(`lộ trình ${from}-${to}, gió ${c.wind[0]}/35, ${c.tons} tấn`, () => {
      const r = rig(c),
        { ac, ap, plan } = r,
        d = ac.d,
        q = plan.points[0],
        modes = [];
      r.place({ x: 0, z: 0, agl: 6000 * FT, hdg: (Math.atan2(q.x, -q.z) / DEG + 360) % 360, ias: 250, gear: false, lever: 0.8 });
      ap.setPlan(plan);
      ap.toggleAp(ac);
      ap.toggleAthr(ac);
      const see = () => {
        const f = fma(ac, ap),
          m = f.both || f.vert.t;
        if (!m.startsWith('ALT') || m === 'ALT CRZ') if (modes.at(-1) !== m) modes.push(m);
      };
      let join = null,
        low = 0;
      r.until(() => r.td, 6000, 'hạ cánh', () => {
        see();
        configure(r);
        if (d.alt < 9700) low = Math.max(low, d.ias);
        assert.ok(d.ias < 350 && d.mach < 0.82, `${d.ias} kt, M${d.mach}`);
        assert.ok(!ac.alphaFloor, 'alpha floor');
        const p = ilsPoint(plan.arr);
        if (join === null && plan.arriving && Math.hypot(p.x - ac.pos.x, p.z - ac.pos.z) < 1500) join = d.alt - plan.join;
      });
      if (process.env.LOG) console.log(c.wind[0], c.tons, 'low', low.toFixed(0), 'join', join, modes.join(' '), r.td);
      assert.ok(low < 260, `dưới 9.700 ft bay ${low.toFixed(0)} kt`);
      assert.ok(join === null || Math.abs(join) < 300, 'lệch độ cao ở điểm đón ' + join);
      assert.deepEqual(modes, ['CLB', 'ALT CRZ', 'DES', 'G/S', 'FLARE']);
      assert.ok(r.td.along > 100 && r.td.along < 1000 && Math.abs(r.td.cross) < 9, JSON.stringify(r.td));
    });
}
