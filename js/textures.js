// 紙材、上膜、後加工的資料表，以及把「圖稿 + 遮罩」合成為 PBR 貼圖的流程
import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

/* ---------- 紙材 ---------- */
// rough: 表面粗糙度；detail: 紙紋種類；bulk: 每 gsm 的厚度 (µm)；inkDull: 油墨吸收造成的色彩變鈍程度
// colorVar：紙色不均的程度（畫在紙紋貼圖的透明度裡，貼近看仍然細緻）；white：可以鋪白墨底的紙，值是預設的鋪法（見 WHITE_MODES）
// foil：裱銀箔的卡紙。metal 不到 1，留一點漫射，反射到暗處時才不會整片變黑；紙紋另外疊一層大片的起伏
// spec：紙面的反光強度（省略 = 1；水彩紙這類蓬鬆、無光的紙要很低），上了膜就看膜的光澤
// tones：這種紙常見的顏色，列在紙色旁邊直接點選
// core：紙芯與未裱面的顏色（銀箔卡是白卡裱銀箔，切邊與背面是白的）
// 前五種是常用紙材，其餘（art）在介面上歸為美術紙材
// red：紅包專用紙，只出現在紅包袋。紙本身就是紅的，圖案直接印或燙在上面；print 是印在正面的花紋（見 patterns.js）：油墨的顏色、金屬感與粗糙度，both 是兩面都有
// 有 core 的是單面染紅、背面與切邊為白（依紅包紙商的規格表），其餘整張紙都是紅的
// 紙的分類（選單與材質室共用）
export const PAPER_GROUPS = { basic: '常用紙材', board: '卡紙與特殊基材', emboss: '壓紋紙', shine: '珠光與金屬', raw: '素材感', red: '紅包專用紙' };
// gsm 常見規格、use 適合做什麼、tip 印刷時的提醒：材質室與選單用，實際規格依紙廠為準
export const PAPERS = [
  // 常用紙材
  { id: 'coated-gloss', g: 'basic', name: '銅版紙', note: '亮面塗佈', color: '#fbfbf9', rough: 0.24, detail: 'none', detailStrength: 0, bulk: 0.9, inkDull: 0, coat: 0.45, gsm: '80–400 g', use: '海報、型錄、貼紙', tip: '顏色最鮮豔，反光也最明顯；手寫不容易乾。' },
  { id: 'coated-matte', g: 'basic', name: '雪銅紙', note: '霧面塗佈', color: '#f8f8f5', rough: 0.62, detail: 'coated', detailStrength: 0.03, bulk: 1.0, inkDull: 0.03, gsm: '80–400 g', use: '畫冊、菜單、名片', tip: '深色大底容易留下指紋與刮痕，建議上膜。' },
  { id: 'uncoated', g: 'basic', name: '模造紙', note: '道林・無塗佈', color: '#f6f4ec', rough: 0.88, detail: 'offset', detailStrength: 0.1, bulk: 1.25, inkDull: 0.14, gsm: '60–250 g', use: '內頁、信紙、便條', tip: '會吸墨，印出來比螢幕上暗、淡一點，墨量要低。' },
  { id: 'cream', g: 'basic', name: '米色道林', note: '微黃・好閱讀', color: '#f3ead2', rough: 0.88, detail: 'offset', detailStrength: 0.1, bulk: 1.3, inkDull: 0.15, gsm: '80–120 g', use: '書籍內頁、筆記本', tip: '白色的地方會是米色，淺色會偏黃。' },
  { id: 'white-kraft', g: 'basic', name: '白牛皮', note: '漂白・韌性好', color: '#f4f2ea', rough: 0.7, detail: 'kraft', detailStrength: 0.22, bulk: 1.2, inkDull: 0.1, colorVar: 0.03, gsm: '100–120 g', use: '提袋、信封', tip: '纖維長、不容易破，適合要承重的袋子。' },
  // 卡紙與特殊基材
  { id: 'art-card', g: 'board', name: '一級卡', note: '亮白・微光澤', color: '#fcfcfb', rough: 0.42, detail: 'coated', detailStrength: 0.03, bulk: 1.12, inkDull: 0.02, coat: 0.12, gsm: '約 250 µm 厚', use: '名片、卡片、書衣', tip: '最普遍的名片紙，挺度好。' },
  { id: 'ivory', g: 'board', name: '象牙卡', note: '平滑・溫潤', color: '#f7f2e6', rough: 0.72, detail: 'coated', detailStrength: 0.12, bulk: 1.2, inkDull: 0.05, gsm: '250–310 g', use: '名片、喜帖、卡片', tip: '紙色略帶米黃，細字印起來清楚。' },
  { id: 'grayback', g: 'board', name: '灰銅卡', note: '正面白・背面灰', color: '#f8f8f6', rough: 0.36, detail: 'coated', detailStrength: 0.05, bulk: 1.25, inkDull: 0.03, coat: 0.2, core: '#8f8e8a', duplex: true, gsm: '270–450 g', use: '彩盒、包裝內襯', tip: '背面是灰色的，不適合需要印背面的東西。' },
  { id: 'black', g: 'board', name: '黑卡紙', note: '全透黑', color: '#1d1d1f', rough: 0.8, detail: 'offset', detailStrength: 0.2, bulk: 1.2, inkDull: 0.1, white: 'all', under: '黑卡', gsm: '200–350 g', use: '邀請卡、名片、包裝', tip: '一般油墨印不出來，要鋪白墨、燙金或打凸。' },
  { id: 'synthetic', g: 'board', name: '合成紙', note: '防水・撕不破', color: '#fafafa', rough: 0.5, detail: 'coated', detailStrength: 0.04, bulk: 0.85, inkDull: 0.01, coat: 0.1, gsm: '約 200 g', use: '戶外貼紙、菜單、吊牌', tip: '質感偏塑膠，不能做需要高溫的加工。' },
  // 壓紋紙
  { id: 'linen', g: 'emboss', name: '萊妮紙', note: '細十字布紋', color: '#f5f2ea', rough: 0.86, detail: 'linen', detailStrength: 0.15, bulk: 1.3, inkDull: 0.12, colorVar: 0.05, gsm: '120–250 g', use: '名片、信封、邀請卡', tip: '斜著光看才明顯，滿版的深色會有細小的白點。' },
  { id: 'felt', g: 'emboss', name: '蛋殼紋', note: '細密圓鈍小坑', color: '#f4f1e9', rough: 0.9, detail: 'felt', detailStrength: 0.17, bulk: 1.35, inkDull: 0.14, gsm: '120–300 g', use: '封面、明信片、卡片', tip: '紋路細，圖文都清楚，摸起來帶一點澀。' },
  { id: 'grid', g: 'emboss', name: '安格紙', note: '菱形小點紋', color: '#f7f5ee', rough: 0.86, detail: 'grid', detailStrength: 0.14, bulk: 1.3, inkDull: 0.12, gsm: '約 300 g', use: '名片、卡片', tip: '紋路整齊，適合留白多的設計。' },
  { id: 'ripple', g: 'emboss', name: '細波紙', note: '細密岩石紋', color: '#f6f4f0', rough: 0.95, spec: 0.5, detail: 'rock', detailStrength: 0.18, bulk: 1.3, inkDull: 0.14, gsm: '120–220 g', use: '信封、卡片、書衣', tip: '像更細的水彩紙，圖文都還算清楚。' },
  { id: 'fine', g: 'emboss', name: '細紋紙', note: '彎曲短紋', color: '#f7f5ef', rough: 0.85, detail: 'fine', detailStrength: 0.1, bulk: 1.25, inkDull: 0.11, gsm: '約 220 g', use: '名片、邀請卡', tip: '紋路很淺，要斜著光看才明顯。' },
  { id: 'stone', g: 'emboss', name: '雅紋紙', note: '細密木石紋', color: '#f7f5f1', rough: 0.95, spec: 0.5, detail: 'stone', detailStrength: 0.17, bulk: 1.3, inkDull: 0.14, gsm: '約 220 g', use: '卡片、封面', tip: '紋路有方向，正反面排版時留意一致。' },
  { id: 'watercolor', g: 'emboss', name: '水彩紙', note: '水彩畫紙紋・無光', color: '#f8f6ef', rough: 1, spec: 0.15, detail: 'water', detailStrength: 0.27, bulk: 1.45, inkDull: 0.18, gsm: '約 220 g', use: '插畫、明信片、藝術微噴', tip: '幾乎不反光，顏色柔和；紙面有起伏，小字要稍微加粗。' },
  { id: 'streak', g: 'emboss', name: '儷紋紙', note: '直紋・斑駁條紋', color: '#f6f3ea', rough: 0.84, detail: 'streak', detailStrength: 0.14, bulk: 1.3, inkDull: 0.12, gsm: '216–240 g', use: '喜帖、名片、封套', tip: '條紋有方向，拼版時要注意；細線與紋路同方向時容易斷。' },
  // 珠光與金屬
  { id: 'pearl', g: 'shine', name: '珠光紙', note: '金屬珠光', color: '#eeeef2', rough: 0.34, detail: 'coated', detailStrength: 0.05, bulk: 1.05, inkDull: 0.04, metal: 0.45, irid: 0.12, pearlT: 0.9, gsm: '120–300 g', use: '喜帖、邀請卡', tip: '淺色才看得出珠光，滿版深色會蓋住。' },
  { id: 'starlight', g: 'shine', name: '星幻紙', note: '珍珠光・細皺粒', color: '#e9e4da', rough: 0.36, detail: 'pearl', detailStrength: 0.06, bulk: 1.3, inkDull: 0.05, metal: 0.55, irid: 0.05, pearlT: 0.72, gsm: '約 285 g', use: '名片、卡片', tip: '偏暖的珍珠色，配燙金很搭。' },
  { id: 'champagne', g: 'shine', name: '彩幻紙', note: '象牙白・細珍珠光', color: '#f3ecdf', rough: 0.36, detail: 'dust', detailStrength: 0.1, colorVar: 0.26, bulk: 1.15, inkDull: 0.05, metal: 0.45, irid: 0.1, pearlT: 0.6, gsm: '約 220 g', use: '喜帖、邀請卡', tip: '底色微黃，藍色與紫色印上去會稍微偏灰。' },
  { id: 'lavender', g: 'shine', name: '奇幻紙', note: '淡粉紫金屬光', color: '#e2d3e4', rough: 0.36, detail: 'coated', detailStrength: 0.1, bulk: 1.2, inkDull: 0.05, metal: 0.5, irid: 0.14, pearlT: 1.0, gsm: '約 250 g', use: '卡片、美妝包裝', tip: '紙本身有顏色，膚色與黃色會改變。' },
  { id: 'dazzle', g: 'shine', name: '炫光紙', note: '細金屬粉光', color: '#cfcfca', rough: 0.36, detail: 'dust', detailStrength: 0.24, colorVar: 1, bulk: 1.15, inkDull: 0.05, metal: 0.6, white: 'whites', under: '紙面的底色', gsm: '120–285 g', use: '紅包、賀卡、禮盒', tip: '有多種顏色；選深色時要鋪白墨，圖稿顏色才準。',
    tones: [['銀白', '#cfcfca'], ['淡金', '#d8c08a'], ['金銅', '#bd8a4e'], ['酒紅', '#6e423a'], ['深褐', '#453a31'], ['墨綠', '#3b4128']] },
  { id: 'hide', g: 'shine', name: '金綺紙', note: '細顆粒・微光', color: '#eee8d8', rough: 0.42, detail: 'grain', detailStrength: 0.06, bulk: 1.25, inkDull: 0.07, metal: 0.35, gsm: '約 310 g', use: '名片、證書、封面', tip: '紋路加上光澤，小字建議加粗一點。' },
  { id: 'willow', g: 'shine', name: '柳葉紙', note: '銀色柳絮紋', color: '#f0ece0', rough: 0.6, detail: 'offset', detailStrength: 0.1, bulk: 1.2, inkDull: 0.08, print: { kind: 'willow', color: '#dfe0df', metal: 0.75, rough: 0.3, both: true }, gsm: '約 209 g', use: '喜帖、書衣', tip: '柳絮長短不一，斜光下才會亮起來。' },
  { id: 'goldleaf', g: 'shine', name: '金陽紙', note: '金箔碎紋', color: '#f1e8d3', rough: 0.82, detail: 'offset', detailStrength: 0.12, bulk: 1.25, inkDull: 0.12, print: { kind: 'flake', color: '#d9ae52', metal: 0.95, rough: 0.28, both: true }, gsm: '約 120 g', use: '包裝紙、書衣、紅包', tip: '金箔的位置每一張都不同，不會剛好對到圖案。' },
  { id: 'silver', g: 'shine', name: '銀箔卡', note: '亮銀・近似鏡面', color: '#c0c1c2', rough: 0.14, detail: 'foil', detailStrength: 0.03, bulk: 1.05, inkDull: 0, foil: true, metal: 0.84, white: 'whites', core: '#f3f2ee', under: '銀箔', gsm: '約 300 g', use: '彩盒、卡片', tip: '直接印會有金屬色，要正常的顏色就鋪白墨。' },
  { id: 'gold', g: 'shine', name: '金箔卡', note: '亮金・近似鏡面', color: '#d4ad4f', rough: 0.15, detail: 'foil', detailStrength: 0.03, bulk: 1.05, inkDull: 0, foil: true, metal: 0.84, white: 'whites', core: '#f3f2ee', under: '金箔', gsm: '約 300 g', use: '禮盒、賀卡', tip: '藍、綠印上去會變濁，建議鋪白墨。' },
  { id: 'silver-matte', g: 'shine', name: '霧銀卡', note: '霧面・細直紋', color: '#c2c7ca', rough: 0.44, detail: 'satin', detailStrength: 0.036, bulk: 1.05, inkDull: 0, foil: 'matte', metal: 0.72, white: 'whites', core: '#f3f2ee', under: '霧銀', gsm: '約 300 g', use: '彩盒、酒盒、卡片', tip: '反光柔和，比亮銀不容易看到刮痕與指紋；要正常的顏色就鋪白墨。' },
  { id: 'gold-matte', g: 'shine', name: '霧金卡', note: '霧面・細直紋', color: '#d0b676', rough: 0.44, detail: 'satin', detailStrength: 0.036, bulk: 1.05, inkDull: 0, foil: 'matte', metal: 0.72, white: 'whites', core: '#f3f2ee', under: '霧金', gsm: '約 300 g', use: '禮盒、賀卡、證書', tip: '有淡金也有深金，可以用紙色調整；藍、綠印上去會變濁，建議鋪白墨。' },
  { id: 'laser', g: 'shine', name: '雷射卡', note: '彩虹炫光', color: '#c3c4c9', rough: 0.13, detail: 'foil', detailStrength: 0.016, bulk: 1.05, inkDull: 0, foil: true, metal: 0.72, irid: 0.15, holo: 1, white: 'whites', core: '#f3f2ee', under: '雷射膜', gsm: '約 300 g', use: '卡牌、貼紙、美妝盒', tip: '彩虹會隨角度改變，圖文要夠大、夠深才看得清楚。' },
  // 素材感
  { id: 'kraft', g: 'raw', name: '牛皮紙', note: '未漂白', color: '#b18c68', rough: 0.9, detail: 'kraft', detailStrength: 0.4, bulk: 1.3, inkDull: 0.16, colorVar: 0.2, white: 'whites', under: '牛皮紙', gsm: '80–350 g', use: '提袋、紙盒、吊牌', tip: '顏色會變深，白色要用白墨印。' },
  { id: 'cotton', g: 'raw', name: '棉絮紙', note: '細纖維・草籽點', color: '#e6dcc0', rough: 0.95, spec: 0.5, detail: 'cotton', detailStrength: 0.2, bulk: 1.35, inkDull: 0.16, colorVar: 0.1, print: { kind: 'seed', color: '#5d4f33', metal: 0, rough: 0.95, both: true }, white: 'whites', under: '棉絮紙', gsm: '約 300 g', use: '名片、吊牌、包裝', tip: '草籽的位置每一張都不同，小字旁邊要留意。',
    tones: [['米黃', '#e6dcc0'], ['淺棕', '#bfb297'], ['灰白', '#d9dad5'], ['白', '#efeff0']] },
  { id: 'recycled', g: 'raw', name: '再生紙', note: '細纖維・零星雜點', color: '#b7b6b0', rough: 0.95, spec: 0.5, detail: 'speck', detailStrength: 0.16, bulk: 1.3, inkDull: 0.16, colorVar: 0.13, print: { kind: 'mote', color: '#2f2c28', metal: 0, rough: 0.95, both: true }, white: 'whites', under: '再生紙', gsm: '70–400 g', use: '名片、吊牌、環保包裝', tip: '底色會讓圖稿變深，黑色與單色印刷最耐看。',
    tones: [['灰', '#b7b6b0'], ['暖灰', '#c8c5b8'], ['土色', '#cdab78'], ['米白', '#e8e2d2']] },
  { id: 'cloud', g: 'raw', name: '雲彩紙', note: '不規則細凹紋', color: '#f4f2ec', rough: 0.86, detail: 'cloud', detailStrength: 0.34, bulk: 1.25, inkDull: 0.13, colorVar: 0.16, white: 'none', under: '紙面的底色', gsm: '185–230 g', use: '證書、封面、名片', tip: '摺紋的位置不規則，細線與小字要避開太淺的顏色。',
    tones: [['白', '#f4f2ec'], ['米黃', '#f3e3a4'], ['淺灰', '#c3bdac'], ['黃', '#f5c518'], ['橘', '#f0a21c'], ['紅', '#b51d2f'], ['粉紅', '#eab4b6'], ['淺綠', '#c3e79c'], ['薄荷', '#b0e3dc'], ['水藍', '#a5e0ee'], ['藍', '#62b8e2'], ['紫', '#9188cb']] },
  // 紅包紙：紙的原色當底，只用在紅包袋
  { id: 'red-phoenix', g: 'red', red: true, name: '鳳花紋', note: '壓紋・珍珠光・背白', color: '#d91c0a', rough: 0.66, spec: 0.6, detail: 'coated', detailStrength: 0.08, bulk: 1.15, inkDull: 0.05, white: 'none', core: '#f3efec', print: { kind: 'phoenix', color: '#ea5628', metal: 0.62, rough: 0.36, relief: 0.032 } },
  { id: 'red-maple', g: 'red', red: true, name: '楓葉紋', note: '細線葉片・背白', color: '#d6261c', rough: 0.58, detail: 'coated', detailStrength: 0.08, bulk: 1.15, inkDull: 0.05, white: 'none', core: '#f3efec', print: { kind: 'maple', color: '#f3957a', metal: 0.3, rough: 0.4 } },
  { id: 'red-strand', g: 'red', red: true, name: '金絲紋', note: '棉絲紋・背白', color: '#cf1607', rough: 0.68, detail: 'coated', detailStrength: 0.12, bulk: 1.2, inkDull: 0.06, white: 'none', core: '#f3efec', print: { kind: 'strand', color: '#f0ab78', metal: 0.3, rough: 0.42 } },
  { id: 'red-velvet', g: 'red', red: true, name: '絲絨紋', note: '素面細壓紋', color: '#c61518', rough: 0.74, detail: 'satin', detailStrength: 0.6, bulk: 1.3, inkDull: 0.08, white: 'none' },
  { id: 'red-star', g: 'red', red: true, name: '滿天星', note: '銀色亮點', color: '#b8172f', rough: 0.68, detail: 'fiber', detailStrength: 0.22, bulk: 1.2, inkDull: 0.06, white: 'none', print: { kind: 'star', color: '#f4e4e2', metal: 0.75, rough: 0.25, both: true } },
  { id: 'red-linen', g: 'red', red: true, name: '紅萊妮', note: '細十字布紋', color: '#b5142b', rough: 0.8, detail: 'linen', detailStrength: 0.17, bulk: 1.3, inkDull: 0.1, white: 'none', colorVar: 0.04 },
];
// 已經併到別種的紙：舊的存檔與網址照樣能開（直紋紙與儷紋紙是同一種紙）
export const paperSpec = (pap, lam) => (lam.rough === undefined ? pap.spec ?? 1 : 1);
export const PAPER_ALIAS = { laid: 'streak' };

