import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, U } from '../gfx/atmosphere.js';
import { canvas, canvasTex, textTexture } from '../gfx/textures.js';
import { rng } from '../gfx/noise.js';
import { RUNWAYS, RUNWAY_ENDS, RUNWAY_WIDTH, toLocal } from './runways.js';
import { ORDER, layer, RibbonBuilder, WET_COLOR, WET_ROUGH } from './ground.js';

const TAXI_W = 23,
  SHOULDER_W = 38;
const RD = RUNWAYS[0].dir; // hướng chung của sân bay

// ---------- Vật liệu mặt sân ----------
function pavement(world, kind) {
  const body = {
    concrete: /* glsl */ `
      vec2 q = vec2(vWPos.x*${RD.x.toFixed(6)}+vWPos.z*${RD.z.toFixed(6)}, -vWPos.x*${RD.z.toFixed(6)}+vWPos.z*${RD.x.toFixed(6)});
      vec4 n1 = texture2D(uDetail,q/6.), n2 = texture2D(uDetail,q/61.), n3 = texture2D(uDetail,q.yx/370.);
      vec2 sl = q/7.5, id = floor(sl), f = abs(fract(sl)-.5)*2.; vec2 aa = fwidth(sl)*2.+.0008;
      float jt = max(smoothstep(1.-.012-aa.x,1.-.004,f.x),smoothstep(1.-.012-aa.y,1.-.004,f.y))*(1.-smoothstep(.15,.6,max(aa.x,aa.y)));
      float tone = fract(sin(dot(id,vec2(12.9,78.2)))*43758.5);
      vec3 c = vec3(.47,.455,.42)*(.86+.14*mix(.5,tone,1.-smoothstep(.3,1.,aa.x)))*(.78+.3*n2.g+.14*n3.g)*(.93+.14*n1.b);
      c = mix(c,c*.45,jt*.8); c *= 1.-.28*smoothstep(.62,.9,n2.a*n3.r*1.6);`,
    taxi: /* glsl */ `
      vec4 n1 = texture2D(uDetail,vWPos.xz/5.), n2 = texture2D(uDetail,vWPos.xz/53.);
      vec3 c = vec3(.30,.292,.272)*(.74+.34*n2.g)*(.88+.24*n1.b);
      c *= 1.-.2*exp(-pow(abs(abs(vR.x)*11.5-3.8)/1.5,2.)); c *= 1.-.16*exp(-pow(vR.x*11.5/1.2,2.));`,
    shoulder: /* glsl */ `
      vec4 n1 = texture2D(uDetail,vWPos.xz/4.), n2 = texture2D(uDetail,vWPos.xz/39.);
      vec3 c = vec3(.135,.132,.125)*(.7+.45*n2.g)*(.8+.4*n1.b);`,
    runway: /* glsl */ `
      vec4 n1 = texture2D(uDetail,vWPos.xz/4.3), n2 = texture2D(uDetail,vR.yx*vec2(1./140.,1./19.)), n3 = texture2D(uDetail,vWPos.zx/210.);
      float x = vR.x*23.;
      vec3 c = vec3(.158,.156,.152)*(.74+.36*n2.g+.12*n3.g)*(.84+.3*n1.b);
      float groove = .5+.5*sin(vR.y*52.); c *= mix(1.,.93+.07*groove,exp(-length(vWPos-cameraPosition)/60.));
      float sm = abs(fract(x/5.75+.5)-.5)*5.75; c *= 1.-.22*(1.-smoothstep(.03,.03+fwidth(x),sm))*exp(-length(vWPos-cameraPosition)/500.);
      // vệt cao su vùng chạm bánh
      float a0 = vR.y-aT.x, a1 = aT.y-vR.y;
      float rb = exp(-pow((a0-430.)/260.,2.))+exp(-pow((a1-430.)/260.,2.))*.9;
      float tr = exp(-pow((abs(x)-4.2)/2.1,2.))+.35*exp(-pow(x/6.,2.));
      float st = .55+.75*texture2D(uDetail,vec2(x/2.1,vR.y/260.)).r;
      c = mix(c, vec3(.035), clamp(rb*tr*st*.62+tr*.10,0.,.82));`,
  }[kind];
  const m = patch(new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 }), {
    key: 'pv' + kind,
    uniforms: { uDetail: world.detailU },
    vPars: `varying vec2 vR; ${kind === 'runway' ? 'attribute vec2 aThr; varying vec2 aT;' : ''}`,
    vBegin: `vR = uv; ${kind === 'runway' ? 'aT = aThr;' : ''}`,
    fPars: `uniform sampler2D uDetail; varying vec2 vR; ${kind === 'runway' ? 'varying vec2 aT;' : ''}`,
    fColor: body + '\ndiffuseColor.rgb = c;\n' + WET_COLOR,
    fRough: WET_ROUGH,
  });
  return layer(m);
}
function paintMaterial(world, color, map = null) {
  const m = patch(new THREE.MeshStandardMaterial({ color, roughness: 0.7, map }), {
    key: 'paint' + (map ? 'm' : ''),
    uniforms: { uDetail: world.detailU },
    fPars: 'uniform sampler2D uDetail;',
    fColor:
      '{ float wr = texture2D(uDetail,vWPos.xz/3.7).r*.6+.6*texture2D(uDetail,vWPos.zx/23.).g; diffuseColor.a *= mix(.55,.95,smoothstep(.2,.5,wr)); }\n' +
      WET_COLOR,
    fRough: WET_ROUGH,
  });
  return layer(m, true);
}

