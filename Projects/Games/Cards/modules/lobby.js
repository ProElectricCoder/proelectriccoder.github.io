// ── Host-side lobby: room roster + game-start orchestration ─────────────
import { playerName, cleanName } from './name.js';
import { S, pushLog } from './state.js';
import * as Net from './net.js';
import { startHostGame, handleRemoteMove, convertSeatToBot, restoreSeat } from './game.js';
import * as Score from './score.js';
import * as Render from './render.js';
import * as Chat from './chat.js';
import * as RoomDirectory from './room-directory.js';

const roster = new Map(); // gid -> { name, seatIdx, avatarUrl, points, key }
const away = new Map();   // key -> the roster entry of a player who dropped during a game
let hardBots = false;
let hostName = 'You';
let hostAvatarUrl = null;
let started = false;
let quickEndsAt = 0;       // set for Quick Join rooms

export function playerCount() { return roster.size + 1; }
export function isStarted() { return started; }
export function isHard() { return hardBots; }

// Table settings, changeable while the room waits.
export function setSeats(n) {
	const taken = Math.max(0, ...[...roster.values()].map(e => e.seatIdx)) + 1;
	if (started || !Number.isInteger(n) || n < Math.max(3, taken) || n > 10) return;
	S.maxSeats = n;
	broadcastRoster();
	RoomDirectory.updateMaxSeats(S.roomId, n).catch(() => {});
}
export function setHard(hard) {
	if (started) return;
	hardBots = !!hard;
	broadcastRoster();
}

export async function createHostedRoom(numSeats, name, { quick = false, endsAt = 0 } = {}) {
	quickEndsAt = quick ? endsAt : 0;
	hostName = playerName(name);
	hostAvatarUrl = firebase.auth().currentUser?.photoURL || null;
	roster.clear(); away.clear();
	hardBots = false;
	started = false;
	S.mode = 'host';
	S.phase = 'lobby';
	Chat.clearMessages();

	Net.onNet('peer-connected', () => {}); // seat assignment waits for their 'hello' (need a name first)
	Net.onNet('peer-disconnected', ({ gid }) => onPeerLeft(gid));
	Net.onNet('peer-message', ({ gid, data }) => onPeerMessage(gid, data));

	const roomId = await Net.hostRoom({ quick });
	S.roomId = roomId;
	S.maxSeats = numSeats;
	broadcastRoster();

	// Best-effort: Quick Join simply won't find this room if this fails
	// (e.g. Firestore rules for `openRooms` aren't set up yet) — that
	// must never block the room itself from working via a direct code.
	RoomDirectory.publishRoom(roomId, {
		hostName, maxSeats: numSeats, hostUid: firebase.auth().currentUser?.uid || null, quick,
	}).catch(e => console.warn('[RoomDirectory] publish failed — Quick Join won\'t find this room:', e));

	return roomId;
}

function systemNotice(text) {
	Net.broadcast({ type: 'CHAT_BROADCAST', sender: 'System', text, system: true });
	Chat.addMessage('System', text, true);
}

// Every seat taken: deal, after a moment in which the last arrival sees the table fill up.
function startWhenFull() {
	const room = S.roomId;
	if (roster.size + 1 < S.maxSeats) return;
	setTimeout(() => {
		if (S.roomId === room && S.mode === 'host' && roster.size + 1 >= S.maxSeats) startHostedGame();
	}, 1000);
}

