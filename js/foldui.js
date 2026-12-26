// 自訂刀模「折立體」的設定：小展開圖上點一片當主面、點折線改角度，另外有擺放方向與折起／攤平。
// 折法的判斷在 foldup.js；使用者改過的只存差別（主面、改過的折線、擺放），沒改過的一律照自動判斷
import { planOf, suggestPose, posedAs, isBook, lidOf, KINDS, kindsOf, guessOf } from './foldup.js';
import { pocketsOf, fillOf, autoFill, FILLS, FILL_COLOR } from './blister.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const POSES = [['stand', '站立（主面朝前）'], ['lie', '平放（主面朝上）'], ['down', '平放（主面朝下）']];
const BOOK_POSES = { stand: '站立（封面朝前）', lie: '平放（封面朝下）', down: '平放（封面朝上）' };
const EDITS = ['base', 'bends', 'all', 'pose', 'turn'];
const deg = (v) => `${v > 0 ? '' : v < 0 ? '−' : ''}${Math.abs(v)}°`;

// host：放在哪裡；dims()：目前的刀模；change(kind)：設定改好了（'pose' 要重新取景）；fold(to)：折起（0）或攤平（1）；open()：目前的開合
// 書型盒另外有封面打開的角度：lid() 目前幾度、setLid(deg) 直接改、fold(to, lid) 帶動畫
export function foldPanel(host, { dims, change, fold, open, lid, setLid }) {
  host.innerHTML = `<div class="grp-label">折立體</div>
    <div class="row fold-kind"><label for="fold-kind">盒型</label><select id="fold-kind" aria-describedby="fold-kind-tip"></select></div>
    <p class="hint" id="fold-kind-tip"></p>
    <div class="seg two" role="group" aria-label="折起或攤平"><button type="button" data-to="0">折起來</button><button type="button" data-to="0" data-lid hidden>翻開封面</button><button type="button" data-to="1">攤平</button></div>
    <div class="row fold-lid" hidden><label for="fold-lid">封面打開</label><span class="fold-deg"><input id="fold-lid" type="range" min="0" max="180" step="1"><output></output></span></div>
    <div class="fold-map"></div>
    <p class="hint fold-tip"></p>
    <div class="fold-edit" hidden>
      <div class="row"><label for="fold-deg">折線角度</label><span class="fold-deg"><input type="range" min="-180" max="180" step="5" aria-label="折線角度"><label class="num"><input id="fold-deg" type="number" min="-180" max="180" step="1"><em>°</em></label></span></div>
      <div class="fold-btns"><button type="button" class="btn ghost sm" data-q="0">不折</button><button type="button" class="btn ghost sm" data-q="90">90°</button><button type="button" class="btn ghost sm" data-q="180">對折</button><button type="button" class="btn ghost sm" data-q="rev">反向</button></div>
    </div>
    <div class="row"><label for="fold-pose">擺放</label><span class="fold-pose"><select id="fold-pose">${POSES.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select><button type="button" class="btn ghost sm" data-a="turn" title="換一邊朝上">轉 90°</button></span></div>
    <div class="row fold-fill" hidden><label for="fold-fill">泡殼內容</label><span class="fold-pose"><select id="fold-fill">${Object.entries(FILLS).map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select><input type="color" id="fold-tint" aria-label="內容物顏色"></span></div>
    <div class="fold-btns"><button type="button" class="btn ghost sm" data-a="all" title="刀模是從內側看的方向畫的，折起來會變成印刷面在裡面，這時候按這裡">全部反向</button><button type="button" class="btn ghost sm" data-a="auto">恢復自動</button></div>`;
  const $ = (s) => host.querySelector(s), map = $('.fold-map'), range = $('.fold-edit input[type=range]'), num = $('#fold-deg');
  let sel = null, drawn = null; // sel：選到的折線（中點座標）

  const plan = () => planOf(dims());
  const hingeAt = () => sel && plan().hinge.find((h) => h?.d && Math.hypot(h.join.mid[0] - sel[0], h.join.mid[1] - sel[1]) < 0.5);
  const angleOf = (h) => (dims().all ? -h.angle : h.angle) || 0;

  function draw() {
    const d = dims(), P = plan(), key = JSON.stringify([d.w, d.h, d.base, d.bends, d.all, d.kind, sel]), keep = map.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    if (drawn?.key === key && drawn.rings === d.rings) return;
    drawn = { key, rings: d.rings };
    const pad = Math.max(d.w, d.h) * 0.02, s = svgEl('svg', { viewBox: `${-pad} ${-pad} ${d.w + pad * 2} ${d.h + pad * 2}`, role: 'group', 'aria-label': '展開圖：選主面與折線' });
    const act = (e, k, label, run) => { e.dataset.k = k; e.setAttribute('tabindex', '0'); e.setAttribute('role', 'button'); e.setAttribute('aria-label', label); e.addEventListener('click', run); e.addEventListener('keydown', (v) => { if (v.key === 'Enter' || v.key === ' ') { v.preventDefault(); run(); } }); return e; };
    const path = (r) => `M${r.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
    P.S.cells.forEach((c, i) => {
      const holes = c.holes.map((r) => path(r.map((v) => [c.x[v], c.y[v]]))).join('');
      const e = svgEl('path', { d: path(c.pts) + holes, 'fill-rule': 'evenodd', class: i === P.base ? 'pane on' : 'pane' });
      s.append(act(e, `c${i}`, i === P.base ? '目前的主面' : `第 ${i + 1} 片，設為主面`, () => { if (i !== P.base) { d.base = c.in.map((v) => Math.round(v * 100) / 100); change('base'); } }));
    });
    const line = (j, cls) => (j.runs || j.edges).map(([a, b]) => { const c = P.S.cells[j.a]; return svgEl('line', { x1: c.x[a], y1: c.y[a], x2: c.x[b], y2: c.y[b], class: cls }); });
    const tree = new Map(P.hinge.filter((h) => h?.d).map((h) => [h.join, h]));
    if (P.arch) for (const j of P.S.joins) { if (j.kind !== 'cut') s.append(...line(j, 'fold')); } // 弧形折線整個一起算，不能單獨改
    else for (const j of P.S.joins) if (j.kind === 'fold' && !tree.has(j)) s.append(...line(j, 'fold none'));
    let n = 0;
    for (const [j, h] of tree) {
      const a = angleOf(h), on = h === hingeAt(), g = svgEl('g', { class: 'crease' });
      g.append(...line(j, `fold${a ? '' : ' none'}${h.set ? ' set' : ''}${on ? ' on' : ''}`), svgEl('line', { x1: j.p[0], y1: j.p[1], x2: j.q[0], y2: j.q[1], class: 'hit' }));
      n++; g.setAttribute('aria-pressed', String(on));
      s.append(act(g, `f${n}`, `折線 ${n}，${a ? deg(a) : '不折'}`, () => { sel = on ? null : j.mid.slice(); sync(); }));
    }
    map.replaceChildren(s);
    if (keep) map.querySelector(`[data-k="${keep}"]`)?.focus({ preventScroll: true });
  }

  function setAngle(v) {
    const h = hingeAt(), d = dims(); if (!h || !Number.isFinite(v)) return;
    v = Math.max(-180, Math.min(180, Math.round(v)));
    const rest = (d.bends || []).filter((q) => Math.hypot(q[0] - sel[0], q[1] - sel[1]) >= 0.5);
    if (v !== h.def) rest.push([Math.round(sel[0] * 100) / 100, Math.round(sel[1] * 100) / 100, v]);
    if (rest.length) d.bends = rest; else delete d.bends;
    change('angle');
  }
  range.addEventListener('input', () => setAngle(+range.value));
  num.addEventListener('change', () => setAngle(parseFloat(num.value)));
  for (const b of host.querySelectorAll('[data-q]')) b.addEventListener('click', () => { const h = hingeAt(); if (h) setAngle(b.dataset.q === 'rev' ? -angleOf(h) : +b.dataset.q); });
  for (const b of host.querySelectorAll('[data-to]')) b.addEventListener('click', () => fold(+b.dataset.to, +b.dataset.to ? undefined : b.dataset.lid === undefined ? 0 : lidOf(dims())));
  $('#fold-lid').addEventListener('input', (e) => { setLid(+e.target.value); sync(); });
  // 換盒型等於換一套折法：改過的主面、角度與擺放是照舊的折法調的，一起清掉
  $('#fold-kind').addEventListener('change', (e) => { const d = dims(), v = e.target.value; for (const k of ['kind', ...EDITS]) delete d[k]; if (v) d.kind = v; sel = null; change('kind'); });
  $('#fold-pose').addEventListener('change', (e) => { const d = dims(); if (e.target.value === suggestPose(d)) delete d.pose; else d.pose = e.target.value; change('pose'); });
  $('[data-a=turn]').addEventListener('click', () => { const d = dims(), t = ((d.turn || 0) + 90) % 360; if (t) d.turn = t; else delete d.turn; change('pose'); });
  $('[data-a=all]').addEventListener('click', () => { const d = dims(); if (d.all) delete d.all; else d.all = 1; change('angle'); });
  $('[data-a=auto]').addEventListener('click', () => { const d = dims(); const kind = d.kind; for (const k of ['kind', ...EDITS]) delete d[k]; sel = null; change(kind ? 'kind' : 'pose'); });

  $('#fold-fill').addEventListener('change', (e) => { const d = dims(); if (e.target.value === autoFill(d)) delete d.fill; else d.fill = e.target.value; change('fill'); });
  $('#fold-tint').addEventListener('input', (e) => { const d = dims(); if (e.target.value === FILL_COLOR) delete d.tint; else d.tint = e.target.value; change('fill'); });

  // 盒型選單：第一項是自動判斷的結果，這份刀模折不成的盒型不能選
  function kinds(d) {
    const g = guessOf(d), can = kindsOf(d), s = $('#fold-kind'), short = (k) => KINDS[k].replace(/（.*/, ''), rest = Object.keys(KINDS).filter((k) => !can.has(k)), key = `${g.is}${g.sure}${[...can]}`, tip = $('#fold-kind-tip');
    if (s.dataset.key !== key) {
      s.dataset.key = key; const o = (v, n, off) => `<option value="${v}"${off ? ' disabled' : ''}>${n}</option>`;
      s.innerHTML = `${o('', g.sure ? `自動判斷：${short(g.is)}` : '自動判斷：不確定')}<optgroup label="自己選">${[...can].map((k) => o(k, KINDS[k])).join('')}</optgroup>${rest.length ? `<optgroup label="這份刀模折不成">${rest.map((k) => o(k, KINDS[k], true)).join('')}</optgroup>` : ''}`;
    }
    s.value = d.kind || '';
    tip.textContent = d.kind ? '照你選的盒型折。還有哪裡不對，可以點下面的折線改角度。' : g.sure ? '折法不對的話，在這裡換成正確的盒型。' : `認不出這是哪一種盒型，先當成${short(g.is)}來折。請選一個最接近的。`;
    tip.classList.toggle('ask', !d.kind && !g.sure);
  }
  function sync() {
    const d = dims(), { arch } = plan(), book = isBook(d), h = hingeAt(), a = h ? angleOf(h) : 0;
    if (!h) sel = null;
    draw();
    for (const b of host.querySelectorAll('[data-to]')) b.setAttribute('aria-pressed', String(b.dataset.to === '1' ? open() > 0.98 : open() < 0.02 && (!book || (b.dataset.lid !== undefined) === lid() > 1)));
    host.querySelector('.seg').classList.toggle('three', book); host.querySelector('[data-lid]').hidden = !book; host.querySelector('[data-to="0"]').textContent = book ? '闔上' : '折起來';
    $('.fold-lid').hidden = !book || open() > 0.98; $('#fold-lid').value = lid(); $('.fold-lid output').textContent = `${Math.round(lid())}°`;
    POSES.forEach(([v, n], i) => { $('#fold-pose').options[i].textContent = book ? BOOK_POSES[v] : n; });
    kinds(d);
    const fill = pocketsOf(d).length ? fillOf(d) : null;
    $('.fold-fill').hidden = !fill; if (fill) { $('#fold-fill').value = fill; $('#fold-tint').value = d.tint || FILL_COLOR; $('#fold-tint').hidden = fill === 'empty' || fill === 'none'; }
    $('.fold-edit').hidden = !h;
    $('.fold-tip').textContent = arch ? `弧線往內壓之後，盒身會自己鼓起來：弧線越深，鼓得越高。${arch.slot >= 0 ? '側邊的插舌插進切口就卡住，不用上膠。' : ''}點另一片可以換成正面。` : h ? '正的角度往內側折，負的往外側。再點一次折線就取消選取。' : '點一片當主面，其他片會繞著它折。點折線可以改角度、換方向或不折。';
    if (h) { range.value = a; if (document.activeElement !== num) num.value = a; for (const b of host.querySelectorAll('[data-q]')) if (b.dataset.q !== 'rev') b.setAttribute('aria-pressed', String(+b.dataset.q === a)); }
    $('#fold-pose').value = posedAs(d);
    $('[data-a=all]').setAttribute('aria-pressed', String(!!d.all));
    $('[data-a=auto]').disabled = !['kind', ...EDITS].some((k) => d[k] !== undefined);
  }
  return { sync, clear: () => { sel = null; drawn = null; } };
}
