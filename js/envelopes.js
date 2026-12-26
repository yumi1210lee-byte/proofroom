// 信封與紅包袋：正面的四邊各接一片，往背面折疊、黏合。每一片是連續彎折的薄片，層層相疊時依紙厚墊高。
// 單位 mm。展開圖以外側（從正面看）為準。各片的比例依印刷廠公開的刀模：
// 西式 10K／12K、歐式 10K／12K、邀請卡信封 A～F（中式）、方形花瓣信封、圓口與方口紅包袋
import * as THREE from 'three';
import { pushBack } from './boxes.js';

const PI = Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (v, a, b) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const range = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);

/* ---------- 各片的外形 ---------- */

// 一片的外形 { rows: [[s, lo, hi], …], tail }：s = 離折線的距離，lo～hi = 沿折線方向的範圍（以該邊中央為 0）
// tail(t)：末端不是直線時，沿折線方向 t（0–1）處的長度
const mirrorRows = (list, half) => list.map(([s, e]) => [s, -half + e, half - e]);
const bezier = (p, n = 10) => range(n).map((t) => { const u = 1 - t; return [0, 1].map((i) => u ** 3 * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t ** 3 * p[3][i]); });
// 端點倒圓角的梯形：len 長、兩側各縮 inset、圓角 r
const trapezoid = (len, half, inset, r = 0) => mirrorRows([[0, 0], ...range(6).slice(1).map((t) => [(len - r) * t, inset * ((len - r) / len) * t]), ...(r ? range(8).slice(1).map((t) => [len - r + r * Math.sin(t * PI / 2), inset + r * (1 - Math.cos(t * PI / 2)) - (inset * r) / len * (1 - t)]) : [])], half);
const dome = (len, half, straight = 0) => mirrorRows([...(straight ? [[0, 0]] : []), ...range(36).map((t) => [straight + (len - straight) * Math.sin(t * PI / 2), half * (1 - Math.cos(t * PI / 2))])], half);
const scaled = (pts, len, half) => mirrorRows(pts.map(([e, s]) => [s * len, e * half]), half);

// 西式 10K（198 × 139）的上蓋、下蓋與左右翼，換算成比例；第一個數字是從角落往中央，第二個是長度
const POINT_TOP = [[0, 0], [0.02, 0.055], [0.041, 0.11], [0.078, 0.165], [0.138, 0.227], [0.257, 0.344], [0.382, 0.464], [0.508, 0.585], [0.67, 0.748], [0.828, 0.905], [0.88, 0.95], [0.94, 0.985], [1, 1]];
const POINT_BOTTOM = [[0, 0], [0.028, 0.09], [0.059, 0.166], [0.08, 0.2], [0.319, 0.483], [0.55, 0.755], [0.72, 0.955], [0.75, 0.985], [0.79, 1]];
const POINT_SIDE = [[0, 0, 1], [0.05, 0.004, 0.995], [0.148, 0.021, 0.968], [0.24, 0.06, 0.925], [0.408, 0.137, 0.8], [0.564, 0.209, 0.692], [0.783, 0.309, 0.592], [0.88, 0.352, 0.542], [0.94, 0.386, 0.516], [0.98, 0.42, 0.492], [1, 0.445, 0.469]];

