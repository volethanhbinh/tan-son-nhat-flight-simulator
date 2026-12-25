import { Vector3 } from 'three';
import { U } from '../gfx/atmosphere.js';
import { RAD, clamp, lerp, smoothstep } from '../sim/units.js';
import { snapshot } from './recorder.js';

export const REPLAY_CAMS = [
  ['auto', 'Đạo diễn'],
  ['ground', 'Sát đất'],
  ['chase', 'Đuổi theo'],
  ['wing', 'Ghế khách'],
  ['cockpit', 'Buồng lái'],
  ['tower', 'Đài chỉ huy'],
];
export const REPLAY_RATES = [
  ['auto', 'Tự động'],
  ['1', '1×'],
  ['0.5', '½×'],
  ['0.25', '¼×'],
];

const SLOW = 0.28; // tốc độ quay chậm lúc chạm đất
const PREROLL = 2.5; // chạy nháp trước điểm tua để khói có mặt đúng lúc
const _t = new Vector3();

/** Dàn cảnh của "Đạo diễn": [hết ở giây thứ mấy so với lúc chạm đất, góc nhìn, vị trí máy]. */
const LANDING_SHOTS = [
  [-12.5, 'hero'],
  [-5.2, 'ground', 'threshold'],
  [-0.9, 'cockpit'],
  [2.1, 'ground', 'touch'],
  [7.5, 'wing'],
  [Infinity, 'ground', 'rollout'],
];
const CRASH_SHOTS = [
  [-9, 'hero'],
  [Infinity, 'chase'],
];

/** Phát lại đoạn bay đã ghi: thời gian, tốc độ, góc máy. */
export class Replay {
  constructor(game) {
    this.g = game;
    this.cam = 'auto';
    this.rate = 'auto';
    this.playing = false;
  }

  get available() {
    return !!this.g.rec.clip();
  }
  /** Giây so với lúc chạm đất (âm = trước). */
  get rel() {
    return this.t - this.clip.mark;
  }
  get speed() {
    if (this.rate !== 'auto') return +this.rate;
    if (this.clip.crash) return 1;
    const r = this.rel;
    return lerp(1, SLOW, smoothstep(-1.5, -0.8, r) * (1 - smoothstep(1.8, 2.4, r)));
  }

  // ---------- Mở và đóng ----------
  begin() {
    const g = this.g;
    this.clip = g.rec.clip();
    if (!this.clip) return false;
    const undo = snapshot(g.ac, g.ap, g.wind),
      { view, state } = g,
      look = { ...g.look },
      trafficT = g.traffic.t;
    this.restore = () => {
      undo();
      g.view = view;
      g.look = look;
      g.traffic.t = trafficT;
      g.traffic.update(0);
      g.smoke.clear();
      g.wake.clear();
      g.syncView(true);
      g.state = state;
      g.cut = true;
      g.jolt = g.flash = 0;
    };
    this.stageCameras();
    this.shot = null;
    g.state = 'replay';
    return true;
  }

  open() {
    const g = this.g;
    if (!this.begin()) return false;
    this.cam = this.rate = 'auto';
    this.playing = true;
    g.input.reset();
    g.input.enabled = g.input.allowTab = true;
    g.audio.start();
    g.audio.resume();
    this.seek(this.clip.t0);
    g.ui.openReplay(this);
    g.canvas.focus();
    return true;
  }

  close() {
    const g = this.g;
    this.playing = false;
    g.input.enabled = g.input.allowTab = false;
    g.audio.suspend();
    this.restore();
    g.ui.closeReplay();
  }

  // ---------- Thời gian ----------
  /** Tiến phim theo dt thật; trả về dt đã nhân tốc độ để cảnh vật chạy cùng nhịp. */
  update(dt) {
    let d = 0;
    if (this.playing) {
      d = dt * this.speed;
      this.advance(d, false);
      if (this.t >= this.clip.t1 - 1e-6) this.setPlaying(false);
    }
    this.direct();
    this.g.ui.updateReplay(this);
    return d;
  }

