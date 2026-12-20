// Forward a text message to one or more other chats
import { S } from './state.js';
import { Crypt } from './crypto.js';
import { escH, toast } from './utils.js';
import { iconSvg } from './icons.js';
import { forwardText } from './msg-features.js';
import { displayName, previewText } from './chat-list-logic.js';

let overlay = null;
export function closeForward() { overlay?.remove(); overlay = null; }

export function openForward(m) {
	if (!m || m.type !== 'text' || m.deleted) return;
	if (m.enc && !(S.encEnabled && Crypt.key)) { toast('Turn on encryption in Settings to forward this message'); return; }
	closeForward();
	const picked = new Set();
	overlay = document.createElement('div'); overlay.className = 'modal-overlay open';
	overlay.innerHTML = `<div class="modal-box fw-box" role="dialog" aria-label="Forward message">
		<div class="modal-head"><span class="modal-title">Forward to…</span><button class="panel-close" type="button" data-fw-close title="Close">${iconSvg('x', 1)}</button></div>
		<div class="fw-quote">${escH(m.content.length > 140 ? m.content.slice(0, 140) + '…' : m.content)}</div>
		<input class="search-input fw-search" type="search" placeholder="Search chats" aria-label="Search chats" autocomplete="off">
		<div class="fw-list"></div>
		<button class="fw-send" type="button" disabled>Send</button></div>`;
	const list = overlay.querySelector('.fw-list'), send = overlay.querySelector('.fw-send'), q = overlay.querySelector('.fw-search');
	const paint = () => {
		const needle = q.value.trim().toLowerCase();
		const rows = [...S.sessions.values()].filter(s => !needle || displayName(s).toLowerCase().includes(needle))
			.sort((a, b) => (b.connected ? 1 : 0) - (a.connected ? 1 : 0) || (b.lastActivity || 0) - (a.lastActivity || 0));
		list.innerHTML = rows.length ? rows.map(s => `<label class="fw-row${s.connected ? '' : ' off'}"><input type="checkbox" data-id="${escH(s.id)}"${picked.has(s.id) ? ' checked' : ''}${s.connected ? '' : ' disabled'}>
			<span class="fw-name">${escH(displayName(s))}</span><span class="fw-sub">${s.connected ? escH(previewText(s)) : 'Not connected'}</span></label>`).join('')
			: '<div class="fw-empty">No chats found.</div>';
		send.disabled = !picked.size; send.textContent = picked.size ? `Send to ${picked.size} chat${picked.size > 1 ? 's' : ''}` : 'Send';
	};
	overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('[data-fw-close]')) closeForward(); });
	list.addEventListener('change', e => { const id = e.target.dataset.id; if (!id) return; e.target.checked ? picked.add(id) : picked.delete(id); paint(); });
	q.addEventListener('input', paint);
	send.addEventListener('click', async () => {
		send.disabled = true;
		let ok = 0;
		for (const id of picked) { const s = S.sessions.get(id); try { if (s && await forwardText(s, '\u21AA ' + m.content)) ok++; } catch {} }
		closeForward();
		toast(ok === picked.size ? `Forwarded to ${ok} chat${ok === 1 ? '' : 's'}` : `Forwarded to ${ok} of ${picked.size} chats`);
	});
	document.body.appendChild(overlay); paint(); q.focus();
}
