/**
 * main.js — DeepBlue IDE entry point.
 * Imports all modules, wires S._callbacks, runs the init sequence,
 * and exposes legacy globals for inline onclick handlers.
 */

import { S }                                                                       from './state.js';
import { customAlert, customConfirm }                                              from './dialogs.js';
import { initCodeMirror, switchFile, syncDocsToContent, renderEditorTabs,
         closeEditorTab, formatCurrentFile, clearModifiedFlags }                   from './editor.js';
import { initAutoSave, saveProject, createNewFile, createNewFolder, renameFile,
         deleteFile, renameFolder, deleteFolder, processUpload,
         processFolderUpload, handleDroppedFiles }                                 from './fs.js';
import { runCode, runWeb, setExecLoading, logToConsole,
         logTableToConsole, installSystemConsoleBridge, activateConsoleTab,
         createTab, closePreviewTab, setPresetSize, updateZoom,
         resolveVirtualPath, openPreviewInNewTab, autoRunActiveFile }       from './preview.js';
import { isPreviewWindow, handleEvalResult } from './sandbox.js';
import { clearProject } from './storage.js';
import { registerActions, initActions } from './actions.js';
import { initAIPanel, toggleAI } from './ai.js';
import { isRemembering } from './secrets.js';
import { getPythonMode, setPythonMode } from './python.js';
import { renderSidebar, openAddMenu, closeAddMenu, uploadToCurrentFolder,
         initDragDrop, initConsoleInput, toggleFullscreen, initResizers,
         initAIResizer,
         toggleSettings, toggleAutoRun, toggleRememberSecrets, renderWorkspaceActions }            from './ui.js';
import { confirmGithubAuth, openGithubAuth, fetchWithProgress,
         handleGithubImport, openGithubCommitModal, signOutGithub,
         closeCommitModal, executeGithubCommit }                                   from './github.js';
import { shareProject }                                                            from './share.js';
import { loadCryptoLib, openCryptoModalAsync, closeCryptoModal, executeCrypto }    from './crypto.js';
import { getFileParam, getActionParam, getCollabParam, getSafePreviewParams,
         consumeActionParam, consumeCollabParam }                                  from './routing.js';
import { toggleSearch, findNext, findPrev, replaceOne, replaceAll }                from './search.js';
import defaultTour                                                                 from './tour.js';
import { toggleGdriveAuth, saveCurrentFileToGoogleDrive, isGdriveConnected,
         gdriveSignOut, setDrivePickedHandler, openDrivePicker, _updateGdriveBtn } from './gdrive.js';
import { setPanel, initMobileGestures, showPreviewOnMobile }                      from './mobile.js';
import { startCollabSession, joinCollabSessionPrompt, joinCollabSession,
         leaveCollabSession, copyCollabInviteLink, getCollabBinding,
         isCollabActive }                                                          from './collab.js';

// ─── System console bridge ─────────────────────────────────────────────────────
// Installed immediately (module scope) so the System console tab captures
// every console.log/warn/error/table call made by the IDE's own code from
// the very first paint, not just after the 'load' event.
installSystemConsoleBridge();

// ─── Wire cross-module callbacks (breaks circular deps) ───────────────────────
let _autoRunTimer = null;
S._callbacks = {
  renderSidebar,
  fetchWithProgress,
  loadCryptoLib,
  openCryptoModalAsync,
  toggleSearch,
  closeAddMenu,
  switchFile,
  logToConsole,
  setExecLoading,
  handleDroppedFiles,
  renderWorkspaceActions,
  // js/collab.js implements this; js/editor.js calls it (via S._callbacks,
  // not a direct import) every time a file is opened, to find out whether
  // it should be bound into an active collaboration session instead of
  // edited as a plain local document. See editor.js's switchFile() and
  // refreshActiveFileForCollab() for where this gets used.
  getCollabBinding,
  // Debounced here (not inside autoRunActiveFile itself) so the function in
  // preview.js stays a plain, reusable "refresh now" call — main.js, as the
  // wiring hub, owns deciding how often that's allowed to fire while typing.
  autoRun: () => {
    clearTimeout(_autoRunTimer);
    _autoRunTimer = setTimeout(() => autoRunActiveFile(), 500);
  },
};

