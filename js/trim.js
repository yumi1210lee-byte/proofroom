// 裁切類的後加工：圓角、打洞，以及圓形／橢圓形的外形。單位 mm
// 尺寸參考台灣印刷廠的規格：洞徑 3–8、10 mm，洞邊到紙邊至少等於洞徑；圓角四角同尺寸，小圓 5R、大圓 7.5R

export const PUNCH_DIAS = [3, 4, 5, 6, 7, 8, 10];
export const PUNCH_POS = { tc: '上方中央', tl: '左上角', tr: '右上角', lc: '左側中央', c: '正中央', two: '上方兩孔', side: '左側兩孔', four: '四角各一孔' };
export const OVAL_POS = ['tc', 'lc', 'c', 'two', 'side']; // 圓形、橢圓形沒有角
export const ROUND_R = [[4, '4R'], [5, '5R（小圓）'], [6, '6R'], [7.5, '7.5R（大圓）'], [9, '9R']];
export const ROUND_MIN = 40; // 短邊小於這個尺寸，多半要另外開刀模

const arcTo = (out, cx, cy, r, a0, n = 14) => { for (let i = 0; i <= n; i++) { const a = a0 + ((Math.PI / 2) * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };

// 一片的外形點（展開圖座標，y 朝下，順時針）：圓形、橢圓形或有圓角才有，否則回傳 null（矩形）
export function pieceOutline(p) {
  const { x, y, w, h } = p, out = [];
  if (p.oval) {
    const n = 180;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push([x + (w / 2) * (1 + Math.cos(a)), y + (h / 2) * (1 + Math.sin(a))]); }
    return out;
  }
  if (!p.corners?.some((r) => r > 0)) return null;
  const [tl, tr, br, bl] = p.corners;
  const add = (cx, cy, r, sx, sy, a) => (r > 0 ? arcTo(out, cx - sx * r, cy - sy * r, r, a) : out.push([cx, cy]));
  add(x, y, tl, -1, -1, Math.PI);
  add(x + w, y, tr, 1, -1, -Math.PI / 2);
  add(x + w, y + h, br, 1, 1, 0);
  add(x, y + h, bl, -1, 1, Math.PI / 2);
  return out;
}

// 圓角半徑不超過短邊的一半
export const fitRadius = (w, h, r) => Math.max(0, Math.min(r, Math.min(w, h) / 2 - 0.05));
const along = (w, h, pos) => (pos === 'side' ? h : w);
// 兩孔的間距（圓心到圓心）的範圍與預設值
export function gapRange(w, h, q) {
  const L = along(w, h, q.pos), lo = q.dia * 2, hi = Math.max(lo, L - q.dia - 2 * Math.min(q.edge, L / 4));
  return { lo: Math.ceil(lo), hi: Math.floor(hi), def: Math.round(Math.min(hi, Math.max(lo, Math.min(80, L / 2)))) };
}

// 洞的位置（以片的左上角為原點）。放不下的（碰到圓角或圓形的邊）往中間移，moved 表示移過
export function holeSpots(w, h, { oval, r = 0 }, q) {
  const e = q.edge + q.dia / 2, R = q.dia / 2;
  const { lo, hi, def } = gapRange(w, h, q), g = Math.min(hi, Math.max(lo, q.gap ?? def)) / 2;
  const pos = oval && !OVAL_POS.includes(q.pos) ? 'tc' : q.pos;
  const at = { tc: [[w / 2, e]], tl: [[e, e]], tr: [[w - e, e]], lc: [[e, h / 2]], c: [[w / 2, h / 2]], two: [[w / 2 - g, e], [w / 2 + g, e]], side: [[e, h / 2 - g], [e, h / 2 + g]], four: [[e, e], [w - e, e], [w - e, h - e], [e, h - e]] }[pos];
  // 圓形的兩孔沿著邊緣排：先取左右位置，再依該處的邊往內 e
  const fits = (x, y) => {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, px = x + (R + Math.min(1, q.edge)) * Math.cos(a), py = y + (R + Math.min(1, q.edge)) * Math.sin(a);
      if (oval) { if (((px - w / 2) / (w / 2)) ** 2 + ((py - h / 2) / (h / 2)) ** 2 > 1) return false; continue; }
      if (px < 0 || py < 0 || px > w || py > h) return false;
      const dx = Math.max(r - px, px - (w - r), 0), dy = Math.max(r - py, py - (h - r), 0);
      if (dx > 0 && dy > 0 && Math.hypot(dx, dy) > r) return false;
    }
    return true;
  };
  return at.map(([x, y]) => {
    let moved = false;
    for (let i = 0; i < 80 && !fits(x, y); i++) { x += (w / 2 - x) * 0.03; y += (h / 2 - y) * 0.03; moved = true; }
    return fits(x, y) ? { x, y, r: R, moved } : null;
  }).filter(Boolean);
}

// 把圖層裡的圓角與打洞套到展開圖上。spec（品項的 trim）：每一片哪些角可以倒圓、洞要不要左右相反（對折卡的封底）
export function applyTrim(layout, spec, layers) {
  if (!spec) return layout;
  const on = layers.filter((L) => L.visible), round = on.findLast((L) => L.type === 'round'), punch = on.filter((L) => L.type === 'punch');
  if (!round && !punch.length) return layout;
  const pieces = layout.pieces.map((p) => {
    const s = spec.find((q) => q.id === p.id);
    if (!s) return p;
    const r = round && !p.oval ? fitRadius(p.w, p.h, round.params.r) : 0, holes = [];
    for (const L of punch) for (const q of holeSpots(p.w, p.h, { oval: p.oval, r }, L.params)) {
      if (holes.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < o.r + q.r + 0.5)) continue; // 重疊的只留一個
      holes.push(q);
    }
    return { ...p, ...(r ? { corners: s.corners.map((v) => v * r) } : {}), ...(holes.length ? { holes: holes.map((q) => ({ x: p.x + (s.mirror ? p.w - q.x : q.x), y: p.y + q.y, r: q.r })) } : {}) };
  });
  return { ...layout, pieces };
}
