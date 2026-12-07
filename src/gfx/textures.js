import * as THREE from 'three';
import { fbm2, rng } from './noise.js';

export function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: false })];
}
export function canvasTex(c, { repeat = false, srgb = true, aniso = 8, mip = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (!mip) {
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
  }
  return t;
}

/** Nhiễu đa tần: R mịn, G thô, B hạt, A vệt. Dùng tạo chi tiết cho mọi bề mặt. */
export function makeDetailNoise() {
  const S = 512,
    a = fbm2(S, 32, 4, 1),
    b = fbm2(S, 6, 6, 2),
    g = fbm2(S, 128, 2, 4),
    r = rng(9),
    d = new Uint8Array(S * S * 4);
  const st = (v, k) => Math.max(0, Math.min(255, ((v - 0.5) * k + 0.5) * 255));
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = st(a[i], 1.9);
    d[i * 4 + 1] = st(b[i], 2.1);
    d[i * 4 + 2] = st(g[i] * 0.6 + r() * 0.4, 1.7);
    d[i * 4 + 3] = st(b[(i * 7) % (S * S)], 1.5);
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Tán lá: 2 loại cây (tán tròn, dừa/cọ) đặt cạnh nhau. */
export function makeTreeTexture() {
  const [c, g] = canvas(512, 256),
    r = rng(44);
  const blob = (cx, cy, R, n, hue) => {
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283,
        q = Math.sqrt(r()) * R,
        x = cx + Math.cos(a) * q,
        y = cy + Math.sin(a) * q * 0.82;
      const l = 15 + ((cy + R - y) / (2 * R)) * 24 + r() * 9;
      g.fillStyle = `hsl(${hue + r() * 22},${36 + r() * 18}%,${l}%)`;
      g.beginPath();
      g.ellipse(x, y, 3.5 + r() * 7, 2.5 + r() * 5, r() * 3, 0, 7);
      g.fill();
    }
  };
  g.strokeStyle = '#4a3b2a';
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(128, 256);
  g.lineTo(128, 130);
  g.stroke();
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(128, 180);
  g.lineTo(84, 120);
  g.moveTo(128, 170);
  g.lineTo(172, 112);
  g.stroke();
  for (let i = 0; i < 15; i++) {
    const a = r() * 6.283,
      q = 0.35 + r() * 0.65;
    blob(128 + Math.cos(a) * 66 * q, 104 + Math.sin(a) * 56 * q, 24 + r() * 20, 190, 76 + r() * 18);
  }
  blob(128, 92, 46, 420, 84);
  // cọ
  g.strokeStyle = '#6b5a44';
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(384, 256);
  g.quadraticCurveTo(376, 160, 386, 84);
  g.stroke();
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 6.283 + r() * 0.2,
      L = 84 + r() * 26;
    const ex = 386 + Math.cos(a) * L,
      ey = 84 + Math.sin(a) * L * 0.5 + 26;
    const mx = 386 + Math.cos(a) * L * 0.55,
      my = 60 + Math.sin(a) * L * 0.4;
    for (let t = 0.12; t < 1; t += 0.04) {
      const x = (1 - t) ** 2 * 386 + 2 * t * (1 - t) * mx + t * t * ex,
        y = (1 - t) ** 2 * 84 + 2 * t * (1 - t) * my + t * t * ey;
      g.strokeStyle = `hsl(${82 + r() * 16},42%,${18 + r() * 16}%)`;
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 16, y + 13 * (1.2 - t));
      g.stroke();
    }
  }
  const t = canvasTex(c, { aniso: 4 });
  return t;
}

/** Bảng chữ cho sơn đường băng, biển hiệu. */
export function textTexture(
  text,
  {
    w = 512,
    h = 128,
    font = 'bold 96px "Segoe UI", Arial, sans-serif',
    color = '#fff',
    bg = null,
    srgb = true,
    stretch = 1,
  } = {},
) {
  const [c, g] = canvas(w, h);
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.save();
  g.translate(w / 2, h / 2 + h * 0.04);
  g.scale(1, stretch);
  g.fillText(text, 0, 0);
  g.restore();
  return canvasTex(c, { srgb });
}
