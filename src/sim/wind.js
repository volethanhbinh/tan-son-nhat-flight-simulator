import { Vector3 } from 'three';
import { DEG, KT, clamp } from './units.js';

/** Gió nền + cắt gió theo độ cao + nhiễu động. */
export class Wind {
  constructor() {
    this.dirDeg = 240; // hướng gió thổi TỪ
    this.speedKt = 8;
    this.turb = 0.2; // 0..1
    this.gust = new Vector3();
    this.vec = new Vector3();
    this.rates = new Vector3(); // nhiễu động góc (pitch, yaw, roll) rad/s
    this._n = [0, 0, 0, 0, 0, 0];
  }
  set(dirDeg, speedKt, turb) {
    this.dirDeg = dirDeg;
    this.speedKt = speedKt;
    this.turb = turb;
  }
  /** Tốc độ gió nền (m/s) ở độ cao agl (m), chưa có nhiễu động. */
  speedAt(agl) {
    const h = clamp(agl, 2, 12000);
    const shear = h < 300 ? Math.pow(h / 10, 0.14) : Math.pow(30, 0.14) * (1 + (h - 300) / 6000);
    return this.speedKt * KT * shear;
  }
  /** Gió nền dọc theo hướng course (rad), m/s; dương là gió xuôi. */
  along(agl, course) {
    return -Math.cos(this.dirDeg * DEG - course) * this.speedAt(agl);
  }
  /** Góc phải quay mũi vào gió (rad, cộng vào course) để đường bay trùng hướng course. */
  crab(agl, course, tas) {
    return -Math.asin(clamp((Math.sin(this.dirDeg * DEG + Math.PI - course) * this.speedAt(agl)) / Math.max(tas, 60), -0.4, 0.4));
  }
  /** agl: mét trên mặt đất. Trả về vector gió (m/s, chiều thổi TỚI) trong hệ thế giới. */
  update(dt, agl, tas) {
    const h = clamp(agl, 2, 12000);
    const sp = this.speedAt(agl);
    const to = (this.dirDeg + 180) * DEG;
    this.vec.set(Math.sin(to) * sp, 0, -Math.cos(to) * sp);
    const L = clamp(h, 60, 500);
    const a = clamp((dt * Math.max(tas, 20)) / L, 0, 1);
    const s = this.turb * (1.2 + 0.09 * this.speedKt) * (h < 8 ? 0.25 : 1);
    for (let i = 0; i < 6; i++) {
      const g = Math.sqrt(2 * a) * (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      this._n[i] += -a * this._n[i] + g;
    }
    this.gust.set(this._n[0] * s, this._n[1] * s * 0.6, this._n[2] * s);
    this.rates.set(this._n[3], this._n[4], this._n[5]).multiplyScalar(this.turb * 0.012);
    return this.vec.add(this.gust);
  }
}
