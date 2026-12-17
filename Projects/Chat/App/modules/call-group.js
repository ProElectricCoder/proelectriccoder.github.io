import { needsOwnConnection } from './ampere-link.js';
import { S, uid } from './state.js';
import { MY_PEER_ID } from './constants.js';
import { getActiveSess, safeSend } from './sessions.js';
import { toast, el, escH } from './utils.js';
import { getStream, closeIncomingDialog, ICON_SCREEN, ICON_STOP_SHARE } from './call-1to1.js';
import { renderChatList } from './chat-render.js';
import { getIceConfig } from '../../engine.js';
import { iconSvg } from './icons.js';
import { MAX_GC_PEERS } from './call-guards.js';
import { shareCaps } from './share-caps.js';

export async function initiateGroupCall(type) {
	const sess = getActiveSess(); if (!sess?.connected || !sess.isGroup) return;
	if (needsOwnConnection(sess, 'calls')) return;
	if (S.gcSessId) { toast('Already in a group call'); return; }
	if (S.callSessId !== null) { toast('End current call first'); return; }
	const callId = uid();
	sess.gc = { state: 'calling', callId, type, localStream: null, pcs: new Map(), streams: new Map(), names: new Map() };
	sess.gc.names.set(MY_PEER_ID, S.displayName);
	S.gcSessId = sess.id;
	try {
		const stream = await getStream(type);
		sess.gc.localStream = stream;
		el('gcOverlay').classList.add('active');
		el('gcTitle').innerHTML = (type === 'video' ? iconSvg('video') + ' Group Video Call' : iconSvg('mic') + ' Group Voice Call');
		gcAddMyTile(S.displayName, type, stream);
		safeSend(sess, { type: 'gc-invite', callId, callType: type, from: MY_PEER_ID, displayName: S.displayName });
		toast('Group call started — waiting for peers…');
	} catch (e) {
		toast('Could not start group call: ' + e.message);
		_gcCleanup(sess);
	}
}

export async function acceptGroupCall() {
	const d = el('incomingDialog'); if (!d) return;
	const callId = d.dataset.gcCallId, fromPeerId = d.dataset.gcFrom, callType = d.dataset.gcType || 'audio';
	closeIncomingDialog();
	const sess = S.sessions.get(S.callSessId);
	if (!sess) { S.callSessId = null; return; }
	sess.gc = { state: 'active', callId, type: callType, localStream: null, pcs: new Map(), streams: new Map(), names: new Map() };
	sess.gc.names.set(MY_PEER_ID, S.displayName);
	S.gcSessId = sess.id; S.callSessId = null;
	try {
		const stream = await getStream(callType);
		sess.gc.localStream = stream;
		el('gcOverlay').classList.add('active');
		el('gcTitle').innerHTML = (callType === 'video' ? iconSvg('video') + ' Group Video Call' : iconSvg('mic') + ' Group Voice Call');
		gcAddMyTile(S.displayName, callType, stream);
		safeSend(sess, { type: 'gc-accept', callId, from: MY_PEER_ID, to: fromPeerId, displayName: S.displayName, callType });
	} catch (e) {
		toast('Could not join group call: ' + e.message);
		safeSend(sess, { type: 'gc-decline', callId, from: MY_PEER_ID });
		_gcCleanup(sess);
	}
}

export function declineGroupCall() {
	const d = el('incomingDialog'); if (!d) return;
	const callId = d.dataset.gcCallId;
	closeIncomingDialog();
	const sess = S.sessions.get(S.callSessId);
	if (sess) safeSend(sess, { type: 'gc-decline', callId, from: MY_PEER_ID });
	S.callSessId = null;
}

