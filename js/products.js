// 品項定義：每個品項 = 一張「展開圖」(layout) + 一個 3D 組裝函式 (build)
// 單位皆為 mm。展開圖座標以「外側、從外面看」為準，原點在左上角。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const BLEED = 3;
export const GSM_OPTIONS = [128, 157, 200, 250, 300, 350, 400, 450, 600];

const DEG = Math.PI / 180;

/* ---------- 展開圖 ---------- */

function spineLayout(w, h, s, names = {}) {
  const n = { back: '封底', spine: '書背', front: '封面', ...names };
  const pieces = [{ id: 'back', role: 'back', name: n.back, inName: n.back + '內側', x: 0, y: 0, w, h }];
  if (s > 0) pieces.push({ id: 'spine', role: 'spine', name: n.spine, inName: n.spine + '內側', x: w, y: 0, w: s, h });
  pieces.push({ id: 'front', role: 'front', name: n.front, inName: n.front + '內側', x: w + s, y: 0, w, h });
  const folds = [{ x1: w, y1: 0, x2: w, y2: h }];
  if (s > 0) folds.push({ x1: w + s, y1: 0, x2: w + s, y2: h });
  return { W: 2 * w + s, H: h, pieces, folds };
}

/* ---------- 3D 共用件 ---------- */

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.max(0, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
  if (r <= 0) {
    s.moveTo(x, y); s.lineTo(x + w, y); s.lineTo(x + w, y + h); s.lineTo(x, y + h); s.closePath();
    return s;
  }
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

// 由外側看的外形點（以片中心為原點、y 朝上）建立 Shape；sx = -1 時左右鏡像
function polyShape(pts, sx) {
  const s = new THREE.Shape();
  const q = sx > 0 ? pts : pts.map(([x, y]) => [-x, y]).reverse();
  q.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

function faceGeometry(shape, w, h, uv) {
  const g = new THREE.ShapeGeometry(shape, 10);
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    // 邊緣保留約 2 個像素，避免取樣混到展開圖上相鄰片（例如封底的淺色）而在折線處出現亮線
    const eu = Math.min(uv.uw * 0.25, 2 / 2048), ev = Math.min(uv.vh * 0.25, 2 / 2048);
    arr[i * 2] = Math.min(Math.max(uv.u0 + (pos.getX(i) / w + 0.5) * uv.uw, uv.u0 + eu), uv.u0 + uv.uw - eu);
    arr[i * 2 + 1] = Math.min(Math.max(uv.v0 + (pos.getY(i) / h + 0.5) * uv.vh, uv.v0 + ev), uv.v0 + uv.vh - ev);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  return g;
}

const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });

// 一片紙板：外側面朝 -Z，內側面朝 +Z，中心在原點
// opts.trim = { left, right }：在展開圖上從片的左/右邊各裁掉多少 mm（貼圖仍對應原位置），用於折角倒圓
export function makePanel(piece, layout, t, mats, radius = 0, opts = {}) {
  const { W, H } = layout;
  const tl = opts.trim?.left || 0, tr = opts.trim?.right || 0;
  const x = piece.x + tl, w = piece.w - tl - tr;
  const { y, h } = piece;
  // 所有切邊稍微倒圓角（紙越薄倒角越小）
  const bs = Math.max(0, Math.min(0.35, t * 0.4, w / 4, h / 4));
  const shape = opts.poly ? polyShape(opts.poly, 1) : roundedRectShape(w, h, radius);
  // 外側面翻轉 180° 後才朝外，所以不規則外形的內側面與紙邊要用左右鏡像的外形，三者才會重合
  const shapeIn = opts.poly ? polyShape(opts.poly, -1) : shape;
  // 印刷面保持完整尺寸蓋住倒角，倒角只出現在紙板側邊，不會在印刷面周圍露出白邊
  const vOut = { u0: x / W, uw: w / W, v0: 1 - (y + h) / H, vh: h / H };
  const vIn = { u0: (W - x - w) / W, uw: w / W, v0: vOut.v0, vh: vOut.vh };
  const g = new THREE.Group();
  const fIn = new THREE.Mesh(faceGeometry(shapeIn, w, h, vIn), mats.in);
  // 印刷面比倒角頂端略高 0.004 mm，避免與倒角同一平面互相閃爍而出現白色虛線
  fIn.position.z = t / 2 + 0.004;
  const fOut = new THREE.Mesh(faceGeometry(shape, w, h, vOut), mats.out);
  fOut.rotation.y = Math.PI;
  fOut.position.z = -t / 2 - 0.004;
  const edge = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shapeIn, bs > 0
      ? { depth: t - 2 * bs, bevelEnabled: true, bevelThickness: bs, bevelSize: bs, bevelOffset: -bs, bevelSegments: 3, curveSegments: 8 }
      : { depth: t, bevelEnabled: false, curveSegments: 8 }),
    [hiddenMat, opts.printedEdge ? mats.out : mats.edge]
  );
  // 紙盒的折角：實際上印刷面是繞過折線連續的，切邊不會露白。
  // 紙邊改用外側材質，取樣該片外緣往內約 2 px 的顏色（與印刷面同一套 UV 對應）
  if (opts.printedEdge) {
    const pos = edge.geometry.attributes.position, uv = edge.geometry.attributes.uv;
    const eu = Math.min(vOut.uw * 0.25, 2 / 2048), ev = Math.min(vOut.vh * 0.25, 2 / 2048);
    for (let i = 0; i < pos.count; i++) {
      // 紙邊用的是左右鏡像的外形（與內側面相同），換回外側印刷面的座標
      const u = vOut.u0 + (-pos.getX(i) / w + 0.5) * vOut.uw, v = vOut.v0 + (pos.getY(i) / h + 0.5) * vOut.vh;
      uv.setXY(i, Math.min(Math.max(u, vOut.u0 + eu), vOut.u0 + vOut.uw - eu), Math.min(Math.max(v, vOut.v0 + ev), vOut.v0 + vOut.vh - ev));
    }
  }
  edge.position.z = -t / 2 + bs;
  // 裁切後網格仍以自身為中心；呼叫端加上 trimShift 即可放回原本片的位置（展開圖右邊 = 本地 -x）
  g.userData.trimShift = (tr - tl) / 2;
  for (const m of [fIn, fOut, edge]) { m.castShadow = true; m.receiveShadow = true; m.position.x = 0; g.add(m); }
  return g;
}

// 書背內側的摺痕：沿兩條折線各一道壓痕（暗線 + 朝書背中間的一道亮邊）
function addSpineCreases(obj, sw, h, th) {
  const creaseTex = matCache.creaseTex ||= (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 4;
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 64, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.35, 'rgba(0,0,0,0.28)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.5)'); gr.addColorStop(0.62, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 4);
    return new THREE.CanvasTexture(c);
  })();
  // 只用固定量的 polygonOffset（units），不用隨斜率放大的 factor：
  // 斜看時 factor 會把摺痕拉到歌本頁面前面，從攤開的歌本上透出兩條白線
  matCache.creaseMat ||= new THREE.MeshBasicMaterial({ map: creaseTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });
  const cw = Math.min(1.6, sw / 3);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(cw, h - 0.6), matCache.creaseMat);
    m.position.set(side * (sw / 2 - cw / 2 - 0.1), 0, th / 2 + 0.01);
    if (side > 0) m.rotation.z = Math.PI;
    obj.add(m);
  }
}

// 內側轉軸的折線外角：以轉軸為圓心、半徑 = 紙厚的圓弧補上，貼圖取展開圖折線上的印刷。
// 圓弧從上一片（展開圖折線左側）的外側開始，掃過折角 ang（度）
function foldArc(k, parent, x, z, ang, t, sheetX, pieceId) {
  if (ang <= 0.5) return;
  const p = k.piece(pieceId), { W, H } = k.layout;
  const a = ang * DEG;
  // 圓弧兩端各多掃 0.12 rad，與面板重疊，避免接縫出現細白虛線
  const ext = 0.12;
  const geo = new THREE.CylinderGeometry(t, t, p.h, 16, 1, true, Math.PI - ext, a + 2 * ext);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (sheetX + (uv.getX(i) - 0.5) * t * (a + 2 * ext)) / W, 1 - (p.y + p.h) / H + uv.getY(i) * (p.h / H));
  const arc = new THREE.Mesh(geo, k.mats.out);
  arc.position.set(x, 0, z);
  arc.castShadow = arc.receiveShadow = true;
  parent.add(arc);
}

// 單一折線的壓痕：在片的內側、靠折線那一邊（side：+1 右、-1 左）加一道由暗漸淡的凹痕
function addFoldCrease(obj, w, h, th, side) {
  const tex = matCache.foldCreaseTex ||= (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 4;
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 64, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.28)');
    gr.addColorStop(0.8, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0.55)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 4);
    return new THREE.CanvasTexture(c);
  })();
  matCache.foldCreaseMat ||= new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 });
  const cw = 1.4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(cw, h - 0.4), matCache.foldCreaseMat);
  m.position.set(side * (w / 2 - cw / 2), 0, th / 2 + 0.01);
  if (side < 0) m.rotation.z = Math.PI; // 暗邊朝向折線
  obj.add(m);
}

// Digipak 紙殼：外側轉軸 + 折角圓弧（半徑 R），外側印刷在圓弧上連續。
// ids 依攤開看內側時由左到右：[front, spine, back]；thick：各片厚度
function digipakShell(k, ids, thick, angles, R) {
  const g = new THREE.Group();
  const P = ids.map((id) => k.piece(id));
  // 每個折線各裁掉 L = R·tan(a/2)，空出來的轉角由圓弧補上
  const L = angles.map((a) => (a > 0.5 ? R * Math.tan((a * DEG) / 2) : 0));
  // L[1]：封底｜書背 折線；L[0]：書背｜封面 折線。trim 的 left/right 以展開圖（外側）為準：[back | spine | front]
  const tFront = { left: L[0] }, tSpine = { left: L[1], right: L[0] }, tBack = { right: L[1] };
  const mk = (i, tr) => { const o = k.mk(ids[i], thick[i], { trim: tr }); return { obj: o.obj, w: o.w, h: o.h, th: thick[i] }; };
  const front = mk(0, tFront), spine = mk(1, tSpine), back = mk(2, tBack);
  // 基底（封底）
  back.obj.position.set(back.obj.userData.trimShift, 0, back.th / 2);
  g.add(back.obj);
  const piv1 = new THREE.Group();
  piv1.position.set(-P[2].w / 2, 0, 0);
  piv1.rotation.y = angles[1] * DEG;
  g.add(piv1);
  spine.obj.position.set(-P[1].w / 2 + spine.obj.userData.trimShift, 0, spine.th / 2);
  piv1.add(spine.obj);
  const piv2 = new THREE.Group();
  piv2.position.set(-P[1].w, 0, 0);
  piv2.rotation.y = angles[0] * DEG;
  piv1.add(piv2);
  front.obj.position.set(-P[0].w / 2 + front.obj.userData.trimShift, 0, front.th / 2);
  piv2.add(front.obj);
  // 圓弧：在上一片的座標系裡，轉軸點 + (L, 0, R) 為圓心
  const fold = (parent, hx, a, Li, sheetX, thParent, thChild, h, pieceY) => {
    if (a < 0.5) return;
    const ar = a * DEG;
    const ext = 0.12; // 與面板重疊，避免接縫出現細白虛線
    const geo = new THREE.CylinderGeometry(R, R, h, 16, 1, true, Math.PI - ext, ar + 2 * ext);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const sx = sheetX - Li + uv.getX(i) * 2 * Li;
      uv.setXY(i, sx / k.layout.W, 1 - (pieceY + h) / k.layout.H + uv.getY(i) * (h / k.layout.H));
    }
    const arc = new THREE.Mesh(geo, k.mats.out);
    arc.position.set(hx + Li, 0, R);
    arc.castShadow = arc.receiveShadow = true;
    parent.add(arc);
    // 上下兩端封口（紙板切面）
    const pts = [];
    for (let j = 0; j <= 16; j++) { const th = Math.PI + (ar * j) / 16; pts.push(new THREE.Vector2(hx + Li + R * Math.sin(th), R + R * Math.cos(th))); }
    const inC = new THREE.Vector2(Math.sin(ar), Math.cos(ar));
    const T2 = pts[pts.length - 1];
    pts.push(new THREE.Vector2(T2.x + inC.x * thChild, T2.y + inC.y * thChild));
    pts.push(new THREE.Vector2(hx + Li, thParent));
    const capGeo = new THREE.ShapeGeometry(new THREE.Shape(pts));
    matCache.capMat ||= new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    matCache.capMat.color.copy(k.mats.edge.color);
    for (const sy of [-1, 1]) {
      const cap = new THREE.Mesh(capGeo, matCache.capMat);
      cap.rotation.x = Math.PI / 2; // 形狀的 (x, y) → 世界 (x, z)
      cap.position.y = (sy * h) / 2;
      parent.add(cap);
    }
  };
  const W1 = P[2].x + P[2].w; // 封底｜書背 折線（展開圖 x）
  const W2 = P[0].x; // 書背｜封面 折線
  fold(g, -P[2].w / 2, angles[1], L[1], W1, back.th, spine.th, P[1].h, P[1].y);
  fold(piv1, -P[1].w, angles[0], L[0], W2, spine.th, front.th, P[0].h, P[0].y);
  addSpineCreases(spine.obj, spine.w, P[1].h, spine.th);
  return { group: g, front, spine, back };
}

function foldChain(items, angles, t) {
  const g = new THREE.Group();
  const base = items[items.length - 1];
  g.add(base.obj);
  let parent = g, edgeX = -base.w / 2, z = t / 2;
  for (let i = items.length - 2; i >= 0; i--) {
    const pivot = new THREE.Group();
    pivot.position.set(edgeX, 0, z);
    pivot.rotation.y = angles[i] * DEG;
    parent.add(pivot);
    const it = items[i];
    it.obj.position.set(-it.w / 2, 0, -t / 2);
    pivot.add(it.obj);
    parent = pivot; edgeX = -it.w; z = 0;
  }
  return g;
}

/* ---------- 唱片 / 光碟 / 托盤 ---------- */

const matCache = {};

function tangentialAnisoTexture() {
  if (matCache.aniso) return matCache.aniso;
  const S = 512, data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x + 0.5) / S - 0.5, dy = (y + 0.5) / S - 0.5;
    const l = Math.hypot(dx, dy) || 1;
    const i = (y * S + x) * 4;
    data[i] = (-dy / l * 0.5 + 0.5) * 255;
    data[i + 1] = (dx / l * 0.5 + 0.5) * 255;
    data[i + 2] = 255; data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.needsUpdate = true;
  return (matCache.aniso = tex);
}

