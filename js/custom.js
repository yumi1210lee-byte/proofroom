// 自訂刀模：讀取使用者的刀模檔（PDF、AI、SVG），把刀線接成封閉的外形與開孔，折線切齊在紙張裡面，變成可以放圖稿的展開圖。
// 線條怎麼分組、哪一組是刀線由 diecheck.js 判斷，使用者可以改（介面在 diedialog.js）。
// 這裡的座標：讀檔時是 mm、y 朝下；存進設定的尺寸 dims 是純數字陣列，所以自動保存、復原與專案檔都不必另外處理
import * as THREE from 'three';
import { openFile, MM } from './preflight.js';
import { aiToPdf, isPlainAi } from './aifile.js';
import { openPdfData, loadArt } from './artwork.js';
import { findDie, groupKey } from './diecheck.js';
import { partsOf, partOf, partNamed } from './layers.js';
import { canFold, foldSheet, frontOf, isBook, isThick, KINDS, lidOf, lidAtStart, posedAs, POSE } from './foldup.js';
import { blisters, FILLS } from './blister.js';
import { applyEdits, countEdits, piecesOf, without } from './lineedit.js';
import { Net, TOL, inRing, bboxOf, areaOf, innerPoint, joinDashes, joinNear } from './net.js';

/* ---------- 線條整理 ---------- */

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
/* ---------- 線段 → 外形、開孔、折線 ---------- */

const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const round = (v) => Math.round(v * 100) / 100;

