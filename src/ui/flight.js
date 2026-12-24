import { NM } from '../sim/units.js';

const $ = (id) => document.getElementById(id);
const kg = (v) => Math.round(v).toLocaleString('vi-VN') + ' kg';
const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
};

/** Bảng công tắc: [nhóm, [[mã, nhãn, mô tả]]]. Mã bắt đầu bằng Key là lệnh bàn phím sẵn có. */
export const SWITCHES = [
  ['Điện', [['bat', 'PIN'], ['ext', 'ĐIỆN MẶT ĐẤT'], ['adirs', 'ADIRS']]],
  ['APU', [['apu', 'APU MASTER'], ['apustart', 'APU START'], ['bleed', 'APU BLEED']]],
  ['Động cơ', [['pumps', 'BƠM NHIÊN LIỆU'], ['ign', 'ENG MODE'], ['eng0', 'ĐỘNG CƠ 1'], ['eng1', 'ĐỘNG CƠ 2']]],
  ['Đèn', [['lt-beacon', 'BEACON'], ['lt-nav', 'NAV'], ['lt-strobe', 'STROBE'], ['lt-taxi', 'TAXI'], ['lt-land', 'LAND'], ['seat', 'THẮT DÂY']]],
  ['Khác', [['KeyU', 'XE ĐẨY'], ['KeyJ', 'CÁNH CẢN CHỜ'], ['KeyO', 'PHANH TỰ ĐỘNG']]],
]; // prettier-ignore

/** Giao diện của chuyến đầy đủ: tờ kế hoạch bay, checklist, nút ATC, bảng công tắc, báo cáo. */
export class FlightUI {
  constructor(game, ui) {
    this.g = game;
    this.ui = ui;
    this.sw = new Map();
    this.panel = false;
    this.phase = null;
    this.build();
  }
  get f() {
    return this.g.flow;
  }
  build() {
    const { g } = this,
      focus = (fn) => () => {
        fn();
        g.canvas.focus();
      };
    $('fConfirm').onclick = focus(() => g.cmd('KeyE'));
    $('fAtc').onclick = focus(() => g.cmd('KeyQ'));
    $('fPanel').onclick = $('pnClose').onclick = focus(() => g.cmd('KeyY'));
    $('fEnd').onclick = focus(() => this.f?.close());
    $('fHead').onclick = focus(() => $('flow').classList.toggle('min'));
    if (this.ui.isTouch) $('flow').classList.add('min');
    $('pnBody').replaceChildren(
      ...SWITCHES.map(([title, list]) => {
        const box = el('div', 'pn-group');
        box.append(el('h3', '', title));
        const row = el('div', 'pn-row');
        for (const [id, label] of list) {
          const b = el('button', 'pn-sw');
          b.type = 'button';
          b.dataset.id = id;
          b.append(el('b', '', label), el('i', '', ''));
          b.onclick = focus(() => g.cmd(id.startsWith('Key') ? id : 'sw:' + id));
          this.sw.set(id, b);
          row.append(b);
        }
        box.append(row);
        return box;
      }),
    );
    // trên màn hình cảm ứng, phím nêu trong lời nhắc bấm được luôn
    $('coachText').addEventListener('click', (e) => {
      const c = e.target.closest?.('kbd')?.dataset.c;
      if (c && this.f) g.cmd(c);
    });
    $('plGo').onclick = () => {
      $('dlgPlan').close();
      g.startFull(this.pick);
    };
    $('plBack').onclick = () => $('dlgPlan').close();
    $('plFuel').oninput = (e) => {
      this.pick.block = +e.target.value;
      this.syncFuel();
    };
    $('rpAgain').onclick = () => g.startFlight();
    $('rpMenu').onclick = () => g.toMenu();
    $('rpReplay').onclick = () => g.replay.open();
    $('dlgReport').addEventListener('cancel', (e) => e.preventDefault());
  }

