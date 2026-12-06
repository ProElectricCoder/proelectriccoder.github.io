/**
 * ui.js — Sidebar rendering, drag-and-drop, AI assistant, resizers, misc UI.
 */

import { S } from './state.js';
import { escAttr, escHtml } from './actions.js';
import { switchFile, renderEditorTabs } from './editor.js';
import { isGdriveConnected, toggleGdriveAuth, openFileInWorkspace } from './gdrive.js';
import { customConfirm, customAlert } from './dialogs.js';
import { icon } from './icons.js';
import { evalInFrame } from './sandbox.js';
import { setRemember } from './secrets.js';

// ─── Sidebar ──────────────────────────────────────────────────────────────────
export function renderSidebar() {
  const list = document.getElementById('file-list-all');
  if (!list) return;
  list.innerHTML = '';

  const tree = { children: {}, files: [] };

  // Build explicit folder nodes first
  S.explicitFolders.forEach(fp => {
    const parts = fp.split('/');
    let cur = tree;
    parts.forEach(part => {
      if (!cur.children[part]) cur.children[part] = { children: {}, files: [] };
      cur = cur.children[part];
    });
  });

  // Place files into tree
  Object.keys(S.fileSystem).forEach(path => {
    const parts    = path.split('/');
    const fileName = parts.pop();
    let cur = tree;
    parts.forEach(part => {
      if (!cur.children[part]) cur.children[part] = { children: {}, files: [] };
      cur = cur.children[part];
    });
    cur.files.push({ path, name: fileName });
  });

  _renderTree(tree, list, 0, '');
}

function _renderTree(node, container, depth, pathPrefix) {
  // Folders
  Object.keys(node.children).sort().forEach(folderName => {
    const childNode  = node.children[folderName];
    const folderPath = pathPrefix ? `${pathPrefix}/${folderName}` : folderName;
    const isOpen     = S.folderStates[folderPath] === true;
    const isRepo     = depth === 0 && S.importedRepoFolders.includes(folderName);

    const folderDiv = document.createElement('div');
    folderDiv.className = 'folder-group';

    const header = document.createElement('div');
    header.className = `folder-header ${isOpen ? 'open' : ''}`;
    header.style.paddingLeft = `${15 + depth * 15}px`;
    header.setAttribute('data-path', folderPath);
    header.draggable = !(folderPath === S.rootName || isRepo);

    const folderIconHTML = isRepo
      ? `<svg class="icon-github" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"></path></svg>`
      : `${icon(isOpen ? 'folder-open' : 'folder', 'icon-folder')}`;

    const isRoot        = folderPath === S.rootName || isRepo;   // the root can be renamed but not deleted
    const renameBtn     = isRepo ? '' : `<button class="btn-icon" data-action="renameFolder" data-arg="${escAttr(folderPath)}" data-stop title="Rename" aria-label="Rename">${icon('edit-2', '', `width:12px;height:12px`)}</button>`;
    const deleteBtn     = isRoot ? '' : `<button class="btn-icon" data-action="deleteFolder" data-arg="${escAttr(folderPath)}" data-stop style="color:#ef4444" title="Delete" aria-label="Delete">${icon('trash-2', '', `width:12px;height:12px`)}</button>`;

    header.innerHTML = `
      <div class="folder-name-container">
        ${icon('chevron-right', 'chevron')}
        ${folderIconHTML}
        ${escHtml(folderName)}
      </div>
      <div class="folder-actions">
        <button class="btn-icon" data-action="openAddMenu" data-arg="${escAttr(folderPath)}" data-stop title="Add" aria-label="Add">${icon('plus', '', `width:12px;height:12px`)}</button>
        ${renameBtn}${deleteBtn}
      </div>`;

    const content = document.createElement('div');
    content.className = `folder-content ${isOpen ? 'open' : ''}`;

    header.onclick = e => {
      if (e.target.closest('.folder-actions')) return;
      const willOpen = !header.classList.contains('open');
      S.folderStates[folderPath] = willOpen;
      header.classList.toggle('open', willOpen);
      content.classList.toggle('open', willOpen);
      if (!isRepo) {
        const iconEl = header.querySelector('.icon-folder');
        if (iconEl) iconEl.outerHTML = icon(willOpen ? 'folder-open' : 'folder', 'icon-folder');
      }
    };

    _renderTree(childNode, content, depth + 1, folderPath);
    folderDiv.appendChild(header);
    folderDiv.appendChild(content);
    container.appendChild(folderDiv);
  });

  // Files
  node.files.sort((a, b) => a.name.localeCompare(b.name)).forEach(file => {
    const div = document.createElement('div');
    div.className = `tab ${file.path === S.activeFile ? 'active' : ''}`;
    div.style.paddingLeft = `${15 + depth * 15}px`;
    div.setAttribute('data-path', file.path);
    div.draggable = true;
    div.onclick = async e => { if (!e.target.closest('.btn-icon')) await switchFile(file.path); };

    const ext = file.path.split('.').pop().toLowerCase();
    let iconName = 'file', iconColor = '#7b8ea5';
    if (ext === 'html')              { iconName = 'file-code-2';  iconColor = '#e34c26'; }
    else if (ext === 'css')          { iconName = 'file-code';    iconColor = '#264de4'; }
    else if (['js','jsx'].includes(ext)) { iconName = 'file-json';    iconColor = ext === 'jsx' ? '#61dafb' : '#f7df1e'; }
    else if (ext === 'py')           { iconName = 'file-code';    iconColor = '#3b82f6'; }
    else if (ext === 'json')         { iconName = 'file-json-2';  iconColor = '#f7df1e'; }
    else if (['md','txt'].includes(ext)) { iconName = 'file-text'; iconColor = '#94a3b8'; }
    else if (ext === 'sep')          { iconName = 'file-key-2';   iconColor = '#00e5ff'; }
    else if (ext === 'enc')          { iconName = 'file-lock-2';  iconColor = '#f43f5e'; }
    else if (ext === 'pdf')          { iconName = 'file-text';    iconColor = '#ef4444'; }
    else if (['png','jpg','jpeg','gif','webp','svg'].includes(ext)) { iconName = 'file-image'; iconColor = '#10b981'; }
    else if (['mp3','wav','ogg'].includes(ext)) { iconName = 'file-audio'; iconColor = '#8b5cf6'; }
    else if (['mp4','webm'].includes(ext))      { iconName = 'file-video'; iconColor = '#f43f5e'; }

    const isMod  = S.fileSystem[file.path]?.modified;
    const modDot = isMod ? `<span class="mod-dot" style="color:var(--accent);font-weight:bold"> •</span>` : '';

    div.innerHTML = `
      <div class="tab-name">
        ${icon(iconName, '', `color:${iconColor};width:14px;height:14px`)}
        ${escHtml(file.name)}${modDot}
      </div>
      <div class="tab-actions">
        <button class="btn-icon" data-action="renameFile" data-arg="${escAttr(file.path)}" data-stop title="Rename" aria-label="Rename">${icon('edit-2', '', `width:12px;height:12px`)}</button>
        <button class="btn-icon" data-action="deleteFile" data-arg="${escAttr(file.path)}" data-stop style="color:#ef4444" title="Delete" aria-label="Delete">${icon('trash-2', '', `width:12px;height:12px`)}</button>
      </div>`;
    container.appendChild(div);
  });
}

