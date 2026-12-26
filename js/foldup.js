// 自訂刀模折成立體：沿折線把展開圖切成一片一片，從主面開始一層一層折過去。
// 整張紙是連續的：片與片之間用有厚度的圓弧相連（作法同 boxes.js 的紙盒），只有真正的裁切邊才露出紙邊。
// 展開圖座標是 mm、y 朝下；立體的座標以展開圖中心為原點、y 朝上、外側朝 +Z。折角為正時往內側折（印刷面在外）
import * as THREE from 'three';
import { Net, inRing, bboxOf, innerPoint } from './net.js';
import { pushBack } from './boxes.js';
import { hooksOf, splitAt } from './hooks.js';
import { untangle } from './foldorder.js';
import { Buf, archOf, archPlan, archSheet } from './arch.js';

const DEG = Math.PI / 180;
const ease = (v, a, b) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const pairs = (l) => { const r = []; for (let i = 0; i + 1 < l.length; i += 2) r.push([l[i], l[i + 1]]); return r; };
const MAX = 260; // 片數上限：再多就不是盒子了，維持攤平

/* ---------- 分片：每一片的外形，以及哪兩片之間有折線 ---------- */

const topo = new WeakMap(); // 刀模換了就會是新的陣列，用外形陣列當鑰匙
export function panelsOf(d) {
  if (!topo.has(d.rings)) { let r = null; try { r = split(d); const m = r ? missing(r) : []; if (m.length) r = split({ ...d, folds: [...d.folds, ...m], slits: d.slits.filter((s) => !m.some((q) => over(s, q))) }) || r; } catch (e) { console.warn(e); } topo.set(d.rings, r || { cells: [], joins: [] }); }
  return topo.get(d.rings);
}
const over = (s, q) => { const l = Math.hypot(q[2] - q[0], q[3] - q[1]), u = (q[2] - q[0]) / l, v = (q[3] - q[1]) / l; return [[s[0], s[1]], [s[2], s[3]]].every(([x, y]) => { const t = (x - q[0]) * u + (y - q[1]) * v; return Math.abs((x - q[0]) * v - (y - q[1]) * u) < 0.3 && t > -0.5 && t < l + 0.5; }); };
// 翼片只靠一條直的切口連著盒身，沒有任何折線：整片會掉下來，那條其實是折線，只是畫成刀線的樣子
function hung({ cells, joins }) {
  const out = [], per = (c) => c.pts.reduce((n, p, i) => { const q = c.pts[(i + 1) % c.pts.length]; return n + Math.hypot(p[0] - q[0], p[1] - q[1]); }, 0);
  cells.forEach((c, i) => {
    const l = joins.filter((j) => j.a === i || j.b === i), P = per(c); if (c.area < 150 || c.area / P < 3 || !l.length || l.some((j) => j.kind !== 'cut') || out.length > 5) return;
    const j = l.sort((a, b) => b.len - a.len)[0], o = cells[j.a === i ? j.b : j.a]; if (!j.line || l.reduce((n, q) => n + q.len, 0) > 0.45 * P || o.area < c.area * 0.5) return;
    const [x0, y0, x1, y1] = j.line, L = Math.hypot(x1 - x0, y1 - y0); if (L < 15 || L > 1.1 * j.len || L < 0.7 * wide(c, (x1 - x0) / L, (y1 - y0) / L)) return; out.push(j.line);
  });
  return out;
}
// 膠邊一路延伸到屋頂旁邊，刀模上沒有畫折線，但屋頂往內靠的時候那裡一定會折
// 上下兩面牆都在同一個位置折出角片，中間那一片卻少了一條折線：補上
function lost({ cells, joins }) {
  const out = [], f = joins.filter((j) => j.kind === 'fold'), of = (i) => f.filter((j) => j.a === i || j.b === i), ends = (j) => [j.p, j.q], gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  cells.forEach((A, i) => {
    const l = of(i).filter((j) => j.len > 25); if (l.length < 2 || out.length > 3) return;
    // 折線的端點外面還接著一條垂直的折線（角片）
    const turned = (j, p) => { const o = j.a === i ? j.b : j.a; return of(o).some((q) => q !== j && Math.abs(q.u[0] * j.u[0] + q.u[1] * j.u[1]) < 0.05 && ends(q).some((e) => gap(e, p) < 1.5)); };
    for (const [n, a] of l.entries()) for (const b of l.slice(n + 1)) {
      if (Math.abs(a.u[0] * b.u[1] - a.u[1] * b.u[0]) > 0.02) continue;
      for (const p of ends(a)) for (const q of ends(b)) {
        const g = gap(p, q), [s0, s1] = span(A, ...a.u), v = p[0] * a.u[0] + p[1] * a.u[1]; if (g < 20 || Math.abs((q[0] - p[0]) * a.u[0] + (q[1] - p[1]) * a.u[1]) > 0.02 * g || v < s0 + 5 || v > s1 - 5) continue;
        // 這條線上、或是同一側的邊上已經有折線就不用補
        if (of(i).some((j) => j !== a && j !== b && Math.abs(j.u[0] * a.u[0] + j.u[1] * a.u[1]) < 0.1 && Math.min(...ends(j).map((e) => Math.abs(e[0] * a.u[0] + e[1] * a.u[1] - v))) < 10)) continue;
        if (turned(a, p) && turned(b, q)) out.push([...p, ...q]);
      }
    }
  });
  return out;
}
// 盒身對面那一片一樣寬、總長也一樣，它有折線把翼片分出來，這一片卻沒畫：補在同一個高度
function twin({ cells, joins }) {
  const out = [], f = joins.filter((j) => j.kind === 'fold'), of = (i) => f.filter((j) => j.a === i || j.b === i), par = (a, b) => Math.abs(a.u[0] * b[1] - a.u[1] * b[0]) < 0.02, near = (a, b, e) => Math.abs(a - b) < e;
  cells.forEach((A, i) => {
    if (A.area < 400 || out.length > 3) return;
    for (const side of of(i)) { // 盒身的折線：和要補的那條垂直
      const u = [-side.u[1], side.u[0]], mid = side.a === i ? side.b : side.a, W = wide(A, ...u), [a0, a1] = span(A, ...side.u);
      for (const q of of(mid)) {
        const o = q.a === mid ? q.b : q.a; if (o === i || !par(q, side.u) || !near(wide(cells[o], ...u), W, 0.04 * W)) continue;
        for (const j of of(o)) {
          const c = j.a === o ? j.b : j.a; if (!par(j, u) || j.len < 0.8 * W || reach(cells[c], j) < 15) continue;
          const v = j.mid[0] * side.u[0] + j.mid[1] * side.u[1], [t0, t1] = span(cells[o], ...side.u), [c0, c1] = span(cells[c], ...side.u), up = (c0 + c1) / 2 > v;
          if (!near(up ? a1 : a0, up ? c1 : c0, 3) || !near(up ? a0 : a1, up ? t0 : t1, 3) || v < a0 + 12 || v > a1 - 12 || of(i).some((k) => par(k, u) && near(k.mid[0] * side.u[0] + k.mid[1] * side.u[1], v, 12))) continue;
          const [x0, x1] = span(A, ...u), P = (x) => [u[0] * x + side.u[0] * v, u[1] * x + side.u[1] * v]; out.push([...P(x0), ...P(x1)]); return;
        }
      }
    }
  });
  return out;
}
function missing(S) {
  const { cells, joins } = S, out = [...lost(S), ...twin(S), ...hung(S)], skew = (a, b) => { const c = Math.abs(a.u[0] * b.u[0] + a.u[1] * b.u[1]); return c > 0.1 && c < 0.995; };
  cells.forEach((A, i) => {
    const l = joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j.a === i ? j.b : j.a, j]);
    for (const [g, j] of l) for (const [b, k] of l) {
      if (g === b || Math.abs(j.u[0] * k.u[0] + j.u[1] * k.u[1]) < 0.999 || reach(A, k) > 0.45 * reach(cells[b], k) || !joins.some((q) => q.kind === 'fold' && (q.a === g || q.b === g) && skew(q, j))) continue;
      const s = k.u, at = (c) => span(c, ...s), [a0, a1] = [j.p, j.q].map(([x, y]) => x * s[0] + y * s[1]).sort((x, y) => x - y), [b0, b1] = [k.p, k.q].map(([x, y]) => x * s[0] + y * s[1]).sort((x, y) => x - y); if (a1 > b0 + 1 && b1 > a0 + 1) continue;
      const v = a1 <= b0 + 1 ? b0 : b1, [n0, n1] = at(A); if (v < n0 + 3 || v > n1 - 3 || out.length > 3) continue;
      const [x0, x1] = span(A, -s[1], s[0]); out.push([-s[1] * x0 + s[0] * v, s[0] * x0 + s[1] * v, -s[1] * x1 + s[0] * v, s[0] * x1 + s[1] * v]);
    }
  });
  return out;
}
export function canFold(d) {
  if (d.blank || !d.folds.length) return false;
  const S = panelsOf(d);
  if (S.ok === undefined) { S.ok = S.joins.some((j) => j.kind === 'fold'); if (S.ok) try { planOf(d); } catch (e) { console.warn(e); S.ok = false; } } // 算不出折法的刀模維持攤平
  return S.ok;
}

// 從懸空的端點往前看，多遠會碰到另一條線（mm）；沒有就回傳 0
// 插舌的折線兩端常有卡扣：最外面幾 mm 換成錯開不到 1 mm 的切口。當成同一條直線，插舌才折得起來
function tongues(d) {
  let folds = d.folds.map((s) => s.slice(0, 4)), slits = d.slits.map((s) => s.slice(0, 4));
  const L = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
  for (const f of folds.filter((s) => L(s) > 15)) {
    const l = L(f), u = (f[2] - f[0]) / l, v = (f[3] - f[1]) / l, [ox, oy] = f, T = (x, y) => (x - ox) * u + (y - oy) * v, N = (x, y) => Math.abs((x - ox) * v - (y - oy) * u);
    const step = (end, dir) => [...folds, ...slits].find((s) => { // 從折線的一端往外接、平行但錯開一點的短線
      if (s === f || L(s) < 1 || L(s) > 12) return false;
      const n = [N(s[0], s[1]), N(s[2], s[3])], t = [T(s[0], s[1]), T(s[2], s[3])].map((q) => (q - end) * dir).sort((a, b) => a - b);
      return n.every((q) => q > 0.05 && q < 1) && Math.abs(n[0] - n[1]) < 0.1 && Math.abs(t[0]) < 0.7;
    });
    const a = step(0, -1), b = step(l, 1); if (!a || !b) continue;
    const near = (s) => L(s) < 1.4 && [[s[0], s[1]], [s[2], s[3]]].every(([x, y]) => N(x, y) < 1.1 && Math.min(Math.abs(T(x, y)), Math.abs(T(x, y) - l)) < 0.7), keep = (s) => s !== a && s !== b && (s === f || !near(s));
    const t0 = Math.min(T(a[0], a[1]), T(a[2], a[3])), t1 = Math.max(T(b[0], b[1]), T(b[2], b[3]));
    folds = folds.filter(keep); slits = slits.filter(keep); f.splice(0, 4, ox + u * t0, oy + v * t0, ox + u * t1, oy + v * t1);
  }
  // 卡扣做得比較複雜的：插舌的折線分成好幾段，前後錯開 1–2 mm，中間用很短的直線連著。合成最長那一段所在的直線
  for (const f of folds.slice()) {
    const l = L(f); if (!folds.includes(f) || l < 25) continue; const u = (f[2] - f[0]) / l, v = (f[3] - f[1]) / l, [ox, oy] = f, T = (x, y) => (x - ox) * u + (y - oy) * v, N = (x, y) => (x - ox) * v - (y - oy) * u, at = (s) => [[T(s[0], s[1]), N(s[0], s[1])], [T(s[2], s[3]), N(s[2], s[3])]];
    const par = [...folds, ...slits].filter((s) => s !== f && L(s) > 3 && L(s) < 0.7 * l).map((s) => ({ s, q: at(s).sort((a, b) => a[0] - b[0]) })).filter(({ q: [a, b] }) => Math.abs(a[1] - b[1]) < 0.1 && Math.abs(a[1]) > 0.3 && Math.abs(a[1]) < 2.6);
    let lo = 0, hi = l, used = []; for (let k = 0; k < 4; k++) for (const p of par) { if (used.includes(p)) continue; const [a, b] = [p.q[0][0], p.q[1][0]]; if (Math.abs(b - lo) < 0.7) { lo = a; used.push(p); } else if (Math.abs(a - hi) < 0.7) { hi = b; used.push(p); } }
    const ends = used.some((p) => p.q[0][0] < -2) && used.some((p) => p.q[1][0] > l + 2); if (!ends) continue;
    const drop = (s) => s !== f && at(s).every(([t, n]) => t > lo - 0.3 && t < hi + 0.3 && Math.abs(n) < 2.6) && (used.some((p) => p.s === s) || L(s) < 2.7 || par.some((p) => p.s === s));
    folds = folds.filter((s) => !drop(s)); slits = slits.filter((s) => !drop(s)); f.splice(0, 4, ox + u * lo, oy + v * lo, ox + u * hi, oy + v * hi);
  }
  return { folds, slits };
}
function ahead(net, v, ux, uy, lim) {
  let best = 0;
  for (const e of net.edges.values()) {
    if (e.a === v || e.b === v) continue;
    const ax = net.x[e.a] - net.x[v], ay = net.y[e.a] - net.y[v], ex = net.x[e.b] - net.x[e.a], ey = net.y[e.b] - net.y[e.a], D = ux * ey - uy * ex; if (Math.abs(D) < 0.05 * Math.hypot(ex, ey)) continue;
    const t = (ax * ey - ay * ex) / D, q = (ax * uy - ay * ux) / D, m = 2.6 / Math.hypot(ex, ey); // 對面那條線自己也可能差一點
    if (t > 2 && t < lim && q > -m && q < 1 + m && (!best || t < best)) best = t;
  }
  return best;
}
// 正前方是開孔的直邊，中間隔著圓角：折線直接連過去
function hole(net, v, ux, uy, lim) {
  let best = 0;
  for (const e of net.edges.values()) {
    if (e.a === v || e.b === v || e.kind === 3) continue;
    const q = [e.a, e.b].map((k) => { const dx = net.x[k] - net.x[v], dy = net.y[k] - net.y[v]; return [dx * ux + dy * uy, Math.abs(dx * uy - dy * ux)]; }); if (q[0][1] > 0.3 || q[1][1] > 0.3) continue;
    const t = Math.min(q[0][0], q[1][0]); if (t > 0.5 && t < lim && Math.abs(q[0][0] - q[1][0]) > 3 && (!best || t < best)) best = t;
  }
  return best;
}
function split(d) {
  const loops = d.rings.map(pairs), cut = d.holes.map((q) => pairs(q.slice(1)));
  const walls = [...loops, ...cut].flatMap((r) => r.map((p, i) => [...p, ...r[(i + 1) % r.length], 1]));
  const paper = (x, y) => loops.some((r) => inRing(r, x, y)) && !cut.some((r) => inRing(r, x, y));
  const { folds, slits } = tongues(d), lines = [...walls, ...slits.map((s) => [...s, 2]), ...folds.map((s) => [...s, 3])];
  // 折線或切口差一點才碰到別條線：只延長懸空的那一端
  const first = new Net().add(lines), star = first.star(), grow = [];
  for (const v of first.ends()) {
    const e = star.get(v)[0]; if (e.kind === 1) continue;
    const o = e.a === v ? e.b : e.a, dx = first.x[v] - first.x[o], dy = first.y[v] - first.y[o], l = Math.hypot(dx, dy);
    // 大尺寸的刀模，折線常常停在離轉角 5–8 mm 的地方：前面確實有線才延長那麼遠
    let far = 2.6; const lone = e.kind === 3 && star.get(o).length === 1; if (e.kind === 3 && l * (lone ? 0.16 : 0.07) > far) { const lim = Math.min(9, l * (lone ? 0.16 : 0.07)), hit = ahead(first, v, dx / l, dy / l, lim); if (hit) far = hit + 0.05; }
    if (e.kind === 3 && l > 8) { const t = hole(first, v, dx / l, dy / l, Math.min(9, l * 0.5)); if (t) far = t; }
    grow.push([first.x[v], first.y[v], first.x[v] + (dx / l) * far, first.y[v] + (dy / l) * far, e.kind]);
  }
  // 兩條折線在紙張中間接成 L 形，再過去幾 mm 就是缺口（信封的角）：各自沿原方向延長到缺口，兩邊的翼片才分得開
  for (const [v, l] of star) {
    if (l.length !== 2 || l.some((e) => e.kind !== 3)) continue;
    const dir = l.map((e) => { const o = e.a === v ? e.b : e.a, dx = first.x[v] - first.x[o], dy = first.y[v] - first.y[o], q = Math.hypot(dx, dy); return [dx / q, dy / q, q]; });
    if (dir.some((q) => q[2] < 12) || Math.abs(dir[0][0] * dir[1][1] - dir[0][1] * dir[1][0]) < 0.6) continue;
    for (const [ux, uy] of dir) grow.push([first.x[v], first.y[v], first.x[v] + ux * 14, first.y[v] + uy * 14, 3]);
  }
  // 轉角畫成斷開的：兩條垂直的折線各自停在交點前幾 mm，前面又沒有別的線。補到交點
  const tip = first.ends().filter((v) => star.get(v)[0].kind === 3).map((v) => { const e = star.get(v)[0], o = e.a === v ? e.b : e.a, dx = first.x[v] - first.x[o], dy = first.y[v] - first.y[o], q = Math.hypot(dx, dy) || 1; return { v, x: first.x[v], y: first.y[v], u: [dx / q, dy / q], q }; }).filter((t) => t.q > 25);
  for (const [i, a] of tip.entries()) for (const b of tip.slice(i + 1)) {
    const D = a.u[0] * b.u[1] - a.u[1] * b.u[0]; if (Math.abs(D) < 0.95 || Math.hypot(a.x - b.x, a.y - b.y) > 6) continue;
    const s = ((b.x - a.x) * b.u[1] - (b.y - a.y) * b.u[0]) / D, w = ((b.x - a.x) * a.u[1] - (b.y - a.y) * a.u[0]) / D; if (s < -0.1 || w < -0.1 || s + w < 0.2) continue;
    const X = [a.x + a.u[0] * s, a.y + a.u[1] * s]; grow.push([a.x, a.y, ...X, 3], [b.x, b.y, ...X, 3]);
  }
  // 折線中間錯開不到 1 mm（卡榫的位置）又沒有畫連接線：兩個端點接起來
  const tips = first.ends().filter((v) => star.get(v)[0].kind === 3);
  for (const v of tips) { const q = [...star.keys()].map((o) => [Math.hypot(first.x[o] - first.x[v], first.y[o] - first.y[v]), o]).filter(([l, o]) => o !== v && l > 0.02 && l < 0.9 && star.get(o).some((e) => e.kind === 3) && !star.get(o).some((e) => e.a === v || e.b === v)).sort((a, b) => a[0] - b[0])[0]; if (q) grow.push([first.x[v], first.y[v], first.x[q[1]], first.y[q[1]], 3]); }
  // 缺口的尖端離折線還差一點點：補到折線上，兩邊的翼片才分得開
  const lens = folds.map((s) => [...s, Math.hypot(s[2] - s[0], s[3] - s[1])]).filter((s) => s[4] > 5);
  for (const r of [...loops, ...cut]) for (const [x, y] of r) {
    let top = 0.6, to = null; for (const s of lens) { const t = Math.max(0, Math.min(1, ((x - s[0]) * (s[2] - s[0]) + (y - s[1]) * (s[3] - s[1])) / (s[4] * s[4]))), a = s[0] + t * (s[2] - s[0]), b = s[1] + t * (s[3] - s[1]), l = Math.hypot(x - a, y - b); if (l < top) { top = l; to = [a, b]; } }
    if (to && top > 0.02 && paper((x + to[0]) / 2, (y + to[1]) / 2)) grow.push([x, y, ...to, 2]);
  }
  const net = grow.length ? new Net().add([...lines, ...grow]) : first;
  net.prune();
  const { list, face } = net.faces(), kind = (a, b) => net.edges.get(a < b ? `${a},${b}` : `${b},${a}`).kind;
  const cells = [], own = new Map(); // 面的編號 → 片的編號
  list.forEach((f, i) => { if (f.area < 0.05) return; const pts = net.points(f.ring); if (!paper(...innerPoint(pts))) return; own.set(i, cells.length); cells.push({ ring: f.ring, holes: [], pts, area: f.area, b: bboxOf(pts) }); });
  if (!cells.length || cells.length > MAX) return null;
  // 沒有和外圍相連的一群線（開孔、切成舌片的 U 形）：外圍是包住它的那一片的洞
  list.forEach((f, i) => {
    if (f.area > -0.05) return;
    const p = net.points([f.ring[0]])[0]; let best = -1;
    cells.forEach((c, k) => { if (c.area > -f.area * 1.0001 && (best < 0 || c.area < cells[best].area) && inRing(c.pts, ...p)) best = k; });
    if (best >= 0) { own.set(i, best); cells[best].holes.push(f.ring); }
  });
  // 兩片共用的邊
  const m = new Map();
  cells.forEach((c, i) => {
    c.loops = [c.ring, ...c.holes];
    c.side = c.loops.map((r) => r.map((a, k) => {
      const b = r[(k + 1) % r.length], n = own.get(face.get(b * 1e6 + a)), q = kind(a, b);
      if (n === undefined) return { to: -1 };
      if (n === i) return { to: q === 3 ? i : -1 };
      const key = i < n ? `${i},${n},${q === 3 ? 3 : 1}` : `${n},${i},${q === 3 ? 3 : 1}`;
      if (!m.has(key)) m.set(key, []);
      if (i < n) m.get(key).push([a, b]);
      return { to: n, fold: q === 3 };
    }));
  });
  const joins = [];
  for (const [key, edges] of m) {
    const [i, j, q] = key.split(',').map(Number), P = (v) => [net.x[v], net.y[v]], L = ([a, b]) => Math.hypot(net.x[a] - net.x[b], net.y[a] - net.y[b]);
    const long = edges.reduce((p, e) => (L(e) > L(p) ? e : p)), sum = edges.reduce((s, e) => s + L(e), 0);
    if (q !== 3 || sum < 1.2) { // line：切口是一條直線時的兩端
      let line = null; if (sum > 15) { const pts = [...new Set(edges.flat())].map(P), [a, b] = [[long[0], long[1]]].map((e) => e.map(P))[0], g = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / g, uy = (b[1] - a[1]) / g; if (pts.every(([x, y]) => Math.abs((x - a[0]) * uy - (y - a[1]) * ux) < 0.35)) { const t = pts.map((p) => [(p[0] - a[0]) * ux + (p[1] - a[1]) * uy, p]).sort((p, r) => p[0] - r[0]); line = [...t[0][1], ...t.at(-1)[1]]; } }
      joins.push({ a: i, b: j, kind: 'cut', len: sum, line }); continue;
    }
    // 是不是同一條直線：以最長那段定方向，再看每一點離兩端連線多遠
    let [ux, uy] = [net.x[long[1]] - net.x[long[0]], net.y[long[1]] - net.y[long[0]]]; const ul = Math.hypot(ux, uy); ux /= ul; uy /= ul;
    const at = (v) => net.x[v] * ux + net.y[v] * uy, vs = [...new Set(edges.flat())].sort((p, r) => at(p) - at(r)), p0 = P(vs[0]), p1 = P(vs.at(-1)), l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
    const u = [(p1[0] - p0[0]) / l, (p1[1] - p0[1]) / l], off = Math.max(...vs.map((v) => Math.abs((net.x[v] - p0[0]) * u[1] - (net.y[v] - p0[1]) * u[0])));
    if (off > Math.max(0.35, l * 0.006)) { // 大半在同一條直線上，只有卡榫的地方凸出去一點：還是折線，凸出去的那幾段是切口
      const on = edges.filter((e) => e.every((v) => Math.abs((net.x[v] - net.x[long[0]]) * uy - (net.y[v] - net.y[long[0]]) * ux) < 0.35)), n = on.reduce((k, e) => k + L(e), 0);
      const jog = off < 0.9 && l > 8 && n > 0.5 * l && edges.every((e) => L(e) < 1 || Math.abs((net.x[e[1]] - net.x[e[0]]) * uy - (net.y[e[1]] - net.y[e[0]]) * ux) < 0.05 * L(e)); // 兩段平行的折線錯開不到 1 mm
      if (jog || (off < 4 && l > 25 && n > 0.55 * l && L(long) < 0.9 * n)) { const w = [...new Set(on.flat())].sort((p, r) => at(p) - at(r)), a = P(w[0]), b = P(w.at(-1)), q = Math.hypot(b[0] - a[0], b[1] - a[1]); if (q > (jog ? 0.5 : 0.7) * l) { joins.push({ a: i, b: j, kind: 'fold', len: q, p: a, q: b, u: [(b[0] - a[0]) / q, (b[1] - a[1]) / q], runs: on.map((e) => e.slice().sort((p, r) => at(p) - at(r))).sort((p, r) => at(p[0]) - at(r[0])), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }); continue; } }
      joins.push({ a: i, b: j, kind: 'curve', len: sum, edges }); continue; } // 彎的折線先維持平面
    const runs = [];
    for (const e of edges.map((q2) => q2.slice().sort((p, r) => at(p) - at(r))).sort((p, r) => at(p[0]) - at(r[0]))) { const r = runs.at(-1); if (r && r[1] === e[0]) r[1] = e[1]; else runs.push(e); }
    joins.push({ a: i, b: j, kind: 'fold', len: sum, p: p0, q: p1, u, runs, mid: [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2] });
  }
  // 兩片之間是 L 形的兩條折線：紙不可能同時沿兩條折。和旁邊那片的邊緣齊平的那一條其實是切開的（杯架的提把從盒身上翻出來）
  for (const [n, J] of joins.entries()) {
    if (J.kind !== 'curve') continue; const legs = [], P = (v) => [net.x[v], net.y[v]];
    for (const e of J.edges) { const [a, b] = e.map(P), l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.3) continue; const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], g = legs.find((q) => Math.abs(q.u[0] * u[1] - q.u[1] * u[0]) < 0.05 && Math.abs((a[0] - q.p[0]) * q.u[1] - (a[1] - q.p[1]) * q.u[0]) < 0.6); if (g) { g.l += l; g.e.push(e); } else legs.push({ u, p: a, l, e: [e] }); }
    const [p, q] = legs.sort((a, b) => b.l - a.l), set = (on) => {
      const at = (v) => net.x[v] * on.u[0] + net.y[v] * on.u[1], runs = on.e.map((e) => e.slice().sort((a, b) => at(a) - at(b))).sort((a, b) => at(a[0]) - at(b[0])), a = P(runs[0][0]), b = P(runs.at(-1)[1]), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      joins[n] = { a: J.a, b: J.b, kind: 'fold', len: l, p: a, q: b, u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], runs, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: true };
      const off = new Set(J.edges.filter((e) => !on.e.includes(e)).map(([a, b]) => (a < b ? `${a},${b}` : `${b},${a}`)));
      for (const i of [J.a, J.b]) cells[i].loops.forEach((r, k) => r.forEach((v, m) => { const o = r[(m + 1) % r.length]; if (off.has(v < o ? `${v},${o}` : `${o},${v}`)) cells[i].side[k][m].fold = false; }));
    };
    // 折線兩頭削了斜角，翼片又伸出去很遠：沿中間那一段折。（信封裡畫的膠水範圍也是梯形，但它貼著紙邊，不算）
    if (q && p.l > 0.68 * J.len && p.l > 25) {
      const dist = (v) => Math.abs((net.x[v] - p.p[0]) * p.u[1] - (net.y[v] - p.p[1]) * p.u[0]), high = Math.max(...J.edges.flat().map(dist)), deep = (i) => Math.max(...cells[i].ring.map(dist));
      if (high < 16 && Math.min(deep(J.a), deep(J.b)) > 2.5 * high) { set(p); continue; }
    }
    // 折線中間錯開 1–3 mm，分成前後兩三段：沿最長的那一段折
    if (q && J.len > (Math.min(cells[J.a].area, cells[J.b].area) > 2 * J.len ** 2 ? 11 : 15) && p.l > 0.35 * J.len) { const s = p.e.flat().map((v) => net.x[v] * p.u[0] + net.y[v] * p.u[1]), lo = Math.min(...s), hi = Math.max(...s), step = hi - lo > 0.9 * wide(cells[J.a].area < cells[J.b].area ? cells[J.a] : cells[J.b], ...p.u), l = legs.filter((g) => Math.abs(g.u[0] * p.u[1] - g.u[1] * p.u[0]) < 0.05 && Math.abs((g.p[0] - p.p[0]) * p.u[1] - (g.p[1] - p.p[1]) * p.u[0]) < (step && p.l + g.l < 1.1 * (hi - lo) ? 6 : 3.2)); if (l.length > 1 && l.reduce((n, g) => n + g.l, 0) > 0.78 * J.len) { set(p); continue; } }
    if (!q || q.l < 20 || p.l + q.l < 0.94 * J.len || Math.abs(p.u[0] * q.u[0] + p.u[1] * q.u[1]) > 0.05) continue;
    const level = (g) => joins.some((k) => { const i = k.a === J.a || k.a === J.b ? k.b : k.b === J.a || k.b === J.b ? k.a : -1; if (k === J || k.kind !== 'fold' || i < 0 || i === J.a || i === J.b || Math.abs(k.u[0] * g.u[0] + k.u[1] * g.u[1]) > 0.05) return false; const w = [-g.u[1], g.u[0]], v = g.p[0] * w[0] + g.p[1] * w[1], s = cells[i].pts.map(([x, y]) => x * w[0] + y * w[1]); return Math.min(Math.abs(Math.min(...s) - v), Math.abs(Math.max(...s) - v)) < 1.5; });
    const cutLeg = level(q) ? q : level(p) ? p : null, on = cutLeg === q ? p : q; if (!cutLeg) continue;
    set(on);
  }
  for (const c of cells) { c.x = net.x; c.y = net.y; c.in = innerPoint(c.pts); }
  return { cells, joins, slits };
}

