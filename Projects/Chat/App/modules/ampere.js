// ── Ampere (Chrome new-tab extension) ───────────────────────────────────────────────────────────
// "Connect to Ampere" hands this account's sign-in and room list to the ChatRooms add-on, which then keeps the chats
// open in the new tab. The extension's content script (chatbridge.js) is the only thing that hears this message.
// Also here: a one-time hint for people who chat for a while without the extension.
import { S } from './state.js';
import { FB_CFG } from './constants.js';
import { el, toast } from './utils.js';

const IN = 'chatrooms-ampere', OUT = 'chatrooms-ampere-ext';
const AMPERE_PAGE = '/Projects/Ampere/add-ons/#chatrooms';
export const amp = { present: false, linked: false, enabled: false, version: '' };
let lastSent = '';

const post = (op, extra = {}) => window.postMessage({ ch: IN, op, ...extra }, location.origin);

function buildAccount() {
	const u = S.user; if (!u || !u.refreshToken) return null;
	const rooms = [...S.sessions.values()].filter(s => s.roomId && (s.type === 'cfws' || s.type === 'firebase')).map(s => ({
		id: s.id, roomId: s.roomId, type: s.type, name: s.isGroup ? (s.groupName || s.name) : s.name, isGroup: !!s.isGroup,
		wsUrl: s.type === 'cfws' ? s.wsUrl || '' : '',
		members: s.isGroup ? Object.keys(s.membersData || {}) : []
	}));
	return { uid: u.uid, name: S.displayName, avatar: S.avatarUrl || '', aid: S.chatId || '', refreshToken: u.refreshToken, apiKey: FB_CFG.apiKey, projectId: FB_CFG.projectId, rooms };
}

// quiet: no message. enable: also switch the ChatRooms add-on on (only when the person asked to connect, never for the background refresh)
export function connectAmpere(quiet, enable) {
	const account = buildAccount();
	if (!account) { if (!quiet) toast('Sign in first'); return false; }
	lastSent = JSON.stringify(account.rooms);
	post('link', { account, enable: !!enable });
	if (enable) setTimeout(() => { if (amp.linked || linkBox) connectAmpere(true); }, 6000);   // the chat list may still be loading: send it again once it is
	return true;
}
export function disconnectAmpere() { post('unlink'); lastSent = ''; }

export function paintAmpere() {
	const box = el('spAmpereArea'); if (!box) return;
	const btn = (label, fn, cls = 'btn-p') => { const b = document.createElement('button'); b.className = 'btn ' + cls + ' btn-full'; b.textContent = label; b.onclick = fn; return b; };
	box.replaceChildren();
	const hint = document.createElement('div'); hint.style.cssText = 'font-size:.65rem;color:var(--faint);margin-bottom:8px'; box.appendChild(hint);
	if (!amp.present) {
		hint.textContent = 'Ampere is a Chrome new-tab extension. With its ChatRooms add-on your chats live in every new tab, even when this page is closed.';
		const a = document.createElement('a'); a.className = 'btn btn-s btn-full'; a.href = AMPERE_PAGE; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Ampere'; box.appendChild(a);
	} else if (!amp.linked) {
		hint.textContent = 'Ampere is installed. Connect to read and answer your chats from the new tab (text only; files and calls stay here).';
		box.appendChild(btn('Connect to Ampere', () => { if (connectAmpere(false, true)) toast('Connecting…'); }));
	} else {
		hint.textContent = amp.enabled ? 'Connected. The ChatRooms add-on is on: press its button in a new tab.' : 'Connected. Turn on the ChatRooms add-on from its button in a new tab.';
		box.append(btn('Update chat list', () => { connectAmpere(); toast('Updated'); }, 'btn-s'), btn('Disconnect', disconnectAmpere, 'btn-d'));
	}
}

