// Tests for the new-review push alerts. Run: node functions/tests/review-alerts.test.mjs
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const A = await import('../_lib/review-alerts.js');

const kvStore = new Map();
const kv = { async get(k) { return kvStore.get(k) ?? null; }, async put(k, v) { kvStore.set(k, v); }, async delete(k) { kvStore.delete(k); },
	async list({ prefix }) { return { keys: [...kvStore.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; } };
const b64u = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const env = { PUSH_KV: kv, VAPID_PUBLIC_KEY: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', vapid.publicKey))), VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)) };
const device = async (host = 'fcm.googleapis.com', path = 'abc') => {
	const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
	return { endpoint: `https://${host}/wpush/v2/${path}`, keys: { p256dh: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } };
};

ok(A.pushReady(env) && !A.pushReady({}) && !A.pushReady({ ...env, PUSH_KV: undefined }), 'push is ready only when the KV namespace and both VAPID secrets exist');

// subscriptions
ok((await A.saveSubscription(env, { endpoint: 'https://evil.example/x', keys: { p256dh: 'a', auth: 'b' } })).error, 'a delivery address that is not a push service is refused');
ok((await A.saveSubscription(env, { endpoint: 'http://fcm.googleapis.com/x', keys: { p256dh: 'a', auth: 'b' } })).error, 'plain http is refused');
ok((await A.saveSubscription(env, { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'not base64!', auth: 'b' } })).error, 'bad keys are refused');
const d1 = await device(); ok((await A.saveSubscription(env, d1)).ok && await A.subscriptionCount(env) === 1, 'a valid subscription is saved');
await A.saveSubscription(env, d1); ok(await A.subscriptionCount(env) === 1, 'the same device twice is stored once');
for (let i = 0; i < 7; i++) await A.saveSubscription(env, await device('updates.push.services.mozilla.com', 'n' + i));
ok(await A.subscriptionCount(env) === 5, 'only the newest five devices are kept');
await A.removeSubscription(env, d1.endpoint);

// text
const t = A.alertText({ product: 'ampere', stars: 4, text: 'Crashes   on\nstart', private: false });
ok(t.title === 'New review: ampere ★★★★☆' && t.body === 'Crashes on start', 'title has the product and stars; body is a tidy excerpt');
ok(A.alertText({ product: 'ampere', stars: 2, text: 'secret words', private: true }).body === '(private) secret words', 'the owner sees a private review too, marked (private)');
ok(A.alertText({ product: 'ampere', stars: 2, text: '', private: true }).body === '(private) Stars only, no written review.', 'a private review with no words says so');
ok(A.alertText({ product: 'a', stars: 5, text: 'x'.repeat(500) }).body.length <= 120 && A.alertText({ product: 'a', stars: 5, text: 'x'.repeat(500), private: true }).body.length <= 132, 'long reviews are cut');
ok(A.alertText({ product: 'a', stars: 9, text: '' }).title.endsWith('★★★★★') && A.alertText({ product: 'a', stars: 'x' }).title.includes('★'), 'odd star values stay within 1 to 5');
ok(A.alertText({ product: 'a', stars: 3, replaced: true }).title.startsWith('Updated review'), 'a changed review says so');
ok(!JSON.stringify(A.alertText({ product: 'a', stars: 3, email: 'me@x.com', text: 'hi' })).includes('me@x.com'), 'the email is never in the alert');

// sending
kvStore.clear(); const dA = await device('fcm.googleapis.com', 'A'), dB = await device('fcm.googleapis.com', 'B');
await A.saveSubscription(env, dA); await A.saveSubscription(env, dB);
const calls = [];
const send = async (url, init) => { calls.push({ url, init }); return { status: url.endsWith('/B') ? 410 : 201 }; };
const n = await A.notifyAdmin(env, { product: 'ampere', stars: 5, text: 'great' }, send);
ok(n === 1 && calls.length === 2, 'both devices are tried; one delivery is counted');
const first = calls.find((c) => c.url.endsWith('/A')).init;
ok(first.headers['Content-Encoding'] === 'aes128gcm' && /^vapid t=.+, k=/.test(first.headers.Authorization) && first.headers.TTL === '86400', 'the push is aes128gcm encrypted and signed with VAPID');
ok(first.body instanceof Uint8Array && first.body.length > 86, 'the body is the encrypted record');
ok(await A.subscriptionCount(env) === 1, 'a device that answered 410 (gone) is removed');
const failing = async () => { throw new Error('network'); };
ok(await A.notifyAdmin(env, { product: 'a', stars: 1 }, failing) === 0, 'an unreachable device does not throw');
ok(await A.notifyAdmin({}, { product: 'a', stars: 1 }, send) === 0, 'nothing happens when push is not set up');
// rate limit: 30 a hour
let sent = 0; const counting = async () => { sent++; return { status: 201 }; };
await A.saveSubscription(env, dA);
for (let i = 0; i < 40; i++) await A.notifyAdmin(env, { product: 'a', stars: 3 }, counting);
ok(sent <= 30 - 3 + 1 && sent > 0, `a flood of reviews is capped per hour (${sent} sent)`);

console.log(bad ? `\n${bad} FAILED` : '\nAll passed'); process.exit(bad ? 1 : 0);
