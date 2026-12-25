import * as THREE from 'three';
import { U, ATMO_GLSL, fsMaterial, fullscreen } from './atmosphere.js';
import { makeCloudNoise } from './noise.js';

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth; uniform float uNear; uniform float uFar;
float linZ(float d){ return uNear*uFar/(uFar-d*(uFar-uNear)); }
`;

const CLOUD_FRAG = /* glsl */ `
precision highp sampler3D;
varying vec2 vUv;
layout(location=0) out vec4 oCol; layout(location=1) out vec4 oInfo;
${ATMO_GLSL}
${DEPTH_GLSL}
uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCam; uniform float uFrame; uniform float uSteps; uniform sampler3D uNoise3; uniform vec3 uAmbSky;
const mat3 RT=mat3(.80,.36,-.48,-.60,.48,-.64,0.,.80,.60);
float n3(vec3 q){ return texture(uNoise3,RT*q).r; }
float dens(vec3 p, bool fine){
  float h=(p.y-uCloudH.x)/(uCloudH.y-uCloudH.x);
  if(h<0.||h>1.) return 0.;
  vec3 w=vec3(uCloudOff.x,uTime*3.,uCloudOff.y);
  float c=cloudCov(p.xz);
  if(c<=0.02) return 0.;
  float top=mix(.16,1.,c*c);
  float hp=smoothstep(0.,.10,h)*(1.-smoothstep(top*.25,top,h));
  vec3 q=p+w;
  float n=n3(q*vec3(1./4300.,1./3100.,1./4300.))*.6+n3(q.zxy*vec3(1./1370.,1./1500.,1./1370.)+.31)*.4;
  n=clamp((n-.22)*1.75,0.,1.);
  float d=(n*(.35+.65*hp)*step(.001,hp)-(1.-c*.93)*.86-(1.-hp)*.3)/max(c,.12);
  if(d<=0.) return 0.;
  if(fine){ float n2=n3((q+n*120.)/610.)*.65+n3(q.yzx/231.)*.35; d-=(1.-n2)*.5*(1.-d*.75)*mix(.75,1.15,h); }
  return clamp(d*2.6,0.,1.);
}
float hg(float m,float g){ return .0795775*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5); }
void main(){
  vec4 v=uInvProj*vec4(vUv*2.-1.,1.,1.); vec3 vd=normalize(v.xyz/v.w); vec3 rd=normalize((uCamWorld*vec4(vd,0.)).xyz);
  float zb=texture2D(tDepth,vUv).r; float scene=zb>=1.?1e9:linZ(zb)/max(-vd.z,.001);
  vec3 ro=uCam; float a=uCloudH.x,b=uCloudH.y;
  float t0,t1; float maxD=62000.;
  if(abs(rd.y)<1e-4){ if(ro.y<a||ro.y>b){ oCol=vec4(0.,0.,0.,1.); oInfo=vec4(30.); return; } t0=0.; t1=maxD; }
  else { float ta=(a-ro.y)/rd.y, tb=(b-ro.y)/rd.y; t0=max(min(ta,tb),0.); t1=max(ta,tb); }
  t1=min(t1,min(scene,maxD));
  if(t1<=t0||uCov<=.001){ oCol=vec4(0.,0.,0.,1.); oInfo=vec4(30.); return; }
  float jit=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.61803399);
  float N=uSteps;
  float span=t1-t0;
  float mn=max(26.,span/(N*2.2));
  float mu=dot(rd,uSunDir);
  float ph=mix(hg(mu,.72),hg(mu,-.18),.42);
  float T=1.; vec3 L=vec3(0.); float dAcc=0.,wAcc=0.;
  float t=t0; float stepL=mn; t+=stepL*jit; float sig=.034*uCloudDens;
  vec3 sunE=uSunCol;
  for(float i=0.;i<N;i++){
    if(t>t1||T<.015) break;
    vec3 p=ro+rd*t;
    float d=dens(p,t<16000.);
    float ds=mn+max(t-t0,0.)*.012;
    if(d>0.){
      float od=0.;
      od+=dens(p+uSunDir*45.,true)*70.;
      od+=dens(p+uSunDir*150.,true)*130.;
      od+=dens(p+uSunDir*340.,false)*240.;
      od+=dens(p+uSunDir*720.,false)*420.;
      od*=sig;
      float h=(p.y-a)/(b-a);
      float pw=1.-exp(-d*5.);
      float sun=exp(-od)*(ph*1.7+.035)+exp(-od*.22)*.085+exp(-od*.06)*.028;
      vec3 amb=uAmbSky*(.34+.46*h)*.75;
      vec3 S=sunE*sun*mix(.55,1.,pw)+amb+uLightning*vec3(.7,.8,1.)*3.*exp(-od*.2);
      if(uNight>.2) S+=uNight*vec3(.030,.020,.011)*(1.-h)*.6;
      float ex=exp(-d*sig*ds);
      L+=T*(1.-ex)*S; dAcc+=T*(1.-ex)*t; wAcc+=T*(1.-ex);
      T*=ex;
    } else ds*=1.7;
    t+=ds;
  }
  float al=1.-T; float dist=wAcc>0.?dAcc/wAcc:30000.;
  if(al>0.){
    vec3 pp=ro+rd*dist; vec3 at=atmoT(ro,pp,dist);
    L=L*at+fogColor(rd)*(1.-at)*al;
    float fade=smoothstep(60000.,32000.,dist); // xa quá thì tan vào trời
    L*=fade; T=1.-al*fade;
  }
  oCol=vec4(L,T); oInfo=vec4(dist*.001);
}`;

const RESOLVE_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tCur; uniform sampler2D tInfo; uniform sampler2D tHist; uniform mat4 uPrevVP; uniform mat4 uInvProj; uniform mat4 uCamWorld; uniform vec3 uCam; uniform vec2 uTexel; uniform float uBlend;
void main(){
  vec4 c=texture2D(tCur,vUv); vec4 mn=c,mx=c,av=c;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ if(x==0&&y==0)continue; vec4 s=texture2D(tCur,vUv+vec2(x,y)*uTexel); mn=min(mn,s);mx=max(mx,s);av+=s; }
  av/=9.;
  float dist=texture2D(tInfo,vUv).r*1000.;
  vec4 v=uInvProj*vec4(vUv*2.-1.,1.,1.); vec3 rd=normalize((uCamWorld*vec4(normalize(v.xyz/v.w),0.)).xyz);
  vec4 q=uPrevVP*vec4(uCam+rd*dist,1.); vec2 pu=q.xy/q.w*.5+.5;
  float ok=q.w>0.&&all(greaterThan(pu,vec2(0.)))&&all(lessThan(pu,vec2(1.)))?1.:0.;
  vec4 h=clamp(texture2D(tHist,pu),mn-.02,mx+.02);
  gl_FragColor=mix(mix(c,av,.5),h,ok*uBlend);
}`;

