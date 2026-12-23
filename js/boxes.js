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
// 糊底（自動底）：正背兩片各有深淺兩半，旋轉對稱、互相咬合；右側斜折線外的三角形黏在旁邊的底翼上
const autoParts = (L, W) => ({ deep: W * 0.62, shallow: W * 0.46, side: Math.min(L * 0.32, W * 0.55) });
// 吊盒：背面往上延伸的吊掛片，對折成雙層
const hangParts = (L) => {
  const tab = Math.round(clamp(L * 0.42, 22, 45));
  return { tab, back: tab - 1.5, slot: Math.min(32, L * 0.5), sc: Math.min(1, tab / 32) };
};
// 手提盒：正背兩片往中央斜靠成屋頂、上方提把相貼；兩側耳片往內倒，耳片的長孔套住提把兩端
const gableParts = (L, W) => {
  const sc = clamp(Math.min(L / 150, W / 90), 0.4, 1.3), a = (48 * Math.PI) / 180;
  const roof = W / 2 / Math.sin(a), h = roof * Math.cos(a); // 屋頂的長度與屋脊的高度
  const lean = Math.atan(Math.min(h * 0.55, L * 0.17) / h), tan = Math.tan(lean), cos = Math.cos(lean);
  const hook = 14 * sc, ear = (h + hook) / cos + 8 * sc;
  const ridge = h * tan + 1.6; // 屋脊兩端往內縮，留在耳片內側
  return {
    sc, roof, lean, ear, hook, ridge, hand: hook + 24 * sc,
    out: Math.max(0.5, ridge - 7 * sc), // 提把下緣兩端凸出，穿過耳片的長孔
    top: (h + hook + 8 * sc * cos) * tan + 1.8, // 提把上段縮在耳片內側
    slit: [h / cos - 1, (h + hook) / cos + 1],
  };
};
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
  const N = hangParts(L), A = gableParts(L, W);
  const yBody = { tuck: T + W, hang: Math.max(T + W, N.tab + N.back), gable: Math.max(A.roof + A.hand, A.ear), flaps: W / 2 }[top];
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
  // 對開的搖蓋：四片一樣長，正背兩片在中央相接
  const flap = (x, y, w, up) => { const D2 = W / 2 - 0.25; return [[0.75, 0], [0.75, D2], [w - 0.75, D2], [w - 0.75, 0]].map(([q, v]) => [x + q, up ? y - v : y + v]); };
  // 糊底的正背兩片：左半較淺並斜收，右半較深，右側斜角
  const U = autoParts(L, W);
  const auto = (x, y) => [[0, 0], [L * 0.12, U.shallow], [L / 2, U.shallow], [L / 2, U.deep], [L - Math.min(U.deep * 0.35, L * 0.4), U.deep], [L - 1, U.deep * 0.55], [L - 1, 1.5], [L, 0]].map(([q, v]) => [x + q, y + v]);
  const autoSide = (x, y) => [[1, 0], [W * 0.15, U.side], [W * 0.85, U.side], [W - 1, 0]].map(([q, v]) => [x + q, y + v]);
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
      piece('botS2', 'side', '底翼', xS2, yBot, W, U.side, autoSide(xS2, yBot)),
      piece('botF', 'fill', '正底片', xF, yBot, L, U.deep, auto(xF, yBot)),
      piece('botS', 'side', '底翼', xS, yBot, W, U.side, autoSide(xS, yBot)),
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
  const roofs = (id, name, x) => {
    const yR = yBody - A.roof, hh = A.hand - A.hook, wh = Math.min((L - 2 * A.top) * 0.62, 80), rad = 6 * A.sc;
    const half = [[A.out, 0], [A.out, A.hook - 1.5], [A.top, A.hook - 1.5], ...arc(A.top + rad, A.hand - rad, rad, Math.PI, Math.PI / 2)];
    const hand = [...half, ...half.map(([q, v]) => [L - q, v]).reverse()].map(([q, v]) => [x + q, yR - v]);
    return [
      piece(`roof${id}`, 'fill', `${name}斜面`, x, yR, L, A.roof, [[0, 0], [1.6, 1], [A.ridge, A.roof], [L - A.ridge, A.roof], [L - 1.6, 1], [L, 0]].map(([q, v]) => [x + q, yBody - v])),
      { ...piece(`hand${id}`, 'fill', `${name}提把`, x + A.out, yR - A.hand, L - 2 * A.out, A.hand, hand), slots: [pill(x + L / 2, yR - A.hook - hh * 0.42, wh, 13 * A.sc)] },
    ];
  };
  const ear = (id, x) => {
    const we = Math.min(Math.max(W * 0.3, 7), W * 0.45), rad = we * 0.95, half = [[0.5, 0], [W / 2 - we, A.ear * 0.5], ...arc(W / 2 - we + rad, A.ear - rad, rad, Math.PI, Math.PI / 2)];
    const c = x + W / 2, [s0, s1] = A.slit;
    return { ...piece(id, 'side', '耳片', x, yBody - A.ear, W, A.ear, [...half, ...half.map(([q, v]) => [W - q, v]).reverse()].map(([q, v]) => [x + q, yBody - v])),
      slots: [[[c - 1.3, yBody - s0], [c + 1.3, yBody - s0], [c + 1.3, yBody - s1], [c - 1.3, yBody - s1]]] };
  };
  const head = {
    tuck: lidTop,
    hang: () => {
      const y1 = yBody - N.tab, cx = xB + L / 2, up = N.tab * 0.5;
      return [
        { ...piece('hang1', 'fill', '吊掛片', xB, y1, L, N.tab), slots: [euro(cx, y1 + up, N.slot, N.sc, -1)] },
        { ...piece('hang2', 'fill', '吊掛片（內折）', xB, y1 - N.back, L, N.back, [[xB, y1], [xB + 1, y1 - 1.5], [xB + 1, y1 - N.back], [xB + L - 1, y1 - N.back], [xB + L - 1, y1 - 1.5], [xB + L, y1]]), slots: [euro(cx, y1 - up, N.slot, N.sc, 1)] },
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
  const crease = (x) => { const m = L - U.deep >= L / 2 ? U.deep : L / 2 >= U.shallow ? L / 2 : U.shallow; return { x1: x + L, y1: yBot, x2: x + L - m, y2: yBot + m }; };
  const folds = [v(xB), v(xS2), v(xF), v(xS), ...sides(yBody), ...sides(yBot),
    ...{
      tuck: () => [hz(xB, L, yBody), hz(xB, L, yBody - W)],
      hang: () => [hz(xB, L, yBody), hz(xB, L, yBody - N.tab), hz(xF, L, yBody), hz(xF, L, yBody - W)],
      gable: () => [hz(xB, L, yBody), hz(xF, L, yBody), hz(xB + A.ridge, L - 2 * A.ridge, yBody - A.roof), hz(xF + A.ridge, L - 2 * A.ridge, yBody - A.roof)],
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
  const flat = (poly, at, o, f, { lim, fold = () => false, edgeMat = mats.edge, slots = [] } = {}) => {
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
    const uv = all.map(([x, y]) => uvOut(x, y, lim));
    put(geo(loc.flatMap(([x, y]) => [x, y, 0]), loc.flatMap(() => [0, 0, 1]), uv.flat(), tri), mats.out, obj);
    put(geo(loc.flatMap(([x, y]) => [x, y, -t]), loc.flatMap(() => [0, 0, -1]), uv.flatMap(([a, b]) => [1 - a, b]), [...tri].reverse()), mats.in, obj);
    const pos = [], nor = [], euv = [], idx = [];
    let from = 0;
    const next = rings.flatMap((q) => { const f0 = from; from += q.length; return q.map((_, i) => f0 + ((i + 1) % q.length)); });
    loc.forEach((a, i) => {
      const m = next[i], b = loc[m];
      if (i < poly.length && fold(poly[i], poly[m])) return;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-6) return;
      const c = pos.length / 3;
      pos.push(a[0], a[1], 0, b[0], b[1], 0, b[0], b[1], -t, a[0], a[1], -t);
      for (let q = 0; q < 4; q++) nor.push(dy / len, -dx / len, 0);
      euv.push(...uv[i], ...uv[m], ...uv[m], ...uv[i]);
      idx.push(c, c + 2, c + 1, c, c + 3, c + 2);
    });
    if (idx.length) put(geo(pos, nor, euv, idx), edgeMat, obj);
    g.add(obj);
    return obj;
  };

  // 折角。從外側表面上的 o 出發，往 d 延伸，朝內（-n）轉 phi（負值 = 往外翻）；紙的中層長度固定，折角改變時不會伸縮。
  // a = 折線方向；from / to = 折角兩端沿 a 的範圍；uvAt(s, q) = 弧上 s（0–1）、折線方向 q 處的展開圖座標
  // 回傳折角另一端的 { o, d, n }
  const len = (Math.PI / 2) * t; // 折 90° 時外側半徑 = 1.5 倍紙厚、內側 = 0.5 倍
  const bend = (o, d, n, a, phi, from, to, uvAt, { lim, caps = mats.edge } = {}) => {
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
        for (const key of ['out', 'inn']) { const v = R[key].clone().addScaledVector(a, R.q[e]); pos.push(v.x, v.y, v.z); nor.push(a.x * sgn, a.y * sgn, a.z * sgn); uv.push(...uvOut(...uvAt(R.s, R.q[e]), lim)); }
        if (!i) return;
        const w = [c - 2, c, c + 1, c - 2, c + 1, c - 1];
        idx.push(...((e === 1) === flip ? w.reverse() : w));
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
  // ---- 以展開圖座標折紙 ----
  // 面的座標系 { at, o, ex, ey, n }：展開圖上的 at 對應空間中的 o，展開圖的 +x、+y 對應 ex、ey，n 是外側法線
  const R = 1.5 * t;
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
    return flat(pts, f.at, f.o, { r: f.ex, u: neg3(f.ey), n: f.n }, { ...opts, fold: (a, b) => lines.some((l) => at(l, a) && at(l, b)) });
  };
  // 沿折線折 phi（正 = 往內側折）；from / to：折線兩側的半寬。回傳折過去那一面的座標系
  const crease = (f, l, phi, from, to, opts) => {
    const a2 = [-l.d[1], l.d[0]], D = vec(f, l.d), A = vec(f, a2), s0 = shift(l);
    const o = f.o.clone().add(vec(f, [l.p[0] - l.d[0] * s0 - f.at[0], l.p[1] - l.d[1] * s0 - f.at[1]]));
    const T = (s) => (s < 0.5 ? -s0 * (1 - 2 * s) : R * (2 * s - 1));
    const h = bend(o, D, f.n, A, phi, [-from, from], [-to, to], (s, q) => [l.p[0] + a2[0] * q + l.d[0] * T(s), l.p[1] + a2[1] * q + l.d[1] * T(s)], { caps: mats.out, ...opts });
    const ax = (i) => h.d.clone().multiplyScalar(l.d[i]).addScaledVector(A, a2[i]);
    return { at: [l.p[0] + l.d[0] * R, l.p[1] + l.d[1] * R], o: h.o, ex: ax(0), ey: ax(1), n: h.n };
  };
  return { flat, bend, plug, panel, crease, R };
}

// 直筒盒共用：盒身相同，上下結構依刀模的 kind 決定
function buildCarton(k) {
  const { d, t, mats } = k;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const g = new THREE.Group();
  const { flat, bend, plug, panel, crease, R } = cartonSheet(k, g);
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
  // 扣底由外到內：公扣、兩側底翼、母扣。糊底：正底片、背底片、底翼
  const lvB = { tuck: { front: 0, back: null, side: 1 }, snap: { front: 0, back: 2, side: 1 }, auto: { front: 0, back: 1, side: 2 }, flaps: { front: 0, back: 0, side: 1 } }[base];
  const snap = base === 'snap';
  const inn = (l) => (l === null ? 0.05 : l === 'flat' ? 0 : l * low + R);
  const top = {}, bot = {};
  for (const id of ['front', 'back', 'side']) { top[id] = yBody + inn(lvT[id]); bot[id] = yBot - inn(lvB[id]); }
  const body = (id, x0, x1, y0, y1, f, o, edges, opts) => flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [x0, yBody + hB], o, f, {
    // 露出紙邊的只有 edges 列出的那幾邊
    fold: (a, b) => !edges.some((e) => (e === 'top' && a[1] === y0 && b[1] === y0) || (e === 'bottom' && a[1] === y1 && b[1] === y1) || (e === 'right' && a[0] === x1 && b[0] === x1)),
    ...opts,
  });
  const x0 = -L / 2 + R, x1 = L / 2 - R, bx = L / 2 - seam - R; // bx：背面在接合處那一側的起點
  body('front', xF + R, xS - R, top.front, bot.front, F, V(x0, 0, W), lvT.front === null ? ['top'] : [], lvT.front === null ? { lim: { y0: yBody } } : {});
  // 接合處露出的紙邊用側面的印刷色，從背面看才不會多一條白線
  body('side', xS + R, xS + W - gap, top.side, bot.side, S, V(L / 2, 0, W - R), ['top', 'bottom', 'right'], { lim: { x1: xS + W }, edgeMat: mats.out });
  body('back', xB + seam + R, xS2 - R, top.back, bot.back, B, V(bx, 0, 0), lvB.back === null ? ['bottom'] : [], lvB.back === null ? { lim: { y1: yBot } } : {});
  body('side2', xS2 + R, xF - R, top.side, bot.side, S2, V(-L / 2, 0, R), ['top', 'bottom']);
  // 直的三個折角：兩端高度不同（側面較短），上下緣順著斜過去
  const span = (id) => [yy(bot[id]), yy(top[id])];
  const corner = (o, dir, n, a, b, xFold) => bend(o, dir, n, Y, Math.PI / 2, span(a), span(b), (s, q) => [xFold - R + 2 * R * s, yBody + hB - q], { caps: mats.out });
  corner(V(x1, 0, W), X, Z, 'front', 'side', xS);
  corner(V(x0, 0, 0), neg(X), neg(Z), 'back', 'side', xS2);
  corner(V(-L / 2, 0, W - R), Z, neg(X), 'side', 'front', xF);
  for (const e of [1, -1]) for (const [sx, z] of [[1, R], [1, W - R], [-1, R], [-1, W - R]]) {
    const lv = e > 0 ? lvT : lvB, lower = low * Math.max(lv.side, +(z === R ? lv.back : lv.front) || 0); // 取這個角最低的折線
    plug(V(sx * (L / 2 - R), e * (hB - lower - R / 2 - 0.05), z), R * 0.97, R + 0.1, (sx > 0 ? xS : xS2) + W / 2, e > 0 ? top.side + 0.5 : bot.side - 0.5);
  }
  // 膠邊：從背面邊緣折進來，貼在側面的內側
  const gh = hB - 2 * t - R - 0.4, gy = (q) => Math.max(-gh, Math.min(gh, q));
  const gl = bend(V(bx, 0, 0), X, neg(Z), Y, Math.PI / 2, span('back'), [-gh, gh], (s, q) => [xB + seam + R - 2 * R * s, yBody + hB - q], { caps: null });
  const gx = xB + seam - R;
  flat([[gx, yBody + hB - gh], [0, yBody + G * 0.6], [0, yBot - G * 0.6], [gx, yBody + hB + gh]].map(([x, y]) => [x, yBody + hB - gy(yy(y))]),
    [gx, yBody + hB], gl.o, { r: neg(Z), u: Y, n: X }, { fold: (a, b) => a[0] === gx && b[0] === gx });

  // 蓋子 + 插舌。e = 1 上蓋、-1 下蓋；back：接在背面還是正面
  const inset = 0.15; // 蓋子兩側各縮一點
  // 折線比刀模低 dn 的折角：弧長不夠涵蓋整段，前半收進平面、後半放折片，兩片的顏色才會剛好在稜線上交接
  const turn = (yFold, e, dn, s) => yFold + e * (s < 0.5 ? (dn + R) * (1 - 2 * s) : -R * (2 * s - 1));
  const reach = W - t - 0.1; // 蓋子前緣（插舌的外側表面）停在對面那片的內側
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
  const tab = (on, id, e, phi, inset, more = []) => {
    const q = sheets[on], p = P(id), lv = (e > 0 ? lvT : lvB)[on === 'side2' ? 'side' : on];
    const line = { p: [q.x + q.w / 2, e > 0 ? yBody : yBot], d: [0, -e], dn: lv * low };
    const lim = { x0: q.x, x1: q.x + q.w }, half = q.w / 2 - inset;
    const f = crease(q.f, line, phi, Math.min(half, q.w / 2 - (q.w === L ? R : 0)), half, { lim });
    const clampX = ([x, y]) => [clamp(x, q.x + inset, q.x + q.w - inset), y];
    panel(p.poly.map(clampX), f, [{ ...line, d: [0, e], dn: 0 }, ...more], { lim: { ...lim, ...(more.length ? {} : e > 0 ? { y0: p.y } : { y1: p.y + p.h }) }, slots: p.slots });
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
      // 吊掛片：背面直接往上延伸，頂端往前對折 180° 貼成雙層
      const p1 = P('hang1'), p2 = P('hang2'), cx = xB + L / 2, line = { p: [cx, p1.y], d: [0, -1] }, m = 0.15;
      const lim = { x0: xB, x1: xB + L }, poly = [[xB + m, yBody], [xB + L - m, yBody], [xB + L - m, p1.y], [xB + m, p1.y]];
      const f = sheets.back.f;
      panel(poly, f, [line, { p: [cx, yBody + R], d: [0, 1] }], { lim, slots: p1.slots });
      const f2 = crease(f, line, Math.PI, L / 2 - m, L / 2 - 1, { lim, caps: mats.edge });
      panel(p2.poly.map(([x, y]) => [clamp(x, xB + 1, xB + L - 1), y]), f2, [{ ...line, d: [0, 1] }], { lim: { ...lim, y0: p2.y }, slots: p2.slots });
    }
  } else if (head === 'flaps') {
    // 正背兩片先掀開，過了垂直之後兩側才往外翻
    const a = Q - 2.25 * Math.min(1, k.open / 0.65), b = Q - 1.95 * smooth(k.open, 0.45, 1);
    tab('front', 'topF', 1, a, 0.75);
    tab('back', 'topB', 1, a, 0.75);
    tab('side', 'topS', 1, b, Math.max(1, wall));
    tab('side2', 'topS2', 1, b, Math.max(1, wall));
  } else {
    // 屋頂的角度由刀模長度反推，讓兩片提把剛好在盒子中央相貼
    const A = gableParts(L, W), len = (Math.PI / 2) * t, s = A.roof - 2 * R, goal = W / 2 - t - 0.02;
    let lo = 0.02, hi = 1.5;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if ((2 * len * (1 - Math.cos(m))) / m + s * Math.sin(m) < goal) lo = m; else hi = m; }
    // 打開：兩側耳片先鬆開往外倒，屋頂才往上張開
    const u1 = smooth(k.open, 0, 0.4), u2 = smooth(k.open, 0.35, 1);
    const roof = lo * (1 - u2) - 0.2 * u2, hand = -lo * (1 - u2), ear = A.lean * (1 - u1) - 0.45 * u1;
    for (const [on, id, x] of [['front', 'F', xF], ['back', 'B', xB]]) {
      const line = { p: [x + L / 2, yBody - A.roof], d: [0, -1], half: L / 2 - A.ridge }, p = P(`hand${id}`);
      const f = tab(on, `roof${id}`, 1, roof, 0.15, [line]);
      const f2 = crease(f, line, hand, line.half, line.half, { lim: { x0: x, x1: x + L }, caps: mats.edge });
      // 提把：折線那一段退到折角起點，兩端凸出的部分是裁切邊
      const poly = [[x + A.ridge, line.p[1]], ...p.poly.filter(([, y]) => y < line.p[1] - 1e-6), [x + L - A.ridge, line.p[1]]];
      const lift = poly.flatMap((q, i) => (i === 0 ? [q, [x + A.out, line.p[1] - R - 0.01]] : i === poly.length - 1 ? [[x + L - A.out, line.p[1] - R - 0.01], q] : [q]));
      panel(lift, f2, [{ ...line, d: [0, 1] }], { slots: p.slots });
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
    const auto = base === 'auto';
    tab('front', 'botF', -1, Q, auto ? 0.15 : 0.75);
    tab('back', 'botB', -1, Q, auto ? wall : 0.75);
    tab('side', 'botS', -1, Q, Math.max(1, wall));
    tab('side2', 'botS2', -1, Q, Math.max(1, wall));
  }
  if (!stand) return g;
  // 站立：底部貼桌面、正面朝鏡頭（物件座標 +Z 朝上、-Y 朝向觀看者）
  const root = new THREE.Group();
  g.rotation.x = Math.PI / 2;
  root.add(g);
  return root;
}

/* ---------- 盤式盒：飛機盒、天地盒 ---------- */

// 底板在中央，四面牆往上折。左右是雙層牆：外牆 → 頂端窄邊（RIM）→ 內牆，內牆的卡榫插進底板的長孔，
// 正背兩面牆的角片夾在雙層牆中間，不用膠就能成型。
// 展開圖上方是正面牆、下方是背面牆，上蓋接在背面牆下方：這樣上蓋與外牆的圖稿都是正的，不必倒著排
const RIM = 3; // 頂端窄邊的寬度，要容得下外牆、角片、內牆三層紙
const LEAF = RIM + 0.4; // 盒內折片（上蓋、內折片）兩側各縮多少，避開雙層牆

// 一個盤的部件。(ox, oy)：底板左上角；double：正背兩面也往內對折成雙層；
// lock：內牆用卡榫插進底板的長孔（天地盒的上蓋不開孔，頂面才完整，內牆以膠或雙面膠固定）；roles：底板、正背牆、左右牆的範例圖稿
function trayPieces(L, W, H, ox, oy, { pre = '', group, double, lock = true, roles: [rBase, rWall, rSide], names }) {
  const FL = Math.min(H * 1.1, W * 0.42), inner = H - 1, tabs = Math.min(W * 0.18, 26);
  const out = [], folds = [];
  const piece = (id, role, name, x, y, w, h, poly, slots) => out.push({ id: pre + id, role, name, inName: `${name}（內側）`, inRole: 'blank', x, y, w, h, ...(group ? { group } : {}), ...(poly ? { poly } : {}), ...(slots ? { slots } : {}) });
  const line = (x1, y1, x2, y2) => folds.push({ x1, y1, x2, y2 });
  const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const x1 = ox + L, y1 = oy + W, tabY = [0.27, 0.73].map((q) => oy + W * q);
  // 內牆卡榫的長孔
  const holes = [ox + RIM - 1.2, x1 - RIM - 0.2].flatMap((x) => tabY.map((y) => rect(x, y - tabs / 2 - 0.4, 1.4, tabs + 0.8)));
  piece('base', rBase, names[0], ox, oy, L, W, null, lock ? holes : null);
  for (const [id, name, yf, e] of [['wallF', names[1], oy, -1], ['wallB', names[2], y1, 1]]) {
    const Y = (v) => yf + e * v, top = Math.min(Y(0), Y(H));
    piece(id, rWall, name, ox, top, L, H);
    line(ox, yf, x1, yf);
    // 角片：上下各縮一點，折進雙層牆中間
    for (const [sd, xf, dx] of [['L', ox, -1], ['R', x1, 1]]) {
      const pts = [[0, 1], [FL * 0.92, 2.5], [FL, 2.5 + FL * 0.08], [FL, H - 4], [FL * 0.92, H - 2.5], [0, H - 2]];
      piece(id + sd, rSide, '角片', Math.min(xf, xf + dx * FL), top, FL, H, pts.map(([q, v]) => [xf + dx * q, Y(v)]));
      line(xf, Y(0), xf, Y(H));
    }
    if (double) {
      piece(id + 'In', rWall, '內折片', ox, Math.min(Y(H), Y(H + inner)), L, inner, [[LEAF, H], [LEAF, H + inner], [L - LEAF, H + inner], [L - LEAF, H]].map(([q, v]) => [ox + q, Y(v)]));
      line(ox + LEAF, Y(H), x1 - LEAF, Y(H));
    }
  }
  for (const [sd, xf, dx] of [['L', ox, -1], ['R', x1, 1]]) {
    const X = (v) => xf + dx * v, box = (a, b) => [Math.min(X(a), X(b)), b - a];
    const [wx] = box(0, H), [rx] = box(H, H + RIM), [ix] = box(H + RIM, H + RIM + inner + +lock);
    piece('side' + sd, rSide, sd === 'L' ? names[3] : names[4], wx, oy, H, W);
    piece('rim' + sd, rSide, '窄邊', rx, oy, RIM, W, rect(rx, oy + 1.2, RIM, W - 2.4));
    const e = H + RIM, m = 1.6, pts = [[e, oy + m], [e + inner, oy + m]];
    if (lock) for (const y of tabY) pts.push([e + inner, y - tabs / 2], [e + inner + 1, y - tabs / 2], [e + inner + 1, y + tabs / 2], [e + inner, y + tabs / 2]);
    pts.push([e + inner, y1 - m], [e, y1 - m]);
    piece('in' + sd, rSide, '內牆', ix, oy, inner + +lock, W, pts.map(([v, y]) => [X(v), y]));
    line(xf, oy, xf, y1); line(X(H), oy, X(H), y1); line(X(e), oy + m, X(e), y1 - m);
  }
  return { pieces: out, folds, FL };
}

// 折出一個盤：底板朝下（z = 0），四面牆往上。回傳背面牆的座標系（飛機盒的上蓋接在這裡）
function buildTray(k, g, { pre = '', double, hinge }) {
  const { t } = k, { panel, crease, R } = cartonSheet(k, g);
  const P = (id) => k.piece(pre + id), Q = Math.PI / 2, low = t + 0.06;
  const b = P('base'), L = b.w, W = b.h, H = P('wallF').h, cx = b.x + L / 2, cy = b.y + W / 2, FL = P('wallFL').w;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const root = { at: [cx, cy], o: V(0, 0, 0), ex: V(1, 0, 0), ey: V(0, 1, 0), n: V(0, 0, -1) };
  const box = (p) => p.poly || [[p.x, p.y], [p.x + p.w, p.y], [p.x + p.w, p.y + p.h], [p.x, p.y + p.h]];
  const back = (l) => ({ ...l, d: [-l.d[0], -l.d[1]], dn: 0 }); // 同一條折線，從折過去的那一片看
  const N = { p: [cx, b.y], d: [0, -1] }, S = { p: [cx, b.y + W], d: [0, 1] }, E = { p: [b.x + L, cy], d: [1, 0] }, O = { p: [b.x, cy], d: [-1, 0] };
  panel(box(b), root, [N, S, E, O], { slots: b.slots });
  let hingeFrame = null;
  for (const [id, line, e] of [['wallF', N, -1], ['wallB', S, 1]]) {
    const p = P(id), lim = { x0: p.x, x1: p.x + p.w }, yT = line.p[1] + e * H;
    const f = crease(root, line, Q, L / 2 - R, L / 2 - low - R, { lim });
    const lines = [back(line)];
    // 頂端：對折的內折片或上蓋只佔中段，兩端是裁切邊
    const leaf = double || (hinge && e > 0) ? { p: [cx, yT], d: [0, e], half: L / 2 - LEAF } : null;
    for (const dx of [-1, 1]) lines.push({ p: [cx + (dx * L) / 2, line.p[1] + (e * H) / 2], d: [dx, 0], dn: low });
    const yc = yT - e * 0.5, a = cx - L / 2 + LEAF, c = cx + L / 2 - LEAF;
    const poly = [[p.x, line.p[1]], [p.x, yc], ...(leaf ? [[a, yc], [a, yT], [c, yT], [c, yc]] : []), [p.x + L, yc], [p.x + L, line.p[1]]];
    panel(poly, f, leaf ? [...lines, leaf] : lines, { lim: e > 0 ? { y1: yT } : { y0: yT } });
    for (const [sd, l] of [['L', lines[1]], ['R', lines[2]]]) {
      const q = P(id + sd), f2 = crease(f, l, Q, H / 2 - R, H / 2 - 2.5, { caps: k.mats.edge });
      panel(q.poly, f2, [back(l)]);
    }
    if (double) {
      const q = P(id + 'In'), h = leaf.half, f3 = crease(f, leaf, Math.PI, h, h, { caps: k.mats.edge });
      panel(q.poly, f3, [back(leaf)]);
    } else if (leaf) hingeFrame = { f, leaf };
  }
  for (const [sd, line] of [['L', O], ['R', E]]) {
    const dx = line.d[0], w = P('side' + sd), rim = P('rim' + sd), q = P('in' + sd);
    const f = crease(root, line, Q, W / 2 - R, W / 2 - 0.05, {});
    const l2 = { p: [line.p[0] + dx * H, cy], d: [dx, 0] }, l3 = { p: [line.p[0] + dx * (H + RIM), cy], d: [dx, 0] };
    panel(box(w), f, [back(line), l2]);
    const f2 = crease(f, l2, Q, W / 2, W / 2 - 1.2, { caps: k.mats.edge });
    panel(box(rim), f2, [back(l2), l3]);
    const f3 = crease(f2, l3, Q, W / 2 - 1.2, W / 2 - 1.6, { caps: k.mats.edge });
    panel(q.poly, f3, [back(l3)]);
  }
  return { L, W, H, FL, cx, hinge: hingeFrame, panel, crease, back, R };
}

// 飛機盒：盤的背面牆接上蓋，上蓋兩側有側翼、前緣有插舌，插舌兩端的耳片折向盒內
function mailerLayout(d) {
  const L = d.w, W = d.d, H = d.h, FL = Math.min(H * 1.1, W * 0.42), sideW = 2 * H + RIM;
  const ox = Math.max(sideW, FL), oy = H;
  const { pieces, folds } = trayPieces(L, W, H, ox, oy, { roles: ['back', 'fill', 'side'], names: ['底板', '正面牆', '背面牆', '左牆', '右牆'] });
  const add = (id, role, name, x, y, w, h, poly) => pieces.push({ id, role, name, inName: `${name}（內側）`, inRole: 'blank', x, y, w, h, ...(poly ? { poly } : {}) });
  const Lw = L - 2 * LEAF, x0 = ox + LEAF, yL = oy + W + H, TH = Math.max(H * 0.85, 8), wd = Math.min(H * 0.8, Lw * 0.45), EL = Math.min(W * 0.24, H * 1.3);
  const w0 = Math.min(4, W * 0.1), w1 = W * 0.7, wc = Math.min(wd * 0.45, (w1 - w0) * 0.35);
  add('lid', 'front', '上蓋', x0, yL, Lw, W);
  add('lidTuck', 'fill', '前插舌', x0, yL + W, Lw, TH);
  folds.push({ x1: x0, y1: yL, x2: x0 + Lw, y2: yL }, { x1: x0, y1: yL + W, x2: x0 + Lw, y2: yL + W });
  for (const [sd, xf, dx] of [['L', x0, -1], ['R', x0 + Lw, 1]]) {
    const at = (pts) => pts.map(([q, v]) => [xf + dx * q, yL + v]), left = (w) => Math.min(xf, xf + dx * w);
    add('wing' + sd, 'side', '側翼', left(wd), yL + w0, wd, w1 - w0, at([[0, w0], [wd, w0 + wc], [wd, w1 - wc], [0, w1]]));
    const rad = Math.min(EL, TH) * 0.6, a = W + 0.8, b = W + TH - 1;
    const arc = Array.from({ length: 13 }, (_, i) => { const q = (Math.PI / 2) * (i / 12); return [EL - rad + rad * Math.sin(q), b - rad + rad * Math.cos(q)]; }).reverse();
    add('ear' + sd, 'fill', '耳片', left(EL), yL + W, EL, TH, at([[0, a], [EL * 0.8, a + 1], [EL, a + EL * 0.2 + 1], ...arc.filter(([, v]) => v > a + EL * 0.2 + 1), [0, b]]));
    folds.push({ x1: xf, y1: yL + w0, x2: xf, y2: yL + w1 }, { x1: xf, y1: yL + W, x2: xf, y2: yL + W + TH });
  }
  return { W: 2 * ox + L, H: yL + W + TH, pieces, folds };
}

const ease = (v, a, b) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

function buildMailer(k) {
  const g = new THREE.Group(), { t } = k, Q = Math.PI / 2;
  const { W, H, hinge, panel, crease, back, R } = buildTray(k, g, { hinge: true });
  const P = (id) => k.piece(id), lid = P('lid'), tk = P('lidTuck'), Lw = lid.w, TH = tk.h, cx = lid.x + Lw / 2;
  // 上蓋往後掀，最開約 110°。插舌離開盒口前保持垂直，之後放鬆；側翼整片與轉動方向平行，掀過 70° 才張開
  const theta = k.open * 1.92, clear = Math.asin(Math.min(1, TH / (W - 2 * R))), e1 = ease(theta, clear, clear + 0.4), e2 = ease(theta, 1.15, 1.8);
  const mix = (a, b, e) => a + (b - a) * e;
  const f = crease(hinge.f, hinge.leaf, Q - theta, Lw / 2, Lw / 2, {});
  const front = { p: [cx, lid.y + W], d: [0, 1], dn: t + 0.1 };
  const wings = ['L', 'R'].map((sd) => { const p = P('wing' + sd), dx = sd === 'L' ? -1 : 1; return { sd, p, l: { p: [cx + (dx * Lw) / 2, p.y + p.h / 2], d: [dx, 0], half: p.h / 2 } }; });
  const x0 = lid.x, x1 = x0 + Lw;
  const withWing = ({ p }, x) => [[x, p.y], [x, p.y + p.h]];
  panel([[x0, lid.y], [x1, lid.y], ...withWing(wings[1], x1), [x1, lid.y + W], [x0, lid.y + W], ...withWing(wings[0], x0).reverse()], f, [back(hinge.leaf), front, ...wings.map((w) => w.l)]);
  for (const { p, l } of wings) {
    const f2 = crease(f, l, mix(Q, 0.55, e2), l.half, l.half, { caps: k.mats.edge });
    panel(p.poly, f2, [back(l)]);
  }
  const f3 = crease(f, front, mix(Q + Math.min(theta, clear), 0.75, e1), Lw / 2, Lw / 2, {});
  const ears = ['L', 'R'].map((sd) => { const p = P('ear' + sd), dx = sd === 'L' ? -1 : 1; return { p, l: { p: [cx + (dx * Lw) / 2, p.y + TH / 2], d: [dx, 0] } }; });
  panel([[x0, tk.y], [x1, tk.y], [x1, tk.y + TH], [x0, tk.y + TH]], f3, [back(front), ...ears.map((e) => e.l)]);
  for (const { p, l } of ears) {
    const f4 = crease(f3, l, mix(Q, 0.6, e1), TH / 2 - R, TH / 2 - R - 0.5, { caps: k.mats.edge });
    panel(p.poly, f4, [back(l)]);
  }
  return g;
}

// 天地盒：上蓋與下盒各是一個四面雙層的盤，上蓋比下盒略大。展開圖左右並排，圖稿可以分開上傳
const LID_DEPTH = { low: (H) => clamp(H * 0.3, 12, H), half: (H) => clamp(H * 0.6, 15, H), full: (H) => H };
function trayBoxLayout(d) {
  const L = d.w, W = d.d, H = d.h, h = Math.round((LID_DEPTH[d.lid] || LID_DEPTH.half)(H) * 2) / 2;
  const L2 = L + 2 * RIM + 1, W2 = W + 5; // 上蓋的內牆要套得過下盒的外牆
  const side = (hh, ww) => Math.max(2 * hh + RIM, Math.min(hh * 1.1, ww * 0.42)), tall = (ww, hh) => ww + 4 * hh - 2;
  const total = Math.max(tall(W2, h), tall(W, H)), a = side(h, W2), b = side(H, W), GAP = 14;
  const lid = trayPieces(L2, W2, h, a, (total - tall(W2, h)) / 2 + 2 * h - 1, { pre: 'lid-', group: 'lid', double: true, lock: false, roles: ['front', 'fill', 'side'], names: ['上蓋', '上蓋後牆', '上蓋前牆', '上蓋左牆', '上蓋右牆'] });
  const xB = 2 * a + L2 + GAP;
  const base = trayPieces(L, W, H, xB + b, (total - tall(W, H)) / 2 + 2 * H - 1, { group: 'base', double: true, roles: ['back', 'fill', 'side'], names: ['底板', '下盒前牆', '下盒後牆', '下盒左牆', '下盒右牆'] });
  return { W: xB + 2 * b + L, H: total, pieces: [...lid.pieces, ...base.pieces], folds: [...lid.folds, ...base.folds], groups: { lid: '上蓋', base: '下盒' } };
}

function buildTrayBox(k) {
  const g = new THREE.Group(), base = new THREE.Group(), shell = new THREE.Group(), lid = new THREE.Group();
  const { W, H } = buildTray(k, base, { double: true });
  const { W: W2, H: h } = buildTray(k, shell, { pre: 'lid-', double: true });
  shell.rotation.x = Math.PI; // 上蓋是倒過來的盤，頂面在 z = 0、開口朝下
  lid.add(shell);
  // 全開：上蓋斜靠在下盒前方。後牆下緣架在下盒前緣、前牆下緣貼桌面；下盒太高時改成靠著前牆
  const steep = (65 * Math.PI) / 180, over = H > W2 * Math.sin(steep), tilt = over ? steep : Math.asin(H / W2);
  const y1 = -W / 2 + (over ? -0.2 : 4) - (W2 / 2) * Math.cos(tilt) - h * Math.sin(tilt), z1 = (W2 / 2) * Math.sin(tilt) + h * Math.cos(tilt);
  // 先往上提到離開下盒，再往前移並傾斜，最後放下
  const z0 = H + k.t + 0.1, lift = h + H * 0.15 + 6, up = ease(k.open, 0, 0.4), go = ease(k.open, 0.35, 0.8), down = ease(k.open, 0.7, 1);
  const high = Math.max(z0 + lift, H + z1 + 4);
  lid.position.set(0, y1 * go, down > 0 ? high + (z1 - high) * down : z0 + lift * up + (high - z0 - lift) * go);
  lid.rotation.x = tilt * go;
  g.add(base, lid);
  return g;
}

export const BOXES = [
  {
    id: 'rte', group: 'box', name: '反插盒', sub: '上下插舌・彩盒',
    dims: { w: 70, h: 120, d: 40, pose: 'lie' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（背面貼桌面）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保養品盒 60 × 40 × 160', 60, 160, 40], ['小方盒 80 × 80 × 80', 80, 80, 80], ['扁盒 120 × 30 × 160', 120, 160, 30], ['香水盒 55 × 55 × 120', 55, 120, 55]],
    layout: carton('tuck', 'tuck'),
    build: buildCarton,
  },
  {
    id: 'snap', group: 'box', name: '上插下扣盒', sub: '上插舌・扣底，承重較好',
    dims: { w: 80, h: 120, d: 60, pose: 'lie' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（看得到扣底）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保健食品盒 70 × 70 × 130', 70, 130, 70], ['茶葉盒 90 × 60 × 150', 90, 150, 60], ['蠟燭盒 90 × 90 × 100', 90, 100, 90], ['馬克杯盒 120 × 90 × 105', 120, 105, 90]],
    layout: carton('tuck', 'snap'),
    build: buildCarton,
  },
  {
    id: 'auto', group: 'box', name: '糊底盒', sub: '自動底・撐開就成型',
    dims: { w: 80, h: 130, d: 60, pose: 'lie' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（看得到底部）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保健食品盒 70 × 70 × 130', 70, 130, 70], ['酒盒 90 × 90 × 300', 90, 300, 90], ['蠟燭盒 90 × 90 × 100', 90, 100, 90], ['禮品盒 120 × 80 × 160', 120, 160, 80]],
    layout: carton('tuck', 'auto'),
    build: buildCarton,
  },
  {
    id: 'hang', group: 'box', name: '吊盒', sub: '背面吊掛片・扣底',
    dims: { w: 80, h: 120, d: 35, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（背面貼桌面）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['3C 配件盒 80 × 30 × 120', 80, 120, 30], ['牙刷盒 60 × 25 × 180', 60, 180, 25], ['小物盒 60 × 40 × 80', 60, 80, 40], ['文具盒 100 × 30 × 150', 100, 150, 30]],
    layout: carton('hang', 'snap'),
    build: buildCarton,
  },
  {
    id: 'gable', group: 'box', name: '手提盒', sub: '上方提把・扣底',
    dims: { w: 160, h: 90, d: 100, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（背面貼桌面）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['蛋糕盒 160 × 100 × 90', 160, 90, 100], ['餐盒 200 × 120 × 110', 200, 110, 120], ['大禮盒 240 × 140 × 150', 240, 150, 140], ['小點心盒 110 × 75 × 70', 110, 70, 75]],
    layout: carton('gable', 'snap'),
    build: buildCarton,
  },
  {
    id: 'rsc', group: 'box', name: 'A 型盒', sub: '上下四片對開',
    dims: { w: 200, h: 150, d: 150, pose: 'stand' }, fields: ['w', 'd', 'h'], gsm: 450, open: 0.6,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（看得到底部）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['小物流箱 200 × 150 × 150', 200, 150, 150], ['方箱 150 × 150 × 150', 150, 150, 150], ['書籍箱 230 × 160 × 100', 230, 100, 160], ['扁箱 300 × 220 × 80', 300, 80, 220]],
    layout: carton('flaps', 'flaps'),
    build: buildCarton,
  },
  {
    id: 'mailer', group: 'box', name: '飛機盒', sub: '一片成型・電商寄送',
    dims: { w: 220, h: 50, d: 160 }, fields: ['w', 'd', 'h'], gsm: 450, open: 0.85,
    upright: () => true,
    presets: [['飾品盒 120 × 100 × 35', 120, 35, 100], ['服飾盒 300 × 220 × 60', 300, 60, 220], ['Pizza 盒 260 × 260 × 40', 260, 40, 260], ['禮品盒 220 × 160 × 80', 220, 80, 160]],
    layout: mailerLayout,
    build: buildMailer,
  },
  {
    id: 'tray', group: 'box', name: '天地盒', sub: '上蓋＋下盒・雙層牆',
    dims: { w: 180, h: 45, d: 130, lid: 'half' }, fields: ['w', 'd', 'h'], gsm: 400, open: 1,
    options: [{ key: 'lid', label: '上蓋深度', choices: [['low', '淺蓋（約 1/3）'], ['half', '半蓋（約 2/3）'], ['full', '全罩（與下盒同高）']] }],
    upright: () => true,
    presets: [['方形禮盒 150 × 150 × 60', 150, 60, 150], ['襯衫盒 320 × 230 × 50', 320, 50, 230], ['餅乾盒 200 × 200 × 45', 200, 45, 200], ['飾品盒 90 × 90 × 35', 90, 35, 90]],
    layout: trayBoxLayout,
    build: buildTrayBox,
  },
];
