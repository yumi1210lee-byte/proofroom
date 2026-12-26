// 匯入刀模時一條一條改線的用途。改過的只記位置與用途 { cut, fold, none }（檔案座標，mm），
// 不記是哪個物件：改了整組顏色的用途、重新判斷之後，改過的地方仍然算數。
import { Net, TOL } from './net.js';

const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const C = 8; // 找附近的線用的格子（mm）
export const noEdits = () => ({ cut: [], fold: [], none: [] });
export const countEdits = (e) => (e ? e.cut.length + e.fold.length + e.none.length : 0);

function gridOf(segs) {
  const m = new Map();
  for (const s of segs) for (const k of cellsOn(s, 0.6)) { if (m.has(k)) m.get(k).push(s); else m.set(k, [s]); }
  return m;
}
function cellsOn(s, pad = 0) { // 線段經過的格子
  const n = Math.max(1, Math.ceil(len(s) / C)), out = new Set();
  for (let i = 0; i < n; i++) {
    const at = (t) => [s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t], [a, b] = at(i / n), [c, d] = at((i + 1) / n);
    for (let p = Math.floor((Math.min(a, c) - pad) / C); p <= Math.floor((Math.max(a, c) + pad) / C); p++) for (let q = Math.floor((Math.min(b, d) - pad) / C); q <= Math.floor((Math.max(b, d) + pad) / C); q++) out.add(p * 1e5 + q);
  }
  return out;
}
// base 裡和 off 疊在一起的部分拿掉；只碰到一部分的，留下沒碰到的兩截
export function without(base, off, tol = 0.25) {
  if (!off.length || !base.length) return base;
  const grid = gridOf(off), out = [];
  for (const s of base) {
    const L = len(s); if (L < 1e-6) continue;
    const u = (s[2] - s[0]) / L, v = (s[3] - s[1]) / L, near = new Set(), hit = [];
    for (const k of cellsOn(s)) for (const o of grid.get(k) || []) near.add(o);
    for (const o of near) {
      const l = len(o); if (l < 1e-6 || Math.abs((o[2] - o[0]) * u + (o[3] - o[1]) * v) < 0.9 * l) continue; // 交叉而過的不算
      if (Math.max(Math.abs((o[0] - s[0]) * v - (o[1] - s[1]) * u), Math.abs((o[2] - s[0]) * v - (o[3] - s[1]) * u)) > tol && !hugs(s, o, tol)) continue;
      const t = [(o[0] - s[0]) * u + (o[1] - s[1]) * v, (o[2] - s[0]) * u + (o[3] - s[1]) * v].sort((a, b) => a - b);
      if (t[1] > 0.02 && t[0] < L - 0.02) hit.push([Math.max(0, t[0] - 0.05), Math.min(L, t[1] + 0.05)]);
    }
    if (!hit.length) { out.push(s); continue; }
    hit.sort((a, b) => a[0] - b[0]);
    let at = 0; const keep = (a, b) => { if (b - a > 0.3) out.push([s[0] + u * a, s[1] + v * a, s[0] + u * b, s[1] + v * b, ...s.slice(4)]); };
    for (const [a, b] of hit) { keep(at, a); at = Math.max(at, b); }
    keep(at, L);
  }
  return out;
}
// 短的那一段整個貼著長的那一段（長線的端點離得遠，不能只看端點）
function hugs(s, o, tol) {
  const L = len(o), u = (o[2] - o[0]) / L, v = (o[3] - o[1]) / L;
  return [[s[0], s[1]], [s[2], s[3]]].every(([x, y]) => Math.abs((x - o[0]) * v - (y - o[1]) * u) <= tol);
}
// 這幾段線改成 role；同一個位置之前改過的以這次為準
export function setRole(edits, role, segs) {
  const e = Object.fromEntries(Object.entries(edits || noEdits()).map(([k, l]) => [k, without(l, segs)]));
  e[role] = [...e[role], ...segs.map((s) => s.slice(0, 4))];
  return e;
}
export function applyEdits(cut, fold, edits) {
  const all = [...edits.cut, ...edits.fold, ...edits.none];
  return [[...without(cut, all), ...edits.cut], [...without(fold, all), ...edits.fold]];
}

