// Reviews store: one Durable Object (SQLite) that holds every review.
// It is called by Pages Functions such as functions/api/reviews.js and functions/api/ampere-stats.js.
// Deploy: cd workers/reviews && npx wrangler deploy      (see README.md in this folder)
import { DurableObject } from 'cloudflare:workers';
import { Getaway } from './getaway.js';

const MAX_TEXT = 1000;
const MAX_REPLY = 500;
const PER_VOTER_PER_DAY = 5;
const CONFIRM_DAYS = 2;                // check-ins on this many different days make an Ampere install count as a user
const NEW_IDS_PER_VOTER_PER_DAY = 5;   // new Ampere install IDs one address may start per day
const DAY = 24 * 60 * 60 * 1000;
const ERRORS_PER_VOTER_PER_DAY = 30;   // error reports one address may send per day
const MAX_ERRORS = 1000;
const FEEDBACK_PER_VOTER_PER_DAY = 3;  // uninstall answers one address may send per day
const MAX_FEEDBACK = 2000;             // how many are kept               // how many reports are kept
const PRODUCT = /^[a-z0-9-]{1,40}$/;
const LABELS = ['', 'bug', 'fixed'];   // set by the admin only; '' means no label
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

// ---- Status history: every 5 minutes the object asks the public services how they are, and keeps the answers ----
const STATUS_EVERY = 5 * 60 * 1000;    // how often the checks run (a Durable Object alarm)
const STATUS_RAW_DAYS = 3;             // single check results are kept this long (for incidents); one summary row per service and day is kept for STATUS_DAYS
const STATUS_DAYS = 35;
const STATUS_SLOW_MS = 1500;
const STATUS_LIMIT_MS = 8000;
const STATUS_BASE = 'https://proelectriccoder.pages.dev';
const jsonOf = async (r) => { try { return await r.json(); } catch { return null; } };
// What each check asks for, and what a good answer looks like. 'ok' / 'warn' / 'down'; speed turns ok into 'slow'.
const STATUS_CHECKS = [
	{ key: 'site', path: '/Favicon.svg', judge: (r) => r.ok ? 'ok' : 'down' },
	{ key: 'chat', path: '/api/ChatRooms/status-check', judge: (r) => r.status === 401 || r.status === 426 ? 'ok' : 'down' },   // no token: "unauthorized" proves the function runs
	{ key: 'push', path: '/api/push/config', judge: async (r) => { if (!r.ok) return 'down'; const j = await jsonOf(r); return j && j.publicKey ? 'ok' : 'warn'; } },
	{ key: 'reviews', path: '/api/reviews?product=ampere', judge: async (r) => { if (!r.ok) return 'down'; const j = await jsonOf(r); return j && typeof j.count === 'number' ? 'ok' : 'down'; } },
	{ key: 'stats', path: '/api/ampere-stats', judge: async (r) => { if (!r.ok) return 'down'; const j = await jsonOf(r); return j && (j.users != null || j.installations != null) ? 'ok' : 'down'; } },
	{ key: 'updates', path: '/Projects/Ampere/Changelog.json', judge: async (r) => { if (!r.ok) return 'down'; const j = await jsonOf(r); return j && Array.isArray(j.releases) && j.releases[0] ? 'ok' : 'down'; } },
	{ key: 'og', path: '/api/og?url=', judge: (r) => r.status < 500 ? 'ok' : 'down' }
];

