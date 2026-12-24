import test from 'node:test';
import assert from 'node:assert/strict';
import { Warp, warpBlock, NEAR } from '../src/game/warp.js';
import { FPM, DEG } from '../src/sim/units.js';

const state = (o = {}) => ({
  ac: { crashed: false, onGround: false, d: { alt: 33000, raFt: 32900, vs: 0, phi: 0, ...o.d }, ...o.ac },
  ap: { engaged: true, athr: true, mode: { lat: 'NAV', vert: 'ALT' }, ...o.ap },
  alerts: 0,
  stick: false,
  dist: NEAR * 3,
  ...o.g,
});

test('tua: bấm lần lượt x2, x4, x8, x16 rồi về x1', () => {
  const w = new Warp(),
    seen = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(w.cycle(state()), null);
    seen.push(w.rate);
  }
  assert.deepEqual(seen, [2, 4, 8, 16, 1]);
});

test('tua được khi bay ổn định; dưới 10.000 ft thì khi bằng hoặc hạ, không khi leo hay bay thấp', () => {
  assert.equal(warpBlock(state({ d: { alt: 15000, vs: 2500 * FPM } })), null);
  assert.equal(warpBlock(state({ d: { alt: 15000, vs: -2000 * FPM, phi: 25 * DEG } })), null);
  assert.equal(warpBlock(state({ d: { alt: 8000, raFt: 7900, vs: -1200 * FPM } })), null);
  assert.ok(warpBlock(state({ d: { alt: 8000, raFt: 7900, vs: -1200 * FPM }, g: { dist: NEAR - 1 } })));
  assert.ok(warpBlock(state({ d: { alt: 8000, raFt: 7900, vs: -5000 * FPM } })));
  assert.ok(warpBlock(state({ d: { alt: 8000, raFt: 7900, vs: 2000 * FPM } })));
  assert.equal(warpBlock(state({ d: { alt: 8000, raFt: 7900, vs: 20 * FPM } })), null);
  assert.ok(warpBlock(state({ d: { alt: 2500, raFt: 2450 } })));
});

test('tua tự về x1 với mọi điều kiện đã chốt và báo lý do', () => {
  for (const [name, o] of Object.entries({
    'cảnh báo': { g: { alerts: 1 } },
    'gần sân bay': { g: { dist: NEAR - 1 } },
    'chạm cần lái': { g: { stick: true } },
    'ngắt autopilot': { ap: { engaged: false } },
    'ngắt ga tự động': { ap: { athr: false } },
    'bắt ILS': { ap: { mode: { lat: 'LOC', vert: 'ALT' } } },
    'chạm đất': { ac: { onGround: true } },
    'tai nạn': { ac: { crashed: true } },
    'nghiêng quá': { d: { phi: 40 * DEG } },
  })) {
    const w = new Warp();
    w.rate = 16;
    assert.equal(w.check(state()), null);
    assert.equal(w.rate, 16);
    assert.ok(w.check(state(o)), name);
    assert.equal(w.rate, 1, name);
    assert.ok(w.cycle(state(o)), name + ': không cho tua lại');
    assert.equal(w.rate, 1);
  }
});