// 各版型：四邊的外形，與由內而外的疊法。top 是封口蓋
const STYLES = {
  point: ({ w, h }) => {
    const side = POINT_SIDE.map(([s, a, b]) => [s * w * 0.403, (a - 0.5) * h, (b - 0.5) * h]);
    return { left: { rows: side }, right: { rows: side }, bottom: { rows: scaled(POINT_BOTTOM, h * 0.606, w / 2) }, top: { rows: scaled(POINT_TOP, h * 0.584, w / 2) }, order: [['left', 'right'], ['bottom']] };
  },
  curve: ({ w, h }) => {
    const F = h * 0.388, tab = clamp(w * 0.082, 12, 24), side = mirrorRows([...bezier([[0, 0], [tab * 0.55, h * 0.018], [tab * 0.89, h * 0.063], [tab * 0.95, h * 0.075]], 8), [tab, h * 0.1]], h / 2);
    const shoulder = bezier([[0, 0], [0, 0.029], [0.43, 0.149], [0.668, 0.296]].map(([s, e]) => [s * F, e * w / 2]), 14);
    const B = h * 0.944, inset = w * 0.011;
    return {
      left: { rows: side }, right: { rows: side }, order: [['left', 'right'], ['bottom']],
      top: { rows: mirrorRows([...shoulder, ...range(6).slice(1).map((t) => [F * (0.668 + 0.332 * t), w / 2 * (0.296 + 0.704 * t)])], w / 2) },
      // 下蓋末端是淺 V 形，兩角倒圓
      bottom: { rows: trapezoid(B * 0.75, w / 2, inset), tail: (t) => { const u = Math.abs(t * 2 - 1), c = clamp((u - 0.93) / 0.07, 0, 1); return B * (0.812 + 0.188 * ease(u, -0.75, 1.02)) - B * 0.06 * (1 - Math.sqrt(1 - c * c)); } },
    };
  },
  euro: ({ w, h }) => {
    const tab = clamp(w * 0.08, 10, 18), side = { rows: trapezoid(tab, h / 2, Math.min(5, h * 0.05)) };
    return { left: side, right: side, bottom: { rows: trapezoid(h * 0.87, w / 2, Math.min(3.5, w * 0.02)) }, top: { rows: trapezoid(clamp(h * 0.26, 14, 60), w / 2, Math.min(4.5, w * 0.03)) }, order: [['left', 'right'], ['bottom']] };
  },
  // 中式：上下短梯形蓋；背面由左右兩片接合（糊中）或左片整片接到右側的膠邊（糊右）
  center: ({ w, h }) => ({
    left: { rows: trapezoid(w / 2 + clamp(w * 0.07, 5, 10), h / 2, 0) }, right: { rows: trapezoid(w / 2 + clamp(w * 0.05, 4, 8), h / 2, 0) }, ...shortFlaps(w, h),
    order: [['left'], ['right'], ['bottom']],
  }),
  side: ({ w, h }) => ({ left: { rows: trapezoid(w - 1, h / 2, 0) }, right: { rows: trapezoid(clamp(w * 0.17, 9, 22), h / 2, Math.min(2, h * 0.02)) }, ...shortFlaps(w, h), order: [['right'], ['left'], ['bottom']] }),
  round: ({ w, h }) => {
    const F = Math.min(w * 0.545, h * 0.6), drop = Math.min(15, h * 0.09), tab = clamp(w * 0.19, 9, 22), q = Math.min(17, w * 0.2);
    // 背面的上緣比正面低，靠折線處以圓弧接上去
    const cut = range(12).map((t) => [q * Math.sin(t * PI / 2), drop * (1 - Math.cos(t * PI / 2))]);
    const back = [...cut.map(([s, e]) => [s, -h / 2 + e, h / 2]), [w - 5, -h / 2 + drop, h / 2 - 1.5], ...range(6).slice(1).map((t) => [w - 5 + 4 * Math.sin(t * PI / 2), -h / 2 + drop + 4 * (1 - Math.cos(t * PI / 2)), h / 2 - 1.5 - 4 * (1 - Math.cos(t * PI / 2))])];
    const glue = range(12).map((t) => [tab * Math.sin(t * PI / 2), -h / 2 + drop * 1.1 * (1 - Math.cos(t * PI / 2)), h / 2 - 7 * Math.sin(t * PI / 2)]);
    return { left: { rows: back }, right: { rows: glue }, bottom: { rows: trapezoid(clamp(w * 0.23, 10, 26), w / 2, w * 0.07, 4) }, top: { rows: dome(F, w / 2, w * 0.045) }, order: [['right'], ['left'], ['bottom']] };
  },
  // 花瓣：四片半圓，每一片壓住下一片、最後互相扣住，不上膠
  petal: ({ w, h }) => ({ left: { rows: dome(w / 2, h / 2) }, right: { rows: dome(w / 2, h / 2) }, top: { rows: dome(h / 2, w / 2) }, bottom: { rows: dome(h / 2, w / 2) }, order: [['left', 'right', 'bottom', 'top']], petal: true }),
};
const shortFlaps = (w, h) => { const F = Math.min(clamp(w * 0.16, 11, 30), h * 0.3), rows = trapezoid(F, w / 2, F * 0.55, 1.5); return { top: { rows }, bottom: { rows } }; };
const shapeOf = (d) => (STYLES[d.style] || STYLES.point)(d);
const lenOf = (f) => Math.max(f.rows.at(-1)[0], ...(f.tail ? range(40).map(f.tail) : []));

/* ---------- 展開圖 ---------- */

const CARD_IN = 3, LINER_IN = 7; // 卡片每邊比信封小；內襯離封口蓋的邊緣（上膠處）
const linerRows = (d, top) => {
  const F = lenOf(top) - LINER_IN, half = d.w / 2 - LINER_IN, rows = [];
  for (const u of range(40)) {
    const s = F * u, i = Math.max(1, top.rows.findIndex((r) => r[0] >= s)), a = top.rows[i - 1], b = top.rows[i], hw = a[2] + (b[2] - a[2]) * clamp((s - a[0]) / (b[0] - a[0] || 1), 0, 1);
    rows.push([s, -clamp(hw - LINER_IN * 1.15, 0.05, half), clamp(hw - LINER_IN * 1.15, 0.05, half)]);
  }
  return { rows, half, F, body: d.h * 0.72 };
};

