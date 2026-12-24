// 刀模包裝的公版盒型：展開圖（layout）與 3D 組裝（build）。單位 mm，展開圖以「外側、從外面看」為準。
import * as THREE from 'three';

/* ---------- 直筒盒：盒身相同，上下結構可替換 ---------- */

// 反插盒（Reverse Tuck End）展開：膠邊｜背面｜側面｜正面｜側面（接縫藏在背面那側），上蓋接在背面上緣、下蓋接在正面下緣（上下插舌方向相反）。
// 上插下扣盒（Tuck Top Snap Lock Bottom，1-2-3 扣底）：上半部與反插盒相同，底部換成四片互扣的扣底。
// d.w = 盒寬（正面）、d.d = 盒深（側面）、d.h = 盒高。y 朝下，單位 mm
const boxParts = (d) => {
  const L = d.w, W = d.d, H = d.h;
  const T = Math.round(Math.min(Math.max(W * 0.5, 12), 24, W * 0.8)); // 插舌深度（比上蓋短，打開時才抽得出來）
  const D = Math.round(Math.min(W * 0.75, L * 0.45)); // 防塵翼長度（不超過盒寬一半，兩片才不會相撞）
  const g = Math.round(Math.min(14, L * 0.3, W * 0.8)); // 膠邊寬（要貼得進側面，不能比側面寬）
  return { L, W, H, T, D, g };
};
// 扣底的尺寸（深度都從各片自己的折線量起），比例量自常見的扣底盒刀模
const lockParts = (L, W) => {
  const gap = Math.min(2.5, Math.max(1, W * 0.05)); // 底翼與母扣缺口之間的縫，舌片從這裡穿進盒內
  const turn = (W - gap) / 2; // 公扣在這個深度轉進盒內，也是底翼長方部分的寬度
  const tongue = L * 0.41; // 公扣舌片的寬度
  const side = Math.min(L * 0.475, Math.max(W * 0.75, L * 0.32)); // 底翼的長度：左右兩片在中央幾乎碰頭；盒子很扁時也要蓋過公扣的斜邊，才不會露縫
  return {
    turn, tongue, side,
    shoulder: Math.min(W * 0.467, turn - 0.1), // 公扣從折線斜收到舌片寬的深度
    deep: W * 0.73, // 舌片與母扣兩側都伸到這裡，與對方重疊才扣得住
    notch: turn, // 母扣中央缺口的底邊
    slot: tongue + 1, // 母扣缺口的寬度，兩側各留 0.5 mm
    slant: side * 0.575, // 底翼斜邊的終點
  };
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// 糊底（自動底）：正背兩片外形相同、旋轉對稱。左邊是勾片（深），中段到盒底中線，右邊 45° 斜折線外的三角形黏在旁邊的底翼上。
// 比例量自常見的勾底盒刀模
const autoParts = (L, W) => {
  const b = L * 0.495, c = Math.max(L - W * 0.5, b + L * 0.02);
  return { deep: W * 0.73, mid: W * 0.5 + 0.05, a: L * 0.41, b, c, e: Math.min(c + W * 0.23, L * 0.93), side: Math.min(W * 0.48, L * 0.48) };
};
// 吊盒：背面往上延伸的吊掛片，往前對折成雙層，最後一段插進盒內、被上蓋的插舌壓住
const hangParts = (L, H) => {
  const tab = Math.round(clamp(L * 0.32, 20, 38));
  return { tab, strip: Math.min(clamp(L * 0.12, 7, 14), H * 0.4), slot: Math.min(30, L * 0.38), sc: Math.min(1, tab / 32), rad: Math.min(5, L * 0.08) };
};
// 手提盒：正背兩片往中央斜靠成屋頂，屋脊以上是直立的提把。提把兩端各有一個耳鉤，耳鉤與中央提把之間是 V 形缺口；
// 側面耳片往內斜靠，長孔套過耳鉤，長孔上方的紙橋落在 V 口的最低點。正面提把孔裁出的舌片往後折，穿過背面的提把孔壓在背面斜面上，把兩片扣在一起
const gableParts = (L, W) => {
  const roof = W * 0.56, h = Math.sqrt(roof * roof - (W * W) / 4), hh = clamp(W * 0.5, 14, 60); // 斜面長度、屋脊高度、提把高度
  const vb = hh * 0.56, zv = h + vb, xv = Math.min(L * 0.17, zv * 0.52), tan = xv / zv, cos = 1 / Math.hypot(1, tan); // V 口最低點：離側面 xv、離屋脊 vb；耳片的斜度由它決定
  const ridge = h * tan + 1.6; // 屋脊兩端往內縮，留在耳片內側；往上再張開成耳鉤
  const reach = Math.hypot(xv, zv), v1 = Math.max(2, Math.min(hh * 0.28, ridge * 0.7 + 1)); // reach：耳片折線到 V 口的距離；v1：耳鉤下緣的高度
  const low = Math.min(...Array.from({ length: 9 }, (_, i) => Math.hypot(ridge + ((0.5 - ridge) * i) / 8, h + 1 + ((v1 - 1) * i) / 8))); // 耳鉤下緣離折線最近的地方
  return {
    roof, h, hh, ridge, lean: Math.atan(tan), tan, xv, vb, v1, reach, ear: (h + hh * 0.95) / cos, hw: Math.min(L * 0.15, 42), hole: hh * 0.42,
    slit: [low - 1.2, reach + 0.7], sw: clamp(W * 0.055, 3.2, 6),
  };
};
// 瓦楞紙板。t：厚度（mm）；period：楞紋貼圖一個重複單位的長度（mm）；walls：由外到內每一層楞的 [所佔厚度比例, 一個單位裡的波數]
export const FLUTE = {
  F: { t: 0.9, period: 2.4, walls: [[1, 1]] }, E: { t: 1.6, period: 3.4, walls: [[1, 1]] },
  B: { t: 3, period: 6.4, walls: [[1, 1]] }, C: { t: 4, period: 7.8, walls: [[1, 1]] }, A: { t: 5, period: 8.8, walls: [[1, 1]] },
  EB: { t: 4.6, period: 6.6, walls: [[0.35, 2], [0.65, 1]] }, BC: { t: 7, period: 38.7, walls: [[0.43, 6], [0.57, 5]] }, AB: { t: 8, period: 26, walls: [[0.38, 4], [0.62, 3]] },
};
// 折 90° 時的外側半徑：卡紙是 1.5 倍紙厚；浪板的壓線會把楞壓扁，折得比較利落
const foldR = (flute, t) => (FLUTE[flute] ? 1.15 : 1.5) * t;
export const boardT = (d) => Math.min(FLUTE[d.flute]?.t ?? 0.8, Math.min(d.w, d.h, d.d) * 0.06); // 刀模預留的紙厚；盒子很小時跟著變薄
// 芯紙（中間那層波浪）的顏色；面紙的顏色就是「紙材」選的紙
export const CORES = { kraft: ['牛皮芯', '#a9804f'], semi: ['再生灰芯', '#8d8880'], white: ['白芯', '#e9e5da'], black: ['黑芯', '#2c2a28'] };
const FLUTE_NAMES = { F: 'F 楞（0.9 mm・精緻彩盒）', E: 'E 楞（1.6 mm・電商彩盒）', B: 'B 楞（3 mm・一般紙箱）', C: 'C 楞（4 mm・外銷紙箱）', A: 'A 楞（5 mm・緩衝佳）', EB: 'EB 雙層（4.6 mm）', BC: 'BC 雙層（7 mm・重物）', AB: 'AB 雙層（8 mm・重物）' };
// paper：這些選項屬於紙材，顯示在「紙材」步驟
const boardOptions = (list) => [
  { key: 'flute', label: '紙芯楞型', paper: true, choices: [...list.map((k) => [k, FLUTE_NAMES[k]]), ['card', '不用浪板（一般卡紙）']] },
  { key: 'core', label: '芯紙', paper: true, geometryOnly: true, choices: Object.entries(CORES).map(([k, [n]]) => [k, n]), when: (d) => !!FLUTE[d.flute] },
];
// 把每個轉角換成圓角；r 可以是單一半徑或逐點的陣列
const rounded = (pts, r) => pts.flatMap((b, i) => {
  const a = pts[(i + pts.length - 1) % pts.length], c = pts[(i + 1) % pts.length], q = Array.isArray(r) ? r[i] : r;
  const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const k = Math.min(q || 0, la * 0.48, lc * 0.48);
  if (k < 0.05) return [b];
  const p = [b[0] + ((a[0] - b[0]) * k) / la, b[1] + ((a[1] - b[1]) * k) / la], n = [b[0] + ((c[0] - b[0]) * k) / lc, b[1] + ((c[1] - b[1]) * k) / lc];
  return Array.from({ length: 9 }, (_, j) => { const u = j / 8, v = 1 - u; return [v * v * p[0] + 2 * u * v * b[0] + u * u * n[0], v * v * p[1] + 2 * u * v * b[1] + u * u * n[1]]; });
});
// 兩端半圓的長孔，中心 (cx, cy)
const pill = (cx, cy, w, h) => {
  const q = h / 2, a = w / 2 - q, pts = [];
  for (let i = 0; i <= 8; i++) { const v = -Math.PI / 2 + (Math.PI * i) / 8; pts.push([cx + a + q * Math.cos(v), cy + q * Math.sin(v)]); }
  for (let i = 0; i <= 8; i++) { const v = Math.PI / 2 + (Math.PI * i) / 8; pts.push([cx - a + q * Math.cos(v), cy + q * Math.sin(v)]); }
  return pts;
};
// 蝴蝶孔（吊掛用）：長孔中央有一個往上凸的圓弧；dir = -1 時凸向 y 較小的一側
const euro = (cx, cy, w, sc, dir) => {
  const h = 6 * sc, rad = 5 * sc, q = h / 2, a = w / 2 - q, pts = [];
  for (let i = 0; i <= 8; i++) { const v = (Math.PI * i) / 8; pts.push([cx + rad * Math.cos(v), cy - q - rad * Math.sin(v) * 0.9]); }
  for (let i = 0; i <= 8; i++) { const v = Math.PI / 2 + (Math.PI * i) / 8; pts.push([cx - a + q * Math.cos(v), cy - q * Math.sin(v)]); }
  for (let i = 0; i <= 8; i++) { const v = -Math.PI / 2 + (Math.PI * i) / 8; pts.push([cx + a + q * Math.cos(v), cy - q * Math.sin(v)]); }
  return dir < 0 ? pts : pts.map(([x, y]) => [x, 2 * cy - y]);
};
// top：tuck（蓋子接背面）、hang（蓋子接正面、背面有吊掛片）、gable（提把）、flaps（四片對開）
// bottom：tuck、snap（扣底）、auto（糊底）、flaps
const carton = (top, bottom) => (d) => cartonLayout(d, top, bottom);
function cartonLayout(d, top, bottom) {
  const { L, W, H, T, D, g } = boxParts(d);
  const xB = g, xS2 = g + L, xF = g + L + W, xS = g + 2 * L + W;
  const N = hangParts(L, H), A = gableParts(L, W);
  const yBody = { tuck: T + W, hang: Math.max(T + W, 2 * N.tab + N.strip), gable: Math.max(A.roof + A.hh, A.ear), flaps: W / 2 }[top];
  const yBot = yBody + H;
  const blank = { inRole: 'blank' };
  const piece = (id, role, name, x, y, w, h, poly) => ({ id, role, name, inName: `${name}（內側）`, x, y, w, h, ...blank, ...(poly ? { poly } : {}) });
  // 插舌：折線處和上蓋同寬，1.5 mm 內收進 1 mm（插入時不卡側面），前端兩角是圓弧
  const tuck = (x, y, up) => {
    const r = Math.min(T * 0.7, L / 4), a = x + 1, b = x + L - 1, pts = [];
    const yFold = up ? y + T : y, yFree = up ? y : y + T, sgn = up ? 1 : -1;
    pts.push([x, yFold], [a, yFold - sgn * 1.5]);
    for (let i = 0; i <= 8; i++) { const q = (Math.PI / 2) * (i / 8); pts.push([a + r - r * Math.cos(q), yFree + sgn * (r - r * Math.sin(q))]); }
    for (let i = 0; i <= 8; i++) { const q = (Math.PI / 2) * (i / 8); pts.push([b - r + r * Math.sin(q), yFree + sgn * (r - r * Math.cos(q))]); }
    pts.push([b, yFold - sgn * 1.5], [x + L, yFold]);
    return up ? pts : pts.reverse();
  };
  // 防塵翼：靠上（下）蓋折線的一側先直後斜；靠插舌的一側留 1.5 mm 並直接斜收，讓插舌滑進去。
  // lidRight：蓋子的折線在這片的右邊還是左邊，左右兩片互為鏡像
  const dust = (x, y, up, lidRight) => {
    const yFold = up ? y + D : y, yFree = up ? y : y + D, yStep = yFold - (up ? D * 0.25 : -D * 0.25);
    let pts = [[1.5, yFold], [W * 0.12 + 1, yFree], [W * 0.82, yFree], [W - 0.5, yStep], [W - 0.5, yFold]];
    if (!lidRight) pts = pts.map(([q, v]) => [W - q, v]).reverse();
    pts = pts.map(([q, v]) => [x + q, v]);
    return up ? pts : pts.reverse();
  };
  // 膠邊：上下斜角
  const glue = [[g, yBody + 0.5], [0, yBody + g * 0.6], [0, yBot - g * 0.6], [g, yBot - 0.5]];
  const K = lockParts(L, W);
  const arc = (cx, cy, rad, a0, a1) => Array.from({ length: 13 }, (_, i) => { const a = a0 + (a1 - a0) * (i / 12); return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; });
  // 母扣（接背面）：中央缺口，靠缺口的兩個角倒圓
  const lockA = (x, y) => {
    const a = (L - K.slot) / 2, rad = Math.min(5, (a - 1) * 0.4, (K.deep - K.notch) * 0.5);
    const half = [[0, 0], [1, 1.5], [1, K.deep], ...arc(a - rad, K.deep - rad, rad, Math.PI / 2, 0), [a, K.notch]];
    return [...half, ...half.map(([q, v]) => [L - q, v]).reverse()].map(([q, v]) => [x + q, y + v]);
  };
  // 公扣（接正面）：漏斗形，從折線兩端斜收到中央舌片
  const lockB = (x, y) => {
    const a = (L - K.tongue) / 2, rad = Math.min(5, K.tongue * 0.3, (K.deep - K.turn) * 0.5);
    const half = [[0, 0], [a, K.shoulder], ...arc(a + rad, K.deep - rad, rad, Math.PI, Math.PI / 2)];
    return [...half, ...half.map(([q, v]) => [L - q, v]).reverse()].map(([q, v]) => [x + q, y + v]);
  };
  // 兩側底翼：靠正面的一半是長方形（墊在公扣下面），靠背面的一半斜切。q 從背面那一側量起
  const lockC = (x, y, backRight) => {
    const e = W - K.turn, rad = Math.min(5, K.turn * 0.3, (K.side - K.slant) * 0.6);
    const pts = [[0.5, 0], [e, K.slant], ...arc(e + rad, K.side - rad, rad, Math.PI, Math.PI / 2), [W - 1, K.side], [W - 1, 0]];
    return (backRight ? pts.map(([q, v]) => [W - q, v]).reverse() : pts).map(([q, v]) => [x + q, y + v]);
  };
  // 對開的搖蓋：四片一樣長，正背兩片在中央相接；相鄰兩片之間開槽，槽寬大於紙板厚度
  const bt = d.flute ? boardT(d) : 0;
  const flap = (x, y, w, up) => { const D2 = W / 2 - 0.25, m = Math.max(1, foldR(d.flute, bt)); return [[m, 0], [m, D2], [w - m, D2], [w - m, 0]].map(([q, v]) => [x + q, up ? y - v : y + v]); };
  const U = autoParts(L, W);
  const auto = (x, y) => [[0, 0], [L * 0.018, U.deep], [U.a, U.deep], [U.b, U.mid], [U.c, U.mid], [U.e, U.deep], [L * 0.985, U.deep], [L - 0.5, W * 0.2], [L - Math.min(W * 0.06, L * 0.04), W * 0.09], [L, 0]].map(([q, v]) => [x + q, y + v]);
  const autoSide = (x, y) => [[1, 0], [W * 0.27, U.side], [W * 0.5, U.side], [W - 1, 0]].map(([q, v]) => [x + q, y + v]);
  const base = {
    snap: () => [
      piece('lockA', 'fill', '母扣', xB, yBot, L, K.deep, lockA(xB, yBot)),
      piece('lockC2', 'side', '底翼', xS2, yBot, W, K.side, lockC(xS2, yBot, false)),
      piece('lockB', 'fill', '公扣', xF, yBot, L, K.deep, lockB(xF, yBot)),
      piece('lockC1', 'side', '底翼', xS, yBot, W, K.side, lockC(xS, yBot, true)),
    ],
    tuck: () => [
      piece('lidBot', 'fill', '下蓋', xF, yBot, L, W),
      piece('tuckBot', 'fill', '下插舌', xF, yBot + W, L, T, tuck(xF, yBot + W, false)),
      piece('dustB1', 'fill', '防塵翼', xS, yBot, W, D, dust(xS, yBot, false, false)),
      piece('dustB2', 'fill', '防塵翼', xS2, yBot, W, D, dust(xS2, yBot, false, true)),
    ],
    auto: () => [
      piece('botB', 'plain', '背底片', xB, yBot, L, U.deep, auto(xB, yBot)),
      piece('botS2', 'fill', '底翼', xS2, yBot, W, U.side, autoSide(xS2, yBot)),
      piece('botF', 'fill', '正底片', xF, yBot, L, U.deep, auto(xF, yBot)),
      piece('botS', 'fill', '底翼', xS, yBot, W, U.side, autoSide(xS, yBot)),
    ],
    flaps: () => [
      piece('botB', 'fill', '下搖蓋', xB, yBot, L, W / 2, flap(xB, yBot, L, false)),
      piece('botS2', 'side', '下搖蓋', xS2, yBot, W, W / 2, flap(xS2, yBot, W, false)),
      piece('botF', 'fill', '下搖蓋', xF, yBot, L, W / 2, flap(xF, yBot, L, false)),
      piece('botS', 'side', '下搖蓋', xS, yBot, W, W / 2, flap(xS, yBot, W, false)),
    ],
  }[bottom]();
  // 上蓋接背面（tuck）或正面（hang）
  const xLid = top === 'hang' ? xF : xB, lidBack = top !== 'hang';
  const lidTop = () => [
    piece('lidTop', 'fill', '上蓋', xLid, yBody - W, L, W),
    piece('tuckTop', 'fill', '上插舌', xLid, yBody - W - T, L, T, tuck(xLid, yBody - W - T, true)),
    piece('dustT1', 'fill', '防塵翼', xS, yBody - D, W, D, dust(xS, yBody - D, true, lidBack)),
    piece('dustT2', 'fill', '防塵翼', xS2, yBody - D, W, D, dust(xS2, yBody - D, true, !lidBack)),
  ];
  // 提把的外形（左半）：屋脊 → 耳鉤 → V 形缺口 → 中央提把。
  // 耳鉤上緣是以耳片折線為圓心的圓弧，耳片轉進來時長孔才套得過去；V 口內側比耳片再斜一點，讓耳片靠得進來
  const lobe = () => {
    const { h, hh, ridge, v1, xv, vb, tan, reach } = A, rr = reach - 0.4, rc = Math.min(6, hh * 0.14, xv * 0.25), y0 = Math.sqrt(rr * rr - 0.25) - h; // rc：耳鉤外上角的圓角
    const a1 = Math.asin((0.5 + rc * 2.1) / rr), a2 = Math.asin((xv - 0.8) / rr);
    const arc = Array.from({ length: 13 }, (_, i) => { const a = a1 + ((a2 - a1) * i) / 12; return [rr * Math.sin(a), rr * Math.cos(a) - h]; });
    const xt = Math.min(xv + 1.4 + (hh - vb) * (tan + 0.16), L * 0.42), pts = [[ridge, 0], [ridge, 1], [0.5, v1], [0.5, y0], ...arc, [xv - 0.3, vb], [xv + 1.4, vb], [xt, hh], [L * 0.5, hh]];
    return rounded(pts, pts.map((_, i) => (i === 2 ? 1 : i === 3 ? rc : i === pts.length - 2 ? 3 : 0))).slice(0, -1);
  };
  const roofs = (id, name, x) => {
    const yR = yBody - A.roof, c = L / 2, half = lobe(), rad = Math.min(5, A.hole * 0.5);
    const hole = rounded([[c + A.hw, 0], [c + A.hw, A.hole], [c - A.hw, A.hole], [c - A.hw, 0]], [0, rad, rad, 0]);
    const hand = [...half, ...half.map(([q, v]) => [L - q, v]).reverse(), ...hole].map(([q, v]) => [x + q, yR - v]);
    const out = [
      piece(`roof${id}`, 'fill', `${name}斜面`, x, yR, L, A.roof, [[0, 0], [1.6, 1], [A.ridge, A.roof], [c - A.hw, A.roof], [c + A.hw, A.roof], [L - A.ridge, A.roof], [L - 1.6, 1], [L, 0]].map(([q, v]) => [x + q, yBody - v])),
      piece(`hand${id}`, 'fill', `${name}提把`, x, yR - A.hh, L, A.hh, hand),
    ];
    if (id === 'F') {
      const tw = A.hw - 0.6;
      out.push(piece('tongue', 'fill', '舌片', x + c - A.hw, yR - A.hole, 2 * A.hw, A.hole, rounded([[c + tw, 0], [c + tw, A.hole - 0.6], [c - tw, A.hole - 0.6], [c - tw, 0]], [0, rad, rad, 0]).map(([q, v]) => [x + q, yR - v])));
    }
    return out;
  };
  // 耳片：上窄下寬的圓頂，中央的長孔套住提把的耳鉤
  const ear = (id, x) => {
    const c = x + W / 2, [s0, s1] = A.slit, half = Array.from({ length: 25 }, (_, i) => { const v = Math.sin((Math.PI / 2) * (i / 24)); return [(W / 2 - 0.5) * Math.pow(Math.max(0, 1 - Math.pow(v, 2.6)), 1 / 2.2), A.ear * v]; });
    return { ...piece(id, 'side', '耳片', x, yBody - A.ear, W, A.ear, [...half.map(([q, v]) => [c - q, yBody - v]), ...half.slice(0, -1).reverse().map(([q, v]) => [c + q, yBody - v])]),
      slots: [pill(0, 0, s1 - s0, A.sw).map(([a, b]) => [c + b, yBody - (s0 + s1) / 2 + a])] };
  };
  const head = {
    tuck: lidTop,
    hang: () => {
      const y1 = yBody - N.tab, y2 = y1 - N.tab, cx = xB + L / 2, up = N.tab * 0.52, m = 1;
      const top1 = rounded([[xB, yBody], [xB, y1], [xB + L, y1], [xB + L, yBody]], [0, N.rad, N.rad, 0]);
      const top2 = rounded([[xB + m, y2], [xB + m, y1], [xB + L - m, y1], [xB + L - m, y2]], [0, N.rad, N.rad, 0]);
      const strip = rounded([[xB + m, y2], [xB + m + 1, y2 - N.strip], [xB + L - m - 1, y2 - N.strip], [xB + L - m, y2]], [0, N.rad, N.rad, 0]);
      return [
        { ...piece('hang1', 'fill', '吊掛片', xB, y1, L, N.tab, top1), slots: [euro(cx, y1 + up, N.slot, N.sc, -1)] },
        { ...piece('hang2', 'fill', '吊掛片（內折）', xB, y2, L, N.tab, top2), slots: [euro(cx, y1 - up, N.slot, N.sc, 1)] },
        piece('hang3', 'fill', '插片', xB, y2 - N.strip, L, N.strip, strip),
        ...lidTop(),
      ];
    },
    gable: () => [...roofs('B', '背面', xB), ear('ear2', xS2), ...roofs('F', '正面', xF), ear('ear1', xS)],
    flaps: () => [
      piece('topB', 'fill', '上搖蓋', xB, 0, L, W / 2, flap(xB, yBody, L, true)),
      piece('topS2', 'side', '上搖蓋', xS2, 0, W, W / 2, flap(xS2, yBody, W, true)),
      piece('topF', 'fill', '上搖蓋', xF, 0, L, W / 2, flap(xF, yBody, L, true)),
      piece('topS', 'side', '上搖蓋', xS, 0, W, W / 2, flap(xS, yBody, W, true)),
    ],
  }[top]();
  const pieces = [
    piece('glue', 'blank', '膠邊', 0, yBody, g, H, glue),
    piece('back', 'back', '背面', xB, yBody, L, H),
    piece('side2', 'spine', '側面', xS2, yBody, W, H),
    piece('front', 'front', '正面', xF, yBody, L, H),
    piece('side', 'spine', '側面', xS, yBody, W, H),
    ...head,
    ...base,
  ];
  const v = (x) => ({ x1: x, y1: yBody, x2: x, y2: yBot });
  const hz = (x, w, y) => ({ x1: x, y1: y, x2: x + w, y2: y });
  const sides = (y) => [hz(xS, W, y), hz(xS2, W, y)];
  // 糊底的 45° 斜折線：從右側折線端點往左下，到碰到片子的邊為止
  const crease = (x) => { const m = Math.min(U.mid, L - U.c > 0 ? L - U.c : U.mid), n = Math.min(W * 0.075, L * 0.045); return { x1: x + L - n, y1: yBot + n, x2: x + L - m, y2: yBot + m }; };
  const folds = [v(xB), v(xS2), v(xF), v(xS), ...sides(yBody), ...sides(yBot),
    ...{
      tuck: () => [hz(xB, L, yBody), hz(xB, L, yBody - W)],
      hang: () => [hz(xB, L, yBody), hz(xB + N.rad, L - 2 * N.rad, yBody - N.tab), hz(xB + 1, L - 2, yBody - 2 * N.tab), hz(xF, L, yBody), hz(xF, L, yBody - W)],
      gable: () => [hz(xB, L, yBody), hz(xF, L, yBody), ...[xB, xF].flatMap((x) => [hz(x + A.ridge, L / 2 - A.hw - A.ridge, yBody - A.roof), hz(x + L / 2 + A.hw, L / 2 - A.hw - A.ridge, yBody - A.roof)]), hz(xF + L / 2 - A.hw, 2 * A.hw, yBody - A.roof)],
      flaps: () => [hz(xB, L, yBody), hz(xF, L, yBody)],
    }[top](),
    ...{
      tuck: () => [hz(xF, L, yBot), hz(xF, L, yBot + W)],
      snap: () => [hz(xF, L, yBot), hz(xB, L, yBot)],
      auto: () => [hz(xF, L, yBot), hz(xB, L, yBot), crease(xB), crease(xF)],
      flaps: () => [hz(xF, L, yBot), hz(xB, L, yBot)],
    }[bottom]()];
  const deep = { tuck: W + T, snap: Math.max(K.deep, K.side), auto: Math.max(U.deep, U.side), flaps: W / 2 }[bottom];
  return { W: g + 2 * L + 2 * W, H: yBot + deep, pieces, folds, kind: [top, bottom] };
}

// 內側面幾乎側對鏡頭時深度不準，會從輪廓邊緣透出白色虛線。只在畫這幾片時依斜率把深度往後推
// （共用的內側材質不能整體加：平放攤開的卡片內側會被推到桌面接觸陰影後面）
export function pushBack(mesh) {
  let prev;
  mesh.onBeforeRender = (r, s, c, g, m) => {
    prev = [m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits];
    m.polygonOffset = true; m.polygonOffsetFactor = Math.max(2, prev[1]); m.polygonOffsetUnits = Math.max(2, prev[2]);
  };
  mesh.onAfterRender = (r, s, c, g, m) => { [m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits] = prev; };
}

// 紙盒的立體：整張紙是連續的，平面之間用有厚度的圓弧折角相連（印刷面、內側面、紙邊都接在一起），
// 只有真正的裁切邊才露出紙邊（mats.edge，會跟著「刷邊上色」變色）。
// 一片的方向 f = { r, u, n }：由外側看的右、上、朝外的法線；o = 展開圖上 at 那一點在盒子上的位置（外側表面）
const neg3 = (v) => v.clone().negate();
function cartonSheet(k, g) {
  const { layout: { W: LW, H: LH }, mats, t } = k;
  const px = 2 / 2048;
  const geo = (pos, nor, uv, idx) => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    q.setIndex(idx);
    return q;
  };
  // 展開圖座標 → 貼圖座標。lim：裁切邊往內留 2 px，避免取樣到紙外或隔壁片的顏色；折線那幾邊不限制，圖稿才會連續
  const uvOut = (x, y, lim) => {
    const cx = Math.min(Math.max(x, (lim?.x0 ?? -1e9) + px * LW), (lim?.x1 ?? 1e9) - px * LW);
    const cy = Math.min(Math.max(y, (lim?.y0 ?? -1e9) + px * LH), (lim?.y1 ?? 1e9) - px * LH);
    return [cx / LW, 1 - cy / LH];
  };
  const put = (geometry, mat, parent = g) => { const m = new THREE.Mesh(geometry, mat); m.castShadow = m.receiveShadow = true; if (mat === mats.in) pushBack(m); parent.add(m); return m; };

  // 平面。poly：展開圖座標的外形（順序不拘）；fold(a, b)：這一段是不是折線（不露紙邊）
  const flat = (poly, at, o, f, { lim, fold = () => false, edgeMat = mats.edge, slots = [], warp = () => 0 } = {}) => {
    const toLoc = ([x, y]) => [x - at[0], at[1] - y], area = (q) => THREE.ShapeUtils.area(q.map(([x, y]) => new THREE.Vector2(x, y)));
    if (area(poly.map(toLoc)) < 0) poly = [...poly].reverse();
    // 開孔（提把孔、長孔、吊孔）：方向與外形相反，孔壁的紙邊才會朝向孔內
    const rings = [poly, ...slots.map((q) => (area(q.map(toLoc)) > 0 ? [...q].reverse() : q))];
    const v2 = (q) => q.map(toLoc).map(([x, y]) => new THREE.Vector2(x, y));
    const tri = THREE.ShapeUtils.triangulateShape(v2(poly), rings.slice(1).map(v2)).flat();
    const loc = rings.flat().map(toLoc), all = rings.flat();
    const obj = new THREE.Group();
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.r, f.u, f.n));
    obj.position.copy(o);
    const uv = all.map(([x, y]) => uvOut(x, y, lim)), dz = all.map(([x, y]) => warp(x, y));
    put(geo(loc.flatMap(([x, y], i) => [x, y, dz[i]]), loc.flatMap(() => [0, 0, 1]), uv.flat(), tri), mats.out, obj);
    put(geo(loc.flatMap(([x, y], i) => [x, y, dz[i] - t]), loc.flatMap(() => [0, 0, -1]), uv.flatMap(([a, b]) => [1 - a, b]), [...tri].reverse()), mats.in, obj);
    const pos = [], nor = [], euv = [], idx = [];
    let from = 0;
    const next = rings.flatMap((q) => { const f0 = from; from += q.length; return q.map((_, i) => f0 + ((i + 1) % q.length)); });
    loc.forEach((a, i) => {
      const m = next[i], b = loc[m];
      if (i < poly.length && fold(poly[i], poly[m])) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-6) return;
      const c = pos.length / 3;
      pos.push(a[0], a[1], dz[i], b[0], b[1], dz[m], b[0], b[1], dz[m] - t, a[0], a[1], dz[i] - t);
      for (let q = 0; q < 4; q++) nor.push(dy / len, -dx / len, 0);
      if (k.flute && edgeMat === mats.edge) {
        // 瓦楞的楞向沿展開圖的 y：橫切的邊看得到波浪，縱切的邊只看得到兩層面紙
        const wave = Math.abs(dx) > 0.35 * len, u0 = wave ? all[i][0] / k.flute : 0, u1 = wave ? all[m][0] / k.flute : 0, v = wave ? 0.5 : 0;
        euv.push(u0, v + 0.49, u1, v + 0.49, u1, v + 0.01, u0, v + 0.01);
      } else euv.push(...uv[i], ...uv[m], ...uv[m], ...uv[i]);
      idx.push(c, c + 2, c + 1, c, c + 3, c + 2);
    });
    if (idx.length) put(geo(pos, nor, euv, idx), edgeMat, obj);
    g.add(obj);
    return obj;
  };

  // 折角。從外側表面上的 o 出發，往 d 延伸，朝內（-n）轉 phi（負值 = 往外翻）；紙的中層長度固定，折角改變時不會伸縮。
  // a = 折線方向；from / to = 折角兩端沿 a 的範圍；uvAt(s, q) = 弧上 s（0–1）、折線方向 q 處的展開圖座標
  // 回傳折角另一端的 { o, d, n }
  const R = foldR(k.d.flute, t), len = (Math.PI / 2) * (R - t / 2);
  const bend = (o, d, n, a, phi, from, to, uvAt, { lim, caps = mats.edge, wave } = {}) => {
    const N = 10, rows = [];
    for (let i = 0; i <= N; i++) {
      const s = i / N, al = phi * s;
      // 中層曲線：等曲率
      const along = Math.abs(phi) < 1e-4 ? len * s : (len / phi) * Math.sin(al);
      const down = Math.abs(phi) < 1e-4 ? 0 : (len / phi) * (1 - Math.cos(al));
      const nn = n.clone().multiplyScalar(Math.cos(al)).addScaledVector(d, Math.sin(al));
      const mid = o.clone().addScaledVector(n, -t / 2 - down).addScaledVector(d, along);
      rows.push({ s, nn, out: mid.clone().addScaledVector(nn, t / 2), inn: mid.clone().addScaledVector(nn, -t / 2), q: [0, 1].map((e) => from[e] + (to[e] - from[e]) * s) });
    }
    const E = rows[N];
    const flip = new THREE.Vector3().crossVectors(a, d).dot(n) < 0;
    // 兩端各多伸 0.1 mm、藏在平面下方 0.015 mm：交界兩邊的頂點不完全重合時才不會透出虛線縫
    const tab = (Q0, dir, ds) => {
      const mv = (v, sgn) => v.clone().addScaledVector(dir, 0.1).addScaledVector(Q0.nn, -0.015 * sgn);
      return { ...Q0, s: Q0.s + ds, out: mv(Q0.out, 1), inn: mv(Q0.inn, -1) };
    };
    const dEnd = d.clone().multiplyScalar(Math.cos(phi)).addScaledVector(n, -Math.sin(phi));
    const ext = [tab(rows[0], neg3(d), -0.05), ...rows, tab(E, dEnd, 0.05)];
    const strip = (key, sgn, mat) => {
      const pos = [], nor = [], uv = [], idx = [];
      ext.forEach((R, i) => {
        for (const e of [0, 1]) {
          const v = R[key].clone().addScaledVector(a, R.q[e]);
          const [u0, v0] = uvOut(...uvAt(R.s, R.q[e]), lim);
          pos.push(v.x, v.y, v.z); nor.push(R.nn.x * sgn, R.nn.y * sgn, R.nn.z * sgn); uv.push(sgn > 0 ? u0 : 1 - u0, v0);
        }
        if (!i) return;
        const c = i * 2, w = [c - 2, c - 1, c + 1, c - 2, c + 1, c];
        idx.push(...((sgn > 0) === flip ? w.reverse() : w));
      });
      put(geo(pos, nor, uv, idx), mat);
    };
    strip('out', 1, mats.out);
    strip('inn', -1, mats.in);
    if (caps) {
      const pos = [], nor = [], uv = [], idx = [];
      for (const e of [0, 1]) rows.forEach((R, i) => {
        const c = pos.length / 3, sgn = e ? 1 : -1;
        for (const key of ['out', 'inn']) { const v = R[key].clone().addScaledVector(a, R.q[e]); pos.push(v.x, v.y, v.z); nor.push(a.x * sgn, a.y * sgn, a.z * sgn); uv.push(...(k.flute && caps === mats.edge ? [wave ? uvAt(R.s, R.q[e])[0] / k.flute : 0, (wave ? 0.5 : 0) + (key === 'out' ? 0.49 : 0.01)] : uvOut(...uvAt(R.s, R.q[e]), lim))); }
        if (!i) return;
        const w = [c - 2, c, c + 1, c - 2, c + 1, c - 1];
        idx.push(...((e === 1) !== flip ? w.reverse() : w));
      });
      put(geo(pos, nor, uv, idx), caps);
    }
    return { o: E.out, d: dEnd, n: E.nn };
  };
  // 補角：三道折線交會的盒角會留下一個針孔，看得到內側的白紙。塞一小段圓柱，顏色取展開圖上 (x, y) 那一點
  const plug = (c, r, h, x, y) => {
    const q = new THREE.CylinderGeometry(r, r, h, 12);
    const [u, v] = uvOut(x, y), uv = q.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
    put(q, mats.out).position.copy(c);
  };
  const ball = (c, r, x, y) => {
    const q = new THREE.SphereGeometry(r, 16, 12), [u, v] = uvOut(x, y), uv = q.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
    put(q, mats.out).position.copy(c);
  };
  // 折角的側邊有一段高出旁邊的平面時，補上那一段紙板的切面。o：外側表面上的點、n：朝外的法線、dir：切面朝哪邊、a：沿哪個方向從 q0 到 q1
  const endFace = (o, n, dir, a, q0, q1) => {
    if (Math.abs(q1 - q0) < 0.02) return;
    const at = (w, q) => o.clone().addScaledVector(n, -w).addScaledVector(a, q), pts = [at(0, q0), at(t, q0), at(t, q1), at(0, q1)];
    put(geo(pts.flatMap((v) => v.toArray()), pts.flatMap(() => dir.toArray()), [0, 0.49, 0, 0.01, 0, 0.01, 0, 0.49], [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]), mats.edge);
  };
  // ---- 以展開圖座標折紙 ----
  // 面的座標系 { at, o, ex, ey, n }：展開圖上的 at 對應空間中的 o，展開圖的 +x、+y 對應 ex、ey，n 是外側法線
  const vec = (f, [x, y]) => f.ex.clone().multiplyScalar(x).addScaledVector(f.ey, y);
  // 折線 { p, d, half, dn, base }：通過 p、垂直於 d；d 由這片指向折線外側（base：這片接在別片上的那條）。
  // half：折線的半長（沒有佔滿整邊時才需要）；dn：折線提早的距離（疊在下層的折片要低一層紙）
  const shift = (l) => R + (l.dn || 0);
  const inside = (l, [x, y]) => -((x - l.p[0]) * l.d[0] + (y - l.p[1]) * l.d[1]); // 到折線的距離，片內為正
  const along = (l, [x, y]) => -(x - l.p[0]) * l.d[1] + (y - l.p[1]) * l.d[0];
  const onLine = (l, q) => Math.abs(along(l, q)) <= (l.half ?? 1e9) + 0.01;
  // 一片平面：折線那幾邊往內退到折角的起點，其餘照刀模外形
  const panel = (poly, f, lines, opts = {}) => {
    const pts = poly.map((q0) => {
      let q = q0;
      for (const l of lines) { const e = shift(l) - inside(l, q); if (e > 1e-9 && onLine(l, q0)) q = [q[0] - l.d[0] * e, q[1] - l.d[1] * e]; }
      return q;
    });
    const at = (l, q) => Math.abs(inside(l, q) - shift(l)) < 1e-6 && onLine(l, q);
    return flat(pts, f.at, f.o, { r: f.ex, u: neg3(f.ey), n: f.n }, { ...opts, fold: (a, b) => lines.some((l) => at(l, a) && at(l, b)) || !!opts.hide?.(a, b) });
  };
  // 沿折線折 phi（正 = 往內側折）；from / to：折線兩側的半寬（from 兩端不同時給 [起, 迄]）。回傳折過去那一面的座標系
  const crease = (f, l, phi, from, to, opts) => {
    const a2 = [-l.d[1], l.d[0]], D = vec(f, l.d), A = vec(f, a2), s0 = shift(l);
    const o = f.o.clone().add(vec(f, [l.p[0] - l.d[0] * s0 - f.at[0], l.p[1] - l.d[1] * s0 - f.at[1]]));
    const T = (s) => (s < 0.5 ? -s0 * (1 - 2 * s) : R * (2 * s - 1));
    const h = bend(o, D, f.n, A, phi, Array.isArray(from) ? from : [-from, from], [-to, to], (s, q) => [l.p[0] + a2[0] * q + l.d[0] * T(s), l.p[1] + a2[1] * q + l.d[1] * T(s)], { caps: k.flute ? mats.edge : mats.out, wave: Math.abs(l.d[0]) > 0.5, ...opts });
    const ax = (i) => h.d.clone().multiplyScalar(l.d[i]).addScaledVector(A, a2[i]);
    return { at: [l.p[0] + l.d[0] * R, l.p[1] + l.d[1] * R], o: h.o, ex: ax(0), ey: ax(1), n: h.n };
  };
  return { flat, bend, plug, ball, panel, crease, endFace, R };
}

