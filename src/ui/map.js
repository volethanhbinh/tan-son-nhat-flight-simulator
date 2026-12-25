import { ilsPoint } from '../sim/autopilot.js';
import { holdShape } from '../sim/hold.js';
import { burnFor, holdMinutes, HOLD_FUEL } from '../sim/fuel.js';
import { NAVAIDS } from '../world/routes.js';
import { loadCountry } from '../world/world.js';
import { COUNTRY } from '../world/ground.js';
import country from '../data/country.json' with { type: 'json' };
import { FT, NM, RAD, clamp, lerp, wrap360 } from '../sim/units.js';

const NEAR = 40960,
  FAR = 204800; // cạnh hai ảnh vệ tinh (m), cùng gốc với mặt đất 3D
const MIN_MPP = 0.8,
  MAX_MPP = 2600; // mét mỗi điểm ảnh: đủ thấy cả nước
const AREA_MPP = 101; // xa hơn thế thì ẩn địa điểm quanh sân bay, chỉ còn sân bay và đài
const ILS_ALT = 2500; // ft trên mặt sân, cao hơn thì ở điểm đón đã nằm trên tia G/S
const COL = { plane: '#ffd84a', nav: '#43d67a', ils: '#ff7be6', trail: '#ffd84a', pin: '#f7a823', traffic: '#8fe3ff' };

const num = (v, d = 0) => v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const same = (a, b) => !!a && !!b && (a.ils ? !!b.ils : !b.ils && a.x === b.x && a.z === b.z);

/** Phép chiếu bản đồ: tâm (mét), tỉ lệ (mét/điểm ảnh), góc xoay (rad). */
export class MapView {
  constructor() {
    Object.assign(this, { x: 0, z: 0, mpp: 20, rot: 0, w: 1, h: 1 });
    this.bound({ x: 0, z: 0 }, { x: 0, z: 0 });
  }
  /** Vùng kéo được: quanh sân bay c, nới ra để luôn chứa máy bay p. */
  bound(c, p, box = null) {
    if (box) return Object.assign(this, box);
    const m = FAR / 4;
    this.x0 = Math.min(c.x - m, p.x);
    this.x1 = Math.max(c.x + m, p.x);
    this.z0 = Math.min(c.z - m, p.z);
    this.z1 = Math.max(c.z + m, p.z);
  }
  toScreen(x, z) {
    const a = (x - this.x) / this.mpp,
      b = (z - this.z) / this.mpp,
      c = Math.cos(this.rot),
      s = Math.sin(this.rot);
    return [this.w / 2 + a * c - b * s, this.h / 2 + a * s + b * c];
  }
  toWorld(px, py) {
    const a = (px - this.w / 2) * this.mpp,
      b = (py - this.h / 2) * this.mpp,
      c = Math.cos(this.rot),
      s = Math.sin(this.rot);
    return { x: this.x + a * c + b * s, z: this.z - a * s + b * c };
  }
  /** Phóng to quanh một điểm trên màn hình: điểm đó đứng yên. */
  zoomAt(k, px, py) {
    const p = this.toWorld(px, py);
    this.mpp = clamp(this.mpp * k, MIN_MPP, MAX_MPP);
    const q = this.toWorld(px, py);
    this.moveTo(this.x + p.x - q.x, this.z + p.z - q.z);
  }
  pan(dx, dy) {
    const p = this.toWorld(this.w / 2 - dx, this.h / 2 - dy);
    this.moveTo(p.x, p.z);
  }
  moveTo(x, z) {
    this.x = clamp(x, this.x0, this.x1);
    this.z = clamp(z, this.z0, this.z1);
  }
}

const $ = (id) => document.getElementById(id);

