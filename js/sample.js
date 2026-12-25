// 範例圖稿與範例遮罩：依展開圖自動排版，讓頁面一打開就有可看的樣品
// 遮罩一律以「白底黑圖 = 加工範圍」繪製，和實際印刷完稿的慣例相同
//
// 主題：PROOFROOM 九個字母各佔一格，用方、圓、線條拼成，依版面比例排成 3×3、5×2 或 2×5；
// 其餘是大字、小字和印刷用的對位標記

const FONT = '"Inter Tight", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
const PAPER = '#f4f3ef', INK = '#16161a', RED = '#ff4b26', BLUE = '#2f58f5', LILAC = '#bdb7fb', GREEN = '#0aa06a';
const CAP = 0.73; // 大寫字母高（字級的倍數），用來對齊上緣

// 一行字，y 是基線；max：超過這個寬度就縮小。回傳實際字級
function text(ctx, str, x, y, size, { weight = 500, align = 'left', max = Infinity } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  const w = ctx.measureText(str).width;
  if (w > max) { size *= max / w; ctx.font = `${weight} ${size}px ${FONT}`; }
  ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
  ctx.textAlign = 'left';
  return size;
}
const lines = (ctx, arr, x, y, size, opt) => arr.forEach((l, k) => text(ctx, l, x, y + size * CAP + k * size * 1.28, size, opt));

