// Ampere's updater, shared by the new tab page and the toolbar popup (no page-specific code in here).
// An update never touches the installed files until the whole new version is safely on disk and checked (see "Staged updates").

// ─── Version comparison ────────────────────────────────────────────────────
export function compareVersions(a, b) {
	const pa = a.split('.').map(Number);
	const pb = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) {
		if ((pa[i]||0) > (pb[i]||0)) return 1;
		if ((pa[i]||0) < (pb[i]||0)) return -1;
	}
	return 0;
}

// ─── Remote update config ─────────────────────────────────────────────────
export const REMOTE_BASE = 'https://proelectriccoder.pages.dev/Projects/Ampere/';

// ─── Staged updates ───────────────────────────────────────────────────────
// An update never touches the installed files until the whole new version is safely on disk and checked:
//   1. every file of the release is downloaded and saved together in ONE file, new-version.json
//   2. that file is read back from the folder and validated (sizes, SHA-256 hashes, manifest, imports …)
//   3. only then are the installed files replaced from it, with manifest.json last
// If anything goes wrong before step 3, the installed extension is exactly as it was.
export const STAGE_FILE = 'new-version.json';
export const SOURCE_ORIGIN = 'https://proelectriccoder.pages.dev/';   // shared files (like CubicGradient.js) may only come from here
export const REQUIRED_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js'];
export const APPLY_LAST = ['NewTab.html', 'NewTabJS.js', 'manifest.json'];   // replaced in this order, after every other file
export const FALLBACK_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js',
	'ProElectricCoder-logo-website-1.svg', 'ProElectricCoder-logo-website-2.svg', 'Icon16.png', 'Icon48.png', 'Icon128.png'];
export const FALLBACK_SOURCES = { 'CubicGradient.js': SOURCE_ORIGIN + 'ElectronCSS/CubicGradient.js', 'FireStorm.js': SOURCE_ORIGIN + 'ElectronCSS/FireStorm.js',
	'ChatEngine.js': SOURCE_ORIGIN + 'Projects/Chat/engine.js', 'WebPushCrypto.js': SOURCE_ORIGIN + 'Projects/Chat/App/modules/webpush-crypto.js' };

// Basic checks on an add-on file before it is saved into the extension folder
export function validateAddonText(text, id) {
	if (text.length < 200) return 'the file is too short';
	if (!/export\s+default\b/.test(text)) return 'it is not an add-on module';
	if (!new RegExp(`\\bid:\\s*['"]${id}['"]`).test(text)) return 'it does not belong to this add-on';
	if (!/[;}]\s*$/.test(text)) return 'the file looks cut off';
	return '';
}

export const isSafeFileName = (n) => typeof n === 'string' && /^(?!\.+$)[\w.-]+$/.test(n) && n !== 'Updates.json' && n !== STAGE_FILE;

export async function sha256Hex(bytes) {
	const d = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function bytesToBase64(bytes) {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}
export function base64ToBytes(b64) {
	const s = atob(b64), out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}
export const isTextFile = (n) => /\.(json|js|html|svg|css|txt|md)$/i.test(n);

// The release's Changelog.json lists its files ("files") and any shared files it takes from elsewhere on the site ("sources")
export async function resolveReleaseFiles(baseUrl) {
	try {
		const res = await fetch(baseUrl + 'Changelog.json?_=' + Date.now(), { cache: 'no-cache' });
		if (res.ok) {
			const json = await res.json();
			const names = Array.isArray(json.files) ? json.files.filter(isSafeFileName) : [];
			const sources = {};
			for (const [n, u] of Object.entries(json.sources && typeof json.sources === 'object' ? json.sources : {})) {
				if (isSafeFileName(n) && typeof u === 'string' && u.startsWith(SOURCE_ORIGIN)) sources[n] = u;
			}
			if (names.length) return { names: [...new Set([...names, 'manifest.json', 'Changelog.json'])].filter((n) => !sources[n]), sources };
		}
	} catch { /* fall back to the built-in lists */ }
	return { names: FALLBACK_FILES, sources: FALLBACK_SOURCES };
}

// One file, with progress reported as it arrives
export async function fetchWithProgress(name, url, onProgress) {
	const res = await fetch(url, { cache: 'no-cache' });
	if (!res.ok) throw new Error(`Fetch failed: ${name} (${res.status})`);
	const total = Number(res.headers.get('content-length')) || 0;
	if (!res.body || !res.body.getReader) { const all = new Uint8Array(await res.arrayBuffer()); onProgress(all.length, all.length); return all; }
	const reader = res.body.getReader(), chunks = [];
	let loaded = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value); loaded += value.length; onProgress(loaded, total);
	}
	const out = new Uint8Array(loaded);
	let at = 0;
	for (const c of chunks) { out.set(c, at); at += c.length; }
	return out;
}

