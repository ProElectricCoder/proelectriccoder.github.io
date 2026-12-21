import { BUILTIN_ENGINES } from './engines.js';
import { WEATHER_TTL_MS, validWeather, renderWeatherBody, fetchForecast, geocodeCity } from './weather.js';
import { startLiveBackground, LIVE_STYLES } from './liveBg.js';
import { suggest, canSuggest } from './suggest.js';
import { FONT_CHOICES, applyFonts, cleanFontName, installedFonts } from './fonts.js';
import { SOURCE_ORIGIN, FALLBACK_SOURCES, REMOTE_BASE, STAGE_FILE, applyRelease, checkStaged, compareVersions, createUpdateProgress, discardStage, downloadRelease, folderHas, getHandle, packRelease, readBytesFrom, saveHandle, sha256Hex, unpackRelease, writeFileTo, isStoreInstall } from './update-steps.js';
import { reportUpdateError } from './report.js';
import { validateAddonText } from './addonCheck.js';
// Installed from a browser store: the store does the updating, and no code is downloaded (see update-steps.js)
const STORE_BUILD = await isStoreInstall();
if (STORE_BUILD) document.documentElement.dataset.store = '1';
// The gradient engine is the shared ElectronCSS/CubicGradient.js. An extension can only run code stored inside its own folder
// (Chrome blocks code loaded from a website), so a copy ships in this folder as CubicGradient.js and the updater
// refreshes it from the shared file. If the file is ever missing, the background uses a plain two-colour gradient
// and the missing file is fetched again.
let cubicGradient;
let gradientEngineMissing = false;
try { ({ cubicGradient } = await import('./CubicGradient.js')); }
catch (e) {
	console.warn('[NewTab] CubicGradient.js could not be loaded, using a plain gradient until it is restored:', e && e.message);
	gradientEngineMissing = true;
	cubicGradient = ({ direction = 'to bottom right', start = '#000000', end = '#000066' } = {}) => `linear-gradient(${direction}, ${start}, ${end})`;
}

// FireStorm (shared ElectronCSS/FireStorm.js, copied in by the updater like CubicGradient.js). Optional: without it the Firestorm mode shows the plain gradient.
let fireStorm = null;
try { ({ fireStorm } = await import('./FireStorm.js')); } catch (e) { console.warn('[NewTab] FireStorm.js could not be loaded:', e && e.message); }

const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const escSvg = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function badgeSvg(text, color) {
	const t = escSvg(text);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${color}"/><text x="12" y="${t.length > 2 ? 15 : 16}" font-family="Arial, sans-serif" font-size="${t.length > 2 ? 8 : 11}" font-weight="700" text-anchor="middle" fill="#fff">${t}</text></svg>`;
}
function customEngines() {
	const list = lsGet('customEngines', []);
	return (Array.isArray(list) ? list : []).filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.url === 'string' && safeHttpsUrl(e.url) && e.url.includes('%s'))
		.map((e) => {
			const initials = e.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
			let hue = 0; for (const ch of e.name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
			return { id: e.id, name: e.name.slice(0, 30), url: e.url, prefix: String(e.prefix || '').toLowerCase(), custom: true, domain: hostOf(e.url), svg: badgeSvg(initials, `hsl(${hue} 55% 40%)`) };
		});
}
const allEngines = () => [...BUILTIN_ENGINES.map((e) => ({ ...e, svg: e.svg || badgeSvg(e.badge[0], e.badge[1]), domain: e.svg ? null : (e.domain || hostOf(e.url)) })), ...customEngines()];

// Puts an engine's icon into a container: its own logo, or the site's icon with the letter badge as backup
// Turns a fixed piece of markup (our own icons) into nodes. Built with DOMParser, which add-on stores accept.
function markup(html) { const f = document.createDocumentFragment(); f.append(...new DOMParser().parseFromString('<body>' + html, 'text/html').body.childNodes); return f; }
function setEngineIcon(container, engine) {
	const badge = () => markup(engine.svg);
	container.replaceChildren();
	if (!engine.domain) { container.appendChild(badge()); return; }
	const img = el('img', 'engine-icon-img');
	img.alt = ''; img.width = 24; img.height = 24; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
	img.onerror = () => { if (img.isConnected) img.replaceWith(badge()); };
	img.src = SITE_ICON + encodeURIComponent(engine.domain);
	container.appendChild(img);
}
const engineById = (id) => allEngines().find((e) => e.id === id) || allEngines()[0];


let activeShortcutIndex = -1;
let draggedIndex = null;

// GitHub's mark as an inline SVG (white, so it reads on the dark page), so the default shortcut needs no network request.
const GITHUB_ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#fff" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>');
// The website shortcut's icon is built in, so it shows even offline
const SITE_ICON = 'data:image/svg+xml,' + encodeURIComponent("<svg version=\"1.1\" xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"1024\" height=\"1024\" viewBox=\"0,0,16,16\"><g transform=\"translate(-232,-172)\"><g stroke=\"none\" stroke-width=\"0.5\" stroke-miterlimit=\"10\"><path d=\"M232,180c0,-4.41828 3.58172,-8 8,-8c4.41828,0 8,3.58172 8,8c0,1.55905 -0.44597,3.01394 -1.2173,4.24406c0.45439,-0.88739 0.71073,-1.89297 0.71073,-2.95843c0,-3.58985 -2.91015,-6.5 -6.5,-6.5c-3.58985,0 -6.5,2.91015 -6.5,6.5c0,3.58985 2.91015,6.5 6.5,6.5c0.48573,0 0.95901,-0.05328 1.41433,-0.15431c-0.75989,0.23952 -1.56875,0.36868 -2.40777,0.36868c-4.41828,0 -8,-3.58172 -8,-8z\" fill=\"#00ffff\"/><path d=\"M235.53655,181.24252c0,-3.03757 2.46243,-5.5 5.5,-5.5c3.03757,0 5.5,2.46243 5.5,5.5c0,0.56904 -0.08642,1.11791 -0.24685,1.63417c0.00059,-0.02828 0.00089,-0.05664 0.00089,-0.08507c0,-2.20914 -1.79086,-4 -4,-4c-2.20914,0 -4,1.79086 -4,4c0,1.95067 1.39631,3.57521 3.24396,3.92865c-0.16403,0.01472 -0.33014,0.02224 -0.498,0.02224c-3.03757,0 -5.5,-2.46243 -5.5,-5.5z\" fill=\"#00ffff\"/><path d=\"M239.21682,182.71786c0,-1.65685 1.34315,-3 3,-3c1.65685,0 3,1.34315 3,3c0,1.65685 -1.34315,3 -3,3c-1.65685,0 -3,-1.34315 -3,-3z\" fill=\"#0000ff\"/></g></g></svg><!--rotationCenter:8:8-->");
const OLD_GITHUB_ICON = 'https://www.google.com/s2/favicons?sz=64&domain=github.com';

// Shortcuts a fresh install starts with. "builtin" keeps them out of the suggestion cards: GitHub only counts
// as a coding-site shortcut when the person adds it themselves.
const DEFAULT_SHORTCUTS = [
	{ name: 'GitHub', url: 'https://github.com', icon: GITHUB_ICON, builtin: true },
	{ name: 'CodeQuasar', url: 'https://proelectriccoder.pages.dev', icon: SITE_ICON, builtin: true }
];
if (localStorage.getItem('shortcuts') === null) localStorage.setItem('shortcuts', JSON.stringify(DEFAULT_SHORTCUTS));
else {   // installs from before: swap the built-in GitHub shortcut's Google icon for the inline one
	try {
		const list = JSON.parse(localStorage.getItem('shortcuts'));
		let changed = false;
		for (const x of Array.isArray(list) ? list : []) {
			if (!x || !x.builtin) continue;
			if (x.icon === OLD_GITHUB_ICON) { x.icon = GITHUB_ICON; changed = true; }
			if (x.url === 'https://proelectriccoder.pages.dev' && x.icon === 'https://proelectriccoder.pages.dev/Favicon.svg') { x.icon = SITE_ICON; if (x.name === 'ProElectricCoder') x.name = 'CodeQuasar'; changed = true; }
		}
		if (changed) localStorage.setItem('shortcuts', JSON.stringify(list));
	} catch { /* leave the stored list alone */ }
}

// ─── Safe JSON parse for shortcuts ───────────────────────────────────────
function safeParseShortcuts() {
	try {
		return JSON.parse(localStorage.getItem('shortcuts') || '[]');
	} catch {
		localStorage.removeItem('shortcuts');
		return [];
	}
}

