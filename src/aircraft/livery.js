import { canvas, canvasTex } from '../gfx/textures.js';
import { rng } from '../gfx/noise.js';

// style 'hcmut': thân trắng ngọc, logo 3 khối BK TP.HCM, chữ vector HCMUT, sóng xanh 3 tầng.
// style 'lotus': thân xanh, sen vàng. style 'sweep': thân trắng, dải màu quét lên đuôi.
export const LIVERIES = {
  hcmut: {
    style: 'hcmut',
    label: 'HCMUT',
    name: 'HCMUT',
    body: '#f6f9fe',
    navy: '#082570',
    royal: '#0a38a2',
    logoDark: '#032b91',
    wordDark: '#030396',
    azure: '#0e7ed4',
    wordLight: '#007ad6',
    cyan: '#48c4ff',
    belly: '#082570',
    engine: '#0b379e',
    line: '#223552',
    lineLight: '#edf4fc',
    reg: 'VN-HCMUT23',
  },
  main: {
    style: 'lotus',
    label: 'Phương Nam',
    name: 'Phương Nam Air',
    body: '#0a5b78',
    gold: '#c89c54',
    belly: '#e6dfcf',
    engine: '#0a5b78',
    line: '#eef2f3',
    reg: 'VN-A320',
  },
  blue: {
    style: 'sweep',
    label: 'Biển Xanh',
    name: 'BIỂN XANH',
    sub: 'AIRWAYS',
    a: '#0d63a8',
    b: '#36b3d6',
    c: '#0a2c4d',
    body: '#f2f5f7',
    belly: '#b9c3cc',
    engine: '#0d63a8',
    line: '#28303a',
    reg: 'VN-A681',
  },
  green: {
    style: 'sweep',
    label: 'Đồng Bằng',
    name: 'ĐỒNG BẰNG',
    sub: 'AIRLINES',
    a: '#2c7d46',
    b: '#b7cf3c',
    c: '#173d29',
    body: '#f5f5f1',
    belly: '#cbd0c8',
    engine: '#f0f0ec',
    line: '#28303a',
    reg: 'VN-A572',
  },
  gold: {
    style: 'sweep',
    label: 'Sơn Ca',
    name: 'SƠN CA',
    sub: 'CARGO',
    a: '#7b1d3a',
    b: '#d9a441',
    c: '#3b0f20',
    body: '#f6f4ef',
    belly: '#c8c4bd',
    engine: '#7b1d3a',
    line: '#28303a',
    reg: 'VN-A333',
  },
};

export const FUS_LEN = 37.57;
const FONT = '"Be Vietnam Pro", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const WING_GREY = '#b4babf';

/** Đuôi đứng: mép trước và dây cung tại độ cao y (m so với trục thân). Dùng chung với mô hình 3D. */
export const FIN = { y0: 1.75, y1: 7.92, le0: 29.2, le1: 34.15, c0: 6.2, c1: 2.05 };
export const finAt = (y) => {
  const k = (y - FIN.y0) / (FIN.y1 - FIN.y0);
  return { le: FIN.le0 + (FIN.le1 - FIN.le0) * k, c: FIN.c0 + (FIN.c1 - FIN.c0) * k };
};
/** Khung nhìn ngang của ảnh sơn đuôi: trạm s và độ cao y (m). */
export const FIN_VIEW = { s0: 26.9, s1: 37.7, y0: 1.3, y1: 8.1 };

/** Kính buồng lái (một mạn): [trạm s (m), góc từ đỉnh thân (độ)]. Dùng cho cả ngoài lẫn trong. */
export const WINDOWS = [
  [
    [1.82, 1.9],
    [2.82, 2],
    [3.0, 18],
    [3.04, 34],
    [2.3, 48],
    [2.0, 27],
  ],
  [
    [2.37, 50],
    [3.08, 36.5],
    [3.74, 43],
    [3.6, 63],
    [2.84, 67],
  ],
  [
    [3.74, 62],
    [3.87, 46],
    [4.32, 52],
    [4.2, 62],
  ],
];

// ---------- Nhận diện HCMUT / Bách Khoa TP.HCM ----------

const HCMUT_WORD_ASPECT = 5.44;

/** Vẽ logo 3 khối lập phương isometric BK TP.HCM ở toạ độ cục bộ (tâm hộp bao tại cx, cy, chiều cao = height). */
function drawBkLogo(g, cx, cy, height, { dark = '#032b91', light = '#1488db', centerFill = '#ffffff' } = {}) {
  const R = height / 3.5;
  g.save();
  g.translate(cx, cy + 0.25 * R);

  // Lục giác trắng trung tâm
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 3;
    g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R, Math.sin(a) * R);
  }
  g.closePath();
  g.fillStyle = centerFill;
  g.fill();

  // 3 khối lập phương 2 mặt đối xứng 120°
  for (const a of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
    const ux = Math.cos(a),
      uy = Math.sin(a);
    const p0x = R * ux,
      p0y = R * uy;
    const pCcwX = R * Math.cos(a - Math.PI / 3),
      pCcwY = R * Math.sin(a - Math.PI / 3);
    const pCwX = R * Math.cos(a + Math.PI / 3),
      pCwY = R * Math.sin(a + Math.PI / 3);
    const pOutX = p0x + R * ux,
      pOutY = p0y + R * uy;
    const lw = Math.max(0.5, R * 0.012);

    g.beginPath();
    g.moveTo(p0x, p0y);
    g.lineTo(pCcwX, pCcwY);
    g.lineTo(pCcwX + R * ux, pCcwY + R * uy);
    g.lineTo(pOutX, pOutY);
    g.closePath();
    g.fillStyle = g.strokeStyle = dark;
    g.lineWidth = lw;
    g.fill();
    g.stroke();

    g.beginPath();
    g.moveTo(p0x, p0y);
    g.lineTo(pOutX, pOutY);
    g.lineTo(pCwX + R * ux, pCwY + R * uy);
    g.lineTo(pCwX, pCwY);
    g.closePath();
    g.fillStyle = g.strokeStyle = light;
    g.lineWidth = lw;
    g.fill();
    g.stroke();
  }

  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.save();
  g.fillStyle = dark;
  g.font = `800 ${R * 0.92}px "Arial Black", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  g.scale(0.96, 1);
  g.fillText('BK', 0, R * 0.11);
  g.restore();

  g.save();
  g.fillStyle = light;
  g.font = `800 ${R * 0.345}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  g.scale(0.92, 1);
  g.fillText('TP.HCM', 0, R * 0.51);
  g.restore();

  g.restore();
}

