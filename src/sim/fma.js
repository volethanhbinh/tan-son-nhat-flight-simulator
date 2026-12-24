import { FPM } from './units.js';
import { RNP_MIN } from './autopilot.js';

// Nội dung bảng mode (FMA), dùng chung cho màn hình PFD và khung autopilot ngoài buồng lái.
// Màu: g đang hoạt động, c chờ sẵn, w trạng thái, a cảnh báo.

export const COLS = ['thr', 'vert', 'lat', 'app', 'sts'];
const cell = (t = '', c = 'g', t2 = '', c2 = 'c') => ({ t, c, t2, c2 });

/** { thr, vert, lat, app, sts, both, note }: mỗi cột { t, c, t2, c2 }; both: chữ chiếm cả cột dọc và ngang. */
export function fma(ac, ap) {
  const { d } = ac,
    m = ap.mode,
    air = !ac.onGround,
    on = (ap.engaged || ap.fd) && air,
    gs = m.vert === 'GS',
    climb = ap.sel.alt > d.alt;
  let thr = cell();
  if (ac.alphaFloor) thr = cell('A.FLOOR', 'a');
  else if (m.athr === 'TOGA' || (!ap.athr && !air && ac.lever > 0.9)) thr = cell('MAN TOGA', 'w');
  else if (ap.athr) thr = cell(m.thr || m.athr || 'THR');
  const armV = m.armGs ? (m.rnp ? 'FINAL' : 'G/S') : on && ['CLB', 'DES'].includes(m.vert) ? 'ALT' : '',
    armL = m.armLoc ? (m.rnp ? 'APP NAV' : 'LOC') : '';
  let vert = '',
    lat = '',
    both = '';
  if (on) {
    vert = {
      ALT: m.cap ? 'ALT*' : 'ALT',
      CRZ: m.cap ? 'ALT*' : 'ALT CRZ',
      VS: `V/S ${ap.sel.vs >= 0 ? '+' : '-'}${Math.abs(ap.sel.vs)}`,
      OP: climb ? 'OP CLB' : 'OP DES',
      CLB: 'CLB',
      DES: 'DES',
      GS: 'G/S',
      SRS: 'SRS',
    }[m.vert];
    lat = m.lat === 'GA' ? 'GA TRK' : m.lat === 'LOC' && m.rnp ? 'APP NAV' : m.lat;
    if (gs && ap.flare) both = 'FLARE';
    else if (gs && m.rnp) both = 'FINAL APP';
  }
  const app = !gs ? cell() : m.rnp ? cell('MINIMUM', 'w', String(RNP_MIN), 'c') : cell('CAT3', 'w', 'DUAL', 'w');
  return {
    thr,
    vert: cell(both ? '' : vert, 'g', armV),
    lat: cell(both ? '' : lat, 'g', armL),
    app,
    sts: cell(ap.engaged ? 'AP1' : '', 'w', ap.athr ? 'A/THR' : '', m.athr === 'TOGA' ? 'c' : 'w'),
    both,
    note: on && m.drag ? 'MORE DRAG' : '',
  };
}

/** Nhớ lúc từng mode đổi, để đóng khung mode vừa đổi trong 10 giây. */
export class FmaWatch {
  constructor() {
    this.last = {};
    this.at = {};
  }
  /** f: kết quả của fma(); t: giây. Trả về tập tên cột đang phải đóng khung (thr, vert, lat, both). */
  update(f, t) {
    const now = { thr: f.thr.t, vert: f.vert.t.replace(/^V\/S.*/, 'V/S'), lat: f.lat.t, both: f.both },
      box = {};
    for (const k in now) {
      if (this.last[k] !== undefined && now[k] !== this.last[k]) this.at[k] = t;
      this.last[k] = now[k];
      const age = t - (this.at[k] ?? -99);
      box[k] = !!now[k] && age >= 0 && age < 10;
    }
    return box;
  }
}

/** Các lý do khiến tiếp cận chưa ổn định, rỗng là đạt. Chỉ xét khi đang bám đường dốc hoặc trục. */
export function unstable(ac, ap) {
  const { d } = ac,
    i = ap.ils,
    out = [];
  if (!i?.valid) return out;
  if (d.ias > d.vapp + 20) out.push(`nhanh hơn ${Math.round(d.ias - d.vapp)} kt`);
  else if (d.ias < d.vapp - 5) out.push('chậm quá');
  if (!ac.gearDown) out.push('chưa thả càng');
  if (ac.flapLever < 3) out.push('chưa đủ cánh tà');
  if (Math.abs(i.locDots) > 1) out.push('lệch trục');
  if (Math.abs(i.gsDots) > 1) out.push(i.gsDots > 0 ? 'cao hơn đường dốc' : 'thấp hơn đường dốc');
  if (d.vs < -1200 * FPM) out.push('xuống quá nhanh');
  return out;
}
