// ── Your own numbers, kept on this device: bots and online games alike ──
const KEY = 'getawayStats';
let memory = { games: 0, out: 0, streak: 0, best: 0, last: null };   // used as is when storage is blocked
let game = null, counted = false;

export function read() {
	try { memory = { ...memory, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* storage blocked */ }
	return memory;
}
// A new table is drawn. An online game has an id, so that rejoining it cannot count it twice.
export function begin(id) { game = id || null; counted = false; }
export function record(escaped) {
	const s = read();
	if (counted || (game && s.last === game)) return;
	counted = true;
	s.games++;
	if (escaped) { s.out++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
	s.last = game;
	try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked */ }
}
