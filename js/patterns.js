// 紅包專用紙的花紋：紅紙上用淡金色油墨印的紋路。整張展開圖一次畫好，跨過摺線仍然連續，也看不出重複。
// 依紅包廠商的紙樣畫：鳳花紋、楓葉紋、金絲紋、滿天星（絲絨紋與萊妮紋沒有印花，靠紙的壓紋）
import { blankCanvas, blur, clamp } from './textures.js';

const random = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const TAU = Math.PI * 2;

// 平滑的方向場：讓相鄰的羽毛順著差不多的方向，再慢慢轉向
function flow(rnd) {
  const wave = Array.from({ length: 5 }, () => { const a = rnd() * TAU, f = 0.05 + rnd() * 0.09; return [Math.cos(a) * f, Math.sin(a) * f, rnd() * TAU, 0.5 + rnd() * 0.5]; });
  return (x, y) => wave.reduce((s, [kx, ky, p, w]) => s + Math.sin(x * kx + y * ky + p) * w, 0);
}
// 錯開的格點，每格放一個（帶隨機偏移），比完全隨機均勻
function scatter(W, H, gap, rnd, fn) {
  const pts = [];
  for (let y = -gap, j = 0; y < H + gap; y += gap * 0.87, j++) for (let x = -gap + (j % 2) * gap / 2; x < W + gap; x += gap) pts.push([x + (rnd() - 0.5) * gap * 0.75, y + (rnd() - 0.5) * gap * 0.75]);
  for (let i = pts.length - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); [pts[i], pts[k]] = [pts[k], pts[i]]; }
  for (const p of pts) fn(...p);
}

