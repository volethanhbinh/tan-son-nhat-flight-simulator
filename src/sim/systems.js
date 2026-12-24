import { approach } from './units.js';

// Hệ thống máy bay cho chuyến đầy đủ: điện, APU, khí nén, bơm nhiên liệu, nổ và tắt động cơ.
// Chỉ gắn vào Aircraft (ac.sys) khi cần; không gắn thì máy bay chạy như động cơ đã nổ sẵn.
// Thời gian đã rút ngắn so với máy bay thật để người chơi không phải chờ lâu.

export const APU_TIME = 20, // giây từ lúc bấm START tới khi có điện và khí nén
  ALIGN_TIME = 25, // giây căn chỉnh ADIRS
  LIGHT_N1 = 5.4, // vòng tua đủ để đốt nhiên liệu
  IDLE_N1 = 18; // từ đây coi như động cơ đã nổ xong
const APU_BURN = 130 / 3600; // kg/s

export class Systems {
  constructor() {
    this.sw = { bat: false, ext: false, adirs: false, apu: false, bleed: false, pumps: false, ign: false, seat: false, eng: [false, false] };
    this.apu = 0; // vòng tua APU, %
    this.apuStart = false;
    this.align = 0; // giây đã căn chỉnh
    this.extAvail = true; // xe điện mặt đất còn cắm
    this.ac = false; // có điện xoay chiều: màn hình sáng
    this.dc = false; // có điện một chiều (pin)
    this.air = false; // có khí nén để nổ máy
    this.events = [];
  }
  get apuReady() {
    return this.apu >= 95;
  }
  get aligned() {
    return this.align >= ALIGN_TIME;
  }
  /** Đặt máy bay về trạng thái nguội tại bến. */
  cold(ac) {
    for (const e of ac.engines) Object.assign(e, { running: false, starter: false, spool: false, n1: 0, target: 0, egt: 35, ff: 0, thrust: 0, reverse: 0 });
    ac.computeDerived();
    return this;
  }
  /** Bấm nút START của APU. Trả về lý do nếu không được. */
  startApu(ac) {
    if (!this.dc) return 'chưa có điện, bật pin trước';
    if (!this.sw.apu) return 'bật APU MASTER trước';
    if (ac.fuel <= 0) return 'hết nhiên liệu';
    this.apuStart = true;
    return null;
  }
  running(ac, i) {
    const e = ac.engines[i];
    return e.running && e.n1 >= IDLE_N1;
  }
  bothRunning(ac) {
    return this.running(ac, 0) && this.running(ac, 1);
  }
  anyRunning(ac) {
    return ac.engines.some((e) => e.running);
  }
  /** Vì sao động cơ i đang bật công tắc mà chưa nổ; null nếu không có gì cản. */
  why(ac, i) {
    const e = ac.engines[i];
    if (!this.sw.eng[i] || e.running) return null;
    if (ac.fuel <= 0) return 'hết nhiên liệu';
    if (!this.dc) return 'không có điện';
    if (!this.sw.ign) return 'núm ENG MODE chưa để IGN/START';
    if (!this.air) return 'không có khí nén: cần APU BLEED hoặc động cơ kia';
    if (!this.sw.pumps) return 'chưa bật bơm nhiên liệu';
    return null;
  }
  update(dt, ac) {
    const { sw } = this;
    // ---- APU ----
    if (!sw.apu || ac.fuel <= 0) this.apuStart = false;
    if (this.apu === 0 && this.apuStart && !this.dc) this.apuStart = false;
    const was = this.apuReady;
    this.apu = approach(this.apu, this.apuStart ? 100 : 0, 100 / APU_TIME, dt);
    if (this.apuReady && !was) this.events.push('apu-ready');
    if (this.apu > 5 && this.apuStart) ac.fuel = Math.max(0, ac.fuel - APU_BURN * dt);
    // ---- Điện, khí nén ----
    this.ac = (sw.ext && this.extAvail) || this.apuReady || this.running(ac, 0) || this.running(ac, 1);
    this.dc = this.ac || sw.bat;
    this.air = (this.apuReady && sw.bleed) || this.running(ac, 0) || this.running(ac, 1);
    this.align = sw.adirs && this.dc ? Math.min(ALIGN_TIME, this.align + dt) : 0;
    // ---- Động cơ ----
    ac.engines.forEach((e, i) => {
      if (!sw.eng[i]) {
        if (e.running) this.events.push('eng-off' + (i + 1));
        e.running = e.starter = e.spool = false;
        return;
      }
      if (e.running) {
        e.starter = false;
        if (e.spool && e.n1 >= IDLE_N1 + 1) {
          e.spool = false;
          this.events.push('eng-on' + (i + 1));
        }
        return;
      }
      e.starter = this.dc && sw.ign && this.air && ac.fuel > 0;
      if (e.starter && e.n1 > LIGHT_N1 && sw.pumps) e.running = e.spool = true;
    });
  }
}
