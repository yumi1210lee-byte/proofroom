// 紙材、上膜、後加工的資料表，以及把「圖稿 + 遮罩」合成為 PBR 貼圖的流程
import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/* ---------- 紙材 ---------- */
// rough: 表面粗糙度；detail: 紙紋種類；bulk: 每 gsm 的厚度 (µm)；inkDull: 油墨吸收造成的色彩變鈍程度
// colorVar：紙色不均的程度（畫在紙紋貼圖的透明度裡，貼近看仍然細緻）；white：可以鋪白墨底的紙，值是預設的鋪法（見 WHITE_MODES）
// foil：裱銀箔的卡紙。metal 不到 1，留一點漫射，反射到暗處時才不會整片變黑；紙紋另外疊一層大片的起伏
// core：紙芯與未裱面的顏色（銀箔卡是白卡裱銀箔，切邊與背面是白的）
// 前五種是常用紙材，其餘（art）在介面上歸為美術紙材
// red：紅包專用紙，只出現在紅包袋。紙本身就是紅的，圖案直接印或燙在上面；print 是印在正面的花紋（見 patterns.js）：油墨的顏色、金屬感與粗糙度，both 是兩面都有
// 有 core 的是單面染紅、背面與切邊為白（依紅包紙商的規格表），其餘整張紙都是紅的
export const PAPERS = [
  { id: 'coated-gloss', name: '銅版紙', note: '亮面塗佈', color: '#fbfbf9', rough: 0.24, coat: 0.45, detail: 'none', detailStrength: 0, bulk: 0.9, inkDull: 0 },
  { id: 'coated-matte', name: '雪銅紙', note: '霧面塗佈', color: '#f8f8f5', rough: 0.62, detail: 'coated', detailStrength: 0.03, bulk: 1.0, inkDull: 0.03 },
  { id: 'uncoated', name: '模造紙', note: '道林・無塗佈', color: '#f6f4ec', rough: 0.88, detail: 'fiber', detailStrength: 0.5, bulk: 1.25, inkDull: 0.14 },
  { id: 'linen', name: '萊妮紙', note: '細十字布紋', color: '#f5f2ea', rough: 0.86, detail: 'linen', detailStrength: 0.62, bulk: 1.3, inkDull: 0.12, colorVar: 0.09 },
  { id: 'laid', name: '直紋紙', note: '簾紋', color: '#f1ede2', rough: 0.86, detail: 'laid', detailStrength: 0.9, bulk: 1.3, inkDull: 0.12 },
  { id: 'kraft', art: true, name: '牛皮紙', note: '未漂白', color: '#b18c68', rough: 0.9, detail: 'kraft', detailStrength: 0.4, bulk: 1.3, inkDull: 0.16, colorVar: 0.2, white: 'whites' },
  { id: 'black', art: true, name: '黑卡紙', note: '全透黑', color: '#1d1d1f', rough: 0.8, detail: 'fiber', detailStrength: 0.45, bulk: 1.2, inkDull: 0.1, white: 'all' },
  { id: 'felt', art: true, name: '蛋殼紋', note: '羊毛氈紋', color: '#f4f1e9', rough: 0.9, detail: 'felt', detailStrength: 1.0, bulk: 1.35, inkDull: 0.14 },
  { id: 'pearl', art: true, name: '珠光紙', note: '金屬珠光', color: '#eeeef2', rough: 0.34, detail: 'coated', detailStrength: 0.05, bulk: 1.05, inkDull: 0.04, metal: 0.45, irid: 0.12, pearl: true, pearlT: 0.9 },
  { id: 'silver', art: true, name: '銀箔卡', note: '白卡裱銀箔', color: '#bcbec1', rough: 0.17, detail: 'foil', detailStrength: 0.055, foil: true, bulk: 1.05, inkDull: 0, metal: 0.7, white: 'whites', core: '#f3f2ee' },
  { id: 'recycled', art: true, name: '再生紙', note: '含纖維雜點', color: '#e8e2d2', rough: 0.9, detail: 'speck', detailStrength: 0.55, bulk: 1.3, inkDull: 0.16, colorVar: 0.05 },
  { id: 'red-phoenix', red: true, name: '鳳花紋', note: '金羽紋・背白', color: '#d91c0a', rough: 0.6, detail: 'coated', detailStrength: 0.08, bulk: 1.15, inkDull: 0.05, white: 'none', core: '#f3efec', print: { kind: 'phoenix', color: '#f08a4e', metal: 0.35, rough: 0.4 } },
  { id: 'red-maple', red: true, name: '楓葉紋', note: '細線葉片・背白', color: '#d6261c', rough: 0.58, detail: 'coated', detailStrength: 0.08, bulk: 1.15, inkDull: 0.05, white: 'none', core: '#f3efec', print: { kind: 'maple', color: '#f3957a', metal: 0.3, rough: 0.4 } },
  { id: 'red-strand', red: true, name: '金絲紋', note: '棉絲紋・背白', color: '#cf1607', rough: 0.68, detail: 'coated', detailStrength: 0.12, bulk: 1.2, inkDull: 0.06, white: 'none', core: '#f3efec', print: { kind: 'strand', color: '#f0ab78', metal: 0.3, rough: 0.42 } },
  { id: 'red-velvet', red: true, name: '絲絨紋', note: '素面細壓紋', color: '#c61518', rough: 0.74, detail: 'satin', detailStrength: 0.6, bulk: 1.3, inkDull: 0.08, white: 'none' },
  { id: 'red-star', red: true, name: '滿天星', note: '銀色亮點', color: '#b8172f', rough: 0.68, detail: 'fiber', detailStrength: 0.22, bulk: 1.2, inkDull: 0.06, white: 'none', print: { kind: 'star', color: '#f4e4e2', metal: 0.75, rough: 0.25, both: true } },
  { id: 'red-linen', red: true, name: '紅萊妮', note: '細十字布紋', color: '#b5142b', rough: 0.8, detail: 'linen', detailStrength: 0.55, bulk: 1.3, inkDull: 0.1, white: 'none', colorVar: 0.06 },
];

