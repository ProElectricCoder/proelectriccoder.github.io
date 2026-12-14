// functions/api/bg/[[path]].js
// Serves Ampere's background pictures from a private R2 bucket, so they need no public bucket address and no custom domain.
//   GET /api/bg/index.json        the list (see tools/backgrounds-cloud.js)
//   GET /api/bg/f/<file>          a full-size picture
//   GET /api/bg/t/<file>          its small preview
// Setup (once): Cloudflare dashboard -> Workers & Pages -> this Pages project -> Settings -> Bindings -> Add -> R2 bucket,
// variable name BACKGROUNDS, pick the bucket. Then redeploy. The bucket itself stays private.

const FILE = /^[\w.-]{1,120}\.(webp|jpe?g|png|avif)$/i;
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', avif: 'image/avif' };
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400', 'X-Content-Type-Options': 'nosniff' };

const fail = (status, message) => new Response(JSON.stringify({ error: message }), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// "index.json" -> the list; "f/<file>" or "t/<file>" -> a picture; anything else -> nothing
export function keyFor(parts) {
	if (parts.length === 1 && parts[0] === 'index.json') return { key: 'index.json', type: 'application/json; charset=utf-8', cache: 'public, max-age=300' };
	if (parts.length === 2 && (parts[0] === 'f' || parts[0] === 't') && FILE.test(parts[1])) {
		// File names carry a hash of the picture (see the build tool), so a name never changes its picture: cache it for a year
		return { key: parts[0] + '/' + parts[1], type: TYPES[parts[1].split('.').pop().toLowerCase()], cache: 'public, max-age=31536000, immutable' };
	}
	return null;
}

export async function onRequest({ request, env, params }) {
	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
	if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'Use GET');
	const parts = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).map(String);
	const want = keyFor(parts);
	if (!want) return fail(404, 'Not found');
	if (!env.BACKGROUNDS) return fail(503, 'The BACKGROUNDS bucket is not connected to this project yet');

	let obj;
	try { obj = await env.BACKGROUNDS.get(want.key); } catch { return fail(502, 'The bucket could not be read'); }
	if (!obj) return fail(404, 'Not found');
	const headers = { ...CORS, 'Content-Type': want.type, 'Cache-Control': want.cache, ETag: obj.httpEtag };
	if (obj.size != null) headers['Content-Length'] = String(obj.size);
	const inm = request.headers.get('If-None-Match');
	if (inm && inm === obj.httpEtag) { try { await obj.body?.cancel(); } catch { /* nothing to cancel */ } return new Response(null, { status: 304, headers }); }
	return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
}
