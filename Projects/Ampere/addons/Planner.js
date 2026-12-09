// Planner add-on for Ampere: a daily, weekly and monthly planner. Everything stays in this browser.
const ICON = 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5';
const MAX_ITEMS = 1000, MAX_TEXT = 160;
const COLORS = { blue: '#5b8cff', green: '#3fb97a', red: '#e5534b', orange: '#e8923c', purple: '#a371f7', gray: '#8b949e' };
const REMIND_OPTIONS = [['', 'Default reminder'], ['off', 'No reminder'], ['0', 'At start'], ['5', '5 min before'], ['10', '10 min before'], ['15', '15 min before'], ['30', '30 min before'], ['60', '1 hour before']];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const timeToMin = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : null);
const colorOf = (i) => COLORS[i.color] || '';
const clockText = (i) => (i.time ? i.time + (i.endTime ? '–' + i.endTime : '') : '');
const HOUR_PX = 48, SNAP = 15, DEFAULT_COLOR = '#5b8cff';
const hhmm = (m) => { const x = Math.min(Math.max(Math.round(m), 0), 1439); return pad(Math.floor(x / 60)) + ':' + pad(x % 60); };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; };
const validKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Does this item happen on this day? (repeats start on their own date)
function occursOn(item, dayKeyStr) {
	if (dayKeyStr < item.date) return false;
	if (item.repeat === 'daily') return true;
	const a = parseKey(item.date), b = parseKey(dayKeyStr);
	if (item.repeat === 'weekly') return a.getDay() === b.getDay();
	if (item.repeat === 'monthly') return a.getDate() === b.getDate();
	return item.date === dayKeyStr;
}