// 白墨底：先印一層不透明的白，再印彩色。沒有鋪白的地方，油墨是半透明的，會透出牛皮、黑卡或銀箔的底
export const WHITE_MODES = {
  whites: '只印圖稿中的白色',
  all: '圖稿有畫面的地方全部鋪底',
  upload: '上傳白墨圖層',
  none: '不印白墨',
};

export const LAMINATIONS = [
  { id: 'none', name: '無上膜' },
  { id: 'gloss', name: '亮膜', coat: 1, coatRough: 0.035, detailMul: 0.3 },
  { id: 'matte', name: '霧膜', rough: 0.58, metalRough: 0.4, detailMul: 0.5, dull: 0.03 },
  { id: 'soft', name: '觸感膜（絲絨膜）', rough: 0.8, metalRough: 0.48, detailMul: 0.45, sheen: 0.15, dull: 0.07 },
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

// 冷燙的底箔：多半燙銀，再把彩色疊印上去
export const COLD_FOILS = ['silver', 'gold', 'holo'];
// 冷燙上面疊印的顏色
export const COLD_OVER = { art: '疊印圖稿的彩色', grad: '疊印漸層', solid: '疊印單色', none: '不疊印（原箔色）' };
// 立體燙金的作法：用公母模壓紙，背面會出現相反的起伏
export const FOIL3D_WAYS = {
  up: { name: '打凸燙金', depth: 0.35 },
  down: { name: '打凹燙金', depth: 0.3 },
};
// 立體浮金：箔鋪在一層厚膜上，沒有壓到紙，背面平整；只有金、銀兩種
export const RAISE_FOILS = ['gold', 'silver'];

// sample: 對應範例圖稿中的哪一個遮罩
// tint：介面上代表這種加工的顏色（圖層色條、展開圖上的範圍標示）
export const FINISHES = {
  foil: { name: '燙金 / 燙箔', tint: '#ff7036', sample: 'title' },
  raisefoil: { name: '立體浮金 / 浮銀', tint: '#ffd76a', sample: 'title' },
  foil3d: { name: '立體燙金 / 燙銀', tint: '#ffb02e', sample: 'title' },
  coldfoil: { name: '冷燙', tint: '#b7a6ff', sample: 'moon' },
  spotuv: { name: '局部光（UV）', tint: '#bff2f0', sample: 'moon' },
  glitter: { name: '星鑽 / 亮粉 UV', tint: '#92ff5f', sample: 'rings' },
  emboss: { name: '壓凸', tint: '#cff1d2', sample: 'logo' },
  deboss: { name: '壓凹', tint: '#7fd48a', sample: 'logo' },
  whiteink: { name: '上層白墨', tint: '#f7f9f7', sample: 'title' },
  punch: { name: '打洞', tint: '#e6007e' },
  round: { name: '圓角', tint: '#e6007e' },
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
const TILE = 512, FINE = 1024; // 牛皮紙的纖維與萊妮紙的布紋很細，用兩倍的解析度
const detailCache = {};

// flow：纖維順著抄紙方向的程度（0 = 任意方向）
function fiberLayer(count, lenMin, lenMax, width, seed, TILE = 512, flow = 0) {
  const c = document.createElement('canvas');
  c.width = c.height = TILE;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rnd() * TILE, y = rnd() * TILE, a = flow ? (rnd() + rnd() + rnd() - 1.5) * Math.PI * (1 - flow) : rnd() * Math.PI;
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

// 萊妮紙（依台灣紙商的紙樣照片）：成紙後用鋼輥壓上細麻布的織紋。底是筆直、很細的十字網，
// 其中有些紗線會有一段特別突起，形成長短不一的橫線與直線
const THREADS = 48; // 每 24 mm 的紗線數（0.5 mm 一條）
const ramp = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function linenHeight(u, v) {
  const yarn = (across, along, seed) => {
    const p = across * THREADS + (pnoise(along * 8, across * 8, 8, seed) - 0.5) * 0.22, k = Math.floor(p), f = p - k, id = (k + THREADS) % THREADS;
    const proud = ramp(pnoise(along * 5, 0.5, 5, seed + 100 + id * 13), 0.52, 0.72) * (0.35 + 0.65 * hash2(id, 9, seed)); // 突起的一段
    const slub = pnoise(along * 40, 0.5, 40, seed + 900 + id * 7);
    return Math.pow(Math.sin(Math.PI * f), 0.8) * (0.2 + 0.16 * hash2(id, 3, seed) + 0.14 * slub + 0.6 * proud);
  };
  const w = yarn(u, v, 51), e = yarn(v, u, 61);
  return Math.max(w, e) * 0.75 + (w + e) * 0.25;
}

function detailHeight(type, TILE) {
  const h = new Float32Array(TILE * TILE);
  const fib = type === 'fiber' || type === 'speck' ? fiberLayer(900, 8, 26, 0.8, 11)
    : type === 'kraft' ? fiberLayer(9000, 6, 28, 0.9, 23, TILE, 0.3) : null;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, i = y * TILE + x;
    let val;
    switch (type) {
      case 'fiber': case 'speck':
        val = fbm(u, v, 24, 4, 3) * 0.7 + fib[i] * 0.5 + fbm(u, v, 96, 2, 9) * 0.3; break;
      case 'kraft':
        val = fib[i] * 0.4 + fbm(u, v, 160, 2, 8) * 0.5 + fbm(u, v, 40, 2, 9) * 0.35; break;
      case 'linen':
        val = linenHeight(u, v) + pnoise(u * 256, v * 256, 256, 4) * 0.08; break;
      case 'foil': { // 裱在卡紙上的銀箔（依實拍）：近似鏡面，但底紙的纖維會透上來，形成 1 mm 以下的細皺與小凹凸，另有和緩的大片起伏
        const crease = (n, seed) => 1 - Math.abs(pnoise(u * n + pnoise(u * 20, v * 20, 20, seed + 5) * 1.2, v * n, n, seed) * 2 - 1);
        val = pnoise(u * 4, v * 4, 4, 15) * 1.3 + crease(34, 18) * 0.12 + crease(68, 19) * 0.1 + pnoise(u * 120, v * 120, 120, 20) * 0.06; break;
      }
      case 'none':
        val = 0; break;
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
      case 'satin': { // 絲絨紋（紅包紙）：很細、略斜的短橫紋，像緞面的織理
        const s = v * 100 + u * 30 + (pnoise(u * 20, v * 20, 20, 81) - 0.5) * 1.6;
        val = (0.5 + 0.5 * Math.sin(2 * Math.PI * s)) * (0.25 + 0.75 * pnoise(u * 60, v * 60, 60, 82)) * 0.55 + pnoise(u * 160, v * 160, 160, 83) * 0.25; break;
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

// 紙色深淺：牛皮紙是深淺交雜的細纖維，再生紙有雜點，萊妮紙凹處較暗。沒有時回傳 null
function detailShade(type, h, TILE) {
  if (type !== 'kraft' && type !== 'speck' && type !== 'linen') return null;
  const out = new Float32Array(TILE * TILE);
  if (type === 'linen') { for (let i = 0; i < out.length; i++) out[i] = (h[i] - 0.4) * 2; return out; }
  const kraft = type === 'kraft';
  const light = kraft && fiberLayer(9000, 6, 28, 0.9, 23, TILE, 0.3), dark = kraft && fiberLayer(7000, 5, 24, 0.9, 71, TILE, 0.3);
  const fleck = kraft && fiberLayer(150, 5, 22, 1.5, 137, TILE, 0.3); // 少數深色的木質碎屑
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const i = y * TILE + x, u = x / TILE, v = y / TILE;
    out[i] = kraft ? (fbm(u, v, 24, 3, 41) - 0.5) * 0.6 + (fbm(u, v, 128, 2, 43) - 0.5) * 1.8 + light[i] * 1.5 - dark[i] * 1.9 - fleck[i] * 2.4
      : (fbm(u, v, 6, 3, 41) - 0.5) * 1.2 + (h[i] - 0.5) * 0.4;
  }
  if (type === 'speck') { // 雜點稍微擴散
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      if (hash2(x, y, 77) <= 0.9993) continue;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) out[((y + oy + TILE) % TILE) * TILE + (x + ox + TILE) % TILE] -= 3.6;
    }
  }
  return out;
}

export function getDetail(type) {
  if (detailCache[type]) return detailCache[type];
  const TILE = type === 'kraft' || type === 'linen' || type === 'foil' ? FINE : 512;
  const h = detailHeight(type, TILE), shade = detailShade(type, h, TILE);
  const data = new Uint8Array(TILE * TILE * 4);
  const k = 7 * (TILE / 512); // 高度轉法線的強度
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const xl = (x + TILE - 1) % TILE, xr = (x + 1) % TILE, yu = (y + TILE - 1) % TILE, yd = (y + 1) % TILE;
    const dx = (h[y * TILE + xr] - h[y * TILE + xl]) * k;
    const dy = (h[yd * TILE + x] - h[yu * TILE + x]) * k;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * TILE + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255;
    data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    data[i + 3] = shade ? clamp(0.5 + shade[y * TILE + x] / 8) * 255 : 127.5; // 紙色深淺（0.5 = 不變）
  }
  const tex = new THREE.DataTexture(data, TILE, TILE);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return (detailCache[type] = { tex });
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

// 遮罩內每一點到邊緣的距離（像素，超過 max 不再細算），圓弧浮雕用
function edgeDistance(m, w, h, max) {
  const D = new Float32Array(m.length), S = Math.SQRT2;
  for (let i = 0; i < D.length; i++) D[i] = m[i] > 0.98 ? max : m[i] > 0.02 ? m[i] : 0; // 邊緣半透明的像素當作不到一格，斜線才平順
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - w] + 1, D[i - w - 1] + S, D[i - w + 1] + S); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], D[i + 1] + 1, D[i + w] + 1, D[i + w + 1] + S, D[i + w - 1] + S); }
  return D;
}

