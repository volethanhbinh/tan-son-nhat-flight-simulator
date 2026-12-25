import { runwayAt } from './airports.js';
import { wrapPi, clamp, DEG } from '../sim/units.js';

// Mạng đường lăn của một sân bay, dựng từ public/data/<ICAO>/airport.json.
// Tính toán thuần, mọi toạ độ theo hệ riêng của sân bay (như dữ liệu cảnh).

const SNAP = 12, // đầu đường lăn hở dưới chừng này mét thì coi là nối nhau
  SAME = 1.5,
  HOLD = 90, // điểm chờ cách tim băng khi OSM không ghi (mô phỏng)
  OFF_RW = 60, // qua khỏi tim băng chừng này là đã rời đường băng
  TAXI_HALF = 15.5, // nửa bề rộng mặt cứng của đường lăn, như mặt nạ vật lý
  CG_BACK = 12; // trọng tâm nằm sau vạch dừng của bến
const H = Math.hypot;

const project = (x, z, a, b) => {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    L = dx * dx + dz * dz || 1e-9,
    u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / L, 0, 1),
    q = [a[0] + dx * u, a[1] + dz * u];
  return { u, q, d: H(q[0] - x, q[1] - z) };
};
const brg = (a, b) => Math.atan2(b[0] - a[0], -(b[1] - a[1]));
const inside = (p, x, z) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};

/** Bo tròn các góc gãy để máy bay lăn theo được. */
export function smooth(pts, R = 26) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]],
      t = wrapPi(brg(b, c) - brg(a, b)),
      l1 = H(b[0] - a[0], b[1] - a[1]),
      l2 = H(c[0] - b[0], c[1] - b[1]),
      k = Math.min(R * Math.tan(Math.min(Math.abs(t), 2.6) / 2), l1 * 0.48, l2 * 0.48);
    if (Math.abs(t) < 8 * DEG || k < 0.5) {
      out.push(b);
      continue;
    }
    const p = [b[0] + ((a[0] - b[0]) / l1) * k, b[1] + ((a[1] - b[1]) / l1) * k, b[2]],
      q = [b[0] + ((c[0] - b[0]) / l2) * k, b[1] + ((c[1] - b[1]) / l2) * k, c[2] ?? b[2]],
      n = Math.max(2, Math.ceil(Math.abs(t) / (10 * DEG)));
    for (let j = 0; j <= n; j++) {
      const u = j / n,
        v = 1 - u;
      out.push([v * v * p[0] + 2 * u * v * b[0] + u * u * q[0], v * v * p[1] + 2 * u * v * b[1] + u * u * q[1], u < 0.5 ? p[2] : q[2]]);
    }
  }
  out.push(pts.at(-1));
  return out;
}

/** Chia đều rồi lấy trung bình trượt: xoá các khúc gãy dày mà bo góc từng điểm không xử lý được. */
export function relax(pts, step = 5, span = 3) {
  const r = new TaxiRoute(pts),
    n = Math.max(2, Math.ceil(r.length / step)),
    P = Array.from({ length: n + 1 }, (_, i) => {
      const s = (r.length * i) / n;
      return [...r.at(s), r.refAt(s)];
    });
  return P.map((p, i) => {
    const w = Math.min(span, i, n - i);
    let x = 0,
      z = 0;
    for (let k = -w; k <= w; k++) {
      x += P[i + k][0];
      z += P[i + k][1];
    }
    return [x / (2 * w + 1), z / (2 * w + 1), p[2]];
  });
}

