// 折頁（包折、彈簧折、開門折、觀音折、平行對折、十字折）：一整張連續的紙，沿折線彎成有紙厚的圓弧。
// 單位 mm。各頁以「攤開後從內側看，由左到右」編號；展開圖以外側為準，左右相反。
import * as THREE from 'three';

const PI = Math.PI;
const ease = (v, a, b) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const turn = (o, a, b) => PI * (1 - ease(o, a, b)); // 折角：闔上 180°，在 [a, b] 之間攤平
const POSE = { key: 'pose', label: '擺放', choices: [['lie', '平放在桌面'], ['stand', '站立']], geometryOnly: true, reframe: true };

/* ---------- 展開圖 ---------- */

// cols：各頁（從內側看由左到右）{ w, out, in, role, inRole, ... }
function rowLayout(cols, h) {
  const W = cols.reduce((s, c) => s + c.w, 0), pieces = [], folds = [];
  let q = 0;
  cols.forEach((c, i) => {
    const { w, out, in: inn, ...rest } = c;
    if (i) folds.push({ x1: W - q, y1: 0, x2: W - q, y2: h });
    pieces.push({ id: `p${i}`, name: out, inName: inn, role: 'page', inRole: 'page', n: cols.length + i, inN: i, ...rest, x: W - q - w, y: 0, w, h });
    q += w;
  });
  return { W, H: h, pieces, folds };
}

/* ---------- 立體 ---------- */

// 一串折線 → 沿紙面的取樣點。widths：各頁寬；bends：[{ b: 折角（正 = 往內側折）, d: 闔上時這條折線包住幾層 }]
// gap：一層紙佔的高度；h0：第一頁的方向。回傳每點的 { s: 沿紙面的距離, x, z, a: 方向 }
function profile(widths, bends, gap, h0) {
  const S = [0], at = [], marks = [];
  widths.forEach((w) => at.push((at.at(-1) || 0) + w));
  const total = at.pop();
  bends.forEach((f, i) => {
    const room = Math.min(widths[i], widths[i + 1]) * 0.3;
    f.l = Math.min((PI * f.d * gap) / 4, room); // 折角的半長：闔上時正好是半圓
    f.m = Math.min(Math.max(f.l * 1.6, 0.9), room * 1.2); // 壓線的影響範圍
    marks.push({ ...f, s: at[i] });
    for (let k = -18; k <= 18; k++) { const u = k / 18; S.push(at[i] + (Math.abs(u) <= 2 / 3 ? u * 1.5 * f.l : Math.sign(u) * (f.l + (Math.abs(u) * 3 - 2) * (f.m - f.l)))); }
  });
  S.push(total);
  // 攤平時折線處仍留下壓痕：方向微微起伏，折起來後消失
  const dir = (s) => marks.reduce((a, f) => {
    const e = s - f.s, u = Math.min(1, Math.max(0, (e / f.l + 1) / 2));
    const mark = Math.abs(e) < f.m ? 0.12 * Math.sin((PI * e) / f.m) * (1 - Math.min(1, Math.abs(f.b) / 2)) * (f.b < 0 ? 1 : -1) * (f.mark ?? 1) : 0;
    return a + f.b * u + mark;
  }, h0);
  let x = 0, z = 0;
  return S.map((s, i) => {
    if (i) {
      const s0 = S[i - 1], a = (dir(s0) + 4 * dir((s0 + s) / 2) + dir(s)) / 6, d = (dir(s) - dir(s0)) / 2, c = (s - s0) * (Math.abs(d) > 1e-6 ? Math.sin(d) / d : 1);
      x += Math.cos(a) * c; z += Math.sin(a) * c;
    }
    return { s, x, z, a: dir(s) };
  });
}

