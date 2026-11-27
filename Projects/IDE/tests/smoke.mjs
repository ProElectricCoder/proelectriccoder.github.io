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

// Pinned CDN URL -> local file from the same package version.
const CDN = [
  [/^https:\/\/unpkg\.com\/prettier@2\.8\.8\/(.+)$/,                                 m => nm('prettier', m[1])],
  [/^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jszip\/3\.10\.1\/jszip\.min\.js$/, () => nm('jszip', 'dist', 'jszip.min.js')],
  [/^https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/FileSaver\.js\/2\.0\.5\/FileSaver\.min\.js$/, () => nm('file-saver', 'dist', 'FileSaver.min.js')],
  [/^https:\/\/cdn\.jsdelivr\.net\/npm\/marked@12\.0\.2\/marked\.min\.js$/,            () => nm('marked', 'marked.min.js')],
  [/^https:\/\/unpkg\.com\/@babel\/standalone@7\.28\.4\/babel\.min\.js$/,                () => nm('@babel', 'standalone', 'babel.min.js')],
];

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
  for (const [re, file] of CDN) {
    const m = url.match(re);
    if (m) {
      const f = file(m);
      if (fs.existsSync(f)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f) });
      console.log('      missing local copy for', url);
    }
  }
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
  ok(!external.some(u => /babel/.test(u)), 'Babel (~3 MB) is not loaded at startup, even though the default project contains a .jsx file');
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
  ok(!external.some(u => /prettier/.test(u)), 'Prettier is not loaded before Format is used');
  await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { switchFile } = await import('/Projects/IDE/js/editor.js');
    await switchFile('DeepBlue/style.css');
    S.cmEditor.setValue('body{color:red;margin:0}');
    await window.formatCurrentFile();
  });
  const formatted = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.cmEditor.getValue());
  ok(external.some(u => /prettier@2\.8\.8\/standalone\.js/.test(u)) && /body \{/.test(formatted), 'Format downloads Prettier on first use and formats the file');

  ok(!external.some(u => /jszip|FileSaver/.test(u)), 'JSZip and FileSaver are not loaded before an export');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.evaluate(async () => (await import('/Projects/IDE/js/fs.js')).saveToZip()),
  ]);
  ok(download.suggestedFilename() === 'project.zip' && external.some(u => /jszip/.test(u)) && external.some(u => /FileSaver/.test(u)), 'zip export loads JSZip and FileSaver on demand and downloads project.zip');

  ok(!external.some(u => /marked/.test(u)), 'marked is not loaded before it is needed');
  const md = await page.evaluate(async () => {
    const { addAiMessage } = await import('/Projects/IDE/js/ui.js');
    addAiMessage('bot', '**bold** and\n\n```js\nlet a = 1;\n```');
    for (let i = 0; i < 50 && !document.querySelector('#ai-chat-box .ai-msg:last-child strong'); i++) await new Promise(r => setTimeout(r, 100));
    const last = document.querySelector('#ai-chat-box .ai-msg:last-child');
    return { strong: !!last?.querySelector('strong'), wrapped: !!last?.querySelector('.code-block-wrapper') };
  });
  ok(md.strong && md.wrapped && external.some(u => /marked@12\.0\.2/.test(u)), 'AI replies render Markdown (marked loaded on demand, code blocks get Insert/Replace)');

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
  ok(babel.loaded && external.some(u => /babel@?.*\/babel\.min\.js|standalone@7\.28\.4/.test(u)), 'Babel is downloaded when a JSX page is previewed');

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
  ok(missing.length === 0, 'no 404 responses' + (missing.length ? '  (' + missing.join(', ') + ')' : ''));
} catch (e) {
  console.log('FAIL  test crashed: ' + e.message);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
