// functions/api/reviews.js
// Public address for reviews. Checks the request, then hands it to the ReviewsDO Durable Object (see workers/reviews).
//   GET    /api/reviews?product=ampere              stars summary and the latest written reviews (no emails)
//   POST   /api/reviews                             { product, stars, email, text, name (optional), private, website }   website must stay empty
//   GET    /api/reviews?product=ampere&admin=1      everything including emails   (admin only: see below)
//   POST   /api/reviews?login=1                     { idToken }  signed-in admin's Firebase token -> sets the session cookie (DELETE ends it)
// Admin means: the cookie from signing in with the Firebase account named in REVIEWS_ADMIN_EMAIL / REVIEWS_ADMIN_UID (the Reviewer page
// does this), or a Firebase ID token as Authorization: Bearer, or, optionally, the old REVIEWS_ADMIN_KEY secret as Authorization: Bearer.
//   GET/POST/DELETE /api/reviews?act=alerts          admin only: whether new-review push alerts are possible / save this browser's push subscription / remove it
//   PATCH  /api/reviews?id=12&hidden=1              hide (1) or show (0) one review in public   (same key)
//   PATCH  /api/reviews?id=12&act=reply  {"text":"…"}  the admin's public answer to a review (empty text removes it)   (same key)
//   PATCH  /api/reviews?id=12&label=bug|fixed|none  mark a review "Bug" or "Fixed" (shown in public), or clear it   (same key)
//   DELETE /api/reviews?id=12                       remove one review             (same key)

import { COOKIE, adminConfigured, hooks, isAdmin, cookieToken } from '../_lib/admin.js';
import { pushReady, saveSubscription, removeSubscription, subscriptionCount, notifyAdmin } from '../_lib/review-alerts.js';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization',
	'Access-Control-Max-Age': '86400'
};
const reply = (body, status = 200, extra = {}) => new Response(typeof body === 'string' || body === null ? body : JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } });

async function sha256(text) {
	const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// 'ok', 'unset' (nobody is set up as admin), 'missing' (no sign-in or key sent) or 'wrong'. Never says what a key is.
function keyCheck(request, env, given) {
	const key = String(env.REVIEWS_ADMIN_KEY || '').trim();
	if (!key || given.length !== key.length) return 'wrong';
	let diff = 0; for (let i = 0; i < key.length; i++) diff |= given.charCodeAt(i) ^ key.charCodeAt(i);   // same time for any wrong key
	return diff === 0 ? 'ok' : 'wrong';
}
async function adminCheck(request, env) {
	const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
	if (bearer) return bearer.split('.').length === 3 ? (isAdmin(await hooks.verify(bearer), env) ? 'ok' : 'wrong') : keyCheck(request, env, bearer);
	// the cookie from signing in; the custom header keeps other sites from using it
	const t = cookieToken(request);
	if (t && request.headers.get('X-Reviewer') === '1') return isAdmin(await hooks.verify(t), env) ? 'ok' : 'wrong';
	return adminConfigured(env) || String(env.REVIEWS_ADMIN_KEY || '').trim() ? 'missing' : 'unset';
}
const ADMIN_MSG = {
	unset: ['No admin is set up. Add REVIEWS_ADMIN_EMAIL (the email of your ChatRooms account) as a variable in the Pages project, then redeploy.', 503],
	missing: ['Not signed in. Sign in to ChatRooms with the admin account, then open /Projects/Reviewer/.', 401],
	wrong: ['Forbidden: this account or key is not the admin.', 403]
};
const denied = (why) => reply({ error: ADMIN_MSG[why][0] }, ADMIN_MSG[why][1], { 'Cache-Control': 'no-store' });

export async function onRequest({ request, env, waitUntil }) {
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (!env.REVIEWS_DO) return reply({ error: 'Reviews are not set up yet' }, 503);
	const stub = env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName('reviews'));
	const url = new URL(request.url);

	if (url.searchParams.get('login')) {   // start or end the admin session
		if (request.method === 'DELETE') return reply({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`, 'Cache-Control': 'no-store' });
		if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
		let b; try { b = await request.json(); } catch { b = null; }
		const token = b && typeof b.idToken === 'string' ? b.idToken.trim() : '';
		const p = token.split('.').length === 3 && token.length < 4096 ? await hooks.verify(token) : null;
		if (!isAdmin(p, env)) return reply({ error: 'Not the admin' }, 403, { 'Cache-Control': 'no-store' });
		const age = Math.max(60, Math.min(3600, Number(p.exp) - Math.floor(Date.now() / 1000)));
		return reply({ ok: true, email: p.email || '' }, 200, { 'Set-Cookie': `${COOKIE}=${token}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`, 'Cache-Control': 'no-store' });
	}

	if (url.searchParams.get('act') === 'alerts') {   // the owner's "alert me about new reviews" switch (Reviewer page)
		const who = await adminCheck(request, env); if (who !== 'ok') return denied(who);
		const no = { 'Cache-Control': 'no-store' };
		if (!pushReady(env)) return reply({ error: 'Push is not set up on this server yet (see Projects/Chat/PUSH.md)', ready: false }, 503, no);
		if (request.method === 'GET') return reply({ ready: true, publicKey: env.VAPID_PUBLIC_KEY, devices: await subscriptionCount(env) }, 200, no);
		let b; try { b = await request.json(); } catch { return reply({ error: 'Send JSON' }, 400, no); }
		if (request.method === 'POST') { const out = await saveSubscription(env, b?.subscription); return reply(out, out.error ? 400 : 200, no); }
		if (request.method === 'DELETE') return reply(await removeSubscription(env, b?.endpoint), 200, no);
		return reply({ error: 'Method not allowed' }, 405, no);
	}

	if (request.method === 'GET') {
		const product = url.searchParams.get('product') || '';
		if (url.searchParams.get('admin')) {
			const who = await adminCheck(request, env); if (who !== 'ok') return denied(who);
			const r = await stub.fetch('https://do/admin?product=' + encodeURIComponent(product));
			return reply(await r.text(), r.status, { 'Cache-Control': 'no-store' });
		}
		const r = await stub.fetch('https://do/list?product=' + encodeURIComponent(product));
		return reply(await r.text(), r.status, { 'Cache-Control': 'public, max-age=60' });
	}

	if (request.method === 'PATCH') {
		const who = await adminCheck(request, env); if (who !== 'ok') return denied(who);
		if (url.searchParams.get('act') === 'reply') {   // the admin's public answer to a review; the text is in the JSON body
			if (Number(request.headers.get('content-length') || 0) > 4096) return reply({ error: 'Too large' }, 413, { 'Cache-Control': 'no-store' });
			let b; try { b = await request.json(); } catch { return reply({ error: 'Send JSON' }, 400, { 'Cache-Control': 'no-store' }); }
			const r = await stub.fetch('https://do/reply?id=' + encodeURIComponent(url.searchParams.get('id') || ''), { method: 'PATCH', body: JSON.stringify({ text: typeof b?.text === 'string' ? b.text : '' }) });
			return reply(await r.text(), r.status, { 'Cache-Control': 'no-store' });
		}
		if (url.searchParams.has('label')) {   // its own route in the store, so a store that has not been redeployed yet cannot mistake it for hide/show
			const label = url.searchParams.get('label');
			if (!['bug', 'fixed', 'none'].includes(label)) return reply({ error: 'Unknown label' }, 400, { 'Cache-Control': 'no-store' });
			const r = await stub.fetch('https://do/label?id=' + encodeURIComponent(url.searchParams.get('id') || '') + '&label=' + (label === 'none' ? '' : label), { method: 'PATCH' });
			return reply(await r.text(), r.status, { 'Cache-Control': 'no-store' });
		}
		const r = await stub.fetch('https://do/admin?id=' + encodeURIComponent(url.searchParams.get('id') || '') + '&hidden=' + (url.searchParams.get('hidden') === '1' ? '1' : '0'), { method: 'PATCH' });
		return reply(await r.text(), r.status, { 'Cache-Control': 'no-store' });
	}

	if (request.method === 'DELETE') {
		const who = await adminCheck(request, env); if (who !== 'ok') return denied(who);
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
		const r = await stub.fetch('https://do/submit', { method: 'POST', headers: { 'x-voter': voter, 'content-type': 'application/json' }, body: JSON.stringify({ product: body.product, stars: body.stars, email: body.email, text: body.text, name: typeof body.name === 'string' ? body.name : '', private: body.private === true }) });
		const out = await r.json();
		if (!out.error && waitUntil) waitUntil(notifyAdmin(env, { replaced: out.replaced === true, product: body.product, stars: body.stars, text: String(body.text || ''), private: body.private === true || body.private === 1 }).catch(() => {}));   // tell the owner, after the reply has gone out
		return reply(out, out.error ? 400 : 200);
	}

	return reply({ error: 'Method not allowed' }, 405);
}
