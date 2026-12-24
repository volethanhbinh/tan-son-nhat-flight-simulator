import test from 'node:test';
import assert from 'node:assert/strict';
import records from '../src/data/airports.json' with { type: 'json' };
import { netOf } from './nets.js';
import { wrapPi, DEG } from '../src/sim/units.js';

/** Mọi điểm nằm trên mặt cứng, không có khúc gãy mà máy bay không quẹo nổi. */
function check(t, r, tag) {
  for (let s = 0; s <= r.length; s += 5) {
    const [x, z] = r.at(s);
    assert.ok(t.paved(x, z, 2), `${tag}: rời mặt bê tông ở ${s} m (${x.toFixed(0)}, ${z.toFixed(0)})`);
  }
  for (let s = 0; s < r.length - 30; s += 5) {
    const k = Math.abs(wrapPi(r.heading(s + 12) - r.heading(s))) / DEG;
    assert.ok(k < 75, `${tag}: gãy ${k.toFixed(0)} độ ở ${s} m trên ${r.length.toFixed(0)}`);
  }
}

for (const rec of records) {
  const { a, stand: home, net: t } = netOf(rec);
  for (const end of a.ends) {
    test(`${rec.icao}: đẩy lùi rồi lăn từ bến nhà ra ${end.name}`, () => {
      const p = t.pushback(home, end);
      assert.ok(p, 'không tìm được đường');
      const { push, route } = p;
      if (process.env.LOG) console.log(end.name, 'đẩy', push.length.toFixed(0), 'lăn', route.length.toFixed(0), route.names().join(' '), JSON.stringify(route.holds.map((h) => [h.rw.names.join('/'), Math.round(h.s), Math.round(h.sIn), Math.round(h.sOut), h.real, h.final])));
      assert.ok(push.length > 60 && push.length < 260, 'đẩy ' + push.length);
      for (const q of push.pts) assert.ok(t.paved(q[0], q[1]), 'đẩy ra ngoài sân đỗ');
      check(t, route, end.name);
      assert.ok(route.length < 4500, 'lăn quá xa ' + route.length);
      assert.ok(Math.abs(wrapPi(route.heading(route.length) - end.course)) < 2 * DEG, 'phải thẳng hàng với băng');
      const [x, z] = route.at(route.length),
        al = (x - end.start.x) * end.dir.x + (z - end.start.z) * end.dir.z;
      assert.ok(al > 0 && al < 260, 'vào băng ở ' + al);
      const last = route.holds.at(-1);
      assert.ok(last?.final && last.rw.names.includes(end.name), 'thiếu điểm chờ trước băng cất cánh');
      for (const h of route.holds) assert.ok(h.s < h.sIn, 'điểm chờ phải ở trước băng');
      assert.ok(route.names().length, 'phải có tên đường lăn để ATC đọc');
    });
    test(`${rec.icao}: hạ cánh ${end.name} rồi lăn về bến nhà`, () => {
      for (const along of [900, 1400, 1900]) {
        const x = end.thr.x + end.dir.x * along,
          z = end.thr.z + end.dir.z * along,
          r = t.toStand(x, z, end.course, home, 150);
        assert.ok(r, `không có đường từ ${along} m`);
        if (process.env.LOG) console.log(end.name, along, 'về', r.length.toFixed(0), r.names().join(' '), JSON.stringify(r.holds.map((h) => [h.rw.names.join('/'), Math.round(h.s), Math.round(h.sIn), Math.round(h.sOut), h.real])));
        check(t, r, end.name + ' về bến');
        assert.ok(r.length < 6000, 'về quá xa ' + r.length);
        const [ex, ez] = r.at(r.length),
          stop = t.stopPoint(home);
        assert.ok(Math.hypot(ex - stop.x, ez - stop.z) < 0.5);
        assert.ok(Math.abs(wrapPi(r.heading(r.length) - home.hdg)) < 4 * DEG, 'phải vào bến đúng hướng');
      }
    });
  }
}
