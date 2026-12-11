// functions/api/reviews.js
// Public address for reviews. Checks the request, then hands it to the ReviewsDO Durable Object (see workers/reviews).
//   GET    /api/reviews?product=ampere              stars summary and the latest written reviews (no emails)
//   POST   /api/reviews                             { product, stars, email, text, website }   website must stay empty
//   GET    /api/reviews?product=ampere&admin=1      everything including emails   (Authorization: Bearer REVIEWS_ADMIN_KEY)
//   DELETE /api/reviews?id=12                       remove one review             (same key)

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type',
	'Access-Control-Max-Age': '86400'
};
const reply = (body, status = 200, extra = {}) => new Response(typeof body === 'string' || body === null ? body : JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });

async function sha256(text) {
	const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function isAdmin(request, env) {
	const key = env.REVIEWS_ADMIN_KEY;
	if (!key) return false;
	const given = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
	if (given.length !== key.length) return false;
	let diff = 0; for (let i = 0; i < key.length; i++) diff |= given.charCodeAt(i) ^ key.charCodeAt(i);   // same time for any wrong key
	return diff === 0;
}

export async function onRequest({ request, env }) {
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (!env.REVIEWS_DO) return reply({ error: 'Reviews are not set up yet' }, 503);
	const stub = env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName('reviews'));
	const url = new URL(request.url);

	if (request.method === 'GET') {
		const product = url.searchParams.get('product') || '';
		if (url.searchParams.get('admin')) {
			if (!isAdmin(request, env)) return reply({ error: 'Forbidden' }, 403);
			const r = await stub.fetch('https://do/admin?product=' + encodeURIComponent(product));
			return reply(await r.text(), r.status, { 'Cache-Control': 'no-store' });
		}
		const r = await stub.fetch('https://do/list?product=' + encodeURIComponent(product));
		return reply(await r.text(), r.status, { 'Cache-Control': 'public, max-age=60' });
	}

	if (request.method === 'DELETE') {
		if (!isAdmin(request, env)) return reply({ error: 'Forbidden' }, 403);
		const r = await stub.fetch('https://do/admin?id=' + encodeURIComponent(url.searchParams.get('id') || ''), { method: 'DELETE' });
		return reply(await r.text(), r.status);
	}

	if (request.method === 'POST') {
		if (Number(request.headers.get('content-length') || 0) > 4096) return reply({ error: 'Too large' }, 413);
		let body;
		try { body = await request.json(); } catch { return reply({ error: 'Send JSON' }, 400); }
		if (!body || typeof body !== 'object') return reply({ error: 'Send JSON' }, 400);
		if (body.website) return reply({ ok: true });   // the hidden field: only bots fill it in, so pretend it worked
		const voter = await sha256('reviews|' + (request.headers.get('CF-Connecting-IP') || 'unknown'));
		const r = await stub.fetch('https://do/submit', { method: 'POST', headers: { 'x-voter': voter, 'content-type': 'application/json' }, body: JSON.stringify({ product: body.product, stars: body.stars, email: body.email, text: body.text }) });
		const out = await r.json();
		return reply(out, out.error ? 400 : 200);
	}

	return reply({ error: 'Method not allowed' }, 405);
}