function grooveRoughness(labelFrac) {
  const S = 1024, data = new Uint8Array(S * S * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rings = new Float32Array(512);
  for (let i = 0; i < 512; i++) rings[i] = rnd();
  const gaps = [0.55, 0.66, 0.77, 0.88];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.hypot((x + 0.5) / S - 0.5, (y + 0.5) / S - 0.5) * 2;
    let rough = 0.2;
    if (r > labelFrac + 0.07 && r < 0.975) {
      rough = 0.3 + rings[Math.floor(r * 511)] * 0.12;
      for (const gp of gaps) if (Math.abs(r - gp) < 0.004) rough = 0.1;
    } else if (r > labelFrac && r <= labelFrac + 0.07) rough = 0.14;
    const i = (y * S + x) * 4;
    data[i] = 255; data[i + 1] = rough * 255; data[i + 2] = 0; data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.needsUpdate = true;
  return tex;
}

// 唱片顏色：color 為膠體顏色，clear 為透光程度（彩膠多為半透明）
const VINYL_COLORS = {
  black: { name: '經典黑膠', color: 0x0a0a0b, clear: 0 },
  red: { name: '透明紅', color: 0xc8182a, clear: 0.75 },
  orange: { name: '透明橘', color: 0xe8741c, clear: 0.7 },
  yellow: { name: '透明黃', color: 0xf2c230, clear: 0.7 },
  green: { name: '透明綠', color: 0x2f9a58, clear: 0.75 },
  blue: { name: '透明藍', color: 0x2459c9, clear: 0.75 },
  purple: { name: '透明紫', color: 0x7a3bb8, clear: 0.75 },
  clear: { name: '全透明', color: 0xf2f4f5, clear: 0.95 },
  white: { name: '不透明白', color: 0xeeeeea, clear: 0 },
  marble: { name: '大理石混色', color: 0xffffff, clear: 0, marble: true },
};
const VINYL_CHOICES = Object.entries(VINYL_COLORS).map(([k, v]) => [k, v.name]);
const VINYL_OPTION = { key: 'vinyl', label: '唱片顏色', choices: VINYL_CHOICES, geometryOnly: true };

function marbleTexture() {
  if (matCache.marble) return matCache.marble;
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f1ece2'; ctx.fillRect(0, 0, S, S);
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cols = ['#1d2c4a', '#b8324a', '#e7b64a', '#f1ece2'];
  ctx.globalAlpha = 0.85;
  ctx.filter = 'blur(4px)'; // 色帶邊緣自然暈開
  for (let i = 0; i < 70; i++) { // 從中心旋出的色帶
    ctx.strokeStyle = cols[i % cols.length];
    ctx.lineWidth = 6 + rnd() * 40;
    ctx.beginPath();
    let a = rnd() * Math.PI * 2, r = 60;
    ctx.moveTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
    for (let j = 0; j < 40; j++) { a += 0.12 + rnd() * 0.1; r += 6 + rnd() * 6; ctx.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r); }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (matCache.marble = t);
}

function vinylMaterial(labelFrac, colorKey = 'black') {
  const key = 'vinyl' + labelFrac.toFixed(3) + colorKey;
  if (matCache[key]) return matCache[key];
  const V = VINYL_COLORS[colorKey] || VINYL_COLORS.black;
  const m = new THREE.MeshPhysicalMaterial({
    color: V.color, roughness: 1, roughnessMap: grooveRoughness(labelFrac),
    anisotropy: 0.9, anisotropyMap: tangentialAnisoTexture(),
    clearcoat: 0.4, clearcoatRoughness: 0.25,
  });
  if (V.marble) m.map = marbleTexture();
  if (V.clear > 0) {
    m.transmission = V.clear; m.thickness = 1.5; m.ior = 1.53;
    m.attenuationColor = new THREE.Color(V.color); m.attenuationDistance = 2.5;
    m.userData.noShadow = true;
  }
  return (matCache[key] = m);
}

function makeVinyl(R, labelR, labelTex, colorKey = 'black') {
  const g = new THREE.Group();
  const th = 1.5;
  const mat = vinylMaterial(labelR / R, colorKey);
  const top = new THREE.Mesh(new THREE.CircleGeometry(R, 160), mat);
  top.position.z = th / 2;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(R, 160), mat);
  bottom.rotation.y = Math.PI; bottom.position.z = -th / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(R, R, th, 160, 1, true), mat);
  rim.rotation.x = Math.PI / 2;
  const labMat = new THREE.MeshStandardMaterial({ map: labelTex, roughness: 0.75 });
  const l1 = new THREE.Mesh(new THREE.CircleGeometry(labelR, 96), labMat);
  l1.position.z = th / 2 + 0.03;
  const l2 = new THREE.Mesh(new THREE.CircleGeometry(labelR, 96), labMat);
  l2.rotation.y = Math.PI; l2.position.z = -th / 2 - 0.03;
  for (const m of [top, bottom, rim, l1, l2]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
  return g;
}

// 光碟用的環形面，UV 以 120 mm 對應整張貼圖，所以不同環可以共用同一張印刷圖
function ringGeo(r0, r1) {
  const g = new THREE.RingGeometry(r0, r1, 128, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 120 + 0.5, pos.getY(i) / 120 + 0.5);
  return g;
}

// 光碟中央透明區的環形面：UV 以 Ø36 mm 對應整張貼圖（中央紋路用的細緻法線貼圖）
const HUB_R = 18;
function hubRingGeo(r0, r1) {
  const g = new THREE.RingGeometry(r0, r1, 128, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * HUB_R) + 0.5, pos.getY(i) / (2 * HUB_R) + 0.5);
  return g;
}

