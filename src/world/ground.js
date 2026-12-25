import * as THREE from 'three';
import { patch, U, LIFT_VERT } from '../gfx/atmosphere.js';
import { canvas, canvasTex } from '../gfx/textures.js';
import country from '../data/country.json' with { type: 'json' };

// Các lớp mặt đất nằm sát nhau và vẽ chồng theo thứ tự, không ghi độ sâu nên không bao giờ bị z-fighting.
// Mặt đất phẳng: không xét độ sâu. Có đồi núi (U.uLift > 0): xét độ sâu với mặt đất để núi che được đường, sông ở phía sau.
export const ORDER = {
  base: -100,
  sea: -97,
  water: -96,
  roadMinor: -95,
  roadMajor: -94,
  apron: -80,
  shoulder: -79,
  taxi: -78,
  rwShoulder: -77,
  runway: -76,
  marks: -74,
  paint: -72,
  rubber: -70,
};

/** Biến vật liệu thành lớp phủ mặt đất. blend=true cho phép trong suốt. */
export function layer(mat, blend = false) {
  Object.defineProperty(mat, 'depthTest', { get: () => U.uLift.value > 0, set() {} });
  mat.depthWrite = false;
  mat.userData.layer = true;
  if (!mat.userData.patched)
    mat.onBeforeCompile = (s) => {
      s.uniforms.uLift = U.uLift;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uLift;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + LIFT_VERT);
    };
  if (blend) {
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.SrcAlphaFactor;
    mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    mat.blendEquation = THREE.AddEquation;
    mat.alphaTest = 0.004;
    mat.defines = { ...mat.defines };
  }
  return mat;
}

export const WET_ROUGH =
  'roughnessFactor = mix(roughnessFactor, .16, uWet*(.55+.45*smoothstep(.35,.62,texture2D(uDetail,lXZ/47.).g)));\n';
export const WET_COLOR = 'diffuseColor.rgb *= mix(1.,.55,uWet);\n';

