// 一份檔案裡有好幾個分開的盒子：列出每一個、猜使用者要做哪一個，再把那一個單獨取出來。
// shape 是 custom.js 的 shapeOf 格式（座標從外形的左上角算起，box 是它在頁面上的位置）
import { dimsOf } from './custom.js';
import { canFold, guessOf } from './foldup.js';
import { inRing, bboxOf, areaOf, innerPoint } from './net.js';

const len = (s) => Math.hypot(s[2] - s[0], s[3] - s[1]);
const WHOLE = new Set(['upright', 'gable', 'mailer', 'poly', 'arch']); // 自己一片就是完整盒子的；托盤、書型盒常常要和別片配成一組

// 線段屬於哪一片：中點在裡面的，沒有的話找最近的框
function owner(s, l) {
  const x = (s[0] + s[2]) / 2, y = (s[1] + s[3]) / 2, off = (b) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])), near = l.filter((p) => off(p.b) < 1);
  return near.find((p) => p.rings.some((r) => inRing(r, x, y))) || near[0] || l.reduce((a, p) => (off(p.b) < off(a.b) ? p : a));
}
// 分開的每一片，大的在前；一樣的併成一種 { at, b, n, w, h }。at 是頁面上的中心點，改了線條之後靠它認回同一片
export function piecesIn(shape) {
  if (!shape.ok || shape.rings.length < 2) return [];
  if (shape.pieces) return shape.pieces.kinds;
  const in0 = shape.rings.map((r) => { const p = innerPoint(r); return shape.holes.find((h) => shape.rings[h.of] !== r && inRing(h.ring, ...p))?.of ?? -1; }); // 在別片的洞裡面的，跟著外面那一片
  const top = (i) => { for (let n = 0; in0[i] >= 0 && n < 9; n++) i = in0[i]; return i; }, by = new Map();
  shape.rings.forEach((r, i) => { const k = top(i); by.set(k, [...(by.get(k) || []), i]); });
  const all = [...by.values()].map((ids) => { const rings = ids.map((i) => shape.rings[i]), b = bboxOf(rings.flat()); return { ids, rings, b, w: b[2] - b[0], h: b[3] - b[1], area: rings.reduce((n, r) => n + areaOf(r), 0), fold: 0, n: 1, at: [(b[0] + b[2]) / 2 + shape.box[0], (b[1] + b[3]) / 2 + shape.box[1]] }; });
  for (const s of shape.folds) owner(s, all).fold += len(s);
  const max = Math.max(...all.map((p) => p.area)), l = all.filter((p) => p.area > max * 0.03).sort((a, b) => (Math.abs(a.area / b.area - 1) < 0.005 ? a.b[1] - b.b[1] || a.b[0] - b.b[0] : b.area - a.area)), out = [];
  const alike = (a, b) => Math.abs(a.area / b.area - 1) < 0.005 && Math.abs(a.fold - b.fold) < 2 + 0.01 * a.fold && [[b.w, b.h], [b.h, b.w]].some(([w, h]) => Math.abs(a.w - w) < 0.6 && Math.abs(a.h - h) < 0.6);
  for (const p of l) { const q = out.find((o) => alike(o, p)); if (q) { q.n++; q.more.push(p); } else { p.more = []; out.push(p); } }
  shape.pieces = { all, kinds: l.length > 1 ? out : [] }; return shape.pieces.kinds;
}
// 只留下其中一片，格式和原本的外形一樣
export function pieceOf(shape, p) {
  const { all } = shape.pieces, [x, y] = p.b, mine = (l) => l.filter((s) => owner(s, all) === p), mv = (l) => l.map(([a, b]) => [a - x, b - y]), ms = (l) => l.map((s) => [s[0] - x, s[1] - y, s[2] - x, s[3] - y]);
  const [x0, y0] = shape.box, at = ([a, b]) => a > p.b[0] - 2 && b > p.b[1] - 2 && a < p.b[2] + 2 && b < p.b[3] + 2;
  return { ...shape, pieces: undefined, w: p.w, h: p.h, box: [x0 + x, y0 + y, x0 + p.b[2], y0 + p.b[3]], rings: p.rings.map(mv), holes: shape.holes.filter((h) => p.ids.includes(h.of)).map((h) => ({ of: p.ids.indexOf(h.of), ring: mv(h.ring) })), folds: ms(mine(shape.folds)), slits: ms(mine(shape.slits)), panels: ms(mine(shape.panels)), gaps: mv(shape.gaps.filter(at)), loose: mv(shape.loose.filter(at)) };
}
// 沒有選過時的預設：全都是各自完整的同一類盒子（同款拼版、好幾個尺寸），只做最大的那一個；
// 上蓋配下盒、外殼配內盒這種湊成一組的，全部留著
export function guessPart(shape) {
  const l = piecesIn(shape); if (!l.length) return null;
  if (l.length === 1) return l[0];
  if (l.length > 12) return null;
  const is = l.filter((p) => p.area > l[0].area * 0.1).map((p) => { const d = dimsOf(pieceOf(shape, p)); return canFold(d) ? guessOf(d).is : ''; });
  return is.length > 1 && WHOLE.has(is[0]) && is.every((k) => k === is[0]) ? l[0] : null;
}
// 頁面上的這一點在哪一片
export function partAt(shape, at) {
  for (const p of piecesIn(shape)) for (const q of [p, ...p.more]) { const x = at[0] - shape.box[0], y = at[1] - shape.box[1]; if (x > q.b[0] && x < q.b[2] && y > q.b[1] && y < q.b[3]) return q; }
  return null;
}
