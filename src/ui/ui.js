import { fma, FmaWatch } from '../sim/fma.js';
import { QUALITY } from '../gfx/pipeline.js';
import { LIVERIES } from '../aircraft/livery.js';
import { APPROACHES, WEATHER, MODES, missionsAt, KEYS, CAMERAS } from '../game/config.js';
import { REPLAY_CAMS, REPLAY_RATES } from '../game/replay.js';
import { planRoute } from '../world/routes.js';
import { FPM, NM, clamp } from '../sim/units.js';
import { landingCard, cardFile } from './share.js';
import { FlightMap } from './map.js';
import { FlightUI } from './flight.js';

const $ = (id) => document.getElementById(id);
/** Tên nút tương ứng trên màn hình cảm ứng. */
const TOUCH_NAMES = {
  W: 'Cần ga',
  S: 'Cần ga',
  A: '◀ Lái ▶',
  D: '◀ Lái ▶',
  '←': '◀ Lái ▶',
  '→': '◀ Lái ▶',
  '↓': 'kéo cần lái xuống',
  '↑': 'đẩy cần lái lên',
  G: 'Càng',
  F: 'Cánh tà +',
  V: '−',
  N: 'Phanh tay',
  K: 'Phanh gió',
  O: 'Autobrake',
  L: 'Đèn pha',
  Z: 'AP',
  T: 'A/THR',
  I: 'ILS',
  R: 'Reverse',
  Space: 'Phanh',
  C: 'Góc nhìn',
  Tab: 'Bản đồ',
  U: 'Đẩy lùi',
  X: 'Tua',
  J: 'Cánh cản',
  Q: 'Gọi ATC',
  E: 'Xác nhận',
  Y: 'Công tắc',
  Home: 'TOGA',
  0: 'Chờ',
};
const pad = (n, k) => String(Math.round(n)).padStart(k, '0');

/** Toàn bộ phần HTML: menu, bảng thông số, hộp thoại, điều khiển cảm ứng. */
export class UI {
  constructor(game) {
    this.g = game;
    this.cache = new Map();
    this.touchThr = null;
    this.watch = new FmaWatch();
    this.capT = 0;
    this.tAcc = 0;
    this.el = document.body;
    this.buildMenu();
    this.buildHud();
    this.buildDialogs();
    this.buildReplay();
    this.buildTouch();
    this.map = new FlightMap(game, this);
    this.flight = new FlightUI(game, this);
  }
  set(id, v) {
    if (this.cache.get(id) === v) return;
    this.cache.set(id, v);
    $(id).textContent = v;
  }
  cls(id, c, on) {
    const k = id + '.' + c;
    if (this.cache.get(k) === on) return;
    this.cache.set(k, on);
    $(id).classList.toggle(c, on);
  }

  // ---------- Màn hình tải ----------
  loading(p, t) {
    $('loadBar').style.width = Math.round(p * 100) + '%';
    $('loadText').textContent = t;
  }
  /** Hiện lại màn hình chờ khi phải đổi cảnh. */
  busy(on) {
    if (!on) return this.loaded();
    clearTimeout(this.loadT);
    $('loadBar').style.background = '';
    this.loading(0, 'Đang chuẩn bị…');
    $('loadName').textContent = this.g.site.name;
    $('loading').hidden = false;
    $('loading').classList.remove('done');
  }
  loaded() {
    $('loading').classList.add('done');
    this.loadT = setTimeout(() => {
      $('loading').hidden = true;
    }, 800);
  }
  fail(msg) {
    $('loadText').textContent = msg;
    $('loadBar').style.background = '#ff5a47';
  }

  state(s) {
    this.el.dataset.state = s;
    if (s !== 'fly') this.map.close();
    $('menu').hidden = s !== 'menu';
    $('hud').hidden = s === 'menu' || s === 'loading' || s === 'replay';
    $('replay').hidden = s !== 'replay';
    for (const d of document.querySelectorAll('dialog')) if (d.open) d.close();
    if (s === 'fly') $('touch').hidden = !this.isTouch;
  }

