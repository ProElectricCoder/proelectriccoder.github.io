// Tests for the status history kept by the reviews object (workers/reviews/index.js), against a real SQLite database.
// Run: node --no-warnings workers/reviews/tests/status-history.test.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'index.js'), 'utf8').replace("'./getaway.js'", JSON.stringify(pathToFileURL(path.join(here, '..', 'getaway.js')).href)).replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(c, e) { this.ctx = c; this.env = e; } }');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'st-')), 'do.mjs'); fs.writeFileSync(tmp, src);
const { ReviewsDO } = await import(pathToFileURL(tmp));

let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const makeSql = (db) => ({ exec(q, ...a) { const st = db.prepare(q); if (!/^\s*(SELECT|PRAGMA)/i.test(q)) { st.run(...a); return { toArray: () => [], one: () => ({}) }; } const rows = st.all(...a); return { toArray: () => rows, one: () => rows[0] }; } });
const DAY = 86400000, MIN = 60000;
const realNow = Date.now; let clock = Date.UTC(2026, 11, 10, 12); Date.now = () => clock;
const alarms = []; let alarm = null;
const mk = (env = {}) => { const db = new DatabaseSync(':memory:'); return { db, o: new ReviewsDO({ storage: { sql: makeSql(db), getAlarm: async () => alarm, setAlarm: async (t) => { alarm = t; alarms.push(t); } } }, env) }; };
const KEYS = ['site', 'chat', 'push', 'reviews', 'stats', 'updates', 'og'];
const round = (o, over = {}) => o.recordStatus(clock, KEYS.map((key) => ({ key, state: 'ok', ms: 80, ...(over[key] || {}) })));

{ // an empty history
	const { o } = mk(); const h = o.statusHistory();
	ok(Object.keys(h.checks).length === 7 && h.checks.site.days.length === 30 && h.checks.site.uptime30d === null && h.incidents.length === 0, 'with no data every service has 30 empty days and no uptime figure');
}
{ // a good day and one outage
	const { o } = mk();
	for (let i = 0; i < 10; i++) { round(o); clock += 5 * MIN; }
	round(o, { reviews: { state: 'down', ms: 8000 } }); clock += 5 * MIN;
	round(o, { reviews: { state: 'down', ms: 8000 } }); clock += 5 * MIN;
	round(o, { stats: { state: 'down', ms: 8000 } }); clock += 5 * MIN;   // a single failure
	for (let i = 0; i < 3; i++) { round(o); clock += 5 * MIN; }
	const h = o.statusHistory(), c = h.checks;
	ok(c.site.uptime24h === 100 && c.site.uptime7d === 100 && c.site.uptime30d === 100, 'a service that never failed has 100% uptime');
	ok(c.reviews.uptime24h === +(100 * 14 / 16).toFixed(2), 'two failures in 16 checks give ' + c.reviews.uptime24h + '% (24 hours)');
	ok(c.reviews.days[29].total === 16 && c.reviews.days[29].down === 2, 'today\'s summary counts both');
	ok(h.incidents.length === 1 && h.incidents[0].key === 'reviews' && h.incidents[0].ongoing === false, 'two failed checks in a row are one outage, a single failure is not');
	ok(h.incidents[0].to - h.incidents[0].from === 10 * MIN, 'an outage runs from its first failed check to the first good answer after it');
	ok(c.site.current.state === 'ok' && c.site.current.ms === 80, 'the latest answer is reported');
}
{ // an outage that is still going
	const { o } = mk();
	round(o); clock += 5 * MIN; round(o, { chat: { state: 'down', ms: 8000 } }); clock += 5 * MIN; round(o, { chat: { state: 'down', ms: 8000 } });
	const h = o.statusHistory(); ok(h.incidents[0] && h.incidents[0].ongoing === true && h.incidents[0].to === null, 'an outage that has not ended is marked ongoing');
}
{ // slow and warn do not count against uptime
	const { o } = mk();
	round(o, { push: { state: 'warn' }, site: { state: 'slow', ms: 2000 } });
	const c = o.statusHistory().checks; ok(c.push.uptime7d === 100 && c.site.uptime7d === 100 && c.push.days[29].soft === 1, 'slow and "needs attention" answers count as up, but are shown in the day summary');
}
{ // old data is dropped
	const { o, db } = mk();
	round(o); clock += 4 * DAY; round(o);
	ok(db.prepare('SELECT COUNT(*) AS n FROM status_checks').get().n === 7, 'single results older than 3 days are removed');
	ok(o.statusHistory().checks.site.days.filter((d) => d.total).length === 2, 'but the daily summaries stay');
	clock += 40 * DAY; round(o);
	ok(db.prepare('SELECT COUNT(*) AS n FROM status_days').get().n === 7, 'summaries older than 35 days are removed');
}
{ // the alarm
	alarm = null; const { o } = mk();
	await o.armStatusAlarm(); ok(alarm !== null && alarm - clock <= 30000, 'the first request sets the alarm');
	const before = alarms.length; await o.armStatusAlarm(); ok(alarms.length === before, 'and only once');
	const { o: o2 } = mk(); await o2.armStatusAlarm(); ok(alarms.length === before, 'an existing alarm is not replaced');
}
{ // the checks themselves, against a pretend site
	const calls = []; const realFetch = globalThis.fetch;
	globalThis.fetch = async (url) => { calls.push(String(url)); const u = new URL(url);
		if (u.pathname === '/api/ChatRooms/status-check') return new Response('no', { status: 401 });
		if (u.pathname === '/api/push/config') return Response.json({ publicKey: '' });
		if (u.pathname === '/api/ampere-stats') return new Response('x', { status: 503 });
		if (u.pathname === '/api/reviews') return Response.json({ count: 3 });
		if (u.pathname === '/Projects/Ampere/Changelog.json') return Response.json({ releases: [{ version: '1.0.0' }] });
		if (u.pathname === '/api/og') return new Response('', { status: 400 });
		return new Response('<svg/>');
	};
	alarm = 1; const { o, db } = mk({ STATUS_BASE: 'https://example.test' });
	const res = await o.runStatusChecks(); const s = Object.fromEntries(res.map((r) => [r.key, r.state]));
	ok(s.site === 'ok' && s.chat === 'ok' && s.reviews === 'ok' && s.updates === 'ok' && s.og === 'ok', 'good answers are recorded as ok');
	ok(s.push === 'warn' && s.stats === 'down', 'an empty push key is "needs attention", a 503 is down');
	ok(calls.every((u) => u.startsWith('https://example.test/')) && calls.length === 7, 'every check asks the configured site, once');
	ok(db.prepare('SELECT COUNT(*) AS n FROM status_checks').get().n === 7, 'and the answers are stored');
	globalThis.fetch = async () => { throw new Error('offline'); };
	const down = await o.runStatusChecks(); ok(down.every((r) => r.state === 'down'), 'when nothing answers, everything is down (and nothing throws)');
	alarm = null; await o.alarm(); ok(alarm !== null && alarm > clock, 'the alarm schedules the next round');
	globalThis.fetch = realFetch;
}
Date.now = realNow;
console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