/** Một đường lăn đã tính: pts là [x, z, tên đường lăn của đoạn tới điểm đó]. */
export class TaxiRoute {
  constructor(pts) {
    this.pts = pts.filter((p, i) => !i || H(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.05);
    this.cum = [0];
    for (let i = 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1],
        b = this.pts[i];
      this.cum.push(this.cum[i - 1] + H(b[0] - a[0], b[1] - a[1]));
    }
    this.holds = []; // { s, sIn, sOut, rw, final }: phải dừng ở s nếu chưa được phép vào băng rw
  }
  get length() {
    return this.cum.at(-1);
  }
  seg(s) {
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    return i;
  }
  at(s) {
    const i = this.seg(s),
      a = this.pts[i - 1],
      b = this.pts[i],
      u = clamp((s - this.cum[i - 1]) / (this.cum[i] - this.cum[i - 1] || 1), 0, 1);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  }
  heading(s) {
    const i = this.seg(s);
    return brg(this.pts[i - 1], this.pts[i]);
  }
  /** Vị trí trên đường gần (x, z) nhất. hint: s lần trước, để không nhảy sang nhánh khác khi đường tự cắt. */
  locate(x, z, hint = null) {
    let best = { d: Infinity, s: 0, side: 0 };
    for (let i = 1; i < this.pts.length; i++) {
      if (hint !== null && (this.cum[i] < hint - 60 || this.cum[i - 1] > hint + 200)) continue;
      const a = this.pts[i - 1],
        b = this.pts[i],
        p = project(x, z, a, b);
      if (p.d < best.d) {
        const side = Math.sign((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]));
        best = { d: p.d, s: this.cum[i - 1] + p.u * (this.cum[i] - this.cum[i - 1]), side };
      }
    }
    return best;
  }
  /** Khúc rẽ kế tiếp sau s: { s, turn (rad, dương là phải), ref }, hoặc null. */
  nextTurn(s, far = 900) {
    for (let q = s + 5; q < Math.min(this.length, s + far); q += 10) {
      const t = wrapPi(this.heading(Math.min(this.length, q + 55)) - this.heading(q));
      if (Math.abs(t) > 28 * DEG) return { s: q, turn: wrapPi(this.heading(Math.min(this.length, q + 80)) - this.heading(q)), ref: this.refAt(q + 80) };
    }
    return null;
  }
  refAt(s) {
    return this.pts[this.seg(Math.min(s, this.length))][2] || '';
  }
  /** Tên các đường lăn theo thứ tự đi, bỏ đoạn quá ngắn. */
  names(from = 0) {
    const run = [];
    for (let i = 1; i < this.pts.length; i++) {
      if (this.cum[i] < from) continue;
      const n = this.pts[i][2] || '',
        l = this.cum[i] - this.cum[i - 1];
      if (!n) continue;
      if (run.at(-1)?.n === n) run.at(-1).l += l;
      else run.push({ n, l });
    }
    const out = [];
    for (const r of run) if (r.l > 45 && out.at(-1) !== r.n) out.push(r.n);
    return out;
  }
}