/** Lưới phẳng dày ở gần camera, thưa ở xa; đi theo camera. */
function cameraGrid(half, n) {
  const pos = [],
    idx = [];
  const f = (i) => {
    const t = (i / n) * 2 - 1;
    return Math.sign(t) * Math.pow(Math.abs(t), 4) * half;
  };
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(f(i), 0, f(j));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i,
        b = a + 1,
        c = a + n + 1,
        d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  // bo tròn mép ngoài: nhìn từ trên cao, tấm vuông làm chân trời gãy góc
  for (let i = 0; i < pos.length; i += 3) {
    const r = Math.hypot(pos[i], pos[i + 2]);
    if (r > half) {
      pos[i] *= half / r;
      pos[i + 2] *= half / r;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(idx);
  return g;
}

/** Ảnh nền cả nước, dùng chung cho mọi sân bay; hiện ra ở ngoài vùng ảnh riêng của sân bay. */
export const COUNTRY = { tex: { value: null }, map: { value: new THREE.Vector4() }, on: { value: 0 }, box: country.box };
/** Khớp ảnh cả nước với gốc toạ độ hiện hành. off: vị trí sân bay của cảnh trong hệ đó. */
export function placeCountry(frame, off) {
  const { s, w, n, e } = country.box,
    a = frame.toLocal(s, w),
    b = frame.toLocal(n, e),
    kx = 1 / (b.x - a.x),
    kz = 1 / (b.z - a.z);
  COUNTRY.map.value.set(kx, kz, (off.x - a.x) * kx, (off.z - a.z) * kz);
}

/** Cách tô màu mặt đất, dùng chung cho tấm phẳng và địa hình có đồi núi. */
export function groundPatch(world, satNear, satFar) {
  const uniforms = {
    uNear: { value: satNear },
    uFar: { value: satFar },
    uDetail: world.detailU,
    uMask: { value: makeMask(world.airport) },
    uLand: { value: world.site.rec.landGain || 0 }, // làm sáng rừng nhìn từ xa, vì ảnh vệ tinh của rừng rất tối
    uCountry: COUNTRY.tex,
    uCountryMap: COUNTRY.map,
    uCountryOn: COUNTRY.on,
  };
  return {
    key: 'ground',
    height: '0.',
    uniforms,
    fPars: `uniform sampler2D uNear; uniform sampler2D uFar; uniform sampler2D uDetail; uniform sampler2D uMask; uniform sampler2D uCountry; uniform vec4 uCountryMap; uniform float uCountryOn; uniform float uLand; float gVeg; float gWater;
vec3 roofs(vec2 p, vec3 base, out float gap){ vec2 bl = floor(p/97.); float a = fract(sin(dot(bl,vec2(27.1,61.7)))*4375.)*1.2; float c = cos(a), s = sin(a); p = mat2(c,-s,s,c)*p; vec2 g = p/vec2(5.2,15.); g.x += floor(g.y)*.37; vec2 i = floor(g), f = fract(g); float r = fract(sin(dot(i,vec2(12.98,78.23)))*43758.5), r2 = fract(r*57.3); vec2 e = min(f,1.-f)*vec2(5.2,15.); gap = smoothstep(.25,.7,min(e.x,e.y*.7)); vec3 t = r<.34?vec3(1.02,1.,.96):r<.52?vec3(1.3,.74,.55):r<.64?vec3(.72,.95,1.25):r<.8?vec3(1.35):vec3(.62); return base*t*(.75+.4*r2); }`,
    fColor: /* glsl */ `
      vec2 un = vec2(lXZ.x/40960.+.5, .5-lXZ.y/40960.);
      vec2 uf = vec2(lXZ.x/204800.+.5, .5-lXZ.y/204800.);
      vec2 e = abs(un-.5)*2.; float kf = smoothstep(.93,.995,max(e.x,e.y));
      vec3 sn = texture2D(uNear,un).rgb, sf = texture2D(uFar,clamp(uf,.001,.999)).rgb;
      vec3 s = mix(sn,sf,kf);
      float wide = 0.;
      if(uCountryOn>.5){ vec2 ef = abs(uf-.5)*2.; wide = smoothstep(.9,.99,max(ef.x,ef.y)); s = mix(s, texture2D(uCountry,clamp(lXZ*uCountryMap.xy+uCountryMap.zw,.001,.999)).rgb, wide); }
      float dist = length(vWPos-cameraPosition);
      float gain = mix(uLand,2.4,wide)*smoothstep(-.05,.1,(2.*s.g-s.r-s.b)/(s.r+s.g+s.b+.001))*(1.-exp(-dist/5200.))*smoothstep(200.,8000.,cameraPosition.y-uBase.y)*smoothstep(.12,.02,s.g);
      s *= 1.+gain*vec3(.95,.9,.1);
      gVeg = smoothstep(.02,.2,(2.*s.g-s.r-s.b)/(s.r+s.g+s.b+.001));
      gWater = smoothstep(.05,.02,max(s.r,s.g))*smoothstep(-.02,.01,s.b-s.r);
      float near = exp(-dist/1500.), mid = exp(-dist/5200.);
      vec4 d0 = texture2D(uDetail,lXZ/3.1), d1 = texture2D(uDetail,lXZ/23.), d2 = texture2D(uDetail,lXZ.yx/170.);
      float det = mix(1., .62+.76*d1.r, .55*mid)*mix(1.,.7+.6*d2.g,.5*mid);
      vec3 grass = mix(vec3(.075,.115,.030),vec3(.185,.185,.075),d2.g*.75+d1.r*.35)*(.5+.6*d0.b+.45*d0.r);
      s = pow(s,vec3(.98))*1.06;
      s *= det;
      s = mix(s, mix(s,grass,.82), gVeg*near);
      float af = texture2D(uMask,vec2(lXZ.x/5200.+.5,.5-lXZ.y/5200.)).r;
      float urb = (1.-gVeg)*(1.-af)*(1.-gWater)*exp(-dist/5000.); if(urb>.02){ float gp; vec3 rf = roofs(lXZ,s*.86,gp); s = mix(s, mix(s*.38,rf,gp), urb*.85); }
      s = mix(s, s*(.72+.56*d0.r), (1.-gVeg)*near);
      s *= mix(vec3(1.),vec3(1.16,1.,.74),gVeg*.8);
      diffuseColor.rgb = s*mix(1.,.72,uWet);
    `,
    fRough: 'roughnessFactor = mix(1., .25, gWater*.8);\n',
  };
}

export function buildGround(world, satNear, satFar) {
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.9 }), groundPatch(world, satNear, satFar));
  mat.depthFunc = THREE.AlwaysDepth;
  const mesh = new THREE.Mesh(cameraGrid(180000, 72), mat);
  mesh.renderOrder = ORDER.base;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Mặt nạ ranh giới sân bay, 5200 m mỗi cạnh. */
