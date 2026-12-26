// 自訂刀模的確認視窗：左邊看線條認得對不對、點一條或框一區改用途，右邊選盒型、看折起來的樣子、校正尺寸。
// 按下套用才換到新的刀模。
import { ROLES } from './diecheck.js';
import { PART_ROLES } from './layers.js';
import { PAPERS } from './textures.js';
import { openDie, readDie, linesOf, dimsOf, SIZE } from './custom.js';
import { piecesIn, pieceOf, guessPart, partAt } from './diepieces.js';
import { noEdits, countEdits, setRole, wholeLine, distTo, snapTo, level } from './lineedit.js';
import { KINDS, kindsOf, guessOf, canFold } from './foldup.js';
import { KIND_ICONS } from './kindicons.js';
import { foldView } from './dieview.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v) => (Math.round(v * 10) / 10).toString();
const C = { cut: '#ff3fa0', fold: '#35b4ff', none: '#6d6c68', bad: '#ff6a3d', paper: '#e9e7e1', sel: '#ffc42e' };
const SAY = { cut: '切', fold: '折', none: '忽略' };
const TILE = { upright: '直立盒', gable: '提把盒', mailer: '飛機盒', tray: '托盤・天地盒', book: '書型盒', wallet: '泡殼卡夾', wrap: '書背卡夾', poly: '多角柱', arch: '枕頭盒', fold: '信封・折頁', zig: '彈簧折' };

