import { clamp, lerp, smoothstep } from '../sim/units.js';

/** Toàn bộ âm thanh được tổng hợp trực tiếp bằng WebAudio, không cần file. */
export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.8;
    this.voice = null;
    this.speechOn = 'speechSynthesis' in window;
  }

  /** Phải gọi từ một thao tác của người dùng. */
  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    this.master.connect(comp);
    comp.connect(c.destination);
    const len = c.sampleRate * 3,
      w = c.createBuffer(1, len, c.sampleRate),
      p = c.createBuffer(1, len, c.sampleRate),
      a = w.getChannelData(0),
      b = p.getChannelData(0);
    let l = 0;
    for (let i = 0; i < len; i++) {
      a[i] = Math.random() * 2 - 1;
      l = (l + 0.02 * a[i]) / 1.02;
      b[i] = l * 3.5;
    }
    this.white = w;
    this.brown = p;
    const noise = (buf, type, f, q = 0.7) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const bf = c.createBiquadFilter();
      bf.type = type;
      bf.frequency.value = f;
      bf.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(bf);
      bf.connect(g);
      g.connect(this.bus);
      s.start(0, Math.random() * 2);
      return { s, f: bf, g };
    };
    const tone = (type, f) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = 0;
      const bf = c.createBiquadFilter();
      bf.type = 'lowpass';
      bf.frequency.value = 6000;
      o.connect(bf);
      bf.connect(g);
      g.connect(this.bus);
      o.start();
      return { o, g, f: bf };
    };
    this.bus = c.createBiquadFilter();
    this.bus.type = 'lowpass';
    this.bus.frequency.value = 16000;
    this.bus.connect(this.master);
    this.n = {
      rumble: noise(this.brown, 'lowpass', 160),
      roar: noise(this.white, 'bandpass', 420, 0.5),
      hiss: noise(this.white, 'bandpass', 2600, 0.6),
      wind: noise(this.white, 'bandpass', 700, 0.4),
      roll: noise(this.brown, 'lowpass', 110),
      rain: noise(this.white, 'highpass', 3200),
      gear: noise(this.white, 'bandpass', 900, 0.6),
      avionics: noise(this.white, 'bandpass', 480, 0.8),
      apu: noise(this.white, 'bandpass', 500, 0.8),
      scrape: noise(this.white, 'bandpass', 1700, 1.2),
    };
    this.t = [0, 1].map((i) => ({
      fan: tone('sine', 500),
      buzz: tone('sawtooth', 80),
      core: tone('triangle', 1200),
      det: 1 + i * 0.008,
    }));
    this.whine = tone('triangle', 120); // APU
    this.motor = tone('sawtooth', 190);
    this.motor.f.frequency.value = 900;
    if (this.speechOn) {
      const pick = () => {
        const v = speechSynthesis.getVoices();
        this.voice =
          v.find((q) => /en-GB/i.test(q.lang) && /male|george|ryan|daniel/i.test(q.name) && !/female/i.test(q.name)) ||
          v.find((q) => /en-GB/i.test(q.lang)) ||
          v.find((q) => /^en/i.test(q.lang)) ||
          null;
      };
      pick();
      speechSynthesis.onvoiceschanged = pick;
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
    if (m && this.speechOn) speechSynthesis.cancel();
  }
  suspend() {
    this.ctx?.suspend();
    if (this.speechOn) speechSynthesis.cancel();
  }
  resume() {
    this.ctx?.resume();
  }

  /** inside: 0 ngoài .. 1 trong buồng lái */
  update(ac, { inside, dist = 20, rain, slatMoving, gearMoving, crashed, dopp = 1 }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k),
      d = ac.d,
      n1 = (ac.engines[0].n1 + ac.engines[1].n1) / 2,
      x = clamp((n1 - 18) / 74, 0, 1),
      on = crashed ? 0 : 1,
      eng = on * smoothstep(1, 17, n1), // động cơ tắt thì im hẳn
      apu = ac.sys ? ac.sys.apu / 100 : 0;
    const att = inside > 0.5 ? 0.42 : clamp(34 / Math.max(dist, 14), 0.02, 1.15);
    set(this.bus.frequency, inside > 0.5 ? 2600 : lerp(1500, 15000, clamp(90 / Math.max(dist, 20), 0, 1)), 0.15);
    const N = this.n,
      rev = Math.max(ac.engines[0].reverse, ac.engines[1].reverse);
    set(N.rumble.g.gain, eng * att * (0.16 + x * x * 1.5 + rev * x * 1.3));
    set(N.rumble.f.frequency, (110 + x * 190) * dopp);
    set(N.roar.g.gain, eng * att * (0.012 + Math.pow(x, 2.2) * 0.42 + rev * x * 0.4));
    set(N.roar.f.frequency, (320 + x * 420) * dopp);
    set(N.hiss.g.gain, eng * att * (0.022 + x * 0.06));
    set(N.hiss.f.frequency, (1900 + x * 2600) * dopp);
    this.t.forEach((e, i) => {
      const r = ac.engines[i].n1 / 100,
        f = e.det * dopp;
      set(e.fan.o.frequency, Math.max(60, r * 2300 * f));
      set(e.fan.g.gain, on * att * (0.028 + r * 0.02) * smoothstep(0.1, 0.25, r));
      set(e.core.o.frequency, Math.max(80, (700 + r * 2900) * f));
      set(e.core.g.gain, on * att * 0.011 * smoothstep(0.05, 0.2, r));
      set(e.buzz.o.frequency, Math.max(20, r * 88 * f));
      set(e.buzz.g.gain, on * att * 0.075 * smoothstep(0.62, 0.9, r));
    });
    const v = d.ias;
    set(
      N.wind.g.gain,
      on * (inside > 0.5 ? 0.00000285 : 0.0000012) * v * v * (1 + ac.gearPos * 0.35 + ac.surf.spoiler * 0.6 + ac.surf.flap / 120),
    );
    set(N.wind.f.frequency, 380 + v * 2.1);
    const gnd = ac.onGround && d.gs > 0.5;
    set(
      N.roll.g.gain,
      gnd ? on * clamp(d.gs / 55, 0, 1) * (inside > 0.5 ? 1.5 : 0.35 * att) * (1 + clamp(ac.roughness / 20, 0, 2)) : 0,
      0.04,
    );
    set(N.roll.f.frequency, 60 + d.gs * 1.8);
    set(N.rain.g.gain, rain * (inside > 0.5 ? 0.1 + v * 0.0007 : 0.06) + on * (ac.afloat ? 0.012 + ac.spray * (inside > 0.5 ? 0.3 : 0.5 * att) : 0));
    set(N.avionics.g.gain, inside * (ac.sys && !ac.sys.ac ? 0 : 0.035));
    set(N.apu.g.gain, on * att * 0.1 * apu * (1 - 0.7 * eng));
    set(N.apu.f.frequency, 500 + apu * 1500);
    set(this.whine.o.frequency, 120 + apu * 860);
    set(this.whine.g.gain, on * att * 0.02 * smoothstep(0.05, 0.4, apu) * (1 - 0.7 * eng));
    set(N.gear.g.gain, gearMoving && on ? 0.1 : 0, 0.15);
    set(N.scrape.g.gain, ac.scraping * 0.6, 0.05);
    set(this.motor.g.gain, slatMoving && on ? 0.018 * (inside > 0.5 ? 1 : 0.4) : 0, 0.1);
  }

  burst(buf, { type = 'bandpass', f = 800, f2 = f, q = 1, g = 0.5, a = 0.005, d = 0.4 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource(),
      bf = c.createBiquadFilter(),
      gn = c.createGain();
    s.buffer = buf;
    bf.type = type;
    bf.frequency.setValueAtTime(f, t);
    bf.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + d);
    bf.Q.value = q;
    gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(g, t + a);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    s.connect(bf);
    bf.connect(gn);
    gn.connect(this.master);
    s.start(t, Math.random());
    s.stop(t + a + d + 0.05);
  }
  beep(f, d = 0.12, g = 0.12, type = 'sine', at = 0) {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime + at,
      o = c.createOscillator(),
      gn = c.createGain();
    o.type = type;
    o.frequency.value = f;
    gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(g, t + 0.008);
    gn.gain.setValueAtTime(g, t + d * 0.7);
    gn.gain.linearRampToValueAtTime(0, t + d);
    o.connect(gn);
    gn.connect(this.master);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  touchdown(k) {
    this.burst(this.white, { f: 1500, f2: 700, q: 2.5, g: 0.25 + k * 0.3, d: 0.5 });
    this.burst(this.brown, { type: 'lowpass', f: 140, f2: 50, g: 0.9 + k * 1.4, d: 0.5 });
  }
  /** Thân máy bay đập xuống nước. */
  splash(k) {
    this.burst(this.white, { type: 'lowpass', f: 2600, f2: 500, q: 0.6, g: 0.35 + k * 0.5, a: 0.02, d: 1.5 });
    this.burst(this.brown, { type: 'lowpass', f: 150, f2: 45, g: 0.8 + k * 1.6, d: 0.8 });
  }
  thump(k = 0.5) {
    this.burst(this.brown, { type: 'lowpass', f: 120, f2: 45, g: k, d: 0.22 });
  }
  click() {
    this.burst(this.white, { f: 2600, q: 3, g: 0.09, d: 0.03 });
  }
  chime() {
    this.beep(780, 0.35, 0.12);
  }
  warn() {
    this.beep(1050, 0.12, 0.13, 'triangle');
    this.beep(1050, 0.12, 0.13, 'triangle', 0.22);
    this.beep(1050, 0.12, 0.13, 'triangle', 0.44);
  }
  apOff() {
    for (let i = 0; i < 3; i++) {
      this.beep(660, 0.09, 0.11, 'triangle', i * 0.36);
      this.beep(880, 0.09, 0.11, 'triangle', i * 0.36 + 0.1);
      this.beep(1100, 0.12, 0.11, 'triangle', i * 0.36 + 0.2);
    }
  }
  thunder() {
    const d = 2 + Math.random() * 2;
    this.burst(this.brown, { type: 'lowpass', f: 320, f2: 50, g: 1.7, a: 0.12, d });
  }
  explosion() {
    this.burst(this.brown, { type: 'lowpass', f: 900, f2: 40, g: 3.2, d: 3.2 });
    this.burst(this.white, { f: 900, f2: 120, q: 0.4, g: 1.1, d: 1.6 });
  }

  /** Giọng gọi độ cao / cảnh báo (tiếng Anh như máy bay thật). */
  say(text, { rate = 1.15, pitch = 0.75, urgent = false, radio = false, pilot = false } = {}) {
    if (this.muted || !this.speechOn) return;
    if (urgent) speechSynthesis.cancel();
    else if (speechSynthesis.pending) return;
    if (radio) {
      this.burst(this.white, { f: 1800, q: 1, g: 0.1, d: 0.08 });
      rate = 1.12;
      pitch = pilot ? 0.8 : 1.0; // phi công và đài nghe khác nhau
    }
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.lang = this.voice?.lang || 'en-GB';
    u.rate = rate;
    u.pitch = pitch;
    u.volume = radio ? 0.75 : 1;
    speechSynthesis.speak(u);
  }
}
