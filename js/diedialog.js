// 自訂刀模的確認視窗：看線條認得對不對、改用途、校正尺寸，按下套用才換到新的刀模。
import { ROLES } from './diecheck.js';
import { PART_ROLES } from './layers.js';
import { PAPERS } from './textures.js';
import { openDie, readDie, dimsOf, SIZE } from './custom.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = (v) => (Math.round(v * 10) / 10).toString();
const C = { cut: '#ff3fa0', fold: '#35b4ff', none: '#6d6c68', bad: '#ff6a3d', paper: '#e9e7e1' };

// file：新的檔案；last：上次的結果（只改線條用途時不必重新選檔）
// 回傳 null（取消），或 { dims, art, state }。art 是檔案裡的圖稿（沒有就是 null）
export async function askDie(file, last = null, opened = () => {}) {
  const src = last?.src || await openDie(file);
  const st = last ? { ...last, roles: { ...last.roles }, uses: { ...last.uses } } : { src, page: 0, roles: {}, uses: {}, paper: null, w: 0, useArt: true };
  let cur = readDie(src, st.page, st.roles, st.uses);
  if (!last && src.count > 1 && !cur.shape.ok) { // 第一頁不是刀模時，往後找幾頁
    for (let i = 1; i < Math.min(src.count, 12); i++) { const q = readDie(src, i); if (q.shape.ok) { st.page = i; cur = q; break; } }
  }
  if (!cur.groups.length && src.count === 1) throw new Error('檔案裡找不到線條。刀模要用向量線條畫，轉成點陣圖的檔案讀不出來。');

  const dlg = document.createElement('dialog');
  dlg.className = 'die-dlg';
  dlg.setAttribute('aria-labelledby', 'dd-t');
  dlg.innerHTML = `<div class="dd-head"><h2 id="dd-t">確認刀模線</h2><small title="${esc(src.name)}">${esc(src.name)}</small></div>
    <div class="dd-view"><canvas role="img" aria-label="刀模預覽"></canvas><div class="dd-key"><span style="--c:${C.cut}">刀線</span><span style="--c:${C.fold}" class="d">折線</span><span style="--c:${C.bad}" class="o">沒接好</span></div></div>
    <div class="dd-side">
      <p class="dd-state" role="status"></p>
      <div class="row dd-page"><label for="dd-page">頁面</label><select id="dd-page"></select></div>
      <div><div class="grp-label">線條的用途</div><div class="dd-lines"></div></div>
      <div class="dd-size"><div class="grp-label">展開尺寸</div><div class="dims"><label class="num"><span>寬</span><input id="dd-w" type="number" min="${SIZE[0]}" max="${SIZE[1]}" step="0.1"><em>mm</em></label><label class="num"><span>高</span><input id="dd-h" type="number" min="${SIZE[0]}" max="${SIZE[1]}" step="0.1"><em>mm</em></label></div><p class="hint"></p></div>
      <label class="check dd-art"><input type="checkbox"> <span></span></label>
      <div class="dd-parts" hidden><div class="grp-label">圖層的用途</div><div class="dd-lines"></div>
        <div class="row dd-paper"><label for="dd-paper">紙材</label><select id="dd-paper"></select></div><p class="hint"></p></div>
      <p class="hint warn dd-lost" hidden>圖稿裡的${esc((src.missing || []).join('、'))}讀不到，會少掉。要完整的圖稿，請在 Illustrator 另存時勾選「建立 PDF 相容檔案」。</p>
    </div>
    <div class="dd-foot"><button type="button" class="btn ghost" data-a="no">取消</button><button type="button" class="btn" data-a="ok">套用刀模</button></div>`;
  const $ = (s) => dlg.querySelector(s), cv = $('canvas'), ok = $('[data-a="ok"]');
  let hot = null, rank = null;

  const scale = () => (st.w && cur.shape.w ? st.w / cur.shape.w : 1);
  function draw() {
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
    cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'), s = cur.shape, b = s.box || boxOf(cur.groups), m = 26, k = Math.min((W - 2 * m) / (b[2] - b[0] || 1), (H - 2 * m) / (b[3] - b[1] || 1)), ox = (W - (b[2] - b[0]) * k) / 2 - b[0] * k, oy = (H - (b[3] - b[1]) * k) / 2 - b[1] * k;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const seg = (l, c, w, dash = [], dx = 0, dy = 0) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.beginPath(); for (const q of l) { g.moveTo((q[0] + dx) * k + ox, (q[1] + dy) * k + oy); g.lineTo((q[2] + dx) * k + ox, (q[3] + dy) * k + oy); } g.stroke(); g.setLineDash([]); };
    const path = (r) => { r.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, (x + b[0]) * k + ox, (y + b[1]) * k + oy)); g.closePath(); };
    for (const q of cur.groups) if (q.role === 'none') seg(q.lines, C.none, 0.7);
    if (s.ok) {
      if (s.loose.length) for (const q of cur.groups) if (q.role === 'cut' || q.role === 'mix') seg(q.lines, C.cut + '80', 1); // 缺了一片時，原本的線也畫出來對照
      g.beginPath(); for (const r of [...s.rings, ...s.holes.map((h) => h.ring)]) path(r);
      g.fillStyle = C.paper; g.fill('evenodd'); g.strokeStyle = C.cut; g.lineWidth = 1.4; g.stroke();
      seg(s.slits, C.cut, 1.4, [], b[0], b[1]); seg(s.folds, C.fold, 1.3, [6, 4], b[0], b[1]);
    } else for (const q of cur.groups) if (q.role !== 'none') seg(q.lines, q.role === 'fold' ? C.fold : C.cut, 1.4, q.role === 'fold' ? [6, 4] : []);
    if (hot && cur.groups[hot.i]) seg(cur.groups[hot.i].lines, C.bad, 2.4);
    g.strokeStyle = C.bad; g.lineWidth = 2;
    for (const [x, y] of [...s.gaps, ...s.loose].slice(0, 80)) { g.beginPath(); g.arc((x + b[0]) * k + ox, (y + b[1]) * k + oy, 7, 0, 7); g.stroke(); }
  }
  const boxOf = (gs) => gs.flatMap((q) => q.lines).reduce((b, s) => [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])], [1e9, 1e9, -1e9, -1e9]);

  function status() {
    const s = cur.shape, t = $('.dd-state'), k = scale(), w = s.w * k, h = s.h * k, big = Math.max(w, h) > SIZE[1] || Math.min(w, h) < SIZE[0], l = [];
    if (!cur.groups.length) l.push(['bad', '這一頁沒有線條，請換一頁。']);
    else if (!s.ok) l.push(['bad', cur.groups.some((q) => q.role === 'cut' || q.role === 'mix') ? `刀線圍不出完整的外形${s.loose.length ? `，有 ${s.loose.length} 個沒接上的端點（橘圈）` : ''}。可以在下面改線條的用途；如果是檔案的刀線斷開了，請接好再上傳。` : '還不知道哪一條是刀線，請在下面指定。']);
    else {
      const n = [s.rings.length > 1 && `${s.rings.length} 片`, s.holes.length && `${s.holes.length} 個開孔`, s.folds.length ? '有折線' : '沒有折線'].filter(Boolean).join('、');
      l.push(['ok', `${s.loose.length ? '外形有缺漏' : '外形完整'}，${n}。`]);
      if (!cur.die.sure && (cur.auto || !cur.die.touched)) l.push(['', '檔案沒有標明哪一條是刀線，這是自動判斷的，請看一下預覽對不對。']);
      if (s.loose.length) l.push(['bad', `橘圈的地方刀線沒有接上，可能少了一片。請把檔案裡的端點接好再上傳。`]);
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
    const box = $('.dd-side > div > .dd-lines'); box.innerHTML = '';
    rank ||= new Map(cur.groups.map((g) => [g.key, g.role === 'none' ? 1 : 0])); // 刀模線排前面；改用途時順序不變
    [...cur.groups.entries()].sort((a, b) => (rank.get(a[1].key) || 0) - (rank.get(b[1].key) || 0)).forEach(([i, g]) => {
      const row = document.createElement('div'); row.className = 'dd-line';
      row.innerHTML = `<svg viewBox="0 0 30 10" aria-hidden="true"><path d="M1 5h28" stroke="${esc(g.css)}"${g.dash ? ' stroke-dasharray="5 3"' : ''}/></svg><label for="dd-l${i}">${esc(g.layer || g.label)}<small>${g.layer ? `${esc(g.label)}・` : ''}${g.dash ? '虛線' : '實線'}</small></label><select id="dd-l${i}">${Object.entries(ROLES).map(([k, n]) => `<option value="${k}"${k === g.role ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
      const on = (v) => () => { hot = v ? { i } : null; draw(); };
      row.addEventListener('pointerenter', on(true)); row.addEventListener('pointerleave', on(false)); row.addEventListener('focusin', on(true)); row.addEventListener('focusout', on(false));
      row.querySelector('select').addEventListener('change', (e) => { st.roles = { ...cur.auto, ...st.roles, [g.key]: e.target.value }; again(); $(`#dd-l${i}`)?.focus(); });
      box.append(row);
    });
  }
  // w：使用者填過的寬度留著，除非換頁
  function again() { cur = readDie(src, st.page, st.roles, st.uses); lines(); status(); draw(); }

  $('.dd-page').hidden = src.count < 2;
  $('#dd-page').innerHTML = Array.from({ length: Math.min(src.count, 60) }, (_, i) => `<option value="${i}"${i === st.page ? ' selected' : ''}>第 ${i + 1} 頁／共 ${src.count} 頁</option>`).join('');
  $('#dd-page').addEventListener('change', (e) => { st.page = +e.target.value; st.roles = {}; st.uses = {}; st.paper = null; st.w = 0; rank = null; again(); });
  $('#dd-w').addEventListener('input', (e) => { const v = +e.target.value; if (v >= 1) { st.w = v; status(); } });
  $('#dd-h').addEventListener('input', (e) => { const v = +e.target.value; if (v >= 1 && cur.shape.h) { st.w = (v / cur.shape.h) * cur.shape.w; status(); } });
  $('.dd-art input').addEventListener('change', (e) => { st.useArt = e.target.checked; shown = ''; status(); });
  $('#dd-paper').addEventListener('change', (e) => { st.paper = e.target.value; });
  document.body.append(dlg);
  dlg.showModal(); opened();
  ok.focus(); lines(); status(); draw();
  const ro = new ResizeObserver(draw); ro.observe(cv);

  const yes = await new Promise((res) => {
    $('[data-a="no"]').addEventListener('click', () => dlg.close('no'));
    ok.addEventListener('click', () => dlg.close('ok'));
    dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'));
  });
  ro.disconnect(); dlg.remove();
  if (!yes) return null;
  return { dims: dimsOf(cur.shape, scale()), art: cur.art && st.useArt ? async () => {
    const r = await src.art(st.page, cur.die, cur.shape.box, cur.parts), k = scale();
    for (const a of [r.art, r.white, ...r.layers.map((l) => l.img)]) if (a) a.phys = { w: a.phys.w * k, h: a.phys.h * k };
    return { ...r, paper: r.white ? st.paper ?? cur.parts.metal ?? '' : '' };
  } : null, state: st };
}