// 圖稿與遮罩共用同一組圖形：畫圖稿時用顏色；畫遮罩時，標記相同的圖形塗黑，其他塗白（蓋在上面的就會挖空）
const pen = (ctx, kind) => (color, path, tag) => {
  ctx.fillStyle = kind === 'art' ? color : tag === kind ? '#000' : '#fff';
  ctx.beginPath(); path(ctx); ctx.fill('evenodd');
};
const disc = (c, x, y, r) => { c.moveTo(x + r, y); c.arc(x, y, r, 0, Math.PI * 2); };
const poly = (c, ...q) => { q.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
const wedge = (c, x, y, r, a, b) => { c.moveTo(x, y); c.arc(x, y, r, a * Math.PI * 2, b * Math.PI * 2); c.closePath(); };

// 每個字母都畫在 1×1 的格子裡。f(顏色, 路徑, 加工標記)
const bowl = (c) => { c.moveTo(0, 0); c.lineTo(0.68, 0); c.arc(0.68, 0.32, 0.32, -Math.PI / 2, Math.PI / 2); c.lineTo(0.4, 0.64); };
const TILES = {
  P: { bg: BLUE, draw(f) { f(INK, (c) => { bowl(c); c.lineTo(0.4, 1); c.lineTo(0, 1); c.closePath(); disc(c, 0.66, 0.32, 0.12); }, 'moon'); } },
  R: { bg: PAPER, draw(f) {
    // 上半是整塊的，右腳是四分之一圓
    f(RED, (c) => { bowl(c); c.lineTo(0.4, 1); c.lineTo(0, 1); c.closePath(); disc(c, 0.66, 0.32, 0.12); });
    f(INK, (c) => { c.moveTo(0.4, 1); c.lineTo(0.4, 0.64); c.lineTo(0.64, 0.64); c.arc(0.64, 1, 0.36, -Math.PI / 2, 0); c.closePath(); });
  } },
  O: { bg: LILAC, draw(f) { // 對位標記
    f(PAPER, (c) => disc(c, 0.5, 0.5, 0.5));
    f(INK, (c) => { wedge(c, 0.5, 0.5, 0.5, 0, 0.25); wedge(c, 0.5, 0.5, 0.5, 0.5, 0.75); }, 'moon');
    f(RED, (c) => disc(c, 0.5, 0.5, 0.17), 'window');
  } },
  O2: { bg: PAPER, draw(f) { // 放射線
    const n = 36;
    f(INK, (c) => { for (let k = 0; k < n; k++) wedge(c, 0.5, 0.5, 0.5, k / n, (k + 0.5) / n); }, 'rings');
  } },
  F: { bg: RED, draw(f) { // 由粗到細的橫線
    const n = 10;
    f(INK, (c) => { for (let k = 0; k < n; k++) { const y = k / n, w = k < 3 ? 1 : k === 5 || k === 6 ? 0.8 : 0.4; c.rect(0, y, w, (1 / n) * (0.92 - k * 0.085)); } });
  } },
  R2: { bg: GREEN, draw(f) { // 棋盤格
    const n = 8, on = ['11111100', '11111111', '11100111', '11100111', '11111111', '11111100', '11101110', '11100111'];
    f(PAPER, (c) => { on.forEach((row, y) => [...row].forEach((v, x) => { if (v === '1') c.rect(x / n, y / n, 1 / n, 1 / n); })); });
    f(INK, (c) => { on.forEach((row, y) => [...row].forEach((v, x) => { if (v === '1' && (x + y) % 2 === 0) c.rect(x / n, y / n, 1 / n, 1 / n); })); });
  } },
  O3: { bg: INK, draw(f) { // 同心圓，預設燙箔
    f(LILAC, (c) => { for (let k = 0; k < 7; k++) { disc(c, 0.5, 0.5, 0.47 - k * 0.06); disc(c, 0.5, 0.5, 0.47 - k * 0.06 - 0.028); } }, 'title');
  } },
  O4: { bg: PAPER, draw(f, solo) { // 左右兩色的圓環
    f(BLUE, (c) => disc(c, 0.5, 0.5, 0.5), solo && 'logo');
    f(RED, (c) => { c.arc(0.5, 0.5, 0.5, -Math.PI / 2, Math.PI / 2); c.closePath(); }, solo && 'logo');
    f(INK, (c) => disc(c, 0.5, 0.5, 0.2));
    f(PAPER, (c) => { c.arc(0.5, 0.5, 0.2, -Math.PI / 2, Math.PI / 2); c.closePath(); });
  } },
  M: { bg: LILAC, draw(f) { f(INK, (c) => { poly(c, [0, 0], [0.5, 0.5], [1, 0], [1, 1], [0, 1]); poly(c, [0.3, 1], [0.3, 0.72], [0.5, 0.92], [0.7, 0.72], [0.7, 1]); }, 'moon'); } },
  X: { bg: PAPER, draw(f) { [INK, RED, BLUE, GREEN, LILAC].forEach((q, k) => f(q, (c) => c.rect(k / 5, 0, 1 / 5, 1))); } }, // 色條
};
const WORD = ['P', 'R', 'O', 'O2', 'F', 'R2', 'O3', 'O4', 'M', 'X'];
function tile(ctx, id, x, y, u, kind, solo) {
  const t = TILES[id], f = pen(ctx, kind);
  ctx.save();
  // 底色四邊多鋪 0.5 px，格子之間才不會露出細縫
  f(t.bg, (c) => c.rect(x - 0.5, y - 0.5, u + 1, u + 1));
  ctx.beginPath(); ctx.rect(x, y, u, u); ctx.clip();
  ctx.translate(x, y); ctx.scale(u, u);
  t.draw(f, solo);
  ctx.restore();
}

// 對位標記：圓、十字與對角塗滿的兩格
function register(ctx, x, y, r) {
  ctx.beginPath(); wedge(ctx, x, y, r, 0, 0.25); wedge(ctx, x, y, r, 0.5, 0.75); ctx.fill();
  ctx.lineWidth = r * 0.09; ctx.beginPath(); disc(ctx, x, y, r * 0.955); ctx.stroke();
}

// 選最能填滿版面的排法；上方至少留 20% 的短邊放字
function gridFor(w, h) {
  const m = Math.min(w, h);
  return [[3, 3], [5, 2], [2, 5]].map(([c, r]) => { const u = Math.min(w / c, (h - m * 0.2) / r); return { c, r, u, fill: c * r * u * u }; })
    .sort((a, b) => b.fill - a.fill)[0];
}

// 圓形、橢圓形的卡片：上半是一層層的半圓，下半是置中的字，四周不放東西（會被裁掉）
function drawFrontOval(ctx, w, h, kind, bare) {
  const f = pen(ctx, kind), cx = w / 2, y0 = h * 0.56, m = Math.min(w, h);
  if (kind === 'art' && !bare) ground(ctx, PAPER, w, h);
  const half = (s) => (c) => { c.ellipse(cx, y0, (w / 2) * s, (h / 2) * s, 0, Math.PI, Math.PI * 2); c.closePath(); };
  f(BLUE, (c) => c.rect(-1, -1, w + 2, y0 + 1));
  f(RED, half(0.9));
  f(INK, half(0.74), 'moon');
  f(PAPER, (c) => { for (let k = 0; k < 5; k++) for (const s of [0.71 - k * 0.036, 0.692 - k * 0.036]) { c.moveTo(cx - (w / 2) * s, y0); c.ellipse(cx, y0, (w / 2) * s, (h / 2) * s, 0, Math.PI, Math.PI * 2); c.closePath(); } }, 'rings');
  f(LILAC, half(0.52), 'title');
  f(GREEN, half(0.34));
  f(INK, half(0.17), kind === 'window' ? 'window' : 'logo');
  if (kind !== 'art') return;
  ctx.fillStyle = INK;
  const s = text(ctx, 'Proofroom', cx, y0 + h * 0.075 + m * 0.15 * CAP, m * 0.15, { align: 'center', max: w * 0.68 }), fs = m * 0.036;
  text(ctx, 'Paper, print and finishing', cx, y0 + h * 0.075 + s * CAP + h * 0.075, fs, { align: 'center', max: w * 0.6 });
  text(ctx, '紙張、印刷與加工', cx, y0 + h * 0.075 + s * CAP + h * 0.075 + fs * 1.5, fs, { align: 'center' });
}

function drawFront(ctx, w, h, kind, { solo, bare, oval }) {
  if (oval) return drawFrontOval(ctx, w, h, kind, bare);
  const m = Math.min(w, h), pad = m * 0.055, { c, r, u } = gridFor(w, h);
  const top = h - r * u, side = w - c * u;
  if (kind === 'art' && !bare) { ctx.fillStyle = PAPER; ctx.fillRect(0, 0, w, h); }
  for (let k = 0; k < c * r; k++) tile(ctx, WORD[k], (k % c) * u, top + Math.floor(k / c) * u, u, kind, solo);
  if (kind !== 'art') return;
  ctx.fillStyle = ctx.strokeStyle = INK;
  const fs = m * 0.034, mark = m * 0.024;
  if (top > m * 0.33) { // 上方夠高：標題撐滿寬度，小字排在標題下方
    const max = w - pad * 2, big = Math.min((top - pad * 2 - fs * 4) / CAP, m * 0.24);
    ctx.font = `500 ${big}px ${FONT}`;
    const s = Math.min(big, (big * max) / ctx.measureText('Proofroom').width);
    text(ctx, 'Proofroom', pad - s * 0.05, pad + s * CAP, s);
    const y = top - pad - fs * (CAP + 1.28);
    lines(ctx, ['Paper, print', 'and finishing'], pad, y, fs);
    lines(ctx, ['紙張、印刷', '與加工'], w * 0.42, y, fs);
    register(ctx, w - pad - mark, top - pad - mark, mark);
  } else {
    text(ctx, 'Proofroom', pad - m * 0.006, pad + m * 0.13 * CAP, m * 0.13, { max: w * 0.55 });
    if (side < m * 0.12) { // 橫式：小字放右上
      lines(ctx, ['紙張、印刷', '與加工'], w - pad, pad, fs, { align: 'right' });
      if (w > h * 1.3) lines(ctx, ['Paper, print', 'and finishing'], w * 0.6, pad, fs);
    } else { // 右側有一欄：小字轉直
      register(ctx, w - pad - mark, pad + mark, mark);
      ctx.save(); ctx.translate(w - pad, top); ctx.rotate(Math.PI / 2);
      const v = Math.min(side * 0.27, m * 0.06);
      text(ctx, 'Paper, print and finishing', 0, v * 0.12, v, { max: r * u - pad });
      text(ctx, '紙張、印刷與加工', 0, v * 1.45, v, { max: r * u - pad });
      ctx.restore();
    }
  }
}

const TRACKS = [['First Pull', '4:12'], ['套準', '3:48'], ['Halftone', '5:03'], ['留白', '3:31'], ['Dry Down', '4:40'], ['Last Sheet', '6:18']];

// 背面：整面單色，中間一個只壓凸、不印刷的對位標記
function drawBack(ctx, w, h, kind, { group, oval }) {
  const m = Math.min(w, h), pad = m * 0.055, album = group === 'album';
  if (kind === 'logo') {
    ctx.fillStyle = '#000';
    const R = m * (album ? 0.2 : 0.27), x = album ? w - pad - R : w / 2, y = album ? pad + R : h / 2;
    ctx.beginPath(); wedge(ctx, x, y, R, 0, 0.25); wedge(ctx, x, y, R, 0.5, 0.75); ctx.fill();
    ctx.beginPath(); disc(ctx, x, y, R); disc(ctx, x, y, R * 0.88); ctx.fill('evenodd');
    return;
  }
  if (kind !== 'art') return;
  ctx.fillStyle = RED; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ctx.strokeStyle = INK;
  const fs = m * 0.034;
  if (oval) { text(ctx, 'Proofroom', w / 2, h * 0.17, m * 0.06, { align: 'center' }); text(ctx, '僅供打樣示意', w / 2, h * 0.86, fs, { align: 'center' }); return; }
  text(ctx, 'Proofroom', pad, pad + m * 0.06 * CAP, m * 0.06);
  if (album) {
    const y = h - pad - fs * 1.7 * (TRACKS.length - 1);
    TRACKS.forEach(([t, len], k) => { text(ctx, t, pad, y + k * fs * 1.7, fs); text(ctx, len, pad + m * 0.42, y + k * fs * 1.7, fs, { align: 'right' }); });
  } else text(ctx, '僅供打樣示意', pad, h - pad, fs, { max: w * 0.5 });
  if (group === 'print') { const q = m * 0.024; register(ctx, w - pad - q, h - pad - q, q); return; }
  // 條碼
  const bw = m * 0.18, bh = m * 0.075, g = m * 0.014, bx = w - pad - bw - g, by = h - pad - bh - g;
  ctx.fillStyle = PAPER; ctx.fillRect(bx - g, by - g, bw + g * 2, bh + g * 2);
  ctx.fillStyle = INK;
  let s = 3;
  for (let x = 0; x < bw;) { s = (s * 9301 + 49297) % 233280; const lw = ((1 + (s % 3)) * bw) / 110; if (s % 2) ctx.fillRect(bx + x, by, Math.min(lw, bw - x), bh); x += lw + bw / 110; }
}

function drawSpine(ctx, w, h, kind) {
  if (kind === 'art') { ctx.fillStyle = INK; ctx.fillRect(0, 0, w, h); }
  if ((kind !== 'art' && kind !== 'title') || w < 6) return;
  ctx.save();
  ctx.translate(w / 2, 0);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = kind === 'art' ? PAPER : '#000';
  const pad = Math.min(h * 0.06, w * 3), size = Math.min(w * 0.52, h * 0.11), y = (size * CAP) / 2;
  text(ctx, 'Proofroom', pad, y, size, { max: h * 0.6 });
  if (kind === 'art' && w < h * 0.12) text(ctx, 'PR 026', h - pad, y, size, { align: 'right', max: h * 0.25 });
  ctx.restore();
}

// 內側：一面是字，另一面是放大的字母
function drawInner(ctx, w, h, kind, { turn, bare }) {
  if (kind !== 'art') return;
  const m = Math.min(w, h), pad = m * 0.055;
  if (turn % 2) {
    if (!bare) { ctx.fillStyle = TILES.O2.bg; ctx.fillRect(0, 0, w, h); }
    tile(ctx, 'O2', (w - m) / 2 + pad, (h - m) / 2 + pad, m - pad * 2, 'art');
    return;
  }
  ctx.fillStyle = LILAC; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ctx.strokeStyle = INK;
  const fs = m * 0.075;
  lines(ctx, ['Print it.', 'Hold it.', 'Change it.'], pad, pad, fs, { max: w - pad * 2 });
  text(ctx, '印出來，拿在手上，再改一次。', pad, h - pad, m * 0.034, { max: w - pad * 2 });
}

// 歌本內頁跨頁的範例（翻頁模擬用）：整張跨頁一起畫，第 i 個跨頁 = 第 2i 與 2i+1 頁。左右各一個滿版字母
export function spreadCanvas(i, pages, W, H, rtl = false) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d'), m = Math.min(W / 2, H), pad = m * 0.055, u = m * 0.72, fs = m * 0.034;
  // 右翻的跨頁：右頁是 2i、左頁是 2i+1
  [0, 1].forEach((k) => {
    const second = rtl ? 1 - k : k, id = WORD[(2 * (i - 1) + second) % 9], x = (k * W) / 2;
    const dark = TILES[id].bg === INK;
    ctx.fillStyle = TILES[id].bg; ctx.fillRect(x, 0, W / 2, H);
    tile(ctx, id, x + (W / 2 - u) / 2, (H - u) / 2, u, 'art');
    ctx.fillStyle = dark ? PAPER : INK;
    text(ctx, String(2 * i + second), k ? W - pad : pad, H - pad, fs, { align: k ? 'right' : 'left' });
    if (!k) text(ctx, TRACKS[(i - 1) % TRACKS.length][0], pad, pad + fs * CAP, fs);
  });
  return c;
}

