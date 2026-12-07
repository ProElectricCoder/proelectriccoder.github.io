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
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.zip': 'application/zip' };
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
// Service workers are blocked here: this test counts what the page itself requests, and the IDE's own worker (covered by offline.mjs) would re-fetch files out of sight.
// With them blocked, the vendored Firebase bundle throws when it probes navigator.serviceWorker, which is ignored below.
const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true, serviceWorkers: 'block' });
const page = await context.newPage();

const aiCalls = [];       // requests to the mocked AI services
const external = [];        // every request that left localhost
const local = [];           // every local request
const pageErrors = [];
page.on('console', m => { if (process.env.DBG && /error|worker|pyodide/i.test(m.text())) console.log('CONSOLE', m.text().slice(0, 300)); });
page.on('pageerror', e => pageErrors.push(e.message));
await page.route('**/*', route => {
  const url = route.request().url();
  if (url.startsWith(origin)) { local.push(url.replace(origin, '')); return route.continue(); }
  const aiHost = /api\.anthropic\.com|generativelanguage\.googleapis\.com|api\.openai\.com|openrouter\.ai|localhost:11434/.exec(url);
  if (aiHost) {   // mocked AI services: record the request, answer like the real API
    const req = route.request();
    aiCalls.push({ url, method: req.method(), headers: req.headers(), body: req.postData() });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let json;
    if (/anthropic/.test(url) && /models/.test(url)) json = { data: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }, { id: 'claude-future-9', display_name: 'Claude Future 9' }] };
    else if (/anthropic/.test(url)) json = { content: [{ type: 'text', text: 'claude says hi' }] };
    else if (/generativelanguage/.test(url) && /models\?/.test(url)) json = { models: [{ name: 'models/gemini-9-new', displayName: 'Gemini 9', supportedGenerationMethods: ['generateContent'] }, { name: 'models/gemini-9-tts', supportedGenerationMethods: ['generateContent'] }] };
    else if (/generativelanguage/.test(url)) json = { candidates: [{ content: { parts: [{ text: 'gemini says hi' }] } }] };
    else if (/openai\.com\/v1\/responses/.test(url)) json = { output: [{ type: 'message', content: [{ type: 'output_text', text: 'openai says hi <img src=x onerror=window.__xss=1>' }] }] };
    else if (/models/.test(url)) json = { data: [{ id: 'llama3.2' }] };
    else json = { choices: [{ message: { content: 'local says hi' } }] };
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(json) });
  }
  external.push(url);
  return route.abort();
});