// Downloads the whole release into memory, every file at the same time: { name: Uint8Array }
// onProgress gets { type: 'start', names } once, then { type: 'file' | 'done' | 'error', name, loaded, total } per file.
export async function downloadRelease(baseUrl, onProgress = () => {}) {
	const { names, sources } = await resolveReleaseFiles(baseUrl);
	const jobs = [...names.map((n) => [n, baseUrl + n]), ...Object.entries(sources)];
	const files = {};
	onProgress({ type: 'start', names: jobs.map(([n]) => n) });
	await Promise.all(jobs.map(async ([name, url]) => {
		try {
			files[name] = await fetchWithProgress(name, url, (loaded, total) => onProgress({ type: 'file', name, loaded, total }));
			onProgress({ type: 'done', name });
		} catch (e) { onProgress({ type: 'error', name }); throw e; }
	}));
	return files;
}

export async function packRelease(files, version) {
	const pack = { format: 1, version, created: new Date().toISOString(), files: {} };
	for (const [name, bytes] of Object.entries(files)) {
		const entry = { size: bytes.length, sha256: await sha256Hex(bytes) };
		if (isTextFile(name)) {   // readable text where it round-trips exactly, base64 otherwise
			try {
				const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
				if (new TextEncoder().encode(text).length === bytes.length) entry.text = text;
			} catch { /* binary or not UTF-8 */ }
		}
		if (entry.text === undefined) entry.base64 = bytesToBase64(bytes);
		pack.files[name] = entry;
	}
	return pack;
}

export async function unpackRelease(pack) {
	const files = {}, problems = [];
	for (const [name, entry] of Object.entries(pack.files || {})) {
		if (!isSafeFileName(name) || !entry || typeof entry !== 'object') { problems.push(`unexpected entry "${name}"`); continue; }
		let bytes;
		try { bytes = typeof entry.text === 'string' ? new TextEncoder().encode(entry.text) : base64ToBytes(String(entry.base64)); }
		catch { problems.push(`${name} cannot be decoded`); continue; }
		if (bytes.length !== entry.size) problems.push(`${name} has the wrong size`);
		else if (await sha256Hex(bytes) !== entry.sha256) problems.push(`${name} does not match its checksum`);
		files[name] = bytes;
	}
	return { files, problems };
}

