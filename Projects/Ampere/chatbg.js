// ChatRooms in Ampere: the connection half of the ChatRooms add-on.
// Runs in a hidden page (chatbg.html) so WebRTC stays alive while no new tab is open. It joins the user's rooms as one more
// member (over the Cloudflare or the Firestore signaling the Chat app uses), keeps the latest messages, and talks to new tabs
// through chrome.runtime messages. The add-on itself only shows what this page reports.
import { ChatEngine, CloudflareWSEngine, CF_WS_URL } from './ChatEngine.js';
import { makeFirestore, installFieldValue } from './fsrest.js';
import { encryptPush, bytesToB64u } from './WebPushCrypto.js';

const CH = 'ampere-chat';
const MAX_ROOMS = 12, KEEP = 120, MAX_TEXT = 4000;
const LOG_KEY = 'chatbg.log', LIVE = { connected: 'connected', connecting: 'connecting', offline: 'offline' };
installFieldValue();

let account = null;                // { uid, name, avatar, aid, refreshToken, apiKey, projectId, rooms:[...], authBase?, apiBase?, fsBase? }
let idToken = null, idExp = 0;
const rooms = new Map();           // room id -> { meta, engine, status, msgs, unread, enc, tries, timer }
let viewing = false, viewTimer = 0;
const myPeerId = 'ampere-' + Math.random().toString(36).slice(2, 10);

// ── helpers ──────────────────────────────────────────────────────────────────────────────────
const emit = (event, data = {}) => { try { chrome.runtime.sendMessage({ ch: CH, event, ...data }).catch(() => {}); } catch { /* no listeners */ } };
const cleanId = (x) => (typeof x === 'string' && /^[\w-]{6,80}$/.test(x) ? x : null);
const newId = () => 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);   // the same shape the ChatRooms app uses
const text = (x, n) => String(x ?? '').slice(0, n);
let saveTimer = 0;
function loadLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '{}'); } catch { return {}; } }
function saveLog() {
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => {
		const out = {}; for (const [id, r] of rooms) out[id] = { msgs: r.msgs.slice(-KEEP), unread: r.unread };
		try { localStorage.setItem(LOG_KEY, JSON.stringify(out)); } catch { /* full: the log is only a cache */ }
	}, 500);
}

// ── sign-in: the Chat app hands over a refresh token; ID tokens are made from it with the public token endpoint ──
async function getToken() {
	if (idToken && Date.now() < idExp - 60000) return idToken;
	if (!account?.refreshToken) throw new Error('Not signed in');
	const base = account.authBase || 'https://securetoken.googleapis.com';
	const res = await fetch(`${base}/v1/token?key=${encodeURIComponent(account.apiKey)}`, {
		method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(account.refreshToken)
	});
	if (!res.ok) { emit('auth', { ok: false }); throw new Error('Sign-in expired. Link ChatRooms again.'); }
	const j = await res.json();
	idToken = j.id_token; idExp = Date.now() + (+j.expires_in || 3600) * 1000;
	if (j.refresh_token && j.refresh_token !== account.refreshToken) { account.refreshToken = j.refresh_token; chrome.runtime.sendMessage({ target: 'background', op: 'chat-refresh-token', refreshToken: j.refresh_token }).catch(() => {}); }
	return idToken;
}

// ── rooms ────────────────────────────────────────────────────────────────────────────────────
function publicRoom(r) {
	return { id: r.meta.id, name: r.meta.name, isGroup: !!r.meta.isGroup, status: r.status, unread: r.unread, enc: r.enc, last: r.msgs.at(-1) || null };
}
const roomList = () => [...rooms.values()].map(publicRoom).sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0));

function addMsg(r, m) {
	if (r.msgs.some((x) => x.id === m.id)) return false;
	r.msgs.push(m); if (r.msgs.length > KEEP) r.msgs.splice(0, r.msgs.length - KEEP);
	saveLog();
	return true;
}

const REACT_KEYS = new Set(['like', 'heart', 'smile', 'bolt', 'frown', 'check']);
const myAid = () => account.aid || myPeerId;
const whoOf = (r, data) => (r.meta.isGroup ? (data.aid ? 'a:' + text(data.aid, 80) : null) : 'peer');
const authorOk = (r, m, data) => !!m && !m.mine && (!r.meta.isGroup || (!!m.aid && m.aid === text(data.aid, 80)));
const send = (r, o) => { try { r.engine?.send(o); } catch { /* connection closing */ } };
let readReceipts = true;

