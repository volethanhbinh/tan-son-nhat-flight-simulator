import * as THREE from 'three';
import { Atmosphere, U } from '../gfx/atmosphere.js';
import { Pipeline, QUALITY } from '../gfx/pipeline.js';
import { Smoke, Rain } from '../gfx/effects.js';
import { World, loadCountry, loadCountryDem, loadCountryWater } from '../world/world.js';
import { Terrain } from '../world/terrain.js';
import { Taws } from '../sim/taws.js';
import { planRoute } from '../world/routes.js';
import { Warp } from './warp.js';
import records from '../data/airports.json' with { type: 'json' };
import { Airports } from '../world/airports.js';
import { Space } from '../world/geo.js';
import { TaxiNet } from '../world/taxi.js';
import { GuideLine, buildTug } from '../world/guide.js';
import { fuelPlan } from '../sim/fuel.js';
import { A320Model, parkedAircraft } from '../aircraft/a320.js';
import { LIVERIES } from '../aircraft/livery.js';
import { Cockpit, EYE } from '../aircraft/cockpit.js';
import { Aircraft } from '../sim/aircraft.js';
import { Autopilot } from '../sim/autopilot.js';
import { unstable } from '../sim/fma.js';
import { Wind } from '../sim/wind.js';
import { Audio } from '../audio/audio.js';
import { Input } from '../ui/input.js';
import { UI } from '../ui/ui.js';
import { Coach, gradeLanding } from './coach.js';
import { Water } from '../world/water.js';
import { Lakes } from '../world/lakes.js';
import { Wake } from '../gfx/wake.js';
import { gradeDitch } from '../sim/ditch.js';
import { buildAtc } from './atc.js';
import { FullFlight } from './flow.js';
import { Traffic } from './traffic.js';
import { Recorder } from './recorder.js';
import { Replay } from './replay.js';
import { WEATHER, MISSIONS, MODES, CAMERAS } from './config.js';
import { CG_FROM_NOSE, AXIS_Y } from '../sim/a320data.js';
import { DEG, RAD, KT, FT, FPM, NM, clamp, lerp, smoothstep, wrapPi } from '../sim/units.js';

const DT = 1 / 120;
const NO_TAWS = { ahead: null, terrain: 0, low: false, sink: false };
const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _c = new THREE.Color(),
  _q = new THREE.Quaternion(),
  _e = new THREE.Euler(),
  UP = new THREE.Vector3(0, 1, 0);
const store = {
  get(k, d) {
    try {
      return JSON.parse(localStorage.getItem('tsn.' + k)) ?? d;
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('tsn.' + k, JSON.stringify(v));
    } catch {
      /* bộ nhớ bị chặn */
    }
  },
};

