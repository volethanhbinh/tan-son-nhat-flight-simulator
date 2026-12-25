import * as THREE from 'three';
import { DEG, lerp, smoothstep } from '../sim/units.js';

// Bầu khí quyển: tán xạ Rayleigh/Mie tính vào bảng tra (sky-view LUT), dùng chung cho bầu trời,
// sương mù xa, màu nắng và ánh sáng môi trường.

export const SUN_E = 12;
const BETA_R = [5.802e-3, 13.558e-3, 33.1e-3]; // 1/km
const BETA_O = [0.65e-3, 1.881e-3, 0.085e-3];

/** Uniform dùng chung cho MỌI vật liệu ngoài trời (cùng tham chiếu). */
export const U = {
  uSky: { value: null },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uHaze: { value: 1 },
  uFogBoost: { value: 0 }, // sương dày thêm khi mưa (1/km)
  uWeather: { value: null },
  uCov: { value: 0.4 },
  uCloudOff: { value: new THREE.Vector2() },
  uSkyOff: { value: new THREE.Vector2() }, // bù cho mây ti khi dời gốc toạ độ
  uBase: { value: new THREE.Vector3() }, // vị trí sân bay trong hệ toạ độ hiện hành
  uCloudH: { value: new THREE.Vector2(1100, 2700) },
  uCloudDens: { value: 1 },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uTime: { value: 0 },
  uLift: { value: 0 }, // lớp phủ mặt đất được kéo gần mắt thêm chừng này (tỉ lệ khoảng cách) khi xét độ sâu; 0: mặt đất phẳng
  uLightMap: { value: null },
  uCityMap: { value: null },
  uLightning: { value: 0 },
  uAmbSky: { value: new THREE.Color(0.3, 0.45, 0.7) },
};

export const ATMO_GLSL = /* glsl */ `
#ifndef ATMO_INCLUDED
#define ATMO_INCLUDED
uniform sampler2D uSky; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uHaze; uniform float uFogBoost;
uniform sampler2D uWeather; uniform float uCov; uniform vec2 uCloudOff; uniform vec2 uCloudH; uniform float uCloudDens;
uniform float uNight; uniform float uWet; uniform float uTime; uniform float uLightning;
vec2 skyUv(vec3 d){
  float e = asin(clamp(d.y,-1.,1.))/1.5707963;
  float v = .5+.5*sign(e)*sqrt(abs(e));
  vec2 a = normalize(d.xz+vec2(1e-6)), b = normalize(uSunDir.xz+vec2(1e-6));
  float u = acos(clamp(dot(a,b),-1.,1.))/3.14159265;
  return vec2(mix(.5/192.,1.-.5/192.,u), clamp(v,.004,.996));
}
vec3 skyRadiance(vec3 d){ return texture2D(uSky, skyUv(d)).rgb; }
float avgDens(float h0,float h1,float H){
  h0=max(h0,0.); h1=max(h1,0.);
  float d=h1-h0;
  if(abs(d)<1.) return exp(-.5*(h0+h1)/H);
  return H*(exp(-h0/H)-exp(-h1/H))/d;
}
vec3 atmoT(vec3 cam, vec3 p, float dist){
  float km = dist*.001;
  float r = avgDens(cam.y,p.y,8000.)*km, m = avgDens(cam.y,p.y,1300.)*km, f = avgDens(cam.y,p.y,500.)*km;
  return exp(-(vec3(5.802,13.558,33.1)*1e-3*r*1.25 + 6.2e-3*uHaze*m + uFogBoost*f));
}
vec3 fogColor(vec3 rd){
  vec3 d = normalize(vec3(rd.x, max(rd.y*.6,0.)+.012, rd.z));
  return skyRadiance(d);
}
vec3 applyAtmo(vec3 c, vec3 cam, vec3 p){
  vec3 r = p-cam; float dist = length(r);
  vec3 T = atmoT(cam,p,dist);
  return c*T + fogColor(r/max(dist,.001))*(1.-T);
}
float cloudCov(vec2 xz){
  vec2 q = xz+uCloudOff;
  float n = texture2D(uWeather, q/26000.).r*.72 + texture2D(uWeather, q.yx/71000.+.37).g*.28;
  float k = 1.-uCov;
  return smoothstep(k-.02, k+.26, n)*step(.001,uCov);
}
float cloudShadow(vec3 p){
  if(uSunDir.y<.02) return 1.;
  float h = mix(uCloudH.x,uCloudH.y,.25);
  if(p.y>h) return 1.;
  vec2 q = p.xz + uSunDir.xz*((h-p.y)/max(uSunDir.y,.12));
  return 1.-.72*smoothstep(.25,.85,cloudCov(q))*min(uCloudDens,1.);
}
#endif
`;

