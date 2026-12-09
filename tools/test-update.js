#!/usr/bin/env node
// Tries a real self-update of the Ampere extension in a browser, without touching any real folder.
//
//   node tools/test-update.js                 installed version = last commit (HEAD), new version = your working files
//   node tools/test-update.js --from e7e53b3  installed version = any older commit or tag
//
// How: the files of the old version are put into a private browser folder (OPFS) and also served as the new tab page.
// The new tab page then runs its own auto-update against the files in your working copy (the web address of the
// site is pointed at them), and the test checks that every file ended up identical to the working copy.
//
//   npm i playwright && npx playwright install chromium   (once)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const AMPERE = path.join(ROOT, 'Projects', 'Ampere');
const REL = 'Projects/Ampere';
const FROM = (process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : 'HEAD');
const git = (args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };

(async () => {
	// 1. the installed (old) version
	const oldLog = JSON.parse(git(['show', `${FROM}:${REL}/Changelog.json`]).toString());
	const oldFiles = {};
	for (const n of oldLog.files) oldFiles[n] = git(['show', `${FROM}:${REL}/${n}`]);
	for (const n of Object.keys(oldLog.sources || {})) oldFiles[n] = fs.readFileSync(path.join(ROOT, 'ElectronCSS', n));
	oldFiles['Updates.json'] = Buffer.from(JSON.stringify({ autoUpdate: true, log: [], notify: null }));
	const oldVersion = JSON.parse(oldFiles['manifest.json']).version;

	// 2. the new version (working copy)
	const newLog = JSON.parse(fs.readFileSync(path.join(AMPERE, 'Changelog.json'), 'utf8'));
	const newVersion = JSON.parse(fs.readFileSync(path.join(AMPERE, 'manifest.json'), 'utf8')).version;
	const newNames = [...newLog.files, ...Object.keys(newLog.sources || {})];
	console.log(`Installed ${oldVersion} (${FROM}) -> working copy ${newVersion}: ${newNames.length} files`);
	if (oldVersion === newVersion) { console.log('Same version, so the page would not update. Bump the version in manifest.json first.'); process.exit(2); }

	// 3. serve the old page
	const pageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ampere-old-'));
	for (const [n, b] of Object.entries(oldFiles)) fs.writeFileSync(path.join(pageDir, n), b);
	const server = http.createServer((q, r) => {
		let f = path.join(pageDir, decodeURIComponent(q.url.split('?')[0]));
		if (f.endsWith(path.sep)) f += 'NewTab.html';
		fs.readFile(f, (e, b) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(b); });
	});
	await new Promise((ok) => server.listen(0, ok));
	const pageUrl = `http://localhost:${server.address().port}/NewTab.html`;

	const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
	const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
	page.on('pageerror', (e) => console.log('page error:', e.message));
	// the site address serves the working copy
	await page.route('https://proelectriccoder.pages.dev/**', async (route) => {
		const u = new URL(route.request().url());
		const local = u.pathname.startsWith('/' + REL + '/') ? path.join(AMPERE, u.pathname.slice(REL.length + 2)) : path.join(ROOT, u.pathname);
		if (!local.startsWith(ROOT) || !fs.existsSync(local) || fs.statSync(local).isDirectory()) return route.fulfill({ status: 404, body: '' });
		await new Promise((ok) => setTimeout(ok, 150));   // a little delay so the progress card can be seen
		route.fulfill({ body: fs.readFileSync(local), contentType: MIME[path.extname(local)] || 'application/octet-stream' });
	});
	await page.addInitScript((v) => { window.chrome = { runtime: { id: "test-extension", getURL: (p) => p, sendMessage() {}, onMessage: { addListener() {} }, reload() { window.__reloaded = true; }, getManifest: () => ({ version: v }) } }; }, oldVersion);

	// 4. first load only to get a database to put the folder in; then put the old files in a private folder and link it
	await page.goto(pageUrl);
	await page.waitForTimeout(800);
	await page.evaluate(async (files) => {
		const root = await navigator.storage.getDirectory();
		for await (const k of root.keys()) await root.removeEntry(k, { recursive: true });
		for (const [name, b64] of Object.entries(files)) {
			const fh = await root.getFileHandle(name, { create: true });
			const w = await fh.createWritable(); await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); await w.close();
		}
		await new Promise((ok, no) => {
			const open = indexedDB.open('NewTabExtDB', 1);
			open.onupgradeneeded = () => open.result.createObjectStore('handles');
			open.onsuccess = () => { const tx = open.result.transaction('handles', 'readwrite'); tx.objectStore('handles').put(root, 'extFolder'); tx.oncomplete = ok; tx.onerror = no; };
		});
	}, Object.fromEntries(Object.entries(oldFiles).map(([n, b]) => [n, b.toString('base64')])));

	// 5. open it again: it should find the new version and update itself
	let sawCard = false;
	const watcher = setInterval(async () => { try { if (await page.$('.update-progress')) sawCard = true; } catch { /* page is reloading */ } }, 100);
	await page.reload();
	try { await page.waitForFunction(() => window.__reloaded === true, null, { timeout: 30000 }); } catch { fail('the page never finished updating (no reload was requested)'); }
	clearInterval(watcher);

	// 6. what is in the folder now?
	const inFolder = await page.evaluate(async (names) => {
		const root = await navigator.storage.getDirectory();
		const out = {};
		for (const n of names) {
			try { const f = await (await root.getFileHandle(n)).getFile(); const buf = new Uint8Array(await f.arrayBuffer()); out[n] = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { out[n] = null; }
		}
		const left = []; for await (const k of root.keys()) left.push(k);
		return { hashes: out, left };
	}, newNames);
	let ok = 0;
	for (const n of newNames) {
		const want = sha(fs.readFileSync(n in (newLog.sources || {}) ? path.join(ROOT, 'ElectronCSS', n) : path.join(AMPERE, n)));
		if (inFolder.hashes[n] === want) ok++; else fail(`${n}: ${inFolder.hashes[n] === null ? 'missing from the folder' : 'differs from the working copy'}`);
	}
	console.log(`${ok} of ${newNames.length} files match the working copy`);
	const stray = inFolder.left.filter((n) => /^new-version\.json$/.test(n));
	if (stray.length) fail('a staging file was left behind: ' + stray.join(', '));
	console.log(sawCard ? 'The "Updating…" card appeared.' : 'The "Updating…" card did not appear (expected only if the installed version is older than 1.11.15).');
	await browser.close();
	server.close();
	fs.rmSync(pageDir, { recursive: true, force: true });
	console.log(process.exitCode ? 'TEST FAILED' : 'TEST PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
