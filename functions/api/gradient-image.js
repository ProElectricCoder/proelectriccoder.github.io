// functions/api/gradient-image.js
// The preview picture for a shared ElectronCSS playground link.
//   GET /api/gradient-image?fs=<json>&cg=<json>   -> a 600x315 PNG of that FireStorm layout (with the CubicGradient colours as a band)
// The settings are checked field by field (see readShared), so the work per request is bounded. The same address always gives
// the same picture, so it is cached for a year. If drawing fails for any reason, it sends the normal ElectronCSS preview instead.
import { readShared, renderPng } from '../_lib/gradient-image.js';

export async function onRequest({ request, waitUntil }) {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
	const url = new URL(request.url), fs = url.searchParams.get('fs'), cg = url.searchParams.get('cg');
	const state = { fs: fs && readShared('fs', fs), cg: cg && readShared('cg', cg) };
	const fallback = () => Response.redirect(new URL('/ElectronCSS/Preview.jpg', url).toString(), 302);
	if (!state.fs && !state.cg) return fallback();
	const cache = typeof caches !== 'undefined' ? caches.default : null;
	try {
		const hit = cache && await cache.match(request);
		if (hit) return hit;
		const png = await renderPng(state);
		const res = new Response(request.method === 'HEAD' ? null : png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': String(png.length) } });
		if (cache && request.method === 'GET') waitUntil(cache.put(request, res.clone()));
		return res;
	} catch {
		return fallback();
	}
}
