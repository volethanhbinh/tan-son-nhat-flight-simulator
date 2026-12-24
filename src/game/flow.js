import { Systems } from '../sim/systems.js';
import { runwayAt } from '../world/airports.js';
import { radio } from './atc.js';
import { RNP_MIN, GA_ACCEL } from '../sim/autopilot.js';
import { RAD, KT, NM, FPM, wrapPi, clamp } from '../sim/units.js';

// Chuyến đầy đủ từ bến tới bến: các pha, checklist, huấn lệnh ATC, đẩy lùi, đường lăn, lỗi quy trình.
// Thuần logic, chạy được trong Node. Lời hướng dẫn, checklist và báo cáo đều sinh từ bảng PHASES.

const k = (s) => `<kbd>${s}</kbd>`;
const sw = (n) => `<b>${n}</b>`;
const panel = (n, f) => (f.panelOpen ? `Bấm ${sw(n)} trên bảng công tắc.` : `Nhấn ${k('Y')} mở bảng công tắc, rồi bấm ${sw(n)}.`);
const call = (what) => `Nhấn ${k('Q')} để ${what}.`;
const r5 = (v) => Math.round(v / 5) * 5;
const kt = (v) => Math.round(v / KT);

/** Cùng một đường băng: mạng đường lăn và sân bay giữ hai bản riêng nên so theo tên. */
const same = (a, b) => a.names.join() === b.names.join();

const PUSH_V = 2; // m/s
const DOCK = 6; // m: sai số cho phép khi dừng tại bến
export const TAXI_MAX = 30; // kt

/**
 * Mỗi mục: id, n (tên trong checklist), ok(f) tự kiểm từ trạng thái thật, how(f) lời chỉ dẫn, hi (công tắc cần làm sáng),
 * call (mã liên lạc), read: true là mục đọc checklist, xác nhận bằng phím E. need(f): không cần thì bỏ qua.
 */
const at = (id, n, ok, how, o = {}) => ({ id, n, ok, how, ...o });
const swi = (id, n, label, o = {}) => at(id, n, (f) => f.sys.sw[id], (f) => panel(label, f), { hi: id, ...o });
const radioItem = (id, n, how, o = {}) => at(id, n, (f) => f.clr[id], how, { call: id, ...o });
const read = (id, n) => at(id, n, (f) => f.read.has(id), () => `Đã đủ các mục. Nhấn ${k('E')} để xác nhận checklist.`, { read: true });
const light = (id, n, label) => at('lt-' + id, n, (f) => f.lights[id], (f) => panel(label, f), { hi: 'lt-' + id });
const lightOff = (id, n, label) => at('lo-' + id, n, (f) => !f.lights[id], (f) => panel(label, f), { hi: 'lt-' + id });