const COMP_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tCloud; uniform vec2 uCloudRes; uniform float uClouds; uniform float uT; uniform float uRain; uniform float uAspect;
${DEPTH_GLSL}
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
// giọt mưa chạy trên kính
vec2 drops(vec2 uv,float t){
  vec2 o=vec2(0.);
  for(float k=0.;k<2.;k++){
    vec2 g=uv*vec2(uAspect,1.)*(9.+k*8.); g.y+=t*(.5+k*.35)*step(.5,h(vec2(floor(g.x),k))); vec2 id=floor(g), f=fract(g)-.5;
    float r=h(id+k*17.); vec2 c=(vec2(h(id+3.1),h(id+5.7))-.5)*.6; float life=fract(r*7.+t*.23);
    float d=length((f-c)*vec2(1.,.75)); float m=smoothstep(.15*r+.03,.0,d)*step(.45,r)*smoothstep(0.,.08,life)*(1.-life);
    o+=(f-c)*m*.35;
  }
  return o;
}
void main(){
  vec2 U=vUv; if(uRain>.01) U+=drops(vUv,uT)*uRain*.6;
  vec3 c=texture2D(tScene,U).rgb;
  if(uClouds>.5){
    float z0=linZ(texture2D(tDepth,U).r); z0=min(z0,20000.);
    vec2 g=U*uCloudRes-.5, f=fract(g), i=floor(g); vec4 s=vec4(0.); float ws=0.;
    for(int y=0;y<2;y++)for(int x=0;x<2;x++){
      vec2 o=vec2(x,y); vec2 uv=(i+o+.5)/uCloudRes; float z=min(linZ(texture2D(tDepth,uv).r),20000.);
      vec2 b=mix(1.-f,f,o); float w=(b.x*b.y+.002)/(1.+abs(z-z0)/(z0*.06+2.));
      s+=texture2D(tCloud,uv)*w; ws+=w;
    }
    s/=ws; c=c*s.a+s.rgb;
  }
  gl_FragColor=vec4(min(c,vec3(400.)),1.);
}`;

const DOWN_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; uniform float uBloomThresh;
vec3 S(vec2 o){
  vec3 c=texture2D(tSrc,vUv+o*uTexel).rgb;
  if(uFirst>.5){
    if(uBloomThresh>0.){
      float l=max(c.r,max(c.g,c.b));
      c*=smoothstep(uBloomThresh,uBloomThresh*2.1,l);
    }
    c/=1.+max(c.r,max(c.g,c.b))*.02;
  }
  return c;
}
void main(){
  vec3 c=S(vec2(0.))*.125+(S(vec2(-2.,2.))+S(vec2(2.,2.))+S(vec2(-2.,-2.))+S(vec2(2.,-2.)))*.03125
  +(S(vec2(0.,2.))+S(vec2(-2.,0.))+S(vec2(2.,0.))+S(vec2(0.,-2.)))*.0625+(S(vec2(-1.,1.))+S(vec2(1.,1.))+S(vec2(-1.,-1.))+S(vec2(1.,-1.)))*.125;
  gl_FragColor=vec4(c,1.);
}`;
const UP_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uMix;
void main(){
  vec3 c=vec3(0.); vec2 t=uTexel;
  c+=texture2D(tSrc,vUv).rgb*4.; c+=(texture2D(tSrc,vUv+vec2(t.x,0.)).rgb+texture2D(tSrc,vUv-vec2(t.x,0.)).rgb+texture2D(tSrc,vUv+vec2(0.,t.y)).rgb+texture2D(tSrc,vUv-vec2(0.,t.y)).rgb)*2.;
  c+=texture2D(tSrc,vUv+t).rgb+texture2D(tSrc,vUv-t).rgb+texture2D(tSrc,vUv+vec2(t.x,-t.y)).rgb+texture2D(tSrc,vUv+vec2(-t.x,t.y)).rgb;
  gl_FragColor=vec4(mix(texture2D(tBase,vUv).rgb,c/16.,uMix),1.);
}`;

const FINAL_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tBloom; uniform float uExp; uniform float uBloom; uniform float uBloomAdd; uniform float uSharp; uniform vec2 uTexel; uniform float uT; uniform float uFade;
vec3 aces(vec3 x){
  const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  x=A*x; x=(x*(x+.0245786)-.000090537)/(x*(.983729*x+.4329510)+.238081); return clamp(B*x,0.,1.);
}
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 uv=vUv;
  vec3 c=texture2D(tSrc,uv).rgb;
  vec3 a=texture2D(tSrc,uv+vec2(uTexel.x,0.)).rgb;
  vec3 b=texture2D(tSrc,uv-vec2(uTexel.x,0.)).rgb;
  vec3 d=texture2D(tSrc,uv+vec2(0.,uTexel.y)).rgb;
  vec3 e=texture2D(tSrc,uv-vec2(0.,uTexel.y)).rgb;
  if(uBloomAdd>.5){
    // Contrast-Adaptive Sharpening theo giá trị đã chuẩn hoá phơi sáng: cực nét, không tạo viền trắng giả
    vec3 ce=c*uExp, ae=a*uExp, be=b*uExp, de=d*uExp, ee=e*uExp;
    vec3 mn=min(ce,min(min(ae,be),min(de,ee)));
    vec3 mx=max(ce,max(max(ae,be),max(de,ee)));
    vec3 amp=clamp(min(mn,max(2.5-mx,0.))/max(mx,vec3(.001)),0.,1.);
    vec3 w=-sqrt(amp)*(uSharp*.2);
    c=max((c+(a+b+d+e)*w)/(1.+4.*w),0.);
    c+=texture2D(tBloom,uv).rgb*(uBloom*1.35);
  } else {
    // làm nét nhẹ
    vec3 n=(a+b+d+e)*.25;
    c=max(c+clamp((c-n)*.35,-.12*(c+.02),.12*(c+.02)),0.);
    c=mix(c,texture2D(tBloom,uv).rgb,uBloom);
  }
  c*=uExp;
  vec2 q=vUv-.5; c*=1.-dot(q,q)*.42;
  c=aces(c*1.22);
  c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.10);
  c=pow(max(c,0.),vec3(1./2.2));
  c+=(h(gl_FragCoord.xy+fract(uT)*61.)-.5)/(uBloomAdd>.5?255.:190.);
  gl_FragColor=vec4(c*(1.-uFade),1.);
}`;