// 鳳花紋（依實體紅包袋的比例，80 × 160 mm）：圓潤的長橢圓、逗號、S 形，大小差很多，擠在一起但不相疊；
// 之間像木刻的毛流，細線貼著每一朵繞過去、往尾端甩開。縫隙是帶細顆粒的珍珠光底（反光與凹凸見 textures.js 的 relief）。
// 做法：先由大到小把每一朵排進空位，記下各點離輪廓多遠、毛流往哪個方向；再把細雜訊沿著毛流拉成線，離輪廓越遠線越細。
// 花與底的交界留到最終解析度才切，邊緣才會乾淨俐落
function phoenix(out, W, H, rnd) {
  const S = 7, w = Math.ceil(W * S), h = Math.ceil(H * S), n = w * h, dir = flow(rnd), REACH = 3.2;
  const own = new Float32Array(n).fill(9), cx = new Float32Array(n), sx = new Float32Array(n); // 離最近輪廓的距離（mm，內側為負）；毛流方向（兩倍角的加權和）
  const free = (x, y) => { const i = Math.round(x * S), j = Math.round(y * S); return i < 0 || j < 0 || i >= w || j >= h ? 9 : own[j * w + i]; };
  const place = (x, y, half, r) => {
    const a = dir(x, y) * 1.6 + (rnd() - 0.5) * 1.2 + (rnd() < 0.5 ? Math.PI : 0), ca = Math.cos(a), sa = Math.sin(a), bend = half < 1 ? 0 : (rnd() - 0.5) * 0.24, ess = half < 1 ? 0 : (rnd() - 0.5) * 0.03;
    // 從長的試到短的，頭尾都不碰到別朵才放
    let L = half; const off = (u) => bend * u * u + ess * u * u * u;
    for (; L > 0; L -= 0.4) { let ok = true; for (let t = -1; t <= 1; t += 0.25) { const u = t * L, v = -off(u); if (free(x + u * ca - v * sa, y + u * sa + v * ca) < r + 0.75) { ok = false; break; } } if (ok) break; }
    if (L <= 0) { if (half > 1 || free(x, y) < r + 0.7) return; L = 0.01; }
    const side = rnd() < 0.5 ? -1 : 1, lean = 0.5 + rnd() * 0.5, swirl = half < 1 && rnd() < 0.35 ? 0.35 : 0, R = L + r + REACH;
    const x0 = Math.max(0, Math.floor((x - R) * S)), x1 = Math.min(w - 1, Math.ceil((x + R) * S)), y0 = Math.max(0, Math.floor((y - R) * S)), y1 = Math.min(h - 1, Math.ceil((y + R) * S));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const dx = i / S - x, dy = j / S - y;
      if (dx * dx + dy * dy > R * R) continue;
      const u = dx * ca + dy * sa, b = Math.max(-L, Math.min(L, u)), v = dy * ca - dx * sa + off(b), e = u - b, D = Math.sqrt(e * e + v * v), rr = r * (1 - 0.3 * clamp(b / (L + r) * 0.5 + 0.5)), d = D - rr, k = j * w + i;
      if (d > REACH) continue;
      if (d < own[k]) own[k] = d;
      const f = clamp((d + 1.1) / 1.5), slope = -(2 * bend * b + 3 * ess * b * b);
      let q = Math.atan(slope);
      if (e < 0) q += Math.atan2(e, -v) - (v < 0 ? 0 : Math.PI); // 頭端：繞著輪廓
      else if (e > 0 && swirl) q += Math.atan2(-e, v);
      q = a + q + (v * side > 0 ? 1 : 0.35) * Math.sign(v) * lean * f * clamp(1 + e / 1.5) + swirl * f;
      const wt = Math.exp(-Math.max(d, -0.5) * 1.7); cx[k] += Math.cos(2 * q) * wt; sx[k] += Math.sin(2 * q) * wt;
    }
  };
  for (const [gap, make] of [[6.4, () => [2.2 + rnd() * 2.6, 1.95 + rnd() * 0.75]], [4, () => [1.2 + rnd() * 1.8, 1.7 + rnd() * 0.8]], [2.2, () => [rnd() < 0.5 ? 0.5 : 1.8, 1.4 + rnd() * 0.7]]]) scatter(W, H, gap, rnd, (x, y) => place(x, y, ...make()));
  // 細雜訊（去掉大塊的起伏，線距才會平均，約 0.75 mm），沿毛流前後各拉 1.2 mm
  const CELL = 0.25, gw = Math.ceil(W / CELL) + 3, gh = Math.ceil(H / CELL) + 3, raw = Float32Array.from({ length: gw * gh }, () => rnd() - 0.5), low = blur(raw, gw, gh, 1.15), grid = raw.map((v, i) => v - low[i]), cell = 1 / S / CELL;
  const at = (x, y) => { const X = x * cell, Y = y * cell, I = X | 0, J = Y | 0, fx = X - I, fy = Y - J, p = J * gw + I; return (grid[p] * (1 - fx) + grid[p + 1] * fx) * (1 - fy) + (grid[p + gw] * (1 - fx) + grid[p + gw + 1] * fx) * fy; };
  const ux = new Float32Array(n), uy = new Float32Array(n);
  const sm = blur(sx, w, h, 2), cm = blur(cx, w, h, 2); // 兩股毛流交會的地方轉順，不留鋸齒
  for (let k = 0; k < n; k++) { const q = Math.atan2(sm[k], cm[k]) / 2; ux[k] = Math.cos(q); uy[k] = Math.sin(q); }
  const cv = blankCanvas(w, h);
  const c = cv.getContext('2d'), img = c.createImageData(w, h), STEP = 1.9, N = 4;
  // 沿毛流平均一次：first 取自雜訊，第二次取自第一次的結果，線才會連貫、粗細均勻
  const comb = (first) => {
    const line = new Float32Array(n), reach = first ? N : N - 1;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i; if (own[k] > 2.8 || own[k] < -1.4) continue;
      let sum = first ? first[k] : at(i, j), c = 1;
      for (const s of [1, -1]) {
        let x = i, y = j, px = ux[k] * s, py = uy[k] * s;
        for (let m = 0; m < reach; m++) {
          x += px * STEP; y += py * STEP;
          const I = Math.round(x), J = Math.round(y); if (I < 0 || J < 0 || I >= w - 1 || J >= h - 1) break;
          const p = J * w + I;
          if (first) { const X = Math.max(0, x), Y = Math.max(0, y), a = X | 0, b = Y | 0, fx = X - a, fy = Y - b, q = b * w + a; sum += (first[q] * (1 - fx) + first[q + 1] * fx) * (1 - fy) + (first[q + w] * (1 - fx) + first[q + w + 1] * fx) * fy; }
          else sum += at(Math.max(0, x), Math.max(0, y));
          c++;
          const o = ux[p] * px + uy[p] * py < 0 ? -1 : 1; px = ux[p] * o; py = uy[p] * o;
        }
      }
      line[k] = sum / c;
    }
    return line;
  };
  const line = comb(comb());
  let dev = 0, cnt = 0; for (let k = 0; k < n; k += 7) if (own[k] > -0.5 && own[k] < 1.5) { dev += line[k] * line[k]; cnt++; }
  const GAIN = 0.72 / Math.sqrt(dev / (cnt || 1)); // 不論長短，線的深淺都一致
  const soft = blur(line, w, h, 1), F = new Float32Array(n); // F：正的是花、負的是底
  for (let k = 0; k < n; k++) {
    const d = own[k];
    F[k] = d < -1 ? 1.4 : d > 2.4 ? -1.4 : (line[k] * 0.5 + soft[k] * 0.5) * GAIN + 1.2 - clamp((d + 1) / 0.75) - clamp((d + 0.2) / 2.6) * 1.05;
    img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = clamp(F[k] / 2.8 + 0.5) * 255; img.data[k * 4 + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  out.imageSmoothingQuality = 'high'; out.drawImage(cv, 0, 0, W, H);
  const ow = out.canvas.width, oh = out.canvas.height, big = out.getImageData(0, 0, ow, oh), a = big.data, f = new Uint8Array(ow * oh);
  for (let k = 0; k < f.length; k++) f[k] = a[k * 4];
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const k = y * ow + x, v = f[k] - 127.5; let g = v < 0 ? 1 : 0;
    if (v > -90 && v < 90) { // 交界只留一個像素的柔邊
      const gx = f[x < ow - 1 ? k + 1 : k] - f[x ? k - 1 : k], gy = f[y < oh - 1 ? k + ow : k] - f[y ? k - ow : k];
      g = clamp(0.5 - v / Math.max(6, Math.sqrt(gx * gx + gy * gy) * 0.6));
    }
    a[k * 4] = a[k * 4 + 1] = a[k * 4 + 2] = g * (0.8 + rnd() * 0.16) * 255;
  }
  out.putImageData(big, 0, 0);
}

