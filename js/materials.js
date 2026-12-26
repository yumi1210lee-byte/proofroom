// 材質室：每一種材質做成一張樣卡，拖曳轉動看光澤，可以並排比較。
// 樣卡用工作台同一套材質合成（textures.js）與攝影棚反射（studio.js），看到的質感會和打樣時一樣
import * as THREE from 'three';
import { PAPERS, PAPER_ALIAS, paperSpec, PAPER_GROUPS, FOILS, FOIL_GROUPS, LAMINATIONS, FINISHES, FOIL3D_WAYS, TILE_MM, getDetail, detailReady, warmDetails, hexToRgb, readPixels, coverage, surfaceFromData, composeBoth, createTextureWorker, createPaperMaterial, applySurface } from './textures.js';
import { fillPrints, patternSource } from './patterns.js';
import { studioEnvironment, studioHDRI } from './studio.js';
import { fillMenu, pageHref } from './catalog.js';

const $ = (s) => document.querySelector(s);
const el = (t, a = {}, h) => { const e = document.createElement(t); for (const [k, v] of Object.entries(a)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== null && v !== false) e.setAttribute(k, v); } if (h !== undefined) e.innerHTML = h; return e; };
const paperOf = (id) => PAPERS.find((p) => p.id === id);

/* ---------- 說明文字 ---------- */

const FOIL_TEXT = {
  gold: ['喜帖、名片、禮盒、書封', '字太小或線太細時，箔容易黏在一起或斷掉。'],
  silver: ['科技、精品與極簡的版面', '深色紙上最明顯；白紙上的亮銀要有角度才看得出來。'],
  color: ['節慶、美妝、童書', '彩色箔的顏色以廠商的色樣為準，和印刷色不會完全一樣。'],
  laser: ['卡牌、貼紙、票券', '彩虹會隨角度改變，面積太小時看不太出來。'],
};
const FOIL_NOTE = {
  mattegold: '反光柔和', champagne: '淺而偏白', redgold: '偏紅的深金', copper: '偏褐的銅色', mattesilver: '反光柔和', gunmetal: '深灰金屬', matteblack: '無光的黑', white: '不透明白', pearl: '淡淡的珍珠光',
  holo: '整片彩虹', hologold: '金底彩虹', holocell: '碎片各自發亮', holoclear: '看得到底下的圖',
};
const LAM_TEXT = {
  none: ['保留紙張本身的觸感', '深色大底容易留下刮痕與指紋。', '紙的原貌'],
  gloss: ['海報、型錄、食品包裝', '顏色最飽和，反光也最強；不能再用筆寫字。', '像玻璃一樣亮'],
  matte: ['名片、書封、畫冊', '顏色會稍微變淡，搭配局部光的對比最明顯。', '柔和不反光'],
  soft: ['精品包裝、名片、書封', '摸起來像絨布；指甲刮過會留下亮痕。', '像絨布一樣'],
  varnish: ['大量印刷的彩盒、內頁', '保護力比上膜弱，折線處較容易裂。', '薄薄一層保護'],
};
const FIN_TEXT = {
  foil: ['標題、標誌、線條圖案', '用熱與壓力把箔轉印上去，表面會微微下陷。', '熱壓轉印'],
  raisefoil: ['標誌、裝飾線條', '箔鋪在厚膜上，整片浮起、不會壓到紙；只有金與銀。', '浮起的箔'],
  foil3d: ['大面積的圖騰與標誌', '燙金的同時壓出高低，背面會有相反的痕跡，紙要夠厚。', '燙金加打凸'],
  coldfoil: ['大面積金屬漸層', '先貼箔再印彩色，可以做出彩色金屬；適合表面平滑的紙。', '箔上可以印彩色'],
  spotuv: ['標誌、照片局部', '在霧膜上最明顯；太細的線條邊緣會變鈍。', '局部亮面'],
  glitter: ['節慶卡片、封面', '亮粉有顆粒，不適合小字。', '帶亮粉的光油'],
  emboss: ['標誌、紋樣', '背面會凹下去，背面的內容要避開。', '往上浮起'],
  deboss: ['標誌、紋樣、文字', '厚一點、蓬鬆的紙效果最好。', '往下凹陷'],
  whiteink: ['牛皮紙、黑卡、金屬紙', '白墨會稍微透出底色，不是純白。', '在深色紙上印白'],
  punch: ['吊牌、票券', '孔的邊緣離紙邊要留距離，才不容易撕破。', '圓孔'],
  round: ['名片、卡片', '四個角同樣的弧度；重要內容離角落遠一點。', '四角導圓'],
  diecut: ['開窗、造型卡片', '太細的鏤空容易斷，形狀之間要留足夠的連接。', '切穿紙張'],
};

