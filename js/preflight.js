// 印前檢查：不靠伺服器，在瀏覽器裡讀出 PDF 真正的油墨數值（CMYK、特別色、RGB），不是螢幕上看到的顏色。
// 分成三段：
//   1. inspect   逐一讀出頁面上的文字、色塊、線條、圖片，記下顏色、大小與位置
//   2. plates    把頁面改寫成「分色版」再交給 pdf.js 算圖：一張的 RGB 存 C、M、Y，另一張存 K、RGB 物件、特別色
//   3. judge     依版面尺寸與墨量上限列出問題
// 座標一律用 PDF 的 pt（原點在左下），長度顯示時換成 mm
import { openPdfData } from './artwork.js';
import { loadPdfTools, aiToPdf } from './aifile.js';

export const MM = 72 / 25.4;
const JPG = './vendor/pdfjs-4.10.38/legacy/image_decoders/pdf.image_decoders.min.mjs';

let L = null, Jpeg = null; // pdf-lib 與 JPEG 解碼（可以拿到 CMYK 原始值），用到時才載入
const need = async (url) => { try { return await import(new URL(url, document.baseURI).href); } catch { throw new Error('檢查程式下載失敗，請確認網路後再試一次。'); } };
const loadLib = async () => (L ||= await loadPdfTools());
const loadJpeg = async () => (Jpeg ||= (await need(JPG)).JpegImage);

/* ---------- 讀取內容串流 ---------- */

const WS = new Uint8Array(256), DELIM = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;

// 逐一取出指令：{ op, args, start, end }。名稱是 { name }，字串是位元組陣列
function* readOps(b) {
  let i = 0, args = [], start = -1;
  const n = b.length;
  const skip = () => { while (i < n) { if (WS[b[i]]) i++; else if (b[i] === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; } else break; } };
  const word = () => { const s = i; while (i < n && !WS[b[i]] && !DELIM[b[i]]) i++; let t = ''; for (let k = s; k < i; k++) t += String.fromCharCode(b[k]); return t; };
  const value = () => {
    skip();
    const c = b[i];
    if (c === 47) { i++; return { name: word().replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) }; }
    if (c === 40) { // 字串
      const out = []; let depth = 1; i++;
      while (i < n && depth) {
        let ch = b[i++];
        if (ch === 92) {
          ch = b[i++];
          if (ch >= 48 && ch <= 55) { let v = ch - 48; for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + b[i++] - 48; out.push(v & 255); } else if (ch === 13) { if (b[i] === 10) i++; } else if (ch !== 10) out.push({ 110: 10, 114: 13, 116: 9, 98: 8, 102: 12 }[ch] ?? ch);
        } else if (ch === 40) { depth++; out.push(ch); } else if (ch === 41) { if (--depth) out.push(ch); } else out.push(ch);
      }
      return Uint8Array.from(out);
    }
    if (c === 60 && b[i + 1] === 60) {
      i += 2; const d = {};
      for (;;) { skip(); if (i >= n) break; if (b[i] === 62) { i += 2; break; } const k = value(); if (!k || k.name === undefined) break; d[k.name] = value(); }
      return { dict: d };
    }
    if (c === 60) {
      i++; let h = '';
      while (i < n && b[i] !== 62) { if (!WS[b[i]]) h += String.fromCharCode(b[i]); i++; }
      i++; if (h.length % 2) h += '0';
      return Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
    }
    if (c === 91) { i++; const a = []; for (;;) { skip(); if (i >= n) break; if (b[i] === 93) { i++; break; } a.push(value()); } return a; }
    if (DELIM[c]) { i++; return null; } // 不該單獨出現的符號
    const w = word(), v = Number(w);
    return w !== '' && !Number.isNaN(v) ? v : { op: w };
  };
  while (true) {
    skip();
    if (i >= n) return;
    if (start < 0) start = i;
    const v = value();
    if (!v || v.op === undefined) { args.push(v); continue; }
    if (v.op === 'true' || v.op === 'false' || v.op === 'null') { args.push(v.op === 'true'); continue; }
    if (v.op === 'BI') { // 內嵌圖片：找到 EI 為止
      const d = {};
      for (;;) { skip(); if (b[i] !== 47 || i >= n) break; const k = value(); d[k.name] = value(); }
      const dictEnd = i;
      i += 3; // ID 與一個空白
      while (i < n && !(b[i] === 69 && b[i + 1] === 73 && WS[b[i - 1]] && (i + 2 >= n || WS[b[i + 2]]))) i++;
      i += 2;
      yield { op: 'BI', args: [d], start, end: i, dictEnd };
    } else yield { op: v.op, args, start, end: i };
    args = []; start = -1;
  }
}

/* ---------- 色彩空間與油墨 ---------- */

const N = (s) => L.PDFName.of(s);
const get = (d, k) => d?.lookup?.(N(k));
const nameOf = (o) => (o instanceof L.PDFName ? o.decodeText() : undefined);
const numOf = (o) => (o instanceof L.PDFNumber ? o.asNumber() : undefined);
const nums = (a) => (a instanceof L.PDFArray ? a.asArray().map((v, i) => numOf(a.lookup(i)) ?? 0) : null);
const dictOf = (o) => (o instanceof L.PDFDict ? o : o?.dict instanceof L.PDFDict ? o.dict : null);
const BASIC = { DeviceGray: 'gray', G: 'gray', CalGray: 'gray', DeviceRGB: 'rgb', RGB: 'rgb', CalRGB: 'rgb', DeviceCMYK: 'cmyk', CMYK: 'cmyk' };
const SPACES = {
  gray: { kind: 'ink', n: 1, inks: ['K'], gray: true },
  cmyk: { kind: 'ink', n: 4, inks: ['C', 'M', 'Y', 'K'] },
  rgb: { kind: 'rgb', n: 3 },
  pattern: { kind: 'pattern', n: 0 },
};
const PROCESS = { Cyan: 'C', Magenta: 'M', Yellow: 'Y', Black: 'K', All: 'All', None: 'None' };

// o：pdf-lib 的物件，或內容串流裡的 { name }
function spaceOf(o, res) {
  const nm = o?.name ?? nameOf(o);
  if (nm) {
    if (BASIC[nm]) return SPACES[BASIC[nm]];
    if (nm === 'Pattern') return SPACES.pattern;
    const r = get(get(res, 'ColorSpace'), nm);
    return r && nameOf(r) !== nm ? spaceOf(r, res) : SPACES.gray;
  }
  if (!(o instanceof L.PDFArray)) return SPACES.gray;
  const t = nameOf(o.lookup(0));
  if (BASIC[t]) return SPACES[BASIC[t]];
  if (t === 'ICCBased') { const n = numOf(get(dictOf(o.lookup(1)), 'N')); return n === 4 ? SPACES.cmyk : n === 1 ? SPACES.gray : SPACES.rgb; }
  if (t === 'Lab') return { ...SPACES.rgb, lab: true };
  if (t === 'Pattern') return SPACES.pattern;
  if (t === 'Separation' || t === 'DeviceN') {
    const names = t === 'Separation' ? [nameOf(o.lookup(1))] : o.lookup(1).asArray().map((v, i) => nameOf(o.lookup(1).lookup(i)));
    return { kind: 'ink', n: names.length, inks: names.map((x) => PROCESS[x] || `+${x}`) };
  }
  if (t === 'Indexed' || t === 'I') {
    const base = spaceOf(o.lookup(1), res), hi = numOf(o.lookup(2)) || 0, tb = o.lookup(3);
    const table = tb instanceof L.PDFString || tb instanceof L.PDFHexString ? tb.asBytes() : tb ? L.decodePDFRawStream(tb).decode() : new Uint8Array(0);
    return { kind: 'indexed', n: 1, base, hi, table };
  }
  return SPACES.gray;
}
// 顏色值 → 油墨量 0–1；RGB 沒有油墨值
function inkOf(sp, v) {
  if (sp.kind === 'rgb') return { rgb: v.slice(0, 3), lab: sp.lab, c: 0, m: 0, y: 0, k: 0, white: v.every((x) => x > 0.995) };
  if (sp.kind !== 'ink') return { none: true, c: 0, m: 0, y: 0, k: 0 };
  const o = { c: 0, m: 0, y: 0, k: 0, spots: null };
  sp.inks.forEach((ink, i) => {
    const t = Math.min(1, Math.max(0, sp.gray ? 1 - (v[i] ?? 0) : v[i] ?? 0));
    if (ink === 'All') { o.all = t; o.c = o.m = o.y = o.k = t; } else if (ink[0] === '+') { if (t > 0) (o.spots ||= {})[ink.slice(1)] = t; } else if (ink !== 'None') { const k = ink.toLowerCase(); o[k] = Math.min(1, o[k] + t); }
  });
  o.white = !o.spots && o.c + o.m + o.y + o.k < 0.005;
  return o;
}