const NAMES = {
  mail: { front: '正面', top: '封口蓋', bottom: '下蓋', left: '左翼', right: '右翼' },
  center: { left: '背面（左）', right: '背面（右）' }, side: { left: '背面', right: '膠邊' }, round: { left: '背面', right: '膠邊' }, euro: { bottom: '背面', left: '膠邊', right: '膠邊' }, curve: { bottom: '背面', left: '膠邊', right: '膠邊' },
  petal: { top: '上花瓣', bottom: '下花瓣', left: '左花瓣', right: '右花瓣' },
};

function envelopeLayout(d, tone) {
  const { w, h } = d, S = shapeOf(d), L = Object.fromEntries(['top', 'bottom', 'left', 'right'].map((k) => [k, lenOf(S[k])]));
  const x0 = L.left, y0 = L.top, cx = x0 + w / 2, cy = y0 + h / 2, name = (id) => NAMES[d.style]?.[id] || NAMES.mail[id];
  const at = { top: (s, q) => [cx + q, y0 - s], bottom: (s, q) => [cx + q, y0 + h + s], left: (s, q) => [x0 - s, cy + q], right: (s, q) => [x0 + w + s, cy + q] };
  const box = { top: [x0, 0, w, L.top], bottom: [x0, y0 + h, w, L.bottom], left: [0, y0, x0, h], right: [x0 + w, y0, L.right, h] };
  const back = { center: null, side: 'left', round: 'left', euro: 'bottom', curve: 'bottom' }[d.style];
  const pieces = [{ id: 'front', role: `${tone}Front`, inRole: 'blank', name: name('front'), inName: '正面（內側）', x: x0, y: y0, w, h }];
  for (const id of ['top', 'bottom', 'left', 'right']) {
    const { rows, tail } = S[id], last = rows.at(-1);
    const end = tail ? range(40).map((t) => [tail(t), last[1] + (last[2] - last[1]) * t]) : [[last[0], last[1]], [last[0], last[2]]];
    const poly = [...rows.map(([s, lo]) => [s, lo]), ...end, ...[...rows].reverse().map(([s, , hi]) => [s, hi])].filter((p, i, all) => !i || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) > 0.01).map(([s, q]) => at[id](s, q));
    const [x, y, bw, bh] = box[id];
    // 上蓋與下蓋折到背面後上下顛倒，圖稿轉 180° 畫，折好才是正的
    pieces.push({ id, role: id === 'top' && !S.petal ? `${tone}Flap` : id === back ? `${tone}Back` : `${tone}Fill`, inRole: 'blank', name: name(id), inName: `${name(id)}（內側）`, x, y, w: bw, h: bh, poly, rot: id === 'top' || id === 'bottom' });
  }
  const folds = [[x0, y0, x0 + w, y0], [x0, y0 + h, x0 + w, y0 + h], [x0, y0, x0, y0 + h], [x0 + w, y0, x0 + w, y0 + h]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }));
  let W = L.left + w + L.right, H = L.top + h + L.bottom;
  const groups = { main: '信封' }, base = H + 12;
  let x = 0;
  if (d.liner === 'on' && d.style !== 'petal') {
    const R = linerRows(d, S.top), top = base + R.F, bw = R.half * 2, mid = x + R.half;
    const poly = [[-R.body, -R.half, R.half], ...R.rows].flatMap(([s, lo]) => [[mid + lo, top - s]]).concat([...R.rows].reverse().map(([s, , hi]) => [mid + hi, top - s]), [[mid + R.half, top + R.body]]);
    pieces.push({ id: 'liner', role: 'liner', inRole: 'blank', name: '內襯', inName: '內襯（背面）', x, y: base, w: bw, h: R.F + R.body, poly, group: 'liner' });
    folds.push({ x1: x, y1: top, x2: x + bw, y2: top });
    groups.liner = { name: '內襯', outOnly: true }; x += bw + 12; H = Math.max(H, base + R.F + R.body);
  }
  if (d.card && d.card !== 'none') {
    const cw = w - CARD_IN * 2, ch = h - CARD_IN * 2;
    pieces.push({ id: 'card', role: 'front', inRole: 'back', name: '卡片正面', inName: '卡片背面', x, y: base, w: cw, h: ch, group: 'card' });
    groups.card = '卡片'; x += cw + 12; H = Math.max(H, base + ch);
  }
  W = Math.max(W, x - 12);
  return { W, H, pieces, folds, envelope: { S, L, at, x0, y0 }, ...(Object.keys(groups).length > 1 ? { groups } : {}) };
}

