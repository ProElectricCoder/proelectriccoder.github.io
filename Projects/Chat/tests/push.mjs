// Push tests: RFC 8291 example vector, a decrypt round trip, VAPID signature, and the /api/push endpoints with a fake KV.
// Run: node Projects/Chat/tests/push.mjs
import { webcrypto as c } from 'node:crypto';
import assert from 'node:assert/strict';
import { encryptPush, bytesToB64u } from '../App/modules/webpush-crypto.js';
import { vapidAuthorization } from '../../../functions/_lib/vapid.js';
import { makeHandler } from '../../../functions/api/push/[action].js';
const b64u = (s) => Buffer.from(s, 'base64url');

// 1. The example inputs from RFC 8291 appendix A give the published header
{
	const asPub = b64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
	const privateKeyJwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: asPub.subarray(1, 33).toString('base64url'), y: asPub.subarray(33, 65).toString('base64url') };
	const out = await encryptPush('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { privateKeyJwk, salt: b64u('DGv6ra1nlYgDCS1FRnbzlw') });
	// header: salt, record size 4096, key id length 65, then the sender's public key (the RFC example values)
	assert.equal(bytesToB64u(out.slice(0, 86)), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
	console.log('ok  header matches the RFC 8291 example inputs (the full body was also cross-checked against the web-push library once, by hand)');
}
// 2. A receiver (like a browser) can decrypt what a random sender made
{
	const pair = await c.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
	const pub = new Uint8Array(await c.subtle.exportKey('raw', pair.publicKey)), auth = c.getRandomValues(new Uint8Array(16));
	const text = JSON.stringify({ v: 1, kind: 'msg', text: 'héllo 👋' });
	const body = await encryptPush(text, bytesToB64u(pub), bytesToB64u(auth));
	const salt = body.slice(0, 16), asPub = body.slice(21, 86), cipher = body.slice(86);
	const hk = async (ikm, s, info, n) => new Uint8Array(await c.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await c.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
	const secret = new Uint8Array(await c.subtle.deriveBits({ name: 'ECDH', public: await c.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256));
	const ikm = await hk(secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), pub, asPub]), 32);
	const cek = await hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = await hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
	const plain = new Uint8Array(await c.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await c.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
	assert.equal(Buffer.from(plain.slice(0, -1)).toString(), text); assert.equal(plain.at(-1), 2);
	await assert.rejects(() => encryptPush('x'.repeat(4000), bytesToB64u(pub), bytesToB64u(auth)), /too large/);
	console.log('ok  random sender decrypts to the original text (with emoji); oversize refused');
}
// 3. VAPID header verifies with the public key
const vp = await c.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const vpub = Buffer.from(await c.subtle.exportKey('raw', vp.publicKey)).toString('base64url'), vjwk = JSON.stringify(await c.subtle.exportKey('jwk', vp.privateKey));
{
	const h = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', 'mailto:a@b.c', vpub, vjwk);
	const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h); assert.equal(k, vpub);
	const [hd, bd, sg] = t.split('.'); assert.equal(JSON.parse(b64u(bd)).aud, 'https://fcm.googleapis.com');
	assert.ok(await c.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vp.publicKey, b64u(sg), Buffer.from(hd + '.' + bd)));
	console.log('ok  VAPID signature verifies');
}
// 4. Endpoints
const kvStore = new Map();
const KV = { get: async (k) => kvStore.get(k) ?? null, put: async (k, v) => { kvStore.set(k, v); }, delete: async (k) => { kvStore.delete(k); }, list: async ({ prefix }) => ({ keys: [...kvStore.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }) };
const env = { PUSH_KV: KV, VAPID_PUBLIC_KEY: vpub, VAPID_PRIVATE_JWK: vjwk, VAPID_SUBJECT: 'mailto:a@b.c' };
const sent = [];
const handler = makeHandler({ verify: async (r) => ({ 'Bearer alice': 'alice-uid-1', 'Bearer bob': 'bob-uid-22' })[r.headers.get('Authorization')] || null, fetch: async (url, init) => { sent.push({ url, init }); return new Response(null, { status: sent.at(-1).url.includes('gone') ? 410 : 201 }); } });
const call = async (action, method, auth, body, qs = '') => { const r = await handler({ request: new Request('https://x.test/api/push/' + action + qs, { method, headers: { ...(auth ? { Authorization: 'Bearer ' + auth } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env, params: { action } }); return { status: r.status, data: await r.json().catch(() => null) }; };
const bobPair = await c.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const bobSub = { endpoint: 'https://fcm.googleapis.com/fcm/send/bob1', keys: { p256dh: Buffer.from(await c.subtle.exportKey('raw', bobPair.publicKey)).toString('base64url'), auth: Buffer.from(c.getRandomValues(new Uint8Array(16))).toString('base64url') } };
assert.equal((await call('config', 'GET')).data.publicKey, vpub);
assert.equal((await call('subscribe', 'POST', null, { subscription: bobSub })).status, 401);
assert.equal((await call('subscribe', 'POST', 'bob', { subscription: { ...bobSub, endpoint: 'https://evil.example/x' } })).status, 400);
assert.equal((await call('subscribe', 'POST', 'bob', { subscription: { ...bobSub, endpoint: 'http://fcm.googleapis.com/x' } })).status, 400);
const sub = await call('subscribe', 'POST', 'bob', { subscription: bobSub }); assert.equal(sub.status, 200);
const keys = await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22'); assert.equal(keys.data.keys.length, 1); assert.ok(!JSON.stringify(keys.data).includes('googleapis'));   // the delivery address stays on the server
assert.equal((await call('keys', 'GET', null, null, '?uid=bob-uid-22')).status, 401);
const cipher = bytesToB64u(await encryptPush(JSON.stringify({ text: 'hi' }), keys.data.keys[0].p256dh, keys.data.keys[0].auth));
const r1 = await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: cipher, kind: 'call' });
assert.equal(r1.status, 202); assert.equal(sent[0].url, bobSub.endpoint); assert.equal(sent[0].init.headers.Urgency, 'high'); assert.equal(sent[0].init.headers.TTL, '45'); assert.equal(sent[0].init.headers['Content-Encoding'], 'aes128gcm'); assert.ok(sent[0].init.headers.Authorization.startsWith('vapid t='));
assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: 'ffffffffffffffff', body: cipher })).status, 404);
assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: 'a'.repeat(6000) })).status, 400);
// someone who is looking at a chat right now gets no message push, but still gets calls
const before = sent.length;
assert.equal((await call('presence', 'POST', 'bob', { on: true })).status, 200);
const skipped = await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: cipher }); assert.equal(skipped.data.skipped, 'viewing'); assert.equal(sent.length, before);
assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: cipher, kind: 'call' })).status, 202);
await call('presence', 'POST', 'bob', { on: false });
assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: cipher })).status, 202);
assert.equal((await call('presence', 'POST', null, { on: true })).status, 401);
// a dead subscription is removed
await call('subscribe', 'POST', 'bob', { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/gone', keys: bobSub.keys } });
const ids = (await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data.keys.map((k) => k.id); assert.equal(ids.length, 2);
const gone = await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: (await (async () => { const e = new TextEncoder().encode('https://fcm.googleapis.com/fcm/send/gone'); return [...new Uint8Array(await c.subtle.digest('SHA-256', e))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join(''); })()), body: cipher });
assert.equal(gone.status, 410); assert.equal((await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data.keys.length, 1);
// the sender is rate limited
let limitedAt = 0; for (let i = 0; i < 70; i++) { const r = await call('send', 'POST', 'alice', { to: 'bob-uid-22', id: keys.data.keys[0].id, body: cipher }); if (r.status === 429) { limitedAt = i; break; } }
assert.ok(limitedAt > 40 && limitedAt < 70, 'rate limit at ' + limitedAt);
// unsubscribe
await call('subscribe', 'DELETE', 'bob', { id: keys.data.keys[0].id }); assert.equal((await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data.keys.length, 0);
// not configured
const off = await makeHandler()({ request: new Request('https://x.test/api/push/config'), env: {}, params: { action: 'config' } }); assert.equal(off.status, 503);
console.log('ok  endpoints: auth, host allowlist, keys hide the address, send headers, 404/410 cleanup, rate limit, unsubscribe, 503 when unset');
