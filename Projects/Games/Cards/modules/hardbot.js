// The "Hard" bot. It does not peek: it knows its own cards, the cards that have left the game, the cards on the table and
// how many cards each player holds. It deals the unseen cards at random many times, plays each of its options out to the
// end with everyone else using the normal bot (Bot.js), and picks the card that leaves it stuck least often.
// All randomness comes from `rand`, so the server can replay a game and get the same moves.
import { createDeck, shuffle } from './deck.js';
import { getBotMove } from '../Bot.js';
import { getLegalMoves, isTrickComplete, evaluateTrickOutcome } from './rules.js';

export const BUDGET = 400;        // play-outs per decision, shared between the cards it could play
const MIN_DEALS = 8;
const MAX_TRICKS = 60;            // a play-out this long is judged by who holds the most cards

// Plays `first`, then lets normal bots finish the game. Returns how bad that ended for `me` (0 = out, 1 = left stuck).
function playOut(hands, table, seat, first, me, rand) {
	const n = hands.length, penalized = [];
	let { trick, order, turn } = table, card = first;
	for (let tricks = 0; ; ) {
		const hand = hands[seat];
		if (!card) {
			const legal = getLegalMoves(hand, trick, trick.isFirstTrick);
			card = tricks > 25 && rand() < 0.2 ? legal[Math.floor(rand() * legal.length)]     // breaks endless loops
				: getBotMove(hand, trick, trick.isFirstTrick, turn === order.length - 1, penalized[seat], legal) || legal[0];
		}
		hand.splice(hand.indexOf(card), 1);
		trick.plays.push({ playerIdx: seat, card });
		card = null;
		if (!isTrickComplete(trick, order.length, trick.isFirstTrick)) { seat = order[++turn]; continue; }

		const outcome = evaluateTrickOutcome(trick, trick.isFirstTrick);
		for (const p of trick.plays) if (!(outcome.action === 'PICKUP' && p.playerIdx === outcome.victimIdx)) penalized[p.playerIdx] = null;
		if (outcome.action === 'PICKUP') {
			const culprit = trick.plays.find(p => p.playerIdx === outcome.victimIdx).card;
			(penalized[outcome.victimIdx] ||= new Set()).add(culprit.id);
			hands[outcome.victimIdx].push(...outcome.pileToPickup);
		}
		if (!hands[me].length) return 0;
		let holding = 0;
		for (let s = 0; s < n; s++) if (hands[s].length) holding++;
		if (holding <= 1) return 1;
		if (++tricks >= MAX_TRICKS) return hands[me].length >= Math.max(...hands.map(h => h.length)) ? 1 : 0.5;

		let leader = outcome.nextLeaderIdx;
		while (!hands[leader].length) leader = (leader + 1) % n;
		order = [];
		for (let i = 0; i < n; i++) if (hands[(leader + i) % n].length) order.push((leader + i) % n);
		trick = { plays: [], isFirstTrick: false };
		turn = 0; seat = leader;
	}
}

// hands: every seat's cards (only the lengths of the others are used). gone: ids of cards discarded for good.
export function getHardMove({ hands, seat, trick, order, turn, gone, rand }, budget = BUDGET) {
	const hand = hands[seat];
	const legal = getLegalMoves(hand, trick, trick.isFirstTrick);
	if (legal.length === 1) return legal[0];
	const known = new Set([...hand, ...trick.plays.map(p => p.card)].map(c => c.id));
	const unseen = createDeck().filter(c => !known.has(c.id) && !gone.has(c.id));
	const bad = legal.map(() => 0);
	const deals = Math.max(MIN_DEALS, Math.floor(budget / legal.length));
	for (let d = 0; d < deals; d++) {
		const pool = shuffle(unseen, rand);
		let at = 0;
		const dealt = hands.map((h, i) => (i === seat ? h : pool.slice(at, at += h.length)));
		legal.forEach((card, m) => {
			const copy = dealt.map(h => h.slice());
			bad[m] += playOut(copy, { trick: { plays: trick.plays.slice(), isFirstTrick: trick.isFirstTrick }, order, turn }, seat, card, seat, rand);
		});
	}
	return legal[bad.indexOf(Math.min(...bad))];
}