function makeMask(ap) {
  const [c, g] = canvas(512),
    k = 512 / 5200;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.beginPath();
  (ap.boundary || []).forEach((q, i) => g[i ? 'lineTo' : 'moveTo']((q[0] + 2600) * k, (q[1] + 2600) * k));
  g.fill();
  return canvasTex(c, { srgb: false, aniso: 1 });
}

/** Dải băng dọc theo đường gấp khúc: thuộc tính uv = (ngang -1..1, dọc mét). */
export class RibbonBuilder {
  /** yAt(x, z): độ cao mặt đất; bỏ trống nếu mặt đất phẳng. */
  constructor(yAt = null) {
    this.yAt = yAt;
    this.pos = [];
    this.uv = [];
    this.ex = [];
    this.idx = [];
  }
  /** Chia nhỏ những đoạn đi qua chỗ dốc, để dải băng không chìm vào đất hay lơ lửng. */
  drape(pts) {
    const { yAt } = this,
      out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1],
        [bx, bz] = pts[i],
        n = Math.ceil(Math.hypot(bx - ax, bz - az) / 50),
        y0 = yAt(ax, az),
        y1 = yAt(bx, bz);
      let bent = false;
      for (let k = 1; k < n && !bent; k++) bent = Math.abs(yAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n) - y0 - ((y1 - y0) * k) / n) > 0.4;
      if (bent) for (let k = 1; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
      out.push(pts[i]);
    }
    return out;
  }
  add(pts, width, extra = 0) {
    const { yAt } = this;
    if (yAt && pts.length > 1) pts = this.drape(pts);
    const n = pts.length;
    if (n < 2) return;
    let along = 0;
    const base = this.pos.length / 3,
      hw = width / 2;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)],
        b = pts[i],
        c = pts[Math.min(n - 1, i + 1)];
      let d1x = b[0] - a[0],
        d1z = b[1] - a[1],
        d2x = c[0] - b[0],
        d2z = c[1] - b[1];
      const l1 = Math.hypot(d1x, d1z),
        l2 = Math.hypot(d2x, d2z);
      if (l1 > 1e-6) {
        d1x /= l1;
        d1z /= l1;
      }
      if (l2 > 1e-6) {
        d2x /= l2;
        d2z /= l2;
      }
      if (i === 0) {
        d1x = d2x;
        d1z = d2z;
      }
      if (i === n - 1) {
        d2x = d1x;
        d2z = d1z;
      }
      let tx = d1x + d2x,
        tz = d1z + d2z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      const k = hw / Math.max(0.5, tx * d1x + tz * d1z);
      along += l1;
      const lx = b[0] + tz * k,
        lz = b[1] - tx * k,
        rx = b[0] - tz * k,
        rz = b[1] + tx * k;
      this.pos.push(lx, yAt ? yAt(lx, lz) : 0, lz, rx, yAt ? yAt(rx, rz) : 0, rz);
      this.uv.push(-1, along, 1, along);
      this.ex.push(extra, extra);
      if (i) {
        const p = base + (i - 1) * 2;
        this.idx.push(p, p + 2, p + 1, p + 1, p + 2, p + 3);
      }
    }
  }
  build() {
    const g = new THREE.BufferGeometry(),
      n = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    const nr = new Float32Array(n * 3);
    for (let i = 1; i < nr.length; i += 3) nr[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aEx', new THREE.Float32BufferAttribute(this.ex, 1));
    g.setIndex(
      n > 65535
        ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1)
        : new THREE.BufferAttribute(new Uint16Array(this.idx), 1),
    );
    g.computeBoundingSphere();
    return g;
  }
}

const ROAD_W = [24, 18, 13, 9, 5.5];

