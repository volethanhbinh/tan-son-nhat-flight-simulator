import * as THREE from 'three';
import { parkedParts } from '../aircraft/a320.js';
import { clamp, lerp, smoothstep } from '../sim/units.js';

const V = 70,
  VT = 22,
  CYCLE = 265,
  UT = (V - VT) / 1.9; // m/s, giây

/** Một máy bay khác hạ cánh đều đặn xuống đường băng song song. */
export class Traffic {
  constructor() {
    this.group = new THREE.Group();
    for (const { geo, mat } of parkedParts('main')) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      this.group.add(m);
    }
    this.group.visible = false;
    this.t = 0;
    this.rw = null;
  }
  /** active: đầu đường băng người chơi đang dùng. Sân bay chỉ có một đường băng thì không có máy bay này. */
  start(active) {
    this.rw = active.airport.ends.find((r) => r.name.slice(0, 2) === active.name.slice(0, 2) && r !== active) || null;
    this.t = 60;
    this.group.visible = false;
  }
  update(dt) {
    if (!this.rw) return;
    this.t = (this.t + dt) % CYCLE;
    const T0 = 10500 / V,
      t = this.t,
      r = this.rw,
      g = this.group;
    let along, h, pitch;
    if (t < T0) {
      along = 320 - (T0 - t) * V;
      h = Math.max(0, -along + 320) * Math.tan(0.0524);
      const f = smoothstep(26, 0, h);
      h = h * lerp(1, 0.9, f);
      pitch = 0.045 + f * 0.05;
    } else {
      const u = t - T0;
      along = 320 + V * u - 0.95 * Math.min(u, UT) ** 2 - Math.max(0, u - UT) * (V - VT);
      h = 0;
      pitch = lerp(0.095, 0, clamp(u / 4, 0, 1));
    }
    g.visible = along > -12500 && along < r.length - 60;
    g.position.set(r.thr.x + r.dir.x * along, r.y + h + 3.38, r.thr.z + r.dir.z * along);
    g.rotation.set(pitch, -r.course, 0, 'YXZ');
  }
}
