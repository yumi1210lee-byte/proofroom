// 展開圖：2D 檢視（圖稿 + 後加工範圍 + 裁切/折線/出血）與 1:1 SVG 刀模輸出
import { BLEED } from './products.js';
import { pieceOutline } from './trim.js';

// 刀模線條沿用印刷業習慣的顏色：洋紅＝裁切、青＝折線、紅＝出血（畫面與下載的 SVG 相同）
const C = { cut: '#e6007e', fold: '#0093d0', bleed: '#e5484d', safe: '#2fa36b' };

function mirrorPieces(layout, side) {
  return layout.pieces.map((p) => ({
    ...p,
    x: side === 'out' ? p.x : layout.W - p.x - p.w,
    poly: p.poly && side !== 'out' ? p.poly.map(([x, y]) => [layout.W - x, y]).reverse() : p.poly,
    dim: p.dim && side !== 'out' ? { x: layout.W - p.dim.x - p.dim.w, w: p.dim.w } : p.dim,
    slots: p.slots && side !== 'out' ? p.slots.map((q) => q.map(([x, y]) => [layout.W - x, y])) : p.slots,
    slits: p.slits && side !== 'out' ? p.slits.map(([a, b, c, d]) => [layout.W - a, b, layout.W - c, d]) : p.slits, // 切開但沒有封閉的刀線
    corners: p.corners && side !== 'out' ? [1, 0, 3, 2].map((i) => p.corners[i]) : p.corners,
    holes: p.holes && side !== 'out' ? p.holes.map((q) => ({ ...q, x: layout.W - q.x })) : p.holes,
    label: side === 'out' ? p.name : p.inName || p.name,
  }));
}
// 相鄰（左右相接、上下重疊）的片合併成一個出血外框
function bleedRects(pieces) {
  const rects = pieces.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
  const touch = (a, b) => (Math.abs(a.x + a.w - b.x) < 0.01 || Math.abs(b.x + b.w - a.x) < 0.01) && a.y < b.y + b.h && b.y < a.y + a.h;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      if (!touch(rects[i], rects[j])) continue;
      const a = rects[i], b = rects[j];
      const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      rects[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
      rects.splice(j, 1);
      merged = true;
      break outer;
    }
  }
  return rects.map((r) => ({ x: r.x - BLEED, y: r.y - BLEED, w: r.w + BLEED * 2, h: r.h + BLEED * 2 }));
}

