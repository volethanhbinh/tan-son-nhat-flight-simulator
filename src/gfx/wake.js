import * as THREE from 'three';
import { U, ATMO_GLSL } from './atmosphere.js';

const N = 220;

/** Vệt bọt trên mặt nước: các mảng nằm ngang, nở ra rồi tan. Kèm tấm chỉ ghi độ sâu để nước che phần thân chìm. */
export class Wake {
  constructor() {
    this.i = 0;
    const g = (this.g = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    this.p = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); // x, y, z, góc xoay
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); // tuổi, đời, cỡ, độ đậm
    g.setAttribute('iP', this.p);
    g.setAttribute('iA', this.a);
    g.instanceCount = N;
    const mat = new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      vertexShader: `attribute vec4 iP; attribute vec4 iA; varying vec2 vQ; varying vec2 vN; varying float vA; varying vec3 vW;
void main(){ float t = clamp(iA.x/max(iA.y,.01),0.,1.); float s = iA.z*(1.+2.2*sqrt(t)); float c = cos(iP.w), n = sin(iP.w); vQ = position.xz; vN = vec2(iP.w*3.7, iP.w*1.3); vA = iA.w*(1.-t)*(1.-t)*smoothstep(0.,.04,t+.01);
vW = iP.xyz + vec3(position.x*c-position.z*n, 0., position.x*n+position.z*c)*s; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.); if(iA.x>=iA.y) gl_Position = vec4(2.); }`,
      fragmentShader: `varying vec2 vQ; varying vec2 vN; varying float vA; varying vec3 vW; ${ATMO_GLSL} uniform vec3 uAmbSky;
void main(){ float r = length(vQ); if(r>1.) discard; float n = texture2D(uWeather, vQ*.11+vN).b, m = texture2D(uWeather, vQ*.31+vN.yx).b; float a = vA*smoothstep(1.,.35,r)*smoothstep(.25,.75,n*.6+m*.6); if(a<.01) discard;
vec3 col = vec3(.85,.9,.92)*(uSunCol*.11*cloudShadow(vW)+uAmbSky*1.1+uNight*vec3(.05,.045,.035)); gl_FragColor = vec4(applyAtmo(col,cameraPosition,vW), a); }`,
    });
    this.group = new THREE.Group();
    this.foam = new THREE.Mesh(g, mat);
    this.foam.frustumCulled = false;
    this.foam.renderOrder = 39;
    this.cut = new THREE.Mesh(
      new THREE.CircleGeometry(60, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }),
    );
    this.cut.renderOrder = -60; // sau mọi lớp mặt đất, trước máy bay
    this.cut.visible = false;
    this.foam.visible = false;
    this.group.add(this.foam, this.cut);
  }
  emit(x, y, z, { life = 9, size = 2, alpha = 0.6 } = {}) {
    const i = (this.i = (this.i + 1) % N);
    this.p.setXYZW(i, x, y, z, Math.random() * 6.28);
    this.a.setXYZW(i, 0, life, size, alpha);
    this.p.needsUpdate = true;
    this.live = life;
  }
  clear() {
    this.a.array.fill(0);
    this.a.needsUpdate = true;
    this.live = 0;
    this.foam.visible = this.cut.visible = false;
  }
  onShift({ dx, dy, dz }) {
    const p = this.p.array;
    for (let i = 0; i < p.length; i += 4) {
      p[i] += dx;
      p[i + 1] += dy;
      p[i + 2] += dz;
    }
    this.p.needsUpdate = true;
  }
  /** pos: vị trí máy bay; y: mặt nước dưới máy bay, hoặc null khi không ở gần mặt nước. */
  update(dt, pos, y) {
    this.cut.visible = y !== null;
    if (y !== null) this.cut.position.set(pos.x, y, pos.z);
    this.foam.visible = this.live > 0;
    if (!this.foam.visible) return;
    this.live -= dt;
    const a = this.a.array;
    for (let i = 0; i < a.length; i += 4) a[i] += dt;
    this.a.needsUpdate = true;
  }
}