// 漸層的平均顏色：把各段頭尾的顏色平均（圖層清單的色塊與判斷底色用）
function meanInk(d, sp) {
  const l = [], walk = (o, n) => { const f = dictOf(o); if (o instanceof L.PDFArray) { const v = o.asArray().map((_, i) => dictOf(o.lookup(i))); if (v.length > 1 && v.length === sp.n) { const c = v.map((q) => [nums(get(q, 'C0'))?.[0] ?? 0, nums(get(q, 'C1'))?.[0] ?? 1]); l.push(c.map((q) => q[0]), c.map((q) => q[1])); } else v.forEach((q) => q && walk(q, n + 1)); return; } if (!f || n > 4) return; const c0 = nums(get(f, 'C0')), c1 = nums(get(f, 'C1')), k = get(f, 'Functions'); if (c0?.length === sp.n) l.push(c0); if (c1?.length === sp.n) l.push(c1); if (k instanceof L.PDFArray) for (let i = 0; i < k.size(); i++) walk(k.lookup(i), n + 1); };
  try { walk(d.lookup(N('Function')), 0); } catch { return undefined; }
  return l.length ? inkOf(sp, l[0].map((_, i) => l.reduce((s, c) => s + c[i], 0) / l.length)) : undefined;
}
const latin = (b) => { let s = ''; for (const v of b) s += String.fromCharCode(v); return s; };

/* ---------- 1. 讀出頁面上的物件 ---------- */

const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const boxOf = (m, x0, y0, x1, y1) => {
  const X = [], Y = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { X.push(m[0] * x + m[2] * y + m[4]); Y.push(m[1] * x + m[3] * y + m[5]); }
  return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)];
};
export const cross = (a, b) => { const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return r[2] > r[0] && r[3] > r[1] ? r : null; };

