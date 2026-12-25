import * as THREE from 'three';
import { U } from '../gfx/atmosphere.js';
import { makeDetailNoise, canvas, canvasTex } from '../gfx/textures.js';
import { makeWeatherMap } from '../gfx/noise.js';
import { Airport } from './airports.js';
import { loadCity, emptyCity, buildCity, ObstacleGrid } from './city.js';
import { buildGround, buildRoads, buildWater, buildSea, makeCityLightMap, placeCountry, COUNTRY } from './ground.js';
import { buildAirport, LightSet, streetLamps } from './airport.js';
import { Relief, setReliefMode, isWideTexture } from './relief.js';
import { loadDem } from './terrain.js';
import { loadWater } from './water.js';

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

/** Nền đất trơn cho sân bay chưa có ảnh vệ tinh. */
function plainTexture() {
  const [c, g] = canvas(16);
  g.fillStyle = '#5d6b3c';
  g.fillRect(0, 0, 16, 16);
  return canvasTex(c, { aniso: 1 });
}
/** Tải ảnh nền cả nước một lần, chỉ khi cần tới (bay chặng hoặc bay xa sân bay). */
let countryJob = null;
export const loadCountry = () =>
  (countryJob ||= loadTexture(`${import.meta.env.BASE_URL}data/VN/sat.jpg`, 8)
    .then((t) => {
      COUNTRY.tex.value = t;
      COUNTRY.on.value = 1;
      return t;
    })
    .catch(() => {
      countryJob = null; // thiếu ảnh nền vẫn bay được, lần sau thử lại
      return null;
    }));
/** Tải độ cao mặt đất cả nước một lần. Trả về false nếu tải hỏng: vẫn bay được, mặt đất ở xa thì phẳng. */
let demJob = null;
export const loadCountryDem = (terrain) =>
  (demJob ||= loadDem(`${import.meta.env.BASE_URL}data/VN/dem.binz`)
    .then((g) => (terrain.setCountry(g), true))
    .catch(() => {
      demJob = null;
      return false;
    }));
/** Tải hồ lớn và viền biển cả nước một lần. Trả về false nếu tải hỏng: khi đó chỉ có nước quanh sân bay. */
let waterJob = null;
export const loadCountryWater = (water) =>
  (waterJob ||= loadWater(`${import.meta.env.BASE_URL}data/VN/water.binz`)
    .then((d) => (water.setCountry(d), true))
    .catch(() => {
      waterJob = null;
      return false;
    }));
const shared = {}; // kết cấu giống nhau ở mọi sân bay
const _p = new THREE.Vector3();
const globals = new Set(Object.values(U));
const isGlobal = (u) => globals.has(u);
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * Cảnh quanh một sân bay: mặt đất, thành phố, sân bay, đèn.
 * Mọi hình học nằm trong hệ riêng của sân bay (local); cả nhóm được dịch theo site.off khi dời gốc.
 * site: Airport mang toạ độ theo gốc hiện hành.
 */
export class World {
  /** terrain: độ cao mặt đất dùng chung của cả phiên chơi. */
  constructor(site, terrain, water = null) {
    this.site = site;
    this.terrain = terrain;
    this.water = water; // mặt nước dùng chung, để vật lý biết đâu là sông, hồ, biển
    /** Độ cao mặt đất theo hệ riêng của sân bay, dùng khi dựng cảnh; null: phẳng. */
    this.yAt = null;
    this.relief = null;
    this.local = new Airport(site.rec);
    this.group = new THREE.Group();
    const rw = this.local.runways[0];
    /** Hướng chung của sân bay, cho vân bê tông và mái nhà ga. */
    this.dirU = { value: new THREE.Vector2(r6(rw.dir.x), r6(rw.dir.z)) };
    /** Chỗ đứng nhìn của góc máy đài chỉ huy. Không có đài thì đứng cạnh giữa đường băng. */
    this.towerLocal = new THREE.Vector3(
      (rw.a.x + rw.b.x) / 2 - rw.dir.z * 350,
      40,
      (rw.a.z + rw.b.z) / 2 + rw.dir.x * 350,
    );
    this.towerPos = this.towerLocal.clone();
    this.detailU = { value: null };
    this.timeU = U.uTime;
    this.obstacles = new ObstacleGrid();
    this.paved = () => true;
    this.inAirport = () => true;
  }

  // Ba hàm dưới nhận toạ độ theo gốc hiện hành.
  /** Độ cao mặt đất. */
  groundAt(x, z) {
    return this.terrain.heightAt(x, z);
  }
  /** Chiều cao nhà cửa so với mặt đất. */
  heightAt(x, z) {
    const { off } = this.site;
    return this.obstacles.at(x - off.x, z - off.z);
  }
  /** Có phải mặt đường cứng của sân bay này không. */
  pavedAt(x, z) {
    const { off } = this.site;
    return this.paved(x - off.x, z - off.z);
  }
  /** Đặt cảnh theo gốc toạ độ hiện hành. */
  relocate(frame) {
    const { off } = this.site;
    placeCountry(frame, off);
    this.group.position.set(off.x, off.y, off.z);
    U.uBase.value.copy(this.group.position);
    this.towerPos.copy(this.towerLocal).add(this.group.position);
    this.terrain.place(frame);
    this.relief?.relocate();
  }
  /** Vẽ mặt đất phẳng hay có đồi núi, theo trạng thái của terrain. Phần đồi núi chỉ dựng khi cần tới. */
  syncRelief() {
    const { on } = this.terrain;
    if (on && !this.relief) {
      this.relief = new Relief(this, this.satNear, this.satFar);
      this.group.add(this.relief.group);
    }
    this.relief?.relocate();
    if (this.relief) this.relief.group.visible = on;
    this.ground.visible = !on;
    setReliefMode(on);
  }