// ─── Clock ────────────────────────────────────────────────────────────────
// Clock options: 24-hour time, seconds, size (saved as clock24 / clockSeconds / clockSize)
const clockOpts = { h24: false, seconds: true, size: 48 };
function loadClockOpts() {
	clockOpts.h24 = localStorage.getItem('clock24') === '1';
	clockOpts.seconds = localStorage.getItem('clockSeconds') !== '0';
	const n = Number(localStorage.getItem('clockSize'));
	clockOpts.size = Number.isFinite(n) && n >= 28 && n <= 96 ? n : 48;
	document.documentElement.style.setProperty('--clock-size', clockOpts.size + 'px');
}
loadClockOpts();
function updateClock() {
	const now = new Date();
	let hours = now.getHours();
	const minutes = String(now.getMinutes()).padStart(2, '0');
	const seconds = String(now.getSeconds()).padStart(2, '0');
	const ampm = hours >= 12 ? 'PM' : 'AM';
	if (!clockOpts.h24) hours = hours % 12 || 12; else hours = String(hours).padStart(2, '0');
	document.getElementById('clock').textContent = `${hours}:${minutes}${clockOpts.seconds ? ':' + seconds : ''}${clockOpts.h24 ? '' : ' ' + ampm}`;
	document.getElementById('date').textContent = now.toLocaleDateString('default', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
}

// ─── Engine ───────────────────────────────────────────────────────────────
function setEngine(engineKey) {
	const engine = engineById(engineKey);
	document.getElementById('userQuery').placeholder = `Search ${engine.name}...`;
	previewedEngine = engine.id;
	setEngineIcon(document.getElementById('currentEngineIconWrapper'), engine);
	localStorage.setItem('preferredEngine', engine.id);
	buildEngineMenu();
}

// Dropdown on the search bar, rebuilt whenever the engine list changes
function buildEngineMenu() {
	const menu = document.getElementById('engineDropdown');
	const current = engineById(localStorage.getItem('preferredEngine') || 'google').id;
	menu.replaceChildren(...allEngines().map((e) => {
		const item = el('div', 'dropdown-item');
		const icon = el('span', 'engine-menu-icon'); setEngineIcon(icon, e);
		item.append(icon, document.createTextNode(e.name));
		if (e.id === current) item.style.fontWeight = '700';
		item.onclick = () => { setEngine(e.id); menu.classList.remove('show'); document.getElementById('userQuery').focus(); };
		return item;
	}));
}

// "yt cats" searches YouTube for "cats" without changing the saved engine
function resolveSearch(raw) {
	const m = /^(\S+)\s+(.+)$/.exec(raw.trim());
	if (m) {
		const hit = allEngines().find((e) => e.prefix && e.prefix === m[1].toLowerCase());
		if (hit) return { engine: hit, query: m[2], viaPrefix: true };
	}
	return { engine: engineById(localStorage.getItem('preferredEngine') || 'google'), query: raw.trim(), viaPrefix: false };
}
let previewedEngine = null;
function previewEngineIcon() {
	const r = resolveSearch(document.getElementById('userQuery').value);
	if (previewedEngine === r.engine.id) return;
	previewedEngine = r.engine.id;
	setEngineIcon(document.getElementById('currentEngineIconWrapper'), r.engine);
}

// ─── Settings → Search engines ───
function renderEngineSettings() {
	const box = document.getElementById('engineList');
	box.replaceChildren(...allEngines().map((e) => {
		const row = el('div', 'engine-row');
		const icon = el('span', 'engine-row-icon'); setEngineIcon(icon, e);
		const name = el('span', 'engine-row-name', e.name);
		const pre = el('span', 'engine-row-prefix', e.prefix ? e.prefix + ' ␣' : '');
		row.append(icon, name, pre);
		if (e.custom) {
			const del = el('button', 'engine-row-del', '×');
			del.title = 'Remove ' + e.name;
			del.onclick = () => {
				lsSet('customEngines', customEngines().filter((x) => x.id !== e.id).map(({ id, name, url, prefix }) => ({ id, name, url, prefix })));
				if (localStorage.getItem('preferredEngine') === e.id) setEngine('google');
				renderEngineSettings(); buildEngineMenu();
			};
			row.appendChild(del);
		}
		return row;
	}));
}
function addCustomEngine() {
	const status = document.getElementById('engineAddStatus');
	const name = document.getElementById('engineNameInput').value.trim().slice(0, 30);
	const url = document.getElementById('engineUrlInput').value.trim();
	const prefix = document.getElementById('enginePrefixInput').value.trim().toLowerCase();
	if (!name) { status.textContent = 'Give the engine a name'; return; }
	if (!safeHttpsUrl(url) || url.split('%s').length !== 2) { status.textContent = 'Use an https:// address with %s exactly once, where the search words go'; return; }
	if (prefix && !/^[a-z0-9]{1,8}$/.test(prefix)) { status.textContent = 'Shortcut: 1–8 letters or numbers'; return; }
	if (prefix && allEngines().some((e) => e.prefix === prefix)) { status.textContent = `The shortcut "${prefix}" is already used`; return; }
	const list = customEngines();
	if (list.length >= 20) { status.textContent = 'Up to 20 custom engines'; return; }
	const id = 'c' + Date.now().toString(36);
	lsSet('customEngines', [...list, { id, name, url, prefix }].map(({ id, name, url, prefix }) => ({ id, name, url, prefix })));
	['engineNameInput', 'engineUrlInput', 'enginePrefixInput'].forEach((i) => { document.getElementById(i).value = ''; });
	status.textContent = `Added ${name}`;
	renderEngineSettings(); buildEngineMenu();
}

// ─── Background / cubicGradient ───────────────────────────────────────────
// Built-in picture backgrounds drawn with CSS only (no image files). Each is a stack of gradient layers.
const BG_PRESETS = [
	{ id: 'aurora', name: 'Aurora', css: 'radial-gradient(circle at 0% 100%, #4ff0d8 0, transparent 55%), radial-gradient(circle at 100% 0%, #ff5ee0 0, transparent 50%), radial-gradient(circle at 55% 45%, #b25be8 0, transparent 60%), linear-gradient(135deg, #4f5bd5, #8e54d8)' },
	{ id: 'neon', name: 'Neon night', css: 'radial-gradient(circle at 12% 18%, rgba(0,255,255,0.65) 0, transparent 38%), radial-gradient(circle at 88% 22%, rgba(150,60,255,0.7) 0, transparent 44%), radial-gradient(circle at 55% 95%, rgba(10,70,255,0.75) 0, transparent 52%), radial-gradient(circle at 30% 70%, rgba(0,120,255,0.35) 0, transparent 40%), #000' },
	{ id: 'sunset', name: 'Sunset', css: 'radial-gradient(circle at 20% 100%, #ffb347 0, transparent 55%), radial-gradient(circle at 85% 80%, #ff5f7e 0, transparent 50%), radial-gradient(circle at 70% 0%, #7b4dff 0, transparent 55%), linear-gradient(180deg, #3b1d78, #c2437a)' },
	{ id: 'ocean', name: 'Ocean', css: 'radial-gradient(circle at 85% 10%, #3be6d3 0, transparent 45%), radial-gradient(circle at 10% 90%, #1a6dff 0, transparent 55%), radial-gradient(circle at 60% 70%, #0a3d91 0, transparent 60%), linear-gradient(160deg, #031a3a, #06306b)' },
	{ id: 'forest', name: 'Forest', css: 'radial-gradient(circle at 15% 15%, #7be08a 0, transparent 40%), radial-gradient(circle at 90% 85%, #12a37f 0, transparent 50%), radial-gradient(circle at 50% 55%, #0b5c4a 0, transparent 60%), linear-gradient(150deg, #04261f, #0a4a3a)' },
	{ id: 'graphite', name: 'Graphite', css: 'radial-gradient(circle at 20% 15%, rgba(255,255,255,0.18) 0, transparent 40%), radial-gradient(circle at 85% 90%, rgba(120,140,170,0.35) 0, transparent 50%), linear-gradient(145deg, #1b1f27, #3a4150)' }
];
const bgPreset = () => BG_PRESETS.find((p) => p.id === localStorage.getItem('bgPreset')) || null;

let currentGradient = '#000000';
let bgImageSrc = null;        // object URL (picked file) or https URL
let bgObjectUrl = null;

// ─── Gradient and FireStorm settings ───
// Each lives in one saved entry (bgGradient, bgFire) instead of several loose ones. The old names (bgTop, bgFireSeed …) are still what the rest
// of the code and the backup files use: settingGet / settingSet / settingDel turn them into a field of the right entry. Older copies are moved over once.
const BG_GROUPS = { bgGradient: { bgCustom: 'custom', bgTop: 'top', bgBottom: 'bottom', bgDirection: 'direction', bgPower: 'power', bgSteps: 'steps' },
	bgFire: { bgFireSteps: 'steps', bgFireChaos: 'chaos', bgFireDaily: 'daily', bgFireSeed: 'seed' } };
const BG_HOME = {}; for (const [g, m] of Object.entries(BG_GROUPS)) for (const [k, f] of Object.entries(m)) BG_HOME[k] = [g, f];
function bgRead(g) { try { const v = JSON.parse(localStorage.getItem(g)); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
function bgMigrate() {
	try {
		for (const [g, m] of Object.entries(BG_GROUPS)) {
			const old = Object.keys(m).filter((k) => localStorage.getItem(k) !== null);
			if (!old.length) continue;
			const o = bgRead(g);
			for (const k of old) { if (!(m[k] in o)) o[m[k]] = localStorage.getItem(k); localStorage.removeItem(k); }
			localStorage.setItem(g, JSON.stringify(o));
		}
	} catch { /* storage blocked: the page then runs on its defaults */ }
}
bgMigrate();
const settingGet = (k) => { const h = BG_HOME[k]; if (!h) return localStorage.getItem(k); const v = bgRead(h[0])[h[1]]; return v === undefined ? null : String(v); };
const settingSet = (k, v) => { const h = BG_HOME[k]; if (!h) return localStorage.setItem(k, v); const o = bgRead(h[0]); o[h[1]] = String(v); localStorage.setItem(h[0], JSON.stringify(o)); };
const settingDel = (k) => {
	const h = BG_HOME[k]; if (!h) return localStorage.removeItem(k);
	const o = bgRead(h[0]); if (!(h[1] in o)) return;
	delete o[h[1]]; Object.keys(o).length ? localStorage.setItem(h[0], JSON.stringify(o)) : localStorage.removeItem(h[0]);
};
const currentTheme = () => {
	const t = localStorage.getItem('theme') || 'dark';
	return t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
};
// Default gradient follows the theme until the person picks their own colours
const bgDefaults = () => currentTheme() === 'light' ? { top: '#ffffff', bottom: '#bcd2ff' } : { top: '#000000', bottom: '#000066' };
const bgIsCustom = () => settingGet('bgCustom') === '1' ||
	((settingGet('bgTop') ?? '#000000') !== '#000000' || (settingGet('bgBottom') ?? '#000066') !== '#000066');
const bgMode = () => {
	const m = localStorage.getItem('bgMode');
	if (m === 'live') { localStorage.setItem('bgMode', 'fire'); localStorage.setItem('bgLive', '1'); return 'fire'; }   // the old "Animated" type is now a layer on top of any background
	return m === 'picture' || m === 'fire' ? m : 'gradient';
};
const liveOn = () => localStorage.getItem('bgLive') === '1';

// Paints either the gradient or the picture (with a dimming layer so text stays readable)
function paintBackground() {
	const layer = bgLayer();
	paintFire(bgMode() === 'fire');
	paintLive(liveOn());
	if (bgMode() === 'picture' && (bgImageSrc || bgPreset())) {
		const dim = (parseInt(localStorage.getItem('bgDim') ?? '35', 10) || 0) / 100;
		const tint = currentTheme() === 'light' ? '255,255,255' : '0,0,0';
		const veil = `linear-gradient(rgba(${tint},${dim}), rgba(${tint},${dim}))`;
		if (bgImageSrc) {
			// A real <img> (not a CSS background): it is requested without a referrer, like the other pictures here.
			// Chrome ignores the no-referrer setting for CSS pictures, and some hosts show a logo instead of the picture when a referrer is sent.
			document.body.style.background = currentTheme() === 'light' ? '#fff' : '#000';
			if (layer.img.getAttribute('src') !== bgImageSrc) {
				layer.img.onerror = () => { layer.img.removeAttribute('src'); layer.root.hidden = true; document.body.style.background = currentGradient; };
				layer.img.src = bgImageSrc;
			}
			layer.veil.style.background = veil;
			layer.root.hidden = false;
		} else {
			layer.root.hidden = true;
			document.body.style.background = `${veil}, ${bgPreset().css}`;
		}
	} else {
		layer.root.hidden = true;
		document.body.style.background = currentGradient;   // also the base under the animated background
	}
}

// Firestorm background (ElectronCSS/FireStorm.js): strips of the gradient's Start and End colours over the gradient
let fireOff = null;
function fireSeed() {
	if (settingGet('bgFireDaily') === '1') return 'day-' + new Date().toISOString().slice(0, 10);   // the same for everybody on the same (UTC) day
	let s = settingGet('bgFireSeed'); if (!s) { s = String(Math.random()).slice(2, 10); settingSet('bgFireSeed', s); }
	return s;
}
function paintFire(on) {
	if (fireOff) { fireOff(); fireOff = null; }
	if (!on || !fireStorm) return;
	const start = document.getElementById('bgTopInput').value, end = document.getElementById('bgBottomInput').value;
	try {
		fireOff = fireStorm({ direction: document.getElementById('bgDirectionInput').value, from: start, to: end,
			steps: parseInt(settingGet('bgFireSteps') || '8', 10), chaos: parseInt(settingGet('bgFireChaos') || '60', 10) / 100, seed: fireSeed(), target: 'body' });
		const fl = document.getElementById('electroncss-firestorm'); if (fl) fl.style.zIndex = '-2';   // under the animated layer
	} catch (e) { console.warn('[NewTab] Firestorm failed:', e.message); }
}

// Animated background (liveBg.js): one canvas over the gradient, behind the page
let liveCanvas = null, liveRun = null;
function paintLive(on) {
	if (!on) { if (liveRun) { liveRun.stop(); liveRun = null; } if (liveCanvas) liveCanvas.hidden = true; return; }
	const opts = { style: localStorage.getItem('bgLiveStyle') || 'dots', color: localStorage.getItem('bgLiveColor') || '#6ea8ff' };
	if (!liveCanvas) { liveCanvas = document.createElement('canvas'); liveCanvas.id = 'liveBg'; liveCanvas.setAttribute('aria-hidden', 'true'); document.body.prepend(liveCanvas); }
	liveCanvas.hidden = false;
	if (liveRun) liveRun.set(opts); else liveRun = startLiveBackground(liveCanvas, opts);
}

// Two fixed layers behind the page: the picture and a dimming veil over it
let bgLayerEls = null;
function bgLayer() {
	if (bgLayerEls) return bgLayerEls;
	const root = document.createElement('div');
	root.id = 'bgLayer'; root.hidden = true; root.setAttribute('aria-hidden', 'true');
	const img = document.createElement('img');
	img.alt = ''; img.referrerPolicy = 'no-referrer'; img.decoding = 'async';
	const veil = document.createElement('div'); veil.className = 'bg-veil';
	root.append(img, veil);
	document.body.prepend(root);
	return (bgLayerEls = { root, img, veil });
}

// Picture storage: a chosen file lives in IndexedDB (too big for localStorage); a web address is kept as text
function bgDb() {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open('NewTabBgDB', 1);
		req.onupgradeneeded = () => req.result.createObjectStore('bg');
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}
async function bgDbGet() {
	try {
		const db = await bgDb();
		return await new Promise((res) => { const r = db.transaction('bg').objectStore('bg').get('image'); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); });
	} catch { return null; }
}
async function bgDbSet(blob) {
	const db = await bgDb();
	await new Promise((res, rej) => {
		const tx = db.transaction('bg', 'readwrite');
		blob ? tx.objectStore('bg').put(blob, 'image') : tx.objectStore('bg').delete('image');
		tx.oncomplete = res; tx.onerror = () => rej(tx.error);
	});
}

async function loadPictureSource() {
	if (bgObjectUrl) { URL.revokeObjectURL(bgObjectUrl); bgObjectUrl = null; }
	const preset = bgPreset();
	const url = preset ? null : safeHttpsUrl(localStorage.getItem('bgImageUrl'));
	if (preset) bgImageSrc = null;
	else if (url) bgImageSrc = url;
	else {
		const blob = await bgDbGet();
		bgImageSrc = blob ? (bgObjectUrl = URL.createObjectURL(blob)) : null;
	}
	document.getElementById('bgPictureStatus').textContent = preset ? `Using the ${preset.name} preset` : bgImageSrc ? (url ? 'Using a web address' : 'Using your chosen picture') : 'No picture chosen';
	document.querySelectorAll('#bgPresetGrid button').forEach((b) => b.classList.toggle('selected', b.dataset.id === preset?.id));
	document.getElementById('bgImageUrlInput').value = url || '';
	paintBackground();
}

function syncBackgroundMode() {
	const mode = bgMode();
	document.getElementById('bgModeInput').value = mode;
	document.getElementById('bgPictureBox').hidden = mode !== 'picture';
	document.getElementById('bgLiveOn').checked = liveOn();
	document.getElementById('bgLiveOpts').hidden = !liveOn();
	document.getElementById('bgCubicBox').hidden = mode === 'fire';   // power and steps belong to CubicGradient; FireStorm only uses the colours and direction
	document.getElementById('bgFireBox').hidden = mode !== 'fire';
	document.getElementById('bgGradientBox').hidden = mode === 'picture';   // the animation is drawn over the gradient colours
	if (mode === 'picture') loadGallery();
	const dim = localStorage.getItem('bgDim') ?? '35';
	document.getElementById('bgDimInput').value = dim;
	document.getElementById('bgDimValue').textContent = dim + '%';
}

function applyTheme() {
	document.documentElement.dataset.theme = currentTheme();
	document.getElementById('themeInput').value = localStorage.getItem('theme') || 'dark';
	loadBackground();   // an untouched default gradient switches with the theme; custom colours are kept
}

function applyGradient(fromUser = true) {
	const start     = document.getElementById('bgTopInput').value;
	const end       = document.getElementById('bgBottomInput').value;
	const direction = document.getElementById('bgDirectionInput').value;
	const power     = parseFloat(document.getElementById('bgPowerInput').value);
	const steps     = parseInt(document.getElementById('bgStepsInput').value, 10);
	currentGradient = cubicGradient({ direction, start, end, steps, power });
	paintBackground();
	if (fromUser === true) {   // only a real edit counts as "custom"; loading must not overwrite theme defaults
		settingSet('bgCustom',    '1');
		settingSet('bgTop',       start);
		settingSet('bgBottom',    end);
		settingSet('bgDirection', direction);
		settingSet('bgPower',     power);
		settingSet('bgSteps',     steps);
	}
	// Logo follows the background palette when "match background" is on
	if (logoMatchToggle.checked) refreshLogo();
}

function loadBackground() {
	const custom    = bgIsCustom();
	const start     = (custom && settingGet('bgTop'))    || bgDefaults().top;
	const end       = (custom && settingGet('bgBottom')) || bgDefaults().bottom;
	const direction = settingGet('bgDirection') || 'to bottom right';
	const power     = settingGet('bgPower')     || '3';
	const steps     = settingGet('bgSteps')     || '20';
	document.getElementById('bgTopInput').value          = start;
	document.getElementById('bgBottomInput').value       = end;
	document.getElementById('bgDirectionInput').value    = direction;
	document.getElementById('bgPowerInput').value        = power;
	document.getElementById('bgStepsInput').value        = steps;
	document.getElementById('bgPowerValue').textContent  = power;
	document.getElementById('bgStepsValue').textContent  = steps;
	applyGradient(false);
}

function resetBackground() {
	['bgCustom', 'bgTop', 'bgBottom', 'bgDirection', 'bgPower', 'bgSteps'].forEach((k) => settingDel(k));
	document.getElementById('bgTopInput').value          = bgDefaults().top;
	document.getElementById('bgBottomInput').value       = bgDefaults().bottom;
	document.getElementById('bgDirectionInput').value    = 'to bottom right';
	document.getElementById('bgPowerInput').value        = '3';
	document.getElementById('bgStepsInput').value        = '20';
	document.getElementById('bgPowerValue').textContent  = '3';
	document.getElementById('bgStepsValue').textContent  = '20';
	applyGradient(false);
}

// ─── Logo colours ─────────────────────────────────────────────────────────
// The logo SVG is fetched, recoloured as text, and inlined so its two colours
// (outline + fill) can be changed from settings. Colours are detected from the
// SVG itself: the first distinct paint colour in the file is treated as the
// fill, the second as the outline. LOGO_SWAP_ROLES flips that for this logo,
// where the file lists fill (#0ff) before stroke (#03A).
const LOGO_SRC = 'ProElectricCoder-logo-website-2.svg';
// Same artwork, used for the browser tab icon so it always matches the logo colours
const FAVICON_SRC = 'ProElectricCoder-logo-website-1.svg';
// Flip if the outline and fill controls come out the wrong way round.
const LOGO_SWAP_ROLES = true;

const logoSlot         = document.getElementById('logoSlot');
const logoMatchToggle  = document.getElementById('logoMatchToggle');
const logoOutlineInput = document.getElementById('logoOutlineInput');
const logoFillInput    = document.getElementById('logoFillInput');
const tabIcon          = document.getElementById('tabIcon');

// Matches fill / stroke / stop-color in attributes, inline styles and <style> blocks
const LOGO_PAINT_RE = /\b(fill|stroke|stop-color)(\s*[:=]\s*["']?)(rgba?\([^)]*\)|[^"';}\s]+)/gi;
const LOGO_NON_COLOURS = new Set(['none', 'transparent', 'currentcolor', 'inherit', 'initial', 'unset', 'context-fill', 'context-stroke']);

let logoSvgText = null;
let logoKeys = [];                                  // [outlineKey, fillKey] (normalised paint values)
let logoOriginal = { outline: '#ffffff', fill: '#ffffff' };
let faviconSvgText = null;
let faviconKeys = [];

const pickRoleKeys = (keys) => LOGO_SWAP_ROLES ? keys.slice(0, 2).reverse() : keys.slice(0, 2);

function isLogoColour(v) {
	v = v.trim().toLowerCase();
	return v !== '' && !v.startsWith('url(') && !LOGO_NON_COLOURS.has(v);
}

function normalisePaint(v) {
	v = v.trim().toLowerCase();
	const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
	return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : v;
}

// Any CSS colour → #rrggbb (needed because <input type="color"> only accepts hex)
function toHex(css) {
	const el = document.createElement('span');
	el.style.color = css;
	document.body.appendChild(el);
	const rgb = getComputedStyle(el).color;
	el.remove();
	const nums = rgb.match(/\d+(\.\d+)?/g);
	if (!nums) return '#ffffff';
	return '#' + nums.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('');
}

function detectLogoPaints(text) {
	const keys = [];
	const firstRaw = {};
	text.replace(LOGO_PAINT_RE, (m, prop, sep, val) => {
		if (!isLogoColour(val)) return m;
		const key = normalisePaint(val);
		if (!keys.includes(key)) { keys.push(key); firstRaw[key] = val.trim(); }
		return m;
	});
	return { keys, firstRaw };
}

function recolorSvg(text, [outlineKey, fillKey], outline, fill) {
	return text.replace(LOGO_PAINT_RE, (m, prop, sep, val) => {
		if (!isLogoColour(val)) return m;
		const key = normalisePaint(val);
		if (key === outlineKey) return prop + sep + outline;
		if (key === fillKey)    return prop + sep + fill;
		return m;
	});
}

function currentLogoColours() {
	if (logoMatchToggle.checked) {
		// Match mode: outline = background start colour, fill = background end colour
		return {
			outline: document.getElementById('bgTopInput').value,
			fill:    document.getElementById('bgBottomInput').value
		};
	}
	return { outline: logoOutlineInput.value, fill: logoFillInput.value };
}

// Parses SVG text into a root <svg> that has a viewBox (so it can scale), or null if it isn't valid SVG
function parseSvg(text) {
	const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
	if (svg.nodeName === 'parsererror' || svg.querySelector('parsererror')) return null;
	if (!svg.hasAttribute('viewBox')) {
		const w = parseFloat(svg.getAttribute('width'));
		const h = parseFloat(svg.getAttribute('height'));
		if (w && h) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
	}
	return svg;
}

function refreshLogo() {
	if (!logoSvgText) return;
	const { outline, fill } = currentLogoColours();
	const svg = parseSvg(recolorSvg(logoSvgText, logoKeys, outline, fill));
	if (svg) {
		// Scale like the old <img class="logo"> did
		svg.removeAttribute('width');
		svg.removeAttribute('height');
		svg.setAttribute('class', 'logo');
		svg.setAttribute('role', 'img');
		svg.setAttribute('aria-label', 'Logo');
		logoSlot.replaceChildren(document.importNode(svg, true));
	}
	refreshFavicon();
}

// The tab icon is the same artwork, so it follows the same colours
function refreshFavicon() {
	if (!faviconSvgText || !tabIcon) return;
	const { outline, fill } = currentLogoColours();
	const svg = parseSvg(recolorSvg(faviconSvgText, faviconKeys, outline, fill));
	if (!svg) return;
	tabIcon.type = 'image/svg+xml';
	tabIcon.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

function syncLogoControls() {
	const match = logoMatchToggle.checked;
	logoOutlineInput.disabled = match;
	logoFillInput.disabled    = match;
}

function setLogoControlsEnabled(enabled) {
	logoMatchToggle.disabled  = !enabled;
	document.getElementById('logoResetBtn').disabled = !enabled;
	if (enabled) syncLogoControls();
	else { logoOutlineInput.disabled = true; logoFillInput.disabled = true; }
}

async function loadLogo() {
	setLogoControlsEnabled(false);
	try {
		const [res, favRes] = await Promise.all([fetch(LOGO_SRC), fetch(FAVICON_SRC).catch(() => null)]);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		logoSvgText = await res.text();
		if (favRes && favRes.ok) {
			faviconSvgText = await favRes.text();
			faviconKeys = pickRoleKeys(detectLogoPaints(faviconSvgText).keys);
		}

		const { keys, firstRaw } = detectLogoPaints(logoSvgText);
		if (!keys.length) throw new Error('no fill/stroke colours found in SVG');
		logoKeys = pickRoleKeys(keys);

		const [outlineKey, fillKey] = logoKeys;
		logoOriginal = {
			outline: toHex(firstRaw[outlineKey]),
			fill:    toHex(firstRaw[fillKey] || firstRaw[outlineKey])
		};

		logoOutlineInput.value = localStorage.getItem('logoOutline') || logoOriginal.outline;
		logoFillInput.value    = localStorage.getItem('logoFill')    || logoOriginal.fill;
		logoMatchToggle.checked = localStorage.getItem('logoMatchBg') === '1';
		setLogoControlsEnabled(true);
		refreshLogo();
	} catch (e) {
		// Leave the plain <img> in place and keep the controls disabled
		logoSvgText = null;
		console.warn('[NewTab] Logo recolouring unavailable:', e.message);
	}
	logoSlot.classList.add('ready');
}

function resetLogoColours() {
	localStorage.removeItem('logoOutline');
	localStorage.removeItem('logoFill');
	localStorage.removeItem('logoMatchBg');
	logoOutlineInput.value  = logoOriginal.outline;
	logoFillInput.value     = logoOriginal.fill;
	logoMatchToggle.checked = false;
	syncLogoControls();
	refreshLogo();
}

// ─── Shortcuts ────────────────────────────────────────────────────────────
// Adds https:// when the user typed a bare domain such as "youtube.com"
function normalizeUrl(raw) {
	raw = (raw || '').trim();
	if (!raw) return '';
	return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw;
}

// Chrome's built-in favicon cache: chrome-extension://<id>/_favicon/?pageUrl=<encoded>&size=<size>
// (needs the "favicon" permission in manifest.json)
function getFaviconUrl(pageUrl, size = 64) {
	if (!pageUrl || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id) return '';
	const base = chrome.runtime.getURL('/_favicon/');
	return `${base}?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`;
}

function setAdvancedOpen(open) {
	document.getElementById('advancedSection').hidden = !open;
	const btn = document.getElementById('advancedToggle');
	btn.setAttribute('aria-expanded', String(open));
	btn.textContent = open ? 'Advanced ▾' : 'Advanced ▸';
}

function openShortcutModal(index) {
	const sc = safeParseShortcuts();
	const shortcut = index !== undefined ? sc[index] : null;
	document.getElementById('modalTitle').textContent = shortcut ? 'Edit Shortcut' : 'Add Shortcut';
	document.getElementById('editShortcutIndex').value = shortcut ? index : '';
	document.getElementById('shortcutName').value = shortcut ? shortcut.name : '';
	document.getElementById('shortcutUrl').value  = shortcut ? shortcut.url  : '';
	document.getElementById('shortcutIcon').value = shortcut ? (shortcut.icon || '') : '';
	setAdvancedOpen(!!(shortcut && shortcut.icon));   // reveal the icon field only if one is already set
	document.getElementById('addShortcutModal').showModal();
}

function renderShortcuts() {
	const grid = document.getElementById('shortcutsGrid');
	grid.replaceChildren();
	const shortcuts = safeParseShortcuts();

	shortcuts.forEach((s, i) => {
		const url = normalizeUrl(s.url);
		const faviconSrc = getFaviconUrl(url);

		const item = document.createElement('div');
		item.className = 'shortcut-item';
		item.draggable = true;

		const iconWrap = document.createElement('div');
		iconWrap.className = 'shortcut-icon-wrapper';
		const img = document.createElement('img');
		img.className = 'shortcut-icon';
		img.alt = '';
		img.draggable = false;
		const initialSrc = s.icon || faviconSrc;
		if (initialSrc) img.src = initialSrc;
		// A broken custom icon falls back to the favicon cache
		if (s.icon && faviconSrc) img.addEventListener('error', () => { img.src = faviconSrc; }, { once: true });
		iconWrap.appendChild(img);

		const label = document.createElement('span');
		label.className = 'shortcut-label';
		label.textContent = s.name;

		const optionBtn = document.createElement('div');
		optionBtn.className = 'option-btn';
		optionBtn.textContent = '⋮';

		item.append(iconWrap, label, optionBtn);

		item.onclick = () => { if (url) window.open(url); };

		item.addEventListener('dragstart', (e) => {
			draggedIndex = i;
			item.classList.add('dragging');
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData('text/plain', String(i));
		});
		item.addEventListener('dragend', () => {
			draggedIndex = null;
			grid.querySelectorAll('.dragging, .drag-over').forEach(el => el.classList.remove('dragging', 'drag-over'));
		});
		item.addEventListener('dragover', (e) => e.preventDefault());
		item.addEventListener('dragenter', () => {
			if (draggedIndex !== null && draggedIndex !== i) item.classList.add('drag-over');
		});
		item.addEventListener('dragleave', (e) => {
			if (!item.contains(e.relatedTarget)) item.classList.remove('drag-over');
		});
		item.addEventListener('drop', (e) => {
			e.preventDefault();
			if (draggedIndex === null || draggedIndex === i) return;
			const sc = safeParseShortcuts();
			const moved = sc.splice(draggedIndex, 1)[0];
			sc.splice(i, 0, moved);
			localStorage.setItem('shortcuts', JSON.stringify(sc));
			draggedIndex = null;
			renderShortcuts();
		});

		optionBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			activeShortcutIndex = i;
			const menu = document.getElementById('shortcutContextMenu');
			menu.style.display = 'flex';
			menu.style.top = e.clientY + 'px';
			menu.style.left = e.clientX + 'px';
		});
		grid.appendChild(item);
	});

	const add = document.createElement('div');
	add.className = 'add-shortcut-btn';
	add.replaceChildren(markup('<div class="shortcut-icon-wrapper"><svg class="add-plus" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></div><span class="shortcut-label">Add</span>'));
	add.onclick = () => openShortcutModal();
	grid.appendChild(add);
	refreshNewsCard();   // adding or removing a shortcut can make a suggestion appear or go away
}

// Every updater and the "What's new" list live on Ampere's own Updates page
function openUpdatesPage(query = '') {
	if (typeof chrome === 'undefined' || !chrome.runtime?.id) { window.open(REMOTE_BASE + '#update', '_blank', 'noopener'); return; }
	location.href = chrome.runtime.getURL('Updates.html' + query);
}

// ─── Update toast ──────────────────────────────────────────────
// Toast = one line + "Details" button. Details opens a dialog listing every
// release between the old and new version, taken from Changelog.json.
function showUpdateToast(message, onDetails) {
	const existing = document.querySelector('.update-toast');
	if (existing) existing.remove();

	const toast = document.createElement('div');
	toast.className = 'update-toast';

	const text = document.createElement('span');
	text.className = 'update-toast-text';
	text.textContent = '✓ ' + message;
	text.title = message;
	toast.appendChild(text);

	let timer;
	const dismiss = () => {
		clearTimeout(timer);
		toast.classList.remove('show');
		toast.addEventListener('transitionend', () => toast.remove(), { once: true });
		setTimeout(() => toast.remove(), 600);
	};

	if (onDetails) {
		const detailsBtn = document.createElement('button');
		detailsBtn.className = 'update-toast-btn';
		detailsBtn.textContent = 'Details';
		detailsBtn.onclick = () => { dismiss(); onDetails(); };
		toast.appendChild(detailsBtn);
	}

	const closeBtn = document.createElement('button');
	closeBtn.className = 'update-toast-close';
	closeBtn.setAttribute('aria-label', 'Dismiss');
	closeBtn.textContent = '×';
	closeBtn.onclick = dismiss;
	toast.appendChild(closeBtn);

	// Stay put while hovered so there's time to click Details
	toast.addEventListener('mouseenter', () => clearTimeout(timer));
	toast.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 4000); });

	document.body.appendChild(toast);
	requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('show')));
	timer = setTimeout(dismiss, 10000);
}

