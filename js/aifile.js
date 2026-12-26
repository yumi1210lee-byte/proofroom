// 沒有勾「建立 PDF 相容檔案」的 AI 檔：PDF 頁面只剩一張提示文字，圖形存在 Illustrator 自己的資料段裡（文字格式、已壓縮）。
// 這裡把看得懂的部分（路徑、填色、筆畫、特別色、透明度、裁切、圖層）改寫成一般 PDF，後面就能照原本的流程讀取；
// 文字、點陣圖、漸層這些讀不到，記在 missing 讓介面提醒。
// 舊版（Illustrator 8 以前格式）的 AI 整份就是這種文字；Illustrator 存的 EPS 用的是另一套指令名稱，也改寫成 PDF。
const LIB = './vendor/pdf-lib-1.17.1/dist/pdf-lib.esm.min.js';

let lib = null;
// PDF 結構的讀寫程式，用到時才載入
export async function loadPdfTools() {
  try { return (lib ||= await import(new URL(LIB, document.baseURI).href)); } catch { throw new Error('檢查程式下載失敗，請確認網路後再試一次。'); }
}

const BLEND = ['Normal', 'Multiply', 'Screen', 'Overlay', 'SoftLight', 'HardLight', 'ColorDodge', 'ColorBurn', 'Darken', 'Lighten', 'Difference', 'Exclusion', 'Hue', 'Saturation', 'Color', 'Luminosity'];
const latin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return s; };
const HINT = '請在 Illustrator 另存時勾選「建立 PDF 相容檔案」，或存成 PDF。';

// 只有提示文字的頁面：同一個物件重複貼滿整頁，沒有別的內容
function isStub(L, page) {
  const N = (s) => L.PDFName.of(s), c = page.node.Contents(), list = c instanceof L.PDFArray ? c.asArray().map((r) => page.doc.context.lookup(r)) : c ? [c] : [];
  if (!page.node.lookup(N('PieceInfo'))) return false;
  const text = list.map((s) => latin(L.decodePDFRawStream(s).decode())).join('\n');
  return text.length < 3000 && (text.match(/\/Fm0 Do/g) || []).length >= 4 && !/\/(?!Fm0 )\w+ Do|\bBT\b|\bS\b|\bf\*?\b/.test(text);
}
function privateText(L, page) {
  const N = (s) => L.PDFName.of(s), dict = page.node.lookup(N('PieceInfo'))?.lookup?.(N('Illustrator'))?.lookup?.(N('Private')), parts = [];
  if (!dict) return null;
  for (let i = 1; ; i++) { const s = dict.lookup(N(`AIPrivateData${i}`)); if (!s) break; parts.push(s.dict.get(N('Filter')) ? L.decodePDFRawStream(s).decode() : s.contents); }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let k = 0;
  for (const p of parts) { all.set(p, k); k += p.length; }
  const head = latin(all.subarray(0, 200000)), at = head.indexOf('%AI12_CompressedData');
  if (at < 0) return head.includes('%AI24_ZStandard_Data') ? null : head.startsWith('%!PS') ? latin(all) : null;
  const raw = L.PDFRawStream.of(L.PDFDict.withContext(page.doc.context), all.subarray(at + 20));
  raw.dict.set(N('Filter'), N('FlateDecode'));
  return latin(L.decodePDFRawStream(raw).decode());
}

// 舊檔的圖層名稱是當時系統的編碼，台灣的檔案是 Big5
const utf = (s) => { const b = Uint8Array.from(s, (c) => c.charCodeAt(0)); for (const e of ['utf-8', 'big5']) { try { return new TextDecoder(e, { fatal: true }).decode(b); } catch { /* 換下一種 */ } } return s; };
const str = (t) => utf(t.slice(1, -1).replace(/\\([0-7]{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8) & 255) : c)));
const num = (v) => { const n = +v; return Number.isFinite(n) ? n : 0; };
const f4 = (v) => String(+num(v).toFixed(4));

