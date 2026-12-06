/**
 * file-ops.js — operations on the virtual file system that more than one part of the IDE needs:
 * rename/move (files and folders), duplicate, zip import, and an undo stack for all of them.
 *
 *   withUndo(label, fn)   runs fn (sync or async); if it changed any file or folder, the change can be undone
 *   undoLast()            undoes the most recent change (Alt+Z, Settings, ide.undo())
 *   renamePath(a, b)      raw rename/move of a file or a whole folder (no confirmation, throws plain errors)
 *   movePath(a, folder)   move into a folder
 *   duplicatePath(a)      copy next to the original as "name copy.ext"
 *   importZip(file)       unpack a .zip into the project
 *   toast(msg, action?)   small message at the bottom of the window, optionally with a button
 *
 * Undo works on the file system only (files, folders, the root name, open tabs). Text typed in the editor has its
 * own undo (Ctrl+Z). The snapshot of a file includes whatever is currently typed in its editor, so undoing a
 * delete brings the file back as it looked, unsaved edits included.
 */
import { S } from './state.js';
import { switchFile, renderEditorTabs } from './editor.js';
import { loadJSZip } from './loader.js';
import { customConfirm } from './dialogs.js';

const _esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');   // dialog messages are HTML

const MAX_UNDO = 25;
const _stack = [];
let _depth = 0;

// ─── Small helpers ────────────────────────────────────────────────────────────
export const baseName = p => p.split('/').pop();
export const dirName  = p => p.split('/').slice(0, -1).join('/');
export const isFolder = p => S.explicitFolders.includes(p) || Object.keys(S.fileSystem).some(f => f.startsWith(p + '/'));
const _exists = p => !!S.fileSystem[p] || isFolder(p);

function _ensureFolders(path) {
  const parts = path.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const f = parts.slice(0, i).join('/');
    if (!S.explicitFolders.includes(f)) S.explicitFolders.push(f);
  }
}

async function _refresh() {
  S._callbacks.renderSidebar?.();
  renderEditorTabs();
  if (S.activeFile && S.fileSystem[S.activeFile]) await switchFile(S.activeFile);
  S.unsavedChanges = true;
}

// ─── Toast ────────────────────────────────────────────────────────────────────
export function toast(message, action) {
  let host = document.getElementById('toast-host');
  if (!host) { host = document.createElement('div'); host.id = 'toast-host'; host.setAttribute('role', 'status'); document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 200); };
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => { close(); action.run(); });
    el.appendChild(b);
  }
  host.appendChild(el);
  while (host.children.length > 3) host.firstChild.remove();
  setTimeout(close, action ? 7000 : 3500);
}

// ─── Undo ─────────────────────────────────────────────────────────────────────
function _currentText(p, f) {
  const doc = S.editorDocs[p];
  return doc && f.type !== 'enc' && !p.endsWith('.enc') ? doc.getValue() : f.content;
}

function _snap() {
  const fs = {};
  for (const [p, f] of Object.entries(S.fileSystem)) fs[p] = { ...f, content: _currentText(p, f) };
  return { fs, folders: [...S.explicitFolders], root: S.rootName, tabs: [...S.openEditorTabs], active: S.activeFile };
}

const _same = (a, b) => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every(k => a[k] === b[k]); };

function _record(label, before) {
  const after = _snap();
  const restore = {}, added = [];
  for (const [p, f] of Object.entries(before.fs)) if (!after.fs[p] || !_same(f, after.fs[p])) restore[p] = f;
  for (const p of Object.keys(after.fs)) if (!before.fs[p]) added.push(p);
  const foldersAdded   = after.folders.filter(f => !before.folders.includes(f));
  const foldersRemoved = before.folders.filter(f => !after.folders.includes(f));
  if (!Object.keys(restore).length && !added.length && !foldersAdded.length && !foldersRemoved.length && before.root === after.root) return;
  _stack.push({ label, restore, added, foldersAdded, foldersRemoved, root: { before: before.root, after: after.root }, tabs: before.tabs, active: before.active });
  if (_stack.length > MAX_UNDO) _stack.shift();
  toast(label, { label: 'Undo', run: () => undoLast() });
}

