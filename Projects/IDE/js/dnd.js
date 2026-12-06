/**
 * dnd.js — drag and drop inside the IDE (dropping files from the computer is handled in ui.js / fs.js).
 *
 *   • Sidebar: drag a file or folder onto a folder to move it there; drop on empty space to move it to the root.
 *   • Editor tabs: drag a tab left or right to reorder.
 *
 * Both use delegated listeners on their container, so they keep working when the tree or tab strip is re-rendered.
 * Moves go through file-ops.js, which makes them undoable.
 */
import { S } from './state.js';
import { renderEditorTabs } from './editor.js';
import { withUndo, movePath, dirName } from './file-ops.js';
import { customAlert } from './dialogs.js';

const TREE = 'application/x-deepblue-path';
const TAB  = 'application/x-deepblue-tab';

const _clear = root => root.querySelectorAll('.drop-target').forEach(e => e.classList.remove('drop-target'));

/** The folder a drop on this element would move things into. */
function _destFor(el) {
  const header = el.closest('.folder-header');
  if (header) return header.getAttribute('data-path');
  const file = el.closest('.tab[data-path]');
  if (file) return dirName(file.getAttribute('data-path')) || S.rootName;
  return S.rootName;
}

function _canMove(src, dest) {
  if (!src || src === S.rootName || S.importedRepoFolders.includes(src)) return false;
  if (dest === src || dest.startsWith(src + '/')) return false;
  return dirName(src) !== dest;
}

export function initTreeDnD() {
  const list = document.getElementById('file-list-all');
  if (!list) return;
  let dragging = null;

  list.addEventListener('dragstart', e => {
    const row = e.target.closest?.('.tab[data-path], .folder-header[data-path]');
    if (!row) return;
    const path = row.getAttribute('data-path');
    if (path === S.rootName || S.importedRepoFolders.includes(path)) { e.preventDefault(); return; }
    dragging = path;
    e.dataTransfer.setData(TREE, path);
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });
  list.addEventListener('dragend', () => { dragging = null; list.querySelectorAll('.dragging').forEach(e => e.classList.remove('dragging')); _clear(list); });

  list.addEventListener('dragover', e => {
    if (!dragging || !e.dataTransfer.types.includes(TREE)) return;
    const dest = _destFor(e.target);
    _clear(list);
    if (!_canMove(dragging, dest)) { e.dataTransfer.dropEffect = 'none'; return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const header = e.target.closest('.folder-header') || list.querySelector(`.folder-header[data-path="${CSS.escape(dest)}"]`);
    (header || list).classList.add('drop-target');
  });
  list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) _clear(list); });

  list.addEventListener('drop', async e => {
    const src = e.dataTransfer.getData(TREE);
    if (!src) return;
    e.preventDefault();
    e.stopPropagation();
    _clear(list);
    const dest = _destFor(e.target);
    if (!_canMove(src, dest)) return;
    try {
      const to = await withUndo(`Moved ${src.split('/').pop()} to ${dest}`, () => movePath(src, dest));
      S.folderStates[dest] = true;
      S._callbacks.renderSidebar?.();
      renderEditorTabs();
      if (S.activeFile) await S._callbacks.switchFile?.(S.activeFile);
      S.unsavedChanges = true;
      return to;
    } catch (err) { await customAlert(err.message, 'Cannot move'); }
  });
}

export function initTabDnD() {
  const strip = document.getElementById('editor-tabs');
  if (!strip) return;
  let dragging = null;
  const mark = (tab, side) => {
    strip.querySelectorAll('.drag-left, .drag-right').forEach(t => t.classList.remove('drag-left', 'drag-right'));
    if (tab) tab.classList.add(side === 'left' ? 'drag-left' : 'drag-right');
  };

  strip.addEventListener('dragstart', e => {
    const tab = e.target.closest?.('.editor-tab[data-tab]');
    if (!tab) return;
    dragging = tab.getAttribute('data-tab');
    e.dataTransfer.setData(TAB, dragging);
    e.dataTransfer.effectAllowed = 'move';
    tab.classList.add('dragging');
  });
  strip.addEventListener('dragend', () => { dragging = null; strip.querySelectorAll('.dragging').forEach(t => t.classList.remove('dragging')); mark(null); });
  strip.addEventListener('dragover', e => {
    if (!dragging || !e.dataTransfer.types.includes(TAB)) return;
    e.preventDefault();
    const tab = e.target.closest('.editor-tab[data-tab]');
    if (!tab) return;
    const r = tab.getBoundingClientRect();
    mark(tab, e.clientX < r.left + r.width / 2 ? 'left' : 'right');
  });
  strip.addEventListener('dragleave', e => { if (!strip.contains(e.relatedTarget)) mark(null); });
  strip.addEventListener('drop', e => {
    const src = e.dataTransfer.getData(TAB);
    if (!src) return;
    e.preventDefault();
    e.stopPropagation();
    const tab = e.target.closest('.editor-tab[data-tab]');
    mark(null);
    const tabs = S.openEditorTabs.filter(p => p !== src);
    if (!tab) { tabs.push(src); }
    else {
      const target = tab.getAttribute('data-tab');
      if (target === src) return;
      const r = tab.getBoundingClientRect();
      const at = tabs.indexOf(target) + (e.clientX < r.left + r.width / 2 ? 0 : 1);
      tabs.splice(at, 0, src);
    }
    S.openEditorTabs = tabs;
    renderEditorTabs();
  });
}