/* ---------- 折法：主面、折的順序、每條折線的角度 ---------- */

// 認得的盒型。使用者可以自己指定（d.kind），沒有指定就照線條的排列判斷
export const KINDS = { upright: '直立盒（反插、扣底、糊底）', gable: '提把盒（屋頂型）', mailer: '飛機盒、橫放的盒子', tray: '托盤、天地盒', book: '書型盒', wallet: '泡殼卡夾（雙層對裱）', wrap: '有書背的卡夾', poly: '多角柱盒（三角柱、六角）', arch: '枕頭盒、筒形立牌（弧形折線）', fold: '信封、折頁（折平）', zig: '彈簧折' };

// 一片沿著某個方向的範圍
const span = (c, x, y) => { let a = 1e9, b = -1e9; for (const [p, q] of c.pts) { const v = p * x + q * y; if (v < a) a = v; if (v > b) b = v; } return [a, b]; };
const wide = (c, x, y) => { const [a, b] = span(c, x, y); return b - a; };
// 垂直於折線的寬度
const reach = (c, j) => wide(c, -j.u[1], j.u[0]);

// 沿同方向的折線一直接下去的片：盒身繞一圈時會有四片以上
function chainOf({ cells, joins }, base, u) {
  const tall = joins.some((j) => j.apart), seen = new Set([base]), st = [base], B = span(cells[base], ...u), level = (i) => { const [a, b] = span(cells[i], ...u); return Math.min(b, B[1]) - Math.max(a, B[0]) > 0.4 * Math.min(b - a, B[1] - B[0]); }; // 要和主面同一排，不會繞到翼片那一排去
  while (st.length) { const i = st.pop(); for (const j of joins) if (j.kind === 'fold' && (j.a === i || j.b === i) && Math.abs(j.u[0] * u[1] - j.u[1] * u[0]) < 0.03 && j.len > 0.36 * wide(cells[base], ...u)) { const o = j.a === i ? j.b : j.a; if (j.len < 0.6 * Math.min(wide(cells[base], ...u), wide(cells[i], ...u)) && (!tall || j.len < 0.98 * wide(cells[o], ...u))) continue; if (!seen.has(o) && level(o)) { seen.add(o); st.push(o); } } }
  return seen;
}
// 圍成一圈的等寬片數：三角柱、六角盒這類（四面的由 tubeOf 判斷）。要有一片窄的膠邊，才不會和折頁搞混
function polyOf(S, base, u) {
  const set = chainOf(S, base, u), w = [...set].map((i) => wide(S.cells[i], -u[1], u[0])), W = wide(S.cells[base], -u[1], u[0]), n = w.filter((v) => Math.abs(v / W - 1) < 0.04).length, thin = w.filter((v) => v < 0.6 * W).length;
  // 四片一樣寬，其中一片的兩端接著正三角形：三角立牌，第四片疊在第一片外面
  if (n === 4 && set.size === 4) {
    const { cells, joins } = S, X = [-u[1], u[0]], tri = [...set].filter((i) => joins.filter((j) => { const o = j.a === i ? j.b : j.b === i ? j.a : -1; if (o < 0 || set.has(o) || j.kind !== 'fold' || Math.abs(j.u[0] * X[1] - j.u[1] * X[0]) > 0.05 || j.len < 0.85 * W) return false; const near = [o, ...joins.filter((q) => q.kind !== 'cut' && (q.a === o || q.b === o)).map((q) => (q.a === o ? q.b : q.a)).filter((k) => k !== i)], h = Math.max(...near.map((k) => reach(cells[k], j))), full = Math.max(...near.flatMap((k) => cells[k].pts.map(([x, y]) => Math.abs((x - j.p[0]) * j.u[1] - (y - j.p[1]) * j.u[0])))); return cells[o].area < 0.72 * j.len * h && full > 0.7 * W && full < 1.1 * W; }).length === 2);
    if (tri.length === 1) return { u, set, vertical: Math.abs(u[1]) > 0.7, poly: 3 };
  }
  return n !== 4 && n >= 3 && n <= 12 && thin === 1 && n + thin === set.size ? { u, set, vertical: Math.abs(u[1]) > 0.7, poly: n } : null;
}
// 有沒有圍成一圈：隔一片之後又是同樣寬的一片（正面、側面、背面）
function tubeOf(S, base, u) {
  const set = chainOf(S, base, u), { cells, joins } = S, w = wide(cells[base], -u[1], u[0]), next = (i, not) => joins.flatMap((j) => (j.kind === 'fold' && (j.a === i || j.b === i) ? [j.a === i ? j.b : j.a] : [])).filter((o) => o !== not && set.has(o));
  const ring = set.size >= 4 && next(base).some((i) => next(i, base).some((o) => Math.abs(wide(cells[o], -u[1], u[0]) / w - 1) < 0.08));
  // 寬、窄、寬、寬：最後一片是對折回來的襯裡，不是圍一圈
  const row = [...set].map((i) => span(cells[i], -u[1], u[0])).filter(([a, b]) => b - a > 3).sort((a, b) => a[0] - b[0]).map(([a, b]) => b - a), big = (v) => Math.abs(v / w - 1) < 0.08, twin = row.some((v, k) => k && big(v) && big(row[k - 1])) && row.filter((v) => v < 0.45 * w).length >= 2 && row.filter(big).length === 3;
  if (ring && twin) return null;
  return ring || (set.size >= 5 && bagRow(S, set, u)) ? { u, set, vertical: Math.abs(u[1]) > 0.7 } : null;
}
// 紙袋：側面中間多一條線，排成「寬、窄、窄、寬、窄、窄」
function bagRow({ cells }, set, u) {
  const X = [-u[1], u[0]], l = [...set].map((i) => span(cells[i], ...X)).filter(([a, b]) => b - a > 3).sort((a, b) => a[0] - b[0]).filter((q, k, m) => !k || q[0] - m[k - 1][0] > 1).map(([a, b]) => b - a), like = (a, b) => Math.abs(a / b - 1) < 0.08;
  return [l, l.slice().reverse()].some((l) => l.some((w, k) => { const [n, m, o, p, q = 0] = l.slice(k + 1); return p && like(o, w) && Math.abs(n / m - 1) < 0.15 && n < 0.6 * w && (like(p, n + m) || (Math.abs(p / n - 1) < 0.15 && like(p + q, n + m))); }));
}
// 立牌：寬（斜面）、窄（頂）、寬（斜面），兩端各接一片底，兩片底疊在一起。回傳每條折線的角度與當底的那一片
// 雙面立牌：兩片一樣大的面在頂端對折，兩片底各接在另一頭，舌頭插進切口，從旁邊看是三角形
function tentOf(S) {
  const { cells, joins } = S, l = joins.filter((j) => j.kind === 'fold').sort((a, b) => b.len - a.len), [j] = l; if (!j || cells.length > 8) return null;
  const { a, b } = j, X = [-j.u[1], j.u[0]], s = wide(cells[a], ...X), par = (q) => Math.abs(q.u[0] * j.u[1] - q.u[1] * j.u[0]) < 0.03; if (s < 60 || Math.abs(wide(cells[b], ...X) / s - 1) > 0.03 || j.len < 0.97 * wide(cells[a], ...j.u)) return null;
  const kids = (i) => l.filter((q) => q !== j && (q.a === i || q.b === i)).map((q) => [q.a === i ? q.b : q.a, q]), ka = kids(a), kb = kids(b); if (ka.length !== 1 || kb.length !== 1 || !par(ka[0][1]) || !par(kb[0][1])) return null;
  const [fa, qa] = ka[0], [fb, qb] = kb[0], ra = reach(cells[fa], qa), rb = reach(cells[fb], qb), tip = (f, not) => l.find((q) => q !== not && (q.a === f || q.b === f) && par(q)); if ([[ra, qa], [rb, qb]].some(([r, q]) => r < 12 || r > 0.7 * s || Math.abs(rise(q, j) / s - 1) > 0.12)) return null;
  const ta = tip(fa, qa), tb = tip(fb, qb), low = ta && !tb ? fb : tb && !ta ? fa : ra >= rb ? fa : fb, hinge = low === fa ? qa : qb, far = low === fa ? ra : rb, top = low === fa ? rb : ra;
  const slot = (S.slits || []).map((q) => [(q[0] + q[2]) / 2, (q[1] + q[3]) / 2]).concat(joins.filter((q) => q.p && q !== j && q !== qa && q !== qb && q !== ta && q !== tb).map((q) => q.mid)).map(([x, y]) => Math.abs((x - hinge.mid[0]) * X[0] + (y - hinge.mid[1]) * X[1])).filter((v) => v > 0.4 * far && v < far);
  const D = Math.min((slot.length ? Math.max(...slot) : 0.75 * far) + top, 1.1 * s), e = Math.asin(D / 2 / s) / DEG, on = new Map([[a, 90 + e], [b, 90 + e], [low === fa ? fb : fa, 90 + e]]); on.set(low === fa ? b : a, 180 - 2 * e);
  return { u: j.u, set: new Set([fa, a, b, fb]), vertical: false, poly: 5, stand: on, low, tent: true };
}
function standOf(S, base, u) {
  const { cells, joins } = S, X = [-u[1], u[0]], set = chainOf(S, base, u), l = [...set].filter((i) => wide(cells[i], ...X) > 1.5).sort((a, b) => span(cells[a], ...X)[0] - span(cells[b], ...X)[0]), w = l.map((i) => wide(cells[i], ...X)); if (l.length !== 5) return null;
  const [a, s, t, r, b] = w, len = wide(cells[l[1]], ...u); if (Math.abs(s / r - 1) > 0.03 || t > 0.4 * s || a > 0.8 * s || b > 0.8 * s || l.some((i) => Math.abs(wide(cells[i], ...u) / len - 1) > 0.05)) return null;
  // 舌頭插進另一片底的切口：兩片底疊起來多寬，由切口的位置決定
  const lo = span(cells[l[0]], ...X)[0], hi = span(cells[l[4]], ...X)[1], at = [...S.joins.filter((j) => j.kind !== 'fold').map((j) => j.p), ...(S.slits || []).map((q) => q.slice(0, 2))].filter((q) => q).map((q) => q[0] * X[0] + q[1] * X[1]), tab = (i) => joins.some((j) => j.kind === 'fold' && (j.a === i || j.b === i) && !set.has(j.a === i ? j.b : j.a) && Math.abs(j.u[0] * u[1] - j.u[1] * u[0]) < 0.03);
  const cut = tab(l[0]) ? at.map((v) => hi - v).filter((v) => v > 1.5 && v < b * 0.7) : tab(l[4]) ? at.map((v) => v - lo).filter((v) => v > 1.5 && v < a * 0.7) : [], D = cut.length ? a + b - Math.min(...cut) : Math.max(a, b);
  if (D < t * 1.15 || D > 1.2 * s || (!cut.length && !tab(l[0]) && !tab(l[4]))) return null;
  const e = Math.asin((D - t) / 2 / s) / DEG, bend = [90 + e, 90 - e, 90 - e, 90 + e], on = new Map(), low = cut.length ? (tab(l[0]) ? l[4] : l[0]) : a >= b ? l[0] : l[4], k = l.indexOf(low);
  l.forEach((i, q) => { if (q !== k) on.set(i, q > k ? bend[q - 1] : bend[q]); });
  return { u, set, vertical: false, poly: 5, stand: on, low };
}
// 瓶裝提盒：前後兩片斜面往內靠，兩側的三角形對折收在斜面裡面，上面用一條窄頂片連起來，頂片後面的扣片再蓋到另一片斜面外面
function capOf(S, up, tube) {
  const { cells, joins } = S, X = [-tube.u[1], tube.u[0]], row = [...tube.set].sort((a, b) => span(cells[a], ...X)[0] - span(cells[b], ...X)[0]), W = Math.max(...row.map((i) => wide(cells[i], ...X))), body = row.filter((i) => wide(cells[i], ...X) > 0.22 * W);
  const skew = (j) => Math.abs(j.u[0] * X[0] + j.u[1] * X[1]) > 0.1 && Math.abs(j.u[0] * tube.u[0] + j.u[1] * tube.u[1]) > 0.1, near = (i) => joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j.a === i ? j.b : j.a, j]), way = (i, f, j) => { const s = side(cells[i], cells[f], j); return -j.u[1] * s * tube.u[0] + j.u[0] * s * tube.u[1]; };
  const kids = (f, to) => near(f).filter(([i, j]) => !tube.set.has(i) && !skew(j) && Math.abs(j.u[0] * X[0] + j.u[1] * X[1]) > 0.99 && (!to || way(i, f, j) * to > 0.9) && j.len > 0.8 * wide(cells[f], ...X)).map(([i, j]) => ({ i, f, j, to: Math.sign(way(i, f, j)), R: reach(cells[i], j) }));
  for (let k = 0; k + 2 < body.length; k++) for (const A of kids(body[k])) for (const C of kids(body[k + 2], A.to)) {
    if (Math.abs(A.R / C.R - 1) > 0.03) continue;
    const D = wide(cells[body[k + 1]], ...X), mid = body.filter((_, q) => Math.abs(q - k) % 2 === 1).flatMap((b) => kids(b, A.to)).filter((m) => near(m.i).filter(([, j]) => skew(j)).length >= 2); if (!mid.length) continue;
    for (const [r, o] of [[A, C], [C, A]]) {
      const cap = near(r.i).filter(([i, j]) => i !== r.f && !skew(j) && Math.abs(j.u[0] * X[0] + j.u[1] * X[1]) > 0.99 && way(i, r.i, j) * r.to > 0.9 && j.len > 0.8 * r.j.len).map(([i, j]) => ({ i, f: r.i, j, R: reach(cells[i], j) }))[0]; if (!cap || cap.R > 0.7 * D || (D - cap.R) / 2 > 0.8 * r.R) continue;
      const flap = near(cap.i).filter(([i, j]) => i !== r.i && Math.abs(j.u[0] * X[0] + j.u[1] * X[1]) > 0.99).map(([i, j]) => ({ i, f: cap.i, j }))[0];
      // 膠邊在屋頂那一段也跟著斜面靠進去
      const strip = row.filter((i) => !body.includes(i)).flatMap((b) => kids(b, A.to)).filter((q) => Math.abs(q.R / r.R - 1) < 0.05);
      return { to: [X[0] * 0 + tube.u[0] * r.to, -tube.u[1] * r.to], D, R: r.R, f: cap.R, on: new Map([[r.i, cap.i], [o.i, undefined]]), ears: mid.map((m) => m.i), cap: cap.i, flap: flap?.i, strip: strip.map((q) => q.i), links: [r, o, ...mid, ...strip, cap, ...(flap ? [flap] : [])] };
    }
  }
  return null;
}
// 使用者指定是盒身圍成一圈的盒型：不必完全符合，挑接得最多片的方向
function tubeAs(S, base, dirs, kind) {
  if (!['upright', 'gable', 'mailer', 'poly'].includes(kind)) return null;
  const l = dirs.map((u) => ({ u, set: chainOf(S, base, u) })).filter((q) => q.set.size >= 3).sort((a, b) => b.set.size - a.set.size || Math.abs(b.u[1]) - Math.abs(a.u[1])), q = l[0]; if (!q) return null;
  const up = Math.abs(q.u[1]) > 0.7;
  if (kind !== 'poly') return { ...q, vertical: kind !== 'mailer', side: kind !== 'mailer' && !up };
  const w = [...q.set].map((i) => wide(S.cells[i], -q.u[1], q.u[0])), W = wide(S.cells[base], -q.u[1], q.u[0]), n = w.filter((v) => Math.abs(v / W - 1) < 0.12).length;
  return n >= 3 ? { ...q, vertical: up, poly: n } : null;
}
// 提把盒：盒身隔一面相對的兩片，同一端各接一片斜面，斜面再接一片提把。兩片斜面各自不夠蓋滿，合起來才夠，所以是往中央斜靠、提把直立相貼。
// 回傳 { to: 斜面朝哪邊（立體座標）, half: 每片斜面要往內多少, on: Map(斜面 → 提把), ears: 側面帶長孔的耳片 }
// 吊卡：盒身外面接一片、再接一片，兩片對折之後吊孔剛好重疊。第一片和盒身同一平面，第二片貼在它背後。回傳 Map(片 → 角度)
function hangOf({ cells }, up) {
  const m = new Map(), at = (c, ring, j) => { const x = ring.reduce((n, v) => n + c.x[v], 0) / ring.length - j.p[0], y = ring.reduce((n, v) => n + c.y[v], 0) / ring.length - j.p[1], t = ring.map((v) => c.x[v] * j.u[0] + c.y[v] * j.u[1]); return { t: x * j.u[0] + y * j.u[1], n: Math.abs(x * j.u[1] - y * j.u[0]), w: Math.max(...t) - Math.min(...t) }; };
  cells.forEach((c, k) => {
    const i = up[k]?.from, j = up[k]?.join; if (i === undefined || j.kind !== 'fold' || up[i]?.join.kind !== 'fold' || Math.abs(up[i].join.u[0] * j.u[1] - up[i].join.u[1] * j.u[0]) > 0.03) return;
    const a = cells[i].holes.map((h) => at(cells[i], h, j)), b = c.holes.map((h) => at(c, h, j)); if (!a.length || a.length !== b.length || reach(cells[i], j) > 0.6 * reach(cells[up[i].from], j)) return;
    if (a.every((p) => p.w > 5 && p.w < 0.5 * j.len && b.some((q) => Math.abs(p.t - q.t) < 2 && Math.abs(p.n - q.n) < 3 && Math.abs(p.w - q.w) < 2))) { m.set(i, 0); m.set(k, 180); }
  });
  return m;
}
const rise = (a, b) => Math.abs((b.mid[0] - a.p[0]) * a.u[1] - (b.mid[1] - a.p[1]) * a.u[0]); // 兩條平行折線的距離：斜面的實際長度，不算凸出去的插舌
function gableOf(S, up, tube, loose) {
  const { cells } = S, X = [-tube.u[1], tube.u[0]], pos = (i) => span(cells[i], ...X)[0], row = [...tube.set].sort((a, b) => pos(a) - pos(b)), W = Math.max(...row.map((i) => wide(cells[i], ...X))), body = row.filter((i) => wide(cells[i], ...X) > 0.22 * W);
  const cross = (j) => Math.abs(j.u[0] * tube.u[1] - j.u[1] * tube.u[0]) > 0.99, kids = (i) => cells.map((_, k) => k).filter((k) => up[k]?.from === i && up[k].join.kind === 'fold' && !tube.set.has(k) && cross(up[k].join));
  const way = (i) => { const { join: j, from } = up[i], s = side(cells[i], cells[from], j); return [-j.u[1] * s, j.u[0] * s]; }, same = (a, b) => a[0] * b[0] + a[1] * b[1] > 0.9;
  for (let k = 0; k + 2 < body.length; k++) {
    const D = wide(cells[body[k + 1]], ...X), roofs = [body[k], body[k + 2]].map((p) => kids(p).flatMap((r) => { const h = kids(r).filter((q) => same(way(q), way(r))).sort((a, b) => up[b].join.len - up[a].join.len)[0]; return h !== undefined && up[h].join.len > 0.5 * up[r].join.len ? [[r, h, rise(up[r].join, up[h].join), way(r)]] : []; }));
    for (const a of roofs[0]) for (const b of roofs[1]) {
      if (!same(a[3], b[3]) || Math.abs(a[2] / b[2] - 1) > 0.06 || a[2] + b[2] < D * 0.9 || a[2] > D * (loose ? 1.2 : 0.85)) continue;
      const ears = body.filter((_, q) => Math.abs(q - k) % 2 === 1).flatMap((p) => kids(p).filter((e) => same(way(e), a[3])));
      if (a[2] + b[2] < D * 0.97 && !loose && !ears.some((e) => slotted(S, up, e))) continue; // 斜面不夠長、頂是平的：有長孔的耳片才是提把盒
      return { to: [a[3][0], -a[3][1]], D, on: new Map([[a[0], a[1]], [b[0], b[1]]]), ears };
    }
  }
  return null;
}
// 平面提盒：底在中間，左右兩面牆各接一片斜面，斜面再接一片提把；另外兩邊的牆上有切出來的耳片。
// 兩片斜面加起來比底寬，才是往中央斜靠；剛好一樣寬的是對開的平蓋
function lowOf(S, base) {
  const { cells, joins } = S, of = (i) => joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j.a === i ? j.b : j.a, j]), B = cells[base], l = of(base);
  const next = (i, u, not) => of(i).filter(([o, j]) => o !== not && Math.abs(j.u[0] * u[1] - j.u[1] * u[0]) < 0.02).sort((a, b) => b[1].len - a[1].len)[0];
  const arm = ([w, j]) => { if (j.len < 0.8 * wide(B, ...j.u)) return null; const r = next(w, j.u, base), h = r && next(r[0], j.u, w); return h && r[1].len > 0.7 * j.len && h[1].len > 0.4 * j.len ? { w, j, r: r[0], h: h[0], H: reach(cells[w], j), R: rise(r[1], h[1]), T: reach(cells[h[0]], j) } : null; };
  for (const [n, a] of l.entries()) for (const b of l.slice(n + 1)) {
    if (Math.abs(a[1].u[0] * b[1].u[1] - a[1].u[1] * b[1].u[0]) > 0.02 || a[0] === b[0]) continue;
    const D = reach(B, a[1]), p = arm(a), q = p && arm(b); if (!q || Math.abs(p.H / q.H - 1) > 0.06 || Math.abs(p.R / q.R - 1) > 0.06 || p.R + q.R < 0.96 * D || p.R > 0.85 * D || p.H > 0.8 * D || Math.max(p.T, q.T) > 0.8 * p.R || Math.min(p.T, q.T) < 0.2 * p.R || Math.abs(p.T / q.T - 1) > 0.15) continue;
    if (l.filter(([, j]) => Math.abs(j.u[0] * a[1].u[0] + j.u[1] * a[1].u[1]) < 0.05).length < 2) continue;
    return { D, on: new Map([[p.r, p.h], [q.r, q.h]]), walls: [p.w, q.w], axis: a[1].u, H: p.H };
  }
  return null;
}
// 斜面的角度：由長度反推，兩片提把剛好在盒子中央相貼
function pitch(R, D, trim, t) {
  const len = 2 * trim, s = R - 2 * trim, goal = (D + 0.55 * trim - t) / 2 - 0.04; let lo = 0.02, hi = Math.PI / 2;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if ((2 * len * (1 - Math.cos(m))) / m + s * Math.sin(m) < goal) lo = m; else hi = m; }
  return { a: lo, h: (2 * len * Math.sin(lo)) / lo + s * Math.cos(lo) };
}
// 耳片往內靠多少：長孔的頂端落在提把側邊的缺口上；找不到缺口就靠著斜面兩側，只微微內傾
const slotIn = (S, up, ear) => { // 長孔從折線開始往上切的話，會自成一小片，用切口連著耳片
  const c = S.cells[ear], j = up[ear].join, k = S.cells.findIndex((q, i) => up[i]?.from === ear && up[i].join.kind === 'cut' && reach(q, j) > 0.3 * reach(c, j) && wide(q, ...j.u) < 0.2 * wide(c, ...j.u) && wide(q, ...j.u) < 0.4 * reach(q, j));
  return k < 0 ? null : k;
};
// 長孔從折線那一邊直接挖進來：耳片中間有一道缺口
const notchIn = (S, up, ear) => {
  const c = S.cells[ear], j = up[ear].join, [a, b] = span(c, ...j.u), R = reach(c, j), l = c.ring.filter((v) => { const x = c.x[v], y = c.y[v], t = x * j.u[0] + y * j.u[1], f = Math.abs((x - j.p[0]) * j.u[1] - (y - j.p[1]) * j.u[0]); return Math.abs(t - (a + b) / 2) < 0.1 * (b - a) && f > 0.3 * R && f < 0.92 * R; });
  return l.length > 1 ? l : null;
};
const slotted = (S, up, ear) => S.cells[ear].holes[0] || (slotIn(S, up, ear) !== null ? S.cells[slotIn(S, up, ear)].ring : notchIn(S, up, ear));
function earLean(S, up, ear, hand, h) {
  const slot = slotted(S, up, ear); if (!slot) return null; // 沒有長孔的是防塵翼，照樣折平
  const far = (c, j, l) => l.map((v) => Math.abs((c.x[v] - j.p[0]) * j.u[1] - (c.y[v] - j.p[1]) * j.u[0])), top = Math.max(...far(S.cells[ear], up[ear].join, slot));
  const c = S.cells[hand], j = up[hand].join, r = c.ring, along = (v) => (c.x[v] - j.p[0]) * j.u[0] + (c.y[v] - j.p[1]) * j.u[1], L = Math.hypot(j.q[0] - j.p[0], j.q[1] - j.p[1]), up1 = far(c, j, r); let best = null;
  r.forEach((v, k) => {
    const [a, b] = [r[(k + r.length - 1) % r.length], r[(k + 1) % r.length]], turn = (c.x[v] - c.x[a]) * (c.y[b] - c.y[v]) - (c.y[v] - c.y[a]) * (c.x[b] - c.x[v]), x = Math.min(along(v), L - along(v)), off = Math.abs(Math.hypot(x, up1[k] + h) - top);
    if (turn < 0 && up1[k] > 1 && x > 0.5 && x < 0.3 * L && off < Math.max(2.5, top * 0.12) && (!best || off < best[0])) best = [off, Math.atan2(x, up1[k] + h)];
  });
  return best ? best[1] : 8 * DEG;
}
// 牆往外斜或往內收的盒子（漢堡盒、金字塔）：相鄰兩面牆的側邊要接在一起，由側邊的斜度算出兩面牆各折幾度。回傳 Map(折線 → 角度)
function closing(S, P) {
  const { cells, joins } = S, l = joins.filter((j) => j.kind === 'fold' && (j.a === P || j.b === P)), got = new Map();
  const edge = (j, E, e) => { // 這面牆從角落 E 出發的側邊：方向與長度
    const c = cells[j.a === P ? j.b : j.a], r = c.ring, n = r.length, at = (k) => [c.x[r[(k + 2 * n) % n]], c.y[r[(k + 2 * n) % n]]], k = r.findIndex((v) => Math.hypot(c.x[v] - E[0], c.y[v] - E[1]) < 0.02); if (k < 0) return null;
    for (const s of [1, -1]) {
      let [x, y] = at(k + s); const a = [x - E[0], y - E[1]], q = Math.hypot(...a); if (Math.abs(a[0] * e[1] - a[1] * e[0]) < 0.12 * q) continue;
      for (let m = 2; m < n; m++) { const [u, v] = at(k + s * m), d = [u - E[0], v - E[1]]; if (Math.abs(a[0] * d[1] - a[1] * d[0]) > 0.02 * q * Math.hypot(...d) || Math.hypot(...d) < Math.hypot(x - E[0], y - E[1])) break; [x, y] = [u, v]; }
      const w = [x - E[0], y - E[1]], len = Math.hypot(...w); return Math.abs(w[0] * j.u[1] - w[1] * j.u[0]) > 0.6 * reach(c, j) ? { v: [w[0] / len, w[1] / len], len } : null;
    }
    return null;
  };
  for (const [i, a] of l.entries()) for (const b of l.slice(i + 1)) for (const [E, F] of [[a.p, a.q], [a.q, a.p]]) for (const [G, H] of [[b.p, b.q], [b.q, b.p]]) {
    if (Math.hypot(E[0] - G[0], E[1] - G[1]) > 0.5) continue;
    const e1 = [(F[0] - E[0]) / Math.hypot(F[0] - E[0], F[1] - E[1]), (F[1] - E[1]) / Math.hypot(F[0] - E[0], F[1] - E[1])], e2 = [(H[0] - G[0]) / Math.hypot(H[0] - G[0], H[1] - G[1]), (H[1] - G[1]) / Math.hypot(H[0] - G[0], H[1] - G[1])], g = e1[0] * e2[0] + e1[1] * e2[1]; if (Math.abs(g) > 0.9) continue;
    const s = edge(a, E, e1), t = edge(b, G, e2); if (!s || !t || Math.abs(s.len / t.len - 1) > 0.12) continue;
    const c1 = s.v[0] * e1[0] + s.v[1] * e1[1], c2 = t.v[0] * e2[0] + t.v[1] * e2[1], x = (c1 - c2 * g) / (1 - g * g), y = (c2 - c1 * g) / (1 - g * g), v = [x * e1[0] + y * e2[0], x * e1[1] + y * e2[1]], z = 1 - v[0] ** 2 - v[1] ** 2; if (z < 0.01) continue;
    for (const [j, e, o] of [[a, e1, e2], [b, e2, e1]]) { const k = e[0] * o[1] - e[1] * o[0] > 0 ? 1 : -1, out = [e[1] * k, -e[0] * k]; got.set(j, [...(got.get(j) || []), (Math.atan2(Math.sqrt(z), v[0] * out[0] + v[1] * out[1]) / DEG)]); }
  }
  const r = new Map(); for (const [j, v] of got) if (Math.max(...v) - Math.min(...v) < 8) r.set(j, Math.round((v.reduce((m, q) => m + q, 0) / v.length) * 10) / 10);
  return r;
}
// 資料夾：封面、書背、封底，下面（同一側）接著往內折的口袋。回傳口袋那幾片
function pocketsAt(S, up, base, axis) {
  const { cells } = S, set = chainOf(S, base, axis); if (set.size !== 3) return null;
  const w = [...set].map((i) => wide(cells[i], -axis[1], axis[0])).sort((a, b) => a - b); if (w[0] > 0.15 * w[2] || w[1] < 0.86 * w[2]) return null;
  const on = cells.map((_, i) => i).filter((i) => !set.has(i) && up[i]?.join.kind === 'fold' && set.has(up[i].from)); if (!on.length || on.length > 2) return null;
  const way = on.map((i) => { const { join: j, from } = up[i], s = side(cells[i], cells[from], j); return [-j.u[1] * s, j.u[0] * s]; });
  return on.every((i, k) => Math.abs(up[i].join.u[0] * axis[0] + up[i].join.u[1] * axis[1]) < 0.05 && reach(cells[i], up[i].join) < 0.5 * wide(cells[base], ...axis) && way[k][0] * way[0][0] + way[k][1] * way[0][1] > 0.9) ? on : null;
}
// 主面的方向：最長的那條折線；找找看沿著它或垂直於它有沒有圍成一圈
function facing(S, base, kind) {
  const u = S.joins.filter((j) => j.kind === 'fold' && (j.a === base || j.b === base)).sort((a, b) => b.len - a.len)[0]?.u || [0, 1];
  if (kind) return { axis: u, tube: tubeAs(S, base, [u, [-u[1], u[0]]], kind) };
  const tent = tentOf(S); if (tent?.set.has(base)) return { axis: u, tube: tent };
  return { axis: u, tube: [u, [-u[1], u[0]]].map((q) => standOf(S, base, q) || polyOf(S, base, q) || tubeOf(S, base, q)).filter(Boolean).sort((a, b) => b.vertical - a.vertical)[0] || null };
}
// 書型盒：底、書背、封面、內封排成一排，封面和內封一樣大（對折相貼），底的另外兩邊還有牆。內封再過去是窄邊與貼在書背裡面的內牆
function bookOf(S, base, loose) { // loose：使用者指定是書型盒，尺寸差一點、沒有牆也算
  const K = loose ? 0.25 : 0.1;
  const { cells, joins } = S, of = (i) => joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j.a === i ? j.b : j.a, j]);
  const next = (i, u, seen) => of(i).filter(([o, j]) => !seen.includes(o) && Math.abs(j.u[0] * u[1] - j.u[1] * u[0]) < 0.03 && j.len > 0.6 * wide(cells[base], ...u)).sort((a, b) => b[1].len - a[1].len)[0]?.[0];
  for (const [spine, j] of of(base)) {
    const W = reach(cells[base], j), near = (i, k) => Math.abs(reach(cells[i], j) / W - 1) < k;
    if (reach(cells[spine], j) > 0.7 * W || !loose && !of(base).some(([, q]) => Math.abs(q.u[0] * j.u[0] + q.u[1] * j.u[1]) < 0.05)) continue;
    const front = next(spine, j.u, [base]); if (front === undefined || !near(front, K)) continue;
    const cover = next(front, j.u, [spine]); if (cover === undefined || !near(cover, K)) continue;
    const ledge = next(cover, j.u, [front]), wall = ledge === undefined ? undefined : next(ledge, j.u, [cover]), flap = wall === undefined ? undefined : next(wall, j.u, [ledge]);
    return { spine, front, cover, ledge, wall, flap };
  }
  return null;
}
// 雙層對裱的卡夾（泡殼卡）：外層是「封面、書背、底、書背、下片」排成一排，每一片旁邊都接著一片一樣大的內層，內層彼此切開。
// 內層往後對折、貼在外層裡面，再像書一樣闔起來。只有一道書背的（封面、書背、底）也算
function walletOf(S) {
  if (S.wallet !== undefined) return S.wallet;
  const { cells, joins } = S, folds = joins.filter((j) => j.kind === 'fold');
  for (const j0 of folds) {
    const u = j0.u, off = (j) => -j.mid[0] * u[1] + j.mid[1] * u[0], row = folds.filter((j) => Math.abs(j.u[0] * u[1] - j.u[1] * u[0]) < 0.01 && Math.abs(off(j) - off(j0)) < 0.5);
    if (row.length !== 3 && row.length !== 5) continue;
    const pos = (c) => -c.in[0] * u[1] + c.in[1] * u[0] > off(j0), twin = (a, b) => { const p = span(cells[a], ...u), q = span(cells[b], ...u); return Math.abs(reach(cells[a], j0) / reach(cells[b], j0) - 1) < 0.04 && Math.abs(p[0] - q[0]) < 4 && Math.abs(p[1] - q[1]) < 4; };
    for (const s of [true, false]) {
      const two = row.map((j) => (pos(cells[j.a]) === s ? [j.a, j.b] : [j.b, j.a])).sort((p, q) => span(cells[p[0]], ...u)[0] - span(cells[q[0]], ...u)[0]), out = two.map((q) => q[0]), inn = two.map((q) => q[1]);
      if (new Set([...out, ...inn]).size !== row.length * 2 || !two.every(([a, b]) => twin(a, b)) || folds.some((j) => !row.includes(j) && (inn.includes(j.a) || inn.includes(j.b)))) continue;
      const next = (a, b) => folds.some((j) => ((j.a === a && j.b === b) || (j.a === b && j.b === a)) && Math.abs(j.u[0] * u[0] + j.u[1] * u[1]) < 0.03), w = out.map((i) => wide(cells[i], ...u)), W = Math.max(...w);
      if (!out.every((i, k) => !k || next(out[k - 1], i)) || !w.every((v, k) => (k % 2 ? v < 0.4 * W : v > 0.86 * W))) continue;
      // 封面是有插舌的那一端
      const tongue = (i) => folds.some((j) => (j.a === i || j.b === i) && !row.includes(j) && !(out.includes(j.a) && out.includes(j.b))), l = tongue(out.at(-1)) && !tongue(out[0]) ? out.slice().reverse() : out;
      return (S.wallet = { cover: l[0], spine: l[1], mid: l[2], low: l[4] ?? null, lowSpine: l[3] ?? null, pair: new Map(two), inside: inn });
    }
  }
  return (S.wallet = null);
}
// 卡夾闔起來之後裡面的高度：書背的寬
export const roomOf = (d) => { const S = panelsOf(d), w = walletOf(S); if (!w) return 0; const m = (i) => { const [a, b, c, e] = S.cells[i].b; return Math.min(c - a, e - b); }; return Math.min(...[w.spine, w.lowSpine].filter((i) => i !== null).map(m)); };
// 內層的每一片：[[編號, 片]]，泡殼孔在這幾片上
export const liningOf = (d) => { const S = canFold(d) && panelsOf(d), w = S && walletOf(S); return w ? w.inside.map((i) => [i, S.cells[i]]) : []; };
// 預設的主面：最大的那幾片裡，連著最多折線的。直立的盒子選接著上下蓋、旁邊不是膠邊的那一片，通常就是正面
// 盒身這一片的兩端各接一道牆，牆再往裡捲一片差不多高的內牆（中間可以隔著很窄的牆頂），兩側的防塵翼夾在裡面。
// 插舌比盒子的深度短、折線兩頭有卡口，不會剛好一樣高
function twice({ cells, joins }, i, t) {
  const of = (k) => joins.filter((j) => j.kind === 'fold' && (j.a === k || j.b === k)).map((j) => [j, j.a === k ? j.b : j.a]);
  return of(i).filter(([j, w]) => {
    if (t.set.has(w) || Math.abs(j.u[0] * t.u[1] - j.u[1] * t.u[0]) < 0.97) return false; let from = i, at = w; const h = reach(cells[w], j);
    for (let n = 0; n < 2; n++) { const go = of(at).find(([q, k]) => k !== from && Math.abs(q.u[0] * j.u[1] - q.u[1] * j.u[0]) < 0.03 && q.len > 0.6 * j.len); if (!go) return false; const r = reach(cells[go[1]], go[0]); if (r > 0.96 * h && r < 1.12 * h && go[0].len > 0.97 * wide(cells[go[1]], ...go[0].u)) return true; if (r > 0.3 * h) return false; from = at; at = go[1]; }
    return false;
  }).length === 2;
}
function pickBase(S, kind) {
  const wal = !kind || kind === 'wallet' ? walletOf(S) : null; if (wal) return wal.mid;
  const { cells, joins } = S, tied = new Set(joins.filter((j) => j.kind === 'fold').flatMap((j) => [j.a, j.b])), all = Math.max(...cells.map((c) => c.area)), some = Math.max(0, ...cells.map((c, i) => (tied.has(i) ? c.area : 0))), bare = some > 0.15 * all && some < all; // 旁邊另有一張沒有折線的（封面裡、空白的背面）：主面從有折線的那張挑
  const top = bare ? some : all;
  if (!kind || kind === 'gable') { const i = cells.findIndex((c, k) => c.area > 0.4 * top && lowOf(S, k)); if (i >= 0) return i; }
  const next = (i) => joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j, cells[j.a === i ? j.b : j.a]]);
  const best = (score, only) => cells.reduce((m, c, i) => { if (bare && !tied.has(i)) return m; if (only ? !only.has(i) || c.area <= only.top * 0.93 : c.area <= top * 0.93) return m; const v = score(i); return !m || v > m[0] * 1.04 ? [v, i] : m; }, null)[1];
  if (kind === 'book') { const l = cells.map((c, i) => i).filter((i) => cells[i].area > top * 0.4 && bookOf(S, i, true)).sort((a, b) => cells[b].area - cells[a].area); if (l.length) return l[0]; }
  let base = best((i) => next(i).reduce((n, [j]) => n + j.len, 0)), t = facing(S, base, kind).tube;
  if (!t && !kind && !bookOf(S, base)) { // 蓋子比盒身大：接著它的那一片如果圍成一圈、又有膠邊，盒身才是主面
    for (const [j, c] of next(base)) { const i = cells.indexOf(c), q = c.area > top * 0.25 && tubeOf(S, i, j.u.map((v, k) => (k ? j.u[0] : -j.u[1]))); if (q && q.set.size >= 5 && !q.set.has(base) && q.vertical) { base = i; t = q; break; } }
  }
  if (t?.stand) return t.low;
  if (!t && (!kind || kind === 'poly')) { // 六角盒：蓋子比盒身的每一面都大，主面要從盒身裡挑
    const l = cells.map((c, i) => i).filter((i) => cells[i].area > top * 0.12 && i !== base).sort((a, b) => cells[b].area - cells[a].area);
    for (const i of l) { const p = facing(S, i).tube; if (p?.poly >= 5) return [...p.set].filter((k) => cells[k].area > cells[i].area * 0.8).reduce((m, k) => { const n = next(k).filter(([, c]) => c.area > top * 0.5).length; return !m || n > m[0] ? [n, k] : m; }, null)[1]; }
  }
  // 展示盒：背板比底大，但四邊都接著牆的才是底
  if (!t && (!kind || kind === 'tray') && !bookOf(S, base)) {
    const round = (i) => { const s = new Set(); for (const [j] of next(i)) { const y = Math.abs(j.u[1]) > 0.7 ? 0 : 1, x = j.mid[y] - (cells[i].b[y] + cells[i].b[y + 2]) / 2; if (j.len > 0.85 * wide(cells[i], ...j.u)) s.add(y * 2 + (x > 0 ? 1 : 0)); } return s.size; };
    if (round(base) < 4) { const even = cells.map((c, i) => i).filter((i) => i !== base && cells[i].area > top * 0.8 && round(i) === 4); if (even.length === 1) return even[0]; }
    if (round(base) < 4) { const l = next(base).map(([j]) => (j.a === base ? j.b : j.a)).filter((i) => cells[i].area > top * 0.22 && round(i) === 4).sort((a, b) => cells[b].area - cells[a].area); if (l.length) return l[0]; }
  }
  // 飛機盒：蓋子和底一樣大時，兩側的牆是雙層往內捲的那一片才是底
  if (t && !t.vertical && !t.poly && !bookOf(S, base)) {
    const rolled = (i) => next(i).filter(([j, w]) => { if (t.set.has(cells.indexOf(w)) || Math.abs(j.u[0] * t.u[1] - j.u[1] * t.u[0]) < 0.97) return false; let from = i, at = cells.indexOf(w); const h = reach(w, j); for (let n = 0; n < 2; n++) { const go = next(at).map(([q, c]) => [q, cells.indexOf(c)]).find(([q, k]) => k !== from && Math.abs(q.u[0] * j.u[1] - q.u[1] * j.u[0]) < 0.03 && q.len > 0.6 * j.len); if (!go) return false; const r = reach(cells[go[1]], go[0]); if (r > 0.6 * h && r < 1.1 * h) return true; from = at; at = go[1]; } return false; }).length;
    if (rolled(base) < 2) { const l = [...t.set].filter((i) => i !== base && cells[i].area > 0.8 * cells[base].area && rolled(i) === 2); if (l.length === 1) return l[0]; }
  }
  if (!kind && t?.vertical && !t.poly) { const l = [...t.set].filter((i) => cells[i].area > 0.4 * top && twice(S, i, t)); if (l.length === 1) return l[0]; } // 兩端的牆是雙層的：這一片是盒底，盒子是平放的
  if (!t?.vertical || (!kind && bookOf(S, base))) return base;
  return best((i) => { let lid = 1, glue = false; for (const [j, c] of next(i)) { if (Math.abs(j.u[0] * t.u[1] - j.u[1] * t.u[0]) > 0.97) lid = Math.max(lid, reach(c, j)); else if (reach(c, j) < 0.45 * reach(cells[i], j)) glue = true; } return glue ? lid * 0.3 : lid; }, Object.assign(new Set(t.set), { top: Math.max(...[...t.set].map((i) => cells[i].area)) })); // 蓋子比盒身大也不能當正面
}
// 範例圖案的封面放在這一片 [x0, y0, x1, y1]
export function frontOf(d) {
  const S = panelsOf(d), { kind } = d, all = (S.fronts ||= {}), key = kind || 'auto';
  if (!all[key]) { let g = null; try { g = canFold(d) ? makePlan({ ...d, base: undefined }, 0.4, true) : null; } catch { /* 算不出來就照一般的 */ } all[key] = g?.is === 'gable' ? S.cells[g.front].b : g?.cup ? S.cells[g.base].b : frontAs(S, kind); }
  return all[key];
}
function frontAs(S, kind) {
  const wal = !kind || kind === 'wallet' ? walletOf(S) : null; if (wal) return S.cells[wal.cover].b;
  const ar = !kind || kind === 'arch' ? archOf(S) : null; if (ar) return S.cells[ar.pair[ar.part[pickBase(S, kind)].k]].b;
  const base = pickBase(S, kind), t = facing(S, base, kind).tube, B = S.cells[base], bk = !kind || kind === 'book' ? bookOf(S, base, !!kind) : null;
  if (bk) return S.cells[bk.front].b;
  // 飛機盒的底在桌上，封面放在盒蓋：和底同樣寬的另一片
  if (t?.poly && !t.vertical) { const j = S.joins.find((q) => q.kind === 'fold' && (q.a === base || q.b === base) && t.set.has(q.a) && t.set.has(q.b) && S.cells[q.a === base ? q.b : q.a].in[1] < B.b[1]); return S.cells[j ? (j.a === base ? j.b : j.a) : base].b; }
  const lid = t && !t.vertical ? [...t.set].find((i) => i !== base && Math.abs(S.cells[i].area / B.area - 1) < 0.2) : undefined;
  return S.cells[lid ?? base].b;
}
const cellAt = (S, [x, y]) => { let best = -1; S.cells.forEach((c, i) => { if (inRing(c.pts, x, y) && (best < 0 || c.area < S.cells[best].area)) best = i; }); return best; };

