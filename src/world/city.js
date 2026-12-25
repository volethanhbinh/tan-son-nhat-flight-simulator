import * as THREE from 'three';
import { patch } from '../gfx/atmosphere.js';
import { makeTreeTexture } from '../gfx/textures.js';
import { rng } from '../gfx/noise.js';

const TYPES = { Uint8Array, Int16Array, Uint16Array, Uint32Array, Float32Array };

/** Thành phố rỗng, cho sân bay chưa có dữ liệu nhà cửa. */
export const emptyCity = () => ({
  meta: { chunk: 640, bldChunks: [], houseChunks: [], treeChunks: [] },
  roadHead: new Uint8Array(),
  roadPts: new Int16Array(),
  bldHead: new Uint16Array(),
  bldPts: new Int16Array(),
  housePos: new Int16Array(),
  houseDim: new Uint8Array(),
  treePos: new Int16Array(),
  treeH: new Uint8Array(),
  waterPts: new Float32Array(),
  waterIdx: new Uint32Array(),
});

/** Tải và giải nén dữ liệu thành phố. */
export async function loadCity(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Không tải được dữ liệu thành phố');
  const raw = new Uint8Array(await res.arrayBuffer());
  onProgress?.();
  let buf = raw.buffer;
  if (raw[0] === 0x1f && raw[1] === 0x8b) {
    buf = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  const hl = new DataView(buf).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  const out = { meta };
  for (const [k, [t, off, len]] of Object.entries(meta.arrays))
    out[k] = new TYPES[t](buf, 4 + hl + off, len / TYPES[t].BYTES_PER_ELEMENT);
  return out;
}

// ---------- Vật liệu mặt tiền dùng chung cho nhà OSM, nhà ống, toà nhà ----------
const FACADE_PARS = /* glsl */ `
varying vec4 vB; varying vec3 vN; varying float vY; uniform sampler2D uDetail; // vY: độ cao so với chân nhà
float gGlass; float gWin; vec2 gId; float gAA;
float hh(float n){ return fract(sin(n*91.345)*47453.5453); }
float hh2(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
vec3 wallPal(float s){
  if(s<.22) return vec3(.52,.50,.46); if(s<.38) return vec3(.52,.44,.30); if(s<.5) return vec3(.33,.42,.47);
  if(s<.6) return vec3(.48,.33,.25); if(s<.72) return vec3(.36,.36,.34); if(s<.82) return vec3(.35,.45,.35); if(s<.9) return vec3(.49,.39,.39); return vec3(.25,.24,.22);
}
vec3 roofPal(float s){
  if(s<.3) return vec3(.30,.295,.28); if(s<.5) return vec3(.36,.16,.095); if(s<.62) return vec3(.24,.10,.07); if(s<.74) return vec3(.46,.46,.45); if(s<.84) return vec3(.11,.19,.30); if(s<.92) return vec3(.22,.20,.17); return vec3(.13,.24,.19);
}`;
const FACADE_COLOR = /* glsl */ `
  float s = vB.z, kind = vB.w, bh = vB.y, y = vY;
  #ifdef HOUSES
  float ux = abs(vB.x)-100.*step(100.,abs(vB.x)); float sub = floor(ux/4.6); s = fract(s+sub*.377);
  #endif
  float dist = length(vWPos-cameraPosition);
  gGlass = 0.; gWin = 0.; gId = vec2(0.); gAA = 1.;
  if(vN.y>.5){
    vec3 rc = kind>1.5&&kind<2.5 ? (hh(s*7.)<.45?vec3(.42,.44,.45):hh(s*7.)<.75?vec3(.12,.24,.40):vec3(.35,.17,.12)) : roofPal(hh(s*13.));
    if(bh>32.) rc = vec3(.32,.32,.31)*(.7+.5*hh(s*3.));
    vec4 n = texture2D(uDetail,lXZ/13.);
    rc *= .66+.5*n.g+.22*(n.r-.5)*exp(-dist/900.);
    #ifdef HOUSES
    float ed = abs(fract(ux/4.6)-.5)*2.; rc *= 1.-.45*smoothstep(.9,1.,ed)*(1.-smoothstep(.1,.5,fwidth(ux)*.2));
    #endif
    diffuseColor.rgb = rc;
  } else {
    bool tower = bh>34.; bool glassy = kind>.5&&kind<1.5&&(tower?hh(s*5.)<.72:hh(s*5.)<.25);
    float fh = tower?3.7:3.4, bay = kind>1.5&&kind<2.5 ? 6. : glassy ? 1.6 : 2.3+hh(s*2.)*1.6;
    vec2 w = vec2(vB.x/bay, y/fh); gId = floor(w); vec2 f = fract(w);
    vec2 aa = fwidth(w)+.0001; gAA = max(aa.x,aa.y);
    vec2 sz = glassy ? vec2(.46,.39) : kind>1.5&&kind<2.5 ? vec2(.35,.10) : vec2(.27+.1*hh(s*9.),.26+.06*hh(s*8.));
    vec2 q = abs(f-vec2(.5,.52));
    float wn = (1.-smoothstep(sz.x-aa.x*.6,sz.x+aa.x*.6,q.x))*(1.-smoothstep(sz.y-aa.y*.6,sz.y+aa.y*.6,q.y));
    float avg = 4.*sz.x*sz.y; wn = mix(wn, avg, smoothstep(.35,.9,gAA));
    if(vB.x<-.001) { wn = 0.; gAA = 9.; } // tường hông nhà ống: để trống
    vec3 wall = wallPal(hh(s*17.+.3))*(tower?1.02:1.)*(.86+.28*hh(s*23.));
    if(kind>1.5&&kind<2.5) wall = mix(vec3(.5,.51,.52),vec3(.28,.36,.46),step(.6,hh(s*4.)));
    float stain = texture2D(uDetail,vec2(vB.x,y)/vec2(11.,23.)).g; wall *= .72+.42*stain;
    wall *= mix(.62,1.,smoothstep(0.,5.,y)); // tối dần xuống chân tường
    // ban công / gờ sàn
    float slab = 1.-smoothstep(.05,.05+aa.y,min(f.y,1.-f.y)); wall = mix(wall, wall*1.28, slab*.6*(1.-smoothstep(.3,.8,aa.y)));
    vec3 glass = glassy ? mix(vec3(.045,.075,.095),vec3(.06,.09,.085),hh(s*3.)) : vec3(.05,.055,.06);
    diffuseColor.rgb = mix(wall, glass, wn);
    // biển hiệu tầng trệt
    if(!tower&&kind<.5&&y>2.9&&y<4.1&&vB.x>=0.){
      float k = floor(vB.x/4.5)+floor(s*900.); float hs = hh(k*.37);
      vec3 sc = hs<.25?vec3(.55,.05,.04):hs<.45?vec3(.05,.16,.42):hs<.6?vec3(.55,.36,.03):hs<.75?vec3(.04,.32,.14):diffuseColor.rgb;
      diffuseColor.rgb = mix(sc,diffuseColor.rgb,smoothstep(900.,2600.,dist));
    }
    gWin = wn; gGlass = wn*(glassy?1.:.7);
  }
  diffuseColor.rgb *= mix(1.,.8,uWet);
`;
const FACADE = {
  height: 'vY',
  fPars: FACADE_PARS,
  fColor: FACADE_COLOR,
  fRough: 'roughnessFactor = mix(.9,.13,gGlass); \n',
  fEmissive: /* glsl */ `
    if(uNight>.05&&vN.y<.5){
      float r = hh2(gId+floor(vB.z*777.)); float on = vB.w>1.5&&vB.w<2.5 ? .07 : vB.y>34. ? .30 : .20;
      float lit = step(1.-on,r); lit = mix(lit,on,smoothstep(.4,1.1,gAA));
      vec3 lc = mix(vec3(1.,.66,.30),vec3(.85,.93,1.),step(.68,hh2(gId*1.7+vB.z)))*(.45+.75*hh2(gId*3.1+vB.z*7.));
      totalEmissiveRadiance += uNight*lit*gWin*lc*.62;
    }`,
};

export function buildingMaterial(world) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), {
    key: 'bld',
    uniforms: { uDetail: world.detailU },
    ...FACADE,
    vPars: 'attribute vec4 aB; attribute float aY; varying vec4 vB; varying vec3 vN; varying float vY;',
    vBegin: 'vY = position.y-aY; vB = vec4(aB.x*.125, aB.y*.25, aB.z/65535., aB.w); vN = normal;',
  });
}

