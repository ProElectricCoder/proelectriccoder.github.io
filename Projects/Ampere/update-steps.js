// Everything that writes to the Ampere folder: save, check and install steps, folder helpers, the "Updating…" card and the remembered folder.
// (updater.js only downloads and checks; nothing in it touches the disk.)
// The newer update steps: saving, checking and writing the files with per-file progress, and the "Updating…" card.
// updater.js (downloading and the folder helpers) is kept as it was before the Updates page; these replace its older versions.
import { STAGE_FILE, sha256Hex, bytesToHex, hexToBytes, isSafeFileName, isTextFile, validateRelease } from './updater.js';
export * from './updater.js';

export async function packRelease(files, version, onPct = null) {
	const pack = { format: 1, version, created: new Date().toISOString(), files: {} };
	let done = 0; const total = Object.keys(files).length || 1;
	for (const [name, bytes] of Object.entries(files)) {

		const entry = { size: bytes.length, sha256: await sha256Hex(bytes) };
		if (isTextFile(name)) {   // readable text where it round-trips exactly, hex otherwise
			try {
				const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
				if (new TextEncoder().encode(text).length === bytes.length) entry.text = text;
			} catch { /* binary or not UTF-8 */ }
		}
		if (entry.text === undefined) entry.hex = bytesToHex(bytes);
		pack.files[name] = entry;
		onPct?.(++done / total * 100, name);
	}
	return pack;
}

export async function unpackRelease(pack, onPct = null) {
	const files = {}, problems = [];
	const entries = Object.entries(pack.files || {});
	let done = 0;
	for (const [name, entry] of entries) {

		if (!isSafeFileName(name) || !entry || typeof entry !== 'object') { problems.push(`unexpected entry "${name}"`); continue; }
		let bytes;
		try { bytes = typeof entry.text === 'string' ? new TextEncoder().encode(entry.text) : hexToBytes(String(entry.hex)); }
		catch { problems.push(`${name} cannot be decoded`); continue; }
		if (bytes.length !== entry.size) problems.push(`${name} has the wrong size`);
		else if (await sha256Hex(bytes) !== entry.sha256) problems.push(`${name} does not match its checksum`);
		files[name] = bytes;
		onPct?.(++done / (entries.length || 1) * 100, name);
	}
	return { files, problems };
}

// Reads new-version.json back from the folder and validates what is on disk, not what is in memory
export async function checkStaged(dir, expectedVersion, onPct = () => {}, onFilePct = () => {}) {
	let pack;
	onPct(0);
	try { pack = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, STAGE_FILE))); }
	catch { return { problems: [`${STAGE_FILE} cannot be read`], files: {} }; }
	if (!pack || pack.format !== 1 || typeof pack.files !== 'object' || pack.files === null) return { problems: [`${STAGE_FILE} is not a valid update file`], files: {} };
	onPct(20);
	const { files, problems } = await unpackRelease(pack, (p, name) => { onPct(20 + p * 0.4); onFilePct(name, 70); });
	if (expectedVersion && pack.version !== expectedVersion) problems.push(`the saved update is v${pack.version}, expected v${expectedVersion}`);
	onPct(60);
	for (const n of Object.keys(files)) onFilePct(n, 70);
	if (!problems.length) problems.push(...await validateRelease(files, pack.version, folderHas(dir)));
	onPct(100);
	for (const n of Object.keys(files)) onFilePct(n, 100);
	return { problems, files, version: pack.version };
}

// Replaces the installed files, all at the same time. Each is written in pieces (so progress can be shown), then read back and
// compared. If this is interrupted, the saved new-version.json lets the next start finish the job, so the order does not matter.
export async function writeFileChunked(dir, name, data, onPct, maxPct = 70) {
	const fh = await dir.getFileHandle(name, { create: true });
	const wr = await fh.createWritable();   // changes only land when close() succeeds
	const CHUNK = 65536;
	for (let i = 0; i < data.length; i += CHUNK) {
		await wr.write(data.subarray(i, i + CHUNK));
		onPct(Math.min(maxPct, (i + CHUNK) / data.length * maxPct));
	}
	await wr.close();
}

