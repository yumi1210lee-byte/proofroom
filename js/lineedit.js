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
      if (t[1] > 0.02 && t[0] < L - 0.02) hit.push([Math.max(0, t[0]), Math.min(L, t[1])]); // 剩下的要剛好接在切開的地方，差一點點會把相鄰的線拉歪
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
// 回傳 [{ role, segs, box, len, ends, straight, tiny }]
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
      role: { 1: 'cut', 3: 'fold', 5: 'none' }[e0.kind], segs, len: n, ends: ends.map((v) => [x[v], y[v]]), straight: d > n * 0.9995 && d > 1 ? [x[ends[0]], y[ends[0]], x[ends[1]], y[ends[1]]] : null, box: segs.reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]) });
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
// 補一條線時，點的位置對齊到哪裡。r：吸附的距離（mm）；from：起點（畫終點時）
// 先找轉角與線的端點，再對齊水平、垂直（碰到線就停在線上），最後才是最近的線
export function snapTo(pieces, x, y, r, from = null, fromSoft = false) {
  const near = (p, d = r) => x > p.box[0] - d && x < p.box[2] + d && y > p.box[1] - d && y < p.box[3] + d, far = (a, b) => !from || Math.hypot(a - from[0], b - from[1]) > 1;
  let best = r * 1.8, hit = null, soft = false; // soft：對齊到圓頭，可以順著另一端拉正
  // 和起點差一點點就水平、垂直的，多半是點歪了：剛好對齊的優先
  const skew = (a, b) => { if (!from) return 0; const u = Math.abs(a - from[0]), v = Math.abs(b - from[1]), m = Math.min(u, v); return m < 0.05 ? -r * 0.4 : m < Math.max(u, v) * 0.07 ? r * 0.5 : 0; };
  for (const [a, b, s] of spots(pieces)) { const n = Math.hypot(a - x, b - y), d = n + skew(a, b) + (s ? r * 0.3 : 0); if (n < r && d < best && far(a, b)) { best = d; hit = [a, b]; soft = s; } }
  if (hit) { if (soft && from) { if (!fromSoft) level(hit, from); } return { at: hit, on: 'end', soft, axis: from ? axisOf(from, hit) : '' }; }
  if (from) {
    const dx = Math.abs(x - from[0]), dy = Math.abs(y - from[1]), k = dy < dx * 0.07 ? 0 : dx < dy * 0.07 ? 1 : -1; // k：沿著哪個方向走
    if (k >= 0) {
      const o = 1 - k, c = [x, y], line = from[o]; best = r * 1.4;
      for (const p of pieces) if (!p.tiny && near(p, r * 2)) for (const s of p.segs) { const a = s[o] - line, b = s[o + 2] - line; if (a * b > 0 || Math.abs(a - b) < 1e-6) continue; const v = s[k] + ((s[k + 2] - s[k]) * a) / (a - b), d = Math.abs(v - c[k]) + (p.role === 'none' ? r * 0.4 : 0); if (d < best) { best = d; hit = v; } }
      const at = [0, 0]; at[o] = line; at[k] = hit ?? c[k]; return { at, on: hit === null ? '' : 'line', axis: k ? 'v' : 'h' };
    }
  }
  best = r;
  for (const p of pieces) if (!p.tiny && near(p)) for (const s of p.segs) { const dx = s[2] - s[0], dy = s[3] - s[1], t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy || 1))), a = s[0] + t * dx, b = s[1] + t * dy, d = Math.hypot(x - a, y - b) + (p.role === 'none' ? r * 0.4 : 0); if (d < best && far(a, b)) { best = d; hit = [a, b]; } }
  return { at: hit || [x, y], on: hit ? 'line' : '', axis: from ? axisOf(from, hit || [x, y]) : '' };
}
// 可以對齊的點 [x, y, soft]：線的端點與轉角；圓弧中間的接點、圓頭最突出的那一點是 soft（可以順著另一端拉正）
const known = new WeakMap();
function spots(pieces) {
  if (known.has(pieces)) return known.get(pieces);
  const all = [], out = [];
  for (const p of pieces) if (!p.tiny && p.role !== 'none') {
    for (const [a, b] of p.ends) {
      const s = p.segs.reduce((m, q) => { const d = Math.min(Math.hypot(q[0] - a, q[1] - b), Math.hypot(q[2] - a, q[3] - b)); return d < m[0] ? [d, q] : m; }, [Infinity, null])[1];
      const [u, v] = Math.hypot(s[0] - a, s[1] - b) < Math.hypot(s[2] - a, s[3] - b) ? [s[2] - s[0], s[3] - s[1]] : [s[0] - s[2], s[1] - s[3]], l = Math.hypot(u, v) || 1;
      all.push([a, b, u / l, v / l, l]);
    }
    if (!p.straight) for (const k of [0, 1]) for (const g of [1, -1]) { const q = p.segs.flatMap((s) => [[s[0], s[1]], [s[2], s[3]]]).reduce((m, t) => (t[k] * g > m[k] * g + 1e-3 ? t : m)); out.push([q[0], q[1], true]); }
  }
  for (const [a, b, u, v, l] of all) { const mate = all.filter((q) => Math.abs(q[0] - a) < 0.3 && Math.abs(q[1] - b) < 0.3 && (q[2] !== u || q[3] !== v)); out.push([a, b, mate.length > 0 && mate.every((q) => q[2] * u + q[3] * v < (Math.min(l, q[4]) < 4 ? -0.6 : -0.98))]); }
  known.set(pieces, out); return out;
}
// 只差一點點就水平、垂直時，把 a 移到和 b 對齊；both：兩端都可以動，取中間
export function level(a, b, both = false) { const u = Math.abs(a[0] - b[0]), v = Math.abs(a[1] - b[1]), k = v < u * 0.07 && v < 2.5 ? 1 : u < v * 0.07 && u < 2.5 ? 0 : -1; if (k >= 0) { const m = both ? (a[k] + b[k]) / 2 : b[k]; a[k] = m; if (both) b[k] = m; } }
const axisOf = (a, b) => (Math.abs(a[1] - b[1]) < 0.05 ? 'h' : Math.abs(a[0] - b[0]) < 0.05 ? 'v' : '');
