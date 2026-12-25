// 自訂刀模：讀取使用者的刀模檔（PDF、AI、SVG），把刀線接成封閉的外形與開孔，折線切齊在紙張裡面，變成可以放圖稿的展開圖。
// 線條怎麼分組、哪一組是刀線由 diecheck.js 判斷，使用者可以改（介面在 diedialog.js）。
// 這裡的座標：讀檔時是 mm、y 朝下；存進設定的尺寸 dims 是純數字陣列，所以自動保存、復原與專案檔都不必另外處理
import * as THREE from 'three';
import { openFile, MM } from './preflight.js';
import { aiToPdf } from './aifile.js';
import { openPdfData, loadArt } from './artwork.js';
import { findDie, groupKey } from './diecheck.js';

/* ---------- 線段網路：吸附端點、在交點切開、找出封閉的面 ---------- */

const TOL = 0.12; // 距離小於這個值的點視為同一點（mm）
const CELL = 2;

class Net {
  constructor(tol = TOL) { this.tol = tol; this.x = []; this.y = []; this.grid = new Map(); this.edges = new Map(); }
  near(x, y, r, f) {
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) for (let j = Math.floor((y - r) / CELL); j <= Math.floor((y + r) / CELL); j++) for (const v of this.grid.get(i * 1e5 + j) || []) f(v);
  }
  at(x, y) {
    let best = -1, d = this.tol;
    this.near(x, y, d, (v) => { const q = Math.hypot(this.x[v] - x, this.y[v] - y); if (q < d) { d = q; best = v; } });
    if (best >= 0) return best;
    const id = this.x.push(x) - 1, k = Math.floor(x / CELL) * 1e5 + Math.floor(y / CELL);
    this.y.push(y);
    if (this.grid.has(k)) this.grid.get(k).push(id); else this.grid.set(k, [id]);
    return id;
  }
  link(a, b, kind) { if (a === b) return; const k = a < b ? `${a},${b}` : `${b},${a}`, was = this.edges.get(k); if (!was || kind < was.kind) this.edges.set(k, { a: Math.min(a, b), b: Math.max(a, b), kind }); }
  // segs：[x1, y1, x2, y2, kind]。同一段有兩種用途時，數字小的優先
  add(segs) {
    const S = segs.map((s) => ({ a: this.at(s[0], s[1]), b: this.at(s[2], s[3]), kind: s[4] || 1 })).filter((s) => s.a !== s.b), { x, y } = this;
    // 交叉點
    const G = new Map(), C = 12, seen = new Set();
    S.forEach((s, i) => {
      const n = Math.max(1, Math.ceil(Math.hypot(x[s.b] - x[s.a], y[s.b] - y[s.a]) / C)), put = new Set();
      for (let k = 0; k < n; k++) { // 沿線分段放進格子，長斜線才不會佔滿整張
        const x1 = x[s.a] + ((x[s.b] - x[s.a]) * k) / n, y1 = y[s.a] + ((y[s.b] - y[s.a]) * k) / n, x2 = x[s.a] + ((x[s.b] - x[s.a]) * (k + 1)) / n, y2 = y[s.a] + ((y[s.b] - y[s.a]) * (k + 1)) / n;
        for (let p = Math.floor(Math.min(x1, x2) / C); p <= Math.floor(Math.max(x1, x2) / C); p++) for (let q = Math.floor(Math.min(y1, y2) / C); q <= Math.floor(Math.max(y1, y2) / C); q++) put.add(p * 1e5 + q);
      }
      for (const k of put) { if (G.has(k)) G.get(k).push(i); else G.set(k, [i]); }
    });
    for (const l of G.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const s = S[l[i]], t = S[l[j]];
      if (s.a === t.a || s.a === t.b || s.b === t.a || s.b === t.b) continue;
      const key = l[i] * 1e6 + l[j]; if (l.length > 1 && seen.has(key)) continue; seen.add(key);
      const dx = x[s.b] - x[s.a], dy = y[s.b] - y[s.a], ex = x[t.b] - x[t.a], ey = y[t.b] - y[t.a], D = dx * ey - dy * ex;
      if (Math.abs(D) < 1e-9) continue;
      const u = ((x[t.a] - x[s.a]) * ey - (y[t.a] - y[s.a]) * ex) / D, v = ((x[t.a] - x[s.a]) * dy - (y[t.a] - y[s.a]) * dx) / D;
      if (u > 0 && u < 1 && v > 0 && v < 1) this.at(x[s.a] + dx * u, y[s.a] + dy * u);
    }
    // 每一段在碰到的點上切開
    for (const s of S) {
      const dx = x[s.b] - x[s.a], dy = y[s.b] - y[s.a], L = Math.hypot(dx, dy), on = new Map([[s.a, 0], [s.b, 1]]);
      for (let k = 0, n = Math.ceil(L / CELL); k <= n; k++) this.near(x[s.a] + (dx * k) / n, y[s.a] + (dy * k) / n, CELL / 2 + this.tol, (v) => {
        const t = ((x[v] - x[s.a]) * dx + (y[v] - y[s.a]) * dy) / (L * L);
        if (t > 0 && t < 1 && Math.abs((x[v] - x[s.a]) * dy - (y[v] - y[s.a]) * dx) / L < this.tol) on.set(v, t);
      });
      const l = [...on].sort((p, q) => p[1] - q[1]);
      for (let i = 1; i < l.length; i++) this.link(l[i - 1][0], l[i][0], s.kind);
    }
    return this;
  }
  star() {
    const m = new Map(), put = (v, e) => (m.has(v) ? m.get(v).push(e) : m.set(v, [e]));
    for (const e of this.edges.values()) { put(e.a, e); put(e.b, e); }
    return m;
  }
  ends() { return [...this.star()].filter(([, l]) => l.length === 1).map(([v]) => v); }
  // 拿掉沒有接成一圈的線，回傳拿掉的
  prune() {
    const m = this.star(), out = [], q = [...m].filter(([, l]) => l.length === 1).map(([v]) => v), key = (e) => `${e.a},${e.b}`;
    while (q.length) {
      const v = q.pop(), l = m.get(v); if (l.length !== 1) continue;
      const e = l[0], o = e.a === v ? e.b : e.a, r = m.get(o);
      this.edges.delete(key(e)); out.push(e); m.set(v, []); r.splice(r.indexOf(e), 1);
      if (r.length === 1) q.push(o);
    }
    return out;
  }
  // 沿著線走出每一個面。面積為正的是封閉的面，為負的是每一群線的外圍
  faces() {
    const { x, y } = this, m = new Map();
    for (const [v, l] of this.star()) m.set(v, l.map((e) => (e.a === v ? e.b : e.a)).sort((p, q) => Math.atan2(y[p] - y[v], x[p] - x[v]) - Math.atan2(y[q] - y[v], x[q] - x[v])));
    const pos = new Map(); for (const [v, l] of m) l.forEach((o, i) => pos.set(v * 1e6 + o, i));
    const face = new Map(), out = [];
    for (const [v, l] of m) for (const o of l) {
      if (face.has(v * 1e6 + o)) continue;
      const ring = []; let a = v, b = o, A = 0;
      while (!face.has(a * 1e6 + b)) {
        face.set(a * 1e6 + b, out.length); ring.push(a); A += x[a] * y[b] - x[b] * y[a];
        const lb = m.get(b), i = pos.get(b * 1e6 + a), c = lb[(i - 1 + lb.length) % lb.length];
        a = b; b = c;
      }
      out.push({ ring, area: A / 2 });
    }
    // 兩側是同一個面的線（只連著兩圈的橋）
    const bridge = [...this.edges.values()].filter((e) => face.get(e.a * 1e6 + e.b) === face.get(e.b * 1e6 + e.a));
    return { list: out, bridge };
  }
  points(ring) { return ring.map((v) => [this.x[v], this.y[v]]); }
}