// 逐行翻成 PDF 的內容。每次上色前都寫出完整的顏色與線條設定，不依賴前後的狀態
function translate(text) {
  const lines = text.split(/\r\n|\r|\n/), missing = new Set(), layers = [], spots = new Map(), states = new Map(), out = [];
  const box = /%AI3_Cropmarks:\s*([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/.exec(text.slice(0, 20000)), all = /%%HiResBoundingBox:\s*([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/.exec(text.slice(0, 20000));
  const s = { fill: '0 g', line: '0 G', w: 1, J: 0, j: 0, M: 10, dash: '[]0', blend: 0, op: 1, rule: 0 };
  let path = [], deep = 0, clip = false, pend = '', closed = false, dict = 0, hide = 0, off = false, i = lines.findIndex((l) => l.startsWith('%%EndSetup')), painted = 0;
  const stack = [], groups = []; // 圖層（null 是隱藏的）；裁切群組在輸出裡的位置
  const spot = (cmyk, name, tint) => { const key = `${name}|${cmyk.join()}`; if (!spots.has(key)) spots.set(key, { id: `S${spots.size}`, name, cmyk }); return [spots.get(key).id, f4(1 - tint)]; };
  const look = () => { const key = `${s.blend}|${s.op}`; if (s.blend === 0 && s.op === 1) return ''; if (!states.has(key)) states.set(key, { id: `G${states.size}`, blend: BLEND[s.blend] || 'Normal', op: s.op }); return `/${states.get(key).id} gs `; };
  const paint = (op) => {
    if (path.length && !off && !hide) {
      const o = op.toLowerCase(), even = s.rule ? '*' : '';
      if (clip) { const v = `${path.join('\n')}\nW${even} n`; if (groups.length) out[groups.at(-1)] = `q\n${v}`; else out.push(v); } // 遮罩寫在群組內容的後面，要移到群組開頭
      if (o !== 'n') { out.push(`q ${look()}${s.fill} ${s.line} ${f4(s.w)} w ${s.J} J ${s.j} j ${f4(s.M)} M ${s.dash} d\n${path.join('\n')}\n${o === 'f' ? `f${even}` : o === 's' ? 'S' : `B${even}`} Q`); painted++; }
    }
    path = []; clip = false; pend = ''; closed = false;
  };
  let ext = null; // 有些檔案沒寫範圍，用路徑自己量
  const put = (n, op) => { path.push(`${n.map(f4).join(' ')} ${op}`); if (off || hide) return; for (let q = 0; q < n.length; q += 2) ext = ext ? [Math.min(ext[0], n[q]), Math.min(ext[1], n[q + 1]), Math.max(ext[2], n[q]), Math.max(ext[3], n[q + 1])] : [n[q], n[q + 1], n[q], n[q + 1]]; };
  for (i = i < 0 ? 0 : i + 1; i < lines.length; i++) {
    let l = lines[i];
    if (l.startsWith('%%PageTrailer')) break;
    if (l[0] === '%') {
      if (l.startsWith('%AI5_BeginRaster')) { if (!off) missing.add('點陣圖'); while (i < lines.length && !lines[i].startsWith('%AI5_EndRaster')) i++; continue; }
      if (!l.startsWith('%_')) { if (!dict) continue; } else l = l.slice(2);
    }
    if (dict || l[0] === '/') { // 附加資料，不是圖形
      if (/^\/AI11Text\b/.test(l) && !off && !hide) missing.add('文字');
      if (/^\/(Mesh|Symbol)\b/.test(l) && !off && !hide) missing.add('網格或符號');
      if (/^\/\w+ :/.test(l) && !/ ;( |$)/.test(l)) dict++; else if (/^;/.test(l)) dict = Math.max(0, dict - 1);
      continue;
    }
    const t = l.match(/\[[^\]]*\]|\((?:\\.|[^\\)])*\)|[^\s[\]()]+/g); if (!t || t.length > 400) continue;
    let a = [];
    for (const k of t) {
      if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(k) || k[0] === '[' || k[0] === '(') { a.push(k); continue; }
      const n = a.map(num);
      switch (k) {
        case 'm': if (n.length >= 2) put(n.slice(-2), 'm'); break;
        case 'L': case 'l': if (n.length >= 2 && path.length) put(n.slice(-2), 'l'); break;
        case 'C': case 'c': if (n.length >= 6 && path.length) put(n.slice(-6), 'c'); break;
        case 'V': case 'v': if (n.length >= 4 && path.length) put(n.slice(-4), 'v'); break;
        case 'Y': case 'y': if (n.length >= 4 && path.length) put(n.slice(-4), 'y'); break;
        case 'h': case 'H': break;
        case 'W': clip = true; break;
        case 'n': case 'f': case 's': case 'b': if (path.length) path.push('h'); closed = true; // 小寫：路徑是封閉的
        // eslint-disable-next-line no-fallthrough
        case 'N': case 'F': case 'S': case 'B': if (deep) pend = pend && pend !== 'N' && pend !== 'n' ? pend : k; else paint(k); break;
        case '*u': if (!deep++) { path = []; pend = ''; } break;
        case '*U': if (deep && !--deep) paint(pend || 'N'); break;
        case 'q': if (!off) { groups.push(out.length); out.push('q'); } break;
        case 'Q': if (!off && groups.length) { groups.pop(); out.push('Q'); } break;
        case '*': path = []; clip = false; break; // 參考線
        case 'k': if (n.length >= 4) s.fill = `${n.slice(-4).map(f4).join(' ')} k`; break;
        case 'K': if (n.length >= 4) s.line = `${n.slice(-4).map(f4).join(' ')} K`; break;
        case 'g': s.fill = `${f4(n.at(-1))} g`; break;
        case 'G': s.line = `${f4(n.at(-1))} G`; break;
        case 'Xa': if (n.length >= 3) s.fill = `${n.slice(-3).map(f4).join(' ')} rg`; break;
        case 'XA': if (n.length >= 3) s.line = `${n.slice(-3).map(f4).join(' ')} RG`; break;
        case 'x': case 'X': case 'Xx': case 'XX': {
          const q = a.findIndex((v) => v[0] === '('); if (q < 4) break;
          const [id, v] = spot(n.slice(0, 4), str(a[q]), Math.min(1, Math.max(0, n[q + 1] || 0)));
          if (k === 'x' || k === 'Xx') s.fill = `/${id} cs ${v} scn`; else s.line = `/${id} CS ${v} SCN`;
          break;
        }
        case 'p': case 'P': if (!off) missing.add('圖樣'); break;
        case 'Bb': if (!off) missing.add('漸層'); break;
        case 'To': if (!off) missing.add('文字'); break;
        case 'XI': case 'XG': if (!off) missing.add('點陣圖'); break;
        case 'w': s.w = n.at(-1); break;
        case 'J': s.J = n.at(-1); break;
        case 'j': s.j = n.at(-1); break;
        case 'M': s.M = Math.max(1, n.at(-1) || 1); break;
        case 'd': if (a.length >= 2) s.dash = `${a.at(-2)} ${f4(a.at(-1))}`; break;
        case 'Xy': if (n.length >= 2) { s.blend = n[0]; s.op = Math.min(1, Math.max(0, n[1])); } break;
        case 'XR': s.rule = n.at(-1); break;
        case 'Xw': hide = n.at(-1); break;
        case 'Lb': stack.push(n[0] ? { name: '' } : null); off = stack.includes(null); break;
        case 'Ln': { const y = stack.at(-1); if (y && a.length && !y.id) { y.name = str(a.at(-1)); y.id = `L${layers.length}`; layers.push(y); if (!off) { y.on = true; out.push(`/OC /${y.id} BDC`); } } break; }
        case 'LB': { const y = stack.pop(); if (y?.on) out.push('EMC'); off = stack.includes(null); break; }
        default:
      }
      a = [];
    }
  }
  return { body: out.join('\n'), painted, layers, spots: [...spots.values()], states: [...states.values()], missing: [...missing], crop: box?.slice(1).map(num), all: all?.slice(1).map(num) || (ext && [ext[0] - 9, ext[1] - 9, ext[2] + 9, ext[3] + 9]) };
}

// Illustrator 存的 EPS：座標轉換直接交給 PDF，顏色只有一個、填色與筆畫共用
function translateEps(text) {
  const lines = text.split(/\r\n|\r|\n/), missing = new Set(), out = [], spots = new Map(), names = new Map();
  const all = /%%HiResBoundingBox:\s*([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/.exec(text.slice(0, 20000)) || /%%BoundingBox:\s*([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)/.exec(text.slice(0, 20000));
  let s = { ink: ['0 g', '0 G'], w: 1, J: 0, j: 0, M: 10, dash: '[]0' }, path = [], a = [], painted = 0, def = null, i = lines.findIndex((l) => l.startsWith('%%EndPageSetup'));
  const keep = [], put = (n, k, op) => { if (n.length >= k) path.push(`${n.slice(-k).map(f4).join(' ')} ${op}`); };
  const paint = (op) => { if (path.length) { out.push(`q ${s.ink.join(' ')} ${f4(s.w)} w ${s.J} J ${s.j} j ${f4(s.M)} M ${s.dash} d\n${path.join('\n')}\n${op} Q`); painted++; } path = []; };
  for (i = i < 0 ? 0 : i + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('%%PageTrailer')) break;
    if (l.startsWith('%%BeginBinary')) { while (i < lines.length && !lines[i].startsWith('%%EndBinary')) i++; continue; }
    if (l[0] === '%' || l.length > 2000) continue;
    for (const k of l.match(/\[[^\]]*\]|\((?:\\.|[^\\)])*\)|[^\s[\]()]+/g) || []) {
      if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(k) || '[(/'.includes(k[0])) { a.push(k); continue; }
      const n = a.map(num);
      switch (k) {
        case 'mo': put(n, 2, 'm'); break;
        case 'li': if (path.length) put(n, 2, 'l'); break;
        case 'cv': if (path.length) put(n, 6, 'c'); break;
        case 'cp': if (path.length) path.push('h'); break;
        case 'np': path = []; break;
        case 'clp': case 'eclp': if (path.length) out.push(`${path.join('\n')}\nW${k[0] === 'e' ? '*' : ''} n`); path = []; break;
        case 'f': paint('f'); break;
        case 'ef': paint('f*'); break;
        case '@': paint('S'); break;
        case 'gsave': keep.push({ ...s }); out.push('q'); break;
        case 'grestore': if (keep.length) { s = keep.pop(); out.push('Q'); } path = []; break;
        case 'ct': { const m = (a.at(-1) || '').replace(/[[\]]/g, ' ').trim().split(/\s+/).map(num); if (m.length === 6) out.push(`${m.map(f4).join(' ')} cm`); break; }
        case 'translate': if (n.length >= 2) out.push(`1 0 0 1 ${n.slice(-2).map(f4).join(' ')} cm`); break;
        case 'scale': if (n.length >= 2) out.push(`${f4(n.at(-2))} 0 0 ${f4(n.at(-1))} 0 0 cm`); break;
        case 'lw': s.w = n.at(-1); break;
        case 'lc': s.J = n.at(-1); break;
        case 'lj': s.j = n.at(-1); break;
        case 'ml': s.M = Math.max(1, n.at(-1) || 1); break;
        case 'dsh': if (a.length >= 2) s.dash = `${a.at(-2)} ${f4(a.at(-1))}`; break;
        case 'nzopmsc': // 設成疊印的顏色，刀模線常常這樣設
        case 'cmyk': if (n.length >= 4) { const v = n.slice(-4).map(f4).join(' '); s.ink = [`${v} k`, `${v} K`]; } break;
        case 'gry': s.ink = [`${f4(n.at(-1))} g`, `${f4(n.at(-1))} G`]; break;
        case 'rgb': if (n.length >= 3) { const v = n.slice(-3).map(f4).join(' '); s.ink = [`${v} rg`, `${v} RG`]; } break;
        // 特別色：先定義名稱與替代色、記在代號底下，之後用代號取出來
        case '<<': if (!def) def = { key: a.at(-1), at: a.length }; break;
        case '>>': if (def) { const g = (w) => { const q = a.indexOf(w, def.at); return q < 0 ? null : a[q + 1]; }, nm = g('/Name'), c = g('/Components'); if (nm?.[0] === '(' && c) names.set(def.key, { name: str(nm), cmyk: c.replace(/[[\]]/g, ' ').trim().split(/\s+/).map(num) }); def = null; } break;
        case 'sepcs': { const q = names.get(a.findLast((v) => v[0] === '/' && names.has(v))); if (q?.cmyk.length === 4) { if (!spots.has(q.name)) spots.set(q.name, { id: `S${spots.size}`, ...q }); const id = spots.get(q.name).id; s.sep = id; s.ink = [`/${id} cs 1 scn`, `/${id} CS 1 SCN`]; } break; }
        case 'sep': if (s.sep && n.length) s.ink = [`/${s.sep} cs ${f4(n.at(-1))} scn`, `/${s.sep} CS ${f4(n.at(-1))} SCN`]; break;
        case 'img': case 'idximg': case 'image': case 'imagemask': missing.add('點陣圖'); while (i < lines.length - 1 && !/~>\s*$|^%%EndBinary/.test(lines[i])) i++; break;
        case 'sh': case 'xsh': case 'xshow': case 'ashow': case 'show': missing.add('文字'); break;
        case 'shfill': missing.add('漸層'); break;
        case '//': case 'null': case 'true': case 'false': if (def) a.push(k); continue;
        default: if (def) continue;
      }
      if (!def) a = [];
    }
  }
  while (keep.pop()) out.push('Q');
  return { body: out.join('\n'), painted, layers: [], spots: [...spots.values()], states: [], missing: [...missing], crop: null, all: all?.slice(1).map(num) };
}
// 不是 PDF、直接就是文字的 AI／EPS；Windows 存的 EPS 前面多一段預覽圖的索引
export async function isPlainAi(file) {
  const h = latin(new Uint8Array(await file.slice(0, 4096).arrayBuffer()));
  return !h.includes('%PDF-') && (h.startsWith('%!PS-Adobe') || h.startsWith('\xC5\xD0\xD3\xC6'));
}
async function plainText(file) {
  if (file.size > 300e6) throw new Error('這個檔案太大，瀏覽器讀不動。請把要用的刀模另存成 PDF 或 SVG 再上傳。');
  let b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0xC5) { const v = new DataView(b.buffer); b = b.subarray(v.getUint32(4, true), v.getUint32(4, true) + v.getUint32(8, true)); }
  const text = latin(b), eps = /[\d.] mo[\r\n]/.test(text.slice(Math.max(0, text.indexOf('%%EndPageSetup'))));
  if (!eps && !/%%Creator: ?Adobe Illustrator/.test(text.slice(0, 4096))) return null;
  return eps ? translateEps(text) : translate(text);
}

