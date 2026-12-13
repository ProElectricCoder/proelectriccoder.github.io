// ── One connection per room, shared with Ampere ─────────────────────────────────────────────────────
// The Ampere add-on (Chrome new-tab extension) can keep the same rooms open. Joined separately, it and this page would be
// two members for one person. Instead, whichever of them is connected (or connecting) first owns the room's single real
// connection, and the other relays through it:
//   mode 'own'  this page has the real engine; Ampere's text goes out through it, and every frame is passed on to Ampere
//   mode 'via'  Ampere has the real engine; this page's text goes through it (files and calls need "Connect here instead")
// Without the extension (or while its ChatRooms add-on is off) nothing here does anything and rooms connect as always.
// The extension's content script (chatbridge.js) is the only thing that hears these messages.
import { S } from './state.js';
import { toast } from './utils.js';
import { addSysMsg, renderChatList, setStatus, enableCallBtns, connText } from './chat-render.js';
import { applyOwnFrame } from './msg-features.js';

const IN = 'chatrooms-ampere-link', OUT = 'chatrooms-ampere-link-ext', SEEN = 'pec_amp_seen';
const OWN_FRAMES = new Set(['chat', 'msg-edit', 'msg-delete', 'msg-react']);   // what Ampere keeps in its history too
const links = new Map();      // session id -> link state of that session's current engine
const waiters = new Map();    // session id -> resolve of a pending claim
let up = false, started = false, ready = Promise.resolve(), markReady = () => {};

const post = (m) => { try { window.postMessage({ ch: IN, m }, location.origin); } catch { /* no window */ } };
const seen = () => { try { return localStorage.getItem(SEEN) === '1'; } catch { return false; } };

export function initAmpereLink() {
	if (started || typeof window === 'undefined') return; started = true;
	// Only wait for the extension on a device that has answered before; everyone else connects at once
	if (seen()) ready = new Promise((res) => { markReady = res; setTimeout(res, 1500); });
	window.addEventListener('message', (e) => {
		if (e.source !== window || e.origin !== location.origin || !e.data || e.data.ch !== OUT || !e.data.m) return;
		onExt(e.data.m);
	});
	post({ op: 'open', room: '-' });
}

async function linkReady() { await ready; return up; }

function claim(room, host, force) {
	return new Promise((resolve) => {
		const t = setTimeout(() => { waiters.delete(room); resolve({ owner: 'solo' }); }, 1500);
		waiters.set(room, (res) => { clearTimeout(t); resolve(res); });
		post({ op: 'claim', room, uid: S.user?.uid || '', host: !!host, force: !!force });
	});
}

function onExt(m) {
	const L = typeof m.room === 'string' ? links.get(m.room) : null;
	switch (m.op) {
		case 'up': up = true; try { localStorage.setItem(SEEN, '1'); } catch { /* storage blocked */ } markReady(); break;
		case 'down':
			up = false; markReady();
			for (const l of links.values()) if (l.mode === 'via') lost(l);     // Ampere's connection is gone: connect here
			break;
		case 'claimed': { const w = waiters.get(m.room); if (w) { waiters.delete(m.room); w(m); } break; }
		case 'frame': if (L?.mode === 'via' && m.d && typeof m.d === 'object') L.cbs.onMessage?.(m.d, String(m.pid || '')); break;
		case 'peer': if (L?.mode === 'via' && typeof m.pid === 'string') viaPeer(L, m.pid, !!m.on); break;
		case 'out':       // Ampere wants to send something through the connection this page owns
			if (L?.mode === 'own' && m.d && typeof m.d === 'object' && m.d.type !== 'handshake') {
				try { if (typeof m.to === 'string') L.sendTo(m.to, m.d); else L.send(m.d); } catch { return; }
				applyOwnFrame(L.sess, m.d);
			}
			break;
		case 'own': if (L?.mode === 'via') applyOwnFrame(L.sess, m.d); break;      // Ampere sent it through its connection
		case 'needs': if (L?.mode === 'via') addSysMsg(L.sess, `${String(m.from || 'Someone').slice(0, 40)} sent ${m.what === 'call' ? 'a call invite' : 'a file'}. Use "Connect here instead" in Chat Info to receive it.`); break;
		case 'lost': if (L?.mode === 'via') lost(L); break;
	}
}

// Ampere's side of the room reported a person joining or leaving: show it as if this page's own engine had
function viaPeer(L, pid, on) {
	if (on === L.ids.has(pid)) return;
	if (on) { L.ids.add(pid); L.cbs.onPeerConnected?.(pid); } else { L.ids.delete(pid); L.cbs.onPeerDisconnected?.(pid); }
}

// Connect with this page's own engine from now on (Ampere let go, or the person asked for it)
async function takeOver(L, force) {
	for (const pid of [...L.ids]) viaPeer(L, pid, false);
	L.mode = null; L.sess.link = 'own';
	await run(L, false, force);
}
function lost(L) { takeOver(L, false).catch((e) => toast(e.message || 'Could not connect')); }

