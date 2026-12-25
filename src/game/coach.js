import { DEG, RAD, NM, FPM } from '../sim/units.js';

const k = (s) => `<kbd>${s}</kbd>`;
const r5 = (v) => Math.round(v / 5) * 5;
const num = (v) => (v < 1000 ? String(v) : v.toLocaleString('vi-VN'));
/** Phía mà máy bay phải tới để vào tiếp cận đường băng này. */
const side = (rw) => ['nam', 'tây', 'bắc', 'đông'][Math.round(rw.hdgDeg / 90) % 4];

/**
 * Huấn luyện viên: danh sách bước, mỗi bước có lời nhắc và điều kiện hoàn thành.
 * t(g) -> chuỗi, ok(g) -> boolean. g = { ac, d, ap, site, push, pushed }
 */
const TAKEOFF = [
  {
    n: 'Chuẩn bị',
    t: ({ ac }) =>
      ac.flapLever === 0
        ? `Nhấn ${k('F')} để thả cánh tà nấc 1.`
        : `Cánh tà đã ở nấc ${ac.flapLever}. Nhấn ${k('N')} để nhả phanh tay.`,
    ok: ({ ac }) => ac.flapLever > 0 && !ac.parkBrake,
  },
  { n: 'Tăng ga', t: () => `Giữ ${k('W')} đẩy cần ga lên hết cỡ (TOGA).`, ok: ({ ac }) => ac.lever > 0.9 },
  {
    n: 'Chạy đà',
    t: ({ d }) =>
      `Giữ tim đường băng bằng ${k('A')} ${k('D')}. Đến ${r5(d.vr)} kt sẽ ngóc mũi. Hiện tại ${Math.round(d.ias)} kt.`,
    ok: ({ d, ac }) => d.ias > d.vr - 2 || !ac.onGround,
  },
  {
    n: 'Nhấc mũi',
    t: ({ d }) => `Giữ ${k('↓')} để nâng mũi lên khoảng 12 đến 15 độ. Hiện tại ${Math.round(d.theta * RAD)} độ.`,
    ok: ({ d }) => d.raFt > 35,
  },
  { n: 'Đã rời đất', t: () => `Nhấn ${k('G')} để thu càng. Giữ mũi khoảng 15 độ.`, ok: ({ ac }) => !ac.gearDown },
  {
    n: 'Lấy độ cao',
    t: ({ d, site }) =>
      `Thả phím ra, máy bay tự giữ đường bay. Leo tới ${num(site.level(800))} ft, hiện tại ${Math.round(d.alt / 10) * 10} ft.`,
    ok: ({ d, site }) => d.alt > site.level(800),
  },
  {
    n: 'Giảm ga',
    t: () => `Nhấn ${k('S')} kéo ga về vạch CL (khoảng 70%), rồi nhấn ${k('↑')} hạ mũi còn khoảng 10 độ.`,
    ok: ({ ac, ap }) => ac.lever < 0.82 || ap.athr,
  },
  {
    n: 'Thu cánh tà',
    t: ({ d }) => `Khi tốc độ trên ${r5(d.sSpeed)} kt, nhấn ${k('V')} để thu hết cánh tà. Hiện tại ${Math.round(d.ias)} kt.`,
    ok: ({ ac }) => ac.flapLever === 0,
  },
  {
    n: 'Bay tự do',
    t: () => `Cất cánh hoàn tất. Nhấn ${k('Z')} bật autopilot và ${k('T')} bật ga tự động để ngắm cảnh, hoặc vòng lại hạ cánh.`,
    ok: ({ stay }) => stay > 14,
  },
];

