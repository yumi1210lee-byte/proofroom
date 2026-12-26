// 圖稿檔案：讀取 PNG／JPG／WebP／SVG／PDF（含 PDF 相容的 AI），以及圖稿怎麼對到版面（填滿、完整放入、拉伸、實際尺寸）。
// 一份圖稿是 { img, name, blob, phys?, vector?, pdf? }：
//   phys    檔案本身的實際尺寸（mm，只有 PDF 有）
//   vector  來源是向量檔，不檢查解析度
//   pdf     { file, page, pages }：原始檔與目前使用的頁碼，換頁時重新轉成圖
import { aiToPdf, isPlainAi } from './aifile.js';

const PDF_BASE = './vendor/pdfjs-4.10.38/';
const PT = 25.4 / 72; // PDF 的 1 pt

export const ART_ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml,application/pdf,.pdf,.ai,.eps,.svg';
export const FITS = { cover: '填滿（多的裁掉）', contain: '完整放入（留白露紙色）', stretch: '拉伸對齊', actual: '實際尺寸（置中）' };

const toImage = (blob) => new Promise((res, rej) => {
  const img = new Image();
  img.onload = () => res(img);
  img.onerror = () => rej(new Error('無法讀取這個檔案，請使用 PDF、PNG、JPG 或 SVG。'));
  img.src = URL.createObjectURL(blob);
});
const toPNG = (c) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('圖稿太大，瀏覽器無法處理，請縮小後再試。'))), 'image/png'));

// 只在第一次用到 PDF 時才下載讀取程式，平常不增加網頁的載入量
let pdfLib = null;
function loadPdfLib() {
  const base = new URL(PDF_BASE, document.baseURI).href;
  pdfLib ||= import(`${base}legacy/build/pdf.min.mjs`).then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = `${base}legacy/build/pdf.worker.min.mjs`;
    return { lib, base };
  }).catch(() => { pdfLib = null; throw new Error('PDF 讀取程式下載失敗，請確認網路後再試一次。'); });
  return pdfLib;
}

// data：PDF 的內容（ArrayBuffer 或 Uint8Array）
export async function openPdfData(data) {
  const { lib, base } = await loadPdfLib();
  try {
    return await lib.getDocument({ data, cMapUrl: `${base}cmaps/`, cMapPacked: true, standardFontDataUrl: `${base}standard_fonts/`, isEvalSupported: false }).promise;
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? '這份 PDF 有密碼保護，請先解除再上傳。' : '無法讀取這份 PDF，檔案可能損壞。');
  }
}
const docs = new WeakMap(); // 同一個檔案換頁時不必重新解析
async function openPdf(file) {
  if (!docs.has(file)) docs.set(file, await openPdfData(await ((await aiToPdf(file))?.file || file).arrayBuffer()));
  return docs.get(file);
}
export async function loadPdfPage(file, page = 1) {
  const doc = await openPdf(file), lost = (await aiToPdf(file))?.missing;
  const n = Math.min(Math.max(1, page), doc.numPages), pg = await doc.getPage(n);
  const one = pg.getViewport({ scale: 1 }), mm = { w: one.width * PT, h: one.height * PT };
  // 300 dpi；很小的印件至少 2000 px，很大的展開圖以 1600 萬像素為上限
  const long = Math.max(one.width, one.height);
  const scale = Math.min(Math.max(300 / 72, 2000 / long), 6000 / long, Math.sqrt(16e6 / (one.width * one.height)));
  const view = pg.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(view.width)); c.height = Math.max(1, Math.round(view.height));
  // 底色透明：沒有印刷的地方露出紙色
  await pg.render({ canvasContext: c.getContext('2d'), viewport: view, background: 'rgba(0,0,0,0)' }).promise;
  const blob = await toPNG(c);
  c.width = c.height = 0;
  return { img: await toImage(blob), blob, name: file.name || 'PDF', phys: mm, vector: true, ...(lost?.length ? { lost } : {}), pdf: { file, page: n, pages: doc.numPages } };
}

async function loadSvg(file) {
  const img = await toImage(file.type ? file : new Blob([file], { type: 'image/svg+xml' }));
  const w = img.naturalWidth || 1000, h = img.naturalHeight || 1000, k = Math.min(4096 / Math.max(w, h), 40);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await toPNG(c);
  return { img: await toImage(blob), blob, name: file.name, vector: true };
}

export async function loadArt(file, page = 1) {
  const ext = (file.name || '').toLowerCase().split('.').pop();
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (head.includes('%PDF-') || ((ext === 'ai' || ext === 'eps') && await isPlainAi(file))) return loadPdfPage(file, page);
  if (ext === 'ai' && !/^image\/(png|svg)/.test(file.type)) throw new Error('這個 AI 檔沒有 PDF 內容。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF。');
  if (['psd', 'tif', 'tiff', 'eps', 'indd', 'heic', 'cdr'].includes(ext)) throw new Error(`瀏覽器讀不到 ${ext.toUpperCase()} 檔，請轉存成 PDF、PNG 或 JPG 再上傳。`);
  if (ext === 'svg' || file.type === 'image/svg+xml') return loadSvg(file);
  return { img: await toImage(file), blob: file, name: file.name };
}