// ─── IDE easter eggs ──────────────────────────────────────────────────────────
console.hack = async function() {
  try {
    const d = await (await fetch('https://get.geojs.io/v1/ip/geo.json')).json();
    console.log('IP Address to hack: ' + d.ip);
    console.log("(It's yours tho 😏)");
  } catch {
    console.log("Sorry, you can't hack us,");
    console.warn('(But WE can hack you 😏)');
  }
};
console.destroy = async function(target) {
  console.log('Acquiring target coordinates…');
  try {
    const d = await (await fetch('https://get.geojs.io/v1/ip/geo.json')).json();
    console.warn('Target locked: ' + d.ip);
    console.error(`Airstriking ${d.city||'Your'}, ${d.region||'City'} instead of ${target} 🚀💥`);
  } catch { console.error('Satellite uplink failed. Airstrike aborted.'); }
};

// ─── window.deepBlue — IDE debug / scripting API ──────────────────────────────
// Reachable both from the browser DevTools console and from the System tab
// of DeepBlue's own console panel (its input box runs indirect eval() against
// this same global scope).
window.deepBlue = {
  /** Wipes local autosave state and reloads with the default project. */
  init: async () => {
    if (!await customConfirm('Reset IDE? All current files will be replaced with defaults.', 'System Reset')) return;
    S.unsavedChanges = false;   // so the pagehide autosave does not write the old project back
    await clearProject();
    console.log('IDE Initialized. Reloading…');
    location.reload();
  },

  // ── Direct virtual-FS operations (no confirm dialogs — for scripting) ──────

  /** deepBlue.del("DeepBlue/old.js") — deletes a file by full virtual path. */
  del(path) {
    if (!S.fileSystem[path]) { console.warn(`deepBlue.del: '${path}' not found.`); return false; }
    delete S.fileSystem[path];
    S.deletedFiles.push(path);
    if (S.editorDocs[path]) delete S.editorDocs[path];
    const idx = S.openEditorTabs.indexOf(path);
    if (idx > -1) S.openEditorTabs.splice(idx, 1);
    if (S.activeFile === path) S.activeFile = null;
    renderSidebar();
    renderEditorTabs();
    S.unsavedChanges = true;
    console.log(`Deleted '${path}'.`);
    return true;
  },

  /** deepBlue.create("DeepBlue/new.js", "// optional initial content") */
  create(path, content = '') {
    if (S.fileSystem[path]) { console.warn(`deepBlue.create: '${path}' already exists.`); return false; }
    const ext = path.split('.').pop().toLowerCase();
    let type = 'text';
    if (ext === 'html') type = 'html';
    else if (ext === 'css') type = 'css';
    else if (['js','jsx'].includes(ext)) type = 'js';
    S.fileSystem[path] = { type, content, modified: true };
    renderSidebar();
    S.unsavedChanges = true;
    console.log(`Created '${path}'.`);
    return true;
  },

  /** deepBlue.rename("DeepBlue/old.js", "DeepBlue/new.js") — full path → full path. */
  rename(from, to) {
    if (!S.fileSystem[from]) { console.warn(`deepBlue.rename: '${from}' not found.`); return false; }
    if (S.fileSystem[to])    { console.warn(`deepBlue.rename: '${to}' already exists.`); return false; }
    S.fileSystem[to] = { ...S.fileSystem[from], modified: true };
    delete S.fileSystem[from];
    S.deletedFiles.push(from);
    if (S.editorDocs[from]) { S.editorDocs[to] = S.editorDocs[from]; delete S.editorDocs[from]; }
    const idx = S.openEditorTabs.indexOf(from);
    if (idx > -1) S.openEditorTabs[idx] = to;
    if (S.activeFile === from) S.activeFile = to;
    renderSidebar();
    renderEditorTabs();
    S.unsavedChanges = true;
    console.log(`Renamed '${from}' → '${to}'.`);
    return true;
  },

  /**
   * deepBlue.move("DeepBlue/script.js", "DeepBlue/utils")
   * If `to` looks like a folder (no file extension on its last segment, or
   * it's a known explicit folder), the file is moved INTO that folder under
   * its original name. Otherwise `to` is treated as an exact destination
   * path, identical to deepBlue.rename().
   */
  move(from, to) {
    if (!S.fileSystem[from]) { console.warn(`deepBlue.move: '${from}' not found.`); return false; }
    const baseName       = from.split('/').pop();
    const lastSeg         = to.split('/').pop();
    const looksLikeFolder = !lastSeg.includes('.') || S.explicitFolders.includes(to);
    const destPath        = looksLikeFolder ? `${to.replace(/\/$/, '')}/${baseName}` : to;
    return window.deepBlue.rename(from, destPath);
  },

  // ── Easter eggs (aliases for console.hack / console.destroy) ───────────────
  hack:    async ()       => { await console.hack(); },
  destroy: async (target) => { await console.destroy(target); },
};

