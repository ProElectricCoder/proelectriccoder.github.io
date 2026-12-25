// Plays a solo-vs-bots game again from its seed and the player's moves, so the server can check the result itself.
// This must follow modules/game.js step for step (tests/replay.test.mjs plays both and compares).
import { createDeck, shuffle, deal } from './deck.js';
import { getBotMove } from '../Bot.js';
import { getLegalMoves, isTrickComplete, evaluateTrickOutcome } from './rules.js';
import { seeded } from './rng.js';
import { getHardMove } from './hardbot.js';

const TRICK_CAP = 3000;

// The player is seat 0 and `moves` are the ids of the cards they played, in order.
// Returns { order } (seats in finishing order), or null if the moves do not fit this deal. It stops as soon as the
// player is out, since everyone still holding cards then finishes behind them.
export function replay(numPlayers, seed, moves, hard = false) {
	const rand = seeded(seed);
	const hands = deal(shuffle(createDeck(), rand), numPlayers);
	const penalized = new Map(), seen = new Set(), gone = new Set(), order = [];
	let leader = hands.findIndex(h => h.some(c => c.id === 'S14'));
	let trickNumber = 1, used = 0;
	let trick = { plays: [], isFirstTrick: true };
	const stateRepeats = () => {
		const h = leader + '|' + trick.isFirstTrick + '|' + hands.map(x => x.map(c => c.id).sort().join(',')).join('#');
		const repeat = seen.has(h); seen.add(h); return repeat;
	};
	let cycle = stateRepeats();

	for (;;) {
		const active = [];
		for (let i = 0; i < numPlayers; i++) { const s = (leader + i) % numPlayers; if (hands[s].length) active.push(s); }
		for (let turn = 0; ; turn++) {
			const seat = active[turn], hand = hands[seat];
			const legal = getLegalMoves(hand, trick, trick.isFirstTrick);
			let card;
			if (seat === 0) {
				card = legal.find(c => c.id === moves[used]);
				if (!card) return null;
				used++;
			} else {
				card = cycle ? legal[Math.floor(rand() * legal.length)]
					: hard ? getHardMove({ hands, seat, trick, order: active, turn, gone, rand })
					: getBotMove(hand, trick, trick.isFirstTrick, turn === active.length - 1, penalized.get(seat), legal);
				if (!card) card = hand[0];
			}
			hand.splice(hand.findIndex(c => c.id === card.id), 1);
			trick.plays.push({ playerIdx: seat, card });
			if (isTrickComplete(trick, active.length, trick.isFirstTrick)) break;
		}

		const outcome = evaluateTrickOutcome(trick, trick.isFirstTrick);
		for (const p of trick.plays) if (!(outcome.action === 'PICKUP' && p.playerIdx === outcome.victimIdx)) penalized.delete(p.playerIdx);
		if (outcome.action === 'PICKUP') {
			const culprit = trick.plays.find(p => p.playerIdx === outcome.victimIdx).card;
			if (!penalized.has(outcome.victimIdx)) penalized.set(outcome.victimIdx, new Set());
			penalized.get(outcome.victimIdx).add(culprit.id);
			hands[outcome.victimIdx].push(...outcome.pileToPickup);
		} else {
			for (const p of trick.plays) gone.add(p.card.id);
		}
		for (let s = 0; s < numPlayers; s++) if (!hands[s].length && !order.includes(s)) order.push(s);
		if (order.includes(0) || hands.filter(h => h.length).length <= 1 || trickNumber >= TRICK_CAP) return used === moves.length ? { order } : null;

		leader = outcome.nextLeaderIdx;
		while (!hands[leader].length) leader = (leader + 1) % numPlayers;
		trickNumber++;
		trick = { plays: [], isFirstTrick: false };
		cycle = stateRepeats();
	}
}
