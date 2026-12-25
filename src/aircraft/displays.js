import { fma, FmaWatch } from '../sim/fma.js';
import { holdShape } from '../sim/hold.js';
import { DEG, RAD, KT, FT, FPM, NM, clamp, wrap360, wrapPi } from '../sim/units.js';

// Vẽ các màn hình buồng lái A320 bằng canvas 2D, khung toạ độ 512 x 512.
const C = {
  green: '#1fe04a',
  cyan: '#22d9f0',
  amber: '#ff9d1c',
  red: '#ff3324',
  white: '#f2f4f5',
  mag: '#ff5ce0',
  yel: '#f6e21c',
  sky: '#1c84c6',
  gnd: '#8c5a24',
  grey: '#5d6468',
  tape: '#3d4347',
};
const F = (g, px, w = 600) => {
  g.font = `${w} ${px}px "B612 Mono", "Consolas", "DejaVu Sans Mono", "Menlo", monospace`;
};
const line = (g, ...p) => {
  g.beginPath();
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.stroke();
};
const text = (g, s, x, y, col, al = 'left', px) => {
  if (px) F(g, px);
  g.fillStyle = col;
  g.textAlign = al;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
};
const pad = (n, k) => String(Math.round(n)).padStart(k, '0');

/** Primary Flight Display. */
const watch = new FmaWatch();

