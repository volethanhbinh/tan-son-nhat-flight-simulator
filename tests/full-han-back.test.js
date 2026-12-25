import test from 'node:test';
import { flyFull } from './rig.js';

// Mỗi chuyến một tệp để node --test chạy song song.
test('bay trọn từ bến tới bến chỉ theo lời nhắc: HAN-SGN', () => flyFull({ dep: 'VVNB', arr: 'VVTS' }));