// 瓦楞紙板：改用紙板的厚度，裁切邊畫出楞紋。面紙的顏色與一般紙邊共用同一個 Color（刷邊上色也會跟著變），芯紙另外上色
const fluteMats = {};
function fluteMat(id, mats) {
  if (fluteMats[id]) return fluteMats[id];
  const f = FLUTE[id], many = f.walls.length > 1 && f.period > 20;
  const c = document.createElement('canvas'), w = (c.width = many ? 1024 : 256), n = 128; c.height = n * 2;
  const x = c.getContext('2d');
  // 紅：面紙的明暗；綠：是不是芯紙；藍：芯紙的明暗
  const liner = '#ff00ff', px = clamp((0.24 / f.t) * n, 5, 16);
  x.fillStyle = '#00ff48'; x.fillRect(0, 0, w, n); // 楞與楞之間的空隙是暗的
  x.fillStyle = '#00ffb4'; x.fillRect(0, n, w, n); // 縱切面看到的是整片楞的側面
  let y0 = 0;
  for (const [share, waves] of f.walls) {
    const h = share * n, mid = y0 + h / 2, amp = h / 2 - px * 0.9;
    x.strokeStyle = '#00ffff'; x.lineWidth = px * 0.85; x.beginPath();
    for (let i = -8; i <= w + 8; i += 2) x.lineTo(i, mid - amp * Math.cos((i / w) * waves * Math.PI * 2));
    x.stroke();
    x.fillStyle = liner;
    for (const o of [0, n]) { if (y0) x.fillRect(0, o + y0 - px / 2, w, px); else x.fillRect(0, o, w, px); x.fillRect(0, o + Math.min(y0 + h, n) - px / (y0 + h < n - 1 ? 2 : 1), w, px); }
    y0 += h;
  }
  const map = new THREE.CanvasTexture(c); map.wrapS = THREE.RepeatWrapping; map.anisotropy = 8;
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  m.color = mats.edge.color;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCore = { value: mats.core };
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 uCore;\nvoid main() {')
      .replace('#include <map_fragment>', 'vec4 fl = texture2D( map, vMapUv );\n\tdiffuseColor.rgb = mix( diffuseColor.rgb * fl.r, uCore * fl.b * fl.b, fl.g );');
  };
  m.customProgramCacheKey = () => 'flute';
  return (fluteMats[id] = m);
}
function boarded(k) {
  const f = FLUTE[k.d.flute];
  if (!f) return k;
  return { ...k, t: boardT(k.d), flute: f.period, mats: { ...k.mats, edge: fluteMat(k.d.flute, k.mats) } };
}