const LANDING = [
  {
    n: 'Tiếp cận',
    t: ({ ap }) =>
      `Đường băng ở ngay phía trước, ga tự động đang giữ tốc độ. Dùng phím mũi tên giữ hai ${ap.mode.rnp ? 'mốc lệch RNP' : 'điểm hồng ILS'} nằm giữa vạch. ${ap.mode.rnp ? 'Muốn autopilot bay giúp tới 400 ft' : 'Muốn máy bay tự hạ cánh'}: nhấn ${k('Z')} rồi ${k('T')}.`,
    ok: ({ stay, ap }) => stay > 11 || ap.ils?.dist < 12500,
  },
  {
    n: 'Thả càng',
    t: () => `Nhấn ${k('G')} để thả càng, rồi ${k('F')} để thả cánh tà nấc 3.`,
    ok: ({ ac }) => ac.gearDown && ac.flapLever >= 3,
  },
  {
    n: 'Cấu hình hạ cánh',
    t: ({ d, ap }) =>
      d.ias > 177
        ? `Giảm ga xuống dưới 177 kt rồi nhấn ${k('F')} để thả cánh tà FULL. Hiện tại ${Math.round(d.ias)} kt.`
        : `Nhấn ${k('F')} lần nữa để thả cánh tà FULL, ${ap.athr ? 'ga tự động sẽ đưa tốc độ về' : 'rồi giảm ga về khoảng'} ${Math.round(d.vapp)} kt.`,
    ok: ({ ac }) => ac.flapLever >= 4,
  },
  {
    n: 'Sẵn sàng phanh',
    t: ({ ac }) =>
      ac.spoilerArmed ? `Nhấn ${k('O')} chọn phanh tự động MED.` : `Nhấn ${k('J')} để cánh cản tự bung khi chạm đất.`,
    ok: ({ ac }) => ac.spoilerArmed && ac.autobrake > 0,
  },
  {
    n: 'Giữ ổn định',
    t: ({ d, ap }) => {
      const i = ap.ils;
      let h = 'Rất tốt, giữ nguyên.';
      if (i?.gsValid && i.gsDots > 0.7) h = 'Đang cao: hạ mũi nhẹ hoặc bớt ga.';
      else if (i?.gsValid && i.gsDots < -0.7) h = 'Đang thấp: ngóc mũi nhẹ và thêm ga.';
      else if (i?.valid && i.locDots > 0.5) h = 'Lệch phải: nghiêng nhẹ sang trái.';
      else if (i?.valid && i.locDots < -0.5) h = 'Lệch trái: nghiêng nhẹ sang phải.';
      else if (d.ias > d.vapp + 12) h = 'Hơi nhanh: bớt ga.';
      else if (d.ias < d.vapp - 6) h = 'Hơi chậm: thêm ga.';
      return `${h} Tốc độ ${Math.round(d.ias)}/${Math.round(d.vapp)} kt, đèn PAPI chuẩn là 2 đỏ 2 trắng.`;
    },
    ok: ({ d }) => d.raFt < 55,
  },
  {
    n: 'Kéo bằng',
    t: ({ ap }) => `${ap.athr ? 'Ga đang tự thu về.' : `Kéo ga về 0 (${k('S')}).`} Giữ nhẹ ${k('↓')} để nâng mũi và chạm đất êm.`,
    ok: ({ ac }) => ac.onGround,
  },
  {
    n: 'Chạy trên băng',
    t: () => `Giữ ${k('R')} đảo chiều lực đẩy và ${k('Space')} để phanh. Giữ tim bằng ${k('A')} ${k('D')}.`,
    ok: ({ d }) => d.gs < 12,
  },
];

