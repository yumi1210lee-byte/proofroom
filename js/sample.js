// 範例圖稿與範例遮罩：依展開圖自動排版，讓頁面一打開就有可看的樣品
// 遮罩一律以「白底黑圖 = 加工範圍」繪製，和實際印刷完稿的慣例相同

const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
const NAVY = '#13213a';
const CREAM = '#efe8d8';

function fitText(ctx, text, maxW, size, weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) {
    size *= maxW / w;
    ctx.font = `${weight} ${size}px ${FONT}`;
  }
  return size;
}

function moonGeom(w, h) {
  const m = Math.min(w, h);
  return { cx: w * 0.62, cy: h * 0.6, r: m * 0.21, m };
}

function drawFront(ctx, w, h, kind) {
  const { cx, cy, r, m } = moonGeom(w, h);
  const pad = m * 0.08;
  const title = () => {
    ctx.textBaseline = 'top';
    const s = fitText(ctx, 'MIDNIGHT', w - pad * 2, m * 0.13, 800);
    ctx.fillText('MIDNIGHT', pad, pad);
    fitText(ctx, 'ROUTE', w - pad * 2, s, 800);
    ctx.fillText('ROUTE', pad, pad + s * 1.02);
  };
  if (kind === 'art') {
    const g = ctx.createLinearGradient(0, 0, w * 0.3, h);
    g.addColorStop(0, '#1c2f52'); g.addColorStop(1, '#0c1526');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(150,180,230,0.28)';
    ctx.lineWidth = Math.max(1, m * 0.0025);
    for (let k = 1; k < 16; k++) { ctx.beginPath(); ctx.arc(cx, cy, r * (1 + k * 0.22), 0, Math.PI * 2); ctx.stroke(); }
    const mg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r);
    mg.addColorStop(0, '#f6f0e2'); mg.addColorStop(1, '#d9ccb0');
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = CREAM;
    title();
    ctx.textBaseline = 'alphabetic';
    const s2 = fitText(ctx, '午夜航線　LUNA HARBOR', w * 0.6, m * 0.036, 500);
    ctx.globalAlpha = 0.85;
    ctx.fillText('午夜航線　LUNA HARBOR', pad, h - pad);
    fitText(ctx, 'SR-026', w * 0.2, s2 * 0.8, 500);
    ctx.textAlign = 'right';
    ctx.fillText('SR-026', w - pad, h - pad);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  } else if (kind === 'title') {
    ctx.fillStyle = '#000';
    title();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = m * 0.008;
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.22, 0, Math.PI * 2); ctx.stroke();
  } else if (kind === 'moon') {
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'rings') {
    ctx.strokeStyle = '#000'; ctx.lineWidth = m * 0.006;
    for (let k = 2; k < 16; k += 2) { ctx.beginPath(); ctx.arc(cx, cy, r * (1 + k * 0.22), 0, Math.PI * 2); ctx.stroke(); }
  } else if (kind === 'window') {
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2); ctx.fill();
  }
}

const TRACKS = [
  ['A1', 'Harbor Lights', '4:12'], ['A2', '末班渡輪', '3:48'], ['A3', 'Low Tide Signal', '5:03'], ['A4', '潮汐表', '3:31'],
  ['B1', 'Neon Breakwater', '4:40'], ['B2', '燈塔守夜人', '4:05'], ['B3', 'Route 26', '3:57'], ['B4', 'Until Dawn', '6:18'],
];

