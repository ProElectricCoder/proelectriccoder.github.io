// Checks the validators for call signaling from peers. Run: node Projects/Chat/tests/call-guards.test.mjs
const g = await import('../App/modules/call-guards.js');
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };

ok(g.cleanCallType('audio') === 'audio' && g.cleanCallType('video') === 'video' && g.cleanCallType('screen') === 'screen', 'known call types pass');
ok(['constructor', '__proto__', 'toString', '', 5, null, {}].every(t => g.cleanCallType(t) === null), 'anything else, including inherited object keys, is refused');
ok(g.cleanCallId('k3j9x8a7b6c5') === 'k3j9x8a7b6c5' && g.cleanCallId('a-b_c1') === 'a-b_c1', 'normal ids pass');
ok(['"] , [x="', 'a b', '', 'abc', 'x'.repeat(81), '<img>', 5, null].every(i => g.cleanCallId(i) === null), 'ids with quotes, brackets, spaces or odd lengths are refused');
const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n';
ok(g.cleanSdp(sdp) === sdp && g.cleanSdp('hello') === null && g.cleanSdp('v=0' + 'x'.repeat(200000)) === null && g.cleanSdp(5) === null, 'SDP must look like SDP and stay under 100 KB');
ok(g.cleanName('  Ann  ') === 'Ann' && g.cleanName(5) === 'Peer' && g.cleanName('') === 'Peer' && g.cleanName('x'.repeat(100)).length === 40, 'names are strings of at most 40 characters');
const c = g.cleanCandidate({ candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0, extra: 'dropped' });
ok(c && c.candidate === 'candidate:1' && c.sdpMid === '0' && c.sdpMLineIndex === 0 && !('extra' in c), 'a candidate is copied field by field, unknown fields dropped');
ok([null, 'x', 5, { candidate: 5 }, { candidate: 'c' }, { candidate: 'c', sdpMid: 5 }, { candidate: 'c', sdpMLineIndex: -1 }, { candidate: 'c', sdpMLineIndex: 1.5 }, { candidate: 'x'.repeat(3000), sdpMid: '0' }].every(x => g.cleanCandidate(x) === null), 'malformed candidates are refused, including ones naming neither sdpMid nor an index');
ok(g.gcMayNegotiate({ state: 'active' }) && g.gcMayNegotiate({ state: 'calling' }) && !g.gcMayNegotiate({ state: 'idle' }) && !g.gcMayNegotiate(null), 'a group call negotiates only after it was joined or started');

// selector escaping
const { selId } = await import('../App/modules/selector.js');
ok(selId('a"b') === 'a\\"b' && selId('a\\b') === 'a\\\\b' && selId('a\nb') === 'a\\a b', 'selector values have quotes, backslashes and newlines escaped');

// sender binding (group-call `from` spoofing)
{
	const { senderMatches } = await import('../App/modules/call-guards.js');
	const b = {};
	ok(senderMatches(b, 'alice', 'g1', 'host') && senderMatches(b, 'alice', 'g1', 'host'), 'a relayed sender is accepted, repeatedly');
	ok(!senderMatches(b, 'alice', 'g2', 'host'), 'another member claiming the same peer id is refused');
	ok(!senderMatches(b, 'bob', 'g1', 'host'), 'one connection cannot claim a second identity');
	ok(senderMatches(b, 'h', undefined, 'hc') && !senderMatches(b, 'x', undefined, 'hc'), 'direct frames are tied to their connection');
	ok(!senderMatches(b, '', 'g9', 'host'), 'an empty sender is refused');
}
console.log(bad ? bad + ' failed' : 'All passed'); process.exit(bad ? 1 : 0);