/** Bay lại: lên theo hướng đường băng, thu gọn, rồi autopilot vòng về tiếp cận lần nữa. */
const AROUND = [
  {
    n: 'Bay lại',
    t: ({ ap, ac }) =>
      `${ap.engaged ? 'Ga TOGA, autopilot đang leo.' : 'Ga TOGA: nâng mũi khoảng 15 độ theo Flight Director.'} ${ac.flapLever > 3 ? `Nhấn ${k('V')} thu một nấc cánh tà.` : `Khi đã lên đều, nhấn ${k('G')} thu càng.`}`,
    ok: ({ ac }) => ac.flapLever < 4 && !ac.gearDown,
  },
  {
    n: 'Tăng tốc',
    t: ({ ap, ac, d }) =>
      ap.toga
        ? 'Lên 1.500 ft ga tự động sẽ hoạt động lại và máy bay tăng tốc.'
        : ac.flapLever > 1
          ? d.ias > d.fSpeed
            ? `Nhấn ${k('V')} thu cánh tà về nấc ${ac.flapLever - 1}.`
            : `Chờ trên ${Math.ceil(d.fSpeed)} kt để thu tiếp cánh tà. Hiện tại ${Math.round(d.ias)} kt.`
          : ap.engaged
            ? 'Autopilot đang lên độ cao bay lại.'
            : `Nhấn ${k('Z')} để autopilot tự vòng về tiếp cận lần nữa.`,
    ok: ({ ap, ac }) => ap.mode.lat !== 'GA' && ac.flapLever <= 1,
  },
  {
    n: 'Vòng lại',
    t: ({ ap }) =>
      ap.nav || ap.mode.armLoc
        ? `Autopilot đang vòng về trục đường băng ${ap.runway.name} và sẽ tự bắt ${ap.mode.rnp ? 'RNP' : 'ILS'}.`
        : `Bạn đang tự chọn hướng. Mở bản đồ ${k('Tab')} chọn Điểm đón để autopilot vòng về.`,
    ok: ({ ap }) => ap.mode.lat === 'LOC' && ap.ils?.dist < 9.5 * NM,
  },
  {
    n: 'Thả cánh tà',
    t: ({ d }) => (d.ias > 198 ? `Chờ dưới 198 kt. Hiện tại ${Math.round(d.ias)} kt.` : `Nhấn ${k('F')} để thả cánh tà nấc 2.`),
    ok: ({ ac }) => ac.flapLever >= 2,
  },
  ...LANDING.slice(1),
];

const TAXI = [
  {
    n: 'Rời bến',
    t: ({ push }) =>
      push
        ? `Đang đẩy lùi. Dùng ${k('←')} ${k('→')} để chỉnh hướng đuôi. Nhấn ${k('U')} khi đã ra giữa đường lăn.`
        : `Nhấn ${k('U')} gọi xe đẩy lùi máy bay ra khỏi bến.`,
    ok: ({ pushed, push }) => pushed > 30 && !push,
  },
  {
    n: 'Lăn bánh',
    t: ({ ac }) =>
      ac.parkBrake
        ? `Nhấn ${k('N')} để nhả phanh tay.`
        : `Thêm chút ga (${k('W')}) cho máy bay lăn, rẽ bằng ${k('A')} ${k('D')}, phanh bằng ${k('Space')}. Giữ dưới 25 kt, bám vạch vàng.`,
    ok: ({ d }) => d.gs > 3,
  },
  {
    n: 'Ra đường băng',
    t: ({ ap, ac }) => {
      const e = ap.runway,
        dx = e.start.x - ac.pos.x,
        dz = e.start.z - ac.pos.z,
        m = Math.hypot(dx, dz),
        a = ((Math.atan2(dx, -dz) * RAD - ac.d.hdg + 540) % 360) - 180;
      return `Lăn tới đầu đường băng ${e.name}: còn ${(m / 1000).toFixed(1)} km, ${Math.abs(a) < 20 ? 'ngay phía trước' : a > 0 ? `bên phải ${Math.round(a)} độ` : `bên trái ${Math.round(-a)} độ`}. Tốc độ ${Math.round(ac.d.gs / 0.5144)} kt.`;
    },
    ok: ({ ap, ac }) => {
      const e = ap.runway,
        dx = ac.pos.x - e.start.x,
        dz = ac.pos.z - e.start.z,
        al = dx * e.dir.x + dz * e.dir.z,
        cr = dx * e.right.x + dz * e.right.z;
      return Math.abs(cr) < 20 && al > -60 && al < e.full * 0.5 && Math.cos(ac.d.psi - e.course) > 0.97;
    },
  },
  {
    n: 'Chuẩn bị',
    t: ({ ac }) =>
      ac.flapLever === 0 ? `Nhấn ${k('F')} thả cánh tà nấc 1.` : 'Đã thẳng hàng với đường băng, sẵn sàng cất cánh.',
    ok: ({ ac }) => ac.flapLever > 0,
  },
  ...TAKEOFF.slice(1),
];