/** Gom nhiều khối nhà thành một hình học. */
export class BuildingBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.b = [];
    this.idx = [];
    this.y = [];
    this.maxH = 0;
  }
  /**
   * p: đa giác [[x,z]..] ngược chiều kim đồng hồ (diện tích dương theo hệ x,z). h: đỉnh, y0: đáy, tính từ chân nhà.
   * gy: độ cao mặt đất ở chân nhà.
   */
  add(p, h, kind, seed, y0 = 0, gy = 0) {
    const n = p.length,
      sd = (seed * 65535) | 0,
      H = Math.min(65535, h * 4);
    let u = 0;
    for (let i = 0; i < n; i++) {
      const a = p[i],
        b = p[(i + 1) % n],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        l = Math.hypot(dx, dz);
      if (l < 0.05) continue;
      const nx = (dz / l) * 127,
        nz = (-dx / l) * 127,
        k = this.pos.length / 3,
        u1 = u + l;
      this.pos.push(a[0], gy + y0, a[1], b[0], gy + y0, b[1], b[0], gy + h, b[1], a[0], gy + h, a[1]);
      this.y.push(gy, gy, gy, gy);
      const U0 = Math.min(65535, u * 8),
        U1 = Math.min(65535, u1 * 8);
      for (const uu of [U0, U1, U1, U0]) {
        this.nor.push(nx, 0, nz, 0);
        this.b.push(uu, H, sd, kind);
      }
      this.idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
      u = u1;
    }
    const k = this.pos.length / 3;
    for (const q of p) {
      this.pos.push(q[0], gy + h, q[1]);
      this.y.push(gy);
      this.nor.push(0, 127, 0, 0);
      this.b.push(0, H, sd, kind);
    }
    if (n === 4) this.idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    else {
      const v = p.map((q) => new THREE.Vector2(q[0], q[1]));
      for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
        const [a, b, c] = t,
          cr = (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
        if (cr > 0) this.idx.push(k + a, k + c, k + b);
        else this.idx.push(k + a, k + b, k + c);
      }
    }
    this.maxH = Math.max(this.maxH, h);
  }
  build() {
    const g = new THREE.BufferGeometry(),
      n = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nor), 4, true));
    g.setAttribute('aB', new THREE.BufferAttribute(new Uint16Array(this.b), 4, false));
    if (this.y.some((v) => v)) g.setAttribute('aY', new THREE.Float32BufferAttribute(this.y, 1)); // không có thì shader nhận 0
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/** Lưới chiều cao chướng ngại để kiểm tra va chạm. */
export class ObstacleGrid {
  constructor(half = 14000, cell = 28) {
    this.half = half;
    this.cell = cell;
    this.n = Math.ceil((half * 2) / cell);
    this.d = new Uint16Array(this.n * this.n);
  }
  mark(x, z, h) {
    const i = Math.floor((x + this.half) / this.cell),
      j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return;
    const k = j * this.n + i,
      v = Math.min(65535, h * 10);
    if (v > this.d[k]) this.d[k] = v;
  }
  poly(p, h) {
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (const q of p) {
      x0 = Math.min(x0, q[0]);
      x1 = Math.max(x1, q[0]);
      z0 = Math.min(z0, q[1]);
      z1 = Math.max(z1, q[1]);
    }
    this.mark((x0 + x1) / 2, (z0 + z1) / 2, h);
    if (x1 - x0 < this.cell && z1 - z0 < this.cell) return;
    for (let z = z0; z <= z1; z += this.cell * 0.7)
      for (let x = x0; x <= x1; x += this.cell * 0.7) {
        let c = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++)
          if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
        if (c) this.mark(x, z, h);
      }
  }
  at(x, z) {
    const i = Math.floor((x + this.half) / this.cell),
      j = Math.floor((z + this.half) / this.cell);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? 0 : this.d[j * this.n + i] / 10;
  }
}