const CSS = `
.pl-head { display: flex; align-items: center; gap: 6px; padding-right: 22px; margin-bottom: 10px; }
.pl-title { flex: 1; text-align: center; font-weight: 600; font-size: 0.95rem; }
.pl-btn { padding: 6px 10px; border: 0; border-radius: 8px; background: rgba(255,255,255,0.12); color: inherit; font: inherit; font-size: 0.8rem; cursor: pointer; }
.pl-btn:hover { background: rgba(255,255,255,0.2); }
.pl-btn.primary { background: rgba(80,140,255,0.55); }
.pl-views { display: flex; gap: 4px; margin-bottom: 10px; }
.pl-view { flex: 1; padding: 6px; border: 0; border-radius: 8px; background: rgba(255,255,255,0.07); color: inherit; font: inherit; font-size: 0.8rem; cursor: pointer; }
.pl-view.active { background: rgba(80,140,255,0.35); font-weight: 600; }
.pl-form { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; }
.pl-input { box-sizing: border-box; padding: 7px 9px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.06); color: inherit; font: inherit; font-size: 0.82rem; }
.pl-input.text { flex: 1 1 160px; min-width: 0; }
.pl-list { display: flex; flex-direction: column; gap: 5px; max-height: 42vh; overflow-y: auto; }
.pl-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; background: rgba(255,255,255,0.05); font-size: 0.85rem; }
.pl-item input { accent-color: #5b8cff; }
.pl-item .t { font-family: monospace; opacity: 0.7; min-width: 40px; font-size: 0.78rem; }
.pl-sep { align-self: center; font-size: 0.8rem; opacity: 0.6; }
.pl-item .tx { flex: 1; word-break: break-word; }
.pl-item.done .tx { text-decoration: line-through; opacity: 0.5; }
.pl-item .rep { font-size: 0.65rem; opacity: 0.6; }
.pl-x { border: 0; background: none; color: inherit; opacity: 0.5; cursor: pointer; font-size: 1rem; }
.pl-x:hover { opacity: 1; }
.pl-empty { font-size: 0.8rem; opacity: 0.6; padding: 10px 2px; }
.pl-week { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.pl-col { min-width: 0; padding: 5px 4px; border-radius: 8px; background: rgba(255,255,255,0.05); cursor: pointer; min-height: 130px; }
.pl-col.today, .pl-cell.today { outline: 1px solid rgba(91,140,255,0.9); }
.pl-col h4 { margin: 0 0 4px; font-size: 0.72rem; font-weight: 600; text-align: center; }
.pl-chip { display: block; color: inherit; margin-top: 3px; padding: 2px 4px; border-radius: 5px; background: rgba(91,140,255,0.28); font-size: 0.66rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-chip.done { text-decoration: line-through; opacity: 0.5; }
.pl-month { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
.pl-dow { text-align: center; font-size: 0.68rem; opacity: 0.6; padding-bottom: 2px; }
.pl-cell { min-height: 86px; overflow: hidden; padding: 3px; border-radius: 7px; background: rgba(255,255,255,0.05); cursor: pointer; font-size: 0.72rem; }
.pl-cell.other { opacity: 0.35; }
.pl-cell .n { display: block; }
.pl-dots { display: flex; gap: 2px; flex-wrap: wrap; margin-top: 3px; }
.pl-dot { width: 6px; height: 6px; border-radius: 50%; background: #5b8cff; }
html[data-theme="light"] .pl-btn, html[data-theme="light"] .pl-view, html[data-theme="light"] .pl-input, html[data-theme="light"] .pl-item, html[data-theme="light"] .pl-col, html[data-theme="light"] .pl-cell { background: rgba(0,0,0,0.05); border-color: rgba(0,0,0,0.18); }
html[data-theme="light"] .pl-view.active { background: rgba(0,90,255,0.2); }
html[data-theme="light"] .pl-btn.primary { background: rgba(0,90,255,0.75); color: #fff; }
html[data-theme="light"] .pl-chip { background: rgba(0,90,255,0.18); }

.pl-cal { display: flex; flex-direction: column; }
.pl-cal-head, .pl-cal-allday, .pl-cal-body { display: grid; }
.pl-cal-day { text-align: center; font-size: 0.72rem; padding: 4px 0 6px; opacity: 0.85; cursor: pointer; }
.pl-cal-day b { display: inline-block; min-width: 26px; line-height: 26px; border-radius: 50%; font-size: 0.95rem; font-weight: 600; }
.pl-cal-day.today b { background: #5b8cff; color: #fff; }
.pl-cal-allday { border-top: 1px solid rgba(255,255,255,0.12); border-bottom: 1px solid rgba(255,255,255,0.12); min-height: 26px; }
.pl-cal-allday > div { padding: 2px; min-width: 0; border-left: 1px solid rgba(255,255,255,0.08); }
.pl-cal-allday > div:first-child { border-left: 0; font-size: 0.62rem; opacity: 0.55; padding-top: 6px; }
.pl-cal-allday .pl-chip { margin: 1px 0; color: #fff; cursor: pointer; }
.pl-cal-scroll { max-height: min(62vh, 620px); overflow-y: auto; position: relative; }
.pl-cal-body { position: relative; height: ${24 * HOUR_PX}px; }
.pl-cal-gut { position: relative; }
.pl-cal-gut span { position: absolute; right: 6px; font-size: 0.62rem; opacity: 0.55; transform: translateY(-50%); }
.pl-cal-col { position: relative; border-left: 1px solid rgba(255,255,255,0.1); cursor: cell; background-image: repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, rgba(255,255,255,0.1) ${HOUR_PX - 1}px, rgba(255,255,255,0.1) ${HOUR_PX}px); }
.pl-cal-col.today { background-color: rgba(91,140,255,0.06); }
.pl-ev { position: absolute; box-sizing: border-box; padding: 2px 5px; border-radius: 6px; color: #fff; font-size: 0.72rem; line-height: 1.25; overflow: hidden; cursor: grab; touch-action: none; user-select: none; box-shadow: 0 1px 3px rgba(0,0,0,0.4); border: 1px solid rgba(0,0,0,0.25); }
.pl-ev.drag { opacity: 0.85; z-index: 4; cursor: grabbing; }
.pl-ev.done { opacity: 0.5; }
.pl-ev.done .pl-ev-t { text-decoration: line-through; }
.pl-ev-t { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-ev-s { font-size: 0.62rem; opacity: 0.9; white-space: nowrap; }
.pl-rs { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; cursor: ns-resize; }
.pl-now { position: absolute; left: 0; right: 0; height: 0; border-top: 2px solid #e5534b; z-index: 3; pointer-events: none; }
.pl-now::before { content: ''; position: absolute; left: -4px; top: -5px; width: 8px; height: 8px; border-radius: 50%; background: #e5534b; }
.pl-pill { display: block; margin-top: 2px; padding: 1px 4px; border-radius: 4px; color: #fff; font-size: 0.64rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.pl-pill.done { text-decoration: line-through; opacity: 0.5; }
.pl-modal { position: fixed; inset: 0; z-index: 400; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.5); color: #e8ecf8; }
html[data-theme="light"] .pl-modal { color: #111; }
.pl-modal-box { width: min(560px, 94%); padding: 14px; border-radius: 12px; background: rgba(14,20,36,0.99); border: 1px solid rgba(255,255,255,0.18); box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
.pl-modal-title { font-weight: 600; margin-bottom: 10px; }
.pl-modal-tools { display: flex; gap: 6px; }
html[data-theme="light"] .pl-modal-box { background: #fff; border-color: rgba(0,0,0,0.2); }
html[data-theme="light"] .pl-cal-col { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, rgba(0,0,0,0.1) ${HOUR_PX - 1}px, rgba(0,0,0,0.1) ${HOUR_PX}px); }
html[data-theme="light"] .pl-cal-allday, html[data-theme="light"] .pl-cal-allday > div, html[data-theme="light"] .pl-cal-col { border-color: rgba(0,0,0,0.12); }
.pl-sec { font-size: 0.68rem; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.55; margin: 8px 2px 0; }
.pl-item .badge { font-size: 0.62rem; padding: 1px 6px; border-radius: 999px; background: rgba(91,140,255,0.28); }
.pl-item .badge.warn { background: rgba(232,146,60,0.32); }
.pl-item.now { box-shadow: inset 0 0 0 1px rgba(91,140,255,0.7); }
.pl-x.mv { font-size: 0.7rem; padding: 0 3px; }
.pl-item .rm { font-size: 0.65rem; opacity: 0.6; }
.pl-x.edit { font-size: 0.85rem; }
.pl-search { width: 100%; margin-bottom: 8px; }
.pl-more { margin-bottom: 8px; }
.pl-col.over { outline: 1px dashed rgba(91,140,255,0.9); }
.pl-chip[draggable="true"] { cursor: grab; }
.pl-editing { padding: 8px; border-radius: 8px; background: rgba(91,140,255,0.12); margin-bottom: 0; }
.pl-hint { font-size: 0.7rem; opacity: 0.55; margin-top: 8px; }
`;

