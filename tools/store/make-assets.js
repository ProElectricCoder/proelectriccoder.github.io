#!/usr/bin/env node
// Makes store screenshots (1280 x 800) and promo tiles (440 x 280, 1400 x 560) from the real Chrome store build, with sample weather and no network.
//   node tools/build-store.js chrome && node tools/store/make-assets.js
// Needs Playwright with Chromium (CHROMIUM_PATH can point at the browser). Output: store-out/assets/
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const EXT = path.resolve(__dirname, '..', '..', 'store-out', 'chrome'), OUT = path.resolve(__dirname, '..', '..', 'store-out', 'assets');
if (!fs.existsSync(EXT)) { console.error('Run "node tools/build-store.js chrome" first.'); process.exit(1); }
const FORECAST = { current: { time: '2026-12-20T12:00', temperature_2m: 24, apparent_temperature: 23, relative_humidity_2m: 38, wind_speed_10m: 11, weather_code: 1, is_day: 1 },
	hourly: { time: Array.from({ length: 8 }, (_, i) => `2026-12-20T${String(12 + i).padStart(2, '0')}:00`), temperature_2m: [24, 25, 25, 24, 22, 20, 19, 18], weather_code: [1, 1, 2, 2, 1, 0, 0, 0] },
	daily: { time: ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'], weather_code: [1, 2, 3, 1, 0, 0, 2], temperature_2m_max: [25, 26, 24, 25, 27, 27, 25], temperature_2m_min: [15, 16, 15, 14, 16, 17, 15], sunrise: Array(7).fill('2026-12-20T06:30'), sunset: Array(7).fill('2026-12-20T17:30') } };
(async () => {
	fs.mkdirSync(OUT, { recursive: true });
	const ctx = await chromium.launchPersistentContext(path.join(OUT, '.profile'), { executablePath: process.env.CHROMIUM_PATH || undefined, channel: process.env.CHROMIUM_PATH ? undefined : 'chromium', headless: true,   // channel 'chromium' is the full browser, which loads extensions in headless mode (the default headless shell does not)
		 deviceScaleFactor: 1, viewport: { width: 1280, height: 800 },
		args: ['--headless=new', '--no-sandbox', '--disable-extensions-except=' + EXT, '--load-extension=' + EXT] });
	const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker'); const id = new URL(sw.url()).host;
	await ctx.route(/^https?:/, (r) => /open-meteo\.com\/v1\/forecast/.test(r.request().url()) ? r.fulfill({ json: FORECAST, headers: { 'access-control-allow-origin': '*' } }) : r.abort());
	const page = await ctx.newPage();
	await page.goto(`chrome-extension://${id}/NewTab.html`);
	await page.evaluate(() => { localStorage.setItem('weatherEnabled', '1'); localStorage.setItem('weatherCity', JSON.stringify({ name: 'Riyadh', label: 'Riyadh', lat: 24.7, lon: 46.7 })); });
	await page.reload(); await page.waitForTimeout(2500);
	await page.evaluate(() => { const w = document.getElementById('welcome'); if (w) w.hidden = true; });   // the first-run card
	await page.screenshot({ path: path.join(OUT, 'screenshot-1-newtab.png') });
	await page.evaluate(() => document.getElementById('weatherBtn').click()); await page.waitForTimeout(600);
	await page.screenshot({ path: path.join(OUT, 'screenshot-2-weather.png') });
	await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('weatherCard').hidden = true);
	{ await page.evaluate(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(600); await page.screenshot({ path: path.join(OUT, 'screenshot-3-settings.png') }); }
	// The add-ons list, with two switched on
	await page.evaluate(() => { const a = (id, name, file, version, permissions) => ({ [id]: { name, version, file, permissions, hosts: [] } }); localStorage.setItem('addonsInstalled', JSON.stringify({ ...a('productivity', 'Notes, To-do & Focus', 'Productivity.js', '1.0', []), ...a('planner', 'Planner', 'Planner.js', '1.6', ['notifications', 'background']) })); });
	await page.reload(); await page.waitForTimeout(2000);
	await page.evaluate(() => { document.getElementById('welcome').hidden = true; document.getElementById('settingsBtn').click(); }); await page.waitForTimeout(1200);
	await page.evaluate(() => document.getElementById('addonsBox').scrollIntoView({ block: 'start' })); await page.waitForTimeout(400);
	await page.screenshot({ path: path.join(OUT, 'screenshot-4-addons.png') });
	await page.evaluate(() => localStorage.removeItem('addonsInstalled'));
	// Opera wants 612 x 408 (3:2). The page is laid out at 1224 x 816 and the picture is then shrunk to half size, so these show the same layout as the big screenshots
	const shrink = async (file, w = 612, h = 408) => {
		const img = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64'), tmp = await ctx.newPage();
		await tmp.setViewportSize({ width: w, height: h });
		await tmp.setContent(`<body style="margin:0"><img src="${img}" style="display:block;width:${w}px;height:${h}px">`); await tmp.waitForTimeout(300);
		await tmp.screenshot({ path: file }); await tmp.close();
	};
	await page.goto(`chrome-extension://${id}/NewTab.html`); await page.waitForTimeout(1500);
	await page.evaluate(() => { const w = document.getElementById('welcome'); if (w) w.hidden = true; });
	await page.setViewportSize({ width: 1224, height: 816 }); await page.waitForTimeout(800);
	const o1 = path.join(OUT, 'opera-612x408-1-newtab.png'), o2 = path.join(OUT, 'opera-612x408-2-weather.png'), o3 = path.join(OUT, 'opera-612x408-3-settings.png');
	await page.screenshot({ path: o1 });
	await page.evaluate(() => document.getElementById('weatherBtn').click()); await page.waitForTimeout(600);
	await page.screenshot({ path: o2 });
	await page.evaluate(() => document.getElementById('weatherCard').hidden = true);
	await page.evaluate(() => document.getElementById('settingsBtn').click()); await page.waitForTimeout(600);
	await page.screenshot({ path: o3 });
	for (const f of [o1, o2, o3]) await shrink(f);
	// Opera's promotional image is 300 x 188, so the page is laid out at 1200 x 752 (the same shape) and shrunk to a quarter
	await page.reload(); await page.waitForTimeout(1800);
	await page.evaluate(() => { const w = document.getElementById('welcome'); if (w) w.hidden = true; });
	await page.setViewportSize({ width: 1200, height: 752 }); await page.waitForTimeout(800);
	const promo = path.join(OUT, 'opera-promo-300x188.png');
	await page.screenshot({ path: promo }); await shrink(promo, 300, 188);
	await page.setViewportSize({ width: 1280, height: 800 });
	// Opera's 64 x 64 icon, drawn from the logo SVG and trimmed to the logo itself
	{
		const svg = fs.readFileSync(path.resolve(__dirname, '..', '..', 'Projects', 'Ampere', 'ProElectricCoder-logo-website-1.svg'), 'utf8'), tmp = await ctx.newPage();
		await tmp.setViewportSize({ width: 64, height: 64 });
		await tmp.setContent(`<body style="margin:0;background:transparent">${svg.replace(/<svg[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" id="lg" width="64" height="64">')}`);
		await tmp.evaluate(() => { const s = document.getElementById('lg'), g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); while (s.firstChild) g.appendChild(s.firstChild); s.appendChild(g); const b = g.getBBox(), pad = Math.max(b.width, b.height) * 0.06, side = Math.max(b.width, b.height) + pad * 2; s.setAttribute('viewBox', `${b.x - (side - b.width) / 2} ${b.y - (side - b.height) / 2} ${side} ${side}`); });
		await tmp.screenshot({ path: path.join(OUT, 'opera-icon-64x64.png'), omitBackground: true }); await tmp.close();
	}
	// Tiles: the plain new tab, cropped
	await page.goto(`chrome-extension://${id}/NewTab.html`); await page.waitForTimeout(1500);
	await page.setViewportSize({ width: 1400, height: 560 }); await page.waitForTimeout(800);
	await page.screenshot({ path: path.join(OUT, 'tile-large-1400x560.png') });
	await page.setViewportSize({ width: 440, height: 280 }); await page.waitForTimeout(800);
	await page.screenshot({ path: path.join(OUT, 'tile-small-440x280.png') });
	await ctx.close(); fs.rmSync(path.join(OUT, '.profile'), { recursive: true, force: true });
	console.log('Written to ' + OUT + ': ' + fs.readdirSync(OUT).join(', '));
})();
