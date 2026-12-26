// 檔案檢查的介面：選檔、結果清單、分色預覽。判斷都在 preflight.js
import { fillMenu } from './catalog.js';
import { openFile, trimOf, judge, mm, MM } from './preflight.js';
import { findDie, ROLES } from './diecheck.js';

const $ = (s) => document.querySelector(s);
const el = (t, a = {}, h) => { const e = document.createElement(t); for (const [k, v] of Object.entries(a)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== null && v !== false) e.setAttribute(k, v); } if (h !== undefined) e.innerHTML = h; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let doc = null, page = 0, view = 'view', results = [], picked = null, shots = new Map(), job = 0;
const set = { mode: 'auto', w: 0, h: 0, limit: 300, roles: {} };
const MAX_PAGES = 60;

/* ---------- 開檔與分析 ---------- */

const busy = (t) => { $('#busy').hidden = !t; if (t) $('#busy-t').textContent = t; };
const breathe = () => new Promise((r) => setTimeout(r, 16)); // 讓畫面有機會更新
let toastTimer = 0;
function toast(t) { const b = $('#toast'); b.textContent = t; b.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { b.hidden = true; }, 2600); }

async function open(file) {
  const my = ++job;
  $('#err').hidden = true;
  busy('讀取檔案中');
  try {
    await breathe();
    const d = await openFile(file);
    if (my !== job) return;
    doc = d; page = 0; view = 'view'; results = []; picked = null; shots.clear();
    set.roles = {}; set.mode = 'auto'; $('#trim-mode').value = 'auto'; $('#trim-dims').hidden = true;
    await analyse(my);
    if (my !== job) return;
    for (const id of ['#pv', '#foot', '#report', '#views', '#copy', '#swap']) $(id).hidden = false;
    $('#intro').hidden = $('#drop').hidden = true;
    $('#f-name').textContent = d.name;
    fit(); draw();
    rest(my);
  } catch (e) {
    if (my !== job) return;
    console.warn(e);
    const m = /[\u4e00-\u9fff]/.test(e.message) ? e.message : '這個檔案的內容無法分析，請另存成新的 PDF 再試一次。';
    if (doc) toast(m); else { $('#err').textContent = m; $('#err').hidden = false; }
  } finally { if (my === job) busy(''); }
}

// 算好的畫面只留最近幾頁，頁數多時不佔記憶體
// 分色版不含刀模線；改了哪些線是刀模線，分色版要重算
async function shot(i, die) {
  const skip = die?.on ? die.items : null, sig = skip ? [...skip].map((o) => o.i).sort((a, b) => a - b).join() : '', old = shots.get(i);
  if (old?.sig === sig) { shots.delete(i); shots.set(i, old); return old; }
  const s = await doc.render(i, skip, old);
  s.views = {}; s.sig = sig;
  shots.set(i, s);
  for (const k of shots.keys()) { if (shots.size <= 4) break; if (k !== page) shots.delete(k); }
  return s;
}
// 刀模線認不出來時照一般印刷品檢查，不影響其他項目
function dieOf(info) { try { return findDie(info, set.roles); } catch (e) { console.warn(e); return null; } }
async function judgePage(i) {
  const info = doc.inspect(i), die = dieOf(info), r = await shot(i, die), trim = die?.on ? { box: die.box, how: '刀線的外圍（展開尺寸）' } : trimOf(info, set);
  return { info, trim, die, ...judge(doc, info, r, trim, set, die) };
}
async function analyse(my) {
  busy(doc.count > 1 ? `檢查第 ${page + 1} 頁` : '檢查中');
  await breathe();
  const r = await judgePage(page);
  if (my !== job) return;
  results[page] = r;
}
// 其他頁在背景一頁一頁檢查，先看得到第一頁的結果
async function rest(my) {
  for (let i = 0; i < Math.min(doc.count, MAX_PAGES); i++) {
    if (results[i]) continue;
    await breathe();
    try { const r = await judgePage(i); if (my !== job) return; results[i] = r; } catch (e) { console.warn(e); if (my !== job) return; results[i] = { failed: true, list: [] }; }
    renderPages(); renderVerdict();
  }
}
async function redo() {
  const my = ++job;
  results = []; picked = null;
  try { await analyse(my); if (my !== job) return; draw(); rest(my); } catch (e) { console.warn(e); toast('重新檢查失敗，請再試一次'); } finally { if (my === job) busy(''); }
}
async function goPage(i) {
  if (i < 0 || i >= doc.count || i === page) return;
  page = i; picked = null;
  const my = job;
  if (!results[i] || !shots.has(i)) { busy(`檢查第 ${i + 1} 頁`); await breathe(); try { if (results[i] && !results[i].failed) await shot(i, results[i].die); else results[i] = await judgePage(i); } catch (e) { console.warn(e); toast('這一頁無法顯示'); } if (my === job) busy(''); }
  if (page !== i) return;
  if (!tabs().some(([k]) => k === view)) view = 'view';
  fit(); draw();
}

