// 沒有勾「建立 PDF 相容檔案」的 AI 檔：PDF 頁面只剩一張提示文字，圖形存在 Illustrator 自己的資料段裡（文字格式、已壓縮）。
// 這裡把看得懂的部分（路徑、填色、筆畫、特別色、透明度、裁切、圖層）改寫成一般 PDF，後面就能照原本的流程讀取；
// 文字、點陣圖、漸層這些讀不到，記在 missing 讓介面提醒。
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

const utf = (s) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch { return s; } };
const str = (t) => utf(t.slice(1, -1).replace(/\\([0-7]{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)));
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
  const put = (n, op) => path.push(`${n.map(f4).join(' ')} ${op}`);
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
  return { body: out.join('\n'), painted, layers, spots: [...spots.values()], states: [...states.values()], missing: [...missing], crop: box?.slice(1).map(num), all: all?.slice(1).map(num) };
}

// 不是這種檔案時回傳 null；是的話回傳 { file（一頁的 PDF）, missing（讀不到的內容） }
const done = new WeakMap();
export function aiToPdf(file) {
  if (!/\.ai$/i.test(file.name || '')) return Promise.resolve(null);
  if (!done.has(file)) { const p = convert(file); done.set(file, p); p.catch(() => done.delete(file)); }
  return done.get(file);
}
async function convert(file) {
  const L = await loadPdfTools();
  let src, stub;
  try { src = await L.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }); stub = isStub(L, src.getPage(0)); } catch { return null; } // 讀不懂就照一般的 PDF 處理
  if (!stub) return null;
  let r = null;
  try { const t = privateText(L, src.getPage(0)); r = t && translate(t); } catch { r = null; }
  if (!r?.painted) throw new Error(`這個 AI 檔沒有附上 PDF 內容，讀不到圖形。${HINT}`);
  // 多個工作區域時沒辦法分開，改用全部內容的範圍
  const b = src.getPageCount() > 1 || !r.crop || r.crop[2] - r.crop[0] < 1 ? r.all : r.crop;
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
  return { file: new File([await doc.save({ useObjectStreams: false })], file.name.replace(/\.ai$/i, '.pdf'), { type: 'application/pdf' }), missing: r.missing };
}