export function drawPFD(g, ac, ap) {
  const d = ac.d,
    W = 512;
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, W, W);
  // ---------- Chân trời ----------
  const cx = 236,
    cy = 262,
    R = 112,
    k = 5.4; // px mỗi độ
  g.save();
  g.beginPath();
  g.moveTo(cx - R, cy - 92);
  g.bezierCurveTo(cx - 70, cy - 142, cx + 70, cy - 142, cx + R, cy - 92);
  g.lineTo(cx + R, cy + 92);
  g.bezierCurveTo(cx + 70, cy + 142, cx - 70, cy + 142, cx - R, cy + 92);
  g.closePath();
  g.clip();
  g.translate(cx, cy);
  g.rotate(-d.phi);
  const th = d.theta * RAD;
  g.translate(0, th * k);
  g.fillStyle = C.sky;
  g.fillRect(-300, -900, 600, 900);
  g.fillStyle = C.gnd;
  g.fillRect(-300, 0, 600, 900);
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, -300, 0, 300, 0);
  F(g, 15);
  for (let p = -80; p <= 80; p += 2.5) {
    if (!p || Math.abs(p - th) > 24) continue;
    const l = p % 10 === 0 ? 34 : p % 5 === 0 ? 17 : 8;
    line(g, -l, -p * k, l, -p * k);
    if (p % 10 === 0) {
      text(g, Math.abs(p), -50, -p * k, C.white, 'center');
      text(g, Math.abs(p), 50, -p * k, C.white, 'center');
    }
  }
  g.restore();
  // thang nghiêng
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  for (const a of [-45, -30, -20, -10, 0, 10, 20, 30, 45]) {
    g.save();
    g.rotate(a * DEG);
    line(g, 0, -131, 0, -131 - (a % 30 === 0 && a ? 14 : 8));
    g.restore();
  }
  g.fillStyle = C.yel;
  g.beginPath();
  g.moveTo(0, -130);
  g.lineTo(-7, -143);
  g.lineTo(7, -143);
  g.fill();
  g.rotate(-d.phi);
  g.strokeStyle = C.yel;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, -129);
  g.lineTo(-8, -115);
  g.lineTo(8, -115);
  g.closePath();
  g.stroke();
  const sl = clamp(d.beta * RAD * -3, -22, 22);
  g.strokeRect(-9 + sl, -111, 18, 5);
  g.restore();
  // Flight Director
  if (ap.fd && !ac.onGround) {
    const pe = clamp((ap.gammaCmd - d.gamma) * RAD * 9, -70, 70),
      re = clamp((ap.bankCmd - d.phi) * RAD * 2.6, -70, 70);
    g.strokeStyle = C.green;
    g.lineWidth = 4;
    line(g, cx - 52, cy - pe, cx + 52, cy - pe);
    line(g, cx + re, cy - 52, cx + re, cy + 52);
  }
  // ký hiệu máy bay
  g.lineWidth = 2;
  g.strokeStyle = C.yel;
  g.fillStyle = '#000';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(cx + s * 88, cy - 5);
    g.lineTo(cx + s * 46, cy - 5);
    g.lineTo(cx + s * 46, cy + 16);
    g.lineTo(cx + s * 55, cy + 16);
    g.lineTo(cx + s * 55, cy + 5);
    g.lineTo(cx + s * 88, cy + 5);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.fillRect(cx - 5, cy - 5, 10, 10);
  g.strokeRect(cx - 5, cy - 5, 10, 10);
  if (ac.onGround) {
    g.strokeStyle = C.white;
    const x = cx + ac.input.roll * 60,
      y = cy - ac.input.pitch * -60;
    line(g, x - 12, y, x - 3, y);
    line(g, x + 3, y, x + 12, y);
    line(g, x, y - 12, x, y - 3);
    line(g, x, y + 3, x, y + 12);
  }
  // độ cao vô tuyến
  if (d.raFt < 2500) {
    const r = Math.max(0, d.raFt);
    text(
      g,
      r < 5 ? Math.round(r) : r < 50 ? Math.round(r / 5) * 5 : Math.round(r / 10) * 10,
      cx,
      cy + 112,
      r < 200 ? C.amber : C.green,
      'center',
      27,
    );
  }

  // ---------- Băng tốc độ ----------
  const sx = 22,
    sw = 62,
    h = 136,
    kS = 3.15;
  let v = Math.max(30, d.ias);
  g.save();
  g.beginPath();
  g.rect(sx - 2, cy - h, sw + 44, h * 2);
  g.clip();
  g.fillStyle = C.tape;
  g.fillRect(sx, cy - h, sw, h * 2);
  const ys = (q) => cy - (q - v) * kS;
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  F(g, 20);
  for (let q = Math.max(30, Math.floor((v - 45) / 10) * 10); q < v + 50; q += 10) {
    line(g, sx + sw - 12, ys(q), sx + sw, ys(q));
    if (q % 20 === 0) text(g, pad(q, 3), sx + 5, ys(q), C.white);
  }
  if (v <= 31) {
    g.fillStyle = '#05070a';
    g.fillRect(sx, ys(30) + 1, sw, 200);
  }
  const bx = sx + sw;
  if (!ac.onGround) {
    g.strokeStyle = C.amber;
    g.lineWidth = 2.5;
    line(g, bx + 1, ys(d.vls), bx + 8, ys(d.vls), bx + 8, ys(d.vAlphaProt));
    g.fillStyle = C.amber;
    for (let y = ys(d.vAlphaProt); y < ys(d.vAlphaMax); y += 8) g.fillRect(bx + 1, y, 9, 4);
    g.fillStyle = C.red;
    g.fillRect(bx + 1, ys(d.vAlphaMax), 11, 300);
    if (ac.flapLever === 0) {
      g.strokeStyle = C.green;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(bx + 4, ys(d.greenDot), 5, 0, 7);
      g.stroke();
    }
    if (ac.flapLever === 1) {
      text(g, 'S', bx + 12, ys(d.sSpeed), C.green, 'left', 18);
      line(g, bx, ys(d.sSpeed), bx + 8, ys(d.sSpeed));
    }
    if (ac.flapLever === 2 || ac.flapLever === 3) {
      text(g, 'F', bx + 12, ys(d.fSpeed), C.green, 'left', 18);
    }
  } else if (ac.flapLever > 0 && ac.flapLever < 4 && !ac.landed) {
    text(g, '1', bx + 8, ys(d.v1), C.cyan, 'left', 18);
    g.strokeStyle = C.cyan;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(bx + 6, ys(d.vr), 5, 0, 7);
    g.stroke();
  }
  g.fillStyle = C.red;
  for (let y = ys(d.vmax); y > cy - h - 20; y -= 12) g.fillRect(bx + 2, y - 7, 9, 7);
  const tgt = ap.athr || ap.engaged ? ap.sel.spd : ac.onGround ? d.v2 : ap.sel.spd,
    ty = clamp(ys(tgt), cy - h, cy + h);
  g.strokeStyle = C.cyan;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(bx + 1, ty);
  g.lineTo(bx + 16, ty - 9);
  g.lineTo(bx + 16, ty + 9);
  g.closePath();
  g.stroke();
  // xu hướng tốc độ 10 s
  const acc = (ac.accel.dot(ac.vel) / Math.max(ac.vel.length(), 1) / KT) * 10;
  if (Math.abs(acc) > 2 && v > 35) {
    const y = ys(v + clamp(acc, -42, 42));
    g.strokeStyle = C.yel;
    g.fillStyle = C.yel;
    line(g, sx + sw - 8, cy, sx + sw - 8, y);
    g.beginPath();
    g.moveTo(sx + sw - 8, y);
    g.lineTo(sx + sw - 13, y + Math.sign(acc) * 8);
    g.lineTo(sx + sw - 3, y + Math.sign(acc) * 8);
    g.fill();
  }
  g.restore();
  g.fillStyle = C.yel;
  g.fillRect(sx - 10, cy - 1.5, 12, 3);
  g.beginPath();
  g.moveTo(bx - 10, cy);
  g.lineTo(bx + 4, cy - 7);
  g.lineTo(bx + 4, cy + 7);
  g.fill();
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, sx, cy - h, bx + 14, cy - h);
  line(g, sx, cy + h, bx + 14, cy + h);
  if (d.mach > 0.5) text(g, '.' + pad(d.mach * 1000, 3), sx, cy + h + 22, C.green, 'left', 22);
  if (Math.abs(ys(tgt) - cy) > h) text(g, pad(tgt, 3), sx + 20, ys(tgt) < cy ? cy - h - 13 : cy + h + 13, C.cyan, 'left', 20);

  // ---------- Băng độ cao ----------
  const ax = 384,
    aw = 50,
    kA = 0.232,
    alt = d.alt;
  g.save();
  g.beginPath();
  g.rect(ax - 14, cy - h, aw + 40, h * 2);
  g.clip();
  g.fillStyle = C.tape;
  g.fillRect(ax, cy - h, aw, h * 2);
  const ya = (q) => cy - (q - alt) * kA;
  g.strokeStyle = C.white;
  F(g, 17);
  for (let q = Math.floor((alt - 620) / 100) * 100; q < alt + 640; q += 100) {
    line(g, ax + aw - 8, ya(q), ax + aw, ya(q));
    if (q % 500 === 0) text(g, pad(Math.abs(q) / 100, 3), ax + 4, ya(q), C.white);
  }
  const gy = ya(33);
  g.fillStyle = C.red;
  g.fillRect(ax + aw + 1, gy, 7, 400);
  if (d.raFt < 570) {
    g.strokeStyle = C.amber;
  }
  const sa = clamp(ya(ap.sel.alt), cy - h, cy + h);
  g.strokeStyle = C.cyan;
  g.lineWidth = 2.5;
  line(g, ax + 12, sa - 18, ax - 6, sa - 18, ax - 6, sa - 5, ax + 1, sa, ax - 6, sa + 5, ax - 6, sa + 18, ax + 12, sa + 18);
  g.restore();
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, ax, cy - h, ax + aw + 20, cy - h);
  line(g, ax, cy + h, ax + aw + 20, cy + h);
  // ô số độ cao
  g.fillStyle = '#05070a';
  g.strokeStyle = C.yel;
  g.lineWidth = 2.5;
  g.fillRect(ax - 4, cy - 16, 78, 32);
  g.beginPath();
  g.moveTo(ax - 4, cy - 15);
  g.lineTo(ax + 46, cy - 15);
  g.lineTo(ax + 46, cy - 26);
  g.lineTo(ax + 76, cy - 26);
  g.lineTo(ax + 76, cy + 26);
  g.lineTo(ax + 46, cy + 26);
  g.lineTo(ax + 46, cy + 15);
  g.lineTo(ax - 4, cy + 15);
  g.stroke();
  g.fillRect(ax + 47, cy - 25, 28, 50);
  const a20 = alt / 20,
    hund = Math.floor(Math.max(0, alt) / 100);
  text(g, hund, ax + 46, cy + 1, C.green, 'right', 26);
  g.save();
  g.beginPath();
  g.rect(ax + 47, cy - 25, 28, 50);
  g.clip();
  for (let i = -2; i <= 2; i++) {
    const b = Math.floor(a20) + i;
    text(g, pad((((b * 20) % 100) + 100) % 100, 2), ax + 73, cy + (a20 - b) * 20, C.green, 'right', 19);
  }
  g.restore();
  text(
    g,
    ap.sel.alt >= 10000 ? 'FL' + pad(ap.sel.alt / 100, 3) : Math.round(ap.sel.alt),
    ax + aw + 14,
    cy - h - 14,
    C.cyan,
    'right',
    21,
  );
  text(g, 'QNH', ax - 4, cy + h + 22, C.white, 'left', 17);
  text(g, '1011', ax + 38, cy + h + 22, C.cyan, 'left', 20);

  // ---------- V/S ----------
  const vx = 474;
  g.fillStyle = C.tape;
  g.beginPath();
  g.moveTo(vx - 6, cy - 120);
  g.lineTo(vx + 8, cy - 120);
  g.lineTo(vx + 26, cy - 55);
  g.lineTo(vx + 26, cy + 55);
  g.lineTo(vx + 8, cy + 120);
  g.lineTo(vx - 6, cy + 120);
  g.fill();
  const fpm = d.vs / FPM,
    yv = (q) => {
      const a = Math.abs(q),
        p = a < 1000 ? a * 0.052 : a < 2000 ? 52 + (a - 1000) * 0.032 : 84 + Math.min(a - 2000, 4000) * 0.0065;
      return cy - Math.sign(q) * p;
    };
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  F(g, 13);
  for (const q of [500, 1000, 1500, 2000, 6000])
    for (const s of [-1, 1]) {
      line(g, vx - 5, yv(q * s), vx + 1, yv(q * s));
      if (q % 1000 === 0) text(g, q / 1000, vx - 8, yv(q * s), C.white, 'right');
    }
  const vc = Math.abs(fpm) > 6000 || (d.raFt < 1000 && fpm < -1200) ? C.amber : C.green;
  g.strokeStyle = vc;
  g.lineWidth = 3;
  line(g, vx + 34, cy + (yv(fpm) - cy) * 0.35, vx - 4, yv(fpm));
  if (Math.abs(fpm) > 200) {
    const y = yv(fpm) - Math.sign(fpm) * 11;
    g.fillStyle = '#05070a';
    g.fillRect(vx + 4, y - 9, 26, 18);
    text(g, pad(Math.abs(fpm) / 100, 2), vx + 5, y, vc, 'left', 18);
  }

  // ---------- Băng hướng ----------
  const hy = 440,
    hw = 100;
  g.save();
  g.beginPath();
  g.rect(cx - hw, hy, hw * 2, 34);
  g.clip();
  g.fillStyle = C.tape;
  g.fillRect(cx - hw, hy, hw * 2, 34);
  const xh = (q) => cx + wrapPi((q - d.hdg) * DEG) * RAD * 4.2;
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  for (let q = Math.floor((d.hdg - 26) / 5) * 5; q < d.hdg + 28; q += 5) {
    const x = xh(q);
    line(g, x, hy, x, hy + (q % 10 === 0 ? 9 : 5));
    if (q % 10 === 0) text(g, pad(wrap360(q) / 10, 2), x, hy + 21, C.white, 'center', wrap360(q) % 30 === 0 ? 19 : 14);
  }
  const tr = cx + clamp(wrapPi(d.track - d.psi) * RAD * 4.2, -hw, hw);
  g.strokeStyle = C.green;
  g.beginPath();
  g.moveTo(tr, hy);
  g.lineTo(tr - 5, hy + 7);
  g.lineTo(tr, hy + 14);
  g.lineTo(tr + 5, hy + 7);
  g.closePath();
  g.stroke();
  const xs = xh(ap.sel.hdg);
  if (Math.abs(xs - cx) < hw) {
    g.strokeStyle = C.cyan;
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(xs, hy + 1);
    g.lineTo(xs - 7, hy + 13);
    g.lineTo(xs + 7, hy + 13);
    g.closePath();
    g.stroke();
  }
  g.restore();
  g.fillStyle = C.yel;
  g.fillRect(cx - 1.5, hy - 12, 3, 20);
  if (Math.abs(xs - cx) >= hw)
    text(g, pad(ap.sel.hdg, 3), cx + Math.sign(wrapPi((ap.sel.hdg - d.hdg) * DEG)) * (hw - 18), hy - 12, C.cyan, 'center', 18);

  // ---------- ILS ----------
  const ils = ap.ils;
  if (ils?.valid && ap.showIls) {
    g.strokeStyle = C.white;
    g.lineWidth = 2;
    for (const q of [-2, -1, 1, 2]) {
      g.beginPath();
      g.arc(cx + q * 38, 418, 4, 0, 7);
      g.stroke();
      g.beginPath();
      g.arc(364, cy + q * 38, 4, 0, 7);
      g.stroke();
    }
    g.fillStyle = C.yel;
    g.fillRect(cx - 1.5, 408, 3, 20);
    g.fillRect(354, cy - 1.5, 20, 3);
    // RNP: thang lệch theo khoảng cách (0,3 dặm và 150 ft mỗi thang), không phải theo góc như ILS
    const rnp = ap.mode.rnp,
      dl = rnp ? clamp(ils.cross / (0.15 * NM), -2.3, 2.3) : clamp(ils.locDots, -2.3, 2.3),
      dv = rnp ? clamp((ils.h - ils.gsH) / FT / 75, -2.3, 2.3) : clamp(ils.gsDots, -2.3, 2.3),
      tint = rnp ? C.green : C.mag;
    g.strokeStyle = tint;
    g.lineWidth = 2.5;
    const dia = (x, y) => {
      g.beginPath();
      if (rnp) {
        g.fillStyle = tint;
        g.fillRect(x - 3, y - 9, 6, 18); // vạch đặc, để không lẫn với hình thoi của ILS
        return;
      }
      g.moveTo(x - 10, y);
      g.lineTo(x, y - 7);
      g.lineTo(x + 10, y);
      g.lineTo(x, y + 7);
      g.closePath();
      g.stroke();
    };
    dia(cx - dl * 38, 418);
    if (ils.gsValid) {
      g.save();
      g.translate(364, cy + dv * 38);
      g.rotate(Math.PI / 2);
      dia(0, 0);
      g.restore();
    }
    text(g, (rnp ? 'RNV ' : 'ISG ') + ap.runway.name, 12, 462, tint, 'left', 18);
    text(g, (Math.max(0, ils.dist) / NM).toFixed(1) + ' NM', 12, 484, tint, 'left', 18);
  }
  // ---------- FMA ----------
  const f = fma(ac, ap),
    box = watch.update(f, performance.now() / 1000),
    ink = { g: C.green, c: C.cyan, w: C.white, a: C.amber },
    size = (t) => (t.length > 8 ? 13 : t.length > 7 ? 14 : 19),
    frame = (x, w) => {
      g.strokeStyle = C.white;
      g.lineWidth = 2;
      g.strokeRect(x - w / 2, 6, w, 24);
    };
  g.strokeStyle = C.grey;
  g.lineWidth = 2;
  for (const x of [104, 204, 306, 402]) line(g, x, f.both && x === 204 ? 32 : 4, x, 66);
  for (const [k, x] of [
    ['thr', 52],
    ['vert', 154],
    ['lat', 254],
    ['app', 354],
  ]) {
    const q = f[k];
    if (q.t) text(g, q.t, x, 18, ink[q.c], 'center', size(q.t));
    if (q.t2) text(g, q.t2, x, 42, ink[q.c2], 'center', size(q.t2));
    if (box[k]) frame(x, 96);
  }
  if (f.both) {
    text(g, f.both, 204, 18, C.green, 'center', 19);
    if (box.both) frame(204, 150);
  }
  if (f.note) text(g, f.note, 204, 62, C.white, 'center', 16);
  if (f.sts.t) text(g, f.sts.t, 456, 18, C.white, 'center', 19);
  text(g, '1 FD 2', 456, 38, C.white, 'center', 16);
  if (f.sts.t2) text(g, f.sts.t2, 456, 57, ink[f.sts.c2], 'center', 17);
  if (ac.alphaProt && !ac.onGround) {
    text(g, 'α PROT', cx, 206, C.amber, 'center', 22);
  }
}

