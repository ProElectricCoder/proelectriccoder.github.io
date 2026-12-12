// VAPID (RFC 8292): proves to the push service (Google, Mozilla, Apple) that a push comes from this site's server.
// Needs the site's key pair, made once with tools/gen-vapid.js and stored as Cloudflare secrets.
const enc = new TextEncoder();
const b64u = (b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

// privateJwk: the ECDSA P-256 private key as a JSON string. Returns the Authorization header value.
export async function vapidAuthorization(endpoint, subject, publicKey, privateJwk) {
	const aud = new URL(endpoint).origin;
	const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
	const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
	const key = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
	const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));   // WebCrypto gives the raw r||s form JWT wants
	return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}