// 直筒盒共用：盒身相同，上下結構依刀模的 kind 決定
function buildCarton(k) {
  const { d, t, mats } = k;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const g = new THREE.Group();
  const { flat, bend, plug, panel, crease, endFace, R } = cartonSheet(k, g);
  const [head, base] = k.layout.kind;
  const P = (id) => k.piece(id);
  // 尺寸一律取自刀模（不用 d）：改尺寸的瞬間兩者可能還沒同步
  const L = P('front').w, W = P('side').w, H = P('front').h, T = P('tuckTop')?.h, G = P('glue').w;
  const xF = P('front').x, xS = P('side').x, xB = P('back').x, xS2 = P('side2').x, yBody = P('front').y, yBot = yBody + H;
  const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), neg = neg3;
  // 盒身平放：背面貼桌面（z = 0）、正面朝上（z = W）；盒高沿 y、盒寬沿 x
  const F = { r: X, u: Y, n: Z }, S = { r: neg(Z), u: Y, n: X }, B = { r: neg(X), u: Y, n: neg(Z) }, S2 = { r: Z, u: Y, n: neg(X) };
  const gap = 0.06; // 疊在一起的兩層紙之間留的空隙
  const seam = t + gap; // 接合處（背面、x = +L/2 那條稜線）：側面蓋在膠邊外側，背面從側面內側開始
  const low = t + gap; // 防塵翼壓在蓋子下面，側面的折線低一個紙厚
  const hB = H / 2; // 展開圖的 y → 盒子的 y
  const yy = (y) => hB - (y - yBody);

  // 盒身四面的平面範圍（扣掉折角）。展開圖與盒子的座標 1:1 對應，圖稿不變形
  // 各面上下折線的層次：疊在外層的是 0，每往內一層低一個紙厚；null = 裁切邊、'flat' = 往外延伸不折
  const lvT = { tuck: { front: null, back: 0, side: 1 }, hang: { front: 0, back: 'flat', side: 1 }, gable: { front: 0, back: 0, side: 0 }, flaps: { front: 0, back: 0, side: 1 } }[head];
  // 扣底由外到內：公扣、兩側底翼、母扣。糊底：正背兩片左右交錯互勾，底翼在最內層
  const lvB = { tuck: { front: 0, back: null, side: 1 }, snap: { front: 0, back: 2, side: 1 }, auto: { front: 0.75, back: 0.75, side: 2.8 }, flaps: { front: 0, back: 0, side: 1 } }[base];
  const snap = base === 'snap';
  const inn = (l) => (l === null ? 0.05 : l === 'flat' ? 0 : l * low + R);
  const top = {}, bot = {};
  for (const id of ['front', 'back', 'side']) { top[id] = yBody + inn(lvT[id]); bot[id] = yBot - inn(lvB[id]); }
  // 浪板的四個盒角：折角的立柱做到側面折線的高度，搖蓋從兩旁讓開（開槽），切面都封起來
  const col = hB - low;
  const body = (id, x0, x1, y0, y1, f, o, edges, opts) => flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [x0, yBody + hB], o, f, {
    // 露出紙邊的只有 edges 列出的那幾邊
    fold: (a, b) => !edges.some((e) => (e === 'top' && a[1] === y0 && b[1] === y0) || (e === 'bottom' && a[1] === y1 && b[1] === y1) || (e === 'right' && a[0] === x1 && b[0] === x1)),
    ...opts,
  });
  const x0 = -L / 2 + R, x1 = L / 2 - R, bx = L / 2 - seam - R; // bx：背面在接合處那一側的起點
  body('front', xF + R, xS - R, top.front, bot.front, F, V(x0, 0, W), lvT.front === null ? ['top'] : [], lvT.front === null ? { lim: { y0: yBody } } : {});
  // 接合處露出的紙邊用側面的印刷色，從背面看才不會多一條白線
  if (!k.flute) body('side', xS + R, xS + W - gap, top.side, bot.side, S, V(L / 2, 0, W - R), ['top', 'bottom', 'right'], { lim: { x1: xS + W }, edgeMat: mats.out });
  else {
    // 接合處那一側沒有折角立柱：側面自己往上做到同樣的高度，看得到紙板的切面
    const xa = xS + R, xb = xS + W - R, xc = xS + W - gap, y0 = yBody + hB - col, y1 = yBody + hB + col;
    flat([[xa, top.side], [xb, top.side], [xb, y0], [xc, y0], [xc, y1], [xb, y1], [xb, bot.side], [xa, bot.side]], [xa, yBody + hB], V(L / 2, 0, W - R), S,
      { lim: { x1: xS + W }, fold: (a, b) => (a[0] === xa && b[0] === xa) || (a[1] === b[1] && (a[1] === top.side || a[1] === bot.side)) });
  }
  body('back', xB + seam + R, xS2 - R, top.back, bot.back, B, V(bx, 0, 0), lvB.back === null ? ['bottom'] : [], lvB.back === null ? { lim: { y1: yBot } } : {});
  body('side2', xS2 + R, xF - R, top.side, bot.side, S2, V(-L / 2, 0, R), ['top', 'bottom']);
  // 直的三個折角：兩端高度不同（側面較短），上下緣順著斜過去
  const span = (id) => [yy(bot[id]), yy(top[id])];
  const corner = (o, dir, n, a, b, xFold) => {
    const uv = (s, q) => [xFold - R + 2 * R * s, yBody + hB - q];
    if (!k.flute) return bend(o, dir, n, Y, Math.PI / 2, span(a), span(b), uv, { caps: mats.out });
    const h = bend(o, dir, n, Y, Math.PI / 2, [-col, col], [-col, col], uv, { wave: true });
    for (const [p, nn, d, id] of [[o, n, neg(dir), a], [h.o, h.n, h.d, b]]) { endFace(p, nn, d, Y, yy(top[id]), col); endFace(p, nn, d, Y, -col, yy(bot[id])); }
    return h;
  };
  corner(V(x1, 0, W), X, Z, 'front', 'side', xS);
  corner(V(x0, 0, 0), neg(X), neg(Z), 'back', 'side', xS2);
  corner(V(-L / 2, 0, W - R), Z, neg(X), 'side', 'front', xF);
  if (!k.flute) for (const e of [1, -1]) for (const [sx, z] of [[1, R], [1, W - R], [-1, R], [-1, W - R]]) {
    const lv = e > 0 ? lvT : lvB, lower = low * Math.max(lv.side, +(z === R ? lv.back : lv.front) || 0); // 取這個角最低的折線
    plug(V(sx * (L / 2 - R), e * (hB - lower - R / 2 - 0.05), z), R * 0.97, R + 0.1, (sx > 0 ? xS : xS2) + W / 2, e > 0 ? top.side + 0.5 : bot.side - 0.5);
  }
  // 膠邊：從背面邊緣折進來，貼在側面的內側
  const gh = hB - 2 * t - R - 0.4, gy = (q) => Math.max(-gh, Math.min(gh, q));
  const glue = k.flute ? [-col, col] : null;
  const gl = bend(V(bx, 0, 0), X, neg(Z), Y, Math.PI / 2, glue || span('back'), glue || [-gh, gh], (s, q) => [xB + seam + R - 2 * R * s, yBody + hB - q], glue ? { wave: true } : { caps: null });
  if (glue) for (const [p, nn, dd, y] of [[V(bx, 0, 0), neg(Z), neg(X), yy(top.back)], [gl.o, gl.n, gl.d, gh]]) { endFace(p, nn, dd, Y, y, col); endFace(p, nn, dd, Y, -col, -y); }
  const gx = xB + seam - R;
  flat([[gx, yBody + hB - gh], [0, yBody + G * 0.6], [0, yBot - G * 0.6], [gx, yBody + hB + gh]].map(([x, y]) => [x, yBody + hB - gy(yy(y))]),
    [gx, yBody + hB], gl.o, { r: neg(Z), u: Y, n: X }, { fold: (a, b) => a[0] === gx && b[0] === gx });

  // 蓋子 + 插舌。e = 1 上蓋、-1 下蓋；back：接在背面還是正面
  const inset = 0.15; // 蓋子兩側各縮一點
  // 折線比刀模低 dn 的折角：弧長不夠涵蓋整段，前半收進平面、後半放折片，兩片的顏色才會剛好在稜線上交接
  const turn = (yFold, e, dn, s) => yFold + e * (s < 0.5 ? (dn + R) * (1 - 2 * s) : -R * (2 * s - 1));
  const reach = W - (head === 'hang' ? 2 * t + 0.2 : t + 0.1); // 蓋子前緣（插舌的外側表面）停在對面那片的內側；吊盒那裡是雙層
  const lid = (e, phi, tuckPhi, back = e > 0) => {
    const f = back ? B : F, xp = back ? xB : xF, yFold = e > 0 ? yBody : yBot;
    // 折線方向的座標 q（盒子的 x）→ 展開圖的 x
    const dx = (q) => (back ? xp + L / 2 - q : xp + L / 2 + q);
    const wide = [-L / 2 + inset, L / 2 - inset], lim = { x0: xp, x1: xp + L };
    const start = V(0, e * (hB - R), back ? 0 : W);
    const h1 = bend(start, V(0, e, 0), f.n, X, phi, back ? [x0, bx] : [x0, x1], wide, (s, q) => [dx(q), yFold + e * (R - 2 * R * s)], { lim, caps: mats.out });
    const lf = { r: f.r, u: h1.d.clone().multiplyScalar(e), n: h1.n };
    const ya = yFold - e * R, yb = yFold - e * (reach - R);
    const lx = [dx(wide[0]), dx(wide[1])];
    flat([[lx[0], ya], [lx[1], ya], [lx[1], yb], [lx[0], yb]], [xp + L / 2, ya], h1.o, lf, { lim, fold: (a, b) => a[1] === b[1] });
    // 插舌的折角接在蓋子前緣，寬度相同；過了折角才收窄
    const o2 = h1.o.clone().addScaledVector(h1.d, reach - 2 * R);
    const p = P(e > 0 ? 'tuckTop' : 'tuckBot'), yT = yFold - e * W, y0 = yT - e * R; // 插舌平面的起點
    const h2 = bend(o2, h1.d, h1.n, X, tuckPhi, wide, wide, (s, q) => [dx(q), yb + (y0 - yb) * s], { lim });
    const max = L / 2 - Math.max(1, t + 0.35), cx = xp + L / 2;
    const poly = p.poly.map(([x, y]) => (Math.abs(y - yT) < 1e-6 ? [cx + Math.sign(x - cx) * (L / 2 - inset), y0] : [cx + Math.max(-max, Math.min(max, x - cx)), y]));
    flat(poly, [cx, y0], h2.o, { r: f.r, u: h2.d.clone().multiplyScalar(e), n: h2.n }, { lim: { ...lim, ...(e > 0 ? { y0: p.y } : { y1: p.y + p.h }) }, fold: (a, b) => a[1] === y0 && b[1] === y0 });
  };
  // 防塵翼：接在側面上下緣，折進蓋子下方
  const dust = (id, sx, e, phi) => {
    const f = sx > 0 ? S : S2, p = P(id), yFold = e > 0 ? yBody : yBot, y0 = yFold - e * R;
    const base = p.poly.filter(([, y]) => Math.abs(y - yFold) < 1e-6).map(([x]) => x).sort((a, b) => a - b);
    const z = (x) => (sx > 0 ? W - (x - xS) : x - xS2), x = (q) => (sx > 0 ? xS + W - q : xS2 + q);
    const zr = base.map(z).sort((a, b) => a - b);
    const lim = { x0: p.x, x1: p.x + p.w };
    const h1 = bend(V(sx * (L / 2), e * (hB - low - R), 0), V(0, e, 0), f.n, Z, phi, zr, zr, (s, q) => [x(q), turn(yFold, e, low, s)], { lim, caps: mats.out });
    flat(p.poly.map(([a, b]) => [a, Math.abs(b - yFold) < 1e-6 ? y0 : b]), [x(0), y0], h1.o, { r: f.r, u: h1.d.clone().multiplyScalar(e), n: h1.n },
      { lim: { ...lim, ...(e > 0 ? { y0: p.y } : { y1: p.y + p.h }) }, fold: (a, b) => a[1] === y0 && b[1] === y0 });
  };

  // 扣底：母扣先折、兩側底翼壓上、最後折公扣，舌片從底翼與母扣缺口之間的縫穿進盒內
  const lockBottom = () => {
    const down = V(0, -1, 0);
    const pts = (p) => p.poly.map(([x, y]) => [x, y - yBot]); // 深度從折線量起
    // 母扣：最內層，兩側要避開側面的紙厚
    const A = P('lockA'), ca = xB + L / 2, ma = L / 2 - Math.max(1, t + 0.35);
    const limA = { x0: xB, x1: xB + L }, dA = 2 * low;
    const a1 = bend(V(0, -(hB - dA - R), 0), down, neg(Z), X, Math.PI / 2, [x0, bx], [-ma, ma], (s, q) => [ca - q, turn(yBot, -1, dA, s)], { lim: limA, caps: mats.out });
    flat(pts(A).map(([x, y]) => [ca + Math.max(-ma, Math.min(ma, x - ca)), yBot + Math.max(R, y)]).filter(([, y], i, all) => y > yBot + R || i === 0 || i === all.length - 1), [ca, yBot + R], a1.o,
      { r: B.r, u: neg(a1.d), n: a1.n }, { lim: { ...limA, y1: A.y + A.h }, fold: (a, b) => a[1] === yBot + R && b[1] === yBot + R });

    // 公扣：最外層
    const p = P('lockB'), cb = xF + L / 2, K = lockParts(L, W), mb = L / 2 - 0.15, tw = K.tongue / 2;
    const limB = { x0: xF, x1: xF + L }, yS = yBot + K.turn, yN = yBot + K.shoulder;
    const b1 = bend(V(0, -(hB - R), W), down, Z, X, Math.PI / 2, [x0, x1], [-mb, mb], (s, q) => [cb + q, yBot - R + 2 * R * s], { lim: limB, caps: mats.out });
    const fr = (h) => ({ r: F.r, u: neg(h.d), n: h.n });
    flat([[cb - mb, yBot + R], [cb - tw, yN], [cb - tw, yS], [cb + tw, yS], [cb + tw, yN], [cb + mb, yBot + R]], [cb, yBot + R], b1.o, fr(b1),
      { lim: limB, fold: (a, b) => (a[1] === yBot + R && b[1] === yBot + R) || (a[1] === yS && b[1] === yS) });
    // 舌片：在縫裡往盒內抬高三層紙，再順著母扣內側放平
    const len = (Math.PI / 2) * t, rise = 3 * low, room = W - K.turn - K.notch - 0.1;
    let al = 0.35, run = 0;
    for (; al < 1.3; al += 0.05) {
      run = Math.max(0, (rise - (2 * len * (1 - Math.cos(al))) / al) / Math.sin(al));
      if ((2 * len * Math.sin(al)) / al + run * Math.cos(al) <= room) break;
    }
    const w = [-tw, tw], limT = { ...limB, y1: p.y + p.h };
    const t1 = bend(b1.o.clone().addScaledVector(b1.d, K.turn - R), b1.d, b1.n, X, al, w, w, (s, q) => [cb + q, yS + len * s], { lim: limT });
    const y1 = yS + len, y2 = y1 + run, y3 = y2 + len;
    if (run > 0.01) flat([[cb - tw, y1], [cb + tw, y1], [cb + tw, y2], [cb - tw, y2]], [cb, y1], t1.o, fr(t1), { lim: limT, fold: (a, b) => a[1] === b[1] });
    const t2 = bend(t1.o.clone().addScaledVector(t1.d, run), t1.d, t1.n, X, -al, w, w, (s, q) => [cb + q, y2 + len * s], { lim: limT });
    const tip = pts(p).filter(([, v]) => v > K.turn).map(([x, v]) => [x, Math.max(yBot + v, y3 + 0.05)]);
    flat([[cb - tw, y3], ...tip, [cb + tw, y3]], [cb, y3], t2.o, fr(t2), { lim: limT, fold: (a, b) => a[1] === y3 && b[1] === y3 });
  };

  // 盒身四面的座標系，折片從這裡接出去
  const yM = yBody + hB, frame = (x, o, ex, n) => ({ at: [x, yM], o, ex, ey: neg(Y), n });
  const sheets = {
    front: { f: frame(xF + R, V(x0, 0, W), X, Z), x: xF, w: L }, back: { f: frame(xB + seam + R, V(bx, 0, 0), neg(X), neg(Z)), x: xB, w: L },
    side: { f: frame(xS + R, V(L / 2, 0, W - R), neg(Z), X), x: xS, w: W }, side2: { f: frame(xS2 + R, V(-L / 2, 0, R), Z, neg(X)), x: xS2, w: W },
  };
  // 接在盒身上（e = 1）或下（e = -1）緣的單片折片；inset：折線兩端各縮多少
  const tab = (on, id, e, phi, inset, more = [], split) => {
    const q = sheets[on], p = P(id), lv = (e > 0 ? lvT : lvB)[on === 'side2' ? 'side' : on];
    // 浪板：兩端各讓出一個折角的寬度（搖蓋之間的開槽）；背面接合處那一端再多讓出側面的厚度
    const i1 = k.flute ? R : inset, i0 = i1 + (k.flute && on === 'back' ? seam : 0);
    const line = { p: [q.x + (i0 + q.w - i1) / 2, e > 0 ? yBody : yBot], d: [0, -e], dn: lv * low };
    const lim = { x0: q.x, x1: q.x + q.w }, half = (q.w - i0 - i1) / 2;
    const f = crease(q.f, line, phi, k.flute ? half : Math.min(half, q.w / 2 - (q.w === L ? R : 0)), half, { lim });
    const clampX = ([x, y]) => [clamp(x, q.x + i0, q.x + q.w - i1), y];
    const poly = p.poly.map(clampX), lines = [{ ...line, d: [0, e], dn: 0 }, ...more], opts = { lim: { ...lim, ...(more.length ? {} : e > 0 ? { y0: p.y } : { y1: p.y + p.h }) }, slots: p.slots };
    if (split) split(poly, (part, extra) => panel(part, f, lines, { ...opts, ...extra }));
    else panel(poly, f, lines, opts);
    return f;
  };
  const wall = t + 0.35; // 折在內層的片子要避開盒壁的厚度

  const stand = d.pose === 'stand', Q = Math.PI / 2;
  const smooth = (v, a, b) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  if (head === 'tuck' || head === 'hang') {
    // 上蓋以背面（吊盒是正面）上緣為轉軸。站立時最開可以往後仰過垂直約 36°（像實物翻開的樣子）；平放時背面貼桌面，最多攤平
    const back = head === 'tuck';
    const theta = Q * k.open * (stand ? 1.4 : 1); // 上蓋掀起的角度
    // 插舌：還在盒口裡時保持垂直往上抽，完全離開盒口後才張開；全開時仍往內折約 57°（紙的折痕不會自己攤平）
    const clear = Math.asin(Math.min(1, T / (reach - R)));
    const ease = smooth(theta, clear, clear + 0.3);
    const relaxed = Q * (1 - k.open) + k.open;
    lid(1, Q - theta, (Q + Math.min(theta, clear)) * (1 - ease) + relaxed * ease, back);
    // 上方防塵翼：插舌離開盒口後才微微彈起，不會戳到插舌
    const dPhi = Q * (1 - 0.3 * k.open * ease);
    dust('dustT1', 1, 1, dPhi);
    dust('dustT2', -1, 1, dPhi);
    if (head === 'hang') {
      // 吊掛片：背面直接往上延伸，頂端往前對折 180° 貼成雙層；最後一段往下插進盒內，夾在背面與上蓋的插舌之間
      const p1 = P('hang1'), p2 = P('hang2'), p3 = P('hang3'), cx = xB + L / 2, rad = hangParts(L, H).rad, m = 0.15;
      const line = { p: [cx, p1.y], d: [0, -1], half: L / 2 - rad }, lim = { x0: xB, x1: xB + L }, f = sheets.back.f;
      panel(p1.poly.map(([x, y]) => [clamp(x, xB + m, xB + L - m), y]), f, [line, { p: [cx, yBody + R], d: [0, 1] }], { lim, slots: p1.slots });
      const f2 = crease(f, line, Math.PI, line.half, line.half, { lim, caps: mats.edge });
      const seam2 = { p: [cx, p2.y], d: [0, -1], dn: -R }; // 這條只是壓線，不轉折
      panel(p2.poly, f2, [{ ...line, d: [0, 1] }, seam2], { lim, slots: p2.slots });
      panel(p3.poly, f2, [{ ...seam2, d: [0, 1] }], { lim: { ...lim, y0: p3.y } });
    }
  } else if (head === 'flaps') {
    // 正背兩片先掀開，過了垂直之後兩側才往外翻
    const a = Q - 2.25 * Math.min(1, k.open / 0.65), b = Q - 1.95 * smooth(k.open, 0.45, 1);
    tab('front', 'topF', 1, a, 1);
    tab('back', 'topB', 1, a, 1);
    tab('side', 'topS', 1, b, 1 + t);
    tab('side2', 'topS2', 1, b, 1 + t);
  } else {
    // 屋頂的角度由刀模長度反推，讓兩片提把剛好在盒子中央相貼
    const A = gableParts(L, W), len = (Math.PI / 2) * t, s = A.roof - 2 * R, goal = W / 2 - t - 0.02;
    let lo = 0.02, hi = 1.5;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if ((2 * len * (1 - Math.cos(m))) / m + s * Math.sin(m) < goal) lo = m; else hi = m; }
    // 打開：兩側耳片先鬆開往外倒，屋頂才往上張開
    const u1 = smooth(k.open, 0, 0.4), u2 = smooth(k.open, 0.35, 1);
    const roof = lo * (1 - u2) - 0.2 * u2, hand = -lo * (1 - u2), ear = A.lean * (1 - u1) - 0.45 * u1;
    for (const [on, id, x] of [['front', 'F', xF], ['back', 'B', xB]]) {
      // 屋脊的折線被提把孔分成左右兩段；正面中間那段接著舌片
      const c = x + L / 2, yR = yBody - A.roof, half = (L / 2 - A.hw - A.ridge) / 2, p = P(`hand${id}`), lim = { x0: x, x1: x + L };
      const segs = [-1, 1].map((e) => ({ p: [c + e * (A.hw + half), yR], d: [0, -1], half })), mid = { p: [c, yR], d: [0, -1], half: A.hw };
      const f = tab(on, `roof${id}`, 1, roof, 0.15, id === 'F' ? [...segs, mid] : segs);
      const [f2] = segs.map((l) => crease(f, l, hand, half, half, { lim, caps: mats.edge }));
      panel(p.poly, f2, segs.map((l) => ({ ...l, d: [0, 1] })), { lim });
      if (id === 'F') {
        const f3 = crease(f, mid, (Math.PI - 2 * lo - 0.05) * (1 - u1), A.hw - 0.1, A.hw - 0.6, { lim, caps: mats.edge });
        panel(P('tongue').poly, f3, [{ ...mid, d: [0, 1] }], { lim });
      }
    }
    tab('side', 'ear1', 1, ear, 0.5);
    tab('side2', 'ear2', 1, ear, 0.5);
  }
  // 底部都是闔上的
  if (snap) {
    lockBottom();
    dust('lockC1', 1, -1, Q);
    dust('lockC2', -1, -1, Q);
  } else if (base === 'tuck') {
    lid(-1, Q, Q);
    dust('dustB1', 1, -1, Q);
    dust('dustB2', -1, -1, Q);
  } else {
    const auto = base === 'auto', in1 = auto ? 0.15 : 1, in2 = auto ? Math.max(1, wall) : 1 + t;
    // 糊底的正背兩片互勾：各自左半壓進內層、右半在外層，高低差剛好一層紙，在中央交錯
    const weave = (x) => auto && ((poly, put) => {
      const c0 = x + L * 0.497, c1 = x + L * 0.503, near = (v, c) => Math.abs(v - c) < 1e-6;
      const clip = (pts, c, e) => pts.flatMap((a, i) => {
        const b = pts[(i + 1) % pts.length], ia = e * (a[0] - c) >= 0, ib = e * (b[0] - c) >= 0;
        return [...(ia ? [a] : []), ...(ia !== ib ? [[c, a[1] + ((b[1] - a[1]) * (c - a[0])) / (b[0] - a[0])]] : [])];
      });
      const warp = (u, v) => low * clamp((u - (c0 + c1) / 2) / (c1 - c0), -0.5, 0.5) * 2 * (Math.max(0, v - yBot - R) / W);
      const hide = (a, b) => [c0, c1].some((c) => near(a[0], c) && near(b[0], c));
      for (const part of [clip(poly, c0, -1), clip(clip(poly, c0, 1), c1, -1), clip(poly, c1, 1)]) put(part, { warp, hide });
    });
    tab('front', 'botF', -1, Q, in1, [], weave(xF));
    tab('back', 'botB', -1, Q, in1, [], weave(xB));
    tab('side', 'botS', -1, Q, in2);
    tab('side2', 'botS2', -1, Q, in2);
  }
  if (!stand) return g;
  // 站立：底部貼桌面、正面朝鏡頭（物件座標 +Z 朝上、-Y 朝向觀看者）
  const root = new THREE.Group();
  g.rotation.x = Math.PI / 2;
  root.add(g);
  return root;
}