/* ---------- 立體 ---------- */

const COLS = [0, 0.012, 0.03, 0.06, 0.1, 0.16, 0.24, 0.33, 0.42, 0.5, 0.58, 0.67, 0.76, 0.84, 0.9, 0.94, 0.97, 0.988, 1];
const AXES = { top: [[0, 1], [1, 0]], bottom: [[0, -1], [1, 0]], left: [[-1, 0], [0, -1]], right: [[1, 0], [0, -1]] };

// 一片：折線在 dist 處，朝背面（-z）折 phi，折好後離正面 gap。rows／tail 同上
// 回傳每個取樣點 [位置, 展開圖座標 s、q]；掀開一點時紙面微微彎曲，攤平後折線留下壓痕（往外側凸，抽出來的卡片才不會被它穿過）
// on：貼在另一片上（內襯貼在封口蓋上）。長短不同也照那一片的弧度與分段彎，兩張紙才不會互相穿過
function bendRows({ side, rows, tail, dist, gap, phi, curl = 0, corner = [0, 0], from = null, lift = () => 0, off = 0, tuck = false, on = null }) {
  const [d, a] = AXES[side], l = (PI * gap) / 2, m = Math.max(1.1, l), len = rows.at(-1)[0], full = on ? on.rows.at(-1)[0] : len;
  const S = [], add = (s, lo, hi, end) => S.push({ s, lo, hi, end });
  // 往正面底下多伸 0.15 mm（稍微低一點）：交界兩邊的頂點不重合，才不會透出虛線縫
  if (from !== null) add(-from, rows[0][1], rows[0][2]); else add(-l / 2 - 0.15, rows[0][1] + corner[0], rows[0][2] - corner[1]);
  // tuck：左右兩片從折線起就比正面短一點，上下緣才不會從上下的摺線露出來
  const slim = (s) => (tuck ? 1 : clamp(-s / (l / 2), 0, 1));
  const half = (s) => { const [lo, hi] = outline(s), c = slim(s); return [Math.max(lo, rows[0][1] + corner[0] * c), Math.min(hi, rows[0][2] - corner[1] * c)]; };
  const outline = (s) => { const i = Math.max(1, rows.findIndex((r) => r[0] >= s)), p = rows[i - 1], q = rows[i], u = clamp((s - p[0]) / (q[0] - p[0] || 1), 0, 1); return [p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]; };
  // 折線附近：正面在角落讓出的斜接（相鄰兩邊的折角各佔一半）
  for (const u of range(16)) { const s = -l / 2 + ((l / 2 + m) * u); if (s < 0) add(s, ...half(s)); }
  const stops = [...new Set([0, ...range(5).map((u) => m * u), ...rows.map((r) => r[0]), ...(on ? on.rows.map((r) => r[0]) : []), ...range(20).map((u) => full * u)].map((v) => +v.toFixed(3)))].filter((v) => v <= len).sort((p, q) => p - q);
  for (const s of stops) add(s, ...half(s));
  if (tail) for (const u of range(12).slice(1)) add(len, ...half(len), u);
  const dir = (s) => phi * clamp(s / l + 0.5, 0, 1) - curl * clamp(s / full, 0, 1) - (s < m ? 0.12 * Math.sin((2 * PI * (s + l / 2)) / (m + l / 2)) * (1 - Math.min(1, phi / 1.2)) : 0);
  const path = [[-l / 2, 0]]; let x = 0, z = 0;
  const step = l / 14, far = tail ? Math.max(...range(40).map(tail)) : full;
  for (let s = -l / 2; s < far + 1; ) { const e = s < m ? step : (far + 1 - m) / 60; const al = dir(s + e / 2); x += Math.cos(al) * e; z += Math.sin(al) * e; s += e; path.push([s, x, z]); }
  path[0] = [-l / 2, 0, 0];
  let hint = 1;
  const pos = (s) => { if (s <= -l / 2) return [s + l / 2, 0]; if (s < path[hint - 1][0]) hint = 1; while (hint < path.length - 1 && path[hint][0] < s) hint++; const p = path[hint - 1], q = path[hint], u = (s - p[0]) / (q[0] - p[0]); return [p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]; };
  return S.map((r) => COLS.map((t) => {
    const s = r.end ? r.s + (tail(t) - r.s) * r.end : r.s, q = r.lo + (r.hi - r.lo) * t, [e, dz] = pos(s), al = s < -l / 2 ? 0 : dir(s);
    // off：貼在內側的內襯，沿法線往內退
    const D = dist - l / 2 + e - Math.sin(al) * off, X = d[0] * D + a[0] * q, Y = d[1] * D + a[1] * q;
    return { p: [X, Y, -dz - Math.cos(al) * off - lift(X, Y, s, q) - (from === null && s < -l / 2 - 0.1 ? 0.02 : 0)], n: [d[0] * Math.sin(al), d[1] * Math.sin(al), Math.cos(al)], s, q };
  }));
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v); return l > 1e-9 ? v.map((x) => x / l) : null; };