// ─── Main init ────────────────────────────────────────────────────────────────
window.addEventListener('load', async () => {

  // 1. CodeMirror
  const editorEl = document.getElementById('code-editor');
  if (editorEl) initCodeMirror(editorEl);

  // 2. Persist state (localStorage auto-save)
  await initAutoSave();

  // 3. UI wiring
  initDragDrop();
  initConsoleInput();
  initResizers();
  initAIResizer();
  initAIPanel();

  // 3b. The System console tab is static markup (always present), so it
  // needs its click handler wired manually — dynamic file tabs get theirs
  // from createConsoleTab() in preview.js.
  document.querySelector('#console-tabs .console-tab[data-console-tab="system"]')
    ?.addEventListener('click', () => activateConsoleTab('system'));

  // 3c. Mobile swipe carousel (Files | Editor | Preview) + Console drawer.
  // No-op on desktop — gated behind the same breakpoint as the CSS.
  initMobileGestures();

  // 3d. Auto-run toggle (Settings) reflects whatever was persisted.
  const pyMode = document.getElementById('python-mode');
  if (pyMode) { pyMode.value = getPythonMode(); pyMode.addEventListener('change', () => setPythonMode(pyMode.value)); }
  const rememberToggle = document.getElementById('remember-toggle');
  if (rememberToggle) rememberToggle.checked = isRemembering();
  const autoRunToggle = document.getElementById('autorun-toggle');
  if (autoRunToggle) autoRunToggle.checked = S.autoRun;

  // 4. Header dropdown menus (Drive / GitHub / Collaborate) — wired once,
  // content refreshed on open
  document.getElementById('drive-btn') ?.addEventListener('click', e => { e.stopPropagation(); toggleHeaderDropdown('drive-menu', 'drive-btn'); });
  document.getElementById('github-btn')?.addEventListener('click', e => { e.stopPropagation(); toggleHeaderDropdown('github-menu', 'github-btn'); });
  document.getElementById('collab-btn')?.addEventListener('click', e => { e.stopPropagation(); toggleHeaderDropdown('collab-menu', 'collab-btn'); });
  document.addEventListener('click', e => { if (!e.target.closest('.hdr-dropdown')) _closeAllHeaderDropdowns(); });

  // 4b. Google Drive: just register the file-picked callback — this does NOT
  // load any script or touch the network/DOM. The Drive Picker itself (and
  // its CDN script) are created lazily inside openDrivePicker(), only when
  // the person clicks "Load File from Drive". This is what fixes the old
  // bug where the sign-in screen could pop open right after page load.
  _updateGdriveBtn();
  setDrivePickedHandler(async (fileId, fileName, content) => {
    const path = S.targetFolderForAdd ? `${S.targetFolderForAdd}/${fileName}` : `DeepBlue/${fileName}`;
    const ext  = fileName.split('.').pop().toLowerCase();
    let type = 'text';
    if (ext === 'html') type = 'html';
    else if (ext === 'css') type = 'css';
    else if (['js','jsx'].includes(ext)) type = 'js';
    S.fileSystem[path] = { type, content, modified: true, driveFileId: fileId };
    renderSidebar();
    S.unsavedChanges = true;
    await switchFile(path);
    logToConsole('log', `Imported '${fileName}' from Google Drive.`, 'system');
  });

  // 5. Context menu
  document.getElementById('ctx-rename')?.addEventListener('click', () => {
    document.getElementById('ctx-menu')?.classList.remove('active');
    if (S.ctxType === 'file') renameFile(S.ctxTarget);
    else renameFolder(S.ctxTarget);
  });
  document.getElementById('ctx-delete')?.addEventListener('click', () => {
    document.getElementById('ctx-menu')?.classList.remove('active');
    if (S.ctxType === 'file') deleteFile(S.ctxTarget);
    else deleteFolder(S.ctxTarget);
  });
  document.getElementById('ctx-encrypt')?.addEventListener('click', async () => {
    document.getElementById('ctx-menu')?.classList.remove('active');
    const res = await openCryptoModalAsync('encrypt', `Encrypt ${S.ctxType}`);
    if (res) executeCrypto('encrypt', S.ctxTarget, S.ctxType, res.password, res.strategy, res.keyPath);
  });
  document.getElementById('ctx-decrypt')?.addEventListener('click', async () => {
    document.getElementById('ctx-menu')?.classList.remove('active');
    const defStrat = S.ctxType === 'file' ? (S.fileSystem[S.ctxTarget]?.strategy || 'double_pass') : 'double_pass';
    const res = await openCryptoModalAsync('decrypt', `Decrypt ${S.ctxType}`, defStrat);
    if (res) executeCrypto('decrypt', S.ctxTarget, S.ctxType, res.password, res.strategy, res.keyPath);
  });

  // 6. Global context-menu trigger
  document.addEventListener('contextmenu', e => {
    const tab    = e.target.closest('.tab');
    const folder = e.target.closest('.folder-header');
    if (!tab && !folder) return;
    e.preventDefault();
    S.ctxTarget = (tab || folder).getAttribute('data-path');
    S.ctxType   = tab ? 'file' : 'folder';
    const menu  = document.getElementById('ctx-menu');
    if (!menu) return;
    menu.classList.add('active');
    menu.style.left = e.pageX + 'px';
    menu.style.top  = e.pageY + 'px';
    const isEnc  = S.ctxTarget?.endsWith('.enc');
    const isRoot = S.ctxTarget === 'DeepBlue' || S.importedRepoFolders.includes(S.ctxTarget);
    document.getElementById('ctx-encrypt')?.style.setProperty('display', isEnc   ? 'none' : 'flex');
    document.getElementById('ctx-decrypt')?.style.setProperty('display', isEnc   ? 'flex' : 'none');
    document.getElementById('ctx-rename') ?.style.setProperty('display', isRoot  ? 'none' : 'flex');
    document.getElementById('ctx-delete') ?.style.setProperty('display', isRoot  ? 'none' : 'flex');
    document.querySelector('.ctx-sep')    ?.style.setProperty('display', isRoot  ? 'none' : 'block');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#ctx-menu')) document.getElementById('ctx-menu')?.classList.remove('active');
  });

  // 7. Window events
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.getElementById('output-container')?.classList.contains('expanded')) toggleFullscreen();
    if (document.getElementById('modal-overlay')?.style.display === 'flex')          closeAddMenu();
    if (document.getElementById('commit-modal-overlay')?.style.display === 'flex')   closeCommitModal();
    if (document.getElementById('crypto-modal-overlay')?.style.display === 'flex')   closeCryptoModal();
    document.getElementById('settings-sidebar')?.classList.remove('open');
    _closeAllHeaderDropdowns();
  });
  window.addEventListener('beforeunload', e => { if (S.unsavedChanges) { e.preventDefault(); e.returnValue = ''; } });

  // 8. iframe → IDE message bridge
  window.addEventListener('message', e => {
    if (!isPreviewWindow(e.source)) return;   // only the IDE's own preview iframes may talk to it
    if (handleEvalResult(e.data)) return;
    if (e.data?.type === 'console')        logToConsole(e.data.level, e.data.msg, e.data.tabId);
    if (e.data?.type === 'console-table')  logTableToConsole(e.data.data, e.data.columns, e.data.tabId);
    if (e.data?.type === 'navigate') {
      const [pathPart, queryPart] = e.data.path.split('?');
      const queryParams = queryPart ? '?' + queryPart : '';
      const resolved    = resolveVirtualPath(S.activeFile, pathPart);
      if (S.fileSystem[resolved]) {
        const url = new URL(window.location);
        url.search = queryParams;
        window.history.replaceState(null, '', url);
        switchFile(resolved).then(() => runWeb(resolved, queryParams));
      } else {
        logToConsole('error', '404 — File not found: ' + pathPart + ' (resolved: ' + resolved + ')', 'system');
      }
    }
  });

  // 9. First render
  renderSidebar();

  // 10. URL routing — handle ?file=, ?action=, and ?collab= (Task 4 fix)
  const fileParam   = getFileParam();
  const actionParam = getActionParam();
  const collabParam = getCollabParam();

  if (actionParam === 'github') { consumeActionParam(); confirmGithubAuth(); }
  if (actionParam === 'new')    { consumeActionParam(); window.deepBlue.init(); }
  // Invite-link entry point (js/collab.js's _inviteLink()). Not awaited —
  // joinCollabSession() shows its own confirm/sign-in dialogs and runs fully
  // async, same fire-and-forget treatment as the action-param handlers above.
  if (collabParam) { consumeCollabParam(); joinCollabSession(collabParam); }

  const initialFile = (fileParam && S.fileSystem[fileParam]) ? fileParam : 'DeepBlue/index.html';
  await switchFile(initialFile);
  await runWeb(null, getSafePreviewParams());

  // 11. Tour
  defaultTour.init();

  // 12. Expose globals
  _exposeGlobals();

  // 13. File Handling API setup
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (launchParams) => {
      const { processFileHandleLoad } = await import('./fs.js');
      if (launchParams.files && launchParams.files.length) {
        await processFileHandleLoad(launchParams.files);
      }
    });
  }
});