const KINDS = {
  paper: { name: '紙張', items: () => PAPERS.map((p) => ({ id: p.id, name: p.name, note: p.note, g: PAPER_GROUPS[p.g] })) },
  foil: { name: '箔色', items: () => Object.entries(FOILS).map(([id, f]) => ({ id, name: f.name, note: FOIL_NOTE[id] || '亮面', g: FOIL_GROUPS[f.g] })) },
  lam: { name: '上膜', items: () => LAMINATIONS.map((l) => ({ id: l.id, name: l.name.replace(/（.*/, ''), note: LAM_TEXT[l.id][2], g: '表面處理' })) },
  finish: { name: '加工', items: () => Object.entries(FINISHES).map(([id, f]) => ({ id, name: f.name.split(/[ （/]/)[0], note: FIN_TEXT[id][2], g: ['punch', 'round', 'diecut'].includes(id) ? '裁切加工' : '表面加工' })) },
};

/* ---------- 樣卡的圖稿 ---------- */

const W = 70, H = 94; // mm
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// 上半是印刷的樣子（插畫、色塊、字級），下面留紙的原色
function drawArt(w, h, ppm, { bare, full, colored }) {
  const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.scale(ppm, ppm);
  if (!colored) { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); }
  if (bare) return c;
  const T = full ? 0 : 7, L = full ? 0 : 7, iw = W - 2 * L, ih = full ? H : 40;
  x.save(); x.beginPath(); x.rect(L, T, iw, ih); x.clip();
  const sky = x.createLinearGradient(0, T, 0, T + ih); sky.addColorStop(0, '#1d3c6b'); sky.addColorStop(0.45, '#c9607a'); sky.addColorStop(0.72, '#f3a765'); sky.addColorStop(1, '#f6d9a4');
  x.fillStyle = sky; x.fillRect(L, T, iw, ih);
  x.fillStyle = '#fbe9c6'; x.beginPath(); x.arc(L + iw * 0.66, T + ih * 0.5, iw * 0.13, 0, 7); x.fill();
  for (const [k, col, amp] of [[0.62, '#8a4a67', 0.09], [0.74, '#4c3358', 0.07], [0.87, '#1c1b2e', 0.05]]) {
    x.fillStyle = col; x.beginPath(); x.moveTo(L, T + ih);
    for (let i = 0; i <= 40; i++) { const t = i / 40; x.lineTo(L + iw * t, T + ih * (k + amp * Math.sin(t * 6 + k * 21) * Math.cos(t * 3.1 + k * 9))); }
    x.lineTo(L + iw, T + ih); x.fill();
  }
  x.restore();
  if (full) return c;
  ['#00a0dc', '#e1007d', '#fae100', '#231f20', '#e4572e', '#2f7d5b', '#2f4b9b'].forEach((col, i) => { x.fillStyle = col; x.fillRect(7 + i * 8.12, 50, 7.3, 7.3); });
  for (let i = 0; i < 7; i++) { x.fillStyle = `rgb(${Array(3).fill(Math.round(35 + i * 33))})`; x.fillRect(7 + i * 8.12, 58.2, 7.3, 2.4); }
  x.fillStyle = '#231f20'; x.font = '600 5px Montserrat, sans-serif'; x.fillText('Paper & Print', 7, 70);
  x.font = '400 2.5px "Noto Sans TC", sans-serif'; x.fillText('印刷與紙張的細節，值得慢慢看。', 7, 75);
  return c;
}
// 加工圖案：標誌、字、細線，大小都有
function drawMask(w, h, ppm, id, kind) {
  const c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.scale(ppm, ppm);
  x.fillStyle = x.strokeStyle = '#000';
  if (id === 'punch') { x.beginPath(); x.arc(W / 2, 9, 3, 0, 7); x.fill(); return c; }
  if (id === 'round') { x.fillRect(0, 0, W, H); x.fillStyle = '#fff'; x.beginPath(); x.roundRect(0, 0, W, H, 8); x.fill(); return c; }
  if (id === 'diecut') {
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; x.save(); x.translate(W / 2, 40); x.rotate(a); x.beginPath(); x.moveTo(0, -6.5); x.quadraticCurveTo(5, -14, 0, -23); x.quadraticCurveTo(-5, -14, 0, -6.5); x.fill(); x.restore(); }
    return c;
  }
  if (kind === 'dot') { x.beginPath(); x.arc(57, 82, 6, 0, 7); x.fill(); return c; }
  const cx = W / 2, cy = 34;
  x.beginPath(); x.arc(cx, cy, 20, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + 7, cy - 5, 14.5, 0, 7); x.fill();
  x.fillStyle = '#000'; x.beginPath(); x.arc(cx + 9.5, cy - 7, 5.5, 0, 7); x.fill();
  x.textAlign = 'center'; x.font = '600 9.4px Montserrat, sans-serif'; x.fillText('Proofroom', cx, 70);
  x.font = '500 3.6px "Noto Sans TC", sans-serif'; x.fillText('紙張・印刷・加工', cx, 77.5);
  x.lineWidth = 0.25; x.beginPath(); x.moveTo(16, 82.5); x.lineTo(54, 82.5); x.stroke();
  x.lineWidth = 0.5; x.beginPath(); x.moveTo(24, 85); x.lineTo(46, 85); x.stroke();
  return c;
}
const paramsOf = (type, foil = 'gold') => ({ foil: { foil }, foil3d: { foil, way: 'up', shape: 'round', depth: FOIL3D_WAYS.up.depth }, raisefoil: { foil, depth: 0.12 }, coldfoil: { foil: 'silver', over: 'art', c1: [1, 1, 1], c2: [1, 1, 1], dir: 'd' }, spotuv: { raised: 0.5 }, glitter: { density: 0.7 }, emboss: { depth: 0.45, soft: 0.6 }, deboss: { depth: 0.45, soft: 0.6 } }[type] || {});