/* ---------- 盤式盒：飛機盒、天地盒 ---------- */

// 底板在中央，四面牆往上折。雙層牆：外牆 → 頂端框邊（rim）→ 內牆；角片夾在左右雙層牆的中間，不用膠就能成型。
// 飛機盒只有左右是雙層，內牆底部中央的卡榫插進底板的長孔；天地盒四面都是雙層，內牆底部另有壓片折到底板上，正背內牆的兩端也有角片。
// 飛機盒的展開圖上方是正面牆、下方是背面牆，上蓋接在背面牆下方：這樣上蓋與外牆的圖稿都是正的，不必倒著排
const INNER = 1.9; // 天地盒正背內牆兩端伸進左右雙層牆的位置（離外緣）

// 一個盤的部件。(ox, oy)：底板左上角；th：預留的紙厚（飛機盒用）；roles：底板、正背牆、左右牆的範例圖稿
function trayPieces(L, W, H, ox, oy, { pre = '', group, double, rim, th = 0.8, roles: [rBase, rWall, rSide], names }) {
  const FL = Math.min(H * (double ? 1.35 : 1.05), W * 0.42), FG = double ? clamp(H * 0.3, 3, 14) : 0;
  const out = [], folds = [];
  const piece = (id, role, name, x, y, w, h, poly, slots) => out.push({ id: pre + id, role, name, inName: `${name}（內側）`, inRole: 'blank', x, y, w, h, ...(group ? { group } : {}), ...(poly ? { poly } : {}), ...(slots ? { slots } : {}) });
  const line = (x1, y1, x2, y2) => folds.push({ x1, y1, x2, y2 });
  const x1 = ox + L, y1 = oy + W, yc = oy + W / 2, tw = W * 0.17; // tw：卡榫的半寬
  const slot = (x) => [[x, yc - tw - 0.5], [x + th + 0.5, yc - tw - 0.5], [x + th + 0.5, yc + tw + 0.5], [x, yc + tw + 0.5]];
  piece('base', rBase, names[0], ox, oy, L, W, null, double ? null : [slot(ox + rim - th - 0.25), slot(x1 - rim - 0.25)]);
  for (const [id, name, yf, e] of [['wallF', names[1], oy, -1], ['wallB', names[2], y1, 1]]) {
    const Y = (v) => yf + e * v, box = (a, b) => [Math.min(Y(a), Y(b)), b - a];
    const row = (rid, rname, a, b, inset, poly, role = rWall) => { const [y, h] = box(a, b); piece(id + rid, role, rname, ox + inset, y, L - 2 * inset, h, poly?.map(([q, v]) => [ox + q, Y(v)])); };
    // 飛機盒：上蓋壓過正面牆，正面牆矮一個紙厚；角片要收在側牆框邊下面，也矮一個紙厚
    const cut = double ? 1 : th + 0.3, Hw = !double && e < 0 ? H - cut : H;
    row('', name, 0, Hw, 0);
    line(ox, yf, x1, yf);
    // 角片：上下各縮一點，折進左右雙層牆的中間
    const flaps = (rid, a, b, inset) => {
      for (const [sd, xf, dx] of [['L', ox + inset, -1], ['R', x1 - inset, 1]]) {
        const pts = [[0, a + 1], [FL * 0.94, a + 2], [FL, a + 2 + FL * 0.05], [FL, b - cut - 2], [FL * 0.94, b - cut - 0.6], [0, b - cut]], [y, h] = box(a, b);
        piece(id + rid + sd, rSide, rid ? '內角片' : '角片', Math.min(xf, xf + dx * FL), y, FL, h, pts.map(([q, v]) => [xf + dx * q, Y(v)]));
        line(xf, Y(a), xf, Y(b));
      }
    };
    flaps('', 0, H, 0);
    if (!double) continue;
    const a = H + rim, b = a + H, c = b + FG, i = INNER, j = Math.max(rim + 0.4, i + 0.1);
    row('Rim', '框邊', H, a, 0, [[0.3, H], [0.3, a - 0.5], [i, a], [L - i, a], [L - 0.3, a - 0.5], [L - 0.3, H]]);
    row('In', '內牆', a, b, i, [[i, a], [i, b], [j, b], [L - j, b], [L - i, b], [L - i, a]]);
    flaps('In', a, b, i);
    row('Lip', '壓片', b, c, j, [[j, b], [j + FG * 0.25, c], [L - j - FG * 0.25, c], [L - j, b]]);
    out[out.length - 1].dim = { x: ox, w: L }; // 展開圖這一排標盒子的寬度，不標壓片自己的
    line(ox, Y(H), x1, Y(H)); line(ox + i, Y(a), x1 - i, Y(a)); line(ox + j, Y(b), x1 - j, Y(b));
  }
  for (const [sd, xf, dx] of [['L', ox, -1], ['R', x1, 1]]) {
    const X = (v) => xf + dx * v, box = (a, b) => [Math.min(X(a), X(b)), b - a], P = (pts) => pts.map(([v, y]) => [X(v), oy + y]);
    const a = H + rim, m = double ? rim + 0.3 : th + 0.6; // 天地盒：左右框邊夾在正背框邊之間；飛機盒：讓出正背牆的厚度
    const [wx] = box(0, H), [rx] = box(H, a);
    piece('side' + sd, rSide, sd === 'L' ? names[3] : names[4], wx, oy, H, W);
    piece('rim' + sd, rSide, '框邊', rx, oy, rim, W, P([[H, m], [a, m], [a, W - m], [H, W - m]]));
    line(xf, oy, xf, y1); line(X(H), oy + m, X(H), y1 - m); line(X(a), oy + m, X(a), y1 - m);
    if (double) {
      const b = a + H, c = b + FG, [ix] = box(a, b), [lx] = box(b, c), cf = Math.min(FG * 0.7, (W - 2 * m) * 0.2);
      piece('in' + sd, rSide, '內牆', ix, oy, H, W, P([[a, m], [b, m], [b, W - m], [a, W - m]]));
      piece('lip' + sd, rSide, '壓片', lx, oy, FG, W, P([[b, m + 0.3], [c, m + 0.3 + cf], [c, W - m - 0.3 - cf], [b, W - m - 0.3]]));
      line(X(b), oy + m, X(b), y1 - m);
    } else {
      const b = a + H - th - 0.1, c = b + th, [ix] = box(a, c);
      piece('in' + sd, rSide, '內牆', ix, oy, c - a, W, P([[a, m], [b, m], [b, W / 2 - tw], [c, W / 2 - tw + 0.6], [c, W / 2 + tw - 0.6], [b, W / 2 + tw], [b, W - m], [a, W - m]]));
    }
  }
  return { pieces: out, folds, FL, sideW: 2 * H + rim + FG, wallH: double ? 2 * H + rim + FG : H };
}

