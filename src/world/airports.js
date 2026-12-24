import { GeoFrame } from './geo.js';
import { FT } from '../sim/units.js';

// Dựng sân bay từ hồ sơ trong src/data/airports.json. Không nhắc tới sân bay cụ thể nào ở đây.

/** Đường băng chứa điểm (x, z), hoặc null. */
export function runwayAt(runways, x, z, margin = 0) {
  for (const r of runways) {
    const dx = x - r.a.x,
      dz = z - r.a.z;
    const al = dx * r.dir.x + dz * r.dir.z,
      cr = -dx * r.dir.z + dz * r.dir.x;
    if (al > -margin && al < r.length + margin && Math.abs(cr) < r.width / 2 + margin) return r;
  }
  return null;
}

/**
 * Một sân bay. runways, ends, points mang toạ độ theo gốc hiện hành và được cập nhật TẠI CHỖ khi dời gốc,
 * nên hãy giữ tham chiếu tới chúng thay vì sao chép toạ độ.
 */
export class Airport {
  constructor(rec) {
    Object.assign(this, {
      icao: rec.icao,
      iata: rec.iata,
      name: rec.name,
      city: rec.city,
      area: rec.area || rec.city, // tên gọi quen của vùng quanh sân bay
      elev: rec.elev,
      rec,
    });
    this.frame = new GeoFrame(rec.lat, rec.lon, rec.elev);
    this.off = { x: 0, y: 0, z: 0 }; // vị trí điểm quy chiếu sân bay trong hệ hiện hành
    this._pts = [];
    const pt = (x, z) => {
      const p = { x, z };
      this._pts.push([p, x, z]);
      return p;
    };
    const geo = ([lat, lon]) => {
      const q = this.frame.toLocal(lat, lon);
      return pt(q.x, q.z);
    };

    /** Dải đường băng vật lý. */
    this.runways = rec.runways.map((s) => {
      const a = geo(s.ends[0]),
        b = geo(s.ends[1]),
        len = Math.hypot(b.x - a.x, b.z - a.z);
      return {
        a,
        b,
        length: len,
        width: s.width,
        dir: { x: (b.x - a.x) / len, z: (b.z - a.z) / len },
        names: s.names,
        displaced: s.displaced,
      };
    });
    /** Từng đầu đường băng: ngưỡng, hướng, đài ILS. */
    this.ends = this.runways.flatMap((r, k) =>
      [0, 1].map((i) => {
        const s = i === 0 ? 1 : -1,
          cfg = rec.runways[k];
        const dir = { x: r.dir.x * s, z: r.dir.z * s };
        const start = i === 0 ? r.a : r.b;
        const disp = r.displaced[i];
        const course = Math.atan2(dir.x, -dir.z);
        return {
          name: r.names[i],
          airport: this,
          start, // đầu mặt bê tông (điểm chạy đà)
          thr: pt(start.x + dir.x * disp, start.z + dir.z * disp), // ngưỡng hạ cánh
          y: 0, // độ cao ngưỡng trong hệ hiện hành
          displaced: disp,
          dir,
          right: { x: -dir.z, z: dir.x },
          course,
          hdgDeg: ((((course * 180) / Math.PI) % 360) + 360) % 360,
          length: r.length - disp,
          full: r.length,
          width: r.width,
          gsOffset: cfg.gsOffset[i],
          gsSide: cfg.gsSide[i],
          als: cfg.als[i],
          ils: cfg.ils?.[i] ?? true, // false: không có ILS, chỉ tiếp cận RNP
        };
      }),
    );
    /** Điểm mốc và đài dẫn đường: { n, name, kind: 'fix' | 'vor' | 'lm', x, z }. */
    this.points = rec.points.map((p) => Object.assign(geo([p.lat, p.lon]), { n: p.n, name: p.name || p.n, kind: p.kind }));
    this.vor = this.points.find((p) => p.kind === 'vor') || null;
    /** Bài bay ngắm cảnh; from, to tính bằng mét quanh điểm quy chiếu sân bay. */
    this.scenic = rec.scenic || {
      name: 'Bay ngắm cảnh',
      desc: `Bắt đầu trên trời, ở gần sân bay ${rec.name}.`,
      from: [6000, 6000],
      to: [0, 0],
      height: 820,
      level: 2700,
      hint: `Sân bay ${rec.name} ở phía trước.`,
    };
  }
  /** Đường băng dùng khi người chơi chưa chọn. */
  get defaultEnd() {
    return this.end(this.rec.defaultRunway) || this.ends[0];
  }
  /** Độ cao đặt trên FCU (ft MSL, chẵn trăm) để bay cách mặt sân chừng này feet. */
  level(ft) {
    return Math.round((ft + this.elev / FT) / 100) * 100;
  }
  end(name) {
    return this.ends.find((r) => r.name === name);
  }
  onRunway(x, z, margin) {
    return runwayAt(this.runways, x, z, margin);
  }
  /** Tính lại toạ độ theo gốc mới. */
  place(frame) {
    const o = frame.toLocal(this.rec.lat, this.rec.lon);
    this.off.x = o.x;
    this.off.y = this.elev - frame.elev;
    this.off.z = o.z;
    for (const [p, x, z] of this._pts) {
      p.x = x + o.x;
      p.z = z + o.z;
    }
    for (const e of this.ends) e.y = this.off.y;
  }
}

/** Danh bạ sân bay của một phiên chơi. */
export class Airports {
  constructor(records) {
    this.list = records.map((r) => new Airport(r));
  }
  /** Sân bay đến mặc định khi chưa chọn: sân bay đầu tiên khác sân bay đi. */
  other(site) {
    return this.list.find((a) => a !== site) || null;
  }
  get(icao) {
    return this.list.find((a) => a.icao === icao);
  }
  place(frame) {
    for (const a of this.list) a.place(frame);
  }
  nearest(x, z) {
    let ap = null,
      dist = Infinity;
    for (const a of this.list) {
      const d = Math.hypot(a.off.x - x, a.off.z - z);
      if (d < dist) {
        dist = d;
        ap = a;
      }
    }
    return { ap, dist };
  }
  /** Đường băng dưới bánh máy bay, của bất kỳ sân bay nào. Kèm sân bay chứa nó. */
  onRunway(x, z, margin, except = null) {
    for (const airport of this.list) {
      if (airport === except) continue;
      const runway = airport.onRunway(x, z, margin);
      if (runway) return { airport, runway };
    }
    return null;
  }
}