// ─── Add / Save menus ─────────────────────────────────────────────────────────
export function openAddMenu(folderPath = '') {
  S.targetFolderForAdd = folderPath;
  const modal = document.getElementById('modal-overlay');
  const title = document.getElementById('modal-title');
  const urlOpt = document.getElementById('import-url-option');
  if (title) title.innerText = folderPath ? `Add to ${folderPath.split('/').pop()}` : 'Add File or Asset';
  if (urlOpt) urlOpt.style.display = 'flex';
  if (modal) { modal.classList.add('open'); modal.style.display = 'flex'; }
}

export function closeAddMenu() {
  const modal = document.getElementById('modal-overlay');
  if (modal) { modal.classList.remove('open'); setTimeout(() => (modal.style.display = 'none'), 200); }
}

export function openSaveMenu()  {
  const m = document.getElementById('save-modal-overlay');
  if (m) { m.classList.add('open'); m.style.display = 'flex'; }
}
export function closeSaveMenu() {
  const m = document.getElementById('save-modal-overlay');
  if (m) { m.classList.remove('open'); setTimeout(() => (m.style.display = 'none'), 200); }
}

export function uploadToCurrentFolder() {
  if (S.activeFile) {
    const parts = S.activeFile.split('/');
    parts.pop();
    S.targetFolderForAdd = parts.join('/');
  } else { S.targetFolderForAdd = ''; }
  document.getElementById('file-upload')?.click();
}

// ─── Settings sidebar ─────────────────────────────────────────────────────────
export function toggleSettings() {
  document.getElementById('settings-sidebar')?.classList.toggle('open');
}

// ─── Auto-run (Settings toggle) ───────────────────────────────────────────────
export function toggleRememberSecrets(on) { setRemember(!!on); }

export function toggleAutoRun(enabled) {
  S.autoRun = enabled;
  localStorage.setItem('deepBlue_autorun', enabled ? '1' : '0');
}