// 中央透明塑膠的射出紋路（參考實際光碟）：中孔邊緣倒角、靠近中孔的一圈凸環、
// 整圈細密的同心圓車紋（深淺不一），以及金屬環內側的一道小段差。只用法線表現，不改幾何
function hubTexture() {
  if (matCache.hubTex) return matCache.hubTex;
  const N = 1024, mm = (2 * HUB_R) / N;
  // 先沿半徑算出高度（mm），再由斜率得到法線
  const R = 4096, dr = HUB_R / R, hgt = new Float32Array(R);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const amp = new Float32Array(R);
  for (let i = 0, a = 0.5; i < R; i++) { if (i % 24 === 0) a = 0.35 + rnd() * 0.65; amp[i] = a; }
  const bump = (r, c, w, hgtv) => hgtv * Math.exp(-(((r - c) / w) ** 2));
  for (let i = 0; i < R; i++) {
    const r = i * dr;
    let h = 0;
    h += Math.max(0, 7.9 - r) * 0.25;            // 中孔倒角
    h += bump(r, 8.7, 0.18, 0.05);                // 凸環
    h += r > 10.25 && r < 10.6 ? -0.01 : 0;       // 金屬環內側的小段差
    h += 0.0035 * amp[i] * Math.sin((2 * Math.PI * r) / 0.11); // 細密車紋
    hgt[i] = h;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = (x + 0.5) * mm - HUB_R, py = (y + 0.5) * mm - HUB_R, r = Math.hypot(px, py) || 1e-6;
    const i = Math.min(R - 2, Math.floor(r / dr));
    const slope = (hgt[i + 1] - hgt[Math.max(0, i - 1)]) / (2 * dr) * 3;
    const nx = -slope * px / r, ny = -slope * py / r, l = Math.hypot(nx, ny, 1);
    const j = (y * N + x) * 4;
    data[j] = (nx / l * 0.5 + 0.5) * 255; data[j + 1] = (ny / l * 0.5 + 0.5) * 255; data[j + 2] = (1 / l * 0.5 + 0.5) * 255; data[j + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return (matCache.hubTex = t);
}

// CD 結構（由內到外）：中孔 Ø15 → 印刷面透明圈至 Ø23 → 印刷區 Ø23–116 → 外緣 Ø116–120（銀色反光 + 透明邊）
// 讀取面（背面）：透明圈至 Ø34.6（含堆疊環）→ 反射層
// tex = { map, orm }：印刷色與金屬度／粗糙度（銀底時未印刷處為金屬）
// 鏡面金屬（光碟銀面）只接收一部分反光板的光：反光板是為了讓燙金、局部光出現亮光，
// 但鏡面會把它整片映成純白、失去金屬的層次
export function dimGlint(mat, k = 0.3) {
  mat.onBeforeCompile = (sh) => {
    // onBeforeCompile 時 include 還沒展開，所以換成展開後、改過的片段
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>',
      THREE.ShaderChunk.lights_fragment_begin.replace('rectAreaLight = rectAreaLights[ i ];', `rectAreaLight = rectAreaLights[ i ]; rectAreaLight.color *= ${k.toFixed(2)};`));
  };
  mat.customProgramCacheKey = () => `dimGlint${k}`;
  return mat;
}

function makeCD(tex) {
  const g = new THREE.Group();
  const th = 1.2;
  if (!matCache.cdData) {
    matCache.cdData = new THREE.MeshPhysicalMaterial({
      color: 0xd9dade, metalness: 1, roughness: 0.12,
      iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessRange: [250, 900],
      anisotropy: 0.7, anisotropyMap: tangentialAnisoTexture(),
    });
    dimGlint(matCache.cdData);
    matCache.cdMirror = new THREE.MeshPhysicalMaterial({
      color: 0xe2e3e8, metalness: 1, roughness: 0.07,
      iridescence: 0.9, iridescenceIOR: 1.6, iridescenceThicknessRange: [300, 800],
      anisotropy: 0.6, anisotropyMap: tangentialAnisoTexture(),
    });
    dimGlint(matCache.cdMirror);
    // 印刷區內緣的金屬環（反射層露出的部分）：略帶霧面的鋁
    matCache.cdHubMetal = new THREE.MeshPhysicalMaterial({
      color: 0xd6d8dc, metalness: 1, roughness: 0.24,
      anisotropy: 0.5, anisotropyMap: tangentialAnisoTexture(),
    });
    dimGlint(matCache.cdHubMetal);
  }
  if (!tex.material) {
    tex.material = new THREE.MeshPhysicalMaterial({
      map: tex.map, metalnessMap: tex.orm, roughnessMap: tex.orm, metalness: 1, roughness: 1,
      clearcoat: 0.25, clearcoatRoughness: 0.3,
      anisotropy: 0.4, anisotropyMap: tangentialAnisoTexture(),
    });
    dimGlint(tex.material);
  }
  const add = (m, z, flip) => { if (flip) m.rotation.y = Math.PI; m.position.z = z; g.add(m); return m; };
  add(new THREE.Mesh(ringGeo(11.5, 58), tex.material), th / 2);
  add(new THREE.Mesh(ringGeo(58, 59.5), matCache.cdMirror), th / 2);
  add(new THREE.Mesh(ringGeo(17.3, 59.5), matCache.cdData), -th / 2, true);
  // 印刷區內緣露出一圈約 0.9 mm 的金屬環（Ø21.2–23）
  add(new THREE.Mesh(ringGeo(10.6, 11.5), matCache.cdHubMetal), th / 2 + 0.002);
  // 透明部分：印刷面中央圈（Ø15–21.2）、讀取面中央圈（至 Ø34.6）有射出紋路；外緣
  for (const [r0, r1, z, flip] of [[7.5, 10.6, th / 2, false], [7.5, 17.3, -th / 2, true]]) {
    add(plastic(hubRingGeo(r0, r1), 'clear', 'hub'), z, flip);
  }
  for (const [r0, r1, z, flip] of [[59.5, 60, th / 2, false], [59.5, 60, -th / 2, true]]) {
    add(plastic(ringGeo(r0, r1), 'clear'), z, flip);
  }
  // 中孔內壁
  const hole = plastic(new THREE.CylinderGeometry(7.5, 7.5, th, 96, 1, true), 'clear');
  hole.rotation.x = Math.PI / 2;
  g.add(hole);
  // 堆疊環在讀取面（印刷面從 Ø23 開始，已涵蓋堆疊環的位置）
  const stack = plastic(new THREE.TorusGeometry(16.6, 0.3, 8, 96), 'clear');
  stack.position.z = -th / 2;
  g.add(stack);
  const rim = plastic(new THREE.CylinderGeometry(60, 60, th, 128, 1, true), 'clear');
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  g.traverse((m) => { if (m.isMesh) { m.castShadow = !m.material.userData.noShadow; m.receiveShadow = !m.material.userData.noReceive; } });
  return g;
}

/* ---------- 塑膠件 ---------- */

// 透明塑膠 = 很淡的透明底色 + 一層加法混合的反射殼。
// 不用 transmission，是因為 transmission 物件之間互相看不到（透過上蓋會看不見透明托盤）
function plasticMat(kind) {
  if (matCache['p' + kind]) return matCache['p' + kind];
  let m;
  if (kind === 'clearTint') {
    m = new THREE.MeshStandardMaterial({ color: 0xd6e4df, roughness: 0.1, transparent: true, opacity: 0.045, depthWrite: false });
  } else if (kind === 'clearRefl' || kind === 'clearReflRib' || kind === 'clearReflHub' || kind === 'clearReflWall') {
    m = new THREE.MeshPhysicalMaterial({
      color: 0x000000, roughness: 0.14, specularIntensity: 0.7,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    // 托盤立壁：邊緣亮線加強，讓塑膠厚度看得出來
    addPlasticLook(m, kind === 'clearReflWall' ? 0.16 : 0.08, kind === 'clearReflWall' ? 1.3 : 0.55);
    if (kind === 'clearReflRib') { m.normalMap = ribTexture(); m.normalScale.set(2.6, 2.6); }
    if (kind === 'clearReflHub') { m.normalMap = hubTexture(); m.roughness = 0.2; }
  } else if (kind === 'glass') {
    // 外殼用真正的穿透材質：有折射、厚度吸收（越厚越青綠）
    m = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.035,
      transmission: 1, thickness: 1.3, ior: 1.59, // 聚苯乙烯 PS
      attenuationColor: new THREE.Color(0xc6e6dc), attenuationDistance: 18,
      // 平面反射壓低：多層塑膠均勻反射柔光箱會疊成一片白霧，把亮度留給切邊
      specularIntensity: 0.3,
      // 雙面：背面也會畫進穿透緩衝，疊在一起的透明零件才看得到彼此的厚度與邊線
      side: THREE.DoubleSide,
    });
    addPlasticLook(m, 0.18, 1.6, 5.0);
  } else if (kind === 'glassLid') {
    // 寶麗盒上蓋：柔光箱只在表面形成一道斜向反光帶，其餘區域保持清透（攝影棚實拍的打法）
    m = plasticMat('glass').clone();
    m.side = THREE.FrontSide;
    m.specularIntensity = 0.6;
    addPlasticLook(m, 0.18, 1.6, 5.0, true);
  } else if (kind === 'black') {
    m = new THREE.MeshPhysicalMaterial({ color: 0x0f0f11, roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.4 });
  } else if (kind === 'white') {
    m = new THREE.MeshPhysicalMaterial({ color: 0xeeeeea, roughness: 0.4, clearcoat: 0.25, clearcoatRoughness: 0.3 });
  } else if (kind === 'foam') {
    m = new THREE.MeshStandardMaterial({ color: 0xe4e3dd, roughness: 1 });
  }
  // 透明塑膠幾乎不擋光：不投射主光陰影（否則上蓋下的歌本、底板下的背卡都會整片變暗）。
  // 物件落在桌面上的陰影仍由內容物與接觸陰影形成
  // 穿透材質也不接收陰影：three.js 會把落在塑膠表面的陰影一起乘到「透過塑膠看到的畫面」上，
  // 歌本、背卡的印刷會整片變灰變暗（實測亮度掉約兩成）
  if (kind.startsWith('clear') || kind === 'glass' || kind === 'glassLid') m.userData.noShadow = true;
  if (kind === 'glass' || kind === 'glassLid') m.userData.noReceive = true;
  return (matCache['p' + kind] = m);
}

// 寶麗盒邊框外側的細直條紋（約 0.7 mm 一條）
function ribTexture() {
  if (matCache.rib) return matCache.rib;
  const N = 32, data = new Uint8Array(N * 4 * 4);
  for (let x = 0; x < N; x++) {
    const nx = Math.sin((x / N) * Math.PI * 2) * 0.75;
    const l = Math.hypot(nx, 1);
    for (let y = 0; y < 4; y++) {
      const i = (y * N + x) * 4;
      data[i] = (nx / l * 0.5 + 0.5) * 255; data[i + 1] = 128; data[i + 2] = (1 / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, N, 4);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(160, 1);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (matCache.rib = t);
}

// 透明塑膠的「拍起來像真的」處理：
// 1. 壓低主光的直射高光（多層疊加會變成一大塊亮斑），保留柔光箱的環境反射
// 2. 亮邊：光在塑膠內部反射後從切邊透出，斜看的面（側牆、切邊）會發亮並帶一點青綠
// three.js 的穿透材質會以「雙三次模糊 + 依粗糙度降一階 mipmap」取樣後方畫面，
// 透過上蓋看歌本、透過底板看背卡都會變糊。光滑的 PS 塑膠實際上幾乎不會讓後方影像變模糊，
// 所以粗糙度很低時改成直接取樣最清晰的一層
const SHARP_TRANSMISSION = THREE.ShaderChunk.transmission_pars_fragment.replace(
  'return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );',
  'if ( roughness < 0.08 ) return textureLod( transmissionSamplerMap, fragCoord.xy, 0.0 );\n\t\treturn textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );');

function addPlasticLook(m, directSpec, rim, power = 3.0, band = false) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimStrength = { value: rim };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <transmission_pars_fragment>', SHARP_TRANSMISSION)
      .replace('void main() {', 'uniform float rimStrength;\nvoid main() {')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
	reflectedLight.directSpecular *= ${directSpec.toFixed(3)};${band ? `
	{
		// 斜向反光帶（世界座標，單位 0.1 m）
		float d = ( vWorldPosition.x * 0.8 - vWorldPosition.z * 0.6 + 0.28 ) / 0.2;
		reflectedLight.indirectSpecular *= mix( 0.12, 1.0, exp( - d * d ) );
	}` : ''}`)
      .replace('#include <opaque_fragment>', `{
		float nv = clamp( abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
		float edge = pow( 1.0 - nv, ${power.toFixed(1)} );
		outgoingLight += vec3( 0.80, 0.95, 0.90 ) * edge * rimStrength;
	}
	#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `plastic-${directSpec}-${rim}-${power}-${band}-${!!m.normalMap}-${m.transmission > 0}`;
}

function plastic(geo, kind, rib = false) {
  if (kind === 'glass' || kind === 'glassLid') {
    const m = new THREE.Mesh(geo, plasticMat(kind));
    m.renderOrder = 1;
    return m;
  }
  if (kind !== 'clear') {
    const m = new THREE.Mesh(geo, plasticMat(kind));
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  const g = new THREE.Group();
  const tint = new THREE.Mesh(geo, plasticMat('clearTint'));
  const refl = new THREE.Mesh(geo, plasticMat(rib === 'hub' ? 'clearReflHub' : rib === 'wall' ? 'clearReflWall' : rib ? 'clearReflRib' : 'clearRefl'));
  tint.renderOrder = 2; refl.renderOrder = 3;
  g.add(tint, refl);
  return g;
}

const rbox = (w, h, d, r = 0.5) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));

// 光碟凹槽的外形：120.6 mm 圓 + 左右兩個取碟指扣，並裁在托盤範圍內
// 光碟凹槽：120.6 mm 圓 + 圓周上的取碟圓弧缺口（lobes：角度（度）清單）
// 取碟缺口在托盤四個角的方向（45°、135°…），直徑 30 mm（半徑 15 mm）的半圓，圓心落在光碟槽圓周上
const LOBES = [45, 135, 225, 315], LOBE_R = 15, RECESS_R = 60.6;
function recessPoints(w, h, lobes = LOBES, grow = 0) {
  const R = RECESS_R + grow, notchC = RECESS_R, notchR = LOBE_R + grow;
  // 光碟槽碰到托盤上下緣時被裁平：槽距外緣 1.5 mm，立壁外側（grow）最多長到外框內面，
  // 兩者之間保留 0.6 mm 的壁，外形才不會重疊成零寬度
  const lim = 1.5 - Math.min(grow, 0.6);
  const maxX = w / 2 - lim, maxY = h / 2 - lim;
  const N = 360, pts = [];
  const centers = lobes.map((d) => [Math.cos((d * Math.PI) / 180) * notchC, Math.sin((d * Math.PI) / 180) * notchC]);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const cx = Math.cos(a), cy = Math.sin(a);
    let r = R;
    for (const [bx, by] of centers) { // 射線與缺口圓的最遠交點
      const b = cx * bx + cy * by, c = bx * bx + by * by - notchR * notchR, disc = b * b - c;
      if (disc >= 0) r = Math.max(r, b + Math.sqrt(disc));
    }
    if (Math.abs(cx) > 1e-6) r = Math.min(r, maxX / Math.abs(cx));
    if (Math.abs(cy) > 1e-6) r = Math.min(r, maxY / Math.abs(cy));
    pts.push(new THREE.Vector2(cx * r, cy * r));
  }
  return pts;
}
function recessPath(w, h, lobes = LOBES, grow = 0) {
  return new THREE.Path(recessPoints(w, h, lobes, grow).reverse()); // 順時針，作為洞
}

// 取碟缺口的弧形凹槽：從光碟槽底部以碗狀曲面往外升到平台頂面（不是垂直挖空）
function lobeBowl(deg, zFloor, zTop) {
  const R = RECESS_R, r = LOBE_R;
  const a = (deg * Math.PI) / 180;
  const cx = Math.cos(a) * R, cy = Math.sin(a) * R;
  const span = Math.acos(1 - (r * r) / (2 * R * R)); // 缺口圓與光碟槽圓的交角
  const N = 40, M = 14;
  const pos = [], idx = [];
  const zAt = (x, y) => {
    const d = Math.min(1, Math.hypot(x - cx, y - cy) / r);
    // 平底圓杯：中央約 6 成直徑是平的槽底，外圈斜面升到平台頂面
    const u = Math.max(0, (d - 0.62) / 0.38);
    return zFloor + (zTop - zFloor) * u * u * (3 - 2 * u);
  };
  for (let i = 0; i <= N; i++) {
    const phi = a - span + (2 * span * i) / N;
    const dx = Math.cos(phi), dy = Math.sin(phi);
    const b = dx * cx + dy * cy, disc = b * b - (cx * cx + cy * cy - r * r);
    const reach = Math.max(0, b + Math.sqrt(Math.max(0, disc)) - R);
    for (let j = 0; j <= M; j++) {
      const sR = R + (reach * j) / M;
      const x = dx * sR, y = dy * sR;
      pos.push(x, y, zAt(x, y));
    }
  }
  const row = M + 1;
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const p0 = i * row + j, p1 = p0 + row, p2 = p0 + 1, p3 = p1 + 1;
    idx.push(p0, p1, p2, p2, p1, p3);
  }
  // 靠光碟槽那一側的立面（從槽底到碗面）
  const base = pos.length / 3;
  for (let i = 0; i <= N; i++) {
    const k = i * row;
    pos.push(pos[k * 3], pos[k * 3 + 1], zFloor, pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  }
  for (let i = 0; i < N; i++) {
    const q = base + i * 2;
    idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Digipak 托盤（參考實際透明托盤）：約 0.9 mm 的薄塑膠片吸塑成形 —
// 平台頂面、光碟槽與取碟圓杯的立壁、外框立壁都是薄壁，所以邊緣會看到兩道亮線（壁的內外兩面）。
// 中央：承碟圓台 + 三支帶彈片的卡臂（120° 間隔）+ 中間的 PUSH 按鈕。回傳 {group, discZ, height}
function makeTray(w, h, kind) {
  if (kind === 'clear') kind = 'glass';
  const g = new THREE.Group();
  const H = 5.2, T = 0.9, floor = 0.9;
  // 立壁在斜看時會折射到托盤後方的深色背景，出現鋸齒狀暗紋；透明托盤的立壁改用不折射的透明塑膠（反射殼 + 淡底色），邊緣亮線也更明顯
  const wallKind = kind === 'glass' ? 'clear' : kind;
  const ext = (shape, depth, z, bevel = 0.2, mk = kind) => {
    const m = plastic(new THREE.ExtrudeGeometry(shape, bevel > 0
      ? { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 12 }
      : { depth, bevelEnabled: false, curveSegments: 12 }), mk, mk === 'clear' ? 'wall' : false);
    m.position.z = z + bevel;
    g.add(m);
    return m;
  };
  // 平台頂面（挖掉光碟槽與立壁）
  const top = roundedRectShape(w, h, 2.5);
  top.holes.push(recessPath(w, h, LOBES, T));
  ext(top, T, H - T);
  // 外框立壁
  const rim = roundedRectShape(w, h, 2.5);
  rim.holes.push(roundedRectShape(w - 2 * T, h - 2 * T, 1.6));
  ext(rim, H - T, 0, 0, wallKind);
  // 光碟槽立壁（沿光碟槽與取碟缺口的外形）
  const wall = new THREE.Shape(recessPoints(w, h, LOBES, T));
  wall.holes.push(recessPath(w, h));
  ext(wall, H - floor, floor, 0, wallKind);
  // 光碟槽底
  ext(new THREE.Shape(recessPoints(w, h)), floor, 0, 0);
  // 四個平底取碟圓杯
  for (const deg of LOBES) {
    const bowl = plastic(lobeBowl(deg, floor, H), kind);
    bowl.traverse((o) => { if (o.isMesh && o.material.side !== THREE.DoubleSide) { o.material = o.material.clone(); o.material.side = THREE.DoubleSide; } });
    g.add(bowl);
  }
  // 承碟圓台：光碟中孔周圍略高於槽底的一圈平台（照片中細細的圓形輪廓）
  const hubR = 18.5, hubH = 0.6;
  ext(new THREE.Shape(new THREE.Path().absarc(0, 0, hubR, 0, Math.PI * 2).getPoints(96)), hubH, floor, 0.15);
  const hubTop = floor + hubH;
  // 三支卡臂：方框（外 9 × 10 mm、框寬 1 mm）＋框內往中心微微翹起的彈片
  const armLen = 10, armW = 9, armH = 0.7, armR = 12.4;
  const frame = new THREE.Shape();
  frame.moveTo(-armW / 2, -armLen / 2); frame.lineTo(armW / 2, -armLen / 2); frame.lineTo(armW / 2, armLen / 2); frame.lineTo(-armW / 2, armLen / 2); frame.closePath();
  const slot = new THREE.Path();
  slot.moveTo(-armW / 2 + 1, -armLen / 2 + 1); slot.lineTo(-armW / 2 + 1, armLen / 2 - 1); slot.lineTo(armW / 2 - 1, armLen / 2 - 1); slot.lineTo(armW / 2 - 1, -armLen / 2 + 1); slot.closePath();
  frame.holes.push(slot);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    const arm = new THREE.Group();
    arm.rotation.z = a - Math.PI / 2;
    const f = plastic(new THREE.ExtrudeGeometry(frame, { depth: armH, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.15, bevelOffset: -0.15, bevelSegments: 1 }), kind);
    f.position.set(0, armR, hubTop + 0.15);
    arm.add(f);
    // 彈片：根部接在框的外側，往中心延伸（略低於框頂，不碰到光碟）
    const tabL = armLen - 2.6;
    const tab = plastic(rbox(armW - 2.6, tabL, 0.5, 0.2), kind);
    tab.position.set(0, armR + armLen / 2 - 1 - tabL / 2, hubTop + 0.4);
    arm.add(tab);
    // 卡鉤：在中孔內側（半徑 < 7.5 mm），勾住光碟中孔
    const hook = plastic(rbox(3.6, 1.1, 2.6, 0.35), kind);
    hook.position.set(0, 6.85, hubTop + 1.3);
    arm.add(hook);
    g.add(arm);
  }
  // 中央 PUSH 按鈕：外圈圓環 + 略低的圓頂
  const btnR = 5.6, btnH = 3.4;
  const prof = [[0, hubTop + btnH - 0.5], [btnR - 1.6, hubTop + btnH - 0.6], [btnR - 1.1, hubTop + btnH - 0.2], [btnR - 0.5, hubTop + btnH], [btnR, hubTop + btnH - 0.4], [btnR, hubTop], [btnR + 0.8, hubTop]];
  const btn = plastic(new THREE.LatheGeometry(prof.map(([r, z]) => new THREE.Vector2(r, z)), 64), kind);
  btn.rotation.x = Math.PI / 2;
  g.add(btn);
  // 按鈕上的 PUSH 字樣（透明塑膠上的淺浮雕，只用淡淡的亮字表現）
  matCache.pushMat ||= (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const x = c.getContext('2d');
    x.font = '700 64px Montserrat, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillText('PUSH', 128, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.32, depthWrite: false });
  })();
  const push = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), matCache.pushMat);
  push.position.z = hubTop + btnH - 0.45;
  push.material.userData.noShadow = true;
  push.renderOrder = 4;
  g.add(push);
  // 薄壁在俯視時幾乎側對鏡頭，深度不準，闔上時會從封面透出白點；畫托盤時依斜率把深度往後推
  g.traverse((o) => { if (o.isMesh && o !== push) pushBack(o); });
  return { group: g, discZ: hubTop + armH + 0.3, height: H };
}

// 圓形泡綿：穿過光碟中孔固定
// 泡綿的細小氣孔（凹凸貼圖，可無縫重複）
function foamBump() {
  if (matCache.foamBump) return matCache.foamBump;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, S, S);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S, y = rnd() * S, r = 0.6 + rnd() * rnd() * 3.2, v = Math.floor(40 + rnd() * 60);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return (matCache.foamBump = t);
}

// 圓形泡綿：一般圓柱，穿過光碟中孔固定。color: 'light' | 'dark'
function makeFoamDot(color) {
  const key = 'foam-' + color;
  matCache[key] ||= new THREE.MeshStandardMaterial({
    color: color === 'dark' ? 0x3a3a3d : 0xe6e5df, roughness: 1,
    bumpMap: foamBump(), bumpScale: 0.6,
  });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(7.3, 7.3, 3.2, 48), matCache[key]);
  body.rotation.x = Math.PI / 2; body.position.z = 1.6;
  body.castShadow = true; body.receiveShadow = true;
  g.add(body);
  return { group: g, discZ: 0.05, height: 3.2 };
}

// 圓形凹槽（可偏移圓心），裁在矩形範圍內；用來做寶麗盒托盤的光碟槽
function clippedCirclePath(cx, R, x0, x1, y0, y1, cy = 0) {
  const path = new THREE.Path();
  const N = 256;
  for (let i = 0; i <= N; i++) {
    const a = -(i / N) * Math.PI * 2; // 順時針 = 洞
    const dx = Math.cos(a), dy = Math.sin(a);
    let r = R;
    if (dx > 1e-6) r = Math.min(r, (x1 - cx) / dx);
    if (dx < -1e-6) r = Math.min(r, (x0 - cx) / dx);
    if (dy > 1e-6) r = Math.min(r, (y1 - cy) / dy);
    if (dy < -1e-6) r = Math.min(r, (y0 - cy) / dy);
    const x = cx + dx * r, y = cy + dy * r;
    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
  }
  return path;
}

