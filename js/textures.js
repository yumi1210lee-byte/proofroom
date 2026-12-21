// 紙材、上膜、後加工的資料表，以及把「圖稿 + 遮罩」合成為 PBR 貼圖的流程
import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/* ---------- 紙材 ---------- */
// rough: 表面粗糙度；detail: 紙紋種類；bulk: 每 gsm 的厚度 (µm)；inkDull: 油墨吸收造成的色彩變鈍程度
export const PAPERS = [
  { id: 'coated-gloss', name: '銅版紙', note: '亮面塗佈', color: '#fbfbf9', rough: 0.3, coat: 0.25, detail: 'smooth', detailStrength: 0.12, bulk: 0.9, inkDull: 0 },
  { id: 'coated-matte', name: '雪銅紙', note: '霧面塗佈', color: '#f8f8f5', rough: 0.62, detail: 'coated', detailStrength: 0.07, bulk: 1.0, inkDull: 0.03 },
  { id: 'uncoated', name: '模造紙', note: '道林・無塗佈', color: '#f6f4ec', rough: 0.88, detail: 'fiber', detailStrength: 0.5, bulk: 1.25, inkDull: 0.14 },
  { id: 'kraft', name: '牛皮紙', note: '未漂白', color: '#b48a5f', rough: 0.9, detail: 'kraft', detailStrength: 0.75, bulk: 1.3, inkDull: 0.2, colorVar: 0.1 },
  { id: 'black', name: '黑卡紙', note: '全透黑', color: '#1d1d1f', rough: 0.8, detail: 'fiber', detailStrength: 0.45, bulk: 1.2, inkDull: 0.1 },
  { id: 'linen', name: '萊妮紋', note: '布紋美術紙', color: '#f3f0e7', rough: 0.86, detail: 'linen', detailStrength: 0.6, bulk: 1.3, inkDull: 0.12 },
  { id: 'felt', name: '蛋殼紋', note: '羊毛氈紋', color: '#f4f1e9', rough: 0.9, detail: 'felt', detailStrength: 1.0, bulk: 1.35, inkDull: 0.14 },
  { id: 'laid', name: '直紋紙', note: '簾紋美術紙', color: '#f1ede2', rough: 0.86, detail: 'laid', detailStrength: 0.9, bulk: 1.3, inkDull: 0.12 },
  { id: 'pearl', name: '珠光紙', note: '金屬珠光', color: '#eeeef2', rough: 0.34, detail: 'coated', detailStrength: 0.05, bulk: 1.05, inkDull: 0.04, metal: 0.45, irid: 0.12, pearl: true, pearlT: 0.9 },
  { id: 'recycled', name: '再生紙', note: '含纖維雜點', color: '#e8e2d2', rough: 0.9, detail: 'speck', detailStrength: 0.55, bulk: 1.3, inkDull: 0.16, colorVar: 0.05 },
  { id: 'tracing', name: '描圖紙', note: '半透明', color: '#f2f5f5', rough: 0.45, detail: 'smooth', detailStrength: 0.1, bulk: 0.9, inkDull: 0.04, opacity: 0.62 },
];

export const LAMINATIONS = [
  { id: 'none', name: '無上膜' },
  { id: 'gloss', name: '亮膜', coat: 1, coatRough: 0.035, detailMul: 0.3 },
  { id: 'matte', name: '霧膜', rough: 0.58, detailMul: 0.5, dull: 0.03 },
  { id: 'soft', name: '觸感膜（絲絨膜）', rough: 0.8, detailMul: 0.45, sheen: 0.15, dull: 0.07 },
  { id: 'varnish', name: '上光油', coat: 0.45, coatRough: 0.14, detailMul: 0.9 },
];