// ─── Header dropdown menus (Drive / GitHub / Collaborate) ─────────────────────
function _closeAllHeaderDropdowns() {
  document.querySelectorAll('.hdr-menu.open').forEach(m => m.classList.remove('open'));
}

function _refreshDriveMenu() {
  const connected = isGdriveConnected();
  document.getElementById('drive-menu-connect')?.style.setProperty('display', connected ? 'none' : 'flex');
  document.getElementById('drive-menu-save')   ?.style.setProperty('display', connected ? 'flex' : 'none');
  document.getElementById('drive-menu-load')   ?.style.setProperty('display', connected ? 'flex' : 'none');
  document.getElementById('drive-menu-sep')    ?.style.setProperty('display', connected ? 'block' : 'none');
  document.getElementById('drive-menu-signout')?.style.setProperty('display', connected ? 'flex' : 'none');
}

function _refreshGithubMenu() {
  const connected = !!S.githubToken;
  document.getElementById('gh-menu-connect') ?.style.setProperty('display', connected ? 'none' : 'flex');
  document.getElementById('gh-menu-commit')  ?.style.setProperty('display', connected ? 'flex' : 'none');
  document.getElementById('gh-menu-sep')     ?.style.setProperty('display', connected ? 'block' : 'none');
  document.getElementById('gh-menu-signout') ?.style.setProperty('display', connected ? 'flex' : 'none');
}

