// Message-list niceties: day separators, a "jump to latest" button with a new-message count, and swipe-to-reply on a phone.
import { S } from './state.js';
import { el } from './utils.js';
import { iconSvg } from './icons.js';
import { getActiveSess } from './sessions.js';
import { findMsg, setCompose } from './msg-features.js';
import { dayLabel, dayKey } from './day-labels.js';

const NEAR = 160;   // px from the bottom that still counts as "reading the latest"
let jumpBtn = null, newCount = 0;

export const isNearBottom = c => !c || c.scrollHeight - c.scrollTop - c.clientHeight < NEAR;

// After a message is added: follow it when the reader is at the bottom (or wrote it), otherwise leave them where they are and count it
export function followOrBadge(c, wasNear, mine) {
	if (!c) return;
	if (wasNear || mine) { c.scrollTop = c.scrollHeight; setNew(0); }
	else { setNew(newCount + 1); }
}

function setNew(n) {
	newCount = n;
	if (!jumpBtn) return;
	const badge = jumpBtn.querySelector('.jb-n');
	badge.textContent = n > 99 ? '99+' : String(n); badge.style.display = n ? '' : 'none';
}

function updateJump(c) {
	if (!jumpBtn) return;
	const far = !isNearBottom(c);
	jumpBtn.classList.toggle('show', far);
	if (!far) setNew(0);
}

// ── Day separators ("Today", "Yesterday", "Mon 14 Dec") ─────────────────────────────────────────────
function daySeparators(c) {
	const place = nodes => {
		const sess = getActiveSess();
		const byId = new Map((sess?.messages || []).map(m => [m.id, m]));
		for (const n of nodes) {
			if (!(n instanceof HTMLElement) || !n.classList.contains('msg') || !n.dataset.msgId) continue;
			const m = byId.get(n.dataset.msgId);
			const day = dayKey(m ? m.timestamp : Date.now());
			n.dataset.day = day;
			let prev = n.previousElementSibling;
			while (prev && !prev.dataset.day) prev = prev.previousElementSibling;   // skip system lines, call cards, the typing row
			const prevDay = prev ? prev.dataset.day : null;
			if (prevDay !== day) {
				const sep = document.createElement('div'); sep.className = 'day-sep'; sep.dataset.day = day;
				sep.textContent = dayLabel(m ? m.timestamp : Date.now());
				c.insertBefore(sep, n);
			}
		}
	};
	// a separator with nothing after it, or another separator right after it, is left over from deleted messages
	const tidy = () => {
		for (const s of c.querySelectorAll('.day-sep')) {
			const nx = s.nextElementSibling;
			if (!nx || nx.classList.contains('day-sep')) s.remove();
		}
	};
	new MutationObserver(muts => { for (const mu of muts) place(mu.addedNodes); tidy(); }).observe(c, { childList: true });
}

// ── Swipe right on a message to reply ──────────────────────────────────────────────────────────────
function swipeToReply(c) {
	let row = null, bubble = null, x0 = 0, y0 = 0, dx = 0, locked = false, hint = null;
	const TRIGGER = 60, MAX = 84;
	const reset = () => {
		if (bubble) { bubble.style.transition = 'transform .18s'; bubble.style.transform = ''; const b = bubble; setTimeout(() => { b.style.transition = ''; }, 200); }
		hint?.remove(); hint = null; row = bubble = null; dx = 0; locked = false;
	};
	c.addEventListener('touchstart', e => {
		if (e.touches.length !== 1) return;
		const t = e.target;
		if (t.closest('a,button,input,textarea,audio,video,.voice-bar,.poll-opt,.lightbox')) return;
		const r = t.closest('.msg[data-msg-id]'); if (!r) return;
		row = r; bubble = r.querySelector('.msg-bubble'); if (!bubble) { row = null; return; }
		x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; locked = false;
	}, { passive: true });
	c.addEventListener('touchmove', e => {
		if (!row) return;
		const t = e.touches[0], mx = t.clientX - x0, my = t.clientY - y0;
		if (!locked) {
			if (Math.abs(my) > 12 && Math.abs(my) > Math.abs(mx)) { reset(); return; }   // it is a scroll
			if (mx > 10 && mx > Math.abs(my) * 1.5) { locked = true; }
			else return;
		}
		dx = Math.max(0, Math.min(mx, MAX));
		bubble.style.transform = `translateX(${dx}px)`;
		if (!hint) { hint = document.createElement('div'); hint.className = 'swipe-hint'; hint.innerHTML = iconSvg('reply', 1.2); row.appendChild(hint); }
		hint.classList.toggle('go', dx >= TRIGGER);
		hint.style.opacity = String(Math.min(1, dx / TRIGGER));
	}, { passive: true });
	const end = () => {
		if (row && locked && dx >= TRIGGER) {
			const sess = getActiveSess(), m = sess && findMsg(sess, row.dataset.msgId);
			if (sess && m && !m.deleted && (m.type === 'text' || m.type === 'file' || m.type === 'poll')) { try { navigator.vibrate?.(12); } catch {} setCompose(sess, 'reply', m); }
		}
		reset();
	};
	c.addEventListener('touchend', end, { passive: true });
	c.addEventListener('touchcancel', reset, { passive: true });
}

export function initChatExtras() {
	const c = el('messages'); if (!c) return;
	daySeparators(c);
	swipeToReply(c);
	const host = c.parentElement;
	if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
	jumpBtn = document.createElement('button');
	jumpBtn.type = 'button'; jumpBtn.className = 'jump-btn'; jumpBtn.title = 'Jump to latest'; jumpBtn.setAttribute('aria-label', 'Jump to latest message');
	jumpBtn.innerHTML = `${iconSvg('chevDown', 1.2)}<span class="jb-n" style="display:none"></span>`;
	jumpBtn.addEventListener('click', () => { c.scrollTo({ top: c.scrollHeight, behavior: 'smooth' }); setNew(0); });
	host.appendChild(jumpBtn);
	c.addEventListener('scroll', () => updateJump(c), { passive: true });
	// switching chats resets the counter
	new MutationObserver(() => { if (c.childElementCount === 0) setNew(0); }).observe(c, { childList: true });
}
