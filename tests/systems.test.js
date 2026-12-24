import test from 'node:test';
import assert from 'node:assert/strict';
import { Systems, APU_TIME } from '../src/sim/systems.js';
import { fuelPlan, MAX_FUEL, HOLD_FUEL } from '../src/sim/fuel.js';
import { radio, sayLevel } from '../src/game/atc.js';
import { rig } from './rig.js';

const cold = () => {
  const r = rig();
  assert.ok(r.ac.sys instanceof Systems);
  return { ...r, s: r.f.sys, go: (t) => r.run(t) };
};

test('máy bay nguội: không điện, động cơ đứng yên, không tự nổ', () => {
  const { ac, s, go } = cold();
  go(5);
  assert.ok(!s.ac && !s.dc && !s.air);
  assert.ok(ac.engines.every((e) => !e.running && e.n1 === 0 && e.thrust === 0));
});

test('APU cần điện và công tắc chính, có điện sau khi nổ', () => {
  const { s, f, go } = cold();
  assert.match(f.press('apustart'), /chưa có điện/);
  f.press('bat');
  go(0.1);
  assert.match(f.press('apustart'), /APU MASTER/);
  f.press('apu');
  f.press('apustart');
  go(APU_TIME - 3);
  assert.ok(!s.apuReady && !s.ac);
  go(4);
  assert.ok(s.apuReady && s.ac && !s.air, 'khí nén chỉ có khi mở APU BLEED');
  f.press('bleed');
  go(0.1);
  assert.ok(s.air);
  f.press('apu');
  go(APU_TIME + 1);
  assert.ok(s.apu === 0 && !s.air && !s.ac);
});

test('động cơ không nổ khi thiếu khí nén, bơm, IGN hoặc nhiên liệu', () => {
  const { ac, s, f, go } = cold();
  for (const k of ['bat', 'apu']) f.press(k);
  go(0.1);
  f.press('apustart');
  go(APU_TIME + 1);
  const tryStart = (want) => {
    assert.match(f.press('eng1'), want);
    go(40);
    assert.ok(!ac.engines[1].running, String(want));
    f.press('eng1');
  };
  tryStart(/ENG MODE/);
  f.press('ign');
  tryStart(/khí nén/);
  f.press('bleed');
  go(0.1);
  tryStart(/bơm/);
  f.press('pumps');
  const fuel = ac.fuel;
  ac.fuel = 0;
  tryStart(/nhiên liệu/);
  ac.fuel = fuel;
  f.press('apustart');
  go(APU_TIME + 25);
  assert.equal(f.press('eng1'), null);
  const t = [];
  for (let i = 0; i < 60 && !s.running(ac, 1); i++) t.push(go(1));
  assert.ok(s.running(ac, 1), 'đủ điều kiện thì phải nổ');
  assert.ok(t.length > 12 && t.length < 45, `nổ mất ${t.length} giây`);
  assert.ok(!ac.engines[0].running);
  // nổ động cơ còn lại bằng khí nén của động cơ đã nổ
  f.press('bleed');
  f.press('eng0');
  go(45);
  assert.ok(s.bothRunning(ac));
});

test('không tắt được động cơ khi đang bay', () => {
  const { ac, f } = cold();
  f.sys.sw.eng[0] = true;
  ac.onGround = false;
  assert.match(f.press('eng0'), /đang bay/);
  assert.ok(f.sys.sw.eng[0]);
});

test('kế hoạch nhiên liệu cộng đủ các phần và không vượt thùng', () => {
  for (const o of [{}, { dep: 'VVDN', arr: 'VVTS' }]) {
    const { fp, plan, from } = rig(o);
    assert.equal(fp.altn, from, 'sân dự bị là sân gần nhất khác sân đến');
    assert.ok(fp.min >= fp.taxi + fp.trip + fp.contingency + fp.altnFuel + HOLD_FUEL - 60);
    assert.ok(fp.block >= fp.min && fp.block <= MAX_FUEL);
    assert.ok(fp.dist > Math.hypot(plan.to.off.x - plan.from.off.x, plan.to.off.z - plan.from.off.z) * 0.95);
    const one = fuelPlan(plan, [plan.to]);
    assert.equal(one.altn, null);
    assert.equal(one.altnFuel, 0);
  }
});

test('câu liên lạc: đủ các loại, đọc được, không nêu tần số', () => {
  const { f } = rig({ depRw: '07L' });
  const c = { ...f.ctx(), taxi: ['V', 'S8'], short: '07R/25L', cross: '07R/25L', stand: '12' };
  for (const id of ['ifr', 'push', 'taxi', 'cross', 'takeoff', 'departure', 'cruise', 'descent', 'approach', 'landing', 'taxi-in']) {
    const m = radio(id, c);
    for (const k of ['ask', 'reply', 'back']) {
      assert.ok(m[k].en && m[k].vi, id + k);
      assert.ok(!/undefined|NaN|null/.test(m[k].en + m[k].vi), m[k].en + m[k].vi);
      assert.ok(!/\d|[^\x00-\x7f]/.test(m[k].en), 'câu tiếng Anh phải đọc được bằng chữ: ' + m[k].en);
    }
    assert.ok(!/\d{3}[.,]\d/.test(m.reply.vi.replace(/[\d.]+ ft/g, '')), 'tần số: ' + m.reply.vi);
  }
  assert.equal(sayLevel(33000).vi, 'mực bay 330');
  assert.equal(sayLevel(2500).en, 'two thousand fife hundred feet'.replace('fife', sayLevel(5000).en.split(' ')[0]));
  assert.throws(() => radio('khong-co', c));
});
