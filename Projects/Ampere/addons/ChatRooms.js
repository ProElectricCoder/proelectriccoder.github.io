// ChatRooms for Ampere: your ChatRooms chats right in the new tab. Text only: files and calls open the ChatRooms app.
// The connections live in a hidden page that Ampere keeps running (see the "chat" permission), so messages arrive even
// when no new tab is open. This file only draws the chats and passes what you type along.
const CSS = `
.cr-head { display: flex; align-items: center; gap: 8px; margin: 0 28px 10px 0; }
.cr-head svg { flex: none; }
.cr-title { font-weight: 600; font-size: 1.05rem; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-dot { width: 8px; height: 8px; border-radius: 50%; background: #9aa3ad; flex: none; }
.cr-dot.on { background: #22c55e; } .cr-dot.wait { background: #f59e0b; }
.cr-list { display: flex; flex-direction: column; gap: 4px; max-height: 340px; overflow-y: auto; }
.cr-room { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: 10px; cursor: pointer; background: rgba(255,255,255,0.07); border: 0; color: inherit; font: inherit; text-align: left; width: 100%; }
.cr-room:hover { background: rgba(255,255,255,0.14); }
html[data-theme="light"] .cr-room { background: rgba(0,0,0,0.05); } html[data-theme="light"] .cr-room:hover { background: rgba(0,0,0,0.1); }
.cr-room-main { flex: 1; min-width: 0; }
.cr-room-name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-room-last { font-size: 0.78rem; opacity: 0.65; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #06b6d4; color: #04222b; font-size: 0.72rem; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
.cr-msgs { display: flex; flex-direction: column; gap: 6px; height: 260px; overflow-y: auto; padding: 4px 2px; }
.cr-msg { max-width: 82%; padding: 7px 10px; border-radius: 12px; background: rgba(255,255,255,0.1); align-self: flex-start; word-break: break-word; white-space: pre-wrap; font-size: 0.9rem; }
.cr-msg.mine { align-self: flex-end; background: rgba(6,182,212,0.3); }
.cr-msg .who { display: block; font-size: 0.72rem; opacity: 0.7; margin-bottom: 2px; }
.cr-msg.sys { align-self: center; background: none; opacity: 0.65; font-size: 0.78rem; text-align: center; }
.cr-compose { display: flex; gap: 6px; margin-top: 8px; align-items: center; }
.cr-compose input { flex: 1; min-width: 0; margin: 0; padding: 9px 10px; }
.cr-ic { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 0; border-radius: 9px; background: rgba(255,255,255,0.12); color: inherit; cursor: pointer; flex: none; }
.cr-ic:hover { background: rgba(255,255,255,0.22); } .cr-ic.primary { background: rgba(6,182,212,0.6); }
html[data-theme="light"] .cr-ic { background: rgba(0,0,0,0.07); }
.cr-note { font-size: 0.78rem; opacity: 0.75; margin: 8px 0 0; min-height: 1em; }
.cr-btn { padding: 9px 14px; border: 0; border-radius: 10px; background: rgba(6,182,212,0.7); color: #fff; font: inherit; cursor: pointer; }
.cr-btn:hover { background: rgba(6,182,212,0.9); }
.cr-btn.plain { background: rgba(255,255,255,0.14); } html[data-theme="light"] .cr-btn.plain { background: rgba(0,0,0,0.08); color: inherit; }
.cr-badge-top { position: absolute; top: -4px; right: -4px; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 8px; background: #06b6d4; color: #04222b; font-size: 0.65rem; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.cr-badge-top[hidden] { display: none; }
`;