export const PHASES = [
  {
    id: 'prep',
    n: 'Chuẩn bị tại bến',
    items: [
      swi('bat', 'Pin: bật', 'PIN'),
      swi('ext', 'Điện mặt đất: bật', 'ĐIỆN MẶT ĐẤT'),
      swi('adirs', 'ADIRS: dẫn đường', 'ADIRS'),
      light('nav', 'Đèn định vị: bật', 'NAV'),
      at('apu', 'APU MASTER: bật', (f) => f.sys.sw.apu, (f) => panel('APU MASTER', f), { hi: 'apu' }),
      at('apustart', 'APU: đã nổ', (f) => f.sys.apuReady, (f) => (f.sys.apuStart ? `APU đang khởi động, ${Math.round(f.sys.apu)}%. Chờ một chút.` : panel('APU START', f)), { hi: 'apustart' }), // prettier-ignore
      swi('bleed', 'Khí nén APU: bật', 'APU BLEED'),
      at('extoff', 'Điện mặt đất: rút', (f) => !f.sys.sw.ext && f.sys.apuReady, (f) => 'APU đã cấp điện. ' + panel('ĐIỆN MẶT ĐẤT', f), { hi: 'ext' }),
      swi('pumps', 'Bơm nhiên liệu: bật', 'BƠM NHIÊN LIỆU'),
      swi('seat', 'Đèn báo thắt dây: bật', 'THẮT DÂY'),
      radioItem('ifr', 'Huấn lệnh đường bay', () => call('xin huấn lệnh đường bay')),
      at('align', 'ADIRS: căn chỉnh xong', (f) => f.sys.aligned, (f) => `ADIRS đang căn chỉnh, còn ${Math.ceil(25 - f.sys.align)} giây.`),
      read('c-start', 'Checklist trước khi nổ máy'),
    ],
    next: (f) => f.pushing || f.pushed || f.d.gs > 1,
  },
  {
    id: 'push',
    n: 'Đẩy lùi và nổ máy',
    items: [
      light('beacon', 'Đèn chống va chạm: bật', 'BEACON'),
      radioItem('push', 'Phép đẩy lùi, nổ máy', () => call('xin đẩy lùi và nổ máy')),
      at('tug', 'Xe đẩy', (f) => f.pushing || f.pushed, () => `Nhấn ${k('U')} gọi xe đẩy. Xe tự lùi máy bay ra đường lăn.`),
      at('ign', 'ENG MODE: IGN/START', (f) => f.sys.sw.ign, (f) => 'Vừa lùi vừa nổ máy. ' + panel('ENG MODE', f), { hi: 'ign' }),
      ...[2, 1].map((n) =>
        at('eng' + n, `Động cơ ${n}: đã nổ`, (f) => f.sys.running(f.ac, n - 1), (f) => {
          const e = f.ac.engines[n - 1],
            why = f.sys.why(f.ac, n - 1);
          if (!f.sys.sw.eng[n - 1]) return panel(`ĐỘNG CƠ ${n}`, f);
          return why ? `Động cơ ${n} chưa nổ: ${why}.` : `Động cơ ${n} đang nổ, N1 ${Math.round(e.n1)}%. Chờ tới khi ổn định ở 20%.`;
        }, { hi: 'eng' + (n - 1) }), // prettier-ignore
      ),
      at('pushed', 'Đẩy lùi xong, phanh tay kéo', (f) => f.pushed && f.ac.parkBrake, (f) => (f.pushing ? `Xe đẩy còn lùi ${Math.round(f.push.length - f.pushS)} m.` : `Nhấn ${k('N')} kéo phanh tay.`)), // prettier-ignore
      at('ignoff', 'ENG MODE: NORM', (f) => !f.sys.sw.ign && f.sys.bothRunning(f.ac), (f) => panel('ENG MODE', f), { hi: 'ign' }),
      at('apuoff', 'APU: tắt', (f) => !f.sys.sw.apu && f.sys.bothRunning(f.ac), (f) => 'Động cơ đã cấp điện. ' + panel('APU MASTER', f), { hi: 'apu' }),
      at('flaps', 'Cánh tà: nấc 1 đến 3', (f) => f.ac.flapLever > 0 && f.ac.flapLever < 4, () => `Nhấn ${k('F')} thả cánh tà nấc 1.`),
      at('arm', 'Cánh cản: chờ sẵn', (f) => f.ac.spoilerArmed, () => `Nhấn ${k('J')} để cánh cản chờ sẵn.`),
      at('rto', 'Phanh tự động: MAX', (f) => f.ac.autobrake === 3, () => `Nhấn ${k('O')} tới khi phanh tự động ở MAX.`),
      read('c-after', 'Checklist sau khi nổ máy'),
    ],
    next: (f) => f.pushed && f.d.gs > 1.5,
  },
  {
    id: 'taxi',
    n: 'Lăn ra đường băng',
    items: [
      radioItem('taxi', 'Phép lăn', () => call('xin lăn ra đường băng')),
      light('taxi', 'Đèn lăn: bật', 'TAXI'),
      at('roll', 'Nhả phanh tay, bắt đầu lăn', (f) => f.nav?.s > 30, (f) => (f.ac.parkBrake ? `Nhấn ${k('N')} nhả phanh tay.` : `Giữ ${k('W')} thêm chút ga cho máy bay lăn rồi nhả bớt bằng ${k('S')}. Rẽ bằng ${k('A')} ${k('D')}, phanh bằng ${k('Space')}. ${f.taxiHint()}`)), // prettier-ignore
      at('hold', 'Tới điểm chờ cất cánh', (f) => f.atFinalHold(), (f) => f.taxiGuide()),
      light('strobe', 'Đèn chớp: bật', 'STROBE'),
      light('land', 'Đèn hạ cánh: bật', 'LAND'),
      read('c-to', 'Checklist trước khi cất cánh'),
      radioItem('takeoff', 'Phép cất cánh', () => call('báo sẵn sàng cất cánh')),
    ],
    next: (f) => f.clr.takeoff || f.d.gs > 25 || !f.ac.onGround,
  },
  {
    id: 'takeoff',
    n: 'Cất cánh',
    items: [
      at('line', 'Thẳng hàng với đường băng', (f) => f.linedUp(), (f) => (f.ac.parkBrake ? `Nhấn ${k('N')} nhả phanh tay.` : `Lăn vào đường băng ${f.plan.dep.name} theo vạch xanh rồi xếp thẳng hàng. ${f.taxiHint()}`)), // prettier-ignore
      at('toga', 'Ga cất cánh', (f) => f.ac.lever > 0.9, () => `Giữ ${k('W')} đẩy cần ga lên hết cỡ (TOGA).`),
      at('vr', 'Đạt tốc độ ngóc mũi', (f) => f.d.ias > f.d.vr - 2 || !f.ac.onGround, (f) => `Giữ tim đường băng bằng ${k('A')} ${k('D')}. Đến ${r5(f.d.vr)} kt sẽ ngóc mũi. Hiện tại ${Math.round(f.d.ias)} kt.`), // prettier-ignore
      at('rot', 'Rời đất', (f) => !f.ac.onGround && f.d.raFt > 35, (f) => `Giữ ${k('↓')} nâng mũi lên khoảng 12 đến 15 độ. Hiện tại ${Math.round(f.d.theta * RAD)} độ.`), // prettier-ignore
      at('gearup', 'Càng: thu', (f) => !f.ac.gearDown, () => `Nhấn ${k('G')} thu càng. Giữ mũi khoảng 15 độ.`),
    ],
    next: (f) => !f.ac.onGround && f.d.raFt > 1000,
  },
  {
    id: 'climb',
    n: 'Lấy độ cao',
    items: [
      at('ap', 'Autopilot: bật', (f) => f.ap.engaged, (f) => (f.d.raFt < 150 ? 'Giữ mũi khoảng 15 độ và lên tiếp.' : `Nhấn ${k('Z')} để autopilot bay theo lộ trình.`)),
      at('athr', 'Ga tự động: bật', (f) => f.ap.athr, () => `Nhấn ${k('T')} bật ga tự động.`),
      radioItem('departure', 'Liên lạc Tiếp cận', () => call('báo đã cất cánh')),
      at('clean', 'Cánh tà: thu hết', (f) => f.ac.flapLever === 0, (f) => (f.d.raFt < 1500 ? 'Autopilot đang lên. Trên 1.500 ft máy bay sẽ tăng tốc, khi đó mới thu cánh tà.' : `Khi tốc độ trên ${r5(f.d.sSpeed)} kt, nhấn ${k('V')} để thu hết cánh tà. Hiện tại ${Math.round(f.d.ias)} kt.`)), // prettier-ignore
      at('disarm', 'Cánh cản: hủy chờ', (f) => !f.ac.spoilerArmed, () => `Nhấn ${k('J')} hủy chờ cánh cản.`),
      at('noabrk', 'Phanh tự động: tắt', (f) => f.ac.autobrake === 0, () => `Nhấn ${k('O')} đưa phanh tự động về Tắt.`),
      read('c-climb', 'Checklist sau khi cất cánh'),
      at('fl100', 'Qua 10.000 ft', (f) => f.d.alt > 10000 || f.high, () => 'Autopilot đang lên 10.000 ft. Dưới mức này không quá 250 kt và chưa tua nhanh được.'),
      at('lo-land', 'Đèn hạ cánh: tắt', (f) => !f.lights.land, (f) => panel('LAND', f), { hi: 'lt-land' }),
      at('level', 'Tới độ cao hành trình', (f) => f.high, (f) => `Đang lên ${f.plan.cruise.toLocaleString('vi-VN')} ft. Nhấn ${k('X')} để tua nhanh.`),
    ],
    next: (f) => f.high,
  },
  {
    id: 'cruise',
    n: 'Bay đường dài',
    items: [
      radioItem('cruise', 'Báo mực bay', () => call('báo đã tới mực bay')),
      at('fuelck', 'Kiểm tra nhiên liệu', (f) => f.read.has('fuelck'), (f) => `Còn ${f.kg(f.ac.fuel)}, cần tối thiểu ${f.kg(f.needFuel())} để tới nơi và còn dự trữ. Nhấn ${k('E')} để xác nhận.`, { read: true }), // prettier-ignore
      radioItem('descent', 'Phép giảm độ cao', (f) => (f.nearTod() ? call('xin giảm độ cao') : `Còn khoảng ${Math.round(f.todLeft() / NM)} dặm tới điểm giảm độ cao. Nhấn ${k('X')} để tua nhanh.`)), // prettier-ignore
      at('down', 'Bắt đầu giảm độ cao', (f) => f.plan.down, () => 'Autopilot sẽ tự giảm độ cao khi tới điểm đã tính.'),
    ],
    next: (f) => f.plan.down && f.d.alt < f.plan.cruise - 500,
  },
  {
    id: 'descent',
    n: 'Giảm độ cao',
    items: [
      at('abrk', 'Phanh tự động: LO hoặc MED', (f) => f.ac.autobrake === 1 || f.ac.autobrake === 2, () => `Nhấn ${k('O')} chọn phanh tự động MED.`),
      read('c-app', 'Checklist tiếp cận'),
      at('fl100d', 'Xuống dưới 10.000 ft', (f) => f.d.alt < 10000, () => `Autopilot đang giảm độ cao. Có thể nhấn ${k('X')} để tua tới khi còn 20 dặm.`),
      light('land', 'Đèn hạ cánh: bật', 'LAND'),
      radioItem('approach', 'Phép tiếp cận', (f) => (f.canCall('approach') ? call('xin vào tiếp cận') : `Còn ${Math.round(f.left() / NM)} dặm. Sẽ gọi Tiếp cận khi còn khoảng 30 dặm.`)), // prettier-ignore
    ],
    next: (f) => f.plan.arriving && f.plan.left < 13 * NM,
  },
  {
    id: 'approach',
    n: 'Tiếp cận',
    items: [
      at('f1', 'Cánh tà nấc 1', (f) => f.ac.flapLever >= 1, (f) => (f.d.ias > 228 ? `Autopilot đang giảm tốc. Dưới 228 kt sẽ thả cánh tà. Hiện tại ${Math.round(f.d.ias)} kt.` : `Nhấn ${k('F')} thả cánh tà nấc 1.`)), // prettier-ignore
      at('f2', 'Cánh tà nấc 2', (f) => f.ac.flapLever >= 2, (f) => (f.d.ias > 198 ? `Chờ dưới 198 kt để thả nấc 2. Hiện tại ${Math.round(f.d.ias)} kt.` : `Nhấn ${k('F')} thả cánh tà nấc 2.`)), // prettier-ignore
      at('loc', 'Bắt trục đường băng', (f) => f.ap.mode.lat === 'LOC' || f.ac.onGround, (f) => (f.plan.on || f.ap.around || f.ap.mode.armLoc ? `Autopilot đang ra trục đường băng và sẽ tự bắt ${f.appr}.` : `Nhấn ${k('I')} để chờ bắt ${f.appr}.`)), // prettier-ignore
      radioItem('landing', 'Phép hạ cánh', () => call('báo đã vào trục và xin hạ cánh')),
      at('gear', 'Càng: thả', (f) => f.ac.gearDown, () => `Nhấn ${k('G')} thả càng.`),
      at('full', 'Cánh tà: FULL', (f) => f.ac.flapLever === 4, (f) => { const v = f.ac.flapLever < 3 ? 183 : 175; return f.d.ias > v ? `Chờ tốc độ xuống dưới ${v} kt. Hiện tại ${Math.round(f.d.ias)} kt.` : `Nhấn ${k('F')} thả cánh tà nấc ${f.ac.flapLever < 3 ? 3 : 'FULL'}.`; }), // prettier-ignore
      at('armL', 'Cánh cản: chờ sẵn', (f) => f.ac.spoilerArmed, () => `Nhấn ${k('J')} để cánh cản tự bung khi chạm đất.`),
      read('c-ldg', 'Checklist hạ cánh'),
      at('td', 'Chạm đất', (f) => f.ac.onGround, (f) => {
        if (f.ap.engaged && f.ap.mode.rnp) return `Autopilot đang bay theo đường RNP và sẽ ngắt ở ${RNP_MIN} ft. Chuẩn bị cầm lái hạ cánh. Chưa thấy ổn thì nhấn ${k('Home')} để bay lại.`;
        if (f.ap.engaged) return `Autopilot đang theo tia ILS và sẽ tự hạ cánh. Nhấn ${k('Z')} nếu muốn tự lái.`;
        const go = f.ap.athr ? 'ga tự thu về' : 'kéo ga về 0';
        return `${f.ap.mode.rnp ? 'Bạn đang cầm lái: nhìn đường băng, đèn PAPI chuẩn là 2 đỏ 2 trắng' : 'Giữ hai điểm hồng ILS nằm giữa'}, tốc độ ${Math.round(f.d.vapp)} kt. Còn 30 ft thì ${go} và nâng mũi nhẹ.`;
      }),
    ],
    next: (f) => f.landedOnce && f.ac.onGround,
  },
  {
    id: 'landing',
    n: 'Hạ cánh',
    items: [
      at('slow', 'Giảm tốc', (f) => f.d.gs < 18, () => `Giữ ${k('R')} đảo chiều lực đẩy, phanh tự động đang giảm tốc. Giữ tim bằng ${k('A')} ${k('D')}.`),
      at('vacate', 'Rời đường băng', (f) => f.vacated, (f) => (f.ac.autobrakeActive ? `Nhấn ${k('Space')} để nhả phanh tự động, rồi ` : '') + 'lăn theo vạch xanh để rời đường băng. ' + f.taxiHint()), // prettier-ignore
    ],
    next: (f) => f.vacated,
  },
  {
    id: 'taxiin',
    n: 'Lăn vào bến',
    items: [
      radioItem('taxi-in', 'Phép lăn vào bến', () => 'Dừng lại sau khi đã ra khỏi đường băng. ' + call('xin lăn vào bến')),
      lightOff('strobe', 'Đèn chớp: tắt', 'STROBE'),
      lightOff('land', 'Đèn hạ cánh: tắt', 'LAND'),
      at('clean2', 'Cánh tà: thu', (f) => f.ac.flapLever === 0, () => `Nhấn ${k('V')} tới khi cánh tà về 0.`),
      at('disarm2', 'Cánh cản: thu', (f) => !f.ac.spoilerArmed && f.ac.spoilerLever === 0, () => `Nhấn ${k('J')} hủy chờ cánh cản.`),
      at('dock', 'Dừng tại bến', (f) => f.docked(), (f) => f.taxiGuide()),
    ],
    next: (f) => f.docked() && f.ac.parkBrake,
  },
  {
    id: 'shutdown',
    n: 'Tắt máy',
    items: [
      at('park', 'Phanh tay: kéo', (f) => f.ac.parkBrake, () => `Nhấn ${k('N')} kéo phanh tay.`),
      swi('ext', 'Điện mặt đất: bật', 'ĐIỆN MẶT ĐẤT'),
      ...[1, 2].map((n) => at('off' + n, `Động cơ ${n}: tắt`, (f) => !f.ac.engines[n - 1].running, (f) => panel(`ĐỘNG CƠ ${n}`, f), { hi: 'eng' + (n - 1) })),
      lightOff('beacon', 'Đèn chống va chạm: tắt', 'BEACON'),
      lightOff('taxi', 'Đèn lăn: tắt', 'TAXI'),
      at('seatoff', 'Đèn báo thắt dây: tắt', (f) => !f.sys.sw.seat, (f) => panel('THẮT DÂY', f), { hi: 'seat' }),
      at('pumpsoff', 'Bơm nhiên liệu: tắt', (f) => !f.sys.sw.pumps, (f) => panel('BƠM NHIÊN LIỆU', f), { hi: 'pumps' }),
      read('c-park', 'Checklist tại bến'),
    ],
    next: () => false,
  },
];
// tên hai mục trùng mã ở hai pha (đèn, điện) phải tách riêng khi ghi nhớ
for (const p of PHASES) for (const i of p.items) i.key = p.id + '/' + i.id;

