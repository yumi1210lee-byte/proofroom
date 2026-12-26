// 石材桌面（板岩、岩面、花崗岩）的貼圖：第一次選用時用顯示卡算一次，之後重複使用，不增加每一格的計算。
//   高度 → 顏色（含凹處的暗部、礦物斑點）與法線；另外一張是近看才看得到的細顆粒，用較小的間隔重複
import * as THREE from 'three';

export const GRAIN = 7; // 細顆粒在一個重複單位裡重複幾次

const NOISE = `
varying vec2 vUv;
uniform int uKind;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// 可無縫重複的梯度雜訊，約 −1～1
float grad(vec2 uv, vec2 per, float seed) {
  vec2 p = uv * per, i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 s = vec2(seed, seed * 1.7), a = mod(i, per), b = mod(i + 1.0, per);
  float v00 = dot(hash2(a + s) - 0.5, f), v10 = dot(hash2(vec2(b.x, a.y) + s) - 0.5, f - vec2(1.0, 0.0));
  float v01 = dot(hash2(vec2(a.x, b.y) + s) - 0.5, f - vec2(0.0, 1.0)), v11 = dot(hash2(b + s) - 0.5, f - 1.0);
  return 2.8 * mix(mix(v00, v10, u.x), mix(v01, v11, u.x), u.y);
}
float fbm(vec2 uv, vec2 per, float seed, float keep) {
  float s = 0.0, a = 1.0, n = 0.0;
  for (int i = 0; i < 6; i++) { s += a * grad(uv, per, seed + float(i) * 19.0); n += a; a *= keep; per *= 2.0; }
  return s / n;
}
float bump(vec2 uv, vec2 per, float seed) { // 尖的脊：碎裂的岩面
  float s = 0.0, a = 1.0, n = 0.0;
  for (int i = 0; i < 5; i++) { s += a * (1.0 - 2.0 * abs(grad(uv, per, seed + float(i) * 13.0))); n += a; a *= 0.58; per *= 2.0; }
  return s / n;
}`;

const HEIGHT = NOISE + `
// 劈開的面：每一塊是朝不同方向傾斜的平面，交界是一道硬邊
float facet(vec2 uv, vec2 per, float seed, float tilt, float hard) {
  vec2 p = uv * per, i = floor(p), f = p - i; float s = 0.0, n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), c = mod(i + g, per) + seed, o = hash2(c), r = f - g - o, k = hash2(c + 41.3) - 0.5;
    float w = exp(-hard * dot(r, r)); s += w * (dot(r, k) * tilt + hash(c + 7.7) - 0.5); n += w;
  }
  return s / n;
}
float height(vec2 uv) {
  vec2 w = vec2(fbm(uv, vec2(4.0), 3.0, 0.5), fbm(uv, vec2(4.0), 57.0, 0.5)), j = vec2(fbm(uv, vec2(26.0), 5.0, 0.6), fbm(uv, vec2(26.0), 61.0, 0.6));
  float h = 0.0;
  if (uKind == 0) { // 板岩：大致平整，局部一片一片剝離，幾道裂縫
    vec2 p = uv + w * 0.045 + j * 0.0035;
    float a = fbm(p, vec2(2.0, 3.0), 11.0, 0.42), on = smoothstep(0.04, 0.20, fbm(uv, vec2(3.0), 71.0, 0.5));
    float b = fbm(p + 0.4, vec2(3.0, 2.0), 23.0, 0.45), rare = smoothstep(0.12, 0.24, fbm(uv, vec2(4.0), 83.0, 0.5));
    h = a * 0.012 + smoothstep(-0.003, 0.003, a - 0.02) * 0.0040 * on + smoothstep(-0.003, 0.003, b + 0.05) * 0.0036 * rare; // 一邊高一邊低的剝離邊
    h += smoothstep(-0.002, 0.002, fbm(uv + w * 0.03 + j * 0.006, vec2(7.0, 5.0), 37.0, 0.5) - 0.12) * 0.0018 * rare;
    h -= exp(-pow(abs(b + 0.044) / 0.0030, 1.2)) * 0.0040 * rare * smoothstep(0.0, 0.2, fbm(uv, vec2(9.0), 43.0, 0.5)); // 沿著邊緣斷續的裂縫
    h += fbm(uv, vec2(24.0, 28.0), 31.0, 0.74) * 0.0032;
  } else if (uKind == 1) { // 岩面：劈開的大塊與硬邊，表面粗糙
    vec2 p = uv + w * 0.055 + j * 0.014;
    h = facet(p, vec2(3.0, 4.0), 11.0, 1.5, 34.0) * 0.030 + facet(p + 0.31, vec2(7.0, 9.0), 29.0, 1.3, 26.0) * 0.0095 * smoothstep(-0.15, 0.25, w.x + w.y);
    h += bump(uv + j * 0.006, vec2(15.0, 19.0), 31.0) * 0.0050 + fbm(uv, vec2(60.0), 47.0, 0.72) * 0.0050;
  } else { // 花崗岩：粗鑿過的緩起伏，密密的小凹凸
    vec2 p = uv + w * 0.05 + j * 0.016;
    h = fbm(p, vec2(3.0, 4.0), 11.0, 0.5) * 0.022 + facet(p, vec2(4.0, 6.0), 17.0, 1.2, 16.0) * 0.010;
    h += bump(uv + j * 0.01, vec2(15.0, 20.0), 31.0) * 0.0048 + fbm(uv, vec2(64.0, 72.0), 47.0, 0.66) * 0.0032;
  }
  return h;
}
void main() { // 高度存成三個 8 位元，不需要浮點貼圖，手機也能用
  float v = clamp(height(vUv) * 8.0 + 0.5, 0.0, 0.99999) * 255.0, a = floor(v), b = floor((v - a) * 255.0);
  gl_FragColor = vec4(a / 255.0, b / 255.0, fract((v - a) * 255.0), 1.0);
}`;