// cols、rows：profile 的結果。rows 只有十字折才會彎；先沿橫向折線折，再整疊沿直向折線折
function sheetMesh(k, cols, rows, base, us) {
  const { t, mats, layout: { W, H } } = k, nc = cols.length, nr = rows.length, px = 1.5 / 2048;
  const P = [], N = [], uv = [];
  for (const r of rows) for (const c of cols) {
    // rows 由上往下；r.z 是離底層的高度，沿著直向折線的法線往外長
    const nx = -Math.sin(c.a), nz = Math.cos(c.a), ny = Math.sin(r.a), nn = Math.cos(r.a);
    P.push([c.x + nx * r.z, -r.x, c.z + nz * r.z]); N.push([nx * nn, ny, nz * nn]); uv.push([us(c.s) / W, 1 - r.s / H]);
  }
  const clampU = (v) => Math.min(1 - px, Math.max(px, v));
  const g = new THREE.Group();
  const put = (pos, nor, uvs, idx, mat) => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    q.setIndex(idx);
    const m = new THREE.Mesh(q, mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const off = (i, e) => P[i].map((v, j) => v + (N[i][j] * e * t) / 2);
  for (const e of [1, -1]) { // 1：內側面，-1：外側面
    const idx = [];
    for (let j = 1; j < nr; j++) for (let i = 1; i < nc; i++) {
      const a = (j - 1) * nc + i - 1, b = a + 1, c = a + nc, d = c + 1;
      idx.push(...(e > 0 ? [a, c, d, a, d, b] : [a, d, c, a, b, d]));
    }
    put(P.flatMap((_, i) => off(i, e)), N.flatMap((n) => n.map((v) => v * e)), uv.flatMap(([u, v]) => [clampU(e > 0 ? u : 1 - u), clampU(v)]), idx, e > 0 ? mats.in : mats.out);
  }
  // 四邊的紙邊
  const line = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const pos = [], nor = [], euv = [], idx = [];
  for (const [ring, flip] of [[line(nc, (i) => i), 1], [line(nc, (i) => (nr - 1) * nc + i), 0], [line(nr, (j) => j * nc), 0], [line(nr, (j) => j * nc + nc - 1), 1]]) {
    ring.forEach((p, i) => {
      const a = ring[Math.max(0, i - 1)], b = ring[Math.min(ring.length - 1, i + 1)], d = P[b].map((v, j) => v - P[a][j]), n = N[p];
      const o = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]].map((v) => (flip ? -v : v)), len = Math.hypot(...o) || 1;
      const c = pos.length / 3;
      pos.push(...off(p, 1), ...off(p, -1)); for (let q = 0; q < 2; q++) nor.push(...o.map((v) => v / len)); euv.push(0, 1, 0, 0);
      if (i) idx.push(...(flip ? [c - 2, c, c - 1, c, c + 1, c - 1] : [c - 2, c - 1, c, c, c - 1, c + 1]));
    });
  }
  put(pos, nor, euv, idx, mats.edge);
  // 底頁的中心放在原點；翻面放穩時用各頁的四角（不用整張的外框）
  g.position.set(...base.map((v) => -v));
  return g;
}