function onPeerMessage(gid, data) {
	if (!data || typeof data !== 'object') return;
	if (data.type === 'hello') {
		// the secret a guest made for this room: it gets them their own seat back after a dropped connection
		const key = typeof data.key === 'string' && /^[\w-]{16,40}$/.test(data.key) ? data.key : null;
		// the same player on a new connection, before the old one was noticed to be gone
		const old = key && [...roster].find(([id, e]) => e.key === key && id !== gid);
		if (started) {
			const entry = old ? old[1] : away.get(key);
			if (!entry) { Net.sendTo(gid, { type: 'full' }); return; }   // no late joins
			if (old) roster.delete(old[0]);
			away.delete(key);
			roster.set(gid, entry);
			Net.sendTo(gid, { type: 'seat', seatIdx: entry.seatIdx });
			restoreSeat(entry.seatIdx, gid);
			systemNotice(`${entry.name} is back.`);
			return;
		}
		if (old) roster.delete(old[0]);
		if (roster.size >= S.maxSeats - 1) { Net.sendTo(gid, { type: 'full' }); return; }
		if (roster.has(gid)) return;
		const taken = new Set([...roster.values()].map(e => e.seatIdx));
		let seatIdx = 1; // seat 0 is always the host; take the lowest free one, so a leaver's seat is reused
		while (taken.has(seatIdx)) seatIdx++;
		const name = cleanName(typeof data.name === 'string' ? data.name.slice(0, 24) : '') || `Player ${seatIdx}`;
		const avatarUrl = typeof data.avatarUrl === 'string' && /^https:\/\//i.test(data.avatarUrl) && data.avatarUrl.length <= 400 ? data.avatarUrl : null;
		const points = Number.isInteger(data.points) && data.points > 0 && data.points < 1e7 ? data.points : null;
		roster.set(gid, { name, seatIdx, avatarUrl, points, key });
		Net.sendTo(gid, { type: 'seat', seatIdx });
		pushLog(`${name} joined the room.`);
		Render.renderLog();
		systemNotice(`${name} joined the room.`);
		broadcastRoster();
		RoomDirectory.updateFilledSeats(S.roomId, roster.size + 1).catch(() => {});
		startWhenFull();
	} else if (data.type === 'move' && started) {
		handleRemoteMove(gid, data.cardId);
	} else if (data.type === 'CHAT_MESSAGE') {
		const entry = roster.get(gid);
		const senderName = entry?.name || 'Player';
		const text = String(data.text || '').trim().slice(0, 500);
		if (!text) return;
		if (entry) {
			// No flooding: at most 5 messages in any 5 seconds per player.
			const now = Date.now();
			entry.sent = (entry.sent || []).filter(t => now - t < 5000);
			if (entry.sent.length >= 5) return;
			entry.sent.push(now);
		}
		Chat.relay(senderName, text, () => Net.sendTo(gid, { type: 'CHAT_BROADCAST', sender: 'System', text: Chat.BLOCKED_NOTICE, system: true }));
	}
}

function onPeerLeft(gid) {
	const entry = roster.get(gid);
	if (!entry) return;
	if (started) {
		convertSeatToBot(gid);
		systemNotice(`${entry.name} left — a bot is taking over their hand.`);
		roster.delete(gid);   // if the host deals again, a bot sits here
		if (entry.key) away.set(entry.key, entry);
	} else {
		roster.delete(gid);
		systemNotice(`${entry.name} left the room.`);
		broadcastRoster();
		RoomDirectory.updateFilledSeats(S.roomId, roster.size + 1).catch(() => {});
	}
}

function rosterSeats() {
	const seats = [{ idx: 0, name: hostName, kind: 'local', avatarUrl: hostAvatarUrl }];
	for (const [, entry] of roster) seats.push({ idx: entry.seatIdx, name: entry.name, kind: 'remote', avatarUrl: entry.avatarUrl });
	return seats.sort((a, b) => a.idx - b.idx);
}

function broadcastRoster() {
	Render.renderLobby({ roomId: S.roomId, maxSeats: S.maxSeats, seats: rosterSeats(), isHost: true, started, hard: hardBots });
	const startsIn = quickEndsAt ? Math.max(0, Math.ceil((quickEndsAt - Date.now()) / 1000)) : null;
	Net.broadcast({ type: 'lobby', roomId: S.roomId, maxSeats: S.maxSeats, seats: rosterSeats(), startsIn, hard: hardBots });
}

export function startHostedGame() {
	if (started) return;
	started = true;
	RoomDirectory.closeRoom(S.roomId).catch(() => {});
	startHostGame(seatSpecs(), hardBots);
}

// Another game in the same room with whoever is still connected.
export function rematch() {
	if (started) startHostGame(seatSpecs(), hardBots);
}

function seatSpecs() {
	const seatToGid = new Map();
	for (const [gid, entry] of roster) seatToGid.set(entry.seatIdx, gid);

	const specs = [];
	for (let i = 0; i < S.maxSeats; i++) {
		if (i === 0) { specs.push({ name: hostName, kind: 'local', avatarUrl: hostAvatarUrl, points: Score.myPoints() }); continue; }
		if (seatToGid.has(i)) {
			const gid = seatToGid.get(i);
			const entry = roster.get(gid);
			specs.push({ name: entry.name, kind: 'remote', gid, avatarUrl: entry.avatarUrl, points: entry.points });
		} else {
			specs.push({ name: `Bot ${i}`, kind: 'bot' });
		}
	}
	return specs;
}

// Tell the guests that this was on purpose, so that they do not keep trying to get back in.
export function sayGoodbye() { Net.broadcast({ type: 'bye' }); }

export function leaveHostedRoom() {
	RoomDirectory.closeRoom(S.roomId).catch(() => {});
	sayGoodbye();
	Net.disconnectNet();
	roster.clear(); away.clear();
	started = false;
	S.roomId = null;
}