/**
 * Toggles which of the Start/Join vs. Invite/Leave menu items are visible.
 * The presence list itself + the status line + the header badge are NOT
 * handled here — those are driven live by js/collab.js's own
 * onPresenceChange listener (session.onPresenceChange(_renderCollabUI)),
 * since presence can change at any moment, not just while this dropdown
 * happens to be open. This only toggles the static action items, exactly
 * like _refreshDriveMenu()/_refreshGithubMenu() above.
 */
function _refreshCollabMenu() {
  const active = isCollabActive();
  document.getElementById('collab-menu-start')       ?.style.setProperty('display', active ? 'none'  : 'flex');
  document.getElementById('collab-menu-join')        ?.style.setProperty('display', active ? 'none'  : 'flex');
  document.getElementById('collab-menu-invite')      ?.style.setProperty('display', active ? 'flex'  : 'none');
  document.getElementById('collab-menu-presence-sep')?.style.setProperty('display', active ? 'block' : 'none');
  document.getElementById('collab-menu-leave-sep')   ?.style.setProperty('display', active ? 'block' : 'none');
  document.getElementById('collab-menu-leave')       ?.style.setProperty('display', active ? 'flex'  : 'none');
}

/** Opens one header dropdown (closing any other), positioning + refreshing it first. */
function toggleHeaderDropdown(menuId, btnId) {
  const menu = document.getElementById(menuId);
  const btn  = document.getElementById(btnId);
  if (!menu) return;
  const wasOpen = menu.classList.contains('open');
  _closeAllHeaderDropdowns();
  if (wasOpen) return;

  if (btn) {
    const r = btn.getBoundingClientRect();
    menu.style.top   = `${Math.round(r.bottom + 8)}px`;
    menu.style.left  = 'auto';
    menu.style.right = `${Math.round(window.innerWidth - r.right)}px`;
  }

  if (menuId === 'drive-menu')  _refreshDriveMenu();
  if (menuId === 'github-menu') _refreshGithubMenu();
  if (menuId === 'collab-menu') _refreshCollabMenu();
  menu.classList.add('open');
}