/** Lỗi nặng làm dừng chuyến ở chế độ Thực tế. */
export const FAULTS = {
  incursion: { n: 'Vào đường băng khi chưa được phép', heavy: true },
  'no-takeoff': { n: 'Cất cánh khi chưa được phép', heavy: true },
  'hold-line': { n: 'Vượt vạch chờ trước đường băng khi chưa được phép' },
  'no-push': { n: 'Đẩy lùi khi chưa được phép' },
  'no-taxi': { n: 'Lăn khi chưa được phép' },
  'no-descent': { n: 'Giảm độ cao khi chưa được phép' },
  'no-landing': { n: 'Hạ cánh khi chưa được phép' },
  readback: { n: 'Không nhắc lại huấn lệnh' },
  'taxi-speed': { n: `Lăn quá ${TAXI_MAX} kt` },
  'off-paved': { n: 'Lăn ra ngoài mặt bê tông' },
  'speed-250': { n: 'Quá 250 kt dưới 10.000 ft' },
  'start-beacon': { n: 'Nổ máy khi chưa bật đèn chống va chạm' },
  'low-fuel': { n: 'Khởi hành với nhiên liệu dưới mức tối thiểu' },
  'to-config': { n: 'Cất cánh sai cấu hình cánh tà' },
  'power-lost': { n: 'Mất hết điện khi đang vận hành' },
};
const FATAL = 5; // giây chờ sau lỗi nặng trước khi dừng chuyến, để người chơi đọc được lý do

