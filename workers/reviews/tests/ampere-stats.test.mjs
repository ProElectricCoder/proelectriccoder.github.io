// Tests for how Ampere users are counted (workers/reviews/index.js), against a real SQLite database.
// Run: node --no-warnings workers/reviews/tests/ampere-stats.test.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'index.js'), 'utf8').replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(c) { this.ctx = c; } }');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rv-')), 'do.mjs'); fs.writeFileSync(tmp, src);
const { ReviewsDO } = await import(pathToFileURL(tmp));

let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const makeSql = (db) => ({ exec(q, ...a) { const st = db.prepare(q); if (!/^\s*(SELECT|PRAGMA)/i.test(q)) { st.run(...a); return { toArray: () => [], one: () => ({}) }; } const rows = st.all(...a); return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() }; } });
const DAY = 86400000, id = (n) => String(n).padStart(64, '0'), V = '1.30.0';
const realNow = Date.now; let clock = Date.UTC(2026, 11, 10, 6);   // a fixed morning (UTC), so adding an hour never crosses midnight
Date.now = () => clock;
const mk = (db = new DatabaseSync(':memory:')) => ({ db, o: new ReviewsDO({ storage: { sql: makeSql(db) } }, {}) });

{ // a fresh install is pending until it comes back on another day
	const { o } = mk();
	o.recordAmpereInstall({ installHash: id(1), version: V }, 'a');
	let s = o.ampereStats(); ok(s.users === 0 && s.pending === 1 && s.installations === 1, 'a new install is pending, not yet a user');
	clock += 3600000; o.recordAmpereInstall({ installHash: id(1), version: V }, 'a');
	s = o.ampereStats(); ok(s.users === 0, 'another check-in the same day does not confirm it');
	clock += DAY; o.recordAmpereInstall({ installHash: id(1), version: V }, 'a');
	s = o.ampereStats(); ok(s.users === 1 && s.pending === 0, 'a check-in on a second day makes it a user');
	ok(s.newLast30Days === 1, 'it also counts as new in the last 30 days');
	clock += 31 * DAY; s = o.ampereStats(); ok(s.users === 0 && s.activeLast30Days === 0, 'a user silent for 30 days stops counting');
	o.recordAmpereInstall({ installHash: id(1), version: V }, 'a'); s = o.ampereStats(); ok(s.users === 1, 'and counts again when it returns (it is still the same install)');
}
{ // made-up IDs
	const { o } = mk();
	for (let i = 0; i < 20; i++) o.recordAmpereInstall({ installHash: id(100 + i), version: V }, 'script');
	ok(o.ampereStats().installations === 5, 'one address can start only 5 new install IDs a day');
	ok(o.recordAmpereInstall({ installHash: id(500), version: V }, 'script').ignored === true, 'the extra ones are quietly ignored');
	o.recordAmpereInstall({ installHash: id(501), version: V }, 'other'); ok(o.ampereStats().installations === 6, 'another address is not affected');
	clock += DAY + 1000; o.recordAmpereInstall({ installHash: id(502), version: V }, 'script'); ok(o.ampereStats().installations >= 2, 'the limit resets after a day');
}
{ // stray IDs are forgotten
	const { o, db } = mk();
	o.recordAmpereInstall({ installHash: id(1), version: V }, 'a'); clock += 8 * DAY;
	o.recordAmpereInstall({ installHash: id(2), version: V }, 'b');
	ok(db.prepare('SELECT COUNT(*) n FROM ampere_installs WHERE install_hash = ?').get(id(1)).n === 0, 'an ID that never came back within a week is removed');
	ok(db.prepare('SELECT COUNT(*) n FROM ampere_installs WHERE install_hash = ?').get(id(2)).n === 1, 'a new one is kept');
}
{ // input checks and the old table
	const { o } = mk();
	ok(o.recordAmpereInstall({ installHash: 'zz', version: V }).error && o.recordAmpereInstall({ installHash: id(1), version: 'x' }).error, 'bad hashes and versions are refused');
	const db = new DatabaseSync(':memory:');   // a table from before this change: one seen twice a day apart, one seen once
	db.exec('CREATE TABLE ampere_installs (install_hash TEXT PRIMARY KEY, version TEXT NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL)');
	const now = clock; db.prepare('INSERT INTO ampere_installs VALUES (?,?,?,?)').run(id(1), V, now - 5 * DAY, now - DAY); db.prepare('INSERT INTO ampere_installs VALUES (?,?,?,?)').run(id(2), V, now - DAY, now - DAY);
	const m = mk(db).o; const s = m.ampereStats();
	ok(s.users === 1 && s.pending === 1 && s.installations === 2, 'an older table is upgraded: the install seen on two days is a user, the other is pending');
	ok(typeof s.downloads === 'number' && 'zipDownloads' in s, 'the download numbers are still there');
}
Date.now = realNow;
console.log(bad ? `\n${bad} FAILED` : '\nAll passed'); process.exit(bad ? 1 : 0);
