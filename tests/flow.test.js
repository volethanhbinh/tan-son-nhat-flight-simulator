import test from 'node:test';
import assert from 'node:assert/strict';
import { PHASES, FAULTS } from '../src/game/flow.js';
import { Pilot } from './pilot.js';
import { rig } from './rig.js';

const ids = (r) => r.f.faults.map((q) => q.id);
/** Phi công ảo bay tới khi vào pha ph, rồi buông tay. */
const until = (r, ph, more = () => true) => {
  const p = new Pilot(r.f, r.io);
  const mode = r.f.real;
  r.f.real = false; // cần lời nhắc để phi công ảo làm theo
  const t = r.run(6000, () => r.f.phase.id === ph && more(r.f), p);
  r.f.real = mode;
  assert.ok(t !== null, 'không tới được pha ' + ph + ', đang ở ' + r.f.phase.id + ': ' + r.f.guide()?.t);
  return p;
};
const hands = (o = {}) => ({ yaw: 0, pitch: 0, brake: 0, rev: 0, lever: 0, ...o });

test('bảng pha: đủ 11 pha, mã không trùng, mục nào cũng có lời chỉ dẫn', () => {
  assert.equal(PHASES.length, 11);
  const keys = PHASES.flatMap((p) => p.items.map((i) => i.key));
  assert.equal(new Set(keys).size, keys.length);
  for (const p of PHASES) for (const i of p.items) assert.ok(i.n && typeof i.ok === 'function' && typeof i.how === 'function', i.key);
});

test('Hướng dẫn nhắc đúng công tắc đang cần, Thực tế không nhắc từng bước', () => {
  const g = rig(),
    r = rig({ mode: 'real' });
  g.run(0.2);
  r.run(0.2);
  assert.equal(g.f.guide().hi, 'bat');
  assert.equal(r.f.guide().hi, undefined);
  assert.ok(!/kbd|<b>/.test(r.f.guide().t));
});

test('checklist chỉ xác nhận được khi đủ các mục trước nó', () => {
  const { f, run } = rig();
  assert.match(f.confirm(), /chưa đạt/);
  assert.equal(f.read.size, 0);
  run(0.1);
});

test('chưa có phép: Hướng dẫn không cho đẩy lùi, Thực tế cho nhưng ghi lỗi', () => {
  const g = rig(),
    r = rig({ mode: 'real' });
  assert.match(g.f.tug(), /Gọi ATC/);
  assert.ok(!g.f.pushing);
  r.f.tug();
  assert.ok(r.f.pushing);
  assert.deepEqual(ids(r), ['no-push']);
  assert.ok(!r.f.fatal);
});

test('gọi ATC khi chưa có điện hoặc chưa tới lúc thì được báo lý do', () => {
  const r = rig();
  assert.match(r.f.callAtc(), /điện/);
  r.f.press('bat');
  r.run(0.1);
  assert.equal(r.f.callAtc(), null);
  assert.equal(r.f.pend.id, 'ifr');
  r.run(12);
  assert.ok(r.f.clr.ifr);
});

test('Thực tế: không nhắc lại huấn lệnh thì ghi lỗi, nhắc lại bằng Q thì không', () => {
  for (const back of [false, true]) {
    const r = rig({ mode: 'real' });
    r.f.press('bat');
    r.run(0.1);
    r.f.callAtc();
    r.run(5);
    assert.equal(r.f.pend.stage, 'back');
    if (back) r.f.callAtc();
    r.run(30);
    assert.deepEqual(ids(r), back ? [] : ['readback']);
  }
});

test('Thực tế: lăn vào đường băng khi chưa được phép thì dừng chuyến và nêu lý do', () => {
  for (const mode of ['real', 'guide']) {
    const r = rig({ mode });
    until(r, 'taxi', (f) => f.atFinalHold() && !f.clr.takeoff && !f.pend);
    // lăn tiếp, bỏ qua vạch chờ và ATC
    r.f.callAtc = () => null;
    const p = new Pilot(r.f, { ...r.io, key: () => {}, sw: () => {} });
    r.f.nextHold = () => null;
    r.run(150, () => r.f.ended || ids(r).includes('incursion'), p);
    assert.ok(ids(r).includes('incursion'), mode);
    r.run(8, null, null);
    assert.equal(r.f.ended, mode === 'real');
    assert.equal(r.f.report().fail || null, mode === 'real' ? FAULTS.incursion.n : null);
  }
});

test('Thực tế: chạy đà cất cánh khi chưa được phép thì dừng chuyến', () => {
  const r = rig({ mode: 'real' });
  until(r, 'takeoff', (f) => f.linedUp());
  r.f.clr.takeoff = false;
  r.f.crossOk.add(r.f.nav.route.holds.at(-1)); // đã được vào băng, nhưng chưa được cất cánh
  r.io.set(hands({ lever: 1 }));
  r.run(40, () => r.f.ended);
  assert.ok(ids(r).includes('no-takeoff'));
  assert.equal(r.f.report().fail, FAULTS['no-takeoff'].n);
});

