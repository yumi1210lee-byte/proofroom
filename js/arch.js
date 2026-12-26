// 弧形折線：枕頭盒、筒形立牌。兩片一樣寬的盒身對折黏成一圈，兩端的弧線往內壓，盒身靠紙的硬度自己鼓起來。
// 紙不會伸縮，所以盒身是只往一個方向彎的弧面：弧線上每一點往內退多深，盒身在那裡就鼓多高，
// 兩端的翼片剛好垂直立起來、沿著弧線往內凹。過程：膠邊折進去 → 對折壓平 → 撐開 → 一端一片一片往內壓
import * as THREE from 'three';
import { pushBack } from './boxes.js';

const RAD = Math.PI / 180, N = 64;
const soft = (v, a, b) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const mix = (a, b, u) => a + (b - a) * u;

export class Buf {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; this.k = 0; }
  v(x, n, u, w) { this.p.push(x.x, x.y, x.z); this.n.push(n.x, n.y, n.z); this.u.push(u, w); return this.k++; }
  quad(a, b, c, e) { this.i.push(a, b, c, a, c, e); }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i); return g; }
}

// 認不認得：回傳盒身兩片、每一端的弧線、每一片屬於哪一部分；不是這種結構就回傳 null。
// 座標一律換成 s（橫過盒身）與 v（沿著直的折線），展開圖的 y 朝下
export function archOf(S) {
  if (S.arch !== undefined) return S.arch;
  return (S.arch = find(S));
}
function find({ cells, joins }) {
  if (cells.length < 4 || cells.length > 40 || joins.filter((j) => j.kind === 'curve').length < 2) return null;
  const total = cells.reduce((n, c) => n + c.area, 0);
  for (const J of joins) {
    if (J.kind !== 'fold' || J.len < 15 || Math.min(cells[J.a].area, cells[J.b].area) < 0.12 * total) continue;
    let V = [J.u[0], J.u[1]]; if (V[1] > 0.01 || (Math.abs(V[1]) <= 0.01 && V[0] < 0)) V = V.map((q) => -q); // v 往上為正
    const X = [-V[1], V[0]], S0 = (x, y) => x * X[0] + y * X[1], V0 = (x, y) => x * V[0] + y * V[1];
    const range = (c, f) => { let a = 1e9, b = -1e9; for (const [x, y] of c.pts) { const q = f(x, y); a = Math.min(a, q); b = Math.max(b, q); } return [a, b]; };
    const mid = S0(...J.mid), pair = [J.a, J.b].sort((a, b) => S0(...cells[a].in) - S0(...cells[b].in)), r = pair.map((i) => range(cells[i], S0)), w = r.map(([a, b]) => b - a), W = (w[0] + w[1]) / 2;
    if (Math.abs(w[0] - w[1]) > 0.06 * W || Math.abs(r[0][1] - mid) > 1.5 || Math.abs(r[1][0] - mid) > 1.5) continue;
    const vj = [V0(...J.p), V0(...J.q)].sort((a, b) => a - b), part = cells.map(() => null), ends = {}; let ok = true;
    pair.forEach((i, k) => { part[i] = { k, is: 'body' }; });
    for (const j of joins) {
      if (j.kind !== 'curve') continue;
      const k = pair.findIndex((i) => i === j.a || i === j.b); if (k < 0) continue;
      const to = j.a === pair[k] ? j.b : j.a, vs = [...new Set(j.edges.flat())].map((n) => { const x = cells[to].x[n], y = cells[to].y[n]; return [S0(x, y), V0(x, y)]; }).sort((a, b) => a[0] - b[0]);
      const e = V0(...cells[to].in) > V0(...cells[pair[k]].in) ? 1 : -1, corner = e > 0 ? vj[1] : vj[0], line = vs.map(([s, v]) => [s, v * e]);
      if (vs.at(-1)[0] - vs[0][0] < 0.9 * W || part[to]) { ok = false; break; }
      const deep = corner * e - Math.min(...line.map((q) => q[1])); // 弧線往盒身裡面退多深
      if (deep < 0.05 * W || deep > 0.5 * W || Math.abs(line[0][1] - corner * e) > 0.12 * deep + 1 || Math.abs(line.at(-1)[1] - corner * e) > 0.12 * deep + 1) { ok = false; break; }
      part[to] = { k, is: 'flap', e }; (ends[e] ||= { corner: corner * e, line: [], cell: [], deep: 0 }).line[k] = line; ends[e].cell[k] = to; ends[e].deep = Math.max(ends[e].deep, deep);
    }
    const list = Object.values(ends);
    if (!ok || !list.length || list.some((q) => !q.line[0] || !q.line[1])) continue;
    // 其他的都要是盒身外側的膠邊或插舌；只准剩一點碎片
    let odd = 0;
    cells.forEach((c, i) => {
      if (part[i]) return; const s = S0(...c.in), k = s < r[0][0] + 1 ? 0 : s > r[1][1] - 1 ? 1 : -1;
      if (k >= 0 && range(c, S0).reduce((a, b) => b - a) < 0.6 * W) part[i] = { k, is: 'tab' }; else { odd += c.area; part[i] = { k: s < mid ? 0 : 1, is: 'body' }; }
    });
    if (odd > 0.01 * total) continue;
    // 插卡：一側的長條在折線上有切口，另一側的插舌插得進去，不用上膠
    const slots = [[], []], tongues = [[], []];
    joins.forEach((j) => {
      const q = [j.a, j.b].map((i) => part[i]), n = q.findIndex((o) => o.is === 'tab'); if (n < 0 || q[1 - n].is !== 'body') return; const { k } = q[n];
      if (j.kind === 'cut' && j.len > 12) slots[k].push(j); if (j.kind === 'fold') { const v = [V0(...j.p), V0(...j.q)].sort((a, b) => a - b); tongues[k].push(v); }
    });
    const both = tongues.every((q) => q.length), slot = both ? [0, 1].find((k) => { // 切口落在兩段折線中間
      const gaps = joins.flatMap((j) => (j.kind === 'fold' && [part[j.a], part[j.b]].some((q) => q.is === 'tab' && q.k === k) ? j.runs.map(([a, b]) => [V0(cells[j.a].x[a], cells[j.a].y[a]), V0(cells[j.a].x[b], cells[j.a].y[b])].sort((x, y) => x - y)) : []));
      return slots[k].length && tongues[1 - k].every(([a, b]) => gaps.every(([x, y]) => Math.min(b, y) - Math.max(a, x) < 0.15 * (b - a)));
    }) ?? -1 : -1;
    return { both, slot, J, X, V, S0, V0, pair, part, ends, W, w, mid, vj, single: list.length === 1, edge: [r[0][0], r[1][1]], ...curve(ends, r, W) };
  }
  return null;
}
// 弧線的深度：把每一條的平均起來、左右對稱，再稍微抹平讀檔時的折點
function curve(ends, r, W) {
  let D = new Array(N + 1).fill(0), n = 0;
  for (const { line, corner } of Object.values(ends)) line.forEach((l, k) => { n += 2; for (let i = 0; i <= N; i++) { const q = corner - at(l, r[k][0] + (W * i) / N); D[i] += q; D[N - i] += q; } });
  D = D.map((q) => Math.max(0, q / n)); D[0] = D[N] = 0;
  for (let m = 0; m < 6; m++) D = D.map((q, i) => (i && i < N ? (D[i - 1] + 2 * q + D[i + 1]) / 4 : q));
  const h = W / N, slope = D.map((_, i) => (i === 0 ? (-3 * D[0] + 4 * D[1] - D[2]) / (2 * h) : i === N ? (3 * D[N] - 4 * D[N - 1] + D[N - 2]) / (2 * h) : (D[i + 1] - D[i - 1]) / (2 * h)));
  return { D, slope, lean: Math.max(1, Math.max(...slope.map(Math.abs)) / 0.93) }; // 弧線太彎時，鼓的高度要少一點，翼片也就不會完全垂直
}
function at(l, s) {
  if (s <= l[0][0]) return l[0][1]; if (s >= l.at(-1)[0]) return l.at(-1)[1];
  let a = 0, b = l.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (l[m][0] <= s) a = m; else b = m; }
  return mix(l[a][1], l[b][1], (s - l[a][0]) / (l[b][0] - l[a][0] || 1));
}

