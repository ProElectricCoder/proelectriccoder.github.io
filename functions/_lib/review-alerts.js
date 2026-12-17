// "Alert me about new reviews": the site owner's browser subscribes to Web Push on the Reviewer page, and every new review
// sends it one small encrypted push. It uses the push setup ChatRooms already has (the PUSH_KV namespace and the VAPID secrets,
// see Projects/Chat/PUSH.md), so there is no email service and no new secret.
// The push carries the product, the stars and a short excerpt of the words. The push goes only to the owner's own devices, who can read
// private reviews on the Reviewer page anyway, so a private review is shown too, marked "(private)". It never carries the email.
import { encryptPush } from '../../Projects/Chat/App/modules/webpush-crypto.js';
import { vapidAuthorization } from './vapid.js';

// Only real push services are accepted as delivery addresses, so nobody can point the server at another site
const PUSH_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)windows\.com$/];
const B64U = /^[A-Za-z0-9_-]+$/;
const MAX_SUBS = 5, MAX_PER_HOUR = 30, EXCERPT = 120;   // EXCERPT: characters of the words shown

export const pushReady = (env) => !!(env.PUSH_KV && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_JWK);
const subId = async (endpoint) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');

export function cleanSubscription(s) {
	const k = s?.keys; let host = '';
	try { const u = new URL(s?.endpoint); if (u.protocol === 'https:') host = u.hostname; } catch { /* not a URL */ }
	if (!host || !PUSH_HOSTS.some((r) => r.test(host)) || String(s.endpoint).length > 1000 || !B64U.test(k?.p256dh || '') || !B64U.test(k?.auth || '')) return null;
	return { endpoint: String(s.endpoint), p256dh: k.p256dh, auth: k.auth };
}

export async function saveSubscription(env, s) {
	const sub = cleanSubscription(s); if (!sub) return { error: 'Invalid subscription' };
	const id = await subId(sub.endpoint), list = (await env.PUSH_KV.list({ prefix: 'revalert:' })).keys;
	if (!list.some((x) => x.name.endsWith(':' + id)) && list.length >= MAX_SUBS) {   // keep the newest few devices
		const all = await Promise.all(list.map(async (x) => ({ name: x.name, at: JSON.parse(await env.PUSH_KV.get(x.name) || '{}').at || 0 })));
		all.sort((a, b) => a.at - b.at); await env.PUSH_KV.delete(all[0].name);
	}
	await env.PUSH_KV.put('revalert:' + id, JSON.stringify({ ...sub, at: Date.now() }));
	return { ok: true, id };
}
export async function removeSubscription(env, endpoint) {
	if (endpoint) await env.PUSH_KV.delete('revalert:' + await subId(String(endpoint)));
	return { ok: true };
}
export async function subscriptionCount(env) { return (await env.PUSH_KV.list({ prefix: 'revalert:' })).keys.length; }

// What the notification says. Kept short, and never includes the email.
export function alertText(review) {
	const stars = Math.max(1, Math.min(5, Math.round(Number(review.stars)) || 1));
	const words = review.text ? String(review.text).replace(/\s+/g, ' ').trim() : '';
	const excerpt = words.length > EXCERPT ? words.slice(0, EXCERPT - 1) + '…' : words;
	return {
		title: `${review.replaced ? 'Updated review' : 'New review'}: ${String(review.product || '').slice(0, 40)} ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`,
		body: (review.private ? '(private) ' : '') + (excerpt || 'Stars only, no written review.'),
		product: String(review.product || '').slice(0, 40),
	};
}

// Sends the alert to every saved device. `send` is fetch (a test passes its own). Returns how many were delivered.
export async function notifyAdmin(env, review, send = fetch) {
	if (!pushReady(env)) return 0;
	const hour = `revalert-rl:${Math.floor(Date.now() / 3600000)}`;   // a brake, so a flood of reviews cannot flood the phone
	const used = parseInt(await env.PUSH_KV.get(hour) || '0', 10);
	if (used >= MAX_PER_HOUR) return 0;
	await env.PUSH_KV.put(hour, String(used + 1), { expirationTtl: 7200 });
	const payload = JSON.stringify({ kind: 'review', ...alertText(review) });
	let sent = 0;
	for (const key of (await env.PUSH_KV.list({ prefix: 'revalert:' })).keys) {
		const sub = JSON.parse(await env.PUSH_KV.get(key.name) || 'null'); if (!sub) continue;
		try {
			const res = await send(sub.endpoint, { method: 'POST', body: await encryptPush(payload, sub.p256dh, sub.auth), headers: {
				Authorization: await vapidAuthorization(sub.endpoint, env.VAPID_SUBJECT || 'mailto:admin@proelectriccoder.pages.dev', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_JWK),
				'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal', Topic: 'review' } });
			if (res.status === 404 || res.status === 410) await env.PUSH_KV.delete(key.name);   // the device unsubscribed
			else if (res.status < 300) sent++;
		} catch { /* one unreachable device must not stop the others */ }
	}
	return sent;
}
