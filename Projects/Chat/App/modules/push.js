// ── Push notifications (so a message reaches you while the app is closed) ───────────────────────
// Flow: this browser subscribes and tells the server the delivery address. When someone writes to you,
// THEIR browser encrypts the message for you (RFC 8291) and the server only relays the sealed bytes.
import { S } from './state.js';
import { encryptPush, bytesToB64u } from './webpush-crypto.js';

const API = '/api/push/';
const b64uToBytes = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4); return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof PushManager !== 'undefined';
async function call(path, method, body) {
	if (!S.user) throw new Error('Sign in first');
	const res = await fetch(API + path, { method, headers: { 'Authorization': 'Bearer ' + await S.user.getIdToken(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw Object.assign(new Error(data.error || 'Push request failed'), { status: res.status });
	return data;
}

// Turn push on for this browser (needs a signed-in account and granted notification permission). Returns true on success.
export async function enablePush(reg) {
	try {
		if (!supported() || !S.user || !reg || Notification.permission !== 'granted') return false;
		const cfg = await (await fetch(API + 'config')).json();
		if (!cfg.publicKey) return false;
		let sub = await reg.pushManager.getSubscription();
		if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(cfg.publicKey) });
		await call('subscribe', 'POST', { subscription: sub.toJSON() });
		return true;
	} catch (e) { console.warn('[push] not enabled:', e.message); return false; }
}

export async function disablePush(reg) {
	try {
		const sub = reg && await reg.pushManager.getSubscription();
		if (sub) { await call('subscribe', 'DELETE', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
	} catch (e) { console.warn('[push] disable:', e.message); }
}

// Send one sealed push to a person (all their subscribed browsers). Never throws: a missing push must not break chatting.
// msg: { k: 'msg'|'call', room, name, from, text }
export async function sendPush(uid, msg) {
	try {
		if (!S.user || !uid || uid === S.user.uid) return;
		const { keys } = await call('keys?uid=' + encodeURIComponent(uid), 'GET');
		const text = JSON.stringify({ ...msg, text: String(msg.text || '').slice(0, 200) });
		await Promise.all((keys || []).map(async k => {
			const body = bytesToB64u(await encryptPush(text, k.p256dh, k.auth));
			await call('send', 'POST', { to: uid, id: k.id, body, kind: msg.k === 'call' ? 'call' : 'msg' }).catch(() => {});
		}));
	} catch (e) { /* push is best effort */ }
}

// Everyone in a group except me
export function pushToGroup(sess, msg) {
	if (!sess.isGroup || !sess.membersData) return;
	const payload = { ...msg, room: sess.id, name: sess.name };
	for (const uid of Object.keys(sess.membersData)) if (uid !== S.user?.uid) sendPush(uid, payload);
}