// Tell the senders which of their messages I have read (only while I look at that chat, and only if receipts are on)
function sendRead(r) {
	if (!readReceipts || !r.engine || !(viewing && openRoom === r.meta.id)) return;
	const ids = r.msgs.filter((m) => !m.mine && !m.enc && !m.deleted && !m.readSent).map((m) => m.id);
	if (!ids.length) return;
	for (const m of r.msgs) if (ids.includes(m.id)) m.readSent = true;
	send(r, { type: 'msg-read', msgIds: ids.slice(-100), aid: myAid(), name: account.name });
}
// 1 sent, 2 delivered to someone, 3 read by everyone in the chat
function ticksOf(r, m) {
	const d = Object.keys(m.delivered || {}).length, rd = Object.keys(m.readBy || {}).length;
	const need = Math.max(1, r.meta.isGroup ? Math.max(1, (r.meta.members || []).length - 1) : 1);
	return rd >= need ? 3 : d || rd ? 2 : 1;
}
function typingNames(r) { return [...(r.typing || new Map()).keys()]; }
function setTyping(r, name, on) {
	r.typing = r.typing || new Map();
	clearTimeout(r.typing.get(name));
	if (on) r.typing.set(name, setTimeout(() => setTyping(r, name, false), 3000)); else r.typing.delete(name);
	emit('typing', { room: r.meta.id, names: typingNames(r) });
}

function onData(r, data, peerId) {
	if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return; } }
	if (!data || typeof data !== 'object') return;
	switch (data.type) {
		case 'chat': {
			const id = cleanId(data.id); if (!id) return;
			// a peer that floods the chat is ignored for a while (30 messages in 10 seconds is more than a person types)
			const now = Date.now(); r.rate = (r.rate || []).filter((t) => now - t < 10000); if (r.rate.length >= 30) return; r.rate.push(now);
			const from = text(data.displayName || r.peers.get(peerId) || 'Someone', 40);
			const m = { id, from, at: Date.now(), mine: false, enc: !!data.encrypted, text: data.encrypted ? '' : text(data.text, MAX_TEXT), aid: text(data.aid, 80), ticks: 0 };
			if (m.enc) r.enc = true;
			if (data.reply && typeof data.reply === 'object' && cleanId(data.reply.id)) m.reply = { id: data.reply.id, from: text(data.reply.sender, 40), text: m.enc ? '' : text(data.reply.text, 140) };
			if (!addMsg(r, m)) return;
			setTyping(r, from, false);
			send(r, { type: 'msg-delivered', msgId: id, aid: myAid(), name: account.name });
			const seen = viewing && openRoom === r.meta.id;
			if (!seen) r.unread++;
			emit('message', { room: r.meta.id, msg: m, unread: r.unread });
			if (seen) sendRead(r);
			break;
		}
		case 'msg-delivered': case 'msg-read': {
			const who = whoOf(r, data); if (!who) return;
			const ids = data.type === 'msg-read' ? (Array.isArray(data.msgIds) ? data.msgIds.slice(0, 100) : []) : [data.msgId];
			for (const id of ids) {
				const m = r.msgs.find((x) => x.id === id && x.mine); if (!m) continue;
				const key = data.type === 'msg-read' ? 'readBy' : 'delivered';
				m[key] = m[key] || {}; m[key][who] = text(data.name, 40) || 'Someone';
				const t = ticksOf(r, m); if (t > (m.ticks || 1)) { m.ticks = t; saveLog(); emit('update', { room: r.meta.id, msg: m }); }
			}
			break;
		}
		case 'msg-react': {
			const m = r.msgs.find((x) => x.id === data.id), who = whoOf(r, data);
			if (!m || !who || m.deleted || !REACT_KEYS.has(data.key) || (r.meta.isGroup && text(data.aid, 80) === myAid())) return;
			m.reactions = m.reactions || {}; const set = m.reactions[data.key] = m.reactions[data.key] || {};
			if (data.on) set[who] = text(data.name, 40) || 'Someone'; else delete set[who];
			if (!Object.keys(set).length) delete m.reactions[data.key];
			saveLog(); emit('update', { room: r.meta.id, msg: m }); break;
		}
		case 'msg-edit': {
			const m = r.msgs.find((x) => x.id === data.id); if (!authorOk(r, m, data) || data.encrypted || m.deleted) return;
			m.text = text(data.text, MAX_TEXT); m.edited = true; saveLog(); emit('update', { room: r.meta.id, msg: m }); break;
		}
		case 'msg-delete': {
			const m = r.msgs.find((x) => x.id === data.id); if (!authorOk(r, m, data) || m.deleted) return;
			m.deleted = true; m.text = ''; delete m.reactions; saveLog(); emit('update', { room: r.meta.id, msg: m }); break;
		}
		case 'typing': setTyping(r, text(data.displayName || r.peers.get(peerId) || 'Someone', 40), true); break;
		case 'typing-stop': setTyping(r, text(data.displayName || r.peers.get(peerId) || 'Someone', 40), false); break;
		case 'handshake': r.peers.set(peerId, text(data.displayName, 40) || 'Someone'); if (r.meta.isGroup && data.groupName && r.meta.name === r.meta.roomId) { r.meta.name = text(data.groupName, 60); } break;
		case 'file-meta': case 'gc-invite':
			// Files and calls are the ChatRooms app's job; tell the add-on so it can point there
			if (data.type === 'gc-invite' || !r.noted?.has(data.id)) {
				(r.noted ||= new Set()).add(data.id || 'call');
				emit('needs-app', { room: r.meta.id, what: data.type === 'gc-invite' ? 'call' : 'file', from: text(data.displayName || data.name, 40) });
			}
			break;
		default: break;
	}
}

