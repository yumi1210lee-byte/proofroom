// 刀模線：從頁面上的線條找出刀線與折線，再檢查圖稿有沒有壓線、沒做出血、刀線有沒有缺口。
// 各家的畫法不一樣：有的用特別色或圖層名稱標示，有的刀線與折線同一個顏色、外面再畫一圈出血線。
// 所以先看名稱，沒有名稱再看幾何關係（外圍封閉的是刀線、裡面兩端接到刀線的是折線），判斷結果都可以由使用者更改。
// 座標是 PDF 的 pt；區域判斷用一張約 0.25 mm 的格子圖
import { MM, cross, mm } from './preflight.js';
import { partNamed } from './layers.js';
import { joinDashes } from './net.js';

const NAME = {
  fold: /fold|crease|scor(e|ing)|perf|折|摺|壓線|壓痕|騎縫|撕/i,
  none: /bleed|safe|guide|dimension|center|出血|安全|標註|尺寸/i,
  cut: /die|\bcut|cut\b|cutcontour|thru|刀|裁|軋|模切|啤/i,
};
// 工作台「下載刀模 SVG」用的顏色：刀線洋紅、折線藍、出血紅、安全範圍綠
const OURS = { cut: [230, 0, 126], fold: [0, 147, 208], bleed: [229, 72, 77], safe: [47, 163, 107] };
const named = (s) => (!s ? null : Object.keys(NAME).find((k) => NAME[k].test(s)) || null);
export const ROLES = { cut: '刀線（裁切）', fold: '折線', mix: '刀線＋折線', none: '不是刀模線' };

/* ---------- 線條分組 ---------- */