/** Runs fn and records what it changed so undoLast() can reverse it. Works for sync and async functions. */
export function withUndo(label, fn) {
  if (_depth > 0) return fn();           // nested call: the outer operation is the one that gets recorded
  _depth++;
  const before = _snap();
  const done = () => { _depth--; _record(label, before); };
  let result;
  try { result = fn(); } catch (e) { done(); throw e; }
  if (result && typeof result.then === 'function') return result.then(v => { done(); return v; }, e => { done(); throw e; });
  done();
  return result;
}

export const canUndo = () => _stack.length > 0;

export async function undoLast() {
  const e = _stack.pop();
  if (!e) { toast('Nothing to undo'); return false; }

  for (const p of e.added) {
    delete S.fileSystem[p];
    delete S.editorDocs[p];
    if (!S.deletedFiles.includes(p)) S.deletedFiles.push(p);
  }
  for (const [p, f] of Object.entries(e.restore)) {
    S.fileSystem[p] = { ...f, modified: true };
    delete S.editorDocs[p];              // rebuilt from the restored content the next time the file is opened
    S.deletedFiles = S.deletedFiles.filter(x => x !== p);
  }
  S.explicitFolders = [...S.explicitFolders.filter(f => !e.foldersAdded.includes(f)), ...e.foldersRemoved.filter(f => !S.explicitFolders.includes(f))];
  if (e.root.before !== e.root.after && S.rootName === e.root.after) S.rootName = e.root.before;

  const tabs = [...new Set([...e.tabs, ...S.openEditorTabs])].filter(p => S.fileSystem[p]);
  S.openEditorTabs = tabs;
  const active = S.fileSystem[e.active] ? e.active : (S.fileSystem[S.activeFile] ? S.activeFile : tabs[0] || null);
  S.activeFile = active;
  S._callbacks.renderSidebar?.();
  renderEditorTabs();
  if (active) await switchFile(active);
  S.unsavedChanges = true;
  toast(`Undid: ${e.label}`);
  return true;
}

// ─── Rename / move / duplicate ────────────────────────────────────────────────
/** Renames or moves a file or a whole folder. `to` is the complete new path. */
export function renamePath(from, to) {
  if (S.importedRepoFolders.includes(from)) throw new Error(`"${from}" is a GitHub repository folder and cannot be renamed or moved here.`);
  if (!_exists(from)) throw new Error(`"${from}" was not found.`);
  if (from === to) return to;
  if (_exists(to)) throw new Error(`"${to}" already exists.`);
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
  return to;
}

/** Moves a file or folder into `folder` (a folder path). Returns the new path. */
export function movePath(from, folder) {
  if (S.fileSystem[folder]) throw new Error(`"${folder}" is a file; pick a folder to move into.`);
  if (folder === from || folder.startsWith(from + '/')) throw new Error('A folder cannot be moved into itself.');
  if (dirName(from) === folder) return from;     // already there
  const target = `${folder}/${baseName(from)}`;
  if (_exists(target)) throw new Error(`"${baseName(from)}" already exists in "${folder}".`);
  _ensureFolders(target);
  return renamePath(from, target);
}

/** "a.js" → "a copy.js" → "a copy 2.js" (folders: "src copy"). */
export function uniqueName(path) {
  const dir = dirName(path), name = baseName(path);
  const dot = S.fileSystem[path] ? name.lastIndexOf('.') : -1;
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let n = 1; ; n++) {
    const candidate = `${stem} copy${n > 1 ? ' ' + n : ''}${ext}`;
    const full = dir ? `${dir}/${candidate}` : candidate;
    if (!_exists(full)) return full;
  }
}

/** Copies a file or folder next to itself. Returns the new path. */
export function duplicatePath(src) {
  if (!_exists(src)) throw new Error(`"${src}" was not found.`);
  if (S.importedRepoFolders.includes(src)) throw new Error('A GitHub repository folder cannot be duplicated.');
  const target = uniqueName(src);
  const copy = (from, to) => {
    const f = S.fileSystem[from];
    const { driveFileId: _drive, ...rest } = f;
    S.fileSystem[to] = { ...rest, content: _currentText(from, f), modified: true };
  };
  if (S.fileSystem[src]) copy(src, target);
  else {
    for (const p of Object.keys(S.fileSystem)) if (p.startsWith(src + '/')) copy(p, target + p.slice(src.length));
    for (const f of S.explicitFolders) if (f === src || f.startsWith(src + '/')) S.explicitFolders.push(target + f.slice(src.length));
  }
  _ensureFolders(target);
  if (!S.fileSystem[src] && !S.explicitFolders.includes(target)) S.explicitFolders.push(target);
  return target;
}

