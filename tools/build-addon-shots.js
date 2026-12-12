#!/usr/bin/env node
// Takes the screenshot of every add-on for the add-ons page:
//   Projects/Ampere/add-ons/shots/<id>.jpg
//
//   npm i playwright && npx playwright install chromium   (once)
//   node tools/build-addon-shots.js            makes the missing pictures
//   node tools/build-addon-shots.js --all      makes every picture again
//   node tools/build-addons-page.js            then rebuilds the page so it shows them
//
// The add-on runs in the real new tab page, with the internet faked (fixed prayer times and so on)
// and the clock set to a fixed day, so the pictures do not depend on when you run this.
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const AMPERE = path.join(ROOT, 'Projects', 'Ampere');
const OUT = path.join(AMPERE, 'add-ons', 'shots');
const ALL = process.argv.includes('--all');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };

// What to put in an add-on before taking its picture (saved the way the add-on saves it)
const SEED = {
	prayer: { city: { name: 'Makkah', label: 'Makkah, Saudi Arabia', lat: 21.4225, lon: 39.8262, tz: 'Asia/Riyadh' } },
	planner: { view: 'day', items: [
		{ id: 's1', date: '2026-12-08', time: '08:30', endTime: '09:15', text: 'Team standup', repeat: 'daily', color: 'blue' },
		{ id: 's2', date: '2026-12-08', time: '10:00', endTime: '11:30', text: 'Design review', repeat: 'none', color: 'green' },
		{ id: 's3', date: '2026-12-08', time: '10:30', endTime: '11:00', text: 'Call the bank', repeat: 'none', color: 'orange' },
		{ id: 's4', date: '2026-12-08', time: '14:00', endTime: '16:00', text: 'Write the report', repeat: 'none', color: 'purple' },
		{ id: 's5', date: '2026-12-08', time: '', text: 'Buy milk', repeat: 'none', order: 1 }
	] }
};

// The ChatRooms add-on only works inside the installed extension, so its picture is taken with a stand-in for the part of Chrome it talks to
const CHAT_DEMO = () => {
	const t = Date.parse('2026-12-08T09:20:00Z');
	const rooms = [
		{ id: 'demo-room-aaa111', name: 'Study group', isGroup: true, status: 'connected', unread: 2, last: { from: 'Maya', text: 'Can we move it to 6?', at: t } },
		{ id: 'demo-room-bbb222', name: 'Weekend plans', isGroup: true, status: 'connected', unread: 0, last: { from: 'Sam', text: 'Booked the table for four', at: t - 3600e3 } },
		{ id: 'demo-room-ccc333', name: 'Jordan', isGroup: false, status: 'offline', unread: 0, last: { from: 'Jordan', text: 'Thanks, talk tomorrow!', at: t - 86400e3 } }
	];
	const msgs = [
		{ id: 'm1000001', from: 'Maya', text: 'Did anyone finish the problem set?', mine: false, at: t - 600e3 },
		{ id: 'm1000002', from: 'Alex', text: 'Almost, stuck on question 4', mine: true, at: t - 540e3 },
		{ id: 'm1000003', from: 'Sam', text: 'I can share my notes after class', mine: false, at: t - 400e3 },
		{ id: 'm1000004', from: 'Maya', text: 'Can we move it to 6?', mine: false, at: t }
	];
	const store = { 'ampere-chat-account': { refreshToken: 'demo', name: 'Alex' }, 'ampere-chat-enabled': true };
	window.chrome = {
		runtime: { id: 'demo', sendMessage: async (m) => (m.op === 'state' ? { signedIn: true, rooms } : m.op === 'history' ? { msgs, status: 'connected', enc: false } : { ok: true }), onMessage: { addListener() {}, removeListener() {} }, getManifest: () => ({ version: '1.19.0' }), getURL: (p) => '/' + p },
		storage: { local: { get: async (k) => (typeof k === 'string' ? { [k]: store[k] } : Object.fromEntries([].concat(k).map((x) => [x, store[x]]))), set: async () => {}, remove: async () => {} }, onChanged: { addListener() {} } }
	};
};

