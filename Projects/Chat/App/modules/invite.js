// ── Invite links (?invite=<room>) ───────────────────────────────────────────────────────────────
// The room is remembered for this tab (sessionStorage) so a reload or a slow sign-in does not lose it, and a banner tells
// a signed-out visitor what the link is for and how to continue. Joining itself happens in firebase-auth.js once signed in.
import { S } from './state.js';

const KEY = 'pec_pending_invite';
let box = null, askTimer = 0;

const store = {
	get() { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } },
	set(v) { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch { /* storage blocked: memory only */ } }
};

export function cleanRoom(x) { return typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) : ''; }

// Called once at start: the link's room wins, otherwise a room kept from before a reload
export function readInvite(param) {
	const rid = cleanRoom(param) || cleanRoom(store.get());
	S._pendingInvite = rid || null;
	store.set(rid);
	return rid;
}
export function clearInvite() { S._pendingInvite = null; store.set(''); hideInviteBanner(); }

export function hideInviteBanner() { clearTimeout(askTimer); if (box) { box.remove(); box = null; } }

// Signed out (or email not verified yet) with an invite waiting: say so and offer the way in
export function showInviteBanner() {
	const rid = S._pendingInvite; if (!rid || S.user) { hideInviteBanner(); return; }
	hideInviteBanner();
	const verify = !!S.pendingVerify;
	box = document.createElement('div'); box.id = 'inviteBanner'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Chat invitation');
	box.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:950;width:min(440px,calc(100vw - 24px));padding:14px 16px;border-radius:14px;background:var(--surface,#0b1a24);border:1px solid var(--tbh,rgba(34,211,238,.35));box-shadow:0 8px 30px rgba(0,0,0,.5);color:var(--text,#e6f7fb);font-size:.84rem;line-height:1.45';
	const t = document.createElement('div'); t.style.cssText = 'font-weight:700;margin-bottom:4px';
	t.textContent = 'You were invited to a chat';
	const room = document.createElement('div'); room.style.cssText = 'font-family:JetBrains Mono,monospace;font-size:.78rem;color:var(--tp,#22d3ee);word-break:break-all;margin-bottom:6px';
	room.textContent = rid;
	const d = document.createElement('div'); d.style.cssText = 'color:var(--dim,#9db4bd);font-size:.76rem;margin-bottom:10px';
	d.textContent = verify ? 'Verify your email address (open the link we sent you), then press the verify button in Settings. You will join this chat automatically.'
		: 'Chat rooms need an account. Sign in and you will join this chat automatically.';
	const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
	const btn = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; b.onclick = fn; return b; };
	const app = () => window.App || {};
	if (verify) row.append(btn('Open settings', 'btn-p', () => app().openSettings?.()));
	else row.append(
		btn('Sign in with ProAccount', 'btn-p', () => app().goProAccount?.()));
	row.append(btn('Not now', 'btn-s', clearInvite));
	box.append(t, room, d, row);
	if (!verify) { const how = document.createElement('div'); how.style.cssText = 'color:var(--dim,#9db4bd);font-size:.72rem;margin-top:8px'; how.textContent = 'Sign in using email, Google or GitHub.'; box.appendChild(how); }
	document.body.appendChild(box);
}

// If Firebase never answers (blocked or offline) the banner still appears so the visitor is not left guessing
export function scheduleInviteBanner(ms = 4000) {
	clearTimeout(askTimer);
	askTimer = setTimeout(() => { if (S._pendingInvite && !S.user && !box) showInviteBanner(); }, ms);
}
