import { DEG } from './units.js';

// Thông số A320-200 (CFM56-5B4). Hệ trục thân: +X cánh phải, +Y lên, -Z mũi. Gốc tại trọng tâm.
export const A320 = {
  S: 122.6, // diện tích cánh m2
  c: 4.193, // dây cung trung bình
  b: 34.1, // sải cánh
  oew: 42600, // khối lượng rỗng khai thác kg
  mlw: 66000,
  mtow: 77000,
  Ipitch: 3.3e6,
  Iyaw: 4.3e6,
  Iroll: 1.35e6, // ở 64 tấn
  thrustMax: 120100, // N mỗi động cơ
  engine: { x: 5.75, y: -1.35, z: -2.2 },
  vmo: 350,
  mmo: 0.82,
  vle: 280,
};

// Khoảng cách từ mũi tới trọng tâm; dùng chung cho mô hình 3D và càng.
export const CG_FROM_NOSE = 16.85;
// Trục thân máy bay nằm cao hơn trọng tâm.
export const AXIS_Y = 0.45;

// Càng đáp: pos = điểm lốp chạm đất khi giảm xóc duỗi hết.
export const GEAR = [
  { id: 'nose', pos: [0, -3.5, -11.75], k: 3.2e5, c: 4.2e4, travel: 0.42, steer: true, brake: false },
  { id: 'left', pos: [-3.795, -3.62, 0.9], k: 1.15e6, c: 1.75e5, travel: 0.47, steer: false, brake: true },
  { id: 'right', pos: [3.795, -3.62, 0.9], k: 1.15e6, c: 1.75e5, travel: 0.47, steer: false, brake: true },
];

// Các điểm kết cấu không được chạm đất.
export const HARD_POINTS = [
  { id: 'tail', pos: [0, -1.15, 12.6], name: 'đuôi' },
  { id: 'wingL', pos: [-17.0, 0.35, 4.4], name: 'đầu cánh trái' },
  { id: 'wingR', pos: [17.0, 0.35, 4.4], name: 'đầu cánh phải' },
  { id: 'engL', pos: [-5.75, -2.55, -2.2], name: 'động cơ trái' },
  { id: 'engR', pos: [5.75, -2.55, -2.2], name: 'động cơ phải' },
  { id: 'nose', pos: [0, -1.1, -15], name: 'mũi' },
  { id: 'belly', pos: [0, -1.75, 0], name: 'bụng' },
];

// Cần cánh tà: 0, 1, 2, 3, FULL. CONF 1 trên mặt đất / tốc độ thấp = 1+F.
export const FLAP_CONF = [
  { name: '0', slat: 0, flap: 0, vfe: 350 },
  { name: '1', slat: 18, flap: 0, vfe: 230 },
  { name: '1+F', slat: 18, flap: 10, vfe: 215 },
  { name: '2', slat: 22, flap: 15, vfe: 200 },
  { name: '3', slat: 22, flap: 20, vfe: 185 },
  { name: 'FULL', slat: 27, flap: 35, vfe: 177 },
];

export const AERO = {
  CL0: 0.25,
  CLa: 5.55, // /rad
  dCLflap: [
    [0, 0],
    [10, 0.3],
    [15, 0.5],
    [20, 0.65],
    [35, 0.92],
  ],
  stallSlat: [
    [0, 11.8 * DEG],
    [18, 16.4 * DEG],
    [22, 16.6 * DEG],
    [27, 15.4 * DEG],
  ],
  CD0: 0.0195,
  k: 0.0425,
  dCDslat: [
    [0, 0],
    [18, 0.005],
    [27, 0.009],
  ],
  dCDflap: [
    [0, 0],
    [10, 0.009],
    [15, 0.018],
    [20, 0.028],
    [35, 0.06],
  ],
  CDgear: 0.018,
  Cm0: 0.02,
  Cma: -1.15,
  Cmq: -26,
  Cmde: 1.45,
  Cmih: 3.1,
  CYb: -0.8,
  CYdr: -0.2,
  Clb: -0.11,
  Clp: -0.46,
  Clr: 0.18,
  Clda: 0.17,
  Cnb: 0.15,
  Cnp: -0.03,
  Cnr: -0.24,
  Cndr: 0.105,
};