// ── The window the add-on opens (ChatRooms with ?link=ampere): steps to connect, or just the button when signed in ──
let linkBox = null, linkTimer = 0, linkDone = false, wantLink = false;
const NS = 'http' + '://www.w3.org/2000/svg';
const checkSvg = () => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', 14); s.setAttribute('height', 14); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2.4'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'm5 13 4 4L19 7'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); s.appendChild(p); return s; };
function closeLink() { clearInterval(linkTimer); linkTimer = 0; if (linkBox) { linkBox.remove(); linkBox = null; } try { history.replaceState(null, '', location.pathname); } catch { /* ok */ } }
function paintLink() {
	if (!linkBox) return;
	const body = linkBox.querySelector('.modal-body'); body.replaceChildren();
	const signed = !!S.user;
	const stepsOf = !amp.present ? [['Install Ampere', 'cur'], ['Sign in to ChatRooms', ''], ['Press Connect', '']]
		: [['Sign in to ChatRooms', signed ? 'done' : 'cur'], ['Press Connect', linkDone ? 'done' : signed ? 'cur' : ''], ['The add-on turns on by itself', linkDone ? 'done' : '']];
	const list = document.createElement('div'); list.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:18px';
	stepsOf.forEach(([text, st], i) => {
		const row = document.createElement('div'); row.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:.84rem;color:' + (st === 'cur' ? 'var(--text)' : st === 'done' ? 'var(--dim)' : 'var(--faint)');
		const n = document.createElement('span'); n.style.cssText = 'width:22px;height:22px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-family:JetBrains Mono,monospace;font-size:.65rem;border:1px solid ' + (st === 'cur' ? 'var(--tp,#0ff)' : st === 'done' ? 'var(--ta,#0f9)' : 'rgba(255,255,255,.15)') + ';color:' + (st === 'done' ? 'var(--ta,#0f9)' : 'inherit');
		if (st === 'done') n.appendChild(checkSvg()); else n.textContent = String(i + 1);
		row.append(n, document.createTextNode(text)); list.appendChild(row);
	});
	body.appendChild(list);
	const big = (label, fn, cls = 'btn-p') => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls + ' btn-full'; b.textContent = label; b.onclick = fn; b.style.marginTop = '8px'; return b; };
	const msg = (t) => { const d = document.createElement('div'); d.style.cssText = 'font-size:.74rem;color:var(--dim);line-height:1.5;margin-bottom:6px'; d.textContent = t; return d; };
	if (!amp.present) {
		body.appendChild(msg('ChatRooms can not see the Ampere extension in this browser. Install it and open this page again from its ChatRooms add-on.'));
		const a = document.createElement('a'); a.className = 'btn btn-p btn-full'; a.href = AMPERE_PAGE; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Ampere'; body.appendChild(a);
	} else if (linkDone) {
		body.appendChild(msg('Connected. The ChatRooms add-on is on. Open a new tab and press its button to see your chats.'));
		body.appendChild(big('Done', closeLink));
	} else if (!signed) {
		body.appendChild(msg('Sign in first, then this window offers the Connect button.'));
		for (const [label, fn] of [['Sign in with Google', 'signInGoogle'], ['Sign in with GitHub', 'signInGitHub']]) body.appendChild(big(label, () => { try { window.App[fn](); } catch { toast('Sign in from the menu, then come back here'); } }, 'btn-s'));
	} else {
		body.appendChild(msg('Signed in as ' + (S.displayName || 'you') + '. This shares your chat list with Ampere on this computer and turns the ChatRooms add-on on.'));
		body.appendChild(big('Connect to Ampere', () => { if (connectAmpere(false, true)) { const b = body.querySelector('.btn-p'); if (b) { b.disabled = true; b.textContent = 'Connecting…'; } } }));
		body.appendChild(big('Not now', closeLink, 'btn-s'));
	}
}
function showLinkModal() {
	if (linkBox) return; linkDone = false;
	const o = document.createElement('div'); o.className = 'modal-overlay open'; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Connect to Ampere');
	o.innerHTML = '<div class="modal-box"><div class="modal-head"><span class="modal-title">Connect to Ampere</span><button class="panel-close" type="button" data-x aria-label="Close">&times;</button></div><div class="modal-body"></div></div>';
	o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-x]')) closeLink(); });
	document.body.appendChild(o); linkBox = o; paintLink();
	let was = !!S.user;
	linkTimer = setInterval(() => { if (!!S.user !== was) { was = !!S.user; paintLink(); } }, 500);   // sign-in finished: show the Connect button
}