export async function connectHere(sess) {
	const L = links.get(sess.id);
	if (!L || L.mode !== 'via') return;
	toast('Connecting here…');
	try { await takeOver(L, true); } catch (e) { toast(e.message || 'Could not connect'); }
	renderChatList();
}
export const isVia = (sess) => links.get(sess?.id)?.mode === 'via';
// Files and calls need this page's own connection: say so, once, and point at the button
export function needsOwnConnection(sess, what) {
	if (!isVia(sess)) return false;
	toast(`Ampere holds this chat's connection, so ${what} are off. Open Chat Info and press "Connect here instead".`);
	return true;
}
export function viaNoteHtml(sess) {
	if (!isVia(sess)) return '';
	return `<div class="note-box" style="margin-top:10px"><span>This chat is connected through Ampere, so there is one connection for both. Text works as usual. Files and calls need the connection here.</span></div>
		<button class="btn btn-s btn-full" style="margin-top:8px" onclick="App.connectHere()">Connect here instead</button>`;
}

async function run(L, host, force) {
	const sess = L.sess;
	if (!(await linkReady())) { L.mode = null; return L.start(); }
	const res = await claim(sess.id, host, force);
	if (res.owner === 'ampere') { enterVia(L, res.peers, res.hs); return; }
	L.mode = res.owner === 'page' ? 'own' : null;
	sess.link = L.mode || undefined;
	if (L.mode === 'own') for (const pid of sess.peers.keys()) post({ op: 'peer', room: sess.id, on: true, pid });
	return L.start();
}

function enterVia(L, peers, hs) {
	const sess = L.sess;
	L.mode = 'via'; L.ids = new Set(); sess.link = 'via';
	for (const pid of (Array.isArray(peers) ? peers : []).slice(0, 50)) if (typeof pid === 'string') viaPeer(L, pid, true);
	// Names and avatars the people sent when they connected, which this page was not there to hear
	for (const h of (Array.isArray(hs) ? hs : []).slice(0, 50)) if (h && typeof h.pid === 'string' && h.d && typeof h.d === 'object') L.cbs.onMessage?.(h.d, h.pid);
	if (S.activeId === sess.id && sess.connected) setStatus('connected', connText(sess));
	renderChatList();
}

// Called for every engine the page creates for a room (protocol.js bindEngine), before it joins
export function attachAmpereLink(sess, engine) {
	if (!up && !seen()) return;                     // no extension has ever answered here: leave the engine completely alone
	if (!sess?.roomId || (sess.type !== 'cfws' && sess.type !== 'firebase') || engine.__ampLink) return;
	engine.__ampLink = true;
	const L = { sess, engine, mode: null, ids: new Set(), cbs: {}, start: null };
	links.set(sess.id, L);
	const real = {
		send: engine.send.bind(engine), sendTo: engine.sendTo?.bind(engine), disconnect: engine.disconnect.bind(engine),
		hasOpenChannel: engine.hasOpenChannel?.bind(engine), openPeerIds: engine.openPeerIds?.bind(engine)
	};
	L.send = real.send; L.sendTo = real.sendTo || real.send;

	// Remember the page's callbacks (to feed them Ampere's events) and pass real events on to Ampere
	const on = (name, wrap) => { const o = engine[name]?.bind(engine); if (o) engine[name] = (cb) => { L.cbs[name] = cb; return o(wrap(cb)); }; };
	on('onMessage', (cb) => (d, pid) => { if (L.mode === 'own' && d && typeof d === 'object') post({ op: 'frame', room: sess.id, d, pid }); cb(d, pid); });
	on('onPeerConnected', (cb) => (pid) => { if (L.mode === 'own') post({ op: 'peer', room: sess.id, on: true, pid }); cb(pid); });
	on('onPeerDisconnected', (cb) => (pid) => { if (L.mode === 'own') post({ op: 'peer', room: sess.id, on: false, pid }); cb(pid); });

	engine.send = (d) => {
		if (L.mode === 'via') { if (d?.type !== 'handshake') post({ op: 'out', room: sess.id, d }); return; }
		real.send(d); if (L.mode === 'own' && OWN_FRAMES.has(d?.type)) post({ op: 'mirror', room: sess.id, d });
	};
	if (real.sendTo) engine.sendTo = (pid, d) => {
		if (L.mode === 'via') { if (d?.type !== 'handshake') post({ op: 'out', room: sess.id, d, to: pid }); return; }
		real.sendTo(pid, d); if (L.mode === 'own' && OWN_FRAMES.has(d?.type)) post({ op: 'mirror', room: sess.id, d });
	};
	engine.hasOpenChannel = () => (L.mode === 'via' ? L.ids.size > 0 : real.hasOpenChannel?.() ?? false);
	engine.openPeerIds = () => (L.mode === 'via' ? [...L.ids] : real.openPeerIds?.() ?? []);
	engine.disconnect = () => {
		if (L.mode) post({ op: 'release', room: sess.id });
		L.mode = null; if (links.get(sess.id) === L) links.delete(sess.id);
		real.disconnect();
	};

	const join = engine.joinRoom?.bind(engine), create = engine.createRoom?.bind(engine);
	if (join) engine.joinRoom = (...a) => { L.start = () => join(...a); return run(L, false, false); };
	if (create) engine.createRoom = (...a) => { L.start = () => create(...a); return run(L, true, false); };
}