const FREE = [
  {
    n: 'Ngắm thành phố',
    t: ({ site }) => `${site.scenic.hint} Ga tự động đang giữ tốc độ, dùng phím mũi tên để lượn. Nhấn ${k('C')} đổi góc nhìn.`,
    ok: ({ stay }) => stay > 14,
  },
  {
    n: 'Mẹo bay',
    t: () => `Thả phím là máy bay tự giữ nghiêng và đường bay. Nhấn ${k('Z')} để giao cho autopilot.`,
    ok: ({ stay }) => stay > 12,
  },
  {
    n: 'Về hạ cánh',
    t: ({ ap, ac }) =>
      `Muốn hạ cánh: bay tới phía ${side(ap.runway)} sân bay khoảng 8 dặm ở ${num(ap.runway.airport.level(2500))} ft rồi nhấn ${k('I')}, hoặc mở bản đồ ${k('Tab')} chọn Điểm đón ILS. Đường băng ${ap.runway.name} cách ${(Math.hypot(ac.pos.x - ap.runway.thr.x, ac.pos.z - ap.runway.thr.z) / NM).toFixed(1)} dặm.`,
    ok: ({ ap, ac }) => ap.mode.lat === 'LOC' || (ac.gearDown && ac.d.raFt < 2500),
  },
];

const left = (ap) => (ap.plan?.left || 0) / NM;
/** Bay chặng: cất cánh bằng tay, autopilot bay đường dài, người chơi thả càng và cánh tà khi tới nơi. */
const ROUTE = [
  ...TAKEOFF.slice(0, 5),
  {
    n: 'Bật autopilot',
    t: ({ ap, d }) =>
      d.raFt < 400
        ? 'Giữ mũi khoảng 15 độ và lên tiếp.'
        : ap.engaged
          ? `Nhấn ${k('T')} bật ga tự động để autopilot giữ tốc độ theo lộ trình.`
          : `Nhấn ${k('Z')} để autopilot bay theo lộ trình, rồi ${k('T')} bật ga tự động.`,
    ok: ({ ap }) => ap.engaged && ap.athr,
  },
  {
    n: 'Thu cánh tà',
    t: ({ d }) =>
      d.raFt < 1500
        ? 'Autopilot đang leo. Trên 1.500 ft máy bay sẽ tăng tốc, khi đó mới thu cánh tà.'
        : `Khi tốc độ trên ${r5(d.sSpeed)} kt, nhấn ${k('V')} để thu hết cánh tà. Hiện tại ${Math.round(d.ias)} kt.`,
    ok: ({ ac }) => ac.flapLever === 0,
  },
  {
    n: 'Bay đường dài',
    t: ({ ap }) =>
      ap.plan?.on && ap.plan.arriving && ap.mode.vert === 'DES'
        ? `Autopilot đang hạ độ cao xuống ${ap.plan.to.name}, còn khoảng ${Math.round(left(ap) + 8)} dặm. Nhấn ${k('X')} để tua tới khi còn 20 dặm, sau đó sẽ cần thả cánh tà và càng.`
        : ap.plan?.on
        ? `Autopilot đang bay tới ${ap.plan.to.name}, còn khoảng ${Math.round(left(ap) + 8)} dặm. Trên 10.000 ft nhấn ${k('X')} để tua nhanh. Xem cả chặng trong bản đồ ${k('Tab')}.`
        : `Bạn đang tự chọn hướng. Mở bản đồ ${k('Tab')} rồi bấm Theo lộ trình để autopilot bay tiếp.`,
    ok: ({ ap }) => ap.plan?.arriving && ap.plan.left < 13 * NM,
  },
  {
    n: 'Giảm tốc',
    t: ({ d }) =>
      d.ias > 228
        ? `Sắp tới nơi, autopilot đang giảm tốc. Dưới 228 kt sẽ thả cánh tà nấc 1. Hiện tại ${Math.round(d.ias)} kt.`
        : `Nhấn ${k('F')} để thả cánh tà nấc 1.`,
    ok: ({ ac }) => ac.flapLever >= 1,
  },
  {
    n: 'Ra trục đường băng',
    t: ({ d, ac, ap }) =>
      ac.flapLever < 2 && d.ias < 198
        ? `Nhấn ${k('F')} để thả cánh tà nấc 2.`
        : `Autopilot đang ra trục đường băng và sẽ tự bắt ${ap.mode.rnp ? 'RNP' : 'ILS'}.`,
    ok: ({ ap }) => ap.mode.lat === 'LOC' && ap.ils?.dist < 9.5 * NM,
  },
  ...LANDING.slice(1),
];