  // ---------- Menu ----------
  /** Dãy nút chọn một. group: nhóm cập nhật cùng nhau (mặc định là nhóm của menu). */
  seg(id, items, get, pick, group = (this.segs ||= [])) {
    const box = $(id);
    box.replaceChildren(
      ...items.map(([v, t]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = t;
        b.dataset.v = v;
        b.setAttribute('role', 'radio');
        b.onclick = () => {
          pick(v);
          if (group === this.segs) this.syncMenu();
          else for (const f of group) f();
        };
        return b;
      }),
    );
    const sync = () => {
      for (const b of box.children) b.setAttribute('aria-checked', String(b.dataset.v === get()));
    };
    // dựng lại cùng một dãy nút (đổi sân bay) thì thay hàm cũ
    sync.box = id;
    const k = group.findIndex((f) => f.box === id);
    if (k < 0) group.push(sync);
    else group[k] = sync;
  }
  buildMenu() {
    const g = this.g,
      o = g.opt;
    this.buildSite();
    // chỉ có một sân bay thì chưa cần ô chọn
    $('rowAirport').hidden = g.airports.list.length < 2;
    this.seg(
      'optAirport',
      g.airports.list.map((a) => [a.icao, a.name]),
      () => o.airport,
      (v) => g.openAirport(v),
    );
    this.seg(
      'optLivery',
      Object.entries(LIVERIES).map(([k, l]) => [k, l.label || l.name]),
      () => o.livery,
      (v) => g.setLivery(v),
    );
    this.seg(
      'optMode',
      Object.entries(MODES),
      () => o.mode,
      (v) => {
        o.mode = v;
        g.save();
      },
    );
    this.seg(
      'optApproach',
      Object.entries(APPROACHES),
      () => o.approach,
      (v) => {
        o.approach = v;
        g.save();
      },
    );
    this.seg(
      'optWeather',
      Object.entries(WEATHER).map(([k, w]) => [k, w.label]),
      () => o.weather,
      (v) => {
        o.weather = v;
        this.live();
      },
    );
    for (const id of ['optQuality', 'optQuality2'])
      this.seg(
        id,
        Object.entries(QUALITY).map(([k, q]) => [k, q.label]),
        () => o.quality,
        (v) => g.setQuality(v),
      );
    const rng = (id, key, fn) => {
      $(id).addEventListener('input', (e) => {
        o[key] = +e.target.value;
        fn?.();
        this.syncMenu();
      });
    };
    rng('optHour', 'hour', () => this.live());
    rng('optWind', 'wind', () => this.live());
    rng('optWdir', 'wdir', () => this.live());
    $('btnStart').onclick = () => g.startFlight();
    $('btnKeys').onclick = () => $('dlgKeys').showModal();
  }
  /** Phần menu phụ thuộc sân bay đi, đến đang chọn. */
  buildSite() {
    const g = this.g,
      o = g.opt,
      { site, dest } = g;
    $('menuName').textContent = $('loadName').textContent = site.name;
    $('menuCode').textContent = `${site.icao} / ${site.iata}`;
    $('missions').replaceChildren(
      ...missionsAt(site, dest).map((m) => {
        const b = document.createElement('button');
        b.className = 'mission';
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.dataset.v = m.id;
        const t = document.createElement('b'),
          d = document.createElement('span');
        t.textContent = m.name;
        d.textContent = m.desc;
        b.append(t, d);
        b.onclick = () => {
          o.mission = m.id;
          if (m.set) Object.assign(o, m.set);
          g.save();
          this.live();
          this.syncMenu();
        };
        b.ondblclick = () => g.startFlight();
        return b;
      }),
    );
    this.seg(
      'optRunway',
      site.ends.map((r) => [r.name, r.name]),
      () => o.runway,
      (v) => {
        o.runway = v;
        g.save();
      },
    );
    if (dest) {
      this.seg(
        'optDest',
        g.airports.list.filter((a) => a !== site).map((a) => [a.icao, a.name]),
        () => o.dest,
        (v) => g.setDest(v),
      );
      this.seg(
        'optDestRunway',
        dest.ends.map((r) => [r.name, r.name]),
        () => o.destRunway,
        (v) => {
          o.destRunway = v;
          g.save();
        },
      );
      const p = planRoute(site, dest, site.defaultEnd, dest.defaultEnd);
      $('routeInfo').textContent =
        `Lộ trình: ${[site.iata, ...p.points.map((q) => q.name), dest.iata].join(' → ')}. ` +
        `Khoảng ${Math.round(p.dist / NM)} dặm, bay ở ${p.cruise.toLocaleString('vi-VN')} ft.`;
    }
    this.syncMenu();
  }
  live() {
    if (this.g.state === 'menu') {
      this.g.applyWeather();
      this.g.save();
    }
  }
  syncMenu() {
    const o = this.g.opt;
    for (const b of $('missions').children) b.setAttribute('aria-checked', String(b.dataset.v === o.mission));
    for (const f of this.segs) f();
    for (const e of document.querySelectorAll('[data-route]')) e.hidden = !['route', 'full'].includes(o.mission);
    for (const e of document.querySelectorAll('[data-full]')) e.hidden = o.mission !== 'full';
    const liv = LIVERIES[o.livery] || LIVERIES.hcmut;
    $('liveryVal').textContent = `${liv.callsign} · ${liv.reg}`;
    $('optHour').value = o.hour;
    $('optWind').value = o.wind;
    $('optWdir').value = o.wdir;
    $('hourVal').textContent = `${pad(Math.floor(o.hour), 2)}:${pad((o.hour % 1) * 60, 2)}`;
    $('windVal').textContent = o.wind + ' kt';
    $('wdirVal').textContent = pad(o.wdir, 3) + '°';
    const b = this.g.best;
    $('best').textContent =
      b === null ? 'Chưa có điểm hạ cánh. Điểm cao nhất của bạn sẽ được lưu ở đây.' : `Điểm hạ cánh cao nhất: ${b}/100`;
  }