// 回傳 { ok, rings, holes, folds, slits, panels, w, h, box, gaps（已接起來的缺口）, loose（接不起來的端點；外形完整時只列紙張外面的）, byFold }
// tol：外框化的線（一條線變成兩條邊）要用比較大的吸附距離，兩條邊才會合回一條
// 自己圍成一圈、碰不到刀線和其他折線的虛線：名片的放置位置、安全線、文字框，不是折線
function noFrames(cut, fold) {
  if (fold.length < 3 || fold.length > 4000) return fold;
  const net = new Net(0.4).add(fold.map((s) => [...s, 3])), star = net.star(), seen = new Set(), off = [];
  for (const v0 of star.keys()) {
    if (seen.has(v0)) continue; const st = [v0], vs = [], es = new Set(); seen.add(v0);
    while (st.length) { const v = st.pop(); vs.push(v); for (const e of star.get(v)) { es.add(e); const o = e.a === v ? e.b : e.a; if (!seen.has(o)) { seen.add(o); st.push(o); } } }
    if (vs.length < 3 || vs.some((v) => star.get(v).length !== 2)) continue;
    const ring = vs.map((v) => [net.x[v], net.y[v]]), b = bboxOf(ring), list = [...es].map((e) => [net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]]);
    const near = (x, y) => list.some((s) => { const dx = s[2] - s[0], dy = s[3] - s[1], q = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / q)); return Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy) < 0.6; });
    // 有刀線從外面接到這一圈：是真的折線（框角的插卡切口在圈子裡面，不算）
    if (cut.some((s) => [[s[0], s[1], s[2], s[3]], [s[2], s[3], s[0], s[1]]].some(([x, y, p, q]) => x > b[0] - 1 && x < b[2] + 1 && y > b[1] - 1 && y < b[3] + 1 && near(x, y) && (near(p, q) ? false : p < b[0] || p > b[2] || q < b[1] || q > b[3])))) continue;
    off.push({ b, list });
  }
  if (!off.length) return fold;
  const on = (s, l) => l.some((e) => { const L = len(e) || 1, u = (e[2] - e[0]) / L, v = (e[3] - e[1]) / L, ok = (x, y) => { const t = (x - e[0]) * u + (y - e[1]) * v; return Math.abs((x - e[0]) * v - (y - e[1]) * u) < 0.5 && t > -0.6 && t < L + 0.6; }; return ok(s[0], s[1]) && ok(s[2], s[3]); });
  return fold.filter((s) => !off.some((o) => on(s, o.list)));
}
// 最外面是一個方框，裡面隔著 1–15 mm 又有一圈完整的外形：外面那圈是出血框，裡面才是成品
function trimOf(cut, fold, all, tol) {
  if (all[2] - all[0] < 60 || all[3] - all[1] < 60 || fold.length + cut.length > 4000) return null;
  const long = [...cut, ...fold].filter((s) => len(s) > 0.02), on = (s, b, e) => [0, 1].some((k) => [b[k], b[k + 2]].some((v) => Math.abs(s[k] - v) < e && Math.abs(s[k + 2] - v) < e));
  const big = long.filter((s) => len(s) > 15).reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);
  const [w, h] = [big[2] - big[0], big[3] - big[1]], side = (k, v) => long.filter((s) => Math.abs(s[k] - v) < 0.3 && Math.abs(s[k + 2] - v) < 0.3).reduce((n, s) => n + len(s), 0);
  if ([0, 2].some((k) => side(0, big[k]) < 0.97 * h || side(1, big[k + 1]) < 0.97 * w)) return null;
  const rest = long.filter((s) => !on(s, big, 0.9)), inner = rest.filter((s) => len(s) > 15); if (inner.length < 5) return null;
  const c = inner.reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);
  const gap = [c[0] - big[0], c[1] - big[1], big[2] - c[2], big[3] - c[3]]; if (Math.min(...gap) < 0.8 || Math.max(...gap) > 15 || Math.max(...gap) - Math.min(...gap) > 4) return null;
  // 接在方框上的線（折線一路畫到框邊）：方框就是外形，不是出血
  const inb = (x, y) => x > c[0] - 0.3 && x < c[2] + 0.3 && y > c[1] - 0.3 && y < c[3] + 0.3, own = rest.filter((s) => inb(s[0], s[1]) && inb(s[2], s[3]));
  if (own.length < rest.length && rest.some((s) => !own.includes(s) && len(s) > 25)) return null;
  const q = loopsOf(own.map((s) => [...s.slice(0, 4), 3]), own, c, tol); if (!q.ok || q.rings.length > 1 || areaOf(q.rings[0]) < 0.93 * (c[2] - c[0]) * (c[3] - c[1])) return null;
  const ring = q.rings[0], segs = ring.map((p, i) => [...p, ...ring[(i + 1) % ring.length]]), hug = (x, y) => segs.some((s) => { const dx = s[2] - s[0], dy = s[3] - s[1], n = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (y - s[1]) * dy) / n)); return Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy) < 0.2; });
  const free = (s) => !(hug(s[0], s[1]) && hug(s[2], s[3]) && hug((s[0] + s[2]) / 2, (s[1] + s[3]) / 2)), mine = new Set(own), fold2 = fold.filter((s) => mine.has(s) && free(s)), cut2 = cut.filter((s) => mine.has(s) && free(s));
  return { cut: [...segs, ...cut2], fold: fold2 };
}
// 開孔的線少畫了一小段，差一點沒圍起來（內襯上卡瓶罐的橢圓孔常見）：順著兩端的方向補一段弧，才會挖空，不會當成切口
function mended(cut, fold, all, tol) {
  const net = new Net(tol).add(cut), { x, y } = net, star = net.star(), out = [], used = new Set(), whole = (all[2] - all[0]) * (all[3] - all[1]), D = (a, b) => Math.hypot(x[a] - x[b], y[a] - y[b]);
  const ends = net.ends(); if (ends.length > 400) return out;
  for (const a of ends) {
    if (used.has(a)) continue;
    const far = new Map([[a, 0]]), from = new Map(), done = new Set(), q = [a];
    while (q.length && far.size < 1500) { let k = 0; for (let i = 1; i < q.length; i++) if (far.get(q[i]) < far.get(q[k])) k = i; const [v] = q.splice(k, 1); if (done.has(v)) continue; done.add(v); for (const e of star.get(v)) { const o = e.a === v ? e.b : e.a, l = far.get(v) + D(v, o); if (!(far.get(o) <= l)) { far.set(o, l); from.set(o, v); q.push(o); } } }
    const b = bboxOf([...far.keys()].map((v) => [x[v], y[v]])); if (far.size < 8 || far.size >= 1500 || (b[2] - b[0]) * (b[3] - b[1]) > 0.3 * whole) continue;
    let to = -1, top = 0; for (const [v, l] of far) { const g = D(a, v); if (l > 40 && g > tol && g < 0.08 * l && (l - 6 * g > top)) { top = l - 6 * g; to = v; } }
    if (to < 0) continue;
    const ring = []; for (let v = to; v !== undefined; v = from.get(v)) ring.push(v);
    let area = 0; ring.forEach((v, i) => { const o = ring[(i + 1) % ring.length]; area += (x[v] * y[o] - x[o] * y[v]) / 2; });
    const L = far.get(to), g = D(a, to), mid = [(x[a] + x[to]) / 2, (y[a] + y[to]) / 2]; if ((4 * Math.PI * Math.abs(area)) / (L + g) ** 2 < 0.55) continue;
    if (fold.some((s) => { const l = len(s) || 1, t = ((mid[0] - s[0]) * (s[2] - s[0]) + (mid[1] - s[1]) * (s[3] - s[1])) / (l * l); return t > 0 && t < 1 && Math.abs((mid[0] - s[0]) * (s[3] - s[1]) - (mid[1] - s[1]) * (s[2] - s[0])) / l < 1.5; })) continue; // 缺口靠著折線：是掀開的翼片
    const dir = (v, i) => { let k = i; const s = i ? -1 : 1; while (ring[k + s] !== undefined && D(v, ring[k]) < 2) k += s; const d = D(v, ring[k]) || 1; return [((x[v] - x[ring[k]]) / d) * g, ((y[v] - y[ring[k]]) / d) * g]; }, m = dir(a, ring.length - 1), n = dir(to, 0);
    let was = [x[a], y[a]]; for (let i = 1; i <= 8; i++) { const t = i / 8, h = [2 * t ** 3 - 3 * t * t + 1, t ** 3 - 2 * t * t + t, -2 * t ** 3 + 3 * t * t, t ** 3 - t * t], now = i === 8 ? [x[to], y[to]] : [h[0] * x[a] + h[1] * m[0] + h[2] * x[to] - h[3] * n[0], h[0] * y[a] + h[1] * m[1] + h[2] * y[to] - h[3] * n[1]]; out.push([...was, ...now]); was = now; }
    used.add(a); used.add(to);
  }
  return out;
}
// asis：使用者一條一條改過的，折線照給的用，不再把斷開的接起來
export function shapeOf(cut, fold, tol = TOL, asis = false) {
  const base = { ok: false, rings: [], holes: [], folds: [], slits: [], panels: [], w: 0, h: 0, box: null, gaps: [], loose: [] };
  if (!cut.length) return base;
  if (!asis) fold = joinNear(joinDashes(fold)); // 先接回整條，缺口才不會被當成刀線補起來
  const all = cut.reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);
  const trim = trimOf(cut, fold, all, tol); if (trim) return shapeOf(trim.cut, trim.fold, tol, asis);
  fold = noFrames(cut, fold);
  cut = [...cut, ...mended(cut, fold, all, tol)];
  let r = loopsOf(cut, fold, all, tol);
  // 有些刀模把黏合邊或撕線畫成折線，只靠刀線圍不起來，加上折線再試一次
  const got = (q) => q.rings.reduce((n, l) => n + areaOf(l), 0), thin = r.ok && fold.length && got(r) < (all[2] - all[0]) * (all[3] - all[1]) * 0.25; // 只圍到零星的開孔也不算
  if ((!r.ok || thin) && fold.length) { const q = loopsOf([...cut, ...fold.map((s) => [...s, 3])], fold, all, tol); if (q.ok && (!thin || got(q) > got(r) * 1.5)) r = { ...q, byFold: true }; }
  // 少了一塊，多半是線頭差了 2–3 mm：放寬一點再接一次，圍到的紙明顯變多才算
  // 大張的刀模，缺口的底常常漏畫，空了 6–7 mm：外面還留著成對的線頭時再放寬一次
  if (fold.length) for (const wide of [3.4, 7.2]) {
    if (r.ok && !(wide > 4 ? r.loose.length > 1 && Math.min(all[2] - all[0], all[3] - all[1]) > 150 : r.byFold)) continue;
    const q = loopsOf([...cut, ...fold.map((s) => [...s, 3])], fold, all, tol, wide); if (q.ok && (!r.ok || got(q) > got(r) * 1.04)) r = { ...q, byFold: true };
  }
  // 折線的兩邊都該有紙。有一截落在紙張外面，表示有幾片沒圍進來：改成一格一格看，碰得到折線的格子就是紙
  let creases = fold;
  if (r.ok && fold.length && fold.length < 1500) {
    const was = bare(r, fold); if (was > 0.06) { const c = cellsOf(cut, fold, tol), q = c && loopsOf(c.rim, [], all, tol, 0.05); if (q?.ok && bare(q, fold) < was * 0.5) { r = { ...q, slits: c.slits, more: [], gaps: [], loose: [], byFold: true }; creases = c.folds; } }
  }
  const box = r.ok ? bboxOf(r.rings.flat()) : all, [x0, y0] = box, mv = (l) => l.map(([x, y]) => [x - x0, y - y0]), ms = (s) => [s[0] - x0, s[1] - y0, s[2] - x0, s[3] - y0];
  const out = { ...base, ...r, box, w: box[2] - box[0], h: box[3] - box[1], gaps: mv(r.gaps), loose: mv(r.loose) };
  if (!r.ok) return out;
  out.rings = r.rings.map((q) => mv(thinOut(q)));
  out.holes = r.holes.map((h) => ({ of: h.of, ring: mv(thinOut(h.ring)) }));
  Object.assign(out, foldsOf(out, r.slits.map(ms), [...creases, ...r.more].map(ms), tol, asis));
  return out;
}
// 折線有多少比例至少有一邊沒有紙
function bare({ rings, holes }, fold) {
  const B = rings.map(bboxOf), paper = (x, y) => rings.some((r, i) => x > B[i][0] && x < B[i][2] && y > B[i][1] && y < B[i][3] && inRing(r, x, y)) && !holes.some((h) => inRing(h.ring, x, y)); let n = 0, k = 0;
  for (const s of fold) { const l = len(s), u = (s[2] - s[0]) / l, v = (s[3] - s[1]) / l, m = Math.min(40, Math.ceil(l / 5)); if (l < 3) continue; for (let i = 0; i < m; i++) { const t = ((i + 0.5) / m) * l, x = s[0] + u * t, y = s[1] + v * t; n += l / m; if (!paper(x - v * 0.9, y + u * 0.9) || !paper(x + v * 0.9, y - u * 0.9)) k += l / m; } }
  return n ? k / n : 0;
}
// 刀線與折線一起切成格子。線頭差幾 mm 沒碰到的，順著原來的方向往前接。碰得到折線的格子是紙，其餘是洞或空隙
function cellsOf(cut, fold, tol, reach = 4) {
  let l = [...cut.map((s) => [...s.slice(0, 4), 1]), ...fold.map((s) => [...s.slice(0, 4), 3])];
  const pre = new Net(tol).add(l), star = pre.star(), { x, y } = pre, E = [...pre.edges.values()]; if (E.length > 6000) return null;
  for (const [v, all] of star) for (const e of all) {
    const o = e.a === v ? e.b : e.a, d = Math.hypot(x[v] - x[o], y[v] - y[o]) || 1, u = [(x[v] - x[o]) / d, (y[v] - y[o]) / d];
    if (all.length > 1 && (e.kind !== 3 || all.some((q) => { const w = q.a === v ? q.b : q.a; return q !== e && ((x[w] - x[v]) * u[0] + (y[w] - y[v]) * u[1]) / (Math.hypot(x[w] - x[v], y[w] - y[v]) || 1) > 0.5; }))) continue; // 折線接在翼片的角上，但和隔壁的折線還差一點
    let best = all.length > 1 ? 2.6 : reach, to = null;
    for (const q of E) {
      if (q === e) continue; const ax = x[q.a] - x[v], ay = y[q.a] - y[v], dx = x[q.b] - x[q.a], dy = y[q.b] - y[q.a], D = u[0] * dy - u[1] * dx, g = 1 / (Math.hypot(dx, dy) || 1); // 對面那條線自己也可能短了一點：接到它的端點
      if (Math.abs(D) > 0.05 / g) { const t = (ax * dy - ay * dx) / D, w = (ax * u[1] - ay * u[0]) / D; if (t > 1e-3 && t < best && w > -g && w < 1 + g && q.a !== v && q.b !== v) { best = t; to = w < 0 ? [x[q.a], y[q.a]] : w > 1 ? [x[q.b], y[q.b]] : [x[v] + u[0] * t, y[v] + u[1] * t]; } }
      const m = Math.hypot(dx, dy) || 1, k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (m * m))), px = x[q.a] + dx * k, py = y[q.a] + dy * k, z = Math.hypot(px - x[v], py - y[v]); // 旁邊不遠就有線
      if (z > 1e-3 && z < Math.min(best, 0.8) && q.a !== v && q.b !== v) { best = z; to = [px, py]; }
    }
    if (to) l.push([x[v], y[v], ...to, e.kind]);
  }
  const net = new Net(tol).add(l); net.prune();
  const { list, face } = net.faces(), P = (e) => [net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]], rows = [...net.edges.values()].map((e) => [e, face.get(e.a * 1e6 + e.b), face.get(e.b * 1e6 + e.a)]), real = (i) => list[i]?.area > 0.5, long = new Map(), on = new Set();
  for (const [e, a, b] of rows) if (e.kind === 3 && a !== b) for (const i of [a, b]) long.set(i, (long.get(i) || 0) + len(P(e)));
  for (const [i, n] of long) if (real(i) && n > 2) on.add(i);
  // 折線圍起來的格子裡被切口隔開的小塊，四周都是紙的算紙；很細的縫、碰不到折線的是洞
  const rim = [], slits = [], folds = [];
  for (const [e, a, b] of rows) { const p = on.has(a), q = on.has(b); if (p !== q) rim.push(P(e)); else if (p) (e.kind === 3 ? folds : slits).push(P(e)); }
  return rim.length ? { rim, slits, folds } : null;
}