// 決定折的順序與角度。d.base：主面上的一點；d.bends：[折線中點 x, y, 角度]，使用者改過的才有
const plans = new WeakMap();
export function planOf(d, t = 0.4) {
  const key = JSON.stringify([d.kind || 0, d.base || 0, d.bends || 0, d.all || 0, d.turn || 0, t]), had = plans.get(d.rings) || new Map();
  if (!had.has(key)) { if (had.size > 11) had.clear(); had.set(key, makePlan(d, t)); plans.set(d.rings, had); }
  return had.get(key);
}
// look：只看認不認得，不算細節
// 資料夾、卡夾：左右兩面一樣大，中間直接對折或隔著很窄的書背，底下（或上面）翻起來的口袋。整片折平
function folderOf(S, base, up) {
  const { cells } = S, B = cells[base], kids = (i) => cells.map((_, k) => k).filter((k) => up[k]?.from === i && up[k].join.kind === 'fold');
  for (const k of kids(base)) {
    const j = up[k].join, W = reach(B, j), H = wide(B, ...j.u); if (j.len < 0.9 * H) continue;
    const spine = reach(cells[k], j) < Math.min(12, 0.05 * W) ? k : -1, mate = spine < 0 ? k : kids(k).find((q) => Math.abs(up[q].join.u[0] * j.u[1] - up[q].join.u[1] * j.u[0]) < 0.03 && up[q].join.len > 0.9 * H);
    if (mate === undefined || Math.abs(cells[mate].area / B.area - 1) > 0.08 || Math.abs(reach(cells[mate], up[mate].join) / W - 1) > 0.05) continue;
    const rest = [...kids(base), ...kids(mate)].filter((q) => q !== k && q !== mate), top = new Set(rest.filter((q) => Math.abs(up[q].join.u[0] * j.u[0] + up[q].join.u[1] * j.u[1]) < 0.05 && up[q].join.len > 0.5 * W));
    const mid = (q) => (cells[q].in[0] - up[q].join.mid[0]) * j.u[0] + (cells[q].in[1] - up[q].join.mid[1]) * j.u[1], l = [...top];
    // 口袋接在左右兩側的外緣，是三角形的，底下有小膠邊：往內對折貼著
    const wing = rest.filter((q) => cells[q].area > 0.02 * B.area); if (!l.length && wing.length && wing.every((q) => { const o = up[q].join, h = reach(cells[q], o); return Math.abs(o.u[0] * j.u[1] - o.u[1] * j.u[0]) < 0.03 && o.len > 0.4 * H && h > 0.25 * W && h < 0.95 * W && cells[q].area < 0.66 * h * wide(cells[q], ...o.u); })) {
      const m = new Map(spine < 0 ? [[mate, 180]] : [[spine, 90], [mate, 90]]); for (const q of wing) { m.set(q, 180); for (const k of kids(q)) m.set(k, 180); } m.top = () => false; return m;
    }
    // 有厚度的資料夾：口袋和側耳都隔著一條窄邊（和書背一樣寬），窄邊立起來，口袋再折回來
    const slim = spine < 0 ? [] : rest.filter((q) => up[q].join.len > 0.5 * W && reach(cells[q], up[q].join) < Math.min(12, 0.05 * W)).map((q) => [q, kids(q).find((k) => Math.abs(up[k].join.u[0] * up[q].join.u[1] - up[k].join.u[1] * up[q].join.u[0]) < 0.03 && up[k].join.len > 0.9 * up[q].join.len)]).filter(([, k]) => k !== undefined);
    if (slim.length >= 2 && slim.every(([q, k]) => up[q].from === up[slim[0][0]].from && reach(cells[k], up[k].join) < 0.5 * W) && slim.some(([q]) => top.has(q)) && slim.some(([q]) => !top.has(q)) && rest.every((q) => cells[q].area < 0.01 * B.area || slim.some(([i]) => i === q))) {
      const m = new Map([[spine, 90], [mate, 90]]); m.top = (q) => top.has(q) || slim.some(([i, k]) => k === q && top.has(i)); m.slim = slim; return m;
    }
    // 口袋都在同一邊、不超過半面高；兩側只有小耳朵
    if (!l.length || l.some((q) => mid(q) * mid(l[0]) < 0 || reach(cells[q], up[q].join) < 0.1 * H || reach(cells[q], up[q].join) > 0.5 * H)) continue;
    if (rest.some((q) => !top.has(q) && (cells[q].area > 0.12 * B.area || (Math.abs(up[q].join.u[0] * j.u[1] - up[q].join.u[1] * j.u[0]) < 0.05 && up[q].join.len > 0.6 * H)))) continue;
    const m = new Map(spine < 0 ? [[mate, 180]] : [[spine, 90], [mate, 90]]); m.top = (q) => top.has(q); return m;
  }
  return null;
}
// 只有一條折線的東西（已經糊好的信封與封口、對折卡）：對折到底。只靠一小段窄頸連著的（貨架插卡）折成直角
function twoUp({ cells, joins }) {
  const of = cells.map(() => -1), sum = [], num = []; let total = 0;
  cells.forEach((c, k) => { total += c.area; if (of[k] >= 0) return; const st = [k], n = sum.length; of[k] = n; sum[n] = 0; num[n] = 0; while (st.length) { const i = st.pop(); sum[n] += cells[i].area; num[n]++; for (const j of joins) if (j.kind !== 'cut' && (j.a === i || j.b === i)) { const o = j.a === i ? j.b : j.a; if (of[o] < 0) { of[o] = n; st.push(o); } } } });
  const big = sum.map((v, i) => i).filter((i) => sum[i] > 0.15 * total && num[i] > 4); if (big.length < 2 || big.some((i) => Math.abs(sum[i] / sum[big[0]] - 1) > 0.06)) return null;
  return of.map((n) => big.indexOf(n));
}
// 鎖舌：從面板邊緣切出來的小舌頭，根部的折線在面板裡面，前半截越過盒緣後往內彎，插進對面那條折線上的細縫。
// 只看「兩側切開、另一頭剛好到盒緣」；四面都在面板裡的是手把孔的翻片，不算
function locksOf({ cells, joins }, up) {
  const out = [];
  cells.forEach((c, i) => {
    const j = up[i]?.join, P = up[i]?.from; if (j?.kind !== 'fold' || j.len < 10 || cells[P].area < 3 * c.area) return;
    const deep = reach(c, j), cut = joins.reduce((n, k) => { const o = k.a === i ? k.b : k.b === i ? k.a : -1; return n + (k.kind === 'cut' && o >= 0 && (o === P || (2 * cells[o].area) / perim(cells[o]) < 0.6) ? k.len : 0); }, 0); // 切線畫了兩條時中間會夾一條細縫
    if (deep < 4 || deep > 1.2 * j.len || j.len > 0.7 * wide(cells[P], ...j.u) || cut < 1.6 * deep || cut > 2.3 * deep || Math.abs(wide(c, ...j.u) - j.len) > 0.1 * j.len + 1) return;
    let from = i, tip = -1; // 盒緣有兩條靠得很近的折線時，中間會夾一條細縫
    for (let n = 0; n < 2; n++) {
      const t = cells.findIndex((_, k) => up[k]?.from === from && up[k].join.kind === 'fold' && up[k].join.len > 0.8 * j.len && Math.abs(up[k].join.u[0] * j.u[1] - up[k].join.u[1] * j.u[0]) < 0.03); if (t < 0) break;
      tip = t; if (reach(cells[t], up[t].join) > 3) break; from = t;
    }
    out.push({ root: i, tip: tip >= 0 && reach(cells[tip], up[tip].join) > 3 ? tip : -1, thin: from === i ? -1 : from });
  });
  return out;
}
// 固定瓶罐的內襯：盒口往下反摺一條貼著盒壁，接著一片和盒深一樣大的平台（中間常挖孔），平台的另外三邊往上貼壁，頂到盒蓋
function nestsOf({ cells }, up, tube) {
  const out = [], par = (a, b) => Math.abs(a.u[0] * b.u[1] - a.u[1] * b.u[0]) < 0.03, kid = (i) => cells.map((_, k) => k).filter((k) => up[k]?.from === i && up[k].join.kind === 'fold');
  for (const P of tube.set) for (const A of kid(P)) {
    const j = up[A].join; if (tube.set.has(A) || Math.abs(j.u[0] * tube.u[0] + j.u[1] * tube.u[1]) > 0.05 || j.len < 0.8 * wide(cells[P], ...j.u)) continue;
    const l = kid(A), B = l[0], r = reach(cells[A], j); if (l.length !== 1 || r < 5 || !par(up[B].join, j) || up[B].join.len < 0.8 * j.len) continue;
    const deep = reach(cells[B], j), side = [...tube.set].filter((k) => k !== P).map((k) => wide(cells[k], ...j.u)), rim = kid(B).filter((k) => up[k].join.len > 0.6 * Math.min(deep, j.len));
    if (r > 0.7 * deep || !side.some((v) => Math.abs(v / deep - 1) < 0.08) || rim.length !== 3 || kid(B).length !== 3 || !rim.every((k) => Math.abs(reach(cells[k], up[k].join) / r - 1) < 0.2 && !kid(k).length)) continue;
    out.push({ strip: A, shelf: B, rim });
  }
  return out;
}
function onceOf({ cells, joins }) {
  const l = joins.filter((j) => j.kind === 'fold'); if (l.length !== 1 || joins.length !== 1 || cells.length !== 2) return null;
  const [j] = l; return j.len < 0.75 * Math.min(...[j.a, j.b].map((i) => wide(cells[i], ...j.u))) ? 90 : 180;
}
// 信封：一片主面，同一個方向的兩側（或一側）加起來剛好再蓋住主面一次，上下只有窄窄的封口。裡面畫的膠水範圍不是折線。
// 回傳要折的片，其他的跟著旁邊走
function mailOf(S, base, up) {
  const { cells } = S, B = cells[base]; if (Math.min(B.b[2] - B.b[0], B.b[3] - B.b[1]) < 50) return null;
  const par = (a, b) => Math.abs(a.u[0] * b.u[1] - a.u[1] * b.u[0]) < 0.03, kids = cells.map((_, i) => i).filter((i) => up[i]?.from === base && up[i].join.kind === 'fold' && up[i].join.len > 0.8 * wide(B, ...up[i].join.u));
  // 一片往外數：畫了膠水範圍的面會被切成大小兩塊，整條量
  const tree = (i) => cells.map((_, k) => k).filter((k) => { let q = k; while (up[q] && q !== i) q = up[q].from; return q === i; });
  const far = (i) => { const j = up[i].join, n = [-j.u[1], j.u[0]], at = ([x, y]) => (x - j.mid[0]) * n[0] + (y - j.mid[1]) * n[1], lo = j.mid[0] * j.u[0] + j.mid[1] * j.u[1], l = tree(i).filter((k) => { const [a, b] = span(cells[k], ...j.u); return a > lo - j.len / 2 - 3 && b < lo + j.len / 2 + 3; }).flatMap((k) => cells[k].pts.map((p) => Math.abs(at(p)))); return Math.max(reach(cells[i], j), ...l); };
  for (const k of kids) {
    const j = up[k].join, two = kids.filter((i) => par(up[i].join, j)), ends = kids.filter((i) => !par(up[i].join, j)), W = reach(B, j), H = wide(B, ...j.u), r = two.map(far), sum = r.reduce((n, v) => n + v, 0);
    if (sum < 0.94 * W || sum > 1.3 * W || Math.max(...r) > 1.12 * W || (two.length === 2 && Math.min(...r) > 0.2 * W && Math.abs(r[0] - r[1]) > 0.45 * W)) continue;
    if (!ends.length || ends.some((i) => reach(cells[i], up[i].join) > 0.3 * H || reach(cells[i], up[i].join) > 0.42 * Math.max(...r))) continue;
    // 兩側的面上不能再有整條折線（那就是盒子的牆）
    const deep = (i) => tree(i).filter((q) => q !== i && up[q].join.kind === 'fold' && par(up[q].join, j) && up[q].join.len > 0.7 * H && reach(cells[q], up[q].join) > 0.14 * W); if (two.some((i) => deep(i).length)) continue;
    return new Set([...two, ...ends]);
  }
  return null;
}
function makePlan(d, t, look) {
  const S = panelsOf(d), { cells, joins } = S, { kind } = d;
  let base = d.base ? cellAt(S, d.base) : -1; if (base < 0) base = pickBase(S, kind);
  const arch = kind === 'arch' || (!kind && !d.bends?.length) ? archOf(S) : null; // 改過折線角度的照使用者的
  if (arch && !arch.pair.includes(base)) base = arch.pair[arch.part[base].k];
  const up = cells.map(() => null), order = [], done = new Set(), links = cells.map(() => []);
  joins.forEach((j) => { links[j.a].push(j); links[j.b].push(j); });
  // 從主面往外長，每次接最長的那條折線；只有切口相連的片最後才接上去，跟著旁邊走
  const w = (j, to) => (j.kind === 'cut' ? 1e-4 : 1) * j.len * (j.kind === 'fold' && to !== undefined ? 0.85 + 0.15 * Math.min(1, j.len / wide(cells[to], ...j.u)) : 1), roots = [];
  const apart = twoUp(S); // 一張紙上拼了好幾個一樣的，中間只隔著刀線：各折各的
  for (let root = base; root >= 0;) {
    roots.push(root); order.push(root); done.add(root);
    for (;;) {
      let best = null, from = -1, top = 0;
      for (const i of done) for (const j of links[i]) { const o = j.a === i ? j.b : j.a, v = done.has(o) || (apart && j.kind === 'cut' && apart[o] !== apart[i] && apart[o] >= 0 && apart[i] >= 0) ? 0 : w(j, o); if (v > top) { top = v; best = j; from = i; } } // 差不多長時，接在整條邊都貼著的那一面
      if (!best) break;
      const to = best.a === from ? best.b : best.a;
      up[to] = { join: best, from, root }; order.push(to); done.add(to);
    }
    root = -1; cells.forEach((c, i) => { if (!done.has(i) && (root < 0 || c.area > cells[root].area)) root = i; });
  }
  // 角落的角片接在兩面牆之間，中間一條斜折線：兩半各跟著自己那面牆，不要整塊都掛在同一面牆上
  const swap = []; for (const i of order) {
    const a = up[i]?.from, p = up[a]?.from, j = up[i]?.join, o = up[p]?.from; if (o === undefined || !roots.includes(o) || [j, up[a].join, up[p].join].some((q) => q.kind !== 'fold')) continue;
    const k = Math.abs(j.u[0] * up[a].join.u[0] + j.u[1] * up[a].join.u[1]); if (k < 0.2 || k > 0.98 || Math.abs(up[a].join.u[0] * up[p].join.u[0] + up[a].join.u[1] * up[p].join.u[1]) > 0.1) continue;
    const q = joins.find((v) => v.kind === 'fold' && v.len > 5 && (v.a === i || v.b === i) && v !== j && up[v.a === i ? v.b : v.a]?.from === o && (v.a === i ? v.b : v.a) !== p); if (q) swap.push([i, q]);
  }
  for (const [i, q] of swap) up[i] = { join: q, from: q.a === i ? q.b : q.a, root: up[i].root };
  if (swap.length) { const l = order.splice(0), seen = new Set(); while (l.length) { const k = l.findIndex((i) => !up[i] || seen.has(up[i].from)), [i] = l.splice(Math.max(0, k), 1); seen.add(i); order.push(i); } }
  const depth = cells.map(() => 0), sub = cells.map((c) => c.area), big = cells.map((c) => c.area);
  for (const i of order) if (up[i]) depth[i] = depth[up[i].from] + 1;
  for (const i of [...order].reverse()) if (up[i]) { const f = up[i].from; sub[f] += sub[i]; big[f] = Math.max(big[f], big[i]); }
  const face = facing(S, base, kind), { axis } = face, wides = cells.map((c) => wide(c, -axis[1], axis[0]));
  // 彈簧折：一整排等寬的頁，沒有膠邊也沒有翼片，一正一反輪流折
  // 同一個檔案常把正面、背面各畫一張，每一張都要是這樣
  const kin = (i) => up[i]?.root ?? i, mass = (r) => order.reduce((n, i) => n + (kin(i) === r ? cells[i].area : 0), 0), sheets = (r) => { const l = order.filter((i) => kin(i) === r), w = l.map((i) => wides[i]), q = joins.filter((j) => kin(j.a) === r && kin(j.b) === r); return r !== base && l.length === 1 ? true : l.length >= 4 && q.every((j) => j.kind === 'fold' && Math.abs(j.u[0] * axis[1] - j.u[1] * axis[0]) < 0.03) && Math.min(...w) > Math.max(...w) * (l.length > 4 ? 0.6 : 0.95) && new Set(q.map((j) => Math.round(j.mid[0] * -axis[1] + j.mid[1] * axis[0]))).size === l.length - 1; };
  const folds = joins.filter((j) => j.kind === 'fold'), zig = kind ? kind === 'zig' && folds.length >= 2 && folds.every((j) => Math.abs(j.u[0] * axis[1] - j.u[1] * axis[0]) < 0.03) : sheets(base) && roots.every((r) => r === base || sheets(r) || mass(r) < 0.6 * mass(base)); // 旁邊縮小的範例圖不管
  const wal = !kind || kind === 'wallet' ? walletOf(S) : null, wallet = wal?.mid === base ? wal : null; // 主面換成別片時照樣對裱，只是不能翻開
  let book = zig || wal || (kind && kind !== 'book') ? null : bookOf(S, base, !!kind);
  if (book && !(up[book.spine]?.from === base && up[book.front]?.from === book.spine && up[book.cover]?.from === book.front)) book = null;
  const hang = kind === 'fold' ? new Map() : hangOf(S, up), tab = [...hang].find(([i, a]) => !a && face.tube?.set.has(up[i].from))?.[0];
  const flatTop = !zig && !book && !wal && (!kind || kind === 'gable') ? lowOf(S, base) : null; // 平面提盒
  let tube = zig || book || wal || flatTop ? null : face.tube;
  if (!kind && tube?.vertical && !tube.poly && twice(S, base, tube)) tube = { ...tube, vertical: false };
  const gable = tube && !tube.poly && (!kind || kind === 'gable') ? gableOf(S, up, tube, !!kind) || capOf(S, up, tube) : null;
  if (gable?.links) { for (const { i, f, j } of gable.links) up[i] = { join: j, from: f, root: base }; const k = (gable.D - gable.f + 1.3 * t) / 2; gable.D = 2 * k; gable.lean = Math.asin(k / gable.R) / DEG; }
  if (gable) tube = { ...tube, vertical: true, side: true };
  // 吊卡在下面：整個倒過來掛。內襯有挖孔的那一端是瓶罐的開口，要朝上
  const nests = tube?.vertical && !gable && !tube.poly ? nestsOf(S, up, tube) : [], low = (n) => { const b = cells[n.shelf].b, q = cells[up[n.strip].from].b; return b[1] + b[3] > q[1] + q[3]; }, cup = nests.filter((n) => { const { holes, b, x, y } = cells[n.shelf]; return holes.some((h) => { const q = bboxOf(h.map((v) => [x[v], y[v]])); return (q[2] - q[0]) * (q[3] - q[1]) > 0.15 * (b[2] - b[0]) * (b[3] - b[1]); }); });
  const over = !gable && tube?.vertical && !tube.side && (tab !== undefined ? up[tab].join.mid[1] > cells[up[tab].from].b[1] + 5 : cup.length > 0 && cup.every(low)); if (over) tube = { ...tube, side: true };
  if (!d.base && cup.length && !cup.some((n) => up[n.strip].from === base)) return makePlan({ ...d, base: cells[up[cup[0].strip].from].in }, t, look); // 蓋子開在背面，正面看得到內襯
  const lead = over ? 180 : !gable ? (tube?.side ? 90 : 0) : Math.abs(gable.to[1]) > 0.7 ? (gable.to[1] > 0 ? 0 : 180) : gable.to[0] > 0 ? 90 : 270; // 刀模是橫著或倒著畫的直立盒：轉正再立起來
  const vertical = !!tube?.vertical, rank = (j) => joins.filter((q) => q.mid && kin(q.a) === kin(j.a) && (q.mid[0] - j.mid[0]) * -axis[1] + (q.mid[1] - j.mid[1]) * axis[0] < -1).length;
  // 每一片都直接接在主面上，而且對面兩片加起來蓋得住主面：信封、對折卡、三折頁，整片折平
  const B = cells[base], leaves = cells.map((_, i) => i).filter((i) => up[i]?.root === base && up[i].join.kind === 'fold');
  const cover = (x, y) => leaves.filter((i) => Math.abs(up[i].join.u[0] * y - up[i].join.u[1] * x) > 0.97).reduce((n, i) => n + reach(cells[i], up[i].join), 0) / wide(B, x, y);
  const area = cells.map((c) => c.area), grid = roots.length === 1 && joins.filter((j) => j.kind === 'fold').length >= cells.length && Math.min(...area) > Math.max(...area) * 0.7; // 十字折：田字形的幾格
  const meet = tube || wal || book || zig || !['tray', undefined].includes(kind) ? new Map() : closing(S, base), tilt = [...meet.values()], bowl = tilt.length >= 3 && (tilt.every((a) => a < 87.5) || (tilt.every((a) => a > 92.5 && a < 140) && [...meet.keys()].every((j) => { const c = cells[j.a === base ? j.b : j.a]; return c.area < 0.6 * j.len * reach(c, j); }))); // 往內收的要是三角形，信封的翼片不算
  const folder = !kind || kind === 'fold' ? folderOf(S, base, up) : null;
  if (folder) for (const r of roots) { const q = r === base ? null : folderOf(S, r, up); if (q) { const a = folder.top; for (const [k, v] of q) folder.set(k, v); if (q.slim) folder.slim = [...(folder.slim || []), ...q.slim]; folder.top = (i) => a(i) || q.top(i); } } // 同一張上的正反兩面各折各的
  const once = onceOf(S), mail = !kind || kind === 'fold' ? mailOf(S, base, up) : null;
  // 封口接在對面那一片上：換那一片當主面看看
  if (!d.base && !mail && !kind && !face.tube && !book && !wal) for (const k of order) if (up[k]?.from === base && up[k].join.kind === 'fold' && cells[k].area > 0.7 * cells[base].area && cells[k].area < 1.4 * cells[base].area) { const q = makePlan({ ...d, base: cells[k].in }, t, look); if (q.mail) return q; }
  const flat = !wal && !flatTop && !!(zig || kind === 'fold' || folder || !kind && !bowl && (grid || once === 180 || mail || leaves.length > 0 && leaves.every((i) => up[i].from === base) && Math.max(cover(axis[0], axis[1]), cover(-axis[1], axis[0])) > 0.62));
  const pockets = !zig && !flat && !wal && !book && !tube && (!kind || kind === 'wrap') ? pocketsAt(S, up, base, axis) : null, wrap = !zig && !flat && !wal && !book && (!!pockets || wrapOf(S, base, axis)), is = zig ? 'zig' : flat ? 'fold' : wal ? 'wallet' : book ? 'book' : gable || flatTop ? 'gable' : tube?.poly ? 'poly' : tube ? (vertical ? 'upright' : 'mailer') : wrap && kind !== 'tray' ? 'wrap' : 'tray';
  if (arch) return archAs();
  if (look) return { is, base, mail, front: flatTop ? [...flatTop.on.keys()][0] : base, cup: cup.length > 0 };
  function archAs() {
    if (look) return { is: 'arch', base };
    const plan = { is: 'arch', arch, kind, S, base, lead: 0, roots, order, up, hinge: cells.map(() => null), flat: false, webs: [], gussets: [], sign: d.all ? -1 : 1, gone: new Set(), t, d, sure: true };
    shape(plan); archPlan(plan); return plan;
  }
  const gussets = gable ? gussetOf() : [];
  // 牛奶盒這種連著的屋頂：側面的三角形和兩片斜面之間還有斜折線。角片改接在斜面上，三者的角度一起算（見 angles）
  function gussetOf() {
    const out = [], fold = (i) => joins.filter((j) => j.kind === 'fold' && (j.a === i || j.b === i)).map((j) => [j.a === i ? j.b : j.a, j]);
    for (const T of gable.ears) for (const [g, dg] of fold(T)) for (const roof of gable.on.keys()) {
      if (out.some((q) => q.g === g)) continue;
      const lone = up[g]?.from === T && fold(g).every(([o]) => o === T || !gable.on.has(o)) && Math.abs(dg.u[0] * tube.u[1] - dg.u[1] * tube.u[0]) > 0.1 && Math.abs(dg.u[0] * tube.u[0] + dg.u[1] * tube.u[1]) > 0.1;
      if (lone) { out.push({ T, g, roof, free: true, D: gable.D, r: reach(cells[roof], up[roof].join) }); continue; } // 在膠邊那一側，和斜面沒有連著
      const j = fold(g).find(([o, q]) => o === roof && Math.abs(q.u[0] * tube.u[1] - q.u[1] * tube.u[0]) < 0.03)?.[1]; if (!j || g === up[T].from || Math.abs(dg.u[0] * tube.u[1] - dg.u[1] * tube.u[0]) < 0.1) continue;
      up[g] = { join: j, from: roof, root: up[T].root }; out.push({ T, g, roof, D: gable.D, r: reach(cells[roof], up[roof].join) });
    }
    if (out.length) { const l = order.splice(0), seen = new Set(); while (l.length) { const k = l.findIndex((i) => !up[i] || seen.has(up[i].from)); const [i] = l.splice(k < 0 ? 0 : k, 1); seen.add(i); order.push(i); } }
    return out;
  }
  // 內牆：隔著一條窄邊（或直接對折）貼在外牆裡面的那一片
  const main = (k) => k === base || roots.includes(k); // 一張刀模有好幾件時，每一件都有自己的底
  const inner = (i) => { const a = up[i], b = a && up[a.from], c = b && up[b.from]; return !!a && a.join.kind === 'fold' && !(vertical && tube.set.has(i)) && (hinge[i]?.def === 180 || (!!c && b.join.kind === 'fold' && b.from !== base && reach(cells[a.from], a.join) < 0.45 * Math.min(reach(cells[i], a.join), reach(cells[b.from], a.join)))); };
  const thin = (c) => (2 * c.area) / perim(c) < 0.3;
  const auto = (i) => {
    const { join: j, from } = up[i], c = cells[i], p = cells[from];
    if (j.kind !== 'fold') return 0;
    if (Math.min((2 * c.area) / perim(c), (2 * p.area) / perim(p)) < 0.3 && c.area < p.area) return 0; // 兩條幾乎重疊的折線夾出來的細縫
    if (slope.has(i)) return slope.get(i);
    if (zig) return rank(j) % 2 ? -180 : 180;
    if (wal) return wal.pair.get(i) === from || wal.pair.get(from) === i ? 180 : 90;
    if (book) { if (i === book.cover && from === book.front) return 180; if (i === book.ledge && from === book.cover) return -180; if (i === book.wall && from === book.ledge) return 90; if (i === book.flap && from === book.wall) return -90; if (i === book.front) return 90; if (from === book.front && Math.abs(j.u[0] * up[from].join.u[0] + j.u[1] * up[from].join.u[1]) < 0.05) return 180; }
    if (folder?.has(i)) return folder.get(i);
    if (mail && !mail.has(i)) return 0;
    if (flat) return 180;
    if (tube?.stand && tube.set.has(i)) return Math.round((tube.stand.get(i) ?? 0) * 10) / 10;
    if (tube?.stand && tube.set.has(from)) return 0; // 舌頭插進另一片底
    if (tube?.poly && tube.set.has(i)) return Math.round(3600 / tube.poly) / 10;
    const skew = Math.abs(j.u[0] * axis[1] - j.u[1] * axis[0]);
    if (!tube?.poly && from !== base && skew > 0.06 && skew < 0.998) return 0; // 斜的折線多半是糊底、角片，成形後是平的
    // 雙層的牆：和外牆差不多高的內牆，對折貼回去。中間夾著很窄的雙折線時，跳過去看真正的外牆
    const skip = (k, q) => { while (up[k] && !main(k) && thin(cells[k]) && up[k].join.kind === 'fold' && Math.abs(up[k].join.u[0] * q.u[1] - up[k].join.u[1] * q.u[0]) < 0.03) k = up[k].from; return k; };
    const outer = skip(from, j), wallJ = up[outer]?.join, root = wallJ && skip(up[outer].from, wallJ), hi = reach(c, j), lo = reach(cells[outer], j), r = hi / lo;
    if (!(vertical && tube.set.has(i)) && main(root) && wallJ.kind === 'fold' && Math.abs(wallJ.u[0] * j.u[1] - wallJ.u[1] * j.u[0]) < 0.03 && r > 0.72 && (r < 1.08 || hi - lo < 0.8) && sub[i] < cells[root].area * 0.8 && lo < 0.5 * wide(cells[root], -j.u[1], j.u[0])) return 180;
    if (vertical && tube.set.has(from) && !tube.set.has(i) && skew > 0.99 && reach(c, j) > 0.9 * reach(p, j) && reach(c, j) > 3 * Math.min(...[...tube.set].map((k) => wide(cells[k], -tube.u[1], tube.u[0])).filter((v, n, l) => v > 3 && l.some((w, m) => m !== n && Math.abs(w / v - 1) < 0.12)))) return 180; // 吊卡：比盒子的厚度長得多，和背板一樣高，是對折貼到背板上的
    if (inner(from)) return -90; // 內牆的翼片往盒子裡面折，不會穿過外牆
    return 90;
  };
  const set = d.bends || [], own = (j) => { let b = null, m = 1; for (const q of set) { const l = Math.hypot(q[0] - j.mid[0], q[1] - j.mid[1]); if (l < m) { m = l; b = q; } } return b; };
  const sign = d.all ? -1 : 1, hinge = cells.map(() => null);
  const slope = new Map(); // 提把盒：斜面往內靠、提把轉回直立、耳片套上去
  if (gable?.cap !== undefined) { // 頂片是平的，扣片順著另一片斜面往下
    const a = Math.round(gable.lean * 100) / 100; for (const i of [...gable.on.keys(), ...gable.ears, ...gable.strip]) slope.set(i, a); slope.set(gable.cap, 90 - a); if (gable.flap !== undefined) slope.set(gable.flap, 90 - a);
  } else if (gable) for (const [r, h] of gable.on) {
    const { a, h: high } = pitch(rise(up[r].join, up[h].join), gable.D, 0.8 * t, t), deg = Math.round((a / DEG) * 100) / 100; slope.set(r, deg); slope.set(h, -deg);
    for (const e of gable.ears) if (!slope.has(e)) { const l = earLean(S, up, e, h, high); if (l !== null) slope.set(e, Math.round((l / DEG) * 10) / 10); else if (Math.abs(reach(cells[e], up[e].join) / high - 1) < 0.12) slope.set(e, 0); } // 和屋頂一樣高的山牆直接立著
  }
  for (const [i, a] of hang) slope.set(i, a);
  for (const l of folder?.slim || []) for (const i of l) slope.set(i, 90);
  if (flatTop) {
    const [[r, h], [r2, h2]] = [...flatTop.on], { a, h: high } = pitch(rise(up[r].join, up[h].join), flatTop.D, 0.8 * t, t), deg = Math.round((a / DEG) * 100) / 100;
    for (const q of [r, r2]) slope.set(q, deg); for (const q of [h, h2]) slope.set(q, -deg);
    // 另外兩邊的牆：中間切出來的耳片留著立起來，其他的往裡面翻，貼在牆的內側
    for (const i of order) {
      if (!up[i] || up[i].join.kind !== 'fold' || Math.abs(up[i].join.u[0] * flatTop.axis[0] + up[i].join.u[1] * flatTop.axis[1]) > 0.05 || !slotted(S, up, i)) continue;
      const strip = up[i].from, wall = up[strip]?.from === base ? strip : up[strip]?.from; if (up[wall]?.from !== base || flatTop.walls.includes(wall)) continue;
      if (wide(cells[i], ...up[i].join.u) > 0.75 * wide(cells[wall], ...up[i].join.u)) continue;
      const l = earLean(S, up, i, h, high); if (l === null) continue; slope.set(i, Math.round((l / DEG) * 10) / 10); flatTop.ears = [...(flatTop.ears || []), i];
      if (strip !== wall) for (const k of order) if (up[k]?.from === wall && joins.some((j) => j.kind === 'fold' && j.len > 5 && ((j.a === k && j.b === i) || (j.b === k && j.a === i)))) slope.set(k, 0);
      for (const k of order) if (up[k] && !flatTop.ears.includes(k) && up[k].from !== wall && up[up[k].from]?.from === wall && up[k].join.kind === 'fold' && reach(cells[k], up[k].join) > 0.6 * flatTop.H) slope.set(k, 90);
    }
  }
  for (const { T, g, roof } of gussets) { const a = slope.get(roof); slope.set(T, a); slope.set(g, 180); for (const i of order) if (up[i]?.from === g) slope.set(i, a); }
  // 牆的斜度由側邊決定；蓋子（另一片大的）自己的牆也一樣
  if (!flat && !tube && !book && !wal && !kind || kind === 'tray') for (const P of order) if (P === base || cells[P].area > 0.45 * cells[base].area) for (const [j, a] of P === base ? meet : closing(S, P)) { const i = up[j.a]?.join === j ? j.a : up[j.b]?.join === j ? j.b : -1; if (i >= 0 && Math.abs(a - 90) > 2.5 && !slope.has(i)) slope.set(i, a); }
  // 兩片大的中間隔著兩片窄的（紙袋側面的中線、漢堡盒的上下牆）：中間那條線只補足到半圈
  if (!flat && !book && !wal && !zig) for (const i of order) {
    const f = up[i]?.from, o = up[f]?.from, j = up[i]?.join; if (o === undefined || j.kind !== 'fold' || up[f].join.kind !== 'fold' || slope.has(i) || cells[o].area < 0.45 * cells[base].area) continue;
    const par = (q) => Math.abs(q.u[0] * j.u[1] - q.u[1] * j.u[0]) < 0.03, big = order.find((k) => up[k]?.from === i && up[k].join.kind === 'fold' && par(up[k].join) && reach(cells[k], up[k].join) > 1.6 * reach(cells[i], j) && cells[k].area > 0.6 * cells[o].area), q = reach(cells[i], j) / reach(cells[f], j);
    if (par(up[f].join) && reach(cells[f], j) < 0.62 * reach(cells[o], j) && q > 0.75 && q < 1.34 && (big !== undefined || (tube && bagRow(S, tube.set, tube.u)))) slope.set(i, Math.round((180 - (slope.get(f) ?? 90) - (slope.get(big) ?? 90)) * 10) / 10);
  }
  // 紙袋：袋口那一端往裡面折平，提把的補強片跟著貼在裡面，不是上蓋
  if (tube && vertical && !gable && bagRow(S, tube.set, tube.u)) {
    let moved = false;
    for (const i of order) {
      if (tube.set.has(i) || !up[i] || tube.set.has(up[i].from)) continue;
      const j = joins.filter((q) => q.kind === 'fold' && (q.a === i || q.b === i) && tube.set.has(q.a === i ? q.b : q.a) && Math.abs(q.u[0] * tube.u[0] + q.u[1] * tube.u[1]) < 0.05 && q.len > 0.8 * wide(cells[i], ...q.u)).sort((a, b) => b.len - a.len)[0]; if (!j) continue;
      const f = j.a === i ? j.b : j.a, s = side(cells[i], cells[f], j); if (-j.u[1] * s * -tube.u[0] + j.u[0] * s * Math.abs(tube.u[1]) < 0) { up[i] = { join: j, from: f, root: up[f]?.root ?? f }; moved = true; }
    }
    if (moved) { const l = order.splice(0), seen = new Set(); while (l.length) { const k = l.findIndex((i) => !up[i] || seen.has(up[i].from)), [i] = l.splice(Math.max(0, k), 1); seen.add(i); order.push(i); } }
  }
  // 袋底：每一片都接在正上方那一片下面。袋身與袋底之間常多一條輔助折線（攤平收納用），撐開時是平的
  const feet = new Map(); if (tube && vertical && !gable && bagRow(S, tube.set, tube.u)) {
    const down = (j, i, f) => { const s = side(cells[i], cells[f], j); return -j.u[1] * s * -tube.u[0] + j.u[0] * s * Math.abs(tube.u[1]) > 0; }, box = (c) => c.area > 0.93 * (c.b[2] - c.b[0]) * (c.b[3] - c.b[1]);
    const low = (i) => joins.filter((q) => q.kind === 'fold' && (q.a === i || q.b === i) && Math.abs(q.u[0] * tube.u[0] + q.u[1] * tube.u[1]) < 0.05 && q.len > 0.8 * wide(cells[i], ...q.u)).map((q) => ({ i, j: q, f: q.a === i ? q.b : q.a })).filter((q) => down(q.j, i, q.f)).sort((a, b) => b.j.len - a.j.len)[0];
    const l = order.filter((i) => up[i] && !tube.set.has(i)).map(low).filter((q) => q), at = new Map(l.map((q) => [q.i, q])), hung = (i) => { for (let n = 0; n < 4 && at.has(i); n++) i = at.get(i).f; return tube.set.has(i); };
    if (l.length >= 4 && l.every((q) => box(cells[q.i]) && hung(q.i))) for (const q of l) { up[q.i] = { join: q.j, from: q.f, root: up[q.f]?.root ?? q.f }; feet.set(q.i, l.some((o) => o.f === q.i) ? 0 : 90); }
    if (feet.size) { const m = order.splice(0), seen = new Set(); while (m.length) { const k = m.findIndex((i) => !up[i] || seen.has(up[i].from)), [i] = m.splice(Math.max(0, k), 1); seen.add(i); order.push(i); } for (const [i, v] of feet) slope.set(i, v); }
  }
  const mouth = new Set(); if (tube && vertical && !gable && bagRow(S, tube.set, tube.u)) for (const i of order) {
    const j = up[i]?.join, f = up[i]?.from; if (j?.kind !== 'fold' || tube.set.has(i)) continue;
    if (mouth.has(f)) { mouth.add(i); slope.set(i, Math.abs(j.u[0] * tube.u[1] - j.u[1] * tube.u[0]) < 0.05 && wide(cells[i], -tube.u[1], tube.u[0]) > 3 ? -90 : 0); } else if (tube.set.has(f) && Math.abs(j.u[0] * tube.u[0] + j.u[1] * tube.u[1]) < 0.05) { const s = side(cells[i], cells[f], j), y = -j.u[1] * s * -tube.u[0] + j.u[0] * s * Math.abs(tube.u[1]); if (y < 0) { mouth.add(i); slope.set(i, 180); } }
  }
  for (const i of pockets || []) { slope.set(i, 180); for (const k of order) if (up[k]?.from === i) slope.set(k, 180); }
  const locks = flat || wal || zig ? [] : locksOf(S, up).filter((q) => !slope.has(q.root));
  for (const q of locks) { slope.set(q.root, 0); if (q.thin >= 0) slope.set(q.thin, 0); if (q.tip >= 0) slope.set(q.tip, 90); }
  for (const { strip, shelf, rim } of nests) { slope.set(strip, 180); slope.set(shelf, -90); for (const k of rim) slope.set(k, -90); }
  for (const i of order) hinge[i] = make(i);
  function make(i) {
    if (!up[i]) return null;
    const { join: j, from } = up[i], mineB = j.kind === 'fold' ? own(j) : null, def = auto(i), c = cells[i], p = cells[from];
    const h = { to: i, from, join: j, def, angle: sign * (mineB ? mineB[2] : def), set: !!mineB, T: new THREE.Vector3() };
    if (j.kind !== 'fold') return h;
    // 立體座標：p0 折線上一點、d 由上一片指向這一片、k 轉軸
    let dx = -j.u[1], dy = j.u[0]; const s = side(c, p, j); dx *= s; dy *= s;
    h.d = new THREE.Vector3(dx, -dy, 0); h.k = new THREE.Vector3(dy, dx, 0); h.p = new THREE.Vector3(j.p[0] - d.w / 2, d.h / 2 - j.p[1], 0);
    h.trim = Math.min(0.8 * t, 0.32 * reach(c, j), 0.32 * reach(p, j)); h.room = Math.min(reach(c, j), reach(p, j)) * 0.3;
    return h;
  }
  // 另外一件（同一張刀模上分開的紙）沒有接在盒身上
  const onTube = (i) => { while (i !== undefined && !tube.set.has(i)) i = up[i]?.join.kind === 'fold' ? up[i].from : undefined; return i !== undefined; };
  // 盒身的一端有哪幾片：有的帶著插舌，其他就是防塵翼；四片一樣長（A 型箱）時，接在窄面上的先收
  const onEnd = (i) => { while (!tube.set.has(hinge[i].from)) i = hinge[i].from; return i; };
  const ends = (q) => { const l = order.filter((i) => hinge[i]?.d && !tube.set.has(i) && tube.set.has(hinge[i].from) && Math.abs(hinge[i].angle) > 1 && hinge[i].d.dot(hinge[q].d) > 0.9), m = Math.max(...l.map((i) => cells[i].area)); return l.filter((i) => cells[i].area > 0.06 * m); }; // 很小的是鎖舌，另外處理
  const isTuck = (i) => { const q = hinge[i].from; return tube.set.has(hinge[q]?.from) && Math.abs(Math.abs(hinge[i].angle) - 90) < 1 && Math.abs(up[i].join.u[0] * up[q].join.u[1] - up[i].join.u[1] * up[q].join.u[0]) < 0.05; };
  const tucks = (q) => ends(q).filter((i) => order.some((k) => up[k]?.from === i && hinge[k]?.d && isTuck(k)));
  // 接在窄的那兩面上；正方形的盒子四面一樣寬，以主面左右兩側的為準
  const faceOf = (i) => { let a = 0; while (hinge[i]?.d && tube.set.has(hinge[i].from)) { a += hinge[i].angle; i = hinge[i].from; } return Math.round(Math.abs(a) / 90) % 2; }; // 0：和主面平行的面、1：和主面垂直的面
  const onSide = (q) => { const l = ends(q), avg = (k) => { const g = l.filter((i) => faceOf(hinge[i].from) === k).map((i) => up[i].join.len); return g.reduce((n, v) => n + v, 0) / g.length; }, a = avg(0), b = avg(1); return a > 0 && b > 0 && faceOf(hinge[q].from) === (a < 0.95 * b ? 0 : 1); };
  // 同一端的翼片分幾步收，才不會半路互相穿過：側邊的先，再來前後的，帶插舌的蓋子和連著大片的最後。同一步的兩片長到會疊在一起時，小的先收、大的蓋在外面
  const steps = new Map();
  const stepsOf = (q) => {
    if (steps.has(q)) return steps.get(q);
    const l = ends(q), t = tucks(q), out = [], huge = (i) => big[i] > cells[base].area * 0.45;
    const last = (i) => t.includes(i) || (huge(i) && (!onSide(i) || (!t.length && l.every((j) => j === i || cells[i].area > 1.6 * cells[j].area)))); // 側邊的翼片再大也先收，除非只有它是蓋子
    const deep = (i) => Math.max(1, ...[...tube.set].filter((m) => faceOf(m) !== faceOf(hinge[i].from)).map((m) => wide(cells[m], -tube.u[1], tube.u[0])));
    for (const g of [l.filter((i) => !last(i) && onSide(i)), l.filter((i) => !last(i) && !onSide(i)), l.filter(last)]) {
      if (!g.length) continue;
      const r = g.map((i) => reach(cells[i], up[i].join)).sort((x, y) => y - x), lids = g.some((i) => last(i) && !t.includes(i));
      if (g.length > 1 && !lids && r[0] + r[1] > deep(g[0]) * 1.02) for (const i of g.sort((x, y) => cells[x].area - cells[y].area || x - y)) out.push([i]); else out.push(g);
    }
    const m = { n: out.length, at: new Map(out.flatMap((g, k) => g.map((i) => [i, k]))) }; for (const i of l) steps.set(i, m); return m;
  };
  // 第幾步 → 時間。盒底收完才收上面；最後一步（上蓋）慢一點
  const stepWin = (q, k) => { const { n, at } = stepsOf(q), i = at.get(q) ?? n - 1, [a, b] = k ? [0.54, n > 1 ? 0.7 : 0.6] : [0.31, 0.5]; if (n === 1) return k ? [0.62, 1] : [0.42, 0.64]; const s = (b - a) / (n - 1); return i < n - 1 ? [a + s * i, a + s * (i + 1)] : k ? [b, 1] : [b, 0.64]; };
  // 動作的先後：盒身先圍起來，再收小翼片，最後蓋上大片；插舌在蓋子闔上之前就先折好
  for (const i of order) {
    const h = hinge[i]; if (!h) continue;
    if (!h.d) { h.win = [0, 1]; continue; }
    const f = up[h.from] || null, lid = big[i] > cells[base].area * 0.45;
    if (zig) h.win = [0.05, 1]; // 一起收
    else if (folder) h.win = folder.has(i) ? [0.6, 1] : folder.has(h.from) || !up[h.from] ? (folder.top(i) ? [0.3, 0.66] : [0, 0.32]) : [0, 0.32]; // 小耳朵、口袋先收，最後合起來
    else if (flat) h.win = Math.abs(h.k.y) > 0.7 ? [0, 0.55] : h.d.y < 0 ? [0.2, 0.8] : [0.45, 1]; // 左右先、再下、最後上
    else if (tube && tube.set.has(i) && vertical) h.win = [0, 0.5];
    else if (mouth.has(i)) h.win = [0, 0.3];
    else if (feet.has(i)) h.win = wide(cells[i], -tube.u[1], tube.u[0]) < 0.6 * wide(B, -tube.u[1], tube.u[0]) ? [0.45, 0.62] : up[i].root === base && (up[i].from === base || up[up[i].from]?.from === base) ? [0.6, 0.76] : [0.72, 0.88]; // 兩側先、前後兩片再蓋上
    else if (tube && vertical && onTube(i)) {
      // 盒底（立起來時在下面的那一端）先收好，上蓋留到最後：滑桿停在中間時就是打開上蓋的樣子
      const q = onEnd(i);
      const a = hinge[q].d.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), ((d.turn || 0) + lead) * DEG).y, k = a < 0 ? 0 : 1;
      const cover = lid || reach(cells[q], hinge[q].join) > 0.8 * sideOf(tube, cells, q, hinge);
      if (gable && k) h.win = q !== i ? [0.5, 0.78] : cover ? [0.64, 1] : [0.52, 0.76];
      else {
        const w = stepWin(q, k); h.win = w;
        if (q !== i) h.win = [w[0] - 0.08, w[0] + (w[1] - w[0]) * 0.45]; // 插舌與小翼片在蓋下來的途中先彎好
        if (up[i].from === q && !h.set && isTuck(i)) { h.swing = 'tuck'; h.lid = q; }
      }
      if (gable && (i === gable.cap || i === gable.flap)) h.win = i === gable.cap ? [0.74, 0.94] : [0.82, 1];
      else if (gussets.some((g) => g.T === i || g.g === i || g.g === h.from)) h.win = [0.6, 0.9];
      else if (gable && slope.has(i)) h.win = gable.ears.includes(i) ? [0.86, 1] : [0.6, 0.9]; // 提把跟著斜面同步轉，過程中一直是直立的
      else if (gable && k && gable.on.has(h.from)) h.win = [0.45, 0.62];
    }
    else if (tube?.poly) h.win = tube.set.has(i) ? [0, 0.5] : tube.set.has(h.from) ? [0.55, 1] : [0.36, 0.6];
    else {
      // 托盤、飛機盒：角片先折，牆再立起來，內牆與窄邊接著往裡收，盒蓋最後蓋上；盒蓋自己的翼片在蓋上之前先折好
      const huge = (q) => cells[q].area > cells[base].area * 0.45, lidUp = (q) => { for (; up[q]; q = up[q].from) if (huge(q)) return true; return false; };
      const along = f?.join.u && Math.abs(f.join.u[0] * h.join.u[1] - f.join.u[1] * h.join.u[0]) < 0.05;
      h.win = !f ? (huge(i) ? [0.4, 0.95] : [0.08, 0.5]) : huge(i) ? [0.58, 1] : lidUp(h.from) ? [0.36, 0.6] : !along ? [0, 0.4] : [Math.min(0.5, 0.18 + 0.13 * depth[i]), Math.min(0.85, 0.42 + 0.14 * depth[i])];
    }
  }
  // 飛機盒、橫放的盒子：四面的牆先立，內牆翻進去，蓋子的耳朵折好，最後才蓋上蓋子。兩片蓋子會疊到時小的先蓋
  if (!flat && !wal && !book && !zig && !folder && !tube?.poly && !(tube && vertical)) for (const R of roots) {
    const kid = (i) => order.filter((k) => up[k]?.from === i && hinge[k]?.d), dot = (a, b) => Math.abs(up[a].join.u[0] * up[b].join.u[0] + up[a].join.u[1] * up[b].join.u[1]), under = (i) => kid(i).flatMap((k) => [k, ...under(k)]);
    const walls = kid(R).filter((i) => Math.abs(hinge[i].angle) > 1), lids = walls.flatMap((A) => kid(A).filter((k) => dot(k, A) > 0.99 && Math.abs(hinge[A].angle + hinge[k].angle) === 180 && Math.abs(hinge[k].angle) === 90 && cells[k].area > 0.4 * cells[R].area && reach(cells[A], up[A].join) > 5));
    if (!lids.length || lids.length > 2 || walls.some((i) => hinge[i].set || Math.abs(hinge[i].angle) !== 90) || lids.some((i) => hinge[i].set)) continue;
    lids.sort((a, b) => cells[a].area - cells[b].area || a - b);
    const stack = lids.length > 1 && dot(...lids) > 0.99 && lids.reduce((n, i) => n + reach(cells[i], up[i].join), 0) > 1.02 * wide(cells[R], -up[lids[0]].join.u[1], up[lids[0]].join.u[0]), span = (n) => (!stack ? [0.68, 1] : n ? [0.82, 1] : [0.62, 0.82]);
    for (const A of walls) { hinge[A].win = [0.06, 0.4]; for (const k of under(A)) if (!lids.includes(k) && !lids.some((l) => under(l).includes(k)) && !hinge[k].set) hinge[k].win = dot(k, A) < 0.1 && up[k].from === A ? [0, 0.34] : [0.42 + 0.04 * Math.min(2, depth[k] - depth[A] - 1), 0.62]; }
    lids.forEach((l, n) => { const [a, b] = (hinge[l].win = span(n)); for (const k of under(l)) if (!hinge[k].set) { const tuck = dot(k, l) > 0.99 && up[k].from === l && Math.abs(hinge[k].angle) === 90; hinge[k].win = tuck ? [a - 0.06, a + (b - a) * 0.45] : [a - 0.16, a]; if (tuck && !kid(l).some((e) => dot(e, l) < 0.1)) { hinge[k].swing = 'tuck'; hinge[k].lid = l; } } }); // 蓋子兩側有耳朵的，插舌多彎會撞到耳朵
  }
  // 有長孔耳片的提把盒：盒身圍好 → 兩片蓋子一前一後蓋下（提把一直直立）→ 耳片最後套過提把。這個順序是固定的，之後不再自動調整
  const keep = new Set();
  if (gable?.on && gable.ears.some((e) => slope.has(e) && slotted(S, up, e))) {
    const flatRoof = [...gable.on.keys()].every((q) => Math.abs(slope.get(q)) > 75);
    [...gable.on].forEach(([r, h], n) => { for (const i of [r, h]) if (hinge[i]?.d) { keep.add(i); if (flatRoof && !hinge[i].set) hinge[i].win = n ? [0.7, 0.88] : [0.58, 0.76]; } });
    for (const e of gable.ears) if (hinge[e]?.d && slope.has(e)) { keep.add(e); if (flatRoof && !hinge[e].set) hinge[e].win = [0.88, 1]; }
  }
  // 吊卡盒：背板上面還有一片一樣大的，先往下對折和背板貼成雙層 → 前面那一片把四邊折好變成淺盤 → 整個闔到背板上 → 側邊的小插片最後插進折線上的切口
  const twin = !tube || !vertical || gable ? undefined : order.find((i) => hinge[i]?.d && !tube.set.has(i) && tube.set.has(hinge[i].from) && Math.abs(hinge[i].angle) > 175 && cells[i].area > 0.7 * cells[hinge[i].from].area && Math.abs(up[i].join.u[0] * tube.u[0] + up[i].join.u[1] * tube.u[1]) < 0.05);
  if (twin !== undefined) {
    const back = hinge[twin].from, front = [...tube.set].filter((i) => i !== back).sort((a, b) => cells[b].area - cells[a].area)[0];
    const chain = (i) => { const r = []; for (; up[i]; i = up[i].from) if (tube.set.has(i)) r.push(i); return r; }, a = chain(back), b = chain(front), close = new Set([...a.filter((i) => !b.includes(i)), ...b.filter((i) => !a.includes(i))]);
    const mine = order.filter((i) => hinge[i]?.d && i !== twin), flaps = mine.filter((i) => !tube.set.has(i)), side = (i) => Math.abs(up[i].join.u[0] * tube.u[0] + up[i].join.u[1] * tube.u[1]) > 0.95, tabs = flaps.filter((i) => hinge[i].from === back);
    if (cells[front]?.area > 0.5 * cells[back].area && tabs.every(side) && !mine.some((i) => hinge[i].set || hinge[i].lock) && !hinge[twin].set) {
      const put = (i, w) => { hinge[i].win = w; delete hinge[i].swing; delete hinge[i].lid; keep.add(i); };
      put(twin, [0, 0.2]);
      for (const i of mine) put(i, tabs.includes(i) ? [0.86, 1] : close.has(i) ? [0.54, 0.84] : tube.set.has(i) ? [0.38, 0.54] : tube.set.has(hinge[i].from) ? [0.24, 0.4] : [0.16, 0.3]);
    }
  }
  // 鎖舌：根部先往外掀開讓路，前半截保持直的；對面的蓋子闔上、插舌插好之後，前半截才往內凹，對準摺縫的開口推進去
  if (locks.length) {
    const where = (h) => (tube && Math.abs(h.join.u[0] * tube.u[1] - h.join.u[1] * tube.u[0]) < 0.05 ? 'seam' : vertical && h.d.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), ((d.turn || 0) + lead) * DEG).y < 0 ? 'low' : 'top'), room = locks.some((q) => where(hinge[q.root]) === 'top') ? 0.86 : 1; // 鎖舌在上面的，最後要留時間給它
    for (const h of hinge) if (h) h.win = h.win.map((v) => v * room);
    for (const { root, tip, thin } of locks) {
      const h = hinge[root]; if (h.set || hinge[tip]?.set) continue;
      const at = where(h), win = at === 'top' ? [0.32, 0.5, 0.86, 1] : (at === 'seam' ? [0.09, 0.3, 0.5, 0.65] : [0.2, 0.42, 0.7, 0.88]).map((v) => v * room);
      const len = reach(cells[root], h.join), end = tip >= 0 ? reach(cells[tip], hinge[tip].join) : 0, mid = win[2] + (win[3] - win[2]) * 0.45;
      h.lock = { win, tip, out: tip < 0 ? 32 : Math.max(25, Math.min(50, (2 * Math.asin(Math.min(1, end / (2 * len)))) / DEG)), push: [tip < 0 ? win[2] : mid, win[3]] }; // 掀開到前半截剛好能越過盒緣
      h.win = h.lock.push; if (thin >= 0) hinge[thin].win = win.slice(0, 2);
      if (tip >= 0) { hinge[tip].win = [win[2], mid]; hinge[tip].lock = { root }; }
    }
  }
  // 內襯最先折好：反摺貼在盒壁上，盒身圍起來之後平台才轉平，然後才收防塵翼、蓋蓋子
  if (nests.length) {
    const low = (i) => { let q = i; while (!tube.set.has(hinge[q].from)) q = hinge[q].from; return hinge[q].d.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), ((d.turn || 0) + lead) * DEG).y < 0; };
    const mine = new Set(nests.flatMap((n) => [n.strip, n.shelf, ...n.rim])), k = new Set(nests.map((n) => low(n.strip)));
    for (const i of order) if (hinge[i]?.d && !tube.set.has(i) && !mine.has(i) && onTube(i) && k.has(low(i))) hinge[i].win = hinge[i].win.map((v) => (low(i) ? 0.44 + (v - 0.32) * 0.85 : 0.6 + ((v - 0.5) / 0.5) * 0.4));
    for (const n of nests) { for (const i of n.rim) hinge[i].win = [0, 0.18]; hinge[n.strip].win = [0.04, 0.26]; hinge[n.shelf].win = low(n.strip) ? [0.36, 0.5] : [0.44, 0.6]; }
  }
  if (flatTop) for (const [r, h] of flatTop.on) { for (const i of [r, h]) if (hinge[i]?.d) hinge[i].win = [0.55, 0.9]; for (const e of flatTop.ears || []) if (hinge[e]?.d) hinge[e].win = [0.86, 1]; }
  const gone = new Set(); for (const e of [...(gable?.ears || []), ...(flatTop?.ears || [])]) if (slope.has(e) && !cells[e].holes.length) { const k = slotIn(S, up, e); if (k !== null) gone.add(k); } // 長孔切掉的那一條
  if (book) {
    // 封面最後才闔上：先折成封面直立的樣子，內封與內牆一起就位，之後封面和窄邊同步轉（見 place）
    const at = (i, win, swing) => { const h = hinge[i]; if (h?.d) { h.win = win; if (swing) h.swing = swing; } };
    at(book.cover, [0.02, 0.4]); at(book.front, [0.68, 1], 'front');
    if (book.ledge !== undefined && up[book.ledge].from === book.cover) at(book.ledge, [0.25, 0.55], 'ledge');
    if (book.wall !== undefined) at(book.wall, [0.3, 0.6]);
    if (book.flap !== undefined) at(book.flap, [0.1, 0.4]);
    for (const i of order) if (up[i]?.from === book.front && i !== book.cover && Math.abs(up[i].join.u[0] * hinge[book.front].join.u[1] - up[i].join.u[1] * hinge[book.front].join.u[0]) < 0.05) at(i, [0.68, 1], 'tongue'); // 封面邊的插舌
  }
  if (wal) {
    // 先對裱，再闔下片，最後闔封面、插舌插進去（角度見 angles）
    for (const h of hinge) if (h?.d) { h.win = wal.inside.includes(h.to) ? [0, 0.36] : [0.42, 1]; if (wallet) h.swing = h.to === wal.cover || h.to === wal.spine ? 'cover' : h.to === wal.low || h.to === wal.lowSpine ? 'low' : h.from === wal.cover && h.to !== wal.pair.get(wal.cover) ? 'tongue' : undefined; }
  }
  const webs = flat || wal || tube?.poly || gussets.length ? [] : webOf(S, up, hinge, sign);
  const layer = new Map(); // 夾在牆裡的片 → 貼著哪一面外牆、由外往內第幾層
  for (const { A, B, P } of webs) { layer.set(A.to, { wall: P.to, at: 1 }); layer.set(B.to, { wall: P.to, at: 2 }); }
  // 角片的斜折線是連著的：兩面牆都立好之後才能壓平，早一步折線兩邊就裂開了。高的牆原本當成盒蓋、比較晚才立，這裡提前；接在牆上的內牆等角片收好再翻進來
  if (!flat && !wal && !book && !tube) for (const R of roots) {
    const mine = webs.filter((w) => w.P.from === R), walls = new Set(mine.flatMap((w) => [w.P, w.Q])); if (!mine.length || ![...walls].some((h) => h.win[1] > mine[0].A.win[0] + 0.01) || [...walls].some((h) => h.set)) continue;
    for (const h of walls) h.win = [0.05, 0.42];
    // 同一面牆兩頭的角片長得過了中線：是卡榫，一片先貼上，另一片再壓過去勾住（鉤頭見 hookUp）
    for (const w of mine) { const { A, B, P } = w, o = mine.find((q) => q !== w && q.P === P), late = o && mine.indexOf(o) < mine.indexOf(w) && [o, w].every((q) => wide(cells[q.B.to], ...P.join.u) > 0.52 * wide(cells[P.to], ...P.join.u)); A.win = B.win = late ? [0.5, 0.64] : [0.43, 0.57]; }
    const kids = (i, n) => { for (const k of order) if (up[k]?.from === i && hinge[k]?.d && !hinge[k].web && !hinge[k].set) { hinge[k].win = n ? [0.74, 0.98] : [0.66, 0.9]; kids(k, n + 1); } };
    for (const h of walls) kids(h.to, 0);
  }
  // 雙層牆的夾層：一面內牆兩頭帶著耳朵，翻進去之後耳朵貼著隔壁的外牆，隔壁的內牆最後才翻進來蓋住它（角片也夾在裡面）
  if (!flat && !wal && !book && !tube) for (const R of roots) {
    const kid = (i) => order.filter((k) => up[k]?.from === i && hinge[k]?.d), dot = (a, b) => Math.abs(a.join.u[0] * b.join.u[0] + a.join.u[1] * b.join.u[1]);
    const rows = kid(R).map((A) => ({ A, I: kid(A).find((k) => Math.abs(hinge[k].angle) === 180 && dot(up[k], up[A]) > 0.99 && up[k].join.len > 0.6 * up[A].join.len) })).filter((q) => q.I !== undefined);
    for (const q of rows) q.ears = kid(q.I).filter((k) => dot(up[k], up[q.I]) < 0.1 && Math.abs(hinge[k].angle) === 90);
    const mid = (i, j) => { const { b } = cells[i]; return ((b[0] + b[2]) / 2 - j.p[0]) * -j.u[1] + ((b[1] + b[3]) / 2 - j.p[1]) * j.u[0]; }; // 在某條折線的哪一側
    const last = rows.filter((q) => !q.ears.length), first = rows.filter((q) => q.ears.length); if (!first.length || !last.length) continue;
    const all = [...rows.flatMap((q) => [q.A, q.I, ...q.ears, ...kid(q.I)])]; if (all.some((i) => hinge[i].set)) continue;
    for (const q of last) { const j = up[q.A].join; layer.set(q.I, { wall: q.A, at: 4 }); for (const e of first.flatMap((f) => f.ears)) if (mid(e, j) * mid(q.A, j) > 0) layer.set(e, { wall: q.A, at: 3 }); }
    for (const { A, B, P } of webs) { const q = rows.find((v) => v.A === P.to); if (q) { layer.set(q.I, { wall: q.A, at: 4 }); A.win = B.win = [0.34, 0.44]; } }
    for (const q of rows) { hinge[q.A].win = [0.04, 0.36]; hinge[q.I].win = q.ears.length ? [0.44, 0.66] : [0.68, 0.94]; for (const k of kid(q.I)) hinge[k].win = q.ears.includes(k) ? [0.2, 0.42] : [0.24, 0.46]; }
  }
  // 框型的內牆（外牆、窄邊、內牆）兩頭伸出長臂：帶著長臂的先翻進去，長臂貼著隔壁的牆互相勾住，隔壁的內牆再翻進來蓋住
  if (!flat && !wal && !tube) for (const R of roots) {
    const kid = (i) => order.filter((k) => up[k]?.from === i && hinge[k]?.d), dot = (a, b) => Math.abs(up[a].join.u[0] * up[b].join.u[0] + up[a].join.u[1] * up[b].join.u[1]), mid = (i, j) => { const { b } = cells[i]; return ((b[0] + b[2]) / 2 - j.p[0]) * -j.u[1] + ((b[1] + b[3]) / 2 - j.p[1]) * j.u[0]; };
    const walls = kid(R), rows = walls.flatMap((A) => kid(A).filter((s) => dot(s, A) > 0.99 && reach(cells[s], up[s].join) < 0.45 * reach(cells[A], up[A].join)).flatMap((s) => kid(s).filter((I) => dot(I, A) > 0.99 && reach(cells[I], up[I].join) > 0.6 * reach(cells[A], up[A].join)).map((I) => ({ A, s, I, ears: kid(I).filter((k) => dot(k, I) < 0.1 && Math.abs(hinge[k].angle) === 90 && reach(cells[k], up[k].join) > 0.75 * up[k].join.len) }))));
    const first = rows.filter((q) => q.ears.length), last = rows.filter((q) => !q.ears.length), lined = book && R === base && book.wall !== undefined; if (!first.length || (!last.length && !lined)) continue;
    const beside = (e, A) => dot(e, A) < 0.1 || mid(e, up[A].join) * mid(A, up[A].join) > 0; // 長臂貼著哪一面牆
    if ([...walls, ...rows.flatMap((q) => [q.s, q.I, ...q.ears])].some((i) => hinge[i].set)) continue;
    for (const i of walls) hinge[i].win = [0.04, 0.28]; for (const { A, B, P } of webs) if (walls.includes(P.to)) A.win = B.win = [0.28, 0.36];
    for (const q of first) { hinge[q.s].win = [0.34, 0.5]; hinge[q.I].win = [0.35, 0.52]; for (const k of kid(q.I)) hinge[k].win = q.ears.includes(k) ? [0, 0.22] : [0.3, 0.46]; for (const e of q.ears) { const A = walls.find((w) => dot(w, q.A) < 0.1 && beside(e, w)); if (A !== undefined) layer.set(e, { wall: A, at: 3 }); } }
    for (const q of last) { hinge[q.s].win = [0.52, 0.64]; hinge[q.I].win = [0.54, 0.68]; for (const k of kid(q.I)) hinge[k].win = [0.46, 0.6]; layer.set(q.I, { wall: q.A, at: 4 }); }
    // 內襯的窄邊和封面內襯一起先折好，不然會垂到盒底下面
    if (lined) { hinge[book.cover].win = [0.06, 0.32]; if (up[book.ledge].from === book.cover) hinge[book.ledge].win = [0.06, 0.26]; hinge[book.wall].win = [0.08, 0.28]; if (book.flap !== undefined) hinge[book.flap].win = [0, 0.16]; layer.set(book.wall, { wall: book.spine, at: 4 }); }
  }
  // 內牆往盒裡翻的時候，左右和前後兩對會在轉角撞在一起：還是同時翻的話，錯開成先一對、再一對
  if (!flat && !wal && !book && !tube) for (const R of roots) {
    const kid = (i) => order.filter((k) => up[k]?.from === i && hinge[k]?.d), dot = (a, b) => Math.abs(up[a].join.u[0] * up[b].join.u[0] + up[a].join.u[1] * up[b].join.u[1]);
    const inner = (A) => { const go = (i, sum, off) => kid(i).filter((k) => dot(k, A) > 0.99).flatMap((k) => { const s = sum + hinge[k].angle, r = reach(cells[k], up[k].join); return Math.abs(Math.abs(s) - 180) < 1 && r > 0.4 * reach(cells[A], up[A].join) ? [k] : go(k, s, off + r); }); return go(A, 0, 0)[0]; };
    const l = kid(R).map((A) => ({ A, I: inner(A) })).filter((q) => q.I !== undefined), one = l.filter((q) => dot(q.A, l[0].A) > 0.99), two = l.filter((q) => dot(q.A, l[0].A) < 0.1); if (!one.length || !two.length) continue;
    if ([...l.map((q) => q.I), ...l.map((q) => q.A)].some((i) => hinge[i].set) || Math.abs(hinge[one[0].I].win[0] - hinge[two[0].I].win[0]) > 0.08) continue;
    const under = (i) => kid(i).flatMap((k) => [k, ...under(k)]), move = (g, a, b) => { for (const { A } of g) for (const k of under(A)) if (!hinge[k].web && hinge[k].win[0] > 0.41) hinge[k].win = hinge[k].win.map((v) => a + ((v - 0.44) / 0.42) * (b - a)); };
    const side = (g) => g.some((q) => under(q.I).some((k) => dot(k, q.I) < 0.1)); // 帶著耳朵的先翻，耳朵才會被另一對蓋住
    const [p, q] = side(two) && !side(one) ? [two, one] : [one, two]; for (const { A } of l) hinge[A].win = [Math.min(0.06, hinge[A].win[0]), Math.min(0.4, hinge[A].win[1])]; move(p, 0.4, 0.62); move(q, 0.62, 0.86);
  }
  // 書型盒封面上下的小翼片夾在封面和內襯中間
  if (book) for (const i of order) if (up[i]?.from === book.front && i !== book.cover && hinge[i]?.d && Math.abs(hinge[i].angle) === 180) { hinge[i].win = [0, 0.12]; layer.set(i, { wall: book.front, at: 1 }); layer.set(book.cover, { wall: book.front, at: 2 }); }
  // 盒蓋朝哪邊開：底面貼著桌面時，把盒蓋轉到後面
  const top = tube && !vertical && order.find((i) => i !== base && tube.set.has(i) && cells[i].area > cells[base].area * 0.6), t0 = { v: 0 };
  if (top) { let q = top; while (up[q].from !== base) q = up[q].from; const { x, y } = hinge[q].d; t0.v = Math.abs(y) >= Math.abs(x) ? (y > 0 ? 0 : 180) : x > 0 ? 90 : 270; }
  // 書型盒的書背放左邊，封面的字才是正的
  if (book || wallet) { const { x, y } = hinge[(book || wallet).spine].d; t0.v = Math.abs(y) > Math.abs(x) ? (y > 0 ? 0 : 180) : 0; }
  // 橫放的三角柱：上面接著的那一片轉到前面，字才是正的
  if (tube?.poly && !vertical) t0.v = order.some((i) => up[i]?.from === base && tube.set.has(i) && hinge[i].d.y > 0.7) ? 180 : 0;
  if (tube?.tent) { const i = order.find((k) => up[k]?.from === base && tube.set.has(k)), { x, y } = hinge[i].d; if (Math.abs(x) > Math.abs(y)) t0.v = x > 0 ? 270 : 90; }
  if (tube?.side) t0.v = lead;
  const plan = { is, kind, keep, ring: tube?.set, mouth, bag: feet.size > 0, side: !!tube?.side, S, base, lead: t0.v, roots, order, up, hinge, depth, flat, mail, tube: !!tube, vertical, axis, t, d, book, wallet, webs, gussets, sign, gone, layer, cup: cup.length > 0 };
  shape(plan);
  if (!wal && !zig) hookUp(plan);
  stackUp(plan);
  // 封面夾了翼片變厚時，連著的窄邊和內牆會整組被往下帶：補回來，內牆的底片才會壓在盒底上面
  if (book && book.flap !== undefined && up[book.ledge].from === book.cover && hinge[book.flap].d) {
    const M = place(plan, 1), n = new THREE.Vector3(0, 0, -plan.sign).transformDirection(M[base]), at = (i) => { const c = new THREE.Box2().setFromPoints(plan.faces[i].xy).getCenter(new THREE.Vector2()); return new THREE.Vector3(c.x, c.y, 0).applyMatrix4(M[i]).dot(n); }, gap = t + Math.max(0.05, t * 0.08), need = at(base) + gap - at(book.flap);
    if (need > 0.02 && need < 12 * t + 2) hinge[book.ledge].T.add(n.multiplyScalar(need).applyMatrix3(new THREE.Matrix3().setFromMatrix4(M[book.cover]).transpose()));
  }
  if (book || wallet) tuckIn(plan);
  plan.sure = !!kind || sureOf(plan);
  return plan;
}
// 互扣的耳朵：鉤頭穿到另一片的另一側。插進面板中間的切口時，有切口的那一片先蓋好，鉤子再插進去，最後才蓋最外面的
function hookUp(plan) {
  plan.hooks = []; plan.above = new Map(); const { S: { cells }, hinge, faces, up, base, flat, sign } = plan, M = place(plan, 1), l = hooksOf(plan, M); if (!l.length) return;
  const box = new THREE.Box3(), v = new THREE.Vector3(), root = (i) => up[i]?.root ?? i, mid = (i) => { const b = new THREE.Box2().setFromPoints(faces[i].xy).getCenter(new THREE.Vector2()); return new THREE.Vector3(b.x, b.y, 0).applyMatrix4(M[i]); }, nor = (i) => new THREE.Vector3(0, 0, 1).transformDirection(M[i]);
  const heart = new Map(); for (const r of new Set(l.map((h) => root(h.a)))) { box.makeEmpty(); faces.forEach((f, i) => { if (M[i] && root(i) === r) for (const q of f.xy) box.expandByPoint(v.set(q.x, q.y, 0).applyMatrix4(M[i])); }); heart.set(r, box.getCenter(new THREE.Vector3())); }
  const seen = new Set();
  for (const h of l) {
    const inn = flat ? -sign : Math.sign(heart.get(root(h.a)).clone().sub(mid(h.a)).dot(nor(h.a))) || -sign; // 盒子裡面在這一片的哪一側
    if (!h.open) plan.above.set(h.a, h.s);
    const f = faces[h.a]; f.tip ||= { to: h.open && !h.both ? -inn : inn, k: h.both ? 1 : flat ? 1.5 : 2, with: new Set(), chain: [] }; f.tip.with.add(h.s); splitAt(f, h, plan.d);
    for (let i of h.open && !h.both ? [] : [h.a, h.s]) for (; hinge[i]?.d; i = up[i].from) if (!f.tip.chain.includes(i)) f.tip.chain.push(i);
    if (h.open && !h.both && !f.tip.chain.length) f.tip.chain.push(h.a); // 耳朵一折好，倒鉤就在外側，跟著牆滑進凹處
    plan.hooks.push(h);
    if (h.both || hinge[h.a].set || hinge[h.s]?.set || !hinge[h.s]?.d) continue;
    const A = l.filter((q) => q.s === h.s).map((q) => q.a), S = hinge[h.s];
    if (h.open) { // 牆的上緣開了凹處：這面牆先立好，帶倒鉤的牆再翻上來，倒鉤從上面滑進凹處勾住
      const w = new Set(A.map((a) => up[a].from)); if (seen.has(h.s) || [...w].some((i) => up[i]?.from !== root(i)) || S.from !== root(h.s)) continue; seen.add(h.s);
      for (const i of A) hinge[i].win = [0.04, 0.36]; S.win = [0.04, 0.42]; for (const i of w) hinge[i].win = [0.4, 1];
    } else if (!seen.has(h.s)) {
      seen.add(h.s);
      const n = nor(h.s), top = hinge.filter((q) => q?.d && q.to !== h.s && !A.includes(q.to) && cells[q.to].area > cells[h.s].area && !up[h.s] === !up[q.to] && root(q.to) === root(h.s) && q.to !== base && Math.abs(nor(q.to).dot(n)) > 0.99 && Math.abs(mid(q.to).sub(mid(h.s)).dot(n)) < 4 && !f.tip.chain.includes(q.to)), all = [S, ...A.map((a) => hinge[a]), ...(flat ? [] : top)], a = Math.min(...all.map((q) => q.win[0])), b = Math.max(...all.map((q) => q.win[1])), L = b - a;
      const [x, y, z] = !flat && top.length ? [0.4, 0.68, 0.6] : [0.52, 1, 1]; S.win = [a, a + x * L]; for (const i of A) hinge[i].win = [a + (x - 0.06) * L, a + y * L]; if (!flat) for (const q of top) q.win = [a + z * L, b];
    }
  }
}
// 有書背的卡夾：寬、窄、寬（、窄、寬）排成一排，沒有別的牆
function wrapOf(S, base, axis) {
  const set = [...chainOf(S, base, axis)], w = set.map((i) => wide(S.cells[i], -axis[1], axis[0])), W = Math.max(...w), all = S.cells.reduce((n, c) => n + c.area, 0);
  return set.length >= 3 && set.reduce((n, i) => n + S.cells[i].area, 0) > all * 0.93 && w.every((v) => v < 0.45 * W || v > 0.86 * W) && w.filter((v) => v > 0.86 * W).length >= 2 && w.some((v) => v < 0.45 * W);
}
// 有沒有把握：折好之後應該都收在主面的範圍裡；托盤要有三面以上的牆，而且對面兩道差不多高
function sureOf(plan) {
  const { S: { cells }, is, base, faces, hinge } = plan;
  if (!['upright', 'mailer', 'tray', 'wrap'].includes(is) || plan.bag) return true;
  if (is === 'tray') {
    const wall = [0, 0, 0, 0];
    for (const h of hinge) if (h?.d && h.from === base) { const { x, y } = h.d, k = Math.abs(x) > 0.97 ? (x > 0 ? 0 : 1) : Math.abs(y) > 0.97 ? (y > 0 ? 2 : 3) : -1; if (k >= 0) wall[k] = Math.max(wall[k], reach(cells[h.to], h.join)); }
    const like = (a, b) => a && b && Math.min(a, b) > 0.8 * Math.max(a, b);
    if (wall.filter(Boolean).length < 3 || !(like(wall[0], wall[1]) || like(wall[2], wall[3]))) return false;
  }
  const M = place(plan, 1), B = new THREE.Box2().setFromPoints(faces[base].xy), v = new THREE.Vector3(), pad = 3 + 0.04 * Math.max(B.max.x - B.min.x, B.max.y - B.min.y); let out = 0, all = 0, lo = -1e9, hi = 1e9;
  // 盒身圍起來的高度：其他片要收在裡面
  if (plan.ring) { const z = [...plan.ring].flatMap((i) => faces[i].xy.map((q) => v.set(q.x, q.y, 0).applyMatrix4(M[i]).z)); lo = Math.min(...z) - pad; hi = Math.max(...z) + pad; }
  faces.forEach(({ tri, xy }, i) => { if (i !== base && plan.up[i]?.root !== base) return; for (const [a, b, c] of tri.map((f) => f.map((k) => xy[k]))) { const s = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); v.set((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, 0).applyMatrix4(M[i]); all += s; if (v.x < B.min.x - pad || v.x > B.max.x + pad || v.y < B.min.y - pad || v.y > B.max.y + pad || v.z < lo || v.z > hi) out += s; } });
  plan.out = out / all;
  return plan.out < 0.12;
}
// 這份刀模可以指定成哪些盒型；自動判斷的結果（is）與有沒有把握（sure）
export function kindsOf(d) {
  const S = panelsOf(d), o = { ...d, kind: undefined, base: undefined, bends: undefined, all: undefined };
  return (S.kinds ||= new Set(Object.keys(KINDS).filter((kind) => { try { return makePlan({ ...o, kind }, 0.4, true).is === kind; } catch { return false; } })));
}
export const guessOf = (d) => { const p = planOf({ ...d, kind: undefined, base: undefined, bends: undefined, all: undefined, turn: undefined }); return { is: p.is, sure: p.sure }; };
// 封面的插舌插進對面那道牆的內側（刀模上的切口）
function tuckIn(plan) {
  const { hinge, base, faces, t } = plan, M = place(plan, 1), at = (i) => { const b = new THREE.Box2().setFromPoints(faces[i].xy).getCenter(new THREE.Vector2()); return new THREE.Vector3(b.x, b.y, 0).applyMatrix4(M[i]); }, nor = (i) => new THREE.Vector3(0, 0, 1).transformDirection(M[i]);
  for (const h of hinge) {
    if (h?.swing !== 'tongue') continue;
    const c = at(h.to), wall = hinge.find((w) => w?.d && w.from === base && w.to !== (plan.book || plan.wallet).spine && nor(w.to).dot(nor(h.to)) > 0.95); if (!wall) continue;
    const n = nor(wall.to), out = c.sub(at(wall.to)).dot(n), need = out + (plan.wallet ? 2.6 : 1.4) * t + 0.1; if (need <= 0 || need > 6) continue;
    h.T.add(n.multiplyScalar(-need).applyMatrix3(new THREE.Matrix3().setFromMatrix4(M[h.from]).transpose()));
  }
}
// 角落連著的角片：底的兩面牆各接一片，兩片之間有斜的折線（紙沒有切開）。牆立起來時角片對折往裡收，最後貼在其中一面牆的內側
function webOf(S, up, hinge, sign) {
  const used = new Set(hinge.map((h) => h?.join)), out = [];
  for (const j of S.joins) {
    if (j.kind !== 'fold' || used.has(j)) continue;
    let [A, B] = [hinge[j.a], hinge[j.b]]; if (!A?.d || !B?.d || A.set || B.set || A.from === B.from) continue;
    let [P, Q] = [hinge[A.from], hinge[B.from]]; if (!P?.d || !Q?.d || P.from !== Q.from || P.angle * sign < 45 || Q.angle * sign < 45) continue;
    const D = A.k.x * B.k.y - A.k.y * B.k.x; if (Math.abs(D) < 0.5 || Math.abs(P.k.dot(Q.k)) > 0.5) continue;
    const s = ((B.p.x - A.p.x) * B.k.y - (B.p.y - A.p.y) * B.k.x) / D, C = A.p.clone().addScaledVector(A.k, s), rest = A.join.p, W2 = A.p.x - rest[0], H2 = A.p.y + rest[1];
    const far = (h) => [h.p, new THREE.Vector3(h.join.q[0] + W2, H2 - h.join.q[1], 0)].reduce((a, b) => (a.distanceTo(C) > b.distanceTo(C) ? a : b)).clone().sub(C).normalize();
    const dg = [j.p, j.q].map(([x, y]) => new THREE.Vector3(x + W2, H2 - y, 0)).reduce((a, b) => (a.distanceTo(C) > b.distanceTo(C) ? a : b)).sub(C).normalize();
    // 夾層比較寬的那一面牆留給角片
    const deep = (h) => Math.max(0, ...hinge.filter((q) => q?.d && q.from === h.to && Math.abs(q.k.dot(h.k)) > 0.99).map((q) => reach(S.cells[q.to], q.join)));
    if (deep(Q) > deep(P) + 1) { [A, B] = [B, A]; [P, Q] = [Q, P]; }
    A.angle = A.def = 180 * sign; B.angle = B.def = 90 * sign; A.win = B.win = [0.5, 0.66];
    A.web = B.web = true;
    out.push({ A, B, P, Q, e1: far(A), e2: far(B), dg, m: P.d.clone().add(Q.d).negate().normalize(), along: Q.d.clone().negate() });
  }
  return out;
}
// 建議的擺法。圍成一圈、折線是直的：直立的盒子；整片折平的：平放；其他（托盤、飛機盒）：底面貼著桌面
export const suggestPose = (d) => { const p = planOf(d); return p.flat || (p.arch && !p.arch.single) ? 'lie' : p.wallet ? 'stand' : p.book ? 'down' : p.vertical ? 'stand' : 'down'; };
// 書型盒：封面可以翻開
export const isBook = (d) => canFold(d) && !!(planOf(d).book || planOf(d).wallet);
// 翻開時建議的角度；卡夾打開才看得到裡面，一放上去就先打開
export const lidOf = (d) => (!isBook(d) ? 0 : planOf(d).wallet ? 155 : 120);
export const lidAtStart = (d) => (canFold(d) && planOf(d).wallet ? 155 : 0);
// 折好之後有厚度的盒子：多件擺在一起時不能疊
export const isThick = (d) => canFold(d) && !planOf(d).flat;
export const POSE = ['stand', 'lie', 'down'];
export const posedAs = (d) => (POSE.includes(d.pose) ? d.pose : suggestPose(d));
const perim = (c) => c.per ||= c.pts.reduce((s, p, i) => { const q = c.pts[(i + 1) % c.pts.length]; return s + Math.hypot(p[0] - q[0], p[1] - q[1]); }, 0);
// 這一片在折線的哪一側（以 (-uy, ux) 為正）
const side = (c, p, j) => {
  const off = (x, y) => (x - j.p[0]) * -j.u[1] + (y - j.p[1]) * j.u[0], at = (q) => { const v = off(...q.in); let a = 1e9, b = -1e9; for (const [x, y] of q.pts) { const w = off(x, y); if (w < a) a = w; if (w > b) b = w; } return Math.abs(v) > 2 && (a > -4 || b < 4) ? v : (a + b) / 2; }; // 紙片在折線兩邊都有（立牌底下的腳）就看哪邊多； 翼片的角比折線多出一點點時，內部點可能剛好落在折線另一邊
  return at(c) - at(p) >= 0 ? 1 : -1;
};
// 盒身側面的寬度：上下蓋要蓋過它
const sideOf = (tube, cells, i, hinge) => { let m = 1e9; for (const n of tube.set) if (n !== hinge[i].from) { const w = wide(cells[n], -tube.u[1], tube.u[0]); if (w > 0.25 * wide(cells[hinge[i].from], -tube.u[1], tube.u[0])) m = Math.min(m, w); } return m; };