/** Vẽ bộ chữ vector HCMUT chuẩn mẫu nhận diện (vết cắt chéo liên kết giữa U và T). */
function drawHcmutWord(g, x, y, h, { dark = '#030396', light = '#007ad6' } = {}) {
  g.save();
  g.translate(x, y);
  g.scale(h, h);

  g.fillStyle = dark;
  // H
  g.beginPath();
  g.rect(0.0, 0.0, 0.31, 1.0);
  g.rect(0.81, 0.0, 0.31, 1.0);
  g.rect(0.28, 0.39, 0.56, 0.22);
  g.fill();

  // C
  g.beginPath();
  g.moveTo(2.24, 0.0);
  g.lineTo(1.55, 0.0);
  g.arcTo(1.21, 0.0, 1.21, 0.5, 0.34);
  g.lineTo(1.21, 0.66);
  g.arcTo(1.21, 1.0, 1.55, 1.0, 0.34);
  g.lineTo(2.24, 1.0);
  g.lineTo(2.24, 0.775);
  g.lineTo(1.64, 0.775);
  g.arcTo(1.515, 0.775, 1.515, 0.5, 0.125);
  g.lineTo(1.515, 0.35);
  g.arcTo(1.515, 0.225, 1.64, 0.225, 0.125);
  g.lineTo(2.24, 0.225);
  g.closePath();
  g.fill();

  // M
  g.beginPath();
  g.moveTo(2.34, 0.0);
  g.lineTo(2.67, 0.0);
  g.lineTo(2.91, 0.54);
  g.lineTo(3.15, 0.0);
  g.lineTo(3.48, 0.0);
  g.lineTo(3.48, 1.0);
  g.lineTo(3.21, 1.0);
  g.lineTo(3.21, 0.44);
  g.lineTo(3.01, 0.89);
  g.lineTo(2.81, 0.89);
  g.lineTo(2.61, 0.44);
  g.lineTo(2.61, 1.0);
  g.lineTo(2.34, 1.0);
  g.closePath();
  g.fill();

  g.fillStyle = light;
  // U (vát chéo trên-phải)
  g.beginPath();
  g.moveTo(3.57, 0.0);
  g.lineTo(3.88, 0.0);
  g.lineTo(3.88, 0.65);
  g.arcTo(3.88, 0.775, 4.005, 0.775, 0.125);
  g.lineTo(4.185, 0.775);
  g.arcTo(4.31, 0.775, 4.31, 0.65, 0.125);
  g.lineTo(4.31, 0.115);
  g.lineTo(4.62, 0.295);
  g.lineTo(4.62, 0.66);
  g.arcTo(4.62, 1.0, 4.28, 1.0, 0.34);
  g.lineTo(3.91, 1.0);
  g.arcTo(3.57, 1.0, 3.57, 0.66, 0.34);
  g.closePath();
  g.fill();

  // T (thanh ngang vát chéo song song với U)
  g.beginPath();
  g.moveTo(4.29, 0.0);
  g.lineTo(5.44, 0.0);
  g.lineTo(5.44, 0.225);
  g.lineTo(5.015, 0.225);
  g.lineTo(5.015, 1.0);
  g.lineTo(4.705, 1.0);
  g.lineTo(4.705, 0.24);
  g.closePath();
  g.fill();

  g.restore();
}

/** Ranh giới 3 tầng sóng xanh dùng chung cho thân sau và đuôi đứng skin HCMUT. */
function hcmutNavyY(s) {
  if (s <= 5.2) return -0.9 - 0.18 * ((5.2 - s) / 5.2) ** 2;
  if (s <= 23.2) return -0.9;
  return -0.9 + 5.35 * Math.pow((s - 23.2) / 13.6, 2.4);
}
function hcmutRoyalY(s) {
  if (s <= 1.6) return hcmutNavyY(s);
  if (s <= 22.0) return hcmutNavyY(s) + 0.13 * Math.pow(Math.min(1, (s - 1.6) / 6.0), 0.85);
  return -0.77 + 6.25 * Math.pow((s - 22.0) / 14.5, 2.3);
}
function hcmutAzureY(s) {
  if (s <= 1.2) return hcmutNavyY(s);
  if (s <= 20.6) return hcmutNavyY(s) + 0.25 * Math.pow(Math.min(1, (s - 1.2) / 5.5), 0.85);
  return -0.65 + 6.95 * Math.pow((s - 20.6) / 15.6, 2.2);
}

