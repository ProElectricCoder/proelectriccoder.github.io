// functions/ElectronCSS/index.js
// Serves the ElectronCSS page as it is, except when the address carries share-link settings (?fs=... or ?cg=...):
// then the preview picture in the page's meta tags is swapped for one drawn from those settings, so a pasted link
// shows the gradient it opens. Anything that does not check out leaves the page untouched.
import { readShared } from '../_lib/gradient-image.js';

export async function onRequest({ request, next }) {
	const res = await next();
	if (request.method !== 'GET' || !(res.headers.get('Content-Type') || '').includes('text/html')) return res;
	const url = new URL(request.url), fs = url.searchParams.get('fs'), cg = url.searchParams.get('cg');
	if (!fs && !cg) return res;
	const HEX6 = /^#[0-9a-f]{6}$/i, cgOk = cg && readShared('cg', cg), fsOk = fs && readShared('fs', fs);
	const good = new URLSearchParams();   // one picture per link: FireStorm if the link has it, otherwise CubicGradient
	if (fsOk) good.set('fs', fs); else if (cgOk && HEX6.test(cgOk.start) && HEX6.test(cgOk.end)) good.set('cg', cg);
	if (![...good].length) return res;
	const title = good.has('fs') ? 'A FireStorm gradient made with ElectronCSS' : 'A CubicGradient made with ElectronCSS';
	const image = new URL('/ElectronCSS/share.png?' + good, url).toString();
	const set = (value) => ({ element(e) { e.setAttribute('content', value); } });
	const rewritten = new HTMLRewriter()
		.on('meta[property="og:image"]', set(image))
		.on('meta[property="og:image:width"]', set('400'))
		.on('meta[property="og:image:height"]', set('210'))
		.on('meta[property="og:title"]', set(title))
		.on('meta[property="og:type"]', set('website'))
		.on('meta[property="og:description"]', set('Open the link to see and edit it in the FireStorm and CubicGradient playground.'))
		.on('meta[property="og:url"]', set(url.toString()))
		.on('head', { element(e) { e.append(`<meta property="og:image:type" content="image/png"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${image.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`, { html: true }); } })
		.transform(res);
	// Sent whole, with a Content-Length: some link-preview crawlers do not cope with a chunked, streamed page
	const html = await rewritten.text(), headers = new Headers(res.headers);
	for (const h of ['ETag', 'Content-Length', 'Content-Encoding', 'Transfer-Encoding']) headers.delete(h);
	headers.set('Content-Length', String(new TextEncoder().encode(html).length));
	return new Response(html, { status: res.status, headers });
}