export class FullFlight {
  /**
   * o: { ac, ap, plan, mode: 'guide' | 'real', dep, arr: { net, stand, airport } (arr có thể gắn sau bằng setArrival),
   *      lights, fuel (fuelPlan), livery, wdir, wind, busy(rw) -> băng đang có máy bay khác, squawk }
   */
  constructor(o) {
    Object.assign(this, { busy: () => false, squawk: '2' + [0, 0, 0].map(() => Math.floor(Math.random() * 8)).join('') }, o);
    this.real = this.mode === 'real';
    this.d = this.ac.d;
    this.sys = this.ac.sys = new Systems().cold(this.ac);
    for (const l of ['nav', 'strobe', 'beacon', 'land', 'taxi']) this.lights[l] = 0;
    this.t = 0;
    this.i = 0;
    this.clr = {};
    this.crossOk = new Set();
    this.read = new Set();
    this.done = new Set();
    this.faults = [];
    this.missed = [];
    this.events = [];
    this.times = {};
    this.log = [];
    this.pend = null; // liên lạc đang chờ: { id, at, stage }
    this.waitCross = null;
    this.pushing = this.pushed = this.vacated = this.landedOnce = this.high = this.ended = false;
    this.pushS = 0;
    this.around = false; // đang bay lại, chưa bắt đầu vòng về
    this.gone = null; // lần bay lại đã xử lý gần nhất
    this.arounds = 0;
    this.holds = 0;
    this.fuel0 = this.ac.fuel;
    const p = this.dep.net.pushback(this.dep.stand, this.plan.dep);
    if (!p) throw new Error('Không có đường từ bến ra đường băng ' + this.plan.dep.name);
    this.push = p.push;
    this.routeOut = p.route;
    this.nav = null;
    this.ac.parkBrake = true;
    this.ap.setPlan(this.plan);
  }
  get phase() {
    return PHASES[this.i];
  }
  /** Tên kiểu tiếp cận đang chọn. */
  get appr() {
    return this.ap.mode.rnp ? 'RNP' : 'ILS';
  }
  kg(v) {
    return (Math.round(v / 10) * 10).toLocaleString('vi-VN') + ' kg';
  }
  setArrival(arr) {
    this.arr = arr;
  }

  /** Bấm một công tắc trên bảng (2D hoặc 3D). Trả về câu báo, hoặc null. */
  press(id) {
    const { sys, ac, lights } = this,
      { sw } = sys;
    if (id.startsWith('lt-')) {
      const l = id.slice(3);
      lights[l] = lights[l] ? 0 : 1;
      return null;
    }
    if (id === 'apustart') {
      if (sys.apuReady) return 'APU đã nổ';
      const why = sys.startApu(ac);
      return why ? 'APU chưa nổ được: ' + why : 'APU đang khởi động';
    }
    if (id === 'ext' && !sw.ext && !sys.extAvail) return 'Xe điện mặt đất chỉ có ở bến';
    if (id.startsWith('eng')) {
      const i = +id[3];
      if (sw.eng[i] && !ac.onGround) return 'Không tắt động cơ khi đang bay';
      sw.eng[i] = !sw.eng[i];
      const why = sys.why(ac, i);
      return why ? `Động cơ ${i + 1} chưa nổ được: ${why}` : null;
    }
    if (!(id in sw)) return null;
    sw[id] = !sw[id];
    return null;
  }
  /** Trạng thái đèn của một công tắc, để bảng 2D và 3D cùng vẽ. */
  lit(id) {
    const { sys } = this;
    if (id.startsWith('lt-')) return this.lights[id.slice(3)] ? 'on' : '';
    if (id === 'apustart') return sys.apuReady ? 'on' : sys.apuStart ? 'mid' : '';
    if (id === 'ext') return sys.sw.ext ? 'on' : sys.extAvail ? 'avail' : '';
    if (id === 'adirs') return sys.sw.adirs ? (sys.aligned ? 'on' : 'mid') : '';
    if (id.startsWith('eng')) return sys.sw.eng[+id[3]] ? (sys.running(this.ac, +id[3]) ? 'on' : 'mid') : '';
    return sys.sw[id] ? 'on' : '';
  }

