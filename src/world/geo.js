// Hệ toạ độ cục bộ và việc dời gốc khi bay xa.
// Hệ trục: +X đông, +Y lên, -Z bắc thật. y = 0 là mặt sân của gốc hiện hành, độ cao MSL = y + elev.

const M_LAT = 110600, // mét mỗi độ vĩ
  M_LON = 111320; // mét mỗi độ kinh tại xích đạo

/** Mặt phẳng chiếu quanh một gốc. Trục -Z là bắc thật ở mọi gốc nên đổi gốc không phải xoay hướng. */
export class GeoFrame {
  constructor(lat0, lon0, elev = 0) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.elev = elev;
    this.kx = M_LON * Math.cos((lat0 * Math.PI) / 180);
    this.kz = M_LAT;
  }
  toLocal(lat, lon) {
    return { x: (lon - this.lon0) * this.kx, z: -(lat - this.lat0) * this.kz };
  }
  toGeo(x, z) {
    return { lat: this.lat0 - z / this.kz, lon: this.lon0 + x / this.kx };
  }
}

/** Một lần dời gốc. at: vị trí máy bay trong hệ cũ. */
export class Shift {
  constructor(from, to, at) {
    this.from = from;
    this.to = to;
    const g = from.toGeo(at.x, at.z),
      q = to.toLocal(g.lat, g.lon);
    this.dx = q.x - at.x;
    this.dy = from.elev - to.elev;
    this.dz = q.z - at.z;
  }
  /** Điểm gắn với mặt đất ({ x, z }): giữ nguyên vĩ độ, kinh độ. */
  point(p) {
    const g = this.from.toGeo(p.x, p.z);
    return Object.assign(p, this.to.toLocal(g.lat, g.lon));
  }
  /** Vật ở quanh máy bay (Vector3): tịnh tiến, giữ nguyên hình dạng và khoảng cách tới máy bay. */
  move(v) {
    v.x += this.dx;
    v.y += this.dy;
    v.z += this.dz;
    return v;
  }
}

export const NEAR_AIRPORT = 50000, // trong tầm này thì gốc nằm đúng tại sân bay
  MAX_AWAY = 60000; // xa gốc hơn thế thì dời gốc theo máy bay

/** Giữ gốc hiện hành và quyết định khi nào phải dời. */
export class Space {
  constructor(airports, home) {
    this.airports = airports;
    this.start(home);
  }
  /** Đặt gốc tại một sân bay (lúc bắt đầu bài bay, mọi vật được đặt lại từ đầu). */
  start(ap) {
    this.origin = ap;
    this.frame = ap.frame;
    this.airports.place(this.frame);
  }
  /** Gọi theo vị trí máy bay; trả về Shift nếu gốc vừa được dời, không thì null. */
  follow(pos) {
    const { ap, dist } = this.airports.nearest(pos.x, pos.z),
      away = Math.hypot(pos.x, pos.z);
    // đang ở giữa hai sân bay gần nhau: phải gần hẳn hơn mới đổi, tránh nhảy qua lại
    const enter = ap !== this.origin && dist < NEAR_AIRPORT && (!this.origin || dist < away * 0.8);
    if (!enter && !(away >= MAX_AWAY)) return null;
    const from = this.frame;
    if (enter) {
      this.origin = ap;
      this.frame = ap.frame;
    } else {
      const g = from.toGeo(pos.x, pos.z);
      this.origin = null;
      this.frame = new GeoFrame(g.lat, g.lon, from.elev);
    }
    this.airports.place(this.frame);
    return new Shift(from, this.frame, pos);
  }
}
