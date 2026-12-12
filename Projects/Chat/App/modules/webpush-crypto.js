// Web Push payload encryption (RFC 8291, "aes128gcm"), done by the SENDER's browser with the receiver's subscription keys.
// The server that relays the push only ever sees this ciphertext, never the message. Pure WebCrypto: no libraries.
const enc = new TextEncoder();
const b64uToBytes = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - s.length % 4) % 4); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
export const bytesToB64u = (b) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const concat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
const hkdf = async (ikm, salt, info, bytes) => {
	const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
	return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
};

export const MAX_PLAINTEXT = 3800;   // a push may carry about 4 KB in all

// plaintext: string. p256dh / auth: the receiver's subscription keys (base64url). Returns the request body (Uint8Array).
// `test` lets the RFC's published example be reproduced; leave it out in real use.
export async function encryptPush(plaintext, p256dh, auth, test = {}) {
	const data = typeof plaintext === 'string' ? enc.encode(plaintext) : plaintext;
	if (data.length > MAX_PLAINTEXT) throw new Error('push payload too large');
	const uaPublic = b64uToBytes(p256dh), authSecret = b64uToBytes(auth);
	if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length !== 16) throw new Error('invalid subscription keys');
	const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
	let asPair;
	if (test.privateKeyJwk) {
		const priv = await crypto.subtle.importKey('jwk', test.privateKeyJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
		const { d, ...pubJwk } = test.privateKeyJwk;
		asPair = { privateKey: priv, publicKey: await crypto.subtle.importKey('jwk', pubJwk, { name: 'ECDH', namedCurve: 'P-256' }, true, []) };
	} else asPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
	const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asPair.publicKey));
	const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPair.privateKey, 256));
	const ikm = await hkdf(secret, authSecret, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
	const salt = test.salt || crypto.getRandomValues(new Uint8Array(16));
	const cek = await hkdf(ikm, salt, enc.encode('Content-Encoding: aes128gcm\0'), 16);
	const nonce = await hkdf(ikm, salt, enc.encode('Content-Encoding: nonce\0'), 12);
	const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
	const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(data, new Uint8Array([2]))));   // 0x02: last (only) record
	const header = new Uint8Array(21 + 65); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65; header.set(asPublic, 21);
	return concat(header, cipher);
}