// ---------- Địa hình trên ND ----------
const TERR = { w: 88, h: 60, t: -1e9, cv: null, key: '' }; // mỗi ô khoảng 1/88 bề ngang màn hình
/** Màu theo độ cao của đất so với máy bay (ft), như EGPWS: đỏ, vàng, xanh; đất thấp hơn 2.000 ft thì để trống. */
export function terrainColour(rel, gearDown) {
  if (rel > 2000) return [255, 40, 30, 255];
  if (rel > 1000) return [240, 190, 20, 255];
  if (rel > (gearDown ? -250 : -500)) return [215, 170, 20, 165];
  if (rel > -1000) return [30, 190, 60, 215];
  if (rel > -2000) return [30, 170, 55, 110];
  return [0, 0, 0, 0];
}
/** Vẽ lại ảnh địa hình khoảng một lần mỗi giây; giữa hai lần thì chỉ dịch và xoay theo máy bay. */
function drawTerrain(g, ac, ground, range, px, field) {
  const T = TERR,
    now = performance.now(),
    d = ac.d,
    key = range + '|' + ac.env.elev;
  if (!T.cv) {
    T.cv = document.createElement('canvas');
    T.cv.width = T.w;
    T.cv.height = T.h;
    T.g = T.cv.getContext('2d');
    T.img = T.g.createImageData(T.w, T.h);
  }
  const W = (2.35 * range * NM) / T.w; // bề ngang một ô (m); ảnh phủ phía trước và một ít phía sau
  if (now - T.t > 1000 || T.key !== key || Math.hypot(ac.pos.x - T.x, ac.pos.z - T.z) > range * 400) {
    Object.assign(T, { t: now, key, x: ac.pos.x, z: ac.pos.z, psi: d.psi });
    const s = Math.sin(d.psi),
      c = Math.cos(d.psi),
      px8 = T.img.data;
    for (let j = 0, k = 0; j < T.h; j++)
      for (let i = 0; i < T.w; i++, k += 4) {
        const r = (i + 0.5 - T.w / 2) * W,
          f = (T.h * 0.86 - j - 0.5) * W,
          y = ground(ac.pos.x + s * f + c * r, ac.pos.z - c * f + s * r),
          col = (y - field) / FT < 400 ? [0, 0, 0, 0] : terrainColour((y - ac.pos.y) / FT, ac.gearPos > 0.5); // đất ngang tầm sân bay thì không vẽ
        // ô bàn cờ thưa cho giống màn hình thật
        const dot = (i + j) & 1 ? 1 : 0.55;
        px8[k] = col[0] * dot;
        px8[k + 1] = col[1] * dot;
        px8[k + 2] = col[2] * dot;
        px8[k + 3] = col[3];
      }
    T.g.putImageData(T.img, 0, 0);
  }
  g.save();
  g.imageSmoothingEnabled = false;
  g.beginPath();
  g.arc(0, 0, R_ND, Math.PI * 1.08, Math.PI * 1.92);
  g.lineTo(0, 60);
  g.closePath();
  g.clip();
  g.rotate(-d.psi);
  g.translate((T.x - ac.pos.x) * px, (T.z - ac.pos.z) * px);
  g.rotate(T.psi);
  g.globalAlpha = 0.8;
  g.drawImage(T.cv, (-T.w / 2) * W * px, -T.h * 0.86 * W * px, T.w * W * px, T.h * W * px);
  g.restore();
}
const R_ND = 310;

