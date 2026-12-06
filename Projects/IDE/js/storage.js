/**
 * storage.js — where the project is saved between visits.
 *
 * The project (files, folders, deleted paths, repo folders) lives in IndexedDB: it has no 5 MB
 * limit and stores objects directly, so large projects and images no longer have to be turned
 * into one giant JSON string every few seconds. If IndexedDB is unavailable (some private
 * modes) it falls back to localStorage. Projects saved by older versions in localStorage are
 * read once, copied to IndexedDB, and the old keys are removed after the first successful save.
 *
 * Failures are reported, never swallowed: saveProject() resolves to { ok, where } or throws,
 * so the caller can warn the user and keep the "unsaved changes" guard on.
 */

const DB_NAME = 'deepblue-ide', STORE = 'kv';
const KEYS = { fs: 'deepBlueFS', folders: 'deepBlueFolders', deleted: 'deepBlueDeleted', repoFolders: 'deepBlueRepoFolders', rootName: 'deepBlueRootName' };

let _dbPromise = null;
function _db() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('IndexedDB is not available'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror   = () => reject(req.error || new Error('Could not open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
  }).catch(err => { _dbPromise = null; throw err; });
  return _dbPromise;
}

function _tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out?.result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction failed'));
  });
}

function _legacy(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
}

/** Returns { fs, folders, deleted, repoFolders, rootName, source } — values are null when nothing is saved. */
export async function loadProject() {
  const out = { fs: null, folders: null, deleted: null, repoFolders: null, rootName: null, source: 'none' };
  try {
    const db = await _db();
    for (const k of Object.keys(KEYS)) out[k] = (await _tx(db, 'readonly', s => s.get(k))) ?? null;
    if (out.fs) { out.source = 'indexeddb'; return out; }
  } catch (err) { console.warn('IndexedDB load failed, trying localStorage:', err); }
  for (const [k, ls] of Object.entries(KEYS)) out[k] = _legacy(ls);
  if (out.fs) out.source = 'localstorage';
  return out;
}

/**
 * Saves the whole project. Throws on failure (quota, blocked storage) with a readable message.
 * Resolves to 'indexeddb' or 'localstorage' — where the data now lives.
 */
export async function saveProject(project) {
  try {
    const db = await _db();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const st = tx.objectStore(STORE);
      for (const k of Object.keys(KEYS)) st.put(project[k], k);
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    });
    for (const ls of Object.values(KEYS)) { try { localStorage.removeItem(ls); } catch {} }   // legacy copies
    return 'indexeddb';
  } catch (idbErr) {
    try {
      for (const [k, ls] of Object.entries(KEYS)) localStorage.setItem(ls, JSON.stringify(project[k]));
      return 'localstorage';
    } catch (lsErr) {
      const e = new Error(_explain(lsErr) || _explain(idbErr) || 'Could not save the project.');
      e.cause = lsErr; throw e;
    }
  }
}

function _explain(err) {
  const n = err?.name || '';
  if (n === 'QuotaExceededError' || /quota/i.test(err?.message || '')) return 'Browser storage is full. Download a ZIP of your project or delete large files.';
  if (n === 'SecurityError') return 'The browser is blocking storage for this site (private mode or blocked site data).';
  return err?.message || '';
}

/** Removes the saved project everywhere (used by deepBlue.init()). */
export async function clearProject() {
  try { const db = await _db(); await _tx(db, 'readwrite', s => s.clear()); } catch {}
  for (const ls of Object.values(KEYS)) { try { localStorage.removeItem(ls); } catch {} }
}

/** Asks the browser not to evict the project when disk space is low. Best effort. */
export async function requestPersistence() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}
