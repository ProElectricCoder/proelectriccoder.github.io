// ── Quick Join: join an open room, or open one and wait a minute ──────────
// No account needed: the first player to press Quick Join hosts a room as a guest, everyone who presses it in the next
// minute lands in that room, and bots take the empty seats when the countdown ends (or at once when it fills up).
import { S, pushLog } from './state.js';
import * as Auth from './auth.js';
import * as Net from './net.js';
import * as Lobby from './lobby.js';
import * as Guest from './guest-client.js';
import * as Render from './render.js';
import * as UI from './ui.js';
import * as RoomDirectory from './room-directory.js';
import { startLocalGame } from './game.js';

export const WAIT_SECS = 60;
export const SEATS = 4;
const REPLY_MS = 7000;   // a room whose host does not answer in this time is treated as gone

let run = 0;             // bumped by cancel(): anything still running for an older run stops
let ticker = 0;
let setRole = () => {};
let hostName = '';

export function cancel() { run++; clearInterval(ticker); ticker = 0; }

export async function start(name, onRole) {
	setRole = onRole;
	cancel();
	hostName = name;
	const mine = run;
	await Auth.ensureGuestAuth();
	const skip = new Set();
	const rooms = await openRooms();
	for (const room of rooms.slice(0, 3)) {
		if (mine !== run) return;
		if (await tryJoin(room.roomId, name, mine, skip)) return;
	}
	if (mine === run) await host(name, mine, skip);
}

async function openRooms() {
	try { return await RoomDirectory.findOpenRooms(); }
	catch (e) { console.warn('[QuickMatch] could not list rooms:', e); return []; }
}

// Resolves true once the host has seated us. A full, dead or already started room resolves false.
async function tryJoin(roomId, name, mine, skip) {
	skip.add(roomId);
	let seated = false, settle;
	const answer = new Promise(resolve => { settle = resolve; });
	const timer = setTimeout(() => settle(false), REPLY_MS);
	try {
		await Guest.joinHostedRoom(roomId, name, {
			onSeated() { seated = true; settle(true); },
			onFull() { settle(false); },
			onStartsIn(secs) { if (mine === run) countdown(secs, mine); },
			onLost() {
				if (mine !== run) return true;          // we left on purpose
				if (!seated) { settle(false); return true; }
				if (S.phase === 'playing' || S.phase === 'resolving' || S.phase === 'gameOver') return false;
				// the host left while we were still waiting: look again
				Net.disconnectNet(); setRole(null);
				start(name, setRole).catch(e => alert('Could not quick join: ' + e.message));
				return true;
			},
		});
		setRole('guest');
		const ok = await answer;
		if (!ok && mine === run) { Net.disconnectNet(); setRole(null); }
		return ok && mine === run;
	} catch (e) {
		console.warn('[QuickMatch] could not join', roomId, e);
		Net.disconnectNet(); setRole(null);
		return false;
	} finally {
		clearTimeout(timer);
	}
}

async function host(name, mine, skip) {
	const endsAt = Date.now() + WAIT_SECS * 1000;
	await Lobby.createHostedRoom(SEATS, name, { quick: true, endsAt });
	if (mine !== run) { Lobby.leaveHostedRoom(); return; }
	setRole('host');
	UI.showLobbyScreen();
	countdown(WAIT_SECS, mine);

	// Two people can press Quick Join at the same moment and both open a room. While ours is still empty,
	// move to an older quick room if there is one; only the newer of the two ever moves.
	for (const delay of [2500, 4000]) {
		await new Promise(r => setTimeout(r, delay));
		if (mine !== run || Lobby.isStarted() || Lobby.playerCount() > 1) return;
		const rooms = await openRooms();
		const own = rooms.find(r => r.roomId === S.roomId);
		if (!own) continue;
		const older = rooms.find(r => r.quick && !skip.has(r.roomId) && r.roomId !== own.roomId
			&& (r.createdMs < own.createdMs || (r.createdMs === own.createdMs && r.roomId < own.roomId)));
		if (!older || mine !== run || Lobby.isStarted() || Lobby.playerCount() > 1) continue;
		clearInterval(ticker);
		Lobby.leaveHostedRoom(); setRole(null);
		if (await tryJoin(older.roomId, name, mine, skip)) return;
		if (mine === run) await host(name, mine, skip);
		return;
	}
}

// Shows the countdown in the lobby. The host's copy also starts the game.
function countdown(secs, mine) {
	clearInterval(ticker);
	const endsAt = Date.now() + secs * 1000;
	const tick = () => {
		if (mine !== run) return clearInterval(ticker);
		const hosting = S.mode === 'host';
		const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
		if (S.phase === 'playing' || (hosting && Lobby.isStarted())) return clearInterval(ticker);
		const eyebrow = document.getElementById('lobbyEyebrow'), wait = document.getElementById('lobbyWaitMsg');
		if (eyebrow) eyebrow.textContent = 'Quick match';
		if (wait) {
			wait.classList.remove('hidden');
			wait.textContent = left ? `Starting in ${left}s. Bots take any empty seats.` : 'Starting…';
		}
		if (!hosting || left) return;   // a table that fills up is started by modules/lobby.js
		clearInterval(ticker);
		const alone = Lobby.playerCount() === 1;
		if (!alone) { Lobby.startHostedGame(); return; }
		// nobody came: play it as an ordinary game against bots, which also counts for the leaderboard
		const hard = Lobby.isHard();
		Lobby.leaveHostedRoom(); setRole(null);
		startLocalGame(S.maxSeats, hostName, hard).then(() => { pushLog('Nobody else joined in time, so you are playing against bots.'); Render.renderLog(); });
	};
	ticker = setInterval(tick, 250);
	tick();
}