/** Hạ cánh trên nước. Mốc 125 kt, mũi ngóc 9,5 độ lấy từ chuyến US Airways 1549. */
const DITCH = [
  {
    n: 'Đóng van dưới bụng',
    t: () => `Sắp đáp xuống nước. Nhấn ${k('7')} bật DITCHING: nước vào chậm hơn, và có trợ lái giữ máy bay hạ êm khi sát mặt nước.`,
    ok: ({ ac }) => ac.ditchValves,
  },
  {
    n: 'Cấu hình đáp nước',
    t: ({ ac }) =>
      ac.gearDown ? `Nhấn ${k('G')} thu càng lại: càng vướng nước sẽ làm máy bay lộn nhào.` : `Giữ càng thu. Nhấn ${k('F')} để thả cánh tà nấc 3 hoặc FULL.`,
    ok: ({ ac }) => !ac.gearDown && ac.flapLever >= 3,
  },
  {
    n: 'Hạ xuống mặt nước',
    t: ({ d }) =>
      `Bay dọc theo dòng nước, giữ cánh ngang. Buông cần thì máy bay tự hạ đều. Tốc độ nên khoảng ${r5(d.vapp + 10)} kt, hiện tại ${Math.round(d.ias)} kt.`,
    ok: ({ d }) => d.raFt < 90,
  },
  {
    n: 'Kéo bằng',
    t: ({ d, ac }) =>
      `${ac.ditchAid ? `Trợ lái đang giữ máy bay hạ êm: chỉ cần giữ cánh ngang, nhấn nhẹ ${k('↓')} nếu muốn chìm chậm hơn.` : `Giữ ${k('↓')} nhẹ để mũi ngóc khoảng 10 độ, giảm ga về hết bằng ${k('S')}.`} Mũi đang ${Math.round(d.theta * RAD)} độ, chìm ${Math.max(0, Math.round(-d.vs / FPM / 10) * 10)} ft/phút.`,
    ok: ({ ac }) => ac.afloat,
  },
  {
    n: 'Trên mặt nước',
    t: () => `Giữ cánh ngang, nước sẽ tự hãm máy bay lại.`,
    ok: ({ stay }) => stay > 60,
  },
];

const SETS = { ditch: DITCH, takeoff: TAKEOFF, landing: LANDING, storm: LANDING, taxi: TAXI, free: FREE, route: ROUTE };

export class Coach {
  start(mission) {
    this.steps = SETS[mission];
    this.i = 0;
    this.stay = 0;
    this.done = false;
    this.html = null;
  }
  /** Người chơi vừa nhấn TOGA khi đang tiếp cận. */
  goAround() {
    this.steps = AROUND;
    this.i = 0;
    this.stay = 0;
    this.done = false;
  }
  /** Khi đang bay mà quay lại tiếp cận, chuyển sang bài hạ cánh. */
  toLanding() {
    if (this.steps !== LANDING) {
      this.steps = LANDING;
      this.i = 1;
      this.stay = 0;
      this.done = false;
    }
  }
  update(dt, g) {
    if (!this.steps) return null;
    if (g.ac.afloat && this.steps !== DITCH) {
      this.steps = DITCH;
      this.i = DITCH.length - 1;
      this.stay = 0;
      this.done = false;
    }
    this.stay += dt;
    g.stay = this.stay;
    const { ac, d, ap } = g;
    if (this.done && !ac.onGround && d.raFt < 2800 && (ac.gearDown || ap.mode.vert === 'GS') && d.vs < 100 * FPM)
      this.toLanding();
    const h = ap.hold;
    if (h)
      return {
        n: 'Bay chờ',
        t: `${h.entry ? `Đang bay chờ tại ${ap.nav.n}, ${h.laps ? `đã xong ${h.laps} vòng` : 'vòng đầu tiên'}.` : `Đang bay tới điểm chờ ${ap.nav.n}.`} Nhấn ${k('0')} để thoát vòng chờ và bay tiếp.`,
      };
    if (this.done) return null;
    let s = this.steps[this.i];
    while (s && s.ok(g)) {
      this.i++;
      this.stay = 0;
      g.stay = 0;
      s = this.steps[this.i];
    }
    if (!s) {
      this.done = true;
      return null;
    }
    // autoland: không cần nhắc kéo cần
    if (ap.engaged && (s === LANDING[4] || s === LANDING[5]) && !ac.onGround)
      return {
        n: ap.mode.rnp ? 'Tiếp cận RNP' : 'Tự động hạ cánh',
        t:
          ap.mode.vert === 'GS' && ap.mode.rnp
            ? 'Autopilot đang bay theo đường RNP và sẽ ngắt ở 400 ft. Chuẩn bị cầm lái hạ cánh, chưa ổn thì nhấn <kbd>Home</kbd> để bay lại.'
            : ap.mode.vert === 'GS'
            ? 'Autopilot đang theo tia ILS và sẽ tự kéo bằng. Nhấn <kbd>Z</kbd> nếu muốn tự lái.'
            : `Autopilot đang bay, chờ bắt ${ap.mode.rnp ? 'đường RNP' : 'tia ILS'}. ${ap.mode.armLoc || ap.mode.lat === 'LOC' ? '' : `Nhấn <kbd>I</kbd> để bắt ${ap.mode.rnp ? 'RNP' : 'ILS'}.`}`,
      };
    return { n: s.n, t: s.t(g) };
  }
}

