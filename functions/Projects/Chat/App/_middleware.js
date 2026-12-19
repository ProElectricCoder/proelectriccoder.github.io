// functions/Projects/Chat/App/_middleware.js
// Serves the ChatRooms page as it is, except for an invite link (?invite=...): then the preview tags in the page's head are
// replaced so a pasted link shows "You are invited to a chat" with the ChatRooms picture (see _lib/invite-og.js).
// A link without a valid invite, or a response that is not the page, is passed through untouched.
import { validInvite, inviteMeta, esc } from '../../../_lib/invite-og.js';

export async function onRequest({ request, next }) {
	const res = await next();
	if (request.method !== 'GET' || !(res.headers.get('Content-Type') || '').includes('text/html')) return res;
	const url = new URL(request.url), invite = url.searchParams.get('invite');
	if (!invite || !validInvite(invite)) return res;

	const m = inviteMeta(url.origin, url.origin + url.pathname + '?invite=' + encodeURIComponent(invite));
	const set = (value) => ({ element(e) { e.setAttribute('content', value); } });
	const rw = new HTMLRewriter();
	for (const [prop, value] of Object.entries(m.tags)) rw.on(`meta[property="${prop}"]`, set(value));
	rw.on('meta[name="description"]', set(m.description));
	rw.on('title', { element(e) { e.setInnerContent(m.title); } });
	// Tags the page does not have yet are added once, at the end of the head
	rw.on('head', { element(e) {
		const add = Object.entries(m.tags).filter(([p]) => !['og:title', 'og:description', 'og:type', 'og:image', 'og:image:width', 'og:image:height'].includes(p))
			.map(([p, v]) => `<meta property="${esc(p)}" content="${esc(v)}">`)
			.concat(Object.entries(m.named).map(([n, v]) => `<meta name="${esc(n)}" content="${esc(v)}">`));
		e.append(add.join(''), { html: true });
	} });
	const html = await rw.transform(res).text();
	const headers = new Headers(res.headers);
	// Sent whole, with a Content-Length: some link-preview crawlers do not cope with a chunked, streamed page
	for (const h of ['ETag', 'Content-Length', 'Content-Encoding', 'Transfer-Encoding']) headers.delete(h);
	headers.set('Content-Length', String(new TextEncoder().encode(html).length));
	headers.set('X-Robots-Tag', 'noindex, nofollow');
	headers.set('Cache-Control', 'private, no-cache');
	return new Response(html, { status: res.status, headers });
}