function mocks(page) {
	const calendar = (url) => {
		const m = /calendar\/(\d+)\/(\d+)/.exec(url);
		const data = [];
		for (let d = 1; d <= 31; d++) data.push({ timings: { Fajr: '05:12', Sunrise: '06:32', Dhuhr: '12:07', Asr: '15:09', Maghrib: '17:42', Isha: '19:12' }, date: { gregorian: { date: `${String(d).padStart(2, '0')}-${String(m ? m[2] : 12).padStart(2, '0')}-${m ? m[1] : 2026}` }, hijri: { day: '27', month: { en: 'Jumada al-Awwal' }, year: '1448' } }, meta: { timezone: 'Asia/Riyadh' } });
		return { data };
	};
	return page.route(/^https?:\/\/(?!localhost)/, (route) => {
		const url = route.request().url();
		if (url.includes('api.aladhan.com') && url.includes('/calendar/')) return route.fulfill({ json: calendar(url) });
		return route.abort();
	});
}

(async () => {
	const catalog = JSON.parse(fs.readFileSync(path.join(AMPERE, 'addons', 'addons.json'), 'utf8'));
	const todo = catalog.addons.filter((a) => ALL || !fs.existsSync(path.join(OUT, a.id + '.jpg')));
	if (!todo.length) return console.log('Every add-on already has a picture.');
	fs.mkdirSync(OUT, { recursive: true });
	const server = http.createServer((q, r) => {
		let f = path.join(AMPERE, decodeURIComponent(q.url.split('?')[0]));
		if (f.endsWith(path.sep)) f += 'NewTab.html';
		fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
	});
	await new Promise((ok) => server.listen(0, ok));
	const base = `http://localhost:${server.address().port}/NewTab.html`;
	const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
	for (const a of todo) {
		const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 }, deviceScaleFactor: 2, timezoneId: 'UTC', colorScheme: 'dark' });
		const page = await ctx.newPage();
		await mocks(page);
		page.on('pageerror', (e) => console.log(`${a.id}: page error: ${e.message}`));
		page.on('console', (m) => { if (m.text().includes('add-on failed')) console.log(`${a.id}: ${m.text()}`); });
		const seed = SEED[a.id] || {};
		await page.addInitScript(({ a, seed }) => {
			localStorage.setItem('addonsInstalled', JSON.stringify({ [a.id]: { name: a.name, version: a.version, file: a.file, permissions: a.permissions, hosts: a.hosts } }));
			for (const [k, v] of Object.entries(seed)) localStorage.setItem(`addon.${a.id}.${k}`, JSON.stringify(v));
			localStorage.setItem('addon.' + a.id + '.notifyPage', 'false');
		}, { a, seed });
		if (a.id === 'chatrooms') await page.addInitScript(CHAT_DEMO);
		await page.clock.install({ time: new Date('2026-12-08T09:30:00Z') });
		await page.goto(base);
		await page.waitForTimeout(1200);
		let target = null;
		const buttons = await page.$$('.top-left-btns .news-btn');
		for (const b of buttons) {
			if (['News', 'Weather'].includes(await b.getAttribute('title')) || !(await b.isVisible())) continue;   // only the add-on's own button
			await b.click();
			await page.waitForTimeout(700);
			const open = await page.$('[id^="addonPanel_"]:not([hidden])');
			if (open) { target = open; break; }
		}
		if (target && a.id === 'chatrooms') { await page.click('.cr-item'); await page.waitForTimeout(500); target = await page.$('[id^="addonPanel_"]:not([hidden])'); }
		if (!target) {                                // no card of its own (for example a theme pack): show its place in Settings
			await page.click('#settingsBtn');
			await page.waitForTimeout(500);
			target = await page.$('.addon-settings');
		}
		if (!target) { console.log(`${a.id}: nothing to photograph`); await ctx.close(); continue; }
		// Every picture has the same 16:10 shape, so the cards line up: a window of the real page around the add-on, sharp at 2x
		const box = await target.boundingBox();
		const vw = 1500, vh = 1000;
		let ch = Math.min(vh, Math.max(300, box.height + 80)), cw = ch * 1.6;
		if (cw < box.width + 80) { cw = Math.min(vw, box.width + 80); ch = cw / 1.6; }
		const cx = Math.min(Math.max(box.x + box.width / 2 - cw / 2, 0), vw - cw), cy = Math.min(Math.max(box.y + box.height / 2 - ch / 2, 0), vh - ch);
		await page.screenshot({ path: path.join(OUT, a.id + '.jpg'), type: 'jpeg', quality: 90, clip: { x: cx, y: cy, width: cw, height: ch } });
		console.log(`${a.id}.jpg  ${Math.round(fs.statSync(path.join(OUT, a.id + '.jpg')).size / 1024)} KB`);
		await ctx.close();
	}
	await browser.close();
	server.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