// blank：不印刷的面（例如內袋的內側）
// plain：只鋪內側底色（例如寶麗盒背卡內側，大半會被歌本和托盤擋住）
function drawPlain(ctx, w, h, kind) { if (kind === 'art') { ctx.fillStyle = LILAC; ctx.fillRect(0, 0, w, h); } }
// fill：紙盒的盒蓋、插舌、防塵翼等，只鋪底色
function drawFill(ctx, w, h, kind) { if (kind === 'art') { ctx.fillStyle = BLUE; ctx.fillRect(0, 0, w, h); } }

// side：扣底盒兩側的底翼，延續側面的底色，看得出四片怎麼互扣
function drawSide(ctx, w, h, kind) { if (kind === 'art') { ctx.fillStyle = INK; ctx.fillRect(0, 0, w, h); } }

// page：折頁的內頁與折入頁。單數頁是大頁碼加一行字，雙數頁是滿版字母，相鄰的頁顏色不同
const PAGE_TILES = ['O2', 'R2', 'O3', 'P', 'M', 'F', 'O', 'O4'], PAGE_BG = [LILAC, PAPER, RED, PAPER, GREEN, LILAC, PAPER, BLUE];
const PAGE_TEXT = [['Print it.', '印出來。'], ['Fold it.', '折起來。'], ['Open it.', '再打開。'], ['Hold it.', '拿在手上。'], ['Read it.', '讀一遍。'], ['Check it.', '對一次色。'], ['Change it.', '再改一次。'], ['Pass it on.', '傳給下一位。']];
function drawPage(ctx, w, h, kind, { n = 0, bare }) {
  if (kind !== 'art') return;
  const ground = (q) => { if (bare && q === PAPER) return; ctx.fillStyle = q; ctx.fillRect(0, 0, w, h); };
  const m = Math.min(w, h), pad = m * 0.055, i = (n >> 1) % PAGE_TILES.length, fs = m * 0.05;
  if (n % 2) {
    const id = PAGE_TILES[i], u = m - pad * 2;
    ground(TILES[id].bg);
    tile(ctx, id, (w - u) / 2, h - u - pad, u, 'art');
    ctx.fillStyle = TILES[id].bg === INK ? PAPER : INK;
  } else {
    ground(PAGE_BG[i]);
    ctx.fillStyle = INK;
    lines(ctx, PAGE_TEXT[i], pad, h - pad - fs * 2.2, fs, { max: w - pad * 2 });
  }
  if (h > w * 1.2 || !(n % 2)) text(ctx, String(n + 1).padStart(2, '0'), pad - m * 0.008, pad + m * (n % 2 ? 0.08 : 0.3) * CAP, m * (n % 2 ? 0.08 : 0.3));
}