function mesh(g, pos, nor, uv, idx, mat) {
  const q = new THREE.BufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  q.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  q.setIndex(idx);
  const m = new THREE.Mesh(q, mat);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}

// 取樣格 → 有厚度的薄片：外側面、內側面與裁切邊
function skin(k, g, grid, sheetAt, { t = k.t, inner = true, visible = 1, hidden = false } = {}) {
  const { W, H } = k.layout, nr = grid.length, nc = grid[0].length, px = 1 / 2048;
  const P = grid.flat(), at = (i, j) => P[clamp(i, 0, nr - 1) * nc + clamp(j, 0, nc - 1)].p;
  const N = P.map((v, n) => {
    const i = Math.floor(n / nc), j = n % nc, c = unit(cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))));
    return !c ? v.n : dot(c, v.n) < 0 ? c.map((x) => -x) : c;
  });
  const uv = P.map((v) => { const [x, y] = sheetAt(v.s, v.q); return [clamp(x / W, px, 1 - px), clamp(1 - y / H, px, 1 - px)]; });
  const quads = [];
  for (let i = 1; i < nr; i++) for (let j = 1; j < nc; j++) quads.push([(i - 1) * nc + j - 1, (i - 1) * nc + j, i * nc + j - 1, i * nc + j]);
  const face = (e) => {
    const p = P.map((v, n) => v.p.map((x, q) => x + (N[n][q] * e * t) / 2)), idx = [];
    for (const [a, b, c, d] of quads) for (const tri of [[a, b, d], [a, d, c]]) {
      const f = cross(sub(p[tri[1]], p[tri[0]]), sub(p[tri[2]], p[tri[0]]));
      if (Math.hypot(...f) < 1e-9) continue;
      idx.push(...(dot(f, N[tri[0]]) * e > 0 ? tri : [tri[0], tri[2], tri[1]]));
    }
    return [p.flat(), N.flatMap((n) => n.map((x) => x * e)), idx];
  };
  const [po, no, io] = face(visible);
  mesh(g, po, no, uv.flat(), io, k.mats.out);
  if (inner) {
    const [pi, ni, ii] = face(-visible), m = mesh(g, pi, ni, uv.flatMap(([u, v]) => [1 - u, v]), ii, k.mats.in);
    if (hidden) pushBack(m); // 折過去的片子只露出邊緣，內側的白紙不能從輪廓透出來
  }
  // 裁切邊：左右兩緣與末端
  const col = (j) => Array.from({ length: nr }, (_, i) => i * nc + j), pos = [], nor = [], euv = [], idx = [];
  for (const [ring, mid] of [[col(0), 1], [col(nc - 1), nc - 2], [Array.from({ length: nc }, (_, j) => (nr - 1) * nc + j), -1]]) {
    ring.forEach((n, i) => {
      const u = sub(P[ring[Math.min(ring.length - 1, i + 1)]].p, P[ring[Math.max(0, i - 1)]].p);
      let o = unit(cross(u, N[n])) || [0, 0, 1];
      const inside = mid < 0 ? P[n - nc].p : P[n - (n % nc) + mid].p;
      if (dot(o, sub(P[n].p, inside)) < 0) o = o.map((x) => -x);
      const c = pos.length / 3;
      for (const e of [1, -1]) { pos.push(...P[n].p.map((x, q) => x + (N[n][q] * e * t) / 2)); nor.push(...o); euv.push(...uv[n]); }
      if (i) {
        const v = (q) => pos.slice(q * 3, q * 3 + 3), f = cross(sub(v(c - 1), v(c - 2)), sub(v(c), v(c - 2)));
        idx.push(...(dot(f, o) >= 0 ? [c - 2, c - 1, c, c, c - 1, c + 1] : [c - 2, c, c - 1, c, c + 1, c - 1]));
      }
    });
  }
  mesh(g, pos, nor, euv, idx, k.mats.edge);
}