// 箔色以 sRGB 0–1 表示
export const FOILS = {
  gold: { name: '亮金', color: [0.95, 0.77, 0.42], metal: 1, rough: 0.13 },
  mattegold: { name: '霧金', color: [0.86, 0.7, 0.42], metal: 1, rough: 0.42 },
  silver: { name: '亮銀', color: [0.94, 0.94, 0.96], metal: 1, rough: 0.12 },
  mattesilver: { name: '霧銀', color: [0.86, 0.87, 0.89], metal: 1, rough: 0.4 },
  rosegold: { name: '玫瑰金', color: [0.94, 0.68, 0.6], metal: 1, rough: 0.15 },
  copper: { name: '古銅', color: [0.82, 0.5, 0.32], metal: 1, rough: 0.2 },
  red: { name: '亮紅', color: [0.78, 0.1, 0.12], metal: 1, rough: 0.15 },
  blue: { name: '亮藍', color: [0.2, 0.4, 0.88], metal: 1, rough: 0.15 },
  green: { name: '亮綠', color: [0.2, 0.62, 0.38], metal: 1, rough: 0.15 },
  black: { name: '亮黑', color: [0.035, 0.035, 0.04], metal: 0.6, rough: 0.08 },
  // irid：薄膜干涉的強度（細碎的彩紋）；雷射箔主要的彩虹炫光在著色器裡依角度計算（見 holoChunk）
  holo: { name: '雷射（鐳射）', color: [0.92, 0.92, 0.95], metal: 1, rough: 0.08, irid: 0.15 },
  white: { name: '白色色箔', color: [0.96, 0.96, 0.95], metal: 0, rough: 0.45 },
};

// sample: 對應範例圖稿中的哪一個遮罩
// tint：介面上代表這種加工的顏色（圖層色條、展開圖上的範圍標示）
export const FINISHES = {
  foil: { name: '燙金 / 燙箔', tint: '#ff7036', sample: 'title' },
  spotuv: { name: '局部光（UV）', tint: '#bff2f0', sample: 'moon' },
  glitter: { name: '星鑽 / 亮粉 UV', tint: '#92ff5f', sample: 'rings' },
  emboss: { name: '壓凸', tint: '#cff1d2', sample: 'logo' },
  deboss: { name: '壓凹', tint: '#7fd48a', sample: 'logo' },
  whiteink: { name: '白墨', tint: '#f7f9f7', sample: 'title' },
  diecut: { name: '鏤空 / 雷射切割', tint: '#5cc8c2', sample: 'window' },
};

/* ---------- 雜訊 ---------- */

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function pnoise(x, y, P, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % P) + P) % P;
  const a = hash2(m(xi), m(yi), seed), b = hash2(m(xi + 1), m(yi), seed);
  const c = hash2(m(xi), m(yi + 1), seed), d = hash2(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// u,v 在 [0,1) 的可無縫拼接 fbm；P 為最低頻格數
function fbm(u, v, P, oct, seed) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * pnoise(u * P * f, v * P * f, P * f, seed + o * 17);
    n += amp; amp *= 0.5; f *= 2;
  }
  return s / n;
}

/* ---------- 紙紋細節貼圖（無縫、實體尺寸 TILE_MM） ---------- */

export const TILE_MM = 24;
const TILE = 512;
const detailCache = {};

