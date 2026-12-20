// Push notifications for ChatRooms (Web Push). Four small endpoints under /api/push/:
//   GET  config     the public VAPID key a browser needs to subscribe
//   POST subscribe  save this browser's push subscription for the signed-in user (DELETE removes it).
//                   The Android app sends { native: { fcmToken, p256dh, auth } } instead: it makes its own key pair and decrypts on the phone
//   GET  keys?uid=  the receiver's PUBLIC encryption keys (never the delivery address), so the sender's browser can encrypt
//   POST presence  { on } tell the server this person is looking at a chat right now (pushes to them are skipped for a minute)
//   POST send       relay an already-encrypted push to one of the receiver's subscriptions
// The message is encrypted by the SENDER's browser (RFC 8291), so this server and the push service only see ciphertext.
// Needs a KV namespace bound as PUSH_KV and the secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_JWK, VAPID_SUBJECT (see Projects/Chat/PUSH.md).
// The Android app also needs the secret FCM_SERVICE_ACCOUNT (Firebase service account JSON); without it native devices are refused.
import * as jose from 'jose';
import { vapidAuthorization } from '../../_lib/vapid.js';
import { fcmSend } from '../../_lib/fcm.js';

const JWKS = jose.createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const PROJECT = 'proelectriccoder';
// Only real push services are accepted as delivery addresses (nobody can point the server at another site)
const PUSH_HOSTS = [/(^|\.)googleapis\.com$/, /(^|\.)mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)windows\.com$/];
const MAX_SUBS = 5, MAX_BODY = 4096 + 128, MAX_FCM_BODY = 3000;   // FCM data messages are limited to 4 KB in total
const FCM_TOKEN = /^[A-Za-z0-9_:.-]{20,4096}$/;
const HEX = /^[0-9a-f]{16}$/, UID = /^[A-Za-z0-9_-]{6,128}$/, B64U = /^[A-Za-z0-9_-]+$/;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Cache-Control': 'no-store' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function verifyToken(request) {
	const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
	if (!token) return null;
	try {
		const { payload } = await jose.jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT });
		if (payload.firebase?.sign_in_provider === 'password' && payload.email_verified !== true) return null;
		return payload.sub || payload.user_id || null;
	} catch { return null; }
}
const subId = async (endpoint) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
async function limited(kv, key, max) {   // a simple per-minute counter (KV is eventually consistent, so this is a brake, not a lock)
	const k = `rl:${key}:${Math.floor(Date.now() / 60000)}`;
	const n = parseInt(await kv.get(k) || '0', 10);
	if (n >= max) return true;
	await kv.put(k, String(n + 1), { expirationTtl: 120 });
	return false;
}
const readBody = async (request) => { const t = await request.text(); if (t.length > MAX_BODY * 2) throw new Error('too large'); return JSON.parse(t || '{}'); };