async function gdriveSignOutUI() {
  gdriveSignOut();
  _closeAllHeaderDropdowns();
  logToConsole('log', 'Signed out of Google Drive.', 'system');
}

// ─── Google Drive: save the active file ───────────────────────────────────────
const _TEXT_MIME_BY_EXT = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', jsx: 'text/javascript',
  json: 'application/json', md: 'text/markdown', csv: 'text/csv', xml: 'application/xml',
};

async function saveActiveFileToDrive() {
  if (!S.activeFile) { await customAlert('No active file to save.', 'Google Drive'); return; }
  await syncDocsToContent();
  const fileName = S.activeFile.split('/').pop();
  const content  = S.editorDocs[S.activeFile] ? S.editorDocs[S.activeFile].getValue() : (S.fileSystem[S.activeFile]?.content ?? '');
  const ext      = fileName.split('.').pop().toLowerCase();
  const mimeType = _TEXT_MIME_BY_EXT[ext] || 'text/plain';
  const contentBase64 = btoa(unescape(encodeURIComponent(content)));
  try {
    const result = await saveCurrentFileToGoogleDrive(fileName, contentBase64, mimeType);
    logToConsole('log', `Saved '${fileName}' to Google Drive (id: ${result.id}).`, 'system');
    await customAlert(`Saved to Google Drive!\nFile ID: ${result.id}`, 'Success');
  } catch (e) {
    logToConsole('error', `Google Drive save failed: ${e.message}`, 'system');
    await customAlert('Drive save failed: ' + e.message, 'Error');
  }
}

