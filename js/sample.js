// 範例圖稿與範例遮罩：依展開圖自動排版，讓頁面一打開就有可看的樣品
// 遮罩一律以「白底黑圖 = 加工範圍」繪製，和實際印刷完稿的慣例相同
//
// 主題「Overprint 疊印」：兩個大小相同、稍微錯開的圓。一個和底色只差一點（上局部光才明顯），
// 一個是細線（燙金）；其餘只有小字和留白

const FONT = 'Montserrat, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
const GROUND = '#4a5650'; // 主色
const TONE = '#5b6961'; // 主色上的圓
const PAPER = '#eeefec'; // 淺色面
const PALE = '#d5dad5'; // 內側
const TITLE = 'Overprint', SUB = '疊印', NO = 'PR 026';

// 一行字。track：字距（字級的倍數）；max：超過這個寬度就縮小。y 是基線
function text(ctx, str, x, y, size, { weight = 500, track = 0, align = 'left', max = Infinity } = {}) {
  const measure = () => { ctx.font = `${weight} ${size}px ${FONT}`; return [...str].reduce((a, c) => a + ctx.measureText(c).width + track * size, -track * size); };
  let w = track ? measure() : ((ctx.font = `${weight} ${size}px ${FONT}`), ctx.measureText(str).width);
  if (w > max) { size *= max / w; w = max; ctx.font = `${weight} ${size}px ${FONT}`; }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  let cx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  if (!track) { ctx.fillText(str, cx, y); return size; }
  for (const c of str) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + track * size; }
  return size;
}
const CAP = 0.7; // 大寫字母高（字級的倍數），用來對齊上緣
const circle = (ctx, x, y, r) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); };

// 兩個圓的位置：橫式偏右、直式略低於中央；d 是圓心相距的一半
function pairGeom(w, h) {
  const m = Math.min(w, h), r = m * 0.29;
  return { m, r, d: r * 0.2, cx: w / 2 + (w - m) * 0.3, cy: h * 0.53 + (h - m) * 0.02, pad: m * 0.09 };
}
// 兩個圓填滿、重疊處留空（壓凸用）
function pairMark(ctx, x, y, r, d) { ctx.beginPath(); circle(ctx, x - d, y, r); circle(ctx, x + d, y, r); ctx.fill('evenodd'); }

function drawFront(ctx, w, h, kind, { solo }) {
  const { m, r, d, cx, cy, pad } = pairGeom(w, h);
  const gilt = () => { // 標題與細線圓：預設燙金
    text(ctx, TITLE, pad, pad + m * 0.088 * CAP, m * 0.088, { max: w - pad * 2 });
    ctx.lineWidth = m * 0.0065;
    ctx.beginPath(); circle(ctx, cx + d, cy, r); ctx.stroke();
  };
  if (kind === 'art') {
    ctx.fillStyle = GROUND; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = TONE; ctx.beginPath(); circle(ctx, cx - d, cy, r); ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = PALE;
    gilt();
    text(ctx, SUB, pad, h - pad, m * 0.034, { track: 0.12, weight: 400 });
    text(ctx, NO, w - pad, h - pad, m * 0.03, { track: 0.06, align: 'right' });
    return;
  }
  ctx.fillStyle = ctx.strokeStyle = '#000';
  if (kind === 'title') gilt();
  else if (kind === 'moon' || (kind === 'logo' && solo)) { // 沒有背面的單張：局部光的圓一起壓凸
    ctx.beginPath(); circle(ctx, cx - d, cy, r); ctx.fill();
  } else if (kind === 'rings') { // 細線圓露在外面的月牙
    ctx.beginPath(); circle(ctx, cx + d, cy, r); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); circle(ctx, cx - d, cy, r); ctx.fill();
  } else if (kind === 'window') { ctx.beginPath(); circle(ctx, cx, cy, r * 0.36); ctx.fill(); }
}

const TRACKS = [['First Pull', '4:12'], ['套準', '3:48'], ['Halftone', '5:03'], ['留白', '3:31'], ['Dry Down', '4:40'], ['Last Sheet', '6:18']];