// 折出一個盤：底板朝下（z = 0），四面牆往上。hinge：背面牆頂端接上蓋的那一段的半寬；回傳那裡的座標系
function buildTray(k, g, { pre = '', double, rim, hinge }) {
  const { t, mats } = k, sheet = cartonSheet(k, g), { panel, crease, R } = sheet;
  const P = (id) => k.piece(pre + id), Q = Math.PI / 2, low = t + 0.06, cut = { caps: mats.edge };
  const b = P('base'), L = b.w, W = b.h, H = P('wallB').h, cx = b.x + L / 2, cy = b.y + W / 2;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const root = { at: [cx, cy], o: V(0, 0, 0), ex: V(1, 0, 0), ey: V(0, 1, 0), n: V(0, 0, -1) };
  const box = (p) => p.poly || [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  const back = (l) => ({ ...l, d: [-l.d[0], -l.d[1]], dn: 0 }); // 同一條折線，從折過去的那一片看
  const N = { p: [cx, b.y], d: [0, -1] }, S = { p: [cx, b.y + W], d: [0, 1] }, E = { p: [b.x + L, cy], d: [1, 0] }, O = { p: [b.x, cy], d: [-1, 0] };
  // 飛機盒的正面牆比底板窄（兩側是耳片插入的縫），底板的前角照樣做滿、露出切面
  const dF = double ? low : 2 * low + 0.1, hF = L / 2 - dF - R;
  if (double) panel(box(b), root, [N, S, E, O], { slots: b.slots });
  else panel([[b.x, b.y], [cx - hF - 0.03, b.y], [cx - hF, b.y], [cx + hF, b.y], [cx + hF + 0.03, b.y], [b.x + L, b.y], [b.x + L, b.y + W], [b.x, b.y + W]], root, [{ ...N, half: hF }, S, E, O], { slots: b.slots });
  let top = null;
  for (const [id, line, e] of [['wallF', N, -1], ['wallB', S, 1]]) {
    const p = P(id), lim = { x0: p.x, x1: p.x + p.w }, y0 = line.p[1], yT = y0 + e * H;
    // 兩端接角片：折線比外牆低一層，角片才會貼在左右外牆的內側；飛機盒的正面再低一層，留出耳片插入的縫
    const dc = e < 0 ? dF : low, f = crease(root, line, Q, !double && e < 0 ? hF : L / 2 - R, L / 2 - dc - R, { lim });
    const ends = (frame, ids, ya, yb, half, dn, phi) => ids.map((q, i) => {
      const s = i ? 1 : -1, l = { p: [cx + s * half, (ya + yb) / 2], d: [s, 0], dn };
      const h = Math.abs(yb - ya) / 2;
      if (double) { panel(P(q).poly, crease(frame, l, phi, h - R, h - 2.2, cut), [back(l)]); return l; }
      // 飛機盒：頂端收在側牆的框邊下面，底端做到底板的折角裡，盒角才不會留洞
      const v0 = 0.35 * t, v1 = 2 * h - t - 0.3, m = { ...l, p: [l.p[0], ya + (e * (v0 + v1)) / 2] }, f2 = crease(frame, m, phi, (v1 - v0) / 2, (v1 - v0) / 2, cut);
      const root0 = P(q).poly, inY = ([x, y]) => [x, ya + e * clamp(e * (y - ya), R, v1)];
      panel(root0.map(inY), f2, [back(m)]);
      return l;
    });
    const el = ends(f, [id + 'L', id + 'R'], y0, yT, L / 2, dc, Q);
    const lines = [back(line), ...el];
    if (double) {
      const l2 = { p: [cx, yT], d: [0, e] }, l3 = { p: [cx, yT + e * rim], d: [0, e] }, l4 = { p: [cx, yT + e * (rim + H)], d: [0, e], dn: low };
      const rm = P(id + 'Rim'), inn = P(id + 'In'), lip = P(id + 'Lip'), hi = L / 2 - INNER, hl = lip.w / 2;
      panel(box(p), f, [...lines, l2], { lim });
      const f2 = crease(f, l2, Q, L / 2 - low - R, L / 2 - 0.3, { ...cut, lim });
      panel(rm.poly, f2, [back(l2), l3], { lim });
      const f3 = crease(f2, l3, Q, hi, hi, { ...cut, lim });
      const el3 = ends(f3, [id + 'InL', id + 'InR'], l3.p[1], l4.p[1], hi, 0, -Q);
      panel(inn.poly, f3, [back(l3), { ...l4, half: hl }, ...el3]);
      const f4 = crease(f3, { ...l4, half: hl }, -Q, hl, hl, cut);
      panel(lip.poly, f4, [back(l4)]);
      continue;
    }
    // 頂端是裁切邊；飛機盒的背面牆中段接上蓋
    const yc = yT - e * (e < 0 ? t + 0.3 : 1), leaf = hinge && e > 0 ? { p: [cx, yT], d: [0, e], half: hinge } : null, a = cx - hinge, c = cx + hinge;
    panel([[p.x, y0], [p.x, yc], ...(leaf ? [[a, yc], [a, yT], [c, yT], [c, yc]] : []), [p.x + L, yc], [p.x + L, y0]], f, leaf ? [...lines, leaf] : lines, { lim: e > 0 ? { y1: yT } : { y0: yT } });
    if (leaf) top = { f, leaf };
  }
  for (const [sd, line] of [['L', O], ['R', E]]) {
    const dx = line.d[0], w = P('side' + sd), rm = P('rim' + sd), q = P('in' + sd), hr = (Math.max(...rm.poly.map(([, y]) => y)) - Math.min(...rm.poly.map(([, y]) => y))) / 2;
    const at = (v) => ({ p: [line.p[0] + dx * v, cy], d: [dx, 0] }), l2 = { ...at(H), half: hr }, l3 = at(H + rim), l4 = { ...at(2 * H + rim), dn: 2 * low };
    // 後端讓出背面牆的折角；飛機盒的前端沒有折角要讓，做滿到底板邊
    const hb = W / 2 - R, hf = double ? hb : W / 2 - 0.05, f = crease(root, line, Q, dx > 0 ? [-hf, hb] : [-hb, hf], W / 2 - 0.05, {});
    // 外牆頂端：框邊以外的兩小段是裁切邊；浪板直接做到框邊的高度，盒角才不會缺一塊
    const xt = l2.p[0], x0 = line.p[0], xe = xt - dx * (double ? R : 0.4), y0 = w.y + 0.05, y1 = w.y + W - 0.05, hs = double ? hr : hr + 0.03;
    panel([[x0, y0], [xe, y0], [xe, cy - hs], [xt, cy - hr], [xt, cy + hr], [xe, cy + hs], [xe, y1], [x0, y1]], f, [back(line), l2]);
    const f2 = crease(f, l2, Q, hr, hr, cut);
    panel(rm.poly, f2, [back(l2), l3]);
    const f3 = crease(f2, l3, Q, hr, hr, cut);
    panel(q.poly, f3, double ? [back(l3), l4] : [back(l3)]);
    if (double) {
      const f4 = crease(f3, l4, -Q, hr, hr - 0.3, cut);
      panel(P('lip' + sd).poly, f4, [back(l4)]);
    }
  }
  return { ...sheet, L, W, H, cx, hinge: top, back, cut, low };
}

// 飛機盒：盤的背面牆接上蓋。上蓋兩側是整面的側翼，收進盒內；前緣的插舌蓋在正面牆外側，兩端的耳片往後折，插進前角外牆與角片之間的縫
function mailerLayout(d) {
  const L = d.w, W = d.d, H = d.h, th = boardT(d), rim = Math.max(3, th * 4 + 0.5), fr = foldR(d.flute, th);
  // 左右牆的夾層由外到內：外牆、插舌的耳片、角片、內牆，所以框邊至少四層紙寬
  const tk = th + 0.1, leaf = rim + 0.35; // 插舌（折線貼著外牆內側）、上蓋（卡在左右框邊之間）的兩側各縮多少
  const FL = Math.min(H * 1.05, W * 0.42), ox = Math.max(2 * H + rim, FL), oy = H;
  const { pieces, folds } = trayPieces(L, W, H, ox, oy, { rim, th, roles: ['back', 'fill', 'side'], names: ['底板', '正面牆', '背面牆', '左牆', '右牆'] });
  const add = (id, role, name, x, y, w, h, poly) => pieces.push({ id, role, name, inName: `${name}（內側）`, inRole: 'blank', x, y, w, h, ...(poly ? { poly } : {}) });
  const room = H - 2 * th - 0.8, Lw = L - 2 * leaf, x0 = ox + leaf, Lt = L - 2 * tk, xt = ox + tk, yL = oy + W + H, Wl = W + th + 0.1; // room：盒內可用的高度；Wl：上蓋多出一個紙厚，插舌才會落在正面牆外側
  // 耳片以插舌的折線為圓心、轉出來時不能碰到底板，所以下緣是半徑 reach 的圓弧
  const reach = H - fr - 0.4, ea = fr + 0.05, e0 = Math.min(3, reach * 0.12), EL = Math.min(W * 0.42, Math.sqrt(Math.max(0.01, reach ** 2 - (ea + e0 * 2) ** 2)) * 0.94), er = Math.min(e0, EL * 0.3);
  const TH = Math.max(reach + 0.1, H - Math.min(0.8, H * 0.05)), wd = Math.min(room * 0.96, Lw * 0.46);
  add('lid', 'front', '上蓋', x0, yL, Lw, Wl);
  add('lidTuck', 'fill', '前插舌', xt, yL + Wl, Lt, TH, [[0, 0], [Lt, 0], [Lt, reach], [Lt - fr * 1.5, TH], [fr * 1.5, TH], [0, reach]].map(([q, v]) => [xt + q, yL + Wl + v]));
  folds.push({ x1: x0, y1: yL, x2: x0 + Lw, y2: yL }, { x1: x0, y1: yL + Wl, x2: x0 + Lw, y2: yL + Wl });
  for (const [sd, dx] of [['L', -1], ['R', 1]]) {
    const xf = dx < 0 ? x0 : x0 + Lw, xe = dx < 0 ? xt : xt + Lt, left = (x, w) => Math.min(x, x + dx * w), rad = Math.min(wd * 0.25, 9);
    const w0 = fr, w1 = W - th - 0.3; // 後端做到折角旁邊，前端停在正面牆內側
    add('wing' + sd, 'side', '側翼', left(xf, wd), yL + w0, wd, w1 - w0, rounded([[0, w0], [wd, W * 0.13], [wd, W * 0.75], [0, w1]], [0, rad, rad, 0]).map(([q, v]) => [xf + dx * q, yL + v]));
    const a0 = Math.asin(EL / reach), arc = Array.from({ length: 17 }, (_, i) => { const q = a0 * (1 - i / 16); return [reach * Math.sin(q), reach * Math.cos(q)]; });
    add('ear' + sd, 'fill', '耳片', left(xe, EL), yL + Wl + ea, EL, reach - ea, [[0, ea], [EL - er, ea], [EL - er * 0.3, ea + er * 0.3], [EL, ea + er], ...arc].map(([q, v]) => [xe + dx * q, yL + Wl + v]));
    folds.push({ x1: xf, y1: yL + w0, x2: xf, y2: yL + w1 }, { x1: xe, y1: yL + Wl + ea, x2: xe, y2: yL + Wl + reach });
  }
  return { W: 2 * ox + L, H: yL + Wl + TH, pieces, folds, tray: { rim, reach } };
}

const ease = (v, a, b) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

function buildMailer(k) {
  const g = new THREE.Group(), { t } = k, Q = Math.PI / 2, P = (id) => k.piece(id);
  const lid = P('lid'), tk = P('lidTuck'), Lw = lid.w, Lt = tk.w, TH = tk.h;
  const { hinge, panel, crease, ball, back, R, cut } = buildTray(k, g, { rim: k.layout.tray.rim, hinge: Lw / 2 });
  const cx = lid.x + Lw / 2;
  const WL = lid.h, reach = k.layout.tray.reach;
  // 打開的順序和實物一樣：先把前插舌往外翻平，兩側耳片以折線為圓心從前角的縫轉出來，再掀上蓋（最開約 110°）。
  // 耳片高過盒口之後插舌與耳片才放鬆；側翼和轉動方向平行，掀開後才稍微張開
  const pull = Q * ease(k.open, 0, 0.27), theta = 1.92 * Math.max(0, (k.open - 0.25) / 0.75) ** 1.15;
  const clear = Math.asin(Math.min(1, reach / WL)), e1 = ease(theta, clear, clear + 0.4), e2 = ease(theta, 1.15, 1.8);
  const mix = (a, b, e) => a + (b - a) * e;
  const f = crease(hinge.f, hinge.leaf, Q - theta, Lw / 2, Lw / 2, cut);
  const front = { p: [cx, lid.y + WL], d: [0, 1], half: Lw / 2 };
  const side = (id, half) => ['L', 'R'].map((sd) => { const p = P(id + sd), dx = sd === 'L' ? -1 : 1, ys = p.poly.filter(([x]) => Math.abs(x - cx - dx * half) < 0.01).map(([, y]) => y), y0 = Math.min(...ys), y1 = Math.max(...ys); return { p, y0, y1, l: { p: [cx + dx * half, (y0 + y1) / 2], d: [dx, 0], half: (y1 - y0) / 2 } }; });
  const wings = side('wing', Lw / 2), ears = side('ear', Lt / 2), x0 = cx - Lw / 2, x1 = cx + Lw / 2, xa = cx - Lt / 2, xb = cx + Lt / 2;
  const y0 = lid.y, [wl, wr] = wings;
  panel([[x0, y0], [x1, y0], [x1, wr.y0], [x1, wr.y1], [x1, lid.y + WL], [x0, lid.y + WL], [x0, wl.y1], [x0, wl.y0]], f, [back(hinge.leaf), front, ...wings.map((w) => w.l)]);
  for (const { p, l, y1 } of wings) {
    const f2 = crease(f, l, mix(Q, 1.15, e2), l.half, l.half, cut);
    panel(p.poly.map(([x, y]) => [x, Math.min(y, y1)]), f2, [back(l)]);
  }
  // 上蓋後面兩個盒角：折角之間補成圓角，往後掀平時跟著縮掉
  const r = R * clamp((Q - theta) / Q, 0, 1);
  if (r > 0.05) for (const e of [-1, 1]) {
    const p = [cx + e * (Lw / 2 - R), lid.y + R];
    ball(f.o.clone().addScaledVector(f.ex, p[0] - f.at[0]).addScaledVector(f.ey, p[1] - f.at[1]).addScaledVector(f.n, -r), r * 0.99, p[0], p[1]);
  }
  const f3 = crease(f, front, mix(Q - pull, 1.05, e1), Lw / 2, Lw / 2, cut);
  // 插舌比上蓋寬：折線兩端外側多出的部分是裁切邊
  const ys = tk.y + R + 0.05, yb = tk.y + TH;
  for (const e of ears) { e.y0 = Math.max(e.y0, ys); e.l = { ...e.l, p: [e.l.p[0], (e.y0 + e.y1) / 2], half: (e.y1 - e.y0) / 2 }; }
  const [el, er] = ears;
  panel([[x0, tk.y], [x1, tk.y], [x1, ys], [xb, ys], [xb, er.y0], [xb, er.y1], [xb - R * 1.5, yb], [xa + R * 1.5, yb], [xa, el.y1], [xa, el.y0], [xa, ys], [x0, ys]], f3, [back(front), ...ears.map((e) => e.l)]);
  for (const { p, l, y0: ye } of ears) {
    const f4 = crease(f3, l, mix(Q, 1.05, e1), l.half, l.half, cut);
    panel(p.poly.map(([x, y]) => [x, Math.max(y, ye)]), f4, [back(l)]);
  }
  return g;
}

// 天地盒（雙折盒）：上蓋與下盒各是一個四面雙層、頂端有框邊的盤，上蓋比下盒略大。展開圖左右並排，圖稿可以分開上傳
const LID_DEPTH = { low: (H) => clamp(H * 0.3, 12, H), half: (H) => clamp(H * 0.6, 15, H), full: (H) => H };
const LID_RIM = 4; // 上蓋的框邊；下盒的框邊看得到，依尺寸放寬
function trayBoxLayout(d) {
  const L = d.w, W = d.d, H = d.h, h = Math.round((LID_DEPTH[d.lid] || LID_DEPTH.half)(H) * 2) / 2;
  const L2 = L + 2 * LID_RIM + 1.4, W2 = W + 2 * LID_RIM + 1.4, rim = Math.min(clamp(Math.min(L, W) * 0.045, 4, 9), Math.min(L, W) * 0.2); // 上蓋的內牆要套得過下盒的外牆
  const size = (hh, r) => 2 * hh + r + clamp(hh * 0.3, 3, 14), a = size(h, LID_RIM), b = size(H, rim), GAP = 14;
  const total = Math.max(W2 + 2 * a, W + 2 * b);
  const lid = trayPieces(L2, W2, h, a, (total - W2) / 2, { pre: 'lid-', group: 'lid', double: true, rim: LID_RIM, roles: ['front', 'fill', 'side'], names: ['上蓋', '上蓋後牆', '上蓋前牆', '上蓋左牆', '上蓋右牆'] });
  const xB = 2 * a + L2 + GAP;
  const base = trayPieces(L, W, H, xB + b, (total - W) / 2, { group: 'base', double: true, rim, roles: ['back', 'fill', 'side'], names: ['底板', '下盒前牆', '下盒後牆', '下盒左牆', '下盒右牆'] });
  return { W: xB + 2 * b + L, H: total, pieces: [...lid.pieces, ...base.pieces], folds: [...lid.folds, ...base.folds], groups: { lid: '上蓋', base: '下盒' }, tray: { rim } };
}

function buildTrayBox(k) {
  const g = new THREE.Group(), base = new THREE.Group(), shell = new THREE.Group(), lid = new THREE.Group();
  const { W, H, low } = buildTray(k, base, { double: true, rim: k.layout.tray.rim });
  const { W: W2, H: h } = buildTray(k, shell, { pre: 'lid-', double: true, rim: LID_RIM });
  shell.rotation.x = Math.PI; // 上蓋是倒過來的盤，頂面在 z = 0、開口朝下
  lid.add(shell);
  // 全開：上蓋斜靠在下盒前方。後牆下緣架在下盒前緣、前牆下緣貼桌面；下盒太高時改成靠著前牆
  const steep = (65 * Math.PI) / 180, over = H > W2 * Math.sin(steep), tilt = over ? steep : Math.asin(H / W2);
  const y1 = -W / 2 + (over ? -0.2 : 4) - (W2 / 2) * Math.cos(tilt) - h * Math.sin(tilt), z1 = (W2 / 2) * Math.sin(tilt) + h * Math.cos(tilt);
  // 先往上提到離開下盒，再往前移並傾斜，最後放下。闔上時下盒的框邊頂著上蓋裡的壓片
  const z0 = H + 3 * low + 0.05, lift = h + H * 0.15 + 6, up = ease(k.open, 0, 0.4), go = ease(k.open, 0.35, 0.8), down = ease(k.open, 0.7, 1);
  const high = Math.max(z0 + lift, H + z1 + 4);
  lid.position.set(0, y1 * go, down > 0 ? high + (z1 - high) * down : z0 + lift * up + (high - z0 - lift) * go);
  lid.rotation.x = tilt * go;
  g.add(base, lid);
  return g;
}

// kind：主要材質（card 卡紙、board 瓦楞浪板），品項選單依此分組
export const BOX_KINDS = { card: '卡紙盒', board: '浪板盒（瓦楞）' };
export const BOXES = [
  {
    id: 'rte', group: 'box', kind: 'card', name: '反插盒', sub: '上下插舌・彩盒',
    dims: { w: 70, h: 120, d: 40, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（背面貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保養品盒 60 × 40 × 160', 60, 160, 40], ['小方盒 80 × 80 × 80', 80, 80, 80], ['扁盒 120 × 30 × 160', 120, 160, 30], ['香水盒 55 × 55 × 120', 55, 120, 55]],
    layout: carton('tuck', 'tuck'),
    build: buildCarton,
  },
  {
    id: 'snap', group: 'box', kind: 'card', name: '上插下扣盒', sub: '上插舌・扣底，承重較好',
    dims: { w: 80, h: 120, d: 60, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（看得到扣底）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保健食品盒 70 × 70 × 130', 70, 130, 70], ['茶葉盒 90 × 60 × 150', 90, 150, 60], ['蠟燭盒 90 × 90 × 100', 90, 100, 90], ['馬克杯盒 120 × 90 × 105', 120, 105, 90]],
    layout: carton('tuck', 'snap'),
    build: buildCarton,
  },
  {
    id: 'auto', group: 'box', kind: 'card', name: '糊底盒', sub: '自動底・撐開就成型',
    dims: { w: 80, h: 130, d: 60, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（看得到底部）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保健食品盒 70 × 70 × 130', 70, 130, 70], ['酒盒 90 × 90 × 300', 90, 300, 90], ['蠟燭盒 90 × 90 × 100', 90, 100, 90], ['禮品盒 120 × 80 × 160', 120, 160, 80]],
    layout: carton('tuck', 'auto'),
    build: buildCarton,
  },
  {
    id: 'hang', group: 'box', kind: 'card', name: '吊盒', sub: '背面吊掛片・扣底',
    dims: { w: 80, h: 120, d: 35, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（背面貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['3C 配件盒 80 × 30 × 120', 80, 120, 30], ['牙刷盒 60 × 25 × 180', 60, 180, 25], ['小物盒 60 × 40 × 80', 60, 80, 40], ['文具盒 100 × 30 × 150', 100, 150, 30]],
    layout: carton('hang', 'snap'),
    build: buildCarton,
  },
  {
    id: 'gable', group: 'box', kind: 'card', name: '手提盒', sub: '上方提把・扣底',
    dims: { w: 160, h: 90, d: 100, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（背面貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['蛋糕盒 160 × 100 × 90', 160, 90, 100], ['餐盒 200 × 120 × 110', 200, 110, 120], ['大禮盒 240 × 140 × 150', 240, 150, 140], ['小點心盒 110 × 75 × 70', 110, 70, 75]],
    layout: carton('gable', 'snap'),
    build: buildCarton,
  },
  {
    id: 'tray', group: 'box', kind: 'card', name: '天地盒', sub: '上蓋＋下盒・雙層牆',
    dims: { w: 180, h: 45, d: 130, lid: 'half' }, fields: ['w', 'd', 'h'], gsm: 400, open: 1,
    options: [{ key: 'lid', label: '上蓋深度', choices: [['low', '淺蓋（約 1/3）'], ['half', '半蓋（約 2/3）'], ['full', '全罩（與下盒同高）']] }],
    upright: () => true,
    presets: [['方形禮盒 150 × 150 × 60', 150, 60, 150], ['襯衫盒 320 × 230 × 50', 320, 50, 230], ['餅乾盒 200 × 200 × 45', 200, 45, 200], ['飾品盒 90 × 90 × 35', 90, 35, 90]],
    layout: trayBoxLayout,
    build: buildTrayBox,
  },
  {
    id: 'mailer', group: 'box', kind: 'board', thick: (d) => (FLUTE[d.flute] ? boardT(d) : null), name: '飛機盒', sub: '一片成型・電商寄送',
    dims: { w: 220, h: 55, d: 170, flute: 'E', core: 'kraft' }, fields: ['w', 'd', 'h'], gsm: 450, open: 0.85,
    options: boardOptions(['F', 'E', 'B', 'C', 'EB']),
    upright: () => true,
    presets: [['飾品盒 120 × 100 × 35', 120, 35, 100], ['服飾盒 300 × 220 × 60', 300, 60, 220], ['Pizza 盒 260 × 260 × 40', 260, 40, 260], ['禮品盒 220 × 160 × 80', 220, 80, 160]],
    layout: mailerLayout,
    build: (k) => buildMailer(boarded(k)),
  },
  {
    id: 'rsc', group: 'box', kind: 'board', thick: (d) => (FLUTE[d.flute] ? boardT(d) : null), name: 'A 型盒', sub: '瓦楞外箱・上下四片對開',
    dims: { w: 200, h: 200, d: 140, pose: 'stand', flute: 'B', core: 'kraft' }, fields: ['w', 'd', 'h'], gsm: 450, open: 0.6,
    options: [{ key: 'pose', label: '擺放', choices: [['stand', '站立（底部貼桌面）'], ['lie', '平放（看得到底部）']], geometryOnly: true, reframe: true }, ...boardOptions(['E', 'B', 'C', 'A', 'EB', 'BC', 'AB'])],
    upright: (d) => d.pose === 'stand',
    presets: [['小物流箱 200 × 150 × 150', 200, 150, 150], ['方箱 150 × 150 × 150', 150, 150, 150], ['書籍箱 230 × 160 × 100', 230, 100, 160], ['扁箱 300 × 220 × 80', 300, 80, 220]],
    layout: carton('flaps', 'flaps'),
    build: (k) => buildCarton(boarded(k)),
  },
];
