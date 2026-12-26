import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PRODUCTS, getProduct, makePanel, BLEED, GSM_OPTIONS, digipakNeeds, bookletOpens, bookletLeaves, plasticMat } from './products.js';
import { BOX_KINDS, CORES, FLUTE } from './boxes.js';
import { PUNCH_DIAS, PUNCH_POS, OVAL_POS, ROUND_R, ROUND_MIN, applyTrim, holeSpots, gapRange, fitRadius } from './trim.js';
import { PAPERS, PAPER_ALIAS, paperSpec, PAPER_GROUPS, FOIL_GROUPS, foilSwatch, paperSwatch, WHITE_MODES, LAMINATIONS, FOILS, FINISHES, COLD_FOILS, COLD_OVER, FOIL3D_WAYS, RAISE_FOILS, TILE_MM, clamp, getDetail, warmDetails, blankCanvas, hexToRgb, rasterize, readPixels, coverage, coverageFromArt, mirrorX, composeBoth, surfaceFromData, createTextureWorker, createPaperMaterial, applySurface } from './textures.js';
import { fillPrints, patternSource } from './patterns.js';
import { sampleCanvas, discCanvas, spreadCanvas } from './sample.js';
import { drawDieline, dielineSVG } from './dieline.js';
import { PART_ROLES } from './layers.js';
import { DIE_ACCEPT, openDie, dieFile, sampleDie, validDie, rescale, foldsLike } from './custom.js';
import { boxUpReady, buildBoxUp } from './boxup.js';
import { foldPanel } from './foldui.js';
import { askDie } from './diedialog.js';
import { ART_ACCEPT, FITS, loadArt, loadPdfPage, reviveArt, drawArt, checkArt } from './artwork.js';
import { FILE_EXT, saveLocal, loadLocal, packProject, unpackProject, safeDoc, safeDie } from './project.js';
import { studioEnvironment, studioHDRI } from './studio.js';
import { getCategory, pageCategory, pageHref, fillMenu } from './catalog.js';

// 這一頁的類別（專輯包裝／一般印刷／刀模包裝／自訂刀模）：只列出該類別的品項。null = 所有類別同頁（以類別膠囊切換）
const PAGE_CAT = pageCategory();

const $ = (s, el = document) => el.querySelector(s);
const DEG = Math.PI / 180;
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

if (window.__PROOFROOM_ARTIFACT__) document.documentElement.setAttribute('data-artifact', '');

// env：環境光（柔光箱反射）強度；key：主光強度；elev：主光仰角；spread：主光照射範圍（弧度，越小桌面邊緣越暗）
// glint：反光板強度——放在鏡頭的鏡射方向上的長條柔光箱，燙金、局部光等亮面會映出一道漸層亮光，其餘部分維持較暗，對比才出得來
const LIGHTS = {
  natural: { name: '商品柔光（預設）', env: 0.5, key: 2.3, elev: 38, spread: 0.5, glint: 2.6 },
  daylight: { name: '窗邊日光', env: 0.35, key: 3.0, elev: 28, spread: 0.45, warm: true, glint: 1.8 },
  grazing: { name: '側光：凸顯壓紋與紙紋', env: 0.25, key: 3.4, elev: 10, spread: 0.8, glint: 0.8 },
  dramatic: { name: '暗調：凸顯燙金與局部光', env: 0.35, key: 0.8, elev: 60, spread: 0.4, glint: 5 },
};
const TABLES = {
  plain: { name: '素面' },
  // scale：凹凸強度；tile：紋理一個重複單位的實際大小（mm），越大紋路越疏
  paper: { name: '紙紋', detail: 'fiber', scale: 0.12, tile: 12 },
  felt: { name: '粗紋卡紙', detail: 'felt', scale: 0.14, tile: 42 },
  linen: { name: '斜紋布', detail: 'twill', scale: 0.14, tile: 60 },
  // 美術紙：霧面、細密的紙面顆粒（grain：顆粒貼圖一個單位 60 mm）＋不重複的深淺斑駁（mottle：強度），顏色依桌面顏色
  artpaper: { name: '美術紙', detail: 'fiber', scale: 0.05, tile: 10, grain: 60, mottle: 0.11 },
  // 板岩：片狀剝離的層理、細顆粒與深淺不一的石片，顏色依桌面（牆面）顏色；紋理大小跟著品項調整（slateTile）
  slate: { name: '板岩', slate: true, scale: 0.5, rough: 0.78, mottle: 0.07 },
};
// 攝影棚環境中主柔光箱的方位角，讓環境反射與主光方向一致
const SOFTBOX_AZ = -37;
// HDRI 的亮度校正與主燈方位（讓 HDRI 裡的主燈和主光陰影方向一致）
const HDRI_GAIN = 1.2;
const HDRI_KEY_AZ = 0;

const FOIL_TYPES = ['foil', 'raisefoil', 'foil3d', 'coldfoil']; // 可以互換的燙箔工法
const TRIMS = ['punch', 'round']; // 裁切類：不用遮罩，直接改外形（js/trim.js）
const SRC_LABEL = { sample: '範例遮罩', upload: '上傳遮罩檔', dark: '擷取圖稿深色處', light: '擷取圖稿淺色處' };

let uid = 1;
function defaultsFor(type) {
  switch (type) {
    case 'foil': return { foil: 'gold' };
    case 'foil3d': return { foil: 'gold', way: 'up', shape: 'flat', depth: FOIL3D_WAYS.up.depth };
    case 'raisefoil': return { foil: 'gold', depth: 0.12 };
    case 'coldfoil': return { foil: 'silver', over: 'art', c1: '#00a0e0', c2: '#e5308a', dir: 'd' };
    case 'punch': return { dia: 5, pos: 'tc', edge: 5, gap: null };
    case 'round': return { r: 5 };
    case 'spotuv': return { raised: 0.3 };
    case 'glitter': return { density: 0.5 };
    case 'emboss': case 'deboss': return { depth: 0.35, soft: 0.6 };
    default: return {};
  }
}
function newLayer(type, extra = {}) {
  return { id: uid++, type, side: 'out', src: 'sample', img: null, imgName: '', invert: false, thr: 0.5, visible: true, open: false, params: defaultsFor(type), ...extra };
}

const state = {
  product: PAGE_CAT ? PRODUCTS.find((p) => p.group === PAGE_CAT.id).id : 'lp12',
  dimsBy: {},
  gsm: 350,
  open: 0, disc: 0.35,
  paper: 'uncoated', paperColor: null, lam: 'soft',
  white: {}, whiteK: 1, whiteArt: {}, // 白墨底：各紙材選的鋪法、濃度、上傳的白墨圖層（鍵同 art）
  foilSide: 'single', // 銀箔卡：單面裱箔（背面白卡）或雙面
  edgeOn: false, edgeColor: '#c9a04a',
  art: { out: null, in: null, disc: null, spreads: [] }, // spreads[i]：歌本第 i 個跨頁（第 2i 與 2i+1 頁）
  discBase: 'silver',
  bleed: true,
  layers: [
    newLayer('foil', { params: { foil: 'gold' } }),
    newLayer('spotuv', { params: { raised: 0.35 } }),
    newLayer('emboss', { params: { depth: 0.35, soft: 0.6 } }),
  ],
  light: 'natural', az: -137, sweep: false, bg: '#333333', soft: 0.3, fill: 0.2, rim: 0.2, tint: 'neutral', focal: 85, ao: 0.8, env: 'hdri', flip: false, tableTex: 'paper', quality: 2048, gobo: 'none', goboSize: 1, goboSoft: 0.35, goboStrength: 0.7, goboRot: 20, wall: false, backWall: false, wallGap: 0.6, wallColor: null, mount: 'clips', hangGap: 0.18, frameTone: 'black',
  die: null, // 自訂刀模的線條來源（ownDies 的代號）
  spreadSaved: null, // 「歌本攤開」構圖暫時改掉的設定，換回其他構圖時還原
  view: '3d', dieSide: 'out', dieArt: true, dieFinish: true, dieSafe: true,
  lid: 0, // 書型盒的封面打開幾度（0 = 闔上）
  bkOpen: 1, // 可翻開的歌本翻開多少（0 = 闔上，1 = 攤平在「攤開頁面」）
  bkFan: 0.6, // 翻開途中其他頁面跟著散開的程度
  // 影片：動畫、鏡頭運動、速度、影格率、首尾相接、自動取景
  video: { anim: 'show', cam: 'push', speed: 1, fps: 30, loop: false, fit: true },
  // 商品照模式：輸出尺寸、構圖、背景
  photo: { size: 'ig45', w: 1080, h: 1350, comp: 'single', cp: {}, bg: 'table', format: 'jpg', batch: false },
};

// 商品照的輸出尺寸（px）
const PHOTO_SIZES = {
  ig11: { name: 'IG 貼文 1:1（1080 × 1080）', w: 1080, h: 1080 },
  ig45: { name: 'IG 貼文 4:5（1080 × 1350）', w: 1080, h: 1350 },
  story: { name: 'IG 限動／Reels 9:16（1080 × 1920）', w: 1080, h: 1920 },
  wide: { name: '橫幅 16:9（1920 × 1080）', w: 1920, h: 1080 },
  shop: { name: '電商主圖 1:1（2000 × 2000）', w: 2000, h: 2000 },
  k4: { name: '4K 橫幅 16:9（3840 × 2160）', w: 3840, h: 2160 },
  a4: { name: '印刷 A4 直式（2480 × 3508）', w: 2480, h: 3508 },
  print: { name: '印刷大圖 3:2（6000 × 4000）', w: 6000, h: 4000 },
  custom: { name: '自訂尺寸' },
};
const PHOTO_BATCH = ['ig11', 'ig45', 'story', 'wide'];

const product = () => getProduct(state.product);
// 開合滑桿：自訂刀模要有折線才能折
const canOpen = () => product().open !== undefined && (!product().foldable || product().foldable(dims()));
const paper = () => PAPERS.find((p) => p.id === state.paper);
// 這個品項可以選的紙：紅包袋用紅包專用紙（紙的原色當底），另外留模造紙給紅色用印的；其他品項不列紅包紙
const papersFor = (P) => (P.redPaper ? [...PAPERS.filter((p) => p.red), PAPERS.find((p) => p.id === 'uncoated')] : PAPERS.filter((p) => !p.red));
const whiteMode = () => state.white[state.paper] || (paper().white && Object.values(state.whiteArt).some(Boolean) ? 'upload' : paper().white) || 'none'; // 已經有白墨圖層的，換到別種紙也照用
// 切邊與沒有印刷的紙面：銀箔卡是白卡紙芯
const coreColor = () => paper().core || state.paperColor || paper().color;
const lamination = () => LAMINATIONS.find((l) => l.id === state.lam);
const dims = () => (state.dimsBy[state.product] ||= { ...product().dims });
const thickness = () => product().thick?.(dims()) ?? (state.gsm * paper().bulk) / 1000; // 浪板依楞型，其他依磅數
// 盒子與站立的折頁立在桌上，不能掛在牆上：牆面場景只對平放的品項有效（偏好設定保留）
const stands = () => ['box', 'custom'].includes(product().group) || !!product().upright?.(dims());
// 多件構圖要在桌面上排開、不能疊起來的：站立的，以及折好的自訂盒子
const onFeet = (P = product(), d = dims()) => !!(P.upright?.(d) || P.bulky?.(d));
const onWall = () => state.wall && !stands();
const hasBackWall = () => state.backWall && stands();
const sideNames = () => product().sides || ['外側', '內側'];

/* ================= 3D 場景 ================= */

const host = $('#view3d');
// 顯示卡資源吃緊時，要求較高的設定可能開不起來：依序降低要求再試，都失敗才放棄（由啟動檢查顯示原因）
const renderer = (() => {
  const base = { antialias: true, preserveDrawingBuffer: true, alpha: true };
  let last;
  for (const o of [base, { ...base, antialias: false }, { ...base, antialias: false, powerPreference: 'low-power' }]) {
    try { return new THREE.WebGLRenderer(o); } catch (e) { last = e; }
  }
  throw last;
})();
// 觸控裝置（手機、平板）最高 1.5 倍解析度，桌機最高 2 倍：畫面差異不大，運算量少很多
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
// 接觸變銳利的柔和陰影（PCSS）：先找出擋住光線的物體離接收面多遠，距離越遠陰影越散開。
// 貼著桌面的邊緣清楚、遠離物件的地方柔和，和真實柔光箱一樣（VSM 只能整片同樣模糊）
renderer.shadowMap.type = THREE.PCFShadowMap;
{
  const N = matchMedia('(pointer: coarse)').matches ? 16 : 32;
  // 主光陰影相機的 far / near 固定為 8（見 updateLight），所以可以直接把深度圖的值換回以 near 為單位的距離
  const PCSS = `
#define PCSS_N ${N}
#define PCSS_K 4.0
float pcssLin( float d ) { return 1.0 / ( 1.0 - d * 0.875 ); }
float pcssNoise( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
vec2 pcssDisk( int i, float rot ) {
  float r = sqrt( ( float( i ) + 0.5 ) / float( PCSS_N ) );
  float a = float( i ) * 2.39996323 + rot;
  return r * vec2( cos( a ), sin( a ) );
}
float pcssShadow( sampler2D map, vec2 mapSize, float lightSize, vec4 c ) {
  vec2 texel = 1.0 / mapSize;
  float rot = pcssNoise( gl_FragCoord.xy ) * 6.2831853;
  float search = lightSize * 2.0;
  float sum = 0.0, cnt = 0.0;
  for ( int i = 0; i < PCSS_N; i ++ ) {
    float d = unpackRGBAToDepth( texture2D( map, c.xy + pcssDisk( i, rot ) * search * texel ) );
    if ( d < c.z ) { sum += pcssLin( d ); cnt += 1.0; }
  }
  if ( cnt == 0.0 ) return 1.0;
  float zB = sum / cnt, zR = pcssLin( c.z );
  float pen = clamp( ( zR - zB ) / zB * lightSize * PCSS_K, 1.2, search );
  float lit = 0.0;
  for ( int i = 0; i < PCSS_N; i ++ ) lit += texture2DCompare( map, c.xy + pcssDisk( i, rot + 1.3 ) * pen * texel, c.z );
  return lit / float( PCSS_N );
}
`;
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const at = chunk.indexOf('float getShadow(');
  const head = chunk.slice(0, at), tail = chunk.slice(at);
  const patched = tail.replace('#if defined( SHADOWMAP_TYPE_PCF )',
    '#if defined( SHADOWMAP_TYPE_PCF )\n\t\t\tshadow = pcssShadow( shadowMap, shadowMapSize, shadowRadius, shadowCoord );\n\t\t#elif defined( PCSS_REPLACED_PCF )');
  if (at > 0 && patched !== tail) THREE.ShaderChunk.shadowmap_pars_fragment = head + PCSS + patched;
}
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 200);
// 以 35 mm 全片幅換算：垂直視角 = 2·atan(12 / 焦距)
const fovFor = (mm) => (2 * Math.atan(12 / mm)) / DEG;
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
// 自由旋轉。OrbitControls 只能左右轉與上下轉，而且上下到正上方、正下方就停住。這裡補上兩件事：
// 1. 上下可以一直轉過頭頂、轉到桌面下方看底部：越過頂點時方位角加 180°、畫面轉 180°，看起來是連續的
// 2. 在畫面四周的邊緣拖曳（或按住 Alt）繞視線轉動；拖曳的方向跟著目前的傾斜換算，往哪拖畫面就往哪轉
let viewRoll = 0; // 弧度，正值 = 畫面內容順時針
{
  const update = controls.update.bind(controls), left = controls._rotateLeft.bind(controls), up = controls._rotateUp.bind(controls);
  const sph = new THREE.Spherical(), off = new THREE.Vector3(), POLE = 0.002;
  const crossPole = () => {
    const d = controls._sphericalDelta, step = d.phi * (controls.enableDamping ? controls.dampingFactor : 1);
    if (!step) return;
    sph.setFromVector3(off.copy(camera.position).sub(controls.target).applyQuaternion(controls._quat));
    const phi = sph.phi + step;
    if (phi > POLE && phi < Math.PI - POLE) return;
    sph.phi = phi <= POLE ? 2 * POLE : Math.PI - 2 * POLE;
    sph.theta += Math.PI;
    d.phi *= -1;
    camera.position.copy(controls.target).add(off.setFromSpherical(sph).applyQuaternion(controls._quatInverse));
    viewRoll = wrapPi(viewRoll + Math.PI);
    syncLevel();
  };
  controls.update = (dt) => { crossPole(); const r = update(dt); if (viewRoll) camera.rotateZ(viewRoll); return r; };
  controls._rotateLeft = (a) => { left(a * Math.cos(viewRoll)); up(-a * Math.sin(viewRoll)); };
  controls._rotateUp = (a) => { up(a * Math.cos(viewRoll)); left(a * Math.sin(viewRoll)); };
  // 要比 OrbitControls 先收到事件，所以用 capture
  const el = renderer.domElement;
  let last = null;
  const angle = (e) => { const b = el.getBoundingClientRect(); return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2); };
  const onRim = (e) => {
    const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, w = clamp(Math.min(b.width, b.height) * 0.06, 22, 44);
    return e.altKey || Math.min(x, y, b.width - x, b.height - y) < w;
  };
  el.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || !onRim(e)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    controls.dispatchEvent({ type: 'start' });
    last = angle(e); el.setPointerCapture(e.pointerId);
  }, true);
  el.addEventListener('pointermove', (e) => {
    if (last === null) { if (!e.buttons) el.classList.toggle('roll', onRim(e)); return; }
    const a = angle(e);
    setRoll(viewRoll + wrapPi(a - last));
    last = a;
  });
  for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => {
    if (last !== null && Math.abs(viewRoll) < 2.5 * DEG) setRoll(0); // 靠近水平時吸附
    last = null;
  });
}
function wrapPi(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
function syncLevel() { $('#level').hidden = Math.abs(viewRoll) < 0.5 * DEG; }
function setRoll(a) {
  viewRoll = wrapPi(a);
  syncLevel();
  controls.update();
  invalidate();
}

const pmrem = new THREE.PMREMGenerator(renderer);
const envs = { studio: pmrem.fromScene(studioEnvironment(), 0.035).texture, hdri: null };
scene.environment = envs.studio;

async function loadHDRI() { envs.hdri = await studioHDRI(pmrem); }
function applyEnv() {
  scene.environment = state.env === 'hdri' && envs.hdri ? envs.hdri : envs.studio;
  updateLight();
  invalidate();
}

// 主光用大角度、柔邊的聚光燈：陰影有方向，桌面也會有自然的明暗衰減
const key = new THREE.SpotLight(0xffffff, 2.3, 0, 0.6, 1, 0);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.002;
scene.add(key, key.target);

// 反光板：長條柔光箱，永遠放在鏡頭對產品的鏡射方向上並往主光那側偏一些，
// 讓亮面（燙金、局部光、上光膜）映出一道漸層亮光；不投射陰影
RectAreaLightUniformsLib.init();
const glint = new THREE.RectAreaLight(0xffffff, 3, 1, 1);
scene.add(glint);
function updateGlint(sweep = 0) {
  const L = LIGHTS[state.light];
  const c = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const r = lightRadius();
  const v = camera.position.clone().sub(c);
  const a = lightAz(sweep);
  // 鏡射方向（桌面法線向上）：水平分量反向、高度不變；再往主光方位偏移，亮光只佔產品的一部分
  const m = new THREE.Vector3(-v.x, v.y, -v.z).setLength(v.length() * 0.9);
  const side = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).multiplyScalar(r * 0.55);
  glint.position.copy(c).add(m).add(side);
  glint.width = r * 2.4; glint.height = r * 1.1;
  glint.lookAt(c);
  glint.intensity = L.glint ?? 0;
  glint.color.set(L.warm ? 0xfff0dc : 0xffffff);
}

// 補光板與輪廓光（都不投射陰影）：
// 補光 = 主光對面的大片白色反光板，把暗面與陰影提亮；陰影色調由補光的顏色決定（攝影常用彩色反光板讓陰影偏冷或偏暖）
// 輪廓光 = 在產品後方、跟著鏡頭的長條燈，讓邊緣與紙張切邊出現一道亮邊，和背景分開
const TINTS = {
  neutral: { name: '中性', fill: 0xffffff, shadow: 0x000000 },
  cool: { name: '冷調（藍灰）', fill: 0xc9dcff, shadow: 0x0a1426 },
  warm: { name: '暖調（琥珀）', fill: 0xffdcb8, shadow: 0x24140a },
};
const fillLight = new THREE.RectAreaLight(0xffffff, 0, 1, 1);
const rimLight = new THREE.RectAreaLight(0xffffff, 0, 1, 1);
scene.add(fillLight, rimLight);
function updateFillRim(sweep = 0) {
  const c = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const r = lightRadius();
  // 補光：主光的對面、低角度（約 22°）
  const la = lightAz(sweep), a = hasBackWall() ? -la : la + Math.PI, e = 22 * DEG;
  fillLight.position.copy(c).add(new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(r * 4));
  fillLight.width = r * 3.2; fillLight.height = r * 2;
  fillLight.lookAt(c);
  fillLight.intensity = state.fill * 1.4;
  fillLight.color.set((TINTS[state.tint] || TINTS.neutral).fill);
  // 輪廓光：鏡頭水平方向的正後方、低角度（約 14°）掠過產品：桌面受光少，產品的邊緣、切邊與立起的面亮起來
  const v = camera.position.clone().sub(c); v.y = 0;
  if (v.lengthSq() < 1e-6) v.set(0, 0, 1);
  v.normalize().negate();
  const re = 14 * DEG;
  rimLight.position.copy(c).add(new THREE.Vector3(v.x * Math.cos(re), Math.sin(re), v.z * Math.cos(re)).multiplyScalar(r * 2.6));
  rimLight.width = r * 3.4; rimLight.height = r * 0.8;
  rimLight.lookAt(c);
  rimLight.intensity = state.rim * 16;
}

// 桌面
// 桌面稍微往後推，接觸陰影才不會閃爍；不能反過來把陰影往前拉，會蓋到貼著桌面的薄紙
const table = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0xd8d8d6, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 1 }));
// 紙面的深淺斑駁在著色器裡以桌面座標計算（扭曲的多層 simplex noise），整張桌面都不會重複，也沒有格狀的規律
const MOTTLE_GLSL = `
uniform float uMottle;
varying vec2 vTP;
vec3 mPermute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float mSnoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = mPermute(mPermute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 a0 = x - floor(x + 0.5);
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
float mFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) { s += a * mSnoise(p); p = r * p * 2.03 + vec2(7.1, 3.7); a *= 0.5; }
  return s;
}
float mottle(vec2 mm) {
  vec2 p = mm / 45.0;
  vec2 q = vec2(mFbm(p), mFbm(p + vec2(5.2, 1.3)));
  return 0.7 * mFbm(p + 1.6 * q) + 0.3 * mFbm(mm / 7.0);
}`;
const mottleAmount = { value: 0 };
// axes：斑駁依哪個平面的座標計算（桌面 xz、背後的牆 xy）
const mottled = (m, axes) => { m.onBeforeCompile = (sh) => {
  sh.uniforms.uMottle = mottleAmount;
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', 'varying vec2 vTP;\nvoid main() {')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvTP = (modelMatrix * vec4(transformed, 1.0)).' + axes + ' * 100.0;');
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', MOTTLE_GLSL + '\nvoid main() {')
    .replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.rgb *= 1.0 + uMottle * mottle(vTP);');
}; m.customProgramCacheKey = () => `mottled-${axes}`; };
mottled(table.material, 'xz');
table.rotation.x = -Math.PI / 2;
table.receiveShadow = true;
scene.add(table);
// 盒子背後的牆（構圖步驟的「背後牆面」）：立在桌面上，正面朝前。轉到牆後方時看不到它，不會擋住商品
const backWall = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).translate(0, 100, 0), new THREE.MeshStandardMaterial({ color: 0xd8d8d6, roughness: 0.95 }));
mottled(backWall.material, 'xy');
backWall.receiveShadow = true;
backWall.visible = false;
scene.add(backWall);
function updateBackWall() {
  backWall.visible = hasBackWall() && backdrop() === 'table';
  backWall.material.color.set(state.wallColor || state.bg);
  if (document.activeElement !== $('#wall-color')) $('#wall-color').value = state.wallColor || state.bg;
  if (bounds.isEmpty()) return;
  // 距離以盒子的大小為單位，換尺寸時比例不變
  const d = dims();
  backWall.position.z = bounds.min.z - 0.01 - (state.wallGap * Math.max(d.w, d.h, d.d || 0)) / 100;
}
// 光源的方位角：背後有牆時光不能從牆後面來，自動換到同一側的前方
function lightAz(sweep = 0) {
  const a = (state.az + sweep) * DEG;
  return hasBackWall() ? Math.atan2(Math.sin(a), Math.max(Math.abs(Math.cos(a)), 0.45)) : a;
}
// 商品照的純白／透明背景：不畫桌面，只留下主光陰影（接觸陰影另外疊加）
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.3 }));
catcher.rotation.x = -Math.PI / 2;
catcher.position.y = 0.00005;
catcher.receiveShadow = true;
catcher.visible = false;
scene.add(catcher);

/* ---------- 接觸陰影：由下往上拍深度圖再模糊，形成物件周圍柔和的暗角 ---------- */

const contact = (() => {
  const RT = 256;
  const target = new THREE.WebGLRenderTarget(RT, RT);
  const targetBlur = new THREE.WebGLRenderTarget(RT, RT);
  target.texture.generateMipmaps = targetBlur.texture.generateMipmaps = false;
  const group = new THREE.Group();
  group.position.y = 0.0002;
  const planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2);
  const plane = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ map: target.texture, transparent: true, depthWrite: false, opacity: 0.55 }));
  plane.renderOrder = 1;
  plane.scale.y = -1;
  group.add(plane);
  const blurPlane = new THREE.Mesh(planeGeo);
  blurPlane.visible = false;
  group.add(blurPlane);
  const cam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, 1);
  cam.rotation.x = Math.PI / 2;
  group.add(cam);
  scene.add(group);

  const depthMat = new THREE.MeshDepthMaterial();
  depthMat.userData.darkness = { value: 1.2 };
  depthMat.onBeforeCompile = (sh) => {
    sh.uniforms.darkness = depthMat.userData.darkness;
    sh.fragmentShader = 'uniform float darkness;\n' + sh.fragmentShader.replace(
      'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
      'gl_FragColor = vec4( vec3( 1.0 ), ( 1.0 - fragCoordZ ) * darkness );' // 顏色由接觸陰影平面的 color 決定（陰影色調）
    );
  };
  depthMat.depthTest = depthMat.depthWrite = false;
  const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
  const vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
  hBlur.depthTest = vBlur.depthTest = false;

  function blurOnce(amount) {
    blurPlane.visible = true;
    blurPlane.material = hBlur;
    hBlur.uniforms.tDiffuse.value = target.texture;
    hBlur.uniforms.h.value = amount / RT;
    renderer.setRenderTarget(targetBlur);
    renderer.render(blurPlane, cam);
    blurPlane.material = vBlur;
    vBlur.uniforms.tDiffuse.value = targetBlur.texture;
    vBlur.uniforms.v.value = amount / RT;
    renderer.setRenderTarget(target);
    renderer.render(blurPlane, cam);
    blurPlane.visible = false;
  }

  function update(box, softness) {
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const ext = Math.max(size.x, size.z) * 1.35 + 0.4;
    group.position.x = c.x; group.position.z = c.z;
    plane.scale.set(ext, -1, ext);
    blurPlane.scale.set(ext, 1, ext);
    cam.left = cam.bottom = -ext / 2; cam.right = cam.top = ext / 2;
    cam.far = Math.max(0.25, size.y * 1.6);
    cam.updateProjectionMatrix();

    const bg = scene.background, fog = scene.fog;
    scene.background = null; scene.fog = null;
    const tableWas = table.visible, wallWas = backWall.visible;
    plane.visible = false; table.visible = false; backWall.visible = false; hangLines.visible = false;
    scene.overrideMaterial = depthMat;
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, cam);
    scene.overrideMaterial = null;
    // 多次小半徑模糊疊加（寬度約為單次的 √n 倍），避免大半徑取樣產生條紋
    const passes = 2 + Math.round(softness * 6);
    for (let i = 0; i < passes; i++) blurOnce(1.4);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(alpha);
    scene.background = bg; scene.fog = fog;
    plane.visible = true; table.visible = tableWas; backWall.visible = wallWas; hangLines.visible = true;
  }
  const setTint = (hex) => plane.material.color.set(hex);
  setTint(0x000000);
  // 從桌面下方看時不畫（桌面是單面的，從下面看得到盒底）
  const show = (v) => { group.visible = v; };
  return { update, setTint, show };
})();

// 紙的切邊與歌本內頁塊：俯看時側面幾乎垂直於畫面，深度測試在這種陡峭面上不準，
// 會在上方的印刷面透出一條條白色虛線。依斜率把深度往後推（平面不受影響）
const behind = { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 };
const mats = {
  out: createPaperMaterial(),
  in: createPaperMaterial(),
  edge: new THREE.MeshStandardMaterial({ roughness: 0.92, ...behind }),
  core: new THREE.Color(CORES.kraft[1]), // 浪板芯紙的顏色
  plain: new THREE.MeshStandardMaterial({ roughness: 0.88 }), // 未印刷的紙（口袋、書脊）
  page: new THREE.MeshStandardMaterial({ color: 0xf3f2ec, roughness: 0.9, ...behind }), // 歌本內頁切口
  paperPlain: (() => { // 未印刷但保留紙紋的紙面（例如 Digipak 書背內側）
    const m = createPaperMaterial();
    const flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    flat.needsUpdate = true;
    m.normalMap = flat;
    m.metalness = 0; m.clearcoat = 0;
    return m;
  })(),
};

const labelTex = new THREE.CanvasTexture(discCanvas('vinyl'));
labelTex.colorSpace = THREE.SRGBColorSpace; labelTex.anisotropy = 8;
const LABEL_PX = labelTex.image.width; // 上傳的圓標畫成跟範例同尺寸
// 換圖時尺寸若不同要先釋放：three.js 只會覆寫原本配置的大小，新圖會只佔一角
function setLabelImage(img) {
  const old = labelTex.image;
  if (old.width !== img.width || old.height !== img.height) labelTex.dispose();
  labelTex.image = img;
  labelTex.needsUpdate = true;
}

// 光碟印刷面：印刷色 + 金屬度/粗糙度。銀底時，圖稿透明（未印刷）處為金屬銀
const discTex = (() => {
  const S = 2048; // 120 mm 光碟約 17 px/mm，高於 300 dpi 圖稿（1417 px），大尺寸輸出時印刷面也清楚
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const map = new THREE.CanvasTexture(mk()), orm = new THREE.CanvasTexture(mk());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = orm.anisotropy = 8;
  return { map, orm, S };
})();

function composeDisc() {
  const { S } = discTex;
  const art = mkCanvas(S);
  const a = state.art.disc;
  if (a) drawArt(art.getContext('2d'), a, 120, 120, 0, 0, 0, S, S);
  else art.getContext('2d').drawImage(discCanvas('cd'), 0, 0, S, S);
  const silver = state.discBase === 'silver';
  const cm = mkCanvas(S), cx = cm.getContext('2d');
  cx.fillStyle = silver ? '#d4d6db' : '#f3f2ee';
  cx.fillRect(0, 0, S, S);
  cx.drawImage(art, 0, 0);
  const src = art.getContext('2d').getImageData(0, 0, S, S).data;
  const om = mkCanvas(S), ox = om.getContext('2d');
  const img = ox.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const ink = src[i * 4 + 3] / 255;
    const metal = silver ? 1 - ink : 0;
    img.data[i * 4] = 255;
    img.data[i * 4 + 1] = (silver ? 0.26 + ink * 0.3 : 0.5) * 255;
    img.data[i * 4 + 2] = metal * 255;
    img.data[i * 4 + 3] = 255;
  }
  ox.putImageData(img, 0, 0);
  discTex.map.image = cm; discTex.orm.image = om;
  discTex.map.needsUpdate = discTex.orm.needsUpdate = true;
}
function mkCanvas(S) { const c = document.createElement('canvas'); c.width = c.height = S; return c; }

let layout = null;
let curStep = 'sec-product', lastStep = 'sec-product'; // 目前的步驟、離開輸出畫面時要回去的步驟（見 showStep）
let builtComp = 'single'; // 畫面上目前的擺法
let productObj = null;
let offset = null;
const bounds = new THREE.Box3();

// 同一件擺在很多位置：每個零件只畫一次、由顯示卡重複（InstancedMesh），幾十件也不會變慢。
// src：parent 底下已擺好的一件（會被移除）；spots：[x, y] 位移
function instanceTiles(parent, src, spots) {
  parent.updateMatrixWorld(true);
  const inv = parent.matrixWorld.clone().invert(), local = new THREE.Matrix4(), m = new THREE.Matrix4();
  src.traverseVisible((o) => {
    if (!o.isMesh) return;
    local.multiplyMatrices(inv, o.matrixWorld);
    const im = new THREE.InstancedMesh(o.geometry, o.material, spots.length);
    im.renderOrder = o.renderOrder;
    // 鏡像的零件（行列式為負）：鏡像放在物件本身，three.js 才會判斷對正反面
    const mirror = local.determinant() < 0;
    if (mirror) im.scale.x = -1;
    spots.forEach(([x, y], i) => {
      m.makeTranslation(x, y, 0).multiply(local);
      if (mirror) m.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));
      im.setMatrixAt(i, m);
    });
    parent.add(im);
  });
  parent.remove(src);
}
// 打光範圍的半徑：依取景範圍；排滿畫面的構圖四周還有件，光要照得更開，亮度才均勻
const lightRadius = () => (bounds.isEmpty() ? 2 : (bounds.getSize(new THREE.Vector3()).length() / 2) * (productObj?.userData.spreadLight || 1));
function disposeTree(o) {
  o.traverse((c) => { if (c.geometry) c.geometry.dispose(); if (c.isInstancedMesh) c.dispose(); });
}

// all：連平常不算進取景的部分（例如抽出的唱片）也算進去，動畫取景用
function boundsOf(root, all = false) {
  const box = new THREE.Box3(), tmp = new THREE.Box3();
  root.updateMatrixWorld(true);
  const walk = (o) => {
    if (o.userData.bleed || (o.userData.noBounds && !all)) return; // bleed：排到畫面外的件，不影響取景
    if (o.isMesh && o.material !== undefined) {
      o.geometry.computeBoundingBox();
      tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      box.union(tmp);
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return box;
}

/* ---------- 歌本翻頁 ---------- */

function syncPageSlider() {
  const on = bookletOpens(dims());
  const was = $('#hs-bk').hidden;
  $('#hs-bk').hidden = $('#hs-fan').hidden = !on;
  // 滑桿列變長或變短時，輸出畫面的取景框要重新讓位
  if (was === on && state.view === 'photo') requestAnimationFrame(resize);
}

// 內頁頁面的材質：每個跨頁一張貼圖（上傳的圖稿或範例），左半是偶數頁、右半是奇數頁。
// 只有看得到的頁面會要求；攤開要展示的跨頁用高解析度，散開途中的其他頁面用較低解析度；
// 用不到的跨頁在下次重建時釋放
const spreadMats = new Map();
let spreadUsed = new Set();
function pageArt(page, hi) {
  const i = Math.floor(page / 2); // 第 2i 頁與 2i+1 頁屬於第 i 個跨頁
  const id = `${i}${hi ? 'h' : 'l'}`;
  spreadUsed.add(id);
  const d = dims(), pap = paper(), a = state.art.spreads[i];
  const key = `${a ? artId(a) : 's'}|${d.pages}|${d.bkBind}|${d.bw}x${d.bh}|${state.paper}|${state.paperColor}|${state.bleed}`;
  const hit = spreadMats.get(id);
  if (hit && hit.key === key) return hit.mat;
  if (hit) { hit.mat.map.dispose(); hit.mat.dispose(); }
  const W = hi ? 1536 : 640, H = Math.round((W * d.bh) / (2 * d.bw));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = coreColor(); ctx.fillRect(0, 0, W, H);
  if (a) {
    drawArt(ctx, a, 2 * d.bw, d.bh, state.bleed ? BLEED : 0, 0, 0, W, H, true); // 含出血時裁掉四邊 3 mm
  } else ctx.drawImage(spreadCanvas(i, d.pages, W, H, d.bkBind === 'right'), 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: lamination().rough ?? pap.rough });
  spreadMats.set(id, { mat, key });
  return mat;
}
function releaseSpreads() {
  for (const [i, e] of spreadMats) if (!spreadUsed.has(i)) { e.mat.map.dispose(); e.mat.dispose(); spreadMats.delete(i); }
}

function rebuildGeometry(frame, recenter = frame) {
  spreadUsed = new Set();
  if (productObj) { scene.remove(productObj); disposeTree(productObj); }
  const P = product(), t = thickness();
  syncCore();
  syncPageSlider();
  const k = {
    plastic: plasticMat, d: dims(), t, open: state.open, lid: state.lid, discOut: state.disc, bkOpen: state.bkOpen, bkFan: state.bkFan, discLift: anim.discLift, pageArt, labelTex, discTex,
    plainMat: mats.plain, pageMat: mats.page, paperMat: mats.paperPlain,
    layout, mats,
    // 展開圖貼圖的寬度（px）：依即將產生的材質解析度計算，不讀目前的貼圖（換版面時暫時是 1 px 的素色紙）
    texW: Math.max(2, Math.round(layout.W * ppmFor())),
    piece: (id) => layout.pieces.find((q) => q.id === id),
    mk: (id, tt = t, opts) => {
      const p = layout.pieces.find((q) => q.id === id);
      return { obj: makePanel(p, layout, tt, mats, p.r || 0, opts), w: p.w, h: p.h };
    },
  };
  // 平放在桌面上：物件的 +Z（正面）朝上；翻面則繞縱軸轉 180°
  // 商品照模式可以擺多件（構圖），每件有自己的開合、翻面、位置與旋轉
  const instance = (ov = {}) => {
    const flipper = new THREE.Group();
    const upright = P.upright?.(k.d, ov.open ?? k.open), flipped = ov.flip ?? state.flip;
    // 站立的物件（例如直立的紙盒）翻面時繞垂直軸轉，看背面而不是倒過來
    flipper.rotation[upright ? 'z' : 'y'] = flipped ? Math.PI : 0;
    // 裱框掛在牆上時，唱片／光碟收在封套裡
    const framed = onWall() && state.mount.startsWith('frame');
    const make = ov.make ?? anim.make, q = { ...k, flipped, onWall: onWall(), open: ov.open ?? k.open, lid: ov.lid ?? k.lid, discOut: ov.disc ?? (framed ? 0 : k.discOut), bkOpen: ov.bkOpen ?? k.bkOpen, discLift: ov.lift ?? k.discLift };
    if (make >= 0) {
      const o = buildBoxUp(P.id, q, make);
      o.position.set(-offset.x * 100, offset.z * 100, 0); // 對齊原本盒子的位置
      flipper.add(o);
    } else flipper.add(P.build(q));
    const placed = flipped && !upright ? settle(flipper) : flipper;
    return onWall() && !upright ? mountOnWall(placed) : placed;
  };
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;
  builtComp = activeComp();
  if (builtComp !== 'single') arrange(root, instance, builtComp);
  else { const one = new THREE.Group(); one.add(instance()); root.add(one); root.userData.items = [one]; }
  root.scale.setScalar(0.01);
  root.traverse((o) => { if (o.isMesh) { const u = Array.isArray(o.material) ? {} : o.material.userData; o.castShadow = !u.noShadow; o.receiveShadow = !u.noReceive; } });
  if (recenter || !offset) {
    const b = boundsOf(root);
    // 懸浮構圖的桌面固定在本地 z = 0（物件最低點不貼桌）
    offset = new THREE.Vector3(-(b.min.x + b.max.x) / 2, (root.userData.floor ? 0.0004 : -b.min.y + 0.0004) + hangLift(), -(b.min.z + b.max.z) / 2);
  }
  // 開合途中最低點會變（彈簧折的谷線、紅包袋的封口）：單件每次都重新貼齊桌面，不會陷進去
  else if (builtComp === 'single') offset.y = -boundsOf(root).min.y + 0.0004 + hangLift();
  root.position.copy(offset);
  releaseSpreads();
  scene.add(root);
  invalidate();
  productObj = root;
  // 動畫進行中取景範圍固定為整段動畫的範圍，燈光與鏡頭不會跟著每一格的外形跳動
  bounds.copy(anim.bounds || boundsOf(root));
  updateSlateTile();
  updateHangLines();
  updateBackWall();
  updateLight();
  if (!anim.applying) updateContactShadow(); // 動畫套用姿勢後才更新接觸陰影
  // frame：true = 重新取景（換品項）；'keep' = 維持目前的角度，只調整遠近（改尺寸、換擺放）；或指定視角名稱
  if (frame === 'keep') reframeKeep();
  else if (frame) setView(typeof frame === 'string' ? frame : homeView(), true);
}

/* ---------- 翻面後放穩 ---------- */

// 打開的對折卡、Digipak、雙開封套翻過來時，原本貼桌面的那片在上方，只剩一條邊碰到桌面而懸空。
// 依實際外形在翻面軸的垂直面上「滾」到穩定的姿勢：重心落在兩個接觸點之間為止（例如帳篷狀，以兩個邊緣撐住）。
// 各網格自身外框的 8 個角換到 root 的座標後投影成 2D（proj 回傳 [橫向, 向上]）；重心以薄片面積加權
function supportPoints(root, proj) {
  root.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3(), s = new THREE.Vector3();
  let wx = 0, wy = 0, ws = 0;
  const walk = (o) => {
    if (o.userData.noBounds || !o.visible) return; // 抽出的唱片／光碟等不計（與取景範圍一致）
    if (o.userData.support) { // 折頁是一整張網格，改用各頁的四角
      for (const { pts: q, w } of o.userData.support) {
        for (const p of q) { const r = proj(v.set(...p).applyMatrix4(o.matrixWorld)); pts.push(r); wx += (r[0] * w) / q.length; wy += (r[1] * w) / q.length; }
        ws += w;
      }
      return;
    }
    if (o.isMesh && o.material !== undefined) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      b.getSize(s);
      const [a, c] = [s.x, s.y, s.z].sort((p, q) => q - p);
      const w = a * c || 1e-9;
      let cx = 0, cy = 0;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(o.matrixWorld);
        const p = proj(v);
        pts.push(p); cx += p[0] / 8; cy += p[1] / 8;
      }
      wx += cx * w; wy += cy * w; ws += w;
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
  return { pts, com: ws ? [wx / ws, wy / ws] : [0, 0] };
}

// 從目前的姿勢開始，繞最低的接觸點往重心那一側滾，直到另一個點碰到桌面；重複到重心落在接觸範圍內。
// 回傳總共要轉的角度（2D 逆時針，弧度）
function restAngle(pts, com) {
  if (!pts.length) return 0;
  let xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const eps = span * 1e-4;
  let P = pts.map((p) => [...p]), C = [...com], total = 0;
  for (let it = 0; it < 12; it++) {
    const minY = Math.min(...P.map((p) => p[1]));
    const touch = P.filter((p) => p[1] < minY + eps);
    xs = touch.map((p) => p[0]);
    const xl = Math.min(...xs), xr = Math.max(...xs);
    if (C[0] >= xl - eps && C[0] <= xr + eps) break;
    const right = C[0] > xr;
    const piv = touch.find((p) => p[0] === (right ? xr : xl));
    let best = Infinity;
    for (const p of P) {
      const dx = (p[0] - piv[0]) * (right ? 1 : -1), dy = p[1] - piv[1];
      if (dx > eps) best = Math.min(best, Math.atan2(dy, dx));
    }
    if (!Number.isFinite(best)) break;
    const a = right ? -best : best, ca = Math.cos(a), sa = Math.sin(a);
    const rot = (p) => { const x = p[0] - piv[0], y = p[1] - piv[1]; return [piv[0] + x * ca - y * sa, piv[1] + x * sa + y * ca]; };
    P = P.map(rot); C = rot(C);
    total += a;
  }
  return total;
}

// 翻面（繞 y 軸）後的物件放穩：在 xz 平面滾到穩定的角度，最低點貼齊 z = 0
function settle(obj) {
  const { pts, com } = supportPoints(obj, (v) => [v.x, v.z]);
  const g = new THREE.Group();
  g.add(obj);
  g.rotation.y = -restAngle(pts, com); // 繞 +y 轉 a ＝ xz 平面上逆時針轉 -a
  g.position.z = -boundsOf(g).min.z;
  return g;
}

/* ---------- 商品照構圖 ---------- */

// 依品項列出可用的構圖。open：可開合；disc：可取出唱片／光碟
// 牆面只留適合掛著的構圖。用鋼索吊著時只能同一排：上下排開（對角、闔上＋打開、歌本攤開）時，
// 下面那件的鋼索會橫過上面那件；扇形、錯位、疊放、懸浮與台座會互相卡住。
// 貼牆與裱框沒有鋼索，可以對角排，但打開或抽出唱片的擺法不適用
const WALL_COMPS = ['single', 'pair', 'reveal', 'revealPair'];
const FLUSH_COMPS = ['single', 'pair', 'diag'];
function compositionsFor(P, d) {
  const all = allCompositions(P, d);
  if (!onWall()) return all;
  const ok = state.mount === 'clips' ? WALL_COMPS : FLUSH_COMPS;
  return all.filter(([k]) => ok.includes(k));
}
function allCompositions(P, d) {
  const list = [['single', '單品（依目前的開合與視角）'], ['pair', '正反面並排'], ['diag', '對角雙件']];
  if (canOpen()) list.push(['openClosed', `${P.book?.(d) ? '闔上＋翻開封面' : P.own ? '折起＋攤平' : '闔上＋打開'}（${onFeet(P, d) ? '並排' : '對角'}）`]);
  if (P.disc !== undefined) list.push(['reveal', '唱片／光碟抽出一半'], ['revealPair', '一件收好＋一件抽出（並排）']);
  if (P.id === 'digipak' && d.booklet !== 'none') list.push(['spread', '歌本攤開（黏貼式，參考圖）']);
  const up = onFeet(P, d); // 立著的盒子不疊起來，改成在桌面上排開
  list.push(['fan', up ? '多件弧形排列' : '多件扇形堆疊'], ['stagger', up ? '前後錯開排列' : '錯位排列'], ['tile', '多張平鋪（排滿畫面）']);
  if (P.group === 'print' && !up) list.push(['stack', '一疊＋一張展示']);
  if (P.group !== 'print' || !up) list.push(['float', '懸浮']); // 站立的折頁前後很深，懸浮時會互相穿過
  list.push(['podium', '放在台座上']);
  return list;
}

// 構圖的可調參數。位置是單件寬（W）或高（H）的倍數，換尺寸也適用；介面上換算成 mm 顯示。
// 預設值就是原本固定的擺法
const COMP_PARAMS = {
  pair: [
    { k: 'gap', name: '間距', min: 0, max: 0.8, step: 0.01, def: 0.12, unit: 'W' },
    { k: 'dy', name: '前後錯開', min: -1, max: 1, step: 0.01, def: 0, unit: 'H' },
  ],
  diag: [
    { k: 'dx', name: '左右距離', min: -1.5, max: 1.5, step: 0.01, def: 0.56, unit: 'W' },
    { k: 'dy', name: '前後距離', min: -2, max: 2, step: 0.01, def: 1.16, unit: 'H' },
    { k: 'rot2', name: '第二件角度', min: -90, max: 90, step: 1, def: 0, unit: 'deg' },
    { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: 0, unit: 'deg' },
    { k: 'sides', name: '正反面', def: 'same', choices: [['same', '兩件同一面'], ['back2', '第二件翻面'], ['back1', '第一件翻面']] },
  ],
  fan: [
    { k: 'count', name: '件數', min: 2, max: 7, step: 1, def: 3, unit: 'n' },
    { k: 'spread', name: '展開角度', min: -120, max: 120, step: 1, def: 20, unit: 'deg' },
    { k: 'sx', name: '左右錯開', min: -1.5, max: 1.5, step: 0.01, def: 0.16, unit: 'W' },
    { k: 'sy', name: '前後錯開', min: -1.5, max: 1.5, step: 0.01, def: -0.05, unit: 'H' },
    { k: 'pivot', name: '轉軸', def: 'center', choices: [['center', '各自中心'], ['corner', '左下角（像手牌）'], ['bottom', '下緣中點']] },
    { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: -4, unit: 'deg' },
    { k: 'sides', name: '正反面', def: 'front', choices: [['front', '全部正面'], ['alt', '正反交錯'], ['top', '最上面翻面']] },
  ],
  tile: [
    { k: 'gx', name: '左右間距', min: 0, max: 1, step: 0.01, def: 0.2, unit: 'M' },
    { k: 'gy', name: '前後間距', min: 0, max: 1, step: 0.01, def: 0.2, unit: 'M' },
    { k: 'shift', name: '每排錯開', min: -0.5, max: 0.5, step: 0.01, def: 0.21, unit: 'pct' },
    { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: 35, unit: 'deg' },
    { k: 'lift', name: '離桌高度', min: 0, max: 0.4, step: 0.005, def: 0.05, unit: 'M' },
    { k: 'sides', name: '正反面', def: 'front', choices: [['front', '全部同一面'], ['row', '每排交錯'], ['check', '逐張交錯']] },
  ],
  // when：只在某些選項下顯示（例如斜靠時才有傾斜角度）
  stack: [
    { k: 'count', name: '疊的張數', min: 2, max: 40, step: 1, def: 14, unit: 'n', label: '張' },
    { k: 'mess', name: '散亂程度', min: 0, max: 1, step: 0.05, def: 0.25, unit: 'pct' },
    { k: 'show', name: '展示卡', def: 'lean', choices: [['lean', '斜靠在疊上'], ['flat', '平放（可移動）'], ['none', '不放']] },
    { k: 'tilt', name: '傾斜角度', min: 3, max: 60, step: 1, def: 10, unit: 'deg', when: (c) => c.show === 'lean' },
    { k: 'dx', name: '左右位置', min: -1.5, max: 1.5, step: 0.01, def: 0.3, unit: 'W', when: (c) => c.show === 'flat' },
    { k: 'dy', name: '前後位置', min: -1.5, max: 1.5, step: 0.01, def: -0.35, unit: 'H', when: (c) => c.show === 'flat' },
    { k: 'rot2', name: '展示卡角度', min: -90, max: 90, step: 1, def: 16, unit: 'deg', when: (c) => c.show === 'flat' },
    { k: 'side2', name: '展示卡顯示', def: 'back', choices: [['back', '背面'], ['front', '正面']], when: (c) => c.show !== 'none' },
    { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: -8, unit: 'deg' },
  ],
  float: [
    { k: 'count', name: '件數', min: 1, max: 4, step: 1, def: 2, unit: 'n' },
    { k: 'lift', name: '離桌高度', min: 0.05, max: 1.5, step: 0.01, def: 0.3, unit: 'H' },
    { k: 'rise', name: '高低差', min: -1, max: 1, step: 0.01, def: 0.25, unit: 'H' },
    { k: 'sx', name: '左右錯開', min: -1.5, max: 1.5, step: 0.01, def: 0.55, unit: 'W' },
    { k: 'sy', name: '前後錯開', min: -1.5, max: 1.5, step: 0.01, def: -0.2, unit: 'H' },
    { k: 'tilt', name: '前後傾斜', min: -60, max: 60, step: 1, def: 22, unit: 'deg' },
    { k: 'roll', name: '左右傾斜', min: -60, max: 60, step: 1, def: -10, unit: 'deg' },
    { k: 'spin', name: '每件角度差', min: -60, max: 60, step: 1, def: -14, unit: 'deg' },
    { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: 0, unit: 'deg' },
    { k: 'sides', name: '正反面', def: 'alt', choices: [['front', '全部正面'], ['alt', '正反交錯']] },
  ],
  podium: [
    { k: 'shape', name: '台座形狀', def: 'cyl', choices: [['cyl', '圓柱'], ['box', '方塊'], ['round', '圓角方塊'], ['steps', '高低兩座（圓柱）']] },
    { k: 'size', name: '台面大小', min: 0.6, max: 2.5, step: 0.01, def: 1.3, unit: 'M' },
    { k: 'height', name: '台座高度', min: 0.05, max: 1.5, step: 0.01, def: 0.35, unit: 'M' },
    { k: 'tone', name: '台座顏色', def: 'table', choices: [['table', '同桌面（稍亮）'], ['white', '白色'], ['grey', '淺灰'], ['black', '黑色']] },
    { k: 'load', name: '台上擺放', def: 'one', choices: [['one', '單件'], ['two', '兩件錯開'], ['stack', '一小疊']] },
    { k: 'rot2', name: '物件角度', min: -90, max: 90, step: 1, def: -12, unit: 'deg' },
  ],
};
// 錯位排列：和扇形同一套參數，只是預設成不旋轉、斜向錯開、正反交錯
COMP_PARAMS.stagger = COMP_PARAMS.fan.map((q) => ({ ...q, def: { count: 4, spread: 0, sx: 0.2, sy: -0.24, rot: -18, sides: 'alt' }[q.k] ?? q.def }));
// 立著的盒子：另一套參數與預設值，每件都放在桌面上
COMP_PARAMS.fanUp = [
  { k: 'count', name: '件數', min: 2, max: 7, step: 1, def: 3, unit: 'n' },
  { k: 'spread', name: '展開角度', min: -120, max: 120, step: 1, def: 44, unit: 'deg' },
  { k: 'sx', name: '左右距離', min: 0.2, max: 2.5, step: 0.01, def: 1.22, unit: 'W' },
  { k: 'arc', name: '中央後退', min: -2, max: 2, step: 0.01, def: 0.35, unit: 'H' },
  { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: 0, unit: 'deg' },
  { k: 'sides', name: '正反面', def: 'front', choices: [['front', '全部正面'], ['alt', '正反交錯']] },
];
// 懸浮的盒子有厚度，左右要離開一個盒寬以上，兩件才不會插在一起
COMP_PARAMS.floatUp = COMP_PARAMS.float.map((q) => ({ ...q, def: { sx: 1.25, sy: 0, rise: 0.18, tilt: 12, roll: -8 }[q.k] ?? q.def }));
COMP_PARAMS.staggerUp = [
  { k: 'count', name: '件數', min: 2, max: 7, step: 1, def: 3, unit: 'n' },
  { k: 'sx', name: '左右錯開', min: -2, max: 2, step: 0.01, def: 0.72, unit: 'W' },
  { k: 'sy', name: '前後錯開', min: -3, max: 3, step: 0.01, def: -1.2, unit: 'H' },
  { k: 'spread', name: '展開角度', min: -120, max: 120, step: 1, def: 0, unit: 'deg' },
  { k: 'rot', name: '整體旋轉', min: -90, max: 90, step: 1, def: 0, unit: 'deg' },
  { k: 'sides', name: '正反面', def: 'front', choices: [['front', '全部正面'], ['alt', '正反交錯']] },
];
COMP_PARAMS.tileUp = COMP_PARAMS.tile.map((q) => (q.k === 'lift' ? { ...q, def: 0 } : q));
const compKey = (comp) => (COMP_PARAMS[comp + 'Up'] && onFeet() ? comp + 'Up' : comp);
// 固定的偽隨機（同一組參數每次排出來都一樣）
const jitter = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
const PODIUM_TONES = { white: '#f2f0eb', grey: '#b9b7b2', black: '#1d1d1f' };
let compUnit = { W: 100, H: 100 }; // 最近一次排構圖時單件的寬高（mm），介面換算距離用
function compParams(comp) {
  const key = compKey(comp), defs = COMP_PARAMS[key] || [];
  const cur = (state.photo.cp[key] ||= {});
  for (const q of defs) if (!(q.k in cur)) cur[q.k] = q.def;
  return cur;
}
// 兩個旋轉後的矩形（中心 x、y，寬 w、高 h，角度 deg）是否重疊：分離軸檢查
function rectsOverlap(a, b) {
  const corners = (r) => {
    const c = Math.cos(r.deg * DEG), s = Math.sin(r.deg * DEG);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [r.x + (c * u * r.w - s * v * r.h) / 2, r.y + (s * u * r.w + c * v * r.h) / 2]);
  };
  const A = corners(a), B = corners(b);
  return [a.deg, a.deg + 90, b.deg, b.deg + 90].every((d) => {
    const ax = Math.cos(d * DEG), ay = Math.sin(d * DEG);
    const pa = A.map(([x, y]) => x * ax + y * ay), pb = B.map(([x, y]) => x * ax + y * ay);
    return Math.max(...pa) > Math.min(...pb) + 0.01 && Math.max(...pb) > Math.min(...pa) + 0.01;
  });
}

// 立著的盒子不能互相穿過、也不疊起來：重疊時整組等比例往外移，直到都分開
function apart(list) {
  for (let i = 0; i < 80 && list.some((a, j) => list.slice(j + 1).some((b) => rectsOverlap(a, b))); i++) {
    if (list.every((q) => Math.hypot(q.x - list[0].x, q.y - list[0].y) < 1)) list.forEach((q, j) => { q.x += j * 2; });
    for (const q of list) { q.x *= 1.05; q.y *= 1.05; }
  }
}

// 單件的佔地大小（mm，本地座標；翻面後重新讓底面貼齊桌面）
function footprint(obj) {
  const b = boundsOf(obj);
  obj.position.z -= b.min.z;
  return { w: b.max.x - b.min.x, h: b.max.y - b.min.y, t: b.max.z - b.min.z, cx: (b.min.x + b.max.x) / 2, cy: (b.min.y + b.max.y) / 2 };
}

function arrange(root, instance, comp) {
  // 動畫進行中：每件的擺放位置與間距固定（anim.layout），和播放前的靜態構圖一樣。
  // 否則每一格都依當下的外形重新置中與量間距，打開時闔上的部分會跟著滑動
  const fz = anim.active && anim.layout;
  let putIndex = 0;
  // 整體旋轉：所有件放在同一個群組裡一起轉
  const rig = new THREE.Group();
  root.add(rig);
  // 位置與間距以播放前的狀態（和靜態構圖相同）決定；貼齊桌面的高度取整段動畫最低的位置，打開時不會穿過桌面
  const frozenFootprint = (ov) => {
    const fp = (st) => {
      const o = instance({ ...st, ...ov });
      if (ov.withDisc) o.traverse((c) => { c.userData.noBounds = false; });
      const b = boundsOf(o);
      disposeTree(o);
      return b;
    };
    const b = fp(fz.ref);
    let minz = b.min.z;
    for (const st of fz.states) minz = Math.min(minz, fp(st).min.z);
    return { w: b.max.x - b.min.x, h: b.max.y - b.min.y, t: b.max.z - b.min.z, cx: (b.min.x + b.max.x) / 2, cy: (b.min.y + b.max.y) / 2, minz };
  };
  // tilt：繞件自己的左右軸傾斜（+ 讓遠端抬起）；roll：繞前後軸傾斜。先傾斜再水平轉 deg
  const put = (ov, x, y, deg = 0, z = 0, tilt = 0, roll = 0) => {
    const holder = new THREE.Group();
    const o = instance(ov);
    // 抽出的唱片／光碟平常不算進取景範圍；展示抽出時要算進去，才不會被畫框裁掉
    if (ov.withDisc) o.traverse((c) => { c.userData.noBounds = false; });
    holder.add(o);
    let f;
    if (fz) {
      const i = putIndex++;
      f = fz.puts[i] ||= frozenFootprint(ov);
      o.position.z -= f.minz; // 貼齊桌面（取整段動畫最低的位置，不會穿過桌面）
    } else f = footprint(o);
    o.position.x -= f.cx; o.position.y -= f.cy; // 以自身中心擺放
    holder.position.set(x, y, z);
    holder.rotation.set(tilt * DEG, roll * DEG, deg * DEG, 'ZXY');
    rig.add(holder);
    (root.userData.items ||= []).push(holder); // 依序落下的動畫用
    return f;
  };
  const measure = (ov) => {
    if (fz) return (fz.measures[JSON.stringify(ov)] ||= frozenFootprint(ov));
    const o = instance(ov); const f = footprint(o); disposeTree(o); return f;
  };
  const probe = measure({}); // 目前狀態的尺寸，用來決定間距
  const W = probe.w, H = probe.h, gap = Math.max(W, H) * 0.12;
  compUnit = { W, H };
  const cp = compParams(comp), up = onFeet();
  const discOut = product().disc !== undefined ? 0.55 : undefined;
  switch (comp) {
    case 'pair': {
      const g = cp.gap * W;
      put({ flip: false, disc: 0 }, -(W + g) / 2, cp.dy * H / 2);
      put({ flip: true, disc: 0 }, (W + g) / 2, -cp.dy * H / 2);
      break;
    }
    case 'spread':
      // 參考商品照的擺法：左上一件、右下一件，錯開約半個寬度
      put({}, -W * 0.28, H * 0.58);
      put({}, W * 0.28, -H * 0.58);
      break;
    case 'diag': {
      // 左上一件、右下一件；兩件重疊時第二件疊在第一件上面
      const a = { x: -cp.dx * W / 2, y: cp.dy * H / 2, w: W, h: H, deg: 0 };
      const b = { x: cp.dx * W / 2, y: -cp.dy * H / 2, w: W, h: H, deg: cp.rot2 };
      if (up) apart([a, b]);
      const side = (i) => (cp.sides === 'back' + i ? { flip: !state.flip } : {});
      put(side(1), a.x, a.y, a.deg);
      put(side(2), b.x, b.y, b.deg, rectsOverlap(a, b) ? probe.t + 0.3 : 0);
      rig.rotation.z = cp.rot * DEG;
      break;
    }
    case 'openClosed': {
      if (product().book?.(dims())) { // 書型盒：封面往左翻，翻開的放左邊才不會擋到闔上的
        const a = { open: 0, lid: 0 }, b = { open: 0, lid: state.lid > 20 ? state.lid : product().book(dims()) }, wa = measure(a).w, wb = measure(b).w, g = wa * 0.16;
        put(b, -(wa + g) / 2, 0); put(a, (wb + g) / 2, 0);
        break;
      }
      // 依闔上與全開各自的佔地錯開，上下間距至少兩者半高相加再留一點空，打開的蓋子不會壓到另一件
      const closed = measure({ open: 0 }), opened = measure({ open: 1 });
      if (up) {
        // 站立的盒子與折頁前後擺會擋住後面那件：左右並排。折頁打開的那件用目前的開合（完全攤平站不住）
        const o = { open: product().group === 'print' ? Math.max(0.25, fz ? fz.states[0].open : state.open) : 1 }, w = measure(o).w, g = closed.w * (product().group === 'print' ? 0.25 : 0.45);
        put({ open: 0 }, -(w + g) / 2, 0);
        put(o, (closed.w + g) / 2, 0);
        break;
      }
      const dy = (closed.h + opened.h) / 2 + Math.max(closed.h, opened.h) * 0.08;
      put({ open: 0 }, -opened.w * 0.18, dy / 2);
      put({ open: 1 }, closed.w * 0.18, -dy / 2);
      break;
    }
    case 'reveal':
      put({ disc: discOut, withDisc: true }, 0, 0);
      break;
    case 'revealPair':
      // 左：封套（唱片收在裡面）；右：同一件把唱片抽出一半
      put({ disc: 0 }, -(W + gap) / 2, 0);
      put({ disc: discOut, withDisc: true }, (W + gap) / 2 + W * 0.2, 0);
      break;
    case 'fan': case 'stagger': {
      if (up) {
        // 動畫時只有最後一件（最前面或最右邊）會動
        const still = fz ? { ...fz.states[0] } : {}, n = Math.round(cp.count), mid = (n - 1) / 2;
        const list = Array.from({ length: n }, (_, i) => {
          const u = i / (n - 1) - 0.5, v = i - mid;
          return { x: v * cp.sx * W, y: comp === 'fan' ? (0.25 - u * u) * 4 * cp.arc * H : v * cp.sy * H, w: W, h: H, deg: comp === 'fan' ? -cp.spread * u : cp.spread * u };
        });
        apart(list);
        list.forEach((q, i) => put({ ...(i === n - 1 ? {} : still), ...(cp.sides === 'alt' && i % 2 ? { flip: !state.flip } : {}) }, q.x, q.y, q.deg));
        rig.rotation.z = cp.rot * DEG;
        break;
      }
      // 多件由下往上疊，每件轉一點角度；上層抬高一個厚度避免穿插。
      // 動畫時只有最上面一件會動，下面幾件維持動畫開始時的狀態（疊在一起的東西不會一起打開），
      // 疊的高度也以開始時的厚度計算，不會因為打開後變高而懸空
      const still = fz ? { ...fz.states[0] } : {};
      const t = fz ? measure(still).t : probe.t;
      const n = Math.round(cp.count), mid = (n - 1) / 2;
      // 轉軸：各自中心旋轉；或所有件共用同一個點（左下角、下緣中點）旋轉，像攤開的手牌
      const pv = { center: null, corner: [-W / 2, -H / 2], bottom: [0, -H / 2] }[cp.pivot];
      const placed = [];
      for (let i = 0; i < n; i++) {
        const u = n > 1 ? i / (n - 1) - 0.5 : 0, deg = cp.spread * u;
        let x = (i - mid) * cp.sx * W, y = (i - mid) * cp.sy * H;
        if (pv) {
          // 以共用轉軸旋轉：件的中心繞轉軸轉 deg
          const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG);
          x += pv[0] - (c * pv[0] - s * pv[1]); y += pv[1] - (s * pv[0] + c * pv[1]);
        }
        const top = i === n - 1;
        const flip = cp.sides === 'alt' ? i % 2 === 1 : cp.sides === 'top' && top;
        const ov = top ? {} : { ...still };
        if (flip) ov.flip = !state.flip;
        // 只有壓在下面某一件上時才抬高（疊在那件上面）；分開擺的件都貼齊桌面
        const r = { x, y, w: W, h: H, deg };
        r.z = placed.reduce((z, q) => (rectsOverlap(q, r) ? Math.max(z, q.z + t + 0.3) : z), 0);
        placed.push(r);
        put(ov, x, y, deg, r.z);
      }
      rig.rotation.z = cp.rot * DEG;
      break;
    }
    case 'tile': {
      // 同一件排成斜的陣列，一直排到畫面外。每一面只建立一件，由 instanceTiles 重複
      const M = Math.max(W, H), px = W + cp.gx * M, py = H + cp.gy * M;
      const reach = M * 4.2, z = cp.lift * M; // reach：從中心排到多遠
      const spots = [[], []]; // 正面、翻面各自的位置
      const rows = Math.ceil(reach / py);
      for (let j = -rows; j <= rows; j++) {
        const x0 = j * cp.shift * px, from = Math.ceil((-reach - x0) / px), to = Math.floor((reach - x0) / px);
        for (let i = from; i <= to; i++) {
          const x = x0 + i * px, y = -j * py;
          if (Math.hypot(x, y) > reach) continue;
          spots[cp.sides === 'row' ? Math.abs(j) % 2 : cp.sides === 'check' ? Math.abs(i + j) % 2 : 0].push([x, y]);
        }
      }
      // 唱片／光碟收在裡面，不會伸到旁邊那件底下
      [{ disc: 0 }, { disc: 0, flip: !state.flip }].forEach((ov, k) => {
        if (!spots[k].length) return;
        put(ov, 0, 0, 0, z);
        instanceTiles(rig, rig.children[rig.children.length - 1], spots[k]);
      });
      rig.userData.bleed = true;
      rig.rotation.z = cp.rot * DEG;
      root.userData.pan = { rig, at: rig.position.clone(), by: new THREE.Vector3(px * (cp.sides === 'check' ? 2 : 1), 0, 0).applyEuler(rig.rotation) };
      // 取景範圍：中央約一件半寬的方形（看不見的框），四周的件自然被畫面裁掉
      const guide = new THREE.Mesh(new THREE.BoxGeometry(M * 1.45, M * 1.45, z + probe.t).translate(0, 0, (z + probe.t) / 2), new THREE.MeshBasicMaterial({ visible: false }));
      root.add(guide);
      root.userData.spreadLight = 1.7;
      root.userData.floor = true;
      break;
    }
    case 'stack': {
      // 一疊整齊（可稍微散亂）的卡片，最上面是正面；展示卡斜靠在疊的前緣、平放，或不放
      // 疊在下面的都闔上（對折卡疊成一疊時是摺好的）；只有展示卡用目前的開合
      const still = { ...(fz ? fz.states[0] : {}), ...(canOpen() ? { open: 0 } : {}) };
      const t = measure(still).t, n = Math.round(cp.count);
      const step = t + 0.02;
      for (let i = 0; i < n; i++) {
        const m = cp.mess * (i === n - 1 ? 0.5 : 1);
        put({ ...still, flip: state.flip }, jitter(i, 1) * m * W * 0.025, jitter(i, 2) * m * H * 0.025, jitter(i, 3) * m * 4, i * step);
      }
      const Hs = n * step;
      const side = cp.side2 === 'back' ? { flip: !state.flip } : { flip: state.flip };
      if (cp.show === 'lean') {
        // 下緣貼桌、卡片底面靠在疊的前緣（y = -H/2，高 Hs）：tan α = Hs / d。
        // 角度太小時靠點會超出卡片長度，自動加大到靠點落在卡片 85% 的位置
        // 角度越大，下緣離疊越近
        const a = Math.max(cp.tilt * DEG, Math.asin(Math.min(0.95, Hs / (0.85 * H))));
        const yl = -H / 2 - Hs / Math.tan(a);
        put({ ...side, ...(canOpen() ? { open: 0 } : {}) }, 0, yl + (H / 2) * Math.cos(a), 0, (H / 2) * Math.sin(a) + 0.05, a / DEG);
      } else if (cp.show === 'flat') {
        const a = { x: 0, y: 0, w: W, h: H, deg: 0 }, b = { x: cp.dx * W, y: cp.dy * H, w: W, h: H, deg: cp.rot2 };
        put(side, b.x, b.y, b.deg, rectsOverlap(a, b) ? Hs + 0.02 : 0);
      }
      rig.rotation.z = cp.rot * DEG;
      break;
    }
    case 'float': {
      // 懸浮：各件離開桌面、帶一點傾斜，影子落在桌面上（桌面固定在 z = 0，見 rebuildGeometry）
      // 離桌高度是每件最低點到桌面的距離：傾斜後放低的那一端也不會碰到桌面
      const n = Math.round(cp.count), mid = (n - 1) / 2;
      const rises = Array.from({ length: n }, (_, i) => i * cp.rise * H), low = Math.min(...rises);
      for (let i = 0; i < n; i++) {
        const flip = cp.sides === 'alt' && i % 2 === 1;
        const tilt = cp.tilt * (i % 2 ? 0.8 : 1), roll = cp.roll * (i % 2 ? -1 : 1);
        const drop = (H / 2) * Math.abs(Math.sin(tilt * DEG)) + (W / 2) * Math.abs(Math.sin(roll * DEG));
        put(flip ? { flip: !state.flip } : {}, (i - mid) * cp.sx * W, (i - mid) * cp.sy * H, (i - mid) * cp.spin,
          cp.lift * H + rises[i] - low + drop, tilt, roll);
      }
      rig.rotation.z = cp.rot * DEG;
      root.userData.floor = true;
      break;
    }
    case 'podium': {
      // 台座：圓柱、方塊或圓角方塊；物件放在台面上。高低兩座：主座放物件，旁邊一座矮的當陪襯
      const M = Math.max(W, H), size = cp.size * M, hgt = cp.height * M;
      const tone = cp.tone === 'table' ? new THREE.Color(state.bg).offsetHSL(0, -0.02, 0.06) : new THREE.Color(PODIUM_TONES[cp.tone]);
      const mat = new THREE.MeshStandardMaterial({ color: tone, roughness: 0.88, metalness: 0 });
      const block = (w, h, x, y) => {
        const geo = cp.shape === 'box' ? new THREE.BoxGeometry(w, w, h) : cp.shape === 'round' ? new RoundedBoxGeometry(w, w, h, 4, Math.min(w * 0.08, h / 2))
          : new THREE.CylinderGeometry(w / 2, w / 2, h, 96).rotateX(Math.PI / 2);
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, h / 2);
        m.userData.prop = true;
        rig.add(m);
      };
      block(size, hgt, 0, 0);
      if (cp.shape === 'steps') block(size * 0.72, hgt * 0.45, size * 0.62, -size * 0.38);
      const top = hgt + 0.02;
      // 壓在下面的件闔上，疊的高度用闔上的厚度
      const closed = canOpen() ? { open: 0 } : {}, ct = measure(closed).t;
      if (up && cp.load === 'two') {
        const c = Math.cos(cp.rot2 * DEG), s = Math.sin(cp.rot2 * DEG), g = W * 0.56;
        for (const e of [-1, 1]) put(e < 0 ? closed : {}, e * g * c, e * g * s, cp.rot2, top);
      } else if (cp.load === 'two') {
        put(closed, -W * 0.12, H * 0.1, cp.rot2, top);
        put({ flip: !state.flip }, W * 0.12, -H * 0.1, cp.rot2 + 14, top + ct + 0.3);
      } else if (cp.load === 'stack') {
        const n = up ? 3 : 6;
        for (let i = 0; i < n; i++) put(i < n - 1 ? closed : {}, jitter(i, 1) * W * 0.006, jitter(i, 2) * H * 0.006, cp.rot2 + jitter(i, 3) * 1.5, top + i * (ct + 0.02));
      } else put({}, 0, 0, cp.rot2, top);
      break;
    }
    default:
      put({}, 0, 0);
  }
}

function updateContactShadow() {
  if (!productObj) return;
  const full = new THREE.Box3().setFromObject(productObj);
  contact.update(full, state.soft);
}

/* ---------- 視角 ---------- */

const VIEWS = { top: [0, 1, 0.06], three: [0.42, 0.95, 0.9], low: [0.18, 0.34, 1], side: [1, 0.42, 0.12] };
// 牆面模式：桌面當成牆（法線 +Y），牆的上方是 -Z；鏡頭的 up 改成 -Z，「俯視」變成正面平視
const VIEWS_WALL = { top: [0, 1, 0], three: [0.6, 0.78, -0.1], low: [0.12, 0.88, 0.42], side: [0.92, 0.38, -0.05] };
const VIEW_LABELS = { top: ['俯視', '正面'], three: ['斜 45°', '斜側'], low: ['低角度', '仰角'], side: ['側面', '側面'] };
let tween = null;

// 桌面背景的遠景霧（取景時依距離計算；切換背景時沿用，不必重新取景）
let tableFog = null;
function setView(name, instant) {
  state.lastView = name; // 記住目前的視角：改尺寸或換擺放後重新取景時沿用
  const c = bounds.getCenter(new THREE.Vector3());
  const r = bounds.getSize(new THREE.Vector3()).length() / 2;
  const dir = new THREE.Vector3(...(onWall() ? VIEWS_WALL : VIEWS)[name]).normalize();
  // 輸出畫面時以取景框為準：框的高度只佔畫面的一部分，等效的視角較小、比例為框的比例
  const fr = state.view === 'photo' && frameRect;
  const tanH = Math.tan((camera.fov * DEG) / 2) * (fr ? fr.h / fr.H : 1);
  const aspect = fr ? fr.w / fr.h : camera.aspect;
  const sinH = tanH / Math.sqrt(1 + tanH * tanH);
  let dist;
  if (name === 'top') {
    // 俯拍：依桌面上的佔地面積取景，四周留白約兩成
    const size = bounds.getSize(new THREE.Vector3());
    dist = Math.max(size.z / 2 / tanH, size.x / 2 / (tanH * aspect)) * 1.4 + size.y;
  } else {
    dist = (r / sinH) * Math.max(1, 1 / aspect) * 1.08;
  }
  const to = c.clone().add(dir.multiplyScalar(dist));
  setRange(dist, r); // 近／遠裁切面跟著距離，保持深度精度，避免桌面與陰影層互相閃爍
  autoPull = null;
  if (instant) {
    camera.position.copy(to); controls.target.copy(c); controls.update();
    tween = null;
  } else {
    tween = { t0: performance.now(), from: camera.position.clone(), fromT: controls.target.clone(), to, toT: c };
  }
}

// 縮放範圍、裁切面與遠景霧依鏡頭距離設定
function setRange(dist, r) {
  controls.minDistance = r * 0.3;
  controls.maxDistance = Math.max(r * 12, dist * 1.5);
  camera.near = dist / 60;
  camera.far = dist * 20;
  camera.updateProjectionMatrix();
  tableFog = new THREE.Fog(state.bg, dist * 2.2, dist * 7);
  scene.fog = backdrop() === 'table' ? tableFog : null;
}
const endTween = () => { if (tween) { camera.position.copy(tween.to); controls.target.copy(tween.toT); tween = null; } };

// 換構圖後的取景：角度與遠近都不動；只有超出畫面時才移到新構圖的中央、退到放得下。
// 記住移動之前的位置，換回較小的構圖時（使用者沒有另外轉動）回到原本的遠近
let autoPull = null;
const stillPulled = () => autoPull && camera.position.distanceTo(autoPull.at) < 1e-3 && controls.target.distanceTo(autoPull.atT) < 1e-3;
function fitKeep() {
  if (!productObj) return;
  endTween();
  controls._sphericalDelta.set(0, 0, 0); controls._panOffset.set(0, 0, 0); // 拖曳的慣性到此為止
  if (stillPulled()) { camera.position.copy(autoPull.pos); controls.target.copy(autoPull.target); }
  autoPull = null;
  const pos = camera.position.clone(), target = controls.target.clone();
  camera.lookAt(target); camera.rotateZ(viewRoll);
  setRange(pos.distanceTo(target), bounds.getSize(new THREE.Vector3()).length() / 2);
  controls.update();
  if (activeComp() !== 'tile') { // 滿版平鋪本來就要延伸到畫面外
    const pts = [];
    collectCorners(productObj, pts);
    if (frameOverflow(pts, 0.94) > 1) {
      fitCamera(bounds, 0.88); // 角度不變，移到新構圖的中央
      autoPull = { pos, target, at: camera.position.clone(), atT: controls.target.clone() };
    }
  }
  invalidate();
}
// 改尺寸、換擺放：角度不變，遠近依新的大小重新取景。平放改成站立時，正上方只看得到盒口，改用斜 45°
function reframeKeep() {
  endTween();
  const v = camera.position.clone().sub(controls.target).normalize();
  if (!onWall() && product().upright?.(dims()) && v.y > 0.97) { setView('three', true); return; }
  fitCamera(bounds, 0.74);
}

/* ---------- 光線 ---------- */

function applyTint() {
  const T = TINTS[state.tint] || TINTS.neutral;
  contact.setTint(T.shadow);
  catcher.material.color.set(T.shadow);
  invalidate();
}

function updateLight(sweep = 0) {
  const L = LIGHTS[state.light];
  const c = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
  const r = lightRadius();
  const a = lightAz(sweep), e = L.elev * DEG;
  const dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  key.position.copy(c).addScaledVector(dir, r * 5);
  key.target.position.copy(c);
  key.intensity = L.key;
  key.angle = L.spread;
  key.color.set(L.warm ? 0xffe4c0 : 0xffffff);
  // 吊著的件離牆較遠，光源放大讓牆上的影子像攝影棚柔光箱一樣散開
  // 照得更開的構圖：陰影貼圖攤到更大的範圍，解析度加倍、柔邊也跟著放大，邊緣才不會有鋸齒
  const wide = !!productObj?.userData.spreadLight, size = wide && !matchMedia('(pointer: coarse)').matches ? 4096 : 2048;
  if (key.shadow.mapSize.x !== size) { key.shadow.mapSize.set(size, size); key.shadow.map?.dispose(); key.shadow.map = null; }
  key.shadow.radius = (3 + state.soft * 40) * (isHung() ? 4 : wide ? (3 * size) / 2048 : 1); // PCSS 的光源大小（貼圖像素）：越大，遠離接觸處的陰影越散
  key.shadow.camera.near = r * 1.5;
  key.shadow.camera.far = r * 12; // far / near = 8：PCSS 著色器以此換算深度（pcssLin），兩者要一起改
  // three.js 只在光錐角度改變時才重算投影矩陣，近遠平面變了要自己更新；否則換成較大的尺寸後陰影與光影投影會消失
  key.shadow.camera.updateProjectionMatrix();
  key.map = goboTexture();
  const hdri = scene.environment === envs.hdri;
  scene.environmentIntensity = L.env * (hdri ? HDRI_GAIN : 1);
  scene.environmentRotation.y = lightAz(sweep) - (hdri ? HDRI_KEY_AZ : SOFTBOX_AZ) * DEG;
}

function setTableTexture() {
  const T = TABLES[state.tableTex], m = table.material;
  // 板岩的貼圖只算一次、之後重複使用，換材質時不能釋放
  for (const k of ['map', 'normalMap']) { if (m[k] && !m[k].userData.shared) m[k].dispose(); m[k] = null; }
  if (T.slate) {
    const { map, normal } = slateTextures();
    m.map = map; m.normalMap = normal;
    m.normalScale.setScalar(T.scale);
  } else if (T.detail) {
    // 共用紙紋貼圖但另外 clone 一份，才能設定不同的重複次數
    const tex = getDetail(T.detail).tex.clone();
    tex.needsUpdate = true;
    tex.repeat.setScalar((200 * 100) / T.tile);
    m.normalMap = tex;
    m.normalScale.setScalar(T.scale);
  }
  // 紙面顆粒（乘在桌面顏色上）與不重複的深淺斑駁
  if (T.grain) {
    const tex = grainTexture().clone();
    tex.needsUpdate = true;
    tex.repeat.setScalar((200 * 100) / T.grain);
    m.map = tex;
  }
  m.roughness = T.rough || 0.95;
  mottleAmount.value = T.mottle || 0;
  m.needsUpdate = true;
  // 背後的牆與桌面同一種材質
  const w = backWall.material;
  w.map = m.map; w.normalMap = m.normalMap; w.normalScale.copy(m.normalScale); w.roughness = m.roughness; w.needsUpdate = true;
  invalidate();
}

// 板岩貼圖：第一次選用時用 GPU 算一次（顏色與法線各一張，可無縫重複），之後不再重算
const SLATE_GLSL = `
varying vec2 vUv;
uniform float uMode;
float sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sNoise(vec2 uv, vec2 per, float seed) {
  vec2 p = uv * per, i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(sHash(a + seed), sHash(vec2(b.x, a.y) + seed), f.x), mix(sHash(vec2(a.x, b.y) + seed), sHash(b + seed), f.x), f.y);
}
float sFbm(vec2 uv, vec2 per, float seed) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) { s += a * sNoise(uv, per, seed + float(i) * 19.0); n += a; a *= 0.52; per *= 2.0; }
  return s / n;
}
// 回傳：x 高度、y 石片編號、z 這一層在邊緣的位置
vec3 slate(vec2 uv) {
  vec2 w = vec2(sFbm(uv, vec2(3.0), 3.0), sFbm(uv, vec2(3.0), 57.0)) - 0.5;
  vec2 p = uv + w * 0.16;
  // 層理：把起伏切成一層一層的平台，邊緣是剝離的斷口；斷口深淺不一，有些地方幾乎看不到
  float base = sFbm(p, vec2(3.0, 5.0), 11.0) + (sFbm(uv, vec2(26.0, 34.0), 23.0) - 0.5) * 0.10;
  float t = base * 11.0, id = floor(t), fr = fract(t);
  float edge = smoothstep(0.86, 1.0, fr);
  float amt = 0.75 * smoothstep(0.50, 0.74, sFbm(uv, vec2(4.0), 71.0));
  float h = mix(t, id + edge, amt) * 0.0042;
  // 劈裂面的細紋（略有方向）與顆粒
  h += sFbm(p, vec2(16.0, 30.0), 31.0) * 0.0045;
  h += sFbm(uv, vec2(120.0, 150.0), 41.0) * 0.0013;
  return vec3(h, id, edge * amt);
}
void main() {
  vec3 s = slate(vUv);
  if (uMode < 0.5) {
    float tone = sFbm(vUv, vec2(4.0, 6.0), 83.0) - 0.5;
    float streak = sFbm(vUv + (sFbm(vUv, vec2(4.0), 9.0) - 0.5) * 0.08, vec2(9.0, 26.0), 91.0) - 0.5;
    float grain = sNoise(vUv, vec2(900.0), 101.0) - 0.5;
    float v = 0.80 + (sHash(vec2(s.y, 7.0)) - 0.5) * 0.10 + tone * 0.42 + streak * 0.20 + grain * 0.07 + s.z * (1.0 - s.z) * 0.15;
    // 石材的顏色不均：偏冷的藍灰，少量偏暖的礦物色
    float warm = smoothstep(0.55, 0.75, sFbm(vUv, vec2(3.0), 131.0));
    vec3 c = v * mix(vec3(0.97, 1.0, 1.035), vec3(1.035, 1.0, 0.955), warm);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  } else {
    float e = 1.0 / 2048.0;
    vec2 d = vec2(slate(vUv + vec2(e, 0.0)).x - s.x, slate(vUv + vec2(0.0, e)).x - s.x) / e;
    gl_FragColor = vec4(normalize(vec3(-d, 1.0)) * 0.5 + 0.5, 1.0);
  }
}`;
let slateTex = null, slateTile = 0;
function slateTextures() {
  if (slateTex) return slateTex;
  const mat = new THREE.ShaderMaterial({ uniforms: { uMode: { value: 0 } }, vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: SLATE_GLSL, depthTest: false, depthWrite: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const cam = new THREE.Camera(), was = renderer.getRenderTarget();
  const bake = (mode) => {
    const rt = new THREE.WebGLRenderTarget(2048, 2048, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, depthBuffer: false });
    mat.uniforms.uMode.value = mode;
    renderer.setRenderTarget(rt);
    renderer.render(quad, cam);
    rt.texture.userData.shared = true;
    return rt.texture;
  };
  slateTex = { map: bake(0), normal: bake(1) };
  renderer.setRenderTarget(was);
  mat.dispose(); quad.geometry.dispose();
  slateTile = 0; updateSlateTile();
  return slateTex;
}
// 板岩一個重複單位的大小：跟著品項分段放大（名片約 0.45 m、海報約 1.8 m），主體旁邊的石紋疏密合適，也不容易看出重複
function updateSlateTile() {
  if (!slateTex) return;
  const d = Math.max(layout?.W && dims().w || 0, dims().h || 0, 60);
  const tile = 450 * 2 ** clamp(Math.round(Math.log2(d / 120)), 0, 3);
  if (tile === slateTile) return;
  slateTile = tile;
  for (const t of [slateTex.map, slateTex.normal]) t.repeat.setScalar((200 * 100) / tile);
}

// 美術紙的紙面顆粒：逐像素產生、可無縫重複（2048 px ≈ 60 mm，一個像素約 0.03 mm）
//   極細顆粒＋少量短纖維，平均亮度約 0.95。大面積的深淺斑駁另外在著色器裡算（不會重複）
let grainCache = null;
function grainTexture() {
  if (grainCache) return grainCache;
  const S = 2048, N = S * S;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // 兩種大小的顆粒：白雜訊做 3×3 與 7×7 模糊（約 0.1 mm 與 0.2 mm），疊在一起更不規則
  const white = new Float32Array(N);
  for (let i = 0; i < N; i++) white[i] = rnd();
  const blur = (src, r) => {
    const tmp = new Float32Array(N), out = new Float32Array(N), n = 2 * r + 1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) sum += src[y * S + ((x + d + S) % S)];
      tmp[y * S + x] = sum / n;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let sum = 0;
      for (let d = -r; d <= r; d++) sum += tmp[((y + d + S) % S) * S + x];
      out[y * S + x] = sum / n;
    }
    return out;
  };
  const fine = blur(white, 1), coarse = blur(white, 3);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S), d = img.data;
  for (let i = 0; i < N; i++) {
    const v = 0.95 + (fine[i] - 0.5) * 0.3 + (coarse[i] - 0.5) * 0.45;
    const g = Math.max(0, Math.min(255, v * 255));
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // 短纖維：細小的亮線（0.2–0.6 mm），少量暗線
  for (let k = 0; k < 2500; k++) {
    const px = rnd() * S, py = rnd() * S, len = 6 + rnd() * 16, ang = rnd() * Math.PI, light = rnd() < 0.75;
    ctx.strokeStyle = light ? `rgba(255,255,255,${0.05 + rnd() * 0.1})` : `rgba(0,0,0,${0.04 + rnd() * 0.07})`;
    ctx.lineWidth = 1 + rnd();
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      ctx.beginPath(); ctx.moveTo(px + ox, py + oy); ctx.lineTo(px + ox + Math.cos(ang) * len, py + oy + Math.sin(ang) * len); ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return (grainCache = t);
}

/* ---------- 牆面場景 ---------- */

// 牆面模式不轉動場景：桌面直接當成牆，只把鏡頭的 up 改成 -Z（物件本地座標的 +Y = 牆的上方）。
// 光線、陰影、接觸陰影都相對於表面，和桌面時一樣正確；跟重力有關的只有掛法道具
const MOUNTS = {
  clips: { name: '長尾夾＋細鋼索' },
  none: { name: '直接貼牆' },
  frame: { name: '畫框' },
  frameMat: { name: '畫框＋卡紙襯邊' },
};
const FRAME_TONES = { black: ['黑色', '#161616', 0.45], white: ['白色', '#eeece6', 0.5], oak: ['橡木', '#b8895c', 0.62], walnut: ['胡桃木', '#5b3e2c', 0.55], metal: ['金屬銀', '#b8b8b6', 0.3] };
const mountMats = {};
function mountMat(kind) {
  if (mountMats[kind]) return mountMats[kind];
  const M = {
    clip: () => new THREE.MeshStandardMaterial({ color: 0x9b9b9a, roughness: 0.36, metalness: 1 }),
    wire: () => new THREE.MeshStandardMaterial({ color: 0xd9d9d6, roughness: 0.22, metalness: 1 }),
    // 鋼索：絞線的溝槽用貼圖表現（ropeMaps）
    rope: () => new THREE.MeshStandardMaterial({ color: 0xe2e2df, roughness: 0.42, metalness: 0.6, ...ropeMaps() }),
    ferrule: () => new THREE.MeshStandardMaterial({ color: 0xcfcfcd, roughness: 0.2, metalness: 1 }),
    screw: () => new THREE.MeshStandardMaterial({ color: 0x4a4a49, roughness: 0.45, metalness: 0.9 }),
    mat: () => new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: 0.92 }),
    // 玻璃：底色全黑、以相加混合疊上去，只留下環境的反光，不會讓畫面整片變灰
    glass: () => new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.6 }),
  }[kind];
  return (mountMats[kind] = M());
}
function frameMat() {
  const [, col, rough] = FRAME_TONES[state.frameTone];
  const key = 'frame-' + state.frameTone;
  return (mountMats[key] ||= new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: state.frameTone === 'metal' ? 0.85 : 0 }));
}
// 把折線的轉角磨圓。pts：[x, y, z, 轉角半徑]，沒有給半徑的點直接通過
function roundPath(pts) {
  const V = pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)), out = [V[0]];
  for (let i = 1; i < V.length - 1; i++) {
    if (!pts[i][3]) { out.push(V[i]); continue; }
    const P = V[i], a = V[i - 1].clone().sub(P), b = V[i + 1].clone().sub(P);
    const d = Math.min(pts[i][3], a.length() * 0.49, b.length() * 0.49);
    const p = P.clone().addScaledVector(a.normalize(), d), q = P.clone().addScaledVector(b.normalize(), d);
    for (let k = 0; k <= 8; k++) { const t = k / 8; out.push(p.clone().multiplyScalar((1 - t) ** 2).addScaledVector(P, 2 * t * (1 - t)).addScaledVector(q, t * t)); }
  }
  out.push(V[V.length - 1]);
  return out;
}
// 夾子的鐵線：沿磨圓後的折線掃成圓管
const bentWire = (pts, r, mat) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(roundPath(pts), false, 'centripetal'), 200, r, 10), mat);
// 折彎的薄鐵片：path 是側面看的中線（Vector3，只用 y、z），厚 t，沿 x 從 x0 到 x1。
//   內外兩面沿彎曲處平滑，切邊是平的
function bentSheet(path, t, x0, x1) {
  const pos = [], nor = [], A = new THREE.Vector3(), B = new THREE.Vector3();
  const quad = (p, n) => { // p：依序繞一圈的四個角；n：各角的法線。繞的方向和法線相反時反過來
    A.copy(p[1]).sub(p[0]).cross(B.copy(p[2]).sub(p[0]));
    for (const k of A.dot(n[0]) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { pos.push(...p[k].toArray()); nor.push(...n[k].toArray()); }
  };
  const last = path.length - 1;
  const N = path.map((_, i) => { const a = path[Math.max(i - 1, 0)], b = path[Math.min(i + 1, last)]; return new THREE.Vector3(0, b.z - a.z, a.y - b.y).normalize(); });
  const at = (i, side, x) => path[i].clone().addScaledVector(N[i], (side * t) / 2).setX(x);
  for (let i = 0; i < last; i++) {
    for (const s of [1, -1]) {
      const n0 = N[i].clone().multiplyScalar(s), n1 = N[i + 1].clone().multiplyScalar(s);
      quad([at(i, s, x0), at(i + 1, s, x0), at(i + 1, s, x1), at(i, s, x1)], [n0, n1, n1, n0]);
    }
    for (const [x, d] of [[x0, -1], [x1, 1]]) { const n = new THREE.Vector3(d, 0, 0); quad([at(i, 1, x), at(i + 1, 1, x), at(i + 1, -1, x), at(i, -1, x)], [n, n, n, n]); }
  }
  for (const [i, j] of [[0, 1], [last, last - 1]]) { const n = path[i].clone().sub(path[j]).setX(0).normalize(); quad([at(i, 1, x0), at(i, -1, x0), at(i, -1, x1), at(i, 1, x1)], [n, n, n, n]); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

// 用鋼索吊著的品項：離牆一段距離，影子落在後方的牆上
const isHung = () => onWall() && state.mount === 'clips' && !product().upright?.(dims());
// 至少 8 mm：夾子靠牆那支把手才不會插進牆裡
const hangLift = () => (isHung() ? Math.max(state.hangGap * Math.max(dims().w || 0, dims().h || 0, 60), 8) / 100 : 0);
// 鋼索的絞線：6 股斜向的圓股，一格貼圖是繞一圈、前進一個股距。同時產生法線與溝槽的明暗
function ropeMaps() {
  const S = 128, N = 6, mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const cn = mk(), cc = mk(), xn = cn.getContext('2d'), xc = cc.getContext('2d'), dn = xn.createImageData(S, S), dc = xc.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const p = (((x / S) * N + (y / S)) % 1) * 2 - 1, i = (y * S + x) * 4; // -1…1：橫過一股
    const nx = p * 0.75, nz = Math.sqrt(1 - nx * nx), g = 255 * (0.42 + 0.58 * Math.sqrt(1 - p * p * 0.96));
    dn.data.set([127.5 + 127.5 * nx, 127.5 - 127.5 * nx * 0.35, 127.5 + 127.5 * nz, 255], i);
    dc.data.set([g, g, g, 255], i);
  }
  xn.putImageData(dn, 0, 0); xc.putImageData(dc, 0, 0);
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { normalMap: tex(cn), map: tex(cc, true) };
}
// 沿曲線的鋼索。貼圖的 u 繞圓周、v 沿長度，股距固定，直線與彎曲處的絞線粗細一致
function ropeGeo(curve, r, seg) {
  const geo = new THREE.TubeGeometry(curve, seg, r, 12), uv = geo.attributes.uv, len = curve.getLength() / (r * 2.6);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * len);
  return geo;
}
// 一條鋼索：從兩支把手的外側繞進環裡、橫過中間，兩股往上收進雙孔固定器（側面兩顆止付螺絲）鎖住，留一小段線尾。
//   座標：往上是 -Z（牆的上方）、前後沿 Y；原點在兩支把手環頂的正中間。s：環頂鐵線離中間的距離；wire：鐵線半徑
function ropeParts(r, L, s, wire) {
  const v = (y, up) => new THREE.Vector3(0, y, -up), curve = (p) => new THREE.CatmullRomCurve3(p, false, 'centripetal');
  const g = r * 1.05, e = wire + r, h0 = s * 2.3 + r * 6, len = r * 17, R = r * 3; // g：兩股在固定器裡的間距；h0：固定器下緣
  const side = [v(g, h0 + r), v(g, h0), v(g + (s + e - g) * 0.5, h0 * 0.52), v(s + e, e * 0.35), v(s + e * 0.72, -e * 0.72), v(s, -e * 1.03)];
  const loop = curve([...side.map((p) => p.clone().setY(-p.y)), v(0, -e * 1.2), ...side.reverse()]);
  const top = h0 + len, ch = r * 0.5;
  const barrel = new THREE.LatheGeometry([[0, 0], [R - ch * 1.1, 0], [R - ch, 0], [R, ch], [R, ch * 1.2], [R, len - ch * 1.2], [R, len - ch], [R - ch, len], [R - ch * 1.1, len], [0, len]].map(([x, y]) => new THREE.Vector2(x, y)), 32);
  barrel.rotateX(-Math.PI / 2).translate(0, 0, -h0);
  const parts = [
    [ropeGeo(loop, r, 96), 'rope'],
    [ropeGeo(new THREE.LineCurve3(v(-g, top - r), v(-g, top + L * 20)), r, 1), 'rope'],
    [ropeGeo(curve([v(g, top - r), v(g, top + r * 2), v(g + r * 1.2, top + r * 7), v(g + r * 3, top + r * 11)]), r, 16), 'rope'],
    [barrel, 'ferrule'],
  ];
  // 線尾的切口
  parts.push([new THREE.SphereGeometry(r, 10, 6).scale(1, 0.5, 0.5).translate(0, g + r * 3, -(top + r * 11)), 'ferrule']);
  for (const k of [0.3, 0.7]) {
    parts.push([new THREE.CylinderGeometry(r * 1.25, r * 1.25, r * 0.5, 20).rotateZ(Math.PI / 2).translate(-R, 0, -(h0 + len * k)).rotateZ(-Math.PI / 4), 'ferrule']);
    parts.push([new THREE.CylinderGeometry(r * 0.8, r * 0.8, r * 0.52, 6).rotateZ(Math.PI / 2).translate(-R - r * 0.04, 0, -(h0 + len * k)).rotateZ(-Math.PI / 4), 'screw']);
  }
  return parts;
}
// 鋼索從每個夾子的把手垂直往上延伸到畫面外。不放在產品群組裡，所以不影響取景與接觸陰影；
// 件本身轉了角度或正在翻面時，鋼索仍然是垂直的，只有穿過把手的環跟著夾子的方向轉
const hangLines = new THREE.Group();
scene.add(hangLines);
const ropeCache = new Map();
function updateHangLines() {
  hangLines.clear();
  if (!isHung() || !productObj) return;
  const L = Math.max(dims().w || 0, dims().h || 0, 60) / 100;
  const r = clamp(L * 0.0013, 0.005, 0.0075); // 直徑 1–1.5 mm
  const used = new Set(), z = new THREE.Vector3();
  productObj.updateMatrixWorld(true);
  productObj.traverse((o) => {
    if (!o.userData.hang) return;
    const { gap, wire } = o.userData.hang, key = [L, r, gap, wire].map((n) => n.toFixed(4)).join();
    if (!ropeCache.has(key)) ropeCache.set(key, ropeParts(r, L, gap / 100, wire / 100));
    used.add(key);
    const rope = new THREE.Group();
    for (const [geo, mat] of ropeCache.get(key)) {
      const m = new THREE.Mesh(geo, mountMat(mat));
      m.castShadow = m.receiveShadow = true;
      rope.add(m);
    }
    o.getWorldPosition(rope.position);
    z.setFromMatrixColumn(o.matrixWorld, 2);
    rope.rotation.z = Math.atan2(-z.x, z.y);
    hangLines.add(rope);
  });
  for (const [k, parts] of ropeCache) if (!used.has(k)) { parts.forEach(([geo]) => geo.dispose()); ropeCache.delete(k); }
}
// 打開的品項（例如半開的對折卡）前後很深：找出上緣在 x 這個位置的那一片紙，夾子只夾那一片並順著它的角度
//   回傳紙厚中心的 z、紙厚 t、繞垂直軸的角度 a；找不到紙時回傳 null
function gripAt(g, x, top) {
  g.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const hit = (px, z, dz) => {
    ray.set(new THREE.Vector3(px, top - 1, z), new THREE.Vector3(0, 0, dz));
    return ray.intersectObject(g, true)[0]?.point.z;
  };
  const f = hit(x, 1e4, -1);
  if (f === undefined) return null;
  const f0 = hit(x - 1, 1e4, -1), f1 = hit(x + 1, 1e4, -1);
  const a = f0 === undefined || f1 === undefined ? 0 : -Math.atan2(f1 - f0, 2);
  // 從背面再找一次：前後兩面之間就是要夾的厚度（盒子、封套是整件；半開的卡片只有那一片）
  const k = hit(x, -1e4, 1), full = k === undefined ? Infinity : f - k;
  const t = full < 14 ? Math.max(full * Math.cos(a), 0.2) : Math.min(thickness(), 3);
  return { z: full < 14 ? (f + k) / 2 : f - t / 2 / Math.max(Math.cos(a), 0.3), t, a };
}
// 長尾夾：一片薄鋼片折三面成夾身（上面是夾背、前後兩片往下夾住紙，左右兩端是空的），前後各一支筆直的鐵線把手往上張開成 V 字
//   x：夾子中心；top：紙的上緣；zc：紙厚的中心；T：紙厚
// 市面上最小的長尾夾（Micro）：寬 1/2 吋。實際尺寸固定，不隨品項放大
const CLIP_W = 12.7;
function binderClip(x, top, zc, T, cw) {
  const g = new THREE.Group();
  const ch = cw * 0.62, up = cw * 0.1, d = Math.max(cw * 0.38, T + 2), wire = cw * 0.031;
  const t = cw * 0.028, rr = cw * 0.066, y0 = top + up - ch, y1 = top + up; // t：鋼片厚；rr：夾口捲邊的外半徑
  const steel = (path, a, b) => g.add(new THREE.Mesh(bentSheet(path, t, x + a * cw, x + b * cw), mountMat('clip')));
  const jaw = T / 2 + t / 2, bend = cw * 0.05;
  steel(roundPath([[0, y0, zc - jaw], [0, y0 + ch * 0.12, zc - jaw, bend], [0, y1 - t / 2, zc - d / 2, bend], [0, y1 - t / 2, zc + d / 2, bend], [0, y0 + ch * 0.12, zc + jaw, bend], [0, y0, zc + jaw]]), -0.5, 0.5);
  for (const sz of [-1, 1]) {
    // 夾口：鋼片往外捲成管狀包住鐵線。中間一段加左右兩段，鐵線從缺口伸出來
    const curl = Array.from({ length: 25 }, (_, i) => { const a = Math.PI + (i / 24) * 1.8 * Math.PI; return new THREE.Vector3(0, y0 + Math.sin(a) * (rr - t / 2), zc + sz * (T / 2 + rr + Math.cos(a) * (rr - t / 2))); });
    for (const [a, b] of [[-0.5, -0.27], [-0.175, 0.175], [0.27, 0.5]]) steel(curl, a, b);
  }
  // 把手（同實物）是一個平面：兩隻腳插在捲邊裡，筆直往內收到頸部，再張開成半圓的環。
  //   [離中心的距離, 離夾口多遠, 轉角半徑]，都以夾寬為單位
  const hh = 1.42, dome = 0.17, wide = 0.235; // hh：把手全長；dome、wide：圓環的高與半寬
  const half = [[0.46, 0, 0], [0.225, 0, 0.035], [0.115, 1.04, 0.07], [wide, hh - dome, 0.05]];
  for (let k = 1; k < 8; k++) { const a = (k / 8) * (Math.PI / 2); half.push([wide * Math.cos(a), hh - dome + dome * Math.sin(a)]); }
  const z0 = T / 2 + rr, z1 = d / 2 + t / 2 + wire; // 夾口、夾背邊緣的位置：把手靠在夾背的邊上，一路筆直往上
  const lean = (v) => z0 + ((z1 - z0) * v) / ch;
  for (const sz of [-1, 1]) {
    const pt = (sx) => ([u, v, rad]) => [x + sx * u * cw, y0 + v * cw, zc + sz * lean(v * cw), rad && rad * cw];
    g.add(bentWire([...half.map(pt(-1)), pt(1)([0, hh]), ...half.map(pt(1)).reverse()], wire, mountMat('wire')));
  }
  const tip = new THREE.Object3D();
  tip.position.set(x, y0 + hh * cw, zc);
  tip.userData.hang = { gap: lean(hh * cw), wire };
  g.add(tip);
  return g;
}
// 依物件（本地座標，+Y 是牆的上方、+Z 離開牆面）的外框加上掛法的道具
function mountOnWall(obj) {
  if (state.mount === 'none') return obj;
  const b = boundsOf(obj);
  const W = b.max.x - b.min.x, H = b.max.y - b.min.y, cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2;
  const T = b.max.z - b.min.z, m = Math.min(W, H);
  const g = new THREE.Group();
  g.add(obj);
  obj.position.z -= b.min.z;
  const add = (mesh) => { mesh.castShadow = mesh.receiveShadow = true; mesh.userData.prop = true; g.add(mesh); return mesh; };
  const top = cy + H / 2;
  switch (state.mount) {
    case 'clips': {
      // 上緣左右各一個長尾夾；離牆的距離在 rebuildGeometry 整組抬高（hangLift），鋼索由 updateHangLines 產生
      // 圓形、橢圓形只夾最高點；圓角很大時夾子往內移，才夾得到紙
      const main = layout.pieces[0], rr = main.corners ? Math.max(...main.corners) : 0;
      for (const sx of main.oval ? [0] : [-1, 1]) {
        const x = cx + sx * (W / 2 - Math.max(CLIP_W * 0.8, W * 0.075, rr ? rr + CLIP_W * 0.4 : 0));
        const at = T > 2 ? gripAt(g, x, top) : null;
        // 盒裝或很厚的品項夾不進最小的夾子，依厚度換大一點的
        const cw = Math.max(CLIP_W, (at ? at.t : T) * 1.5);
        const c = at ? binderClip(0, top, 0, at.t, cw) : binderClip(x, top, T / 2, T, cw);
        if (at) { c.position.set(x, 0, at.z); c.rotation.y = at.a; }
        c.traverse((o) => { if (o.isMesh) o.userData.prop = true; });
        g.add(c);
      }
      break;
    }
    case 'frame': case 'frameMat': {
      // 畫框：外框四根木條、背板，選擇卡紙襯邊時圖外圍一圈白色卡紙；最前面一片玻璃
      const mw = state.mount === 'frameMat' ? m * 0.12 : 0;
      const fw = clamp(m * 0.055, 12, 40), fd = clamp(fw * 0.95, 16, 34);
      const iw = W + 2 * mw, ih = H + 2 * mw, back = 3;
      obj.position.z += back;
      const mat = frameMat();
      const bar = (w, h, x, y) => { const m2 = add(new THREE.Mesh(new RoundedBoxGeometry(w, h, fd, 2, 1.2), mat)); m2.position.set(x, y, fd / 2); };
      bar(iw + 2 * fw, fw, cx, cy + ih / 2 + fw / 2);
      bar(iw + 2 * fw, fw, cx, cy - ih / 2 - fw / 2);
      bar(fw, ih, cx - iw / 2 - fw / 2, cy);
      bar(fw, ih, cx + iw / 2 + fw / 2, cy);
      // 背板（卡紙色）
      const board = add(new THREE.Mesh(new THREE.BoxGeometry(iw, ih, back), mountMat('mat')));
      board.position.set(cx, cy, back / 2);
      if (mw) {
        // 卡紙：比圖小一圈（壓住四邊約 3 mm）的開窗
        const o = new THREE.Shape(), lap = Math.min(3, m * 0.02);
        o.moveTo(-iw / 2, -ih / 2); o.lineTo(iw / 2, -ih / 2); o.lineTo(iw / 2, ih / 2); o.lineTo(-iw / 2, ih / 2); o.closePath();
        const hole = new THREE.Path();
        if (layout.pieces[0].oval) hole.absellipse(0, 0, W / 2 - lap, H / 2 - lap, 0, Math.PI * 2, true);
        else { hole.moveTo(-W / 2 + lap, -H / 2 + lap); hole.lineTo(-W / 2 + lap, H / 2 - lap); hole.lineTo(W / 2 - lap, H / 2 - lap); hole.lineTo(W / 2 - lap, -H / 2 + lap); hole.closePath(); }
        o.holes.push(hole);
        const matBoard = add(new THREE.Mesh(new THREE.ExtrudeGeometry(o, { depth: 1.5, curveSegments: 90, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 1 }), mountMat('mat')));
        matBoard.position.set(cx, cy, back + T + 0.05);
      }
      const glass = add(new THREE.Mesh(new THREE.PlaneGeometry(iw, ih), mountMat('glass')));
      glass.position.set(cx, cy, fd - 2.5);
      glass.castShadow = false;
      break;
    }
  }
  return g;
}

// 切換桌面／牆面：鏡頭 up、旋轉限制、視角按鈕名稱
function applyWallMode() {
  // 站立的折頁很薄，光從後方來時正面全暗；還沒自己調過光線方向時，改由左前方打光
  if (!state.azSet) { state.az = product().group === 'print' && stands() ? -43 : -137; $('#az').value = state.az; }
  camera.up.set(0, onWall() ? 0 : 1, onWall() ? -1 : 0);
  controls._quat.setFromUnitVectors(camera.up, new THREE.Vector3(0, 1, 0));
  controls._quatInverse.copy(controls._quat).invert();
  for (const b of document.querySelectorAll('[data-view]')) b.textContent = VIEW_LABELS[b.dataset.view][onWall() ? 1 : 0];
  const lab = document.querySelector('label[for="bg"]');
  if (lab) lab.textContent = onWall() ? '牆面顏色' : '桌面顏色';
  const tl = document.querySelector('label[for="table-tex"]');
  if (tl) tl.textContent = onWall() ? '牆面材質' : '桌面材質';
  const box = stands();
  $('#wall-row').hidden = box;
  $('#backwall-row').hidden = !box;
  $('#backwall-opts').hidden = !hasBackWall();
  $('#comp-lead').textContent = box ? '選擇擺放方式，也可以在商品背後加一面牆。換構圖時視角不會變，下一步可以邊看邊調整光線。' : '先選放在桌面或掛在牆上，再選擺放方式。換構圖時視角不會變，下一步可以邊看邊調整光線。';
  $('#wall-opts').hidden = !onWall();
  $('#frame-tone-row').hidden = !state.mount.startsWith('frame');
  $('#hang-gap-row').hidden = state.mount !== 'clips';
}

/* ---------- 光影投影（窗影、葉影） ---------- */

// 在主光前面放一張圖案（gobo），經由聚光燈的投影貼圖（SpotLight.map）落在紙面與桌面上。
// 白 = 光照到；深色 = 被窗框或葉子擋住（亮度 1 - 強度）。圖案跟著主光的方向與角度投影，
// 低角度的光會把圖案拉長。大小、柔和度、強度與旋轉在「光線與場景」調整
const GOBOS = {
  none: { name: '無' },
  window: { name: '窗框' },
  blinds: { name: '百葉窗' },
  leaves: { name: '樹葉' },
  windowLeaves: { name: '窗框＋樹葉' },
  palm: { name: '棕櫚葉' },
};
let goboTex = null, goboKey = '';
function goboTexture() {
  if (state.gobo === 'none') return null;
  const k = [state.gobo, state.goboSize, state.goboSoft, state.goboStrength, state.goboRot, state.light].join();
  if (k === goboKey && goboTex) return goboTex;
  goboKey = k;
  // 投影貼圖涵蓋整個聚光燈的光錐；物件（半徑 r）只佔中間一部分。
  // U = 物件半徑在貼圖上的像素數（主光距離 5r、光錐半角 spread），圖案大小都以 U 為單位
  const S = 1024, U = S / 2 / (5 * Math.tan(LIGHTS[state.light].spread));
  const c = goboTex?.image || document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const dark = Math.round((1 - state.goboStrength) * 255), shade = `rgb(${dark},${dark},${dark})`;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const u = U * state.goboSize;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(S / 2, S / 2);
  ctx.rotate(state.goboRot * DEG);
  const fill = (col) => { ctx.fillStyle = col; ctx.fillRect(-S * 1.5, -S * 1.5, S * 3, S * 3); };
  // 窗框：窗外（牆）是暗的；窗格的十字框剛好落在物件上
  const windowPanes = () => {
    fill(shade);
    const pw = 0.85 * u, ph = 1.05 * u, bar = 0.08 * u;
    ctx.fillStyle = '#fff';
    // 2 欄 × 4 列，中間的窗框剛好通過畫面中心
    for (let i = -1; i <= 0; i++) for (let j = -2; j <= 1; j++) ctx.fillRect(i * (pw + bar) + bar / 2, j * (ph + bar) + bar / 2, pw, ph);
  };
  // 葉子：枝條兩側長出橢圓葉片，集中在畫面看得到的範圍（中心約 ±1.6 U）
  const leaves = (n) => {
    ctx.fillStyle = ctx.strokeStyle = shade;
    for (let b = 0; b < n; b++) {
      let x = (rnd() - 0.5) * 3.4 * U, y = (rnd() - 0.5) * 3.4 * U, ang = rnd() * Math.PI * 2;
      const segs = 4 + Math.floor(rnd() * 4), len = (0.16 + rnd() * 0.08) * u;
      ctx.lineWidth = 0.02 * u;
      for (let i = 0; i < segs; i++) {
        const nx = x + Math.cos(ang) * len, ny = y + Math.sin(ang) * len;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(nx, ny); ctx.stroke();
        for (const sd of [-1, 1]) {
          if (rnd() < 0.15) continue;
          const la = ang + sd * (0.5 + rnd() * 0.5), ll = (0.26 + rnd() * 0.16) * u, lw = ll * (0.36 + rnd() * 0.14);
          ctx.save(); ctx.translate(nx + Math.cos(la) * ll * 0.5, ny + Math.sin(la) * ll * 0.5); ctx.rotate(la);
          ctx.beginPath(); ctx.ellipse(0, 0, ll / 2, lw / 2, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        }
        x = nx; y = ny; ang += (rnd() - 0.5) * 0.6;
      }
    }
  };
  // 棕櫚葉：從畫面一側伸進來的幾片大葉，中軸兩側是細長、往前斜的葉片
  const palm = () => {
    fill('#fff');
    ctx.strokeStyle = ctx.fillStyle = shade;
    for (let f = 0; f < 3; f++) {
      const ox = -1.7 * U + rnd() * 0.3 * U, oy = (-0.9 + f * 0.9 + rnd() * 0.3) * U;
      const a0 = (rnd() - 0.5) * 0.5 + (f - 1) * 0.35, L = (2.0 + rnd() * 0.6) * u, bend = (rnd() - 0.5) * 0.5;
      ctx.lineWidth = 0.025 * u;
      const at = (t) => [ox + Math.cos(a0 + bend * t) * L * t, oy + Math.sin(a0 + bend * t) * L * t];
      ctx.beginPath(); ctx.moveTo(...at(0)); for (let t = 0.04; t <= 1.001; t += 0.04) ctx.lineTo(...at(t)); ctx.stroke();
      for (let t = 0.08; t < 0.98; t += 0.06) {
        const [px, py] = at(t), dir = a0 + bend * t, ll = (0.62 * Math.sin(Math.PI * Math.min(1, t * 1.05)) + 0.08) * u, w = 0.04 * u;
        // 每片小葉是細長的橢圓，從中軸往前斜伸出
        for (const sd of [-1, 1]) {
          const la = dir + sd * (0.55 + rnd() * 0.15);
          ctx.beginPath(); ctx.ellipse(px + Math.cos(la) * ll / 2, py + Math.sin(la) * ll / 2, ll / 2, w, la, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  };
  switch (state.gobo) {
    case 'window': windowPanes(); break;
    case 'blinds': {
      fill(shade);
      const w = 2.8 * u, h = 2.8 * u, p = 0.16 * u;
      ctx.fillStyle = '#fff';
      for (let y = -h / 2; y < h / 2; y += p) ctx.fillRect(-w / 2, y, w, p * 0.56);
      break;
    }
    case 'leaves': fill('#fff'); leaves(Math.round(14 / state.goboSize ** 2)); break;
    case 'windowLeaves': windowPanes(); leaves(Math.round(6 / state.goboSize ** 2)); break;
    case 'palm': palm(); break;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 邊緣柔和：對亮度做三次方框模糊（近似高斯），模糊半徑跟著圖案大小；越柔和，擋光物離紙越遠的感覺
  const R = Math.max(1, Math.round(state.goboSoft * 0.09 * u));
  const img = ctx.getImageData(0, 0, S, S), d = img.data, a = new Float32Array(S * S), tmp = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) a[i] = d[i * 4];
  const pass = (src, dst, horiz) => {
    const n = 2 * R + 1;
    for (let o = 0; o < S; o++) {
      const base = horiz ? o * S : o, stride = horiz ? 1 : S;
      const at = (i) => src[base + (i < 0 ? 0 : i >= S ? S - 1 : i) * stride];
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += at(i);
      for (let i = 0; i < S; i++) {
        dst[base + i * stride] = sum / n;
        sum += at(i + R + 1) - at(i - R);
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(a, tmp, true); pass(tmp, a, false); }
  for (let i = 0; i < S * S; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = a[i]; d[i * 4 + 3] = 255; }
  ctx.putImageData(img, 0, 0);
  if (!goboTex) {
    goboTex = new THREE.CanvasTexture(c);
    goboTex.colorSpace = THREE.NoColorSpace; // 直接當成光的倍率
  }
  goboTex.needsUpdate = true;
  return goboTex;
}

function setBackground() {
  table.material.color.set(state.bg);
  updateBackWall();
  if (backdrop() !== 'table') return; // 商品照的純白／透明背景不受桌面顏色影響
  scene.background = new THREE.Color(state.bg);
  if (scene.fog) scene.fog.color.set(state.bg);
}

/* ================= 圖稿分組 ================= */

// 同一張展開圖上可能有數個部件（例如 Digipak 外盒與歌本），各自的圖稿與遮罩分開上傳，
// 再依部件位置貼回展開圖。沒有 layout.groups 的品項只有一組，涵蓋整張展開圖
function artGroups() {
  if (!layout.groups) return [{ id: 'main', name: '', pieces: layout.pieces, rect: { x: 0, y: 0, w: layout.W, h: layout.H } }];
  // groups 的值可以是名稱，或 { name, outOnly }（outOnly：只有正面，例如歌本翻開的跨頁）
  return Object.entries(layout.groups).map(([id, spec]) => {
    const pieces = layout.pieces.filter((p) => (p.group || 'main') === id);
    if (!pieces.length) return null;
    const x0 = Math.min(...pieces.map((p) => p.x)), y0 = Math.min(...pieces.map((p) => p.y));
    const x1 = Math.max(...pieces.map((p) => p.x + p.w)), y1 = Math.max(...pieces.map((p) => p.y + p.h));
    const name = typeof spec === 'string' ? spec : spec.name;
    return { id, name, outOnly: !!spec.outOnly, pieces, rect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
  }).filter(Boolean);
}
const artKey = (side, gid) => (gid === 'main' ? side : `${side}:${gid}`);
// 內側展開圖是左右翻轉的，部件位置也跟著翻
const sideRect = (g, side) => (side === 'out' ? g.rect : { ...g.rect, x: layout.W - g.rect.x - g.rect.w });

// 把部件的圖稿（含出血時連同出血）貼到整張展開圖上
function placeOnSheet(ctx, a, g, side, w, h) {
  const r = sideRect(g, side), b = state.bleed ? BLEED : 0;
  const sx = w / layout.W, sy = h / layout.H;
  ctx.clearRect((r.x - b) * sx, (r.y - b) * sy, (r.w + 2 * b) * sx, (r.h + 2 * b) * sy);
  drawArt(ctx, a, r.w, r.h, b, (r.x - b) * sx, (r.y - b) * sy, (r.w + 2 * b) * sx, (r.h + 2 * b) * sy);
}
// 只有一個部件時：整張展開圖就是這份圖稿（裁掉出血）
function artOnSheet(a, w, h) {
  const c = blankCanvas(w, h);
  drawArt(c.getContext('2d'), a, layout.W, layout.H, state.bleed ? BLEED : 0, 0, 0, w, h, true);
  return c;
}

// 子版面：只含某個部件，座標移到原點（刀模 SVG 分開輸出用）
function groupLayout(g) {
  const { x, y, w, h } = g.rect, e = 0.01, move = (q) => q.map(([a, b]) => [a - x, b - y]);
  return {
    W: w, H: h,
    pieces: g.pieces.map((p) => ({ ...p, x: p.x - x, y: p.y - y, ...(p.poly ? { poly: move(p.poly) } : {}), ...(p.dim ? { dim: { ...p.dim, x: p.dim.x - x } } : {}), ...(p.slots ? { slots: p.slots.map(move) } : {}), ...(p.holes ? { holes: p.holes.map((q) => ({ ...q, x: q.x - x, y: q.y - y })) } : {}) })),
    folds: layout.folds
      .filter((f) => f.x1 >= x - e && f.x1 <= x + w + e && Math.min(f.y1, f.y2) >= y - e && Math.max(f.y1, f.y2) <= y + h + e)
      .map((f) => ({ x1: f.x1 - x, y1: f.y1 - y, x2: f.x2 - x, y2: f.y2 - y })),
  };
}

/* ================= 材質合成 ================= */

let surfaces = { out: null, in: null };
let lastMasks = { out: [], in: [] };
let overlayCache = null;
let previewCache = null;

// 輸出圖片時暫時提高的材質解析度（0 = 用設定值）
let exportQuality = 0;
function ppmFor() {
  const q = exportQuality || state.quality;
  return Math.min(q / layout.W, q / layout.H, 48);
}

// 輸出時需要的材質解析度：依取景框換算成輸出像素後，物件上每 mm 佔幾個輸出像素，
// 讓展開圖貼圖的密度至少和輸出相同。貼圖總像素有上限（合成時每像素約 140 bytes），手機上限較低
function exportTextureQuality(outH) {
  const fr = frameRect;
  if (!fr || bounds.isEmpty()) return state.quality;
  const c = bounds.getCenter(new THREE.Vector3());
  const rad = bounds.getSize(new THREE.Vector3()).length() / 2;
  const d = Math.max(0.05, camera.position.distanceTo(c) - rad * 0.5); // 物件最靠近鏡頭的部分最大
  const pxPerUnit = (outH / fr.h) * fr.H / (2 * d * Math.tan((camera.fov * DEG) / 2));
  const ppm = (pxPerUnit / 100) * 1.15; // 場景 1 單位 = 100 mm
  const maxPx = matchMedia('(pointer: coarse)').matches ? 5e6 : 10e6;
  const ppmCap = Math.min(48, Math.sqrt(maxPx / (layout.W * layout.H)));
  const q = Math.min(ppm, ppmCap) * Math.max(layout.W, layout.H);
  const maxTex = renderer.capabilities.maxTextureSize;
  return Math.min(maxTex, Math.max(state.quality, Math.ceil(q / 256) * 256));
}

const rasterCache = { key: '', map: new Map() };
let imgSeq = 0;
const artId = (a) => `${(a.img._pid ||= ++imgSeq)}${a.fit || ''}`; // 快取用：同一份圖稿、同樣的置入方式

// 材質合成：主執行緒準備圖稿與遮罩（有快取），最重的起伏與貼圖合成交給背景執行緒，
// 計算期間畫面仍可操作。連續變更時只套用最後一次的結果
let texWorker = null, texWorkerTried = false;
let texBusy = false, texAgain = false, texWaiters = [], texSeq = 0;
const texPending = new Map();
function textureWorker() {
  if (!texWorkerTried) {
    texWorkerTried = true;
    texWorker = createTextureWorker(patternSource());
    if (texWorker) {
      texWorker.onmessage = (e) => {
        const cb = texPending.get(e.data.id);
        texPending.delete(e.data.id);
        if (!cb) return;
        if (e.data.error) { console.warn('背景材質計算失敗，改在主執行緒計算', e.data.error); dropWorker(); cb(null, true); }
        else cb(e.data.r);
      };
      // 瀏覽器不允許背景執行緒（例如內容安全政策）時改回主執行緒
      texWorker.onerror = (e) => { e.preventDefault?.(); console.warn('背景執行緒無法使用，改在主執行緒計算材質'); const cbs = [...texPending.values()]; texPending.clear(); dropWorker(); for (const cb of cbs) cb(null, true); };
    }
  }
  return texWorker;
}
function dropWorker() { try { texWorker?.terminate(); } catch { /* 忽略 */ } texWorker = null; }

// 回傳 Promise：這次（或之後合併進來的）設定套用到材質後完成
function regenTextures({ placeholder = false } = {}) {
  if (placeholder) applyPlaceholder();
  return new Promise((resolve, reject) => { texWaiters.push({ resolve, reject }); runTextures(); });
}
function runTextures() {
  if (texBusy) { texAgain = true; return; } // 正在算：算完後直接用最新設定重算，舊結果丟掉
  texBusy = true; texAgain = false;
  const finish = (err) => {
    texBusy = false;
    if (texAgain && !err) { runTextures(); return; }
    const ws = texWaiters; texWaiters = [];
    for (const w of ws) err ? w.reject(err) : w.resolve();
  };
  let prep;
  try { prep = prepareTextures(); } catch (e) { finish(e); return; }
  const done = (r) => {
    if (texAgain) { finish(); return; }
    try {
      prep.apply(r || composeBoth(fillPrints(prep.job)));
      finish();
    } catch (e) { finish(e); }
  };
  const w = textureWorker();
  if (!w) { done(null); return; }
  if (!w.drawsPrints) fillPrints(prep.job);
  const id = ++texSeq;
  texPending.set(id, done);
  w.postMessage({ id, job: prep.job });
}

// 版面改變（換品項、改尺寸）時，舊貼圖的座標已經對不上：先換成素色紙，等新貼圖算好
function applyPlaceholder() {
  const pap = paper(), lam = lamination();
  const [r, g, b] = hexToRgb(state.paperColor || pap.color).map((v) => Math.round(v * 255));
  for (const mat of [mats.out, mats.in]) {
    const px = (a) => new Uint8Array(a);
    const d = {
      w: 1, h: 1,
      cU: px([r, g, b, 255]),
      ormU: px([255, Math.round((lam.rough ?? pap.rough) * 255), Math.round((pap.metal || 0) * 255), 255]),
      nU: px([128, 128, 255, 255]),
      coatU: px([Math.round((lam.coat ?? pap.coat ?? 0) * 255), Math.round((lam.coatRough ?? 0.12) * 255), 255, 255]),
      // 保留珠光／鏤空貼圖的有無，材質不必重新編譯
      iridU: mat.iridescenceMap ? px([0, 0, 0, 255]) : null,
      alphaU: mat.alphaMap ? px([255, 255, 255, 255]) : null,
      P: new Uint8ClampedArray([r, g, b, 255]),
    };
    applySurface(mat, surfaceFromData(d), { sheen: lam.sheen || 0, detailTex: getDetail(pap.detail).tex, repeatX: layout.W / TILE_MM, repeatY: layout.H / TILE_MM, detailStrength: pap.detailStrength, toneStrength: pap.colorVar, foil: pap.foil, spec: paperSpec(pap, lam) });
  }
  invalidate();
}

function prepareTextures() {
  const pap = paper(), lam = lamination();
  const ppm = ppmFor();
  const w = Math.max(2, Math.round(layout.W * ppm)), h = Math.max(2, Math.round(layout.H * ppm));

  // 點陣化結果依「版面 + 解析度 + 出血 + 檔案」快取，只改紙材或加工參數時不必重算
  const ckey = `${JSON.stringify([layout.pieces, layout.sample], (key, v) => (key === 'holes' || key === 'corners' ? undefined : v))}|${w}x${h}|${state.bleed}|${product().group}`;
  if (rasterCache.key !== ckey) { rasterCache.key = ckey; rasterCache.map = new Map(); }
  const cached = (k, fn) => {
    if (!rasterCache.map.has(k)) rasterCache.map.set(k, fn());
    return rasterCache.map.get(k);
  };

  const artData = {}, bare = pap.red ? 'red' : !!pap.white;
  const groups = artGroups();
  for (const side of ['out', 'in']) {
    if (groups.length === 1) {
      const a = state.art[side];
      artData[side] = a
        ? cached(`art${artId(a)}`, () => readPixels(artOnSheet(a, w, h)))
        : cached(`sample-art-${side}-${bare}`, () => readPixels(sampleCanvas(layout, side, 'art', ppm, product().group, bare)));
      continue;
    }
    // 多個部件：沒上傳的部件沿用範例圖稿，上傳的部件貼在各自的位置
    const parts = groups.map((g) => state.art[artKey(side, g.id)]);
    artData[side] = cached(`artg-${side}-${bare}-${parts.map((a) => (a ? artId(a) : 's')).join('-')}`, () => {
      const c = parts.every(Boolean) ? blankCanvas(w, h) : sampleCanvas(layout, side, 'art', ppm, product().group, bare);
      const ctx = c.getContext('2d');
      groups.forEach((g, i) => { if (parts[i]) placeOnSheet(ctx, parts[i], g, side, w, h); });
      return readPixels(c);
    });
  }

  const sampleMask = (side, name) => cached(`sample-${side}-${name}-${!!pap.red}`, () => coverage(readPixels(sampleCanvas(layout, side, name, ppm, product().group, pap.red ? 'red' : false)), false));

  const bySide = { out: [], in: [] };
  let cut = null;
  for (const L of state.layers) {
    if (!L.visible || TRIMS.includes(L.type)) continue;
    let m = null;
    if (L.src === 'sample') {
      m = sampleMask(L.side, L.sample || FINISHES[L.type].sample);
      if (L.type === 'coldfoil' && !L.sample && !m.some((v) => v > 0.5)) m = sampleMask(L.side, 'title'); // 紅包袋的範例只有燙金那一塊
      if (L.invert) m = m.map((v) => 1 - v);
    } else if (L.src === 'upload') {
      const g = groups.length > 1 ? groups.find((x) => x.id === L.group) || groups[0] : null;
      if (L.img && !g) m = cached(`mask${artId(L.img)}-${L.invert}`, () => coverage(readPixels(artOnSheet(L.img, w, h)), L.invert));
      else if (L.img) m = cached(`mask${artId(L.img)}-${L.invert}-${g.id}-${L.side}`, () => {
        const c = blankCanvas(w, h);
        placeOnSheet(c.getContext('2d'), L.img, g, L.side, w, h);
        return coverage(readPixels(c), L.invert);
      });
    } else {
      m = coverageFromArt(artData[L.side], L.src, L.thr, L.invert);
    }
    if (!m) continue;
    if (L.type === 'diecut') {
      const mo = L.side === 'out' ? m : mirrorX(m, w, h);
      if (!cut) cut = new Float32Array(w * h);
      for (let i = 0; i < cut.length; i++) cut[i] = Math.max(cut[i], mo[i]);
    }
    const params = L.type === 'coldfoil' ? { ...L.params, c1: hexToRgb(L.params.c1), c2: hexToRgb(L.params.c2) } : L.params;
    bySide[L.side].push({ type: L.type, params, mask: m, id: L.id });
  }

  // 箔卡單面裱箔時，內側是白卡；單面染紅的紅包紙，內側是白的；灰銅卡的背面是灰的
  const back = pap.core && (pap.red || pap.duplex || state.foilSide === 'single') ? { ...pap, metal: 0, irid: 0, holo: 0, coat: 0, foil: false, rough: 0.72, color: pap.core, inkDull: 0.05 } : null;
  const whiteOf = (k) => {
    const mode = whiteMode();
    if (mode === 'none' || !artData[k] || (k === 'in' && back)) return null;
    let m = null;
    if (mode === 'upload') {
      for (const g of groups) {
        const a = state.whiteArt[artKey(k, g.id)];
        if (!a || (k === 'in' && g.outOnly)) continue;
        const one = cached(`white${artId(a)}-${g.id}-${k}`, () => {
          const c = groups.length > 1 ? blankCanvas(w, h) : artOnSheet(a, w, h);
          if (groups.length > 1) placeOnSheet(c.getContext('2d'), a, g, k, w, h);
          const px = readPixels(c);
          // 去背的檔案以有內容的地方為白墨（不管什麼顏色）；不透明的檔案以黑色為白墨
          return hasAlpha(a.img) ? Float32Array.from({ length: w * h }, (_, i) => px.data[i * 4 + 3] / 255) : coverage(px, false);
        });
        m = m ? m.map((v, i) => Math.max(v, one[i])) : one;
      }
    } else {
      const px = artData[k].data;
      m = new Float32Array(w * h);
      for (let i = 0, j = 0; i < m.length; i++, j += 4) {
        const u = mode === 'all' ? 1 : clamp((Math.min(px[j], px[j + 1], px[j + 2]) / 255 - 0.8) / 0.12);
        m[i] = (px[j + 3] / 255) * u;
      }
    }
    return m && state.whiteK < 1 ? m.map((v) => v * state.whiteK) : m;
  };
  const face = (k) => { const q = (k === 'in' && back) || pap; return { paper: q, paperRGB: hexToRgb(q === back ? back.color : state.paperColor || pap.color), white: whiteOf(k), print: printOf(k) }; };
  // 紅包紙的花紋；內側看到的是左右相反的同一張紙
  const printOf = (k) => {
    const p = pap.print;
    if (!p || (k === 'in' && !p.both)) return null;
    return { kind: p.kind, W: layout.W, H: layout.H, flip: k === 'in', rgb: hexToRgb(p.color), metal: p.metal, rough: p.rough, relief: p.relief };
  };
  const side = (k) => ({ ...face(k), art: artData[k] ? artData[k].data : null, layers: bySide[k].map((L) => ({ type: L.type, params: L.params, mask: L.mask })) });
  const job = { w, h, ppm, lam, out: side('out'), in: side('in'), cut };
  return { job, apply: (r) => applyTextures(r, bySide, w, h) };
}

// 背景（或主執行緒）算好的結果套用到材質
function applyTextures(r, bySide, w, h) {
  const pap = paper(), lam = lamination();
  const det = getDetail(pap.detail);
  const sOut = surfaceFromData(r.out), sIn = surfaceFromData(r.in);
  const o = {
    toneStrength: pap.colorVar, foil: pap.foil, spec: paperSpec(pap, lam),
    sheen: lam.sheen || 0,
    detailTex: det.tex,
    repeatX: layout.W / TILE_MM, repeatY: layout.H / TILE_MM,
    detailStrength: pap.detailStrength,
    span: Math.max(layout.pieces[0].w, layout.pieces[0].h) * 0.0034,
  };
  applySurface(mats.out, sOut, o);
  applySurface(mats.in, sIn, o);
  mats.edge.color.set(state.edgeOn ? state.edgeColor : coreColor());
  mats.plain.color.set(coreColor());
  const pp = mats.paperPlain;
  pp.color.set(coreColor());
  pp.roughness = lam.rough ?? (pap.core ? 0.72 : pap.rough);
  pp.specularIntensity = o.spec;
  pp.sheen = Math.max(o.sheen, 1e-4); // 同 applySurface：避免換上膜時重新編譯
  pp.userData.u.detailMap.value = o.detailTex;
  pp.userData.u.dustOn.value = o.detailTex.userData.dust;
  pp.userData.u.detailRepeat.value.set(o.repeatX, o.repeatY).multiplyScalar(o.detailTex.userData.scale);
  pp.userData.u.detailStrength.value = o.detailStrength * (lam.detailMul ?? 1);
  pp.userData.u.toneStrength.value = pap.colorVar || 0;
  pp.needsUpdate = true;

  surfaces = { out: sOut, in: sIn, w, h, product: state.product };
  lastMasks = bySide;
  overlayCache = null;
  previewCache = null;
  if (state.view === 'die') drawDie();
  invalidate();
}

let texTimer = 0;
// 顯示「產生材質中」直到材質套用完成（期間畫面照常可以操作）
function texturesUI(opts) {
  if (!noteTimer) $('#busy').hidden = noDie();
  return regenTextures(opts)
    .catch((e) => { console.error(e); alertInline('材質產生失敗：' + e.message); })
    .finally(() => { if (!texBusy && !noteTimer) $('#busy').hidden = true; invalidate(); });
}
function scheduleTextures(delay = 40) {
  clearTimeout(texTimer);
  if (!noteTimer) $('#busy').hidden = noDie();
  texTimer = setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => texturesUI())), delay);
}

// 展開圖加上圓角與打洞（後加工圖層）
const makeLayout = () => applyTrim(product().layout(dims()), product().trim, state.layers);
// 改圓角或打洞：只有外形變，圖稿與材質不必重算
function retrim() {
  if (anim.active && !anim.exporting) stopAnim();
  layout = makeLayout();
  rebuildGeometry(false);
  if (state.view === 'die') drawDie();
}

function rebuildLayout(frame) {
  if (anim.active && !anim.exporting) stopAnim(); // 改版面時先結束動畫，還原開合
  layout = makeLayout();
  updateSheetInfo();
  renderUploads(); // 上傳欄位、建議尺寸與遮罩的部件選項都依版面而定
  renderPhotoComps();
  renderLayers();
  clearTimeout(texTimer);
  texturesUI({ placeholder: true });
  rebuildGeometry(frame, true);
}

/* ================= 展開圖 ================= */

function toCanvas(imgData) {
  const c = document.createElement('canvas');
  c.width = imgData.width; c.height = imgData.height;
  c.getContext('2d').putImageData(imgData, 0, 0);
  return c;
}

function overlayFor(side) {
  overlayCache ||= {};
  if (overlayCache[side]) return overlayCache[side];
  const { w, h } = surfaces;
  const list = [];
  for (const L of lastMasks[side]) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const img = new ImageData(w, h);
    const [r, g, b] = hexToRgb(FINISHES[L.type].tint);
    for (let i = 0; i < L.mask.length; i++) {
      const a = L.mask[i];
      if (a < 0.01) continue;
      const stripe = ((i % w) + ((i / w) | 0)) % 10 < 4 ? 1 : 0.6;
      img.data[i * 4] = r * 255; img.data[i * 4 + 1] = g * 255; img.data[i * 4 + 2] = b * 255;
      img.data[i * 4 + 3] = a * 190 * stripe;
    }
    c.getContext('2d').putImageData(img, 0, 0);
    list.push(c);
  }
  return (overlayCache[side] = list);
}

function drawDie() {
  const side = state.dieSide;
  const cs = getComputedStyle(document.documentElement);
  // 第一次載入或剛換品項、圖稿還沒算完時先只畫線，不要把上一個品項的圖稿疊在新的刀模上
  const fresh = !!surfaces.out && surfaces.product === state.product;
  if (fresh) (previewCache ||= {})[side] ||= toCanvas(surfaces[side].preview);
  drawDieline($('#die-canvas'), {
    layout, side,
    preview: fresh ? previewCache[side] : null,
    overlays: fresh ? overlayFor(side) : [],
    showArt: state.dieArt, showFinish: state.dieFinish, showSafe: state.dieSafe,
    ink: cs.getPropertyValue('--ink').trim(), muted: cs.getPropertyValue('--muted').trim(), bg: cs.getPropertyValue('--stage').trim(),
  });
  // 後加工色塊的圖例：列出目前這一面的每一層加工
  const legend = $('#die-fin-legend');
  legend.innerHTML = '';
  for (const L of lastMasks[side]) {
    const item = el('span', { class: state.dieFinish ? '' : 'off' }, `<i></i>${layerTitle(L)}`);
    item.firstChild.style.setProperty('--c', FINISHES[L.type].tint);
    legend.append(item);
  }
}

/* ================= 介面 ================= */

function el(tag, attrs = {}, html = '') {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  if (html) e.innerHTML = html;
  return e;
}

// 圖檔有沒有透明的地方（結果記在圖上）
function hasAlpha(img) {
  if (img._alpha === undefined) { const d = readPixels(rasterize(img, 96, 96)).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 128) n++; img._alpha = n > 20; }
  return img._alpha;
}

/* ---------- 1 品項 ---------- */

// 品項分兩層：先選類別（一般印刷／專輯包裝／刀模包裝／自訂刀模），只列出該類別的品項；預設為目前品項所屬的類別。
// 類別頁（album.html 等）固定為該頁的類別，類別膠囊隱藏，改由頁首的類別選單切換頁面
let productCat = PAGE_CAT?.id || null;
function renderProducts() {
  productCat ||= product().group;
  for (const b of $('#prod-cat').children) b.setAttribute('aria-pressed', String(b.dataset.g === productCat));
  for (const g of ['print', 'album', 'box', 'custom']) {
    const box = $(`#products-${g}`);
    box.hidden = g !== productCat;
    if (g === 'custom') continue; // 見 renderOwn
    box.innerHTML = '';
    let kind = null;
    for (const P of PRODUCTS.filter((p) => p.group === g)) {
      if (P.kind && P.kind !== kind) { kind = P.kind; box.append(el('div', { class: 'chip-kind' }, { ...BOX_KINDS, sheet: '單張', fold: '折頁', env: '信封・紅包袋' }[kind])); } // 盒型依主要材質分組
      box.append(el('button', { class: 'chip', 'aria-pressed': String(P.id === state.product), onclick: () => selectProduct(P.id) }, `<b>${P.name}</b><small>${P.sub}</small>`));
    }
  }
  // 分隔線下標示目前的品項：切換類別只是瀏覽，下方的尺寸與選項仍屬於這個品項
  const P = product();
  const other = P.group !== productCat ? `<em>屬於${getCategory(P.group).name}</em>` : '';
  $('#cur-product').innerHTML = P.own ? `<small>目前刀模</small><b>${fmt(dims().w)} × ${fmt(dims().h)} mm</b>${other}` : `<small>目前品項</small><b>${P.name}</b>${other}`;
  $('#own-link').hidden = PAGE_CAT?.id !== 'box' || !!window.__PROOFROOM_ARTIFACT__; // 公版沒有合適的盒型時，指到自訂刀模
  $('#custom-die').hidden = productCat !== 'custom';
  renderOwn();
}

/* ---------- 自訂刀模 ---------- */

// 復原之後可能換回另一份刀模，形狀不同就不能拿目前開啟的檔案來調整
const noDie = () => !!product().own && !!dims().blank; // 自訂刀模頁還沒放刀模
const ownDies = new Map(); // state.die → 刀模檔與線條的設定；跟著自動保存、復原與專案檔，之後才能再調整線條
// 目前這份刀模的線條來源。沒有原始檔（以前存的）或讀不到時，用目前的外形重建
async function ownSource() {
  const d = dims(), kind = d.kind || '', rec = ownDies.get(state.die);
  if (rec) try { rec.src ||= await openDie(rec.file); return { ...rec, kind, w: Math.abs(d.w - rec.dw) > 0.04 ? d.w : rec.w }; } catch (e) { console.warn('讀不到原本的刀模檔', e); }
  const file = dieFile(d);
  return { file, src: await openDie(file), page: 0, roles: {}, uses: {}, edits: null, paper: null, w: 0, useArt: true, artId: null, kind };
}
function renderOwn() {
  const box = $('#products-custom'), d = state.dimsBy.custom;
  box.innerHTML = '';
  const have = d && !d.blank;
  if (have && !PAGE_CAT) box.append(el('button', { class: 'chip', 'aria-pressed': String(state.product === 'custom'), onclick: () => { if (state.product !== 'custom') selectProduct('custom'); } }, `<b>我的刀模</b><small>${fmt(d.w)} × ${fmt(d.h)} mm</small>`));
  box.append(el('button', { class: 'chip up-die', onclick: () => $('#own-file').click() }, `<b>${have ? '換一個檔案' : '上傳刀模檔'}</b><small>PDF・AI・SVG</small>`));
  if (!have || PAGE_CAT) box.append(el('button', { class: 'chip', onclick: () => openOwn(sampleDie()) }, `<b>${have ? '載入範例' : '先用範例試試'}</b><small>三角柱盒</small>`));
  syncNoDie();
}
// 自訂刀模頁一開始沒有東西可看：畫面換成上傳區，後面的步驟等放了刀模才能用
function syncNoDie() {
  const no = noDie(), was = document.body.classList.contains('no-die');
  document.body.classList.toggle('no-die', no);
  $('#own-start').hidden = $('#own-tips').hidden = !no;
  for (const b of document.querySelectorAll('.rail [data-step]:not([data-step="sec-product"]), .viewtabs button, #btn-svg, #proj-save')) b.disabled = no;
  if (PAGE_CAT?.id === 'custom') $('#product-lead').textContent = no ? '上傳自己的刀模檔，確認刀線與折線後會折成立體，再換紙材、放圖稿與後加工。' : '尺寸照檔案；要縮放時改展開寬，高度會等比例調整。折線會自動判斷怎麼折，不對的地方可以自己改。';
  if (no && !was) { if (state.view !== '3d') setTab('3d'); showStep('sec-product'); }
}
// 讀刀模檔 → 確認線條 → 換成這個刀模。file 為 null：重新調整目前這一份的線條
async function openOwn(file) {
  busy('讀取刀模檔中');
  try {
    await new Promise((r) => setTimeout(r, 30)); // 先讓提示顯示出來
    const last = file ? null : await ownSource(), r = await askDie(file, last, () => busy());
    if (!r) return;
    const got = r.art ? await (busy('取出檔案裡的圖稿中'), r.art()) : null;
    if (got?.art && last?.useArt && (state.art.out?._id ?? null) !== last.artId) got.art = null; // 後來換過或調過圖稿的，只改線條時不要蓋掉
    const was = file ? null : dims(), same = was && !was.blank && (was.kind || '') === (r.dims.kind || '');
    state.dimsBy.custom = same ? { ...r.dims, ...foldsLike(was, r.dims.w / was.w) } : r.dims; // 只調整線條時，折法照舊；換了盒型就重新折
    if (!same) state.lid = getProduct('custom').lidAtStart(r.dims);
    if (!was && !got) dropFileArt();
    const news = got && putFileArt(got, !!was);
    state.die = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    ownDies.set(state.die, { ...r.state, file: file || last.file, dw: r.dims.w, artId: got?.art ? assetId(got.art) : last?.artId ?? null });
    productCat = 'custom';
    selectProduct('custom');
    renderPapers(); renderWhite(); renderLayers(); updateSheetInfo(); updateRail();
    if (canOpen()) foldTo(0, 1); // 先看到展開圖，再折起來
    touch();
    if (news) toast(`已依圖層放上${news}。`);
  } catch (e) { busy(); console.warn(e); alertInline(/[\u4e00-\u9fff]/.test(e.message) ? e.message : '這個檔案的內容無法分析，請另存成 PDF 或 SVG 再試一次。'); }
}
// 上一份刀模檔帶進來的白墨與加工，位置是配合那份刀模的
function dropFileArt() {
  state.layers = state.layers.filter((L) => L.from !== 'die');
  delete state.whiteArt.out;
}
// 檔案裡的圖稿、白墨與後加工各就各位。有白墨或加工圖層時回傳說明文字
function putFileArt({ art, white, layers, paper: pid }, again) {
  if (art) state.art.out = art;
  const old = again ? state.layers.filter((L) => L.from === 'die') : []; // 重新調整線條時，調過的加工參數留著
  dropFileArt();
  if (!white && !layers.length) { if (art) hideDemo('out'); return ''; }
  state.layers = state.layers.filter((L) => L.src !== 'sample' || TRIMS.includes(L.type)); // 檔案有自己的加工，範例的不留
  for (const { type, img, name } of layers) { const L = newLayer(type, { src: 'upload', img, imgName: name, from: 'die' }), was = old.find((q) => q.type === type); if (was) Object.assign(L.params, was.params); state.layers.push(L); }
  if (white) state.whiteArt.out = white;
  const pap = PAPERS.find((p) => p.id === pid), l = [white && '白墨', ...layers.map((q) => PART_ROLES[q.type])].filter(Boolean);
  if (pap && pap.id !== state.paper) { state.paper = pap.id; state.paperColor = null; $('#paper-color').value = pap.color; if (!state.lamSet) $('#lam').value = state.lam = 'none'; l.push(`紙材換成${pap.name}`); }
  if (white && paper().white) state.white[state.paper] = 'upload';
  return l.join('、');
}
// 折起（0）或攤平（1）的過程。形狀變化很大，鏡頭邊折邊調整遠近；從正上方看時順便轉到斜的角度
let folding = 0;
function foldTo(to, from = state.open, lid = state.lid) {
  if (anim.active) stopAnim();
  endTween();
  const id = (folding = performance.now()), dur = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1500;
  const at = () => camera.position.clone().sub(controls.target).normalize(), d0 = at(), d1 = to < 0.5 && d0.y > 0.9 ? new THREE.Vector3(...VIEWS.three).normalize() : null;
  let last = at(); const lid0 = state.lid;
  const step = (now) => {
    if (folding !== id) return;
    const u = dur ? clamp((now - id) / dur, 0, 1) : 1, e = u * u * (3 - 2 * u);
    state.open = from + (to - from) * e; state.lid = lid0 + (lid - lid0) * e; $('#open').value = state.open;
    rebuildGeometry(false);
    if (last && at().distanceTo(last) < 1e-3) { // 過程中使用者自己轉了畫面，就不再動鏡頭
      if (d1) camera.position.copy(controls.target).add(d0.clone().lerp(d1, e).normalize().multiplyScalar(camera.position.distanceTo(controls.target)));
      fitCamera(bounds, 0.74); last = at();
    } else last = null;
    if (u < 1) requestAnimationFrame(step); else { folding = 0; ownFold.sync(); touch(); }
  };
  if (from !== state.open) { state.open = from; rebuildGeometry(false); }
  requestAnimationFrame(step);
}
// 滑桿拖動時外形會變大變小，超出畫面才往後退
function fitFold(done) {
  const pts = []; collectCorners(productObj, pts);
  const o = frameOverflow(pts, 0.96); if (o > 1 || (done && o < 0.55)) reframeKeep();
}
const ownFold = foldPanel($('#own-fold'), {
  dims, open: () => state.open, fold: (to, lid) => foldTo(to, state.open, lid),
  lid: () => state.lid, setLid: (v) => { state.lid = v; if (state.open > 0) { state.open = 0; $('#open').value = 0; } rebuildGeometry(false); fitFold(); touch(); },
  change: (kind) => {
    if (kind === 'kind') { state.lid = product().lidAtStart(dims()); renderOwnFold(); syncCompList(); scheduleTextures(); foldTo(0, 1); touch(); return; } // 從展開圖重新折一次給使用者看
    renderOwnFold();
    if (kind === 'pose') syncCompList();
    if (state.open > 0.5) foldTo(0); else rebuildGeometry(kind === 'angle' ? false : 'keep', true);
    touch();
  },
});
function renderOwnFold() {
  const on = !!product().own && canOpen();
  $('#own-fold').hidden = !on;
  $('#open-label').textContent = product().own ? '折起・攤平' : '開合';
  if (on) ownFold.sync();
}
function bindOwn() {
  const box = $('#custom-die'), has = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  box.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); box.classList.add('drag'); } });
  box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drag'); });
  box.addEventListener('drop', (e) => { box.classList.remove('drag'); const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); openOwn(f); } });
  const pick = $('#own-file');
  pick.accept = DIE_ACCEPT;
  pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) openOwn(f); });
  $('#own-pick').addEventListener('click', () => pick.click());
  $('#own-sample').addEventListener('click', () => openOwn(sampleDie()));
  $('#own-lines').addEventListener('click', () => openOwn(null));
  $('#own-w').addEventListener('change', (e) => {
    const v = clamp(parseFloat(e.target.value) || dims().w, 15, 2500);
    if (Math.abs(v - dims().w) > 0.04) { state.dimsBy.custom = rescale(dims(), v); renderOwn(); rebuildLayout('keep'); }
    e.target.value = fmt(dims().w);
  });
}

// 類別頁：標題、說明文字與頁首的類別選單（切換到其他類別頁或回主頁）
function setupPageCategory() {
  const art = window.__PROOFROOM_ARTIFACT__; // 單頁託管（artifact）沒有其他頁面可連
  if (art) $('#brand-home').removeAttribute('href');
  if (!PAGE_CAT) return;
  if (PAGE_CAT.id === 'custom') {
    $('#t-product').textContent = $('#rail-product').textContent = STEP_OF.product = STEP_OF.dimsBy = '刀模與尺寸';
  }
  $('#own-link a').href = pageHref('custom');
  $('#own-std a').href = pageHref('box');
  $('#own-std').hidden = !!art;
  document.title = `Proofroom 打樣室・${PAGE_CAT.name}`;
  $('#prod-cat').hidden = true;
  $('#product-lead').textContent = '選擇品項，再調整尺寸與結構選項。紙張、磅數與浪板楞型在下一步「紙材」選。';
  if (art) { $('#brand-sub').textContent = PAGE_CAT.name; return; }
  $('#brand-sub').hidden = true;
  fillMenu(PAGE_CAT.id);
}

function bindProductCat() {
  for (const b of $('#prod-cat').children) b.addEventListener('click', () => { productCat = b.dataset.g; renderProducts(); });
}

// 換到紅包袋（或換走）時，紙材與上膜各自記住：紅包袋預設鳳花紋、不上膜，回到其他品項時還原
const paperMemo = {};
function swapPaper(from, to) {
  if (!!from.redPaper === !!to.redPaper) return;
  const key = (P) => (P.redPaper ? 'red' : 'main');
  paperMemo[key(from)] = { paper: state.paper, paperColor: state.paperColor, lam: state.lam };
  Object.assign(state, paperMemo[key(to)] || (to.redPaper ? { paper: 'red-phoenix', paperColor: null, lam: 'none' } : { paper: 'uncoated', paperColor: null }));
  $('#paper-color').value = state.paperColor || paper().color;
  $('#lam').value = state.lam;
  renderPapers();
  renderWhite();
}
function selectProduct(id) {
  if (anim.active) stopAnim();
  const before = product();
  state.product = id;
  const P = product(), wasWall = camera.up.z !== 0;
  state.gsm = P.gsm;
  swapPaper(before, P);
  applyWallMode();
  if (wasWall !== onWall()) setRoll(0);
  state.open = P.open ?? 0;
  state.disc = P.disc ?? 0;
  renderProducts();
  syncProductUI();
  rebuildLayout(true);
}

const presetIndex = (P, d) => P.presets.findIndex((p) => p[1] === d.w && p[2] === d.h && (p[3] === undefined || p[3] === d.d) && (!p[4] || Object.entries(p[4]).every(([k, v]) => d[k] === v)));
function syncProductUI() {
  const P = product(), d = dims(), fields = typeof P.fields === 'function' ? P.fields(d) : P.fields;
  for (const f of ['w', 'h', 'd', 's']) {
    const lab = $(`.num[data-f="${f}"]`);
    lab.hidden = !fields.includes(f);
    if (f === 'w') lab.firstElementChild.textContent = d.shape === 'circle' ? '直徑' : '寬';
    $(`#dim-${f}`).value = d[f] ?? '';
  }
  $('#dims').hidden = fields.length === 0;
  $('#own-size').hidden = $('#own-lines').hidden = !P.own || !!d.blank;
  if (P.own) { $('#own-w').value = fmt(d.w); }
  renderOwnFold();
  renderOptions();
  const pre = $('#preset');
  $('#preset-row').hidden = !P.presets;
  if (P.presets) {
    const opt = (p) => `<option value="${P.presets.indexOf(p)}">${p[0]}</option>`, [key, names] = P.presetGroups || [];
    pre.innerHTML = '<option value="">自訂尺寸</option>' + (key ? Object.entries(names).map(([v, n]) => `<optgroup label="${n}">${P.presets.filter((p) => p[4][key] === v).map(opt).join('')}</optgroup>`).join('') : P.presets.map(opt).join(''));
    const i = presetIndex(P, d);
    pre.value = i >= 0 ? String(i) : '';
  }
  $('#gsm').value = String(state.gsm);
  $('#hs-open').hidden = !canOpen();
  $('#hs-disc').hidden = P.disc === undefined;
  $('#open').value = state.open;
  $('#disc').value = state.disc;
  $('#disc-label').textContent = P.id.startsWith('lp') ? '取出唱片' : '取出光碟';
  const ds = $('#die-side');
  const names = sideNames();
  ds.children[0].textContent = names[0];
  ds.children[1].textContent = names[1];
}

function updateSheetInfo() {
  const { W, H } = layout;
  const px = (mm) => Math.round(((mm + 2 * BLEED) / 25.4) * 300);
  const groups = artGroups();
  let html = groups.length === 1
    ? `展開 ${fmt(W)} × ${fmt(H)} mm<br>含出血 ${fmt(W + 2 * BLEED)} × ${fmt(H + 2 * BLEED)} mm・300 dpi = ${px(W)} × ${px(H)} px`
    : groups.map((g) => `${g.name}展開 ${fmt(g.rect.w)} × ${fmt(g.rect.h)} mm（含出血 ${fmt(g.rect.w + 2 * BLEED)} × ${fmt(g.rect.h + 2 * BLEED)}）`).join('<br>');
  html += `<br>紙厚約 ${thickness().toFixed(2)} mm`;
  if (state.product === 'digipak') {
    const need = digipakNeeds(dims());
    if (dims().s < need) html += `<br><span class="warn">托盤加歌本合起來約需書背 ${need} mm，目前 ${dims().s} mm 會闔不起來</span>`;
  }
  $('#sheet-info').innerHTML = html;
  const full = product().thick?.(dims()) && FLUTE[dims().flute].t;
  $('#paper-info').textContent = `紙厚約 ${thickness().toFixed(2)} mm${full > thickness() + 0.01 ? `（標準 ${full} mm；盒子較小，畫面上按比例變薄）` : ''}`;
}

// 品項專屬選項（托盤、歌本等）
let optTimer = 0;
function renderOptions() {
  // paper 的選項（浪板的楞型、芯紙）屬於紙材，放在「紙材」步驟
  const main = $('#pkg-opts'), paperBox = $('#paper-opts');
  main.innerHTML = paperBox.innerHTML = '';
  const P = product(), d = dims(), board = !!P.thick?.(d);
  main.hidden = !P.options?.some((o) => !o.paper);
  paperBox.hidden = !P.options?.some((o) => o.paper);
  $('#gsm-row').hidden = board; // 浪板的厚度由楞型決定
  $('#paper-lead').textContent = board ? '浪板由面紙與中間的芯紙組成：先選楞型與芯紙，再選面紙的紙材；表面處理（上膜）會改變反光。' : '紙材決定表面紋理、光澤與紙色；表面處理（上膜）會改變反光。';
  if (!P.options) return;
  const apply = (o) => {
    // reframe：換擺放方式（平放／站立）時外形差很多，重新取景
    if (o.geometryOnly) {
      // 折頁在平放與站立之間切換：場景（牆面／桌面）與可用的構圖跟著變
      if (o.key === 'pose' && P.group === 'print') {
        // 平放與站立適合的開合不同：還停在預設值時跟著換，自己調過就不動
        const [to, from] = d.pose === 'stand' ? [P.standOpen, P.open] : [P.open, P.standOpen];
        if (state.open === from) $('#open').value = state.open = to;
        const was = camera.up.z !== 0; applyWallMode(); if (was !== onWall()) setRoll(0); syncCompList();
      }
      updateSheetInfo(); rebuildGeometry(o.reframe ? 'keep' : false, true); if (P.options.some((x) => x.when)) renderOptions(); return; }
    renderOptions();
    rebuildLayout(o.refit ? 'keep' : false);
  };
  let group = null;
  for (const o of P.options) {
    if (o.when && !o.when(d)) continue;
    // 選項很多時分組（例如 Digipak 的托盤／書背／歌本），每組前加一個小標
    const box = o.paper ? paperBox : main;
    if (o.group && o.group !== group) { group = o.group; box.append(el('div', { class: 'grp-label' }, group)); }
    const id = `opt-${o.key}`;
    let ctl;
    if (o.color) {
      ctl = el('input', { id, type: 'color' });
      ctl.value = d[o.key];
      ctl.addEventListener('input', () => { d[o.key] = ctl.value; rebuildGeometry(false, true); });
    } else if (o.choices) {
      // choices 可以是函式（依其他選項產生，例如依歌本頁數列出可翻開的位置）
      const list = typeof o.choices === 'function' ? o.choices(d) : o.choices;
      if (!list.some(([v]) => String(v) === String(d[o.key]))) d[o.key] = o.fallback ? o.fallback(d) : list[0][0];
      ctl = el('select', { id, onchange: (e) => { const was = d[o.key]; d[o.key] = o.number ? +e.target.value : e.target.value; if (o.set) { o.set(d, was); syncProductUI(); } apply(o); } });
      ctl.innerHTML = list.map(([v, n]) => `<option value="${v}" ${String(v) === String(d[o.key]) ? 'selected' : ''}>${n}</option>`).join('');
    } else {
      ctl = el('label', { class: 'num' });
      const input = el('input', { id, type: 'number', min: o.num[0], max: o.num[1], step: 0.5 });
      input.value = d[o.key];
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        if (!Number.isFinite(v)) return;
        d[o.key] = clamp(v, o.num[0], o.num[1]);
        clearTimeout(optTimer);
        optTimer = setTimeout(() => rebuildLayout(false), 400);
      });
      ctl.append(el('span', {}, ''), input, el('em', {}, 'mm'));
    }
    const r = el('div', { class: 'row' });
    r.append(el('label', { for: id }, o.label), ctl);
    box.append(r);
  }
}
const fmt = (v) => (Math.round(v * 10) / 10).toString();

// 換品項時的視角。站立的物件從正上方只看得到盒口，改用斜 45°
const homeView = () => (product().upright?.(dims(), state.open) || (product().own && canOpen() && state.open < 0.9) ? 'three' : 'top');

let dimTimer = 0;
function bindDims() {
  for (const f of ['w', 'h', 'd', 's']) {
    $(`#dim-${f}`).addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      if (!Number.isFinite(v)) return;
      const lim = { w: [20, 1200], h: [20, 1200], d: [5, 600], s: [0, 30] }[f];
      dims()[f] = clamp(v, lim[0], lim[1]);
      if (dims().shape === 'circle') dims().h = dims().w;
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => { syncPresetOnly(); rebuildLayout('keep'); }, 350);
    });
  }
  $('#preset').addEventListener('change', (e) => {
    const P = product();
    if (e.target.value === '') return;
    const p = P.presets[+e.target.value];
    Object.assign(dims(), { w: p[1], h: p[2] }, p[3] !== undefined ? { d: p[3] } : {}, p[4]); // p[4]：一起套用的版型
    syncProductUI();
    rebuildLayout('keep');
  });
  $('#gsm').innerHTML = GSM_OPTIONS.map((g) => `<option value="${g}">${g} g/m²</option>`).join('');
  $('#gsm').addEventListener('change', (e) => {
    state.gsm = +e.target.value;
    updateSheetInfo();
    rebuildGeometry(false);
  });
}
function syncPresetOnly() {
  const P = product(), d = dims();
  if (!P.presets) return;
  const i = presetIndex(P, d);
  $('#preset').value = i >= 0 ? String(i) : '';
}

/* ---------- 2 紙材 ---------- */

// 這種紙常見的顏色（例如炫光紙），直接點選
function renderTones() {
  const box = $('#paper-tones'), tones = paper().tones || [], now = (state.paperColor || paper().color).toLowerCase();
  box.hidden = !tones.length;
  box.replaceChildren(...tones.map(([name, c]) => el('button', { type: 'button', class: 'tone', title: name, 'aria-label': `紙色：${name}`, 'aria-pressed': String(c === now), style: `background:${c}`, onclick: () => {
    state.paperColor = c === paper().color ? null : c; $('#paper-color').value = c; syncTones(); scheduleTextures();
  } })));
}
function syncTones() {
  const now = $('#paper-color').value.toLowerCase();
  for (const [i, b] of [...$('#paper-tones').children].entries()) b.setAttribute('aria-pressed', String(paper().tones[i][1] === now));
}

const paperOpen = {}; // 紙材各組自己展開或收合的狀態
function renderPapers() {
  const box = $('#papers');
  box.innerHTML = '';
  $('#paper-color-row').hidden = !!paper().red; // 紅包紙以原色當底，不用選顏色
  renderTones();
  const pick = (p) => el('button', { class: 'paper', type: 'button', 'aria-pressed': String(p.id === state.paper), title: p.use ? `適合：${p.use}` : null, onclick: () => {
    state.paper = p.id;
    state.paperColor = null;
    $('#paper-color').value = p.color;
    // 還沒自己選過表面處理時改成不上膜，才看得到紙材本身的紋理與光澤
    if (!state.lamSet) $('#lam').value = state.lam = 'none';
    renderPapers();
    renderWhite();
    updateSheetInfo();
    scheduleTextures();
    rebuildGeometry(false);
  } }, `<i class="sw" style="background:${paperSwatch(p)}"></i><span><b>${p.name}</b><small>${p.note}</small></span>`);
  // 依種類分組、可以收合；選到的那一組一定展開
  const list = papersFor(product()), red = product().redPaper, groups = [...new Set(list.map((p) => p.g))];
  for (const g of groups) {
    const mine = list.filter((p) => p.g === g), has = mine.some((p) => p.id === state.paper);
    const d = el('details', { class: 'pgrp' }, `<summary>${red && g !== 'red' ? '白紙（紅色用印的）' : PAPER_GROUPS[g]}<small>${mine.length}</small></summary>`), grid = el('div', { class: 'pgrid' });
    d.open = has || red || (paperOpen[g] ?? g === 'basic');
    d.addEventListener('toggle', () => { paperOpen[g] = d.open; });
    grid.append(...mine.map(pick));
    d.append(grid); box.append(d);
  }
  if (!window.__PROOFROOM_ARTIFACT__) box.append(el('a', { class: 'link', href: `materials.html?paper=${state.paper}` }, '到材質室近看、比較紙張'));
}

// 芯紙的顏色；刷邊上色時整個切面都染到，芯紙也一樣
function syncCore() { mats.core.set(state.edgeOn ? state.edgeColor : (CORES[dims().core] || CORES.kraft)[1]); }

// 白墨底：牛皮、黑卡與銀箔卡才有。先印白墨再印彩色，沒鋪白的地方透出紙的本色
function renderWhite() {
  const box = $('#white-opts'), pap = paper();
  box.hidden = !pap.white;
  box.innerHTML = '';
  if (!pap.white) return;
  const pick = (id, label, map, value, fn) => {
    const s = el('select', { id, onchange: (e) => fn(e.target.value) });
    s.innerHTML = Object.entries(map).map(([k, n]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${n}</option>`).join('');
    const r = el('div', { class: 'row' });
    r.append(el('label', { for: id }, label), s);
    box.append(r);
  };
  const mode = whiteMode(), names = sideNames(), single = pap.foil && state.foilSide === 'single';
  const under = pap.red ? '紅紙' : pap.under;
  if (pap.foil) pick('foil-side', '裱箔面', { single: `只有${names[0]}（${names[1]}為白卡）`, both: '雙面' }, state.foilSide, (v) => { state.foilSide = v; renderWhite(); scheduleTextures(); });
  pick('white-mode', '白墨', WHITE_MODES, mode, (v) => { state.white[state.paper] = v; renderWhite(); scheduleTextures(); updateRail(); });
  if (mode !== 'none') box.append(row('白墨濃度', rangeCtl(0.1, 1, 0.05, state.whiteK, (v) => `${Math.round(v * 100)}%`, (v) => { state.whiteK = v; scheduleTextures(); })));
  const hint = {
    none: pap.red ? '圖稿直接印在紅紙上：深色印得出來，白色與淺色會透成紅色，所以白底的圖稿不必去背。要印白色或淺色，選有鋪白墨的方式。' : `油墨是半透明的，直接印會透出${under}；圖稿裡的白色等於沒有印。`,
    whites: `圖稿中的白色印成白墨，其他顏色直接印在${under}上${pap.foil ? '，帶有金屬光澤' : '，顏色較深'}。`,
    all: `圖稿有畫面的地方先鋪一層白墨，顏色最接近原稿；透明的地方露出${under}。`,
    upload: `和圖稿同尺寸的檔案，指定哪裡印白墨：白底黑圖時黑色＝白墨；去背 PNG 時有內容的地方＝白墨。沒上傳的面不印白墨，透出${under}。`,
  }[mode];
  if (mode === 'upload') {
    for (const g of artGroups()) for (const side of g.outOnly || single ? ['out'] : ['out', 'in']) {
      const slot = artKey(side, g.id), a = state.whiteArt[slot], title = `${g.name}${g.outOnly ? '' : names[side === 'out' ? 0 : 1]}白墨`;
      const set = async (f) => { try { state.whiteArt[slot] = await loadArt(f); touch(); renderWhite(); scheduleTextures(); } catch (e) { alertInline(e.message); } };
      const r = el('div', { class: 'up mini' }), thumb = el('div', { class: 'thumb' }), warn = a && artWarn(a, g);
      if (a) thumb.style.backgroundImage = `url(${a.img.src})`;
      const input = el('input', { type: 'file', accept: ART_ACCEPT, 'aria-label': `上傳${title}圖層` });
      input.addEventListener('change', () => input.files[0] && set(input.files[0]));
      const up = el('span', { class: 'btn ghost sm filebtn' }, '上傳'), btns = el('div', { class: 'b' });
      up.append(input); btns.append(up);
      if (a) btns.append(el('button', { class: 'btn ghost sm', onclick: () => { state.whiteArt[slot] = null; renderWhite(); scheduleTextures(); } }, '清除'));
      const info = el('div', { class: 't' });
      info.append(el('b', {}, title), el('small', warn ? { class: 'warn' } : {}, a ? warn || esc(a.name) : '尚未上傳'));
      r.append(thumb, info, btns);
      r.addEventListener('dragover', (e) => { e.preventDefault(); r.classList.add('drag'); });
      r.addEventListener('dragleave', () => r.classList.remove('drag'));
      r.addEventListener('drop', (e) => { e.preventDefault(); r.classList.remove('drag'); if (e.dataTransfer.files[0]) set(e.dataTransfer.files[0]); });
      box.append(r);
    }
  }
  box.append(el('p', { class: 'hint' }, hint));
  // 圖稿沒有去背時，整個底（含白色背景）都會被當成要印的內容
  const solid = artGroups().some((g) => { const a = state.art[artKey('out', g.id)]; return a && !hasAlpha(a.img); });
  if (solid && (mode === 'whites' || mode === 'all')) box.append(el('p', { class: 'hint white-warn' }, `上傳的圖稿沒有去背，${mode === 'all' ? '整面' : '白色背景也'}會印上白墨，看不到${under}。想露出${under}，請把背景改成透明的 PNG，或改用「${WHITE_MODES.upload}」。`));
  syncRanges();
}

function bindPaper() {
  $('#paper-color').value = paper().color;
  $('#paper-color').addEventListener('input', (e) => { state.paperColor = e.target.value; syncTones(); scheduleTextures(120); });
  $('#paper-color-reset').addEventListener('click', () => { state.paperColor = null; $('#paper-color').value = paper().color; syncTones(); scheduleTextures(); });
  $('#lam').innerHTML = LAMINATIONS.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
  $('#lam').value = state.lam;
  $('#lam').addEventListener('change', (e) => { state.lam = e.target.value; state.lamSet = true; scheduleTextures(); });
  $('#edge-on').addEventListener('change', (e) => { state.edgeOn = e.target.checked; mats.edge.color.set(state.edgeOn ? state.edgeColor : coreColor()); syncCore(); });
  $('#edge-color').addEventListener('input', (e) => {
    state.edgeColor = e.target.value;
    if (state.edgeOn) { mats.edge.color.set(state.edgeColor); syncCore(); }
  });
}

/* ---------- 3 圖稿 ---------- */

// 圖稿要對到的版面：部件的展開尺寸，或唱片圓標（圓標沒有出血）
const discSize = () => product().discMM || 120;
const checkSlot = (a, g) => (g ? checkArt(a, g.rect.w, g.rect.h, state.bleed ? BLEED : 0) : checkArt(a, discSize(), discSize(), 0));
const artWarn = (a, g) => { const c = checkSlot(a, g); return c.level === 'warn' || c.mismatch ? c.msgs[0] || '' : ''; };
// 圖稿檔案的規格摘要
const artSpec = (a, c) => [
  a.phys ? `${fmt(a.phys.w)} × ${fmt(a.phys.h)} mm` : a.vector ? 'SVG' : `${a.img.naturalWidth} × ${a.img.naturalHeight} px`,
  c.dpi === null ? '向量' : `${c.dpi} dpi`,
].join('・');

// 圖稿的檢查結果與置入方式：上傳後顯示在該欄位下方
function artDetail(a, g, changed) {
  const c = checkSlot(a, g), box = el('div', { class: 'art-info' });
  box.append(el('p', { class: `chk ${c.level}` }, `<i aria-hidden="true"></i><span>${artSpec(a, c)}${c.msgs.length ? `<br>${c.msgs.join('<br>')}` : '・符合版面'}</span>`));
  const ctl = el('div', { class: 'art-ctl' });
  if (a.pdf?.pages > 1) {
    const s = el('select', { 'aria-label': 'PDF 頁碼' });
    s.innerHTML = Array.from({ length: a.pdf.pages }, (_, i) => `<option value="${i + 1}" ${i + 1 === a.pdf.page ? 'selected' : ''}>第 ${i + 1} 頁／共 ${a.pdf.pages} 頁</option>`).join('');
    s.addEventListener('change', async () => {
      try { changed({ ...(await loadPdfPage(a.pdf.file, +s.value)), name: a.name, fit: a.fit }); } catch (e) { alertInline(e.message); }
    });
    ctl.append(s);
  }
  if (c.mismatch || a.fit || a.phys) {
    const s = el('select', { 'aria-label': '置入方式', onchange: () => changed({ ...a, fit: s.value }) });
    s.innerHTML = Object.entries(FITS).filter(([k]) => k !== 'actual' || a.phys).map(([k, n]) => `<option value="${k}" ${k === c.fit ? 'selected' : ''}>${n}</option>`).join('');
    ctl.append(s);
  }
  if (ctl.children.length) box.append(ctl);
  return box;
}

function renderUploads() {
  renderWhite(); // 白墨的上傳欄位與提醒依版面與圖稿而定
  const box = $('#uploads');
  box.innerHTML = '';
  const names = sideNames();
  const groups = artGroups();
  const slots = [];
  for (const g of groups) {
    if (g.outOnly) { slots.push([artKey('out', g.id), `${g.name}圖稿`, g, 'out']); continue; }
    slots.push([artKey('out', g.id), `${g.name}${names[0]}圖稿`, g, 'out']);
    slots.push([artKey('in', g.id), `${g.name}${names[1]}圖稿`, g, 'in']);
  }
  if (product().discLabel) slots.push(['disc', product().discLabel, null, 'disc']);
  for (const [slot, title, g, side] of slots) {
    const a = state.art[slot];
    const row = el('div', { class: 'up' });
    const thumb = el('div', { class: 'thumb' });
    if (a) thumb.style.backgroundImage = `url(${a.img.src})`;
    const info = el('div', { class: 't' }, `<b>${title}</b><small${a ? ` title="${esc(a.name)}"` : ''}>${a ? esc(a.name) : '使用範例圖稿'}</small>`);
    const input = el('input', { type: 'file', accept: ART_ACCEPT, 'aria-label': `上傳${title}` });
    input.addEventListener('change', () => input.files[0] && setArt(slot, input.files[0]));
    const btns = el('div', { class: 'b' });
    const up = el('span', { class: 'btn ghost sm filebtn' }, a ? '更換' : '上傳');
    up.append(input);
    btns.append(up);
    if (a) btns.append(el('button', { class: 'btn ghost sm', onclick: () => { state.art[slot] = null; afterArt(slot); } }, '清除'));
    row.append(thumb, info, btns);
    if (a) row.append(artDetail(a, g, (b) => { state.art[slot] = b; afterArt(slot); }));
    row.append(el('div', { class: 'spec' }, uploadSpec(g, side)));
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag'); });
    row.addEventListener('dragleave', () => row.classList.remove('drag'));
    row.addEventListener('drop', (e) => {
      e.preventDefault(); row.classList.remove('drag');
      const f = e.dataTransfer.files[0];
      if (f) setArt(slot, f);
    });
    box.append(row);
  }
  if (bookletOpens(dims())) box.insertBefore(spreadUploads(), product().discLabel ? box.lastElementChild : null);
  // CD 印刷底：白底滿版或直接印在銀色片基上
  if (product().discLabel && !state.product.startsWith('lp')) {
    const sel = el('select', { id: 'disc-base', onchange: (e) => { state.discBase = e.target.value; composeDisc(); renderUploads(); } });
    sel.innerHTML = [['silver', '銀底（透明處露出金屬銀）'], ['white', '白底滿版']].map(([v, n]) => `<option value="${v}" ${v === state.discBase ? 'selected' : ''}>${n}</option>`).join('');
    const r = el('div', { class: 'row' });
    r.append(el('label', { for: 'disc-base' }, '光碟印刷底'), sel);
    box.append(r);
    if (state.discBase === 'silver') box.append(el('p', { class: 'hint' }, '銀底時請上傳去背的 PNG，透明（未印刷）的地方會呈現光碟的金屬銀。'));
  }
}

// 可翻頁歌本的內頁：每個跨頁一張圖（第 2i 與 2i+1 頁），可一次選多張依檔名排序
function spreadUploads() {
  const d = dims(), L = bookletLeaves(d.pages), n = L - 1;
  const wrap = el('div', { class: 'spreads' });
  const head = el('div', { class: 'spreads-head' }, `<b>歌本內頁（${n} 個跨頁）</b>`);
  const multi = el('input', { type: 'file', accept: ART_ACCEPT, multiple: true, 'aria-label': '一次上傳多個跨頁' });
  multi.addEventListener('change', async () => { // 依檔名順序放進第 1、2、3… 個跨頁
    const files = [...multi.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    let k = 1;
    try {
      for (const f of files) {
        const first = await loadArt(f); // 多頁 PDF：一頁一個跨頁
        state.art.spreads[k++] = first;
        for (let q = 2; q <= (first.pdf?.pages || 1) && k <= n; q++) state.art.spreads[k++] = await loadPdfPage(f, q);
        if (k > n) break;
      }
    } catch (e) { alertInline(e.message); }
    touch();
    renderUploads(); rebuildGeometry(false);
  });
  const mb = el('span', { class: 'btn ghost sm filebtn' }, '一次上傳多張');
  mb.append(multi);
  head.append(mb);
  const b = state.bleed ? BLEED : 0;
  wrap.append(head, el('div', { class: 'spec' }, `每張 ${fmt(2 * d.bw + 2 * b)} × ${fmt(d.bh + 2 * b)} mm${b ? '（含出血）' : ''} · ${px300(2 * d.bw + 2 * b)} × ${px300(d.bh + 2 * b)} px<br>多張時依檔名順序對應第 1、2、3… 個跨頁；第 1 個的${d.bkBind === 'right' ? '右' : '左'}頁是封面內頁`));
  const setSpread = async (i, file) => {
    try { state.art.spreads[i] = await loadArt(file); touch(); } catch (e) { alertInline(e.message); return; }
    dims().bkAt = i; renderOptions(); // 攤開時改為顯示剛上傳的那一頁
    renderUploads(); rebuildGeometry(false);
  };
  for (let i = 1; i <= n; i++) {
    const a = state.art.spreads[i];
    const row = el('div', { class: 'up mini' });
    const thumb = el('div', { class: 'thumb' });
    if (a) thumb.style.backgroundImage = `url(${a.img.src})`;
    const tag = i === 1 ? '・含封面內頁' : i === n ? '・含封底內頁' : '';
    row.append(thumb, el('div', { class: 't' }, `<b>跨頁 ${i}</b><small>第 ${2 * i}–${2 * i + 1} 頁${tag}・${a ? esc(a.name) : '範例'}</small>`));
    const input = el('input', { type: 'file', accept: ART_ACCEPT, 'aria-label': `上傳跨頁 ${i}` });
    input.addEventListener('change', () => input.files[0] && setSpread(i, input.files[0]));
    const btns = el('div', { class: 'b' });
    const up = el('span', { class: 'btn ghost sm filebtn' }, '上傳');
    up.append(input);
    btns.append(up);
    if (a) btns.append(el('button', { class: 'btn ghost sm', onclick: () => { state.art.spreads[i] = null; renderUploads(); rebuildGeometry(false); } }, '清除'));
    row.append(btns);
    row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag'); });
    row.addEventListener('dragleave', () => row.classList.remove('drag'));
    row.addEventListener('drop', (e) => { e.preventDefault(); row.classList.remove('drag'); if (e.dataTransfer.files[0]) setSpread(i, e.dataTransfer.files[0]); });
    wrap.append(row);
  }
  return wrap;
}

// 上傳欄位下的建議規格（兩行）：尺寸與 300 dpi 像素；各片由左至右的排列與方向
const px300 = (mm) => Math.round((mm / 25.4) * 300);
function uploadSpec(g, side) {
  if (side === 'disc') {
    const cd = !product().discMM;
    const D = product().discMM || 120;
    const sz = `${D} × ${D} mm 正方形 · ${px300(D)} × ${px300(D)} px`;
    return cd
      ? `${sz}<br>印刷範圍 Ø23–116 mm 環形，Ø23 以內透明不印刷`
      : `${sz}<br>圓標 Ø${D} mm 置中，中心孔不印；A、B 面同一張圖`;
  }
  const b = state.bleed ? BLEED : 0;
  const { w, h } = g.rect;
  const size = `${fmt(w + 2 * b)} × ${fmt(h + 2 * b)} mm${b ? '（含出血）' : '（不含出血）'} · ${px300(w + 2 * b)} × ${px300(h + 2 * b)} px`;
  // 依列（y）分組，每列由左至右；內側看的時候左右翻轉
  const pcs = g.pieces.map((p) => ({ ...p, sx: side === 'out' ? p.x : layout.W - p.x - p.w }));
  const rows = [];
  for (const p of [...pcs].sort((a, c) => a.y - c.y || a.sx - c.sx)) {
    const r = rows.find((q) => Math.abs(q.y - p.y) < 2);
    if (r) r.items.push(p); else rows.push({ y: p.y, items: [p] });
  }
  const label = (p) => (side === 'out' ? p.name : p.inName || p.name);
  const order = rows.map((r) => r.items.sort((a, c) => a.sx - c.sx).map(label).join('｜')).join('；下排 ');
  // 內側（背面）是從內側看的方向，等於展開圖左右翻轉
  const flip = side === 'out' ? '' : product().sides ? ' · 翻到背面看（左右翻轉）' : ' · 從內側看（左右翻轉）';
  return `${size}<br>${pcs.length > 1 ? '左→右：' : ''}${order}${flip}`;
}

async function setArt(slot, file) {
  busy('讀取圖稿中');
  try {
    const a = await loadArt(file), first = !state.art[slot];
    state.art[slot] = a;
    // 兩頁以上的 PDF 放在正面（外側）時，第 2 頁順便放到還沒有圖稿的背面
    const back = slot.replace(/^out/, 'in');
    if (a.pdf?.pages > 1 && back !== slot && !state.art[back] && !artGroups().find((g) => artKey('out', g.id) === slot)?.outOnly) {
      state.art[back] = await loadPdfPage(file, 2);
      toast(`這份 PDF 有 ${a.pdf.pages} 頁：第 1 頁放${sideNames()[0]}、第 2 頁放${sideNames()[1]}`);
    }
    busy();
    if (first) hideDemo(slot);
    afterArt(slot);
    touch();
  } catch (e) {
    busy();
    alertInline(e.message);
  }
}
// 第一次放自己的圖稿：範例的燙金、壓凸位置是配合範例圖稿的，先隱藏才不會疊在上面
function hideDemo(slot) {
  const demo = slot !== 'disc' ? state.layers.filter((L) => L.visible && L.src === 'sample' && !TRIMS.includes(L.type) && (L.side === slot.split(':')[0])) : [];
  if (demo.length) {
    for (const L of demo) L.visible = false;
    renderLayers();
    toast(`範例的${demo.map(finishShort).join('、')}已先隱藏，到「後加工」可以換成自己的遮罩檔`, ['顯示範例加工', () => { for (const L of demo) L.visible = true; renderLayers(); scheduleTextures(); touch(); }]);
  }
}
let noteTimer = 0; // 正在顯示錯誤訊息：材質算完時不要一起關掉
const busy = (text) => { clearTimeout(noteTimer); noteTimer = 0; const b = $('#busy'); b.firstChild.style.display = ''; b.hidden = !text; b.lastChild.textContent = text || '產生材質中'; };

function afterArt(slot) {
  renderUploads();
  if (slot === 'disc') {
    const a = state.art.disc;
    if (a) {
      const c = mkCanvas(LABEL_PX), ctx = c.getContext('2d');
      drawArt(ctx, a, product().discMM || 100, product().discMM || 100, 0, 0, 0, LABEL_PX, LABEL_PX);
      setLabelImage(c);
    } else setLabelImage(discCanvas('vinyl'));
    composeDisc();
    return;
  }
  scheduleTextures();
}

function alertInline(msg) {
  clearTimeout(noteTimer);
  const b = $('#busy');
  b.hidden = false;
  b.lastChild.textContent = msg;
  b.firstChild.style.display = 'none';
  noteTimer = setTimeout(() => { noteTimer = 0; b.hidden = true; b.lastChild.textContent = '產生材質中'; b.firstChild.style.display = ''; }, 3200);
}

/* ---------- 4 後加工 ---------- */

// 摘要用的短名稱
function finishShort(L) {
  if (L.type === 'foil3d') return /silver/.test(L.params.foil) ? '立體燙銀' : '立體燙金';
  if (L.type === 'raisefoil') return L.params.foil === 'silver' ? '立體浮銀' : '立體浮金';
  if (L.type === 'punch') return `打洞 ⌀${L.params.dia}`;
  if (L.type === 'round') return `圓角 ${L.params.r}R`;
  return (FINISHES[L.type]?.name || L.type).split(/[ （/]/)[0];
}
function layerTitle(L) {
  const f = FINISHES[L.type].name;
  if (L.type === 'raisefoil' || TRIMS.includes(L.type)) return finishShort(L);
  if (L.type === 'foil3d') return `${finishShort(L)}・${FOILS[L.params.foil].name}`;
  if (L.type === 'coldfoil') return `${f}・${FOILS[L.params.foil].name}${{ art: '疊彩', grad: '疊漸層', solid: '疊單色', none: '' }[L.params.over]}`;
  return L.type === 'foil' ? `${f}・${FOILS[L.params.foil].name}` : f;
}
function layerSub(L) {
  if (TRIMS.includes(L.type)) return trimOff(L) || (L.type === 'punch' ? PUNCH_POS[L.params.pos] : product().id === 'fold' ? '折線以外的四個角' : '四個角');
  const side = sideNames()[L.side === 'out' ? 0 : 1];
  const src = L.src === 'upload' ? (esc(L.imgName) || '尚未選擇檔案') : SRC_LABEL[L.src];
  return `${side}・${src}${L.invert ? '・反轉' : ''}`;
}

function renderLayers() {
  const box = $('#layers');
  box.innerHTML = '';
  if (!state.layers.length) box.append(el('p', { class: 'hint' }, '尚未加入後加工。從下方選擇種類後按「新增後加工」。'));
  state.layers.forEach((L) => box.append(layerCard(L)));
  for (const k of TRIMS) { const o = $(`#add-type option[value="${k}"]`); if (o) o.disabled = !product().trim; }
}

// 這個品項不能做的裁切加工：回傳原因
function trimOff(L) {
  if (!product().trim) return '這個品項不適用';
  return L.type === 'round' && layout?.pieces[0].oval ? '圓形、橢圓形沒有角，不需要' : '';
}
// 圓角、打洞的設定
function trimBody(L) {
  const body = el('div', { class: 'lb' }), p = L.params, off = trimOff(L), hint = el('p', { class: 'hint' });
  if (!product().trim) { body.append(el('p', { class: 'hint' }, '打洞與圓角目前可用在「平面印刷品」與「對折卡」。這一層會保留，換回這些品項時自動套用。')); return body; }
  if (off) { body.append(el('p', { class: 'hint' }, `${off}。這一層會保留，換回方形時自動套用。`)); return body; }
  const base = () => layout.pieces.find((q) => q.id === product().trim[0].id);
  let timer = 0;
  const sub = () => body.parentNode?.querySelector('.ttl')?.replaceChildren(el('b', {}, layerTitle(L)), el('small', {}, layerSub(L)));
  const note = () => {
    const { w, h, oval } = base(), side = Math.min(w, h);
    if (L.type === 'round') {
      const r = fitRadius(w, h, p.r);
      hint.innerHTML = `四個角同一個尺寸；圖稿照原本的直角做，不用自己畫圓角。${r < p.r ? `<br><span class="warn">短邊只有 ${fmt(side)} mm，圓角最大到 ${fmt(Math.floor(r * 2) / 2)}R</span>` : ''}${side < ROUND_MIN ? `<br><span class="warn">短邊小於 ${ROUND_MIN} mm，多數印刷廠要另外開刀模</span>` : ''}`;
      return;
    }
    const spots = holeSpots(w, h, { oval, r: base().corners ? Math.max(...base().corners) : 0 }, p);
    hint.innerHTML = `會穿過整張紙${product().id === 'fold' ? '（對折的兩片一起打）' : ''}。完稿時在洞的圓心標十字，刀模 SVG 已經幫你標好。${p.pos !== 'c' && p.edge < p.dia ? `<br><span class="warn">洞離紙邊太近：⌀${p.dia} mm 的洞，離邊至少 ${p.dia} mm 才不容易破</span>` : ''}${spots.some((q) => q.moved) ? `<br><span class="warn">位置會碰到${oval ? '圓形的邊' : '紙邊或圓角'}，已自動往內移</span>` : ''}`;
  };
  const live = () => { note(); sub(); clearTimeout(timer); timer = setTimeout(() => { retrim(); note(); }, 60); };
  const redo = () => { retrim(); renderLayers(); };
  const pick = (label, opts, val, set) => {
    const s = el('select', { 'aria-label': label, onchange: (e) => { set(e.target.value); redo(); } });
    s.innerHTML = opts.map(([k, n]) => `<option value="${k}" ${String(k) === String(val) ? 'selected' : ''}>${n}</option>`).join('');
    body.append(row(label, s));
  };
  const mm = (v) => `${fmt(v)} mm`, { w, h, oval } = base();
  if (L.type === 'round') {
    const custom = p.custom || !ROUND_R.some(([r]) => r === p.r);
    pick('半徑', [...ROUND_R, ['custom', '自訂']], custom ? 'custom' : p.r, (v) => { p.custom = v === 'custom'; if (!p.custom) p.r = +v; });
    if (custom) body.append(row('自訂半徑', rangeCtl(1, Math.max(20, Math.floor(Math.min(w, h) / 2)), 0.5, p.r, mm, (v) => { p.r = v; live(); })));
  } else {
    if (oval && !OVAL_POS.includes(p.pos)) p.pos = 'tc';
    pick('洞徑', PUNCH_DIAS.map((v) => [v, `${v} mm`]), p.dia, (v) => { const follow = p.edge === p.dia; p.dia = +v; if (follow) p.edge = p.dia; });
    pick('位置', Object.entries(PUNCH_POS).filter(([k]) => !oval || OVAL_POS.includes(k)), p.pos, (v) => { p.pos = v; p.gap = null; });
    if (p.pos !== 'c') body.append(row('離紙邊', rangeCtl(2, 30, 0.5, p.edge, mm, (v) => { p.edge = v; live(); })));
    if (p.pos === 'two' || p.pos === 'side') { const g = gapRange(w, h, p); body.append(row('兩孔間距', rangeCtl(g.lo, g.hi, 1, clamp(p.gap ?? g.def, g.lo, g.hi), mm, (v) => { p.gap = v; live(); }))); }
  }
  note();
  body.append(hint);
  return body;
}

function layerCard(L) {
  const apply = TRIMS.includes(L.type) ? retrim : scheduleTextures;
  const card = el('div', { class: 'layer' + (L.visible ? '' : ' off') });
  const head = el('div', { class: 'lh' });
  head.style.setProperty('--c', FINISHES[L.type].tint);
  const ttl = el('button', { class: 'ttl', style: 'border:0;background:none;text-align:left;padding:0', 'aria-expanded': String(L.open), onclick: () => { L.open = !L.open; renderLayers(); } },
    `<b>${layerTitle(L)}</b><small>${layerSub(L)}</small>`);
  const ops = el('div', { class: 'ops' });
  ops.append(
    el('button', { class: 'icon', 'aria-pressed': String(!L.visible), onclick: () => { L.visible = !L.visible; apply(); renderLayers(); } }, L.visible ? '隱藏' : '顯示'),
    el('button', { class: 'icon', onclick: () => { L.open = !L.open; renderLayers(); } }, L.open ? '收合' : '設定'),
    el('button', { class: 'icon', onclick: () => { state.layers = state.layers.filter((x) => x !== L); apply(); renderLayers(); } }, '移除'),
  );
  head.append(el('span', { class: 'bar' }), ttl, ops);
  card.append(head);
  if (!L.open) return card;
  if (TRIMS.includes(L.type)) { card.append(trimBody(L)); return card; }

  const body = el('div', { class: 'lb' });
  const names = sideNames();
  const refresh = () => { renderLayers(); scheduleTextures(); };

  // 加工面
  const seg = el('div', { class: 'seg' });
  for (const [v, n] of [['out', names[0]], ['in', names[1]]]) {
    seg.append(el('button', { 'aria-pressed': String(L.side === v), onclick: () => { L.side = v; refresh(); } }, n));
  }
  body.append(row('加工面', seg));

  // 範圍來源
  const src = el('select', { 'aria-label': '範圍來源', onchange: (e) => { L.src = e.target.value; refresh(); } });
  src.innerHTML = Object.entries(SRC_LABEL).map(([k, v]) => `<option value="${k}" ${k === L.src ? 'selected' : ''}>${v}</option>`).join('');
  body.append(row('範圍', src));

  if (L.src === 'upload') {
    // 有多個部件時，遮罩檔要指定套用在哪個部件（尺寸與該部件的圖稿相同）
    const groups = artGroups();
    if (groups.length > 1) {
      const gs = el('select', { 'aria-label': '套用部件', onchange: (e) => { L.group = e.target.value; refresh(); } });
      gs.innerHTML = groups.map((g) => `<option value="${g.id}" ${g.id === (L.group || groups[0].id) ? 'selected' : ''}>${g.name}</option>`).join('');
      body.append(row('部件', gs));
    }
    const wrap = el('div', { class: 'inline' });
    const th = el('span', { class: 'mask-thumb' });
    if (L.img) th.style.backgroundImage = `url(${L.img.img.src})`;
    const fb = el('span', { class: 'btn ghost sm filebtn' }, L.img ? '更換檔案' : '選擇檔案');
    const input = el('input', { type: 'file', accept: ART_ACCEPT, 'aria-label': '上傳遮罩' });
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      try { L.img = await loadArt(f); L.imgName = f.name; refresh(); touch(); } catch (e) { alertInline(e.message); }
    });
    fb.append(input);
    wrap.append(th, fb);
    body.append(row('遮罩檔', wrap));
    // 解析度、比例和圖稿用同一套檢查；多頁 PDF 可以選遮罩在第幾頁
    if (L.img) { const gg = artGroups(); body.append(artDetail(L.img, gg.find((g) => g.id === L.group) || gg[0], (b) => { L.img = b; L.imgName = b.name; refresh(); touch(); })); }
  }
  if (L.src === 'dark' || L.src === 'light') {
    body.append(row('門檻', rangeCtl(0.05, 0.95, 0.01, L.thr, (v) => `${Math.round(v * 100)}%`, (v) => { L.thr = v; scheduleTextures(); })));
  }
  const inv = el('label', { class: 'check' });
  const invBox = el('input', { type: 'checkbox', onchange: (e) => { L.invert = e.target.checked; refresh(); } });
  invBox.checked = L.invert;
  inv.append(invBox, document.createTextNode(' 黑白反轉'));
  body.append(row('', inv));

  // 各加工的參數
  const p = L.params;
  const pick = (label, key, opts, after) => {
    const s = el('select', { 'aria-label': label, onchange: (e) => { p[key] = e.target.value; after?.(); refresh(); } });
    s.innerHTML = opts.map(([k, n]) => `<option value="${k}" ${k === p[key] ? 'selected' : ''}>${n}</option>`).join('');
    body.append(row(label, s));
  };
  if (FOIL_TYPES.includes(L.type)) {
    // 同一塊範圍可以直接換工法比較
    const t = el('select', { 'aria-label': '工法', onchange: (e) => {
      L.sample ||= FINISHES[L.type].sample;
      const keep = p.foil;
      const { depth, ...rest } = p; // 高度各工法不同，換工法時用該工法的預設值
      L.type = e.target.value; L.params = { ...defaultsFor(L.type), ...rest };
      L.params.foil = L.type === 'coldfoil' && !COLD_FOILS.includes(keep) ? 'silver' : L.type === 'raisefoil' ? (/silver/.test(keep) ? 'silver' : 'gold') : keep;
      refresh();
    } });
    t.innerHTML = [['foil', '平面燙（熱燙）'], ['raisefoil', '立體浮金 / 浮銀'], ['foil3d', '立體燙金 / 燙銀'], ['coldfoil', '冷燙']].map(([k, n]) => `<option value="${k}" ${k === L.type ? 'selected' : ''}>${n}</option>`).join('');
    body.append(row('工法', t));
  }
  // 箔色用色票選：一眼看得到顏色，名稱寫在上面
  const foilGrid = () => {
    const box = el('div', { class: 'foils', role: 'group', 'aria-label': '箔色' });
    for (const [g, name] of Object.entries(FOIL_GROUPS)) {
      const r = el('div', { class: 'foil-row' }, `<small>${name}</small>`);
      for (const [k, f] of Object.entries(FOILS).filter(([, q]) => q.g === g)) r.append(el('button', { type: 'button', class: 'foil', style: `background:${foilSwatch(k)}`, title: f.name, 'aria-label': f.name, 'aria-pressed': String(k === p.foil), onclick: () => { p.foil = k; refresh(); } }));
      box.append(r);
    }
    body.append(el('div', { class: 'row' }, `<label>箔色</label><b class="foil-name">${FOILS[p.foil].name}</b>`), box);
  };
  const height = (label, lo, hi) => body.append(row(label, rangeCtl(lo, hi, 0.01, p.depth, (v) => `${v.toFixed(2)} mm`, (v) => { p.depth = v; scheduleTextures(); })));
  if (L.type === 'raisefoil') {
    pick('顏色', 'foil', RAISE_FOILS.map((k) => [k, { gold: '浮金', silver: '浮銀' }[k]]));
    height('厚度', 0.04, 0.2);
    body.append(el('p', { class: 'hint' }, '金箔或銀箔鋪在一層厚膜上，圖案整片浮起、表面圓潤。不會壓到紙，背面平整。'));
  } else if (L.type === 'foil3d') {
    pick('作法', 'way', Object.entries(FOIL3D_WAYS).map(([k, v]) => [k, v.name]), () => { p.depth = FOIL3D_WAYS[p.way].depth; });
    foilGrid();
    pick('造型', 'shape', [['flat', p.way === 'down' ? '平底（邊緣陡）' : '平台（邊緣立起）'], ['round', p.way === 'down' ? '圓弧（中間最深）' : '圓弧（中間隆起）']]);
    height(p.way === 'down' ? '深度' : '高度', 0.1, 0.8);
    body.append(el('p', { class: 'hint' }, `用公母模壓出來，背面同一個位置會${p.way === 'up' ? '凹下去' : '凸起來'}，避免放小字。建議 300 g 以上的紙，太細的線條浮凸不明顯。`));
  } else if (L.type === 'coldfoil') {
    pick('底箔', 'foil', COLD_FOILS.map((k) => [k, FOILS[k].name]));
    pick('疊印', 'over', Object.entries(COLD_OVER));
    if (p.over === 'grad' || p.over === 'solid') {
      const w = el('div', { class: 'inline' });
      for (const k of p.over === 'grad' ? ['c1', 'c2'] : ['c1']) {
        const c = el('input', { type: 'color', value: p[k], 'aria-label': k === 'c1' ? '疊印顏色' : '漸層另一端的顏色' });
        c.addEventListener('change', () => { p[k] = c.value; scheduleTextures(); });
        w.append(c);
      }
      body.append(row('顏色', w));
    }
    if (p.over === 'grad') pick('方向', 'dir', [['d', '斜向'], ['h', '左到右'], ['v', '上到下']]);
    body.append(el('p', { class: 'hint' }, '先貼箔再印彩色，沒有壓痕，可以做彩色金屬和漸層；圖稿白色的地方會露出箔的原色。適合銅版紙、雪銅紙等表面平滑的紙，吸墨或紋路深的紙不容易附著。'));
  } else if (L.type === 'foil') {
    foilGrid();
  } else if (L.type === 'spotuv') {
    body.append(row('厚度', rangeCtl(0, 1, 0.05, p.raised, (v) => (v < 0.05 ? '一般' : v < 0.6 ? '中' : '厚版立體'), (v) => { p.raised = v; scheduleTextures(); })));
  } else if (L.type === 'glitter') {
    body.append(row('亮粉密度', rangeCtl(0.1, 1, 0.05, p.density, (v) => `${Math.round(v * 100)}%`, (v) => { p.density = v; scheduleTextures(); })));
  } else if (L.type === 'emboss' || L.type === 'deboss') {
    body.append(row('深度', rangeCtl(0.1, 0.8, 0.05, p.depth, (v) => `${v.toFixed(2)} mm`, (v) => { p.depth = v; scheduleTextures(); })));
    body.append(row('邊緣', rangeCtl(0.2, 1.6, 0.1, p.soft, (v) => `${v.toFixed(1)} mm`, (v) => { p.soft = v; scheduleTextures(); })));
  } else if (L.type === 'diecut') {
    body.append(el('p', { class: 'hint' }, '鏤空會切穿紙張，內外兩面同時生效。'));
  }
  card.append(body);
  return card;
}

function row(label, ctl) {
  const r = el('div', { class: 'row' });
  r.append(el('label', {}, label), ctl);
  return r;
}

function rangeCtl(min, max, step, value, fmtV, onChange) {
  const w = el('div', { class: 'rng' });
  const out = el('output', { class: 'valout' }, fmtV(value));
  const r = el('input', { type: 'range', min, max, step });
  r.value = value;
  r.style.setProperty('--v', `${((r.value - min) / (max - min || 1)) * 100}%`);
  r.addEventListener('input', () => { out.textContent = fmtV(+r.value); });
  r.addEventListener('change', () => onChange(+r.value));
  w.append(r, out);
  return w;
}

function bindLayers() {
  const cuts = ['punch', 'round', 'diecut'], opt = (k) => `<option value="${k}">${FINISHES[k].name}</option>`;
  $('#add-type').innerHTML = `<optgroup label="表面加工">${Object.keys(FINISHES).filter((k) => !cuts.includes(k)).map(opt).join('')}</optgroup><optgroup label="裁切加工">${cuts.map(opt).join('')}</optgroup>`;
  $('#add-layer').addEventListener('click', () => {
    const type = $('#add-type').value;
    for (const L of state.layers) L.open = false;
    const had = type === 'round' && state.layers.find((x) => x.type === type); // 圓角只會有一組
    if (had) { had.open = had.visible = true; retrim(); renderLayers(); return; }
    const L = newLayer(type, { open: true, src: state.art.out ? 'upload' : 'sample' });
    if (type === 'coldfoil' && L.src === 'sample') L.params.over = 'grad'; // 範例圖稿看不出疊彩，先用漸層示範
    state.layers.push(L);
    if (TRIMS.includes(type)) retrim();
    else scheduleTextures();
    renderLayers();
  });
}

/* ---------- 5 場景 ---------- */

// 場景偏好（光線、桌面顏色與材質、陰影柔和度）存在瀏覽器，下次打開沿用
const SCENE_KEYS = ['light', 'az', 'bg', 'soft', 'fill', 'rim', 'tint', 'tableTex', 'quality', 'focal', 'ao', 'env', 'gobo', 'goboSize', 'goboSoft', 'goboStrength', 'goboRot', 'wall', 'backWall', 'wallGap', 'wallColor', 'mount', 'hangGap', 'frameTone'];
// 預設值更新時換一個鍵，讓舊的瀏覽器紀錄不會蓋掉新預設
const PREFS_KEY = 'proofroom-scene-v3';
function loadScenePrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    for (const k of SCENE_KEYS) if (saved[k] !== undefined) state[k] = saved[k];
    if (!LIGHTS[state.light]) state.light = 'natural';
    if (!TABLES[state.tableTex]) state.tableTex = 'paper';
    if (!TINTS[state.tint]) state.tint = 'neutral';
    if (!GOBOS[state.gobo]) state.gobo = 'none';
    if (!MOUNTS[state.mount]) state.mount = 'clips'; // 舊版的膠帶、掛軸已移除
    if (!FRAME_TONES[state.frameTone]) state.frameTone = 'black';
  } catch { /* 無法讀取時使用內建預設 */ }
}
function saveScenePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(Object.fromEntries(SCENE_KEYS.map((k) => [k, state[k]]))));
  } catch { /* 無法儲存時忽略 */ }
}

// 一鍵場景：光線、桌面與投影配好的組合，選了之後每一項都還能再調
const SCENE_DEF = { light: 'natural', az: -137, soft: 0.3, fill: 0.2, rim: 0.2, tint: 'neutral', gobo: 'none', goboSize: 1, goboSoft: 0.35, goboStrength: 0.7, goboRot: 20, tableTex: 'paper', bg: '#333333', wallColor: null };
const SCENES = {
  studio: { name: '深灰棚拍', sw: 'linear-gradient(135deg, #4a4a4a, #2a2a2a)' },
  white: { name: '淺色棚拍', sw: 'linear-gradient(135deg, #f4f3ef, #cfcdc7)', set: { bg: '#dedcd6', tableTex: 'artpaper', soft: 0.6, fill: 0.35 } },
  sun: { name: '午後窗影', sw: 'linear-gradient(115deg, #ecdcc2 0 30%, #b9a487 30% 38%, #ecdcc2 38% 62%, #b9a487 62% 70%, #ecdcc2 70%)', set: { bg: '#d8c8ae', tableTex: 'artpaper', light: 'daylight', gobo: 'window', tint: 'warm', soft: 0.2 } },
  leaf: { name: '樹影', sw: 'radial-gradient(circle at 30% 30%, #8d9683 0 22%, transparent 23%), radial-gradient(circle at 70% 62%, #8d9683 0 26%, transparent 27%), #c9cdc0', set: { bg: '#c2c7b8', tableTex: 'artpaper', light: 'daylight', gobo: 'leaves', soft: 0.25 } },
  slate: { name: '板岩', sw: 'linear-gradient(160deg, #6b7075, #34383c 55%, #4d5257)', set: { bg: '#4d5358', tableTex: 'slate', light: 'natural', tint: 'cool', soft: 0.25 } },
  dark: { name: '暗調燙金', sw: 'linear-gradient(120deg, #17171a 45%, #c9a45a 50%, #17171a 55%)', set: { bg: '#17171a', tableTex: 'artpaper', light: 'dramatic', rim: 0.4 } },
};
function sceneNow() {
  return Object.entries(SCENES).find(([, s]) => Object.entries({ ...SCENE_DEF, ...s.set }).every(([k, v]) => state[k] === v))?.[0];
}
function renderScenes() {
  const now = sceneNow();
  $('#scenes').replaceChildren(...Object.entries(SCENES).map(([id, s]) => el('button', { class: 'scene', type: 'button', 'aria-pressed': String(id === now), onclick: () => {
    Object.assign(state, SCENE_DEF, s.set);
    syncControls(); applyScene(); saveScenePrefs(); renderScenes(); invalidate(800);
    $('#scenes [aria-pressed="true"]')?.focus();
  } }, `<i style="background:${s.sw}"></i><span>${s.name}</span>`)));
}
function bindScene() {
  renderScenes();
  $('#sec-scene').addEventListener('change', () => { const now = sceneNow(); [...$('#scenes').children].forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(SCENES)[i] === now))); });
  $('#side').addEventListener('change', (e) => { if (e.target.closest('#sec-comp, #sec-scene')) saveScenePrefs(); });
  const ls = $('#light');
  ls.innerHTML = Object.entries(LIGHTS).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('');
  ls.value = state.light;
  ls.addEventListener('change', () => {
    state.light = ls.value; // 只換光線，桌面（牆面）顏色維持使用者選的
    updateLight();
    invalidate();
  });
  $('#az').value = state.az;
  $('#az').addEventListener('input', (e) => { state.az = +e.target.value; state.azSet = true; updateLight(); });
  // 場景：桌面／牆面。切換後重新組裝（掛法道具）並回到正面（俯視）取景
  $('#wall').value = onWall() ? 'wall' : 'table';
  $('#wall').addEventListener('change', (e) => { state.wall = e.target.value === 'wall'; applyWallMode(); setRoll(0); syncCompList(); rebuildGeometry('top', true); });
  const mt = $('#mount');
  mt.innerHTML = Object.entries(MOUNTS).map(([k, m]) => `<option value="${k}">${m.name}</option>`).join('');
  mt.value = state.mount;
  mt.addEventListener('change', () => { state.mount = mt.value; applyWallMode(); syncCompList(); rebuildGeometry(false, true); fitKeep(); });
  const ft = $('#frame-tone');
  ft.innerHTML = Object.entries(FRAME_TONES).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
  ft.value = state.frameTone;
  ft.addEventListener('change', () => { state.frameTone = ft.value; rebuildGeometry(false); });
  // 盒子背後的牆面
  $('#backwall').value = state.backWall ? 'on' : 'off';
  $('#backwall').addEventListener('change', (e) => { state.backWall = e.target.value === 'on'; applyWallMode(); updateBackWall(); updateLight(); invalidate(); });
  $('#wall-gap').value = state.wallGap;
  $('#wall-gap').addEventListener('input', (e) => { state.wallGap = +e.target.value; updateBackWall(); invalidate(); });
  $('#wall-color').value = state.wallColor || state.bg;
  $('#wall-color').addEventListener('input', (e) => { state.wallColor = e.target.value; updateBackWall(); invalidate(); });
  $('#wall-color-reset').addEventListener('click', () => { state.wallColor = null; updateBackWall(); saveScenePrefs(); invalidate(); });
  $('#hang-gap').value = state.hangGap;
  $('#hang-gap').addEventListener('input', (e) => { state.hangGap = +e.target.value; rebuildGeometry(false, true); });
  applyWallMode();
  // 光影投影：選了圖案才顯示調整滑桿；調整時重畫圖案貼圖
  const gb = $('#gobo');
  gb.innerHTML = Object.entries(GOBOS).map(([k, g]) => `<option value="${k}">${g.name}</option>`).join('');
  gb.value = state.gobo;
  $('#gobo-opts').hidden = state.gobo === 'none';
  gb.addEventListener('change', () => { state.gobo = gb.value; $('#gobo-opts').hidden = state.gobo === 'none'; updateLight(); invalidate(); });
  for (const [id, k] of [['#gobo-size', 'goboSize'], ['#gobo-soft', 'goboSoft'], ['#gobo-strength', 'goboStrength'], ['#gobo-rot', 'goboRot']]) {
    $(id).value = state[k];
    $(id).addEventListener('input', (e) => { state[k] = +e.target.value; updateLight(); invalidate(); });
  }
  $('#bg').value = state.bg;
  $('#bg').addEventListener('input', (e) => {
    state.bg = e.target.value; setBackground();
    // 台座顏色跟著桌面時一起更新
    if (activeComp() === 'podium' && compParams('podium').tone === 'table') queueCompRebuild();
  });
  const tt = $('#table-tex');
  tt.innerHTML = Object.entries(TABLES).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
  tt.value = state.tableTex;
  tt.addEventListener('change', () => {
    state.tableTex = tt.value;
    setTableTexture();
  });
  setTableTexture();
  const fs = $('#focal');
  fs.value = String(state.focal);
  camera.fov = fovFor(state.focal); camera.updateProjectionMatrix();
  fs.addEventListener('change', () => {
    state.focal = +fs.value;
    // 角度不變，前後移動鏡頭讓商品在畫面裡維持一樣大
    endTween();
    const was = Math.tan((camera.fov * DEG) / 2);
    camera.fov = fovFor(state.focal);
    const v = camera.position.clone().sub(controls.target).multiplyScalar(was / Math.tan((camera.fov * DEG) / 2));
    camera.position.copy(controls.target).add(v);
    setRange(v.length(), bounds.getSize(new THREE.Vector3()).length() / 2);
    controls.update();
    saveScenePrefs();
  });
  const ev = $('#env');
  ev.value = state.env;
  ev.addEventListener('change', () => { state.env = ev.value; applyEnv(); });
  $('#ao').value = state.ao;
  $('#ao').addEventListener('input', (e) => { state.ao = +e.target.value; });
  $('#soft').value = state.soft;
  $('#soft').addEventListener('input', (e) => { state.soft = +e.target.value; updateLight(); });
  $('#soft').addEventListener('change', () => updateContactShadow());
  for (const k of ['fill', 'rim']) {
    $('#' + k).value = state[k];
    $('#' + k).addEventListener('input', (e) => { state[k] = +e.target.value; invalidate(); });
  }
  const tn = $('#tint');
  tn.innerHTML = Object.entries(TINTS).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
  tn.value = state.tint;
  tn.addEventListener('change', () => { state.tint = tn.value; applyTint(); });
  applyTint();
  $('#flip').addEventListener('click', () => {
    state.flip = !state.flip;
    $('#flip').setAttribute('aria-pressed', String(state.flip));
    rebuildGeometry(false, true);
  });
  $('#quality').value = String(state.quality);
  $('#quality').addEventListener('change', (e) => { state.quality = +e.target.value; scheduleTextures(); });
  $('#bleed').addEventListener('change', (e) => { state.bleed = e.target.checked; renderUploads(); scheduleTextures(); });

  $('#open').addEventListener('input', (e) => { folding = 0; state.open = +e.target.value; rebuildGeometry(false); if (product().own) { fitFold(); ownFold.sync(); } });
  $('#open').addEventListener('change', () => { if (product().own) fitFold(true); });
  $('#disc').addEventListener('input', (e) => { state.disc = +e.target.value; rebuildGeometry(false); });
  $('#bkopen').value = state.bkOpen;
  $('#bkopen').addEventListener('input', (e) => { state.bkOpen = +e.target.value; rebuildGeometry(false); });
  $('#bkfan').value = state.bkFan;
  $('#bkfan').addEventListener('input', (e) => { state.bkFan = +e.target.value; rebuildGeometry(false); });
  $('#sweep').addEventListener('change', (e) => { state.sweep = e.target.checked; sweepT0 = performance.now(); if (!state.sweep) updateLight(); });
  $('#level').addEventListener('click', () => setRoll(0));
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => {
    setRoll(0); // 視角按鈕同時把畫面轉正
    // 動畫進行中：換視角後以新的角度重新取景
    if (anim.active && !anim.exporting) { const playing = anim.playing; stopAnim(); setView(b.dataset.view, true); startAnim(); if (playing) playAnim(0); return; }
    setView(b.dataset.view);
  });
}

/* ---------- 頂列 ---------- */

function setTab(v) {
  if (v !== 'photo' && anim.active && !anim.exporting) stopAnim(); // 離開輸出畫面時結束動畫、還原開合
  const wasPhoto = state.view === 'photo';
  state.view = v;
  for (const [id, t] of [['#tab-3d', '3d'], ['#tab-die', 'die']]) $(id).setAttribute('aria-selected', String(v === t));
  $('#viewdie').hidden = v !== 'die';
  $('#hud').hidden = v === 'die';
  $('#stage').classList.toggle('photo', v === 'photo');
  $('#frame-tag').hidden = $('#photo-frame').hidden = v !== 'photo';
  if (v === 'die') drawDie();
  if (wasPhoto !== (v === 'photo')) {
    // 進出輸出畫面：沿用前面步驟擺好的視角，直接成為取景
    applyBackdrop();
    resize();
    if (v !== 'photo' && stillPulled()) fitKeep(); // 輸出時退後的鏡頭回到原本的遠近
  }
  // 從上方切回 3D 預覽或展開圖時，側欄回到離開商品照前的步驟
  if (v !== 'photo' && curStep === 'photo-sec') showStep(lastStep);
}

/* ---------- 商品照 ---------- */

// 「構圖」「光線與場景」「輸出」三步都顯示選好的構圖；前面編輯品項、紙材、圖稿、加工時只看單品
const COMP_STEPS = ['sec-comp', 'sec-scene', 'photo-sec'];
const activeComp = () => (COMP_STEPS.includes(curStep) ? state.photo.comp : 'single');
// 換步驟後，畫面上的擺法和這一步該顯示的不同時才重新擺放與取景（同樣的構圖之間切換時視角不動）
function syncStepComp() {
  if (activeComp() !== builtComp) {
    rebuildGeometry(false, true);
    fitKeep();
  } else if (state.view === 'photo' && productObj) {
    // 擺好的東西比輸出框寬或高時，沿著目前的視線退到剛好放得下
    const pts = [];
    collectCorners(productObj, pts);
    // 單品在前一步就已經拉近到明顯超出畫面：是刻意取的特寫，視角不動（唱片滑出時本來就會略超出，不算）
    if (builtComp === 'single' && !tween && frameOverflow(pts, 1, true) > 1.5) return;
    endTween();
    const from = stillPulled() ? autoPull : { pos: camera.position.clone(), target: controls.target.clone() };
    if (!pullBackToFit(pts, 0.92)) fitCamera(bounds, 0.9);
    autoPull = { pos: from.pos, target: from.target, at: camera.position.clone(), atT: controls.target.clone() }; // 離開輸出時回到原本的遠近
  }
}

const backdrop = () => (state.view === 'photo' ? state.photo.bg : 'table');
function photoSize() {
  const P = PHOTO_SIZES[state.photo.size];
  return P.w ? { w: P.w, h: P.h } : { w: state.photo.w, h: state.photo.h };
}

// 純白：背景為清除色 #ffffff；透明：清除為透明，畫面用棋盤格表示
function applyBackdrop() {
  const b = backdrop();
  table.visible = b === 'table';
  updateBackWall();
  catcher.visible = b !== 'table';
  $('#stage').classList.toggle('checker', b === 'transparent');
  // 純白背景直接當清除色（不經過色調映射）才會是 #ffffff；陰影疊在上面才看得出來（見 renderFrame）
  if (b === 'white') { scene.background = new THREE.Color(1, 1, 1); scene.fog = null; renderer.setClearAlpha(1); }
  else if (b === 'transparent') { scene.background = null; scene.fog = null; renderer.setClearAlpha(0); }
  else { renderer.setClearAlpha(1); scene.fog = tableFog; setBackground(); }
}

// 換場景或掛法後，目前的構圖不適用時先改成單品，並記住它；換回來時自動恢復
let changeComp = null, droppedComp = null;
function syncCompList() {
  const list = compositionsFor(product(), dims()), has = (k) => list.some(([q]) => q === k);
  if (!has(state.photo.comp)) { droppedComp = state.photo.comp; changeComp('single'); }
  else if (droppedComp && state.photo.comp === 'single' && has(droppedComp)) { const c = droppedComp; droppedComp = null; changeComp(c); }
  else renderPhotoComps();
}
function renderPhotoComps() {
  const sel = $('#ph-comp');
  const list = compositionsFor(product(), dims());
  if (!list.some(([k]) => k === state.photo.comp)) state.photo.comp = 'single';
  sel.innerHTML = list.map(([k, n]) => `<option value="${k}" ${k === state.photo.comp ? 'selected' : ''}>${n}</option>`).join('');
  const up = onFeet();
  // 看得到樣子的選擇（下拉選單留給螢幕報讀與程式用）
  $('#comp-tiles').replaceChildren(...list.map(([k, n]) => el('button', { class: 'comp-tile', type: 'button', 'aria-pressed': String(k === state.photo.comp), title: n, onclick: () => { if (k !== state.photo.comp) { sel.value = k; sel.dispatchEvent(new Event('change', { bubbles: true })); $(`#comp-tiles [aria-pressed="true"]`)?.focus(); } } },
    `${compIcon(k, up)}<span>${n.split('（')[0]}</span>`)));
  const notes = {
    spread: '已自動切換為「不附托盤、歌本可翻開、靠近書背」，外盒與歌本攤平。要展示的跨頁在「品項與尺寸」的「攤開頁面」選，各跨頁圖稿在「圖稿」上傳。',
    openClosed: product().book?.(dims()) ? '左邊翻開封面、右邊闔上；翻開的角度照「刀模與尺寸」的「封面打開」。' : product().own ? `${up ? '左邊' : '左上'}折起、${up ? '右邊' : '右下'}攤平。` : up ? `左邊闔上、右邊打開${product().group === 'print' ? '；打開多少用畫面下方的「開合」調整' : ''}。` : '左上為闔上、右下為完全打開。',
    fan: up ? '多件圍成弧形、朝向中央；太近時會自動往外移，不會重疊。' : '多件相同的品項，適合展示整套或限定版。',
    stagger: up ? '多件一前一後斜向排開；太近時會自動往外移，不會重疊。' : '多件斜向錯開排成一列，預設正反交錯，一次看到兩面。',
    stack: '一疊卡片加一張展示卡，常用於名片。疊在下面的都是正面朝上、闔上的狀態。',
    tile: '同一件斜排成滿版，四周延伸到畫面外；滾輪拉近拉遠可以改變畫面中的件數。桌面換成品牌色，效果最明顯。',
    float: '各件懸浮在桌面上方；離桌高度從每件最低點算起，影子落在桌面上。',
    podium: '台座的顏色預設跟著「光線與場景」的桌面顏色，稍微亮一點。',
  };
  $('#ph-note').textContent = [notes[state.photo.comp], onWall() && '牆面只列出適合掛著的構圖，其他擺法請切回「桌面」。'].filter(Boolean).join('');
  renderCompOpts();
  renderVideoAnims();
}

// 構圖的小圖示：示意擺法，不是實際算圖。每一件是 [x, y, 寬, 高, 角度, 深淺]
const COMP_ICONS = {
  single: [[24, 16, 22, 15, 0, 1]],
  pair: [[14, 16, 17, 12, 0, 1], [34, 16, 17, 12, 0, 0]],
  diag: [[17, 10, 17, 12, 0, 0], [31, 22, 17, 12, 0, 1]],
  openClosed: [[13, 16, 12, 15, 0, 1], [32, 16, 11, 15, 0, 0], [40, 16, 5, 15, 0, 1]],
  reveal: [[31, 16, 15, 15, 0, 'o'], [20, 16, 17, 17, 0, 1]],
  revealPair: [[11, 16, 13, 13, 0, 1], [38, 16, 12, 12, 0, 'o'], [30, 16, 13, 13, 0, 1]],
  spread: [[14, 16, 13, 15, 0, 1], [27, 16, 13, 15, 0, 0], [39, 16, 9, 12, 0, 1]],
  fan: [[17, 16, 19, 13, -22, 0], [24, 16, 19, 13, -4, 0], [30, 17, 19, 13, 14, 1]],
  stagger: [[14, 9, 17, 11, -14, 1], [21, 14, 17, 11, -14, 0], [28, 19, 17, 11, -14, 1], [35, 24, 17, 11, -14, 0]],
  tile: [[4, 6, 14, 9, -30, 0], [18, -1, 14, 9, -30, 1], [10, 18, 14, 9, -30, 1], [24, 11, 14, 9, -30, 0], [38, 4, 14, 9, -30, 1], [16, 30, 14, 9, -30, 0], [30, 23, 14, 9, -30, 1], [44, 16, 14, 9, -30, 0], [38, 34, 14, 9, -30, 1]],
  stack: [[22, 21, 21, 12, 3, 0], [22, 19, 21, 12, -2, 0], [22, 17, 21, 12, 1, 0], [28, 12, 21, 12, -10, 1]],
  float: [[18, 13, 17, 12, -12, 1], [32, 17, 17, 12, 8, 0], [25, 28, 24, 2, 0, 's']],
  podium: [[24, 25, 28, 8, 0, 's'], [24, 13, 17, 12, -6, 1]],
};
const COMP_ICONS_UP = {
  fan: [[11, 16, 9, 16, -8, 0], [24, 13, 9, 16, 0, 1], [37, 16, 9, 16, 8, 0]],
  stagger: [[14, 12, 9, 14, 0, 0], [23, 16, 10, 16, 0, 0], [33, 20, 11, 18, 0, 1]],
  podium: [[24, 27, 28, 7, 0, 's'], [24, 14, 11, 18, 0, 1]],
};
function compIcon(k, up) {
  const items = (up && COMP_ICONS_UP[k]) || COMP_ICONS[k] || COMP_ICONS.single;
  return `<svg viewBox="0 0 48 32" aria-hidden="true">${items.map(([x, y, w, h, r, c]) => (c === 'o' ? `<circle class="c0" cx="${x}" cy="${y}" r="${w / 2}"/>` : `<rect class="c${c}" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="1" transform="rotate(${r} ${x} ${y})"/>`)).join('')}</svg>`;
}

// 構圖的調整滑桿：拖動時即時重排（合併到下一個畫格），鏡頭不動
let compQueued = false;
function queueCompRebuild() {
  if (compQueued) return;
  compQueued = true;
  requestAnimationFrame(() => { compQueued = false; rebuildGeometry(false, false); renderVideoAnims(); }); // 正反面、展示卡的擺法會影響哪些動畫適合
}
function compValueText(q, v) {
  if (q.unit === 'deg') return `${Math.round(v)}°`;
  if (q.unit === 'n') return `${Math.round(v)} ${q.label || '件'}`;
  if (q.unit === 'pct') return `${Math.round(v * 100)}%`;
  const u = q.unit === 'M' ? Math.max(compUnit.W, compUnit.H) : compUnit[q.unit];
  return `${Math.round(v * u)} mm`;
}
function renderCompOpts() {
  const box = $('#ph-comp-opts');
  const comp = state.photo.comp, defs = COMP_PARAMS[compKey(comp)];
  box.innerHTML = '';
  box.hidden = !defs;
  if (!defs) return;
  const cp = compParams(comp);
  const readouts = [];
  for (const q of defs) {
    if (q.when && !q.when(cp)) continue;
    const id = `cp-${q.k}`, row = el('div', { class: 'row' });
    const label = el('label', { for: id }, onWall() ? q.name.replace('前後', '上下') : q.name);
    let ctl;
    if (q.choices) {
      // 選項可能決定其他欄位是否顯示（when），改了就重畫面板
      ctl = el('select', { id, onchange: () => { cp[q.k] = ctl.value; if (defs.some((x) => x.when)) renderCompOpts(); queueCompRebuild(); } });
      ctl.innerHTML = q.choices.map(([v, n]) => `<option value="${v}" ${v === cp[q.k] ? 'selected' : ''}>${n}</option>`).join('');
    } else {
      const out = el('small');
      label.append(out);
      ctl = el('input', { id, type: 'range', min: q.min, max: q.max, step: q.step });
      ctl.value = cp[q.k];
      const show = () => { out.textContent = compValueText(q, cp[q.k]); };
      readouts.push(show);
      ctl.addEventListener('input', () => { cp[q.k] = +ctl.value; show(); syncRanges(); queueCompRebuild(); });
      show();
    }
    row.append(label, ctl);
    box.append(row);
  }
  const reset = el('button', { class: 'linkbtn', type: 'button', onclick: () => { state.photo.cp[compKey(comp)] = {}; renderCompOpts(); queueCompRebuild(); } }, '恢復預設擺法');
  box.append(reset);
  // 排好之後單件的寬高才確定，距離的 mm 數重新顯示一次
  requestAnimationFrame(() => readouts.forEach((f) => f()));
  syncRanges();
}

// 側欄分步驟：左側步驟列一次顯示一個區塊，最後停留的步驟記在瀏覽器（讀寫失敗時從第一步開始）
const UI_KEY = 'proofroom-ui-v2';
// 最後一步「輸出圖片」就是商品照模式：進入時切到取景畫面，離開時回到 3D 預覽
function showStep(id) {
  curStep = id;
  if (id !== 'photo-sec') lastStep = id;
  if (id === 'photo-sec' && state.view !== 'photo') setTab('photo');
  else if (id !== 'photo-sec' && state.view === 'photo') setTab('3d');
  syncStepComp();
  for (const sec of document.querySelectorAll('.side .sec')) sec.classList.toggle('active', sec.id === id);
  for (const b of document.querySelectorAll('.rail [data-step]')) b.setAttribute('aria-current', String(b.dataset.step === id));
  $('#side').scrollTop = 0;
  if (id !== 'photo-sec') try { localStorage.setItem(UI_KEY, id); } catch { /* 不保存也沒關係 */ }
}
function bindSteps() {
  // 窄螢幕時側欄接在畫面下方：切換步驟後捲回步驟列，並讓目前的步驟出現在步驟列可見範圍
  const go = (id) => {
    showStep(id);
    if (matchMedia('(max-width: 900px)').matches) {
      // 畫面與步驟列固定在上方：新的一步從它們下面開始
      const fixed = getComputedStyle($('#stage')).position === 'sticky' ? $('#view3d').offsetHeight + 6 : 0;
      scrollTo({ top: Math.max(0, $('#side').getBoundingClientRect().top + scrollY - $('#rail').offsetHeight - fixed - 12), behavior: 'smooth' });
      document.querySelector(`.rail [data-step="${id}"]`).scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  };
  for (const b of document.querySelectorAll('.rail [data-step]')) b.addEventListener('click', () => go(b.dataset.step));
  // 手機往下捲時，視角按鈕那一段收到步驟列後面，不會蓋住下方的設定
  const stage = $('#stage'), rail = $('#rail');
  const tuck = () => {
    if (getComputedStyle(stage).position !== 'sticky') { stage.style.clipPath = ''; return; }
    const r = rail.getBoundingClientRect(), over = stage.getBoundingClientRect().bottom - (r.top + r.height / 2);
    stage.style.clipPath = over > 0 ? `inset(0 0 ${Math.round(over)}px 0)` : '';
  };
  addEventListener('scroll', tuck, { passive: true });
  addEventListener('resize', tuck);
  let saved = null;
  try { saved = localStorage.getItem(UI_KEY); } catch { /* 無法讀取 */ }
  showStep(saved && document.getElementById(saved) ? saved : 'sec-product');
  // 步驟列上顯示目前的設定摘要；任何設定變動後更新（合併到下一個畫格）
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; updateRail(); }); } };
  for (const ev of ['change', 'input', 'click', 'drop']) document.addEventListener(ev, later, true);
  updateRail();
}
// 滑桿的白色填滿長度（CSS 變數 --v），值由程式設定時也要跟著更新
function syncRanges() {
  for (const r of document.querySelectorAll('input[type="range"]')) r.style.setProperty('--v', `${((r.value - r.min) / (r.max - r.min || 1)) * 100}%`);
}
function updateRail() {
  syncRanges();
  const d = dims(), P = product();
  $('#sum-product').textContent = noDie() ? '尚未上傳' : P.name + (d.shape === 'circle' ? `・圓形 ⌀${fmt(d.w)}` : d.w && d.h ? `・${d.shape === 'ellipse' ? '橢圓 ' : ''}${fmt(d.w)}×${d.d ? fmt(d.d) + '×' : ''}${fmt(d.h)}` : '');
  $('#sum-paper').textContent = `${paper().name}・${P.thick?.(d) ? `${d.flute} 楞浪板` : `${state.gsm} g`}`;
  const ups = ['out', 'in', 'disc'].filter((k) => state.art[k]).length + Object.keys(state.art).filter((k) => k.includes(':') && state.art[k]).length + state.art.spreads.filter(Boolean).length;
  $('#sum-art').textContent = ups ? `已上傳 ${ups} 個檔案` : '使用範例圖稿';
  const on = state.layers.filter((L) => L.visible);
  $('#sum-finish').textContent = on.length ? on.map(finishShort).join('・') : '無';
  const comp = $('#ph-comp').selectedOptions[0];
  $('#sum-photo').textContent = `${PHOTO_SIZES[state.photo.size].name.split('（')[0]}・${state.photo.format.toUpperCase()}`;
  $('#sum-comp').textContent = `${onWall() ? `牆面・${MOUNTS[state.mount].name.split('＋')[0]}` : hasBackWall() ? '桌面＋背牆' : '桌面'}${comp ? `・${comp.textContent.split('（')[0]}` : ''}`;
  $('#sum-scene').textContent = `${LIGHTS[state.light].name.split('：')[0].split('（')[0]}・${TABLES[state.tableTex].name}${state.gobo !== 'none' ? `・${GOBOS[state.gobo].name}` : ''}`;
}

function bindPhoto() {
  const size = $('#ph-size');
  size.innerHTML = Object.entries(PHOTO_SIZES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  size.value = state.photo.size;
  $('#ph-w').value = state.photo.w; $('#ph-h').value = state.photo.h;
  // 換輸出尺寸只改變取景框，視角不動
  const reframe = () => resize();
  size.addEventListener('change', () => {
    state.photo.size = size.value;
    $('#ph-custom').hidden = size.value !== 'custom';
    if (size.value === 'shop' && state.photo.bg === 'table') { state.photo.bg = 'white'; $('#ph-bg').value = 'white'; applyBackdrop(); }
    reframe();
  });
  for (const id of ['#ph-w', '#ph-h']) $(id).addEventListener('change', () => {
    state.photo.w = clamp(Math.round(+$('#ph-w').value || 1080), 200, 8000);
    state.photo.h = clamp(Math.round(+$('#ph-h').value || 1080), 200, 8000);
    reframe();
  });
  // 「歌本攤開」構圖會暫時改掉托盤、歌本與開合設定；換回其他構圖時還原，不影響使用者原本的設定
  changeComp = (comp) => {
    stopAnim(); // 動畫的擺放是依構圖固定的，換構圖時先結束
    state.photo.comp = comp;
    if (state.photo.comp === 'spread') {
      // 參考圖的擺法：不附托盤的書型 Digipak，歌本黏在右側內頁、隨外盒攤平
      const d = dims();
      state.spreadSaved ||= { product: state.product, d: { tray: d.tray, booklet: d.booklet, bkView: d.bkView, bkAlign: d.bkAlign }, open: state.open, bkOpen: state.bkOpen };
      Object.assign(d, { tray: 'none', booklet: 'glued', bkView: 'open', bkAlign: 'spine' });
      state.open = state.bkOpen = 1; $('#open').value = $('#bkopen').value = 1;
      renderOptions();
      rebuildLayout(false);
    } else if (state.spreadSaved) {
      const spreadSaved = state.spreadSaved;
      if (spreadSaved.product === state.product) {
        Object.assign(dims(), spreadSaved.d);
        state.open = spreadSaved.open; state.bkOpen = spreadSaved.bkOpen;
        $('#open').value = state.open; $('#bkopen').value = state.bkOpen;
      }
      state.spreadSaved = null;
      renderOptions();
      rebuildLayout(false);
    } else rebuildGeometry(false, true);
    renderPhotoComps();
    fitKeep(); // 視角不重設
  };
  $('#ph-comp').addEventListener('change', (e) => { droppedComp = null; changeComp(e.target.value); });
  $('#ph-bg').value = state.photo.bg;
  $('#ph-bg').addEventListener('change', (e) => {
    state.photo.bg = e.target.value;
    if (state.photo.bg === 'transparent') { state.photo.format = 'png'; $('#ph-format').value = 'png'; }
    applyBackdrop();
  });
  $('#ph-format').value = state.photo.format;
  $('#ph-format').addEventListener('change', (e) => {
    state.photo.format = e.target.value;
    if (state.photo.format === 'jpg' && state.photo.bg === 'transparent') { state.photo.bg = 'white'; $('#ph-bg').value = 'white'; applyBackdrop(); }
  });
  $('#ph-batch').addEventListener('change', (e) => { state.photo.batch = e.target.checked; });
  $('#ph-dl').addEventListener('click', () => exportPhoto());
  $('#ph-copy').addEventListener('click', copyPhoto);
}

// 下載圖片：單張為取景框內的畫面；批次時每個比例重新取景，結束後回到原本的視角
async function exportPhoto(copy = false) {
  if (anim.exporting) return null;
  stopAnim();
  let out = null;
  const btn = $(copy ? '#ph-copy' : '#ph-dl');
  btn.disabled = true;
  const label = btn.textContent;
  const keep = { size: state.photo.size, pos: camera.position.clone(), target: controls.target.clone() };
  const fmt = state.photo.format, transparent = state.photo.bg === 'transparent';
  try {
    const list = state.photo.batch && !copy ? PHOTO_BATCH : [null];
    // 先把材質解析度提高到輸出需要的密度（批次時取各尺寸中最高的），算好後再輸出，結束後還原
    let q = state.quality;
    for (const key of list) {
      if (key) { state.photo.size = key; resize(); }
      q = Math.max(q, exportTextureQuality(photoSize().h));
    }
    if (state.photo.batch) { state.photo.size = keep.size; resize(); camera.position.copy(keep.pos); controls.target.copy(keep.target); controls.update(); }
    if (q > state.quality) {
      btn.textContent = '提高材質解析度中…';
      $('#busy').hidden = false;
      exportQuality = q;
      await regenTextures();
      $('#busy').hidden = true;
    }
    btn.textContent = '輸出中…';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const key of list) {
      if (key) { state.photo.size = key; resize(); setView(state.lastView || 'top', true); controls.update(); }
      const { w, h } = photoSize();
      out = await exportImage({ copy, width: w, height: h, format: copy ? 'png' : fmt, transparent, name: `proofroom-${state.product}-${key || state.photo.size}-${w}x${h}` });
      if (!copy) await new Promise((r) => setTimeout(r, 450)); // 連續下載之間稍微間隔，瀏覽器才不會擋掉
    }
  } finally {
    // 批次時每個比例會自動重新取景，結束後回到原本的視角
    if (state.photo.batch) { state.photo.size = keep.size; resize(); camera.position.copy(keep.pos); controls.target.copy(keep.target); controls.update(); }
    btn.textContent = label;
    btn.disabled = false;
    // 還原平常的材質解析度（高解析度貼圖很佔記憶體，預覽時用不到）
    if (exportQuality) { exportQuality = 0; texturesUI(); }
  }
  return out;
}
// 複製圖片：直接貼到 LINE、Slack、簡報。先把「等算好的圖」交給剪貼簿，瀏覽器才認得這是按下按鈕的動作
async function copyPhoto() {
  const make = exportPhoto(true);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': make.then((b) => b || Promise.reject(new Error('empty'))) })]);
    toast('圖片已複製，可以直接貼上');
  } catch { await make.catch(() => {}); toast('這個瀏覽器不能複製圖片，請改用「下載圖片」'); }
}

function download(name, url) {
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

function bindTop() {
  $('#tab-3d').addEventListener('click', () => setTab('3d'));
  $('#tab-die').addEventListener('click', () => setTab('die'));
  // 刀模 SVG：有多個部件時可以分開下載（每個部件一張，與上傳圖稿的尺寸相同）
  const saveSVG = (lay, title, file) => {
    const url = URL.createObjectURL(new Blob([dielineSVG(lay, title, state.dieSide)], { type: 'image/svg+xml' }));
    download(file, url);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const svgPop = $('#svg-pop');
  $('#btn-svg').addEventListener('click', () => {
    const groups = artGroups();
    if (groups.length === 1) { saveSVG(layout, product().name, `dieline-${state.product}-${state.dieSide}.svg`); return; }
    svgPop.innerHTML = '';
    for (const g of groups) {
      svgPop.append(el('button', { class: 'btn ghost', onclick: () => { saveSVG(groupLayout(g), `${product().name} ${g.name}`, `dieline-${state.product}-${g.id}-${state.dieSide}.svg`); svgPop.hidden = true; } }, `${g.name}刀模`));
    }
    svgPop.append(el('button', { class: 'btn ghost', onclick: () => { saveSVG(layout, product().name, `dieline-${state.product}-all-${state.dieSide}.svg`); svgPop.hidden = true; } }, '全部（同一張）'));
    svgPop.hidden = !svgPop.hidden;
  });
  document.addEventListener('click', (e) => { if (!svgPop.hidden && !e.target.closest('#svg-pop, #btn-svg')) svgPop.hidden = true; });
  const ds = $('#die-side');
  for (const b of ds.children) b.addEventListener('click', () => {
    state.dieSide = b.dataset.v;
    for (const x of ds.children) x.setAttribute('aria-pressed', String(x === b));
    drawDie();
  });
  $('#die-art').addEventListener('change', (e) => { state.dieArt = e.target.checked; drawDie(); });
  $('#die-safe').addEventListener('change', (e) => { state.dieSafe = e.target.checked; drawDie(); });
  $('#die-finish').addEventListener('change', (e) => { state.dieFinish = e.target.checked; drawDie(); });
}

/* ---------- 專案：自動保存、復原／重做、專案檔 ---------- */

// 短訊息；action 為 [按鈕文字, 動作]
let toastTimer = 0;
function toast(msg, action, ms = action ? 8000 : 3600) {
  const t = $('#toast');
  t.replaceChildren(el('span', {}, esc(msg)));
  if (action) t.append(el('button', { class: 'link', type: 'button', onclick: () => { t.hidden = true; action[1](); } }, action[0]));
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// 會記錄的設定。場景偏好（SCENE_KEYS）各類別共用、另外保存在 localStorage，自動保存時不重複還原
const DOC_KEYS = ['product', 'dimsBy', 'gsm', 'open', 'lid', 'disc', 'paper', 'paperColor', 'lam', 'lamSet', 'white', 'whiteK', 'foilSide', 'edgeOn', 'edgeColor', 'discBase', 'bleed', 'flip', 'bkOpen', 'bkFan', 'photo', 'video', 'spreadSaved', 'sweep', 'die'];
const assets = new Map(); // 圖稿代號 → 圖稿；復原時不必重新讀檔
const assetId = (a) => {
  a._id ||= `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  assets.set(a._id, a);
  return a._id;
};
function snapshot() {
  const ref = (a) => (a ? { id: assetId(a), ...(a.fit ? { fit: a.fit } : {}) } : null);
  const refs = (o) => Object.fromEntries(Object.entries(o).filter(([k, a]) => a && k !== 'spreads').map(([k, a]) => [k, ref(a)]));
  const doc = { ...Object.fromEntries([...DOC_KEYS, ...SCENE_KEYS].map((k) => [k, state[k] ?? null])), memo: paperMemo };
  // 構圖參數只記和預設不同的，換構圖時自動補上的預設值不算一次修改
  doc.photo = { ...state.photo, cp: Object.fromEntries(Object.entries(state.photo.cp).map(([k, c]) => [k, Object.fromEntries(Object.entries(c).filter(([q, v]) => COMP_PARAMS[k]?.find((x) => x.k === q)?.def !== v))]).filter(([, c]) => Object.keys(c).length)) };
  doc.art = refs(state.art);
  doc.spreads = state.art.spreads.length ? Array.from(state.art.spreads, (a) => ref(a)) : [];
  doc.whiteArt = refs(state.whiteArt);
  doc.layers = state.layers.map(({ open: _o, imgName: _n, ...L }) => ({ ...L, img: ref(L.img) }));
  return JSON.stringify(doc);
}
const docAssets = (doc) => [...Object.values(doc.art), ...doc.spreads, ...Object.values(doc.whiteArt), ...doc.layers.map((L) => L.img)].filter(Boolean);

// 把記錄放回 state（不更新畫面）。資料可能來自舊版或別人的專案檔，不認得的值一律用預設
function adopt(doc, { scene = true } = {}) {
  const P = PRODUCTS.find((p) => p.id === doc.product);
  if (!P || (PAGE_CAT && P.group !== PAGE_CAT.id) || (P.own && !validDie(doc.dimsBy?.custom))) return false;
  const get = (r) => {
    const a = r && assets.get(r.id);
    if (!a) return null;
    return (r.fit || '') === (a.fit || '') ? a : { ...a, fit: r.fit, _id: undefined };
  };
  const same = (a, b) => typeof a === typeof b && Array.isArray(a) === Array.isArray(b);
  const merge = (def, v) => (v && typeof v === 'object' ? { ...def, ...Object.fromEntries(Object.entries(v).filter(([k, x]) => !(k in def) || def[k] === null || x === null || same(def[k], x))) } : def);
  for (const k of [...DOC_KEYS, ...(scene ? SCENE_KEYS : [])]) {
    const v = doc[k];
    if (v === undefined || ['product', 'dimsBy', 'photo', 'video'].includes(k)) continue;
    if (state[k] == null || v === null || same(state[k], v)) state[k] = v;
  }
  state.product = P.id;
  state.dimsBy = {};
  for (const [id, d] of Object.entries(doc.dimsBy || {})) { const q = PRODUCTS.find((x) => x.id === id); if (q && (!q.own || validDie(d))) state.dimsBy[id] = q.own ? d : merge(q.dims, d); }
  state.photo = merge(state.photo, doc.photo);
  state.photo.cp = merge({}, doc.photo?.cp);
  state.video = merge(state.video, doc.video);
  if (!PHOTO_SIZES[state.photo.size]) state.photo.size = 'ig45';
  state.paper = PAPER_ALIAS[state.paper] || state.paper;
  if (!papersFor(P).some((p) => p.id === state.paper)) { state.paper = papersFor(P)[0].id; state.paperColor = null; }
  if (!LAMINATIONS.some((l) => l.id === state.lam)) state.lam = 'none';
  for (const k of Object.keys(paperMemo)) delete paperMemo[k];
  Object.assign(paperMemo, merge({}, doc.memo));
  for (const m of Object.values(paperMemo)) if (m?.paper) m.paper = PAPER_ALIAS[m.paper] || m.paper;
  const refs = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, r]) => [k, get(r)]).filter(([, a]) => a));
  state.art = { out: null, in: null, disc: null, ...refs(doc.art), spreads: (doc.spreads || []).map(get) };
  state.whiteArt = refs(doc.whiteArt);
  const opened = new Set(state.layers.filter((L) => L.open).map((L) => L.id));
  state.layers = (doc.layers || []).filter((L) => FINISHES[L?.type]).map((L) => {
    const base = newLayer(L.type), img = get(L.img);
    const params = merge(base.params, L.params);
    if ('foil' in params && !FOILS[params.foil]) params.foil = base.params.foil;
    return { ...base, ...L, params, src: SRC_LABEL[L.src] ? L.src : 'sample', side: L.side === 'in' ? 'in' : 'out', img, imgName: img?.name || '', open: opened.has(L.id) };
  });
  uid = Math.max(uid, ...state.layers.map((L) => +L.id || 0)) + 1;
  return true;
}

// 所有控制項的值跟著 state 更新
function syncControls() {
  const v = state.video, f = state.photo;
  const val = { light: state.light, az: state.az, soft: state.soft, fill: state.fill, rim: state.rim, gobo: state.gobo, 'gobo-size': state.goboSize, 'gobo-soft': state.goboSoft, 'gobo-strength': state.goboStrength, 'gobo-rot': state.goboRot, tint: state.tint, bg: state.bg, 'table-tex': state.tableTex, env: state.env, focal: state.focal, ao: state.ao, quality: state.quality,
    wall: onWall() ? 'wall' : 'table', backwall: state.backWall ? 'on' : 'off', 'wall-gap': state.wallGap, 'wall-color': state.wallColor || state.bg, mount: state.mount, 'frame-tone': state.frameTone, 'hang-gap': state.hangGap,
    'paper-color': state.paperColor || paper().color, lam: state.lam, 'edge-color': state.edgeColor, open: state.open, disc: state.disc, bkopen: state.bkOpen, bkfan: state.bkFan,
    'ph-size': f.size, 'ph-w': f.w, 'ph-h': f.h, 'ph-bg': f.bg, 'ph-format': f.format, 'vd-cam': v.cam, 'vd-speed': v.speed, 'vd-fps': v.fps };
  for (const [id, x] of Object.entries(val)) $(`#${id}`).value = String(x);
  const on = { 'edge-on': state.edgeOn, bleed: state.bleed, sweep: state.sweep, 'ph-batch': f.batch, 'vd-loop': v.loop, 'vd-fit': v.fit };
  for (const [id, x] of Object.entries(on)) $(`#${id}`).checked = !!x;
  $('#gobo-opts').hidden = state.gobo === 'none';
  $('#ph-custom').hidden = f.size !== 'custom';
  $('#flip').setAttribute('aria-pressed', String(state.flip));
}
// 場景（光線、桌面、反射環境、焦距）依 state 重新套用
function applyScene() {
  renderScenes();
  setTableTexture(); setBackground(); applyTint(); applyEnv();
  if (camera.fov !== fovFor(state.focal)) { camera.fov = fovFor(state.focal); camera.updateProjectionMatrix(); fitKeep(); }
  updateBackWall(); updateLight(); updateContactShadow();
  if (state.view === 'photo') applyBackdrop();
}

// 換成另一份記錄並更新畫面；只重算有變的部分
const STEP_OF = { product: '品項與尺寸', dimsBy: '品項與尺寸', gsm: '紙材', paper: '紙材', paperColor: '紙材', lam: '紙材', white: '紙材', whiteK: '紙材', whiteArt: '紙材', foilSide: '紙材', edgeOn: '紙材', edgeColor: '紙材', art: '圖稿', spreads: '圖稿', bleed: '圖稿', discBase: '圖稿', layers: '後加工', photo: '構圖與輸出', video: '影片設定', open: '開合', disc: '取出光碟', flip: '翻面' };
function applySnap(next, prev) {
  if (anim.active) stopAnim();
  const a = JSON.parse(prev), b = JSON.parse(next);
  const diff = Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  const has = (...ks) => ks.some((k) => diff.includes(k));
  const wasWall = camera.up.z !== 0, oldProduct = state.product;
  if (!adopt(b)) return diff;
  if (PAGE_CAT === null) productCat = product().group;
  applyWallMode();
  if (wasWall !== onWall()) setRoll(0);
  syncControls();
  if (has(...SCENE_KEYS)) { applyScene(); saveScenePrefs(); }
  if (has('photo')) { resize(); applyBackdrop(); }
  mats.edge.color.set(state.edgeOn ? state.edgeColor : coreColor()); syncCore();
  if (has('product', 'paper', 'paperColor', 'white', 'whiteK', 'whiteArt', 'foilSide')) renderPapers();
  if (has('product', 'dimsBy')) renderProducts();
  if (has('art', 'discBase', 'product')) refreshDisc();
  if (has('product', 'dimsBy', 'gsm', 'spreadSaved')) { syncProductUI(); rebuildLayout(oldProduct !== state.product ? true : 'keep'); }
  else if (has('paper', 'paperColor', 'lam', 'white', 'whiteK', 'whiteArt', 'foilSide', 'art', 'bleed', 'layers', 'quality')) {
    layout = makeLayout();
    renderUploads(); renderLayers(); renderPhotoComps();
    scheduleTextures();
    rebuildGeometry(false, true);
    if (state.view === 'die') drawDie();
  } else {
    renderPhotoComps();
    rebuildGeometry(wasWall !== onWall() ? 'top' : false, true);
    if (has('photo', 'mount')) fitKeep();
  }
  if (has('spreads')) renderUploads();
  updateRail();
  invalidate(800);
  return diff;
}
function refreshDisc() {
  if (state.art.disc) afterArt('disc'); else { setLabelImage(discCanvas('vinyl')); composeDisc(); }
}

const history = { cur: null, undo: [], redo: [], base: null };
let touchTimer = 0, savedDoc = null, saveTimer = 0;
const LOCAL_KEY = PAGE_CAT?.id || 'all';
// 任何操作停下來後檢查設定有沒有變，有變就記一步並自動保存
function touch() { clearTimeout(touchTimer); touchTimer = setTimeout(commit, 420); }
function commit() {
  clearTimeout(touchTimer);
  if (!history.cur) return;
  if (anim.active || anim.exporting || tween || folding) { touch(); return; } // 動畫中會暫時改開合，等結束再記
  const now = snapshot();
  if (now === history.cur) return;
  history.undo.push(history.cur);
  if (history.undo.length > 60) history.undo.shift();
  history.redo = [];
  history.cur = now;
  pruneAssets(); syncHistory(); autosave(); updateRail();
}
function step(from, to, word) {
  commit();
  const next = from.pop();
  if (!next) return;
  const prev = history.cur;
  to.push(prev);
  const diff = applySnap(next, prev);
  history.cur = snapshot();
  syncHistory(); autosave();
  toast(`${word}：${STEP_OF[diff.find((k) => STEP_OF[k])] || '光線與場景'}`, null, 1600);
}
const undo = () => step(history.undo, history.redo, '已復原');
const redo = () => step(history.redo, history.undo, '已重做');
function syncHistory() {
  $('#btn-undo').disabled = !history.undo.length;
  $('#btn-redo').disabled = !history.redo.length;
}
// 復原記錄裡已經用不到的圖稿釋放掉
function pruneAssets() {
  const all = [history.cur, history.base, ...history.undo, ...history.redo].join('');
  for (const id of ownDies.keys()) if (!all.includes(id)) ownDies.delete(id);
  for (const [id, a] of assets) if (!all.includes(id)) { assets.delete(id); if (![...assets.values()].some((b) => b.img === a.img)) URL.revokeObjectURL(a.img.src); }
}

const filesOf = (doc) => new Map([...dieOf(doc), ...docAssets(doc).map((r) => {
  const a = assets.get(r.id);
  return [r.id, { blob: a.blob, name: a.name, ...(a.phys ? { phys: a.phys } : {}), ...(a.vector ? { vector: true } : {}), ...(a.pdf ? { src: a.pdf.file, page: a.pdf.page, pages: a.pdf.pages } : {}) }];
})]);
function dieOf(doc) {
  const q = ownDies.get(doc.die); if (!q) return [];
  const { file, src: _s, kind: _k, ...die } = q;
  return [[doc.die, { blob: file, name: file.name, die }]];
}
async function addFiles(doc, files) {
  const q = files.get(doc.die);
  if (q?.die && q.blob && !ownDies.has(doc.die)) ownDies.set(doc.die, { ...safeDie(q.die), file: new File([q.blob], q.name || '刀模檔', { type: q.blob.type }) });
  const fit = new Map(docAssets(doc).map((r) => [r.id, r.fit]));
  await Promise.all([...files].filter(([id]) => fit.has(id) && !assets.has(id)).map(async ([id, f]) => {
    try { const a = await reviveArt(f); if (fit.get(id)) a.fit = fit.get(id); a._id = id; assets.set(id, a); } catch { /* 讀不到的圖稿改用範例 */ }
  }));
}
function autosave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 700); }
// 主頁卡片上的「接續上次」：只記名稱與時間
function noteLast(doc) {
  if (!PAGE_CAT) return;
  try {
    const last = JSON.parse(localStorage.getItem('proofroom-last') || '{}'), base = JSON.parse(history.base);
    const plain = (d) => JSON.stringify({ ...d, memo: 0, video: 0, dimsBy: d.dimsBy[d.product], ...Object.fromEntries(SCENE_KEYS.map((k) => [k, 0])) });
    if (plain(doc) === plain(base) || noDie()) delete last[PAGE_CAT.id]; // 剛重新開始，沒有可以接續的內容
    else last[PAGE_CAT.id] = { title: $('#sum-product').textContent, time: Date.now() };
    localStorage.setItem('proofroom-last', JSON.stringify(last));
  } catch { /* 無法存取時主頁就不顯示 */ }
}
async function saveNow() {
  clearTimeout(saveTimer);
  const s = history.cur;
  if (!s || s === savedDoc) return;
  const note = $('#save-note');
  try {
    const doc = JSON.parse(s);
    const files = filesOf(doc);
    await saveLocal(LOCAL_KEY, doc, files).catch((e) => { if (!files.delete(doc.die)) throw e; return saveLocal(LOCAL_KEY, doc, files); }); // 空間不夠時先放棄刀模原始檔，外形和圖稿留著
    savedDoc = s;
    noteLast(doc);
    note.textContent = `已自動保存在這個瀏覽器（${new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}）`;
  } catch {
    note.textContent = '這個瀏覽器無法自動保存（可能是無痕視窗或空間不足），請用「儲存專案檔」保留內容。';
  }
}

async function exportProject() {
  if (noDie()) return;
  commit();
  const doc = JSON.parse(history.cur), d = dims();
  const url = URL.createObjectURL(await packProject(product().group, doc, filesOf(doc)));
  const day = new Date(), pad = (n) => String(n).padStart(2, '0');
  download(`${product().name}-${fmt(d.w)}x${fmt(d.h)}-${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}${FILE_EXT}`, url);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('專案檔已下載，內含目前的設定與圖稿');
}
async function importProject(file) {
  busy('開啟專案中');
  try {
    const p = await unpackProject(file);
    const P = PRODUCTS.find((x) => x.id === p.doc.product);
    if (!P) throw new Error('這個專案的品項已經不存在，無法開啟。');
    if (P.own && !validDie(p.doc.dimsBy?.custom)) throw new Error('專案檔裡的刀模資料不完整，無法開啟。');
    busy();
    if (PAGE_CAT && P.group !== PAGE_CAT.id) { // 其他類別的專案：到該類別的頁面開啟
      const c = getCategory(P.group);
      toast(`這是「${c.name}」的專案，會取代那一頁目前的內容。`, ['前往開啟', async () => {
        try { await saveLocal(c.id, p.doc, p.files); location.href = pageHref(c.id); } catch { alertInline('瀏覽器無法保存，請先切換到該類別再開啟。'); }
      }], 15000);
      return;
    }
    await addFiles(p.doc, p.files);
    commit();
    const prev = history.cur;
    applySnap(JSON.stringify({ ...JSON.parse(prev), die: null, ...p.doc }), prev);
    commit();
    toast(`已開啟 ${file.name}`, ['復原', undo]);
  } catch (e) { busy(); alertInline(e.message); }
}
function resetProject() {
  commit();
  const prev = history.cur, scene = JSON.parse(prev), base = JSON.parse(history.base);
  for (const k of SCENE_KEYS) base[k] = scene[k]; // 光線與場景的偏好保留
  applySnap(JSON.stringify(base), prev);
  commit();
  toast('已清除圖稿與設定，重新開始', ['復原', undo]);
}

function bindProject() {
  const menu = $('#proj-menu'), pick = $('#proj-file');
  const act = (id, fn) => $(id).addEventListener('click', () => { menu.open = false; fn(); });
  $('#btn-undo').addEventListener('click', undo);
  $('#btn-redo').addEventListener('click', redo);
  act('#proj-open', () => pick.click());
  act('#proj-save', exportProject);
  act('#proj-reset', resetProject);
  pick.addEventListener('change', () => { if (pick.files[0]) importProject(pick.files[0]); pick.value = ''; });
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase(), typing = e.target.matches?.('input[type="number"], input[type="text"], textarea');
    if (k === 's') { e.preventDefault(); exportProject(); }
    else if (typing) return; // 正在輸入文字時保留瀏覽器自己的復原
    else if (k === 'z') { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
    else if (k === 'y') { e.preventDefault(); redo(); }
  });
  for (const ev of ['change', 'input', 'click', 'drop', 'keyup']) document.addEventListener(ev, touch, true);
  addEventListener('pagehide', () => { commit(); saveNow(); });
  bindStageDrop();
}

// 把檔案直接拖到 3D 畫面：圖稿放到目前看到的那一面，專案檔則開啟
function bindStageDrop() {
  const stage = $('#stage'), zone = $('#drop-zone');
  const slot = () => { const g = artGroups()[0], back = state.view === 'die' ? state.dieSide === 'in' : state.flip; return { g, side: back && !g.outOnly ? 'in' : 'out' }; };
  const hasFile = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  stage.addEventListener('dragover', (e) => {
    if (!hasFile(e)) return;
    e.preventDefault();
    const { g, side } = slot(), no = noDie();
    zone.firstElementChild.textContent = no ? '放開後讀取刀模' : `放開後套用到${g.name}${g.outOnly ? '' : sideNames()[side === 'out' ? 0 : 1]}`;
    zone.lastElementChild.textContent = `${no ? 'PDF、AI、SVG' : 'PDF、AI、PNG、JPG、SVG'}，或 .proofroom 專案檔`;
    zone.hidden = false;
  });
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) zone.hidden = true; });
  stage.addEventListener('drop', (e) => {
    zone.hidden = true;
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    if (f.name.endsWith(FILE_EXT)) { importProject(f); return; }
    if (noDie()) { openOwn(f); return; }
    const { g, side } = slot();
    setArt(artKey(side, g.id), f);
  });
  // 沒放準的檔案不要讓瀏覽器直接開啟而離開這一頁
  for (const ev of ['dragover', 'drop']) addEventListener(ev, (e) => { if (hasFile(e)) e.preventDefault(); });
}

// 啟動時接回上次的內容。連續兩次沒有成功顯示就不再還原，避免卡在打不開的狀態
const BOOT_KEY = 'proofroom-restore';
async function restoreLocal() {
  let tries = 0;
  try { tries = +localStorage.getItem(BOOT_KEY) || 0; localStorage.setItem(BOOT_KEY, String(tries + 1)); } catch { /* 無法存取 */ }
  if (tries >= 2) return false;
  try {
    const rec = await Promise.race([loadLocal(LOCAL_KEY), new Promise((r) => setTimeout(r, 4000, null))]);
    if (!rec || !safeDoc(rec.doc)) return false;
    await addFiles(rec.doc, rec.files);
    return adopt(rec.doc, { scene: false });
  } catch (e) { console.warn('無法讀取上次的內容', e); return false; }
}

/* ---------- 環境光遮蔽（縫隙與接觸處的自然暗部） ---------- */

const composer = (() => {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const c = new EffectComposer(renderer, rt);
  c.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, 1, 1);
  // 單位：場景 1 = 100 mm。半徑約 9 mm，剛好涵蓋托盤凹槽、口袋開口、紙張交疊
  ao.updateGtaoMaterial({ radius: 0.09, distanceExponent: 1.4, thickness: 0.05, scale: 1.2, samples: 16 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  // 透明塑膠、半透明貼片、接觸陰影層不參與遮蔽計算，否則盒內物件會被蓋上一層暗影
  ao.overrideVisibility = function () {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      cache.set(o, o.visible);
      if (o.isPoints || o.isLine) o.visible = false;
      else if (o.isMesh && !Array.isArray(o.material) && (o.material.transparent || o.material.transmission > 0)) o.visible = false;
    });
  };
  c.addPass(ao);
  c.addPass(new OutputPass());
  return { c, ao };
})();

// 任何操作（點選、拖曳滑桿、輸入、拖放檔案）後重畫一段時間；材質與幾何更新後也會各自呼叫 invalidate
for (const ev of ['input', 'change', 'click', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'drop']) document.addEventListener(ev, () => invalidate(600), true);
controls.addEventListener('change', () => invalidate());

// fast：轉動鏡頭時略過縫隙陰影。仍走同一條後製流程（只關掉 AO），
// 若改成直接算圖，每個材質都要再編譯一份著色器，第一次轉動反而會卡
function renderFrame(direct = false, fast = false) {
  contact.show(camera.position.y > 0);
  // 純白／透明背景直接算圖：經過後製（AO + 色調映射）會把白底壓成灰白
  if (direct || state.ao <= 0 || backdrop() !== 'table') { renderer.render(scene, camera); return; }
  composer.ao.enabled = !fast;
  composer.ao.blendIntensity = state.ao;
  composer.c.render();
}

function sizeComposer(w, h, pr) {
  composer.c.setPixelRatio(pr);
  composer.c.setSize(w, h);
}

/* ---------- 下載圖片 ---------- */

// 輸出取景框內的畫面，尺寸為 width × height px
function exportImage({ width: targetW, height: targetH, format, transparent, name, copy }) {
  const size = renderer.getSize(new THREE.Vector2());
  const pr = renderer.getPixelRatio();
  const bg = scene.background, fog = scene.fog;
  // 只算取景框內：用 view offset 從目前的畫面裁出框的範圍
  const fr = frameRect;
  if (fr) { camera.setViewOffset(fr.W, fr.H, fr.x, fr.y, fr.w, fr.h); camera.updateProjectionMatrix(); }
  if (transparent) { scene.background = null; scene.fog = null; table.visible = backWall.visible = false; renderer.setClearAlpha(0); }
  // 超取樣：以最多 2 倍的尺寸算圖再縮小，細字、燙金邊緣與紙紋更銳利、不鋸齒。
  // 總像素有上限（後製緩衝區很吃顯示記憶體），大尺寸輸出時倍率會自動降低
  const maxPx = matchMedia('(pointer: coarse)').matches ? 6e6 : 14e6;
  const maxDim = Math.min(renderer.capabilities.maxTextureSize, 8192);
  const ss = Math.max(1, Math.min(2, Math.sqrt(maxPx / (targetW * targetH)), maxDim / targetW, maxDim / targetH));
  const rw = Math.round(targetW * ss), rh = Math.round(targetH * ss);
  renderer.setPixelRatio(1);
  renderer.setSize(rw, rh, false);
  sizeComposer(rw, rh, 1);
  renderFrame(transparent); // 透明背景直接算圖，保留透明度
  const c = document.createElement('canvas');
  c.width = targetW; c.height = targetH;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  // JPG 沒有透明：先鋪桌面色再轉檔
  if (format === 'jpg') { x.fillStyle = backdrop() === 'table' ? state.bg : '#ffffff'; x.fillRect(0, 0, targetW, targetH); }
  x.drawImage(renderer.domElement, 0, 0, rw, rh, 0, 0, targetW, targetH);
  const url = copy ? '' : format === 'jpg' ? c.toDataURL('image/jpeg', 0.95) : c.toDataURL('image/png');
  scene.background = bg; scene.fog = fog;
  applyBackdrop();
  renderer.setPixelRatio(pr);
  renderer.setSize(size.x, size.y, false);
  sizeComposer(size.x, size.y, pr);
  if (fr) { camera.clearViewOffset(); camera.updateProjectionMatrix(); }
  renderFrame();
  if (copy) return new Promise((r) => c.toBlob(r, 'image/png'));
  download(`${name}${transparent ? '-transparent' : ''}.${format}`, url);
}

/* ================= 動畫與影片 ================= */

// 動畫 = 「時間 → 各項狀態」：開合、從攤平折起來、依序落下、懸浮、取出唱片／光碟、歌本翻頁、從托盤取出光碟、整件旋轉、翻面、光源掃動。
// 預覽時即時套用；輸出影片時逐格算圖，交給瀏覽器內建的影片編碼器（WebCodecs）壓成 MP4，不會掉格。
// 播放或輸出結束後還原原本的開合、視角與取景。
const anim = {
  active: null, // 目前的動畫（時間軸、長度、開始前的狀態）
  playing: false, t0: 0,
  exporting: false, cancel: false,
  applying: false, // 套用動畫狀態時重建模型，接觸陰影等姿勢套用後再更新
  discLift: 0, make: -1, sweep: 0, bounds: null, pivot: null, poseKey: '', // make：公版盒從攤平折起來的進度（-1 = 用平常的盒子）
};
const MP4_MUXER_URL = './vendor/mp4-muxer-5.2.2/build/mp4-muxer.mjs'; // 離線單檔由 tools/build.mjs 換成 CDN 網址
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// 依序執行的步驟 → 時間軸。步驟：{ set: { 參數: 目標值 }, dur: 秒, hold: 之後停留秒數, linear: 等速, soft: 起訖和緩、中間接近等速 }
function timeline(base, steps) {
  const segs = [];
  let t = 0;
  const cur = { ...base };
  for (const st of steps) {
    if (st.set) {
      segs.push({ t0: t, t1: t + st.dur, from: { ...cur }, to: { ...cur, ...st.set }, ease: st.linear ? (k) => k : st.soft ? (k) => k * k * (3 - 2 * k) : easeIO });
      Object.assign(cur, st.set);
      t += st.dur;
    }
    t += st.hold || 0;
  }
  return {
    dur: t,
    at(time) {
      const v = { ...base };
      for (const g of segs) {
        if (time >= g.t1) { Object.assign(v, g.to); continue; }
        if (time > g.t0) {
          const k = (time - g.t0) / (g.t1 - g.t0), e = g.ease(k);
          for (const key in g.to) v[key] = g.from[key] + (g.to[key] - g.from[key]) * e;
        }
        break;
      }
      return v;
    },
  };
}

// 這個品項能做哪些動作
function animCaps() {
  const P = product(), d = dims();
  return {
    open: canOpen(),
    cover: P.book?.(d) || 0, // 翻開到幾度
    disc: P.disc !== undefined,
    lift: P.id === 'digipak' && d.tray !== 'none', // 從托盤取出光碟
    booklet: P.id === 'digipak' && bookletOpens(d),
    make: P.group === 'box' ? boxUpReady(P.id, layout) : P.foldable ? P.foldable(d) : P.kind === 'fold', // 從一張平的紙折起來
    boxUp: P.group === 'box',
    tile: state.photo.comp === 'tile',
    flip: !P.upright?.(d), // 站立的紙盒翻面會倒過來，改用轉台
  };
}
const ANIMS = {
  show: { name: '完整展示（依序打開、取出）', ok: (c) => c.open && (c.disc || c.lift) }, // 只有一個動作時和「打開」「取出」一樣，不重複列出
  make: { name: '攤平 → 折成盒子', ok: (c) => c.make },
  makeTurn: { name: '攤平 → 折成盒子 → 轉一圈', ok: (c) => c.make && product().group !== 'print' },
  cover: { name: '翻開封面', ok: (c) => c.cover },
  open: { name: '打開與闔上', ok: (c) => c.open },
  takeout: { name: '取出光碟／唱片', ok: (c) => c.disc || c.lift },
  turn: { name: '360° 轉台', ok: () => true },
  flip: { name: '翻面（正面 → 背面）', ok: (c) => c.flip },
  float: { name: '懸浮旋轉（正反面都看得到）', ok: () => true },
  pan: { name: '緩慢平移（整片滑過去）', ok: (c) => c.tile },
  drop: { name: '落下登場（多件時一件一件來）', ok: () => true },
  sweep: { name: '燙金掃光（光源左右掃過）', ok: () => true },
};
// 同一個動畫在不同品項上的說法
const animName = (id) => {
  const P = product();
  if (id === 'float' && state.photo.comp === 'float') return '輕輕漂浮';
  if (id === 'open' && P.own) return '攤平與折起';
  if (id === 'make' && (P.group === 'print' || (P.own && !P.bulky(dims())))) return '攤平 → 折起來';
  return ANIMS[id].name;
};
// 打開到多少比較好看（未列出 = 完全打開）
const ANIM_OPEN = { fold: 0.8, jewel: 0.72, zigzag: 0.85, gate: 0.85, roll: 0.9, window: 0.9, twice: 0.88 };
const ANIM_DISC = 1; // 唱片／光碟抽出的位置（滑桿最右：抽出大半、露出圓標）

function buildAnim(id) {
  const c = animCaps(), P = product();
  const openTo = c.lift ? 1 : ANIM_OPEN[P.id] ?? 1; // 取出托盤上的光碟前要先完全攤平
  const base = { open: state.open, lid: state.lid, disc: state.disc, bkOpen: state.bkOpen, lift: 0, make: -1, turn: 0, flip: 0, sweep: 0, drop: 1, float: -1, pan: -1 };
  const closed = { ...base, open: c.open ? 0 : base.open, lid: 0, disc: 0, bkOpen: c.booklet ? 0 : base.bkOpen };
  switch (id) {
    case 'show': {
      const steps = [{ hold: 0.6 }];
      if (c.cover) steps.push({ set: { lid: c.cover }, dur: 2.2, hold: 0.4 });
      else if (c.open) steps.push({ set: { open: openTo }, dur: 2.0, hold: 0.4 });
      if (c.disc) steps.push({ set: { disc: ANIM_DISC }, dur: 2.4, hold: 0.4 });
      if (c.lift) steps.push({ set: { lift: 1 }, dur: 2.6, hold: 0.4 });
      if (c.booklet) steps.push({ set: { bkOpen: 1 }, dur: 2.4, hold: 0.4 });
      steps.push({ hold: 1.2 });
      return timeline(closed, steps);
    }
    case 'make': case 'makeTurn': {
      // 公版盒交給 boxup.js 折；自訂刀模與折頁本來就能攤平，倒過來播
      const up = c.boxUp ? { make: 1 } : { open: 0 }, st = { ...closed, ...(c.boxUp ? { open: 0, make: 0 } : { open: 1 }) };
      const steps = [{ hold: 0.8 }, { set: up, dur: P.group === 'print' ? 2.6 : P.id === 'tray' ? 5.4 : 4.2, hold: id === 'make' ? 0.4 : 0.3, soft: true }];
      if (id === 'makeTurn') steps.push({ set: { turn: 360 }, dur: 5 });
      else if (c.cover) steps.push({ set: { lid: c.cover }, dur: 2 });
      steps.push({ hold: 1.2 });
      return { ...timeline(st, steps), track: true };
    }
    case 'pan':
      return { ...timeline({ ...base, pan: 0 }, [{ set: { pan: 1 }, dur: 7, linear: true }]), loops: true };
    case 'float':
      if (activeComp() === 'float') return { ...timeline({ ...base, float: 0 }, [{ set: { float: 1 }, dur: 6, linear: true }]), loops: true };
      return { ...timeline({ ...base, float: 0 }, [{ set: { float: 1 }, dur: 9, linear: true }]), loops: true, recenter: true };
    case 'drop': {
      const n = productObj?.userData.items?.length || 1;
      return { ...timeline({ ...base, drop: 0 }, [{ hold: 0.2 }, { set: { drop: 1 }, dur: 1.3 + Math.min(2.6, (n - 1) * 0.4), hold: 1.6, linear: true }]), enter: true };
    }
    case 'cover':
      return timeline({ ...base, open: 0, lid: 0 }, [{ hold: 0.6 }, { set: { lid: c.cover }, dur: 2.2, hold: 1.4 }]);
    case 'open': {
      // 可翻開的歌本：外盒打開時歌本保持闔上，外盒完全攤平後歌本才翻開（倒回時先闔上歌本再闔上外盒）
      if (c.booklet) {
        return timeline({ ...base, open: 0, bkOpen: 0 }, [
          { hold: 0.6 },
          { set: { open: 1 }, dur: 2.2, hold: 0.4 },
          { set: { bkOpen: 1 }, dur: 2.4, hold: 1.4 },
        ]);
      }
      return timeline({ ...base, open: 0 }, [{ hold: 0.6 }, { set: { open: openTo }, dur: 2.2, hold: 1.4 }]);
    }
    case 'takeout': {
      // 取出光碟時歌本保持闔上，才不會蓋住托盤
      const st = { ...base, disc: 0, lift: 0, bkOpen: c.booklet ? 0 : base.bkOpen };
      const steps = [{ hold: 0.6 }];
      if (c.lift) {
        if (st.open < 1) steps.push({ set: { open: 1 }, dur: 1.8, hold: 0.3 });
        steps.push({ set: { lift: 1 }, dur: 2.6, hold: 1.4 });
      } else steps.push({ set: { disc: ANIM_DISC }, dur: 2.6, hold: 1.4 });
      return timeline(st, steps);
    }
    case 'turn':
      return { ...timeline(base, [{ set: { turn: 360 }, dur: 9, linear: true }]), loops: true };
    case 'flip':
      if (P.kind === 'env') base.open = Math.round(base.open); // 封口半開時翻不過去
      return timeline(base, [{ hold: 0.8 }, { set: { flip: 1 }, dur: 1.8, hold: 1.4 }]);
    case 'sweep':
      return { ...timeline(base, [{ hold: 0.3 }, { set: { sweep: -55 }, dur: 1.5 }, { set: { sweep: 55 }, dur: 3 }, { set: { sweep: 0 }, dur: 1.5, hold: 0.3 }]), loops: true };
  }
  return timeline(base, [{ hold: 2 }]);
}

// 加上速度與「首尾相接」：做完再倒回（轉台、掃光本身就首尾相接）
function makeSession() {
  const v = state.video;
  const tl = buildAnim(v.anim);
  const mirror = v.loop && !tl.loops;
  const span = (tl.dur * (mirror ? 2 : 1)) / v.speed;
  return {
    dur: span,
    loop: v.loop || tl.loops, track: tl.track, recenter: tl.recenter, enter: tl.enter,
    at(sec) {
      let t = Math.min(Math.max(sec, 0), span) * v.speed;
      if (mirror && t > tl.dur) t = 2 * tl.dur - t;
      return tl.at(t);
    },
  };
}

// 把動畫狀態套到場景：需要時重建模型，再套上整件的旋轉／翻面姿勢與光源掃動
function applyAnim(p, { contact = true } = {}) {
  let rebuild = !productObj;
  for (const k of ['open', 'lid', 'disc', 'bkOpen']) if (Math.abs(state[k] - p[k]) > 1e-4) { state[k] = p[k]; rebuild = true; }
  if (Math.abs(anim.discLift - p.lift) > 1e-4) { anim.discLift = p.lift; rebuild = true; }
  if (Math.abs(anim.make - p.make) > 1e-4) { anim.make = p.make; rebuild = true; }
  if (rebuild) { anim.applying = true; rebuildGeometry(false); anim.applying = false; }
  const key = `${p.turn.toFixed(3)},${p.flip.toFixed(4)},${p.float.toFixed(4)},${p.drop.toFixed(4)},${p.pan.toFixed(4)}`;
  applyPose(p.turn, p.flip);
  if (p.float >= 0) (activeComp() === 'float' ? applyBob : applyFloat)(p.float);
  if (p.pan >= 0) applyPan(p.pan);
  applyDrop(p.drop);
  updateHangLines();
  if (contact && (rebuild || key !== anim.poseKey)) updateContactShadow();
  anim.poseKey = key;
  if (anim.sweep !== p.sweep || rebuild) { anim.sweep = p.sweep; updateLight(p.sweep); }
  invalidate();
}

// 翻到背面後放穩要再轉的角度（繞世界 z 軸，逆時針為正）；同一個物件只算一次
const flipRests = new WeakMap();
function flipRestAngle(root) {
  if (flipRests.has(root)) return flipRests.get(root);
  const q0 = root.quaternion.clone();
  root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI));
  const { pts, com } = supportPoints(root, (v) => [v.x, v.y]);
  root.quaternion.copy(q0);
  root.updateMatrixWorld(true);
  const a = restAngle(pts, com);
  flipRests.set(root, a);
  return a;
}

// 整件的姿勢：turn = 繞垂直軸旋轉（度，轉台）；flip = 0 → 1 翻到背面（和「翻面」同一軸，翻的時候抬高避免穿過桌面）
function applyPose(turn, flip) {
  const root = productObj;
  if (!root) return;
  root.position.copy(offset);
  root.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  if (!turn && !flip) return;
  const pos = root.position, q = root.quaternion;
  if (flip) {
    const b = boundsOf(root, true);
    const c = b.getCenter(new THREE.Vector3());
    // 翻轉途中逐漸轉到翻面後放穩的角度（與「翻面」相同，打開的物件以兩個邊緣撐住），最後一格和靜態的翻面一致
    const z = new THREE.Vector3(0, 0, 1);
    const qf = new THREE.Quaternion().setFromAxisAngle(z, -Math.PI * flip)
      .premultiply(new THREE.Quaternion().setFromAxisAngle(z, flipRestAngle(root) * flip));
    pos.sub(c).applyQuaternion(qf).add(c);
    q.premultiply(qf);
    // 翻轉時最低點保持貼著桌面（不穿過桌面，也不懸空）；吊著的件繞垂直軸原地轉，只在會碰到牆時才往前讓
    const low = boundsOf(root, true).min.y;
    pos.y += isHung() ? Math.max(0, 0.02 - low) : b.min.y - low;
  }
  if (turn) {
    const c = anim.pivot || bounds.getCenter(new THREE.Vector3());
    const pv = new THREE.Vector3(c.x, 0, c.z);
    const qt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn * DEG);
    pos.sub(pv).applyQuaternion(qt).add(pv);
    q.premultiply(qt);
  }
  root.updateMatrixWorld(true);
}

// 懸浮旋轉：離開桌面、面向鏡頭，繞畫面的上下軸轉一圈。平的品項整片轉過來對著鏡頭；站著的盒子維持直立，只微微傾向鏡頭
function applyFloat(k) {
  const root = productObj, a = anim.active, { pos: eye, target } = a.eye || a.snap, Y = new THREE.Vector3(0, 1, 0);
  const dir = eye.clone().sub(target).normalize(), right = new THREE.Vector3().crossVectors(camera.up, dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
  const stand = !!product().upright?.(dims()), c = boundsOf(root, true).getCenter(new THREE.Vector3());
  const face = new THREE.Quaternion().setFromUnitVectors(Y, up);
  if (stand) face.slerp(new THREE.Quaternion(), 0.6);
  else face.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, dir, up.clone().negate())); // 物件的正面（+Y）朝鏡頭、上緣（-Z）朝上
  const axis = stand ? Y.clone().applyQuaternion(face) : up, w = 2 * Math.PI * k;
  const q = new THREE.Quaternion().setFromAxisAngle(axis, w).multiply(face);
  // 微微搖晃，才不像裝在轉軸上
  q.premultiply(new THREE.Quaternion().setFromAxisAngle(right, 0.05 * Math.sin(w))).premultiply(new THREE.Quaternion().setFromAxisAngle(dir, 0.035 * Math.sin(2 * w)));
  const pos = root.position, size = a.radius ||= bounds.getSize(new THREE.Vector3()).length() / 2;
  pos.sub(c).applyQuaternion(q);
  root.quaternion.premultiply(q);
  pos.add(new THREE.Vector3(c.x, size * (1.12 + 0.05 * Math.sin(w)), c.z)); // 以外接球為準，轉到哪個角度都不碰桌面
  root.updateMatrixWorld(true);
}

// 每件原本的位置與角度，第一次用到時記下來
const restOf = (o) => (o.userData.rest ||= { p: o.position.clone(), r: o.rotation.clone() });
// 懸浮構圖：每件各自輕輕起伏、晃動，高低不同步。只往上，不會碰到桌面
function applyBob(k) {
  const items = productObj?.userData.items;
  if (!items) return;
  const rise = Math.min(...items.map((o) => restOf(o).size ||= boundsOf(o, true).getSize(new THREE.Vector3()).length())) / productObj.getWorldScale(new THREE.Vector3()).x * 0.06;
  items.forEach((o, i) => {
    const at = restOf(o), w = 2 * Math.PI * k + i * 2.1;
    o.position.z = at.p.z + rise * (0.5 - 0.5 * Math.cos(w));
    o.rotation.set(at.r.x + 0.035 * Math.sin(w + 0.8), at.r.y + 0.03 * Math.sin(w + 2), at.r.z + 0.03 * Math.sin(w));
  });
}
// 多張平鋪：整片沿著排列方向滑過剛好一個間隔，頭尾看起來一樣，可以無縫重播
function applyPan(k) {
  const pan = productObj?.userData.pan;
  if (pan) pan.rig.position.copy(pan.at).addScaledVector(pan.by, k - 0.5);
}

// 落下登場：從畫面上緣外沿著畫面的上下方向進來（俯視時像滑進來，平視時像落下），多件時依序。每件最後停在原本的位置
function applyDrop(p) {
  const items = productObj?.userData.items, a = anim.active;
  if (!items || !a?.enter) return;
  const eye = a.cam0 || a.snap, d = eye.pos.distanceTo(eye.target), dir = eye.pos.clone().sub(eye.target).normalize();
  const up = camera.up.clone().addScaledVector(dir, -camera.up.dot(dir)).normalize(), far = 2 * d * Math.tan((camera.fov * DEG) / 2) * 0.62 + bounds.getSize(new THREE.Vector3()).length() * 0.6;
  const n = items.length, one = n > 1 ? Math.max(0.3, 1.2 / (1.3 + Math.min(2.6, (n - 1) * 0.4))) : 1, m = new THREE.Matrix4(), v = new THREE.Vector3();
  items.forEach((o, i) => {
    const at = restOf(o), k = Math.min(1, Math.max(0, (p - (n > 1 ? (i / (n - 1)) * (1 - one) : 0)) / one)), e = Math.pow(1 - k, 3.2);
    o.parent.updateWorldMatrix(true, false);
    v.copy(up).multiplyScalar(far * e);
    v.y += e * (1 - e) * far * 0.12; // 進來的途中離桌面高一點，影子跟著收攏
    o.position.copy(at.p).add(v.applyMatrix3(new THREE.Matrix3().setFromMatrix4(m.copy(o.parent.matrixWorld).invert())));
    o.rotation.z = at.r.z + e * (i % 2 ? -0.5 : 0.5);
  });
}

// 每個網格（自身座標的外框 8 個角）換到世界座標，收集起來檢查取景；比整體外框貼近實際外形
function collectCorners(root, pts) {
  root.updateMatrixWorld(true);
  const walk = (o) => {
    if (o.userData.bleed) return;
    if (o.isMesh && o.visible) {
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      if (o.geometry.type === 'CylinderGeometry') { // 圓的台座：取圓周上的點，用外框的角會退得太遠
        const q = o.geometry.attributes.position;
        for (let i = 0; i < q.count; i += 5) pts.push(new THREE.Vector3().fromBufferAttribute(q, i).applyMatrix4(o.matrixWorld));
      } else for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(o.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(root);
}

// 這些點超出取景框多少倍（≤ 1 = 都在框內；取景框以中心縮成 margin 倍）
function frameOverflow(pts, margin, wholeStage = false) {
  camera.updateMatrixWorld();
  const fr = !wholeStage && state.view === 'photo' && frameRect;
  const fx0 = fr ? (fr.x / fr.W) * 2 - 1 : -1, fx1 = fr ? ((fr.x + fr.w) / fr.W) * 2 - 1 : 1;
  const fy0 = fr ? 1 - ((fr.y + fr.h) / fr.H) * 2 : -1, fy1 = fr ? 1 - (fr.y / fr.H) * 2 : 1;
  const cx = (fx0 + fx1) / 2, cy = (fy0 + fy1) / 2, hx = ((fx1 - fx0) / 2) * margin, hy = ((fy1 - fy0) / 2) * margin;
  const v = new THREE.Vector3();
  let f = 0;
  for (const p of pts) {
    v.copy(p).project(camera);
    if (v.z > 1) return Infinity;
    f = Math.max(f, Math.abs(v.x - cx) / hx, Math.abs(v.y - cy) / hy);
  }
  return f;
}

// 維持目前的視角與中心，只沿著視線往後退到所有點都在框內；退不回來（中心偏太多）時回傳 false
function pullBackToFit(pts, margin) {
  endTween();
  let f = frameOverflow(pts, margin);
  if (f <= 1) return true;
  const target = controls.target.clone();
  const dir = camera.position.clone().sub(target);
  let d = dir.length();
  dir.normalize();
  for (let it = 0; it < 6 && f > 1.005; it++) {
    if (!isFinite(f)) d *= 1.6; else d *= f;
    camera.position.copy(target).addScaledVector(dir, d);
    f = frameOverflow(pts, margin);
  }
  if (f > 1.02) return false;
  const r = anim.bounds ? anim.bounds.getSize(new THREE.Vector3()).length() / 2 : d / 4;
  setRange(d, r);
  controls.update();
  return true;
}

// 取景：維持目前的視角方向，求出剛好讓整個範圍（box 的 8 個角）落在取景框內的距離，並把畫面置中。
// margin：佔取景框的比例
function fitCamera(box, margin = 0.88) {
  const { target, d, dir } = fitOf(box, margin);
  // 縮放範圍也要跟著放寬，否則 OrbitControls 會把距離夾回原本的上限
  camera.position.copy(target).addScaledVector(dir, d);
  controls.target.copy(target);
  setRange(d, box.getSize(new THREE.Vector3()).length() / 2);
  controls.update();
}
function fitOf(box, margin) {
  // 還在進行的視角切換直接跳到終點（以新視角取景），否則它之後會把鏡頭拉回去
  endTween();
  const dir = camera.position.clone().sub(controls.target).normalize();
  const fr = state.view === 'photo' && frameRect;
  const tanV = Math.tan((camera.fov * DEG) / 2) * (fr ? fr.h / fr.H : 1) * margin;
  const tanH = tanV * (fr ? fr.w / fr.h : camera.aspect);
  const fwd = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  right.applyAxisAngle(fwd, -viewRoll); up.applyAxisAngle(fwd, -viewRoll); // 畫面傾斜時以傾斜後的框為準
  const corners = [];
  for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  const target = box.getCenter(new THREE.Vector3());
  let d = 1;
  for (let it = 0; it < 4; it++) {
    // 需要的距離：每個角在畫面上的水平、垂直位置都不超過取景框
    d = 0;
    for (const p of corners) {
      const r = p.clone().sub(target);
      const z = r.dot(fwd);
      d = Math.max(d, Math.abs(r.dot(right)) / tanH - z, Math.abs(r.dot(up)) / tanV - z);
    }
    // 依投影後的上下左右範圍把目標點移到中間
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of corners) {
      const r = p.clone().sub(target);
      const depth = d + r.dot(fwd);
      const sx = r.dot(right) / depth, sy = r.dot(up) / depth;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    target.addScaledVector(right, ((x0 + x1) / 2) * d).addScaledVector(up, ((y0 + y1) / 2) * d);
  }
  return { target, d, dir };
}

// 跟拍：攤平的紙比折好的盒子大很多，用同一個遠近的話盒子會變得很小。依每一格需要的取景慢慢靠近
function makeTrack(boxes, margin) {
  const fits = boxes.map((b) => fitOf(b, margin)), at = (l, i) => l[Math.min(l.length - 1, Math.max(0, i))];
  let l = fits.map((f, i) => ({ t: f.target, d: Math.max(...[-2, -1, 0, 1, 2].map((j) => at(fits, i + j).d)) })); // 前後兩格也要放得下
  const mix = (a, b, c, u, v, w) => ({ t: a.t.clone().multiplyScalar(u).addScaledVector(b.t, v).addScaledVector(c.t, w), d: a.d * u + b.d * v + c.d * w });
  for (let n = 0; n < 3; n++) l = l.map((q, i) => mix(at(l, i - 1), q, at(l, i + 1), 0.25, 0.5, 0.25));
  // 二次 B 樣條：速度連續，鏡頭不會一頓一頓
  return (k) => { const x = Math.min(1, Math.max(0, k)) * (l.length - 1), i = Math.round(x), u = x - i; return mix(at(l, i - 1), at(l, i), at(l, i + 1), 0.5 * (0.5 - u) ** 2, 0.75 - u * u, 0.5 * (0.5 + u) ** 2); };
}

// 鏡頭運動：k = 0 → 1 為整段動畫，回傳繞垂直軸轉的角度與遠近的倍率。首尾相接時回到起點
function camMove(a, k) {
  const mode = state.video.cam;
  return {
    turn: mode === 'orbit' ? (a.loop ? -16 * Math.cos(2 * Math.PI * k) : -16 + 32 * easeIO(k)) * DEG : 0,
    zoom: mode === 'push' && !a.track ? 1 - 0.14 * (a.loop ? Math.sin(Math.PI * k) : easeIO(k)) : 1,
  };
}
function applyCam(k) {
  const a = anim.active;
  if (!a?.cam0) return;
  tween = null;
  a.k = k;
  const v = a.cam0.pos.clone().sub(a.cam0.target), target = a.cam0.target.clone();
  if (a.track) { const q = a.track(k); target.copy(q.t).add(a.off); v.setLength(q.d * a.zoom); }
  const m = camMove(a, k);
  v.applyAxisAngle(camera.up, m.turn).multiplyScalar(m.zoom);
  camera.position.copy(target).add(v);
  controls.target.copy(target);
  camera.lookAt(target);
  camera.rotateZ(viewRoll);
}

// keep：同一個動畫只改速度等設定時，沿用使用者調整過的鏡頭（stopAnim 的回傳值）
function startAnim(keep) {
  stopAnim();
  endTween(); // 視角還在切換時直接到終點，才不會停在半路
  if (keep) { camera.position.copy(keep.pos); controls.target.copy(keep.target); }
  const ses = makeSession();
  const snap = { open: state.open, lid: state.lid, disc: state.disc, bkOpen: state.bkOpen, pos: camera.position.clone(), target: controls.target.clone() };
  anim.active = { ...ses, snap, track: null };
  anim.pivot = bounds.getCenter(new THREE.Vector3());
  anim.poseKey = '';
  // 多件構圖的擺放：取樣整段動畫的開合、取出、歌本狀態，各件的位置與間距以聯集固定
  const states = [];
  for (let i = 0; i <= 8; i++) {
    const p = ses.at((ses.dur * i) / 8);
    const st = { open: p.open, lid: p.lid, disc: p.disc, bkOpen: p.bkOpen, lift: p.lift, make: p.make };
    if (!states.some((q) => Object.keys(st).every((k) => Math.abs(q[k] - st[k]) < 1e-3))) states.push(st);
  }
  anim.layout = { states, ref: { open: snap.open, lid: snap.lid, disc: snap.disc, bkOpen: snap.bkOpen, lift: 0, make: -1 }, puts: [], measures: {} };
  // 取景：取樣整段動畫（含抽出的唱片、取出的光碟、旋轉），讓取景框容納所有畫面
  if (state.video.fit) {
    const box = new THREE.Box3(), pts = [], boxes = [];
    const N = ses.enter ? 0 : ses.track ? 28 : 16; // 落下登場：以停好的位置取景
    for (let i = 0; i <= N; i++) {
      applyAnim(ses.enter ? { ...ses.at(ses.dur), drop: 1 } : ses.at((ses.dur * i) / N), { contact: false });
      boxes.push(boundsOf(productObj, true));
      box.union(boxes[i]);
      collectCorners(productObj, pts);
    }
    anim.bounds = box;
    bounds.copy(box);
    // 從目前的取景（和靜態構圖相同）開始：整段動畫都在框內就不動；超出時只沿著視線往後退到剛好放得下。
    // 推近／環繞時多留一些邊
    const margin = state.video.cam === 'none' ? 0.9 : 0.78;
    if (ses.track) {
      endTween();
      const a = anim.active, q = (a.track = makeTrack(boxes, 0.84))(0), dir = camera.position.clone().sub(controls.target).normalize();
      a.off = new THREE.Vector3(); a.zoom = 1;
      setRange(q.d, box.getSize(new THREE.Vector3()).length() / 2);
      camera.position.copy(q.t).addScaledVector(dir, q.d); controls.target.copy(q.t);
    } else if (activeComp() === 'tile') { /* 滿版平鋪本來就延伸到畫面外，鏡頭不動 */ }
    else if (ses.recenter) fitCamera(box, margin);
    else {
      // 只往一邊伸出去時（抽出唱片、翻開封面），改以整個範圍的中央取景，東西才不會變得很小
      const d0 = camera.position.distanceTo(controls.target), ok = pullBackToFit(pts, margin), d = camera.position.distanceTo(controls.target);
      if (!ok || (d > d0 * 1.05 && fitOf(box, margin).d < d * 0.95)) fitCamera(box, margin);
    }
  } else anim.bounds = bounds.clone();
  const a = anim.active;
  a.start = { pos: camera.position.clone(), target: controls.target.clone() };
  a.eye = keep?.eye || a.start;
  a.cam0 = { pos: a.start.pos.clone(), target: a.start.target.clone() };
  if (keep) {
    a.user = true;
    if (a.track) { a.off.copy(keep.off); a.zoom = keep.zoom; }
    else { a.cam0.target.add(keep.off); a.cam0.pos.sub(a.start.target).multiplyScalar(keep.zoom).add(a.cam0.target); }
  }
  anim.poseKey = '';
  applyAnim(ses.at(0));
  applyCam(0);
  syncVideoUI();
}

// 結束動畫，還原開合。鏡頭：沒有動過就回到開始前；使用者自己轉動、縮放過的話保留調整後的視角，並回傳調整的內容
function stopAnim() {
  const a = anim.active;
  anim.playing = false;
  if (!a) return null;
  adoptCamera();
  let user = null;
  if (a.user) {
    const v = a.cam0.pos.clone().sub(a.cam0.target), zoom = a.track ? a.zoom : v.length() / a.start.pos.distanceTo(a.start.target), off = a.track ? a.off.clone() : a.cam0.target.clone().sub(a.start.target);
    user = { zoom, off, eye: a.eye, target: a.snap.target.clone(), pos: v.setLength(a.snap.pos.distanceTo(a.snap.target)).add(a.snap.target) }; // pos、target：只換角度，還沒套用遠近與平移
  }
  anim.active = null; anim.bounds = null; anim.pivot = null; anim.discLift = 0; anim.make = -1; anim.sweep = 0; anim.camDirty = false; anim.layout = null;
  state.open = a.snap.open; state.lid = a.snap.lid; state.disc = a.snap.disc; state.bkOpen = a.snap.bkOpen;
  $('#open').value = state.open; $('#disc').value = state.disc; $('#bkopen').value = state.bkOpen;
  rebuildGeometry(false);
  if (user) {
    controls.target.copy(user.target).add(user.off);
    camera.position.copy(user.pos).sub(user.target).multiplyScalar(user.zoom).add(controls.target);
  } else { camera.position.copy(a.snap.pos); controls.target.copy(a.snap.target); }
  controls.update();
  updateLight();
  invalidate();
  syncVideoUI();
  return user;
}

// 動畫暫停時使用者自己轉動或縮放鏡頭：之後的播放與輸出都以使用者調整後的鏡頭為準
controls.addEventListener('start', () => {
  if (!anim.active || anim.exporting) return;
  anim.playing = false;
  anim.camDirty = true;
  syncVideoUI(+$('#vd-time').value);
});
function adoptCamera() {
  if (!anim.camDirty || !anim.active) return;
  const a = anim.active, target = controls.target.clone(), m = camMove(a, a.k);
  controls._sphericalDelta.set(0, 0, 0); controls._panOffset.set(0, 0, 0); // 拖曳的慣性到此為止
  // 扣掉這一刻的鏡頭運動再記下來，否則接著播放會再加一次，畫面會跳
  a.cam0 = { pos: camera.position.clone().sub(target).applyAxisAngle(camera.up, -m.turn).divideScalar(m.zoom).add(target), target };
  if (a.track) { const q = a.track(a.k); a.off = target.clone().sub(q.t); a.zoom = a.cam0.pos.distanceTo(target) / q.d; }
  a.user = true;
  anim.camDirty = false;
}

function playAnim(k = 0) {
  if (!anim.active) startAnim();
  adoptCamera();
  anim.playing = true;
  anim.t0 = performance.now() - (k < 0.999 ? k : 0) * anim.active.dur * 1000;
  syncVideoUI(k);
}

function seekAnim(k) {
  const a = anim.active;
  if (!a) return;
  adoptCamera();
  applyAnim(a.at(k * a.dur));
  applyCam(k);
  syncVideoUI(k);
}

// 預覽：即時播放，播完自動重播
function stepPreview(now) {
  const a = anim.active;
  if (!a) { anim.playing = false; return; }
  let sec = (now - anim.t0) / 1000;
  if (sec >= a.dur) { sec %= a.dur; anim.t0 = now - sec * 1000; }
  applyAnim(a.at(sec));
  applyCam(sec / a.dur);
  syncVideoUI(sec / a.dur);
}

function syncVideoUI(k) {
  const a = anim.active;
  $('#vd-play').textContent = anim.playing ? '❚❚ 暫停' : '▶ 播放預覽';
  $('#vd-stop').disabled = !a || anim.exporting;
  $('#vd-play').disabled = anim.exporting;
  if (k === undefined) k = a ? 0 : 0;
  const dur = a ? a.dur : makeSession().dur;
  $('#vd-time').value = k;
  $('#vd-tlabel').textContent = `${(k * dur).toFixed(1)} / ${dur.toFixed(1)} 秒`;
}

// 構圖不適用的動畫與原因（品項本身做不到的動作另外由 animCaps 排除，不列出）
function compBlocks(comp, c) {
  const b = {};
  const multi = !['single', 'reveal'].includes(comp), cp = COMP_PARAMS[compKey(comp)] ? compParams(comp) : {}, lying = !onFeet();
  if (comp === 'podium') { b.flip = '台座會跟著一起翻過來'; b.float = '台座會跟著一起離開桌面'; }
  else if (multi) { b.flip = '多件構圖翻面會整組一起翻轉'; if (comp !== 'float') b.float = '多件構圖會整組一起轉'; }
  if (comp !== 'single') b.make = b.makeTurn = '攤平的紙比折好的大很多，會壓到旁邊的東西，請改用單件構圖';
  if (comp === 'tile') { b.drop = '這個構圖排到畫面外，看不出一件一件落下'; b.turn = '整片一起轉看不出重點，請改用「緩慢平移」'; }
  else if (comp === 'float') b.turn = '傾斜的東西整組轉會露出底部，請改用「輕輕漂浮」';
  else if (multi && lying && comp !== 'podium') b.turn = '平放的多件整組轉會上下顛倒；想讓畫面動起來，鏡頭運動可以選「左右環繞」';
  if (comp === 'pair') {
    b.show = b.open = b.cover = b.takeout = '背面那件是翻過來放的，打開或取出會穿過桌面';
  }
  if (comp === 'openClosed') {
    b.show = b.open = b.cover = '這個構圖已固定兩件的開合';
    if (c.lift) b.takeout = '從托盤取出光碟需要外盒完全攤平';
  }
  if (comp === 'reveal' || comp === 'revealPair') b.show = b.takeout = '這個構圖已固定唱片／光碟抽出的位置';
  if (onWall()) {
    b.turn = b.float = '掛在牆上轉一整圈會穿過牆面';
    b.drop = '掛在牆上時不適合從上方落下';
    b.make ||= '掛在牆上時不能攤平';
    if (!isHung()) b.flip ||= '貼在牆上或裱框時不能翻面';
  }
  if (comp === 'tile') b.show = b.open = b.cover = b.takeout = '排得很近，打開或取出會壓到旁邊那件';
  if (c.lift && ['fan', 'stagger', 'float', 'podium'].includes(comp)) b.show = b.takeout = { float: '懸浮時取出的光碟沒有地方放', podium: '取出的光碟會超出台座、懸在半空' }[comp] || '堆疊時從托盤取出的光碟會懸空';
  // 會動的那一件背面朝上時，打開的動作在底下看不到（折頁翻過來一樣看得到，不受影響）
  const n = Math.round(cp.count), under = lying && product().kind !== 'fold' && (((comp === 'fan' || comp === 'stagger') && (cp.sides === 'top' || (cp.sides === 'alt' && n % 2 === 0))) || (comp === 'diag' && cp.sides !== 'same') || (comp === 'podium' && cp.load === 'two'));
  if (under) b.open ||= b.cover ||= '會動的那一件是背面朝上，看不到打開的動作；可以在構圖把「正反面」改成同一面';
  if (under && c.open) b.show ||= b.open;
  if (comp === 'stack' && cp.show !== 'flat') b.show = b.open = b.cover = '疊著的都是闔上的，看不到打開的動作';
  return b;
}

// 列出這個品項可用的動畫；目前構圖不適用的選項停用，並在下方說明原因
function renderVideoAnims() {
  const c = animCaps(), blocks = compBlocks(state.photo.comp, c);
  const list = Object.entries(ANIMS).filter(([, a]) => a.ok(c));
  const usable = list.filter(([k]) => !blocks[k]);
  // 使用者最後選的動畫（want）在這個構圖可用時就選回它
  const want = state.video.want || state.video.anim;
  state.video.anim = usable.some(([k]) => k === want) ? want : (usable[0] || list[0])[0];
  $('#vd-anim').innerHTML = list.map(([k]) => `<option value="${k}"${blocks[k] ? ' disabled' : ''}>${animName(k)}${blocks[k] ? '（此構圖不適用）' : ''}</option>`).join('');
  $('#vd-anim').value = state.video.anim;
  updateVideoNote();
  syncVideoUI();
}

const VIDEO_NOTE = '影片尺寸依上方的輸出尺寸（最長邊 1920 px，選 4K 時 3840 px）；透明背景會改為白底。輸出時逐格算圖，需要的時間約為影片長度的數倍。';
function updateVideoNote() {
  if (anim.exporting) return;
  const c = animCaps(), blocks = compBlocks(state.photo.comp, c);
  const off = Object.entries(ANIMS).filter(([k, a]) => a.ok(c) && blocks[k]);
  // 同一個原因的動畫合併成一句
  const byReason = new Map();
  for (const [k] of off) byReason.set(blocks[k], [...(byReason.get(blocks[k]) || []), animName(k).split('（')[0]]);
  const tips = [...byReason].map(([why, names]) => `${names.join('、')}：${why}，此構圖不提供。`);
  if (state.photo.comp === 'fan' || state.photo.comp === 'stagger') tips.push(onFeet() ? '多件排列時只有最後一件會動。' : '多件堆疊時只有最上面一件會動。');
  $('#vd-note').textContent = [...tips, VIDEO_NOTE].join('\n');
}

// 影片尺寸：依輸出圖片的尺寸，最長邊 1920 px（選 4K 時 3840 px），長寬取偶數（H.264 的要求）
function videoSize() {
  const { w, h } = photoSize();
  const maxLong = state.photo.size === 'k4' ? 3840 : 1920;
  const sc = Math.min(1, maxLong / Math.max(w, h));
  return { w: Math.max(2, Math.round((w * sc) / 2) * 2), h: Math.max(2, Math.round((h * sc) / 2) * 2) };
}

// 逐格編碼：WebCodecs VideoEncoder → mp4-muxer 封裝成 MP4（H.264；不支援時試 VP9／AV1）
async function createEncoder(w, h, fps) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const big = Math.ceil(w / 16) * Math.ceil(h / 16) > 8192; // 超過 1080p 的畫面要用較高的 H.264 等級
  const cands = [
    ...(big ? ['avc1.640033', 'avc1.4d0033'] : ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']).map((c) => ({ codec: c, mux: 'avc' })),
    { codec: 'vp09.00.40.08', mux: 'vp9' },
    { codec: 'av01.0.08M.08', mux: 'av1' },
  ];
  const bitrate = Math.round(Math.min(40e6, w * h * fps * 0.2));
  let cfg = null, mux = null;
  for (const c of cands) {
    const conf = { codec: c.codec, width: w, height: h, bitrate, framerate: fps, ...(c.mux === 'avc' ? { avc: { format: 'avc' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(conf)).supported) { cfg = conf; mux = c.mux; break; } } catch { /* 試下一個 */ }
  }
  if (!cfg) return null;
  const { Muxer, ArrayBufferTarget } = await import(new URL(MP4_MUXER_URL, document.baseURI).href);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: mux, width: w, height: h, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
  let err = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
  encoder.configure(cfg);
  return {
    codec: mux, ext: 'mp4',
    async add(canvas, i) {
      if (err) throw err;
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
    },
    async finish() {
      await encoder.flush();
      if (err) throw err;
      encoder.close();
      muxer.finalize();
      return new Blob([target.buffer], { type: 'video/mp4' });
    },
    close() { try { if (encoder.state !== 'closed') encoder.close(); } catch { /* 已關閉 */ } },
  };
}

// 不支援 WebCodecs 時的備案：即時播放並錄下畫面（MediaRecorder，依瀏覽器輸出 MP4 或 WebM）
function realtimeRecorder(canvas, fps, w, h) {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) return null;
  const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) return null;
  return { mime, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm', bitrate: Math.round(Math.min(40e6, w * h * fps * 0.2)) };
}

async function exportVideo() {
  if (anim.exporting) { anim.cancel = true; return; }
  const btn = $('#vd-dl'), note = $('#vd-note');
  const label = btn.textContent;
  const v = state.video, fps = v.fps;
  const { w, h } = videoSize();
  anim.exporting = true; anim.cancel = false;
  btn.textContent = '取消輸出';
  syncVideoUI();
  // 超取樣：以 1.5 倍算圖再縮小（畫面較大時自動降低），細字與燙金邊緣較銳利
  const ss = matchMedia('(pointer: coarse)').matches ? 1 : Math.max(1, Math.min(1.5, Math.sqrt(6e6 / (w * h))));
  const rw = Math.round(w * ss), rh = Math.round(h * ss);
  const size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio();
  const fr = frameRect;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const transparent = backdrop() === 'transparent';
  let enc = null, sized = false;
  // 算出時間點 sec 的畫面，畫到 out（影片不支援透明，透明背景改為白底）
  const frameAt = (sec) => {
    const a = anim.active;
    applyAnim(a.at(sec));
    applyCam(sec / a.dur);
    updateLight(anim.sweep); updateGlint(anim.sweep); updateFillRim(anim.sweep);
    renderFrame();
    if (transparent) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); } else ctx.clearRect(0, 0, w, h);
    ctx.drawImage(renderer.domElement, 0, 0, rw, rh, 0, 0, w, h);
  };
  try {
    // 已經在預覽：沿用目前的取景（包含使用者調整過的鏡頭）；否則重新開始並自動取景
    if (anim.active) { anim.playing = false; adoptCamera(); } else startAnim();
    const a = anim.active;
    const frames = Math.max(1, Math.round(a.dur * fps));
    // 材質解析度提高到影片需要的密度（和輸出圖片相同）
    const q = exportTextureQuality(h);
    if (q > state.quality) {
      note.textContent = '提高材質解析度中…';
      exportQuality = q;
      await regenTextures();
    }
    note.textContent = '準備影片編碼器…';
    enc = await createEncoder(w, h, fps);
    if (fr) { camera.setViewOffset(fr.W, fr.H, fr.x, fr.y, fr.w, fr.h); camera.updateProjectionMatrix(); }
    renderer.setPixelRatio(1);
    renderer.setSize(rw, rh, false);
    sizeComposer(rw, rh, 1);
    sized = true;
    let blob, ext;
    if (enc) {
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) {
        if (anim.cancel) throw new Error('cancel');
        frameAt(i / fps);
        await enc.add(out, i);
        if (i % 2 === 0) {
          const pct = Math.round(((i + 1) / frames) * 100);
          const left = ((performance.now() - t0) / (i + 1)) * (frames - i - 1) / 1000;
          note.textContent = `輸出影片中… ${pct}%（第 ${i + 1} / ${frames} 格，約剩 ${Math.ceil(left)} 秒）`;
          syncVideoUI(i / frames);
          await new Promise((r) => setTimeout(r, 0)); // 讓畫面更新進度
        }
      }
      note.textContent = '封裝 MP4…';
      blob = await enc.finish();
      ext = 'mp4';
    } else {
      const rec = realtimeRecorder(out, fps, w, h);
      if (!rec) throw new Error('這個瀏覽器不支援影片輸出，請改用最新版 Chrome、Edge 或 Safari');
      note.textContent = '這個瀏覽器不支援逐格編碼，改為即時錄影（電腦較慢時可能掉格）…';
      const stream = out.captureStream(fps);
      const mr = new MediaRecorder(stream, { mimeType: rec.mime, videoBitsPerSecond: rec.bitrate });
      const chunks = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const stopped = new Promise((r) => { mr.onstop = r; });
      mr.start();
      await new Promise((resolve) => {
        const t0 = performance.now();
        const step = (now) => {
          const sec = (now - t0) / 1000;
          if (sec >= a.dur || anim.cancel) { resolve(); return; }
          frameAt(sec);
          syncVideoUI(sec / a.dur);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      mr.stop();
      await stopped;
      if (anim.cancel) throw new Error('cancel');
      blob = new Blob(chunks, { type: rec.mime });
      ext = rec.ext;
    }
    const url = URL.createObjectURL(blob);
    download(`proofroom-${state.product}-${v.anim}-${w}x${h}.${ext}`, url);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    note.textContent = `已輸出 ${w} × ${h}、${fps} fps、${a.dur.toFixed(1)} 秒（${(blob.size / 1048576).toFixed(1)} MB）。`;
  } catch (e) {
    if (e.message === 'cancel') note.textContent = '已取消輸出。';
    else { console.error(e); note.textContent = '影片輸出失敗：' + (e.message || e); }
  } finally {
    enc?.close();
    if (sized) {
      renderer.setPixelRatio(pr);
      renderer.setSize(size.x, size.y, false);
      sizeComposer(size.x, size.y, pr);
    }
    if (fr) { camera.clearViewOffset(); camera.updateProjectionMatrix(); }
    anim.exporting = false;
    stopAnim();
    if (exportQuality) { exportQuality = 0; texturesUI(); }
    btn.textContent = label;
    syncVideoUI();
  }
}

function bindVideo() {
  const v = state.video;
  // 改動畫設定：重新建立時間軸（播放中就從頭重播）
  // same：同一個動畫只改設定，連遠近也沿用；換了動畫就只沿用角度，放不進畫面時才退遠
  const restart = (same) => { const playing = anim.playing; if (anim.active) { const user = stopAnim(); if (playing) { startAnim(same && user); playAnim(0); } } syncVideoUI(); };
  $('#vd-anim').addEventListener('change', (e) => { v.anim = v.want = e.target.value; updateVideoNote(); restart(false); });
  $('#vd-cam').value = v.cam;
  $('#vd-cam').addEventListener('change', (e) => { v.cam = e.target.value; restart(true); });
  $('#vd-speed').value = String(v.speed);
  $('#vd-speed').addEventListener('change', (e) => { v.speed = +e.target.value; restart(true); });
  $('#vd-fps').value = String(v.fps);
  $('#vd-fps').addEventListener('change', (e) => { v.fps = +e.target.value; });
  $('#vd-loop').checked = v.loop;
  $('#vd-loop').addEventListener('change', (e) => { v.loop = e.target.checked; restart(true); });
  $('#vd-fit').checked = v.fit;
  $('#vd-fit').addEventListener('change', (e) => { v.fit = e.target.checked; restart(false); });
  $('#vd-play').addEventListener('click', () => {
    if (anim.playing) { anim.playing = false; syncVideoUI(+$('#vd-time').value); return; }
    playAnim(anim.active ? +$('#vd-time').value : 0);
  });
  $('#vd-stop').addEventListener('click', () => stopAnim());
  $('#vd-time').addEventListener('input', (e) => {
    const k = +e.target.value; // 先讀值：startAnim 會把時間軸歸零
    if (!anim.active) startAnim();
    anim.playing = false;
    seekAnim(k);
  });
  $('#vd-dl').addEventListener('click', exportVideo);
  updateVideoNote();
}

/* ================= 迴圈 ================= */

let sweepT0 = 0;
// 輸出畫面的取景框（舞台上的 CSS 像素位置）；不在輸出畫面時為 null
let frameRect = null;
function resize() {
  const r = host.getBoundingClientRect(); // 3D 畫面的範圍（手機上按鈕列在畫面下方，不包含在內）
  let w = Math.max(1, r.width), h = Math.max(1, r.height);
  const cs = renderer.domElement.style;
  cs.width = '100%'; cs.height = '100%';
  renderer.setSize(w, h, false);
  pace.k = 1;
  if (renderer.getPixelRatio() !== PR) { renderer.setPixelRatio(PR); renderer.setSize(w, h, false); }
  sizeComposer(w, h, PR);
  // 輸出畫面（像 Blender 的相機視窗）和 3D 預覽用完全相同的投影，切換時畫面不會跳動；
  // 取景框是畫面中央的一塊（上下左右對稱留白），輸出時只算框內（見 exportImage）
  camera.clearViewOffset();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  invalidate();
  frameRect = null;
  if (state.view === 'photo') {
    const f = photoSize();
    // 上下留白對稱（取景框置中，視角才會對準框的中心）：至少要讓出下方視角列與滑桿的高度（窄螢幕時會換行變高）
    // 按鈕列蓋在畫面上時（桌機）才需要讓位；手機上按鈕列在畫面下方
    const hudR = $('#hud').getBoundingClientRect();
    const hudH = hudR.height && hudR.top < r.bottom ? r.bottom - hudR.top + 12 : 0;
    const mx = 48, my = Math.max(44, hudH);
    const s = Math.min((w - mx * 2) / f.w, (h - my * 2) / f.h);
    const fw = Math.max(1, Math.round(f.w * s)), fh = Math.max(1, Math.round(f.h * s));
    const fx = Math.round((w - fw) / 2), fy = Math.round((h - fh) / 2);
    frameRect = { x: fx, y: fy, w: fw, h: fh, W: w, H: h };
    Object.assign($('#photo-frame').style, { left: `${fx}px`, top: `${fy}px`, width: `${fw}px`, height: `${fh}px` });
    const tag = $('#frame-tag');
    tag.textContent = `${f.w} × ${f.h} px`;
    Object.assign(tag.style, { left: `${fx}px`, top: `${fy - 24}px` });
  }
  if (state.view === 'die') drawDie();
}

// 只在畫面需要更新時才重畫：閒置時不耗 GPU（手機、筆電不會一直發熱、掉格）。
// 轉動鏡頭或視角動畫時用快速算圖（不做縫隙陰影），停下來後再補一張完整品質的畫面
let renderUntil = 0, hqPending = false;
// 裝置跟不上時（轉動畫面連續低於約 28 fps），只在轉動期間降低解析度，停下來立刻恢復；跑得動的裝置不受影響
const PR = renderer.getPixelRatio();
const pace = { last: 0, slow: 0, fast: 0, k: 1 };
function setPace(k) {
  const pr = PR * k, r = host.getBoundingClientRect();
  if (Math.abs(renderer.getPixelRatio() - pr) < 0.01) return;
  renderer.setPixelRatio(pr);
  renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
  sizeComposer(Math.max(1, r.width), Math.max(1, r.height), pr);
}
function pacing(now) {
  const dt = now - pace.last;
  pace.last = now;
  if (!hqPending || dt > 3000) return; // 剛開始動，或分頁剛切回來
  if (dt > 36) { pace.fast = 0; pace.slow += dt > 150 ? 3 : 1; if (pace.slow >= 5 && pace.k > 0.5) { pace.k = dt > 150 ? 0.5 : pace.k - 0.25; pace.slow = 0; } }
  else { pace.slow = 0; if (dt < 20 && ++pace.fast >= 90 && pace.k < 1) { pace.k = Math.min(1, pace.k + 0.25); pace.fast = 0; } }
  setPace(pace.k);
  // 每張要算很久時，放開後的慣性會拖好幾秒：直接停住，馬上補上清楚的畫面
  if (dt > 120 && controls.state === -1 && !tween) { controls._sphericalDelta.set(0, 0, 0); controls._panOffset.set(0, 0, 0); }
}
const lastCam = new THREE.Matrix4();
function invalidate(ms = 300) { renderUntil = Math.max(renderUntil, performance.now() + ms); }
function loop(now) {
  requestAnimationFrame(loop);
  if (state.view === 'die' || anim.exporting) return; // 輸出影片時由輸出流程自己逐格算圖
  if (anim.playing) stepPreview(now);
  if (tween) {
    const k = clamp((now - tween.t0) / 550);
    const e = 1 - Math.pow(1 - k, 3);
    camera.position.lerpVectors(tween.from, tween.to, e);
    controls.target.lerpVectors(tween.fromT, tween.toT, e);
    if (k >= 1) tween = null;
  }
  const sw = (state.sweep ? Math.sin((now - sweepT0) / 1000 * 0.6) * 60 : 0) + anim.sweep;
  if (state.sweep) updateLight(sw);
  const orbiting = controls.update();
  // 鏡頭有沒有動（包含程式直接設定的位置）
  camera.updateMatrixWorld();
  const moved = !lastCam.equals(camera.matrixWorld);
  if (moved) lastCam.copy(camera.matrixWorld);
  const motion = !!tween || orbiting || moved;
  if (!motion && !state.sweep && !anim.playing && now > renderUntil && !hqPending) return;
  updateGlint(sw);
  updateFillRim(sw);
  // 轉動鏡頭或播放動畫時略過縫隙陰影，保持流暢；停下來後補一張完整品質
  if (motion || anim.playing) { pacing(now); renderFrame(false, true); hqPending = true; return; }
  setPace(1);
  renderFrame();
  hqPending = false;
}

// 範例圖稿用的字型：不等它載入就先用系統字型畫出畫面，字型到了再重畫範例（上傳的圖稿不受影響）
const SAMPLE_FONTS = ['500 40px "Inter Tight"', '500 40px "Noto Sans TC"'];
function refreshSampleFonts() {
  if (SAMPLE_FONTS.every((f) => document.fonts.check(f))) return;
  Promise.all(SAMPLE_FONTS.map((f) => document.fonts.load(f))).then(() => {
    if (!SAMPLE_FONTS.every((f) => document.fonts.check(f))) return; // 沒載入成功（離線等）就維持系統字型，不必重算
    if (!state.art.disc) setLabelImage(discCanvas('vinyl'));
    composeDisc();
    rasterCache.key = ''; // 範例圖稿的點陣化結果重算
    for (const v of spreadMats.values()) v.key = ''; // 歌本跨頁的範例重畫
    if (bookletOpens(dims())) rebuildGeometry(false);
    scheduleTextures();
  }).catch(() => { /* 字型載入失敗時維持系統字型 */ });
}

// 從材質室按「拿去打樣」過來：網址帶著紙、箔、上膜或加工，套用成一步可以復原的變更，再把網址清乾淨
function useMaterial() {
  const q = new URLSearchParams(location.search), pap = PAPERS.find((p) => p.id === (PAPER_ALIAS[q.get('paper')] || q.get('paper'))), foil = q.get('foil'), lam = q.get('lam'), fin = q.get('finish');
  if (!['paper', 'foil', 'lam', 'finish'].some((k) => q.has(k))) return;
  for (const k of ['paper', 'foil', 'lam', 'finish']) q.delete(k);
  try { window.history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`); } catch { /* 離線檔不能改網址 */ }
  if (!history.cur) return;
  const names = [];
  if (pap) {
    if (!papersFor(product()).includes(pap)) {
      const P = PRODUCTS.find((q) => (!PAGE_CAT || q.group === PAGE_CAT.id) && papersFor(q).includes(pap));
      if (!P) return; // 這個類別沒有這種紙
      selectProduct(P.id);
    }
    state.paper = pap.id; state.paperColor = null;
    if (!state.lamSet) state.lam = 'none';
    names.push(pap.name);
  }
  if (LAMINATIONS.some((l) => l.id === lam)) { state.lam = lam; state.lamSet = true; names.push(lamination().name); }
  if (FOILS[foil]) {
    const L = state.layers.find((x) => x.type === 'foil') || (state.layers.push(newLayer('foil')), state.layers.at(-1));
    L.params.foil = foil; L.visible = true; names.push(FOILS[foil].name);
  }
  if (FINISHES[fin] && !(TRIMS.includes(fin) && !product().trim)) {
    if (!state.layers.some((x) => x.type === fin)) state.layers.push(newLayer(fin));
    names.push(FINISHES[fin].name);
  }
  if (!names.length) return;
  syncControls(); renderPapers(); renderWhite(); renderLayers(); updateSheetInfo(); updateRail();
  if (TRIMS.includes(fin)) retrim(); else { scheduleTextures(); rebuildGeometry(false); }
  document.querySelector(`[data-step="${foil || fin ? 'sec-finish' : 'sec-paper'}"]`)?.click();
  commit();
  toast(`已套用：${names.join('、')}`, ['復原', undo]);
}

async function init() {
  loadScenePrefs();
  const P0 = product(); // 和剛選好第一個品項時相同的初始值
  Object.assign(state, { gsm: P0.gsm, open: P0.open ?? 0, disc: P0.disc ?? 0 });
  dims();
  history.base = snapshot(); // 「重新開始」回到的狀態
  const restored = await restoreLocal();
  if (restored && !PAGE_CAT) productCat = product().group;
  layout = makeLayout();
  refreshSampleFonts();
  setBackground();
  setupPageCategory();
  bindProductCat(); bindOwn(); bindDims(); bindPaper(); bindLayers(); bindScene(); bindTop(); bindPhoto(); bindVideo(); bindProject(); bindSteps();
  renderPapers();
  composeDisc();
  new ResizeObserver(resize).observe($('#stage'));
  new ResizeObserver(resize).observe(host);
  resize();
  if (restored) {
    applyWallMode(); renderProducts(); syncProductUI(); syncControls(); refreshDisc(); syncCore();
    rebuildLayout(true);
    if (!noDie()) toast('已接續上次的內容', ['重新開始', resetProject]);
  } else {
    selectProduct(state.product);
    try {
      if (!noDie() && !localStorage.getItem('proofroom-hello')) {
        const touchy = matchMedia('(pointer: coarse)').matches;
        toast(touchy ? '單指拖曳旋轉、兩指縮放。從下方的步驟開始設定' : '拖曳旋轉、滾輪縮放。把圖稿檔案拖進畫面就能套用', null, 9000);
        localStorage.setItem('proofroom-hello', '1');
      }
    } catch { /* 無法存取時不提示 */ }
  }
  updateRail();
  // 第一個畫面出來之後才開始記錄復原與自動保存
  requestAnimationFrame(() => setTimeout(() => { history.cur = savedDoc = snapshot(); syncHistory(); try { localStorage.removeItem(BOOT_KEY); } catch { /* 無法存取 */ } }, 300));
  requestAnimationFrame(loop);
  setTimeout(useMaterial, 700);
  // 第一張貼圖做好之後，在背景把其他紙材的紙紋算好（太早開始會和它搶效能）
  const warm = () => { if (texBusy) setTimeout(warm, 300); else warmDetails([...PAPERS.map((p) => p.detail), ...Object.values(TABLES).map((t) => t.detail).filter(Boolean)]); };
  setTimeout(warm, 1500);
  // 攝影棚 HDRI 在第一個畫面出來後才解碼，先用內建柔光箱顯示
  setTimeout(() => loadHDRI().then(applyEnv).catch((e) => console.warn('HDRI 載入失敗，改用內建柔光箱', e)), 50);
}

// 方便在瀏覽器主控台操作或自動化截圖
window.proofroom = { THREE, state, snapshot, scene, camera, renderer, controls, bounds, key, surfaces: () => surfaces, masks: () => lastMasks, setView: (v) => setView(v, true), selectProduct, regen: regenTextures, texWorker: () => !!texWorker };

// 顯示卡中斷（驅動程式重置、切換顯示卡、記憶體不足）：說明狀況，恢復後重算只存在顯示卡上的貼圖
renderer.domElement.addEventListener('webglcontextlost', () => window.proofroomBoot?.lost());
renderer.domElement.addEventListener('webglcontextrestored', () => {
  slateTex = null;
  setTableTexture();
  // 環境反射也只存在顯示卡上，重新產生
  envs.studio = new THREE.PMREMGenerator(renderer).fromScene(studioEnvironment(), 0.035).texture;
  envs.hdri = null;
  applyEnv();
  loadHDRI().then(applyEnv).catch(() => { /* 沿用內建柔光箱 */ });
  updateContactShadow();
  window.proofroomBoot?.restored();
  invalidate(1000);
});

init().then(() => window.proofroomBoot?.ok(), (e) => { console.error(e); window.proofroomBoot?.fail(e); });