const DIR_BLOCK = /* glsl */ `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  DirectionalLight directionalLight = directionalLights[ 0 ];
  getDirectionalLightInfo( directionalLight, directLight );
  {
    float sh = 1.;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    if( directLight.visible && receiveShadow ){
      DirectionalLightShadow dls = directionalLightShadows[ 0 ];
      vec3 c0 = vDirectionalShadowCoord[0].xyz;
      bool in0 = all(greaterThan(c0.xy,vec2(.01))) && all(lessThan(c0.xy,vec2(.99))) && c0.z<1.;
      if(in0) sh = getShadow( directionalShadowMap[0], dls.shadowMapSize, dls.shadowIntensity, dls.shadowBias, dls.shadowRadius, vDirectionalShadowCoord[0] );
      #if NUM_DIR_LIGHT_SHADOWS > 1
      else {
        DirectionalLightShadow dl1 = directionalLightShadows[ 1 ];
        vec2 e = abs(vDirectionalShadowCoord[1].xy-.5)*2.;
        float s1 = getShadow( directionalShadowMap[1], dl1.shadowMapSize, dl1.shadowIntensity, dl1.shadowBias, dl1.shadowRadius, vDirectionalShadowCoord[1] );
        sh = mix(s1, 1., smoothstep(.8,.98,max(e.x,e.y)));
      }
      #endif
    }
    #endif
    directLight.color *= sh*cloudShadow(vWPos);
  }
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
`;
let lightsChunk = null;
function buildLightsChunk() {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const a = src.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'),
    b = src.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  return src.slice(0, a) + DIR_BLOCK + src.slice(b);
}

/** Lớp phủ mặt đất: giữ nguyên chỗ trên màn hình, chỉ kéo độ sâu về phía mắt để không lẫn với mặt đất bên dưới. */
export const LIFT_VERT = 'gl_Position = projectionMatrix*vec4(mvPosition.xyz*(1.-uLift),1.);\n';

/**
 * Gắn khí quyển, bóng mây, đèn đêm vào một vật liệu chuẩn của three.
 * Trong mã của vật liệu, lXZ là toạ độ ngang quanh sân bay (không đổi khi dời gốc).
 * height: biểu thức độ cao so với mặt đất tại chỗ, để ánh đèn đường tắt dần khi lên cao.
 * opts: { vPars, vBegin, fPars, fColor (sửa diffuseColor), fRough, fEmissive, night: cường độ bản đồ đèn, fog: bool, key }
 */
export function patch(mat, opts = {}) {
  if (mat.userData.patched) return mat;
  mat.userData.patched = true;
  const {
    vPars = '',
    vNormal = '',
    vBegin = '',
    fPars = '',
    fColor = '',
    fRough = '',
    fNormal = '',
    fEmissive = '',
    fFinal = '',
    uniforms = {},
    night = 1,
    fog = true,
    key = '',
    height = 'vWPos.y-uBase.y',
  } = opts;
  lightsChunk ||= buildLightsChunk();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nuniform float uLift;\n${vPars}`)
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
${vNormal}`,
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vBegin}`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        ${mat.userData.layer ? LIFT_VERT : ''}{ vec4 wp_ = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp_ = instanceMatrix*wp_;
        #endif
        vWPos = (modelMatrix*wp_).xyz; }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 vWPos;\n${ATMO_GLSL}\nuniform sampler2D uLightMap; uniform sampler2D uCityMap; uniform vec3 uBase;\n#define lXZ (vWPos.xz-uBase.xz)\n${fPars}`,
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${fColor}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${fRough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${fNormal}`)
      .replace('#include <lights_fragment_begin>', lightsChunk)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${
          night > 0
            ? `if(uNight>0.01){
          vec2 la = lXZ/5200.+.5, lc = lXZ/24000.+.5;
          float hf = exp(-max(${height},0.)/26.);
          vec3 lm = vec3(0.);
          if(all(greaterThan(la,vec2(0.)))&&all(lessThan(la,vec2(1.)))) lm += texture2D(uLightMap,vec2(la.x,1.-la.y)).rgb*vec3(1.,.9,.72)*2.0;
          if(all(greaterThan(lc,vec2(0.)))&&all(lessThan(lc,vec2(1.)))) lm += texture2D(uCityMap,vec2(lc.x,1.-lc.y)).rgb*1.1;
          totalEmissiveRadiance += diffuseColor.rgb*lm*hf*uNight*${night.toFixed(2)};
        }`
            : ''
        }
        totalEmissiveRadiance += diffuseColor.rgb*uLightning*.6;
        ${fEmissive}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>\n${fFinal}\n${fog ? 'gl_FragColor.rgb = applyAtmo(gl_FragColor.rgb, cameraPosition, vWPos);' : ''}`,
      );
  };
  const k = [
    'atmo',
    key,
    night,
    fog,
    vNormal.length,
    vBegin.length,
    fColor.length,
    fRough.length,
    fEmissive.length,
    fNormal.length,
    fFinal.length,
    height,
  ].join('|');
  mat.customProgramCacheKey = () => k + (mat.userData.layer ? '|l' : '');
  mat.ownUniforms = uniforms; // để giải phóng ảnh riêng của vật liệu
  return mat;
}

