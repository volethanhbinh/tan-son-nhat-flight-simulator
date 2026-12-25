import * as THREE from 'three';
import { U, ATMO_GLSL } from './atmosphere.js';
import { rng } from './noise.js';

/** Khói / bụi nước / lửa bằng hạt sprite. */
export class Smoke {
  constructor(n = 420) {
    this.n = n;
    this.i = 0;
    this.floor = 0.1; // hạt không rơi thấp hơn mặt đất
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.a = new Float32Array(n * 4); // tuổi, đời, cỡ, alpha
    this.c = new Float32Array(n * 4);
    const g = (this.g = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.a, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aC', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uH: { value: 800 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec4 aA; attribute vec4 aC; varying vec4 vC; varying float vA; varying vec3 vW; varying float vR; uniform float uH; void main(){ float t = clamp(aA.x/max(aA.y,.01),0.,1.); vC = aC; vA = aA.w*(1.-t)*smoothstep(0.,.06,t+.02); vW = position; vR = aA.z; vec4 mv = viewMatrix*vec4(position,1.); float s = aA.z*(1.+t*4.5); gl_PointSize = min(s*uH/max(-mv.z,.5), 700.); gl_Position = projectionMatrix*mv; if(aA.x>=aA.y) gl_Position = vec4(2.); }`,
      fragmentShader: `varying vec4 vC; varying float vA; varying vec3 vW; varying float vR; ${ATMO_GLSL} uniform vec3 uAmbSky; void main(){ vec2 q = gl_PointCoord-.5; float r = length(q)*2.; if(r>1.) discard; float n = texture2D(uWeather, gl_PointCoord*.17+vR).b; float a = vA*pow(1.-r,1.1)*(.45+.9*n); vec3 col = vC.rgb*(uSunCol*.11*cloudShadow(vW)+uAmbSky*1.1+uNight*vec3(.05,.045,.035)) + vC.rgb*vC.a*8.; gl_FragColor = vec4(applyAtmo(col,cameraPosition,vW), a); }`,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 40;
  }
  emit(x, y, z, vx, vy, vz, { life = 2, size = 1, alpha = 0.5, color = [0.8, 0.8, 0.8], glow = 0 } = {}) {
    const i = (this.i = (this.i + 1) % this.n);
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.a.set([0, life, size, alpha], i * 4);
    this.c.set([...color, glow], i * 4);
  }
  clear() {
    this.a.fill(0);
  }
  /** Gốc toạ độ vừa được dời. */
  onShift({ dx, dy, dz }) {
    for (let j = 0; j < this.p.length; j += 3) {
      this.p[j] += dx;
      this.p[j + 1] += dy;
      this.p[j + 2] += dz;
    }
  }
  update(dt, wind) {
    for (let i = 0; i < this.n; i++) {
      if (this.a[i * 4] >= this.a[i * 4 + 1]) continue;
      this.a[i * 4] += dt;
      const k = Math.min(1, dt * 1.6),
        j = i * 3;
      this.v[j] += (wind.x - this.v[j]) * k;
      this.v[j + 1] += (0.5 - this.v[j + 1]) * k * 0.4;
      this.v[j + 2] += (wind.z - this.v[j + 2]) * k;
      this.p[j] += this.v[j] * dt;
      this.p[j + 1] = Math.max(this.floor, this.p[j + 1] + this.v[j + 1] * dt);
      this.p[j + 2] += this.v[j + 2] * dt;
    }
    for (const a of Object.values(this.g.attributes)) a.needsUpdate = true;
  }
}

/** Mưa: các vệt quanh camera, nghiêng theo vận tốc tương đối. */
export class Rain {
  constructor(n = 2600) {
    const r = rng(4),
      p = new Float32Array(n * 6),
      e = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = r(),
        y = r(),
        z = r();
      p.set([x, y, z, x, y, z], i * 6);
      e.set([0, 1], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aE', new THREE.BufferAttribute(e, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uOff: { value: new THREE.Vector3() },
        uVel: { value: new THREE.Vector3(0, -9, 0) },
        uA: { value: 0 },
        uCol: { value: new THREE.Color(0.6, 0.65, 0.7) },
      },
      vertexShader: `attribute float aE; uniform vec3 uOff; uniform vec3 uVel; varying float vA; void main(){ vec3 B = vec3(44.,30.,44.); vec3 q = fract(position+uOff/B-cameraPosition/B)*B-B*.5; vec3 w = cameraPosition+q; float sp = length(uVel); w += uVel/max(sp,.1)*aE*clamp(sp*.016,.3,2.6); vA = (1.-aE)*smoothstep(1.2,3.,length(q))*(1.-smoothstep(13.,21.,length(q))); gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `uniform float uA; uniform vec3 uCol; varying float vA; void main(){ gl_FragColor = vec4(uCol, uA*vA); }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 45;
    this.lines.visible = false;
    this.fall = new THREE.Vector3();
    this.rel = new THREE.Vector3();
  }
  /** Gốc toạ độ vừa được dời: bù để các vệt mưa không nhảy chỗ. */
  onShift({ dx, dy, dz }) {
    const o = this.mat.uniforms.uOff.value;
    o.set((o.x + dx) % 44, (o.y + dy) % 30, (o.z + dz) % 44);
  }
  update(dt, amount, wind, camVel) {
    this.lines.visible = amount > 0.02;
    if (!this.lines.visible) return;
    this.fall.set(wind.x, -9, wind.z);
    this.mat.uniforms.uOff.value.addScaledVector(this.fall, dt);
    this.mat.uniforms.uVel.value.copy(this.rel.copy(this.fall).sub(camVel));
    this.mat.uniforms.uA.value = amount * 0.3;
    const a = U.uAmbSky.value;
    this.mat.uniforms.uCol.value.setRGB(a.r * 1.5 + 0.02, a.g * 1.5 + 0.02, a.b * 1.4 + 0.02);
  }
}