/** Tứ giác nằm trên mặt đất, theo hệ trục (gốc, hướng dọc, hướng phải). */
class Quads {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.idx = [];
  }
  /** along, across: tâm; len theo dọc, wid theo ngang. */
  add(o, dir, along, across, len, wid, uv = [0, 0, 1, 1]) {
    const r = { x: -dir.z, z: dir.x },
      k = this.pos.length / 3;
    for (const [a, b, u, v] of [
      [-0.5, -0.5, uv[0], uv[1]],
      [-0.5, 0.5, uv[2], uv[1]],
      [0.5, 0.5, uv[2], uv[3]],
      [0.5, -0.5, uv[0], uv[3]],
    ]) {
      const A = along + a * len,
        B = across + b * wid;
      this.pos.push(o.x + dir.x * A + r.x * B, 0, o.z + dir.z * A + r.z * B);
      this.uv.push(u, v);
    }
    this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(o, dir, pts) {
    const r = { x: -dir.z, z: dir.x },
      k = this.pos.length / 3;
    for (const [A, B] of pts) {
      this.pos.push(o.x + dir.x * A + r.x * B, 0, o.z + dir.z * A + r.z * B);
      this.uv.push(0, 0);
    }
    this.idx.push(k, k + 1, k + 2);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        this.pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
const addMesh = (grp, geo, mat, order, side) => {
  if (side) mat.side = side;
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = order;
  m.receiveShadow = true;
  grp.add(m);
  return m;
};

function polyGeometry(p) {
  const v = p.map((q) => new THREE.Vector2(q[0], q[1])),
    g = new THREE.BufferGeometry(),
    idx = [];
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) idx.push(...t);
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      p.flatMap((q) => [q[0], 0, q[1]]),
      3,
    ),
  );
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      p.flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  g.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      p.flatMap(() => [0, 0]),
      2,
    ),
  );
  g.setIndex(idx);
  return g;
}

