import { Crypt } from './crypto.js';
import { S } from './state.js';
import { DB } from './db.js';
import { el, escH, toast } from './utils.js';
import { MY_PEER_ID } from './constants.js';
import { isAlias } from './chat-id.js';
import { addBubble, addSysMsg, renderChatList, renderTopbar, setStatus, enableCallBtns, connText } from './chat-render.js';
import { sendDelivered, markActiveRead, onReceipt } from './receipts.js';
import { receiveFile } from './file-transfer.js';
import { peerName, safeSend, selectSess } from './sessions.js';
import { NC } from './panels-ui.js';
import { endCallInternal, handleCallLog, showIncomingDialog, closeIncomingDialog } from './call-1to1.js';
import { acceptFileMeta, acceptFileChunk } from './file-limits.js';
import { cleanCallId, cleanCallType, cleanPeerId, cleanSdp, cleanCandidate, cleanName, gcMayNegotiate, senderMatches, answerRenegotiation, MAX_GC_PEERS } from './call-guards.js';
import { cleanText, MAX_CIPHER } from './text-limits.js';
import { _gcCreatePeer, gcRemoveTile, gcSetTileVideo, _gcCleanup } from './call-group.js';
import { handleFeatureMsg, chatExtra } from './msg-features.js';
import { onTtl } from './ttl.js';
import { attachAmpereLink } from './ampere-link.js';

// A chat started from the New Chat dialog (manual offer/answer) is done once the peer is connected:
// close the dialog and open the chat, for the caller and for the one answering
function finishPendingNewChat(sess) {
	if (NC.pendingSessId !== sess.id) return;
	el('newChatModal')?.classList.remove('open');
	NC.pendingEngine = null; NC.pendingSessId = null;
	selectSess(sess.id).catch(() => {});
	toast('Connected');
}

// ── Engine binding ───────────────────────────────────────────────────────
export function bindEngine(sess, engine) {
	if (sess.engine && sess.engine !== engine) sess.engine.disconnect();
	sess.engine = engine;
	attachAmpereLink(sess, engine);   // shares the room's connection with the Ampere extension when it has one
	engine.onPeerConnected(peerId => {
		sess.connected = true; sess.peers.set(peerId, { name: 'Peer', avatar: '', myPeerId: '' });
		if (S.activeId === sess.id) { setStatus('connected', connText(sess)); enableCallBtns(true); }
		addSysMsg(sess, 'Connected ✓');
		finishPendingNewChat(sess);
		safeSend(sess, { type: 'handshake', displayName: S.displayName, avatarUrl: S.avatarUrl, myPeerId: MY_PEER_ID, isGroup: sess.isGroup, groupName: sess.groupName || '' });
		if (sess.isGroup && sess.isHost) {
			const members = [...sess.peers.entries()].map(([pid, p]) => ({ pid, name: p.name }));
			safeSend(sess, { type: 'group-members', members });
		}
		renderChatList();
	});
	// Route notice: relayed === true means direct P2P was not possible and a TURN server carries the traffic
	engine.onRoute?.(({ peerId, relayed }) => {
		sess.routes.set(peerId, relayed ? 'relay' : 'direct');
		if (relayed) {
			addSysMsg(sess, 'Direct P2P was not possible, so this chat is using a TURN relay server');
			toast('Direct P2P was not possible, so a TURN relay server is being used');
		}
		if (S.activeId === sess.id && sess.connected) setStatus('connected', connText(sess));
	});
	engine.onPeerDisconnected(peerId => {
		const pname = sess.peers.get(peerId)?.name || 'Peer';
		sess.peers.delete(peerId); sess.routes.delete(peerId);
		if (sess.peers.size === 0) {
			sess.inFiles.clear();   // half-received files can never finish now
			sess.connected = false;
			if (S.activeId === sess.id) { setStatus('disconnected', 'Disconnected'); enableCallBtns(false); }
			if (S.callSessId === sess.id) endCallInternal(sess, false);
		}
		addSysMsg(sess, `${pname} left`); renderChatList();
	});
	engine.onMessage((data, peerId) => handleMsg(sess, data, peerId));
}

