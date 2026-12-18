// Ampere background worker: shows reminders from add-ons (Prayer Times, Planner) as system notifications,
// even when no Ampere tab is open. Chrome only has to be running.
//
// Add-ons hand over their upcoming reminders through api.scheduleReminders(); they are kept in
// chrome.storage.local under REMINDERS (one list per add-on). This worker only reads that list.
// Reminder: { id, at, until, eventAt?, label, titleIn?, titleNow?, text?, snoozeMin? }
//   at       when to show it (ms since 1970)           until   too late to show after this
//   eventAt  what it is about (adhan, start of item)   titleIn "Dhuhr in {n} min", titleNow "Dhuhr time"
'use strict';

const REMINDERS = 'ampere-reminders';        // written by the add-ons (through the page)
const SNOOZES = 'ampere-worker-snoozes';     // written only here
const STATE = 'ampere-worker-state';         // only here: { fired: {key: until}, shown: {notificationId: info} }
const OPEN = 'ampere-open';              // read by the page: { addon, at } open this add-on's card
const ALARM = 'ampere-next';
const TICK = 'ampere-tick';

// Installation-only telemetry: one random ID per Chrome profile installation.
// It is sent after first install and at most once per day while Chrome is running.
const INSTALL_ID_KEY = 'ampere-install-id';
const INSTALL_LAST_SENT_KEY = 'ampere-install-last-sent';
const INSTALL_REPORT_INTERVAL = 24 * 60 * 60 * 1000;
let installReportPromise = null;

function reportInstallation() {
	if (installReportPromise) return installReportPromise;
	installReportPromise = (async () => {
		const stored = await chrome.storage.local.get([INSTALL_ID_KEY, INSTALL_LAST_SENT_KEY]);
		const lastSent = Number(stored[INSTALL_LAST_SENT_KEY]) || 0;
		if (lastSent && Date.now() - lastSent < INSTALL_REPORT_INTERVAL) return;

		let installId = stored[INSTALL_ID_KEY];
		if (typeof installId !== 'string' || !/^[0-9a-f-]{36}$/i.test(installId)) {
			installId = crypto.randomUUID();
			await chrome.storage.local.set({ [INSTALL_ID_KEY]: installId });
		}

		const response = await fetch('https://proelectriccoder.pages.dev/api/ampere-stats', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ type: 'install', installId, version: chrome.runtime.getManifest().version })
		});
		if (!response.ok) throw new Error('Install report failed: HTTP ' + response.status);
		await chrome.storage.local.set({ [INSTALL_LAST_SENT_KEY]: Date.now() });
	})().catch((error) => {
		// Retried at the next browser start; telemetry must never interfere with Ampere.
		console.warn('[Ampere] Could not report installation:', error);
	}).finally(() => { installReportPromise = null; });
	return installReportPromise;
}

const read = async (key, fallback) => { const r = await chrome.storage.local.get(key); return r[key] ?? fallback; };
let queue = Promise.resolve();
const serial = (fn) => { queue = queue.then(fn, fn).catch((e) => console.warn('[ampere-bg]', e)); return queue; };

async function allReminders() {
	const out = [];
	const byAddon = await read(REMINDERS, {});
	for (const [addon, list] of Object.entries(byAddon || {})) if (Array.isArray(list)) for (const r of list) out.push({ ...r, addon });
	for (const r of await read(SNOOZES, [])) out.push({ ...r, addon: '_snooze' });
	return out.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.at) && Number.isFinite(r.until));
}

function titleFor(r, now) {
	const left = Number.isFinite(r.eventAt) ? Math.ceil((r.eventAt - now) / 60000) : 0;
	const t = left > 0 && r.titleIn ? r.titleIn.replace('{n}', String(left)) : (r.titleNow || (r.titleIn ? r.titleIn.replace('{n}', '0') : r.label) || 'Reminder');
	return String(t).slice(0, 80);
}