const layer = (t) => t * 1.15 + 0.03; // 相疊的紙，每層佔的高度（留一點空氣）
// spec：{ widths, bends, h0, base: 底頁, rowBend }
function buildSheet(k, { widths: art, trim = [], bends, h0 = 0, base = 0, hb, rowBend }) {
  const gap = layer(k.t), h = k.layout.H;
  // trim：各頁最多多寬。紙厚或內縮太小時，內層會頂到外層的折線，立體自動短一點，圖稿依比例對應
  const widths = art.map((w, i) => Math.min(w, trim[i] ?? w));
  const us = (s) => { let i = 0, a = 0; while (i < widths.length - 1 && s > widths[i]) { s -= widths[i]; a += art[i++]; } return a + (s / widths[i]) * art[i]; };
  // hb：底頁的方向；換算成第一頁的方向
  const start = hb === undefined ? h0 : hb - bends.slice(0, base).reduce((s, f) => s + f.b, 0);
  const cols = profile(widths, bends, gap, start);
  const rows = rowBend ? profile([h / 2, h / 2], [rowBend], gap, -rowBend.b) : [{ s: 0, x: 0, z: 0, a: 0 }, { s: h, x: h, z: 0, a: 0 }];
  const mid = widths.slice(0, base).reduce((s, w) => s + w, 0) + widths[base] / 2;
  const at = (list, s) => { let i = 1; while (i < list.length - 1 && list[i].s < s) i++; const a = list[i - 1], b = list[i], u = (s - a.s) / (b.s - a.s); return [a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u, u < 0.5 ? a.a : b.a]; };
  const [bx, bz] = at(cols, mid), [ry, rz] = at(rows, rowBend ? h * 0.75 : h / 2);
  for (const r of rows) { r.x -= ry; r.z -= rz; } // 直向的底層是下半
  const g = sheetMesh(k, cols, rows, [bx, 0, bz], us);
  // 各頁的四角與面積，給「翻面後放穩」用
  g.userData.support = [];
  let q = 0;
  for (const w of widths) {
    const ends = [q + 0.01, q + w - 0.01].map((s) => at(cols, s));
    for (const [y0, y1] of rowBend ? [[0.01, h / 2 - 0.01], [h / 2 + 0.01, h - 0.01]] : [[0, h]]) {
      const pts = ends.flatMap(([x, z, a]) => [y0, y1].map((y) => { const [u, v] = at(rows, y); return [x - Math.sin(a) * v, -u, z + Math.cos(a) * v]; }));
      g.userData.support.push({ pts, w: w * (y1 - y0) });
    }
    q += w;
  }
  const root = new THREE.Group();
  if (k.d.pose === 'stand') root.rotation.x = PI / 2; // 站立：下緣貼桌面，內側朝向觀看者
  root.add(g);
  return root;
}
// 站立或鋸齒狀時，兩側對稱張開才站得穩：折角 b 從 180° 打開後，方向逐漸轉到一半
const lean = (b) => (b / 2) * ease(PI - b, 0, 1.4);
const leanUp = (k, b) => (k.d.pose === 'stand' ? lean(b) : 0); // 平放時底頁貼著桌面

/* ---------- 品項 ---------- */

const pad2 = (n) => String(n).padStart(2, '0');
const inside = (i) => `內頁 ${pad2(i + 1)}`;
// open：平放時預設的開合（大致攤開，折頁微微翹起）；standOpen：站立時預設的開合
const define = (o) => ({ group: 'print', kind: 'fold', gsm: 157, fields: ['w', 'h'], upright: (d) => d.pose === 'stand', ...o, dims: { pose: 'lie', ...o.dims }, options: [...(o.options || []), POSE] });
const inset = (hint) => ({ key: 'inset', label: hint, num: [0.5, 10] });

const rollCols = (d) => {
  const n = +d.panels, names = n === 3 ? ['折入頁'] : ['折入頁 1', '折入頁 2'];
  return [{ w: d.w, out: '封面', in: inside(0), role: 'front' }, { w: d.w, out: '封底', in: inside(1), role: 'back' },
    ...names.map((s, i) => ({ w: d.w - (d.inset * (i + 1)) / names.length, out: s, in: inside(i + 2) }))];
};
const zigCols = (d) => Array.from({ length: +d.panels }, (_, i) => {
  const n = +d.panels, last = i === n - 1, odd = n % 2;
  // 單數面時，最後一面的內側朝外，成為封底
  return { w: d.w, out: i ? (last && !odd ? '封底' : `外頁 ${pad2(i + 1)}`) : '封面', in: last && odd ? '封底（內側）' : inside(i), ...(i ? {} : { role: 'front' }), ...(last ? (odd ? { inRole: 'back' } : { role: 'back' }) : {}) };
});
const gateCols = (d) => {
  const w = (d.w - 1) / 2, part = (x) => ({ x, y: 0, w: d.w, h: d.h }); // 兩扇門之間留 1 mm
  return [{ w, out: '左門（封面左半）', in: inside(0), role: 'front', part: part(0) }, { w: d.w, out: '封底', in: inside(1), role: 'back' }, { w, out: '右門（封面右半）', in: inside(2), role: 'front', part: part(d.w - w) }];
};
const windowCols = (d) => [{ w: d.w - d.inset, out: '左折入頁', in: inside(0) }, { w: d.w, out: '封面', in: inside(1), role: 'front' }, { w: d.w, out: '封底', in: inside(2), role: 'back' }, { w: d.w - d.inset, out: '右折入頁', in: inside(3) }];
const twiceCols = (d) => [{ w: d.w, out: '折入頁 1', in: inside(0) }, { w: d.w, out: '折入頁 2', in: inside(1) }, { w: d.w, out: '封面', in: inside(2), role: 'front' }, { w: d.w, out: '封底', in: inside(3), role: 'back' }];
const widthsOf = (cols) => cols.map((c) => c.w);