const SHADE = NOISE + `
uniform sampler2D uH;
uniform int uMode;
uniform float uSize;
float H(vec2 o) { vec3 c = texture2D(uH, fract(vUv + o / uSize)).rgb * 255.0; return ((c.r + (c.g + c.b / 255.0) / 255.0) / 255.0 - 0.5) / 8.0; }
float around(float r) { float s = 0.0; for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; s += H(r * vec2(cos(a), sin(a))); } return s / 12.0; }
void main() {
  if (uMode == 1) { vec2 d = vec2(H(vec2(1.0, 0.0)) - H(vec2(-1.0, 0.0)), H(vec2(0.0, 1.0)) - H(vec2(0.0, -1.0))) * uSize * 0.5; gl_FragColor = vec4(normalize(vec3(-d, 1.0)) * 0.5 + 0.5, 1.0); return; }
  // 凹處照不到光、凸起的邊磨得比較亮：沒有這一層，石頭會像上了一層塗料
  float h = H(vec2(0.0)), near = (h - around(4.0)) * uSize, wide = (h - around(18.0)) * uSize;
  float shade = clamp(near * 0.07, -0.30, 0.14) + clamp(wide * 0.022, -0.26, 0.10);
  float tone = fbm(vUv + 0.05 * fbm(vUv, vec2(5.0), 9.0, 0.5), vec2(3.0, 4.0), 83.0, 0.6), fine = fbm(vUv, vec2(48.0), 91.0, 0.75), warm = fbm(vUv, vec2(3.0), 131.0, 0.55);
  vec3 c;
  if (uKind == 0) c = (0.86 + tone * 0.42 + fine * 0.26 + shade) * mix(vec3(0.985, 1.0, 1.02), vec3(1.03, 1.0, 0.965), smoothstep(-0.1, 0.35, warm));
  else if (uKind == 1) c = vec3(0.80 + tone * 0.14 + fine * 0.12 + shade * 1.1);
  else c = (0.83 + tone * 0.12 + fine * 0.10 + shade * 0.8) * mix(vec3(1.0), vec3(1.03, 0.985, 0.925), smoothstep(-0.12, 0.3, warm + tone * 0.4)); // 局部滲出的鏽黃
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// 細顆粒：rg 法線、b 明暗（0.5 不變）。板岩有零星的白點，花崗岩有黑色與半透明的礦物顆粒
const FINE = NOISE + `
uniform float uSize;
float speck(vec2 uv, float per, float seed, float part, float big) { // 大小不一、邊緣不整齊的小顆粒
  vec2 p = uv * per + 0.5 * vec2(grad(uv, vec2(per * 2.0), seed), grad(uv, vec2(per * 2.0), seed + 9.0)), i = floor(p), f = p - i; float m = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), c = mod(i + g, vec2(per)) + seed, r = f - g - hash2(c); float k = hash(c + 3.1);
    if (k < part) { float s = big * (0.4 + 0.6 * hash(c + 5.3)); m = max(m, 1.0 - smoothstep(s * 0.6, s, length(r * vec2(1.0, 0.75 + hash(c + 8.8) * 0.6)))); }
  }
  return m;
}
float sand(vec2 uv) {
  float a = uKind == 0 ? 0.8 : 1.0;
  return a * (fbm(uv, vec2(64.0), 5.0, 0.8) * 0.0050 + abs(grad(uv, vec2(150.0), 77.0)) * 0.0022);
}
void main() {
  float e = 1.0 / uSize, h = sand(vUv); vec2 d = vec2(sand(vUv + vec2(e, 0.0)) - h, sand(vUv + vec2(0.0, e)) - h) / e;
  float b = 0.5 + fbm(vUv, vec2(90.0), 15.0, 0.85) * 0.16 + (hash(floor(vUv * uSize)) - 0.5) * 0.10 + clamp(h * 14.0, -0.08, 0.08);
  if (uKind == 0) { float where = smoothstep(0.0, 0.5, fbm(vUv, vec2(3.0), 33.0, 0.5) + 0.12); b += speck(vUv, 40.0, 21.0, 0.20 * where, 0.24) * 0.50 + speck(vUv, 76.0, 27.0, 0.12 + 0.10 * where, 0.30) * 0.26 - speck(vUv, 34.0, 63.0, 0.05, 0.20) * 0.22; }
  else if (uKind == 1) b += speck(vUv, 70.0, 21.0, 0.10, 0.28) * 0.10 - speck(vUv, 60.0, 27.0, 0.12, 0.28) * 0.12;
  else b += speck(vUv, 44.0, 51.0, 0.30, 0.42) * 0.10 - speck(vUv, 54.0, 21.0, 0.38, 0.40) * 0.38 - speck(vUv, 92.0, 27.0, 0.36, 0.42) * 0.25;
  gl_FragColor = vec4(normalize(vec3(-d, 1.0)).xy * 0.5 + 0.5, clamp(b, 0.0, 1.0), 1.0);
}`;

const made = new Map();
export function stoneTextures(renderer, kind) {
  if (made.has(kind)) return made.get(kind);
  const uniforms = { uKind: { value: kind }, uMode: { value: 0 }, uSize: { value: 0 }, uH: { value: null } }, quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), cam = new THREE.Camera(), was = renderer.getRenderTarget();
  quad.frustumCulled = false;
  const bake = (code, size, mode = 0, raw = false) => {
    const smooth = raw ? { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } : { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 };
    const rt = new THREE.WebGLRenderTarget(size, size, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, ...smooth });
    quad.material = new THREE.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: code, depthTest: false, depthWrite: false });
    uniforms.uMode.value = mode; uniforms.uSize.value = size;
    renderer.setRenderTarget(rt); renderer.render(quad, cam); quad.material.dispose();
    rt.texture.userData.shared = true;
    return rt;
  };
  const h = bake(HEIGHT, 2048, 0, true); uniforms.uH.value = h.texture;
  const set = { map: bake(SHADE, 2048, 0).texture, normal: bake(SHADE, 2048, 1).texture, grain: bake(FINE, 1024).texture };
  h.dispose(); quad.geometry.dispose(); renderer.setRenderTarget(was);
  made.set(kind, set);
  return set;
}
export const eachStone = (f) => made.forEach(f);
export const forgetStone = () => made.clear(); // 顯示卡中斷後重算