function setStatus(r, status) {
	if (r.status === status) return;
	r.status = status; emit('status', { room: r.meta.id, status });
}

async function connect(r) {
	clearTimeout(r.timer);
	if (!account || r.engine) return;
	setStatus(r, 'connecting');
	try {
		let eng;
		if (r.meta.type === 'cfws') {
			eng = new CloudflareWSEngine({ signalingUrl: r.meta.wsUrl || account.wsUrl || CF_WS_URL });
		} else {
			eng = new ChatEngine();
			eng.init(makeFirestore({ projectId: account.projectId, getToken, base: account.fsBase || undefined }));
		}
		r.engine = eng; r.peers = new Map();
		eng.onMessage((d, pid) => { if (r.engine === eng) onData(r, d, pid); });
		eng.onPeerConnected(() => {
			if (r.engine !== eng) return;
			clearTimeout(r.timer); r.tries = 0; setStatus(r, 'connected');
			eng.send({ type: 'handshake', displayName: account.name, avatarUrl: account.avatar || '', myPeerId, isGroup: !!r.meta.isGroup, groupName: r.meta.isGroup ? r.meta.name : '' });
		});
		eng.onPeerDisconnected(() => { if (r.engine === eng && !eng.hasOpenChannel()) { drop(r); retry(r); } });
		eng.onError?.(() => { /* the retry below handles it */ });
		eng.onSignaling?.((s) => { if (r.engine === eng && s === 'failed') { drop(r); retry(r); } });
		// Nobody answered (the host is offline): give up on this try and try again later
		r.timer = setTimeout(() => { if (r.engine === eng && !eng.hasOpenChannel()) { drop(r); retry(r); } }, 30000);
		if (!account) throw new Error('signed out');
		await eng.joinRoom(r.meta.roomId, r.meta.type === 'cfws' ? getToken : undefined);
	} catch (e) { drop(r); retry(r); }
}
function drop(r) { const eng = r.engine; r.engine = null; clearTimeout(r.timer); try { eng?.disconnect(); } catch { /* already gone */ } setStatus(r, 'offline'); }
function retry(r) {
	clearTimeout(r.timer);
	if (!rooms.has(r.meta.id) || !account) return;
	r.tries = Math.min((r.tries || 0) + 1, 6);
	const base = r.meta.type === 'firebase' ? 20000 : 5000;
	r.timer = setTimeout(() => connect(r), Math.min(base * 2 ** (r.tries - 1), 300000));
}

