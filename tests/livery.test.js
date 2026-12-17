import test from 'node:test';
import assert from 'node:assert/strict';
import { LIVERIES } from '../src/aircraft/livery.js';
import { buildAtc, spell } from '../src/game/atc.js';

test('chỉ giữ lại hai màu sơn HCMUT và Phương Nam', () => {
  assert.deepEqual(Object.keys(LIVERIES), ['hcmut', 'main']);
  assert.equal(LIVERIES.blue, undefined);
  assert.equal(LIVERIES.green, undefined);
  assert.equal(LIVERIES.gold, undefined);

  for (const liv of Object.values(LIVERIES)) {
    for (const key of ['label', 'name', 'reg', 'callsign', 'callsignSpeech']) {
      assert.equal(typeof liv[key], 'string');
      assert.ok(liv[key].trim().length > 0, `thiếu ${key}`);
    }
  }
});

test('buildAtc tạo đúng callsign tiếng Anh và phụ đề tiếng Việt theo màu sơn', () => {
  const cases = [
    [
      { livery: 'hcmut', mission: 'takeoff', runway: '25L', wdir: 240, wind: 8 },
      {
        en: 'H C M U T two three, wind two four zero degrees, eight knots, runway two five left, cleared for takeoff.',
        vi: 'HCMUT 23, gió 240 độ, 8 kt, đường băng 25L, được phép cất cánh.',
      },
    ],
    [
      { livery: 'hcmut', mission: 'taxi', runway: '07R', wdir: 90, wind: 10 },
      {
        en: 'H C M U T two three, pushback approved, runway zero seven right.',
        vi: 'HCMUT 23, được phép đẩy lùi, dùng đường băng 07R.',
      },
    ],
    [
      { livery: 'hcmut', mission: 'landing', runway: '25R', wdir: 254, wind: 12 },
      {
        en: 'H C M U T two three, wind two five zero degrees, one two knots, runway two five right, cleared to land.',
        vi: 'HCMUT 23, gió 250 độ, 12 kt, đường băng 25R, được phép hạ cánh.',
      },
    ],
    [
      { livery: 'hcmut', mission: 'storm', runway: '25L', wdir: 320, wind: 20 },
      {
        en: 'H C M U T two three, wind three two zero degrees, two zero knots, runway two five left, cleared to land.',
        vi: 'HCMUT 23, gió 320 độ, 20 kt, đường băng 25L, được phép hạ cánh.',
      },
    ],
    [
      { livery: 'hcmut', mission: 'free', runway: '25L', wdir: 240, wind: 8 },
      {
        en: 'H C M U T two three, radar contact, proceed as requested.',
        vi: 'HCMUT 23, đã thấy trên radar, bay theo yêu cầu.',
      },
    ],
    [
      { livery: 'main', mission: 'takeoff', runway: '25L', wdir: 240, wind: 8 },
      {
        en: 'Phuong Nam three two zero, wind two four zero degrees, eight knots, runway two five left, cleared for takeoff.',
        vi: 'Phương Nam 320, gió 240 độ, 8 kt, đường băng 25L, được phép cất cánh.',
      },
    ],
    [
      { livery: 'main', mission: 'taxi', runway: '07L', wdir: 80, wind: 5 },
      {
        en: 'Phuong Nam three two zero, pushback approved, runway zero seven left.',
        vi: 'Phương Nam 320, được phép đẩy lùi, dùng đường băng 07L.',
      },
    ],
    [
      { livery: 'main', mission: 'landing', runway: '25L', wdir: 240, wind: 8 },
      {
        en: 'Phuong Nam three two zero, wind two four zero degrees, eight knots, runway two five left, cleared to land.',
        vi: 'Phương Nam 320, gió 240 độ, 8 kt, đường băng 25L, được phép hạ cánh.',
      },
    ],
    [
      { livery: 'main', mission: 'free', runway: '25L', wdir: 240, wind: 8 },
      {
        en: 'Phuong Nam three two zero, radar contact, proceed as requested.',
        vi: 'Phương Nam 320, đã thấy trên radar, bay theo yêu cầu.',
      },
    ],
  ];

  for (const [input, expected] of cases) {
    assert.deepEqual(buildAtc(input), expected);
  }
});

test('buildAtc quay về HCMUT khi gặp màu sơn đã xóa hoặc không hợp lệ', () => {
  const expected = buildAtc({ livery: 'hcmut', mission: 'takeoff', runway: '25L', wdir: 240, wind: 8 });
  for (const bad of ['blue', 'green', 'gold', undefined, 'unknown']) {
    assert.deepEqual(buildAtc({ livery: bad, mission: 'takeoff', runway: '25L', wdir: 240, wind: 8 }), expected);
  }
  assert.equal(spell('25L'), 'two five left');
  assert.equal(spell('07R'), 'zero seven right');
  assert.equal(spell('090'), 'zero niner zero');
});
