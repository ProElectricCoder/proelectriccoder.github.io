import { S } from './state.js';
import { DB } from './db.js';
import { applyTheme } from './theme.js';
import { el, isMobile, closeSidebarUI, openSidebarUI } from './utils.js';
import { renderTopbar, renderMessages, renderChatList } from './chat-render.js';
import { hooks } from './msg-features.js';
import { markActiveRead } from './receipts.js';
import { closeSearch } from './msg-search.js';

export function getActiveSess() { return S.sessions.get(S.activeId) || null; }

// On a phone the chats list is the home screen and an open chat sits on top of it. The history entry makes the
// system Back button (and swipe-back) return to the list instead of leaving the app.
function pushChatState(id) {
	try {
		const st = { pecView: 'chat', id };
		if (history.state && history.state.pecView === 'chat') history.replaceState(st, ''); else history.pushState(st, '');
	} catch {}
}

// Back to the chats list: the open chat is closed (so new messages in it count as unread again)
export function showChatList() {
	const prev = getActiveSess();
	S.activeId = null;
	el('chatView')?.classList.add('hidden');
	const w = el('welcomePanel'); if (w) w.style.display = '';
	applyTheme('void', null, false);
	if (isMobile()) openSidebarUI();
	if (prev) prev.unread = 0;
	renderChatList();
}

export async function selectSess(id, closeSidebar = true) {
	const sess = S.sessions.get(id); if (!sess) return;
	if (S.activeId === id) { if (closeSidebar && isMobile()) { closeSidebarUI(); pushChatState(id); } return; }
	const prev = getActiveSess(); if (prev) { prev.unread = 0; renderChatList(); }
	S.activeId = id; sess.unread = 0;
	if (sess.markedUnread) { sess.markedUnread = false; DB.saveSession(sess); }
	applyTheme(sess.theme, sess); renderTopbar(sess);
	await renderMessages(sess);
	hooks.composeChanged();   // drop a reply/edit that belongs to another chat
	el('welcomePanel').style.display = 'none';
	const cv = el('chatView'); cv.classList.remove('hidden'); cv.style.display = 'flex';
	// Send read receipts for pending messages
	markActiveRead(sess);
	closeSearch();
	renderChatList();
	if (closeSidebar && isMobile()) { closeSidebarUI(); pushChatState(id); }
}

export async function deleteSess(id) {
	const sess = S.sessions.get(id); if (!sess) return;
	sess._metaUnsub?.(); sess.engine?.disconnect();
	S.sessions.delete(id); await DB.deleteSession(id);
	if (S.activeId === id) {
		S.activeId = null;
		el('chatView').classList.add('hidden');
		el('welcomePanel').style.display = '';
		applyTheme('void', null, false);
		if (isMobile()) openSidebarUI();   // the list is the home screen on a phone
	}
	renderChatList();
}

export function setThemeForSess(sessId, themeId) {
	const sess = S.sessions.get(sessId); if (!sess) return;
	sess.theme = themeId; DB.saveSession(sess); DB.updateSession(sessId, { theme: themeId });
	if (S.activeId === sessId) applyTheme(themeId, sess);
	renderChatList();
}

// Find or create firebase session for a given roomId (dedup)
export function findSessByRoomId(rid, isGroup = false, type = null) {
	return [...S.sessions.values()].find(s => s.roomId === rid && s.isGroup === isGroup && (!type || s.type === type)) || null;
}

export function peerName(sess, peerId) { return sess.peers.get(peerId)?.name || 'Peer'; }

export function safeSend(sess, data) {
	if (!sess?.engine || !sess.connected) return;
	try { sess.engine.send(data); } catch (e) { console.error('[send]', e); }
}