/** Vá toàn bộ vật liệu trong một cây đối tượng. */
export function patchAll(root, opts) {
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) patch(m, opts);
    }
  });
  return root;
}

const FS_VERT = /* glsl */ `
varying vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,0.,1.); }`;
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsMesh = new THREE.Mesh(tri);
fsMesh.frustumCulled = false;
const fsScene = new THREE.Scene();
fsScene.add(fsMesh);
fsScene.matrixAutoUpdate = false;
/** Vẽ một tam giác phủ màn hình. */
export function fullscreen(renderer, material, target) {
  fsMesh.material = material;
  renderer.setRenderTarget(target);
  renderer.render(fsScene, fsCam);
}
export function fsMaterial(fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FS_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    ...extra,
  });
}

const SKY_LUT_FRAG = /* glsl */ `
varying vec2 vUv; uniform vec3 uSun; uniform float uAlt; uniform float uHaze; uniform float uNightGlow; uniform float uGray;
const float Rg=6371., Rt=6471.;
const vec3 bR=vec3(5.802,13.558,33.1)*1e-3; const vec3 bO=vec3(.65,1.881,.085)*1e-3;
vec2 rsi(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r, h=b*b-c; if(h<0.) return vec2(1e5,-1e5); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 dens(float h){ return vec3(exp(-h/8.), exp(-h/1.3), max(0.,1.-abs(h-25.)/15.)); }
vec3 ext(vec3 od){ return bR*od.x + 4.4e-3*uHaze*od.y + bO*od.z; }
vec3 Tsun(vec3 p){
  vec2 g=rsi(p,uSun,Rg); float soft=1.;
  if(g.x>0.&&g.x<1e4) return vec3(0.);
  float t=rsi(p,uSun,Rt).y, ds=t/8.; vec3 od=vec3(0.);
  for(int i=0;i<8;i++){ float x=(float(i)+.5)/8.; x=x*x; float w=(float(i)+.5)*2./8.; vec3 q=p+uSun*(x*t); od+=dens(max(length(q)-Rg,0.))*w*ds; }
  return exp(-ext(od));
}
void main(){
  float u=vUv.x*3.14159265; float v=vUv.y*2.-1.; float e=sign(v)*v*v*1.5707963;
  vec2 sh=normalize(uSun.xz+vec2(1e-6)); vec2 pr=vec2(-sh.y,sh.x);
  vec2 hz=sh*cos(u)+pr*sin(u);
  vec3 d=vec3(hz.x*cos(e),sin(e),hz.y*cos(e));
  vec3 o=vec3(0.,Rg+max(uAlt,.002),0.);
  vec2 g=rsi(o,d,Rg); float tEnd=rsi(o,d,Rt).y; bool hit=g.x>0.&&g.x<1e4; if(hit) tEnd=g.x;
  float mu=dot(d,uSun);
  float pR=.0596831*(1.+mu*mu);
  float gg=.78; float pM=.1193662*(1.-gg*gg)/(2.+gg*gg)*(1.+mu*mu)/pow(1.+gg*gg-2.*gg*mu,1.5);
  vec3 L=vec3(0.), od=vec3(0.); float pt=0.;
  const int N=30;
  for(int i=0;i<N;i++){
    float x=(float(i)+1.)/float(N); float t=tEnd*x*x; float dt=t-pt; float tm=pt+dt*.5; pt=t;
    vec3 p=o+d*tm; float h=max(length(p)-Rg,0.); vec3 dn=dens(h);
    vec3 stepOd=dn*dt; vec3 T=exp(-ext(od+stepOd*.5)); od+=stepOd;
    vec3 up=p/length(p); float sy=dot(up,uSun);
    vec3 Ts=Tsun(p);
    vec3 sR=bR*dn.x; float sM=3.99e-3*uHaze*dn.y;
    // tán xạ nhiều lần, xấp xỉ đẳng hướng
    vec3 ms=vec3(.075,.085,.1)*smoothstep(-.18,.35,sy)*(.35+.65*Ts);
    L+=T*dt*( Ts*(sR*pR+sM*pM) + ms*(sR+sM)*.85 );
  }
  L*=${SUN_E.toFixed(1)};
  if(hit){ vec3 T=exp(-ext(od)); L+=T*vec3(.05,.065,.06)*max(uSun.y,0.)*${SUN_E.toFixed(1)}*.3; }
  // ánh sáng đêm: trời sao + quầng đèn thành phố
  float hzn=exp(-abs(e)*7.);
  L+=uNightGlow*(vec3(.0030,.0052,.0118)+vec3(.030,.021,.014)*hzn);
  float lum=dot(L,vec3(.3,.55,.15)); L=mix(L,vec3(lum)*vec3(.94,.98,1.04)*.72,uGray);
  gl_FragColor=vec4(L,1.);
}`;

