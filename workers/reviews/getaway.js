// Getaway points and leaderboard, kept in the same Durable Object as the reviews. Called only by functions/api/getaway.js,
// which has already checked who the player is. Games against bots are replayed here, not in the Pages Function, because
// replaying the Hard bot takes far more CPU time than a Function is allowed.
import { pointsFor } from '../../Projects/Games/Cards/modules/points.js';
import { replay } from '../../Projects/Games/Cards/modules/replay.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const BOT_CAP = 60;       // points a day from games against bots
export const MATCH_CAP = 300;    // points a day from online games
const STARTS_PER_DAY = 200;
const OPEN_GAMES = 5;
const GAME_LIFE = 3 * HOUR;
const MIN_MATCH_MS = 30 * 1000;

export class Getaway {
	constructor(sql, now = Date.now, play = replay) {
		this.sql = sql; this.now = now; this.play = play;
		sql.exec(`CREATE TABLE IF NOT EXISTS gw_players (
			id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
			points INTEGER NOT NULL DEFAULT 0, games INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0,
			day INTEGER NOT NULL DEFAULT 0, bot_today INTEGER NOT NULL DEFAULT 0, match_today INTEGER NOT NULL DEFAULT 0,
			starts_today INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
		sql.exec('CREATE TABLE IF NOT EXISTS gw_games (gid TEXT PRIMARY KEY, uid TEXT NOT NULL, n INTEGER NOT NULL, seed INTEGER NOT NULL, created INTEGER NOT NULL)');
		try { sql.exec('ALTER TABLE gw_games ADD COLUMN hard INTEGER NOT NULL DEFAULT 0'); } catch { /* already there */ }
		sql.exec('CREATE TABLE IF NOT EXISTS gw_matches (mid TEXT PRIMARY KEY, n INTEGER NOT NULL, created INTEGER NOT NULL)');
		sql.exec("CREATE TABLE IF NOT EXISTS gw_seats (mid TEXT NOT NULL, uid TEXT NOT NULL, seat INTEGER NOT NULL, result TEXT NOT NULL DEFAULT '', paid INTEGER NOT NULL DEFAULT -1, PRIMARY KEY (mid, uid), UNIQUE (mid, seat))");
	}

	rows(q, ...args) { return this.sql.exec(q, ...args).toArray(); }

	// The player's row, with the daily counters reset on a new day.
	player(uid, name) {
		const day = Math.floor(this.now() / DAY);
		this.sql.exec('INSERT OR IGNORE INTO gw_players (uid, name) VALUES (?, ?)', uid, name || 'Player');
		if (name) this.sql.exec('UPDATE gw_players SET name = ? WHERE uid = ?', name, uid);
		this.sql.exec('UPDATE gw_players SET day = ?, bot_today = 0, match_today = 0, starts_today = 0 WHERE uid = ? AND day <> ?', day, uid, day);
		return this.rows('SELECT * FROM gw_players WHERE uid = ?', uid)[0];
	}

	// ---- games against bots ----
	start({ uid, name, n, hard }) {
		if (!Number.isInteger(n) || n < 3 || n > 10) return { error: 'Bad player count' };
		if (this.player(uid, name).starts_today >= STARTS_PER_DAY) return { error: 'Daily game limit reached' };
		this.sql.exec('UPDATE gw_players SET starts_today = starts_today + 1 WHERE uid = ?', uid);
		this.sql.exec('DELETE FROM gw_games WHERE created < ?', this.now() - GAME_LIFE);
		const open = this.rows('SELECT gid FROM gw_games WHERE uid = ? ORDER BY created DESC', uid);
		for (const g of open.slice(OPEN_GAMES - 1)) this.sql.exec('DELETE FROM gw_games WHERE gid = ?', g.gid);
		const gid = crypto.randomUUID(), seed = crypto.getRandomValues(new Uint32Array(1))[0];
		this.sql.exec('INSERT INTO gw_games (gid, uid, n, seed, created, hard) VALUES (?, ?, ?, ?, ?, ?)', gid, uid, n, seed, this.now(), hard ? 1 : 0);
		return { gid, seed, hard: !!hard };
	}

	finish({ uid, name, gid, moves }) {
		const g = this.rows('SELECT n, seed, hard FROM gw_games WHERE gid = ? AND uid = ? AND created >= ?', String(gid), uid, this.now() - GAME_LIFE)[0];
		if (!g) return { error: 'Unknown game' };
		this.sql.exec('DELETE FROM gw_games WHERE gid = ?', String(gid));   // one try per deal
		const played = this.play(g.n, g.seed, moves, !!g.hard);
		if (!played) return { error: 'Those moves do not match the game' };
		const { order } = played;
		const p = this.player(uid, name);
		const earned = pointsFor(g.n, order, 0);
		const points = Math.max(0, Math.min(earned, BOT_CAP - p.bot_today));
		this.sql.exec('UPDATE gw_players SET points = points + ?, bot_today = bot_today + ?, games = games + 1, wins = wins + ? WHERE uid = ?', points, points, order.includes(0) ? 1 : 0, uid);
		return { points, total: p.points + points, capped: points < earned };
	}

	// ---- online games: every signed-in player takes a seat, then reports how it ended ----
	seat({ uid, name, mid, n, seat }) {
		if (!/^[a-f0-9-]{16,40}$/.test(String(mid)) || !Number.isInteger(n) || n < 3 || n > 10 || !Number.isInteger(seat) || seat < 0 || seat >= n) return { error: 'Bad seat' };
		for (const old of this.rows('SELECT mid FROM gw_matches WHERE created < ?', this.now() - GAME_LIFE)) {
			this.sql.exec('DELETE FROM gw_seats WHERE mid = ?', old.mid);
			this.sql.exec('DELETE FROM gw_matches WHERE mid = ?', old.mid);
		}
		this.player(uid, name);
		this.sql.exec('INSERT OR IGNORE INTO gw_matches (mid, n, created) VALUES (?, ?, ?)', mid, n, this.now());
		if (this.rows('SELECT n FROM gw_matches WHERE mid = ?', mid)[0].n !== n) return { error: 'Bad seat' };
		this.sql.exec('INSERT OR IGNORE INTO gw_seats (mid, uid, seat) VALUES (?, ?, ?)', mid, uid, seat);
		return this.rows('SELECT seat FROM gw_seats WHERE mid = ? AND uid = ? AND seat = ?', mid, uid, seat).length ? { ok: true } : { error: 'Seat taken' };
	}

	// Points are paid once at least two accounts, and more than half of those seated, report the same finishing order.
	result({ uid, mid, order }) {
		const m = this.rows('SELECT n, created FROM gw_matches WHERE mid = ?', String(mid))[0];
		const mine = m && this.rows('SELECT paid FROM gw_seats WHERE mid = ? AND uid = ?', mid, uid)[0];
		if (!mine) return { error: 'Unknown game' };
		if (mine.paid >= 0) return { points: mine.paid, total: this.player(uid).points };
		if (!Array.isArray(order) || order.length > m.n || new Set(order).size !== order.length || !order.every(s => Number.isInteger(s) && s >= 0 && s < m.n)) return { error: 'Bad result' };
		if (this.now() - m.created < MIN_MATCH_MS) return { pending: true };
		this.sql.exec('UPDATE gw_seats SET result = ? WHERE mid = ? AND uid = ?', order.join(','), mid, uid);
		const seats = this.rows('SELECT uid, seat, result, paid FROM gw_seats WHERE mid = ?', mid);
		const agree = seats.filter(s => s.result === order.join(','));
		if (agree.length < 2 || agree.length * 2 <= seats.length) return { pending: true };
		const real = new Set(seats.map(s => s.seat));
		for (const s of agree) {
			if (s.paid >= 0) continue;
			const p = this.player(s.uid);
			const points = Math.max(0, Math.min(pointsFor(m.n, order, s.seat, x => real.has(x)), MATCH_CAP - p.match_today));
			this.sql.exec('UPDATE gw_players SET points = points + ?, match_today = match_today + ?, games = games + 1, wins = wins + ? WHERE uid = ?', points, points, order.includes(s.seat) ? 1 : 0, s.uid);
			this.sql.exec('UPDATE gw_seats SET paid = ? WHERE mid = ? AND uid = ?', points, mid, s.uid);
		}
		return { points: this.rows('SELECT paid FROM gw_seats WHERE mid = ? AND uid = ?', mid, uid)[0].paid, total: this.player(uid).points };
	}

	// ---- the leaderboard: names and scores only, never account ids ----
	board({ uid }) {
		const top = this.rows('SELECT id, name, points, games, wins FROM gw_players WHERE hidden = 0 AND points > 0 ORDER BY points DESC, games ASC, id ASC LIMIT 20');
		let me = null;
		const p = uid ? this.rows('SELECT id, name, points, games, wins, hidden FROM gw_players WHERE uid = ?', uid)[0] : null;
		if (p && !p.hidden && p.points > 0) {
			const ahead = this.rows('SELECT COUNT(*) AS c FROM gw_players WHERE hidden = 0 AND (points > ? OR (points = ? AND (games < ? OR (games = ? AND id < ?))))', p.points, p.points, p.games, p.games, p.id)[0].c;
			me = { id: p.id, rank: ahead + 1, name: p.name, points: p.points, games: p.games, wins: p.wins };
		}
		return { top, me };
	}

	hide({ id }) { this.sql.exec('UPDATE gw_players SET hidden = 1 WHERE id = ?', Number(id) || 0); return { ok: true }; }

	handle(action, body) {
		return ['start', 'finish', 'seat', 'result', 'board', 'hide'].includes(action) ? this[action](body) : { error: 'Not found' };
	}
}