// 展開圖上的網格：沿著 s 切成細條，彎起來才會平滑。和折到哪裡無關，每個刀模只算一次
function mesh(plan) {
  const { arch: A, faces, d } = plan, step = A.W / 40, cut = (s) => Math.ceil((s - A.mid) / step - 1e-6);
  return (A.mesh ||= faces.map((f) => {
    const pts = f.xy.map((q) => { const x = q.x + d.w / 2, y = d.h / 2 - q.y; return [A.S0(x, y), A.V0(x, y), x, y]; }), v = [], had = new Map(), tri = [], walls = [];
    const add = (q) => { const key = `${Math.round(q[0] * 1e3)},${Math.round(q[1] * 1e3)}`; if (!had.has(key)) had.set(key, v.push(q) - 1); return had.get(key); };
    const mid = (p, q, s) => { const u = (s - p[0]) / (q[0] - p[0]); return p.map((a, i) => (i ? mix(a, q[i], u) : s)); };
    for (const t of f.tri) {
      let rest = t.map((i) => pts[i]); const lo = Math.min(...rest.map((q) => q[0])), hi = Math.max(...rest.map((q) => q[0]));
      const lines = []; for (let i = cut(lo + 1e-4); A.mid + i * step < hi - 1e-4; i++) lines.push(A.mid + i * step);
      const half = (poly, s, left) => { const o = []; poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], a = left ? p[0] <= s : p[0] >= s, b = left ? q[0] <= s : q[0] >= s; if (a) o.push(p); if (a !== b && p[0] !== s && q[0] !== s) o.push(mid(p, q, s)); }); return o; };
      for (const s of [...lines, null]) {
        const now = s === null ? rest : half(rest, s, true); if (s !== null) rest = half(rest, s, false);
        const k = now.map(add); for (let i = 2; i < k.length; i++) if (k[0] !== k[i - 1] && k[i] !== k[i - 1] && k[0] !== k[i]) tri.push([k[0], k[i - 1], k[i]]);
      }
    }
    for (const [a, b] of f.walls) {
      const p = pts[a], q = pts[b]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3) continue;
      const lo = Math.min(p[0], q[0]), hi = Math.max(p[0], q[0]), l = [p]; if (hi - lo > 1e-3) { const m = []; for (let i = cut(lo + 1e-4); A.mid + i * step < hi - 1e-4; i++) m.push(mid(p, q, A.mid + i * step)); if (p[0] > q[0]) m.reverse(); l.push(...m); } l.push(q);
      for (let i = 1; i < l.length; i++) walls.push([l[i - 1], l[i]]);
    }
    return { v, tri, walls };
  }));
}

