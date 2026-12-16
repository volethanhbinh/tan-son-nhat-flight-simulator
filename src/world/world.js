import * as THREE from 'three';
import { U } from '../gfx/atmosphere.js';
import { makeDetailNoise } from '../gfx/textures.js';
import { makeWeatherMap } from '../gfx/noise.js';
import { loadCity, buildCity, ObstacleGrid } from './city.js';
import { buildGround, buildRoads, buildWater, makeCityLightMap } from './ground.js';
import { buildAirport, LightSet, streetLamps } from './airport.js';

const DATA = import.meta.env.BASE_URL + 'data/';

function loadTexture(url, aniso) {
  return new Promise((ok, fail) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = aniso;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        ok(t);
      },
      undefined,
      () => fail(new Error('Không tải được ảnh vệ tinh')),
    );
  });
}

/** Thế giới tĩnh: mặt đất, thành phố, sân bay, đèn. */
export class World {
  constructor() {
    this.group = new THREE.Group();
    this.detailU = { value: null };
    this.timeU = U.uTime;
    this.obstacles = new ObstacleGrid();
    this.paved = () => true;
    this.inAirport = () => true;
    this.frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
  }

  async load(progress) {
    // Nhường luồng cho giao diện; MessageChannel không bị trình duyệt bóp khi tab chạy nền như setTimeout
    let last = performance.now();
    const yieldFrame = () => {
      if (performance.now() - last < 24) return Promise.resolve();
      return new Promise((r) => {
        const c = new MessageChannel();
        c.port1.onmessage = () => {
          c.port1.close();
          last = performance.now();
          r();
        };
        c.port2.postMessage(0);
      });
    };
    const step = async (p, t) => {
      progress(p, t);
      await yieldFrame();
    };
    await step(0.04, 'Đang tải ảnh vệ tinh và bản đồ TP.HCM…');
    let done = 0;
    const tick = () => progress(0.04 + 0.09 * ++done, 'Đang tải ảnh vệ tinh và bản đồ TP.HCM…');
    const [near, far, city, ap] = await Promise.all([
      loadTexture(DATA + 'sat_near.jpg', 8).then((t) => (tick(), t)),
      loadTexture(DATA + 'sat_far.jpg', 8).then((t) => (tick(), t)),
      loadCity(DATA + 'city.binz').then((t) => (tick(), t)),
      fetch(DATA + 'airport.json')
        .then((r) => r.json())
        .then((t) => (tick(), t)),
    ]);
    this.airport = ap;
    this.satNear = near;
    this.satFar = far;
    await step(0.42, 'Đang tạo kết cấu bề mặt…');
    this.detailU.value = makeDetailNoise();
    U.uWeather.value = makeWeatherMap();
    this.ground = buildGround(this, near, far);
    this.group.add(this.ground);
    this.group.add(buildWater(this, city, near));
    await step(0.52, 'Đang trải đường phố Sài Gòn…');
    this.roads = buildRoads(this, city);
    this.group.add(this.roads);
    makeCityLightMap(this.roadLists);
    await step(0.62, 'Đang xây hơn 300.000 ngôi nhà…');
    this.city = await buildCity(this, city, yieldFrame);
    this.group.add(this.city);
    await step(0.84, 'Đang dựng sân bay Tân Sơn Nhất…');
    this.homeStand =
      ap.stands.find((s) => s.kind === 'gate' && Math.abs(s.x - 1073) < 1 && Math.abs(s.z - 179.7) < 1) ||
      ap.stands.find((s) => s.kind === 'gate');
    this.airportGroup = buildAirport(this, ap);
    this.group.add(this.airportGroup);
    this.lampSet = new LightSet();
    streetLamps(this.roadLists, this.lampSet);
    this.lamps = this.lampSet.build();
    this.group.add(this.lamps);
    this.lightPts = this.lights.build();
    this.group.add(this.lightPts);
    this.group.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh) {
        o.matrixAutoUpdate = false;
        o.updateMatrix();
      }
    });
    if (this.windsock) this.windsock.matrixAutoUpdate = true;
    this.roadLists = null;
  }

  /** Ẩn/hiện theo khoảng cách. */
  update(cam, q, wind, heightPx) {
    const p = cam.position;
    this.ground.position.set(p.x, 0, p.z);
    this.ground.updateMatrix();
    const far = Math.max(1, p.y / 900),
      hs = q.houses,
      ts = q.trees;
    for (const h of this.houseLod) {
      const d = Math.hypot(h.cx - p.x, h.cz - p.z, p.y * 0.8);
      h.near.visible = d < Math.min(q.nearHouses || 1500, hs);
      h.far.visible = !h.near.visible && d < hs * Math.min(1.35, far);
    }
    for (const t of this.treeLod) t.m.visible = Math.hypot(t.cx - p.x, t.cz - p.z, p.y * 0.8) < ts;
    for (const g of [this.roads, this.city])
      for (const m of g.children) {
        const md = m.userData.maxDist;
        if (!md) continue;
        const s = m.geometry.boundingSphere;
        if (s) m.visible = Math.hypot(s.center.x - p.x, s.center.z - p.z) - s.radius < md;
      }
    const night = U.uNight.value > 0.03;
    this.lamps.visible = night;
    this.lamps.material.uniforms.uH.value = this.lightPts.material.uniforms.uH.value =
      heightPx / (2 * Math.tan((cam.fov * Math.PI) / 360));
    if (this.windsock) {
      const a = Math.atan2(-wind.vec.z, wind.vec.x),
        s = Math.min(1, Math.hypot(wind.vec.x, wind.vec.z) / 8);
      this.windsock.rotation.set(0, a, -(1 - s) * 1.25 + Math.sin(U.uTime.value * 5) * 0.05, 'YXZ');
    }
  }
}
