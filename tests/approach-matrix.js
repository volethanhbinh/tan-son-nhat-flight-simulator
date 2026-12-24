// Tiếp cận từ nhiều vị trí, hướng gió và khối lượng. Mỗi sân bay một tệp test để chạy song song.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, pick, configure, manage, handLand, DIRS, NM, FT, DEG } from './matrix.js';

export function approaches(at, rws, every) {
  const cases = DIRS.flatMap((dir, i) =>
    [...Array(8).keys()].flatMap((pos) =>
      [50, 64, 76].flatMap((tons, k) =>
        [false, true].map((rnp, j) => ({
          at,
          rw: rws[(i + pos + k) % rws.length],
          rnp,
          pos,
          tons,
          wind: [dir, [10, 20, 30][(i + pos + k) % 3], 0.1],
          n: i * 100 + pos * 10 + k * 2 + j,
        })),
      ),
    ),
  );
  for (const c of pick(cases, every))
    test(`${c.rnp ? 'RNP' : 'ILS'} ${at} ${c.rw} từ hướng ${c.pos * 45}°, gió ${c.wind[0]}/${c.wind[1]}, ${c.tons} tấn`, () => {
      const r = rig(c),
        { ac, ap } = r,
        d = ac.d,
        b = c.pos * 45 * DEG,
        dist = (10 + (c.pos % 3) * 4) * NM;
      ap.setRnp(c.rnp);
      r.place({ x: Math.sin(b) * dist, z: -Math.cos(b) * dist, agl: 3000 * FT, hdg: (c.pos * 45 + 180 + c.wind[0]) % 360, ias: 210, gear: false, lever: 0.4 });
      ap.toggleAp(ac);
      ap.toggleAthr(ac);
      ap.setAlt(ap.runway.airport.level(2500));
      ap.setNav({ ils: true, n: 'ILS' });
      const fly = () => {
        if (r.ev.includes('nav-ils') && ap.mode.lat === 'NAV' && !ap.mode.armLoc) ap.toggleApproach();
        configure(r);
        manage(r);
        assert.ok(!ac.alphaFloor, 'alpha floor');
      };
      if (c.rnp) {
        r.until(() => r.ev.includes('rnp-min'), 2400, 'tới độ cao tối thiểu', fly);
        const i = ap.ils;
        assert.ok(!ap.engaged && ap.athr);
        assert.ok(Math.abs(i.cross) < 30, 'lệch trục ' + i.cross);
        assert.ok(Math.abs(i.h - i.gsH) < 50 * FT, 'lệch độ cao ' + (i.h - i.gsH));
        assert.ok(Math.abs(i.h / FT - 400) < 5);
        r.until(() => r.td, 200, 'chạm đất', () => handLand(r));
        assert.ok(r.td.along > 50 && r.td.along < 1200 && Math.abs(r.td.cross) < 12 && r.td.vs > -600, JSON.stringify(r.td));
      } else {
        r.until(() => r.td, 2400, 'chạm đất', fly);
        assert.ok(r.td.along > 100 && r.td.along < 1000, 'chạm đất ở ' + r.td.along);
        assert.ok(Math.abs(r.td.cross) < 9, 'lệch tim ' + r.td.cross);
      }
    });
}