// 白墨底：先印一層不透明的白，再印彩色。沒有鋪白的地方，油墨是半透明的，會透出牛皮、黑卡或銀箔的底
export const WHITE_MODES = {
  whites: '只印圖稿中的白色',
  all: '圖稿有畫面的地方全部鋪底',
  upload: '上傳白墨圖層',
  none: '不印白墨',
};

export const LAMINATIONS = [
  { id: 'none', name: '無上膜' },
  { id: 'gloss', name: '亮膜', coat: 1, coatRough: 0.035, detailMul: 0.3 },
  { id: 'matte', name: '霧膜', rough: 0.58, metalRough: 0.4, detailMul: 0.5, dull: 0.03 },
  { id: 'soft', name: '觸感膜（絲絨膜）', rough: 0.8, metalRough: 0.48, detailMul: 0.45, sheen: 0.15, dull: 0.07 },
  { id: 'varnish', name: '上光油', coat: 0.45, coatRough: 0.14, detailMul: 0.9 },
];

// 箔色以 sRGB 0–1 表示
// g：分組。irid：薄膜干涉的強度（細碎的彩紋）；holo：雷射箔的彩虹炫光，在著色器裡依角度計算（見 holoChunk）
// cells：碎點雷射的亮片大小（mm）；clear：透明箔，底下的顏色看得到
export const FOIL_GROUPS = { gold: '金', silver: '銀與深色', color: '彩色', laser: '雷射' };
export const FOILS = {
  gold: { g: 'gold', name: '亮金', color: [0.95, 0.77, 0.42], metal: 1, rough: 0.13 },
  mattegold: { g: 'gold', name: '霧金', color: [0.86, 0.7, 0.42], metal: 1, rough: 0.42 },
  champagne: { g: 'gold', name: '香檳金', color: [0.93, 0.83, 0.64], metal: 1, rough: 0.16 },
  redgold: { g: 'gold', name: '赤金', color: [0.92, 0.62, 0.27], metal: 1, rough: 0.14 },
  rosegold: { g: 'gold', name: '玫瑰金', color: [0.94, 0.68, 0.6], metal: 1, rough: 0.15 },
  copper: { g: 'gold', name: '古銅', color: [0.82, 0.5, 0.32], metal: 1, rough: 0.2 },
  silver: { g: 'silver', name: '亮銀', color: [0.94, 0.94, 0.96], metal: 1, rough: 0.12 },
  mattesilver: { g: 'silver', name: '霧銀', color: [0.86, 0.87, 0.89], metal: 1, rough: 0.4 },
  gunmetal: { g: 'silver', name: '槍灰', color: [0.4, 0.41, 0.44], metal: 1, rough: 0.17 },
  black: { g: 'silver', name: '亮黑', color: [0.035, 0.035, 0.04], metal: 0.6, rough: 0.08 },
  matteblack: { g: 'silver', name: '霧黑', color: [0.045, 0.045, 0.05], metal: 0.2, rough: 0.5 },
  white: { g: 'silver', name: '白色色箔', color: [0.96, 0.96, 0.95], metal: 0, rough: 0.45 },
  pearl: { g: 'silver', name: '珠光白', color: [0.95, 0.94, 0.96], metal: 0.45, rough: 0.26, irid: 0.2 },
  red: { g: 'color', name: '亮紅', color: [0.78, 0.1, 0.12], metal: 1, rough: 0.15 },
  pink: { g: 'color', name: '亮粉紅', color: [0.94, 0.45, 0.6], metal: 1, rough: 0.15 },
  purple: { g: 'color', name: '亮紫', color: [0.5, 0.27, 0.74], metal: 1, rough: 0.15 },
  blue: { g: 'color', name: '亮藍', color: [0.2, 0.4, 0.88], metal: 1, rough: 0.15 },
  teal: { g: 'color', name: '湖水綠', color: [0.2, 0.68, 0.7], metal: 1, rough: 0.15 },
  green: { g: 'color', name: '亮綠', color: [0.2, 0.62, 0.38], metal: 1, rough: 0.15 },
  brown: { g: 'color', name: '咖啡', color: [0.42, 0.24, 0.15], metal: 1, rough: 0.17 },
  holo: { g: 'laser', name: '雷射銀', color: [0.92, 0.92, 0.95], metal: 1, rough: 0.08, irid: 0.15, holo: 1 },
  hologold: { g: 'laser', name: '雷射金', color: [0.95, 0.79, 0.46], metal: 1, rough: 0.09, irid: 0.1, holo: 0.85 },
  holocell: { g: 'laser', name: '碎點雷射', color: [0.92, 0.92, 0.95], metal: 1, rough: 0.1, irid: 0.12, holo: 1, cells: 1.1 },
  holoclear: { g: 'laser', name: '透明雷射', color: [0.92, 0.92, 0.95], metal: 0.5, rough: 0.12, irid: 0.12, holo: 1, clear: true },
};

