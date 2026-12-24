// 類別（工作台）：主頁的三張卡片、各頁的標題與頁首的類別選單都依這份清單。
// 不引用 three.js，主頁也能直接使用。group 對應 products.js 各品項的 group。
export const CATEGORIES = [
  { id: 'album', name: '專輯包裝', en: 'Album Packaging', page: 'album.html', lead: '黑膠封套、CD 紙套、Digipak 與寶麗盒的公版結構。' },
  { id: 'print', name: '一般印刷', en: 'General Print', page: 'print.html', lead: '名片、明信片、海報等平面印刷品，以及對折、包折、彈簧折、開門折、觀音折等折頁，還有邀請卡信封與紅包袋。' },
  { id: 'box', name: '刀模包裝', en: 'Die-cut Packaging', page: 'box.html', lead: '公版盒型依尺寸展開刀模；自訂刀模開發中。' },
];

export const getCategory = (id) => CATEGORIES.find((c) => c.id === id) || null;

// 目前頁面的類別：打包版直接寫在頁面裡（window.__PROOFROOM_CATEGORY__），
// 開發版用網址參數（app.html?c=album）。都沒有時為 null：三個類別同頁，以類別膠囊切換
export function pageCategory() {
  const baked = typeof window !== 'undefined' && window.__PROOFROOM_CATEGORY__;
  if (baked) return getCategory(baked);
  try { return getCategory(new URLSearchParams(location.search).get('c')); } catch { return null; }
}

// 各類別頁的網址：打包版是同資料夾的獨立檔案，開發版是 app.html 加參數
export const pageHref = (id) => (typeof window !== 'undefined' && window.__PROOFROOM_CATEGORY__ ? getCategory(id).page : `app.html?c=${id}`);
export const HUB_HREF = 'index.html';
