import { MY_PEER_ID } from './constants.js';

// ── Global state ──────────────────────────────────────────────────────────
export const S = {
	sessions:      new Map(),
	activeId:      null,
	user:          null,
	owner:         null,   // whose chats are loaded: a Firebase uid, or 'guest' when signed out (null until known)
	notify:        localStorage.getItem('pec_notify') === 'true',                  // browser notifications (Settings)
	sound:         localStorage.getItem('pec_sound') !== 'false',                  // play a sound for new messages (Settings)
	readReceipts:  localStorage.getItem('pec_read_receipts') !== 'false',   // tell senders when I read their messages (Settings)
	linkPreviews:  localStorage.getItem('pec_link_previews') !== 'false',   // Open Graph link previews (Settings)
	chatId:        null,   // readable Chat ID (google-… / github-… (email) / email-…), null until resolved
	pendingVerify: null,   // email/password user who has not verified their address yet
	displayName:   localStorage.getItem('pec_name')    || 'Anonymous',
	avatarUrl:     localStorage.getItem('pec_avatar')  || '',
	encEnabled:    false,
	cubicGradFn:   null,
	fireFn:        null,   // ElectronCSS fireStorm(), loaded in init.js (null when it could not be loaded)
	gradActive:    1,
	callSessId:    null,
	callTimer:     null,
	callStarted:   null,
	filterQ:       '',
	chatFilter:    'all',    // chats list chips: 'all' | 'unread' | 'groups'
	showArchived:  false,    // the chats list shows archived chats
	wakeLockEnabled: localStorage.getItem('pec_wakelock') === 'true',
	wakeLockObj:   null,
	gcSessId:      null,   // active group-call session
	_pendingInvite: null,
	compose:       null,   // { mode:'reply'|'edit', sessId, id, sender, text } — what the input bar is doing
};

// ── Session factory ────────────────────────────────────────────────────────
export function makeSess(opts) {
	return {
		owner:         opts.owner         ?? S.owner,
		id:            opts.id            || 'sess_' + Date.now() + '_' + uid(),
		name:          opts.name          || 'New Chat',
		type:          opts.type          || 'firebase',
		isGroup:       opts.isGroup       || false,
		theme:         opts.theme         || 'void',
		createdAt:     opts.createdAt     || Date.now(),
		lastActivity:  opts.lastActivity  || Date.now(),
		lastMessage:   opts.lastMessage   || null,
		roomId:        opts.roomId        || null,
		wsUrl:         opts.wsUrl         || null,
		groupName:     opts.groupName     || null,
		peerName:      opts.peerName      || null,
		peerAvatar:    opts.peerAvatar    || null,
		bg:            opts.bg            || null,
		myRole:        opts.myRole        || 'member',
		ttl:           TTL_VALID.has(opts.ttl) ? opts.ttl : 0,   // disappearing-messages timer in seconds, 0 = off
		muted:         !!opts.muted,   // no notifications for this chat
		pinned:        !!opts.pinned,  // stays at the top of the chats list
		archived:      !!opts.archived,
		markedUnread:  !!opts.markedUnread,   // the user flagged it unread by hand
		lastMine:      !!opts.lastMine,       // the last message was mine (preview shows "You:")
		lastSender:    opts.lastSender    || null,
		groupIcon:     opts.groupIcon     || null,
		groupOwner:    opts.groupOwner    || null,
		groupManagers: opts.groupManagers || [],
		membersData:   opts.membersData   || {},
		// runtime-only
		isHost:    false,
		engine:    null,
		connected: false,
		peers:     new Map(),
		routes:    new Map(),   // peerId -> 'direct' | 'relay' (TURN)
		messages:  [],
		_loaded:   false,   // true once the stored history has been merged into `messages` (see loadHistory)
		unread:    0,
		inFiles:   new Map(),
		_metaUnsub: null,
		typingPeers:   new Set(),
		_typingTimers: {},
		gc: {
			state: 'idle', callId: null, type: null, localStream: null,
			pcs: new Map(), streams: new Map(), names: new Map(),
		},
		call: {
			mediaPc: null, localStream: null, remoteStream: null,
			type: null, sourceType: null, state: 'idle',
			muted: false, camOff: false, incoming: null, iceQueue: [],
			audioCtx: null, audioAnalyser: null, audioSource: null, audioDrawTimer: null,
			cardMsgId: null, callStartedAt: null,
			callId: null, sigOpen: false, outIce: [],
		},
	};
}

export function uid() {
	return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// Stable author id for message ownership checks in groups: the readable Chat ID once signed in, else this page's peer id
export function getAid() { return S.chatId || MY_PEER_ID; }

// Disappearing messages: allowed timers (seconds) and when a message sent now will expire
export const TTL_VALID = new Set([0, 300, 3600, 86400, 604800]);
export const expAt = (ts, ttl) => (ttl > 0 && TTL_VALID.has(ttl) ? ts + ttl * 1000 : undefined);

// Message ids travel between peers, so only accept plain ones
export function cleanId(x) { return typeof x === 'string' && /^[\w-]{6,80}$/.test(x) ? x : null; }
