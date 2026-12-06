/**
 * console.js — the console panel under the preview: one tab per open preview plus "System",
 * output formatting (including console.table) and the System tab's input bridge.
 */
import { S } from './state.js';
import { escAttr, escHtml } from './actions.js';
import { activateTab, closePreviewTab } from './preview-tabs.js';

// ─── Console panel (tabs: System + one per open preview tab) ─────────────────
function _findConsoleTab(id) {
  return document.querySelector(`#console-tabs .console-tab[data-console-tab="${id}"]`);
}
export function _findConsolePanel(id) {
  return document.querySelector(`#console-panels .console-panel[data-console-tab="${id}"]`);
}

export function createConsoleTab(id) {
  const tabsCtr   = document.getElementById('console-tabs');
  const panelsCtr = document.getElementById('console-panels');
  if (!tabsCtr || !panelsCtr || _findConsoleTab(id)) return;

  const label = id.split('/').pop();
  const tabEl = document.createElement('div');
  tabEl.className = 'console-tab';
  tabEl.dataset.consoleTab = id;
  tabEl.innerHTML = `<span class="console-tab-title" title="${escAttr(id)}">&lrm;${escHtml(label)}</span><span class="console-tab-close" title="Close">✕</span>`;
  tabEl.querySelector('.console-tab-close').onclick = e => { e.stopPropagation(); closePreviewTab(id); };
  tabEl.onclick = () => activateTab(id);
  tabsCtr.appendChild(tabEl);

  const panelEl = document.createElement('div');
  panelEl.className = 'console-panel';
  panelEl.dataset.consoleTab = id;
  panelEl.innerHTML = '<div class="console-log-container"></div>';
  panelsCtr.appendChild(panelEl);
}

export function activateConsoleTab(id) {
  S.activeConsoleTab = id;
  document.querySelectorAll('#console-tabs .console-tab')
    .forEach(t => t.classList.toggle('active', t.dataset.consoleTab === id));
  document.querySelectorAll('#console-panels .console-panel')
    .forEach(p => p.classList.toggle('active', p.dataset.consoleTab === id));
}

export function closeConsoleTab(id) {
  if (id === 'system') return; // permanent tab, never closed
  _findConsoleTab(id)?.remove();
  _findConsolePanel(id)?.remove();
  if (S.activeConsoleTab === id) activateConsoleTab('system');
}

// ─── Console logging ──────────────────────────────────────────────────────────
export function logToConsole(level, msg, tabId = 'system') {
  const panel = _findConsolePanel(tabId) || _findConsolePanel('system');
  const container = panel?.querySelector('.console-log-container');
  if (!container) return;
  const e = document.createElement('div');
  e.className = `console-entry ${level}`;
  e.innerText = msg;
  container.appendChild(e);
  container.scrollTop = container.scrollHeight;
}

/** Renders a console.table()-style grid into the given console tab. */
export function logTableToConsole(data, columns, tabId = 'system') {
  const panel = _findConsolePanel(tabId) || _findConsolePanel('system');
  const container = panel?.querySelector('.console-log-container');
  if (!container) return;
  const entry = document.createElement('div');
  entry.className = 'console-entry table';
  entry.appendChild(_buildTableElement(data, columns));
  container.appendChild(entry);
  container.scrollTop = container.scrollHeight;
}

function _buildTableElement(data, columns) {
  const wrapper = document.createElement('div');
  wrapper.className = 'console-table-wrapper';

  if (data === null || typeof data !== 'object') {
    wrapper.innerText = String(data);
    return wrapper;
  }

  const rows = Array.isArray(data)
    ? data.map((v, i) => ({ idx: String(i), value: v }))
    : Object.entries(data).map(([k, v]) => ({ idx: k, value: v }));

  let cols = columns;
  if (!cols) {
    const colSet = new Set();
    rows.forEach(r => {
      if (r.value && typeof r.value === 'object' && !Array.isArray(r.value)) {
        Object.keys(r.value).forEach(k => colSet.add(k));
      } else {
        colSet.add('Values');
      }
    });
    cols = Array.from(colSet);
  }

  const table = document.createElement('table');
  table.className = 'console-table';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  headRow.appendChild(_th('(index)'));
  cols.forEach(c => headRow.appendChild(_th(c)));
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  rows.forEach(r => {
    const tr = document.createElement('tr');
    tr.appendChild(_td(r.idx));
    cols.forEach(c => {
      let cell = '';
      if (r.value && typeof r.value === 'object' && !Array.isArray(r.value)) {
        if (c in r.value) cell = _cellFmt(r.value[c]);
      } else if (c === 'Values') {
        cell = _cellFmt(r.value);
      }
      tr.appendChild(_td(cell));
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrapper.appendChild(table);
  return wrapper;
}
function _th(text) { const th = document.createElement('th'); th.innerText = text; return th; }
function _td(text) { const td = document.createElement('td'); td.innerText = text; return td; }
function _cellFmt(v) {
  if (v === null) return 'null';
  if (v === undefined) return '';
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
}

/**
 * Mirrors the top-level (IDE's own) console.* calls into the System console
 * tab, so the System tab "works on the IDE itself" — any internal log,
 * warning, error, or console.table() call made by DeepBlue's own code (or
 * typed into the System console input) shows up here, in addition to
 * whatever the real browser DevTools console shows.
 */
export function installSystemConsoleBridge() {
  const fmt = x => {
    if (typeof x === 'object' && x !== null) { try { return JSON.stringify(x, null, 2); } catch { return String(x); } }
    return String(x);
  };

  ['log', 'warn', 'error', 'info', 'debug'].forEach(level => {
    const orig = console[level];
    if (typeof orig !== 'function') return; // Skip if console method doesn't exist
    
    console[level] = function (...args) {
      try { orig.apply(console, args); } catch (e) { /* silently fail if console unavailable */ }
      try { logToConsole(level, args.map(fmt).join(' '), 'system'); } catch {}
    };
  });

  const origTable = console.table;
  if (typeof origTable === 'function') {
    console.table = function (data, columns) {
      try { origTable.call(console, data, columns); } catch {} 
      try { logTableToConsole(data, columns, 'system'); } catch {}
    };
  }

  window.addEventListener('error', e => {
    logToConsole('error', `IDE Error: ${e.message} (${e.filename}:${e.lineno})`, 'system');
  });
  window.addEventListener('unhandledrejection', e => {
    logToConsole('error', `IDE Unhandled Promise: ${e.reason}`, 'system');
  });
}
