// 公版盒型「攤平到盒起」：把展開圖交給折盒引擎（foldup.js），影片裡從一張平的紙折成盒子。
// 平常的公版盒用 boxes.js 的模型（上蓋可以開合、折角更細），這裡只在動畫時用
import * as THREE from 'three';
import { dieLines } from './dieline.js';
import { shapeOf, creases } from './custom.js';
import { canFold, foldSheet } from './foldup.js';
import { boarded } from './boxes.js';

// 每種公版：折盒引擎的盒型、主面是哪一片、怎麼擺。天地盒是上蓋與下盒兩張，各自折好再套上
const HOW = {
  rte: { kind: 'upright', base: 'front' }, snap: { kind: 'upright', base: 'front' }, auto: { kind: 'upright', base: 'front' }, hang: { kind: 'upright', base: 'front' }, rsc: { kind: 'upright', base: 'front' },
  gable: { kind: 'gable', base: 'front' }, mailer: { kind: 'mailer', base: 'bottom', pose: 'down', turn: 180 }, tray: { two: true },
};

// 展開圖 → 折盒引擎的刀模格式；座標沿用整張展開圖，圖稿才會對得上
function dieOf(layout, pieces, how) {
  const { cut, fold } = dieLines(layout, pieces), s = shapeOf(cut, fold, undefined, true);
  if (!s.ok) return null;
  const [ox, oy] = s.box, ring = (r) => r.flatMap(([x, y]) => [x + ox, y + oy]), line = (l) => l.map(([a, b, c, e]) => [a + ox, b + oy, c + ox, e + oy]);
  const p = pieces.find((q) => q.id === how.base);
  return { w: layout.W, h: layout.H, rings: s.rings.map(ring), holes: s.holes.map((q) => [q.of, ...ring(q.ring)]), folds: line(s.folds), slits: line(s.slits), panels: [], kind: how.kind, ...(p ? { base: [p.x + p.w / 2, p.y + p.h / 2] } : {}) };
}
const ease = (x, a, b) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const made = new WeakMap(); // 同一張展開圖只算一次折法
function diesOf(id, layout) {
  if (!made.has(layout)) {
    const how = HOW[id], group = (g) => layout.pieces.filter((p) => p.group === g);
    let l = null;
    try {
      l = how.two ? ['base', 'lid'].map((g) => { const ps = group(g), main = ps.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a)); return dieOf(layout, ps, { kind: 'tray', base: main.id }); }) : [dieOf(layout, layout.pieces, how)];
      if (!l.every((d) => d && canFold(d))) l = null;
    } catch (e) { console.warn(e); }
    made.set(layout, l);
  }
  return made.get(layout);
}
export const boxUpReady = (id, layout) => !!HOW[id] && !!diesOf(id, layout);

// k：和品項的 build 相同；p：0 攤平、1 盒子折好。底部在 z = 0、置中
export function buildBoxUp(id, k, p) {
  const how = HOW[id], dies = diesOf(id, k.layout), g = new THREE.Group(), { t, mats } = boarded(k);
  const one = (d, q, pose, turn = 0) => { const { group, still } = foldSheet(d, t, mats, q, { pose, turn }); if (still.length) group.add(creases(d, still, t)); g.add(group); return group; };
  if (how.two) {
    // 先各自折好（展開圖上原本的位置），再把上蓋提起來、移到下盒上方套下去
    const q = Math.min(1, p / 0.68), up = ease(p, 0.68, 0.8), go = ease(p, 0.72, 0.9), down = ease(p, 0.88, 1);
    const base = one(dies[0], q, 'down'), lid = one(dies[1], q, 'lie'), box = (o) => new THREE.Box3().setFromObject(o);
    const at = (d) => { let a = 1e9, b = -1e9; for (const r of d.rings) for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.max(b, r[i]); } return (a + b) / 2 - d.w / 2; };
    const h = q < 1 ? 0 : box(lid).max.z, H = k.d.h, z = H + 3 * (t + 0.05) + 0.05 - h; // 上蓋的頂面蓋在下盒的框邊上
    const top = H + 14, x = at(dies[0]);
    base.position.x = x * (1 - go);
    lid.position.set(at(dies[1]) * (1 - go), 0, top * up + (Math.max(z, 0) - top) * down);
    return g;
  }
  one(dies[0], p, how.pose || (k.d.pose === 'lie' ? 'lie' : 'stand'), how.turn);
  return g;
}