export function buildRoads(world, city) {
  const group = new THREE.Group();
  const { roadHead, roadPts } = city;
  const major = new RibbonBuilder(world.yAt),
    tiles = new Map(),
    T = 3000;
  const lists = [[], [], [], [], []];
  let o = 0;
  for (let i = 0; i < roadHead.length; i += 3) {
    const c = roadHead[i],
      n = roadHead[i + 1],
      pts = [];
    for (let k = 0; k < n; k++, o += 2) pts.push([roadPts[o], roadPts[o + 1]]);
    lists[c].push(pts);
  }
  for (const p of lists[4]) {
    const k = Math.floor(p[0][0] / T) + ',' + Math.floor(p[0][1] / T);
    if (!tiles.has(k)) tiles.set(k, new RibbonBuilder(world.yAt));
    tiles.get(k).add(p, ROAD_W[4], 4);
  }
  for (let c = 3; c >= 0; c--) for (const p of lists[c]) major.add(p, ROAD_W[c], c);
  const mat = layer(
    patch(new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), {
      key: 'road',
      height: '0.',
      uniforms: { uDetail: world.detailU },
      vPars: 'attribute float aEx; varying vec2 vR; varying float vC;',
      vBegin: 'vR=uv; vC=aEx;',
      fPars: 'uniform sampler2D uDetail; varying vec2 vR; varying float vC;',
      fColor: /* glsl */ `
      vec4 dn = texture2D(uDetail,lXZ/9.), dm = texture2D(uDetail,lXZ/90.);
      float ds = length(vWPos-cameraPosition);
      vec3 asp = mix(vec3(.105,.105,.11),vec3(.17,.165,.16),step(3.5,vC))*(.72+.5*dn.r*exp(-ds/800.)+.35*(dm.g-.3));
      if(vC<3.5){
        float w = vC<.5?24.:vC<1.5?18.:vC<2.5?13.:9.; float x = vR.x*w*.5; float aa = fwidth(x)+.001;
        float ln = 0.;
        float lane = 3.4; float md = abs(fract(x/lane+.5)-.5)*lane;
        float dash = step(fract(vR.y/9.),.45);
        if(vC<2.5&&abs(x)>lane*.6&&abs(x)<w*.5-1.6) ln = (1.-smoothstep(.08,.08+aa,md))*dash;
        float cl = 1.-smoothstep(vC<1.5?.9:.1,(vC<1.5?.9:.1)+aa,abs(x));
        asp = mix(asp, vec3(.55), ln*.8*exp(-ds/2500.));
        if(vC<1.5) asp = mix(asp, vec3(.07,.11,.035)*(.7+.6*dn.r), cl); else asp = mix(asp, vec3(.5,.45,.2), cl*.7*exp(-ds/2000.));
        // xe cộ ban ngày: các đốm màu trôi theo làn
        float sgn = sign(x); float ly = vR.y*sgn-uTime*(9.-vC*1.5); float lx = floor(x/2.2);
        vec2 cell = vec2(lx, floor(ly/9.)+lx*7.3); float r = fract(sin(dot(cell,vec2(12.98,78.23)))*43758.5);
        vec2 f = vec2(fract(x/2.2)-.5, fract(ly/9.)-.5);
        float car = step(.48,r)*(1.-smoothstep(.28,.36,abs(f.x)))*(1.-smoothstep(.18,.22,abs(f.y)))*step(1.2,abs(x))*step(abs(x),w*.5-.6);
        vec3 cc = r>.9?vec3(.5,.04,.03):r>.78?vec3(.03,.1,.3):r>.64?vec3(.75):vec3(.04);
        asp = mix(asp, cc, car*exp(-ds/2600.)*(1.-uNight));
      }
      diffuseColor.rgb = asp*mix(1.,.6,uWet);`,
      fRough: 'roughnessFactor = mix(roughnessFactor,.2,uWet*.8);\n',
      fEmissive: /* glsl */ `
      if(uNight>.1&&vC<3.5){
        float w = vC<.5?24.:vC<1.5?18.:vC<2.5?13.:9.; float x = vR.x*w*.5, sgn = sign(x);
        float ly = vR.y*sgn-uTime*(11.-vC*1.5), lx = floor(x/2.6); vec2 cell = vec2(lx,floor(ly/26.)+lx*7.3);
        float r = fract(sin(dot(cell,vec2(12.98,78.23)))*43758.5); vec2 f = vec2((fract(x/2.6)-.5)*2.6, fract(ly/26.)*26.-13.);
        vec3 vd = normalize(vWPos-cameraPosition);
        float g = exp(-dot(f,f)*.35)*step(.35,r)*step(1.2,abs(x));
        float far = smoothstep(200.,2500.,length(vWPos-cameraPosition));
        totalEmissiveRadiance += uNight*g*(sgn>0.?vec3(1.,.9,.65):vec3(1.,.08,.03))*(1.4+far*5.);
      }`,
    }),
  );
  const M = new THREE.Mesh(major.build(), mat);
  M.renderOrder = ORDER.roadMajor;
  M.receiveShadow = true;
  M.frustumCulled = false;
  group.add(M);
  for (const rb of tiles.values()) {
    const m = new THREE.Mesh(rb.build(), mat);
    m.renderOrder = ORDER.roadMinor;
    m.receiveShadow = true;
    m.userData.maxDist = 9000;
    group.add(m);
  }
  world.roadLists = lists;
  return group;
}