function loopsOf(cut, fold, all, tol, wide = 1.5) {
  const net = new Net(tol).add(cut), { x, y } = net, gaps = [];
  // 端點差一點沒接上的（不到 1.5 mm）先接起來，記下位置提醒使用者
  const ends = net.ends(), used = new Set(), pairs = [];
  for (const a of ends) net.near(x[a], y[a], wide, (b) => { if (b > a && ends.includes(b)) { const d = Math.hypot(x[a] - x[b], y[a] - y[b]); if (d < wide) pairs.push([d, a, b]); } });
  for (const [, a, b] of pairs.sort((p, q) => p[0] - q[0])) if (!used.has(a) && !used.has(b) && !net.edges.has(`${a},${b}`)) { used.add(a); used.add(b); net.link(a, b, 1); gaps.push([(x[a] + x[b]) / 2, (y[a] + y[b]) / 2]); }
  for (const a of ends) { // 端點停在別條線旁邊（0.6 mm 以內）
    if (used.has(a)) continue;
    let best = null;
    for (const e of net.edges.values()) {
      if (e.a === a || e.b === a) continue;
      const dx = x[e.b] - x[e.a], dy = y[e.b] - y[e.a], t = Math.max(0, Math.min(1, ((x[a] - x[e.a]) * dx + (y[a] - y[e.a]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x[a] - x[e.a] - t * dx, y[a] - y[e.a] - t * dy);
      if (d < wide * 0.4 && (!best || d < best.d)) best = { d, e, t, p: [x[e.a] + t * dx, y[e.a] + t * dy] };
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
  const tabs = [], rings = top.map((l) => l.ring), holes = loops.filter((l) => l.depth % 2 === 1 && l.area > 0.8 && top.includes(l.up)).map((l) => ({ of: top.indexOf(l.up), ring: l.ring }));
  // 外形圍得起來時，紙張裡面的端點是正常的切口；落在外面的表示有一片沒接好，掉了
  const out = (p) => !rings.some((q) => inRing(q, ...p) || q.some((c, i) => { const d = q[(i + 1) % q.length], u = d[0] - c[0], v = d[1] - c[1], t = Math.max(0, Math.min(1, ((p[0] - c[0]) * u + (p[1] - c[1]) * v) / (u * u + v * v || 1))); return Math.hypot(p[0] - c[0] - t * u, p[1] - c[1] - t * v) < 0.6; }));
  // 半月形的開口靠著撕線：撕下來之前紙還在，是切口不是洞
  const dash = cutOff.map((e) => [x[e.a], y[e.a], x[e.b], y[e.b]]).filter((s) => len(s) < 8);
  const onDash = (r) => r.some((p, i) => {
    const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 5) return false;
    const u = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], at = dash.filter((s) => [[s[0], s[1]], [s[2], s[3]]].every((c) => Math.abs((c[0] - p[0]) * u[1] - (c[1] - p[1]) * u[0]) < 0.2)).map((s) => ((s[0] + s[2]) / 2 - p[0]) * u[0] + ((s[1] + s[3]) / 2 - p[1]) * u[1]);
    return at.some((v) => v < 0 && v > -8) && at.some((v) => v > l && v < l + 8);
  });
  const onFold = (e, near = 0.45) => { const [mx, my] = e.p || [(x[e.a] + x[e.b]) / 2, (y[e.a] + y[e.b]) / 2]; return fold.some((s) => { if (mx < Math.min(s[0], s[2]) - near || mx > Math.max(s[0], s[2]) + near || my < Math.min(s[1], s[3]) - near || my > Math.max(s[1], s[3]) + near) return false; const l = len(s); if (l < 1) return false; const u = (s[2] - s[0]) / l, v = (s[3] - s[1]) / l, t = (mx - s[0]) * u + (my - s[1]) * v; return t > 0 && t < l && Math.abs((mx - s[0]) * v - (my - s[1]) * u) < near; }); }; // 和折線重疊的刀線：是折線
  // 四邊幾乎都是折線的「洞」其實是一片紙（封面的四邊都要折），只是和外圍差一點沒接上
  for (const h of holes.slice()) { let n = 0, k = 0; h.ring.forEach(([px, py], i) => { const [qx, qy] = h.ring[(i + 1) % h.ring.length], l = Math.hypot(qx - px, qy - py); n += l; if (onFold({ p: [(px + qx) / 2, (py + qy) / 2] }, l > 20 ? 1 : 0.45)) k += l; }); if (k > 0.8 * n && h.ring.length > 2) holes.splice(holes.indexOf(h), 1); }
  for (const h of holes.slice()) if (onDash(h.ring)) { holes.splice(holes.indexOf(h), 1); h.ring.forEach((p, i) => { const q = h.ring[(i + 1) % h.ring.length]; tabs.push([...p, ...q]); }); }
  // 靠折線圍起來的刀模：提把的 U 形切口兩端接在折線上，也是圍起來的，但它是切口
  // 四周全是刀線的一片會整片掉下來，不合理：和旁邊相連最長的那條直線其實是折線，只是用了刀線的顏色
  const more = [], loose = new Set();
  if (f.face) {
    const both = [...net.edges.values()].map((e) => ({ e, s: [f.face.get(e.a * 1e6 + e.b), f.face.get(e.b * 1e6 + e.a)] })).filter((q) => q.s[0] !== q.s[1] && q.s.every((k) => f.list[k]?.area > 0));
    const fat = (k) => { const g = f.list[k]; return g.area > 100 && g.area / g.ring.reduce((n, v, i) => { const o = g.ring[(i + 1) % g.ring.length]; return n + Math.hypot(x[v] - x[o], y[v] - y[o]); }, 0) > 3; }, L = (e) => Math.hypot(x[e.a] - x[e.b], y[e.a] - y[e.b]);
    const held = new Set(both.filter((q) => q.e.kind === 3 || onFold(q.e)).flatMap((q) => q.s)); // 有折線連著的
    for (const k of new Set(both.flatMap((q) => q.s))) {
      if (held.has(k) || !fat(k)) continue;
      const c = both.filter((q) => q.s.includes(k) && q.s.every(fat)).sort((p, q) => L(q.e) - L(p.e))[0]; if (!c || L(c.e) < 8) continue;
      const { a, b } = c.e, l = L(c.e); for (const q of both) if (q.s.includes(k) && [q.e.a, q.e.b].every((v) => Math.abs((x[v] - x[a]) * (y[b] - y[a]) - (y[v] - y[a]) * (x[b] - x[a])) / l < 0.4)) { loose.add(q.e); more.push([x[q.e.a], y[q.e.a], x[q.e.b], y[q.e.b]]); }
      for (const v of c.s) held.add(v);
    }
    for (const { e } of both) if (e.kind === 1 && !onFold(e) && !loose.has(e)) cutOff.push(e);
  }
  const slits = cutOff.filter((e) => e.kind !== 3).map((e) => [x[e.a], y[e.a], x[e.b], y[e.b]]).filter((s) => !ok || !out([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]));
  slits.push(...tabs);
  // 跟外形完全沒有相連的線（箭頭、標註）不是斷掉的刀線
  const alive = new Set([...net.edges.values()].flatMap((e) => [e.a, e.b]));
  const joined = (v0) => { const seen = new Set([v0]), st = [v0]; while (st.length) { const v = st.pop(); if (alive.has(v)) return true; for (const e of star.get(v) || []) { const o = e.a === v ? e.b : e.a; if (!seen.has(o)) { seen.add(o); st.push(o); } } } return false; };
  return { ok, rings, holes, slits, more, gaps, loose: loose0.filter((v) => !ok || (out([x[v], y[v]]) && joined(v))).map((v) => [x[v], y[v]]).slice(0, 200) };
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
// 零星的碎線丟掉；圓角是許多短線段接成的，要看整條的長度
function notCrumbs(l) {
  const net = new Net(0.08), id = l.map((s) => [net.at(s[0], s[1]), net.at(s[2], s[3])]), up = net.x.map((_, i) => i), root = (v) => { while (up[v] !== v) v = up[v] = up[up[v]]; return v; }, sum = new Map();
  for (const [a, b] of id) up[root(a)] = root(b);
  l.forEach((s, i) => { const k = root(id[i][0]); sum.set(k, (sum.get(k) || 0) + len(s)); });
  return l.filter((_, i) => sum.get(root(id[i][0])) > 0.8);
}
// 折線與沒有封閉的刀線只留在紙張裡面的部分；再用折線把紙張分成一片一片（安排範例圖案用；折立體的分片在 foldup.js）
function foldsOf({ rings, holes }, slits, fold, tol, asis) {
  const edge = (r) => r.map((p, i) => { const q = r[(i + 1) % r.length]; return [p[0], p[1], q[0], q[1], 1]; });
  const walls = [...rings, ...holes.map((h) => h.ring)].flatMap(edge);
  const paper = (x, y) => rings.some((r) => inRing(r, x, y)) && !holes.some((h) => inRing(h.ring, x, y));
  const lines = (asis ? fold : joinNear(joinDashes(fold))).slice(0, 4000);
  const pick = (net, kind) => [...net.edges.values()].filter((e) => e.kind === kind).map((e) => [net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]]).filter((s) => paper((s[0] + s[2]) / 2, (s[1] + s[3]) / 2));
  const net = new Net(tol).add([...walls, ...slits.map((s) => [...s, 2]), ...lines.map((s) => [...s, 3])]);
  const folds = longOnes(joinDashes(pick(net, 3), 0.3), [...walls, ...slits]), cuts = notCrumbs(joinDashes(pick(net, 2), 0.05));
  // 折線常常差一點才碰到刀線，往兩端延長一些再分片
  const grow = folds.map((s) => { const l = len(s), k = l > 4 ? 2 / l : 0, dx = (s[2] - s[0]) * k, dy = (s[3] - s[1]) * k; return [s[0] - dx, s[1] - dy, s[2] + dx, s[3] + dy, 3]; });
  const cell = new Net().add([...walls, ...cuts.map((s) => [...s, 2]), ...grow]);
  cell.prune();
  const panels = cell.faces().list.filter((f) => f.area > 40).map((f) => { const r = cell.points(f.ring), b = bboxOf(r); return { r, b, area: f.area }; }).filter((p) => paper(...innerPoint(p.r))).sort((p, q) => q.area - p.area).slice(0, 60).map((p) => p.b);
  return { folds, slits: cuts, panels };
}

/* ---------- 讀檔 ---------- */

export const DIE_ACCEPT = 'application/pdf,image/svg+xml,.pdf,.ai,.eps,.svg';
const say = (t) => new Error(t);

// 回傳 { name, count, page(i) → { info, real }, art(i, die, box) }。info 與 preflight 的頁面資料同格式（pt、y 朝上）；real：檔案有沒有寫明實際尺寸
export async function openDie(file) {
  const ext = (file.name || '').toLowerCase().split('.').pop(), head = await file.slice(0, 2048).text();
  if (ext === 'dxf') throw say('目前還不支援 DXF，請先轉存成 PDF 或 SVG 再上傳。');
  if (/%PDF-/.test(head) || ((ext === 'ai' || ext === 'eps') && await isPlainAi(file))) {
    const ai = await aiToPdf(file), d = await openFile(ai?.file || file);
    return { name: file.name, count: d.count, missing: ai?.missing || null, page: (i) => ({ info: d.inspect(i), real: true }), art: (i, die, box, parts) => splitArt((drop, mask, nm) => pdfArt(d, i, drop, mask, box, nm), die, parts, file.name) };
  }
  if (ext === 'svg' || /<svg[\s>]/i.test(head)) {
    const s = await openSvg(file);
    return { name: file.name, count: 1, page: () => s, art: (i, die, box, parts) => splitArt((drop, mask, nm) => svgArt(s, drop, mask, box, nm), die, parts, file.name) };
  }
  if (ext === 'ai' || ext === 'eps') throw say(ext === 'ai' ? '這個 AI 檔沒有 PDF 內容。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF、SVG。' : '只讀得到 Illustrator 存的 EPS，這個請先存成 PDF 或 SVG 再上傳。');
  throw say('刀模要用向量檔（PDF、AI 或 SVG）才讀得到線條；圖片檔請在「圖稿」步驟上傳。');
}

// 頁面座標（pt、y 朝上、還沒轉向）→ 看到的方向（mm、y 朝下）
function viewOf(info) {
  const [x0, y0, x1, y1] = info.media, k = 1 / MM;
  return { 0: (x, y) => [(x - x0) * k, (y1 - y) * k], 90: (x, y) => [(y - y0) * k, (x - x0) * k], 180: (x, y) => [(x1 - x) * k, (y - y0) * k], 270: (x, y) => [(y1 - y) * k, (x1 - x) * k] }[info.rotate || 0];
}
// 一頁的線條與外形；roles 是使用者改過的用途
// uses：使用者改過的圖層用途 { 圖層: 代號 }（見 layers.js）
// 刀線裡有一小段畫成別的顏色：兩端剛好都接在刀線的斷頭上，補回去才圍得起來
function strayCuts(cut, groups) {
  const net = new Net().add(cut), ends = net.ends(); if (ends.length < 2 || ends.length > 200) return [];
  const at = (x, y) => ends.find((v) => Math.hypot(net.x[v] - x, net.y[v] - y) < 0.5), out = [];
  for (const g of groups) if (g.role === 'none' && g.lines.length < 400) for (const q of g.lines) { if (len(q) < 3) continue; const a = at(q[0], q[1]), b = at(q[2], q[3]); if (a !== undefined && b !== undefined && a !== b) out.push(q); }
  return out.length > 12 ? [] : out;
}
// 折線和尺寸標註畫成同一種線，整組被當成標註：兩端都剛好落在盒角（外形的轉角或另一條折線的端點）、又橫過整片紙的，還是折線
function hidden({ rings, folds, box: [x0, y0] }, groups) {
  if (!folds.length) return [];
  const edges = [...folds, ...rings.flatMap((r) => r.map((p, i) => [...p, ...r[(i + 1) % r.length]]))];
  const knots = [...rings.flat(), ...folds.flatMap((q) => [[q[0], q[1]], [q[2], q[3]]])], near = (x, y, r = 4.2) => knots.some((k) => Math.hypot(k[0] - x, k[1] - y) < r), out = [];
  for (const g of groups) {
    if (g.role !== 'none' || g.lines.length > 400) continue;
    for (const q of g.lines) {
      const [a, b, c, e] = [q[0] - x0, q[1] - y0, q[2] - x0, q[3] - y0], l = Math.hypot(c - a, e - b); if (l < 15 || !near(a, b) || !near(c, e) || !(near(a, b, 1) || near(c, e, 1))) continue;
      const u = (c - a) / l, v = (e - b) / l, off = (x, y) => Math.abs((x - a) * v - (y - b) * u), at = (x, y) => (x - a) * u + (y - b) * v;
      if (![0.2, 0.5, 0.8].every((k) => rings.some((r) => inRing(r, a + (c - a) * k, b + (e - b) * k)))) continue;
      const square = (x, y) => edges.some((f) => Math.abs((f[2] - f[0]) * u + (f[3] - f[1]) * v) < 0.03 * len(f) && len(f) > 4 && Math.min(Math.hypot(f[0] - x, f[1] - y), Math.hypot(f[2] - x, f[3] - y)) < 4.2);
      const beside = rings.some((r) => r.some((p, i) => { const n = r[(i + 1) % r.length]; return off(...p) < 6 && off(...n) < 6 && Math.min(l, Math.max(at(...p), at(...n))) - Math.max(0, Math.min(at(...p), at(...n))) > 0.2 * l; }));
      if (beside || !square(a, b) || !square(c, e) || folds.some((f) => off(f[0], f[1]) < 6 && off(f[2], f[3]) < 6 && Math.min(l, Math.max(at(f[0], f[1]), at(f[2], f[3]))) - Math.max(0, Math.min(at(f[0], f[1]), at(f[2], f[3]))) > 0.2 * l)) continue;
      out.push(q);
    }
  }
  return out.length > 24 ? [] : out;
}
// 摺頁常常不畫折線，只在紙張外面的兩頭各畫一小段記號：兩頭對得上的就是折的位置。角落的是裁切記號，不算
function tickFolds({ rings, box: [x0, y0] }, groups) {
  const l = groups.filter((g) => g.role === 'none' && !g.dash).flatMap((g) => (g.lines.length > 6000 ? [] : g.lines)).filter((q) => len(q) > 1.5 && len(q) < 32), out = [];
  for (const r of rings) {
    const b = bboxOf(r), at = [x0, y0]; if (areaOf(r) < 0.99 * (b[2] - b[0]) * (b[3] - b[1])) return [];
    for (const k of [0, 1]) { // 0：直的折線，看上下兩邊的記號
      const o = 1 - k, lo = b[k] + at[k], hi = b[k + 2] + at[k], near = b[o] + at[o], far = b[o + 2] + at[o], v = l.filter((q) => Math.abs(q[k] - q[k + 2]) < 0.1 && q[k] > lo + 12 && q[k] < hi - 12);
      const top = v.filter((q) => { const e = Math.max(q[o], q[o + 2]); return e < near + 0.6 && e > near - 12; }).map((q) => q[k]), low = v.filter((q) => { const e = Math.min(q[o], q[o + 2]); return e > far - 0.6 && e < far + 12; }).map((q) => q[k]);
      const m = []; for (const x of top) { const y = low.find((v) => Math.abs(x - v) < 1); if (y !== undefined && !m.some((v) => Math.abs(x - v) < 2)) m.push((x + y) / 2); }
      if (m.length > 8) return []; for (const x of m) out.push(k ? [near, x, far, x] : [x, near, x, far]);
      if (m.length) break;
    }
  }
  return out.map((q) => q.map(round));
}
// roles：整組線改過的用途；uses：圖層改過的用途；edits：一條一條改過的（lineedit.js）
export function readDie(src, i, roles = {}, uses = {}, edits = null) {
  const { info, real } = src.page(i), T = viewOf(info), go = (l) => l.map((s) => [...T(s[0], s[1]), ...T(s[2], s[3])]);
  let die = findDie(info, roles), auto = null;
  if (die && !die.on && !Object.keys(roles).length) { auto = guessDie(die.groups, go); if (auto) die = findDie(info, auto); }
  else if (die?.on && !Object.keys(roles).length) { auto = splitMix(die.groups, go); if (auto) die = findDie(info, auto); }
  // 刀線那一組自己就把紙張隔成好幾片（紙袋的刀模常把折線畫成同色實線）：裡面的是折線
  if (die?.on && !die.sure && !Object.keys(roles).length && die.cut.length && !die.groups.some((g) => g.role === 'mix') && parted(go(die.cut)) > 200) { auto = Object.fromEntries(die.groups.map((g) => [g.key, g.role === 'cut' ? 'mix' : g.role])); die = findDie(info, auto); }
  // 有另外畫虛線的折線，而且光靠虛線就把大半張紙連在一起：實線就是刀線，不是折線
  if (die?.on && !die.sure && !Object.keys(roles).length && die.groups.some((g) => g.role === 'mix') && die.groups.some((g) => g.role === 'fold' && g.dash)) {
    const cut = go(die.groups.filter((g) => g.role === 'mix' || g.role === 'cut').flatMap((g) => g.segs)), fold = go(die.groups.filter((g) => g.role === 'fold').flatMap((g) => g.segs));
    if (tied(cut, fold).share > 0.55) { auto = Object.fromEntries(die.groups.map((g) => [g.key, g.role === 'mix' ? 'cut' : g.role])); die = findDie(info, auto); die.waste = true; }
  }
  if (!die) return { info, real, die: null, groups: [], parts: { list: [] }, shape: shapeOf([], []), wall: { cut: [], fold: [] } };
  const groups = die.groups.map((g) => ({ ...g, lines: go(g.segs) })), mix = groups.some((g) => g.role === 'mix') ? freeLoops(go(die.cut), go(die.fold)) : strays(go(die.cut), go(die.fold));
  if (!die.waste && !Object.keys(roles).length) { const more = strayCuts(mix[0], [...groups, ...(info.dieShort || []).map((g) => ({ role: 'none', lines: go(g.segs) }))]); if (more.length) mix[0] = [...mix[0], ...more]; }
  let wall = die.waste ? tied(...mix).kept : mix, shape = shapeOf(...wall, snapOf(die));
  if (shape.ok && !die.waste && !Object.keys(roles).length) { const more = hidden(shape, groups); if (more.length) { const q = shapeOf(mix[0], [...mix[1], ...more], snapOf(die)); if (q.ok && Math.abs(q.w - shape.w) < 0.5 && Math.abs(q.h - shape.h) < 0.5) { shape = q; wall = [mix[0], [...mix[1], ...more]]; } } }
  if (shape.ok && !shape.folds.length && !shape.slits.length && !Object.keys(roles).length) { const more = tickFolds(shape, groups); if (more.length) { const q = shapeOf(mix[0], [...mix[1], ...more], snapOf(die)); if (q.ok && q.rings.length === shape.rings.length) { shape = q; wall = [mix[0], [...mix[1], ...more]]; } } }
  if (countEdits(edits)) { wall = applyEdits(wall[0], joinNear(joinDashes(wall[1])), edits); shape = shapeOf(...wall, snapOf(die), true);
    if (shape.ok) { // 兩頭都接到紙邊的刀線會被當成折線（同色的刀模常這樣畫）；使用者指定的就照他的
      const [x0, y0] = shape.box, here = (l) => l.map((q) => [q[0] - x0, q[1] - y0, q[2] - x0, q[3] - y0]), say = here(edits.cut), was = shape.folds;
      shape.folds = without(was, [...say, ...here(edits.none)]);
      const lost = here(edits.fold).flatMap((q) => { const l = without([q], shape.folds, 1.6); return l.reduce((a, s) => a + len(s), 0) > len(q) * 0.4 ? l : []; }).filter((q) => { const x = (q[0] + q[2]) / 2, y = (q[1] + q[3]) / 2; return len(q) > 0.5 && shape.rings.some((l) => inRing(l, x, y)) && !shape.holes.some((h) => inRing(h.ring, x, y)); });
      if (lost.length) shape.folds = [...shape.folds, ...joinDashes(lost, 0.3)]; // 短的、沒碰到紙邊的折線也照使用者的
      if (say.length) shape.slits = [...shape.slits, ...joinDashes(without(was, without(was, say, 0.25), 0.05), 0.3)];
    } }
  const b = die.box, e = 2 * MM, line = lineTest(die), parts = shape.ok && die.hits ? partsOf(info.items, { inside: die.hits, covers: (q) => q[0] <= b[0] + e && q[1] <= b[1] + e && q[2] >= b[2] - e && q[3] >= b[3] - e, skip: line }) : { list: [] };
  for (const p of parts.list) p.role = uses[p.key] || p.role;
  return { info, real, die, auto, groups, shape, wall: { cut: wall[0], fold: countEdits(edits) ? wall[1] : joinNear(joinDashes(wall[1])) }, parts, art: hasArt(info, die, T, shape, parts) };
}
// 確認視窗裡可以點的每一段線
export function linesOf(cur) {
  if (!cur.die) return [];
  const { cut, fold } = cur.wall, rest = cur.groups.flatMap((g) => { const l = g.lines.length > 9000 ? [] : g.lines; return g.dash && g.role === 'none' ? joinDashes(l) : l; });
  return piecesOf({ cut, fold }, rest, snapOf(cur.die));
}
// 兩邊都是紙片的線有多長（mm）。細長的槽不算
// 只靠折線相連的片，最大的一群佔多少；另外算出去掉廢料之後的刀線：和紙張只隔著刀線、又貼著最外圍的那幾塊會掉下來
function tied(cut, fold) {
  const all0 = [...cut.map((s) => [...s.slice(0, 4), 1]), ...joinNear(joinDashes(fold)).map((s) => [...s, 3])], pre = new Net().add(all0), ends = pre.ends();
  // 線頭差一點點（1 mm 以內）沒碰到旁邊的線：先接起來，不然廢料會和紙片連成一塊
  const star0 = pre.star(); if (ends.length < 400) for (const v of ends) { const [x, y] = [pre.x[v], pre.y[v]], q = star0.get(v)[0], nb = q.a === v ? q.b : q.a, ahead = (a, b) => (a - x) * (x - pre.x[nb]) + (b - y) * (y - pre.y[nb]) > 0; let best = 1, to = null; pre.near(x, y, 1, (o) => { const d = Math.hypot(pre.x[o] - x, pre.y[o] - y); if (o !== v && d < best && ahead(pre.x[o], pre.y[o])) { best = d; to = [pre.x[o], pre.y[o]]; } }); if (!to) for (const e of pre.edges.values()) { if (e.a === v || e.b === v) continue; const ax = pre.x[e.a], ay = pre.y[e.a], dx = pre.x[e.b] - ax, dy = pre.y[e.b] - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - ax - t * dx, y - ay - t * dy); if (d < best && ahead(ax + t * dx, ay + t * dy)) { best = d; to = [ax + t * dx, ay + t * dy]; } } if (to && best > 1e-6) all0.push([x, y, ...to, 1]); }
  const net = new Net().add(all0), stub = net.prune();
  const { list, face } = net.faces(), up = list.map((_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, E = [...net.edges.values()].map((e) => [e, face.get(e.a * 1e6 + e.b), face.get(e.b * 1e6 + e.a)]), real = (i) => list[i]?.area > 0;
  const fed = new Set(), rim = new Set();
  for (const [e, a, b] of E) { if (e.kind === 3 && real(a) && real(b) && a !== b) { up[root(a)] = root(b); fed.add(a); fed.add(b); } if (!real(a)) rim.add(b); if (!real(b)) rim.add(a); }
  const sum = new Map(); let all = 0; list.forEach((f, i) => { if (f.area > 0) { sum.set(root(i), (sum.get(root(i)) || 0) + f.area); all += f.area; } });
  const near = new Set(); for (const [e, a, b] of E) if (e.kind !== 3 && real(a) && real(b)) { if (fed.has(a)) near.add(b); if (fed.has(b)) near.add(a); }
  const gone = (i) => !real(i) || (!fed.has(i) && rim.has(i) && near.has(i)), P = (e) => [net.x[e.a], net.y[e.a], net.x[e.b], net.y[e.b]];
  const keep = E.filter(([, a, b]) => !(gone(a) && gone(b)));
  // 同一張檔案上的正面與背面各是一群，加起來算
  return { share: all ? [...sum].filter(([k]) => fed.has(k) || [...fed].some((i) => root(i) === k)).reduce((n, [, v]) => n + (v > all * 0.25 ? v : 0), 0) / all : 0, kept: [[...keep.map(([e]) => e), ...stub].filter((e) => e.kind !== 3).map(P), fold] };
}
// 折線有一部分用了刀線的顏色：和折線在同一直線上、兩端都沒接到東西的零碎短線，其實是折線的一段
function strays(cut, fold) {
  if (!fold.length || cut.length > 4000) return [cut, fold];
  const net = new Net().add(cut), star = net.star(), L = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]), free = (s) => star.get(net.at(s[0], s[1]))?.length === 1 && star.get(net.at(s[2], s[3]))?.length === 1, bits = cut.filter((s) => L(s) < 8 && free(s));
  if (bits.length < 3) return [cut, fold];
  const near = fold.filter((s) => L(s) > 0.4), hit = new Set(), q = [...near];
  while (q.length) { // 從折線往兩頭一段一段接
    const f = q.pop(), l = L(f), u = (f[2] - f[0]) / l, v = (f[3] - f[1]) / l;
    for (const s of bits) {
      if (hit.has(s)) continue; const t = [(s[0] - f[0]) * u + (s[1] - f[1]) * v, (s[2] - f[0]) * u + (s[3] - f[1]) * v], d = Math.max(Math.abs((s[0] - f[0]) * v - (s[1] - f[1]) * u), Math.abs((s[2] - f[0]) * v - (s[3] - f[1]) * u));
      if (d < 0.5 && Math.min(...t) < l + 4 && Math.max(...t) > -4) { hit.add(s); q.push(s); }
    }
  }
  return hit.size < 3 ? [cut, fold] : [cut.filter((s) => !hit.has(s)), [...fold, ...hit]];
}
function parted(cut) {
  const net = new Net().add(cut); net.prune();
  const { list, face } = net.faces(), len = (e) => Math.hypot(net.x[e.a] - net.x[e.b], net.y[e.a] - net.y[e.b]), wide = list.map((f) => f.area > 40 && f.area / f.ring.reduce((n, v, i) => n + Math.hypot(net.x[v] - net.x[f.ring[(i + 1) % f.ring.length]], net.y[v] - net.y[f.ring[(i + 1) % f.ring.length]]), 0) > 3);
  return [...net.edges.values()].reduce((n, e) => { const a = face.get(e.a * 1e6 + e.b), b = face.get(e.b * 1e6 + e.a); return n + (a !== b && wide[a] && wide[b] ? len(e) : 0); }, 0);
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
function hasArt(info, die, T, shape, parts) {
  if (!shape.ok || !die.items) return false;
  if (parts.list.some((p) => p.role !== 'art' && p.role !== 'none')) return true; // 有白墨或加工的圖層
  const l = info.items.filter((o) => !die.items.has(o) && ['fill', 'image', 'shade'].includes(o.t) && !o.thin && o.box && !o.ink?.white).map((o) => { const a = T(o.box[0], o.box[1]), b = T(o.box[2], o.box[3]); return [Math.min(a[0], b[0]) - shape.box[0], Math.min(a[1], b[1]) - shape.box[1], Math.max(a[0], b[0]) - shape.box[0], Math.max(a[1], b[1]) - shape.box[1]]; });
  let n = 0, k = 0;
  if (l.length) for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const x = ((i + 0.5) / 24) * shape.w, y = ((j + 0.5) / 24) * shape.h; if (!shape.rings.some((r) => inRing(r, x, y))) continue; n++; if (l.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3])) k++; }
  return n > 0 && k / n > 0.12;
}