// ─── Binary-overlay Google Workspace actions ─────────────────────────────────
// Which Google app can open/convert a given binary file, by extension —
// shown as an "Edit in <App>" button on the binary-file overlay instead of
// as static links in Settings, so it only ever appears where it's relevant.
const WORKSPACE_EXT_MAP = {
  png: 'photos', jpg: 'photos', jpeg: 'photos', gif: 'photos', webp: 'photos',
  pdf: 'docs', doc: 'docs', docx: 'docs',
  csv: 'sheets', tsv: 'sheets', xls: 'sheets', xlsx: 'sheets',
  ppt: 'slides', pptx: 'slides',
};
const WORKSPACE_LABEL = { photos: 'Photos', docs: 'Docs', sheets: 'Sheets', slides: 'Slides' };

/** Renders (or hides) the "Edit in <App>" button for the binary file currently shown. */
export function renderWorkspaceActions(filePath) {
  const ctr = document.getElementById('binary-workspace-actions');
  if (!ctr) return;
  ctr.innerHTML = '';

  const ext = filePath ? filePath.split('.').pop().toLowerCase() : null;
  const app = ext ? WORKSPACE_EXT_MAP[ext] : null;
  if (!app) { ctr.style.display = 'none'; return; }

  const btn = document.createElement('button');
  btn.className = 'btn btn-secondary';
  btn.innerHTML = `<img src="/Projects/icons/Google_${WORKSPACE_LABEL[app]}.svg" style="width:14px;height:14px;margin-right:6px;vertical-align:-2px;" alt="">Edit in ${WORKSPACE_LABEL[app]}`;
  btn.onclick = () => _handleWorkspaceClick(filePath, app, btn);
  ctr.appendChild(btn);
  ctr.style.display = 'flex';
}

async function _handleWorkspaceClick(filePath, app, btn) {
  if (!isGdriveConnected()) {
    const ok = await customConfirm(
      `Editing in ${WORKSPACE_LABEL[app]} requires a Google Drive connection. Connect now?`,
      'Google Drive Required'
    );
    if (ok) toggleGdriveAuth(); // full-page OAuth redirect — re-click the button once you're back
    return;
  }

  const original = btn.innerHTML;
  btn.disabled = true;
  btn.innerText = 'Uploading…';
  try {
    const result = await openFileInWorkspace(filePath, app, S.fileSystem);
    if (result?.reason === 'unsupported-content') {
      await customAlert('This file type can\u2019t be uploaded to Drive from here yet.', 'Not Supported');
    }
  } catch (e) {
    await customAlert('Upload to Google Drive failed: ' + e.message, 'Error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = original;
  }
}

// ─── Drag & drop ──────────────────────────────────────────────────────────────
export function initDragDrop() {
  const overlay = document.getElementById('drag-overlay');
  if (!overlay) return;
  let counter = 0;
  // Only drags that carry files from the computer show the "Drop files to import" overlay; moving a tab or a
  // tree row inside the IDE is handled by dnd.js.
  const fromOutside = e => e.dataTransfer?.types?.includes('Files');
  window.addEventListener('dragenter',  e => { if (!fromOutside(e)) return; e.preventDefault(); counter++;  overlay.classList.add('active'); });
  window.addEventListener('dragleave',  e => { if (!fromOutside(e)) return; e.preventDefault(); counter--;  if (counter <= 0) { counter = 0; overlay.classList.remove('active'); } });
  window.addEventListener('dragover',   e => { if (fromOutside(e)) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!fromOutside(e)) return;
    e.preventDefault(); counter = 0; overlay.classList.remove('active');
    S._callbacks.handleDroppedFiles?.(e.dataTransfer.files);
  });
}

// ─── Console input ────────────────────────────────────────────────────────────
/**
 * Routes a typed command to whichever console tab is currently active:
 *  - "system"   → evaluated against the IDE's own global scope (indirect
 *                 eval), so `deepBlue.*`, `IDE.*`, `console.hack()`, etc. are
 *                 all reachable directly from the console input.
 *  - file tab   → evaluated inside that preview tab's live iframe, as before.
 */
export function initConsoleInput() {
  const input = document.getElementById('console-input');
  if (!input) return;
  input.addEventListener('keydown', async e => {
    if (e.key !== 'Enter') return;
    const cmd = input.value;
    if (!cmd) return;
    const target = S.activeConsoleTab || 'system';
    S._callbacks.logToConsole?.('input', cmd, target);
    input.value = '';

    if (target === 'system') {
      try {
        const result = (0, eval)(cmd); // indirect eval → runs in global/module scope
        if (result instanceof Promise) {
          result.then(v => { if (v !== undefined) S._callbacks.logToConsole?.('log', _fmtResult(v), 'system'); })
                .catch(err => S._callbacks.logToConsole?.('error', String(err), 'system'));
        } else if (result !== undefined) {
          S._callbacks.logToConsole?.('log', _fmtResult(result), 'system');
        }
      } catch (err) { S._callbacks.logToConsole?.('error', err.toString(), 'system'); }
      return;
    }

    const iframe = document.getElementById(`iframe-${target}`);
    if (iframe?.contentWindow) evalInFrame(iframe, cmd, target);   // runs inside the sandbox; the result comes back by postMessage
    else S._callbacks.logToConsole?.('warn', 'No active web preview.', target);
  });
}

