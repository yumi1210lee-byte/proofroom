// 專案的保存：自動存在瀏覽器（IndexedDB），以及匯出／匯入成一個專案檔。
// 內容是 { doc, files }：doc 為純設定（JSON），files 為 doc 用到的圖稿（代號 → { blob, src?, name, … }）
const DB = 'proofroom', VERSION = 1;
export const FILE_EXT = '.proofroom';

let dbp = null;
function open() {
  dbp ||= new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('docs'); q.result.createObjectStore('files'); };
    q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); dbp = null; }; res(q.result); };
    q.onerror = () => rej(q.error);
    q.onblocked = () => rej(new Error('blocked'));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
const ask = (q) => new Promise((res, rej) => { q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });

// key：每個類別頁各存一份
export async function saveLocal(key, doc, files) {
  const db = await open(), t = db.transaction(['docs', 'files'], 'readwrite'), fs = t.objectStore('files');
  const done = new Promise((res, rej) => { t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error || new Error('save')); });
  t.objectStore('docs').put({ v: VERSION, time: Date.now(), doc }, key);
  const have = new Set((await ask(fs.getAllKeys())).filter((k) => k.startsWith(`${key}/`)));
  for (const [id, f] of files) if (!have.delete(`${key}/${id}`)) fs.put(f, `${key}/${id}`);
  for (const k of have) fs.delete(k); // 已經換掉的圖稿
  return done;
}
export async function loadLocal(key) {
  const db = await open(), t = db.transaction(['docs', 'files']);
  const rec = await ask(t.objectStore('docs').get(key));
  if (!rec || rec.v !== VERSION) return null;
  const fs = t.objectStore('files'), files = new Map();
  for (const k of await ask(fs.getAllKeys())) if (k.startsWith(`${key}/`)) files.set(k.slice(key.length + 1), await ask(fs.get(k)));
  return { doc: rec.doc, files, time: rec.time };
}

const toDataURL = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
function toBlob(url) {
  const m = /^data:([\w/+.-]*);base64,([A-Za-z0-9+/=]*)$/.exec(url);
  if (!m) throw new Error('bad');
  const s = atob(m[2]), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new Blob([b], { type: m[1] });
}

export async function packProject(cat, doc, files) {
  const out = {}, src = new Map(); // 同一份 PDF 的多頁共用一個原始檔
  for (const [id, f] of files) {
    if (f.src && !src.has(f.src)) src.set(f.src, { key: `s${src.size}`, data: await toDataURL(f.src) });
    out[id] = { ...f, blob: await toDataURL(f.blob), ...(f.src ? { src: src.get(f.src).key } : {}) };
  }
  const sources = Object.fromEntries([...src.values()].map((s) => [s.key, s.data]));
  return new Blob([JSON.stringify({ app: 'proofroom', v: VERSION, cat, saved: new Date().toISOString(), doc, files: out, sources })], { type: 'application/json' });
}

// 專案檔可能是別人給的：設定裡只允許代號、色碼、數字這類短字串，其他一律不收
function safe(v, depth = 0) {
  if (v === null || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return v.length <= 48 && /^[\w#.:+-]*$/.test(v);
  if (typeof v !== 'object' || depth > 8) return false;
  return Object.entries(v).every(([k, x]) => k !== '__proto__' && /^[\w:.+-]{1,48}$/.test(k) && safe(x, depth + 1));
}
// 備註是自由文字，另外檢查（顯示時會跳脫）
export const safeDoc = (doc) => !!doc && typeof doc === 'object' && safe({ ...doc, spec: { ...doc.spec, note: '' } }) && String(doc.spec?.note ?? '').length <= 500;

// 自訂刀模的線條設定（用途、改過的線）也可能是別人給的，格式不對的就不要
export function safeDie(q) {
  const map = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 500).filter(([k, v]) => k.length <= 200 && typeof v === 'string' && /^[\w-]{0,24}$/.test(v)));
  const segs = (l) => (Array.isArray(l) ? l.slice(0, 20000).filter((s) => Array.isArray(s) && s.length === 4 && s.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5)) : []);
  const n = (v) => (Number.isFinite(v) && v > 0 && v < 1e4 ? v : 0), word = (v) => (typeof v === 'string' && /^[\w-]{0,48}$/.test(v) ? v : null);
  return { page: Math.floor(n(q?.page)), roles: map(q?.roles), uses: map(q?.uses), edits: { cut: segs(q?.edits?.cut), fold: segs(q?.edits?.fold), none: segs(q?.edits?.none) }, paper: word(q?.paper), w: n(q?.w), dw: n(q?.dw), useArt: q?.useArt !== false, part: Array.isArray(q?.part) && q.part.length === 2 && q.part.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5) ? q.part : 'all', artId: word(q?.artId) };
}

export async function unpackProject(file) {
  const bad = new Error('這不是 Proofroom 的專案檔，或檔案已經損壞。');
  let j;
  try { j = JSON.parse(await file.text()); } catch { throw bad; }
  if (j?.app !== 'proofroom' || !safeDoc(j.doc)) throw bad;
  if (j.v > VERSION) throw new Error('這個專案檔是較新版本存的，請重新整理網頁後再開啟。');
  try {
    const sources = Object.fromEntries(Object.entries(j.sources || {}).map(([k, d]) => [k, toBlob(d)]));
    const files = new Map(Object.entries(j.files || {}).map(([id, f]) => [id, {
      blob: toBlob(f.blob), name: String(f.name || '圖稿').slice(0, 200),
      ...(f.die ? { die: safeDie(f.die) } : {}), ...(f.phys ? { phys: { w: +f.phys.w || 1, h: +f.phys.h || 1 } } : {}), ...(f.vector ? { vector: true } : {}),
      ...(sources[f.src] ? { src: sources[f.src], page: +f.page || 1, pages: +f.pages || 1 } : {}),
    }]));
    return { cat: /^\w+$/.test(j.cat) ? j.cat : null, doc: j.doc, files };
  } catch { throw bad; }
}
