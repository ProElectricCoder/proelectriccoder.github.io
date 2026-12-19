// Ampere gallery worker: serves the background pictures from files uploaded with `wrangler deploy` (Workers static assets).
// The pictures are NOT in this repository (it is public); they sit in workers/gallery/assets on your computer and are uploaded straight to Cloudflare.
//   GET /index.json       the list
//   GET /f/<file>         a full-size picture
//   GET /t/<file>         its small preview
// Static assets cost nothing to store or download and this needs no payment card: past the free daily limit the worker just answers with errors, it never bills.
//
// What this stops: people opening an address in the browser, saving the folder, or fetching it with a script (curl, wget, scrapers).
// What it cannot stop: a person using Ampere itself, which has to be able to show the pictures. Nothing can fully prevent that.

const FILE = /^[\w.-]{1,120}\.(webp|jpe?g|png|avif)$/i;
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif' };

// Who may ask: a browser fetching from the Ampere extension, or from the ProElectricCoder site.
const ORIGIN_OK = (o) => /^chrome-extension:\/\/[a-p]{32}$/.test(o) || /^https:\/\/(proelectriccoder\.pages\.dev|proelectriccoder\.github\.io)$/.test(o);

const json = (status, message, extra = {}) => new Response(JSON.stringify({ error: message }), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });

// Pure and exported so it can be tested: may this request see the pictures?
export function allowed(headers) {
	const site = headers.get('Sec-Fetch-Site');
	if (!site) return false;                                           // no browser behind it (curl, scripts)
	const dest = headers.get('Sec-Fetch-Dest');
	if (dest && !['image', 'empty'].includes(dest)) return false;      // an address typed in a tab, an iframe, a download link
	if (site === 'same-origin') return false;                          // a page of this worker itself: there is none
	const origin = headers.get('Origin');
	if (origin && !ORIGIN_OK(origin)) return false;                    // another website's script
	return true;
}

export function pathFor(pathname) {
	const parts = pathname.split('/').filter(Boolean);
	if (parts.length === 1 && parts[0] === 'index.json') return { type: 'application/json; charset=utf-8', cache: 'private, max-age=300' };
	if (parts.length === 2 && (parts[0] === 'f' || parts[0] === 't') && FILE.test(parts[1])) {
		// The name carries a hash of the picture, so it never changes: let the browser keep it for a year
		return { type: TYPES[parts[1].split('.').pop().toLowerCase()], cache: 'private, max-age=31536000, immutable' };
	}
	return null;
}

export default {
	async fetch(request, env) {
		const origin = request.headers.get('Origin');
		const cors = origin && ORIGIN_OK(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin, Sec-Fetch-Site, Sec-Fetch-Dest' } : { Vary: 'Origin, Sec-Fetch-Site, Sec-Fetch-Dest' };
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400' } });
		if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, 'Use GET', cors);
		const want = pathFor(new URL(request.url).pathname);
		if (!want || !allowed(request.headers)) return json(404, 'Not found', cors);   // same answer for both, so nothing is given away
		const res = await env.ASSETS.fetch(new Request(new URL(request.url).origin + new URL(request.url).pathname, { method: request.method, headers: { 'If-None-Match': request.headers.get('If-None-Match') || '' } }));
		if (res.status !== 200 && res.status !== 304) return json(404, 'Not found', cors);
		const headers = new Headers(cors);
		headers.set('Content-Type', want.type); headers.set('Cache-Control', want.cache); headers.set('X-Content-Type-Options', 'nosniff');
		headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
		const etag = res.headers.get('ETag'); if (etag) headers.set('ETag', etag);
		return new Response(res.status === 304 || request.method === 'HEAD' ? null : res.body, { status: res.status, headers });
	}
};