function setAccount(next) {
	const had = account; account = next && next.refreshToken ? next : null;
	if (!account || (had && had.uid !== account.uid)) { idToken = null; for (const r of rooms.values()) drop(r); rooms.clear(); }
	if (!account) { emit('rooms', { rooms: [], signedIn: false }); return; }
	const log = loadLog();
	const wanted = (account.rooms || []).filter((x) => x && cleanId(x.id) && typeof x.roomId === 'string' && /^(cfws|firebase)$/.test(x.type)).slice(0, MAX_ROOMS);
	for (const id of [...rooms.keys()]) if (!wanted.some((x) => x.id === id)) { drop(rooms.get(id)); rooms.delete(id); }
	for (const meta of wanted) {
		let r = rooms.get(meta.id);
		if (!r) { r = { meta, engine: null, status: 'offline', msgs: log[meta.id]?.msgs || [], unread: log[meta.id]?.unread || 0, enc: false, tries: 0, timer: 0, peers: new Map() }; rooms.set(meta.id, r); }
		else r.meta = meta;
		if (!r.engine) connect(r);
	}
	emit('rooms', { rooms: roomList(), signedIn: true });
}

// ── what the add-on may ask ──────────────────────────────────────────────────────────────────
let openRoom = null;
async function pushOthers(r, body) {
	// Members who are not looking at a chat right now get a sealed push (the same flow the ChatRooms app uses)
	const members = (r.meta.members || []).filter((u) => typeof u === 'string' && u !== account.uid).slice(0, 50);
	if (!members.length) return;
	const t = await getToken(); const api = account.apiBase || 'https://proelectriccoder.pages.dev';
	const hdr = { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' };
	const payload = JSON.stringify({ k: 'msg', room: r.meta.id, name: r.meta.name, from: account.name, text: text(body, 200) });
	for (const uid of members) {
		try {
			const keys = (await (await fetch(`${api}/api/push/keys?uid=${encodeURIComponent(uid)}`, { headers: hdr })).json()).keys || [];
			for (const k of keys) {
				const sealed = bytesToB64u(await encryptPush(payload, k.p256dh, k.auth));
				await fetch(`${api}/api/push/send`, { method: 'POST', headers: hdr, body: JSON.stringify({ to: uid, id: k.id, body: sealed, kind: 'msg' }) });
			}
		} catch { /* push is best effort */ }
	}
}

async function presence(on) {
	if (!account) return;
	try {
		const t = await getToken();
		await fetch(`${account.apiBase || 'https://proelectriccoder.pages.dev'}/api/push/presence`, { method: 'POST', headers: { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ on }) });
	} catch { /* best effort */ }
}
// The add-on renews "viewing" every few seconds; if it stops (the tab was closed) the flag ends by itself after 25 seconds
let viewUntil = 0;
function setViewing(on, room) {
	openRoom = on ? room ?? null : null;
	if (on) { viewUntil = Date.now() + 25000; const r = rooms.get(openRoom); if (r && r.unread) { r.unread = 0; saveLog(); } }
	if (on === viewing) return;
	viewing = on; clearInterval(viewTimer);
	presence(on);
	if (on) viewTimer = setInterval(() => { if (Date.now() > viewUntil) setViewing(false); else presence(true); }, 15000);
}