function fontInfo(f) {
  const sub = nameOf(get(f, 'Subtype')), comp = sub === 'Type0';
  const d = comp ? dictOf(get(f, 'DescendantFonts')?.lookup(0)) : f, fd = dictOf(get(d, 'FontDescriptor'));
  const emb = sub === 'Type3' || !!(fd && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => get(fd, k)));
  const widths = new Map(), first = numOf(get(d, 'FirstChar')) || 0;
  let dw = comp ? numOf(get(d, 'DW')) ?? 1000 : numOf(get(fd, 'MissingWidth')) || 500;
  if (comp) {
    const w = get(d, 'W');
    if (w instanceof L.PDFArray) for (let i = 0; i < w.size();) {
      const a = numOf(w.lookup(i)), b = w.lookup(i + 1);
      if (b instanceof L.PDFArray) { nums(b).forEach((v, k) => widths.set(a + k, v)); i += 2; } else { const z = Math.min(numOf(b), a + 70000), v = numOf(w.lookup(i + 2)); for (let k = a; k <= z; k++) widths.set(k, v); i += 3; }
    }
  } else (nums(get(d, 'Widths')) || []).forEach((v, k) => widths.set(first + k, v));
  const unit = sub === 'Type3' ? Math.abs((nums(get(f, 'FontMatrix')) || [0.001])[0]) || 0.001 : 0.001;
  return { name: (nameOf(get(f, 'BaseFont')) || '（未命名）').replace(/^[A-Z]{6}\+/, ''), emb, comp, w: (c) => (widths.get(c) ?? dw) * unit };
}
function bytesOf(st) { try { return st instanceof L.PDFRawStream ? L.decodePDFRawStream(st).decode() : st.getUnencodedContents?.() || st.getContents(); } catch { return new Uint8Array(0); } }
function pageBytes(node) {
  const c = node.lookup(N('Contents'));
  if (!(c instanceof L.PDFArray)) return c ? bytesOf(c) : new Uint8Array(0);
  const parts = c.asArray().map((_, i) => bytesOf(c.lookup(i))), out = new Uint8Array(parts.reduce((n, p) => n + p.length + 1, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; out[at++] = 10; }
  return out;
}

// 隱藏的圖層不會印出來，不列入檢查
function hiddenLayers(doc) {
  const oc = dictOf(doc.catalog.lookup(N('OCProperties'))), D = dictOf(get(oc, 'D')), out = new Set();
  if (!oc || !D) return out;
  const list = (a) => (a instanceof L.PDFArray ? a.asArray().map(String) : []);
  if (nameOf(get(D, 'BaseState')) === 'OFF') { for (const r of list(get(oc, 'OCGs'))) out.add(r); for (const r of list(get(D, 'ON'))) out.delete(r); }
  for (const r of list(get(D, 'OFF'))) out.add(r);
  return out;
}

// drop：傳入時，把符合條件的物件從內容裡拿掉（直接改這份文件），用來取出不含刀模線的圖稿
function inspectPage(page, hidden, drop = null) {
  const items = [], fonts = new Map(), spots = new Set(), fcache = new Map(), scache = new Map();
  const media = page.getMediaBox(), full = [media.x, media.y, media.x + media.width, media.y + media.height];
  let segs = 0; const layers = [];
  let budget = 400000; // 指令上限：極複雜的向量圖不讓頁面卡死
  const push = (o) => { if (items.length < 60000 && o.box) { o.i = items.length; items.push(o); } };
  const seen = (c) => { if (c?.spots) for (const s in c.spots) spots.add(s); return c; };
  const isHidden = (o) => { // 圖層（OCG），或多個圖層的組合（OCMD）
    if (!o) return false;
    if (hidden.has(String(o))) return true;
    const d = page.doc.context.lookup(o); if (!(d instanceof L.PDFDict)) return false;
    const g = d.get(N('OCGs')), a = d.lookup(N('OCGs'));
    return a instanceof L.PDFArray ? a.size() > 0 && a.asArray().every((r) => hidden.has(String(r))) : hidden.has(String(g));
  };
  const layerName = (o) => { // 圖層名稱
    let d = dictOf(page.doc.context.lookup(o)); if (!d) return null;
    if (!d.get(N('Name'))) { const g = d.lookup(N('OCGs')); d = dictOf(g instanceof L.PDFArray ? g.lookup(0) : g); }
    const n = d?.lookup(N('Name'));
    try { return n?.decodeText?.() || null; } catch { return null; }
  };
  const run = (bytes, res, g0, depth, save) => {
    const kill = []; let at = null;
    let g = g0, stack = [], path = null, cur = null, from = null, geo = [], clipNext = false, tm = null, tlm = null, off = 0;
    const marks = [], tag = (v) => { const t = { layer: layers.at(-1) || null }; if (v?.length && (segs += v.length) < 1600000) t.geo = v; return t; };
    // 文字、圖片、漸層要不要拿掉。文字不能整段刪，後面的字會跟著移位，改成隱形的文字
    const lose = (n0, how) => { if (drop && items.slice(n0).some(drop)) kill.push(how === 'text' ? [at.start, at.end, `3 Tr ${latin(bytes.subarray(at.start, at.end))} ${g.tr} Tr`] : [at.start, at.end, '']); };
    const color = (c) => c.ink || (c.ink = seen(inkOf(c.sp, c.v)));
    const grow = (x, y) => { path ||= [1e9, 1e9, -1e9, -1e9, 0]; const X = g.m[0] * x + g.m[2] * y + g.m[4], Y = g.m[1] * x + g.m[3] * y + g.m[5]; if (X < path[0]) path[0] = X; if (Y < path[1]) path[1] = Y; if (X > path[2]) path[2] = X; if (Y > path[3]) path[3] = Y; path[4]++; cur = [X, Y]; };
    // 線條的實際走向（刀線、折線要用），曲線切成短線段
    const seg = (a, b) => { if (geo.length < 24000) geo.push(a[0], a[1], b[0], b[1]); };
    const move = (x, y) => { grow(x, y); from = cur; };
    const line = (x, y) => { const a = cur; grow(x, y); if (a) seg(a, cur); from ||= cur; };
    const curve = (p1, p2, p3) => {
      const T = (q) => [g.m[0] * q[0] + g.m[2] * q[1] + g.m[4], g.m[1] * q[0] + g.m[3] * q[1] + g.m[5]], a = cur || T(p1), b = p1 ? T(p1) : a, c = T(p2), e = T(p3);
      if (p1) grow(...p1); grow(...p2); grow(...p3); path[4] += 9;
      let q = a;
      for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t, w = [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * e[k]); seg(q, w); q = w; }
      cur = e;
    };
    const close = () => { if (cur && from) { if (Math.abs(cur[0] - from[0]) + Math.abs(cur[1] - from[1]) > 0.01) seg(cur, from); cur = from; } };
    // 已經外框化的線（填色的細長形）：平均寬度不到 0.5 mm、夠長
    let bit = 0;
    const thinOf = () => {
      bit = 0;
      const size = path[2] - path[0] + path[3] - path[1]; if (geo.length < 12 || size < 1.6 * MM) return 0;
      let A = 0, P = 0;
      for (let i = 0; i < geo.length; i += 4) { A += geo[i] * geo[i + 3] - geo[i + 2] * geo[i + 1]; P += Math.hypot(geo[i + 2] - geo[i], geo[i + 3] - geo[i + 1]); }
      const w = Math.abs(A) / (P || 1);
      if (size >= 30 * MM) return w < 0.5 * MM ? w || 0.01 : 0;
      if (w > size / 12 || w > 0.4 * MM) return 0;
      // 短的：直的細長條（虛線的一段）直接收；彎的可能是圓角，也可能是文字的筆畫，先記下來，接得到其他線才算（見 diecheck）
      let k = 0, L = 0; for (let i = 0; i < geo.length; i += 4) { const l = Math.hypot(geo[i + 2] - geo[i], geo[i + 3] - geo[i + 1]); if (l > L) { L = l; k = i; } }
      const ux = (geo[k + 2] - geo[k]) / L, uy = (geo[k + 3] - geo[k + 1]) / L; let lo = 1e9, hi = -1e9; for (let i = 0; i < geo.length; i += 2) { const v = geo[i + 1] * ux - geo[i] * uy; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      bit = hi - lo > 0.8 * MM || size < 3 * MM ? 2 : 1; // 太短的也要碰得到其他線才算
      return bit === 2 && geo.length > 80 && w > 0.2 * MM ? 0 : w || 0.01;
    };
    const paint = (fill, stroke) => {
      if (path && !off) {
        const b = path.slice(0, 4), lw = g.lw * scaleOf(g.m), rect = path[4] === 4 || path[4] === 5;
        if (fill && !stroke) close(); // 填色的路徑最後會自動接回起點
        const thin = fill && !stroke ? thinOf() : 0;
        const n0 = items.length;
        if (fill) push({ t: 'fill', thin, bit: thin ? bit : 0, box: cross([b[0], b[1], Math.max(b[2], b[0] + 0.01), Math.max(b[3], b[1] + 0.01)], g.clip), ink: color(g.f), op: g.op, rect, a: g.fa, ...tag(thin || color(g.f).spots ? geo : null) });
        if (stroke) push({ t: 'line', box: cross([b[0] - lw / 2 - 0.05, b[1] - lw / 2 - 0.05, b[2] + lw / 2 + 0.05, b[3] + lw / 2 + 0.05], g.clip), ink: color(g.s), lw, op: g.OP, dash: g.dash, ...tag(geo) });
        if (drop) { // 只描邊的拿掉描邊，只填色的拿掉填色，剩下的照舊
          const gone = items.slice(n0).filter(drop), f = fill && !gone.some((o) => o.t === 'fill'), s = stroke && !gone.some((o) => o.t === 'line'), star = at.op.endsWith('*') ? '*' : '';
          if (gone.length) kill.push([at.start, at.end, f && s ? at.op : f ? `f${star}` : s ? (at.op[0] === 'b' ? 's' : 'S') : 'n']);
        }
      }
      endPath();
    };
    const endPath = () => { if (clipNext && path) g.clip = cross(g.clip, path) || [0, 0, 0, 0]; clipNext = false; path = cur = from = null; geo = []; };
    const show = (s) => {
      if (!(s instanceof Uint8Array) || !g.font || !tm) return;
      let w = 0, n = 0, ink = 0;
      for (let i = 0; i < s.length; i += g.font.comp ? 2 : 1) { const c = g.font.comp ? s[i] * 256 + (s[i + 1] || 0) : s[i]; w += (g.font.w(c) * g.fs + g.tc + (!g.font.comp && c === 32 ? g.tw : 0)) * g.tz; n++; if (!(c === 32 && !g.font.comp) && c !== 3) ink++; }
      const M = mul(tm, g.m), size = Math.hypot(M[2], M[3]) * Math.abs(g.fs);
      if (ink && !off && g.tr !== 3 && g.tr !== 7) {
        const outline = g.tr % 4 === 1, c = color(outline ? g.s : g.f);
        fonts.set(g.font.name, { emb: g.font.emb, n: (fonts.get(g.font.name)?.n || 0) + 1 });
        push({ ...tag(), t: 'text', box: cross(boxOf(M, 0, g.rise - 0.2 * g.fs, w, g.rise + 0.72 * g.fs), g.clip), ink: c, size, font: g.font, op: g.op, n });
      }
      tm = mul([1, 0, 0, 1, w, 0], tm);
    };
    const nl = (x, y) => { tlm = mul([1, 0, 0, 1, x, y], tlm || [1, 0, 0, 1, 0, 0]); tm = tlm; };
    const setC = (k, sp, v) => { g[k] = { sp, v }; };
    const comps = (a) => a.filter((x) => typeof x === 'number');
    const image = (d, sp, w, h) => { const b = boxOf(g.m, 0, 0, 1, 1), W = Math.hypot(g.m[0], g.m[1]), H = Math.hypot(g.m[2], g.m[3]); push({ ...tag(), t: 'image', box: cross(b, g.clip), sp, w, h, dpi: Math.min(w / (W / 72 || 1), h / (H / 72 || 1)), ink: sp ? null : color(g.f) }); };
    for (at of readOps(bytes)) {
      const { op, args: a } = at;
      if (--budget < 0) break;
      switch (op) {
        case 'q': stack.push({ ...g }); break;
        case 'Q': if (stack.length) g = stack.pop(); break;
        case 'cm': if (a.length === 6) g.m = mul(a, g.m); break;
        case 'w': g.lw = a[0]; break;
        case 'd': g.dash = Array.isArray(a[0]) && a[0].some((x) => x > 0); break;
        case 'gs': {
          const d = dictOf(get(get(res, 'ExtGState'), a[0]?.name)); if (!d) break;
          const b = (k) => { const o = get(d, k); return o === undefined ? undefined : o === L.PDFBool.True; };
          const OP = b('OP'), o1 = b('op'); if (OP !== undefined) { g.OP = OP; g.op = OP; } if (o1 !== undefined) g.op = o1;
          const lw = numOf(get(d, 'LW')), ca = numOf(get(d, 'ca')); if (lw !== undefined) g.lw = lw; const D = get(d, 'D'); if (D instanceof L.PDFArray) g.dash = (nums(D.lookup(0)) || []).some((x) => x > 0); if (ca !== undefined) g.fa = ca;
          break;
        }
        case 'g': setC('f', SPACES.gray, a); break; case 'G': setC('s', SPACES.gray, a); break;
        case 'rg': setC('f', SPACES.rgb, a); break; case 'RG': setC('s', SPACES.rgb, a); break;
        case 'k': setC('f', SPACES.cmyk, a); break; case 'K': setC('s', SPACES.cmyk, a); break;
        case 'cs': case 'CS': { const nm = a[0]?.name, sp = scache.get(res)?.[nm] || spaceOf(a[0], res); if (!scache.has(res)) scache.set(res, {}); scache.get(res)[nm] = sp; setC(op === 'cs' ? 'f' : 's', sp, sp.kind === 'ink' && !sp.gray && !(sp.n === 4 && sp.inks[3] === 'K') ? Array(sp.n).fill(1) : sp.n === 4 ? [0, 0, 0, 1] : Array(sp.n).fill(0)); break; }
        case 'sc': case 'scn': setC('f', g.f.sp, comps(a)); break;
        case 'SC': case 'SCN': setC('s', g.s.sp, comps(a)); break;
        case 'm': move(a[0], a[1]); break;
        case 'l': line(a[0], a[1]); break;
        case 'h': close(); break;
        case 'c': curve([a[0], a[1]], [a[2], a[3]], [a[4], a[5]]); break;
        case 'v': curve(null, [a[0], a[1]], [a[2], a[3]]); break;
        case 'y': curve([a[0], a[1]], [a[2], a[3]], [a[2], a[3]]); break;
        case 're': move(a[0], a[1]); line(a[0] + a[2], a[1]); line(a[0] + a[2], a[1] + a[3]); line(a[0], a[1] + a[3]); close(); break;
        case 'W': case 'W*': clipNext = true; break;
        case 'n': endPath(); break;
        case 'f': case 'F': case 'f*': paint(true, false); break;
        case 's': close(); // 往下
        case 'S': paint(false, true); break;
        case 'b': case 'b*': close(); // 往下
        case 'B': case 'B*': paint(true, true); break;
        case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': { const f = dictOf(get(get(res, 'Font'), a[0]?.name)); g.fs = a[1]; if (f) { if (!fcache.has(f)) fcache.set(f, fontInfo(f)); g.font = fcache.get(f); } break; }
        case 'Tm': tm = tlm = a.slice(0, 6); break;
        case 'Td': nl(a[0], a[1]); break;
        case 'TD': g.tl = -a[1]; nl(a[0], a[1]); break;
        case 'T*': nl(0, -g.tl); break;
        case 'TL': g.tl = a[0]; break; case 'Tc': g.tc = a[0]; break; case 'Tw': g.tw = a[0]; break;
        case 'Tz': g.tz = a[0] / 100; break; case 'Ts': g.rise = a[0]; break; case 'Tr': g.tr = a[0]; break;
        case 'Tj': { const n0 = items.length; show(a[0]); lose(n0, 'text'); break; }
        case "'": { const n0 = items.length; nl(0, -g.tl); show(a[0]); lose(n0, 'text'); break; }
        case '"': g.tw = a[0]; g.tc = a[1]; { const n0 = items.length; nl(0, -g.tl); show(a[2]); lose(n0, 'text'); } break;
        case 'TJ': { const n0 = items.length; for (const s of a[0] || []) { if (typeof s === 'number') { if (tm) tm = mul([1, 0, 0, 1, (-s / 1000) * g.fs * g.tz, 0], tm); } else show(s); } lose(n0, 'text'); break; }
        case 'BMC': case 'BDC': { const o = op === 'BDC' && a[0]?.name === 'OC' ? dictOf(get(res, 'Properties'))?.get(N(a[1]?.name || '-')) : null, h = !!o && isHidden(o), nm = o && layerName(o); marks.push([h, nm]); if (h) off++; if (nm) layers.push(nm); break; }
        case 'EMC': { const e = marks.pop(); if (e?.[0]) off--; if (e?.[1]) layers.pop(); break; }
        case 'sh': if (!off) { const d = dictOf(get(get(res, 'Shading'), a[0]?.name)), sp = d && spaceOf(d.lookup(N('ColorSpace')), res); if (sp?.inks) for (const x of sp.inks) if (x[0] === '+') spots.add(x.slice(1)); if (d) { const n0 = items.length; push({ ...tag(), t: 'shade', box: g.clip.slice(), sp, ink: sp?.kind && meanInk(d, sp) }); lose(n0); } } break;
        case 'BI': { const d = a[0], cs = d.CS || d.ColorSpace, mask = d.IM === true || d.ImageMask === true; if (!off) image(null, mask || !cs ? null : spaceOf(cs, res), d.W || d.Width || 1, d.H || d.Height || 1); break; } // 內嵌圖片不拿掉
        case 'Do': {
          const x = get(get(res, 'XObject'), a[0]?.name), d = dictOf(x);
          if (!d || off || isHidden(d.get(N('OC')))) break;
          if (nameOf(get(d, 'Subtype')) === 'Image') {
            const n0 = items.length, mask = get(d, 'ImageMask') === L.PDFBool.True, cs = d.lookup(N('ColorSpace'));
            const sp = mask ? null : cs ? spaceOf(cs, res) : SPACES.rgb, base = sp?.kind === 'indexed' ? sp.base : sp;
            if (base?.inks) for (const s of base.inks) if (s[0] === '+') spots.add(s.slice(1));
            image(d, base, numOf(get(d, 'Width')) || 1, numOf(get(d, 'Height')) || 1); lose(n0);
          } else if (depth < 12) {
            const m = nums(get(d, 'Matrix')) || [1, 0, 0, 1, 0, 0], bb = nums(get(d, 'BBox')), G = { ...g, m: mul(m, g.m) };
            if (bb) G.clip = cross(g.clip, boxOf(G.m, bb[0], bb[1], bb[2], bb[3])) || [0, 0, 0, 0];
            const ref = get(res, 'XObject').get(N(a[0].name));
            run(bytesOf(x), dictOf(get(d, 'Resources')) || res, G, depth + 1, (b) => { const c = d.clone(page.doc.context); for (const k of ['Filter', 'DecodeParms', 'Length']) c.delete(N(k)); if (ref instanceof L.PDFRef) page.doc.context.assign(ref, L.PDFRawStream.of(c, b)); });
          }
          break;
        }
        default:
      }
    }
    if (kill.length && save) {
      const out = []; let from = 0;
      for (const [s, e, op] of kill) { out.push(bytes.subarray(from, s), Uint8Array.from(`${op}\n`, (c) => c.charCodeAt(0))); from = e; }
      out.push(bytes.subarray(from));
      const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0)); let k = 0;
      for (const p of out) { all.set(p, k); k += p.length; }
      save(all);
    }
  };
  const black = () => ({ sp: SPACES.gray, v: [0] });
  run(pageBytes(page.node), page.node.Resources(), { m: [1, 0, 0, 1, 0, 0], clip: full, lw: 1, dash: false, f: black(), s: black(), fa: 1, op: false, OP: false, fs: 1, font: null, tc: 0, tw: 0, tz: 1, tl: 0, rise: 0, tr: 0 }, 0, (b) => page.node.set(N('Contents'), page.doc.context.register(L.PDFRawStream.of(page.doc.context.obj({}), b))));
  const box = (k) => { const r = nums(page.node.lookup(N(k))); return r && [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]; };
  return { items, fonts, spots, media: full, trim: box('TrimBox') || box('ArtBox') || box('CropBox'), bleed: box('BleedBox'), rotate: ((page.getRotation().angle % 360) + 360) % 360, cut: budget < 0 };
}