/** Navigation Display chế độ ARC. Đường băng và điểm mốc lấy theo sân bay của đường băng đang chọn. */
export function drawND(g, ac, ap, wind, range = 10, terr = null) {
  const d = ac.d,
    W = 512,
    cx = 256,
    cy = 400,
    R = R_ND,
    px = R / (range * NM),
    site = ap.runway?.airport;
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, W, W);
  g.save();
  g.beginPath();
  g.rect(0, 70, W, 380);
  g.clip();
  g.translate(cx, cy);
  if (terr) drawTerrain(g, ac, terr, range, px, site?.off.y ?? 0);
  g.strokeStyle = '#9aa0a3';
  g.lineWidth = 1.5;
  g.setLineDash([9, 9]);
  for (const f of [0.25, 0.5, 0.75]) {
    g.beginPath();
    g.arc(0, 0, R * f, Math.PI * 1.08, Math.PI * 1.92);
    g.stroke();
  }
  g.setLineDash([]);
  g.save();
  g.rotate(-d.psi);
  const P = (x, z) => [(x - ac.pos.x) * px, (z - ac.pos.z) * px];
  // đường băng
  for (const r of site?.runways || []) {
    const a = P(r.a.x, r.a.z),
      b = P(r.b.x, r.b.z);
    g.strokeStyle = C.white;
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy),
      nx = (-dy / l) * 2.6,
      ny = (dx / l) * 2.6;
    g.lineWidth = 2;
    line(g, a[0] + nx, a[1] + ny, b[0] + nx, b[1] + ny);
    line(g, a[0] - nx, a[1] - ny, b[0] - nx, b[1] - ny);
  }
  const rw = ap.runway;
  if (rw) {
    const t = P(rw.thr.x, rw.thr.z),
      f = P(rw.thr.x - rw.dir.x * 18 * NM, rw.thr.z - rw.dir.z * 18 * NM);
    g.strokeStyle = C.mag;
    g.lineWidth = 2;
    g.setLineDash([12, 8]);
    line(g, t[0], t[1], f[0], f[1]);
    g.setLineDash([]);
    for (const q of [4, 8]) {
      const c = P(rw.thr.x - rw.dir.x * q * NM, rw.thr.z - rw.dir.z * q * NM);
      g.save();
      g.translate(...c);
      g.rotate(d.psi);
      g.strokeStyle = C.green;
      line(g, -6, 0, 0, -6, 6, 0, 0, 6, -6, 0);
      text(g, q === 4 ? 'FF' + rw.name : 'CF' + rw.name, 10, -10, C.green, 'left', 15);
      g.restore();
    }
  }
  // đường bay NAV đang theo
  const legs = ap.navPath?.() || [];
  if (legs.length) {
    g.strokeStyle = C.green;
    g.lineWidth = 2.5;
    line(g, 0, 0, ...legs.flatMap((p) => P(p.x, p.z)));
    const c = P(legs[0].x, legs[0].z);
    g.beginPath();
    g.arc(c[0], c[1], 7, 0, 7);
    g.stroke();
    const hold = ap.hold;
    if (hold) {
      const pts = holdShape(ap.nav);
      if (pts.length) line(g, ...pts.flatMap((p) => P(p.x, p.z)));
      g.save();
      g.translate(...c);
      g.rotate(d.psi);
      text(g, 'HOLD R', 12, -12, C.green, 'left', 15);
      g.restore();
    }
  }
  for (const w of site?.points || []) {
    const c = P(w.x, w.z);
    g.save();
    g.translate(...c);
    g.rotate(d.psi);
    g.strokeStyle = w.kind === 'lm' ? C.amber : C.mag;
    g.lineWidth = 2;
    if (w.kind === 'vor') {
      g.beginPath();
      g.arc(0, 0, 6, 0, 7);
      g.stroke();
      line(g, -10, 0, 10, 0);
      line(g, 0, -10, 0, 10);
    } else line(g, 0, -6, 6, 5, -6, 5, 0, -6);
    text(g, w.n, 11, 9, g.strokeStyle, 'left', 14);
    g.restore();
  }
  g.restore();
  // cung la bàn
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(0, 0, R, Math.PI * 1.08, Math.PI * 1.92);
  g.stroke();
  for (let q = Math.floor((d.hdg - 75) / 5) * 5; q < d.hdg + 75; q += 5) {
    const a = wrapPi((q - d.hdg) * DEG);
    if (Math.abs(a) > 1.26) continue;
    g.save();
    g.rotate(a);
    line(g, 0, -R, 0, -R - (q % 10 === 0 ? 11 : 6));
    if (q % 10 === 0) text(g, Math.round(wrap360(q) / 10), 0, -R - 21, C.white, 'center', wrap360(q) % 30 === 0 ? 19 : 14);
    g.restore();
  }
  const hb = wrapPi(ap.sel.hdg * DEG - d.psi);
  if (Math.abs(hb) < 1.26) {
    g.save();
    g.rotate(hb);
    g.strokeStyle = C.cyan;
    g.lineWidth = 2.5;
    line(g, 0, -R, -8, -R - 14, 8, -R - 14, 0, -R);
    g.restore();
  }
  g.save();
  g.rotate(wrapPi(d.track - d.psi));
  g.strokeStyle = C.green;
  g.lineWidth = 2;
  line(g, 0, -R, -5, -R + 8, 0, -R + 16, 5, -R + 8, 0, -R);
  line(g, 0, -R + 16, 0, -R * 0.12);
  g.restore();
  g.restore();
  g.fillStyle = C.yel;
  g.fillRect(cx - 2, cy - R - 12, 4, 22);
  g.strokeStyle = C.yel;
  g.lineWidth = 5;
  line(g, cx, cy - 16, cx, cy + 22);
  line(g, cx - 20, cy, cx + 20, cy);
  line(g, cx - 9, cy + 18, cx + 9, cy + 18);
  for (const [f, s] of [
    [0.5, -1],
    [0.5, 1],
  ])
    text(g, range * f, cx + s * R * f * 0.97, cy - R * f * 0.2, C.cyan, s < 0 ? 'right' : 'left', 16);
  if (terr) text(g, 'TERR', 500, 440, C.cyan, 'right', 18);
  // góc trên trái: GS/TAS/gió
  text(g, 'GS', 10, 20, C.white, 'left', 17);
  text(g, pad(d.gs / KT, 3), 38, 20, C.green, 'left', 20);
  text(g, 'TAS', 88, 20, C.white, 'left', 17);
  text(g, pad(d.tas / KT, 3), 126, 20, C.green, 'left', 20);
  const ws = Math.hypot(wind.vec.x, wind.vec.z) / KT,
    wd = wrap360(Math.atan2(-wind.vec.x, wind.vec.z) * RAD);
  text(g, `${pad(wd, 3)}°/${pad(ws, 2)}`, 10, 45, C.green, 'left', 19);
  if (ws > 1) {
    g.save();
    g.translate(30, 72);
    g.rotate((wd + 180) * DEG - d.psi);
    g.strokeStyle = C.green;
    g.lineWidth = 2.5;
    line(g, 0, 14, 0, -14);
    line(g, -5, -6, 0, -14, 5, -6);
    g.restore();
  }
  if (rw) {
    const ds = Math.hypot(ac.pos.x - rw.thr.x, ac.pos.z - rw.thr.z) / NM,
      br = wrap360(Math.atan2(rw.thr.x - ac.pos.x, -(rw.thr.z - ac.pos.z)) * RAD);
    text(g, (site?.icao || '') + rw.name, 500, 20, C.white, 'right', 20);
    text(g, pad(br, 3) + '°', 500, 44, C.green, 'right', 19);
    text(g, ds.toFixed(1), 466, 67, C.green, 'right', 20);
    text(g, 'NM', 500, 67, C.cyan, 'right', 15);
    const eta = d.gs > 20 ? (ds * NM) / d.gs / 60 : 0;
    if (eta) text(g, `${Math.floor(eta)}'${pad((eta % 1) * 60, 2)}"`, 500, 90, C.green, 'right', 17);
  }
  const vor = site?.vor;
  if (!vor) return;
  text(g, 'VOR1', 12, 468, C.white, 'left', 16);
  text(g, vor.n, 12, 489, C.white, 'left', 17);
  text(g, (Math.hypot(ac.pos.x - vor.x, ac.pos.z - vor.z) / NM).toFixed(1) + ' NM', 58, 489, C.green, 'left', 17);
}