// 每一片的頂點：折線那幾邊往內退一點，讓出折角的位置。c：[折線, dx, dy]，退 1 mm 時的位移
function shape(plan) {
  const { S, hinge, d } = plan, tree = new Set(hinge.filter((h) => h?.join.kind === 'fold').map((h) => h.join));
  const of = new Map(); hinge.forEach((h) => { if (h && tree.has(h.join)) of.set(h.join.a * 1000 + h.join.b, h); });
  const soft = new Set(S.joins.filter((j) => j.kind === 'curve').map((j) => j.a * 1000 + j.b));
  plan.faces = S.cells.map((c, i) => {
    const key = (n) => (i < n ? i * 1000 + n : n * 1000 + i), vs = [], loops = [], walls = [], at = new Map();
    c.loops.forEach((r, q) => {
      const n = r.length, sd = c.side[q].map((s) => (s.fold ? of.get(key(s.to)) : null)), from = vs.length;
      const dir = r.map((a, k) => { const b = r[(k + 1) % n], dx = c.x[b] - c.x[a], dy = c.y[b] - c.y[a], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l, l]; });
      const first = []; // 每一邊的起點
      const last = [];
      r.forEach((v, k) => {
        const e0 = (k + n - 1) % n, h0 = sd[e0], h1 = sd[k], x = c.x[v], y = c.y[v], M = (e) => [-dir[e][1], dir[e][0]], add = (cc) => { const id = vs.push({ x, y, c: cc }) - 1; for (const [h] of cc) at.set(`${v},${h.to}`, id); return id; };
        let A, Z; // A：接在前一邊後面的點，Z：下一邊開始的點
        if (h0 && h1 && h0 === h1) A = Z = add([[h0, ...M(k)]]);
        else if (h0 && h1) {
          const [ax, ay] = M(e0), [bx, by] = M(k), D = ax * by - ay * bx;
          if (Math.abs(D) < 0.25) { A = add([[h0, ax, ay]]); Z = add([[h1, bx, by]]); } else A = Z = add([[h0, by / D, -bx / D], [h1, -ay / D, ax / D]]);
        } else if (h0 || h1) {
          const h = h0 || h1, m = M(h0 ? e0 : k), f = h0 ? [dir[k][0], dir[k][1]] : [-dir[e0][0], -dir[e0][1]], l = dir[h0 ? k : e0][2], s = f[0] * m[0] + f[1] * m[1];
          if (s < 0.3) { const o = () => add([]), g = () => add([[h, ...m]]); if (h0) { A = g(); Z = o(); walls.push([A, Z]); } else { A = o(); Z = g(); walls.push([A, Z]); } } else A = Z = add([l * s > h.trim * 1.5 ? [h, f[0] / s, f[1] / s] : [h, ...m]]);
        } else A = Z = add([]);
        first[k] = Z; last[e0] = A;
      });
      r.forEach((_, k) => { const s = c.side[q][k]; if (sd[k] || s.to === i || (s.fold && soft.has(key(s.to)))) return; walls.push([first[k], last[k]]); });
      loops.push(Array.from({ length: vs.length - from }, (_, k) => from + k));
    });
    const xy = vs.map((v) => { let { x, y } = v; for (const [h, a, b] of v.c) { x += a * h.trim; y += b * h.trim; } return new THREE.Vector2(x - d.w / 2, d.h / 2 - y); });
    const out = [];
    for (const [p, q, r] of facet(xy, loops)) { const s = (xy[q].x - xy[p].x) * (xy[r].y - xy[p].y) - (xy[q].y - xy[p].y) * (xy[r].x - xy[p].x); out.push(s >= 0 ? [p, q, r] : [p, r, q]); }
    return { vs, loops, walls, tri: out, xy, at };
  });
}

