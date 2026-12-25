// 泡殼卡的泡殼與內容物：紙卡上一排一樣大的長圓孔放膠囊、圓孔放錠劑，兩層紙之間是鋁箔。
// 尺寸都由孔的大小推算；座標是展開圖的 mm，跟著所在那一片紙一起折（位置由 foldup.js 給）
import * as THREE from 'three';
import { bboxOf } from './net.js';
import { liningOf, roomOf } from './foldup.js';

export const FILLS = { capsule: '膠囊', tablet: '錠劑', empty: '空的泡殼', none: '不放泡殼' };
export const FILL_COLOR = '#d8d2b4';
const areaOf = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [p, q] = r[(i + 1) % r.length]; return s + x * q - p * y; }, 0) / 2);

// 哪幾片有泡殼孔：[{ cell, box（那一片的範圍）, list: [{ x, y, r, half（中間直的那一段的一半）, up（長邊是直的）}] }]。至少四個一樣大的孔才算
const found = new WeakMap();
export function pocketsOf(d) {
  if (found.has(d.rings)) return found.get(d.rings);
  const out = liningOf(d).map(([i, c]) => {
    const list = c.holes.map((r) => r.map((v) => [c.x[v], c.y[v]])).map((r) => {
      const [x0, y0, x1, y1] = bboxOf(r), w = x1 - x0, h = y1 - y0, s = Math.min(w, h), l = Math.max(w, h);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: s / 2, half: (l - s) / 2, up: h >= w, ok: s >= 4 && l <= 45 && Math.abs(areaOf(r) / ((Math.PI * s * s) / 4 + (l - s) * s) - 1) < 0.05 };
    }).filter((q) => q.ok);
    return { cell: i, box: c.b, list };
  }).filter((q) => q.list.length);
  const all = out.flatMap((q) => q.list), a = all[0], same = all.length >= 4 && all.every((q) => Math.abs(q.r - a.r) < 0.6 && Math.abs(q.half - a.half) < 0.6);
  found.set(d.rings, same ? out : []);
  return found.get(d.rings);
}
export const autoFill = (d) => { const q = pocketsOf(d)[0]?.list[0]; return !q ? 'none' : q.half > q.r * 0.25 ? 'capsule' : 'tablet'; };
export const fillOf = (d) => (d.fill && FILLS[d.fill] ? d.fill : autoFill(d));

// 把一個小模型照每個孔的位置複製成一張網格
function many(geo, spots) {
  const P = geo.attributes.position, N = geo.attributes.normal, I = geo.index, pos = [], nor = [], idx = [];
  for (const s of spots) {
    const c = pos.length / 3;
    for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k), u = N.getX(k), v = N.getY(k); pos.push(s.x + (s.up ? x : y), s.y + (s.up ? y : -x), P.getZ(k)); nor.push(s.up ? u : v, s.up ? v : -u, N.getZ(k)); }
    for (let k = 0; k < I.count; k++) idx.push(I.getX(k) + c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
// 泡殼：長圓形的底往上收，肩部是圓的。邊緣到中心一圈一圈接起來
function dome(r, half, H) {
  const pos = [], idx = [], n = 32, ring = [[0, 0]], R = Math.min(r * 0.42, H * 0.6), lean = r * 0.05;
  for (let k = 0; k <= 6; k++) { const a = (k / 6) * (Math.PI / 2); ring.push([lean + R * (1 - Math.cos(a)), H - R + R * Math.sin(a)]); }
  ring.push([r * 0.72, H + r * 0.02], [r * 0.999, H + r * 0.03]);
  for (const [inset, z] of ring) for (let k = 0; k < n; k++) { const a = ((k + 0.5) / n) * Math.PI * 2, q = r - inset; pos.push(q * Math.cos(a), q * Math.sin(a) + (Math.sin(a) > 0 ? half : -half), z); }
  for (let j = 0; j + 1 < ring.length; j++) for (let k = 0; k < n; k++) { const a = j * n + k, b = j * n + ((k + 1) % n); idx.push(a, b, b + n, a, b + n, a + n); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// 膠囊：兩截套在一起，蓋子那一截粗一點點
function capsule(r, half) {
  const p = [], thin = r * 0.965, cut = half * 0.12;
  for (let k = 0; k <= 9; k++) { const a = (k / 9) * (Math.PI / 2); p.push([thin * Math.sin(a), -half - thin * Math.cos(a)]); }
  p.push([thin, cut - 0.01], [r * 0.99, cut], [r, cut + r * 0.04]);
  for (let k = 0; k <= 9; k++) { const a = (k / 9) * (Math.PI / 2); p.push([r * Math.cos(a), half + r * Math.sin(a)]); }
  return new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(Math.max(0, x), y)), 24);
}
// 錠劑：中間微凸的圓片
function tablet(r, h) {
  const p = [[0, -h / 2]], e = h * 0.18;
  for (let k = 1; k <= 6; k++) { const v = k / 6; p.push([(r - e) * v, -h / 2 + h * 0.2 * v * v]); }
  p.push([r, -h * 0.2], [r, h * 0.2]);
  for (let k = 6; k >= 0; k--) { const v = k / 6; p.push([(r - e) * v, h / 2 - h * 0.2 * v * v]); }
  const g = new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 28); g.rotateX(Math.PI / 2);
  return g;
}