/** Mini map ở góc màn hình và bản đồ lớn có thể kéo, phóng to, chọn điểm đến. */
export class FlightMap {
  constructor(game, ui) {
    this.g = game;
    this.ui = ui;
    this.open = false;
    this.follow = true;
    this.headingUp = false;
    this.sel = null;
    this.trail = [];
    this.view = new MapView();
    this.mini = new MapView();
    this.miniHalf = 2000;
    this.img = {};
    this.tMini = this.tBig = this.tCard = 9;
    this.cv = $('mapView');
    this.miniCv = $('mini').firstElementChild;
    const back = (f) => () => {
      f();
      this.dirty = true;
      this.card();
      game.canvas.focus();
    };
    $('mini').onclick = $('hMap').onclick = back(() => this.toggle());
    $('mapClose').onclick = back(() => this.close());
    $('mapIn').onclick = back(() => this.view.zoomAt(0.6, this.view.w / 2, this.view.h / 2));
    $('mapOut').onclick = back(() => this.view.zoomAt(1 / 0.6, this.view.w / 2, this.view.h / 2));
    $('mapMe').onclick = back(() => (this.follow = true));
    $('mapRot').onclick = back(() => {
      this.headingUp = !this.headingUp;
      $('mapRot').textContent = this.headingUp ? 'Xoay theo mũi' : 'Bắc ở trên';
    });
    $('mapIls').onclick = back(() => {
      this.sel = this.ilsTarget();
      const p = this.pos(this.sel);
      const [x, y] = this.view.toScreen(p.x, p.z);
      if (x < 40 || y < 60 || x > this.view.w - 40 || y > this.view.h - 40) {
        this.follow = false;
        this.view.moveTo(p.x, p.z);
      }
    });
    $('mapAll').onclick = back(() => this.fitRoute());
    $('mapPlan').onclick = back(() => {
      game.followRoute();
      this.sel = null;
    });
    $('mapGo').onclick = back(() => {
      if (this.sel) game.navTo(this.sel);
    });
    $('mapHold').onclick = back(() => {
      const t = this.sel;
      if (this.g.ap.hold && (!t || same(t, this.g.ap.nav))) this.g.toggleHold();
      else if (!t || same(t, this.g.ap.nav)) this.g.toggleHold(this.g.ap.plan?.on ? null : t && !t.ils ? t : null);
      else this.g.toggleHold({ ...this.pos(t), n: t.n });
      this.sel = null;
      this.card();
    });
    $('mapStop').onclick = back(() => {
      game.cancelNav();
      this.sel = null;
    });
    $('mapDrop').onclick = back(() => (this.sel = null));
    this.bindPointer();
  }

