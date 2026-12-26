// functions/Projects/Games/Cards/_middleware.js
// Serves Getaway as it is, except for an invite link (?room=...): then the preview tags in the page's head say who
// invited you, with a picture of their leaderboard stats (see _lib/getaway-invite.js).
import { validRoom, readStats, inviteMeta } from '../../../_lib/getaway-invite.js';
import { esc } from '../../../_lib/invite-og.js';

export async function onRequest({ request, env, next }) {
	const res = await next();
	if (request.method !== 'GET' || !(res.headers.get('Content-Type') || '').includes('text/html')) return res;
	const url = new URL(request.url), room = url.searchParams.get('room'), by = url.searchParams.get('by');
	if (!validRoom(room)) return res;
	const stats = by ? await readStats(by, env.REVIEWS_ADMIN_KEY) : null;
	const m = inviteMeta(url.origin, room, by, stats);

	const set = (value) => ({ element(e) { e.setAttribute('content', value); } });
	const rw = new HTMLRewriter();
	for (const [prop, value] of Object.entries(m.tags)) if (prop !== 'og:url') rw.on(`meta[property="${prop}"]`, set(value));
	rw.on('meta[name="description"]', set(m.description));
	rw.on('head', { element(e) {
		e.append([`<meta property="og:url" content="${esc(m.url)}">`, ...Object.entries(m.named).map(([n, v]) => `<meta name="${n}" content="${v}">`)].join(''), { html: true });
	} });
	const html = await rw.transform(res).text();
	const headers = new Headers(res.headers);
	for (const h of ['ETag', 'Content-Length', 'Content-Encoding', 'Transfer-Encoding']) headers.delete(h);
	headers.set('Content-Length', String(new TextEncoder().encode(html).length));
	headers.set('Cache-Control', 'private, no-cache');
	return new Response(html, { status: res.status, headers });
}