function drawBack(ctx, w, h, kind, { group }) {
  const { m, r, d, cx, cy, pad } = pairGeom(w, h);
  const album = group === 'album';
  if (kind === 'logo') {
    // 不印刷、只壓凸的圖形：專輯放在右上角，其他品項和正面同樣大小
    ctx.fillStyle = '#000';
    if (album) { const q = m * 0.055; pairMark(ctx, w - pad - q * 1.35, pad + q, q, q * 0.35); } else pairMark(ctx, w - cx, cy, r, d);
    return;
  }
  if (kind !== 'art') return;
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = GROUND;
  text(ctx, TITLE, pad, pad + m * 0.044 * CAP, m * 0.044);
  const fs = m * 0.027;
  if (album) {
    let y = h - pad - fs * 2 * (TRACKS.length - 1);
    for (const [t, len] of TRACKS) { text(ctx, t, pad, y, fs); text(ctx, len, pad + m * 0.42, y, fs, { align: 'right', weight: 400 }); y += fs * 2; }
  } else text(ctx, '僅供打樣示意', pad, h - pad, fs, { track: 0.08, weight: 400, max: w * 0.5 });
  if (group === 'print') { text(ctx, NO, w - pad, h - pad, m * 0.03, { track: 0.06, align: 'right' }); return; }
  // 條碼
  const bw = m * 0.17, bh = m * 0.06, bx = w - pad - bw, by = h - pad - bh;
  let s = 3;
  for (let x = 0; x < bw;) { s = (s * 9301 + 49297) % 233280; const lw = ((1 + (s % 3)) * bw) / 110; if (s % 2) ctx.fillRect(bx + x, by, Math.min(lw, bw - x), bh); x += lw + bw / 110; }
}

function drawSpine(ctx, w, h, kind) {
  if (kind === 'art') { ctx.fillStyle = GROUND; ctx.fillRect(0, 0, w, h); }
  if ((kind !== 'art' && kind !== 'title') || w < 6) return;
  ctx.save();
  ctx.translate(w / 2, 0);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = kind === 'art' ? PALE : '#000';
  const pad = Math.min(h * 0.06, w * 3), size = Math.min(w * 0.46, h * 0.05), y = (size * CAP) / 2;
  text(ctx, TITLE, pad, y, size, { max: h * 0.5 });
  if (kind === 'art') text(ctx, NO, h - pad, y, size * 0.8, { track: 0.06, align: 'right', max: h * 0.25 });
  ctx.restore();
}

// 內側：一面只有一個圓，另一面是一小段字
function drawInner(ctx, w, h, kind, { turn }) {
  if (kind !== 'art') return;
  const { m, r, cx, cy, pad } = pairGeom(w, h);
  ctx.fillStyle = PALE; ctx.fillRect(0, 0, w, h);
  if (turn % 2) { ctx.fillStyle = '#cad0cb'; ctx.beginPath(); circle(ctx, cx, cy, r); ctx.fill(); return; }
  ctx.fillStyle = GROUND;
  const fs = m * 0.032;
  ['第一色還沒乾，', '第二色就來了。', '兩個圓錯開一點，', '中間多出第三種顏色。'].forEach((l, k) => text(ctx, l, pad, pad + fs + k * fs * 1.9, fs, { track: 0.04, weight: 400, max: w - pad * 2 }));
}

// 歌本內頁跨頁的範例（翻頁模擬用）：整張跨頁一起畫，第 i 個跨頁 = 第 2i 與 2i+1 頁。
// 兩個圓每翻一頁靠近一點，從分開到完全疊合，再重新開始
export function spreadCanvas(i, pages, W, H, rtl = false) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const [bg, a, b, over, ink] = [
    [GROUND, '#5c6a62', '#5c6a62', '#7b897f', PALE], [PAPER, '#dcdfda', '#dcdfda', '#b9c1ba', GROUND],
    [PALE, '#c3cac4', '#c3cac4', '#98a49b', GROUND],
  ][(i - 1) % 3];
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const m = Math.min(W, H), r = m * 0.27, pad = m * 0.08, d = r * 1.12 * (1 - ((i - 1) % 6) / 5), cx = W / 2, cy = H / 2;
  ctx.fillStyle = a; ctx.beginPath(); circle(ctx, cx - d, cy, r); ctx.fill();
  ctx.fillStyle = b; ctx.beginPath(); circle(ctx, cx + d, cy, r); ctx.fill();
  ctx.save();
  ctx.beginPath(); circle(ctx, cx - d, cy, r); ctx.clip();
  ctx.fillStyle = over; ctx.beginPath(); circle(ctx, cx + d, cy, r); ctx.fill();
  ctx.restore();
  ctx.fillStyle = ink;
  const [t] = TRACKS[(i - 1) % TRACKS.length], fs = m * 0.036;
  text(ctx, t, pad, pad + fs * CAP, fs);
  // 頁碼。右翻的跨頁：右頁是 2i、左頁是 2i+1
  text(ctx, String(rtl ? 2 * i + 1 : 2 * i), pad, H - pad, m * 0.028);
  text(ctx, String(rtl ? 2 * i : 2 * i + 1), W - pad, H - pad, m * 0.028, { align: 'right' });
  return c;
}

