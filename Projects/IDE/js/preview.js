/**
 * preview.js — Preview execution system: runWeb, runPython, tab manager,
 *              blob-URL dependency resolver, and open-in-new-tab (Task 3).
 *
 * Console panel lives UNDER the preview panel only (#web-console) and is
 * split into tabs: a permanent "System" tab (IDE-internal console mirror)
 * plus one dynamic tab per open preview tab, synced to the preview tab
 * lifecycle (created/activated/closed alongside the matching preview tab).
 *
 * ── Bug fix (regex file linking) ──────────────────────────────────────────────
 * The virtual JSX shell's <script src="..."> used to be stamped with the
 * file's FULL virtual path (e.g. "DeepBlue/Component.jsx"). resolveVirtualPath()
 * treats whatever it's given as relative to the *directory* of targetFile, so
 * feeding it that same full path back doubled the folder
 * ("DeepBlue/DeepBlue/Component.jsx"), which doesn't exist in S.fileSystem.
 * The href/src rewrite regex below then found no blobMap entry for that bogus
 * path and silently left the original (non-existent, once rendered in the
 * iframe) path in place — so JSX previews never actually linked to their own
 * compiled blob. Fixed by stamping just the file's basename, which resolves
 * relative to its own directory correctly.
 */

import { S } from './state.js';
import { loadBabel, loadMarked, vendorUrl } from './loader.js';
import { bridgeScript, loadSandboxed, refreshSandboxed, openInNewTab } from './sandbox.js';
import { syncDocsToContent } from './editor.js';
import { customAlert } from './dialogs.js';
import { getSafePreviewParams } from './routing.js';
import { runPython } from './python.js';

// ─── Lazy Babel (loaded by loader.js, pinned) ───────────────────────────────
export { loadBabel };

/**
 * True when previewing/sharing `targetFile` can reach a .jsx file, i.e. Babel (~3 MB) is actually needed.
 * Follows filename references from the target through the project's text files, so a project that merely
 * *contains* a .jsx file (like the default one) does not download Babel for every preview. If a reachable
 * file's content has not been fetched yet (lazy GitHub import) we cannot know, so we answer "yes" when any
 * .jsx file exists, which is the old behaviour.
 */
export function projectNeedsBabel(targetFile) {
  const fsys = S.fileSystem;
  if (!targetFile || !fsys[targetFile]) return false;
  if (targetFile.endsWith('.jsx')) return true;
  const paths = Object.keys(fsys).filter(p => fsys[p].type !== 'asset');
  const anyJsx = paths.some(p => p.endsWith('.jsx'));
  if (!anyJsx) return false;
  const base = p => p.split('/').pop();
  const seen = new Set([targetFile]), queue = [targetFile];
  while (queue.length) {
    const cur = queue.pop();
    const text = S.editorDocs[cur] ? S.editorDocs[cur].getValue() : fsys[cur].content;
    if (text == null) return true;                 // not fetched yet: be safe
    if (/text\/babel/.test(text)) return true;
    for (const p of paths) {
      if (seen.has(p) || !text.includes(base(p))) continue;
      if (p.endsWith('.jsx')) return true;
      seen.add(p); queue.push(p);
    }
  }
  return false;
}

// ─── Path resolution ──────────────────────────────────────────────────────────
export function resolveVirtualPath(baseFile, relativePath) {
  if (!relativePath) return baseFile;
  let parts = baseFile ? baseFile.split('/') : [];
  const projectRoot = parts.length ? parts[0] : '';
  if (relativePath.startsWith('/')) {
    relativePath = relativePath.substring(1);
    parts = projectRoot ? [projectRoot] : [];
  } else {
    if (parts.length) parts.pop();
  }
  for (const part of relativePath.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') { if (parts.length) parts.pop(); }
    else parts.push(part);
  }
  const resolved = parts.join('/');
  if (S.fileSystem[resolved] && S.fileSystem[resolved].type !== 'folder') return resolved;
  const fallback = resolved ? resolved + '/index.html' : 'index.html';
  if (S.fileSystem[fallback]) return fallback;
  return resolved;
}

// The tab, console and loading helpers moved to their own modules; re-exported so existing imports keep working.
export * from './preview-tabs.js';
export * from './console.js';
import { createTab, setExecLoading, setTabsEmptyState } from './preview-tabs.js';
import { logToConsole, _findConsolePanel } from './console.js';