const isVersionString = (v) => /^\d+(\.\d+)*$/.test(v || '');

function selectReleases(list, from, to) {
	const fromOk = isVersionString(from);
	return list
		.filter(r => r && isVersionString(r.version) && (
			fromOk ? compareVersions(r.version, from) > 0 && compareVersions(r.version, to) <= 0
			       : r.version === to))
		.sort((a, b) => compareVersions(a.version, b.version));   // oldest first
}

async function readChangelog(local) {
	try {
		let json;
		if (local) {
			if (!extDirHandle) return [];
			const fh = await extDirHandle.getFileHandle('Changelog.json');
			json = JSON.parse(await (await fh.getFile()).text());
		} else {
			const res = await fetch(REMOTE_BASE + 'Changelog.json?_=' + Date.now());
			if (!res.ok) return [];
			json = await res.json();
		}
		return Array.isArray(json) ? json : (json.releases || []);
	} catch {
		return [];
	}
}

// notify is { from, to } (new) or a legacy string like "Updated from v1.4.3 to v1.4.4"
function parseNotify(notify) {
	if (!notify) return null;
	if (typeof notify === 'object') return { from: String(notify.from ?? ''), to: String(notify.to ?? '') };
	const text = String(notify);
	const m = /v?(\d+(?:\.\d+)*)\s+to\s+v?(\d+(?:\.\d+)*)/i.exec(text);
	return m ? { from: m[1], to: m[2] } : { text };
}

async function showUpdateNotification(notify) {
	const n = parseNotify(notify);
	if (!n) return;
	if (!n.to) { showUpdateToast(n.text); return; }

	const headline = isVersionString(n.from) ? `Updated v${n.from} → v${n.to}` : `Updated to v${n.to}`;

	// Prefer the Changelog.json that was just written to the folder; fall back to the server
	let releases = selectReleases(await readChangelog(true), n.from, n.to);
	if (!releases.some(r => r.version === n.to)) {
		const remote = selectReleases(await readChangelog(false), n.from, n.to);
		if (remote.length) releases = remote;
	}
	if (!releases.length) { showUpdateToast(headline); return; }

	const latest = releases[releases.length - 1];
	const summary = latest.summary || (Array.isArray(latest.details) && latest.details[0]) || '';
	let line = summary ? `${headline} · ${summary}` : headline;
	if (releases.length > 1) line += ` (+${releases.length - 1} more)`;
	showUpdateToast(line, () => openUpdatesPage());
}

// ─── "Update available" notice (bottom right) ──────────────────────────────
// Shown whenever the server has a newer version than the one installed, even with auto-update off (same idea as the
// banner on the download page). Update installs it now when the folder is linked, otherwise opens the download page.
// "Later" hides the notice for a day. The server is asked at most once an hour.
//
// "Installed" means the manifest.json in the folder, not the version Chrome has loaded: after an update from the download
// page the files are new but Chrome keeps the old manifest until the extension is reloaded. In that case the notice
// offers a reload instead of announcing an update that is already on disk.
const NOTICE_KEY = 'ampere-update-notice';
const NOTICE_CHECK_EVERY_MS = 60 * 60 * 1000;
const NOTICE_SNOOZE_MS = 24 * 60 * 60 * 1000;

function readNoticeState() {
	try { const v = JSON.parse(localStorage.getItem(NOTICE_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function writeNoticeState(state) {
	try { localStorage.setItem(NOTICE_KEY, JSON.stringify(state)); } catch { /* storage unavailable: the notice just shows again next time */ }
}

// The version of the files in the extension folder (null if it cannot be read)
async function readInstalledVersion() {
	try {
		const res = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
		if (res.ok) { const v = (await res.json()).version; if (isVersionString(v)) return v; }
	} catch { /* fall through */ }
	return null;
}

// A version Ampere went back from (set by the Updates page; cleared when you choose to try it again or a newer one installs)
async function isSkippedVersion(v) {
	try { return (await chrome.storage.local.get('ampere-skip'))['ampere-skip'] === v; } catch { return false; }
}

async function checkUpdateNotice() {
	if (STORE_BUILD) return;
	const running = typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
	if (!isVersionString(running)) return;
	const installed = (await readInstalledVersion()) || running;
	const state = readNoticeState();
	const snoozed = (key) => state.snoozed && state.snoozed.key === key && state.snoozed.until > Date.now();

	// New files are on disk but Chrome is still running the old version
	if (compareVersions(installed, running) > 0) {
		if (!snoozed('reload-' + installed)) showReloadNotice(running, installed);
		return;
	}

	let data = null;
	if (extDirHandle) {
		data = await readUpdatesJson();
		if (data.autoUpdate) return;   // auto-update installs it by itself
	}
	let latest = state.latest;
	if (!isVersionString(latest) || Date.now() - (state.checkedAt || 0) > NOTICE_CHECK_EVERY_MS) {
		const res = await fetch(REMOTE_BASE + 'manifest.json?_=' + Date.now());
		if (!res.ok) return;
		latest = (await res.json()).version;
		if (!isVersionString(latest)) return;
		state.latest = latest; state.checkedAt = Date.now();
		writeNoticeState(state);
	}
	if (compareVersions(latest, installed) <= 0) return;
	if (await isSkippedVersion(latest)) return;
	if (snoozed('update-' + latest)) return;
	await showUpdateAvailable(installed, latest, data);
}

// Notices live in one stack in the bottom right corner, above the news card while it is showing.
let noticeStack = null, noticeWatcher = null;
function getNoticeStack() {
	if (noticeStack && noticeStack.isConnected) return noticeStack;
	noticeStack = document.createElement('div');
	noticeStack.className = 'notice-stack';
	document.body.appendChild(noticeStack);
	const newsCard = document.getElementById('newsCard');
	const place = () => { noticeStack.style.bottom = (24 + (newsCard && !newsCard.hidden ? newsCard.offsetHeight + 12 : 0)) + 'px'; };
	place();
	noticeWatcher?.disconnect();
	if (newsCard && typeof ResizeObserver !== 'undefined') { noticeWatcher = new ResizeObserver(place); noticeWatcher.observe(newsCard); }
	return noticeStack;
}

// The small card in the bottom right corner. Returns the pieces so the caller can add its own buttons.
// A new notice replaces an older one of the same kind. Pass `timeout` (ms) to close it by itself.
function createNotice(titleText, bodyText, snoozeKey, { kind = 'update', timeout = 0 } = {}) {
	document.querySelectorAll('.update-notice').forEach((n) => { if (n.dataset.kind === kind) n.remove(); });
	const box = document.createElement('div');
	box.className = 'update-notice';
	box.dataset.kind = kind;
	box.setAttribute('role', 'status');
	const title = document.createElement('div'); title.className = 'update-notice-title'; title.textContent = titleText;
	const text = document.createElement('div'); text.className = 'update-notice-text'; text.textContent = bodyText;
	const actions = document.createElement('div'); actions.className = 'update-notice-actions';
	let closeTimer = null;
	const hide = () => { clearTimeout(closeTimer); box.classList.remove('show'); setTimeout(() => box.remove(), 400); };
	const notice = {
		box, title, text, actions, hide,
		button(label, cls, onClick) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; if (cls) b.className = cls; b.onclick = onClick; actions.appendChild(b); return b; },
		later() { const state = readNoticeState(); state.snoozed = { key: snoozeKey, until: Date.now() + NOTICE_SNOOZE_MS }; writeNoticeState(state); hide(); },
		mount() {
			box.append(title, text, actions);
			getNoticeStack().appendChild(box);
			if (timeout > 0) closeTimer = setTimeout(hide, timeout);
			requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('show')));
		}
	};
	return notice;
}

// Reloads the extension. Chrome leaves the page that asked for it showing nothing useful, so a note is left for background.js,
// which puts an Ampere new tab back in that tab (or opens one) as soon as the extension is running again.
async function reloadExtension() {
	if (typeof chrome === 'undefined' || !chrome.runtime?.reload) { location.reload(); return; }
	try {
		const tab = chrome.tabs?.getCurrent ? await chrome.tabs.getCurrent() : null;
		await chrome.storage.local.set({ 'ampere-reopen': { at: Date.now(), tabId: tab?.id ?? null } });
	} catch { /* reload anyway */ }
	chrome.runtime.reload();
}

function showReloadNotice(running, installed) {
	const n = createNotice('Reload to finish updating', `Ampere v${installed} is installed, but Chrome is still running v${running}.`, 'reload-' + installed);
	n.button('Reload extension', 'primary', () => {
		n.title.textContent = 'Reloading…';
		try { reloadExtension(); } catch (e) { n.title.textContent = 'Reload failed'; n.text.textContent = 'Open chrome://extensions and press the reload button on Ampere.'; }
	});
	n.button('Later', '', n.later);
	n.mount();
}

async function showUpdateAvailable(installed, latest, data) {
	const releases = selectReleases(await readChangelog(false), installed, latest);
	const latestRelease = releases.find((r) => r.version === latest);
	const n = createNotice('Update available', `v${latest} is ready, you have v${installed}.` + (latestRelease && latestRelease.summary ? ' ' + latestRelease.summary : ''), 'update-' + latest);

	n.button('Update', 'primary', () => openUpdatesPage('?update=1'));
	n.button("What's new", '', () => openUpdatesPage());
	n.button('Later', '', n.later);
	n.mount();
}

let extDirHandle = null;

// ─── Updates.json helpers ─────────────────────────────────────────────────
async function readUpdatesJson() {
	try {
		const fh = await extDirHandle.getFileHandle('Updates.json');
		return JSON.parse(await (await fh.getFile()).text());
	} catch {
		// File missing — return a clean default (will be created on first write)
		return { autoUpdate: false, log: [], notify: null };
	}
}

async function writeUpdatesJson(data) {
	const fh = await extDirHandle.getFileHandle('Updates.json', { create: true });
	const wr = await fh.createWritable();
	await wr.write(JSON.stringify(data, null, '\t'));
	await wr.close();
}

// ─── Installed add-ons shared through the folder ───
// The list of installed add-ons is also kept in Updates.json, inside the extension folder. Another browser that uses
// the same folder picks it up the next time a new tab opens, so add-ons installed in one browser appear in the other.
const folderWritable = async () => { try { return !!extDirHandle && await extDirHandle.queryPermission({ mode: 'readwrite' }) === 'granted'; } catch { return false; } };
async function saveAddonsToFolder() {
	if (!await folderWritable()) return;
	try { const data = await readUpdatesJson(); data.addons = addonsInstalled(); await writeUpdatesJson(data); } catch (e) { console.warn('[Ampere] could not share the add-on list:', e.message); }
}
// Returns true when the list changed here (the extension is then reloading)
async function syncAddonsFromFolder(data) {
	if (!await folderWritable()) return false;
	const here = addonsInstalled();
	const fromFolder = data.addons && typeof data.addons === 'object' && !Array.isArray(data.addons) ? data.addons : null;
	const firstTime = localStorage.getItem('addonsSynced') !== '1';
	if (!fromFolder) { if (Object.keys(here).length) { data.addons = here; await writeUpdatesJson(data); } localStorage.setItem('addonsSynced', '1'); return false; }
	// Only add-ons whose file really is in this folder can be adopted
	let dir = null; try { dir = await extDirHandle.getDirectoryHandle('addons'); } catch { /* none yet */ }
	const there = async (file) => { try { await dir.getFileHandle(file); return true; } catch { return false; } };
	const merged = {};
	for (const [id, m] of Object.entries(fromFolder)) if (isAddonId(id) && m && isAddonFile(m.file) && dir && await there(m.file)) merged[id] = m;
	if (firstTime) for (const [id, m] of Object.entries(here)) if (!merged[id] && isAddonId(id) && m && isAddonFile(m.file) && dir && await there(m.file)) merged[id] = m;   // keep what this browser already had
	localStorage.setItem('addonsSynced', '1');
	if (JSON.stringify(merged) === JSON.stringify(here)) { if (JSON.stringify(merged) !== JSON.stringify(fromFolder)) { data.addons = merged; await writeUpdatesJson(data); } return false; }
	lsSet('addonsInstalled', merged);
	data.addons = merged; await writeUpdatesJson(data);
	await reloadExtension();
	return true;
}

// ─── Silent auto-update on load ───────────────────────────────────────────
// Called once on page load if folder is already linked with permission.
// 1. Checks for a pending notify (written by a previous update) → shows toast + clears it.
// 2. If autoUpdate is on, fetches remote manifest, compares, downloads files, and reloads.
async function silentUpdateCheck() {
	if (STORE_BUILD) return;
	try { chrome.storage?.local?.set({ 'ampere-status': { folder: !!extDirHandle, addons: Object.keys(addonsInstalled()), at: Date.now() } }); } catch { /* not in the extension */ }
	if (!extDirHandle) return;

	try {
		const data = await readUpdatesJson();

		// Step 1: Show any pending notification from a previous update cycle.
		// Cleared first so it can only ever be shown once.
		if (data.notify) {
			const pending = data.notify;
			data.notify = null;
			await writeUpdatesJson(data);
			showUpdateNotification(pending).catch((e) => console.warn('[NewTab] Update toast failed:', e.message));
		}

		// Add-ons installed or removed in another browser using this folder
		if (await syncAddonsFromFolder(data)) return;

		// An interrupted update from last time? Finish it (or clean it up) before anything else.
		if (await resumeStagedUpdate(data)) return;

		// The shared gradient engine is missing from this folder: fetch it once
		if (gradientEngineMissing) await installGradientEngine();

		// Step 2: Auto-update check
		if (!data.autoUpdate) return;

		const remoteRes = await fetch(REMOTE_BASE + 'manifest.json?_=' + Date.now());
		if (!remoteRes.ok) return;
		const remoteMf = await remoteRes.json();

		// Read local version from the installed manifest.json
		const localMfh = await extDirHandle.getFileHandle('manifest.json');
		const localMf = JSON.parse(await (await localMfh.getFile()).text());

		if (compareVersions(remoteMf.version, localMf.version) <= 0) return; // Already up to date
		if (await isSkippedVersion(remoteMf.version)) return;   // went back from this one; it is not installed again by itself

		// Newer version found: the Updates page installs it (tried at most once an hour, so a failure cannot loop)
		let last = 0; try { last = Number(localStorage.getItem('ampere-auto-try')) || 0; } catch { /* no storage */ }
		if (Date.now() - last < 60 * 60 * 1000) return;
		try { localStorage.setItem('ampere-auto-try', String(Date.now())); } catch { /* no storage */ }
		openUpdatesPage('?update=1&auto=1');

	} catch (e) {
		// Silent — don't bother the user if the check fails (offline, server down, etc.)
		console.warn('[NewTab] Auto-update check failed:', e.message);
	}
}

// Bookkeeping once the new files are in place: log it, queue the "what's new" toast, reload the extension
async function finishUpdate(data, from, to, note) {
	data.log.push({ timestamp: new Date().toLocaleString(), from, to, note });
	// If an earlier update is still waiting to be announced, keep its starting version so the notes stack
	const pendingFrom = data.notify && typeof data.notify === 'object' ? data.notify.from : '';
	data.notify = { from: pendingFrom || from, to };
	data.pending = null;
	await writeUpdatesJson(data);
	if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.reload) await reloadExtension();
}

// A leftover new-version.json means an update was interrupted. If it stopped half-way through replacing files
// and the saved copy still checks out, finish the job; otherwise throw it away (the installed files were never touched).
async function resumeStagedUpdate(data) {
	if (!(await folderHas(extDirHandle)(STAGE_FILE))) {
		if (data.pending) { data.pending = null; await writeUpdatesJson(data); }
		return false;
	}
	const p = data.pending;
	const check = await checkStaged(extDirHandle, p?.to);
	if (!p || p.stage !== 'applying' || check.problems.length) {
		console.warn('[NewTab] Discarding an unfinished update:', check.problems.join('; ') || 'it had not started installing');
		await discardStage(extDirHandle);
		if (data.pending) { data.pending = null; await writeUpdatesJson(data); }
		return false;
	}
	await applyRelease(extDirHandle, check.files);
	await discardStage(extDirHandle);
	await finishUpdate(data, p.from, p.to, 'Finished an interrupted update');
	return true;
}

// Fresh copy of the shared gradient engine, for installs that were set up without it
async function installGradientEngine() {
	try {
		const res = await fetch(FALLBACK_SOURCES['CubicGradient.js'], { cache: 'no-cache' });
		const src = res.ok ? await res.text() : '';
		if (!/export\s+function\s+cubicGradient\b/.test(src)) return;
		await writeFileTo(extDirHandle, 'CubicGradient.js', src);
		if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.reload) await reloadExtension();
	} catch (e) { console.warn('[NewTab] Could not install the gradient engine:', e.message); }
}

// ─── Settings sidebar: folder UI ─────────────────────────────────────────
async function checkFolderAccess() {
	if (!extDirHandle) extDirHandle = await getHandle();
	if (!extDirHandle) {
		setFolderBtnState('link');
		return;
	}
	const perm = await extDirHandle.queryPermission({ mode: 'readwrite' });
	if (perm === 'granted') {
		setFolderBtnState('hidden');
		await readFolderDataForSettings();
	} else {
		setFolderBtnState('reconnect');
	}
}