// ── "Have ChatRooms right in your new tab" ───────────────────────────────────────────────────────
// Only after more than 5 minutes of chatting in this visit, only now and then (not again for 2 weeks), never without Chrome on a computer.
const PROMO_KEY = 'pec_promo_next';
function promoPossible() {
	try {
		if (amp.present || /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent) || !/Chrome\//.test(navigator.userAgent)) return false;
		return Date.now() >= +(localStorage.getItem(PROMO_KEY) || 0);
	} catch { return false; }
}
function showPromo() {
	const NS = 'http://www.w3.org/2000/svg';
	const card = document.createElement('div');
	card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'ChatRooms in Ampere');
	card.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:900;max-width:300px;display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border-radius:14px;background:var(--surface,#0b1a24);border:1px solid var(--tbh,rgba(34,211,238,.35));box-shadow:0 8px 30px rgba(0,0,0,.45);color:var(--text,#e6f7fb)';
	const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 128 128'); s.setAttribute('width', 34); s.setAttribute('height', 34); s.setAttribute('aria-hidden', 'true'); s.style.flex = 'none';
	const g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'translate(0 -7.3) rotate(20 64 71.3)');
	const add = (tag, a) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); g.appendChild(e); };
	for (const [x1, y1, x2, y2] of [[64, 34, 34, 90], [64, 34, 94, 90], [34, 90, 94, 90]]) add('line', { x1, y1, x2, y2, stroke: '#0e7490', 'stroke-width': 6, 'stroke-linecap': 'round' });
	add('circle', { cx: 64, cy: 34, r: 13, fill: '#a5f3fc' }); add('circle', { cx: 34, cy: 90, r: 13, fill: '#22d3ee' }); add('circle', { cx: 94, cy: 90, r: 13, fill: '#06b6d4' });
	s.appendChild(g);
	const body = document.createElement('div'); body.style.cssText = 'display:flex;flex-direction:column;gap:8px;font-size:.82rem;line-height:1.4';
	const t = document.createElement('div'); t.style.fontWeight = '700'; t.textContent = 'Have ChatRooms right in your new tab';
	const d = document.createElement('div'); d.style.cssText = 'color:var(--dim,#9db4bd);font-size:.74rem'; d.textContent = 'The Ampere extension adds your chats to every new tab.';
	const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px';
	const go = document.createElement('a'); go.className = 'btn btn-p'; go.href = AMPERE_PAGE; go.target = '_blank'; go.rel = 'noopener'; go.textContent = 'See how';
	const no = document.createElement('button'); no.className = 'btn btn-s'; no.textContent = 'Not now';
	const close = (days) => { try { localStorage.setItem(PROMO_KEY, String(Date.now() + days * 864e5)); } catch { /* storage blocked */ } card.remove(); };
	go.onclick = () => close(60); no.onclick = () => close(30);
	row.append(go, no); body.append(t, d, row); card.append(s, body);
	document.body.appendChild(card);
	try { localStorage.setItem(PROMO_KEY, String(Date.now() + 14 * 864e5)); } catch { /* storage blocked */ }
}

let chatSecs = 0, promoShown = false;
function promoTick() {
	if (promoShown) return;
	const active = !document.hidden && document.hasFocus() && [...S.sessions.values()].some(s => s.connected && s.id === S.activeId);
	if (active) chatSecs += 15;
	// random: about one visit in two that passes 5 minutes
	if (chatSecs > 300 && promoPossible()) { promoShown = true; if (Math.random() < 0.5) showPromo(); }
}

export function initAmpere() {
	window.addEventListener('message', e => {
		if (e.source !== window || e.origin !== location.origin || !e.data || e.data.ch !== OUT || e.data.op !== 'hello') return;
		amp.present = true; amp.linked = !!e.data.linked; amp.enabled = !!e.data.enabled; amp.version = String(e.data.version || '');
		paintAmpere();
		if (e.data.justLinked) { if (linkBox) { linkDone = true; paintLink(); } else toast('Connected to Ampere. The ChatRooms add-on is on.'); }
		else if (wantLink && !linkBox) { wantLink = false; showLinkModal(); }
	});
	// opened by the add-on (?link=ampere): show the steps once the extension has answered
	wantLink = new URLSearchParams(location.search).get('link') === 'ampere';
	post('hello');
	if (wantLink) setTimeout(() => { if (wantLink && !amp.present && !linkBox) { wantLink = false; showLinkModal(); } }, 1500);   // no extension answered
	// keep the add-on's chat list fresh while connected
	setInterval(() => { if (amp.linked && S.user) { const a = buildAccount(); if (a && JSON.stringify(a.rooms) !== lastSent) connectAmpere(true); } }, 60000);
	setInterval(promoTick, 15000);
}