const opt = { printed: true, near: false, ground: 'auto' };
// 一張樣卡用什麼紙、印什麼、加什麼工
function recipe(kind, id) {
  const r = { paper: 'coated-matte', lam: 'none', art: null, layers: [] };
  if (kind === 'paper') {
    r.paper = id;
    r.art = { bare: !opt.printed };
    if (opt.printed && !paperOf(id).red) r.layers.push(['foil', { foil: 'gold' }, 'dot']);
  } else if (kind === 'foil') {
    r.paper = opt.ground === 'auto' ? (['white', 'pearl'].includes(id) ? 'black' : 'coated-matte') : opt.ground;
    r.art = FOILS[id].clear ? { full: true } : { bare: true };
    r.layers.push(['foil', { foil: id }]);
  } else if (kind === 'lam') {
    r.lam = id; r.art = { full: true };
  } else {
    r.paper = { whiteink: 'kraft', emboss: 'uncoated', deboss: 'felt', foil: 'black', foil3d: 'art-card', raisefoil: 'black', punch: 'kraft', round: 'ivory', diecut: 'uncoated' }[id] || 'coated-matte';
    if (id === 'spotuv' || id === 'glitter') r.lam = 'soft';
    r.art = id === 'spotuv' || id === 'glitter' || id === 'coldfoil' ? { full: true } : { bare: true };
    r.layers.push([id, paramsOf(id)]);
  }
  return r;
}
// thumb：縮圖只取中間一塊，解析度低
function makeJob(kind, id, thumb) {
  const R = recipe(kind, id), pap = paperOf(R.paper), lam = LAMINATIONS.find((l) => l.id === R.lam), ppm = thumb ? 3.4 : innerWidth < 900 ? 11 : 14;
  const w = Math.round(W * ppm), h = Math.round(H * ppm), colored = !!pap.white || !!pap.red;
  const art = readPixels(drawArt(w, h, ppm, { ...R.art, colored }));
  let cut = null;
  const layers = [];
  for (const [type, params, shape] of R.layers) {
    if (thumb && shape === 'dot') continue;
    const mask = coverage(readPixels(drawMask(w, h, ppm, type, shape)), false);
    if (['punch', 'round', 'diecut'].includes(type)) cut = mask; else layers.push({ type, params, mask });
  }
  // 有顏色的紙：插畫左半鋪白墨、右半直接印，看得出差別
  let white = null;
  if (pap.white && !R.art.bare) { white = new Float32Array(w * h); for (let i = 0; i < white.length; i++) if (i % w < w / 2 && i / w < 47 * ppm) white[i] = art.data[i * 4 + 3] / 255; }
  const print = (flip) => (pap.print && (!flip || pap.print.both) ? { kind: pap.print.kind, W, H, flip, rgb: hexToRgb(pap.print.color), metal: pap.print.metal, relief: pap.print.relief, rough: pap.print.rough } : null);
  const back = pap.core ? { ...pap, metal: 0, irid: 0, holo: 0, coat: 0, foil: false, rough: 0.72, color: pap.core } : pap;
  return { pap, lam, job: { w, h, ppm, lam, cut,
    out: { paper: pap, paperRGB: hexToRgb(pap.color), art: art.data, layers, white, print: print(false) },
    in: { paper: back, paperRGB: hexToRgb(back.color), art: null, layers: [], white: null, print: print(true) } } };
}