/* ---------- 檔案裡的圖稿：拿掉刀模線後單獨轉成圖 ---------- */

const lineTest = (die) => { const s = new Set([...die.groups.filter((g) => g.role !== 'none'), ...(die.guides || [])].flatMap((g) => [g.key, ...(g.also || [])])); return (o) => s.has(groupKey(o)); };
const PAD = 3; // 四周多帶 3 mm 出血
const toPNG = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(say('圖稿太大，瀏覽器無法處理。'))), 'image/png'));
// box：外形在頁面上的位置（mm，看到的方向）
// 照圖層的用途各轉一張：回傳 { art, white, layers: [{ type, name, img }] }。白墨與加工只看範圍，一律轉成黑色
async function splitArt(cut, die, parts, name) {
  const line = lineTest(die), of = new Map(parts.list.map((p) => [p.key, p.role])), role = (o) => of.get(partOf(o)) || 'art', out = { art: null, white: null, layers: [] };
  for (const r of new Set(['art', ...of.values()])) {
    if (r === 'none') continue;
    const names = parts.list.filter((p) => p.role === r).map((p) => p.name || '未命名圖層'); if (!names.length && of.size) continue;
    const img = await cut((o) => line(o) || role(o) !== r, r !== 'art', r === 'art' ? name : `${names.join('＋')}（${name}）`);
    if (r === 'art') out.art = img; else if (r === 'white') out.white = img; else out.layers.push({ type: r, name: names.join('＋'), img });
  }
  return out;
}
const blacken = (c) => { const g = c.getContext('2d'); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.restore(); };
async function pdfArt(doc, i, drop, mask, box, name) {
  const pdf = await openPdfData(await doc.without(i, drop)), pg = await pdf.getPage(1), w = box[2] - box[0] + 2 * PAD, h = box[3] - box[1] + 2 * PAD;
  const s = Math.min(300 / 25.4, 6000 / Math.max(w, h), Math.sqrt((mask ? 9e6 : 16e6) / (w * h))), scale = s / MM, c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale, offsetX: -(box[0] - PAD) * s, offsetY: -(box[1] - PAD) * s }), background: 'rgba(0,0,0,0)' }).promise;
  if (mask) blacken(c);
  const blob = await toPNG(c); c.width = c.height = 0; pdf.destroy();
  return { ...(await loadArt(new File([blob], name, { type: 'image/png' }))), vector: true, phys: { w, h } };
}
async function svgArt(src, drop, mask, box, name) {
  const root = parseSvg(src.text), w = box[2] - box[0] + 2 * PAD, h = box[3] - box[1] + 2 * PAD;
  for (const o of src.info.items) if (o.n !== undefined && drop(o)) root.querySelector(`[data-pr="${o.n}"]`)?.remove();
  root.setAttribute('viewBox', [src.vb[0] + (box[0] - PAD) / src.k, src.vb[1] + (box[1] - PAD) / src.k, w / src.k, h / src.k].join(' '));
  root.setAttribute('width', w); root.setAttribute('height', h); root.setAttribute('preserveAspectRatio', 'none');
  const a = await loadArt(new File([new XMLSerializer().serializeToString(root)], name, { type: 'image/svg+xml' }));
  if (!mask) return { ...a, phys: { w, h } };
  const c = document.createElement('canvas'); c.width = a.img.naturalWidth; c.height = a.img.naturalHeight; c.getContext('2d').drawImage(a.img, 0, 0); blacken(c);
  return { ...(await loadArt(new File([await toPNG(c)], name, { type: 'image/png' }))), vector: true, phys: { w, h } };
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
      let op = 1, hid = false, layer = null, any = null;
      for (let q = e; q && q !== root; q = q.parentNode) {
        const s = q === e ? cs : view.getComputedStyle(q); if (s.display === 'none') hid = true; op *= parseFloat(s.opacity) || 0;
        for (const a of [q.getAttribute('inkscape:label'), q.getAttribute('data-name'), q.id, q.getAttribute('class')]) if (a && !layer && (groupKey.named(clean(a)) || partNamed(clean(a)))) layer = clean(a);
        if (q.nodeName === 'g') any = clean(q.getAttribute('inkscape:label') || q.getAttribute('data-name') || q.id || '') || any; // 都認不出來時用最外層群組的名字
      }
      if (hid || op < 0.02) continue;
      const M = inv.multiply(e.getScreenCTM()), P = (x, y) => [(M.a * x + M.c * y + M.e - vb[0]) * k * MM, H - (M.b * x + M.d * y + M.f - vb[1]) * k * MM];
      e.setAttribute('data-pr', n);
      const base = { n: n++, layer: layer || any, op: true, a: 1 };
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

/* ---------- 範例：三角柱盒（公版沒有的盒型） ---------- */

export function sampleDie() {
  const a = 54, L = 130, g = 12, m = 10, x0 = m + 48, x1 = x0 + L, y = [0, 1, 2, 3].map((i) => m + a * i), h = (a - 1) * Math.sqrt(0.75), P = (l) => l.map((p) => p.map((v) => round(v)).join(' ')).join('L');
  // 端蓋：三角形，兩條斜邊各有一片插進盒裡的翼片。s：1 右邊、-1 左邊；由上往下
  const cap = (x, s) => {
    const A = [x, y[1] + 0.5], T = [x + s * h, y[1] + a / 2], B = [x, y[2] - 0.5], tab = (p, q, up) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]), e = [(q[0] - p[0]) / l, (q[1] - p[1]) / l], n = [s * Math.abs(e[1]), up * Math.abs(e[0])]; return [[p[0] + e[0] * 6 + n[0] * 9, p[1] + e[1] * 6 + n[1] * 9], [q[0] - e[0] * 6 + n[0] * 9, q[1] - e[1] * 6 + n[1] * 9]]; };
    return { cut: [A, ...tab(A, T, -1), T, ...tab(T, B, 1), B], fold: `M${P([A, T, B])}M${P([A, B])}` };
  };
  const r = cap(x1, 1), l = cap(x0, -1), W = x1 + 48 + m, H = y[3] + g + m;
  const cut = `M${P([[x0, y[0]], [x1, y[0]], ...r.cut, [x1, y[3]], [x1 - 7, y[3] + g], [x0 + 7, y[3] + g], [x0, y[3]], ...l.cut.reverse()])}Z`, fold = [1, 2, 3].map((i) => `M${x0} ${y[i]}H${x1}`).join('') + r.fold + l.fold;
  return new File([`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><g id="cut" fill="none" stroke="#e6007e" stroke-width=".25"><path d="${cut}"/></g><g id="fold" fill="none" stroke="#0093d0" stroke-width=".25" stroke-dasharray="3 2"><path d="${fold}"/></g></svg>`], '三角柱盒範例.svg', { type: 'image/svg+xml' });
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
// 沒有原始檔時（以前存的刀模），用目前的外形重建一份可以調整線條的檔案。d：dimsOf 的格式
export function dieFile(d) {
  const ring = (f) => { let s = ''; for (let i = 0; i < f.length; i += 2) s += `${i ? 'L' : 'M'}${f[i]} ${f[i + 1]}`; return `${s}Z`; }, line = (l) => l.map((q) => `M${q[0]} ${q[1]}L${q[2]} ${q[3]}`).join('');
  const g = (id, c, p) => (p ? `<g id="${id}" fill="none" stroke="${c}" stroke-width=".25"${id === 'fold' ? ' stroke-dasharray="3 2"' : ''}><path d="${p}"/></g>` : '');
  return new File([`<svg xmlns="http://www.w3.org/2000/svg" width="${d.w}mm" height="${d.h}mm" viewBox="0 0 ${d.w} ${d.h}">${g('cut', '#e6007e', d.rings.map(ring).join('') + d.holes.map((q) => ring(q.slice(1))).join('') + line(d.slits))}${g('fold', '#0093d0', line(d.folds))}</svg>`], '目前的刀模.svg', { type: 'image/svg+xml' });
}
export function rescale(d, w) {
  const k = w / d.w, m = (l) => l.map((v) => round(v * k));
  return { w: round(d.w * k), h: round(d.h * k), rings: d.rings.map(m), holes: d.holes.map(([n, ...l]) => [n, ...m(l)]), folds: d.folds.map(m), slits: d.slits.map(m), panels: d.panels.map(m), ...foldsLike(d, k) };
}
// 折立體的設定（js/foldui.js）：主面上的一點、改過的折線 [中點 x, y, 角度]、全部反向、擺放、轉向。都是選填，沒有就照自動判斷
export function foldsLike(d, k = 1) {
  const o = {}, m = (v) => round(v * k);
  if (d.base) o.base = d.base.map(m);
  if (d.bends) o.bends = d.bends.map(([x, y, a]) => [m(x), m(y), a]);
  for (const q of ['kind', 'all', 'pose', 'turn', 'fill', 'tint']) if (d[q]) o[q] = d[q];
  return o;
}
const okFold = (d) => { const n = (l, c) => Array.isArray(l) && l.length === c && l.every(Number.isFinite); return (d.base === undefined || n(d.base, 2)) && (d.bends === undefined || (Array.isArray(d.bends) && d.bends.length <= 600 && d.bends.every((q) => n(q, 3) && Math.abs(q[2]) <= 180))) && (d.all === undefined || d.all === 1) && (d.kind === undefined || Object.hasOwn(KINDS, d.kind)) && (d.pose === undefined || POSE.includes(d.pose)) && (d.fill === undefined || Object.hasOwn(FILLS, d.fill)) && (d.tint === undefined || /^#[0-9a-f]{6}$/i.test(d.tint)) && (d.turn === undefined || [90, 180, 270].includes(d.turn)); };
// 專案檔可能是別人給的：形狀不對就當作沒有刀模
export function validDie(d) {
  const ok = (l, n) => Array.isArray(l) && l.length <= 6000 && l.every((q) => Array.isArray(q) && (n ? q.length === n : q.length >= 6 && q.length <= 60000) && q.every((v) => Number.isFinite(v) && Math.abs(v) <= SIZE[1] * 1.1));
  return !!d && [d.w, d.h].every((v) => Number.isFinite(v) && v >= 1 && v <= SIZE[1] * 1.05) && ok(d.rings) && d.rings.length > 0 && ok(d.holes) && d.holes.every((q) => q[0] >= 0 && q[0] < d.rings.length) && ok(d.folds, 4) && ok(d.slits, 4) && ok(d.panels, 4) && okFold(d);
}

// 範例圖案：最大的一片放封面、另一片同樣大小的放封底，其他鋪底色，和公版盒型一樣
function samplePlan(d) {
  const l = d.panels.map(([a, b, c, e]) => ({ x: a, y: b, w: c - a, h: e - b })), f = canFold(d) && frontOf(d), n = f ? l.findIndex((p) => Math.hypot(p.x - f[0], p.y - f[1]) + Math.hypot(p.x + p.w - f[2], p.y + p.h - f[3]) < 4) : -1;
  if (n > 0) l.unshift(...l.splice(n, 1)); // 折起來時的正面放封面
  const big = l[0], out = [{ role: 'mailFill', x: 0, y: 0, w: d.w, h: d.h, inRole: 'blank' }];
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
// 所有壓痕合成一張網格，正反面各一份。lines：[{ line: [x1, y1, x2, y2], m：所在那一片的位置（攤平時不用） }]
export function creases(d, lines, t) {
  const pos = [], uv = [], idx = [], hw = 0.7, v = new THREE.Vector3();
  for (const { line: [x1, y1, x2, y2], m } of lines) for (const s of [1, -1]) {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = (-(y2 - y1) / l) * hw, ny = ((x2 - x1) / l) * hw, c = pos.length / 3;
    for (const [x, y] of [[x1 - nx, y1 - ny], [x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny]]) { v.set(x - d.w / 2, d.h / 2 - y, s * (t / 2 + 0.014)); if (m) v.applyMatrix4(m); pos.push(v.x, v.y, v.z); }
    uv.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(...(s > 0 ? [0, 1, 2, 0, 2, 3] : [3, 2, 0, 2, 1, 0]).map((q) => q + c));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const o = new THREE.Mesh(g, creaseMat());
  o.userData.noBounds = true;
  return o;
}

export const CUSTOM = {
  id: 'custom', group: 'custom', own: true, name: '自訂刀模', sub: '上傳自己的刀模', gsm: 350, fields: [], open: 0,
  bulky: isThick, // 折好的盒子不疊起來，在桌面上排開
  book: (d) => isBook(d) && lidOf(d), // 書型盒與卡夾可以翻開：回傳建議的角度
  lidAtStart,
  foldable: canFold, // 有折線才有「折起／攤平」
  upright: (d, open = 0) => open < 0.9 && canFold(d) && posedAs(d) === 'stand',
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
    if (canFold(d)) {
      const { group, still, M } = foldSheet(d, t, k.mats, 1 - k.open, { pose: posedAs(d), turn: d.turn || 0, lid: k.lid || 0 });
      if (still.length) group.add(creases(d, still, t));
      const s = Math.max(0, Math.min(1, (0.62 - k.open) / 0.08));
      if (s) group.add(blisters(d, t, M, s, k.plastic));
      return group;
    }
    for (const p of k.layout.pieces) {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2, c = (r) => r.map(([x, y]) => [x - cx, cy - y]), { obj } = k.mk(p.id, t, { poly: c(p.poly), cuts: p.slots.map(c) });
      obj.rotation.y = Math.PI; obj.position.set(cx - d.w / 2, d.h / 2 - cy, 0);
      g.add(obj);
    }
    if (d.folds.length) g.add(creases(d, d.folds.map((line) => ({ line })), t));
    return g;
  },
};
