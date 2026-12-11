// Prayer Times add-on for ProElectricCoder New Tab.
// Times come from the Aladhan API (api.aladhan.com); only your city's coordinates are sent.
const PRAYERS = [['Fajr', 'Fajr'], ['Sunrise', 'Sunrise'], ['Dhuhr', 'Dhuhr'], ['Asr', 'Asr'], ['Maghrib', 'Maghrib'], ['Isha', 'Isha']];
const METHODS = [
	[4, 'Umm Al-Qura, Makkah'], [3, 'Muslim World League'], [2, 'ISNA (North America)'], [5, 'Egyptian General Authority'],
	[1, 'University of Islamic Sciences, Karachi'], [8, 'Gulf Region'], [9, 'Kuwait'], [10, 'Qatar'], [11, 'Singapore'],
	[12, 'France (UOIF)'], [13, 'Turkey (Diyanet)'], [14, 'Russia'], [15, 'Moonsighting Committee'], [7, 'Tehran'], [0, 'Shia Ithna-Ashari']
];
const REMINDER_PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const DEFAULT_IQAMAH = { Fajr: 30, Dhuhr: 20, Asr: 20, Maghrib: 15, Isha: 20 };   // minutes after the adhan
const DEFAULT_AGAIN = { Fajr: 15, Dhuhr: 10, Asr: 10, Maghrib: 7, Isha: 10 };     // "Remind me again in", half the iqamah gap
const DEFAULT_LEAD = 10;                                                          // minutes before the adhan
const NOTICE_MS = 15 * 60000;
const MOSQUE_ICON = 'M12 3v1.5M12 4.5c-2.6 1.7-4 3.6-4 5.5h8c0-1.9-1.4-3.8-4-5.5ZM5 10h14v10H5V10Zm4.5 10v-4a2.5 2.5 0 0 1 5 0v4M3 20h18M5 10V6m14 4V6';

function clampMin(v, fallback, max = 180) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : fallback; }
function pad(n) { return String(n).padStart(2, '0'); }
function parseTime(s) {
	const m = /(\d{1,2}):(\d{2})/.exec(String(s));
	if (!m) return null;
	const h = +m[1], min = +m[2];
	return h < 24 && min < 60 ? h * 60 + min : null;
}
// "now" in the city's own time zone: { date: 'DD-MM-YYYY', minutes, secs }
function zonedNow(tz, offsetDays = 0) {
	const d = new Date(Date.now() + offsetDays * 86400000);
	let parts;
	try {
		parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
			.formatToParts(d).map((p) => [p.type, p.value]));
	} catch { return zonedNow(undefined, offsetDays); }
	return { date: `${parts.day}-${parts.month}-${parts.year}`, minutes: +parts.hour * 60 + +parts.minute, secs: +parts.second };
}
function formatClock(minutes, use24) {
	const h = Math.floor(minutes / 60) % 24, m = minutes % 60;
	if (use24) return `${pad(h)}:${pad(m)}`;
	return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}
function formatLeft(mins) {
	const h = Math.floor(mins / 60), m = mins % 60;
	return h ? `${h}h ${pad(m)}m` : `${m}m`;
}

