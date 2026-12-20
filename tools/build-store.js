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
const fs = require('fs'), path = require('path'), cp = require('child_process');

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
const STORE_DESCRIPTION = 'A fast, customizable new tab page: search with suggestions, shortcuts, clock, weather, news and animated backgrounds. No account, no tracking.';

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
			// What Ampere sends: an install count (technical data) and, if suggestions are on, the typed text to the search engine
			data_collection_permissions: { required: ['technicalAndInteraction'], optional: ['searchTerms'] },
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

function zip(dir, file) {
	fs.rmSync(file, { force: true });
	const r = cp.spawnSync('zip', ['-r', '-X', '-q', path.resolve(file), '.'], { cwd: dir });
	if (r.status !== 0) {
		const py = cp.spawnSync('python3', ['-c', 'import sys,os,zipfile\nz=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\nfor r,_,fs in os.walk(sys.argv[1]):\n for f in fs:\n  p=os.path.join(r,f); z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()', dir, path.resolve(file)]);
		if (py.status !== 0) throw new Error('Could not make the zip (needs the zip command or python3)');
	}
}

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