export async function _gcCreatePeer(sess, remotePeerId, asOfferer) {
	if (sess.gc.pcs.has(remotePeerId)) return sess.gc.pcs.get(remotePeerId);
	if (sess.gc.pcs.size >= MAX_GC_PEERS) return null;   // a group call is a mesh: every peer is a full connection
	const pc = new RTCPeerConnection(getIceConfig());
	sess.gc.pcs.set(remotePeerId, pc);
	sess.gc.localStream?.getTracks().forEach(t => pc.addTrack(t, sess.gc.localStream));
	pc.addEventListener('signalingstatechange', () => { if (pc.signalingState === 'stable' && pc.remoteDescription) pc._renego = true; });   // from now on a change (a screen share) renegotiates
	let makingOffer = false;
	pc.onnegotiationneeded = async () => {
		if (!pc._renego || makingOffer || pc.signalingState !== 'stable' || sess.gc.pcs.get(remotePeerId) !== pc) return;
		makingOffer = true;
		try { const offer = await pc.createOffer(); if (pc.signalingState !== 'stable') return; await pc.setLocalDescription(offer); safeSend(sess, { type: 'gc-offer', callId: sess.gc.callId, sdp: offer.sdp, from: MY_PEER_ID, to: remotePeerId }); }
		catch (e) { console.error('[GC renegotiate]', e); } finally { makingOffer = false; }
	};
	pc.onicecandidate = evt => { if (evt.candidate) safeSend(sess, { type: 'gc-ice', callId: sess.gc.callId, candidate: evt.candidate.toJSON(), from: MY_PEER_ID, to: remotePeerId }); };
	pc.ontrack = evt => {
		const stream = evt.streams[0] || new MediaStream([evt.track]);
		sess.gc.streams.set(remotePeerId, stream);
		const name = sess.gc.names.get(remotePeerId) || 'Peer';
		gcUpdateTile(remotePeerId, name, stream, sess.gc.type);
		// A screen share arrives as a video track on an audio call: show it as soon as frames flow
		if (evt.track.kind === 'video') evt.track.addEventListener('unmute', () => gcSetTileVideo(remotePeerId, true));
	};
	let dropTimer = null;
	const drop = () => {
		clearTimeout(dropTimer);
		if (sess.gc.pcs.get(remotePeerId) !== pc) return;   // already replaced or removed
		sess.gc.pcs.delete(remotePeerId); sess.gc.streams.delete(remotePeerId);
		gcRemoveTile(remotePeerId);
		try { pc.close(); } catch {}
		gcCapShare(sess);   // fewer viewers: the freed bandwidth goes to the rest
	};
	pc.onconnectionstatechange = () => {
		const s = pc.connectionState;
		clearTimeout(dropTimer);
		if (s === 'connected' && sess.gc.sharing) { gcAnnounceVideo(sess, true); gcCapShare(sess); }   // a member who joined mid-share learns about it at once
		if (s === 'failed' || s === 'closed') drop();
		else if (s === 'disconnected') dropTimer = setTimeout(() => { if (pc.connectionState === 'disconnected') drop(); }, 6000);   // a brief network blip often recovers by itself
	};
	if (asOfferer) {
		const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
		safeSend(sess, { type: 'gc-offer', callId: sess.gc.callId, sdp: offer.sdp, from: MY_PEER_ID, to: remotePeerId });
	}
	return pc;
}

export function _gcCleanup(sess) {
	if (!sess) return;
	sess.gc.pcs.forEach(pc => { try { pc.close(); } catch {} });
	sess.gc.localStream?.getTracks().forEach(t => t.stop());
	if (sess.gc.state !== 'idle') safeSend(sess, { type: 'gc-end', callId: sess.gc.callId, from: MY_PEER_ID });
	sess.gc = { state: 'idle', callId: null, type: null, localStream: null, pcs: new Map(), streams: new Map(), names: new Map() };
	if (S.gcSessId === sess.id) S.gcSessId = null;
	el('gcOverlay')?.classList.remove('active'); gcUpdateShareBtn(false);
	const grid = el('gcGrid'); if (grid) grid.innerHTML = '';
	renderChatList();
}

export function gcAddMyTile(name, type, stream) {
	const grid = el('gcGrid'); if (!grid) return;
	let tile = document.getElementById('gc-tile-me');
	if (!tile) {
		tile = document.createElement('div'); tile.className = 'gc-tile'; tile.id = 'gc-tile-me';
		tile.innerHTML = `<video id="gc-vid-me" autoplay playsinline muted></video><div class="gc-tile-av">${escH(name[0]?.toUpperCase() || 'M')}</div><div class="gc-tile-name">${escH(name)} (you)</div>`;
		grid.appendChild(tile);
	}
	if (type === 'video' && stream) {
		const vid = document.getElementById('gc-vid-me');
		if (vid) { vid.srcObject = stream; vid.style.display = 'block'; tile.querySelector('.gc-tile-av').style.display = 'none'; }
	}
	gcUpdateGridLayout();
}

export function gcUpdateTile(remotePeerId, name, stream, type) {
	const grid = el('gcGrid'); if (!grid) return;
	let tile = document.getElementById('gc-tile-' + remotePeerId);
	if (!tile) {
		tile = document.createElement('div'); tile.className = 'gc-tile'; tile.id = 'gc-tile-' + remotePeerId;
		const init = (name || 'P')[0].toUpperCase();
		tile.innerHTML = `<video id="gc-vid-${escH(remotePeerId)}" autoplay playsinline></video><div class="gc-tile-av" id="gc-av-${escH(remotePeerId)}">${escH(init)}</div><div class="gc-tile-name">${escH(name)}</div>`;
		grid.appendChild(tile); gcUpdateGridLayout();
	}
	if (stream) {
		const vid = document.getElementById('gc-vid-' + remotePeerId);
		if (vid) {
			vid.srcObject = stream; vid.play().catch(() => {});
			if (type === 'video') { vid.style.display = 'block'; const av = document.getElementById('gc-av-' + remotePeerId); if (av) av.style.display = 'none'; }
		}
	}
}

export function gcRemoveTile(peerId) { document.getElementById('gc-tile-' + peerId)?.remove(); gcUpdateGridLayout(); }

export function gcUpdateGridLayout() {
	const grid = el('gcGrid'); if (!grid) return;
	const count = grid.children.length;
	grid.className = 'gc-grid p' + Math.min(count, 6);
}

