// The leaderboard store, run on Node's own SQLite.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Getaway, BOT_CAP } from '../getaway.js';

const db = new DatabaseSync(':memory:');
const sql = { exec(q, ...args) { const rows = db.prepare(q).all(...args); return { toArray: () => rows }; } };
let time = Date.UTC(2027, 0, 1);
// the replay is tested on its own; here a game's "moves" are simply its finishing order
const g = new Getaway(sql, () => time, (n, seed, moves) => ({ order: moves }));

// against bots: one point per bot finishing behind, one use per game, capped per day
let s = g.start({ uid: 'a', name: 'Ann', n: 4 });
assert.ok(s.gid && Number.isInteger(s.seed));
assert.ok(g.finish({ uid: 'b', gid: s.gid, moves: [0] }).error);     // someone else's deal
assert.equal(s.hard, false);
assert.equal(g.start({ uid: 'h', name: 'Hal', n: 4, hard: true }).hard, true);
assert.equal(g.finish({ uid: 'a', name: 'Ann', gid: s.gid, moves: [0, 1, 2] }).points, 3);
assert.ok(g.finish({ uid: 'a', gid: s.gid, moves: [0, 1, 2] }).error);
s = g.start({ uid: 'a', name: 'Ann', n: 4 });
assert.equal(g.finish({ uid: 'a', gid: s.gid, moves: [1, 2, 3] }).points, 0);   // stuck with the pile
for (let i = 0; i < 30; i++) { s = g.start({ uid: 'a', n: 10 }); g.finish({ uid: 'a', gid: s.gid, moves: [0, 1, 2, 3, 4, 5, 6, 7, 8] }); }
assert.equal(g.board({ uid: 'a' }).me.points, BOT_CAP);

// online: two signed-in players and two bots; 5 for beating a player, 1 for a bot, only when they agree
const mid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
assert.ok(g.seat({ uid: 'b', name: 'Bea', mid, n: 4, seat: 0 }).ok);
assert.ok(g.seat({ uid: 'c', name: 'Cal', mid, n: 4, seat: 0 }).error);
assert.ok(g.seat({ uid: 'c', name: 'Cal', mid, n: 4, seat: 1 }).ok);
const order = [0, 2, 1];
assert.ok(g.result({ uid: 'b', mid, order }).pending);        // too soon
time += 60000;
assert.ok(g.result({ uid: 'b', mid, order }).pending);        // only one report
assert.ok(g.result({ uid: 'c', mid, order: [1, 0, 2] }).pending);   // they disagree
assert.equal(g.result({ uid: 'c', mid, order }).points, 1);   // Cal beat one bot
assert.equal(g.result({ uid: 'b', mid, order }).points, 7);   // Bea beat Cal and two bots
assert.equal(g.result({ uid: 'b', mid, order }).points, 7);   // asking again pays nothing more
assert.ok(g.result({ uid: 'x', mid, order }).error);

// the board has names and scores but no account ids, and a name can be removed
const board = g.board({ uid: 'b' });
assert.deepEqual(board.top.map(p => p.name), ['Ann', 'Bea', 'Cal']);
assert.ok(!JSON.stringify(board).includes('uid'));
assert.equal(board.me.rank, 2);
g.hide({ id: board.top[0].id });
assert.deepEqual(g.board({}).top.map(p => p.name), ['Bea', 'Cal']);
console.log('All passed');