/* ---------- 2. 分色版 ---------- */

// 兩張版：cmy 的 RGB = 1−C、1−M、1−Y；key 的 RGB = 1−K、RGB 物件（0 = 有）、1−特別色
const OUT = { cmy: ['C', 'M', 'Y'], key: ['K', 'rgb', 'spot'] };
const hits = (ink, ch) => ink === ch || (ink === 'All' && ch.length === 1) || (ink[0] === '+' && ch === 'spot');
function plateRGB(sp, v, pass) {
  if (sp.kind === 'rgb') return pass === 'cmy' || v.every((x) => x > 0.995) ? [1, 1, 1] : [1, 0, 1];
  return OUT[pass].map((ch) => Math.max(0, 1 - sp.inks.reduce((s, ink, i) => s + (hits(ink, ch) ? (sp.gray ? 1 - v[i] : v[i]) : 0), 0)));
}
// 同樣的換算寫成 PDF 的函式，讓 pdf.js 算圖時自己換
function plateCode(sp, pass) {
  if (sp.kind === 'rgb') return pass === 'cmy' ? '{pop pop pop 1 1 1}' : '{3 copy add add 2.985 ge {pop pop pop 1 1 1} {pop pop pop 1 0 1} ifelse}';
  let s = '{';
  OUT[pass].forEach((ch, j) => {
    s += '1 ';
    sp.inks.forEach((ink, i) => { if (hits(ink, ch)) s += `${sp.n - 1 - i + j + 1} index ${sp.gray ? '1 exch sub ' : ''}sub `; });
  });
  return `${s}${sp.n + 3} 3 roll ${'pop '.repeat(sp.n)}}`;
}
const jpegCache = new WeakMap(); // 同一張圖兩張版各用一次，只解碼一次

