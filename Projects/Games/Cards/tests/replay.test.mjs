// The server checks a game against bots by playing it again (modules/replay.js). This plays many games through the
// real modules/game.js, with the screen and network stubbed out, and checks both end in the same finishing order.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'getaway-'));
fs.cpSync(path.join(src, 'modules'), path.join(tmp, 'modules'), { recursive: true });
fs.copyFileSync(path.join(src, 'Bot.js'), path.join(tmp, 'Bot.js'));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
const stub = (file, names) => fs.writeFileSync(path.join(tmp, 'modules', file), names.map(n => `export function ${n}() {}`).join('\n'));
stub('render.js', ['renderTable', 'renderLog', 'setActiveSeat', 'setHeaderStatus', 'renderHumanHand', 'setPrompt', 'animatePlay', 'animatePickup', 'animateDiscard', 'refreshBoard', 'showGameOver', 'startClock', 'stopClock']);
stub('net.js', ['broadcast', 'sendTo']);
stub('ui.js', ['showGameScreen']);
fs.writeFileSync(path.join(tmp, 'modules', 'score.js'), `export let next = null; export const state = {};
export function deal(seed) { next = seed; }
export async function startSolo() { return (state.game = { seed: next, moves: [] }); }
export function finishSolo() {} export function myPoints() { return null; } export function show() {} export function newMatchId() {} export function takeSeat() {} export function reportMatch() {}`);

const queue = [];
globalThis.setTimeout = fn => { queue.push(fn); return 0; };
globalThis.firebase = { auth: () => ({ currentUser: null }) };

const load = f => import(pathToFileURL(path.join(tmp, f)).href);
const Game = await load('modules/game.js'), Score = await load('modules/score.js');
const { S } = await load('modules/state.js'), { getLegalMoves } = await load('modules/rules.js');
const { replay } = await load('modules/replay.js');

let games = 0, escaped = 0, slowest = 0;
for (let seed = 1; seed <= 400; seed++) {
	const n = 3 + seed % 8;
	Score.deal(seed);
	const hard = seed % 40 === 1;   // the Hard bot takes much longer to play, so fewer games
	await Game.startLocalGame(n, 'Test', hard);
	for (let steps = 0; S.phase !== 'gameOver'; steps++) {
		assert.ok(steps < 100000, 'game did not end, seed ' + seed);
		if (queue.length) { queue.shift()(); continue; }
		const legal = getLegalMoves(S.players[0].hand, S.trick, S.trick.isFirstTrick);
		Game.humanPlayById(legal[(seed * 7 + steps) % legal.length].id);
	}
	queue.length = 0;
	const moves = Score.state.game.moves;
	const full = S.finishOrder.map(f => f.idx), me = full.indexOf(0);
	const started = performance.now();
	const order = replay(n, seed, moves, hard)?.order;
	if (hard) slowest = Math.max(slowest, performance.now() - started);
	// the replay stops once the player is out; several seats can finish on that same trick
	assert.deepEqual(order, me < 0 ? full : full.slice(0, order.length), 'seed ' + seed);
	assert.equal(order.indexOf(0), me, 'seed ' + seed);
	// a changed or cut-off list of moves is refused
	assert.equal(replay(n, seed, moves.slice(0, -1), hard), null);
	assert.equal(replay(n, seed, [...moves, 'S2'], hard), null);
	games++; if (S.finishOrder.some(f => f.idx === 0)) escaped++;
}
fs.rmSync(tmp, { recursive: true, force: true });
assert.ok(escaped > 0);
console.log(`All passed (${games} games replayed, the player escaped ${escaped}; slowest Hard replay ${Math.round(slowest)} ms)`);
