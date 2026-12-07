// Browser test for ChatRooms call signaling: hostile messages from a peer, and two real peer connections renegotiating at once.
//   cd Projects/IDE/build && npm install && npx playwright install chromium && node ../../Chat/tests/call-signaling.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../IDE/build/x.js'))('playwright')); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
	let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
	const f = path.join(root, p);
	if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
	res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) failed++; };

const browser = await chromium.launch();
const page = await browser.newPage();
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
await page.goto(`${base}/Projects/Chat/App/`, { waitUntil: 'load' }).catch(() => {});

const r = await page.evaluate(async () => {
	const out = {};
	const { S, makeSess } = await import('/Projects/Chat/App/modules/state.js');
	const { MY_PEER_ID } = await import('/Projects/Chat/App/modules/constants.js');
	const { handleMsg } = await import('/Projects/Chat/App/modules/protocol.js');
	const { handleCallLog, endCallInternal } = await import('/Projects/Chat/App/modules/call-1to1.js');
	const { updateCallCard } = await import('/Projects/Chat/App/modules/call-card.js');
	const { answerRenegotiation } = await import('/Projects/Chat/App/modules/call-guards.js');

	let pcCount = 0; const RealPC = window.RTCPeerConnection;
	window.RTCPeerConnection = function (...a) { pcCount++; return new RealPC(...a); };
	window.RTCPeerConnection.prototype = RealPC.prototype;
	const SDP = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
	const mk = (isGroup) => { const s = makeSess({ name: 'T', type: 'firebase', isGroup }); s.connected = true; s.peers.set('p1', { name: 'P', avatar: '', myPeerId: '' }); s.engine = { send() { return true; } }; S.sessions.set(s.id, s); return s; };

	// ── 1:1 ──
	let s = mk(false);
	await handleCallLog(s, { type: 'call-log', op: 'offer', callId: '"] , [x="', callType: 'audio', meta: { sdp: SDP } });
	out.badIdIgnored = s.call.state === 'idle';
	await handleCallLog(s, { type: 'call-log', op: 'offer', callId: 'abcd1234', callType: 'constructor', meta: { sdp: SDP } });
	out.badTypeIgnored = s.call.state === 'idle';
	await handleCallLog(s, { type: 'call-log', op: 'offer', callId: 'abcd1234', callType: 'audio', meta: { sdp: 'x'.repeat(200000) } });
	out.hugeSdpIgnored = s.call.state === 'idle';
	await handleCallLog(s, { type: 'call-log', op: 'offer', callId: 'abcd1234', callType: 'audio', displayName: '<img src=x>', meta: { sdp: SDP } });
	out.goodOfferRings = s.call.state === 'ringing';
	for (let i = 0; i < 2000; i++) await handleCallLog(s, { type: 'call-log', op: 'ice', callId: 'abcd1234', meta: { candidate: { candidate: 'candidate:' + i, sdpMid: '0' } } });
	await handleCallLog(s, { type: 'call-log', op: 'ice', callId: 'abcd1234', meta: { candidate: 'nope' } });
	await handleCallLog(s, { type: 'call-log', op: 'ice', callId: 'abcd1234', meta: { candidate: { candidate: 'c' } } });   // neither sdpMid nor index
	out.iceQueue = s.call.iceQueue.length;
	let threw = false; try { endCallInternal(s, false, 'missed', false); } catch { threw = true; }
	out.endCleanExit = !threw && s.call.state === 'idle' && S.callSessId === null;
	// selector safety with a hostile id
	let sel = false; try { updateCallCard(s, 'call_"]x', 'missed', 0); sel = true; } catch {}
	out.selectorSafe = sel;

	// ── group call: an invitation alone must not create a peer connection ──
	s = mk(true);
	const before = pcCount;
	await handleMsg(s, { type: 'gc-invite', callId: 'callid01', callType: 'audio', from: 'peer-aaaa', displayName: 'A' }, 'p1');
	await handleMsg(s, { type: 'gc-offer', callId: 'callid01', sdp: SDP, from: 'peer-aaaa', to: MY_PEER_ID }, 'p1');
	await handleMsg(s, { type: 'gc-peer-list', callId: 'callid01', to: MY_PEER_ID, peers: [{ myPeerId: '0000-x', name: 'x' }] }, 'p1');
	await new Promise(r => setTimeout(r, 200));
	out.noPcBeforeAccept = pcCount === before;
	out.inviteRang = S.callSessId === s.id;
	// once joined, a flood of fake peers is capped
	s.gc.state = 'active'; S.callSessId = null;
	await handleMsg(s, { type: 'gc-peer-list', callId: 'callid01', to: MY_PEER_ID, peers: Array.from({ length: 5000 }, (_, i) => ({ myPeerId: '0000-' + i + 'xx', name: i })) }, 'p1');
	for (let i = 0; i < 40; i++) await handleMsg(s, { type: 'gc-accept', callId: 'callid01', from: '0000-acc' + i, displayName: 'z' }, 'p1');
	await new Promise(r => setTimeout(r, 500));
	out.gcPeers = s.gc.pcs.size;
	for (const pc of s.gc.pcs.values()) pc.close();
	// bad shapes do not throw
	let t2 = false; try {
		await handleMsg(s, { type: 'gc-ice', callId: 'callid01', to: MY_PEER_ID, from: '0000-1xx', candidate: 5 }, 'p1');
		await handleMsg(s, { type: 'gc-peer-list', callId: 'callid01', to: MY_PEER_ID, peers: 'nope' }, 'p1');
		await handleMsg(s, { type: 'gc-invite', callId: {}, from: [], callType: {} }, 'p1');
	} catch { t2 = true; }
	out.badShapesQuiet = !t2;

	// ── renegotiation clash on two real connections ──
	async function pair() {
		const a = new RealPC(), b = new RealPC();
		a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
		b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
		a.createDataChannel('first');
		await a.setLocalDescription(await a.createOffer());
		await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(await b.createAnswer());
		await a.setRemoteDescription(b.localDescription);
		await new Promise(res => { const t = setInterval(() => { if (a.connectionState === 'connected' && b.connectionState === 'connected') { clearInterval(t); res(); } }, 50); setTimeout(res, 8000); });
		return { a, b };
	}
	async function clash(useGuard) {
		const { a, b } = await pair(); let err = null;
		a.createDataChannel('x1'); b.createDataChannel('x2');
		const oa = await a.createOffer(); await a.setLocalDescription(oa);   // both now have a local offer
		const ob = await b.createOffer(); await b.setLocalDescription(ob);
		try {
			if (useGuard) {
				const ansB = await answerRenegotiation(b, oa.sdp, false);      // b is polite
				const ansA = await answerRenegotiation(a, ob.sdp, true);       // a is impolite: ignores
				if (ansB) await a.setRemoteDescription({ type: 'answer', sdp: ansB });
				if (ansA) await b.setRemoteDescription({ type: 'answer', sdp: ansA });
			} else {                                                          // the old behaviour: both sides just apply the offer
				await b.setRemoteDescription({ type: 'offer', sdp: oa.sdp }); const ab = await b.createAnswer(); await b.setLocalDescription(ab);
				await a.setRemoteDescription({ type: 'offer', sdp: ob.sdp }); const aa = await a.createAnswer(); await a.setLocalDescription(aa);
				await a.setRemoteDescription({ type: 'answer', sdp: ab.sdp });
				await b.setRemoteDescription({ type: 'answer', sdp: aa.sdp });
			}
		} catch (e) { err = e.name; }
		const res = { err, states: [a.signalingState, b.signalingState], connected: a.connectionState === 'connected' && b.connectionState === 'connected' };
		a.close(); b.close(); return res;
	}
	out.clashOld = await clash(false);
	out.clashNew = await clash(true);
	return out;
}).catch(e => ({ fatal: String(e && e.message || e) }));