async function platePage(src, index, pass) {
  const P = L, dst = await P.PDFDocument.create({ updateMetadata: false });
  const node = await copyPage(src, index, dst);
  if (!pass) return dst.save({ useObjectStreams: false });
  const ctx = dst.context, made = new Set(), cache = new Map();
  const spaceRef = (sp) => {
    const key = sp.kind === 'rgb' ? `rgb${sp.lab ? 'L' : ''}` : `${sp.gray ? 'g' : ''}${sp.inks.join('|')}`;
    if (cache.has(key)) return cache.get(key);
    const rng = (n) => ctx.obj(Array(n).fill([0, 1]).flat());
    const fn = ctx.register(P.PDFRawStream.of(ctx.obj({ FunctionType: 4, Domain: rng(sp.n), Range: rng(3) }), new TextEncoder().encode(plateCode(sp, pass))));
    const names = ctx.obj(Array.from({ length: sp.n }, (_, i) => N(`PR${i}`)));
    const ref = ctx.register(ctx.obj([N('DeviceN'), names, N('DeviceRGB'), fn]));
    cache.set(key, ref); made.add(String(ref));
    return ref;
  };
  const mapSpace = (o, res) => {
    if (o instanceof P.PDFRef && made.has(String(o))) return o;
    const v = o instanceof P.PDFRef ? ctx.lookup(o) : o, sp = spaceOf(v, res);
    if (sp.kind === 'pattern') {
      const u = v instanceof P.PDFArray && v.size() > 1 ? spaceOf(v.lookup(1), res) : null;
      return u ? ctx.obj([N('Pattern'), spaceRef(u)]) : v;
    }
    if (sp.kind === 'indexed') {
      const n = sp.base.n, t = new Uint8Array((sp.hi + 1) * 3);
      for (let i = 0; i <= sp.hi; i++) plateRGB(sp.base, Array.from({ length: n }, (_, k) => (sp.table[i * n + k] || 0) / 255), pass).forEach((x, k) => { t[i * 3 + k] = Math.round(x * 255); });
      const lut = ctx.register(P.PDFRawStream.of(ctx.obj({ Length: t.length }), t)), ref = ctx.register(ctx.obj([N('Indexed'), N('DeviceRGB'), sp.hi, lut]));
      made.add(String(ref));
      return ref;
    }
    return spaceRef(sp);
  };
  // 透明遮罩裡的顏色是透明度，不能換
  const keep = new Set();
  const guard = (o, d = 0) => {
    if (d > 40) return;
    if (o instanceof P.PDFRef) { const k = String(o); if (keep.has(k)) return; keep.add(k); guard(ctx.lookup(o), d + 1); return; }
    const dict = dictOf(o);
    if (dict) { keep.add(dict); for (const [k, v] of dict.entries()) if (nameOf(k) !== 'Parent') guard(v, d + 1); } else if (o instanceof P.PDFArray) for (const v of o.asArray()) guard(v, d + 1);
  };
  const all = ctx.enumerateIndirectObjects(), dicts = new Set();
  const collect = (o, d = 0) => {
    const dict = dictOf(o);
    if (dict) { if (dicts.has(dict) || d > 40) return; dicts.add(dict); for (const [, v] of dict.entries()) if (!(v instanceof P.PDFRef)) collect(v, d + 1); } else if (o instanceof P.PDFArray) for (const v of o.asArray()) if (!(v instanceof P.PDFRef)) collect(v, d + 1);
  };
  for (const [, o] of all) collect(o);
  for (const d of dicts) { const m = d.get(N('SMask')); if (m) guard(m); if (d.get(N('Mask')) instanceof P.PDFRef) guard(d.get(N('Mask'))); }
  const res0 = node.Resources();
  // 內容裡的顏色指令改用換算過的色彩空間
  const inject = (res) => {
    let cs = dictOf(res.lookup(N('ColorSpace')));
    if (!cs) { cs = ctx.obj({}); res.set(N('ColorSpace'), cs); dicts.add(cs); }
    for (const [k, sp] of [['PRgray', SPACES.gray], ['PRrgb', SPACES.rgb], ['PRcmyk', SPACES.cmyk]]) cs.set(N(k), spaceRef(sp));
  };
  const enc = new TextEncoder(), SHORT = { g: 'PRgray cs', G: 'PRgray CS', rg: 'PRrgb cs', RG: 'PRrgb CS', k: 'PRcmyk cs', K: 'PRcmyk CS' };
  const rewrite = (bytes, first) => {
    const out = [];
    let at = 0;
    if (first) out.push(enc.encode('/PRgray cs 0 sc /PRgray CS 0 SC\n'));
    for (const o of readOps(bytes)) {
      let t = null;
      if (SHORT[o.op]) t = `/${SHORT[o.op]} ${o.args.join(' ')} ${o.op === o.op.toLowerCase() ? 'sc' : 'SC'}`;
      else if ((o.op === 'cs' || o.op === 'CS') && BASIC[o.args[0]?.name]) { const b = BASIC[o.args[0].name]; t = `/PR${b} ${o.op}${b === 'cmyk' ? ` 0 0 0 1 ${o.op === 'cs' ? 'sc' : 'SC'}` : ''}`; } else if (o.op === 'BI') {
        const cs = o.args[0].CS || o.args[0].ColorSpace, b = BASIC[cs?.name];
        if (b) { const head = new TextDecoder('latin1').decode(bytes.subarray(o.start, o.dictEnd)).replace(/\/(CS|ColorSpace)\s*\/\w+/, `/CS /PR${b} `); out.push(bytes.subarray(at, o.start), Uint8Array.from(head, (c) => c.charCodeAt(0))); at = o.dictEnd; }
      }
      if (t !== null) { out.push(bytes.subarray(at, o.start), enc.encode(`${t}\n`)); at = o.end; }
    }
    out.push(bytes.subarray(at));
    const r = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
    let i = 0;
    for (const p of out) { r.set(p, i); i += p.length; }
    return r;
  };
  if (res0) inject(res0);
  node.set(N('Contents'), ctx.register(P.PDFRawStream.of(ctx.obj({}), rewrite(pageBytes(node), true))));
  const type3 = new Set();
  for (const d of dicts) if (nameOf(d.lookup(N('Subtype'))) === 'Type3') { const cp = dictOf(d.lookup(N('CharProcs'))); if (cp) for (const [, r] of cp.entries()) type3.add(String(r)); if (dictOf(d.lookup(N('Resources')))) inject(dictOf(d.lookup(N('Resources')))); }
  for (const [ref, o] of all) {
    if (keep.has(String(ref)) || !(o instanceof P.PDFRawStream)) continue;
    const d = o.dict, sub = nameOf(d.lookup(N('Subtype')));
    if (sub === 'Form' || numOf(d.lookup(N('PatternType'))) === 1 || type3.has(String(ref))) {
      const res = dictOf(d.lookup(N('Resources')));
      if (res && !keep.has(res)) inject(res);
      const nd = d.clone(ctx);
      for (const k of ['Filter', 'DecodeParms', 'Length']) nd.delete(N(k));
      dicts.delete(d); dicts.add(nd);
      ctx.assign(ref, P.PDFRawStream.of(nd, rewrite(bytesOf(o), false)));
    } else if (sub === 'Image' && d.lookup(N('ImageMask')) !== P.PDFBool.True) {
      dicts.delete(d);
      const cs = d.get(N('ColorSpace')), sp = cs ? spaceOf(d.lookup(N('ColorSpace')), res0) : SPACES.rgb;
      const px = sp.kind === 'rgb' || (sp.kind === 'indexed' && sp.base.kind === 'rgb') ? { w: 1, h: 1, data: Uint8Array.from(pass === 'cmy' ? [255, 255, 255] : [255, 0, 255]) } : await plateImage(o, sp, pass);
      if (px) {
        const nd = ctx.obj({ Type: 'XObject', Subtype: 'Image', Width: px.w, Height: px.h, BitsPerComponent: 8, ColorSpace: 'DeviceRGB' });
        for (const k of ['SMask', 'Mask']) if (d.get(N(k)) instanceof P.PDFRef) nd.set(N(k), d.get(N(k)));
        ctx.assign(ref, P.PDFRawStream.of(nd, px.data));
      } else if (cs) d.set(N('ColorSpace'), mapSpace(cs, res0));
    }
  }
  // 資源裡的色彩空間、漸層
  for (const d of dicts) {
    if (keep.has(d)) continue;
    const cs = d.get(N('ColorSpace')); if (!cs) continue;
    const v = d.lookup(N('ColorSpace'));
    if (d.get(N('ShadingType'))) d.set(N('ColorSpace'), mapSpace(cs, res0));
    else if (v instanceof P.PDFDict) for (const [k, x] of v.entries()) if (!/^PR(gray|rgb|cmyk)$/.test(nameOf(k))) v.set(k, mapSpace(x, res0));
  }
  return dst.save({ useObjectStreams: false });
}
// 單獨取出一頁；裁掉 CropBox，出血與標記才看得到；圖層的顯示設定一起帶過去
async function copyPage(src, index, dst) {
  await src.flush();
  const copier = L.PDFObjectCopier.for(src.context, dst.context), node = copier.copy(src.getPage(index).node);
  const oc = src.catalog.lookup(N('OCProperties'));
  if (oc) dst.catalog.set(N('OCProperties'), dst.context.register(copier.copy(oc)));
  for (const k of ['CropBox', 'Annots']) node.delete(N(k));
  dst.addPage(L.PDFPage.of(node, dst.context.register(node), dst));
  return node;
}