function box(w, h, d, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/* ---------- 歌本 ---------- */

// 每張內頁（對折一次 = 4 頁）約 0.11 mm 厚，一張 2 頁
const bookletThickness = (pages) => (pages / 2) * 0.11;

// 右翻（書脊在右）時 dir = -1：幾何左右鏡射，但貼圖不鏡射
const bookletDir = (d) => (d.bkBind === 'right' ? -1 : 1);

// 騎馬釘歌本（閉合）：封底外側朝下，封面外側朝上，書脊在左（右翻時在右）
function makeBooklet(k) {
  const tb = 0.18, dir = bookletDir(k.d);
  const T = bookletThickness(k.d.pages);
  const g = new THREE.Group();
  const back = k.mk('bkBack', tb);
  g.add(back.obj);
  const pages = new THREE.Mesh(new RoundedBoxGeometry(back.w - 1.2, back.h - 1, T, 2, Math.min(0.3, T / 2)), k.pageMat);
  pages.position.set(dir * 0.3, 0, tb / 2 + T / 2);
  pages.castShadow = pages.receiveShadow = true;
  g.add(pages);
  const front = k.mk('bkFront', tb);
  front.obj.rotation.y = Math.PI;
  front.obj.position.z = tb + T;
  g.add(front.obj);
  // 書脊的弧形折痕
  // 書脊是封面與封底之間的折線：貼圖取展開圖折線兩側的印刷（下半接封底、上半接封面）
  const r = (T + 2 * tb) / 2;
  const sext = 0.12; // 兩端與封面封底重疊，避免接縫白色虛線
  const sgeo = new THREE.CylinderGeometry(r, r, back.h, 15, 1, true, dir > 0 ? Math.PI - sext : -sext, Math.PI + 2 * sext);
  const bp = k.piece('bkBack'), { W, H } = k.layout;
  // 折線在封底靠封面的那一邊；弧面的 f = 0 端接在展開圖折線的左側那一片
  const foldU = (dir > 0 ? bp.x + bp.w : bp.x) / W, du = ((Math.PI + 2 * sext) * r) / W;
  const eps = 2 / k.texW;
  const suv = sgeo.attributes.uv;
  for (let i = 0; i < suv.count; i++) {
    const f = suv.getX(i);
    let u = foldU + (f - 0.5) * du;
    u = f < 0.5 ? Math.min(u, foldU - eps) : Math.max(u, foldU + eps);
    suv.setXY(i, u, 1 - (bp.y + bp.h) / H + suv.getY(i) * (bp.h / H));
  }
  const spine = new THREE.Mesh(sgeo, k.mats.out);
  spine.position.set((-dir * back.w) / 2, 0, (T + tb) / 2);
  spine.castShadow = true;
  g.add(spine);
  return { group: g, height: T + 2 * tb, w: back.w, h: back.h };
}

// 黏貼式歌本可以翻開（有托盤時歌本在右側內頁、托盤移到左側，翻開時會壓在光碟上）
export const bookletOpens = (d) => d.booklet === 'glued' && d.bkView === 'open';

// 歌本的張數：每張（leaf）= 2 頁，第一張與最後一張是封面、封底
const LEAF_T = 0.11;
export const bookletLeaves = (pages) => Math.max(2, Math.round(pages / 2));
// 攤平時可以停在哪個跨頁：翻過 f 張，看到第 2f 與 2f+1 頁（第 1 頁為封面）
function bookletSpreads(pages) {
  const L = bookletLeaves(pages), mid = Math.floor(L / 2), out = [];
  for (let f = 1; f < L; f++) {
    const tag = f === 1 ? '（封面內頁）' : f === mid && L % 2 === 0 ? '（中頁）' : f === L - 1 ? '（封底內頁）' : '';
    out.push([f, `第 ${2 * f}–${2 * f + 1} 頁${tag}`]);
  }
  return out;
}

// 可以翻頁的歌本：每一張都是獨立的物件，正面（奇數頁）與背面（偶數頁）各有自己的頁面圖稿。
//   at：攤平時停在第幾個跨頁（翻過 at 張）
//   open：翻開多少（0 = 闔上，1 = 攤平在 at 那一頁）
//   fan：翻開途中其他頁面跟著散開的程度（0 = 只有封面在動；途中最開、攤平時收回）
//   maxAngle：每一張最多翻到的角度（弧度；受外盒開合與另一側的光碟限制）
// 頁面圖稿由 k.pageArt(頁碼, 高解析) 提供；只有看得到的頁面才要求圖稿，其餘用素紙
function makeBookletOpen(k, at, open, fan, maxAngle) {
  const tb = 0.18, L = bookletLeaves(k.d.pages), dir = bookletDir(k.d);
  const back0 = k.piece('bkBack');
  const bw = back0.w, bh = back0.h;
  const th = (j) => (j === 0 || j === L - 1 ? tb : LEAF_T);
  const f = THREE.MathUtils.clamp(Math.round(at), 1, L - 1);
  const o = THREE.MathUtils.clamp(open, 0, 1);
  // 散開的程度隨翻開過程先增後減：闔上與攤平時都是 0，所以最後一定停在指定的跨頁
  const spread = THREE.MathUtils.clamp(fan, 0, 1) * Math.sin(Math.PI * o);
  const cover = Math.PI * o, mid = cover / 2, gap = 0.06 * Math.sin(Math.PI * o);
  const ang = Array.from({ length: L }, (_, j) => {
    let a;
    if (j < f) a = THREE.MathUtils.lerp(cover, mid + gap, spread * (f > 1 ? j / (f - 1) : 0)); // 左側：封面到中縫
    else a = THREE.MathUtils.lerp(0, mid - gap, spread * (L - 1 > f ? (L - 1 - j) / (L - 1 - f) : 0)); // 右側：封底到中縫
    return Math.min(a, maxAngle);
  });
  const A = ang.map((a) => a / Math.PI);
  const eps = 0.002;
  // 每張的底面高度：在右疊時由它下面的張數決定，翻到左疊後由它之前的張數決定（最底面在 -tb/2）
  const below = (j) => { let z = -tb / 2; for (let i = j + 1; i < L; i++) z += th(i); return z; };
  const before = (j) => { let z = -tb / 2; for (let i = 0; i < j; i++) z += th(i); return z; };
  // 頁面：書脊側 x = 0，切口側 x = bw。up：朝 +Z（奇數頁）；否則朝 -Z（偶數頁，翻到左邊後朝上）
  const pageFace = (x0, x1, h, z, up, page) => {
    // 右翻時 x 鏡射到另一側，貼圖取跨頁的另一半（正面＝奇數頁在左）
    const pos3 = [dir * x0, -h / 2, z, dir * x1, -h / 2, z, dir * x0, h / 2, z, dir * x1, h / 2, z];
    const u = (x) => (up === dir > 0 ? 0.5 + (x / bw) * 0.5 : 0.5 - (x / bw) * 0.5); // 跨頁的右半／左半
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos3, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([u(x0), 0, u(x1), 0, u(x0), 1, u(x1), 1], 2));
    geo.setIndex(up === dir > 0 ? [0, 1, 2, 2, 1, 3] : [0, 2, 1, 2, 3, 1]);
    geo.computeVertexNormals();
    // 攤平時要展示的跨頁用高解析貼圖，散開途中看到的其他頁面用較低解析度
    const m = new THREE.Mesh(geo, page ? k.pageArt(page, Math.floor(page / 2) === f) : k.plainMat);
    m.receiveShadow = true;
    return m;
  };
  const g = new THREE.Group();
  for (let j = 0; j < L; j++) {
    const a = A[j];
    // 每張在自己的座標裡保持堆疊厚度（below），書脊隨翻開從 0 升到整疊厚度：
    // 角度相同的幾張會沿頁面法線分開，不會重疊閃爍；翻到 0 與 1 時正好是原本的兩疊
    const hinge = new THREE.Group();
    hinge.position.set((-dir * bw) / 2, 0, a * (below(j) + before(j) + th(j)));
    hinge.rotation.y = -dir * Math.PI * a;
    g.add(hinge);
    const pivot = new THREE.Group();
    pivot.position.z = below(j);
    hinge.add(pivot);
    // 看得到的頁面才要求圖稿：正面朝上且上一張已經掀開；背面已翻起且下一張沒有蓋住它
    const rectoSeen = a < 1 - eps && (j === 0 || A[j - 1] > a + eps);
    const versoSeen = a > eps && (j === L - 1 || A[j + 1] < a - eps);
    const recto = j === 0 ? null : 2 * j + 1, verso = j === L - 1 ? null : 2 * j + 2;
    if (j === 0 || j === L - 1) {
      // 封面／封底：外側用展開圖的印刷，內側換成對應頁面
      const cover = k.mk(j === 0 ? 'bkFront' : 'bkBack', tb);
      if (j === 0) cover.obj.rotation.y = Math.PI; // 封面外側朝上
      cover.obj.position.set((dir * bw) / 2, 0, tb / 2);
      cover.obj.children[0].visible = false; // 內側面改用頁面圖稿
      pivot.add(cover.obj);
      if (j === 0) pivot.add(pageFace(0, bw, bh, -0.005, false, versoSeen && verso));
      else pivot.add(pageFace(0, bw, bh, tb + 0.005, true, rectoSeen && recto));
    } else {
      // 內頁：對折的紙在書脊處是連續的，所以從書脊（稍微越過一點，兩邊頁面在中縫重疊）開始；
      // 騎馬釘裝訂後三邊一起裁切，所以內頁與封面同樣大小（只內縮 0.05 mm 避免邊緣重疊閃爍）
      const x0 = -0.15, w = bw - 0.05 - x0, h = bh - 0.1;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, LEAF_T * 0.6), k.pageMat);
      body.position.set(dir * (x0 + w / 2), 0, LEAF_T / 2);
      body.castShadow = body.receiveShadow = true;
      pivot.add(body);
      pivot.add(pageFace(x0, x0 + w, h, LEAF_T - 0.004, true, rectoSeen && recto));
      pivot.add(pageFace(x0, x0 + w, h, 0.004, false, versoSeen && verso));
    }
  }
  // 中縫的陰影：翻開後紙頁在書脊處微微下凹
  const openness = o;
  if (openness > 0.5) {
    matCache.gutterTex ||= (() => {
      const c = document.createElement('canvas'); c.width = 128; c.height = 4;
      const x = c.getContext('2d');
      const gr = x.createLinearGradient(0, 0, 128, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.42, 'rgba(0,0,0,0.16)');
      gr.addColorStop(0.5, 'rgba(0,0,0,0.34)'); gr.addColorStop(0.58, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 4);
      return new THREE.CanvasTexture(c);
    })();
    let top = -tb / 2;
    for (let j = 0; j < L; j++) top += th(j);
    // 左側被托盤架高時，陰影只畫在右頁（否則會露在抬起的左頁底下）
    const lifted = maxAngle < Math.PI - 0.02;
    const gut = new THREE.Mesh(new THREE.PlaneGeometry(lifted ? 7 : 14, bh - 0.4), new THREE.MeshBasicMaterial({ map: matCache.gutterTex, transparent: true, depthWrite: false, opacity: (openness - 0.5) * 2, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -4 }));
    // 只取漸層靠中縫（最深）到外側的那一半；右翻時中縫在平面的右端，取左半段
    if (lifted) { const uv = gut.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, (dir > 0 ? 0.5 : 0) + uv.getX(i) * 0.5); }
    gut.position.set(dir * (-bw / 2 + (lifted ? 3.5 : 0)), 0, top + 0.05);
    g.add(gut);
  }
  return { group: g, height: bookletThickness(k.d.pages) + 2 * tb, w: bw, h: bh };
}

// 口袋：斜口插袋蓋在歌本下半部，兩側與底邊黏在內頁上
function makePocket(k, pw, ph, lift) {
  const s = new THREE.Shape();
  const x0 = -pw / 2, y0 = -ph / 2;
  s.moveTo(x0, y0); s.lineTo(x0 + pw, y0); s.lineTo(x0 + pw, y0 + ph * 0.3); s.lineTo(x0, y0 + ph * 0.46); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: k.t, bevelEnabled: false });
  const m = new THREE.Mesh(geo, k.plainMat);
  m.position.z = lift;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/* ---------- 寶麗盒 ---------- */

// 寶麗盒的共用座標（mm，左側為轉軸）：程式建模版的上蓋轉軸、背卡、光碟與歌本位置都依這份
const JEWEL_MODEL = {
  hinge: [-73.2, 0, 1.0], // 上蓋轉軸：沿 Y 軸
  baseTop: -2.3, // 底板上緣
  spineX: -74.3, // 背卡側標位置（轉軸側內牆）
  disc: [0.85, -1.2, -1.9], // 光碟中心 x、y 與底面 z
  bookletY: -1.5, bookletBottom: 2.85, // 歌本中心與光碟中心對齊，120 mm 歌本剛好蓋住 120 mm 光碟
};

// 程式建模版寶麗盒（不需要外部模型檔）：
// 尺寸量自標準寶麗盒，座標與 JEWEL_MODEL 相同（左側為轉軸）
//   外盒 143.4 × 124 × 10.1 mm
//   底板 1 mm；托盤頂面 z = 0，光碟槽 Ø120.8；上蓋平板 1 mm，上下緣側牆外側有 0.5 mm 間距的直條紋
const JC = {
  x0: -75.4, x1: 68.0, y0: -63.5, y1: 60.5,
  baseZ: [-3.78, -2.78],
  trayX: [-63.2, 65.8], trayY: [-61.5, 58.5], trayTop: 0, trayFloor: [-2.45, -2.0],
  wallY: [[-62.5, -61.5], [58.5, 59.5]], wallTop: 2.0,
  lidZ: [5.3, 6.3], lidWallY: [[-63.5, -62.58], [59.57, 60.5]], lidWallBottom: -1.3,
};

// 側牆外側的直條紋：0.5 mm 一條（寬 len mm 的牆 → 重複 len / 0.5 次）
function ribTextureFor(len) {
  const key = 'rib-' + Math.round(len);
  if (matCache[key]) return matCache[key];
  const t = ribTexture().clone();
  t.repeat.set(len / 0.5, 1);
  // 不做 mipmap：條紋比像素還細，遠看時會像實體條紋一樣閃爍，而不是被平均成平面
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return (matCache[key] = t);
}
function ribGlass(len) {
  const key = 'pglassRib-' + Math.round(len);
  if (matCache[key]) return matCache[key];
  const m = plasticMat('glass').clone();
  m.onBeforeCompile = plasticMat('glass').onBeforeCompile;
  m.normalMap = ribTextureFor(len);
  m.normalScale.set(2.2, 2.2);
  m.customProgramCacheKey = () => 'plastic-rib-glass';
  return (matCache[key] = m);
}

// 以 [x0,x1]×[y0,y1]×[z0,z1] 範圍建立圓角方塊
function slab(x0, x1, y0, y1, z0, z1, kind, r = 0.3) {
  const m = plastic(rbox(x1 - x0, y1 - y0, z1 - z0, r), kind);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return m;
}