const pct = (v) => Math.round(v * 100);
function colorOf(k) {
  if (k.spots) { const n = Object.keys(k.spots); return { label: n.join('＋'), spot: true, css: '#e07a3f', pure: true }; }
  if (k.rgb) { const v = k.rgb.map((x) => Math.round(x * 255)); return { label: `RGB ${v.join(' ')}`, css: `rgb(${v})`, pure: Math.max(...v) - Math.min(...v) > 90, dark: Math.max(...v) < 70, ours: Object.keys(OURS).find((n) => OURS[n].every((x, i) => Math.abs(x - v[i]) < 4)) }; }
  const css = `rgb(${[k.c, k.m, k.y].map((x) => Math.round(255 * (1 - x) * (1 - k.k)))})`, l = [['C', k.c], ['M', k.m], ['Y', k.y], ['K', k.k]].filter(([, v]) => v > 0.005).map(([n, v]) => n + pct(v)).join(' ');
  return { label: l || '白色', css, pure: k.k < 0.3 && Math.max(k.c, k.m, k.y) > 0.7, dark: k.k > 0.6, white: !l };
}
// 一個物件屬於哪一組線；不是線條就回傳 null
export function groupKey(o, c = null) {
  if (!o.geo || !(o.t === 'line' ? o.lw < 3.5 || o.broad : o.thin) || !o.ink || o.ink.none || o.ink.all) return null;
  if (partNamed(o.layer) && !named(o.layer)) return null; // 白墨、打凸、標示這些圖層裡的線不是刀模
  c ||= colorOf(o.ink);
  return c.white ? null : [c.label, o.dash ? 'd' : 's', named(o.layer) ? o.layer : ''].join('|');
}
groupKey.named = named;
// 有些製圖軟體把整份刀模（刀線也是）畫成長長的點畫線，再拆成一段一段：同一直線上、間隔都一樣大、兩端都沒接到東西的缺口補起來
function mend(groups) {
  const ends = new Map(), G = 0.35 * MM, at = (x, y) => [Math.round(x / G), Math.round(y / G)], near = (x, y) => { const [a, b] = at(x, y); let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += ends.get((a + i) * 1e5 + b + j) || 0; return n; };
  for (const g of groups) for (const s of g.segs) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const [a, b] = at(x, y), k = a * 1e5 + b; ends.set(k, (ends.get(k) || 0) + 1); }
  const gaps = [], frees = [];
  for (const g of groups) {
    const free = []; // 懸空的端點與它往外的方向
    for (const s of g.segs) { const l = Math.hypot(s[2] - s[0], s[3] - s[1]); if (l < 1.2 * MM) continue; const u = (s[2] - s[0]) / l, v = (s[3] - s[1]) / l; if (near(s[0], s[1]) === 1) free.push([s[0], s[1], -u, -v, l, s]); if (near(s[2], s[3]) === 1) free.push([s[2], s[3], u, v, l, s]); }
    if (free.length > 3000) continue;
    for (const a of free) frees.push([a, g]);
    for (let i = 0; i < free.length; i++) {
      const a = free[i]; let best = null;
      for (let k = 0; k < free.length; k++) { const b = free[k], dx = b[0] - a[0], dy = b[1] - a[1], t = dx * a[2] + dy * a[3]; if (k !== i && t > 0.4 * MM && t < 8 * MM && a[2] * b[2] + a[3] * b[3] < -0.9995 && Math.abs(dx * a[3] - dy * a[2]) < 0.15 * MM && (!best || t < best[0])) best = [t, k]; }
      if (best && best[1] > i) gaps.push([best[0], a, free[best[1]], g]);
    }
  }
  if (gaps.length < 12 || gaps.length > 4000) return;
  const wideGap = gaps.filter((q) => q[0] > 1.5 * MM); if (wideGap.length < 12) return;
  const mode = wideGap.map((q) => q[0]).sort((a, b) => a - b), n = (v) => mode.filter((w) => Math.abs(w - v) < 0.12 * MM).length, top = mode.reduce((m, v) => (n(v) > n(m) ? v : m)), same = gaps.filter((q) => Math.abs(q[0] - top) < 0.12 * MM); if (same.length < 12 || same.length < 0.5 * wideGap.length) return;
  const ok = gaps.filter((q) => q[0] < top + 0.12 * MM); // 確定是點畫線之後，短一點的缺口也是（線段不夠長時，間隔會跟著縮小）
  const dash = same.flatMap((q) => [q[1][4], q[2][4]]).sort((a, b) => a - b); if (dash[dash.length >> 1] < 2 * top) return; // 線段比缺口長得多才是點畫線；差不多長的是撕線
  // 缺口剛好落在轉角：另一端已經接著別的線，距離對得上就補
  const used = new Set(ok.flatMap((q) => [q[1], q[2]])), tips = groups.flatMap((g) => g.segs.filter((s) => s[4] > MM).flatMap((s) => [[s[0], s[1]], [s[2], s[3]]])), add = [];
  for (const [a, g] of frees) { if (used.has(a)) continue; const to = tips.find(([x, y]) => { const dx = x - a[0], dy = y - a[1], t = dx * a[2] + dy * a[3]; return Math.abs(t - top) < 0.12 * MM && Math.abs(dx * a[3] - dy * a[2]) < 0.15 * MM; }); if (to) add.push([g, [a[0], a[1], ...to, Math.hypot(to[0] - a[0], to[1] - a[1]), 0]]); }
  for (const [g, s] of add) { g.segs.push(s); g.len += s[4]; }
  // 補好的整條接成一段
  const up = new Map(), root = (s) => { while (up.has(s)) s = up.get(s); return s; };
  for (const [t, a, b, g] of ok) { g.len += t; const p = root(a[5]), q = root(b[5]); if (p !== q) up.set(q, p); }
  for (const g of groups) {
    const sets = new Map(); for (const s of g.segs) { const r = root(s); if (sets.has(r)) sets.get(r).push(s); else sets.set(r, [s]); }
    if (sets.size < g.segs.length) g.segs = [...sets.values()].map((l) => { if (l.length < 2) return l[0]; const m = l.reduce((p, q) => (q[4] > p[4] ? q : p)), u = (m[2] - m[0]) / m[4], v = (m[3] - m[1]) / m[4], P = l.flatMap((q) => [[q[0], q[1]], [q[2], q[3]]]).sort((p, q) => (p[0] - q[0]) * u + (p[1] - q[1]) * v), [A, B] = [P[0], P.at(-1)]; return [...A, ...B, Math.hypot(B[0] - A[0], B[1] - A[1]), 0]; });
  }
}
export function lineGroups(info) {
  const map = new Map(), G = 0.8 * MM, spot = new Set(), at = (x, y) => Math.round(x / G) * 1e5 + Math.round(y / G);
  // 短的細長填色只有在整份刀模都外框化時才是刀線；刀模用線條畫的檔案裡，它們是圖案和文字
  // 平常 3.5 pt 以上的線是圖案；整份刀模都用粗線畫的時候（大尺寸的盒子縮小輸出才看得清楚），粗線就是刀模線
  let fine = 0, thick = 0; const run = (o) => { let n = 0; for (let i = 0; i < o.geo.length; i += 4) n += Math.hypot(o.geo[i + 2] - o.geo[i], o.geo[i + 3] - o.geo[i + 1]); return n; };
  for (const o of info.items) if (o.geo && o.t === 'line') { if (o.lw < 3.5) fine += run(o); else if (o.lw < 12) thick += run(o); }
  if (thick > 1.5 * fine) for (const o of info.items) if (o.geo && o.t === 'line' && o.lw >= 3.5 && o.lw < 12) o.broad = true;
  let solid = 0, filled = 0; for (const o of info.items) if (o.geo && !o.bit && (o.thin || (o.t === 'line' && (o.lw < 3.5 || o.broad)))) { const n = run(o); if (o.thin) filled += n / 2; else solid += n; }
  // 很短的彎筆畫：碰得到其他線才是刀模的圓角，碰不到的多半是文字
  if (info.items.some((o) => o.bit)) for (const o of info.items) if (o.geo && !o.bit && (o.t === 'line' || o.thin)) for (let i = 0; i < o.geo.length; i += 2) spot.add(at(o.geo[i], o.geo[i + 1]));
  const alone = (o) => { for (let i = 0; i < o.geo.length; i += 2) { const x = o.geo[i], y = o.geo[i + 1]; for (const [dx, dy] of [[0, 0], [G, 0], [-G, 0], [0, G], [0, -G]]) if (spot.has(at(x + dx, y + dy))) return false; } return true; };
  for (const o of info.items) {
    if (o.bit && o.geo && (solid > filled || (o.bit === 2 && alone(o)))) continue;
    const c = o.geo && o.ink && !o.ink.none && !o.ink.all ? colorOf(o.ink) : null, key = c && groupKey(o, c);
    if (!key) continue;
    const lay = named(o.layer) ? o.layer : '';
    let g = map.get(key);
    if (!g) map.set(key, g = { key, ...c, dash: !!o.dash, layer: lay, name: named(lay) || (c.spot ? named(c.label) : null), items: [], segs: [], len: 0, op: true });
    g.items.push(o); if (!o.op) g.op = false;
    for (let i = 0; i < o.geo.length; i += 4) { const l = Math.hypot(o.geo[i + 2] - o.geo[i], o.geo[i + 3] - o.geo[i + 1]); if (l < 0.02) continue; g.len += o.thin ? l / 2 : l; g.segs.push([o.geo[i], o.geo[i + 1], o.geo[i + 2], o.geo[i + 3], l, o.thin ? 1 : 0]); }
  }
  // 同一種線混了兩個相近的顏色（K100 與四色黑）：併進比較長的那一組。圖案和文字都是很碎的小段，顏色再近也不能併
  const l = [...map.values()].sort((a, b) => b.len - a.len), rgb = (g) => g.css.match(/\d+/g)?.map(Number) || [];
  const plain = new Set(l.filter((g) => g.segs.reduce((n, q) => n + (q[4] > 3 * MM ? q[4] : 0), 0) > 0.5 * g.segs.reduce((n, q) => n + q[4], 0)));
  for (const g of l.slice().reverse()) {
    if (g.name || g.ours || g.spot || !plain.has(g)) continue;
    const to = l.find((o) => o !== g && plain.has(o) && o.len >= g.len && map.has(o.key) && !o.name && !o.ours && !o.spot && o.dash === g.dash && o.layer === g.layer && rgb(o).length === 3 && rgb(o).every((v, i) => Math.abs(v - rgb(g)[i]) < 30)); if (!to) continue;
    to.items.push(...g.items); to.segs.push(...g.segs); to.len += g.len; to.op &&= g.op; (to.also ||= []).push(g.key, ...(g.also || [])); map.delete(g.key);
  }
  // 月曆這種一頁有上萬個外框字的：字和刀線同色也會混進來，又多又碎，整組算起來要十幾秒。很小的一筆一筆不看，只留大的
  for (const g of map.values()) {
    if (g.segs.length < 12000) continue;
    const segs = []; let run = [], b = null;
    const end = () => { if (b && Math.max(b[2] - b[0], b[3] - b[1]) > 12 * MM) for (const q of run) segs.push(q); run = []; b = null; };
    for (const o of g.items) { let px = 1e9, py = 1e9; for (let i = 0; i < o.geo.length; i += 4) { const [x, y, z, w] = [o.geo[i], o.geo[i + 1], o.geo[i + 2], o.geo[i + 3]]; if (Math.abs(x - px) + Math.abs(y - py) > 0.05) end(); b = b ? [Math.min(b[0], x, z), Math.min(b[1], y, w), Math.max(b[2], x, z), Math.max(b[3], y, w)] : [Math.min(x, z), Math.min(y, w), Math.max(x, z), Math.max(y, w)]; const n = Math.hypot(z - x, w - y); if (n >= 0.02) run.push([x, y, z, w, n, o.thin ? 1 : 0]); px = z; py = w; } end(); }
    if (segs.length && segs.length < g.segs.length * 0.5) { g.segs = segs; g.len = segs.reduce((n, q) => n + (q[5] ? q[4] / 2 : q[4]), 0); }
  }
  for (const g of map.values()) g.segs = tidy(g.segs);
  mend([...map.values()].filter((g) => g.len > 80 * MM && g.segs.length < 3000));
  // 太短的（標註、圖示裡的線）不可能是刀模；特別色有命名的一定留著
  info.dieShort = [...map.values()].filter((g) => !g.name && !g.ours && g.len <= 80 * MM && g.len > 3 * MM); // 刀線裡漏了一段畫成別色的，會從這裡補（custom.js）
  return [...map.values()].filter((g) => g.name || g.ours || g.len > 80 * MM).sort((a, b) => b.len - a.len).slice(0, 12);
}