function _fmtResult(v) {
  if (v === null) return 'null';
  if (typeof v === 'object') { try { return JSON.stringify(v, null, 2); } catch { return String(v); } }
  return String(v);
}

// ─── Fullscreen ───────────────────────────────────────────────────────────────
export function toggleFullscreen() {
  const container = document.getElementById('output-container');
  const btn       = document.getElementById('fullscreen-btn');
  if (!container || !btn) return;
  container.classList.toggle('expanded');
  const isExpanded = container.classList.contains('expanded');
  btn.innerHTML = isExpanded
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 15 6 6m-6-6v4.8m0-4.8h4.8"/><path d="M9 19.8V15m0 0H4.2M9 15l-6 6"/><path d="M15 4.2V9m0 0h4.8M15 9l6-6"/><path d="M9 4.2V9m0 0H4.2M9 9 3 3"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m15 15 6 6"/><path d="m15 9 6-6"/><path d="M21 16v5h-5"/><path d="M21 8V3h-5"/><path d="M3 16v5h5"/><path d="m3 21 6-6"/><path d="M3 8V3h5"/><path d="M9 9 3 3"/></svg>`;
  btn.title = isExpanded ? 'Exit Fullscreen (Esc)' : 'Fullscreen (Esc to exit)';
}

// ─── Panel resizers ───────────────────────────────────────────────────────────
export function initResizers() {
  const resizerLeft  = document.getElementById('resizer-left');
  const resizerRight = document.getElementById('resizer-right');
  const sidebar      = document.getElementById('sidebar-panel');
  const output       = document.getElementById('output-container');
  const container    = document.getElementById('main-container');
  const cmEditor     = () => S.cmEditor;
  if (!resizerLeft || !resizerRight || !sidebar || !output || !container) return;

  let isResizing = false, currentResizer = null;

  const onDown = (e, r) => {
    isResizing = true; currentResizer = r; r.classList.add('resizing');
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
    document.querySelectorAll('iframe').forEach(f => (f.style.pointerEvents = 'none'));
    if (r === resizerRight) { const w = output.getBoundingClientRect().width; output.style.flex = 'none'; output.style.width = w + 'px'; }
  };
  const onMove = e => {
    if (!isResizing) return;
    const cr = container.getBoundingClientRect();
    if (currentResizer === resizerLeft) {
      let w = e.clientX - cr.left;
      if (w < 150) w = 150; if (w > cr.width * 0.4) w = cr.width * 0.4;
      sidebar.style.width = w + 'px';
    } else if (currentResizer === resizerRight) {
      let w = cr.right - e.clientX;
      if (w < 200) w = 200; if (w > cr.width * 0.5) w = cr.width * 0.5;
      output.style.width = w + 'px';
    }
    cmEditor()?.refresh();
  };
  const onUp = () => {
    if (!isResizing) return;
    isResizing = false; currentResizer?.classList.remove('resizing'); currentResizer = null;
    document.body.style.cursor = ''; document.body.style.userSelect = '';
    document.querySelectorAll('iframe').forEach(f => (f.style.pointerEvents = ''));
    cmEditor()?.refresh();
  };

  resizerLeft.addEventListener('mousedown',  e => onDown(e, resizerLeft));
  resizerRight.addEventListener('mousedown', e => onDown(e, resizerRight));
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup',   onUp);
}

export function initAIResizer() {
  const r  = document.getElementById('ai-resizer');
  const ai = document.getElementById('ai-sidebar');
  if (!r || !ai) return;
  let active = false;
  r.addEventListener('mousedown', () => { active = true; document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none'; document.querySelectorAll('iframe').forEach(f => (f.style.pointerEvents = 'none')); });
  document.addEventListener('mousemove', e => { if (!active) return; let w = window.innerWidth - e.clientX; if (w < 250) w = 250; if (w > window.innerWidth * 0.8) w = window.innerWidth * 0.8; ai.style.width = w + 'px'; });
  document.addEventListener('mouseup',   () => { if (!active) return; active = false; document.body.style.cursor = ''; document.body.style.userSelect = ''; document.querySelectorAll('iframe').forEach(f => (f.style.pointerEvents = '')); });
}

