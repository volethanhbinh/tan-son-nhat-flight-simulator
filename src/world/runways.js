// Toạ độ thật của hai đường băng Tân Sơn Nhất (nguồn: OpenStreetMap), đổi sang hệ cục bộ mét.
// Hệ trục: +X đông, +Y lên, -Z bắc. Gốc tại điểm quy chiếu sân bay.
export const LAT0 = 10.8185,
  LON0 = 106.652;
export const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180),
  KZ = 110600;
export const toLocal = (lat, lon) => ({ x: (lon - LON0) * KX, z: -(lat - LAT0) * KZ });

export const RUNWAY_WIDTH = 46;

const strips = [
  { west: [10.8150186, 106.6371299], east: [10.8248507, 106.6631657], names: ['07L', '25R'], displaced: [0, 0] },
  { west: [10.8113703, 106.6368319], east: [10.8237028, 106.6695315], names: ['07R', '25L'], displaced: [741, 0] },
];

/** Dải đường băng vật lý. */
export const RUNWAYS = strips.map((s) => {
  const a = toLocal(...s.west),
    b = toLocal(...s.east);
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return { a, b, length: len, dir: { x: (b.x - a.x) / len, z: (b.z - a.z) / len }, names: s.names, displaced: s.displaced };
});

/** Từng đầu đường băng: ngưỡng, hướng, đài ILS. */
export const RUNWAY_ENDS = RUNWAYS.flatMap((r) =>
  [0, 1].map((i) => {
    const s = i === 0 ? 1 : -1;
    const dir = { x: r.dir.x * s, z: r.dir.z * s };
    const start = i === 0 ? r.a : r.b;
    const disp = r.displaced[i];
    const course = Math.atan2(dir.x, -dir.z);
    return {
      name: r.names[i],
      start, // đầu mặt bê tông (điểm chạy đà)
      thr: { x: start.x + dir.x * disp, z: start.z + dir.z * disp }, // ngưỡng hạ cánh
      displaced: disp,
      dir,
      right: { x: -dir.z, z: dir.x },
      course,
      hdgDeg: ((((course * 180) / Math.PI) % 360) + 360) % 360,
      length: r.length - disp,
      full: r.length,
      gsOffset: 320,
    };
  }),
);

export const runwayEnd = (name) => RUNWAY_ENDS.find((r) => r.name === name);

/** Khoảng cách dọc/ngang tới đường băng; dùng để biết điểm chạm nằm trên băng nào. */
export function onRunway(x, z, margin = 0) {
  for (const r of RUNWAYS) {
    const dx = x - r.a.x,
      dz = z - r.a.z;
    const al = dx * r.dir.x + dz * r.dir.z,
      cr = -dx * r.dir.z + dz * r.dir.x;
    if (al > -margin && al < r.length + margin && Math.abs(cr) < RUNWAY_WIDTH / 2 + margin) return r;
  }
  return null;
}