function setFolderBtnState(state) {
	const linkRow   = document.getElementById('linkFolderRow');
	const updateRow = document.getElementById('autoUpdateRow');
	const btn       = document.getElementById('btnLinkFolder');

	if (state === 'hidden') {
		// Folder is fully linked — hide the link row, show the settings row
		linkRow.style.display   = 'none';
		updateRow.style.display = 'block';
	} else if (state === 'link') {
		// No folder linked at all
		linkRow.style.display   = 'flex';
		updateRow.style.display = 'none';
		btn.textContent = 'Link Folder';
	} else if (state === 'reconnect') {
		// Folder was linked but permission expired
		linkRow.style.display   = 'flex';
		updateRow.style.display = 'none';
		btn.textContent = 'Reconnect Folder';
	}
}

async function readFolderDataForSettings() {
	const infoEl = document.getElementById('autoUpdateFolderInfo');
	try {
		// Show installed version
		const mfh = await extDirHandle.getFileHandle('manifest.json');
		const mf = JSON.parse(await (await mfh.getFile()).text());
		infoEl.textContent = `v${mf.version} · linked`;

		// Read Updates.json for toggle state
		const data = await readUpdatesJson();
		document.getElementById('extUpdateToggle').checked = data.autoUpdate;
	} catch (e) {
		infoEl.textContent = 'linked · could not read version';
		document.getElementById('extUpdateToggle').checked = false;
	}
}

async function linkExtensionFolder() {
	const btn = document.getElementById('btnLinkFolder');
	try {
		if (extDirHandle && btn.textContent === 'Reconnect Folder') {
			// User gesture available — safe to requestPermission on existing handle
			const perm = await extDirHandle.requestPermission({ mode: 'readwrite' });
			if (perm === 'granted') {
				setFolderBtnState('hidden');
				await readFolderDataForSettings();
				return;
			}
		}
		// Pick a new folder
		extDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
		await saveHandle(extDirHandle);
		setFolderBtnState('hidden');
		await readFolderDataForSettings();
	} catch (e) {
		if (e.name !== 'AbortError') console.error('Folder link failed:', e);
	}
}

async function toggleAutoUpdate() {
	if (!extDirHandle) return;
	const isOn = document.getElementById('extUpdateToggle').checked;
	try {
		const data = await readUpdatesJson();
		data.autoUpdate = isOn;
		await writeUpdatesJson(data);
	} catch (e) {
		console.error('Failed to write Updates.json:', e);
	}
}

// ─── News: latest updates from my other projects + suggestion cards ───────
// Everything shown comes from News.json on the site, so it can change without an extension update.
// It is fetched while the page runs and never written to disk (it is not in the updater's file list).
const NEWS_URL = 'https://proelectriccoder.pages.dev/Projects/Ampere/News.json';   // served by Cloudflare Pages (not GitHub Pages); CORS comes from /_headers
const NEWS_CHECK_EVERY_MS = 2 * 60 * 1000;   // look for fresh news every 2 minutes while the page is open (a small conditional request)
const NEWS_MAX_AGE_MS = 90 * 1000;           // cached news younger than this is used as it is (kept below the check interval)
let newsData = { posts: [], cards: [] };

const newsEls = {
	btn:    document.getElementById('newsBtn'),
	dot:    document.getElementById('newsDot'),
	panel:  document.getElementById('newsPanel'),
	list:   document.getElementById('newsList'),
	card:   document.getElementById('newsCard'),
	toggle: document.getElementById('newsToggle')
};

const newsEnabled = () => localStorage.getItem('newsEnabled') !== '0';
function lsGet(key, fallback) {
	try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function lsSet(key, value) {
	try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
}

// Only https links, only plain text: nothing from the news file is ever inserted as HTML
function safeHttpsUrl(u) {
	try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : null; } catch { return null; }
}
const clip = (v, n) => String(v ?? '').slice(0, n);

// A contributor's GitHub username (a plain name, or { github: "name" }); shown as a tag with their profile picture
const GITHUB_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// Who made a post, add-on or background: a GitHub username, or { name, avatar, github, url } (not everyone has a GitHub profile).
// Same rules as tools/creator.js. The owner's picture is the site's Favicon.svg.
const OWNER_NAME = 'ProElectricCoder', OWNER_AVATAR = SOURCE_ORIGIN + 'Favicon.svg';
function cleanCreator(a) {
	const o = typeof a === 'string' ? { github: a } : a && typeof a === 'object' ? a : null;
	if (!o) return null;
	const github = typeof o.github === 'string' && GITHUB_USER.test(o.github) ? o.github : '';
	const name = (typeof o.name === 'string' ? o.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) : '') || github;
	if (!name) return null;
	const avatar = safeHttpsUrl(o.avatar) || (github ? (github === OWNER_NAME ? OWNER_AVATAR : `https://github.com/${github}.png?size=64`) : '');
	return { name, avatar: avatar || '', url: safeHttpsUrl(o.url) || (github ? 'https://github.com/' + github : ''), github };
}
const cleanAuthor = cleanCreator;
function devTag(c) {
	if (!c) return null;
	const a = el(c.url ? 'a' : 'span', 'news-dev');
	if (c.url) { a.href = c.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = 'Profile of ' + c.name; }
	if (c.avatar) {
		const img = el('img', 'news-dev-pic'); img.alt = ''; img.width = 16; img.height = 16; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
		img.onerror = () => img.remove(); img.src = c.avatar; a.appendChild(img);
	}
	a.appendChild(document.createTextNode(c.github && c.name === c.github ? '@' + c.name : c.name));
	return a;
}
function cleanNews(raw) {
	const posts = (Array.isArray(raw?.posts) ? raw.posts : []).slice(0, 30).map((p) => ({
		id: clip(p?.id, 80), date: clip(p?.date, 10), project: clip(p?.project, 40),
		title: clip(p?.title, 120), summary: clip(p?.summary, 300), url: safeHttpsUrl(p?.url), image: safeHttpsUrl(p?.image), imgBg: cleanImgBg(p), author: cleanAuthor(p?.author)
	})).filter((p) => p.id && p.title)
		.sort((a, b) => b.date.localeCompare(a.date));   // newest first
	const cards = (Array.isArray(raw?.cards) ? raw.cards : []).slice(0, 10).map((c) => ({
		id: clip(c?.id, 80), project: clip(c?.project, 40), title: clip(c?.title, 80), text: clip(c?.text, 240),
		cta: clip(c?.cta, 40) || 'Open', url: safeHttpsUrl(c?.url), image: safeHttpsUrl(c?.image), imgBg: cleanImgBg(c), author: cleanAuthor(c?.author),
		hosts: (Array.isArray(c?.hosts) ? c.hosts : []).slice(0, 60).map((h) => clip(h, 100).toLowerCase()).filter(Boolean),
		keywords: (Array.isArray(c?.keywords) ? c.keywords : []).slice(0, 60).map((k) => clip(k, 40).toLowerCase()).filter(Boolean)
	})).filter((c) => c.id && c.title && c.url && (c.hosts.length || c.keywords.length));
	return { posts, cards };
}

// A card is suggested when one of the user's shortcuts is on a site it lists (compared on this device only)
const hostMatches = (host, rule) => host === rule || host.endsWith('.' + rule);
function pickCards(cards) {
	const shortcuts = safeParseShortcuts().filter((s) => !s.builtin);   // only shortcuts the person added themselves
	const urls = shortcuts.map((s) => normalizeUrl(s.url));
	const labels = shortcuts.map((s) => `${s.name || ''} ${s.url || ''}`.toLowerCase());   // names and URLs, for keyword matches
	const hosts = urls.map((u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } }).filter(Boolean);
	const dismissed = lsGet('newsDismissed', []);
	return cards.filter((c) =>
		!dismissed.includes(c.id) &&
		!urls.some((u) => u.startsWith(c.url.replace(/\/$/, ''))) &&   // already has a shortcut to it
		(c.hosts.some((rule) => hosts.some((h) => hostMatches(h, rule))) ||
		 c.keywords.some((k) => labels.some((l) => l.includes(k)))));
}

function el(tag, className, text) {
	const e = document.createElement(tag);
	if (className) e.className = className;
	if (text != null) e.textContent = text;
	return e;
}

