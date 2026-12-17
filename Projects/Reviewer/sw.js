// Shows "new review" alerts for the owner (Reviewer page). The server sends a small encrypted push when a review arrives.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
	let d = {};
	try { d = e.data ? e.data.json() : {}; } catch { /* not JSON */ }
	if (d.kind !== 'review') return;
	e.waitUntil(self.registration.showNotification(String(d.title || 'New review').slice(0, 100), {
		body: String(d.body || '').slice(0, 200),
		tag: 'review',        // several reviews in a row replace each other instead of piling up
		renotify: true,
		data: { product: String(d.product || '').slice(0, 40) },
	}));
});

self.addEventListener('notificationclick', (e) => {
	e.notification.close();
	const product = e.notification.data?.product || '';
	const url = self.registration.scope + (product ? '?product=' + encodeURIComponent(product) : '');
	e.waitUntil((async () => {
		const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => w.url.startsWith(self.registration.scope));
		if (open.length) { const w = open[0]; await w.focus(); if ('navigate' in w) await w.navigate(url).catch(() => {}); return; }
		await self.clients.openWindow(url);
	})());
});