/* ---------- 多邊形小工具 ---------- */

export const inRing = (r, x, y) => { let n = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < r[j][0] + ((y - r[j][1]) / (r[i][1] - r[j][1])) * (r[i][0] - r[j][0])) n = !n; return n; };
const bboxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);
const areaOf = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
// 環裡面的一點：取一個轉角往內一點點
function innerPoint(r) {
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.3) continue;
    for (const s of [1, -1]) { const x = (a[0] + b[0]) / 2 - (s * (b[1] - a[1]) * 0.05) / l, y = (a[1] + b[1]) / 2 + (s * (b[0] - a[0]) * 0.05) / l; if (inRing(r, x, y)) return [x, y]; }
  }
  return r[0];
}
// 去掉幾乎在同一直線上的點（曲線切得比需要的細）
function thinOut(r, tol = 0.025) {
  const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
  const dp = (l) => { // 不用遞迴，點很多時才不會爆掉
    const keep = new Uint8Array(l.length), st = [[0, l.length - 1]]; keep[0] = keep[l.length - 1] = 1;
    while (st.length) { const [a, b] = st.pop(); let k = -1, d = tol; for (let i = a + 1; i < b; i++) { const q = seg(l[i], l[a], l[b]); if (q > d) { d = q; k = i; } } if (k > 0) { keep[k] = 1; st.push([a, k], [k, b]); } }
    return l.filter((_, i) => keep[i]);
  };
  if (r.length < 4) return r;
  const far = r.reduce((b, p, i) => { const d = Math.hypot(p[0] - r[0][0], p[1] - r[0][1]); return d > b[0] ? [d, i] : b; }, [0, 1])[1];
  return [...dp(r.slice(0, far + 1)).slice(0, -1), ...dp([...r.slice(far), r[0]]).slice(0, -1)];
}
// 同一直線上、間隔很小的線段接起來（有些檔案的虛線是一小段一小段畫的）
function joinDashes(segs, gap = 4) {
  const m = new Map(), out = [];
  for (const s of segs) {
    const l = Math.hypot(s[2] - s[0], s[3] - s[1]); if (l < 0.05) continue;
    let a = Math.atan2(s[3] - s[1], s[2] - s[0]); if (a < -1e-3) a += Math.PI; if (a > Math.PI - 1e-3) a -= Math.PI;
    const ux = Math.cos(a), uy = Math.sin(a), d = s[0] * -uy + s[1] * ux, t = [s[0] * ux + s[1] * uy, s[2] * ux + s[3] * uy].sort((p, q) => p - q);
    let g = null;
    const ka = Math.round(a / 0.01);
    for (const i of [0, -1, 1]) for (const j of [0, -1, 1]) g ||= m.get(`${ka + i},${Math.round(d / 0.3) + j}`)?.find((q) => Math.abs(q.a - a) < 0.004 && Math.abs(q.d - d) < 0.12);
    if (!g) { g = { a, d, ux, uy, l: [] }; const k = `${ka},${Math.round(d / 0.3)}`; if (m.has(k)) m.get(k).push(g); else m.set(k, [g]); }
    g.l.push(t);
  }
  for (const g of [...m.values()].flat()) {
    g.l.sort((p, q) => p[0] - q[0]);
    let run = null; const P = (t) => [t * g.ux - g.d * g.uy, t * g.uy + g.d * g.ux], end = () => { if (run) out.push([...P(run[0]), ...P(run[1])]); };
    for (const t of g.l) { if (run && t[0] - run[1] < gap) run[1] = Math.max(run[1], t[1]); else { end(); run = t.slice(); } }
    end();
  }
  return out;
}

/* ---------- 線段 → 外形、開孔、折線 ---------- */

const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const round = (v) => Math.round(v * 100) / 100;

// 回傳 { ok, rings, holes, folds, slits, panels, w, h, box, gaps（已接起來的缺口）, loose（接不起來的端點；外形完整時只列紙張外面的）, byFold }
// tol：外框化的線（一條線變成兩條邊）要用比較大的吸附距離，兩條邊才會合回一條
export function shapeOf(cut, fold, tol = TOL) {
  const base = { ok: false, rings: [], holes: [], folds: [], slits: [], panels: [], w: 0, h: 0, box: null, gaps: [], loose: [] };
  if (!cut.length) return base;
  const all = cut.reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);
  let r = loopsOf(cut, fold, all, tol);
  // 有些刀模把黏合邊或撕線畫成折線，只靠刀線圍不起來，加上折線再試一次
  if (!r.ok && fold.length) { const q = loopsOf([...cut, ...fold.map((s) => [...s, 3])], fold, all, tol); if (q.ok) r = { ...q, byFold: true }; }
  const box = r.ok ? bboxOf(r.rings.flat()) : all, [x0, y0] = box, mv = (l) => l.map(([x, y]) => [x - x0, y - y0]), ms = (s) => [s[0] - x0, s[1] - y0, s[2] - x0, s[3] - y0];
  const out = { ...base, ...r, box, w: box[2] - box[0], h: box[3] - box[1], gaps: mv(r.gaps), loose: mv(r.loose) };
  if (!r.ok) return out;
  out.rings = r.rings.map((q) => mv(thinOut(q)));
  out.holes = r.holes.map((h) => ({ of: h.of, ring: mv(thinOut(h.ring)) }));
  Object.assign(out, foldsOf(out, r.slits.map(ms), fold.map(ms), tol));
  return out;
}