export class ReviewsDO extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.sql = ctx.storage.sql;
		this.sql.exec(`CREATE TABLE IF NOT EXISTS reviews (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			product TEXT NOT NULL,
			stars INTEGER NOT NULL,
			email TEXT NOT NULL,
			text TEXT NOT NULL,
			created INTEGER NOT NULL,
			updated INTEGER NOT NULL,
			UNIQUE (product, email)
		)`);
		// columns added later: hidden and label (set by the admin) and is_private (set by the reviewer)
		const cols = this.sql.exec('PRAGMA table_info(reviews)').toArray().map((c) => c.name);
		if (!cols.includes('hidden')) this.sql.exec('ALTER TABLE reviews ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
		if (!cols.includes('name')) this.sql.exec("ALTER TABLE reviews ADD COLUMN name TEXT NOT NULL DEFAULT ''");
		if (!cols.includes('label')) this.sql.exec("ALTER TABLE reviews ADD COLUMN label TEXT NOT NULL DEFAULT ''");
		if (!cols.includes('reply')) this.sql.exec("ALTER TABLE reviews ADD COLUMN reply TEXT NOT NULL DEFAULT ''");
		if (!cols.includes('reply_at')) this.sql.exec('ALTER TABLE reviews ADD COLUMN reply_at INTEGER NOT NULL DEFAULT 0');
		if (!cols.includes('is_private')) this.sql.exec('ALTER TABLE reviews ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0');
		this.sql.exec('CREATE TABLE IF NOT EXISTS voters (voter TEXT NOT NULL, at INTEGER NOT NULL)');
		this.sql.exec('CREATE INDEX IF NOT EXISTS voters_idx ON voters (voter, at)');

		// Ampere download events and per-browser-profile installation records.
		// Only a SHA-256 hash of the extension's random local installation ID is stored.
		this.sql.exec(`CREATE TABLE IF NOT EXISTS ampere_downloads (
			event_id TEXT PRIMARY KEY,
			method TEXT NOT NULL CHECK (method IN ('zip', 'folder')),
			version TEXT NOT NULL,
			created INTEGER NOT NULL
		)`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS ampere_downloads_created_idx ON ampere_downloads (created)');
		this.sql.exec(`CREATE TABLE IF NOT EXISTS ampere_installs (
			install_hash TEXT PRIMARY KEY,
			version TEXT NOT NULL,
			first_seen INTEGER NOT NULL,
			last_seen INTEGER NOT NULL
		)`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS ampere_installs_last_seen_idx ON ampere_installs (last_seen)');
		// How many different days an install has checked in on. One check-in is not yet a user: test copies, reinstalls that were
		// removed again and made-up IDs all stop at one day, so only installs that come back are counted (see ampereStats).
		const icols = this.sql.exec('PRAGMA table_info(ampere_installs)').toArray().map((c) => c.name);
		if (!icols.includes('days_seen')) {
			this.sql.exec('ALTER TABLE ampere_installs ADD COLUMN days_seen INTEGER NOT NULL DEFAULT 1');
			this.sql.exec('ALTER TABLE ampere_installs ADD COLUMN last_day INTEGER NOT NULL DEFAULT 0');
			// installs recorded before this change: one day, or two when they were seen again more than a day after the first time
			this.sql.exec('UPDATE ampere_installs SET last_day = CAST(last_seen / ? AS INTEGER), days_seen = CASE WHEN last_seen - first_seen >= ? THEN 2 ELSE 1 END', DAY, DAY);
		}
		// Coarse browser and operating system family of each install (from the request's User-Agent; see functions/_lib/client-info.js)
		if (!icols.includes('os')) { this.sql.exec("ALTER TABLE ampere_installs ADD COLUMN os TEXT NOT NULL DEFAULT ''"); this.sql.exec("ALTER TABLE ampere_installs ADD COLUMN browser TEXT NOT NULL DEFAULT ''"); }
		// Visits to the page Chrome opens after Ampere is removed: a count per day, and one visit per visitor per day
		this.sql.exec('CREATE TABLE IF NOT EXISTS ampere_removals (day INTEGER PRIMARY KEY, n INTEGER NOT NULL)');
		this.sql.exec('CREATE TABLE IF NOT EXISTS ampere_removed_seen (voter TEXT NOT NULL, day INTEGER NOT NULL, PRIMARY KEY (voter, day))');
		// New install IDs per visitor (a hash of the address), so a script cannot invent users
		// Errors during an update, install or revert, reported by Ampere itself: what step, which versions, a short message. No account, no address.
		this.sql.exec(`CREATE TABLE IF NOT EXISTS ampere_errors (
			id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, kind TEXT NOT NULL, stage TEXT NOT NULL,
			version TEXT NOT NULL, to_version TEXT NOT NULL DEFAULT '', message TEXT NOT NULL, file TEXT NOT NULL DEFAULT '',
			install_hash TEXT NOT NULL DEFAULT '', voter TEXT NOT NULL DEFAULT '')`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS ampere_errors_created_idx ON ampere_errors (created)');
		// "Why did you remove Ampere?" answers from the page Chrome opens after uninstalling. Reason, optional note and email; no install ID.
		this.sql.exec(`CREATE TABLE IF NOT EXISTS ampere_feedback (
			id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL, reason TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
			email TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', days INTEGER NOT NULL DEFAULT -1, voter TEXT NOT NULL DEFAULT '')`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS ampere_feedback_created_idx ON ampere_feedback (created)');
		this.sql.exec('CREATE TABLE IF NOT EXISTS ampere_new (voter TEXT NOT NULL, at INTEGER NOT NULL)');
		this.sql.exec('CREATE TABLE IF NOT EXISTS status_checks (at INTEGER NOT NULL, key TEXT NOT NULL, state TEXT NOT NULL, ms INTEGER NOT NULL)');
		this.sql.exec('CREATE INDEX IF NOT EXISTS status_checks_at ON status_checks (at)');
		this.sql.exec('CREATE TABLE IF NOT EXISTS status_days (day INTEGER NOT NULL, key TEXT NOT NULL, total INTEGER NOT NULL, down INTEGER NOT NULL, soft INTEGER NOT NULL, PRIMARY KEY (day, key))');
		this.sql.exec('CREATE INDEX IF NOT EXISTS ampere_new_idx ON ampere_new (voter, at)');
		// How long each player has played a game. The player is a random number made by the game, stored here only as a hash.
		this.sql.exec(`CREATE TABLE IF NOT EXISTS playtime (game TEXT NOT NULL, player TEXT NOT NULL, place TEXT NOT NULL, first INTEGER NOT NULL,
			last INTEGER NOT NULL, secs INTEGER NOT NULL, visits INTEGER NOT NULL, days INTEGER NOT NULL, PRIMARY KEY (game, player))`);
		this.sql.exec('CREATE INDEX IF NOT EXISTS playtime_last ON playtime (game, last)');
		this.sql.exec('CREATE TABLE IF NOT EXISTS playtime_new (voter TEXT NOT NULL, at INTEGER NOT NULL)');
		this.getaway = new Getaway(this.sql);
	}

	async fetch(request) {
		const url = new URL(request.url);
		await this.armStatusAlarm();
		try {
			if (request.method === 'POST' && url.pathname.startsWith('/getaway/')) return json(this.getaway.handle(url.pathname.slice(9), await request.json()));
			if (request.method === 'POST' && url.pathname === '/submit') return json(this.submit(await request.json(), request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/list') return json(this.list(url.searchParams.get('product') || '', false));
			if (request.method === 'GET' && url.pathname === '/admin') return json(this.list(url.searchParams.get('product') || '', true));
			if (request.method === 'DELETE' && url.pathname === '/admin') return json(this.remove(Number(url.searchParams.get('id'))));
			if (request.method === 'PATCH' && url.pathname === '/reply') return json(this.setReply(Number(url.searchParams.get('id')), (await request.json()).text));
			if (request.method === 'PATCH' && url.pathname === '/label') return json(this.setLabel(Number(url.searchParams.get('id')), url.searchParams.get('label') || ''));
			if (request.method === 'PATCH' && url.pathname === '/admin') return json(this.setHidden(Number(url.searchParams.get('id')), url.searchParams.get('hidden') === '1'));
			if (request.method === 'POST' && url.pathname === '/playtime') return json(this.recordPlaytime(await request.json(), request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/playtime') return json(this.playtime(url.searchParams.get('game') || ''));
			if (request.method === 'GET' && url.pathname === '/status/history') return json(this.statusHistory());
			if (request.method === 'GET' && url.pathname === '/ampere/stats') return json(this.ampereStats());
			if (request.method === 'POST' && url.pathname === '/ampere/download') return json(this.recordAmpereDownload(await request.json()));
			if (request.method === 'POST' && url.pathname === '/ampere/error') return json(this.recordAmpereError(await request.json(), request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/ampere/detail') return json(this.ampereDetail());
			if (request.method === 'POST' && url.pathname === '/ampere/removed') return json(this.recordAmpereRemoval(request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/ampere/errors') return json(this.ampereErrors());
			if (request.method === 'DELETE' && url.pathname === '/ampere/errors') return json(this.clearAmpereErrors(Number(url.searchParams.get('id')) || 0));
			if (request.method === 'POST' && url.pathname === '/ampere/feedback') return json(this.recordAmpereFeedback(await request.json(), request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/ampere/feedback') return json(this.ampereFeedback());
			if (request.method === 'DELETE' && url.pathname === '/ampere/feedback') return json(this.clearAmpereFeedback(Number(url.searchParams.get('id')) || 0));
			if (request.method === 'POST' && url.pathname === '/ampere/install') return json(this.recordAmpereInstall(await request.json(), request.headers.get('x-voter') || ''));
		} catch (e) { return json({ error: 'Bad request' }, 400); }
		return json({ error: 'Not found' }, 404);
	}

	// ---- play time ----
	// A report adds the seconds played since the last one. It can never add more than the time that really passed.
	recordPlaytime({ game, player, place, secs, visit }, voter) {
		const now = Date.now(), add = Math.max(0, Math.min(90, Math.round(Number(secs) || 0)));
		const row = this.sql.exec('SELECT last, secs, visits, days FROM playtime WHERE game = ? AND player = ?', game, player).toArray()[0];
		if (!row) {
			// one address can add only so many new players a day, so the list can't be flooded
			this.sql.exec('DELETE FROM playtime_new WHERE at < ?', now - DAY);
			if (Number(this.sql.exec('SELECT COUNT(*) AS n FROM playtime_new WHERE voter = ?', voter).toArray()[0].n) >= 30) return { ok: false };
			this.sql.exec('INSERT INTO playtime_new (voter, at) VALUES (?, ?)', voter, now);
			this.sql.exec('INSERT INTO playtime (game, player, place, first, last, secs, visits, days) VALUES (?, ?, ?, ?, ?, ?, 1, 1)', game, player, place, now, now, Math.min(add, 10));
			return { ok: true };
		}
		const real = Math.min(add, Math.ceil((now - Number(row.last)) / 1000) + 2);
		const newDay = Math.floor(now / DAY) !== Math.floor(Number(row.last) / DAY);
		this.sql.exec('UPDATE playtime SET last = ?, secs = ?, visits = ?, days = ?, place = ? WHERE game = ? AND player = ?',
			now, Number(row.secs) + real, Number(row.visits) + (visit ? 1 : 0), Number(row.days) + (newDay ? 1 : 0), place, game, player);
		return { ok: true };
	}

	// For the admin only (the Pages function checks that): totals and the newest players
	playtime(game) {
		const rows = this.sql.exec('SELECT player, place, first, last, secs, visits, days FROM playtime WHERE game = ? ORDER BY last DESC', game).toArray();
		const times = rows.map((r) => Number(r.secs)).sort((a, b) => a - b), n = times.length;
		const share = (min) => (n ? Math.round((100 * times.filter((t) => t >= min).length) / n) : 0);
		const places = {};
		for (const r of rows) places[r.place] = (places[r.place] || 0) + 1;
		return {
			players: n,
			averageSecs: n ? Math.round(times.reduce((a, b) => a + b, 0) / n) : 0,
			medianSecs: n ? times[Math.floor((n - 1) / 2)] : 0,
			overOneMinute: share(60), overTenMinutes: share(600),
			cameBack: rows.filter((r) => Number(r.days) > 1).length,
			places,
			list: rows.slice(0, 300).map((r) => ({ player: String(r.player).slice(0, 6), place: r.place, first: Number(r.first), last: Number(r.last), secs: Number(r.secs), visits: Number(r.visits), days: Number(r.days) })),
		};
	}

	// ---- status history ----
	// The checks run from an alarm. Any request to this object makes sure the alarm is set, so it starts by itself after a deploy.
	async armStatusAlarm() {
		if (this.statusArmed) return;
		this.statusArmed = true;
		try { if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 20000); } catch { this.statusArmed = false; }
	}

	async alarm() {
		try { await this.runStatusChecks(); } catch { /* a failed round is simply missing from the history */ }
		finally { await this.ctx.storage.setAlarm(Date.now() + STATUS_EVERY); }
	}

	async runStatusChecks() {
		const base = (this.env && this.env.STATUS_BASE) || STATUS_BASE, now = Date.now();
		const results = await Promise.all(STATUS_CHECKS.map(async (c) => {
			const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), STATUS_LIMIT_MS), t0 = Date.now();
			let state = 'down';
			try { const r = await fetch(base + c.path + (c.path.includes('?') ? '' : '?_=' + now), { signal: ctl.signal, headers: { 'User-Agent': 'proelectriccoder-status-probe' }, redirect: 'follow' }); state = await c.judge(r); }
			catch { state = 'down'; }
			finally { clearTimeout(timer); }
			const ms = Date.now() - t0;
			return { key: c.key, state: state === 'ok' && ms >= STATUS_SLOW_MS ? 'slow' : state, ms };
		}));
		this.recordStatus(now, results);
		return results;
	}

	recordStatus(now, results) {
		const day = Math.floor(now / DAY);
		for (const r of results) {
			this.sql.exec('INSERT INTO status_checks (at, key, state, ms) VALUES (?, ?, ?, ?)', now, r.key, r.state, r.ms);
			this.sql.exec(`INSERT INTO status_days (day, key, total, down, soft) VALUES (?, ?, 1, ?, ?)
				ON CONFLICT (day, key) DO UPDATE SET total = total + 1, down = down + excluded.down, soft = soft + excluded.soft`, day, r.key, r.state === 'down' ? 1 : 0, r.state === 'slow' || r.state === 'warn' ? 1 : 0);
		}
		this.sql.exec('DELETE FROM status_checks WHERE at < ?', now - STATUS_RAW_DAYS * DAY);
		this.sql.exec('DELETE FROM status_days WHERE day < ?', day - STATUS_DAYS);
	}

	// Per service: the latest answer, uptime over 24 hours, 7 days and 30 days, one summary per day for the last 30 days, and the outages
	// of the last few days (two or more failed checks in a row, so a single hiccup is not an outage).
	statusHistory() {
		const now = Date.now(), today = Math.floor(now / DAY), checks = {};
		for (const c of STATUS_CHECKS) checks[c.key] = { current: null, uptime24h: null, uptime7d: null, uptime30d: null, days: [] };
		const days = this.sql.exec('SELECT day, key, total, down, soft FROM status_days WHERE day > ? ORDER BY day', today - 30).toArray();
		for (const key of Object.keys(checks)) {
			const mine = days.filter((d) => d.key === key), by = new Map(mine.map((d) => [Number(d.day), d]));
			for (let d = today - 29; d <= today; d++) { const r = by.get(d); checks[key].days.push({ day: new Date(d * DAY).toISOString().slice(0, 10), total: r ? Number(r.total) : 0, down: r ? Number(r.down) : 0, soft: r ? Number(r.soft) : 0 }); }
			const upto = (n) => { let t = 0, dn = 0; for (const r of mine) if (Number(r.day) > today - n) { t += Number(r.total); dn += Number(r.down); } return t ? +((100 * (t - dn)) / t).toFixed(2) : null; };
			checks[key].uptime7d = upto(7); checks[key].uptime30d = upto(30);
		}
		const raw = this.sql.exec('SELECT at, key, state, ms FROM status_checks WHERE at >= ? ORDER BY at', now - STATUS_RAW_DAYS * DAY).toArray();
		const incidents = [], open = {};
		const last24 = {};
		for (const r of raw) {
			const c = checks[r.key]; if (!c) continue;
			c.current = { state: r.state, ms: Number(r.ms), at: Number(r.at) };
			if (Number(r.at) >= now - DAY) { const l = last24[r.key] || (last24[r.key] = { t: 0, d: 0 }); l.t++; if (r.state === 'down') l.d++; }
			const o = open[r.key];
			if (r.state === 'down') { if (o) { o.count++; o.to = Number(r.at); } else open[r.key] = { key: r.key, from: Number(r.at), to: Number(r.at), count: 1 }; }
			else if (o) { if (o.count >= 2) incidents.push({ key: o.key, from: o.from, to: Number(r.at), ongoing: false }); delete open[r.key]; }
		}
		for (const o of Object.values(open)) if (o.count >= 2) incidents.push({ key: o.key, from: o.from, to: null, ongoing: true });
		for (const [key, l] of Object.entries(last24)) checks[key].uptime24h = +((100 * (l.t - l.d)) / l.t).toFixed(2);
		incidents.sort((a, b) => b.from - a.from);
		return { now, everySeconds: STATUS_EVERY / 1000, checks, incidents: incidents.slice(0, 10) };
	}

	// "users" is the number shown on the Ampere page: installs that checked in on at least two different days and were seen in the
	// last 30 days. "installations" is every ID ever seen, kept for older pages. "pending" are new IDs that have not come back yet.
	ampereStats() {
		const now = Date.now(), recent = now - 30 * DAY;
		const one = (q, ...a) => Number(this.sql.exec(q, ...a).one().n) || 0;
		const installs = one('SELECT COUNT(*) AS n FROM ampere_installs');
		const active = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE last_seen >= ?', recent);
		const users = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE last_seen >= ? AND days_seen >= ?', recent, CONFIRM_DAYS);
		const pending = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE last_seen >= ? AND days_seen < ?', recent, CONFIRM_DAYS);
		const newInstalls = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE first_seen >= ? AND days_seen >= ?', recent, CONFIRM_DAYS);
		const downloads = this.sql.exec(`
			SELECT COUNT(*) AS total,
				SUM(CASE WHEN method = 'zip' THEN 1 ELSE 0 END) AS zip,
				SUM(CASE WHEN method = 'folder' THEN 1 ELSE 0 END) AS folder
			FROM ampere_downloads
		`).one();
		return {
			users,
			pending,
			installations: installs,
			activeLast30Days: active,
			newLast30Days: newInstalls,
			downloads: Number(downloads.total) || 0,
			zipDownloads: Number(downloads.zip) || 0,
			folderDownloads: Number(downloads.folder) || 0
		};
	}

	// Admin-only numbers behind the public "users" figure: how many are active, which versions they run, how many stay, how many left.
	// Only installs that checked in on at least CONFIRM_DAYS different days are counted, like "users".
	ampereDetail() {
		const now = Date.now(), day = Math.floor(now / DAY);
		const rows = (q, ...a) => this.sql.exec(q, ...a).toArray();
		const one = (q, ...a) => Number(this.sql.exec(q, ...a).one().n) || 0;
		const C = CONFIRM_DAYS;
		const active = (days) => one('SELECT COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND last_seen >= ?', C, now - days * DAY);
		const cmp = (a, b) => { const x = a.split(/[.-]/).map(Number), y = b.split(/[.-]/).map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
		const byVersion = rows('SELECT version, COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND last_seen >= ? GROUP BY version', C, now - 30 * DAY)
			.map((r) => ({ version: String(r.version), n: Number(r.n) })).sort((a, b) => cmp(b.version, a.version));
		const group = (col) => rows(`SELECT ${col} AS k, COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND last_seen >= ? GROUP BY ${col} ORDER BY n DESC LIMIT 12`, C, now - 30 * DAY).map((r) => ({ name: String(r.k) || 'Not reported yet', n: Number(r.n) }));
		const users = byVersion.reduce((t, r) => t + r.n, 0), latest = byVersion[0]?.version || '';
		// Retention: of the installs that came back at least once and are at least N days old, how many were still seen in the last N days
		const kept = (n) => {
			const old = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND first_seen <= ?', C, now - n * DAY);
			const still = one('SELECT COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND first_seen <= ? AND last_seen >= ?', C, now - n * DAY, now - n * DAY);
			return { of: old, kept: still, percent: old ? Math.round(100 * still / old) : null };
		};
		const since = day - 13;
		const newByDay = new Map(rows('SELECT CAST(first_seen / ? AS INTEGER) AS d, COUNT(*) AS n FROM ampere_installs WHERE first_seen >= ? GROUP BY d', DAY, since * DAY).map((r) => [Number(r.d), Number(r.n)]));
		const gone = new Map(rows('SELECT day AS d, n FROM ampere_removals WHERE day >= ?', since).map((r) => [Number(r.d), Number(r.n)]));
		const perDay = []; for (let d = since; d <= day; d++) perDay.push({ day: new Date(d * DAY).toISOString().slice(0, 10), added: newByDay.get(d) || 0, removed: gone.get(d) || 0 });
		return {
			now, users,
			active: { day: active(1), week: active(7), month: active(30) },
			lost: one('SELECT COUNT(*) AS n FROM ampere_installs WHERE days_seen >= ? AND last_seen < ?', C, now - 14 * DAY),
			latest, onLatest: users ? Math.round(100 * (byVersion[0]?.n || 0) / users) : null, byVersion: byVersion.slice(0, 12),
			retention: { week: kept(7), month: kept(30) }, byOs: group('os'), byBrowser: group('browser'),
			removals: { total: one('SELECT COALESCE(SUM(n), 0) AS n FROM ampere_removals'), last30: one('SELECT COALESCE(SUM(n), 0) AS n FROM ampere_removals WHERE day >= ?', day - 29) },
			perDay,
		};
	}

	// One visit to the removal page, counted once per visitor (a hash of the address) per day
	recordAmpereRemoval(voter = '') {
		const day = Math.floor(Date.now() / DAY);
		this.sql.exec('DELETE FROM ampere_removed_seen WHERE day < ?', day - 1);
		if (voter) {
			if (Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_removed_seen WHERE voter = ? AND day = ?', voter, day).one().n) > 0) return { ok: true, counted: false };
			this.sql.exec('INSERT INTO ampere_removed_seen (voter, day) VALUES (?, ?)', voter, day);
		}
		this.sql.exec('INSERT INTO ampere_removals (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1', day);
		this.sql.exec('DELETE FROM ampere_removals WHERE day < ?', day - 400);
		return { ok: true, counted: true };
	}

	static FEEDBACK_REASONS = ['bug', 'slow', 'missing', 'look', 'privacy', 'update', 'better', 'testing', 'other'];
	recordAmpereFeedback(b, voter = '') {
		const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, n);
		const reason = clean(b?.reason, 16);
		if (!ReviewsDO.FEEDBACK_REASONS.includes(reason)) return { error: 'Invalid reason' };
		const text = clean(b?.text, 600), email = clean(b?.email, 120);
		if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'That email does not look right' };
		const version = /^\d+\.\d+\.\d+$/.test(String(b?.version || '')) ? String(b.version) : '';
		const d = Math.floor(Number(b?.days)); const days = Number.isFinite(d) && d >= 0 && d < 5000 ? d : -1;
		const now = Date.now();
		if (voter && Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_feedback WHERE voter = ? AND created > ?', voter, now - DAY).one().n) >= FEEDBACK_PER_VOTER_PER_DAY) return { ok: true, ignored: true };
		this.sql.exec('INSERT INTO ampere_feedback (created, reason, text, email, version, days, voter) VALUES (?, ?, ?, ?, ?, ?, ?)', now, reason, text, email, version, days, voter);
		this.sql.exec('DELETE FROM ampere_feedback WHERE id <= (SELECT MAX(id) FROM ampere_feedback) - ?', MAX_FEEDBACK);
		return { ok: true };
	}
	ampereFeedback() {
		const rows = this.sql.exec('SELECT id, created, reason, text, email, version, days FROM ampere_feedback ORDER BY id DESC LIMIT 200').toArray();
		const byReason = this.sql.exec('SELECT reason, COUNT(*) AS n FROM ampere_feedback GROUP BY reason ORDER BY n DESC').toArray();
		const total = Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_feedback').one().n) || 0;
		const avgDays = this.sql.exec('SELECT AVG(days) AS d FROM ampere_feedback WHERE days >= 0').toArray()[0]?.d;
		return { total, byReason, averageDays: avgDays == null ? null : Math.round(Number(avgDays) * 10) / 10, feedback: rows };
	}
	clearAmpereFeedback(id) {
		if (id > 0) this.sql.exec('DELETE FROM ampere_feedback WHERE id = ?', id); else this.sql.exec('DELETE FROM ampere_feedback');
		return { ok: true };
	}

	static ERROR_KINDS = ['update', 'install', 'addon', 'revert', 'boot'];
	static ERROR_STAGES = ['download', 'save', 'check', 'backup', 'install', 'verify', 'reload', 'health', 'revert', 'folder', 'other'];
	recordAmpereError(b, voter = '') {
		const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
		const kind = clean(b?.kind, 16), stage = clean(b?.stage, 16);
		const version = clean(b?.version, 32), toVersion = clean(b?.to, 32);
		const VER = /^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i;
		if (!ReviewsDO.ERROR_KINDS.includes(kind)) return { error: 'Invalid kind' };
		if (!ReviewsDO.ERROR_STAGES.includes(stage)) return { error: 'Invalid stage' };
		if (!VER.test(version) || (toVersion && !VER.test(toVersion))) return { error: 'Invalid version' };
		const message = clean(b?.message, 300);
		if (!message) return { error: 'Empty message' };
		const file = clean(b?.file, 80).replace(/[^\w.\- ]/g, '');
		const installHash = /^[0-9a-f]{64}$/i.test(String(b?.installHash || '')) ? String(b.installHash).toLowerCase() : '';
		const now = Date.now();
		if (voter && Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_errors WHERE voter = ? AND created > ?', voter, now - DAY).one().n) >= ERRORS_PER_VOTER_PER_DAY) return { ok: true, ignored: true };
		this.sql.exec('INSERT INTO ampere_errors (created, kind, stage, version, to_version, message, file, install_hash, voter) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', now, kind, stage, version, toVersion, message, file, installHash, voter);
		this.sql.exec('DELETE FROM ampere_errors WHERE id <= (SELECT MAX(id) FROM ampere_errors) - ?', MAX_ERRORS);   // only the newest ones are kept
		return { ok: true };
	}

	// For the admin only (the Pages function checks that): the newest errors, plus counts by stage and by version
	ampereErrors() {
		const rows = this.sql.exec('SELECT id, created, kind, stage, version, to_version AS toVersion, message, file FROM ampere_errors ORDER BY id DESC LIMIT 200').toArray();
		const byStage = this.sql.exec('SELECT stage, COUNT(*) AS n FROM ampere_errors GROUP BY stage ORDER BY n DESC').toArray();
		const byVersion = this.sql.exec("SELECT CASE WHEN to_version = '' THEN version ELSE to_version END AS version, COUNT(*) AS n FROM ampere_errors GROUP BY 1 ORDER BY n DESC LIMIT 20").toArray();
		const total = Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_errors').one().n) || 0;
		return { total, byStage, byVersion, errors: rows };
	}
	clearAmpereErrors(id) {
		if (id > 0) this.sql.exec('DELETE FROM ampere_errors WHERE id = ?', id); else this.sql.exec('DELETE FROM ampere_errors');
		return { ok: true };
	}

	recordAmpereDownload(b) {
		const eventId = String(b?.eventId || '');
		const method = String(b?.method || '');
		const version = String(b?.version || '');
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) return { error: 'Invalid event ID' };
		if (!['zip', 'folder'].includes(method)) return { error: 'Invalid method' };
		if (version.length > 32 || !/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) return { error: 'Invalid version' };
		this.sql.exec('INSERT OR IGNORE INTO ampere_downloads (event_id, method, version, created) VALUES (?, ?, ?, ?)', eventId, method, version, Date.now());
		return { ok: true };
	}

	recordAmpereInstall(b, voter = '') {
		const installHash = String(b?.installHash || '');
		const version = String(b?.version || '');
		if (!/^[0-9a-f]{64}$/i.test(installHash)) return { error: 'Invalid installation hash' };
		if (version.length > 32 || !/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) return { error: 'Invalid version' };
		const now = Date.now(), day = Math.floor(now / DAY);
		const os = String(b?.os || '').replace(/[^\w .-]/g, '').slice(0, 20), browser = String(b?.browser || '').replace(/[^\w .-]/g, '').slice(0, 30);
		const known = this.sql.exec('SELECT last_day FROM ampere_installs WHERE install_hash = ?', installHash).toArray()[0];
		if (!known) {
			// a new ID: one address may start only a few per day, which covers a family or an office but not a script
			this.sql.exec('DELETE FROM ampere_new WHERE at < ?', now - DAY);
			if (voter && Number(this.sql.exec('SELECT COUNT(*) AS n FROM ampere_new WHERE voter = ?', voter).one().n) >= NEW_IDS_PER_VOTER_PER_DAY) return { ok: true, ignored: true };
			if (voter) this.sql.exec('INSERT INTO ampere_new (voter, at) VALUES (?, ?)', voter, now);
			this.sql.exec('INSERT INTO ampere_installs (install_hash, version, first_seen, last_seen, days_seen, last_day, os, browser) VALUES (?, ?, ?, ?, 1, ?, ?, ?)', installHash, version, now, now, day, os, browser);
			this.pruneAmpereInstalls(now);
			return { ok: true };
		}
		// a known ID: a check-in on a new calendar day (UTC) adds a day; several on the same day change nothing but the version and time
		this.sql.exec('UPDATE ampere_installs SET version = ?, last_seen = ?, days_seen = days_seen + ?, last_day = ?, os = ?, browser = ? WHERE install_hash = ?', version, now, known.last_day === day ? 0 : 1, day, os, browser, installHash);
		return { ok: true };
	}

	// IDs that never came back after a week, and IDs silent for half a year, are forgotten, so made-up or abandoned IDs do not pile up
	pruneAmpereInstalls(now) {
		this.sql.exec('DELETE FROM ampere_installs WHERE (days_seen < ? AND last_seen < ?) OR last_seen < ?', CONFIRM_DAYS, now - 7 * DAY, now - 180 * DAY);
	}

	submit(b, voter) {
		const product = String(b.product || '');
		const stars = Math.round(Number(b.stars));
		const email = String(b.email || '').trim().toLowerCase();
		const text = String(b.text || '').trim().replace(/\r\n/g, '\n');
		const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);   // optional, shown with the review
		const priv = b.private === true || b.private === 1 ? 1 : 0;
		if (!PRODUCT.test(product)) return { error: 'Unknown product' };
		if (!(stars >= 1 && stars <= 5)) return { error: 'Choose 1 to 5 stars' };
		if (!EMAIL.test(email)) return { error: 'Enter a valid email address' };
		if (text.length > MAX_TEXT) return { error: `Keep the review under ${MAX_TEXT} characters` };
		const now = Date.now();
		// a limit per visitor (a hash of the address), so one person cannot flood the list
		this.sql.exec('DELETE FROM voters WHERE at < ?', now - DAY);
		const used = this.sql.exec('SELECT COUNT(*) AS n FROM voters WHERE voter = ?', voter).one().n;
		if (voter && used >= PER_VOTER_PER_DAY) return { error: 'Too many reviews from this connection today. Try again tomorrow.' };
		if (voter) this.sql.exec('INSERT INTO voters (voter, at) VALUES (?, ?)', voter, now);
		// one review per email and product: sending again replaces the earlier one
		const had = this.sql.exec('SELECT id FROM reviews WHERE product = ? AND email = ?', product, email).toArray().length > 0;
		// sending again keeps a review the admin hid hidden; changing the words clears the admin's label, which was about the old words
		this.sql.exec(`INSERT INTO reviews (product, stars, email, text, created, updated, is_private, name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (product, email) DO UPDATE SET stars = excluded.stars, label = CASE WHEN excluded.text <> reviews.text THEN '' ELSE reviews.label END, reply = CASE WHEN excluded.text <> reviews.text THEN '' ELSE reviews.reply END, reply_at = CASE WHEN excluded.text <> reviews.text THEN 0 ELSE reviews.reply_at END, text = excluded.text, updated = excluded.updated, is_private = excluded.is_private, name = excluded.name`, product, stars, email, text, now, now, priv, name);
		return { ok: true, replaced: had };
	}

	list(product, admin) {
		if (!PRODUCT.test(product)) return { error: 'Unknown product' };
		// hidden reviews count for nothing in public; private ones keep their stars but never show their words
		const stats = this.sql.exec('SELECT COUNT(*) AS n, AVG(stars) AS avg FROM reviews WHERE product = ? AND hidden = 0', product).one();
		const counts = [0, 0, 0, 0, 0];
		for (const r of this.sql.exec('SELECT stars, COUNT(*) AS n FROM reviews WHERE product = ? AND hidden = 0 GROUP BY stars', product)) counts[r.stars - 1] = r.n;
		// the public list shows only reviews that have words, newest first; emails are never included
		const rows = this.sql.exec(admin
			? 'SELECT id, stars, name, email, text, created, updated, hidden, label, reply, reply_at, is_private AS private FROM reviews WHERE product = ? ORDER BY updated DESC LIMIT 500'
			: "SELECT stars, name, text, label, reply, reply_at, updated FROM reviews WHERE product = ? AND hidden = 0 AND is_private = 0 AND text <> '' ORDER BY updated DESC LIMIT 50", product).toArray();
		return { count: stats.n, average: stats.n ? Math.round(stats.avg * 10) / 10 : 0, counts, reviews: rows };
	}

	setHidden(id, hidden) {
		if (!Number.isInteger(id)) return { error: 'Bad id' };
		this.sql.exec('UPDATE reviews SET hidden = ? WHERE id = ?', hidden ? 1 : 0, id);
		return { ok: true, hidden };
	}

	setLabel(id, label) {
		if (!Number.isInteger(id)) return { error: 'Bad id' };
		if (!LABELS.includes(label)) return { error: 'Unknown label' };
		this.sql.exec('UPDATE reviews SET label = ? WHERE id = ?', label, id);
		return { ok: true, label };
	}

	// The admin's public answer to a review (empty text removes it). It is cleared if the reviewer changes their words, like the label.
	setReply(id, text) {
		if (!Number.isInteger(id)) return { error: 'Bad id' };
		const t = String(text ?? '').replace(/\r\n/g, '\n').trim();
		if (t.length > MAX_REPLY) return { error: `Keep the reply under ${MAX_REPLY} characters` };
		this.sql.exec('UPDATE reviews SET reply = ?, reply_at = ? WHERE id = ?', t, t ? Date.now() : 0, id);
		return { ok: true, reply: t };
	}

	remove(id) {
		if (!Number.isInteger(id)) return { error: 'Bad id' };
		this.sql.exec('DELETE FROM reviews WHERE id = ?', id);
		return { ok: true };
	}
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// The worker itself serves nothing: reviews go through the Pages Function.
export default { fetch: () => new Response('Not found', { status: 404 }) };
