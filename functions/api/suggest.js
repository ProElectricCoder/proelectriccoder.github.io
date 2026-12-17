// functions/api/suggest.js
// Search suggestions for pages that are not the installed Ampere extension (a web page cannot ask these services directly:
// browsers block it). GET /api/suggest?e=<engine>&q=<words>  ->  ["words", ["suggestion", ...]]
// The installed extension asks the engine itself and never uses this. Nothing is stored or logged here.
// Each call counts as one Pages Functions request on the free plan (100,000 a day for the whole site).
import { ENDPOINTS, parseSuggestions } from '../../Projects/Ampere/suggest.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400', 'X-Content-Type-Options': 'nosniff' };
const send = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra } });

export async function onRequest({ request }) {
	if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
	if (request.method !== 'GET') return send(405, { error: 'Use GET' });
	const url = new URL(request.url);
	const engine = url.searchParams.get('e') || '', word = (url.searchParams.get('q') || '').trim();
	if (!Object.hasOwn(ENDPOINTS, engine)) return send(400, { error: 'Unknown engine' });
	if (!word || word.length > 100) return send(400, { error: 'Give 1 to 100 characters in q' });
	try {
		const res = await fetch(ENDPOINTS[engine](word), { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; AmpereSuggest)' } });
		if (!res.ok) return send(502, [word, []]);
		const list = parseSuggestions(JSON.parse(await res.text()), word);
		return send(200, [word, list], { 'Cache-Control': 'public, max-age=600' });
	} catch { return send(502, [word, []]); }
}