const SKY_DOME_FRAG = /* glsl */ `
varying vec3 vDir; ${ATMO_GLSL}
uniform float uDisk; uniform vec3 uMoonDir; uniform float uCirrus; uniform vec2 uSkyOff;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float stars(vec3 d){
  vec3 a=abs(d); vec2 uv; float f;
  if(a.y>a.x&&a.y>a.z){uv=d.xz/a.y;f=1.;} else if(a.x>a.z){uv=d.yz/a.x;f=2.;} else {uv=d.xy/a.z;f=3.;}
  uv*=150.; vec2 i=floor(uv), g=fract(uv)-.5; float r=h21(i+f*37.);
  if(r<.965) return 0.;
  vec2 o=(vec2(h21(i+1.3+f),h21(i+7.1+f))-.5)*.6; float m=pow(h21(i+3.7),6.)*6.+.35;
  return m*smoothstep(.16,.0,length(g-o));
}
void main(){
  vec3 d=normalize(vDir); vec3 c=skyRadiance(d);
  vec3 ext=atmoT(cameraPosition, cameraPosition+d*40000., 40000.);
  float mu=dot(d,uSunDir);
  // đĩa mặt trời
  if(uDisk>0.){
    float s=smoothstep(.99996,.999975,mu);
    c+=uSunCol*s*260.*uDisk*step(-.01,d.y);
    c+=uSunCol*(pow(max(mu,0.),900.)*.9+pow(max(mu,0.),90.)*.035)*uDisk;
  }
  // mây ti tầng cao
  if(d.y>.015&&uCirrus>0.){
    vec2 q=d.xz/(d.y+.06)*9000.+(cameraPosition.xz+uSkyOff)*.6;
    float n=texture2D(uWeather,q*vec2(1./52000.,1./17000.)+.1).g*.6+texture2D(uWeather,q*vec2(1./15000.,1./6000.)).b*.4;
    float k=smoothstep(.5,.95,n)*uCirrus*smoothstep(.015,.22,d.y);
    float ph=.45+1.4*pow(max(mu,0.),8.);
    c=mix(c, uSunCol*.085*ph+uAmb()*.55, k*.55);
  }
  if(uNight>.01&&d.y>-.02){
    float m=dot(d,uMoonDir); float disk=smoothstep(.99994,.99997,m);
    c+=uNight*(stars(d)*.10*ext*step(m,.9999)+vec3(.95,.97,1.)*disk*2.2+vec3(.4,.5,.7)*pow(max(m,0.),600.)*.10);
  }
  c+=uLightning*vec3(.6,.7,1.)*(.3+.7*max(d.y,0.));
  gl_FragColor=vec4(c,1.);
}`.replace('void main(){\n  vec3 d=', 'uniform vec3 uAmbSky; vec3 uAmb(){ return uAmbSky; }\nvoid main(){\n  vec3 d=');