export class TaxiNet {
  /** data: airport.json. airport: Airport đặt trong hệ riêng của nó (World.local). */
  constructor(data, airport) {
    this.data = data;
    this.airport = airport;
    this.N = [];
    this.leads = [];
    this.E = []; // E[i]: Map(j -> { d, ref, rw })
    const segs = [];
    for (const t of data.taxi)
      for (let i = 1; i < t.pts.length; i++) segs.push({ a: t.pts[i - 1], b: t.pts[i], ref: t.ref, rw: null, cut: [] });
    for (const r of airport.runways) segs.push({ a: [r.a.x, r.a.z], b: [r.b.x, r.b.z], ref: '', rw: r, cut: [] });
    this.segs = segs;
    // đầu đường lăn chạm (hoặc suýt chạm) vào giữa một đoạn khác
    for (const t of data.taxi)
      for (const p of [t.pts[0], t.pts.at(-1)])
        for (const s of segs) {
          const { u, q, d } = project(p[0], p[1], s.a, s.b);
          if (d < SNAP && u > 0 && u < 1) s.cut.push({ u, q: d < SAME ? p : q, p });
          else if (d < SNAP && d >= SAME) s.cut.push({ u, q: u ? s.b : s.a, p });
        }
    // hai đoạn cắt chéo nhau
    for (let i = 0; i < segs.length; i++)
      for (let j = i + 1; j < segs.length; j++) {
        const A = segs[i],
          B = segs[j],
          rx = A.b[0] - A.a[0],
          rz = A.b[1] - A.a[1],
          sx = B.b[0] - B.a[0],
          sz = B.b[1] - B.a[1],
          k = rx * sz - rz * sx;
        if (Math.abs(k) < 1e-6) continue;
        const wx = B.a[0] - A.a[0],
          wz = B.a[1] - A.a[1],
          u = (wx * sz - wz * sx) / k,
          v = (wx * rz - wz * rx) / k;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const q = [A.a[0] + rx * u, A.a[1] + rz * u];
        A.cut.push({ u, q, p: q });
        B.cut.push({ u: v, q, p: q });
      }
    for (const s of segs) {
      let c = s.a;
      for (const { q, p } of s.cut.sort((m, n) => m.u - n.u)) {
        this.link(c, q, s.ref, s.rw);
        if (q !== p) this.link(q, p, s.ref, null);
        c = q;
      }
      this.link(c, s.b, s.ref, s.rw);
    }
  }
  node(x, z) {
    let k = this.N.findIndex((n) => H(n[0] - x, n[1] - z) < SAME);
    if (k < 0) {
      k = this.N.length;
      this.N.push([x, z]);
      this.E.push(new Map());
    }
    return k;
  }
  link(a, b, ref, rw = null) {
    const i = this.node(...a),
      j = this.node(...b);
    if (i === j) return;
    const e = { d: H(this.N[i][0] - this.N[j][0], this.N[i][1] - this.N[j][1]), ref, rw };
    for (const [p, q] of [
      [i, j],
      [j, i],
    ])
      if (!this.E[p].has(q)) this.E[p].set(q, e);
  }
  /** Mặt cứng theo cùng quy tắc với mặt nạ vật lý trong cảnh. */
  paved(x, z, margin = 0) {
    if (runwayAt(this.airport.runways, x, z, 3 + margin)) return true;
    if (this.data.aprons.some((p) => inside(p, x, z))) return true;
    return this.segs.some((s) => !s.rw && project(x, z, s.a, s.b).d < TAXI_HALF + margin) || this.onLead(x, z, margin);
  }
  /**
   * Vạch vào các bến đang dùng. Dữ liệu OSM có dải hở giữa sân đỗ và đường lăn (trước nhà ga T2 Tân Sơn Nhất rộng 36 m),
   * trong khi máy bay thật vẫn đi qua đó, nên coi là mặt cứng.
   */
  onLead(x, z, margin = 0) {
    return this.leads.some((l) => project(x, z, l.a, l.b).d < TAXI_HALF + margin);
  }
  stopPoint(stand) {
    return { x: stand.x - Math.sin(stand.hdg) * CG_BACK, z: stand.z + Math.cos(stand.hdg) * CG_BACK, hdg: stand.hdg };
  }
  /** Chỗ vạch vào bến gặp đường lăn: lùi thẳng theo trục bến cho tới khi chạm một đoạn. */
  leadIn(stand) {
    if (stand.lead) return stand.lead;
    const bx = -Math.sin(stand.hdg),
      bz = Math.cos(stand.hdg),
      from = [stand.x + bx * 20, stand.z + bz * 20],
      far = [stand.x + bx * 280, stand.z + bz * 280];
    let best = null;
    for (const s of this.segs) {
      if (s.rw) continue;
      const rx = far[0] - from[0],
        rz = far[1] - from[1],
        sx = s.b[0] - s.a[0],
        sz = s.b[1] - s.a[1],
        k = rx * sz - rz * sx;
      if (Math.abs(k) < 1e-6) continue;
      const wx = s.a[0] - from[0],
        wz = s.a[1] - from[1],
        u = (wx * sz - wz * sx) / k,
        v = (wx * rz - wz * rx) / k;
      if (u < 0 || u > 1 || v < -0.001 || v > 1.001 || (best && best.u < u)) continue;
      best = { u, s, q: [from[0] + rx * u, from[1] + rz * u] };
    }
    if (!best) {
      let d = Infinity;
      for (const s of this.segs) {
        if (s.rw) continue;
        const p = project(stand.x, stand.z, s.a, s.b);
        if (p.d < d) {
          d = p.d;
          best = { s, q: p.q };
        }
      }
    }
    // chèn điểm nối vào mạng: nối tới hai nút gần nhất nằm trên cùng đoạn
    const { s, q } = best,
      dir = brg(s.a, s.b),
      on = [];
    this.N.forEach((n, i) => {
      const p = project(n[0], n[1], s.a, s.b);
      if (p.d < 0.6) on.push([(n[0] - q[0]) * Math.sin(dir) - (n[1] - q[1]) * Math.cos(dir), i]);
    });
    const k = this.node(...q),
      fwd = on.filter((o) => o[0] > 0 && o[1] !== k).sort((a, b) => a[0] - b[0])[0],
      back = on.filter((o) => o[0] < 0 && o[1] !== k).sort((a, b) => b[0] - a[0])[0];
    for (const o of [fwd, back]) if (o) this.link(this.N[k], this.N[o[1]], s.ref);
    this.leads.push({ a: [stand.x, stand.z], b: this.N[k] });
    stand.lead = { node: k, q: this.N[k], dir };
    return stand.lead;
  }