// 袋口的接觸陰影：沿著紙片的邊緣往外淡掉，信封和卡片同色時也看得出哪一張在上面。
// outline：紙片的外形（依序的 [x, y]）；place(x, y)：陰影落在哪裡 [x, y, z]
let shadeMat = null;
const SHADE = [[-2.5, 0.3], [0, 0.3], [0.7, 0.17], [1.8, 0.07], [3.6, 0]]; // 離邊緣的距離（mm）、濃度
function edgeShade(g, outline, place) {
  const pts = [], C = SHADE.length;
  for (const p of outline) { const q = pts.at(-1); if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.6) pts.push(p); } // 折線處的點很密，太近的方向不準
  const n = pts.length;
  const turn = Math.sign(pts.reduce((a, p, i) => { const q = pts[(i + 1) % n]; return a + p[0] * q[1] - q[0] * p[1]; }, 0));
  const pos = [], col = [], idx = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (turn * (b[1] - a[1])) / l, ny = (-turn * (b[0] - a[0])) / l;
    for (const [o, v] of SHADE) { pos.push(...place(p[0] + nx * o, p[1] + ny * o)); col.push(0, 0, 0, v); }
    if (i) for (let j = 1; j < C; j++) { const q = i * C + j; idx.push(q - C - 1, q - 1, q - C, q - C, q - 1, q); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  if (!shadeMat) {
    shadeMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });
    shadeMat.userData.noShadow = shadeMat.userData.noReceive = true;
  }
  g.add(new THREE.Mesh(geo, shadeMat));
}

const plate = (x0, x1, y0, y1, z, at) => [y1, y0].map((Y) => [x0, x1].map((X) => ({ p: [X, Y, z], n: [0, 0, 1], s: Y, q: X, at })));