/* ---------- 信封與紅包袋 ---------- */

const CRIMSON = '#c8141c', GOLD = '#f0c58c', NAVY = '#1f2f6f';
const ground = (ctx, color, w, h) => { ctx.fillStyle = color; ctx.fillRect(-2, -2, w + 4, h + 4); };
// 信封正面：左上寄件人、右上郵票，收件人是三條細線
function drawMailFront(ctx, w, h, kind, { bare }) {
  const m = Math.min(w, h), pad = m * 0.08, f = pen(ctx, kind), tall = h > w * 1.15, su = m * (tall ? 0.24 : 0.2), sx = w - pad - su, r = su / 26;
  if (kind === 'art') {
    if (!bare) ground(ctx, PAPER, w, h);
    ctx.fillStyle = INK;
    text(ctx, 'Proofroom', pad, pad + m * 0.05 * CAP, m * 0.05);
    text(ctx, '打樣室', pad, pad + m * 0.05 * CAP + m * 0.045, m * 0.03);
    const x = tall ? pad : w * 0.42, y = h * (tall ? 0.62 : 0.6), lw = w - pad - x;
    text(ctx, 'To', x, y - m * 0.045, m * 0.034);
    for (let i = 0; i < 3; i++) ctx.fillRect(x, y + i * m * 0.085, lw * (i === 2 ? 0.6 : 1), Math.max(1, m * 0.0022));
  }
  // 郵票：齒孔邊
  const n = 11, g = su / n;
  f(kind === 'art' ? '#fffefb' : '#fff', (c) => { c.rect(sx, pad, su, su); for (let i = 0; i <= n; i++) for (const [a, b] of [[i * g, 0], [i * g, su], [0, i * g], [su, i * g]]) disc(c, sx + a, pad + b, r); });
  if (kind === 'art') { ctx.save(); ctx.globalAlpha = 0.22; ctx.lineWidth = Math.max(0.5, m * 0.0012); ctx.strokeStyle = INK; ctx.strokeRect(sx + r, pad + r, su - 2 * r, su - 2 * r); ctx.restore(); }
  tile(ctx, 'O3', sx + r * 2.4, pad + r * 2.4, su - r * 4.8, kind);
}
// 封口蓋（折好的方向，尖端朝下）：靠近尖端一個對位標記，當作封緘
function drawMailFlap(ctx, w, h, kind, { bare }) {
  if (kind === 'art' && !bare) ground(ctx, PAPER, w, h);
  const r = Math.min(h * 0.24, w * 0.055), y = h - r - Math.max(r * 0.75, h * 0.17), x = w / 2;
  pen(ctx, kind)(RED, (c) => { wedge(c, x, y, r * 0.8, 0, 0.25); wedge(c, x, y, r * 0.8, 0.5, 0.75); }, 'title');
  pen(ctx, kind)(RED, (c) => { disc(c, x, y, r); disc(c, x, y, r * 0.9); }, 'title');
}
function drawMailFill(ctx, w, h, kind, { bare }) { if (kind === 'art' && !bare) ground(ctx, PAPER, w, h); }
// 內襯：從開口往外散開的放射線
function drawLiner(ctx, w, h, kind) {
  if (kind !== 'art') return;
  ground(ctx, NAVY, w, h);
  ctx.fillStyle = LILAC;
  const n = 64, x = w / 2, y = h * 0.62, R = Math.hypot(w, h);
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) wedge(ctx, x, y, R, i / n, (i + 0.42) / n);
  ctx.fill();
  ctx.fillStyle = NAVY; ctx.beginPath(); disc(ctx, x, y, h * 0.12); ctx.fill();
}