/** Họa tiết khối lập phương mờ phủ nhẹ lên vùng sóng xanh phía sau. */
function drawIsoFacets(g, P, sMin, sMax, yMin, yMax, cell, colA, colB) {
  const dx = cell * Math.sqrt(3),
    dy = cell * 1.5;
  for (let row = Math.floor(yMin / dy) - 1; row <= Math.ceil(yMax / dy) + 1; row++) {
    for (let col = Math.floor(sMin / dx) - 1; col <= Math.ceil(sMax / dx) + 1; col++) {
      const cx = col * dx + (row % 2 ? dx * 0.5 : 0),
        cy = row * dy;
      const hash = Math.abs(Math.sin(row * 12.9898 + col * 78.233) * 43758.5453) % 1;
      if (hash < 0.38) continue;
      const R = cell * 0.45,
        a = hash > 0.68 ? -Math.PI / 2 : Math.PI / 6;
      const pts = [
        [cx, cy],
        [cx + R * Math.cos(a), cy + R * Math.sin(a)],
        [cx + R * (Math.cos(a) + Math.cos(a + Math.PI / 3)), cy + R * (Math.sin(a) + Math.sin(a + Math.PI / 3))],
        [cx + R * Math.cos(a + Math.PI / 3), cy + R * Math.sin(a + Math.PI / 3)],
      ];
      g.beginPath();
      pts.forEach(([sx, sy], i) => g[i ? 'lineTo' : 'moveTo'](...P(sx, sy)));
      g.closePath();
      g.fillStyle = hash > 0.68 ? colA : colB;
      g.fill();
    }
  }
}

// ---------- Hoa sen ----------

/** Viền một cánh sen: gốc ở (0,0), th = hướng (rad, 0 = thẳng lên), uốn dần theo bend. Đơn vị tuỳ ý. */
function petal(th, len, wid, bend) {
  const N = 26,
    axis = [],
    R = [],
    L = [];
  let x = 0,
    y = 0;
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      a = th + bend * t;
    if (i) {
      x += (Math.sin(a) * len) / N;
      y += (Math.cos(a) * len) / N;
    }
    axis.push([x, y, a, wid * 1.62 * Math.pow(t, 0.62) * Math.pow(1 - t, 0.7)]);
  }
  for (const [px, py, a, w] of axis) {
    R.push([px + Math.cos(a) * w, py - Math.sin(a) * w]);
    L.push([px - Math.cos(a) * w, py + Math.sin(a) * w]);
  }
  return [...R, ...L.reverse()];
}
const D = Math.PI / 180;
/** Bông sen 9 cánh, cao khoảng 1 đơn vị, xếp từ sau ra trước. */
const LOTUS = [
  ...[-1, 1].map((s) => petal(s * 104 * D, 0.8, 0.12, -s * 34 * D)),
  ...[-1, 1].map((s) => petal(s * 74 * D, 0.95, 0.15, -s * 26 * D)),
  ...[-1, 1].map((s) => petal(s * 47 * D, 1.02, 0.17, -s * 20 * D)),
  ...[-1, 1].map((s) => petal(s * 22 * D, 1.06, 0.17, -s * 9 * D)),
  petal(0, 0.86, 0.2, 0),
];

/**
 * Vẽ bông sen qua phép chiếu P(x, y) -> [px, py] của canvas.
 * scale: mét mỗi đơn vị, rot: nghiêng về sau (rad), gap: độ rộng khe giữa các cánh (px).
 */
function drawLotus(g, P, { x, y, scale, rot = 0, gold, gapColor, gap }) {
  const c = Math.cos(rot),
    s = Math.sin(rot);
  g.lineJoin = 'round';
  for (const p of LOTUS) {
    g.beginPath();
    p.forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](...P(x + (u * c + v * s) * scale, y + (v * c - u * s) * scale)));
    g.closePath();
    g.strokeStyle = gapColor;
    g.lineWidth = gap * 2;
    g.stroke();
    g.fillStyle = gold;
    g.fill();
  }
}
/** Bông sen lớn trên đuôi, tràn xuống thân; cùng toạ độ cho ảnh đuôi và ảnh thân để khớp nhau. */
const TAIL_LOTUS = { x: 33.15, y: 1.12, scale: 4.75, rot: 13 * D };

/** Ranh giới dải vàng và bụng kem tại trạm s. */
const goldTop = (s) => -0.86 - (s < 5 ? 0.2 * ((5 - s) / 5) ** 2 : 0);
const creamTop = (s) => goldTop(s) - 0.44 * Math.min(1, s / 7);

// ---------- Thân ----------

/**
 * Sơn thân máy bay. u = dọc thân (0 mũi), v = góc quanh thân (0 bụng -> 0.5 đỉnh theo mạn phải -> 1 bụng theo mạn trái).
 * prof(s) trả về { w, top, bot } để quy đổi độ cao thành góc.
 */