function gauge(g, x, y, r, v, max, red, lab, col = C.green, fmt = (q) => q.toFixed(1), cmd = null) {
  const a = (q) => (-215 + (clamp(q, 0, max) / max) * 215) * DEG;
  g.lineWidth = 3;
  g.strokeStyle = C.white;
  g.beginPath();
  g.arc(x, y, r, a(0), a(red));
  g.stroke();
  g.strokeStyle = C.red;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(x, y, r, a(red), a(max));
  g.stroke();
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  for (const q of [0.5, 1]) {
    const b = a(red * q);
    line(g, x + Math.cos(b) * r, y + Math.sin(b) * r, x + Math.cos(b) * (r - 8), y + Math.sin(b) * (r - 8));
  }
  if (cmd !== null) {
    const b = a(cmd);
    g.strokeStyle = C.cyan;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(x + Math.cos(b) * (r + 6), y + Math.sin(b) * (r + 6), 4, 0, 7);
    g.stroke();
  }
  g.strokeStyle = col;
  g.lineWidth = 4;
  const n = a(v);
  line(g, x + Math.cos(n) * 12, y + Math.sin(n) * 12, x + Math.cos(n) * (r + 2), y + Math.sin(n) * (r + 2));
  g.strokeStyle = C.grey;
  g.lineWidth = 1.5;
  g.strokeRect(x - 4, y + 8, 66, 25);
  text(g, fmt(v), x + 58, y + 21, col, 'right', 21);
}

