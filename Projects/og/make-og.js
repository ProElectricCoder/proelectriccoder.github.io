#!/usr/bin/env node
// Makes the Open Graph pictures (1200 x 630 JPEG) for ChatRooms, SEP Encryptor, Getaway, the P2P Chat Engine, ElectronCSS and DeepBlue IDE.
//
//   cd Projects/og && node make-og.js
//
// Needs Playwright with Chromium installed (npm i playwright). Edit the .html file of a project to change its design,
// then run this again. (The Ampere picture has its own copy of this script in Projects/NewTab/og.)
// WhatsApp only shows a link preview picture when the file is small (about 300 KB or less), so each picture is saved as a
// JPEG and the script lowers the quality step by step until the file is under the limit.
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const LIMIT = 300 * 1024;   // bytes

// source file  ->  where the picture goes (relative to Projects/)
const JOBS = [
	['chatrooms.html', 'Chat/Preview.jpg'],
	['sep.html',       'SEP/Preview.jpg'],
	['getaway.html',   'Games/Cards/Preview.jpg'],
	['engine.html',    'Chat/EnginePreview.jpg'],
	['electroncss.html', '../ElectronCSS/Preview.jpg'],
	['ide.html',       'IDE/Preview.jpg'],
];

(async () => {
	const browser = await chromium.launch();
	const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
	for (const [src, dest] of JOBS) {
		await page.goto(pathToFileURL(path.join(__dirname, src)).href);
		await page.evaluate(() => document.fonts.ready);
		let buffer = null, quality = 92;
		for (; quality >= 50; quality -= 4) {
			buffer = await page.screenshot({ type: 'jpeg', quality, clip: { x: 0, y: 0, width: 1200, height: 630 } });
			if (buffer.length <= LIMIT) break;
		}
		if (buffer.length > LIMIT) throw new Error(`${src}: even at quality ${quality} the picture is ${Math.round(buffer.length / 1024)} KB, over the ${LIMIT / 1024} KB limit. Simplify the design.`);
		const out = path.join(__dirname, '..', dest);
		fs.writeFileSync(out, buffer);
		console.log(`Saved ${out} (${Math.round(buffer.length / 1024)} KB, JPEG quality ${quality})`);
	}
	await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