  // ---------- HUD ----------
  buildHud() {
    const g = this.g;
    $('hPause').onclick = () => g.pause();
    $('hCam').onclick = () => {
      g.cmd('KeyC');
      g.canvas.focus();
    };
    $('hWarp').onclick = () => {
      g.cmd('KeyX');
      g.canvas.focus();
    };
    $('hSound').onclick = () => {
      this.toggleSound();
      g.canvas.focus();
    };
    $('hHelp').onclick = () => {
      g.pause();
      $('dlgPause').close();
      $('dlgKeys').showModal();
    };
    for (const b of document.querySelectorAll('#hud [data-cmd]'))
      b.onclick = () => {
        g.cmd(b.dataset.cmd);
        g.canvas.focus();
      };
    for (const s of document.querySelectorAll('.apsel'))
      for (const b of s.querySelectorAll('button')) {
        let t = null;
        const go = () => g.adjust(s.dataset.k, +b.dataset.d);
        const stop = () => {
          clearInterval(t);
          clearTimeout(t);
          t = null;
        };
        b.setAttribute('aria-label', `${s.dataset.k} ${b.dataset.d > 0 ? 'tăng' : 'giảm'}`);
        b.onpointerdown = () => {
          go();
          t = setTimeout(() => {
            t = setInterval(go, 90);
          }, 380);
        };
        b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
        b.onclick = (e) => {
          if (e.detail === 0) go();
          g.canvas.focus();
        };
      }
    let lastPick = 0;
    addEventListener('pointermove', (e) => {
      if (g.state !== 'fly' || g.view !== 'cockpit' || e.target !== g.canvas || e.buttons) {
        if (!this.tipHidden) {
          $('tip').hidden = true;
          this.tipHidden = true;
          g.canvas.style.cursor = '';
        }
        return;
      }
      const now = performance.now();
      if (now - lastPick < 32) return;
      lastPick = now;
      const h = g.pick(e);
      $('tip').hidden = this.tipHidden = !h;
      g.canvas.style.cursor = h ? 'pointer' : '';
      if (h) {
        $('tip').textContent = h.name;
        $('tip').style.left = Math.min(e.clientX, innerWidth - 300) + 'px';
        $('tip').style.top = Math.min(e.clientY, innerHeight - 60) + 'px';
      }
    });
  }
  toggleSound() {
    const a = this.g.audio;
    a.setMuted(!a.muted);
    $('hSound').setAttribute('aria-pressed', String(!a.muted));
    $('hSound').textContent = a.muted ? 'Đã tắt tiếng' : 'Âm thanh';
  }
  toggleHud() {
    const s = ['auto', 'full', 'off'],
      i = (s.indexOf(this.el.dataset.hud || 'auto') + 1) % 3;
    this.el.dataset.hud = s[i];
    this.note(['Bảng thông số: tự động theo góc nhìn', 'Bảng thông số: luôn hiện', 'Bảng thông số: đã ẩn'][i]);
  }
  setView(v) {
    this.el.dataset.view = v;
    $('camName').textContent = CAMERAS[v];
    $('tip').hidden = true;
  }
  note(t) {
    this.caption(t, 3.2);
  }
  caption(t, s = 4) {
    $('caption').textContent = t;
    $('caption').classList.add('on');
    this.capT = s;
  }
  coach(c) {
    const k = c ? c.n + c.t : '';
    if (this.cache.get('coach') === k) return;
    this.cache.set('coach', k);
    $('coach').classList.toggle('off', !c);
    if (c) {
      $('coachStep').textContent = c.n;
      $('coachText').innerHTML = this.isTouch
        ? c.t
            .replace(/<kbd>(.*?)<\/kbd>/g, (m, q) => (TOUCH_NAMES[q] ? `<kbd${/^[A-Z]$/.test(q) && !'WSADRC'.includes(q) && this.g.flow ? ` data-c="Key${q}"` : ''}>${q === 'I' && this.g.ap.mode.rnp ? 'RNP' : TOUCH_NAMES[q]}</kbd>` : m))
            .replace(/(<kbd>[^<]*<\/kbd>) \1/g, '$1')
            .replace('phím mũi tên', 'cần lái bên trái')
        : c.t;
    }
  }
  alerts(m) {
    const k = [...m.values()].map((a) => a.txt).join('|');
    if (this.cache.get('al') === k) return;
    this.cache.set('al', k);
    $('alerts').replaceChildren(
      ...[...m.values()].slice(0, 3).map((a) => {
        const s = document.createElement('span');
        s.className = a.cls;
        s.textContent = a.txt;
        return s;
      }),
    );
  }

