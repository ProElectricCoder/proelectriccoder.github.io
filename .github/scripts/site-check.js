// Pull request sanity checks for the site: JSON files parse, JavaScript has no syntax errors,
// and the main pages only link to files that exist. Run: node .github/scripts/site-check.js
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');

const ROOT = process.cwd();
const SKIP = new Set(['.git', 'node_modules', 'vendor', 'tools']);
const files = [];
(function walk(dir) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (SKIP.has(e.name)) continue;
		const p = path.join(dir, e.name);
		e.isDirectory() ? walk(p) : files.push(p);
	}
})(ROOT);

const problems = [];
const rel = p => path.relative(ROOT, p).split(path.sep).join('/');

for (const f of files.filter(f => f.endsWith('.json'))) {
	try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { problems.push(`${rel(f)}: invalid JSON (${e.message})`); }
}

for (const f of files.filter(f => /\.(m?js)$/.test(f) && !f.endsWith('.min.js'))) {
	const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
	if (r.status !== 0) problems.push(`${rel(f)}: syntax error\n${(r.stderr || '').split('\n').slice(0, 4).join('\n')}`);
}

// Library sections that are linked but not built yet. Remove an entry when its page exists.
const KNOWN_UNFINISHED = new Set(['Library/index.html ./Images/', 'Library/index.html ./Videos/', 'Library/index.html ./Audios/', 'Library/index.html ./Text/']);

// Static links in the main pages
const PAGES = ['ElectronCSS/index.html', 'ElectronCSS/Docs/index.html', 'index.html', '404.html', 'ProAccount/index.html', 'Projects/Chat/Docs/index.html', 'Projects/IDE/Docs/index.html', 'Projects/SEP/Docs/index.html', '401.html', '403.html', 'Projects/index.html', 'Library/index.html', 'Fonts/index.html', 'Info/index.html'];
for (const page of PAGES.filter(p => fs.existsSync(p))) {
	const html = fs.readFileSync(page, 'utf8');
	for (const m of html.matchAll(/\b(?:href|src)="([^"#?]+)[^"]*"/g)) {
		const ref = m[1];
		if (/^(https?:|mailto:|tel:|data:|javascript:|\/\/)/i.test(ref) || ref.includes('${') || ref.includes('{{')) continue;
		let target = ref.startsWith('/') ? path.join(ROOT, ref) : path.join(path.dirname(path.join(ROOT, page)), ref);
		if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
		if (!fs.existsSync(target) && !KNOWN_UNFINISHED.has(`${page} ${ref}`)) problems.push(`${page}: broken link ${ref}`);
	}
}

if (problems.length) {
	console.error(problems.map(p => '✗ ' + p).join('\n'));
	process.exit(1);
}
console.log(`OK: ${files.length} files checked`);