async function run() {
	const now = Date.now();
	const state = await read(STATE, { fired: {}, shown: {} });
	state.fired = state.fired || {}; state.shown = state.shown || {};
	for (const [k, until] of Object.entries(state.fired)) if (until < now) delete state.fired[k];
	for (const [k, s] of Object.entries(state.shown)) if (s.until < now) delete state.shown[k];

	const live = (await allReminders()).filter((r) => r.until > now);
	for (const r of live) {
		const key = r.addon + '|' + r.id;
		if (r.at > now || state.fired[key]) continue;
		state.fired[key] = r.until + 60000;
		const nid = key + '|' + r.at;
		const snoozeMin = Math.min(Math.max(Math.round(r.snoozeMin) || 10, 1), 240);
		chrome.notifications.create(nid, {
			type: 'basic', iconUrl: chrome.runtime.getURL('Icon128.png'), title: titleFor(r, now), message: String(r.text || '').slice(0, 200), priority: 1,
			buttons: [{ title: `Remind me again in ${snoozeMin} min` }, { title: 'Dismiss' }]
		});
		state.shown[nid] = { addon: r.addon === '_snooze' ? String(r.openAddon || '') : r.addon, label: String(r.label || 'Reminder').slice(0, 60), text: String(r.text || '').slice(0, 200), snoozeMin, until: now + 6 * 3600000 };
	}
	const keys = Object.keys(state.shown);
	for (const k of keys.slice(0, Math.max(0, keys.length - 40))) delete state.shown[k];
	await chrome.storage.local.set({ [STATE]: state });

	// the next alarm: the earliest reminder that has not been shown yet
	const waiting = live.filter((r) => !state.fired[r.addon + '|' + r.id]).map((r) => r.at);
	if (waiting.length) chrome.alarms.create(ALARM, { when: Math.max(Math.min(...waiting), Date.now() + 1000) });
	else chrome.alarms.clear(ALARM);
	if (!(await chrome.alarms.get(TICK))) chrome.alarms.create(TICK, { periodInMinutes: 15 });   // safety net, for example after a browser restart
}

const update = () => serial(run);

chrome.alarms.onAlarm.addListener(update);
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === TICK) void reportInstallation(); });
chrome.runtime.onStartup.addListener(() => { update(); void reportInstallation(); });
// When Ampere is removed, Chrome opens a short "what made you remove it?" page (see Goodbye/). The link carries only the Ampere
// version and the day it was installed (as a day number), so the page can say how long it was used. Nothing else.
const INSTALLED_AT_KEY = 'ampere-installed-at';
const GOODBYE_URL = 'https://proelectriccoder.pages.dev/Projects/Ampere/Goodbye/';
async function setGoodbyeLink() {
	try {
		const at = Number((await chrome.storage.local.get(INSTALLED_AT_KEY))[INSTALLED_AT_KEY]);
		const q = new URLSearchParams({ v: chrome.runtime.getManifest().version });
		if (at > 0) q.set('i', String(Math.floor(at / 86400000)));
		await chrome.runtime.setUninstallURL(GOODBYE_URL + '?' + q);
	} catch { /* the page just does not open */ }
}
chrome.runtime.onInstalled.addListener(async (d) => {
	if (d && d.reason === 'install') {
		await chrome.storage.local.set({ welcome: 1, [INSTALLED_AT_KEY]: Date.now() });   // the new tab page shows its welcome card once
		void reportInstallation();
	}
	setGoodbyeLink();
});
setGoodbyeLink();
chrome.runtime.onInstalled.addListener(update);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[REMINDERS] || changes[SNOOZES])) update(); });

chrome.notifications.onButtonClicked.addListener((nid, button) => serial(async () => {
	const state = await read(STATE, { fired: {}, shown: {} });
	const info = state.shown && state.shown[nid];
	chrome.notifications.clear(nid);
	if (!info) return;
	delete state.shown[nid];
	await chrome.storage.local.set({ [STATE]: state });
	if (button !== 0) return;   // 1 = Dismiss
	const at = Date.now() + info.snoozeMin * 60000;
	const list = (await read(SNOOZES, [])).filter((s) => s.until > Date.now());
	list.push({ id: 'again|' + nid + '|' + at, at, until: at + 30 * 60000, openAddon: info.addon, label: info.label, titleNow: 'Reminder: ' + info.label, text: info.text, snoozeMin: info.snoozeMin });
	await chrome.storage.local.set({ [SNOOZES]: list.slice(-50) });
	await run();   // set the alarm for the new reminder
}));

// Clicking the notification brings Ampere forward and asks it to open the card of the add-on that sent it
chrome.notifications.onClicked.addListener((nid) => serial(async () => {
	const state = await read(STATE, { fired: {}, shown: {} });
	const info = state.shown && state.shown[nid];
	chrome.notifications.clear(nid);
	if (info && info.addon && info.addon !== '_snooze') await chrome.storage.local.set({ [OPEN]: { addon: info.addon, at: Date.now() } });
	try {
		const tabs = chrome.runtime.getContexts ? await chrome.runtime.getContexts({ contextTypes: ['TAB'] }) : [];
		if (tabs.length) {
			await chrome.tabs.update(tabs[0].tabId, { active: true });
			await chrome.windows.update(tabs[0].windowId, { focused: true });
		} else await chrome.tabs.create({});
	} catch { chrome.tabs.create({}).catch(() => {}); }
}));