// 這段裁切邊是否落在某條折線上（直的或橫的折線都可以）
// 不在折線上的外框線段（裁切線）
function cutSegments(pieces, folds) {
  return pieces.flatMap((p) => pieceEdges(p)).flatMap((q) => offFold(folds, q));
}
// 扣掉和折線重疊的部分：折線常比整條邊短一點（兩端讓出紙厚或圓角），只有剩下的那幾小段才是裁切
function offFold(folds, [a, b, c, d]) {
  const e = 0.01, vert = Math.abs(a - c) < e, horz = Math.abs(b - d) < e;
  if (vert === horz) return [[a, b, c, d]];
  const at = vert ? a : b, from = vert ? b : a, to = vert ? d : c, lo = Math.min(from, to), hi = Math.max(from, to);
  let left = [[lo, hi]];
  for (const f of folds) {
    const [p1, p2, q1, q2] = vert ? [f.x1, f.x2, f.y1, f.y2] : [f.y1, f.y2, f.x1, f.x2];
    if (Math.abs(p1 - at) > e || Math.abs(p2 - at) > e) continue;
    const s = Math.min(q1, q2) - e, t = Math.max(q1, q2) + e;
    left = left.flatMap(([u, v]) => (t <= u || s >= v ? [[u, v]] : [[u, s + e], [t - e, v]].filter(([m, n]) => n - m > e)));
  }
  const whole = left.length === 1 && left[0][0] === lo && left[0][1] === hi;
  return whole ? [[a, b, c, d]] : left.map(([u, v]) => (vert ? [a, u, c, v] : [u, b, v, d]));
}
// 一片的裁切線段：有 poly（不規則外形，例如紙盒的插舌、防塵翼）就用多邊形，否則是矩形；slots 是片中的開孔
// 圓形與圓角另外畫成真正的曲線（arcsOf），這裡只有直線的部分
function pieceEdges(p) {
  if (p.oval) return [];
  if (p.corners) {
    const [tl, tr, br, bl] = p.corners, { x, y, w, h } = p;
    return [[x + tl, y, x + w - tr, y], [x + w, y + tr, x + w, y + h - br], [x + w - br, y + h, x + bl, y + h], [x, y + h - bl, x, y + tl]];
  }
  const pts = p.poly || [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  return [...[pts, ...(p.slots || [])].flatMap((ring) => ring.map((q, i) => { const r = ring[(i + 1) % ring.length]; return [q[0], q[1], r[0], r[1]]; })), ...(p.slits || [])];
}

// 折盒動畫用：這幾片的刀線與折線（外側，mm）
export const dieLines = (layout, pieces) => {
  const at = (f) => pieces.some((p) => { const x = (f.x1 + f.x2) / 2, y = (f.y1 + f.y2) / 2; return x > p.x - 0.5 && x < p.x + p.w + 0.5 && y > p.y - 0.5 && y < p.y + p.h + 0.5; }), folds = trimFolds(layout).filter(at);
  return { cut: cutSegments(pieces, folds), fold: folds.map((f) => [f.x1, f.y1, f.x2, f.y2]) };
};

// 圓角的四段圓弧：{ cx, cy, r, a: 起始角 }，各掃 90°
function arcsOf(p) {
  if (!p.corners) return [];
  const [tl, tr, br, bl] = p.corners, { x, y, w, h } = p, q = Math.PI / 2;
  return [[x + tl, y + tl, tl, 2 * q], [x + w - tr, y + tr, tr, -q], [x + w - br, y + h - br, br, 0], [x + bl, y + h - bl, bl, q]].filter((v) => v[2] > 0).map(([cx, cy, r, a]) => ({ cx, cy, r, a }));
}
const ovalOf = (p, grow = 0) => ({ cx: p.x + p.w / 2, cy: p.y + p.h / 2, rx: p.w / 2 + grow, ry: p.h / 2 + grow });
const CROSS = 1.5; // 洞的圓心標記：十字的半長（mm）

function mirrorFolds(layout, side) {
  return trimFolds(layout).map((f) => side === 'out' ? f : { x1: layout.W - f.x1, y1: f.y1, x2: layout.W - f.x2, y2: f.y2 });
}
// 折線只存在於兩側都有紙的地方。盒子的防塵翼、插舌兩端會內縮 0.5–1.5 mm，那一小段是盒身的紙邊，要切斷而不是壓線
const trimmed = new WeakMap();
function trimFolds(layout) {
  if (layout.exact) return layout.folds; // 自訂刀模讀檔時已經切齊
  if (trimmed.has(layout)) return trimmed.get(layout);
  const ring = (p) => p.poly || [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  const inRing = (r, x, y) => { let n = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < r[j][0] + ((y - r[j][1]) / (r[i][1] - r[j][1])) * (r[i][0] - r[j][0])) n = !n; return n; };
  const paper = (x, y) => layout.pieces.some((p) => !p.oval && inRing(ring(p), x, y) && !(p.slots || []).some((q) => inRing(q, x, y)));
  const pts = layout.pieces.flatMap((p) => [...ring(p), ...(p.slots || []).flat()]);
  const out = layout.folds.flatMap((f) => {
    const vert = Math.abs(f.x1 - f.x2) < 0.01, horz = Math.abs(f.y1 - f.y2) < 0.01;
    if (vert === horz) return [f];
    const at = vert ? f.x1 : f.y1, lo = vert ? Math.min(f.y1, f.y2) : Math.min(f.x1, f.x2), hi = vert ? Math.max(f.y1, f.y2) : Math.max(f.x1, f.x2), k = vert ? 0 : 1;
    // 只看靠在這條線上的轉角
    const cut = [lo, ...pts.filter((q) => Math.abs(q[k] - at) < 0.01 && q[1 - k] > lo + 0.01 && q[1 - k] < hi - 0.01).map((q) => q[1 - k]).sort((a, b) => a - b), hi], keep = [];
    for (let i = 1; i < cut.length; i++) {
      const m = (cut[i] + cut[i - 1]) / 2, e = 0.05;
      if (cut[i] - cut[i - 1] < 0.01 || !(vert ? paper(at - e, m) && paper(at + e, m) : paper(m, at - e) && paper(m, at + e))) continue;
      if (keep.length && Math.abs(keep.at(-1)[1] - cut[i - 1]) < 0.011) keep.at(-1)[1] = cut[i]; else keep.push([cut[i - 1], cut[i]]);
    }
    if (!keep.length || (keep.length === 1 && keep[0][0] === lo && keep[0][1] === hi)) return [f];
    return keep.map(([a, b]) => (vert ? { ...f, x1: at, x2: at, y1: a, y2: b } : { ...f, y1: at, y2: at, x1: a, x2: b }));
  });
  trimmed.set(layout, out);
  return out;
}

export function drawDieline(canvas, o) {
  const { layout, side, preview, overlays, showArt, showFinish, showSafe, ink, muted, bg } = o;
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (!cw || !ch) return;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, cw, ch);

  // 四周留給尺寸標註的空間；窄螢幕時縮小
  const margin = Math.round(Math.min(56, Math.max(30, cw * 0.06)));
  const sw = layout.W + BLEED * 2, sh = layout.H + BLEED * 2;
  // 分排：多排的展開圖（例如外盒下方的歌本）下面幾排的尺寸原本標在排與排之間的空隙，
  // 空隙太窄時會壓到上一排的圖，改標在該排下方（最後一排）或略過
  const rowTops = [...new Set(layout.pieces.map((p) => Math.min(...layout.pieces.filter((q) => q.y < p.y + p.h && p.y < q.y + q.h).map((q) => q.y))))].sort((a, b) => a - b);
  const DIM = 24; // 一條尺寸標註需要的高度（px）
  const fit = (extra) => Math.min((cw - margin * 2) / sw, (ch - margin * 2 - 24 - extra) / sh);
  const gapOf = (i, sc) => {
    const prevBottom = Math.max(...layout.pieces.filter((q) => q.y < rowTops[i]).map((q) => q.y + q.h));
    return (rowTops[i] - prevBottom - 2 * BLEED) * sc;
  };
  let s = fit(0);
  const lastTight = rowTops.length > 1 && gapOf(rowTops.length - 1, s) < DIM;
  if (lastTight) s = fit(DIM);
  // 每一排的尺寸標註放在哪裡：'above'、'below' 或不標
  const rowDim = rowTops.map((_, i) => (i === 0 || gapOf(i, s) >= DIM ? 'above' : i === rowTops.length - 1 ? 'below' : null));
  const ox = (cw - layout.W * s) / 2, oy = (ch - layout.H * s) / 2 + 8 - (lastTight ? DIM / 2 : 0);
  const X = (mm) => ox + mm * s, Y = (mm) => oy + mm * s;
  const pieces = mirrorPieces(layout, side);

  // 出血範圍（每片各自外擴 3mm）。不規則外形（紙盒）改成沿裁切線外擴的一條帶，矩形會互相重疊
  const irregular = pieces.some((p) => p.poly);
  const ovals = pieces.filter((p) => p.oval), ellipse = (p, grow) => { const o = ovalOf(p, grow); ctx.beginPath(); ctx.ellipse(X(o.cx), Y(o.cy), o.rx * s, o.ry * s, 0, 0, Math.PI * 2); };
  const bleeds = irregular ? [] : bleedRects(pieces.filter((p) => !p.oval));
  const cuts = cutSegments(pieces, mirrorFolds(layout, side));
  ctx.fillStyle = 'rgba(229,72,77,0.08)';
  for (const b of bleeds) ctx.fillRect(X(b.x), Y(b.y), b.w * s, b.h * s);
  for (const p of ovals) { ellipse(p, BLEED); ctx.fill(); }
  if (irregular) {
    ctx.save();
    ctx.strokeStyle = 'rgba(229,72,77,0.16)'; ctx.lineWidth = 2 * BLEED * s; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); for (const [a, b, c, d] of cuts) { ctx.moveTo(X(a), Y(b)); ctx.lineTo(X(c), Y(d)); } ctx.stroke();
    ctx.restore();
  }

  // 圖稿
  if (preview) {
    ctx.save();
    ctx.beginPath();
    for (const p of pieces) {
      const ring = p.poly || pieceOutline(p);
      if (!ring) { ctx.rect(X(p.x), Y(p.y), p.w * s, p.h * s); continue; }
      ring.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      ctx.closePath();
    }
    ctx.clip();
    ctx.imageSmoothingQuality = 'high';
    if (showArt) ctx.drawImage(preview, X(0), Y(0), layout.W * s, layout.H * s);
    else { ctx.fillStyle = '#fff'; ctx.fillRect(X(0), Y(0), layout.W * s, layout.H * s); }
    if (showFinish) for (const ov of overlays) ctx.drawImage(ov, X(0), Y(0), layout.W * s, layout.H * s);
    // 安全範圍：裁切線往內 3 mm 的一條帶，重要的字和圖不要放進來（折線不算裁切）
    if (showSafe) {
      ctx.strokeStyle = 'rgba(47,163,107,0.26)'; ctx.lineWidth = 6 * s; ctx.lineCap = 'butt';
      ctx.beginPath(); for (const [a, b, c, d] of cuts) { ctx.moveTo(X(a), Y(b)); ctx.lineTo(X(c), Y(d)); } ctx.stroke();
      for (const p of ovals) { ellipse(p, 0); ctx.stroke(); }
      for (const p of pieces) for (const q of arcsOf(p)) { ctx.beginPath(); ctx.arc(X(q.cx), Y(q.cy), q.r * s, q.a, q.a + Math.PI / 2); ctx.stroke(); }
    }
    // 挖孔的地方不印刷
    ctx.fillStyle = bg;
    for (const p of pieces) if (p.hole) { ctx.beginPath(); ctx.arc(X(p.x + p.w / 2), Y(p.y + p.h / 2), p.hole.r * s, 0, Math.PI * 2); ctx.fill(); }
    for (const p of pieces) for (const q of p.holes || []) { ctx.beginPath(); ctx.arc(X(q.x), Y(q.y), q.r * s, 0, Math.PI * 2); ctx.fill(); }
    for (const p of pieces) for (const q of p.slots || []) { ctx.beginPath(); q.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)))); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }

  ctx.lineWidth = 1;
  // 出血線
  ctx.setLineDash([2, 3]); ctx.strokeStyle = C.bleed;
  for (const b of bleeds) ctx.strokeRect(X(b.x) + 0.5, Y(b.y) + 0.5, b.w * s, b.h * s);
  for (const p of ovals) { ellipse(p, BLEED); ctx.stroke(); }
  // 裁切線（外框）
  ctx.setLineDash([]); ctx.strokeStyle = C.cut; ctx.lineWidth = 1.25;
  outline(ctx, pieces, layout, side, X, Y);
  // 折線
  ctx.setLineDash([6, 4]); ctx.strokeStyle = C.fold; ctx.lineWidth = 1.25;
  for (const f of mirrorFolds(layout, side)) { ctx.beginPath(); ctx.moveTo(X(f.x1), Y(f.y1)); ctx.lineTo(X(f.x2), Y(f.y2)); ctx.stroke(); }
  ctx.setLineDash([]);

  // 尺寸標註
  ctx.fillStyle = ink; ctx.strokeStyle = muted;
  ctx.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (const p of pieces) {
    // 每一排的尺寸標在該排出血線上方；空隙不夠時標在該排下方
    const rowTop = Math.min(...pieces.filter((q) => q.y < p.y + p.h && p.y < q.y + q.h).map((q) => q.y));
    const where = rowDim[rowTops.indexOf(rowTop)];
    if (!where) continue;
    const rowBottom = Math.max(...pieces.filter((q) => q.y < p.y + p.h && p.y < q.y + q.h).map((q) => q.y + q.h));
    const y = where === 'above' ? Y(rowTop - BLEED) - 10 : Y(rowBottom + BLEED) + 10;
    const { x: px, w: pw } = p.dim || p;
    // 同一排裡被更寬的部件包住的（舌片、縮進的插舌）不另外標，數字才不會疊在一起
    if (pieces.some((q) => q !== p && q.w > p.w + 0.01 && q.x <= p.x + 0.01 && q.x + q.w >= p.x + p.w - 0.01 && q.y < rowBottom && q.y + q.h > rowTop)) continue;
    const x1 = X(px), x2 = X(px + pw);
    dimLine(ctx, x1, y, x2, y);
    ctx.textBaseline = where === 'above' ? 'bottom' : 'top';
    if (pw * s > 26) ctx.fillText(fmt(pw), (x1 + x2) / 2, where === 'above' ? y - 3 : y + 3);
  }
  ctx.textBaseline = 'bottom';
  const bot = Y(Math.max(...pieces.map((p) => p.y + p.h)) + BLEED) + 14 + (lastTight ? DIM : 0);
  dimLine(ctx, X(0), bot, X(layout.W), bot);
  ctx.textBaseline = 'top';
  ctx.fillText(`${fmt(layout.W)} × ${fmt(layout.H)} mm（完成尺寸展開）`, X(layout.W / 2), bot + 4);
  // 高度
  const left = X(Math.min(...pieces.map((p) => p.x)) - BLEED) - 12;
  const tall = pieces.reduce((a, p) => (p.h > a.h ? p : a));
  dimLine(ctx, left, Y(tall.y), left, Y(tall.y + tall.h));
  ctx.save(); ctx.translate(left - 4, Y(tall.y + tall.h / 2)); ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'bottom'; ctx.fillText(fmt(tall.h), 0, 0); ctx.restore();

  // 片名
  ctx.textBaseline = 'middle';
  ctx.font = '600 12px "Noto Sans TC", system-ui, sans-serif';
  for (const p of pieces) {
    if (p.quiet || p.w * s < 60 || p.h * s < 15) continue; // 太小的部件不標，名稱才不會互相疊住
    const tx = X(p.x + p.w / 2), ty = p.h * s < 40 ? Y(p.y + p.h / 2) : Y(p.y + p.h) - (p.oval ? Math.max(16, p.h * s * 0.07) : 16);
    const tw = ctx.measureText(p.label).width + 14;
    if (tw > p.w * s + 24) continue;
    ctx.fillStyle = 'rgba(20,22,26,0.72)';
    const lh = Math.min(20, p.h * s - 1);
    roundRect(ctx, tx - tw / 2, ty - lh / 2, tw, lh, lh / 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(p.label, tx, ty);
  }
}

