import { canvas, canvasTex } from '../gfx/textures.js';
import { rng } from '../gfx/noise.js';

// style 'lotus': thân xanh, sen vàng. style 'sweep': thân trắng, dải màu quét lên đuôi.
export const LIVERIES = {
  main: {
    style: 'lotus',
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
    gloss = L.style === 'lotus' ? 56 : 74;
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
        h = 0.36 * pv;
      for (const [ctx, f1, f2] of [
        [g, L.style === 'lotus' ? '#c3ccd2' : '#aab0b6', '#1b2329'],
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
    const door = (s0, s1, y0, y1, win, rad = 0.12, strong = true) => {
      const a = Y(side, s0, y0),
        b = Y(side, s0, y1);
      g.globalAlpha = strong ? 0.92 : 0.35;
      g.strokeStyle = L.line;
      g.lineWidth = (L.style === 'lotus' && strong ? 0.05 : 0.028) * px;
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
    door(30.4, 31.15, -0.5, 1.28, true);
    for (const s of [14.75, 15.6]) door(s, s + 0.52, -0.1, 0.86, false);
    if (side > 0) {
      door(8.2, 10.05, -1.72, -0.55, false, 0.06, false);
      door(23.4, 25.2, -1.72, -0.55, false, 0.06, false);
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

/** Ảnh sơn đuôi nhìn ngang, khung FIN_VIEW. */
export function finTexture(L) {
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
  }
  return canvasTex(c, { aniso: 8 });
}

/** Sharklet: u = dây cung (0 mép trước), v = từ đầu cánh lên ngọn. */
export function sharkletTexture(L) {
  const S = 256,
    [c, g] = canvas(S);
  g.fillStyle = WING_GREY;
  g.fillRect(0, 0, S, S);
  if (L.style === 'lotus') {
    g.fillStyle = L.body;
    g.fillRect(S * 0.2, 0, S, S * 0.58);
    g.fillRect(0, 0, S, S * 0.05);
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
