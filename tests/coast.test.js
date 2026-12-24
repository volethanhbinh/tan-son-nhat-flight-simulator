import test from 'node:test';
import assert from 'node:assert/strict';
import { seaRings, stitch } from '../tools/coast.mjs';

const area = (p) => {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return Math.abs(s / 2);
};

test('bờ biển thẳng bắc-nam, đất phía tây: biển là nửa đông', () => {
  // đi về phía nam (z tăng) thì bên phải là phía tây; đất phía tây nên đường phải đi về phía bắc
  const [s] = seaRings([[[0, 30], [0, 0]], [[0, 0], [0, -30]]], 10);
  assert.equal(area(s.o), 200);
  assert.ok(s.o.every((p) => p[0] >= -1e-9));
});

test('đảo nằm trong biển thành lỗ, vịnh ăn vào đất được giữ', () => {
  const coast = [[0, 30], [0, 5], [-5, 5], [-5, -5], [0, -5], [0, -30]],
    island = [[4, 0], [5, 0], [5, -1], [4, -1], [4, 0]];
  const [s, ...rest] = seaRings([coast, island], 10);
  assert.equal(rest.length, 0);
  assert.equal(area(s.o), 250);
  assert.equal(s.h.length, 1);
});

test('hai bờ đối diện tạo thành một eo biển; nối đoạn không đảo chiều', () => {
  const west = [[-3, 30], [-3, -30]],
    east = [[3, -30], [3, 30]],
    r = seaRings([west, east], 10);
  assert.equal(r.length, 1);
  assert.equal(area(r[0].o), 120);
  assert.equal(stitch([[[0, 0], [1, 0]], [[2, 0], [1, 0]]]).length, 2);
});