function outline(ctx, pieces, layout, side, X, Y) {
  // 相鄰且有折線的片合併外框：直接畫每片外框，折線處之後會被虛線覆蓋
  const folds = mirrorFolds(layout, side);
  for (const p of pieces) {
    for (const [a, b, c, d] of cutSegments([p], folds)) {
      ctx.beginPath(); ctx.moveTo(X(a), Y(b)); ctx.lineTo(X(c), Y(d)); ctx.stroke();
    }
    const sc = X(1) - X(0), stroke = () => ctx.stroke();
    if (p.oval) { const o = ovalOf(p); ctx.beginPath(); ctx.ellipse(X(o.cx), Y(o.cy), o.rx * sc, o.ry * sc, 0, 0, Math.PI * 2); stroke(); }
    for (const q of arcsOf(p)) { ctx.beginPath(); ctx.arc(X(q.cx), Y(q.cy), q.r * sc, q.a, q.a + Math.PI / 2); stroke(); }
    // 打洞：圓加上圓心的十字
    for (const q of p.holes || []) {
      ctx.beginPath(); ctx.arc(X(q.x), Y(q.y), q.r * sc, 0, Math.PI * 2); stroke();
      const c = CROSS * sc; ctx.beginPath(); ctx.moveTo(X(q.x) - c, Y(q.y)); ctx.lineTo(X(q.x) + c, Y(q.y)); ctx.moveTo(X(q.x), Y(q.y) - c); ctx.lineTo(X(q.x), Y(q.y) + c); stroke();
    }
    // 中央圓孔（內袋）
    if (p.hole) { ctx.beginPath(); ctx.arc(X(p.x + p.w / 2), Y(p.y + p.h / 2), p.hole.r * (X(1) - X(0)), 0, Math.PI * 2); ctx.stroke(); }
  }
}