// 冷燙的底箔：多半燙銀，再把彩色疊印上去
// 選單裡的色塊（CSS）：金屬是斜向的亮暗，雷射帶一點彩虹
const css = (c, k = 1) => `rgb(${c.map((v) => Math.round(Math.min(1, v * k + Math.max(0, k - 1) * 0.35) * 255)).join(' ')})`;
export function foilSwatch(id) {
  const F = FOILS[id], c = F.color;
  if (F.cells) return 'conic-gradient(from 20deg at 30% 35%, #dfe6ff, #a9d9d4 15%, #f0d9f2 30%, #9fa6bb 45%, #ffe9c9 60%, #b9c5ee 75%, #e9f7ea 90%, #dfe6ff)';
  if (F.clear) return 'linear-gradient(135deg, #ffd9ec 0%, #fff 25%, #d5f1ff 50%, #fff 72%, #e8dcff)';
  if (F.holo) return `linear-gradient(120deg, ${css(c, 1.02)}, #f3b8d9 22%, #bfe6f4 42%, ${css(c)} 56%, #cdeebf 74%, #cdbcf3)`;
  return F.rough > 0.35 ? `linear-gradient(135deg, ${css(c, 1.06)}, ${css(c, 0.88)})` : `linear-gradient(135deg, ${css(c, 1.18)}, ${css(c, 0.72)} 38%, ${css(c, 1.24)} 56%, ${css(c, 0.66)})`;
}
export function paperSwatch(p) {
  if (p.holo) return foilSwatch('holo');
  if (p.id === 'gold') return foilSwatch('gold');
  if (p.foil === 'matte') { const c = hexToRgb(p.color); return `linear-gradient(135deg, ${css(c, 1.12)}, ${css(c, 0.86)})`; }
  if (p.foil) return 'linear-gradient(135deg, #f4f6f9, #a9aeb8 38%, #eef1f5 55%, #9aa0ab)';
  if (p.metal) { const c = hexToRgb(p.color); return `linear-gradient(135deg, ${css(c, 1.05)}, ${css(c, 0.9)} 48%, ${css(c, 1.08)})`; }
  if (['seed', 'mote'].includes(p.print?.kind)) return `radial-gradient(circle at 30% 35%, ${p.print.color} 0 4%, transparent 6%), radial-gradient(circle at 72% 60%, ${p.print.color} 0 4%, transparent 6%), radial-gradient(circle at 42% 80%, ${p.print.color} 0 3%, transparent 5%), ${p.color}`;
  if (p.print) return `radial-gradient(circle at 30% 30%, ${p.print.color} 0 9%, transparent 10%), radial-gradient(circle at 70% 62%, ${p.print.color} 0 11%, transparent 12%), ${p.color}`;
  return p.color;
}

export const COLD_FOILS = ['silver', 'gold', 'holo'];
// 冷燙上面疊印的顏色
export const COLD_OVER = { art: '疊印圖稿的彩色', grad: '疊印漸層', solid: '疊印單色', none: '不疊印（原箔色）' };
// 立體燙金的作法：用公母模壓紙，背面會出現相反的起伏
export const FOIL3D_WAYS = {
  up: { name: '打凸燙金', depth: 0.35 },
  down: { name: '打凹燙金', depth: 0.3 },
};
// 立體浮金：箔鋪在一層厚膜上，沒有壓到紙，背面平整；只有金、銀兩種
export const RAISE_FOILS = ['gold', 'silver'];

// sample: 對應範例圖稿中的哪一個遮罩
// tint：介面上代表這種加工的顏色（圖層色條、展開圖上的範圍標示）
export const FINISHES = {
  foil: { name: '燙金 / 燙箔', tint: '#ff7036', sample: 'title' },
  raisefoil: { name: '立體浮金 / 浮銀', tint: '#ffd76a', sample: 'title' },
  foil3d: { name: '立體燙金 / 燙銀', tint: '#ffb02e', sample: 'title' },
  coldfoil: { name: '冷燙', tint: '#b7a6ff', sample: 'moon' },
  spotuv: { name: '局部光（UV）', tint: '#bff2f0', sample: 'moon' },
  glitter: { name: '星鑽 / 亮粉 UV', tint: '#92ff5f', sample: 'rings' },
  emboss: { name: '壓凸', tint: '#cff1d2', sample: 'logo' },
  deboss: { name: '壓凹', tint: '#7fd48a', sample: 'logo' },
  whiteink: { name: '上層白墨', tint: '#f7f9f7', sample: 'title' },
  punch: { name: '打洞', tint: '#e6007e' },
  round: { name: '圓角', tint: '#e6007e' },
  diecut: { name: '鏤空 / 雷射切割', tint: '#5cc8c2', sample: 'window' },
};

/* ---------- 雜訊 ---------- */

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

// 碎點雷射：碎玻璃狀的小片，回傳所屬那一片的編號（0.05–1）
function cellHue(x, y, size) {
  const cx = Math.floor(x / size), cy = Math.floor(y / size);
  let best = 1e9, id = 0.5;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const px = (cx + i + hash2(cx + i, cy + j, 31)) * size - x, py = (cy + j + hash2(cx + i, cy + j, 37)) * size - y, d = px * px + py * py;
    if (d < best) { best = d; id = hash2(cx + i, cy + j, 41); }
  }
  return 0.05 + id * 0.95;
}

function pnoise(x, y, P, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a) => ((a % P) + P) % P;
  const a = hash2(m(xi), m(yi), seed), b = hash2(m(xi + 1), m(yi), seed);
  const c = hash2(m(xi), m(yi + 1), seed), d = hash2(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// u,v 在 [0,1) 的可無縫拼接 fbm；P 為最低頻格數
function fbm(u, v, P, oct, seed) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * pnoise(u * P * f, v * P * f, P * f, seed + o * 17);
    n += amp; amp *= 0.5; f *= 2;
  }
  return s / n;
}

/* ---------- 紙紋細節貼圖（無縫、實體尺寸 TILE_MM） ---------- */

export const TILE_MM = 24;
const FINE = ['kraft', 'linen', 'foil', 'satin', 'offset', 'grain', 'dust', 'pearl', 'cotton', 'speck', 'cloud']; // 纖維與布紋很細的紙，用兩倍的解析度
const detailCache = {};

// 背景執行緒裡沒有 document，改用 OffscreenCanvas
export function blankCanvas(w, h) {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c;
}

