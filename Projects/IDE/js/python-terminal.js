/**
 * python-terminal.js — the terminal tab used by both Python runners.
 * It is a small trusted page (blob URL) shown in a preview tab; this module drives it.
 */
import { createTab } from './preview.js';

const TERM_HTML = `<!DOCTYPE html><html><head><style>
body{background:#000;color:#e2e8f0;font-family:monospace;padding:1rem;margin:0;height:100vh;box-sizing:border-box;overflow-y:auto;font-size:14px;}
.err{color:#f87171;}#tc{white-space:pre-wrap;word-break:break-all;}#ai{color:#fff;white-space:pre-wrap;}
#cur{display:none;width:6px;height:12px;background:#e2e8f0;vertical-align:bottom;animation:blink 1s step-end infinite;margin-left:1px;}
@keyframes blink{0%,100%{opacity:1}50%{opacity:0}}
#hi{position:absolute;opacity:0;width:1px;height:1px;}
#stop{position:fixed;top:8px;right:12px;display:none;background:#3a1216;color:#ffd6d6;border:1px solid #ff5c6c;border-radius:6px;padding:3px 10px;font:12px monospace;cursor:pointer;}
.note{color:#64748b;margin-top:10px;font-style:italic;}
</style></head><body><button id="stop">■ Stop</button><span id="tc"></span><span id="ai"></span><span id="cur"></span><input id="hi" autocomplete="off" spellcheck="false"></body></html>`;

/** Opens (or reuses) the terminal tab for a file and returns a small API to write to it. */
export async function openTerminal(targetFile) {
  createTab(targetFile, 'web');
  const iframe = document.getElementById(`iframe-${targetFile}`);
  iframe.removeAttribute('srcdoc'); iframe.removeAttribute('sandbox');
  await new Promise(resolve => { iframe.addEventListener('load', resolve, { once: true }); iframe.src = URL.createObjectURL(new Blob([TERM_HTML], { type: 'text/html' })); });
  const doc = iframe.contentDocument;
  const tc = doc.getElementById('tc'), ai = doc.getElementById('ai'), cur = doc.getElementById('cur'), hi = doc.getElementById('hi'), stop = doc.getElementById('stop');
  const scroll = () => { doc.body.scrollTop = doc.body.scrollHeight; };
  let onStop = null, waiting = false;

  hi.addEventListener('input', () => { ai.textContent = hi.value; scroll(); });
  doc.addEventListener('click', () => { if (waiting) hi.focus(); });
  stop.addEventListener('click', () => onStop?.());

  return {
    write(text, isError = false) {
      if (!text) return;
      if (isError) { const s = doc.createElement('span'); s.className = 'err'; s.textContent = text; tc.appendChild(s); }
      else tc.appendChild(doc.createTextNode(text));
      scroll();
    },
    note(text) { const d = doc.createElement('div'); d.className = 'note'; d.textContent = text; tc.appendChild(d); scroll(); },
    /** Shows a cursor and resolves with the line the user types. */
    input() {
      return new Promise(resolve => {
        waiting = true; cur.style.display = 'inline-block'; hi.value = ''; hi.focus();
        hi.onkeydown = e => {
          if (e.key !== 'Enter') return;
          const val = hi.value; hi.value = ''; ai.textContent = ''; cur.style.display = 'none'; hi.onkeydown = null; waiting = false;
          tc.appendChild(doc.createTextNode(val + '\n')); scroll();
          resolve(val);
        };
      });
    },
    /** Shows a Stop button that calls `fn` (used to kill a runaway program). Pass null to hide it. */
    setStop(fn) { onStop = fn; stop.style.display = fn ? 'block' : 'none'; },
    get alive() { return !!iframe.contentDocument?.getElementById('tc'); },
  };
}