function dimLine(ctx, x1, y1, x2, y2) {
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  const t = 4;
  if (y1 === y2) { ctx.beginPath(); ctx.moveTo(x1, y1 - t); ctx.lineTo(x1, y1 + t); ctx.moveTo(x2, y2 - t); ctx.lineTo(x2, y2 + t); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(x1 - t, y1); ctx.lineTo(x1 + t, y1); ctx.moveTo(x2 - t, y2); ctx.lineTo(x2 + t, y2); ctx.stroke(); }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const fmt = (v) => (Math.round(v * 10) / 10).toString();

const num = (v) => +v.toFixed(3);
const svgOval = (p, grow, off) => { const q = ovalOf(p, grow); return `<ellipse cx="${num(off + q.cx)}" cy="${num(off + q.cy)}" rx="${num(q.rx)}" ry="${num(q.ry)}"/>`; };

// 1:1 mm 的 SVG 刀模範本，可直接在 Illustrator 開啟當作完稿底圖
export function dielineSVG(layout, title, side = 'out') {
  const m = 20;
  const W = layout.W + (BLEED + m) * 2, H = layout.H + (BLEED + m) * 2;
  const o = BLEED + m;
  const pieces = mirrorPieces(layout, side);
  const folds = mirrorFolds(layout, side);
  const r = [];
  r.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  r.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">`);
  r.push(`<title>${title}（${side === 'out' ? '外側' : '內側'}）刀模範本</title>`);
  r.push(`<g id="bleed" fill="none" stroke="${C.bleed}" stroke-width="0.2" stroke-dasharray="1 1">`);
  if (pieces.some((p) => p.poly)) {
    // 不規則外形：出血範圍是沿裁切線外擴 3 mm 的帶（半透明），不畫矩形
    r.push(`<g stroke="${C.bleed}" stroke-opacity="0.25" stroke-width="${2 * BLEED}" stroke-linecap="round" stroke-dasharray="none">`);
    for (const [a, b, c, d] of cutSegments(pieces, folds)) r.push(`<line x1="${o + a}" y1="${o + b}" x2="${o + c}" y2="${o + d}"/>`);
    r.push('</g>');
  } else for (const p of pieces.filter((q) => q.oval)) r.push(svgOval(p, BLEED, o));
  if (!pieces.some((p) => p.poly)) for (const b of bleedRects(pieces.filter((p) => !p.oval))) r.push(`<rect x="${o + b.x}" y="${o + b.y}" width="${b.w}" height="${b.h}"/>`);
  r.push('</g>');
  r.push(`<g id="safe" fill="none" stroke="${C.safe}" stroke-width="0.15" stroke-dasharray="0.6 0.8">`);
  for (const p of pieces) if (p.oval && Math.min(p.w, p.h) > 12) r.push(svgOval(p, -3, o));
  else if (p.w > 12 && !p.poly && p.role !== 'fill') r.push(`<rect x="${o + p.x + 3}" y="${o + p.y + 3}" width="${p.w - 6}" height="${p.h - 6}"/>`);
  r.push('</g>');
  r.push(`<g id="cut" fill="none" stroke="${C.cut}" stroke-width="0.25">`);
  for (const p of pieces) {
    for (const [a, b, c, d] of cutSegments([p], folds)) {
      r.push(`<line x1="${o + a}" y1="${o + b}" x2="${o + c}" y2="${o + d}"/>`);
    }
    if (p.oval) r.push(svgOval(p, 0, o));
    for (const q of arcsOf(p)) r.push(`<path d="M ${num(o + q.cx + q.r * Math.cos(q.a))} ${num(o + q.cy + q.r * Math.sin(q.a))} A ${q.r} ${q.r} 0 0 1 ${num(o + q.cx + q.r * Math.cos(q.a + Math.PI / 2))} ${num(o + q.cy + q.r * Math.sin(q.a + Math.PI / 2))}"/>`);
    for (const q of p.holes || []) r.push(`<circle cx="${num(o + q.x)}" cy="${num(o + q.y)}" r="${q.r}"/>`);
    if (p.hole) r.push(`<circle cx="${o + p.x + p.w / 2}" cy="${o + p.y + p.h / 2}" r="${p.hole.r}"/>`);
  }
  r.push('</g>');
  if (pieces.some((p) => p.holes)) {
    r.push(`<g id="hole-center" fill="none" stroke="${C.cut}" stroke-width="0.1">`);
    for (const p of pieces) for (const q of p.holes || []) r.push(`<path d="M ${num(o + q.x - CROSS)} ${num(o + q.y)} h ${2 * CROSS} M ${num(o + q.x)} ${num(o + q.y - CROSS)} v ${2 * CROSS}"/>`);
    r.push('</g>');
  }
  r.push(`<g id="fold" fill="none" stroke="${C.fold}" stroke-width="0.25" stroke-dasharray="3 2">`);
  for (const f of folds) r.push(`<line x1="${o + f.x1}" y1="${o + f.y1}" x2="${o + f.x2}" y2="${o + f.y2}"/>`);
  r.push('</g>');
  r.push(`<g id="labels" font-family="sans-serif" font-size="3" fill="#333" text-anchor="middle">`);
  for (const p of pieces) {
    r.push(`<text x="${o + p.x + p.w / 2}" y="${o + p.y + p.h / 2}">${p.w > 20 && !p.quiet ? p.label : ''}</text>`);
    r.push(`<text x="${o + p.x + p.w / 2}" y="${o + p.y - BLEED - 2}" font-size="2.4">${fmt(p.w)}</text>`);
  }
  r.push(`<text x="${W / 2}" y="${H - 6}" font-size="3">${title}　完成尺寸 ${fmt(layout.W)} × ${fmt(layout.H)} mm　出血 ${BLEED} mm　洋紅實線＝裁切　藍虛線＝折線　紅虛線＝出血　綠虛線＝安全範圍</text>`);
  r.push('</g></svg>');
  return r.join('\n');
}
