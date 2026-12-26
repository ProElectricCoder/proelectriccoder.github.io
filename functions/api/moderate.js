// functions/api/moderate.js
// POST /api/moderate {text} -> {flagged, checked}. Screens Getaway room chat with OpenAI's moderation
// endpoint, which is free but needs a key: set the secret OPENAI_API_KEY on the Pages project.
// Nothing is stored here. Without a key, or if OpenAI fails, it answers checked:false.

const ITCH = /^https:\/\/([a-z0-9-]+\.)*itch\.zone$/;   // where itch.io serves the game from
const MAX_TEXT = 500;
// Card games are full of "I'll destroy you"; plain violence alone is not a reason to block.
const ALLOWED = new Set(['violence']);

export async function onRequest({ request, env, fetchFn = fetch }) {
	const origin = request.headers.get('Origin');
	const itch = !!origin && ITCH.test(origin);
	const cors = itch ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : {};
	const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
	if (origin && !itch && origin !== new URL(request.url).origin) return reply({ error: 'Not allowed' }, 403);
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
	if (Number(request.headers.get('content-length') || 0) > 4000) return reply({ error: 'Too large' }, 413);
	let body; try { body = await request.json(); } catch { body = null; }
	const text = typeof body?.text === 'string' ? body.text.trim() : '';
	if (!text || text.length > MAX_TEXT) return reply({ error: 'Send 1 to 500 characters' }, 400);
	if (!env.OPENAI_API_KEY) return reply({ flagged: false, checked: false });
	try {
		const r = await fetchFn('https://api.openai.com/v1/moderations', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
			body: JSON.stringify({ model: 'omni-moderation-latest', input: text })
		});
		if (!r.ok) return reply({ flagged: false, checked: false });
		const result = (await r.json()).results?.[0];
		if (!result) return reply({ flagged: false, checked: false });
		const flagged = Object.entries(result.categories || {}).some(([name, hit]) => hit && !ALLOWED.has(name));
		return reply({ flagged, checked: true });
	} catch {
		return reply({ flagged: false, checked: false });
	}
}