// 切三角形。線頭差零點幾 mm 沒對齊的刀模，退縮之後外形會打結、切出破洞：面積對不上時，把擠在一起的點拿掉再切一次
function facet(xy, loops) {
  const area = (l) => Math.abs(l.reduce((n, k, i) => { const a = xy[k], b = xy[l[(i + 1) % l.length]]; return n + a.x * b.y - b.x * a.y; }, 0) / 2), full = area(loops[0]) - loops.slice(1).reduce((n, l) => n + area(l), 0);
  const slim = (l, e) => {
    const r = l.slice();
    for (let i = 0; i < r.length && r.length > 3;) {
      const n = r.length, a = xy[r[(i + n - 1) % n]], b = xy[r[i]], c = xy[r[(i + 1) % n]], dx = c.x - a.x, dy = c.y - a.y, q = Math.hypot(dx, dy) || 1e-9;
      const off = Math.abs((b.x - a.x) * dy - (b.y - a.y) * dx) / q, t = (b.x - a.x) * dx + (b.y - a.y) * dy;
      if (b.distanceTo(a) < e || (off < e * 0.5 && (t < 0 || t > q * q))) { r.splice(i, 1); i = Math.max(0, i - 2); } else i++;
    }
    return r;
  };
  let best = null;
  for (const e of [0, 0.35, 0.7, 1.2, 2]) {
    const l = e ? loops.map((q) => slim(q, e)) : loops, ids = l.flat(), tri = THREE.ShapeUtils.triangulateShape(l[0].map((k) => xy[k]), l.slice(1).map((q) => q.map((k) => xy[k]))).map((f) => f.map((k) => ids[k]));
    const miss = Math.abs(tri.reduce((n, [a, b, c]) => n + Math.abs((xy[b].x - xy[a].x) * (xy[c].y - xy[a].y) - (xy[b].y - xy[a].y) * (xy[c].x - xy[a].x)) / 2, 0) - full);
    if (!best || miss < best.miss) best = { miss, tri };
    if (miss < full * 0.004 + 0.5) break;
  }
  return best.tri;
}