// 折到 p 時的樣子：回傳一個函式，把展開圖上的一點換成立體的位置（s、v、z）與印刷面的方向
function posing(plan, t, p) {
  const { arch: A, base, sign } = plan, { W } = A, front = A.part[base].k, gap = 1.12 * t, lay = A.both ? gap / 2 : 0, g = gap + lay; // 兩側都有膠邊或插舌時，中間要夾兩層
  const tabs = [0, 1].map((k) => (A.slot === 1 - k ? soft(p, 0.2, 0.5) : soft(p, 0, 0.22))), shut = soft(p, 0.06, 0.5), puff = soft(p, 0.5, 0.74), first = soft(p, 0.7, 0.87), last = soft(p, 0.84, 1), full = 2 * Math.atan(1 / A.lean);
  // 盒身的截面：從中間的折線往外量 q，x 是量到的水平距離、z 是鼓起的高度
  const zs = A.D.map((q) => (q * puff) / A.lean), ks = A.slope.map((q) => (q * puff) / A.lean), xs = [0]; for (let i = 1; i <= N; i++) { const m = (ks[i] + ks[i - 1]) / 2; xs[i] = xs[i - 1] + (W / N) * Math.sqrt(1 - m * m); }
  const look = (l, q) => { const u = Math.min(N, Math.max(0, (q / W) * N)), i = Math.min(N - 1, Math.floor(u)); return mix(l[i], l[i + 1], u - i); };
  const arc = (k, q) => { const e = k ? 1 : -1, m = look(ks, q); return { e, x: e * look(xs, q), z: look(zs, q), a: -e * Math.asin(Math.max(-1, Math.min(1, m))), m }; };
  const roll = (k, c) => { if (k === front) return c; const th = (k ? 1 : -1) * Math.PI * shut, C = Math.cos(th), Z = Math.sin(th); return { ...c, x: c.x * C + c.z * Z, z: c.z * C - c.x * Z, a: c.a + th, nx: c.nx * C + c.nz * Z, nz: c.nz * C - c.nx * Z }; };
  const nor = (c) => ({ ...c, nx: Math.sin(c.a), nv: 0, nz: Math.cos(c.a) });
  const skin = (k, q) => { const c = arc(k, q); return nor({ ...c, x: c.x + g * Math.sin(c.a), z: c.z + g * Math.cos(c.a) }); };
  const wing = (k, r) => { // 膠邊、插舌：折進去夾在兩片中間，撐開之後跟著對面那一片彎
    const e = k ? 1 : -1;
    if (puff > 0) { const c = arc(k, W - r); const a = e * Math.PI - c.a; return nor({ e, x: c.x + lay * Math.sin(a), z: -c.z + lay * Math.cos(a), a }); }
    const th = e * Math.PI * tabs[k], C = Math.cos(th), Z = Math.sin(th), x = e * r, z = (g + lay) / 2; return nor({ e, x: e * W + x * C + z * Z, z: (g - lay) / 2 + z * C - x * Z, a: th });
  };
  const fold = (e, k) => (A.ends[e].inner === k ? first : last);
  const point = (i, s, v) => {
    const { k, is, e } = A.part[i], own = A.w[k], q = (k ? s - A.mid : A.mid - s) * (is === 'tab' ? 1 : W / own); // 兩片差不到 1 mm 時當成一樣寬
    let c, w = v;
    if (is === 'tab') {
      c = wing(k, Math.max(0, q - own));
      for (const f of Object.keys(A.ends)) { const E = A.ends[f], lim = E.corner - look(A.D, W + own - q) - 1.6 * t; if (v * f > lim) w = mix(v * f, lim, first) * f; } // 不會頂到往內壓的翼片
    } else {
      c = skin(k, q);
      if (is === 'flap') {
        const E = A.ends[e], h = fold(e, k), phi = full * h, C = Math.cos(phi), Z = Math.sin(phi), wc = at(E.line[k], s), m = c.m, X = Math.sqrt(1 - m * m), D = -look(A.slope, q); let r = Math.max(0, v * e - wc);
        if (h > 0) r = mix(r, Math.min(r, Math.max(0, (2 * c.z - 1.05 * t) / Math.max(0.2, Math.sin(full)))), h);
        // 印刷面的方向：弧面本身的斜度加上翼片轉過的角度
        let nx = -c.e * (D * (1 - C) * Z + (m + D * Z) * C), nw = X * Z, nz = X * C; const l = Math.hypot(nx, nw, nz) || 1; nx /= l; nw /= l; nz /= l;
        const back = E.inner === k ? 1.1 * t * h * soft(r, 0, Math.max(3, 4 * t)) : 0; // 先壓進去的那一片讓開一層紙
        c = { ...c, x: c.x - nx * back, z: c.z - r * Z - nz * back, nx, nz, nv: nw * e }; w = (wc + r * C - nw * back) * e;
      }
    }
    c = roll(k, c);
    return sign < 0 ? { x: c.x, v: w, z: -c.z, nx: -c.nx, nv: -c.nv, nz: c.nz } : { x: c.x, v: w, z: c.z, nx: c.nx, nv: c.nv, nz: c.nz };
  };
  // 直的折角：從一片的邊繞到另一片的邊
  const bend = (k) => (k < 0 ? [roll(front, skin(front, 0)), roll(1 - front, skin(1 - front, 0)), front ? -1 : 1] : [roll(k, skin(k, W)), roll(k, wing(k, 0)), k ? 1 : -1]);
  return { point, bend, sign, bent: (kind, i) => (kind === 'mid' ? shut : kind === 'tab' ? tabs[A.part[i].k] : fold(A.part[i].e, A.part[i].k)) > 0.02 };
}