function buildJewelProcedural(k) {
  const { t, d, open } = k;
  const M = JEWEL_MODEL;
  const [dx, dy] = M.disc;
  const trayKind = d.tray === 'clear' ? 'glass' : d.tray;
  const g = new THREE.Group();

  // ---- 底板 ----
  g.add(slab(JC.x0 + 0.4, JC.x1, JC.y0, JC.y1, ...JC.baseZ, 'glass', 0.4));

  // ---- 背卡：138 mm，只有轉軸側一條側標 ----
  const card = new THREE.Group();
  const back = k.mk('tback'); card.add(back.obj);
  const pl = new THREE.Group(); pl.position.set(-back.w / 2, 0, t / 2); pl.rotation.y = 90 * DEG;
  const sL = k.mk('spB'); sL.obj.position.set(-sL.w / 2, 0, -t / 2); pl.add(sL.obj); card.add(pl);
  card.position.set(M.spineX + back.w / 2 + t, dy, JC.baseZ[1] + t / 2 + 0.03);
  g.add(card);

  // ---- 托盤 ----
  const tray = new THREE.Group();
  const [tx0, tx1] = JC.trayX, [ty0, ty1] = JC.trayY;
  const body = new THREE.Shape();
  body.moveTo(tx0, ty0); body.lineTo(tx1, ty0); body.lineTo(tx1, ty1); body.lineTo(tx0, ty1); body.closePath();
  body.holes.push(clippedCirclePath(dx, 60.4, tx0 + 1.2, tx1 - 1.2, ty0 + 0.9, ty1 - 0.9, dy));
  const bodyH = JC.trayTop - JC.trayFloor[1];
  const bodyMesh = plastic(new THREE.ExtrudeGeometry(body, { depth: bodyH - 0.25, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 2, curveSegments: 16 }), trayKind);
  bodyMesh.position.z = JC.trayFloor[1];
  tray.add(bodyMesh);
  tray.add(slab(tx0, tx1, ty0, ty1, ...JC.trayFloor, trayKind, 0.2));
  // 上下兩道側牆（中段留出取碟的指扣空間），轉軸端加高成樞紐座
  for (const [wy0, wy1] of JC.wallY) {
    tray.add(slab(-75.0, -22.3, wy0, wy1, JC.baseZ[1], JC.wallTop, trayKind));
    tray.add(slab(24.9, 66.9, wy0, wy1, JC.baseZ[1], JC.wallTop, trayKind));
    tray.add(slab(-22.3, 24.9, wy0, wy1, JC.baseZ[1], -1.0, trayKind));
    tray.add(slab(-75.0, -64.0, wy0, wy1, JC.baseZ[1], 4.6, trayKind));
  }
  // 開口側的擋邊
  tray.add(slab(65.8, 66.9, ty0, ty1, JC.baseZ[1], 4.87, trayKind));
  // 轉軸側的平台（蓋在側標內側）
  tray.add(slab(-74.2, -63.5, -61.0, 58.0, 1.0, 4.08, trayKind));
  // 中央承碟環 + 12 瓣卡榫
  const floorTop = JC.trayFloor[1], discBottom = M.disc[2];
  const ring = plastic(new THREE.LatheGeometry([
    new THREE.Vector2(13.6, 0), new THREE.Vector2(15.3, 0), new THREE.Vector2(15.3, discBottom - floorTop),
    new THREE.Vector2(14.6, discBottom - floorTop + 0.3), new THREE.Vector2(13.6, discBottom - floorTop + 0.2)], 72), trayKind);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(dx, dy, floorTop);
  tray.add(ring);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const low = plastic(rbox(1.1, 6, 1.2, 0.3), trayKind);
    low.position.set(dx + Math.cos(a) * 10.2, dy + Math.sin(a) * 10.2, floorTop + 0.6);
    low.rotation.z = a - Math.PI / 2;
    tray.add(low);
    const tip = plastic(rbox(1.1, 2.6, 3.4, 0.35), trayKind);
    tip.position.set(dx + Math.cos(a) * 6.4, dy + Math.sin(a) * 6.4, floorTop + 1.7);
    tip.rotation.z = a - Math.PI / 2;
    tray.add(tip);
  }
  g.add(tray);

  // ---- 光碟 ----
  const cd = makeCD(k.discTex);
  cd.position.set(dx, dy, discBottom + 0.6);
  g.add(cd);

  // ---- 上蓋：平板 + 上下條紋側牆，轉軸端延伸成樞紐臂；開口側沒有邊框 ----
  const pivot = new THREE.Group();
  pivot.position.set(...M.hinge);
  pivot.rotation.y = -open * 180 * DEG; // 寶麗盒上蓋可以一路打開到攤平
  g.add(pivot);
  const lid = new THREE.Group();
  lid.position.set(-M.hinge[0], -M.hinge[1], -M.hinge[2]);
  pivot.add(lid);
  const lx0 = JC.x0, lx1 = 67.6;
  lid.add(slab(lx0, lx1, JC.y0, JC.y1, ...JC.lidZ, 'glassLid', 0.45));
  for (const [wy0, wy1] of JC.lidWallY) {
    const wall = new THREE.Mesh(rbox(lx1 - lx0, wy1 - wy0, JC.lidZ[0] - JC.lidWallBottom + 0.3, 0.3), ribGlass(lx1 - lx0));
    wall.position.set((lx0 + lx1) / 2, (wy0 + wy1) / 2, (JC.lidWallBottom + JC.lidZ[0] + 0.3) / 2);
    wall.renderOrder = 1;
    lid.add(wall);
    // 樞紐臂往下延伸到軸銷
    lid.add(slab(lx0, lx0 + 3.8, wy0, wy1, -2.7, JC.lidWallBottom + 0.2, 'glass'));
    const pin = plastic(new THREE.CylinderGeometry(1.2, 1.2, 1.4, 20), 'glass');
    const inward = wy0 < 0 ? 1 : -1;
    pin.position.set(M.hinge[0], (inward > 0 ? wy1 : wy0) + inward * 0.7, M.hinge[2]);
    lid.add(pin);
  }
  // 上下緣各兩個半圓卡片（托住歌本）
  for (const cx of [-40.4, 42.6]) for (const [wy0, wy1] of JC.lidWallY) {
    const top = wy0 > 0;
    const half = new THREE.Shape();
    half.absarc(0, 0, 5, top ? Math.PI : 0, top ? Math.PI * 2 : Math.PI, false);
    half.closePath();
    const clip = plastic(new THREE.ExtrudeGeometry(half, { depth: 0.5, bevelEnabled: false, curveSegments: 20 }), 'clear');
    clip.position.set(cx, top ? wy0 : wy1, 2.3);
    lid.add(clip);
  }
  // 開口側的兩片細長卡榫，擋住歌本右緣
  for (const [y0, y1] of [[-47, -26], [26, 46.6]]) lid.add(slab(64.4, 65.5, y0, y1, 4.2, 4.7, 'clear', 0.2));
  const bk = makeBooklet(k);
  bk.group.position.set(dx, M.bookletY, M.bookletBottom);
  lid.add(bk.group);
  return g;
}

/* ---------- 品項 ---------- */

// 紙套（黑膠封套、單曲、CD 紙套）：參考實體模型，是很薄的紙袋——
// 中間因內容物微微鼓起，上下黏合邊與左側對折處收薄，右側為開口。厚度由內容物決定
// 口袋內的空隙（mm）：略大於唱片 / 光碟厚度即可，紙板夠硬不會大幅鼓起
const SLEEVE_GAP = { lp12: 2.1, lp7: 2.0, cd: 1.7 };

// 平滑的低頻雜訊（-1..1），用來做紙面不規則的微小起伏
function wave(x, y, seed) {
  const hsh = (i, j) => { let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 982451653); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hsh(xi, yi), b = hsh(xi + 1, yi), c = hsh(xi, yi + 1), d = hsh(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

const SLEEVE_SEG = 96;

function sleeveGeometry(k, pieceId, S, side, outer) {
  const p = k.piece(pieceId), { W, H } = k.layout;
  const { w, h } = p, t = k.t;
  const seg = SLEEVE_SEG;
  const g = new THREE.PlaneGeometry(w, h, seg, seg);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const rw0 = Math.min(10, Math.max(4, w * 0.03)); // 收薄的範圍
  const seed = side === 'front' ? 11 : 23;
  // 收薄範圍沿著邊緣不規則變化（真實紙袋的黏合邊不會完美等寬）
  const ease = (d, along) => {
    const rw = rw0 * (1 + 0.35 * wave(along / 45, 0.5, seed + 3));
    return Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, d) / rw));
  };
  const sign = side === 'front' ? 1 : -1;
  const eps = 2 / k.texW;
  const u0 = p.x / W, uIn0 = (W - p.x - w) / W, uw = w / W, v0 = 1 - (p.y + h) / H, vh = h / H;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    // 對折邊不再往下收：兩面維持同樣高度直到折線，由整段厚度的半圓弧（sleeveEdges）包起來
    const f = ease(h / 2 - y, x) * ease(y + h / 2, x + 500);
    let z = t / 2 + (S / 2 - t / 2) * f;
    // 紙面的低頻起伏（約 ±0.15 mm）與唱片邊緣壓出的一圈淡淡圓痕
    z += f * (0.12 * wave(x / 55, y / 55, seed) + 0.06 * wave(x / 20, y / 20, seed + 7));
    if (!outer) {
      z = Math.max(0.02, z - t);
      // 內面往內縮 0.8 mm，避免在黏合邊從側面透出白色內頁
      pos.setX(i, x * (w - 1.6) / w);
      pos.setY(i, y * (h - 1.6) / h);
    }
    pos.setZ(i, sign * z);
    // 從外側看：正面 x 向右 = 展開圖向右；背面反過來。內側面用內側展開圖（左右鏡像）
    const lr = (x / w + 0.5), rl = (-x / w + 0.5);
    const onFront = side === 'front';
    let u = outer ? (onFront ? u0 + lr * uw : u0 + rl * uw) : (onFront ? uIn0 + rl * uw : uIn0 + lr * uw);
    // 折線那一側離折線保留 2 個像素，避免取樣混到另一面的顏色
    if (outer) u = onFront ? Math.max(u, u0 + eps) : Math.min(u, u0 + uw - eps);
    uv.setXY(i, u, v0 + (y / h + 0.5) * vh);
  }
  // 面向：正面外側朝 +Z（預設），背面外側與正面內側朝 -Z → 反轉三角形
  if ((side === 'back') === outer) {
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; }
  }
  g.computeVertexNormals();
  return g;
}