// 點陣圖直接換成分色後的小圖（不需要原尺寸，墨量看得出來就好）；看不懂的格式回傳 null，交給 pdf.js 換算
async function plateImage(st, sp, pass) {
  if (sp.kind !== 'ink' || sp.n < 3) return null;
  const px = await rawImage(st, sp.n);
  if (!px) return null;
  const { w, h, data } = px, out = new Uint8Array(w * h * 3), dec = nums(st.dict.lookup(N('Decode'))), flip = dec && dec[0] > dec[1], ch = OUT[pass].map((c) => sp.inks.map((ink, i) => (hits(ink, c) ? i : -1)).filter((i) => i >= 0));
  for (let i = 0; i < w * h; i++) for (let j = 0; j < 3; j++) { let s = 255; for (const k of ch[j]) s -= flip ? 255 - data[i * sp.n + k] : data[i * sp.n + k]; out[i * 3 + j] = s < 0 ? 0 : s; }
  return { w, h, data: out };
}
const MAXPX = 1800;
async function rawImage(st, n) {
  if (jpegCache.has(st.contents)) return jpegCache.get(st.contents);
  const d = st.dict, W = numOf(d.lookup(N('Width'))), H = numOf(d.lookup(N('Height'))), k = Math.min(1, MAXPX / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const f = d.lookup(N('Filter')), list = f instanceof L.PDFArray ? f.asArray().map((_, i) => nameOf(f.lookup(i))) : f ? [nameOf(f)] : [];
  const last = list.at(-1), jpg = last === 'DCTDecode' || last === 'DCT';
  let out = null;
  try {
    let raw = st.contents;
    const pre = jpg ? list.slice(0, -1) : list;
    if (pre.some((x) => !['FlateDecode', 'Fl', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode'].includes(x))) return null;
    if (pre.length) raw = L.decodePDFRawStream(L.PDFRawStream.of(d.context.obj({ Filter: pre.map((x) => N(x)) }), raw)).decode();
    if (jpg) {
      const J = new (await loadJpeg())(); J.parse(raw);
      if (J.numComponents !== n) return null;
      out = { w, h, data: J.getData({ width: w, height: h, forceRGB: false, isSourcePDF: true }) };
    } else {
      if ((numOf(d.lookup(N('BitsPerComponent'))) || 8) !== 8) return null;
      let p = d.lookup(N('DecodeParms')); if (p instanceof L.PDFArray) p = p.lookup(p.size() - 1);
      const pr = numOf(get(dictOf(p), 'Predictor')) || 1;
      if (pr > 1) raw = unpredict(raw, W * n, H, n, pr);
      const data = new Uint8Array(w * h * n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (Math.min(H - 1, Math.floor(((y + 0.5) / h) * H)) * W + Math.min(W - 1, Math.floor(((x + 0.5) / w) * W))) * n; for (let c = 0; c < n; c++) data[(y * w + x) * n + c] = raw[s + c]; }
      out = { w, h, data };
    }
  } catch { out = null; }
  jpegCache.set(st.contents, out);
  return out;
}
function unpredict(b, row, H, n, pr) {
  const out = new Uint8Array(row * H), png = pr >= 10;
  for (let y = 0; y < H; y++) {
    const s = y * (row + (png ? 1 : 0)) + (png ? 1 : 0), t = png ? b[s - 1] : 1, o = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= n ? out[o + x - n] : 0, u = y ? out[o + x - row] : 0, c = y && x >= n ? out[o + x - row - n] : 0;
      let q = 0;
      if (t === 1) q = a; else if (t === 2) q = u; else if (t === 3) q = (a + u) >> 1; else if (t === 4) { const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c); q = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      out[o + x] = b[s + x] + q;
    }
  }
  return out;
}

/* ---------- 開啟檔案 ---------- */

export async function openFile(file) {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer()), text = new TextDecoder('latin1').decode(head), ext = (file.name || '').toLowerCase().split('.').pop();
  if (text.includes('%PDF-')) {
    // 送印檢查要看印刷廠收到的內容，不用還原出來的代替
    if (await aiToPdf(file).catch(() => true)) throw new Error('這個 AI 檔沒有附上 PDF 內容，印刷廠用別的軟體開會是空白的。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF 再檢查。');
    return openPdfFile(file);
  }
  if (ext === 'ai') throw new Error('這個 AI 檔沒有 PDF 內容。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF。');
  if (['psd', 'tif', 'tiff', 'eps', 'indd', 'cdr', 'heic'].includes(ext)) throw new Error(`瀏覽器讀不到 ${ext.toUpperCase()} 檔，請存成 PDF（保留 CMYK）再檢查。`);
  if (ext === 'svg') throw new Error('SVG 只有 RGB 顏色，沒有印刷用的油墨資訊，請存成 PDF 再檢查。');
  return openImage(file, head);
}
async function openPdfFile(file) {
  await loadLib();
  let doc;
  try { doc = await L.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }); } catch (e) {
    throw new Error(/encrypt/i.test(e?.message || '') ? '這份 PDF 有加密或權限保護，請先解除再檢查。' : '無法讀取這份 PDF，檔案可能損壞。');
  }
  let hidden, n;
  try { hidden = hiddenLayers(doc); n = doc.getPageCount(); } catch { throw new Error('無法讀取這份 PDF，檔案可能損壞。'); }
  const cache = new Map();
  if (!n) throw new Error('這份 PDF 沒有頁面。');
  return {
    kind: 'pdf', name: file.name, size: file.size, count: n, hidden: hidden.size,
    inspect(i) { if (!cache.has(i)) cache.set(i, inspectPage(doc.getPage(i), hidden)); return cache.get(i); },
    // 拿掉符合條件的物件後，單獨一頁的 PDF
    async without(i, drop) {
      const d = await L.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
      inspectPage(d.getPage(i), hiddenLayers(d), drop);
      return platePage(d, i, '');
    },
    // skip：不列入分色版的物件（刀模線不會印出來，不能算進墨量）；old：上次算好的，完稿不用再算一次
    async render(i, skip = null, old = null) {
      const info = this.inspect(i), W = info.media[2] - info.media[0], H = info.media[3] - info.media[1], turn = info.rotate % 180 !== 0;
      const scale = Math.min(200 / 72, 2200 / Math.max(W, H)), out = old ? { ...old } : { scale, W: turn ? H : W, H: turn ? W : H };
      let src = doc;
      if (skip?.size) try {
        const d = await L.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }), no = new Set([...skip].map((o) => o.i));
        inspectPage(d.getPage(i), hiddenLayers(d), (o) => no.has(o.i));
        src = d;
      } catch (e) { console.warn(e); }
      if (!old) out.view = await raster(await platePage(doc, i, ''), scale, out);
      for (const pass of ['cmy', 'key']) out[pass] = await raster(await platePage(src, i, pass), scale, out);
      return out;
    },
  };
}
async function raster(bytes, scale, out) {
  const pdf = await openPdfData(bytes), pg = await pdf.getPage(1), view = pg.getViewport({ scale }), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(view.width)); c.height = Math.max(1, Math.round(view.height));
  await pg.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: view, background: '#ffffff', annotationMode: 0 }).promise;
  out.toPx = (b) => { const r = view.convertToViewportRectangle(b); return [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]; };
  out.toPdf = (b) => { const p = view.convertToPdfPoint(b[0], b[1]), q = view.convertToPdfPoint(b[2], b[3]); return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
  pdf.destroy();
  return c;
}

// 圖檔：檔案裡寫的 dpi（PNG 的 pHYs、JPG 的 JFIF／Exif），以及 JPG 是不是 CMYK
async function openImage(file) {
  const b = new Uint8Array(await file.arrayBuffer()), dv = new DataView(b.buffer);
  let dpi = 0, comps = 3;
  if (b[0] === 0x89 && b[1] === 0x50) {
    for (let i = 8; i + 12 < b.length;) { const n = dv.getUint32(i), t = String.fromCharCode(...b.subarray(i + 4, i + 8)); if (t === 'pHYs' && b[i + 16] === 1) dpi = dv.getUint32(i + 8) * 0.0254; if (t === 'IDAT') break; i += n + 12; }
  } else if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const t = b[i + 1], n = dv.getUint16(i + 2);
      if (t === 0xe0 && b[i + 4] === 0x4a && b[i + 11]) dpi = dv.getUint16(i + 12) * (b[i + 11] === 2 ? 2.54 : 1);
      if (t >= 0xc0 && t <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(t)) { comps = b[i + 9]; break; }
      if (t === 0xda) break;
      i += n + 2;
    }
  }
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error('無法讀取這個檔案，請使用 PDF、AI、JPG 或 PNG。'); }
  if (dpi < 73 || dpi > 2400) dpi = 0; // 72 是軟體的預設值，不代表真正的尺寸
  const known = dpi > 0, use = dpi || 300, W = (img.width / use) * 72, H = (img.height / use) * 72, media = [0, 0, W, H], sp = comps === 4 ? SPACES.cmyk : comps === 1 ? SPACES.gray : SPACES.rgb;
  const info = { items: [{ t: 'image', box: media, sp, w: img.width, h: img.height, dpi: use }], fonts: new Map(), spots: new Set(), media, trim: null, bleed: null, rotate: 0 };
  return {
    kind: 'image', name: file.name, size: file.size, count: 1, hidden: 0, px: [img.width, img.height], known,
    inspect: () => info,
    async render() {
      const k = Math.min(1, 2200 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), scale = w / W;
      const cv = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
      const out = { scale, W, H, view: cv(), cmy: cv(), key: cv(), toPx: (q) => [q[0] * scale, h - q[3] * scale, q[2] * scale, h - q[1] * scale] };
      const x = out.view.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
      const A = new ImageData(w, h), B = new ImageData(w, h);
      let raw = null;
      if (comps === 4) { const J = new (await loadJpeg())(); J.parse(b); raw = J.getData({ width: w, height: h, forceRGB: false, isSourcePDF: false }); }
      const g = comps === 1 ? x.getImageData(0, 0, w, h).data : null;
      for (let i = 0; i < w * h; i++) {
        A.data[i * 4 + 3] = B.data[i * 4 + 3] = 255;
        for (let j = 0; j < 3; j++) { A.data[i * 4 + j] = raw ? 255 - raw[i * 4 + j] : 255; B.data[i * 4 + j] = 255; }
        if (raw) B.data[i * 4] = 255 - raw[i * 4 + 3]; else if (g) B.data[i * 4] = g[i * 4]; else B.data[i * 4 + 1] = 0;
      }
      out.cmy.getContext('2d', { willReadFrequently: true }).putImageData(A, 0, 0); out.key.getContext('2d', { willReadFrequently: true }).putImageData(B, 0, 0);
      return out;
    },
  };
}

/* ---------- 3. 判斷 ---------- */

// 常見的成品尺寸（mm），用來猜沒有標示裁切框的檔案含不含出血
const SIZES = [[90, 54], [90, 50], [90, 55], [85, 54], [86, 54], [148, 100], [152, 102], [210, 297], [297, 420], [420, 594], [594, 841], [148, 210], [105, 148], [74, 105], [210, 99], [210, 100], [182, 257], [257, 364], [128, 182], [190, 260], [260, 380], [380, 520], [520, 760], [100, 100], [120, 120], [140, 140], [150, 150], [200, 200], [210, 210], [300, 300], [120, 121], [50, 50], [60, 60], [80, 80], [170, 230], [150, 210]];
const near = (w, h) => SIZES.find(([a, b]) => (Math.abs(a - w) < 0.7 && Math.abs(b - h) < 0.7) || (Math.abs(b - w) < 0.7 && Math.abs(a - h) < 0.7));
export const mm = (v) => { const r = Math.round((v / MM) * 10) / 10; return String(r); };