  advance(d, silent) {
    const g = this.g,
      from = this.t;
    this.t = Math.min(this.t + d, this.clip.t1);
    g.traffic.t = g.rec.apply(this.t, g.ac, g.ap, g.wind);
    g.traffic.update(0);
    g.vPos.copy(g.ac.pos);
    g.vQuat.copy(g.ac.quat);
    for (const e of g.rec.events) {
      if (e.at <= from || e.at > this.t) continue;
      if (e.type === 'contact') g.contactFx(e, silent);
      else if (e.type === 'splash') g.splashFx(e, silent);
      else if (e.type === 'crash') {
        g.boom();
        if (!silent) g.audio.explosion();
      } else if (e.type === 'say' && !silent && this.speed > 0.8) g.audio.say(e.text, { urgent: true });
    }
    g.effects(d);
    g.smoke.update(d, g.wind.vec);
  }

  seek(t) {
    const g = this.g,
      { t0, t1 } = this.clip,
      to = clamp(t, t0, t1);
    g.smoke.clear();
    g.wake.clear();
    g.jolt = g.flash = 0;
    this.t = Math.max(t0, to - PREROLL);
    this.advance(0, true);
    while (this.t < to - 1e-6) this.advance(Math.min(1 / 30, to - this.t), true);
    g.jolt = 0;
    // cho giảm xóc, độ uốn cánh về đúng vị trí ngay cả khi đang dừng hình
    g.model.update(g.ac, 1, g.time, g.lights, 800, U.uNight.value);
    g.ckpt.invalidateScreens(); // vẽ lại đồng hồ theo thời điểm mới
    this.shot = null;
    this.direct();
  }

  setPlaying(on) {
    if (on && this.t >= this.clip.t1 - 0.05) this.seek(this.clip.t0);
    this.playing = on;
    if (on) this.g.audio.resume();
    else this.g.audio.suspend();
  }
  setCam(c) {
    this.cam = c;
    this.shot = null;
    this.direct();
  }

  /** Phím tắt khi đang xem lại. */
  cmd(c) {
    if (c === 'Escape') this.close();
    else if (c === 'Space' || c === 'KeyP') this.setPlaying(!this.playing);
    else if (c === 'ArrowLeft') this.seek(this.t - 2);
    else if (c === 'ArrowRight') this.seek(this.t + 2);
    else if (c === 'Home') this.seek(this.clip.t0);
    else if (/^(Digit|Numpad)[1-6]$/.test(c)) this.setCam(REPLAY_CAMS[+c.at(-1) - 1][0]);
    else if (c === 'KeyC') this.setCam(REPLAY_CAMS[(REPLAY_CAMS.findIndex(([k]) => k === this.cam) + 1) % REPLAY_CAMS.length][0]);
    else if (c === 'KeyM') this.g.ui.toggleSound();
    this.g.ui.syncReplay();
  }

  // ---------- Góc máy ----------
  /** Chọn chỗ đặt máy quay quanh điểm chạm đất, ở phía có nắng. */
  stageCameras() {
    const { g, clip } = this,
      { ac } = g,
      at = (t) => {
        g.rec.apply(clamp(t, clip.t0, clip.t1), ac, g.ap, g.wind);
        return ac.pos.clone();
      },
      touch = at(clip.mark),
      dir = ac.vel.clone().setY(0);
    if (dir.lengthSq() < 1) dir.set(Math.sin(ac.d.psi), 0, -Math.cos(ac.d.psi));
    dir.normalize();
    const right = new Vector3(-dir.z, 0, dir.x),
      side = right.dot(g.atmo.lightDir) >= 0 ? 1 : -1,
      end = at(clip.mark + 13),
      spot = (from, along, across, h) => {
        const p = from
          .clone()
          .addScaledVector(dir, along)
          .addScaledVector(right, across * side);
        p.y = g.world.groundAt(p.x, p.z) + Math.max(h, g.world.heightAt(p.x, p.z) + 2);
        return p;
      };
    // size: nửa chiều cao khung hình tính bằng mét tại máy bay; lift: điểm ngắm so với trọng tâm
    this.spots = {
      threshold: { p: spot(touch, 40, 36, 2.1), size: 25, lift: 1 },
      touch: { p: spot(touch, 18, 27, 1.2), size: 12.5, lift: -1.4 },
      rollout: { p: spot(end, 75, 31, 1.7), size: 24, lift: 0.5 },
      photo: { p: spot(touch, 92, 25, 1.5), size: 17, lift: -2.6 },
    };
    this.side = side;
  }