// Optional picture background (shows behind transparent pictures): "img_bg" or "img-bg" in News.json
const IMG_BGS = ['black', 'white', 'default_dark', 'default_light'];
function cleanImgBg(p) {
	const v = String(p?.img_bg ?? p?.['img-bg'] ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
	return IMG_BGS.includes(v) ? v : '';
}

// Optional picture: skipped when missing, and removed again if it fails to load
function newsImage(url, className, bg) {
	if (!url) return null;
	const img = el('img', className);
	if (bg) img.dataset.bg = bg;
	img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
	img.onerror = () => img.remove();
	img.src = url;
	return img;
}

function renderNewsPanel() {
	newsEls.list.replaceChildren();
	if (!newsEnabled()) { newsEls.list.appendChild(el('p', 'news-empty', 'Dev news is turned off in Settings → News.')); return; }
	if (!newsData.posts.length) { newsEls.list.appendChild(el('p', 'news-empty', 'Nothing new right now.')); return; }
	for (const p of newsData.posts) {
		const item = el('article', 'news-item');
		const pic = newsImage(p.image, 'news-img', p.imgBg);
		if (pic) item.appendChild(pic);
		const meta = el('div', 'news-meta');
		if (p.project) meta.appendChild(el('span', 'news-tag', p.project));
		if (p.date) meta.appendChild(el('span', '', p.date));
		const dev = devTag(p.author); if (dev) meta.appendChild(dev);
		item.append(meta, el('h3', 'news-title', p.title));
		if (p.summary) item.appendChild(el('p', 'news-summary', p.summary));
		if (p.url) {
			const a = el('a', 'news-link', 'Read more →');
			a.href = p.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
			item.appendChild(a);
		}
		newsEls.list.appendChild(item);
	}
}

function updateNewsDot() {
	const seen = lsGet('newsSeen', []);
	newsEls.dot.hidden = !newsData.posts.some((p) => !seen.includes(p.id));
}

function openNews() {
	loadNews();   // also look for newer posts when the panel is opened
	renderNewsPanel();
	renderWorld();
	newsEls.panel.classList.add('open');
	lsSet('newsSeen', newsData.posts.map((p) => p.id).slice(0, 200));   // opening the panel marks everything as read
	updateNewsDot();
}
function closeNews() { newsEls.panel.classList.remove('open'); }

function refreshNewsCard() {
	const card = newsEnabled() ? pickCards(newsData.cards)[0] : null;
	newsEls.card.hidden = !card;
	if (!card) return;
	const close = el('button', 'news-card-close', '×');
	close.setAttribute('aria-label', 'Dismiss');
	close.onclick = () => { lsSet('newsDismissed', [...lsGet('newsDismissed', []), card.id]); refreshNewsCard(); };
	const cta = el('a', 'news-card-cta', card.cta);
	cta.href = card.url; cta.target = '_blank'; cta.rel = 'noopener noreferrer';
	newsEls.card.replaceChildren(...[newsImage(card.image, 'news-card-img', card.imgBg)].filter(Boolean), close, el('div', 'news-card-label', card.project ? `Suggested · ${card.project}` : 'Suggested'),
		...[devTag(card.author)].filter(Boolean),
		el('h3', null, card.title), el('p', null, card.text), cta);
}

function applyNews(clean) {
	newsData = clean;
	updateNewsBtn();
	updateNewsDot();
	refreshNewsCard();
	if (newsEls.panel.classList.contains('open')) renderNewsPanel();
}

function hideNewsUi() {
	newsData = { posts: [], cards: [] };
	newsEls.card.hidden = true;
	updateNewsBtn();
	if (newsEls.panel.classList.contains('open')) renderNewsPanel();
}

// The button stays available while either dev news or world news is switched on
function updateNewsBtn() {
	newsEls.btn.hidden = !newsEnabled() && !worldEnabled();
	if (newsEls.btn.hidden) closeNews();
}

async function loadNews() {
	updateNewsBtn();   // button state must not depend on the news file loading (offline, blocked, or only world news on)
	if (!newsEnabled()) { hideNewsUi(); return; }
	const cache = lsGet('newsCache', null);
	if (cache?.data) applyNews(cleanNews(cache.data));                    // show what we have right away
	if (cache && Date.now() - cache.fetchedAt < NEWS_MAX_AGE_MS) return;  // still fresh
	try {
		const res = await fetch(NEWS_URL, { cache: 'no-cache' });
		if (!res.ok) return;
		const data = await res.json();
		const changed = JSON.stringify(data) !== JSON.stringify(cache?.data);
		lsSet('newsCache', { fetchedAt: Date.now(), data });
		if (changed && newsEnabled()) applyNews(cleanNews(data));   // an unchanged file leaves the open panel alone (keeps your scroll position)
	} catch { /* offline: keep showing the cached news */ }
}

// ─── World news: headlines straight from the publishers' own RSS feeds ──────
// Off until the person turns it on. Feeds come through our own relay, which fetches them from the publishers.
// Titles, links and pictures are read from the feed as plain text and https-only; nothing is stored beyond a short cache.
const WORLD_PROXY = 'https://proelectriccoder.pages.dev/api/news-feed?source=';   // Cloudflare function that adds the CORS headers the news sites lack
const WORLD_SOURCES = [
	{ id: 'bbc',       name: 'BBC News' },
	{ id: 'cnn',       name: 'CNN' },
	{ id: 'aljazeera', name: 'Al Jazeera' },
	{ id: 'arabnews',  name: 'Arab News' },
	{ id: 'guardian',  name: 'The Guardian' },
	{ id: 'nyt',       name: 'The New York Times' },
	{ id: 'npr',       name: 'NPR' },
	{ id: 'sky',       name: 'Sky News' },
	{ id: 'cbs',       name: 'CBS News' },
	{ id: 'dw',        name: 'DW' },
	{ id: 'france24',  name: 'France 24' }
];
const WORLD_DEFAULT = ['bbc', 'cnn', 'aljazeera'];   // sources that start switched on
const WORLD_DOMAINS = { bbc: 'bbc.com', cnn: 'cnn.com', aljazeera: 'aljazeera.com', arabnews: 'arabnews.com', guardian: 'theguardian.com', nyt: 'nytimes.com',
	npr: 'npr.org', sky: 'news.sky.com', cbs: 'cbsnews.com', dw: 'dw.com', france24: 'france24.com' };
function srcLogo(id) {
	const img = el('img', 'src-logo');
	img.alt = ''; img.width = 16; img.height = 16; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
	img.onerror = () => img.remove();   // no icon available: just show the name
	img.src = 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(WORLD_DOMAINS[id] || '');
	return img;
}
const WORLD_MAX_AGE_MS = 15 * 60 * 1000;
const WORLD_PER_SOURCE = 8;
let worldItems = {};          // source id -> [{title, link, date, image}]
let worldFilter = 'all';
let worldTopic = 'all';        // topic filter, built from the categories the feeds themselves provide
let worldActiveTab = 'dev';

const worldEnabled = () => localStorage.getItem('worldEnabled') === '1';
const worldSources = () => {
	const ids = lsGet('worldSources', WORLD_DEFAULT);
	return WORLD_SOURCES.filter((s) => ids.includes(s.id));
};

// Feeds sometimes list http links for sites that also serve https: upgrade, then keep https only
const upgradeHttps = (u) => safeHttpsUrl(String(u || '').trim().replace(/^http:\/\//i, 'https://'));

function parseFeed(xmlText) {
	const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
	if (doc.querySelector('parsererror')) return [];
	const ns = (item, local) => Array.from(item.getElementsByTagName('*')).find((n) => n.localName === local);
	return Array.from(doc.querySelectorAll('item')).slice(0, WORLD_PER_SOURCE).map((item) => {
		const text = (tag) => item.querySelector(tag)?.textContent?.trim() || '';
		const thumb = ns(item, 'thumbnail') || ns(item, 'content');
		const enc = item.querySelector('enclosure[type^="image"]');
		// Topics exactly as the publisher labels them (RSS <category> or dc:subject); nothing is guessed
		const cats = [];
		for (const c of [...item.querySelectorAll('category')].concat(Array.from(item.getElementsByTagName('*')).filter((n) => n.localName === 'subject'))) {
			const t = clip(c.textContent.replace(/\s+/g, ' ').trim(), 30);
			if (t.length >= 2 && !/^https?:/i.test(t) && !cats.some((x) => x.toLowerCase() === t.toLowerCase())) cats.push(t);
			if (cats.length >= 5) break;
		}
		const date = new Date(text('pubDate') || (ns(item, 'date')?.textContent ?? ''));   // RSS pubDate, or dc:date in RDF feeds
		return {
			title: clip(text('title'), 200),
			link: upgradeHttps(text('link')),
			categories: cats,
			date: isNaN(date) ? 0 : date.getTime(),
			image: upgradeHttps(thumb?.getAttribute('url') || enc?.getAttribute('url') || item.querySelector('image')?.textContent)
		};
	}).filter((i) => i.title && i.link);
}

async function loadWorldSource(src) {
	const key = 'worldCache_' + src.id;
	const cache = lsGet(key, null);
	if (cache?.items) worldItems[src.id] = cache.items;
	if (cache && Date.now() - cache.fetchedAt < WORLD_MAX_AGE_MS) return;
	try {
		const res = await fetch(WORLD_PROXY + src.id, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer' });
		if (!res.ok) return;
		const items = parseFeed(await res.text());
		if (items.length) { worldItems[src.id] = items; lsSet(key, { fetchedAt: Date.now(), items }); }
	} catch { /* blocked or offline: keep what we have */ }
}

async function loadWorld() {
	if (!worldEnabled()) { worldItems = {}; renderWorld(); return; }
	await Promise.all(worldSources().map(loadWorldSource));
	renderWorld();
}

const timeAgo = (ms) => {
	if (!ms) return '';
	const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
	if (m < 60) return m + 'm ago';
	const h = Math.round(m / 60);
	return h < 48 ? h + 'h ago' : Math.round(h / 24) + 'd ago';
};

function renderWorld() {
	const chips = document.getElementById('worldChips'), list = document.getElementById('worldList');
	chips.replaceChildren(); list.replaceChildren(); document.getElementById('worldTopics').replaceChildren();
	if (!worldEnabled()) {
		list.appendChild(el('p', 'news-empty', 'World news shows headlines from the news sites you pick in Settings → News (BBC News, CNN and Al Jazeera to start). Headlines are relayed by proelectriccoder.pages.dev.'));
		const on = el('button', 'news-enable', 'Turn on world news');
		on.onclick = () => { localStorage.setItem('worldEnabled', '1'); document.getElementById('worldToggle').checked = true; syncWorldSettings(); updateNewsBtn(); loadWorld(); };
		list.appendChild(on);
		return;
	}
	const active = worldSources();
	if (worldFilter !== 'all' && !active.some((s) => s.id === worldFilter)) worldFilter = 'all';
	for (const [id, name] of [['all', 'All'], ...active.map((s) => [s.id, s.name])]) {
		const c = el('button', 'news-chip' + (worldFilter === id ? ' active' : ''));
		if (id !== 'all') c.appendChild(srcLogo(id));
		c.appendChild(document.createTextNode(name));
		c.onclick = () => { worldFilter = id; worldTopic = 'all'; renderWorld(); };
		chips.appendChild(c);
	}
	let rows = active.filter((s) => worldFilter === 'all' || s.id === worldFilter)
		.flatMap((s) => (worldItems[s.id] || []).map((i) => ({ ...i, source: s.name, sourceId: s.id })));

	// Topic chips: only categories that the loaded headlines really carry, most common first
	const counts = new Map();
	for (const r of rows) for (const c of r.categories || []) {
		const k = c.toLowerCase();
		counts.set(k, { label: counts.get(k)?.label || c, n: (counts.get(k)?.n || 0) + 1 });
	}
	const topics = [...counts.entries()].filter(([, v]) => v.n >= 2).sort((a, b) => b[1].n - a[1].n).slice(0, 10);
	if (worldTopic !== 'all' && !counts.has(worldTopic)) worldTopic = 'all';
	const topicBox = document.getElementById('worldTopics');
	topicBox.replaceChildren();
	if (topics.length) {
		for (const [key, v] of [['all', { label: 'All topics' }], ...topics]) {
			const c = el('button', 'news-chip topic' + (worldTopic === key ? ' active' : ''), v.label);
			c.onclick = () => { worldTopic = key; renderWorld(); };
			topicBox.appendChild(c);
		}
	}
	if (worldTopic !== 'all') rows = rows.filter((r) => (r.categories || []).some((c) => c.toLowerCase() === worldTopic));
	if (worldFilter === 'all') rows.sort((a, b) => b.date - a.date);
	if (!rows.length) { list.appendChild(el('p', 'news-empty', 'Loading headlines… If nothing appears, the feeds may be unreachable.')); return; }
	for (const r of rows) {
		const item = el('article', 'news-item');
		const pic = newsImage(r.image, 'news-img');
		if (pic) item.appendChild(pic);
		const meta = el('div', 'news-meta');
		const tag = el('span', 'news-tag');
		tag.append(srcLogo(r.sourceId), document.createTextNode(r.source));
		meta.append(tag, el('span', '', timeAgo(r.date)));
		const a = el('a', 'news-headline', r.title);
		a.href = r.link; a.target = '_blank'; a.rel = 'noopener noreferrer';
		item.append(meta, a);
		list.appendChild(item);
	}
}

function setNewsTab(tab) {
	worldActiveTab = tab;
	document.getElementById('tabDev').classList.toggle('active', tab === 'dev');
	document.getElementById('tabWorld').classList.toggle('active', tab === 'world');
	document.getElementById('devPane').hidden = tab !== 'dev';
	document.getElementById('worldPane').hidden = tab !== 'world';
}

function syncWorldSettings() {
	const on = worldEnabled();
	document.getElementById('worldToggle').checked = on;
	document.getElementById('worldSourceBox').hidden = !on;
	const ids = lsGet('worldSources', WORLD_DEFAULT);
	document.querySelectorAll('#worldSourceBox input').forEach((cb) => { cb.checked = ids.includes(cb.value); });
}

// ─── Show on page (visibility switches) ───────────────────────────────────
const VIS_ITEMS = [['logo', 'Logo'], ['clock', 'Clock'], ['date', 'Date'], ['search', 'Search bar'], ['shortcuts', 'Shortcuts'], ['newsBtn', 'News button']];
const visState = () => { const v = lsGet('visibility', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };

function applyVisibility() {
	const v = visState();
	for (const [key] of VIS_ITEMS) document.documentElement.classList.toggle('hide-' + key, v[key] === false);
}

function buildVisibilityBox() {
	const box = document.getElementById('visibilityBox');
	box.replaceChildren(...VIS_ITEMS.map(([key, label]) => {
		const row = el('div', 'setting-row');
		const sw = el('label', 'toggle');
		const cb = el('input'); cb.type = 'checkbox'; cb.id = 'vis_' + key;
		cb.checked = visState()[key] !== false;
		cb.onchange = () => {
			lsSet('visibility', { ...visState(), [key]: cb.checked });
			applyVisibility();
		};
		sw.append(cb, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
		row.append(el('span', 'setting-label', label), sw);
		return row;
	}));
}

// ─── Weather (Open-Meteo: free, no account) ───────────────────────────────
const weatherEnabled = () => localStorage.getItem('weatherEnabled') === '1';
const weatherUnit = () => localStorage.getItem('weatherUnit') === 'f' ? 'f' : 'c';
const weatherCity = () => {
	const c = lsGet('weatherCity', null);
	return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) && typeof c.name === 'string' ? c : null;
};

function setWeatherEnabled(on) {
	localStorage.setItem('weatherEnabled', on ? '1' : '0');
	document.getElementById('weatherToggle').checked = on;
	if (!on) closeWeatherCard();
	loadWeather(false);
}

let weatherLast = null;   // { data, city } for the card
let weatherFailed = false;

function openWeatherCard() {
	closeAddonPanels();
	renderWeatherCard();
	document.getElementById('weatherCard').hidden = false;
	loadWeather(false);   // refresh in the background if the cached data is old
}
function closeWeatherCard() { document.getElementById('weatherCard').hidden = true; if (typeof closeAddonPanels === 'function') closeAddonPanels(); }

function renderWeatherCard() {
	const card = document.getElementById('weatherCard');
	card.replaceChildren();
	const close = el('button', 'news-card-close', '×'); close.setAttribute('aria-label', 'Close weather'); close.onclick = closeWeatherCard;
	card.appendChild(close);
	if (!weatherLast) {
		card.appendChild(el('div', 'wc-title', 'Weather'));
		card.appendChild(el('p', 'news-empty', weatherFailed ? 'The forecast is unavailable right now.' : weatherCity() ? 'Loading the forecast…' : 'Set your city in Settings → Weather to see the forecast.'));
		return;
	}
	renderWeatherBody(card, weatherLast, weatherUnit());
}

// The temperature next to the cloud on the weather button ('' hides it)
function showButtonTemp(data) {
	const t = document.getElementById('weatherTemp'), n = data?.current?.temperature_2m;
	t.textContent = Number.isFinite(n) ? Math.round(n) + '°' : '';
	t.hidden = !t.textContent;
}
function renderWeather(data, city) {
	weatherLast = { data, city };
	weatherFailed = false;
	showButtonTemp(data);
	if (!document.getElementById('weatherCard').hidden) renderWeatherCard();
}

async function loadWeather(force) {
	document.getElementById('weatherBtn').hidden = !weatherEnabled();
	if (!weatherEnabled()) { weatherLast = null; showButtonTemp(null); return; }
	const city = weatherCity();
	if (!city) { weatherLast = null; showButtonTemp(null); if (!document.getElementById('weatherCard').hidden) renderWeatherCard(); return; }
	const unit = weatherUnit();
	const key = `v2,${city.lat},${city.lon},${unit}`;
	const cache = lsGet('weatherCache', null);
	const cached = cache?.key === key && validWeather(cache.data);
	if (cached) renderWeather(cache.data, city);
	if (!force && cached && Date.now() - cache.fetchedAt < WEATHER_TTL_MS) return;
	try {
		const data = await fetchForecast(city, unit);
		lsSet('weatherCache', { key, fetchedAt: Date.now(), data });
		renderWeather(data, city);
	} catch {
		if (!cached) { weatherFailed = true; if (!document.getElementById('weatherCard').hidden) renderWeatherCard(); }
	}
}

async function findWeatherCity() {
	const status = document.getElementById('weatherStatus');
	const q = document.getElementById('weatherCityInput').value.trim();
	if (q.length < 2) { status.textContent = 'Type a city name'; return; }
	status.textContent = 'Searching…';
	try {
		const found = await geocodeCity(q);
		if (!found) { status.textContent = 'City not found'; return; }
		const name = found.label;
		lsSet('weatherCity', found);
		status.textContent = 'Using ' + name;
		if (!weatherEnabled()) setWeatherEnabled(true); else loadWeather(true);
	} catch { status.textContent = 'Could not reach the weather service'; }
}

function syncWeatherSettings() {
	document.getElementById('weatherToggle').checked = weatherEnabled();
	document.getElementById('weatherUnitInput').value = weatherUnit();
	const c = weatherCity();
	document.getElementById('weatherStatus').textContent = c ? 'Using ' + (c.label || c.name) : 'No city set';
	if (c) document.getElementById('weatherCityInput').value = c.name;
}

// ─── Backup: export / import ──────────────────────────────────────────────
const BACKUP_KEYS = ['shortcuts', 'preferredEngine', 'customEngines', 'theme', 'visibility',
	'bgTop', 'bgBottom', 'bgDirection', 'bgPower', 'bgSteps', 'bgCustom', 'bgMode', 'bgLive', 'bgLiveStyle', 'bgLiveColor', 'bgFireSteps', 'bgFireChaos', 'bgFireDaily', 'bgFireSeed', 'uiFont', 'uiFontCustom', 'uiFontAll', 'uiFontAllCustom', 'bgDim', 'bgPreset', 'bgImageUrl',
	'logoOutline', 'logoFill', 'logoMatchBg', 'newsEnabled', 'worldEnabled', 'worldSources', 'newsDismissed',
	'weatherEnabled', 'weatherCity', 'weatherUnit', 'clock24', 'clockSeconds', 'clockSize', 'searchSuggest'];
const BACKUP_APP = 'ProElectricCoder NewTab';
const BACKUP_MAX_VALUE = 500000;
const ADDON_KEY = /^addon\.[a-z][a-z0-9-]{0,30}\.[\w.-]{1,40}$/;   // data saved by add-ons (notes, to-dos, settings …)
const addonDataKeys = () => Object.keys(localStorage).filter((k) => ADDON_KEY.test(k));

function blobToDataUrl(blob) {
	return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
}

// Backup files (format 2) group related settings: background.gradient / background.fire / background.animation, font, logo, news, weather …
// Each row: [path in the file, saved key, type]. s = text, n = number, b = on/off, j = list or object.
const BACKUP_MAP = [
	['theme', 'theme', 's'], ['visibility', 'visibility', 'j'], ['shortcuts', 'shortcuts', 'j'],
	['search.engine', 'preferredEngine', 's'], ['search.suggestions', 'searchSuggest', 'b'], ['search.custom', 'customEngines', 'j'],
	['background.mode', 'bgMode', 's'], ['background.dim', 'bgDim', 'n'], ['background.preset', 'bgPreset', 's'], ['background.imageUrl', 'bgImageUrl', 's'],
	['background.gradient.custom', 'bgCustom', 'b'], ['background.gradient.top', 'bgTop', 's'], ['background.gradient.bottom', 'bgBottom', 's'],
	['background.gradient.direction', 'bgDirection', 's'], ['background.gradient.power', 'bgPower', 'n'], ['background.gradient.steps', 'bgSteps', 'n'],
	['background.fire.steps', 'bgFireSteps', 'n'], ['background.fire.chaos', 'bgFireChaos', 'n'], ['background.fire.daily', 'bgFireDaily', 'b'], ['background.fire.seed', 'bgFireSeed', 's'],
	['background.animation.on', 'bgLive', 'b'], ['background.animation.style', 'bgLiveStyle', 's'], ['background.animation.color', 'bgLiveColor', 's'],
	['font.main', 'uiFont', 's'], ['font.mainCustom', 'uiFontCustom', 's'], ['font.all', 'uiFontAll', 's'], ['font.allCustom', 'uiFontAllCustom', 's'],
	['logo.outline', 'logoOutline', 's'], ['logo.fill', 'logoFill', 's'], ['logo.matchBackground', 'logoMatchBg', 'b'],
	['news.enabled', 'newsEnabled', 'b'], ['news.world', 'worldEnabled', 'b'], ['news.worldSources', 'worldSources', 'j'], ['news.dismissed', 'newsDismissed', 'j'],
	['clock.hour24', 'clock24', 'b'], ['clock.seconds', 'clockSeconds', 'b'], ['clock.size', 'clockSize', 'n'],
	['weather.enabled', 'weatherEnabled', 'b'], ['weather.city', 'weatherCity', 'j'], ['weather.unit', 'weatherUnit', 's']
];
const pathSet = (obj, path, v) => { const p = path.split('.'); let o = obj; for (const k of p.slice(0, -1)) o = (o[k] ??= {}); o[p[p.length - 1]] = v; };
const pathGet = (obj, path) => { let o = obj; for (const k of path.split('.')) { if (!o || typeof o !== 'object' || !Object.hasOwn(o, k)) return undefined; o = o[k]; } return o; };
const fromSaved = (v, t) => {   // saved text -> value (anything that does not convert cleanly stays text, so nothing is lost)
	if (t === 'n' && v.trim() !== '' && String(Number(v)) === v) return Number(v);
	if (t === 'b' && (v === '1' || v === '0')) return v === '1';
	if (t === 'j') { try { const x = JSON.parse(v); if (x && typeof x === 'object') return x; } catch { /* plain text */ } }
	return v;
};
const toSaved = (v) => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? '1' : '0') : (v && typeof v === 'object') ? JSON.stringify(v) : undefined;
function groupSettings(flat) {
	const out = {};
	for (const [path, key, t] of BACKUP_MAP) if (Object.hasOwn(flat, key)) pathSet(out, path, fromSaved(flat[key], t));
	const addons = {};
	for (const k of Object.keys(flat)) if (ADDON_KEY.test(k)) addons[k] = fromSaved(flat[k], 'j');
	if (Object.keys(addons).length) out.addons = addons;
	return out;
}
function flattenSettings(grouped) {
	const flat = {};
	for (const [path, key] of BACKUP_MAP) { const v = toSaved(pathGet(grouped, path)); if (v !== undefined) flat[key] = v; }
	if (grouped.addons && typeof grouped.addons === 'object') for (const [k, v] of Object.entries(grouped.addons)) { const s = toSaved(v); if (ADDON_KEY.test(k) && s !== undefined) flat[k] = s; }
	return flat;
}

async function exportSettings() {
	const status = document.getElementById('backupStatus');
	const settings = {};
	for (const k of [...BACKUP_KEYS, ...addonDataKeys()]) { const v = settingGet(k); if (v !== null && v.length <= BACKUP_MAX_VALUE) settings[k] = v; }
	let backgroundImage = null;
	try { const blob = await bgDbGet(); if (blob) backgroundImage = await blobToDataUrl(blob); } catch { /* no picture */ }
	const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
	const file = { app: BACKUP_APP, format: 2, exported: new Date().toISOString(), version, settings: groupSettings(settings), backgroundImage };
	const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
	const a = el('a'); a.href = url; a.download = `newtab-backup-${new Date().toISOString().slice(0, 10)}.json`;
	document.body.appendChild(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 5000);
	status.textContent = `Exported ${Object.keys(settings).length} settings${backgroundImage ? ' and your picture' : ''}`;
}

// Returns an error message, or null when the value is acceptable
function checkBackupValue(key, value) {
	if (typeof value !== 'string' || value.length > BACKUP_MAX_VALUE) return `${key} is not valid`;
	const asJson = () => { try { return JSON.parse(value); } catch { return undefined; } };
	if (key === 'shortcuts') {
		const list = asJson();
		if (!Array.isArray(list) || list.length > 500 || !list.every((s) => s && typeof s.name === 'string' && typeof s.url === 'string' && (s.icon === undefined || typeof s.icon === 'string'))) return 'shortcuts are not valid';
	}
	if (key === 'customEngines') {
		const list = asJson();
		if (!Array.isArray(list) || list.length > 20 || !list.every((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && safeHttpsUrl(e.url) && String(e.url).includes('%s'))) return 'search engines are not valid';
	}
	if (key === 'theme' && !['dark', 'light', 'system'].includes(value)) return 'theme is not valid';
	if (key === 'bgImageUrl' && value && !safeHttpsUrl(value)) return 'picture address is not valid';
	if (['visibility', 'weatherCity', 'worldSources', 'newsDismissed'].includes(key) && asJson() === undefined) return `${key} is not valid`;
	if (ADDON_KEY.test(key) && asJson() === undefined) return `${key} is not valid`;
	return null;
}

async function importSettings(file) {
	const status = document.getElementById('backupStatus');
	try {
		if (file.size > 40 * 1024 * 1024) throw new Error('That file is too large');
		let data;
		try { data = JSON.parse(await file.text()); } catch { throw new Error('That is not a backup file'); }
		if (!data || data.app !== BACKUP_APP || ![1, 2].includes(data.format) || typeof data.settings !== 'object' || data.settings === null) throw new Error('That is not a NewTab backup');
		const saved = data.format === 2 ? flattenSettings(data.settings) : data.settings;   // format 1 (older backups) lists every setting as text
		const incoming = {};
		for (const k of [...BACKUP_KEYS, ...Object.keys(saved).filter((k) => ADDON_KEY.test(k))]) {
			if (!Object.hasOwn(saved, k)) continue;
			const problem = checkBackupValue(k, saved[k]);
			if (problem) throw new Error('Backup rejected: ' + problem);
			incoming[k] = saved[k];
		}
		let image = null;
		if (data.backgroundImage) {
			if (typeof data.backgroundImage !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,/i.test(data.backgroundImage) || data.backgroundImage.length > 34 * 1024 * 1024) throw new Error('Backup rejected: picture is not valid');
			image = await (await fetch(data.backgroundImage)).blob();
		}
		if (!confirm(`Replace your current shortcuts and settings with this backup (${Object.keys(incoming).length} settings${image ? ', with picture' : ''})?`)) { status.textContent = 'Import cancelled'; return; }
		for (const k of [...BACKUP_KEYS, ...addonDataKeys()]) settingDel(k);
		for (const [k, v] of Object.entries(incoming)) settingSet(k, v);
		await bgDbSet(image);
		status.textContent = 'Imported. Reloading…';
		setTimeout(() => location.reload(), 400);
	} catch (err) {
		status.textContent = err.message || 'Import failed';
	}
}

// ─── Init ─────────────────────────────────────────────────────────────────
// The original look: FireStorm. Used when nothing about the background or theme has been chosen yet, so anyone who picked their own look keeps it.
const FIRST_LOOK = { bgTop: '#000000', bgBottom: '#00005f', bgDirection: 'to bottom', bgPower: '10', bgSteps: '32', bgCustom: '1', bgMode: 'fire', bgLive: '0',
	bgLiveStyle: 'network', bgLiveColor: '#00efff', bgFireSteps: '24', bgFireChaos: '100', bgFireDaily: '1', bgFireSeed: '05074079' };
try {
	if (!['bgMode', 'bgCustom', 'bgTop', 'bgBottom', 'bgImageUrl', 'bgPreset', 'bgLive', 'theme'].some((k) => settingGet(k) !== null))
		for (const [k, v] of Object.entries(FIRST_LOOK)) settingSet(k, v);
} catch (e) { console.warn('[NewTab] original look not applied:', e && e.message); }
updateClock();
setInterval(updateClock, 1000);
applyTheme();   // sets the theme, then loads the matching background
syncBackgroundMode();
loadPictureSource();
// ─── Add-ons (optional extras, downloaded into the addons/ folder only when the person installs them) ──
// Store copies carry their add-ons inside the package (stores forbid downloading code); the sideloaded copy downloads them from the website
const ADDONS_URL = STORE_BUILD && typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('addons/') : REMOTE_BASE + 'addons/';
const ADDON_STAGE = 'new-addon.json';
const addonPanels = new Set();
const addonSettingsEls = new Map();  // id -> element the add-on fills with its own settings
const addonErrors = new Map();
const addonLive = new Map();
let addonCatalog = null;
let addonBusy = false;

const isAddonId = (n) => typeof n === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(n);
const isAddonFile = (n) => typeof n === 'string' && /^[A-Za-z][\w-]{0,40}\.js$/.test(n);
const addonsInstalled = () => { const v = lsGet('addonsInstalled', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
// Status text for installing/removing: shown under the add-on it is about (id), or at the top of the list when there is no id
let addonStatusFor = '', addonStatusNodes = [];
function paintAddonStatus() {
	const top = document.getElementById('addonsStatus');
	const nodes = () => addonStatusNodes.map((n) => n.cloneNode(true));
	top.replaceChildren(...(addonStatusFor ? [] : nodes()));
	document.querySelectorAll('.addon-status').forEach((box) => box.replaceChildren(...(box.dataset.addon === addonStatusFor ? nodes() : [])));
}
function addonsStatus(text, id = '', nodes = null) {
	addonStatusFor = id || '';
	addonStatusNodes = nodes || (text ? [document.createTextNode(text)] : []);
	paintAddonStatus();
}

function closeAddonPanels(except) { for (const p of addonPanels) if (p !== except) p.close(); }

// What an add-on is allowed to use: small helpers, never the page's internals
// Background reminders: add-ons give their upcoming reminders to background.js, which shows them as system notifications
// even when no Ampere tab is open. Only available in the installed extension once Chrome has loaded the new manifest.
const BG_KEY = 'ampere-reminders';
let bgQueue = Promise.resolve();
const hasBackgroundReminders = () => typeof chrome !== 'undefined' && !!(chrome.runtime?.id && chrome.storage?.local && chrome.alarms);
function cleanReminders(list) {
	const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
	const out = [];
	for (const r of (Array.isArray(list) ? list : []).slice(0, 200)) {
		if (!r || typeof r.id !== 'string' || !r.id || !Number.isFinite(r.at) || !Number.isFinite(r.until) || r.until <= r.at) continue;
		out.push({
			id: r.id.slice(0, 80), at: Math.round(r.at), until: Math.round(r.until), eventAt: Number.isFinite(r.eventAt) ? Math.round(r.eventAt) : undefined,
			label: text(r.label, 60), titleIn: text(r.titleIn, 80), titleNow: text(r.titleNow, 80), text: text(r.text, 200),
			snoozeMin: Math.min(Math.max(Math.round(r.snoozeMin) || 10, 1), 240)
		});
	}
	return out;
}

// What an add-on may ask the page to do for it. Add-ons installed before this existed have no list and keep full access.
const ADDON_PERMISSIONS = { notifications: 'notifications', background: 'background reminders', chat: 'a background connection to your ChatRooms chats' };

// ChatRooms in Ampere. The connections live in a hidden page (chatbg.html) kept alive by the background worker; the add-on only
// sees chats through these calls and never the sign-in. Not available outside the installed extension.
const CHAT_APP_URL = 'https://proelectriccoder.pages.dev/Projects/Chat/App/';
function makeChatApi() {
	const ext = typeof chrome !== 'undefined' && chrome.runtime?.id && chrome.storage?.local;
	if (!ext) return null;
	const ask = async (op, data = {}) => { try { return await chrome.runtime.sendMessage({ target: 'offscreen', op, ...data }); } catch { return null; } };
	const KEY = 'ampere-chat-account', ON = 'ampere-chat-enabled', EXTRA = 'ampere-chat-extra';
	// Changes to the list of added rooms run one after the other, so two quick clicks cannot overwrite each other
	let listLock = Promise.resolve();
	const exclusive = (fn) => { const run = listLock.then(fn, fn); listLock = run.catch(() => {}); return run; };
	return {
		// { linked, name, enabled }: is ChatRooms linked to Ampere, and is the add-on switched on
		async status() { const s = await chrome.storage.local.get([KEY, ON]); return { linked: !!s[KEY]?.refreshToken, name: s[KEY]?.name || '', enabled: !!s[ON] }; },
		async enable(on) { await chrome.storage.local.set({ [ON]: !!on }); try { await chrome.runtime.sendMessage({ target: 'background', op: 'chat-ensure' }); } catch { /* worker asleep */ } },
		async unlink() { await chrome.storage.local.remove([KEY, EXTRA]); },
		// Join a relay room by its ID (letters, numbers, - and _), like "Join room" in ChatRooms. Returns { ok, id } or { ok: false, error }.
		addRoom(roomId) { return exclusive(async () => {
			const rid = String(roomId || '').trim();
			if (!/^[\w-]{3,60}$/.test(rid)) return { ok: false, error: 'A room ID has 3 to 60 letters, numbers, - or _.' };
			const s = await chrome.storage.local.get([KEY, 'ampere-chat-extra']);
			if (!s[KEY]?.refreshToken) return { ok: false, error: 'Connect ChatRooms first.' };
			const have = (s[KEY].rooms || []).find((r) => r.roomId === rid && r.type === 'cfws');
			if (have) return { ok: true, id: have.id, existing: true };
			const extra = Array.isArray(s['ampere-chat-extra']) ? s['ampere-chat-extra'] : [];
			if (extra.some((x) => x && x.roomId === rid)) return { ok: true, id: 'add-' + rid, existing: true };
			if ((s[KEY].rooms || []).length + extra.length >= 12) return { ok: false, error: 'The add-on can hold 12 chats. Remove one first.' };
			await chrome.storage.local.set({ 'ampere-chat-extra': [...extra, { roomId: rid }] });
			try { await chrome.runtime.sendMessage({ target: 'background', op: 'chat-ensure' }); } catch { /* worker asleep */ }
			return { ok: true, id: 'add-' + rid };
		}); },
		// Only rooms added with addRoom can be removed here (the others come from ChatRooms)
		removeRoom(id) { return exclusive(async () => {
			const s = await chrome.storage.local.get('ampere-chat-extra'); const extra = Array.isArray(s['ampere-chat-extra']) ? s['ampere-chat-extra'] : [];
			const next = extra.filter((x) => x && 'add-' + x.roomId !== String(id));
			if (next.length === extra.length) return { ok: false };
			await chrome.storage.local.set({ 'ampere-chat-extra': next });
			try { await chrome.runtime.sendMessage({ target: 'background', op: 'chat-ensure' }); } catch { /* worker asleep */ }
			return { ok: true };
		}); },
		async state() { return (await ask('state')) || { signedIn: false, rooms: [], starting: true }; },
		async history(room) { return (await ask('history', { room: String(room) })) || { msgs: [] }; },
		async open(room) { return ask('open', { room: String(room) }); },
		// send(room, text, { replyTo: messageId }) -> { ok, msg } or { ok: false, error }
		async send(room, text, opts) { return (await ask('send', { room: String(room), text: String(text).slice(0, 4000), replyTo: opts && opts.replyTo ? String(opts.replyTo) : undefined })) || { ok: false, error: 'ChatRooms is still starting. Try again in a moment.' }; },
		// reactions are 'like', 'heart', 'smile', 'bolt', 'frown' or 'check'; calling again with the same key takes it back
		async react(room, id, key) { return (await ask('react', { room: String(room), id: String(id), key: String(key) })) || { ok: false }; },
		async edit(room, id, text) { return (await ask('edit', { room: String(room), id: String(id), text: String(text).slice(0, 4000) })) || { ok: false }; },
		async remove(room, id) { return (await ask('delete', { room: String(room), id: String(id) })) || { ok: false }; },
		// tell the others you are typing (call with false when you stop)
		typing(room, on) { return ask('typing', { room: String(room), on: !!on }); },
		async reconnect(room) { return ask('reconnect', { room: String(room) }); },
		// Tell ChatRooms that a chat is on screen right now, so notifications for it are held back (call with false when it is not)
		// receipts: false = do not tell senders what you have read
		async setViewing(on, room, receipts) { return ask('viewing', { on: !!on, room: room ? String(room) : null, receipts: typeof receipts === 'boolean' ? receipts : undefined }); },
		// fn({ event: 'message' | 'update' | 'status' | 'rooms' | 'needs-app' | 'auth', ... }). Returns a function that stops listening.
		onEvent(fn) { const h = (m) => { if (m && m.ch === 'ampere-chat') { try { fn(m); } catch (e) { console.warn('[addon]', e); } } }; chrome.runtime.onMessage.addListener(h); return () => chrome.runtime.onMessage.removeListener(h); },
		// Files and calls are done in the ChatRooms app
		// openApp({ link: true }) opens ChatRooms on the screen that links it to Ampere
		openApp(opts) { window.open(CHAT_APP_URL + (opts && opts.link ? '?link=ampere' : ''), '_blank', 'noopener'); }
	};
}

function makeAddonApi(id, settingsEl) {
	const ns = 'addon.' + id + '.';
	const granted = addonsInstalled()[id]?.permissions;
	const can = (p) => !Array.isArray(granted) || granted.includes(p);
	return {
		el, weatherCity,
		// null when the add-on has no "chat" permission or Ampere is not running as the installed extension
		chat: can('chat') ? makeChatApi() : null,
		storage: { get: (k, f) => lsGet(ns + k, f), set: (k, v) => lsSet(ns + k, v) },
		settings: settingsEl,
		addStyle(css) {
			const st = document.createElement('style'); st.dataset.addon = id; st.textContent = String(css);
			document.head.appendChild(st);
			return st;
		},
		// Sets the page theme and gradient the way the Appearance settings would. Pass null to go back to the defaults.
		applyAppearance(a) {
			if (!a) { localStorage.setItem('theme', 'dark'); resetBackground(); localStorage.setItem('bgMode', 'gradient'); applyTheme(); syncBackgroundMode(); return; }
			const hex = (v) => /^#[0-9a-f]{6}$/i.test(v) ? v : null;
			if (a.theme === 'dark' || a.theme === 'light') localStorage.setItem('theme', a.theme);
			localStorage.setItem('bgMode', 'gradient');
			const t = hex(a.top), b = hex(a.bottom);
			if (t && b) {
				settingSet('bgCustom', '1'); settingSet('bgTop', t); settingSet('bgBottom', b);
				settingSet('bgDirection', String(a.direction || 'to bottom right'));
				settingSet('bgPower', String(a.power ?? 3)); settingSet('bgSteps', String(a.steps ?? 20));
			}
			applyTheme(); syncBackgroundMode();
		},
		// Uses a web picture as the page background (https only), like the "web address" box under Background
		async setBackgroundImage(url) {
			const safe = safeHttpsUrl(url);
			if (!safe) return false;
			localStorage.setItem('bgImageUrl', safe); localStorage.removeItem('bgPreset'); localStorage.setItem('bgMode', 'picture');
			try { await bgDbSet(null); } catch { /* nothing stored */ }
			syncBackgroundMode(); await loadPictureSource();
			return true;
		},
		// The web address currently used as the background picture, or '' when there is none
		backgroundImageUrl() { return safeHttpsUrl(localStorage.getItem('bgImageUrl')) || ''; },
		// Back to the gradient background
		async clearBackgroundImage() {
			localStorage.removeItem('bgImageUrl'); localStorage.setItem('bgMode', 'gradient');
			syncBackgroundMode(); await loadPictureSource();
		},
		// A small card in the bottom right corner (like the update and news notices).
		// buttons: [{ label, primary, onClick }]. Clicking a button closes the card. Returns { close() }.
		notice({ title, text, buttons = [], kind, timeout = 0 } = {}) {
			if (!can('notifications')) { console.warn(`[addon] ${id} needs the "notifications" permission`); return { close() {} }; }
			const n = createNotice(String(title || '').slice(0, 80), String(text || '').slice(0, 300), 'addon-' + id, { kind: 'addon-' + id + (kind ? '-' + String(kind).slice(0, 20) : ''), timeout: Math.min(Math.max(+timeout || 0, 0), 3600000) });
			for (const b of buttons.slice(0, 3)) {
				n.button(String(b.label || '').slice(0, 40), b.primary ? 'primary' : '', () => { n.hide(); try { if (typeof b.onClick === 'function') b.onClick(); } catch (e) { console.warn('[addon]', e); } });
			}
			n.mount();
			return { close: n.hide };
		},
		// True when reminders can also be shown by the background worker (installed extension, new manifest loaded)
		backgroundReminders: hasBackgroundReminders() && can('background'),
		// Replace this add-on's upcoming reminders: [{ id, at, until, eventAt, label, titleIn, titleNow, text, snoozeMin }] (times in ms).
		// The worker shows each one as a system notification at `at` (never after `until`). Pass [] to clear. Returns false when unavailable.
		scheduleReminders(list) {
			if (!hasBackgroundReminders() || !can('background')) return false;
			const clean = cleanReminders(list);
			bgQueue = bgQueue.then(async () => {
				const all = (await chrome.storage.local.get(BG_KEY))[BG_KEY] || {};
				if (JSON.stringify(all[id] || []) === JSON.stringify(clean)) return;
				if (clean.length) all[id] = clean; else delete all[id];
				await chrome.storage.local.set({ [BG_KEY]: all });
			}).catch(() => {});
			return true;
		},
		// Browser (system) notifications. Ask once from a click, e.g. when a setting is switched on.
		browserNotificationsSupported() { return typeof Notification !== 'undefined' && can('notifications'); },
		browserNotificationsPermission() { return typeof Notification === 'undefined' ? 'unsupported' : can('notifications') ? Notification.permission : 'denied'; },
		async requestBrowserNotifications() {
			if (typeof Notification === 'undefined') return 'unsupported';
			if (!can('notifications')) return 'denied';
			if (Notification.permission !== 'default') return Notification.permission;
			try { return await Notification.requestPermission(); } catch { return Notification.permission; }
		},
		browserNotify(title, body, { tag, onClick } = {}) {
			if (!can('notifications') || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
			try {
				const n = new Notification(String(title || '').slice(0, 80), { body: String(body || '').slice(0, 200), tag: tag ? 'addon-' + id + '-' + String(tag).slice(0, 40) : undefined, icon: new URL('Icon128.png', location.href).href });
				n.onclick = () => { try { window.focus(); } catch { /* ignore */ } n.close(); if (typeof onClick === 'function') onClick(); };
				return true;
			} catch { return false; }
		},
		createPanel(panelId, opts = {}) {
			const card = document.createElement('div');
			if (Number.isFinite(opts.width)) card.style.width = Math.min(Math.max(opts.width, 280), 720) + 'px';
			card.className = 'weather-card'; card.id = 'addonPanel_' + String(panelId).replace(/\W/g, ''); card.hidden = true;
			card.onclick = (e) => e.stopPropagation();
			document.body.appendChild(card);
			const p = {
				card, onOpen: null, addonId: id,
				open() { closeWeatherCard(); closeAddonPanels(p); card.hidden = false; if (p.onOpen) p.onOpen(); },
				close() { card.hidden = true; },
				toggle() { if (card.hidden) p.open(); else p.close(); }
			};
			addonPanels.add(p);
			return p;
		},
		// icon is an SVG path in a 24 x 24 box: drawn as an outline, or filled in when fill is true (like the GitHub mark)
		addButton({ key, label, title, icon, fill, onClick }) {
			const b = el('div', 'news-btn');
			b.title = title; b.setAttribute('role', 'button'); b.setAttribute('aria-label', title);
			const NS = 'http://www.w3.org/2000/svg';
			const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
			svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', fill ? 'currentColor' : 'none'); if (!fill) { svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.5'); }
			path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('d', icon);
			svg.appendChild(path); b.appendChild(svg);
			b.onclick = (e) => { e.stopPropagation(); onClick(); };
			document.querySelector('.top-left-btns').appendChild(b);
			return b;
		}
	};
}

const validateAddon = validateAddonText;

// Read a download chunk by chunk so the card can show how far it got (falls back to reading it whole)
async function readWithProgress(res, onProgress) {
	const total = Number(res.headers.get('content-length')) || 0;
	if (!res.body || !res.body.getReader) { const all = new Uint8Array(await res.arrayBuffer()); onProgress(all.length, all.length); return all; }
	const reader = res.body.getReader(), parts = []; let loaded = 0;
	for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); loaded += value.length; onProgress(loaded, total); }
	const out = new Uint8Array(loaded); let at = 0;
	for (const c of parts) { out.set(c, at); at += c.length; }
	return out;
}

// Same idea as the main updater: download → save as one file → read back and check → only then save the add-on file
async function installAddon(entry) {
	if (addonBusy || addonNeedsNewerAmpere(entry)) return;
	if (STORE_BUILD) {   // the add-on file is already in the package: switching it on is just a note in the settings
		addonBusy = true;
		lsSet('addonsInstalled', { ...addonsInstalled(), [entry.id]: { name: entry.name, version: entry.version, file: entry.file, permissions: entry.permissions, hosts: entry.hosts } });
		addonsStatus(`${entry.name} installed. Reloading…`, entry.id); renderAddons();
		setTimeout(() => location.reload(), 400);
		return;
	}
	if (!extDirHandle) { addonsStatus('Link your extension folder first (see Auto-Updates below).', entry.id); return; }
	addonBusy = true; renderAddons();
	let dir = null, progress = null;
	try {
		if (await extDirHandle.queryPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('The folder needs to be reconnected (see Auto-Updates below).');
		// The same "Updating…" card the extension uses, with one bar for the add-on file
		progress = createUpdateProgress();
		progress.handle({ type: 'start', names: [entry.file] });
		addonsStatus(`Downloading ${entry.name}…`, entry.id);
		const res = await fetch(ADDONS_URL + entry.file + '?_=' + Date.now(), { cache: 'no-cache' });
		if (!res.ok) throw new Error(`download failed (${res.status})`);
		const bytes = await readWithProgress(res, (loaded, total) => progress.handle({ type: 'file', name: entry.file, loaded, total }));
		progress.handle({ type: 'done', name: entry.file });
		dir = await extDirHandle.getDirectoryHandle('addons', { create: true });
		progress.stage('Saving…');
		addonsStatus('Saving…', entry.id);
		await writeFileTo(dir, ADDON_STAGE, JSON.stringify(await packRelease({ [entry.file]: bytes }, entry.version)));
		progress.stage('Checking…');
		addonsStatus('Checking…', entry.id);
		const { files, problems } = await unpackRelease(JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, ADDON_STAGE))));
		if (!files[entry.file]) problems.push('the file is missing');
		if (!problems.length) { const why = validateAddon(new TextDecoder().decode(files[entry.file]), entry.id); if (why) problems.push(why); }
		if (problems.length) throw new Error('it did not pass its checks (' + problems.join('; ') + '), so nothing was installed');
		await writeFileTo(dir, entry.file, files[entry.file]);
		if (await sha256Hex(await readBytesFrom(dir, entry.file)) !== await sha256Hex(files[entry.file])) throw new Error('the file was not saved correctly');
		try { await dir.removeEntry(ADDON_STAGE); } catch { /* already gone */ }
		lsSet('addonsInstalled', { ...addonsInstalled(), [entry.id]: { name: entry.name, version: entry.version, file: entry.file, permissions: entry.permissions, hosts: entry.hosts } });
		await saveAddonsToFolder();
		progress.stage('Done. Reloading…'); progress.close(1500);
		addonsStatus(`${entry.name} installed. Reloading…`, entry.id);
		setTimeout(reloadExtension, 600);
	} catch (e) {
		if (progress) progress.fail('Update failed. Nothing was changed.');
		if (!(e && e.name === 'SecurityError')) reportUpdateError({ kind: 'addon', stage: 'install', message: `${entry.name}: ${e.message}`, file: entry.file });
		if (dir) { try { await dir.removeEntry(ADDON_STAGE); } catch { /* nothing staged */ } }
		const nodes = [document.createTextNode(`Could not install ${entry.name}: ${e.message}`)];
		if (e && (e.name === 'SecurityError' || /security|abort/i.test(String(e.message)))) {
			const a = el('a', 'contact-link', 'Download the file');
			a.href = ADDONS_URL + entry.file; a.target = '_blank'; a.rel = 'noopener noreferrer';
			nodes.push(document.createTextNode(' Chrome blocked saving it. '), a, document.createTextNode(' and put it in the addons folder inside the extension folder yourself.'));
		}
		addonsStatus('', entry.id, nodes);
		addonBusy = false; renderAddons();
	}
}

async function removeAddon(id) {
	const meta = addonsInstalled()[id];
	if (!meta || addonBusy) return;
	try {
		if (extDirHandle && await extDirHandle.queryPermission({ mode: 'readwrite' }) === 'granted') {
			const dir = await extDirHandle.getDirectoryHandle('addons');
			try { await dir.removeEntry(meta.file); } catch { /* file already gone */ }
		}
	} catch { /* no addons folder */ }
	const next = addonsInstalled(); delete next[id]; lsSet('addonsInstalled', next);
	await saveAddonsToFolder();
	addonsStatus('Removed. Reloading…', id);
	setTimeout(STORE_BUILD ? () => location.reload() : reloadExtension, 400);
}

// The Ampere version Chrome is running, or null on the website preview (where nothing is held back)
function runningAmpereVersion() { return typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null; }
const addonNeedsNewerAmpere = (entry) => { const v = runningAmpereVersion(); return !!(entry.requires && v && compareVersions(v, entry.requires) < 0); };

function renderAddons() {
	const box = document.getElementById('addonsBox');
	const installed = addonsInstalled();
	const entries = new Map();
	for (const [id, m] of Object.entries(installed)) if (isAddonId(id) && isAddonFile(m?.file)) entries.set(id, { id, name: String(m.name || id), version: String(m.version || ''), file: m.file, description: '' });
	for (const c of addonCatalog || []) entries.set(c.id, { ...c });
	// Installed add-ons come first (the built-in Weather counts as installed). With fewer than 3 in all, a few others are offered too.
	const all = [...entries.values()];
	const mine = all.filter((e) => installed[e.id]), others = all.filter((e) => !installed[e.id]);
	const offer = STORE_BUILD ? others.length : Math.max(0, 3 - 1 - mine.length);   // store copies list every add-on they carry
	const wanted = others.find((e) => e.id === wantedAddonId);
	const shown = [...mine, ...others.filter((e) => e !== wanted).slice(0, offer), ...(wanted ? [wanted] : [])];
	if (!entries.size && !addonCatalog) { box.replaceChildren(weatherAddonItem(), el('span', 'setting-hint', 'Open this panel with an internet connection to see the available add-ons.'), browseAddonsLink()); return; }
	box.replaceChildren(weatherAddonItem(), ...shown.map((entry) => {
		const have = installed[entry.id];
		const item = el('div', 'addon-item');
		item.append(el('div', 'addon-name', entry.name + (have?.version ? ' · v' + have.version : entry.version ? ' · v' + entry.version : '')));
		if (entry.description) item.append(el('div', 'addon-desc', entry.description));
		if (entry.author) { const by = el('div', 'addon-desc'); by.append('By ', devTag(entry.author)); item.append(by); }
		// Entries made from an install record (catalog not loaded, or installed before permissions existed) may not have the lists
		const entryPerms = Array.isArray(entry.permissions) ? entry.permissions : null, entryHosts = Array.isArray(entry.hosts) ? entry.hosts : [];
		if (entryPerms) {
			const bits = entryPerms.map((p) => ADDON_PERMISSIONS[p]);
			if (entryHosts.length) bits.push('websites: ' + entryHosts.slice(0, 5).join(', ') + (entryHosts.length > 5 ? ` and ${entryHosts.length - 5} more` : ''));
			item.append(el('div', 'addon-desc', bits.length ? 'It uses ' + bits.join('; ') + '.' : 'It needs no extra access.'));
		}
		if (entryPerms && have && Array.isArray(have.permissions)) {
			const added = entryPerms.filter((p) => !have.permissions.includes(p));
			if (added.length) item.append(el('div', 'addon-desc', 'This update also asks for ' + added.map((p) => ADDON_PERMISSIONS[p]).join(' and ') + '.'));
		}
		const blocked = addonNeedsNewerAmpere(entry);
		if (blocked) item.append(el('div', 'addon-desc', `Needs Ampere v${entry.requires} or newer. You are running v${runningAmpereVersion()}, so update Ampere first.`));
		else if (entry.whatsNew && have && addonCatalog && compareVersions(entry.version, have.version || '0') > 0) item.append(el('div', 'addon-desc', `What's new in v${entry.version}: ${entry.whatsNew}`));
		if (addonErrors.has(entry.id)) item.append(el('div', 'addon-desc', 'Could not start: ' + addonErrors.get(entry.id)));
		const actions = el('div', 'addon-actions');
		if (!have) {
			const b = el('button', 'btn-link', 'Install'); b.disabled = addonBusy || blocked; b.onclick = () => installAddon(entry); actions.append(b);
		} else {
			if (addonCatalog && entry.version && compareVersions(entry.version, have.version || '0') > 0) {
				const u = el('button', 'btn-link', 'Update to v' + entry.version); u.disabled = addonBusy || blocked; u.onclick = () => installAddon(entry); actions.append(u);
			}
			const r = el('button', 'btn-link', 'Remove'); r.disabled = addonBusy; r.onclick = () => removeAddon(entry.id); actions.append(r);
		}
		item.append(actions);
		const status = el('div', 'setting-hint addon-status'); status.dataset.addon = entry.id; item.append(status);
		if (have && addonSettingsEls.has(entry.id)) item.append(addonSettingsEls.get(entry.id));
		return item;
	}), browseAddonsLink());
	paintAddonStatus();
}
let wantedAddonId = '';
function weatherAddonItem() {
	const item = el('div', 'addon-item');
	item.append(el('div', 'addon-name', 'Weather · built in'), el('div', 'addon-desc', 'The forecast card. It uses the weather button on the page and the city you choose there. Open-Meteo is the only website it talks to.'));
	return item;
}
function browseAddonsLink() {
	if (STORE_BUILD) return document.createDocumentFragment();   // the website's add-on page installs into a sideloaded copy, not a store copy
	const a = el('a', 'contact-link', 'See all add-ons');
	a.href = SOURCE_ORIGIN + 'Projects/Ampere/add-ons/'; a.target = '_blank'; a.rel = 'noopener noreferrer';
	const p = el('div', 'setting-hint'); p.append(a, document.createTextNode(' with screenshots, and install them from there.'));
	return p;
}

// An add-on picked on the Ampere add-ons page: the page leaves a note, this opens the add-ons list and starts the install
async function takeInstallRequest() {
	try {
		const cmd = (await chrome.storage.local.get('ampere-command'))['ampere-command'];
		if (!cmd || cmd.type !== 'install-addon' || !(Date.now() - cmd.at < 5 * 60 * 1000) || !isAddonId(cmd.id)) return;
		await chrome.storage.local.remove('ampere-command');
		wantedAddonId = cmd.id;
		document.getElementById('settingsSidebar').classList.add('open');
		await loadAddonCatalog();
		const entry = (addonCatalog || []).find((a) => a.id === cmd.id);
		if (entry && !addonsInstalled()[entry.id]) { document.getElementById('addonsBox')?.scrollIntoView?.(); installAddon(entry); }
	} catch { /* not in the extension, or no note */ }
}

async function loadAddonCatalog() {
	try {
		const res = await fetch(ADDONS_URL + 'addons.json?_=' + Date.now(), { cache: 'no-cache' });
		if (!res.ok) throw new Error('catalog ' + res.status);
		const json = await res.json();
		addonCatalog = (Array.isArray(json.addons) ? json.addons : []).filter((a) => a && isAddonId(a.id) && isAddonFile(a.file) && typeof a.name === 'string' && typeof a.version === 'string')
			.map((a) => ({ id: a.id, name: a.name.slice(0, 40), version: a.version, file: a.file, description: typeof a.description === 'string' ? a.description.slice(0, 300) : '', requires: typeof a.requires === 'string' && isVersionString(a.requires) ? a.requires : '', permissions: Array.isArray(a.permissions) ? a.permissions.filter((p) => Object.hasOwn(ADDON_PERMISSIONS, p)) : [], hosts: Array.isArray(a.hosts) ? a.hosts.filter((h) => typeof h === 'string' && /^[a-z0-9.-]{3,80}$/i.test(h)).slice(0, 20) : [], whatsNew: typeof a.whatsNew === 'string' ? a.whatsNew.slice(0, 300) : '', author: cleanCreator(a.author) || cleanCreator(OWNER_NAME) }));
		addonsStatus('');
	} catch { addonCatalog = null; addonsStatus('Could not load the list of add-ons.'); }
	renderAddons();
}

// Starts the add-ons that are installed. A broken add-on never stops the page.
async function initAddons() {
	for (const [id, meta] of Object.entries(addonsInstalled())) {
		if (!isAddonId(id) || !isAddonFile(meta?.file)) continue;
		const box = el('div', 'addon-settings');
		addonSettingsEls.set(id, box);
		try {
			const mod = await import('./addons/' + meta.file);
			if (!mod.default || mod.default.id !== id || typeof mod.default.init !== 'function') throw new Error('not a valid add-on');
			addonLive.set(id, mod.default.init(makeAddonApi(id, box)) || {});
		} catch (e) {
			addonErrors.set(id, /Failed to fetch|Cannot find|Unable to resolve|error loading/i.test(String(e.message)) ? 'its file is missing from the addons folder' : String(e.message).slice(0, 120));
			console.warn('[NewTab] add-on failed:', id, e);
		}
	}
	renderAddons();
	openRequestedPanel();
	takeInstallRequest();
}

// A notification from the background worker was clicked: open the card of the add-on that sent it
async function openRequestedPanel() {
	if (typeof chrome === 'undefined' || !chrome.storage?.local || !chrome.runtime?.id) return;
	try {
		const req = (await chrome.storage.local.get('ampere-open'))['ampere-open'];
		if (!req) return;
		await chrome.storage.local.remove('ampere-open');
		if (typeof req.addon !== 'string' || !(Date.now() - req.at < 120000)) return;
		[...addonPanels].find((p) => p.addonId === req.addon)?.open();
	} catch { /* ignore */ }
}
if (typeof chrome !== 'undefined' && chrome.storage?.onChanged && chrome.runtime?.id) {
	chrome.storage.onChanged.addListener((changes, area) => { if (area !== 'local') return; if (changes['ampere-open']?.newValue) openRequestedPanel(); if (changes['ampere-command']?.newValue?.type === 'install-addon') takeInstallRequest(); });
}

loadLogo();
setEngine(localStorage.getItem('preferredEngine') || 'google');
renderEngineSettings();
applyVisibility();
buildVisibilityBox();
syncWeatherSettings();
loadWeather(false);
setInterval(() => loadWeather(false), WEATHER_TTL_MS);
renderShortcuts();
loadNews();
setInterval(() => { if (!document.hidden) loadNews(); }, NEWS_CHECK_EVERY_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadNews(); });
loadWorld();
renderAddons();
// ─── Clock settings ──────────────────────────────
{
	const c24 = document.getElementById('clock24'), cs = document.getElementById('clockSeconds'), sz = document.getElementById('clockSize'), szv = document.getElementById('clockSizeValue');
	c24.checked = clockOpts.h24; cs.checked = clockOpts.seconds; sz.value = clockOpts.size; szv.textContent = clockOpts.size;
	const save = () => { localStorage.setItem('clock24', c24.checked ? '1' : '0'); localStorage.setItem('clockSeconds', cs.checked ? '1' : '0'); localStorage.setItem('clockSize', sz.value); szv.textContent = sz.value; loadClockOpts(); updateClock(); };
	c24.onchange = cs.onchange = sz.oninput = save;
}

// ─── Welcome card (shown once, right after installing) ──
try {
	if (typeof chrome !== 'undefined' && chrome.storage?.local && (await chrome.storage.local.get('welcome')).welcome) {
		await chrome.storage.local.remove('welcome');
		if (localStorage.getItem('searchSuggest') === null) localStorage.setItem('searchSuggest', '1');   // new installs start with suggestions on; they can switch them off in Settings
		const card = document.getElementById('welcome'), close = () => { card.hidden = true; document.removeEventListener('keydown', onKey); };
		const onKey = (e) => { if (e.key === 'Escape') close(); };
		card.hidden = false; card.addEventListener('click', (e) => { if (e.target === card) close(); }); document.getElementById('welcomeClose').onclick = close; document.addEventListener('keydown', onKey);
	}
} catch (e) { console.warn('[NewTab] welcome card not shown:', e && e.message); }

initAddons();

// On load: silently connect to stored folder, check for notifications and auto-updates.
// Uses only queryPermission — no user gesture needed for extension pages in Chrome.
getHandle().then(async (handle) => {
	if (!handle) return;
	// This page is also hosted on the website as a live preview: there it must never touch the linked extension folder
	if (!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id)) return;
	const perm = await handle.queryPermission({ mode: 'readwrite' });
	if (perm !== 'granted') return;
	extDirHandle = handle;
	await silentUpdateCheck();
}).catch(() => {}).then(() => checkUpdateNotice()).catch((e) => console.warn('[NewTab] Update notice check failed:', e.message));