/* ---------- 左側結果 ---------- */

const LV = { warn: '需要修正', note: '建議確認', tip: '供參考', ok: '通過' };
const count = (r, lv) => r?.list.filter((x) => x.lv === lv).length || 0;
function renderVerdict() {
  const done = results.filter(Boolean), w = done.reduce((n, r) => n + count(r, 'warn'), 0), t = done.reduce((n, r) => n + count(r, 'note'), 0), v = $('#verdict'), wait = Math.min(doc.count, MAX_PAGES) - done.length;
  const main = w ? `${w} 項需要修正` : t ? '沒有必須修正的問題' : '沒有發現問題';
  const sub = [t && `${t} 項建議確認`, doc.count > 1 && (wait > 0 ? `還有 ${wait} 頁檢查中` : `共 ${doc.count} 頁`), doc.count > MAX_PAGES && `只檢查前 ${MAX_PAGES} 頁`].filter(Boolean).join('・');
  v.className = `verdict ${w ? 'warn' : t ? 'note' : 'ok'}`;
  v.innerHTML = `<i aria-hidden="true"></i><b>${main}</b>${sub ? `<small>${sub}</small>` : ''}`;
}
function renderReport() {
  const r = results[page], box = $('#issues');
  if (!r || r.failed) { box.innerHTML = '<p class="hint">這一頁無法分析，請另存成新的 PDF 再試一次。</p>'; return; }
  const T = r.trim.box, m = r.info.media;
  renderDie(r);
  $('#f-meta').textContent = `${doc.kind === 'pdf' ? `PDF・${doc.count} 頁` : `${doc.px[0]} × ${doc.px[1]} px`}・${doc.size > 1e6 ? `${(doc.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(doc.size / 1e3))} KB`}`;
  $('#trim-note').innerHTML = `${r.die?.on ? '展開' : '成品'} ${mm(T[2] - T[0])} × ${mm(T[3] - T[1])} mm・頁面 ${mm(m[2] - m[0])} × ${mm(m[3] - m[1])} mm<br><span class="${r.trim.unsure ? 'warn' : ''}">${esc(r.trim.how)}${r.trim.unsure ? '，請確認' : ''}</span>`;
  box.replaceChildren();
  const sizes = new Set(results.filter((q) => q?.trim).map((q) => `${Math.round((q.trim.box[2] - q.trim.box[0]) / MM)}×${Math.round((q.trim.box[3] - q.trim.box[1]) / MM)}`));
  if (sizes.size > 1) box.append(el('p', { class: 'hint chk note' }, `<i aria-hidden="true"></i><span>每一頁的成品尺寸不一樣（${[...sizes].slice(0, 4).join('、')}），同一份印件通常要相同。</span>`));
  for (const lv of ['warn', 'note', 'tip', 'ok']) {
    const list = r.list.filter((x) => x.lv === lv);
    if (!list.length) continue;
    const g = lv === 'ok' ? el('details', { class: 'iss-ok' }, `<summary>${LV.ok} ${list.length} 項</summary>`) : el('div', { class: 'iss-g' }, `<div class="grp-label">${LV[lv]}</div>`);
    for (const x of list) {
      const has = x.boxes?.length || x.px?.length || x.view, on = picked === x.id;
      const c = el(has ? 'button' : 'div', { class: `iss ${lv}`, ...(has ? { type: 'button', 'aria-pressed': String(on), onclick: () => pick(x) } : {}) },
        `<i aria-hidden="true"></i><span><b>${esc(x.title)}</b><small>${esc(x.text)}</small>${x.fix ? `<em>${esc(x.fix)}</em>` : ''}</span>`);
      g.append(c);
    }
    box.append(g);
  }
}
// 刀模線：列出檔案裡的線條，標示哪些是刀線、哪些是折線，可以改
function renderDie(r) {
  const box = $('#die'), d = r.die, on = !!d?.on;
  $('#trim-row').hidden = on; $('#trim-dims').hidden = on || set.mode !== 'custom';
  box.hidden = !d;
  if (!d) return;
  const open = box.querySelector('details')?.open ?? false, state = on ? (d.sure || d.touched ? '已找到' : '自動判斷，請確認') : d.touched ? '不檢查' : '沒有找到';
  const w = el('details', open ? { open: '' } : {}, `<summary><span>刀模線</span><b class="${on && !d.sure && !d.touched ? 'warn' : ''}">${state}</b></summary>`);
  if (!on) w.append(el('p', { class: 'hint' }, '檔案裡如果有刀模，指定哪一種線是刀線，就會沿著刀線檢查出血與安全距離。'));
  for (const g of d.groups) {
    const id = `die-${d.groups.indexOf(g)}`, row = el('div', { class: 'die-row' }, `<svg viewBox="0 0 34 10" aria-hidden="true"><path d="M1 5h32" stroke="${g.css}"${g.dash ? ' stroke-dasharray="5 3"' : ''}/></svg><label for="${id}">${esc(g.layer || g.label)}<small>${g.layer ? `${esc(g.label)}・` : ''}${g.dash ? '虛線' : '實線'}・${Math.round(g.len / MM).toLocaleString()} mm</small></label>`);
    const s = el('select', { id }, Object.entries(ROLES).map(([k, n]) => `<option value="${k}"${k === g.role ? ' selected' : ''}>${n}</option>`).join(''));
    s.addEventListener('change', () => { set.roles = { ...set.roles, [g.key]: s.value }; redo(); });
    row.append(s); w.append(row);
  }
  box.replaceChildren(w);
}
// 點一項：在畫面上框出位置，需要時切到對應的檢視
function pick(x) {
  const off = picked === x.id;
  picked = off ? null : x.id;
  view = off ? 'view' : x.view && tabs().some(([k]) => k === x.view) ? x.view : 'view';
  draw();
  if (!off && innerWidth <= 900) scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------- 檢視 ---------- */

function tabs() {
  const m = results[page]?.m;
  if (!m) return [['view', '完稿']];
  const cmyk = m.ink > 0.0005;
  return [['view', '完稿'], ...(cmyk ? [['tac', '總墨量'], ['c', 'C'], ['m', 'M'], ['y', 'Y'], ['k', 'K']] : []), ...(m.rgb > 0 ? [['rgb', 'RGB']] : []), ...(m.spot > 0 ? [['spot', '特別色']] : [])];
}
function renderTabs() {
  $('#views').replaceChildren(...tabs().map(([k, n]) => el('button', { role: 'tab', 'aria-selected': String(k === view), onclick: () => { view = k; draw(); } }, n)));
}
const INK = { c: [0, 160, 220], m: [225, 0, 125], y: [250, 215, 0], k: [25, 25, 27] };
// 分色與墨量圖：從分色版換算，算過的留著
function viewCanvas(s) {
  if (view === 'view') return s.view;
  const key = view === 'tac' ? `tac${set.limit}` : view;
  if (s.views[key]) return s.views[key];
  const w = s.cmy.width, h = s.cmy.height, A = s.cmy.getContext('2d').getImageData(0, 0, w, h).data, B = s.key.getContext('2d').getImageData(0, 0, w, h).data, V = s.view.getContext('2d').getImageData(0, 0, w, h).data;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), o = x.createImageData(w, h), D = o.data, ch = { c: 0, m: 1, y: 2 }[view], ink = INK[view];
  for (let i = 0; i < D.length; i += 4) {
    let r, g, b;
    if (ink) { const t = (255 - (view === 'k' ? B[i] : A[i + ch])) / 255; r = 255 + (ink[0] - 255) * t; g = 255 + (ink[1] - 255) * t; b = 255 + (ink[2] - 255) * t; } else if (view === 'tac') {
      const t = (1020 - A[i] - A[i + 1] - A[i + 2] - B[i]) / 2.55;
      if (t > set.limit + 1) { r = 226; g = 60; b = 40; } else { const k = t / set.limit; r = g = b = 255 - 175 * k; if (t > set.limit - 40) { r += 60; g += 25; b -= 40; } }
    } else {
      const l = 255 - (255 - (V[i] * 0.3 + V[i + 1] * 0.59 + V[i + 2] * 0.11)) * 0.35, hit = view === 'rgb' ? B[i + 1] < 128 ? 1 : 0 : (255 - B[i + 2]) / 255;
      r = l + (232 - l) * hit * 0.85; g = l + (74 - l) * hit * 0.85; b = l + (40 - l) * hit * 0.85;
    }
    D[i] = r; D[i + 1] = g; D[i + 2] = b; D[i + 3] = 255;
  }
  x.putImageData(o, 0, 0);
  return (s.views[key] = c);
}
const LEGEND = {
  view: '<i class="ln trim"></i>裁切線 <i class="ln bleed"></i>出血 3 mm <i class="ln safe"></i>安全範圍 3 mm',
  die: '<i class="ln trim"></i>刀線 <i class="ln fold"></i>折線 <i class="bx band"></i>內外各 3 mm',
  tac: () => `<i class="bx" style="background:#e23c28"></i>超過 ${set.limit}% <i class="bx" style="background:#b0846a"></i>接近上限 <i class="bx" style="background:#999"></i>正常`,
  rgb: '<i class="bx" style="background:#e84a28"></i>RGB 物件的位置，沒有 CMYK 數值',
  spot: '<i class="bx" style="background:#e84a28"></i>特別色的位置',
};
function draw() {
  const s = shots.get(page), r = results[page];
  renderTabs(); renderPages(); renderVerdict(); renderReport();
  if (!s || !r || r.failed) return;
  const cv = $('#cv'), src = viewCanvas(s);
  if (cv.width !== src.width || cv.height !== src.height) { cv.width = src.width; cv.height = src.height; }
  cv.getContext('2d').drawImage(src, 0, 0);
  const w = cv.width, h = cv.height, T = s.toPx(r.trim.box), u = s.scale * MM, rect = (b, c) => `<rect class="${c}" x="${b[0]}" y="${b[1]}" width="${Math.max(1, b[2] - b[0])}" height="${Math.max(1, b[3] - b[1])}"/>`, grow = (d) => [T[0] - d, T[1] - d, T[2] + d, T[3] + d];
  const x = r.list.find((q) => q.id === picked), pad = 0.6 * u;
  const marks = [...(x?.boxes || []).map((b) => { const q = s.toPx(b); return [q[0] - pad, q[1] - pad, q[2] + pad, q[3] + pad]; }), ...(x?.px || [])];
  const B = grow(3 * u);
  const ov = $('#ov');
  ov.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const die = r.die?.on ? r.die : null, path = (l, c) => { let d = ''; for (const q of l.slice(0, 12000)) { const a = s.toPx([q[0], q[1], q[0], q[1]]), b = s.toPx([q[2], q[3], q[2], q[3]]); d += `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; } return `<path class="${c}" d="${d}"${c === 'band' ? ` style="stroke-width:${(6 * u).toFixed(1)}"` : ''}/>`; };
  if (die) ov.innerHTML = (view === 'view' && !picked ? path(die.cut, 'band') : '') + path(die.cut, 'trim') + path(die.fold, 'fold') + marks.map((b) => rect(b, 'hit')).join('');
  else ov.innerHTML = `<path class="out" fill-rule="evenodd" d="M${-w} ${-h}h${w * 3}v${h * 3}h${-w * 3}zM${B[0]} ${B[1]}V${B[3]}H${B[2]}V${B[1]}z"/>` + rect(B, 'bleed') + rect(grow(-3 * u), 'safe') + rect(T, 'trim') + marks.map((b) => rect(b, 'hit')).join('');
  const lg = view === 'view' && die ? LEGEND.die : LEGEND[view], box = $('#legend');
  box.hidden = !lg;
  if (lg) box.innerHTML = (typeof lg === 'function' ? lg() : lg) + (die && view === 'tac' ? '<span>刀模線不列入</span>' : '');
}
function renderPages() {
  const box = $('#pages');
  box.hidden = doc.count < 2;
  if (doc.count < 2) return;
  box.replaceChildren(...Array.from({ length: Math.min(doc.count, MAX_PAGES) }, (_, i) => {
    const r = results[i], lv = !r ? 'wait' : r.failed || count(r, 'warn') ? 'warn' : count(r, 'note') ? 'note' : 'ok';
    return el('button', { type: 'button', class: `pg ${lv}`, 'aria-current': i === page ? 'page' : null, 'aria-label': `第 ${i + 1} 頁`, onclick: () => goPage(i) }, `${i + 1}<i aria-hidden="true"></i>`);
  }));
  box.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/* ---------- 縮放、移動、讀油墨值 ---------- */

let z = 1, base = 1, px = 0, py = 0;
function place() {
  const cv = $('#cv'), P = $('#pv').getBoundingClientRect(), w = cv.width * base * z, h = cv.height * base * z;
  const mx = Math.max(0, (w - P.width) / 2 + 40), my = Math.max(0, (h - P.height) / 2 + 40);
  px = z <= 1 ? 0 : Math.max(-mx, Math.min(mx, px)); py = z <= 1 ? 0 : Math.max(-my, Math.min(my, py));
  const q = $('#pv-in');
  q.style.width = `${w}px`; q.style.height = `${h}px`;
  q.style.transform = `translate(${(P.width - w) / 2 + px}px, ${(P.height - h) / 2 + py}px)`;
}
function fit() {
  const s = shots.get(page), P = $('#pv').getBoundingClientRect();
  if (!s || !P.width) return;
  const w = s.view.width, h = s.view.height, cv = $('#cv');
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } // 設尺寸會清空畫布，沒變就不動
  base = Math.min((P.width - 48) / w, (P.height - 48) / h);
  z = 1; px = py = 0;
  place();
}
function zoom(k, x, y) {
  const P = $('#pv').getBoundingClientRect(), old = z;
  z = Math.max(1, Math.min(16, z * k));
  const f = z / old, cx = (x ?? P.left + P.width / 2) - P.left - P.width / 2, cy = (y ?? P.top + P.height / 2) - P.top - P.height / 2;
  px = cx - (cx - px) * f; py = cy - (cy - py) * f;
  place();
}
function readInk(e) {
  const s = shots.get(page), cv = $('#cv'), b = cv.getBoundingClientRect(), box = $('#ink');
  const x = Math.floor(((e.clientX - b.left) / b.width) * cv.width), y = Math.floor(((e.clientY - b.top) / b.height) * cv.height);
  if (!s || x < 0 || y < 0 || x >= cv.width || y >= cv.height) { box.innerHTML = '<span class="idle">移到畫面上看油墨數值</span>'; return; }
  const a = s.cmy.getContext('2d').getImageData(x, y, 1, 1).data, k = s.key.getContext('2d').getImageData(x, y, 1, 1).data, p = (v) => Math.round((255 - v) / 2.55);
  if (k[1] < 128) { box.innerHTML = '<b>RGB</b> 物件，還沒有 CMYK 數值'; return; }
  const v = [p(a[0]), p(a[1]), p(a[2]), p(k[0])], t = v.reduce((q, w) => q + w, 0), sp = p(k[2]);
  box.innerHTML = `${['C', 'M', 'Y', 'K'].map((n, i) => `<span><i class="${n}"></i>${v[i]}</span>`).join('')}<span class="${t > set.limit ? 'over' : ''}">共 ${t}%</span>${sp ? `<span>特別色 ${sp}%</span>` : ''}`;
}
{
  const pv = $('#pv'), pts = new Map();
  let gap = 0;
  pv.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY); }, { passive: false });
  pv.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); if (z > 1 || pts.size > 1 || e.pointerType === 'mouse') pv.setPointerCapture(e.pointerId); gap = 0; readInk(e); });
  pv.addEventListener('pointermove', (e) => {
    readInk(e);
    const last = pts.get(e.pointerId); if (!last) return;
    pts.set(e.pointerId, e);
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (gap) zoom(d / gap, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); gap = d; } else if (z > 1) { px += e.clientX - last.clientX; py += e.clientY - last.clientY; place(); }
  });
  for (const n of ['pointerup', 'pointercancel']) pv.addEventListener(n, (e) => { pts.delete(e.pointerId); gap = 0; });
  pv.addEventListener('dblclick', (e) => (z > 1 ? fit() : zoom(4, e.clientX, e.clientY)));
  new ResizeObserver(() => { if (doc) fit(); }).observe(pv);
}
$('#zi').addEventListener('click', () => zoom(1.6)); $('#zo').addEventListener('click', () => zoom(1 / 1.6)); $('#zf').addEventListener('click', fit);

/* ---------- 選檔、設定、複製 ---------- */

for (const id of ['#file', '#file2']) $(id).addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); });
const st = document.body;
st.addEventListener('dragover', (e) => { e.preventDefault(); $('#stage').classList.add('drag'); });
st.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#stage').classList.remove('drag'); });
st.addEventListener('drop', (e) => { e.preventDefault(); $('#stage').classList.remove('drag'); const f = e.dataTransfer.files[0]; if (f) open(f); });
for (const [id, name, title] of [['#sample', 'check-sample', '名片範例.pdf'], ['#sample2', 'check-box', '盒型刀模範例.pdf']]) $(id).addEventListener('click', async () => {
  try {
    const inl = document.getElementById(`asset-${name}`);
    const data = inl ? Uint8Array.from(atob(inl.textContent.trim()), (c) => c.charCodeAt(0)) : await fetch(`samples/${name}.pdf`).then((r) => { if (!r.ok) throw new Error(); return r.arrayBuffer(); });
    open(new File([data], title, { type: 'application/pdf' }));
  } catch { $('#err').textContent = '範例下載失敗，請確認網路後再試一次。'; $('#err').hidden = false; }
});
$('#trim-mode').addEventListener('change', (e) => {
  set.mode = e.target.value;
  const c = set.mode === 'custom', T = results[page]?.trim.box;
  $('#trim-dims').hidden = !c;
  if (c && T) { set.w = Number(mm(T[2] - T[0])); set.h = Number(mm(T[3] - T[1])); $('#trim-w').value = set.w; $('#trim-h').value = set.h; }
  redo();
});
for (const k of ['w', 'h']) $(`#trim-${k}`).addEventListener('change', (e) => { const v = Math.min(3000, Math.max(5, Number(e.target.value) || 0)); e.target.value = v; set[k] = v; redo(); });
$('#limit').addEventListener('change', (e) => { set.limit = Number(e.target.value); redo(); });
$('#copy').addEventListener('click', async () => {
  const t = [`【檔案檢查】${doc.name}`];
  results.forEach((r, i) => { if (!r?.trim) return; const T = r.trim.box; t.push('', `${doc.count > 1 ? `第 ${i + 1} 頁・` : ''}${r.die?.on ? '展開' : '成品'} ${mm(T[2] - T[0])} × ${mm(T[3] - T[1])} mm`); const bad = r.list.filter((x) => x.lv !== 'ok'); t.push(...(bad.length ? bad.map((x) => `・[${LV[x.lv]}] ${x.title}：${x.text}${x.fix ? ` → ${x.fix}` : ''}`) : ['・沒有發現問題'])); });
  try { await navigator.clipboard.writeText(t.join('\n')); toast('結果已複製，可以貼給設計或印刷廠'); } catch { toast('這個瀏覽器不能複製'); }
});
document.addEventListener('keydown', (e) => { if (!doc || /INPUT|SELECT/.test(e.target.tagName)) return; if (e.key === 'ArrowRight') goPage(page + 1); if (e.key === 'ArrowLeft') goPage(page - 1); });
fillMenu('check');
