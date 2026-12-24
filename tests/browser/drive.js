import { Pilot } from '../pilot.js';

// Chạy thử chuyến đầy đủ trong trình duyệt bằng phi công ảo, qua đúng vòng lặp và lệnh của game.
// Ở bản dev, mở console: const t = await import('/tests/browser/drive.js'); await t.start(); await t.drive(600);

let pilot = null;
export const errs = [];
addEventListener('error', (e) => errs.push(e.message));
addEventListener('unhandledrejection', (e) => errs.push(String(e.reason)));

/** Vào chuyến đầy đủ. mode: 'guide' hoặc 'real'. */
export async function start(mode = 'guide', view = 'cockpit') {
  const g = window.game;
  Object.assign(g.opt, { mission: 'full', mode, view });
  g.audio.setMuted(true);
  await g.startFlight();
  g.ui.flight.pick.mode = mode;
  document.getElementById('plGo').click();
  await new Promise((r) => setTimeout(r, 1500));
  take();
}
/** Phi công ảo cầm lái. */
export function take() {
  const g = window.game,
    st = { yaw: 0, pitch: 0, roll: 0, brake: 0, rev: 0 };
  g.input.update = () => ({ pitch: st.pitch, roll: st.roll, yaw: st.yaw, thr: 0, thrAbs: null, brake: st.brake, rev: st.rev });
  pilot = new Pilot(g.flow, {
    key: (c) => g.cmd(c),
    sw: (id) => g.cmd('sw:' + id),
    set: (o) => {
      Object.assign(st, o);
      if (o.lever !== null) g.ac.lever = o.lever;
    },
  });
  return pilot;
}
/** Trả tay lái cho người chơi. */
export function release() {
  delete window.game.input.update;
  pilot = null;
}
export const status = () => {
  const g = window.game,
    f = g.flow;
  return { t: g.flightT | 0, state: g.state, phase: f?.phase.id, item: f?.current()?.key, says: f?.guide()?.t, gs: g.ac.d.gs | 0, alt: g.ac.d.alt | 0, warp: g.warp.rate, faults: f?.faults.map((q) => q.id), errs };
};
/** Chạy nhanh sec giây mô phỏng, hoặc tới khi until(game) đúng. warp: bấm tua nhanh như người chơi. */
export async function drive(sec, until = () => false, { warp = true, real = false } = {}) {
  const g = window.game,
    t0 = g.flightT;
  let n = 0;
  pilot.readback = real;
  while (g.flightT - t0 < sec && g.state === 'fly' && !until(g)) {
    if (real) g.flow.real = false; // chế độ Thực tế không có lời nhắc: cho phi công ảo đọc lời nhắc ẩn
    pilot.update(0.05 * g.warp.rate);
    if (real) g.flow.real = true;
    if (warp && n % 100 === 0 && g.warp.rate < 16 && !g.flow.busyNow() && !g.ac.onGround && g.ap.engaged) g.cmd('KeyX');
    g.simulate(0.05);
    if (++n % 300 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return status();
}