const NS = 'http' + '://www.w3.org/2000/svg';   // the SVG namespace (a name, not a website)
const svg = (size, kids, attrs = {}) => {
	const s = document.createElementNS(NS, 'svg');
	s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
	for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
	for (const [tag, a] of kids) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); s.appendChild(e); }
	return s;
};
// The ChatRooms logo (three joined dots) and a few small icons, all drawn as SVG
function drawLogo(size) {
	const s = svg(size, [], { viewBox: '0 0 128 128' });
	const g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'translate(0 -7.3) rotate(20 64 71.3)');
	const add = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); g.appendChild(e); };
	for (const [x1, y1, x2, y2] of [[64, 34, 34, 90], [64, 34, 94, 90], [34, 90, 94, 90]]) add('line', { x1, y1, x2, y2, stroke: '#0e7490', 'stroke-width': 6, 'stroke-linecap': 'round' });
	add('circle', { cx: 64, cy: 34, r: 13, fill: '#a5f3fc' }); add('circle', { cx: 34, cy: 90, r: 13, fill: '#22d3ee' }); add('circle', { cx: 94, cy: 90, r: 13, fill: '#06b6d4' });
	s.appendChild(g); return s;
}
const icon = (d, size = 18) => svg(size, [['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]], { viewBox: '0 0 24 24' });
const D = {
	send: 'M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z',
	clip: 'm21.4 11.1-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8',
	phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z',
	back: 'M15 18l-6-6 6-6'
};
// Button for the top bar: the logo outline (three dots joined by lines), a 24 x 24 path
const BTN_ICON = 'M12 5.5 5.5 17.5M12 5.5l6.5 12M5.5 17.5h13M14.4 5.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0ZM7.9 17.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0ZM20.9 17.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0Z';

export default {
	id: 'chatrooms',
	init(api) {
		const { el } = api, chat = api.chat;
		api.addStyle(CSS);
		const panel = api.createPanel('chatrooms', { width: 360 });
		const btn = api.addButton({ title: 'ChatRooms', icon: BTN_ICON, onClick: () => panel.toggle() });
		btn.style.position = 'relative';
		const topBadge = el('span', 'cr-badge-top'); topBadge.hidden = true; btn.appendChild(topBadge);

		let rooms = [], openId = null, msgs = [], detail = { enc: false, status: 'offline' }, note = '', status = { linked: false, enabled: false }, stopEvents = null;

		const unreadTotal = () => rooms.reduce((n, r) => n + (r.unread || 0), 0);
		function paintBadge() { const n = unreadTotal(); topBadge.hidden = !n; topBadge.textContent = n > 99 ? '99+' : String(n); }
		const dotClass = (s) => (s === 'connected' ? 'on' : s === 'connecting' ? 'wait' : '');
		const preview = (m) => (!m ? 'No messages yet' : m.deleted ? 'Message deleted' : m.enc ? 'Encrypted message' : (m.mine ? 'You: ' : '') + m.text);

		function head(title, back, state) {
			const h = el('div', 'cr-head');
			if (back) { const b = el('button', 'cr-ic'); b.setAttribute('aria-label', 'Back to chats'); b.appendChild(icon(D.back)); b.onclick = () => { openId = null; api.chat.setViewing(true, null); render(); }; h.appendChild(b); }
			else h.appendChild(drawLogo(26));
			const t = el('div', 'cr-title', title); h.appendChild(t);
			if (state) h.appendChild(el('span', 'cr-dot ' + dotClass(state)));
			return h;
		}
		const closeBtn = () => { const c = el('button', 'news-card-close', '×'); c.setAttribute('aria-label', 'Close'); c.onclick = panel.close; return c; };

		async function render() {
			const card = panel.card;
			card.replaceChildren(closeBtn());
			if (!chat) {
				card.append(head('ChatRooms'), el('p', 'wc-sub', 'Open a new tab to use ChatRooms. It is not available in this window.'));
				return;
			}
			status = await chat.status();
			if (!status.linked) {
				const b = el('button', 'cr-btn', 'Connect ChatRooms'); b.onclick = () => chat.openApp({ link: true });
				card.append(head('ChatRooms'), el('p', 'wc-sub', 'Read and answer your ChatRooms chats right here. Sign in to ChatRooms and press "Connect to Ampere" there.'), b,
					el('p', 'cr-note', 'Text messages only. Files and calls open in the ChatRooms app.'));
				return;
			}
			if (!status.enabled) {
				const b = el('button', 'cr-btn', 'Turn on ChatRooms'); b.onclick = async () => { await chat.enable(true); note = 'Starting…'; await refresh(); render(); };
				card.append(head('ChatRooms'), el('p', 'wc-sub', 'Linked as ' + (status.name || 'you') + '. ChatRooms stays connected in the background so messages arrive even when no new tab is open.'), b);
				return;
			}
			if (openId) return renderRoom(card);
			card.appendChild(head('ChatRooms'));
			const list = el('div', 'cr-list');
			if (!rooms.length) list.appendChild(el('p', 'wc-sub', note || 'No chats yet. Chats appear here after you open ChatRooms and connect it again.'));
			for (const r of rooms) {
				const row = el('button', 'cr-room');
				row.appendChild(el('span', 'cr-dot ' + dotClass(r.status)));
				const main = el('div', 'cr-room-main'); main.append(el('div', 'cr-room-name', r.name), el('div', 'cr-room-last', preview(r.last)));
				row.appendChild(main);
				if (r.unread) row.appendChild(el('span', 'cr-badge', String(r.unread)));
				row.onclick = () => openRoom(r.id);
				list.appendChild(row);
			}
			card.appendChild(list);
			const off = el('button', 'cr-btn plain', 'Turn off'); off.style.marginTop = '10px'; off.onclick = async () => { await chat.enable(false); rooms = []; render(); };
			card.appendChild(off);
		}

		function bubble(m) {
			const b = el('div', 'cr-msg' + (m.mine ? ' mine' : ''));
			const room = rooms.find((r) => r.id === openId);
			if (!m.mine && room && room.isGroup) b.appendChild(el('span', 'who', m.from));
			b.appendChild(document.createTextNode(m.deleted ? 'This message was deleted' : m.enc ? 'Encrypted message. Open it in the ChatRooms app.' : m.text + (m.edited ? ' (edited)' : '')));
			b.dataset.id = m.id;
			return b;
		}
		let msgBox = null, noteEl = null;
		function renderRoom(card) {
			const room = rooms.find((r) => r.id === openId); if (!room) { openId = null; return render(); }
			card.appendChild(head(room.name, true, detail.status));
			msgBox = el('div', 'cr-msgs');
			if (!msgs.length) msgBox.appendChild(el('div', 'cr-msg sys', 'No messages yet'));
			for (const m of msgs) msgBox.appendChild(bubble(m));
			card.appendChild(msgBox); msgBox.scrollTop = msgBox.scrollHeight;
			const form = el('form', 'cr-compose');
			const att = el('button', 'cr-ic'); att.type = 'button'; att.title = 'Send a file in the ChatRooms app'; att.setAttribute('aria-label', 'Send a file in the ChatRooms app'); att.appendChild(icon(D.clip));
			const call = el('button', 'cr-ic'); call.type = 'button'; call.title = 'Call in the ChatRooms app'; call.setAttribute('aria-label', 'Call in the ChatRooms app'); call.appendChild(icon(D.phone));
			const input = el('input', 'modal-input'); input.placeholder = detail.enc ? 'Encrypted chat: write in the ChatRooms app' : 'Message'; input.maxLength = 4000; input.disabled = detail.enc; input.setAttribute('aria-label', 'Message');
			const go = el('button', 'cr-ic primary'); go.type = 'submit'; go.setAttribute('aria-label', 'Send'); go.appendChild(icon(D.send));
			form.append(att, call, input, go);
			noteEl = el('p', 'cr-note', note);
			const openAppNote = (what) => { noteEl.textContent = what + ' work in the ChatRooms app. Opening it for you.'; chat.openApp(); };
			att.onclick = () => openAppNote('Files'); call.onclick = () => openAppNote('Calls');
			form.onsubmit = async (e) => {
				e.preventDefault();
				const t = input.value.trim(); if (!t) return;
				input.value = ''; go.disabled = true;
				const r = await chat.send(openId, t);
				go.disabled = false;
				if (r && r.ok) { msgs.push(r.msg); const empty = msgBox.querySelector('.cr-msg.sys'); if (empty) empty.remove(); msgBox.appendChild(bubble(r.msg)); msgBox.scrollTop = msgBox.scrollHeight; noteEl.textContent = ''; }
				else { input.value = t; noteEl.textContent = (r && r.error) || 'Could not send'; }
				input.focus();
			};
			card.append(form, noteEl);
			setTimeout(() => input.focus(), 0);
		}

		async function openRoom(id) {
			openId = id; note = '';
			const h = await chat.history(id); msgs = h.msgs || []; detail = { enc: !!h.enc, status: h.status || 'offline' };
			await chat.open(id); await chat.setViewing(true, id);
			const r = rooms.find((x) => x.id === id); if (r) r.unread = 0;
			paintBadge(); render();
			if (detail.status === 'offline') chat.reconnect(id);
		}

		async function refresh() {
			if (!chat) return;
			const st = await chat.state(); rooms = st.rooms || []; paintBadge();
		}

		function onEvent(ev) {
			if (ev.event === 'rooms') { rooms = ev.rooms || []; paintBadge(); if (!panel.card.hidden && !openId) render(); return; }
			const r = rooms.find((x) => x.id === ev.room);
			if (ev.event === 'status') {
				if (r) r.status = ev.status;
				if (openId === ev.room) { detail.status = ev.status; if (!panel.card.hidden) render(); } else if (!panel.card.hidden && !openId) render();
			} else if (ev.event === 'message') {
				if (r) { r.last = ev.msg; r.unread = ev.unread; }
				if (ev.msg.enc && openId === ev.room && !detail.enc) { detail.enc = true; msgs.push(ev.msg); if (!panel.card.hidden) render(); paintBadge(); return; }
				if (openId === ev.room && msgBox && !panel.card.hidden) { msgs.push(ev.msg); const e0 = msgBox.querySelector('.cr-msg.sys'); if (e0) e0.remove(); const stick = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 40; msgBox.appendChild(bubble(ev.msg)); if (stick) msgBox.scrollTop = msgBox.scrollHeight; }
				else if (!panel.card.hidden && !openId) render();
				paintBadge();
			} else if (ev.event === 'update') {
				if (openId === ev.room) { const i = msgs.findIndex((m) => m.id === ev.msg.id); if (i >= 0) msgs[i] = ev.msg; if (!panel.card.hidden) render(); }
			} else if (ev.event === 'needs-app') {
				if (openId === ev.room && noteEl) noteEl.textContent = (ev.what === 'call' ? 'A call started' : 'A file was sent') + (ev.from ? ' by ' + ev.from : '') + '. Open the ChatRooms app for it.';
			} else if (ev.event === 'auth') {
				note = 'Your ChatRooms sign-in expired. Connect ChatRooms again.'; render();
			}
		}

		// "Viewing" means the card is open on a visible, focused tab. While it is, ChatRooms holds back notifications for you.
		let wasViewing = false;
		function viewTick() {
			if (!chat) return;
			const now = !panel.card.hidden && document.visibilityState === 'visible' && document.hasFocus() && status.enabled;
			if (now || wasViewing) { chat.setViewing(now, now ? openId : null); }
			wasViewing = now;
		}
		panel.onOpen = async () => { await refresh(); await render(); viewTick(); };
		if (chat) {
			chat.status().then((s) => { status = s; if (s.enabled) { refresh(); } });
			stopEvents = chat.onEvent(onEvent);
			window.addEventListener('focus', viewTick); window.addEventListener('blur', viewTick);
			document.addEventListener('visibilitychange', viewTick);
			window.addEventListener('pagehide', () => { try { chat.setViewing(false, null); } catch { /* closing */ } });
		}
		let timer = 0;
		timer = setInterval(viewTick, 10000);
		// Settings block
		const box = api.settings;
		box.appendChild(el('span', 'setting-hint', chat ? 'Open the ChatRooms button in the top bar. Connect it once from the ChatRooms app (Settings).' : 'ChatRooms needs the installed Ampere extension.'));
		return { dispose() { clearInterval(timer); if (stopEvents) stopEvents(); if (chat) chat.setViewing(false, null); panel.close(); btn.remove(); panel.card.remove(); } };
	}
};
