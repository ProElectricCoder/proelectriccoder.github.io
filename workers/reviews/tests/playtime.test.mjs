// Tests for play time counting (workers/reviews/index.js and functions/api/playtime.js), against a real SQLite database.
// Run: node --no-warnings workers/reviews/tests/playtime.test.mjs
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'index.js'), 'utf8').replace("'./getaway.js'", JSON.stringify(pathToFileURL(path.join(here, '..', 'getaway.js')).href)).replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(c) { this.ctx = c; } }');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pt-')), 'do.mjs'); fs.writeFileSync(tmp, src);
const { ReviewsDO } = await import(pathToFileURL(tmp));
const { onRequest } = await import(pathToFileURL(path.join(here, '..', '..', '..', 'functions', 'api', 'playtime.js')));

let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const makeSql = (db) => ({ exec(q, ...a) { const st = db.prepare(q); if (!/^\s*(SELECT|PRAGMA)/i.test(q)) { st.run(...a); return { toArray: () => [] }; } const rows = st.all(...a); return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() }; } });
let clock = Date.UTC(2026, 11, 10, 6); Date.now = () => clock;
const o = new ReviewsDO({ storage: { sql: makeSql(new DatabaseSync(':memory:')), getAlarm: async () => 1, setAlarm: async () => {} } }, {});
const env = { REVIEWS_DO: { idFromName: (n) => n, get: () => ({ fetch: (u, init) => o.fetch(new Request(u, init)) }) } };
const player = '11111111-2222-4333-8444-555555555555';
const send = (body) => onRequest({ env, request: new Request('https://x/api/playtime', { method: 'POST', headers: { 'CF-Connecting-IP': '1.2.3.4' }, body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const report = (secs, extra) => send({ game: 'tiny-ecosystem', place: 'itch', player, secs, ...extra });

let r = await report(5, { visit: true });
ok(r.status === 200 && r.headers.get('Access-Control-Allow-Origin') === '*', 'a report from another site is accepted');
clock += 30000; await report(30);
let d = o.playtime('tiny-ecosystem');
ok(d.players === 1 && d.list[0].secs === 35 && d.list[0].visits === 1, 'time adds up');
clock += 1000; await report(90);
ok(o.playtime('tiny-ecosystem').list[0].secs === 38, 'a report cannot add more time than has passed');
clock += 86400000; await report(5, { visit: true });
d = o.playtime('tiny-ecosystem');
ok(d.cameBack === 1 && d.list[0].visits === 2 && d.list[0].days === 2, 'coming back another day is counted');
ok(d.list[0].player.length === 6 && !JSON.stringify(d).includes(player), 'the random player number is not stored as it is');
ok((await send('nonsense')).status === 400 && (await send({ game: 'other', place: 'itch', player, secs: 5 })).status === 400, 'bad reports are refused');
for (let i = 0; i < 40; i++) await send({ game: 'tiny-ecosystem', place: 'itch', player: '11111111-2222-4333-8444-' + String(i).padStart(12, '0'), secs: 5 });
ok(o.playtime('tiny-ecosystem').players <= 31, 'one address cannot flood the list');
const get = await onRequest({ env, request: new Request('https://x/api/playtime?game=tiny-ecosystem') });
ok(get.status === 403, 'only the admin can read it');
if (bad) process.exit(1);
