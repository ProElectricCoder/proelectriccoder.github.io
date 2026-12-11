// Ampere popup: the toolbar button opens a small version of the new tab page.
// It shows the time, date, search bar and shortcuts, or (Settings → "Show") one add-on's own interface.
// Styles are copied from NewTab.html, so the popup always looks like the new tab page.
import { BUILTIN_ENGINES } from './engines.js';
import { REMOTE_BASE, compareVersions, downloadRelease, installRelease, createUpdateProgress, getHandle, packRelease, unpackRelease, readBytesFrom, writeFileTo, sha256Hex, validateAddonText } from './updater.js';
import { WEATHER_TTL_MS, validWeather, renderWeatherBody, fetchForecast, geocodeCity } from './weather.js';
// The same gradient engine as the new tab page (a plain two-colour gradient if the file is missing)
let cubicGradient;
try { ({ cubicGradient } = await import('./CubicGradient.js')); }
catch { cubicGradient = ({ direction = 'to bottom right', start = '#000000', end = '#000066' } = {}) => `linear-gradient(${direction}, ${start}, ${end})`; }

const $ = (s, r = document) => r.querySelector(s);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function lsGet(k, f) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } }
const safeHttpsUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };
const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const SVG = 'http://www.w3.org/2000/svg';
function icon(d, size = 18) {
	const svg = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
	svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.setAttribute('fill', 'none');
	svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.7'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
	p.setAttribute('d', d); svg.appendChild(p); return svg;
}
const ICON_GEAR = 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z';
const ICON_TAB = 'M4 5h16v14H4zM4 9h16';

// ─── Look: the new tab page's styles, theme and background ───
async function loadLook() {
	try {
		const html = await (await fetch('NewTab.html')).text();
		const doc = new DOMParser().parseFromString(html, 'text/html');
		const css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n');
		const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
	} catch (e) { console.warn('[popup] could not copy the new tab styles:', e.message); }
	const mine = document.createElement('style');
	mine.textContent = `
		html, body { width: 380px; min-width: 380px; height: auto; min-height: 120px; max-height: 600px; overflow-x: hidden; overflow-y: auto; }
		body { display: block; justify-content: initial; align-items: initial; visibility: visible; padding-bottom: 10px; }
		html.wide, html.wide body { width: 480px; min-width: 480px; }
		html.wide body { min-height: 420px; }
		#popBar { display: flex; align-items: center; justify-content: flex-end; gap: 4px; padding: 8px 10px 0; }
		.pop-btn { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 8px; border: none; background: none; color: rgba(255,255,255,0.6); cursor: pointer; }
		.pop-btn:hover { color: #fff; background: rgba(255,255,255,0.1); }
		html[data-theme="light"] .pop-btn { color: rgba(0,0,0,0.55); } html[data-theme="light"] .pop-btn:hover { color: #000; background: rgba(0,0,0,0.08); }
		.pop-title { margin-right: auto; padding-left: 6px; font-size: 0.8rem; opacity: 0.7; letter-spacing: 0.04em; }
		#popClock { text-align: center; padding: 6px 16px 0; }
		#popClock .clock { font-size: 2.3rem; margin-bottom: 2px; }
		#popClock .date { font-size: 0.9rem; margin-bottom: 12px; }
		html[data-theme="light"] #popClock .clock { text-shadow: none; } html[data-theme="light"] #popClock .date { color: rgba(0,0,0,0.6); text-shadow: none; }
		#popSearch { padding: 6px 16px 0; } #popSearch .search-container { padding: 0; max-width: none; }
		#popSearch .dropdown-menu { right: 0; left: auto; max-height: 220px; }
		#shortcutsGrid { position: static; margin: 10px 8px 0; max-height: 330px; overflow-y: auto; transform: none; width: auto; max-width: none; padding: 0 4px; }
		#popStage { padding: 4px 12px 0; }
		#popStage .weather-card { position: static; width: auto !important; max-height: none; border: none; background: transparent; box-shadow: none; backdrop-filter: none; padding: 8px 4px; z-index: auto; }
		#popStage .weather-card .news-card-close { display: none; }
		.pop-settings { margin: 8px 12px 0; padding: 12px; border-radius: 10px; background: rgba(255,255,255,0.07); }
		html[data-theme="light"] .pop-settings { background: rgba(0,0,0,0.05); }
		.pop-empty { padding: 24px 16px; text-align: center; opacity: 0.7; font-size: 0.9rem; }
		.pop-toast { margin: 8px 12px 0; padding: 8px 12px; border-radius: 10px; background: rgba(255,255,255,0.1); font-size: 0.85rem; }
	`;
	document.head.appendChild(mine);
	const t = localStorage.getItem('theme') || 'dark';
	const theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
	document.documentElement.dataset.theme = theme;
	{ const f = localStorage.getItem('uiFont'), stacks = { electrolyte: "'Electrolyte', ui-monospace, Consolas, monospace", mono: "ui-monospace, 'SF Mono', Consolas, monospace", serif: "Georgia, 'Times New Roman', serif", rounded: "ui-rounded, 'Segoe UI', system-ui, sans-serif" };
	  if (stacks[f]) { document.documentElement.style.setProperty('--ui-font', stacks[f]); document.documentElement.dataset.font = f;
	    if (f === 'electrolyte') { const s = document.createElement('style'); s.textContent = "@font-face { font-family: 'Electrolyte'; src: url('https://proelectriccoder.pages.dev/Fonts/Electrolyte.otf') format('opentype'); font-display: swap; }"; document.head.appendChild(s); } } }
	const custom = localStorage.getItem('bgCustom') === '1' && /^#[0-9a-f]{6}$/i.test(localStorage.getItem('bgTop') || '') && /^#[0-9a-f]{6}$/i.test(localStorage.getItem('bgBottom') || '');
	const top = custom ? localStorage.getItem('bgTop') : theme === 'light' ? '#ffffff' : '#000000';
	const bottom = custom ? localStorage.getItem('bgBottom') : theme === 'light' ? '#bcd2ff' : '#000066';
	const dir = custom && /^to [a-z ]+$/.test(localStorage.getItem('bgDirection') || '') ? localStorage.getItem('bgDirection') : 'to bottom right';
	const power = parseFloat(localStorage.getItem('bgPower')) || 3, steps = parseInt(localStorage.getItem('bgSteps'), 10) || 20;
	document.documentElement.style.background = cubicGradient({ direction: dir, start: top, end: bottom, steps, power });
	document.documentElement.style.backgroundAttachment = 'fixed';
	document.body.style.background = 'transparent';
	document.body.style.color = theme === 'light' ? '#111' : '#fff';
}

