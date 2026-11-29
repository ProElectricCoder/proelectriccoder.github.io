/**
 * shortcuts.js — keyboard shortcuts, the Ctrl+P "quick open" palette and the shortcut cheat sheet (F1).
 *
 * The listener runs in the capture phase so it wins over CodeMirror (for example Ctrl+Enter), and it uses
 * Ctrl on Windows/Linux and ⌘ on macOS. Alt combinations use the physical key (e.code) so they work with any
 * keyboard layout. main.js supplies the handlers that live elsewhere (save, run, new file).
 */
import { S } from './state.js';
import { switchFile, closeEditorTab } from './editor.js';
import { toggleSearch, searchProject } from './search.js';
import { undoLast } from './file-ops.js';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = isMac ? '⌘' : 'Ctrl';
const ALT = isMac ? '⌥' : 'Alt';

export const SHORTCUTS = [
  [`${MOD}+S`,           'Save the project'],
  [`${MOD}+Enter`,       'Run the open file'],
  [`${MOD}+P`,           'Quick open a file by name'],
  [`${MOD}+F`,           'Find in the open file'],
  [`${MOD}+H`,           'Find and replace'],
  [`${MOD}+Shift+F`,     'Search all files'],
  [`${ALT}+N`,           'New file'],
  [`${ALT}+W`,           'Close the current tab'],
  [`${ALT}+[ / ${ALT}+]`, 'Previous / next tab'],
  [`${ALT}+Z`,           'Undo the last file change (delete, rename, move…)'],
  ['Esc',                'Close dialogs, panels and menus'],
  ['F1',                 'Show this list'],
];

let _handlers = {};

function _el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function _closeOverlay() { document.getElementById('kb-overlay')?.remove(); }

function _overlay() {
  _closeOverlay();
  const ov = _el('div'); ov.id = 'kb-overlay';
  ov.addEventListener('mousedown', e => { if (e.target === ov) _closeOverlay(); });
  document.body.appendChild(ov);
  return ov;
}

// ─── Cheat sheet ──────────────────────────────────────────────────────────────
export function showShortcuts() {
  const ov = _overlay();
  const box = _el('div', 'kb-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Keyboard shortcuts');
  box.appendChild(_el('div', 'kb-title', 'Keyboard shortcuts'));
  for (const [keys, what] of SHORTCUTS) {
    const row = _el('div', 'kb-row');
    row.append(_el('span', 'kb-keys', keys), _el('span', '', what));
    box.appendChild(row);
  }
  ov.appendChild(box);
}

// ─── Quick open ───────────────────────────────────────────────────────────────
/** Fuzzy score: lower is better, -1 when the letters of `q` do not appear in order in `s`. */
function _score(q, s) {
  q = q.toLowerCase(); s = s.toLowerCase();
  const name = s.split('/').pop();
  if (name.startsWith(q)) return 0;
  if (name.includes(q)) return 1 + name.indexOf(q) / 100;
  if (s.includes(q)) return 2;
  let i = 0, gap = 0, last = -1;
  for (const ch of q) {
    const at = s.indexOf(ch, i);
    if (at < 0) return -1;
    if (last >= 0) gap += at - last - 1;
    last = at; i = at + 1;
  }
  return 3 + gap / 100;
}

export function quickOpen() {
  const ov = _overlay();
  const box = _el('div', 'kb-box kb-open');
  const input = _el('input'); input.placeholder = 'Open file…'; input.setAttribute('aria-label', 'Open file');
  const list = _el('div', 'kb-list'); list.setAttribute('role', 'listbox');
  box.append(input, list); ov.appendChild(box);

  let items = [], sel = 0;
  const render = () => {
    const q = input.value.trim();
    const all = Object.keys(S.fileSystem);
    items = (q ? all.map(p => [_score(q, p), p]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])) : all.map(p => [S.openEditorTabs.includes(p) ? 0 : 1, p]).sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1])))
      .slice(0, 50).map(x => x[1]);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.textContent = '';
    items.forEach((p, i) => {
      const row = _el('div', 'kb-item' + (i === sel ? ' sel' : '')); row.setAttribute('role', 'option');
      const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
      row.append(_el('span', 'kb-name', p.split('/').pop()), _el('span', 'kb-dir', dir));
      row.addEventListener('mousedown', e => { e.preventDefault(); choose(p); });
      list.appendChild(row);
    });
    if (!items.length) list.appendChild(_el('div', 'kb-empty', 'No matching files'));
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  };
  const choose = async p => { _closeOverlay(); await switchFile(p); S.cmEditor?.focus(); };
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, items.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (items[sel]) choose(items[sel]); e.preventDefault(); }
    else if (e.key === 'Escape') { _closeOverlay(); S.cmEditor?.focus(); e.preventDefault(); e.stopPropagation(); }
  });
  render();
  input.focus();
}

// ─── Global key handling ──────────────────────────────────────────────────────
function _switchTab(delta) {
  const tabs = S.openEditorTabs;
  if (tabs.length < 2) return;
  const i = tabs.indexOf(S.activeFile);
  switchFile(tabs[(i + delta + tabs.length) % tabs.length]);
}

function _onKey(e) {
  if (e.isComposing || e.defaultPrevented) return;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const key = e.key.toLowerCase();
  const done = fn => { e.preventDefault(); e.stopPropagation(); fn(); };

  if (e.key === 'F1')                                        return done(showShortcuts);
  if (mod && !e.altKey && key === 's' && !e.shiftKey)        return done(() => _handlers.save?.());
  if (mod && !e.altKey && e.key === 'Enter')                 return done(() => _handlers.run?.());
  if (mod && !e.altKey && key === 'p' && !e.shiftKey)        return done(quickOpen);
  if (mod && !e.altKey && key === 'f' && e.shiftKey)         return done(() => { toggleSearch(true); searchProject(); });
  if (mod && !e.altKey && key === 'f')                       return done(() => toggleSearch(true));
  if (mod && !e.altKey && key === 'h')                       return done(() => { toggleSearch(true); document.getElementById('replace-input')?.focus(); });
  if (e.altKey && !mod && !e.shiftKey) {
    if (e.code === 'KeyN')         return done(() => _handlers.newFile?.());
    if (e.code === 'KeyW')         return done(() => S.activeFile && closeEditorTab(S.activeFile));
    if (e.code === 'KeyZ')         return done(() => undoLast());
    if (e.code === 'BracketLeft')  return done(() => _switchTab(-1));
    if (e.code === 'BracketRight') return done(() => _switchTab(1));
  }
}

/** handlers: { save, run, newFile } */
export function initShortcuts(handlers) {
  _handlers = handlers || {};
  document.addEventListener('keydown', _onKey, true);
}