// 外框化的線（一條線變成細長的框）換回中間的一條線：找出兩頭的短邊，把框拆成來回兩半再取平均
function unline(segs) {
  const out = []; let ring = [];
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), put = (l) => { for (let i = 1; i < l.length; i++) { const q = d(l[i - 1], l[i]); if (q > 0.02) out.push([...l[i - 1], ...l[i], q, 0]); } };
  const flush = () => {
    const r = ring; ring = []; if (!r.length) return;
    const n = r.length, shut = n > 2 && Math.hypot(r[n - 1][2] - r[0][0], r[n - 1][3] - r[0][1]) < 0.02, P = r.map((s) => [s[0], s[1]]), b = P.reduce((v, [x, y]) => [Math.min(v[0], x), Math.min(v[1], y), Math.max(v[2], x), Math.max(v[3], y)], [1e9, 1e9, -1e9, -1e9]);
    const caps = r.map((s, i) => [s[4], i]).filter((c) => c[0] < 0.8 * MM).sort((p, q) => p[0] - q[0]);
    if (shut && n > 3) for (const [w, i] of caps.slice(0, 6)) for (const [v, j] of caps.slice(0, 6)) {
      if (j <= i || Math.abs(w - v) > 0.15 * MM + 0.2 * w) continue;
      const one = [], two = []; for (let k = (i + 1) % n; ; k = (k + 1) % n) { one.push(P[k]); if (k === j) break; } for (let k = (j + 1) % n; ; k = (k + 1) % n) { two.unshift(P[k]); if (k === i) break; }
      const len = (q) => q.reduce((m, p, k) => m + (k ? d(p, q[k - 1]) : 0), 0), a = len(one), c = len(two); if (Math.max(a, c) < 1.2 * Math.max(w, v) || Math.abs(a - c) > 4 * Math.max(w, v) + 0.03 * a || d(one[0], two[0]) > 0.9 * MM || d(one.at(-1), two.at(-1)) > 0.9 * MM) continue;
      const off = (p, q) => { let m = 1e9; for (let k = 1; k < q.length; k++) { const x = q[k][0] - q[k - 1][0], y = q[k][1] - q[k - 1][1], t = Math.max(0, Math.min(1, ((p[0] - q[k - 1][0]) * x + (p[1] - q[k - 1][1]) * y) / (x * x + y * y || 1))); m = Math.min(m, Math.hypot(p[0] - q[k - 1][0] - t * x, p[1] - q[k - 1][1] - t * y)); } return m; };
      if (one.some((p) => off(p, two) > 0.9 * MM) || two.some((p) => off(p, one) > 0.9 * MM)) continue; // 兩半要一路貼著走
      put(one.length === two.length ? one.map((p, k) => [(p[0] + two[k][0]) / 2, (p[1] + two[k][1]) / 2]) : one.length > two.length ? one : two); return;
    }
    if (shut && n > 3 && Math.max(b[2] - b[0], b[3] - b[1]) < 1.2 * MM) return; // 點畫線的點
    out.push(...r);
  };
  for (const s of segs) {
    if (!s[5]) { out.push(s); continue; }
    const p = ring.at(-1); if (p && Math.hypot(s[0] - p[2], s[1] - p[3]) > 0.02) flush();
    ring.push(s); if (ring.length > 2 && Math.hypot(s[2] - ring[0][0], s[3] - ring[0][1]) < 0.02) flush();
  }
  flush();
  return out;
}
// 直線被切成好幾小段（轉檔時常見）或虛線一小段一小段畫：接回整條，後面才看得出兩端接在哪裡
function tidy(segs) {
  const raw = [], l = [], seen = new Set(), key = (x, y) => `${Math.round(x * 5)},${Math.round(y * 5)}`, meet = new Map();
  for (const s of unline(segs)) {
    if (s[5]) { raw.push(s); continue; } // 換不成中間線的外框，一小段都不能少
    const a = `${Math.round(s[0] * 20)},${Math.round(s[1] * 20)}`, b = `${Math.round(s[2] * 20)},${Math.round(s[3] * 20)}`, k = a < b ? a + b : b + a; if (seen.has(k)) continue; seen.add(k); // 重複疊在一起的
    raw.push(s); for (const k of [key(s[0], s[1]), key(s[2], s[3])]) meet.set(k, (meet.get(k) || 0) + 1);
  }
  for (const s of raw) {
    const p = l.at(-1);
    if (p && !p[5] && !s[5] && meet.get(key(s[0], s[1])) === 2 && Math.hypot(s[0] - p[2], s[1] - p[3]) < 0.01 && Math.abs((p[2] - p[0]) * (s[3] - s[1]) - (p[3] - p[1]) * (s[2] - s[0])) < 1e-3 * p[4] * s[4] && (p[2] - p[0]) * (s[2] - s[0]) + (p[3] - p[1]) * (s[3] - s[1]) > 0) { p[2] = s[2]; p[3] = s[3]; p[4] = Math.hypot(p[2] - p[0], p[3] - p[1]); } else l.push([...s]);
  }
  const bit = (s) => s[4] < 6 * MM && !s[5], ends = new Map();
  if (l.filter(bit).length < 20) return l;
  for (const s of l) for (const k of [key(s[0], s[1]), key(s[2], s[3])]) ends.set(k, (ends.get(k) || 0) + 1);
  const dash = (s) => bit(s) && ends.get(key(s[0], s[1])) === 1 && ends.get(key(s[2], s[3])) === 1, d = l.filter(dash);
  if (d.length < 20 || total(d) < total(l) * 0.4) return l;
  const mm = joinDashes(d.map((s) => s.slice(0, 4).map((v) => v / MM))).map((s) => s.map((v) => v * MM));
  return [...l.filter((s) => !dash(s)), ...mm.map((s) => [...s, Math.hypot(s[2] - s[0], s[3] - s[1]), 0])];
}

/* ---------- 區域：把刀線當牆，從外面灌水，灌不到的地方就是成品 ---------- */

