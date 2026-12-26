// 互相扣住的耳朵：折好之後，一片上的切口（或邊上的窄缺口）正好對著另一片的缺口，兩片就會互相穿過去。
// 找出這些地方，把鉤口外面那一小段（鉤頭）換到另一片的另一側
import * as THREE from 'three';
import { inRing } from './net.js';

const hyp = Math.hypot;
const edgeDist = (P, x, y) => { let m = 1e9; for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; m = Math.min(m, hyp(ax + dx * t - x, ay + dy * t - y)); } return m; };

// 邊上的窄缺口：開口 14 mm 以內、深度明顯大於開口。m 開口中點、e 最裡面
function nicksOf(c) {
  if (c.nicks) return c.nicks;
  const P = c.pts, out = (c.nicks = []); let L = 0, sum = 0; for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length]; L += hyp(b[0] - a[0], b[1] - a[1]); sum += a[0] * b[1] - b[0] * a[1]; }
  const s = Math.sign(sum); if (!P.some((b, k) => { const a = P[(k + P.length - 1) % P.length], q = P[(k + 1) % P.length], u = hyp(b[0] - a[0], b[1] - a[1]), v = hyp(q[0] - b[0], q[1] - b[1]); return ((b[0] - a[0]) * (q[1] - b[1]) - (b[1] - a[1]) * (q[0] - b[0])) * s < -0.1 * u * v; })) return out; // 沒有凹進去的角
  const st = Math.max(1, L / 420), S = []; let at = 0;
  for (let k = 0; k < P.length; k++) { const a = P[k], b = P[(k + 1) % P.length], l = hyp(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / st)); for (let u = 0; u < n; u++) S.push([a[0] + ((b[0] - a[0]) * u) / n, a[1] + ((b[1] - a[1]) * u) / n, at + (l * u) / n]); at += l; }
  const n = S.length, all = []; if (n > 1500) return out;
  for (let a = 0; a < n; a++) for (let k = 1; k < n; k++) {
    const e = (a + k) % n, arc = (S[e][2] - S[a][2] + L) % L; if (arc < 9) continue; if (arc > 90 || arc > L * 0.45) break;
    const w = hyp(S[a][0] - S[e][0], S[a][1] - S[e][1]); if (w > 14 || arc < 2.4 * w + 5) continue;
    const x = (S[a][0] + S[e][0]) / 2, y = (S[a][1] + S[e][1]) / 2, q = S[(a + Math.round(k / 2)) % n]; if ((w > 0.4 && inRing(P, x, y)) || hyp(q[0] - x, q[1] - y) < arc * 0.32) continue;
    all.push({ m: [x, y], e: [q[0], q[1]], w, arc });
  }
  for (const q of all.sort((a, b) => b.arc - a.arc)) if (!out.some((o) => hyp(o.e[0] - q.e[0], o.e[1] - q.e[1]) < 8 || hyp(o.m[0] - q.m[0], o.m[1] - q.m[1]) < 8)) out.push(q);
  if (out.length > 4) out.length = 0; // 鋸齒、花邊
  return out;
}
// 往裡凹的尖角（外面的夾角小於 125°）：蘑菇頭的脖子、圓鉤的根部
function cornersOf(c) {
  if (c.corners) return c.corners;
  const P = c.pts, n = P.length, out = (c.corners = []), s = Math.sign(P.reduce((v, a, k) => v + a[0] * P[(k + 1) % n][1] - P[(k + 1) % n][0] * a[1], 0)); if (n < 6 || n > 900) return out;
  const go = (k, w) => { let l = 0, i = k; const o = P[k]; for (let m = 0; m < n && l < 2.5; m++) { const j = (i + w + n) % n; l += hyp(P[j][0] - P[i][0], P[j][1] - P[i][1]); i = j; } const x = P[i][0] - o[0], y = P[i][1] - o[1], q = hyp(x, y) || 1; return [x / q, y / q]; };
  for (let k = 0; k < n; k++) { const a = go(k, -1), b = go(k, 1), x = (-a[0] * b[1] + a[1] * b[0]) * s, t = a[0] * b[0] + a[1] * b[1]; if (x < 0.02 && t > -0.57) { const o = out.findIndex((q) => hyp(q.e[0] - P[k][0], q.e[1] - P[k][1]) < 3); if (o < 0) out.push({ e: P[k], t }); else if (t > out[o].t) out[o] = { e: P[k], t }; } }
  return out;
}
// 一片上所有能讓別片穿過去的切口：邊上的缺口、從邊上切進去的一刀（open），以及整條都在面板裡的一刀
function cutsOf(S, i, rings) {
  const c = S.cells[i]; if (c.cuts) return c.cuts; const rim = (x, y) => rings.some((q) => edgeDist(q, x, y) < 0.8);
  const l = (c.cuts = nicksOf(c).map((q) => ({ e: q.e, m: q.m, open: true })));
  for (const [x1, y1, x2, y2] of S.slits || []) {
    const n = hyp(x2 - x1, y2 - y1); if (n < 5 || n > 90 || !inRing(c.pts, (x1 + x2) / 2 + 0.013, (y1 + y2) / 2 + 0.007)) continue;
    const ox = (-(y2 - y1) / n) * 0.35, oy = ((x2 - x1) / n) * 0.35, mx = (x1 + x2) / 2, my = (y1 + y2) / 2; if (!inRing(c.pts, mx + ox, my + oy) || !inRing(c.pts, mx - ox, my - oy)) continue; // 隔開兩片的切線不算
    const a = rim(x1, y1), b = rim(x2, y2); if (a && b) continue;
    l.push(b ? { e: [x1, y1], m: [x2, y2], open: true } : { e: [x2, y2], m: [x1, y1], open: a });
  }
  return l;
}
const chords = (P, x, y, ux, uy) => { // 直線穿過多邊形的各段
  const t = []; for (let i = 0; i < P.length; i++) { const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length], a = (ax - x) * -uy + (ay - y) * ux, b = (bx - x) * -uy + (by - y) * ux; if (a > 0 === b > 0) continue; const k = a / (a - b); t.push((ax + (bx - ax) * k - x) * ux + (ay + (by - ay) * k - y) * uy); }
  t.sort((a, b) => a - b); const r = []; for (let i = 0; i + 1 < t.length; i += 2) r.push([t[i], t[i + 1]]); return r;
};