  /** Dùng cảnh này làm cảnh đang hiện: bản đồ đèn trong shader là của riêng từng sân bay. */
  activate() {
    U.uLightMap.value = this.lightMap;
    U.uCityMap.value = this.cityMap;
  }
  /** Giải phóng bộ nhớ đồ hoạ khi đã bay khỏi. Kết cấu dùng chung được giữ lại. */
  dispose() {
    const keep = new Set([shared.detail, COUNTRY.tex.value, U.uWeather.value]),
      seen = new Set(),
      drop = (o) => {
        if (!o?.dispose || seen.has(o) || keep.has(o) || isWideTexture(o)) return;
        seen.add(o);
        o.dispose();
      };
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      drop(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        for (const v of Object.values(m)) if (v?.isTexture) drop(v);
        for (const u of Object.values(m.ownUniforms || m.uniforms || {})) if (u?.value?.isTexture && !isGlobal(u)) drop(u.value);
        drop(m);
      }
    });
    for (const t of [this.satNear, this.satFar, this.lightMap, this.cityMap]) drop(t);
    this.relief?.dispose();
    this.relief = null;
    this.group.clear();
    this.obstacles = new ObstacleGrid();
    this.airport = this.city = this.houseLod = this.treeLod = null;
    this.disposed = true;
  }

  async load(progress) {
    const { site } = this,
      { sat, city: hasCity, dem } = site.rec.scenery,
      DATA = site.rec.dataUrl || `${import.meta.env.BASE_URL}data/${site.icao}/`;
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
    await step(0.04, `Đang tải ảnh vệ tinh và bản đồ ${site.city}…`);
    let done = 0;
    const tick = () => progress(0.04 + 0.09 * ++done, `Đang tải ảnh vệ tinh và bản đồ ${site.city}…`);
    const [near, far, city, ap] = await Promise.all([
      (sat ? loadTexture(DATA + 'sat_near.jpg', 8) : Promise.resolve(plainTexture())).then((t) => (tick(), t)),
      (sat ? loadTexture(DATA + 'sat_far.jpg', 8) : Promise.resolve(plainTexture())).then((t) => (tick(), t)),
      (hasCity ? loadCity(DATA + 'city.binz') : Promise.resolve(emptyCity())).then((t) => (tick(), t)),
      fetch(DATA + 'airport.json')
        .then((r) => r.json())
        .then((t) => (tick(), t)),
      dem ? loadDem(DATA + 'dem.binz').then((g) => this.terrain.setNear(site.icao, g)) : null,
      dem ? loadCountryDem(this.terrain) : null,
    ]);
    this.water?.setNear(site, city);
    if (dem) this.yAt = (x, z) => this.terrain.localAt(site.icao, x, z);
    this.airport = ap;
    this.satNear = near;
    this.satFar = far;
    await step(0.42, 'Đang tạo kết cấu bề mặt…');
    this.detailU.value = shared.detail ||= makeDetailNoise();
    U.uWeather.value ||= makeWeatherMap();
    this.ground = buildGround(this, near, far);
    this.group.add(this.ground);
    this.group.add(buildSea(this, city, near, far));
    this.group.add(buildWater(this, city, near));
    await step(0.52, `Đang trải đường phố ${site.area}…`);
    this.roads = buildRoads(this, city);
    this.group.add(this.roads);
    this.cityMap = makeCityLightMap(this.roadLists);
    const houses = city.bldHead.length / 2 + city.housePos.length / 2,
      unit = 10 ** Math.floor(Math.log10(houses || 1));
    await step(0.62, `Đang xây hơn ${(Math.floor(houses / unit) * unit).toLocaleString('vi-VN')} ngôi nhà…`);
    this.city = await buildCity(this, city, yieldFrame);
    this.group.add(this.city);
    await step(0.84, `Đang dựng sân bay ${site.name}…`);
    const [hx, hz] = site.rec.homeStand || [];
    this.homeStand =
      ap.stands.find((s) => s.kind === 'gate' && Math.abs(s.x - hx) < 1 && Math.abs(s.z - hz) < 1) ||
      ap.stands.find((s) => s.kind === 'gate');
    this.airportGroup = buildAirport(this, ap);
    this.group.add(this.airportGroup);
    this.lampSet = new LightSet();
    streetLamps(this.roadLists, this.lampSet, this.yAt);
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
    const { off } = this.site,
      p = _p.copy(cam.position);
    p.x -= off.x;
    p.z -= off.z;
    if (this.terrain.on && this.relief) {
      this.relief.setDetail(q.terrain || 16);
      this.relief.update(cam, p.x, p.z);
      p.y -= this.groundAt(cam.position.x, cam.position.z);
    } else {
      this.ground.position.set(p.x, -off.y, p.z);
      this.ground.updateMatrix();
    }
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
