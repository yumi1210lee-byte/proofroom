// 平面線段網路：自訂刀模的線條接合（custom.js）與折立體時的分片（foldup.js）共用。座標是 mm、y 朝下

/* ---------- 線段網路：吸附端點、在交點切開、找出封閉的面 ---------- */

export const TOL = 0.12; // 距離小於這個值的點視為同一點（mm）
const CELL = 2;

export class Net {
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
  // 沿著線走出每一個面；face：每條線的兩個方向（起點 × 1e6 ＋ 終點）各屬於哪一個面。面積為正的是封閉的面，為負的是每一群線的外圍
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
    return { list: out, bridge, face };
  }
  points(ring) { return ring.map((v) => [this.x[v], this.y[v]]); }
}

/* ---------- 多邊形小工具 ---------- */

export const inRing = (r, x, y) => { let n = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < r[j][0] + ((y - r[j][1]) / (r[i][1] - r[j][1])) * (r[i][0] - r[j][0])) n = !n; return n; };
export const bboxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);
export const areaOf = (r) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
// 環裡面的一點：取一個轉角往內一點點
export function innerPoint(r) {
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.3) continue;
    for (const s of [1, -1]) { const x = (a[0] + b[0]) / 2 - (s * (b[1] - a[1]) * 0.05) / l, y = (a[1] + b[1]) / 2 + (s * (b[0] - a[0]) * 0.05) / l; if (inRing(r, x, y)) return [x, y]; }
  }
  return r[0];
}
// 同一直線上、間隔很小的線段接起來（有些檔案的虛線是一小段一小段畫的）
export function joinDashes(segs, gap = 4) {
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

// 同一條線的各段有微小的角度或位置誤差（外框化的點畫線）：以最長的一段為準，把貼在同一直線上、間隔不大的都接起來。
// 兩條幾乎重疊的平行線（同一條折線畫了兩次）也併成一條
export function joinNear(segs, { gap = 4, off = 0.35, twin = 0.7 } = {}) {
  const L = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]), l = segs.map((s) => s.slice(0, 4)).sort((a, b) => L(b) - L(a)), out = [], used = new Uint8Array(l.length);
  if (l.length > 2500) return segs;
  for (let i = 0; i < l.length; i++) {
    if (used[i]) continue; used[i] = 1;
    const s = l[i], n = L(s); if (n < 0.05) continue;
    let ux = (s[2] - s[0]) / n, uy = (s[3] - s[1]) / n, ox = s[0], oy = s[1], a = 0, b = n, again = true;
    while (again) {
      again = false;
      for (let k = i + 1; k < l.length; k++) {
        if (used[k]) continue;
        const q = l[k], t0 = (q[0] - ox) * ux + (q[1] - oy) * uy, t1 = (q[2] - ox) * ux + (q[3] - oy) * uy, d0 = Math.abs((q[0] - ox) * uy - (q[1] - oy) * ux), d1 = Math.abs((q[2] - ox) * uy - (q[3] - oy) * ux), lo = Math.min(t0, t1), hi = Math.max(t0, t1), d = Math.max(d0, d1);
        if (d > twin || (hi - lo) < 0.5 * L(q) || lo > b + gap || hi < a - gap) continue;
        const over = Math.min(b, hi) - Math.max(a, lo); if (d > off && over < 0.6 * (hi - lo)) continue;
        used[k] = 1; if (lo < a || hi > b) again = true;
        if (d <= off && hi - lo > 1 && (lo < a - 1 || hi > b + 1)) { // 一路接下去時，方向跟著兩端重新對準
          const P = [[ox + ux * a, oy + uy * a], [ox + ux * b, oy + uy * b], [q[0], q[1]], [q[2], q[3]]].sort((u, v) => (u[0] - v[0]) * ux + (u[1] - v[1]) * uy), A = P[0], B = P[3], m = Math.hypot(B[0] - A[0], B[1] - A[1]);
          ux = (B[0] - A[0]) / m; uy = (B[1] - A[1]) / m; [ox, oy] = A; a = 0; b = m;
        } else { a = Math.min(a, lo); b = Math.max(b, hi); }
      }
    }
    out.push([ox + ux * a, oy + uy * a, ox + ux * b, oy + uy * b]);
  }
  // 虛線一小段的端邊，橫在長線上不到 1 mm：不是線
  const long = out.filter((s) => L(s) > 5).map((s) => { const n = L(s); return [s[0], s[1], (s[2] - s[0]) / n, (s[3] - s[1]) / n, n]; });
  return out.filter((s) => { if (L(s) > 1.2) return true; const x = (s[0] + s[2]) / 2, y = (s[1] + s[3]) / 2; return !long.some(([a, b, u, v, n]) => { const t = (x - a) * u + (y - b) * v; return t > -1 && t < n + 1 && Math.abs((x - a) * v - (y - b) * u) < 0.2; }); });
}
