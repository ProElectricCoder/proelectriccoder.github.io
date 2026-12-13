// Who may use the Reviewer page and the admin side of /api/reviews: the person who signs in to ChatRooms (Firebase) with the
// account named in REVIEWS_ADMIN_EMAIL (verified email) or REVIEWS_ADMIN_UID. Both are plain variables, not secrets, and
// may hold several comma separated values. The Firebase ID token proves who is calling; the server checks it every time.
import * as jose from 'jose';

const JWKS = jose.createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const PROJECT = 'proelectriccoder';
export const COOKIE = 'rv';

// Tests replace hooks.verify; in production it checks the token's signature, issuer, audience and expiry against Google's keys.
export const hooks = {
	verify: async (token) => {
		try { return (await jose.jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT })).payload; }
		catch { return null; }
	}
};

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
export const adminConfigured = (env) => list(env.REVIEWS_ADMIN_EMAIL).length + list(env.REVIEWS_ADMIN_UID).length > 0;

export function isAdmin(payload, env) {
	if (!payload) return false;
	if (payload.sub && list(env.REVIEWS_ADMIN_UID).includes(String(payload.sub))) return true;
	const emails = list(env.REVIEWS_ADMIN_EMAIL).map((e) => e.toLowerCase());
	return payload.email_verified === true && !!payload.email && emails.includes(String(payload.email).toLowerCase());
}

export function cookieToken(request) {
	for (const part of (request.headers.get('Cookie') || '').split(';')) {
		const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
	}
	return '';
}
// The signed-in admin behind this request's cookie, or null
export async function sessionAdmin(request, env) {
	const t = cookieToken(request);
	if (!t || t.split('.').length !== 3) return null;
	const p = await hooks.verify(t);
	return isAdmin(p, env) ? p : null;
}
