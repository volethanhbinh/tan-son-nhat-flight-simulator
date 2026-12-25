import * as THREE from 'three';
import { patch, U } from '../gfx/atmosphere.js';
import { ORDER, groundPatch } from './ground.js';
import { DEM_BOX, DEM_CELL, EDGE } from './terrain.js';

// Vẽ mặt đất có đồi núi. Mặt đất chia thành các ô vuông, càng xa camera ô càng lớn (kiểu CDLOD);
// đỉnh lấy độ cao từ ảnh số nguyên, chuyển mức bằng cách trượt dần các đỉnh lẻ nên không hở mép và không giật.
// Ở ô mịn nhất, đỉnh nằm đúng điểm của lưới độ cao, khớp với mặt đất mà vật lý dùng (terrain.js).

const HALF = 180000, // bán kính vẽ, bằng tấm phẳng
  REACH = 3.4, // tầm của một mức, tính theo cạnh ô: đủ để ô kề nhau chỉ lệch một mức và trượt xong trước mép
  MAX = 2400; // số ô vẽ tối đa một khung hình

/** Lưới n x n ô, đỉnh là số nguyên. Đường chéo giống sampleDem. */
function patchGeometry(n) {
  const pos = [],
    idx = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(i, 0, j);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i,
        c = a + n + 1;
      idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  a.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iNode', a);
  g.instanceCount = 0;
  return g;
}

const heightTex = ({ w, h, d }) => {
  const t = new THREE.DataTexture(d, w, h, THREE.RedIntegerFormat, THREE.ShortType);
  t.internalFormat = 'R16I';
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
};
/** Pháp tuyến (x, z) của từng điểm lưới, mỗi số một byte; cx(j), cz: cạnh ô tính bằng mét. */
function normals({ w, h, d }, cx, cz) {
  const b = new Uint8Array(w * h * 2);
  for (let j = 0, i = 0; j < h; j++) {
    const kx = 0.05 / cx(j),
      kz = 0.05 / cz,
      up = j ? w : 0,
      dn = j < h - 1 ? w : 0;
    for (let k = 0; k < w; k++, i++) {
      const x = (d[i - (k ? 1 : 0)] - d[i + (k < w - 1 ? 1 : 0)]) * kx,
        z = (d[i - up] - d[i + dn]) * kz,
        l = 127 / Math.sqrt(x * x + 1 + z * z);
      b[i * 2] = Math.round(x * l) + 128;
      b[i * 2 + 1] = Math.round(z * l) + 128;
    }
  }
  return { w, h, b };
}
/** Hai ảnh pháp tuyến (quanh sân bay, cả nước) xếp thành hai lớp của một ảnh, để shader chỉ tốn một chỗ trong 16 ảnh tối đa. */
function normalStack(...layers) {
  const w = Math.max(...layers.map((l) => l.w)),
    h = Math.max(...layers.map((l) => l.h)),
    b = new Uint8Array(w * h * 2 * layers.length);
  layers.forEach((l, k) => {
    // phần thừa lặp lại mép, cho khỏi lem màu khi thu nhỏ
    for (let j = 0; j < h; j++) {
      const o = (k * h + j) * w * 2,
        q = Math.min(j, l.h - 1) * l.w * 2;
      b.set(l.b.subarray(q, q + l.w * 2), o);
      for (let i = l.w; i < w; i++) {
        b[o + i * 2] = l.b[q + l.w * 2 - 2];
        b[o + i * 2 + 1] = l.b[q + l.w * 2 - 1];
      }
    }
  });
  const t = new THREE.DataArrayTexture(b, w, h, layers.length);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
}

/** Ảnh của lưới cả nước, dùng chung cho mọi cảnh. */
const WIDE = { h: { value: null }, n: null, grid: null };
function wideTextures(grid) {
  if (WIDE.grid === grid) return;
  WIDE.grid = grid;
  WIDE.h.value?.dispose();
  const g = grid || { w: 2, h: 2, d: new Int16Array(4) },
    { s, w, n, e } = DEM_BOX,
    dLat = (n - s) / g.h,
    dLon = (e - w) / g.w;
  WIDE.h.value = heightTex(g);
  WIDE.n = normals(g, (j) => dLon * 111320 * Math.cos(((n - (j + 0.5) * dLat) * Math.PI) / 180), dLat * 110600);
}
export const isWideTexture = (t) => t === WIDE.h.value;