/** Bộ gom điểm đèn. type: 0 mọi hướng, 1 một hướng, 2 PAPI, 3 chớp tuần tự, 4 chớp đỏ, 5 chỉ ban đêm */
export class LightSet {
  constructor() {
    this.p = [];
    this.c = [];
    this.d = [];
    this.s = [];
  }
  add(x, y, z, color, size, type = 0, dx = 0, dz = 0, extra = 0) {
    this.p.push(x, y, z);
    this.c.push(...color);
    this.d.push(dx, dz, type, extra);
    this.s.push(size);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.d, 4));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.s, 1));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...U, uH: { value: 1000 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aCol; attribute vec4 aDir; attribute float aSize; varying vec3 vC; uniform float uH; uniform float uNight; uniform float uTime; uniform float uHaze; uniform float uFogBoost; uniform float uWet;
        void main(){
          vec4 mv = modelViewMatrix*vec4(position,1.); float d = length(mv.xyz); vec3 vd = (cameraPosition-position)/max(d,.1);
          float k = 1.; vec3 c = aCol; float ty = aDir.z;
          if(ty>.5&&ty<1.5){ k = smoothstep(.1,.75,dot(normalize(vd.xz+1e-5),aDir.xy)); }
          else if(ty>1.5&&ty<2.5){ float el = degrees(asin(clamp(vd.y,-1.,1.))); c = mix(vec3(1.,.04,.02),vec3(1.,.95,.85),smoothstep(-.05,.05,el-aDir.w)); k = smoothstep(.2,.8,dot(normalize(vd.xz+1e-5),aDir.xy)); }
          else if(ty>2.5&&ty<3.5){ float ph = fract(uTime*2.-aDir.w); k = step(ph,.08)*9.*smoothstep(.1,.6,dot(normalize(vd.xz+1e-5),aDir.xy)); }
          else if(ty>3.5&&ty<4.5){ k = .15+smoothstep(.0,.5,sin(uTime*3.+aDir.w*6.28))*1.; }
          float day = ty>4.5 ? 0. : ty>1.5&&ty<3.5 ? .55 : ty>.5 ? (aSize<.3?.05:.22) : .04;
          float on = mix(day,1.,max(uNight,uWet*.7));
          float px = aSize*uH/d*1.15; float mn = 1.7; float sz = max(px,mn);
          float dim = px<mn ? pow(px/mn,.9) : 1.;
          float T = exp(-d*.001*(.011+.0062*uHaze+uFogBoost));
          gl_PointSize = min(sz*2.4,90.); vC = c*k*on*T*max(dim,.035*on)*5.5;
          gl_Position = projectionMatrix*mv; gl_Position.z -= .0004*gl_Position.w*min(1.,d/400.);
          if(k*on<.004) gl_Position = vec4(2.,2.,2.,1.);
        }`,
      fragmentShader:
        'varying vec3 vC; void main(){ float r = length(gl_PointCoord-.5)*2.; float a = exp(-r*r*9.)+.10*max(0.,1.-r); if(r>1.) discard; gl_FragColor = vec4(vC*a,1.); }',
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.renderOrder = 50;
    return pts;
  }
}

const WHITE = [1, 0.92, 0.75],
  YEL = [1, 0.72, 0.2],
  RED = [1, 0.06, 0.03],
  GRN = [0.1, 1, 0.35],
  BLU = [0.12, 0.28, 1];

export function buildAirport(world, data) {
  const grp = new THREE.Group(),
    r = rng(5);

  // ================= MẶT SÂN =================
  data.aprons = data.aprons.map((p) => offsetPoly(p, 24)); // sân đỗ thật nối liền với đường lăn
  const mConc = pavement(world, 'concrete'),
    mTaxi = pavement(world, 'taxi'),
    mSh = pavement(world, 'shoulder'),
    mRw = pavement(world, 'runway');
  for (const p of data.aprons) addMesh(grp, polyGeometry(p), mConc, ORDER.apron, THREE.DoubleSide);
  const sh = new RibbonBuilder(),
    tx = new RibbonBuilder(),
    yl = new RibbonBuilder(),
    ylb = new RibbonBuilder();
  for (const t of data.taxi) {
    if (!t.lane) {
      sh.add(t.pts, SHOULDER_W);
    }
    tx.add(t.pts, t.lane ? 18 : TAXI_W);
    ylb.add(t.pts, 0.75);
    yl.add(t.pts, 0.36);
  }
  const discs = (w, arr) => {
    // bo tròn đầu mút để nối kín các nhánh
    for (const t of data.taxi) {
      if (t.lane) continue;
      for (const q of [t.pts[0], t.pts.at(-1)])
        arr.add(
          Array.from({ length: 13 }, (_, i) => {
            const a = (i / 12) * Math.PI * 2;
            return [q[0] + (Math.cos(a) * w) / 4, q[1] + (Math.sin(a) * w) / 4];
          }),
          w / 2,
        );
    }
  };
  discs(SHOULDER_W, sh);
  discs(TAXI_W, tx);
  addMesh(grp, sh.build(), mSh, ORDER.shoulder, THREE.DoubleSide);
  addMesh(grp, tx.build(), mTaxi, ORDER.taxi, THREE.DoubleSide);

  const rq = new Quads(),
    rsh = new Quads(),
    thr = [];
  for (const rw of RUNWAYS) {
    const L = rw.length;
    rsh.add(rw.a, rw.dir, L / 2, 0, L + 120, 60);
    const seg = 24;
    for (let i = 0; i < seg; i++) {
      rq.add(rw.a, rw.dir, (L * (i + 0.5)) / seg, 0, L / seg, RUNWAY_WIDTH, [-1, (L * i) / seg, 1, (L * (i + 1)) / seg]);
      for (let k = 0; k < 4; k++) thr.push(rw.displaced[0], L - rw.displaced[1]);
    }
  }
  addMesh(grp, rsh.build(), mSh, ORDER.rwShoulder, THREE.DoubleSide);
  const rg = rq.build();
  rg.setAttribute('aThr', new THREE.Float32BufferAttribute(thr, 2));
  addMesh(grp, rg, mRw, ORDER.runway, THREE.DoubleSide);

  // ================= SƠN KẺ =================
  const mW = paintMaterial(world, 0xe9e9e2),
    mY = paintMaterial(world, 0xe0a800),
    mB = paintMaterial(world, 0x151515),
    mR = paintMaterial(world, 0xb01810);
  addMesh(grp, ylb.build(), mB, ORDER.marks, THREE.DoubleSide);
  addMesh(grp, yl.build(), mY, ORDER.paint, THREE.DoubleSide);
  const w = new Quads(),
    y = new Quads(),
    bk = new Quads();
  for (const rw of RUNWAYS) {
    const { a, dir, length: L } = rw;
    for (const s of [-1, 1]) w.add(a, dir, L / 2, s * (RUNWAY_WIDTH / 2 - 1.2), L, 0.95);
    for (let k = rw.displaced[0] + 95; k < L - rw.displaced[1] - 95; k += 60) w.add(a, dir, k + 15, 0, 30, 0.6);
  }
  for (const e of RUNWAY_ENDS) {
    const o = e.thr,
      d = e.dir;
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) w.add(o, d, 6 + 15, s * (2.7 + i * 3.45), 30, 1.8);
    if (e.displaced) {
      w.add(o, d, -1, 0, 1.8, RUNWAY_WIDTH - 3);
      for (let k = 60; k < e.displaced - 20; k += 60) {
        w.add(o, d, -k - 6, 0, 24, 0.9);
        w.tri(o, d, [
          [-k + 6 + 6, 0],
          [-k + 1, -2.4],
          [-k + 1, 2.4],
        ]);
      }
      for (const x of [-15, -5, 5, 15])
        w.tri(o, d, [
          [-4, x],
          [-16, x - 2.2],
          [-16, x + 2.2],
        ]);
    }
    for (const s of [-1, 1]) {
      w.add(o, d, 400 + 30, s * 14, 60, 10);
      for (const [k, n] of [
        [150, 3],
        [300, 3],
        [550, 2],
        [700, 2],
        [850, 1],
      ])
        for (let i = 0; i < n; i++) w.add(o, d, k + 11, s * (9.5 + 1.5 + i * 4.5), 22.5, 3);
    }
    // số hiệu
    const num = e.name.slice(0, 2),
      let_ = e.name.slice(2);
    const font = 'bold 236px "Arial Narrow", Arial, sans-serif';
    for (const [txt, at, wd, hg] of [
      [let_, 42 + 9, 8.5, 15],
      [num, 42 + 18 + 12, 15, 15],
    ]) {
      const t = textTexture(txt, { w: 256, h: 256, font, color: '#e9e9e2', stretch: 1.12 });
      const q = new Quads();
      q.add(o, d, at, 0, hg, wd);
      addMesh(grp, q.build(), paintMaterial(world, 0xffffff, t), ORDER.paint, THREE.DoubleSide);
    }
    // vạch chữ V ở đoạn nhô sau đầu băng
    for (let k = 12; k < 60; k += 16)
      for (const s of [-1, 1])
        y.tri(e.start, d, [
          [-k, 0],
          [-k - 14, s * 16],
          [-k - 17, s * 16],
        ]);
  }
  // vạch chờ trước đường băng
  for (const h of data.holds) {
    const d = { x: Math.sin(h.dir), z: -Math.cos(h.dir) };
    bk.add(h, d, 0, 0, 3.6, TAXI_W);
    y.add(h, d, 1.2, 0, 0.3, TAXI_W - 1);
    y.add(h, d, 0.6, 0, 0.3, TAXI_W - 1);
    for (let i = -11; i < 11; i += 1.8) {
      y.add(h, d, -0.2, i + 0.45, 0.3, 0.9);
      y.add(h, d, -0.8, i + 0.45, 0.3, 0.9);
    }
  }
  // vị trí đỗ
  for (const s of data.stands) {
    const d = { x: Math.sin(s.hdg), z: -Math.cos(s.hdg) };
    y.add(s, d, -16, 0, 44, 0.3);
    y.add(s, d, 5, 0, 0.5, 4);
    for (const k of [-1, 1]) w.add(s, d, -14, k * 19.5, 42, 0.18);
  }
  addMesh(grp, bk.build(), mB, ORDER.marks, THREE.DoubleSide);
  addMesh(grp, w.build(), mW, ORDER.paint, THREE.DoubleSide);
  addMesh(grp, y.build(), mY, ORDER.paint, THREE.DoubleSide);

  // ================= MẶT NẠ BÊ TÔNG (vật lý) =================
  const K = 0.4,
    MW = 5200,
    N = MW * K,
    [mc, mg] = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = N;
      return [c, c.getContext('2d', { willReadFrequently: true })];
    })();
  mg.setTransform(K, 0, 0, K, N / 2, N / 2);
  mg.fillStyle = mg.strokeStyle = '#fff';
  mg.lineCap = mg.lineJoin = 'round';
  const path = (p, close) => {
    mg.beginPath();
    p.forEach((q, i) => (i ? mg.lineTo(q[0], q[1]) : mg.moveTo(q[0], q[1])));
    if (close) mg.closePath();
  };
  for (const p of data.aprons) {
    path(p, true);
    mg.fill();
  }
  mg.lineWidth = TAXI_W + 8;
  for (const t of data.taxi) {
    path(t.pts);
    mg.stroke();
  }
  mg.lineCap = 'butt';
  mg.lineWidth = RUNWAY_WIDTH + 6;
  for (const q of RUNWAYS) {
    path([
      [q.a.x, q.a.z],
      [q.b.x, q.b.z],
    ]);
    mg.stroke();
  }
  const im = mg.getImageData(0, 0, N, N).data,
    mask = new Uint8Array(N * N);
  for (let i = 0; i < mask.length; i++) mask[i] = im[i * 4] > 100 ? 1 : 0;
  world.paved = (x, z) => {
    const i = Math.floor((x + MW / 2) * K),
      j = Math.floor((z + MW / 2) * K);
    return i >= 0 && j >= 0 && i < N && j < N && mask[j * N + i] === 1;
  };
  const bp = data.boundary;
  world.inAirport = (x, z) => {
    let c = false;
    for (let i = 0, j = bp.length - 1; i < bp.length; j = i++)
      if (bp[i][1] > z !== bp[j][1] > z && x < ((bp[j][0] - bp[i][0]) * (z - bp[i][1])) / (bp[j][1] - bp[i][1]) + bp[i][0])
        c = !c;
    return c;
  };

  // ================= ĐÈN =================
  const L = new LightSet();
  for (const rw of RUNWAYS) {
    const { a, dir: d, length: Ln } = rw,
      rt = { x: -d.z, z: d.x },
      at = (s, c) => [a.x + d.x * s + rt.x * c, a.z + d.z * s + rt.z * c];
    const [d0, d1] = rw.displaced;
    for (let s = 0; s <= Ln; s += 60)
      for (const c of [-1, 1]) {
        const [x, z] = at(s, c * (RUNWAY_WIDTH / 2 + 1.5));
        // màu nhìn từ mỗi đầu: 600 m cuối vàng
        L.add(x, 0.4, z, s > Ln - 600 ? YEL : s < d0 ? RED : WHITE, 0.42, 1, -d.x, -d.z);
        L.add(x, 0.4, z, s < 600 ? YEL : s > Ln - d1 ? RED : WHITE, 0.42, 1, d.x, d.z);
      }
    for (let s = 15; s < Ln; s += 30) {
      const [x, z] = at(s, 0),
        i = Math.round(s / 30),
        col = (rem) => (rem < 300 ? RED : rem < 900 ? (i % 2 ? RED : WHITE) : WHITE);
      if (s > d0) L.add(x, 0.08, z, col(Ln - s), 0.2, 1, -d.x, -d.z);
      if (s < Ln - d1) L.add(x, 0.08, z, col(s), 0.2, 1, d.x, d.z);
    }
  }
  for (const e of RUNWAY_ENDS) {
    const o = e.thr,
      d = e.dir,
      rt = e.right,
      P = (s, c) => [o.x + d.x * s + rt.x * c, o.z + d.z * s + rt.z * c];
    for (let c = -22.5; c <= 22.5; c += 2.5) {
      const [x, z] = P(-2, c);
      L.add(x, 0.3, z, GRN, 0.4, 1, -d.x, -d.z);
    }
    for (let c = -22.5; c <= 22.5; c += 4.5) {
      const x = e.start.x - d.x * 3 + rt.x * c,
        z = e.start.z - d.z * 3 + rt.z * c;
      L.add(x, 0.3, z, RED, 0.36, 1, d.x, d.z);
    }
    const full = e.name !== '07L',
      len = full ? 900 : 420;
    for (let s = 30; s <= len; s += 30) {
      const h = s > e.displaced ? 0.6 + Math.max(0, s - 120) * 0.004 : 0.1;
      for (let c = -2; c <= 2; c++) {
        const [x, z] = P(-s, c * 1.1);
        L.add(x, h, z, WHITE, 0.42, 1, -d.x, -d.z);
      }
      if (full && s <= 270)
        for (const k of [-1, 1])
          for (let c = 0; c < 3; c++) {
            const [x, z] = P(-s, k * (9 + c * 1.5));
            L.add(x, h, z, RED, 0.36, 1, -d.x, -d.z);
          }
      if (full && s > 300) {
        const [x, z] = P(-s, 0);
        L.add(x, h + 0.4, z, [1, 1, 1], 0.85, 3, -d.x, -d.z, (900 - s) / 900);
      }
    }
    for (let c = -15; c <= 15; c += 1.6) {
      const [x, z] = P(-300, c);
      L.add(x, 1.2, z, WHITE, 0.42, 1, -d.x, -d.z);
    }
    if (full)
      for (let s = 30; s <= 900; s += 30)
        for (const k of [-1, 1])
          for (let c = 0; c < 3; c++) {
            const [x, z] = P(s, k * (9 + c * 1.5));
            L.add(x, 0.08, z, WHITE, 0.2, 1, -d.x, -d.z);
          }
    [3.5, 3.1667, 2.8333, 2.5].forEach((ang, i) => {
      const [x, z] = P(e.gsOffset, -(RUNWAY_WIDTH / 2 + 15 + (3 - i) * 9));
      L.add(x, 0.9, z, WHITE, 1.1, 2, -d.x, -d.z, ang);
    });
  }
  const pv = world.paved;
  for (const t of data.taxi) {
    let acc = 0;
    for (let i = 1; i < t.pts.length; i++) {
      const [a, b] = [t.pts[i - 1], t.pts[i]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]),
        dx = (b[0] - a[0]) / l,
        dz = (b[1] - a[1]) / l;
      for (; acc < l; acc += 15) {
        const x = a[0] + dx * acc,
          z = a[1] + dz * acc;
        L.add(x, 0.06, z, GRN, 0.15);
        if (Math.round(acc / 15) % 2 === 0 && !t.lane)
          for (const s of [-1, 1]) {
            const q = TAXI_W / 2 + 6;
            if (!pv(x - dz * s * q, z + dx * s * q)) L.add(x - dz * s * (q - 3.5), 0.35, z + dx * s * (q - 3.5), BLU, 0.26);
          }
      }
      acc -= l;
    }
  }
  for (const h of data.holds) {
    const d = { x: Math.sin(h.dir), z: -Math.cos(h.dir) };
    for (let c = -11; c <= 11; c += 3) L.add(h.x - d.z * c, 0.1, h.z + d.x * c, RED, 0.24);
  }
  for (const [x, yy, z] of world.tallTops || []) L.add(x, yy, z, RED, 2.4, 4, 0, 0, r());

  // ================= NHÀ GA, THÁP, ỐNG LỒNG =================
  grp.add(terminals(world, data, L));
  grp.add(controlTower(world, data.tower, L));
  grp.add(jetBridges(data));
  grp.add(misc(world, data, L));
  world.lights = L;

  // ================= BẢN ĐỒ ĐÈN ĐÊM CỦA SÂN BAY =================
  {
    const S = 1024,
      [c, g] = canvas(S),
      k = S / 5200;
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'lighter';
    const glow = (x, z, R, a) => {
      const X = (x + 2600) * k,
        Z = (z + 2600) * k,
        gr = g.createRadialGradient(X, Z, 0, X, Z, R * k);
      gr.addColorStop(0, `rgba(255,255,255,${a})`);
      gr.addColorStop(0.4, `rgba(255,255,255,${a * 0.45})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(X - R * k, Z - R * k, 2 * R * k, 2 * R * k);
    };
    for (const m of world.masts) glow(m[0], m[1], 110, 0.42);
    for (const s of data.stands) glow(s.x, s.z, 50, 0.1);
    U.uLightMap.value = canvasTex(c, { aniso: 4 });
  }
  return grp;
}