const DRAW = {
  phoenix,
  // 楓葉紋：葉片前後相疊，每片由順著葉形的平行細線組成，一側亮、往另一側淡掉，像摺起的緞面
  maple(c, W, H, rnd) {
    const dir = flow(rnd), m = 44;
    c.lineCap = 'butt';
    scatter(W, H, 14, rnd, (x, y) => {
      const len = 27 + rnd() * 14, wide = 4.4 + rnd() * 2.6, s = (rnd() < 0.5 ? -1 : 1) * (5 + rnd() * 9), lit = rnd() < 0.5 ? 1 : -1, k0 = 0.32 + rnd() * 0.3;
      c.save(); c.translate(x, y); c.rotate(dir(x, y) * 2.2 + (rnd() - 0.5) * 1.6);
      const edge = (o) => { c.moveTo(-len / 2, 0); c.bezierCurveTo(-len * 0.18, o * 1.5 + s * 0.5, len * 0.12, o * 1.5 - s * 0.5, len / 2, 0); };
      c.globalAlpha = 0.85; c.fillStyle = '#000'; c.beginPath(); edge(-wide); c.bezierCurveTo(len * 0.12, wide * 1.5 - s * 0.5, -len * 0.18, wide * 1.5 + s * 0.5, -len / 2, 0); c.fill();
      // 兩端淡出，線聚在一起的地方才不會變成白尖
      const g = c.createLinearGradient(-len / 2, 0, len / 2, 0); for (const [t, o] of [[0, 0], [0.3, 0.9], [0.6, 1], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${o})`);
      c.strokeStyle = g; c.lineWidth = 0.16;
      for (let k = 0; k < m; k++) { const u = k / (m - 1); c.globalAlpha = k0 * Math.pow(1 - u, 1.1) + 0.03; c.beginPath(); edge(lit * wide * (1 - 2 * u)); c.stroke(); }
      c.restore();
    });
  },
  // 金絲紋（棉絲紋）：一縷一縷的金色棉絲，每縷由許多細纖維並成，中間寬、兩端收尖；大的捲成弧，小的零星散開
  strand(c, W, H, rnd) {
    c.strokeStyle = '#fff'; c.lineCap = 'round';
    const wisp = (x, y, a, len, wide, bend) => {
      c.save(); c.translate(x, y); c.rotate(a);
      for (let i = 0, n = Math.max(2, Math.round(wide * 11)); i < n; i++) {
        const o = (i / Math.max(1, n - 1) - 0.5) * wide, a0 = rnd() * 0.22, a1 = 0.78 + rnd() * 0.22;
        c.globalAlpha = 0.28 + rnd() * 0.42; c.lineWidth = 0.06 + rnd() * 0.08;
        c.setLineDash([0.5 + rnd() * 2.6, 0.2 + rnd() * 0.6]);
        const P = (t) => [(t - 0.5) * len, bend * (1 - (2 * t - 1) * (2 * t - 1)) + o * Math.sin(Math.PI * t) * 1.2 + (t - a0) * bend * 0.25];
        const p = P(a0), q = P(0.5), r = P(a1);
        c.beginPath(); c.moveTo(...p); c.quadraticCurveTo(2 * q[0] - (p[0] + r[0]) / 2, 2 * q[1] - (p[1] + r[1]) / 2, ...r); c.stroke();
      }
      c.restore();
    };
    scatter(W, H, 30, rnd, (x, y) => { const a = rnd() * TAU; for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) wisp(x + (rnd() - 0.5) * 7, y + (rnd() - 0.5) * 7, a + (rnd() - 0.5) * 1.5, 10 + rnd() * 11, 0.6 + rnd() * 1.1, (rnd() - 0.5) * 9); });
    scatter(W, H, 13, rnd, (x, y) => { if (rnd() < 0.7) wisp(x, y, rnd() * TAU, 3 + rnd() * 6, 0.15 + rnd() * 0.45, (rnd() - 0.5) * 2.5); });
  },
  // 滿天星：零星的銀色亮點，大小不一
  star(c, W, H, rnd) {
    c.fillStyle = '#fff';
    for (let i = 0, n = W * H * 0.07; i < n; i++) {
      const big = rnd() < 0.3, r = big ? 0.14 + rnd() * 0.1 : 0.08 + rnd() * 0.05;
      c.globalAlpha = big ? 0.75 + rnd() * 0.25 : 0.35 + rnd() * 0.4;
      c.beginPath(); c.arc(rnd() * W, rnd() * H, r, 0, TAU); c.fill();
    }
  },
  // 柳葉紙：半透明的銀色柳絮。大小差很多：少數是 15–28 mm、會分岔的大絮，其餘是長短不一的細絲與碎絮
  willow(c, W, H, rnd) {
    c.fillStyle = '#fff';
    const R = (a, b) => a + rnd() * (b - a);
    // 一根兩頭尖、微彎的絲；fat：最寬的位置。回傳沿線的取點函式 [x, y, 方向]
    const wisp = (x, y, a, len, wide, bend, alpha, fat = 0.4) => {
      const at = (t) => { const q = a + bend * (t - 0.5) * 2, u = t * len; return [x + Math.cos(a) * u - Math.sin(a) * bend * len * (t * t - t) , y + Math.sin(a) * u + Math.cos(a) * bend * len * (t * t - t), q]; };
      const l = [], r = [], n = 14, wob = rnd() * TAU;
      for (let i = 0; i <= n; i++) { const t = i / n, [px, py, q] = at(t), w = (wide / 2) * Math.pow(Math.sin(Math.PI * Math.pow(t, Math.log(0.5) / Math.log(fat))), 1.3) * (0.85 + 0.25 * Math.sin(t * 9 + wob)); l.push([px - Math.sin(q) * w, py + Math.cos(q) * w]); r.push([px + Math.sin(q) * w, py - Math.cos(q) * w]); }
      c.globalAlpha = alpha; c.beginPath(); for (const p of [...l, ...r.reverse()]) c.lineTo(...p); c.fill();
      return at;
    };
    const big = (x, y, len) => { // 一束：幾根貼在一起，往尾端散開成兩三股，旁邊帶幾根細毛
      const a = R(0, TAU), bend = R(-0.35, 0.35), k = R(0.5, 1);
      for (let i = 0, n = 3 + Math.floor(rnd() * 3); i < n; i++) wisp(x + R(-0.25, 0.25), y + R(-0.25, 0.25), a + R(-0.05, 0.05), len * R(0.6, 1), len * R(0.012, 0.035), bend + R(-0.1, 0.1), k * R(0.3, 0.6), R(0.25, 0.5));
      const at = wisp(x, y, a, len, 0.12, bend, 0);
      for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) { const [px, py, q] = at(R(0.25, 0.6)), side = rnd() < 0.5 ? -1 : 1; wisp(px, py, q + side * R(0.12, 0.4), len * R(0.3, 0.65), len * R(0.008, 0.024), -side * R(0.05, 0.35), k * R(0.35, 0.75), R(0.2, 0.4)); }
      for (let i = 0; i < 4; i++) { const [px, py, q] = at(R(0.1, 0.9)); wisp(px, py, q + (rnd() < 0.5 ? -1 : 1) * R(0.3, 0.9), len * R(0.12, 0.3), R(0.06, 0.13), R(-0.3, 0.3), k * R(0.25, 0.5)); }
    };
    scatter(W, H, 23, rnd, (x, y) => { if (rnd() < 0.75) big(x, y, 11 + Math.pow(rnd(), 1.8) * 17); });
    scatter(W, H, 11, rnd, (x, y) => { const len = 4 + Math.pow(rnd(), 1.6) * 12, a = R(0, TAU), bend = R(-0.45, 0.45), k = R(0.25, 0.75); wisp(x, y, a, len, R(0.12, 0.42), bend, k); if (rnd() < 0.4) wisp(x + R(-0.5, 0.5), y + R(-0.5, 0.5), a + R(-0.15, 0.15), len * R(0.5, 0.9), R(0.08, 0.2), bend * R(0.5, 1.2), k * 0.8); });
    scatter(W, H, 6, rnd, (x, y) => { if (rnd() < 0.55) wisp(x, y, R(0, TAU), R(0.8, 3.6), R(0.07, 0.2), R(-0.4, 0.4), R(0.2, 0.6)); });
  },
  // 棉絮紙：融在紙裡的草籽與草絲。大多是 0.3–0.8 mm 的小段，夾雜一些細點與 2–5 mm、很淡的細絲
  seed(c, W, H, rnd) {
    c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round';
    const bit = (x, y, len, wide, alpha, bend) => {
      const a = rnd() * TAU, dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2, b = (rnd() - 0.5) * len * bend;
      c.globalAlpha = alpha; c.lineWidth = wide; c.beginPath(); c.moveTo(x - dx, y - dy); c.quadraticCurveTo(x - dy / len * 2 * b, y + dx / len * 2 * b, x + dx, y + dy); c.stroke();
    };
    scatter(W, H, 7, rnd, (x, y) => { if (rnd() < 0.62) bit(x, y, 0.25 + rnd() * rnd() * 0.75, 0.09 + rnd() * 0.11, 0.3 + rnd() * 0.6, 0.5); }); // 草籽
    scatter(W, H, 5.5, rnd, (x, y) => { if (rnd() < 0.7) bit(x, y, 1.2 + rnd() * rnd() * 4, 0.035 + rnd() * 0.035, 0.18 + rnd() * 0.32, 0.9); }); // 細絲
    scatter(W, H, 26, rnd, (x, y) => { if (rnd() < 0.7) { const a0 = 0.3 + rnd() * 0.25, L = 1.2 + rnd() * 1.6; bit(x, y, L, 0.14 + rnd() * 0.1, a0, 0.4); } }); // 較粗的草屑
    for (let i = 0, n = W * H * 0.05; i < n; i++) { c.globalAlpha = 0.2 + rnd() * 0.5; c.beginPath(); c.arc(rnd() * W, rnd() * H, 0.03 + rnd() * 0.05, 0, TAU); c.fill(); } // 細點
  },
  // 再生紙：零星的小黑點與短絲，比棉絮紙的草籽更小、更疏，偶爾有一根細長的絲
  mote(c, W, H, rnd) {
    c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round';
    const hair = (x, y, len, wide, alpha) => {
      const a = rnd() * TAU, dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2, b = (rnd() - 0.5) * 0.7;
      c.globalAlpha = alpha; c.lineWidth = wide; c.beginPath(); c.moveTo(x - dx, y - dy); c.quadraticCurveTo(x - dy * b, y + dx * b, x + dx, y + dy); c.stroke();
    };
    scatter(W, H, 6, rnd, (x, y) => { if (rnd() < 0.5) hair(x, y, 0.12 + rnd() * rnd() * 0.5, 0.06 + rnd() * 0.08, 0.3 + rnd() * 0.6); });
    scatter(W, H, 15, rnd, (x, y) => { if (rnd() < 0.6) { c.globalAlpha = 0.6 + rnd() * 0.4; c.beginPath(); c.arc(x, y, 0.06 + rnd() * 0.08, 0, TAU); c.fill(); } });
    scatter(W, H, 24, rnd, (x, y) => { if (rnd() < 0.6) hair(x, y, 1 + rnd() * rnd() * 2.6, 0.05 + rnd() * 0.05, 0.35 + rnd() * 0.35); });
  },
  // 金箔碎紋：不規則的箔片，加上很細的金粉
  flake(c, W, H, rnd) {
    c.fillStyle = '#fff';
    scatter(W, H, 11, rnd, (x, y) => {
      const r = 0.35 + Math.pow(rnd(), 3) * 2.2, n = 6 + Math.floor(rnd() * 4), sq = 0.45 + rnd() * 0.5, a = rnd() * TAU;
      c.globalAlpha = 0.8 + rnd() * 0.2; c.beginPath();
      for (let i = 0; i < n; i++) { const t = (i / n) * TAU, q = r * (0.45 + rnd() * 0.75), u = Math.cos(t) * q, v = Math.sin(t) * q * sq; c.lineTo(x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)); }
      c.fill();
    });
    for (let i = 0, n = W * H * 0.09; i < n; i++) { c.globalAlpha = 0.35 + rnd() * 0.6; c.beginPath(); c.arc(rnd() * W, rnd() * H, 0.05 + rnd() * 0.09, 0, TAU); c.fill(); }
  },
};

// 回傳每個像素的花紋濃度（0–255）；W、H 為展開圖的尺寸（mm），w、h 為像素
function paperPattern(kind, W, H, w, h, flip = false) {
  const cv = blankCanvas(w, h);
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
  c.scale(w / W, h / H);
  if (flip) { c.translate(W, 0); c.scale(-1, 1); }
  DRAW[kind](c, W, H, random(20270206));
  const d = c.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = clamp(d[i * 4], 0, 255);
  return out;
}

// 合成前把花紋畫好填進去。花紋和圖稿、加工無關，改別的設定時沿用上次的
const drawn = new Map();
export function fillPrints(job) {
  for (const { print } of [job.out, job.in]) {
    if (!print) continue;
    const { kind, W, H, flip } = print, key = [kind, W, H, job.w, job.h, flip].join();
    if (!drawn.has(key)) { if (drawn.size > 3) drawn.clear(); drawn.set(key, paperPattern(kind, W, H, job.w, job.h, flip)); }
    print.mask = drawn.get(key);
  }
  return job;
}

// 給背景執行緒的原始碼（blur、clamp、blankCanvas 由 textures.js 提供）
export const patternSource = () => [`const random = ${random}, TAU = Math.PI * 2, drawn = new Map();`, flow, scatter, phoenix,
  `const DRAW = { ${Object.entries(DRAW).map(([k, f]) => (f === phoenix ? k : f.toString())).join(',\n')} };`, paperPattern, fillPrints].join('\n');
