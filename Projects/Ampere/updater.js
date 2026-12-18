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
export const BACKUP_FILE = 'previous-version.json';   // the version you updated from, kept so you (or Ampere) can go back
export const SOURCE_ORIGIN = 'https://proelectriccoder.pages.dev/';   // shared files (like CubicGradient.js) may only come from here
export const REQUIRED_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'suggest.js', 'Updates.html', 'Updates.js', 'guard.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js', 'addonCheck.js'];
export const APPLY_LAST = ['NewTab.html', 'NewTabJS.js', 'manifest.json'];   // replaced in this order, after every other file
export const FALLBACK_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'suggest.js', 'Updates.html', 'Updates.js', 'guard.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js', 'addonCheck.js',
	'ProElectricCoder-logo-website-1.svg', 'ProElectricCoder-logo-website-2.svg', 'Icon16.png', 'Icon48.png', 'Icon128.png'];
export const FALLBACK_SOURCES = { 'CubicGradient.js': SOURCE_ORIGIN + 'ElectronCSS/CubicGradient.js', 'FireStorm.js': SOURCE_ORIGIN + 'ElectronCSS/FireStorm.js',
	'ChatEngine.js': SOURCE_ORIGIN + 'Projects/Chat/engine.js', 'WebPushCrypto.js': SOURCE_ORIGIN + 'Projects/Chat/App/modules/webpush-crypto.js' };

export const isSafeFileName = (n) => typeof n === 'string' && /^(?!\.+$)[\w.-]+$/.test(n) && n !== 'Updates.json' && n !== STAGE_FILE;

export async function sha256Hex(bytes) {
	const d = await crypto.subtle.digest('SHA-256', bytes);
	return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function bytesToHex(bytes) { return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''); }
export function hexToBytes(hex) {
	if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error('not hex');
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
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
		} catch (e) { onFile?.({ type: 'install-error', name }); throw e; }
	}));
}

// Before anything is replaced, the files about to change are saved (and read back) in BACKUP_FILE. Files the new version adds are listed
// in "added", so going back can remove them again.
export async function createBackup(dir, names, toVersion, onFile = null) {
	const existing = {}, added = [];
	for (const n of names) { try { existing[n] = await readBytesFrom(dir, n); } catch { added.push(n); } }
	let from = '';
	try { from = JSON.parse(new TextDecoder().decode(existing['manifest.json'])).version; } catch { /* checked below */ }
	if (!from) throw new Error('the installed version could not be read, so it cannot be saved first');
	const step = (pct) => onFile?.({ type: 'step', step: 'backup', pct });
	step(0);
	const pack = await packRelease(existing, from, (p, n) => { step(p * 0.4); onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 40 }); });
	pack.added = added; pack.to = toVersion;
	await writeFileChunked(dir, BACKUP_FILE, new TextEncoder().encode(JSON.stringify(pack)), (p) => { step(40 + p * 0.4); for (const n of Object.keys(existing)) onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 40 + p * 0.4 }); }, 99);
	let back;
	try { back = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, BACKUP_FILE))); } catch { throw new Error(`${BACKUP_FILE} cannot be read back`); }
	const { problems } = await unpackRelease(back);
	if (problems.length) throw new Error(`${BACKUP_FILE} did not pass its checks: ${problems.join('; ')}`);
	step(100); for (const n of Object.keys(existing)) onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 100 });
	return { from, to: toVersion, added };
}

// Puts the saved version back (and removes the files the newer version added). Returns { version, added }.
export async function restoreBackup(dir, onFile = null) {
	let pack;
	try { pack = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, BACKUP_FILE))); }
	catch { throw new Error('There is no saved previous version in this folder.'); }
	if (!pack || pack.format !== 1 || typeof pack.files !== 'object' || pack.files === null) throw new Error('The saved previous version is not a valid file.');
	const { files, problems } = await unpackRelease(pack);
	if (problems.length) throw new Error('The saved previous version is damaged: ' + problems.join('; '));
	let mf; try { mf = JSON.parse(new TextDecoder().decode(files['manifest.json'])); } catch { mf = null; }
	if (!mf || mf.manifest_version !== 3 || mf.version !== pack.version) throw new Error('The saved previous version has no valid manifest.json.');
	await applyRelease(dir, files, () => {}, onFile);
	const added = Array.isArray(pack.added) ? pack.added.filter(isSafeFileName) : [];
	for (const n of added) { try { await dir.removeEntry(n); } catch { /* already gone */ } }
	return { version: pack.version, from: pack.to || '', added };
}