function loopsOf(cut, fold, all, tol) {
  const net = new Net(tol).add(cut), { x, y } = net, gaps = [];
  // 端點差一點沒接上的（不到 1.5 mm）先接起來，記下位置提醒使用者
  const ends = net.ends(), used = new Set(), pairs = [];
  for (const a of ends) net.near(x[a], y[a], 1.5, (b) => { if (b > a && ends.includes(b)) { const d = Math.hypot(x[a] - x[b], y[a] - y[b]); if (d < 1.5) pairs.push([d, a, b]); } });
  for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) if (!used.has(a) && !used.has(b) && !net.edges.has(`${a},${b}`)) { used.add(a); used.add(b); net.link(a, b, 1); gaps.push([(x[a] + x[b]) / 2, (y[a] + y[b]) / 2]); }
  for (const a of ends) { // 端點停在別條線旁邊（0.6 mm 以內）
    if (used.has(a)) continue;
    let best = null;
    for (const e of net.edges.values()) {
      if (e.a === a || e.b === a) continue;
      const dx = x[e.b] - x[e.a], dy = y[e.b] - y[e.a], t = Math.max(0, Math.min(1, ((x[a] - x[e.a]) * dx + (y[a] - y[e.a]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x[a] - x[e.a] - t * dx, y[a] - y[e.a] - t * dy);
      if (d < 0.6 && (!best || d < best.d)) best = { d, e, t, p: [x[e.a] + t * dx, y[e.a] + t * dy] };
    }
    if (!best) continue;
    const v = net.at(...best.p), { e } = best;
    if (v !== e.a && v !== e.b) { net.edges.delete(`${e.a},${e.b}`); net.link(e.a, v, e.kind); net.link(v, e.b, e.kind); }
    net.link(a, v, 1);
  }
  const star = net.star(), loose0 = net.ends().filter((v) => star.get(v)[0].kind === 1), cutOff = net.prune();
  let f = net.faces();
  for (let i = 0; i < 4 && f.bridge.length; i++) { for (const e of f.bridge) { net.edges.delete(`${e.a},${e.b}`); cutOff.push(e); } cutOff.push(...net.prune()); f = net.faces(); }
  // 每一群線的外圍，依包含關係分成紙張（最外層）與開孔（裡面一層）
  let loops = f.list.filter((q) => q.area < -1).map((q) => { const ring = net.points(q.ring), b = bboxOf(ring); return { ring, area: -q.area, b, in: innerPoint(ring) }; }).sort((p, q) => q.area - p.area);
  if (loops.length > 4000) loops = loops.slice(0, 4000);
  const inside = (p, q) => q.area < p.area && q.b[0] >= p.b[0] - 0.2 && q.b[2] <= p.b[2] + 0.2 && q.b[1] >= p.b[1] - 0.2 && q.b[3] <= p.b[3] + 0.2 && inRing(p.ring, ...q.in);
  const tree = () => { for (const l of loops) { l.up = null; l.kids = []; } loops.forEach((l, i) => { for (let k = i - 1; k >= 0; k--) if (inside(loops[k], l)) { l.up = loops[k]; loops[k].kids.push(l); break; } }); for (const l of loops) l.depth = l.up ? l.up.depth + 1 : 0; };
  tree();
  const mids = fold.filter((s) => len(s) > 2).map((s) => [(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]);
  for (let n = 0; n < 3; n++) {
    const L = loops[0]; if (!L || !L.kids.length) break;
    const kids = L.kids.reduce((s, q) => s + q.area, 0), bw = (L.b[2] - L.b[0]) * (L.b[3] - L.b[1]);
    // 圖框：最外面是矩形，折線全部在裡面那一圈裡
    if (L.area > bw * 0.995 && kids > L.area * 0.15 && mids.length && mids.every((p) => !inRing(L.ring, ...p) || L.kids.some((q) => inRing(q.ring, ...p)))) { loops = loops.slice(1); tree(); continue; }
    // 外框化的線：外圈與內圈只差一條線的粗細
    if (kids > L.area * 0.93) { const drop = new Set(L.kids); loops = loops.filter((q) => !drop.has(q)); tree(); continue; }
    break;
  }
  const top = loops.filter((l) => l.depth % 2 === 0 && l.area > Math.max(60, (loops[0]?.area || 0) * 0.01)), W = all[2] - all[0], H = all[3] - all[1];
  const lost = cutOff.reduce((n, e) => n + Math.hypot(x[e.a] - x[e.b], y[e.a] - y[e.b]), 0), total = cut.reduce((n, s) => n + len(s), 0), cover = top.length ? bboxOf(top.flatMap((l) => l.ring)) : null;
  const ok = !!cover && ((cover[2] - cover[0]) * (cover[3] - cover[1]) > W * H * 0.35 || lost < total * 0.35);
  const rings = top.map((l) => l.ring), holes = loops.filter((l) => l.depth % 2 === 1 && l.area > 0.8 && top.includes(l.up)).map((l) => ({ of: top.indexOf(l.up), ring: l.ring }));
  // 外形圍得起來時，紙張裡面的端點是正常的切口；落在外面的表示有一片沒接好，掉了
  const out = (p) => !rings.some((q) => inRing(q, ...p) || q.some((c, i) => { const d = q[(i + 1) % q.length], u = d[0] - c[0], v = d[1] - c[1], t = Math.max(0, Math.min(1, ((p[0] - c[0]) * u + (p[1] - c[1]) * v) / (u * u + v * v || 1))); return Math.hypot(p[0] - c[0] - t * u, p[1] - c[1] - t * v) < 0.6; }));
  const slits = cutOff.map((e) => [x[e.a], y[e.a], x[e.b], y[e.b]]).filter((s) => !ok || !out([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]));
  // 跟外形完全沒有相連的線（箭頭、標註）不是斷掉的刀線
  const alive = new Set([...net.edges.values()].flatMap((e) => [e.a, e.b]));
  const joined = (v0) => { const seen = new Set([v0]), st = [v0]; while (st.length) { const v = st.pop(); if (alive.has(v)) return true; for (const e of star.get(v) || []) { const o = e.a === v ? e.b : e.a; if (!seen.has(o)) { seen.add(o); st.push(o); } } } return false; };
  return { ok, rings, holes, slits, gaps, loose: loose0.filter((v) => !ok || (out([x[v], y[v]]) && joined(v))).map((v) => [x[v], y[v]]).slice(0, 200) };
}

// 去掉零星的小線段（箭頭、文字）：留下碰得到紙邊的，或整條夠長的。彎的折線是許多短線段接成的，以整條來看
function longOnes(l, walls) {
  const net = new Net(0.2), id = l.map((s) => [net.at(s[0], s[1]), net.at(s[2], s[3])]), up = net.x.map((_, i) => i), root = (v) => { while (up[v] !== v) v = up[v] = up[up[v]]; return v; };
  for (const [a, b] of id) up[root(a)] = root(b);
  const sum = new Map(); l.forEach((s, i) => { const k = root(id[i][0]); sum.set(k, (sum.get(k) || 0) + len(s)); });
  const by = new Set(), edge = (x, y) => walls.some((w) => { const dx = w[2] - w[0], dy = w[3] - w[1], t = Math.max(0, Math.min(1, ((x - w[0]) * dx + (y - w[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - w[0] - t * dx, y - w[1] - t * dy) < 3; });
  l.forEach((s, i) => { const k = root(id[i][0]); if (!by.has(k) && (edge(s[0], s[1]) || edge(s[2], s[3]))) by.add(k); });
  return l.filter((_, i) => { const k = root(id[i][0]), n = sum.get(k); return n > 25 || (n > 3 && by.has(k)); });
}
// 折線與沒有封閉的刀線只留在紙張裡面的部分；再用折線把紙張分成一片一片（目前用來安排範例圖案，之後折立體也用這個）
function foldsOf({ rings, holes }, slits, fold, tol) {
  const edge = (r) => r.map((p, i) => { const q = r[(i + 1) % r.length]; return [p[0], p[1], q[0], q[1], 1]; });
  const walls = [...rings, ...holes.map((h) => h.ring)].flatMap(edge);
  const paper = (x, y) => rings.some((r) => inRing(r, x, y)) && !holes.some((h) => inRing(h.ring, x, y));
  const lines = joinDashes(fold).slice(0, 4000);
  const pick = (net, kind) => [...net.edges.values()].filter((e) => e.kind === kind).map((e) => [net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]]).filter((s) => paper((s[0] + s[2]) / 2, (s[1] + s[3]) / 2));
  const net = new Net(tol).add([...walls, ...slits.map((s) => [...s, 2]), ...lines.map((s) => [...s, 3])]);
  const folds = longOnes(joinDashes(pick(net, 3), 0.3), [...walls, ...slits]), cuts = joinDashes(pick(net, 2), 0.05).filter((s) => len(s) > 0.8);
  // 折線常常差一點才碰到刀線，往兩端延長一些再分片
  const grow = folds.map((s) => { const l = len(s), k = l > 4 ? 2 / l : 0, dx = (s[2] - s[0]) * k, dy = (s[3] - s[1]) * k; return [s[0] - dx, s[1] - dy, s[2] + dx, s[3] + dy, 3]; });
  const cell = new Net().add([...walls, ...cuts.map((s) => [...s, 2]), ...grow]);
  cell.prune();
  const panels = cell.faces().list.filter((f) => f.area > 40).map((f) => { const r = cell.points(f.ring), b = bboxOf(r); return { r, b, area: f.area }; }).filter((p) => paper(...innerPoint(p.r))).sort((p, q) => q.area - p.area).slice(0, 60).map((p) => p.b);
  return { folds, slits: cuts, panels };
}

/* ---------- 讀檔 ---------- */

export const DIE_ACCEPT = 'application/pdf,image/svg+xml,.pdf,.ai,.svg';
const say = (t) => new Error(t);

// 回傳 { name, count, page(i) → { info, real }, art(i, die, box) }。info 與 preflight 的頁面資料同格式（pt、y 朝上）；real：檔案有沒有寫明實際尺寸
export async function openDie(file) {
  const ext = (file.name || '').toLowerCase().split('.').pop(), head = await file.slice(0, 2048).text();
  if (ext === 'dxf') throw say('目前還不支援 DXF，請先轉存成 PDF 或 SVG 再上傳。');
  if (/%PDF-/.test(head)) {
    const ai = await aiToPdf(file), d = await openFile(ai?.file || file);
    return { name: file.name, count: d.count, missing: ai?.missing || null, page: (i) => ({ info: d.inspect(i), real: true }), art: (i, die, box) => pdfArt(d, i, die, box, file.name) };
  }
  if (ext === 'svg' || /<svg[\s>]/i.test(head)) {
    const s = await openSvg(file);
    return { name: file.name, count: 1, page: () => s, art: (i, die, box) => svgArt(s, die, box, file.name) };
  }
  if (ext === 'ai' || ext === 'eps') throw say(ext === 'ai' ? '這個 AI 檔沒有 PDF 內容。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF、SVG。' : '瀏覽器讀不到 EPS，請存成 PDF 或 SVG 再上傳。');
  throw say('刀模要用向量檔（PDF、AI 或 SVG）才讀得到線條；圖片檔請在「圖稿」步驟上傳。');
}

// 頁面座標（pt、y 朝上、還沒轉向）→ 看到的方向（mm、y 朝下）
function viewOf(info) {
  const [x0, y0, x1, y1] = info.media, k = 1 / MM;
  return { 0: (x, y) => [(x - x0) * k, (y1 - y) * k], 90: (x, y) => [(y - y0) * k, (x - x0) * k], 180: (x, y) => [(x1 - x) * k, (y - y0) * k], 270: (x, y) => [(y1 - y) * k, (x1 - x) * k] }[info.rotate || 0];
}
// 一頁的線條與外形；roles 是使用者改過的用途
export function readDie(src, i, roles = {}) {
  const { info, real } = src.page(i), T = viewOf(info), go = (l) => l.map((s) => [...T(s[0], s[1]), ...T(s[2], s[3])]);
  let die = findDie(info, roles), auto = null;
  if (die && !die.on && !Object.keys(roles).length) { auto = guessDie(die.groups, go); if (auto) die = findDie(info, auto); }
  else if (die?.on && !Object.keys(roles).length) { auto = splitMix(die.groups, go); if (auto) die = findDie(info, auto); }
  if (!die) return { info, real, die: null, groups: [], shape: shapeOf([], []) };
  const groups = die.groups.map((g) => ({ ...g, lines: go(g.segs) })), mix = groups.some((g) => g.role === 'mix') ? freeLoops(go(die.cut), go(die.fold)) : [go(die.cut), go(die.fold)], shape = shapeOf(...mix, snapOf(die));
  return { info, real, die, auto, groups, shape, art: hasArt(info, die, T, shape) };
}
// 檔案檢查那邊沒把握就不判斷；這裡使用者會自己確認，所以猜得積極一點：圍得起來的當刀線，紙張裡面的當折線
function guessDie(groups, go) {
  const l = groups.slice(0, 8).map((g) => ({ g, lines: go(g.segs) })), role = {};
  const shut = l.filter((q) => !q.g.dash && q.lines.length < 20000).map((q) => ({ ...q, s: shapeOf(q.lines, []) })).filter((q) => q.s.ok && q.s.w > 15 && q.s.h > 15).sort((a, b) => b.s.w * b.s.h - a.s.w * a.s.h);
  if (!shut.length) return null;
  // 外面多一圈 1–10 mm 的是出血線，刀線是裡面那一圈
  let c = shut[0];
  for (const q of shut.slice(1)) { const d = [0, 1].flatMap((i) => [q.s.box[i] - c.s.box[i], c.s.box[i + 2] - q.s.box[i + 2]]); if (d.every((v) => v > 0.8 && v < 11)) { c = q; break; } }
  for (const q of l) {
    let n = 0, k = 0;
    for (const s of q.lines) { const d = len(s); n += d; if (c.s.rings.some((r) => inRing(r, (s[0] + s[2]) / 2 - c.s.box[0], (s[1] + s[3]) / 2 - c.s.box[1]))) k += d; }
    role[q.g.key] = q === l.find((v) => v.g === c.g) ? 'mix' : k > n * 0.85 && n / q.lines.length > 1.5 ? 'fold' : 'none';
  }
  return role;
}
// 刀線與折線畫在同一個圖層、但顏色不同：自己就圍得起來的顏色是刀線，畫在紙張裡面的其他顏色是折線，外面的是標註
function splitMix(groups, go) {
  const l = groups.filter((g) => g.role === 'mix').map((g) => ({ g, lines: go(g.segs) })), role = Object.fromEntries(groups.map((g) => [g.key, g.role]));
  if (l.length < 2) return null;
  const c = l.map((q) => ({ ...q, s: shapeOf(q.lines, []) })).filter((q) => q.s.ok && !q.s.loose.length).sort((a, b) => b.s.w * b.s.h - a.s.w * a.s.h)[0];
  if (!c) return null;
  let folds = 0;
  for (const q of l) {
    if (q.g === c.g) { role[q.g.key] = 'cut'; continue; }
    let n = 0, k = 0;
    for (const s of q.lines) { const d = len(s); n += d; if (c.s.rings.some((r) => inRing(r, (s[0] + s[2]) / 2 - c.s.box[0], (s[1] + s[3]) / 2 - c.s.box[1]))) k += d; }
    role[q.g.key] = k > n * 0.6 ? 'fold' : k > 5 ? 'mix' : 'none';
    if (k > n * 0.6) folds++; else if (k > 5) return null; // 有一部分在裡面，分不清楚
  }
  return folds ? role : null;
}
// 刀線與折線同色時，紙張裡面自成一圈、沒有碰到別條線的是開孔，不是折線
function freeLoops(cut, fold) {
  const net = new Net().add([...cut.map((s) => [...s, 1]), ...fold.map((s) => [...s, 3])]), star = net.star(), seen = new Set(), c = [], f = [];
  for (const v0 of star.keys()) {
    if (seen.has(v0)) continue;
    const st = [v0], es = new Set(); let free = true; seen.add(v0);
    while (st.length) { const v = st.pop(), l = star.get(v); if (l.length !== 2) free = false; for (const e of l) { es.add(e); if (e.kind === 1) free = false; const o = e.a === v ? e.b : e.a; if (!seen.has(o)) { seen.add(o); st.push(o); } } }
    for (const e of es) (free || e.kind === 1 ? c : f).push([net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]]);
  }
  return [c, f];
}
// 外框化的線佔多數時，依線的粗細決定吸附距離（thin 是面積除以周長，約為線寬的一半）
function snapOf(die) {
  const l = die.groups.filter((g) => g.role !== 'none').flatMap((g) => g.items).filter((o) => o.thin).map((o) => (2 * o.thin) / MM).sort((a, b) => a - b), n = die.cut.filter((s) => s[5]).length;
  return l.length && n > die.cut.length * 0.3 ? Math.min(0.8, Math.max(TOL, l[Math.floor(l.length * 0.8)] * 1.7)) : TOL;
}
// 檔案裡有沒有圖稿：成品範圍裡有一定面積的底色或圖片
function hasArt(info, die, T, shape) {
  if (!shape.ok || !die.items) return false;
  const l = info.items.filter((o) => !die.items.has(o) && ['fill', 'image', 'shade'].includes(o.t) && !o.thin && o.box && !o.ink?.white).map((o) => { const a = T(o.box[0], o.box[1]), b = T(o.box[2], o.box[3]); return [Math.min(a[0], b[0]) - shape.box[0], Math.min(a[1], b[1]) - shape.box[1], Math.max(a[0], b[0]) - shape.box[0], Math.max(a[1], b[1]) - shape.box[1]]; });
  let n = 0, k = 0;
  if (l.length) for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const x = ((i + 0.5) / 24) * shape.w, y = ((j + 0.5) / 24) * shape.h; if (!shape.rings.some((r) => inRing(r, x, y))) continue; n++; if (l.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3])) k++; }
  return n > 0 && k / n > 0.12;
}

/* ---------- 檔案裡的圖稿：拿掉刀模線後單獨轉成圖 ---------- */

const drops = (die) => { const s = new Set([...die.groups.filter((g) => g.role !== 'none').map((g) => g.key), ...(die.guides || []).map((g) => g.key)]); return (o) => s.has(groupKey(o)); };
const PAD = 3; // 四周多帶 3 mm 出血
const toPNG = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(say('圖稿太大，瀏覽器無法處理。'))), 'image/png'));
// box：外形在頁面上的位置（mm，看到的方向）
async function pdfArt(doc, i, die, box, name) {
  const pdf = await openPdfData(await doc.without(i, drops(die))), pg = await pdf.getPage(1), w = box[2] - box[0] + 2 * PAD, h = box[3] - box[1] + 2 * PAD;
  const s = Math.min(300 / 25.4, 6000 / Math.max(w, h), Math.sqrt(16e6 / (w * h))), scale = s / MM, c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale, offsetX: -(box[0] - PAD) * s, offsetY: -(box[1] - PAD) * s }), background: 'rgba(0,0,0,0)' }).promise;
  const blob = await toPNG(c); c.width = c.height = 0; pdf.destroy();
  return { ...(await loadArt(new File([blob], name, { type: 'image/png' }))), vector: true, phys: { w, h } };
}
async function svgArt(src, die, box, name) {
  const root = parseSvg(src.text), drop = drops(die), w = box[2] - box[0] + 2 * PAD, h = box[3] - box[1] + 2 * PAD;
  for (const o of src.info.items) if (o.n !== undefined && drop(o)) root.querySelector(`[data-pr="${o.n}"]`)?.remove();
  root.setAttribute('viewBox', [src.vb[0] + (box[0] - PAD) / src.k, src.vb[1] + (box[1] - PAD) / src.k, w / src.k, h / src.k].join(' '));
  root.setAttribute('width', w); root.setAttribute('height', h); root.setAttribute('preserveAspectRatio', 'none');
  return { ...(await loadArt(new File([new XMLSerializer().serializeToString(root)], name, { type: 'image/svg+xml' }))), phys: { w, h } };
}