// 折到 p（0 攤平、1 折好）時每一片的位置
const R = new THREE.Matrix4(), Q = new THREE.Matrix4();
function angles(plan, p, lid) {
  const wal = plan.wallet, th = wal ? 180 + (lid - 180) * ease(p, 0.42, 1) : 90 + (lid - 90) * ease(p, 0.68, 1), s = plan.sign;
  plan.low = !wal || th <= 90 ? 0 : th < 155 ? (th - 90) * 1.7 : Math.min(180, 110.5 + (th - 155) * 2.78); // 卡夾：封面開到 90° 之後，下片才跟著打開，不會撞到
  for (const h of plan.hinge) {
    if (!h?.d) continue;
    const w = (h.w = ease(p, ...h.win));
    // 封面打開 th 度時，窄邊跟著反方向轉，內牆才會一直貼著書背
    if (h.swing === 'cover' || h.swing === 'low') { h.w = 1 - (h.swing === 'low' ? plan.low : th) / 180; h.phi = h.angle * DEG * h.w; }
    else if (h.swing === 'front') h.phi = (h.angle - s * th) * DEG;
    else if (h.swing === 'ledge') h.phi = ((h.angle + s * 90) * w - s * (90 - th)) * DEG;
    else if (h.swing === 'tongue') { h.w = ease(1 - th / 50, 0, 1); h.phi = h.angle * DEG * (0.12 + 0.88 * h.w) * ease(p, 0.5, 0.7); }
    else h.phi = h.angle * DEG * w;
    // 蓋子快蓋好時插舌多彎一點、保持直直向下，才會從盒口裡面插進去
    if (h.swing === 'tuck' && w > 0) { const l = plan.hinge[h.lid], left = Math.abs(l.angle) * DEG * (1 - ease(p, ...l.win)); h.phi += Math.sign(h.angle) * w * Math.min(left, 0.6); }
    if (h.lock?.win) { // 前半截一直對著開口：根部掀開 θ 時，要多彎 θ / 2
      const k = h.lock, th = k.out * DEG * ease(p, k.win[0], k.win[1]) * (1 - ease(p, ...k.push)); h.phi -= s * th;
      if (k.tip >= 0) { const q = plan.hinge[k.tip]; q.lean = (s * th * ease(p, ...q.win)) / 2; }
    }
  }
  for (const h of plan.hinge) if (h?.lock?.root !== undefined) h.phi = h.angle * DEG * ease(p, ...h.win) + (h.lean || 0);
  // 牛奶盒的屋頂：斜面折 f 度時，側面三角形與角片剛好接得上的角度
  for (const { T, g, roof, D, r, free } of plan.gussets) {
    const [a, b, c] = [T, g, roof].map((i) => plan.hinge[i]); if (!a?.d || !b?.d || a.set || b.set || c.set) continue;
    const f = Math.abs(c.phi), q = Math.acos(Math.min(1, Math.max(-1, (2 * r - D * Math.sin(f)) / (2 * r * Math.cos(f))))); a.phi = q * s;
    if (free) { // 繞著三角形的斜邊轉
      const e = new THREE.Vector3(r * Math.sin(q), D / 2, r * Math.cos(q)).normalize(), off = (v) => v.addScaledVector(e, -v.dot(e)), flat = off(new THREE.Vector3(r * Math.sin(q), 0, r * Math.cos(q))), now = off(new THREE.Vector3(0, r * Math.sin(f), r * Math.cos(f)));
      b.phi = Math.atan2(now.dot(new THREE.Vector3(Math.cos(q), 0, -Math.sin(q))), now.dot(flat) / flat.length()) * s; continue;
    }
    // 角片繞著斜面的側邊轉：頂點相對於斜面平面的方向
    const n = r * Math.sin(q), z = r * Math.cos(q) * Math.sin(f) - (D / 2) * Math.cos(f), y = Math.abs(z);
    b.phi = f < 1e-3 ? plan.hinge.find((h) => h?.d && plan.ring.has(h.to))?.phi || 0 : (Math.PI - Math.atan2(y, n)) * s; // 還沒折之前跟著盒身的角
  }
  // 角片：斜折線同時在兩片上，由兩面牆目前的角度解出它的方向；牆都立好之後，兩片一起倒向其中一面牆
  const T = new THREE.Matrix4(), rot = (v, k, a) => v.clone().applyMatrix4(T.makeRotationAxis(k, a));
  for (const b of plan.webs) {
    const { A, B, P, Q: O, dg } = b, e1 = rot(b.e1, P.k, P.phi), e2 = rot(b.e2, O.k, O.phi), c1 = dg.dot(b.e1), c2 = dg.dot(b.e2), g = e1.dot(e2), n = e1.clone().cross(e2), q = 1 - g * g;
    let v;
    if (q > 1e-5) { v = e1.clone().multiplyScalar((c1 - c2 * g) / q).addScaledVector(e2, (c2 - c1 * g) / q); const r = Math.sqrt(Math.max(0, 1 - v.lengthSq())); n.normalize().multiplyScalar(r); if (n.dot(b.m) < 0) n.negate(); v.add(n); } else v = e1.clone().multiplyScalar(c1).addScaledVector(b.m, Math.sqrt(1 - c1 * c1));
    if (A.w > 0) { const u = e1, f = v.clone().addScaledVector(u, -v.dot(u)), to = b.along.clone().addScaledVector(u, -b.along.dot(u)), a = Math.atan2(u.dot(f.clone().cross(to)), f.dot(to)); v = rot(v, u, a * A.w); }
    for (const [h, w] of [[A, P], [B, O]]) {
      const z = rot(v, w.k, -w.phi), x = dg.clone().addScaledVector(h.k, -dg.dot(h.k)), y = z.addScaledVector(h.k, -z.dot(h.k));
      let a = Math.atan2(h.k.dot(x.clone().cross(y)), x.dot(y)) * plan.sign; if (a < -Math.PI / 2) a += 2 * Math.PI;
      h.phi = a * plan.sign;
    }
  }
}
function place(plan, p, lid = 0) {
  const M = [];
  angles(plan, p, lid);
  for (const i of plan.order) {
    const h = plan.hinge[i];
    if (!h) { M[i] = new THREE.Matrix4(); continue; }
    if (!h.d) { M[i] = M[h.from]; h.phi = 0; continue; }
    const { w, phi } = h, len = 2 * h.trim, r = Math.abs(phi) < 1e-4 ? 0 : len / phi;
    const along = r ? r * Math.sin(phi) : len, down = r ? r * (1 - Math.cos(phi)) : 0;
    h.go = h.T.clone().multiplyScalar(w * w); // 相疊的紙讓開的距離，快折好時才出現
    const E = h.p.clone().addScaledVector(h.d, along - h.trim).add(h.go); E.z -= down;
    const o = h.p.clone().addScaledVector(h.d, h.trim).applyMatrix4(R.makeRotationAxis(h.k, phi));
    M[i] = M[h.from].clone().multiply(Q.makeTranslation(E.sub(o)).multiply(R));
  }
  return M;
}

