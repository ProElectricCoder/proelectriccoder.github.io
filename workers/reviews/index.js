// Reviews store: one Durable Object (SQLite) that holds every review.
// It is called only by the Pages Function in functions/api/reviews.js, which checks the request first.
// Deploy: cd workers/reviews && npx wrangler deploy      (see README.md in this folder)
import { DurableObject } from 'cloudflare:workers';

const MAX_TEXT = 1000;
const MAX_REPLY = 500;
const PER_VOTER_PER_DAY = 5;
const DAY = 24 * 60 * 60 * 1000;
const PRODUCT = /^[a-z0-9-]{1,40}$/;
const LABELS = ['', 'bug', 'fixed'];   // set by the admin only; '' means no label
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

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
	}

	async fetch(request) {
		const url = new URL(request.url);
		try {
			if (request.method === 'POST' && url.pathname === '/submit') return json(this.submit(await request.json(), request.headers.get('x-voter') || ''));
			if (request.method === 'GET' && url.pathname === '/list') return json(this.list(url.searchParams.get('product') || '', false));
			if (request.method === 'GET' && url.pathname === '/admin') return json(this.list(url.searchParams.get('product') || '', true));
			if (request.method === 'DELETE' && url.pathname === '/admin') return json(this.remove(Number(url.searchParams.get('id'))));
			if (request.method === 'PATCH' && url.pathname === '/reply') return json(this.setReply(Number(url.searchParams.get('id')), (await request.json()).text));
			if (request.method === 'PATCH' && url.pathname === '/label') return json(this.setLabel(Number(url.searchParams.get('id')), url.searchParams.get('label') || ''));
			if (request.method === 'PATCH' && url.pathname === '/admin') return json(this.setHidden(Number(url.searchParams.get('id')), url.searchParams.get('hidden') === '1'));
			if (request.method === 'GET' && url.pathname === '/ampere/stats') return json(this.ampereStats());
			if (request.method === 'POST' && url.pathname === '/ampere/download') return json(this.recordAmpereDownload(await request.json()));
			if (request.method === 'POST' && url.pathname === '/ampere/install') return json(this.recordAmpereInstall(await request.json()));
		} catch (e) { return json({ error: 'Bad request' }, 400); }
		return json({ error: 'Not found' }, 404);
	}

	ampereStats() {
		const installs = this.sql.exec('SELECT COUNT(*) AS n FROM ampere_installs').one().n;
		const active = this.sql.exec('SELECT COUNT(*) AS n FROM ampere_installs WHERE last_seen >= ?', Date.now() - 30 * DAY).one().n;
		const newInstalls = this.sql.exec('SELECT COUNT(*) AS n FROM ampere_installs WHERE first_seen >= ?', Date.now() - 30 * DAY).one().n;
		const downloads = this.sql.exec(`
			SELECT COUNT(*) AS total,
				SUM(CASE WHEN method = 'zip' THEN 1 ELSE 0 END) AS zip,
				SUM(CASE WHEN method = 'folder' THEN 1 ELSE 0 END) AS folder
			FROM ampere_downloads
		`).one();
		return {
			installations: Number(installs) || 0,
			activeLast30Days: Number(active) || 0,
			newLast30Days: Number(newInstalls) || 0,
			downloads: Number(downloads.total) || 0,
			zipDownloads: Number(downloads.zip) || 0,
			folderDownloads: Number(downloads.folder) || 0
		};
	}

	recordAmpereDownload(b) {
		const eventId = String(b?.eventId || '');
		const method = String(b?.method || '');
		const version = String(b?.version || '');
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId)) return { error: 'Invalid event ID' };
		if (!['zip', 'folder'].includes(method)) return { error: 'Invalid method' };
		if (version.length > 32 || !/^\\d+\\.\\d+\\.\\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) return { error: 'Invalid version' };
		this.sql.exec('INSERT OR IGNORE INTO ampere_downloads (event_id, method, version, created) VALUES (?, ?, ?, ?)', eventId, method, version, Date.now());
		return { ok: true };
	}

	recordAmpereInstall(b) {
		const installHash = String(b?.installHash || '');
		const version = String(b?.version || '');
		if (!/^[0-9a-f]{64}$/i.test(installHash)) return { error: 'Invalid installation hash' };
		if (version.length > 32 || !/^\\d+\\.\\d+\\.\\d+(?:[-+][a-z0-9.-]+)?$/i.test(version)) return { error: 'Invalid version' };
		const now = Date.now();
		this.sql.exec(`INSERT INTO ampere_installs (install_hash, version, first_seen, last_seen)
			VALUES (?, ?, ?, ?)
			ON CONFLICT (install_hash) DO UPDATE SET version = excluded.version, last_seen = excluded.last_seen`, installHash, version, now, now);
		return { ok: true };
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