  // ---------- Checklist ----------
  items() {
    return this.phase.items;
  }
  /** Mục đầu tiên chưa xong trong pha. */
  current() {
    return this.items().find((i) => !this.done.has(i.key)) || null;
  }
  /** Xác nhận mục đọc checklist (phím E). Trả về câu báo. */
  confirm() {
    const l = this.items(),
      n = l.findIndex((i) => i.read && !this.done.has(i.key));
    if (n < 0) return 'Chưa có checklist cần xác nhận lúc này';
    const miss = l.slice(0, n).filter((i) => !this.done.has(i.key));
    if (miss.length) return 'Checklist chưa đạt: ' + miss.map((i) => i.n).slice(0, 3).join('; ');
    this.read.add(l[n].id);
    this.done.add(l[n].key);
    this.events.push({ t: 'check', id: l[n].id });
    return l[n].n + ': hoàn tất';
  }
  /** Lời chỉ dẫn đang hiện: { n, t, hi }. */
  guide() {
    if (this.ended) return null;
    const p = `${this.i + 1}/${PHASES.length} · ${this.phase.n}`;
    if (this.real) {
      const l = this.items().filter((i) => this.done.has(i.key)).length,
        r = this.nav?.route,
        rest = r?.stand && this.phase.id === 'taxiin' ? r.length - this.nav.s : Infinity;
      // không nhắc từng bước; chỉ báo khoảng cách dừng như bảng dẫn đỗ ở bến
      return { n: p, t: `Checklist ${l}/${this.items().length}` + (rest > 60 ? '' : rest > DOCK ? `. Còn ${Math.round(rest)} m tới vạch dừng.` : '. DỪNG.') };
    }
    if (this.pend) return { n: p, t: 'Đang liên lạc với ATC…' };
    if (this.around) return { n: p, t: this.aroundGuide() };
    if (this.ap.hold) return { n: p, t: this.holdGuide() };
    const c = this.current();
    if (!c) return { n: p, t: 'Xong pha này.' };
    const t = c.how(this);
    // chỉ làm sáng công tắc khi lời nhắc bảo bấm, không sáng trong lúc chờ
    return { n: p, t, hi: t.includes('<b>') ? c.hi : undefined };
  }

  // ---------- Bay lại và bay chờ ----------
  aroundGuide() {
    const { ac, ap, d } = this,
      f = ac.flapLever;
    if (!ap.engaged && ap.toga && d.raFt < 100) return 'Bay lại: ga đã ở TOGA. Nâng mũi khoảng 15 độ theo Flight Director.';
    if (f === 4) return `Bay lại: nhấn ${k('V')} thu một nấc cánh tà.`;
    if (ac.gearDown && d.vs > 100 * FPM) return `Đã lên đều. Nhấn ${k('G')} thu càng.`;
    if (this.canCall('goaround')) return call('báo ATC đang bay lại');
    if (ap.mode.vert === 'SRS') return `Đang leo theo hướng đường băng. Lên ${GA_ACCEL.toLocaleString('vi-VN')} ft máy bay sẽ tăng tốc, khi đó thu tiếp cánh tà.`;
    if (f > 1) return d.ias > d.fSpeed ? `Nhấn ${k('V')} thu cánh tà về nấc ${f - 1}.` : `Chờ trên ${Math.ceil(d.fSpeed)} kt để thu tiếp cánh tà. Hiện tại ${Math.round(d.ias)} kt.`;
    return ap.engaged ? 'Autopilot đang lên độ cao bay lại, sau đó tự vòng về tiếp cận lần nữa.' : `Nhấn ${k('Z')} để autopilot tự vòng về tiếp cận lần nữa.`;
  }
  holdGuide() {
    const h = this.ap.hold;
    if (this.canCall('hold')) return call('báo ATC xin bay chờ');
    return `${h.entry ? `Đang bay chờ tại ${this.ap.nav.n}, ${h.laps ? `đã xong ${h.laps} vòng` : 'vòng đầu tiên'}.` : `Đang bay tới điểm chờ ${this.ap.nav.n}.`} Nhấn ${k('0')} khi muốn thoát vòng chờ và bay tiếp.`;
  }
  /** Vừa nhấn TOGA khi tiếp cận: phép hạ cánh hết hiệu lực, các mục tiếp cận phải làm lại. */
  updateAround() {
    const a = this.ap.around;
    if (a && a !== this.gone) {
      this.gone = a;
      this.around = true;
      this.arounds++;
      this.clr.landing = this.clr.goaround = false;
      if (this.pend?.id === 'landing') this.pend = null;
      this.events.push({ t: 'around' });
      this.redoApproach();
    }
    if (!this.around) return;
    const { nav, mode } = this.ap;
    if (a && !this.ac.onGround && !nav && mode.lat !== 'LOC' && !mode.armLoc) return;
    this.around = false;
    this.redoApproach();
  }
  /** Bay lại thì mọi mục của pha Tiếp cận phải làm lại, kể cả phép hạ cánh. */
  redoApproach() {
    if (this.phase.id !== 'approach') return;
    for (const i of this.items()) this.done.delete(i.key);
    this.read.delete('c-ldg');
  }

  // ---------- Lỗi ----------
  fault(id) {
    const def = FAULTS[id];
    let f = this.faults.find((q) => q.id === id);
    if (f && this.t - f.last < 20) {
      f.last = this.t;
      return;
    }
    if (f) f.count++;
    else this.faults.push((f = { id, n: def.n, heavy: !!def.heavy, count: 1, phase: this.phase.n }));
    f.last = this.t;
    this.events.push({ t: 'fault', id, text: def.n, heavy: !!def.heavy });
    if (def.heavy && this.real && !this.fatal) this.fatal = { text: def.n, at: this.t + FATAL };
  }

