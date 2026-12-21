#!/usr/bin/env node
// Builds Ampere packages for the browser extension stores.
//
//   node tools/build-store.js [edge|firefox|opera|chrome ...]     (default: all four)
//
// Output: store-out/<target>/ (the unpacked extension, to test with "Load unpacked") and store-out/ampere-<target>-<version>.zip (to upload).
//
// A store build is the same extension with four differences, because every store installs and updates extensions itself and forbids code
// downloaded after install:
//   1. store.json is added. Ampere sees it and turns off self-updating and folder linking, and add-ons are switched on from the copies inside the package instead of being downloaded (update-steps.js, isStoreInstall).
//   2. The website bridge (bridge.js) is left out: it exists only to update a sideloaded copy from the website.
//   3. Website-only files are left out (README, the download page, screenshots …; the add-ons folder stays, without ChatRooms).
//   4. The manifest gets a store description and, for Firefox, the keys Firefox needs.
// Nothing in the repository changes; the packages are written to store-out/ (git-ignored).
const fs = require('fs'), path = require('path');

const SRC = path.join(__dirname, '..', 'Projects', 'Ampere');
const OUT = path.join(__dirname, '..', 'store-out');
const ALL = ['edge', 'firefox', 'opera', 'chrome'];
const targets = process.argv.slice(2).filter((a) => !a.startsWith('-'));
for (const t of targets) if (!ALL.includes(t)) { console.error('Unknown target: ' + t + ' (use ' + ALL.join(', ') + ')'); process.exit(1); }
if (!targets.length) targets.push(...ALL);

// Left out of every store package: the website's pages, docs and pictures, the add-ons (store builds have none), and the self-update bridge
const SKIP = new Set(['README.md', 'CONTRIBUTING.md', 'index.html', 'Goodbye', 'Privacy', 'og', 'Screenshots', 'add-ons', 'changelog',
	'Backgrounds', 'Preview.jpg', 'bridge.js', 'news', '.DS_Store',
	// ChatRooms background engine: it needs files the ChatRooms add-on downloads, and store builds have no add-ons
	'chatbg.html', 'chatbg.js', 'chatbridge.js', 'ChatRooms.js']);
// Opera allows at most 132 characters here
const STORE_DESCRIPTION = 'A fast, customizable new tab: search, shortcuts, clock, weather, news and animated backgrounds. No account, no tracking.';

function copyDir(from, to) {
	fs.mkdirSync(to, { recursive: true });
	for (const name of fs.readdirSync(from)) {
		if (SKIP.has(name)) continue;
		const a = path.join(from, name), b = path.join(to, name);
		if (fs.statSync(a).isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
	}
}

function manifestFor(target, base) {
	const m = JSON.parse(JSON.stringify(base));
	m.description = STORE_DESCRIPTION;
	delete m.content_scripts;   // both website bridges (update, ChatRooms) are for sideloaded copies
	m.permissions = (m.permissions || []).filter((p) => p !== 'offscreen');
	if (target === 'firefox') {
		// Firefox has no service workers or offscreen documents; its MV3 background is a script
		m.background = { scripts: [m.background.service_worker] };
		m.permissions = (m.permissions || []).filter((p) => !['offscreen', 'favicon'].includes(p));
		m.browser_specific_settings = { gecko: {
			id: 'ampere@proelectriccoder.pages.dev', strict_min_version: '140.0',
			// What Ampere can send: an install count (technical data) and, if suggestions are on, the typed text to the search engine
			// technicalAndInteraction can only be optional; 'none' says nothing is collected without the person's consent
			data_collection_permissions: { required: ['none'], optional: ['technicalAndInteraction', 'searchTerms'] },
		} };
	}
	return m;
}

// Every file the pages and scripts name should be in the package
function checkReferences(dir) {
	const problems = [];
	const have = (rel) => fs.existsSync(path.join(dir, rel));
	for (const f of fs.readdirSync(dir)) {
		if (!/\.(html|js)$/.test(f)) continue;
		const text = fs.readFileSync(path.join(dir, f), 'utf8');
		const refs = [...text.matchAll(/(?:src|href)="([^"#?]+\.(?:js|css|png|svg|jpg|json|html))"/g)].map((m) => m[1])
			.concat([...text.matchAll(/(?:from|import\()\s*'(\.\/[^']+)'/g)].map((m) => m[1].replace(/^\.\//, '')));
		for (const r of refs) if (!/^(https?:|\/)/.test(r) && !r.endsWith('/') && !have(r)) problems.push(f + ' -> ' + r);
	}
	return problems;
}

// A zip writer with no dependencies (Windows has no zip command, and python3 is not always on the path)
const zlib = require('zlib');
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(dir, file) {
	const files = fs.readdirSync(dir, { recursive: true }).map((f) => String(f).split(path.sep).join('/')).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
	const parts = [], central = []; let offset = 0;
	const time = 0, date = ((2026 - 1980) << 9) | (1 << 5) | 1;   // a fixed date, so the same files always make the same zip
	for (const name of files) {
		const data = fs.readFileSync(path.join(dir, name)), packed = zlib.deflateRawSync(data, { level: 9 }), nm = Buffer.from(name, 'utf8'), crc = crc32(data);
		const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
		head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nm.length, 26);
		const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
		cen.writeUInt16LE(time, 12); cen.writeUInt16LE(date, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nm.length, 28); cen.writeUInt32LE(offset, 42);
		parts.push(head, nm, packed); central.push(cen, nm); offset += 30 + nm.length + packed.length;
	}
	const cd = Buffer.concat(central), end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
	fs.writeFileSync(file, Buffer.concat([...parts, cd, end]));
}

if (STORE_DESCRIPTION.length > 132) { console.error('STORE_DESCRIPTION is over 132 characters (Opera limit)'); process.exit(1); }
const base = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
let failed = false;
for (const target of targets) {
	const dir = path.join(OUT, target);
	fs.rmSync(dir, { recursive: true, force: true });
	copyDir(SRC, dir);
	const manifest = manifestFor(target, base);
	fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
	fs.writeFileSync(path.join(dir, 'store.json'), JSON.stringify({ store: target, version: base.version }) + '\n');
	// The add-ons travel inside the package, without ChatRooms (it needs the background engine above)
	const cat = path.join(dir, 'addons', 'addons.json'), c = JSON.parse(fs.readFileSync(cat, 'utf8'));
	c.addons = c.addons.filter((a) => fs.existsSync(path.join(dir, 'addons', a.file)));
	fs.writeFileSync(cat, JSON.stringify(c, null, '\t') + '\n');
	const problems = checkReferences(dir);
	const file = path.join(OUT, `ampere-${target}-${base.version}.zip`);
	zip(dir, file);
	const kb = Math.round(fs.statSync(file).size / 1024), count = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).length;
	console.log(`${problems.length ? 'WARN' : 'ok  '} ${target}: ${count} files, ${kb} KB -> ${path.relative(process.cwd(), file)}`);
	for (const p of problems) { console.log('     missing: ' + p); failed = true; }
}
if (targets.includes('firefox')) console.log('\nFirefox: keys are in place but this build has not been run in Firefox yet. Test it with about:debugging -> Load Temporary Add-on before submitting.');
process.exit(failed ? 1 : 0);
