/**
 * dialogs.js — Custom dialog system (alert / confirm / prompt)
 * No circular dependencies — imported by any module that needs dialogs.
 */

import { S } from './state.js';

/**
 * Core dialog engine. Returns a Promise resolving with the user's choice.
 * @param {'alert'|'confirm'|'prompt'} type
 * @param {string} title
 * @param {string} msg   (only b/i/u/em/strong/code/br/p/small tags kept; all else escaped)
 * @param {object} opts  { defaultVal, okText, cancelText, extraText, datalistOptions }
 */
/** Dialog messages may use a few simple tags; everything else (and every attribute) is escaped. */
const _SAFE_TAG = /<(\/?)(b|strong|i|em|u|code|br|p|small)\s*\/?>/gi;
function _safeDialogHtml(msg) {
  const keep = [];
  const tokenised = String(msg).replace(_SAFE_TAG, m => { keep.push(m.replace(/\s+/g, '')); return `\u0000${keep.length - 1}\u0000`; });
  const escaped = tokenised.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped.replace(/\u0000(\d+)\u0000/g, (_, i) => keep[+i]);
}
function _escAttrText(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function showCustomDialog(type, title, msg, opts = {}) {
  const {
    defaultVal = '',
    okText = 'OK',
    cancelText = 'Cancel',
    extraText = null,
    datalistOptions = null,
  } = opts;

  return new Promise(resolve => {
    const overlay   = document.getElementById('dialog-overlay');
    const titleEl   = document.getElementById('dialog-title');
    const msgEl     = document.getElementById('dialog-msg');
    const inputEl   = document.getElementById('dialog-input');
    const datalistEl= document.getElementById('dialog-datalist');
    const btnCancel = document.getElementById('dialog-btn-cancel');
    const btnOk     = document.getElementById('dialog-btn-ok');
    const btnExtra  = document.getElementById('dialog-btn-extra');

    titleEl.innerText = title;
    msgEl.innerHTML   = _safeDialogHtml(msg);
    inputEl.value     = defaultVal;
    btnOk.innerText   = okText;
    btnCancel.innerText = cancelText;

    // Datalist
    datalistEl.innerHTML = (datalistOptions || [])
      .map(o => `<option value="${_escAttrText(o)}"></option>`).join('');

    // Extra button
    if (extraText) {
      btnExtra.style.display = 'block';
      btnExtra.innerText = extraText;
    } else {
      btnExtra.style.display = 'none';
    }

    // Show / hide fields per type
    if (type === 'prompt') {
      inputEl.style.display  = 'block';
      btnCancel.style.display= 'block';
    } else if (type === 'confirm') {
      inputEl.style.display  = 'none';
      btnCancel.style.display= 'block';
    } else { // alert
      inputEl.style.display  = 'none';
      btnCancel.style.display= 'none';
    }

    const previouslyFocused = document.activeElement;
    overlay.style.display = 'flex';
    setTimeout(() => {
      overlay.classList.add('open');
      (type === 'prompt' ? inputEl : btnOk).focus();
    }, 10);

    // Keyboard: Escape cancels (or confirms an alert), Tab stays inside the dialog
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); (type === 'alert' ? btnOk : btnCancel).click(); return; }
      if (e.key !== 'Tab') return;
      const items = [inputEl, btnExtra, btnCancel, btnOk].filter(el => el && el.style.display !== 'none' && !el.disabled);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (!items.includes(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    overlay.addEventListener('keydown', onKey);

    const cleanup = () => {
      overlay.removeEventListener('keydown', onKey);
      try { previouslyFocused?.focus?.(); } catch {}
      overlay.classList.remove('open');
      setTimeout(() => (overlay.style.display = 'none'), 200);
      btnOk.onclick      = null;
      btnCancel.onclick  = null;
      if (btnExtra) btnExtra.onclick = null;
      inputEl.onkeydown  = null;
    };

    btnOk.onclick     = () => { cleanup(); resolve(type === 'prompt' ? inputEl.value : true); };
    btnCancel.onclick = () => { cleanup(); resolve(type === 'prompt' ? null : false); };
    if (btnExtra) {
      btnExtra.onclick = () => { cleanup(); resolve('extra'); };
    }

    inputEl.onkeydown = e => {
      if (e.key === 'Enter')  btnOk.click();
      if (e.key === 'Escape') btnCancel.click();
    };
  });
}

export const customAlert   = (msg, title = 'Alert')   => showCustomDialog('alert',   title, msg);
export const customConfirm = (msg, title = 'Confirm') => showCustomDialog('confirm', title, msg);
export const customPrompt  = (msg, defaultVal = '', title = 'Input', options = null) =>
  showCustomDialog('prompt', title, msg, { defaultVal, datalistOptions: options });
