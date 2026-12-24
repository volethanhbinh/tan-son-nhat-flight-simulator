export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const KT = 0.514444; // m/s mỗi knot
export const FT = 0.3048; // m mỗi foot
export const FPM = FT / 60; // m/s mỗi ft/min
export const NM = 1852;
export const G = 9.80665;
export const FIELD_ELEV = 10; // cao độ mặt sân (m MSL) khi môi trường không cho biết

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Đưa góc (rad) về khoảng (-PI, PI]. */
export const wrapPi = (a) => {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
};
export const wrap360 = (d) => ((d % 360) + 360) % 360;
/** Nội suy tuyến tính theo bảng [[x, y], ...]. */
export function table(t, x) {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (x <= t[i][0]) {
      const [x0, y0] = t[i - 1],
        [x1, y1] = t[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return t[t.length - 1][1];
}
/** Dịch v về phía target với tốc độ tối đa rate (đơn vị/giây). */
export const approach = (v, target, rate, dt) => {
  const d = target - v,
    m = rate * dt;
  return Math.abs(d) <= m ? target : v + Math.sign(d) * m;
};

/** Khí quyển chuẩn ISA. h: mét MSL. */
export function isa(h, dT = 12) {
  const hh = clamp(h, -100, 20000);
  let T, p;
  if (hh < 11000) {
    T = 288.15 - 0.0065 * hh;
    p = 101325 * Math.pow(T / 288.15, 5.25588);
  } else {
    T = 216.65;
    p = 22632.1 * Math.exp(-0.000157688 * (hh - 11000));
  }
  const Tk = T + dT; // Sài Gòn nóng hơn chuẩn khoảng 12 độ
  return { T: Tk, p, rho: p / (287.053 * Tk), a: Math.sqrt(401.874 * Tk) };
}
/** Đổi tốc độ thực (m/s) sang tốc độ chỉ thị CAS (m/s). */
export function tasToCas(tas, air) {
  const m = tas / air.a;
  const qc = air.p * (Math.pow(1 + 0.2 * m * m, 3.5) - 1);
  return 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 2 / 7) - 1));
}
export function casToTas(cas, air) {
  const qc = 101325 * (Math.pow(1 + 0.2 * (cas / 340.294) ** 2, 3.5) - 1);
  return air.a * Math.sqrt(5 * (Math.pow(qc / air.p + 1, 2 / 7) - 1));
}