/** Nơi các hằng số mặt trời ban đầu được đặt: Tân Sơn Nhất. Nơi khác tính lệch từ đây. */
export const SUN_HOME = { lat: 10.8185, lon: 106.652 };
/** Vị trí mặt trời theo giờ Việt Nam 0..24 tại một vĩ độ, kinh độ. */
export function sunDirection(hour, out = new THREE.Vector3(), place = SUN_HOME) {
  const lat = (10.82 + place.lat - SUN_HOME.lat) * DEG,
    dec = 4 * DEG,
    H = ((hour - 11.88) * 15 + place.lon - SUN_HOME.lon) * DEG;
  const sinE = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  const el = Math.asin(sinE);
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(H),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.cos(H) * Math.sin(lat),
  );
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/** Độ truyền qua của khí quyển theo hướng mặt trời (tính trên CPU). */
function sunTransmittance(sun, altKm, haze) {
  const Rg = 6371,
    Rt = 6471,
    r0 = Rg + altKm + 0.01;
  const b = r0 * sun.y,
    c = r0 * r0 - Rt * Rt;
  const t = -b + Math.sqrt(b * b - c);
  let oR = 0,
    oM = 0,
    oO = 0;
  const N = 24;
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N,
      d = x * x * t,
      w = (2 * x * t) / N;
    const h = Math.sqrt(r0 * r0 + d * d + 2 * r0 * d * sun.y) - Rg;
    if (h < -2) return [0, 0, 0];
    const hh = Math.max(h, 0);
    oR += Math.exp(-hh / 8) * w;
    oM += Math.exp(-hh / 1.3) * w;
    oO += Math.max(0, 1 - Math.abs(hh - 25) / 15) * w;
  }
  return BETA_R.map((br, i) => Math.exp(-(br * oR + 4.4e-3 * haze * oM + BETA_O[i] * oO)));
}