// Each file: write (to 70%), saved when closed (85%), read back and compared (100%). The bars only fill as far as the work is really done.
export async function applyRelease(dir, files, onStage = () => {}, onFile = null) {
	const names = Object.keys(files);
	if (onFile) onFile({ type: 'install-start', names });
	else onStage(`Installing ${names.length} files…`);
	await Promise.all(names.map(async (name) => {
		try {
			const want = await sha256Hex(files[name]);
			await writeFileChunked(dir, name, files[name], (pct) => onFile?.({ type: 'install', name, pct }));
			onFile?.({ type: 'install', name, pct: 85 });
			if (await sha256Hex(await readBytesFrom(dir, name)) !== want) throw Object.assign(new Error(`${name} was not written correctly`), { stage: 'verify', file: name });
			onFile?.({ type: 'install', name, pct: 100 });
		} catch (e) {
			onFile?.({ type: 'install-error', name });
			if (e && e.file) throw e;
			// Say which file, and point at the antivirus when the computer refused the write ("Aborted due to security policy")
			const av = /security policy|virus|malware|blocked|denied|not allowed/i.test(String(e?.message)) ? ' Your antivirus or Windows may be blocking it: allow the Ampere folder in it, then try again.' : '';
			throw Object.assign(new Error(`${name} could not be written: ${e?.message || e}.${av}`), { stage: e?.stage || 'install', file: name });
		}
	}));
}

// ─── "Updating…" card: for each step (Download, Saving, Checking, Installing) a column with one thin bar per file ───
// mount: put the card inside this element (the popup) instead of floating over the page. onChange(snapshot) is told about every change.
// A step's column appears when that step starts, and its bars only fill as far as the work is really done.
// The snapshot also carries one entry per file in `files` (the Ampere website draws those).
const STEP_LABELS = { download: 'Download', save: 'Saving', check: 'Checking', backup: 'Backup', install: 'Installing' };
export function createUpdateProgress({ mount = null, onChange = null } = {}) {
	if (!mount) document.querySelector('.update-progress')?.remove();
	const box = document.createElement('div');
	box.className = 'update-progress' + (mount ? ' inline' : '');
	box.setAttribute('role', 'status');
	const title = document.createElement('span'); title.className = 'update-progress-title'; title.textContent = 'Updating…';
	const stack = document.createElement('span'); stack.className = 'update-progress-stack';
	box.append(title, stack);
	(mount || document.body).appendChild(box);
	requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('show')));

	const order = Object.keys(STEP_LABELS);
	const cols = {};            // step -> { col, bars: Map(name -> { bar, pct }), pct }
	const fills = new Map();    // per file, for the website: { pct, state }
	let closeTimer = null, stageText = '', current = 'download', installing = false, names = [];
	const close = (ms) => { clearTimeout(closeTimer); closeTimer = setTimeout(() => { box.classList.remove('show'); setTimeout(() => box.remove(), 400); }, ms); };
	const column = (step) => {
		if (cols[step]) return cols[step];
		const col = document.createElement('span'); col.className = 'update-progress-col';
		const label = document.createElement('span'); label.className = 'update-progress-label'; label.textContent = STEP_LABELS[step];
		const list = document.createElement('span'); list.className = 'update-progress-bars';
		col.append(label, list);
		const after = order.slice(order.indexOf(step) + 1).map((n) => cols[n]).find(Boolean);   // keep the steps in order
		stack.insertBefore(col, after ? after.col : null);
		const c = (cols[step] = { col, list, bars: new Map(), pct: 0 });
		for (const n of names) addBar(c, n, step);
		return c;
	};
	const addBar = (c, name, step) => {
		if (c.bars.has(name)) return c.bars.get(name);
		const track = document.createElement('span'); track.className = 'update-progress-bar'; track.title = name;
		const bar = document.createElement('span'); bar.dataset.state = step === 'download' ? 'load' : 'install'; track.appendChild(bar);
		c.list.appendChild(track);
		const entry = { bar, pct: 0 }; c.bars.set(name, entry); return entry;
	};
	const avg = (c) => { const all = [...c.bars.values()]; return all.length ? all.reduce((sum, b) => sum + b.pct, 0) / all.length : 0; };
	const fileAvg = () => { const all = [...fills.values()]; return all.length ? all.reduce((sum, f) => sum + f.pct, 0) / all.length : 0; };
	const refresh = () => {
		const c = column(current);
		c.pct = avg(c);
		title.textContent = stageText || `${STEP_LABELS[current]} ${Math.floor(c.pct)}%`;
		if (onChange) onChange({ mode: installing ? 'Installing…' : 'Updating…', text: title.textContent, pct: installing || current !== 'download' ? c.pct : fileAvg(), step: current, steps: Object.fromEntries(Object.entries(cols).map(([n, s]) => [n, s.pct])), failed: box.classList.contains('failed'), files: Object.fromEntries([...fills].map(([n, f]) => [n, { pct: f.pct, state: f.state }])) });
	};
	const setBar = (step, name, pct, state) => {
		const c = column(step), b = addBar(c, name, step);
		b.pct = Math.max(0, Math.min(100, pct)); b.bar.style.width = b.pct + '%';
		if (state) b.bar.dataset.state = state;
		current = step; stageText = '';
	};
	const setFile = (step, name, pct, state) => {
		const f = fills.get(name); if (f) { f.pct = Math.max(0, Math.min(100, pct)); f.state = state; }
		setBar(step, name, pct, state === 'done' ? 'load' : state);
		refresh();
	};
	return {
		handle(ev) {
			if (ev.type === 'start') { names = [...ev.names]; for (const name of names) fills.set(name, { pct: 0, state: 'load' }); column('download'); refresh(); }
			else if (ev.type === 'file') setFile('download', ev.name, ev.total ? Math.min(99, ev.loaded / ev.total * 100) : 40, 'load');
			else if (ev.type === 'done') setFile('download', ev.name, 100, 'done');
			else if (ev.type === 'error') setFile(installing ? 'install' : current, ev.name, 100, 'error');
			else if (ev.type === 'step-file') { setBar(ev.step, ev.name, ev.pct); refresh(); }
			else if (ev.type === 'step') { current = ev.step; stageText = ''; column(ev.step); refresh(); }
			else if (ev.type === 'install-start') { installing = true; for (const f of fills.values()) { f.pct = 0; f.state = 'install'; } for (const n of ev.names) setBar('install', n, 0, 'install'); refresh(); }
			else if (ev.type === 'install') setFile('install', ev.name, ev.pct, 'install');
			else if (ev.type === 'install-error') setFile('install', ev.name, 100, 'error');
		},
		// "Done. Reloading…" and similar: shown instead of the percentage
		stage(text) { stageText = text; refresh(); },
		fail(message) { stageText = message; box.classList.add('failed'); refresh(); close(8000); },
		close
	};
}

