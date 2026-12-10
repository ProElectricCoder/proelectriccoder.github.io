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
chrome.runtime.onStartup.addListener(update);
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
		try { await chrome.tabs.get(r.tabId); await chrome.tabs.update(r.tabId, { url: 'chrome://newtab/' }); return; } catch { /* the tab is gone */ }
	}
	await chrome.tabs.create({});
}
reopenAfterReload().catch((e) => console.warn('[Ampere] could not reopen the new tab:', e.message));
