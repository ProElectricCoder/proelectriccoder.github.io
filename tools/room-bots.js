#!/usr/bin/env node
// Getaway room bots: run these on your own computer so that people waiting in Quick Join get company.
//
//   npm install playwright && npx playwright install chromium     (once)
//   node tools/room-bots.js                                       (Ctrl+C to stop)
//   node tools/room-bots.js --bots 1 --show                       (one bot, with its window visible)
//
// Each bot is a hidden browser on the live site. It joins a Quick Join room only when someone is already waiting,
// always leaves a seat free for another person, is named "Bot ...", plays with the Hard bot's thinking (its own
// cards only) and never signs in, so it earns no points. Signed-in hosts turn bots away, so their games still count.
const NAMES = ['Bot Ace', 'Bot King'];
const SITE = 'https://proelectriccoder.pages.dev/Projects/Games/Cards/';

// Runs inside the game page: waits for a room, plays one game there, and returns what happened.
async function oneGame({ name, waitMs }) {
	const load = p => import(new URL(p, location.href).href);
	const [{ S }, Guest, { getLegalMoves }, { getHardMove }, Net] = await Promise.all(
		['modules/state.js', 'modules/guest-client.js', 'modules/rules.js', 'modules/hardbot.js', 'modules/net.js'].map(load));
	const sleep = ms => new Promise(r => setTimeout(r, ms));

	// Listen instead of asking over and over: the database charges per room read, and the free allowance is small.
	// Only rooms made since we started listening are sent, so old leftovers cost nothing.
	let rooms = [];
	const since = firebase.firestore.Timestamp.fromMillis(Date.now() - 60000);
	const stop = firebase.firestore().collection('openRooms').where('createdAt', '>', since)
		.onSnapshot(snap => { rooms = snap.docs.map(d => d.data()); }, e => console.warn('room list:', e.message));
	const tried = new Set();
	let room;
	while (!room) {
		await sleep(1000);
		room = rooms.find(r => {
			const age = Date.now() - (r.createdAt?.toMillis?.() ?? Date.now());
			// waitMs: give the host time to find an older room first, and the other bot time to take its seat
			return r.quick && !tried.has(r.roomId) && age >= waitMs && age < 27000 && r.filledSeats <= r.maxSeats - 2;
		});
	}
	stop();

	let seated = false, gone = false;
	await Guest.joinHostedRoom(room.roomId, name, {
		bot: true,
		onSeated() { seated = true; },
		onFull() { gone = true; },
		onLost() { gone = true; return true; },
	});
	for (let i = 0; i < 80 && !seated && !gone; i++) await sleep(100);
	if (!seated) { Net.disconnectNet(); return 'was not let in'; }

	const discarded = new Set();
	let discards = 0, idle = 0, last = '';
	while (!gone) {
		await sleep(200);
		const state = `${S.phase}:${S.trickNumber}:${S.turnPointer}:${S.trick.plays.length}`;
		idle = state === last ? idle + 1 : 0;
		last = state;
		if (idle > 600) break;   // two minutes without anything happening
		if (S.discardCount > discards) { discards = S.discardCount; S.trick.plays.forEach(p => discarded.add(p.card.id)); }
		if (document.getElementById('gameOverModal').classList.contains('open')) {
			// stay a moment in case the host deals again
			for (let i = 0; i < 100 && !gone && document.getElementById('gameOverModal').classList.contains('open'); i++) await sleep(200);
			if (document.getElementById('gameOverModal').classList.contains('open')) break;
			discarded.clear(); discards = 0;
			continue;
		}
		const seat = S.localSeatIdx, me = S.players[seat];
		if (S.phase !== 'playing' || !me?.hand.length || S.activeOrder[S.turnPointer] !== seat) continue;
		if (S.trick.plays.some(p => p.playerIdx === seat)) continue;   // our card is already down
		const legal = getLegalMoves(me.hand, S.trick, S.trick.isFirstTrick);
		if (!legal.length) continue;
		await sleep(900 + Math.random() * 1600);   // nobody wants an opponent that answers instantly
		if (gone || S.activeOrder[S.turnPointer] !== seat) continue;
		const hands = S.players.map(p => (p.idx === seat ? me.hand : Array(p.count)));
		const card = getHardMove({ hands, seat, trick: S.trick, order: S.activeOrder, turn: S.turnPointer, gone: discarded, rand: Math.random });
		window.CardsApp.humanPlay(card.id);
		await sleep(800);
	}
	Net.disconnectNet();
	return seated ? 'played' : 'left';
}

async function runBot(page, name, { url = SITE, waitMs = 8000, games = Infinity, log = console.log } = {}) {
	for (let n = 0; n < games; n++) {
		try {
			await page.goto(url);   // a fresh page for every room
			await page.waitForFunction(() => window.CardsApp && window.firebase);
			log(`${name}: waiting for someone in Quick Join`);
			log(`${name}: ${await page.evaluate(oneGame, { name, waitMs })}`);
		} catch (e) {
			log(`${name}: ${e.message.split('\n')[0]}; trying again in 30s`);
			await new Promise(r => setTimeout(r, 30000));
		}
	}
}
module.exports = { runBot };

if (require.main === module) {
	const { chromium } = require('playwright');
	const at = process.argv.indexOf('--bots');
	const count = Math.min(NAMES.length, Math.max(1, Number(at > 0 && process.argv[at + 1]) || 2));
	(async () => {
		const browser = await chromium.launch({ headless: !process.argv.includes('--show') });
		await Promise.all(NAMES.slice(0, count).map(async (name, i) => {
			const context = await browser.newContext();   // each bot is its own guest
			await runBot(await context.newPage(), name, { waitMs: 8000 + i * 4000 });
		}));
	})();
}