const keyToXZ = (k, ch) => [((k % 128) - 64 + 0.5) * ch, (Math.floor(k / 128) - 64 + 0.5) * ch];

export async function buildCity(world, city, yieldFrame) {
  const group = new THREE.Group(),
    { meta } = city,
    CH = meta.chunk,
    obs = world.obstacles,
    { yAt } = world,
    r = rng(321);
  const mat = buildingMaterial(world);
  world.bldMat = mat;
  world.tallTops = [];
  // ---- Nhà theo bản đồ ----
  let off = 0,
    bi = 0;
  const nB = city.bldHead.length / 2,
    big = 2; // gộp 2x2 ô
  const builders = new Map();
  for (let c = 0; c < meta.bldChunks.length; c++) {
    const [key] = meta.bldChunks[c],
      end = c + 1 < meta.bldChunks.length ? meta.bldChunks[c + 1][1] : nB;
    const gx = Math.floor((key % 128) / big),
      gz = Math.floor(Math.floor(key / 128) / big),
      gk = gz * 128 + gx;
    if (!builders.has(gk)) builders.set(gk, new BuildingBuilder());
    const bb = builders.get(gk);
    for (; bi < end; bi++) {
      const hd = city.bldHead[bi * 2],
        n = hd & 255,
        kind = hd >> 8,
        h = city.bldHead[bi * 2 + 1] / 4,
        p = [];
      for (let k = 0; k < n; k++, off += 2) p.push([city.bldPts[off] / 2, city.bldPts[off + 1] / 2]);
      // chỗ dốc: nhà đứng ở độ cao trung bình, chân chôn tới góc thấp nhất
      let gy = 0,
        y0 = 0;
      if (yAt) {
        const ys = p.map((q) => yAt(q[0], q[1]));
        gy = ys.reduce((a, v) => a + v, 0) / n;
        y0 = Math.min(...ys) - gy;
      }
      bb.add(p, h, kind, r(), y0, gy);
      obs.poly(p, h);
      if (h > 85) world.tallTops.push([p[0][0], gy + h + 1.5, p[0][1]]);
      if (h > 40 && n < 12) {
        // khối kỹ thuật trên mái
        let cx = 0,
          cz = 0;
        for (const q of p) {
          cx += q[0] / n;
          cz += q[1] / n;
        }
        bb.add(
          p.map((q) => [cx + (q[0] - cx) * 0.45, cz + (q[1] - cz) * 0.45]),
          h + 4 + r() * 4,
          kind,
          r(),
          h,
          gy,
        );
      }
    }
    if (c % 60 === 0) await yieldFrame();
  }
  for (const bb of builders.values()) {
    const m = new THREE.Mesh(bb.build(), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.maxDist = bb.maxH > 60 ? 45000 : 13000;
    group.add(m);
  }
  await yieldFrame();
  group.add(landmarks(world, mat));

  // ---- Nhà ống (instancing) ----
  const full = houseGeometry(true),
    lite = houseGeometry(false);
  const hmat = patch(
    Object.assign(new THREE.MeshStandardMaterial({ roughness: 0.9 }), { defines: { STANDARD: '', HOUSES: 1 } }),
    {
      key: 'house',
      uniforms: { uDetail: world.detailU },
      ...FACADE,
      vPars: /* glsl */ `attribute vec2 iPos; attribute vec4 iDim; attribute float iY; attribute float aFace; varying vec4 vB; varying vec3 vN; varying float vY; float iSeed;
      float ih(float n){ return fract(sin(n)*43758.5453); }`,
      vNormal: /* glsl */ `
      float ang = iDim.x/256.*6.2831853; float ca = cos(ang), sa = sin(ang);
      objectNormal = vec3(objectNormal.x*ca-objectNormal.z*sa, objectNormal.y, objectNormal.x*sa+objectNormal.z*ca);`,
      vBegin: /* glsl */ `
      iSeed = ih(iPos.x*.0131+iPos.y*.0173);
      vec3 dm = vec3(iDim.y/6., iDim.w/4., iDim.z/6.);
      if(position.y>1.01){ float k = step(.42,iSeed); transformed.y = 1.+(transformed.y-1.)*k*2.5/max(dm.y,1.)*1.0; }
      transformed *= dm; vec3 lp = transformed;
      transformed = vec3(lp.x*ca-lp.z*sa+iPos.x*.5, lp.y+iY, lp.x*sa+lp.z*ca+iPos.y*.5); vY = lp.y;
      vB = vec4(aFace>1.5 ? -1.-(lp.x+dm.x*.5)*0. : lp.x+dm.x*.5, dm.y, iSeed, 0.);
      vN = objectNormal;`,
    },
  );
  /** Độ cao mặt đất dưới từng vật, kèm khoảng độ cao để đặt khối bao; phẳng thì bỏ qua cho nhẹ. */
  const heights = (pts, a, b, dip) => {
    if (!yAt) return null;
    const y = new Float32Array(b - a);
    let lo = 1e9,
      hi = -1e9;
    for (let i = a; i < b; i++) {
      const x = pts[i * 2] / 2,
        z = pts[i * 2 + 1] / 2,
        v = Math.min(yAt(x, z), yAt(x + dip, z + dip), yAt(x - dip, z - dip), yAt(x - dip, z + dip), yAt(x + dip, z - dip));
      y[i - a] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return lo === 0 && hi === 0 ? null : { at: new THREE.InstancedBufferAttribute(y, 1), mid: (lo + hi) / 2, half: (hi - lo) / 2 };
  };
  world.houseLod = [];
  const HC = meta.houseChunks,
    nH = city.housePos.length / 2;
  for (let c = 0; c < HC.length; c++) {
    const [key, a] = HC[c],
      b = c + 1 < HC.length ? HC[c + 1][1] : nH,
      [cx, cz] = keyToXZ(key, CH);
    const ip = new THREE.InstancedBufferAttribute(city.housePos.slice(a * 2, b * 2), 2),
      id = new THREE.InstancedBufferAttribute(city.houseDim.slice(a * 4, b * 4), 4),
      iy = heights(city.housePos, a, b, 4);
    const mk = (base) => {
      const g = new THREE.InstancedBufferGeometry();
      for (const k of ['position', 'normal', 'aFace']) g.setAttribute(k, base.getAttribute(k));
      g.setIndex(base.index);
      g.setAttribute('iPos', ip);
      g.setAttribute('iDim', id);
      if (iy) g.setAttribute('iY', iy.at);
      g.instanceCount = b - a;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 8 + (iy?.mid || 0), cz), CH * 0.76 + (iy?.half || 0));
      const m = new THREE.Mesh(g, hmat);
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    world.houseLod.push({ cx, cz, near: mk(full), far: mk(lite) });
    for (let i = a; i < b; i++) obs.mark(city.housePos[i * 2] / 2, city.housePos[i * 2 + 1] / 2, city.houseDim[i * 4 + 3] / 4);
    if (c % 80 === 0) await yieldFrame();
  }

  // ---- Cây ----
  const tg = treeGeometry(),
    tmap = makeTreeTexture();
  const tmat = patch(
    new THREE.MeshStandardMaterial({ map: tmap, alphaTest: 0.42, roughness: 1, side: THREE.DoubleSide, envMapIntensity: 1.1 }),
    {
      key: 'tree',
      height: 'vY',
      vPars: 'attribute vec2 iPos; attribute float iH; attribute float iY; varying float vY;',
      fPars: 'varying float vY;',
      vNormal: 'objectNormal = normalize(vec3(position.x*.25, .8+position.y*.4, position.z*.25));',
      vBegin: /* glsl */ `
      float sd = fract(sin(iPos.x*.0127+iPos.y*.0311)*43758.5); float h = iH/8.; float an = sd*6.28; float c = cos(an), s = sin(an);
      vec3 lp = vec3(position.x*(1.05+.4*sd), position.y, position.z*(1.05+.4*sd))*h;
      float palm = step(.86,sd);
      lp.xz += sin(uTimeV*1.6+sd*40.+position.y*2.)*.018*position.y*h;
      transformed = vec3(lp.x*c-lp.z*s+iPos.x*.5, lp.y+iY, lp.x*s+lp.z*c+iPos.y*.5); vY = lp.y;
      vMapUv = vec2(uv.x*.5+palm*.5, uv.y);`,
      uniforms: { uTimeV: world.timeU },
      fColor:
        'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.78)*vec3(.80,.72,.62)*mix(1.,.75,uWet); if(dot(diffuseColor.rgb,vec3(1.))<.001) discard;',
    },
  );
  const obc = tmat.onBeforeCompile;
  tmat.onBeforeCompile = (s, rr) => {
    obc(s, rr);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', 'uniform float uTimeV;\n#include <common>')
      .replace('#include <uv_vertex>', '');
  };
  world.treeMat = tmat;
  world.treeLod = [];
  const TC = meta.treeChunks,
    nT = city.treeH.length;
  for (let c = 0; c < TC.length; c++) {
    const [key, a] = TC[c],
      b = c + 1 < TC.length ? TC[c + 1][1] : nT,
      [cx, cz] = keyToXZ(key, CH);
    const g = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, tg.getAttribute(k));
    g.setIndex(tg.index);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(city.treePos.slice(a * 2, b * 2), 2));
    g.setAttribute('iH', new THREE.InstancedBufferAttribute(city.treeH.slice(a, b), 1));
    const iy = heights(city.treePos, a, b, 1);
    if (iy) g.setAttribute('iY', iy.at);
    g.instanceCount = b - a;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 6 + (iy?.mid || 0), cz), CH * 0.76 + (iy?.half || 0));
    const m = new THREE.Mesh(g, tmat);
    m.receiveShadow = true;
    group.add(m);
    world.treeLod.push({ cx, cz, m });
  }
  return group;
}