// 折好的位置 M。回傳每一處：a 穿過去的那一片、s 被穿過的那一片、鉤口在 a 上的直線（p、u、n 指向鉤頭）
export function hooksOf(plan, M) {
  const { S, d, hinge, up } = plan, { cells } = S, W = d.w / 2, H = d.h / 2, out = [], v = new THREE.Vector3(), Z = M.map((m) => m && new THREE.Vector3(m.elements[8], m.elements[9], m.elements[10]));
  const rings = d.rings.map((q) => { const l = []; for (let i = 0; i < q.length; i += 2) l.push([q[i], q[i + 1]]); return l; }), ok = cells.map((c, i) => c.area > 60 && !!M[i]), root = (i) => up[i]?.root ?? i, tips = cells.map((c, i) => (ok[i] && hinge[i]?.d ? cutsOf(S, i, rings).filter((q) => q.open).concat(cornersOf(c)) : []));
  const to = (m, [x, y]) => { v.set(x - W, H - y, 0).applyMatrix4(m); return [v.x + W, H - v.y, v.z]; };
  cells.forEach((sc, s) => {
    if (!ok[s]) return; const cuts = cutsOf(S, s, rings); if (!cuts.length) return;
    cells.forEach((ac, a) => {
      if (a === s || !tips[a].length || root(a) !== root(s) || up[a].from === s || up[s]?.from === a || Math.abs(Z[a].dot(Z[s])) < 0.995) return;
      const m = M[a].clone().invert().multiply(M[s]);
      for (const c of cuts) {
        const e = to(m, c.e), o = to(m, c.m); if (Math.abs(e[2]) > 3.5 || Math.abs(o[2]) > 3.5) continue;
        const len = hyp(o[0] - e[0], o[1] - e[1]), ux = (o[0] - e[0]) / len, uy = (o[1] - e[1]) / len; let best = null;
        for (let k = -6; k <= 6; k++) for (let [q, w] of chords(ac.pts, e[0] - uy * k, e[1] + ux * k, ux, uy)) {
          const px = e[0] - uy * k, py = e[1] + ux * k;
          // 自己也是一刀切開的：切開的那一段不算
          for (const g of tips[a]) { if (!g.m) continue; const at = ([x, y]) => [(x - px) * ux + (y - py) * uy, Math.abs((x - px) * -uy + (y - py) * ux)], A = at(g.e), B = at(g.m); if (A[1] > 2.5 || B[1] > 2.5 || A[0] < q || A[0] > w) continue; if (B[0] > A[0]) w = A[0]; else q = A[0]; }
          if (w - q < 3 || q < -4 || q > len - 2 || w > len + (c.open ? 16 : 4)) continue;
          if (![q, w].some((g) => tips[a].some(({ e: [x, y] }) => hyp(px + ux * g - x, py + uy * g - y) < 5))) continue;
          const f = w - q + Math.abs(k) * 0.6; if (!best || f < best.f) best = { f, x: px + (ux * (q + w)) / 2, y: py + (uy * (q + w)) / 2, w: w - q };
        }
        if (!best) continue;
        const j = up[a].join.mid, g = (j[0] - best.x) * -uy + (j[1] - best.y) * ux > 0 ? -1 : 1; // 鉤頭在折線的另一邊
        if (!out.some((h) => h.a === a && h.s === s && hyp(h.x - best.x, h.y - best.y) < 4)) out.push({ a, s, open: c.open, x: best.x, y: best.y, w: best.w, ux, uy, nx: -uy * g, ny: ux * g });
      }
    });
  });
  // 同一個鉤口只留一筆：切口是折線時取最長的那一段；疊了好幾片時取同一面上的那一片
  const line = (i) => { const l = [i]; while (up[i]) l.push((i = up[i].from)); return l; }, near = (h) => { const A = line(h.a), B = line(h.s), k = A.findIndex((i) => B.includes(i)); return k + B.indexOf(A[k]); };
  out.sort((p, q) => near(p) - near(q) || q.w - p.w); for (let i = 0; i < out.length; i++) for (let k = out.length - 1; k > i; k--) if (out[k].a === out[i].a && hyp(out[k].x - out[i].x, out[k].y - out[i].y) < (out[i].w + out[k].w) / 2) out.splice(k, 1);
  for (const h of out) h.both = out.some((q) => q.a === h.s && q.s === h.a);
  return out;
}