export const FOLDS = [
  define({
    id: 'roll', name: '包折', sub: '包二折・包三折（荷包折）', open: 0.83, standOpen: 0.42,
    dims: { w: 100, h: 210, panels: 3, inset: 3 },
    presets: [['A4 包二折 100 × 210', 100, 210], ['A3 包二折 141 × 297', 141, 297], ['B4 包二折 122 × 257', 122, 257], ['方形 148 × 148', 148, 148]],
    options: [{ key: 'panels', label: '折數', number: true, refit: true, choices: [[3, '包二折（3 面・6 頁）'], [4, '包三折（4 面・8 頁）']] }, inset('折入頁內縮')],
    layout: (d) => rowLayout(rollCols(d), d.h),
    build(k) {
      const o = k.open, n = +k.d.panels;
      // 依序翻開：封面先打開超過 90°，折入頁才跟著往外翻
      const bends = n === 3 ? [{ b: turn(o, 0, 0.56), d: 2 }, { b: turn(o, 0.36, 1), d: 1 }]
        : [{ b: turn(o, 0, 0.44), d: 3 }, { b: turn(o, 0.3, 0.76), d: 2 }, { b: turn(o, 0.6, 1), d: 1 }];
      return buildSheet(k, { widths: widthsOf(rollCols(k.d)), bends, base: 1, hb: 0, trim: [, , 1, 2].map((v) => k.d.w - v * 1.8 * layer(k.t)) });
    },
  }),
  define({
    id: 'zigzag', name: '彈簧折', sub: '風琴折・3 到 8 面', open: 0.82, standOpen: 0.6,
    dims: { w: 99, h: 210, panels: 4 },
    presets: [['A4 三面 99 × 210', 99, 210], ['A5 頁面 148 × 210', 148, 210], ['A6 頁面 105 × 148', 105, 148], ['方形 120 × 120', 120, 120]],
    options: [{ key: 'panels', label: '面數', number: true, refit: true, choices: [3, 4, 5, 6, 8].map((n) => [n, `${n} 面（${n * 2} 頁・${n - 1} 折）`]) }],
    layout: (d) => rowLayout(zigCols(d), d.h),
    build(k) {
      const n = +k.d.panels, b = PI * (1 - k.open);
      return buildSheet(k, { widths: Array(n).fill(k.d.w), bends: Array.from({ length: n - 1 }, (_, i) => ({ b: i % 2 ? -b : b, d: 1 })), h0: lean(b) - b, base: Math.floor(n / 2) });
    },
  }),
  define({
    id: 'gate', name: '開門折', sub: '左右往中間折・3 面', open: 0.74, standOpen: 0.4,
    dims: { w: 149, h: 210 },
    presets: [['A4 開門折 149 × 210', 149, 210], ['A3 開門折 210.5 × 297', 210.5, 297], ['方形 150 × 150', 150, 150]],
    layout: (d) => rowLayout(gateCols(d), d.h),
    build: (k) => buildSheet(k, { widths: widthsOf(gateCols(k.d)), bends: [{ b: turn(k.open, 0, 1), d: 1 }, { b: turn(k.open, 0, 1), d: 1 }], base: 1, hb: 0 }),
  }),
  define({
    id: 'window', name: '觀音折', sub: '開門折再對折・4 面', open: 0.88, standOpen: 0.76,
    dims: { w: 106, h: 297, inset: 2 },
    presets: [['A3 觀音折 106 × 297', 106, 297], ['A4 觀音折 75 × 210', 75, 210], ['方形 140 × 140', 140, 140]],
    options: [inset('折入頁內縮')],
    layout: (d) => rowLayout(windowCols(d), d.h),
    build(k) {
      // 先像書一樣從中間打開，再把左右兩扇往外翻
      const c = turn(k.open, 0, 0.6), s = turn(k.open, 0.55, 1);
      return buildSheet(k, { widths: widthsOf(windowCols(k.d)), bends: [{ b: s, d: 1 }, { b: c, d: 3 }, { b: s, d: 1 }], base: 2, hb: leanUp(k, c), trim: [1, , , 1].map((v) => k.d.w - v * 2.2 * layer(k.t)) });
    },
  }),
  define({
    id: 'twice', name: '平行對折', sub: '對折再對折・4 面', open: 0.87, standOpen: 0.7,
    dims: { w: 105, h: 297 },
    presets: [['A3 平行對折 105 × 297', 105, 297], ['A4 平行對折 74 × 210', 74, 210], ['方形 120 × 120', 120, 120]],
    layout: (d) => rowLayout(twiceCols(d), d.h),
    build(k) {
      // 外層與內層的折線一起打開，攤成兩層後再翻開第一次的對折
      const a = turn(k.open, 0, 0.5), c = turn(k.open, 0.5, 1), mark = 1 - c / PI; // 兩層還貼在一起時不畫壓痕
      return buildSheet(k, { widths: Array(4).fill(k.d.w), trim: [1, 1].map((v) => k.d.w - v * 1.8 * layer(k.t)), bends: [{ b: -a, d: 1, mark }, { b: c, d: 1 }, { b: a, d: 3, mark }], base: 3, hb: leanUp(k, a) + leanUp(k, c) });
    },
  }),
  define({
    id: 'cross', name: '十字折', sub: '橫折再直折・海報 DM', open: 0.88, standOpen: 0.34,
    dims: { w: 105, h: 148.5 },
    presets: [['A4 折成 A6 105 × 148.5', 105, 148.5], ['A3 折成 A5 148.5 × 210', 148.5, 210], ['A2 折成 A4 210 × 297', 210, 297]],
    layout(d) {
      const { w, h } = d, big = (x, y) => ({ x, y, w: 2 * w, h: 2 * h });
      const q = (id, x, y, o) => ({ id, x, y, w, h, role: 'page', inRole: 'front', inPart: big(w - x, y), ...o });
      return {
        W: 2 * w, H: 2 * h, folds: [{ x1: 0, y1: h, x2: 2 * w, y2: h }, { x1: w, y1: 0, x2: w, y2: 2 * h }],
        // 上排折下來後是倒過來的，圖稿要轉 180°
        pieces: [q('p2', 0, 0, { name: '內頁 01（倒置）', inName: '海報右上', n: 0, rot: true }), q('p3', w, 0, { name: '內頁 02（倒置）', inName: '海報左上', n: 1, rot: true }),
          q('back', 0, h, { name: '封底', inName: '海報右下', role: 'back' }), q('front', w, h, { name: '封面', inName: '海報左下', role: 'front' })],
      };
    },
    build(k) {
      const c = turn(k.open, 0, 0.55), r = turn(k.open, 0.55, 1);
      return buildSheet(k, { widths: [k.d.w, k.d.w], bends: [{ b: c, d: 3, mark: Math.max(0, 1 - 30 * Math.sin(r)) }], base: 1, hb: leanUp(k, c), rowBend: { b: r, d: 1 } });
    },
  }),
];
