// functions/api/getaway.js
// Getaway points and leaderboard. Scores live in the ReviewsDO Durable Object (workers/reviews/getaway.js).
//   GET    /api/getaway                      the top 20 (and your own place when a sign-in token is sent)
//   POST   /api/getaway {act:'start', n}     a new ranked game against bots: the server picks the deal
//   POST   /api/getaway {act:'finish', gid, moves}   the server replays the game from your moves and awards the points
//   POST   /api/getaway {act:'seat', mid, n, seat}   take your seat in an online game
//   POST   /api/getaway {act:'result', mid, order}   report how it ended; paid when the players agree
//   DELETE /api/getaway?id=3                 (admin) remove a name from the leaderboard
// Signed-in calls send the Firebase ID token as Authorization: Bearer. Anonymous guests cannot earn points.

import { hooks, isAdmin } from '../_lib/admin.js';
import { replay } from '../../Projects/Games/Cards/modules/replay.js';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, Authorization',
	'Access-Control-Max-Age': '86400'
};
const reply = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const MAX_MOVES = 4000;

// A public name: from the account when it has one, else what the player typed. Never an email address.
function publicName(payload, typed) {
	for (const n of [payload.name, typed]) {
		const clean = typeof n === 'string' ? n.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20) : '';
		if (clean && !clean.includes('@') && clean !== 'You') return clean;
	}
	return 'Player';
}
// The verified token of a real account (not an anonymous guest, not an unverified email), or null.
async function account(request) {
	const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
	if (!token || token.length > 4096) return null;
	const p = await hooks.verify(token);
	const provider = p?.firebase?.sign_in_provider;
	if (!p?.sub || provider === 'anonymous' || (provider === 'password' && p.email_verified !== true)) return null;
	return p;
}

export async function onRequest({ request, env }) {
	if (request.method === 'OPTIONS') return reply(null, 204);
	if (!env.REVIEWS_DO) return reply({ error: 'The leaderboard is not set up yet' }, 503);
	const stub = env.REVIEWS_DO.get(env.REVIEWS_DO.idFromName('reviews'));
	const store = async (action, body) => {
		const r = await stub.fetch('https://do/getaway/' + action, { method: 'POST', body: JSON.stringify(body) });
		if (!r.ok) return { error: 'The leaderboard is not set up yet', status: 503 };   // the store has not been redeployed
		return r.json();
	};
	const send = out => reply(out, out.error ? out.status || 400 : 200);
	const who = await account(request);

	if (request.method === 'GET') return send(await store('board', { uid: who?.sub || null }));
	if (request.method === 'DELETE') {
		if (!isAdmin(who, env)) return reply({ error: 'Not the admin' }, 403);
		return send(await store('hide', { id: new URL(request.url).searchParams.get('id') }));
	}
	if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
	if (!who) return reply({ error: 'Sign in to earn points' }, 401);
	if (Number(request.headers.get('content-length') || 0) > 40000) return reply({ error: 'Too large' }, 413);
	let b; try { b = await request.json(); } catch { b = null; }
	if (!b || typeof b !== 'object') return reply({ error: 'Send JSON' }, 400);
	const uid = who.sub, name = publicName(who, b.name);

	if (b.act === 'start') return send(await store('start', { uid, name, n: b.n }));
	if (b.act === 'finish') {
		if (!Array.isArray(b.moves) || b.moves.length > MAX_MOVES || !b.moves.every(m => typeof m === 'string')) return reply({ error: 'Bad moves' }, 400);
		const game = await store('game', { uid, gid: b.gid });
		if (game.error) return send(game);
		const played = replay(game.n, game.seed, b.moves);
		if (!played) return reply({ error: 'Those moves do not match the game' }, 400);
		return send(await store('finish', { uid, name, gid: b.gid, order: played.order }));
	}
	if (b.act === 'seat') return send(await store('seat', { uid, name, mid: b.mid, n: b.n, seat: b.seat }));
	if (b.act === 'result') return send(await store('result', { uid, mid: b.mid, order: b.order }));
	return reply({ error: 'Unknown action' }, 400);
}