// 哪一片先壓進去：有指孔的（面積比較小）最後壓、留在外面，才拉得開
export function archPlan(plan) {
  const { arch: A, S: { cells } } = plan;
  for (const E of Object.values(A.ends)) { const [a, b] = E.cell.map((i) => cells[i].area); E.inner = Math.abs(a - b) > 0.004 * Math.max(a, b) ? (a > b ? 0 : 1) : 1 - A.part[plan.base].k; }
  const e = A.ends[1] ? 1 : -1; plan.lead = A.single ? Math.round(90 - Math.atan2(-A.V[1] * e, A.V[0] * e) / RAD) : 0; plan.side = A.single; plan.vertical = A.single; // 筒形立牌：封口那一端朝上
}

export function archSheet(plan, d, t, mats, p, turned, cellNear) {
  const { arch: A } = plan, { point, bend, sign, bent } = posing(plan, t, p), out = new Buf(), inn = new Buf(), rim = new Buf(), g = new THREE.Group(), half = t / 2, px = 1.5 / 2048;
  const U = (x) => Math.min(1 - px, Math.max(px, x / d.w)), Y = (y) => Math.min(1 - px, Math.max(px, 1 - y / d.h));
  const ex = new THREE.Vector3(A.X[0], -A.X[1], 0), ev = new THREE.Vector3(A.V[0], -A.V[1], 0), P = new THREE.Vector3(), Q = new THREE.Vector3();
  const put3 = (o, x, v, z) => o.set(0, 0, z).addScaledVector(ex, x).addScaledVector(ev, v), go = (c, h, o) => { put3(o, c.x + c.nx * h, c.v + c.nv * h, c.z + c.nz * h); return o; }, dir = (c, o, m = 1) => put3(o, c.nx * m, c.nv * m, c.nz * m);
  mesh(plan).forEach((f, i) => {
    const a0 = out.k, b0 = inn.k;
    for (const [s, v, x, y] of f.v) { const c = point(i, s, v); out.v(go(c, half, P), dir(c, Q), U(x), Y(y)); inn.v(go(c, -half, P), dir(c, Q, -1), 1 - U(x), Y(y)); }
    for (const [a, b, c] of f.tri) { out.i.push(a0 + a, a0 + b, a0 + c); inn.i.push(b0 + a, b0 + c, b0 + b); }
    for (const [p0, p1] of f.walls) {
      const a = point(i, p0[0], p0[1]), b = point(i, p1[0], p1[1]), q = [go(a, half, new THREE.Vector3()), go(b, half, new THREE.Vector3()), go(b, -half, new THREE.Vector3()), go(a, -half, new THREE.Vector3())];
      const n = q[1].clone().sub(q[0]).cross(dir(a, new THREE.Vector3())).normalize(), ua = U(p0[2]), va = Y(p0[3]), ub = U(p1[2]), vb = Y(p1[3]);
      rim.quad(rim.v(q[0], n, ua, va), rim.v(q[1], n, ub, vb), rim.v(q[2], n, ub, vb), rim.v(q[3], n, ua, va));
    }
  });
  const xy = (s, v) => [s * A.X[0] + v * A.V[0], s * A.X[1] + v * A.V[1]];
  const turn = (k, s, runs) => {
    const [a, b, e] = bend(k), n = 10, da = b.a - a.a, way = []; if (Math.abs(da) < 1e-3) return; let x = 0, z = 0; way.push([0, 0]);
    for (let i = 0; i < n; i++) { const q = a.a + (da * (i + 0.5)) / n; x += e * Math.cos(q); z -= e * Math.sin(q); way.push([x, z]); }
    const L = Math.hypot(b.x - a.x, b.z - a.z) / (Math.hypot(x, z) || 1), cx = b.x - a.x - x * L, cz = b.z - a.z - z * L;
    for (const [v0, v1] of runs) {
      const [x0, y0] = xy(s, v0), [x1, y1] = xy(s, v1); let was;
      way.forEach(([wx, wz], i) => {
        const u = i / n, q = a.a + da * u, c = { x: a.x + wx * L + cx * u, z: (a.z + wz * L + cz * u) * sign, nx: Math.sin(q) * sign, nv: 0, nz: Math.cos(q) }, l = [];
        for (const [v, x2, y2] of [[v0, x0, y0], [v1, x1, y1]]) { c.v = v; const no = dir(c, new THREE.Vector3()), o = go(c, half, new THREE.Vector3()), j = go(c, -half, new THREE.Vector3()); l.push(out.v(o, no, U(x2), Y(y2)), inn.v(j, no.clone().negate(), 1 - U(x2), Y(y2)), o, j); }
        if (was) {
          if (e > 0) { out.quad(was[0], l[0], l[4], was[4]); inn.quad(was[1], was[5], l[5], l[1]); } else { out.quad(l[0], was[0], was[4], l[4]); inn.quad(l[1], l[5], was[5], was[1]); }
          for (const [o, m] of [[0, -1], [4, 1]]) { const no = ev.clone().multiplyScalar(m), r = [was[o + 2], l[o + 2], l[o + 3], was[o + 3]].map((w) => rim.v(w, no, U(o ? x1 : x0), Y(o ? y1 : y0))); if ((m > 0) === (e > 0)) rim.quad(r[3], r[2], r[1], r[0]); else rim.quad(r[0], r[1], r[2], r[3]); }
        }
        was = l;
      });
    }
  };
  const runs = (j) => j.runs.map(([a, b]) => { const c = plan.S.cells[j.a]; return [A.V0(c.x[a], c.y[a]), A.V0(c.x[b], c.y[b])].sort((q, r) => q - r); });
  turn(-1, A.mid, runs(A.J));
  for (const j of plan.S.joins) { if (j.kind !== 'fold' || j === A.J) continue; const q = [j.a, j.b].map((i) => A.part[i]), w = q.find((r) => r.is === 'tab'); if (w && q.some((r) => r.is === 'body')) turn(w.k, A.edge[w.k], runs(j)); }
  // 弧線的折角：外側從盒身的面圓順地包到翼片的面，不會露出縫
  for (const [side, E] of Object.entries(A.ends)) E.line.forEach((l, k) => {
    const e = +side, step = A.W / 40, S = l.map((q) => q[0]), n = 4; for (let i = Math.ceil((l[0][0] - A.mid) / step); A.mid + i * step < l.at(-1)[0]; i++) S.push(A.mid + i * step);
    let was; S.sort((q, r) => q - r).forEach((s, i) => {
      if (i && s - S[i - 1] < 1e-3) return;
      const v = at(l, s) * e, [x, y] = xy(s, v), a = point(A.pair[k], s, v), b = point(E.cell[k], s, v), n0 = dir(a, new THREE.Vector3()), n1 = dir(b, new THREE.Vector3()), o = go(a, 0, new THREE.Vector3()), row = [];
      for (let j = 0; j <= n; j++) { const m = n0.clone().lerp(n1, j / n).normalize(); row.push(out.v(o.clone().addScaledVector(m, half), m, U(x), Y(y))); }
      if (was) for (let j = 0; j < n; j++) if (e > 0) out.quad(was[j], row[j], row[j + 1], was[j + 1]); else out.quad(was[j + 1], row[j + 1], row[j], was[j]);
      was = row;
    });
  });
  // 還沒折的折線看得到壓痕：切成小段，每一段貼著所在的地方
  const still = [], basis = new THREE.Matrix4();
  for (const [x1, y1, x2, y2] of d.folds) {
    const l = Math.hypot(x2 - x1, y2 - y1), n = Math.max(1, Math.ceil(l / (p > 0 ? A.W / 30 : 1e9)));
    for (let k = 0; k < n; k++) {
      const line = [mix(x1, x2, k / n), mix(y1, y2, k / n), mix(x1, x2, (k + 1) / n), mix(y1, y2, (k + 1) / n)], mx = (line[0] + line[2]) / 2, my = (line[1] + line[3]) / 2, s = A.S0(mx, my), v = A.V0(mx, my), i = cellNear(plan, mx, my), q = A.part[i];
      if (Math.abs(s - A.mid) < 0.6 ? bent('mid') : Math.abs(s - A.edge[q.k]) < 0.6 ? bent('tab', i) : [1, -1].some((e) => { const E = A.ends[e]; return E && Math.abs(at(E.line[q.k], s) - v * e) < 0.8 && bent('flap', E.cell[q.k]); })) continue;
      const h = 0.05, c = point(i, s, v), a = point(i, s + h, v), b = point(i, s - h, v), C = go(c, 0, new THREE.Vector3()), nz = dir(c, new THREE.Vector3()).normalize(), tx = go(a, 0, new THREE.Vector3()).sub(go(b, 0, P)); tx.addScaledVector(nz, -tx.dot(nz)).normalize();
      const ty = nz.clone().cross(tx), fx = ex.clone().multiplyScalar(ex.x).addScaledVector(ev, 0); // 展開圖的 x、y 方向換成這裡的方向
      fx.copy(tx).multiplyScalar(ex.x).addScaledVector(ty, ev.x); const fy = tx.clone().multiplyScalar(ex.y).addScaledVector(ty, ev.y);
      basis.makeBasis(fx, fy, nz); const o = C.sub(new THREE.Vector3(mx - d.w / 2, d.h / 2 - my, 0).applyMatrix4(basis)); still.push({ line, m: basis.clone().setPosition(o) });
    }
  }
  // 擺放：轉到位、放回中間、最低點貼著桌面
  const box = new THREE.Box3(), pos = out.p.concat(inn.p); for (let i = 0; i < pos.length; i += 3) box.expandByPoint(P.set(pos[i], pos[i + 1], pos[i + 2]).applyMatrix4(turned));
  const o = box.getCenter(new THREE.Vector3()), all = new THREE.Matrix4().makeTranslation(-o.x, -o.y, -box.min.z).multiply(turned);
  const add = (b, mat) => { const geo = b.geo(); geo.applyMatrix4(all); const q = new THREE.Mesh(geo, mat); g.add(q); return q; };
  add(out, mats.out); const back = add(inn, mats.in); if (p > 0.3) pushBack(back); add(rim, mats.edge);
  for (const q of still) q.m.premultiply(all);
  return { group: g, still, M: plan.S.cells.map(() => all) };
}
