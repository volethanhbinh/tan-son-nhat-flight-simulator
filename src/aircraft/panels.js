import * as THREE from 'three';
import { canvas, canvasTex } from '../gfx/textures.js';

// Bảng công tắc bấm được trong buồng lái: trần (điện, APU, nhiên liệu, đèn) và cụm nổ máy ở bệ giữa.
// Mỗi bảng là một tấm phẳng; bấm trúng đâu thì tra theo toạ độ ảnh, nên không tốn thêm lưới cho từng nút.

const LIT = { on: '#2dff62', mid: '#ffb02e', avail: '#6fd0ff', '': '#27343a' };

export class SwitchPanel {
  /** boxes: [{ x, y, w, h, t, sw: [[mã, nhãn, tên khi rê chuột]], dead: [nhãn] }] tính bằng điểm ảnh, gốc ở góc trên trái. */
  constructor(W, H, boxes, face = '#8496a5') {
    Object.assign(this, { W, H, boxes, face });
    [this.c, this.g] = canvas(W, H);
    [this.ec, this.eg] = canvas(W, H);
    this.t = canvasTex(this.c);
    this.et = canvasTex(this.ec);
    this.mat = new THREE.MeshStandardMaterial({ map: this.t, emissive: 0xffffff, emissiveMap: this.et, emissiveIntensity: 0, roughness: 0.7 });
    this.areas = [];
    for (const b of boxes) {
      const all = [...(b.sw || []), ...(b.dead || []).map((n) => [null, n])],
        cw = b.w / all.length,
        s = Math.min(cw - 10, b.h - 34);
      all.forEach(([id, label, name], i) =>
        this.areas.push({ id, label, name, x: b.x + cw * (i + 0.5) - s / 2, y: b.y + 28 + (b.h - 32 - s) / 2, s }),
      );
    }
    this.last = null;
    this.draw({});
  }
  /** Công tắc tại toạ độ ảnh uv (0..1, v hướng lên), hoặc null. */
  at(uv) {
    const x = uv.x * this.W,
      y = (1 - uv.y) * this.H,
      a = this.areas.find((q) => q.id && x > q.x - 4 && x < q.x + q.s + 4 && y > q.y - 4 && y < q.y + q.s + 4);
    return a ? { name: a.name, act: 'sw:' + a.id } : null;
  }
  /** st.lit(mã) cho trạng thái đèn, st.hi: công tắc đang được nhắc. */
  draw(st) {
    const states = this.areas.map((a) => (a.id && st.lit ? st.lit(a.id) : '')),
      sig = states.join() + '|' + (st.hi || '');
    if (sig === this.last) return;
    this.last = sig;
    const { g, eg, W, H } = this;
    g.fillStyle = this.face;
    g.fillRect(0, 0, W, H);
    eg.fillStyle = '#000';
    eg.fillRect(0, 0, W, H);
    for (const b of this.boxes) {
      g.strokeStyle = '#2d373e';
      g.lineWidth = 3;
      g.strokeRect(b.x, b.y, b.w, b.h);
      for (const q of [g, eg]) this.text(q, b.t, b.x + b.w / 2, b.y + 19, q === g ? '#f2f5f6' : '#8e979c', 18);
    }
    this.areas.forEach((a, i) => {
      const { x, y, s } = a;
      g.fillStyle = '#15191c';
      g.fillRect(x, y, s, s);
      g.strokeStyle = '#39444b';
      g.lineWidth = 2;
      g.strokeRect(x, y, s, s);
      const words = a.label.split(' '),
        px = Math.min(s / 4.2, (s * 1.45) / Math.max(...words.map((w) => w.length)));
      for (const q of [g, eg])
        words.forEach((w, k) => this.text(q, w, x + s / 2, y + s * 0.36 + (k - (words.length - 1) / 2) * px * 1.05, a.id ? '#e8ecee' : '#6f7a81', px));
      if (!a.id) return;
      for (const q of [g, eg]) {
        q.fillStyle = LIT[states[i]] || LIT[''];
        if (q === g || states[i]) q.fillRect(x + s * 0.16, y + s * 0.72, s * 0.68, s * 0.14);
        if (st.hi === a.id) {
          q.strokeStyle = '#ffae1a';
          q.lineWidth = 6;
          q.strokeRect(x - 1, y - 1, s + 2, s + 2);
        }
      }
    });
    this.t.needsUpdate = this.et.needsUpdate = true;
  }
  text(q, t, x, y, col, px) {
    q.fillStyle = col;
    q.font = `bold ${px.toFixed(1)}px Arial`;
    q.textAlign = 'center';
    q.textBaseline = 'middle';
    q.fillText(t, x, y);
  }
}