export function fuselageTexture(L, prof, W = 4096) {
  const H = W / 4,
    [c, g] = canvas(W, H),
    [rc, rg] = canvas(W / 2, H / 2),
    px = W / FUS_LEN, // px mỗi mét theo chiều dọc
    pv = H / (2 * Math.PI * 2.02), // px mỗi mét theo chu vi
    r = rng(3),
    gloss = L.style === 'lotus' ? 56 : L.style === 'hcmut' ? 66 : 74;
  rg.scale(0.5, 0.5);
  const X = (s) => s * px;
  // góc từ đỉnh (rad) tại trạm s, độ cao y (so với trục)
  const ang = (s, y) => {
    const p = prof(s),
      yc = (p.top + p.bot) / 2,
      h = (p.top - p.bot) / 2;
    return Math.acos(Math.max(-1, Math.min(1, (y - yc) / h)));
  };
  const Yr = (a) => (0.5 - a / (2 * Math.PI)) * H; // mạn phải: hàng ảnh tính từ v (flipY nên đảo)
  const V = (side, a) => (side > 0 ? H - Yr(a) : Yr(a)); // canvas y: v tăng thì lên trên
  const Y = (side, s, y) => V(side, ang(s, y));
  g.fillStyle = L.body;
  g.fillRect(0, 0, W, H);
  rg.fillStyle = `rgb(0,${gloss},0)`;
  rg.fillRect(0, 0, W, H); // G = độ nhám, B = kim loại

  const path = (ctx, side, pts) => {
    ctx.beginPath();
    pts.forEach(([s, a], i) => ctx[i ? 'lineTo' : 'moveTo'](X(s), V(side, a)));
    ctx.closePath();
  };
  const poly = (side, pts, fill) => {
    g.fillStyle = fill;
    path(g, side, pts);
    g.fill();
  };
  /** Tô từ đường y(s) xuống tận bụng. */
  const below = (side, y, s0, s1, fill) => {
    const p = [];
    for (let s = s0; s <= s1; s += 0.2) p.push([s, ang(s, y(s))]);
    poly(side, [...p, [s1, Math.PI], [s0, Math.PI]], fill);
  };

  for (const side of [1, -1]) {
    if (L.style === 'lotus') {
      below(side, goldTop, 0.2, 33, L.gold);
      below(side, creamTop, 0.2, 33, L.belly);
      drawLotus(g, (s, y) => [X(s), Y(side, s, y)], { ...TAIL_LOTUS, gold: L.gold, gapColor: L.body, gap: 0.06 * px });
      // tấm ốp sáng quanh gốc đuôi ngang
      poly(
        side,
        [
          [31.55, 0.78],
          [31.85, 1.16],
          [32.9, 1.3],
          [35.3, 1.22],
          [35.3, 0.86],
          [32.6, 0.56],
          [31.8, 0.55],
        ].map(([s, y]) => [s, ang(s, y)]),
        '#d5d9db',
      );
    } else if (L.style === 'hcmut') {
      below(side, (s) => hcmutAzureY(s) + (s > 1.8 ? 0.065 : 0), 1.4, FUS_LEN, L.cyan);
      below(side, hcmutAzureY, 1.2, FUS_LEN, L.azure);
      below(side, hcmutRoyalY, 0.8, FUS_LEN, L.royal);
      below(side, hcmutNavyY, 0.35, FUS_LEN, L.navy);

      g.save();
      const clipPts = [];
      for (let s = 22.0; s <= FUS_LEN; s += 0.2) clipPts.push([s, ang(s, hcmutAzureY(s))]);
      path(g, side, [...clipPts, [FUS_LEN, Math.PI], [22.0, Math.PI]]);
      g.clip();
      drawIsoFacets(
        g,
        (sx, sy) => [X(sx), Y(side, sx, sy)],
        22.5,
        FUS_LEN,
        -2.0,
        2.2,
        0.72,
        'rgba(100, 210, 255, 0.20)',
        'rgba(255, 255, 255, 0.11)',
      );
      g.restore();

      // chỉ trắng tách nhịp dọc dải xanh thân sau
      {
        const p = [],
          q = [];
        for (let s = 23.0; s <= FUS_LEN; s += 0.2) {
          const y0 = hcmutNavyY(s);
          p.push([s, ang(s, y0 + 0.055)]);
          q.push([s, ang(s, y0 - 0.005)]);
        }
        poly(side, [...p, ...q.reverse()], 'rgba(247, 250, 255, 0.72)');
      }

      // tấm ốp kim loại quanh khớp đuôi ngang
      poly(
        side,
        [
          [31.55, 0.78],
          [31.85, 1.16],
          [32.9, 1.3],
          [35.3, 1.22],
          [35.3, 0.86],
          [32.6, 0.56],
          [31.8, 0.55],
        ].map(([s, y]) => [s, ang(s, y)]),
        '#d2dbe4',
      );

      // vòng ghép mũi radar
      g.strokeStyle = 'rgba(11, 60, 168, 0.25)';
      g.lineWidth = Math.max(1.5, 0.025 * px);
      g.beginPath();
      g.moveTo(X(1.25), V(side, 0));
      g.lineTo(X(1.25), V(side, Math.PI));
      g.stroke();
    } else {
      below(side, (s) => (s < 27 ? -0.78 : -0.78 + (s - 27) * 0.16), 0.4, FUS_LEN, L.belly);
      const sweep = (s0, k, col, w) => {
        const p = [],
          q = [];
        for (let s = s0; s <= FUS_LEN + 0.2; s += 0.25) {
          const t = (s - s0) / (FUS_LEN - s0),
            y = -1.7 + Math.pow(t, k) * 4.9;
          p.push([s, ang(s, y)]);
          q.push([s, ang(s, y - w - t * 2.2)]);
        }
        poly(side, [...p, ...q.reverse()], col);
      };
      sweep(20.5, 1.55, L.b, 0.5);
      sweep(22, 1.7, L.a, 1.1);
      sweep(24.8, 1.9, L.c, 5);
      const pin = [];
      for (let s = 1; s < 25; s += 0.5) pin.push([s, ang(s, -0.72)]);
      poly(side, [...pin, ...pin.map(([s]) => [s, ang(s, -0.8)]).reverse()], L.a);
    }
  }
  // đường ghép tấm
  g.strokeStyle = L.style === 'lotus' ? 'rgba(6,34,52,.22)' : 'rgba(60,70,80,.16)';
  g.lineWidth = Math.max(1, W / 4096);
  for (const s of [1.25, 4.3, 6.4, 9.2, 12, 14.9, 18, 20.8, 23.6, 26.4, 29.2, 32, 34.4]) {
    g.beginPath();
    g.moveTo(X(s), 0);
    g.lineTo(X(s), H);
    g.stroke();
  }
  for (const a of [0.62, 1.9, 2.45])
    for (const side of [1, -1]) {
      g.beginPath();
      g.moveTo(X(4.5), V(side, a));
      g.lineTo(X(32), V(side, a));
      g.stroke();
    }
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(70,64,56,${r() * 0.05})`;
    g.fillRect(X(6 + r() * 28), V(r() < 0.5 ? 1 : -1, 1.7 + r() * 1.4), X(0.5 + r() * 2.4), 1 + r() * 3);
  }

  for (const side of [1, -1]) {
    // cửa sổ khách
    for (let s = 7.05; s < 30.1; s += 0.533) {
      if (s > 12.3 && s < 12.6) continue;
      const y = Y(side, s, 0.5),
        w = 0.24 * px,
        h = 0.36 * pv,
        onDark = L.style === 'hcmut' && hcmutAzureY(s) > 0.32;
      for (const [ctx, f1, f2] of [
        [g, L.style === 'lotus' || onDark ? '#c3ccd2' : '#aab0b6', '#1b2329'],
        [rg, `rgb(0,${gloss},0)`, 'rgb(0,24,0)'],
      ]) {
        ctx.fillStyle = f1;
        ctx.beginPath();
        ctx.roundRect(X(s) - w * 0.64, y - h * 0.62, w * 1.28, h * 1.24, w * 0.5);
        ctx.fill();
        ctx.fillStyle = f2;
        ctx.beginPath();
        ctx.roundRect(X(s) - w / 2, y - h / 2, w, h, w * 0.42);
        ctx.fill();
      }
      if (r() < 0.22) {
        g.fillStyle = 'rgba(215,212,204,.75)';
        g.beginPath();
        g.roundRect(X(s) - w / 2, side > 0 ? y - h / 2 : y, w, h * 0.5, w * 0.3);
        g.fill();
      }
    }
    // cửa ra vào, cửa thoát hiểm, cửa hàng
    const door = (s0, s1, y0, y1, win, rad = 0.12, strong = true, colOverride = null) => {
      const a = Y(side, s0, y0),
        b = Y(side, s0, y1);
      g.globalAlpha = strong ? 0.92 : 0.35;
      g.strokeStyle = colOverride || L.line;
      g.lineWidth = (L.style === 'lotus' && strong ? 0.05 : 0.03) * px;
      g.beginPath();
      g.roundRect(X(s0), Math.min(a, b), X(s1 - s0), Math.abs(a - b), rad * px);
      g.stroke();
      g.globalAlpha = 1;
      if (win) {
        const y = Y(side, (s0 + s1) / 2, 0.55);
        g.fillStyle = '#1b2329';
        g.beginPath();
        g.roundRect(X((s0 + s1) / 2) - 0.08 * px, y - 0.13 * pv, 0.16 * px, 0.26 * pv, 0.07 * px);
        g.fill();
      }
    };
    door(5.05, 5.92, -0.66, 1.22, true);
    door(30.4, 31.15, -0.5, 1.28, true, 0.12, true, L.style === 'hcmut' ? L.lineLight : null);
    for (const s of [14.75, 15.6]) door(s, s + 0.52, -0.1, 0.86, false);
    if (side > 0) {
      door(8.2, 10.05, -1.72, -0.55, false, 0.06, false, L.style === 'hcmut' ? '#8eaee0' : null);
      door(23.4, 25.2, -1.72, -0.55, false, 0.06, false, L.style === 'hcmut' ? '#8eaee0' : null);
    }
    // kính buồng lái
    g.lineJoin = 'round';
    for (const w of WINDOWS) {
      const pts = w.map(([s, a]) => [s, a * D]);
      path(g, side, pts);
      g.lineWidth = 0.1 * px;
      g.strokeStyle = '#39424a';
      g.stroke();
      g.fillStyle = '#0c1216';
      g.fill();
      path(rg, side, pts);
      rg.fillStyle = 'rgb(0,12,0)';
      rg.fill();
    }
    // chữ: cỡ tính bằng mét, đặt theo chiều đọc của người đứng ngoài nhìn vào
    const text = (t, s, y, size, weight, col) => {
      g.save();
      g.translate(X(s), Y(side, s, y));
      g.scale(side > 0 ? -1 : 1, (side > 0 ? 1 : -1) * (pv / px));
      g.font = `${weight} ${size * px}px ${FONT}`;
      g.fillStyle = col;
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillText(t, 0, 0);
      g.restore();
    };
    const wid = (t, size, weight) => {
      g.font = `${weight} ${size * px}px ${FONT}`;
      return g.measureText(t).width / px;
    };
    /** Đặt chuỗi bắt đầu tại trạm gần mũi s; tự tính điểm đầu cho mạn phải. */
    const place = (t, s, y, size, weight, col) => text(t, side < 0 ? s : s + wid(t, size, weight), y, size, weight, col);

    if (L.style === 'lotus') {
      const size = 1.04,
        w = wid(L.name, size, '600'),
        iconW = 1.75;
      const icon = { scale: 0.74, gold: L.gold, gapColor: L.body, gap: 0.016 * px };
      const P = (s, y) => [X(s), Y(side, s, y)];
      // mạn trái: sen rồi tới chữ về phía đuôi; mạn phải: sen ở phía đuôi, chữ chạy về mũi
      drawLotus(g, P, { ...icon, x: side < 0 ? 6.35 + iconW / 2 : 6.6 + w + 0.15 + iconW / 2, y: 1.04 });
      place(L.name, side < 0 ? 6.35 + iconW + 0.15 : 6.6, 1.06, size, '600', L.line);
      place(L.reg, 26.9, 0.98, 0.62, '700', L.line);
      place('AIRBUS A320', 26.9, -0.36, 0.36, '700', L.line);
    } else if (L.style === 'hcmut') {
      // Hệ toạ độ decal thực tế đọc xuôi từ trái sang phải trên cả hai mạn
      const inSide = (sOrigin, yOrigin, fn) => {
        g.save();
        g.translate(X(sOrigin), Y(side, sOrigin, yOrigin));
        g.scale(side > 0 ? -1 : 1, (side > 0 ? 1 : -1) * (pv / px));
        fn();
        g.restore();
      };
      const logoH = 1.2,
        wordH = 0.94,
        wordW = wordH * HCMUT_WORD_ASPECT,
        gap = 0.44,
        totalW = logoH + gap + wordW,
        sStart = 6.5;
      inSide(side < 0 ? sStart : sStart + totalW, 1.32, () => {
        drawBkLogo(g, logoH * 0.5 * px, 0, logoH * px, { dark: L.logoDark, light: L.azure, centerFill: '#ffffff' });
        g.fillStyle = L.azure;
        g.fillRect((logoH + gap * 0.44) * px, -wordH * 0.45 * px, 0.048 * px, wordH * 0.9 * px);
        drawHcmutWord(g, (logoH + gap) * px, -wordH * 0.5 * px, wordH * px, { dark: L.wordDark, light: L.wordLight });
      });

      // Quốc kỳ Việt Nam + Số đăng bạ VN-HCMUT23 trên thân sau (trước dải sóng xanh)
      const regSize = 0.43,
        regW = wid(L.reg, regSize, '700'),
        flagW = 0.58,
        regGap = 0.2,
        regSpan = flagW + regGap + regW,
        sReg = 23.0;
      inSide(side < 0 ? sReg : sReg + regSpan, 1.15, () => {
        flag(g, 0, -flagW * 0.34 * px, flagW * px);
      });
      place(L.reg, side < 0 ? sReg + flagW + regGap : sReg, 1.0, regSize, '700', L.navy);
      place('AIRBUS A320', 2.8, -0.44, 0.24, '700', L.logoDark);
    } else {
      const size = 1.2,
        w1 = wid(L.name, size, '800'),
        w2 = wid(L.sub, size, '400');
      if (side < 0) {
        place(L.name, 7, 0.95, size, '800', L.c);
        place(L.sub, 7 + w1 + 0.36, 0.95, size, '400', L.a);
      } else {
        place(L.sub, 7, 0.95, size, '400', L.a);
        place(L.name, 7 + w2 + 0.36, 0.95, size, '800', L.c);
      }
      place(L.reg, 28.2, 1.0, 0.5, '700', L.c);
      place('AIRBUS A320', 3.0, -0.48, 0.24, '600', '#3a4652');
    }
  }
  const map = canvasTex(c, { aniso: 16 }),
    rough = canvasTex(rc, { srgb: false, aniso: 8 });
  return { map, rough };
}

// ---------- Đuôi đứng ----------

/** Ảnh sơn đuôi nhìn ngang, khung FIN_VIEW. side: -1 mạn trái, +1 mạn phải (lật cục bộ logo có chữ). */
export function finTexture(L, side = -1) {
  const { s0, s1, y0, y1 } = FIN_VIEW,
    W = 2048,
    k = W / (s1 - s0),
    H = Math.round((y1 - y0) * k),
    [c, g] = canvas(W, H);
  const P = (s, y) => [(s - s0) * k, H - (y - y0) * k];
  if (L.style === 'lotus') {
    g.fillStyle = L.body;
    g.fillRect(0, 0, W, H);
    drawLotus(g, P, { ...TAIL_LOTUS, gold: L.gold, gapColor: L.body, gap: 0.06 * k });
    // mép trước để trần kim loại
    g.strokeStyle = '#dfe3e5';
    g.lineWidth = 0.26 * k;
    g.beginPath();
    g.moveTo(...P(finAt(3.1).le, 3.1));
    g.lineTo(...P(finAt(7.75).le, 7.75));
    g.stroke();
    flag(g, ...P(34.1, 7.38), 1.05 * k);
  } else if (L.style === 'hcmut') {
    g.fillStyle = L.body;
    g.fillRect(0, 0, W, H);

    const fillBelow = (yFn, fill) => {
      g.beginPath();
      g.moveTo(...P(s0, y0));
      for (let s = s0; s <= s1 + 0.05; s += 0.08) g.lineTo(...P(s, yFn(s)));
      g.lineTo(...P(s1, y0));
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };

    fillBelow((s) => hcmutAzureY(s) + 0.08, L.cyan);
    fillBelow(hcmutAzureY, L.azure);
    const grRoyal = g.createLinearGradient(...P(31.5, 7.8), ...P(36.2, 1.8));
    grRoyal.addColorStop(0, '#1049c4');
    grRoyal.addColorStop(0.55, L.royal);
    grRoyal.addColorStop(1, L.navy);
    fillBelow(hcmutRoyalY, grRoyal);
    const grNavy = g.createLinearGradient(...P(32.5, 6.8), ...P(36.4, 1.6));
    grNavy.addColorStop(0, L.royal);
    grNavy.addColorStop(1, L.navy);
    fillBelow(hcmutNavyY, grNavy);

    g.save();
    g.beginPath();
    g.moveTo(...P(s0, y0));
    for (let s = s0; s <= s1 + 0.05; s += 0.08) g.lineTo(...P(s, hcmutAzureY(s)));
    g.lineTo(...P(s1, y0));
    g.closePath();
    g.clip();
    drawIsoFacets(g, P, 27.5, 37.5, 1.2, 8.1, 0.78, 'rgba(100, 210, 255, 0.24)', 'rgba(255, 255, 255, 0.13)');
    g.restore();

    g.beginPath();
    for (let s = s0; s <= s1; s += 0.08) g[s === s0 ? 'moveTo' : 'lineTo'](...P(s, hcmutNavyY(s) + 0.025));
    g.strokeStyle = 'rgba(247, 250, 255, 0.72)';
    g.lineWidth = 0.055 * k;
    g.stroke();

    // Chỏm đỉnh đuôi Royal Blue + Sky Azure
    g.beginPath();
    g.moveTo(...P(finAt(7.28).le - 0.1, 7.28));
    g.lineTo(...P(finAt(7.95).le - 0.1, 7.95));
    g.lineTo(...P(36.8, 7.95));
    g.lineTo(...P(36.8, 7.28));
    g.closePath();
    g.fillStyle = L.royal;
    g.fill();

    g.beginPath();
    g.moveTo(...P(finAt(7.1).le - 0.1, 7.1));
    g.lineTo(...P(finAt(7.3).le - 0.1, 7.3));
    g.lineTo(...P(36.8, 7.3));
    g.lineTo(...P(36.8, 7.1));
    g.closePath();
    g.fillStyle = L.azure;
    g.fill();

    // Viền mảnh khí động học dọc mép trước + mép kim loại trần
    g.beginPath();
    g.moveTo(...P(finAt(2.55).le, 2.55));
    g.lineTo(...P(finAt(7.92).le, 7.92));
    g.lineTo(...P(finAt(7.92).le + 0.18, 7.92));
    g.lineTo(...P(finAt(3.15).le + 0.14, 3.15));
    g.closePath();
    g.fillStyle = L.royal;
    g.fill();

    g.strokeStyle = '#e4e9ef';
    g.lineWidth = 0.24 * k;
    g.beginPath();
    g.moveTo(...P(finAt(3.0).le, 3.0));
    g.lineTo(...P(finAt(7.82).le, 7.82));
    g.stroke();

    // Logo BK TP.HCM trung tâm đuôi đứng (lật cục bộ ở mạn phải để chữ luôn đọc xuôi)
    const [lx, ly] = P(33.24, 5.28);
    g.save();
    g.translate(lx, ly);
    if (side > 0) g.scale(-1, 1);
    drawBkLogo(g, 0, 0, 2.18 * k, { dark: L.logoDark, light: L.azure, centerFill: '#ffffff' });
    g.restore();

    // Đường bản lề bánh lái hướng
    g.strokeStyle = 'rgba(20, 36, 64, 0.18)';
    g.lineWidth = 0.025 * k;
    g.beginPath();
    g.moveTo(...P(finAt(1.9).le + finAt(1.9).c * 0.715, 1.9));
    g.lineTo(...P(finAt(7.85).le + finAt(7.85).c * 0.715, 7.85));
    g.stroke();
  } else {
    // thiết kế gốc theo dây cung, kéo từng hàng vào đúng hình đuôi
    const src = sunFin(L),
      S = src.width;
    g.fillStyle = L.c;
    g.fillRect(0, 0, W, H);
    for (let j = 0; j < H; j++) {
      const y = y0 + (H - j) / k,
        f = finAt(y),
        v = Math.max(0, Math.min(S - 1, (1 - (y - FIN.y0) / (FIN.y1 - FIN.y0)) * S));
      g.drawImage(src, 0, v, S, 1, (f.le - s0) * k, j, f.c * k + 3, 1.5);
    }
  }
  return canvasTex(c, { aniso: 8 });
}

/** Quốc kỳ Việt Nam, góc trên trái tại (x, y), rộng w px. */
function flag(g, x, y, w) {
  const h = (w * 2) / 3,
    cx = x + w / 2,
    cy = y + h / 2,
    R = h * 0.3;
  g.fillStyle = '#d1151c';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#ffd900';
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5,
      q = i % 2 ? R * 0.382 : R;
    g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, cy + Math.sin(a) * q);
  }
  g.fill();
}

/** Mặt trời mọc trên sóng, dùng cho các hãng đỗ ở sân. */
function sunFin(L) {
  const S = 1024,
    [c, g] = canvas(S);
  g.fillStyle = L.c;
  g.fillRect(0, 0, S, S);
  const gr = g.createLinearGradient(0, S, S, 0);
  gr.addColorStop(0, L.c);
  gr.addColorStop(0.45, L.a);
  gr.addColorStop(1, L.b);
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0, S);
  g.bezierCurveTo(S * 0.3, S * 0.75, S * 0.2, S * 0.3, S * 0.5, 0);
  g.lineTo(S, 0);
  g.lineTo(S, S * 0.62);
  g.bezierCurveTo(S * 0.7, S * 0.9, S * 0.4, S * 0.8, 0, S);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath();
  g.ellipse(S * 0.56, S * 0.42, S * 0.19, S * 0.118, 0, 0, 7);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = S * 0.022;
  g.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    const y = S * (0.62 + i * 0.055);
    g.moveTo(S * (0.36 + i * 0.03), y);
    g.bezierCurveTo(S * 0.48, y - S * 0.06, S * 0.6, y + S * 0.06, S * (0.8 - i * 0.04), y - S * 0.03);
    g.stroke();
  }
  return c;
}

// ---------- Các phần còn lại ----------

/** Vỏ động cơ. u = góc quanh vỏ (0.25 mạn phải, 0.75 mạn trái), v = dọc động cơ (0 trước, 1 sau). */
export const COWL_LEN = 3.36;
export function cowlTexture(L) {
  const W = 2048,
    k = W / (2 * Math.PI * 1.18),
    H = Math.round(COWL_LEN * k),
    [c, g] = canvas(W, H);
  g.fillStyle = L.engine;
  g.fillRect(0, 0, W, H);
  if (L.style === 'hcmut') {
    const gr = g.createLinearGradient(0, H, 0, 0);
    gr.addColorStop(0, '#0e42ba');
    gr.addColorStop(0.55, L.royal);
    gr.addColorStop(1, L.navy);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);

    // Vòng nhấn cổ hút khí: trắng + Azure + Ice Cyan
    g.fillStyle = L.azure;
    g.fillRect(0, H - 0.58 * k, W, 0.24 * k);
    g.fillStyle = L.cyan;
    g.fillRect(0, H - 0.65 * k, W, 0.07 * k);
    g.fillStyle = '#f6f9fe';
    g.fillRect(0, H - 0.34 * k, W, 0.065 * k);

    for (const [u, sideSign] of [
      [0.25, 1],
      [0.75, -1],
    ]) {
      const wordH = 0.35 * k,
        wordW = wordH * HCMUT_WORD_ASPECT;
      g.save();
      g.translate(u * W, H - 1.72 * k);
      if (sideSign < 0) g.transform(0, -1, 1, 0, 0, 0);
      else g.transform(0, 1, -1, 0, 0, 0);
      drawHcmutWord(g, -wordW * 0.5, -wordH * 0.5, wordH, { dark: '#ffffff', light: '#4cd2ff' });
      g.restore();
    }
  }
  g.strokeStyle = 'rgba(10,24,36,.3)';
  g.lineWidth = 2;
  for (const z of [1.0, 1.95, 2.95]) {
    g.beginPath();
    g.moveTo(0, H - z * k);
    g.lineTo(W, H - z * k);
    g.stroke();
  }
  if (L.style === 'lotus')
    for (const [u, up] of [
      [0.25, 1],
      [0.75, -1],
    ]) {
      // "lên" trên vỏ động cơ là chiều ngang của ảnh
      const P = (x, y) => [u * W + up * y * k, H - (1.5 + x) * k];
      drawLotus(g, P, { x: 0, y: -0.28, scale: 0.72, gold: L.gold, gapColor: L.engine, gap: 0.014 * k });
    }
  return canvasTex(c, { aniso: 8 });
}

/** Ốp bụng giữa thân: v tính theo độ cao so với trục, từ -3 m tới 0. */
export function bellyTexture(L) {
  const H = 512,
    [c, g] = canvas(8, H),
    row = (y) => (-y / 3) * H;
  g.fillStyle = L.belly;
  g.fillRect(0, 0, 8, H);
  if (L.style === 'lotus') {
    g.fillStyle = L.gold;
    g.fillRect(0, 0, 8, row(creamTop(17)));
    g.fillStyle = L.body;
    g.fillRect(0, 0, 8, row(goldTop(17)));
  } else if (L.style === 'hcmut') {
    g.fillStyle = L.royal;
    g.fillRect(0, 0, 8, row(hcmutNavyY(17)));
    g.fillStyle = L.azure;
    g.fillRect(0, 0, 8, row(hcmutRoyalY(17)));
    g.fillStyle = L.cyan;
    g.fillRect(0, 0, 8, row(hcmutAzureY(17)));
    g.fillStyle = L.body;
    g.fillRect(0, 0, 8, row(hcmutAzureY(17) + 0.065));
  }
  return canvasTex(c, { aniso: 8 });
}

/** Sharklet: u = dây cung (0 mép trước), v = từ đầu cánh lên ngọn. */
export function sharkletTexture(L) {
  const S = L.style === 'hcmut' ? 512 : 256,
    [c, g] = canvas(S);
  g.fillStyle = WING_GREY;
  g.fillRect(0, 0, S, S);
  if (L.style === 'lotus') {
    g.fillStyle = L.body;
    g.fillRect(S * 0.2, 0, S, S * 0.58);
    g.fillRect(0, 0, S, S * 0.05);
  } else if (L.style === 'hcmut') {
    const gr = g.createLinearGradient(0, S * 0.75, S, 0);
    gr.addColorStop(0, L.navy);
    gr.addColorStop(0.5, L.royal);
    gr.addColorStop(1, '#1049c4');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, S * 0.74);
    g.lineTo(S, S * 0.62);
    g.lineTo(S, 0);
    g.lineTo(0, 0);
    g.closePath();
    g.fill();

    g.fillStyle = L.body;
    g.beginPath();
    g.moveTo(0, S * 0.56);
    g.lineTo(S, S * 0.36);
    g.lineTo(S, S * 0.24);
    g.lineTo(0, S * 0.44);
    g.closePath();
    g.fill();

    g.fillStyle = L.azure;
    g.beginPath();
    g.moveTo(0, S * 0.48);
    g.lineTo(S, S * 0.28);
    g.lineTo(S, S * 0.14);
    g.lineTo(0, S * 0.34);
    g.closePath();
    g.fill();

    g.fillStyle = L.cyan;
    g.beginPath();
    g.moveTo(0, S * 0.34);
    g.lineTo(S, S * 0.14);
    g.lineTo(S, S * 0.09);
    g.lineTo(0, S * 0.29);
    g.closePath();
    g.fill();
  }
  return canvasTex(c, { aniso: 8 });
}

/** Cánh: tấm kim loại xám với đường ghép. */
export function wingTexture() {
  const S = 1024,
    [c, g] = canvas(S),
    r = rng(12);
  g.fillStyle = WING_GREY;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '40,45,50' : '230,235,240'},${r() * 0.05})`;
    g.fillRect(r() * S, r() * S, 40 + r() * 160, 20 + r() * 120);
  }
  g.strokeStyle = 'rgba(50,58,66,.28)';
  g.lineWidth = 1.4;
  for (let y = 0; y < S; y += 64) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(S, y);
    g.stroke();
  }
  for (const x of [0.16, 0.36, 0.56, 0.7]) {
    g.beginPath();
    g.moveTo(x * S, 0);
    g.lineTo(x * S, S);
    g.stroke();
  }
  g.fillStyle = 'rgba(60,60,58,.10)';
  for (let i = 0; i < 50; i++) g.fillRect(S * 0.3 + r() * S * 0.5, r() * S, 60 + r() * 220, 1.5);
  return canvasTex(c, { aniso: 8 });
}
