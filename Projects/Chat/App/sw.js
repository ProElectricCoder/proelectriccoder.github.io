// Service worker for message notifications. Mobile browsers only allow notifications through a
// service worker, and clicking one should bring the chat tab back and open that chat.
const CACHE = 'deepblue-chat-v1';
const MAX_CACHED = 80;
// Only windows of this app: the scope also matches other pages of the site when includeUncontrolled is set
const appWindows = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(w => w.url.startsWith(self.registration.scope));
// Keep the offline cache bounded: the oldest entries (insertion order) go first
async function trimCache() {
	const c = await caches.open(CACHE), keys = await c.keys();
	for (const k of keys.slice(0, Math.max(0, keys.length - MAX_CACHED))) await c.delete(k);
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
	for (const k of await caches.keys()) if (k.startsWith('deepblue-chat-') && k !== CACHE) await caches.delete(k);
	await self.clients.claim();
})()));

// Offline: the app shell opens without a connection. Network first, so a deploy is never hidden behind stale files.
self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET' || req.headers.has('range')) return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;   // signaling, sign-in and Drive are never cached
	e.respondWith((async () => {
		try {
			const res = await fetch(req);
			if (res.ok && res.type === 'basic') { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)).then(trimCache).catch(() => {})); }
			return res;
		} catch (err) {
			const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
			if (hit) return hit;
			throw err;
		}
	})());
});
self.addEventListener('notificationclick', e => {
	e.notification.close();
	const sessId = e.notification.data?.sessId;
	e.waitUntil((async () => {
		const all = await appWindows();
		const c = all.find(w => w.focused) || all.find(w => w.visibilityState === 'visible') || all[0];
		if (c) { await c.focus().catch(() => {}); c.postMessage({ type: 'open-chat', sessId }); }
		else await self.clients.openWindow(self.registration.scope);
	})());
});

// Push: the sender's browser encrypted this for us, so the server never saw the text (RFC 8291).
// Shape: { k: 'msg' | 'call', room, name, from, text }. Only this worker shows push notifications, so Ampere never doubles them.
const ICON = 'icons/chatrooms-192.png', BADGE = 'icons/chatrooms-badge.png';
self.addEventListener('push', e => e.waitUntil((async () => {
	let d = {};
	try { d = e.data ? e.data.json() : {}; } catch (err) { d = { k: 'msg', text: e.data ? e.data.text() : '' }; }
	const wins = await appWindows();
	if (wins.some(w => w.visibilityState === 'visible' && w.focused)) return;   // already looking at the chat
	const who = String(d.from || d.name || 'Someone').slice(0, 60);
	const room = String(d.room || '');
	if (d.k === 'call') {
		await self.registration.showNotification('Incoming call from ' + who, {
			body: 'Open ChatRooms to answer.', icon: ICON, badge: BADGE, tag: 'call-' + room, renotify: true,
			requireInteraction: true, data: { sessId: room }
		});
		return;
	}
	const tag = 'msg-' + room;
	const older = await self.registration.getNotifications({ tag });
	let unread = 0;
	for (const n of older) { unread += (n.data?.count || 1); n.close(); }
	const text = String(d.text || 'New message').slice(0, 200);
	const body = unread ? text + '\n' + (unread === 1 ? '1 more unread message' : unread + ' more unread messages') : text;
	await self.registration.showNotification(String(d.name || who).slice(0, 60), {
		body, icon: ICON, badge: BADGE, tag, renotify: true, data: { sessId: room, count: unread + 1 }
	});
})()));