const PARS = /* glsl */ `
uniform vec4 uNearH; uniform vec4 uWideM; uniform float uElev;
float edgeOf(vec2 p){ vec2 e = abs(vec2(p.x*uNearH.y,p.y))/uNearH.z; return uNearH.x*(1.-smoothstep(${EDGE[0].toFixed(3)},${EDGE[1].toFixed(3)},max(e.x,e.y))); }`;

export class Relief {
  constructor(world, satNear, satFar) {
    this.world = world;
    const { terrain, site } = world,
      near = terrain.near.get(site.icao) || null,
      g = near || { w: 2, h: 2, d: new Int16Array(4), half: DEM_CELL };
    wideTextures(terrain.country);
    const base = groundPatch(world, satNear, satFar);
    this.own = [heightTex(g)];
    this.nNear = normals(g, () => DEM_CELL, DEM_CELL);
    this.u = {
      uHNear: { value: this.own[0] },
      uNorm: { value: null },
      uNSize: { value: new THREE.Vector2() },
      uHWide: WIDE.h,
      uNearH: { value: new THREE.Vector4(near ? 1 : 0, 1, g.half, 1 / DEM_CELL) },
      uWideM: { value: new THREE.Vector4() },
      uElev: { value: site.elev },
      uEye: { value: new THREE.Vector3() },
    };
    this.mat = patch(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.9 }), {
      ...base,
      key: 'relief',
      uniforms: { ...base.uniforms, ...this.u },
      vPars: /* glsl */ `attribute vec4 iNode; uniform highp isampler2D uHNear; uniform highp isampler2D uHWide; uniform vec3 uEye; ${PARS}
float dem(highp isampler2D t, vec2 p){
  ivec2 n = textureSize(t,0); p = clamp(p, vec2(0.), vec2(n)-1.001); ivec2 i = ivec2(p); vec2 f = p-vec2(i);
  float b = float(texelFetch(t,i+ivec2(1,0),0).r), c = float(texelFetch(t,i+ivec2(0,1),0).r);
  if(f.x+f.y<=1.){ float a = float(texelFetch(t,i,0).r); return a+(b-a)*f.x+(c-a)*f.y; }
  float d = float(texelFetch(t,i+ivec2(1),0).r); return d+(c-d)*(1.-f.x)+(b-d)*(1.-f.y);
}
float ground(vec2 p){
  float w = edgeOf(p), h = 0.;
  if(w<1.) h = dem(uHWide, p*uWideM.xy+uWideM.zw)*(1.-w);
  if(w>0.) h += dem(uHNear, (vec2(p.x*uNearH.y,p.y)+uNearH.z)*uNearH.w)*w;
  return h*.1-uElev;
}`,
      vBegin: /* glsl */ `{
      vec2 g = position.xz, p = iNode.xy+g*iNode.z; float D = sqrt(dot(p-uEye.xy,p-uEye.xy)+uEye.z);
      g -= mod(g,2.)*clamp((D/iNode.w-.72)/.26,0.,1.); p = iNode.xy+g*iNode.z;
      float r = length(p-uEye.xy); if(r>${HALF}.) p = uEye.xy+(p-uEye.xy)*(${HALF}./r); // bo tròn chân trời
      transformed = vec3(p.x, ground(p), p.y); }`,
      fPars: base.fPars + `\nuniform highp sampler2DArray uNorm; uniform vec2 uNSize; ${PARS}`,
      fNormal: /* glsl */ `{
      float w = edgeOf(lXZ); vec2 a = texture(uNorm,vec3((lXZ*uWideM.xy+uWideM.zw+.5)/uNSize,1.)).rg;
      vec2 b = texture(uNorm,vec3(((vec2(lXZ.x*uNearH.y,lXZ.y)+uNearH.z)*uNearH.w+.5)/uNSize,0.)).rg;
      vec2 n = (mix(a,b,w)*255.-128.)/127.; normal = normalize((viewMatrix*vec4(n.x,sqrt(max(.01,1.-dot(n,n))),n.y,0.)).xyz); }`,
    });
    this.stack();
    this.group = new THREE.Group();
    this.box = new THREE.Box3();
    this.frustum = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.setDetail(16);
  }
  /** n: số ô mỗi cạnh của một mảnh (8 máy yếu, 12 vừa, 16 cao). */
  setDetail(n) {
    if (this.n === n) return;
    this.n = n;
    for (const m of this.group.children) m.geometry.dispose();
    this.group.clear();
    // mảnh đủ cỡ, và mảnh một phần tư cho phần rìa còn lại của ô cha
    this.parts = [n, n / 2].map((k) => {
      const m = new THREE.Mesh(patchGeometry(k), this.mat);
      m.renderOrder = ORDER.base;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    });
    this.leaf = n * DEM_CELL;
    this.top = 0;
    while (this.leaf * 2 ** this.top < 80000) this.top++;
  }
  /** Dựng lại ảnh pháp tuyến khi lưới cả nước vừa tải xong. */
  stack() {
    if (this.nWide === WIDE.n) return;
    this.nWide = WIDE.n;
    this.u.uNorm.value?.dispose();
    const t = (this.u.uNorm.value = normalStack(this.nNear, WIDE.n));
    this.u.uNSize.value.set(t.image.width, t.image.height);
  }
  /** Khớp lưới cả nước với gốc toạ độ hiện hành. */
  relocate() {
    const { terrain, site } = this.world,
      m = terrain.map,
      { off } = site;
    wideTextures(terrain.country);
    this.stack();
    // chưa có lưới cả nước: mọi điểm ngoài vùng sân bay lấy từ ảnh 2 x 2 toàn số 0
    this.u.uWideM.value.set(m.kx, m.kz, off.x * m.kx + m.ox, off.z * m.kz + m.oz);
    this.u.uNearH.value.y = site.frame.kx / terrain.frame.kx;
  }
  /** Chọn các mảnh cần vẽ. cam: camera; x, z: vị trí của nó theo hệ sân bay. */
  update(cam, x, z) {
    const { off } = this.world.site,
      agl = Math.max(0, cam.position.y - this.world.terrain.heightAt(cam.position.x, cam.position.z)),
      H2 = agl * agl;
    this.u.uEye.value.set(x, z, H2);
    this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const arr = this.parts.map((m) => m.geometry.attributes.iNode.array),
      cnt = [0, 0],
      { leaf, n, box, frustum } = this,
      lo = -60 - this.world.site.elev + off.y,
      hi = 3300 + off.y;
    const dist2 = (a, b, s) => {
      const dx = Math.max(a - x, x - a - s, 0),
        dz = Math.max(b - z, z - b - s, 0);
      return dx * dx + dz * dz;
    };
    const seen = (a, b, s) => {
      box.min.set(a + off.x, lo, b + off.z);
      box.max.set(a + s + off.x, hi, b + s + off.z);
      return frustum.intersectsBox(box);
    };
    const add = (k, a, b, l) => {
      if (cnt[k] >= MAX) return;
      const o = cnt[k]++ * 4,
        s = leaf * 2 ** l;
      arr[k][o] = a;
      arr[k][o + 1] = b;
      arr[k][o + 2] = s / n;
      arr[k][o + 3] = s * REACH;
    };
    /** false: ô nằm ngoài tầm của mức l, ô cha phải tự vẽ phần này. */
    const visit = (a, b, l) => {
      const s = leaf * 2 ** l,
        d2 = dist2(a, b, s) + H2;
      if (d2 > (s * REACH) ** 2) return false;
      if (!seen(a, b, s)) return true;
      const h = s / 2;
      if (!l || d2 > (h * REACH) ** 2) return add(0, a, b, l), true;
      for (const [u, v] of [
        [a, b],
        [a + h, b],
        [a, b + h],
        [a + h, b + h],
      ])
        if (!visit(u, v, l - 1) && seen(u, v, h)) add(1, u, v, l);
      return true;
    };
    const S = leaf * 2 ** this.top,
      i0 = Math.floor((x - HALF) / S),
      i1 = Math.floor((x + HALF) / S),
      j0 = Math.floor((z - HALF) / S),
      j1 = Math.floor((z + HALF) / S);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) if (dist2(i * S, j * S, S) < HALF * HALF && !visit(i * S, j * S, this.top) && seen(i * S, j * S, S)) add(0, i * S, j * S, this.top);
    this.parts.forEach((m, k) => {
      const at = m.geometry.attributes.iNode;
      m.geometry.instanceCount = cnt[k];
      m.visible = cnt[k] > 0;
      at.clearUpdateRanges();
      at.addUpdateRange(0, cnt[k] * 4);
      at.needsUpdate = true;
    });
    this.tris = cnt[0] * n * n * 2 + (cnt[1] * n * n) / 2;
  }
  dispose() {
    for (const m of this.group.children) m.geometry.dispose();
    this.mat.dispose();
    for (const t of this.own) t.dispose();
    this.u.uNorm.value.dispose();
  }
}

/** Bật hay tắt cách vẽ có đồi núi cho mọi lớp phủ mặt đất. */
export function setReliefMode(on) {
  U.uLift.value = on ? 0.01 : 0;
}
