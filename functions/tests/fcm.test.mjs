// Android push: the FCM sender (service-account sign-in + HTTP v1 send) and native devices in /api/push
import { webcrypto as c } from 'node:crypto';
import assert from 'node:assert/strict';
import { fcmSend, fcmAccessToken } from '../_lib/fcm.js';
import { makeHandler } from '../api/push/[action].js';

const kvStore = new Map();
const KV = { get: async (k) => kvStore.get(k) ?? null, put: async (k, v) => { kvStore.set(k, v); }, delete: async (k) => { kvStore.delete(k); }, list: async ({ prefix }) => ({ keys: [...kvStore.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }) };

// a throwaway service account
const rsa = await c.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const der = Buffer.from(await c.subtle.exportKey('pkcs8', rsa.privateKey)).toString('base64');
const SA = JSON.stringify({ project_id: 'demo-proj', client_email: 'push@demo-proj.iam.gserviceaccount.com', private_key: `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n` });

const calls = [];
let sendStatus = 200, sendText = '';
const fakeFetch = async (url, init) => {
	calls.push({ url, init });
	if (url === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'tok-' + calls.length, expires_in: 3600 }), { status: 200 });
	return new Response(sendText, { status: sendStatus });
};

// 1. access token: a signed RS256 JWT for the right scope, cached afterwards
{
	const t = await fcmAccessToken(JSON.parse(SA), KV, fakeFetch);
	assert.match(t, /^tok-/);
	const form = new URLSearchParams(calls[0].init.body);
	assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
	const [h, b, s] = form.get('assertion').split('.');
	const claims = JSON.parse(Buffer.from(b, 'base64url'));
	assert.equal(JSON.parse(Buffer.from(h, 'base64url')).alg, 'RS256');
	assert.equal(claims.iss, 'push@demo-proj.iam.gserviceaccount.com'); assert.equal(claims.scope, 'https://www.googleapis.com/auth/firebase.messaging'); assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
	assert.ok(await c.subtle.verify('RSASSA-PKCS1-v1_5', rsa.publicKey, Buffer.from(s, 'base64url'), Buffer.from(h + '.' + b)));
	const n = calls.length; assert.equal(await fcmAccessToken(JSON.parse(SA), KV, fakeFetch), t); assert.equal(calls.length, n);   // cached
	console.log('ok  service-account sign-in: valid RS256 JWT, correct scope, token cached');
}
// 2. sending: HTTP v1 data message, high priority, short life for calls
{
	const r = await fcmSend(SA, KV, { token: 'dev-token-' + 'x'.repeat(30), body: 'SEALED', kind: 'call' }, fakeFetch);
	assert.equal(r.ok, true);
	const last = calls.at(-1); assert.equal(last.url, 'https://fcm.googleapis.com/v1/projects/demo-proj/messages:send');
	assert.match(last.init.headers.Authorization, /^Bearer tok-/);
	const m = JSON.parse(last.init.body).message;
	assert.deepEqual(m.data, { body: 'SEALED', kind: 'call' }); assert.equal(m.android.priority, 'HIGH'); assert.equal(m.android.ttl, '45s'); assert.ok(!m.notification, 'data only: the app builds the notification itself');
	await fcmSend(SA, KV, { token: 't'.repeat(30), body: 'x', kind: 'msg' }, fakeFetch); assert.equal(JSON.parse(calls.at(-1).init.body).message.android.ttl, '86400s');
	sendStatus = 404; sendText = JSON.stringify({ error: { details: [{ errorCode: 'UNREGISTERED' }] } });
	const gone = await fcmSend(SA, KV, { token: 't'.repeat(30), body: 'x', kind: 'msg' }, fakeFetch); assert.deepEqual([gone.ok, gone.gone], [false, true]);
	sendStatus = 500; sendText = 'boom'; const bad = await fcmSend(SA, KV, { token: 't'.repeat(30), body: 'x', kind: 'msg' }, fakeFetch); assert.deepEqual([bad.ok, bad.gone], [false, false]);
	sendStatus = 401; sendText = ''; await fcmSend(SA, KV, { token: 't'.repeat(30), body: 'x', kind: 'msg' }, fakeFetch); assert.equal(await KV.get('fcm:access-token'), null);   // revoked token is dropped
	sendStatus = 200;
	console.log('ok  FCM send: data-only high priority, ttl by kind, dead token detected, revoked sign-in dropped');
}
// 3. /api/push with an Android device
{
	const sentFcm = []; let fcmResult = { ok: true, status: 200, gone: false };
	const env = { PUSH_KV: KV, VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_JWK: '{}' };
	const handler = makeHandler({ verify: async (r) => ({ 'Bearer bob': 'bob-uid-22', 'Bearer alice': 'alice-uid-1' })[r.headers.get('Authorization')] || null, fcm: async (sa, kv, msg) => { sentFcm.push(msg); return fcmResult; } });
	const call = async (action, method, auth, body, qs = '', e = env) => { const r = await handler({ request: new Request('https://x.test/api/push/' + action + qs, { method, headers: { ...(auth ? { Authorization: 'Bearer ' + auth } : {}), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env: e, params: { action } }); return { status: r.status, data: await r.json() }; };
	const dev = { fcmToken: 'cXyZ:' + 'A'.repeat(60), p256dh: 'B'.repeat(87), auth: 'C'.repeat(22) };
	assert.equal((await call('config', 'GET')).data.native, false);
	assert.equal((await call('config', 'GET', null, null, '', { ...env, FCM_SERVICE_ACCOUNT: SA })).data.native, true);
	const withSa = { ...env, FCM_SERVICE_ACCOUNT: SA };
	assert.equal((await call('subscribe', 'POST', 'bob', { native: dev })).status, 503);                                   // not set up
	assert.equal((await call('subscribe', 'POST', null, { native: dev }, '', withSa)).status, 401);
	assert.equal((await call('subscribe', 'POST', 'bob', { native: { ...dev, p256dh: 'B'.repeat(86) } }, '', withSa)).status, 400);   // wrong key length
	assert.equal((await call('subscribe', 'POST', 'bob', { native: { ...dev, auth: 'C'.repeat(21) } }, '', withSa)).status, 400);
	assert.equal((await call('subscribe', 'POST', 'bob', { native: { ...dev, fcmToken: 'short' } }, '', withSa)).status, 400);
	const ok = await call('subscribe', 'POST', 'bob', { native: dev }, '', withSa); assert.equal(ok.status, 200);
	const keys = (await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data;
	assert.equal(keys.keys.length, 1); assert.equal(keys.keys[0].p256dh, dev.p256dh); assert.ok(!JSON.stringify(keys).includes(dev.fcmToken), 'the device token stays on the server');
	const id = keys.keys[0].id;
	const r1 = await call('send', 'POST', 'alice', { to: 'bob-uid-22', id, body: 'Zm9v', kind: 'call' }, '', withSa);
	assert.equal(r1.status, 202); assert.deepEqual(sentFcm[0], { token: dev.fcmToken, body: 'Zm9v', kind: 'call' });
	assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id, body: 'a'.repeat(3100) }, '', withSa)).status, 413);   // too big for FCM
	assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id, body: 'Zm9v' })).status, 503);               // secret removed
	fcmResult = { ok: false, status: 502, gone: false }; assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id, body: 'Zm9v' }, '', withSa)).status, 502);
	fcmResult = { ok: false, status: 404, gone: true };
	assert.equal((await call('send', 'POST', 'alice', { to: 'bob-uid-22', id, body: 'Zm9v' }, '', withSa)).status, 410);
	assert.equal((await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data.keys.length, 0);                      // forgotten
	await call('subscribe', 'POST', 'bob', { native: dev }, '', withSa);
	await call('subscribe', 'DELETE', 'bob', { fcmToken: dev.fcmToken });
	assert.equal((await call('keys', 'GET', 'alice', null, '?uid=bob-uid-22')).data.keys.length, 0);                      // removed by token
	console.log('ok  /api/push native devices: validation, 503 when unset, keys hide the token, send via FCM, 413/410/502, delete by token');
}
