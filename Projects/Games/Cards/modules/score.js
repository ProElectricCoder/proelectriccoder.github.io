// The page's side of the leaderboard. Every call may fail (offline, not signed in, not set up): the game never waits on it.
import * as Auth from './auth.js';
import { playerName } from './name.js';
import * as Stats from './stats.js';
import { isBadName } from './filter.js';
import { rankFor, progressText } from './ranks.js';
import { ICON } from './icons.js';

const onSite = /(^|\.)proelectriccoder\.pages\.dev$|^localhost$|^127\./.test(location.hostname);
const API = (onSite ? '' : 'https://proelectriccoder.pages.dev') + '/api/getaway';

export { onSite };

async function call(body, { method = 'POST', timeout = 8000 } = {}) {
	const headers = {};
	if (Auth.isRealUser()) headers.Authorization = 'Bearer ' + await Auth.getIdToken();
	if (body) headers['Content-Type'] = 'application/json';
	const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeout);
	try {
		const r = await fetch(API, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: stop.signal });
		const out = await r.json().catch(() => ({ error: 'The leaderboard is unavailable' }));
		return r.ok ? out : { error: out.error || 'The leaderboard is unavailable' };
	} catch { return { error: 'Could not reach the leaderboard' }; }
	finally { clearTimeout(timer); }
}

// Your points, for the rank shown at the table. null when signed out or not on the board yet.
let points = null;
export const myPoints = () => Auth.isRealUser() ? points : null;
export async function loadMyPoints() {
	points = null;
	if (!Auth.isRealUser()) return;
	const out = await call(null, { method: 'GET' });
	points = out.me?.points || null;
}

// The line under the standings when a game ends.
let note = '';
export function show(text) {
	if (text !== undefined) note = text;
	const el = document.getElementById('scoreLine');
	if (el) el.textContent = note;
}
function showAward(out) {
	if (out.error) show(out.error);
	else if (out.points) {
		points = out.total;
		const rank = rankFor(out.total);
		const up = rank.name !== rankFor(out.total - out.points).name;
		show(`+${out.points} leaderboard points (${out.total} in all). ` + (up ? `Rank up: ${rank.name}!` : progressText(out.total)));
	} else show(out.capped ? 'Daily limit for points against bots reached.' : 'No points this time.');
}

// ── The invite link's preview card: signed stats, fetched when a lobby opens so that copying stays instant ──
let card = '', cardFor = 0;
export const inviteCard = () => card;
export async function prepareInvite() {
	const mine = ++cardFor;
	card = '';
	if (!Auth.isRealUser()) return;
	const out = await call({ act: 'invite', name: playerName(document.getElementById('onlineNameInput')?.value) });
	if (mine === cardFor) card = out.s || '';
}

// ── Against bots: the server picks the deal and later replays it ──
export async function startSolo(n, name, hard = false) {
	if (!Auth.isRealUser()) return null;
	name = playerName(name);
	const out = await call({ act: 'start', n, name, hard }, { timeout: 3000 });
	// `hard` is echoed by the server: without it the server could not check this game, so it is not ranked
	return out.error || out.hard !== hard ? null : { gid: out.gid, seed: out.seed, name, moves: [], sent: false };
}
export async function finishSolo(game) {
	if (!game || game.sent) return;
	game.sent = true;
	show('Checking your game…');
	showAward(await call({ act: 'finish', gid: game.gid, name: game.name, moves: game.moves }));
}

// ── Online: take a seat at the deal, report at the end ──
let seated = null;   // the match this account holds a seat in
export function newMatchId() { return crypto.randomUUID(); }
export async function takeSeat(mid, n, seat, name) {
	seated = null; show('');
	if (!mid) return;
	if (!Auth.isRealUser()) { show('Sign in to earn leaderboard points.'); return; }
	const promise = call({ act: 'seat', mid, n, seat, name }).then(out => !out.error);
	seated = { mid, promise };
}
export async function reportMatch(mid, order) {
	const s = seated;
	if (!s || s.mid !== mid || !await s.promise) return;
	show('Waiting for the other players’ results…');
	// paid once enough signed-in players report the same result, so ask a few times
	for (let tries = 0; tries < 5 && seated === s; tries++) {
		const out = await call({ act: 'result', mid, order });
		if (!out.pending) return showAward(out);
		await new Promise(r => setTimeout(r, 4000 + tries * 3000));
	}
	if (seated === s) show('Online games score when two signed-in players finish them.');
}

// ── The leaderboard itself ──
export async function openBoard() {
	const modal = document.getElementById('boardModal'), list = document.getElementById('boardList'), mine = document.getElementById('boardMe');
	modal.classList.add('open');
	list.textContent = 'Loading…'; mine.textContent = '';
	const out = await call(null, { method: 'GET' });
	list.textContent = '';
	if (out.error) { list.textContent = out.error; return; }
	if (!out.top.length) list.textContent = 'No scores yet. Be the first.';
	out.top.forEach((p, i) => {
		const li = document.createElement('li');
		if (out.me && p.id === out.me.id) li.className = 'me';
		for (const [cls, text] of [['b-rank', i + 1], ['b-name', isBadName(p.name) ? 'Player' : p.name], ['b-games', `${p.wins}/${p.games}`], ['b-points', p.points]]) {
			const span = document.createElement('span'); span.className = cls; span.textContent = text; li.appendChild(span);
		}
		// the rank goes under the name
		const rank = rankFor(p.points), line = document.createElement('small');
		line.className = 'b-tier tier-' + rank.tier;
		line.innerHTML = ICON[rank.tier];
		line.append(' ' + rank.value);
		line.setAttribute('aria-label', `${rank.tier} ${rank.value}`);
		li.querySelector('.b-name').appendChild(line);
		list.appendChild(li);
	});
	mine.textContent = out.me ? `You are #${out.me.rank} with ${out.me.points} points. ${progressText(out.me.points)}.` : Auth.isRealUser() ? 'Finish a game to get on the board.' : 'Sign in to get on the board.';
}
export function closeBoard() { document.getElementById('boardModal').classList.remove('open'); }

// ── Your stats (modules/stats.js) ──
export function openStats() {
	const s = Stats.read(), list = document.getElementById('statsList');
	const rate = s.games ? Math.round(100 * s.out / s.games) + '%' : '—';
	list.innerHTML = [['Games played', s.games], ['Times you got away', s.out], ['Escape rate', rate], ['Current streak', s.streak], ['Best streak', s.best]]
		.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
	const mine = myPoints();
	document.getElementById('statsRank').textContent = mine ? `Leaderboard: ${mine} points. ${progressText(mine)}.` : '';
	document.getElementById('statsModal').classList.add('open');
}
export function closeStats() { document.getElementById('statsModal').classList.remove('open'); }