// 錢紋：圓與圓相疊，留下四片葉形
function coins(c, x0, y0, cols, rows, u) {
  const leaf = (x, y, a) => { const [dx, dy] = a ? [1, 0] : [0, 1], b = u * 0.27, e = 0.06; c.moveTo(x + dx * u * e, y + dy * u * e); c.quadraticCurveTo(x + dx * u / 2 + dy * b, y + dy * u / 2 + dx * b, x + dx * u * (1 - e), y + dy * u * (1 - e)); c.quadraticCurveTo(x + dx * u / 2 - dy * b, y + dy * u / 2 - dx * b, x + dx * u * e, y + dy * u * e); };
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { if (i < cols) leaf(x0 + i * u, y0 + j * u, 1); if (j < rows) leaf(x0 + i * u, y0 + j * u, 0); }
}
// 紅包正面：滿版的錢紋，中間一個圓放「吉」字，字用方塊拼成
function drawRedFront(ctx, w, h, kind, { bare }) {
  const m = Math.min(w, h), f = pen(ctx, kind), wide = w > h * 1.15;
  if (kind === 'art' && !bare) ground(ctx, CRIMSON, w, h);
  const cols = wide ? Math.max(4, Math.round((w / h) * 4)) : 4, u = w / cols, r = wide ? h * 0.3 : m * 0.34;
  const y0 = wide ? 0 : h * 0.42, n = Math.ceil((h - y0) / u) + 1, x = w / 2, y = wide ? h / 2 : h * 0.42;
  // 紅包專用紙本身有花紋，只燙一個主圖和一行小字，四邊留白（現成紅包袋燙金要離邊約 18 mm）
  if (bare) { if (!wide && (kind === 'art' || kind === 'title')) { ctx.fillStyle = kind === 'art' ? GOLD : '#000'; text(ctx, 'Proofroom 打樣室', x, h * 0.83, m * 0.066, { align: 'center', weight: 600 }); } }
  else {
  // 直式：錢紋只在下半；圓壓在交界，周圍空一圈
  ctx.save();
  ctx.beginPath(); ctx.rect(-2, -2, w + 4, h + 4); disc(ctx, x, y, r * 1.12); ctx.clip('evenodd');
  ctx.beginPath(); ctx.rect(-2, y0, w + 4, h - y0 + 2); ctx.clip();
  f(GOLD, (c) => coins(c, 0, wide ? (h - Math.floor(h / u) * u) / 2 - u : y0, cols, n + 1, u), 'title');
  ctx.restore();
  }
  f(GOLD, (c) => { disc(c, x, y, r); disc(c, x, y, r * 0.95); }, 'title');
  // 吉：士＋口
  const q = r * 1.02, X = (a) => x + (a - 0.5) * q, Y = (b) => y + (b - 0.5) * q, bar = (c, a, b, ww, hh) => c.rect(X(a), Y(b), ww * q, hh * q), s = 0.085;
  f(GOLD, (c) => { bar(c, 0.04, 0.16, 0.92, s); bar(c, 0.5 - s / 2, 0, s, 0.16); bar(c, 0.5 - s / 2, 0.16 + s, s, 0.2); bar(c, 0.17, 0.445, 0.66, s); }, 'title');
  f(GOLD, (c) => { bar(c, 0.13, 0.65, 0.74, 0.35); bar(c, 0.13 + s, 0.65 + s, 0.74 - 2 * s, 0.35 - 2 * s); }, 'title');
}
// bare：紙本身就是紅的，不印底色
function drawRedFill(ctx, w, h, kind, { bare }) { if (kind === 'art' && !bare) ground(ctx, CRIMSON, w, h); }
function drawRedFlap(ctx, w, h, kind, o) {
  drawRedFill(ctx, w, h, kind, o);
  if (o.bare || h < w * 0.3) return; // 現成紅包只燙正面；短蓋只有底色
  const r = Math.min(h, w) * 0.13;
  pen(ctx, kind)(GOLD, (c) => { const y = h * 0.52; disc(c, w / 2, y, r); disc(c, w / 2, y, r * 0.86); c.rect(w / 2 - r * 0.32, y - r * 0.32, r * 0.64, r * 0.64); }, 'title');
}
function drawRedBack(ctx, w, h, kind, o) {
  drawRedFill(ctx, w, h, kind, o);
  if (o.bare) return;
  const m = Math.min(w, h);
  if (kind === 'art') { ctx.fillStyle = GOLD; text(ctx, 'Proofroom 打樣室', w / 2, h - m * (w > h ? 0.13 : 0.3), m * 0.055, { align: 'center' }); }
}