/* ---------- SVG ---------- */

const UNIT = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 };
const SKIP = 'defs,clipPath,mask,pattern,marker,symbol,linearGradient,radialGradient,script,style,foreignObject';
// 只在沒有畫面的文件裡解析，不會執行內容，也不會載入連外的圖片
const parseSvg = (t) => new DOMParser().parseFromString(t, 'image/svg+xml').documentElement;
// 放進不能執行程式的 iframe 取得算好的樣式與變形；檔案可能來自別人，連外的內容也一律擋掉
async function openSvg(file) {
  const text = await file.text(), root0 = parseSvg(text);
  if (root0.nodeName !== 'svg' || root0.querySelector('parsererror')) throw say('無法讀取這個 SVG，檔案可能損壞。');
  for (const e of root0.querySelectorAll('script,foreignObject,iframe,animate,set,animateTransform')) e.remove();
  for (const e of root0.querySelectorAll('image,use,feImage')) for (const a of ['href', 'xlink:href']) if (e.hasAttribute(a) && !/^(#|data:image\/)/.test(e.getAttribute(a).trim())) e.removeAttribute(a);
  const f = document.createElement('iframe');
  f.setAttribute('sandbox', 'allow-same-origin'); f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
  f.style.cssText = 'position:fixed;left:-3000px;top:0;width:1000px;height:1000px;border:0;visibility:hidden';
  f.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:"><body style="margin:0">';
  document.body.append(f);
  try {
    await new Promise((r) => { f.onload = r; });
    const D = f.contentDocument, root = D.importNode(root0, true), NS = 'http://www.w3.org/2000/svg';
    D.body.append(root);
    const num = (v) => parseFloat(v) || 0, vbA = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number), unitOf = (v) => /[a-z%]+$/i.exec((v || '').trim())?.[0]?.toLowerCase() || '';
    const wA = root.getAttribute('width'), hA = root.getAttribute('height');
    const vb = vbA.length === 4 && vbA[2] > 0 ? vbA : [0, 0, num(wA) || 1000, num(hA) || 1000], u = UNIT[unitOf(wA)], real = !!u;
    // 沒有寫單位：Illustrator 以 72 px 為一英寸，其他軟體多半是 96
    const px = 25.4 / (/Adobe Illustrator|data-name=|id="(Layer|圖層|图层)_/.test(text.slice(0, 4000)) ? 72 : 96), k = u && vbA.length === 4 && vbA[2] > 0 ? (num(wA) * u) / vb[2] : px;
    root.setAttribute('viewBox', vb.join(' ')); root.setAttribute('width', '1000'); root.setAttribute('height', '1000');
    for (let n = 0; n < 4; n++) for (const e of [...root.querySelectorAll('use')].slice(0, 2000)) { // 重複使用的符號展開成實際的線
      const id = (e.getAttribute('href') || e.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '').slice(1), t = id && D.getElementById(id), g = D.createElementNS(NS, 'g');
      if (t && !t.contains(e)) {
        for (const a of ['class', 'style', 'stroke', 'fill', 'stroke-width', 'stroke-dasharray', 'id']) if (e.hasAttribute(a)) g.setAttribute(a, e.getAttribute(a));
        g.setAttribute('transform', `${e.getAttribute('transform') || ''} translate(${num(e.getAttribute('x'))} ${num(e.getAttribute('y'))})`);
        const c = t.cloneNode(true); c.removeAttribute('id');
        if (c.nodeName === 'symbol') g.append(...c.childNodes); else g.append(c);
      }
      e.replaceWith(g);
    }
    const inv = root.getScreenCTM().inverse(), items = [], view = D.defaultView, H = vb[3] * k * MM;
    let n = 0;
    for (const e of root.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse,image,text')) {
      if (e.closest(SKIP) || n > 30000) continue;
      const cs = view.getComputedStyle(e); if (cs.display === 'none') continue;
      let op = 1, hid = false, layer = null;
      for (let q = e; q && q !== root; q = q.parentNode) {
        const s = q === e ? cs : view.getComputedStyle(q); if (s.display === 'none') hid = true; op *= parseFloat(s.opacity) || 0;
        for (const a of [q.getAttribute('inkscape:label'), q.getAttribute('data-name'), q.id, q.getAttribute('class')]) if (a && !layer && groupKey.named(clean(a))) layer = clean(a);
      }
      if (hid || op < 0.02) continue;
      const M = inv.multiply(e.getScreenCTM()), P = (x, y) => [(M.a * x + M.c * y + M.e - vb[0]) * k * MM, H - (M.b * x + M.d * y + M.f - vb[1]) * k * MM];
      e.setAttribute('data-pr', n);
      const base = { n: n++, layer, op: true, a: 1 };
      if (e.nodeName === 'image' || e.nodeName === 'text') { const b = e.getBBox(), a = P(b.x, b.y), c = P(b.x + b.width, b.y + b.height); items.push({ ...base, t: e.nodeName, box: boxOf([a, c]), ink: { rgb: [0, 0, 0] } }); continue; }
      const geo = []; let b = [1e9, 1e9, -1e9, -1e9];
      flatten(e, (x1, y1, x2, y2) => { const a = P(x1, y1), c = P(x2, y2); geo.push(a[0], a[1], c[0], c[1]); b = [Math.min(b[0], a[0], c[0]), Math.min(b[1], a[1], c[1]), Math.max(b[2], a[0], c[0]), Math.max(b[3], a[1], c[1])]; });
      if (!geo.length) continue;
      const stroke = rgbOf(cs.stroke), fill = rgbOf(cs.fill), sc = Math.sqrt(Math.abs(M.a * M.d - M.b * M.c)) * k * MM;
      if (fill && e.nodeName !== 'line') items.push({ ...base, t: 'fill', box: b, ink: fill, geo, thin: 0 });
      if (stroke && parseFloat(cs.strokeWidth) > 0) items.push({ ...base, t: 'line', box: b, ink: stroke, lw: parseFloat(cs.strokeWidth) * sc, dash: cs.strokeDasharray !== 'none' && /[1-9]/.test(cs.strokeDasharray), geo });
    }
    let lines = items.filter((o) => o.t === 'line');
    // 只有填色、沒有描邊的檔案：以色塊的輪廓當作線
    if (!lines.length) { for (const o of items.filter((q) => q.t === 'fill' && !q.ink.white)) lines.push({ ...o, t: 'line', lw: 1, dash: false }); items.splice(0, items.length, ...lines); }
    // 單位不明時線寬也不準，以最細的線為準
    const thin = Math.min(...lines.map((o) => o.lw)); if (thin > 1.5 && Number.isFinite(thin)) for (const o of lines) o.lw /= thin;
    if (!lines.length) throw say('這個 SVG 裡沒有線條。');
    return { text: new XMLSerializer().serializeToString(root), vb, k, real, info: { items, media: [0, 0, vb[2] * k * MM, H], rotate: 0, fonts: new Map(), spots: new Set() } };
  } finally { f.remove(); }
}
// Illustrator 會把圖層名稱裡的符號寫成 _x5F_
const clean = (s) => s.replace(/_x([0-9A-F]{2,5})_/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const boxOf = (l) => { const b = bboxOf(l); return b; };
function rgbOf(s) {
  const m = /^rgba?\(([^)]+)\)/.exec(s || ''); if (!m) return null;
  const v = m[1].split(/[\s,/]+/).map(Number); if (v.length > 3 && v[3] < 0.02) return null;
  const rgb = v.slice(0, 3).map((x) => x / 255);
  return { rgb, c: 0, m: 0, y: 0, k: 0, white: rgb.every((x) => x > 0.995) };
}
// 把一個圖形拆成短線段
function flatten(e, line) {
  const g = (a) => e[a]?.baseVal?.value ?? 0, poly = (l, shut) => { for (let i = 1; i < l.length; i++) line(...l[i - 1], ...l[i]); if (shut && l.length > 2) line(...l.at(-1), ...l[0]); };
  const arc = (cx, cy, rx, ry, a0, a1, rot = 0) => { const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24))), c = Math.cos(rot), s = Math.sin(rot); return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n, x = rx * Math.cos(a), y = ry * Math.sin(a); return [cx + x * c - y * s, cy + x * s + y * c]; }); };
  const nm = e.nodeName;
  if (nm === 'line') { line(g('x1'), g('y1'), g('x2'), g('y2')); return; }
  if (nm === 'circle' || nm === 'ellipse') { const rx = nm === 'circle' ? g('r') : g('rx'), ry = nm === 'circle' ? rx : g('ry'); if (rx > 0 && ry > 0) poly(arc(g('cx'), g('cy'), rx, ry, 0, 2 * Math.PI).slice(0, -1), true); return; }
  if (nm === 'polyline' || nm === 'polygon') { const v = (e.getAttribute('points') || '').match(/-?[\d.]+(?:e[-+]?\d+)?/gi)?.map(Number) || [], l = []; for (let i = 0; i + 1 < v.length; i += 2) l.push([v[i], v[i + 1]]); poly(l, nm === 'polygon'); return; }
  if (nm === 'rect') {
    const x = g('x'), y = g('y'), w = g('width'), h = g('height'); if (!(w > 0 && h > 0)) return;
    let rx = e.hasAttribute('rx') ? g('rx') : g('ry'), ry = e.hasAttribute('ry') ? g('ry') : rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    const q = Math.PI / 2;
    poly(rx > 0 && ry > 0 ? [...arc(x + rx, y + ry, rx, ry, 2 * q, 3 * q), ...arc(x + w - rx, y + ry, rx, ry, -q, 0), ...arc(x + w - rx, y + h - ry, rx, ry, 0, q), ...arc(x + rx, y + h - ry, rx, ry, q, 2 * q)] : [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
    return;
  }
  const tok = (e.getAttribute('d') || '').match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  let i = 0, c = '', p = [0, 0], s = [0, 0], last = null;
  const N = () => parseFloat(tok[i++]), bez = (l) => { // 二次、三次貝茲曲線
    const n = 10; let a = p;
    for (let k = 1; k <= n; k++) { const t = k / n, z = 1 - t, b = [0, 1].map((j) => (l.length === 2 ? z * z * p[j] + 2 * z * t * l[0][j] + t * t * l[1][j] : z ** 3 * p[j] + 3 * z * z * t * l[0][j] + 3 * z * t * t * l[1][j] + t ** 3 * l[2][j])); line(...a, ...b); a = b; }
    last = l.at(-2); p = l.at(-1);
  };
  // 圓弧旗標可以黏在一起寫（a1 1 0 013 4）
  const flag = () => { const t = tok[i]; if (t.length > 1 && /^[01]/.test(t)) { tok[i] = t.slice(1); return +t[0]; } i++; return +t; };
  while (i < tok.length) {
    if (/[a-z]/i.test(tok[i])) c = tok[i++]; else if (c === 'M') c = 'L'; else if (c === 'm') c = 'l'; else if (!c || /z/i.test(c)) break;
    const r = c === c.toLowerCase(), o = r ? p : [0, 0], Q = () => [N() + o[0], N() + o[1]], C = c.toUpperCase();
    if (C === 'Z') { if (Math.hypot(p[0] - s[0], p[1] - s[1]) > 1e-6) line(...p, ...s); p = s; last = null; continue; }
    if (C === 'M') { p = s = Q(); last = null; } else if (C === 'L' || C === 'H' || C === 'V') { const q = C === 'L' ? Q() : C === 'H' ? [N() + o[0], p[1]] : [p[0], N() + o[1]]; line(...p, ...q); p = q; last = null; } else if (C === 'C') bez([Q(), Q(), Q()]);
    else if (C === 'S') { const a = last ? [2 * p[0] - last[0], 2 * p[1] - last[1]] : p; bez([a, Q(), Q()]); } else if (C === 'Q') bez([Q(), Q()]);
    else if (C === 'T') bez([last ? [2 * p[0] - last[0], 2 * p[1] - last[1]] : p, Q()]);
    else if (C === 'A') {
      let rx = Math.abs(N()), ry = Math.abs(N()); const rot = (N() * Math.PI) / 180, big = flag(), sweep = flag(), q = Q(), cs = Math.cos(rot), sn = Math.sin(rot), dx = (p[0] - q[0]) / 2, dy = (p[1] - q[1]) / 2, x1 = cs * dx + sn * dy, y1 = -sn * dx + cs * dy;
      if (!rx || !ry) line(...p, ...q); else if (Math.hypot(dx, dy) > 1e-9) {
        const L = (x1 / rx) ** 2 + (y1 / ry) ** 2; if (L > 1) { rx *= Math.sqrt(L); ry *= Math.sqrt(L); }
        const m = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1))) * (big === sweep ? -1 : 1), cx = (m * rx * y1) / ry, cy = (-m * ry * x1) / rx;
        const a0 = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx); let da = Math.atan2((-y1 - cy) / ry, (-x1 - cx) / rx) - a0; if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
        poly(arc(cs * cx - sn * cy + (p[0] + q[0]) / 2, sn * cx + cs * cy + (p[1] + q[1]) / 2, rx, ry, a0, a0 + da, rot));
      }
      p = q; last = null;
    } else break;
    if (!p.every(Number.isFinite)) break;
    if (!/[CSQT]/.test(C)) last = null;
  }
}