  // ---------- Tờ kế hoạch bay ----------
  /** o: { plan, fuel (fuelPlan), mode, callsign } */
  dispatch(o) {
    this.pick = o;
    o.block = o.fuel.block;
    const { plan, fuel, mode } = o,
      real = mode === 'real',
      row = (a, b) => {
        const tr = el('tr');
        tr.append(el('td', '', a), el('td', '', b));
        return tr;
      };
    $('plTitle').textContent = `${o.callsign} · ${plan.from.iata} - ${plan.to.iata}`;
    $('plMode').textContent = real
      ? 'Chế độ Thực tế: không nhắc từng bước. Vào đường băng hoặc cất cánh khi chưa được phép thì chuyến bay dừng.'
      : 'Chế độ Hướng dẫn: làm theo lời nhắc ở góc trái, từng bước một.';
    $('plRoute').textContent = [plan.from.name, ...plan.points.map((p) => p.name), plan.to.name].join(' → ');
    $('plTable').replaceChildren(
      row('Đường băng đi, đến', `${plan.dep.name}, ${plan.arr.name}`),
      row('Quãng đường', `${Math.round(fuel.dist / NM)} dặm`),
      row('Độ cao hành trình', `${plan.cruise.toLocaleString('vi-VN')} ft`),
      row('Lăn bánh', kg(fuel.taxi)),
      row('Bay chặng', kg(fuel.trip)),
      row('Dự phòng 5%', kg(fuel.contingency)),
      row(`Tới sân dự bị${fuel.altn ? ` (${fuel.altn.name})` : ''}`, kg(fuel.altnFuel)),
      row('Bay chờ 30 phút', kg(fuel.hold)),
      row('Tối thiểu', kg(fuel.min)),
    );
    const s = $('plFuel');
    s.hidden = !real;
    s.min = 2000;
    s.max = 12000;
    s.value = o.block;
    this.syncFuel();
    $('dlgPlan').showModal();
    $('dlgPlan').scrollTop = 0;
    $('plGo').focus({ preventScroll: true });
  }
  syncFuel() {
    const { block, fuel } = this.pick,
      low = block < fuel.min;
    $('plBlock').textContent = kg(block);
    $('plBlock').className = low ? 'bad' : '';
    $('plNote').textContent = low ? 'Dưới mức tối thiểu, sẽ bị ghi lỗi khi khởi hành.' : '';
  }

  // ---------- Trong chuyến ----------
  start() {
    this.phase = null;
    this.last = '';
    this.toggle(false);
    $('fMsg').textContent = '';
  }
  toggle(on = !this.panel) {
    this.panel = on && !!this.f;
    if (this.f) this.f.panelOpen = this.panel;
    $('panel').hidden = !this.panel;
    this.ui.el.toggleAttribute('data-panel', this.panel);
    this.t = 0;
  }
  /** Câu ATC gần nhất, giữ lại để người chơi đọc lại. */
  message(e) {
    if (e.who === 'atc') $('fMsg').textContent = e.vi;
  }
  update(dt) {
    const { f } = this;
    $('flow').hidden = !f;
    if (!f) {
      if (this.panel) this.toggle(false);
      return;
    }
    if ((this.t -= dt) > 0) return;
    this.t = 0.12;
    const { ui } = this,
      items = f.items(),
      cur = f.current(),
      read = items.find((i) => i.read && !f.done.has(i.key)),
      ready = !!read && items.slice(0, items.indexOf(read)).every((i) => f.done.has(i.key));
    if (this.phase !== f.phase) {
      this.phase = f.phase;
      this.rows = items.map((i) => {
        const li = el('li', '', i.n);
        li.dataset.k = i.key;
        return li;
      });
      $('fList').replaceChildren(...this.rows);
      this.last = '';
    }
    ui.set('fName', `${f.i + 1}. ${f.phase.n}`);
    ui.set('fCount', `${items.filter((i) => f.done.has(i.key)).length}/${items.length}`);
    const sig = items.map((i) => (f.done.has(i.key) ? 1 : 0)).join('') + (cur?.key || '') + this.g.view; // đổi góc nhìn thì chiều cao danh sách đổi theo
    if (sig !== this.last) {
      this.last = sig;
      items.forEach((i, n) => {
        this.rows[n].className = f.done.has(i.key) ? 'done' : i === cur && !f.real ? 'now' : '';
      });
      const now = this.rows[items.indexOf(cur)];
      if (now) $('fList').scrollTop = now.offsetTop - $('fList').clientHeight / 2;
    }
    const back = f.pend?.stage === 'back';
    ui.set('fAtcTxt', back ? 'Nhắc lại' : f.pend ? 'Đang gọi…' : 'Gọi ATC');
    ui.cls('fAtc', 'hot', back || (!f.real && !f.pend && !!f.guide()?.t.includes('<kbd>Q</kbd>')));
    ui.cls('fConfirm', 'hot', ready && !f.real);
    ui.cls('fPanel', 'on', this.panel);
    ui.cls('fPanel', 'hot', !this.panel && !!f.guide()?.hi);
    $('fEnd').hidden = !f.canFinish();
    if (this.panel) this.syncPanel(f);
  }
  syncPanel(f) {
    const { ac, sys } = f,
      hi = f.guide()?.hi,
      cmd = {
        KeyU: [f.pushing ? 'mid' : f.pushed ? 'on' : '', f.pushing ? 'Đang lùi' : f.pushed ? 'Đã xong' : 'Gọi xe'],
        KeyJ: [ac.spoilerArmed ? 'on' : '', ac.spoilerArmed ? 'ARM' : 'Tắt'],
        KeyO: [ac.autobrake ? 'on' : '', ['Tắt', 'LO', 'MED', 'MAX'][ac.autobrake]],
      };
    for (const [id, b] of this.sw) {
      let s, t;
      if (cmd[id]) [s, t] = cmd[id];
      else {
        s = f.lit(id);
        t = s === 'on' ? 'Bật' : s === 'mid' ? 'Đang chạy' : s === 'avail' ? 'Có sẵn' : 'Tắt';
        if (id === 'apustart') t = sys.apuReady ? 'AVAIL' : sys.apu > 0 ? Math.round(sys.apu) + '%' : 'Tắt';
        if (id === 'adirs' && s === 'mid') t = sys.dc ? `Căn chỉnh ${Math.ceil(25 - sys.align)} s` : 'Chờ điện';
        if (id === 'ign') t = s ? 'IGN/START' : 'NORM';
        if (id.startsWith('eng') && s) t = `N1 ${Math.round(ac.engines[+id[3]].n1)}%`;
      }
      const cls = `pn-sw ${s}${hi === id ? ' hot' : ''}`;
      if (b.className !== cls) b.className = cls;
      if (b.lastChild.textContent !== t) b.lastChild.textContent = t;
    }
  }

