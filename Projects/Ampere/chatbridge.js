// Content script for the ChatRooms site. When the person presses "Connect to Ampere" in ChatRooms, the page sends their
// sign-in and room list here and this script saves it for the ChatRooms add-on. Nothing is sent anywhere else, and only the
// ChatRooms pages (see manifest.json) can reach this script.
(() => {
	'use strict';
	const IN = 'chatrooms-ampere', OUT = 'chatrooms-ampere-ext', KEY = 'ampere-chat-account', ON = 'ampere-chat-enabled', EXTRA = 'ampere-chat-extra';
	const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
	const idOk = (x) => typeof x === 'string' && /^[\w-]{6,80}$/.test(x);
	const reply = async (extra = {}) => {
		const s = await chrome.storage.local.get([KEY, ON]);
		window.postMessage({ ch: OUT, op: 'hello', version: chrome.runtime.getManifest().version, linked: !!s[KEY]?.refreshToken, enabled: !!s[ON], name: s[KEY]?.name || '', ...extra }, location.origin);
	};

	function clean(a) {
		if (!a || typeof a !== 'object' || typeof a.refreshToken !== 'string' || a.refreshToken.length < 20 || a.refreshToken.length > 2000) return null;
		if (!/^[\w-]{10,60}$/.test(a.uid || '') || !/^[\w-]{20,60}$/.test(a.apiKey || '') || !/^[\w-]{3,60}$/.test(a.projectId || '')) return null;
		const rooms = (Array.isArray(a.rooms) ? a.rooms : []).slice(0, 60).filter((r) => r && idOk(r.id) && typeof r.roomId === 'string' && r.roomId.length > 0 && r.roomId.length < 100 && (r.type === 'cfws' || r.type === 'firebase')).filter((r, i, all) => all.findIndex((y) => y && y.id === r.id) === i).slice(0, 12).map((r) => ({
			id: r.id, roomId: r.roomId, type: r.type, name: str(r.name, 60) || r.roomId, isGroup: !!r.isGroup,
			wsUrl: typeof r.wsUrl === 'string' && r.wsUrl.startsWith('wss://proelectriccoder.pages.dev/') ? r.wsUrl : '',
			members: (Array.isArray(r.members) ? r.members : []).filter((u) => /^[\w-]{10,60}$/.test(u)).slice(0, 50)
		}));
		return { uid: a.uid, name: str(a.name, 40) || 'Me', avatar: /^https:\/\//.test(a.avatar || '') ? a.avatar.slice(0, 500) : '', aid: str(a.aid, 80), refreshToken: a.refreshToken, apiKey: a.apiKey, projectId: a.projectId, rooms };
	}

	// ── Live link: the ChatRooms page and the add-on share one connection per room ──
	// The page's frames travel page -> here -> the add-on's chat page (over a port), and back. Nothing is stored here.
	const LIN = 'chatrooms-ampere-link', LOUT = 'chatrooms-ampere-link-ext';
	const OPS_IN = new Set(['claim', 'release', 'frame', 'peer', 'mirror', 'out']);
	let port = null, retry = 0, wait = 5000;
	const toPage = (m) => window.postMessage({ ch: LOUT, m }, location.origin);
	function open() {
		if (port) return;
		let p;
		try { p = chrome.runtime.connect({ name: 'chat-page' }); } catch { return; }   // the extension was reloaded
		port = p;
		p.onMessage.addListener((m) => { if (m && typeof m === 'object') { if (m.op === 'up') wait = 5000; toPage(m); } });
		p.onDisconnect.addListener(() => {
			void chrome.runtime.lastError;
			if (port === p) { port = null; toPage({ op: 'down' }); }
			clearTimeout(retry); retry = setTimeout(open, wait); wait = Math.min(wait * 2, 60000);   // the add-on's chat page may start later: ask again, less and less often
		});
	}
	window.addEventListener('message', (e) => {
		if (e.source !== window || e.origin !== location.origin || !e.data || e.data.ch !== LIN) return;
		const m = e.data.m;
		if (!m || typeof m !== 'object') return;
		if (m.op === 'open') { open(); if (port) toPage({ op: 'up' }); else setTimeout(() => toPage({ op: port ? 'up' : 'down' }), 250); return; }
		if (!OPS_IN.has(m.op) || typeof m.room !== 'string' || m.room.length > 120) return;
		if (!port) { open(); if (!port) return; }
		try { port.postMessage(m); } catch { /* disconnected: the handler above reports it */ }
	});

	window.addEventListener('message', async (e) => {
		if (e.source !== window || e.origin !== location.origin || !e.data || e.data.ch !== IN) return;
		try {
			if (e.data.op === 'hello') await reply();
			else if (e.data.op === 'link') {
				const acc = clean(e.data.account);
				if (!acc) { await reply({ error: 'Invalid account' }); return; }
				const old = (await chrome.storage.local.get(KEY))[KEY];
					if (old && old.uid !== acc.uid) await chrome.storage.local.remove(EXTRA);   // rooms added in the add-on belong to the person who added them
					await chrome.storage.local.set(e.data.enable === true ? { [KEY]: acc, [ON]: true } : { [KEY]: acc });   // enable: the person pressed Connect, so the add-on goes on
				await reply({ justLinked: true });
			} else if (e.data.op === 'unlink') {
				await chrome.storage.local.remove([KEY, EXTRA]);
				await reply();
			}
		} catch (err) { /* the extension was reloaded while this page was open */ }
	});
	reply().catch(() => {});
})();
