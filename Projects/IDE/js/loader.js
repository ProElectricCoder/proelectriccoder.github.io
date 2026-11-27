/**
 * loader.js — loads third-party scripts the first time they are needed, instead of
 * blocking startup with <script> tags in index.html. Every URL is pinned to an exact
 * version, so an upstream release can never change what the IDE runs.
 *
 *   await loadPrettier();   // Format
 *   await loadJSZip();      // zip export / SEP folder encryption
 *   await loadFileSaver();  // saveAs()
 *   await loadMarked();     // Markdown preview and AI replies
 *
 * Each function resolves when the library's global (prettier, JSZip, saveAs, marked) is ready.
 * Repeated calls share one download; a failed download can be retried.
 */

export const VERSIONS = {
  jszip:      '3.10.1',
  filesaver:  '2.0.5',
  prettier:   '2.8.8',
  marked:     '12.0.2',
  babel:      '7.28.4',
  react:      '18.3.1',
  highlightjs:'11.9.0',
  drivePicker:'0.7.3',
};

const _loading = new Map();

export function loadScript(url) {
  if (_loading.has(url)) return _loading.get(url);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload  = () => resolve();
    s.onerror = () => { _loading.delete(url); s.remove(); reject(new Error('Could not load ' + url.split('/').slice(2, 5).join('/'))); };
    document.head.appendChild(s);
  });
  _loading.set(url, p);
  return p;
}

export async function loadJSZip() {
  if (window.JSZip) return;
  await loadScript(`https://cdnjs.cloudflare.com/ajax/libs/jszip/${VERSIONS.jszip}/jszip.min.js`);
}

export async function loadFileSaver() {
  if (window.saveAs) return;
  await loadScript(`https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/${VERSIONS.filesaver}/FileSaver.min.js`);
}

export async function loadMarked() {
  if (window.marked) return;
  await loadScript(`https://cdn.jsdelivr.net/npm/marked@${VERSIONS.marked}/marked.min.js`);
}

export async function loadPrettier() {
  if (window.prettier && window.prettierPlugins?.babel && window.prettierPlugins?.html && window.prettierPlugins?.postcss) return;
  const base = `https://unpkg.com/prettier@${VERSIONS.prettier}`;
  await loadScript(`${base}/standalone.js`);                 // the parsers register themselves on top of this
  await Promise.all(['parser-html', 'parser-postcss', 'parser-babel'].map(f => loadScript(`${base}/${f}.js`)));
}

export async function loadBabel() {
  if (window.Babel) return;
  await loadScript(`https://unpkg.com/@babel/standalone@${VERSIONS.babel}/babel.min.js`);
}
