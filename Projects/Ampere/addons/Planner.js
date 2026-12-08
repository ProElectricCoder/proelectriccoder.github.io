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
.pl-chip { display: block; margin-top: 3px; padding: 2px 4px; border-radius: 5px; background: rgba(91,140,255,0.28); font-size: 0.66rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pl-chip.done { text-decoration: line-through; opacity: 0.5; }
.pl-month { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
.pl-dow { text-align: center; font-size: 0.68rem; opacity: 0.6; padding-bottom: 2px; }
.pl-cell { min-height: 46px; padding: 3px; border-radius: 7px; background: rgba(255,255,255,0.05); cursor: pointer; font-size: 0.72rem; }
.pl-cell.other { opacity: 0.35; }
.pl-cell .n { display: block; }
.pl-dots { display: flex; gap: 2px; flex-wrap: wrap; margin-top: 3px; }
.pl-dot { width: 6px; height: 6px; border-radius: 50%; background: #5b8cff; }
html[data-theme="light"] .pl-btn, html[data-theme="light"] .pl-view, html[data-theme="light"] .pl-input, html[data-theme="light"] .pl-item, html[data-theme="light"] .pl-col, html[data-theme="light"] .pl-cell { background: rgba(0,0,0,0.05); border-color: rgba(0,0,0,0.18); }
html[data-theme="light"] .pl-view.active { background: rgba(0,90,255,0.2); }
html[data-theme="light"] .pl-btn.primary { background: rgba(0,90,255,0.75); color: #fff; }
html[data-theme="light"] .pl-chip { background: rgba(0,90,255,0.18); }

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
		let view = ['day', 'week', 'month'].includes(storage.get('view', 'day')) ? storage.get('view', 'day') : 'day';
		let cursor = new Date();   // the day being looked at
		let editingId = null;
		let searchText = '';

		const getItems = () => (storage.get('items', []) || []).filter((i) => i && typeof i.id === 'string' && validKey(i.date) && typeof i.text === 'string').slice(0, MAX_ITEMS);
		const saveItems = (v) => storage.set('items', v);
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

		function go(n) { cursor = view === 'month' ? new Date(cursor.getFullYear(), cursor.getMonth() + n, 1) : addDays(cursor, view === 'week' ? 7 * n : n); render(); }
		const weekStart = (d) => addDays(d, -d.getDay());

		function titleText() {
			if (view === 'day') return `${DAY_NAMES[cursor.getDay()]}, ${cursor.getDate()} ${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`;
			if (view === 'week') { const s = weekStart(cursor), e = addDays(s, 6); return `${s.getDate()} ${MONTH_NAMES[s.getMonth()].slice(0, 3)} – ${e.getDate()} ${MONTH_NAMES[e.getMonth()].slice(0, 3)} ${e.getFullYear()}`; }
			return `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`;
		}

		function render() {
			const card = panel.card;
			card.replaceChildren();
			const close = el('button', 'news-card-close', '×'); close.setAttribute('aria-label', 'Close planner'); close.onclick = panel.close;
			const views = el('div', 'pl-views');
			for (const [id, label] of [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['search', 'Search']]) {
				const b = el('button', 'pl-view' + (view === id ? ' active' : ''), label);
				b.onclick = () => { editingId = null; view = id; if (id !== 'search') storage.set('view', id); render(); };
				views.appendChild(b);
			}
			card.append(close, views);
			if (view === 'search') { renderSearch(); return; }
			const head = el('div', 'pl-head');
			const prev = el('button', 'pl-btn', '‹'); prev.setAttribute('aria-label', 'Previous'); prev.onclick = () => go(-1);
			const next = el('button', 'pl-btn', '›'); next.setAttribute('aria-label', 'Next'); next.onclick = () => go(1);
			const today = el('button', 'pl-btn', 'Today'); today.onclick = () => { cursor = new Date(); render(); };
			head.append(prev, el('div', 'pl-title', titleText()), next, today);
			card.appendChild(head);
			if (view === 'day') renderDay(); else if (view === 'week') renderWeek(); else renderMonth();
			if (storage.get('notifyPage', true) !== false || storage.get('notifyBrowser', false) === true) card.appendChild(el('div', 'pl-hint', 'Reminders appear while an Ampere tab is open.'));
		}

		function openDay(d) { cursor = d; view = 'day'; storage.set('view', 'day'); render(); }

		// One form for adding and editing. `item` is null when adding.
		function buildForm(item, day, onSaved) {
			const form = el('div', 'pl-form' + (item ? ' pl-editing' : ''));
			const time = el('input', 'pl-input'); time.type = 'time'; time.setAttribute('aria-label', 'From'); time.value = item?.time || '';
			const endTime = el('input', 'pl-input'); endTime.type = 'time'; endTime.setAttribute('aria-label', 'To'); endTime.value = item?.endTime || '';
			const text = el('input', 'pl-input text'); text.placeholder = 'Add to this day…'; text.maxLength = MAX_TEXT; text.value = item?.text || '';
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
			if (item) form.append(date);
			form.append(rep, remind, color, save);
			if (item) { const cancel = el('button', 'pl-btn', 'Cancel'); cancel.onclick = () => { editingId = null; render(); }; form.append(cancel); }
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

		function renderWeek() {
			const grid = el('div', 'pl-week');
			const start = weekStart(cursor), todayKey = key(new Date());
			for (let n = 0; n < 7; n++) {
				const d = addDays(start, n), k = key(d);
				const col = el('div', 'pl-col' + (k === todayKey ? ' today' : ''));
				col.append(el('h4', null, `${DAY_NAMES[d.getDay()]} ${d.getDate()}`));
				const items = itemsOn(k);
				for (const i of items.slice(0, 6)) {
					const chip = el('span', 'pl-chip' + (isDone(i, k) ? ' done' : ''), (i.time ? i.time + (i.endTime ? '–' + i.endTime : '') + ' ' : '') + i.text);
					if (colorOf(i)) chip.style.background = colorOf(i) + '66';
					if (!i.repeat || i.repeat === 'none') {   // drag a one-off item to another day
						chip.draggable = true; chip.title = 'Drag to another day';
						chip.ondragstart = (e) => { e.dataTransfer.setData('text/plain', i.id); e.dataTransfer.effectAllowed = 'move'; };
					}
					col.appendChild(chip);
				}
				if (items.length > 6) col.appendChild(el('span', 'pl-chip', `+${items.length - 6} more`));
				col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
				col.ondragleave = () => col.classList.remove('over');
				col.ondrop = (e) => {
					e.preventDefault(); col.classList.remove('over');
					const id = e.dataTransfer.getData('text/plain');
					const it = getItems().find((y) => y.id === id);
					if (it && (!it.repeat || it.repeat === 'none') && it.date !== k) { updateItem(id, { date: k }); render(); }
				};
				col.onclick = () => openDay(d);
				grid.appendChild(col);
			}
			panel.card.appendChild(grid);
		}

		function renderMonth() {
			const grid = el('div', 'pl-month');
			for (const n of DAY_NAMES) grid.appendChild(el('div', 'pl-dow', n));
			const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
			const start = addDays(first, -first.getDay()), todayKey = key(new Date());
			const all = getItems();
			for (let n = 0; n < 42; n++) {
				const d = addDays(start, n), k = key(d);
				if (n >= 35 && d.getMonth() !== cursor.getMonth()) break;
				const cell = el('div', 'pl-cell' + (d.getMonth() !== cursor.getMonth() ? ' other' : '') + (k === todayKey ? ' today' : ''));
				cell.appendChild(el('span', 'n', String(d.getDate())));
				const on = all.filter((i) => occursOn(i, k));
				if (on.length) {
					const dots = el('div', 'pl-dots');
					for (const i of on.slice(0, 6)) { const dot = el('span', 'pl-dot'); if (colorOf(i)) dot.style.background = colorOf(i); dots.appendChild(dot); }
					cell.appendChild(dots);
				}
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
		const NOTICE_MS = 15 * 60000;
		function remind(item, title) {
			const text = clockText(item) + (item.repeat && item.repeat !== 'none' ? ' · repeats ' + item.repeat : '');
			if (pageOn()) {
				api.notice({ title, text, kind: 'item-' + item.id, timeout: NOTICE_MS, buttons: [
					{ label: `Remind me again in ${again()} min`, primary: true, onClick: () => {
						const list = (storage.get('snoozes', []) || []).filter((x) => x && !(x.id === item.id && x.date === key(new Date())));
						list.push({ id: item.id, date: key(new Date()), due: Date.now() + again() * 60000 });
						storage.set('snoozes', list.slice(-100));
					} },
					{ label: 'Dismiss' }
				] });
			}
			if (browserOn()) api.browserNotify(title, text, { tag: 'item-' + item.id });
		}
		function checkReminders() {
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
		const leadRow = el('div', 'setting-row'); leadRow.append(el('span', 'setting-label', 'Remind me (min) before an item starts'), numInput('Minutes before an item starts', lead(), 0, 1440, (v) => storage.set('lead', v)));
		const againRow = el('div', 'setting-row'); againRow.append(el('span', 'setting-label', 'Remind me again in (min)'), numInput('Remind again minutes', again(), 1, 240, (v) => storage.set('again', v)));
		const q0 = quiet();
		const saveQuiet = (patch) => storage.set('quiet', { ...quiet(), ...patch });
		const timeIn = (label, v, k) => { const i = el('input', 'modal-input'); i.type = 'time'; i.value = v; i.setAttribute('aria-label', label); i.style.cssText = 'margin:0;padding:6px 8px;width:110px;box-sizing:border-box'; i.onchange = () => { if (timeToMin(i.value) !== null) saveQuiet({ [k]: i.value }); }; return i; };
		const quietTimes = el('div', 'setting-row'); quietTimes.append(el('span', 'setting-label', 'Quiet from / to'), timeIn('Quiet hours start', q0.from, 'from'), timeIn('Quiet hours end', q0.to, 'to'));
		api.settings.append(
			el('span', 'setting-hint', 'Plans are kept in this browser and included in Settings → Backup. Repeating items (daily, weekly, monthly) can be ticked off one day at a time. Items with a start time can remind you (each item can set its own reminder); reminders only appear while an Ampere new tab is open.'),
			toggleRow('Reminder card on the page', pageOn(), (c) => storage.set('notifyPage', c.checked)),
			toggleRow('Browser notification', browserOn(), async (c) => {
				if (!c.checked) { storage.set('notifyBrowser', false); alertStatus.textContent = ''; return; }
				const r = await api.requestBrowserNotifications();
				if (r === 'granted') { storage.set('notifyBrowser', true); alertStatus.textContent = 'Browser notifications are on.'; }
				else { c.checked = false; storage.set('notifyBrowser', false); alertStatus.textContent = r === 'unsupported' ? 'This browser does not support notifications.' : 'Notifications are blocked. Allow them for Ampere in Chrome settings, then try again.'; }
			}),
			alertStatus, leadRow, againRow,
			toggleRow('Quiet hours (no reminders)', q0.on, (c) => saveQuiet({ on: c.checked })), quietTimes);

		panel.onOpen = () => { cursor = new Date(); editingId = null; if (view === 'search') view = 'day'; render(); };
		return { dispose() { clearInterval(reminderTimer); panel.close(); btn.remove(); panel.card.remove(); } };
	}
};
