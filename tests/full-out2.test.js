import test from 'node:test';
import { flyFull } from './rig.js';

// Mỗi chuyến một tệp để node --test chạy song song.
test('bay trọn từ bến tới bến chỉ theo lời nhắc: SGN 07L - DAD 17R', () => flyFull({ depRw: '07L', arrRw: '17R', wind: [100, 12, 0.1] }));