/* ---------- 背景合成 ---------- */

let worker = createTextureWorker(patternSource()), seq = 0;
const waits = new Map();
if (worker) {
  worker.onmessage = (e) => { const p = waits.get(e.data.id); waits.delete(e.data.id); if (e.data.error) p?.no(new Error(e.data.error)); else p?.ok(e.data.r); };
  worker.onerror = () => { worker = null; for (const p of waits.values()) p.no(new Error('worker')); waits.clear(); };
}
async function compose(job) {
  if (!worker?.drawsPrints) fillPrints(job);
  if (worker) try { return await new Promise((ok, no) => { const id = ++seq; waits.set(id, { ok, no }); worker.postMessage({ id, job }); }); } catch (e) { console.warn(e); }
  return composeBoth(fillPrints(job));
}

/* ---------- 3D ---------- */

const U = 0.01; // 1 mm = 0.01（和工作台相同：1 = 100 mm）
let renderer, scene, camera, pmrem, spot, table;
const view = $('#view'), cards = [];
let dirty = true, rx = -0.32, ry = 0.42, sway = 0, lost = false;
const invalidate = () => { dirty = true; };

function cardGeometry() {
  const g = new THREE.BoxGeometry(W * U, H * U, 0.0036, 36, 1, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 0.42 * p.getX(i) ** 2); // 微彎，光澤才有變化
  g.computeVertexNormals();
  return g;
}
function newCard() {
  const front = createPaperMaterial(), back = createPaperMaterial(), edge = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const mesh = new THREE.Mesh(GEO, [edge, edge, edge, edge, front, back]);
  mesh.castShadow = true; mesh.visible = false;
  mesh.userData = { front, back, edge };
  scene.add(mesh);
  return mesh;
}
let GEO;
function dress(mesh, r, { pap, lam, job }) {
  const { front, back, edge } = mesh.userData, det = getDetail(pap.detail).tex;
  const o = { sheen: lam.sheen || 0, detailTex: det, repeatX: W / TILE_MM, repeatY: H / TILE_MM, detailStrength: pap.detailStrength, toneStrength: pap.colorVar || 0, foil: pap.foil, spec: paperSpec(pap, lam), span: H * 0.0034 };
  applySurface(front, surfaceFromData(r.out), o);
  applySurface(back, surfaceFromData(r.in), pap.core ? { ...o, foil: false } : o);
  edge.color.set(pap.core || pap.color);
  mesh.customDepthMaterial = job.cut ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: front.alphaMap, alphaTest: 0.5 }) : undefined;
  edge.visible = !job.cut;
}

