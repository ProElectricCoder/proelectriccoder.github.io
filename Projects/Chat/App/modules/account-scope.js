// ── Chats are kept per account ─────────────────────────────────────────────
// Every saved chat records its owner (Firebase uid, or 'guest' when nobody was signed in). Only the current
// owner's chats are loaded; everyone else's stay in IndexedDB untouched and come back when that account signs in again.
// Chats saved before this existed have no owner: guests still see them, the first account to sign in adopts them.
import { S, makeSess } from './state.js';
import { DB } from './db.js';
import { DriveSync } from './drive-sync.js';
import { applyTheme } from './theme.js';
import { el } from './utils.js';
import { renderChatList } from './chat-render.js';
import { pickOwned } from './owned.js';

const PAGE_START = Date.now();
let gen = 0;

export const ownerOf = user => user?.uid || 'guest';

export async function switchOwner(owner) {
	if (S.owner === owner) return;
	const my = ++gen, prev = S.owner;
	S.owner = owner;
	// chats the visitor opened as a guest during this visit follow them into the account they just signed in to
	const carry = prev === 'guest' && owner !== 'guest' ? [...S.sessions.values()].filter(s => s.createdAt >= PAGE_START) : [];
	for (const s of S.sessions.values()) if (!carry.includes(s)) { s._metaUnsub?.(); s.engine?.disconnect(); }
	S.sessions = new Map(carry.map(s => [s.id, s]));
	for (const s of carry) { s.owner = owner; DB.updateSession(s.id, { owner }); }
	if (S.activeId && !S.sessions.has(S.activeId)) {
		S.activeId = null;
		el('chatView')?.classList.add('hidden');
		const w = el('welcomePanel'); if (w) w.style.display = '';
		applyTheme('void', null, false);
	}
	DriveSync.adoptLegacy(owner); DriveSync.ownerChanged();
	let saved = [];
	try { saved = await DB.getSessions(); } catch (e) { console.warn('[DB] load failed:', e); }
	if (gen !== my) return;   // another account signed in while this was loading
	const { keep, adopt } = pickOwned(saved, owner);
	for (const r of adopt) { r.owner = owner; DB.updateSession(r.id, { owner }); }
	// keep one session per roomId, namespaced by engine type (a Firebase room and a Cloudflare relay room can share an ID)
	const seen = new Set();
	for (const sd of keep) {
		if (S.sessions.has(sd.id)) continue;
		if (sd.roomId && !sd.isGroup) { const k = sd.type + ':' + sd.roomId; if (seen.has(k)) continue; seen.add(k); }
		S.sessions.set(sd.id, makeSess(sd));
	}
	renderChatList();
	DriveSync.syncStale();
}