// ─── Event bindings ───────────────────────────────────────────────────────
document.getElementById('settingsBtn').onclick = () => {
	document.getElementById('settingsSidebar').classList.add('open');
	checkFolderAccess();
	if (!addonCatalog) loadAddonCatalog();
};
document.getElementById('closeSidebarBtn').onclick = () => document.getElementById('settingsSidebar').classList.remove('open');

// "input" fires while dragging in the colour picker, so the preview is live
document.getElementById('bgTopInput').addEventListener('input', () => applyGradient(true));
document.getElementById('bgBottomInput').addEventListener('input', () => applyGradient(true));
document.getElementById('bgDirectionInput').addEventListener('change', () => applyGradient(true));

document.getElementById('bgPowerInput').oninput = (e) => {
	document.getElementById('bgPowerValue').textContent = e.target.value;
	applyGradient(true);
};
document.getElementById('bgStepsInput').oninput = (e) => {
	document.getElementById('bgStepsValue').textContent = e.target.value;
	applyGradient(true);
};

document.getElementById('bgResetBtn').onclick = resetBackground;

// Picture background and theme
document.getElementById('bgModeInput').onchange = (e) => {
	localStorage.setItem('bgMode', e.target.value);
	syncBackgroundMode(); paintBackground();
};
document.getElementById('bgFileInput').onchange = async (e) => {
	const file = e.target.files[0];
	e.target.value = '';
	const status = document.getElementById('bgPictureStatus');
	if (!file) return;
	if (!file.type.startsWith('image/')) { status.textContent = 'That file is not a picture'; return; }
	if (file.size > 25 * 1024 * 1024) { status.textContent = 'Picture is over 25 MB'; return; }
	try {
		await bgDbSet(file);
		localStorage.removeItem('bgImageUrl');
		localStorage.removeItem('bgPreset');
		localStorage.setItem('bgMode', 'picture');
		syncBackgroundMode(); await loadPictureSource();
	} catch { status.textContent = 'Could not save the picture'; }
};
document.getElementById('bgImageUrlApply').onclick = async () => {
	const url = safeHttpsUrl(document.getElementById('bgImageUrlInput').value.trim());
	const status = document.getElementById('bgPictureStatus');
	if (!url) { status.textContent = 'Enter a full https:// address'; return; }
	localStorage.setItem('bgImageUrl', url);
	localStorage.removeItem('bgPreset');
	localStorage.setItem('bgMode', 'picture');
	try { await bgDbSet(null); } catch { /* nothing stored */ }
	syncBackgroundMode(); await loadPictureSource();
};
document.getElementById('bgPictureRemove').onclick = async () => {
	localStorage.removeItem('bgImageUrl');
	localStorage.removeItem('bgPreset');
	try { await bgDbSet(null); } catch { /* nothing stored */ }
	await loadPictureSource();
};
document.getElementById('bgPresetGrid').replaceChildren(...BG_PRESETS.map((p) => {
	const b = el('button', 'preset-swatch');
	b.dataset.id = p.id; b.title = p.name; b.setAttribute('aria-label', p.name + ' background');
	b.style.background = p.css;
	b.append(el('span', null, p.name));
	b.onclick = async () => {
		localStorage.setItem('bgPreset', p.id);
		localStorage.removeItem('bgImageUrl');
		localStorage.setItem('bgMode', 'picture');
		try { await bgDbSet(null); } catch { /* nothing stored */ }
		syncBackgroundMode(); await loadPictureSource();
	};
	return b;
}));
{
	const steps = document.getElementById('bgFireSteps'), chaos = document.getElementById('bgFireChaos'), daily = document.getElementById('bgFireDaily');
	steps.value = settingGet('bgFireSteps') || '8'; chaos.value = settingGet('bgFireChaos') || '60'; daily.checked = settingGet('bgFireDaily') === '1';
	document.getElementById('bgFireStepsValue').textContent = steps.value; document.getElementById('bgFireChaosValue').textContent = chaos.value + '%';
	steps.oninput = () => { settingSet('bgFireSteps', steps.value); document.getElementById('bgFireStepsValue').textContent = steps.value; paintBackground(); };
	chaos.oninput = () => { settingSet('bgFireChaos', chaos.value); document.getElementById('bgFireChaosValue').textContent = chaos.value + '%'; paintBackground(); };
	daily.onchange = () => { settingSet('bgFireDaily', daily.checked ? '1' : '0'); paintBackground(); };
	document.getElementById('bgFireShuffle').onclick = () => { settingSet('bgFireSeed', String(Math.random()).slice(2, 10)); daily.checked = false; settingSet('bgFireDaily', '0'); paintBackground(); };
}
const liveStyleSel = document.getElementById('bgLiveStyle');
liveStyleSel.replaceChildren(...LIVE_STYLES.map(([v, t]) => { const o = el('option', null, t); o.value = v; return o; }));
liveStyleSel.value = localStorage.getItem('bgLiveStyle') || 'dots';
document.getElementById('bgLiveColor').value = localStorage.getItem('bgLiveColor') || '#6ea8ff';
liveStyleSel.onchange = () => { localStorage.setItem('bgLiveStyle', liveStyleSel.value); paintBackground(); };
document.getElementById('bgLiveOn').onchange = (e) => { localStorage.setItem('bgLive', e.target.checked ? '1' : '0'); syncBackgroundMode(); paintBackground(); };
document.getElementById('bgLiveColor').oninput = (e) => { localStorage.setItem('bgLiveColor', e.target.value); paintBackground(); };

