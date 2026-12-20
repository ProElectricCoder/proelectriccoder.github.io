// Firebase Cloud Messaging (HTTP v1) for the ChatRooms Android app.
// The message body is already sealed by the sender (RFC 8291), so FCM and this server only see ciphertext.
// Needs the secret FCM_SERVICE_ACCOUNT: the JSON key of a Firebase service account that may send messages.
const enc = new TextEncoder();
const b64u = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const pemToDer = (pem) => Uint8Array.from(atob(pem.replace(/-----[A-Z ]+-----|\s/g, '')), (c) => c.charCodeAt(0));
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TOKEN_KEY = 'fcm:access-token';

// OAuth access token for the service account (cached in KV for just under its one-hour life)
export async function fcmAccessToken(sa, kv, fetchFn = fetch) {
	const cached = await kv.get(TOKEN_KEY);
	if (cached) return cached;
	const now = Math.floor(Date.now() / 1000);
	const head = b64u(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
	const claims = b64u(enc.encode(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })));
	const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
	const sig = b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(head + '.' + claims)));
	const res = await fetchFn('https://oauth2.googleapis.com/token', {
		method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claims + '.' + sig,
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok || !data.access_token) throw new Error('FCM sign-in failed');
	await kv.put(TOKEN_KEY, data.access_token, { expirationTtl: 3000 });
	return data.access_token;
}

// Send one data message to one device. Returns { ok, status, gone }: gone means the token is dead and should be forgotten.
export async function fcmSend(serviceAccountJson, kv, { token, body, kind }, fetchFn = fetch) {
	const sa = JSON.parse(serviceAccountJson);
	const at = await fcmAccessToken(sa, kv, fetchFn);
	const res = await fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
		method: 'POST', headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' },
		body: JSON.stringify({ message: { token, data: { body, kind }, android: { priority: 'HIGH', ttl: kind === 'call' ? '45s' : '86400s' } } }),
	});
	if (res.status === 401) await kv.delete(TOKEN_KEY);   // the cached token was revoked: the next send fetches a new one
	const text = res.ok ? '' : await res.text().catch(() => '');
	return { ok: res.ok, status: res.status, gone: res.status === 404 || /UNREGISTERED|not a valid FCM registration token/i.test(text) };
}