// flapUp：平放時封口朝上（信封）或正面朝上（紅包袋）
function buildEnvelope(k, flapUp) {
  // 尺寸取自展開圖：改尺寸的瞬間 d 與 layout 可能還沒同步
  const { layout, t, d } = k, { S, at, x0: ox, y0: oy } = layout.envelope, P = (id) => layout.pieces.find((p) => p.id === id);
  const w = P('front').w, h = P('front').h, g = new THREE.Group(), air = 0.045, gap = t + air;
  const liner = P('liner'), card = P('card'), tl = 0.1, tc = 0.35;
  const inside = (liner ? tl + air : 0) + (card ? tc + air : 0);
  // 放了卡片時，前六成打開封口，之後卡片才滑出來
  const o = card && !S.petal ? clamp(k.open / 0.6, 0, 1) : k.open;
  const travel = card && !S.petal ? { in: 0, peek: 0.3, half: 0.55, most: 0.85 }[d.card] * h * ease(k.open, 0.6, 1) : 0;
  // 黏好的背面中央微微鼓起，邊緣貼合
  const puff = Math.min(0.9, Math.min(w, h) * 0.005), bulge = (X, Y) => puff * Math.max(0, 1 - (2 * X / w) ** 2) * Math.max(0, 1 - (2 * Y / h) ** 2);
  // lip：黏合片的末端微微翹起，接縫才看得出來
  const level = {}, F = lenOf(S.top), open = {}, lip = S.petal ? 0 : 0.14;
  S.order.forEach((ids, i) => ids.forEach((id) => { level[id] = inside + gap * (i + 1) + lip * i; open[id] = PI; }));
  let top;
  if (S.petal) {
    // 一片一片打開：前一片過了 90° 下一片才動，才不會互相穿過
    ['left', 'top', 'right', 'bottom'].forEach((id, i) => { level[id] = inside + gap * 2.2; open[id] = PI * (1 - clamp((o - i * 0.2) / 0.4, 0, 1)); });
    top = level.top;
  } else {
    top = level.top = inside + gap * (S.order.length + 1) + lip * S.order.length + (liner ? tl + air : 0);
    open.top = (PI - Math.min(0.016, 0.9 / F)) * (1 - o); // 封口沒有黏死，留一點縫
  }
  const trim = Object.fromEntries(Object.entries(level).map(([id, v]) => [id, (PI * v) / 4]));
  const near = { top: ['left', 'right'], bottom: ['left', 'right'], left: ['top', 'bottom'], right: ['top', 'bottom'] };
  // 正面
  const cx = ox + w / 2, cy = oy + h / 2;
  const [xa, xb, ya, yb] = [-w / 2 + trim.left, w / 2 - trim.right, -h / 2 + trim.bottom, h / 2 - trim.top];
  skinFlat(k, g, plate(xa, xb, ya, yb, 0), (s, q) => [cx + q, cy - s]);
  const lens = Object.fromEntries(['left', 'right', 'bottom', 'top'].map((id) => [id, lenOf(S[id])]));
  const grids = {}, weave = (v) => v * (v > 0 ? Math.max(gap, 0.5) : gap * 0.95); // 壓在上面的半邊翹起一點，看得出交疊的弧線
  for (const id of ['left', 'right', 'bottom', 'top']) {
    const phi = open[id], shut = ease(phi, 2.75, PI - 0.02), flat = id === 'top' || id === 'bottom', dist = (flat ? h : w) / 2, turn = { top: 1, right: 1, bottom: -1, left: -1 }[id], half = (flat ? w : h) / 2;
    // 花瓣：順時針方向的半邊壓在上面，另一半邊被前一片壓住
    const lift = (X, Y, s, q) => shut * (s > 0 ? bulge(X, Y) + (id === 'top' ? 0 : lip * ease(s, lens[id] - 7, lens[id])) + (S.petal ? weave(turn * Math.tanh((q / half) * 9)) * ease(s, 0, 9) : 0) : 0);
    grids[id] = bendRows({ side: id, ...S[id], dist, gap: level[id], phi, curl: S.petal || id === 'top' ? 0.16 * Math.sin(phi) : 0, corner: near[id].map((n) => trim[n]), lift, tuck: !flat && !S.petal });
    skin(k, g, grids[id], at[id], { hidden: phi > 2 });
  }
  if (!S.petal && o > 0) {
    // 陰影落在袋子裡最上面的那一層（卡片、內襯或正面的內側）；卡片抽出來時，袋口外的那一小段也要有
    const z = -(t / 2 + inside) - 0.02, high = h / 2 + (travel ? 4 : 0);
    const outline = (id) => { const G = grids[id], from = G.findIndex((row) => row[0].s >= 1.5), rows = G.slice(from), end = rows.length - 1; return [...rows.map((q) => q[0].p), ...rows[end].slice(1, -1).map((q) => q.p), ...rows.map((q) => q.at(-1).p).reverse()]; };
    for (const id of ['left', 'right', 'bottom']) edgeShade(g, outline(id), (x, y) => [clamp(x, xa, xb), clamp(y, ya, high), z]);
  }
  if (liner) {
    const R = linerRows({ w, h }, S.top), L = P('liner'), mid = L.x + L.w / 2, y = L.y + R.F, off = t / 2 + air + tl / 2;
    // 內襯貼在正面與封口蓋的內側；從看得到的那一面看，左右和展開圖相反
    skin(k, g, bendRows({ side: 'top', rows: R.rows, dist: h / 2, gap: top, phi: open.top, curl: 0.16 * Math.sin(open.top), from: R.body, off, on: S.top }), (s, q) => [mid - q, y - s], { t: tl, visible: -1, inner: false });
  }
  if (card) {
    const z = -(t / 2 + air + (liner ? tl + air : 0) + tc / 2), cw = card.w / 2, ch = card.h / 2;
    skinFlat(k, g, plate(-cw, cw, -ch + travel, ch + travel, z), (s, q) => [card.x + cw - q, card.y + ch - (s - travel)], { t: tc, visible: -1, edges: true });
  }
  // 正面朝上、封口半開時，信封被折在下面的封口撐起來：以下緣為軸抬高
  const frontUp = flapUp ? !!k.flipped : !k.flipped, back = -(level.bottom + t / 2), body = new THREE.Group();
  if (d.pose !== 'stand' && !k.onWall && frontUp && !S.petal) {
    let a = 0;
    for (const { p } of grids.top.flat()) if (p[2] < back) a = Math.max(a, Math.atan2(back - p[2], p[1] + h / 2));
    g.rotation.x = a;
  }
  body.add(g);
  if (flapUp) body.rotation.y = PI;
  const root = new THREE.Group();
  root.add(body);
  if (d.pose === 'stand') root.rotation.x = PI / 2;
  return root;
}