  // ---------- Liên lạc ----------
  local(a) {
    return { x: this.ac.pos.x - a.off.x, z: this.ac.pos.z - a.off.z };
  }
  /** Điểm chờ kế tiếp trên đường lăn chưa được phép vượt. */
  nextHold() {
    const n = this.nav;
    if (!n) return null;
    return n.route.holds.find((h) => h.sOut > n.s && !this.allowed(h)) || null;
  }
  mayCross(rw) {
    return [...this.crossOk].some((h) => same(h.rw, rw));
  }
  allowed(h) {
    return h.final ? this.clr.takeoff : this.crossOk.has(h);
  }
  atFinalHold() {
    const n = this.nav,
      h = n?.route.holds.find((q) => q.final);
    return !!h && (n.s > h.s - 60 || this.clr.takeoff) && !n.route.holds.some((q) => !q.final && q.sOut > n.s);
  }
  left() {
    return (this.plan.left || 0) + 8 * NM;
  }
  /** Mét còn lại tới điểm bắt đầu giảm độ cao. */
  todLeft() {
    let a = 0,
      b = 400 * NM;
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (this.plan.profile(m) < this.plan.cruise - 40) a = m;
      else b = m;
    }
    return Math.max(0, (this.plan.left || 0) - a);
  }
  nearTod() {
    return this.todLeft() < 30 * NM;
  }
  /** Lúc này gọi mã id có hợp lý không. */
  canCall(id) {
    const { clr, d, ac, plan } = this,
      air = !ac.onGround;
    if (clr[id]) return false;
    switch (id) {
      case 'ifr':
        return this.phase.id === 'prep' || (!air && !this.landedOnce);
      case 'push':
        return !!clr.ifr && !this.pushing && !this.pushed;
      case 'taxi':
        return this.pushed && !air && !this.landedOnce;
      case 'cross': {
        const h = this.nextHold();
        return !!h && !h.final && !this.waitCross && !!clr[this.landedOnce ? 'taxi-in' : 'taxi'] && h.s - this.nav.s < 260;
      }
      case 'takeoff': {
        const h = this.nextHold();
        return !!clr.taxi && !!h?.final && h.s - this.nav.s < 260;
      }
      case 'departure':
        return air && d.raFt > 400 && !plan.arriving;
      case 'cruise':
        return air && this.high && !plan.down;
      case 'descent':
        return air && this.high && this.nearTod();
      case 'approach':
        return air && plan.arriving && this.left() < 34 * NM;
      case 'goaround':
        return air && this.arounds > 0 && clr.goaround === false;
      case 'hold':
        return air && !!this.ap.hold;
      case 'landing':
        return !this.around && air && plan.arriving && this.ap.ils?.valid && this.ap.ils.dist < 14 * NM && Math.abs(this.ap.ils.cross) < 1200;
      case 'taxi-in':
        return this.vacated;
      default:
        return false;
    }
  }
  /** Cuộc gọi nên thực hiện lúc này, hoặc null. */
  nextCall() {
    return ['ifr', 'push', 'taxi', 'cross', 'takeoff', 'goaround', 'hold', 'landing', 'approach', 'descent', 'cruise', 'departure', 'taxi-in'].find((c) => this.canCall(c)) || null;
  }
  ctx() {
    const { plan } = this,
      r = this.nav?.route || this.routeOut,
      h = r.holds.find((q) => !q.final && q.sOut > (this.nav?.s || 0)),
      nm = (rw) => rw.names.join('/');
    return {
      livery: this.livery,
      dep: plan.from,
      arr: plan.to,
      rwy: plan.dep.name,
      arrRwy: plan.arr.name,
      via: plan.points.map((p) => p.name),
      cruise: plan.cruise,
      down: plan.join,
      appr: this.appr,
      level: Math.round(this.ap.sel.alt / 100) * 100,
      fix: this.ap.hold && !this.ap.hold.here ? this.ap.nav.n : '',
      squawk: this.squawk,
      wdir: this.wdir,
      wind: this.wind,
      taxi: r.names(this.nav?.s || 0),
      short: h ? nm(h.rw) : '',
      cross: h ? nm(h.rw) : '',
      stand: this.arr?.stand.ref || '',
      in: this.landedOnce,
    };
  }
  speak(who, msg, unit) {
    this.log.push({ at: this.t, who, unit, vi: msg.vi });
    this.events.push({ t: 'radio', who, unit, en: msg.en, vi: msg.vi });
  }
  /** Phím Q: gọi ATC, hoặc nhắc lại huấn lệnh. Trả về câu báo nếu không gọi được. */
  callAtc() {
    if (this.pend) {
      if (this.pend.stage === 'back') this.readback();
      return null;
    }
    if (!this.sys.dc) return 'Chưa có điện, vô tuyến chưa dùng được';
    const id = this.nextCall();
    if (!id) return this.waitCross ? 'ATC đang giữ bạn chờ, sẽ gọi lại' : 'Chưa có gì cần gọi ATC lúc này';
    const m = radio(id, this.ctx());
    this.speak('pilot', m.ask, m.unit);
    this.pend = { id, m, stage: 'reply', at: this.t + 3.5, hold: id === 'cross' ? this.nextHold() : null };
    return null;
  }
  readback() {
    const { m } = this.pend;
    this.pend = null;
    this.speak('pilot', m.back, m.unit);
  }
  grant(p) {
    if (p.id === 'cross') this.crossOk.add(p.hold);
    else this.clr[p.id] = true;
    this.times['c-' + p.id] ??= this.t;
  }
  updateRadio() {
    const w = this.waitCross;
    if (w && !this.pend && !this.busy(w.hold.rw)) {
      this.waitCross = null;
      this.pend = { ...w, stage: 'reply', at: this.t };
    }
    const p = this.pend;
    if (!p || this.t < p.at) return;
    if (p.stage === 'reply') {
      if (p.id === 'cross' && this.busy(p.hold.rw)) {
        const n = p.hold.rw.names.join('/');
        this.speak('atc', { en: 'Hold short, traffic on final.', vi: `Giữ nguyên trước đường băng ${n}, có máy bay đang hạ cánh.` }, p.m.unit);
        this.waitCross = p;
        this.pend = null;
        return;
      }
      this.speak('atc', p.m.reply, p.m.unit);
      this.grant(p);
      p.stage = 'back';
      p.at = this.t + (this.real ? 25 : 5);
    } else if (this.real) {
      this.fault('readback');
      this.pend = null;
    } else this.readback();
  }

  // ---------- Đẩy lùi ----------
  /** Phím U. Trả về câu báo. */
  tug() {
    const { ac } = this;
    if (this.pushing) return 'Xe đẩy đang làm việc';
    if (this.pushed) return 'Đã đẩy lùi xong';
    if (!ac.onGround || this.d.gs > 0.5 || this.landedOnce) return 'Xe đẩy chỉ có ở bến';
    if (!this.clr.push) {
      if (!this.real) return 'Chưa được phép đẩy lùi. Gọi ATC trước (Q)';
      this.fault('no-push');
    }
    this.pushing = true;
    this.sys.extAvail = false;
    ac.parkBrake = false;
    this.times.off ??= this.t;
    return 'Xe đẩy đang lùi máy bay';
  }
  /** Gọi trước mỗi bước vật lý. */
  step(dt) {
    if (!this.pushing) return;
    const { ac, push } = this,
      o = this.plan.from.off,
      p = push.locate(ac.pos.x - o.x, ac.pos.z - o.z, this.pushS);
    this.pushS = Math.max(this.pushS, p.s);
    const rest = push.length - this.pushS;
    if (rest < 0.6) {
      this.pushing = false;
      this.pushed = true;
      ac.vel.set(0, 0, 0);
      ac.omega.set(0, 0, 0);
      ac.parkBrake = true;
      this.startNav(this.routeOut, this.plan.from, () => this.dep.net.toRunway(...this.here(this.plan.from), this.plan.dep));
      this.events.push({ t: 'push-done' });
      return;
    }
    const [x, z] = push.at(Math.min(push.length, this.pushS + 4)),
      dx = x + o.x - ac.pos.x,
      dz = z + o.z - ac.pos.z,
      l = Math.hypot(dx, dz) || 1,
      v = PUSH_V * clamp(rest / 5, 0.25, 1),
      err = wrapPi(push.heading(Math.min(push.length, this.pushS + 2)) + Math.PI - this.d.psi);
    ac.vel.x = (dx / l) * v;
    ac.vel.z = (dz / l) * v;
    ac.omega.y = -clamp(err * 0.9, -0.14, 0.14);
    ac.lever = 0;
    ac.parkBrake = false;
  }

  // ---------- Đường lăn ----------
  here(a) {
    const { x, z } = this.local(a);
    return [x, z, this.d.psi];
  }
  /** remake: tính lại đường khi máy bay đi lạc. */
  startNav(route, airport, remake) {
    this.nav = { route, airport, remake, s: 0, off: 0, side: 0, lost: 0 };
    this.crossOk = new Set();
    this.waitCross = null;
    this.events.push({ t: 'route' });
  }
  updateNav(dt) {
    const n = this.nav;
    if (!n || !this.ac.onGround) return;
    const { x, z } = this.local(n.airport),
      p = n.route.locate(x, z, n.s);
    n.s = p.s;
    n.off = p.d;
    n.side = p.side;
    n.lost = p.d > 45 && this.d.gs < 25 ? n.lost + dt : 0;
    if (n.lost > 3) {
      const r = n.remake();
      n.lost = r ? 0 : -10; // không tìm được thì chờ thêm rồi thử lại
      if (r) {
        const was = this.crossOk;
        n.route = r;
        n.s = 0;
        // phép cắt ngang đã có vẫn còn hiệu lực với cùng đường băng
        this.crossOk = new Set(r.holds.filter((h) => [...was].some((w) => same(w.rw, h.rw))));
        this.events.push({ t: 'reroute' });
      }
    }
  }
  docked() {
    const n = this.nav;
    return !!n?.route.stand && n.route.length - n.s < DOCK && n.off < 5 && this.d.gs < 0.3;
  }
  linedUp() {
    const e = this.plan.dep,
      dx = this.ac.pos.x - e.start.x,
      dz = this.ac.pos.z - e.start.z;
    return Math.abs(dx * e.right.x + dz * e.right.z) < 12 && Math.cos(this.d.psi - e.course) > 0.985;
  }
  /** Câu ngắn về khúc rẽ kế tiếp và độ lệch. */
  taxiHint() {
    const n = this.nav;
    if (!n) return '';
    const { route: r } = n,
      side = (v) => (v > 0 ? 'phải' : 'trái');
    if (n.off > 9 && this.d.gs < 25) return `Vạch xanh ở bên ${side(-n.side)}, cách ${Math.round(n.off)} m.`;
    const t = r.nextTurn(n.s);
    if (!t) return 'Đi thẳng theo vạch xanh.';
    const m = t.s - n.s,
      deg = Math.round(Math.abs(t.turn) * RAD);
    const to = t.ref ? ` vào ${t.ref}` : '';
    return m < 25 ? `Rẽ ${side(t.turn)} ${deg} độ${to} ngay bây giờ, giữ dưới 12 kt.` : `Đi thẳng, còn ${Math.round(m / 10) * 10} m thì rẽ ${side(t.turn)}${to}.`;
  }
  /** Lời dẫn đầy đủ lúc lăn: điểm chờ, cắt băng, vào bến. */
  taxiGuide() {
    const n = this.nav;
    if (!n) return 'Chưa có đường lăn.';
    const h = this.nextHold(),
      v = kt(this.d.gs);
    if (h && h.s - n.s < 260) {
      const rw = h.rw.names.join('/'),
        m = h.s - n.s;
      if (this.waitCross) return `Có máy bay đang hạ cánh. Dừng trước vạch chờ, ATC sẽ gọi lại.${m > 0 ? ` Còn ${Math.round(m)} m.` : ''}`;
      if (!h.final) return `Phía trước là đường băng ${rw}, còn ${Math.max(0, Math.round(m))} m tới vạch chờ. Nhấn ${k('Q')} xin cắt ngang và dừng lại nếu chưa được phép.`;
      if (m > 60) return `Còn ${Math.round(m)} m tới vạch chờ đường băng ${rw}. Giảm tốc để dừng trước vạch.`;
    }
    if (n.route.stand) {
      const m = n.route.length - n.s;
      if (m < 60) return m > DOCK ? `Vào bến: còn ${Math.round(m)} m, giữ dưới 5 kt. Hiện tại ${v} kt.` : `DỪNG. Giữ ${k('Space')} rồi nhấn ${k('N')} kéo phanh tay.`;
    }
    return `${this.taxiHint()} Tốc độ ${v} kt, giữ dưới ${n.route.stand ? 20 : 25} kt.`;
  }

  // ---------- Nhiên liệu ----------
  /** Mức tối thiểu còn phải có lúc này (kg) để tới nơi, có dự trữ. */
  needFuel() {
    const { fuel } = this;
    return (fuel.trip * clamp(this.left() / fuel.dist, 0, 1) + fuel.altnFuel + fuel.hold);
  }

  // ---------- Mỗi khung hình ----------
  update(dt) {
    if (this.ended) return;
    const { ac, d, clr, sys } = this;
    this.t += dt;
    for (const e of sys.events.splice(0)) {
      this.events.push({ t: 'sys', id: e });
      if (e.startsWith('eng-on') && !this.lights.beacon) this.fault('start-beacon');
    }
    if (ac.onGround && !this.landedOnce && this.times.off && !this.times.fuelChecked) {
      this.times.fuelChecked = this.t;
      if (ac.fuel < this.fuel.min - 150) this.fault('low-fuel');
    }
    if (!this.times.takeoff && !ac.onGround && d.raFt > 50) {
      this.times.takeoff = this.t;
      this.fuelTo = ac.fuel;
    }
    if (!this.high && d.alt > this.plan.cruise - 250) this.high = true;
    if (this.high && !clr.descent && d.alt < this.plan.cruise - 700) this.fault('no-descent');
    if (!ac.onGround && d.alt < 9700 && d.ias > 262) this.fault('speed-250');
    if (ac.engines.some((e) => e.running) && !sys.dc) this.fault('power-lost');
    this.updateAround();
    if (this.ap.hold !== this.held) {
      this.held = this.ap.hold;
      this.clr.hold = false;
      if (this.held) this.holds++;
    }
    // bánh chạm thoáng qua khi đang bay lại thì chưa phải hạ cánh
    if (ac.onGround && this.times.takeoff && !this.landedOnce && !this.ap.toga) this.touchdown();
    if (ac.onGround) this.ground();
    this.updateNav(dt);
    this.updateRadio();
    this.advance();
    if (this.fatal && this.t > this.fatal.at) this.finish(this.fatal.text);
  }
  touchdown() {
    this.landedOnce = true;
    this.times.landing = this.t;
    this.fuelLd = this.ac.fuel;
    if (!this.clr.landing) this.fault('no-landing');
    this.nav = null;
  }
  /** Đường băng dưới mũi máy bay, tại sân bay a. */
  runwayUnder(a, ahead = 13) {
    const { psi } = this.d;
    return runwayAt(a.runways, this.ac.pos.x + Math.sin(psi) * ahead, this.ac.pos.z - Math.cos(psi) * ahead, 0);
  }
  ground() {
    const { ac, d, clr, plan } = this,
      a = this.landedOnce ? plan.to : plan.from;
    if (!this.landedOnce) {
      const rw = this.runwayUnder(a);
      if (d.gs > 0.5 && rw) {
        const ok = clr.takeoff ? rw.names.includes(plan.dep.name) || this.mayCross(rw) : this.mayCross(rw);
        if (!ok) this.fault('incursion');
      }
      if (d.gs > 26 && !clr.takeoff) this.fault('no-takeoff');
      if (d.gs > 40 && (ac.flapLever === 0 || ac.flapLever === 4)) this.fault('to-config');
      if (d.gs > 1.5 && !this.pushing && !clr.taxi) this.fault('no-taxi');
      if (d.gs > TAXI_MAX * KT && !clr.takeoff) this.fault('taxi-speed');
      if (ac.roughness > 1.5 && d.gs < 25) this.fault('off-paved');
    } else {
      // chọn lối ra khi đã đủ chậm: phải kịp giảm về tốc độ rẽ
      if (!this.nav && d.gs < 45 && this.arr) this.routeIn();
      const n = this.nav;
      if (n && !this.vacated && d.gs < 18 && n.s > (n.route.clearOf[this.ldgRw?.names.join('/')] ?? 0) && !this.runwayUnder(a, 0)) {
        this.vacated = true;
        this.events.push({ t: 'vacated' });
      }
      if (this.vacated) {
        const rw = this.runwayUnder(a);
        if (rw && d.gs > 0.5 && rw !== this.ldgRw && !this.mayCross(rw)) this.fault('incursion');
        // rời đường băng xong được đi thêm một đoạn để thân máy bay ra hẳn
        const away = n.s > (n.route.clearOf[this.ldgRw?.names.join('/')] ?? 0) + 90;
        if (away && d.gs > 1.5 && !clr['taxi-in']) this.fault('no-taxi');
        if (away && d.gs > TAXI_MAX * KT) this.fault('taxi-speed');
        if (ac.roughness > 1.5) this.fault('off-paved');
      }
    }
    const h = this.nextHold();
    if (h && this.nav.s > h.s + 12 && this.nav.s < h.sIn && d.gs > 0.5 && !(this.landedOnce && !this.vacated)) this.fault('hold-line');
  }
  routeIn() {
    const { d, ac } = this,
      a = this.plan.to,
      [x, z, psi] = this.here(a),
      end = this.plan.arr,
      along = (ac.pos.x - end.thr.x) * end.dir.x + (ac.pos.z - end.thr.z) * end.dir.z,
      room = Math.max(0, end.length - along - 90),
      need = clamp((d.gs * d.gs - 64) / 3.2 + 30, 0, room);
    this.ldgRw = runwayAt(a.runways, ac.pos.x, ac.pos.z, 5) || a.runways.find((r) => r.names.includes(end.name));
    const net = this.arr.net,
      st = this.arr.stand,
      r = net.toStand(x, z, end.course, st, need) || net.toStand(x, z, psi, st, 0);
    if (!r) return;
    this.startNav(r, a, () => net.toStand(...this.here(a), st));
  }
  advance() {
    if (this.around) return;
    for (let guard = 0; guard < 3; guard++) {
      const l = this.items();
      for (const i of l) {
        if (this.done.has(i.key) || i.read) continue;
        if (i.ok(this)) this.done.add(i.key);
      }
      const last = this.i === PHASES.length - 1;
      if (last) {
        this.sys.extAvail = true;
        if (l.every((i) => this.done.has(i.key))) this.finish(null);
        return;
      }
      const all = l.every((i) => this.done.has(i.key));
      if (!all && !this.phase.next(this)) return;
      for (const i of l) if (!this.done.has(i.key)) this.missed.push(`${i.n} (${this.phase.n})`);
      this.i++;
      this.times['p-' + this.phase.id] = this.t;
      if (this.phase.id === 'shutdown') this.times.on = this.t;
      this.events.push({ t: 'phase', id: this.phase.id, n: this.phase.n });
    }
  }
  finish(fail) {
    if (this.ended) return;
    this.ended = true;
    this.events.push({ t: 'end', fail });
    this.fail = fail;
  }
  /** Chế độ Thực tế: tự kết thúc khi đã tắt máy dù còn sót mục. */
  canFinish() {
    return !this.ended && this.phase.id === 'shutdown' && !this.sys.anyRunning(this.ac) && this.ac.parkBrake;
  }
  close() {
    if (!this.canFinish()) return;
    for (const i of this.items()) if (!this.done.has(i.key)) this.missed.push(`${i.n} (${this.phase.n})`);
    this.finish(null);
  }
  /** Có việc cần làm ngay thì không nên tua: trả về lý do. */
  busyNow() {
    if (this.pend) return 'đang liên lạc với ATC';
    if (this.canCall('cruise')) return 'đã tới mực bay, cần báo ATC';
    if (this.canCall('descent')) return 'sắp tới điểm giảm độ cao, cần xin phép';
    if (this.canCall('approach')) return 'cần gọi Tiếp cận';
    return null;
  }
  report() {
    const { times: t, fuel } = this,
      min = (a, b) => (a != null && b != null ? Math.round((b - a) / 60) : null);
    return {
      fail: this.fail,
      real: this.real,
      block: min(t.off, t.on),
      flight: min(t.takeoff, t.landing),
      tripPlan: fuel.trip,
      tripUsed: this.fuelTo && this.fuelLd ? Math.round(this.fuelTo - this.fuelLd) : null,
      left: Math.round(this.ac.fuel),
      used: Math.round(this.fuel0 - this.ac.fuel),
      faults: [...this.faults].sort((a, b) => b.heavy - a.heavy),
      missed: this.missed,
      arounds: this.arounds,
      holds: this.holds,
      phase: this.phase.n,
    };
  }
}
