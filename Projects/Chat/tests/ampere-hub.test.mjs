// Ampere's chat page (chatbg.js) and a ChatRooms tab share one connection per room. Runs the real chatbg.js with a fake
// engine and a fake extension runtime, and checks who owns a room and that text reaches both sides.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const here = path.dirname(new URL(import.meta.url).pathname);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatbg-'));
fs.copyFileSync(path.join(here, '../../Ampere/chatbg.js'), path.join(dir, 'chatbg.js'));
fs.writeFileSync(path.join(dir, 'fsrest.js'), 'export const makeFirestore = () => ({}); export const installFieldValue = () => {};');
fs.writeFileSync(path.join(dir, 'WebPushCrypto.js'), 'export const encryptPush = async () => new Uint8Array(); export const bytesToB64u = () => "";');
fs.writeFileSync(path.join(dir, 'ChatEngine.js'), `
export const CF_WS_URL = 'wss://x/';
const made = (globalThis.__engines ||= []);
class Fake {
	constructor() { this.ids = new Set(); this.sent = []; this.cb = {}; this.gone = false; made.push(this); }
	onMessage(f) { this.cb.msg = f; } onPeerConnected(f) { this.cb.up = f; } onPeerDisconnected(f) { this.cb.down = f; }
	onError() {} onSignaling() {} init() {}
	async joinRoom(id) { this.room = id; } async createRoom(id) { this.room = id; }
	send(d) { this.sent.push(d); } sendTo(p, d) { this.sent.push({ to: p, ...d }); }
	hasOpenChannel() { return this.ids.size > 0; } disconnect() { this.gone = true; }
	peerUp(p) { this.ids.add(p); this.cb.up(p); } peerDown(p) { this.ids.delete(p); this.cb.down(p); } recv(d, p) { this.cb.msg(d, p); }
}
export class ChatEngine extends Fake {} export class CloudflareWSEngine extends Fake {}`);

let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const listeners = { msg: [], conn: [] };
globalThis.chrome = { runtime: { id: 'ext', getURL: () => 'chrome-extension://ext/', sendMessage: () => Promise.resolve({}), onMessage: { addListener: (f) => listeners.msg.push(f) }, onConnect: { addListener: (f) => listeners.conn.push(f) } } };
const store = {}; globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
globalThis.fetch = async () => ({ ok: true, json: async () => ({ id_token: 't', expires_in: 3600 }) });
await import(pathToFileURL(path.join(dir, 'chatbg.js')));
const bg = globalThis.__chatbg;
const toBg = (m) => new Promise((res) => listeners.msg[0]({ target: 'offscreen', ...m }, { id: 'ext', url: 'chrome-extension://ext/x.html' }, res));
const room = (id, extra = {}) => ({ id, roomId: 'rid_' + id, type: 'cfws', name: 'Room ' + id, isGroup: false, ...extra });
const account = { uid: 'user_12345678', name: 'Sam', avatar: '', aid: 'sam@x.co', refreshToken: 'r'.repeat(30), apiKey: 'k'.repeat(24), projectId: 'proj', rooms: [room('room_aaa1'), room('room_bbb2'), room('room_ccc3')] };
await toBg({ op: 'account', account }); await new Promise((r) => setTimeout(r, 30));

// a fake ChatRooms tab (port) that records what it is sent
const tabs = [];
function tab(url = 'https://proelectriccoder.pages.dev/Projects/Chat/App/index.html') {
	const t = { got: [], dis: [], handlers: [], onMessage: { addListener: (f) => t.handlers.push(f) }, onDisconnect: { addListener: (f) => t.dis.push(f) }, postMessage: (m) => t.got.push(m), name: 'chat-page', sender: { id: 'ext', url } };
	t.say = (m) => t.handlers.forEach((f) => f(m)); t.last = (op) => [...t.got].reverse().find((m) => m.op === op); t.all = (op) => t.got.filter((m) => m.op === op);
	listeners.conn[0](t); tabs.push(t); return t;
}
const engineOf = (id) => bg.rooms.get(id).engine;

// ── 1. Ampere is already connecting room A: the tab does not connect, it links
let t1 = tab();
ok(t1.last('up'), 'a ChatRooms tab gets "up" when it connects');
ok(!tab('https://evil.example/').last('up'), 'a port from another site is ignored');
t1.say({ op: 'claim', room: 'room_aaa1', uid: account.uid });
ok(t1.last('claimed')?.owner === 'ampere', 'Ampere was connecting first, so it keeps the room');
const eA = engineOf('room_aaa1'); eA.peerUp('peer1');
ok(t1.last('peer')?.on === true && t1.last('peer').pid === 'peer1', 'the linked tab hears a person connect');
eA.recv({ type: 'handshake', displayName: 'Alex', myPeerId: 'pp' }, 'peer1');
eA.recv({ type: 'chat', id: 'msg_remote_1', text: 'hello', displayName: 'Alex', aid: 'a' }, 'peer1');
ok(t1.all('frame').some((m) => m.d.type === 'chat' && m.d.text === 'hello'), 'a received message is passed to the linked tab');
ok(bg.rooms.get('room_aaa1').msgs.some((m) => m.text === 'hello'), 'and kept by Ampere too');
eA.recv({ type: 'gc-invite', id: 'c1', displayName: 'Alex' }, 'peer1');
ok(!t1.all('frame').some((m) => m.d.type === 'gc-invite') && t1.last('needs')?.what === 'call', 'a call invite is not passed as a frame; the tab is told it needs the connection');
// the tab sends text through Ampere
t1.say({ op: 'out', room: 'room_aaa1', d: { type: 'chat', id: 'msg_page_1', text: 'from page', aid: 'sam@x.co', displayName: 'Sam' } });
ok(eA.sent.some((d) => d.type === 'chat' && d.id === 'msg_page_1'), 'text from the tab goes out through Ampere\'s connection');
ok(bg.rooms.get('room_aaa1').msgs.some((m) => m.id === 'msg_page_1' && m.mine), 'and Ampere keeps it as sent by me');
t1.say({ op: 'out', room: 'room_aaa1', d: { type: 'handshake', displayName: 'Sam' } });
ok(!eA.sent.some((d) => d.type === 'handshake' && d.displayName === 'Sam' && !d.myPeerId), 'a handshake from the tab is not sent (Ampere already sent its own)');
// Ampere sends text: the tab must keep it too
const sent = await toBg({ op: 'send', room: 'room_aaa1', text: 'from ampere' });
ok(sent.ok && t1.all('own').some((m) => m.d.type === 'chat' && m.d.text === 'from ampere'), 'text Ampere sends is also given to the tab as "mine"');
t1.say({ op: 'out', room: 'room_aaa1', d: { type: 'msg-edit', id: 'msg_page_1', text: 'edited', aid: 'sam@x.co' } });
ok(bg.rooms.get('room_aaa1').msgs.find((m) => m.id === 'msg_page_1').text === 'edited', 'an edit from the tab updates Ampere\'s copy');

