// GET /api/turn: the TURN relay for signed-in ChatRooms users. The repository is public, so the values live in the
// Pages secrets TURN_USERNAME and TURN_CREDENTIAL (TURN_URL is optional). Without them the list is empty.
// These are fixed credentials: a signed-in user can copy them, so replace them if the monthly allowance drains.
import * as jose from 'jose';

const JWKS = jose.createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const PROJECT = 'proelectriccoder';

async function verifyToken(request) {
	const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
	if (!token) return false;
	try {
		const { payload } = await jose.jwtVerify(token, JWKS, { issuer: `https://securetoken.google.com/${PROJECT}`, audience: PROJECT });
		return payload.firebase?.sign_in_provider !== 'password' || payload.email_verified === true;
	} catch { return false; }
}

// Any origin may ask (the Android app runs on localhost); the sign-in token is what grants access
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Cache-Control': 'no-store' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export function makeHandler(verify = verifyToken) {
	return async function handler({ request, env }) {
		if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
		if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
		if (!(await verify(request))) return json({ error: 'Sign in first' }, 401);
		if (!env.TURN_USERNAME || !env.TURN_CREDENTIAL) return json({ iceServers: [] });
		const url = env.TURN_URL || 'turn:free.expressturn.com:3478';
		return json({ iceServers: [{ urls: [url, `${url}?transport=tcp`], username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL }] });
	};
}

export const onRequest = makeHandler();