/* ---------- 範例：枕頭盒（公版沒有的曲線刀模） ---------- */

export function sampleDie() {
  const w = 70, h = 110, g = 12, b = 13, x = [10, 10 + g, 10 + g + w, 10 + g + 2 * w], y0 = 30, y1 = 30 + h, flap = (a, s, y) => `M${a} ${y}Q${a + w / 2} ${y + s * 2 * b} ${a + w} ${y}`, notch = (a, s, y) => `M${a} ${y}Q${a + w / 2} ${y - s * 2 * b} ${a + w} ${y}`;
  const cut = `M${x[1]} ${y0}L${x[0]} ${y0 + 6}V${y1 - 6}L${x[1]} ${y1}` + [[x[1], -1, y0], [x[2], -1, y0], [x[1], 1, y1], [x[2], 1, y1]].map((q) => flap(...q)).join('') + `M${x[3]} ${y0}V${y1}`;
  const fold = `M${x[1]} ${y0}V${y1}M${x[2]} ${y0}V${y1}` + [[x[1], -1, y0], [x[2], -1, y0], [x[1], 1, y1], [x[2], 1, y1]].map((q) => notch(...q)).join('');
  const W = x[3] + 10, H = y1 + 30;
  return new File([`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><g id="cut" fill="none" stroke="#e6007e" stroke-width=".25"><path d="${cut}"/></g><g id="fold" fill="none" stroke="#0093d0" stroke-width=".25" stroke-dasharray="3 2"><path d="${fold}"/></g></svg>`], '枕頭盒範例.svg', { type: 'image/svg+xml' });
}

