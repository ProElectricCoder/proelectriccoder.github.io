// ── Ranks ────────────────────────────────────────────────────────────
// Worked out from leaderboard points alone, so the store needs nothing new. Lowest first: Ace 1 to Spade 5.
// Change the steps here and the game, the invite card and the link preview all follow.
const TIERS = [['Ace', 10], ['Club', 25], ['Diamond', 50], ['Heart', 100], ['Spade', 200]];   // [name, points between its levels]
export const LEVELS = 5;

export const RANKS = [];
let at = 0;
for (const [tier, step] of TIERS) for (let level = 1; level <= LEVELS; level++, at += step) RANKS.push({ tier, level, name: `${tier} ${level}`, from: at });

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