// ---------- Nhà ga ----------
function offsetPoly(p, d) {
  const n = p.length;
  let A = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) A += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
  const s = A > 0 ? 1 : -1;
  return p.map((b, i) => {
    const a = p[(i + n - 1) % n],
      c = p[(i + 1) % n];
    const n1 = norm(b[1] - a[1], -(b[0] - a[0])),
      n2 = norm(c[1] - b[1], -(c[0] - b[0]));
    const m = norm(n1[0] + n2[0], n1[1] + n2[1]),
      k = (d * s) / Math.max(0.45, m[0] * n1[0] + m[1] * n1[1]);
    return [b[0] + m[0] * k, b[1] + m[1] * k];
  });
}
const norm = (x, z) => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};

/** Khối lăng trụ đứng từ đa giác, có uv tường theo mét. */
export function prism(p, y0, y1, { roof = true, bottom = false } = {}) {
  let A = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) A += (p[j][0] + p[i][0]) * (p[i][1] - p[j][1]);
  if (A < 0) p = p.slice().reverse();
  const pos = [],
    nor = [],
    uv = [],
    idx = [];
  let u = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    const k = pos.length / 3;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1]);
    for (let q = 0; q < 4; q++) nor.push(dz / l, 0, -dx / l);
    uv.push(u, y0, u + l, y0, u + l, y1, u, y1);
    idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    u += l;
  }
  const tr = THREE.ShapeUtils.triangulateShape(
    p.map((q) => new THREE.Vector2(q[0], q[1])),
    [],
  );
  const cap = (y, up) => {
    const k = pos.length / 3;
    for (const q of p) {
      pos.push(q[0], y, q[1]);
      nor.push(0, up ? 1 : -1, 0);
      uv.push(q[0], q[1]);
    }
    for (const [a, b, c] of tr) {
      const cr = (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
      if (cr > 0 === up) idx.push(k + a, k + c, k + b);
      else idx.push(k + a, k + b, k + c);
    }
  };
  if (roof) cap(y1, true);
  if (bottom) cap(y0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function terminals(world, data, L) {
  const g = new THREE.Group(),
    glass = [],
    solid = [],
    roofs = [];
  const H = { T1: 15, T2: 22, T3: 25 };
  for (const t of data.terminals) {
    const h = H[t.ref] || 9,
      p = t.pts;
    glass.push(prism(p, 0, h - 2, { roof: false }));
    roofs.push(prism(offsetPoly(p, t.ref ? 4.5 : 1.2), h - 2, h - 0.6, { bottom: true }));
    if (t.ref) {
      roofs.push(prism(offsetPoly(p, -9), h - 0.6, h + 2.4));
      solid.push(prism(offsetPoly(p, 0.35), 4.4, 5.2, { roof: true, bottom: true }));
    }
    world.obstacles.poly(p, h + 2);
    if (t.ref) terminalSign(g, t, h);
  }
  const mGlass = patch(new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.1 }), {
    key: 'term',
    vPars: 'varying vec2 vR;',
    vBegin: 'vR = uv;',
    fPars: 'varying vec2 vR; float gMul;',
    fColor: /* glsl */ `
      vec2 w = vR/vec2(2.1,3.4), f = abs(fract(w)-.5)*2., aa = fwidth(w)*2.+.001; float m = max(smoothstep(.93-aa.x,.95,f.x),smoothstep(.95-aa.y,.97,f.y))*(1.-smoothstep(.5,1.2,max(aa.x,aa.y)));
      vec2 cw = floor(vR/vec2(16.8,40.)); float col = 1.-smoothstep(.45,.5,abs(vR.x-(cw.x+.5)*16.8));
      gMul = (1.-m)*(1.-col); diffuseColor.rgb = mix(vec3(.05,.085,.10),vec3(.5),m); diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.62),col);`,
    fRough: 'roughnessFactor = mix(.5,.08,gMul);\n',
    fEmissive:
      'float tl = .55+.45*sin(floor(vR.x/8.4)*2.7+floor(vR.y/3.4)*5.1); totalEmissiveRadiance += gMul*uNight*vec3(1.,.83,.56)*(.35+.5*tl)*step(.6,vR.y);',
  });
  const mRoof = patch(new THREE.MeshStandardMaterial({ color: 0xc9cdd0, roughness: 0.55, metalness: 0.25 }), {
    key: 'troof',
    uniforms: { uDetail: world.detailU },
    vPars: 'varying vec3 vN2; varying vec2 vR;',
    vBegin: 'vN2 = normal; vR = uv;',
    fPars: 'varying vec3 vN2; varying vec2 vR; uniform sampler2D uDetail;',
    fColor: /* glsl */ `if(vN2.y>.5){ float q = vR.x*${RD.x.toFixed(5)}+vR.y*${RD.z.toFixed(5)}; float rib = abs(fract(q/1.2)-.5)*2.; diffuseColor.rgb *= .8+.25*texture2D(uDetail,vR/40.).g-.14*smoothstep(.9,1.,rib)*exp(-length(vWPos-cameraPosition)/400.);
      float sk = smoothstep(.46,.47,abs(fract(q/24.)-.5)); diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.10,.15,.19),sk*step(.5,fract((-vR.x*${RD.z.toFixed(5)}+vR.y*${RD.x.toFixed(5)})/9.)+.25)); }`,
  });
  const add = (list, m) => {
    if (!list.length) return;
    const M = new THREE.Mesh(mergeGeometries(list), m);
    M.castShadow = M.receiveShadow = true;
    g.add(M);
  };
  add(glass, mGlass);
  add(roofs, mRoof);
  add(solid, patch(new THREE.MeshStandardMaterial({ color: 0xd8dadb, roughness: 0.6 })));
  world.termGlass = mGlass;
  // Hangar
  const hg = [];
  for (const p of data.hangars) {
    hg.push(prism(p, 0, 17));
    hg.push(prism(offsetPoly(p, -5), 17, 20));
    world.obstacles.poly(p, 20);
  }
  if (hg.length) {
    const m = patch(new THREE.MeshStandardMaterial({ color: 0x9fb0bd, roughness: 0.6, metalness: 0.3 }), {
      key: 'hangar',
      vPars: 'varying vec2 vR;',
      vBegin: 'vR = uv;',
      fPars: 'varying vec2 vR;',
      fColor:
        'diffuseColor.rgb *= .86+.14*step(.5,fract(vR.x/1.1))*exp(-length(vWPos-cameraPosition)/300.); if(vWPos.y>12.&&vWPos.y<14.) diffuseColor.rgb = vec3(.05,.16,.34);',
    });
    const M = new THREE.Mesh(mergeGeometries(hg), m);
    M.castShadow = M.receiveShadow = true;
    g.add(M);
  }
  return g;
}

