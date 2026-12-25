// Vết bay mẫu ở Tân Sơn Nhất, để biết chắc phần lõi thay đổi mà trải nghiệm ở đây không đổi.
// tests/fixtures/sgn-trace.json ghi từ bản trước khi có địa hình (giai đoạn 4). Chỉ ghi lại khi chủ dự án đồng ý đổi vật lý:
//   node tests/sgn-trace.js ghi
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import records from '../src/data/airports.json' with { type: 'json' };
import { Airports } from '../src/world/airports.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { Autopilot } from '../src/sim/autopilot.js';
import { Wind } from '../src/sim/wind.js';
import { seed } from './matrix.js';

const DT = 1 / 120;
export const FILE = new URL('./fixtures/sgn-trace.json', import.meta.url);

/** ground: hàm độ cao mặt đất quanh Tân Sơn Nhất. Trả về { tên bài: [[x, y, z, vx, vy, vz, qx, qy, qz, qw, fuel]...] } */
export function trace(ground = () => 0) {
  const site = new Airports(records).get('VVTS'),
    out = {};
  const fly = (name, wind, sec, setup, each) => {
    seed(name.length * 97 + wind[0]);
    const env = { wind: new Wind(), paved: (x, z) => !!site.onRunway(x, z, 3), obstacle: () => 0, ground, elev: site.elev, wet: 0 };
    env.wind.set(...wind);
    const ac = new Aircraft(env),
      ap = (ac.ap = new Autopilot()),
      rows = (out[name] = []);
    setup(ac, ap);
    for (let i = 0; i < sec * 120 && !ac.crashed; i++) {
      each?.(ac, ap, i / 120);
      ac.step(DT);
      ac.events.length = ap.events.length = 0;
      if (i % 600 === 599) rows.push([...ac.pos.toArray(), ...ac.vel.toArray(), ...ac.quat.toArray(), ac.fuel]);
    }
    rows.push([ac.crashed ? 1 : 0, ...ac.pos.toArray()]);
  };
  const on = (rw, ac, o) => ac.place({ x: rw.start.x + rw.dir.x * 60, z: rw.start.z + rw.dir.z * 60, hdg: rw.hdgDeg, flaps: 1, ...o });
  for (const rwn of ['25L', '07R', '25R'])
    fly(`cất cánh ${rwn}`, [240, 12, 0.2], 150, (ac, ap) => {
      const rw = site.end(rwn);
      ap.setRunway(rw);
      on(rw, ac);
      ac.lever = 1;
      ap.sel.alt = 4000;
    }, (ac, ap) => {
      const d = ac.d;
      ac.input.pitch = !ap.engaged && d.ias > d.vr && d.theta < 0.22 ? 0.45 : 0;
      if (d.raFt > 300 && !ap.engaged) {
        ac.gearDown = false;
        ap.toggleAp(ac);
        ap.toggleAthr(ac);
        ap.setSpd(210);
      }
      if (d.ias > 200) ac.flapLever = 0;
    });
  for (const rwn of ['25L', '07L'])
    fly(`tự hạ cánh ${rwn}`, [300, 14, 0.25], 260, (ac, ap) => {
      const rw = site.end(rwn);
      ap.setRunway(rw);
      ac.place({ x: rw.thr.x - rw.dir.x * 14000, z: rw.thr.z - rw.dir.z * 14000, agl: 700, hdg: rw.hdgDeg, ias: 150, flaps: 4, lever: 0.4 });
      ap.toggleAp(ac);
      ap.toggleAthr(ac);
      ap.setSpd(140);
      ap.toggleApproach();
      ac.spoilerArmed = true;
      ac.autobrake = 2;
    });
  fly('lăn', [90, 10, 0], 60, (ac) => on(site.end('07R'), ac), (ac, ap, t) => {
    ac.lever = t < 25 ? 0.25 : 0;
    ac.input.yaw = Math.sin(t / 4) * 0.3;
    ac.input.brake = t > 40 ? 0.6 : 0;
  });
  fly('chạm đất ngoài đường băng', [90, 10, 0.1], 60, (ac) => ac.place({ x: 6000, z: 5000, agl: 12, hdg: 80, ias: 135, flaps: 4 }), (ac) => {
    ac.input.brake = ac.onGround ? 0.5 : 0;
  });
  fly('đâm xuống', [90, 10, 0.1], 60, (ac) => ac.place({ x: -5000, z: 5000, agl: 400, hdg: 80, ias: 200, gear: false }), (ac) => {
    ac.input.pitch = -0.5;
  });
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === 'ghi') {
  fs.writeFileSync(FILE, JSON.stringify(trace()));
  console.log('đã ghi', fs.statSync(FILE).size, 'byte');
}