  update(dt) {
    if (this.capT > 0) {
      this.capT -= dt;
      if (this.capT <= 0) $('caption').classList.remove('on');
    }
    this.map.update(dt);
    this.flight.update(dt);
    this.set('hWarp', 'Tua x' + this.g.warp.rate);
    this.cls('hWarp', 'on', this.g.warp.rate > 1);
    this.tAcc += dt;
    if (this.tAcc < 0.07) return;
    this.tAcc = 0;
    const { ac, ap, lights } = this.g,
      d = ac.d,
      v = d.ias < 1 ? 0 : d.ias;
    this.set('vSpd', String(Math.round(v)));
    this.set('vAlt', String(Math.round(d.alt / 10) * 10));
    this.set('vHdg', pad(d.hdg % 360 < 359.5 ? d.hdg : 0, 3));
    const fpm = Math.round(d.vs / FPM / 50) * 50;
    this.set('vVs', (fpm > 0 ? '+' : '') + (fpm || 0));
    const ra = Math.max(0, d.raFt);
    this.set('vRa', ra > 2500 ? '—' : String(Math.round(ra)));
    this.cls('cellRa', 'warn', ra < 200 && !ac.onGround);
    const spd = $('vSpd').parentElement;
    spd.classList.toggle('bad', !ac.onGround && (d.ias < d.vls - 4 || d.ias > d.vmax + 4));
    spd.classList.toggle('warn', !ac.onGround && d.ias < d.vls + 1 && d.ias >= d.vls - 4);
    const i = ap.ils;
    this.set('ilsName', ap.runway?.name || '');
    const L = $('ilsLoc'),
      G = $('ilsGs');
    L.style.left = 50 - clamp((i?.locDots ?? 0) / 2.5, -1, 1) * 48 + '%';
    G.style.top = 50 + clamp((i?.gsDots ?? 0) / 2.5, -1, 1) * 48 + '%';
    L.classList.toggle('off', !i?.valid);
    G.classList.toggle('off', !i?.gsValid);
    if (this.isTouch) {
      const onStand = this.g.mission === 'taxi' && ac.onGround && (this.g.push || this.g.pushed < 30); // chuyến đầy đủ gọi xe đẩy ở bảng công tắc
      $('tPush').hidden = !onStand;
      $('tToga').hidden = !(ap.toga || ap.canGoAround(ac));
    }
    const rev = ac.engines[0].reverse > 0.3,
      n1 = ac.engines[0].n1;
    $('thrFill').style.height = clamp((n1 - 18) / 74, 0, 1) * 100 + '%';
    $('thrMark').style.bottom = ac.lever * 100 + '%';
    document.querySelector('.thr-bar').classList.toggle('rev', rev);
    this.set(
      'thrTxt',
      rev ? 'REV' : ac.alphaFloor || ac.lever > 0.93 ? 'TOGA' : ac.lever < 0.03 ? 'IDLE' : Math.round(ac.lever * 100) + '%',
    );
    if (this.isTouch) {
      const t = $('tThr');
      t.firstElementChild.style.bottom = ac.lever * 100 + '%';
      t.setAttribute('aria-valuenow', String(Math.round(ac.lever * 100)));
    }
    const st = (id, t, c) => {
      this.set(id, t);
      if (this.cache.get(id + 'c') !== c) {
        this.cache.set(id + 'c', c);
        $(id).className = c;
      }
    };
    st(
      'sGear',
      ac.gearPos > 0.99 ? 'Xuống' : ac.gearPos < 0.01 ? 'Đã thu' : 'Đang chạy',
      ac.gearPos > 0.99 ? 'on' : ac.gearPos < 0.01 ? '' : 'mid',
    );
    const ct = ac.confTarget(ac.flapLever, d.ias),
      mv = Math.abs(ac.surf.flap - ct.flap) > 0.4 || Math.abs(ac.surf.slat - ct.slat) > 0.4;
    st('sFlap', ac.confName, mv ? 'mid' : ac.flapLever ? 'on' : '');
    st(
      'sSpoil',
      ac.groundSpoilers
        ? 'Bung hết'
        : ac.spoilerArmed
          ? 'Chờ sẵn'
          : ac.spoilerLever
            ? ac.spoilerLever < 1
              ? 'Nửa'
              : 'Hết cỡ'
            : 'Thu',
      ac.spoilerLever || ac.groundSpoilers ? 'mid' : ac.spoilerArmed ? 'on' : '',
    );
    st('sPark', ac.parkBrake ? 'Đang kéo' : 'Nhả', ac.parkBrake ? 'mid' : '');
    st('sAbrk', ['Tắt', 'LO', 'MED', 'MAX'][ac.autobrake], ac.autobrake ? 'on' : '');
    st('sLight', lights.land ? 'Bật' : 'Tắt', lights.land ? 'on' : '');
    this.cls('apAp', 'on', ap.engaged);
    this.cls('apAthr', 'on', ap.athr);
    this.cls('apIls', 'on', ap.mode.lat === 'LOC');
    this.cls('apIls', 'arm', ap.mode.armLoc);
    const { rnp } = ap.mode;
    this.set('apIls', rnp ? 'RNP' : 'ILS');
    this.set('ilsKind', rnp ? 'RNP' : 'ILS');
    this.set('apRnp', rnp ? 'Dùng ILS' : 'Dùng RNP');
    this.cls('apHold', 'on', !!ap.hold);
    this.cls('apToga', 'on', ap.toga);
    this.fma();
    this.set('selSpd', String(Math.round(ap.sel.spd)));
    this.set('selHdg', ap.mode.lat === 'NAV' ? 'NAV' : pad(ap.sel.hdg, 3));
    this.set('selAlt', String(Math.round(ap.sel.alt)));
    this.set('selVs', ap.mode.vert === 'VS' ? (ap.sel.vs > 0 ? '+' : '') + ap.sel.vs : ap.mode.vert === 'GS' ? 'G/S' : '—');
  }