export const QUALITY = {
  low: {
    label: 'Thấp',
    msaa: 0,
    clouds: 0,
    steps: 0,
    cloudScale: 0.25,
    shadow: 1024,
    wide: false,
    dpr: 1,
    terrain: 8, // số ô mỗi cạnh của một mảnh địa hình
    houses: 1800,
    trees: 1500,
    aniso: 4,
  },
  medium: {
    label: 'Vừa',
    msaa: 2,
    clouds: 1,
    steps: 34,
    cloudScale: 0.25,
    shadow: 2048,
    wide: true,
    dpr: 1,
    terrain: 12,
    houses: 3600,
    trees: 3000,
    aniso: 8,
  },
  high: {
    label: 'Cao',
    msaa: 4,
    clouds: 1,
    steps: 52,
    cloudScale: 0.36,
    shadow: 2048,
    wide: true,
    dpr: 1.5,
    terrain: 16,
    houses: 6000,
    trees: 5000,
    aniso: 16,
  },
  ultra: {
    label: 'Rất cao',
    msaa: 4,
    clouds: 1,
    steps: 64,
    cloudScale: 0.5,
    shadow: 2048,
    wide: true,
    wideShadow: 2048,
    wideEvery: 3,
    shadowRadius: 1.4,
    ckptShadow: 2048,
    ckptScale: 1.5,
    dpr: 1.5,
    renderScale: 1,
    noDyn: true,
    bloomLevels: 5,
    bloomThresh: 1.15,
    bloomAdd: 1,
    sharp: 0.7,
    terrain: 16,
    houses: 16000,
    nearHouses: 3500,
    trees: 12000,
    aniso: 16,
  },
};