// blank：不印刷的面（例如內袋的內側）
// fill：紙盒的盒蓋、插舌、防塵翼等，只鋪底色
function drawFill(ctx, w, h, kind) { if (kind === 'art') { ctx.fillStyle = GROUND; ctx.fillRect(0, 0, w, h); } }

const ROLE = { front: drawFront, back: drawBack, spine: drawSpine, inner: drawInner, fill: drawFill, blank: () => {} };

// kind: 'art' 或遮罩名稱（title / moon / rings / logo / window）；group：品項分類（album / print / box），決定背面放什麼
export function sampleCanvas(layout, side, kind, ppm, group = 'print') {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(layout.W * ppm));
  c.height = Math.max(1, Math.round(layout.H * ppm));
  const ctx = c.getContext('2d');
  if (kind !== 'art') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  const roleOf = (p) => (side === 'out' ? p.role : p.inRole || 'inner');
  const solo = !layout.pieces.some((p) => roleOf(p) === 'back');
  let inners = 0;
  for (const p of layout.pieces) {
    const x = side === 'out' ? p.x : layout.W - p.x - p.w;
    const role = roleOf(p), turn = role === 'inner' ? inners++ : 0;
    const w = p.w * ppm, h = p.h * ppm;
    ctx.save();
    ctx.translate(x * ppm, p.y * ppm);
    // 裁切範圍向外多 1 px：相鄰兩片的交界若落在半個像素上，才不會兩邊都只畫一半而透出紙色細線
    ctx.beginPath(); ctx.rect(-1, -1, w + 2, h + 2); ctx.clip();
    ROLE[role](ctx, w, h, kind, { group, solo, turn });
    ctx.restore();
  }
  return c;
}

// 黑膠圓標 / 光碟印刷面（正方形，圓形區域）
export function discCanvas(kind) {
  const S = 2048, c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const cx = S / 2;
  if (kind === 'vinyl') {
    ctx.fillStyle = GROUND; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = TONE; ctx.beginPath(); circle(ctx, cx - S * 0.05, cx, S * 0.3); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = PALE; ctx.lineWidth = S * 0.003;
    ctx.beginPath(); circle(ctx, cx + S * 0.05, cx, S * 0.3); ctx.stroke();
    text(ctx, TITLE, cx, S * 0.33, S * 0.062, { align: 'center' });
    text(ctx, 'Side A', S * 0.365, cx + S * 0.012, S * 0.03, { align: 'center' });
    text(ctx, '33⅓ rpm', S * 0.635, cx + S * 0.012, S * 0.03, { align: 'center' });
    text(ctx, NO, cx, S * 0.7, S * 0.03, { align: 'center', track: 0.06 });
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cx, S * 0.036, 0, Math.PI * 2); ctx.fill();
  } else {
    // 光碟印刷面只畫「油墨」，透明處代表不印刷（銀底時會露出金屬銀）。畫布 2048 px = 120 mm
    const R = (mm) => (mm / 60) * cx;
    // 左邊一道月牙：整張的圓扣掉往右錯開的圓
    ctx.fillStyle = GROUND; ctx.beginPath(); circle(ctx, cx, cx, R(57.8)); ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath(); circle(ctx, cx + R(15), cx, R(57.8)); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    text(ctx, TITLE, cx, cx + R(37), S * 0.05, { align: 'center' });
    text(ctx, NO, cx, cx + R(45), S * 0.022, { align: 'center', track: 0.06 });
  }
  return c;
}