  /** Dòng mode nhỏ trong khung autopilot, cùng nguồn với FMA trên PFD. */
  fma() {
    const { ac, ap } = this.g,
      f = fma(ac, ap),
      box = this.watch.update(f, performance.now() / 1000),
      put = (id, t, c, cls = '') => {
        this.set(id, t);
        const k = `${c} ${cls}`.trim();
        if ($(id).className !== k) $(id).className = k;
      };
    put('fmaThr', f.thr.t, f.thr.c, box.thr ? 'new' : '');
    put('fmaVert', f.both || f.vert.t, 'g', `${box.both || box.vert ? 'new' : ''} ${f.both ? 'wide' : ''}`);
    put('fmaLat', f.lat.t, 'g', box.lat ? 'new' : '');
    $('fmaLat').hidden = !!f.both;
    this.set('fmaNote', f.note ? `${f.note}: mở phanh gió (K)` : '');
  }

  // ---------- Hộp thoại ----------
  buildDialogs() {
    const g = this.g;
    $('pResume').onclick = () => g.resume();
    $('pRestart').onclick = () => g.startFlight();
    $('pMenu').onclick = () => g.toMenu();
    $('pKeys').onclick = () => {
      $('dlgPause').close('keys');
      $('dlgKeys').showModal();
    };
    const back = () => {
      if (g.state === 'pause') $('dlgPause').showModal();
    };
    $('kClose').onclick = () => {
      $('dlgKeys').close();
      back();
    };
    $('dlgKeys').addEventListener('cancel', (e) => {
      e.preventDefault();
      $('dlgKeys').close();
      back();
    });
    $('dlgPause').addEventListener('cancel', (e) => {
      e.preventDefault();
      g.resume();
    });
    $('dlgResult').addEventListener('cancel', (e) => e.preventDefault());
    $('rReplay').onclick = () => g.replay.open();
    $('rPhoto').onclick = () => this.share(g.replay.autoPhoto());
    $('rAgain').onclick = () => g.startFlight();
    $('rMenu').onclick = () => g.toMenu();
    $('rContinue').onclick = () => {
      $('dlgResult').close();
      g.resume();
    };
    const box = $('keysBody');
    for (const [h, l] of KEYS) {
      const t = document.createElement('h3');
      t.textContent = h;
      box.append(t);
      for (const [k, d] of l) {
        const r = document.createElement('div'),
          a = document.createElement('kbd'),
          s = document.createElement('span'),
          w = document.createElement('span');
        a.textContent = k;
        w.append(a);
        s.textContent = d;
        r.append(w, s);
        box.append(r);
      }
    }
    const p = document.createElement('h3');
    p.textContent =
      'Có thể dùng tay cầm: cần trái lái, RT / LT tăng giảm ga, LB / RB bàn đạp, A càng, B phanh, X góc nhìn, Y đảo chiều.';
    box.append(p);
  }
  openPause() {
    for (const f of this.segs) f();
    $('dlgPause').showModal();
  }
  result(r) {
    const g = $('rGrade');
    g.className = 'grade' + (r.score < 35 ? ' bad' : '');
    g.textContent = r.score;
    const s = document.createElement('small');
    s.textContent = ' /100' + (r.record ? '  kỷ lục mới' : '');
    g.append(s);
    $('rTitle').textContent = r.title;
    const flt = r.callsign ? `${r.callsign}${r.reg ? ` (${r.reg})` : ''} · ` : '';
    $('rText').textContent = `${r.text} ${flt}${r.wet ? r.where : `Đường băng ${r.rw}`}.`;
    $('rTable').replaceChildren(
      ...r.items.map((i) => {
        const tr = document.createElement('tr'),
          a = document.createElement('td'),
          b = document.createElement('td');
        a.textContent = i.label;
        b.textContent = i.val;
        b.className = i.cls;
        tr.append(a, b);
        return tr;
      }),
    );
    $('rContinue').hidden = false;
    $('rContinue').textContent = r.wet ? 'Ở lại trên nước' : 'Bay tiếp';
    $('rReplay').textContent = 'Xem lại hạ cánh';
    $('rPhoto').hidden = false;
    this.openResult();
  }
  crash(reason) {
    const g = $('rGrade');
    g.className = 'grade bad';
    g.textContent = 'Tai nạn';
    $('rTitle').textContent = reason;
    $('rText').textContent = 'Trong mô phỏng thì lúc nào cũng có lần bay sau.';
    $('rTable').replaceChildren();
    $('rContinue').hidden = true;
    $('rReplay').textContent = this.g.rec.clip()?.crash ? 'Xem lại 20 giây cuối' : 'Xem lại hạ cánh';
    $('rPhoto').hidden = true;
    this.openResult();
  }
  openResult() {
    $('rReview').hidden = !this.g.replay.available;
    $('dlgResult').showModal();
    $('dlgResult').scrollTop = 0;
  }

