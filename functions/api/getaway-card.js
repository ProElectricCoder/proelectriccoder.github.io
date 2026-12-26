// functions/api/getaway-card.js
// GET /api/getaway-card?by=<signed stats> -> the 600x315 preview picture for a Getaway invite link.
import { readStats, renderCard } from '../_lib/getaway-invite.js';

export async function onRequest({ request, env, waitUntil }) {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
	const url = new URL(request.url);
	const fallback = () => Response.redirect(new URL('/Projects/Games/Cards/Preview.jpg', url).toString(), 302);
	const stats = await readStats(url.searchParams.get('by'), env.REVIEWS_ADMIN_KEY);
	if (!stats) return fallback();
	try {
		const cache = typeof caches !== 'undefined' ? caches.default : null;
		const hit = cache && await cache.match(request);
		if (hit) return hit;
		const png = await renderCard(stats);
		const res = new Response(request.method === 'HEAD' ? null : png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': String(png.length) } });
		if (cache && request.method === 'GET') waitUntil(cache.put(request, res.clone()));
		return res;
	} catch {
		return fallback();
	}
}