  /** Thu nhỏ sẵn ảnh vệ tinh, để khi bay không phải giải nén lại ảnh gốc 4096 px. */
  async prepare(world) {
    const old = this.img;
    this.img = { country: old.country };
    for (const k of ['far', 'near', 'core', 'mid']) old[k]?.close?.();
    const mine = this.img;
    this.world = world;
    this.shapes = this.buildShapes(world.airport);
    const near = world.satNear.image,
      far = world.satFar.image,
      make = async (k, src, crop, size) => {
        const o = { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' };
        try {
          mine[k] = await (crop ? createImageBitmap(src, ...crop, o) : createImageBitmap(src, o));
        } catch {
          if (!crop) mine[k] = src; // trình duyệt cũ: dùng thẳng ảnh gốc
        }
        this.dirty = true;
      };
    const q = near.width / 4;
    await make('far', far, null, 1024);
    await make('near', near, null, 2048);
    await make('core', near, [q, q, q * 2, q * 2], 2048);
    await make('mid', far, [q, q, q * 2, q * 2], 2048);
  }
  buildShapes(ap) {
    const poly = (list, close = true) => {
        const p = new Path2D();
        for (const pts of list) {
          pts.forEach((q, i) => p[i ? 'lineTo' : 'moveTo'](q[0], q[1]));
          if (close) p.closePath();
        }
        return p;
      },
      mid = (pts) => {
        const xs = pts.map((q) => q[0]),
          zs = pts.map((q) => q[1]);
        return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
      };
    // toạ độ quanh sân bay (lx, lz); x, z theo gốc hiện hành được tính trong relocate()
    this.places = [
      ...this.world.local.points.map((w) => ({
        x: w.x,
        z: w.z,
        n: w.name,
        max: AREA_MPP,
        mark: w.kind === 'lm' ? 'lm' : 'fix',
      })),
      ...ap.terminals.filter((t) => t.name).map((t) => ({ ...mid(t.pts), n: t.name, short: t.ref, max: 9 })),
      ...(ap.tower ? [{ x: ap.tower[0], z: ap.tower[1], n: 'Đài chỉ huy', max: 5 }] : []),
    ];
    this.stands = ap.stands.map((s) => ({ x: s.x, z: s.z, ref: s.ref }));
    this.taxiNames = ap.taxi
      .filter((t) => t.ref && Math.hypot(t.pts[0][0] - t.pts.at(-1)[0], t.pts[0][1] - t.pts.at(-1)[1]) > 160)
      .map((t) => {
        const q = t.pts[t.pts.length >> 1],
          p = t.pts[(t.pts.length >> 1) - 1];
        return { n: t.ref, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2 };
      });
    for (const p of [...this.places, ...this.stands, ...this.taxiNames]) {
      p.lx = p.x;
      p.lz = p.z;
    }
    // cả nước: sân bay, đài dẫn đường, tên quần đảo; mang vĩ độ, kinh độ
    const home = new Set(this.world.local.points.map((p) => p.n));
    this.wide = [
      ...this.g.airports.list.map((a) => ({ n: a.name, short: a.iata, lat: a.rec.lat, lon: a.rec.lon, mark: 'ap', min: 45 })),
      ...NAVAIDS.filter((p) => !home.has(p.n)).map((p) => ({ n: `${p.name} (${p.n})`, short: p.n, lat: p.lat, lon: p.lon, mark: 'fix', min: 0 })),
      ...country.labels.map((p) => ({ n: p.n, lat: p.lat, lon: p.lon, mark: '', min: 0 })),
    ];
    this.relocate();
    return {
      area: poly([ap.boundary]),
      apron: poly(ap.aprons),
      taxi: poly(
        ap.taxi.map((t) => t.pts),
        false,
      ),
      bld: poly([...ap.terminals.map((t) => t.pts), ...ap.hangars]),
    };
  }

  /** Tính lại vị trí các địa điểm theo gốc toạ độ hiện hành. */
  relocate() {
    if (!this.places) return;
    const { off } = this.world.site;
    for (const p of [...this.places, ...this.stands, ...this.taxiNames]) {
      p.x = p.lx + off.x;
      p.z = p.lz + off.z;
    }
    const { frame } = this.g.space,
      { s, w, n, e } = country.box;
    for (const p of this.wide) Object.assign(p, frame.toLocal(p.lat, p.lon));
    const a = frame.toLocal(n, w),
      b = frame.toLocal(s, e);
    this.box = { x0: a.x, z0: a.z, x1: b.x, z1: b.z }; // ảnh cả nước theo gốc hiện hành
  }
  /** Gốc toạ độ vừa được dời. */
  onShift(shift) {
    const q = { x: 0, z: 0 };
    for (const t of this.trail) {
      q.x = t[0];
      q.z = t[1];
      shift.point(q);
      t[0] = q.x;
      t[1] = q.z;
    }
    if (this.sel && !this.sel.ils) shift.point(this.sel);
    shift.point(this.view);
    this.relocate();
    this.dirty = true;
  }

  // ---------- Mở, đóng ----------
  /** Thu bản đồ cho thấy trọn đoạn đường còn lại; không có lộ trình thì thấy cả nước. */
  fitRoute() {
    const { ac, ap } = this.g,
      v = this.view,
      pts = ap.plan ? [ap.plan.from.off, ...ap.plan.points, ap.plan.to.off, ac.pos] : null,
      xs = pts ? pts.map((p) => p.x) : [this.box.x0, this.box.x1],
      zs = pts ? pts.map((p) => p.z) : [this.box.z0, this.box.z1],
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      z0 = Math.min(...zs),
      z1 = Math.max(...zs);
    loadCountry().then(() => this.countryImage());
    this.follow = false;
    this.headingUp = false;
    $('mapRot').textContent = 'Bắc ở trên';
    v.bound(null, null, this.box);
    v.mpp = clamp(Math.max((x1 - x0) / (v.w - 120), (z1 - z0) / (v.h - 200)) * 1.05, 20, MAX_MPP);
    v.moveTo((x0 + x1) / 2 + (v.w > 700 ? 50 * v.mpp : 0), (z0 + z1) / 2); // chừa chỗ cho cột nút bên phải
  }
  /** Bản thu nhỏ của ảnh cả nước cho canvas 2D. */
  async countryImage() {
    const t = COUNTRY.tex.value;
    if (!t || this.img.country) return;
    this.img.country = t.image;
    try {
      this.img.country = await createImageBitmap(t.image, { resizeWidth: 1820, resizeHeight: 2048, resizeQuality: 'high' });
    } catch {
      /* trình duyệt cũ: dùng thẳng ảnh gốc */
    }
    this.dirty = true;
  }
  reset() {
    this.close();
    this.trail.length = 0;
    this.sel = null;
  }
  toggle() {
    if (this.open) this.close();
    else this.show();
  }
  show() {
    if (this.open || this.g.state !== 'fly' || this.g.ac.crashed || !this.shapes) return;
    this.open = true;
    this.follow = true;
    this.sel = null;
    $('map').hidden = false;
    document.body.dataset.map = '1';
    this.fit();
    const { ac, ap } = this.g,
      far = Math.max(1800, Math.hypot(ac.pos.x - ap.runway.thr.x, ac.pos.z - ap.runway.thr.z));
    this.view.mpp = clamp((far * 2.7) / Math.min(this.view.w, this.view.h), 3, ap.plan ? 1500 : 70);
    this.card();
    this.drawBig();
  }
  close() {
    this.pts?.clear();
    if (!this.open) return;
    this.open = false;
    $('map').hidden = true;
    delete document.body.dataset.map;
  }

  // ---------- Chuột và cảm ứng ----------
  bindPointer() {
    const c = this.cv,
      v = this.view,
      pts = (this.pts = new Map());
    let moved = 0,
      gap = 0;
    const at = (e) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    c.addEventListener('pointerdown', (e) => {
      if (!pts.size) moved = 0;
      pts.set(e.pointerId, at(e));
      gap = 0;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* con trỏ giả lập */
      }
    });
    c.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const q = at(e),
        dx = q.x - p.x,
        dy = q.y - p.y;
      pts.set(e.pointerId, q);
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size > 1) {
        moved = 99;
        const [a, b] = [...pts.values()],
          d = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap && d) v.zoomAt(gap / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        gap = d;
      }
      if (moved < 6) return;
      this.follow = false;
      v.pan(dx / pts.size, dy / pts.size);
      this.dirty = true;
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      gap = 0;
      if (e.type === 'pointerup' && moved < 6 && !pts.size) this.pick(at(e), e.pointerType === 'touch' ? 26 : 16);
      if (!pts.size) this.g.canvas.focus();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = this.follow ? { x: v.w / 2, y: v.h / 2 } : at(e);
        v.zoomAt(Math.exp(clamp(e.deltaY, -120, 120) * 0.0022), p.x, p.y);
        this.dirty = true;
      },
      { passive: false },
    );
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  /** Chạm vào bản đồ: ưu tiên địa điểm có tên ở gần, không thì lấy đúng chỗ chạm. */
  pick(p, r) {
    let best = null,
      bd = r;
    for (const q of [this.ilsTarget(), ...this.places, ...this.wide.filter((p) => p.mark)]) {
      if ((q.max && this.view.mpp > q.max) || this.view.mpp < q.min) continue;
      const w = this.pos(q),
        [x, y] = this.view.toScreen(w.x, w.z),
        d = Math.hypot(x - p.x, y - p.y);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    this.sel = best ? { ...best } : { ...this.view.toWorld(p.x, p.y), n: 'Điểm đã chọn' };
    this.card();
    this.dirty = true;
  }
  ilsTarget() {
    return { ils: true, n: `Điểm đón ${this.g.ap.mode.rnp ? 'RNP' : 'ILS'} ${this.g.ap.runway.name}` };
  }
  pos(t) {
    return t.ils ? ilsPoint(this.g.ap.runway) : t;
  }

  // ---------- Thẻ thông tin ----------
  /** Nhà cao nhất dọc đường bay (m so với mặt sân). */
  tallest(path) {
    let h = 0,
      a = this.g.ac.pos;
    for (const b of path) {
      const dx = b.x - a.x,
        dz = b.z - a.z,
        l = Math.hypot(dx, dz) || 1,
        { off } = this.world.site;
      for (let s = 0; s <= l; s += 28) {
        // nhà chỉ có trong 17 km quanh sân bay: đoạn ở xa thì nhảy qua
        const gap = Math.hypot(a.x + (dx * s) / l - off.x, a.z + (dz * s) / l - off.z) - 25000;
        if (gap > 0) {
          s += gap;
          continue;
        }
        for (const o of [-140, -112, -84, -56, -28, 0, 28, 56, 84, 112, 140])
          h = Math.max(h, this.world.heightAt(a.x + (dx * s - dz * o) / l, a.z + (dz * s + dx * o) / l));
      }
      a = b;
    }
    return h;
  }
  /** Đỉnh núi cao nhất trong 100 km sắp tới (y của gốc hiện hành); đất thấp hơn 100 m thì bỏ qua. */
  highest(path) {
    const { terrain } = this.g;
    if (!terrain.on) return 0;
    let h = 0,
      left = 100000,
      a = this.g.ac.pos;
    for (const b of path) {
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1,
        k = Math.min(1, left / l),
        nx = (-(b.z - a.z) / l) * 600,
        nz = ((b.x - a.x) / l) * 600;
      for (const o of [-1, 0, 1]) h = Math.max(h, terrain.maxAlong(a.x + nx * o, a.z + nz * o, a.x + (b.x - a.x) * k + nx * o, a.z + (b.z - a.z) * k + nz * o));
      left -= l;
      if (left <= 0) break;
      a = b;
    }
    return h > 100 ? h : 0;
  }
  card() {
    if (!this.open) return;
    const { ac, ap } = this.g,
      d = ac.d,
      { ui } = this,
      nav = ap.nav,
      t = this.sel || nav,
      active = same(t, nav),
      air = !ac.onGround;
    ui.set('mapFlt', `${Math.round(d.ias < 1 ? 0 : d.ias)} kt · ${Math.round(d.alt / 10) * 10} ft · ${String(Math.round(d.hdg) % 360).padStart(3, '0')}°`);
    ui.set('mapAlt', String(Math.round(ap.sel.alt)));
    ui.cls('mapAp', 'on', ap.engaged);
    ui.cls('mapLoc', 'on', ap.mode.lat === 'LOC');
    ui.cls('mapLoc', 'arm', ap.mode.armLoc);
    const kind = ap.mode.rnp ? 'RNP' : 'ILS',
      hold = ap.hold;
    ui.set('mapLoc', kind);
    ui.set('mapRnp', ap.mode.rnp ? 'Dùng ILS' : 'Dùng RNP');
    ui.set('mapIls', 'Điểm đón ' + kind);
    ui.set('mapWarn', air && !ap.engaged ? 'Autopilot đang tắt, bạn vẫn đang tự lái' : '');
    ui.cls('mapMe', 'on', this.follow);
    $('mapPlan').hidden = !ap.plan || (ap.plan.on && ap.plan.vert && ap.plan.spd);
    ui.set('mapAll', ap.plan ? 'Cả chặng' : 'Cả nước');
    $('mapCard').hidden = !t;
    if (!t) return;
    const plan = active && ap.plan?.on ? ap.plan : null, // đang bay theo lộ trình: thẻ nói về cả chặng
      path = active ? ap.navPath() : [this.pos(t)],
      way = t.ils && active && path.length > 1 ? path.slice(0, -1) : path;
    let a = ac.pos,
      len = 0;
    for (const p of way) {
      len += Math.hypot(p.x - a.x, p.z - a.z);
      a = p;
    }
    const brg = Math.round(wrap360(Math.atan2(way[0].x - ac.pos.x, -(way[0].z - ac.pos.z)) * RAD)) % 360,
      min = len / d.gs / 60;
    if (active && hold) return this.holdCard(d);
    ui.set('mapHold', 'Bay chờ tại đây');
    ui.set('mapName', plan ? `Đến ${plan.to.name}${plan.next ? ', qua ' + plan.next.name : ''}` : t.n);
    ui.set(
      'mapInfo',
      `${num(len / NM, 1)} dặm · hướng ${String(brg).padStart(3, '0')}°` +
        (air && d.gs > 30 ? ` · ${min < 1 ? 'dưới 1' : num(min)} phút` : ''),
    );
    // đường bay lúc đang vòng chưa thẳng ngay, nên chừa thêm khoảng trống 60 m
    const city = this.tallest(way),
      hill = plan ? 0 : this.highest(way), // theo lộ trình thì autopilot tự đổi độ cao, để cảnh báo địa hình lo
      top = Math.max(city, hill),
      clear = hill > city ? 300 : 60,
      { elev } = this.g.env,
      ilsAlt = ap.runway.airport.level(ILS_ALT),
      low = top > 40 && ap.sel.alt * FT - elev < top + clear,
      safe = Math.ceil((top + elev + clear) / FT / 250) * 250;
    ui.set(
      'mapHint',
      plan && !low
        ? ''
        : low
        ? `Trên đường có ${hill > city ? `núi cao ${num((hill + elev) / FT)}` : `nhà cao ${num(top / FT)}`} ft. Đặt độ cao từ ${num(safe)} ft.`
        : t.ils && ap.sel.alt > ilsAlt
          ? `Đặt độ cao ${num(ilsAlt)} ft trở xuống để bắt được ${ap.mode.rnp ? 'đường RNP' : 'tia ILS'}.`
          : active && !ap.engaged
            ? air
              ? 'Bật AP để máy bay tự bay tới.'
              : 'Cất cánh xong bật AP để máy bay tự bay tới.'
            : t.ils && active
              ? `Khi vào trục đường băng, bấm ${kind} để hạ cánh.`
              : '',
    );
    ui.cls('mapHint', 'warn', low || (!plan && !!t.ils && ap.sel.alt > ilsAlt));
    $('mapGo').hidden = active;
    $('mapStop').hidden = !active;
    $('mapDrop').hidden = active;
    $('mapHold').hidden = !air;
  }
  /** Thẻ khi đang bay chờ: số vòng và thời gian còn chờ được theo nhiên liệu. */
  holdCard(d) {
    const { ac, ap, flow } = this.g,
      { ui } = this,
      h = ap.hold,
      left = ap.plan ? (ap.plan.left || 0) + 8 * NM : 25 * NM,
      min = holdMinutes(ac, flow ? flow.needFuel() : burnFor(left) + HOLD_FUEL);
    ui.set('mapName', `Bay chờ tại ${ap.nav.n}`);
    ui.set('mapInfo', `${h.entry ? `Đã xong ${h.laps} vòng` : `Còn ${num(Math.hypot(ap.nav.x - ac.pos.x, ap.nav.z - ac.pos.z) / NM, 1)} dặm tới điểm chờ`} · ${Math.round(d.ias)} kt`);
    ui.set('mapHint', min < 1 ? 'Nhiên liệu đã sát mức dự trữ: thoát vòng chờ ngay.' : `Nhiên liệu còn cho khoảng ${num(Math.floor(min))} phút bay chờ nữa.`);
    ui.cls('mapHint', 'warn', min < 10);
    ui.set('mapHold', 'Thoát vòng chờ');
    $('mapHold').hidden = false;
    $('mapGo').hidden = $('mapStop').hidden = $('mapDrop').hidden = true;
  }

  // ---------- Vẽ ----------
  update(dt) {
    const { ac } = this.g,
      l = this.trail.at(-1);
    if (!l || Math.hypot(ac.pos.x - l[0], ac.pos.z - l[1]) > (ac.onGround ? 12 : clamp(ac.pos.y * 0.1, 60, 700))) {
      this.trail.push([ac.pos.x, ac.pos.z]);
      if (this.trail.length > 4000) this.trail.splice(0, 1000);
    }
    if (!this.shapes) return;
    if (!this.img.country && COUNTRY.tex.value) this.countryImage();
    if (this.open) {
      this.tBig += dt;
      this.tCard += dt;
      if (this.tCard > 0.25) {
        this.tCard = 0;
        this.card();
      }
      if (this.dirty || this.tBig > 0.05) {
        this.tBig = 0;
        this.dirty = false;
        this.drawBig();
      }
      return;
    }
    const want = ac.onGround ? 1500 : clamp(4500 + ac.pos.y * 4, 5000, 12000);
    this.miniHalf = lerp(this.miniHalf, want, Math.min(1, dt * 0.8));
    this.tMini += dt;
    if (this.tMini > 0.08) {
      this.tMini = 0;
      this.drawMini();
    }
  }
  /** Khớp số điểm ảnh của canvas với cỡ hiển thị; false nếu đang bị ẩn. */
  size(c, v) {
    const w = c.clientWidth,
      h = c.clientHeight,
      k = Math.min(devicePixelRatio || 1, 2);
    if (!w || !h) return false;
    v.w = w;
    v.h = h;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) {
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
    }
    v.k = k;
    return true;
  }
  fit() {
    return this.size(this.cv, this.view);
  }
  drawMini() {
    const v = this.mini,
      { ac } = this.g;
    if (!this.size(this.miniCv, v)) return;
    v.bound(this.world.site.off, ac.pos);
    v.moveTo(ac.pos.x, ac.pos.z);
    v.mpp = (this.miniHalf * 2) / v.w;
    v.rot = -ac.d.psi;
    const g = this.miniCv.getContext('2d');
    this.scene(g, v, true);
    // chữ chạy quanh khung: B chỉ hướng bắc, mã IATA chỉ về sân bay khi sân bay ở ngoài khung
    const edge = (s, a, col, px, pad) => {
      const r = v.w / 2 - pad,
        k = Math.min(r / Math.abs(Math.cos(a) || 1e-6), r / Math.abs(Math.sin(a) || 1e-6));
      this.label(g, s, v.w / 2 + Math.cos(a) * k, v.h / 2 + Math.sin(a) * k, col, px, 'center');
    };
    edge('B', v.rot - Math.PI / 2, '#ff8a70', 12, 11);
    const site = this.g.ap.runway.airport,
      [x, y] = v.toScreen(site.off.x, site.off.z);
    if (x < 0 || y < 0 || x > v.w || y > v.h) edge(site.iata, Math.atan2(y - v.h / 2, x - v.w / 2), COL.ils, 11, 17);
  }
  drawBig() {
    const v = this.view,
      { ac } = this.g;
    if (!this.fit()) return;
    v.bound(null, null, this.box);
    if (v.mpp > 90 && !this.img.country) loadCountry().then(() => this.countryImage());
    if (this.follow) v.moveTo(ac.pos.x, ac.pos.z);
    v.rot = this.headingUp ? -ac.d.psi : 0;
    const g = this.cv.getContext('2d');
    this.scene(g, v, false);
    this.scaleBar(g, v);
  }
  scene(g, v, mini) {
    const { ac, ap, traffic } = this.g,
      m = v.mpp,
      S = this.shapes,
      { near, far, core, mid, country: land } = this.img,
      { off } = this.world.site;
    g.setTransform(v.k, 0, 0, v.k, 0, 0);
    g.fillStyle = '#142235';
    g.fillRect(0, 0, v.w, v.h);
    g.imageSmoothingQuality = 'high';
    g.lineJoin = g.lineCap = 'round';
    g.save();
    // hệ toạ độ thế giới: đơn vị là mét
    g.translate(v.w / 2, v.h / 2);
    g.rotate(v.rot);
    g.scale(1 / m, 1 / m);
    g.translate(-v.x, -v.z);
    const reach = Math.hypot(v.w, v.h) * 0.5 * m,
      out = Math.max(Math.abs(v.x - off.x), Math.abs(v.z - off.z)) + reach;
    if (land && out > FAR / 2) {
      const b = this.box;
      g.drawImage(land, b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }
    // ảnh vệ tinh và hình vẽ sân bay nằm trong hệ riêng của sân bay
    g.translate(off.x, off.z);
    if (far && out > NEAR / 2) g.drawImage(far, -FAR / 2, -FAR / 2, FAR, FAR); // chồng lên ảnh cả nước, nét hơn
    if (mid && out > NEAR / 2) g.drawImage(mid, -FAR / 4, -FAR / 4, FAR / 2, FAR / 2);
    if (near && (m > 14 || out > NEAR / 4 || !core)) g.drawImage(near, -NEAR / 2, -NEAR / 2, NEAR, NEAR);
    if (core && m <= 14) g.drawImage(core, -NEAR / 4, -NEAR / 4, NEAR / 2, NEAR / 2);
    g.fillStyle = 'rgba(9, 18, 31, 0.3)';
    g.fillRect(v.x - off.x - reach, v.z - off.z - reach, reach * 2, reach * 2);
    // sân bay
    if (m < 45) {
      g.fillStyle = 'rgba(70, 92, 84, 0.55)';
      g.fill(S.area);
      g.fillStyle = '#69737f';
      g.fill(S.apron);
      g.strokeStyle = '#7d8793';
      g.lineWidth = Math.max(23, 0.8 * m);
      if (m < 25) g.stroke(S.taxi);
      if (m < 6) {
        g.strokeStyle = 'rgba(247, 200, 60, 0.75)';
        g.lineWidth = Math.max(0.6, 1.2 * m);
        g.stroke(S.taxi);
      }
      g.fillStyle = '#b9c6d6';
      g.fill(S.bld);
    }
    g.translate(-off.x, -off.z);
    const runways = this.g.airports.list.flatMap((a) => a.runways);
    for (const r of runways) {
      g.lineCap = 'butt';
      g.strokeStyle = '#f3f5f7';
      g.lineWidth = Math.max(r.width + 2 * m, 4 * m);
      this.path(g, [r.a, r.b]);
      g.strokeStyle = '#20262e';
      g.lineWidth = Math.max(r.width, 2 * m);
      this.path(g, [r.a, r.b]);
    }
    // trục ILS của đường băng đang chọn
    const rw = ap.runway;
    g.strokeStyle = COL.ils;
    g.lineWidth = 1.5 * m;
    g.setLineDash([9 * m, 7 * m]);
    this.path(g, [rw.thr, ilsPoint(rw, 12)]);
    g.setLineDash([]);
    // vệt đã bay
    if (this.trail.length > 1) {
      g.strokeStyle = COL.trail;
      g.globalAlpha = 0.6;
      g.lineWidth = 2 * m;
      g.beginPath();
      for (const q of this.trail) g.lineTo(q[0], q[1]);
      g.lineTo(ac.pos.x, ac.pos.z);
      g.stroke();
      g.globalAlpha = 1;
    }
    // vạch dẫn lăn của chuyến đầy đủ
    const taxi = this.g.flow?.nav;
    if (taxi && m < 45) {
      const o = taxi.airport.off;
      g.strokeStyle = COL.nav;
      g.lineWidth = Math.max(5, 3 * m);
      g.beginPath();
      g.lineTo(...taxi.route.at(taxi.s).map((q, i) => q + (i ? o.z : o.x)));
      taxi.route.pts.forEach((p, i) => taxi.route.cum[i] > taxi.s && g.lineTo(p[0] + o.x, p[1] + o.z));
      g.stroke();
    }
    const legs = ap.navPath();
    if (legs.length) {
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(4, 20, 12, 0.7)';
      g.lineWidth = 5.5 * m;
      this.path(g, [ac.pos, ...legs]);
      g.strokeStyle = COL.nav;
      g.lineWidth = 3 * m;
      this.path(g, [ac.pos, ...legs]);
      if (ap.hold) {
        const ring = holdShape(ap.nav);
        if (ring.length) this.path(g, ring);
      }
    }
    g.restore();

    // ký hiệu và chữ: luôn đứng thẳng, cỡ không đổi
    const at = (p) => v.toScreen(p.x, p.z),
      seen = ([x, y], q = 30) => x > -q && y > -q && x < v.w + q && y < v.h + q;
    if (!mini) {
      if (m < 2)
        for (const s of this.stands) {
          const p = at(s);
          if (s.ref && seen(p)) this.label(g, s.ref, p[0], p[1], '#ffe9a8', 10, 'center');
        }
      if (m < 5)
        for (const t of this.taxiNames) {
          const p = at(t);
          if (seen(p)) this.label(g, t.n, p[0], p[1], '#f7c83c', 11, 'center');
        }
    }
    if (m < 20) // xa hơn nữa thì tên hai đường băng chồng lên nhau
      for (const r of runways)
        for (const [i, p, s] of [
          [0, r.a, -1],
          [1, r.b, 1],
        ]) {
          const o = (mini ? 13 : 18) * m,
            q = at({ x: p.x + r.dir.x * s * o, z: p.z + r.dir.z * s * o });
          if (seen(q)) this.label(g, r.names[i], q[0], q[1], '#fff', mini ? 10 : 13, 'center');
        }
    for (const w of this.places) {
      if (m > w.max || (mini && !w.mark)) continue;
      const p = at(w);
      if (!seen(p)) continue;
      if (w.mark) {
        g.fillStyle = w.mark === 'lm' ? '#ffb02e' : COL.ils;
        g.strokeStyle = '#0b1625';
        g.lineWidth = 1.5;
        g.beginPath();
        if (w.mark === 'lm') g.rect(p[0] - 4, p[1] - 4, 8, 8);
        else {
          g.moveTo(p[0], p[1] - 6);
          g.lineTo(p[0] + 6, p[1] + 4.5);
          g.lineTo(p[0] - 6, p[1] + 4.5);
          g.closePath();
        }
        g.fill();
        g.stroke();
        if (!(mini && w.mark === 'fix')) this.label(g, w.n, p[0] + 9, p[1], '#fff', mini ? 10 : 12.5);
      } else this.label(g, m > 4 && w.short ? w.short : w.n, p[0], p[1], '#fff', 12, 'center');
    }
    for (const w of this.wide) {
      if (m < w.min || (mini && w.mark !== 'fix')) continue;
      const p = at(w);
      if (!seen(p)) continue;
      if (!w.mark) {
        if (m > 150) this.label(g, w.n, Math.min(p[0], this.view.w - 230), p[1], '#fff', 12.5, 'center');
        continue;
      }
      g.fillStyle = w.mark === 'ap' ? '#fff' : COL.ils;
      g.strokeStyle = '#0b1625';
      g.lineWidth = 1.5;
      g.beginPath();
      if (w.mark === 'ap') g.arc(p[0], p[1], 5.5, 0, 7);
      else {
        g.moveTo(p[0], p[1] - 5);
        g.lineTo(p[0] + 5, p[1] + 4);
        g.lineTo(p[0] - 5, p[1] + 4);
        g.closePath();
      }
      g.fill();
      g.stroke();
      const on = legs.some((q) => q.n && q.n === w.short);
      if (w.mark === 'ap') this.label(g, w.n, p[0] + 10, p[1], '#fff', 13.5);
      else if (on || (!mini && m < 900)) this.label(g, m < 500 && !mini ? w.n : w.short, p[0] + 9, p[1], '#ffd0f6', mini ? 10 : 11.5);
    }
    if (!mini && m < 700) {
      const p = at(ilsPoint(rw));
      g.fillStyle = COL.ils;
      g.strokeStyle = '#0b1625';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(p[0], p[1] - 7);
      g.lineTo(p[0] + 7, p[1]);
      g.lineTo(p[0], p[1] + 7);
      g.lineTo(p[0] - 7, p[1]);
      g.closePath();
      g.fill();
      g.stroke();
      if (seen(p)) this.label(g, `Đón ${ap.mode.rnp ? 'RNP' : 'ILS'} ${rw.name}`, p[0] + 12, p[1], '#ffd0f6', 12.5);
    }
    if (traffic.group.visible && m < 300) {
      const t = traffic.group.position,
        p = at(t);
      if (seen(p)) {
        this.plane(g, p, Math.atan2(traffic.rw.dir.x, -traffic.rw.dir.z) + v.rot, mini ? 7 : 9, COL.traffic);
        if (!mini) this.label(g, `${num(Math.round(Math.max(0, t.y - 3.4) / FT / 100) * 100)} ft`, p[0] + 13, p[1], COL.traffic, 11.5);
      }
    }
    for (const t of mini ? [ap.nav] : [ap.nav, this.sel]) {
      if (!t) continue;
      const [x, y] = at(this.pos(t));
      g.strokeStyle = t === ap.nav || same(t, ap.nav) ? COL.nav : COL.pin;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, y, mini ? 6 : 12, 0, 7);
      g.stroke();
    }
    this.plane(g, at(ac.pos), ac.d.psi + v.rot, mini ? 11 : 14, COL.plane);
  }
  path(g, pts) {
    g.beginPath();
    for (const p of pts) g.lineTo(p.x, p.z);
    g.stroke();
  }
  label(g, s, x, y, col, px, al = 'left') {
    g.font = `600 ${px}px "Be Vietnam Pro", "Segoe UI", sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(6, 13, 23, 0.85)';
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.strokeText(s, x, y);
    g.fillStyle = col;
    g.fillText(s, x, y);
  }
  /** Bóng máy bay nhìn từ trên, mũi quay theo góc a. */
  plane(g, [x, y], a, r, col) {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(r / 10, r / 10);
    g.beginPath();
    const half = [
      [0, -11],
      [1.7, -8],
      [1.7, -3],
      [10.5, 3],
      [10.5, 5],
      [1.7, 2.4],
      [1.3, 7.5],
      [4.4, 10],
      [4.4, 11.4],
      [0, 10.2],
    ];
    for (const [px, py] of half) g.lineTo(px, py);
    for (const [px, py] of half.reverse()) g.lineTo(-px, py);
    g.closePath();
    g.strokeStyle = '#0b1625';
    g.lineWidth = 2.4;
    g.stroke();
    g.fillStyle = col;
    g.fill();
    g.restore();
  }
  scaleBar(g, v) {
    const nm = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].findLast((q) => (q * NM) / v.mpp < 150) || 0.1,
      w = (nm * NM) / v.mpp,
      narrow = v.w < 560, // màn hình dọc: góc dưới đã có thẻ thông tin
      x = narrow ? 16 : v.w - 16 - w,
      y = narrow ? 122 : v.h - 30;
    for (const [c, lw] of [
      ['rgba(6, 13, 23, 0.85)', 5],
      ['#fff', 2],
    ]) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(x, y - 5);
      g.lineTo(x, y);
      g.lineTo(x + w, y);
      g.lineTo(x + w, y - 5);
      g.stroke();
    }
    this.label(g, `${num(nm, nm < 1 ? 1 : 0)} dặm`, x + w / 2, y - 11, '#fff', 11.5, 'center');
  }
}