export class Game {
  /** airport: mã ICAO muốn mở; extra: hồ sơ sân bay thêm vào khi thử nghiệm. */
  constructor(canvas, { airport = null, extra = [] } = {}) {
    this.canvas = canvas;
    this.state = 'loading';
    this.time = 0;
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setPixelRatio(1);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(55, 1, 1, 250000);
    this.atmo = new Atmosphere(r);
    this.pipe = new Pipeline(r);
    this.wind = new Wind();
    this.scene.add(this.atmo.dome, this.atmo.sun, this.atmo.sun.target, this.atmo.sun2, this.atmo.sun2.target);
    this.audio = new Audio();
    this.smoke = new Smoke();
    this.wake = new Wake();
    this.rain = new Rain();
    this.guide = new GuideLine();
    this.tug = buildTug();
    this.scene.add(this.wake.group, this.smoke.pts, this.rain.lines, this.tug);
    this.opt = {
      mission: 'takeoff',
      mode: 'guide',
      livery: 'hcmut',
      airport: records[0].icao,
      runway: '',
      dest: '',
      destRunway: '',
      weather: 'scattered',
      approach: 'ils',
      hour: 9,
      wind: 8,
      wdir: 240,
      quality: this.guessQuality(),
      ...store.get('opt', {}),
    };
    if (!LIVERIES[this.opt.livery]) this.opt.livery = 'hcmut';
    if (!MODES[this.opt.mode]) this.opt.mode = 'guide';
    if (!QUALITY[this.opt.quality]) this.opt.quality = 'medium';
    if (!WEATHER[this.opt.weather]) this.opt.weather = 'scattered';
    this.airports = new Airports([...records, ...extra]);
    this.site = this.airports.get(airport) || this.airports.get(this.opt.airport) || this.airports.list[0];
    this.opt.airport = this.site.icao;
    this.space = new Space(this.airports, this.site);
    this.terrain = new Terrain(this.airports);
    this.terrain.place(this.space.frame);
    this.taws = new Taws();
    this.water = new Water(this.terrain);
    this.lakes = null; // hồ lớn ở xa sân bay, có khi dữ liệu cả nước đã tải
    this.lakesT = 0;
    this.world = new World(this.site, this.terrain, this.water);
    this.fixOptions();
    this.warp = new Warp();
    if (!MISSIONS.some((m) => m.id === this.opt.mission)) this.opt.mission = 'takeoff';
    this.best = store.get('best', null);
    this.coach = new Coach();
    this.rec = new Recorder();
    this.replay = new Replay(this);
    this.view = 'chase';
    this.look = { yaw: 0, pitch: 0, zoom: 1, idle: 0 };
    this.lights = { nav: 1, strobe: 1, beacon: 1, land: 0, taxi: 0 };
    this.dyn = 1;
    this.frameMs = 16;
    this.acc = 0;
    this.flash = 0;
    this.nextFlash = 6;
    /** Chuyến này bay chặng: cần địa hình cả nước. */
    this.wide = false;
    this.terrOnNd = false;
    this.msgs = { left: [], right: [] };
    this.ndRange = 10;
    this.vPos = new THREE.Vector3();
    this.vQuat = new THREE.Quaternion();
    this.pPos = new THREE.Vector3();
    this.pQuat = new THREE.Quaternion();
    this.camVel = new THREE.Vector3();
    this.pCam = new THREE.Vector3();
    this.head = new THREE.Vector3();
    this.ray = new THREE.Raycaster();
    this.ui = new UI(this);
    this.input = new Input(canvas, (c) => this.cmd(c));
    this.input.onClick = (e) => this.cockpitClick(e);
    this.input.onWheel = (e) => this.cockpitWheel(e);
    addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      if (this.state === 'fly') this.pause();
      else if (this.state === 'replay') this.replay.setPlaying(false);
    });
    this.last = performance.now();
  }

  guessQuality() {
    if (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 900) return 'low';
    const gl = this.renderer.getContext(),
      x = gl.getExtension('WEBGL_debug_renderer_info'),
      n = x ? String(gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|basic render|mali|adreno|powervr/i.test(n)) return 'low';
    if (/rtx|rx [5-9]\d{3}|apple m|arc a/i.test(n)) return 'high';
    return 'medium';
  }

  async load() {
    await Promise.all([
      this.world.load((p, t) => this.ui.loading(p * 0.9, t)),
      // phông phải sẵn sàng trước khi vẽ màn hình và sơn thân máy bay
      ...[
        '700 20px "B612 Mono"',
        '400 40px "Be Vietnam Pro"',
        '600 40px "Be Vietnam Pro"',
        '700 40px "Be Vietnam Pro"',
        '800 40px "Be Vietnam Pro"',
      ].map((f) => document.fonts?.load(f, 'HCMUT BK TP.HCM VN-HCMUT23 Phương Nam Air VN-A320').catch(() => {})),
    ]);
    this.showWorld(this.world);
    this.ui.loading(0.92, 'Đang lắp ráp chiếc A320…');
    await new Promise((r) => setTimeout(r, 0));
    this.env = {
      wind: this.wind,
      // sân bay khác chưa có cảnh thì chỉ có đường băng là mặt cứng
      paved: (x, z) => this.world.pavedAt(x, z) || this.onLead(x, z) || !!this.airports.onRunway(x, z, 3, this.world.site),
      obstacle: (x, z) => this.world.heightAt(x, z),
      ground: (x, z) => this.world.groundAt(x, z),
      water: (x, z) => this.water.at(x, z),
      elev: this.space.frame.elev,
      wet: 0,
    };
    this.ac = new Aircraft(this.env);
    this.ap = new Autopilot();
    this.ap.fd = true;
    this.ap.showIls = true;
    this.ac.ap = this.ap;
    this.model = new A320Model(this.opt.livery);
    this.scene.add(this.model.root, this.model.rig);
    this.ckpt = new Cockpit();
    this.dress(this.world);
    this.traffic = new Traffic();
    this.scene.add(this.traffic.group);
    this.setQuality(this.opt.quality);
    this.ui.loading(0.97, 'Đang biên dịch đồ họa…');
    await new Promise((r) => setTimeout(r, 0));
    this.ui.map.prepare(this.world); // chạy nền, không chặn màn hình chính
    await this.toMenu();
    this.frame(performance.now());
    this.ui.loading(1, 'Sẵn sàng');
    this.ui.loaded();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  /** Máy bay đỗ ở các bến của một sân bay. */
  dress(world) {
    const apart = [];
    for (const s of world.airport.stands)
      if (s.kind === 'gate' && apart.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 34)) apart.push(s);
    world.group.add(parkedAircraft(apart.filter((s, i) => s !== world.homeStand && i % 5 !== 2)));
  }
  /** Đặt một cảnh đã tải vào khung hình, thay cho cảnh cũ nếu có. */
  showWorld(world) {
    const old = this.world;
    this.world = world;
    world.activate();
    this.scene.add(world.group);
    world.relocate(this.space.frame);
    if (old !== world) {
      this.scene.remove(old.group);
      old.dispose();
    }
    this.syncTerrain(true);
  }
  /**
   * Bật địa hình khi cảnh đang hiện có dữ liệu độ cao, hoặc khi bay chặng và lưới cả nước đã tải xong.
   * Bay quanh Tân Sơn Nhất thì mặt đất phẳng như cũ. force: cảnh vừa đổi.
   */
  syncTerrain(force = false) {
    const { terrain: t, world, ac } = this,
      on = !!world.yAt || (this.wide && !!t.country);
    if (on !== t.on) {
      // mặt đất dưới máy bay không được nhảy khi đang bay thấp
      if (!force && on && this.state === 'fly') {
        t.on = true;
        const y = t.heightAt(ac.pos.x, ac.pos.z);
        t.on = false;
        if (Math.abs(y) > 0.01 && ac.pos.y - y < 1500) return;
      }
      t.on = on;
      force = true;
    }
    if (force) world.syncRelief();
  }

  // ---------- Cảnh theo chặng ----------
  /** Đang ở giữa đường thì tải cảnh sân bay đầu kia; tải xong và đã xa sân bay cũ thì thay cảnh. */
  streamWorld() {
    const { plan } = this.ap;
    if (!plan || this.state !== 'fly') return;
    const back = this.world.site === plan.to,
      dest = back ? plan.from : plan.to,
      { pos } = this.ac,
      far = (a) => Math.hypot(pos.x - a.off.x, pos.z - a.off.z),
      a = far(this.world.site),
      b = far(dest);
    if (!this.nextWorld) {
      if (back ? b > 120000 || b > a : !plan.arriving || (b > 350000 && a < 130000)) return;
      const w = (this.nextWorld = new World(dest, this.terrain, this.water));
      w.ready = false;
      w.load(() => {})
        .then(async () => {
          if (this.nextWorld !== w) return w.dispose(); // chuyến bay đã kết thúc trong lúc tải
          this.dress(w);
          this.tuneTextures(w.group, [w.satNear, w.satFar]);
          await this.warmUp(w);
          if (this.nextWorld !== w) return w.dispose();
          w.ready = true;
        })
        .catch((e) => {
          console.error(e);
          if (this.nextWorld === w) {
            this.nextWorld = null;
            this.retryAt = this.flightT + 30;
            this.ui.note(`Chưa tải được cảnh ${dest.name}, sẽ thử lại`);
          }
        });
      return;
    }
    // hai bên đều ngoài vùng ảnh 100 km thì không ai thấy lúc thay cảnh; chặng ngắn thì thay ở giữa đường
    if (this.nextWorld.ready && (a > 115000 || b < a)) {
      const w = this.nextWorld;
      this.nextWorld = null;
      this.showWorld(w);
      this.flow?.setArrival(this.taxiSide(w));
      this.atmo.invalidateWideShadow(!!this.pipe.q.wide);
      this.ui.map.prepare(w);
      this.traffic.start(this.ap.runway);
      this.cut = true;
    }
  }
  /** Biên dịch shader và nạp ảnh trước, mỗi khung hình một ảnh, để lúc thay cảnh không khựng. */
  async warmUp(w) {
    const tick = () => new Promise((r) => setTimeout(r, 30));
    for (const t of [w.satNear, w.satFar, w.lightMap, w.cityMap]) {
      this.renderer.initTexture(t);
      await tick();
    }
    await this.renderer.compileAsync(w.group, this.cam, this.scene).catch(() => {});
  }
  /** Bỏ cảnh đang tải dở của chuyến trước. */
  dropNext() {
    const w = this.nextWorld;
    this.nextWorld = null;
    if (w?.ready) w.dispose();
  }
  /** Bảo đảm cảnh đang hiện là của sân bay site; phải tải thì hiện màn hình chờ. Trả về false nếu tải hỏng. */
  async ensureWorld(site) {
    this.dropNext();
    if (this.world.site === site) return true;
    this.state = 'loading';
    this.input.enabled = false;
    this.audio.suspend();
    this.ui.busy(true);
    const w = new World(site, this.terrain, this.water);
    try {
      await w.load((p, t) => this.ui.loading(p, t));
      this.dress(w);
      this.tuneTextures(w.group, [w.satNear, w.satFar]);
      this.space.start(site);
      this.showWorld(w);
      this.ui.map.prepare(w);
      return true;
    } catch (e) {
      console.error(e);
      this.ui.fail(`Không tải được cảnh ${site.name}. Kiểm tra kết nối mạng rồi tải lại trang.`);
      return false;
    } finally {
      if (this.world === w) this.ui.busy(false);
    }
  }

  setQuality(id) {
    this.opt.quality = id;
    const q = QUALITY[id];
    this.dyn = 1;
    this.slow = 0;
    this.trial = null;
    this.pipe.setQuality(q);
    const { sun, sun2 } = this.atmo;
    const maxTex = this.renderer.capabilities.maxTextureSize || 4096;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const [l, R, sz, far, nb] of [
      [sun, 34, Math.min(q.shadow, maxTex), 1600, 0.04],
      [sun2, 1300, Math.min(q.wideShadow || 2048, maxTex), 6500, 1.2],
    ]) {
      l.castShadow = true;
      l.shadow.mapSize.set(sz, sz);
      l.shadow.map?.dispose();
      l.shadow.map = null;
      Object.assign(l.shadow.camera, { left: -R, right: R, bottom: -R, top: R, near: 5, far });
      l.shadow.camera.updateProjectionMatrix();
      l.shadow.bias = -0.0005;
      l.shadow.normalBias = nb;
      l.shadow.radius = q.shadowRadius ?? 2;
    }
    sun2.visible = q.wide;
    sun2.shadow.autoUpdate = false;
    this.atmo.invalidateWideShadow(q.wide);
    this.tuneTextures(this.scene, [this.world?.detailU?.value, this.world?.satNear, this.world?.satFar]);
    if (this.ckpt) this.tuneTextures(this.ckpt.scene);
    this.ckpt?.setQuality(q, maxAniso);
    this.save();
  }
  /** Đặt mức lọc ảnh (anisotropy) theo chất lượng đang chọn. */
  tuneTextures(root, extra = []) {
    const aniso = Math.min(this.pipe.q.aniso || 8, this.renderer.capabilities.getMaxAnisotropy()),
      seen = new Set();
    const bumpTex = (t) => {
      if (!t || !t.isTexture || seen.has(t) || t.isRenderTargetTexture || t.isDepthTexture || t.isData3DTexture) return;
      seen.add(t);
      if (t.anisotropy !== aniso) {
        t.anisotropy = aniso;
        t.needsUpdate = true;
      }
    };
    const scanMat = (m) => {
      if (!m) return;
      bumpTex(m.map);
      bumpTex(m.roughnessMap);
      bumpTex(m.emissiveMap);
      if (m.userData?.uniforms) for (const u of Object.values(m.userData.uniforms)) bumpTex(u?.value);
    };
    root.traverse((o) => {
      if (!o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) scanMat(m);
    });
    extra.forEach(bumpTex);
  }
  /** Đường băng, sân bay đến và bài bay phải hợp với sân bay đang chọn. */
  fixOptions() {
    const o = this.opt;
    if (!this.site.end(o.runway)) o.runway = this.site.defaultEnd.name;
    let d = this.airports.get(o.dest);
    if (!d || d === this.site) d = this.airports.other(this.site);
    this.dest = d;
    o.dest = d?.icao || '';
    if (d && !d.end(o.destRunway)) o.destRunway = d.defaultEnd.name;
    if (!d && (o.mission === 'route' || o.mission === 'full')) o.mission = 'takeoff';
  }
  setDest(icao) {
    this.opt.dest = icao;
    this.fixOptions();
    this.save();
    this.ui.buildSite();
  }
  /** Đổi sân bay đi: tải cảnh mới ngay trong trang. */
  async openAirport(icao) {
    if (icao === this.site.icao || this.state !== 'menu') return;
    // chọn trúng sân bay đến thì đổi chỗ hai sân bay
    if (this.opt.dest === icao) this.opt.dest = this.site.icao;
    this.site = this.airports.get(icao);
    this.opt.airport = icao;
    this.fixOptions();
    this.save();
    const u = new URL(location.href);
    if (u.searchParams.has('airport')) {
      u.searchParams.set('airport', icao);
      history.replaceState(null, '', u);
    }
    this.ui.buildSite();
    await this.toMenu();
  }
  setLivery(id) {
    if (!LIVERIES[id]) return;
    this.opt.livery = id;
    this.model?.setLivery(id);
    this.ckpt?.invalidateScreens();
    if (this.model && this.pipe?.q) {
      const aniso = Math.min(this.pipe.q.aniso || 8, this.renderer.capabilities.getMaxAnisotropy());
      for (const m of Object.values(this.model.mats))
        for (const q of Array.isArray(m) ? m : [m])
          for (const t of [q?.map, q?.roughnessMap])
            if (t?.isTexture && t.anisotropy !== aniso) {
              t.anisotropy = aniso;
              t.needsUpdate = true;
            }
    }
    this.save();
  }
  save() {
    store.set('opt', this.opt);
  }

  applyWeather() {
    const w = { ...WEATHER[this.opt.weather] };
    this.weather = w;
    this.env.wet = w.wet;
    this.atmo.hour = this.opt.hour;
    this.atmo.setWeather(w);
    this.wind.set(this.opt.wdir, this.opt.wind, w.turb + this.opt.wind * 0.004);
    U.uCloudOff.value.set(3200, 1500);
  }

  // ---------- Trạng thái ----------
  async toMenu() {
    if (!(await this.ensureWorld(this.site))) return;
    this.state = 'menu';
    this.dropFlow();
    this.applyWeather();
    this.goHome();
    const s = this.site.defaultEnd;
    this.ac.ap = this.ap;
    this.ap.reset();
    this.ap.fd = this.ap.showIls = true;
    this.ap.setRunway(s);
    this.ac.place({ x: s.thr.x + s.dir.x * 520, z: s.thr.z + s.dir.z * 520, hdg: s.hdgDeg });
    this.ac.parkBrake = true;
    this.lights.land = 0;
    this.syncView(true);
    this.traffic.start(s);
    this.smoke.clear();
    this.input.enabled = false;
    this.audio.suspend();
    this.ui.state('menu');
    this.ui.syncMenu();
  }

  /** Đưa gốc toạ độ về sân bay đang chọn trước khi đặt lại mọi thứ. */
  goHome() {
    this.space.start(this.site);
    this.wide = false;
    this.env.elev = this.space.frame.elev;
    this.world.relocate(this.space.frame);
    this.syncTerrain();
    this.atmo.setPlace(this.space.frame.lat0, this.space.frame.lon0);
    U.uSkyOff.value.set(0, 0);
    this.ui.map.relocate();
  }
  /** Gốc toạ độ vừa được dời theo máy bay: mọi thứ còn giữ toạ độ cũ phải đổi theo. */
  onShift(shift) {
    const { ac } = this;
    for (const v of [ac.pos, this.pPos, this.vPos, this.pCam, this.flybyPos]) if (v) shift.move(v);
    this.env.elev = this.space.frame.elev;
    for (const o of [U.uCloudOff.value, U.uSkyOff.value]) o.set(o.x - shift.dx, o.y - shift.dz);
    for (const o of [this.ap, this.rec, this.smoke, this.wake, this.rain, this.pipe, this.ui.map]) o.onShift(shift);
    this.world.relocate(this.space.frame);
    this.atmo.setPlace(this.space.frame.lat0, this.space.frame.lon0);
    this.atmo.invalidateWideShadow(!!this.pipe.q.wide);
    this.traffic.update(0);
    ac.computeDerived();
    this.ap.computeIls(ac);
  }

  // ---------- Chuyến đầy đủ ----------
  /** Mạng đường lăn và bến nhà của một cảnh đã tải. */
  taxiSide(world) {
    return { net: new TaxiNet(world.airport, world.local), stand: world.homeStand };
  }
  /** Chuyến đầy đủ: vạch vào bến cũng là mặt cứng (OSM có dải hở giữa sân đỗ và đường lăn). */
  onLead(x, z) {
    const { site } = this.world,
      s = this.flow && (site === this.flow.plan.from ? this.flow.dep : this.flow.arr);
    return !!s && s.net.onLead(x - site.off.x, z - site.off.z);
  }
  dropFlow() {
    this.flow = null;
    this.ac.sys = null;
    this.guide.clear();
    this.tug.visible = false;
    Object.assign(this.lights, { nav: 1, strobe: 1, beacon: 1 });
  }
  makePlan() {
    return planRoute(this.site, this.dest, this.site.end(this.opt.runway), this.dest.end(this.opt.destRunway)).place(this.space.frame);
  }
  /** Hiện tờ kế hoạch bay; người chơi đồng ý thì startFull(). */
  async dispatch() {
    if (this.state !== 'menu') await this.toMenu();
    if (this.state !== 'menu') return;
    const plan = this.makePlan();
    this.ui.flight.dispatch({
      plan,
      fuel: fuelPlan(plan, this.airports.list),
      mode: this.opt.mode,
      callsign: (LIVERIES[this.opt.livery] || LIVERIES.hcmut).callsign,
    });
  }
  startFull({ block, mode }) {
    return this.startFlight({ block, mode });
  }
  /** Traffic đang chiếm đường băng rw (sắp hạ cánh hoặc còn lăn trên băng). */
  runwayBusy(rw) {
    const { rw: t, t: at } = this.traffic;
    return !!t && rw.names.includes(t.name) && at > 78 && at < 192;
  }
  flowEvents() {
    const { flow: f, ui, audio } = this;
    for (const e of f.events.splice(0)) {
      if (e.t === 'radio') {
        audio.say(e.en, { radio: true, pilot: e.who === 'pilot' });
        ui.caption(`${e.who === 'pilot' ? 'Bạn' : e.unit}: “${e.vi}”`, 8);
        ui.flight.message(e);
      } else if (e.t === 'fault') {
        audio.warn();
        ui.note(`${e.heavy ? 'Lỗi nặng' : 'Lỗi'}: ${e.text}`);
      } else if (e.t === 'phase') audio.chime();
      else if (e.t === 'push-done') {
        audio.thump(0.4);
        ui.note('Đẩy lùi xong, xe đẩy đã rời đi');
      } else if (e.t === 'reroute') ui.note('Đã tính lại đường lăn');
      else if (e.t === 'vacated') ui.note('Đã rời đường băng');
      else if (e.t === 'sys' && e.id === 'apu-ready') audio.chime();
      else if (e.t === 'end') return this.endFull();
    }
  }
  endFull() {
    const r = this.flow.report();
    this.showResult(() => this.ui.flight.report(r, this.result));
  }

  /** go: { block, mode } khi vào chuyến đầy đủ từ tờ kế hoạch bay. */
  async startFlight(go = null) {
    if (this.opt.mission === 'full' && !go) return this.dispatch();
    if (!(await this.ensureWorld(this.site))) return;
    this.dropFlow();
    const m = MISSIONS.find((q) => q.id === this.opt.mission);
    this.mission = m.id;
    if (m.set) Object.assign(this.opt, m.set);
    this.save();
    this.goHome();
    this.applyWeather();
    this.audio.start();
    this.audio.resume();
    const ac = this.ac,
      ap = this.ap,
      site = this.site,
      rw = site.end(this.opt.runway);
    ap.reset();
    ap.fd = ap.showIls = true;
    ap.wantRnp = this.opt.approach === 'rnp';
    ap.setRunway(rw);
    ap.sel.hdg = Math.round(rw.hdgDeg);
    this.warp.reset();
    this.taws.reset();
    this.terrOnNd = false;
    this.retryAt = 0;
    this.landCall = false;
    this.smoke.clear();
    this.wake.clear();
    this.ditched = false;
    this.ui.map.reset();
    this.rec.reset();
    this.result = null;
    this.push = false;
    this.pushed = 0;
    ac.clock = this.opt.hour;
    ac.brakeTemp = 45;
    ac.landed = false;
    const land = () => {
      const D = 8 * NM,
        h = (D + rw.gsOffset) * Math.tan(3 * DEG),
        gam = -3 * DEG,
        agl = h + 3.6 - this.env.ground(rw.thr.x - rw.dir.x * D, rw.thr.z - rw.dir.z * D); // dốc ILS tính từ mặt sân
      ac.place({
        x: rw.thr.x - rw.dir.x * D,
        z: rw.thr.z - rw.dir.z * D,
        agl,
        hdg: rw.hdgDeg,
        ias: 168,
        gamma: gam,
        flaps: 2,
        gear: false,
        fuel: 4200,
      });
      // mũi hướng vào gió để quỹ đạo trùng tim
      const w = this.wind.vec,
        cr = w.x * rw.right.x + w.z * rw.right.z,
        crab = Math.asin(clamp(cr / Math.max(ac.d.tas, 60), -0.4, 0.4));
      ac.place({
        x: ac.pos.x,
        z: ac.pos.z,
        agl,
        hdg: rw.hdgDeg - crab * RAD,
        ias: 168,
        gamma: gam,
        flaps: 2,
        gear: false,
        fuel: 4200,
      });
      ac.lever = 0.06;
      ap.sel.alt = site.level(3000);
      ap.toggleAthr(ac);
      ap.leverOut = 0.06;
      this.manageSpeed();
      ap.toggleApproach(); // Flight Director dẫn theo ILS ngay từ đầu
    };
    switch (m.id) {
      case 'takeoff':
        ac.place({ x: rw.start.x + rw.dir.x * 42, z: rw.start.z + rw.dir.z * 42, hdg: rw.hdgDeg, flaps: 1, fuel: 8200 });
        ac.parkBrake = true;
        ap.sel.alt = site.level(4000);
        ap.sel.spd = Math.round(ac.d.v2 + 10);
        break;
      case 'route':
        ac.place({ x: rw.start.x + rw.dir.x * 42, z: rw.start.z + rw.dir.z * 42, hdg: rw.hdgDeg, flaps: 1, fuel: 8200 });
        ac.parkBrake = true;
        ap.sel.spd = Math.round(ac.d.v2 + 10);
        ap.setPlan(this.makePlan());
        loadCountry();
        loadCountryDem(this.terrain);
        this.wide = true;
        break;
      case 'full': {
        const dep = this.taxiSide(this.world),
          { off } = site,
          s = dep.net.stopPoint(dep.stand),
          plan = this.makePlan();
        ac.place({ x: s.x + off.x, z: s.z + off.z, hdg: s.hdg * RAD, fuel: go.block });
        this.flow = new FullFlight({
          ac,
          ap,
          plan,
          mode: go.mode,
          dep,
          lights: this.lights,
          fuel: fuelPlan(plan, this.airports.list),
          livery: this.opt.livery,
          wdir: this.opt.wdir,
          wind: this.opt.wind,
          busy: (r) => this.runwayBusy(r),
        });
        ap.sel.spd = 150;
        this.ui.flight.start();
        loadCountry();
        loadCountryDem(this.terrain);
        this.wide = true;
        break;
      }
      case 'taxi': {
        const s = this.world.homeStand;
        ac.place({ x: s.x - Math.sin(s.hdg) * 12, z: s.z + Math.cos(s.hdg) * 12, hdg: s.hdg * RAD, fuel: 8200 });
        ac.parkBrake = true;
        ap.sel.alt = site.level(4000);
        ap.sel.spd = 150;
        break;
      }
      case 'ditch': {
        const { at, hdg } = site.rec.ditch,
          D = 5200, // bắt đầu cách đầu đoạn nước chừng này
          y = this.water.at(at[0], at[1])?.y ?? 0,
          x = at[0] - Math.sin(hdg * DEG) * D,
          z = at[1] + Math.cos(hdg * DEG) * D;
        ac.place({
          x,
          z,
          agl: y + 330 - this.env.ground(x, z),
          hdg: hdg + this.wind.crab(300, hdg * DEG, 145 * KT) * RAD, // bù gió để không trôi khỏi lòng sông
          ias: 145,
          gamma: -2.5 * DEG,
          flaps: 3,
          gear: false,
          fuel: 3000,
          lever: 0.1,
        });
        ap.toggleAthr(ac); // ga tự động giữ tốc độ, người chơi chỉ lo mũi và cánh
        ac.ditchValves = this.ui.isTouch; // cảm ứng không có phím 7 nên bật sẵn
        this.manageSpeed();
        ap.sel.alt = site.level(1500);
        break;
      }
      case 'free': {
        const s = site.scenic,
          [x, z] = s.from,
          [tx, tz] = s.to;
        ac.place({
          x,
          z,
          agl: s.height,
          hdg: Math.atan2(tx - x, -(tz - z)) * RAD,
          ias: 215,
          gear: false,
          fuel: 7000,
          lever: 0.25,
        });
        ap.sel.alt = site.level(s.level);
        ap.toggleAthr(ac);
        ap.sel.spd = 210;
        ac.lever = ap.leverOut = 0.25;
        break;
      }
      default:
        land();
    }
    ap.sel.hdg = Math.round(ac.d.hdg) % 360;
    ap.fdHdg = true;
    if (!this.flow) this.lights.land = this.opt.hour < 6.2 || this.opt.hour > 17.7 || this.weather.rain || !ac.onGround ? 1 : 0;
    if (!this.flow) this.lights.taxi = this.lights.land;
    this.called = new Set();
    this.unst = this.unstKey = null;
    this.td = null;
    this.resultShown = false;
    this.crashT = 0;
    this.alerts = new Map();
    this.flown = false;
    if (!this.flow) this.coach.start(m.id);
    this.look = { yaw: 0, pitch: 0, zoom: 1, idle: 9 };
    for (let i = 0; i < 240 && ac.onGround; i++) ac.step(DT);
    ac.events.length = 0;
    this.acc = 0;
    this.syncView(true);
    this.traffic.start(rw);
    this.setView(this.opt.view && CAMERAS[this.opt.view] ? this.opt.view : 'cockpit');
    this.state = 'fly';
    this.input.reset();
    this.input.enabled = true;
    this.ui.state('fly');
    this.canvas.focus();
    this.flightT = 0;
    this.atcDone = !!this.flow; // chuyến đầy đủ tự gọi ATC
  }
  pause() {
    if (this.state !== 'fly') return;
    this.state = 'pause';
    this.input.enabled = false;
    this.audio.suspend();
    this.ui.openPause();
  }
  resume() {
    this.state = 'fly';
    this.input.reset();
    this.input.enabled = true;
    this.audio.resume();
    this.last = performance.now();
    this.ui.state('fly');
    this.canvas.focus();
  }

  // ---------- Lệnh ----------
  cmd(c) {
    const { ac, ap, audio } = this;
    if (this.state === 'replay') return this.replay.cmd(c);
    if (this.state !== 'fly') return;
    const air = !ac.onGround;
    if (c === 'Tab') return this.ui.map.toggle();
    if (c === 'Escape' && this.ui.map.open) return this.ui.map.close();
    if (c === 'Escape' || c === 'KeyP') return this.pause();
    const cams = Object.keys(CAMERAS);
    if (/^(Digit|Numpad)[1-5]$/.test(c)) return this.setView(cams[+c.at(-1) - 1]);
    if (ac.crashed) return;
    if (/^(Digit|Numpad)8$/.test(c)) return this.toggleTerr();
    if (/^(Digit|Numpad)9$/.test(c)) return this.toggleRnp();
    if (/^(Digit|Numpad)0$/.test(c)) return this.toggleHold();
    if (c === 'sw:ditch') return this.cmd('Digit7');
    if (this.flow) {
      if (c.startsWith('sw:')) {
        audio.click();
        const t = this.flow.press(c.slice(3));
        this.ui.flight.t = 0;
        return t && this.ui.note(t);
      }
      const act = { KeyQ: 'callAtc', KeyE: 'confirm', KeyU: 'tug' }[c];
      if (act) {
        audio.click();
        const t = this.flow[act]();
        return t && this.ui.note(t);
      }
      if (c === 'KeyY') return this.ui.flight.toggle();
      if (c === 'KeyL') return this.cmd('sw:lt-land');
      if (c === 'KeyN' && this.flow.pushing) return this.ui.note('Xe đẩy đang kéo máy bay, chưa kéo phanh tay được');
    }
    switch (c) {
      case 'KeyC':
        this.setView(cams[(cams.indexOf(this.view) + 1) % cams.length]);
        break;
      case 'KeyG':
        if (ac.onGround) {
          this.ui.note('Không thể thu càng khi đang trên mặt đất');
          break;
        }
        if (!ac.gearDown && ac.d.ias > 252) {
          this.ui.note('Quá nhanh để thả càng, giảm dưới 250 kt');
          break;
        }
        ac.gearDown = !ac.gearDown;
        audio.click();
        break;
      case 'KeyF': {
        const n = Math.min(4, ac.flapLever + 1),
          vfe = [350, 230, 200, 185, 177][n];
        if (n !== ac.flapLever) {
          if (ac.d.ias > vfe + 2) {
            this.ui.note(`Quá nhanh cho cánh tà nấc ${n === 4 ? 'FULL' : n}: giảm dưới ${vfe} kt`);
            break;
          }
          ac.flapLever = n;
          audio.click();
          this.manageSpeed();
          if (n === 4 && this.ui.isTouch) {
            ac.spoilerArmed = true;
            ac.autobrake ||= 2;
          }
        }
        break;
      }
      case 'Digit7':
        ac.ditchValves = !ac.ditchValves;
        audio.click();
        this.ui.note(ac.ditchValves ? 'DITCHING: đã đóng van dưới bụng, có trợ lái khi sát mặt nước' : 'DITCHING: tắt');
        break;
      case 'KeyV':
        if (ac.flapLever > 0) {
          if (air && ac.flapLever === 1 && ac.d.ias < ac.d.sSpeed - 12) {
            this.ui.note(`Chưa đủ nhanh để thu hết cánh tà: cần ${Math.round(ac.d.sSpeed)} kt`);
            break;
          }
          ac.flapLever--;
          audio.click();
          this.manageSpeed();
        }
        break;
      case 'KeyK':
      case 'Slash':
        ac.spoilerLever = ac.spoilerLever >= 1 ? 0 : ac.spoilerLever + 0.5;
        ac.spoilerArmed = false;
        audio.click();
        break;
      case 'KeyJ':
        ac.spoilerArmed = !ac.spoilerArmed;
        ac.spoilerLever = 0;
        audio.click();
        this.ui.note(ac.spoilerArmed ? 'Cánh cản: chờ sẵn (ARM)' : 'Cánh cản: hủy chờ');
        break;
      case 'KeyN':
        if (air) break;
        ac.parkBrake = !ac.parkBrake;
        audio.thump(0.3);
        break;
      case 'KeyO':
        ac.autobrake = (ac.autobrake + 1) % 4;
        audio.click();
        break;
      case 'KeyL':
        this.lights.land = this.lights.taxi = this.lights.land ? 0 : 1;
        audio.click();
        break;
      case 'KeyU':
        this.togglePush();
        break;
      case 'KeyZ': {
        const r = ap.toggleAp(ac);
        if (r === null && ac.d.raFt > 100) this.ui.note('Dưới độ cao tối thiểu của RNP phải hạ cánh bằng tay');
        else if (r === null) this.ui.note('Autopilot chỉ bật được khi đã lên cao trên 100 ft');
        else audio.click();
        break;
      }
      case 'KeyT':
        ap.toggleAthr(ac);
        if (ap.athr && ac.onGround) {
          ap.athr = false;
          this.ui.note('Ga tự động bật được sau khi rời đất');
        } else audio.click();
        break;
      case 'KeyX':
        this.toggleWarp();
        break;
      case 'KeyI': {
        if (!ac.onGround && ap.mode.vert === 'GS' && ac.d.raFt < 400 && ap.engaged) break;
        const on = ap.toggleApproach();
        audio.click();
        this.ui.note(on ? `Đã chờ bắt ${ap.mode.rnp ? 'RNP' : 'ILS'} đường băng ${ap.runway.name}` : 'Đã hủy tiếp cận');
        break;
      }
      case 'Home':
        if (ap.canGoAround(ac)) {
          this.goAround();
          break;
        }
        if (ap.toga) break;
        ap.athr = false;
        ac.lever = 1;
        break;
      case 'End':
        ap.athr = ap.toga = false;
        ac.lever = 0;
        break;
      case 'KeyH':
        this.ui.toggleHud();
        break;
      case 'KeyM':
        this.ui.toggleSound();
        break;
      default:
    }
  }
  adjust(k, d) {
    const ap = this.ap,
      s = ap.sel;
    this.audio.click();
    if (k === 'hdg' && ap.mode.lat === 'NAV') s.hdg = Math.round(this.ac.d.hdg); // thoát NAV từ hướng đang bay
    this.warp.reset();
    if (k === 'spd') ap.setSpd(s.spd + d * 5);
    else if (k === 'hdg') ap.setHdg(s.hdg + d * 5);
    else if (k === 'alt') ap.setAlt(Math.round(s.alt / 100) * 100 + d * (s.alt >= 5000 + (d < 0 ? 1 : 0) ? 500 : 250));
    else if (k === 'vs') ap.setVs((ap.mode.vert === 'VS' ? s.vs : Math.round(this.ac.d.vs / FPM / 100) * 100) + d * 100);
  }
  /** Giao cho autopilot bay tới điểm chọn trên bản đồ. */
  navTo(p) {
    const { ac, ap, ui } = this;
    if (this.state !== 'fly' || ac.crashed) return;
    if (ap.engaged && ap.mode.vert === 'GS' && ac.d.raFt < 400) return ui.note('Đang hạ cánh tự động, không đổi điểm đến được');
    ap.setNav(p);
    this.audio.click();
    if (!ac.onGround && !ap.engaged) ap.toggleAp(ac);
    if (!ap.engaged) return ui.note(`Đã đặt điểm đến: ${p.n}. Lên cao trên 100 ft rồi bật autopilot`);
    if (!ap.athr) ap.toggleAthr(ac);
    ui.note(`Autopilot đang bay tới: ${p.n}`);
  }
  cancelNav() {
    this.ap.clearNav(this.ac);
    this.audio.click();
    this.ui.note('Đã hủy dẫn đường, giữ hướng hiện tại');
  }
  /** Quay lại lộ trình sau khi đã tự chọn hướng, độ cao hay tốc độ. */
  followRoute() {
    const { ac, ap, ui } = this;
    if (this.state !== 'fly' || ac.crashed || !ap.plan) return;
    if (ap.engaged && ap.mode.vert === 'GS' && ac.d.raFt < 400) return ui.note('Đang hạ cánh tự động, không đổi lộ trình được');
    ap.followPlan();
    this.audio.click();
    if (!ac.onGround && !ap.engaged) ap.toggleAp(ac);
    if (ap.engaged && !ap.athr) ap.toggleAthr(ac);
    ui.note(ap.engaged ? `Đang bay theo lộ trình tới ${ap.plan.to.name}` : 'Đã chọn lại lộ trình. Lên cao trên 100 ft rồi bật autopilot');
  }

  // ---------- Tua nhanh ----------
  warpState(stick = false) {
    const { ac, ap } = this;
    return { ac, ap, alerts: this.alerts.size, stick, dist: this.airports.nearest(ac.pos.x, ac.pos.z).dist };
  }
  toggleWarp() {
    if (this.flow?.pend) return this.ui.note('Chưa tua được: đang liên lạc với ATC');
    const why = this.warp.cycle(this.warpState());
    this.audio.click();
    this.ui.note(why ? `Chưa tua được: ${why}` : this.warp.rate > 1 ? `Tua nhanh x${this.warp.rate}` : 'Tốc độ thường');
  }
  /** Nhấn 8: bật tắt địa hình trên màn hình ND. */
  toggleTerr() {
    this.audio.click();
    if (!this.terrain.on) return this.ui.note('Chưa có dữ liệu địa hình ở đây');
    this.terrOnNd = !this.terrOnNd;
    this.ui.note(this.terrOnNd ? 'Đã bật địa hình trên màn hình ND' : 'Đã tắt địa hình trên màn hình ND');
  }
  /** Nhấn 9: đổi kiểu tiếp cận giữa ILS và RNP. */
  toggleRnp(on = !this.ap.mode.rnp) {
    const { ap, ac, ui } = this;
    if (ap.engaged && ap.mode.vert === 'GS' && ac.d.raFt < 1000) return ui.note('Quá gần đường băng, không đổi kiểu tiếp cận được');
    const r = ap.setRnp(on);
    this.audio.click();
    if (r === on) ui.note(r ? 'Tiếp cận RNP: autopilot bay tới 400 ft, bạn tự hạ cánh' : 'Tiếp cận ILS: autopilot tự hạ cánh được');
    else ui.note(`Đường băng ${ap.runway.name} không có ILS, chỉ dùng được RNP`);
  }
  /** Nhấn 0: vào hoặc thoát vòng chờ. p: điểm chọn trên bản đồ. */
  toggleHold(p = null) {
    const { ap, ac, ui } = this;
    if (ac.crashed) return;
    if (ap.hold && !p) {
      const n = ap.nav;
      ap.exitHold(ac);
      this.audio.click();
      return ui.note(n.hold || ap.nav === n ? `Thoát vòng chờ: về ${n.n} rồi bay tiếp` : 'Đã thoát vòng chờ');
    }
    if (ac.onGround || ac.d.raFt < 1500) return ui.note('Lên cao trên 1.500 ft mới bay chờ được');
    if (['LOC', 'GA'].includes(ap.mode.lat) || ap.mode.vert === 'GS') return ui.note('Đang tiếp cận: muốn bay chờ thì bay lại trước (Home)');
    if (p && ap.hold) ap.exitHold(ac);
    const n = ap.startHold(ac, p);
    this.warp.reset();
    this.audio.click();
    if (!ap.engaged) ap.toggleAp(ac);
    if (!ap.athr) {
      const spd = n.hold.spd;
      ap.toggleAthr(ac);
      n.hold.spd = spd;
    }
    ui.note(`Bay chờ tại ${n.n}. Nhấn 0 lần nữa để thoát`);
  }
  goAround() {
    const { ap, ac } = this;
    ap.goAround(ac);
    this.warp.reset();
    this.audio.click();
  }
  /** Như "managed speed" của Airbus: ga tự động chọn tốc độ theo nấc cánh tà. */
  manageSpeed() {
    const { ac, ap } = this,
      d = ac.d;
    if (!ap.athr || ac.onGround || ap.plan?.spd || ap.hold?.spd || ap.around?.spd) return; // theo lộ trình thì autopilot tự chọn tốc độ
    const f = ac.flapLever;
    if (f === 4) ap.setSpd(Math.round(d.vapp));
    else if (f === 3) ap.setSpd(Math.round(d.vapp + 10));
    else if (f === 2) ap.setSpd(Math.round(Math.max(d.fSpeed, d.vapp + 18)));
    else if (f === 1 && d.vs < 2) ap.setSpd(Math.round(Math.min(d.sSpeed, 195)));
    else if (f === 0) ap.setSpd(Math.max(Math.round(ap.sel.spd), Math.round(d.greenDot)));
  }
  togglePush() {
    const ac = this.ac;
    if (this.push) {
      this.push = false;
      ac.vel.set(0, 0, 0);
      ac.omega.set(0, 0, 0);
      ac.parkBrake = true;
      this.ui.note('Xe đẩy đã rời đi. Nhả phanh tay để lăn');
      return;
    }
    if (!ac.onGround || ac.d.gs > 1 || this.airports.onRunway(ac.pos.x, ac.pos.z, 10)) return;
    this.push = true;
    ac.parkBrake = false;
    this.audio.thump(0.5);
    this.ui.note('Xe đẩy đang lùi máy bay');
  }

  setView(v) {
    if (!v) return;
    this.view = v;
    this.opt.view = v;
    this.look.yaw = v === 'wing' ? 0 : 0;
    this.look.pitch = 0;
    this.look.zoom = 1;
    this.cut = true;
    this.flybyPos = null;
    this.ui.setView(v);
    this.save();
  }

  // ---------- Bấm núm trong buồng lái ----------
  /** Đèn của công tắc trên trần và bệ giữa. Ngoài chuyến đầy đủ thì mọi thứ coi như đã bật sẵn. */
  switchLit(id) {
    if (id === 'ditch') return this.ac.ditchValves ? 'on' : '';
    if (this.flow) return this.flow.lit(id);
    if (id.startsWith('lt-')) return this.lights[id.slice(3)] ? 'on' : '';
    return ['bat', 'adirs', 'pumps', 'seat', 'eng0', 'eng1'].includes(id) ? 'on' : '';
  }
  pick(e) {
    if (this.view !== 'cockpit' || !this.ckpt) return null;
    _v.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1, 0);
    this.ray.setFromCamera(_v, this.ckpt.cam);
    this.ray.far = 2.5;
    const h = this.ray.intersectObjects([...this.ckpt.hits, ...this.ckpt.panels], false)[0];
    if (!h) return null;
    const { hit, panel } = h.object.userData;
    return hit || panel.at(h.uv);
  }
  cockpitClick(e) {
    if (this.state !== 'fly') return;
    const h = this.pick(e);
    if (!h) return;
    const map = { ap: 'KeyZ', athr: 'KeyT', appr: 'KeyI', gear: 'KeyG', park: 'KeyN', terr: 'Digit8' };
    if (map[h.act]) this.cmd(map[h.act]);
    else if (h.act.startsWith('sw:')) this.flow || h.act === 'sw:ditch' ? this.cmd(h.act) : this.ui.note('Công tắc này dùng trong Chuyến đầy đủ');
    else if (h.act === 'flaps') this.cmd(e.button === 2 ? 'KeyV' : 'KeyF');
    else if (h.act === 'spoiler') this.cmd(e.button === 2 ? 'KeyJ' : 'KeyK');
    else if (h.act.startsWith('abrk')) {
      const n = +h.act[4];
      this.ac.autobrake = this.ac.autobrake === n ? 0 : n;
      this.audio.click();
    } else if (h.act !== 'thr') this.adjust(h.act, e.button === 2 ? -1 : 1);
  }
  cockpitWheel(e) {
    if (this.state !== 'fly') return false;
    const h = this.pick(e);
    if (!h) return false;
    const d = e.deltaY < 0 ? 1 : -1;
    if (['spd', 'hdg', 'alt', 'vs'].includes(h.act)) this.adjust(h.act, d);
    else if (h.act === 'flaps') this.cmd(d < 0 ? 'KeyF' : 'KeyV');
    else if (h.act === 'thr') {
      this.ap.athr = false;
      this.ac.lever = clamp(this.ac.lever + d * 0.04, 0, 1);
    } else return false;
    return true;
  }

  // ---------- Vòng lặp ----------
  frame(now) {
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 0.001;
    const raw = dt;
    dt = Math.min(dt, 0.1);
    this.tuneResolution(raw);
    const replaying = this.state === 'replay';
    if (replaying) dt = this.replay.update(dt); // quay chậm hay dừng hình thì cảnh vật cũng theo
    this.time += dt;
    U.uTime.value = this.time;
    if (this.state === 'fly') this.simulate(dt);
    else if (this.state === 'menu') this.traffic.update(dt);
    if (!replaying && this.state !== 'pause' && this.state !== 'result') {
      const w = this.wind.vec;
      const k = dt * 1.3 * (this.state === 'fly' ? this.warp.rate : 1);
      U.uCloudOff.value.x -= w.x * k;
      U.uCloudOff.value.y -= w.z * k;
      this.smoke.update(dt, w);
      if (this.weather?.rain) this.lightning(dt);
    }
    this.render(dt);
  }

  simulate(real) {
    const { ac, ap, input } = this,
      d = ac.d,
      rate = this.warp.rate,
      dt = real * rate; // thời gian trong mô phỏng; real: thời gian thật
    this.flightT += dt;
    const i = input.update(real),
      s = ac.input;
    s.pitch = i.pitch;
    s.roll = i.roll;
    s.yaw = i.yaw;
    s.brake = i.brake;
    ac.revLever = i.rev && ac.onGround && ac.lever < 0.06 ? 1 : 0;
    if (i.rev && ac.onGround && ac.lever >= 0.06) ac.lever = Math.max(0, ac.lever - dt * 1.5);
    if (i.thr && !(ap.toga && i.thr > 0)) {
      if (ap.athr && !ap.retard) {
        ap.athr = ap.toga = false;
        this.ui.note('Đã tắt ga tự động');
      }
      const was = ac.lever;
      ac.lever = clamp(ac.lever + i.thr * dt * 0.42, 0, 1);
      if (was < 0.97 && ac.lever >= 0.97 && ap.canGoAround(ac)) this.goAround(); // đẩy hết ga khi đang tiếp cận
    }
    if (this.ui.touchThr !== null && !ap.athr) {
      ac.lever = this.ui.touchThr;
      if (ac.lever > 0.97 && ap.canGoAround(ac)) this.goAround();
    }
    if (ap.engaged && (Math.abs(i.pitch) > 0.28 || Math.abs(i.roll) > 0.5) && !ac.onGround) {
      ap.engaged = false;
      ap.events.push('ap-off');
    }
    if (ap.retard && ac.onGround && i.thr > 0) {
      ap.athr = false;
      ap.retard = false;
    }
    if (rate > 1) {
      const why = this.warp.check(this.warpState(Math.abs(i.pitch) > 0.05 || Math.abs(i.roll) > 0.05 || i.yaw || i.thr || i.brake));
      if (why) this.ui.note(`Về tốc độ thường: ${why}`);
    }
    const { flow } = this;
    if (flow) {
      // có việc mới phải gọi ATC thì về tốc độ thường, mỗi việc nhắc một lần
      const why = flow.busyNow();
      if (why && why !== this.busyWhy && this.warp.rate > 1) {
        this.warp.reset();
        this.ui.note(flow.real ? 'Về tốc độ thường' : `Về tốc độ thường: ${why}`);
      }
      this.busyWhy = why;
    }
    this.acc += dt;
    let n = 0;
    const most = 16 * rate;
    while (this.acc >= DT && n++ < most) {
      this.pPos.copy(ac.pos);
      this.pQuat.copy(ac.quat);
      if (this.push) this.pushStep(i);
      flow?.step(DT);
      ac.step(DT);
      this.rec.tick(ac, ap, this.wind, this.traffic.t + n * DT);
      for (const e of ac.events) e.at ??= this.rec.t;
      this.acc -= DT;
    }
    if (n >= most) this.acc = 0;
    const shift = this.space.follow(ac.pos);
    if (shift) this.onShift(shift);
    ac.clock = (this.opt.hour + this.flightT / 3600) % 24;
    ac.brakeTemp =
      lerp(ac.brakeTemp, 45, dt * 0.004) +
      (ac.onGround ? Math.max(s.brake, ac.autobrakeActive ? ac._ab : 0) * d.gs * dt * 0.42 : 0);
    this.syncView(false);
    this.traffic.update(dt);
    this.events(real);
    flow?.update(dt);
    this.monitor(real);
    this.effects(real);
    if (this.wide && !this.terrain.on) this.syncTerrain();
    if (this.flightT > this.retryAt) this.streamWorld();
    if (!this.lakes && (this.lakesT -= real) < 0) {
      this.lakesT = 3;
      const { off } = this.world.site;
      if (this.wide || this.terrain.on || Math.hypot(ac.pos.x - off.x, ac.pos.z - off.z) > 18000) this.needLakes();
    }
    if (flow) this.flowScene();
    const c = flow ? flow.guide() : this.coach.update(real, { ac, d, ap, site: ap.runway.airport, push: this.push, pushed: this.pushed });
    this.ui.coach(c);
    this.ui.update(real);
    if (!this.atcDone && this.flightT > 2.5) {
      this.atcDone = true;
      this.atc();
    }
  }
  /** Vạch xanh và xe đẩy theo trạng thái chuyến bay. */
  flowScene() {
    const { flow: f, ac } = this,
      here = f.nav && f.nav.airport === this.world.site && this.ac.onGround;
    this.guide.update(this.world.group, here ? f.nav : null, here ? f.nextHold() : null);
    this.tug.visible = f.pushing;
    if (f.pushing) {
      this.tug.position.copy(_v.set(0, 0, -11.75).applyQuaternion(this.vQuat).add(this.vPos)).setY(ac.groundY);
      this.tug.rotation.y = -this.ac.d.psi;
    }
    if (this.crashT || this.state !== 'fly') return;
    this.flowEvents();
  }
  /** Hồ lớn cả nước: chỉ tải khi bay chặng, ở sân có địa hình, hoặc khi bay ra xa. */
  needLakes() {
    loadCountryWater(this.water).then((ok) => {
      if (!ok || this.lakes) return;
      this.lakes = new Lakes(this.water, this.world.detailU);
      this.scene.add(this.lakes.group);
    });
  }
  pushStep(i) {
    const ac = this.ac,
      v = 1.7;
    _v.set(0, 0, -1).applyQuaternion(ac.quat).setY(0).normalize();
    ac.vel.x = -_v.x * v;
    ac.vel.z = -_v.z * v;
    ac.omega.y = -i.roll * 0.055 - i.yaw * 0.055;
    this.pushed += v * DT;
    ac.lever = 0;
    if (this.pushed > 140) this.togglePush();
  }
  syncView(hard) {
    if (hard) {
      this.pPos.copy(this.ac.pos);
      this.pQuat.copy(this.ac.quat);
      this.hdgS = this.ac.d.psi;
      this.pitS = 0;
    }
    const a = hard ? 1 : clamp(this.acc / DT, 0, 1);
    this.vPos.lerpVectors(this.pPos, this.ac.pos, a);
    this.vQuat.slerpQuaternions(this.pQuat, this.ac.quat, a);
  }

  atc(mission = this.mission) {
    const { en, vi } = buildAtc({
      livery: this.opt.livery,
      mission,
      runway: this.ap.runway.name,
      wdir: this.opt.wdir,
      wind: this.opt.wind,
    });
    this.audio.say(en, { radio: true });
    this.ui.caption('Đài kiểm soát: “' + vi + '”', 7);
  }

  events() {
    const { ac, ap, audio, ui } = this,
      d = ac.d;
    for (const e of ap.events.splice(0)) {
      if (e === 'ap-off') {
        audio.apOff();
        ui.note('Autopilot đã ngắt');
      } else if (e === 'retard') audio.say('Retard. Retard.', { urgent: true });
      else if (e === 'nav-done') ui.note(`Đã tới ${ap.lastNav}, giữ hướng hiện tại`);
      else if (e === 'nav-ils' && (ap.plan?.on || ap.around)) ui.note(`Đã vào trục đường băng ${ap.runway.name}, autopilot sẽ tự bắt ${ap.mode.rnp ? 'RNP' : 'ILS'}`);
      else if (e === 'rnp-min') {
        audio.apOff();
        ui.note('Tới độ cao tối thiểu: autopilot đã ngắt, bạn hạ cánh bằng tay');
      } else if (e === 'ga') {
        this.landCall = false;
        if (!this.flow) this.coach.goAround();
        ui.note('Bay lại: ga TOGA, giữ hướng đường băng');
      } else if (e === 'ga-acc') ui.note('Ga tự động đã hoạt động lại, đang tăng tốc');
      else if (e === 'ga-nav') ui.note(`Đang vòng về tiếp cận lại đường băng ${ap.runway.name}`);
      else if (e === 'hold-in') ui.note(`Vào vòng chờ, nhập kiểu ${{ direct: 'thẳng', tear: 'giọt nước', par: 'song song' }[ap.hold?.entry] || 'thẳng'}`);
      else if (e === 'hold-lap') ui.note(`Xong ${ap.hold?.laps} vòng chờ`);
      else if (e === 'plan-next') ui.note(`Đã qua ${ap.lastNav}, tiếp theo: ${ap.plan.next?.name || `đón ${ap.mode.rnp ? 'RNP' : 'ILS'} ${ap.plan.arr.name}`}`);
      else if (e === 'plan-des') ui.note(`Bắt đầu hạ độ cao xuống ${ap.plan.to.name}`);
      else if (e === 'plan-arr') this.streamWorld();
      else if (e === 'nav-ils') ui.note(`Đã vào trục đường băng ${ap.runway.name}. ${ui.isTouch ? `Bấm ${ap.mode.rnp ? 'RNP' : 'ILS'}` : 'Nhấn I'} để hạ cánh`);
      else if (e === 'loc') {
        if (ap.plan && !this.flow && !this.landCall) {
          this.landCall = true;
          this.atc('landing');
        } else ui.note(ap.mode.rnp ? 'Đã vào trục RNP' : 'Đã bắt tia LOC');
      }
      else if (e === 'gs') ui.note(ap.mode.rnp ? 'FINAL APP: đang xuống theo đường RNP' : 'Đã bắt tia G/S, đang xuống theo ILS');
    }
    for (const e of ac.events.splice(0)) {
      if (e.t === 'contact') {
        this.rec.event('contact', { id: e.id, v: e.v, gs: e.gs }, e.at);
        this.contactFx(e);
      }
      if (e.t === 'splash') {
        this.rec.event('splash', { v: e.vs, gs: e.gs }, e.at);
        this.splashFx(e);
        if (e.first) {
          this.rec.touchdownAt = e.at;
          this.push = false;
          ui.note('Đã chạm mặt nước');
        }
      }
      if (e.t === 'liftoff') {
        this.flown = true;
        if (this.td && !this.resultShown) this.td.bounces++;
      }
      if (e.t === 'touchdown' && !ap.toga && this.flown !== null && (e.air > 8 || this.td)) {
        const rw = this.airports.onRunway(ac.pos.x, ac.pos.z, 2);
        if (!this.td) {
          this.rec.touchdownAt = e.at;
          let end = ap.runway;
          if (rw) {
            const c = rw.runway.names
              .map((q) => rw.airport.end(q))
              .sort((a, b) => Math.abs(wrapPi(a.course - d.psi)) - Math.abs(wrapPi(b.course - d.psi)))[0];
            end = c;
          }
          const dx = ac.pos.x - end.thr.x,
            dz = ac.pos.z - end.thr.z;
          this.td = {
            vs: e.vs / FPM,
            gs: e.gs,
            bank: e.bank,
            dSpd: e.ias - (d.vapp - 7),
            along: dx * end.dir.x + dz * end.dir.z,
            cross: dx * end.right.x + dz * end.right.z,
            onRunway: !!rw,
            bounces: 0,
            rw: end.name,
            auto: ap.engaged,
            tail: false,
          };
          ac.landed = true;
        } else if (e.air > 0.4) this.td.vs = Math.min(this.td.vs, e.vs / FPM);
      }
      if (e.t === 'tailstrike') {
        ui.note('Quệt đuôi! Nâng mũi ít hơn');
        audio.warn();
        if (this.td) this.td.tail = true;
      }
      if (e.t === 'belly') ui.note('Tiếp đất bằng bụng, càng chưa thả!');
      if (e.t === 'abrk-off') ui.note('Phanh tự động đã ngắt');
      if (e.t === 'alpha-floor') {
        ui.note('Alpha Floor: máy bay tự đẩy ga tối đa để tránh thất tốc');
        audio.warn();
      }
      if (e.t === 'crash') {
        if (!this.rec.frozen) {
          this.rec.event('crash', {}, e.at);
          this.rec.crashAt = e.at;
        }
        audio.explosion();
        this.boom();
        if ('speechSynthesis' in window) speechSynthesis.cancel();
        this.crashT = 0.001;
        ui.map.close();
        if (this.view === 'cockpit' || this.view === 'wing') this.setView('chase');
      }
    }
    // đã dừng trên mặt nước
    if (ac.afloat && !this.ditched && !this.crashT && d.gs < 4) {
      this.ditched = true;
      const h = ac.ditch.hit,
        liv = LIVERIES[this.opt.livery] || LIVERIES.hcmut,
        min = Math.max(1, Math.round(ac.ditch.timeLeft(ac.ditchValves) / 60)),
        r = gradeDitch(h);
      r.items.push({ label: 'Còn nổi được khoảng', val: `${min} phút`, cls: min > 15 ? 'good' : 'mid' });
      this.result = { ...r, record: false, wet: true, rw: 'mặt nước', where: { sông: 'Đáp trên sông hồ gần sân bay', biển: 'Đáp trên biển', hồ: `Đáp trên ${h.name || 'hồ'}` }[h.kind], auto: false, callsign: liv.callsign, reg: liv.reg };
      this.showResult(() => ui.result(this.result));
    }
    // đã dừng sau khi hạ cánh
    if (this.td && !this.resultShown && ac.onGround && d.gs < 13) {
      this.resultShown = true;
      const g = gradeLanding(this.td);
      const rec = !this.td.auto && g.score > (this.best ?? -1);
      if (rec) {
        this.best = g.score;
        store.set('best', g.score);
      }
      const liv = LIVERIES[this.opt.livery] || LIVERIES.hcmut;
      this.result = { ...g, record: rec, rw: this.td.rw, auto: this.td.auto, callsign: liv.callsign, reg: liv.reg };
      if (!this.flow) this.showResult(() => ui.result(this.result)); // chuyến đầy đủ báo điểm ở báo cáo cuối
    }
    // chạm rồi bay tiếp: tính lần hạ cánh sau như mới
    if (this.td && !ac.onGround && ac.airTime > 8) this.forgetLanding();
    if (ac.onGround && d.gs > 40 && this.resultShown) this.forgetLanding();
  }
  forgetLanding() {
    this.resultShown = false;
    this.td = null;
    this.ac.landed = false;
    this.rec.reset();
    this.result = null;
  }

  /** Khói lốp, tiếng và rung khi một càng chạm đất. */
  contactFx(e, silent = false) {
    const { ac, audio } = this,
      k = clamp(e.v / 3, 0, 1);
    if (!silent) {
      if (e.id === 'nose') audio.thump(0.4 + k);
      else if (e.gs > 20) audio.touchdown(k);
    }
    this.jolt = Math.min(1, 0.25 + k);
    if (e.gs <= 25) return;
    const g = ac.gear.find((q) => q.id === e.id);
    for (let i = 0; i < (e.id === 'nose' ? 5 : 16); i++) {
      _v.copy(g.p).applyQuaternion(ac.quat).add(ac.pos);
      this.smoke.emit(
        _v.x + (Math.random() - 0.5),
        ac.groundY + 0.3,
        _v.z + (Math.random() - 0.5),
        ac.vel.x * (0.15 + Math.random() * 0.35),
        0.6 + Math.random(),
        ac.vel.z * (0.15 + Math.random() * 0.35),
        {
          life: 1.4 + Math.random() * 1.4,
          size: 0.9,
          alpha: this.env.wet ? 0.35 : 0.5,
          color: this.env.wet ? [0.8, 0.85, 0.9] : [0.62, 0.64, 0.68],
        },
      );
    }
  }
  /** Bọt nước tung lên khi thân đập xuống. */
  splashFx(e, silent = false) {
    const { ac } = this,
      k = clamp((e.v ?? e.vs) / 4, 0.15, 1);
    if (!silent) this.audio.splash(k);
    this.jolt = Math.min(1, 0.3 + k);
    for (let i = 0; i < 46; i++) this.sprayAt(ac, 0.5 + k, 0.8);
  }
  /** Một hạt nước bắn sang bên thân máy bay. */
  sprayAt(ac, k, alpha = 0.5, wide = 0) {
    const sd = Math.random() < 0.5 ? -1 : 1;
    _v.set(sd * (1.6 + Math.random() * 1.2) + (Math.random() - 0.5) * wide, 0, (Math.random() - 0.35) * 16).applyQuaternion(ac.quat);
    const { x, z } = _v,
      n = Math.hypot(x, z) || 1,
      out = (3 + Math.random() * 7) * k,
      sx = Math.cos(ac.d.psi) * sd,
      sz = Math.sin(ac.d.psi) * sd;
    this.smoke.emit(ac.pos.x + x, this.waterY + 0.3, ac.pos.z + z, ac.vel.x * 0.5 + sx * out, (2.5 + Math.random() * 6) * k, ac.vel.z * 0.5 + sz * out, {
      life: 0.8 + Math.random() * 1.1,
      size: 0.7 + Math.min(1, n / 9) * 0.6,
      alpha,
      color: [0.86, 0.9, 0.93],
    });
  }
  showResult(fn) {
    this.state = 'result';
    this.ui.map.close();
    this.input.enabled = false;
    this.audio.suspend();
    fn();
  }

  /** Gọi độ cao, cảnh báo GPWS, thông điệp ECAM. */
  monitor(dt) {
    const { ac, ap, audio, called, ui } = this,
      d = ac.d,
      ra = d.raFt,
      A = this.alerts;
    if (this.crashT) {
      this.crashT += dt;
      if (this.crashT > 3.2 && this.state === 'fly') {
        this.crashT = 0;
        this.showResult(() => this.ui.crash(ac.crashReason));
      }
      A.clear();
      this.ui.alerts(A);
      return;
    }
    const rnp = ap.mode.rnp && ap.mode.vert === 'GS';
    if (!ac.onGround && d.vs < -0.5 && d.gs > 35) {
      for (const h of [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10])
        if (ra < h && ra > h - Math.max(6, -d.vs * 1.4) && !called.has(h)) {
          called.add(h);
          const text = {
            2500: 'Twenty five hundred',
            1000: 'One thousand',
            500: 'Five hundred',
            400: rnp ? 'Minimum' : 'Four hundred',
            300: 'Three hundred',
            200: rnp ? 'Two hundred' : 'Minimum',
            100: 'One hundred',
            50: 'Fifty',
            40: 'Forty',
            30: 'Thirty',
            20: 'Twenty',
            10: 'Ten',
          }[h];
          this.rec.event('say', { text });
          audio.say(text, { urgent: h <= 50 });
        }
      if (ra < 22 && ac.lever > 0.12 && !called.has('ret') && !ap.athr) {
        called.add('ret');
        audio.say('Retard', { urgent: true });
      }
    } else if (ra > 2800) called.clear();
    else if (d.vs > 3) for (const h of [...called]) if (typeof h !== 'number' || ra > h + 150) called.delete(h);
    const on = (k, txt, cls, cond, voice, every = 4) => {
      if (cond) {
        const a = A.get(k) || { t: 99 };
        a.t += dt;
        a.txt = txt;
        a.cls = cls;
        if (a.t > every && voice) {
          a.t = 0;
          audio.say(voice, { urgent: true, rate: 1.2 });
        }
        A.set(k, a);
      } else A.delete(k);
    };
    const air = !ac.onGround && ac.airTime > 3,
      sink = -d.vs / FPM;
    on('stall', 'STALL: hạ mũi, thêm ga', 'red', air && d.alpha > d.alphaStall - 0.8 * DEG, 'Stall. Stall.', 2.4);
    on('speed', `QUÁ TỐC: tối đa ${Math.round(d.vmax)} kt`, 'red', d.ias > d.vmax + 5 && !ac.onGround, null);
    const pull = air && ra < 2400 && sink > 1400 + ra * 1.15 && sink > 1500;
    on('pull', 'PULL UP: kéo lên ngay', 'red', pull, 'Pull up! Pull up!', 1.8);
    on('sink', 'SINK RATE: xuống quá nhanh', 'amber', !pull && air && ra < 1200 && sink > 1150 + ra * 0.9, 'Sink rate', 3);
    on('gear', 'Chưa thả càng', 'red', !ac.ditchValves && air && ra < 620 && d.vs < -1 && ac.gearPos < 0.9 && d.ias < 200, 'Too low, gear', 3.2);
    on('bank', 'Nghiêng quá nhiều', 'amber', air && Math.abs(d.phi) > 45 * DEG, 'Bank angle', 3);
    on(
      'cfg',
      ac.flapLever === 0 ? 'Chưa thả cánh tà' : ac.flapLever === 4 ? 'Cánh tà quá nhiều để cất cánh' : 'Chưa nhả phanh tay',
      'red',
      ac.onGround && ac.lever > 0.75 && d.gs < 45 && !this.td && (ac.flapLever === 0 || ac.flapLever === 4 || ac.parkBrake),
      null,
    );
    // chưa ổn định ở 1.000 và 500 ft: chỉ báo, người lái tự quyết định bay lại. Bay tay thì không xét
    const app = ap.engaged && (ap.mode.lat === 'LOC' || ap.mode.vert === 'GS') && air;
    if (!app || ra > 1050 || ra < 30) this.unst = null;
    else if (!this.unst && (ra < 1000 ? ra > 940 : false)) this.unst = unstable(ac, ap).length ? 1000 : null;
    if (app && ra < 500 && ra > 440 && this.unst !== 500 && unstable(ac, ap).length) this.unst = 500;
    const bad = this.unst ? unstable(ac, ap) : [];
    if (!bad.length) this.unst = null;
    // số trong câu đổi từng khung hình: chỉ viết lại khi lý do đổi
    const why = bad.join().replace(/\d+/g, '');
    if (why !== this.unstKey) {
      this.unstKey = why;
      this.unstText = bad.slice(0, 3).join(', ');
    }
    on('unst', `CHƯA ỔN ĐỊNH: ${this.unstText}. ${ui.isTouch ? 'Bấm TOGA' : 'Nhấn Home'} để bay lại`, this.unst === 500 ? 'red' : 'amber', bad.length, this.unst === 500 ? 'Unstable. Go around.' : 'Unstable', 6);
    const ob = ac.vel.y < 4 && air && ra > 60 && ra < 1100 ? this.lookAhead() : 0;
    on('terr', 'Chướng ngại phía trước', 'red', ob, 'Terrain ahead. Pull up!', 2.2);
    // cảnh báo địa hình: chỉ khi mặt đất có đồi núi
    const tw = this.terrain.on && !ac.ditchValves
        ? this.taws.update(dt, { ac, ap, ground: this.env.ground, airport: this.airports.nearest(ac.pos.x, ac.pos.z).ap })
        : NO_TAWS,
      up = tw.ahead ? tw.ahead.safe.toLocaleString('vi-VN') : '';
    if (tw.ahead || tw.terrain) this.terrOnNd = true;
    on('ahead2', `NÚI PHÍA TRƯỚC: kéo lên ngay, lên ${up} ft`, 'red', tw.ahead?.level === 2, 'Terrain ahead. Pull up!', 2.2);
    on('ahead1', `Núi phía trước: chọn độ cao từ ${up} ft`, 'amber', tw.ahead?.level === 1, 'Terrain ahead', 5);
    on('close', 'ĐẤT DÂNG NHANH: kéo lên ngay', 'red', tw.terrain && tw.ahead?.level !== 2, tw.terrain === 2 ? 'Terrain. Terrain. Pull up!' : 'Terrain. Terrain.', 2.4);
    on('low', 'Quá thấp so với mặt đất', 'amber', tw.low && !tw.ahead && !tw.terrain, 'Too low. Terrain.', 3.2);
    on('dsink', 'Đang chìm sau khi cất cánh: kéo lên', 'amber', tw.sink && !A.has('sink') && !pull, "Don't sink", 3);
    const cfg = A.get('cfg');
    if (cfg && cfg.t > 99.02 && !cfg.rang) {
      cfg.rang = 1;
      audio.warn();
    }
    if (A.has('speed')) {
      const a = A.get('speed');
      if (a.t > 1.4) {
        a.t = 0;
        audio.warn();
      }
    }
    this.ui.alerts(A);
    this.master = [...A.values()].some((a) => a.cls === 'red') ? 2 : A.size ? 1 : 0;
    const L = [],
      R = [];
    if (A.has('stall')) L.push(['STALL', 'red']);
    if (A.has('speed')) L.push(['OVERSPEED', 'red']);
    if (A.has('cfg')) L.push(['CONFIG T.O', 'red']);
    if (ac.fuel < 1500) L.push(['FUEL LO LEVEL', 'amber']);
    if (ac.onGround && !ac.landed)
      L.push(
        [`T.O FLAPS ${ac.confName}`, ac.flapLever > 0 && ac.flapLever < 4 ? 'green' : 'cyan'],
        ['T.O SPLRS ARM', ac.spoilerArmed ? 'green' : 'cyan'],
        ['T.O AUTO BRK MAX', ac.autobrake === 3 ? 'green' : 'cyan'],
      );
    else if (ra < 2500 && !ac.onGround && d.vs < 1)
      L.push(
        ['LDG GEAR DN', ac.gearPos > 0.99 ? 'green' : 'cyan'],
        ['LDG SPLRS ARM', ac.spoilerArmed ? 'green' : 'cyan'],
        ['LDG FLAPS FULL', ac.flapLever === 4 ? 'green' : 'cyan'],
        ['SEAT BELTS ON', 'green'],
      );
    else L.push(['SEAT BELTS', 'green']);
    if (ac.ditchValves) R.push(['DITCHING', 'green']);
    if (ac.parkBrake) R.push(['PARK BRK', 'green']);
    if (ac.sys?.apuReady) R.push(['APU AVAIL', 'green']);
    if (ac.surf.spoiler > 0.1) R.push(['SPEED BRK', 'green']);
    if (this.lights.land) R.push(['LDG LT', 'green']);
    if (ac.autobrake && !ac.onGround) R.push(['AUTO BRK', 'green']);
    this.msgs.left = L;
    this.msgs.right = R;
  }
  lookAhead() {
    const ac = this.ac;
    for (let t = 2; t <= 11; t += 1.5) {
      const h = this.world.heightAt(ac.pos.x + ac.vel.x * t, ac.pos.z + ac.vel.z * t);
      if (h > 45 && ac.pos.y + ac.vel.y * t < this.world.groundAt(ac.pos.x + ac.vel.x * t, ac.pos.z + ac.vel.z * t) + h + 22) return h;
    }
    return 0;
  }

  effects(dt) {
    const { ac, smoke } = this,
      d = ac.d,
      gy = ac.groundY;
    smoke.floor = Math.min(0.1, gy + 0.1);
    this.waterFx(dt);
    if (ac.crashed && ac.crashWet) {
      if (Math.random() < dt * 14) this.sprayAt(ac, 0.5, 0.4);
      return;
    }
    if (ac.crashed) {
      const y = Math.max(gy, ac.pos.y - 4);
      if (Math.random() < dt * 26)
        smoke.emit(
          ac.pos.x + (Math.random() - 0.5) * 16,
          y + 1.5,
          ac.pos.z + (Math.random() - 0.5) * 16,
          0,
          5 + Math.random() * 5,
          0,
          { life: 6, size: 5, alpha: 0.7, color: [0.05, 0.05, 0.05] },
        );
      if (Math.random() < dt * 22)
        smoke.emit(ac.pos.x + (Math.random() - 0.5) * 12, y + 1, ac.pos.z + (Math.random() - 0.5) * 12, 0, 4, 0, {
          life: 0.9,
          size: 2.6,
          alpha: 0.85,
          color: [1, 0.42, 0.1],
          glow: 0.7,
        });
      return;
    }
    // bụi nước trên đường băng ướt, luồng phản lực khi đảo chiều
    if (ac.onGround && this.env.wet && d.gs > 18 && Math.random() < dt * 70)
      for (const g of ac.gear) {
        _v.copy(g.p).applyQuaternion(ac.quat).add(ac.pos);
        smoke.emit(_v.x, gy + 0.25, _v.z, ac.vel.x * 0.45, 1.4, ac.vel.z * 0.45, {
          life: 0.9,
          size: 0.9,
          alpha: 0.26 * clamp(d.gs / 50, 0, 1),
          color: [0.82, 0.86, 0.9],
        });
      }
    const rv = ac.engines[0].reverse;
    if (rv > 0.7 && ac.onGround && d.gs < 55 && Math.random() < dt * 34)
      for (const sd of [-1, 1]) {
        _v.set(sd * 6.6, -2.4, -2.5)
          .applyQuaternion(ac.quat)
          .add(ac.pos);
        smoke.emit(_v.x, Math.max(gy + 0.4, _v.y), _v.z, ac.vel.x * 1.12, 1.6, ac.vel.z * 1.12, {
          life: 1.1,
          size: 1.5,
          alpha: this.env.wet ? 0.32 : 0.07,
          color: [0.8, 0.82, 0.85],
        });
      }
    for (const g of ac.gear)
      if (g.skid && d.gs > 8 && Math.random() < dt * 40) {
        _v.copy(g.p).applyQuaternion(ac.quat).add(ac.pos);
        smoke.emit(_v.x, gy + 0.2, _v.z, ac.vel.x * 0.3, 0.6, ac.vel.z * 0.3, { life: 1.2, size: 0.7, alpha: 0.35 });
      }
    if (ac.scraping && Math.random() < dt * 60)
      smoke.emit(ac.pos.x, gy + 0.3, ac.pos.z, ac.vel.x * 0.6, 1.5, ac.vel.z * 0.6, {
        life: 0.5,
        size: 0.8,
        alpha: 0.9,
        color: [1, 0.7, 0.3],
        glow: 1,
      });
  }
  /** Vệt sóng, bọt nước, và mặt nước che phần thân chìm. */
  waterFx(dt) {
    const { ac, wake } = this,
      w = ac.pos.y - ac.groundY < 40 ? this.water.at(ac.pos.x, ac.pos.z) : null;
    if (w) this.waterY = w.y;
    wake.update(dt, ac.pos, w ? w.y : null);
    if (!w || !ac.afloat || ac.crashed) return;
    const gs = Math.hypot(ac.vel.x, ac.vel.z);
    for (let n = dt * 110 * ac.spray; n > 0; n--) if (Math.random() < n) this.sprayAt(ac, 0.4 + ac.spray * 0.8);
    this.wakeLeft = (this.wakeLeft || 0) + Math.min(gs, 60) * dt;
    const gap = this.opt.quality === 'low' ? 6.5 : 3.2; // máy yếu thì rải bọt thưa hơn
    while (this.wakeLeft > gap) {
      this.wakeLeft -= gap;
      const k = clamp(gs / 30, 0.15, 1);
      for (const sx of [-5.6, 0, 5.6]) {
        _v.set(sx + (Math.random() - 0.5) * 2, 0, sx ? -1 : 12 * Math.random()).applyQuaternion(ac.quat);
        wake.emit(ac.pos.x + _v.x, w.y + 0.05, ac.pos.z + _v.z, { life: 6 + 6 * k, size: 1.6 + k * 0.9, alpha: 0.7 * k });
      }
    }
  }
  boom() {
    if (this.ac.crashWet) {
      this.waterY ??= this.ac.groundY;
      for (let i = 0; i < 220; i++) this.sprayAt(this.ac, 0.4 + Math.random() * 2, 0.85, 26);
      return;
    }
    const p = this.ac.pos,
      y = Math.max(this.ac.groundY, p.y - 4);
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * 6.28,
        v = Math.random() * 22;
      this.smoke.emit(
        p.x,
        y + 2,
        p.z,
        Math.cos(a) * v + this.ac.vel.x * 0.25,
        4 + Math.random() * 18,
        Math.sin(a) * v + this.ac.vel.z * 0.25,
        { life: 1 + Math.random() * 2, size: 4, alpha: 0.9, color: [1, 0.5, 0.14], glow: 1 },
      );
      if (i % 2)
        this.smoke.emit(p.x, y + 3, p.z, Math.cos(a) * v * 0.8, 6 + Math.random() * 12, Math.sin(a) * v * 0.8, {
          life: 5 + Math.random() * 4,
          size: 6,
          alpha: 0.75,
          color: [0.04, 0.04, 0.04],
        });
    }
    this.flash = 0.6;
  }
  lightning(dt) {
    this.nextFlash -= dt;
    if (this.nextFlash < 0) {
      this.nextFlash = 5 + Math.random() * 13;
      this.flash = 0.6 + Math.random() * 0.8;
      setTimeout(
        () => {
          if (this.state === 'fly') this.audio.thunder();
        },
        600 + Math.random() * 2600,
      );
    }
  }

  // ---------- Camera ----------
  updateCamera(dt) {
    const { cam, ac, look, input } = this,
      L = input.look,
      d = ac.d;
    let inside = false;
    const fovScale = look.zoom;
    if (this.state === 'fly' || this.state === 'replay') {
      const k = this.view === 'cockpit' || this.view === 'wing' ? 0.0032 * fovScale : 0.0055;
      look.yaw += L.dx * k;
      look.pitch += L.dy * k;
      look.zoom = clamp(look.zoom * (1 + L.zoom), this.view === 'cockpit' ? 0.35 : 0.3, this.view === 'chase' ? 9 : 1.45);
      if (L.dragging || L.dx || L.dy) look.idle = 0;
      else look.idle += dt;
    }
    L.dx = L.dy = L.zoom = 0;
    this.jolt = Math.max(0, (this.jolt || 0) - dt * 2.2);
    const gr = ac.onGround && d.gs > 2 ? clamp(d.gs / 70, 0, 1) * 0.0035 + clamp(ac.roughness / 40, 0, 1) * 0.03 : 0,
      tb = this.wind.turb * 0.002 * clamp(d.ias / 200, 0, 1),
      sh = this.state === 'fly' || this.state === 'replay' ? gr + tb + this.jolt * 0.035 : 0,
      t = this.time;
    const shx = sh * (Math.sin(t * 37.1) + Math.sin(t * 23.7)) * 0.5,
      shy = sh * (Math.sin(t * 41.3 + 1) + Math.sin(t * 29.9)) * 0.6;
    cam.up.set(0, 1, 0);
    if (this.state === 'menu') {
      const a = -0.9 + Math.sin(t * 0.045) * 0.55 + this.vPos.x * 0,
        r = 47,
        hd = ac.d.psi;
      const off = innerWidth > 900 ? 0.17 : 0;
      cam.fov = 40;
      cam.near = 1;
      _v.set(Math.sin(hd + a) * r, 6.5 + Math.sin(t * 0.07) * 3, -Math.cos(hd + a) * r).add(this.vPos);
      cam.position.copy(_v);
      cam.lookAt(this.vPos.x, this.vPos.y + 1.6, this.vPos.z);
      cam.rotateY(off);
    } else if (this.view === 'hero' || this.view === 'ground') {
      this.replay.place(cam);
    } else if (this.view === 'cockpit' && !ac.crashed) {
      inside = true;
      look.pitch = clamp(look.pitch, -1.2, 1.15);
      look.yaw = clamp(look.yaw, -2.4, 2.4);
      const cc = this.ckpt.cam;
      cc.fov = cam.fov = 64 * look.zoom;
      cc.aspect = cam.aspect;
      _v2.copy(ac.accel).applyQuaternion(_q.copy(ac.quat).invert());
      this.head.x = lerp(this.head.x, clamp(-_v2.x * 0.006, -0.04, 0.04), dt * 4);
      this.head.y = lerp(this.head.y, clamp(-(d.nz - 1) * 0.05, -0.05, 0.05), dt * 4);
      this.head.z = lerp(this.head.z, clamp(-_v2.z * 0.011, -0.05, 0.05), dt * 4);
      cc.position.copy(EYE.capt).add(this.head);
      cc.position.y += shy * 0.5;
      cc.rotation.set(-0.2 + look.pitch + shy, look.yaw + shx, 0, 'YXZ');
      cam.near = 2;
      cam.position.copy(cc.position).applyQuaternion(this.vQuat).add(this.vPos);
      cam.quaternion.copy(this.vQuat).multiply(cc.quaternion);
      cc.updateProjectionMatrix();
      cc.updateMatrixWorld();
    } else if (this.view === 'wing' && !ac.crashed) {
      look.pitch = clamp(look.pitch, -0.9, 0.9);
      look.yaw = clamp(look.yaw, -1.5, 1.3);
      cam.near = 0.25;
      cam.fov = 62 * look.zoom;
      _v.set(-2.2, AXIS_Y + 0.66, 23.0 - CG_FROM_NOSE);
      _e.set(-0.16 + look.pitch + shy, 0.92 + look.yaw, 0, 'YXZ');
      cam.position.copy(_v).applyQuaternion(this.vQuat).add(this.vPos);
      cam.quaternion.copy(this.vQuat).multiply(_q.setFromEuler(_e));
    } else if (this.view === 'tower' || this.view === 'flyby') {
      if (this.view === 'tower')
        _v.copy(this.world.towerPos).add(_v2.copy(this.vPos).sub(this.world.towerPos).setY(0).normalize().multiplyScalar(12));
      else {
        const far = this.flybyPos ? this.flybyPos.distanceTo(this.vPos) : 1e9,
          sp = Math.max(d.gs, 12),
          away = this.flybyPos && _v.copy(this.vPos).sub(this.flybyPos).dot(ac.vel) > 0;
        if (!this.flybyPos || (away && far > 130 + sp * 4.5) || far > 1500 + sp * 10) {
          const f = _v.copy(ac.vel).setY(0);
          if (f.lengthSq() < 4) f.set(Math.sin(d.psi), 0, -Math.cos(d.psi));
          f.normalize();
          const low = this.vPos.y - this.world.groundAt(this.vPos.x, this.vPos.z) < 60,
            ah = 60 + sp * 4.2,
            sd = (Math.random() < 0.5 ? -1 : 1) * (34 + Math.random() * 26);
          this.flybyPos = new THREE.Vector3(
            this.vPos.x + f.x * ah - f.z * sd,
            this.vPos.y + ac.vel.y * 4 + (ac.onGround || low ? 0 : (Math.random() - 0.6) * 26),
            this.vPos.z + f.z * ah + f.x * sd,
          );
          const gy = this.world.groundAt(this.flybyPos.x, this.flybyPos.z);
          this.flybyPos.y = low ? gy + 2.4 : Math.max(gy + 2.2, this.flybyPos.y);
          this.flybyPos.y = Math.max(this.flybyPos.y, gy + this.world.heightAt(this.flybyPos.x, this.flybyPos.z) + 3);
          this.cut = true;
        }
        _v.copy(this.flybyPos);
      }
      cam.position.copy(_v);
      const ds = cam.position.distanceTo(this.vPos);
      cam.near = 1;
      cam.fov = clamp(2 * Math.atan(30 / ds) * RAD * (this.view === 'tower' ? 1.5 : 2.1), 1.6, 58) * look.zoom;
      _v2.copy(this.vPos).setY(this.vPos.y + 1);
      cam.lookAt(_v2);
    } else {
      // đuổi theo: bám hướng bay có trễ
      const tgt = d.gs > 8 ? d.track : d.psi;
      this.hdgS += wrapPi((Math.abs(wrapPi(tgt - d.psi)) < 0.5 ? d.psi : tgt) - this.hdgS) * Math.min(1, dt * 2.2);
      this.pitS = lerp(this.pitS || 0, clamp(d.gamma * 0.8, -0.3, 0.35), Math.min(1, dt * 1.8));
      if (look.idle > 60 && look.zoom === 1) {
        look.yaw *= 1 - dt;
      }
      look.pitch = clamp(look.pitch, -0.62, 1.2);
      const yaw = this.hdgS + Math.PI + look.yaw,
        el = 0.17 - this.pitS * 0.6 + look.pitch,
        r = 46 * (ac.crashed ? 1.7 : 1) * look.zoom;
      cam.near = 1;
      cam.fov = 48;
      _v.set(Math.sin(yaw) * Math.cos(el) * r, Math.sin(el) * r + 2.5, -Math.cos(yaw) * Math.cos(el) * r).add(this.vPos);
      _v.y = Math.max(_v.y, this.world.groundAt(_v.x, _v.z) + 1.3);
      cam.position.copy(_v);
      _v2.copy(this.vPos).setY(this.vPos.y + 3.2);
      cam.lookAt(_v2);
      cam.rotation.x += shy * 0.3;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    if (dt > 0) {
      this.camVel.copy(cam.position).sub(this.pCam).divideScalar(Math.max(dt, 0.001));
      if (this.camVel.length() > 600) this.camVel.set(0, 0, 0);
    }
    this.pCam.copy(cam.position);
    return inside;
  }

  /** Nội dung chữ cho ảnh khoe điểm. */
  cardInfo() {
    const { opt, result: r } = this,
      liv = LIVERIES[opt.livery] || LIVERIES.hcmut,
      h = Math.floor(opt.hour),
      clock = `${String(h).padStart(2, '0')}:${String(Math.round((opt.hour - h) * 60)).padStart(2, '0')}`,
      local = /^(localhost|127\.|\[?::1)/.test(location.hostname),
      meta = [clock, WEATHER[opt.weather].label, `Gió ${opt.wind} kt`],
      host = local ? '' : `Chơi tại ${location.host}`;
    return {
      score: r.score,
      title: r.title,
      by: r.auto ? 'autopilot hạ cánh' : 'tự tay hạ cánh',
      stats: r.items.slice(0, 3).map((i, k) => [i.val, ['Tốc độ chạm đất', 'Lệch tim đường băng', 'Sau ngưỡng đường băng'][k]]),
      meta: [r.callsign || liv.callsign, `Đường băng ${r.rw}`, ...meta].join(' · '),
      host,
    };
  }

  /** Chụp khung hình hiện tại ở cỡ cố định, không phụ thuộc cửa sổ. */
  grab(w = 1600, h = 900) {
    this.shotSize = { w, h };
    this.cut = true;
    for (let i = 0; i < 12; i++) this.render(0); // đủ khung để mây hội tụ
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(this.canvas, 0, 0, w, h);
    this.shotSize = null;
    this.cut = true;
    this.render(0);
    return c;
  }

  /** Tự hạ độ phân giải khi máy yếu; hoàn lại nếu hạ mà không nhanh hơn (trình duyệt chỉ bị giới hạn khung hình). */
  tuneResolution(raw) {
    if (this.pipe.q.noDyn) {
      this.dyn = 1;
      this.trial = null;
      return;
    }
    if (document.hidden || this.state === 'loading' || raw > 0.25) return;
    this.frameMs = lerp(this.frameMs, raw * 1000, 0.05);
    this.slow = (this.slow || 0) + raw;
    if (this.slow < 2) return;
    this.slow = 0;
    if (this.trial) {
      const { dyn, ms } = this.trial;
      this.trial = null;
      if (this.frameMs > ms * 0.94) {
        this.dyn = dyn;
        this.holdUntil = this.time + 45;
        return;
      }
    }
    if (this.frameMs > 25 && this.dyn > 0.55 && this.time > (this.holdUntil || 0)) {
      this.trial = { dyn: this.dyn, ms: this.frameMs };
      this.dyn = Math.max(0.55, this.dyn - 0.15);
    } else if (this.frameMs < 18.5 && this.dyn < 1) this.dyn = Math.min(1, this.dyn + 0.05);
  }

  render(dt) {
    const { cam, atmo, pipe, renderer, ac, model, ckpt, world } = this,
      q = pipe.q,
      { w: W, h: H } = this.shotSize || { w: innerWidth, h: innerHeight },
      dpr = devicePixelRatio || 1,
      renderScale = q.renderScale ?? 1;
    let px = this.shotSize
      ? 1
      : (q.supersample ? Math.max(dpr, q.dpr) : Math.min(dpr, q.dpr)) * renderScale * this.dyn;
    if (!this.shotSize && q.supersample) {
      const gl = renderer.getContext();
      const maxDim = Math.min(
        5120,
        renderer.capabilities.maxTextureSize || 4096,
        gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096,
      );
      px = Math.min(px, maxDim / Math.max(W, H, 1));
    }
    const w = Math.round(W * px),
      h = Math.round(H * px);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      renderer.setSize(w, h, false);
    }
    pipe.resize(w, h);
    cam.aspect = W / H;
    const inside = this.updateCamera(dt);
    atmo.update(cam.position.y);
    if (atmo.envChanged) {
      atmo.envChanged = false;
      this.scene.environment = atmo.env.texture;
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);
    U.uLightning.value =
      this.flash > 0 && this.weather.rain ? this.flash * (0.4 + 0.6 * Math.abs(Math.sin(this.time * 34))) * 0.7 : 0;
    const hp = h / (2 * Math.tan((cam.fov * DEG) / 2));
    model.root.visible = !inside && !(ac.crashed && this.state !== 'menu');
    model.update(ac, dt, this.time, this.lights, hp, U.uNight.value);
    model.mats.uFill.value = U.uNight.value * (this.state === 'replay' ? 0.14 : 0.06);
    for (const o of [model.root, model.rig]) {
      o.position.copy(this.vPos);
      o.quaternion.copy(this.vQuat);
    }
    this.smoke.mat.uniforms.uH.value = hp;
    world.update(cam, q, this.wind, h);
    this.lakes?.place(cam.position);
    this.rain.update(dt, this.weather.rain, this.wind.vec, this.camVel);
    this.frameN = (this.frameN || 0) + 1;
    atmo.updateShadows(this.vPos, _v.copy(cam.position).setY(world.groundAt(cam.position.x, cam.position.z)), 1300, {
      wide: q.wide,
      minGap: q.wideEvery || 3,
      frame: this.frameN,
      force: !!this.cut,
      mover: this.traffic?.group,
    });
    const st = {
      ac,
      ap: this.ap,
      wind: this.wind,
      msgs: this.msgs,
      ndRange: this.ndRange,
      terr: this.terrain.on && this.terrOnNd ? this.env.ground : null,
      master: this.master,
      livery: LIVERIES[this.opt.livery] || LIVERIES.hcmut,
      lit: (id) => this.switchLit(id),
      hi: this.flow?.guide()?.hi,
    };
    if (inside) {
      const vis = (this.sunVis = lerp(this.sunVis ?? 1, atmo.sunVisibility(cam.position), Math.min(1, dt * 1.5)));
      _v.copy(atmo.lightDir).applyQuaternion(_q.copy(this.vQuat).invert());
      ckpt.updateSun(_v, _c.copy(atmo.sun.color).multiplyScalar(vis * 0.9), { frame: this.frameN, force: !!this.cut });
      const am = U.uAmbSky.value,
        lm = am.r * 0.3 + am.g * 0.5 + am.b * 0.2;
      ckpt.hemi.color.setRGB(lerp(lm, am.r, 0.25), lerp(lm, am.g, 0.25), lerp(lm, am.b, 0.25));
      ckpt.hemi.groundColor.setRGB(lm * 0.62, lm * 0.58, lm * 0.52);
      ckpt.hemi.intensity = 3.4;
      const { off } = this.ap.runway.airport;
      this.ndRange = ac.pos.y > 1800 || Math.hypot(ac.pos.x - off.x, ac.pos.z - off.z) > 17000 ? 20 : 10;
    }
    ckpt.update(st, dt, this.time, 1.02 / atmo.exposure, U.uNight.value, inside);
    pipe.render(this.scene, cam, inside ? { scene: ckpt.scene, camera: ckpt.cam } : null, {
      exposure: atmo.exposure,
      bloom: lerp(0.035, 0.1, U.uNight.value),
      time: this.time,
      rain: inside && this.weather.rain ? clamp(0.25 + ac.d.ias / 260, 0, 0.8) : 0,
      cut: this.cut,
    });
    this.cut = false;
    if (this.state === 'fly' || (this.state === 'replay' && this.replay.playing)) {
      const s = ac.surf,
        c = ac.confTarget(ac.flapLever, ac.d.ias),
        dist = cam.position.distanceTo(this.vPos),
        rv = inside
          ? 0
          : _v
              .copy(ac.vel)
              .sub(this.view === 'chase' ? ac.vel : _v2.set(0, 0, 0))
              .dot(_v2.copy(cam.position).sub(this.vPos).normalize());
      this.audio.update(ac, {
        inside: inside ? 1 : this.view === 'wing' ? 0.6 : 0,
        dist: this.view === 'wing' ? 24 : dist,
        rain: this.weather.rain,
        slatMoving: Math.abs(s.slat - c.slat) > 0.3 || Math.abs(s.flap - c.flap) > 0.3,
        gearMoving: ac.gearPos > 0.01 && ac.gearPos < 0.99,
        crashed: ac.crashed,
        dopp: clamp(340 / (340 - rv), 0.6, 1.7) * (this.state === 'replay' ? 0.45 + 0.55 * this.replay.speed : 1),
      });
    }
  }
}
