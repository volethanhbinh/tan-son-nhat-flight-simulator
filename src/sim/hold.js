import { DEG, KT, G, clamp, wrapPi, casToTas } from './units.js';
import { flapSpeed, machToIas } from './route.js';

// Vòng chờ hình chữ nhật bo tròn, rẽ phải, neo vào điểm chờ n = { x, z, hold }. Vị trí và hướng do game đặt,
// không phải vòng chờ đã công bố. Hình cố định theo mặt đất nên gió không làm vòng chờ trôi.

const BANK = 24 * DEG; // góc nghiêng khi thiết kế vòng, chừa phần dư để sửa sai
const ROLL = 2.2; // giây lăn vào và ra khỏi vòng

/** Tốc độ bay chờ (kt): green dot, không vượt giới hạn của ICAO theo độ cao. */
export function holdSpeed(ac) {
  const d = ac.d;
  if (ac.flapLever > 0) return flapSpeed(ac);
  const lim = d.alt <= 14000 ? 230 : d.alt <= 20000 ? 240 : d.alt <= 34000 ? 265 : machToIas(0.83, d.air);
  return Math.round(Math.min(Math.max(d.greenDot, d.vls + 8), lim));
}

/** course: hướng bay vào điểm chờ (rad). over: đang ở ngay trên điểm chờ. */
export const newHold = (course, over = false) => ({ course, over, phase: 'to', laps: 0, entry: '', R: 0, L: 0 });

/** Tính lại bán kính và chiều dài vòng theo tốc độ và gió lúc này. */
export function sizeHold(h, ac) {
  const d = ac.d,
    { wind } = ac.env,
    agl = ac.pos.y - ac.groundY,
    tas = casToTas(holdSpeed(ac) * KT, d.air),
    w = wind.speedAt(agl),
    tail = wind.along(agl, h.course),
    cross2 = Math.max(0, w * w - tail * tail);
  h.R = Math.max(1500, (tas + w) ** 2 / (G * Math.tan(BANK)));
  // chặng bay vào điểm chờ dài 1 phút, trên 14.000 ft là 1 phút rưỡi
  h.L = (d.alt > 14000 ? 90 : 60) * Math.max(40, Math.sqrt(Math.max(1, tas * tas - cross2)) + tail);
}

/** Kiểu nhập vòng chờ rẽ phải khi tới điểm chờ với hướng track. */
export function entryKind(track, course) {
  const a = wrapPi(track - course - Math.PI); // so với chặng bay ra
  if (a > -70 * DEG && a <= 0) return 'tear';
  return a > 0 && a < 110 * DEG ? 'par' : 'direct';
}

/** Vị trí máy bay so với vòng chờ: a dọc chặng vào (0 ở điểm chờ), b sang phải. */
const rel = (n, p) => {
  const s = Math.sin(n.hold.course),
    c = -Math.cos(n.hold.course),
    dx = p.x - n.x,
    dz = p.z - n.z;
  return { a: dx * s + dz * c, b: -dx * c + dz * s };
};

/**
 * Một bước bám vòng chờ. steer(): sai lệch hướng tới điểm chờ, null khi tới nơi.
 * Trả về { err, ff }: sai lệch hướng (rad) và góc nghiêng nền (rad, dương là phải).
 */
export function flyHold(n, ac, steer) {
  const h = n.hold,
    d = ac.d,
    gs = Math.max(d.gs, 50);
  if (!h.R) sizeHold(h, ac);
  if (h.phase === 'to') {
    const e = h.over ? null : steer();
    if (e !== null) return { err: e, ff: 0 };
    h.over = false;
    sizeHold(h, ac);
    const again = h.entry; // vừa vòng lại sau khi nhập song song: vào vòng luôn
    h.entry ||= entryKind(d.track, h.course);
    h.phase = again || h.entry === 'direct' ? 't1' : h.entry;
  }
  const { a, b } = rel(n, ac.pos),
    { R, L, course } = h,
    out = course + Math.PI,
    lead = gs * ROLL,
    line = (hdg, off) => ({ err: wrapPi(hdg - clamp(off / (gs * 12), -1, 1) * 35 * DEG - d.track), ff: 0 }),
    arc = (ca) => {
      const da = a - ca,
        db = b - R,
        r = Math.hypot(da, db),
        tan = course + Math.atan2(db, da) + Math.PI / 2, // bay theo chiều kim đồng hồ quanh tâm
        err = wrapPi(tan + clamp((r - R) / (gs * 12), -1, 1) * 35 * DEG - d.track);
      // mũi đã quay quá hướng của vòng (nhập từ bên hông): cứ lượn phải tiếp, không quay ngược lại
      return { err: err < -15 * DEG ? 0 : err, ff: Math.atan((gs * gs) / (G * Math.max(r, R * 0.8))) };
    },
    turned = (hdg) => Math.abs(wrapPi(hdg - d.track)) < (gs * ROLL) / R;
  if (h.phase === 'in' && a > -lead) {
    h.laps++;
    sizeHold(h, ac);
    h.phase = 't1';
  } else if (h.phase === 't1' && turned(out)) h.phase = 'out';
  else if ((h.phase === 'out' || h.phase === 'tear') && a < -L + lead) h.phase = 't2';
  else if (h.phase === 'par' && a < -L + lead) h.phase = 'back';
  else if (h.phase === 't2' && turned(course)) h.phase = 'in';
  else if (h.phase === 'back' && Math.abs(wrapPi(Math.atan2(n.x - ac.pos.x, -(n.z - ac.pos.z)) - d.track)) < 90 * DEG) {
    h.phase = 'to';
    n.close = n.away = false;
  }
  switch (h.phase) {
    case 't1':
      return arc(0);
    case 'out':
      return line(out, 2 * R - b); // nhìn theo chiều bay ra thì bên phải là phía b nhỏ
    case 'tear': {
      const k = Math.atan2(2 * R, L), // đường chéo từ điểm chờ tới cuối chặng bay ra
        off = -(b - 2 * R) * Math.cos(k) - (a + L) * Math.sin(k);
      return line(out - k, off);
    }
    case 't2':
      return arc(-L);
    case 'par':
      return line(out, -b);
    case 'back':
      return { err: 0, ff: -BANK };
    case 'in':
      return line(course, b);
    default:
      return { err: 0, ff: 0 };
  }
}

/** Đường viền vòng chờ để vẽ lên bản đồ và ND. */
export function holdShape(n) {
  const { course, R, L } = n.hold,
    s = Math.sin(course),
    c = -Math.cos(course),
    at = (a, b) => ({ x: n.x + a * s - b * c, z: n.z + a * c + b * s }),
    pts = [];
  if (!R) return pts;
  for (let i = 0; i <= 12; i++) pts.push(at(Math.sin((i / 12) * Math.PI) * R, R - Math.cos((i / 12) * Math.PI) * R));
  for (let i = 0; i <= 12; i++) pts.push(at(-L - Math.sin((i / 12) * Math.PI) * R, R + Math.cos((i / 12) * Math.PI) * R));
  pts.push(pts[0]);
  return pts;
}
