/**
 * python.js — running .py files.
 *
 * Two runners, chosen in Settings → Python:
 *   browser (default)  Pyodide in a Web Worker: nothing to install, Stop button, standard library only.
 *   local              the downloadable DeepBluePython.py server on 127.0.0.1:8765: any installed package.
 */
import { S } from './state.js';
import { loadFileSaver } from './loader.js';
import { customAlert } from './dialogs.js';
import { setExecLoading } from './preview.js';
import { openTerminal } from './python-terminal.js';
import { PY_SERVER_CODE } from './python-local-server.js';

const MODE_KEY = 'deepBlue_python_mode';
export const getPythonMode = () => { try { return localStorage.getItem(MODE_KEY) === 'local' ? 'local' : 'browser'; } catch { return 'browser'; } };
export const setPythonMode = m => { try { localStorage.setItem(MODE_KEY, m === 'local' ? 'local' : 'browser'); } catch {} };

const _running = new Map();   // file -> worker, so re-running a file stops its previous run

export async function runPython(targetFile) {
  let code = S.fileSystem[targetFile].content;
  if (code === null && S.fileSystem[targetFile].ghUrl) {
    code = await S._callbacks.fetchWithProgress?.(S.fileSystem[targetFile].ghUrl) ?? '';
    S.fileSystem[targetFile].content = code;
  }
  if (getPythonMode() === 'local') return runLocal(targetFile, code);
  return runInBrowser(targetFile, code);
}

// ── Browser (Pyodide) ───────────────────────────────────────────────────────
async function runInBrowser(targetFile, code) {
  _running.get(targetFile)?.terminate();
  const term = await openTerminal(targetFile);
  const isolated = window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined';
  const sab = isolated ? new SharedArrayBuffer(8 + 65536) : null;
  const seed = (Math.random() * 2 ** 31) | 0;
  const lines = [];
  let shown = 0, statusShown = false;

  const worker = new Worker(new URL('./py-worker.js', import.meta.url), { type: 'module' });
  _running.set(targetFile, worker);
  setExecLoading(true);
  const finish = () => { setExecLoading(false); term.setStop(null); worker.terminate(); if (_running.get(targetFile) === worker) _running.delete(targetFile); };
  term.setStop(() => { finish(); term.note('--- Stopped ---'); });

  const start = () => worker.postMessage({ type: 'run', code, input: sab, replay: isolated ? null : { lines, skip: shown, seed } });

  worker.onmessage = async ({ data: m }) => {
    if (m.type === 'status') {
      if (m.text && !statusShown) { statusShown = true; term.note('Loading Python (about 10 MB the first time)…'); }
    } else if (m.type === 'out' || m.type === 'err') {
      term.write(m.text, m.type === 'err'); shown += m.text.length;
    } else if (m.type === 'need-input') {
      const val = await term.input();
      if (isolated) {
        const bytes = new TextEncoder().encode(val).slice(0, 65536);
        new Uint8Array(sab, 8).set(bytes);
        const ctrl = new Int32Array(sab, 0, 2); Atomics.store(ctrl, 1, bytes.length); Atomics.store(ctrl, 0, 1); Atomics.notify(ctrl, 0);
      } else { lines.push(val); start(); }
    } else if (m.type === 'done') {
      finish(); term.note('--- Program finished ---');
    }
  };
  worker.onerror = e => { finish(); term.write(`Could not start Python: ${e.message || 'the worker failed to load'}\n`, true); };
  start();
}

// ── Local server (DeepBluePython.py) ────────────────────────────────────────
async function runLocal(targetFile, code) {
  const tryRun = async () => {
    try { const r = await fetch('http://127.0.0.1:8765/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }); return r.ok; }
    catch { return false; }
  };
  setExecLoading(true);
  let running = await tryRun();
  setExecLoading(false);

  const hasSetup = localStorage.getItem('deepBlue_python_setup');
  if (!running || !hasSetup) {
    const { showCustomDialog } = await import('./dialogs.js');
    const act = await showCustomDialog('confirm', 'Local Python server required',
      'Run DeepBluePython.py on your computer first, then click Run File. (Prefer not to install anything? Choose “In the browser” under Settings → Python.)',
      { okText: 'Run File', cancelText: 'Cancel', extraText: 'Download Runner' });
    if (act === 'extra') {
      await loadFileSaver();
      saveAs(new Blob([PY_SERVER_CODE], { type: 'text/plain' }), 'DeepBluePython.py');
      localStorage.setItem('deepBlue_python_setup', 'true');
      return;
    } else if (act) {
      setExecLoading(true); running = await tryRun(); setExecLoading(false);
      if (!running) { await customAlert('Run DeepBluePython.py first.', 'Execution Failed'); return; }
      localStorage.setItem('deepBlue_python_setup', 'true');
    } else { return; }
  }

  const term = await openTerminal(targetFile);
  setExecLoading(true);
  let stopped = false;
  term.setStop(() => { stopped = true; });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    while (!stopped && term.alive) {
      const r = await fetch('http://127.0.0.1:8765/poll');
      if (!r.ok) throw new Error('poll failed');
      const data = await r.json();
      term.write(data.stdout); term.write(data.stderr, true);
      if (data.status === 'waiting_input') {
        const val = await term.input();
        await fetch('http://127.0.0.1:8765/input', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input: val }) });
      } else if (data.status === 'finished') { term.note('--- Program finished ---'); break; }
      else await sleep(200);
    }
    if (stopped) term.note('--- Stopped watching (the local server may still be running the program) ---');
  } catch {
    if (term.alive) term.write('\n[Disconnected from Python Server]\n', true);
  } finally { setExecLoading(false); term.setStop(null); }
}