function setup3D() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;
  view.append(renderer.domElement);
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1b1d);
  camera = new THREE.PerspectiveCamera(24, 1, 0.05, 30);
  pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studioEnvironment(), 0.035).texture;
  scene.environmentIntensity = 0.62;
  scene.environmentRotation.y = -0.18;
  spot = new THREE.SpotLight(0xffffff, 2.4, 0, 0.5, 1, 0); // 側光：壓紋要斜斜打才看得清楚
  spot.position.set(-3.3, 1.9, 1.5); spot.castShadow = true;
  spot.shadow.mapSize.set(1024, 1024); spot.shadow.radius = 7; spot.shadow.bias = -0.0006; spot.shadow.normalBias = 0.004;
  spot.shadow.camera.near = 1; spot.shadow.camera.far = 9;
  scene.add(spot, spot.target);
  table = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x343437, roughness: 1, envMapIntensity: 0.5 }));
  table.position.z = -0.34; table.receiveShadow = true;
  scene.add(table);
  GEO = cardGeometry();
  for (let i = 0; i < 4; i++) cards.push(newCard()); // 三張樣卡，最後一張做縮圖
  studioHDRI(pmrem).then((t) => { scene.environment = t; invalidate(); thumbsStale(); }).catch((e) => console.warn('HDRI 載入失敗，改用內建柔光箱', e));
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
  new ResizeObserver(resize).observe(view);
  resize();
}
let vw = 1, vh = 1;
function resize() {
  vw = Math.max(2, view.clientWidth); vh = Math.max(2, view.clientHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 900 ? 1.5 : 2));
  renderer.setSize(vw, vh, false);
  render(); // 改尺寸會清空畫面，同一個時間內補畫，不會閃
}
// 每張樣卡各自一欄、同樣的鏡頭與燈光，比較時才公平
function render() {
  if (!renderer || lost) return;
  dirty = false;
  const n = Math.max(1, shown.length), cw = vw / n;
  renderer.setScissorTest(true);
  for (let i = 0; i < n; i++) {
    cards.forEach((c, k) => { c.visible = k === i && !!c.userData.key; });
    const c = cards[i];
    c.rotation.set(rx, ry + sway, 0);
    renderer.setViewport(i * cw, 0, cw, vh); renderer.setScissor(i * cw, 0, cw, vh);
    frame(cw / vh, opt.near);
    renderer.clear();
    renderer.render(scene, camera);
  }
  renderer.setScissorTest(false);
}
function frame(aspect, near) {
  const t = Math.tan((camera.fov * Math.PI) / 360), low = vh < 520 && !near, hh = near ? 0.19 : (H * U) / 2 * (low ? 1.42 : 1.24), hw = near ? 0.15 : (W * U) / 2 * 1.24;
  camera.aspect = aspect;
  camera.position.set(0, near ? 0.02 : low ? 0.05 : -0.012, Math.max(hh / t, hw / (t * aspect)));
  camera.updateProjectionMatrix();
}
let last = 0, swayT = 1e9;
function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(80, t - last); last = t;
  if (swayT < 2600) { swayT += dt; const k = Math.min(1, swayT / 2600); sway = Math.sin(k * Math.PI * 2) * 0.3 * (1 - k); dirty = true; if (k >= 1) sway = 0; }
  if (dirty && !document.hidden) render();
}
const still = matchMedia('(prefers-reduced-motion: reduce)');
const startSway = () => { if (!still.matches) swayT = 0; };

/* ---------- 選取與比較 ---------- */