  // ---------- Xem lại ----------
  buildReplay() {
    const g = this.g,
      r = () => g.replay,
      back = () => g.canvas.focus();
    this.replaySegs = [];
    this.seg(
      'rpCam',
      REPLAY_CAMS,
      () => r().cam,
      (v) => {
        r().setCam(v);
        back();
      },
      this.replaySegs,
    );
    this.seg(
      'rpRate',
      REPLAY_RATES,
      () => r().rate,
      (v) => {
        r().rate = v;
        back();
      },
      this.replaySegs,
    );
    $('rpPlay').onclick = () => {
      r().setPlaying(!r().playing);
      this.syncReplay();
      back();
    };
    const sk = $('rpSeek');
    let resume = false;
    sk.addEventListener('pointerdown', () => {
      resume = r().playing;
      if (resume) r().setPlaying(false);
    });
    sk.addEventListener('input', () => {
      const { t0, t1 } = r().clip;
      r().seek(t0 + (sk.value / 1000) * (t1 - t0));
    });
    sk.addEventListener('change', () => {
      if (resume) r().setPlaying(true);
      resume = false;
      this.syncReplay();
      back();
    });
    $('rpShot').onclick = () => {
      r().setPlaying(false);
      this.syncReplay();
      this.share(g.grab());
    };
    $('rpExit').onclick = () => r().close();
    $('shClose').onclick = () => $('dlgShare').close();
    $('dlgShare').addEventListener('close', () => {
      URL.revokeObjectURL(this.shareUrl);
      $('shImg').removeAttribute('src');
      if (g.state === 'replay') back();
    });
    $('shSave').onclick = () => {
      const a = document.createElement('a');
      a.href = this.shareUrl;
      a.download = this.shareFile.name;
      a.click();
    };
    $('shShare').onclick = () =>
      navigator.share({ files: [this.shareFile], title: 'Tân Sơn Nhất Flight Simulator' }).catch(() => {});
  }
  openReplay(r) {
    this.state('replay');
    const { t0, t1, mark, crash } = r.clip;
    $('rpMark').style.left = `calc(7px + ${(mark - t0) / (t1 - t0)} * (100% - 14px))`; // núm kéo rộng 14px
    $('rpMark').title = crash ? 'Va chạm' : 'Chạm đất';
    $('rpShot').hidden = !this.g.result; // chưa có điểm thì không có gì để khoe
    this.syncReplay();
  }
  closeReplay() {
    this.el.dataset.state = 'result';
    $('replay').hidden = true;
    $('hud').hidden = false;
    if (this.g.flow && !this.g.result?.wet && !this.g.ac.crashed) this.flight.openReport();
    else this.openResult();
  }
  syncReplay() {
    if (this.g.state !== 'replay') return;
    for (const f of this.replaySegs) f();
    const r = this.g.replay,
      t = r.playing ? 'Dừng hình' : r.t >= r.clip.t1 - 0.05 ? 'Phát lại từ đầu' : 'Phát tiếp';
    this.set('rpPlay', t);
  }
  updateReplay(r) {
    const { t0, t1, crash } = r.clip,
      d = this.g.ac.d,
      rel = r.rel,
      what = crash ? 'va chạm' : this.g.result?.wet ? 'chạm nước' : 'chạm đất',
      sec = Math.abs(rel).toFixed(1).replace('.', ',');
    if (document.activeElement !== $('rpSeek')) $('rpSeek').value = ((r.t - t0) / (t1 - t0)) * 1000;
    this.set(
      'rpRel',
      Math.abs(rel) < 0.12
        ? crash
          ? 'Va chạm'
          : this.g.result?.wet
            ? 'Chạm nước'
            : 'Chạm đất'
        : rel < 0
          ? `${sec} giây trước khi ${what}`
          : `${sec} giây sau khi ${what}`,
    );
    this.set('rpSpd', String(Math.round(d.ias)));
    this.set('rpRa', String(Math.max(0, Math.round(d.raFt))));
    this.set('rpVs', String(Math.round(d.vs / FPM / 10) * 10 || 0));
    this.cls('rpSlow', 'on', r.playing && r.speed < 0.9);
    if (this.wasPlaying !== r.playing) {
      this.wasPlaying = r.playing;
      this.syncReplay();
    }
  }
  /** Ghép chữ vào khung hình vừa chụp và mở hộp xem trước. */
  share(shot) {
    if (!shot) return;
    const info = this.g.cardInfo();
    this.shareFile = cardFile(landingCard(shot, info), `ha-canh-tan-son-nhat-${info.score}.jpg`);
    this.shareUrl = URL.createObjectURL(this.shareFile);
    $('shImg').src = this.shareUrl;
    $('shShare').hidden = !navigator.canShare?.({ files: [this.shareFile] });
    $('dlgShare').showModal();
  }

