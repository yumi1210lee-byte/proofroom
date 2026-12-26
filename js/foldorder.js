// 折起的先後順序：把折的過程先試走一遍，找出互相穿過的兩片紙，再調整那幾片「什麼時候折」。
// 只動途中的時間，攤平與折好的樣子都不變；沒有互穿的刀模只多花一次檢查。
const STEP = 24, FULL = 420; // 途中取幾個時間點、最多試幾種順序

// 每一片的點與三角形先攤成平的陣列，之後反覆計算才快
const packOf = (plan) => plan.faces.map((f, i) => (plan.gone.has(i) ? null : { n: f.xy.length, x: Float64Array.from(f.xy, (q) => q.x), y: Float64Array.from(f.xy, (q) => q.y), tri: f.tri, w: new Float64Array(f.xy.length * 3), b: new Float64Array(6), d: new Float64Array(f.xy.length) }));

function lay(f, e) {
  const { w, b } = f; b[0] = b[1] = b[2] = 1e9; b[3] = b[4] = b[5] = -1e9;
  for (let k = 0, o = 0; k < f.n; k++) for (let r = 0; r < 3; r++, o++) {
    const v = (w[o] = e[r] * f.x[k] + e[4 + r] * f.y[k] + e[12 + r]);
    if (v < b[r]) b[r] = v; if (v > b[3 + r]) b[3 + r] = v;
  }
  f.e = e;
}
// g 的每一點到 f 所在平面的距離；回傳較淺那一側的深度
function depth(g, f) {
  const e = f.e, c = e[8] * e[12] + e[9] * e[13] + e[10] * e[14]; let lo = 1e9, hi = -1e9;
  for (let k = 0, o = 0; k < g.n; k++, o += 3) { const v = (g.d[k] = e[8] * g.w[o] + e[9] * g.w[o + 1] + e[10] * g.w[o + 2] - c); if (v < lo) lo = v; if (v > hi) hi = v; }
  return Math.min(hi, -lo);
}
// 三角形被另一片的平面切到的範圍（投影在交線方向 u 上）
function cut(f, t, u) {
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3], p = f.d[a], q = f.d[b]; if (p * q >= 0) continue;
    const s = p / (p - q), A = a * 3, B = b * 3, v = u[0] * (f.w[A] + (f.w[B] - f.w[A]) * s) + u[1] * (f.w[A + 1] + (f.w[B + 1] - f.w[A + 1]) * s) + u[2] * (f.w[A + 2] + (f.w[B + 2] - f.w[A + 2]) * s);
    if (v < lo) lo = v; if (v > hi) hi = v;
  }
  return hi > lo ? [lo, hi] : null;
}
// 兩片互穿的程度：交線長度 × 深度（mm²）；只是擦到、或紙厚以內的不算
function clash(a, b, slack) {
  for (let r = 0; r < 3; r++) if (a.b[r] > b.b[3 + r] || b.b[r] > a.b[3 + r]) return 0;
  const D = Math.min(depth(a, b), depth(b, a)); if (D < slack) return 0;
  const p = a.e, q = b.e, u = [p[9] * q[10] - p[10] * q[9], p[10] * q[8] - p[8] * q[10], p[8] * q[9] - p[9] * q[8]], l = Math.hypot(...u); if (l < 1e-3) return 0;
  u[0] /= l; u[1] /= l; u[2] /= l;
  const A = a.tri.map((t) => cut(a, t, u)).filter(Boolean), B = b.tri.map((t) => cut(b, t, u)).filter(Boolean); let L = 0;
  for (const [s, e] of A) for (const [m, n] of B) L += Math.max(0, Math.min(e, n) - Math.max(s, m));
  return L < 2 ? 0 : L * D * (D > 3.5 ? 1 : 0.2); // 淺的看不太出來，先處理深的
}