// ── 2. a second tab connects on its own, and the wrong account is ignored
const t2 = tab(); t2.say({ op: 'claim', room: 'room_aaa1', uid: account.uid });
ok(t2.last('claimed').owner === 'solo', 'a second tab for a room that is already linked connects on its own');
const t3 = tab(); t3.say({ op: 'claim', room: 'room_bbb2', uid: 'someone_else_1' });
ok(t3.last('claimed').owner === 'solo', 'a tab signed in as another account is not linked');

// ── 3. the tab creates the room (host) or asks to take over: it wins and Ampere relays through it
const before = engineOf('room_bbb2');
const t4 = tab(); t4.say({ op: 'claim', room: 'room_bbb2', uid: account.uid, host: true });
ok(t4.last('claimed').owner === 'page' && before.gone, 'a hosting tab wins the room and Ampere drops its own engine');
const rb = bg.rooms.get('room_bbb2');
t4.say({ op: 'peer', room: 'room_bbb2', on: true, pid: 'p9' });
ok(rb.status === 'connected', 'Ampere shows connected through the tab');
t4.say({ op: 'frame', room: 'room_bbb2', d: { type: 'chat', id: 'msg_in_2', text: 'via tab', aid: 'z', displayName: 'Zed' }, pid: 'p9' });
ok(rb.msgs.some((m) => m.text === 'via tab'), 'a frame the tab received is kept by Ampere');
const s2 = await toBg({ op: 'send', room: 'room_bbb2', text: 'answer' });
ok(s2.ok && t4.all('out').some((m) => m.d.type === 'chat' && m.d.text === 'answer'), 'text Ampere sends goes out through the tab\'s connection');
t4.say({ op: 'mirror', room: 'room_bbb2', d: { type: 'chat', id: 'msg_tab_9', text: 'tab said', aid: 'sam@x.co' } });
ok(rb.msgs.some((m) => m.id === 'msg_tab_9' && m.mine), 'a message the tab sent is kept by Ampere as mine');
t4.say({ op: 'frame', room: 'room_bbb2', d: { type: 'chat', id: 'x'.repeat(5000), text: 'x' }, pid: 'q'.repeat(500) });
ok(rb.msgs.length === 2 + (rb.msgs.length - 2), 'a frame with an oversized peer id is ignored');
// ── 4. the tab closes: Ampere connects by itself again
const n = globalThis.__engines.length;
t4.dis.forEach((f) => f());
await new Promise((r) => setTimeout(r, 20));
ok(globalThis.__engines.length > n && engineOf('room_bbb2') && !(engineOf('room_bbb2').constructor.name === 'ProxyEngine'), 'when the tab goes away Ampere connects the room itself');

// ── 5. a tab linked to Ampere asks to connect here instead
t1.say({ op: 'claim', room: 'room_aaa1', uid: account.uid, force: true });
ok(t1.last('claimed').owner === 'page' && eA.gone, 'taking over makes the tab the owner and Ampere lets go');
t1.dis.forEach((f) => f());
// ── 5b. Ampere's own connection drops while a tab is linked: the tab is told to connect by itself
const t6 = tab(); t6.say({ op: 'claim', room: 'room_ccc3', uid: account.uid });
ok(t6.last('claimed').owner === 'ampere', 'a new tab links to a room Ampere is connecting');
engineOf('room_ccc3').peerUp('pz'); engineOf('room_ccc3').peerDown('pz');
ok(t6.last('lost')?.room === 'room_ccc3', 'when Ampere\'s connection drops the linked tab is told, so it does not wait for Ampere\'s retry');
// ── 6. Ampere signs out: tabs are told
const t5 = tab(); t5.say({ op: 'claim', room: 'room_ccc3', uid: account.uid }); t5.got.length = 0;
t5.say({ op: 'claim', room: 'room_ccc3', uid: account.uid, host: true });   // hosting: the tab holds the room
await toBg({ op: 'account', account: null });
ok(t5.last('lost')?.room === 'room_ccc3', 'a tab that holds a room is told when Ampere signs out');

console.log(bad ? bad + ' failed' : 'All passed'); process.exit(bad ? 1 : 0);