// 封口邊（上、下、左）與開口的紙切邊：連接兩面的邊界
function sleeveEdges(geos, w, h, seg, mat, fold) {
  const [fo, fi, bo, bi] = geos.map((g) => g.attributes.position);
  const row = seg + 1, pos = [], idx = [];
  const strip = (A, B, ids) => {
    const base = pos.length / 3;
    for (const i of ids) pos.push(A.getX(i), A.getY(i), A.getZ(i), B.getX(i), B.getY(i), B.getZ(i));
    for (let j = 0; j < ids.length - 1; j++) { const q = base + j * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
  };
  const top = [...Array(row).keys()], bottom = top.map((i) => seg * row + i), left = [...Array(row).keys()].map((j) => j * row);
  const right = left.map((i) => i + seg);
  strip(fo, fi, right); strip(bo, bi, right);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(geo, mat));
  // 上下黏合邊：是印刷紙本身收合的邊，貼圖沿用正面邊緣的印刷，而不是紙色（否則會露出白線）
  // 並在對折處的兩端補上半圓封口，避免圓弧與黏合邊之間出現缺口
  if (fold) {
    const fuvA = geos[0].attributes.uv;
    const sp = [], su = [], si = [];
    const edgeStrip = (ids) => {
      const base = sp.length / 3;
      for (const i of ids) {
        sp.push(fo.getX(i), fo.getY(i), fo.getZ(i), bo.getX(i), bo.getY(i), bo.getZ(i));
        su.push(fuvA.getX(i), fuvA.getY(i), fuvA.getX(i), fuvA.getY(i));
      }
      for (let j = 0; j < ids.length - 1; j++) { const q = base + j * 2; si.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    };
    edgeStrip(top); edgeStrip(bottom);
    const N = 6;
    for (const i of [left[0], left[left.length - 1]]) {
      const ax = fo.getX(i), ay = fo.getY(i), az = fo.getZ(i), bz = bo.getZ(i);
      const cz = (az + bz) / 2, r = Math.abs(az - bz) / 2, sg = Math.sign(az - bz || 1);
      const base = sp.length / 3;
      sp.push(ax, ay, cz); su.push(fold.u, fold.v0 + (ay / h + 0.5) * fold.vh);
      for (let n = 0; n <= N; n++) {
        const th = (Math.PI * n) / N;
        sp.push(ax - Math.sin(th) * r, ay, cz + Math.cos(th) * r * sg);
        su.push(fold.u + (0.5 - n / N) * fold.du, fold.v0 + (ay / h + 0.5) * fold.vh);
      }
      for (let n = 0; n < N; n++) si.push(base, base + 1 + n, base + 2 + n);
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    eg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    eg.setIndex(si);
    eg.computeVertexNormals();
    matCache.sleeveSeal ||= new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    matCache.sleeveSeal.map = fold.mat.map;
    const em = new THREE.Mesh(eg, matCache.sleeveSeal);
    em.castShadow = em.receiveShadow = true;
    grp.add(em);
  } else {
    const g2 = new THREE.BufferGeometry(); pos.length = 0; idx.length = 0;
    for (const ids of [top, bottom]) strip(fo, bo, ids);
    g2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g2.setIndex(idx); g2.computeVertexNormals();
    grp.add(new THREE.Mesh(g2, mat));
  }
  // 左側是印刷紙的對折處：做成半圓弧，貼圖取展開圖折線上的印刷，而不是露出紙的切邊
  if (fold) {
    // 上半圈用正面的印刷、下半圈用背面的印刷，分成兩段不共用頂點；
    // 貼圖座標離折線保留 2 個像素，避免取樣時混到另一面的顏色而在折邊出現一條亮線
    const N = 8, half = N / 2, fp = [], fuv = [], fi2 = [];
    const eps = 2 / (fold.texW || 2048);
    const per = 2 * (half + 1);
    for (const [j, i] of left.entries()) {
      const ax = fo.getX(i), ay = fo.getY(i), az = fo.getZ(i), bz = bo.getZ(i);
      const cz = (az + bz) / 2, r = Math.abs(az - bz) / 2, sg = Math.sign(az - bz || 1);
      const v = fold.v0 + (ay / h + 0.5) * fold.vh;
      for (const part of [0, 1]) for (let m = 0; m <= half; m++) {
        const n = part * half + m;
        const th = (Math.PI * n) / N;
        fp.push(ax - Math.sin(th) * r, ay, cz + Math.cos(th) * r * sg);
        const d = (0.5 - n / N) * fold.du;
        fuv.push(fold.u + (part === 0 ? Math.max(d, eps) : Math.min(d, -eps)), v);
      }
      if (j < left.length - 1) for (const part of [0, 1]) for (let m = 0; m < half; m++) {
        const q = j * per + part * (half + 1) + m, q2 = q + per;
        fi2.push(q, q + 1, q2, q2, q + 1, q2 + 1);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fg.setIndex(fi2);
    fg.computeVertexNormals();
    // 確保弧面朝外（-x）
    if (fg.attributes.normal.getX(half) > 0) {
      for (let i = 0; i < fi2.length; i += 3) { const q = fi2[i + 1]; fi2[i + 1] = fi2[i + 2]; fi2[i + 2] = q; }
      fg.setIndex(fi2);
      fg.computeVertexNormals();
    }
    const fm = new THREE.Mesh(fg, fold.mat);
    fm.castShadow = fm.receiveShadow = true;
    grp.add(fm);
  }
  return grp;
}

// 雙開封套的一半：外側牆（外側圖稿，朝 -Z）+ 內側牆（內側圖稿，朝 +Z）組成的口袋。
// 上下與書背側（pinch：-1 左、+1 右）黏合收薄，另一側為開口；S 為口袋鼓起的總厚度
function pocketHalf(k, pieceId, S, pinch) {
  const p = k.piece(pieceId), { W, H } = k.layout;
  const { w, h } = p, t = k.t, seg = 48, row = seg + 1;
  const rw = Math.min(10, Math.max(4, w * 0.03));
  const ease = (d) => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, d) / rw));
  const u0 = p.x / W, uIn0 = (W - p.x - w) / W, uw = w / W, v0 = 1 - (p.y + h) / H, vh = h / H;
  const bulge = (x, y) => ease(h / 2 - y) * ease(y + h / 2) * ease(w / 2 - pinch * x);
  const wall = (dir, layer) => { // dir: -1 外側牆、+1 內側牆；layer: 0 印刷面、1 口袋內面
    const g = new THREE.PlaneGeometry(w, h, seg, seg);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const z = t / 2 + ((S - t) / 2) * bulge(x, y) - (layer ? t : 0);
      pos.setZ(i, dir * Math.max(0.02, z));
      uv.setXY(i, dir < 0 ? u0 + (0.5 - x / w) * uw : uIn0 + (x / w + 0.5) * uw, v0 + (y / h + 0.5) * vh);
    }
    const faceMinus = (dir < 0) !== !!layer; // 這一面朝 -Z
    if (faceMinus) { const idx = g.index.array; for (let i = 0; i < idx.length; i += 3) { const q = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = q; } }
    g.computeVertexNormals();
    return g;
  };
  const grp = new THREE.Group();
  const geos = [wall(-1, 0), wall(-1, 1), wall(1, 0), wall(1, 1)];
  const mats = [k.mats.out, k.paperMat, k.mats.in, k.paperMat];
  geos.forEach((geo, i) => { const m = new THREE.Mesh(geo, mats[i]); m.castShadow = m.receiveShadow = true; grp.add(m); });
  // 黏合邊（上、下、書背側）連接兩片外牆；開口側兩片牆各自的紙切邊
  const P = geos.map((g) => g.attributes.position), pos = [], idx = [];
  const strip = (A, B, ids) => {
    const base = pos.length / 3;
    for (const i of ids) pos.push(A.getX(i), A.getY(i), A.getZ(i), B.getX(i), B.getY(i), B.getZ(i));
    for (let j = 0; j < ids.length - 1; j++) { const q = base + j * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
  };
  const top = [...Array(row).keys()], bottom = top.map((i) => seg * row + i);
  const leftCol = top.map((j) => j * row), rightCol = leftCol.map((i) => i + seg);
  const closedCol = pinch < 0 ? leftCol : rightCol, openCol = pinch < 0 ? rightCol : leftCol;
  for (const ids of [top, bottom, closedCol]) strip(P[0], P[2], ids);
  strip(P[0], P[1], openCol); strip(P[2], P[3], openCol);
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  eg.setIndex(idx); eg.computeVertexNormals();
  matCache.sleeveEdge ||= new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  matCache.sleeveEdge.color.copy(k.mats.edge.color);
  grp.add(new THREE.Mesh(eg, matCache.sleeveEdge));
  return { obj: grp, w, h };
}

/* ---------- 黑膠內袋 ---------- */

// 內袋會改變展開圖（印刷內袋），所以不是 geometryOnly
const INNER_OPTION = { key: 'inner', label: '內袋', choices: [['none', '不附內袋'], ['plain', '素面白紙內袋'], ['printed', '印刷內袋'], ['clear', '半透明防塵內袋']] };
const INNER_WEAR_OPTION = { key: 'innerWear', label: '內袋狀態', choices: [['used', '輕微使用痕跡'], ['new', '全新']], geometryOnly: true, when: (d) => d.inner !== 'none' };

// 內袋比封套每邊小 3 mm；開口邊中央有半圓指孔
// 內袋比封套每邊小 3 mm；中央有圓孔露出圓標（比圓標小一圈）
const innerSize = (d) => ({ w: d.w - 6, h: d.h - 6, r: d.w > 250 ? 46 : 40 });

// 印刷內袋的展開：B 面 | A 面，中間是封口側的折線；兩面中央各有一個圓孔
function innerPieces(d, y) {
  const { w, h, r } = innerSize(d);
  return {
    W: 2 * w, H: y + h,
    pieces: [
      { id: 'isB', role: 'back', inRole: 'blank', name: '內袋 B 面', inName: '內袋 B 面（內側）', x: 0, y, w, h, group: 'inner', hole: { r } },
      { id: 'isA', role: 'inner', inRole: 'blank', name: '內袋 A 面', inName: '內袋 A 面（內側）', x: w, y, w, h, group: 'inner', hole: { r } },
    ],
    folds: [{ x1: w, y1: y, x2: w, y2: y + h }],
  };
}

// 封套展開圖；選印刷內袋時在下方加上內袋的展開
function withInner(L, d) {
  if (d.inner !== 'printed') return L;
  const I = innerPieces(d, L.H + 12);
  return { W: Math.max(L.W, I.W), H: I.H, pieces: [...L.pieces, ...I.pieces], folds: [...L.folds, ...I.folds], groups: { main: '封套', inner: '內袋' } };
}

// 內袋：兩層薄紙夾住唱片，開口朝 +x（與封套開口同側），封口側與上下兩邊封合。
// 每一面是從中央圓孔放射到外框的網格，可以依位置調整高度：
//   封合的三邊收薄到幾乎貼平（才不會從封套收薄的邊緣穿出），唱片所在的範圍鼓起包住唱片
//   discX：唱片中心相對於內袋中心的位置；sleeveX：內袋抽出的距離（在封套裡的部分被壓平，不顯示使用痕跡）
function makeInnerSleeve(k, discTh, discR, discX, sleeveX) {
  const { d } = k;
  const { w, h, r } = innerSize(d);
  const hole = d.inner === 'clear' ? 0 : r; // 半透明防塵袋沒有圓孔
  const g = new THREE.Group();
  const zMax = discTh / 2 + 0.07, zEdge = 0.05, taper = 12;
  const worn = d.innerWear !== 'new';
  // 露在封套外的程度（封套開口在 x = d.w / 2），往外 6 mm 內漸變
  const outside = (x) => { const t = Math.min(1, Math.max(0, (x + sleeveX - d.w / 2 + 1) / 6)); return t * t * (3 - 2 * t); };
  // 使用痕跡：幾道斜向的軟摺痕（多在角落與開口附近），每面位置不同
  const creases = (seed) => {
    const rnd = mulberry(seed), out = [];
    for (let i = 0; i < 4; i++) {
      const cx = (rnd() < 0.5 ? -1 : 1) * w * (0.28 + rnd() * 0.2), cy = (rnd() < 0.5 ? -1 : 1) * h * (0.25 + rnd() * 0.22);
      const a = rnd() * Math.PI, len = 30 + rnd() * 70;
      out.push({ cx, cy, dx: Math.cos(a), dy: Math.sin(a), len, amp: 0.05 + rnd() * 0.05 });
    }
    return out;
  };
  const zAt = (x, y, seed, cr) => {
    // 到封合邊（上、下、封口側）的距離；開口側不收
    const dist = Math.min(h / 2 - Math.abs(y), x + w / 2);
    const edge = Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, dist) / taper));
    let z = zEdge + (zMax - zEdge) * edge;
    // 唱片範圍（外加 1 mm）完全包住唱片，再往外 6 mm 平順收回
    const rd = Math.hypot(x - discX, y) - discR - 1;
    const cover = rd <= 0 ? 1 : rd >= 6 ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * rd) / 6);
    z = Math.max(z, zEdge + (zMax - zEdge) * cover);
    if (worn) {
      // 紙面的輕微起伏與摺痕，只往外凸，不會壓進唱片
      let bump = 0.03 * (1 + wave(x / 45, y / 45, seed)) + 0.012 * (1 + wave(x / 14, y / 14, seed + 5));
      for (const c of cr) {
        const px = x - c.cx, py = y - c.cy, along = px * c.dx + py * c.dy, off = -px * c.dy + py * c.dx;
        if (Math.abs(along) < c.len / 2) bump += c.amp * Math.exp(-(off * off) / 4.5) * Math.cos((Math.PI * along) / c.len);
      }
      z += bump * Math.max(edge, cover) * outside(x);
    }
    return z;
  };
  // 外框上的點（逆時針），與對應方向上圓孔邊緣的點
  const perSide = 144, rings = 56;
  const rim = [];
  for (let s = 0; s < 4; s++) for (let i = 0; i < perSide; i++) {
    const t = i / perSide;
    rim.push(s === 0 ? [-w / 2 + t * w, -h / 2] : s === 1 ? [w / 2, -h / 2 + t * h] : s === 2 ? [w / 2 - t * w, h / 2] : [-w / 2, h / 2 - t * h]);
  }
  let outMat = k.paperMat, inMat = k.paperMat;
  if (d.inner === 'printed') outMat = k.mats.out;
  else if (d.inner === 'clear') {
    outMat = inMat = matCache.innerClear ||= new THREE.MeshStandardMaterial({ color: 0xf4f3ee, roughness: 0.55, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false });
  }
  const { W, H } = k.layout;
  // A 面朝 +Z、B 面朝 -Z；印刷時 UV 對應到展開圖上的內袋片（B 面從背後看，所以 x 反向）
  const face = (id, up, outer, overlay) => {
    const n = rim.length, pos = [], uv = [], idx = [], col = [];
    const p = d.inner === 'printed' && !overlay ? k.piece(id) : null;
    const seed = up ? 5 : 9, cr = creases(seed);
    for (let i = 0; i < n; i++) {
      const [bx, by] = rim[i], a = Math.atan2(by, bx);
      const hx = hole * Math.cos(a), hy = hole * Math.sin(a);
      for (let j = 0; j <= rings; j++) {
        const f = j / rings, e = f * f * (3 - 2 * f) * 0.35 + f * 0.65; // 外框附近較密
        const x = hx + (bx - hx) * e, y = hy + (by - hy) * e;
        const zz = zAt(x, y, seed, cr) + (overlay ? 0.035 : outer ? 0.02 : -0.02);
        pos.push(x, y, up ? zz : -zz);
        if (overlay) col.push(1, 1, 1, outside(x));
        if (p) uv.push((p.x + p.w / 2 + (up ? x : -x)) / W, 1 - (p.y + p.h / 2 - y) / H);
        else uv.push((up ? x : -x) / w + 0.5, y / h + 0.5);
      }
    }
    // 外側朝外：A 面外側朝 +Z，B 面外側朝 -Z；內側相反
    const flip = up === outer; // 外框逆時針、由內往外：預設的三角形朝 -Z
    for (let i = 0; i < n; i++) {
      const i2 = (i + 1) % n;
      for (let j = 0; j < rings; j++) {
        const a0 = i * (rings + 1) + j, a1 = i2 * (rings + 1) + j;
        if (flip) idx.push(a0, a0 + 1, a1, a1, a0 + 1, a1 + 1); else idx.push(a0, a1, a0 + 1, a1, a1 + 1, a0 + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    if (overlay) {
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      const m = new THREE.Mesh(geo, wearMaterial(w, h, seed, d.inner === 'clear'));
      m.receiveShadow = true;
      return m;
    }
    const m = new THREE.Mesh(geo, outer ? outMat : inMat);
    m.castShadow = d.inner !== 'clear'; m.receiveShadow = true;
    return m;
  };
  g.add(face('isA', true, true), face('isA', true, false), face('isB', false, true), face('isB', false, false));
  if (worn) g.add(face('isA', true, true, true), face('isB', false, true, true));
  g.userData.noBounds = true;
  return g;
}

// 簡單的可重現亂數
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 內袋的使用痕跡（疊在外側的半透明圖層）：邊角磨白、開口處手指的髒污、幾道細刮痕
function wearMaterial(w, h, seed, film) {
  const key = `wear-${w}x${h}-${seed}-${film ? 1 : 0}`;
  if (matCache[key]) return matCache[key];
  const S = 1024, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d'), sx = S / w, sy = S / h, rnd = mulberry(seed * 7919);
  const X = (x) => (x + w / 2) * sx, Y = (y) => (h / 2 - y) * sy;
  // 邊緣與四角磨白
  for (let i = 0; i < 700; i++) {
    const side = Math.floor(rnd() * 4), t = rnd(), inset = Math.pow(rnd(), 3) * 5;
    const [x, y] = side === 0 ? [-w / 2 + t * w, -h / 2 + inset] : side === 1 ? [w / 2 - inset, -h / 2 + t * h] : side === 2 ? [-w / 2 + t * w, h / 2 - inset] : [-w / 2 + inset, -h / 2 + t * h];
    ctx.fillStyle = `rgba(255,255,255,${0.06 + rnd() * 0.14})`;
    ctx.fillRect(X(x), Y(y), (0.6 + rnd() * 2.5) * sx, (0.6 + rnd() * 2.5) * sy);
  }
  for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const gr = ctx.createRadialGradient(X((cx * w) / 2), Y((cy * h) / 2), 0, X((cx * w) / 2), Y((cy * h) / 2), 14 * sx);
    gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, S, S);
  }
  // 開口（+x）處拿取時留下的淡淡髒污
  for (const cy of [h * 0.18, -h * 0.12]) {
    const gr = ctx.createRadialGradient(X(w / 2 - 12), Y(cy), 0, X(w / 2 - 12), Y(cy), 40 * sx);
    gr.addColorStop(0, `rgba(90,75,55,${film ? 0.05 : 0.08})`); gr.addColorStop(1, 'rgba(90,75,55,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, S, S);
  }
  // 細刮痕
  for (let i = 0; i < 14; i++) {
    const x = (rnd() - 0.5) * w * 0.9, y = (rnd() - 0.5) * h * 0.9, a = rnd() * Math.PI, l = 8 + rnd() * 35;
    ctx.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.07})`; ctx.lineWidth = 0.5 * sx;
    ctx.beginPath(); ctx.moveTo(X(x), Y(y)); ctx.lineTo(X(x + Math.cos(a) * l), Y(y + Math.sin(a) * l)); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  // 頂點色的 alpha = 露在封套外的程度，所以收在封套裡的部分完全透明
  return (matCache[key] = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
}

// 唱片抽出：有內袋時先抽出內袋，後段唱片再從內袋口滑出
function placeDisc(k, g, disc, discTh, discR) {
  const { d } = k, out = k.discOut;
  if (!d.inner || d.inner === 'none') { disc.position.set(out * d.w * 0.66, 0, 0); g.add(disc); return; }
  const sx = Math.min(out / 0.6, 1) * d.w * 0.45;
  const rel = Math.max(0, (out - 0.6) / 0.4) * d.w * 0.6;
  const sleeve = makeInnerSleeve(k, discTh, discR, rel, sx);
  sleeve.position.x = sx;
  disc.position.x = sx + rel;
  g.add(sleeve, disc);
}

const albumSleeve = (discKind) => ({
  layout: (d) => withInner(spineLayout(d.w, d.h, 0), d),
  build(k) {
    const { d } = k;
    const S = SLEEVE_GAP[discKind] + 2 * k.t;
    const g = new THREE.Group();
    const geos = [['front', true], ['front', false], ['back', true], ['back', false]].map(([id, outer]) => sleeveGeometry(k, id, S, id, outer));
    const mats = [k.mats.out, k.mats.in, k.mats.out, k.mats.in];
    geos.forEach((geo, i) => { const m = new THREE.Mesh(geo, mats[i]); m.castShadow = m.receiveShadow = true; g.add(m); });
    matCache.sleeveEdge ||= new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    matCache.sleeveEdge.color.copy(k.mats.edge.color);
    const p = k.piece('front');
    const { W, H } = k.layout;
    g.add(sleeveEdges(geos, p.w, p.h, SLEEVE_SEG, matCache.sleeveEdge, {
      mat: k.mats.out, texW: k.texW, u: p.x / W, du: (Math.PI * S) / 2 / W, v0: 1 - (p.y + p.h) / H, vh: p.h / H,
    }));
    const disc = discKind === 'cd' ? makeCD(k.discTex)
      : discKind === 'lp7' ? makeVinyl(87.5, 44, k.labelTex, d.vinyl)
      : makeVinyl(150.5, 50, k.labelTex, d.vinyl);
    disc.userData.noBounds = true;
    placeDisc(k, g, disc, discKind === 'cd' ? 1.2 : 1.5, discKind === 'cd' ? 60 : discKind === 'lp7' ? 87.5 : 150.5);
    return g;
  },
});

// 歌本封面展開（封底 | 封面），放在主展開圖下方
// 左翻：封底 | 封面；右翻：封面 | 封底（外側看）
function bookletPieces(x, y, bw, bh, right = false) {
  return {
    pieces: [
      { id: 'bkBack', role: 'back', name: '歌本封底', inName: '歌本封底內', x: right ? x + bw : x, y, w: bw, h: bh, group: 'booklet' },
      { id: 'bkFront', role: 'front', name: '歌本封面', inName: '歌本封面內', x: right ? x : x + bw, y, w: bw, h: bh, group: 'booklet' },
    ],
    folds: [{ x1: x + bw, y1: y, x2: x + bw, y2: y + bh }],
  };
}

const TRAY_CHOICES = [['clear', '透明塑膠'], ['black', '黑色塑膠'], ['white', '白色塑膠']];
const PAGE_CHOICES = [[4, '4 頁'], [8, '8 頁'], [12, '12 頁'], [16, '16 頁'], [24, '24 頁'], [32, '32 頁']];

// 托盤高度 + 光碟 + 另一片上的歌本，估算合起來需要的書背寬度
// Digipak 封面/封底紙板厚度（mm）
const DIGIPAK_BOARD = 1.0;

// 動畫：把光碟從托盤取出（lift 0 → 1）。先往上拔離卡扣，再往外（遠離書背）滑出托盤片，最後平放在桌面上。
// 以托盤那片的座標計算，假設外盒已經攤平（動畫裡會先完全打開再取出）
function liftDisc(cd, lift, g, trayPanel, spine, d, discZ) {
  g.updateMatrixWorld(true);
  const sp = trayPanel.obj.worldToLocal(spine.obj.getWorldPosition(new THREE.Vector3()));
  const out = sp.x > 0 ? -1 : 1; // 遠離書背的方向
  const sm = (x) => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
  const z0 = discZ + 0.6, rise = 16;
  const zTable = -DIGIPAK_BOARD / 2 + 0.62; // 托盤片攤平時外側貼桌面
  const u = sm((lift - 0.18) / 0.62);
  cd.position.x += out * u * (d.w / 2 + 61 + 6);
  cd.position.z = z0 + rise * sm(lift / 0.25) + (zTable - z0 - rise) * sm((lift - 0.62) / 0.38);
  cd.rotation.y = out * 0.16 * Math.sin(Math.PI * u); // 移動時微微傾斜
}

// 托盤 + 光碟 + 另一片上的歌本 + 兩片紙板，估算合起來需要的書背寬度
export function digipakNeeds(d) {
  const holder = d.tray === 'none' ? 0 : d.tray === 'foam' || d.tray === 'foamDark' ? 3.2 : 5.2;
  const bk = d.booklet === 'none' ? 0 : bookletThickness(d.pages) + 0.36 + (d.booklet === 'pocket' ? 0.4 : 0);
  return Math.ceil((holder + bk + 1.2 + 2 * DIGIPAK_BOARD) * 2) / 2;
}

/* ---------- 紙盒：反插盒、上插下扣盒 ---------- */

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
const rteLayout = (d) => cartonLayout(d, 'tuck');
const snapLayout = (d) => cartonLayout(d, 'snap');
function cartonLayout(d, bottom) {
  const { L, W, H, T, D, g } = boxParts(d);
  const xB = g, xS2 = g + L, xF = g + L + W, xS = g + 2 * L + W;
  const yLid = T, yBody = T + W, yBot = T + W + H;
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
  const arc = (cx, cy, rad, a0, a1) => Array.from({ length: 7 }, (_, i) => { const a = a0 + (a1 - a0) * (i / 6); return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; });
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
  const base = bottom === 'snap' ? [
    piece('lockA', 'fill', '母扣', xB, yBot, L, K.deep, lockA(xB, yBot)),
    piece('lockC2', 'side', '底翼', xS2, yBot, W, K.side, lockC(xS2, yBot, false)),
    piece('lockB', 'fill', '公扣', xF, yBot, L, K.deep, lockB(xF, yBot)),
    piece('lockC1', 'side', '底翼', xS, yBot, W, K.side, lockC(xS, yBot, true)),
  ] : [
    piece('lidBot', 'fill', '下蓋', xF, yBot, L, W),
    piece('tuckBot', 'fill', '下插舌', xF, yBot + W, L, T, tuck(xF, yBot + W, false)),
    piece('dustB1', 'fill', '防塵翼', xS, yBot, W, D, dust(xS, yBot, false, false)),
    piece('dustB2', 'fill', '防塵翼', xS2, yBot, W, D, dust(xS2, yBot, false, true)),
  ];
  const pieces = [
    piece('glue', 'blank', '膠邊', 0, yBody, g, H, glue),
    piece('back', 'back', '背面', xB, yBody, L, H),
    piece('side2', 'spine', '側面', xS2, yBody, W, H),
    piece('front', 'front', '正面', xF, yBody, L, H),
    piece('side', 'spine', '側面', xS, yBody, W, H),
    piece('lidTop', 'fill', '上蓋', xB, yLid, L, W),
    piece('tuckTop', 'fill', '上插舌', xB, 0, L, T, tuck(xB, 0, true)),
    piece('dustT1', 'fill', '防塵翼', xS, yLid + W - D, W, D, dust(xS, yLid + W - D, true, true)),
    piece('dustT2', 'fill', '防塵翼', xS2, yLid + W - D, W, D, dust(xS2, yLid + W - D, true, false)),
    ...base,
  ];
  const v = (x) => ({ x1: x, y1: yBody, x2: x, y2: yBot });
  const hz = (x, w, y) => ({ x1: x, y1: y, x2: x + w, y2: y });
  const folds = [v(xF), v(xS), v(xB), v(xS2),
    hz(xB, L, yBody), hz(xB, L, yLid), hz(xS, W, yBody), hz(xS2, W, yBody),
    hz(xF, L, yBot), hz(xS, W, yBot), hz(xS2, W, yBot), bottom === 'snap' ? hz(xB, L, yBot) : hz(xF, L, yBot + W)];
  return { W: g + 2 * L + 2 * W, H: yBot + (bottom === 'snap' ? K.deep : W + T), pieces, folds };
}

// 內側面幾乎側對鏡頭時深度不準，會從輪廓邊緣透出白色虛線。只在畫這幾片時依斜率把深度往後推
// （共用的內側材質不能整體加：平放攤開的卡片內側會被推到桌面接觸陰影後面）
function pushBack(mesh) {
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
  const flat = (poly, at, o, f, { lim, fold = () => false, edgeMat = mats.edge } = {}) => {
    const loc = poly.map(([x, y]) => [x - at[0], at[1] - y]);
    if (THREE.ShapeUtils.area(loc.map(([x, y]) => new THREE.Vector2(x, y))) < 0) { loc.reverse(); poly = [...poly].reverse(); }
    const tri = THREE.ShapeUtils.triangulateShape(loc.map(([x, y]) => new THREE.Vector2(x, y)), []).flat();
    const obj = new THREE.Group();
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.r, f.u, f.n));
    obj.position.copy(o);
    const uv = poly.map(([x, y]) => uvOut(x, y, lim));
    put(geo(loc.flatMap(([x, y]) => [x, y, 0]), loc.flatMap(() => [0, 0, 1]), uv.flat(), tri), mats.out, obj);
    put(geo(loc.flatMap(([x, y]) => [x, y, -t]), loc.flatMap(() => [0, 0, -1]), uv.flatMap(([a, b]) => [1 - a, b]), [...tri].reverse()), mats.in, obj);
    const pos = [], nor = [], euv = [], idx = [];
    loc.forEach((a, i) => {
      const m = (i + 1) % loc.length, b = loc[m];
      if (fold(poly[i], poly[m])) return;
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
  return { flat, bend, plug, R: 1.5 * t };
}

// 反插盒與上插下扣盒共用：盒身、上蓋相同，底部依刀模上的部件決定
function buildCarton(k) {
  const { d, t, mats } = k;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const g = new THREE.Group();
  const { flat, bend, plug, R } = cartonSheet(k, g);
  const P = (id) => k.piece(id);
  // 尺寸一律取自刀模（不用 d）：改尺寸的瞬間兩者可能還沒同步
  const L = P('front').w, W = P('side').w, H = P('front').h, T = P('tuckTop').h, G = P('glue').w;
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
  const top = { front: yBody + 0.05, back: yBody + R, side: yBody + low + R };
  // 扣底由外到內：公扣、兩側底翼、母扣，各差一層紙，折線也跟著一層一層往內退
  const snap = k.layout.pieces.some((p) => p.id === 'lockA');
  const bot = { front: yBot - R, back: snap ? yBot - 2 * low - R : yBot - 0.05, side: yBot - low - R };
  const body = (id, x0, x1, y0, y1, f, o, edges, opts) => flat([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], [x0, yBody + hB], o, f, {
    // 露出紙邊的只有 edges 列出的那幾邊
    fold: (a, b) => !edges.some((e) => (e === 'top' && a[1] === y0 && b[1] === y0) || (e === 'bottom' && a[1] === y1 && b[1] === y1) || (e === 'right' && a[0] === x1 && b[0] === x1)),
    ...opts,
  });
  const x0 = -L / 2 + R, x1 = L / 2 - R, bx = L / 2 - seam - R; // bx：背面在接合處那一側的起點
  body('front', xF + R, xS - R, top.front, bot.front, F, V(x0, 0, W), ['top'], { lim: { y0: yBody } });
  // 接合處露出的紙邊用側面的印刷色，從背面看才不會多一條白線
  body('side', xS + R, xS + W - gap, top.side, bot.side, S, V(L / 2, 0, W - R), ['top', 'bottom', 'right'], { lim: { x1: xS + W }, edgeMat: mats.out });
  body('back', xB + seam + R, xS2 - R, top.back, bot.back, B, V(bx, 0, 0), snap ? [] : ['bottom'], snap ? {} : { lim: { y1: yBot } });
  body('side2', xS2 + R, xF - R, top.side, bot.side, S2, V(-L / 2, 0, R), ['top', 'bottom']);
  // 直的三個折角：兩端高度不同（側面較短），上下緣順著斜過去
  const span = (id) => [yy(bot[id]), yy(top[id])];
  const corner = (o, dir, n, a, b, xFold) => bend(o, dir, n, Y, Math.PI / 2, span(a), span(b), (s, q) => [xFold - R + 2 * R * s, yBody + hB - q], { caps: mats.out });
  corner(V(x1, 0, W), X, Z, 'front', 'side', xS);
  corner(V(x0, 0, 0), neg(X), neg(Z), 'back', 'side', xS2);
  corner(V(-L / 2, 0, W - R), Z, neg(X), 'side', 'front', xF);
  for (const e of [1, -1]) for (const [sx, z] of [[1, R], [1, W - R], [-1, R], [-1, W - R]]) {
    const lower = snap && e < 0 && z === R ? low : 0; // 扣底：背面的折線再低一層
    plug(V(sx * (L / 2 - R), e * (hB - low - lower - R / 2 - 0.05), z), R * 0.97, R + 0.1, (sx > 0 ? xS : xS2) + W / 2, e > 0 ? top.side + 0.5 : bot.side - 0.5);
  }
  // 膠邊：從背面邊緣折進來，貼在側面的內側
  const gh = hB - 2 * t - R - 0.4, gy = (q) => Math.max(-gh, Math.min(gh, q));
  const gl = bend(V(bx, 0, 0), X, neg(Z), Y, Math.PI / 2, span('back'), [-gh, gh], (s, q) => [xB + seam + R - 2 * R * s, yBody + hB - q], { caps: null });
  const gx = xB + seam - R;
  flat([[gx, yBody + hB - gh], [0, yBody + G * 0.6], [0, yBot - G * 0.6], [gx, yBody + hB + gh]].map(([x, y]) => [x, yBody + hB - gy(yy(y))]),
    [gx, yBody + hB], gl.o, { r: neg(Z), u: Y, n: X }, { fold: (a, b) => a[0] === gx && b[0] === gx });

  // 蓋子 + 插舌。e = 1 上蓋（接背面上緣）、-1 下蓋（接正面下緣）；兩者結構相同、方向相反
  const inset = 0.15; // 蓋子兩側各縮一點
  // 折線比刀模低 dn 的折角：弧長不夠涵蓋整段，前半收進平面、後半放折片，兩片的顏色才會剛好在稜線上交接
  const turn = (yFold, e, dn, s) => yFold + e * (s < 0.5 ? (dn + R) * (1 - 2 * s) : -R * (2 * s - 1));
  const reach = W - t - 0.1; // 蓋子前緣（插舌的外側表面）停在對面那片的內側
  const lid = (e, phi, tuckPhi) => {
    const f = e > 0 ? B : F, xp = e > 0 ? xB : xF, yFold = e > 0 ? yBody : yBot;
    // 折線方向的座標 q（盒子的 x）→ 展開圖的 x
    const dx = (q) => (e > 0 ? xp + L / 2 - q : xp + L / 2 + q);
    const wide = [-L / 2 + inset, L / 2 - inset], lim = { x0: xp, x1: xp + L };
    const start = V(0, e * (hB - R), e > 0 ? 0 : W);
    const h1 = bend(start, V(0, e, 0), f.n, X, phi, e > 0 ? [x0, bx] : [x0, x1], wide, (s, q) => [dx(q), yFold + e * (R - 2 * R * s)], { lim, caps: mats.out });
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

  // 上蓋：背面上緣為轉軸，開合滑桿控制
  // 站立時最開可以往後仰過垂直約 36°（像實物翻開的樣子）；平放時背面貼桌面，最多攤平
  const stand = d.pose === 'stand', Q = Math.PI / 2;
  const theta = Q * k.open * (stand ? 1.4 : 1); // 上蓋掀起的角度
  // 插舌：還在盒口裡時保持垂直往上抽，完全離開正面上緣後才張開；全開時仍往內折約 57°（紙的折痕不會自己攤平）
  const clear = Math.asin(Math.min(1, T / (reach - R)));
  const u = Math.min(1, Math.max(0, (theta - clear) / 0.3)), ease = u * u * (3 - 2 * u);
  const relaxed = Q * (1 - k.open) + k.open;
  lid(1, Q - theta, (Q + Math.min(theta, clear)) * (1 - ease) + relaxed * ease);
  // 上方防塵翼：插舌離開盒口後才微微彈起，不會戳到插舌
  const dPhi = Q * (1 - 0.3 * k.open * ease);
  dust('dustT1', 1, 1, dPhi);
  dust('dustT2', -1, 1, dPhi);
  // 底部都是闔上的
  if (snap) {
    lockBottom();
    dust('lockC1', 1, -1, Q);
    dust('lockC2', -1, -1, Q);
  } else {
    lid(-1, Q, Q);
    dust('dustB1', 1, -1, Q);
    dust('dustB2', -1, -1, Q);
  }
  if (!stand) return g;
  // 站立：底部貼桌面、正面朝鏡頭（物件座標 +Z 朝上、-Y 朝向觀看者）
  const root = new THREE.Group();
  g.rotation.x = Math.PI / 2;
  root.add(g);
  return root;
}

export const PRODUCTS = [
  {
    id: 'flat', group: 'print', name: '平面印刷品', sub: '名片・明信片・海報',
    dims: { w: 148, h: 100, r: 0 }, fields: ['w', 'h', 'r'], gsm: 350,
    sides: ['正面', '背面'],
    presets: [
      ['名片 90 × 54', 90, 54], ['名片 91 × 55', 91, 55], ['明信片 148 × 100', 148, 100],
      ['方形卡 120 × 120', 120, 120], ['A6 105 × 148', 105, 148], ['A5 148 × 210', 148, 210],
      ['A4 210 × 297', 210, 297], ['A3 297 × 420', 297, 420], ['B2 海報 515 × 728', 515, 728],
    ],
    layout: (d) => ({
      W: d.w, H: d.h, folds: [],
      pieces: [{ id: 'main', role: 'front', inRole: 'back', name: '正面', inName: '背面', x: 0, y: 0, w: d.w, h: d.h, r: d.r }],
    }),
    build(k) {
      const p = k.mk('main');
      p.obj.rotation.y = Math.PI;
      return p.obj;
    },
  },
  {
    id: 'fold', group: 'print', name: '對折卡', sub: '賀卡・邀請卡',
    dims: { w: 105, h: 148 }, fields: ['w', 'h'], gsm: 300, open: 0.18,
    presets: [['A6 對折 105 × 148', 105, 148], ['方形對折 140 × 140', 140, 140], ['DL 對折 99 × 210', 99, 210]],
    layout: (d) => spineLayout(d.w, d.h, 0, { back: '封底', front: '封面' }),
    build(k) {
      // 以內側表面為轉軸（闔上時兩片內側貼合），外側折角用半徑 = 紙厚的圓弧補上，印刷在折線處連續
      const t = k.t, ang = 180 * (1 - k.open);
      const front = k.mk('front'), back = k.mk('back');
      addFoldCrease(front.obj, front.w, front.h, t, 1);
      addFoldCrease(back.obj, back.w, back.h, t, -1);
      const g = foldChain([front, back], [ang], t);
      foldArc(k, g, -back.w / 2, t / 2, ang, t, k.piece('back').x + k.piece('back').w, 'front');
      return g;
    },
  },
  {
    id: 'lp12', group: 'album', name: '黑膠 12" 單封套', sub: '314 × 314 mm',
    dims: { w: 314, h: 314, vinyl: 'black', inner: 'none', innerWear: 'used' }, fields: ['w', 'h'], gsm: 350, disc: 0.35, discLabel: '黑膠圓標', discMM: 100,
    options: [VINYL_OPTION, INNER_OPTION, INNER_WEAR_OPTION],
    ...albumSleeve('lp12'),
  },
  {
    id: 'lp12gf', group: 'album', name: '黑膠 12" 雙開', sub: 'Gatefold',
    dims: { w: 314, h: 314, s: 6, vinyl: 'black', inner: 'none', innerWear: 'used' }, fields: ['w', 'h', 's'], gsm: 350, open: 0.15, disc: 0.3, discLabel: '黑膠圓標', discMM: 100,
    options: [VINYL_OPTION, INNER_OPTION, INNER_WEAR_OPTION],
    layout: (d) => withInner(spineLayout(d.w, d.h, d.s), d),
    build(k) {
      const { d, t, open } = k;
      const g = new THREE.Group();
      const a = 90 * (1 - open);
      // 左右兩個口袋：書背側黏合，外側開口；唱片放在右側（封底）口袋
      const S = SLEEVE_GAP.lp12 + 2 * t;
      const front = pocketHalf(k, 'front', S, 1), back = pocketHalf(k, 'back', S, -1);
      const spine = k.mk('spine');
      spine.obj.children[0].material = k.paperMat; // 書背內側沒有印刷，露出紙的原色
      addSpineCreases(spine.obj, spine.w, spine.h, t);
      // 內側轉軸的折疊鏈（同 foldChain），並在兩個折線外角補上印刷圓弧
      g.add(back.obj);
      const piv1 = new THREE.Group();
      piv1.position.set(-back.w / 2, 0, t / 2);
      piv1.rotation.y = a * DEG;
      g.add(piv1);
      spine.obj.position.set(-spine.w / 2, 0, -t / 2);
      piv1.add(spine.obj);
      const piv2 = new THREE.Group();
      piv2.position.set(-spine.w, 0, 0);
      piv2.rotation.y = a * DEG;
      piv1.add(piv2);
      front.obj.position.set(-front.w / 2, 0, -t / 2);
      piv2.add(front.obj);
      const sp = k.piece('spine');
      foldArc(k, g, -back.w / 2, t / 2, a, t, sp.x, 'spine');
      foldArc(k, piv1, -spine.w, 0, a, t, sp.x + sp.w, 'spine');
      const disc = makeVinyl(150.5, 50, k.labelTex, d.vinyl);
      disc.userData.noBounds = true;
      placeDisc(k, g, disc, 1.5, 150.5);
      return g;
    },
  },
  {
    id: 'lp7', group: 'album', name: '黑膠 7" 單曲', sub: '184 × 184 mm',
    dims: { w: 184, h: 184, vinyl: 'black', inner: 'none', innerWear: 'used' }, fields: ['w', 'h'], gsm: 300, disc: 0.35, discLabel: '黑膠圓標', discMM: 88,
    options: [VINYL_OPTION, INNER_OPTION, INNER_WEAR_OPTION],
    ...albumSleeve('lp7'),
  },
  {
    id: 'cdsleeve', group: 'album', name: 'CD 紙套', sub: 'Card Wallet',
    dims: { w: 127, h: 127 }, fields: ['w', 'h'], gsm: 350, disc: 0.4, discLabel: '光碟印刷面',
    ...albumSleeve('cd'),
  },
  {
    id: 'digipak', group: 'album', name: 'CD Digipak', sub: '4P 雙開・托盤・歌本',
    dims: { w: 140, h: 125, s: 9.5, spineInside: 'paper', spineColor: '#ffffff', tray: 'clear', traySide: 'right', booklet: 'glued', pages: 12, bw: 120, bh: 120, bkBind: 'left', bkAlign: 'center', bkView: 'closed', bkAt: 3 },
    fields: ['w', 'h', 's'], gsm: 350, open: 0.62, discLabel: '光碟印刷面',
    options: [
      // 「不附托盤」會改變可選的歌本展示方式與展開圖，所以不是 geometryOnly
      { key: 'tray', label: '固定方式', group: '光碟托盤', choices: [...TRAY_CHOICES, ['foam', '圓形泡綿（淺色）'], ['foamDark', '圓形泡綿（深灰）'], ['none', '不附托盤（只放歌本）']] },
      // 歌本可翻開時固定在右側內頁（托盤在左側），所以不提供托盤位置
      { key: 'traySide', label: '托盤位置', choices: [['right', '右側內頁'], ['left', '左側內頁']], geometryOnly: true, when: (d) => d.tray !== 'none' },
      { key: 'spineInside', label: '書背內側', group: '書背', choices: [['paper', '紙的原色'], ['color', '指定顏色'], ['art', '依內側圖稿']], geometryOnly: true },
      { key: 'spineColor', label: '書背內側色', color: true, geometryOnly: true, when: (d) => d.spineInside === 'color' },
      { key: 'booklet', label: '歌本', group: '歌本', choices: [['none', '不附歌本'], ['glued', '黏貼於內頁'], ['pocket', '插入斜口口袋']] },
      { key: 'pages', label: '歌本頁數', choices: PAGE_CHOICES, when: (d) => d.booklet !== 'none', number: true },
      { key: 'bw', label: '歌本寬', num: [60, 139], when: (d) => d.booklet !== 'none' },
      { key: 'bh', label: '歌本高', num: [60, 124], when: (d) => d.booklet !== 'none' },
      { key: 'bkBind', label: '翻頁方向', choices: [['left', '左翻（書脊在左）'], ['right', '右翻（書脊在右）']], when: (d) => d.booklet !== 'none' },
      { key: 'bkAlign', label: '歌本位置', choices: [['center', '內頁置中'], ['spine', '靠近書背']], geometryOnly: true, when: (d) => d.booklet !== 'none' },
      { key: 'bkView', label: '歌本展示', choices: [['closed', '只能闔上'], ['open', '可翻開（每頁圖稿）']], when: (d) => d.booklet === 'glued' },
      { key: 'bkAt', label: '攤開頁面', choices: (d) => bookletSpreads(d.pages), fallback: (d) => Math.floor(bookletLeaves(d.pages) / 2), number: true, geometryOnly: true, when: (d) => bookletOpens(d) },
    ],
    layout(d) {
      const L = spineLayout(d.w, d.h, d.s);
      if (d.booklet === 'none') return L;
      const b = bookletPieces(0, d.h + 12, d.bw, d.bh, d.bkBind === 'right');
      // groups：同一張展開圖上的不同部件，圖稿與遮罩可以分開上傳
      // 可翻頁時，封面內頁與封底內頁屬於跨頁圖稿（另外上傳），歌本只需要外側圖稿
      const booklet = bookletOpens(d) ? { name: '歌本', outOnly: true } : '歌本';
      return { W: Math.max(L.W, d.bw * 2), H: d.h + 12 + d.bh, pieces: [...L.pieces, ...b.pieces], folds: [...L.folds, ...b.folds], groups: { main: '外盒', booklet } };
    },
    build(k) {
      const { d, t, open } = k;
      const g = new THREE.Group();
      const a = 90 * (1 - open);
      // 封面、封底是紙板（較厚），書背只有包覆的紙（較薄）
      const B = DIGIPAK_BOARD;
      const shell = digipakShell(k, ['front', 'spine', 'back'], [B, t, B], [a, a], 1.2);
      g.add(shell.group);
      const { front, spine, back } = shell;
      // 書背內側：一般是紙的原色（紙板之間只有包覆紙），也可指定顏色或沿用內側圖稿
      if (d.spineInside !== 'art') {
        const key = 'spineIn-' + (d.spineInside === 'color' ? d.spineColor : 'paper');
        const mat = d.spineInside === 'color'
          ? (matCache[key] ||= new THREE.MeshStandardMaterial({ color: d.spineColor, roughness: 0.85 }))
          : k.paperMat;
        spine.obj.children[0].material = mat;
      }
      // 右側內頁 = 封底內側（基底）；左側內頁 = 封面內側（會隨開合轉動）
      // 不附托盤時歌本黏在右側內頁，翻開時往左蓋到左側內頁上（像實體的書型 Digipak）
      const noTray = d.tray === 'none';
      // 托盤在右側時歌本在左側內頁，反之亦然；歌本翻開時若往托盤那側翻，會架在托盤與光碟上
      const bookletRight = noTray || d.traySide === 'left';
      const trayPanel = bookletRight ? front : back;
      const otherPanel = bookletRight ? back : front;
      const inner = B / 2;
      // 附件放回未裁切前的片中心
      const attach = (panel, obj) => { obj.position.x -= panel.obj.userData.trimShift; panel.obj.add(obj); };
      let discZ;
      const obstacles = [];
      if (noTray) {
        // 不放托盤與光碟
      } else if (d.tray === 'foam' || d.tray === 'foamDark') {
        const f = makeFoamDot(d.tray === 'foamDark' ? 'dark' : 'light');
        f.group.position.z = inner;
        attach(trayPanel, f.group);
        discZ = inner + f.discZ;
        obstacles.push(f.group);
      } else {
        const tr = makeTray(Math.min(136, d.w - 4), Math.min(123, d.h - 2), d.tray);
        tr.group.position.z = inner;
        attach(trayPanel, tr.group);
        discZ = inner + tr.discZ;
        obstacles.push(tr.group);
      }
      if (!noTray) {
        const cd = makeCD(k.discTex);
        cd.position.z = discZ + 0.6;
        attach(trayPanel, cd);
        if (k.discLift > 0) liftDisc(cd, k.discLift, g, trayPanel, spine, d, discZ);
        obstacles.push(cd);
      }
      if (d.booklet !== 'none') {
        // 先放一個定位用的空群組，確定歌本在外盒裡的位置
        const holder = new THREE.Group();
        holder.position.z = inner + 0.02;
        const bw = otherPanel.w, bkW = d.bw;
        // 靠近書背：歌本書脊離外盒書背約 3 mm（右側內頁的書背側在 -x，左側在 +x）
        if (d.bkAlign === 'spine') {
          const slack = Math.max(0, (bw - bkW) / 2 - 3);
          holder.position.x += otherPanel === back ? -slack : slack;
        }
        attach(otherPanel, holder);
        let bk;
        if (bookletOpens(d)) {
          // 翻開的頁面最多翻到外盒另一片的角度；有托盤與光碟時，頁面會架在它們上面。
          // 把托盤與光碟的頂點換算到歌本座標，求頁面從書脊（底面）翻過去最先碰到的角度
          let maxAngle = Math.PI * open;
          if (obstacles.length) {
            g.updateMatrixWorld(true);
            const inv = new THREE.Matrix4().copy(holder.matrixWorld).invert();
            const m = new THREE.Matrix4(), v = new THREE.Vector3();
            // 以書脊為原點、往翻頁方向為正的座標（右翻時 x 反向）
            const dir = bookletDir(d), hx = -bkW / 2, hz = -0.09, clear = 0.4;
            for (const ob of obstacles) ob.traverse((o) => {
              if (!o.isMesh || !o.geometry?.attributes.position) return;
              m.multiplyMatrices(inv, o.matrixWorld);
              const pos = o.geometry.attributes.position;
              for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(m);
                const px = dir * v.x - hx, pz = v.z - hz + clear;
                if (pz <= 0 || Math.abs(v.y) > d.bh / 2 + 1 || Math.hypot(px, pz) > bkW + 1) continue;
                maxAngle = Math.min(maxAngle, Math.atan2(pz, px));
              }
            });
          }
          bk = makeBookletOpen(k, d.bkAt, k.bkOpen ?? 1, k.bkFan ?? 0.6, Math.max(0, maxAngle));
        } else bk = makeBooklet(k);
        holder.add(bk.group);
        if (d.booklet === 'pocket') attach(otherPanel, makePocket(k, otherPanel.w - 0.6, otherPanel.h - 0.6, inner + bk.height + 0.05));
      }
      return g;
    },
  },
  {
    id: 'jewel', group: 'album', name: 'CD 寶麗盒', sub: 'Jewel Case 標準尺寸',
    dims: { tray: 'clear', pages: 8 }, fields: [], gsm: 157, open: 0, discLabel: '光碟印刷面',
    options: [
      { key: 'tray', label: '托盤', choices: TRAY_CHOICES, geometryOnly: true },
      { key: 'pages', label: '歌本頁數', choices: PAGE_CHOICES, number: true },
    ],
    layout: () => {
      const b = bookletPieces(0, 0, 120, 120);
      return {
        // 背卡只有轉軸側（正面看的左側）一條側標；開口側有卡榫，不做側標
        W: 394.5, H: 120,
        pieces: [
          ...b.pieces,
          { id: 'tback', role: 'back', inRole: 'plain', name: '背卡', inName: '背卡內側', x: 250, y: 1, w: 138, h: 118 },
          { id: 'spB', role: 'spine', inRole: 'plain', name: '側標', inName: '側標內側', x: 388, y: 1, w: 6.5, h: 118 },
        ],
        folds: [...b.folds, { x1: 388, y1: 1, x2: 388, y2: 119 }],
        groups: { booklet: '歌本', main: '背卡' },
      };
    },
    build(k) {
      return buildJewelProcedural(k);
    },
  },
  {
    id: 'rte', group: 'box', name: '反插盒', sub: '上下插舌・彩盒',
    dims: { w: 70, h: 120, d: 40, pose: 'lie' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（背面貼桌面）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保養品盒 60 × 40 × 160', 60, 160, 40], ['小方盒 80 × 80 × 80', 80, 80, 80], ['扁盒 120 × 30 × 160', 120, 160, 30], ['香水盒 55 × 55 × 120', 55, 120, 55]],
    layout: rteLayout,
    build: buildCarton,
  },
  {
    id: 'snap', group: 'box', name: '上插下扣盒', sub: '上插舌・扣底，承重較好',
    dims: { w: 80, h: 120, d: 60, pose: 'lie' }, fields: ['w', 'd', 'h'], gsm: 350, open: 0.35,
    options: [{ key: 'pose', label: '擺放', choices: [['lie', '平放（看得到扣底）'], ['stand', '站立（底部貼桌面）']], geometryOnly: true, reframe: true }],
    upright: (d) => d.pose === 'stand',
    presets: [['保健食品盒 70 × 70 × 130', 70, 130, 70], ['茶葉盒 90 × 60 × 150', 90, 150, 60], ['蠟燭盒 90 × 90 × 100', 90, 100, 90], ['馬克杯盒 120 × 90 × 105', 120, 105, 90]],
    layout: snapLayout,
    build: buildCarton,
  },
];

export const getProduct = (id) => PRODUCTS.find((p) => p.id === id) || PRODUCTS[0];