// Stage → check → back up → apply. setState(stage) lets the caller record progress: 'writing', 'applying', then null when done.
// onFile also gets { type: 'step' | 'step-file', step: 'save' | 'check' | 'backup', ... } so each step can have its own bars.
// If writing the new files goes wrong, the saved version is put back at once. Errors carry .stage (and .restored when that worked).
export async function installRelease(dir, files, version, { onStage = () => {}, setState = async () => {}, onFile = null } = {}) {
	const step = (name, pct) => onFile?.({ type: 'step', step: name, pct });
	const stepFile = (name, file, pct) => onFile?.({ type: 'step-file', step: name, name: file, pct });
	const names = Object.keys(files);
	const fail = (stage, message, extra = {}) => Object.assign(new Error(message), { stage }, extra);
	onStage('Saving the new version…');
	await setState('writing');
	step('save', 0);
	for (const n of names) { stepFile('save', n, 0); stepFile('check', n, 0); stepFile('backup', n, 0); }
	try {
		const pack = await packRelease(files, version, (p, n) => { step('save', p * 0.3); stepFile('save', n, 50); });
		await writeFileChunked(dir, STAGE_FILE, new TextEncoder().encode(JSON.stringify(pack)), (p) => { step('save', 30 + p * 0.7); for (const n of names) stepFile('save', n, 50 + p / 2); }, 99);
		step('save', 100); for (const n of names) stepFile('save', n, 100);
	} catch (e) { await discardStage(dir); await setState(null); throw fail('save', `Could not save ${STAGE_FILE}: ${e.message}`); }
	onStage('Checking the new version…');
	step('check', 0);
	const check = await checkStaged(dir, version, (p) => step('check', p), (n, p) => stepFile('check', n, p));
	if (check.problems.length) {
		await discardStage(dir);
		await setState(null);
		throw fail('check', 'The downloaded update did not pass its checks, so nothing was changed: ' + check.problems.join('; '));
	}
	step('check', 100);
	onStage('Saving the current version…');
	let backup;
	try { backup = await createBackup(dir, Object.keys(check.files), version, onFile); }
	catch (e) { await discardStage(dir); await setState(null); throw fail('backup', `Nothing was changed, because the current version could not be saved first: ${e.message}`); }
	await setState('applying');
	try { await applyRelease(dir, check.files, onStage, onFile); }
	catch (e) {
		let restored = false, why = '';
		try { await restoreBackup(dir); restored = true; } catch (r) { why = r.message; }
		await discardStage(dir); await setState(null);
		throw fail(e.stage || 'install', `${e.message}. ` + (restored ? `The previous version (v${backup.from}) was put back.` : `Putting the previous version back also failed (${why}).`), { restored, file: e.file });
	}
	await discardStage(dir);
	await setState(null);
	return backup;
}

// ─── Error reports: when an update, install or revert fails, Ampere sends a short anonymous report so it can be fixed ───
// Sent: kind, step, Ampere version(s), a short message (paths removed), a file name, and the random install ID (hashed on the server).
// Never sent: your settings, shortcuts, searches, files' contents, or anything else. Off with the switch on the Updates page.
export const REPORT_URL = 'https://proelectriccoder.pages.dev/api/ampere-stats';
export const REPORT_OFF_KEY = 'ampere-no-error-reports';
const REPORT_QUEUE_KEY = 'ampere-error-queue';
const scrubMessage = (m) => String(m ?? '').replace(/chrome-extension:\/\/[a-z]{32}/g, 'ext:/').replace(/[A-Za-z]:\\[^\s'"]*/g, '<path>').replace(/\/(?:home|Users|root)\/[^\s'"]*/g, '<path>').replace(/\s+/g, ' ').trim().slice(0, 300);
async function sendReport(item) {
	const res = await fetch(REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item), signal: AbortSignal.timeout(8000) });
	return res.ok;
}
export async function reportUpdateError({ kind = 'update', stage = 'other', message = '', file = '', to = '' } = {}) {
	try {
		const st = await chrome.storage.local.get([REPORT_OFF_KEY, 'ampere-install-id', REPORT_QUEUE_KEY]);
		if (st[REPORT_OFF_KEY]) return false;
		const item = { type: 'error', kind, stage, version: chrome.runtime.getManifest().version, message: scrubMessage(message) || 'unknown error' };
		if (/^\d+\.\d+\.\d+$/.test(to)) item.to = to;
		if (file) item.file = String(file).slice(0, 80);
		if (/^[0-9a-f-]{36}$/i.test(st['ampere-install-id'] || '')) item.installId = st['ampere-install-id'];
		try { if (await sendReport(item)) return true; } catch { /* offline: keep it for later */ }
		const queue = Array.isArray(st[REPORT_QUEUE_KEY]) ? st[REPORT_QUEUE_KEY] : [];
		queue.push(item); await chrome.storage.local.set({ [REPORT_QUEUE_KEY]: queue.slice(-10) });
	} catch { /* reporting must never cause another error */ }
	return false;
}
export async function flushErrorReports() {
	try {
		const st = await chrome.storage.local.get([REPORT_OFF_KEY, REPORT_QUEUE_KEY]);
		const queue = Array.isArray(st[REPORT_QUEUE_KEY]) ? st[REPORT_QUEUE_KEY] : [];
		if (!queue.length) return;
		if (st[REPORT_OFF_KEY]) { await chrome.storage.local.remove(REPORT_QUEUE_KEY); return; }
		const left = [];
		for (const item of queue) { try { if (!(await sendReport(item))) left.push(item); } catch { left.push(item); } }
		await chrome.storage.local.set({ [REPORT_QUEUE_KEY]: left });
	} catch { /* try again next time */ }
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