export class Atmosphere {
  constructor(renderer) {
    this.renderer = renderer;
    this.lut = new THREE.WebGLRenderTarget(192, 108, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false });
    U.uSky.value = this.lut.texture;
    this.lutMat = fsMaterial(SKY_LUT_FRAG, {
      uSun: U.uSunDir,
      uAlt: { value: 0 },
      uHaze: U.uHaze,
      uNightGlow: { value: 0 },
      uGray: { value: 0 },
    });
    this.domeU = {
      ...U,
      uDisk: { value: 1 },
      uMoonDir: { value: new THREE.Vector3(0.35, 0.62, -0.7).normalize() },
      uCirrus: { value: 0.6 },
    };
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: this.domeU,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=vec4(p.xy,p.w*.9999999,p.w); }`,
      fragmentShader: SKY_DOME_FRAG,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 900;

    // hai đèn mặt trời: 0 = bóng chi tiết quanh máy bay, 1 = bóng rộng
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun2 = new THREE.DirectionalLight(0xffffff, 0);
    this.hour = 9;
    this.place = SUN_HOME;
    this.lastKey = '';
    this.lightDir = new THREE.Vector3(0, 1, 0);
    this._ws = {
      x: NaN,
      z: NaN,
      lx: NaN,
      ly: NaN,
      lz: NaN,
      fx: NaN,
      fz: NaN,
      tx: NaN,
      tz: NaN,
      tv: false,
      frame: -999,
    };
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(
      new THREE.SphereGeometry(10, 32, 16),
      new THREE.ShaderMaterial({
        uniforms: { ...U, uGround: { value: new THREE.Color(0.1, 0.1, 0.1) } },
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader:
          'varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec3 vDir; ${ATMO_GLSL} uniform vec3 uGround;
        void main(){ vec3 d=normalize(vDir); vec3 c=skyRadiance(d);
          float over=clamp(uCov*1.1-.1,0.,1.)*min(uCloudDens,1.);
          float l=dot(c,vec3(.3,.5,.2)); c=mix(c,vec3(l)*1.15,over*.5*step(0.,d.y));
          c=mix(c, uGround, smoothstep(.02,-.06,d.y)); gl_FragColor=vec4(c,1.); }`,
      }),
    );
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.env = null;
    this.exposure = 1;
  }

  /** w: { cov, haze, fog, dens, gray, wet, cirrus, base, top } */
  setWeather(w) {
    this.weather = w;
    U.uCov.value = w.cov;
    U.uHaze.value = w.haze;
    U.uFogBoost.value = w.fog;
    U.uCloudDens.value = w.dens;
    U.uWet.value = w.wet;
    U.uCloudH.value.set(w.base, w.top);
    this.domeU.uCirrus.value = w.cirrus;
    this.lutMat.uniforms.uGray.value = w.gray;
    this.lastKey = '';
  }

  /** Nơi tính vị trí mặt trời. */
  setPlace(lat, lon) {
    this.place = { lat, lon };
  }

  update(altM, force) {
    const key = [this.hour.toFixed(3), Math.round(Math.sqrt(Math.max(altM, 0)) / 1.5), U.uHaze.value, this.place.lat, this.place.lon].join();
    if (key === this.lastKey && !force) return false;
    const envKey = this.hour.toFixed(2) + [this.place.lat, this.place.lon] + '|' + U.uHaze.value + U.uCov.value + Math.round(altM / 1200);
    this.lastKey = key;
    const sun = sunDirection(this.hour, U.uSunDir.value, this.place);
    const w = this.weather,
      el = sun.y;
    const T = sunTransmittance(sun, altM / 1000, w.haze);
    const under = altM < w.top ? 1 : 0;
    const dim = lerp(1, 0.2, smoothstep(0.62, 0.95, w.cov) * w.dens * under);
    const night = 1 - smoothstep(-0.1, 0.06, el);
    U.uNight.value = Math.max(night, (1 - smoothstep(0.3, 1, dim)) * 0.12 * (w.gray > 0.5 ? 1 : 0));
    const moon = 0.09 * smoothstep(0.02, 0.1, -el);
    const useMoon = el < -0.06;
    const E = smoothstep(-0.05, 0.01, el) * SUN_E * dim;
    this.lightDir = useMoon ? this.domeU.uMoonDir.value : sun;
    this.sun.color.setRGB(useMoon ? 0.65 * moon : T[0] * E, useMoon ? 0.78 * moon : T[1] * E, useMoon ? moon : T[2] * E);
    U.uSunCol.value.setRGB(
      T[0] * SUN_E * smoothstep(-0.05, 0.01, el) + (useMoon ? 0.03 : 0),
      T[1] * SUN_E * smoothstep(-0.05, 0.01, el) + (useMoon ? 0.035 : 0),
      T[2] * SUN_E * smoothstep(-0.05, 0.01, el) + (useMoon ? 0.045 : 0),
    );
    this.domeU.uDisk.value = w.gray > 0.5 ? 0.02 : 1;
    const lu = this.lutMat.uniforms;
    lu.uAlt.value = altM / 1000;
    lu.uNightGlow.value = night;
    const r = this.renderer,
      prev = r.getRenderTarget();
    fullscreen(r, this.lutMat, this.lut);
    // ánh sáng trời trung bình cho mây
    const day = smoothstep(-0.12, 0.35, el);
    U.uAmbSky.value
      .setRGB(0.26 * day + 0.1 * day * (1 - smoothstep(0, 0.35, el)), 0.4 * day, 0.62 * day)
      .multiplyScalar(lerp(1.5, 0.85, w.gray));
    U.uAmbSky.value.r += 0.011 * night;
    U.uAmbSky.value.g += 0.01 * night;
    U.uAmbSky.value.b += 0.011 * night;
    if (envKey !== this.envKey || force) {
      this.envKey = envKey;
      const s = this.sun.color,
        k = (0.16 / Math.PI) * Math.max(el, 0),
        a = U.uAmbSky.value;
      this.envDome.material.uniforms.uGround.value.setRGB(
        s.r * k + a.r * 0.14 + 0.006 * night,
        s.g * k + a.g * 0.14 + 0.005 * night,
        s.b * k * 0.9 + a.b * 0.1 + 0.003 * night,
      );
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 50);
      old?.dispose();
      this.envChanged = true;
    }
    r.setRenderTarget(prev);
    // phơi sáng theo độ cao mặt trời
    const ev =
      lerp(0.86, 1.45, 1 - smoothstep(-0.02, 0.42, el)) * lerp(1, 1.75, night) * lerp(1, 1.5, (1 - dim) * 0.8 * (1 - night));
    this.exposure = ev;
    return true;
  }

  /** Phần nắng lọt qua mây tại vị trí p (tính trên CPU, cùng công thức với shader). */
  sunVisibility(p) {
    const sun = U.uSunDir.value,
      H = U.uCloudH.value,
      h = H.x + (H.y - H.x) * 0.25,
      t = U.uWeather.value;
    if (!t || sun.y < 0.02 || p.y > h || U.uCov.value < 0.001) return 1;
    const k = (h - p.y) / Math.max(sun.y, 0.12),
      x = p.x + sun.x * k + U.uCloudOff.value.x,
      z = p.z + sun.z * k + U.uCloudOff.value.y,
      d = t.image.data,
      S = t.image.width;
    const tex = (u, v, c) => {
      const i = Math.floor((u - Math.floor(u)) * S),
        j = Math.floor((v - Math.floor(v)) * S);
      return d[(j * S + i) * 4 + c] / 255;
    };
    const n = tex(x / 26000, z / 26000, 0) * 0.72 + tex(z / 71000 + 0.37, x / 71000 + 0.37, 1) * 0.28,
      q = 1 - U.uCov.value,
      c = smoothstep(q - 0.02, q + 0.26, n);
    return 1 - 0.72 * smoothstep(0.25, 0.85, c) * Math.min(U.uCloudDens.value, 1);
  }

  invalidateWideShadow(needsUpdate = true) {
    this._ws.x = NaN;
    this.sun2.shadow.needsUpdate = needsUpdate;
  }

  /** Cập nhật bóng đổ: focus = vị trí máy bay, center = tâm vùng bóng rộng. Trả về true nếu sun2 cần vẽ lại. */
  updateShadows(focus, center, wideR, { wide = true, minGap = 1, frame = 0, force = false, mover = null } = {}) {
    const L = this.lightDir;
    const s0 = this.sun,
      s1 = this.sun2;
    s0.target.position.copy(focus);
    s0.position.copy(focus).addScaledVector(L, 400);
    s0.target.updateMatrixWorld();
    s0.updateMatrixWorld();
    if (!wide) return false;
    const step = ((wideR * 2) / 2048) * 8;
    const cx = Math.round(center.x / step) * step,
      cz = Math.round(center.z / step) * step;
    const w = this._ws;
    const sunMoved =
      Math.abs(L.x - w.lx) > 1e-4 || Math.abs(L.y - w.ly) > 1e-4 || Math.abs(L.z - w.lz) > 1e-4;
    const gridMoved = cx !== w.x || cz !== w.z;
    const focusMoved = Math.hypot(focus.x - w.fx, focus.z - w.fz) > 12;
    const moverInRange =
      !!mover &&
      mover.visible &&
      Math.abs(mover.position.x - cx) < wideR + 40 &&
      Math.abs(mover.position.z - cz) < wideR + 40;
    const moverChanged =
      moverInRange !== w.tv ||
      (moverInRange && Math.hypot(mover.position.x - w.tx, mover.position.z - w.tz) > 20);
    const mustNow = force || Number.isNaN(w.x) || sunMoved;
    const dirty = mustNow || gridMoved || focusMoved || moverChanged;
    if (!dirty || (!mustNow && frame - w.frame < minGap)) return false;
    s1.target.position.set(cx, center.y, cz);
    s1.position.set(cx, center.y, cz).addScaledVector(L, 2400);
    s1.target.updateMatrixWorld();
    s1.updateMatrixWorld();
    s1.shadow.needsUpdate = true;
    w.x = cx;
    w.z = cz;
    w.lx = L.x;
    w.ly = L.y;
    w.lz = L.z;
    w.fx = focus.x;
    w.fz = focus.z;
    w.tv = moverInRange;
    if (moverInRange) {
      w.tx = mover.position.x;
      w.tz = mover.position.z;
    } else {
      w.tx = w.tz = NaN;
    }
    w.frame = frame;
    return true;
  }
}
