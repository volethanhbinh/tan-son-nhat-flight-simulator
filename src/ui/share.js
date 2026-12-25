const W = 1600,
  H = 900,
  PAD = 64,
  FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif',
  INK = '#f3f5f7',
  DIM = '#b9c5d2',
  GOLD = '#f7a823',
  RED = '#ff5a47';

/**
 * Ghép ảnh khoe điểm từ khung hình đã chụp.
 * info: { score, title, by, stats: [[giá trị, nhãn]], meta, host }
 */
export function landingCard(shot, info) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d'),
    text = (t, x, y, px, weight, color, align = 'left') => {
      g.font = `${weight} ${px}px ${FONT}`;
      g.fillStyle = color;
      g.textAlign = align;
      g.fillText(t, x, y);
      return g.measureText(t).width;
    };
  g.drawImage(shot, 0, 0, W, H);
  for (const [y0, y1, a] of [
    [H * 0.5, H, 0.92],
    [130, 0, 0.6],
  ]) {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, 'rgba(8,18,31,0)');
    gr.addColorStop(1, `rgba(8,18,31,${a})`);
    g.fillStyle = gr;
    g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  }
  text('Tân Sơn Nhất Flight Simulator', PAD, 68, 30, 700, INK);
  text(info.meta, W - PAD, 68, 25, 500, INK, 'right');

  g.letterSpacing = '-8px';
  let x = PAD + text(String(info.score), PAD - 6, 796, 196, 800, info.score < 35 ? RED : GOLD);
  g.letterSpacing = '0px';
  x += text('/100', x + 4, 796, 40, 500, DIM) + 56;
  const tw = text(info.title, x, 694, 56, 700, INK);
  text(info.by, x + tw + 22, 694, 28, 400, DIM);
  info.stats.forEach(([value, label], i) => {
    text(value, x + i * 275, 760, 38, 700, INK);
    text(label, x + i * 275, 794, 22, 400, DIM);
  });
  if (info.host) text(info.host, PAD, 862, 24, 500, INK);
  text('Bản đồ © OpenStreetMap contributors · Ảnh vệ tinh: Sentinel-2 cloudless by EOX · Độ cao: Copernicus WorldDEM-90 © DLR, Airbus DS', W - PAD, 862, 17, 400, DIM, 'right');
  return c;
}

/** Xuất canvas thành file JPEG. Làm đồng bộ vì toBlob bị trình duyệt xếp sau việc vẽ 3D, có khi chậm cả giây. */
export function cardFile(canvas, name) {
  const bin = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
  return new File([Uint8Array.from(bin, (c) => c.charCodeAt(0))], name, { type: 'image/jpeg' });
}