// 成品框。set: { mode: auto|bleed|trim|custom, w, h }；how 說明是怎麼判斷的
export function trimOf(info, set = {}, fixed = null) {
  const m = info.media, W = m[2] - m[0], H = m[3] - m[1], inset = (d) => [m[0] + d, m[1] + d, m[2] - d, m[3] - d];
  const mode = set.mode || 'auto';
  if (mode === 'custom' && set.w && set.h) { const w = set.w * MM, h = set.h * MM, cx = (m[0] + m[2]) / 2, cy = (m[1] + m[3]) / 2; return { box: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], how: '自訂尺寸，置中對齊' }; }
  if (mode === 'bleed') return { box: inset(3 * MM), how: '頁面四邊各扣 3 mm 出血' };
  if (mode === 'trim') return { box: m.slice(), how: '頁面就是成品尺寸' };
  if (info.trim && (info.trim[0] - m[0] > 1 || m[2] - info.trim[2] > 1 || info.trim[1] - m[1] > 1 || m[3] - info.trim[3] > 1)) return { box: info.trim, how: '檔案裡標示的裁切框' };
  if (fixed) return fixed;
  if (near(W / MM - 6, H / MM - 6)) return { box: inset(3 * MM), how: '頁面像是含 3 mm 出血的尺寸' };
  if (near(W / MM, H / MM)) return { box: m.slice(), how: '頁面剛好是常見的成品尺寸，沒有出血' };
  return info.trim ? { box: m.slice(), how: '裁切框和頁面一樣大', unsure: true } : { box: inset(3 * MM), how: '檔案沒有標示成品尺寸，先當作含 3 mm 出血', unsure: true };
}

// 從分色版量墨量與單色黑面積；over：超過上限的地方（畫在總墨量圖上）。有刀模時，墨量只看刀線內與 3 mm 出血，外面的圖例不會印在成品上
function measure(r, trim, limit, die) {
  const w = r.cmy.width, h = r.cmy.height, a = r.cmy.getContext('2d').getImageData(0, 0, w, h).data, b = r.key.getContext('2d').getImageData(0, 0, w, h).data, t = r.toPx(trim).map(Math.round);
  const pxmm2 = (r.scale * MM) ** 2, G = Math.max(4, Math.round(r.scale * MM * 4)), cells = new Map(), seen = new Map(), e = 3 * r.scale * MM;
  const used = (x, y) => { if (!die) return true; const cx = (x / G) | 0, cy = (y / G) | 0, k = cy * 1e5 + cx; if (!seen.has(k)) seen.set(k, die.hits(r.toPdf([cx * G - e, cy * G - e, (cx + 1) * G + e, (cy + 1) * G + e]))); return seen.get(k); };
  let max = 0, over = 0, kOnly = 0, ink = 0, rgb = 0, spot = 0, n = 0;
  for (let y = Math.max(0, t[1]); y < Math.min(h, t[3]); y++) for (let x = Math.max(0, t[0]); x < Math.min(w, t[2]); x++) {
    const i = (y * w + x) * 4, c = 255 - a[i], m = 255 - a[i + 1], ye = 255 - a[i + 2], k = 255 - b[i], s = c + m + ye + k;
    n++;
    if (s > 3) ink++;
    if (b[i + 1] < 128) rgb++;
    if (b[i + 2] < 250) spot++;
    if (k > 242 && c + m + ye < 26 && b[i + 1] > 128) kOnly++;
    if (s > max && used(x, y)) max = s;
    if (s > limit * 2.55 + 3 && used(x, y)) { over++; const key = `${(x / G) | 0},${(y / G) | 0}`; cells.set(key, (cells.get(key) || 0) + 1); }
  }
  return { max: Math.round(max / 2.55), over: over / pxmm2, kOnly: kOnly / Math.max(1, n), kArea: kOnly / pxmm2, ink: ink / Math.max(1, n), rgb: rgb / Math.max(1, n), spot: spot / Math.max(1, n), overBoxes: merge([...cells].filter(([, v]) => v > G * G * 0.08).map(([k]) => { const [x, y] = k.split(',').map(Number); return [x * G, y * G, (x + 1) * G, (y + 1) * G]; })) };
}
// 相鄰的小方格合成一個框
function merge(list) {
  const out = [];
  for (const b of list) {
    let q = b;
    for (let i = out.length - 1; i >= 0; i--) if (cross([q[0] - 1, q[1] - 1, q[2] + 1, q[3] + 1], out[i])) { q = [Math.min(q[0], out[i][0]), Math.min(q[1], out[i][1]), Math.max(q[2], out[i][2]), Math.max(q[3], out[i][3])]; out.splice(i, 1); }
    out.push(q);
  }
  return out;
}

// 出血：沿著裁切線看，線內有顏色、往外 3 mm 卻是白的，就是沒做到。回傳四邊缺的比例與位置（畫面座標）
function bleedCheck(r, trim) {
  const c = r.view, w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, t = r.toPx(trim), u = r.scale * MM;
  const dark = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return false; const i = (y * w + x) * 4; return d[i] < 247 || d[i + 1] < 247 || d[i + 2] < 247; };
  const sides = [], boxes = [];
  let used = 0;
  for (const [name, x0, y0, dx, dy, nx, ny, len] of [['上', t[0], t[1], 1, 0, 0, -1, t[2] - t[0]], ['下', t[0], t[3], 1, 0, 0, 1, t[2] - t[0]], ['左', t[0], t[1], 0, 1, -1, 0, t[3] - t[1]], ['右', t[2], t[1], 0, 1, 1, 0, t[3] - t[1]]]) {
    let inside = 0, miss = 0, a = null, b = null;
    const pad = 1.2 * u;
    for (let s = pad; s < len - pad; s += 1) {
      const x = x0 + dx * s, y = y0 + dy * s;
      if (!dark(x - nx * 0.5 * u, y - ny * 0.5 * u) || !dark(x - nx * 0.9 * u, y - ny * 0.9 * u)) continue;
      inside++;
      if (!dark(x + nx * 2.4 * u, y + ny * 2.4 * u) || !dark(x + nx * 1.2 * u, y + ny * 1.2 * u)) { miss++; a ??= s; b = s; }
    }
    if (inside > u) used++;
    if (miss > Math.max(u, inside * 0.02)) { sides.push(name); boxes.push(dx ? [x0 + a, y0 + Math.min(0, ny * 3 * u), x0 + b, y0 + Math.max(0, ny * 3 * u)] : [x0 + Math.min(0, nx * 3 * u), y0 + a, x0 + Math.max(0, nx * 3 * u), y0 + b]); }
  }
  return { sides, boxes, used };
}

const inksUsed = (c) => [c.c, c.m, c.y, c.k].filter((v) => v > 0.03).length;
const fmtInk = (c) => [['C', c.c], ['M', c.m], ['Y', c.y], ['K', c.k]].map(([n, v]) => `${n}${Math.round(v * 100)}`).join(' ');
const FIN = /foil|gold|silver|燙|箔|uv|varnish|光|die|cut|刀模|裁|white|白墨|emboss|凸|凹|crease|壓線/i;

