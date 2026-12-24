// Ghép các đoạn đường bờ biển của OpenStreetMap thành vùng biển khép kín trong ô vuông [-H, H].
// Quy ước OSM: đi theo chiều của đường thì đất bên trái, nước bên phải. Toạ độ [x, z] với z hướng nam.

const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
const inBox = (p, H) => Math.abs(p[0]) <= H && Math.abs(p[1]) <= H;

/** Nối các đoạn liền nhau, không bao giờ đảo chiều. */
export function stitch(ways) {
  const left = ways.map((w) => w.slice()),
    out = [];
  while (left.length) {
    let c = left.pop();
    for (let go = true; go && !same(c[0], c.at(-1));) {
      go = false;
      for (let i = 0; i < left.length; i++) {
        const w = left[i];
        if (same(c.at(-1), w[0])) c = c.concat(w.slice(1));
        else if (same(w.at(-1), c[0])) c = w.concat(c.slice(1));
        else continue;
        left.splice(i, 1);
        go = true;
        break;
      }
    }
    out.push(c);
  }
  return out;
}

/** Phần tham số [t0, t1] của đoạn a-b nằm trong ô vuông, hoặc null. */
function clipSeg(a, b, H) {
  let t0 = 0,
    t1 = 1;
  for (const k of [0, 1]) {
    const d = b[k] - a[k];
    for (const [p, q] of [
      [-d, a[k] + H],
      [d, H - a[k]],
    ]) {
      if (p === 0) {
        if (q < 0) return null;
      } else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
  }
  return t0 < t1 ? [t0, t1] : null;
}

/** Cắt một đường thành các mảnh nằm trong ô vuông. */
function clip(line, H) {
  const out = [];
  let cur = null;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      c = clipSeg(a, b, H);
    if (!c) {
      cur = null;
      continue;
    }
    const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    if (!cur || c[0] > 0) out.push((cur = [at(c[0])]));
    cur.push(at(c[1]));
    if (c[1] < 1) cur = null;
  }
  return out;
}

/** Vị trí 0..4 trên viền ô vuông theo chiều kim đồng hồ khi nhìn bản đồ (bắc ở trên), từ góc tây bắc. */
function rim([x, z], H) {
  const e = H * 1e-6;
  if (Math.abs(z + H) <= e) return (x + H) / (2 * H);
  if (Math.abs(x - H) <= e) return 1 + (z + H) / (2 * H);
  if (Math.abs(z - H) <= e) return 2 + (H - x) / (2 * H);
  return 3 + (H - z) / (2 * H);
}
const corner = (k, H) => [[-H, -H], [H, -H], [H, H], [-H, H]][k % 4];

/** Trả về các vùng biển { o: vành ngoài, h: [đảo] }. */
export function seaRings(ways, H) {
  const islands = [],
    pieces = [];
  for (const c of stitch(ways)) {
    if (same(c[0], c.at(-1)) && c.every((p) => inBox(p, H))) islands.push(c.slice(0, -1));
    else {
      const q = clip(c, H);
      // vòng kín cắt viền: mảnh đầu và mảnh cuối là một
      if (q.length > 1 && same(q[0][0], q.at(-1).at(-1))) q[0] = q.pop().concat(q[0].slice(1));
      pieces.push(...q);
    }
  }
  // mảnh có đầu lơ lửng bên trong (dữ liệu thiếu) thì bỏ
  const onRim = (p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) > H * (1 - 1e-6),
    list = pieces
      .filter((p) => onRim(p[0]) && onRim(p.at(-1)))
      .map((p) => ({ p, s: rim(p[0], H), e: rim(p.at(-1), H), used: false })),
    out = [];
  for (const first of list) {
    if (first.used) continue;
    const ring = [];
    let c = first;
    do {
      c.used = true;
      ring.push(...c.p);
      // nước bên phải: từ chỗ ra khỏi viền đi theo chiều kim đồng hồ tới mảnh kế tiếp
      const gap = (q) => (q.s - c.e + 4) % 4,
        next = list.filter((q) => !q.used || q === first).sort((a, b) => gap(a) - gap(b))[0],
        end = c.e + gap(next);
      for (let k = Math.floor(c.e) + 1; k < end; k++) ring.push(corner(k, H));
      c = next;
    } while (c !== first);
    out.push({ o: ring, h: [] });
  }
  const inside = (r, [x, z]) => {
    let k = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if (r[i][1] > z !== r[j][1] > z && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
    return k;
  };
  for (const isl of islands) out.find((s) => inside(s.o, isl[0]))?.h.push(isl);
  return out;
}