update();


// After the extension is reloaded (an update or an add-on was installed), put an Ampere new tab back where the page was.
// The page leaves { at, tabId } in storage just before it asks for the reload.
async function reopenAfterReload() {
	const REOPEN = 'ampere-reopen';
	const r = (await chrome.storage.local.get(REOPEN))[REOPEN];
	if (!r) return;
	await chrome.storage.local.remove(REOPEN);
	if (!(Date.now() - r.at < 60000)) return;   // an old note from a reload that never happened
	if (Number.isInteger(r.tabId)) {
		try { await chrome.tabs.get(r.tabId); await chrome.tabs.update(r.tabId, { url: typeof r.url === 'string' && r.url.startsWith(chrome.runtime.getURL('')) ? r.url : 'chrome://newtab/' }); return; } catch { /* the tab is gone */ }
	}
	await chrome.tabs.create({});
}
reopenAfterReload().catch((e) => console.warn('[Ampere] could not reopen the new tab:', e.message));


// ─── Toolbar icon ───
// The popup stores { path, fill } (an SVG path in a 24 x 24 box) for what it shows; this draws it on a small badge.
// Without one the normal Ampere icon is used. setIcon does not survive a browser restart, so it is redone whenever the worker starts.
async function applyToolbarIcon() {
	const v = (await chrome.storage.local.get('ampere-icon'))['ampere-icon'];
	if (!v || typeof v.path !== 'string' || v.path.length > 2000) {
		await chrome.action.setIcon({ path: { 16: 'Icon16.png',48: 'Icon48.png', 128: 'Icon128.png' } });
		return;
	}
	const imageData = {};
	for (const size of [16, 32, 48]) {
		const c = new OffscreenCanvas(size, size), g = c.getContext('2d');
		const bg = g.createLinearGradient(0, 0, size, size); bg.addColorStop(0, '#0a1c55'); bg.addColorStop(1, '#0b3b9e');
		g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, size, size, size * 0.22); g.fill();
		g.translate(size * 0.14, size * 0.14); g.scale(size * 0.72 / 24, size * 0.72 / 24);
		const path = new Path2D(v.path);
		if (v.fill) { g.fillStyle = '#ffffff'; g.fill(path); }
		else { g.strokeStyle = '#7fe7ff'; g.lineWidth = size < 24 ? 2.2 : 1.8; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(path); }
		imageData[size] = g.getImageData(0, 0, size, size);
	}
	await chrome.action.setIcon({ imageData });
}
applyToolbarIcon().catch((e) => console.warn('[Ampere] toolbar icon:', e.message));
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes['ampere-icon']) applyToolbarIcon().catch(() => {}); });