/** Khối hộp đơn vị (không đáy), tuỳ chọn thêm tum cầu thang trên mái. aFace: 1 mặt tiền, 2 hông, 0 mái. */
function houseGeometry(tum) {
  const pos = [],
    nor = [],
    face = [],
    idx = [];
  const box = (x0, x1, y0, y1, z0, z1, plain) => {
    const q = (v, n, f) => {
      const k = pos.length / 3;
      for (const p of v) {
        pos.push(...p);
        nor.push(...n);
        face.push(f);
      }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    q(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
      plain ? 2 : 1,
    );
    q(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      [0, 0, -1],
      plain ? 2 : 1,
    );
    q(
      [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      [1, 0, 0],
      2,
    );
    q(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-1, 0, 0],
      2,
    );
    q(
      [
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
        [x0, y1, z0],
      ],
      [0, 1, 0],
      0,
    );
  };
  box(-0.5, 0.5, 0, 1, -0.5, 0.5, false);
  if (tum) box(-0.42, 0.3, 1, 2, -0.22, 0.16, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  g.setIndex(idx);
  return g;
}

function treeGeometry() {
  const pos = [],
    nor = [],
    uv = [],
    idx = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI,
      c = Math.cos(a) * 0.5,
      s = Math.sin(a) * 0.5,
      k = pos.length / 3;
    pos.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let j = 0; j < 4; j++) nor.push(0, 1, 0);
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Các toà nhà dựng riêng, đặt theo mục landmarks trong hồ sơ sân bay. */
function landmarks(world, mat) {
  const g = new THREE.Group(),
    steel = patch(new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: 0.7, roughness: 0.35 }));
  for (const l of world.site.rec.landmarks || []) {
    const { x, z } = world.local.frame.toLocal(l.lat, l.lon);
    MODELS[l.model]?.(world, g, x, z, mat, steel);
  }
  return g;
}
const MODELS = {
  // bó các ống vuông cao dần vào giữa
  landmark81(world, g, x, z, mat, steel) {
    const bb = new BuildingBuilder(),
      s = 11.5;
    const H = [
      [120, 190, 240, 190, 120],
      [190, 290, 338, 290, 190],
      [240, 338, 392, 338, 240],
      [190, 290, 338, 290, 190],
      [120, 190, 240, 190, 120],
    ];
    const rot = 0.3,
      c = Math.cos(rot),
      q = Math.sin(rot);
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++) {
        const h = H[i][j] + ((i * 3 + j * 5) % 4) * 6,
          u0 = (i - 2.5) * s + 0.25,
          v0 = (j - 2.5) * s + 0.25,
          d = s - 0.5;
        const P = [
          [u0, v0],
          [u0 + d, v0],
          [u0 + d, v0 + d],
          [u0, v0 + d],
        ].map(([a, b]) => [x + a * c - b * q, z + a * q + b * c]);
        bb.add(P, h, 1, 0.117);
      }
    const m = new THREE.Mesh(bb.build(), mat);
    m.castShadow = m.receiveShadow = true;
    m.userData.maxDist = 70000;
    g.add(m);
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 4.2, 66, 8), steel);
    sp.position.set(x, 395 + 33, z);
    sp.userData.maxDist = 30000;
    g.add(sp);
    for (let a = -24; a <= 24; a += 12) for (let b = -24; b <= 24; b += 12) world.obstacles.mark(x + a, z + b, 390);
    world.tallTops.push([x, 461, z], [x + 24, 250, z], [x - 24, 250, z]);
  },
  // nụ sen, sàn trực thăng tầng 52
  bitexco(world, g, x, z, mat, steel) {
    const N = 28,
      M = 40,
      H = 258;
    const pos = [],
      nor = [],
      b = [],
      idx = [];
    for (let j = 0; j <= M; j++) {
      const t = j / M,
        k = 0.82 + 0.36 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) - 0.62 * t ** 3,
        rx = 24 * k,
        rz = 17 * k;
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * Math.PI * 2,
          e = 1 + 0.06 * Math.cos(a * 2);
        pos.push(x + Math.cos(a) * rx * e, t * H, z + Math.sin(a) * rz * e);
        nor.push(Math.cos(a) * 120, 10, Math.sin(a) * 120, 0);
        b.push((i / N) * 130 * 8, H * 4, 0.117 * 65535, 1);
        if (j < M && i < N) {
          const p = j * (N + 1) + i;
          idx.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(nor), 4, true));
    geo.setAttribute('aB', new THREE.BufferAttribute(new Uint16Array(b), 4));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    m.userData.maxDist = 60000;
    g.add(m);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(13, 10, 2.4, 28), steel);
    pad.position.set(x + 27, 191, z);
    pad.userData.maxDist = 20000;
    g.add(pad);
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1.6, 14, 8), steel);
    sp.position.set(x, 262, z);
    sp.userData.maxDist = 15000;
    g.add(sp);
    for (const a of [-16, 0, 16]) for (const c of [-10, 0, 10]) world.obstacles.mark(x + a, z + c, 258);
    world.tallTops.push([x, 270, z]);
  },
};