// 完全平的一片（正面、卡片）
function skinFlat(k, g, grid, sheetAt, { t = k.t, visible = 1, edges = false } = {}) {
  const { W, H } = k.layout, P = grid.flat(), uv = P.map((v) => { const [x, y] = sheetAt(v.s, v.q); return [x / W, 1 - y / H]; });
  const face = (e, mat, uvs) => mesh(g, P.flatMap((v) => [v.p[0], v.p[1], v.p[2] + (e * t) / 2]), P.flatMap(() => [0, 0, e]), uvs.flat(), e > 0 ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2], mat);
  face(visible, k.mats.out, uv);
  face(-visible, k.mats.in, uv.map(([u, v]) => [1 - u, v]));
  if (!edges) return;
  const pos = [], nor = [], euv = [], idx = [];
  for (const [a, b, n] of [[0, 1, [0, 1, 0]], [3, 2, [0, -1, 0]], [2, 0, [-1, 0, 0]], [1, 3, [1, 0, 0]]]) {
    const c = pos.length / 3;
    for (const i of [a, b]) for (const e of [1, -1]) { pos.push(P[i].p[0], P[i].p[1], P[i].p[2] + (e * t) / 2); nor.push(...n); euv.push(...uv[i]); }
    idx.push(c, c + 2, c + 1, c + 2, c + 3, c + 1);
  }
  mesh(g, pos, nor, euv, idx, k.mats.edge);
}

/* ---------- 品項 ---------- */

const POSE = { key: 'pose', label: '擺放', choices: [['lie', '平放在桌面'], ['stand', '站立']], geometryOnly: true, reframe: true };
// 常用尺寸的第五欄是要一起套用的版型；換版型時，還停在常用尺寸就換成新版型的第一個尺寸
const sizeFor = (presets) => (d, prev) => {
  if (!presets.some((p) => p[1] === d.w && p[2] === d.h && p[4].style === prev)) return;
  const p = presets.find((q) => q[4].style === d.style);
  if (p) Object.assign(d, { w: p[1], h: p[2] });
};
const size = (style) => (label, w, h) => [`${label} ${w} × ${h}`, w, h, undefined, { style }];
const [point, curve, euro, center, side, round, petal] = ['point', 'curve', 'euro', 'center', 'side', 'round', 'petal'].map(size);
const define = (o, tone, flapUp) => ({
  group: 'print', kind: 'env', fields: ['w', 'h'], upright: (d) => d.pose === 'stand', standOpen: o.open, ...o,
  layout: (d) => envelopeLayout(d, tone), build: (k) => buildEnvelope(k, flapUp),
});

const MAIL_SIZES = [
  point('西式 10K', 198, 139), point('西式 A7（5 × 7 吋卡）', 184, 133), point('西式 C6（明信片）', 162, 114), point('西式方形', 140, 140),
  curve('西式 12K', 231, 115),
  euro('歐式 10K', 200, 140), euro('歐式 16K（明信片）', 155, 120), euro('歐式 12K', 230, 120), euro('歐式大 15K', 215, 124), euro('歐式 15K', 220, 100),
  center('邀請卡 1A', 110, 129), center('邀請卡 2A', 86, 173), center('邀請卡 F', 165, 165), center('邀請卡 D', 200, 215), center('邀請卡 B', 125, 255),
  petal('方形花瓣', 165, 165),
];
const RED_SIZES = [
  side('方口', 90, 180), side('方口小', 80, 120), round('圓口', 90, 180), round('圓口小', 80, 120), round('圓口方形', 95, 95), center('中縫', 90, 180), euro('橫式', 170, 90),
];

export const ENVELOPES = [
  define({
    id: 'envelope', name: '信封', sub: '邀請卡・喜帖', gsm: 157, open: 1,
    dims: { w: 198, h: 139, style: 'point', liner: 'on', card: 'peek', pose: 'lie' },
    presets: MAIL_SIZES,
    options: [
      { key: 'style', label: '版型', choices: [['point', '西式・尖蓋'], ['curve', '西式・弧蓋'], ['euro', '歐式・方蓋'], ['center', '中式・背面中縫'], ['petal', '花瓣・四片互扣']], refit: true, set: sizeFor(MAIL_SIZES) },
      { key: 'liner', label: '內襯', choices: [['none', '不加'], ['on', '加內襯紙']], when: (d) => d.style !== 'petal' },
      { key: 'card', label: '卡片', choices: (d) => [['none', '不放'], ['in', '收在信封裡'], ...(d.style === 'petal' ? [] : [['peek', '打開後露出一截'], ['half', '打開後抽出一半'], ['most', '打開後抽出大半']])], fallback: () => 'in', refit: true },
      POSE,
    ],
  }, 'mail', true),
  define({
    id: 'redpacket', name: '紅包袋', sub: '方口・圓口・橫式', redPaper: true, gsm: 100, open: 1,
    dims: { w: 90, h: 180, style: 'side', pose: 'lie' },
    presets: RED_SIZES,
    options: [
      { key: 'style', label: '版型', choices: [['side', '方口・側邊黏合'], ['round', '圓口・側邊黏合'], ['center', '方口・背面中縫'], ['euro', '橫式・長邊開口']], refit: true, set: sizeFor(RED_SIZES) },
      POSE,
    ],
  }, 'red', false),
];
