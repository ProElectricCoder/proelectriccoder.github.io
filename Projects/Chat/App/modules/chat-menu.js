// Per-chat actions from the chats list: right-click on a computer, long-press on a phone.
// Pin (up to 3), mute, archive, mark read/unread, delete.
import { S } from './state.js';
import { DB } from './db.js';
import { el, toast, escH } from './utils.js';
import { iconSvg } from './icons.js';
import { renderChatList } from './chat-render.js';
import { deleteSess } from './sessions.js';
import { toggleMute } from './notify.js';
import { MAX_PINNED, pinnedCount, isUnread, displayName } from './chat-list-logic.js';

let menu = null, pressTimer = 0, pressXY = null, swallowClickUntil = 0;

const save = sess => { DB.saveSession(sess); renderChatList(); };

export function togglePin(sess) {
	if (!sess.pinned && pinnedCount(S.sessions.values()) >= MAX_PINNED) { toast(`You can pin up to ${MAX_PINNED} chats`); return; }
	sess.pinned = !sess.pinned; save(sess);
}
export function toggleArchive(sess) {
	sess.archived = !sess.archived;
	if (sess.archived) sess.pinned = false;   // an archived chat cannot stay pinned
	save(sess); toast(sess.archived ? 'Chat archived' : 'Chat moved back to your chats');
}
export function toggleUnread(sess) {
	if (isUnread(sess)) { sess.unread = 0; sess.markedUnread = false; } else sess.markedUnread = true;
	save(sess);
}

export function closeChatMenu() { if (menu) { menu.remove(); menu = null; } }

export function openChatMenu(sessId, x, y) {
	const sess = S.sessions.get(sessId); if (!sess) return;
	closeChatMenu();
	const items = [
		[sess.pinned ? 'Unpin chat' : 'Pin chat', 'pin', () => togglePin(sess)],
		[sess.muted ? 'Unmute' : 'Mute', sess.muted ? 'bell' : 'bellOff', () => { toggleMute(sess); }],
		[sess.archived ? 'Unarchive' : 'Archive', 'archiveBox', () => toggleArchive(sess)],
		[isUnread(sess) ? 'Mark as read' : 'Mark as unread', 'mail', () => toggleUnread(sess)],
		['Delete chat', 'trash', () => { if (confirm(`Delete "${displayName(sess)}" and its messages on this device?`)) deleteSess(sess.id); }, true],
	];
	menu = document.createElement('div'); menu.className = 'cm-menu'; menu.setAttribute('role', 'menu');
	menu.innerHTML = `<div class="cm-title">${escH(displayName(sess))}</div>` + items.map(([label, icon, , danger], i) =>
		`<button role="menuitem" class="cm-item${danger ? ' danger' : ''}" data-i="${i}">${iconSvg(icon, 1.05)}<span>${label}</span></button>`).join('');
	document.body.appendChild(menu);
	// keep it on screen
	const r = menu.getBoundingClientRect();
	menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
	menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
	menu.addEventListener('click', e => {
		const b = e.target.closest('.cm-item'); if (!b) return;
		const run = items[+b.dataset.i][2]; closeChatMenu(); run();
	});
}

export function initChatMenu() {
	const list = el('chatList'); if (!list) return;
	const idOf = t => t.closest?.('.chat-item')?.dataset.sess || null;
	list.addEventListener('contextmenu', e => { const id = idOf(e.target); if (!id) return; e.preventDefault(); openChatMenu(id, e.clientX, e.clientY); });
	// long-press (touch): ~0.45 s without moving
	list.addEventListener('touchstart', e => {
		const id = idOf(e.target); if (!id || e.touches.length !== 1) return;
		const t = e.touches[0]; pressXY = [t.clientX, t.clientY];
		clearTimeout(pressTimer);
		pressTimer = setTimeout(() => { swallowClickUntil = Date.now() + 700; try { navigator.vibrate?.(15); } catch {} openChatMenu(id, pressXY[0], pressXY[1]); }, 450);
	}, { passive: true });
	const cancel = () => clearTimeout(pressTimer);
	list.addEventListener('touchend', cancel, { passive: true });
	list.addEventListener('touchcancel', cancel, { passive: true });
	list.addEventListener('touchmove', e => { const t = e.touches[0]; if (pressXY && Math.hypot(t.clientX - pressXY[0], t.clientY - pressXY[1]) > 10) cancel(); }, { passive: true });
	// the finger lifting after a long-press must not also open the chat
	list.addEventListener('click', e => { if (Date.now() < swallowClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
	document.addEventListener('pointerdown', e => { if (menu && !menu.contains(e.target)) closeChatMenu(); }, true);
	document.addEventListener('keydown', e => { if (e.key === 'Escape') closeChatMenu(); });
	addEventListener('resize', closeChatMenu);
	el('chatList')?.addEventListener('scroll', closeChatMenu, { passive: true });
}