export default {
	id: 'prayer',
	init(api) {
		const { el, storage } = api;
		const getCity = () => {
			const c = storage.get('city', null) || api.weatherCity();
			return c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? c : null;
		};
		const method = () => (METHODS.some(([id]) => id === storage.get('method', 4)) ? storage.get('method', 4) : 4);
		const school = () => (storage.get('school', 0) === 1 ? 1 : 0);
		const use24 = () => storage.get('use24', false) === true;
		const pageOn = () => storage.get('notifyPage', true) !== false;
		const browserOn = () => storage.get('notifyBrowser', false) === true;
		const lead = () => clampMin(storage.get('lead', DEFAULT_LEAD), DEFAULT_LEAD, 120);
		const iqamah = (k) => clampMin((storage.get('iqamah', {}) || {})[k], DEFAULT_IQAMAH[k]);
		const muted = (k) => ((storage.get('muted', {}) || {})[k]) === true;
		const jumuahOn = () => storage.get('jumuah', true) !== false;
		const quiet = () => { const q = storage.get('quiet', null) || {}; return { on: q.on === true, from: /^\d{2}:\d{2}$/.test(q.from) ? q.from : '22:00', to: /^\d{2}:\d{2}$/.test(q.to) ? q.to : '07:00' }; };
		const isQuiet = (nowMin) => {
			const q = quiet(); if (!q.on) return false;
			const a = parseTime(q.from), b = parseTime(q.to);
			if (a === null || b === null || a === b) return false;
			return a < b ? nowMin >= a && nowMin < b : nowMin >= a || nowMin < b;
		};
		const weekday = (dateStr) => { const [d, m, y] = dateStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
		const nameOf = (k, dateStr) => (k === 'Dhuhr' && jumuahOn() && dateStr && weekday(dateStr) === 5 ? 'Jumuah' : k);
		const again = (k) => Math.max(1, clampMin((storage.get('again', {}) || {})[k], DEFAULT_AGAIN[k], 120));
		api.addStyle('.pt-grid{display:grid;grid-template-columns:1fr 84px 84px 56px;gap:6px;align-items:center;font-size:0.8rem}.pt-grid .pt-h{font-size:0.7rem;opacity:0.6}.pt-iq{opacity:0.55;font-size:0.72rem;margin-left:8px}.pt-list .pt-row{display:grid;grid-template-columns:1fr 5.5em 5.5em;gap:8px;align-items:center}.pt-list .pt-row .wc-day-t{text-align:right}.pt-head{font-size:0.7rem;opacity:0.6;padding-bottom:2px}.pt-iqcol{opacity:0.8}');

		const panel = api.createPanel('prayer', 'Prayer times');
		const button = api.addButton({ key: 'prayerBtn', label: 'Prayer times button', title: 'Prayer times', icon: MOSQUE_ICON, onClick: () => { panel.toggle(); } });
		let timer = null;
		let state = null;   // { today, tomorrow, tz, hijri, city }
		let failed = false;

		// ─── data ──────────────────────────────────────────────────────
		const dayKey = (city, dateStr) => `${city.lat.toFixed(3)},${city.lon.toFixed(3)},${method()},${school()},${dateStr}`;
		const hijriText = (h) => (h && h.day && h.month?.en && h.year ? `${h.day} ${h.month.en} ${h.year} AH` : '');
		const readTimes = (t) => {
			const times = {};
			for (const [k] of PRAYERS) { const mins = parseTime(t?.[k]); if (mins === null) return null; times[k] = mins; }
			return times;
		};
		const query = (city) => `latitude=${city.lat}&longitude=${city.lon}&method=${method()}&school=${school()}`;
		// One request for the whole month, so the next weeks also work offline
		async function fetchMonth(city, dateStr) {
			const [, mm, yyyy] = dateStr.split('-');
			const res = await fetch(`https://api.aladhan.com/v1/calendar/${yyyy}/${+mm}?${query(city)}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
			if (!res.ok) throw new Error('prayer ' + res.status);
			const out = {};
			for (const d of (await res.json())?.data || []) {
				const g = d?.date?.gregorian?.date, times = readTimes(d?.timings);
				if (typeof g !== 'string' || !/^\d{2}-\d{2}-\d{4}$/.test(g) || !times) continue;
				out[dayKey(city, g)] = { times, tz: d.meta?.timezone || null, hijri: hijriText(d.date?.hijri) };
			}
			return out;
		}
		const saveCache = (cache, extra) => {
			const next = {};
			for (const [k, v] of Object.entries({ ...cache, ...extra }).slice(-70)) next[k] = v;   // about two months
			storage.set('cache', next);
			return next;
		};
		async function fetchDay(city, dateStr) {
			const key = dayKey(city, dateStr);
			const cache = storage.get('cache', {});
			if (cache[key]) return cache[key];
			try {
				const month = await fetchMonth(city, dateStr);
				if (month[key]) { saveCache(cache, month); return month[key]; }
			} catch { /* fall back to a single day */ }
			const res = await fetch(`https://api.aladhan.com/v1/timings/${dateStr}?${query(city)}`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
			if (!res.ok) throw new Error('prayer ' + res.status);
			const json = await res.json();
			const times = readTimes(json?.data?.timings);
			if (!times) throw new Error('bad prayer data');
			const day = { times, tz: json.data.meta?.timezone || null, hijri: hijriText(json.data.date?.hijri) };
			saveCache(cache, { [key]: day });
			return day;
		}

		async function load() {
			const city = getCity();
			if (!city) { state = null; failed = false; render(); return; }
			try {
				const tz = storage.get('city', null)?.tz || state?.tz || null;
				const t0 = zonedNow(tz, 0);
				const today = await fetchDay(city, t0.date);
				const zone = today.tz || tz;
				const now = zonedNow(zone, 0);
				const dayInfo = now.date === t0.date ? today : await fetchDay(city, now.date);
				state = { today: dayInfo, tomorrow: null, tz: zone, city, date: now.date };
				failed = false;
			} catch { if (!state) failed = true; }
			render();
		}

		// The next days too (from the month kept in the cache), so reminders keep coming if you do not open a tab for a while
		async function ensureWeek() {
			if (!state || state.week || state.loadingWeek) return;
			const mine = state, week = [];
			mine.loadingWeek = true;
			try { for (let n = 2; n <= 6; n++) week.push(await fetchDay(mine.city, zonedNow(mine.tz, n).date)); mine.week = week; } catch { /* next tick retries */ }
			mine.loadingWeek = false;
		}
		async function ensureTomorrow() {
			if (!state || state.tomorrow || state.loadingTomorrow) return;
			state.loadingTomorrow = true;
			try { state.tomorrow = await fetchDay(state.city, zonedNow(state.tz, 1).date); } catch { /* next tick retries */ }
			if (state) state.loadingTomorrow = false;
		}

		// ─── card ──────────────────────────────────────────────────────
		function nextPrayer() {
			const now = zonedNow(state.tz, 0);
			const nowMin = now.minutes + now.secs / 60;
			for (const [k] of PRAYERS) if (state.today.times[k] > nowMin) return { key: k, mins: state.today.times[k], left: Math.ceil(state.today.times[k] - nowMin), tomorrow: false };
			if (!state.tomorrow) { ensureTomorrow(); return null; }
			return { key: 'Fajr', mins: state.tomorrow.times.Fajr, left: Math.ceil(24 * 60 - nowMin + state.tomorrow.times.Fajr), tomorrow: true };
		}

		function render() {
			const card = panel.card;
			card.replaceChildren();
			const close = el('button', 'news-card-close', '×'); close.setAttribute('aria-label', 'Close prayer times'); close.onclick = panel.close;
			card.appendChild(close);
			const city = getCity();
			if (!city) {
				card.append(el('div', 'wc-title', 'Prayer times'), el('p', 'wc-sub', 'Pick a city in Settings → Add-ons → Prayer Times (or set one under Weather).'));
				return;
			}
			if (!state) {
				card.append(el('div', 'wc-title', 'Prayer times'), el('p', 'wc-sub', failed ? 'Could not load prayer times. Check your connection.' : 'Loading…'));
				return;
			}
			const next = nextPrayer();
			const head = el('div', 'wc-head');
			const sub = el('div', 'wc-sub');
			sub.append(el('div', 'wc-title', city.label || city.name), el('div', null, state.today.hijri || ''));
			const big = el('div', 'wc-big');
			big.append(el('div', 'wc-temp pt-next', next ? formatClock(next.mins, use24()) : '…'));
			head.append(big, sub);
			const until = el('div', 'wc-sub pt-until', next ? `${nameOf(next.key, next.tomorrow ? zonedNow(state.tz, 1).date : state.date)} in ${formatLeft(next.left)}${next.tomorrow ? ' (tomorrow)' : ''}` : '');
			card.append(head, until);
			const nowM = zonedNow(state.tz, 0), nowMin = nowM.minutes + nowM.secs / 60;
			const wait = REMINDER_PRAYERS.map((k) => ({ k, left: Math.ceil(state.today.times[k] + iqamah(k) - nowMin), started: nowMin >= state.today.times[k] })).find((x) => x.started && x.left > 0 && iqamah(x.k) > 0);
			if (wait) card.appendChild(el('div', 'wc-sub pt-until', `Iqamah for ${nameOf(wait.k, state.date)} in ${formatLeft(wait.left)}`));
			const list = el('div', 'pt-list');
			const hd = el('div', 'wc-day pt-row pt-head');
			hd.append(el('span', 'wc-day-n', 'Prayer'), el('span', 'wc-day-t', 'Adhan'), el('span', 'wc-day-t', 'Iqamah'));
			list.appendChild(hd);
			for (const [k, name] of PRAYERS) {
				const row = el('div', 'wc-day pt-row' + (next && !next.tomorrow && next.key === k ? ' pt-current' : ''));
				const hasIq = REMINDER_PRAYERS.includes(k) && iqamah(k) > 0;
				row.append(el('span', 'wc-day-n', nameOf(k, state.date)), el('span', 'wc-day-t', formatClock(state.today.times[k], use24())), el('span', 'wc-day-t pt-iqcol', hasIq ? formatClock(state.today.times[k] + iqamah(k), use24()) : '–'));
				list.appendChild(row);
			}
			card.appendChild(list);
		}

		function tick() {
			if (!state) return;
			if (panel.card.hidden) return;
			render();
		}

		// ─── reminders (run in the background, whether or not the card is open) ───
		const noticeText = (k, t) => `Adhan ${formatClock(t, use24())}` + (iqamah(k) > 0 ? ` · Iqamah ${formatClock(t + iqamah(k), use24())}` : '');
		// Keep the background worker's list of upcoming reminders (today and tomorrow) up to date
		const set = (k, v) => { storage.set(k, v); sync(); };
		function sync() {
			if (!api.backgroundReminders) return;
			const list = [];
			if (state && browserOn()) {
				const nowZ = zonedNow(state.tz, 0), nowMs = Date.now(), nowMin = nowZ.minutes + nowZ.secs / 60;
				const days = [[state.today, 0, state.date]];
				if (state.tomorrow) days.push([state.tomorrow, 1, zonedNow(state.tz, 1).date]);
				(state.week || []).forEach((d, n) => days.push([d, n + 2, zonedNow(state.tz, n + 2).date]));
				for (const [day, off, dateStr] of days) {
					for (const k of REMINDER_PRAYERS) {
						const t = day.times[k];
						if (muted(k) || !Number.isFinite(t)) continue;
						const eventAt = Math.round((nowMs + (t + off * 1440 - nowMin) * 60000) / 60000) * 60000, at = eventAt - lead() * 60000;
						if (eventAt + 60000 <= nowMs || isQuiet((((t - lead()) % 1440) + 1440) % 1440)) continue;
						const label = nameOf(k, dateStr);
						list.push({ id: dateStr + '|' + k, at, until: eventAt + 60000, eventAt, label, titleIn: label + ' in {n} min', titleNow: label + ' time', text: noticeText(k, t), snoozeMin: again(k) });
					}
				}
				for (const x of (storage.get('snoozes', []) || [])) {
					if (!x || x.date !== state.date || !(x.due > nowMs) || muted(x.key) || !state.today.times[x.key]) continue;
					const label = nameOf(x.key, state.date);
					list.push({ id: 'again|' + x.key + '|' + x.due, at: x.due, until: x.due + 30 * 60000, label, titleNow: 'Reminder: ' + label, text: noticeText(x.key, state.today.times[x.key]), snoozeMin: again(x.key) });
				}
			}
			api.scheduleReminders(list);
		}
		function remind(k, title, snoozed) {
			const t = state.today.times[k];
			const text = noticeText(k, t);
			if (pageOn()) {
				api.notice({ title, text, kind: k, timeout: NOTICE_MS, buttons: [
					{ label: `Remind me again in ${again(k)} min`, primary: true, onClick: () => snooze(k) },
					{ label: 'Dismiss' }
				] });
			}
			if (browserOn() && !api.backgroundReminders) api.browserNotify(title, text, { tag: k });
		}
		function snooze(k) {
			if (!state) return;
			const list = (storage.get('snoozes', []) || []).filter((x) => x && x.date === state.date && x.key !== k);
			list.push({ key: k, date: state.date, due: Date.now() + again(k) * 60000 });
			storage.set('snoozes', list);
			sync();
		}
		let reloadAt = 0;
		function checkReminders() {
			if (!state || !getCity()) return;
			if (!state.tomorrow) ensureTomorrow().then(sync); else if (!state.week) ensureWeek().then(sync);
			sync();
			const now = zonedNow(state.tz, 0);
			if (state.date !== now.date) {
				if (Date.now() - reloadAt > 5 * 60000) { reloadAt = Date.now(); load(); }
				return;
			}
			if (!pageOn() && !browserOn()) return;
			const nowMin = now.minutes + now.secs / 60;
			if (isQuiet(nowMin)) return;
			const fired = (storage.get('fired', []) || []).filter((x) => typeof x === 'string' && x.startsWith(now.date + '|'));
			let changed = false;
			for (const k of REMINDER_PRAYERS) {
				const t = state.today.times[k], id = now.date + '|' + k;
				if (muted(k) || fired.includes(id) || nowMin < t - lead() || nowMin >= t + 1) continue;
				fired.push(id); changed = true;
				const left = Math.ceil(t - nowMin);
				remind(k, left > 0 ? `${nameOf(k, now.date)} in ${left} min` : `${nameOf(k, now.date)} time`);
			}
			if (changed) storage.set('fired', fired);
			const snoozes = (storage.get('snoozes', []) || []).filter((x) => x && x.date === now.date && REMINDER_PRAYERS.includes(x.key));
			const keep = snoozes.filter((x) => x.due > Date.now());
			for (const x of snoozes) if (x.due <= Date.now() && !muted(x.key)) remind(x.key, `Reminder: ${nameOf(x.key, now.date)}`);
			if (keep.length !== (storage.get('snoozes', []) || []).length) storage.set('snoozes', keep);
		}

		panel.onOpen = () => { render(); load(); };
		timer = setInterval(tick, 30000);
		const reminderTimer = setInterval(checkReminders, 20000);

		// ─── settings (inside Settings → Add-ons) ──────────────────────
		const box = api.settings;
		const status = el('span', 'setting-hint', '');
		const cityInput = el('input', 'modal-input'); cityInput.type = 'text'; cityInput.placeholder = 'City, e.g. Makkah'; cityInput.autocomplete = 'off'; cityInput.style.cssText = 'margin:0;padding:8px 10px';
		const findBtn = el('button', 'btn-link', 'Find city');
		const methodSel = el('select', 'setting-select'); methodSel.setAttribute('aria-label', 'Calculation method');
		for (const [id, name] of METHODS) { const o = el('option', null, name); o.value = String(id); methodSel.appendChild(o); }
		methodSel.value = String(method());
		const schoolSel = el('select', 'setting-select'); schoolSel.setAttribute('aria-label', 'Asr calculation');
		for (const [v, name] of [['0', 'Asr: Standard'], ['1', 'Asr: Hanafi']]) { const o = el('option', null, name); o.value = v; schoolSel.appendChild(o); }
		schoolSel.value = String(school());
		const clockRow = el('div', 'setting-row');
		const sw = el('label', 'toggle'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = use24();
		sw.append(cb, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
		clockRow.append(el('span', 'setting-label', '24-hour times'), sw);
		const showStatus = () => { const c = getCity(); status.textContent = c ? 'Using ' + (c.label || c.name) + (storage.get('city', null) ? '' : ' (from Weather)') : 'No city set'; };
		showStatus();

		findBtn.onclick = async () => {
			const q = cityInput.value.trim();
			if (q.length < 2) { status.textContent = 'Type a city name'; return; }
			status.textContent = 'Searching…';
			try {
				const res = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(q), { credentials: 'omit', referrerPolicy: 'no-referrer' });
				const hit = (await res.json())?.results?.[0];
				if (!hit || !Number.isFinite(hit.latitude) || !Number.isFinite(hit.longitude)) { status.textContent = 'City not found'; return; }
				const label = [hit.name, hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : '', hit.country_code].filter(Boolean).join(', ').slice(0, 60);
				storage.set('city', { name: String(hit.name).slice(0, 40), label, lat: hit.latitude, lon: hit.longitude, tz: typeof hit.timezone === 'string' ? hit.timezone : null });
				state = null; showStatus(); load();
			} catch { status.textContent = 'Could not reach the city search'; }
		};
		cityInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') findBtn.click(); });
		methodSel.onchange = () => { set('method', +methodSel.value); state = null; load(); };
		schoolSel.onchange = () => { set('school', +schoolSel.value); state = null; load(); };
		cb.onchange = () => { storage.set('use24', cb.checked); render(); };

		// reminder settings
		const toggleRow = (label, initial, onChange) => {
			const row = el('div', 'setting-row');
			const t = el('label', 'toggle'); const c = el('input'); c.type = 'checkbox'; c.checked = initial;
			t.append(c, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
			c.onchange = () => onChange(c);
			row.append(el('span', 'setting-label', label), t);
			return row;
		};
		const numInput = (label, value, min, max, onChange) => {
			const i = el('input', 'modal-input'); i.type = 'number'; i.min = String(min); i.max = String(max); i.value = String(value);
			i.style.cssText = 'margin:0;padding:6px 8px;width:100%;box-sizing:border-box'; i.setAttribute('aria-label', label);
			i.onchange = () => { const v = clampMin(i.value, value, max); i.value = String(Math.max(min, v)); onChange(Math.max(min, v)); };
			return i;
		};
		const alertStatus = el('span', 'setting-hint', '');
		const pageRow = toggleRow('Reminder card on the page', pageOn(), (c) => set('notifyPage', c.checked));
		const browserRow = toggleRow('Browser notification', browserOn(), async (c) => {
			if (!c.checked) { set('notifyBrowser', false); alertStatus.textContent = ''; return; }
			const r = await api.requestBrowserNotifications();
			if (r === 'granted') { set('notifyBrowser', true); alertStatus.textContent = 'Browser notifications are on.'; }
			else { c.checked = false; set('notifyBrowser', false); alertStatus.textContent = r === 'unsupported' ? 'This browser does not support notifications.' : 'Notifications are blocked. Allow them for Ampere in Chrome settings, then try again.'; }
		});
		const leadRow = el('div', 'setting-row');
		leadRow.append(el('span', 'setting-label', 'Remind before the adhan (min)'), numInput('Minutes before the adhan', lead(), 0, 120, (v) => set('lead', v)));
		leadRow.lastChild.style.width = '84px';
		const grid = el('div', 'pt-grid');
		grid.append(el('span', 'pt-h', ''), el('span', 'pt-h', 'Iqamah (min after)'), el('span', 'pt-h', 'Remind again (min)'), el('span', 'pt-h', 'Remind'));
		for (const k of REMINDER_PRAYERS) {
			grid.append(el('span', null, k),
				numInput(k + ' iqamah minutes after the adhan', iqamah(k), 0, 120, (v) => { set('iqamah', { ...(storage.get('iqamah', {}) || {}), [k]: v }); render(); }),
				numInput(k + ' remind again minutes', again(k), 1, 120, (v) => set('again', { ...(storage.get('again', {}) || {}), [k]: v })),
				(() => {
					const t = el('label', 'toggle'); const c = el('input'); c.type = 'checkbox'; c.checked = !muted(k); c.setAttribute('aria-label', 'Remind me for ' + k);
					t.append(c, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
					c.onchange = () => set('muted', { ...(storage.get('muted', {}) || {}), [k]: !c.checked });
					return t;
				})());
		}
		const jumuahRow = toggleRow('Call Friday\'s Dhuhr "Jumuah"', jumuahOn(), (c) => { set('jumuah', c.checked); render(); });
		const q0 = quiet();
		const saveQuiet = (patch) => set('quiet', { ...quiet(), ...patch });
		const quietRow = toggleRow('Quiet hours (no reminders)', q0.on, (c) => saveQuiet({ on: c.checked }));
		const timeIn = (label, v, key) => { const i = el('input', 'modal-input'); i.type = 'time'; i.value = v; i.setAttribute('aria-label', label); i.style.cssText = 'margin:0;padding:6px 8px;width:110px;box-sizing:border-box'; i.onchange = () => { if (/^\d{2}:\d{2}$/.test(i.value)) saveQuiet({ [key]: i.value }); }; return i; };
		const quietTimes = el('div', 'setting-row');
		quietTimes.append(el('span', 'setting-label', 'Quiet from / to'), timeIn('Quiet hours start', q0.from, 'from'), timeIn('Quiet hours end', q0.to, 'to'));
		const testBtn = el('button', 'btn-link', 'Send a test reminder');
		testBtn.onclick = () => {
			if (!state) { alertStatus.textContent = 'Load your prayer times first (set a city).'; return; }
			const k = nextPrayer()?.key; const key = REMINDER_PRAYERS.includes(k) ? k : 'Fajr';
			remind(key, `Test: ${key}`);
		};
		box.append(
			el('span', 'setting-hint', 'Prayer times by the Aladhan service. Uses your Weather city unless you pick one here.'),
			cityInput, findBtn, status, methodSel, schoolSel, clockRow,
			el('span', 'setting-hint', 'Iqamah and "remind again" times are in minutes (iqamah 0 hides it).'),
			pageRow, browserRow, alertStatus, leadRow, grid, jumuahRow, quietRow, quietTimes, testBtn);

		load().then(checkReminders);
		return { dispose() { clearInterval(timer); clearInterval(reminderTimer); api.scheduleReminders([]); panel.close(); button.remove(); panel.card.remove(); } };
	}
};
