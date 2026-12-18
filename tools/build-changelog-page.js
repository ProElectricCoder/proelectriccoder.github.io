#!/usr/bin/env node
// Builds the public Ampere changelog page from Projects/Ampere/Changelog.json (the same file the extension reads):
//   Projects/Ampere/changelog/index.html
//
//   node tools/build-changelog-page.js           writes the page
//   node tools/build-changelog-page.js --check   fails if the page is out of date (used by CI)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AMPERE = path.join(ROOT, 'Projects', 'Ampere');
const OUT = path.join(AMPERE, 'changelog', 'index.html');
const SITE = 'https://proelectriccoder.pages.dev/Projects/Ampere/changelog/';
const CHECK = process.argv.includes('--check');
const RECENT = 12;   // this many releases are open; older ones sit in a closed section

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const day = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';

const log = JSON.parse(fs.readFileSync(path.join(AMPERE, 'Changelog.json'), 'utf8'));
const releases = (log.releases || []).filter((r) => r && /^\d+(\.\d+){1,2}$/.test(String(r.version))).sort((a, b) => cmp(b.version, a.version));
if (!releases.length) { console.error('Changelog.json has no releases.'); process.exit(1); }

// A release's first two parts are its "series": 1.30.x is one block heading in the jump list
const release = (r) => `
		<article class="rel" id="v${esc(r.version.replace(/\./g, '-'))}" data-text="${esc((r.version + ' ' + (r.summary || '') + ' ' + (r.details || []).join(' ')).toLowerCase())}">
			<header><h3><a href="#v${esc(r.version.replace(/\./g, '-'))}">${esc(r.version)}</a></h3>${r.date ? `<time datetime="${esc(r.date)}">${esc(day(r.date))}</time>` : ''}</header>
			${r.summary ? `<p class="sum">${esc(r.summary)}</p>` : ''}
			${(r.details || []).length ? `<ul>${r.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
		</article>`;

const latest = releases[0];
const html = `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>Changelog - Ampere</title>
	<meta name="description" content="Every Ampere release: what changed in each version. Latest is ${esc(latest.version)}${latest.summary ? ': ' + esc(latest.summary) : ''}">
	<link rel="canonical" href="${SITE}">
	<meta property="og:type" content="website">
	<meta property="og:title" content="Ampere changelog">
	<meta property="og:description" content="What changed in each Ampere release.">
	<meta property="og:url" content="${SITE}">
	<meta property="og:image" content="https://proelectriccoder.pages.dev/Projects/Ampere/Preview.jpg">
	<link rel="icon" href="/Favicon.svg">
	<link rel="preconnect" href="https://fonts.googleapis.com">
	<link href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=JetBrains+Mono:wght@400;500&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">
	<style>
		:root { --bg:#02030a; --card:rgba(255,255,255,0.035); --border:rgba(255,255,255,0.1); --text:#fff; --dim:rgba(255,255,255,0.64); --faint:rgba(255,255,255,0.4); --accent:#6f93ff; }
		* { box-sizing: border-box; margin: 0; padding: 0; }
		html { scroll-behavior: smooth; scroll-padding-top: 20px; }
		body { background: var(--bg); color: var(--text); font-family: 'DM Sans', system-ui, sans-serif; line-height: 1.6; }
		nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 24px; border-bottom: 1px solid var(--border); }
		nav a { color: var(--text); text-decoration: none; }
		.nav-left { display: flex; align-items: center; gap: 10px; font-family: 'Syne', sans-serif; font-weight: 700; }
		.nav-left img { width: 28px; height: auto; }
		.nav-tag { font-family: 'JetBrains Mono', monospace; font-size: 0.72rem; color: var(--accent); letter-spacing: 0.1em; text-transform: uppercase; }
		.nav-right { display: flex; gap: 6px 16px; flex-wrap: wrap; justify-content: flex-end; } .nav-right a { color: var(--dim); font-size: 0.9rem; white-space: nowrap; } .nav-right a:hover { color: var(--text); }
		main { max-width: 760px; margin: 0 auto; padding: 40px 24px 72px; }
		h1 { font-family: 'Syne', sans-serif; font-size: clamp(1.8rem, 5vw, 2.6rem); letter-spacing: -0.02em; margin-bottom: 8px; }
		.lead { color: var(--dim); margin-bottom: 22px; }
		.lead b { color: var(--text); font-weight: 500; }
		.tools { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 26px; }
		.tools input { flex: 1 1 220px; max-width: 340px; font: inherit; font-size: 0.9rem; color: var(--text); background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px; }
		.tools input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
		.rel { position: relative; padding: 0 0 26px 26px; border-left: 1px solid var(--border); margin-left: 6px; }
		.rel::before { content: ''; position: absolute; left: -5px; top: 7px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 4px rgba(111,147,255,0.18); }
		.rel header { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 14px; }
		.rel h3 { font-family: 'Syne', sans-serif; font-size: 1.25rem; } .rel h3 a { color: var(--text); text-decoration: none; } .rel h3 a:hover { color: var(--accent); }
		.rel:target h3 a { color: var(--accent); }
		time { font-family: 'JetBrains Mono', monospace; font-size: 0.74rem; color: var(--faint); }
		.sum { margin-top: 4px; color: var(--text); }
		.rel ul { margin: 8px 0 0 18px; color: var(--dim); font-size: 0.93rem; } .rel li { margin-bottom: 5px; }
		details.old { margin-top: 6px; border-top: 1px solid var(--border); padding-top: 18px; }
		details.old summary { cursor: pointer; color: var(--accent); font-size: 0.92rem; margin-bottom: 18px; }
		.none { color: var(--dim); padding: 20px 0; }
		.foot { margin-top: 36px; font-size: 0.82rem; color: var(--faint); }
		.foot a { color: var(--dim); }
		@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
	</style>
</head>
<body>
<nav>
	<a class="nav-left" href="../index.html"><img src="../ProElectricCoder-logo-website-1.svg" alt="" onerror="this.style.display='none'"><span>Ampere</span><span class="nav-tag">Changelog</span></a>
	<div class="nav-right"><a href="../index.html">Home</a><a href="../news/">News</a><a href="../add-ons/">Add-ons</a></div>
</nav>
<main>
	<h1>Changelog</h1>
	<p class="lead">What changed in each Ampere release. The latest is <b>${esc(latest.version)}</b>${latest.date ? ', released ' + esc(day(latest.date)) : ''}. Ampere also shows these notes before it installs an update.</p>
	<div class="tools"><input type="search" id="q" placeholder="Search releases, for example &quot;weather&quot; or &quot;1.29&quot;" aria-label="Search the changelog" autocomplete="off"></div>
	<div id="list">
${releases.slice(0, RECENT).map(release).join('')}
${releases.length > RECENT ? `
		<details class="old" id="oldBox"><summary>Older releases (${releases.length - RECENT})</summary>
${releases.slice(RECENT).map(release).join('')}
		</details>` : ''}
	</div>
	<p class="none" id="none" hidden>No release matches that.</p>
	<p class="foot">This page is built from <a href="../Changelog.json">Changelog.json</a>, the same file the extension reads. <a href="https://github.com/ProElectricCoder/proelectriccoder.github.io/tree/main/Projects/Ampere" target="_blank" rel="noopener noreferrer">Source on GitHub</a>.</p>
</main>
<script>
(() => {
	const q = document.getElementById('q'), rels = [...document.querySelectorAll('.rel')], none = document.getElementById('none'), old = document.getElementById('oldBox');
	// A link to an old release opens the closed section first
	function openTarget() { const t = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t && old && old.contains(t)) { old.open = true; t.scrollIntoView(); } }
	addEventListener('hashchange', openTarget); openTarget();
	q.addEventListener('input', () => {
		const words = q.value.toLowerCase().split(/\\s+/).filter(Boolean);
		let shown = 0;
		for (const r of rels) { const ok = words.every((w) => r.dataset.text.includes(w)); r.hidden = !ok; if (ok) shown++; }
		if (old) { old.open = words.length > 0 || old.open; old.hidden = words.length > 0 && !rels.some((r) => !r.hidden && old.contains(r)); }
		none.hidden = shown > 0;
	});
})();
</script>
</body>
</html>
`;

if (CHECK) {
	const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
	if (have !== html) { console.error('Projects/Ampere/changelog/index.html is out of date. Run: node tools/build-changelog-page.js'); process.exit(1); }
	console.log('Changelog page is up to date.');
} else {
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, html);
	console.log(`Wrote ${path.relative(ROOT, OUT)} (${releases.length} releases)`);
}