if (r.fatal) { console.log('FAIL  could not run in the page: ' + r.fatal); failed++; }
else {
	ok(r.badIdIgnored, 'an offer whose call id contains quotes and brackets is ignored');
	ok(r.badTypeIgnored, 'an offer with a call type like "constructor" is ignored');
	ok(r.hugeSdpIgnored, 'an offer with a 200 KB SDP is ignored');
	ok(r.goodOfferRings, 'a well-formed offer still rings');
	ok(r.iceQueue === 200, `2000 ICE messages while ringing keep ${r.iceQueue} candidates (limit 200); malformed ones are dropped`);
	ok(r.endCleanExit, 'ending the call resets the state fully');
	ok(r.selectorSafe, 'updating a call card with a hostile message id does not throw');
	ok(r.noPcBeforeAccept && r.inviteRang, 'a group invitation rings but no peer connection is created before joining');
	ok(r.gcPeers <= 8, `5000 fake peers and 40 fake joins create ${r.gcPeers} connections (limit 8)`);
	ok(r.badShapesQuiet, 'malformed group call messages are ignored without errors');
	ok(r.clashOld.err !== null, `contrast: the old handling fails when both sides renegotiate at once (${r.clashOld.err})`);
	ok(r.clashNew.err === null && r.clashNew.states.every(s => s === 'stable') && r.clashNew.connected, 'with the guard both sides end stable and stay connected');
}
await browser.close(); server.close();
console.log(failed ? `${failed} check(s) failed` : 'All call signaling checks passed');
process.exit(failed ? 1 : 0);