function drawBack(ctx, w, h, kind) {
  const m = Math.min(w, h), pad = m * 0.09;
  const logo = () => {
    const cx = w - pad - m * 0.07, cy = pad + m * 0.07, r = m * 0.07;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = m * 0.007; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + r * 0.25, cy - r * 0.1, r * 0.48, 0, Math.PI * 2); ctx.fill();
  };
  if (kind === 'art') {
    ctx.fillStyle = '#e9e5db'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = NAVY; ctx.strokeStyle = NAVY;
    ctx.textBaseline = 'top';
    fitText(ctx, 'MIDNIGHT ROUTE', w * 0.6, m * 0.05, 800);
    ctx.fillText('MIDNIGHT ROUTE', pad, pad);
    const fs = m * 0.034;
    let y = pad + m * 0.13;
    for (const [n, t, d] of TRACKS) {
      ctx.font = `500 ${fs}px ${FONT}`;
      ctx.globalAlpha = 0.55; ctx.fillText(n, pad, y); ctx.globalAlpha = 1;
      ctx.fillText(t, pad + fs * 2.2, y);
      ctx.textAlign = 'right'; ctx.fillText(d, Math.min(w - pad, pad + m * 0.62), y); ctx.textAlign = 'left';
      y += fs * 1.75;
      if (n === 'A4') y += fs * 0.8;
    }
    // 條碼
    const bw = m * 0.26, bh = m * 0.1, bx = w - pad - bw, by = h - pad - bh;
    ctx.fillStyle = '#fff'; ctx.fillRect(bx - m * 0.01, by - m * 0.01, bw + m * 0.02, bh + m * 0.035);
    ctx.fillStyle = '#111';
    let s = 3;
    for (let x = 0; x < bw;) { s = (s * 9301 + 49297) % 233280; const lw = (1 + (s % 3)) * bw / 110; if (s % 2) ctx.fillRect(bx + x, by, lw, bh); x += lw + bw / 110; }
    ctx.fillStyle = NAVY;
    ctx.textBaseline = 'alphabetic';
    fitText(ctx, '℗ © 2026 Sample Records　僅供打樣示意', w - pad * 2 - bw - m * 0.04, m * 0.022, 400);
    ctx.fillText('℗ © 2026 Sample Records　僅供打樣示意', pad, h - pad);
    // 右上角的標誌不印刷，只做素壓（見 logo 遮罩）
  } else if (kind === 'logo') {
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    logo();
  }
}

function drawSpine(ctx, w, h, kind) {
  if (kind === 'art') { ctx.fillStyle = '#0f1a2e'; ctx.fillRect(0, 0, w, h); }
  if (kind !== 'art' && kind !== 'title') return;
  if (w < 6) return;
  ctx.save();
  ctx.translate(w / 2, 0);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = kind === 'art' ? CREAM : '#000';
  ctx.textBaseline = 'middle';
  const text = 'LUNA HARBOR　·　MIDNIGHT ROUTE';
  fitText(ctx, text, h * 0.7, w * 0.5, 700);
  ctx.fillText(text, h * 0.06, 0);
  ctx.restore();
}

function drawInner(ctx, w, h, kind) {
  if (kind !== 'art') return;
  const m = Math.min(w, h), pad = m * 0.1;
  ctx.fillStyle = '#d3dae5'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = NAVY;
  ctx.textBaseline = 'top';
  const fs = m * 0.028;
  ctx.font = `500 ${fs}px ${FONT}`;
  const lines = ['潮水退去的時候', '燈塔還在數著船', 'the harbor hums in blue', '我們沿著午夜的航線', '把名字留在浪上', '', 'until the dawn comes through', '末班渡輪不回頭'];
  let y = pad;
  for (const l of lines) { ctx.fillText(l, pad, y); y += fs * 1.9; if (y > h - pad) break; }
  ctx.globalAlpha = 0.12;
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  fitText(ctx, '26', w * 0.5, m * 0.4, 800);
  ctx.fillText('26', w - pad * 0.6, h - pad * 0.6);
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
}

// 歌本內頁跨頁的範例（翻頁模擬用）：整張跨頁一起畫，第 i 個跨頁 = 第 2i 與 2i+1 頁
export function spreadCanvas(i, pages, W, H, rtl = false) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const tones = [['#2a3346', '#0b111d'], ['#e9e4d8', '#d6cfbe'], ['#3b2f3a', '#150f16'], ['#d3dae5', '#aebacb']];
  const [t0, t1] = tones[(i - 1) % tones.length];
  const dark = (i - 1) % 2 === 0;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, t0); g.addColorStop(1, t1);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const m = Math.min(W, H), ink = dark ? CREAM : NAVY;
  // 每個跨頁放一個橫跨中縫或偏一側的圓環，方便看出翻到哪一頁
  const cx = W * (0.3 + ((i * 0.37) % 0.4)), cy = H * 0.5, r = m * 0.28;
  if (dark) {
    const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.9);
    glow.addColorStop(0, 'rgba(239,232,216,0.5)'); glow.addColorStop(1, 'rgba(239,232,216,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  }
  ctx.strokeStyle = 'rgba(214,176,98,0.85)'; ctx.lineWidth = m * 0.01;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  const pad = m * 0.08;
  ctx.fillStyle = ink; ctx.textBaseline = 'top';
  const fs = fitText(ctx, `${i}  Track ${i}`, W * 0.35, m * 0.06, 700);
  ctx.fillText(`${i}  Track ${i}`, pad, pad);
  ctx.font = `500 ${fs * 0.55}px ${FONT}`;
  ['潮水退去的時候，', '燈塔還在數著浪，', '我們沿著港口走回去。'].forEach((l, k) => ctx.fillText(l, pad, pad + fs * 1.8 + k * fs * 0.95));
  // 頁碼
  ctx.font = `500 ${m * 0.035}px ${FONT}`; ctx.textBaseline = 'alphabetic';
  // 右翻的跨頁：右頁是 2i、左頁是 2i+1
  ctx.textAlign = 'left'; ctx.fillText(String(rtl ? 2 * i + 1 : 2 * i), pad, H - pad * 0.6);
  ctx.textAlign = 'right'; ctx.fillText(String(rtl ? 2 * i : 2 * i + 1), W - pad, H - pad * 0.6);
  return c;
}

