// 類別（工作台）：主頁的卡片、各頁的標題與頁首的類別選單都依這份清單。
// 不引用 three.js，主頁也能直接使用。group 對應 products.js 各品項的 group。
export const CATEGORIES = [
  { id: 'album', name: '專輯包裝', en: 'Album Packaging', page: 'album.html', lead: '黑膠封套、CD 紙套、Digipak 與寶麗盒的公版結構。' },
  { id: 'print', name: '一般印刷', en: 'General Print', page: 'print.html', lead: '名片、明信片、海報等平面印刷品，以及對折、包折、彈簧折、開門折、觀音折等折頁，還有邀請卡信封與紅包袋。' },
  { id: 'box', name: '刀模包裝', en: 'Die-cut Packaging', page: 'box.html', lead: '公版盒型依尺寸展開刀模。' },
  { id: 'custom', name: '自訂刀模', en: 'Custom Dieline', page: 'custom.html', lead: '上傳自己的刀模檔，折成立體，放上圖稿與後加工看效果。' },
];

// 不做打樣的兩個工具頁：和工作台並列在選單與主頁
export const TOOLS = [
  { id: 'check', name: '檔案檢查', en: 'Preflight', page: 'check.html', lead: '上傳要印的檔案，檢查出血、四色黑、墨量與圖片解析度。' },
  { id: 'materials', name: '材質室', en: 'Material Library', page: 'materials.html', lead: '翻看與比較紙張、箔色、上膜與後加工。' },
];

export const getCategory = (id) => CATEGORIES.find((c) => c.id === id) || null;

// 目前頁面的類別：打包版直接寫在頁面裡（window.__PROOFROOM_CATEGORY__），
// 開發版用網址參數（app.html?c=album）。都沒有時為 null：所有類別同頁，以類別膠囊切換
export function pageCategory() {
  const baked = typeof window !== 'undefined' && window.__PROOFROOM_CATEGORY__;
  if (baked) return getCategory(baked);
  try { return getCategory(new URLSearchParams(location.search).get('c')); } catch { return null; }
}

// 各類別頁的網址：打包版是同資料夾的獨立檔案，開發版是 app.html 加參數
export const pageHref = (id) => (typeof window !== 'undefined' && (window.__PROOFROOM_CATEGORY__ || window.__PROOFROOM_DIST__) ? getCategory(id).page : `app.html?c=${id}`);
export const HUB_HREF = 'index.html';

// 頁首的切換選單：各工作台、兩個工具頁與主頁。cur 是目前頁面的 id
export function fillMenu(cur) {
  const menu = document.getElementById('cat-menu'), all = [...CATEGORIES, ...TOOLS], now = all.find((c) => c.id === cur);
  menu.hidden = false;
  document.getElementById('cat-cur').textContent = now.name;
  const item = (c, href) => (c.id === cur ? `<a aria-current="page"><b>${c.name}</b><small>${c.en}</small></a>` : `<a href="${href}"><b>${c.name}</b><small>${c.en}</small></a>`);
  document.getElementById('cat-pop').innerHTML = CATEGORIES.map((c) => item(c, pageHref(c.id))).join('') + '<hr>' + TOOLS.map((c) => item(c, c.page)).join('')
    + `<a class="hub" href="${HUB_HREF}"><b>主頁</b><small>Home</small></a>`;
  // 點選單外面或按 Esc 時收起
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
}
