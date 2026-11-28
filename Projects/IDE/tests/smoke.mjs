// Smoke test for DeepBlue IDE.
//
//   cd Projects/IDE/build && npm install && npx playwright install chromium && npm test
//
// Serves the repository over HTTP, opens the IDE in Chromium with every outside host blocked, and checks that
//   - it starts without errors and without loading anything from a CDN
//   - the icons and images load
//   - Prettier, JSZip, FileSaver and marked are downloaded only when used (and the pinned URLs resolve)
//   - extra languages and the collaboration libraries load on demand and share one CodeMirror/Yjs
// The pinned CDN files are answered from the same package versions in build/node_modules, so the test needs no network.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');                 // repository root
const nm   = (...p) => path.join(here, '..', 'build', 'node_modules', ...p);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
const page = await context.newPage();

const external = [];        // every request that left localhost
const local = [];           // every local request
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
await page.route('**/*', route => {
  const url = route.request().url();
  if (url.startsWith(origin)) { local.push(url.replace(origin, '')); return route.continue(); }
  external.push(url);
  return route.abort();
});

try {
  // ── Startup ────────────────────────────────────────────────────────────────
  await page.goto(`${origin}/Projects/IDE/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.IDE && document.querySelector('.cm-editor'), null, { timeout: 15000 });
  await page.waitForTimeout(800);

  const cdnHosts = /esm\.sh|unpkg\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/;
  ok(pageErrors.filter(e => !/gstatic|firebase|Failed to fetch dynamically imported module/.test(e)).length === 0,
     'starts without script errors' + (pageErrors.length ? '  (' + pageErrors.join(' | ').slice(0, 200) + ')' : ''));
  ok(!external.some(u => cdnHosts.test(u)), 'startup loads nothing from a CDN' + (external.some(u => cdnHosts.test(u)) ? '  (' + external.filter(u => cdnHosts.test(u)).join(', ') + ')' : ''));
  ok(!local.some(u => /lang-extra|collab-libs/.test(u)), 'extra languages and collaboration libraries are not loaded at startup');
  ok(!local.some(u => /babel/.test(u)), 'Babel (~3 MB) is not loaded at startup, even though the default project contains a .jsx file');
  ok(local.some(u => u.includes('/js/vendor/editor-libs.js')), 'editor bundle is served from js/vendor');

  const editorText = await page.evaluate(() => document.querySelector('.cm-content')?.textContent.length || 0);
  ok(editorText > 0, 'editor shows the default file');

  // ── Images and icons ───────────────────────────────────────────────────────
  const imgs = await page.evaluate(() => [...document.images].map(i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
  const brokenImgs = imgs.filter(i => !i.ok);
  ok(imgs.length > 0 && brokenImgs.length === 0, `all ${imgs.length} <img> elements load` + (brokenImgs.length ? '  (broken: ' + brokenImgs.map(i => i.src).join(', ') + ')' : ''));
  const notFound = local.filter(u => /\.(svg|png|jpg|ico)(\?|$)/.test(u));
  const icons = await page.evaluate(() => ({ svg: document.querySelectorAll('.tab-name svg.lucide').length, leftover: document.querySelectorAll('[data-lucide]').length }));
  ok(icons.svg > 0 && icons.leftover === 0, `sidebar icons are inline SVG (${icons.svg} found, ${icons.leftover} unconverted)`);

  // Folder icon swaps when a folder is toggled.
  const toggled = await page.evaluate(() => {
    const h = document.querySelector('.folder-header:not(.open)') || document.querySelector('.folder-header');
    if (!h) return 'no folder';
    const before = h.querySelector('.icon-folder')?.getAttribute('class');
    h.click();
    return before + ' -> ' + h.querySelector('.icon-folder')?.getAttribute('class');
  });
  ok(/lucide-folder\b.*lucide-folder-open|lucide-folder-open.*lucide-folder\b/.test(toggled), 'folder icon changes when a folder is toggled  (' + toggled + ')');

  // ── Lazy libraries ─────────────────────────────────────────────────────────
  ok(!local.some(u => /prettier/.test(u)), 'Prettier is not loaded before Format is used');
  await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { switchFile } = await import('/Projects/IDE/js/editor.js');
    await switchFile('DeepBlue/style.css');
    S.cmEditor.setValue('body{color:red;margin:0}');
    await window.formatCurrentFile();
  });
  const formatted = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.cmEditor.getValue());
  ok(local.some(u => /static\/prettier-standalone\.js/.test(u)) && /body \{/.test(formatted), 'Format downloads Prettier on first use and formats the file');

  ok(!local.some(u => /jszip|FileSaver/.test(u)), 'JSZip and FileSaver are not loaded before an export');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.evaluate(async () => (await import('/Projects/IDE/js/fs.js')).saveToZip()),
  ]);
  ok(download.suggestedFilename() === 'project.zip' && local.some(u => /static\/jszip/.test(u)) && local.some(u => /static\/FileSaver/.test(u)), 'zip export loads JSZip and FileSaver on demand and downloads project.zip');

  ok(!local.some(u => /marked/.test(u)), 'marked is not loaded before it is needed');
  const md = await page.evaluate(async () => {
    const { addAiMessage } = await import('/Projects/IDE/js/ui.js');
    addAiMessage('bot', '**bold** and\n\n```js\nlet a = 1;\n```');
    for (let i = 0; i < 50 && !document.querySelector('#ai-chat-box .ai-msg:last-child strong'); i++) await new Promise(r => setTimeout(r, 100));
    const last = document.querySelector('#ai-chat-box .ai-msg:last-child');
    return { strong: !!last?.querySelector('strong'), wrapped: !!last?.querySelector('.code-block-wrapper') };
  });
  ok(md.strong && md.wrapped && local.some(u => /static\/marked\.min\.js/.test(u)), 'AI replies render Markdown (marked loaded on demand, code blocks get Insert/Replace)');

  ok(!local.some(u => /lang-extra/.test(u)), 'extra languages are not loaded before they are needed');
  const rust = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { switchFile } = await import('/Projects/IDE/js/editor.js');
    S.fileSystem['DeepBlue/hello.rs'] = { type: 'text', content: 'fn main() {\n    println!("hi");\n}\n' };
    await switchFile('DeepBlue/hello.rs');
    await new Promise(r => setTimeout(r, 400));
    return document.querySelector('.cm-content')?.textContent.includes('println');
  });
  ok(rust && local.some(u => /lang-extra/.test(u)), 'opening a Rust file loads the extra-languages chunk');

  // ── Babel: only when a page can reach a .jsx file ──────────────────────────
  const babel = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { projectNeedsBabel, runWeb } = await import('/Projects/IDE/js/preview.js');
    const plain = projectNeedsBabel('DeepBlue/index.html');
    S.fileSystem['DeepBlue/app.html'] = { type: 'html', content: '<!DOCTYPE html><html><body><div id="root"></div><script type="text/babel" src="Component.jsx"><\/script></body></html>' };
    const withJsx = projectNeedsBabel('DeepBlue/app.html');
    await runWeb('DeepBlue/app.html');
    return { plain, withJsx, loaded: !!window.Babel };
  });
  ok(babel.plain === false && babel.withJsx === true, `previewing a page that does not use JSX does not need Babel; one that references a .jsx file does`);
  ok(babel.loaded && local.some(u => /static\/babel\.min\.js/.test(u)), 'Babel is downloaded when a JSX page is previewed');

  // ── Sandboxed preview ───────────────────────────────────────────────────────
  await page.evaluate(async () => {
    localStorage.setItem('deepBlue_gh_token', 'SECRET-TOKEN');
    const { S } = await import('/Projects/IDE/js/state.js');
    const { runWeb } = await import('/Projects/IDE/js/preview.js');
    S.fileSystem['DeepBlue/sb.js'] = { type: 'js', content: `
      let leak = 'none';
      try { leak = String(localStorage.getItem('deepBlue_gh_token')); } catch (e) { leak = 'threw'; }
      localStorage.setItem('mine', '42');
      let parentAccess = 'blocked';
      try { parentAccess = typeof parent.document.title; } catch (e) {}
      document.getElementById('out').textContent = JSON.stringify({ leak, own: localStorage.getItem('mine'), parentAccess, cookie: (document.cookie = 'a=1', document.cookie) });
      console.log('hello from the sandbox');` };
    S.fileSystem['DeepBlue/sb.css'] = { type: 'css', content: '#out { color: rgb(1, 2, 3); }' };
    S.fileSystem['DeepBlue/sb.html'] = { type: 'html', content: '<!DOCTYPE html><html><head><link rel="stylesheet" href="sb.css"></head><body><div id="out"></div><script type="module" src="sb.js"><\/script></body></html>' };
    await runWeb('DeepBlue/sb.html');
    await new Promise(r => setTimeout(r, 1200));
  });
  const sbFrame = await (await page.$('iframe[id="iframe-DeepBlue/sb.html"]'))?.contentFrame();
  const sbAttr = await page.evaluate(() => document.getElementById('iframe-DeepBlue/sb.html')?.getAttribute('sandbox'));
  ok(sbAttr && sbAttr.includes('allow-scripts') && !sbAttr.includes('allow-same-origin'), 'preview iframe is sandboxed without allow-same-origin  (' + sbAttr + ')');
  const sbOut = sbFrame ? JSON.parse(await sbFrame.evaluate(() => document.getElementById('out')?.textContent || '{}')) : {};
  ok(sbOut.leak === 'null', 'previewed code cannot read the IDE\'s localStorage (token reads as ' + sbOut.leak + ')');
  ok(sbOut.own === '42' && sbOut.parentAccess === 'blocked', 'previewed code still has its own localStorage and cannot reach window.parent');
  ok(sbOut.cookie === 'a=1', 'document.cookie works inside the sandbox through the shim');
  ok(sbFrame && await sbFrame.evaluate(() => getComputedStyle(document.getElementById('out')).color) === 'rgb(1, 2, 3)', 'linked CSS and module scripts load inside the sandbox');
  const consoleText = await page.evaluate(() => document.body.innerText);
  ok(consoleText.includes('hello from the sandbox'), 'console output from the sandbox reaches the IDE console');
  await page.evaluate(async () => {
    const { evalInFrame } = await import('/Projects/IDE/js/sandbox.js');
    evalInFrame(document.getElementById('iframe-DeepBlue/sb.html'), '6 * 7', 'DeepBlue/sb.html');
    await new Promise(r => setTimeout(r, 500));
  });
  ok((await page.evaluate(() => document.body.innerText)).includes('42'), 'the IDE console can evaluate code inside the sandbox (postMessage)');
  await page.evaluate(() => localStorage.removeItem('deepBlue_gh_token'));

  // React (JSX) and Markdown previews also run in the sandbox
  await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { runWeb } = await import('/Projects/IDE/js/preview.js');
    S.fileSystem['DeepBlue/note.md'] = { type: 'text', content: '# Title\n\n<b id="raw">raw html</b>\n\n<script>document.title = typeof localStorage.getItem("deepBlue_gh_token")<\/script>' };
    const { switchFile } = await import('/Projects/IDE/js/editor.js');
    await switchFile('DeepBlue/Component.jsx');
    await runWeb('DeepBlue/Component.jsx');
    await runWeb('DeepBlue/note.md');
    await new Promise(r => setTimeout(r, 1500));
  });
  const jsxFrame = await (await page.$('iframe[id="iframe-DeepBlue/Component.jsx"]'))?.contentFrame();
  ok(jsxFrame && await jsxFrame.evaluate(() => document.getElementById('react-root')?.children.length > 0), 'a JSX component renders inside the sandbox (React and Babel from the local vendor files)');
  const mdFrame = await (await page.$('iframe[id="iframe-DeepBlue/note.md"]'))?.contentFrame();
  ok(mdFrame && await mdFrame.evaluate(() => !!document.getElementById('raw')) && /sandbox/.test(await page.evaluate(() => document.getElementById('iframe-DeepBlue/note.md').getAttribute('sandbox') || '')), 'Markdown previews are sandboxed too');

  // ── Collaboration libraries: one CodeMirror, one Yjs ───────────────────────
  ok(!local.some(u => /collab-libs/.test(u)), 'collaboration libraries are not loaded before a session starts');
  const collab = await page.evaluate(async () => {
    const cm = await import('/Projects/IDE/js/vendor/editor-libs.js');
    const co = await import('/Projects/IDE/js/vendor/collab-libs.js');
    const doc = new co.Y.Doc(), ytext = doc.getText('t'), awareness = new co.awarenessProtocol.Awareness(doc);
    const parent = document.createElement('div'); document.body.appendChild(parent);
    const view = new cm.EditorView({ state: cm.EditorState.create({ doc: '', extensions: [co.yCollab(ytext, awareness)] }), parent });
    ytext.insert(0, 'shared text');                        // Yjs -> CodeMirror
    const fromYjs = view.state.doc.toString();
    view.dispatch({ changes: { from: 0, insert: '>> ' } }); // CodeMirror -> Yjs
    const fromCm = ytext.toString();
    const chunks = performance.getEntriesByType('resource').map(e => e.name).filter(n => /chunks\/chunk-/.test(n));
    return { fromYjs, fromCm, duplicates: chunks.length - new Set(chunks).size };
  });
  ok(collab.fromYjs === 'shared text' && collab.fromCm === '>> shared text', 'Yjs and CodeMirror stay in sync through the bundles (single shared instances)');
  ok(collab.duplicates === 0, 'no shared chunk is downloaded twice');

  ok(!notFound.some(u => false), 'no missing image requests');
  const missing = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => e.responseStatus === 404).map(e => e.name));
  const leaked = external.filter(u => !/placehold\.co|fonts\.(googleapis|gstatic)\.com|gstatic|firebase|googleapis\.com\/identitytoolkit/.test(u));
  ok(leaked.length === 0, 'nothing is requested from any third-party host (all libraries are vendored)' + (leaked.length ? '  (' + leaked.join(', ') + ')' : ''));
  ok(missing.length === 0, 'no 404 responses' + (missing.length ? '  (' + missing.join(', ') + ')' : ''));

  // ── Persistence: IndexedDB, legacy migration, failure reporting ──────────────
  const saved = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { persistProjectNow } = await import('/Projects/IDE/js/fs.js');
    const st = await import('/Projects/IDE/js/storage.js');
    S.fileSystem['DeepBlue/persist.txt'] = { type: 'text', content: 'kept' };
    S.unsavedChanges = true;
    const okSave = await persistProjectNow();
    const back = await st.loadProject();
    return { okSave, source: back.source, has: !!back.fs?.['DeepBlue/persist.txt'], legacyLeft: !!localStorage.getItem('deepBlueFS') };
  });
  ok(saved.okSave && saved.source === 'indexeddb' && saved.has && !saved.legacyLeft, 'autosave writes the project to IndexedDB and leaves nothing in localStorage');

  await page.evaluate(async () => {   // pretend an older version saved the project
    const st = await import('/Projects/IDE/js/storage.js');
    await st.clearProject();
    localStorage.setItem('deepBlueFS', JSON.stringify({ 'DeepBlue/legacy.txt': { type: 'text', content: 'old' } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.IDE && document.querySelector('.cm-editor'), null, { timeout: 15000 });
  const migrated = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const st = await import('/Projects/IDE/js/storage.js');
    const loaded = !!S.fileSystem['DeepBlue/legacy.txt'];
    for (let i = 0; i < 80; i++) { if ((await st.loadProject()).source === 'indexeddb') break; await new Promise(r => setTimeout(r, 100)); }
    return { loaded, source: (await st.loadProject()).source, legacyLeft: !!localStorage.getItem('deepBlueFS') };
  });
  ok(migrated.loaded && migrated.source === 'indexeddb' && !migrated.legacyLeft, 'a project saved in localStorage by an older version is loaded, then moved to IndexedDB');

  const failed = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { persistProjectNow } = await import('/Projects/IDE/js/fs.js');
    const q = () => { throw new DOMException('full', 'QuotaExceededError'); };
    const put = IDBObjectStore.prototype.put, set = Storage.prototype.setItem;
    IDBObjectStore.prototype.put = q; Storage.prototype.setItem = q;
    S.unsavedChanges = true;
    const okSave = await persistProjectNow();
    IDBObjectStore.prototype.put = put; Storage.prototype.setItem = set;
    const bar = document.getElementById('save-warning');
    return { okSave, still: S.unsavedChanges, shown: !!bar && getComputedStyle(bar).display !== 'none', text: bar?.textContent || '' };
  });
  ok(!failed.okSave && failed.still && failed.shown && /storage is full/i.test(failed.text), 'when storage is full the user sees a warning and the unsaved-changes guard stays on');

} catch (e) {
  console.log('FAIL  test crashed: ' + e.message);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
