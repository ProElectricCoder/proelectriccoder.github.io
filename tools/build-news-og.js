#!/usr/bin/env node
// Makes a preview picture (1200 x 630 JPEG) for every news post that has no "image" of its own:
//   Projects/Ampere/news/og/<id>.jpg
// The news page generator uses it as the link preview picture when it exists.
//
//   npm i playwright && npx playwright install chromium   (once)
//   node tools/build-news-og.js          makes the missing pictures
//   node tools/build-news-og.js --all    makes every picture again (after changing the design below)
//   node tools/build-news.js             then rebuilds the pages so they point at the new pictures
//
// WhatsApp only shows a preview picture when the file is small, so each picture is kept under 300 KB.
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const AMPERE = path.join(ROOT, 'Projects', 'Ampere');
const OUT = path.join(AMPERE, 'news', 'og');
const LIMIT = 300 * 1024;
const ALL = process.argv.includes('--all');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

function card(p) {
	const size = p.title.length > 80 ? 52 : p.title.length > 55 ? 60 : 68;
	return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; background: #02030a; }
body { position: relative; color: #fff; font-family: 'Inter Display', 'Inter', 'Segoe UI', system-ui, sans-serif;
	background: radial-gradient(640px 460px at 88% 10%, rgba(61,110,255,0.38) 0%, transparent 70%), radial-gradient(520px 360px at 6% 110%, rgba(0,255,255,0.14) 0%, transparent 70%), #02030a; }
.grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px); background-size: 48px 48px; }
.top { position: absolute; left: 76px; right: 76px; top: 64px; display: flex; align-items: center; gap: 16px; font-family: 'DejaVu Sans Mono', monospace; font-size: 20px; letter-spacing: 0.14em; text-transform: uppercase; color: #6f93ff; }
.top img { width: 40px; height: auto; }
.chip { margin-left: 8px; padding: 6px 16px; border-radius: 999px; border: 1px solid rgba(100,180,255,0.45); color: #8cc8ff; letter-spacing: 0.06em; text-transform: none; font-size: 20px; }
h1 { position: absolute; left: 76px; right: 96px; top: 170px; font-size: ${size}px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.12;
	background: linear-gradient(135deg, #fff 45%, #9db4ff); -webkit-background-clip: text; background-clip: text; color: transparent; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.bottom { position: absolute; left: 76px; right: 76px; bottom: 56px; display: flex; justify-content: space-between; font-family: 'DejaVu Sans Mono', monospace; font-size: 20px; color: rgba(255,255,255,0.5); letter-spacing: 0.04em; }
.bottom b { color: #6f93ff; font-weight: normal; }
</style></head><body><div class="grid"></div>
<div class="top"><img src="${pathToFileURL(path.join(AMPERE, 'ProElectricCoder-logo-website-2.svg')).href}" alt=""><span>Ampere News</span><span class="chip">${esc(p.project || 'Ampere')}</span></div>
<h1>${esc(p.title)}</h1>
<div class="bottom"><span>${esc(fmtDate(p.date))}</span><span><b>ProElectricCoder</b> / Ampere</span></div></body></html>`;
}

(async () => {
	const news = JSON.parse(fs.readFileSync(path.join(AMPERE, 'News.json'), 'utf8'));
	const todo = (news.posts || []).filter((p) => p && /^[a-z0-9][a-z0-9-]{0,63}$/.test(p.id) && p.title && !p.image && (ALL || !fs.existsSync(path.join(OUT, p.id + '.jpg'))));
	if (!todo.length) return console.log('Every post without a picture already has a preview image.');
	fs.mkdirSync(OUT, { recursive: true });
	const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
	const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
	for (const p of todo) {
		const tmp = path.join(OUT, '.tmp-card.html');
		fs.writeFileSync(tmp, card(p));
		await page.goto(pathToFileURL(tmp).href);
		await page.evaluate(() => document.fonts.ready);
		let buffer, quality = 90;
		for (; quality >= 50; quality -= 8) {
			buffer = await page.screenshot({ type: 'jpeg', quality, clip: { x: 0, y: 0, width: 1200, height: 630 } });
			if (buffer.length <= LIMIT) break;
		}
		fs.rmSync(tmp, { force: true });
		if (buffer.length > LIMIT) throw new Error(`${p.id}: picture is ${Math.round(buffer.length / 1024)} KB, over the limit`);
		fs.writeFileSync(path.join(OUT, p.id + '.jpg'), buffer);
		console.log(`${p.id}.jpg  ${Math.round(buffer.length / 1024)} KB`);
	}
	await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
