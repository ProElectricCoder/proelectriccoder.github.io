// ── In-room chat (Online mode only) ──────────────────────────────────
// Transport protocol: a guest sends {type:'CHAT_MESSAGE', text} to the
// host; the host attaches the sender's name and broadcasts
// {type:'CHAT_BROADCAST', sender, text, system} to everyone, including
// itself locally (a host has no peer connection to itself to loop
// through). modules/lobby.js and modules/guest-client.js wire the actual
// message routing into addMessage() below.
import { S } from './state.js';
import * as Net from './net.js';
import { escapeHtml } from './render.js';
import { screen, maskProfanity } from './filter.js';

const MAX_LEN = 500;
let unread = 0;
let isOpen = false;

export function addMessage(sender, text, isSystem = false) {
	const box = document.getElementById('chatMessages'); if (!box) return;
	const row = document.createElement('div');
	row.className = isSystem ? 'chat-msg system' : 'chat-msg';
	row.innerHTML = isSystem
		? `<span class="chat-system-text">${escapeHtml(text)}</span>`
		: `<span class="chat-sender">${escapeHtml(sender)}</span><span class="chat-text">${escapeHtml(maskProfanity(text))}</span>`;
	box.appendChild(row);
	box.scrollTop = box.scrollHeight;
	if (!isOpen) { unread++; updateBadge(); }
}

function updateBadge() {
	const b = document.getElementById('chatBadge'); if (!b) return;
	b.textContent = unread > 9 ? '9+' : String(unread);
	b.classList.toggle('hidden', unread === 0);
}

export function setVisible(visible) {
	document.getElementById('chatWidget')?.classList.toggle('hidden', !visible);
	if (!visible) { isOpen = false; document.getElementById('chatPanel')?.classList.remove('open'); }
}

export function toggleChat() {
	isOpen = !isOpen;
	document.getElementById('chatPanel')?.classList.toggle('open', isOpen);
	if (isOpen) { unread = 0; updateBadge(); document.getElementById('chatInput')?.focus(); }
}

export function clearMessages() {
	const box = document.getElementById('chatMessages'); if (box) box.innerHTML = '';
	unread = 0; updateBadge();
}

// Host side: every message, the host's own included, is screened before anyone sees it.
// The queue keeps messages in the order they were sent even when one check is slower.
let queue = Promise.resolve();
export function relay(sender, text, onBlocked) {
	queue = queue.then(async () => {
		const res = await screen(text);
		if (!res.ok) { onBlocked(); return; }
		Net.broadcast({ type: 'CHAT_BROADCAST', sender, text: res.text, system: false });
		addMessage(sender, res.text);
	}).catch(e => console.warn('[chat]', e));
}
export const BLOCKED_NOTICE = 'Your message was not sent. Keep the chat friendly.';

// Called when the LOCAL user (host or guest) submits the chat input.
export function sendChatMessage(rawText) {
	const text = (rawText || '').trim().slice(0, MAX_LEN);
	if (!text) return;
	if (S.mode === 'host') {
		const name = S.players[S.localSeatIdx]?.name || 'Host';
		relay(name, text, () => addMessage('System', BLOCKED_NOTICE, true));
	} else if (S.mode === 'guest') {
		Net.sendToHost({ type: 'CHAT_MESSAGE', text });
	}
	const input = document.getElementById('chatInput');
	if (input) input.value = '';
}