export class Pipeline {
  constructor(renderer) {
    this.r = renderer;
    this.noise3 = makeCloudNoise(64);
    this.q = QUALITY.high;
    this.scale = 1;
    this.frame = 0;
    const n = (v) => ({ value: v });
    this.depthU = { tDepth: n(null), uNear: n(1), uFar: n(1000) };
    this.camU = { uInvProj: n(new THREE.Matrix4()), uCamWorld: n(new THREE.Matrix4()), uCam: n(new THREE.Vector3()) };
    this.mCloud = fsMaterial(
      CLOUD_FRAG,
      { ...U, ...this.depthU, ...this.camU, uFrame: n(0), uSteps: n(50), uNoise3: n(this.noise3) },
      { glslVersion: THREE.GLSL3 },
    );
    this.mResolve = fsMaterial(RESOLVE_FRAG, {
      ...this.camU,
      tCur: n(null),
      tInfo: n(null),
      tHist: n(null),
      uPrevVP: n(new THREE.Matrix4()),
      uTexel: n(new THREE.Vector2()),
      uBlend: n(0.88),
    });
    this.mComp = fsMaterial(COMP_FRAG, {
      ...this.depthU,
      tScene: n(null),
      tCloud: n(null),
      uCloudRes: n(new THREE.Vector2()),
      uClouds: n(1),
      uT: n(0),
      uRain: n(0),
      uAspect: n(1.7),
    });
    this.mDown = fsMaterial(DOWN_FRAG, {
      tSrc: n(null),
      uTexel: n(new THREE.Vector2()),
      uFirst: n(0),
      uBloomThresh: n(0),
    });
    this.mUp = fsMaterial(UP_FRAG, { tSrc: n(null), tBase: n(null), uTexel: n(new THREE.Vector2()), uMix: n(0.6) });
    this.mFinal = fsMaterial(FINAL_FRAG, {
      tSrc: n(null),
      tBloom: n(null),
      uExp: n(1),
      uBloom: n(0.05),
      uBloomAdd: n(0),
      uSharp: n(0.35),
      uTexel: n(new THREE.Vector2()),
      uT: n(0),
      uFade: n(0),
    });
    this.vp = new THREE.Matrix4();
    this.blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blackTex.needsUpdate = true;
  }

  setQuality(q) {
    this.q = q;
    this.w = 0;
  }

