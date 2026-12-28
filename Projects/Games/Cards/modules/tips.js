// ── Guided first game: one short tip at a time, when it first matters ──
// Shown until a first game has been finished, or until the player turns them off.
import * as Stats from './stats.js';
import { trickGetLeadSuit } from '../Bot.js';
import { SUIT_META } from './deck.js';

const KEY = 'getawayTips';
const seen = new Set();
let on = false;

const el = id => document.getElementById(id);
function off() { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } }

export function newGame() {
	seen.clear();
	on = !off() && Stats.read().games === 0;
	hide();
}
export function hide() { const box = el('tipBox'); if (box) box.hidden = true; }
export function stop() {
	on = false;
	try { localStorage.setItem(KEY, 'off'); } catch { /* storage blocked */ }
	hide();
}
function show(key, text) {
	if (!on || seen.has(key)) return;
	seen.add(key);
	const box = el('tipBox'); if (!box) return;
	el('tipText').textContent = text;
	box.hidden = false;
}

// It is your turn: `legal` are the cards you may play.
export function turn(trick, legal) {
	if (trick.isFirstTrick) show('open', 'The goal: get rid of all your cards. This first trick is thrown away, so play any of the bright cards.');
	else if (!trick.plays.length) show('lead', 'You lead: play any card. The others must follow its suit if they can.');
	else {
		const suit = trickGetLeadSuit(trick);
		if (legal.some(c => c.suit === suit)) show('follow', `Follow the ${SUIT_META[suit].name}. If someone after you has none, whoever played the highest one takes the pile, so low cards are safer.`);
		else show('cut', `You have no ${SUIT_META[suit].name}, so throw anything. The highest card of that suit takes the pile: a good chance to get rid of a high card.`);
	}
}
export function pickup(mine) {
	show(mine ? 'mine' : 'theirs', mine ? 'You took the pile, because you had the highest card of the led suit when someone could not follow.'
		: 'Someone could not follow suit, so the player with the highest card of that suit took the pile.');
}
export function escaped() { show('out', 'You are out of cards, so you got away. The last player left holding cards loses.'); }
export function finish() { if (on) stop(); }
