// 檔案裡的圖層各自是什麼：印刷、白墨、後加工，或不會印的標示。先看圖層名稱，特別色有取名的再看特別色的名稱。
// 後加工的代號和 textures.js 的 FINISHES 相同。判斷只是預設值，使用者在確認視窗裡可以改
export const PART_ROLES = {
  art: '印刷圖稿', white: '白墨', foil: '燙金／燙銀', coldfoil: '冷燙', foil3d: '立體燙金', raisefoil: '立體浮金', spotuv: '局部光', glitter: '星鑽／亮粉', emboss: '打凸', deboss: '打凹', none: '不使用',
};
const NAMES = [
  ['none', /標示|標注|標註|說明|註解|備註|圖例|示意|參考|note|legend|\bspec\b|annotation|reference/i],
  ['raisefoil', /浮金|浮銀/],
  ['foil3d', /(立體|浮雕|3d).{0,4}(燙|箔|foil)/i],
  ['coldfoil', /冷燙|cold.?foil/i],
  ['foil', /燙|烫|箔|foil|hot.?stamp/i],
  ['glitter', /星鑽|亮粉|glitter/i],
  ['spotuv', /局部|上光|亮油|光油|varnish|spot.?gloss|(^|[^a-z])uv([^a-z]|$)/i],
  ['deboss', /打凹|壓凹|擊凹|deboss/i],
  ['emboss', /打凸|壓凸|擊凸|起凸|打突|壓突|擊突|emboss/i],
  ['white', /白墨|白版|打白|鋪白|襯白|white.?(ink|base|plate)|^white$/i],
];
export const partNamed = (s) => (!s ? null : NAMES.find(([, r]) => r.test(s))?.[0] || null);
// 這個物件算在哪一組：特別色的名稱認得出是加工的優先，其餘照圖層
export function partOf(o) {
  const spot = o.ink?.spots ? Object.keys(o.ink.spots).find(partNamed) : null;
  return spot && !partNamed(o.layer) ? `S:${spot}` : `L:${o.layer || ''}`;
}
const isGrey = (k) => !!k && !k.spots && (k.rgb ? Math.max(...k.rgb) - Math.min(...k.rgb) < 0.09 : Math.max(k.c, k.m, k.y) - Math.min(k.c, k.m, k.y) < 0.13);
const isGold = (k) => !!k && !k.spots && (k.rgb ? k.rgb[0] - k.rgb[2] > 0.15 && k.rgb[0] > k.rgb[1] : k.y - k.c > 0.15 && k.y > k.m);

// 成品範圍裡有哪些圖層。inside(box)：碰不碰得到成品；covers(box)：是不是整片蓋住成品；skip(o)：刀模線
// 回傳 [{ key, name, ink, n, role }]，由下往上；metal：底色像是金屬紙的示意時建議的紙材
export function partsOf(items, { inside, covers, skip }) {
  const map = new Map();
  for (const o of items) {
    if (!o.box || skip(o) || !inside(o.box)) continue;
    const key = partOf(o); let p = map.get(key);
    if (!p) map.set(key, (p = { key, name: key.slice(2), inks: new Map(), n: 0, only: true }));
    p.n++; if (!covers(o.box) || !['shade', 'fill'].includes(o.t)) p.only = false;
    if (o.ink && !o.ink.none) { const c = JSON.stringify([o.ink.c, o.ink.m, o.ink.y, o.ink.k, o.ink.rgb, o.ink.spots]); const q = p.inks.get(c) || { ink: o.ink, n: 0 }; q.n++; p.inks.set(c, q); }
  }
  const list = [...map.values()].map(({ inks, ...p }) => ({ ...p, ink: [...inks.values()].sort((a, b) => b.n - a.n)[0]?.ink || null, role: partNamed(p.name) || 'art' }));
  // 有白墨就不是印在白紙上。最底下那一層只有整片的灰色或金色，是在示意紙的顏色，不會印
  const white = list.some((p) => p.role === 'white'), low = list[0];
  let metal = null;
  if (white && low?.only && list.length > 1 && (isGrey(low.ink) || isGold(low.ink))) { low.role = 'none'; low.base = true; metal = isGrey(low.ink) ? 'silver' : 'gold'; }
  return { list, metal };
}