export default {
	id: 'planner',
	init(api) {
		const { el, storage } = api;
		api.addStyle(CSS);
		const panel = api.createPanel('planner', { width: 560 });
		const btn = api.addButton({ title: 'Planner', icon: ICON, onClick: () => panel.toggle() });
		let view = ['day', 'week', 'month', 'list'].includes(storage.get('view', 'day')) ? storage.get('view', 'day') : 'day';
		let cursor = new Date();   // the day being looked at
		let editingId = null;
		let searchText = '';
		let calScroll = null;   // remembered scroll position of the time grid

		const getItems = () => (storage.get('items', []) || []).filter((i) => i && typeof i.id === 'string' && validKey(i.date) && typeof i.text === 'string').slice(0, MAX_ITEMS);
		const saveItems = (v) => { storage.set('items', v); sync(); };
		const isDone = (i, day) => (Array.isArray(i.doneOn) ? i.doneOn : []).includes(day);
		const itemsOn = (day) => getItems().filter((i) => occursOn(i, day)).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99') || (a.order || 0) - (b.order || 0));
		const toggleDone = (id, day) => saveItems(getItems().map((i) => {
			if (i.id !== id) return i;
			const on = new Set(Array.isArray(i.doneOn) ? i.doneOn : []);
			if (on.has(day)) on.delete(day); else on.add(day);
			return { ...i, doneOn: [...on].slice(-400) };
		}));
		// After an item's date or time changes it may remind you again
		function forgetReminders(id) {
			storage.set('fired', (storage.get('fired', []) || []).filter((x) => typeof x === 'string' && !x.endsWith('|' + id)));
			storage.set('snoozes', (storage.get('snoozes', []) || []).filter((x) => x && x.id !== id));
		}
		function updateItem(id, patch) { saveItems(getItems().map((i) => (i.id === id ? { ...i, ...patch } : i))); forgetReminders(id); }

		function go(n) { calScroll = null; cursor = view === 'month' ? new Date(cursor.getFullYear(), cursor.getMonth() + n, 1) : addDays(cursor, view === 'week' ? 7 * n : n); render(); }
		const weekStart = (d) => addDays(d, -d.getDay());

		function titleText() {
			if (view === 'day' || view === 'list') return `${DAY_NAMES[cursor.getDay()]}, ${cursor.getDate()} ${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`;
			if (view === 'week') { const s = weekStart(cursor), e = addDays(s, 6); return `${s.getDate()} ${MONTH_NAMES[s.getMonth()].slice(0, 3)} – ${e.getDate()} ${MONTH_NAMES[e.getMonth()].slice(0, 3)} ${e.getFullYear()}`; }
			return `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`;
		}

		function render() {
			const card = panel.card;
			card.replaceChildren();
			card.style.width = view === 'week' || view === 'month' ? 'min(1000px, calc(100vw - 40px))' : view === 'day' ? 'min(640px, calc(100vw - 40px))' : '560px';
			const close = el('button', 'news-card-close', '×'); close.setAttribute('aria-label', 'Close planner'); close.onclick = panel.close;
			const views = el('div', 'pl-views');
			for (const [id, label] of [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['list', 'List'], ['search', 'Search']]) {
				const b = el('button', 'pl-view' + (view === id ? ' active' : ''), label);
				b.onclick = () => { editingId = null; calScroll = null; view = id; if (id !== 'search') storage.set('view', id); render(); };
				views.appendChild(b);
			}
			card.append(close, views);
			if (view === 'search') { renderSearch(); return; }
			const head = el('div', 'pl-head');
			const prev = el('button', 'pl-btn', '‹'); prev.setAttribute('aria-label', 'Previous'); prev.onclick = () => go(-1);
			const next = el('button', 'pl-btn', '›'); next.setAttribute('aria-label', 'Next'); next.onclick = () => go(1);
			const today = el('button', 'pl-btn', 'Today'); today.onclick = () => { calScroll = null; cursor = new Date(); render(); };
			head.append(prev, el('div', 'pl-title', titleText()), next, today);
			card.appendChild(head);
			if (view === 'day') renderGrid([cursor]); else if (view === 'week') renderGrid(Array.from({ length: 7 }, (_, n) => addDays(weekStart(cursor), n))); else if (view === 'month') renderMonth(); else renderDay();
			if (storage.get('notifyPage', true) !== false || storage.get('notifyBrowser', false) === true) card.appendChild(el('div', 'pl-hint', 'Reminders appear while an Ampere tab is open.'));
		}

		function openDay(d) { calScroll = null; cursor = d; view = 'day'; storage.set('view', 'day'); render(); }

		// One form for adding and editing. `item` is null when adding.
		function buildForm(item, day, onSaved, opts = {}) {
			const form = el('div', 'pl-form' + (item ? ' pl-editing' : ''));
			const time = el('input', 'pl-input'); time.type = 'time'; time.setAttribute('aria-label', 'From'); time.value = item?.time ?? opts.time ?? '';
			const endTime = el('input', 'pl-input'); endTime.type = 'time'; endTime.setAttribute('aria-label', 'To'); endTime.value = item?.endTime ?? opts.endTime ?? '';
			const text = el('input', 'pl-input text'); text.placeholder = opts.showDate ? 'Title' : 'Add to this day…'; text.maxLength = MAX_TEXT; text.value = item?.text || '';
			const date = el('input', 'pl-input'); date.type = 'date'; date.setAttribute('aria-label', 'Date'); date.value = item?.date || day;
			const rep = el('select', 'pl-input'); rep.setAttribute('aria-label', 'Repeat');
			for (const [v, l] of [['none', 'Once'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']]) { const o = el('option', null, l); o.value = v; rep.appendChild(o); }
			rep.value = item?.repeat || 'none';
			const remind = el('select', 'pl-input'); remind.setAttribute('aria-label', 'Reminder');
			for (const [v, l] of REMIND_OPTIONS) { const o = el('option', null, l); o.value = v; remind.appendChild(o); }
			remind.value = item?.remind === undefined ? '' : String(item.remind);
			if (remind.value !== String(item?.remind ?? '')) remind.value = '';
			const color = el('select', 'pl-input'); color.setAttribute('aria-label', 'Color');
			for (const [v, l] of [['', 'No color'], ...Object.keys(COLORS).map((c) => [c, c[0].toUpperCase() + c.slice(1)])]) { const o = el('option', null, l); o.value = v; color.appendChild(o); }
			color.value = item?.color || '';
			const save = el('button', 'pl-btn primary', item ? 'Save' : 'Add');
			const submit = () => {
				const t = text.value.trim();
				if (!t) return;
				const start = timeToMin(time.value), end = timeToMin(endTime.value);
				const fields = {
					date: validKey(date.value) ? date.value : day,
					time: start === null ? '' : time.value,
					endTime: start !== null && end !== null && end > start ? endTime.value : '',
					text: t.slice(0, MAX_TEXT), repeat: rep.value, remind: remind.value, color: color.value
				};
				if (item) updateItem(item.id, fields);
				else { if (getItems().length >= MAX_ITEMS) return; saveItems([...getItems(), { id: uid(), order: Date.now(), ...fields }]); }
				onSaved(fields);
			};
			save.onclick = submit; text.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
			form.append(el('span', 'pl-sep', 'From'), time, el('span', 'pl-sep', 'to'), endTime, text);
			if (item || opts.showDate) form.append(date);
			form.append(rep, remind, color, save);
			if (item || opts.onCancel) { const cancel = el('button', 'pl-btn', 'Cancel'); cancel.onclick = opts.onCancel || (() => { editingId = null; render(); }); form.append(cancel); }
			return form;
		}

		function renderDay() {
			const day = key(cursor), todayKey = key(new Date());
			panel.card.appendChild(buildForm(null, day, () => { render(); panel.card.querySelector('.pl-input.text')?.focus(); }));
			// Things left undone on an earlier day can be moved to today in one click
			if (day < todayKey) {
				const left = getItems().filter((i) => (!i.repeat || i.repeat === 'none') && i.date === day && !isDone(i, day));
				if (left.length) {
					const mv = el('button', 'pl-btn pl-more', `Move ${left.length} unfinished to today`);
					mv.onclick = () => { for (const i of left) updateItem(i.id, { date: todayKey }); cursor = new Date(); render(); };
					panel.card.appendChild(mv);
				}
			}
			const list = el('div', 'pl-list');
			const all = itemsOn(day);
			if (!all.length) list.appendChild(el('div', 'pl-empty', 'Nothing planned for this day.'));
			// Scheduled (by start time) first, then "Anytime" in your own order, finished items last
			const open = all.filter((i) => !isDone(i, day));
			const scheduled = open.filter((i) => timeToMin(i.time) !== null).sort((a, b) => timeToMin(a.time) - timeToMin(b.time) || (timeToMin(a.endTime) ?? 1e4) - (timeToMin(b.endTime) ?? 1e4));
			const anytime = open.filter((i) => timeToMin(i.time) === null).sort((a, b) => (a.order || 0) - (b.order || 0));
			const done = all.filter((i) => isDone(i, day));
			const sections = [['Scheduled', scheduled], ['Anytime', anytime], ['Done', done]].filter(([, l]) => l.length);
			// overlaps, and what is on now / next (today only)
			const span = (i) => [timeToMin(i.time), timeToMin(i.endTime) ?? timeToMin(i.time) + 1];
			const overlaps = new Set();
			scheduled.forEach((a, n) => scheduled.slice(n + 1).forEach((b) => { const [a0, a1] = span(a), [b0, b1] = span(b); if (a0 < b1 && b0 < a1) { overlaps.add(a.id); overlaps.add(b.id); } }));
			const nowD = new Date(), nowMin = nowD.getHours() * 60 + nowD.getMinutes();
			const live = day === todayKey ? scheduled.filter((i) => span(i)[0] <= nowMin && nowMin < span(i)[1]).map((i) => i.id) : [];
			const nextId = day === todayKey ? scheduled.find((i) => span(i)[0] > nowMin)?.id : null;
			const moveAnytime = (id, dir) => {
				const ids = anytime.map((i) => i.id), at = ids.indexOf(id), to = at + dir;
				if (at < 0 || to < 0 || to >= ids.length) return;
				[ids[at], ids[to]] = [ids[to], ids[at]];
				saveItems(getItems().map((i) => (ids.includes(i.id) ? { ...i, order: ids.indexOf(i.id) + 1 } : i)));
				render();
			};
			for (const [name, items] of sections) {
				if (sections.length > 1) list.appendChild(el('div', 'pl-sec', name + (name === 'Done' ? ` (${items.length})` : '')));
				for (const i of items) {
					if (editingId === i.id) { list.appendChild(buildForm(i, day, () => { editingId = null; render(); })); continue; }
					const row = el('label', 'pl-item' + (isDone(i, day) ? ' done' : '') + (live.includes(i.id) ? ' now' : ''));
					if (colorOf(i)) row.style.borderLeft = '3px solid ' + colorOf(i);
					const cb = el('input'); cb.type = 'checkbox'; cb.checked = isDone(i, day);
					cb.onchange = () => { toggleDone(i.id, day); render(); };
					const mkBtn = (txt, label, cls, fn) => { const b = el('button', cls, txt); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.onclick = (e) => { e.preventDefault(); fn(); }; return b; };
					row.append(cb, el('span', 't', clockText(i)), el('span', 'tx', i.text));
					if (live.includes(i.id)) row.appendChild(el('span', 'badge', 'now'));
					else if (i.id === nextId) row.appendChild(el('span', 'badge', 'next'));
					if (overlaps.has(i.id)) row.appendChild(el('span', 'badge warn', 'overlaps'));
					if (i.repeat && i.repeat !== 'none') row.appendChild(el('span', 'rep', '↻ ' + i.repeat));
					if (i.remind === 'off') row.appendChild(el('span', 'rm', 'no reminder'));
					if (name === 'Anytime' && anytime.length > 1) {
						const at = anytime.indexOf(i);
						if (at > 0) row.appendChild(mkBtn('↑', 'Move up', 'pl-x mv', () => moveAnytime(i.id, -1)));
						if (at < anytime.length - 1) row.appendChild(mkBtn('↓', 'Move down', 'pl-x mv', () => moveAnytime(i.id, 1)));
					}
					row.append(mkBtn('✎', 'Edit', 'pl-x edit', () => { editingId = i.id; render(); }), mkBtn('×', 'Delete', 'pl-x', () => { saveItems(getItems().filter((y) => y.id !== i.id)); forgetReminders(i.id); render(); }));
					list.appendChild(row);
				}
			}
			panel.card.appendChild(list);
		}

		// ─── editor (a small window over the planner) ───
		function closeEditor() { document.querySelectorAll('.pl-modal').forEach((m) => m.remove()); }
		function openEditor(item, day, defaults = {}) {
			closeEditor();
			const overlay = el('div', 'pl-modal'); overlay.onclick = (e) => { e.stopPropagation(); if (e.target === overlay) closeEditor(); };
			const box = el('div', 'pl-modal-box');
			box.appendChild(el('div', 'pl-modal-title', item ? 'Edit item' : 'New item'));
			box.appendChild(buildForm(item, day, () => { closeEditor(); render(); }, { ...defaults, showDate: true, onCancel: closeEditor }));
			if (item) {
				const tools = el('div', 'pl-modal-tools');
				const dn = el('button', 'pl-btn', isDone(item, day) ? 'Mark not done' : 'Mark done'); dn.onclick = () => { toggleDone(item.id, day); closeEditor(); render(); };
				const del = el('button', 'pl-btn', 'Delete'); del.onclick = () => { saveItems(getItems().filter((y) => y.id !== item.id)); forgetReminders(item.id); closeEditor(); render(); };
				tools.append(dn, del); box.appendChild(tools);
			}
			overlay.onkeydown = (e) => { if (e.key === 'Escape') closeEditor(); };
			overlay.appendChild(box); document.body.appendChild(overlay);
			box.querySelector('.pl-input.text')?.focus();
		}

		// ─── Day and Week: a time grid like a calendar ───
		function renderGrid(dates) {
			const n = dates.length, cols = `48px repeat(${n}, minmax(0, 1fr))`, todayKey = key(new Date());
			const wrap = el('div', 'pl-cal');
			const head = el('div', 'pl-cal-head'); head.style.gridTemplateColumns = cols; head.appendChild(el('div'));
			for (const d of dates) {
				const h = el('div', 'pl-cal-day' + (key(d) === todayKey ? ' today' : ''), DAY_NAMES[d.getDay()] + ' ');
				h.appendChild(el('b', null, String(d.getDate())));
				if (n > 1) h.onclick = () => openDay(d);
				head.appendChild(h);
			}
			// items without a time sit in an "All day" row; drag one to another day to move it
			const allday = el('div', 'pl-cal-allday'); allday.style.gridTemplateColumns = cols; allday.appendChild(el('div', null, 'Anytime'));
			const body = el('div', 'pl-cal-body'); body.style.gridTemplateColumns = cols;
			const gut = el('div', 'pl-cal-gut');
			for (let h = 1; h < 24; h++) { const t = el('span', null, pad(h) + ':00'); t.style.top = h * HOUR_PX + 'px'; gut.appendChild(t); }
			body.appendChild(gut);
			const colEls = [];
			dates.forEach((d, ci) => {
				const k = key(d), items = itemsOn(k);
				const cell = el('div'); allday.appendChild(cell);
				for (const i of items.filter((y) => timeToMin(y.time) === null)) {
					const chip = el('span', 'pl-chip' + (isDone(i, k) ? ' done' : ''), i.text);
					chip.style.background = colorOf(i) || DEFAULT_COLOR; chip.title = i.text;
					chip.onclick = (e) => { e.stopPropagation(); openEditor(i, k); };
					if (!i.repeat || i.repeat === 'none') { chip.draggable = true; chip.ondragstart = (e) => { e.dataTransfer.setData('text/plain', i.id); e.dataTransfer.effectAllowed = 'move'; }; }
					cell.appendChild(chip);
				}
				cell.ondragover = (e) => { e.preventDefault(); };
				cell.ondrop = (e) => { e.preventDefault(); const it = getItems().find((y) => y.id === e.dataTransfer.getData('text/plain')); if (it && (!it.repeat || it.repeat === 'none') && it.date !== k) { updateItem(it.id, { date: k }); render(); } };
				cell.onclick = (e) => { if (e.target === cell) openEditor(null, k); };

				const col = el('div', 'pl-cal-col' + (k === todayKey ? ' today' : '')); colEls.push(col); body.appendChild(col);
				col.onclick = (e) => { if (e.target !== col) return; const start = Math.floor(e.offsetY / HOUR_PX * 2) * 30; openEditor(null, k, { time: hhmm(start), endTime: hhmm(start + 60) }); };
				// lay overlapping items side by side
				const evs = items.filter((y) => timeToMin(y.time) !== null).map((i) => { const start = timeToMin(i.time); let end = timeToMin(i.endTime) ?? start + 30; if (end <= start) end = start + 30; return { i, start, end: Math.min(end, 1440) }; }).sort((a, b) => a.start - b.start || b.end - a.end);
				const laid = []; let cluster = [], clusterEnd = -1;
				const flush = () => { const lanes = []; for (const e of cluster) { let l = lanes.findIndex((x) => x <= e.start); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = e.end; e.lane = l; } for (const e of cluster) { e.lanes = lanes.length; laid.push(e); } cluster = []; };
				for (const e of evs) { if (cluster.length && e.start >= clusterEnd) { flush(); clusterEnd = -1; } cluster.push(e); clusterEnd = Math.max(clusterEnd, e.end); }
				flush();
				for (const e of laid) col.appendChild(buildEvent(e, k, ci, dates, colEls));
				if (k === todayKey) { const line = el('div', 'pl-now'); line.dataset.now = '1'; col.appendChild(line); }
			});
			const scroll = el('div', 'pl-cal-scroll'); scroll.appendChild(body);
			scroll.onscroll = () => { calScroll = scroll.scrollTop; };
			wrap.append(head, allday, scroll);
			panel.card.appendChild(wrap);
			placeNowLine();
			const first = dates.some((d) => key(d) === todayKey) ? new Date().getHours() * 60 + new Date().getMinutes() - 60 : Math.min(480, ...dates.flatMap((d) => itemsOn(key(d)).map((i) => timeToMin(i.time)).filter((m) => m !== null)));
			requestAnimationFrame(() => { scroll.scrollTop = calScroll ?? Math.max(0, first * HOUR_PX / 60); });
		}
		function placeNowLine() {
			const m = new Date().getHours() * 60 + new Date().getMinutes();
			panel.card.querySelectorAll('.pl-now').forEach((l) => { l.style.top = (m * HOUR_PX / 60) + 'px'; });
		}

		function buildEvent(e, dayKey, ci, dates, colEls) {
			const { i, start, end, lane, lanes } = e, done = isDone(i, dayKey);
			const ev = el('div', 'pl-ev' + (done ? ' done' : ''));
			const h = Math.max((end - start) * HOUR_PX / 60 - 2, 18);
			ev.style.cssText = `top:${start * HOUR_PX / 60}px;height:${h}px;left:calc(${lane * 100 / lanes}% + 1px);width:calc(${100 / lanes}% - 3px);background:${colorOf(i) || DEFAULT_COLOR}`;
			ev.title = `${clockText(i)} ${i.text}`;
			ev.appendChild(el('div', 'pl-ev-t', i.text));
			if (h >= 34) ev.appendChild(el('div', 'pl-ev-s', clockText(i)));
			const rs = el('div', 'pl-rs'); ev.appendChild(rs);
			const oneOff = !i.repeat || i.repeat === 'none';
			ev.onpointerdown = (down) => {
				if (down.button !== 0) return;
				const mode = down.target === rs ? 'resize' : 'move';
				const y0 = down.clientY, x0 = down.clientX, colW = colEls[0].getBoundingClientRect().width;
				let moved = false, dMin = 0, dCol = 0;
				try { ev.setPointerCapture(down.pointerId); } catch { /* ignore */ }
				const mv = (m) => {
					const dy = m.clientY - y0, dx = m.clientX - x0;
					if (!moved && Math.hypot(dx, dy) < 4) return;
					moved = true; ev.classList.add('drag');
					dMin = Math.round(dy / HOUR_PX * 60 / SNAP) * SNAP;
					if (mode === 'move') {
						dMin = clamp(dMin, -start, 1440 - end);
						ev.style.top = (start + dMin) * HOUR_PX / 60 + 'px';
						if (oneOff && dates.length > 1) { dCol = clamp(Math.round(dx / colW), -ci, dates.length - 1 - ci); ev.style.transform = `translateX(${dCol * colW}px)`; }
					} else {
						dMin = clamp(dMin, SNAP - (end - start), 1440 - end);
						ev.style.height = Math.max((end - start + dMin) * HOUR_PX / 60 - 2, 14) + 'px';
					}
				};
				const finish = () => { ev.removeEventListener('pointermove', mv); ev.removeEventListener('pointerup', up); ev.removeEventListener('pointercancel', finish); };
				const up = () => {
					finish();
					if (!moved) { openEditor(i, dayKey); return; }
					if (mode === 'move') {
						const patch = { time: hhmm(start + dMin) };
						if (timeToMin(i.endTime) !== null) patch.endTime = hhmm(end + dMin);
						if (dCol) patch.date = key(dates[ci + dCol]);
						updateItem(i.id, patch);
					} else updateItem(i.id, { endTime: hhmm(end + dMin) });
					render();
				};
				ev.addEventListener('pointermove', mv); ev.addEventListener('pointerup', up); ev.addEventListener('pointercancel', finish);
				down.preventDefault();
			};
			return ev;
		}

		function renderMonth() {
			const grid = el('div', 'pl-month');
			for (const n of DAY_NAMES) grid.appendChild(el('div', 'pl-dow', n));
			const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
			const start = addDays(first, -first.getDay()), todayKey = key(new Date());
			for (let n = 0; n < 42; n++) {
				const d = addDays(start, n), k = key(d);
				if (n >= 35 && d.getMonth() !== cursor.getMonth()) break;
				const cell = el('div', 'pl-cell' + (d.getMonth() !== cursor.getMonth() ? ' other' : '') + (k === todayKey ? ' today' : ''));
				cell.appendChild(el('span', 'n', String(d.getDate())));
				const on = itemsOn(k);
				for (const i of on.slice(0, 3)) {
					const pill = el('span', 'pl-pill' + (isDone(i, k) ? ' done' : ''), (i.time ? i.time + ' ' : '') + i.text);
					pill.style.background = colorOf(i) || DEFAULT_COLOR; pill.title = `${clockText(i)} ${i.text}`;
					pill.onclick = (e) => { e.stopPropagation(); openEditor(i, k); };
					cell.appendChild(pill);
				}
				if (on.length > 3) cell.appendChild(el('span', 'pl-chip', `+${on.length - 3} more`));
				cell.onclick = () => openDay(d);
				grid.appendChild(cell);
			}
			panel.card.appendChild(grid);
		}

		function renderSearch() {
			const input = el('input', 'pl-input pl-search'); input.placeholder = 'Search all plans…'; input.value = searchText; input.setAttribute('aria-label', 'Search plans');
			const results = el('div', 'pl-list');
			const show = () => {
				results.replaceChildren();
				const q = searchText.trim().toLowerCase();
				if (!q) { results.appendChild(el('div', 'pl-empty', 'Type to search every plan.')); return; }
				const found = getItems().filter((i) => i.text.toLowerCase().includes(q)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100);
				if (!found.length) { results.appendChild(el('div', 'pl-empty', 'No matching plans.')); return; }
				for (const i of found) {
					const row = el('div', 'pl-item'); row.style.cursor = 'pointer';
					if (colorOf(i)) row.style.borderLeft = '3px solid ' + colorOf(i);
					row.append(el('span', 't', i.date), el('span', 't', clockText(i)), el('span', 'tx', i.text));
					if (i.repeat && i.repeat !== 'none') row.appendChild(el('span', 'rep', '↻ ' + i.repeat));
					row.onclick = () => openDay(parseKey(i.date));
					results.appendChild(row);
				}
			};
			input.oninput = () => { searchText = input.value; show(); };
			panel.card.append(input, results);
			show(); input.focus();
		}

		// ─── reminders (run in the background, whether or not the planner is open) ───
		const pageOn = () => storage.get('notifyPage', true) !== false;
		const browserOn = () => storage.get('notifyBrowser', false) === true;
		const clampMin = (v, fb, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : fb; };
		const lead = () => clampMin(storage.get('lead', 10), 10, 1440);
		const again = () => Math.max(1, clampMin(storage.get('again', 5), 5, 240));
		// minutes before the start, or null when this item has reminders switched off
		const leadFor = (i) => (i.remind === 'off' ? null : /^\d+$/.test(String(i.remind ?? '')) && i.remind !== '' ? clampMin(i.remind, lead(), 1440) : lead());
		const quiet = () => { const q = storage.get('quiet', null) || {}; return { on: q.on === true, from: /^\d{2}:\d{2}$/.test(q.from) ? q.from : '22:00', to: /^\d{2}:\d{2}$/.test(q.to) ? q.to : '07:00' }; };
		const isQuiet = (nowMin) => {
			const q = quiet(); if (!q.on) return false;
			const a = timeToMin(q.from), b = timeToMin(q.to);
			if (a === null || b === null || a === b) return false;
			return a < b ? nowMin >= a && nowMin < b : nowMin >= a || nowMin < b;
		};
		const set = (k, v) => { storage.set(k, v); sync(); };
		// Keep the background worker's list of upcoming reminders (next seven days) up to date
		function sync() {
			if (!api.backgroundReminders) return;
			const list = [];
			if (browserOn()) {
				const nowMs = Date.now();
				for (let n = 0; n < 7; n++) {
					const d = addDays(new Date(), n), dk = key(d);
					for (const i of itemsOn(dk)) {
						const start = timeToMin(i.time), before = leadFor(i);
						if (start === null || before === null || isDone(i, dk)) continue;
						const eventAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(start / 60), start % 60).getTime();
						if (eventAt + 60000 <= nowMs || isQuiet((((start - before) % 1440) + 1440) % 1440)) continue;
						const label = i.text.slice(0, 50);
						list.push({ id: dk + '|' + i.id, at: eventAt - before * 60000, until: eventAt + 60000, eventAt, label, titleIn: label + ' starts in {n} min', titleNow: label + ' starts now', text: clockText(i), snoozeMin: again() });
					}
				}
				const todayItems = itemsOn(key(new Date()));
				for (const x of (storage.get('snoozes', []) || [])) {
					const i = todayItems.find((y) => x && y.id === x.id);
					if (!i || !(x.due > nowMs) || isDone(i, key(new Date()))) continue;
					const label = i.text.slice(0, 50);
					list.push({ id: 'again|' + x.id + '|' + x.due, at: x.due, until: x.due + 30 * 60000, label, titleNow: 'Reminder: ' + label, text: clockText(i), snoozeMin: again() });
				}
			}
			api.scheduleReminders(list);
		}
		const NOTICE_MS = 15 * 60000;
		function remind(item, title) {
			const text = clockText(item) + (item.repeat && item.repeat !== 'none' ? ' · repeats ' + item.repeat : '');
			if (pageOn()) {
				api.notice({ title, text, kind: 'item-' + item.id, timeout: NOTICE_MS, buttons: [
					{ label: `Remind me again in ${again()} min`, primary: true, onClick: () => {
						const list = (storage.get('snoozes', []) || []).filter((x) => x && !(x.id === item.id && x.date === key(new Date())));
						list.push({ id: item.id, date: key(new Date()), due: Date.now() + again() * 60000 });
						storage.set('snoozes', list.slice(-100)); sync();
					} },
					{ label: 'Dismiss' }
				] });
			}
			if (browserOn() && !api.backgroundReminders) api.browserNotify(title, text, { tag: 'item-' + item.id });
		}
		function checkReminders() {
			sync();
			if (!pageOn() && !browserOn()) return;
			const nowD = new Date(), today = key(nowD), nowMin = nowD.getHours() * 60 + nowD.getMinutes() + nowD.getSeconds() / 60;
			if (isQuiet(nowMin)) return;
			const items = itemsOn(today);
			const fired = (storage.get('fired', []) || []).filter((x) => typeof x === 'string' && x.startsWith(today + '|'));
			let changed = false;
			for (const i of items) {
				const start = timeToMin(i.time), before = leadFor(i);
				if (start === null || before === null || isDone(i, today) || fired.includes(today + '|' + i.id)) continue;
				if (nowMin < start - before || nowMin >= start + 1) continue;
				fired.push(today + '|' + i.id); changed = true;
				const left = Math.ceil(start - nowMin);
				remind(i, left > 0 ? `${i.text.slice(0, 50)} starts in ${left} min` : `${i.text.slice(0, 50)} starts now`);
			}
			if (changed) storage.set('fired', fired.slice(-300));
			const all = storage.get('snoozes', []) || [];
			const live = all.filter((x) => x && x.date === today);
			const keep = live.filter((x) => x.due > Date.now());
			for (const x of live) {
				if (x.due > Date.now()) continue;
				const i = items.find((y) => y.id === x.id);
				if (i && !isDone(i, today)) remind(i, `Reminder: ${i.text.slice(0, 50)}`);
			}
			if (keep.length !== all.length) storage.set('snoozes', keep);
		}
		const reminderTimer = setInterval(checkReminders, 20000);
		const nowTimer = setInterval(placeNowLine, 60000);
		checkReminders();

		const numInput = (label, value, min, max, onChange) => {
			const i = el('input', 'modal-input'); i.type = 'number'; i.min = String(min); i.max = String(max); i.value = String(value);
			i.style.cssText = 'margin:0;padding:6px 8px;width:84px;box-sizing:border-box'; i.setAttribute('aria-label', label);
			i.onchange = () => { const v = Math.max(min, clampMin(i.value, value, max)); i.value = String(v); onChange(v); };
			return i;
		};
		const toggleRow = (label, initial, onChange) => {
			const row = el('div', 'setting-row');
			const t = el('label', 'toggle'); const c = el('input'); c.type = 'checkbox'; c.checked = initial;
			t.append(c, el('div', 'toggle-track'), el('div', 'toggle-thumb'));
			c.onchange = () => onChange(c);
			row.append(el('span', 'setting-label', label), t);
			return row;
		};
		const alertStatus = el('span', 'setting-hint', '');
		const leadRow = el('div', 'setting-row'); leadRow.append(el('span', 'setting-label', 'Remind me (min) before an item starts'), numInput('Minutes before an item starts', lead(), 0, 1440, (v) => set('lead', v)));
		const againRow = el('div', 'setting-row'); againRow.append(el('span', 'setting-label', 'Remind me again in (min)'), numInput('Remind again minutes', again(), 1, 240, (v) => set('again', v)));
		const q0 = quiet();
		const saveQuiet = (patch) => set('quiet', { ...quiet(), ...patch });
		const timeIn = (label, v, k) => { const i = el('input', 'modal-input'); i.type = 'time'; i.value = v; i.setAttribute('aria-label', label); i.style.cssText = 'margin:0;padding:6px 8px;width:110px;box-sizing:border-box'; i.onchange = () => { if (timeToMin(i.value) !== null) saveQuiet({ [k]: i.value }); }; return i; };
		const quietTimes = el('div', 'setting-row'); quietTimes.append(el('span', 'setting-label', 'Quiet from / to'), timeIn('Quiet hours start', q0.from, 'from'), timeIn('Quiet hours end', q0.to, 'to'));
		api.settings.append(
			el('span', 'setting-hint', 'Plans are kept in this browser and included in Settings → Backup. Repeating items (daily, weekly, monthly) can be ticked off one day at a time. Items with a start time can remind you (each item can set its own reminder); reminders only appear while an Ampere new tab is open.'),
			toggleRow('Reminder card on the page', pageOn(), (c) => set('notifyPage', c.checked)),
			toggleRow('Browser notification', browserOn(), async (c) => {
				if (!c.checked) { set('notifyBrowser', false); alertStatus.textContent = ''; return; }
				const r = await api.requestBrowserNotifications();
				if (r === 'granted') { set('notifyBrowser', true); alertStatus.textContent = 'Browser notifications are on.'; }
				else { c.checked = false; set('notifyBrowser', false); alertStatus.textContent = r === 'unsupported' ? 'This browser does not support notifications.' : 'Notifications are blocked. Allow them for Ampere in Chrome settings, then try again.'; }
			}),
			alertStatus, leadRow, againRow,
			toggleRow('Quiet hours (no reminders)', q0.on, (c) => saveQuiet({ on: c.checked })), quietTimes);

		panel.onOpen = () => { cursor = new Date(); editingId = null; if (view === 'search') view = 'day'; render(); };
		return { dispose() { clearInterval(reminderTimer); clearInterval(nowTimer); closeEditor(); api.scheduleReminders([]); panel.close(); btn.remove(); panel.card.remove(); } };
	}
};
