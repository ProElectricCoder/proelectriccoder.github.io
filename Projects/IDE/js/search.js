/**
 * search.js — Find & replace for the open file, and search / replace across every file in the project.
 *
 * Options (toggle buttons in the toolbar): match case (Aa), regular expression (.*), whole word (ab).
 * In regex mode the replacement understands $1…$9, $&, $<name> and $$.
 * "All files" lists every match in the project; clicking a result opens the file at that spot.
 * "Replace in all files" is undoable (Alt+Z / the Undo button in the toast).
 *
 * It talks to the real EditorView (S.cmEditor.view, exposed by editor.js's shim) and works on plain text, so it
 * does not depend on the CodeMirror search package.
 */
import { S } from './state.js';
import { switchFile, syncDocsToContent } from './editor.js';
import { withUndo, toast } from './file-ops.js';
import { customConfirm } from './dialogs.js';

const opts = { matchCase: false, regex: false, word: false };
const MAX_DOC_MATCHES = 20000;
const MAX_PROJECT_RESULTS = 2000;

const $ = id => document.getElementById(id);
const _view = () => S.cmEditor?.view || null;

// ─── Query → RegExp ───────────────────────────────────────────────────────────
function _buildRegex(query) {
  if (!query) return null;
  let src = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (opts.word) src = `\\b(?:${src})\\b`;
  try { return new RegExp(src, opts.matchCase ? 'gu' : 'giu'); }
  catch { try { return new RegExp(src, opts.matchCase ? 'g' : 'gi'); } catch { return null; } }
}

/** The regex for the current Find box, marking the box red when the pattern is invalid. */
function _currentRegex() {
  const input = $('search-input');
  const q = input?.value || '';
  const re = _buildRegex(q);
  input?.classList.toggle('invalid', !!q && !re);
  return re;
}

function* _matchesOf(text, re) {
  re.lastIndex = 0;
  let m, n = 0;
  while ((m = re.exec(text)) && n++ < MAX_DOC_MATCHES) {
    if (m[0] === '') { re.lastIndex++; continue; }
    yield m;
  }
}

/** Expands $1, $&, $<name> and $$ for a match (regex mode); literal mode inserts the text as typed. */
function _expand(rep, m) {
  if (!opts.regex) return rep;
  return rep.replace(/\$(\$|&|\d{1,2}|<[^>]+>)/g, (all, t) => {
    if (t === '$') return '$';
    if (t === '&') return m[0];
    if (t[0] === '<') return m.groups?.[t.slice(1, -1)] ?? '';
    const i = Number(t);
    return i < m.length ? (m[i] ?? '') : all;
  });
}

function _replaceIn(text, re, rep) {
  let out = '', last = 0, count = 0;
  for (const m of _matchesOf(text, re)) {
    out += text.slice(last, m.index) + _expand(rep, m);
    last = m.index + m[0].length;
    count++;
  }
  return { text: out + text.slice(last), count };
}

// ─── Toolbar ──────────────────────────────────────────────────────────────────
export function toggleSearch(forceOpen = false) {
  const toolbar = $('search-toolbar');
  const input   = $('search-input');
  if (!toolbar) return;
  if (toolbar.classList.contains('visible') && !forceOpen) {
    toolbar.classList.remove('visible');
    S.cmEditor?.focus();
    return;
  }
  const view = _view();
  if (view) {                                     // start from the selected text, like most editors
    const sel = view.state.selection.main;
    const text = sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to);
    if (text && !text.includes('\n') && input) input.value = text;
  }
  toolbar.classList.add('visible');
  input?.focus();
  input?.select();
  searchUpdate();
}

export function toggleSearchOpt(name) {
  if (!(name in opts)) return;
  opts[name] = !opts[name];
  document.querySelectorAll(`[data-action="toggleSearchOpt"][data-arg="${name}"]`).forEach(b => b.classList.toggle('on', opts[name]));
  searchUpdate();
}

/** Refreshes the match counter (and the red "invalid pattern" state) as the user types. */
export function searchUpdate() {
  const countEl = $('search-count'), view = _view();
  const re = _currentRegex();
  if (!countEl) return;
  if (!re || !view) { countEl.textContent = ''; return; }
  const matches = [...(function* () { for (const m of _matchesOf(view.state.doc.toString(), re)) yield m; })()];
  const sel = view.state.selection.main;
  const idx = matches.findIndex(m => m.index === sel.from && m.index + m[0].length === sel.to);
  countEl.textContent = matches.length ? (idx >= 0 ? `${idx + 1} of ${matches.length}` : String(matches.length)) : '0';
}

function _select(from, to) {
  S.cmEditor?.setSelection(from, to);
  S.cmEditor?.scrollIntoView({ from }, 60);
  searchUpdate();
}

function _allMatches() {
  const view = _view(), re = _currentRegex();
  if (!view || !re) return [];
  return [...(function* () { for (const m of _matchesOf(view.state.doc.toString(), re)) yield { from: m.index, to: m.index + m[0].length, m }; })()];
}

export function findNext() {
  const view = _view();
  const all = _allMatches();
  if (!view || !all.length) { searchUpdate(); return; }
  const pos = view.state.selection.main.to;
  const hit = all.find(x => x.from >= pos) || all[0];
  _select(hit.from, hit.to);
}

