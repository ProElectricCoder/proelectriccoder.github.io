// Leaderboard points. Used by the server; the page only shows what the server answers.
// You score for every opponent who finishes behind you: 5 for a signed-in player, 1 for a bot (or an unsigned guest).
export const REAL_POINTS = 5;
export const BOT_POINTS = 1;

// order: seat numbers in the order they got rid of their cards; seats not in it are still holding cards.
export function pointsFor(numPlayers, order, me, isReal = () => false) {
	const mine = order.indexOf(me);
	if (mine < 0) return 0;
	let points = 0;
	for (let seat = 0; seat < numPlayers; seat++) {
		if (seat === me) continue;
		const place = order.indexOf(seat);
		if (place < 0 || place > mine) points += isReal(seat) ? REAL_POINTS : BOT_POINTS;
	}
	return points;
}