function terminalSign(g, t, h) {
  let best = [0];
  // cạnh dài nhất hướng ra sân đỗ (phía bắc)
  const n = t.pts.length;
  let cx = 0,
    cz = 0;
  for (const q of t.pts) {
    cx += q[0] / n;
    cz += q[1] / n;
  }
  for (let i = 0; i < n; i++) {
    const a = t.pts[i],
      b = t.pts[(i + 1) % n],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > best[0]) best = [l, a, b];
  }
  const [l, a, b] = best,
    mx = (a[0] + b[0]) / 2,
    mz = (a[1] + b[1]) / 2;
  let nx = (b[1] - a[1]) / l,
    nz = -(b[0] - a[0]) / l;
  if (nx * (mx - cx) + nz * (mz - cz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  const txt = t.ref === 'T2' ? 'SÂN BAY QUỐC TẾ TÂN SƠN NHẤT' : 'TÂN SƠN NHẤT · ' + t.ref,
    W = Math.min(l * 0.8, t.ref === 'T2' ? 92 : 64);
  const tex = textTexture(txt, { w: 2048, h: 128, font: 'bold 104px "Segoe UI", Arial, sans-serif', color: '#ffffff' });
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(W, W / 16),
      patch(
        new THREE.MeshStandardMaterial({
          map: tex,
          color: 0x0f4a9a,
          emissive: 0xffffff,
          emissiveMap: tex,
          emissiveIntensity: 0.25,
          alphaTest: 0.4,
          transparent: false,
        }),
        { key: 'sign', night: 0, fEmissive: 'totalEmissiveRadiance *= .12+uNight*8.;' },
      ),
    );
    const off = s > 0 ? 5 : -5;
    if (s > 0) {
      m.position.set(mx + nx * off, h + 2.3, mz + nz * off);
      m.rotation.y = Math.atan2(nx, nz);
      g.add(m);
    }
  }
}