function regionOf(segs, wall = 0) { // wall：牆要畫多粗（mm），缺口比較大的刀模用
  let b = [1e9, 1e9, -1e9, -1e9];
  for (const s of segs) b = [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])];
  const W = b[2] - b[0], H = b[3] - b[1]; if (!(W > 5 * MM && H > 5 * MM)) return null;
  const u = Math.max(0.25 * MM, Math.max(W, H) / 1500), M = Math.ceil((9 * MM) / u), w = Math.ceil(W / u) + 2 * M, h = Math.ceil(H / u) + 2 * M, X = (x) => (x - b[0]) / u + M, Y = (y) => (y - b[1]) / u + M;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.lineWidth = Math.max(1.7, (wall * MM) / u); g.lineCap = 'round'; g.beginPath();
  for (const s of segs) { g.moveTo(X(s[0]), Y(s[1])); g.lineTo(X(s[2]), Y(s[3])); }
  g.stroke();
  const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); // 0 還沒走到、1 牆、2 外面、3 成品
  for (let i = 0; i < m.length; i++) if (d[i * 4 + 3] > 90) m[i] = 1;
  const q = new Int32Array(w * h);
  const flood = (start, v) => {
    let a = 0, e = 0, n = 0, bb = [1e9, 1e9, -1, -1];
    q[e++] = start; m[start] = v;
    while (a < e) {
      const i = q[a++], x = i % w, y = (i / w) | 0; n++;
      if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
      if (x > 0 && !m[i - 1]) { m[i - 1] = v; q[e++] = i - 1; } if (x < w - 1 && !m[i + 1]) { m[i + 1] = v; q[e++] = i + 1; }
      if (y > 0 && !m[i - w]) { m[i - w] = v; q[e++] = i - w; } if (y < h - 1 && !m[i + w]) { m[i + w] = v; q[e++] = i + w; }
    }
    return { n, bb, v };
  };
  flood(0, 2);
  const parts = [];
  for (let i = 0; i < m.length; i++) if (!m[i]) parts.push({ ...flood(i, 3), at: i });
  const total = parts.reduce((n, p) => n + p.n, 0), keep = parts.filter((p) => p.n > total * 0.004);
  const at = (x, y) => { const i = Math.floor(X(x)), j = Math.floor(Y(y)); return i < 0 || j < 0 || i >= w || j >= h ? 2 : m[j * w + i]; };
  let bb = null;
  for (const p of keep) bb = bb ? [Math.min(bb[0], p.bb[0]), Math.min(bb[1], p.bb[1]), Math.max(bb[2], p.bb[2]), Math.max(bb[3], p.bb[3])] : p.bb.slice();
  const box = bb && [(bb[0] - 1 - M) * u + b[0], (bb[1] - 1 - M) * u + b[1], (bb[2] + 2 - M) * u + b[0], (bb[3] + 2 - M) * u + b[1]];
  return { u, w, h, m, X, Y, at, box, area: total * u * u, share: (total * u * u) / (W * H), bbox: b };
}
// 到最近一條線的距離（格子數），用來查「離刀線幾 mm」
function distance(r, segs) {
  const { w, h, X, Y } = r, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.lineWidth = 1.2; g.beginPath();
  for (const s of segs) { g.moveTo(X(s[0]), Y(s[1])); g.lineTo(X(s[2]), Y(s[3])); }
  g.stroke();
  const d = g.getImageData(0, 0, w, h).data, D = new Float32Array(w * h).fill(1e6);
  for (let i = 0; i < D.length; i++) if (d[i * 4 + 3] > 90) D[i] = 0;
  const k = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let v = D[i]; if (x) v = Math.min(v, D[i - 1] + 1); if (y) { v = Math.min(v, D[i - w] + 1); if (x) v = Math.min(v, D[i - w - 1] + k); if (x < w - 1) v = Math.min(v, D[i - w + 1] + k); } D[i] = v; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let v = D[i]; if (x < w - 1) v = Math.min(v, D[i + 1] + 1); if (y < h - 1) { v = Math.min(v, D[i + w] + 1); if (x < w - 1) v = Math.min(v, D[i + w + 1] + k); if (x) v = Math.min(v, D[i + w - 1] + k); } D[i] = v; }
  return (x, y) => { const i = Math.floor(X(x)), j = Math.floor(Y(y)); return i < 0 || j < 0 || i >= w || j >= h ? 1e6 : D[j * w + i] * r.u; };
}
// 沿著線段取點：f(x, y, 法線, 長度)
function walk(s, step, f) {
  const n = Math.max(1, Math.round(s[4] / step)), dx = (s[2] - s[0]) / s[4], dy = (s[3] - s[1]) / s[4];
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * s[4]; f(s[0] + dx * t, s[1] + dy * t, -dy, dx, i / n, (i + 1) / n); }
}
// 同一個顏色畫了刀線與折線時：兩側都在成品裡面的是折線，其餘是刀線
function split(segs, r) {
  const cut = [], fold = [], o = Math.max(0.9 * MM, r.u * 3);
  for (const s of segs) {
    let run = null;
    const end = (b) => { if (!run) return; const [a, k] = run; (k ? fold : cut).push([s[0] + (s[2] - s[0]) * a, s[1] + (s[3] - s[1]) * a, s[0] + (s[2] - s[0]) * b, s[1] + (s[3] - s[1]) * b, s[4] * (b - a), s[5]]); };
    walk(s, 2 * MM, (x, y, nx, ny, a) => { const k = r.at(x + nx * o, y + ny * o) !== 2 && r.at(x - nx * o, y - ny * o) !== 2; if (!run || run[1] !== k) { end(a); run = [a, k]; } });
    end(1);
  }
  return { cut, fold };
}

/* ---------- 判斷哪一組是刀線、哪一組是折線 ---------- */