const ROLE = { mailFront: drawMailFront, mailFlap: drawMailFlap, mailFill: drawMailFill, mailBack: drawMailFill, liner: drawLiner, redFront: drawRedFront, redFlap: drawRedFlap, redFill: drawRedFill, redBack: drawRedBack, page: drawPage, front: drawFront, back: drawBack, spine: drawSpine, inner: drawInner, fill: drawFill, side: drawSide, plain: drawPlain, blank: () => {} };

// kind: 'art' 或遮罩名稱（title / moon / rings / logo / window）；group：品項分類（album / print / box），決定背面放什麼
// bare：印在牛皮、黑卡或銀箔上時，留白的底不印刷，露出紙的本色
export function sampleCanvas(layout, side, kind, ppm, group = 'print', bare = false) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(layout.W * ppm));
  c.height = Math.max(1, Math.round(layout.H * ppm));
  const ctx = c.getContext('2d');
  if (kind !== 'art') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  const roleOf = (p) => (side === 'out' ? p.role : p.inRole || 'inner');
  const plan = layout.sample || layout.pieces; // 自訂刀模另外安排範例圖案的位置
  const solo = !plan.some((p) => roleOf(p) === 'back');
  let inners = 0;
  for (const p of plan) {
    const x = side === 'out' ? p.x : layout.W - p.x - p.w;
    const role = roleOf(p), turn = role === 'inner' ? inners++ : 0;
    const w = p.w * ppm, h = p.h * ppm;
    ctx.save();
    ctx.translate(x * ppm, p.y * ppm);
    // 裁切範圍向外多 1 px：相鄰兩片的交界若落在半個像素上，才不會兩邊都只畫一半而透出紙色細線
    ctx.beginPath(); ctx.rect(-1, -1, w + 2, h + 2); ctx.clip();
    // part：這一片只是整張圖的一部分（開門折的兩扇門合成一張封面、十字折攤開的海報）；rot：折起來會倒過來的頁
    const part = side === 'out' ? p.part : p.inPart, n = side === 'out' ? p.n : p.inN;
    if (side === 'out' && p.rot) { ctx.translate(w, h); ctx.rotate(Math.PI); }
    if (part) { ctx.translate(-part.x * ppm, -part.y * ppm); ROLE[role](ctx, part.w * ppm, part.h * ppm, kind, { group, solo, turn, n, bare }); }
    else ROLE[role](ctx, w, h, kind, { group, solo, turn, n, bare, oval: p.oval });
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
    ctx.fillStyle = RED; ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = INK;
    ctx.beginPath(); wedge(ctx, cx, cx, S * 0.5, 0, 0.25); wedge(ctx, cx, cx, S * 0.5, 0.5, 0.75); ctx.fill();
    ctx.fillStyle = PAPER; ctx.beginPath(); disc(ctx, cx, cx, S * 0.3); ctx.fill();
    ctx.fillStyle = INK;
    text(ctx, 'Proofroom', cx, S * 0.38, S * 0.075, { align: 'center' });
    text(ctx, 'Side A', S * 0.36, cx + S * 0.012, S * 0.032, { align: 'center' });
    text(ctx, '33⅓ rpm', S * 0.64, cx + S * 0.012, S * 0.032, { align: 'center' });
    text(ctx, 'PR 026', cx, S * 0.67, S * 0.032, { align: 'center' });
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cx, S * 0.036, 0, Math.PI * 2); ctx.fill();
  } else {
    // 光碟印刷面只畫「油墨」，透明處代表不印刷（銀底時會露出金屬銀）。畫布 2048 px = 120 mm
    const R = (mm) => (mm / 60) * cx, n = 48;
    const ring = (color, r0, r1, a, b) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cx, R(r1), a * Math.PI * 2, b * Math.PI * 2); ctx.arc(cx, cx, R(r0), b * Math.PI * 2, a * Math.PI * 2, true); ctx.closePath(); ctx.fill(); };
    for (let k = 0; k < n; k++) ring(INK, 48, 57.8, k / n, (k + 0.5) / n);
    ring(RED, 22, 46, 0.5, 0.75);
    ctx.fillStyle = INK;
    text(ctx, 'Proofroom', cx, cx + R(35), S * 0.075, { align: 'center' });
    text(ctx, 'PR 026', cx, cx + R(42), S * 0.026, { align: 'center' });
  }
  return c;
}
