import * as THREE from 'three';
import { patch } from '../gfx/atmosphere.js';
import { ORDER, COUNTRY, layer } from './ground.js';

// Vẽ các hồ lớn của cả nước. Hồ và sông quanh sân bay đang hiện đã có trong cảnh của sân bay, vẽ đè lên lớp này.

const SHOW = 170000, // xa hơn thì không vẽ
  K = 111320;

export class Lakes {
  /** water: Water đã có dữ liệu cả nước; detail: { value: ảnh vân } */
  constructor(water, detail) {
    this.water = water;
    this.group = new THREE.Group();
    this.mat = layer(
      patch(new THREE.MeshStandardMaterial({ roughness: 0.14, metalness: 0, side: THREE.DoubleSide }), {
        key: 'lake',
        height: '0.',
        uniforms: { uDetail: detail, uCountry: COUNTRY.tex, uCountryMap: COUNTRY.map, uCountryOn: COUNTRY.on },
        fPars: 'uniform sampler2D uDetail; uniform sampler2D uCountry; uniform vec4 uCountryMap; uniform float uCountryOn;',
        fColor: `vec3 sw = vec3(.035,.06,.05); if(uCountryOn>.5) sw = mix(sw, texture2D(uCountry,clamp(lXZ*uCountryMap.xy+uCountryMap.zw,.001,.999)).rgb, .6); diffuseColor.rgb = sw;`,
        fRough: 'roughnessFactor = mix(.1,.34,smoothstep(300.,9000.,length(vWPos-cameraPosition)));\n',
        fNormal: /* glsl */ `{
        float dw = length(vWPos-cameraPosition); float k = .12*exp(-dw/5000.)+.03;
        vec2 a = texture2D(uDetail,lXZ/31.+uTime*.01).rg-.5, b = texture2D(uDetail,lXZ.yx/13.-uTime*.016).rg-.5;
        normal = normalize((viewMatrix*vec4(normalize(vec3((a.x+b.y)*k,1.,(a.y+b.x)*k)),0.)).xyz); }`,
      }),
    );
    this.list = water.country.lakes.map((l) => ({ l, lon: (l.box.w + l.box.e) / 2, lat: (l.box.s + l.box.n) / 2, mesh: null }));
  }
  build(o) {
    const n = o.l.rings.reduce((a, r) => a + r.length / 2, 0),
      pos = new Float32Array(n * 3),
      nr = new Float32Array(n * 3);
    let i = 0;
    for (const r of o.l.rings)
      for (let k = 0; k < r.length; k += 2, i++) {
        pos[i * 3] = (r[k] - o.lon) * K; // co lại theo phép chiếu hiện hành ở place()
        pos[i * 3 + 2] = (o.lat - r[k + 1]) * K;
        nr[i * 3 + 1] = 1;
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(o.l.tris), 1));
    g.computeBoundingSphere();
    o.mesh = new THREE.Mesh(g, this.mat);
    o.mesh.renderOrder = ORDER.sea - 0.5;
    o.mesh.receiveShadow = true;
    this.group.add(o.mesh);
  }
  /** Đặt hồ theo gốc toạ độ hiện hành và chỗ camera đang đứng. */
  place(cam) {
    const { terrain } = this.water,
      { frame } = terrain;
    for (const o of this.list) {
      const p = frame.toLocal(o.lat, o.lon),
        near = Math.hypot(p.x - cam.x, p.z - cam.z) < SHOW;
      if (near && !o.mesh) this.build(o);
      if (!o.mesh) continue;
      o.mesh.visible = near;
      const q = frame.toLocal(o.lat + 0.1, o.lon + 0.1);
      o.mesh.scale.set((q.x - p.x) / (0.1 * K), 1, (p.z - q.z) / (0.1 * K));
      o.mesh.position.set(p.x, terrain.on ? o.l.level - frame.elev : 0, p.z);
    }
  }
}