function controlTower(world, pos, L) {
  const g = new THREE.Group();
  if (!pos) return g;
  const conc = patch(new THREE.MeshStandardMaterial({ color: 0xd9d8d2, roughness: 0.8 })),
    glass = patch(new THREE.MeshStandardMaterial({ color: 0x16323a, roughness: 0.06, metalness: 0.2 }), {
      key: 'twg',
      fEmissive: 'totalEmissiveRadiance += uNight*vec3(.10,.16,.14);',
    });
  const H = 58,
    pts = [
      [7.2, 0],
      [6.6, 4],
      [5, 12],
      [4.4, 34],
      [4.8, H - 10],
      [7.4, H - 4],
      [9.4, H],
    ].map(([a, b]) => new THREE.Vector2(a, b));
  const add = (geo, m, y = 0) => {
    const q = new THREE.Mesh(geo, m);
    q.position.y = y;
    q.castShadow = q.receiveShadow = true;
    g.add(q);
    return q;
  };
  add(new THREE.LatheGeometry(pts, 20), conc);
  add(new THREE.CylinderGeometry(10.2, 9.6, 1.2, 20), conc, H + 0.6);
  add(new THREE.CylinderGeometry(9.8, 7.8, 4.6, 12, 1), glass, H + 3.5);
  add(new THREE.CylinderGeometry(10.4, 10.4, 0.9, 20), conc, H + 6.2);
  add(new THREE.CylinderGeometry(3.4, 4.6, 2.6, 16), conc, H + 7.9);
  add(new THREE.CylinderGeometry(0.12, 0.2, 9, 6), conc, H + 13.5);
  const ball = add(new THREE.SphereGeometry(2, 16, 12), conc, H + 10.6);
  ball.scale.y = 0.95;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * 6.283,
      f = add(new THREE.BoxGeometry(0.18, 4.9, 0.18), conc, H + 3.5);
    f.position.x = Math.cos(a) * 8.9;
    f.position.z = Math.sin(a) * 8.9;
    f.rotation.set(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4);
  }
  g.position.set(pos[0], 0, pos[1]);
  for (const a of [-8, 8]) for (const b of [-8, 8]) world.obstacles.mark(pos[0] + a, pos[1] + b, 72);
  L.add(pos[0], H + 18.5, pos[1], RED, 1.8, 4, 0, 0, 0.3);
  world.towerPos = new THREE.Vector3(pos[0], H + 4.2, pos[1]);
  return g;
}