// Gallery: pictures kept in the Ampere folder on the site (Projects/Ampere/Backgrounds). Hidden when there are none.
let galleryLoaded = false;
// The gallery has two sources: pictures kept in this repository (Backgrounds/index.json) and the big gallery, served by its own
// worker (workers/gallery; the pictures are not in the public repository). Set GALLERY_ORIGIN after the first deploy; empty hides it.
const GALLERY_ORIGIN = '';   // Either source may be empty or unreachable.
const GALLERY_PAGE = 24;
const GALLERY_FILE = /^[\w. -]{1,120}\.(jpe?g|png|webp|avif)$/i;
async function galleryList(base, withThumb) {
	try {
		const res = await fetch(base + 'index.json', { cache: 'no-cache' });
		if (!res.ok) return [];
		return ((await res.json()).images || []).filter((i) => i && typeof i.file === 'string' && GALLERY_FILE.test(i.file)).slice(0, 1000).map((i) => ({
			url: base + (withThumb ? 'f/' : '') + encodeURIComponent(i.file), thumb: base + (withThumb ? 't/' : '') + encodeURIComponent(i.file),
			name: clip(i.name || i.file, 80), author: cleanCreator(i.author), license: clip(i.license, 60), source: safeHttpsUrl(i.source)
		}));
	} catch { return []; }
}
async function loadGallery() {
	if (galleryLoaded) return;
	galleryLoaded = true;
	const box = document.getElementById('bgGallery'), grid = document.getElementById('bgGalleryGrid');
	const lists = await Promise.all([galleryList(SOURCE_ORIGIN + 'Projects/Ampere/Backgrounds/', false), GALLERY_ORIGIN ? galleryList(GALLERY_ORIGIN.replace(/\/?$/, '/'), true) : []]);
	const list = lists.flat();
	if (!list.length) { galleryLoaded = false; box.hidden = true; return; }   // offline or no gallery yet: nothing shown, try again next time
	let shown = 0;
	const more = el('button', 'btn-link', 'Show more'); more.type = 'button'; more.style.marginTop = '8px';
	const addPage = () => {
		const next = list.slice(shown, shown + GALLERY_PAGE); shown += next.length;
		more.before(...next.map((item) => {
			const b = el('button', 'preset-swatch'); b.type = 'button';
			b.title = item.name + (item.author ? ' · by ' + item.author.name : '') + (item.license ? ' · ' + item.license : ''); b.setAttribute('aria-label', item.name + ' background');
			const img = document.createElement('img'); img.src = item.thumb; img.loading = 'lazy'; img.decoding = 'async'; img.alt = ''; img.referrerPolicy = 'no-referrer';
			img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit';
			b.style.position = 'relative'; b.append(img, el('span', null, item.name));
			if (item.author?.avatar) { const pic = el('img', 'news-dev-pic'); pic.alt = ''; pic.referrerPolicy = 'no-referrer'; pic.src = item.author.avatar; pic.title = 'By ' + item.author.name; pic.onerror = () => pic.remove(); pic.style.cssText = 'position:absolute;top:4px;right:4px;border:1px solid rgba(255,255,255,0.6)'; b.appendChild(pic); }
			b.onclick = async () => {
				localStorage.setItem('bgImageUrl', item.url); localStorage.removeItem('bgPreset'); localStorage.setItem('bgMode', 'picture');
				try { await bgDbSet(null); } catch { /* nothing stored */ }
				syncBackgroundMode(); await loadPictureSource();
			};
			return b;
		}));
		more.hidden = shown >= list.length;
	};
	grid.replaceChildren(more); addPage();
	more.onclick = addPage;
	box.hidden = false;
}