// 端點有沒有接在別條線上
const metOf = (l) => (x, y, me) => l.some((s) => { if (s === me) return false; const u = (s[2] - s[0]) / s[4], v = (s[3] - s[1]) / s[4], t = Math.max(0, Math.min(s[4], (x - s[0]) * u + (y - s[1]) * v)); return Math.hypot(x - s[0] - u * t, y - s[1] - v * t) < 0.8 * MM; });
const total = (l) => l.reduce((n, s) => n + s[4], 0);
function guess(groups, info) {
  const role = {}, set = (g, r) => { role[g.key] = r; };
  for (const g of groups) set(g, 'none');
  if (groups.some((g) => g.ours === 'cut') && groups.some((g) => g.ours && g.ours !== 'cut')) {
    for (const g of groups) set(g, g.ours === 'cut' || g.ours === 'fold' ? g.ours : 'none');
    return { role, sure: true };
  }
  const cuts = groups.filter((g) => g.name === 'cut'), folds = groups.filter((g) => g.name === 'fold');
  if (cuts.length) {
    const solid = cuts.filter((g) => !g.dash), dash = solid.length ? cuts.filter((g) => g.dash) : [];
    for (const g of folds) set(g, 'fold');
    for (const g of dash) set(g, 'fold');
    for (const g of cuts) if (!dash.includes(g)) set(g, folds.length || dash.length ? 'cut' : 'mix');
    return { role, sure: true };
  }
  // 沒有命名：找封閉的外形，面積至少佔頁面一成
  const page = (info.media[2] - info.media[0]) * (info.media[3] - info.media[1]), cand = groups.filter((g) => g.name !== 'none').slice(0, 8);
  const closed = cand.filter((g) => !g.dash && g.len > 150 * MM).map((g) => ({ g, r: regionOf(g.segs) })).filter((c) => c.r && c.r.area > page * 0.06 && c.r.area > 400 * MM * MM);
  // 粉紅線是刀模、黑線是出血（或反過來標色）：純色那一組自己圍得起來，黑的整圈隔著一樣的距離包在外面，裡面沒有自己的折線。黑的就不列入考慮
  const far = (segs) => (x, y) => { let m = 1e9; for (const s of segs) { const u = (s[2] - s[0]) / s[4], v = (s[3] - s[1]) / s[4], t = Math.max(0, Math.min(s[4], (x - s[0]) * u + (y - s[1]) * v)), d = Math.hypot(x - s[0] - u * t, y - s[1] - v * t); if (d < m) m = d; } return m; };
  const halo = (o, c) => {
    if (o === c || o.g.pure || o.g.spot || !c.g.pure || o.r.area < c.r.area || c.g.segs.length > 3000 || o.g.segs.length > 8000) return false;
    const { cut } = split(c.g.segs, c.r), all = total(cut), near = far(o.g.segs), own = far(c.g.segs), d = [], w = []; if (all < 60 * MM) return false;
    const step = Math.max(4 * MM, all / 250); let left = 0; for (const s of cut) { left += s[4]; if (left < step && s[4] < step) continue; walk(s, step, (x, y) => { d.push(near(x, y)); w.push(Math.max(left, s[4]) / Math.max(1, Math.round(s[4] / step))); }); left = 0; }
    if (d.length < 6) return false; const mid = d.slice().sort((a, b) => a - b)[d.length >> 1]; if (mid < 0.5 * MM || mid > 5 * MM) return false;
    const sum = w.reduce((a, b) => a + b, 0), even = d.reduce((n, v, i) => n + (Math.abs(v - mid) < 0.3 * MM ? w[i] : 0), 0); if (even < 0.8 * sum) return false;
    const deep = o.g.segs.filter((s) => s[4] > 12 * MM && c.r.at((s[0] + s[2]) / 2, (s[1] + s[3]) / 2) === 3 && own((s[0] + s[2]) / 2, (s[1] + s[3]) / 2) > Math.max(1.5 * MM, c.r.u * 2)); return total(deep) < 0.08 * all;
  };
  // 版面大、刀模小的（貼紙）不到頁面的 6%，有出血線圍著就算
  const small = cand.filter((g) => g.pure && !g.dash && g.len > 100 * MM && !closed.some((c) => c.g === g)).map((g) => ({ g, r: regionOf(g.segs) })).filter((c) => c.r && c.r.area > 300 * MM * MM), dark = small.length ? cand.filter((g) => !g.pure && !g.dash && g.len > 100 * MM && !closed.some((c) => c.g === g)).map((g) => ({ g, r: regionOf(g.segs) })).filter((c) => c.r) : [];
  const halos = new Set(), dies = new Set(); for (const c of [...closed, ...small]) for (const o of [...closed, ...dark]) if (halo(o, c)) { halos.add(o.g); dies.add(c.g); if (small.includes(c) && !closed.includes(c)) closed.push(c); }
  for (const l of [closed, cand]) for (let i = l.length - 1; i >= 0; i--) if (halos.has(l[i].g || l[i])) l.splice(i, 1);
  let best = null;
  // 標註尺寸的線：兩端頂著箭頭（小小的三角形）
  const heads = info.items.filter((o) => o.geo && o.geo.length >= 12 && o.geo.length <= 48).map((o) => { let b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < o.geo.length; i += 2) b = [Math.min(b[0], o.geo[i]), Math.min(b[1], o.geo[i + 1]), Math.max(b[2], o.geo[i]), Math.max(b[3], o.geo[i + 1])]; return { o, b }; }).filter(({ o, b }) => { const w = b[2] - b[0], h = b[3] - b[1], n = o.geo.length; return Math.max(w, h) < 14 * MM && Math.max(w, h) > 1 * MM && Math.min(w, h) > 0.15 * Math.max(w, h) && Math.hypot(o.geo[0] - o.geo[n - 2], o.geo[1] - o.geo[n - 1]) < 0.3 * MM; }).slice(0, 400);
  const sized = (f) => { const l = f.segs.filter((s) => s[4] > 8 * MM); if (!l.length || !heads.length) return false; const at = (x, y) => heads.some(({ b }) => x > b[0] - 1 && x < b[2] + 1 && y > b[1] - 1 && y < b[3] + 1); return l.filter((s) => at(s[0], s[1]) && at(s[2], s[3])).length > 0.6 * l.length; };
  const dims = new Set(cand.filter((f) => f.segs.length < 60 && sized(f)));
  for (const c of closed) {
    const near = distance(c.r, c.g.segs);
    for (const f of cand) {
      if (f === c.g || dims.has(f)) continue;
      // 折線的特徵：在成品裡面，而且大多數線段的兩端接在刀線上
      const long = f.segs.filter((s) => s[4] > 4 * MM); if (!long.length) continue;
      let touch = 0, inside = 0, meet = 0; const own = f.dash ? null : metOf(f.segs);
      for (const s of long) { for (const i of [0, 2]) { const e = near(s[i], s[i + 1]) < 0.8 * MM; touch += e; meet += e || !!own?.(s[i], s[i + 1], s); } inside += c.r.at((s[0] + s[2]) / 2, (s[1] + s[3]) / 2) === 3; }
      const t = touch / (2 * long.length), n = inside / long.length;
      const score = f.dash ? t * n * (t > 0.25 && n > 0.6) : t * n * ((t > 0.5 && n > 0.8) || (t > 0.2 && n > 0.95 && c.r.share < 0.97 && meet > 1.7 * long.length));
      if (score && (!best || score > best.score)) best = { score, cut: c.g, fold: f };
    }
  }
  if (best) {
    set(best.cut, 'cut'); set(best.fold, 'fold');
    // 另一個顏色的折線（反折線常用不同顏色）：純色、那個圖層只有線條，而且每一段都在成品裡面、兩端接在刀線上
    const near = distance(closed.find((c) => c.g === best.cut).r, best.cut.segs), reg = closed.find((c) => c.g === best.cut).r, mixed = new Set(info.items.filter((o) => o.layer && o.t !== 'line').map((o) => o.layer));
    for (const f of cand) {
      if (f === best.cut || f === best.fold || !(f.pure || f.spot) || f.items.some((o) => !o.layer || mixed.has(o.layer))) continue;
      const long = f.segs.filter((s) => s[4] > 4 * MM), end = long.reduce((n, s) => n + (near(s[0], s[1]) < 0.8 * MM) + (near(s[2], s[3]) < 0.8 * MM), 0);
      if (long.length && end > long.length * 1.7 && long.every((s) => reg.at((s[0] + s[2]) / 2, (s[1] + s[3]) / 2) === 3)) set(f, 'fold');
    }
    // 折線分成兩三個顏色（內折、外折）：每一段都在成品裡面，而且長的幾乎都是兩端頂著刀線或折線。標註尺寸的線兩端是箭頭，頂不到
    for (let again = true; again;) {
      again = false; const on = distance(reg, cand.filter((g) => role[g.key] !== 'none').flatMap((g) => g.segs));
      for (const f of cand) {
        if (role[f.key] !== 'none' || f.name || f.ours || dims.has(f)) continue; const long = f.segs.filter((s) => s[4] > 4 * MM), sum = total(long); if (!long.length || total(f.segs) > 1.15 * sum || long.length > 60) continue;
        const held = long.reduce((n, s) => n + (on(s[0], s[1]) < 0.8 * MM && on(s[2], s[3]) < 0.8 * MM ? s[4] : 0), 0);
        if (held > 0.8 * sum && long.every((s) => reg.at((s[0] + s[2]) / 2, (s[1] + s[3]) / 2) === 3)) { set(f, 'fold'); again = true; }
      }
    }
    return { role, sure: false };
  }
  // 刀線自己圍不起來，要加上折線才完整（外側有一段是撕線，或刀線在折線的地方斷開）
  const solo = new Map(closed.map((c) => [c.g, c.r.area])), few = cand.slice(0, 5);
  const rimOf = (r, g) => { const o = Math.max(1.3 * MM, r.u * 3); let n = 0, k = 0; for (const s of g.segs) walk(s, 3 * MM, (x, y, nx, ny) => { n++; if (r.at(x + nx * o, y + ny * o) === 2 || r.at(x - nx * o, y - ny * o) === 2) k++; }); return n ? k / n : 0; };
  const whole = (l, wall) => { const r = regionOf(l.flatMap((g) => g.segs), wall); return r && r.area > page * 0.06 && r.area > 400 * MM * MM ? r : null; };
  const most = Math.max(...groups.map((g) => g.len)), tiny = groups.filter((g) => g.name !== 'none' && g.len < most * 0.12);
  for (const [extra, wall] of [[[], 0], [tiny, 0], [tiny, 1.6]]) {
    if (best) break;
    for (const [i, a] of few.entries()) for (const b of few.slice(i + 1)) {
      if (extra.includes(a) || extra.includes(b)) continue;
      const r = whole([a, b, ...extra], wall); if (!r) continue;
      const ra = rimOf(r, a), rb = rimOf(r, b);
      const [c, f, rc, rf] = ra > rb ? [a, b, ra, rb] : [b, a, rb, ra]; if (c.dash || r.area < (solo.get(c) || 0) * 1.15 || rc < 0.4 || rf > 0.4) continue;
      const near = distance(r, c.segs), own = metOf(f.segs), long = f.segs.filter((s) => s[4] > 4 * MM); let t = 0, m = 0;
      for (const s of long) for (const i of [0, 2]) { const e = near(s[i], s[i + 1]) < 1.2 * MM; t += e; m += e || own(s[i], s[i + 1], s); }
      t /= 2 * long.length || 1; m /= 2 * long.length || 1; const v = Math.max(t, m * 0.6) * rc * (1 - rf);
      if ((t > 0.3 || (t > 0.1 && m > 0.8)) && (!best || v > best.v)) best = { v, c, f, extra };
    }
  }
  if (best) {
    set(best.c, 'cut'); set(best.f, 'fold');
    // 換了顏色的一小段刀線：少了它外形就不完整
    for (const g of tiny) { if (g === best.c || g === best.f) continue; const l = [best.c, best.f, ...best.extra.filter((q) => q !== g)], r0 = whole(l), r1 = whole([...l, g]); if (r1 && (!r0 || r1.area > r0.area * 1.004)) set(g, rimOf(r1, g) > 0.3 ? 'cut' : 'fold'); }
    return { role, sure: false };
  }
  // 刀線與折線同色（或只有刀線）：外圍有一圈出血線，或是用不會拿來印的純色畫出外形與裡面的折線
  for (const c of closed) {
    const { cut, fold } = split(c.g.segs, c.r); const odd = c.r.share < 0.97, inner = total(fold) >= 30 * MM; // odd：外形不是單純的矩形
    if (total(cut) < 100 * MM || (!inner && !odd && !dies.has(c.g))) continue;
    const near = distance(c.r, c.g.segs);
    const bleed = dies.has(c.g) || closed.some((o) => { if (o === c || o.r.area < c.r.area) return false; let n = 0, k = 0; for (const s of o.g.segs) if (s[4] > 0.2 * MM) walk(s, 5 * MM, (x, y) => { const d = near(x, y); n++; if (d > 1.2 * MM && d < 8 * MM || c.r.at(x, y) === 1) k++; }); return n && k / n > 0.3; });
    if (bleed || (inner && c.g.pure && (odd || c.r.area > page * 0.2))) { const s = (bleed ? 2 : 1) * (c.g.pure ? 1.5 : 1); if (!best || s > best.s) best = { s, g: c.g }; }
  }
  if (best) {
    set(best.g, 'mix');
    // 同一份刀模裡另外畫成虛線、又落在成品裡面的：折線
    const reg = closed.find((c) => c.g === best.g).r;
    for (const f of cand) if (f !== best.g && f.dash) { let n = 0, k = 0; for (const s of f.segs) walk(s, 3 * MM, (x, y) => { n++; if (reg.at(x, y) === 3) k++; }); if (n && k / n > 0.6) set(f, 'fold'); }
  }
  return { role, sure: false };
}

