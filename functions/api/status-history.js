// functions/api/status-history.js
// The uptime history shown on /Status/: for each service, its latest answer, uptime over 24 hours, 7 days and 30 days,
// a summary per day, and the recent outages. The checks themselves run inside the reviews Durable Object (see workers/reviews).
//   GET /api/status-history
const reply = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', ...extra } });

export async function onRequest({ request, env }) {
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (request.method !== 'GET') return reply({ error: 'Method not allowed' }, 405, { Allow: 'GET, OPTIONS' });
	if (!env.REVIEWS_DO) return reply({ error: 'Status history is not set up yet' }, 503);
	try {
		const res = await env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName('reviews')).fetch('https://do/status/history');
		return reply(await res.json(), res.status, { 'Cache-Control': 'public, max-age=120' });
	} catch {
		return reply({ error: 'Status history is not available right now' }, 502);
	}
}