/** Chấm điểm một cú hạ cánh. */
export function gradeLanding(td) {
  const part = (v, good, bad) => Math.max(0, Math.min(1, 1 - (v - good) / (bad - good))),
    vs = Math.abs(td.vs),
    items = [];
  const add = (label, val, s, w) => items.push({ label, val, s, w, cls: s > 0.8 ? 'good' : s > 0.4 ? 'mid' : 'bad' });
  add('Tốc độ chạm đất', `${Math.round(vs)} ft/phút`, part(vs, 220, 720), 40);
  add('Lệch tim đường băng', `${Math.abs(td.cross).toFixed(1)} m`, part(Math.abs(td.cross), 2.5, 16), 22);
  add(
    'Điểm chạm sau ngưỡng',
    `${Math.round(td.along)} m`,
    td.along < 120 ? part(120 - td.along, 0, 120) : part(td.along, 650, 1300),
    20,
  );
  add('Tốc độ so với chuẩn', `${td.dSpd >= 0 ? '+' : ''}${Math.round(td.dSpd)} kt`, part(Math.abs(td.dSpd), 9, 32), 10);
  add('Nghiêng cánh', `${Math.abs(td.bank * RAD).toFixed(1)}°`, part(Math.abs(td.bank) / DEG, 1.5, 7), 8);
  let score = items.reduce((a, i) => a + i.s * i.w, 0);
  if (td.bounces > 0) {
    score -= td.bounces * 6;
    items.push({ label: 'Nảy lên', val: `${td.bounces} lần`, cls: 'mid' });
  }
  if (td.tail) {
    score -= 25;
    items.push({ label: 'Quệt đuôi', val: 'Có', cls: 'bad' });
  }
  if (vs > 600) score = Math.min(score, 34);
  if (!td.onRunway) score = Math.min(score, 25);
  score = Math.max(0, Math.round(score));
  const title = !td.onRunway
    ? 'Chạm đất ngoài đường băng'
    : score >= 92
      ? 'Êm như ru'
      : score >= 78
        ? 'Hạ cánh đẹp'
        : score >= 58
          ? 'Hạ cánh ổn'
          : score >= 35
            ? 'Hơi gắt'
            : 'Cú tiếp đất đáng nhớ';
  const text =
    vs > 600
      ? 'Máy bay cần kiểm tra kỹ thuật. Lần sau kéo nhẹ cần khi còn khoảng 30 ft.'
      : vs > 360
        ? 'Chạm hơi mạnh. Thử kéo bằng sớm hơn một chút.'
        : Math.abs(td.cross) > 8
          ? 'Chạm êm, nhưng nhớ bám tim đường băng.'
          : td.auto
            ? 'Autopilot đã làm tốt. Thử tự tay hạ cánh để có điểm kỷ lục.'
            : 'Hành khách vỗ tay.';
  return { score, title, text, items };
}
