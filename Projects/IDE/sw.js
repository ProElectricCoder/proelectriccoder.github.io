// DeepBlue IDE service worker: lets the editor open and run offline after one online visit.
// Network first, so a deploy is never hidden behind stale files; the cache is only the offline fallback.
const CACHE = 'deepblue-ide-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
	for (const k of await caches.keys()) if (k.startsWith('deepblue-ide-') && k !== CACHE) await caches.delete(k);
	await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;                 // fonts, Firebase and API hosts are left to the browser
	if (url.pathname.startsWith('/api/')) return;                    // sign-in and Drive calls must never be cached
	if (req.headers.has('range')) return;                            // media seeking
	e.respondWith((async () => {
		try {
			const res = await fetch(req);
			if (res.ok && res.type === 'basic') {
				const copy = res.clone();
				e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}));   // quota errors are not fatal
			}
			return res;
		} catch (err) {
			const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
			if (hit) return hit;
			throw err;
		}
	})());
});