// ─── Console API and event handlers ───────────────────────────────────────────────────────────────────────
function _exposeGlobals() {
  // window.IDE: kept for scripting from the console (the sidebar no longer needs it)
  window.IDE = {
    openAddMenu,
    closeEditorTab,
    closePreviewTab,
    renameFile,
    deleteFile,
    renameFolder,
    deleteFolder,
    openPreviewInNewTab,
  };

  // Handlers for data-action / data-change / data-input / data-enter attributes (see actions.js).
  registerActions({
    // Add menu
    handleCreateNew:      () => { closeAddMenu(); setTimeout(createNewFile,   250); },
    handleCreateFolder:   () => { closeAddMenu(); setTimeout(createNewFolder, 250); },
    handleUpload:         () => { closeAddMenu(); document.getElementById('file-upload')?.click(); },
    handleFolderUpload:   () => { closeAddMenu(); document.getElementById('folder-upload')?.click(); },
    handleGithubImport:   () => handleGithubImport(),
    closeAddMenu:         () => closeAddMenu(),
    uploadToCurrentFolder: () => uploadToCurrentFolder(),
    openAddMenu:          path => openAddMenu(path),

    // Header controls
    formatCurrentFile:    () => formatCurrentFile(),
    saveProject:          arg => saveProject(arg === 'true'),
    runCode:              async () => { await runCode(); showPreviewOnMobile(); },
    shareProject:         () => shareProject(),
    openPreviewInNewTab:  () => openPreviewInNewTab(),

    // GitHub
    confirmGithubAuth:       () => confirmGithubAuth(),
    openGithubCommitModal:   () => openGithubCommitModal(),
    closeCommitModal:        () => closeCommitModal(),
    executeGithubCommit:     () => executeGithubCommit(),
    signOutGithub:           () => signOutGithub(),

    // Google Drive
    toggleGdriveAuth:        () => toggleGdriveAuth(),
    openDrivePicker:         () => openDrivePicker(),
    saveActiveFileToDrive:   () => saveActiveFileToDrive(),
    gdriveSignOutUI:         () => gdriveSignOutUI(),

    // Collaboration (see js/collab.js)
    startCollabSession:      () => startCollabSession(),
    joinCollabSessionPrompt: () => joinCollabSessionPrompt(),
    copyCollabInviteLink:    () => copyCollabInviteLink(),
    leaveCollabSession:      () => leaveCollabSession(),

    // Menus and panels
    closeHeaderDropdowns:    () => _closeAllHeaderDropdowns(),
    toggleSettings:          () => toggleSettings(),
    toggleAutoRun:           (_, el) => toggleAutoRun(el.checked),
    toggleRememberSecrets:   (_, el) => toggleRememberSecrets(el.checked),
    toggleAI:                () => toggleAI(),
    mobileGoToPanel:         arg => setPanel(Number(arg)),

    // Search
    toggleSearch:  () => toggleSearch(),
    findNext:      () => findNext(),
    findPrev:      () => findPrev(),
    replaceOne:    () => replaceOne(),
    replaceAll:    () => replaceAll(),

    // Preview controls
    setPresetSize:    arg => setPresetSize(arg),
    updateZoom:       (_, el) => updateZoom(el.value),
    toggleFullscreen: () => toggleFullscreen(),

    // File inputs
    processUpload:       (_, __, e) => processUpload(e),
    processFolderUpload: (_, __, e) => processFolderUpload(e),

    // Crypto
    closeCryptoModal: () => closeCryptoModal(),

    // Rows and tabs generated by the sidebar / tab code
    closeEditorTab:  path => closeEditorTab(path),
    closePreviewTab: id   => closePreviewTab(id),
    renameFile:      path => renameFile(path),
    deleteFile:      path => deleteFile(path),
    renameFolder:    path => renameFolder(path),
    deleteFolder:    path => deleteFolder(path),
  });
  initActions();
}
