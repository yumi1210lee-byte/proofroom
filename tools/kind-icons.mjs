// 刀模確認視窗的盒型圖示：每種盒子用立體座標擺好，同一個視角投影、同一個光源上色，寫成 js/kindicons.js
//   node tools/kind-icons.mjs
import { writeFileSync } from 'node:fs';

const VW = 56, VH = 42, PAD = 1.4, C = Math.cos, Sn = Math.sin, D = Math.PI / 180;
const P3 = ([x, y, z]) => [(x - y) * 0.82, (x + y) * 0.42 - z * 0.9];
const L = [0.33, 0.5, 0.8], V = [0.62, 0.62, 0.48];
const hex = (v) => { const k = Math.max(0, Math.min(1, v)), a = [92, 90, 86], b = [243, 241, 235]; return '#' + a.map((q, i) => Math.round(q + (b[i] - q) * k).toString(16).padStart(2, '0')).join(''); };
const nor = (p) => { const n = [0, 0, 0]; p.forEach((a, i) => { const b = p[(i + 1) % p.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }); const l = Math.hypot(...n) || 1, s = n[0] * V[0] + n[1] * V[1] + n[2] * V[2] < 0 ? -1 : 1; return n.map((v) => (v * s) / l); };
// f(點, 選項)：k = 亮度倍率（盒內較暗）、tone = 直接指定亮度、holes = 挖空、flush = 不描邊
const f = (pts, o = {}) => ({ pts, ...o });
const shade = (p, k = 1) => { const n = nor(p), d = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]); return hex((d * 1.5 - 0.3) * k); };
const X = (x, y0, y1, z0, z1) => [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], Y = (y, x0, x1, z0, z1) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], Z = (z, x0, x1, y0, y1) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
const box = (x0, x1, y0, y1, z0, z1) => [f(Z(z1, x0, x1, y0, y1)), f(Y(y1, x0, x1, z0, z1)), f(X(x1, y0, y1, z0, z1))];
// 沒有蓋的盒子：內側兩面、底、外側兩面，t 是紙邊厚度
const tray = (w, d, h, t = 1, floor = 0.8) => [f(Z(floor, 0, w, 0, d), { k: 0.62 }), f(Y(t, t, w - t, floor, h), { k: 0.75 }), f(X(t, t, d - t, floor, h), { k: 0.75 }), f(Y(d, 0, w, 0, h)), f(X(w, 0, d, 0, h)), { ring: [Z(h, 0, w, 0, d), Z(h, t, w - t, t, d - t)] }];
const arc = (n, g) => Array.from({ length: n + 1 }, (_, i) => g(i / n));
const round = (x0, x1, z0, z1, r, at) => [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 90], [x0 + r, z0 + r, 180], [x1 - r, z0 + r, 270]].flatMap(([a, b, s]) => arc(5, (t) => at(a + r * C((s + t * 90) * D), b + r * Sn((s + t * 90) * D))));
const I = {
  upright() { const w = 14, d = 11, h = 24, a = 98 * D, q = [d * C(a), d * Sn(a)], e = [q[0] + 4.5 * C(a - 75 * D), q[1] + 4.5 * Sn(a - 75 * D)];
    return [f([[0, 0, h], [w, 0, h], [w, q[0], h + q[1]], [0, q[0], h + q[1]]], { k: 0.86 }), f([[0, q[0], h + q[1]], [w, q[0], h + q[1]], [w - 1.5, e[0], h + e[1]], [1.5, e[0], h + e[1]]]),
      f(Y(0.6, 0, w, h - 7, h), { k: 0.5 }), f(X(0.6, 0, d, h - 7, h), { k: 0.5 }), f([[0, 1, h], [0, d - 1, h], [-4.5, d - 3, h + 3.5], [-4.5, 3, h + 3.5]], { k: 0.8 }), f(Y(d, 0, w, 0, h)), f(X(w, 0, d, 0, h))]; },
  gable() { const w = 27, d = 17, h = 12, r = 8, m = d / 2, H = 7.5, hh = h + r;
    return [f([[0, 0, h], [w, 0, h], [w, m, hh], [0, m, hh]]), f(Y(d, 0, w, 0, h)), f(X(w, 0, d, 0, h)), f([[w, 0, h], [w, d, h], [w - 3.5, m, hh]], { k: 0.8 }), f([[0, d, h], [w, d, h], [w - 1.5, m, hh], [1.5, m, hh]]),
      f([[3, m, hh], [w - 3, m, hh], ...arc(5, (t) => [w - 6 + 3 * C(t * 90 * D), m, hh + H - 3 + 3 * Sn(t * 90 * D)]), ...arc(5, (t) => [6 - 3 * Sn(t * 90 * D), m, hh + H - 3 + 3 * C(t * 90 * D)])], { holes: [round(8.5, w - 8.5, hh + 2.2, hh + 5, 1.4, (x, z) => [x, m, z])] })]; },
  mailer() { const w = 28, d = 20, h = 6, a = 104 * D, u = (s, k = 0) => [s * C(a) + k * Sn(a), h + s * Sn(a) - k * C(a)], at = (x, s, k) => { const [y, z] = u(s, k); return [x, y, z]; };
    return [f([at(0, 0), at(w, 0), at(w, d), at(0, d)], { k: 0.86 }), f([at(0, 1), at(0, d), at(0.8, d - 2, 5.5), at(0.8, 3, 5.5)], { k: 0.8 }), f([at(w, 1), at(w, d), at(w - 0.8, d - 2, 5.5), at(w - 0.8, 3, 5.5)], { k: 0.95 }), f([at(0, d), at(w, d), at(w - 1.5, d - 0.6, 6), at(1.5, d - 0.6, 6)]), ...tray(w, d, h)]; },
  tray() { const up = (l, z) => l.map((q) => ({ ...q, pts: q.pts.map((p) => [p[0], p[1], p[2] + z]) })); return [...tray(26, 19, 6.5), ...up(box(-0.7, 26.7, -0.7, 19.7, 0, 6.5), 16)]; },
  book() { const w = 20, d = 26, t = 5, a = 118 * D, sp = [0, t + 0.6], cv = (s, y) => [s * C(a), y, sp[1] + s * Sn(a)], b = 1.2;
    return [f([cv(0, 0), cv(0, d), cv(w + b, d), cv(w + b, 0)], { k: 0.98 }), f([cv(1.6, 1.6), cv(1.6, d - 1.6), cv(w - 0.4, d - 1.6), cv(w - 0.4, 1.6)], { k: 0.86 }), f(X(0.2, 0, d, 0, sp[1]), { k: 0.8 }),
      ...tray(w - 1, d - 2.4, t, 2.2, 1).map((q) => { const m = (p) => [p[0] + 0.8, p[1] + 1.2, p[2]]; return q.ring ? { ring: q.ring.map((r) => r.map(m)) } : { ...q, pts: q.pts.map(m) }; })]; },
  wallet() { const w = 24, h = 33, t = 1.6, at = (y) => (x, z) => [x, y, z], b = [6.5, 20, 5, 21], p = 5.5, R = round(...b, 3, at(t)), F = round(b[0] + 1.3, b[1] - 1.3, b[2] + 1.3, b[3] - 1.3, 2.6, at(t + p));
    return [...box(0, w, 0, t, 0, h), { hull: [...R, ...F], tone: 0.42 }, f(F, { tone: 0.95 }), { hole: round(8, 16, 27, 29.6, 1.3, at(t)) }]; },
  wrap() { const h = 26, w = 21, c = 0.7071, a = [-2.2 * c, 2.2 * c], b = [2.2 * c, -2.2 * c]; // 直立翻開、書背朝前
    const u = [-0.92 * w, 0.2 * w], v = [0.2 * w, -0.92 * w], e1 = [a[0] + u[0], a[1] + u[1]], e2 = [b[0] + v[0], b[1] + v[1]], q = (m, n, k) => f([[...m, 0], [...n, 0], [...n, h], [...m, h]], k);
    return [q(a, e1, { tone: 0.62 }), q(b, e2, { tone: 0.4 }), q(a, b, { tone: 0.95 })]; },
  poly() { const r = 11.5, h = 21, p = arc(5, (t) => { const a = (t * 300 + 15) * D; return [r * C(a), r * Sn(a)]; }); return [...p.map((q, i) => { const n = p[(i + 1) % 6]; return f([[...q, 0], [...n, 0], [...n, h], [...q, h]], { mid: (q[0] + n[0]) + (q[1] + n[1]) }); }).filter((q) => q.mid > 0.5).sort((a, b) => a.mid - b.mid), f(p.map((q) => [...q, h])), f(p.map((q) => [q[0] * 0.999, q[1] * 0.999, h]))]; },
  arch() { const Lx = 34, W = 23, H = 4.6, c = 6.5, k = (t) => 1 - (2 * t - 1) ** 2, y = (t) => (t - 0.5) * W, end = (s, m) => (t) => [s * (Lx / 2 - c * k(t)), y(t), m * H * k(t)], top = (a, b) => [...arc(8, (t) => end(-1, 1)(a + (b - a) * t)), ...arc(8, (t) => end(1, 1)(b + (a - b) * t))];
    return [f([...arc(14, end(1, 1)), ...arc(14, (t) => end(1, -1)(1 - t))], { k: 0.62 }), f(top(0, 1)), f(top(0.62, 1), { flush: true, tone: 0.62 }), { line: top(0, 1) }]; },
  fold() { const w = 30, d = 21, a = 62 * D, fl = (x, s) => [x, -s * C(a), s * Sn(a)], m = w / 2; // 信封：封口掀開
    return [f([fl(0, 0), fl(w, 0), fl(m + 3, 13.2), ...arc(4, (t) => fl(m + 2.2 - 4.4 * t, 14 + 0.6 * Sn(t * 180 * D))), fl(m - 3, 13.2)], { k: 0.8 }), f(Y(d, 0, w, -0.8, 0)), f(X(w, 0, d, -0.8, 0)), f(Z(0, 0, w, 0, d), { k: 0.7 }), f([[0, 0, 0], [m, d * 0.6, 0], [0, d, 0]], { k: 0.93 }), f([[w, 0, 0], [m, d * 0.6, 0], [w, d, 0]], { k: 0.93 }), f([[0, d, 0], [m - 1.6, d * 0.53, 0], [m + 1.6, d * 0.53, 0], [w, d, 0]])]; },
  zig() { const h = 22, w = 13, n = 4, p = [[0, 0]]; for (let i = 0; i < n; i++) { const a = (i % 2 ? -8 : -82) * D, q = p.at(-1); p.push([q[0] + w * C(a), q[1] + w * Sn(a)]); } return p.slice(1).map((q, i) => f([[...p[i], 0], [...q, 0], [...q, h], [...p[i], h]])).reverse(); },
};
const hull = (l) => { const p = l.map((q) => [q, P3(q)]).sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1]), cr = (o, a, b) => (a[1][0] - o[1][0]) * (b[1][1] - o[1][1]) - (a[1][1] - o[1][1]) * (b[1][0] - o[1][0]), half = (a) => { const o = []; for (const q of a) { while (o.length > 1 && cr(o.at(-2), o.at(-1), q) <= 0) o.pop(); o.push(q); } o.pop(); return o; }; return [...half(p), ...half([...p].reverse())].map((q) => q[0]); };
const EDGE = '#1b1a18', out = {};
for (const [k, g] of Object.entries(I)) {
  const L0 = g(), all = L0.flatMap((q) => [...(q.pts || []), ...(q.line || []), ...(q.hole || []), ...(q.hull || []), ...(q.ring || []).flat()]).map(P3), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), s = Math.min((VW - 2 * PAD) / (x1 - x0), (VH - 2 * PAD) / (y1 - y0), 1.12), ox = VW / 2 - (s * (x0 + x1)) / 2, oy = VH / 2 - (s * (y0 + y1)) / 2;
  const n1 = (v) => String(Math.round(v * 10) / 10).replace(/^(-?)0\./, '$1.'), d = (l) => 'M' + l.map((p) => { const [x, y] = P3(p); return n1(x * s + ox) + ' ' + n1(y * s + oy); }).join('L') + 'z';
  out[k] = L0.map((q) => q.line ? `<path d="${d(q.line)}" fill="none"/>` : q.hole ? `<path d="${d(q.hole)}" fill="${EDGE}"/>` : q.hull ? `<path d="${d(hull(q.hull))}" fill="${hex(q.tone)}"/>` : q.ring ? `<path d="${q.ring.map(d).join('')}" fill="${shade(q.ring[0], 1.1)}"/>` : `<path d="${d(q.pts)}${(q.holes || []).map(d).join('')}" fill="${q.tone ? hex(q.tone) : shade(q.pts, q.k)}"${q.flush ? ' stroke="none"' : ''}/>`).join('');
}
writeFileSync(new URL('../js/kindicons.js', import.meta.url), `// 盒型圖示（56 × 42 的 SVG 內容）。由 tools/kind-icons.mjs 產生，要改請改那一支再重新產生
export const KIND_ICONS = {
${Object.entries(out).map(([k, v]) => `  ${k}: '${v}',`).join('\n')}
};
`);
