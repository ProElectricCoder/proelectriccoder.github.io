// ── Ranks ────────────────────────────────────────────────────────────
// Worked out from leaderboard points alone, so the store needs nothing new. The ranks are a deck of cards:
// ♣2 is the lowest, ♠A the highest; suits go clubs, diamonds, hearts, spades.
// Change the steps here and the game, the invite card and the link preview all follow.
const SUITS = [['Club', '♣', 10], ['Diamond', '♦', 20], ['Heart', '♥', 40], ['Spade', '♠', 80]];   // [suit, its character, points between its ranks]
const TEXT = '\uFE0E';   // asks for the plain character, never the emoji drawing
const VALUES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

export const RANKS = [];
let at = 0;
for (const [tier, suit, step] of SUITS) for (const value of VALUES) { RANKS.push({ tier, suit, value, name: suit + TEXT + value, from: at }); at += step; }

export function rankFor(points) {
	let i = 0;
	while (i + 1 < RANKS.length && points >= RANKS[i + 1].from) i++;
	const next = RANKS[i + 1] || null;
	return { ...RANKS[i], next, toNext: next ? next.from - points : 0 };
}
export const progressText = points => {
	const r = rankFor(points);
	return r.next ? `${r.name}, ${r.toNext} ${r.toNext === 1 ? 'point' : 'points'} to ${r.next.name}` : `${r.name}, the top rank`;
};