const _m4 = new THREE.Matrix4(),
  _q4 = new THREE.Quaternion(),
  _e4 = new THREE.Euler(),
  _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3();
export function boxAt(w, h, d, x, y, z, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  return g.applyMatrix4(_m4.compose(_v1.set(x, y, z), _q4.setFromEuler(_e4.set(0, ry, 0)), _v2.set(1, 1, 1)));
}

function jetBridges(data) {
  const g = new THREE.Group(),
    tun = [],
    met = [],
    Y = 5.4;
  for (const b of data.bridges) {
    for (let i = 1; i < b.length; i++) {
      const [p, q] = [b[i - 1], b[i]],
        l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 0.5) continue;
      const ry = Math.atan2(q[0] - p[0], q[1] - p[1]);
      tun.push(boxAt(3.3, 2.9, l + 0.6, (p[0] + q[0]) / 2, Y, (p[1] + q[1]) / 2, ry));
      met.push(boxAt(3.6, 0.35, l + 0.8, (p[0] + q[0]) / 2, Y - 1.6, (p[1] + q[1]) / 2, ry));
    }
    const e = b.at(-1),
      p = b.at(-2),
      ry = Math.atan2(e[0] - p[0], e[1] - p[1]);
    tun.push(boxAt(4.4, 3.3, 3.6, e[0], Y, e[1], ry));
    const f = b[Math.max(0, b.length - 3)];
    for (const c of [[(e[0] + f[0]) / 2, (e[1] + f[1]) / 2], b[0]]) {
      met.push(boxAt(0.8, Y - 1.6, 0.8, c[0], (Y - 1.6) / 2, c[1], ry));
      met.push(boxAt(3, 0.9, 1.1, c[0], 0.45, c[1], ry));
    }
  }
  if (!tun.length) return g;
  const m1 = patch(new THREE.MeshStandardMaterial({ color: 0xdfe3e6, roughness: 0.45, metalness: 0.2 }), {
    key: 'jb',
    vPars: 'varying vec2 vR; varying vec3 vN2;',
    vBegin: 'vR = uv; vN2 = normal;',
    fPars: 'varying vec2 vR; varying vec3 vN2; float jw;',
    fColor:
      'jw = abs(vN2.y)<.5 ? step(.38,vR.y)*step(vR.y,.80) : 0.; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05,.09,.11), jw);',
    fRough: 'roughnessFactor = mix(.45,.08,jw);\n',
    fEmissive: 'totalEmissiveRadiance += jw*uNight*vec3(1.,.86,.6)*.55;',
  });
  for (const [l, m] of [
    [tun, m1],
    [met, patch(new THREE.MeshStandardMaterial({ color: 0x6f7a84, roughness: 0.5, metalness: 0.5 }))],
  ]) {
    const M = new THREE.Mesh(mergeGeometries(l), m);
    M.castShadow = M.receiveShadow = true;
    g.add(M);
  }
  return g;
}

