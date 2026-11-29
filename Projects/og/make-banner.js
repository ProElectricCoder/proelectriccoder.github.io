#!/usr/bin/env node
// Renders youtube-banner.html to youtube-banner.jpg (2560 x 1440, the size YouTube recommends; it needs at least
// 2048 x 1152 and at most 6 MB).   cd Projects/og && node make-banner.js
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

(async () => {
	const browser = await chromium.launch();
	const page = await (await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 })).newPage();
	await page.goto(pathToFileURL(path.join(__dirname, 'youtube-banner.html')).href);
	await page.evaluate(() => document.fonts.ready);
	const out = path.join(__dirname, 'youtube-banner.jpg');
	const buf = await page.screenshot({ type: 'jpeg', quality: 92, clip: { x: 0, y: 0, width: 2560, height: 1440 } });
	if (buf.length > 6 * 1024 * 1024) throw new Error('banner is over 6 MB');
	fs.writeFileSync(out, buf);
	console.log(`${path.basename(out)}  2560x1440  ${Math.round(buf.length / 1024)} KB`);
	await browser.close();
})();