const row = (y, h, list) => {
  const w = (1024 - 14 * (list.length + 1)) / list.length;
  return list.map((b, i) => ({ ...b, x: 14 + i * (w + 14), y, w, h }));
};
/** Mép dưới ảnh là mép trước của trần, chỗ phi công nhìn lên thấy rõ nhất: để công tắc dùng được ở đó. */
export const overheadPanel = () =>
  new SwitchPanel(1024, 1024, [
    ...row(12, 118, [
      { t: 'FLT CTL', dead: ['ELAC 1', 'SEC 1', 'FAC 1'] },
      { t: 'EVAC', dead: ['EVAC CMD', 'HORN OFF'] },
      { t: 'EMER ELEC PWR', dead: ['RAT', 'GEN 1'] },
    ]),
    ...row(142, 118, [
      { t: 'GPWS', dead: ['TERR', 'SYS', 'FLAP'] },
      { t: 'FIRE', dead: ['ENG 1', 'APU', 'ENG 2'] },
      { t: 'OXYGEN', dead: ['MASK', 'CREW'] },
    ]),
    ...row(272, 118, [
      { t: 'CALLS', dead: ['MECH', 'FWD', 'AFT'] },
      { t: 'HYD', dead: ['ENG 1', 'PTU', 'ENG 2'] },
      { t: 'RCDR', dead: ['GND CTL', 'CVR TEST'] },
    ]),
    ...row(402, 118, [
      { t: 'WIPER', dead: ['SLOW', 'FAST'] },
      { t: 'ANTI ICE', dead: ['WING', 'ENG 1', 'ENG 2'] },
      { t: 'VENT', dead: ['BLOWER', 'EXTRACT'] },
    ]),
    ...row(532, 150, [
      { t: 'ADIRS', sw: [['adirs', 'NAV', 'ADIRS: dẫn đường']] },
      { t: 'FUEL', sw: [['pumps', 'PUMPS', 'Bơm nhiên liệu']] },
      { t: 'AIR COND', sw: [['bleed', 'APU BLEED', 'Khí nén APU']], dead: ['PACK 1', 'PACK 2'] },
      { t: 'CABIN PRESS', sw: [['ditch', 'DITCHING', 'DITCHING: đóng các van dưới bụng, tắt cảnh báo địa hình và càng']] },
    ]),
    ...row(694, 150, [
      { t: 'ELEC', sw: [['bat', 'BAT', 'Pin'], ['ext', 'EXT PWR', 'Điện mặt đất']] }, // prettier-ignore
      { t: 'APU', sw: [['apu', 'MASTER SW', 'APU MASTER'], ['apustart', 'START', 'APU START']] }, // prettier-ignore
      { t: 'SIGNS', sw: [['seat', 'SEAT BELTS', 'Đèn báo thắt dây']], dead: ['NO SMOKE'] },
    ]),
    ...row(856, 156, [
      {
        t: 'EXT LT',
        sw: [
          ['lt-strobe', 'STROBE', 'Đèn chớp'],
          ['lt-beacon', 'BEACON', 'Đèn chống va chạm'],
          ['lt-nav', 'NAV', 'Đèn định vị'],
          ['lt-land', 'LAND', 'Đèn hạ cánh'],
          ['lt-taxi', 'TAXI', 'Đèn lăn'],
        ],
      },
    ]),
  ]);
export const enginePanel = () =>
  new SwitchPanel(
    384,
    440,
    [
      { x: 10, y: 10, w: 364, h: 200, t: 'ENG MASTER', sw: [['eng0', '1', 'Động cơ 1'], ['eng1', '2', 'Động cơ 2']] }, // prettier-ignore
      { x: 80, y: 222, w: 224, h: 208, t: 'ENG MODE', sw: [['ign', 'IGN START', 'ENG MODE: IGN/START hoặc NORM']] },
    ],
    '#7f92a3',
  );