/* ---------- 對外：一頁的刀模 ---------- */

// 回傳 null（沒有可能是刀模的線），或 { groups, on, cut, fold, region … }。roles 是使用者改過的 { key: role }
export function findDie(info, roles = {}) {
  const groups = info.dieGroups ||= lineGroups(info);
  if (!groups.length) return null;
  const auto = info.dieGuess ||= guess(groups, info), role = (g) => roles[g.key] || auto.role[g.key], sig = groups.map(role).join();
  info.dieCache ||= new Map();
  if (info.dieCache.has(sig)) return info.dieCache.get(sig);
  const pick = (r) => groups.filter((g) => role(g) === r), cutG = pick('cut'), foldG = pick('fold'), mixG = pick('mix');
  const die = { groups: groups.map((g) => ({ ...g, role: role(g) })), touched: groups.some((g) => roles[g.key]), sure: auto.sure, on: false, cut: [], fold: foldG.flatMap((g) => g.segs) };
  const wall = [...cutG, ...mixG].flatMap((g) => g.segs);
  info.dieCache.set(sig, die);
  if (!wall.length) return die;
  const region = regionOf(wall); if (!region) return die;
  die.on = true; die.region = region; die.guides = groups.filter((g) => role(g) === 'none' && (g.name === 'none' || g.ours === 'bleed' || g.ours === 'safe'));
  die.items = new Set([...cutG, ...mixG, ...foldG, ...die.guides].flatMap((g) => g.items));
  // 本站範本的出血帶是很寬的半透明線，不在線條分組裡，一樣算輔助線
  if (cutG.some((g) => g.ours)) for (const o of info.items) if (o.t === 'line' && o.ink?.rgb && ['bleed', 'safe'].includes(colorOf(o.ink).ours)) { die.items.add(o); if (!die.guides.some((g) => g.ours === colorOf(o.ink).ours)) die.guides.push(colorOf(o.ink)); }
  die.cut = cutG.flatMap((g) => g.segs);
  if (mixG.length) { const s = split(mixG.flatMap((g) => g.segs), region); die.cut.push(...s.cut); die.fold.push(...s.fold); }
  die.open = region.share < 0.12;
  die.box = die.open || !region.box ? region.bbox : region.box;
  // 物件有沒有碰到成品範圍；標註與範例放在外面，不列入檢查
  die.hits = (b) => {
    if (!cross(b, die.box)) return false;
    if (die.open) return true;
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) if (region.at(b[0] + ((b[2] - b[0]) * i) / 6, b[1] + ((b[3] - b[1]) * j) / 6) === 3) return true;
    return false;
  };
  die.judge = (r) => judgeDie(die, info, r, [...cutG, ...foldG, ...mixG], cutG.length ? cutG : mixG);
  return die;
}