/* ---------- 相疊的片讓開一層紙 ---------- */

// 折好之後同一個平面上重疊的兩片（膠邊與背面、防塵翼與蓋子、信封的翼片），小的往裡面收一層紙，才不會互相穿插
function stackUp(plan) {
  const { S: { cells }, hinge, faces, up, t, flat } = plan, gap = t + Math.max(0.05, t * 0.08), n = cells.length;
  const isUp = (a, b) => { for (let i = b; up[i]; i = up[i].from) if (up[i].from === a) return true; return false; };
  const probe = faces.map(({ tri, xy }) => tri.flatMap((f) => { const [a, b, c] = f.map((k) => xy[k]), m = new THREE.Vector2((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3); return Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) < 0.5 ? [] : [m, ...[a, b, c].map((v) => v.clone().lerp(m, 0.12)), ...[[a, b], [b, c], [c, a]].map(([u, v]) => u.clone().add(v).multiplyScalar(0.5).lerp(m, 0.2))]; }));
  const ring = faces.map(({ loops, xy }) => loops.map((l) => l.map((k) => [xy[k].x, xy[k].y])));
  const v = new THREE.Vector3(), nor = (M) => new THREE.Vector3(M.elements[8], M.elements[9], M.elements[10]);
  const hits = (a, b, Ma, inv) => probe[a].some((q) => { v.set(q.x, q.y, 0).applyMatrix4(Ma).applyMatrix4(inv); return inRing(ring[b][0], v.x, v.y) && !ring[b].slice(1).some((r) => inRing(r, v.x, v.y)); });
  const touch = (a, b, M) => hits(a, b, M[a], M[b].clone().invert()) || hits(b, a, M[b], M[a].clone().invert());
  // 前後順序：信封依動作先後；其他小的在裡面
  const outer = (a, b) => { const A = hinge[a], B = hinge[b]; if (flat && A?.win && B?.win && A.win[0] !== B.win[0]) return A.win[0] > B.win[0] ? a : b; return cells[a].area > cells[b].area * 1.001 ? a : cells[b].area > cells[a].area * 1.001 ? b : A?.win && B?.win && Math.abs(A.win[0] - B.win[0]) > 0.01 ? (A.win[0] > B.win[0] ? a : b) : Math.min(a, b); }; // 一樣大的，後折的在外面
  for (let pass = 0; pass < Math.min(160, 4 * n + 20); pass++) {
    const M = place(plan, 1), N = M.map((m) => m && nor(m)); let moved = false;
    for (let a = 0; a < n && !moved; a++) for (let b = a + 1; b < n; b++) {
      if (plan.up[a]?.root !== undefined && plan.up[b]?.root !== undefined && plan.up[a].root !== plan.up[b].root) continue;
      if (Math.abs(N[a].dot(N[b])) < 0.999 || M[a] === M[b]) continue;
      const pa = new THREE.Vector3(probe[a][0]?.x || 0, probe[a][0]?.y || 0, 0).applyMatrix4(M[a]), pb = new THREE.Vector3(probe[b][0]?.x || 0, probe[b][0]?.y || 0, 0).applyMatrix4(M[b]);
      const tip = faces[a].tip || faces[b].tip, mate = tip && (faces[a].tip?.with.has(b) || faces[b].tip?.with.has(a)); if (mate && faces[a].tip?.with.has(b) && faces[b].tip?.with.has(a)) continue; // 互相勾住的兩片在同一層
      if (Math.abs(pb.clone().sub(pa).dot(N[a])) > gap * (tip && !mate && !flat ? 1 + Math.max(faces[a].tip?.k || 0, faces[b].tip?.k || 0) : 1) * 0.96) continue;
      if (hinge[b]?.from === a || hinge[a]?.from === b) continue; // 相鄰的兩片由折角隔開
      if (!touch(a, b, M)) continue;
      const deep = (i, o) => { const l = plan.layer.get(i), k = plan.layer.get(o); return l && (o === l.wall || (k && k.wall === l.wall && k.at < l.at)); }, lay = deep(a, b) ? a : deep(b, a) ? b : -1; // 夾層裡的：裡面那一層往盒內讓
      const hem = plan.mouth?.has(a) !== plan.mouth?.has(b) ? (plan.mouth.has(a) ? a : b) : -1; // 紙袋口的翻摺先折好貼著袋身，之後才糊側邊：讓開的是膠邊
      const big = hem >= 0 ? hem : plan.above?.get(a) === b ? a : plan.above?.get(b) === a ? b : lay >= 0 ? a + b - lay : outer(a, b), small = big === a ? b : a, movable = (i) => !!hinge[i]?.d && Math.abs(hinge[i].angle) > 1;
      // 讓開的那一片：不能動到主面，也不能動到對方的上游
      const folded = Math.abs(hinge[big]?.angle || 0) > 135;
      let m = folded && lay < 0 && hem < 0 && movable(big) && !isUp(big, small) ? big : small; if (!movable(m) || isUp(m, m === big ? small : big)) m = m === big ? small : big;
      if (!movable(m)) continue;
      let own = m, far = false;
      if (flat && plan.hooks?.length && !mate) { // 口袋和扣上去的翼片夾在兩面封面中間：整面封面讓開
        const top = (i, k) => { while (up[i] && up[i].from !== k && !isUp(up[i].from, k)) i = up[i].from; return i; }; for (const [i, k] of [[m, m === a ? b : a], [m === a ? b : a, m]]) { const q = top(i, k); if (q !== i && movable(q) && cells[q].area > 0.5 * cells[k].area && cells[q].area > 2 * cells[i].area) { own = i; m = q; far = true; break; } }
      }
      const o = own === a ? b : a;
      const h = hinge[m], u = lay === m ? N[plan.layer.get(m).wall].clone().multiplyScalar(-plan.sign) : N[m].clone().multiplyScalar(Math.sign(h.angle) * (m === big || far ? 1 : -1)), have = (own === a ? pa.clone().sub(pb) : pb.clone().sub(pa)).dot(u); if (tip && Math.abs(have) > gap * 0.96 && have < 0) continue;
      const reachTo = (i, w) => (!flat && faces[i].tip && N[i].dot(u) * faces[i].tip.to * w > 0 ? faces[i].tip.k : 0), need = gap * (mate ? 1 : 1 + reachTo(o, 1) + reachTo(m, -1)) - have; // 鉤頭穿過去的那一側多留位置
      if (need < 0.005) continue;
      const inv = new THREE.Matrix3().setFromMatrix4(M[h.from]).transpose();
      h.T.add(u.multiplyScalar(need).applyMatrix3(inv));
      if (h.T.length() > 12 * t + 2) h.T.setLength(12 * t + 2);
      moved = true; break;
    }
    if (!moved) break;
  }
}