// flow：纖維順著抄紙方向的程度（0 = 任意方向）
function fiberLayer(count, lenMin, lenMax, width, seed, TILE = 512, flow = 0) {
  const c = blankCanvas(TILE, TILE);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rnd() * TILE, y = rnd() * TILE, a = flow ? (rnd() + rnd() + rnd() - 1.5) * Math.PI * (1 - flow) : rnd() * Math.PI;
    const l = lenMin + rnd() * (lenMax - lenMin);
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    ctx.strokeStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`;
    ctx.lineWidth = width * (0.5 + rnd());
    ctx.beginPath();
    const cx = (rnd() - 0.5) * l * 0.4;
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) {
      ctx.moveTo(x + ox, y + oy);
      ctx.quadraticCurveTo(x + ox + dx / 2 + cx, y + oy + dy / 2 - cx, x + ox + dx, y + oy + dy);
    }
    ctx.stroke();
  }
  const d = ctx.getImageData(0, 0, TILE, TILE).data;
  const out = new Float32Array(TILE * TILE);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

// 萊妮紙（依台灣紙商的紙樣照片）：成紙後用鋼輥壓上細麻布的織紋。底是筆直、很細的十字網，
// 其中有些紗線會有一段特別突起，形成長短不一的橫線與直線
const THREADS = 48; // 每 24 mm 的紗線數（0.5 mm 一條）
const ramp = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function linenHeight(u, v) {
  const yarn = (across, along, seed) => {
    const p = across * THREADS + (pnoise(along * 8, across * 8, 8, seed) - 0.5) * 0.22, k = Math.floor(p), f = p - k, id = (k + THREADS) % THREADS;
    const proud = ramp(pnoise(along * 5, 0.5, 5, seed + 100 + id * 13), 0.52, 0.72) * (0.35 + 0.65 * hash2(id, 9, seed)); // 突起的一段
    const slub = pnoise(along * 40, 0.5, 40, seed + 900 + id * 7);
    return Math.pow(Math.sin(Math.PI * f), 0.8) * (0.2 + 0.16 * hash2(id, 3, seed) + 0.14 * slub + 0.34 * proud);
  };
  const w = yarn(u, v, 51), e = yarn(v, u, 61);
  return Math.max(w, e) * 0.75 + (w + e) * 0.25;
}

// 擠在一起的圓鈍凸起：nx × ny 顆，大小、高低各自不同。四邊無縫
function pebble(u, v, nx, ny, seed) {
  const x = u * nx, y = v * ny, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, top = 0;
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const cx = xi + ox, cy = yi + oy, hx = (cx + nx * 4) % nx, hy = (cy + ny * 4) % ny;
    const dx = cx + 0.1 + 0.8 * hash2(hx, hy, seed) - x, dy = cy + 0.1 + 0.8 * hash2(hx, hy, seed + 7) - y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < f1) { f2 = f1; f1 = d; top = hash2(hx, hy, seed + 13); } else if (d < f2) f2 = d;
  }
  return ramp(f2 - f1, -0.12, 0.75) * (0.5 + 0.5 * top) + (1 - Math.min(1, f1)) * 0.25;
}

// 細紋紙（依紙樣特寫）：像迷宮、像小蟲的彎曲短稜，約 0.6 mm 一條。從雜點開始反覆「近的互相加強、遠的互相壓低」，
// 就會自己長出這種紋路；bias 越低，稜線越短、斷得越多。四邊無縫
function mazeLayer(N, bias = -0.27, seed = 77) {
  const kernel = (sd) => { const r = Math.ceil(sd * 2.6), k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sd * sd))), sum = k.reduce((a, b) => a + b); return k.map((v) => v / sum); };
  const pass = (a, k) => { // 橫向模糊並轉置，做兩次就是完整的模糊
    const r = (k.length - 1) / 2, out = new Float32Array(N * N), row = new Float32Array(N + r * 2);
    for (let y = 0; y < N; y++) {
      for (let x = -r; x < N + r; x++) row[x + r] = a[y * N + ((x + N) % N)];
      for (let x = 0; x < N; x++) { let s = 0; for (let j = 0; j < k.length; j++) s += row[x + j] * k[j]; out[x * N + y] = s; }
    }
    return out;
  };
  const blur = (a, k) => pass(pass(a, k), k), near = kernel(N / 256), far = kernel(N / 148);
  let a = new Float32Array(N * N);
  for (let i = 0; i < a.length; i++) a[i] = hash2(i % N, Math.floor(i / N), seed) - 0.5;
  for (let n = 0; n < 4; n++) {
    const p = blur(a, near), q = blur(p, far);
    for (let i = 0; i < a.length; i++) a[i] = Math.tanh((p[i] - q[i]) * (n ? 5 : 40) + bias);
  }
  a = blur(a, kernel(N / 420));
  for (let i = 0; i < a.length; i++) a[i] = ramp(a[i], -0.35, 0.75);
  return a;
}

// 雲彩紙的摺紋：一束束大致平行、微微彎曲的線，每束方向不同，有的會往同一端收攏。四邊無縫，值越大越凹
function foldLayer(N) {
  const c = blankCanvas(N, N);
  const x = c.getContext('2d'), px = N / 64, TAU = Math.PI * 2;
  x.fillStyle = '#000'; x.fillRect(0, 0, N, N); x.lineCap = x.lineJoin = 'round';
  let s = 4127; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const bundle = (cx, cy, a, len, count, gap, wide, deep = 1) => {
    const bend = (rnd() - 0.5) * 0.5, close = 0.35 + rnd() * 0.65, ca = Math.cos(a), sa = Math.sin(a);
    for (let k = 0; k < count; k++) {
      const off = (k - (count - 1) / 2) * gap * (0.75 + rnd() * 0.5), t0 = rnd() * 0.35, t1 = 0.65 + rnd() * 0.35, n = Math.max(6, Math.round(len * 1.6)), p1 = rnd() * TAU, p2 = rnd() * TAU, W = wide * (0.6 + rnd() * 0.7), A = (0.3 + rnd() * 0.6) * deep, slip = (rnd() - 0.5) * len * 0.45;
      let last = null;
      for (let i = 0; i <= n; i++) {
        const t = t0 + (t1 - t0) * i / n, l = (t - 0.5) * len + slip, o = off * (1 + (close - 1) * t) + bend * len * (t - 0.5) * (t - 0.5) * 2 + Math.sin(l * 1.1 + p1) * 0.16 + Math.sin(l * 2.7 + p2) * 0.09, e = Math.sin(Math.PI * i / n);
        const q = [(cx + l * ca - o * sa) * px, (cy + l * sa + o * ca) * px];
        if (last && rnd() > 0.1) { // 偶爾斷開
          x.strokeStyle = `rgba(255,255,255,${A * (0.35 + 0.65 * Math.sqrt(e))})`; x.lineWidth = W * (0.45 + 0.55 * e) * px;
          for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
            if (q[0] + ox < -20 || q[0] + ox > N + 20 || q[1] + oy < -20 || q[1] + oy > N + 20) continue;
            x.beginPath(); x.moveTo(last[0] + ox, last[1] + oy); x.lineTo(q[0] + ox, q[1] + oy); x.stroke();
          }
        }
        last = q;
      }
    }
  };
  const at = (i, n) => (i + rnd()) * 64 / n;
  // 底層：到處都有的短淺紋，順著同一個方向，隨位置慢慢轉
  for (let j = 0; j < 26; j++) for (let i = 0; i < 13; i++) { const X = at(i, 13), Y = at(j, 26); bundle(X, Y, 0.28 + Math.sin(X / 64 * TAU + Math.sin(Y / 64 * TAU)) * 0.3 + (rnd() - 0.5) * 0.3, 2 + rnd() * 5, 1 + Math.floor(rnd() * 2), 0.7, 0.2 + rnd() * 0.12, 0.55); }
  // 主要的摺紋：七成順著紙的方向，三成斜向另一邊，長的會橫跨好幾束
  for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) {
    const a = rnd() < 0.7 ? 0.28 + (rnd() - 0.5) * 0.6 : (rnd() < 0.5 ? 1 : -1) * (0.7 + rnd() * 0.5);
    bundle(at(i, 5), at(j, 7), a, 9 + rnd() * rnd() * 22, 2 + Math.floor(rnd() * 5), 0.8 + rnd() * 1, 0.24 + rnd() * 0.16);
  }
  const d = x.getImageData(0, 0, N, N).data, out = new Float32Array(N * N);
  // 稍微柔化，邊緣才不會像刀割
  const at4 = (i, j) => d[(((j + N) % N) * N + (i + N) % N) * 4];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N + i] = (at4(i, j) * 2 + at4(i - 1, j) + at4(i + 1, j) + at4(i, j - 1) + at4(i, j + 1)) / 1530;
  return out;
}

function detailHeight(type, TILE) {
  const maze = type === 'fine' && mazeLayer(TILE), fold = type === 'cloud' && foldLayer(TILE);
  const h = new Float32Array(TILE * TILE);
  const fib = type === 'fiber' ? fiberLayer(900, 8, 26, 0.8, 11) : type === 'speck' ? fiberLayer(12000, 6, 24, 1.6, 11, TILE, 0.3)
    : type === 'offset' ? fiberLayer(5200, 6, 24, 0.8, 19, TILE, 0.2) : type === 'kraft' ? fiberLayer(9000, 6, 28, 0.9, 23, TILE, 0.3) : type === 'cotton' ? fiberLayer(9000, 10, 36, 2, 29, TILE, 0.25) : null;
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, i = y * TILE + x;
    let val;
    switch (type) {
      case 'speck': // 再生紙（依紙樣實拍）：比棉絮紙更細、更平的短纖維
        val = fib[i] * 0.4 + fbm(u, v, 128, 2, 9) * 0.5 + fbm(u, v, 40, 2, 3) * 0.2; break;
      case 'fiber':
        val = fbm(u, v, 24, 4, 3) * 0.7 + fib[i] * 0.5 + fbm(u, v, 96, 2, 9) * 0.3; break;
      case 'kraft':
        val = fib[i] * 0.4 + fbm(u, v, 160, 2, 8) * 0.5 + fbm(u, v, 40, 2, 9) * 0.35; break;
      case 'linen':
        val = linenHeight(u, v) + pnoise(u * 256, v * 256, 256, 4) * 0.08; break;
      case 'foil': // 亮銀、亮金（依紙商色票）：近似鏡面，底紙會透出 1 mm 以下、像橘子皮的細小起伏，順著紙的方向稍長；另有很和緩的大片起伏
        val = pnoise(u * 4, v * 4, 4, 15) * 0.7 + pnoise(u * 60, v * 30, 30, 18) * 0.11 + pnoise(u * 88, v * 44, 44, 19) * 0.07 + pnoise(u * 150, v * 150, 150, 20) * 0.02; break;
      case 'satin': // 霧銀、霧金：順著紙的方向、很細的直紋
        val = pnoise(u * 180, v * 20, 20, 171) * 0.2 + pnoise(u * 240, v * 60, 60, 172) * 0.2 + pnoise(u * 64, v * 16, 16, 173) * 0.18; break;
      case 'none':
        val = 0; break;
      case 'offset': // 模造、道林、黑卡、金陽與柳葉的底紙：壓光過的無塗佈紙，只有 0.2 mm 以下的細纖維和很淡的不均勻
        val = fbm(u, v, 170, 2, 151) * 0.3 + fbm(u, v, 64, 2, 152) * 0.14 + fib[i] * 0.08; break;
      case 'felt': { // 蛋殼紋：0.25–0.5 mm、沒有方向的圓鈍小坑，像蛋殼表面
        const w = (pnoise(u * 24, v * 24, 24, 11) - 0.5) * 1.1, a = pnoise(u * 54 + w, v * 54 - w, 54, 12), b = pnoise(u * 96, v * 96 + w, 96, 13);
        val = ramp(a, 0.1, 0.9) * 0.5 + b * 0.38 + fbm(u, v, 150, 2, 14) * 0.12; break;
      }
      case 'twill': { // 斜紋布（桌面用）：45° 的斜向織紋，帶一點紗線粗細不均
        const n = fbm(u, v, 6, 2, 41) * 0.8;
        const rib = 0.5 + 0.5 * Math.sin(2 * Math.PI * 40 * (u + v) + n);
        const thread = 0.5 + 0.5 * Math.sin(2 * Math.PI * 80 * u + fbm(u, v, 12, 2, 43) * 2);
        val = rib * 0.75 + thread * rib * 0.15 + fbm(u, v, 64, 2, 44) * 0.12; break;
      }
      case 'grid': { // 安格紙（依名片實拍）：像蜂巢一樣交錯排列、略長的菱形小凸點，左右 0.55 mm、上下 0.6 mm 一顆；頂面圓鈍、溝槽曲折，才會一顆顆分開
        const p = u * 44, q = v * 40, r0 = Math.floor(q); let r = 9;
        for (let k = 0; k <= 1; k++) { const row = r0 + k, x = p - (row & 1) * 0.5, dx = Math.abs(x - Math.round(x)), dy = Math.abs(q - row) * 0.866; r = Math.min(r, Math.sqrt(dx * dx + dy * dy) * 0.6 + (dx + dy * 0.8) * 0.4); }
        val = (1 - ramp(r, 0.12, 0.62)) * 0.75 + fbm(u, v, 128, 2, 14) * 0.08; break;
      }
      case 'rock': { // 細波紙（依名片實拍）：和水彩紙同一類的圓鈍小凸起，更細、更淺，約 0.7–0.9 mm，沒有方向
        const w = (pnoise(u * 60, v * 60, 60, 21) - 0.5) * 0.012, q = (pnoise(u * 60, v * 60, 60, 25) - 0.5) * 0.012;
        val = pebble(u + w, v + q, 31, 30, 22) * 0.6 + pebble(u - q, v + w, 58, 56, 23) * 0.2 + fbm(u, v, 160, 2, 24) * 0.12; break;
      }
      case 'fine': // 細紋紙：彎彎曲曲、長短不一的圓鈍短稜，稜之間是平的
        val = maze[i] * (0.62 + 0.38 * pnoise(u * 12, v * 12, 12, 31)) * 0.8 + fbm(u, v, 150, 2, 33) * 0.1; break;
      case 'stone': { // 雅紋紙（依名片實拍）：順著同一個方向的細長稜線擠在一起，間距約 0.85 mm、每段長 2–4 mm，微微彎曲、時斷時續
        const w = (pnoise(u * 12, v * 12, 12, 61) - 0.5) * 0.034 + (pnoise(u * 40, v * 20, 20, 65) - 0.5) * 0.014;
        val = pebble(u + w, v, 28, 8, 62) * 0.56 + pebble(u + w, v, 46, 17, 63) * 0.34 + pnoise(u * 90, v * 45, 45, 66) * 0.12 + fbm(u, v, 160, 2, 64) * 0.12; break;
      }
      case 'water': { // 水彩紙（依名片實拍）：1.2–1.6 mm、大小不一的圓鈍凸起擠在一起，順著紙的方向稍長，表面再帶一點細的粗糙感
        const w = (pnoise(u * 34, v * 34, 34, 71) - 0.5) * 0.022, q = (pnoise(u * 34, v * 34, 34, 75) - 0.5) * 0.022;
        val = pebble(u + w, v + q, 19, 13, 72) * 0.66 + pebble(u - q, v + w, 38, 30, 73) * 0.26 + pnoise(u * 80, v * 60, 20, 77) * 0.12 + fbm(u, v, 160, 2, 74) * 0.12; break;
      }
      case 'streak': { // 儷紋紙（直紋）：同方向的細條紋，約 0.6 mm 一條，會微微抖動、時有時無，紙面帶一點砂感
        const p = v * 40 + (pnoise(u * 10, v * 10, 10, 7) - 0.5) * 0.5 + (pnoise(u * 40, v * 40, 40, 8) - 0.5) * 0.3, on = ramp(pnoise(u * 20, v * 40, 20, 92), 0.2, 0.8);
        val = (0.5 + 0.5 * Math.sin(2 * Math.PI * p)) * (0.12 + 0.5 * on) + fbm(u, v, 128, 2, 93) * 0.24; break;
      }
      case 'pearl': { // 星幻紙（依名片實拍）：珠光塗層下面有很細的皺粒，0.3 mm 左右一顆、大小不一（一塊 16 mm，見 DETAIL_MM），每顆各自反光
        const w = (pnoise(u * 80, v * 80, 80, 81) - 0.5) * 0.009, q = (pnoise(u * 80, v * 80, 80, 85) - 0.5) * 0.009;
        val = pebble(u + w, v + q, 46, 42, 82) * 0.42 + pnoise(u * 96 + w * 40, v * 72, 24, 83) * 0.34 + pnoise(u * 24, v * 24, 24, 84) * 0.3; break;
      }
      case 'grain': { // 金綺紙：交錯排列、0.35 mm 左右的細密小顆粒
        const q = v * 76, row = Math.floor(q), px = u * 66 + (row % 2) * 0.5, col = Math.floor(px), k = 0.65 + 0.35 * hash2(col % 66, row, 101);
        val = Math.pow(Math.abs(Math.sin(Math.PI * px) * Math.sin(Math.PI * q)), 0.7) * k * 0.6 + fbm(u, v, 128, 2, 103) * 0.14; break;
      }
      case 'cotton': // 棉絮紙（依紙樣實拍）：很細的短纖維壓出來的淺皺紋
        val = fib[i] * 0.55 + fbm(u, v, 90, 2, 111) * 0.5 + fbm(u, v, 30, 2, 112) * 0.3; break;
      case 'cloud': { // 雲彩紙（依紙樣實拍）：往下凹的摺紋，邊緣帶顆粒、斷斷續續；摺紋之間還有一片片細顆粒的淺凹痕。一塊 64 mm（見 DETAIL_MM）
        const g = pnoise(u * 230, v * 230, 230, 121) * 0.6 + pnoise(u * 110, v * 110, 110, 122) * 0.4, f = fold[i];
        const patch = ramp(fbm(u, v, 8, 3, 123), 0.4, 0.7), pit = ramp(pnoise(u * 120, v * 210, 30, 124) * 0.6 + g * 0.4, 0.46, 0.66);
        val = 0.9 - clamp(f * (0.35 + g * 1.15)) * 0.6 - patch * pit * 0.17 * (1 - f) - (g - 0.5) * 0.08; break;
      }
      case 'satin': { // 絲絨紋（紅包紙）：很細、略斜的短橫紋，像緞面的織理
        const s = v * 100 + u * 30 + (pnoise(u * 20, v * 20, 20, 81) - 0.5) * 1.6;
        val = (0.5 + 0.5 * Math.sin(2 * Math.PI * s)) * (0.25 + 0.75 * pnoise(u * 60, v * 60, 60, 82)) * 0.55 + pnoise(u * 160, v * 160, 160, 83) * 0.25; break;
      }
      case 'coated': // 塗佈紙：只有極細的顆粒，沒有低頻的起伏
        val = fbm(u, v, 128, 2, 1) * 0.25; break;
      default:
        val = fbm(u, v, 32, 4, 2) * 0.4 + fbm(u, v, 128, 2, 1) * 0.2;
    }
    h[i] = val;
  }
  return h;
}

// 紙色深淺：牛皮紙與再生紙是深淺交雜的細纖維，萊妮紙凹處較暗。沒有時回傳 null
function detailShade(type, h, TILE) {
  if (!['kraft', 'speck', 'linen', 'cotton', 'cloud'].includes(type)) return null;
  const out = new Float32Array(TILE * TILE);
  if (type === 'linen') { for (let i = 0; i < out.length; i++) out[i] = (h[i] - 0.4) * 2; return out; }
  if (type === 'cloud') { for (let i = 0; i < out.length; i++) out[i] = (h[i] - 0.86) * 2.6; return out; } // 凹下去的地方顏色深一階
  if (type === 'cotton') { // 底色只有很淡的深淺；種子與草絲是另外散佈的（patterns.js 的 seed）
    const lite = fiberLayer(5000, 10, 40, 1.6, 83, TILE, 0.25), deep = fiberLayer(2600, 12, 60, 1.3, 89, TILE, 0.1);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) out[y * TILE + x] = (fbm(x / TILE, y / TILE, 20, 3, 141) - 0.5) * 0.9 + lite[y * TILE + x] * 0.8 - deep[y * TILE + x] * 1.1;
    return out;
  }
  if (type === 'speck') { // 深淺交雜的細短纖維，像灰白的麻點；黑點與短絲另外散佈（patterns.js 的 mote）
    const lite = fiberLayer(8000, 5, 22, 1.8, 73, TILE, 0.3), deep = fiberLayer(8000, 5, 20, 1.8, 79, TILE, 0.3);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const i = y * TILE + x, u = x / TILE, v = y / TILE;
      out[i] = (fbm(u, v, 10, 2, 41) - 0.5) * 0.7 + (fbm(u, v, 80, 2, 43) - 0.5) * 1.4 + lite[i] * 1.5 - deep[i] * 1.7;
    }
    return out;
  }
  const light = fiberLayer(9000, 6, 28, 0.9, 23, TILE, 0.3), dark = fiberLayer(7000, 5, 24, 0.9, 71, TILE, 0.3);
  const fleck = fiberLayer(150, 5, 22, 1.5, 137, TILE, 0.3); // 牛皮紙：少數深色的木質碎屑
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const i = y * TILE + x, u = x / TILE, v = y / TILE;
    out[i] = (fbm(u, v, 24, 3, 41) - 0.5) * 0.6 + (fbm(u, v, 128, 2, 43) - 0.5) * 1.8 + light[i] * 1.5 - dark[i] * 1.9 - fleck[i] * 2.4;
  }
  return out;
}

// 炫光紙（彩幻紙用同一種、但淡很多）的細粉：表面是平的，佈滿 0.06–0.12 mm 的金屬粉片，每一片的朝向與深淺略有不同，少數幾片特別亮
function dustTile(N) {
  const data = new Uint8Array(N * N * 4), px = N / DETAIL_MM.dust, rnd = (k, s) => hash2(k & 1023, k >> 10, s), n = 48000;
  for (let i = 0; i < N * N; i++) { data[i * 4] = data[i * 4 + 1] = 127; data[i * 4 + 2] = 255; data[i * 4 + 3] = 126; }
  for (let k = 0; k < n; k++) {
    const star = rnd(k, 5) > 0.965, R = (0.03 + 0.032 * rnd(k, 1)) * px * (star ? 1.15 : 1), cx = rnd(k, 2) * N, cy = rnd(k, 3) * N;
    const a = rnd(k, 4) * Math.PI * 2, t = Math.pow(rnd(k, 6), 1.5) * 0.6, nx = Math.cos(a) * t, ny = Math.sin(a) * t, q = 0.65 + 0.35 * rnd(k, 7), A = rnd(k, 8) * Math.PI, ca = Math.cos(A), sa = Math.sin(A);
    const tone = star ? 0.64 : 0.5 + (rnd(k, 9) - 0.35) * 0.06;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, e = (dx * ca + dy * sa) / R, f = (dy * ca - dx * sa) / (R * q);
      if (e * e + f * f > 1) continue;
      const i = (((y + N) % N) * N + (x + N) % N) * 4;
      data[i] = (nx * 0.5 + 0.5) * 255; data[i + 1] = (ny * 0.5 + 0.5) * 255; data[i + 2] = (Math.sqrt(1 - nx * nx - ny * ny) * 0.5 + 0.5) * 255; data[i + 3] = tone * 255;
    }
  }
  return data;
}

// 紙紋貼圖一塊的邊長（mm）；紋路尺度大的紙用大一點的一塊，才看不出重複
const DETAIL_MM = { cloud: 64, dust: 18, pearl: 16 };

// 一塊紙紋的像素：法線（紅綠藍）與紙色深淺（透明度）。最久的要算半秒，平常由 warmDetails 在背景先算好
function detailTile(type) {
  const TILE = FINE.includes(type) ? 1024 : 512, dust = type === 'dust';
  const h = dust ? null : detailHeight(type, TILE), shade = dust ? null : detailShade(type, h, TILE);
  const data = dust ? dustTile(TILE) : new Uint8Array(TILE * TILE * 4);
  const k = 7 * (TILE / 512) * (TILE_MM / (DETAIL_MM[type] || TILE_MM)); // 高度轉法線的強度
  if (!dust) for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const xl = (x + TILE - 1) % TILE, xr = (x + 1) % TILE, yu = (y + TILE - 1) % TILE, yd = (y + 1) % TILE;
    const dx = (h[y * TILE + xr] - h[y * TILE + xl]) * k;
    const dy = (h[yd * TILE + x] - h[yu * TILE + x]) * k;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * TILE + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255;
    data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; // 這張貼圖沒有上下翻轉（和圖稿的法線貼圖不同），所以兩個方向都取負
    data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    data[i + 3] = shade ? clamp(0.5 + shade[y * TILE + x] / 8) * 255 : 127.5; // 紙色深淺（0.5 = 不變）
  }
  return data;
}

function detailTexture(type, data) {
  const N = Math.sqrt(data.length / 4), tex = new THREE.DataTexture(data, N, N);
  tex.userData.dust = type === 'dust' ? 1 : 0;
  tex.userData.scale = TILE_MM / (DETAIL_MM[type] || TILE_MM);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return { tex };
}

export const getDetail = (type) => (detailCache[type] ||= detailTexture(type, detailTile(type)));

const waiting = new Map(); // 正在背景算的紙紋 → 算好時要通知的人
export const detailReady = (type) => (detailCache[type] || !waiting.has(type) ? Promise.resolve() : new Promise((ok) => { waiting.get(type).push(ok); }));
const tellReady = (type) => { const l = waiting.get(type) || []; waiting.delete(type); for (const ok of l) ok(); };

// 先把紙紋算好，之後第一次切換紙材就不會停頓。在背景執行緒算，畫面照常操作；不支援時改在閒置時一種一種算
export function warmDetails(types) {
  const list = [...new Set(types)].filter((k) => !detailCache[k]);
  if (!list.length) return;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  const slow = () => { const k = list.shift(); if (!k) return; getDetail(k); idle(slow, { timeout: 4000 }); };
  const w = typeof OffscreenCanvas === 'undefined' ? null : sourceWorker(
    [hash2, pnoise, fbm, blankCanvas, fiberLayer, ramp, linenHeight, pebble, mazeLayer, foldLayer, detailHeight, detailShade, dustTile, detailTile], { TILE_MM, FINE, THREADS, DETAIL_MM },
    `self.onmessage = (e) => { const data = detailTile(e.data); self.postMessage({ type: e.data, data }, [data.buffer]); };`);
  if (!w) { idle(slow, { timeout: 4000 }); return; }
  for (const k of list) waiting.set(k, []);
  w.onmessage = ({ data: { type, data } }) => {
    detailCache[type] ||= detailTexture(type, data);
    list.shift(); tellReady(type);
    if (list.length) w.postMessage(list[0]); else w.terminate();
  };
  w.onerror = (e) => { e.preventDefault?.(); w.terminate(); for (const k of list) tellReady(k); idle(slow, { timeout: 4000 }); };
  w.postMessage(list[0]);
}

/* ---------- 影像 → 陣列 ---------- */

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

// 將上傳圖檔繪製到 pxW×pxH；bleed 為 {x,y} 佔原圖比例（需裁掉的出血）
export function rasterize(src, pxW, pxH, bleed) {
  const c = document.createElement('canvas');
  c.width = pxW; c.height = pxH;
  const ctx = c.getContext('2d');
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const bx = bleed ? sw * bleed.x : 0, by = bleed ? sh * bleed.y : 0;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, bx, by, sw - 2 * bx, sh - 2 * by, 0, 0, pxW, pxH);
  return c;
}

export function readPixels(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
}

// 黑色 / 不透明 = 加工範圍
export function coverage(img, invert) {
  const d = img.data, n = d.length / 4, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    const l = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    out[i] = a * (invert ? l : 1 - l);
  }
  return out;
}

// 由圖稿亮度擷取範圍
export function coverageFromArt(img, mode, thr, invert) {
  const d = img.data, n = d.length / 4, out = new Float32Array(n);
  const soft = 0.04;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    const l = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    let m = mode === 'dark' ? (thr - l) / soft + 0.5 : (l - thr) / soft + 0.5;
    m = clamp(m) * a;
    out[i] = invert ? 1 - m : m;
  }
  return out;
}

export function mirrorX(arr, w, h) {
  const out = new Float32Array(arr.length);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) out[r + x] = arr[r + w - 1 - x];
  }
  return out;
}

// 三次 box blur ≈ 高斯模糊
function boxPass(from, to, w, h, r, horiz) {
  const len = horiz ? w : h, lines = horiz ? h : w;
  const step = horiz ? 1 : w, lineStep = horiz ? w : 1;
  const inv = 1 / (2 * r + 1), last = len - 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    let acc = from[base] * (r + 1);
    for (let k = 1; k <= r; k++) acc += from[base + Math.min(k, last) * step];
    for (let k = 0; k < len; k++) {
      to[base + k * step] = acc * inv;
      acc += from[base + Math.min(last, k + r + 1) * step] - from[base + Math.max(0, k - r) * step];
    }
  }
}

export function blur(src, w, h, r) {
  r = Math.round(r);
  if (r < 1) return src.slice();
  const a = src.slice(), b = new Float32Array(src.length);
  for (let i = 0; i < 3; i++) { boxPass(a, b, w, h, r, true); boxPass(b, a, w, h, r, false); }
  return a;
}

// 遮罩內每一點到邊緣的距離（像素，超過 max 不再細算），圓弧浮雕用
function edgeDistance(m, w, h, max) {
  const D = new Float32Array(m.length), S = Math.SQRT2;
  for (let i = 0; i < D.length; i++) D[i] = m[i] > 0.98 ? max : m[i] > 0.02 ? m[i] : 0; // 邊緣半透明的像素當作不到一格，斜線才平順
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - w] + 1, D[i - w - 1] + S, D[i - w + 1] + S); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (D[i]) D[i] = Math.min(D[i], D[i + 1] + 1, D[i + w] + 1, D[i + w + 1] + S, D[i + w - 1] + S); }
  return D;
}

// 立體燙金的起伏（mm）。flat：平台，只有邊緣是斜的；round：由邊緣往中間隆起的圓弧
function foilRelief(L, w, h, ppm) {
  const p = L.params, raise = L.type === 'raisefoil', d = (p.depth ?? 0.35) * (!raise && p.way === 'down' ? -1 : 1);
  if (!raise && p.shape !== 'round') { const b = blur(L.mask, w, h, 0.22 * ppm); for (let i = 0; i < b.length; i++) b[i] *= d; return b; }
  const R = (raise ? 0.7 : 1.8) * ppm, D = edgeDistance(L.mask, w, h, R);
  for (let i = 0; i < D.length; i++) { const t = 1 - Math.min(1, D[i] / R); D[i] = d * (1 - t * t); }
  return blur(D, w, h, 0.15 * ppm);
}

/* ---------- 合成 ---------- */

// 某一面所有壓凸／壓凹／立體燙金造成的高度（mm），用來同時算正面與背面透出的起伏
function reliefHeight(layers, w, h, ppm) {
  let H = null;
  for (const L of layers) {
    const f3 = L.type === 'foil3d'; // 立體浮金沒有壓到紙，背面看不出來，不算在這裡
    if (!f3 && L.type !== 'emboss' && L.type !== 'deboss') continue;
    const b = f3 ? foilRelief(L, w, h, ppm) : blur(L.mask, w, h, (L.params.soft ?? 0.5) * ppm / 2);
    const d = f3 ? 1 : (L.params.depth ?? 0.35) * (L.type === 'emboss' ? 1 : -1);
    if (!H) H = new Float32Array(w * h);
    for (let i = 0; i < H.length; i++) H[i] += b[i] * d;
  }
  return H;
}

function dataTexture(u8, w, h, srgb) {
  const t = new THREE.DataTexture(u8, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * 合成單一面（純運算，不碰 DOM／three.js，也在背景執行緒裡執行，見 createTextureWorker）
 * o: { w, h, ppm, paper, paperRGB, print(紙上印的花紋：{ mask: 0–255, rgb, metal, rough }|null), lam, art(RGBA Uint8ClampedArray|null), white(白墨底的範圍 0–1|null), layers:[{type,params,mask}], relief, through, cut }
 * 所有陣列皆為畫布順序（第 0 列在上）；回傳各貼圖的 RGBA 位元組（第 0 列在下）與預覽圖的像素
 */
function composeSideData(o) {
  const { w, h, ppm, paper, lam, layers } = o;
  const N = w * h;
  const col = new Float32Array(N * 3);
  const rough = new Float32Array(N), metal = new Float32Array(N);
  const coat = new Float32Array(N), coatR = new Float32Array(N);
  const irid = new Float32Array(N), detail = new Float32Array(N);
  const holo = new Float32Array(N); // 雷射箔的比例（彩虹條紋只出現在雷射箔上）
  const facet = new Float32Array(N); // 碎點雷射：每一片亮片自己的角度（0 = 不是）
  const height = new Float32Array(N);
  const mirror = new Float32Array(N); // 冷燙箔的比例（著色器裡加上棚燈的光帶）
  const tone = new Float32Array(N).fill(1); // 紙色深淺透出來的比例（白墨與箔蓋住的地方看不到）
  const W = o.white, foilBoard = paper.foil;
  const [pr, pg, pb] = o.paperRGB;
  const dull0 = (paper.inkDull || 0) + (lam.dull || 0);
  const floor = lam.id && lam.id !== 'none' ? 0 : 0.15 * (1 - (paper.spec ?? 1)); // 無光的紙，最黑也只到深灰；上了膜才會變深
  const baseRough = foilBoard ? lam.metalRough ?? paper.rough : lam.rough ?? paper.rough; // 霧膜在金屬上仍有光澤
  const baseCoat = lam.coat ?? paper.coat ?? 0;
  const baseCoatR = lam.coatRough ?? 0.12;
  const detailBase = lam.detailMul ?? 1;
  const ad = o.art, pt = o.print;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // 白墨印在紙與彩色之間：蓋住紙色（或銀箔），彩色才不會被底色吃掉。白墨本身帶一點灰、不完全遮蓋
      const k = W ? W[i] * 0.97 : 0;
      const q = pt ? pt.mask[i] / 255 : 0; // 紅包紙的花紋：先印在紙上，圖稿再印上去
      const qr = pr + ((pt ? pt.rgb[0] : 0) - pr) * q, qg = pg + ((pt ? pt.rgb[1] : 0) - pg) * q, qb = pb + ((pt ? pt.rgb[2] : 0) - pb) * q;
      let r = qr + (0.945 - qr) * k, g = qg + (0.945 - qg) * k, b = qb + (0.94 - qb) * k;
      let me = ((paper.metal || 0) + (pt ? pt.metal * q : 0)) * (1 - k);
      if (ad) {
        const a = ad[i * 4 + 3] / 255;
        if (a > 0) {
          let ar = ad[i * 4] / 255, ag = ad[i * 4 + 1] / 255, ab = ad[i * 4 + 2] / 255;
          const dull = dull0 * (1 - 0.6 * k);
          if (dull > 0) { // 油墨滲入紙纖維：飽和度下降、暗部變淺
            const l = 0.2126 * ar + 0.7152 * ag + 0.0722 * ab;
            ar += (l - ar) * dull; ag += (l - ag) * dull; ab += (l - ab) * dull;
            const lift = dull * 0.35;
            ar = ar * (1 - lift) + lift * 0.12; ag = ag * (1 - lift) + lift * 0.12; ab = ab * (1 - lift) + lift * 0.12;
            const f = floor * (1 - k); ar += (1 - ar) * f; ag += (1 - ag) * f; ab += (1 - ab) * f;
          }
          r *= 1 - a + a * ar; g *= 1 - a + a * ag; b *= 1 - a + a * ab;
          if (foilBoard) me *= 1 - a * 0.6 * (1 - Math.max(ar, ag, ab)); // 濃重的深色會遮住金屬光
        }
      }
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
      const ro = pt ? baseRough + (Math.min(pt.rough, baseRough) - baseRough) * q : baseRough;
      rough[i] = ro + (Math.max(baseRough, Math.min(baseRough + 0.3, 0.62)) - ro) * k; metal[i] = me; irid[i] = (paper.irid || 0) * (1 - k); tone[i] = 1 - k; if (paper.holo) holo[i] = paper.holo * (1 - k);
      coat[i] = baseCoat; coatR[i] = baseCoatR; detail[i] = detailBase * (1 - 0.35 * k);
    }
  }

  // 後加工依圖層順序疊加
  for (const L of layers) {
    const m = L.mask, p = L.params;
    if (L.type === 'coldfoil') {
      // 冷燙：先上膠貼箔、再印彩色，最後才上膜。表面沒有壓痕，紙紋會透出來；彩色油墨半透明，箔的金屬光從底下透上來
      const F = FOILS[p.foil] || FOILS.silver, over = p.over || 'art';
      const c1 = p.c1 || [1, 1, 1], c2 = over === 'grad' ? p.c2 || c1 : c1;
      let x0 = w, x1 = 0, y0 = h, y1 = 0;
      if (over === 'grad') for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const gx = p.dir === 'v' ? 0 : 1 / Math.max(1, x1 - x0), gy = p.dir === 'h' ? 0 : 1 / Math.max(1, y1 - y0), gk = gx && gy ? 0.5 : 1;
      const Fr = Math.max(F.rough - 0.02, (lam.metalRough || 0) * 0.8);
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        let r = 1, g = 1, b = 1;
        if (over === 'art') {
          if (ad) { const k = ad[i * 4 + 3] / 255; r = 1 - k + k * ad[i * 4] / 255; g = 1 - k + k * ad[i * 4 + 1] / 255; b = 1 - k + k * ad[i * 4 + 2] / 255; }
        } else if (over !== 'none') {
          const t = over === 'grad' ? clamp(((i % w - x0) * gx + (((i / w) | 0) - y0) * gy) * gk) : 0;
          r = c1[0] + (c2[0] - c1[0]) * t; g = c1[1] + (c2[1] - c1[1]) * t; b = c1[2] + (c2[2] - c1[2]) * t;
        }
        col[i * 3] += (F.color[0] * r - col[i * 3]) * a;
        col[i * 3 + 1] += (F.color[1] * g - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (F.color[2] * b - col[i * 3 + 2]) * a;
        metal[i] += (F.metal * (1 - 0.6 * (1 - Math.max(r, g, b))) - metal[i]) * a; // 濃重的深色會遮住金屬光
        rough[i] += (Fr - rough[i]) * a;
        irid[i] += ((F.irid || 0) - irid[i]) * a;
        holo[i] += ((F.holo || 0) - holo[i]) * a;
        tone[i] *= 1 - a;
        detail[i] *= 1 - 0.55 * a; mirror[i] += (1 - mirror[i]) * a;
      }
    } else if (L.type === 'foil' || L.type === 'foil3d' || L.type === 'raisefoil') {
      const F = FOILS[p.foil] || FOILS.gold;
      const flat = L.type === 'foil', raise = L.type === 'raisefoil';
      const imp = flat ? blur(m, w, h, 0.12 * ppm) : raise ? foilRelief(L, w, h, ppm) : null; // 打凸、打凹的起伏在 reliefHeight
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        const ca = F.clear ? a * 0.12 : a; // 透明箔只有一層淡淡的銀光
        col[i * 3] += (F.color[0] - col[i * 3]) * ca;
        col[i * 3 + 1] += (F.color[1] - col[i * 3 + 1]) * ca;
        col[i * 3 + 2] += (F.color[2] - col[i * 3 + 2]) * ca;
        if (F.cells) facet[i] = a > 0.4 ? cellHue(i % w, (i / w) | 0, F.cells * ppm) : 0; else if (a > 0.4) facet[i] = 0;
        metal[i] += (F.metal - metal[i]) * a;
        rough[i] += (F.rough - rough[i]) * a;
        coat[i] *= 1 - a; mirror[i] *= 1 - a;
        irid[i] += ((F.irid || 0) - irid[i]) * a;
        holo[i] += ((F.holo || 0) - holo[i]) * a;
        detail[i] *= 1 - (raise ? 0.95 : flat ? 0.65 : 0.8) * a; // 厚膜會把紙紋填平
        tone[i] *= 1 - a;
        if (imp) height[i] += imp[i] * (flat ? -0.04 : 1);
      }
    } else if (L.type === 'spotuv' || L.type === 'glitter') {
      const raised = L.type === 'spotuv' ? (p.raised ?? 0) : 0.4;
      const hm = raised > 0 ? blur(m, w, h, 0.1 * ppm) : null;
      const dens = p.density ?? 0.5;
      for (let i = 0; i < N; i++) {
        const a = m[i]; if (a <= 0.002) continue;
        coat[i] += (1 - coat[i]) * a;
        coatR[i] += (0.025 - coatR[i]) * a;
        rough[i] += (0.2 - rough[i]) * a * 0.6;
        const deepen = 1 - 0.07 * a; // UV 油讓顏色更飽和、更深
        col[i * 3] *= deepen; col[i * 3 + 1] *= deepen; col[i * 3 + 2] *= deepen;
        detail[i] *= 1 - a * (0.35 + 0.5 * raised);
        if (hm) height[i] += hm[i] * 0.12 * raised;
        if (L.type === 'glitter') {
          const hv = hash2(i % w, (i / w) | 0, 5);
          if (hv < 0.06 * dens) {
            metal[i] = a; rough[i] = 0.15;
            const s = 0.75 + hv * 3; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1, s);
          }
        }
      }
    } else if (L.type === 'whiteink') {
      for (let i = 0; i < N; i++) {
        const a = m[i] * 0.93; if (a <= 0.002) continue;
        col[i * 3] += (0.95 - col[i * 3]) * a;
        col[i * 3 + 1] += (0.95 - col[i * 3 + 1]) * a;
        col[i * 3 + 2] += (0.94 - col[i * 3 + 2]) * a;
        rough[i] += (0.72 - rough[i]) * a;
        metal[i] *= 1 - a; tone[i] *= 1 - a; mirror[i] *= 1 - a;
      }
    }
  }

  if (pt && pt.relief) { // 壓紋的紅包紙：花紋以外的地方被壓下去，羽毛留在上面；燙金會把紋路壓平
    const m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = Math.min(1, pt.mask[i] / 200);
    const e = blur(m, w, h, 0.05 * ppm);
    const flat = new Float32Array(N); for (const L of layers) if (/foil/.test(L.type) && L.type !== 'coldfoil') for (let i = 0; i < N; i++) if (L.mask[i] > flat[i]) flat[i] = L.mask[i];
    const f = blur(flat, w, h, 0.3 * ppm);
    for (let i = 0; i < N; i++) height[i] -= e[i] * pt.relief * (1 - 0.92 * Math.min(1, f[i] * 2.4));
  }
  if (o.relief) for (let i = 0; i < N; i++) height[i] += o.relief[i];
  if (o.through) for (let i = 0; i < N; i++) height[i] += o.through[i];
  // 立體燙金轉折很急的邊緣：反光散開一點，斜看時才不會變成一排閃爍的小點
  for (const L of layers) if (L.type === 'foil3d' || L.type === 'raisefoil') for (let i = w; i < N - w; i++) {
    if (L.mask[i] <= 0.02) continue;
    const bend = Math.abs(height[i - 1] + height[i + 1] + height[i - w] + height[i + w] - 4 * height[i]) * ppm * 2.2;
    rough[i] = Math.max(rough[i], Math.min(0.5, Math.sqrt(rough[i] * rough[i] + bend * bend * 0.5)));
  }

  // 打包成貼圖（DataTexture 第 0 列在下，所以寫入時上下翻轉）
  const cU = new Uint8Array(N * 4), ormU = new Uint8Array(N * 4), nU = new Uint8Array(N * 4);
  const coatU = new Uint8Array(N * 4), iridU = new Uint8Array(N * 4);
  const P = new Uint8ClampedArray(N * 4);
  const cut = o.cut;
  const alphaU = cut ? new Uint8Array(N * 4) : null;
  const nk = 2.2; // 起伏視覺強度
  let hasIrid = false;
  for (let i = 0; i < N; i++) if (irid[i] > 0) { hasIrid = true; break; }
  for (let y = 0; y < h; y++) {
    const dstRow = (h - 1 - y) * w;
    const rowU = (y > 0 ? y - 1 : y) * w, rowD = (y < h - 1 ? y + 1 : y) * w;
    const sy = ppm / ((y > 0 ? 1 : 0) + (y < h - 1 ? 1 : 0) || 1) * nk;
    for (let x = 0; x < w; x++) {
      const i = y * w + x, j = (dstRow + x) * 4, i4 = i * 4;
      const r = clamp(col[i * 3]) * 255, g = clamp(col[i * 3 + 1]) * 255, b = clamp(col[i * 3 + 2]) * 255;
      cU[j] = r; cU[j + 1] = g; cU[j + 2] = b; cU[j + 3] = 255;
      P[i4] = r; P[i4 + 1] = g; P[i4 + 2] = b; P[i4 + 3] = 255;
      ormU[j] = 255; ormU[j + 1] = clamp(rough[i], 0.02, 1) * 255; ormU[j + 2] = clamp(metal[i]) * 255; ormU[j + 3] = 255;
      coatU[j] = clamp(coat[i]) * 255; coatU[j + 1] = clamp(coatR[i]) * 255; coatU[j + 2] = clamp(tone[i]) * 255; coatU[j + 3] = 255 - clamp(mirror[i]) * 255;
      if (hasIrid) {
        iridU[j] = clamp(irid[i]) * 255;
        // 薄膜厚度：雷射箔用斜向條紋產生彩虹；珠光紙是均勻的雲母塗層，只有細微的顆粒變化（柔和的珠光，不會出現波浪紋）
        const band = 0.5 + 0.5 * Math.sin((x + y * 0.6) / ppm * 0.9 + Math.sin(y / ppm * 0.35) * 2);
        const mica = (paper.pearlT ?? 0.38) + (hash2(x, y, 17) - 0.5) * 0.08;
        iridU[j + 1] = (mica + (band - mica) * (paper.holo ? 0 : holo[i])) * 255; // 整張都是雷射膜時不加條紋，彩虹由著色器決定
        iridU[j + 2] = clamp(holo[i]) * 255; // 雷射箔範圍（著色器裡加上隨角度變化的彩虹炫光）
        iridU[j + 3] = facet[i] ? 255 - facet[i] * 255 : paper.holo ? 252 : 255; // 255 = 一般雷射箔，252 = 整張雷射膜的紙
      }
      const xl = x > 0 ? i - 1 : i, xr = x < w - 1 ? i + 1 : i;
      const dx = (height[xr] - height[xl]) * ppm / ((xr - xl) || 1) * nk;
      const dy = (height[rowD + x] - height[rowU + x]) * sy;
      const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      nU[j] = (-dx * l * 0.5 + 0.5) * 255;
      nU[j + 1] = (dy * l * 0.5 + 0.5) * 255;
      nU[j + 2] = (l * 0.5 + 0.5) * 255;
      nU[j + 3] = clamp(detail[i]) * 255;
      if (alphaU) {
        const av = (1 - clamp(cut[i])) * 255;
        alphaU[j] = alphaU[j + 1] = alphaU[j + 2] = av; alphaU[j + 3] = 255;
        P[i4 + 3] = Math.max(40, av);
      }
    }
  }
  return { w, h, cU, ormU, nU, coatU, iridU: hasIrid ? iridU : null, alphaU, P };
}

// 由 composeSideData 的結果建立 three.js 貼圖與預覽圖（主執行緒）
export function surfaceFromData(d) {
  const { w, h } = d;
  return {
    map: dataTexture(d.cU, w, h, true),
    orm: dataTexture(d.ormU, w, h, false),
    normal: dataTexture(d.nU, w, h, false),
    coat: dataTexture(d.coatU, w, h, false),
    irid: d.iridU ? dataTexture(d.iridU, w, h, false) : null,
    alpha: d.alphaU ? dataTexture(d.alphaU, w, h, false) : null,
    preview: new ImageData(d.P, w, h),
  };
}

/* ---------- 背景執行緒 ---------- */

// 兩面的起伏與貼圖合成：主執行緒（備援）與背景執行緒共用這一段
// job: { w, h, ppm, lam, out: { art, layers, white, paper, paperRGB }, in: { … }, cut }
export function composeBoth(job) {
  const { w, h, ppm } = job;
  const relief = { out: reliefHeight(job.out.layers, w, h, ppm), in: reliefHeight(job.in.layers, w, h, ppm) };
  // 另一面的壓凸在這一面透出反向的起伏
  const through = (E) => { if (!E) return null; const r = mirrorX(E, w, h); for (let i = 0; i < r.length; i++) r[i] *= -0.8; return r; };
  const common = { w, h, ppm, lam: job.lam };
  const face = (f) => ({ art: f.art, layers: f.layers, white: f.white, paper: f.paper, paperRGB: f.paperRGB, print: f.print });
  const cut = job.cut;
  return {
    out: composeSideData({ ...common, ...face(job.out), relief: relief.out, through: through(relief.in), cut }),
    in: composeSideData({ ...common, ...face(job.in), relief: relief.in, through: through(relief.out), cut: cut && mirrorX(cut, w, h) }),
  };
}

// 材質合成的背景執行緒：程式碼直接取自這個檔案的函式（不另外載入檔案，單檔版也能用）。
// 瀏覽器不允許時回傳 null，由呼叫端改在主執行緒計算
// 用現有的函式組出一個背景執行緒：不需要另外的檔案，離線單檔也能用。瀏覽器不允許時回傳 null
function sourceWorker(fns, consts, main) {
  try {
    const src = [
      `const clamp = ${clamp.toString()};`,
      ...Object.entries(consts).map(([k, v]) => `const ${k} = ${JSON.stringify(v)};`),
      ...fns.map((f) => (/^(async )?function/.test(f.toString()) ? f.toString() : `const ${f.name} = ${f.toString()};`)),
      main,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    return w;
  } catch {
    return null;
  }
}

// 材質合成。patterns：紙張花紋的函式（patterns.js 的 patternSource），讓花紋也在背景畫
export function createTextureWorker(patterns = '') {
  const own = !!patterns && typeof OffscreenCanvas !== 'undefined';
  const w = sourceWorker([hash2, cellHue, boxPass, blur, mirrorX, edgeDistance, foilRelief, reliefHeight, composeSideData, composeBoth, blankCanvas], { FOILS }, `${own ? patterns : ''}
    self.onmessage = (e) => {
      const { id, job } = e.data;
      try {
        const r = composeBoth(${own ? 'fillPrints(job)' : 'job'});
        const list = [];
        for (const s of [r.out, r.in]) for (const k of ['cU', 'ormU', 'nU', 'coatU', 'iridU', 'alphaU', 'P']) if (s[k]) list.push(s[k].buffer);
        self.postMessage({ id, r }, list);
      } catch (err) { self.postMessage({ id, error: String(err && err.stack || err) }); }
    };`);
  if (w) w.drawsPrints = own;
  return w;
}

/* ---------- 紙張材質（含紙紋細節法線注入） ---------- */

const detailChunk = THREE.ShaderChunk.normal_fragment_maps.replace(
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;\n\tmapN.xy *= normalScale;',
  `vec4 nmS = texture2D( normalMap, vNormalMapUv );
	vec3 mapN = nmS.xyz * 2.0 - 1.0;
	vec3 dN = texture2D( detailMap, vNormalMapUv * detailRepeat ).xyz * 2.0 - 1.0;
	if ( detailWave > 0.0 ) dN.xy += mat2( 0.8, 0.6, -0.6, 0.8 ) * ( texture2D( detailMap, mat2( 0.8, 0.6, -0.6, 0.8 ) * vNormalMapUv * detailRepeat * 0.31 ).xy * 2.0 - 1.0 ) * 1.1 * detailWave; // 亮面的箔：疊一層更大的起伏，看不出重複
	mapN.xy = mapN.xy * normalScale + dN.xy * detailStrength * nmS.a;`
);

// 紙色深淺：取自紙紋貼圖的透明度，另外用放大、模糊的一層打散重複感。白墨與箔蓋住的地方不顯示（光油貼圖的藍色通道）
const toneChunk = `
#ifdef USE_NORMALMAP
{
  vec2 tuv = vNormalMapUv * detailRepeat;
  float tn = texture2D( detailMap, tuv ).a + ( texture2D( detailMap, mat2( 0.8, 0.6, -0.6, 0.8 ) * tuv * 0.37, 1.5 ).a - 0.5 ) * 0.5 - 0.5;
  float show = 1.0;
  #ifdef USE_CLEARCOATMAP
    show = texture2D( clearcoatMap, vClearcoatMapUv ).b;
  #endif
  float dark = dustOn * ( 1.0 - dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  diffuseColor.rgb *= max( 0.0, 1.0 + tn * 8.0 * toneStrength * show * ( 1.0 + dark ) );
  if ( dustOn > 0.0 ) diffuseColor.rgb += vec3( 1.0, 0.93, 0.82 ) * smoothstep( 0.04, 0.1, texture2D( detailMap, tuv ).a - 0.5 ) * 0.22 * dark * toneStrength * show; // 炫光紙：深色的底，粉粒比紙色亮
}
#endif
`;

// 銀箔卡：反光由清楚的鏡面與一層寬而柔的散射組成，過亮的地方壓下來；
// 這樣平放時不會整片爆白，直立面映到暗處時也看得出是銀色
const foilChunk = `
if ( detailWave > 0.0 ) {
  #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
    vec3 broad = getIBLRadiance( geometryViewDir, geometryNormal, 0.85 );
    vec3 both = mix( radiance, broad, 0.3 );
    radiance = mix( radiance, both / ( 1.0 + 2.2 * both ) * 1.35, metalnessFactor );
  #endif
}
`;

// 雷射箔：銀色金屬底，彩虹只出現在反光強的地方（像真實的雷射箔：打到光、映出亮處的部分才有虹光，其餘是銀色）。
// 光照算完後，依反射光（specular）的亮度決定彩虹的比例，色相隨觀看角度與位置大片、緩慢地變化。
// 範圍存在 iridescence 貼圖的藍色通道
const holoChunk = `
#ifdef USE_IRIDESCENCEMAP
{
  vec4 ht = texture2D( iridescenceMap, vIridescenceMapUv );
  float hb = ht.b, cell = 1.0 - ht.a;
  if ( hb > 0.004 ) {
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float L = dot( spec, vec3( 0.2126, 0.7152, 0.0722 ) );
    float w = smoothstep( 0.35, 1.4, L ); // 只有亮的反光才帶彩虹
    float nv = dot( normalize( vNormal ), normalize( vViewPosition ) );
    vec2 p = vViewPosition.xy;
    float hue = nv * 1.1 + p.x * 0.6 - p.y * 0.4 + 0.12 * sin( p.x * 2.1 + p.y * 1.3 );
    if ( cell > 0.005 && cell <= 0.03 ) { // 整張雷射膜：面積大，彩虹斜斜地排過去，較暗的地方也看得到
      hue = nv * 2.0 + p.x * 1.9 - p.y * 1.1 + 0.10 * sin( p.x * 2.6 + p.y * 1.9 );
      w = 0.4 + 0.6 * smoothstep( 0.02, 0.5, L );
    }
    if ( cell > 0.03 ) { // 碎點：每一片朝不同方向，轉動時各自亮起來
      float f = 0.5 + 0.5 * cos( 6.28318 * ( cell * 7.0 + nv * 5.0 + p.x * 1.7 - p.y * 1.3 ) );
      hue += cell * 1.6;
      w = max( w, 0.75 * f );
      spec *= 0.55 + 1.1 * f * f;
      outgoingLight += ( reflectedLight.directSpecular + reflectedLight.indirectSpecular ) * ( -0.45 + 1.1 * f * f ) * hb;
    }
    vec3 rb = 0.5 + 0.5 * cos( 6.28318 * ( hue + vec3( 0.0, 0.33, 0.67 ) ) );
    vec3 tint = mix( vec3( 1.0 ), rb * 1.3 + 0.1, 0.55 * w );
    // 銀底偏一點冷紫（雷射箔常見的底色）
    tint *= vec3( 0.975, 0.975, 1.03 );
    outgoingLight += spec * ( tint - 1.0 ) * hb;
  }
}
#endif
`;

// 冷燙：平放的箔面在正上方看時，整片反射到同樣的亮度，會像一塊平的灰色。
// 實際拍攝時燈就在旁邊，箔面上會有一道道亮暗的光帶；這裡依位置與反射方向算出光帶，隨視角移動。
// 上了霧膜、觸感膜會變柔、變弱。範圍存在光油貼圖的透明度（1 = 沒有冷燙）
const mirrorChunk = `
#ifdef USE_CLEARCOATMAP
{
  float fm = 1.0 - texture2D( clearcoatMap, vClearcoatMapUv ).a;
  if ( fm > 0.004 ) {
    vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    mat3 toWorld = transpose( mat3( viewMatrix ) );
    vec3 wp = cameraPosition - toWorld * vViewPosition;
    vec3 rd = toWorld * reflect( -normalize( vViewPosition ), normalize( normal ) );
    // 光帶稍微彎曲、寬窄不一：箔面不是完全平的，燈也不只一盞
    vec3 q = wp * 3.1;
    float wave = 0.10 * sin( q.x * 1.3 - q.z * 0.9 + q.y ) + 0.05 * sin( q.x * 0.7 + q.z * 2.3 + 1.1 );
    float s = dot( wp, vec3( 0.80, 0.75, 0.62 ) ) / foilSpan + dot( rd, vec3( 0.95, 0.35, 0.80 ) ) * 1.15 + wave;
    float soft = smoothstep( 0.08, 0.6, material.roughness );
    float a = 0.5 + 0.5 * sin( s * 6.28318 ), b = 0.5 + 0.5 * sin( s * 14.6 + 1.7 );
    float band = mix( 0.72 + 1.9 * pow( a, 2.0 ) + 0.75 * pow( b, 4.0 ), 0.9 + 0.55 * a, soft );
    vec3 tone = diffuseColor.rgb;
    vec3 hot = mix( tone, vec3( max( tone.r, max( tone.g, tone.b ) ) ), 0.5 ); // 最亮的地方偏白，看得出是金屬
    vec3 lit = ( spec * 0.85 + tone * 0.16 ) * band + hot * 0.42 * pow( a, 6.0 ) * ( 1.0 - soft );
    outgoingLight += ( lit - spec ) * fm;
  }
}
#endif
`;

export function createPaperMaterial() {
  const u = {
    detailMap: { value: null },
    detailRepeat: { value: new THREE.Vector2(1, 1) },
    detailStrength: { value: 0.5 },
    toneStrength: { value: 0 },
    detailWave: { value: 0 },
    dustOn: { value: 0 },
    foilSpan: { value: 1 }, // 冷燙光帶的間距（場景單位，1 = 100 mm）
  };
  const m = new THREE.MeshPhysicalMaterial({ roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 1 });
  m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normalmap_pars_fragment>', '#include <normalmap_pars_fragment>\nuniform sampler2D detailMap;\nuniform vec2 detailRepeat;\nuniform float detailStrength;\nuniform float toneStrength;\nuniform float detailWave;\nuniform float dustOn;\nuniform float foilSpan;')
      .replace('#include <alphamap_fragment>', toneChunk + '\n#include <alphamap_fragment>')
      .replace('#include <normal_fragment_maps>', detailChunk)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nif ( detailWave > 0.0 ) material.diffuseColor += diffuseColor.rgb * metalnessFactor * 0.3;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + foilChunk)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif ( detailWave > 0.0 ) reflectedLight.directSpecular /= 1.0 + 2.5 * metalnessFactor * reflectedLight.directSpecular;')
      .replace('#include <opaque_fragment>', holoChunk + mirrorChunk + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'paper-detail-tone-holo-mirror';
  return m;
}

export function applySurface(mat, s, o) {
  for (const k of ['map', 'roughnessMap', 'normalMap', 'clearcoatMap', 'iridescenceMap', 'alphaMap']) {
    const t = mat[k];
    if (t && !Object.values(s).includes(t) && k !== 'metalnessMap') t.dispose();
  }
  const hadAlpha = !!mat.alphaMap, hadIrid = !!mat.iridescenceMap;
  mat.map = s.map;
  mat.roughnessMap = s.orm; mat.metalnessMap = s.orm;
  mat.normalMap = s.normal;
  mat.clearcoatMap = s.coat; mat.clearcoatRoughnessMap = s.coat;
  mat.iridescence = s.irid ? 1 : 0;
  mat.iridescenceMap = s.irid; mat.iridescenceThicknessMap = s.irid;
  mat.iridescenceIOR = 1.8; mat.iridescenceThicknessRange = [180, 820];
  mat.alphaMap = s.alpha;
  mat.alphaTest = s.alpha ? 0.5 : 0;
  // 絨光（sheen）從 0 變成非 0 會讓材質重新編譯著色器（換上膜時卡一下），所以最小保留一個看不出來的值
  mat.specularIntensity = o.spec ?? 1;
  mat.sheen = Math.max(o.sheen, 1e-4); mat.sheenRoughness = 0.85; mat.sheenColor.set(0xffffff); // 觸感膜只要極淡的絨光，太強會像塑膠
  mat.userData.u.detailMap.value = o.detailTex;
  mat.userData.u.detailRepeat.value.set(o.repeatX, o.repeatY).multiplyScalar(o.detailTex.userData.scale);
  mat.userData.u.detailStrength.value = o.detailStrength;
  mat.userData.u.toneStrength.value = o.toneStrength || 0;
  mat.userData.u.dustOn.value = o.detailTex.userData.dust || 0;
  mat.userData.u.detailWave.value = o.foil === 'matte' ? 0.01 : o.foil ? 1 : 0; // 霧面的箔不疊大片起伏
  mat.userData.u.foilSpan.value = Math.min(1.6, Math.max(0.32, o.span || 1));
  if (hadAlpha !== !!s.alpha || hadIrid !== !!s.irid) mat.needsUpdate = true;
  mat.needsUpdate = true;
}
