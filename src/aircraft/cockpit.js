import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CG_FROM_NOSE, AXIS_Y } from '../sim/a320data.js';
import { DEG, lerp } from '../sim/units.js';
import { canvas, canvasTex } from '../gfx/textures.js';
import { rng } from '../gfx/noise.js';
import { fusProfile } from './a320.js';
import { WINDOWS } from './livery.js';
import { drawPFD, drawND, drawEWD, drawSD, drawFCU } from './displays.js';

const Z = (s) => s - CG_FROM_NOSE,
  Y = (y) => y + AXIS_Y;
export const EYE = { capt: new THREE.Vector3(-0.53, Y(1.12), Z(3.5)), fo: new THREE.Vector3(0.53, Y(1.12), Z(3.5)) };

const surf = (s, phi, inset) => {
  const p = fusProfile(s),
    yc = (p.top + p.bot) / 2,
    h = (p.top - p.bot) / 2;
  return [Math.sin(phi) * (p.w - inset), Y(yc + Math.cos(phi) * (h - inset)), Z(s)];
};

/** Buồng lái trong hệ toạ độ thân máy bay, vẽ ở cảnh riêng. */
export class Cockpit {
  constructor() {
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.04, 60);
    this.hits = []; // điều khiển bấm được
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, ...o });
    this.m = {
      shell: std({ color: 0xa4afb5 }),
      panel: std({ color: 0x75889a }),
      dark: std({ color: 0x14171a, roughness: 0.6 }),
      black: std({ color: 0x08090a, roughness: 0.9 }),
      glare: std({ color: 0x1d2226, roughness: 1 }),
      metal: std({ color: 0xa9afb4, roughness: 0.35, metalness: 0.8 }),
      white: std({ color: 0xd8dcde }),
      seat: std({ color: 0x2e4a63, roughness: 0.95 }),
      fleece: std({ color: 0xb9a98c, roughness: 1 }),
      yellow: std({ color: 0xc8a020 }),
      red: std({ color: 0xa31c14 }),
      keys: std({ color: 0x5b6670 }),
    };
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 14 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.006;
    this._sun = { x: NaN, y: NaN, z: NaN, frame: -999 };
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x554f48, 1);
    this.flood = new THREE.PointLight(0xffd9a8, 0, 4, 1.6);
    this.flood.position.set(0, Y(1.45), Z(3.3));
    this.scene.add(this.sun, this.sun.target, this.hemi, this.flood);
    this.sun.target.position.set(0, Y(0.9), Z(3));
    this.labels = [];
    this.screens = [];
    this.screenScale = 1;
    this.build();
  }

  /** Đánh dấu shadow map buồng lái cần vẽ lại ở khung hình kế tiếp. */
  invalidateShadow() {
    this._sun.x = NaN;
    this.sun.shadow.needsUpdate = true;
  }

  /** Đánh dấu toàn bộ màn hình buồng lái cần vẽ lại ở khung hình hiển thị kế tiếp. */
  invalidateScreens() {
    for (const s of this.screens) {
      s.force = true;
      s.next = 0;
      s.lastKey = null;
    }
  }

  /** Cập nhật ánh sáng mặt trời và chỉ vẽ lại shadow map buồng lái khi góc nắng đổi đáng kể. */
  updateSun(localDir, color, { frame = 0, force = false, minGap = 2 } = {}) {
    this.sun.color.copy(color);
    const s = this._sun,
      dx = localDir.x - s.x,
      dy = localDir.y - s.y,
      dz = localDir.z - s.z;
    const mustNow = force || Number.isNaN(s.x);
    const moved = dx * dx + dy * dy + dz * dz > 0.015 * 0.015;
    if (!mustNow && (!moved || frame - s.frame < minGap)) return false;
    this.sun.position.copy(this.sun.target.position).addScaledVector(localDir, 7);
    this.sun.updateMatrixWorld();
    this.sun.shadow.needsUpdate = true;
    s.x = localDir.x;
    s.y = localDir.y;
    s.z = localDir.z;
    s.frame = frame;
    return true;
  }

  /** Cập nhật bóng đổ và độ phân giải màn hình buồng lái theo cấu hình đồ họa. */
  setQuality(q, maxAniso = 16) {
    const sz = q.ckptShadow || 1024,
      nextRadius = q.shadowRadius ?? 2;
    let shadowDirty = false;
    if (this.sun.shadow.mapSize.x !== sz) {
      this.sun.shadow.mapSize.set(sz, sz);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      shadowDirty = true;
    }
    if (this.sun.shadow.radius !== nextRadius) {
      this.sun.shadow.radius = nextRadius;
      shadowDirty = true;
    }
    if (shadowDirty) this.invalidateShadow();
    const scale = q.ckptScale || 1;
    const screenAniso = Math.min(q.aniso || 4, 4, maxAniso);
    if (scale !== this.screenScale) {
      this.screenScale = scale;
      for (const s of this.screens) {
        s.c.width = Math.round(s.pw * scale);
        s.c.height = Math.round(s.ph * scale);
        const nextTex = canvasTex(s.c, { aniso: screenAniso });
        s.t.dispose();
        s.t = nextTex;
        s.mat.map = nextTex;
        s.mat.needsUpdate = true;
      }
      this.invalidateScreens();
    } else {
      for (const s of this.screens) {
        if (s.t.anisotropy !== screenAniso) {
          s.t.anisotropy = screenAniso;
          s.t.needsUpdate = true;
        }
      }
    }
  }

  add(g, m, { cast = true, parent = this.scene } = {}) {
    const o = new THREE.Mesh(g, m);
    o.castShadow = cast;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }
  /** Hộp: kích thước w,h,d; tâm x, y (so trục thân), s (trạm); nghiêng rx. */
  box(w, h, d, x, y, s, m, rx = 0, parent, cast = true) {
    const o = this.add(new THREE.BoxGeometry(w, h, d), m, { parent, cast });
    o.position.set(x, Y(y), Z(s));
    o.rotation.x = rx;
    return o;
  }
  hit(mesh, name, act) {
    mesh.userData.hit = { name, act };
    this.hits.push(mesh);
    return mesh;
  }

  build() {
    const M = this.m;
    // ---------- Vỏ buồng lái khoét kính ----------
    const S0 = 1.35,
      S1 = 5.3,
      PH = 108 * DEG,
      TW = 2048,
      [c, g] = canvas(TW);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, TW, TW);
    g.fillStyle = '#000';
    for (const side of [1, -1])
      for (const w of WINDOWS) {
        g.beginPath();
        w.forEach(([s, a], i) =>
          g[i ? 'lineTo' : 'moveTo'](((s - S0) / (S1 - S0)) * TW, (1 - (side * a * DEG + PH) / (2 * PH)) * TW),
        );
        g.closePath();
        g.fill();
      }
    const alpha = canvasTex(c, { srgb: false, aniso: 8 });
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x9aa6ad,
      roughness: 0.85,
      alphaMap: alpha,
      alphaTest: 0.5,
      side: THREE.FrontSide,
    });
    shellMat.shadowSide = THREE.DoubleSide;
    {
      const pos = [],
        uv = [],
        idx = [],
        A = 36,
        B = 56,
        inset = 0.062;
      for (let i = 0; i <= A; i++)
        for (let j = 0; j <= B; j++) {
          const s = lerp(S0, S1, i / A),
            ph = lerp(-PH, PH, j / B);
          pos.push(...surf(s, ph, inset));
          uv.push(i / A, j / B);
          if (i < A && j < B) {
            const a = i * (B + 1) + j;
            idx.push(a, a + 1, a + B + 1, a + 1, a + B + 2, a + B + 1);
          }
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      this.add(geo, shellMat, { cast: true });
    }
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0x4a535a,
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    {
      const jPos = [],
        jIdx = [],
        N = 6;
      for (const side of [1, -1]) {
        for (const w of WINDOWS) {
          for (let e = 0; e < w.length; e++) {
            const [s0, a0] = w[e],
              [s1, a1] = w[(e + 1) % w.length],
              base = jPos.length / 3;
            for (let k = 0; k <= N; k++) {
              const t = k / N,
                s = lerp(s0, s1, t),
                a = side * lerp(a0, a1, t) * DEG;
              jPos.push(...surf(s, a, 0.01), ...surf(s, a, 0.065));
              if (k < N) {
                const p = base + k * 2;
                jIdx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
              }
            }
          }
        }
      }
      const jGeo = new THREE.BufferGeometry();
      jGeo.setAttribute('position', new THREE.Float32BufferAttribute(jPos, 3));
      jGeo.setIndex(jIdx);
      jGeo.computeVertexNormals();
      this.add(jGeo, edgeMat, { cast: true });
    }
    // sàn, vách sau, thành dưới
    this.box(3.6, 0.04, 4, 0, -0.58, 3.5, M.dark);
    this.box(3.8, 2.8, 0.05, 0, 0.6, 5.1, M.shell);
    const door = this.box(0.7, 1.8, 0.03, 0, 0.35, 5.06, M.panel);
    door.receiveShadow = true;
    for (const x of [-1, 1]) {
      const w = this.box(0.06, 1.3, 2.9, x * 1.42, 0.0, 3.6, M.panel);
      w.rotation.z = x * 0.08;
      this.box(0.34, 0.62, 1.5, x * 1.2, -0.08, 3.2, M.panel);
      this.box(0.34, 0.03, 1.5, x * 1.2, 0.24, 3.2, M.dark, 0, undefined, false);
    }
    this.box(2.9, 1.5, 0.05, 0, -0.1, 1.9, M.black);

    // ---------- Tấm che chói ----------
    const prof = [
      [1.78, 0.5, 1.2],
      [2.0, 0.66, 1.34],
      [2.25, 0.765, 1.44],
      [2.5, 0.81, 1.5],
      [2.66, 0.815, 1.52],
      [2.715, 0.79, 1.52],
      [2.72, 0.73, 1.52],
    ];
    {
      const pos = [],
        idx = [],
        N = 28;
      prof.forEach(([s, y, w], i) => {
        for (let j = 0; j <= N; j++) {
          const u = (j / N) * 2 - 1,
            bulge = 0.05 * Math.max(0, 1 - Math.abs(Math.abs(u) * 1.15 - 0.6) * 3);
          pos.push(u * w, Y(y - 0.07 * Math.pow(Math.abs(u), 4) + bulge * 0.3), Z(s + 0.16 * u * u));
          if (i < prof.length - 1 && j < N) {
            const a = i * (N + 1) + j;
            idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
          }
        }
      });
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      q.setIndex(idx);
      q.computeVertexNormals();
      M.glare.side = THREE.DoubleSide;
      this.add(q, M.glare);
    }

    // ---------- FCU ----------
    this.box(0.7, 0.125, 0.1, 0, 0.74, 2.7, M.panel);
    const FZ = 2.752;
    this.fcu = this.screen(
      1024,
      128,
      0.5,
      0.047,
      0,
      0.782,
      FZ,
      0,
      (q, st) => drawFCU(q, st.ac, st.ap),
      0.1,
      null,
      null,
      (st) => `${Math.round(st.ap.sel.spd)}|${Math.round(st.ap.sel.hdg)}|${Math.round(st.ap.sel.alt)}|${st.ap.mode.vert === 'VS' ? st.ap.sel.vs : '-'}`,
    );
    const knob = (x, name, act, r = 0.015) => {
      const o = this.add(new THREE.CylinderGeometry(r, r * 1.12, 0.026, 20).rotateX(Math.PI / 2), M.dark, { cast: false });
      o.position.set(x, Y(0.717), Z(FZ + 0.012));
      const mk = this.add(new THREE.BoxGeometry(0.0025, r * 1.8, 0.002), M.white, { parent: o, cast: false });
      mk.position.z = 0.0135;
      this.hit(o, name, act);
      return o;
    };
    this.knobs = {
      spd: knob(-0.196, 'SPD: lăn chuột để chỉnh tốc độ', 'spd'),
      hdg: knob(-0.09, 'HDG: lăn chuột để chỉnh hướng', 'hdg'),
      alt: knob(0.073, 'ALT: lăn chuột để chỉnh độ cao', 'alt'),
      vs: knob(0.192, 'V/S: lăn chuột để chỉnh tốc độ lên xuống', 'vs'),
    };
    const btn = (x, y, lab, name, act, lit) => {
      const o = this.add(new THREE.BoxGeometry(0.03, 0.021, 0.012), M.dark, { cast: false });
      o.position.set(x, Y(y), Z(FZ + 0.004));
      const [cv, q] = canvas(96, 64),
        t = canvasTex(cv, { aniso: 4 }),
        mat = new THREE.MeshBasicMaterial({ map: t });
      const f = this.add(new THREE.PlaneGeometry(0.028, 0.019), mat, { parent: o, cast: false });
      f.position.z = 0.0065;
      let last = null;
      this.labels.push({
        mat,
        draw: (st) => {
          const on = !!lit(st);
          if (on === last) return;
          last = on;
          q.fillStyle = '#191c1f';
          q.fillRect(0, 0, 96, 64);
          q.fillStyle = '#e8ebed';
          q.font = 'bold 25px Arial';
          q.textAlign = 'center';
          q.fillText(lab, 48, 26);
          q.fillStyle = on ? '#2dff62' : '#22302a';
          for (const k of [0, 1, 2]) q.fillRect(22 + k * 19, 42, 13, 8);
          t.needsUpdate = true;
        },
      });
      this.hit(o, name, act);
      return o;
    };
    btn(-0.03, 0.731, 'AP1', 'Tự động lái (Z)', 'ap', (s) => s.ap.engaged);
    btn(0.012, 0.731, 'AP2', 'Tự động lái (Z)', 'ap', () => false);
    btn(-0.009, 0.703, 'A/THR', 'Ga tự động (T)', 'athr', (s) => s.ap.athr);
    btn(-0.142, 0.703, 'LOC', 'Bắt LOC/ILS (I)', 'appr', (s) => s.ap.mode.lat === 'LOC' || s.ap.mode.armLoc);
    btn(0.14, 0.703, 'APPR', 'Tiếp cận ILS (I)', 'appr', (s) => s.ap.mode.vert === 'GS' || s.ap.mode.armGs);
    for (const x of [-0.62, 0.62]) {
      this.box(0.24, 0.1, 0.09, x, 0.735, 2.715, M.panel);
      for (const k of [-0.07, 0, 0.07]) {
        const o = this.add(new THREE.CylinderGeometry(0.013, 0.015, 0.022, 16).rotateX(Math.PI / 2), M.dark, { cast: false });
        o.position.set(x + k, Y(0.725), Z(2.77));
      }
    }
    // đèn cảnh báo chính
    this.warn = [];
    for (const [x, t, col] of [
      [-0.45, 'MASTER WARN', '#ff2a18'],
      [-0.45, 'MASTER CAUT', '#ffae1a'],
    ]) {
      const [cv, q] = canvas(128, 64);
      q.fillStyle = '#111';
      q.fillRect(0, 0, 128, 64);
      q.fillStyle = col;
      q.font = 'bold 22px Arial';
      q.textAlign = 'center';
      t.split(' ').forEach((w, i) => q.fillText(w, 64, 27 + i * 24));
      const mat = new THREE.MeshBasicMaterial({ map: canvasTex(cv) }),
        o = this.add(new THREE.PlaneGeometry(0.036, 0.02), mat, { cast: false });
      o.position.set(x, Y(col === '#ff2a18' ? 0.757 : 0.733), Z(2.755));
      this.warn.push(mat);
    }

    // ---------- Bảng đồng hồ chính ----------
    const TILT = -0.2,
      pn = new THREE.Group();
    pn.position.set(0, Y(0.495), Z(2.72));
    pn.rotation.x = TILT;
    this.scene.add(pn);
    this.panel = pn;
    const pb = this.add(new THREE.BoxGeometry(2.7, 0.56, 0.04), M.panel, { parent: pn });
    pb.position.set(0, -0.085, -0.022);
    const pfd = (q, s) => drawPFD(q, s.ac, s.ap),
      nd = (q, s) => drawND(q, s.ac, s.ap, s.wind, s.ndRange);
    const du = (x, y, sz, fn, rate, share) => {
      const b = this.add(new THREE.BoxGeometry(sz + 0.034, sz + 0.04, 0.022), M.dark, { parent: pn, cast: false });
      b.position.set(x, y, 0.004);
      return this.screen(512, 512, sz, sz, x, y, 0.0165, 0, fn, rate, pn, share);
    };
    const A = du(-0.7, 0.045, 0.196, pfd, 0.033),
      B = du(-0.462, 0.045, 0.196, nd, 0.11);
    du(0.7, 0.045, 0.196, pfd, 0, A);
    du(0.462, 0.045, 0.196, nd, 0, B);
    du(0, 0.115, 0.178, (q, s) => drawEWD(q, s.ac, s.msgs), 0.13);
    du(0, -0.112, 0.178, (q, s) => drawSD(q, s.ac), 0.18);
    this.tex = { pfd: A, nd: B };
    // đồng hồ dự phòng
    const isis = this.add(new THREE.BoxGeometry(0.11, 0.11, 0.02), M.dark, { parent: pn, cast: false });
    isis.position.set(-0.235, 0.1, 0.004);
    this.screen(
      256,
      256,
      0.085,
      0.085,
      -0.235,
      0.1,
      0.0145,
      0,
      (q, s) => {
        const d = s.ac.d;
        q.save();
        q.fillStyle = '#1c84c6';
        q.fillRect(0, 0, 256, 256);
        q.translate(128, 128);
        q.rotate(-d.phi);
        q.translate(0, (d.theta / DEG) * 4);
        q.fillStyle = '#8c5a24';
        q.fillRect(-300, 0, 600, 600);
        q.fillStyle = '#fff';
        q.fillRect(-300, -1, 600, 3);
        for (let p = -20; p <= 20; p += 10) q.fillRect(-24, -p * 4 - 1, 48, 2);
        q.restore();
        q.fillStyle = '#111';
        q.fillRect(0, 0, 50, 256);
        q.fillRect(200, 0, 56, 256);
        q.fillStyle = '#ffe21c';
        q.fillRect(88, 126, 28, 4);
        q.fillRect(140, 126, 28, 4);
        q.fillStyle = '#fff';
        q.font = 'bold 22px monospace';
        q.textAlign = 'center';
        q.fillText(Math.round(d.ias), 25, 135);
        q.fillText(Math.round(d.alt / 10) * 10, 228, 135);
      },
      0.14,
      pn,
    );
    // biển số đăng bạ & hãng bay dưới đồng hồ dự phòng
    {
      const regPlate = this.add(new THREE.BoxGeometry(0.11, 0.036, 0.008), M.dark, { parent: pn, cast: false });
      regPlate.position.set(-0.235, 0.014, 0.004);
      const [cv, q] = canvas(256, 76),
        tx = canvasTex(cv, { aniso: 8 }),
        mat = new THREE.MeshBasicMaterial({ map: tx });
      const f = this.add(new THREE.PlaneGeometry(0.104, 0.03), mat, { parent: regPlate, cast: false });
      f.position.z = 0.0045;
      let last = null;
      this.labels.push({
        mat,
        draw: (s) => {
          const liv = s.livery,
            key = liv ? `${liv.name}|${liv.reg}|${liv.style}` : '';
          if (key === last) return;
          last = key;
          q.fillStyle = '#12161a';
          q.fillRect(0, 0, 256, 76);
          q.strokeStyle = '#3e4b56';
          q.lineWidth = 2;
          q.strokeRect(2, 2, 252, 72);
          q.textAlign = 'center';
          q.fillStyle = liv?.style === 'lotus' ? '#d4aa5a' : '#58ccff';
          q.font = '700 16px "Be Vietnam Pro", "Segoe UI", Arial, sans-serif';
          q.fillText((liv?.name || '').toUpperCase(), 128, 25);
          q.fillStyle = '#f2f5f7';
          q.font = '700 28px "B612 Mono", Consolas, monospace';
          q.fillText(liv?.reg || '', 128, 58);
          tx.needsUpdate = true;
        },
      });
    }
    // cần càng
    const gp = this.add(new THREE.BoxGeometry(0.13, 0.3, 0.012), M.dark, { parent: pn, cast: false });
    gp.position.set(0.245, 0.06, 0.002);
    this.gearLever = new THREE.Group();
    this.gearLever.position.set(0.272, 0.03, 0.01);
    pn.add(this.gearLever);
    this.add(new THREE.CylinderGeometry(0.006, 0.006, 0.075, 8).rotateX(Math.PI / 2).translate(0, 0, 0.038), M.metal, {
      parent: this.gearLever,
      cast: false,
    });
    const gw = this.add(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 20).rotateZ(Math.PI / 2).translate(0, 0, 0.082), M.white, {
      parent: this.gearLever,
      cast: false,
    });
    this.hit(gw, 'Càng đáp (G)', 'gear');
    this.gearLamp = [];
    for (const k of [-1, 0, 1]) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x0a0a0a }),
        o = this.add(new THREE.PlaneGeometry(0.02, 0.014), mat, { parent: pn, cast: false });
      o.position.set(0.222 + k * 0.024, 0.185, 0.0095);
      this.gearLamp.push(mat);
    }
    const ab = (x, t, v) => {
      const o = this.add(new THREE.BoxGeometry(0.026, 0.02, 0.01), M.dark, { parent: pn, cast: false });
      o.position.set(x, 0.15, 0.012);
      const [cv, q] = canvas(96, 72),
        tx = canvasTex(cv),
        mat = new THREE.MeshBasicMaterial({ map: tx }),
        f = this.add(new THREE.PlaneGeometry(0.024, 0.018), mat, { parent: o, cast: false });
      f.position.z = 0.0055;
      let last = null;
      this.labels.push({
        mat,
        draw: (s) => {
          const on = s.ac.autobrake === v;
          if (on === last) return;
          last = on;
          q.fillStyle = '#17191c';
          q.fillRect(0, 0, 96, 72);
          q.fillStyle = '#dfe3e6';
          q.font = 'bold 27px Arial';
          q.textAlign = 'center';
          q.fillText(t, 48, 30);
          q.fillStyle = on ? '#39a7ff' : '#1d2a34';
          q.fillRect(18, 44, 60, 16);
          tx.needsUpdate = true;
        },
      });
      this.hit(o, 'Phanh tự động ' + t, 'abrk' + v);
    };
    ab(0.2, 'LO', 1);
    ab(0.232, 'MED', 2);
    ab(0.264, 'MAX', 3);

    this.pedestal();
    this.overhead();
    this.seats();
    this.sticks();
    // la bàn dự phòng + trụ giữa
    this.box(0.07, 0.06, 0.07, 0, 1.47, 2.78, M.dark, 0, undefined, false);
    this.finalizeStatic();
  }

  /** Gộp các khối tĩnh dùng chung vật liệu và khóa ma trận để giảm draw call trong buồng lái. */
  finalizeStatic() {
    this.scene.updateMatrixWorld(true);
    const dynamic = new Set([this.sun, this.sun.target]);
    for (const root of [this.gearLever, ...this.levers, this.flapL, this.spdL, this.park, ...this.trim, ...this.stick]) {
      root.traverse((c) => dynamic.add(c));
    }
    const protectedMeshes = new Set(this.hits);
    const matList = Object.values(this.m);
    const staticMats = new Set(matList);
    const groups = new Map();
    this.scene.traverse((o) => {
      if (!o.isMesh || dynamic.has(o) || protectedMeshes.has(o) || o.children.length > 0 || !staticMats.has(o.material)) return;
      const key = `${matList.indexOf(o.material)}|${o.castShadow ? 1 : 0}|${o.receiveShadow ? 1 : 0}`;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(o);
    });
    for (const meshes of groups.values()) {
      if (meshes.length < 2) continue;
      const first = meshes[0];
      const allIndexed = meshes.every((m) => !!m.geometry.index);
      const geos = meshes.map((m) => {
        const g = allIndexed ? m.geometry.clone() : m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
        g.applyMatrix4(m.matrixWorld);
        m.parent?.remove(m);
        m.geometry.dispose();
        return g;
      });
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (merged) {
        const batch = new THREE.Mesh(merged, first.material);
        batch.castShadow = first.castShadow;
        batch.receiveShadow = first.receiveShadow;
        this.scene.add(batch);
      }
    }
    this.scene.updateMatrixWorld(true);
    this.scene.traverse((o) => {
      if (o !== this.scene && !dynamic.has(o)) o.matrixAutoUpdate = false;
    });
  }

  /** Màn hình phát sáng vẽ bằng canvas. */
  screen(pw, ph, w, h, x, y, zs, rx, draw, every, parent = null, share = null, key = null) {
    let s = share;
    if (!s) {
      const [c, g] = canvas(pw, ph),
        t = canvasTex(c, { aniso: 4 });
      s = {
        c,
        g,
        t,
        pw,
        ph,
        mat: new THREE.MeshBasicMaterial({ map: t }),
        draw,
        every,
        key,
        next: 0,
        drawn: false,
        force: false,
        lastKey: null,
      };
      this.screens.push(s);
    }
    const o = this.add(new THREE.PlaneGeometry(w, h), s.mat, { cast: false, parent: parent || this.scene });
    o.position.set(x, parent ? y : Y(y), parent ? zs : Z(zs));
    o.rotation.x = rx;
    return s;
  }

  pedestal() {
    const M = this.m;
    this.box(0.5, 0.75, 1.2, 0, -0.26, 3.42, M.panel);
    const [c, g] = canvas(512, 1024),
      r = rng(7);
    g.fillStyle = '#7f92a3';
    g.fillRect(0, 0, 512, 1024);
    g.strokeStyle = '#2c363d';
    g.lineWidth = 4;
    const unit = (x, y, w, h, t) => {
      g.strokeRect(x, y, w, h);
      g.fillStyle = '#e6eaec';
      g.font = 'bold 15px Arial';
      g.textAlign = 'center';
      g.fillText(t, x + w / 2, y + 18);
    };
    for (const x of [8, 356]) {
      unit(x, 640, 148, 170, 'RMP');
      g.fillStyle = '#0d0f10';
      g.fillRect(x + 12, 668, 124, 34);
      g.fillStyle = '#ffb03a';
      g.font = 'bold 24px monospace';
      g.fillText('118.700', x + 74, 694);
      for (let i = 0; i < 8; i++) {
        g.fillStyle = '#1c2125';
        g.fillRect(x + 14 + (i % 4) * 32, 722 + Math.floor(i / 4) * 34, 24, 22);
      }
    }
    unit(170, 640, 172, 170, 'ENG MASTER');
    unit(8, 824, 148, 180, 'ACP');
    unit(356, 824, 148, 180, 'ACP');
    unit(170, 824, 172, 80, 'RUD TRIM');
    unit(170, 916, 172, 90, 'PARK BRK');
    for (const x of [8, 356])
      for (let i = 0; i < 12; i++) {
        g.fillStyle = '#14181b';
        g.beginPath();
        g.arc(x + 24 + (i % 4) * 33, 872 + Math.floor(i / 4) * 44, 11, 0, 7);
        g.fill();
        g.fillStyle = r() < 0.3 ? '#2cf06a' : '#3b474f';
        g.fillRect(x + 18 + (i % 4) * 33, 888 + Math.floor(i / 4) * 44, 12, 4);
      }
    g.fillStyle = '#e6eaec';
    g.font = 'bold 17px Arial';
    g.textAlign = 'center';
    ['0', '1', '2', '3', 'FULL'].forEach((t, i) => {
      g.fillText(t, 470, 250 + i * 84);
      g.fillStyle = '#cfd6da';
      g.fillRect(418, 244 + i * 84, 18, 3);
      g.fillStyle = '#e6eaec';
    });
    ['RET', '1/2', 'FULL'].forEach((t, i) => g.fillText(t, 42, 270 + i * 130));
    g.fillText('SPEED BRAKE', 66, 226);
    g.fillText('FLAPS', 450, 222);
    [
      ['TOGA', 236],
      ['FLX', 290],
      ['CL', 352],
      ['A/THR', 430],
      ['0', 560],
    ].forEach(([t, y]) => {
      g.fillText(t, 256, y);
    });
    g.fillStyle = '#14181b';
    for (const x of [196, 316]) g.fillRect(x - 8, 214, 16, 380);
    g.fillRect(96, 250, 10, 290);
    g.fillRect(400, 240, 10, 350);
    const t = canvasTex(c),
      top = this.add(
        new THREE.PlaneGeometry(0.5, 1.2),
        new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0 }),
        { cast: false },
      );
    top.rotation.x = -Math.PI / 2;
    top.position.set(0, Y(0.1165), Z(3.42));
    this.pedTop = top.material;
    // MCDU
    let mcdu = null;
    for (const x of [-0.135, 0.135]) {
      const b = this.box(0.16, 0.05, 0.2, x, 0.145, 2.93, M.dark, 0.42, undefined, false);
      mcdu = this.screen(
        256,
        200,
        0.118,
        0.09,
        0,
        0,
        0,
        0,
        (q, st) => {
          q.fillStyle = '#05070a';
          q.fillRect(0, 0, 256, 200);
          q.font = '15px monospace';
          q.textAlign = 'left';
          const w = (a, X, yy, c2) => {
            q.fillStyle = c2;
            q.fillText(a, X, yy);
          };
          const d = st.ac.d;
          w('TAKE OFF  RWY ' + (st.ap.runway?.name || '--'), 20, 18, '#fff');
          w('V1', 6, 42, '#fff');
          w(Math.round(d.v1), 6, 60, '#22d9f0');
          w('VR', 6, 82, '#fff');
          w(Math.round(d.vr), 6, 100, '#22d9f0');
          w('V2', 6, 122, '#fff');
          w(Math.round(d.v2), 6, 140, '#22d9f0');
          w('VAPP', 100, 42, '#fff');
          w(Math.round(d.vapp), 100, 60, '#1fe04a');
          w('GW', 100, 82, '#fff');
          w((st.ac.mass / 1000).toFixed(1) + 'T', 100, 100, '#1fe04a');
          w('GREEN DOT', 100, 122, '#fff');
          w(Math.round(d.greenDot), 100, 140, '#1fe04a');
          const site = st.ap.runway?.airport;
          if (site) w(`${site.icao} / ${site.iata}`, 6, 180, '#ff9d1c');
          if (st.livery?.reg) {
            q.textAlign = 'right';
            w(st.livery.reg, 250, 180, '#22d9f0');
            q.textAlign = 'left';
          }
        },
        0.5,
        b,
        mcdu,
        (st) =>
          `${st.ap.runway?.airport?.icao || ''}${st.ap.runway?.name || ''}|${Math.round(st.ac.d.v1)}|${Math.round(st.ac.d.vr)}|${Math.round(st.ac.d.v2)}|${Math.round(st.ac.d.vapp)}|${(st.ac.mass / 1000).toFixed(1)}|${Math.round(st.ac.d.greenDot)}|${st.livery?.reg || ''}`,
      );
      const o = b.children.at(-1);
      o.position.set(0, 0.026, -0.045);
      o.rotation.x = -Math.PI / 2;
      const ks = [];
      for (let i = 0; i < 24; i++)
        ks.push(
          new THREE.BoxGeometry(0.0125, 0.005, 0.0095).translate(
            -0.055 + (i % 8) * 0.0157,
            0.027,
            0.02 + Math.floor(i / 8) * 0.0165,
          ),
        );
      this.add(mergeGeometries(ks), M.keys, { parent: b, cast: false });
    }
    // cần ga
    this.levers = [];
    for (const x of [-0.058, 0.058]) {
      const p = new THREE.Group();
      p.position.set(x, Y(0.02), Z(3.31));
      this.scene.add(p);
      this.add(new THREE.BoxGeometry(0.016, 0.17, 0.03).translate(0, 0.13, 0), M.metal, { parent: p });
      const h = this.add(new THREE.BoxGeometry(0.052, 0.042, 0.05).translate(x > 0 ? 0.008 : -0.008, 0.225, 0), M.white, {
        parent: p,
      });
      this.hit(h, 'Cần ga (W / S hoặc lăn chuột)', 'thr');
      this.levers.push(p);
    }
    const pole = (x, s, m, name, act, w = 0.05) => {
      const p = new THREE.Group();
      p.position.set(x, Y(0.12), Z(s));
      this.scene.add(p);
      this.add(new THREE.BoxGeometry(0.012, 0.07, 0.012).translate(0, 0.035, 0), M.metal, { parent: p });
      const h = this.add(new THREE.BoxGeometry(w, 0.022, 0.028).translate(0, 0.078, 0), m, { parent: p });
      this.hit(h, name, act);
      return p;
    };
    this.flapL = pole(0.148, 3.1, M.white, 'Cánh tà (F / V hoặc lăn chuột)', 'flaps');
    this.spdL = pole(-0.152, 3.12, M.white, 'Phanh gió (K)', 'spoiler');
    this.park = pole(0, 3.955, M.red, 'Phanh tay (N)', 'park', 0.03);
    this.trim = [];
    for (const x of [-0.108, 0.108]) {
      const o = this.add(new THREE.CylinderGeometry(0.1, 0.1, 0.018, 28).rotateZ(Math.PI / 2), M.dark, { cast: false });
      o.position.set(x, Y(0.06), Z(3.2));
      this.add(new THREE.BoxGeometry(0.0195, 0.2, 0.006), M.white, { parent: o, cast: false });
      this.trim.push(o);
    }
  }

  overhead() {
    const [c, g] = canvas(1024, 1024),
      r = rng(21),
      T = [
        'ADIRS',
        'FLT CTL',
        'EVAC',
        'ELEC',
        'HYD',
        'FUEL',
        'FIRE',
        'AIR COND',
        'ANTI ICE',
        'CABIN PRESS',
        'EXT LT',
        'APU',
        'INT LT',
        'SIGNS',
        'CALLS',
        'WIPER',
      ];
    g.fillStyle = '#8496a5';
    g.fillRect(0, 0, 1024, 1024);
    const [ec, eg] = canvas(1024, 1024);
    eg.fillStyle = '#000';
    eg.fillRect(0, 0, 1024, 1024);
    let i = 0;
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 3; x++) {
        const X = 14 + x * 336,
          Yy = 14 + y * 126,
          w = 322,
          h = 116;
        g.strokeStyle = '#2d373e';
        g.lineWidth = 3;
        g.strokeRect(X, Yy, w, h);
        for (const q of [g, eg]) {
          q.fillStyle = '#e8ecee';
          q.font = 'bold 17px Arial';
          q.textAlign = 'center';
          q.fillText(T[(i++ >> 1) & 15], X + w / 2, Yy + 19);
        }
        const n = 5 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          const bx = X + 18 + (k * (w - 24)) / n;
          if (r() < 0.65) {
            g.fillStyle = '#15191c';
            g.fillRect(bx, Yy + 36, 32, 32);
            if (r() < 0.1) {
              const col = r() < 0.5 ? '#39a7ff' : '#2cf06a';
              g.fillStyle = col;
              g.fillRect(bx + 4, Yy + 54, 24, 8);
              eg.fillStyle = col;
              eg.fillRect(bx + 4, Yy + 54, 24, 8);
            }
          } else {
            g.fillStyle = '#14181b';
            g.beginPath();
            g.arc(bx + 16, Yy + 54, 16, 0, 7);
            g.fill();
            g.fillStyle = '#d7dcdf';
            g.fillRect(bx + 14, Yy + 38, 4, 18);
          }
          for (const q of [g, eg]) {
            q.fillStyle = '#c4cbd0';
            q.fillRect(bx, Yy + 84, 30, 4);
          }
        }
      }
    this.ohMat = new THREE.MeshStandardMaterial({
      map: canvasTex(c),
      emissive: 0xffffff,
      emissiveMap: canvasTex(ec),
      emissiveIntensity: 0,
      roughness: 0.7,
    });
    const o = this.add(new THREE.PlaneGeometry(0.86, 1.0), this.ohMat, { cast: false });
    o.position.set(0, Y(1.6), Z(3.55));
    o.rotation.x = Math.PI / 2 + 0.17;
    this.box(0.92, 0.05, 1.06, 0, 1.635, 3.55, this.m.panel, 0.17);
  }

  seats() {
    const M = this.m;
    for (const x of [-0.53, 0.53]) {
      this.box(0.5, 0.12, 0.5, x, -0.02, 3.62, M.seat);
      this.box(0.48, 0.78, 0.12, x, 0.4, 3.98, M.seat, 0.16);
      this.box(0.28, 0.2, 0.1, x, 0.9, 4.07, M.fleece, 0.16);
      this.box(0.12, 0.5, 0.12, x, -0.33, 3.7, M.dark);
      for (const k of [-1, 1]) this.box(0.05, 0.05, 0.34, x + k * 0.27, 0.22, 3.72, M.dark, 0, undefined, false);
    }
    for (const x of [-0.53, 0.53]) for (const k of [-0.11, 0.11]) this.box(0.1, 0.18, 0.03, x + k, -0.32, 2.62, M.metal, -0.5, undefined, false);
  }

  sticks() {
    this.stick = [];
    for (const x of [-1.06, 1.06]) {
      const p = new THREE.Group();
      p.position.set(x, Y(0.255), Z(3.08));
      this.scene.add(p);
      this.add(new THREE.CylinderGeometry(0.03, 0.055, 0.035, 18).translate(0, 0.018, 0), this.m.black, { parent: p });
      const gr = new THREE.LatheGeometry(
        [
          [0.001, 0.03],
          [0.014, 0.03],
          [0.016, 0.06],
          [0.021, 0.09],
          [0.018, 0.12],
          [0.021, 0.145],
          [0.017, 0.165],
          [0.001, 0.172],
        ].map(([a, b]) => new THREE.Vector2(a, b)),
        16,
      );
      this.add(gr, this.m.dark, { parent: p });
      this.add(
        new THREE.CylinderGeometry(0.0055, 0.0055, 0.006, 10).rotateX(Math.PI / 2).translate(x < 0 ? 0.006 : -0.006, 0.15, 0.019),
        this.m.red,
        { parent: p },
      );
      this.stick.push(p);
    }
  }

  /** st: { ac, ap, wind, msgs, ndRange, livery }, lum: hệ số bù phơi sáng cho màn hình */
  update(st, dt, time, lum, night, visible) {
    if (!visible) return;
    const { ac, ap } = st;
    for (const l of this.labels) {
      l.draw(st);
      l.mat.color.setScalar(lum * 0.5);
    }
    const renderScreen = (s, keyVal) => {
      s.g.setTransform(this.screenScale, 0, 0, this.screenScale, 0, 0);
      s.draw(s.g, st);
      s.t.needsUpdate = true;
      s.drawn = true;
      s.force = false;
      s.next = time + s.every;
      if (s.key) s.lastKey = keyVal !== undefined ? keyVal : s.key(st);
    };
    let best = null,
      bestScore = -1,
      bestKey;
    for (const s of this.screens) {
      s.mat.color.setScalar(lum * 0.92);
      if (!s.drawn || s.force) {
        renderScreen(s);
        continue;
      }
      if (time < s.next) continue;
      let keyVal;
      if (s.key) {
        keyVal = s.key(st);
        if (keyVal === s.lastKey) {
          s.next = time + s.every;
          continue;
        }
      }
      const score = time - s.next + (s.key ? 1 : 0);
      if (score > bestScore) {
        best = s;
        bestScore = score;
        bestKey = keyVal;
      }
    }
    if (best) renderScreen(best, bestKey);
    const blink = time % 0.6 < 0.35;
    this.warn[0].color.setScalar(st.master === 2 && blink ? lum * 1.6 : 0.03);
    this.warn[1].color.setScalar(st.master === 1 ? lum * 1.4 : 0.03);
    const th = lerp(-0.52, 0.5, ac.lever) - (ac.revLever > 0 ? 0.28 * ac.revLever : 0);
    for (const l of this.levers) l.rotation.x = -th;
    this.flapL.position.z = lerp(this.flapL.position.z, Z(3.12 + ac.flapLever * 0.098), Math.min(1, dt * 9));
    const sp = ac.spoilerLever;
    this.spdL.position.z = lerp(this.spdL.position.z, Z(3.12 + sp * 0.3), Math.min(1, dt * 8));
    this.spdL.position.y = Y(ac.spoilerArmed ? 0.145 : 0.12);
    this.park.rotation.y = ac.parkBrake ? 1.2 : 0;
    for (const t of this.trim) t.rotation.x = -ac.surf.ths * 30;
    const gl = ac.gearDown ? -0.05 : 0.07;
    this.gearLever.position.y = lerp(this.gearLever.position.y, gl, Math.min(1, dt * 8));
    const gc = ac.gearPos >= 0.99 ? [0.1, 1, 0.25] : ac.gearPos <= 0.01 ? [0.02, 0.02, 0.02] : [1, 0.12, 0.06];
    for (const m of this.gearLamp) m.color.setRGB(...gc).multiplyScalar(lum);
    const ip = ap.engaged ? 0 : ac.input.pitch,
      ir = ap.engaged ? 0 : ac.input.roll;
    for (const s of this.stick) {
      s.rotation.x = ip * 0.28;
      s.rotation.z = -ir * 0.32;
    }
    this.ohMat.emissiveIntensity = 0.1 * lum + night * 0.22;
    this.pedTop.emissiveIntensity = night * 0.05;
    this.flood.intensity = night * 0.1;
  }
}