/* ---------- 網格 ---------- */

const STEPS = 7;
// 擺放：lie 主面朝上、down 主面朝下貼著桌面、stand 主面朝前立起來；turn 是先在展開圖上轉幾度。
// 攤平時一律外側朝上，折起來的過程才轉過去；刀模有好幾張時各自在原地轉，再一起落到桌面（z = 0）
// 主面翻到下面：最後的方向如果差了半圈，改成往前翻（繞左右軸），中途才不會整張在桌上打轉
function tipped(w, turn) {
  const a = turn - 360 * Math.round(turn / 360), far = Math.abs(a) > 90.5;
  return far ? new THREE.Euler(Math.PI * w, 0, (a - 180 * Math.sign(a)) * DEG * w) : new THREE.Euler(0, Math.PI * w, a * DEG * w);
}
function turnedBy(plan, p, { pose, turn = 0 }) { // 弧形折線的盒子整個一起轉
  const flip = pose === 'down', w = ease(p, 0, 0.45); if (flip || plan.side) turn += plan.lead;
  return new THREE.Matrix4().makeRotationFromEuler(flip ? tipped(w, turn) : new THREE.Euler(pose === 'stand' ? (Math.PI / 2) * w : 0, 0, turn * DEG * w));
}
function posed(plan, M, p, { pose, turn = 0 }) {
  const flip = pose === 'down' || ((plan.book || plan.wallet) && pose === 'stand'); // 書型盒立起來時封面朝前，主面（底）在後面
  if (flip || plan.side) turn += plan.lead;
  const w = ease(p, 0, 0.45), foot = plan.wallet && plan.hinge[plan.wallet.lowSpine]?.d,
    // 卡夾立起來打開：下片碰到桌面之後貼著桌面，底往後靠
    lean = pose === 'stand' && foot && foot.x * Math.sin(turn * DEG) + foot.y * Math.cos(turn * DEG) < -0.7 ? Math.max(0, plan.low - 90) * DEG : 0,
    rot = new THREE.Matrix4().makeRotationFromEuler(pose === 'down' ? tipped(w, turn) : new THREE.Euler(pose === 'stand' ? (Math.PI / 2 - lean) * w : 0, flip ? Math.PI * w : 0, turn * DEG * w)), v = new THREE.Vector3(), all = new THREE.Box3();
  for (const root of plan.roots) {
    const mine = plan.order.filter((i) => i === root || plan.up[i]?.root === root), flat = new THREE.Box2(), box = new THREE.Box3();
    for (const i of mine) for (const q of plan.faces[i].xy) flat.expandByPoint(q);
    const c = flat.getCenter(new THREE.Vector2()), P = new THREE.Matrix4().makeTranslation(c.x, c.y, 0).multiply(rot).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, 0)), seen = new Set();
    for (const i of mine) { if (!seen.has(M[i])) { M[i].premultiply(P); seen.add(M[i]); } for (const q of plan.faces[i].xy) for (const z of [-plan.t / 2, plan.t / 2]) box.expandByPoint(v.set(q.x, q.y, z).applyMatrix4(M[i])); }
    const o = box.getCenter(new THREE.Vector3()), to = new THREE.Matrix4().makeTranslation(c.x - o.x, c.y - o.y, -box.min.z); // 留在展開圖上原本的位置
    for (const m of seen) m.premultiply(to);
    all.union(box.applyMatrix4(to));
  }
  const o = all.getCenter(new THREE.Vector3()), to = new THREE.Matrix4().makeTranslation(-o.x, -o.y, 0);
  for (const m of new Set(M.filter(Boolean))) m.premultiply(to);
}
// p：0 攤平、1 折好。回傳 { group, still }；still 是沒有折起來、仍看得到壓痕的線段，由呼叫端畫上去
export function foldSheet(d, t, mats, p, how = {}) {
  const plan = planOf(d, t); if (plan.arch) return archSheet(plan, d, t, mats, p, turnedBy(plan, p, how), cellNear);
  if (p > 0.001 && p < 0.999 && !plan.smooth) { plan.smooth = true; untangle(plan, (q, v) => place(q, v, how.lid)); } // 要看折的過程時才排順序
  const { faces, hinge } = plan, M = place(plan, p, how.lid), g = new THREE.Group();
  posed(plan, M, p, how);
  const out = new Buf(), inn = new Buf(), low = new Buf(), rim = new Buf(), px = 1.5 / 2048, W = d.w, H = d.h, half = t / 2;
  const U = (x) => Math.min(1 - px, Math.max(px, x / W)), V = (y) => Math.min(1 - px, Math.max(px, 1 - y / H));
  const back = (h) => (h.d ? Math.min(h.room, Math.max(0, -h.go.dot(h.d))) : 0); // 這一側要多退的距離
  const spots = []; // 每一片頂點目前的展開圖座標
  const Z = new THREE.Vector3(0, 0, 1), v3 = new THREE.Vector3();
  faces.forEach((f, i) => {
    if (plan.gone.has(i)) { spots[i] = f.vs.map((v) => [v.x, v.y]); return; }
    const m = M[i], up = Z.clone().transformDirection(m), dn = up.clone().negate();
    const pos = (spots[i] = f.vs.map((v) => { let { x, y } = v; for (const [h, a, b] of v.c) { const s = h.trim + (h.from === i ? back(h) : 0); x += a * s; y += b * s; } return [x, y]; }));
    const lift = f.tip ? f.tip.to * f.tip.k * (t + Math.max(0.05, t * 0.08)) * f.tip.chain.reduce((n, k) => n * hinge[k].w, 1) ** 2 : 0;
    const at = (k, z) => v3.set(pos[k][0] - W / 2, H / 2 - pos[k][1], z + (lift ? lift * f.lift[k] : 0)).applyMatrix4(m).clone();
    // 立起來的片內側要把深度往後推（見 pushBack）；和主面平行的不推，否則會被推到桌面的陰影後面
    const into = Math.abs(up.dot(v3.set(0, 0, 1).transformDirection(M[plan.up[i]?.root ?? i]))) > 0.94 ? low : inn, a0 = out.k, b0 = into.k;
    pos.forEach(([x, y], k) => { out.v(at(k, half), up, U(x), V(y)); into.v(at(k, -half), dn, 1 - U(x), V(y)); });
    for (const [a, b, c] of f.tri) { out.i.push(a0 + a, a0 + b, a0 + c); into.i.push(b0 + a, b0 + c, b0 + b); }
    for (const [a, b] of f.walls) {
      const dx = pos[b][0] - pos[a][0], dy = pos[b][1] - pos[a][1], l = Math.hypot(dx, dy); if (l < 1e-4) continue;
      const n = v3.set(dy / l, dx / l, 0).transformDirection(m).clone(), ua = U(pos[a][0]), va = V(pos[a][1]), ub = U(pos[b][0]), vb = V(pos[b][1]);
      rim.quad(rim.v(at(a, half), n, ua, va), rim.v(at(b, half), n, ub, vb), rim.v(at(b, -half), n, ub, vb), rim.v(at(a, -half), n, ua, va));
    }
  });
  // 折角
  hinge.forEach((h, i) => {
    if (!h?.d) return;
    const m = M[h.from], phi = h.phi, len = 2 * h.trim, r = Math.abs(phi) < 1e-4 ? 0 : len / phi, dn = back(h), rest = h.go.clone().addScaledVector(h.d, dn), N = Math.abs(phi) < 0.02 ? 1 : STEPS;
    for (const run of h.join.runs) {
      const e = run.map((v) => { const a = faces[h.from].at.get(`${v},${i}`), b = faces[i].at.get(`${v},${i}`); return [spots[h.from][a], spots[i][b]]; });
      if (e.some(([a, b]) => !a || !b)) continue;
      const q = e.map((l) => l.map(([x, y]) => (x - W / 2 - h.p.x) * h.k.x + (H / 2 - y - h.p.y) * h.k.y));
      if (q[0][0] > q[1][0]) { q.reverse(); e.reverse(); }
      const row = (s, ds = 0, sink = 0) => {
        const al = phi * s, nn = new THREE.Vector3(0, 0, Math.cos(al)).addScaledVector(h.d, Math.sin(al)), tan = h.d.clone().multiplyScalar(Math.cos(al)); tan.z -= Math.sin(al);
        const c = h.p.clone().addScaledVector(h.d, (r ? r * Math.sin(al) : len * s) - h.trim - dn).addScaledVector(rest, s * s * (3 - 2 * s)).addScaledVector(tan, ds); c.z -= r ? r * (1 - Math.cos(al)) : 0;
        const w = nn.clone().transformDirection(m);
        return [0, 1].map((k) => { const mid = c.clone().addScaledVector(h.k, q[k][0] + (q[k][1] - q[k][0]) * s), x = e[k][0][0] + (e[k][1][0] - e[k][0][0]) * s, y = e[k][0][1] + (e[k][1][1] - e[k][0][1]) * s; return { o: mid.clone().addScaledVector(nn, half - sink).applyMatrix4(m), i: mid.addScaledVector(nn, sink - half).applyMatrix4(m), n: w, u: U(x), v: V(y) }; });
      };
      const rows = Array.from({ length: N + 1 }, (_, k) => row(k / N)), all = [row(0, -0.1, 0.012), ...rows, row(1, 0.1, 0.012)];
      let po, pi;
      for (const [a, b] of all) {
        const o = [out.v(a.o, a.n, a.u, a.v), out.v(b.o, b.n, b.u, b.v)], neg = a.n.clone().negate(), j = [inn.v(a.i, neg, 1 - a.u, a.v), inn.v(b.i, neg, 1 - b.u, b.v)];
        if (po) { out.quad(po[0], o[0], o[1], po[1]); inn.quad(pi[0], pi[1], j[1], j[0]); }
        po = o; pi = j;
      }
      const K = h.k.clone().transformDirection(m);
      [0, 1].forEach((k) => {
        const n = k ? K : K.clone().negate(); let was;
        for (const rw of rows) { const c = rw[k], now = [rim.v(c.o, n, c.u, c.v), rim.v(c.i, n, c.u, c.v)]; if (was) { if (k) rim.quad(was[0], was[1], now[1], now[0]); else rim.quad(was[0], now[0], now[1], was[1]); } was = now; }
      });
    }
  });
  const put = (b, mat) => { const q = new THREE.Mesh(b.geo(), mat); g.add(q); return q; };
  put(out, mats.out); put(low, mats.in); if (inn.k) pushBack(put(inn, mats.in)); put(rim, mats.edge);
  // 沒有折起來的折線還是看得到壓痕：照所在的那一片放上去
  const still = [], bent = hinge.filter((h) => h?.d && Math.abs(h.phi) > 0.03);
  for (const [x1, y1, x2, y2] of d.folds) {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1;
    // 只要這條線上有任何一段折起來了，就把那一段去掉
    let parts = [[0, l]];
    const ux = (x2 - x1) / l, uy = (y2 - y1) / l;
    for (const h of bent) {
      const f = ([x, y]) => [(x - x1) * ux + (y - y1) * uy, Math.abs((x - x1) * uy - (y - y1) * ux)], a = f(h.join.p), b = f(h.join.q);
      if (a[1] > 0.6 || b[1] > 0.6) continue;
      const lo = Math.min(a[0], b[0]) - 0.5, hi = Math.max(a[0], b[0]) + 0.5;
      parts = parts.flatMap(([s, e]) => (hi <= s || lo >= e ? [[s, e]] : [[s, lo], [hi, e]].filter(([p2, q2]) => q2 - p2 > 1)));
    }
    // 剩下的依所在的片分段：一條線常常跨過好幾片，每一段跟著自己那一片動
    const f = ([x, y]) => [(x - x1) * ux + (y - y1) * uy, Math.abs((x - x1) * uy - (y - y1) * ux)], stops = plan.S.joins.flatMap((j) => (j.kind === 'fold' ? [f(j.p), f(j.q)].filter((q) => q[1] < 0.6).map((q) => q[0]) : []));
    parts = parts.flatMap(([s, e]) => { const l = [s, ...stops.filter((v) => v > s + 1 && v < e - 1).sort((a, b) => a - b), e]; return l.slice(1).flatMap((v, k) => (v - l[k] > 0.3 ? [[l[k], v]] : [])); });
    for (const [s, e] of parts) still.push({ line: [x1 + ux * s, y1 + uy * s, x1 + ux * e, y1 + uy * e], m: M[cellNear(plan, x1 + (ux * (s + e)) / 2, y1 + (uy * (s + e)) / 2)] });
  }
  return { group: g, still, M };
}
function cellNear(plan, x, y) {
  const { cells } = plan.S;
  for (const [dx, dy] of [[0.4, 0.3], [-0.4, -0.3], [0.3, -0.4], [-0.3, 0.4]]) { const i = cells.findIndex((c) => inRing(c.pts, x + dx, y + dy)); if (i >= 0) return i; }
  return plan.base;
}