// ─── Reading and writing the Ampere folder ───
export async function writeFileTo(dir, name, data) {
	const fh = await dir.getFileHandle(name, { create: true });
	const wr = await fh.createWritable();   // changes only land when close() succeeds
	await wr.write(data);
	await wr.close();
}
export async function readBytesFrom(dir, name) { return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()); }
export const folderHas = (dir) => async (n) => { try { await dir.getFileHandle(n); return true; } catch { return false; } };
export async function discardStage(dir) { try { await dir.removeEntry(STAGE_FILE); } catch { /* nothing staged */ } }

// ─── IndexedDB for folder handle ──────────────────────────────────────────
export const DB_NAME = 'NewTabExtDB';
export const STORE_NAME = 'handles';

export function initDB() {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = (e) => e.target.result.createObjectStore(STORE_NAME);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

export async function saveHandle(handle) {
	const db = await initDB();
	return new Promise((resolve) => {
		const tx = db.transaction(STORE_NAME, 'readwrite');
		tx.objectStore(STORE_NAME).put(handle, 'extFolder');
		tx.oncomplete = resolve;
	});
}

export async function getHandle() {
	const db = await initDB();
	return new Promise((resolve) => {
		const tx = db.transaction(STORE_NAME, 'readonly');
		const req = tx.objectStore(STORE_NAME).get('extFolder');
		req.onsuccess = () => resolve(req.result || null);
		req.onerror = () => resolve(null);
	});
}

// ─── Store installs ───
// A copy of Ampere installed from a browser's store (built by tools/build-store.js) has a store.json file next to the manifest.
// The store installs and updates it, and the stores forbid downloading code afterwards, so such a copy never updates itself or downloads add-ons.
let storeAsked;
export const isStoreInstall = () => storeAsked ??= (async () => {
	try { return (await fetch(chrome.runtime.getURL('store.json'))).ok; } catch { return false; }
})();