// ─── Opening addresses: always in a new tab, then the popup closes ───
function openUrl(url) {
	if (hasChrome && chrome.tabs?.create) chrome.tabs.create({ url }); else window.open(url, '_blank');
	window.close();
}
function normalizeUrl(raw) { raw = (raw || '').trim(); if (!raw) return ''; return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'https://' + raw; }

// ─── Time and date (same format as the new tab page) ───
function buildClock() {
	const wrap = el('div'); wrap.id = 'popClock';
	const clock = el('div', 'clock'), date = el('div', 'date'); wrap.append(clock, date);
	const tick = () => {
		const now = new Date(); const h = now.getHours();
		clock.textContent = `${h % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
		date.textContent = now.toLocaleDateString('default', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
	};
	tick(); setInterval(tick, 1000);
	return wrap;
}

// ─── Search engines (same list and settings as the new tab page) ───
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const escSvg = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const badgeSvg = (text, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${color}"/><text x="12" y="16" font-family="Arial, sans-serif" font-size="11" font-weight="700" text-anchor="middle" fill="#fff">${escSvg(text)}</text></svg>`;
function allEngines() {
	const builtin = BUILTIN_ENGINES.map((e) => ({ ...e, svg: e.svg || badgeSvg(e.badge[0], e.badge[1]) }));
	const custom = (Array.isArray(lsGet('customEngines', [])) ? lsGet('customEngines', []) : [])
		.filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && typeof e.url === 'string' && safeHttpsUrl(e.url) && e.url.includes('%s'))
		.map((e) => {
			const initials = e.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
			let hue = 0; for (const ch of e.name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
			return { id: e.id, name: e.name.slice(0, 30), url: e.url, prefix: String(e.prefix || '').toLowerCase(), svg: badgeSvg(initials, `hsl(${hue} 55% 40%)`) };
		});
	return [...builtin, ...custom];
}
const engineById = (id) => allEngines().find((e) => e.id === id) || allEngines()[0];
function resolveSearch(raw) {
	const m = /^(\S+)\s+(.+)$/.exec(raw.trim());
	if (m) { const hit = allEngines().find((e) => e.prefix && e.prefix === m[1].toLowerCase()); if (hit) return { engine: hit, query: m[2] }; }
	return { engine: engineById(localStorage.getItem('preferredEngine') || 'google'), query: raw.trim() };
}
function svgInto(container, svg) { const t = document.createElement('template'); t.innerHTML = svg; container.replaceChildren(t.content.cloneNode(true)); }

function buildSearch() {
	const wrap = el('div'); wrap.id = 'popSearch';
	const box = el('div', 'search-container');
	const form = document.createElement('form'); form.id = 'searchForm';
	const group = el('div', 'input-group');
	const input = document.createElement('input'); input.type = 'text'; input.id = 'userQuery'; input.autocomplete = 'off'; input.required = true; input.autofocus = true;
	const sw = el('div', 'engine-switcher'); const iconWrap = el('div', 'engine-icon-wrapper'); sw.appendChild(iconWrap);
	const menu = el('div', 'dropdown-menu');
	group.append(input, sw, menu, el('div', 'input-underline'));
	const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = 'Search';
	form.append(group, submit); box.appendChild(form); wrap.appendChild(box);

	const current = () => engineById(localStorage.getItem('preferredEngine') || 'google');
	const showEngine = (e) => { svgInto(iconWrap, e.svg); input.placeholder = `Search ${current().name}...`; };
	const buildMenu = () => {
		menu.replaceChildren(...allEngines().map((e) => {
			const item = el('div', 'dropdown-item'); const ic = el('span', 'engine-menu-icon'); svgInto(ic, e.svg);
			item.append(ic, document.createTextNode(e.name));
			if (e.id === current().id) item.style.fontWeight = '700';
			item.onclick = () => { localStorage.setItem('preferredEngine', e.id); showEngine(e); buildMenu(); menu.classList.remove('show'); input.focus(); };
			return item;
		}));
	};
	sw.onclick = (e) => { e.stopPropagation(); menu.classList.toggle('show'); };
	document.addEventListener('click', () => menu.classList.remove('show'));
	input.addEventListener('input', () => showEngine(resolveSearch(input.value).engine));
	form.onsubmit = (e) => {
		e.preventDefault();
		const raw = input.value.trim(); if (!raw) return;
		if (raw.includes('.') && !raw.includes(' ')) { openUrl(raw.startsWith('http') ? raw : 'https://' + raw); return; }
		const { engine, query } = resolveSearch(raw);
		openUrl(engine.url.split('%s').join(encodeURIComponent(query)));
	};
	showEngine(current()); buildMenu();
	setTimeout(() => input.focus(), 50);
	return wrap;
}

// ─── Shortcuts (read-only here; edit them on the new tab page) ───
function buildShortcuts() {
	const grid = el('div', 'shortcuts-grid'); grid.id = 'shortcutsGrid';
	let list = lsGet('shortcuts', []); if (!Array.isArray(list)) list = [];
	for (const s of list) {
		if (!s || typeof s.name !== 'string' || typeof s.url !== 'string') continue;
		const url = normalizeUrl(s.url);
		const item = el('div', 'shortcut-item'); item.title = s.name;
		const wrap = el('div', 'shortcut-icon-wrapper'); const img = el('img', 'shortcut-icon'); img.alt = ''; img.draggable = false;
		const fav = hasChrome ? `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=64` : '';
		const src = s.icon || fav; if (src) img.src = src;
		if (s.icon && fav) img.addEventListener('error', () => { img.src = fav; }, { once: true });
		wrap.appendChild(img);
		item.append(wrap, el('span', 'shortcut-label', s.name));
		item.onclick = () => { if (url) openUrl(url); };
		grid.appendChild(item);
	}
	if (!grid.children.length) grid.appendChild(el('div', 'pop-empty', 'No shortcuts yet. Add some on the new tab page.'));
	return grid;
}

// ─── Add-ons in the popup ───
const addonsInstalled = () => { const v = lsGet('addonsInstalled', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
const isAddonId = (s) => typeof s === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(s);
const isAddonFile = (n) => typeof n === 'string' && /^[A-Za-z][\w-]{0,40}\.js$/.test(n);
const weatherCity = () => { const c = lsGet('weatherCity', null); return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) && typeof c.name === 'string' ? c : null; };
const BG_KEY = 'ampere-reminders';
let bgQueue = Promise.resolve();
const hasBackgroundReminders = () => hasChrome && !!(chrome.storage?.local && chrome.alarms);
function cleanReminders(list) {
	const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
	const out = [];
	for (const r of (Array.isArray(list) ? list : []).slice(0, 200)) {
		if (!r || typeof r.id !== 'string' || !r.id || !Number.isFinite(r.at) || !Number.isFinite(r.until) || r.until <= r.at) continue;
		out.push({ id: r.id.slice(0, 80), at: Math.round(r.at), until: Math.round(r.until), eventAt: Number.isFinite(r.eventAt) ? Math.round(r.eventAt) : undefined,
			label: text(r.label, 60), titleIn: text(r.titleIn, 80), titleNow: text(r.titleNow, 80), text: text(r.text, 200), snoozeMin: Math.min(Math.max(Math.round(r.snoozeMin) || 10, 1), 240) });
	}
	return out;
}

// The part of the add-on API that makes sense in a small popup. Appearance changes are left to the new tab page.
function makePopupApi(id, settingsEl, stage, session) {
	const ns = 'addon.' + id + '.';
	const granted = addonsInstalled()[id]?.permissions;
	const can = (p) => !Array.isArray(granted) || granted.includes(p);
	return {
		el, weatherCity,
		storage: { get: (k, f) => lsGet(ns + k, f), set: (k, v) => lsSet(ns + k, v) },
		settings: settingsEl,
		addStyle(css) { const st = document.createElement('style'); st.dataset.addon = id; st.textContent = String(css); document.head.appendChild(st); return st; },
		applyAppearance() {}, async setBackgroundImage() { return false; }, backgroundImageUrl() { return ''; }, async clearBackgroundImage() {},
		notice({ title, text } = {}) {
			if (!can('notifications')) return { close() {} };
			const t = el('div', 'pop-toast', [title, text].filter(Boolean).join(': ').slice(0, 200));
			stage.before(t); setTimeout(() => t.remove(), 6000);
			return { close: () => t.remove() };
		},
		backgroundReminders: hasBackgroundReminders() && can('background'),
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
		browserNotificationsSupported() { return typeof Notification !== 'undefined' && can('notifications'); },
		browserNotificationsPermission() { return typeof Notification === 'undefined' ? 'unsupported' : can('notifications') ? Notification.permission : 'denied'; },
		async requestBrowserNotifications() { if (typeof Notification === 'undefined') return 'unsupported'; if (!can('notifications')) return 'denied'; return Notification.permission !== 'default' ? Notification.permission : Notification.requestPermission().catch(() => Notification.permission); },
		browserNotify(title, body, { tag } = {}) {
			if (!can('notifications') || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
			try { new Notification(String(title || '').slice(0, 80), { body: String(body || '').slice(0, 200), tag: tag ? 'addon-' + id + '-' + String(tag).slice(0, 40) : undefined, icon: new URL('Icon128.png', location.href).href }); return true; } catch { return false; }
		},
		// The add-on's card is shown right in the popup instead of floating on a page
		createPanel(panelId) {
			const card = el('div', 'weather-card'); card.id = 'addonPanel_' + String(panelId).replace(/\W/g, ''); card.hidden = true;
			stage.appendChild(card);
			const p = { card, onOpen: null, addonId: id, open() { for (const o of session.panels) if (o !== p) o.card.hidden = true; card.hidden = false; if (p.onOpen) p.onOpen(); }, close() { card.hidden = true; }, toggle() { if (card.hidden) p.open(); else p.close(); } };
			session.panels.push(p); return p;
		},
		addButton({ onClick, icon, fill, title }) { const b = document.createElement('div'); session.buttons.push({ onClick, icon: typeof icon === 'string' ? icon.slice(0, 2000) : '', fill: !!fill, title }); return b; }
	};
}

async function showAddon(id, stage, settingsPanel) {
	const meta = addonsInstalled()[id];
	if (!meta || !isAddonId(id) || !isAddonFile(meta.file)) { stage.appendChild(el('div', 'pop-empty', 'That add-on is not installed any more. Pick another in the popup settings.')); return; }
	const session = { panels: [], buttons: [] };
	const box = el('div', 'addon-settings');
	try {
		const mod = await import('./addons/' + meta.file);
		if (!mod.default || mod.default.id !== id || typeof mod.default.init !== 'function') throw new Error('not a valid add-on');
		await mod.default.init(makePopupApi(id, box, stage, session));
	} catch (e) {
		stage.appendChild(el('div', 'pop-empty', `${meta.name || id} could not start: ${String(e.message).slice(0, 120)}`));
		return;
	}
	document.documentElement.classList.add('wide');
	const first = session.buttons.find((b) => b.icon);
	if (first) setToolbarIcon({ path: first.icon, fill: first.fill });
	// the add-on's own settings (a city, quiet hours…) sit under the gear, so they can be changed without opening the new tab page
	if (session.panels.length && box.childElementCount) { const h = el('div', 'setting-label', 'Add-on settings'); h.style.marginTop = '12px'; settingsPanel.append(h, box); }
	if (session.panels.length) session.panels[0].open();
	else if (session.buttons.length) { try { session.buttons[0].onClick(); } catch (e) { console.warn('[popup]', e); } }
	if (!session.panels.length || session.panels.every((p) => p.card.hidden)) {
		if (box.childElementCount) stage.appendChild(box);
		else stage.appendChild(el('div', 'pop-empty', `${meta.name || id} has nothing to show in a popup.`));
	}
}

// ─── Weather in the popup ───
const WEATHER_ICON = 'M2.25 15a4.5 4.5 0 0 0 4.5 4.5H18a3.75 3.75 0 0 0 1.332-7.257 3 3 0 0 0-3.758-3.848 5.25 5.25 0 0 0-10.233 2.33A4.502 4.502 0 0 0 2.25 15Z';
async function showWeather(stage, settingsPanel) {
	const unit = localStorage.getItem('weatherUnit') === 'f' ? 'f' : 'c';
	const card = el('div', 'weather-card'); card.style.display = 'block'; stage.appendChild(card);
	const draw = (last, failed = false) => {
		card.replaceChildren();
		if (!last) {
			card.appendChild(el('div', 'wc-title', 'Weather'));
			card.appendChild(el('p', 'news-empty', failed ? 'The forecast is unavailable right now.' : weatherCity() ? 'Loading the forecast…' : 'Type your city under the gear to see the forecast.'));
		} else renderWeatherBody(card, last, unit);
	};
	// choose a city here (the new tab page uses the same setting)
	const row = el('div', 'setting-row'); row.appendChild(el('div', 'setting-label', 'Weather city'));
	const input = document.createElement('input'); input.type = 'text'; input.className = 'setting-input'; input.placeholder = 'City name'; input.value = weatherCity()?.label || '';
	const go = el('button', 'btn-link', 'Use this city'); const status = el('div', 'setting-hint');
	go.onclick = async () => {
		const q = input.value.trim(); if (q.length < 2) { status.textContent = 'Type a city name'; return; }
		status.textContent = 'Searching…';
		try { const c = await geocodeCity(q); if (!c) { status.textContent = 'City not found'; return; } lsSet('weatherCity', c); localStorage.setItem('weatherEnabled', '1'); status.textContent = 'Using ' + c.label; load(true); }
		catch { status.textContent = 'Could not reach the weather service'; }
	};
	row.append(input, go); settingsPanel.append(row, status);
	const load = async (force) => {
		const city = weatherCity(); if (!city) { draw(null); return; }
		const key = `v2,${city.lat},${city.lon},${unit}`, cache = lsGet('weatherCache', null);
		const cached = cache?.key === key && validWeather(cache.data);
		if (cached) draw({ data: cache.data, city });
		if (!force && cached && Date.now() - cache.fetchedAt < WEATHER_TTL_MS) return;
		try { const data = await fetchForecast(city, unit); lsSet('weatherCache', { key, fetchedAt: Date.now(), data }); draw({ data, city }); }
		catch { if (!cached) draw(null, true); }
	};
	draw(null); load(false);
	document.documentElement.classList.add('wide');
	setToolbarIcon({ path: WEATHER_ICON, fill: false });
}

// The toolbar button wears the icon of what the popup shows. background.js draws it (and keeps it after a restart).
function setToolbarIcon(icon) {
	if (!hasChrome || !chrome.storage?.local) return;
	if (icon) chrome.storage.local.set({ 'ampere-icon': icon }); else chrome.storage.local.remove('ampere-icon');
}

// ─── Update asked for by the Ampere website ───
// bridge.js leaves a note; the popup opens, does the update and shows the same progress card as the new tab page.
// Progress is also written to storage so the website can show it.
const COMMAND_KEY = 'ampere-command', PROGRESS_KEY = 'ampere-progress';
async function takeCommand() {
	if (!hasChrome || !chrome.storage?.local) return null;
	const cmd = (await chrome.storage.local.get(COMMAND_KEY))[COMMAND_KEY];
	if (!cmd) return null;
	await chrome.storage.local.remove(COMMAND_KEY);
	try { chrome.action?.setBadgeText({ text: '' }); } catch { /* no badge */ }
	return (cmd.type === 'update' || (cmd.type === 'install-addon' && isAddonId(cmd.id))) && Date.now() - cmd.at < 5 * 60 * 1000 ? cmd : null;
}
async function runUpdate(stage) {
	document.documentElement.classList.add('wide');
	const say = (text, state) => { const p = el('p', 'pop-empty', text); stage.replaceChildren(p); publish({ state, text }); return p; };
	let last = 0, lastSnap = null;
	const publish = (snap) => { lastSnap = { ...snap, at: Date.now() }; chrome.storage.local.set({ [PROGRESS_KEY]: lastSnap }).catch(() => {}); };
	const handle = await getFolder(stage, say, publish);
	if (!handle) return;
	stage.replaceChildren(); stage.appendChild(el('p', 'pop-empty', 'Checking for a new version…'));
	try {
		const remote = await (await fetch(REMOTE_BASE + 'manifest.json?_=' + Date.now())).json();
		const local = JSON.parse(await (await (await handle.getFileHandle('manifest.json')).getFile()).text());
		if (compareVersions(remote.version, local.version) <= 0) { say(`Ampere v${local.version} is already the newest version.`, 'done'); return; }
		stage.replaceChildren();
		const card = el('div'); card.style.padding = '8px 0'; stage.appendChild(card);
		const progress = createUpdateProgress({ mount: card, onChange: (s) => { const now = Date.now(); if (now - last > 120 || s.pct >= 100) { last = now; publish({ state: 'running', ...s }); } } });
		let data; try { data = JSON.parse(await (await (await handle.getFileHandle('Updates.json')).getFile()).text()); } catch { data = { autoUpdate: false, log: [], notify: null }; }
		const writeData = async () => { const w = await (await handle.getFileHandle('Updates.json', { create: true })).createWritable(); await w.write(JSON.stringify(data, null, '\t')); await w.close(); };
		let files;
		try {
			files = await downloadRelease(REMOTE_BASE, (ev) => progress.handle(ev));
			await installRelease(handle, files, remote.version, {
				onStage: (m) => progress.stage(m), onFile: (ev) => progress.handle(ev),
				setState: async (st) => { data.pending = st ? { from: local.version, to: remote.version, stage: st } : null; await writeData(); }
			});
		} catch (e) { progress.fail('Update failed. Nothing was changed.'); publish({ state: 'error', text: 'Update failed. Nothing was changed. ' + String(e.message).slice(0, 120) }); return; }
		progress.stage('Done. Reloading…');
		data.log = Array.isArray(data.log) ? data.log : [];
		data.log.push({ timestamp: new Date().toLocaleString(), from: local.version, to: remote.version, note: 'Updated from the Ampere website' });
		const pendingFrom = data.notify && typeof data.notify === 'object' ? data.notify.from : '';
		data.notify = { from: pendingFrom || local.version, to: remote.version }; data.pending = null;
		await writeData();
		publish({ state: 'done', text: `Updated to v${remote.version}. Ampere is reloading.`, version: remote.version });
		setTimeout(() => chrome.runtime.reload(), 900);
	} catch (e) { say('Could not update: ' + String(e.message).slice(0, 140), 'error'); }
}

// The extension folder the person linked once. Chrome only asks for folder access after a click, so a button is shown when needed.
async function getFolder(stage, say, publish) {
	const handle = await getHandle();
	if (!handle) {
		const b = el('button', 'btn-link', 'Open Ampere to link the folder');
		b.onclick = () => { if (chrome.tabs?.create) chrome.tabs.create({}); window.close(); };
		stage.replaceChildren(el('p', 'pop-empty', 'Ampere does not know where its files are yet. On a new tab, open Settings → Auto-Updates and link the extension folder once. After that, installs and updates from the website work from here.'), b);
		publish({ state: 'error', text: 'Ampere needs its folder linked once (Settings → Auto-Updates on a new tab).' });
		return null;
	}
	let perm = await handle.queryPermission({ mode: 'readwrite' });
	if (perm !== 'granted') {
		await new Promise((done) => {
			const b = el('button', 'btn-link', 'Allow Ampere to change its files');
			stage.replaceChildren(el('p', 'pop-empty', 'Chrome needs your OK before Ampere can write to its folder.'), b);
			publish({ state: 'waiting', text: 'Waiting for your OK in the Ampere popup' });
			b.onclick = async () => { perm = await handle.requestPermission({ mode: 'readwrite' }); done(); };
		});
		if (perm !== 'granted') { say('Folder access was not allowed, so nothing was changed.', 'error'); return null; }
	}
	return handle;
}

// Add-on asked for by the Ampere add-ons page: download, check, save, record, reload (same bars as an update)
async function runInstallAddon(stage, id) {
	document.documentElement.classList.add('wide');
	let last = 0;
	const publish = (snap) => chrome.storage.local.set({ [PROGRESS_KEY]: { ...snap, at: Date.now() } }).catch(() => {});
	const say = (text, state) => { stage.replaceChildren(el('p', 'pop-empty', text)); publish({ state, text }); };
	const handle = await getFolder(stage, say, publish);
	if (!handle) return;
	say('Looking up the add-on…', 'running');
	let dir = null;
	const STAGE = 'new-addon.json';
	try {
		const base = REMOTE_BASE + 'addons/';
		const catalog = await (await fetch(base + 'addons.json?_=' + Date.now(), { cache: 'no-cache' })).json();
		const entry = (catalog.addons || []).find((a) => a && a.id === id && isAddonFile(a.file));
		if (!entry) { say('That add-on is not in the list.', 'error'); return; }
		const mine = chrome.runtime.getManifest().version;
		if (entry.requires && compareVersions(mine, entry.requires) < 0) { say(`${entry.name} needs Ampere ${entry.requires} or newer. You have ${mine}. Update Ampere first.`, 'error'); return; }
		if (addonsInstalled()[id]) { say(`${entry.name} is already installed.`, 'done'); return; }
		stage.replaceChildren();
		const card = el('div'); card.style.padding = '8px 0'; stage.appendChild(card);
		const progress = createUpdateProgress({ mount: card, onChange: (s) => { const now = Date.now(); if (now - last > 120 || s.pct >= 100) { last = now; publish({ state: 'running', ...s, text: `${entry.name}: ${s.text}` }); } } });
		progress.handle({ type: 'start', names: [entry.file] });
		const res = await fetch(base + entry.file + '?_=' + Date.now(), { cache: 'no-cache' });
		if (!res.ok) throw new Error(`download failed (${res.status})`);
		const bytes = new Uint8Array(await res.arrayBuffer());
		progress.handle({ type: 'done', name: entry.file });
		progress.stage('Checking…');
		dir = await handle.getDirectoryHandle('addons', { create: true });
		await writeFileTo(dir, STAGE, JSON.stringify(await packRelease({ [entry.file]: bytes }, entry.version)));
		const { files, problems } = await unpackRelease(JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, STAGE))));
		if (!files[entry.file]) problems.push('the file is missing');
		if (!problems.length) { const why = validateAddonText(new TextDecoder().decode(files[entry.file]), id); if (why) problems.push(why); }
		if (problems.length) throw new Error('it did not pass its checks (' + problems.join('; ') + '), so nothing was installed');
		progress.stage('Installing…');
		await writeFileTo(dir, entry.file, files[entry.file]);
		if (await sha256Hex(await readBytesFrom(dir, entry.file)) !== await sha256Hex(files[entry.file])) throw new Error('the file was not saved correctly');
		try { await dir.removeEntry(STAGE); } catch { /* already gone */ }
		const installed = { ...addonsInstalled(), [id]: { name: entry.name, version: entry.version, file: entry.file, permissions: entry.permissions || [], hosts: entry.hosts || [] } };
		lsSet('addonsInstalled', installed);
		try {   // share the list with other browsers that use this folder
			let data; try { data = JSON.parse(await (await (await handle.getFileHandle('Updates.json')).getFile()).text()); } catch { data = { autoUpdate: false, log: [], notify: null }; }
			data.addons = installed;
			const w = await (await handle.getFileHandle('Updates.json', { create: true })).createWritable(); await w.write(JSON.stringify(data, null, '\t')); await w.close();
		} catch { /* the list is still saved in this browser */ }
		progress.stage('Done. Reloading…');
		publish({ state: 'done', text: `${entry.name} installed. Ampere is reloading.`, addon: id });
		setTimeout(() => chrome.runtime.reload(), 900);
	} catch (e) {
		if (dir) { try { await dir.removeEntry(STAGE); } catch { /* nothing staged */ } }
		say(`Could not install: ${String(e.message).slice(0, 160)}`, 'error');
	}
}

// ─── Page ───
const VIEW_KEY = 'popupView';   // 'home' or 'addon:<id>'
async function main() {
	await loadLook();
	const view = String(localStorage.getItem(VIEW_KEY) || 'home');
	const bar = el('div'); bar.id = 'popBar';
	bar.appendChild(el('span', 'pop-title', 'Ampere'));
	const tabBtn = el('button', 'pop-btn'); tabBtn.title = 'Open a new tab'; tabBtn.setAttribute('aria-label', 'Open a new tab'); tabBtn.appendChild(icon(ICON_TAB));
	tabBtn.onclick = () => { if (hasChrome && chrome.tabs?.create) chrome.tabs.create({}); window.close(); };
	const gear = el('button', 'pop-btn'); gear.title = 'Popup settings'; gear.setAttribute('aria-label', 'Popup settings'); gear.appendChild(icon(ICON_GEAR));
	bar.append(tabBtn, gear);
	const settings = el('div', 'pop-settings'); settings.hidden = true;
	const stage = el('div'); stage.id = 'popStage';
	document.body.append(bar, settings, stage);

	// Settings: what the popup shows
	const row = el('div', 'setting-row'); row.appendChild(el('div', 'setting-label', 'Show in the popup'));
	const sel = el('select', 'setting-select');
	sel.add(new Option('Search and shortcuts', 'home'));
	sel.add(new Option('Weather', 'weather'));
	for (const [id, m] of Object.entries(addonsInstalled())) if (isAddonId(id) && isAddonFile(m?.file)) sel.add(new Option(m.name || id, 'addon:' + id));
	sel.value = [...sel.options].some((o) => o.value === view) ? view : 'home';
	sel.onchange = () => { localStorage.setItem(VIEW_KEY, sel.value); location.reload(); };
	row.appendChild(sel); settings.append(row, el('div', 'setting-hint', 'An add-on shows its own card here. Shortcuts are edited on the new tab page.'));
	gear.onclick = () => { settings.hidden = !settings.hidden; };

	const cmd = await takeCommand();
	if (cmd) { await (cmd.type === 'install-addon' ? runInstallAddon(stage, cmd.id) : runUpdate(stage)); return; }
	if (view.startsWith('addon:')) await showAddon(view.slice(6), stage, settings);
	else if (view === 'weather') await showWeather(stage, settings);
	else {
		setToolbarIcon(null); stage.append(buildClock(), buildSearch(), buildShortcuts()); }
}
main().catch((e) => { document.body.style.visibility = 'visible'; document.body.textContent = 'The popup could not start: ' + e.message; });