export function untangle(plan, place) {
  const { hinge, order, up, webs, gussets, t } = plan, F = packOf(plan), n = F.length, slack = 1.2 + t * 1.15;
  const near = (a, b) => hinge[a]?.from === b || hinge[b]?.from === a, pair = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (F[a] && F[b] && !near(a, b)) pair.push([a, b]);
  const at = (p, sum, base) => {
    const M = place(plan, p); F.forEach((f, i) => { if (f) lay(f, M[i].elements); });
    for (let k = 0; k < pair.length; k++) { const [a, b] = pair[k]; if (M[a] === M[b]) continue; const v = clash(F[a], F[b], slack) - (base ? base[k] : 0); if (v > 0) sum(k, v); }
  };
  // 折好時本來就碰在一起的（扣合、插入），途中不超過那個程度就不算
  const done = new Float64Array(pair.length); at(1, (k, v) => { done[k] = v * 1.2 + 5; });
  let tried = 0, fine = 1; // fine：取樣加密幾倍，免得互穿剛好落在兩個取樣點中間
  const look = (stop = Infinity, step = STEP * fine) => {
    tried += step / STEP; const top = new Map(); let all = 0;
    for (let s = 1; s < step && all < stop; s++) at(s / step, (k, v) => { all += v / step; const o = top.get(k) || 0; if (v > o) { top.set(k, v); all += (v - o) * 0.5; } }, done);
    return { all, top };
  };
  let now = look(Infinity, STEP * 2); if (now.all < 12) return;
  const first = hinge.map((h) => h?.win), start = look(Infinity, STEP * 5).all; now = look();
  const fixed = new Set([...gussets.flatMap(({ T, g, roof }) => [T, g, roof]), ...(plan.keep || [])]), tied = new Set((plan.hooks || []).flatMap((h) => [h.a, h.s]));
  const free = (i) => { const h = hinge[i]; return h?.d && Math.abs(h.angle) > 1 && (!h.swing || h.swing === 'tuck') && !h.lock && !fixed.has(i) && !tied.has(i); };
  const path = (i) => { const r = []; for (let k = i; up[k]; k = up[k].from) r.push(k); return r; };
  const kids = order.map(() => []); for (const i of order) if (up[i]) kids[up[i].from].push(i);
  const under = (i) => kids[i].flatMap((k) => [k, ...under(k)]), area = plan.S.cells.map((c) => c.area), win = (i) => hinge[i].win;
  const same = (i) => order.filter((k) => free(k) && hinge[k].win.every((v, q) => Math.abs(v - win(i)[q]) < 1e-6) && Math.abs(Math.abs(hinge[k].angle) - Math.abs(hinge[i].angle)) < 1 && Math.abs(area[k] / area[i] - 1) < 0.03); // 左右對稱的一起動
  // 防塵角片要等兩面牆都立好才倒下
  const ring = plan.keep?.size ? [...(plan.ring || [])].filter((i) => hinge[i]?.d && !plan.keep.has(i)).map((i) => [i, hinge[i].win[1] + 0.05]) : []; // 順序固定的那幾片是等盒身圍好才折的，盒身不能拖到後面
  const sound = () => ring.every(([i, e]) => hinge[i].win[1] <= e) && webs.every(({ A, P, Q }) => A.win[0] >= Math.min(A.first ??= A.win[0] - Math.max(P.win[1], Q.win[1]), -0.001) + Math.max(P.win[1], Q.win[1]) - 1e-6);
  sound();
  const seen = new Set();
  while (tried < FULL) {
    const next = now.all >= 12 && [...now.top].sort((a, b) => b[1] - a[1]).find(([k]) => !seen.has(k));
    if (!next) { if (fine === 5) break; fine = fine === 1 ? 2 : 5; now = look(); seen.clear(); continue; }
    const [a, b] = pair[next[0]], pa = path(a), pb = path(b), A = pa.filter((i) => !pb.includes(i) && free(i)), B = pb.filter((i) => !pa.includes(i) && free(i));
    const was = hinge.map((h) => h?.win), plans = [], key = new Set();
    // 把 i（和它帶著的翼片）的時間改成 w
    const shift = (i, w, deep, all) => {
      const [s, e] = win(i), k = (w[1] - w[0]) / (e - s || 1), out = new Map();
      for (const g of all ? same(i) : [i]) { out.set(g, w); if (deep) for (const c of under(g)) if (hinge[c]?.d && !hinge[c].lock && !fixed.has(c)) out.set(c, hinge[c].win.map((v) => Math.min(1, Math.max(0, w[0] + (v - s) * k)))); }
      return out;
    };
    const add = (...maps) => { const m = new Map(maps.flatMap((q) => [...q])), id = [...m].map(([i, w]) => i + ':' + w.map((v) => v.toFixed(2))).sort().join(); if (![...m.values()].every((w) => w[1] - w[0] > 0.07) || key.has(id)) return; key.add(id); plans.push(m); };
    for (const deep of [true, false]) for (const all of [true, false]) {
      for (const i of A) for (const j of B) {
        const [s, e] = win(i), [u, v] = win(j), lo = Math.min(s, u), hi = Math.max(e, v), m = (lo + hi) / 2, o = (hi - lo) * 0.08;
        add(shift(i, [lo, m + o], deep, all), shift(j, [m - o, hi], deep, all)); add(shift(j, [lo, m + o], deep, all), shift(i, [m - o, hi], deep, all));
        for (const [x, y] of [[i, j], [j, i]]) {
          const [s1, e1] = win(x), [s2, e2] = win(y), l = e1 - s1;
          add(shift(x, [Math.min(e2, 0.88), Math.min(1, Math.max(e2 + l, 1 - l > e2 ? 0 : 1))], deep, all)); // 等對方折完
          add(shift(x, [Math.max(0, s2 - l), Math.max(0.12, s2)], deep, all)); // 搶在對方之前
          add(shift(x, [(s2 + e2) / 2, Math.min(1, (s2 + e2) / 2 + l)], deep, all));
        }
      }
      // 對方的順序是固定的：只動自己這一片，等它折完或搶在它之前
      for (const [mine, other] of [[A, pb.filter((i) => !pa.includes(i))], [B, pa.filter((i) => !pb.includes(i))]]) for (const i of mine) for (const j of other) if (fixed.has(j) && hinge[j]?.d) {
        const [s, e] = win(i), [u, v] = win(j), l = e - s;
        add(shift(i, [Math.min(v, 0.88), Math.min(1, v + l)], deep, all)); add(shift(i, [Math.max(0, u - l), Math.max(0.12, u)], deep, all)); add(shift(i, [0, 0.2], deep, all));
      }
      for (const i of [...A, ...B]) { const [s, e] = win(i); for (const d of [-0.2, -0.1, 0.1, 0.2]) add(shift(i, [Math.max(0, s + d), Math.min(1, e + d)], deep, all)); }
    }
    let best = null;
    for (const m of plans) {
      if (tried >= FULL) break;
      for (const [i, w] of m) hinge[i].win = w;
      if (sound()) { const r = look(best ? best.all : now.all); if (r.all < (best ? best.all : now.all * 0.93)) best = { ...r, m }; }
      hinge.forEach((h, i) => { if (h) h.win = was[i]; });
      if (best && best.all < 12) break;
    }
    if (best) { for (const [i, w] of best.m) hinge[i].win = w; now = best; seen.clear(); } else seen.add(next[0]);
  }
  if (look(Infinity, STEP * 5).all >= start) hinge.forEach((h, i) => { if (h) h.win = first[i]; }); // 用更密的取樣再看一次，沒有比較好就照原本的
  plan.tried = tried;
}