// ── Typing indicator DOM update ──────────────────────────────────────────
export function updateTypingIndicator(sess) {
	const txtEl = el('statusText'); if (!txtEl || S.activeId !== sess.id) return;
	const typers = [...(sess.typingPeers || [])];
	if (typers.length > 0) {
		txtEl.innerHTML = `<span class="typing-status">${escH(typers.join(', '))} typing<span class="typing-dots"><span class="typing-dot"></span><span class="typing-dot"></span><span class="typing-dot"></span></span></span>`;
	} else {
		txtEl.textContent = sess.connected ? connText(sess) : 'Disconnected';
	}
}

// ── Message protocol ─────────────────────────────────────────────────────
export async function handleMsg(sess, data, peerId) {
	if (typeof data === 'string') { try { data = JSON.parse(data); } catch {} }
	if (!(data && typeof data === 'object' && data.type)) return;
	// Group-call frames must come from the connection their `from` is bound to (nobody can pose as another member)
	if (typeof data.type === 'string' && data.type.startsWith('gc-') && data.from !== undefined) {
		if (!sess._senders || sess._senders.callId !== data.callId) sess._senders = { callId: data.callId };   // bindings last for one call
		if (!senderMatches(sess._senders, data.from, data._src, peerId)) return;
	}
	switch (data.type) {
		case 'handshake': {
			// Every field is the peer's own: a name that is not a short string would break the chat list on every load
			const hsName = cleanName(data.displayName), hsAvatar = typeof data.avatarUrl === 'string' && /^https?:\/\//i.test(data.avatarUrl) && data.avatarUrl.length <= 2000 ? data.avatarUrl : '';
			sess.peers.set(peerId, { name: hsName, avatar: hsAvatar, myPeerId: cleanPeerId(data.myPeerId) || peerId });
			sess.peerName = hsName;
			sess.peerAvatar = hsAvatar;
			// rename non-group rooms to peer's display name if still using roomId as name
			if (!sess.isGroup && (sess.name === sess.roomId || isAlias(sess.name)) && typeof data.displayName === 'string' && data.displayName.trim()) {
				sess.name = hsName;
			}
			DB.saveSession(sess);
			addSysMsg(sess, `${hsName} joined`);
			if (S.activeId === sess.id) renderTopbar(sess); renderChatList(); break;
		}
		case 'group-members':
			for (const m of (Array.isArray(data.members) ? data.members.slice(0, 200) : [])) { const pid = cleanPeerId(m?.pid); if (pid && !sess.peers.has(pid)) sess.peers.set(pid, { name: cleanName(m.name), avatar: '', myPeerId: '' }); }
			if (S.activeId === sess.id) renderTopbar(sess); break;
		case 'chat': {
			let txt = data.text, enc = !!data.encrypted;
			if (typeof txt !== 'string' || txt.length > (enc ? MAX_CIPHER : 100000)) break;   // not text, or far too long to be a message
			if (!enc) txt = cleanText(txt);
			const extra = chatExtra(sess, data); if (!extra) break;   // already have this message
			if (enc) {
				if (!Crypt.key) { addBubble(sess, '[Encrypted — set the same password in Settings]', cleanName(data.displayName), false, false, extra); return; }
				try { txt = cleanText(await Crypt.decText(txt)); } catch { addBubble(sess, '[Decryption failed]', cleanName(data.displayName), false, false, extra); return; }
			}
			const msgId = addBubble(sess, txt, typeof data.displayName === 'string' && data.displayName.trim() ? cleanName(data.displayName) : peerName(sess, peerId), false, enc, extra);
			// Send delivered receipt
			if (msgId && sess.connected) { sendDelivered(sess, msgId); markActiveRead(sess); }
			break;
		}
		case 'msg-delivered': {
			onReceipt(sess, data, peerId, 'delivered');
			break;
		}
		case 'msg-read': {
			onReceipt(sess, data, peerId, 'read');
			break;
		}
		case 'chat-ttl': onTtl(sess, data, peerId); break;
		case 'msg-react': case 'msg-pin': case 'msg-edit': case 'msg-delete': case 'poll': case 'poll-vote': case 'poll-close':
			await handleFeatureMsg(sess, data, peerId); break;
		case 'typing': {
			const who = typeof data.displayName === 'string' && data.displayName.trim() ? cleanName(data.displayName) : peerName(sess, peerId);
			if (!sess.typingPeers) sess.typingPeers = new Set();
			const wasTyping = sess.typingPeers.size > 0;
			sess.typingPeers.add(who);
			if (!wasTyping) renderChatList();   // "typing…" in the chats list
			if (S.activeId === sess.id) updateTypingIndicator(sess);
			if (!sess._typingTimers) sess._typingTimers = {};
			clearTimeout(sess._typingTimers[who]);
			sess._typingTimers[who] = setTimeout(() => {
				sess.typingPeers?.delete(who);
				if (!sess.typingPeers?.size) renderChatList();
				if (S.activeId === sess.id) updateTypingIndicator(sess);
			}, 3000);
			break;
		}
		case 'typing-stop': {
			sess.typingPeers?.delete(typeof data.displayName === 'string' ? cleanName(data.displayName) : peerName(sess, peerId));
			if (!sess.typingPeers?.size) renderChatList();
			if (S.activeId === sess.id) updateTypingIndicator(sess);
			break;
		}
		case 'file-meta': { const entry = acceptFileMeta(sess.inFiles, data); if (entry) sess.inFiles.set(data.id, entry); break; }
		case 'file-chunk': { const f = sess.inFiles.get(data.id); if (f && !acceptFileChunk(f, data)) sess.inFiles.delete(data.id); break; }
		case 'file-done': await receiveFile(sess, data.id, peerId); break;
		case 'call-log': await handleCallLog(sess, data); break;
		case 'display-name': {
			const old = sess.peers.get(peerId)?.name || 'Peer', nu = cleanName(data.displayName);
			if (sess.peers.has(peerId)) sess.peers.get(peerId).name = nu;
			sess.peerName = nu; DB.saveSession(sess);
			if (S.activeId === sess.id) renderTopbar(sess);
			addSysMsg(sess, `${old} → ${nu}`); break;
		}
		// ── Group call signaling ──
		case 'gc-invite': {
			const callId = cleanCallId(data.callId), from = cleanPeerId(data.from), callType = cleanCallType(data.callType);
			if (!sess.isGroup || !callId || !from || !callType || from === MY_PEER_ID) break;
			if (S.gcSessId || S.callSessId !== null || sess.call.state !== 'idle') break;   // already in a call, or another invitation is ringing: a second one must not replace it
			sess.gc.callId = callId; sess.gc.type = callType; sess.gc.inviter = from;
			sess.gc.names.set(from, cleanName(data.displayName));
			S.callSessId = sess.id;
			showIncomingDialog(sess, { callType, displayName: typeof data.displayName === 'string' && data.displayName ? data.displayName.slice(0, 40) : 'Group' }, true, callId, from);
			break;
		}
		case 'gc-accept': {
			const from = cleanPeerId(data.from);
			if (!from || from === MY_PEER_ID) break;
			if (sess.gc.callId !== data.callId) break;
			if (!gcMayNegotiate(sess.gc)) break;
			sess.gc.names.set(from, cleanName(data.displayName));
			{
				sess.gc.state = 'active';
				// Polite peer: higher ID creates offer
				if (MY_PEER_ID > from) { _gcCreatePeer(sess, from, true); }
				// else wait for their offer
				// Send peer list to new joiner so they know who else is in the call
				const peerList = [...sess.gc.pcs.keys()].map(pid => ({ myPeerId: pid, name: sess.gc.names.get(pid) || 'Peer' }));
				peerList.push({ myPeerId: MY_PEER_ID, name: S.displayName });
				safeSend(sess, { type: 'gc-peer-list', callId: data.callId, peers: peerList, to: from, from: MY_PEER_ID });
			}
			break;
		}
		case 'gc-peer-list':
			if (data.to !== MY_PEER_ID) break;
			if (sess.gc.callId !== data.callId || !gcMayNegotiate(sess.gc)) break;
			for (const peer of (Array.isArray(data.peers) ? data.peers.slice(0, MAX_GC_PEERS) : [])) {
				const pid = cleanPeerId(peer?.myPeerId);
				if (!pid || pid === MY_PEER_ID) continue;
				sess.gc.names.set(pid, cleanName(peer.name));
				if (!sess.gc.pcs.has(pid) && MY_PEER_ID > pid) { _gcCreatePeer(sess, pid, true); }
			}
			break;
		case 'gc-decline':
			break;   // each member answers for themselves: someone else declining must not close this invitation
		case 'gc-offer': {
			// No peer connection (and so no ICE gathering) until the user has joined: an unanswered invitation only rings
			const from = cleanPeerId(data.from), sdp = cleanSdp(data.sdp);
			if (data.to !== MY_PEER_ID || !from || !sdp) break;
			if (sess.gc.callId !== data.callId || !gcMayNegotiate(sess.gc)) break;
			(async () => {
				const pc = sess.gc.pcs.get(from) || await _gcCreatePeer(sess, from, false);
				if (!pc) return;
				try {
					// A new offer on a live connection (a screen share starting or stopping) can cross with ours: the side with the higher id keeps its own
					const ans = await answerRenegotiation(pc, sdp, MY_PEER_ID > from);
					if (ans) safeSend(sess, { type: 'gc-answer', callId: data.callId, sdp: ans, from: MY_PEER_ID, to: from });
				} catch (e) { console.error('[GC offer]', e); }
			})();
			break;
		}
		case 'gc-answer': {
			const from = cleanPeerId(data.from), sdp = cleanSdp(data.sdp);
			if (data.to !== MY_PEER_ID || !from || !sdp) break;
			if (sess.gc.callId !== data.callId || !gcMayNegotiate(sess.gc)) break;
			{ const pc = sess.gc.pcs.get(from); if (pc) pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp })).catch(e => console.error('[GC answer]', e)); }
			break;
		}
		case 'gc-ice': {
			const from = cleanPeerId(data.from), cand = cleanCandidate(data.candidate);
			if (data.to !== MY_PEER_ID || !from || !cand) break;
			if (sess.gc.callId !== data.callId || !gcMayNegotiate(sess.gc)) break;
			{ const pc = sess.gc.pcs.get(from); if (pc?.remoteDescription) pc.addIceCandidate(cand).catch(() => {}); }
			break;
		}
		case 'gc-video': {
			// A member started or stopped sending video (a screen share): show their picture or their avatar
			const from = cleanPeerId(data.from);
			if (!from || from === MY_PEER_ID || sess.gc.callId !== data.callId || !gcMayNegotiate(sess.gc) || !sess.gc.pcs.has(from)) break;
			gcSetTileVideo(from, data.on === true);
			break;
		}
		case 'gc-end':
			if (!sess.gc.callId || sess.gc.callId !== data.callId) break;
			if (sess.gc.state === 'idle') {   // the caller hung up before we answered
				if (data.from === sess.gc.inviter && S.callSessId === sess.id) { closeIncomingDialog(); S.callSessId = null; sess.gc.callId = null; sess.gc.inviter = null; }
				break;
			}
			{
				const pc = sess.gc.pcs.get(data.from);
				if (pc) { pc.close(); sess.gc.pcs.delete(data.from); sess.gc.streams.delete(data.from); }
				gcRemoveTile(data.from);
				if (sess.gc.pcs.size === 0 && sess.gc.state === 'active') {
					_gcCleanup(sess);
					toast('Group call ended');
				}
			}
			break;
	}
}
