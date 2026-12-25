import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { trace, FILE } from './sgn-trace.js';

const want = JSON.parse(fs.readFileSync(FILE));

test('Tân Sơn Nhất: vết bay trùng với bản trước khi có địa hình', () => {
  const got = trace();
  assert.deepEqual(Object.keys(got), Object.keys(want));
  for (const [k, rows] of Object.entries(want)) {
    assert.equal(got[k].length, rows.length, k);
    rows.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(got[k][i][j] - v) < 1e-6, `${k} dòng ${i} cột ${j}: ${got[k][i][j]} khác ${v}`)));
  }
});
