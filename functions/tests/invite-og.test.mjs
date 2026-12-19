// Tests for ChatRooms invite link previews. Run: node functions/tests/invite-og.test.mjs
// The middleware itself needs Cloudflare's HTMLRewriter; it is run here only when one is available (npm i htmlrewriter in a scratch folder, HTMLREWRITER=that path).
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const { validInvite, inviteMeta, esc } = await import('../_lib/invite-og.js');
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

ok(validInvite(b64('room-123')), 'a normal invite is accepted');
ok(validInvite(b64('Ünïcode room')), 'a UTF-8 room id is accepted');
ok(!validInvite(''), 'an empty invite is refused');
ok(!validInvite(null), 'a missing invite is refused');
ok(!validInvite('<script>alert(1)</script>'), 'markup is refused');
ok(!validInvite('a'.repeat(500)), 'a very long invite is refused');
ok(!validInvite(btoa('bad\u0001room')), 'control characters in the room are refused');
ok(!validInvite('!!!!'), 'text that is not base64 is refused');

const m = inviteMeta('https://x.test', 'https://x.test/Projects/Chat/App/?invite=abcd');
ok(m.tags['og:image'] === 'https://x.test/Projects/Chat/Preview.jpg' && m.tags['og:image:width'] === '1200', 'the picture is the 1200 x 630 JPEG');
ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(JSON.stringify(m)), 'no emoji in the preview text');
ok(!JSON.stringify(m).includes('abcd') || m.url.includes('abcd'), 'the room is not repeated in the preview text');
ok(esc('a"<b>&') === 'a&quot;&lt;b&gt;&amp;', 'values are escaped');

let HR = null; try { HR = (await import(process.env.HTMLREWRITER || 'htmlrewriter')).HTMLRewriter; } catch { /* not installed */ }
if (HR) {
	globalThis.HTMLRewriter = HR;
	const fs = await import('node:fs');
	const page = fs.readFileSync(new URL('../../Projects/Chat/App/index.html', import.meta.url), 'utf8');
	const { onRequest } = await import('../Projects/Chat/App/_middleware.js');
	const run = async (qs) => {
		const res = await onRequest({ request: new Request('https://x.test/Projects/Chat/App/' + qs), next: async () => new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) });
		return { res, html: await res.text() };
	};
	const a = await run('?invite=' + encodeURIComponent(b64('room-123')));
	ok(a.html.includes('<meta property="og:title" content="You are invited to a chat on ChatRooms"'), 'invite: the title tag is replaced');
	ok((a.html.match(/property="og:title"/g) || []).length === 1 && (a.html.match(/property="og:image"/g) || []).length === 1, 'invite: no duplicate tags');
	ok(a.html.includes('name="twitter:card" content="summary_large_image"') && a.html.includes('property="og:url"'), 'invite: card type and url added');
	ok(a.res.headers.get('X-Robots-Tag') === 'noindex, nofollow' && a.res.headers.get('Content-Length') === String(new TextEncoder().encode(a.html).length), 'invite: noindex and an exact Content-Length');
	const b = await run('');
	ok(b.html === page, 'no invite: the page is untouched');
	const c = await run('?invite=' + encodeURIComponent('"><script>x</script>'));
	ok(c.html === page, 'bad invite: the page is untouched');
} else console.log('SKIP  middleware run (no HTMLRewriter here)');
console.log(bad ? `\n${bad} FAILED` : '\nAll passed'); process.exit(bad ? 1 : 0);
