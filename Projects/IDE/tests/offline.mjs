// Offline test for DeepBlue IDE: after one online visit the service worker lets the editor reopen with no network.
//   cd Projects/IDE/build && npm install && npx playwright install chromium && node ../tests/offline.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
	let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
	if (p.endsWith('/')) p += 'index.html';
	const f = path.join(root, p);
	if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
	res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
	fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS  ' : 'FAIL  ') + msg); if (!cond) failed++; };

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());   // outside hosts are never needed
await page.goto(`${base}/Projects/IDE/`, { waitUntil: 'load' });
await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true), null, { timeout: 15000 }).catch(() => {});
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload({ waitUntil: 'load' });               // now controlled by the worker, so everything the editor loads is cached
await page.waitForTimeout(1500);
ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'the service worker controls the IDE page');

await context.setOffline(true);
const again = await context.newPage();
await again.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
const errors = [];
again.on('pageerror', e => errors.push(e.message));
await again.goto(`${base}/Projects/IDE/`, { waitUntil: 'load' });
ok((await again.title()).length > 0 && await again.locator('#dialog-overlay').count() === 1, 'the IDE page opens with the network off');
await again.waitForTimeout(1500);
ok(await again.evaluate(() => !!document.querySelector('#editor-tabs') && !!document.querySelector('#dialog-modal')), 'the editor interface is rendered offline');
ok(errors.length === 0, 'no script errors while offline' + (errors.length ? ': ' + errors[0] : ''));

// the dialog is keyboard friendly: focus lands inside, Tab stays inside, Escape closes
const dlg = await again.evaluate(async () => {
	const { customConfirm } = await import('/Projects/IDE/js/dialogs.js');
	const p = customConfirm('Delete <b>x</b>?<img src=x onerror="window.__xss=1">');
	await new Promise(r => setTimeout(r, 100));
	const inside = () => !!document.activeElement?.closest('#dialog-modal');
	const startedInside = inside();
	for (let i = 0; i < 5; i++) document.getElementById('dialog-overlay').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
	const html = document.getElementById('dialog-msg').innerHTML;
	document.getElementById('dialog-overlay').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	return { startedInside, result: await p, html, xss: !!window.__xss };
});
ok(dlg.startedInside, 'a dialog moves focus inside itself');
ok(dlg.result === false, 'Escape cancels a confirm dialog');
ok(dlg.html.includes('<b>x</b>') && !dlg.html.includes('<img') && !dlg.xss, 'dialog text keeps <b> but escapes injected markup');

await browser.close();
server.close();
console.log(failed ? `${failed} check(s) failed` : 'All offline checks passed');
process.exit(failed ? 1 : 0);
