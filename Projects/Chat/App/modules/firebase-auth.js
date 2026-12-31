import { S, makeSess } from './state.js';
import { DB } from './db.js';
import { toast } from './utils.js';
import { ChatEngine, setIceServers } from '../../engine.js';
import { Inbox } from './inbox.js';
import { subscribeGroupMeta, writeGroupMeta } from './group-meta.js';
import { syncAuthSection } from './panels-ui.js';
import { findSessByRoomId, selectSess } from './sessions.js';
import { bindEngine } from './protocol.js';
import { switchOwner, ownerOf } from './account-scope.js';
import { computeChatId, claimChatId } from './chat-id.js';
import { showInviteBanner, clearInvite } from './invite.js';
import { resyncNativePush } from './push.js';

export function initFirebase() {
	firebase.auth().onAuthStateChanged(user => handleUser(user));
}

function _refreshAuthUI() {
	syncAuthSection('spAuthArea'); syncAuthSection('ncRoomAuth'); syncAuthSection('ncGroupAuth');
	const idEl = document.getElementById('spUserId'); if (idEl) idEl.textContent = S.user ? (S.chatId || S.user.uid) : 'Sign in to get your Chat ID';
}

// Email/password accounts can't be used until the address is verified
function _needsVerification(user) {
	return user.providerData.length > 0 && user.providerData.every(p => p.providerId === 'password') && !user.emailVerified;
}

// The TURN relay is only handed to signed-in users. Not awaited: chats connect without it, just less reliably on strict networks.
async function loadTurn(user) {
	setIceServers([]);
	if (!user) return;
	try {
		const res = await fetch('https://proelectriccoder.pages.dev/api/turn', { headers: { Authorization: 'Bearer ' + await user.getIdToken() } });
		if (res.ok && S.user === user) setIceServers((await res.json()).iceServers);
	} catch (e) { console.warn('[turn] not available:', e); }
}

// Also called after the user clicks "I've verified" (onAuthStateChanged doesn't fire on reload())
export async function handleUser(user) {
	S.pendingVerify = null; S.chatId = null;
	if (user && _needsVerification(user)) { S.pendingVerify = user; user = null; }
	S.user = user;
	loadTurn(user);
	await switchOwner(ownerOf(user)); if (S.user !== user) return;   // show this account's chats only
	if (user) {
		// A different account on this device must not inherit the previous person's display name
		let prevUid = null; try { prevUid = localStorage.getItem('pec_uid'); localStorage.setItem('pec_uid', user.uid); } catch {}
		if (prevUid && prevUid !== user.uid) localStorage.removeItem('pec_name');
		if (!localStorage.getItem('pec_name')) { S.displayName = user.displayName || (user.email ? user.email.split('@')[0] : 'Anonymous'); localStorage.setItem('pec_name', S.displayName); }
		S.avatarUrl = user.photoURL || ''; localStorage.setItem('pec_avatar', S.avatarUrl);
		// Start inbox
		Inbox.start();
		// Handle pending invite
		if (S._pendingInvite) {
			const rid = S._pendingInvite; clearInvite();
			setTimeout(() => _autoJoinRoom(rid), 600);
		}
		// Re-subscribe firebase sessions to group meta
		S.sessions.forEach(sess => {
			if (sess.type === 'firebase' && sess.roomId) subscribeGroupMeta(sess);
		});
	} else {
		Inbox.stop();
		showInviteBanner();   // an invite is waiting and nobody is signed in (or the email is not verified yet)
	}
	_refreshAuthUI();
	if (user) { _registerChatId(user); resyncNativePush(); }
}

// Work out the readable Chat ID and register it so other people can reach you with it
async function _registerChatId(user) {
	try {
		const c = await computeChatId(user); if (S.user !== user) return;
		if (!c) { toast('Could not determine your Chat ID — your account ID is used instead'); return; }
		if (c.problem) { toast(c.problem + ' — your account ID is used instead', 6000); return; }
		const r = await claimChatId(firebase.firestore(), user, c); if (S.user !== user) return;
		if (r.ok) { S.chatId = c.id; _refreshAuthUI(); return; }
		console.warn('[ChatID]', r.message);
		toast(r.reason === 'rules' ? 'Readable Chat ID is not enabled yet (Firestore rules) — your account ID is used instead' : r.message + ' — your account ID is used instead');
	} catch (e) { console.warn('[ChatID]', e); }
}

async function _autoJoinRoom(rid) {
	if (!S.user) { S._pendingInvite = rid; showInviteBanner(); return; }
	const existing = findSessByRoomId(rid, false) || findSessByRoomId(rid, true);
	if (existing) {
		if (!existing.connected && existing.type === 'firebase') {
			const again = new ChatEngine({ relay: existing.isGroup && existing.isHost }); again.init(firebase.firestore()); bindEngine(existing, again);
			(existing.isHost ? again.createRoom(rid) : again.joinRoom(rid)).catch(e => toast(e.message));
			subscribeGroupMeta(existing);
		}
		await selectSess(existing.id); toast('Opened existing chat'); return;
	}
	// Only groups record when they were created, so that tells a group invite from a room invite
	let meta = null;
	try { meta = (await firebase.firestore().collection('chatRooms').doc(rid).get()).data()?.meta; } catch (e) { console.warn('[Invite]', e); }
	const isGroup = !!meta?.createdAt, name = isGroup && typeof meta.name === 'string' && meta.name ? meta.name.slice(0, 100) : rid;
	const sess = makeSess({ name, type: 'firebase', roomId: rid, isGroup, groupName: isGroup ? name : '' });
	const eng = new ChatEngine({ relay: false }); eng.init(firebase.firestore());
	S.sessions.set(sess.id, sess); bindEngine(sess, eng);
	try {
		await eng.joinRoom(rid);
		await writeGroupMeta(sess, { members: { [S.user.uid]: { name: S.displayName, avatar: S.avatarUrl, role: 'member', joinedAt: Date.now() } } });
		subscribeGroupMeta(sess);
		await DB.saveSession(sess); await selectSess(sess.id); toast('Joined via invite link ✓');
	} catch (e) { toast('Could not join: ' + e.message); sess.engine?.disconnect(); S.sessions.delete(sess.id); }
}
