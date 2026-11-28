/**
 * console-api.js — the scripting API, `ide`, available from the browser DevTools and from the
 * System tab of the IDE's own console. Type  ide.help()  to list the commands.
 *
 * Paths are friendly: `index.html` means `<root>/index.html` (the root folder is "DeepBlue" unless you
 * renamed it); a full path such as `DeepBlue/index.html` or `my-repo/src/app.js` works too.
 * Commands return a useful value and throw an Error with a plain message when they cannot do what you asked,
 * which the console shows in red. The older `deepBlue.*` names still work (see main.js).
 */
import { S } from './state.js';
import { customConfirm } from './dialogs.js';
import { clearProject } from './storage.js';
import { persistProjectNow } from './fs.js';
import { runCode } from './preview.js';

const _cb = () => S._callbacks;
const _isFolder = p => S.explicitFolders.includes(p) || Object.keys(S.fileSystem).some(f => f.startsWith(p + '/'));
const _topFolders = () => new Set([S.rootName, ...S.importedRepoFolders, ...S.explicitFolders.map(f => f.split('/')[0])]);

/** `index.html` → `<root>/index.html`; paths that already start with a top-level folder are kept. */
function resolve(p, { mustExist = false } = {}) {
  if (typeof p !== 'string' || !p.trim()) throw new Error('Give a path, e.g. "index.html" or "src/app.js".');
  let path = p.trim().replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (S.fileSystem[path] || _isFolder(path)) return path;
  if (_topFolders().has(path.split('/')[0]) && !mustExist) return path;
  const rooted = `${S.rootName}/${path}`;
  if (mustExist) {
    if (S.fileSystem[rooted] || _isFolder(rooted)) return rooted;
    throw new Error(`"${p}" was not found. Try ide.files() to see what exists.`);
  }
  return rooted;
}

function _typeFor(path) {
  const ext = path.split('.').pop().toLowerCase();
  if (ext === 'html' || ext === 'htm') return { type: 'html' };
  if (ext === 'css') return { type: 'css' };
  if (['js', 'jsx', 'mjs'].includes(ext)) return { type: 'js' };
  return { type: 'text' };
}

function _ensureFolders(path) {
  const parts = path.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const f = parts.slice(0, i).join('/');
    if (!S.explicitFolders.includes(f)) S.explicitFolders.push(f);
  }
}

function _refresh() { _cb().renderSidebar?.(); _cb().renderEditorTabs?.(); S.unsavedChanges = true; }

function _dropFile(path) {
  delete S.fileSystem[path];
  S.deletedFiles.push(path);
  delete S.editorDocs[path];
  S.openEditorTabs = S.openEditorTabs.filter(t => t !== path);
  if (S.activeFile === path) S.activeFile = S.openEditorTabs[0] || null;
}

/** Moves a file or a whole folder. */
function _movePath(from, to) {
  if (S.importedRepoFolders.includes(from)) throw new Error(`"${from}" is a GitHub repository folder and cannot be renamed here.`);
  if (S.fileSystem[to] || _isFolder(to)) throw new Error(`"${to}" already exists.`);
  if (to.startsWith(from + '/')) throw new Error('A folder cannot be moved into itself.');
  const mv = p => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p);
  for (const p of Object.keys(S.fileSystem)) {
    if (p !== from && !p.startsWith(from + '/')) continue;
    const np = mv(p);
    S.fileSystem[np] = { ...S.fileSystem[p], modified: true };
    delete S.fileSystem[p];
    S.deletedFiles.push(p);
    if (S.editorDocs[p]) { S.editorDocs[np] = S.editorDocs[p]; delete S.editorDocs[p]; }
  }
  S.explicitFolders = S.explicitFolders.map(mv);
  S.openEditorTabs = S.openEditorTabs.map(mv);
  if (S.activeFile) S.activeFile = mv(S.activeFile);
  S.folderStates = Object.fromEntries(Object.entries(S.folderStates).map(([k, v]) => [mv(k), v]));
  if (from === S.rootName) S.rootName = to;
  _ensureFolders(to);
}

