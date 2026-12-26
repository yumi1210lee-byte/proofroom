// 刀模確認視窗的盒型圖示：每種盒子用立體座標擺好，同一個視角投影成線條，寫成 js/kindicons.js
//   node tools/kind-icons.mjs
// 每一片都是封閉的輪廓，由後往前畫；填色由 css 給（和按鈕底色相同），前面的片會遮住後面的線
import { writeFileSync } from 'node:fs';

const VW = 56, VH = 42, PAD = 1.4, C = Math.cos, Sn = Math.sin, D = Math.PI / 180;
const P3 = ([x, y, z]) => [(x - y) * 0.82, (x + y) * 0.42 - z * 0.9];
const X = (x, y0, y1, z0, z1) => [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], Y = (y, x0, x1, z0, z1) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], Z = (z, x0, x1, y0, y1) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
const box = (x0, x1, y0, y1, z0, z1) => [Z(z1, x0, x1, y0, y1), Y(y1, x0, x1, z0, z1), X(x1, y0, y1, z0, z1)];
// 沒有蓋的盒子：內側兩面、外側兩面
const tray = (w, d, h) => [Y(0, 0, w, 0, h), X(0, 0, d, 0, h), Y(d, 0, w, 0, h), X(w, 0, d, 0, h)];
const arc = (n, g) => Array.from({ length: n + 1 }, (_, i) => g(i / n));
const round = (x0, x1, z0, z1, r, at) => [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 90], [x0 + r, z0 + r, 180], [x1 - r, z0 + r, 270]].flatMap(([a, b, s]) => arc(5, (t) => at(a + r * C((s + t * 90) * D), b + r * Sn((s + t * 90) * D))));
const hull = (l) => { const p = l.map((q) => [q, P3(q)]).sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]), cr = (o, a, b) => (a[1][0] - o[1][0]) * (b[1][1] - o[1][1]) - (a[1][1] - o[1][1]) * (b[1][0] - o[1][0]), half = (a) => { const o = []; for (const q of a) { while (o.length > 1 && cr(o.at(-2), o.at(-1), q) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(p), ...half([...p].reverse())].map((q) => q[0]); };
const I = {
  upright() { const w = 14, d = 11, h = 23, a = 98 * D, q = [d * C(a), d * Sn(a)], e = [q[0] + 5 * C(a - 108 * D), q[1] + 5 * Sn(a - 108 * D)];
    return [[[0, 0, h], [w, 0, h], [w, q[0], h + q[1]], [0, q[0], h + q[1]]], [[0, q[0], h + q[1]], [w, q[0], h + q[1]], [w - 1.5, e[0], h + e[1]], [1.5, e[0], h + e[1]]], [[0, 0.5, h], [0, d - 0.5, h], [-5, d - 3, h + 3.5], [-5, 3, h + 3.5]], ...tray(w, d, h)]; },
  gable() { const w = 27, d = 17, h = 12, m = d / 2, H = 8, hh = h + 8, r = (x, s) => arc(5, (t) => [x + 3 * C((s + t * 90) * D), m, hh + H - 3 + 3 * Sn((s + t * 90) * D)]);
    return [...box(0, w, 0, d, 0, h), [[w, 0, h], [w, d, h], [w - 3, m, hh]], [[3, m, hh], [w - 3, m, hh], ...r(w - 6, 0), ...r(6, 90)], round(9, w - 9, hh + 2.4, hh + 5.4, 1.5, (x, z) => [x, m, z]), [[0, d, h], [w, d, h], [w - 3, m, hh], [3, m, hh]]]; },
  mailer() { const w = 28, d = 20, h = 6, a = 104 * D, at = (x, s, k = 0) => [x, s * C(a) + k * Sn(a), h + s * Sn(a) - k * C(a)];
    return [[at(0, 0), at(w, 0), at(w, d), at(0, d)], [at(w, 1), at(w, d), at(w, d - 3, 5), at(w, 3, 5)], [at(0, d), at(w, d), at(w - 1.5, d - 2.5, 6), at(1.5, d - 2.5, 6)], ...tray(w, d, h)]; },
  tray() { return [...tray(26, 19, 6), ...box(-0.7, 26.7, -0.7, 19.7, 17, 23)]; },
  book() { const w = 20, d = 26, t = 5.5, a = 118 * D, cv = (s, y) => [s * C(a), y, t + s * Sn(a)];
    return [[cv(0, 0), cv(0, d), cv(w + 1, d), cv(w + 1, 0)], ...box(0, w, 0, d, 0, t), Z(t, 2.6, w - 2.6, 2.6, d - 2.6)]; },
  wallet() { const w = 24, h = 33, at = (y) => (x, z) => [x, y, z], b = [8, 20.5, 6, 20], R = round(...b, 3, at(0)), F = round(b[0] + 1.3, b[1] - 1.3, b[2] + 1.3, b[3] - 1.3, 2.6, at(4));
    return [Y(0, 0, w, 0, h), hull([...R, ...F]), F, round(8, 16, 26.5, 29.5, 1.5, at(0))]; },
  wrap() { const h = 26, w = 21, c = 0.7071, a = [-2.6 * c, 2.6 * c], b = [2.6 * c, -2.6 * c]; // 直立翻開、書背朝前
    const q = (m, n) => [[...m, 0], [...n, 0], [...n, h], [...m, h]];
    return [q(a, [a[0] - 0.92 * w, a[1] + 0.2 * w]), q(b, [b[0] + 0.2 * w, b[1] - 0.92 * w]), q(a, b)]; },
  poly() { const r = 11.5, h = 21, p = arc(5, (t) => { const a = (t * 300 + 15) * D; return [r * C(a), r * Sn(a)]; }), side = (q, i) => { const n = p[(i + 1) % 6]; return [[...q, 0], [...n, 0], [...n, h], [...q, h]]; };
    return [...p.map(side).filter((q) => q[0][0] + q[1][0] + q[0][1] + q[1][1] > 0.5), p.map((q) => [...q, h])]; },
  arch() { const Lx = 32, W = 24, H = 5.5, c = 5, k = (t) => 1 - (2 * t - 1) ** 2, end = (s, m) => (t) => [s * (Lx / 2 - c * k(t)), (t - 0.5) * W, m * H * k(t)];
    // 弧面從後面的輪廓（投影後最靠外的那一條）畫到前緣
    const off = (t) => { const [x, y] = P3([0, ...end(1, 1)(t).slice(1)]); return 0.82 * y - 0.42 * x; }, t0 = arc(50, (t) => t).reduce((a, b) => (off(b) < off(a) ? b : a)), on = (t) => t0 + (1 - t0) * t;
    return [[...arc(14, end(1, 1)), ...arc(14, (t) => end(1, -1)(1 - t))], [...arc(12, (t) => end(-1, 1)(on(t))), ...arc(12, (t) => end(1, 1)(on(1 - t)))]]; },
  fold() { const q = (...l) => l.map(([x, y]) => [x / 1.64, -x / 1.64, -y / 0.9]), w = 44, h = 29; // 信封：正面看
    return [q([0, 0], [w, 0], [w, h], [0, h]), q([0, h], [w / 2, h * 0.42], [w, h]), q([0, 0], [w / 2, h * 0.58], [w, 0])]; },
  zig() { const h = 22, w = 13, p = [[0, 0]]; for (let i = 0; i < 4; i++) { const a = (i % 2 ? -8 : -82) * D, q = p.at(-1); p.push([q[0] + w * C(a), q[1] + w * Sn(a)]); } return p.slice(1).map((q, i) => [[...p[i], 0], [...q, 0], [...q, h], [...p[i], h]]); },
};
const out = {};
for (const [k, g] of Object.entries(I)) {
  const L = g().map((q) => q.map(P3)), all = L.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), s = Math.min((VW - 2 * PAD) / (x1 - x0), (VH - 2 * PAD) / (y1 - y0), 1.12), ox = VW / 2 - (s * (x0 + x1)) / 2, oy = VH / 2 - (s * (y0 + y1)) / 2;
  const n1 = (v) => String(Math.round(v * 10) / 10);
  out[k] = L.map((q) => `<path d="M${q.map(([x, y]) => n1(x * s + ox) + ' ' + n1(y * s + oy)).join('L')}z"/>`).join('');
}
writeFileSync(new URL('../js/kindicons.js', import.meta.url), `// 盒型圖示（56 × 42 的 SVG 內容）。由 tools/kind-icons.mjs 產生，要改請改那一支再重新產生
export const KIND_ICONS = {
${Object.entries(out).map(([k, v]) => `  ${k}: '${v}',`).join('\n')}
};
`);
