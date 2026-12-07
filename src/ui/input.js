import { approach, clamp } from '../sim/units.js';

const STICK = {
  ArrowUp: ['pitch', -1],
  ArrowDown: ['pitch', 1],
  ArrowLeft: ['roll', -1],
  ArrowRight: ['roll', 1],
  KeyA: ['yaw', -1],
  KeyD: ['yaw', 1],
};

/** Gom bàn phím, chuột, tay cầm, cảm ứng thành trục điều khiển và lệnh. */
export class Input {
  constructor(el, onCmd) {
    this.keys = new Set();
    this.onCmd = onCmd;
    this.enabled = false;
    this.allowTab = false;
    this.axis = { pitch: 0, roll: 0, yaw: 0 };
    this.hold = { pitch: 0, roll: 0, yaw: 0 };
    this.touch = { pitch: 0, roll: 0, yaw: 0, active: false, brake: 0, rev: 0 };
    this.look = { dx: 0, dy: 0, zoom: 0, dragging: false };
    this.pad = null;
    this.padPrev = [];
    this.mouse = { x: 0, y: 0, moved: false };
    addEventListener('keydown', (e) => {
      if (!this.enabled || e.target.closest?.('input,select,textarea')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.code === 'Space' || e.code === 'Enter') && e.target.closest?.('button')) return; // để nút đang chọn tự xử lý
      if (e.code === 'Tab' && this.allowTab) return;
      if (
        [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Space',
          'Tab',
          'PageUp',
          'PageDown',
          'Slash',
          'Home',
          'End',
        ].includes(e.code)
      )
        e.preventDefault();
      if (!e.repeat) onCmd(e.code, e);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    let id = null,
      px = 0,
      py = 0,
      dist = 0,
      down = 0;
    const pts = new Map();
    el.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      el.focus?.();
      pts.set(e.pointerId, e);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* con trỏ giả lập */
      }
      id = e.pointerId;
      px = e.clientX;
      py = e.clientY;
      down = 0;
      this.look.dragging = true;
      this.look.button = e.button;
    });
    el.addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.moved = true;
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, e);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()],
          d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        if (dist) this.look.zoom += (dist - d) * 0.006;
        dist = d;
        return;
      }
      if (e.pointerId !== id) return;
      this.look.dx += e.clientX - px;
      this.look.dy += e.clientY - py;
      down += Math.abs(e.clientX - px) + Math.abs(e.clientY - py);
      px = e.clientX;
      py = e.clientY;
    });
    const up = (e) => {
      if (pts.delete(e.pointerId) && down < 6 && e.type === 'pointerup') this.onClick?.(e);
      if (pts.size < 2) dist = 0;
      if (!pts.size) this.look.dragging = false;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        if (!this.onWheel?.(e)) this.look.zoom += clamp(e.deltaY, -120, 120) * 0.0016;
      },
      { passive: false },
    );
  }
  down(...c) {
    return c.some((k) => this.keys.has(k));
  }

  /** Cập nhật trục cần lái; trả về các giá trị liên tục. */
  update(dt) {
    const tgt = { pitch: 0, roll: 0, yaw: 0 };
    for (const [k, [a, s]] of Object.entries(STICK)) if (this.keys.has(k)) tgt[a] += s;
    const fine = this.down('ShiftLeft', 'ShiftRight') ? 0.45 : 1;
    for (const a of ['pitch', 'roll', 'yaw']) {
      const t = tgt[a];
      this.hold[a] = t ? this.hold[a] + dt : 0;
      // giữ càng lâu cần càng lệch nhiều: chạm nhẹ = chỉnh nhẹ
      const max = (a === 'pitch' ? 0.3 + Math.min(0.5, this.hold[a] * 0.4) : 0.45 + Math.min(0.55, this.hold[a] * 0.7)) * fine;
      this.axis[a] = approach(this.axis[a], t * max, t && Math.sign(t) === Math.sign(this.axis[a] || t) ? 2.4 : 5.5, dt);
    }
    const out = { ...this.axis, thr: 0, thrAbs: null, brake: this.down('Space', 'KeyB') ? 1 : 0, rev: this.down('KeyR') ? 1 : 0 };
    if (this.down('KeyW', 'PageUp', 'Equal')) out.thr += 1;
    if (this.down('KeyS', 'PageDown', 'Minus')) out.thr -= 1;
    if (this.touch.active) {
      out.pitch = this.touch.pitch;
      out.roll = this.touch.roll;
    }
    if (this.touch.yaw) out.yaw = this.touch.yaw;
    if (this.touch.brake) out.brake = 1;
    if (this.touch.rev) out.rev = 1;
    const p = [...(navigator.getGamepads?.() || [])].find((q) => q && q.connected && q.axes.length >= 2);
    if (p) {
      const dz = (v) => {
        const a = Math.abs(v);
        return a < 0.1 ? 0 : Math.sign(v) * Math.pow((a - 0.1) / 0.9, 1.6);
      };
      const r = dz(p.axes[0]),
        q = dz(p.axes[1]),
        b = (i) => p.buttons[i]?.value || 0;
      if (r || q) {
        out.roll = r;
        out.pitch = q;
      }
      const t = b(7) - b(6);
      if (Math.abs(t) > 0.06) out.thr += t * 1.1;
      if (b(4)) out.yaw = -0.8;
      if (b(5)) out.yaw = 0.8;
      if (b(1)) out.brake = 1;
      if (b(3)) out.rev = 1;
      if (p.axes.length >= 4) {
        this.look.dx += dz(p.axes[2]) * 14;
        this.look.dy += dz(p.axes[3]) * 10;
      }
      const map = { 0: 'KeyG', 2: 'KeyC', 8: 'KeyH', 9: 'Escape', 12: 'KeyV', 13: 'KeyF', 14: 'KeyK', 15: 'KeyZ' };
      for (const [i, c] of Object.entries(map)) {
        const on = b(i) > 0.5;
        if (on && !this.padPrev[i] && this.enabled) this.onCmd(c, {});
        this.padPrev[i] = on;
      }
      this.pad = p.id;
    }
    return out;
  }
  reset() {
    this.keys.clear();
    this.axis = { pitch: 0, roll: 0, yaw: 0 };
    this.look.dx = this.look.dy = this.look.zoom = 0;
  }
}