let kind = 'paper', cur = { paper: 'linen', foil: 'gold', lam: 'soft', finish: 'spotuv' }, pins = [], shown = [];
const keyOf = (k, id) => `${k}:${id}:${opt.printed}:${opt.ground}`;
let token = 0;
async function show(swayNow = true) {
  const my = ++token, want = [...pins.filter((p) => !(p.kind === kind && p.id === cur[kind])), { kind, id: cur[kind] }].slice(-3);
  pins = want.slice(0, -1);
  renderInfo(); markList();
  const jobs = want.filter((w, i) => cards[i].userData.key !== keyOf(w.kind, w.id));
  const timer = setTimeout(() => { if (jobs.length && my === token) $('#busy').hidden = false; }, 250);
  // 已經做好的樣卡換位置時直接沿用
  const old = cards.slice(0, 3);
  for (const [i, w] of want.entries()) {
    const k = keyOf(w.kind, w.id), j = old.findIndex((c) => c.userData.key === k);
    if (j >= 0 && cards.indexOf(old[j]) !== i) { const a = cards.indexOf(old[j]); [cards[i], cards[a]] = [cards[a], cards[i]]; }
  }
  shown = want.filter((w, i) => cards[i].userData.key || i === 0); invalidate();
  try {
    for (const [i, w] of want.entries()) {
      const k = keyOf(w.kind, w.id);
      if (cards[i].userData.key === k) continue;
      await new Promise((r) => setTimeout(r));
      const m = makeJob(w.kind, w.id), r = await compose(m.job);
      if (my !== token) return;
      dress(cards[i], r, m); cards[i].userData.key = k;
      shown = want.slice(0, Math.max(i + 1, shown.length)); invalidate();
    }
    shown = want; renderNames(); invalidate();
    if (swayNow) startSway();
  } finally { clearTimeout(timer); if (my === token) $('#busy').hidden = true; }
  try { history.replaceState(null, '', `?${kind}=${cur[kind]}`); } catch { /* 離線檔不能改網址 */ }
}
const itemOf = (k, id) => KINDS[k].items().find((x) => x.id === id);
function renderNames() {
  const box = $('#names'); box.hidden = shown.length < 2;
  box.replaceChildren(...shown.map((w, i) => {
    const it = itemOf(w.kind, w.id), d = el('div', {}, `<b>${it.name}</b>`);
    if (i < shown.length - 1) d.append(el('button', { type: 'button', 'aria-label': `移除 ${it.name}`, onclick: () => { pins = pins.filter((p) => p !== w && !(p.kind === w.kind && p.id === w.id)); show(false); } }, '×'));
    return d;
  }));
}
function renderInfo() {
  const id = cur[kind], it = itemOf(kind, id), pap = kind === 'paper' && paperOf(id);
  const [use, tip] = kind === 'paper' ? [pap.use || '紅包袋、賀年包裝', pap.tip || (pap.core ? '背面是白的，切邊會看到白色紙芯。' : '紙是整張染紅的，切邊也是紅的。')] : kind === 'foil' ? FOIL_TEXT[FOILS[id].g] : (kind === 'lam' ? LAM_TEXT : FIN_TEXT)[id];
  const box = $('#info');
  box.innerHTML = `<div class="mi-h"><h1>${it.name}</h1><p>${it.note}${pap?.gsm ? `・${pap.gsm}` : ''}</p></div><dl><div><dt>適合</dt><dd>${use}</dd></div><div><dt>留意</dt><dd>${tip}</dd></div></dl>`;
  const b = el('div', { class: 'mi-b' }), pinned = pins.length >= 2;
  const q = kind === 'finish' && id === 'whiteink' ? 'finish=whiteink&paper=kraft' : `${kind}=${id}`, base = pageHref('print');
  b.append(el('button', { class: 'btn ghost', type: 'button', disabled: pinned, title: pinned ? '最多比較三種' : null, onclick: () => { pins.push({ kind, id }); toastPin(); } }, pins.some((p) => p.kind === kind && p.id === id) ? '再選一種來比較' : '加入比較'));
  b.append(el('a', { class: 'btn', href: `${base}${base.includes('?') ? '&' : '?'}${q}` }, kind === 'paper' ? '用這張紙打樣' : '拿去打樣'));
  box.append(b);
}
// 按下「加入比較」後，下一個點的材質會排在旁邊
function toastPin() { renderInfo(); const h = $('#hint-pin') || el('p', { id: 'hint-pin', class: 'mi-tip' }); h.textContent = '在清單點另一種材質，就會並排在旁邊'; $('#info').append(h); }