// 不是這種檔案時回傳 null；是的話回傳 { file（一頁的 PDF）, missing（讀不到的內容） }
const done = new WeakMap();
export function aiToPdf(file) {
  if (!/\.(ai|eps)$/i.test(file.name || '')) return Promise.resolve(null);
  if (!done.has(file)) { const p = convert(file); done.set(file, p); p.catch(() => done.delete(file)); }
  return done.get(file);
}
async function convert(file) {
  const L = await loadPdfTools();
  if (await isPlainAi(file)) {
    const r = await plainText(file);
    if (!r?.painted || !r.all) throw new Error(`這個 ${file.name.split('.').pop().toUpperCase()} 檔讀不到圖形。${HINT}`);
    return build(L, r, r.crop && r.crop[2] - r.crop[0] > 1 ? r.crop : r.all, file);
  }
  let src, stub;
  try { src = await L.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }); stub = isStub(L, src.getPage(0)); } catch { return null; } // 讀不懂就照一般的 PDF 處理
  if (!stub) return null;
  let r = null;
  try { const t = privateText(L, src.getPage(0)); r = t && translate(t); } catch { r = null; }
  if (!r?.painted) throw new Error(`這個 AI 檔沒有附上 PDF 內容，讀不到圖形。${HINT}`);
  // 多個工作區域時沒辦法分開，改用全部內容的範圍
  const b = src.getPageCount() > 1 || !r.crop || r.crop[2] - r.crop[0] < 1 ? r.all : r.crop;
  return build(L, r, b, file);
}
// 翻好的內容包成一頁的 PDF
async function build(L, r, b, file) {
  if (!b || !(b[2] - b[0] > 1) || !(b[3] - b[1] > 1)) throw new Error(`這個 AI 檔沒有附上 PDF 內容，讀不到圖形。${HINT}`);
  const doc = await L.PDFDocument.create({ updateMetadata: false }), c = doc.context, page = doc.addPage([b[2] - b[0], b[3] - b[1]]), N = (s) => L.PDFName.of(s);
  page.setMediaBox(b[0], b[1], b[2] - b[0], b[3] - b[1]);
  const props = {}, ext = {}, cs = {}, ocgs = [];
  for (const y of r.layers) { const ref = c.register(c.obj({ Type: 'OCG', Name: L.PDFHexString.fromText(y.name) })); props[y.id] = ref; ocgs.push(ref); }
  for (const g of r.states) ext[g.id] = c.obj({ ca: g.op, CA: g.op, BM: g.blend });
  for (const q of r.spots) cs[q.id] = c.obj([N('Separation'), N(q.name || 'Spot'), N('DeviceCMYK'), c.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: q.cmyk, N: 1 })]);
  page.node.set(N('Resources'), c.obj({ Properties: props, ExtGState: ext, ColorSpace: cs }));
  page.node.set(N('Contents'), c.register(c.flateStream(r.body)));
  if (ocgs.length) doc.catalog.set(N('OCProperties'), c.obj({ OCGs: ocgs, D: { Order: ocgs, ON: ocgs } }));
  return { file: new File([await doc.save({ useObjectStreams: false })], file.name.replace(/\.(ai|eps)$/i, '.pdf'), { type: 'application/pdf' }), missing: r.missing };
}
