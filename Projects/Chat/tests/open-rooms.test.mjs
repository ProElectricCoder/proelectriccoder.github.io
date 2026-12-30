// node Projects/Chat/tests/open-rooms.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isOpenRoom, makeOpenRoomId, CloudflareWSEngine, Peer } from '../engine.js';

const id = makeOpenRoomId();
assert.ok(isOpenRoom(id));
assert.notEqual(id, makeOpenRoomId());
for (const bad of ['room1', 'open-', 'open-short', 'x' + id, id + '/a']) assert.ok(!isOpenRoom(bad), bad);

const urls = [];
globalThis.WebSocket = class { static OPEN = 1; constructor(u) { urls.push(u); } close() {} };
const eng = new CloudflareWSEngine({ signalingUrl: 'wss://relay.test' });
const made = await eng.createRoom();
assert.ok(isOpenRoom(made));
await new Promise(r => setTimeout(r));
assert.equal(urls.at(-1), `wss://relay.test/${made}`);
await eng.createRoom(made, 'secret');
await new Promise(r => setTimeout(r));
assert.ok(!urls.at(-1).includes('secret'));
await eng.createRoom('private', 'tok');
await new Promise(r => setTimeout(r));
assert.equal(urls.at(-1), 'wss://relay.test/private?token=tok');
await assert.rejects(eng.createRoom('private'));
await assert.rejects(eng.joinRoom('private'));
eng.disconnect();

globalThis.RTCPeerConnection = class {};
const peer = new Peer({ signalingUrl: 'wss://relay.test', connectTimeoutMs: 20 });
await peer.host().catch(() => {});
assert.ok(isOpenRoom(peer.room));
await assert.rejects(new Peer({ signalingUrl: 'wss://relay.test' }).host('private'), /token/);

// A lost offer is repeated, and the host repeats a lost answer
const sent = [];
globalThis.WebSocket = class { static OPEN = 1; readyState = 1; send(m) { sent.push(JSON.parse(m)); } close() {} };
globalThis.RTCSessionDescription = class { constructor(d) { Object.assign(this, d); } };
const host = new CloudflareWSEngine({ signalingUrl: 'wss://relay.test' });
host.isHost = true; host._ws = new WebSocket();
host.peers.set('g1', { pc: { localDescription: { type: 'answer', sdp: 'A' }, close() {} }, channel: null });
await host._onSignal({ type: 'offer', sdp: 'O', from: 'g1' });
assert.deepEqual(sent.pop(), { type: 'answer', sdp: 'A', to: 'g1' });

const guest = new CloudflareWSEngine({ signalingUrl: 'wss://relay.test' });
guest._ws = new WebSocket();
const pc = { signalingState: 'have-local-offer', localDescription: { sdp: 'O2' }, close() {} };
guest.peers.set('g2', { pc });
guest._repeatOffer(pc, 'g2', 10);
await new Promise(r => setTimeout(r, 40));
assert.deepEqual(sent.pop(), { type: 'offer', sdp: 'O2', from: 'g2' });
guest.disconnect(); host.disconnect();

// Relay limits
const src = fs.readFileSync(new URL('../../../workers/chat/index.js', import.meta.url), 'utf8');
const { ChatRoomDO } = await import('data:text/javascript,' + encodeURIComponent(src));
const sock = open => ({ sent: [], closed: null, deserializeAttachment: () => ({ open }), send(m) { this.sent.push(m); }, close(c) { this.closed = c; } });
let a = sock(true), b = sock(true);
let room = new ChatRoomDO({ getWebSockets: () => [a, b] });
await room.webSocketMessage(a, 'hi');
await room.webSocketMessage(a, 'x'.repeat(65537));
assert.deepEqual(b.sent, ['hi']);
assert.equal(a.closed, 1009);
a = sock(false); b = sock(false);
room = new ChatRoomDO({ getWebSockets: () => [a, b] });
await room.webSocketMessage(a, 'x'.repeat(65537));
assert.equal(b.sent.length, 1);
room = new ChatRoomDO({ getWebSockets: () => Array(10).fill(a) });
assert.equal((await room.fetch(new Request(`https://x/api/ChatRooms/${id}`))).status, 429);
console.log('open-rooms: ok');
process.exit(0);