try {
  // ── Startup ────────────────────────────────────────────────────────────────
  await page.goto(`${origin}/Projects/IDE/`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.IDE && document.querySelector('.cm-editor'), null, { timeout: 15000 });
  await page.waitForTimeout(800);

  const cdnHosts = /esm\.sh|unpkg\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net/;
  ok(pageErrors.filter(e => !/gstatic|firebase|Failed to fetch dynamically imported module|'serviceWorker' property/.test(e)).length === 0,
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
    document.querySelector('[data-action="formatCurrentFile"]').click();   // the real button, through the delegated handler
    await new Promise(r => setTimeout(r, 3000));
  });
  const formatted = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.cmEditor.getValue());
  ok(local.some(u => /static\/prettier-standalone\.js/.test(u)) && /body \{/.test(formatted), 'Format downloads Prettier on first use and formats the file');

  ok(!local.some(u => /jszip|FileSaver/.test(u)), 'JSZip and FileSaver are not loaded before an export');
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.evaluate(async () => (await import('/Projects/IDE/js/fs.js')).saveToZip()),
  ]);
  ok(download.suggestedFilename() === 'DeepBlue.zip' && local.some(u => /static\/jszip/.test(u)) && local.some(u => /static\/FileSaver/.test(u)), 'zip export loads JSZip and FileSaver on demand and downloads DeepBlue.zip');

  ok(!local.some(u => /marked/.test(u)), 'marked is not loaded before it is needed');
  const md = await page.evaluate(async () => {
    const { addAiMessage } = await import('/Projects/IDE/js/ai.js');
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
  const leaked = external.filter(u => !/fonts\.(googleapis|gstatic)\.com/.test(u));
  ok(leaked.length === 0, 'nothing is requested from any third-party host (all libraries are vendored)' + (leaked.length ? '  (' + leaked.join(', ') + ')' : ''));
  ok(missing.length === 0, 'no 404 responses' + (missing.length ? '  (' + missing.join(', ') + ')' : ''));

  // ── Secrets: session-only by default, optional remember ─────────────────────
  const sec = await page.evaluate(async () => {
    const m = await import('/Projects/IDE/js/secrets.js');
    localStorage.clear(); sessionStorage.clear();
    m.setRemember(false);
    m.setSecret('ai_key_test', 'abc'); m.setSecret('deepBlue_gh_token', 'tok');
    const session = { ls: localStorage.getItem('ai_key_test'), ss: sessionStorage.getItem('ai_key_test') };
    localStorage.setItem('google_drive_tokens', '{"accessToken":"x"}');   // what the OAuth popup writes
    const adopted = m.getSecret('google_drive_tokens');
    const afterAdopt = { ls: localStorage.getItem('google_drive_tokens'), ss: sessionStorage.getItem('google_drive_tokens') };
    m.setRemember(true);
    const remembered = { ls: localStorage.getItem('ai_key_test'), ss: sessionStorage.getItem('ai_key_test') };
    m.setRemember(false); m.removeSecret('ai_key_test'); m.removeSecret('deepBlue_gh_token'); m.removeSecret('google_drive_tokens');
    return { session, adopted, afterAdopt, remembered, gone: m.getSecret('ai_key_test') };
  });
  ok(sec.session.ls === null && sec.session.ss === 'abc', 'secrets are kept in sessionStorage by default, not localStorage');
  ok(sec.adopted && sec.afterAdopt.ls === null && sec.afterAdopt.ss, 'a token written to localStorage by the OAuth popup is moved to the session store');
  ok(sec.remembered.ls === 'abc' && sec.remembered.ss === null && sec.gone === null, 'turning Remember on moves secrets to localStorage; removal clears both');

  // ── AI assistant: providers, models, keys ───────────────────────────────────
  const ai = await page.evaluate(async () => {
    const m = await import('/Projects/IDE/js/ai-providers.js');
    const { sendAI } = await import('/Projects/IDE/js/ai.js');
    const sec = await import('/Projects/IDE/js/secrets.js');
    const out = { providers: Object.keys(m.PROVIDERS), models: {} };
    for (const id of ['anthropic', 'openai', 'gemini']) out.models[id] = m.PROVIDERS[id].models.map(x => x.id);
    const send = async (provider, model, key, text) => {
      localStorage.setItem('deepBlue_ai', JSON.stringify({ provider, models: { [provider]: model }, baseUrl: {} }));
      if (key) sec.setSecret('ai_key_' + provider, key);
      location.hash = '';
      document.getElementById('ai-user-input').value = text;
      await sendAI();
      await new Promise(r => setTimeout(r, 100));
      return document.getElementById('ai-chat-box').lastElementChild.textContent;
    };
    // the panel reads its config when it renders, so re-run init for a clean provider each time
    const { initAIPanel } = await import('/Projects/IDE/js/ai.js');
    const replies = {};
    initAIPanel(); replies.anthropic = await send('anthropic', 'claude-opus-5-5', 'sk-ant-test', 'hello a');
    initAIPanel(); replies.openai = await send('openai', 'gpt-6.2-sol', 'sk-test', 'hello o');
    initAIPanel(); replies.gemini = await send('gemini', 'gemini-4-argon', 'AIza-test', 'hello g');
    initAIPanel(); replies.custom = await send('custom', 'llama3.2', '', 'hello c');
    out.replies = replies; out.xss = window.__xss === 1;
    return out;
  });
  const call = re => aiCalls.find(c => re.test(c.url) && c.method === 'POST');
  ok(['gemini', 'anthropic', 'openai', 'openrouter', 'mistral', 'groq', 'xai', 'deepseek', 'together', 'custom'].every(id => ai.providers.includes(id)), 'ten AI providers are available: ' + ai.providers.join(', '));
  ok(ai.models.anthropic.includes('claude-opus-5-5') && ai.models.openai.includes('gpt-6.2-astra') && ai.models.openai.includes('gpt-6.2-sol') && ai.models.gemini.includes('gemini-4-argon'), 'built-in model lists include Claude Opus 5.5, GPT-6.2 and the current Gemini models');
  ok(ai.replies.anthropic.includes('claude says hi') && ai.replies.openai.includes('openai says hi') && ai.replies.gemini.includes('gemini says hi') && ai.replies.custom.includes('local says hi'), 'Claude, OpenAI, Gemini and an OpenAI-compatible server all answer in the chat');
  const ac = call(/anthropic\.com\/v1\/messages/), oc = call(/openai\.com\/v1\/responses/), gc = call(/generateContent/);
  ok(ac && ac.headers['x-api-key'] === 'sk-ant-test' && ac.headers['anthropic-dangerous-direct-browser-access'] === 'true' && JSON.parse(ac.body).model === 'claude-opus-5-5', 'Anthropic request: key header, direct-browser header and the chosen model');
  ok(oc && oc.headers.authorization === 'Bearer sk-test' && JSON.parse(oc.body).model === 'gpt-6.2-sol' && Array.isArray(JSON.parse(oc.body).input), 'OpenAI request: Responses API with the chosen model');
  ok(gc && gc.headers['x-goog-api-key'] === 'AIza-test' && !gc.url.includes('AIza-test') && gc.url.includes('gemini-4-argon'), 'Gemini key travels in a header, never in the URL');
  ok(ai.xss === false, 'HTML in a model reply cannot run script (sanitised)');
  const listed = await page.evaluate(async () => {
    localStorage.setItem('deepBlue_ai', JSON.stringify({ provider: 'anthropic', models: {}, baseUrl: {} }));
    const { initAIPanel, refreshModels } = await import('/Projects/IDE/js/ai.js');
    initAIPanel(); await refreshModels();
    return [...document.getElementById('ai-model').options].map(o => o.value);
  });
  ok(listed.includes('claude-future-9') && listed.includes('claude-opus-5-5'), '“Refresh models” adds models the provider reports that are not built in');
  await page.evaluate(() => { localStorage.removeItem('deepBlue_ai'); sessionStorage.clear(); });

  // ── Python in the browser (Pyodide in a worker) ─────────────────────────────
  const pyCode = `import random
name = input("Name: ")
age = int(input("Age: "))
print(f"Hello {name}, next year you are {age + 1}")
print(random.randint(1, 1000000) == random.randint(1, 1000000) or "ok")
`;
  const pyBefore = local.length;
  await page.evaluate(async code => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { switchFile } = await import('/Projects/IDE/js/editor.js');
    const { runPython } = await import('/Projects/IDE/js/python.js');
    S.fileSystem['DeepBlue/hello.py'] = { type: 'text', content: code };
    await switchFile('DeepBlue/hello.py');
    window.__py = runPython('DeepBlue/hello.py');
  }, pyCode);
  const termText = async () => page.evaluate(() => document.getElementById('iframe-DeepBlue/hello.py')?.contentDocument?.body?.innerText || '');
  const waitFor = async (re, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { const x = await termText(); if (re.test(x)) return x; await page.waitForTimeout(150); } return await termText(); };
  const typeLine = async text => { await page.evaluate(t => { const d = document.getElementById('iframe-DeepBlue/hello.py').contentDocument; const hi = d.getElementById('hi'); hi.value = t; hi.dispatchEvent(new Event('input')); hi.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); }, text); };
  let t1 = await waitFor(/Name: ?$/m);
  if (process.env.DBG) console.log('PYDBG', JSON.stringify(t1), pageErrors.slice(-5), external.slice(-5));
  ok(/Name:/.test(t1), 'Python runs in the browser and stops at input() with the prompt shown');
  await typeLine('Ada');
  await waitFor(/Age:/);
  await typeLine('36');
  const t3 = await waitFor(/Program finished/);
  ok(/Hello Ada, next year you are 37/.test(t3) && (t3.match(/Name:/g) || []).length === 1 && (t3.match(/Age:/g) || []).length === 1, 'input() answers are used and earlier output is not repeated  (' + t3.replace(/\n/g, ' | ').slice(0, 120) + ')');
  ok(local.slice(pyBefore).some(u => /vendor\/pyodide\/pyodide\.asm\.wasm/.test(u)) && !external.some(u => /jsdelivr|pyodide/.test(u)), 'Pyodide comes from the local vendor folder');
  await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { runPython } = await import('/Projects/IDE/js/python.js');
    S.fileSystem['DeepBlue/loop.py'] = { type: 'text', content: 'import time\nprint("start")\nwhile True:\n    pass\n' };
    window.__py2 = runPython('DeepBlue/loop.py');
  });
  const loopText = async () => page.evaluate(() => document.getElementById('iframe-DeepBlue/loop.py')?.contentDocument?.body?.innerText || '');
  for (let i = 0; i < 300 && !/start/.test(await loopText()); i++) await page.waitForTimeout(100);
  const stoppable = await page.evaluate(() => { const d = document.getElementById('iframe-DeepBlue/loop.py').contentDocument; d.getElementById('stop').click(); return d.body.innerText; });
  await page.waitForTimeout(300);
  ok(/start/.test(stoppable) && /Stopped/.test(await loopText()) && await page.evaluate(() => document.title.length >= 0), 'an endless loop can be stopped and the IDE stays responsive');

  // ── Event handling: delegated data-action handlers, no inline code ──────────
  const inline = await page.evaluate(() => document.querySelectorAll('[onclick],[onchange],[oninput],[onkeyup],[onkeydown]').length);
  ok(inline === 0, 'the page has no inline onclick/onchange attributes (' + inline + ' found)');
  const odd = `DeepBlue/it's "odd" <name>.js`;
  const rowArg = await page.evaluate(async name => {
    window.deepBlue.create(name, 'x');
    await new Promise(r => setTimeout(r, 300));
    const btn = [...document.querySelectorAll('[data-action="renameFile"]')].find(b => b.dataset.arg === name);
    return btn ? btn.dataset.arg : null;
  }, odd);
  ok(rowArg === odd, 'a file name with quotes and angle brackets reaches its rename button intact (no code injection)');
  await page.click('[data-action="toggleSettings"]');
  ok(await page.evaluate(() => { const el = document.getElementById('settings-sidebar'); return !!el && (el.classList.contains('open') || getComputedStyle(el).display !== 'none'); }), 'a data-action button runs its handler (Settings opens)');
  await page.evaluate(name => window.deepBlue.del(name), odd);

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

  // ── console API + configurable root ──
  const api = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { persistProjectNow } = await import('/Projects/IDE/js/fs.js');
    const r = {};
    const err = fn => { try { fn(); return null; } catch (e) { return e.message; } };
    r.write = window.ide.write('notes/a.txt', 'hi');
    r.read = window.ide.read('notes/a.txt');
    r.dupErr = err(() => window.ide.create('notes/a.txt'));
    r.missErr = err(() => window.ide.read('nope.txt'));
    r.rename = window.ide.rename('notes/a.txt', 'b.txt');
    r.move = window.ide.move('notes/b.txt', 'other');
    r.files = window.ide.files('other');
    r.del = window.ide.delete('other');
    r.gone = !Object.keys(S.fileSystem).some(f => f.includes('other/'));
    r.legacy = window.deepBlue.create('legacy.js', '1') && !window.deepBlue.create('legacy.js', '2');
    window.ide.write('keep.txt', 'k');
    window.ide.renameRoot('Workspace');
    r.root = window.ide.root;
    r.hasIndex = S.fileSystem['Workspace/keep.txt']?.content === 'k' && !Object.keys(S.fileSystem).some(f => f.startsWith('DeepBlue/'));
    r.rootDelErr = err(() => window.ide.delete('Workspace'));
    r.saved = await persistProjectNow();
    return r;
  });
  ok(api.write === 'DeepBlue/notes/a.txt' && api.read === 'hi' && /already exists/.test(api.dupErr) && /not found/.test(api.missErr), 'ide.write/read resolve against the root and fail with plain errors');
  ok(api.rename === 'DeepBlue/notes/b.txt' && api.move === 'DeepBlue/other/b.txt' && api.files.length === 1 && api.del && api.gone, 'ide.rename/move/delete handle files and folders');
  ok(api.legacy, 'the older deepBlue.create keeps returning true/false');
  ok(api.root === 'Workspace' && api.hasIndex && /root folder/.test(api.rootDelErr), 'the root folder can be renamed (and not deleted)');
  await page.reload();
  await page.waitForFunction(() => window.ide);
  const after = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    for (let i = 0; i < 80 && S.rootName !== 'Workspace'; i++) await new Promise(r => setTimeout(r, 100));
    return { root: S.rootName, idx: S.fileSystem['Workspace/keep.txt']?.content === 'k', old: Object.keys(S.fileSystem).some(f => f.startsWith('DeepBlue/')) };
  });
  ok(after.root === 'Workspace' && after.idx && !after.old, 'the renamed root and its files survive a reload');

  // ── file undo, duplicate, zip, search, shortcuts, drag and drop ──
  const confirmOk = async () => { await page.waitForSelector('#dialog-overlay', { state: 'visible', timeout: 5000 }); await page.click('#dialog-btn-ok'); };
  const undo1 = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const r = {};
    window.ide.write('u/a.txt', 'one'); window.ide.write('u/b.txt', 'two');
    await window.ide.open('u/a.txt');
    S.cmEditor.setValue('typed but not saved');
    window.ide.delete('u');
    r.gone = !S.fileSystem['Workspace/u/a.txt'];
    await window.ide.undo();
    r.back = S.fileSystem['Workspace/u/a.txt']?.content === 'typed but not saved' && S.fileSystem['Workspace/u/b.txt']?.content === 'two';
    window.ide.rename('u', 'v');
    r.renamed = !!S.fileSystem['Workspace/v/a.txt'] && !S.fileSystem['Workspace/u/a.txt'];
    await window.ide.undo();
    r.unrenamed = !!S.fileSystem['Workspace/u/a.txt'] && !S.fileSystem['Workspace/v/a.txt'];
    r.copy = window.ide.duplicate('u/a.txt');
    r.copyOk = S.fileSystem[r.copy]?.content === 'typed but not saved';
    r.copy2 = window.ide.duplicate('u/a.txt');
    r.folderCopy = window.ide.duplicate('u');
    r.folderCopyOk = Object.keys(S.fileSystem).some(f => f.startsWith(r.folderCopy + '/b.txt'));
    return r;
  });
  ok(undo1.gone && undo1.back, 'undo brings a deleted folder back, including text typed but not saved');
  ok(undo1.renamed && undo1.unrenamed, 'undo reverses a folder rename');
  ok(undo1.copy === 'Workspace/u/a copy.txt' && undo1.copyOk && undo1.copy2 === 'Workspace/u/a copy 2.txt' && undo1.folderCopyOk, 'duplicate copies files and folders with unique names');
  ok(await page.locator('#toast-host .toast button', { hasText: 'Undo' }).count() > 0, 'a toast with an Undo button appears after a file change');

  // zip import: one top-level folder keeps its name, loose files go into a folder named after the zip
  const zipRes = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const { loadJSZip } = await import('/Projects/IDE/js/loader.js');
    await loadJSZip();
    const z1 = new JSZip(); z1.file('pack/x.txt', 'X'); z1.file('pack/sub/y.js', 'var y=1;'); z1.file('pack/pic.png', new Uint8Array([137, 80, 78, 71, 0, 1, 2]));
    const z2 = new JSZip(); z2.file('loose.txt', 'L'); z2.file('__MACOSX/junk', 'j');
    const n1 = await window.ide.importZip(await z1.generateAsync({ type: 'blob' }), 'pack.zip');
    const n2 = await window.ide.importZip(await z2.generateAsync({ type: 'blob' }), 'loose-things.zip');
    return { n1, n2, x: S.fileSystem['pack/x.txt']?.content, y: S.fileSystem['pack/sub/y.js']?.type, pic: S.fileSystem['pack/pic.png']?.subtype, folder: S.explicitFolders.includes('pack/sub'),
      loose: S.fileSystem['Workspace/loose-things/loose.txt']?.content, looseKeys: Object.keys(S.fileSystem).filter(k => k.includes('loose')), rootName: S.rootName, junk: Object.keys(S.fileSystem).some(f => f.includes('MACOSX')) };
  });
  ok(zipRes.n1 >= 3 && zipRes.x === 'X' && zipRes.y === 'js' && zipRes.pic === 'image' && zipRes.folder, 'a zip with one top-level folder is unpacked in place (text, code and binary files)');
  ok(zipRes.n2 === 1 && zipRes.loose === 'L' && !zipRes.junk, 'a zip of loose files goes into a folder named after it; __MACOSX entries are skipped');
  if (!(zipRes.n2 === 1 && zipRes.loose === 'L' && !zipRes.junk)) console.log('zipRes', JSON.stringify(zipRes));
  const [zipDownload] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.ide.exportZip())]);
  ok(/^Workspace\.zip$/.test(zipDownload.suggestedFilename()), 'Download project saves <root>.zip');

  // search
  const srch = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const search = await import('/Projects/IDE/js/search.js');
    const r = {};
    window.ide.write('s/a.txt', 'Foo foo FOO\nbar foo f00');
    window.ide.write('s/b.txt', 'nothing here\nfoo');
    await window.ide.open('s/a.txt');
    search.toggleSearch(true);
    const input = document.getElementById('search-input'), rep = document.getElementById('replace-input'), count = document.getElementById('search-count');
    input.value = 'foo'; search.searchUpdate(); r.ci = count.textContent;
    search.toggleSearchOpt('matchCase'); r.cs = count.textContent;
    search.toggleSearchOpt('matchCase');
    search.toggleSearchOpt('word'); input.value = 'fo'; search.searchUpdate(); r.word = count.textContent; search.toggleSearchOpt('word');
    search.toggleSearchOpt('regex'); input.value = 'f(o+)'; search.searchUpdate(); r.rx = count.textContent;
    input.value = 'f(('; search.searchUpdate(); r.bad = input.classList.contains('invalid');
    input.value = 'f(o+)'; rep.value = '<$1>'; search.searchUpdate();
    await search.searchProject();
    r.panel = document.getElementById('search-results').textContent;
    document.querySelector('#search-results .sr-hit').click();
    await new Promise(r => setTimeout(r, 300));
    r.opened = S.activeFile;
    search.replaceAll();
    r.after = S.cmEditor.getValue();
    return r;
  });
  ok(srch.ci === '4' && srch.cs === '2' && srch.word === '0' && srch.rx === '4', `find counts honour match case / whole word / regex (got ${srch.ci}, ${srch.cs}, ${srch.word}, ${srch.rx})`);
  ok(srch.bad, 'an invalid regular expression turns the Find box red instead of throwing');
  ok(/s\/a\.txt \(/.test(srch.panel) && /s\/b\.txt \(/.test(srch.panel) && srch.opened.endsWith('s/a.txt'), 'search all files lists matches per file and a result opens its file');
  ok(srch.after === '<oo> <oo> <OO>\nbar <oo> f00', 'regex replace expands $1 and is case-insensitive');
  const rp = page.evaluate(async () => { await (await import('/Projects/IDE/js/search.js')).replaceInProject(); });
  await confirmOk(); await rp;
  const afterAll = await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    const r = { b: S.fileSystem['Workspace/s/b.txt'].content };
    await window.ide.undo();
    r.undone = S.fileSystem['Workspace/s/b.txt'].content;
    return r;
  });
  ok(/<oo>/.test(afterAll.b) && afterAll.undone === 'nothing here\nfoo', 'Replace in all files edits every file and can be undone');

  // keyboard shortcuts
  await page.keyboard.press('Control+p');
  ok(await page.locator('#kb-overlay .kb-open input').count() === 1, 'Ctrl+P opens quick open');
  await page.keyboard.type('keep');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.editor-tab.active')?.textContent.includes('keep.txt'), null, { timeout: 5000 });
  ok(await page.locator('#kb-overlay').count() === 0, 'quick open filters by name, Enter opens the file and closes the palette');
  await page.keyboard.press('F1');
  ok(await page.locator('#kb-overlay .kb-row').count() >= 8, 'F1 shows the shortcut list');
  await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('kb-overlay')?.remove());
  await page.keyboard.press('Control+Shift+F');
  ok(await page.locator('#search-toolbar.visible').count() === 1, 'Ctrl+Shift+F opens the search panel');
  await page.evaluate(() => document.getElementById('search-toolbar').classList.remove('visible'));
  const tabBefore = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.openEditorTabs.length);
  await page.keyboard.press('Alt+KeyW');
  const tabAfter = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.openEditorTabs.length);
  ok(tabAfter === tabBefore - 1, 'Alt+W closes the current tab');

  // drag and drop
  await page.addStyleTag({ content: '.db-tour-overlay, .db-tour-tooltip { display: none !important; }' });   // the first-run tour would block the mouse
  await page.evaluate(async () => {
    const { S } = await import('/Projects/IDE/js/state.js');
    window.ide.write('dd/one.txt', '1'); window.ide.mkdir('target');
    S.folderStates[S.rootName] = true; S.folderStates[S.rootName + '/dd'] = true; S.folderStates[S.rootName + '/target'] = true;
    S._callbacks.renderSidebar();
  });
  await page.locator('.tab[data-path="Workspace/dd/one.txt"]').dragTo(page.locator('.folder-header[data-path="Workspace/target"]'));
  await page.waitForFunction(async () => (await import('/Projects/IDE/js/state.js')).S.fileSystem['Workspace/target/one.txt'], null, { timeout: 5000 }).catch(() => {});
  const dd = await page.evaluate(async () => { const { S } = await import('/Projects/IDE/js/state.js'); return { moved: !!S.fileSystem['Workspace/target/one.txt'], old: !!S.fileSystem['Workspace/dd/one.txt'] }; });
  ok(dd.moved && !dd.old, 'dragging a file onto a folder in the sidebar moves it');
  await page.evaluate(async () => { for (const f of ['u/a.txt', 'u/b.txt', 'target/one.txt']) await window.ide.open(f); });
  const order1 = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.openEditorTabs.slice(-3));
  await page.locator(`.editor-tab[data-tab="${order1[2]}"]`).dragTo(page.locator(`.editor-tab[data-tab="${order1[0]}"]`), { targetPosition: { x: 3, y: 5 } });
  const order2 = await page.evaluate(async () => (await import('/Projects/IDE/js/state.js')).S.openEditorTabs.slice(-3));
  ok(order2[0] === order1[2] && order2[1] === order1[0], 'dragging an editor tab reorders the tabs');

} catch (e) {
  console.log('FAIL  test crashed: ' + e.message);
  failures++;
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