test('Thực tế: vượt vạch chờ chỉ là lỗi thường', () => {
  const r = rig({ mode: 'real' });
  until(r, 'taxi', (f) => f.atFinalHold() && !f.clr.takeoff && !f.pend);
  const h = r.f.nextHold(),
    p = new Pilot(r.f, { ...r.io, key: () => {}, sw: () => {} }),
    real = r.f.nextHold.bind(r.f);
  p.taxi = (n, o) => {
    r.f.nextHold = () => null;
    Pilot.prototype.taxi.call(p, n, o);
    r.f.nextHold = real;
  };
  r.run(120, () => r.f.nav.s > h.s + 16, p);
  assert.deepEqual(ids(r), ['hold-line']);
  assert.ok(!r.f.fatal);
});

test('lăn quá tốc độ, lăn không phép và rời mặt bê tông đều được ghi, một lỗi kéo dài chỉ tính một lần', () => {
  const r = rig({ mode: 'real' });
  until(r, 'push', (f) => f.pushed && f.sys.bothRunning(f.ac));
  r.ac.parkBrake = false;
  r.io.set(hands({ lever: 0.6 }));
  r.run(60, () => r.f.d.gs > 18);
  r.run(3);
  assert.ok(ids(r).includes('no-taxi') && ids(r).includes('taxi-speed'), ids(r).join());
  assert.equal(r.f.faults.find((q) => q.id === 'no-taxi').count, 1);
});

test('đi lạc khỏi vạch xanh thì tính lại đường', () => {
  const r = rig();
  until(r, 'taxi', (f) => f.nav.s > 60);
  const old = r.f.nav.route;
  // kẻ một vạch cách xa 80 m để giả lập đi lạc
  old.pts = old.pts.map(([x, z, n]) => [x + 80, z + 80, n]);
  r.io.set(hands({ brake: 1 }));
  r.run(8);
  assert.notEqual(r.f.nav.route, old);
  assert.ok(r.f.nav.off < 25, 'lệch ' + r.f.nav.off);
});

test('ATC không cho cắt ngang khi có máy bay đang hạ cánh, cho phép khi băng trống', () => {
  let busy = true;
  const r = rig({ depRw: '07L', busy: () => busy });
  until(r, 'taxi', (f) => f.waitCross);
  r.io.set(hands({ brake: 1 }));
  r.run(20);
  assert.equal(r.f.crossOk.size, 0);
  busy = false;
  r.run(2);
  assert.equal(r.f.crossOk.size, 1);
  assert.deepEqual(ids(r), []);
});

test('khởi hành thiếu nhiên liệu và nổ máy khi chưa bật đèn báo bị ghi lỗi', () => {
  const r = rig({ mode: 'real', fuel: 2500 });
  Object.assign(r.f.sys.sw, { bat: true, apu: true, bleed: true, pumps: true, ign: true });
  r.f.sys.apuStart = true;
  r.f.sys.apu = 100;
  r.f.press('eng1');
  r.run(40);
  r.f.tug();
  r.run(1);
  assert.deepEqual(ids(r).sort(), ['low-fuel', 'no-push', 'start-beacon']);
});

test('trên không: giảm độ cao không phép, quá 250 kt, hạ cánh không phép', () => {
  const r = rig({ mode: 'real' }),
    { f, ac } = r;
  f.high = true;
  ac.onGround = false;
  f.times.takeoff = 1;
  const d = f.d;
  Object.assign(d, { alt: 9000, ias: 290 });
  f.update(0.05);
  ac.onGround = true;
  f.update(0.05);
  for (const id of ['no-descent', 'speed-250', 'no-landing']) assert.ok(ids(r).includes(id), id);
  assert.ok(!f.fatal);
});

test('cất cánh sai cánh tà bị ghi lỗi', () => {
  const r = rig({ mode: 'real' });
  until(r, 'takeoff', (f) => f.linedUp());
  r.ac.flapLever = 0;
  r.io.set(hands({ lever: 1 }));
  r.run(40, () => r.f.d.gs > 45);
  assert.ok(ids(r).includes('to-config'));
});

test('bỏ sót mục thì vẫn sang pha sau và được liệt kê trong báo cáo', () => {
  const r = rig({ mode: 'real' });
  r.f.tug();
  r.run(1);
  assert.equal(r.f.phase.id, 'push');
  const m = r.f.report().missed;
  assert.ok(m.some((x) => x.startsWith('Huấn lệnh đường bay')) && m.some((x) => x.startsWith('Checklist trước khi nổ máy')));
});