/** Engine / Warning Display. */
export function drawEWD(g, ac, msgs) {
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 512, 512);
  const [e1, e2] = ac.engines;
  for (const [e, x] of [
    [e1, 116],
    [e2, 330],
  ]) {
    gauge(g, x, 84, 58, e.n1, 110, 100, 'N1', C.green, undefined, Math.min(e.target, 100));
    gauge(g, x, 196, 46, e.egt, 1000, 890, 'EGT', C.green, (q) => String(Math.round(q)));
    if (e.reverse > 0.05) {
      g.fillStyle = '#05070a';
      g.fillRect(x - 22, 46, 46, 22);
      text(g, 'REV', x, 57, e.reverse > 0.9 ? C.green : C.amber, 'center', 21);
    }
  }
  text(g, 'N1', 236, 66, C.white, 'center', 20);
  text(g, '%', 236, 88, C.cyan, 'center', 17);
  text(g, 'EGT', 236, 176, C.white, 'center', 20);
  text(g, '°C', 236, 197, C.cyan, 'center', 17);
  const n2 = (e) => (e.n1 < 1 ? 0 : 52 + e.n1 * 0.5);
  text(g, 'N2', 236, 252, C.white, 'center', 19);
  text(g, '%', 236, 270, C.cyan, 'center', 15);
  text(g, n2(e1).toFixed(1), 168, 258, C.green, 'right', 22);
  text(g, n2(e2).toFixed(1), 372, 258, C.green, 'right', 22);
  text(g, 'FF', 236, 294, C.white, 'center', 19);
  text(g, 'KG/H', 236, 312, C.cyan, 'center', 14);
  text(g, Math.round((e1.ff * 3600) / 20) * 20, 168, 300, C.green, 'right', 22);
  text(g, Math.round((e2.ff * 3600) / 20) * 20, 372, 300, C.green, 'right', 22);
  text(g, 'FOB:', 398, 262, C.white, 'left', 18);
  text(g, Math.round(ac.fuel / 20) * 20, 500, 286, C.green, 'right', 23);
  text(g, 'KG', 500, 308, C.cyan, 'right', 16);
  const thr =
    ac.alphaFloor || ac.lever > 0.93
      ? 'TOGA'
      : ac.lever > 0.8
        ? 'FLX'
        : ac.lever > 0.55
          ? 'CLB'
          : ac.revLever > 0
            ? 'MREV'
            : 'IDLE';
  text(g, thr, 500, 22, C.cyan, 'right', 21);
  text(g, (92).toFixed(1) + '%', 500, 46, C.green, 'right', 19);
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, 8, 332, 300, 332);
  line(g, 322, 332, 504, 332);
  line(g, 311, 344, 311, 500);
  // cánh tà
  const s = ac.surf,
    fx = 420,
    fy = 388;
  g.fillStyle = C.white;
  g.beginPath();
  g.moveTo(fx - 12, fy - 10);
  g.lineTo(fx + 14, fy - 8);
  g.lineTo(fx + 20, fy + 8);
  g.lineTo(fx - 18, fy + 8);
  g.fill();
  const mv =
    Math.abs(s.flap - ac.confTarget(ac.flapLever, ac.d.ias).flap) > 0.5 ||
    Math.abs(s.slat - ac.confTarget(ac.flapLever, ac.d.ias).slat) > 0.5;
  g.strokeStyle = mv ? C.cyan : C.green;
  g.lineWidth = 4;
  const q1 = (s.slat / 27) * 52,
    q2 = (s.flap / 35) * 62;
  line(g, fx - 18, fy, fx - 18 - q1, fy + q1 * 0.5);
  line(g, fx + 20, fy, fx + 20 + q2, fy + q2 * 0.55);
  g.fillStyle = C.white;
  for (const t of [0, 18, 22, 27]) g.fillRect(fx - 20 - (t / 27) * 52, fy + 10 + (t / 27) * 26, 4, 4);
  for (const t of [0, 10, 15, 20, 35]) g.fillRect(fx + 18 + (t / 35) * 62, fy + 10 + (t / 35) * 34, 4, 4);
  text(g, 'S', fx - 60, fy - 16, C.white, 'center', 16);
  text(g, 'F', fx + 62, fy - 16, C.white, 'center', 16);
  text(g, 'FLAP', fx, fy + 30, C.white, 'center', 17);
  if (ac.flapLever || mv) text(g, ac.confName, fx, fy + 54, mv ? C.cyan : C.green, 'center', 22);
  msgs.left.slice(0, 7).forEach(([t, c], i) => text(g, t, 10, 354 + i * 23, C[c] || c, 'left', 18));
  msgs.right.slice(0, 3).forEach(([t, c], i) => text(g, t, 324, 458 + i * 21, C[c] || c, 'left', 17));
}