const clipLen = (s, b) => { // 線段落在框裡的長度
  let a = 0, e = 1;
  for (const [p, d, lo, hi] of [[s[0], s[2] - s[0], b[0], b[2]], [s[1], s[3] - s[1], b[1], b[3]]]) {
    if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return 0; continue; }
    const t = [(lo - p) / d, (hi - p) / d].sort((x, y) => x - y); a = Math.max(a, t[0]); e = Math.min(e, t[1]);
  }
  return Math.max(0, e - a) * s[4];
};
const crossing = (b, segs, pad) => { // 線從圖文中間穿過（不只是擦到邊）
  const x = Math.min(pad, (b[2] - b[0]) * 0.2), y = Math.min(pad, (b[3] - b[1]) * 0.2), q = [b[0] + x, b[1] + y, b[2] - x, b[3] - y];
  return segs.some((s) => clipLen(s, q) > Math.min(q[2] - q[0], q[3] - q[1]) * 0.5);
};
const inPoly = (geo, x, y) => { let n = false; for (let i = 0; i < geo.length; i += 4) { const y1 = geo[i + 1], y2 = geo[i + 3]; if (y1 > y !== y2 > y && x < geo[i] + ((y - y1) / (y2 - y1)) * (geo[i + 2] - geo[i])) n = !n; } return n; };

