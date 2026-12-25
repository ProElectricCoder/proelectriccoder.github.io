// /api/getaway from request to leaderboard: the token check is replaced, the store is the real one on Node's SQLite.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../api/getaway.js';
import { hooks } from '../_lib/admin.js';
import { Getaway } from '../../workers/reviews/getaway.js';
import { createDeck, shuffle, deal } from '../../Projects/Games/Cards/modules/deck.js';
import { replay } from '../../Projects/Games/Cards/modules/replay.js';
import { seeded } from '../../Projects/Games/Cards/modules/rng.js';

const db = new DatabaseSync(':memory:');
const store = new Getaway({ exec(q, ...a) { const rows = db.prepare(q).all(...a); return { toArray: () => rows }; } });
const env = { REVIEWS_DO: { idFromName: x => x, get: () => ({ fetch: async (url, init) => new Response(JSON.stringify(store.handle(url.split('/getaway/')[1], JSON.parse(init.body)))) }) } };
hooks.verify = async t => ({ ann: { sub: 'u1', name: 'Ann', firebase: { sign_in_provider: 'google.com' } }, anon: { sub: 'u2', firebase: { sign_in_provider: 'anonymous' } } })[t.split('.')[0]] || null;
const ask = async (method, body, who) => {
	const r = await onRequest({ env, request: new Request('https://x/api/getaway', { method, headers: who ? { Authorization: `Bearer ${who}.b.c` } : {}, body: body && JSON.stringify(body) }) });
	return { status: r.status, ...(await r.json()) };
};

assert.equal((await ask('POST', { act: 'start', n: 4 })).status, 401);
assert.equal((await ask('POST', { act: 'start', n: 4 }, 'anon')).status, 401);
const game = await ask('POST', { act: 'start', n: 4 }, 'ann');
assert.equal(game.status, 200);

// find the moves a player could have made for that deal: try each held card until the replay accepts the list
const hand = deal(shuffle(createDeck(), seeded(game.seed)), 4)[0].map(c => c.id);
function solve(moves) {
	if (replay(4, game.seed, moves)) return moves;
	for (const c of createDeck()) {
		const next = [...moves, c.id];
		// a prefix is good when one more wrong card is still needed, i.e. this card was accepted
		if (accepted(next)) return solve(next);
	}
	return null;
}
// replay reads moves in order and fails at the first one that does not fit; probe how far it got with a counting list
function accepted(list) {
	let asked = 0;
	const probe = new Proxy(list, { get(t, k) { if (/^\d+$/.test(k)) asked = Math.max(asked, +k + 1); return t[k]; } });
	const out = replay(4, game.seed, probe);
	return !!out || asked > list.length;
}
const moves = solve([]);
assert.ok(moves && hand.length);
const spoiled = await ask('POST', { act: 'start', n: 4 }, 'ann');
assert.equal((await ask('POST', { act: 'finish', gid: spoiled.gid, moves: ['XX'] }, 'ann')).status, 400);
assert.equal((await ask('POST', { act: 'start', n: 4, hard: true }, 'ann')).hard, true);
const done = await ask('POST', { act: 'finish', gid: game.gid, moves }, 'ann');
assert.equal(done.status, 200);
assert.ok(Number.isInteger(done.points));
assert.equal((await ask('POST', { act: 'finish', gid: game.gid, moves }, 'ann')).status, 400);   // once only
const board = await ask('GET', null, 'ann');
assert.equal(board.status, 200);
assert.equal((await ask('DELETE', null, 'ann')).status, 403);
console.log('All passed');