// file：新的檔案；last：上次的結果（只改線條用途時不必重新選檔）
// 回傳 null（取消），或 { dims, art, state }。art 是檔案裡的圖稿（沒有就是 null）
export async function askDie(file, last = null, opened = () => {}) {
  const src = last?.src || await openDie(file);
  const st = last ? { ...last, roles: { ...last.roles }, uses: { ...last.uses }, edits: last.edits || noEdits(), kind: last.kind || '', part: last.part || 'all' } : { src, page: 0, roles: {}, uses: {}, edits: noEdits(), kind: '', paper: null, w: 0, useArt: true, part: null }; // part：檔案裡有好幾個盒子時要做哪一個（頁面上的中心點），'all' 是全部一起
  let cur = readDie(src, st.page, st.roles, st.uses, st.edits);
  if (!last && src.count > 1 && !cur.shape.ok) { // 第一頁不是刀模時，往後找幾頁
    for (let i = 1; i < Math.min(src.count, 12); i++) { const q = readDie(src, i); if (q.shape.ok) { st.page = i; cur = q; break; } }
  }
  if (!cur.groups.length && src.count === 1) throw new Error('檔案裡找不到線條。刀模要用向量線條畫，轉成點陣圖的檔案讀不出來。');

  const dlg = document.createElement('dialog');
  dlg.className = 'die-dlg';
  dlg.setAttribute('aria-labelledby', 'dd-t');
  dlg.innerHTML = `<div class="dd-head"><h2 id="dd-t">確認刀模線</h2><small title="${esc(src.name)}">${esc(src.name)}</small></div>
    <div class="dd-view"><canvas tabindex="0" role="application" aria-label="刀模線條。左右鍵逐條選取，按 1 改成切、2 改成折、3 忽略" aria-describedby="dd-pick"></canvas>
      <div class="dd-bar"><span id="dd-pick" role="status"></span><span class="dd-act" hidden>${Object.entries(SAY).map(([k, n], i) => `<button type="button" data-role="${k}" title="改成${n}（${i + 1}）"${k === 'none' ? '' : ` style="--c:${C[k]}"`}>${n}</button>`).join('')}</span><button type="button" class="dd-whole" hidden title="連同一條直線上的其他段一起選">選整條</button></div>
      <div class="dd-zoom"><button type="button" class="dd-add" aria-pressed="false" title="檔案裡沒有畫折線的地方，點兩個點補一條">補折線</button><button type="button" data-z="undo" disabled>復原</button><button type="button" data-z="in" aria-label="放大">＋</button><button type="button" data-z="out" aria-label="縮小">－</button><button type="button" data-z="fit">全圖</button></div>
      <div class="dd-key"><span style="--c:${C.cut}">刀線</span><span style="--c:${C.fold}" class="d">折線</span><span style="--c:${C.bad}" class="o">沒接好</span></div></div>
    <div class="dd-prev"><p class="dd-flat" hidden></p><label><span>折好</span><input type="range" min="0" max="1" step="0.01" value="0" style="--v:0%" aria-label="折起或攤平"><span>攤平</span></label></div>
    <div class="dd-side">
      <p class="dd-state" role="status"></p>
      <div class="dd-piece" hidden><div class="grp-label">要做哪一個</div><p class="hint"></p><div class="dd-pieces" role="group" aria-label="要做哪一個"></div></div>
      <div class="dd-kind"><div class="grp-label">盒型</div><p class="hint"></p><div class="dd-kinds" role="group" aria-label="盒型"><button type="button" class="auto" data-kind=""></button>${Object.keys(KINDS).map((k) => `<button type="button" data-kind="${k}" title="${KINDS[k]}"><svg viewBox="0 0 56 42" aria-hidden="true">${KIND_ICONS[k]}</svg>${TILE[k]}</button>`).join('')}</div></div>
      <div class="row dd-page"><label for="dd-page">頁面</label><select id="dd-page"></select></div>
      <div class="dd-groups"><div class="grp-label">整組線條的用途</div><div class="dd-lines"></div><p class="hint dd-edits" hidden><span></span> <button type="button" class="link">全部恢復自動</button></p></div>
      <div class="dd-size"><div class="grp-label">展開尺寸</div><div class="dims"><label class="num"><span>寬</span><input id="dd-w" type="number" min="${SIZE[0]}" max="${SIZE[1]}" step="0.1"><em>mm</em></label><label class="num"><span>高</span><input id="dd-h" type="number" min="${SIZE[0]}" max="${SIZE[1]}" step="0.1"><em>mm</em></label></div><p class="hint"></p></div>
      <label class="check dd-art"><input type="checkbox"> <span></span></label>
      <div class="dd-parts" hidden><div class="grp-label">圖層的用途</div><div class="dd-lines"></div>
        <div class="row dd-paper"><label for="dd-paper">紙材</label><select id="dd-paper"></select></div><p class="hint"></p></div>
      <p class="hint warn dd-lost" hidden>圖稿裡的${esc((src.missing || []).join('、'))}讀不到，會少掉。要完整的圖稿，請在 Illustrator 另存時勾選「建立 PDF 相容檔案」。</p>
    </div>
    <div class="dd-foot"><button type="button" class="btn ghost" data-a="no">取消</button><button type="button" class="btn" data-a="ok">套用刀模</button></div>`;
  const $ = (s) => dlg.querySelector(s), cv = $('canvas'), ok = $('[data-a="ok"]');
  let hot = null, rank = null;
  let pieces = [], sel = new Set(), over = null, band = null, zoom = { k: 1, x: 0, y: 0 }, view = null; // sel：選到的線；band：正在框選的範圍（畫面座標）
  let pen = null; // 正在補折線：{ from：起點, to：游標對齊到的位置, n：補了幾條 }
  const hist = [];

  let frame = null; // 畫面對準的範圍：改線的時候不動，才不會一改就跳掉
  let one = cur.shape, mine = null, part0 = st.part; // one：要做的那一個的外形；mine：它是檔案裡的哪一片，沒有就是全部
  const scale = () => (st.w && one.w ? st.w / one.w : 1);
  function draw() {
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'), s = cur.shape, b = s.box || boxOf(cur.groups), fit = frame ||= b, m = 46, k0 = Math.min((W - 2 * m) / (fit[2] - fit[0] || 1), (H - 2 * m) / (fit[3] - fit[1] || 1)), k = k0 * zoom.k, ox = W / 2 - ((fit[0] + fit[2]) / 2) * k + zoom.x, oy = H / 2 - ((fit[1] + fit[3]) / 2) * k + zoom.y;
    view = { k, ox, oy, k0 };
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const seg = (l, c, w, dash = [], dx = 0, dy = 0) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); for (const q of l) { g.moveTo((q[0] + dx) * k + ox, (q[1] + dy) * k + oy); g.lineTo((q[2] + dx) * k + ox, (q[3] + dy) * k + oy); } g.stroke(); g.setLineDash([]); };
    const path = (r) => { r.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x + b[0]) * k + ox, (y + b[1]) * k + oy)); g.closePath(); };
    const edited = countEdits(st.edits), glow = () => { for (const p of sel) seg(p.segs, C.sel + 'd0', 5); if (over && !sel.has(over)) seg(over.segs, C.sel + '70', 5); }, idle = () => { const c = C.none + (s.ok ? 'a0' : ''); for (const q of cur.groups) if (q.role === 'none') seg(q.lines, c, 0.7); if (edited || cur.die?.waste) for (const p of pieces) if (p.role === 'none') seg(p.segs, c, 0.7); };
    if (s.ok) {
      if (s.loose.length) seg(cur.wall.cut, C.cut + '80', 1); // 缺了一片時，原本的線也畫出來對照
      g.beginPath(); for (const r of [...s.rings, ...s.holes.map((h) => h.ring)]) path(r);
      g.fillStyle = C.paper; g.fill('evenodd'); idle(); glow(); seg(st.edits.cut, C.cut + '90', 1); seg(st.edits.fold, C.fold + '90', 1, [6, 4]);
      g.beginPath(); for (const r of [...s.rings, ...s.holes.map((h) => h.ring)]) path(r);
      g.strokeStyle = C.cut; g.lineWidth = 1.4; g.stroke();
      seg(s.slits, C.cut, 1.4, [], b[0], b[1]); seg(s.folds, C.fold, 1.3, [6, 4], b[0], b[1]);
    } else { idle(); glow(); seg(cur.wall.cut, C.cut, 1.4); seg(cur.wall.fold, C.fold, 1.4, [6, 4]); }
    piecesIn(s).forEach((p, i) => { for (const q of [p, ...p.more]) { // 沒有要做的壓暗，編號和右邊的小圖對照
      const on = !mine || q === mine, x = (q.b[0] + b[0]) * k + ox, y = (q.b[1] + b[1]) * k + oy;
      if (!on) { g.beginPath(); q.rings.forEach(path); g.fillStyle = 'rgba(19,19,20,0.66)'; g.fill(); g.lineWidth = 3; g.strokeStyle = g.fillStyle; g.stroke(); }
      if (piecesIn(s).length < 2) continue;
      g.font = '500 12px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = on ? C.paper : '#8d8b85'; g.fillText(i + 1, x, y - 7);
    } });
    if (hot && cur.groups[hot.i]) seg(cur.groups[hot.i].lines, C.bad, 2.4);
    g.strokeStyle = C.bad; g.lineWidth = 2;
    for (const [x, y] of [...s.gaps, ...s.loose].slice(0, 80)) { g.beginPath(); g.arc((x + b[0]) * k + ox, (y + b[1]) * k + oy, 7, 0, 7); g.stroke(); }
    if (pen) {
      const X = (q) => [q[0] * k + ox, q[1] * k + oy], dot = (q, on) => { const [x, y] = X(q); g.beginPath(); if (on === 'end') g.rect(x - 5, y - 5, 10, 10); else g.arc(x, y, on ? 5 : 3, 0, 7); g.fillStyle = on ? C.sel : C.fold; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#1a1a1a'; g.stroke(); };
      if (pen.from && pen.to) { seg([[...pen.from.at, ...pen.to.at]], C.sel, 4); seg([[...pen.from.at, ...pen.to.at]], '#0b74b8', 1.6, [6, 4]); }
      if (pen.from) dot(pen.from.at, pen.from.on); if (pen.to) dot(pen.to.at, pen.to.on);
    }
    if (band) { g.setLineDash([4, 3]); g.lineWidth = 1; g.strokeStyle = C.sel; g.fillStyle = C.sel + '18'; const [x, y, z, w] = band; g.beginPath(); g.rect(Math.min(x, z), Math.min(y, w), Math.abs(z - x), Math.abs(w - y)); g.fill(); g.stroke(); g.setLineDash([]); }
  }
  const boxOf = (gs) => gs.flatMap((q) => q.lines).reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);

  function status() {
    const s = one, t = $('.dd-state'), k = scale(), w = s.w * k, h = s.h * k, big = Math.max(w, h) > SIZE[1] || Math.min(w, h) < SIZE[0], l = [];
    const undone = countEdits(st.edits) ? '如果是剛才改的線造成的，按「復原」回到上一步。' : '如果是檔案的刀線斷開了，請接好再上傳。';
    if (!cur.groups.length) l.push(['bad', '這一頁沒有線條，請換一頁。']);
    else if (!s.ok) l.push(['bad', cur.groups.some((q) => q.role === 'cut' || q.role === 'mix') ? `刀線圍不出完整的外形${s.loose.length ? `，有 ${s.loose.length} 個沒接上的端點（橘圈）` : ''}。可以點左邊的線改用途；${undone}` : '還不知道哪一條是刀線，請點左邊的線，或在下面整組指定。']);
    else {
      const n = [s.rings.length > 1 && `${s.rings.length} 片`, s.holes.length && `${s.holes.length} 個開孔`, s.folds.length ? '有折線' : '沒有折線'].filter(Boolean).join('、');
      l.push(['ok', `${s.loose.length ? '外形有缺漏' : '外形完整'}，${n}。`]);
      if (!cur.die.sure && !countEdits(st.edits) && (cur.auto || !cur.die.touched)) l.push(['', '檔案沒有標明哪一條是刀線，這是自動判斷的，請看一下預覽對不對。']);
      if (s.loose.length) l.push(['bad', `橘圈的地方刀線沒有接上，可能少了一片。${undone}`]);
      else if (s.gaps.length) l.push(['', `${s.gaps.length} 處刀線有小缺口（橘圈），這裡先接起來了；送刀模廠前請在檔案裡補好。`]);
      if (big) l.push(['bad', `展開尺寸要在 ${SIZE[0]}–${SIZE[1]} mm 之間，請填正確的寬度。`]);
    }
    t.innerHTML = l.map(([c, x]) => `<span class="${c}">${x}</span>`).join('');
    ok.disabled = !s.ok || big;
    for (const [id, v] of [['#dd-w', w], ['#dd-h', h]]) if (document.activeElement !== $(id)) $(id).value = s.ok ? fmt(v) : '';
    $('.dd-size').hidden = !s.ok;
    $('.dd-size .hint').textContent = Math.abs(k - 1) > 0.001 ? `已依你填的尺寸縮放到 ${Math.round(k * 1000) / 10}%。` : cur.real ? '照檔案的實際尺寸。和實物不同時，填其中一邊就會等比例調整。' : '這個 SVG 沒有寫明單位，尺寸是推算的，請確認後填入實際的寬或高。';
    $('.dd-size .hint').classList.toggle('warn', !cur.real && Math.abs(k - 1) <= 0.001);
    $('.dd-lost').hidden = !cur.art || !src.missing?.length;
    $('.dd-art').hidden = !cur.art; $('.dd-art input').checked = st.useArt;
    parts();
  }
  // 白墨、打凸、局部光這些圖層：不印在圖稿上，改成白墨與後加工
  let shown = '';
  function parts() {
    const l = cur.parts.list, on = cur.art && st.useArt && (l.length > 1 || l.some((p) => p.role !== 'art')), white = l.some((p) => p.role === 'white');
    $('.dd-art span').textContent = l.some((p) => !['art', 'none'].includes(p.role)) ? '把檔案裡的圖稿與加工一起放上去' : '把檔案裡的圖稿一起放上去';
    $('.dd-parts').hidden = !on; if (!on) return;
    const sig = l.map((p) => p.key + p.role).join('|') + st.page; if (sig === shown) return; shown = sig;
    const box = $('.dd-parts .dd-lines'); box.innerHTML = '';
    [...l.entries()].reverse().forEach(([i, p]) => { // 上面的圖層排前面，和 Illustrator 的圖層面板一樣
      const row = document.createElement('div'), name = p.name || (p.base ? '底色' : '沒有命名的圖層'); row.className = 'dd-line';
      row.innerHTML = `<i style="background:${cssOf(p.ink)}"></i><label for="dd-p${i}" title="${esc(name)}">${esc(name)}<small>${p.key[0] === 'S' ? '特別色' : p.base ? '整片底色，紙色示意' : `${p.n} 個物件`}</small></label><select id="dd-p${i}">${Object.entries(PART_ROLES).map(([k, n]) => `<option value="${k}"${k === p.role ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
      row.querySelector('select').addEventListener('change', (e) => { st.uses[p.key] = e.target.value; again(); $(`#dd-p${i}`)?.focus(); });
      box.append(row);
    });
    $('.dd-paper').hidden = !white;
    const pick = st.paper ?? cur.parts.metal ?? '';
    $('#dd-paper').innerHTML = `<option value="">維持目前的紙材</option>${PAPERS.filter((p) => p.white && !p.red).map((p) => `<option value="${p.id}"${p.id === pick ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}`;
    $('.dd-parts > .hint').textContent = white ? (cur.parts.metal && st.paper === null ? `有白墨圖層，底色又是${cur.parts.metal === 'gold' ? '金' : '灰'}色，所以先選${cur.parts.metal === 'gold' ? '金箔卡' : '銀箔卡'}。白墨要印在有底色的紙上才看得出來。` : '白墨要印在有底色的紙上才看得出來，白紙上看不到。') : '加工圖層不會印在圖稿上，會放到「後加工」，可以再調整效果。';
  }
  const cssOf = (k) => (!k ? 'transparent' : k.rgb ? `rgb(${k.rgb.map((v) => Math.round(v * 255))})` : k.spots && !(k.c + k.m + k.y + k.k) ? '#e07a3f' : `rgb(${[k.c, k.m, k.y].map((v) => Math.round(255 * (1 - v) * (1 - k.k)))})`);
  function lines() {
    const box = $('.dd-groups > .dd-lines'); box.innerHTML = '';
    rank ||= new Map(cur.groups.map((g) => [g.key, g.role === 'none' ? 1 : 0])); // 刀模線排前面；改用途時順序不變
    [...cur.groups.entries()].sort((a, b) => (rank.get(a[1].key) || 0) - (rank.get(b[1].key) || 0)).forEach(([i, g]) => {
      const row = document.createElement('div'); row.className = 'dd-line';
      row.innerHTML = `<svg viewBox="0 0 30 10" aria-hidden="true"><path d="M1 5h28" stroke="${esc(g.css)}"${g.dash ? ' stroke-dasharray="5 3"' : ''}/></svg><label for="dd-l${i}">${esc(g.layer || g.label)}<small>${g.layer ? `${esc(g.label)}・` : ''}${g.dash ? '虛線' : '實線'}</small></label><select id="dd-l${i}">${Object.entries(ROLES).map(([k, n]) => `<option value="${k}"${k === g.role ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
      const on = (v) => () => { hot = v ? { i } : null; draw(); };
      row.addEventListener('pointerenter', on(true)); row.addEventListener('pointerleave', on(false)); row.addEventListener('focusin', on(true)); row.addEventListener('focusout', on(false));
      row.querySelector('select').addEventListener('change', (e) => { change(() => { st.roles = { ...cur.auto, ...st.roles, [g.key]: e.target.value }; }); $(`#dd-l${i}`)?.focus(); });
      box.append(row);
    });
    const n = countEdits(st.edits), any = n || Object.keys(st.roles).length;
    $('.dd-edits').hidden = !any; $('.dd-edits span').textContent = n ? '有單獨改過的線。' : '有改過整組的用途。';
  }
  // 檔案裡有好幾個盒子：只取要做的那一個。換一個時，校正過的比例照舊
  function choose() {
    const l = piecesIn(cur.shape), k = scale();
    if (!l.length) { mine = null; one = cur.shape; return; }
    mine = st.part === 'all' ? null : (st.part && partAt(cur.shape, st.part)) || guessPart(cur.shape);
    st.part = mine ? mine.at : 'all'; one = mine ? pieceOf(cur.shape, mine) : cur.shape;
    if (st.w && String(st.part) !== String(part0)) st.w = k * one.w; part0 = st.part;
  }
  const outline = (rings, folds, w, h) => { const m = Math.max(w, h) * 0.02; return `<svg viewBox="${[-m, -m, w + 2 * m, h + 2 * m].map(fmt).join(' ')}" aria-hidden="true"><path class="p" fill-rule="evenodd" d="${rings.map((r) => `M${r.map((p) => p.map(fmt).join(' ')).join('L')}Z`).join('')}"/><path class="f" d="${folds.slice(0, 400).map((q) => `M${fmt(q[0])} ${fmt(q[1])}L${fmt(q[2])} ${fmt(q[3])}`).join('')}"/></svg>`; };
  function pieceTiles() {
    const l = piecesIn(cur.shape), box = $('.dd-pieces'), k = scale(); $('.dd-piece').hidden = !l.length; if (!l.length) return;
    const all = l.reduce((n, p) => n + p.n, 0), is = l.findIndex((p) => p === mine || p.more.includes(mine)), at = box.scrollTop;
    $('.dd-piece .hint').textContent = l.length === 1 ? `檔案裡有 ${all} 個一樣的${mine ? '，先做一個。' : '。'}` : mine ? `檔案裡有 ${all} 個分開的外形，這裡只做選的那一個。也可以直接點刀模圖上的那一個。` : `檔案裡有 ${all} 個分開的外形，現在全部一起做。只要其中一個的話，點它的小圖。`;
    box.innerHTML = '';
    const add = (on, html, name, set) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = html; b.title = name; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(on)); b.addEventListener('click', () => { setPart(set); box.querySelector('[aria-pressed="true"]')?.focus(); }); box.append(b); };
    l.forEach((p, i) => { const q = pieceOf(cur.shape, p), z = `${Math.round(p.w * k)}×${Math.round(p.h * k)}`; add(i === is, `${outline(q.rings.concat(q.holes.map((h) => h.ring)), q.folds, p.w, p.h)}<span>${l.length > 1 ? `<b>${i + 1}</b>` : ''}${z}</span>${p.n > 1 ? `<em>${p.n} 個</em>` : ''}`, `${l.length > 1 ? `第 ${i + 1} 個，` : ''}${z} mm${p.n > 1 ? `，同款 ${p.n} 個` : ''}`, p.at); });
    const s = cur.shape; add(!mine, `${outline(s.rings.concat(s.holes.map((h) => h.ring)), [], s.w, s.h)}<span>全部一起</span>`, '全部一起做，用在上蓋配下盒、一組好幾件的刀模', 'all');
    box.scrollTop = at;
  }
  function setPart(to) {
    if (String(to) === String(st.part)) return;
    hist.push(snap()); $('[data-z=undo]').disabled = false; st.part = to; st.kind = ''; choose(); pieceTiles(); status(); draw(); picked(); folded();
  }
  // w：使用者填過的寬度留著，除非換頁
  function again() {
    const was = [...sel]; cur = readDie(src, st.page, st.roles, st.uses, st.edits); pieces = linesOf(cur);
    sel = new Set(was.flatMap((p) => { const s = p.segs[p.segs.length >> 1], x = (s[0] + s[2]) / 2, y = (s[1] + s[3]) / 2; let q = null, d = 0.4; for (const o of pieces) { const n = near(o, x, y, d) ? distTo(o, x, y) : 9; if (n < d) { d = n; q = o; } } return q ? [q] : []; })); over = null;
    const b = cur.shape.box; if (frame && cur.shape.ok && (b[0] < frame[0] - 1 || b[1] < frame[1] - 1 || b[2] > frame[2] + 1 || b[3] > frame[3] + 1)) frame = [Math.min(b[0], frame[0]), Math.min(b[1], frame[1]), Math.max(b[2], frame[2]), Math.max(b[3], frame[3])]; // 外形跑到畫面外了
    choose(); lines(); pieceTiles(); status(); draw(); picked(); folded();
  }
  // 改一次記一次，可以一步一步復原
  const snap = () => JSON.stringify({ roles: st.roles, edits: st.edits, kind: st.kind, part: st.part });
  function change(f) { hist.push(snap()); if (hist.length > 60) hist.shift(); f(); again(); $('[data-z=undo]').disabled = false; }
  function undo() { if (!hist.length) return; Object.assign(st, JSON.parse(hist.pop())); again(); $('[data-z=undo]').disabled = !hist.length; }

  /* ---------- 點一條、框一區 ---------- */

  const near = (p, x, y, r) => x > p.box[0] - r && x < p.box[2] + r && y > p.box[1] - r && y < p.box[3] + r;
  const L = (l) => l.reduce((n, s) => n + Math.hypot(s[2] - s[0], s[3] - s[1]), 0);
  // 指定了用途，但位置不在紙張上
  const idleOf = (p) => { const s = cur.shape; if (!s.ok || p.role === 'none') return false; const q = p.segs[p.segs.length >> 1], x = (q[0] + q[2]) / 2 - s.box[0], y = (q[1] + q[3]) / 2 - s.box[1], on = (l) => l.length && distTo({ segs: l }, x, y) < 1.2, ring = (r) => r.map((v, i) => [...v, ...r[(i + 1) % r.length]]); return !on(s.folds) && !on(s.slits) && ![...s.rings, ...s.holes.map((h) => h.ring)].some((v) => on(ring(v))); };
  // 補折線：點起點、點終點（或直接拖一條）。會吸附到轉角與線上，接近水平、垂直時自動拉正
  function penSay() {
    if (!pen) return '';
    if (!pen.from) return pen.n ? `補了 ${pen.n} 條，可以繼續點下一條的起點` : '點折線的起點，會自動對齊轉角和線';
    if (!pen.to) return '再點終點';
    const [a, b] = [pen.from.at, pen.to.at], dx = b[0] - a[0], dy = b[1] - a[1]; return `${fmt(Math.hypot(dx, dy) * scale())} mm・${{ h: '水平', v: '垂直' }[pen.to.axis] || `${fmt(Math.abs((Math.atan2(-dy, dx) * 180) / Math.PI))}°`}`;
  }
  function penMode(on) { pen = on ? { from: null, to: null, n: 0 } : null; if (on) sel.clear(); over = null; band = null; cv.style.cursor = on ? 'crosshair' : ''; const b = $('.dd-add'); b.textContent = on ? '完成' : '補折線'; b.setAttribute('aria-pressed', String(on)); picked(); draw(); }
  function penAt(p, touch) { pen.to = snapTo(pieces, ...mm(...p), (touch ? 18 : 10) / view.k, pen.from?.at, pen.from?.soft); picked(); soon(); }
  function penEnd() {
    const a = [...pen.from.at], b = [...pen.to.at]; if (pen.from.soft) level(a, b, pen.to.soft);
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5) return;
    pen.from = pen.to = null; pen.n++; change(() => { st.edits = setRole(st.edits, 'fold', [[...a, ...b]]); });
  }
  function picked() {
    if (pen) { $('#dd-pick').textContent = penSay(); $('.dd-act').hidden = $('.dd-whole').hidden = true; return; }
    const l = [...sel].filter((p) => !p.tiny), n = l.length, one = n && l.every((p) => p.role === l[0].role) ? l[0].role : '', whole = n === 1 && l[0].straight ? wholeLine(pieces, l[0]) : [];
    $('#dd-pick').textContent = !n ? (pieces.length ? '點一條線改成切、折或忽略，拖曳可以框選一區' : '') : n > 1 ? `選了 ${n} 段` : `${{ cut: '刀線', fold: '折線', none: '沒用到的線' }[one]} ${fmt(L(l[0].segs) * scale())} mm${idleOf(l[0]) ? '・在紙張外，不影響' : ''}`;
    $('.dd-act').hidden = !n; for (const b of dlg.querySelectorAll('[data-role]')) b.setAttribute('aria-pressed', String(b.dataset.role === one));
    $('.dd-whole').hidden = whole.length < 2;
  }
  function pick(l, add) { if (!add) sel.clear(); for (const p of l) if (add && l.length === 1 && sel.has(p)) sel.delete(p); else sel.add(p); picked(); draw(); }
  function setTo(role) { const l = [...sel].filter((p) => p.role !== role); if (l.length) change(() => { st.edits = setRole(st.edits, role, l.flatMap((p) => p.segs)); }); }
  const mm = (x, y) => [(x - view.ox) / view.k, (y - view.oy) / view.k];
  function at(x, y, px) { // 游標旁邊最近的一條；用到的線優先
    const [a, b] = mm(x, y), r = px / view.k; let best = r, hit = null;
    for (const p of pieces) if (!p.tiny && near(p, a, b, r)) { const d = distTo(p, a, b) + (p.role === 'none' ? r * 0.4 : 0); if (d < best) { best = d; hit = p; } }
    return hit;
  }
  function inBand() {
    const [a, b] = mm(Math.min(band[0], band[2]), Math.min(band[1], band[3])), [c, d] = mm(Math.max(band[0], band[2]), Math.max(band[1], band[3])), l = pieces.filter((p) => p.box[0] >= a && p.box[1] >= b && p.box[2] <= c && p.box[3] <= d), used = l.filter((p) => p.role !== 'none');
    return used.length ? used : l;
  }
  function zoomBy(f, x = cv.clientWidth / 2, y = cv.clientHeight / 2) {
    const k = Math.max(0.2, Math.min(24, zoom.k * f)), q = k / zoom.k, cx = x - cv.clientWidth / 2, cy = y - cv.clientHeight / 2;
    zoom = { k, x: cx - (cx - zoom.x) * q, y: cy - (cy - zoom.y) * q }; draw();
  }
  let raf = 0; const soon = () => { raf ||= requestAnimationFrame(() => { raf = 0; if (dlg.open) draw(); }); };
  const hold = new Map(); let from = null, space = false; // hold：按著的手指或滑鼠
  const xy = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', (e) => {
    const p = xy(e); cv.setPointerCapture(e.pointerId); hold.set(e.pointerId, p);
    if (hold.size > 1) { band = null; if (from?.pen === 'new') pen.from = null; from = null; soon(); return; }
    from = { p, pan: e.button === 1 || space, moved: false, add: e.shiftKey || e.ctrlKey || e.metaKey }; if (e.button === 1) e.preventDefault();
    if (pen && !from.pan) { penAt(p, e.pointerType === 'touch'); from.pen = pen.from ? 'end' : 'new'; if (!pen.from) { pen.from = pen.to; pen.to = null; picked(); } }
  });
  cv.addEventListener('pointermove', (e) => {
    const p = xy(e), was = hold.get(e.pointerId);
    if (hold.size > 1 && was) { // 兩指：縮放與移動
      const o = [...hold].find(([id]) => id !== e.pointerId)[1], d = (a) => Math.hypot(a[0] - o[0], a[1] - o[1]) || 1; zoom.x += (p[0] - was[0]) / 2; zoom.y += (p[1] - was[1]) / 2; hold.set(e.pointerId, p); zoomBy(d(p) / d(was), (p[0] + o[0]) / 2, (p[1] + o[1]) / 2); return;
    }
    if (from) {
      if (!from.moved && Math.hypot(p[0] - from.p[0], p[1] - from.p[1]) < 5) return; from.moved = true;
      if (from.pen) { penAt(p, e.pointerType === 'touch'); return; }
      if (from.pan) { zoom.x += p[0] - was[0]; zoom.y += p[1] - was[1]; hold.set(e.pointerId, p); } else { band = [...from.p, ...p]; over = null; }
      soon(); return;
    }
    if (e.pointerType === 'touch') return;
    if (pen) { penAt(p); return; }
    const q = at(...p, 8); if (q !== over) { over = q; cv.style.cursor = q ? 'pointer' : ''; soon(); }
  });
  const up = (e) => {
    const p = xy(e), f = from; hold.delete(e.pointerId); from = null; if (!f || e.type === 'pointercancel') { band = null; soon(); return; }
    if (f.pan) return;
    if (f.pen) { if (pen && pen.from && (f.pen === 'end' || f.moved)) { penAt(p, e.pointerType === 'touch'); penEnd(); } soon(); return; }
    if (band) { const l = inBand(); band = null; pick(l, f.add && l.length !== 1); } else { const q = at(...p, e.pointerType === 'touch' ? 16 : 8); if (q || !f.add) pick(q ? [q] : [], f.add);
      const o = !q && !f.add && mine && partAt(cur.shape, mm(...p)); if (o && o !== mine) setPart(o.at); } // 點到另一個盒子的空白處：改做那一個
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (over && !from) { over = null; soon(); } });
  cv.addEventListener('dblclick', (e) => { if (pen) return; const q = at(...xy(e), 8); if (q) pick(wholeLine(pieces, q)); });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 20 : 1))) * 0.006), ...xy(e)); }, { passive: false });
  dlg.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 後面工作台的快速鍵不要跟著動
    const typing = e.target.matches('input[type=number], select');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); return; }
    if (e.key === 'Escape' && pen) { e.preventDefault(); if (pen.from) { pen.from = pen.to = null; picked(); draw(); } else penMode(false); return; }
    if (e.key === 'Escape' && sel.size) { e.preventDefault(); pick([]); return; }
    if (e.target !== cv && !(sel.size && e.target.closest('.dd-view'))) return;
    const role = { 1: 'cut', 2: 'fold', 3: 'none', Delete: 'none' }[e.key]; if (role && sel.size) { e.preventDefault(); setTo(role); return; }
    if (e.key === ' ' && e.target === cv) { space = true; e.preventDefault(); }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!step || e.target !== cv) return;
    const l = pieces.filter((p) => p.role !== 'none' && !p.tiny).sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]); if (l.length) { e.preventDefault(); const i = l.indexOf([...sel].pop()); pick([l[(i + step + l.length) % l.length]]); }
  });
  dlg.addEventListener('keyup', (e) => { if (e.key === ' ') space = false; });
  dlg.addEventListener('cancel', (e) => { if (pen) { e.preventDefault(); penMode(false); } else if (sel.size) { e.preventDefault(); pick([]); } });
  $('.dd-add').addEventListener('click', () => penMode(!pen));
  for (const b of dlg.querySelectorAll('[data-role]')) b.addEventListener('click', () => setTo(b.dataset.role));
  $('.dd-whole').addEventListener('click', () => pick(wholeLine(pieces, [...sel][0])));
  for (const b of dlg.querySelectorAll('[data-z]')) b.addEventListener('click', () => ({ undo, in: () => zoomBy(1.6), out: () => zoomBy(1 / 1.6), fit: () => { const b = cur.shape.box, l = boxOf(cur.groups); frame = b ? [Math.min(b[0], l[0]), Math.min(b[1], l[1]), Math.max(b[2], l[2]), Math.max(b[3], l[3])] : l; zoom = { k: 1, x: 0, y: 0 }; draw(); } })[b.dataset.z]());
  $('.dd-edits button').addEventListener('click', () => change(() => { st.roles = {}; st.edits = noEdits(); }));

  /* ---------- 盒型與折起來的樣子 ---------- */

  let look = null, can = new Set(), shape3 = null, wait = 0;
  // 判斷盒型與折立體比較花時間，等線條先畫好
  function folded() { clearTimeout(wait); wait = setTimeout(kinds, 30); }
  function kinds() {
    const box = $('.dd-prev'), flatOf = (t) => { shape3 = null; look?.show(null); $('.dd-flat').textContent = t; $('.dd-flat').hidden = false; box.querySelector('label').hidden = true; $('.dd-kind').hidden = true; can = new Set(); };
    if (!one.ok) return flatOf('外形完整之後，這裡會顯示折起來的樣子');
    const d = dimsOf(one, scale());
    if (!canFold(d)) return flatOf(d.folds.length ? '現在的折線沒有把紙分成幾片，折不起來。可以按「補折線」接到紙邊' : '沒有折線，是平面的刀模。要折的話，按「補折線」畫上去');
    const g = guessOf(d); can = kindsOf(d); const kind = can.has(st.kind) ? st.kind : '';
    $('.dd-kind').hidden = false; $('.dd-flat').hidden = !!look; if (!look) $('.dd-flat').textContent = '這個瀏覽器無法顯示立體預覽，套用後可以在工作台看'; box.querySelector('label').hidden = !look;
    const tip = $('.dd-kind .hint'), ask = !kind && !g.sure; tip.classList.toggle('ask', ask);
    tip.textContent = st.kind && !kind ? `現在的線條折不成${TILE[st.kind]}，先照自動判斷。` : kind ? '照你選的盒型折。' : g.sure ? '折起來不對的話，選最接近的盒型。' : '認不出是哪一種，請選最接近的盒型。';
    for (const b of dlg.querySelectorAll('[data-kind]')) { const k = b.dataset.kind; if (!k) b.textContent = `自動判斷：${g.sure ? TILE[g.is] : `不確定，先當成${TILE[g.is]}`}`; b.disabled = !!k && !can.has(k); b.setAttribute('aria-pressed', String(k === kind)); }
    shape3 = kind ? { ...d, kind } : d; look?.show(shape3, +$('.dd-prev input').value);
  }
  for (const b of dlg.querySelectorAll('[data-kind]')) b.addEventListener('click', () => { if (b.dataset.kind === st.kind) return; hist.push(snap()); $('[data-z=undo]').disabled = false; st.kind = b.dataset.kind; kinds(); });
  $('.dd-prev input').addEventListener('input', (e) => { if (shape3) look?.show(shape3, +e.target.value); });

  $('.dd-page').hidden = src.count < 2;
  $('#dd-page').innerHTML = Array.from({ length: Math.min(src.count, 60) }, (_, i) => `<option value="${i}"${i === st.page ? ' selected' : ''}>第 ${i + 1} 頁／共 ${src.count} 頁</option>`).join('');
  $('#dd-page').addEventListener('change', (e) => { st.page = +e.target.value; st.roles = {}; st.uses = {}; st.edits = noEdits(); st.kind = ''; st.part = null; st.paper = null; st.w = 0; rank = null; frame = null; zoom = { k: 1, x: 0, y: 0 }; sel.clear(); hist.length = 0; $('[data-z=undo]').disabled = true; if (pen) penMode(false); again(); });
  $('#dd-w').addEventListener('input', (e) => { const v = +e.target.value; if (v >= 1) { st.w = v; status(); pieceTiles(); } });
  $('#dd-h').addEventListener('input', (e) => { const v = +e.target.value; if (v >= 1 && one.h) { st.w = (v / one.h) * one.w; status(); pieceTiles(); } });
  $('.dd-art input').addEventListener('change', (e) => { st.useArt = e.target.checked; shown = ''; status(); });
  $('#dd-paper').addEventListener('change', (e) => { st.paper = e.target.value; });
  document.body.append(dlg);
  dlg.showModal(); opened();
  look = foldView($('.dd-prev')); ok.focus(); again();
  const ro = new ResizeObserver(draw); ro.observe(cv);

  const yes = await new Promise((res) => {
    $('[data-a="no"]').addEventListener('click', () => dlg.close('no'));
    ok.addEventListener('click', () => dlg.close('ok'));
    dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'));
  });
  ro.disconnect(); clearTimeout(wait); cancelAnimationFrame(raf); look?.dispose(); dlg.remove();
  if (!yes) return null;
  const dims = dimsOf(one, scale()); if (st.kind && canFold(dims) && kindsOf(dims).has(st.kind)) dims.kind = st.kind;
  return { dims, art: cur.art && st.useArt ? async () => {
    const r = await src.art(st.page, cur.die, one.box, cur.parts), k = scale();
    for (const a of [r.art, r.white, ...r.layers.map((l) => l.img)]) if (a) a.phys = { w: a.phys.w * k, h: a.phys.h * k };
    return { ...r, paper: r.white ? st.paper ?? cur.parts.metal ?? '' : '' };
  } : null, state: st };
}
