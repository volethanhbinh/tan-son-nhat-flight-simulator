import * as THREE from 'three';
import { patch } from '../gfx/atmosphere.js';
import { ORDER, layer, RibbonBuilder } from './ground.js';

const WIDTH = 1.1; // m

/** Vạch xanh dẫn lăn và vạch dừng trên mặt sân. Nằm trong nhóm cảnh sân bay nên tự đúng khi dời gốc. */
export class GuideLine {
  constructor() {
    const mat = (c) => layer(new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    this.line = new THREE.Mesh(new THREE.BufferGeometry(), mat(0x12d655));
    this.stop = new THREE.Mesh(new THREE.PlaneGeometry(26, 1.6).rotateX(-Math.PI / 2), mat(0xff2a1a));
    this.line.renderOrder = ORDER.rubber + 2;
    this.stop.renderOrder = ORDER.rubber + 3;
    for (const m of [this.line, this.stop]) {
      m.frustumCulled = false;
      m.visible = false;
    }
    this.route = null;
  }
  clear() {
    this.route = null;
    this.line.visible = this.stop.visible = false;
    this.line.removeFromParent();
    this.stop.removeFromParent();
  }
  /** group: nhóm cảnh của sân bay có đường lăn này. */
  update(group, nav, hold) {
    if (!nav) {
      if (this.route) this.clear();
      return;
    }
    if (this.route !== nav.route) {
      this.route = nav.route;
      const rb = new RibbonBuilder();
      rb.add(nav.route.pts, WIDTH);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(rb.pos, 3));
      g.setIndex(rb.idx);
      this.line.geometry.dispose();
      this.line.geometry = g;
      this.line.visible = true;
    }
    if (this.line.parent !== group) group.add(this.line, this.stop);
    // phần đã đi qua thì xóa
    const from = Math.max(0, nav.route.seg(nav.s) - 1) * 6;
    this.line.geometry.setDrawRange(from, Infinity);
    this.stop.visible = !!hold;
    if (hold) {
      const [x, z] = nav.route.at(hold.s + 14); // mũi máy bay ở phía trước trọng tâm
      this.stop.position.set(x, 0, z);
      this.stop.rotation.y = -nav.route.heading(hold.s + 14);
    }
  }
}

/** Xe đẩy lùi đơn giản, đứng trước càng mũi. */
export function buildTug() {
  const g = new THREE.Group(),
    mat = (color, rough = 0.6) => patch(new THREE.MeshStandardMaterial({ color, roughness: rough }), { key: 'tug' }),
    body = mat(0xe8b21a),
    dark = mat(0x1b1f24, 0.9),
    box = (w, h, d, x, y, z, m) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      o.castShadow = true;
      g.add(o);
    };
  box(2.5, 0.75, 5.2, 0, 0.75, -4.6, body);
  box(1.9, 0.75, 1.3, 0, 1.45, -6.1, dark);
  box(0.16, 0.16, 2.6, 0, 0.5, -1.1, dark); // cần kéo
  for (const x of [-1.15, 1.15])
    for (const z of [-3, -6.2]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.42, 18).rotateZ(Math.PI / 2), dark);
      w.position.set(x, 0.5, z);
      g.add(w);
    }
  g.visible = false;
  return g;
}