  resize(w, h) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.dispose();
    this.w = w;
    this.h = h;
    const H = THREE.HalfFloatType;
    const samples = Math.min(this.q.msaa, this.r.capabilities.maxSamples || 4);
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: H, samples, depthTexture });
    this.rtComp = new THREE.WebGLRenderTarget(w, h, { type: H, samples });
    const cw = Math.max(2, Math.round(w * this.q.cloudScale)),
      ch = Math.max(2, Math.round(h * this.q.cloudScale));
    const o = { type: H, depthBuffer: false };
    if (this.q.clouds) {
      this.rtCloud = new THREE.WebGLRenderTarget(cw, ch, { ...o, count: 2 });
      this.hist = [new THREE.WebGLRenderTarget(cw, ch, o), new THREE.WebGLRenderTarget(cw, ch, o)];
      this.mComp.uniforms.uCloudRes.value.set(cw, ch);
      this.mResolve.uniforms.uTexel.value.set(1 / cw, 1 / ch);
    }
    this.mip = [];
    this.mipUp = [];
    const bloomLevels = Math.max(2, this.q.bloomLevels ?? 6);
    let bw = w,
      bh = h;
    for (let i = 0; i < bloomLevels; i++) {
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
      this.mip.push(new THREE.WebGLRenderTarget(bw, bh, o));
      if (i < bloomLevels - 1) this.mipUp.push(new THREE.WebGLRenderTarget(bw, bh, o));
    }
    this.frame = 0;
  }
  dispose() {
    for (const t of [this.rtScene, this.rtComp, this.rtCloud, ...(this.hist || []), ...(this.mip || []), ...(this.mipUp || [])])
      t?.dispose();
    this.rtScene?.depthTexture?.dispose();
    this.rtCloud = this.hist = this.mip = this.mipUp = null;
  }

  /** Gốc toạ độ vừa được dời: khung hình trước vẫn dùng được để làm mịn mây. */
  onShift({ dx, dy, dz }) {
    this.vp.multiply(new THREE.Matrix4().makeTranslation(-dx, -dy, -dz));
  }

  /** inside = { scene, camera } vẽ đè sau khi ghép mây (buồng lái). */
  render(scene, camera, inside, opt) {
    const r = this.r;
    this.frame++;
    r.autoClear = true;
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);
    this.depthU.tDepth.value = this.rtScene.depthTexture;
    this.depthU.uNear.value = camera.near;
    this.depthU.uFar.value = camera.far;
    const clouds = this.q.clouds && this.rtCloud && U.uCov.value > 0.001;
    if (clouds) {
      this.camU.uInvProj.value.copy(camera.projectionMatrixInverse);
      this.camU.uCamWorld.value.copy(camera.matrixWorld);
      this.camU.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      const c = this.mCloud.uniforms;
      c.uFrame.value = this.frame % 64;
      c.uSteps.value = this.q.steps;
      fullscreen(r, this.mCloud, this.rtCloud);
      const a = this.hist[this.frame & 1],
        b = this.hist[(this.frame + 1) & 1],
        u = this.mResolve.uniforms;
      u.tCur.value = this.rtCloud.textures[0];
      u.tInfo.value = this.rtCloud.textures[1];
      u.tHist.value = b.texture;
      u.uPrevVP.value.copy(this.vp);
      u.uBlend.value = this.frame < 3 || opt.cut ? 0 : 0.88;
      fullscreen(r, this.mResolve, a);
      this.mComp.uniforms.tCloud.value = a.texture;
    }
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cu = this.mComp.uniforms;
    cu.tScene.value = this.rtScene.texture;
    cu.uClouds.value = clouds ? 1 : 0;
    cu.uT.value = opt.time;
    cu.uRain.value = opt.rain || 0;
    cu.uAspect.value = this.w / this.h;
    fullscreen(r, this.mComp, this.rtComp);
    if (inside) {
      r.autoClear = false;
      r.setRenderTarget(this.rtComp);
      r.clearDepth();
      r.render(inside.scene, inside.camera);
      r.autoClear = true;
    }
    // Bloom
    let src = this.rtComp.texture,
      sw = this.w,
      sh = this.h;
    for (let i = 0; i < this.mip.length; i++) {
      const d = this.mDown.uniforms;
      d.tSrc.value = src;
      d.uTexel.value.set(1 / sw, 1 / sh);
      d.uFirst.value = i === 0 ? 1 : 0;
      d.uBloomThresh.value = this.q.bloomThresh || 0;
      fullscreen(r, this.mDown, this.mip[i]);
      src = this.mip[i].texture;
      sw = this.mip[i].width;
      sh = this.mip[i].height;
    }
    for (let i = this.mip.length - 2; i >= 0; i--) {
      const u = this.mUp.uniforms;
      u.tSrc.value = src;
      u.tBase.value = this.mip[i].texture;
      u.uTexel.value.set(1 / sw, 1 / sh);
      u.uMix.value = 0.62;
      fullscreen(r, this.mUp, this.mipUp[i]);
      src = this.mipUp[i].texture;
      sw = this.mipUp[i].width;
      sh = this.mipUp[i].height;
    }
    const f = this.mFinal.uniforms;
    f.tSrc.value = this.rtComp.texture;
    f.tBloom.value = src;
    f.uExp.value = opt.exposure;
    f.uBloom.value = opt.bloom;
    f.uBloomAdd.value = this.q.bloomAdd || 0;
    f.uSharp.value = this.q.sharp || 0.35;
    f.uTexel.value.set(1 / this.w, 1 / this.h);
    f.uT.value = opt.time;
    f.uFade.value = opt.fade || 0;
    fullscreen(r, this.mFinal, null);
  }
}