document.getElementById('bgDimInput').oninput = (e) => {
	localStorage.setItem('bgDim', e.target.value);
	document.getElementById('bgDimValue').textContent = e.target.value + '%';
	paintBackground();
};
// Fonts: one choice for the time, date, search bar and shortcuts, another for everything else (see fonts.js)
function setupFonts() {
	const pairs = [['fontInput', 'fontCustomInput', 'uiFont', 'uiFontCustom'], ['fontAllInput', 'fontAllCustomInput', 'uiFontAll', 'uiFontAllCustom']];
	const hint = document.getElementById('fontHint');
	for (const [selId, txtId, key, customKey] of pairs) {
		const sel = document.getElementById(selId), txt = document.getElementById(txtId);
		sel.replaceChildren(...FONT_CHOICES.map(([v, t]) => { const o = el('option', null, t); o.value = v; return o; }));
		sel.value = FONT_CHOICES.some(([v]) => v === (localStorage.getItem(key) || '')) ? (localStorage.getItem(key) || '') : '';
		txt.value = localStorage.getItem(customKey) || '';
		txt.hidden = sel.value !== 'custom';
		sel.onchange = () => { localStorage.setItem(key, sel.value); txt.hidden = sel.value !== 'custom'; if (!txt.hidden) { txt.focus(); hint.textContent = 'Type the name of any font installed on this computer; it changes as you type. (The Browse button is only for suggestions.)'; } else if (!document.getElementById('fontInput').value.includes('custom') && document.getElementById('fontInput').value !== 'custom' && document.getElementById('fontAllInput').value !== 'custom') hint.textContent = ''; applyFonts(); };
		txt.oninput = () => {
			const name = cleanFontName(txt.value);
			if (txt.value.trim()) localStorage.setItem(customKey, name); else localStorage.removeItem(customKey);
			hint.textContent = txt.value.trim() && !name ? 'That is not a valid font name.' : '';
			applyFonts();
		};
	}
	// Chrome can list the installed fonts after a click and an OK from the person
	const find = document.getElementById('fontFindBtn');
	find.hidden = !window.queryLocalFonts;
	find.onclick = async () => {
		const names = await installedFonts();
		document.getElementById('fontList').replaceChildren(...names.map((n) => { const o = document.createElement('option'); o.value = n; return o; }));
		hint.textContent = names.length ? `${names.length} fonts found. Start typing in the custom box to pick one.` : 'No fonts were listed (access not allowed).';
	};
	applyFonts();
}
setupFonts();
document.getElementById('themeInput').onchange = (e) => {
	localStorage.setItem('theme', e.target.value);
	applyTheme();
};
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (localStorage.getItem('theme') === 'system') applyTheme(); });

// Logo colour controls
logoOutlineInput.addEventListener('input', () => {
	localStorage.setItem('logoOutline', logoOutlineInput.value);
	refreshLogo();
});
logoFillInput.addEventListener('input', () => {
	localStorage.setItem('logoFill', logoFillInput.value);
	refreshLogo();
});
logoMatchToggle.addEventListener('change', () => {
	localStorage.setItem('logoMatchBg', logoMatchToggle.checked ? '1' : '0');
	syncLogoControls();
	refreshLogo();
});
document.getElementById('logoResetBtn').onclick = resetLogoColours;

document.getElementById('btnLinkFolder').onclick = linkExtensionFolder;
document.getElementById('extUpdateToggle').onchange = toggleAutoUpdate;

// stopPropagation: otherwise the click bubbles to window.onclick below, which
// closes the dropdown again in the same click (it could never be seen open).
document.querySelector('.engine-switcher').onclick = (e) => {
	e.stopPropagation();
	document.getElementById('shortcutContextMenu').style.display = 'none';
	const menu = document.getElementById('engineDropdown');
	menu.classList.toggle('show');
	if (menu.classList.contains('show')) {   // never taller than the room left on screen; the rest scrolls
		menu.style.maxHeight = Math.max(140, window.innerHeight - menu.getBoundingClientRect().top - 16) + 'px';
		menu.scrollTop = 0;
	}
};
document.getElementById('userQuery').addEventListener('input', previewEngineIcon);

// ─── Search suggestions (suggest.js; only when switched on in Settings) ───
{
	const input = document.getElementById('userQuery'), menu = document.getElementById('suggestMenu'), toggle = document.getElementById('searchSuggest');
	const SEARCH_ICON = '<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"/></svg>';
	const on = () => localStorage.getItem('searchSuggest') === '1';
	let timer = 0, ctl = null, items = [], index = -1, typed = '';
	const group = input.closest('.input-group');
	const lineTo = (px) => group.style.setProperty('--sg-h', px + 'px');   // hide the underline while suggestions are open
	const close = () => { lineTo(0); menu.hidden = true; menu.replaceChildren(); items = []; index = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
	const highlight = (i) => { index = i; [...menu.children].forEach((c, n) => { c.classList.toggle('on', n === i); if (n === i) input.setAttribute('aria-activedescendant', c.id); }); if (i < 0) input.removeAttribute('aria-activedescendant'); };
	const choose = (text) => { input.value = text; close(); document.getElementById('searchForm').requestSubmit(); };
	function show(list, prefix, word) {
		items = list; index = -1;
		menu.replaceChildren(...list.map((text, n) => {
			const row = el('div', 'suggest-item'); row.id = 'sg' + n; row.setAttribute('role', 'option');
			row.append(markup(SEARCH_ICON));
			const label = el('span');
			if (text.toLowerCase().startsWith(word.toLowerCase())) label.append(document.createTextNode(text.slice(0, word.length)), el('b', null, text.slice(word.length)));
			else label.textContent = text;
			row.appendChild(label);
			row.onmousedown = (e) => { e.preventDefault(); choose(prefix + text); };   // before the input loses focus
			return row;
		}));
		menu.hidden = !list.length; input.setAttribute('aria-expanded', String(!menu.hidden));
		lineTo(menu.hidden ? 0 : menu.offsetHeight - 46);
	}
	function refresh() {
		clearTimeout(timer); if (ctl) ctl.abort();
		const raw = input.value; typed = raw;
		if (!on() || !raw.trim()) { close(); return; }
		const r = resolveSearch(raw);
		if (!canSuggest(r.engine.id) || !r.query) { close(); return; }
		const prefix = r.viaPrefix ? raw.trim().split(/\s+/)[0] + ' ' : '';
		timer = setTimeout(async () => {
			ctl = new AbortController();
			const list = await suggest(r.engine.id, r.query, ctl.signal);
			if (input.value === typed && document.activeElement === input) show(list, prefix, r.query);
		}, 130);
	}
	input.addEventListener('input', refresh);
	input.addEventListener('blur', () => setTimeout(close, 120));
	input.addEventListener('keydown', (e) => {
		if (menu.hidden || !items.length) return;
		if (e.key === 'ArrowDown') { e.preventDefault(); highlight((index + 1) % items.length); }
		else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(index <= 0 ? items.length - 1 : index - 1); }
		else if (e.key === 'Escape') { e.preventDefault(); close(); }
		else if (e.key === 'Enter' && index >= 0) { e.preventDefault(); menu.children[index].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }
	});
	toggle.checked = on();
	toggle.onchange = () => { localStorage.setItem('searchSuggest', toggle.checked ? '1' : '0'); if (!toggle.checked) close(); };
}
document.getElementById('engineAddBtn').onclick = addCustomEngine;

// ─── Apps button: Google and Microsoft shortcuts ───
const APPS_ICONS = SOURCE_ORIGIN + 'Projects/icons/';
const APPS = [
	['Google', [
		['Account', 'Account', 'https://myaccount.google.com/'], ['Search', 'Google', 'https://www.google.com/'], ['Gmail', 'Gmail', 'https://mail.google.com/'], ['Drive', 'Drive', 'https://drive.google.com/'],
		['Docs', 'Docs', 'https://docs.google.com/document/'], ['Sheets', 'Sheets', 'https://docs.google.com/spreadsheets/'], ['Slides', 'Slides', 'https://docs.google.com/presentation/'],
		['Forms', 'Forms', 'https://docs.google.com/forms/'], ['Calendar', 'Calendar', 'https://calendar.google.com/'], ['Meet', 'Meet', 'https://meet.google.com/'],
		['Chat', 'Chat', 'https://chat.google.com/'], ['Keep', 'Keep', 'https://keep.google.com/'], ['Tasks', 'Tasks', 'https://tasks.google.com/'],
		['Photos', 'Photos', 'https://photos.google.com/'], ['Maps', 'Maps', 'https://maps.google.com/'], ['YouTube', 'YouTube', 'https://www.youtube.com/'],
		['Translate', 'Translate', 'https://translate.google.com/'], ['News', 'News', 'https://news.google.com/'], ['Play', 'Play', 'https://play.google.com/'],
		['Gemini', 'Gemini', 'https://gemini.google.com/'], ['Earth', 'Earth', 'https://earth.google.com/web/']
	]],
	['Microsoft', [
		['Microsoft', 'Microsoft', 'https://www.microsoft.com/'], ['365', 'Office', 'https://www.microsoft365.com/'], ['Outlook', 'Outlook', 'https://outlook.live.com/mail/'],
		['Word', 'Word', 'https://www.microsoft365.com/launch/word'], ['Excel', 'Excel', 'https://www.microsoft365.com/launch/excel'], ['PowerPoint', 'PowerPoint', 'https://www.microsoft365.com/launch/powerpoint'],
		['OneNote', 'OneNote', 'https://www.microsoft365.com/launch/onenote'], ['OneDrive', 'OneDrive', 'https://onedrive.live.com/'], ['Teams', 'Teams', 'https://teams.microsoft.com/'],
		['SharePoint', 'SharePoint', 'https://www.microsoft365.com/launch/sharepoint'], ['To Do', 'ToDo', 'https://to-do.live.com/'], ['Planner', 'Planner', 'https://tasks.office.com/'],
		['Loop', 'Loop', 'https://loop.microsoft.com/'], ['Copilot', 'Copilot', 'https://copilot.microsoft.com/'], ['Bing', 'Bing', 'https://www.bing.com/'],
		['Edge', 'Edge', 'https://www.microsoft.com/edge'], ['Windows', 'Windows', 'https://www.microsoft.com/windows'], ['Clipchamp', 'Clipchamp', 'https://app.clipchamp.com/']
	]]
];
// One-colour logos (they follow the button's text colour): the middle of the 9-dot button and the tab labels
const APPS_MARKS = {
	Google: 'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
	Microsoft: 'M1 1h10.2v10.2H1zM12.8 1H23v10.2H12.8zM1 12.8h10.2V23H1zM12.8 12.8H23V23H12.8z'
};
const appsMark = (group) => { const NS = 'http' + '://www.w3.org/2000/svg'; const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'currentColor'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', APPS_MARKS[group]); s.appendChild(p); return s; };
const appsTab = () => { let t = null; try { t = localStorage.getItem('appsTab'); } catch { /* not saved */ } return t === 'Microsoft' ? 'Microsoft' : 'Google'; };
function showAppsTab(group, remember) {
	const menu = document.getElementById('appsMenu');
	document.getElementById('appsBtn').dataset.tab = group.toLowerCase();
	for (const t of menu.querySelectorAll('.apps-tab')) t.setAttribute('aria-selected', String(t.dataset.group === group));
	for (const g of menu.querySelectorAll('.apps-grid')) g.hidden = g.dataset.group !== group;
	if (remember) { try { localStorage.setItem('appsTab', group); } catch { /* not saved */ } }
}
document.getElementById('appsBtn').dataset.tab = appsTab().toLowerCase();
function buildAppsMenu() {
	const menu = document.getElementById('appsMenu');
	const tabs = el('div', 'apps-tabs'); tabs.setAttribute('role', 'tablist');
	const parts = [tabs];
	for (const [group, items] of APPS) {
		const tab = el('button', 'apps-tab'); tab.type = 'button'; tab.setAttribute('role', 'tab'); tab.dataset.group = group;
		tab.append(appsMark(group), el('span', '', group)); tab.onclick = () => showAppsTab(group, true); tabs.appendChild(tab);
		const grid = el('div', 'apps-grid'); grid.dataset.group = group;
		for (const [label, icon, url] of items) {
			const a = el('a', 'apps-item'); a.href = url; a.setAttribute('role', 'menuitem'); a.rel = 'noopener noreferrer';
			const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.src = APPS_ICONS + (group === 'Google' ? 'Google_' : 'MS_') + icon + '.svg';
			img.onerror = () => { const f = el('span', 'apps-fallback', label.slice(0, 1)); img.replaceWith(f); };   // offline: a letter instead
			a.append(img, el('span', '', label)); grid.appendChild(a);
		}
		parts.push(grid);
	}
	menu.replaceChildren(...parts);
	showAppsTab(appsTab(), false);
}
function setAppsOpen(open) {
	const menu = document.getElementById('appsMenu'), btn = document.getElementById('appsBtn');
	if (open && !menu.childElementCount) buildAppsMenu();
	if (open) { document.getElementById('weatherCard').hidden = true; if (typeof closeAddonPanels === 'function') closeAddonPanels(); }
	menu.hidden = !open; btn.setAttribute('aria-expanded', String(open));
}
document.getElementById('appsBtn').onclick = (e) => { e.stopPropagation(); setAppsOpen(document.getElementById('appsMenu').hidden); };
document.getElementById('appsMenu').onclick = (e) => e.stopPropagation();
document.addEventListener('click', () => setAppsOpen(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setAppsOpen(false); });
document.getElementById('weatherBtn').addEventListener('click', () => setAppsOpen(false));

// Weather and backup controls
document.getElementById('weatherToggle').onchange = (e) => setWeatherEnabled(e.target.checked);
document.getElementById('weatherBtn').onclick = (e) => {
	e.stopPropagation();
	if (document.getElementById('weatherCard').hidden) openWeatherCard(); else closeWeatherCard();
};
document.getElementById('weatherCard').onclick = (e) => e.stopPropagation();   // clicks inside the card must not close it
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeWeatherCard(); });
document.getElementById('weatherCityBtn').onclick = findWeatherCity;
document.getElementById('weatherCityInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') findWeatherCity(); });
document.getElementById('weatherUnitInput').onchange = (e) => { localStorage.setItem('weatherUnit', e.target.value); loadWeather(true); };
document.getElementById('exportBtn').onclick = exportSettings;
document.getElementById('importFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importSettings(f); };

// While dragging a shortcut near the top or bottom edge of a scrolling grid, scroll it
document.getElementById('shortcutsGrid').addEventListener('dragover', (e) => {
	const grid = e.currentTarget, r = grid.getBoundingClientRect();
	if (grid.scrollHeight <= grid.clientHeight) return;
	if (e.clientY < r.top + 36) grid.scrollTop -= 14;
	else if (e.clientY > r.bottom - 36) grid.scrollTop += 14;
});

// Shortcut dialog
document.getElementById('advancedToggle').onclick = () => {
	setAdvancedOpen(document.getElementById('advancedSection').hidden);
};
document.querySelector('.btn-cancel').onclick = () => document.getElementById('addShortcutModal').close();
document.querySelector('.btn-save').onclick = () => {
	const url = normalizeUrl(document.getElementById('shortcutUrl').value);
	if (!url) { document.getElementById('shortcutUrl').focus(); return; }

	let name = document.getElementById('shortcutName').value.trim();
	if (!name) {
		try { name = new URL(url).hostname.replace(/^www\./, ''); } catch { name = url; }
	}

	const sc = safeParseShortcuts();
	const editIndex = document.getElementById('editShortcutIndex').value;
	const newShortcut = {
		name,
		url,
		icon: document.getElementById('shortcutIcon').value.trim()
	};

	if (editIndex !== '') {
		sc[Number(editIndex)] = newShortcut;
	} else {
		sc.push(newShortcut);
	}

	localStorage.setItem('shortcuts', JSON.stringify(sc));
	renderShortcuts();
	document.getElementById('addShortcutModal').close();
};

// What's new + Check for Updates live on the Updates page (reachable any time from Settings → About)
document.getElementById('viewChangelogBtn').onclick = () => openUpdatesPage();
if (STORE_BUILD) { const w = document.querySelector('#welcomeAddons'); if (w) w.lastChild.textContent = ' Install notes, a planner, prayer times and more from Settings, only when you want them.'; }
if (STORE_BUILD) { const l = document.querySelector('#viewChangelogBtn')?.closest('.setting-row')?.querySelector('.setting-label'); if (l) l.textContent = "What's new"; }

// News panel, settings toggle and keyboard
newsEls.btn.onclick = () => (newsEls.panel.classList.contains('open') ? closeNews() : openNews());
document.getElementById('closeNewsBtn').onclick = closeNews;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNews(); });
document.getElementById('tabDev').onclick = () => setNewsTab('dev');
document.getElementById('tabWorld').onclick = () => { setNewsTab('world'); renderWorld(); };
const srcBox = document.getElementById('worldSourceBox');
srcBox.replaceChildren(...WORLD_SOURCES.map((s) => {
	const label = el('div', 'setting-row');
	const cb = el('input'); cb.type = 'checkbox'; cb.value = s.id;
	cb.onchange = () => {
		const ids = Array.from(srcBox.querySelectorAll('input:checked')).map((i) => i.value);
		lsSet('worldSources', ids); loadWorld();
	};
	const sw = el('label', 'toggle');   // same switch look as the other settings
	sw.append(cb, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
	const name = el('span', 'setting-label src-name');
	name.append(srcLogo(s.id), document.createTextNode(s.name));
	label.append(name, sw);
	return label;
}));
document.getElementById('worldToggle').onchange = (e) => {
	localStorage.setItem('worldEnabled', e.target.checked ? '1' : '0');
	syncWorldSettings(); updateNewsBtn(); loadWorld();
};
syncWorldSettings();
newsEls.toggle.checked = newsEnabled();
newsEls.toggle.onchange = () => {
	localStorage.setItem('newsEnabled', newsEls.toggle.checked ? '1' : '0');
	if (newsEls.toggle.checked) loadNews(); else hideNewsUi();
	updateNewsBtn();
};

window.onclick = () => {
	closeWeatherCard();
	document.getElementById('engineDropdown').classList.remove('show');
	document.getElementById('shortcutContextMenu').style.display = 'none';
};

document.getElementById('menuEditBtn').onclick = () => {
	if (safeParseShortcuts()[activeShortcutIndex]) openShortcutModal(activeShortcutIndex);
	document.getElementById('shortcutContextMenu').style.display = 'none';
};

document.getElementById('menuDeleteBtn').onclick = () => {
	const sc = safeParseShortcuts();
	sc.splice(activeShortcutIndex, 1);
	localStorage.setItem('shortcuts', JSON.stringify(sc));
	renderShortcuts();
};

document.getElementById('searchForm').onsubmit = (e) => {
	e.preventDefault();
	const raw = document.getElementById('userQuery').value.trim();
	if (!raw) return;
	if (raw.includes('.') && !raw.includes(' ')) {   // looks like a web address: go straight there
		window.location.href = raw.startsWith('http') ? raw : 'https://' + raw;
		return;
	}
	const { engine, query } = resolveSearch(raw);
	window.location.href = engine.url.split('%s').join(encodeURIComponent(query));
};

// Tells guard.js this page finished starting (after an update, a page that never gets here is rolled back)
window.__ampereReady = true;
