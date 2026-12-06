/**
 * loader.js — loads third-party scripts the first time they are needed, instead of
 * blocking startup with <script> tags in index.html. Everything is served from
 * js/vendor/static/ (copied from pinned npm versions by build/build.mjs), so there are no CDN requests.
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

// Absolute URLs into js/vendor/static/. They are absolute because the preview iframe is a blob page
// and cannot resolve relative paths. Run `npm run build` in Projects/IDE/build to refresh the files.
export const vendorUrl = (file) => new URL('./vendor/' + file, import.meta.url).href;

const _loading = new Map();

export function loadScript(url) {
  if (_loading.has(url)) return _loading.get(url);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload  = () => resolve();
    s.onerror = () => { _loading.delete(url); s.remove(); reject(new Error('Could not load ' + url.split('/').slice(-2).join('/'))); };
    document.head.appendChild(s);
  });
  _loading.set(url, p);
  return p;
}

export async function loadJSZip() {
  if (window.JSZip) return;
  await loadScript(vendorUrl('static/jszip.min.js'));
}

export async function loadFileSaver() {
  if (window.saveAs) return;
  await loadScript(vendorUrl('static/FileSaver.min.js'));
}

export async function loadMarked() {
  if (window.marked) return;
  await loadScript(vendorUrl('static/marked.min.js'));
}

export async function loadPrettier() {
  if (window.prettier && window.prettierPlugins?.babel && window.prettierPlugins?.html && window.prettierPlugins?.postcss) return;
  await loadScript(vendorUrl('static/prettier-standalone.js'));   // the parsers register themselves on top of this
  await Promise.all(['html', 'postcss', 'babel'].map(f => loadScript(vendorUrl(`static/prettier-parser-${f}.js`))));
}

export async function loadBabel() {
  if (window.Babel) return;
  await loadScript(vendorUrl('static/babel.min.js'));
}
