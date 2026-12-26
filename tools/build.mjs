// 網站本身直接用原始碼上線（GitHub Pages），不需要打包。
// 這支工具另外產生不需本機伺服器、雙擊即可開啟的離線單檔（dist/ 不進版控）：
//   node tools/build.mjs                 → dist/index.html（主頁）＋ dist/album.html、print.html、box.html、custom.html（各工作台）、check.html（檔案檢查）、materials.html（材質室）
//   node tools/build.mjs --fragment out [--category album]
//                                        → 只輸出單一工作台的 <body> 片段（給會自動補上 <html>/<head> 的託管環境）；
//                                          不帶 --category 時所有類別同頁，以類別膠囊切換
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 類別清單直接從 catalog.js 讀，主頁連結與頁面標題都跟著它
const { CATEGORIES, TOOLS } = await import(new URL('../js/catalog.js', import.meta.url));

const APP = ['catalog', 'aifile', 'artwork', 'preflight', 'layers', 'net', 'lineedit', 'diecheck', 'boxes', 'arch', 'hooks', 'foldorder', 'foldup', 'blister', 'custom', 'diepieces', 'foldui', 'folds', 'envelopes', 'trim', 'products', 'textures', 'dieview', 'kindicons', 'diedialog', 'patterns', 'sample', 'dieline', 'boxup', 'project', 'studio', 'stone', 'main'];
const TOOL_JS = { check: ['catalog', 'aifile', 'artwork', 'preflight', 'layers', 'net', 'diecheck', 'check'], materials: ['catalog', 'textures', 'patterns', 'studio', 'materials'] };

// 離線檔旁邊沒有 vendor 資料夾：PDF 讀取與影片封裝等程式也改從 CDN 載入
const cdn = (s) => s.split('./vendor/pdfjs-4.10.38/').join('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/')
  .split('./vendor/mp4-muxer-5.2.2/').join('https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/')
  .split('./vendor/pdf-lib-1.17.1/').join('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/');

// 把一頁用到的模組合成一段，最後一個是進入點
function bundle(order) {
  const externals = new Set(), chunks = [];
  for (const name of order) {
    let src = read(`js/${name}.js`);
    const exportsList = [];
    src = src.replace(/^import\s+(.+?)\s+from\s+'([^']+)';\s*$/gm, (_, what, from) => {
      if (!from.startsWith('./')) { externals.add(`import ${what} from '${from}';`); return ''; }
      const mod = from.replace('./', '').replace('.js', '');
      if (order.indexOf(mod) < 0 || order.indexOf(mod) > order.indexOf(name)) throw new Error(`打包順序錯了：${name}.js 用到 ${mod}.js，要排在它前面`);
      return `const ${what.replace(/\s+as\s+/g, ': ')} = __${mod};`;
    });
    src = src.replace(/^export\s+(const|let|async function|function|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kw, id) => {
      exportsList.push(id);
      return `${kw} ${id}`;
    });
    if (name === order.at(-1)) chunks.push(`{\n${src}\n}`);
    else chunks.push(`const __${name} = (() => {\n${src}\nreturn { ${exportsList.join(', ')} };\n})();`);
  }
  return cdn([...externals].join('\n') + '\n\n' + chunks.join('\n\n'));
}
const js = bundle(APP);
const css = read('css/style.css');
const inlineCss = (html, file) => html.replace(`<link rel="stylesheet" href="${file}">`, () => `<style>\n${read(file)}</style>`);

// 環境貼圖以 base64 內嵌，單檔版不需要另外讀取檔案
const envTag = `<script type="application/octet-stream" id="asset-studio-env">${fs.readFileSync(path.join(root, 'models/studio-env.hdr')).toString('base64')}</script>\n`;

const threeCdn = (s) => s.split('./vendor/three-0.170.0/build/three.module.min.js').join('https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js')
  .split('./vendor/three-0.170.0/').join('https://cdn.jsdelivr.net/npm/three@0.170.0/');

// 檔案檢查與材質室
function toolPage(t) {
  let html = inlineCss(inlineCss(threeCdn(read(t.page)), 'css/style.css'), 'css/tools.css');
  const data = t.id === 'materials' ? envTag : ['check-sample', 'check-box'].map((n) => `<script type="application/octet-stream" id="asset-${n}">${fs.readFileSync(path.join(root, `samples/${n}.pdf`)).toString('base64')}</script>\n`).join('');
  return html.replace(`<script type="module" src="js/${t.id}.js"></script>`, () => `<script>window.__PROOFROOM_DIST__ = true;</script>\n${data}<script type="module">\n${bundle(TOOL_JS[t.id])}\n</script>`);
}

// 一個工作台頁面；cat 為 null 時不指定類別
function appPage(cat) {
  const c = CATEGORIES.find((x) => x.id === cat);
  const flags = cat ? `window.__PROOFROOM_CATEGORY__ = '${cat}';` : '';
  // 離線單檔讀不到同資料夾的模組（file://），three.js 改從 CDN 載入
  let html = threeCdn(read('app.html'));
  if (c) html = html.replace(/<title>[^<]*<\/title>/, `<title>Proofroom 打樣室・${c.name}</title>`);
  html = html.replace('<link rel="stylesheet" href="css/style.css">', () => `<style>\n${css}</style>`);
  return html.replace('<script type="module" src="js/main.js"></script>',
    () => `${flags ? `<script>${flags}</script>\n` : ''}${envTag}<script type="module">\n${js}\n</script>`);
}

// 主頁：內嵌 CSS，把開發版的 app.html?c=x 連結改成同資料夾的獨立檔
function hubPage() {
  let html = inlineCss(inlineCss(read('index.html'), 'css/style.css'), 'css/hub.css');
  for (const c of CATEGORIES) html = html.split(`href="app.html?c=${c.id}"`).join(`href="${c.page}"`);
  return html;
}

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
const frag = arg('--fragment');
if (frag) {
  const html = appPage(arg('--category'));
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1]
    .replace(/<meta charset[^>]*>\s*/, '')
    .replace(/<meta name="viewport"[^>]*>\s*/, '');
  const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
  const out = `${head.trim()}\n<script>window.__PROOFROOM_ARTIFACT__ = true;</script>\n${body.trim()}\n`;
  fs.writeFileSync(frag, out);
  console.log('fragment →', frag, kb(out));
} else {
  const dir = path.join(root, 'dist');
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, html) => { fs.writeFileSync(path.join(dir, name), html); console.log(path.relative(root, path.join(dir, name)), kb(html)); };
  write('index.html', hubPage());
  for (const c of CATEGORIES) write(c.page, appPage(c.id));
  for (const t of TOOLS) write(t.page, toolPage(t));
}
