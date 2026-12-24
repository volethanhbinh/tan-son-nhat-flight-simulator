import test from 'node:test';
import { flyFull } from './rig.js';

// Mỗi chuyến một tệp để node --test chạy song song.
test('bay trọn từ bến tới bến chỉ theo lời nhắc: DAD 17R - SGN 07L', () => flyFull({ dep: 'VVDN', arr: 'VVTS', depRw: '17R', arrRw: '07L', wind: [90, 10, 0.1] }));