// blank：不印刷的面（例如內袋的內側）
// fill：紙盒的盒蓋、插舌、防塵翼等，只鋪底色
function drawFill(ctx, w, h, kind) { if (kind === 'art') { ctx.fillStyle = '#0f1a2e'; ctx.fillRect(0, 0, w, h); } }

const ROLE = { front: drawFront, back: drawBack, spine: drawSpine, inner: drawInner, fill: drawFill, blank: () => {} };

// kind: 'art' 或遮罩名稱（title / moon / rings / logo / window）
export function sampleCanvas(layout, side, kind, ppm) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(layout.W * ppm));
  c.height = Math.max(1, Math.round(layout.H * ppm));
  const ctx = c.getContext('2d');
  if (kind !== 'art') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  for (const p of layout.pieces) {
    const x = side === 'out' ? p.x : layout.W - p.x - p.w;
    const role = side === 'out' ? p.role : p.inRole || 'inner';
    const w = p.w * ppm, h = p.h * ppm;
    ctx.save();
    ctx.translate(x * ppm, p.y * ppm);
    // 裁切範圍向外多 1 px：相鄰兩片的交界若落在半個像素上，才不會兩邊都只畫一半而透出紙色細線
    ctx.beginPath(); ctx.rect(-1, -1, w + 2, h + 2); ctx.clip();
    ROLE[role](ctx, w, h, kind);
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
    ctx.fillStyle = CREAM; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = NAVY;
    ctx.beginPath(); ctx.arc(cx, cx, S * 0.46, Math.PI * 1.05, Math.PI * 1.95); ctx.lineTo(cx, cx); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = CREAM;
    ctx.font = `800 ${S * 0.07}px ${FONT}`; ctx.fillText('MIDNIGHT ROUTE', cx, S * 0.3);
    ctx.fillStyle = NAVY;
    ctx.font = `500 ${S * 0.04}px ${FONT}`;
    ctx.fillText('SIDE A　·　33⅓ RPM', cx, S * 0.64);
    ctx.fillText('LUNA HARBOR', cx, S * 0.72);
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cx, S * 0.036, 0, Math.PI * 2); ctx.fill();
  } else {
    // 光碟印刷面只畫「油墨」，透明處代表不印刷（銀底時會露出金屬銀）。畫布 2048 px = 120 mm
    const R = (mm) => (mm / 60) * cx;
    ctx.fillStyle = NAVY;
    ctx.beginPath();
    ctx.arc(cx, cx, R(57.8), Math.PI * 1.08, Math.PI * 1.92);
    ctx.arc(cx, cx, R(40), Math.PI * 1.92, Math.PI * 1.08, true);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = NAVY; ctx.lineWidth = S * 0.003;
    for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.arc(cx, cx, R(21 + k * 3), 0, Math.PI * 2); ctx.stroke(); }
    ctx.textAlign = 'center';
    ctx.fillStyle = CREAM;
    ctx.font = `800 ${S * 0.05}px ${FONT}`; ctx.fillText('MIDNIGHT ROUTE', cx, cx - R(47));
    ctx.fillStyle = NAVY;
    ctx.font = `800 ${S * 0.045}px ${FONT}`; ctx.fillText('MIDNIGHT ROUTE', cx, cx + R(44));
    ctx.font = `500 ${S * 0.026}px ${FONT}`; ctx.fillText('LUNA HARBOR　SR-026　℗ 2026', cx, cx + R(50));
  }
  return c;
}