const mat = (k, f) => { const m = (mat.all ||= {}); if (!m[k]) { m[k] = f(); m[k].userData.shared = true; } return m[k]; };
// M：每一片的位置；grow：0 → 1，紙對裱好之後泡殼才出現
export function blisters(d, t, M, grow, plastic) {
  const g = new THREE.Group(), kind = fillOf(d), room = roomOf(d) - 1.6 * t - 1; if (kind === 'none' || grow <= 0) return g;
  const X = (x) => x - d.w / 2, Y = (y) => d.h / 2 - y;
  for (const { cell, box, list } of pocketsOf(d)) {
    const { r, half } = list[0], spots = list.map((q) => ({ ...q, x: X(q.x), y: Y(q.y) })), H = Math.min(kind === 'tablet' ? r * 1.15 : r * 1.72, room), o = new THREE.Group();
    const foil = mat('foil', () => new THREE.MeshStandardMaterial({ color: 0xc9cbce, metalness: 1, roughness: 0.34 }));
    // 鋁箔：正面在孔底，背面在外層紙的窗口裡。兩張都藏在紙的厚度裡面，只有開孔的地方看得到
    for (const [z, turn] of [[-t / 2 + 0.07, 0], [-t, Math.PI]]) { const w = box[2] - box[0] - 5, h = box[3] - box[1] - 5, q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), foil); q.position.set(X((box[0] + box[2]) / 2), Y((box[1] + box[3]) / 2), z); q.rotation.y = turn; o.add(q); }
    if (kind !== 'empty') {
      const m = mat('fill', () => new THREE.MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 })), body = Math.min(r * 0.77, (H - 0.8) / 2);
      m.color.set(d.tint || FILL_COLOR);
      const h = kind === 'tablet' ? Math.max(1.5, H * 0.62) : body * 2, unit = kind === 'tablet' ? tablet(r * 0.8, h) : capsule(body, Math.max(0, half + (r - body) * 0.1));
      const q = new THREE.Mesh(many(unit, spots), m); unit.dispose(); q.position.z = h / 2 + 0.12 - t / 2; o.add(q);
    }
    const u = dome(r - 0.12, half, H), geo = many(u, spots); u.dispose();
    ['clearTint', 'clearRefl'].forEach((k, i) => { const q = new THREE.Mesh(geo, plastic(k)); q.renderOrder = 5 + i; o.add(q); });
    o.children.slice(2).forEach((q) => { q.scale.z = grow; });
    o.applyMatrix4(M[cell]); g.add(o);
  }
  return g;
}