/* ---------- 清單與縮圖 ---------- */

const thumbs = new Map(), queue = [];
const TW = 176;
function thumbCanvas(k, id) {
  const key = `${k}:${id}`;
  if (!thumbs.has(key)) { const c = canvas(TW, TW); c.dataset.key = key; c.setAttribute('aria-hidden', 'true'); thumbs.set(key, { c, done: false }); }
  return thumbs.get(key).c;
}
function renderList() {
  const box = $('#list'); box.replaceChildren();
  let g = '', grid;
  for (const it of KINDS[kind].items()) {
    if (it.g !== g) { g = it.g; box.append(el('div', { class: 'grp-label' }, g)); grid = el('div', { class: 'mat-grid' }); box.append(grid); }
    const b = el('button', { class: 'mat', type: 'button', 'data-id': it.id, onclick: () => { cur[kind] = it.id; show(); if (innerWidth <= 900) scrollTo({ top: 0, behavior: 'smooth' }); } });
    b.append(thumbCanvas(kind, it.id), el('b', {}, it.name), el('small', {}, it.note));
    grid.append(b);
  }
  markList();
  queue.splice(0, queue.length, ...KINDS[kind].items().map((it) => ({ kind, id: it.id })).filter((q) => !thumbs.get(`${q.kind}:${q.id}`).done));
  pump();
}
function markList() { for (const b of $('#list').querySelectorAll('.mat')) b.setAttribute('aria-pressed', String(b.dataset.id === cur[kind])); }
function renderKinds() {
  $('#kinds').replaceChildren(...Object.entries(KINDS).map(([k, v]) => el('button', { role: 'tab', 'aria-selected': String(k === kind), onclick: () => { if (k === kind) return; kind = k; renderKinds(); renderTools(); renderList(); $('#side').scrollTop = 0; show(); } }, v.name)));
}
function seg(list, val, fn) { const d = el('div', { class: 'segs' }); for (const [v, n] of list) d.append(el('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => fn(v) }, n)); return d; }
function renderTools() {
  const box = $('#tools');
  box.replaceChildren(seg([[false, '整張'], [true, '近看']], opt.near, (v) => { opt.near = v; renderTools(); invalidate(); }));
  if (kind === 'paper') box.append(seg([[true, '有印刷'], [false, '空白']], opt.printed, (v) => { opt.printed = v; renderTools(); show(false); }));
  if (kind === 'foil') {
    const s = el('select', { 'aria-label': '底紙', onchange: (e) => { opt.ground = e.target.value; show(false); } });
    s.innerHTML = [['auto', '底紙：白卡'], ['black', '底紙：黑卡'], ['kraft', '底紙：牛皮紙'], ['linen', '底紙：萊妮紙']].map(([v, n]) => `<option value="${v}" ${v === opt.ground ? 'selected' : ''}>${n}</option>`).join('');
    box.append(s);
  }
}
let pumping = false, thumbGen = 0;
function thumbsStale() { thumbGen++; for (const t of thumbs.values()) t.done = false; renderList(); } // 換成攝影棚反射後重畫一次
// 縮圖一次做一張，借用主畫面左下角的一小塊來畫，畫完立刻把主畫面補回去
async function pump() {
  if (pumping) return;
  pumping = true;
  while (queue.length) {
    const q = queue.shift(), t = thumbs.get(`${q.kind}:${q.id}`), gen = thumbGen;
    if (t.done) continue;
    await new Promise((r) => (window.requestIdleCallback || setTimeout)(r, { timeout: 120 }));
    while ((document.hidden || swayT < 2600) && !lost) await new Promise((r) => setTimeout(r, 120)); // 樣卡在動時先不搶效能
    try {
      const saved = [opt.printed, opt.ground]; opt.printed = false; opt.ground = 'auto';
      const m = makeJob(q.kind, q.id, true); [opt.printed, opt.ground] = saved;
      await detailReady(m.pap.detail);
      const r = await compose(m.job), c = cards[3];
      dress(c, r, m); c.userData.key = 'thumb';
      cards.forEach((x, k) => { x.visible = k === 3; });
      c.rotation.set(-0.42, 0.34, 0.05);
      const px = Math.min(TW / renderer.getPixelRatio(), vw, vh);
      renderer.setScissorTest(true); renderer.setViewport(0, 0, px, px); renderer.setScissor(0, 0, px, px);
      const t0 = Math.tan((camera.fov * Math.PI) / 360), whole = ['punch', 'round', 'diecut'].includes(q.id), hh = q.kind === 'paper' ? 0.145 : whole ? 0.56 : 0.245;
      camera.aspect = 1; camera.position.set(0, q.kind === 'paper' || whole ? 0 : 0.13, hh / t0); camera.updateProjectionMatrix();
      renderer.clear(); renderer.render(scene, camera);
      const src = renderer.domElement, s = Math.round(px * renderer.getPixelRatio());
      t.c.getContext('2d').drawImage(src, 0, src.height - s, s, s, 0, 0, TW, TW);
      t.c.classList.add('on');
      if (gen === thumbGen) t.done = true;
      render();
    } catch (e) { console.warn(e); }
  }
  pumping = false;
}

/* ---------- 轉動 ---------- */

{
  let p = null;
  view.addEventListener('pointerdown', (e) => { if (!e.isPrimary) return; p = [e.clientX, e.clientY]; ry += sway; sway = 0; swayT = 1e9; view.setPointerCapture(e.pointerId); });
  view.addEventListener('pointermove', (e) => {
    if (!p || !e.isPrimary) return;
    ry += (e.clientX - p[0]) * 0.008; rx = Math.max(-1.35, Math.min(1.35, rx + (e.clientY - p[1]) * 0.008));
    p = [e.clientX, e.clientY]; invalidate();
  });
  for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, () => { p = null; });
  view.addEventListener('dblclick', () => { rx = -0.32; ry = 0.42; opt.near = false; renderTools(); invalidate(); });
  view.addEventListener('wheel', (e) => { e.preventDefault(); const n = e.deltaY < 0; if (n !== opt.near && Math.abs(e.deltaY) > 8) { opt.near = n; renderTools(); invalidate(); } }, { passive: false });
  view.tabIndex = 0;
  view.addEventListener('keydown', (e) => { const d = { ArrowLeft: [0, -0.12], ArrowRight: [0, 0.12], ArrowUp: [-0.12, 0], ArrowDown: [0.12, 0] }[e.key]; if (!d) return; e.preventDefault(); rx = Math.max(-1.35, Math.min(1.35, rx + d[0])); ry += d[1]; invalidate(); });
}

/* ---------- 開始 ---------- */

fillMenu('materials');
for (const [k, id] of new URLSearchParams(location.search)) { const v = k === 'paper' ? PAPER_ALIAS[id] || id : id; if (KINDS[k]?.items().some((x) => x.id === v)) { kind = k; cur[k] = v; } }
renderKinds(); renderTools();
try {
  setup3D();
  // 樣卡上的字要用網頁字型，最多等 1.5 秒
  await Promise.race([Promise.all([document.fonts.load('600 20px Montserrat', 'Paper'), document.fonts.load('400 20px "Noto Sans TC"', '印刷與紙張的細節值得慢慢看加工')]).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
  renderList();
  show();
  warmDetails(PAPERS.map((p) => p.detail));
  requestAnimationFrame(loop);
  if (innerWidth > 900) $('#list').querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
} catch (e) {
  console.error(e);
  $('#fail').hidden = false;
  renderInfo();
}
window.materials = { invalidate, get scene() { return scene; }, get spot() { return spot; }, set: (x, y) => { rx = x; ry = y; swayT = 1e9; sway = 0; invalidate(); }, ready: () => !queue.length && !pumping, opt };