const own = (r, id) => r.msgs.find((m) => m.id === id && m.mine && !m.deleted);
const handlers = {
	state: () => ({ signedIn: !!account, name: account?.name || '', rooms: roomList() }),
	history: ({ room }) => { const r = rooms.get(room); return r ? { msgs: r.msgs.slice(-KEEP), enc: r.enc, status: r.status, typing: typingNames(r) } : { msgs: [] }; },
	open: ({ room }) => { const r = rooms.get(room); if (r) { r.unread = 0; saveLog(); } openRoom = room; if (r) sendRead(r); return { ok: true }; },
	viewing: ({ on, room, receipts }) => { if (typeof receipts === 'boolean') readReceipts = receipts; setViewing(!!on, room); const r = rooms.get(openRoom); if (on && r) sendRead(r); return { ok: true }; },
	reconnect: ({ room }) => { const r = rooms.get(room); if (r && !r.engine) { r.tries = 0; connect(r); } return { ok: true }; },
	typing: ({ room, on }) => { const r = rooms.get(room); if (r && r.status === 'connected') send(r, { type: on ? 'typing' : 'typing-stop', displayName: account.name }); return { ok: true }; },
	send: async ({ room, text: body, replyTo }) => {
		const r = rooms.get(room), t = text(body, MAX_TEXT).trim();
		if (!r || !t) return { ok: false, error: 'Nothing to send' };
		if (r.status !== 'connected' || !r.engine) return { ok: false, error: 'Not connected to this chat right now' };
		if (r.enc) return { ok: false, error: 'This chat is encrypted. Write in the ChatRooms app.' };
		const m = { id: newId(), from: account.name, at: Date.now(), mine: true, enc: false, text: t, aid: myAid(), ticks: 1 };
		const wire = { type: 'chat', id: m.id, aid: m.aid, text: t, encrypted: false, displayName: account.name, ttl: 0 };
		const q = typeof replyTo === 'string' ? r.msgs.find((x) => x.id === replyTo && !x.deleted) : null;
		if (q) { m.reply = { id: q.id, from: q.from, text: q.enc ? '' : text(q.text, 140) }; wire.reply = { id: q.id, sender: q.from, text: m.reply.text }; }
		try { r.engine.send(wire); } catch { return { ok: false, error: 'The connection dropped. Try again.' }; }
		send(r, { type: 'typing-stop', displayName: account.name });
		addMsg(r, m); pushOthers(r, t);
		return { ok: true, msg: m };
	},
	react: ({ room, id, key }) => {
		const r = rooms.get(room), m = r && r.msgs.find((x) => x.id === id && !x.deleted);
		if (!m || !REACT_KEYS.has(key) || r.status !== 'connected') return { ok: false, error: 'Not connected to this chat right now' };
		m.reactions = m.reactions || {}; const set = m.reactions[key] = m.reactions[key] || {};
		const on = set.me === undefined; if (on) set.me = account.name; else delete set.me;
		if (!Object.keys(set).length) delete m.reactions[key];
		send(r, { type: 'msg-react', id, key, on, aid: myAid(), name: account.name }); saveLog();
		return { ok: true, msg: m };
	},
	edit: ({ room, id, text: body }) => {
		const r = rooms.get(room), m = r && own(r, id), t = text(body, MAX_TEXT).trim();
		if (!m || !t || r.status !== 'connected') return { ok: false, error: 'Could not edit this message' };
		if (r.enc) return { ok: false, error: 'This chat is encrypted. Edit in the ChatRooms app.' };
		m.text = t; m.edited = true; send(r, { type: 'msg-edit', id, text: t, encrypted: false, aid: myAid() }); saveLog();
		return { ok: true, msg: m };
	},
	delete: ({ room, id }) => {
		const r = rooms.get(room), m = r && own(r, id);
		if (!m || r.status !== 'connected') return { ok: false, error: 'Could not delete this message' };
		m.deleted = true; m.text = ''; delete m.reactions; send(r, { type: 'msg-delete', id, aid: myAid() }); saveLog();
		return { ok: true, msg: m };
	}
};

// Only pages of this extension may talk to us (not a content script running on a website)
const fromExtension = (sender) => sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
	if (!msg || msg.target !== 'offscreen' || !fromExtension(sender)) return false;
	if (msg.op === 'account') { setAccount(msg.account); respond({ ok: true }); return false; }
	const h = Object.hasOwn(handlers, msg.op) ? handlers[msg.op] : null;
	if (!h) return false;
	if ((msg.room != null && typeof msg.room !== 'string') || (msg.id != null && typeof msg.id !== 'string') || (msg.key != null && typeof msg.key !== 'string')) return false;
	Promise.resolve(h(msg)).then(respond, (e) => respond({ ok: false, error: String(e.message || e) }));
	return true;
});

// Ask the background worker for the account as soon as this page exists
chrome.runtime.sendMessage({ target: 'background', op: 'chat-account' }).then((r) => { if (r && r.account) setAccount(r.account); }).catch(() => {});
globalThis.__chatbg = { rooms, get account() { return account; }, handlers };   // for tests
