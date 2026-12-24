// Tests for how Ampere users are counted (workers/reviews/index.js), against a real SQLite database.
// Run: node --no-warnings workers/reviews/tests/ampere-stats.test.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'index.js'), 'utf8').replace("'./getaway.js'", JSON.stringify(pathToFileURL(path.join(here, '..', 'getaway.js')).href)).replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(c) { this.ctx = c; } }');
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
{ // error reports from Ampere
	const { o } = mk();
	const e = { kind: 'update', stage: 'install', version: '1.29.4', to: '1.30.0', message: 'NewTabJS.js was not written correctly', file: 'NewTabJS.js' };
	ok(o.recordAmpereError(e, 'a').ok === true, 'a valid error report is stored');
	ok(o.recordAmpereError({ ...e, kind: 'hack' }, 'a').error && o.recordAmpereError({ ...e, stage: 'x' }, 'a').error, 'unknown kinds and stages are refused');
	ok(o.recordAmpereError({ ...e, version: 'abc' }, 'a').error && o.recordAmpereError({ ...e, message: '  ' }, 'a').error, 'bad versions and empty messages are refused');
	const long = o.recordAmpereError({ ...e, message: 'x'.repeat(1000), file: '../../etc/passwd' }, 'a'); const r = o.ampereErrors().errors[0];
	ok(long.ok && r.message.length === 300 && !/[\/]/.test(r.file), 'messages are cut to 300 characters and file names are cleaned');
	for (let i = 0; i < 40; i++) o.recordAmpereError(e, 'spam');
	ok(Number(o.sql.exec("SELECT COUNT(*) AS n FROM ampere_errors WHERE voter = 'spam'").one().n) === 30, 'one address may send 30 error reports a day');
	const s = o.ampereErrors(); ok(s.total >= 31 && s.byStage[0].stage === 'install' && s.byVersion[0].version === '1.30.0', 'the admin list counts by stage and by version');
	o.clearAmpereErrors(0); ok(o.ampereErrors().total === 0, 'the admin can clear the list');
}
{ // "why did you remove Ampere?" answers
	const { o } = mk();
	ok(o.recordAmpereFeedback({ reason: 'bug', text: 'it crashed', email: 'a@b.co', version: '1.30.0', days: 4 }, 'v').ok === true, 'an answer is stored');
	ok(o.recordAmpereFeedback({ reason: 'nope' }, 'v').error && o.recordAmpereFeedback({ reason: 'bug', email: 'not-an-email' }, 'v').error, 'unknown reasons and bad emails are refused');
	ok(o.recordAmpereFeedback({ reason: 'slow', text: 'y'.repeat(900), version: 'zzz', days: -5 }, 'v2').ok, 'long notes, bad versions and bad day counts are tolerated');
	const rows = o.ampereFeedback(); const long = rows.feedback.find((r) => r.reason === 'slow');
	ok(long.text.length === 600 && long.version === '' && long.days === -1, 'notes are cut to 600 characters and bad values dropped');
	for (let i = 0; i < 6; i++) o.recordAmpereFeedback({ reason: 'other' }, 'spam');
	ok(Number(o.sql.exec("SELECT COUNT(*) AS n FROM ampere_feedback WHERE voter = 'spam'").one().n) === 3, 'one address may send 3 answers a day');
	const s = o.ampereFeedback(); ok(s.byReason[0].reason === 'other' && s.averageDays === 4, 'the admin summary counts reasons and averages the days');
	o.clearAmpereFeedback(0); ok(o.ampereFeedback().total === 0, 'the admin can clear them');
}
Date.now = realNow;
{ // browser and system counts
	clock = Date.UTC(2026, 11, 10, 6); Date.now = () => clock;
	const { o } = mk();
	o.recordAmpereInstall({ installHash: id(1), version: V, os: 'Windows', browser: 'Chrome 131' }, 'a'); o.recordAmpereInstall({ installHash: id(2), version: V, os: 'Windows', browser: 'Edge 130' }, 'b'); o.recordAmpereInstall({ installHash: id(3), version: V, os: 'macOS', browser: 'Chrome 131' }, 'c');
	clock += DAY; for (const n of [1, 2, 3]) o.recordAmpereInstall({ installHash: id(n), version: V, os: n === 3 ? 'macOS' : 'Windows', browser: n === 2 ? 'Edge 130' : 'Chrome 131' }, 'z' + n);
	const d = o.ampereDetail();
	ok(d.byOs[0].name === 'Windows' && d.byOs[0].n === 2 && d.byOs[1].name === 'macOS', 'detail: installs are grouped by system');
	ok(d.byBrowser[0].name === 'Chrome 131' && d.byBrowser[0].n === 2, 'detail: installs are grouped by browser');
}
{ // the admin breakdown
	clock = Date.UTC(2026, 11, 10, 6); Date.now = () => clock;
	const { o } = mk();
	for (let i = 1; i <= 4; i++) o.recordAmpereInstall({ installHash: id(i), version: i < 4 ? '1.30.8' : '1.30.2' }, 'v' + i);
	clock += DAY; for (let i = 1; i <= 4; i++) o.recordAmpereInstall({ installHash: id(i), version: i < 4 ? '1.30.8' : '1.30.2' }, 'v' + i);
	let d = o.ampereDetail();
	ok(d.users === 4 && d.active.day === 4 && d.active.month === 4, 'detail: confirmed installs are counted as active');
	ok(d.latest === '1.30.8' && d.onLatest === 75 && d.byVersion.length === 2, 'detail: versions are grouped, newest first, with the share on the newest');
	clock += 20 * DAY; o.recordAmpereInstall({ installHash: id(1), version: '1.30.8' }, 'v1');
	d = o.ampereDetail();
	ok(d.active.day === 1 && d.lost === 3, 'detail: installs silent for two weeks are counted as lost');
	ok(d.retention.week.of === 4 && d.retention.week.kept === 1 && d.retention.week.percent === 25, 'detail: retention counts those still seen in the last week');
	ok(d.perDay.length === 14, 'detail: 14 days of new and removed counts');
	ok(o.recordAmpereRemoval('x').counted === true && o.recordAmpereRemoval('x').counted === false && o.recordAmpereRemoval('y').counted === true, 'removals: one count per visitor per day');
	d = o.ampereDetail(); ok(d.removals.total === 2 && d.removals.last30 === 2 && d.perDay.at(-1).removed === 2, 'removals: totals and today are counted');
}

console.log(bad ? `\n${bad} FAILED` : '\nAll passed'); process.exit(bad ? 1 : 0);