export function buildWater(world, city, satNear) {
  return waterMesh(world, city.waterPts, city.waterIdx, 'water', ORDER.water, { uNear: { value: satNear } }, 'uniform sampler2D uNear;',
    `vec3 sw = texture2D(uNear,vec2(lXZ.x/40960.+.5,.5-lXZ.y/40960.)).rgb; diffuseColor.rgb = mix(vec3(.055,.062,.042), sw*.6, .35);`);
}
/** Mặt biển (sân bay ven biển): màu theo ảnh vệ tinh, nằm dưới lớp sông hồ. */
export function buildSea(world, city, satNear, satFar) {
  return waterMesh(world, city.seaPts || [], city.seaIdx, 'sea', ORDER.sea, { uNear: { value: satNear }, uFar: { value: satFar } },
    'uniform sampler2D uNear; uniform sampler2D uFar;',
    `vec2 un = vec2(lXZ.x/40960.+.5,.5-lXZ.y/40960.), e = abs(un-.5)*2.;
      vec3 sw = mix(texture2D(uNear,un).rgb, texture2D(uFar,vec2(lXZ.x/204800.+.5,.5-lXZ.y/204800.)).rgb, smoothstep(.93,.995,max(e.x,e.y)));
      diffuseColor.rgb = sw*.9;`);
}
function waterMesh(world, pts, index, key, order, uniforms, fPars, fColor) {
  const { yAt } = world,
    sea = key === 'sea' && yAt ? -world.site.elev : null; // biển ngang mực nước, sông hồ theo mặt đất
  const n = pts.length / 2;
  if (!n) return new THREE.Group();
  const pos = new Float32Array(n * 3),
    nr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = pts[i * 2];
    pos[i * 3 + 2] = pts[i * 2 + 1];
    if (yAt) pos[i * 3 + 1] = sea ?? yAt(pts[i * 2], pts[i * 2 + 1]);
    nr[i * 3 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  const mat = layer(
    patch(new THREE.MeshStandardMaterial({ roughness: 0.14, metalness: 0, side: THREE.DoubleSide }), {
      key,
      height: '0.',
      uniforms: { uDetail: world.detailU, ...uniforms },
      fPars: 'uniform sampler2D uDetail; ' + fPars,
      fColor,
      fRough: 'roughnessFactor = mix(.1,.34,smoothstep(300.,9000.,length(vWPos-cameraPosition)));\n',
      fNormal: /* glsl */ `{
      float dw = length(vWPos-cameraPosition); float k = .16*exp(-dw/5000.)+.035;
      vec2 a = texture2D(uDetail,lXZ/31.+uTime*.012).rg-.5, b = texture2D(uDetail,lXZ.yx/13.-uTime*.02).rg-.5;
      normal = normalize((viewMatrix*vec4(normalize(vec3((a.x+b.y)*k,1.,(a.y+b.x)*k)),0.)).xyz); }`,
    }),
  );
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = order;
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/** Bản đồ quầng sáng đèn đường về đêm (24 x 24 km). */
export function makeCityLightMap(lists) {
  const S = 2048,
    [c, g] = canvas(S);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const k = S / 24000,
    st = [
      [34, 'rgba(255,190,110,.34)', 9],
      [26, 'rgba(255,186,104,.3)', 7],
      [20, 'rgba(255,196,120,.26)', 6],
      [14, 'rgba(255,205,140,.22)', 5],
      [9, 'rgba(225,215,190,.10)', 3],
    ];
  lists.forEach((l, c) => {
    for (const [w, a] of [
      [st[c][0] * 2.4, 0.4],
      [st[c][0], 1],
    ]) {
      g.globalAlpha = a;
      g.strokeStyle = st[c][1];
      g.lineWidth = Math.max(1, w * k);
      g.beginPath();
      let n = 0;
      for (const p of l) {
        if (Math.abs(p[0][0]) > 13000 || Math.abs(p[0][1]) > 13000) continue;
        g.moveTo((p[0][0] + 12000) * k, (p[0][1] + 12000) * k);
        for (let i = 1; i < p.length; i++) g.lineTo((p[i][0] + 12000) * k, (p[i][1] + 12000) * k);
        if (++n % 400 === 0) {
          g.stroke();
          g.beginPath();
        }
      }
      g.stroke();
    }
  });
  return canvasTex(c, { aniso: 4 });
}