// 從瀏覽器或專案檔讀回來的圖稿
export async function reviveArt({ blob, src, name, phys, vector, page, pages }) {
  return { img: await toImage(blob), blob, name, ...(phys ? { phys } : {}), ...(vector ? { vector } : {}), ...(src ? { pdf: { file: src, page, pages } } : {}) };
}

/* ---------- 圖稿對到版面 ---------- */

const ratioOff = (a, W, H) => Math.abs((a.img.naturalWidth / a.img.naturalHeight) / (W / H) - 1);
// 版面 w × h（mm），四邊出血 b。沒有指定時：PDF 的尺寸大致相符就用實際尺寸（裁切標記會自動落在外面），
// 比例差不多就直接對齊，差太多則填滿，不讓圖稿變形
export function fitOf(a, w, h, b = 0) {
  if (a.fit && (a.fit !== 'actual' || a.phys)) return a.fit;
  if (a.phys && a.phys.w >= w - 1 && a.phys.h >= h - 1 && a.phys.w <= w + 60 && a.phys.h <= h + 60) return 'actual';
  return ratioOff(a, w + 2 * b, h + 2 * b) <= 0.02 ? 'stretch' : 'cover';
}
// 版面（含出血）對應到圖檔上的範圍（px）；可以超出圖檔，超出的地方留白
export function sourceRect(a, w, h, b = 0) {
  const iw = a.img.naturalWidth, ih = a.img.naturalHeight, W = w + 2 * b, H = h + 2 * b, fit = fitOf(a, w, h, b);
  if (fit === 'stretch') return { x: 0, y: 0, w: iw, h: ih };
  const s = fit === 'actual' ? iw / a.phys.w : fit === 'contain' ? Math.max(iw / W, ih / H) : Math.min(iw / W, ih / H); // 每 mm 幾 px
  return { x: (iw - W * s) / 2, y: (ih - H * s) / 2, w: W * s, h: H * s };
}
// 畫到 dx, dy, dw, dh；trim：目的地只有完成尺寸（不含出血）
export function drawArt(ctx, a, w, h, b, dx, dy, dw, dh, trim = false) {
  const iw = a.img.naturalWidth, ih = a.img.naturalHeight;
  let { x, y, w: sw, h: sh } = sourceRect(a, w, h, b);
  if (trim && b) { const ex = (sw * b) / (w + 2 * b), ey = (sh * b) / (h + 2 * b); x += ex; y += ey; sw -= 2 * ex; sh -= 2 * ey; }
  const kx = dw / sw, ky = dh / sh;
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(iw, x + sw), y1 = Math.min(ih, y + sh);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(a.img, x0, y0, x1 - x0, y1 - y0, dx + (x0 - x) * kx, dy + (y0 - y) * ky, (x1 - x0) * kx, (y1 - y0) * ky);
}

// 送印前檢查：解析度、比例、出血。level：ok／note（可以印，提醒一下）／warn（建議修正）
export function checkArt(a, w, h, b = 0) {
  const r = sourceRect(a, w, h, b), fit = fitOf(a, w, h, b), msgs = [];
  const dpi = a.vector ? null : Math.round(Math.min(r.w / (w + 2 * b), r.h / (h + 2 * b)) * 25.4);
  let level = 'ok';
  const add = (lv, t) => { msgs.push(t); if (lv === 'warn' || level === 'ok') level = lv; };
  if (a.lost) add('warn', `這個 AI 檔沒有附上 PDF 內容，${a.lost.join('、')}讀不到。請在 Illustrator 另存時勾選「建立 PDF 相容檔案」`);
  // 大圖會站遠一點看，要求可以低一些
  const big = Math.max(w, h) >= 500, need = big ? 150 : 300;
  if (dpi !== null && dpi < need * 0.5) add('warn', `解析度只有 ${dpi} dpi，印出來會模糊（建議 ${need} dpi）`);
  else if (dpi !== null && dpi < need * 0.83) add('note', `解析度 ${dpi} dpi 偏低，建議 ${need} dpi`);
  const off = ratioOff(a, w + 2 * b, h + 2 * b);
  if (fit === 'actual') {
    if (b && (a.phys.w < w + 2 * b - 1 || a.phys.h < h + 2 * b - 1)) add('warn', '檔案的頁面沒有包含 3 mm 出血，裁切邊緣可能露白');
  } else if (off > 0.02) {
    if (b && ratioOff(a, w, h) < 0.003) add('note', '比例像是不含出血的檔案；確定沒有出血時，請取消下方的「含 3 mm 出血」');
    else add(fit === 'stretch' ? 'warn' : 'note', `比例和版面差 ${Math.max(1, Math.round(off * 100))}%，${{ stretch: '已拉伸，圖會變形', cover: '左右或上下會裁掉一些', contain: '兩側會留白' }[fit]}`);
  }
  // 有實際尺寸的檔案（PDF／AI）和版面大小不同：比例剛好對得上也要講，才不會以為尺寸是對的
  if (fit !== 'actual' && a.phys && off <= 0.02) {
    const k = (w + 2 * b) / a.phys.w;
    if (Math.abs(k - 1) > 0.02) add('note', `檔案比版面${k > 1 ? '小' : '大'}，已${k > 1 ? '放大' : '縮小'}到 ${Math.round(k * 100)}%`);
  }
  return { dpi, fit, level, msgs, mismatch: off > 0.02 };
}
