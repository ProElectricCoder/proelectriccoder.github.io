// One command for every check that needs no network and no secrets:  npm test   (or: node tools/test-all.js)
// Runs the site checks, the Ampere checks and every Projects/**/tests/*.test.mjs file, prints a one-line verdict
// for each, and exits 1 if anything failed. Pass a word to run only the tests whose path contains it.
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const only = process.argv[2];

function findTests(dir, out = []) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
		const p = path.join(dir, e.name);
		if (e.isDirectory()) findTests(p, out);
		else if (/\.test\.m?js$/.test(e.name) && path.basename(dir) === 'tests') out.push(p);
	}
	return out;
}

const jobs = [
	['site checks', ['.github/scripts/site-check.js']],
	['ampere checks', ['.github/scripts/check-ampere.js']],
	...[...findTests(path.join(root, 'Projects')), ...findTests(path.join(root, 'functions')), ...findTests(path.join(root, 'workers'))].sort().map(f => [path.relative(root, f), [path.relative(root, f)]]),
].filter(([name]) => !only || name.includes(only));

let failed = 0;
for (const [name, args] of jobs) {
	const r = spawnSync(process.execPath, ['--no-warnings', ...args], { cwd: root, encoding: 'utf8', timeout: 120000 });
	const out = (r.stdout || '') + (r.stderr || '');
	const fails = out.split('\n').filter(l => /^FAIL\b/.test(l));
	const ok = r.status === 0 && !fails.length;
	console.log((ok ? 'ok    ' : 'FAIL  ') + name);
	if (!ok) { failed++; console.log(fails.join('\n') || out.split('\n').slice(-12).join('\n')); }
}
console.log(failed ? `\n${failed} of ${jobs.length} failed` : `\nall ${jobs.length} passed`);
process.exit(failed ? 1 : 0);