// ─── Bytes → file object (used by zip import) ─────────────────────────────────
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf' };

function _toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fileFromBytes(name, bytes) {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  let binary = false;
  for (let i = 0, n = Math.min(bytes.length, 8192); i < n; i++) if (bytes[i] === 0) { binary = true; break; }
  if (ext === 'svg' || !binary) {
    const content = new TextDecoder().decode(bytes);
    if (ext === 'svg') return { type: 'asset', subtype: 'svg', content, modified: true };
    const type = ext === 'html' || ext === 'htm' ? 'html' : ext === 'css' ? 'css' : ['js', 'jsx', 'mjs'].includes(ext) ? 'js' : 'text';
    return { type, content, modified: true };
  }
  if (ext === 'enc') return { type: 'enc', content: _toBase64(bytes), modified: true, strategy: 'double_pass', originalExt: '.txt' };
  const subtype = ['mp3', 'wav', 'ogg'].includes(ext) ? 'audio' : ['mp4', 'webm'].includes(ext) ? 'video' : ext === 'pdf' ? 'pdf' : 'image';
  return { type: 'asset', subtype, src: `data:${MIME[ext] || 'application/octet-stream'};base64,${_toBase64(bytes)}`, content: null, modified: true };
}

// ─── Zip import ───────────────────────────────────────────────────────────────
/**
 * Unpacks a .zip (File or Blob) into the project. A zip whose files all sit inside one top-level folder keeps that
 * folder (so a project exported from here comes back where it was); anything else is placed in a new folder named
 * after the zip. Returns the number of files added, or 0 when cancelled.
 */
export async function importZip(file, zipName = file.name || 'archive.zip') {
  await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const entries = [], dirs = [];
  zip.forEach((rel, entry) => {
    const path = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = path.split('/').filter(Boolean);
    if (!parts.length || parts[0] === '__MACOSX' || parts.includes('..') || parts[parts.length - 1] === '.DS_Store') return;
    (entry.dir ? dirs : entries).push({ path: parts.join('/'), entry });
  });
  if (!entries.length && !dirs.length) throw new Error('The zip file is empty.');

  const tops = new Set([...entries, ...dirs].map(e => e.path.split('/')[0]));
  const singleFolder = tops.size === 1 && entries.every(e => e.path.includes('/'));
  let prefix = '';
  if (!singleFolder) {
    const base = zipName.replace(/\.zip$/i, '').replace(/[\\/]/g, '-') || 'archive';
    prefix = _exists(`${S.rootName}/${base}`) ? uniqueName(`${S.rootName}/${base}`) : `${S.rootName}/${base}`;
  }
  const full = p => (prefix ? `${prefix}/${p}` : p);

  const clashes = entries.filter(e => S.fileSystem[full(e.path)]).length;
  if (clashes && !await customConfirm(`${clashes} file${clashes > 1 ? 's' : ''} in the project will be overwritten by the contents of ${_esc(zipName)}. Continue?`, 'Import zip')) return 0;

  const loaded = await Promise.all(entries.map(async e => [full(e.path), await e.entry.async('uint8array')]));
  return withUndo(`Imported ${zipName}`, async () => {
    for (const [path, bytes] of loaded) {
      _ensureFolders(path);
      S.fileSystem[path] = fileFromBytes(path, bytes);
      delete S.editorDocs[path];
      S.deletedFiles = S.deletedFiles.filter(x => x !== path);
    }
    for (const d of dirs) { const p = full(d.path); if (!S.explicitFolders.includes(p)) { _ensureFolders(p + '/x'); } }
    if (prefix && !S.explicitFolders.includes(prefix)) S.explicitFolders.push(prefix);
    await _refresh();
    return loaded.length;
  });
}