// Looks at the new version as a whole: is everything there, and does it hang together?
export async function validateRelease(files, expectedVersion, localHas) {
	const problems = [];
	const text = (n) => new TextDecoder().decode(files[n]);
	for (const n of REQUIRED_FILES) if (!files[n] || !files[n].length) problems.push(`${n} is missing or empty`);
	if (problems.length) return problems;
	const has = async (n) => !!files[n] || await localHas(n);

	for (const [n, b] of Object.entries(files)) {
		if (!b.length) problems.push(`${n} is empty`);
		else if (/\.json$/i.test(n)) { try { JSON.parse(text(n)); } catch { problems.push(`${n} is not valid JSON`); } }
		else if (/\.png$/i.test(n) && !(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)) problems.push(`${n} is not a PNG image`);
		else if (/\.svg$/i.test(n) && !/<svg[\s>]/i.test(text(n))) problems.push(`${n} is not an SVG image`);
	}
	if (problems.length) return problems;

	const manifest = JSON.parse(text('manifest.json'));
	if (manifest.manifest_version !== 3) problems.push('manifest.json is not a Manifest V3 file');
	if (expectedVersion && manifest.version !== expectedVersion) problems.push(`manifest.json says v${manifest.version}, expected v${expectedVersion}`);
	const page = manifest.chrome_url_overrides?.newtab;
	if (!page || !(await has(page))) problems.push('the new tab page named in manifest.json is missing');
	const icons = [...Object.values(manifest.icons || {}), ...Object.values(manifest.action?.default_icon || {})];
	for (const icon of icons) if (!(await has(icon))) problems.push(`manifest.json names ${icon}, which is missing`);

	const log = JSON.parse(text('Changelog.json'));
	if (expectedVersion && !(Array.isArray(log.releases) && log.releases.some((r) => r && r.version === expectedVersion))) problems.push(`Changelog.json has no entry for v${expectedVersion}`);
	for (const n of Array.isArray(log.files) ? log.files.filter(isSafeFileName) : []) if (!(await has(n))) problems.push(`Changelog.json lists ${n}, which is missing`);

	const html = text('NewTab.html');
	if (!/<\/html>\s*$/i.test(html)) problems.push('NewTab.html looks cut off');
	for (const m of html.matchAll(/\bsrc="([^"#?:]+\.js)"/gi)) if (!(await has(m[1]))) problems.push(`NewTab.html loads ${m[1]}, which is missing`);

	const js = text('NewTabJS.js');
	if (js.length < 1000 || !/[;}]\s*$/.test(js)) problems.push('NewTabJS.js looks cut off');
	for (const m of js.matchAll(/(?:from|import\()\s*['"]\.\/([\w.-]+\.js)['"]/g)) if (!(await has(m[1]))) problems.push(`NewTabJS.js imports ${m[1]}, which is missing`);
	return problems;
}

export async function writeFileTo(dir, name, data) {
	const fh = await dir.getFileHandle(name, { create: true });
	const wr = await fh.createWritable();   // changes only land when close() succeeds
	await wr.write(data);
	await wr.close();
}
export async function readBytesFrom(dir, name) { return new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer()); }
export const folderHas = (dir) => async (n) => { try { await dir.getFileHandle(n); return true; } catch { return false; } };
export async function discardStage(dir) { try { await dir.removeEntry(STAGE_FILE); } catch { /* nothing staged */ } }

// Reads new-version.json back from the folder and validates what is on disk, not what is in memory
export async function checkStaged(dir, expectedVersion) {
	let pack;
	try { pack = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, STAGE_FILE))); }
	catch { return { problems: [`${STAGE_FILE} cannot be read`], files: {} }; }
	if (!pack || pack.format !== 1 || typeof pack.files !== 'object' || pack.files === null) return { problems: [`${STAGE_FILE} is not a valid update file`], files: {} };
	const { files, problems } = await unpackRelease(pack);
	if (expectedVersion && pack.version !== expectedVersion) problems.push(`the saved update is v${pack.version}, expected v${expectedVersion}`);
	if (!problems.length) problems.push(...await validateRelease(files, pack.version, folderHas(dir)));
	return { problems, files, version: pack.version };
}

// Replaces the installed files, all at the same time. Each is written in pieces (so progress can be shown), then read back and
// compared. If this is interrupted, the saved new-version.json lets the next start finish the job, so the order does not matter.
export async function writeFileChunked(dir, name, data, onPct) {
	const fh = await dir.getFileHandle(name, { create: true });
	const wr = await fh.createWritable();   // changes only land when close() succeeds
	const CHUNK = 16384;
	for (let i = 0; i < data.length; i += CHUNK) {
		await wr.write(data.subarray(i, i + CHUNK));
		onPct(Math.min(90, i + CHUNK >= data.length ? 90 : (i + CHUNK) / data.length * 90));
	}
	await wr.close();
}
export async function applyRelease(dir, files, onStage = () => {}, onFile = null) {
	const names = Object.keys(files);
	if (onFile) onFile({ type: 'install-start', names });
	else onStage(`Installing ${names.length} files…`);
	await Promise.all(names.map(async (name) => {
		try {
			await writeFileChunked(dir, name, files[name], (pct) => onFile?.({ type: 'install', name, pct }));
			if (await sha256Hex(await readBytesFrom(dir, name)) !== await sha256Hex(files[name])) throw new Error(`${name} was not written correctly`);
			onFile?.({ type: 'install', name, pct: 100 });
		} catch (e) { onFile?.({ type: 'install-error', name }); throw e; }
	}));
}

// Stage → check → apply. setState(stage) lets the caller record progress: 'writing', 'applying', then null when done.
export async function installRelease(dir, files, version, { onStage = () => {}, setState = async () => {}, onFile = null } = {}) {
	onStage('Saving the new version…');
	await setState('writing');
	try { await writeFileTo(dir, STAGE_FILE, JSON.stringify(await packRelease(files, version))); }
	catch (e) { await discardStage(dir); await setState(null); throw new Error(`Could not save ${STAGE_FILE}: ${e.message}`); }
	onStage('Checking the new version…');
	const check = await checkStaged(dir, version);
	if (check.problems.length) {
		await discardStage(dir);
		await setState(null);
		throw new Error('The downloaded update did not pass its checks, so nothing was changed: ' + check.problems.join('; '));
	}
	await setState('applying');
	await applyRelease(dir, check.files, onStage, onFile);
	await discardStage(dir);
	await setState(null);
}

// ─── "Updating…" card: one 100 × 1 px bar per file, stacked, with a see-through bar for the average ───
// mount: put the card inside this element (the popup) instead of floating over the page. onChange(snapshot) is told about every change.
export function createUpdateProgress({ mount = null, onChange = null } = {}) {
	if (!mount) document.querySelector('.update-progress')?.remove();
	const box = document.createElement('div');
	box.className = 'update-progress' + (mount ? ' inline' : '');
	box.setAttribute('role', 'status');
	const title = document.createElement('span'); title.className = 'update-progress-title'; title.textContent = 'Updating…';
	const stack = document.createElement('span'); stack.className = 'update-progress-stack';
	const avg = document.createElement('span'); avg.className = 'update-progress-avg';
	stack.appendChild(avg);
	box.append(title, stack);
	const fills = new Map();
	(mount || document.body).appendChild(box);
	requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('show')));
	let closeTimer = null, stageText = '', mode = 'Updating…';
	const close = (ms) => { clearTimeout(closeTimer); closeTimer = setTimeout(() => { box.classList.remove('show'); setTimeout(() => box.remove(), 400); }, ms); };
	const refresh = () => {
		const all = [...fills.values()];
		const pct = all.length ? all.reduce((sum, f) => sum + f.pct, 0) / all.length : 0;
		avg.style.width = pct + '%';
		title.textContent = stageText || `${mode} ${Math.floor(pct)}%`;
		if (onChange) onChange({ mode, text: title.textContent, pct, failed: box.classList.contains('failed'), files: Object.fromEntries([...fills].map(([n, f]) => [n, { pct: f.pct, state: f.bar.dataset.state || 'load' }])) });
	};
	const set = (name, pct, state) => {
		const f = fills.get(name); if (!f) return;
		f.pct = Math.max(0, Math.min(100, pct));
		f.bar.style.width = f.pct + '%';
		f.bar.dataset.state = state;
		refresh();
	};
	return {
		handle(ev) {
			if (ev.type === 'start') {
				for (const name of ev.names) {
					const row = document.createElement('span'); row.className = 'update-progress-row'; row.title = name;
					const bar = document.createElement('span'); row.appendChild(bar);
					stack.insertBefore(row, avg);
					fills.set(name, { bar, pct: 0 });
				}
				refresh();
			} else if (ev.type === 'file') set(ev.name, ev.total ? Math.min(99, ev.loaded / ev.total * 100) : 40, 'load');
			else if (ev.type === 'done') set(ev.name, 100, 'done');
			else if (ev.type === 'error') set(ev.name, 100, 'error');
			else if (ev.type === 'install-start') {   // the cyan-blue "installing" bars start over on top of the finished green ones
				mode = 'Installing…'; stageText = ''; box.classList.add('installing');
				for (const name of fills.keys()) set(name, 0, 'install');
			} else if (ev.type === 'install') set(ev.name, ev.pct, 'install');
			else if (ev.type === 'install-error') set(ev.name, 100, 'error');
		},
		// after the download: "Saving…", "Installing…" (shown instead of the percentage)
		stage(text) { stageText = text; refresh(); },
		fail(message) { stageText = message; box.classList.add('failed'); refresh(); close(8000); },
		close
	};
}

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

