// Tests for Getaway invite links. Run: node functions/tests/getaway-invite.test.mjs
const { validRoom, signStats, readStats, inviteMeta, renderCard, drawable } = await import('../_lib/getaway-invite.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const stats = { name: 'Zoë', rank: 3, points: 120, wins: 4, games: 6 };
const by = await signStats(stats, 'secret');
ok(JSON.stringify(await readStats(by, 'secret')) === JSON.stringify(stats), 'signed stats read back');
ok(await readStats(by, 'other') === null, 'another key is refused');
ok(await readStats((by[0] === 'W' ? 'X' : 'W') + by.slice(1), 'secret') === null, 'changed stats are refused');
ok(await readStats('junk', 'secret') === null && await readStats(by, '') === null, 'junk and a missing key are refused');
ok(validRoom('getaway-a1b2c3') && !validRoom('getaway-"><x') && !validRoom(null), 'only room codes are decorated');
const m = inviteMeta('https://x.test', 'getaway-abc', by, stats);
ok(m.title.startsWith('Zoë invites you') && m.tags['og:image'].includes('/api/getaway-card?v=5&by='), 'the preview names the inviter and links the picture');
ok(!inviteMeta('https://x.test', 'getaway-abc', null, null).tags['og:image'], 'without stats the usual picture stays');
ok(drawable('علي Sam') === 'Sam', 'letters the card cannot draw are dropped');
const png = await renderCard({ ...stats, name: 'A very long player name' });
ok(png[1] === 80 && png[2] === 78 && png.length > 3000, 'a PNG is drawn');
if (process.env.CARD_OUT) (await import('node:fs')).writeFileSync(process.env.CARD_OUT, await renderCard({ name: 'ProElectricCoder', rank: 3, points: 1240, wins: 14, games: 17 }));
process.exit(bad ? 1 : 0);