// ─── Main run dispatch ────────────────────────────────────────────────────────
export async function runCode() {
  if (!S.activeFile) { await runWeb(null, getSafePreviewParams()); return; }
  await syncDocsToContent();

  // Animate button
  const btn = document.querySelector('.btn[data-action="runCode"]');
  if (btn) { btn.style.transform = 'scale(0.95)'; setTimeout(() => (btn.style.transform = ''), 150); }

  const queryParams = getSafePreviewParams();
  const fObj        = S.fileSystem[S.activeFile];
  const isEnc       = S.activeFile.endsWith('.enc');
  const trueExt     = isEnc
    ? (fObj?.originalExt || '.txt').toLowerCase()
    : '.' + S.activeFile.split('.').pop().toLowerCase();

  if (fObj?.type === 'asset' || (isEnc && !['.html','.css','.js','.jsx','.json','.md','.txt','.py'].includes(trueExt))) {
    await renderAssetPreview(S.activeFile);
  } else if (trueExt === '.py') {
    await runPython(S.activeFile);
  } else {
    await runWeb(null, queryParams);
  }
}

// ─── Web runner ───────────────────────────────────────────────────────────────
// `inPlace` is used by auto-run (see autoRunActiveFile below): it never spawns
// a new tab, and writes the refreshed HTML into the EXISTING iframe's document
// via document.open/write/close instead of swapping in a new iframe + blob URL
// — that in-place rewrite avoids the navigation-style "blank/white" flash a
// full iframe replacement causes, so edits can be auto-previewed continuously
// without the screen flickering on every keystroke.
export async function runWeb(overrideFile = null, queryParams = '', inPlace = false) {
  if (!inPlace) setExecLoading(true);
  await syncDocsToContent();

  try {
    let targetFile = overrideFile || S.activeFile;
    if (!targetFile) { if (!inPlace) _clearPreview(); return; }

    const ext = targetFile.split('.').pop().toLowerCase();

    // Plain text / markdown / JSON — use native viewer
    if (['txt','md','json'].includes(ext)) {
      const existing = document.getElementById(`iframe-${targetFile}`);
      if (inPlace && !existing) return; // nothing open yet — don't auto-spawn a tab
      if (!inPlace) createTab(targetFile, 'web');
      let content = S.fileSystem[targetFile].content;
      if (content === null && S.fileSystem[targetFile].ghUrl) {
        content = await S._callbacks.fetchWithProgress?.(S.fileSystem[targetFile].ghUrl) ?? '';
        S.fileSystem[targetFile].content = content;
      }
      let finalContent = content;
      let mime = 'text/plain';
      if (ext === 'md') {
        mime = 'text/html';
        await loadMarked();
        const body = marked.parse(content);
        // Fenced code blocks (```lang ... ```) get highlighted via highlight.js,
        // coloured to match the editor's Cobalt theme (see css/cm6-cobalt.css
        // for the live-editor equivalent of these same token colours). marked
        // already tags <code> with `language-<lang>` from the text right
        // after the opening fence, and hljs.highlightAll() picks that up.
        finalContent = `<!DOCTYPE html><html><head><meta charset="utf-8">${bridgeScript(targetFile)}
<script src="${vendorUrl('static/highlight.min.js')}"><\/script>
<style>
body{font-family:system-ui;line-height:1.6;padding:2rem;max-width:800px;margin:0 auto;color:#e2f1f8;background:#000;}
pre{background:#000;border:1px solid #283548;padding:1rem;border-radius:6px;overflow-x:auto;}
pre code{background:transparent;padding:0;color:#e2f1f8;}
code{font-family:monospace;background:#1a2332;padding:2px 4px;border-radius:4px;color:#00e5ff;}
a{color:#00e5ff;}
.hljs{color:#e2f1f8;background:transparent;}
.hljs-keyword,.hljs-built_in,.hljs-selector-tag{color:#ff9d00;}
.hljs-string,.hljs-attr,.hljs-regexp{color:#a5ff90;}
.hljs-comment,.hljs-quote{color:#0088ff;font-style:italic;}
.hljs-number,.hljs-literal{color:#ff628c;}
.hljs-title,.hljs-title.function_,.hljs-section{color:#ffc600;}
.hljs-variable,.hljs-name{color:#e2f1f8;}
.hljs-type,.hljs-class .hljs-title{color:#9effff;}
.hljs-tag{color:#00e5ff;}
.hljs-attribute{color:#a5ff90;}
.hljs-property{color:#80fcff;}
.hljs-operator,.hljs-punctuation{color:#ff9d00;}
.hljs-meta{color:#ff9d00;}
.hljs-deletion{background:rgba(248,113,113,0.15);}
.hljs-addition{background:rgba(74,222,128,0.15);}
</style></head><body>${body}<script>if(window.hljs)hljs.highlightAll();<\/script></body></html>`;
      }
      const iframe = document.getElementById(`iframe-${targetFile}`);
      if (iframe) {
        S.lastPreviewHtml[targetFile] = finalContent;
        if (ext === 'md') { if (inPlace) refreshSandboxed(iframe, finalContent); else loadSandboxed(iframe, finalContent); }
        else iframe.src = URL.createObjectURL(new Blob([finalContent], { type: mime }));   // plain text / JSON: nothing can run
      }
      return;
    }

    // JSX virtual shell
    let isVirtualJSX = false, htmlContent = '';
    const needsBabel = projectNeedsBabel(targetFile);
    if (needsBabel) await loadBabel();

    if (ext === 'jsx') {
      isVirtualJSX = true;
      // ── Bug fix: use the basename here, NOT the full virtual path. ──────────
      // resolveVirtualPath(targetFile, path) resolves `path` relative to
      // targetFile's own directory. Embedding the full path
      // ("DeepBlue/Component.jsx") made it resolve to
      // "DeepBlue/DeepBlue/Component.jsx" below, which isn't a real file, so
      // the href/src rewrite pass found no blobMap entry and left the broken
      // path in place. The basename round-trips correctly.
      const jsxBaseName = targetFile.split('/').pop();
      htmlContent  = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#0a0e14;color:#fff;font-family:system-ui;}</style><script src="${vendorUrl('static/react.development.js')}"><\/script><script src="${vendorUrl('static/react-dom.development.js')}"><\/script></head><body><div id="react-root"></div><script type="module" src="${jsxBaseName}"><\/script></body></html>`;
    } else if (!S.fileSystem[targetFile] || S.fileSystem[targetFile].type !== 'html') {
      if (S.fileSystem['index.html']) targetFile = 'index.html';
      else { if (!inPlace) _clearPreview(); return; }
    }

    const tabId = isVirtualJSX ? S.activeFile : targetFile;

    const existingIframe = document.getElementById(`iframe-${tabId}`);
    if (inPlace && !existingIframe) return; // nothing open yet — don't auto-spawn a tab

    if (!inPlace) createTab(tabId, 'web');

    // Clear & mark this tab's console panel for the new run (skip the marker
    // spam for silent auto-run refreshes — only an explicit Run should log it)
    if (!inPlace) {
      const runPanel = _findConsolePanel(tabId);
      const runLogEl = runPanel?.querySelector('.console-log-container');
      if (runLogEl) runLogEl.innerHTML = '';
      logToConsole('marker', '--- Run Started ---', tabId);
    }

    if (!isVirtualJSX) {
      htmlContent = S.fileSystem[targetFile].content;
      if (htmlContent === null && S.fileSystem[targetFile].ghUrl) {
        try { htmlContent = await S._callbacks.fetchWithProgress?.(S.fileSystem[targetFile].ghUrl) ?? ''; S.fileSystem[targetFile].content = htmlContent; }
        catch { htmlContent = '<h1>Error loading entry file</h1>'; }
      }
    }

    // Build blob map
    const blobMap = {}, visiting = new Set();
    const getUrl = (filePath) => {
      if (blobMap[filePath]) return blobMap[filePath];
      if (visiting.has(filePath)) return filePath;
      const fObj = S.fileSystem[filePath];
      if (!fObj) return null;
      if (fObj.content === null && fObj.type !== 'asset') return null;
      visiting.add(filePath);
      let url = null;
      if (fObj.type === 'asset') {
        if (fObj.subtype === 'svg' && fObj.content === null) {}
        else if (fObj.subtype === 'svg') url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(fObj.content);
        else url = fObj.src;
      } else {
        let fc = S.editorDocs[filePath] ? S.editorDocs[filePath].getValue() : fObj.content;
        const tExt = filePath.endsWith('.enc') ? (fObj.originalExt || '.txt').toLowerCase() : '.' + filePath.split('.').pop().toLowerCase();
        let mime = 'text/plain';
        if (['.js','.jsx'].includes(tExt)) mime = 'text/javascript';
        else if (tExt === '.css') mime = 'text/css';
        else if (tExt === '.json') mime = 'application/json';
        else if (tExt === '.html') mime = 'text/html';
        if (['.jsx','.js'].includes(tExt) && window.Babel && fc) {
          if (tExt === '.jsx') { try { fc = window.Babel.transform(fc, { presets: ['react'] }).code; } catch {} }
        }
        if ((['.js','.jsx'].includes(tExt)) && fc) {
          fc = fc.replace(/(import\s+.*?from\s+|import\s+|export\s+.*?from\s+|import\s*\(\s*)(["'])(.*?)\2/g, (m, prefix, q, path) => {
            if (path.startsWith('http') || path.startsWith('data:') || path.startsWith('blob:')) return m;
            let res = resolveVirtualPath(filePath, path);
            if (!S.fileSystem[res]) { if (S.fileSystem[res+'.js']) res += '.js'; else if (S.fileSystem[res+'.jsx']) res += '.jsx'; }
            const du = getUrl(res);
            return du ? `${prefix}${q}${du}${q}` : m;
          });
        }
        if (tExt === '.css' && fc) {
          fc = fc.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (m, q, path) => {
            if (path.startsWith('http') || path.startsWith('data:') || path.startsWith('blob:')) return m;
            const res = resolveVirtualPath(filePath, path);
            if (S.fileSystem[res]) { const du = getUrl(res); if (du) return `url(${q||'"'}${du}${q||'"'})`; }
            return m;
          });
        }
        if (fc) url = `data:${mime};charset=utf-8,${encodeURIComponent(fc)}`;   // data: URLs are the only sub-resources a sandboxed page can load
      }
      visiting.delete(filePath);
      if (url) blobMap[filePath] = url;
      return url;
    };

    for (const fname of Object.keys(S.fileSystem)) { if (!isVirtualJSX && fname === targetFile) continue; getUrl(fname); }

    // Console / navigation / storage bridge (see sandbox.js), plus the query-string polyfill.
    const qpPolyfill = queryParams ? `<script>(function(){var _s="${queryParams}";if(_s){var _O=window.URLSearchParams;window.URLSearchParams=class extends _O{constructor(i){super(i===undefined||i===null||i===window.location.search?_s:i);}};}})(window._mock_search="${queryParams}");<\/script>` : '';

    const injected = bridgeScript(tabId) + qpPolyfill;
    let processed  = htmlContent
      .replace(/(href|src)\s*=\s*["']([^"']+)["']/g, (m, attr, path) => {
        if (path.startsWith('http') || path.startsWith('data:') || path.startsWith('blob:') || path.startsWith('#')) return m;
        const res = resolveVirtualPath(targetFile, path);
        const fo  = S.fileSystem[res];
        if (fo && (fo.type === 'html' || fo.type === 'text' || fo.type === 'python')) return m;
        if (blobMap[res]) return `${attr}="${blobMap[res]}"`;
        if (fo?.ghUrl) return `${attr}="${fo.ghUrl}"`;
        return m;
      })
      .replace(/(<script[^>]*>)([\s\S]*?)(<\/script>)/gi, (m, open, body, close) => {
        if (open.includes('src=')) return m;
        const nb = body.replace(/(import\s+.*?from\s+|import\s+|export\s+.*?from\s+|import\s*\(\s*)(["'])(.*?)\2/g, (im, prefix, q, path) => {
          if (path.startsWith('http') || path.startsWith('data:') || path.startsWith('blob:')) return im;
          let res = resolveVirtualPath(targetFile, path);
          if (!S.fileSystem[res]) { if (S.fileSystem[res+'.js']) res += '.js'; else if (S.fileSystem[res+'.jsx']) res += '.jsx'; }
          const du = getUrl(res);
          return du ? `${prefix}${q}${du}${q}` : im;
        });
        return `${open}${nb}${close}`;
      })
      .replace(/type\s*=\s*["']text\/babel["']/g, 'type="application/javascript"');

    if (processed.includes('<head>')) processed = processed.replace('<head>', '<head>' + injected);
    else processed = injected + processed;

    S.lastPreviewHtml[tabId] = processed;
    const oldIframe = document.getElementById(`iframe-${tabId}`);
    if (oldIframe) {
      if (inPlace) {
        refreshSandboxed(oldIframe, processed);
      } else {
        const ni = document.createElement('iframe');
        ni.id = oldIframe.id; ni.className = oldIframe.className; ni.style.cssText = oldIframe.style.cssText;
        oldIframe.parentNode.replaceChild(ni, oldIframe);
        loadSandboxed(ni, processed);
      }
    }
  } finally { if (!inPlace) setExecLoading(false); }
}

/**
 * Auto-run: silently refreshes an ALREADY-open HTML/Markdown preview tab
 * whenever the active file changes (see editor.js's update listener →
 * S._callbacks.autoRun, debounced from main.js). Toggled from Settings.
 * Scoped to html/md only, and only refreshes a tab that's already open —
 * it never spawns a preview on its own.
 */
export async function autoRunActiveFile() {
  if (!S.autoRun || !S.activeFile) return;
  const ext = S.activeFile.split('.').pop().toLowerCase();
  if (!['html', 'md'].includes(ext)) return;
  const fObj = S.fileSystem[S.activeFile];
  if (!fObj || fObj.type === 'asset') return;
  await runWeb(null, getSafePreviewParams(), true);
}

// ─── Open in new tab (Task 3) ─────────────────────────────────────────────────
export async function openPreviewInNewTab() {
  if (!S.activeFile) { await customAlert('No active file to preview.'); return; }
  // Reuse the last rendered page of the active preview tab, otherwise build it fresh.
  if (!S.lastPreviewHtml[S.activeTabId]) {
    await syncDocsToContent();
    await runWeb(null, getSafePreviewParams());
  }
  const html = S.lastPreviewHtml[S.activeTabId];
  if (html) openInNewTab(html, S.activeTabId || 'Preview');
  else await customAlert('This file has no web preview to open.');
}

// ─── Asset preview ────────────────────────────────────────────────────────────
export async function renderAssetPreview(filename) {
  createTab(filename, 'web');
  const iframe = document.getElementById(`iframe-${filename}`);
  if (!iframe) return;
  const asset = S.fileSystem[filename];

  if (filename.endsWith('.enc')) {
    let unlockData = S.unlockedKeys[filename];
    if (!unlockData) {
      const res = await S._callbacks.openCryptoModalAsync?.('unlock', 'Unlock Media', asset.strategy || 'double_pass');
      if (!res) return;
      unlockData = { password: res.password, keyPath: res.keyPath };
      S.unlockedKeys[filename] = unlockData; asset.strategy = res.strategy;
    }
    const lib = await S._callbacks.loadCryptoLib?.();
    const eb  = _b64ToBytes(asset.content);
    let kc = '';
    if (unlockData.keyPath && S.fileSystem[unlockData.keyPath]) {
      kc = S.editorDocs[unlockData.keyPath] ? S.editorDocs[unlockData.keyPath].getValue() : S.fileSystem[unlockData.keyPath].content;
    }
    const secret = (unlockData.password || '') + kc;
    let dec;
    if (asset.strategy?.includes('double')) dec = await lib.decryptFile(eb, secret);
    else if (asset.strategy?.includes('sep')) dec = await lib.decryptSEP(eb, secret);
    else dec = { data: await lib.decryptAES(eb, secret), ext: asset.originalExt || '.bin' };
    const mimeMap = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', mp3:'audio/mpeg', wav:'audio/wav', mp4:'video/mp4', webm:'video/webm', pdf:'application/pdf', svg:'image/svg+xml' };
    const ext  = dec.ext.replace('.','');
    const mime = mimeMap[ext] || 'application/octet-stream';
    if (ext === 'svg') iframe.src = 'data:image/svg+xml;base64,' + btoa(String.fromCharCode(...new Uint8Array(dec.data)));
    else iframe.src = URL.createObjectURL(new Blob([dec.data], { type: mime }));
    return;
  }

  if (asset.subtype === 'svg') iframe.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(asset.content);   // data: URL = opaque origin, so SVG scripts cannot touch the IDE
  else iframe.src = asset.src;
}

// ─── Private helpers ──────────────────────────────────────────────────────────
function _clearPreview() {
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.querySelectorAll('.preview-tab').forEach(t => t.classList.remove('active'));
  S.activeTabId = null;
  setTabsEmptyState(true);
}

function _b64ToBytes(b64) {
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