/* ---------- 品項 ---------- */

const flat = (r, k) => r.flatMap(([x, y]) => [round(x * k), round(y * k)]);
const pairs = (l) => { const r = []; for (let i = 0; i + 1 < l.length; i += 2) r.push([l[i], l[i + 1]]); return r; };
export const SIZE = [15, 2500]; // 展開寬高的範圍（mm）
// 外形 → 存進設定的尺寸；k：使用者校正的比例
export const dimsOf = (s, k = 1) => ({
  w: round(s.w * k), h: round(s.h * k), rings: s.rings.map((r) => flat(r, k)), holes: s.holes.map((q) => [q.of, ...flat(q.ring, k)]),
  folds: s.folds.map((q) => q.map((v) => round(v * k))), slits: s.slits.map((q) => q.map((v) => round(v * k))), panels: s.panels.map((q) => q.map((v) => round(v * k))),
});
export function rescale(d, w) {
  const k = w / d.w, m = (l) => l.map((v) => round(v * k));
  return { w: round(d.w * k), h: round(d.h * k), rings: d.rings.map(m), holes: d.holes.map(([n, ...l]) => [n, ...m(l)]), folds: d.folds.map(m), slits: d.slits.map(m), panels: d.panels.map(m) };
}
// 專案檔可能是別人給的：形狀不對就當作沒有刀模
export function validDie(d) {
  const ok = (l, n) => Array.isArray(l) && l.length <= 6000 && l.every((q) => Array.isArray(q) && (n ? q.length === n : q.length >= 6 && q.length <= 60000) && q.every((v) => Number.isFinite(v) && Math.abs(v) <= SIZE[1] * 1.1));
  return !!d && [d.w, d.h].every((v) => Number.isFinite(v) && v >= 1 && v <= SIZE[1] * 1.05) && ok(d.rings) && d.rings.length > 0 && ok(d.holes) && d.holes.every((q) => q[0] >= 0 && q[0] < d.rings.length) && ok(d.folds, 4) && ok(d.slits, 4) && ok(d.panels, 4);
}