/** Cột đèn, đài dẫn đường, ống gió, biển báo, xe phục vụ. */
function misc(world, data, L) {
  const g = new THREE.Group(),
    r = rng(17),
    metal = [],
    masts = [];
  // cột đèn pha: phía trước mũi các bến đỗ
  for (const s of data.stands) {
    const d = [Math.sin(s.hdg), -Math.cos(s.hdg)],
      x = s.x + d[0] * 16 + d[1] * 22,
      z = s.z + d[1] * 16 - d[0] * 22;
    if (masts.some((m) => Math.hypot(m[0] - x, m[1] - z) < 88)) continue;
    if (data.taxi.some((t) => t.pts.some((p, i) => i && segD(x, z, t.pts[i - 1], p) < 24))) continue;
    masts.push([x, z]);
    metal.push(boxAt(0.45, 25, 0.45, x, 12.5, z));
    metal.push(boxAt(4.5, 0.7, 0.8, x, 25, z, s.hdg));
    for (const k of [-1.6, -0.5, 0.5, 1.6]) L.add(x + Math.cos(s.hdg) * k, 25, z + Math.sin(s.hdg) * k, [1, 0.9, 0.7], 0.95, 5);
  }
  world.masts = masts;
  // đài LOC + GS
  const orange = [];
  for (const e of RUNWAY_ENDS) {
    const o = e.start,
      d = e.dir,
      rt = e.right;
    for (let c = -12; c <= 12; c += 2.4)
      orange.push(boxAt(0.12, 2.4, 1.6, o.x - d.x * 260 + rt.x * c, 1.5, o.z - d.z * 260 + rt.z * c, -e.course));
    const gx = e.thr.x + d.x * e.gsOffset + rt.x * 125 * (e.name.startsWith('07') === e.name.endsWith('L') ? 1 : -1) * -1,
      gz = e.thr.z + d.z * e.gsOffset + rt.z * 125 * (e.name.startsWith('07') === e.name.endsWith('L') ? 1 : -1) * -1;
    if (!world.paved(gx, gz)) {
      metal.push(boxAt(0.5, 15, 0.5, gx, 7.5, gz));
      orange.push(boxAt(3, 2.6, 3, gx + 4, 1.3, gz));
      L.add(gx, 15.3, gz, RED, 0.7, 4, 0, 0, r());
    }
    // hộp đèn PAPI
    for (let i = 0; i < 4; i++) {
      const c = -(RUNWAY_WIDTH / 2 + 15 + i * 9);
      orange.push(
        boxAt(
          1.3,
          0.7,
          1,
          e.thr.x + d.x * (e.gsOffset + 0.8) + rt.x * c,
          0.5,
          e.thr.z + d.z * (e.gsOffset + 0.8) + rt.z * c,
          -e.course,
        ),
      );
    }
  }
  // DVOR/DME TSN
  {
    const v = toLocal(10.8164, 106.646),
      c = new THREE.CylinderGeometry(14, 14, 0.4, 32).translate(v.x, 4, v.z);
    metal.push(c);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 6.283;
      orange.push(boxAt(0.5, 1.1, 0.5, v.x + Math.cos(a) * 12.5, 4.8, v.z + Math.sin(a) * 12.5));
    }
    for (const a of [-9, 9]) for (const b of [-9, 9]) metal.push(boxAt(0.4, 4, 0.4, v.x + a, 2, v.z + b));
    metal.push(boxAt(4, 3, 4, v.x, 5.6, v.z));
  }
  // ống gió
  for (const [x, z] of data.windsock.length ? data.windsock : [[0, -120]]) {
    metal.push(boxAt(0.15, 7, 0.15, x, 3.5, z));
    const sock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.5, 3.6, 10, 5, true).translate(0, -1.8, 0).rotateZ(Math.PI / 2),
      patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), {
        key: 'sock',
        vPars: 'varying float vS;',
        vBegin: 'vS = position.x;',
        fPars: 'varying float vS;',
        fColor: 'diffuseColor.rgb = fract(vS/1.44)<.5 ? vec3(.85,.22,.03) : vec3(.85);',
      }),
    );
    sock.position.set(x, 6.9, z);
    g.add(sock);
    world.windsock = sock;
  }
  // biển tên đường lăn
  const signs = new Map();
  for (const h of data.holds) {
    const d = { x: Math.sin(h.dir), z: -Math.cos(h.dir) };
    let rw = RUNWAYS[0],
      bd = 1e9;
    for (const q of RUNWAYS) {
      const cr = Math.abs(-(h.x - q.a.x) * q.dir.z + (h.z - q.a.z) * q.dir.x);
      if (cr < bd) {
        bd = cr;
        rw = q;
      }
    }
    // hướng nhìn ra xa đường băng
    const side = -(h.x - rw.a.x) * rw.dir.z + (h.z - rw.a.z) * rw.dir.x,
      nx = -rw.dir.z * Math.sign(side),
      nz = rw.dir.x * Math.sign(side);
    const key = rw.names.join('-') + '|' + h.ref;
    if (!signs.has(key)) {
      const [c, q] = canvas(512, 128);
      q.fillStyle = '#111';
      q.fillRect(0, 0, 150, 128);
      q.fillStyle = '#f5c400';
      q.font = 'bold 84px Arial';
      q.textAlign = 'center';
      q.textBaseline = 'middle';
      q.fillText(h.ref || 'S', 75, 68);
      q.fillStyle = '#b3120c';
      q.fillRect(150, 0, 362, 128);
      q.fillStyle = '#fff';
      q.font = 'bold 74px Arial';
      q.fillText(rw.names.join('-'), 331, 68);
      signs.set(
        key,
        patch(
          new THREE.MeshStandardMaterial({
            map: canvasTex(c),
            emissive: 0xffffff,
            emissiveMap: canvasTex(c),
            emissiveIntensity: 1,
          }),
          { key: 'tsign', night: 0, fEmissive: 'totalEmissiveRadiance *= uNight*.9+.04;' },
        ),
      );
    }
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 0.25), signs.get(key)),
        k = 19;
      m.position.set(h.x - d.z * s * k, 1, h.z + d.x * s * k);
      m.rotation.y = Math.atan2(nx, nz);
      m.castShadow = true;
      if (!world.paved(m.position.x, m.position.z)) g.add(m);
    }
  }
  const mk = (l, c, o = {}) => {
    const M = new THREE.Mesh(
      mergeGeometries(l),
      patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.3, ...o })),
    );
    M.castShadow = true;
    M.receiveShadow = true;
    g.add(M);
  };
  mk(metal, 0xaab0b4);
  mk(orange, 0xd8571a, { metalness: 0 });
  g.add(groundVehicles(world, data, r));
  return g;
}
const segD = (x, z, a, b) => {
  const dx = b[0] - a[0],
    dz = b[1] - a[1],
    l = dx * dx + dz * dz,
    t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
};

function groundVehicles(world, data, r) {
  const body = [],
    dark = [],
    white = [];
  const V = (list, s, u, v, w, h, d, y) => {
    const c = Math.cos(s.hdg),
      q = Math.sin(s.hdg);
    list.push(boxAt(w, h, d, s.x + c * u + q * -v, y, s.z + q * u - c * -v, -s.hdg));
  };
  for (const s of data.stands) {
    if (Math.hypot(s.x - world.homeStand.x, s.z - world.homeStand.z) < 45 || (s.kind !== 'gate' && r() < 0.5)) continue;
    // xe kéo hành lý + xe tải suất ăn + xe đẩy
    V(body, s, 9, 8, 1.8, 1.3, 3.2, 0.85);
    V(dark, s, 9, 7.2, 1.7, 0.9, 1.1, 1.9);
    for (let i = 0; i < 3; i++) {
      V(white, s, 9, 12.5 + i * 3.6, 1.6, 1.5, 2.6, 1.2);
      V(dark, s, 9, 12.5 + i * 3.6, 1.4, 0.25, 3.4, 0.4);
    }
    if (r() < 0.7) {
      V(white, s, 7.5, 1, 2.4, 2.6, 5.2, 2.4);
      V(body, s, 7.5, -3.2, 2.3, 1.9, 1.8, 1.35);
      V(dark, s, 7.5, 0, 2.1, 0.5, 7, 0.55);
    }
    if (r() < 0.6) {
      V(body, s, -10, 18, 2.2, 1.4, 5.5, 1);
      V(dark, s, -10, 15.6, 2, 0.8, 1.4, 2.0);
    }
  }
  const g = new THREE.Group();
  for (const [l, c] of [
    [body, 0xd2a01a],
    [dark, 0x1d2228],
    [white, 0xdfe2e4],
  ])
    if (l.length) {
      const m = new THREE.Mesh(mergeGeometries(l), patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 })));
      m.castShadow = m.receiveShadow = true;
      m.userData.maxDist = 4000;
      g.add(m);
    }
  return g;
}

/** Đèn đường thành phố (chỉ hiện ban đêm). */
export function streetLamps(lists, set) {
  const r = rng(88);
  lists.forEach((l, c) => {
    const step = [42, 40, 42, 48, 70][c],
      col = c === 4 ? [0.9, 0.92, 0.85] : [1, 0.72, 0.36];
    for (const p of l)
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1], p[i]],
          len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (c === 4 && Math.hypot(a[0], a[1]) > 9000) continue;
        for (let t = r() * step; t < len; t += step)
          set.add(
            a[0] + ((b[0] - a[0]) * t) / len,
            c === 4 ? 6 : 10,
            a[1] + ((b[1] - a[1]) * t) / len,
            col,
            c === 4 ? 0.34 : 0.62,
            5,
          );
      }
  });
}