export function findPrev() {
  const view = _view();
  const all = _allMatches();
  if (!view || !all.length) { searchUpdate(); return; }
  const pos = view.state.selection.main.from;
  const hit = [...all].reverse().find(x => x.to <= pos) || all[all.length - 1];
  _select(hit.from, hit.to);
}

export function replaceOne() {
  const view = _view();
  const rep = $('replace-input')?.value ?? '';
  const all = _allMatches();
  if (!view || !all.length) return;
  const sel = view.state.selection.main;
  const cur = all.find(x => x.from === sel.from && x.to === sel.to);
  if (cur) view.dispatch({ changes: { from: cur.from, to: cur.to, insert: _expand(rep, cur.m) } });
  findNext();
}

export function replaceAll() {
  const view = _view();
  const rep = $('replace-input')?.value ?? '';
  const all = _allMatches();
  if (!view || !all.length) return;
  view.dispatch({ changes: all.map(x => ({ from: x.from, to: x.to, insert: _expand(rep, x.m) })) });
  searchUpdate();
  toast(`Replaced ${all.length} match${all.length > 1 ? 'es' : ''}`);
}

// ─── Whole-project search ─────────────────────────────────────────────────────
const _searchable = f => f && typeof f.content === 'string' && f.type !== 'enc' && (f.type !== 'asset' || f.subtype === 'svg');

export async function searchProject() {
  const panel = $('search-results');
  const re = _currentRegex();
  if (!panel) return;
  panel.textContent = '';
  if (!re) { panel.classList.remove('visible'); return; }
  await syncDocsToContent();

  let total = 0, files = 0, capped = false, skipped = 0;
  for (const path of Object.keys(S.fileSystem).sort()) {
    const f = S.fileSystem[path];
    if (!_searchable(f)) { if (f?.ghUrl && f.content == null) skipped++; continue; }
    const lines = f.content.split('\n');
    const hits = [];
    lines.forEach((line, i) => { for (const m of _matchesOf(line, re)) hits.push({ line: i, col: m.index, len: m[0].length, text: line }); });
    if (!hits.length) continue;
    files++;
    const head = document.createElement('div');
    head.className = 'sr-file';
    head.textContent = `${path} (${hits.length})`;
    panel.appendChild(head);
    for (const h of hits) {
      if (total >= MAX_PROJECT_RESULTS) { capped = true; break; }
      total++;
      const row = document.createElement('div');
      row.className = 'sr-hit';
      const start = Math.max(0, h.col - 30);
      const num = document.createElement('span'); num.className = 'sr-line'; num.textContent = String(h.line + 1);
      const pre = document.createElement('span'); pre.textContent = (start ? '…' : '') + h.text.slice(start, h.col);
      const mark = document.createElement('mark'); mark.textContent = h.text.slice(h.col, h.col + h.len);
      const post = document.createElement('span'); post.textContent = h.text.slice(h.col + h.len, h.col + h.len + 80);
      row.append(num, pre, mark, post);
      row.addEventListener('click', () => _openHit(path, h));
      panel.appendChild(row);
    }
    if (capped) break;
  }

  const summary = document.createElement('div');
  summary.className = 'sr-summary';
  summary.textContent = total
    ? `${total}${capped ? '+' : ''} match${total > 1 ? 'es' : ''} in ${files} file${files > 1 ? 's' : ''}` + (skipped ? ` · ${skipped} GitHub file${skipped > 1 ? 's' : ''} not opened yet were skipped` : '')
    : 'No matches' + (skipped ? ` (${skipped} GitHub files not opened yet were skipped)` : '');
  panel.prepend(summary);
  panel.classList.add('visible');
}

async function _openHit(path, h) {
  await switchFile(path);
  const view = _view();
  if (!view) return;
  const line = view.state.doc.line(Math.min(h.line + 1, view.state.doc.lines));
  _select(line.from + h.col, line.from + h.col + h.len);
  view.focus();
}

export function closeSearchResults() { $('search-results')?.classList.remove('visible'); }

export async function replaceInProject() {
  const re = _currentRegex();
  const rep = $('replace-input')?.value ?? '';
  if (!re) return;
  await syncDocsToContent();
  const plan = [];
  for (const [path, f] of Object.entries(S.fileSystem)) {
    if (!_searchable(f)) continue;
    const r = _replaceIn(f.content, re, rep);
    if (r.count) plan.push({ path, text: r.text, count: r.count });
  }
  if (!plan.length) { toast('Nothing to replace'); return; }
  const total = plan.reduce((n, p) => n + p.count, 0);
  if (!await customConfirm(`Replace ${total} match${total > 1 ? 'es' : ''} in ${plan.length} file${plan.length > 1 ? 's' : ''}? You can undo this with Alt+Z.`, 'Replace in all files')) return;
  withUndo(`Replaced ${total} match${total > 1 ? 'es' : ''} in ${plan.length} file${plan.length > 1 ? 's' : ''}`, () => {
    for (const p of plan) {
      S.fileSystem[p.path].content = p.text;
      S.fileSystem[p.path].modified = true;
      S.editorDocs[p.path]?.setValue(p.text);
    }
    S.unsavedChanges = true;
    S._callbacks.renderSidebar?.();
  });
  await searchProject();
}