export const ide = {
  /** Lists the commands. */
  help() {
    const lines = [
      'DeepBlue IDE console commands   (paths like "index.html" are relative to the root folder)',
      '',
      '  ide.files([folder])           list file paths',
      '  ide.tree()                    print the file tree',
      '  ide.read(path)                get a file\'s text',
      '  ide.write(path, text)         create a file or replace its content',
      '  ide.create(path, [text])      create a new file (error if it exists)',
      '  ide.mkdir(path)               create a folder',
      '  ide.rename(from, to)          rename a file or folder',
      '  ide.move(from, folder)        move a file or folder into a folder',
      '  ide.delete(path)              delete a file or folder',
      '  ide.open(path)                open a file in the editor',
      '  ide.run([path])               run the open file (or open and run path)',
      '  ide.root                      the root folder\'s name;  ide.renameRoot(name) changes it',
      '  ide.save()                    save the project now',
      '  ide.reset()                   replace the project with the example project (asks first)',
    ];
    console.log(lines.join('\n'));
  },

  /** All file paths, optionally only those inside a folder. */
  files(folder) {
    const prefix = folder ? resolve(folder, { mustExist: true }) + '/' : '';
    return Object.keys(S.fileSystem).filter(p => p.startsWith(prefix)).sort();
  },

  /** Prints the file tree and returns nothing. */
  tree() {
    const root = {};
    for (const p of Object.keys(S.fileSystem)) p.split('/').reduce((n, seg) => (n[seg] ||= {}), root);
    for (const f of S.explicitFolders) f.split('/').reduce((n, seg) => (n[seg] ||= {}), root);
    const out = [];
    const walk = (node, pad) => Object.keys(node).sort((a, b) => (Object.keys(node[b]).length > 0) - (Object.keys(node[a]).length > 0) || a.localeCompare(b))
      .forEach(k => { const isDir = Object.keys(node[k]).length > 0; out.push(`${pad}${isDir ? k + '/' : k}`); if (isDir) walk(node[k], pad + '  '); });
    walk(root, '');
    console.log(out.join('\n'));
  },

  read(path) {
    const p = resolve(path, { mustExist: true });
    const f = S.fileSystem[p];
    if (!f) throw new Error(`"${path}" is a folder, not a file.`);
    if (f.type === 'asset' && f.subtype !== 'svg') throw new Error(`"${p}" is a binary file (${f.subtype}); it has no text to read.`);
    return S.editorDocs[p] && S.activeFile === p && S.cmEditor ? S.cmEditor.getValue() : (f.content ?? '');
  },

  write(path, content = '') {
    const p = resolve(path);
    if (_isFolder(p) && !S.fileSystem[p]) throw new Error(`"${p}" is a folder.`);
    const existing = S.fileSystem[p];
    if (existing?.type === 'asset' && existing.subtype !== 'svg') throw new Error(`"${p}" is a binary file and cannot be overwritten with text.`);
    _ensureFolders(p);
    S.fileSystem[p] = existing ? { ...existing, content: String(content), modified: true } : { ..._typeFor(p), content: String(content), modified: true };
    if (S.activeFile === p && S.cmEditor) S.cmEditor.setValue(String(content));
    _refresh();
    return p;
  },

  create(path, content = '') {
    const p = resolve(path);
    if (S.fileSystem[p]) throw new Error(`"${p}" already exists. Use ide.write() to replace it.`);
    return ide.write(p, content);
  },

  mkdir(path) {
    const p = resolve(path);
    if (S.fileSystem[p]) throw new Error(`"${p}" is a file.`);
    _ensureFolders(p + '/x');
    _refresh();
    return p;
  },

  rename(from, to) {
    const a = resolve(from, { mustExist: true });
    // a bare new name stays in the same folder:  ide.rename('src/a.js', 'b.js')  →  src/b.js
    const b = to.includes('/') ? resolve(to) : [...a.split('/').slice(0, -1), to].join('/');
    _movePath(a, b);
    _refresh();
    return b;
  },

  move(from, folder) {
    const a = resolve(from, { mustExist: true });
    const dest = resolve(folder);
    if (S.fileSystem[dest]) throw new Error(`"${dest}" is a file; give a folder to move into.`);
    const target = `${dest}/${a.split('/').pop()}`;
    _ensureFolders(target);
    _movePath(a, target);
    _refresh();
    return target;
  },

  delete(path) {
    const p = resolve(path, { mustExist: true });
    if (p === S.rootName) throw new Error('The root folder cannot be deleted. Delete its files instead, or use ide.reset().');
    if (S.importedRepoFolders.includes(p)) throw new Error(`"${p}" is a GitHub repository folder; remove it from the sidebar.`);
    if (S.fileSystem[p]) _dropFile(p);
    else {
      for (const f of Object.keys(S.fileSystem)) if (f.startsWith(p + '/')) _dropFile(f);
      S.explicitFolders = S.explicitFolders.filter(f => f !== p && !f.startsWith(p + '/'));
    }
    _refresh();
    return p;
  },

  async open(path) {
    const p = resolve(path, { mustExist: true });
    if (!S.fileSystem[p]) throw new Error(`"${p}" is a folder.`);
    await _cb().switchFile?.(p);
    return p;
  },

  async run(path) {
    if (path) await ide.open(path);
    await runCode();
  },

  get root() { return S.rootName; },

  renameRoot(name) {
    if (!name || /[/\\]/.test(name)) throw new Error('The root name cannot be empty or contain slashes.');
    return ide.rename(S.rootName, name);
  },

  async save() {
    const ok = await persistProjectNow();
    if (!ok) throw new Error('Saving failed; see the warning bar.');
    return 'saved';
  },

  async reset() {
    if (!await customConfirm('Reset the IDE? All current files will be replaced with the example project.', 'Reset project')) return false;
    S.unsavedChanges = false;   // so the pagehide autosave does not write the old project back
    await clearProject();
    location.reload();
    return true;
  },
};

/** The pre-2026 `deepBlue.*` commands: same names, same true/false results, now built on `ide`. */
export function legacyApi(extra = {}) {
  const attempt = (name, fn) => (...a) => { try { fn(...a); return true; } catch (e) { console.warn(`deepBlue.${name}: ${e.message}`); return false; } };
  return {
    init: () => ide.reset(),
    del: attempt('del', p => ide.delete(p)),
    create: attempt('create', (p, c) => ide.create(p, c)),
    rename: attempt('rename', (a, b) => ide.rename(a, b)),
    move: attempt('move', (from, to) => {
      const lastSeg = to.split('/').pop();
      const looksLikeFolder = !lastSeg.includes('.') || S.explicitFolders.includes(to);
      return looksLikeFolder ? ide.move(from, to) : ide.rename(from, to);
    }),
    ...extra,
  };
}