function judgeDie(die, info, r, used, cutG) {
  const out = [], add = (lv, id, title, text, fix, more = {}) => out.push({ lv, id, title, text, fix, ...more }), { region, cut, fold } = die, around = (x, y, d = 1.5 * MM) => [x - d, y - d, x + d, y + d], cap = (l) => l.slice(0, 300);
  const art = info.items.filter((o) => !die.items.has(o) && o.box && (o.t === 'text' || !o.ink?.white) && die.hits(o.box));

  // 刀線有沒有封閉
  if (die.open) {
    const ends = looseEnds(cut);
    add('warn', 'die-open', '刀線沒有封閉', `刀線圍不出完整的外形${ends.length ? `，找到 ${ends.length} 個沒有接上的端點` : ''}。刀模要照刀線彎刀，有缺口就不知道從哪裡切。`, '把端點接起來，外圍連成一整圈；如果選錯了線，請在上方改「刀模線」。', { boxes: cap(ends).map((p) => around(...p)) });
  } else add('ok', 'die-open', '刀線', `外形封閉，展開尺寸 ${mm(die.box[2] - die.box[0])} × ${mm(die.box[3] - die.box[1])} mm${fold.length ? '，有折線' : ''}。`);

  // 重複的線
  const seen = new Map(), dup = [], both = [], twice = new Set();
  for (const [k, l] of [['c', cut], ['f', fold]]) for (const s of l) {
    if (s[4] < 2 * MM || s[5]) continue;
    const q = (v) => Math.round(v / (0.15 * MM)), a = `${q(s[0])},${q(s[1])}`, b = `${q(s[2])},${q(s[3])}`, key = a < b ? `${a};${b}` : `${b};${a}`, was = seen.get(key);
    if (!was) seen.set(key, k); else { (was === k ? dup : both).push(s); twice.add(s); }
  }
  const segBox = (s) => [Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3])];
  if (both.length) add('warn', 'die-both', '同一個位置有刀線也有折線', `${both.length} 處刀線和折線疊在一起，刀模廠會不知道要切斷還是壓線。`, '只留下一種。', { boxes: cap(both).map(segBox) });
  if (dup.length) add('note', 'die-dup', '刀線重複', `${dup.length} 條線重疊了兩次以上，機器可能會在同一個地方切兩次。`, '刪掉重複的線，相鄰的面共用一條就好。', { boxes: cap(dup).map(segBox) });

  // 圖文與折線
  const texts = art.filter((o) => o.t === 'text'), small = art.filter((o) => (o.t === 'fill' && !o.rect || o.t === 'text') && o.t !== 'text' && Math.max(o.box[2] - o.box[0], o.box[3] - o.box[1]) < 14 * MM && Math.min(o.box[2] - o.box[0], o.box[3] - o.box[1]) > 0.7 * MM);
  const shapes = small.length <= 400 ? small : []; // 滿版的小圖案（底紋）本來就會跨過折線
  if (fold.length) {
    const foil = info.items.filter((o) => o.t === 'fill' && o.geo && !o.thin && !die.items.has(o) && o.ink?.spots && Object.keys(o.ink.spots).some((n) => /foil|gold|silver|燙|箔|uv|varnish|局部光/i.test(n)) && cross(o.box, die.box)), hit = [];
    for (const o of foil) for (const s of fold) { if (!clipLen(s, o.box)) continue; let n = 0; walk(s, 0.5 * MM, (x, y) => { if (inPoly(o.geo, x, y)) n++; }); if (n > 2) { hit.push(o); break; } }
    const t = texts.filter((o) => crossing(o.box, fold, 0.3 * MM)), g = shapes.filter((o) => !hit.includes(o) && crossing(o.box, fold, 0.3 * MM)), few = g.length <= 40 ? g : [];
    if (t.length) add('warn', 'die-text', '文字壓在折線上', `${t.length} 處文字被折線穿過，折起來會分成兩面，筆畫也容易裂墨。`, '移到同一個面裡，離折線 2 mm 以上。', { boxes: cap(t).map((o) => o.box) });
    if (few.length) add('note', 'die-shape', '小圖形跨過折線', `${few.length} 個小圖形或轉外框的字跨在折線上，請確認是不是刻意的。`, '標誌與小字建議放在同一個面。', { boxes: cap(few).map((o) => o.box) });
    if (!t.length && !few.length && (texts.length || shapes.length)) add('ok', 'die-text', '折線', '文字與小圖形都沒有跨過折線。');
    if (hit.length) add('note', 'die-foil', '燙金或局部光壓在折線上', `${hit.length} 處加工跨過折線，折的時候箔面或光油容易裂開。`, '避開折線 2 mm 以上，或先和印刷廠確認能不能做。', { boxes: cap(hit).map((o) => o.box) });
  } else if (!die.open) add('tip', 'die-fold', '沒有找到折線', '只找到刀線。如果檔案裡有折線，可以在上方的「刀模線」指定。');

  // 圖文離刀線太近（只看在成品裡面的）
  if (!die.open && (texts.length || shapes.length)) {
    const near = distance(region, cut), gap = (b) => { let d = 1e6; for (let i = 0; i <= 10; i++) for (let j = 0; j <= 4; j++) d = Math.min(d, near(b[0] + ((b[2] - b[0]) * i) / 10, b[1] + ((b[3] - b[1]) * j) / 4)); return d; };
    const t = texts.filter((o) => gap(o.box) < 2.8 * MM);
    if (t.length) add('note', 'safe', '文字太靠近刀線', `${t.length} 處文字離刀線不到 3 mm。刀模的誤差比平切大，可能會切到。`, '往內移到離刀線 3 mm 以上。', { boxes: cap(t).map((o) => o.box) });
    else if (texts.length) add('ok', 'safe', '安全距離', '文字都離刀線 3 mm 以上。');
  }

  // 沿著外形看出血
  if (r && !die.open) {
    const c = r.view, w = c.width, h = c.height, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const dark = (x, y) => { const p = r.toPx([x, y, x, y]), i = (Math.round(p[1]) * w + Math.round(p[0])) * 4; return p[0] >= 0 && p[1] >= 0 && p[0] < w && p[1] < h && (d[i] < 247 || d[i + 1] < 247 || d[i + 2] < 247); };
    let len = 0, miss = 0; const boxes = [];
    for (const s of cut) {
      if (twice.has(s)) continue;
      let run = null;
      const end = () => { if (run && run.len > 4) { boxes.push(run.b); miss += run.len; } run = null; }; // 不到 4 mm 的零星缺口多半是糊邊或圓角
      walk(s, 0.8 * MM, (x, y, nx, ny) => {
        const a = region.at(x + nx * MM, y + ny * MM), b = region.at(x - nx * MM, y - ny * MM), k = a === 2 && b === 3 ? 1 : b === 2 && a === 3 ? -1 : 0, P = (t) => [x + nx * k * t * MM, y + ny * k * t * MM];
        if (!k || region.at(...P(2.7)) !== 2 || !dark(...P(-0.7)) || !dark(...P(-1.1))) { end(); return; }
        len += Math.min(0.8, s[4] / MM);
        if (dark(...P(1.1)) && dark(...P(2.4))) { end(); return; }
        const dl = Math.min(0.8, s[4] / MM);
        const q = P(3), z = [Math.min(x, q[0]), Math.min(y, q[1]), Math.max(x, q[0]), Math.max(y, q[1])];
        run = run ? { len: run.len + dl, b: [Math.min(run.b[0], z[0]), Math.min(run.b[1], z[1]), Math.max(run.b[2], z[2]), Math.max(run.b[3], z[3])] } : { len: dl, b: z };
      });
      end();
    }
    if (miss > 6 && miss > len * 0.02) add('warn', 'bleed', '出血不足', `有顏色的刀線邊緣約 ${Math.round(miss)} mm 沒有往外延伸，軋型稍有偏移就會露出白邊。`, '底色與圖片往刀線外延伸 3 mm；要上膠的糊邊可以留白。', { boxes: cap(boxes) });
    else if (len > 3) add('ok', 'bleed', '出血', '有顏色的邊都做到刀線外 3 mm。');
    else add('ok', 'bleed', '出血', '刀線邊緣都是白的，不需要出血。');
  }

  if (die.guides.length) add('note', 'die-guide', '輔助線還留在檔案裡', `${die.guides.map((g) => g.layer || (g.ours ? { bleed: '出血線', safe: '安全範圍線' }[g.ours] : g.label)).join('、')} 是完稿時對位用的，留著會被印出來。`, '送印前刪除，或把圖層設成不列印。', { boxes: [] });

  // 刀線本身的設定
  const plain = used.filter((g) => !g.spot), knock = used.filter((g) => g.spot && !g.op);
  if (plain.length) add('note', 'die-ink', '刀模線用的是印刷色', `${[...new Set(plain.map((g) => g.label))].join('、')} 的線會跟圖稿一起印出來。`, '改成獨立的特別色（例如取名 Diecut、Crease）並設定疊印，或放在單獨的圖層，送印時告訴印刷廠不要印。', { boxes: [] });
  else add('ok', 'die-ink', '刀模線顏色', '用特別色標示，不會跟四色混在一起。');
  if (knock.length) add('note', 'die-op', '刀模線沒有設疊印', `${knock.map((g) => g.label).join('、')} 會把底下的圖稿挖空，拿掉刀線後留下一條白線。`, '選取刀模線，在「屬性」面板勾選「疊印筆畫」。');
  return out;
}

// 沒有接到別條線的端點
function looseEnds(segs) {
  const l = segs.filter((s) => s[4] > 0.1 * MM).slice(0, 4000), out = [], e = 0.35 * MM;
  const near = (x, y, s) => { const t = Math.max(0, Math.min(1, ((x - s[0]) * (s[2] - s[0]) + (y - s[1]) * (s[3] - s[1])) / (s[4] * s[4]))); return Math.hypot(x - s[0] - t * (s[2] - s[0]), y - s[1] - t * (s[3] - s[1])) < e; };
  for (const s of l) for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) if (!l.some((q) => q !== s && near(x, y, q))) out.push([x, y]);
  return out;
}
