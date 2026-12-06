/**
 * py-worker.js — runs Python (Pyodide, CPython compiled to WebAssembly) off the main thread, so a
 * long or endless loop never freezes the IDE and can be stopped by terminating this worker.
 *
 * In:   { type:'run', code, input: SharedArrayBuffer|null, replay: { lines: string[], skip: number, seed: number } }
 * Out:  { type:'status', text } | { type:'out'|'err', text } | { type:'need-input' } | { type:'done', ok }
 *
 * input() has two modes:
 *   - SharedArrayBuffer (page is cross-origin isolated): Python really waits for a line typed in the terminal.
 *   - replay (default on GitHub Pages, which cannot send the isolation headers): when input() is reached with no
 *     line available, the run stops, the terminal asks the user, and the program is run again from the top with
 *     the answers so far. Output already shown is skipped, and `random` is seeded the same each time, so it
 *     looks like one continuous run for deterministic programs.
 */
import { loadPyodide } from './vendor/pyodide/pyodide.mjs';

let pyodide = null;
const post = m => self.postMessage(m);
const NEED = '__deepblue_need_input__';

async function ensure() {
  if (pyodide) return pyodide;
  post({ type: 'status', text: 'Loading Python…' });
  pyodide = await loadPyodide({ indexURL: new URL('./vendor/pyodide/', import.meta.url).href });
  return pyodide;
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'run') return;
  const replay = data.replay || null;
  let skip = replay?.skip || 0, stopped = false;

  // Output goes through emit(), which drops the part the user has already seen (replay) or everything after input() was hit.
  const emit = (type, text) => {
    if (stopped || !text) return;
    if (skip > 0) { if (text.length <= skip) { skip -= text.length; return; } text = text.slice(skip); skip = 0; }
    post({ type, text });
  };
  const channel = type => {
    const dec = new TextDecoder(); let pending = ''; let timer = null;
    const flush = () => { if (timer) { clearTimeout(timer); timer = null; } if (pending) { const t = pending; pending = ''; emit(type, t); } };
    return { flush, raw(byte) {
      pending += dec.decode(new Uint8Array([byte]), { stream: true });
      // Send whole lines at once: a timer would never fire while the program is inside a busy loop.
      if (byte === 10) flush(); else if (!timer) timer = setTimeout(flush, 5);
    } };
  };

  try {
    const py = await ensure();
    const out = channel('out'), err = channel('err');
    py.setStdout({ raw: out.raw }); py.setStderr({ raw: err.raw });

    if (data.input) {
      const ctrl = new Int32Array(data.input, 0, 2), bytes = new Uint8Array(data.input, 8);
      py.setStdin({ stdin() {
        out.flush(); err.flush();
        Atomics.store(ctrl, 0, 0); post({ type: 'need-input' });
        Atomics.wait(ctrl, 0, 0);
        return new TextDecoder().decode(bytes.slice(0, Atomics.load(ctrl, 1)));
      } });
    } else {
      const lines = [...(replay?.lines || [])];
      py.setStdin({ stdin() {
        if (lines.length) return lines.shift();
        out.flush(); err.flush();            // anything printed before the input() call (e.g. its prompt) is kept
        stopped = true; post({ type: 'need-input' });
        throw new Error(NEED);
      } });
    }

    post({ type: 'status', text: '' });
    py.runPython(`import random\nrandom.seed(${(replay?.seed ?? 1234) | 0})`);
    await py.loadPackagesFromImports?.(data.code).catch(() => {});
    const globals = py.globals.get('dict')();
    try { await py.runPythonAsync(data.code, { globals }); } finally { globals.destroy(); }
    out.flush(); err.flush();
    post({ type: 'done', ok: true });
  } catch (e) {
    if (stopped) return;                     // input needed: the page will start the next run
    let msg = String(e?.message || e);
    const i = msg.indexOf('Traceback'); if (i > 0) msg = msg.slice(i);
    msg = msg.replace(/^\s*File "\/lib\/python[^\n]*\n(?:[^\n]*\n)?/gm, '').replace(/^\s*File "<exec>", line (\d+)/gm, '  File "main.py", line $1');
    const mod = /ModuleNotFoundError: No module named '([^'.]+)/.exec(msg);
    if (mod) msg += `\n(Only Python's standard library is bundled with the IDE. For "${mod[1]}", choose "Local server" under Settings → Python.)`;
    post({ type: 'err', text: msg.replace(/\n*$/, '\n') });
    post({ type: 'done', ok: false });
  }
};
