// Service worker for message notifications. Mobile browsers only allow notifications through a
// service worker, and clicking one should bring the chat tab back and open that chat.
const CACHE = 'deepblue-chat-v1';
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
			if (res.ok && res.type === 'basic') { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {})); }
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
		const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
		const c = all[0];
		if (c) { await c.focus().catch(() => {}); c.postMessage({ type: 'open-chat', sessId }); }
		else await self.clients.openWindow(self.registration.scope);
	})());
});