// 列出一頁的問題。每項 { lv, id, title, text, fix, boxes（PDF 座標）, px（畫面座標）, view }
export function judge(file, info, r, trim, set, die = null) {
  if (!die?.on) die = null;
  const out = [], T = trim.box, W = T[2] - T[0], H = T[3] - T[1], limit = set.limit || 300, bleed = [T[0] - 3 * MM, T[1] - 3 * MM, T[2] + 3 * MM, T[3] + 3 * MM];
  const on = info.items.filter((o) => (die ? !die.items.has(o) && die.hits(o.box) : cross(o.box, T))), texts = on.filter((o) => o.t === 'text'), images = on.filter((o) => o.t === 'image'), add = (lv, id, title, text, fix, more = {}) => out.push({ lv, id, title, text, fix, ...more });
  const boxes = (l) => l.slice(0, 400).map((o) => cross(o.box, bleed) || o.box);
  const big = Math.max(W, H) / MM >= 500, m = r && measure(r, T, limit, die), rgbish = (o) => (o.sp ? o.sp.kind === 'rgb' : !!o.ink?.rgb && !o.ink.white);

  // 尺寸與出血（有刀模線時沿著刀線檢查）
  if (die) out.push(...die.judge(r));
  else if (r) {
    const e = bleedCheck(r, T), room = Math.min(T[0] - info.media[0], T[1] - info.media[1], info.media[2] - T[2], info.media[3] - T[3]) / MM;
    if (e.sides.length) add('warn', 'bleed', '出血不足', `${e.sides.join('、')}邊的顏色只做到裁切線附近，裁切稍有偏移就會露出白邊。`, room < 2.5 ? '把底色與圖片往外延伸 3 mm，匯出 PDF 時勾選「使用文件出血設定」。' : '把底色與圖片往外延伸，超過裁切線 3 mm。', { px: e.boxes });
    else if (e.used) add('ok', 'bleed', '出血', '有顏色的邊都做到裁切線外 3 mm。');
    else add('ok', 'bleed', '出血', '四邊都是白的，不需要出血。');
  }
  const edge = texts.filter((o) => { const b = o.box; return b[0] < T[0] + 3 * MM - 0.5 || b[1] < T[1] + 3 * MM - 0.5 || b[2] > T[2] - 3 * MM + 0.5 || b[3] > T[3] - 3 * MM + 0.5; });
  if (die) { /* 已經檢查過離刀線的距離 */ } else if (edge.length) add('note', 'safe', '文字太靠近裁切線', `${edge.length} 處文字離裁切線不到 3 mm，可能被切到或看起來偏一邊。`, '往內移到 3 mm 以上；刻意出血的大字可以忽略。', { boxes: boxes(edge) });
  else if (texts.length) add('ok', 'safe', '安全距離', '文字都離裁切線 3 mm 以上。');

  // 顏色
  const rgb = on.filter(rgbish), nText = rgb.filter((o) => o.t === 'text').length, nImg = rgb.filter((o) => o.t === 'image').length, nVec = rgb.length - nText - nImg;
  const parts = [nImg && `圖片 ${nImg} 張`, nText && `文字 ${nText} 處`, nVec && `色塊或線條 ${nVec} 處`].filter(Boolean).join('、');
  if (rgb.length) add('warn', 'rgb', file.kind === 'image' ? '這是 RGB 圖檔' : '有 RGB 顏色', `${file.kind === 'image' ? '' : `${parts}。`}印刷用 CMYK，轉換後鮮豔的藍、綠、橘會變暗，黑字也會變成四色黑。`, '在原始檔把色彩模式改成 CMYK，重新確認顏色再匯出。', { boxes: file.kind === 'image' ? [] : boxes(rgb), view: 'rgb' });
  else if (on.length) add('ok', 'rgb', '色彩模式', `沒有 RGB 物件${info.spots.size ? '' : '，全部是 CMYK 或灰階'}。`);

  const reg = on.filter((o) => o.ink?.all > 0.02 || (o.ink && o.ink.c > 0.97 && o.ink.m > 0.97 && o.ink.y > 0.97 && o.ink.k > 0.97));
  if (reg.length) add('warn', 'reg', '用到套印色（四色都是 100%）', `版面裡有 ${reg.length} 處用了 C100 M100 Y100 K100。這個顏色只給裁切標記用，墨量 400% 會乾不了、沾到別張。`, '改成 K100；大面積要更黑時用 C50 K100 之類的複色黑。', { boxes: boxes(reg) });
  const dark = texts.filter((o) => o.ink && !o.ink.rgb && !o.ink.all && o.ink.k >= 0.4 && inksUsed(o.ink) >= 3 && o.ink.c + o.ink.m + o.ink.y > 0.3 && !reg.includes(o));
  const small = dark.filter((o) => o.size < 14);
  if (small.length) add('warn', 'black4', '黑色小字用了四色黑', `${small.length} 處文字是 ${fmtInk(small[0].ink)} 這類的組合（最小 ${Math.min(...small.map((o) => o.size)).toFixed(1)} pt）。四個版只要差一點點，字邊就會糊或出現彩色邊。`, '文字改成 K100（C0 M0 Y0 K100），並設定疊印。', { boxes: boxes(small) });
  else if (dark.length) add('note', 'black4', '大字用了四色黑', `${dark.length} 處大字用多色疊成黑色，筆畫粗時通常沒問題。`, '筆畫細的部分建議改成 K100。', { boxes: boxes(dark) });
  else if (texts.some((o) => o.ink && !o.ink.rgb && o.ink.k > 0.9)) add('ok', 'black4', '黑色文字', '黑字沒有用四色黑。');

  if (m) {
    if (m.max > limit && m.over > 2) add('warn', 'tac', `總墨量超過 ${limit}%`, `最高 ${m.max}%${die ? '（不含刀模線）' : ''}，超過的面積約 ${m.over >= 100 ? `${(m.over / 100).toFixed(m.over > 1000 ? 0 : 1)} cm²` : `${Math.round(m.over)} mm²`}。墨太多會乾得慢、背面沾墨。`, '降低暗部的 C、M、Y，或轉換 CMYK 時選總墨量較低的設定檔。', { px: m.overBoxes, view: 'tac' });
    else if (m.ink > 0.001 && m.rgb < 0.98) add('ok', 'tac', '總墨量', `最高 ${m.max}%${die ? '（不含刀模線）' : ''}，${m.max > limit ? `超過 ${limit}% 的只有不到 2 mm² 的小點，不影響印刷` : `沒有超過 ${limit}%`}。`);
    if (m.kArea > 900 && m.kOnly > 0.08) add('tip', 'kflat', '大面積只用單色黑', `約 ${Math.round(m.kOnly * 100)}% 的版面是純 K100。大面積時看起來會偏灰、不夠黑。`, '想要更深可以改用複色黑，例如 C50 M0 Y0 K100；細字與細線維持 K100。', { view: 'k' });
  }
  const hideW = on.filter((o) => o.op && o.ink?.white && !o.ink.rgb && o.t !== 'image');
  if (hideW.length) add('warn', 'owhite', '白色設成疊印', `${hideW.length} 處白色的文字或圖形設了疊印，印出來會消失。`, '取消這些白色物件的「疊印填色」。', { boxes: boxes(hideW) });

  // 特別色
  if (info.spots.size) {
    const names = [...info.spots].filter((s) => !die || [...die.groups].every((g) => g.role === 'none' || g.label !== s)), fin = names.filter((s) => FIN.test(s));
    if (names.length) add('note', 'spot', '有特別色', `${names.slice(0, 6).join('、')}${names.length > 6 ? ` 等 ${names.length} 個` : ''}。每個特別色會多一塊版、多一筆費用。`, fin.length ? '用來標示燙金、局部光或刀模時是正確的做法，請另外告訴印刷廠對應的加工。' : '沒有要印特別色的話，在原始檔轉成 CMYK 印刷色。', { view: 'spot', boxes: boxes(on.filter((o) => o.ink?.spots)) });
  }

  // 圖片
  const photo = images.filter((o) => o.sp && o.w * o.h > 400), need = big ? 150 : 300;
  if (file.kind === 'image') {
    const q = Math.min(file.px[0] / (r ? (T[2] - T[0]) / 72 : 1), file.px[1] / ((T[3] - T[1]) / 72));
    if (q < need * 0.83) add(q < need * 0.5 ? 'warn' : 'note', 'dpi', '解析度偏低', `以目前的成品尺寸換算約 ${Math.round(q)} dpi，建議 ${need} dpi。`, '換成更大的原圖；直接放大不會變清楚。');
    else add('ok', 'dpi', '解析度', file.known || set.mode === 'custom' ? `約 ${Math.round(q)} dpi。` : `${file.px[0]} × ${file.px[1]} px，300 dpi 可以印到 ${mm(W)} × ${mm(H)} mm。`);
  } else if (photo.length) {
    const bad = photo.filter((o) => o.dpi < need * 0.5), mid = photo.filter((o) => o.dpi >= need * 0.5 && o.dpi < need * 0.83), low = bad.length ? bad : mid;
    if (low.length) add(bad.length ? 'warn' : 'note', 'dpi', '圖片解析度偏低', `${bad.length + mid.length} 張圖片低於建議的 ${need} dpi，最低只有 ${Math.round(Math.min(...low.map((o) => o.dpi)))} dpi。`, '換成更大的原圖，或縮小圖片在版面上的尺寸。', { boxes: boxes([...bad, ...mid]) });
    else add('ok', 'dpi', '圖片解析度', `${photo.length} 張圖片都足夠，最低 ${Math.round(Math.min(...photo.map((o) => o.dpi)))} dpi。`);
  }

  // 字型與細節
  if (texts.length) {
    const noEmb = texts.filter((o) => !o.font.emb), names = [...new Set(noEmb.map((o) => o.font.name))];
    if (noEmb.length) add('warn', 'font', '字型沒有內嵌', `${names.slice(0, 5).join('、')}。印刷廠沒有這個字型時會被換成別的字。`, '匯出 PDF 時內嵌字型，或把文字轉成外框。', { boxes: boxes(noEmb) });
    else add('ok', 'font', '字型', '文字的字型都已內嵌。');
    const tiny = texts.filter((o) => o.size < 5), rev = texts.filter((o) => !tiny.includes(o) && o.size < 7 && o.ink && !o.ink.rgb && !o.ink.white && inksUsed(o.ink) >= 3 && !small.includes(o));
    if (tiny.length) add('note', 'tiny', '文字太小', `${tiny.length} 處不到 5 pt（最小 ${Math.min(...tiny.map((o) => o.size)).toFixed(1)} pt），筆畫容易糊掉或斷掉。`, '中文建議 6 pt 以上，反白字再大一點。', { boxes: boxes(tiny) });
    if (rev.length) add('note', 'multi', '小字用了三色以上', `${rev.length} 處 7 pt 以下的字由三個以上的版疊成，套印稍偏就不清楚。`, '小字盡量只用一到兩個顏色。', { boxes: boxes(rev) });
  } else if (file.kind === 'pdf') add('ok', 'font', '字型', '文字已轉外框，或這一頁沒有文字。');
  const thin = on.filter((o) => o.t === 'line' && o.lw < 0.24);
  if (thin.length) add('warn', 'thin', '線條太細', `${thin.length} 條線細於 0.25 pt（約 0.09 mm），可能印不出來或斷斷續續。`, '至少 0.25 pt；淺色或反白的線建議 0.5 pt 以上。', { boxes: boxes(thin) });
  if (info.cut) add('tip', 'cut', '內容非常複雜', '這一頁的向量物件太多，只檢查了前面的部分。');
  const order = ['warn', 'note', 'tip', 'ok'];
  return { list: out.sort((a, b) => order.indexOf(a.lv) - order.indexOf(b.lv)), m };
}
