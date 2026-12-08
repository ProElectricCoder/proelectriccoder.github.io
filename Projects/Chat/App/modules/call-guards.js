// Checks for call signaling that arrives from other peers. A peer controls every field of a call message,
// so each value is validated before it reaches the DOM, a selector or an RTCPeerConnection.

export const CALL_TYPES = new Set(['audio', 'video', 'screen']);
export const MAX_GC_PEERS = 8;          // peer connections in one group call (the grid shows at most 6 tiles)
export const MAX_ICE_QUEUE = 200;       // candidates held back until the remote description is set
const MAX_SDP = 100 * 1024;             // real SDP is a few KB

const ID_RE = /^[\w-]{4,80}$/;

export const cleanCallType = t => (typeof t === 'string' && CALL_TYPES.has(t) ? t : null);
export const cleanCallId   = id => (typeof id === 'string' && ID_RE.test(id) ? id : null);
export const cleanPeerId   = id => (typeof id === 'string' && ID_RE.test(id) ? id : null);
export const cleanSdp      = s => (typeof s === 'string' && s.length <= MAX_SDP && s.startsWith('v=0') ? s : null);
export const cleanName     = n => (typeof n === 'string' && n.trim() ? n.trim().slice(0, 40) : 'Peer');

// Returns a fresh, well-formed RTCIceCandidateInit or null
export function cleanCandidate(c) {
	if (!c || typeof c !== 'object' || typeof c.candidate !== 'string' || c.candidate.length > 2000) return null;
	const out = { candidate: c.candidate };
	if (c.sdpMid != null) { if (typeof c.sdpMid !== 'string' || c.sdpMid.length > 64) return null; out.sdpMid = c.sdpMid; }
	if (c.sdpMLineIndex != null) { if (!Number.isInteger(c.sdpMLineIndex) || c.sdpMLineIndex < 0 || c.sdpMLineIndex > 64) return null; out.sdpMLineIndex = c.sdpMLineIndex; }
	if (out.sdpMid === undefined && out.sdpMLineIndex === undefined) return null;   // the browser rejects a candidate that names neither
	if (c.usernameFragment != null) { if (typeof c.usernameFragment !== 'string' || c.usernameFragment.length > 64) return null; out.usernameFragment = c.usernameFragment; }
	return out;
}

// A group call only talks WebRTC with someone who has actually joined it: never while the invitation is still unanswered
export const gcMayNegotiate = gc => !!gc && (gc.state === 'calling' || gc.state === 'active');

// Perfect negotiation for a renegotiation offer that crosses with one of our own.
// The side that started the call is "impolite" and ignores the clash; the other side rolls back and answers.
// Returns the answer SDP, or null if the offer was ignored.
export async function answerRenegotiation(pc, sdp, impolite) {
	if (pc.signalingState !== 'stable' && impolite) return null;
	await pc.setRemoteDescription({ type: 'offer', sdp });     // from have-local-offer this rolls our offer back first
	const ans = await pc.createAnswer();
	await pc.setLocalDescription(ans);
	return ans.sdp;
}

// Group-call messages name their sender in `from`, which anyone could forge. The relay host stamps every forwarded object with the
// sender's connection id (`_src`, engine 1.8), and messages that arrive directly are tied to the connection they came in on.
// Each claimed peer id is then bound to one connection and each connection to one peer id; anything else is rejected.
export function senderMatches(binds, claimed, src, peerId) {
	if (typeof claimed !== 'string' || !claimed) return false;
	const conn = src != null ? 'r:' + src : 'd:' + peerId;
	if (!binds.byPeer) { binds.byPeer = new Map(); binds.byConn = new Map(); }
	const had = binds.byPeer.get(claimed), hadC = binds.byConn.get(conn);
	if (had !== undefined && had !== conn) return false;
	if (hadC !== undefined && hadC !== claimed) return false;
	binds.byPeer.set(claimed, conn); binds.byConn.set(conn, claimed);
	return true;
}