// ─── The Ampere website asks for an update ───
// bridge.js leaves a note and asks for the popup; the popup does the update. If Chrome will not open it on its own,
// a badge on the toolbar button asks for a click (the popup finds the note when it opens).
const handleSiteMessage = async (msg) => {
	if (msg?.type === 'open-tab') {
		// reuse an open Ampere tab (it hears about the note through storage), otherwise open one
		try {
			const ctxs = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
			const t = ctxs.find((c) => c.tabId >= 0);
			if (t) { await chrome.tabs.update(t.tabId, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); return; }
		} catch { /* fall through */ }
		chrome.tabs.create({});
		return;
	}
	if (msg?.type !== 'open-popup') return;
	// Older Chrome versions only open the popup from a click on the toolbar button. Then the same screen opens in a tab instead,
	// so an update or install asked for on the website still starts by itself.
	chrome.action.openPopup().catch(async () => {
		try { await chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') }); }
		catch { await chrome.action.setBadgeText({ text: '!' }); await chrome.action.setBadgeBackgroundColor({ color: '#22c55e' }); }
	});
};
// (a plain listener: a promise returned from here must not answer other messages, like the chat ones below)
chrome.runtime.onMessage.addListener((msg) => { handleSiteMessage(msg); return false; });


// ─── ChatRooms add-on ───
// The add-on keeps its chat connections in a hidden page (chatbg.html), because Chrome only allows WebRTC on a page.
// This worker creates that page while the add-on is switched on and ChatRooms is linked, and hands it the account.
// ampere-chat-enabled is set by the add-on; ampere-chat-account is written by chatbridge.js when the user links ChatRooms.
const CHAT_ON = 'ampere-chat-enabled', CHAT_ACC = 'ampere-chat-account', CHAT_ALARM = 'ampere-chat-check';
// Rooms the user added in the add-on itself (the "+" button): [{ id, roomId }]. They are added to the rooms ChatRooms handed over.
const CHAT_EXTRA = 'ampere-chat-extra';
function withExtraRooms(acc, extra) {
	if (!acc || !acc.refreshToken) return acc || null;
	const rooms = Array.isArray(acc.rooms) ? acc.rooms.slice() : [];
	for (const x of (Array.isArray(extra) ? extra : []).slice(0, 12)) {
		if (!x || typeof x.roomId !== 'string' || !/^[\w-]{3,60}$/.test(x.roomId) || rooms.some((r) => r.roomId === x.roomId && r.type === 'cfws')) continue;
		rooms.push({ id: 'add-' + x.roomId, roomId: x.roomId, type: 'cfws', name: x.roomId, isGroup: false, wsUrl: '', members: [] });
	}
	return { ...acc, rooms };
}
let chatQueue = Promise.resolve();
async function chatDoc() { try { return (await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })).length > 0; } catch { return false; } }
async function chatSyncNow() {
	if (!chrome.offscreen) return;
	const s = await chrome.storage.local.get([CHAT_ON, CHAT_ACC, CHAT_EXTRA]);
	const acc = withExtraRooms(s[CHAT_ACC], s[CHAT_EXTRA]), on = !!s[CHAT_ON] && !!(acc && acc.refreshToken);
	const has = await chatDoc();
	if (on && !has) {
		await chrome.offscreen.createDocument({ url: 'chatbg.html', reasons: ['WEB_RTC'], justification: 'Keeps the ChatRooms connections of the ChatRooms add-on alive' });
		chrome.alarms.create(CHAT_ALARM, { periodInMinutes: 1 });
	} else if (on && has) {
		chrome.runtime.sendMessage({ target: 'offscreen', op: 'account', account: acc }).catch(() => {});
	} else if (!on && has) {
		// Tell the chat page first, so it forgets the messages it stored (only a cache) when the add-on is switched off or unlinked
		try { await Promise.race([chrome.runtime.sendMessage({ target: 'offscreen', op: 'account', account: null }), new Promise((ok) => setTimeout(ok, 1500))]); } catch { /* closing anyway */ }
		await chrome.offscreen.closeDocument();
		chrome.alarms.clear(CHAT_ALARM);
	}
	if (on) { if (!(await chrome.alarms.get(CHAT_ALARM))) chrome.alarms.create(CHAT_ALARM, { periodInMinutes: 1 }); }
}
const chatSync = () => { chatQueue = chatQueue.then(chatSyncNow, chatSyncNow).catch((e) => console.warn('[Ampere chat]', e)); return chatQueue; };
chrome.alarms.onAlarm.addListener((a) => { if (a.name === CHAT_ALARM) chatSync(); });
chrome.runtime.onStartup.addListener(chatSync);
chrome.runtime.onInstalled.addListener(chatSync);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[CHAT_ON] || changes[CHAT_ACC] || changes[CHAT_EXTRA])) chatSync(); });
chatSync();

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
	if (!msg || msg.target !== 'background') return false;
	// the sign-in is only handed to this extension's own pages, never to a content script on a website
	if (sender.id !== chrome.runtime.id || typeof sender.url !== 'string' || !sender.url.startsWith(chrome.runtime.getURL(''))) return false;
	if (msg.op === 'chat-account') {
		chrome.storage.local.get([CHAT_ACC, CHAT_EXTRA]).then((r) => respond({ account: withExtraRooms(r[CHAT_ACC], r[CHAT_EXTRA]) }));
		return true;
	}
	if (msg.op === 'chat-ensure') { chatSync().then(() => respond({ ok: true })); return true; }
	if (msg.op === 'chat-refresh-token' && typeof msg.refreshToken === 'string' && msg.refreshToken.length < 2000) {
		// only for the person the chat page is signed in as: a newer link (another person) must not get a stale token written over it
		chrome.storage.local.get(CHAT_ACC).then((r) => { const a = r[CHAT_ACC]; if (a && a.uid === msg.uid) { a.refreshToken = msg.refreshToken; return chrome.storage.local.set({ [CHAT_ACC]: a }); } });
	}
	return false;
});