  /**
   * Tìm đường. starts: [{ from, to, cost }] các cạnh có hướng để xuất phát. done(i, j, bend) -> chi phí thêm nếu dừng được
   * khi đi theo cạnh i -> j, hoặc null. Trả về danh sách nút, hoặc null.
   */
  search(starts, done) {
    const n = this.N.length,
      cost = new Map(),
      prev = new Map(),
      open = new Map(),
      closed = new Set();
    let best = null;
    for (const s of starts) {
      const k = s.from * n + s.to;
      if (!(cost.get(k) <= s.cost)) {
        cost.set(k, s.cost);
        open.set(k, s.cost);
      }
    }
    while (open.size) {
      let k = -1,
        c = Infinity;
      for (const [q, v] of open)
        if (v < c) {
          c = v;
          k = q;
        }
      if (best && c >= best.c) break;
      open.delete(k);
      closed.add(k);
      const i = Math.floor(k / n),
        j = k % n,
        extra = done(i, j, (dir) => this.bend(k, prev, dir));
      if (extra !== null && (!best || c + extra < best.c)) best = { c: c + extra, k };
      const h = brg(this.N[i], this.N[j]);
      for (const [m, e] of this.E[j]) {
        if (m === i) continue;
        const q = j * n + m;
        if (closed.has(q)) continue;
        const t = Math.abs(wrapPi(brg(this.N[j], this.N[m]) - h)) / DEG;
        if (t > 125 || this.bend(k, prev, brg(this.N[j], this.N[m])) > 135) continue; // quay gập lại: máy bay không làm được
        const v = c + e.d * (e.rw ? 4 : 1) + (t > 12 ? t * 0.6 : 0) + (t > 75 ? (t - 75) * 6 : 0);
        if (v < (cost.get(q) ?? Infinity)) {
          cost.set(q, v);
          prev.set(q, k);
          open.set(q, v);
        }
      }
    }
    if (!best) return null;
    const path = [best.k % n];
    for (let k = best.k; k !== undefined; k = prev.get(k)) path.unshift(Math.floor(k / n));
    return { path, cost: best.c };
  }
  /** Góc cua lớn nhất (độ) giữa hướng sắp đi và các đoạn đã đi trong 45 m gần nhất. */
  bend(k, prev, out) {
    const n = this.N.length;
    let len = 0,
      most = 0;
    for (let q = k; q !== undefined && len < 45; q = prev.get(q)) {
      const a = this.N[Math.floor(q / n)],
        b = this.N[q % n];
      most = Math.max(most, Math.abs(wrapPi(out - brg(a, b))) / DEG);
      len += H(b[0] - a[0], b[1] - a[1]);
    }
    return most;
  }
  /** Các cạnh nằm phía trước máy bay để nhập vào mạng. ahead: phải đi thêm chừng này mét mới rẽ được. */
  startsFrom(x, z, hdg, ahead = 0, wide = 45) {
    const px = x + Math.sin(hdg) * ahead,
      pz = z - Math.cos(hdg) * ahead,
      out = [];
    this.E.forEach((m, i) => {
      for (const [j, e] of m) {
        const a = this.N[i],
          b = this.N[j],
          p = project(px, pz, a, b);
        if (p.d > 90) continue;
        const off = Math.abs(wrapPi(brg(a, b) - hdg)) / DEG;
        if (off > wide) continue;
        out.push({ from: i, to: j, cost: p.d * 12 + off * 2 + (1 - p.u) * e.d * (e.rw ? 4 : 1) });
      }
    });
    return out.length || wide > 90 ? out : this.startsFrom(x, z, hdg, ahead, 110); // đứng chéo đường thì chấp nhận quẹo gắt
  }
  build(path, head, tail) {
    const pts = head.map((p) => [...p]);
    path.forEach((k, i) => pts.push([...this.N[k], i ? this.E[path[i - 1]].get(k).ref : '']));
    pts.push(...tail);
    return pts;
  }
  finish(pts, finalRw = null) {
    const r = new TaxiRoute(relax(smooth(pts)));
    this.markHolds(r, finalRw);
    return r;
  }
  /** Đường từ vị trí hiện tại ra đầu băng end và xếp thẳng hàng. */
  toRunway(x, z, hdg, end) {
    const { start: o, dir } = end,
      rel = (p) => {
        const dx = p[0] - o.x,
          dz = p[1] - o.z;
        return { al: dx * dir.x + dz * dir.z, cr: dx * end.right.x + dz * end.right.z };
      },
      f = this.search(this.startsFrom(x, z, hdg), (i, j, bend) => {
        const { al, cr } = rel(this.N[j]);
        if (Math.abs(cr) > 13 || al < -40 || al > 700 || this.E[i].get(j).rw?.names.includes(end.name)) return null;
        const t = Math.abs(wrapPi(brg(this.N[i], this.N[j]) - end.course)) / DEG;
        return t > 125 ? null : Math.max(0, al) * 2.5 + t * 0.6 + Math.max(0, bend(end.course) - 95) * 12; // tránh nhánh chéo ngược chiều
      });
    if (!f) return null;
    const al = Math.max(0, rel(this.N[f.path.at(-1)]).al),
      tail = [40, 115].map((q) => [o.x + dir.x * (al + q), o.z + dir.z * (al + q), '']),
      r = this.finish(this.build(this.trim(f.path, x, z), [[x, z, '']], tail), end.name);
    r.cost = f.cost;
    r.end = end;
    return r;
  }
  /** Đường từ vị trí hiện tại về bến. */
  toStand(x, z, hdg, stand, ahead = 0) {
    const lead = this.leadIn(stand),
      stop = this.stopPoint(stand),
      f = this.search(this.startsFrom(x, z, hdg, ahead), (i, j) => {
        if (j !== lead.node) return null;
        const t = Math.abs(wrapPi(stand.hdg - brg(this.N[i], this.N[j]))) / DEG;
        return t > 125 ? null : t * 0.6;
      });
    if (!f) return null;
    const r = this.finish(this.build(this.trim(f.path, x, z, hdg, ahead), [[x, z, '']], [[stop.x, stop.z, '']]));
    r.stand = stand;
    return r;
  }
  /** Bỏ nút đầu nằm sau lưng máy bay. */
  trim(path, x, z) {
    const [a, b] = [this.N[path[0]], this.N[path[1]]],
      p = project(x, z, a, b);
    return p.u > 0 ? path.slice(1) : path;
  }
  /**
   * Đẩy lùi rồi lăn: chọn hướng mũi sau khi lùi sao cho đường ra băng ngắn nhất.
   * push: TaxiRoute mà trọng tâm đi theo, đuôi đi trước; route: đường lăn sau đó.
   */
  pushback(stand, end) {
    const lead = this.leadIn(stand),
      at = this.stopPoint(stand),
      [bx, bz] = lead.q;
    let best = null;
    for (const sgn of [0, Math.PI]) {
      const nose = lead.dir + sgn;
      for (const run of [45, 60, 30]) {
        const ex = bx - Math.sin(nose) * run,
          ez = bz + Math.cos(nose) * run,
          push = new TaxiRoute(relax(smooth([[at.x, at.z], [bx, bz], [ex, ez]], 34)));
        if (push.pts.some((p) => !this.paved(p[0], p[1]))) continue;
        const route = this.toRunway(ex, ez, nose, end);
        if (!route) continue;
        const c = route.cost + run * 0.5;
        if (!best || c < best.c) best = { c, push, route, nose };
      }
    }
    return best;
  }
  /** Tìm các chỗ đường lăn vào đường băng và điểm phải dừng trước đó. */
  markHolds(r, finalRw) {
    const cross = (rw, p) => Math.abs((p[0] - rw.a.x) * -rw.dir.z + (p[1] - rw.a.z) * rw.dir.x),
      over = (rw, p) => {
        const al = (p[0] - rw.a.x) * rw.dir.x + (p[1] - rw.a.z) * rw.dir.z;
        return al > -60 && al < rw.length + 60;
      };
    for (const rw of this.airport.runways) {
      const near = rw.width / 2 + 4;
      let s = 0;
      // đang ở sẵn trên băng (vừa hạ cánh) thì đoạn đầu không cần dừng
      if (cross(rw, r.at(0)) < OFF_RW && over(rw, r.at(0))) while (s < r.length && cross(rw, r.at(s)) < OFF_RW) s += 4;
      r.clearOf ??= {};
      r.clearOf[rw.names.join('/')] = s;
      for (; s < r.length; s += 4) {
        const p = r.at(s);
        if (cross(rw, p) >= near || !over(rw, p)) continue;
        const sIn = s;
        let q = s;
        while (q > 0 && cross(rw, r.at(q)) < HOLD) q -= 4;
        let stop = Math.max(0, q),
          real = false;
        for (const h of this.data.holds) {
          const l = r.locate(h.x, h.z);
          if (l.d < 9 && l.s < sIn && l.s > sIn - 260 && cross(rw, [h.x, h.z]) < 230 && (!real || l.s > stop)) {
            stop = l.s;
            real = true;
          }
        }
        while (s < r.length && (cross(rw, r.at(s)) < OFF_RW)) s += 4;
        const final = !!finalRw && rw.names.includes(finalRw) && s >= r.length;
        r.holds.push({ s: stop, sIn, sOut: Math.min(s, r.length), rw, real, final });
      }
    }
    r.holds.sort((a, b) => a.s - b.s);
  }
}