  /** Cảnh cần dùng ở thời điểm hiện tại. */
  pickShot() {
    const r = this.rel;
    if (this.cam === 'ground') return ['ground', this.clip.crash || r < 4 ? 'touch' : 'rollout'];
    if (this.cam !== 'auto') return [this.cam];
    const [, view, spot] = (this.clip.crash ? CRASH_SHOTS : LANDING_SHOTS).find(([until]) => r < until);
    return [view, spot];
  }
  direct(force) {
    const g = this.g,
      [view, spot] = force || this.pickShot(),
      id = view + (spot || '');
    if (id === this.shot) return;
    this.shot = id;
    this.spot = spot;
    g.view = view;
    Object.assign(g.look, { yaw: 0, pitch: 0, zoom: 1, idle: 0 });
    g.hdgS = g.ac.d.psi;
    g.pitS = g.ac.d.gamma * 0.8;
    g.flybyPos = null;
    g.cut = true;
  }

  /** Đặt camera cho các góc chỉ có trong phim: 'hero' bay kèm, 'ground' máy quay cố định. */
  place(cam) {
    const { g } = this,
      { look, vPos } = g,
      { psi } = g.ac.d,
      fit = clamp(1.5 / cam.aspect, 1, 2.3); // màn hình dọc thì lùi ra cho đủ thân máy bay
    if (g.view === 'hero') {
      const u = clamp((this.rel + 20) / (this.clip.crash ? 11 : 7.5), 0, 1),
        az = psi + this.side * lerp(0.5, 1.25, u) + look.yaw,
        el = clamp(lerp(-0.07, 0.07, u) + look.pitch, -1.2, 1.2),
        r = lerp(50, 43, u) * look.zoom * fit;
      cam.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, -Math.cos(az) * Math.cos(el) * r).add(vPos);
      cam.position.y = Math.max(cam.position.y, g.world.groundAt(cam.position.x, cam.position.z) + 1.3);
      cam.fov = 42;
      cam.near = 1;
      cam.lookAt(_t.copy(vPos).setY(vPos.y + 1.4));
      return;
    }
    const s = this.spots[this.spot || 'touch'],
      far = this.spot === 'touch' ? 1 - smoothstep(-3, -0.8, this.rel) : 0; // còn xa thì lấy khung rộng hơn
    cam.position.copy(s.p);
    cam.near = 0.5;
    const size = lerp(s.size, 25, far) * fit,
      ds = cam.position.distanceTo(vPos);
    cam.fov = clamp(2 * Math.atan(size / ds) * RAD, 2.2, 86) * look.zoom;
    cam.lookAt(_t.copy(vPos).setY(Math.max(g.world.groundAt(vPos.x, vPos.z) + 0.5, vPos.y + lerp(s.lift, 1, far))));
    cam.rotateY(look.yaw * 0.4);
    cam.rotateX(look.pitch * 0.4);
  }

  // ---------- Ảnh ----------
  /** Dựng sẵn khoảnh khắc chạm đất và chụp, không mở giao diện xem lại. */
  autoPhoto() {
    if (!this.begin()) return null;
    this.cam = this.rate = 'auto';
    this.seek(this.clip.mark + 0.5);
    this.direct(['ground', 'photo']);
    const shot = this.g.grab();
    this.restore();
    this.g.render(0);
    return shot;
  }
}
