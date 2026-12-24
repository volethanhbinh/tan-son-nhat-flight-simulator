import test from 'node:test';
import assert from 'node:assert/strict';
import { flyFull } from './rig.js';
import { NM } from '../src/sim/units.js';

test('chuyến đầy đủ có bay chờ, một lần bay lại rồi hạ cánh RNP bằng tay', () => {
  let laps = 0,
    held = false,
    gone = false,
    waitGa = 0;
  const { rep, evs, f } = flyFull({ depRw: '25L', arrRw: '35R', wind: [330, 12, 0.08] }, ({ f, ap, ac, key }) => {
    // hạ độ cao được một lúc thì xin bay chờ 2 vòng
    if (!held && f.plan.down && ac.d.alt < 22000 && f.plan.left > 25 * NM) {
      held = true;
      key('Digit0');
      assert.ok(ap.hold);
    }
    if (ap.hold) laps = ap.hold.laps;
    if (ap.hold && laps >= 2) {
      key('Digit0');
      key('Digit9');
      assert.ok(!ap.hold && f.plan.on && ap.mode.rnp);
    }
    if (!gone && ap.mode.vert === 'GS' && ac.d.raFt < 600) {
      assert.ok(f.clr.landing, 'đã có phép hạ cánh trước khi bay lại');
      gone = true;
      key('Home');
      waitGa = f.t;
    }
    if (gone && f.t > waitGa + 1 && f.around) {
      assert.ok(!f.clr.landing, 'bay lại thì phép hạ cánh hết hiệu lực');
      assert.ok(!f.items().some((i) => f.done.has(i.key)), 'checklist Tiếp cận phải làm lại');
    }
  });
  assert.ok(held && gone);
  assert.equal(rep.arounds, 1);
  assert.equal(rep.holds, 1);
  assert.equal(laps, 2);
  const vi = evs.filter((e) => e.t === 'radio').map((e) => e.vi);
  for (const s of ['xin bay chờ', 'đang bay lại', 'được phép tiếp cận lại RNP']) assert.ok(vi.some((v) => v.includes(s)), 'thiếu câu: ' + s);
  assert.equal(vi.filter((v) => v.includes('được phép hạ cánh') && v.includes('gió')).length, 2);
  assert.ok(rep.left > 1000 && f.landedOnce);
});