function fiberLayer(count, lenMin, lenMax, width, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rnd() * TILE, y = rnd() * TILE, a = rnd() * Math.PI;
    const l = lenMin + rnd() * (lenMax - lenMin);
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`;
    ctx.lineWidth = width * (0.5 + rnd());
    ctx.beginPath();
    const cx = (rnd() - 0.5) * l * 0.4;
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) {
      ctx.moveTo(x + ox, y + oy);
      ctx.quadraticCurveTo(x + ox + dx / 2 + cx, y + oy + dy / 2 - cx, x + ox + dx, y + oy + dy);
    }
    ctx.stroke();
  }
  const d = ctx.getImageData(0, 0, TILE, TILE).data;
  const out = new Float32Array(TILE * TILE);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

function detailHeight(type) {
  const h = new Float32Array(TILE * TILE);
  const fib = type === 'fiber' || type === 'speck' ? fiberLayer(900, 8, 26, 0.8, 11)
    : type === 'kraft' ? fiberLayer(1600, 14, 60, 1.1, 23) : null;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, i = y * TILE + x;
    let val;
    switch (type) {
      case 'fiber': case 'speck':
        val = fbm(u, v, 24, 4, 3) * 0.7 + fib[i] * 0.5 + fbm(u, v, 96, 2, 9) * 0.3; break;
      case 'kraft':
        val = fbm(u, v, 16, 4, 5) * 0.6 + fib[i] * 0.7 + fbm(u, v, 96, 2, 8) * 0.3; break;
      case 'linen': {
        const n1 = fbm(u, v, 8, 3, 21) * 3, n2 = fbm(u, v, 8, 3, 31) * 3;
        const a = Math.pow(Math.abs(Math.sin(Math.PI * 30 * u + n1)), 0.6);
        const b = Math.pow(Math.abs(Math.sin(Math.PI * 30 * v + n2)), 0.6);
        val = a * 0.55 + b * 0.55 + fbm(u, v, 64, 3, 4) * 0.25; break;
      }
      case 'felt':
        val = Math.pow(fbm(u, v, 24, 4, 12), 1.6) * 1.4 + fbm(u, v, 96, 2, 13) * 0.2; break;
      case 'laid': {
        const lines = 0.5 + 0.5 * Math.sin(2 * Math.PI * 24 * v + fbm(u, v, 4, 2, 7) * 1.5);
        const chain = Math.exp(-Math.pow((u - 0.5) * 24 / 0.35, 2));
        val = lines * 0.6 + chain * 0.6 + fbm(u, v, 48, 3, 6) * 0.3; break;
      }
      case 'twill': { // 斜紋布（桌面用）：45° 的斜向織紋，帶一點紗線粗細不均
        const n = fbm(u, v, 6, 2, 41) * 0.8;
        const rib = 0.5 + 0.5 * Math.sin(2 * Math.PI * 40 * (u + v) + n);
        const thread = 0.5 + 0.5 * Math.sin(2 * Math.PI * 80 * u + fbm(u, v, 12, 2, 43) * 2);
        val = rib * 0.75 + thread * rib * 0.15 + fbm(u, v, 64, 2, 44) * 0.12; break;
      }
      case 'coated': // 塗佈紙：只有極細的顆粒，沒有低頻的起伏
        val = fbm(u, v, 128, 2, 1) * 0.25; break;
      default:
        val = fbm(u, v, 32, 4, 2) * 0.4 + fbm(u, v, 128, 2, 1) * 0.2;
    }
    h[i] = val;
  }
  return h;
}

export function getDetail(type) {
  if (detailCache[type]) return detailCache[type];
  const h = detailHeight(type);
  const data = new Uint8Array(TILE * TILE * 4);
  const k = 7; // 高度轉法線的強度
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const xl = (x + TILE - 1) % TILE, xr = (x + 1) % TILE, yu = (y + TILE - 1) % TILE, yd = (y + 1) % TILE;
    const dx = (h[y * TILE + xr] - h[y * TILE + xl]) * k;
    const dy = (h[yd * TILE + x] - h[yu * TILE + x]) * k;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * TILE + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255;
    data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, TILE, TILE);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  // 紙色不均（牛皮紙、再生紙雜點）
  let tint = null;
  if (type === 'kraft' || type === 'speck') {
    tint = new Float32Array(TILE * TILE);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const i = y * TILE + x, u = x / TILE, v = y / TILE;
      let f = (fbm(u, v, 6, 3, 41) - 0.5) * 1.2 + (h[i] - 0.5) * 0.4;
      if (type === 'speck' && hash2(x, y, 77) > 0.9993) f -= 6;
      tint[i] = f;
    }
    if (type === 'speck') { // 雜點稍微擴散
      const t2 = tint.slice();
      for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
        let m = 0;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) m = Math.min(m, t2[((y + oy + TILE) % TILE) * TILE + (x + ox + TILE) % TILE]);
        tint[y * TILE + x] = Math.min(tint[y * TILE + x], m * 0.6);
      }
    }
  }
  return (detailCache[type] = { tex, tint });
}

/* ---------- 影像 → 陣列 ---------- */

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

// 將上傳圖檔繪製到 pxW×pxH；bleed 為 {x,y} 佔原圖比例（需裁掉的出血）
export function rasterize(src, pxW, pxH, bleed) {
  const c = document.createElement('canvas');
  c.width = pxW; c.height = pxH;
  const ctx = c.getContext('2d');
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const bx = bleed ? sw * bleed.x : 0, by = bleed ? sh * bleed.y : 0;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, bx, by, sw - 2 * bx, sh - 2 * by, 0, 0, pxW, pxH);
  return c;
}

export function readPixels(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
}

// 黑色 / 不透明 = 加工範圍
export function coverage(img, invert) {
  const d = img.data, n = d.length / 4, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    const l = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    out[i] = a * (invert ? l : 1 - l);
  }
  return out;
}

// 由圖稿亮度擷取範圍
export function coverageFromArt(img, mode, thr, invert) {
  const d = img.data, n = d.length / 4, out = new Float32Array(n);
  const soft = 0.04;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    const l = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    let m = mode === 'dark' ? (thr - l) / soft + 0.5 : (l - thr) / soft + 0.5;
    m = clamp(m) * a;
    out[i] = invert ? 1 - m : m;
  }
  return out;
}

export function mirrorX(arr, w, h) {
  const out = new Float32Array(arr.length);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) out[r + x] = arr[r + w - 1 - x];
  }
  return out;
}

// 三次 box blur ≈ 高斯模糊
function boxPass(from, to, w, h, r, horiz) {
  const len = horiz ? w : h, lines = horiz ? h : w;
  const step = horiz ? 1 : w, lineStep = horiz ? w : 1;
  const inv = 1 / (2 * r + 1), last = len - 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    let acc = from[base] * (r + 1);
    for (let k = 1; k <= r; k++) acc += from[base + Math.min(k, last) * step];
    for (let k = 0; k < len; k++) {
      to[base + k * step] = acc * inv;
      acc += from[base + Math.min(last, k + r + 1) * step] - from[base + Math.max(0, k - r) * step];
    }
  }
}

export function blur(src, w, h, r) {
  r = Math.round(r);
  if (r < 1) return src.slice();
  const a = src.slice(), b = new Float32Array(src.length);
  for (let i = 0; i < 3; i++) { boxPass(a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
  return a;
}

/* ---------- 合成 ---------- */

// 某一面所有壓凸/壓凹造成的高度（mm），用來同時算正面與背面透出的起伏
export function reliefHeight(layers, w, h, ppm) {
  let H = null;
  for (const L of layers) {
    if (L.type !== 'emboss' && L.type !== 'deboss') continue;
    const b = blur(L.mask, w, h, (L.params.soft ?? 0.5) * ppm / 2);
    const d = (L.params.depth ?? 0.35) * (L.type === 'emboss' ? 1 : -1);
    if (!H) H = new Float32Array(w * h);
    for (let i = 0; i < H.length; i++) H[i] += b[i] * d;
  }
  return H;
}

function dataTexture(u8, w, h, srgb) {
  const t = new THREE.DataTexture(u8, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * 合成單一面（純運算，不碰 DOM／three.js，也在背景執行緒裡執行，見 createTextureWorker）
 * o: { w, h, ppm, paper, paperRGB, lam, art(RGBA Uint8ClampedArray|null), tint(紙色不均|null), layers:[{type,params,mask}], relief, through, cut }
 * 所有陣列皆為畫布順序（第 0 列在上）；回傳各貼圖的 RGBA 位元組（第 0 列在下）與預覽圖的像素
 */
export function composeSideData(o) {
  const { w, h, ppm, paper, lam, layers } = o;
  const N = w * h;
  const col = new Float32Array(N * 3);
  const rough = new Float32Array(N), metal = new Float32Array(N);
  const coat = new Float32Array(N), coatR = new Float32Array(N);
  const irid = new Float32Array(N), detail = new Float32Array(N);
  const holo = new Float32Array(N); // 雷射箔的比例（彩虹條紋只出現在雷射箔上）
  const height = new Float32Array(N);
  const tint = o.tint;
  const [pr, pg, pb] = o.paperRGB;
  const dull = (paper.inkDull || 0) + (lam.dull || 0);
  const baseRough = lam.rough ?? paper.rough;
  const baseCoat = lam.coat ?? paper.coat ?? 0;
  const baseCoatR = lam.coatRough ?? 0.12;
  const detailBase = lam.detailMul ?? 1;
  const cv = paper.colorVar || 0;
  const ad = o.art;

  for (let y = 0; y < h; y++) {
    const ty = (Math.floor((y / ppm / TILE_MM) * TILE) % TILE) * TILE;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let f = 1;
      if (tint) f = 1 + tint[ty + (Math.floor((x / ppm / TILE_MM) * TILE) % TILE)] * cv;
      let r = pr * f, g = pg * f, b = pb * f;
      if (ad) {
        const a = ad[i * 4 + 3] / 255;
        if (a > 0) {
          let ar = ad[i * 4] / 255, ag = ad[i * 4 + 1] / 255, ab = ad[i * 4 + 2] / 255;
          if (dull > 0) { // 油墨滲入紙纖維：飽和度下降、暗部變淺
            const l = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
            ar += (l - ar) * dull; ag += (l - ag) * dull; ab += (l - ab) * dull;
            const lift = dull * 0.35;
            ar = ar * (1 - lift) + lift * 0.12; ag = ag * (1 - lift) + lift * 0.12; ab = ab * (1 - lift) + lift * 0.12;
          }
          r *= 1 - a + a * ar; g *= 1 - a + a * ag; b *= 1 - a + a * ab;
        }
      }
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
      rough[i] = baseRough; metal[i] = paper.metal || 0; irid[i] = paper.irid || 0;
      coat[i] = baseCoat; coatR[i] = baseCoatR; detail[i] = detailBase;
    }
  }

  // 後加工依圖層順序疊加
  for (const L of layers) {
    const m = L.mask, p = L.params;
    if (L.type === 'foil') {
      const F = FOILS[p.foil] || FOILS.gold;
      const imp = blur(m, w, h, 0.12 * ppm);
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        col[i * 3] += (F.color[0] - col[i * 3]) * a;
        col[i * 3 + 1] += (F.color[1] - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (F.color[2] - col[i * 3 + 2]) * a;
        metal[i] += (F.metal - metal[i]) * a;
        rough[i] += (F.rough - rough[i]) * a;
        coat[i] *= 1 - a;
        irid[i] += ((F.irid || 0) - irid[i]) * a;
        holo[i] += ((F.irid ? 1 : 0) - holo[i]) * a;
        detail[i] *= 1 - 0.65 * a;
        height[i] -= imp[i] * 0.04;
      }
    } else if (L.type === 'spotuv' || L.type === 'glitter') {
      const raised = L.type === 'spotuv' ? (p.raised ?? 0) : 0.4;
      const hm = raised > 0 ? blur(m, w, h, 0.1 * ppm) : null;
      const dens = p.density ?? 0.5;
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        coat[i] += (1 - coat[i]) * a;
        coatR[i] += (0.025 - coatR[i]) * a;
        rough[i] += (0.2 - rough[i]) * a * 0.6;
        const deepen = 1 - 0.07 * a; // UV 油讓顏色更飽和、更深
        col[i * 3] *= deepen; col[i * 3 + 1] *= deepen; col[i * 3 + 2] *= deepen;
        detail[i] *= 1 - a * (0.35 + 0.5 * raised);
        if (hm) height[i] += hm[i] * 0.12 * raised;
        if (L.type === 'glitter') {
          const hv = hash2(i % w, (i / w) | 0, 5);
          if (hv < 0.06 * dens) {
            metal[i] = a; rough[i] = 0.15;
            const s = 0.75 + hv * 3; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1, s);
          }
        }
      }
    } else if (L.type === 'whiteink') {
      for (let i = 0; i < N; i++) {
        const a = m[i] * 0.93; if (a <= 0.002) continue;
        col[i * 3] += (0.95 - col[i * 3]) * a;
        col[i * 3 + 1] += (0.95 - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (0.94 - col[i * 3 + 2]) * a;
        rough[i] += (0.72 - rough[i]) * a;
      }
    }
  }

  if (o.relief) for (let i = 0; i < N; i++) height[i] += o.relief[i];
  if (o.through) for (let i = 0; i < N; i++) height[i] += o.through[i];

  // 打包成貼圖（DataTexture 第 0 列在下，所以寫入時上下翻轉）
  const cU = new Uint8Array(N * 4), ormU = new Uint8Array(N * 4), nU = new Uint8Array(N * 4);
  const coatU = new Uint8Array(N * 4), iridU = new Uint8Array(N * 4);
  const P = new Uint8ClampedArray(N * 4);
  const cut = o.cut;
  const alphaU = cut ? new Uint8Array(N * 4) : null;
  const nk = 2.2; // 起伏視覺強度
  let hasIrid = false;
  for (let i = 0; i < N; i++) if (irid[i] > 0) { hasIrid = true; break; }
  for (let y = 0; y < h; y++) {
    const dstRow = (h - 1 - y) * w;
    const rowU = (y > 0 ? y - 1 : y) * w, rowD = (y < h - 1 ? y + 1 : y) * w;
    const sy = ppm / ((y > 0 ? 1 : 0) + (y < h - 1 ? 1 : 0) || 1) * nk;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (dstRow + x) * 4, i4 = i * 4;
      const r = clamp(col[i * 3]) * 255, g = clamp(col[i * 3 + 1]) * 255, b = clamp(col[i * 3 + 2]) * 255;
      cU[j] = r; cU[j + 1] = g; cU[j + 2] = b; cU[j + 3] = 255;
      P[i4] = r; P[i4 + 1] = g; P[i4 + 2] = b; P[i4 + 3] = 255;
      ormU[j] = 255; ormU[j + 1] = clamp(rough[i], 0.02, 1) * 255; ormU[j + 2] = clamp(metal[i]) * 255; ormU[j + 3] = 255;
      coatU[j] = clamp(coat[i]) * 255; coatU[j + 1] = clamp(coatR[i]) * 255; coatU[j + 3] = 255;
      if (hasIrid) {
        iridU[j] = clamp(irid[i]) * 255;
        // 薄膜厚度：雷射箔用斜向條紋產生彩虹；珠光紙是均勻的雲母塗層，只有細微的顆粒變化（柔和的珠光，不會出現波浪紋）
        const band = 0.5 + 0.5 * Math.sin((x + y * 0.6) / ppm * 0.9 + Math.sin(y / ppm * 0.35) * 2);
        const mica = (paper.pearlT ?? 0.38) + (hash2(x, y, 17) - 0.5) * 0.08;
        iridU[j + 1] = (mica + (band - mica) * holo[i]) * 255;
        iridU[j + 2] = clamp(holo[i]) * 255; // 雷射箔範圍（著色器裡加上隨角度變化的彩虹炫光）
        iridU[j + 3] = 255;
      }
      const xl = x > 0 ? i - 1 : i, xr = x < w - 1 ? i + 1 : i;
      const dx = (height[xr] - height[xl]) * ppm / ((xr - xl) || 1) * nk;
      const dy = (height[rowD + x] - height[rowU + x]) * sy;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nU[j] = (-dx * l * 0.5 + 0.5) * 255;
      nU[j + 1] = (dy * l * 0.5 + 0.5) * 255;
      nU[j + 2] = (l * 0.5 + 0.5) * 255;
      nU[j + 3] = clamp(detail[i]) * 255;
      if (alphaU) {
        const av = (1 - clamp(cut[i])) * 255;
        alphaU[j] = alphaU[j + 1] = alphaU[j + 2] = av; alphaU[j + 3] = 255;
        P[i4 + 3] = Math.max(40, av);
      }
    }
  }
  return { w, h, cU, ormU, nU, coatU, iridU: hasIrid ? iridU : null, alphaU, P };
}

// 由 composeSideData 的結果建立 three.js 貼圖與預覽圖（主執行緒）
export function surfaceFromData(d) {
  const { w, h } = d;
  return {
    map: dataTexture(d.cU, w, h, true),
    orm: dataTexture(d.ormU, w, h, false),
    normal: dataTexture(d.nU, w, h, false),
    coat: dataTexture(d.coatU, w, h, false),
    irid: d.iridU ? dataTexture(d.iridU, w, h, false) : null,
    alpha: d.alphaU ? dataTexture(d.alphaU, w, h, false) : null,
    preview: new ImageData(d.P, w, h),
  };
}

/* ---------- 背景執行緒 ---------- */

// 兩面的起伏與貼圖合成：主執行緒（備援）與背景執行緒共用這一段
// job: { w, h, ppm, paper, lam, paperRGB, tint, out: { art, layers }, in: { art, layers }, cut }
export function composeBoth(job) {
  const { w, h, ppm } = job;
  const relief = { out: reliefHeight(job.out.layers, w, h, ppm), in: reliefHeight(job.in.layers, w, h, ppm) };
  // 另一面的壓凸在這一面透出反向的起伏
  const through = (E) => { if (!E) return null; const r = mirrorX(E, w, h); for (let i = 0; i < r.length; i++) r[i] *= -0.8; return r; };
  const common = { w, h, ppm, paper: job.paper, lam: job.lam, paperRGB: job.paperRGB, tint: job.tint };
  const cut = job.cut;
  return {
    out: composeSideData({ ...common, art: job.out.art, layers: job.out.layers, relief: relief.out, through: through(relief.in), cut }),
    in: composeSideData({ ...common, art: job.in.art, layers: job.in.layers, relief: relief.in, through: through(relief.out), cut: cut && mirrorX(cut, w, h) }),
  };
}

// 材質合成的背景執行緒：程式碼直接取自這個檔案的函式（不另外載入檔案，單檔版也能用）。
// 瀏覽器不允許時回傳 null，由呼叫端改在主執行緒計算
export function createTextureWorker() {
  try {
    const fns = [hash2, boxPass, blur, mirrorX, reliefHeight, composeSideData, composeBoth];
    const src = [
      `const clamp = ${clamp.toString()};`,
      `const TILE_MM = ${TILE_MM}, TILE = ${TILE};`,
      `const FOILS = ${JSON.stringify(FOILS)};`,
      ...fns.map((f) => f.toString()),
      `self.onmessage = (e) => {
        const { id, job } = e.data;
        try {
          const r = composeBoth(job);
          const list = [];
          for (const s of [r.out, r.in]) for (const k of ['cU', 'ormU', 'nU', 'coatU', 'iridU', 'alphaU', 'P']) if (s[k]) list.push(s[k].buffer);
          self.postMessage({ id, r }, list);
        } catch (err) { self.postMessage({ id, error: String(err && err.stack || err) }); }
      };`,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    return w;
  } catch {
    return null;
  }
}

/* ---------- 紙張材質（含紙紋細節法線注入） ---------- */

const detailChunk = THREE.ShaderChunk.normal_fragment_maps.replace(
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n\tmapN.xy *= normalScale;',
  `vec4 nmS = texture2D( normalMap, vNormalMapUv );
	vec3 mapN = nmS.xyz * 2.0 - 1.0;
	vec3 dN = texture2D( detailMap, vNormalMapUv * detailRepeat ).xyz * 2.0 - 1.0;
	mapN.xy = mapN.xy * normalScale + dN.xy * detailStrength * nmS.a;`
);

// 雷射箔：銀色金屬底，彩虹只出現在反光強的地方（像真實的雷射箔：打到光、映出亮處的部分才有虹光，其餘是銀色）。
// 光照算完後，依反射光（specular）的亮度決定彩虹的比例，色相隨觀看角度與位置大片、緩慢地變化。
// 範圍存在 iridescence 貼圖的藍色通道
const holoChunk = `
#ifdef USE_IRIDESCENCEMAP
{
  float hb = texture2D( iridescenceMap, vIridescenceMapUv ).b;
  if ( hb > 0.004 ) {
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float L = dot( spec, vec3( 0.2126, 0.7152, 0.0722 ) );
    float w = smoothstep( 0.35, 1.4, L ); // 只有亮的反光才帶彩虹
    float nv = dot( normalize( vNormal ), normalize( vViewPosition ) );
    vec2 p = vViewPosition.xy;
    float hue = nv * 1.1 + p.x * 0.6 - p.y * 0.4 + 0.12 * sin( p.x * 2.1 + p.y * 1.3 );
    vec3 rb = 0.5 + 0.5 * cos( 6.28318 * ( hue + vec3( 0.0, 0.33, 0.67 ) ) );
    vec3 tint = mix( vec3( 1.0 ), rb * 1.3 + 0.1, 0.55 * w );
    // 銀底偏一點冷紫（雷射箔常見的底色）
    tint *= vec3( 0.975, 0.975, 1.03 );
    outgoingLight += spec * ( tint - 1.0 ) * hb;
  }
}
#endif
`;

export function createPaperMaterial() {
  const u = {
    detailMap: { value: null },
    detailRepeat: { value: new THREE.Vector2(1, 1) },
    detailStrength: { value: 0.5 },
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 1 });
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\nuniform sampler2D detailMap;\nuniform vec2 detailRepeat;\nuniform float detailStrength;')
      .replace('#include <normal_fragment_maps>', detailChunk)
      .replace('#include <opaque_fragment>', holoChunk + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'paper-detail-holo';
  return m;
}

export function applySurface(mat, s, o) {
  for (const k of ['map', 'roughnessMap', 'normalMap', 'clearcoatMap', 'iridescenceMap', 'alphaMap']) {
    const t = mat[k];
    if (t && !Object.values(s).includes(t) && k !== 'metalnessMap') t.dispose();
  }
  const hadAlpha = !!mat.alphaMap, hadIrid = !!mat.iridescenceMap;
  mat.map = s.map;
  mat.roughnessMap = s.orm; mat.metalnessMap = s.orm;
  mat.normalMap = s.normal;
  mat.clearcoatMap = s.coat; mat.clearcoatRoughnessMap = s.coat;
  mat.iridescence = s.irid ? 1 : 0;
  mat.iridescenceMap = s.irid; mat.iridescenceThicknessMap = s.irid;
  mat.iridescenceIOR = 1.8; mat.iridescenceThicknessRange = [180, 820];
  mat.alphaMap = s.alpha;
  mat.alphaTest = s.alpha ? 0.5 : 0;
  mat.transparent = o.opacity < 1;
  mat.opacity = o.opacity;
  mat.depthWrite = o.opacity >= 1;
  // 絨光（sheen）從 0 變成非 0 會讓材質重新編譯著色器（換上膜時卡一下），所以最小保留一個看不出來的值
  mat.sheen = Math.max(o.sheen, 1e-4); mat.sheenRoughness = 0.85; mat.sheenColor.set(0xffffff); // 觸感膜只要極淡的絨光，太強會像塑膠
  mat.userData.u.detailMap.value = o.detailTex;
  mat.userData.u.detailRepeat.value.set(o.repeatX, o.repeatY);
  mat.userData.u.detailStrength.value = o.detailStrength;
  if (hadAlpha !== !!s.alpha || hadIrid !== !!s.irid) mat.needsUpdate = true;
  mat.needsUpdate = true;
}