  // ---------- Báo cáo ----------
  report(r, landing) {
    const min = (v) => (v === null ? 'chưa có' : `${v} phút`),
      row = (a, b, c = '') => {
        const tr = el('tr');
        tr.append(el('td', '', a), el('td', c, b));
        return tr;
      },
      n = r.faults.reduce((s, q) => s + q.count, 0);
    $('rpTitle').textContent = r.fail ? 'Chuyến bay bị dừng' : 'Hoàn tất chuyến bay';
    $('rpText').textContent = r.fail
      ? `${r.fail}. Dừng ở pha: ${r.phase}.`
      : n
        ? `Đã đưa máy bay tới bến và tắt máy, có ${n} lỗi quy trình.`
        : 'Đã đưa máy bay tới bến và tắt máy, không lỗi quy trình nào.';
    $('rpText').className = r.fail ? 'bad' : '';
    const rows = [row('Chế độ', r.real ? 'Thực tế' : 'Hướng dẫn')];
    if (r.block !== null || r.flight !== null) rows.push(row('Từ lúc rời bến tới lúc vào bến', min(r.block)), row('Thời gian bay', min(r.flight)));
    if (r.tripUsed !== null) rows.push(row('Nhiên liệu chặng: dùng / kế hoạch', `${kg(r.tripUsed)} / ${kg(r.tripPlan)}`));
    rows.push(row('Nhiên liệu còn lại', kg(r.left)));
    if (r.arounds) rows.push(row('Bay lại (go-around)', `${r.arounds} lần`));
    if (r.holds) rows.push(row('Bay chờ', `${r.holds} lần`));
    if (landing) {
      rows.push(row('Điểm hạ cánh', `${landing.score}/100${landing.auto ? ' (autopilot)' : ''}`, landing.score < 35 ? 'bad' : 'good'));
      for (const i of landing.items.slice(0, 3)) rows.push(row(i.label, i.val, i.cls));
    }
    $('rpTable').replaceChildren(...rows);
    const list = (id, title, l) => {
      $(id).hidden = !l.length;
      $(id).replaceChildren(el('h3', '', title), ...l);
    };
    list(
      'rpFaults',
      'Lỗi quy trình',
      r.faults.map((q) => el('p', q.heavy ? 'bad' : '', `${q.n}${q.count > 1 ? `, ${q.count} lần, lần đầu ở pha` : ', ở pha'} ${q.phase}`)),
    );
    list('rpMissed', 'Mục đã bỏ sót', r.missed.map((q) => el('p', '', q)));
    this.openReport();
  }
  openReport() {
    $('rpReplay').hidden = !this.g.replay.available;
    $('dlgReport').showModal();
    $('dlgReport').scrollTop = 0;
  }
}