// 立體燙金的起伏（mm）。flat：平台，只有邊緣是斜的；round：由邊緣往中間隆起的圓弧
function foilRelief(L, w, h, ppm) {
  const p = L.params, raise = L.type === 'raisefoil', d = (p.depth ?? 0.35) * (!raise && p.way === 'down' ? -1 : 1);
  if (!raise && p.shape !== 'round') { const b = blur(L.mask, w, h, 0.22 * ppm); for (let i = 0; i < b.length; i++) b[i] *= d; return b; }
  const R = (raise ? 0.7 : 1.8) * ppm, D = edgeDistance(L.mask, w, h, R);
  for (let i = 0; i < D.length; i++) { const t = 1 - Math.min(1, D[i] / R); D[i] = d * (1 - t * t); }
  return blur(D, w, h, 0.15 * ppm);
}

/* ---------- 合成 ---------- */

// 某一面所有壓凸／壓凹／立體燙金造成的高度（mm），用來同時算正面與背面透出的起伏
export function reliefHeight(layers, w, h, ppm) {
  let H = null;
  for (const L of layers) {
    const f3 = L.type === 'foil3d'; // 立體浮金沒有壓到紙，背面看不出來，不算在這裡
    if (!f3 && L.type !== 'emboss' && L.type !== 'deboss') continue;
    const b = f3 ? foilRelief(L, w, h, ppm) : blur(L.mask, w, h, (L.params.soft ?? 0.5) * ppm / 2);
    const d = f3 ? 1 : (L.params.depth ?? 0.35) * (L.type === 'emboss' ? 1 : -1);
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
 * o: { w, h, ppm, paper, paperRGB, print(紙上印的花紋：{ mask: 0–255, rgb, metal, rough }|null), lam, art(RGBA Uint8ClampedArray|null), white(白墨底的範圍 0–1|null), layers:[{type,params,mask}], relief, through, cut }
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
  const mirror = new Float32Array(N); // 冷燙箔的比例（著色器裡加上棚燈的光帶）
  const tone = new Float32Array(N).fill(1); // 紙色深淺透出來的比例（白墨與箔蓋住的地方看不到）
  const W = o.white, foilBoard = paper.foil;
  const [pr, pg, pb] = o.paperRGB;
  const dull0 = (paper.inkDull || 0) + (lam.dull || 0);
  const baseRough = foilBoard ? lam.metalRough ?? paper.rough : lam.rough ?? paper.rough; // 霧膜在金屬上仍有光澤
  const baseCoat = lam.coat ?? paper.coat ?? 0;
  const baseCoatR = lam.coatRough ?? 0.12;
  const detailBase = lam.detailMul ?? 1;
  const ad = o.art, pt = o.print;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // 白墨印在紙與彩色之間：蓋住紙色（或銀箔），彩色才不會被底色吃掉。白墨本身帶一點灰、不完全遮蓋
      const k = W ? W[i] * 0.97 : 0;
      const q = pt ? pt.mask[i] / 255 : 0; // 紅包紙的花紋：先印在紙上，圖稿再印上去
      const qr = pr + ((pt ? pt.rgb[0] : 0) - pr) * q, qg = pg + ((pt ? pt.rgb[1] : 0) - pg) * q, qb = pb + ((pt ? pt.rgb[2] : 0) - pb) * q;
      let r = qr + (0.945 - qr) * k, g = qg + (0.945 - qg) * k, b = qb + (0.94 - qb) * k;
      let me = ((paper.metal || 0) + (pt ? pt.metal * q : 0)) * (1 - k);
      if (ad) {
        const a = ad[i * 4 + 3] / 255;
        if (a > 0) {
          let ar = ad[i * 4] / 255, ag = ad[i * 4 + 1] / 255, ab = ad[i * 4 + 2] / 255;
          const dull = dull0 * (1 - 0.6 * k);
          if (dull > 0) { // 油墨滲入紙纖維：飽和度下降、暗部變淺
            const l = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
            ar += (l - ar) * dull; ag += (l - ag) * dull; ab += (l - ab) * dull;
            const lift = dull * 0.35;
            ar = ar * (1 - lift) + lift * 0.12; ag = ag * (1 - lift) + lift * 0.12; ab = ab * (1 - lift) + lift * 0.12;
          }
          r *= 1 - a + a * ar; g *= 1 - a + a * ag; b *= 1 - a + a * ab;
          if (foilBoard) me *= 1 - a * 0.6 * (1 - Math.max(ar, ag, ab)); // 濃重的深色會遮住金屬光
        }
      }
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
      const ro = pt ? baseRough + (Math.min(pt.rough, baseRough) - baseRough) * q : baseRough;
      rough[i] = ro + (Math.max(baseRough, Math.min(baseRough + 0.3, 0.62)) - ro) * k; metal[i] = me; irid[i] = (paper.irid || 0) * (1 - k); tone[i] = 1 - k;
      coat[i] = baseCoat; coatR[i] = baseCoatR; detail[i] = detailBase * (1 - 0.35 * k);
    }
  }

  // 後加工依圖層順序疊加
  for (const L of layers) {
    const m = L.mask, p = L.params;
    if (L.type === 'coldfoil') {
      // 冷燙：先上膠貼箔、再印彩色，最後才上膜。表面沒有壓痕，紙紋會透出來；彩色油墨半透明，箔的金屬光從底下透上來
      const F = FOILS[p.foil] || FOILS.silver, over = p.over || 'art';
      const c1 = p.c1 || [1, 1, 1], c2 = over === 'grad' ? p.c2 || c1 : c1;
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      if (over === 'grad') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const gx = p.dir === 'v' ? 0 : 1 / Math.max(1, x1 - x0), gy = p.dir === 'h' ? 0 : 1 / Math.max(1, y1 - y0), gk = gx && gy ? 0.5 : 1;
      const Fr = Math.max(F.rough - 0.02, (lam.metalRough || 0) * 0.8);
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        let r = 1, g = 1, b = 1;
        if (over === 'art') {
          if (ad) { const k = ad[i * 4 + 3] / 255; r = 1 - k + k * ad[i * 4] / 255; g = 1 - k + k * ad[i * 4 + 1] / 255; b = 1 - k + k * ad[i * 4 + 2] / 255; }
        } else if (over !== 'none') {
          const t = over === 'grad' ? clamp(((i % w - x0) * gx + (((i / w) | 0) - y0) * gy) * gk) : 0;
          r = c1[0] + (c2[0] - c1[0]) * t; g = c1[1] + (c2[1] - c1[1]) * t; b = c1[2] + (c2[2] - c1[2]) * t;
        }
        col[i * 3] += (F.color[0] * r - col[i * 3]) * a;
        col[i * 3 + 1] += (F.color[1] * g - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (F.color[2] * b - col[i * 3 + 2]) * a;
        metal[i] += (F.metal * (1 - 0.6 * (1 - Math.max(r, g, b))) - metal[i]) * a; // 濃重的深色會遮住金屬光
        rough[i] += (Fr - rough[i]) * a;
        irid[i] += ((F.irid || 0) - irid[i]) * a;
        holo[i] += ((F.irid ? 1 : 0) - holo[i]) * a;
        tone[i] *= 1 - a;
        detail[i] *= 1 - 0.55 * a; mirror[i] += (1 - mirror[i]) * a;
      }
    } else if (L.type === 'foil' || L.type === 'foil3d' || L.type === 'raisefoil') {
      const F = FOILS[p.foil] || FOILS.gold;
      const flat = L.type === 'foil', raise = L.type === 'raisefoil';
      const imp = flat ? blur(m, w, h, 0.12 * ppm) : raise ? foilRelief(L, w, h, ppm) : null; // 打凸、打凹的起伏在 reliefHeight
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        col[i * 3] += (F.color[0] - col[i * 3]) * a;
        col[i * 3 + 1] += (F.color[1] - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (F.color[2] - col[i * 3 + 2]) * a;
        metal[i] += (F.metal - metal[i]) * a;
        rough[i] += (F.rough - rough[i]) * a;
        coat[i] *= 1 - a; mirror[i] *= 1 - a;
        irid[i] += ((F.irid || 0) - irid[i]) * a;
        holo[i] += ((F.irid ? 1 : 0) - holo[i]) * a;
        detail[i] *= 1 - (raise ? 0.95 : flat ? 0.65 : 0.8) * a; // 厚膜會把紙紋填平
        tone[i] *= 1 - a;
        if (imp) height[i] += imp[i] * (flat ? -0.04 : 1);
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
        metal[i] *= 1 - a; tone[i] *= 1 - a; mirror[i] *= 1 - a;
      }
    }
  }

  if (o.relief) for (let i = 0; i < N; i++) height[i] += o.relief[i];
  if (o.through) for (let i = 0; i < N; i++) height[i] += o.through[i];
  // 立體燙金轉折很急的邊緣：反光散開一點，斜看時才不會變成一排閃爍的小點
  for (const L of layers) if (L.type === 'foil3d' || L.type === 'raisefoil') for (let i = w; i < N - w; i++) {
    if (L.mask[i] <= 0.02) continue;
    const bend = Math.abs(height[i - 1] + height[i + 1] + height[i - w] + height[i + w] - 4 * height[i]) * ppm * 2.2;
    rough[i] = Math.max(rough[i], Math.min(0.5, Math.sqrt(rough[i] * rough[i] + bend * bend * 0.5)));
  }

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
      coatU[j] = clamp(coat[i]) * 255; coatU[j + 1] = clamp(coatR[i]) * 255; coatU[j + 2] = clamp(tone[i]) * 255; coatU[j + 3] = 255 - clamp(mirror[i]) * 255;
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
// job: { w, h, ppm, lam, out: { art, layers, white, paper, paperRGB }, in: { … }, cut }
export function composeBoth(job) {
  const { w, h, ppm } = job;
  const relief = { out: reliefHeight(job.out.layers, w, h, ppm), in: reliefHeight(job.in.layers, w, h, ppm) };
  // 另一面的壓凸在這一面透出反向的起伏
  const through = (E) => { if (!E) return null; const r = mirrorX(E, w, h); for (let i = 0; i < r.length; i++) r[i] *= -0.8; return r; };
  const common = { w, h, ppm, lam: job.lam };
  const face = (f) => ({ art: f.art, layers: f.layers, white: f.white, paper: f.paper, paperRGB: f.paperRGB, print: f.print });
  const cut = job.cut;
  return {
    out: composeSideData({ ...common, ...face(job.out), relief: relief.out, through: through(relief.in), cut }),
    in: composeSideData({ ...common, ...face(job.in), relief: relief.in, through: through(relief.out), cut: cut && mirrorX(cut, w, h) }),
  };
}