export function makeHandler(deps = {}) {
	const verify = deps.verify || verifyToken, push = deps.fetch || fetch;
	return async function handler({ request, env, params }) {
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
		const kv = env.PUSH_KV;
		if (!kv || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK) return json({ error: 'Push is not set up on this server yet' }, 503);
		const action = params.action;
		if (action === 'config' && request.method === 'GET') return json({ publicKey: env.VAPID_PUBLIC_KEY, native: !!env.FCM_SERVICE_ACCOUNT });

		const uid = await verify(request);
		if (!uid) return json({ error: 'Sign in first' }, 401);
		let body;
		try { body = request.method === 'GET' ? {} : await readBody(request); } catch { return json({ error: 'Bad request' }, 400); }

		if (action === 'subscribe' && request.method === 'POST' && body.native) {
			const n = body.native;
			if (!env.FCM_SERVICE_ACCOUNT) return json({ error: 'Android push is not set up on this server yet' }, 503);
			if (!FCM_TOKEN.test(n.fcmToken || '') || !B64U.test(n.p256dh || '') || n.p256dh.length !== 87 || !B64U.test(n.auth || '') || n.auth.length !== 22) return json({ error: 'Invalid subscription' }, 400);
			if (await limited(kv, 'sub:' + uid, 20)) return json({ error: 'Too many requests' }, 429);
			const id = await subId('fcm:' + n.fcmToken);
			const list = (await kv.list({ prefix: `sub:${uid}:` })).keys;
			if (!list.some((x) => x.name.endsWith(':' + id)) && list.length >= MAX_SUBS) {
				const all = await Promise.all(list.map(async (x) => ({ name: x.name, at: (JSON.parse(await kv.get(x.name) || '{}')).at || 0 })));
				all.sort((a, b) => a.at - b.at); await kv.delete(all[0].name);
			}
			await kv.put(`sub:${uid}:${id}`, JSON.stringify({ fcm: n.fcmToken, p256dh: n.p256dh, auth: n.auth, at: Date.now() }));
			return json({ ok: true, id });
		}
		if (action === 'subscribe' && request.method === 'POST') {
			const s = body.subscription, k = s?.keys;
			let host = ''; try { const u = new URL(s?.endpoint); if (u.protocol === 'https:') host = u.hostname; } catch { /* not a URL */ }
			if (!host || !PUSH_HOSTS.some((r) => r.test(host)) || !B64U.test(k?.p256dh || '') || !B64U.test(k?.auth || '') || String(s.endpoint).length > 1000) return json({ error: 'Invalid subscription' }, 400);
			if (await limited(kv, 'sub:' + uid, 20)) return json({ error: 'Too many requests' }, 429);
			const id = await subId(s.endpoint);
			const list = (await kv.list({ prefix: `sub:${uid}:` })).keys;
			if (!list.some((x) => x.name.endsWith(':' + id)) && list.length >= MAX_SUBS) {   // keep the newest few: drop the oldest saved
				const all = await Promise.all(list.map(async (x) => ({ name: x.name, at: (JSON.parse(await kv.get(x.name) || '{}')).at || 0 })));
				all.sort((a, b) => a.at - b.at); await kv.delete(all[0].name);
			}
			await kv.put(`sub:${uid}:${id}`, JSON.stringify({ endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth, at: Date.now() }));
			return json({ ok: true, id });
		}
		if (action === 'subscribe' && request.method === 'DELETE') {
			const id = HEX.test(body.id || '') ? body.id : body.fcmToken ? await subId('fcm:' + String(body.fcmToken)) : body.endpoint ? await subId(String(body.endpoint)) : '';
			if (id) await kv.delete(`sub:${uid}:${id}`);
			return json({ ok: true });
		}
		if (action === 'keys' && request.method === 'GET') {
			const to = new URL(request.url).searchParams.get('uid') || '';
			if (!UID.test(to)) return json({ error: 'Bad uid' }, 400);
			if (await limited(kv, 'keys:' + uid, 120)) return json({ error: 'Too many requests' }, 429);
			const out = [];
			for (const x of (await kv.list({ prefix: `sub:${to}:` })).keys) { const v = JSON.parse(await kv.get(x.name) || 'null'); if (v) out.push({ id: x.name.split(':')[2], p256dh: v.p256dh, auth: v.auth }); }
			return json({ keys: out });
		}
		// "Actively viewing": the Chat app or the Ampere add-on says it is on screen right now. A push to that person is skipped,
		// so you never get a notification for something you are reading. The flag expires on its own after a minute.
		if (action === 'presence' && request.method === 'POST') {
			if (await limited(kv, 'pres:' + uid, 6)) return json({ error: 'Too many requests' }, 429);
			if (body.on) await kv.put('presence:' + uid, '1', { expirationTtl: 60 }); else await kv.delete('presence:' + uid);
			return json({ ok: true });
		}
		if (action === 'send' && request.method === 'POST') {
			const to = String(body.to || ''), id = String(body.id || ''), kind = body.kind === 'call' ? 'call' : 'msg';
			if (!UID.test(to) || !HEX.test(id) || !B64U.test(body.body || '') || body.body.length > 5600) return json({ error: 'Bad request' }, 400);
			if (await limited(kv, 'send:' + uid, 60) || await limited(kv, 'to:' + to, 240)) return json({ error: 'Too many requests' }, 429);
			if (kind === 'msg' && await kv.get('presence:' + to)) return json({ ok: true, skipped: 'viewing' }, 200);
			const sub = JSON.parse(await kv.get(`sub:${to}:${id}`) || 'null');
			if (!sub) return json({ error: 'Not subscribed' }, 404);
			if (sub.fcm) {   // the Android app: the same sealed bytes go through Firebase Cloud Messaging
				if (!env.FCM_SERVICE_ACCOUNT) return json({ error: 'Android push is not set up on this server yet' }, 503);
				if (body.body.length > MAX_FCM_BODY) return json({ error: 'Too large' }, 413);
				let r; try { r = await (deps.fcm || fcmSend)(env.FCM_SERVICE_ACCOUNT, kv, { token: sub.fcm, body: body.body, kind }, push); } catch { return json({ error: 'Push failed' }, 502); }
				if (r.gone) { await kv.delete(`sub:${to}:${id}`); return json({ error: 'Subscription expired' }, 410); }
				return json({ ok: r.ok, status: r.status }, r.ok ? 202 : 502);
			}
			const bin = Uint8Array.from(atob(body.body.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - body.body.length % 4) % 4)), (c) => c.charCodeAt(0));
			if (bin.length > 4096) return json({ error: 'Too large' }, 413);
			const res = await push(sub.endpoint, { method: 'POST', body: bin, headers: {
				Authorization: await vapidAuthorization(sub.endpoint, env.VAPID_SUBJECT || 'mailto:admin@proelectriccoder.pages.dev', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_JWK),
				'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: kind === 'call' ? '45' : '86400', Urgency: kind === 'call' ? 'high' : 'normal' } });
			if (res.status === 404 || res.status === 410) { await kv.delete(`sub:${to}:${id}`); return json({ error: 'Subscription expired' }, 410); }
			return json({ ok: res.status < 300, status: res.status }, res.status < 300 ? 202 : 502);
		}
		return json({ error: 'Not found' }, 404);
	};
}
export const onRequest = makeHandler();
