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
export const REQUIRED_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'suggest.js', 'Updates.html', 'Updates.js', 'guard.js', 'safe-update.js', 'update-steps.js', 'report.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js', 'addonCheck.js'];
export const APPLY_LAST = ['NewTab.html', 'NewTabJS.js', 'manifest.json'];   // replaced in this order, after every other file
export const FALLBACK_FILES = ['manifest.json', 'NewTab.html', 'NewTabJS.js', 'engines.js', 'suggest.js', 'Updates.html', 'Updates.js', 'guard.js', 'safe-update.js', 'update-steps.js', 'report.js', 'background.js', 'popup.html', 'popup.js', 'updater.js', 'weather.js', 'liveBg.js', 'fonts.js', 'bridge.js', 'Changelog.json', 'chatbg.html', 'chatbg.js', 'fsrest.js', 'chatbridge.js', 'addonCheck.js',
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