// 材質合成的背景執行緒：程式碼直接取自這個檔案的函式（不另外載入檔案，單檔版也能用）。
// 瀏覽器不允許時回傳 null，由呼叫端改在主執行緒計算
export function createTextureWorker() {
  try {
    const fns = [hash2, boxPass, blur, mirrorX, edgeDistance, foilRelief, reliefHeight, composeSideData, composeBoth];
    const src = [
      `const clamp = ${clamp.toString()};`,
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
	if ( detailWave > 0.0 ) dN.xy += mat2( 0.8, 0.6, -0.6, 0.8 ) * ( texture2D( detailMap, mat2( 0.8, 0.6, -0.6, 0.8 ) * vNormalMapUv * detailRepeat * 0.31 ).xy * 2.0 - 1.0 ) * 1.5; // 銀箔：疊一層更大的起伏，看不出重複
	mapN.xy = mapN.xy * normalScale + dN.xy * detailStrength * nmS.a;`
);

// 紙色深淺：取自紙紋貼圖的透明度，另外用放大、模糊的一層打散重複感。白墨與箔蓋住的地方不顯示（光油貼圖的藍色通道）
const toneChunk = `
#ifdef USE_NORMALMAP
{
  vec2 tuv = vNormalMapUv * detailRepeat;
  float tn = texture2D( detailMap, tuv ).a + ( texture2D( detailMap, mat2( 0.8, 0.6, -0.6, 0.8 ) * tuv * 0.37, 1.5 ).a - 0.5 ) * 0.5 - 0.5;
  float show = 1.0;
  #ifdef USE_CLEARCOATMAP
    show = texture2D( clearcoatMap, vClearcoatMapUv ).b;
  #endif
  diffuseColor.rgb *= max( 0.0, 1.0 + tn * 8.0 * toneStrength * show );
}
#endif
`;

// 銀箔卡：反光由清楚的鏡面與一層寬而柔的散射組成，過亮的地方壓下來；
// 這樣平放時不會整片爆白，直立面映到暗處時也看得出是銀色
const foilChunk = `
if ( detailWave > 0.0 ) {
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    vec3 broad = getIBLRadiance( geometryViewDir, geometryNormal, 0.85 );
    vec3 both = mix( radiance, broad, 0.3 );
    radiance = mix( radiance, both / ( 1.0 + 2.2 * both ) * 1.35, metalnessFactor );
  #endif
}
`;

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

// 冷燙：平放的箔面在正上方看時，整片反射到同樣的亮度，會像一塊平的灰色。
// 實際拍攝時燈就在旁邊，箔面上會有一道道亮暗的光帶；這裡依位置與反射方向算出光帶，隨視角移動。
// 上了霧膜、觸感膜會變柔、變弱。範圍存在光油貼圖的透明度（1 = 沒有冷燙）
const mirrorChunk = `
#ifdef USE_CLEARCOATMAP
{
  float fm = 1.0 - texture2D( clearcoatMap, vClearcoatMapUv ).a;
  if ( fm > 0.004 ) {
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    mat3 toWorld = transpose( mat3( viewMatrix ) );
    vec3 wp = cameraPosition - toWorld * vViewPosition;
    vec3 rd = toWorld * reflect( -normalize( vViewPosition ), normalize( normal ) );
    // 光帶稍微彎曲、寬窄不一：箔面不是完全平的，燈也不只一盞
    vec3 q = wp * 3.1;
    float wave = 0.10 * sin( q.x * 1.3 - q.z * 0.9 + q.y ) + 0.05 * sin( q.x * 0.7 + q.z * 2.3 + 1.1 );
    float s = dot( wp, vec3( 0.80, 0.75, 0.62 ) ) / foilSpan + dot( rd, vec3( 0.95, 0.35, 0.80 ) ) * 1.15 + wave;
    float soft = smoothstep( 0.08, 0.6, material.roughness );
    float a = 0.5 + 0.5 * sin( s * 6.28318 ), b = 0.5 + 0.5 * sin( s * 14.6 + 1.7 );
    float band = mix( 0.72 + 1.9 * pow( a, 2.0 ) + 0.75 * pow( b, 4.0 ), 0.9 + 0.55 * a, soft );
    vec3 tone = diffuseColor.rgb;
    vec3 hot = mix( tone, vec3( max( tone.r, max( tone.g, tone.b ) ) ), 0.5 ); // 最亮的地方偏白，看得出是金屬
    vec3 lit = ( spec * 0.85 + tone * 0.16 ) * band + hot * 0.42 * pow( a, 6.0 ) * ( 1.0 - soft );
    outgoingLight += ( lit - spec ) * fm;
  }
}
#endif
`;

export function createPaperMaterial() {
  const u = {
    detailMap: { value: null },
    detailRepeat: { value: new THREE.Vector2(1, 1) },
    detailStrength: { value: 0.5 },
    toneStrength: { value: 0 },
    detailWave: { value: 0 },
    foilSpan: { value: 1 }, // 冷燙光帶的間距（場景單位，1 = 100 mm）
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 1 });
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\nuniform sampler2D detailMap;\nuniform vec2 detailRepeat;\nuniform float detailStrength;\nuniform float toneStrength;\nuniform float detailWave;\nuniform float foilSpan;')
      .replace('#include <alphamap_fragment>', toneChunk + '\n#include <alphamap_fragment>')
      .replace('#include <normal_fragment_maps>', detailChunk)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif ( detailWave > 0.0 ) material.diffuseColor += diffuseColor.rgb * metalnessFactor * 0.4;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + foilChunk)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif ( detailWave > 0.0 ) reflectedLight.directSpecular /= 1.0 + 2.5 * metalnessFactor * reflectedLight.directSpecular;')
      .replace('#include <opaque_fragment>', holoChunk + mirrorChunk + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'paper-detail-tone-holo-mirror';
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
  // 絨光（sheen）從 0 變成非 0 會讓材質重新編譯著色器（換上膜時卡一下），所以最小保留一個看不出來的值
  mat.sheen = Math.max(o.sheen, 1e-4); mat.sheenRoughness = 0.85; mat.sheenColor.set(0xffffff); // 觸感膜只要極淡的絨光，太強會像塑膠
  mat.userData.u.detailMap.value = o.detailTex;
  mat.userData.u.detailRepeat.value.set(o.repeatX, o.repeatY);
  mat.userData.u.detailStrength.value = o.detailStrength;
  mat.userData.u.toneStrength.value = o.toneStrength || 0;
  mat.userData.u.detailWave.value = o.foil ? 1 : 0;
  mat.userData.u.foilSpan.value = Math.min(1.6, Math.max(0.32, o.span || 1));
  if (hadAlpha !== !!s.alpha || hadIrid !== !!s.irid) mat.needsUpdate = true;
  mat.needsUpdate = true;
}