/** System Display: trang bánh xe / điều khiển bay. */
/** Trang ECAM APU hoặc nổ máy, chỉ có ở chuyến đầy đủ. Trả về false nếu lúc này nên hiện trang thường. */
export function drawSys(g, ac) {
  const s = ac.sys;
  if (!s || !ac.onGround) return false;
  const start = s.sw.ign || ac.engines.some((e) => e.starter || e.spool);
  if (!start && !(s.sw.apu || s.apu > 0) && s.anyRunning(ac)) return false;
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 512, 512);
  text(g, start ? 'ENGINE' : 'APU', 256, 22, C.white, 'center', 24);
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, 210, 38, 302, 38);
  const on = (v, t, f) => [v ? t : f, v ? C.green : C.amber],
    rows = start
      ? [
          ['BLEED', ...on(s.air, '34 PSI', '0 PSI')],
          ['FUEL PUMPS', ...on(s.sw.pumps, 'ON', 'OFF')],
          ['MODE', ...on(s.sw.ign, 'IGN/START', 'NORM')],
        ]
      : [
          ['APU GEN', ...on(s.apuReady, '115 V', 'OFF')],
          ['BLEED', ...on(s.air, '34 PSI', '0 PSI')],
          ['EXT PWR', ...on(s.sw.ext && s.extAvail, '115 V', 'OFF')],
          ['BAT', ...on(s.sw.bat, '28 V', 'OFF')],
        ];
  rows.forEach(([a, b, c], i) => {
    text(g, a, 60, 330 + i * 34, C.white, 'left', 20);
    text(g, b, 452, 330 + i * 34, c, 'right', 21);
  });
  if (start)
    ac.engines.forEach((e, i) => {
      const x = i ? 372 : 140;
      gauge(g, x, 150, 66, e.n1, 110, 100, 'N1', C.green);
      const t = e.running && !e.spool ? ['AVAIL', C.green] : e.starter || e.spool ? ['START', C.cyan] : ['OFF', C.amber];
      text(g, `ENG ${i + 1}`, x, 236, C.white, 'center', 20);
      text(g, t[0], x, 264, t[1], 'center', 21);
    });
  else {
    gauge(g, 150, 150, 70, s.apu, 110, 102, 'N', C.green, (v) => String(Math.round(v)));
    gauge(g, 362, 150, 70, s.apu ? 120 + s.apu * 3.2 : 35, 900, 680, 'EGT', C.green, (v) => String(Math.round(v)));
    text(g, s.apuReady ? 'AVAIL' : s.apuStart ? 'START' : '', 256, 250, s.apuReady ? C.green : C.cyan, 'center', 26);
  }
  return true;
}
export function drawSD(g, ac) {
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 512, 512);
  const s = ac.surf,
    d = ac.d;
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  text(g, ac.gearPos > 0 || d.raFt < 2500 ? 'WHEEL' : 'F/CTL', 256, 20, C.white, 'center', 22);
  line(g, 222, 34, 290, 34);
  // cánh cản
  for (const sd of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const x = 256 + sd * (34 + i * 36),
        y = 70 + i * 4,
        up = (s.spoiler > 0.1 && (i > 0 || ac.onGround)) || (!ac.onGround && sd * s.ail > 6 * DEG && i > 0);
      g.strokeStyle = C.green;
      g.lineWidth = 3;
      line(g, x - 10, y, x + 10, y);
      if (up) {
        line(g, x, y, x, y - 22);
        line(g, x - 6, y - 14, x, y - 22, x + 6, y - 14);
      }
    }
  text(g, 'SPD BRK', 256, 98, C.white, 'center', 16);
  const bar = (x, y, v, max, lab) => {
    g.strokeStyle = C.white;
    g.lineWidth = 2;
    line(g, x, y - 40, x, y + 40);
    line(g, x - 5, y - 40, x + 5, y - 40);
    line(g, x - 5, y, x + 5, y);
    line(g, x - 5, y + 40, x + 5, y + 40);
    const q = y - clamp(v / max, -1, 1) * 40;
    g.fillStyle = C.green;
    g.beginPath();
    g.moveTo(x + 4, q);
    g.lineTo(x + 18, q - 8);
    g.lineTo(x + 18, q + 8);
    g.fill();
    text(g, lab, x, y - 56, C.white, 'center', 16);
  };
  bar(60, 190, -s.ail, 25 * DEG, 'L AIL');
  bar(452, 190, s.ail, 25 * DEG, 'R AIL');
  bar(140, 190, s.elev, 30 * DEG, 'L ELEV');
  bar(372, 190, s.elev, 30 * DEG, 'R ELEV');
  text(g, 'PITCH TRIM', 256, 142, C.white, 'center', 16);
  text(g, `${Math.abs(s.ths * RAD).toFixed(1)}°${s.ths >= 0 ? 'UP' : 'DN'}`, 256, 166, C.green, 'center', 21);
  g.strokeStyle = C.white;
  g.beginPath();
  g.arc(256, 190, 46, 0.5, Math.PI - 0.5);
  g.stroke();
  const ra = Math.PI / 2 - s.rud * 2;
  g.strokeStyle = C.green;
  g.lineWidth = 4;
  line(g, 256, 190, 256 + Math.cos(ra) * 44, 190 + Math.sin(ra) * 44);
  text(g, 'RUD', 256, 252, C.white, 'center', 16);
  // càng
  const gc = ac.gearPos >= 0.99 ? C.green : ac.gearPos <= 0.01 ? null : C.red;
  for (const [x, y] of [
    [256, 300],
    [130, 340],
    [382, 340],
  ]) {
    g.strokeStyle = C.white;
    g.lineWidth = 2;
    line(g, x - 46, y - 18, x + 46, y - 18);
    if (gc) {
      g.strokeStyle = gc;
      g.lineWidth = 3;
      for (const k of [-11, 11]) {
        g.beginPath();
        g.moveTo(x + k - 9, y - 10);
        g.lineTo(x + k + 9, y - 10);
        g.lineTo(x + k, y + 8);
        g.closePath();
        g.stroke();
      }
    }
  }
  const bt = ac.brakeTemp ?? 60;
  for (const x of [130, 382]) {
    text(g, Math.round(bt / 5) * 5, x - 24, 378, bt > 300 ? C.amber : C.green, 'center', 20);
    text(g, Math.round(bt / 5) * 5 + 5, x + 24, 378, bt > 300 ? C.amber : C.green, 'center', 20);
    text(g, '°C', x, 378, C.cyan, 'center', 14);
    text(g, 'REL', x, 400, C.white, 'center', 14);
  }
  if (ac.autobrake) {
    text(g, 'AUTO BRK', 256, 364, C.green, 'center', 19);
    text(g, ['', 'LO', 'MED', 'MAX'][ac.autobrake], 256, 388, C.green, 'center', 20);
  } else text(g, ac.parkBrake ? 'PARK BRK' : '', 256, 372, C.green, 'center', 19);
  g.strokeStyle = C.white;
  g.lineWidth = 2;
  line(g, 8, 436, 504, 436);
  line(g, 170, 444, 170, 504);
  line(g, 340, 444, 340, 504);
  const T = d.air.T - 273.15;
  text(g, 'TAT', 10, 458, C.white, 'left', 17);
  text(g, `${T + d.mach ** 2 * 50 >= 0 ? '+' : ''}${Math.round(T + d.mach ** 2 * 50)}`, 110, 458, C.green, 'right', 20);
  text(g, '°C', 118, 458, C.cyan, 'left', 15);
  text(g, 'SAT', 10, 486, C.white, 'left', 17);
  text(g, `${T >= 0 ? '+' : ''}${Math.round(T)}`, 110, 486, C.green, 'right', 20);
  text(g, '°C', 118, 486, C.cyan, 'left', 15);
  if (Math.abs(d.nz - 1) > 0.35) text(g, 'G LOAD ' + d.nz.toFixed(1), 255, 458, C.amber, 'center', 17);
  const now = ac.clock ?? 0;
  text(g, `${pad(Math.floor(now), 2)}`, 240, 486, C.green, 'right', 20);
  text(g, 'H', 246, 486, C.cyan, 'left', 15);
  text(g, pad((now % 1) * 60, 2), 288, 486, C.green, 'right', 20);
  text(g, 'GW', 350, 472, C.white, 'left', 17);
  text(g, Math.round(ac.mass / 100) * 100, 470, 472, C.green, 'right', 20);
  text(g, 'KG', 476, 472, C.cyan, 'left', 14);
}

/** Khối hiển thị FCU (dải LCD màu cam). 1024 x 128 */
export function drawFCU(g, ac, ap, W = 1024, H = 128) {
  g.fillStyle = '#0b0d0e';
  g.fillRect(0, 0, W, H);
  const o = '#ffc04a';
  const cell = (x, lab, val, al = 'center') => {
    text(g, lab, x, 24, '#dfe3e6', al, 22);
    text(g, val, x, 82, o, al, 62);
  };
  cell(110, 'SPD', pad(ap.sel.spd, 3));
  cell(330, 'HDG', pad(ap.sel.hdg, 3));
  text(g, 'LAT', 440, 24, '#dfe3e6', 'center', 22);
  cell(660, 'ALT', pad(ap.sel.alt, 5));
  cell(905, 'V/S', ap.mode.vert === 'VS' ? (ap.sel.vs >= 0 ? '+' : '-') + pad(Math.abs(ap.sel.vs), 4) : '-----');
}
