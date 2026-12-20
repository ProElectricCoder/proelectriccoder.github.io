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

// ── Android app (Capacitor) ─────────────────────────────────────────────────────────────────────
// The app has no Web Push, so the native ChatPush plugin makes its own key pair, gets a Firebase Cloud Messaging token and
// decrypts what arrives on the phone. Senders encrypt for it exactly as for a browser; FCM only carries the sealed bytes.
export const isNativeApp = () => !!(typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform() && typeof window.Capacitor.nativePromise === 'function');
const nat = (method, opts) => window.Capacitor.nativePromise('ChatPush', method, opts || {});

// Ask for the notification permission (Android 13+), register this phone with the server. Returns true on success.
export async function enableNativePush() {
	try {
		if (!isNativeApp() || !S.user) return false;
		const cfg = await (await fetch(API + 'config')).json();
		if (!cfg.native) return false;   // server has no FCM service account yet
		const perm = await nat('requestPermission');
		if (!perm || perm.granted !== true) return false;
		const dev = await nat('register');   // { fcmToken, p256dh, auth }
		if (!dev || !dev.fcmToken) return false;
		await call('subscribe', 'POST', { native: { fcmToken: dev.fcmToken, p256dh: dev.p256dh, auth: dev.auth } });
		return true;
	} catch (e) { console.warn('[push] native not enabled:', e.message || e); return false; }
}

export async function disableNativePush() {
	try {
		if (!isNativeApp()) return;
		const dev = await nat('unregister');
		if (dev && dev.fcmToken && S.user) await call('subscribe', 'DELETE', { fcmToken: dev.fcmToken }).catch(() => {});
	} catch (e) { console.warn('[push] native disable:', e.message || e); }
}

// After sign-in on a phone that already has notifications on: Firebase may have issued a new token, so register again
export async function resyncNativePush() {
	try {
		if (!isNativeApp() || !S.user || localStorage.getItem('pec_notify') !== 'true') return;
		const perm = await nat('checkPermission');
		if (perm && perm.granted) await enableNativePush();
	} catch { /* best effort */ }
}

// A sample notification, so turning notifications on shows right away that they work
export async function testNativeNotification() { try { if (isNativeApp()) await nat('notifyTest'); } catch { /* best effort */ } }

// A tapped notification opens the app; the plugin remembers which chat it was for
export async function takeNativeOpen() {
	try { if (!isNativeApp()) return null; const r = await nat('takePendingOpen'); return r && r.sessId ? r : null; } catch { return null; }
}