  // ---------- Cảm ứng ----------
  buildTouch() {
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    if (!this.isTouch) return;
    this.el.dataset.touch = '1';
    const g = this.g,
      st = $('tStick'),
      kn = st.firstElementChild;
    let id = null;
    const mv = (e) => {
      if (e.pointerId !== id) return;
      const r = st.getBoundingClientRect(),
        R = r.width / 2;
      let x = (e.clientX - r.left - R) / R,
        y = (e.clientY - r.top - R) / R;
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      kn.style.transform = `translate(${x * R * 0.7}px,${y * R * 0.7}px)`;
      const c = (v) => Math.sign(v) * Math.pow(Math.max(0, Math.abs(v) - 0.08) / 0.92, 1.5) * 0.9;
      Object.assign(g.input.touch, { active: true, roll: c(x), pitch: c(y) });
    };
    st.onpointerdown = (e) => {
      id = e.pointerId;
      st.setPointerCapture(id);
      mv(e);
    };
    st.onpointermove = mv;
    st.onpointerup = st.onpointercancel = () => {
      id = null;
      kn.style.transform = '';
      Object.assign(g.input.touch, { active: false, roll: 0, pitch: 0 });
    };
    const th = $('tThr'),
      tv = (e) => {
        const r = th.getBoundingClientRect();
        this.touchThr = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
        if (g.ap && !(g.ap.toga && this.touchThr > 0.9)) g.ap.athr = g.ap.toga = false;
      };
    let tid = null;
    th.onpointerdown = (e) => {
      tid = e.pointerId;
      th.setPointerCapture(tid);
      tv(e);
    };
    th.onpointermove = (e) => {
      if (e.pointerId === tid) tv(e);
    };
    th.onpointerup = th.onpointercancel = () => {
      tid = null;
      this.touchThr = null;
    };
    const hold = (b, f) => {
      $(b).onpointerdown = (e) => {
        e.preventDefault();
        f(1);
      };
      $(b).onpointerup = $(b).onpointerleave = $(b).onpointercancel = () => f(0);
    };
    $('tPush').onclick = () => g.cmd('KeyU');
    hold('tBrake', (v) => {
      g.input.touch.brake = v;
    });
    hold('tRev', (v) => {
      g.input.touch.rev = v;
    });
    hold('tYawL', (v) => {
      g.input.touch.yaw = -v * 0.7;
    });
    hold('tYawR', (v) => {
      g.input.touch.yaw = v * 0.7;
    });
  }
}
