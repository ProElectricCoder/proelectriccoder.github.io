/**
 * preview-tabs.js — preview tabs (create / activate / close), the loading bar, zoom and device sizes.
 */
import { S } from './state.js';
import { escAttr, escHtml } from './actions.js';
import { createConsoleTab, activateConsoleTab, closeConsoleTab } from './console.js';

// ─── Tab management (preview) ─────────────────────────────────────────────────
export function setTabsEmptyState(isEmpty) {
  const controls = document.getElementById('device-controls');
  const tabsCtr  = document.getElementById('preview-tabs');
  if (isEmpty) {
    controls?.classList.add('disabled');
    controls?.setAttribute('title', 'Run a file to enable controls');
    if (tabsCtr) tabsCtr.innerHTML = '<div class="empty-tabs-msg">Execute a file to preview</div>';
  } else {
    controls?.classList.remove('disabled');
    controls?.removeAttribute('title');
    tabsCtr?.querySelector('.empty-tabs-msg')?.remove();
  }
}

export function createTab(id, type) {
  setTabsEmptyState(false);
  if (S.openTabs.includes(id)) { activateTab(id); return; }
  S.openTabs.push(id);

  const tabCtr = document.getElementById('preview-tabs');
  const tabEl  = document.createElement('div');
  tabEl.className = 'preview-tab';
  tabEl.id = `tab-header-${id}`;
  tabEl.onclick = e => { if (!e.target.closest('.tab-close')) activateTab(id); };
  tabEl.innerHTML = `<div class="preview-tab-title" title="${escAttr(id)}">&lrm;${escHtml(id)}</div><div class="tab-close" data-action="closePreviewTab" data-arg="${escAttr(id)}" data-stop>✕</div>`;
  tabCtr?.appendChild(tabEl);

  const contentArea = document.getElementById('content-area');
  const contentEl   = document.createElement('div');
  contentEl.className = 'tab-content';
  contentEl.id = `tab-content-${id}`;
  if (type === 'web') {
    contentEl.className += ' web-mode-container';
    contentEl.innerHTML = `<div class="iframe-wrapper"><iframe id="iframe-${escAttr(id)}" class="responsive"></iframe></div>`;
  }
  contentArea?.appendChild(contentEl);

  // ── Console tab lifecycle: mirror the preview tab 1:1 ──────────────────────
  createConsoleTab(id);
  activateTab(id);

  if (type === 'web') {
    const zs = document.getElementById('zoom-slider');
    const zv = document.getElementById('zoom-val');
    if (zs) zs.value = '1';
    if (zv) zv.innerText = '100%';
    updateZoom(1);
  }
}

export function activateTab(id) {
  S.activeTabId = id;
  document.querySelectorAll('.preview-tab').forEach(t => t.classList.remove('active'));
  document.getElementById(`tab-header-${id}`)?.classList.add('active');
  document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
  document.getElementById(`tab-content-${id}`)?.classList.add('active');
  activateConsoleTab(id);
}

export function closePreviewTab(id) {
  const idx = S.openTabs.indexOf(id);
  if (idx > -1) S.openTabs.splice(idx, 1);
  document.getElementById(`tab-header-${id}`)?.remove();
  document.getElementById(`tab-content-${id}`)?.remove();
  closeConsoleTab(id);
  if (S.activeTabId === id) {
    if (S.openTabs.length) { const nid = S.openTabs[idx - 1] || S.openTabs[0]; activateTab(nid); }
    else {
      S.activeTabId = null;
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      setTabsEmptyState(true);
      activateConsoleTab('system');
    }
  }
}

// ─── Execution loading indicator ──────────────────────────────────────────────
export function setExecLoading(state) {
  const bar = document.getElementById('execution-loading-bar');
  if (bar) bar.style.display = state ? 'block' : 'none';
}

// ─── Zoom / device ────────────────────────────────────────────────────────────
export function updateZoom(value) {
  const iframe = document.getElementById(`iframe-${S.activeTabId}`);
  if (!iframe) return;
  if (S.viewMode === 'responsive') {
    const pct = 100 / value;
    iframe.style.width  = `${pct}%`;
    iframe.style.height = `${pct}%`;
    iframe.style.transform = `scale(${value})`;
  } else {
    iframe.style.transform = `scale(${value})`;
  }
  const zv = document.getElementById('zoom-val');
  if (zv) zv.innerText = Math.round(value * 100) + '%';
}

export function setPresetSize(mode) {
  if (!S.activeTabId) return;
  const iframe = document.getElementById(`iframe-${S.activeTabId}`);
  if (!iframe) return;
  iframe.style.width = iframe.style.height = iframe.style.borderLeft = iframe.style.borderRight = '';
  iframe.classList.remove('responsive', 'fixed');
  if (mode === 'desktop') { S.viewMode = 'responsive'; iframe.classList.add('responsive'); }
  else {
    S.viewMode = mode;
    iframe.classList.add('fixed');
    if (mode === 'tablet') { iframe.style.width = '768px';  iframe.style.height = '1024px'; }
    else if (mode === 'mobile') { iframe.style.width = '375px'; iframe.style.height = '667px'; }
    iframe.style.borderLeft = iframe.style.borderRight = '1px solid #333';
  }
  const zs = document.getElementById('zoom-slider');
  if (zs) updateZoom(parseFloat(zs.value));
  document.querySelectorAll('.device-btn').forEach(b => b.classList.remove('active'));
  if (event?.currentTarget) event.currentTarget.classList.add('active');
}