// ── Screen sharing in a group call ────────────────────────────────────────────
// The screen track joins the same local stream as the microphone, so a peer joining later receives it too.
// Every peer connection renegotiates (onnegotiationneeded above); a clash between two offers is settled in protocol.js.
export function gcSetTileVideo(peerId, on) {
	const id = peerId === 'me' ? 'me' : peerId;
	const vid = document.getElementById('gc-vid-' + id), av = id === 'me' ? document.querySelector('#gc-tile-me .gc-tile-av') : document.getElementById('gc-av-' + id);
	if (vid) vid.style.display = on ? 'block' : 'none';
	if (av) av.style.display = on ? 'none' : 'flex';
}

export function gcUpdateShareBtn(sharing) {
	const btn = el('gcSrcBtn'); if (!btn) return;
	btn.title = sharing ? 'Stop sharing' : 'Share Screen'; btn.setAttribute('aria-label', btn.title);
	btn.classList.toggle('active', sharing); btn.innerHTML = sharing ? ICON_STOP_SHARE : ICON_SCREEN;
}

function gcAnnounceVideo(sess, on) { safeSend(sess, { type: 'gc-video', callId: sess.gc.callId, from: MY_PEER_ID, on }); }

function gcVideoSenders(sess) {
	const out = [];
	sess.gc.pcs.forEach(pc => { const s = pc.getSenders().find(x => x.track?.kind === 'video') || pc._videoSender; if (s) out.push([pc, s]); });
	return out;
}

// Every viewer gets a separate copy of the shared screen, so the bitrate and frame rate are divided by the number
// of people watching: roughly 3 Mbit/s in total however big the group is. (Reading text on a screen needs
// sharp pixels, not smooth motion, so the frame rate is what drops first.)
export async function gcCapShare(sess) {
	const gc = sess.gc; if (!gc?.sharing) return;
	const caps = shareCaps(gc.pcs.size);
	for (const pc of [...gc.pcs.values()]) {
		const sender = pc._videoSender || pc.getSenders().find(x => x.track === gc.screenTrack);
		if (!sender) continue;
		try {
			const params = sender.getParameters();
			if (!params.encodings || !params.encodings.length) continue;   // not negotiated yet: retried when the connection comes up
			Object.assign(params.encodings[0], caps);
			await sender.setParameters(params);
		} catch (e) { console.error('[GC share caps]', e); }
	}
}

export async function gcStartShare(sess) {
	const gc = sess.gc; if (gc.sharing || gc.state === 'idle') return;
	let stream;
	try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'always', frameRate: { max: 15 } } }); }
	catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast('Could not share the screen: ' + e.message); return; }
	const track = stream.getVideoTracks()[0]; if (!track) return;
	gc.preShare = gc.localStream?.getVideoTracks().length ? 'camera' : null;
	const cam = gc.localStream?.getVideoTracks()[0] || null;
	gc.sharing = true; gc.screenTrack = track;
	for (const pc of [...sess.gc.pcs.values()]) {
		const sender = pc.getSenders().find(x => x.track?.kind === 'video') || pc._videoSender;
		try {
			if (sender) { await sender.replaceTrack(track); pc._videoSender = sender; }
			else pc._videoSender = pc.addTrack(track, gc.localStream);   // renegotiates this one connection
		} catch (e) { console.error('[GC share]', e); }
	}
	if (cam) { gc.localStream.removeTrack(cam); cam.stop(); }
	gc.localStream.addTrack(track);
	try { track.contentHint = 'detail'; } catch {}
	gcCapShare(sess); setTimeout(() => gcCapShare(sess), 1500);   // the second pass catches connections that were still negotiating
	const my = document.getElementById('gc-vid-me'); if (my) { my.srcObject = gc.localStream; gcSetTileVideo('me', true); }
	track.addEventListener('ended', () => { if (gc.sharing && gc.screenTrack === track) gcStopShare(sess).catch(() => {}); });
	gcUpdateShareBtn(true); gcAnnounceVideo(sess, true);
}

export async function gcStopShare(sess) {
	const gc = sess.gc; if (!gc.sharing) return;
	gc.sharing = false;
	const screen = gc.screenTrack; gc.screenTrack = null;
	let cam = null;
	if (gc.preShare === 'camera') {
		try { cam = (await navigator.mediaDevices.getUserMedia({ video: true, audio: false })).getVideoTracks()[0]; }
		catch { toast('Camera not available, sharing stopped'); }
	}
	for (const [pc, sender] of gcVideoSenders(sess)) { try { await sender.replaceTrack(cam); pc._videoSender = sender; } catch (e) { console.error('[GC stop share]', e); } }
	if (screen) { gc.localStream.removeTrack(screen); screen.stop(); }
	if (cam) gc.localStream.addTrack(cam);
	const my = document.getElementById('gc-vid-me'); if (my) { my.srcObject = gc.localStream; gcSetTileVideo('me', !!cam); }
	gc.preShare = null;
	gcUpdateShareBtn(false); gcAnnounceVideo(sess, !!cam);
}

export async function gcToggleShare() {
	const sess = S.sessions.get(S.gcSessId); if (!sess || sess.gc.state === 'idle') return;
	try { if (sess.gc.sharing) await gcStopShare(sess); else await gcStartShare(sess); }
	catch (e) { toast('Screen share failed: ' + e.message); }
}