// 沿鉤口把那一片的三角形切開，鉤頭那邊的頂點記成 lift = 1，中間留一小段斜坡
export function splitAt(face, h, d) {
  const { vs, xy, walls } = face, R = 2.2, X = h.x - d.w / 2, Y = d.h / 2 - h.y, nx = h.nx, ny = -h.ny, D = (k) => (xy[k].x - X) * nx + (xy[k].y - Y) * ny;
  for (const off of [-R / 2, R / 2]) {
    const mid = new Map(), cut = (a, b) => { const key = a < b ? a * 1e6 + b : b * 1e6 + a; if (!mid.has(key)) { const da = D(a) - off, t = da / (da - (D(b) - off)), A = vs[a], B = vs[b]; mid.set(key, vs.push({ x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, c: [...A.c.map(([q, x, y]) => [q, x * (1 - t), y * (1 - t)]), ...B.c.map(([q, x, y]) => [q, x * t, y * t])] }) - 1); xy.push(xy[a].clone().lerp(xy[b], t)); if (face.lift) face.lift.push((face.lift[a] || 0) * (1 - t) + (face.lift[b] || 0) * t); } return mid.get(key); };
    const sg = (k) => { const v = D(k) - off; return Math.abs(v) < 1e-4 ? 0 : v > 0 ? 1 : -1; };
    face.tri = face.tri.flatMap((T) => {
      const s = T.map(sg); if (!(s.includes(1) && s.includes(-1))) return [T];
      const z = s.indexOf(0); if (z >= 0) { const [a, b, c] = [T[z], T[(z + 1) % 3], T[(z + 2) % 3]], m = cut(b, c); return [[a, b, m], [a, m, c]]; }
      const k = s.findIndex((v, i) => v !== s[(i + 1) % 3] && v !== s[(i + 2) % 3]), [a, b, c] = [T[k], T[(k + 1) % 3], T[(k + 2) % 3]], m = cut(a, b), n = cut(a, c); return [[a, m, n], [m, b, c], [m, c, n]];
    });
    const w = walls.splice(0); for (const [a, b] of w) { const p = sg(a), q = sg(b); if (p * q < 0) { const m = cut(a, b); walls.push([a, m], [m, b]); } else walls.push([a, b]); }
  }
  // 鉤頭：從鉤口外側開始，經過相連的三角形找
  const far = face.tri.map((T) => T.every((k) => D(k) > R / 2 - 1e-3)), mine = new Set(), seed = [X + nx * (R / 2 + 0.6), Y + ny * (R / 2 + 0.6)];
  const near = face.tri.reduce((m, T, i) => { if (!far[i]) return m; const P = T.map((k) => [xy[k].x, xy[k].y]), q = inRing(P, ...seed) ? 0 : edgeDist(P, ...seed); return q < m[0] ? [q, i] : m; }, [1e9, -1])[1]; if (near < 0) return;
  const todo = [near]; const by = new Map(); face.tri.forEach((T, i) => { if (far[i]) T.forEach((k) => (by.get(k) || by.set(k, []).get(k)).push(i)); });
  while (todo.length) { const i = todo.pop(); if (mine.has(i)) continue; mine.add(i); for (const k of face.tri[i]) for (const o of by.get(k)) if (!mine.has(o)) todo.push(o); }
  face.lift ||= vs.map(() => 0); for (const i of mine) for (const k of face.tri[i]) face.lift[k] = 1;
}
