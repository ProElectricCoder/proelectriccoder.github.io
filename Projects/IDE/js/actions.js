/**
 * actions.js — one delegated event listener replaces every inline onclick="" / onchange="" attribute.
 *
 * In HTML (static or generated) write:
 *     <button data-action="toggleSettings">…</button>
 *     <button data-action="renameFile" data-arg="src/app.js" data-stop>…</button>
 *     <input type="range" data-input="updateZoom">         (also data-change, data-enter)
 *     <button data-action="openDrivePicker" data-close-menus>…</button>
 *
 * Handlers are registered by name with registerActions() and are called as fn(arg, element, event),
 * where arg is the element's data-arg. Because data-arg is a plain attribute (never code), file names
 * with quotes or other odd characters can no longer break or inject into a handler.
 *   data-stop         stops the click reaching parent handlers (e.g. a row's own click)
 *   data-close-menus  closes the open header dropdowns first
 */
const _registry = Object.create(null);

export function registerActions(map) { Object.assign(_registry, map); }

/** Escapes text for use inside a double-quoted HTML attribute. */
export function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Escapes text for use as HTML element content. */
export function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function _run(name, el, e) {
  const fn = _registry[name];
  if (!fn) { console.warn('No handler registered for data-action="' + name + '"'); return; }
  if (el.hasAttribute('data-close-menus')) _registry.closeHeaderDropdowns?.();
  try {
    const r = fn(el.dataset.arg, el, e);
    if (r && typeof r.catch === 'function') r.catch(err => console.error(err));
  } catch (err) { console.error(err); }
}

export function initActions() {
  // Capture phase, so data-stop can keep a click away from the row or tab that contains the button.
  document.addEventListener('click', e => {
    const el = e.target.closest?.('[data-action]');
    if (!el || el.disabled) return;
    if (el.hasAttribute('data-stop')) e.stopPropagation();
    _run(el.dataset.action, el, e);
  }, true);
  document.addEventListener('change', e => { const el = e.target.closest?.('[data-change]'); if (el) _run(el.dataset.change, el, e); });
  document.addEventListener('input',  e => { const el = e.target.closest?.('[data-input]');  if (el) _run(el.dataset.input, el, e); });
  document.addEventListener('keyup',  e => { const el = e.target.closest?.('[data-enter]');  if (el && e.key === 'Enter') _run(el.dataset.enter, el, e); });
}