// 畫面上可以點的每一段：從轉角或接點到下一個轉角或接點。wall：目前的刀線與折線；rest：檔案裡其他的線
// 回傳 [{ role, segs, box, len, straight, tiny }]
export function piecesOf(wall, rest, tol = TOL) {
  const other = without(rest, [...wall.cut, ...wall.fold], 0.45), net = new Net(tol).add([...wall.cut.map((s) => [...s.slice(0, 4), 1]), ...wall.fold.map((s) => [...s.slice(0, 4), 3]), ...(other.length > 9000 ? [] : other).map((s) => [...s.slice(0, 4), 5])]);
  const star = net.star(), { x, y } = net, used = new Set(), out = [], far = (e, v) => (e.a === v ? e.b : e.a), L = (e) => Math.hypot(x[e.a] - x[e.b], y[e.a] - y[e.b]);
  const next = (e, v) => { // 從 e 走到 v 之後，還是同一條線的下一段
    const l = star.get(v).filter((q) => q !== e && (e.kind === 5 || q.kind !== 5)); if (l.length !== 1 || used.has(l[0]) || l[0].kind !== e.kind) return null;
    const q = l[0], a = far(e, v), b = far(q, v), m = L(e), n = L(q), dot = ((x[v] - x[a]) * (x[b] - x[v]) + (y[v] - y[a]) * (y[b] - y[v])) / (m * n || 1);
    return dot > (Math.max(m, n) > 8 ? 0.9998 : 0.9) || (Math.min(m, n) < 0.15 && dot > 0.3) ? q : null; // 直線接到圓角的地方也分開
  };
  for (const e0 of net.edges.values()) {
    if (used.has(e0)) continue; used.add(e0);
    const run = [e0]; let ends = [e0.a, e0.b];
    ends = ends.map((v0) => { let e = e0, v = v0, q; while ((q = next(e, v))) { used.add(q); run.push(q); e = q; v = far(q, v); } return v; });
    const segs = run.map((e) => [x[e.a], y[e.a], x[e.b], y[e.b]]), n = run.reduce((s, e) => s + L(e), 0), d = Math.hypot(x[ends[0]] - x[ends[1]], y[ends[0]] - y[ends[1]]);
    if (n < 0.02) continue;
    out.push({ ...(n < 0.4 ? { tiny: true } : {}), // 看不到的碎線：不能單獨點，框選時一起帶走
      role: { 1: 'cut', 3: 'fold', 5: 'none' }[e0.kind], segs, len: n, straight: d > n * 0.9995 && d > 1 ? [x[ends[0]], y[ends[0]], x[ends[1]], y[ends[1]]] : null, box: segs.reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]) });
  }
  return out;
}
// 同一直線上、用途相同、一路接著的（被其他線隔成好幾段的整條折線）
export function wholeLine(pieces, p) {
  if (!p.straight) return [p];
  const [a, b, c, d] = p.straight, n = Math.hypot(c - a, d - b), u = (c - a) / n, v = (d - b) / n, on = (x, y) => Math.abs((x - a) * v - (y - b) * u) < 0.3, T = (q) => [(q[0] - a) * u + (q[1] - b) * v, (q[2] - a) * u + (q[3] - b) * v].sort((e, f) => e - f);
  const l = pieces.filter((q) => q !== p && q.role === p.role && q.straight && on(q.straight[0], q.straight[1]) && on(q.straight[2], q.straight[3])).map((q) => [q, T(q.straight)]), out = [p];
  let [lo, hi] = [0, n], more = true;
  while (more) { more = false; for (const q of l) if (!out.includes(q[0]) && q[1][0] < hi + 1.5 && q[1][1] > lo - 1.5) { out.push(q[0]); lo = Math.min(lo, q[1][0]); hi = Math.max(hi, q[1][1]); more = true; } }
  return out;
}
export function distTo(p, x, y) {
  let d = 1e9;
  for (const s of p.segs) { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))); d = Math.min(d, Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy)); }
  return d;
}