// 範例圖案：最大的一片放封面、另一片同樣大小的放封底，其他鋪底色，和公版盒型一樣
function samplePlan(d) {
  const l = d.panels.map(([a, b, c, e]) => ({ x: a, y: b, w: c - a, h: e - b })), big = l[0], out = [{ role: 'mailFill', x: 0, y: 0, w: d.w, h: d.h, inRole: 'blank' }];
  if (!big || Math.min(big.w, big.h) < 15) return [{ ...out[0], role: 'front' }];
  const same = (p) => Math.abs(p.w - big.w) < big.w * 0.04 && Math.abs(p.h - big.h) < big.h * 0.04;
  let back = false;
  l.slice(1).reverse().forEach((p) => { if (!same(p)) out.push({ ...p, role: 'plain', inRole: 'blank' }); });
  l.forEach((p, i) => { if (i === 0) out.push({ ...p, role: 'front', inRole: 'blank' }); else if (same(p)) { out.push({ ...p, role: back ? 'plain' : 'back', inRole: 'blank' }); back = true; } });
  return out;
}

const creaseMat = () => (creaseMat.m ||= (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 2;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 64, 0);
  for (const [p, v] of [[0, 'rgba(255,255,255,0)'], [0.24, 'rgba(255,255,255,.11)'], [0.38, 'rgba(0,0,0,.08)'], [0.5, 'rgba(0,0,0,.36)'], [0.62, 'rgba(0,0,0,.08)'], [0.76, 'rgba(255,255,255,.11)'], [1, 'rgba(255,255,255,0)']]) g.addColorStop(p, v);
  x.fillStyle = g; x.fillRect(0, 0, 64, 2);
  const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });
  m.userData = { noShadow: true, noReceive: true, shared: true };
  return m;
})());
// 所有壓痕合成一張網格，正反面各一份
function creases(d, z, sx) {
  const n = d.folds.length, pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = [], hw = 0.7;
  d.folds.forEach(([x1, y1, x2, y2], i) => {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = (-(y2 - y1) / l) * hw, ny = ((x2 - x1) / l) * hw, P = (x, y) => [sx * (x - d.w / 2), d.h / 2 - y, 0];
    pos.set([...P(x1 - nx, y1 - ny), ...P(x1 + nx, y1 + ny), ...P(x2 + nx, y2 + ny), ...P(x2 - nx, y2 - ny)], i * 12); uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    const q = [0, 1, 2, 0, 2, 3].map((v) => v + i * 4); idx.push(...(sx < 0 ? q.reverse() : q));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, creaseMat());
  m.position.z = z; m.userData.noBounds = true;
  return m;
}

export const CUSTOM = {
  id: 'custom', group: 'custom', own: true, name: '自訂刀模', sub: '上傳自己的刀模', gsm: 350, fields: [],
  dims: { blank: 1, w: 100, h: 100, rings: [[0, 0, 100, 0, 100, 100, 0, 100]], holes: [], folds: [], slits: [], panels: [[0, 0, 100, 100]] },
  layout(d) {
    const pieces = d.rings.map((r, i) => {
      const poly = pairs(r), [x0, y0, x1, y1] = bboxOf(poly);
      return { id: `p${i}`, role: 'front', inRole: 'blank', quiet: true, name: d.rings.length > 1 ? `第 ${i + 1} 片` : '整張刀模', inName: d.rings.length > 1 ? `第 ${i + 1} 片內側` : '整張刀模（內側）', x: x0, y: y0, w: x1 - x0, h: y1 - y0, poly, slots: d.holes.filter((q) => q[0] === i).map((q) => pairs(q.slice(1))), ...(i ? {} : { slits: d.slits }) };
    });
    return { W: d.w, H: d.h, exact: true, pieces, folds: d.folds.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 })), sample: samplePlan(d) };
  },
  build(k) {
    const g = new THREE.Group(), { d, t } = k;
    for (const p of k.layout.pieces) {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2, c = (r) => r.map(([x, y]) => [x - cx, cy - y]), { obj } = k.mk(p.id, t, { poly: c(p.poly), cuts: p.slots.map(c) });
      obj.rotation.y = Math.PI; obj.position.set(cx - d.w / 2, d.h / 2 - cy, 0);
      g.add(obj);
    }
    if (d.folds.length) { const back = new THREE.Group(); back.rotation.y = Math.PI; back.add(creases(d, t / 2 + 0.014, -1)); g.add(creases(d, t / 2 + 0.014, 1), back); }
    return g;
  },
};
