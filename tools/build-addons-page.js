#!/usr/bin/env node
// Builds the add-ons page from Projects/Ampere/addons/addons.json:
//   Projects/Ampere/add-ons/index.html      (screenshots come from tools/build-addon-shots.js)
//
//   node tools/build-addons-page.js           writes the page
//   node tools/build-addons-page.js --check   fails if the page is out of date (used by CI)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const AMPERE = path.join(ROOT, 'Projects', 'Ampere');
const OUT = path.join(AMPERE, 'add-ons', 'index.html');
const SHOTS = path.join(AMPERE, 'add-ons', 'shots');
const SITE = 'https://proelectriccoder.pages.dev/Projects/Ampere/add-ons/';
const CHECK = process.argv.includes('--check');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PERM = { notifications: 'Notifications', background: 'Background reminders', chat: 'Background connection to your ChatRooms chats' };
const ICON = {
	bell: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
	globe: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/></svg>',
	lock: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
	code: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/></svg>'
};

const { creator, ownerCreator } = require('./creator.js');
const catalog = JSON.parse(fs.readFileSync(path.join(AMPERE, 'addons', 'addons.json'), 'utf8'));
const addons = (catalog.addons || []).filter((a) => a && a.id && a.name);

function by(a) {
	const c = creator(a.author) || ownerCreator();
	const pic = c.avatar ? `<img src="${esc(c.avatar)}" alt="" width="20" height="20" loading="lazy" referrerpolicy="no-referrer">` : '';
	const name = esc(c.github && c.name === c.github ? '@' + c.name : c.name);
	return `<div class="by">${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${pic}${name}</a>` : `<span>${pic}${name}</span>`}</div>`;
}

function card(a) {
	const shot = fs.existsSync(path.join(SHOTS, a.id + '.jpg')) ? `<img class="shot" src="shots/${esc(a.id)}.jpg" alt="${esc(a.name)} add-on" loading="lazy" width="640" height="400">` : '';
	const perms = (a.permissions || []).map((p) => `<li>${ICON.bell}${esc(PERM[p] || p)}</li>`);
	const hosts = (a.hosts || []).length ? [`<li>${ICON.globe}Talks to ${(a.hosts || []).map(esc).join(', ')}</li>`] : [];
	const none = !perms.length && !hosts.length ? [`<li>${ICON.lock}Needs no extra access</li>`] : [];
	return `	<article class="card" id="${esc(a.id)}">
		${shot}
		<div class="body">
			<h2>${esc(a.name)} <span class="ver">v${esc(a.version)}</span></h2>
			<p>${esc(a.description || '')}</p>
			${by(a)}
			<ul class="uses">${[...perms, ...hosts, ...none].join('')}</ul>
			<div class="actions" data-id="${esc(a.id)}" data-needs="${esc(a.requires || '')}">
				<button class="btn install" type="button" hidden>Install in Ampere</button>
				<span class="state" hidden></span>
				<a class="btn alt get" href="../index.html#download" hidden>Get Ampere first</a>
				<a class="dl" href="../addons/${esc(a.file)}" download>Download the file</a>
			</div>
			<div class="foot">${a.requires ? `<span class="req">Needs Ampere ${esc(a.requires)} or newer</span>` : '<span class="req">Works with any Ampere</span>'}<a href="https://github.com/ProElectricCoder/proelectriccoder.github.io/blob/main/Projects/Ampere/addons/${esc(a.file)}" target="_blank" rel="noopener noreferrer">${ICON.code}Source</a></div>
		</div>
	</article>`;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>Ampere add-ons</title>
	<meta name="description" content="Optional extras for the Ampere new tab: ${esc(addons.map((a) => a.name).join(', '))}. Each one lists what it can access.">
	<link rel="canonical" href="${SITE}">
	<meta property="og:title" content="Ampere add-ons">
	<meta property="og:description" content="Optional extras for the Ampere new tab, with screenshots and what each one can access.">
	<meta property="og:url" content="${SITE}">
	<meta property="og:image" content="https://proelectriccoder.pages.dev/Projects/Ampere/Preview.jpg">
	<link rel="icon" href="/Favicon.svg">
	<link rel="preconnect" href="https://fonts.googleapis.com">
	<link href="https://fonts.googleapis.com/css2?family=Syne:wght@600;700;800&family=JetBrains+Mono:wght@400;500&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">
	<style>
		:root { --bg:#02030a; --card:rgba(255,255,255,0.035); --border:rgba(255,255,255,0.1); --text:#fff; --dim:rgba(255,255,255,0.62); --accent:#6f93ff; --green:#2ecc71; }
		* { box-sizing: border-box; margin: 0; padding: 0; }
		body { background: var(--bg); color: var(--text); font-family: 'DM Sans', system-ui, sans-serif; line-height: 1.55; }
		nav { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 24px; border-bottom: 1px solid var(--border); }
		nav a { color: var(--text); text-decoration: none; }
		.nav-left { display: flex; align-items: center; gap: 10px; font-family: 'Syne', sans-serif; font-weight: 700; }
		.nav-left img { width: 28px; height: auto; }
		.nav-tag { font-family: 'JetBrains Mono', monospace; font-size: 0.72rem; color: var(--accent); letter-spacing: 0.1em; text-transform: uppercase; }
		.nav-right a { color: var(--dim); font-size: 0.9rem; margin-left: 18px; }
		.nav-right a:hover { color: var(--text); }
		main { max-width: 1040px; margin: 0 auto; padding: 40px 24px 64px; }
		h1 { font-family: 'Syne', sans-serif; font-size: clamp(1.8rem, 5vw, 2.6rem); letter-spacing: -0.02em; margin-bottom: 8px; }
		.lead { color: var(--dim); max-width: 640px; margin-bottom: 28px; }
		.how { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px; margin-bottom: 28px; color: var(--dim); font-size: 0.92rem; }
		.how b { color: var(--text); }
		.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr)); gap: 20px; }
		.card { display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; }
		.by { margin: 2px 0 10px; font-size: 0.8rem; } .by a, .by span { display: inline-flex; align-items: center; gap: 6px; color: var(--dim); text-decoration: none; } .by a:hover { color: var(--text); } .by img { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; background: rgba(255,255,255,0.12); }
		.shot { display: block; width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; background: #05070f; border-bottom: 1px solid var(--border); }
		.body { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
		h2 { font-family: 'Syne', sans-serif; font-size: 1.15rem; }
		.ver { font-family: 'JetBrains Mono', monospace; font-size: 0.72rem; color: var(--accent); font-weight: 500; margin-left: 6px; }
		.body p { color: var(--dim); font-size: 0.93rem; }
		.uses { list-style: none; display: flex; flex-direction: column; gap: 4px; font-size: 0.8rem; color: var(--dim); }
		.uses li { display: flex; align-items: flex-start; gap: 7px; }
		.uses svg { flex: none; margin-top: 3px; color: var(--green); }
		.foot { margin-top: auto; padding-top: 6px; display: flex; justify-content: space-between; align-items: center; gap: 10px; font-family: 'JetBrains Mono', monospace; font-size: 0.72rem; color: var(--dim); }
		.foot a { color: var(--accent); text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
		.foot a:hover { text-decoration: underline; }
		.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
		.btn { font: 500 0.88rem 'DM Sans', sans-serif; color: #fff; background: var(--accent); border: 0; border-radius: 9px; padding: 8px 14px; cursor: pointer; text-decoration: none; }
		.btn:hover { filter: brightness(1.12); } .btn:disabled { opacity: 0.55; cursor: default; filter: none; }
		.btn.alt { background: rgba(255,255,255,0.1); }
		.state { font-size: 0.85rem; color: var(--green); }
		.dl { margin-left: auto; font-size: 0.78rem; color: var(--dim); text-decoration: underline; }
		@media (prefers-reduced-motion: no-preference) { .card { transition: border-color 0.2s; } .card:hover { border-color: rgba(111,147,255,0.5); } }
	</style>
</head>
<body>
<nav>
	<a class="nav-left" href="../index.html"><img src="../ProElectricCoder-logo-website-1.svg" alt="" onerror="this.style.display='none'"><span>Ampere</span><span class="nav-tag">Add-ons</span></a>
	<div class="nav-right"><a href="../index.html">Home</a><a href="../news/">News</a><a href="https://github.com/ProElectricCoder/proelectriccoder.github.io/blob/main/Projects/Ampere/CONTRIBUTING.md" target="_blank" rel="noopener noreferrer">Make your own</a></div>
</nav>
<main>
	<h1>Add-ons</h1>
	<p class="lead">Optional extras for the Ampere new tab. Nothing here is installed until you choose it, and each add-on lists what it is allowed to do.</p>
	<div class="how" id="how"><b>To install:</b> with Ampere in this browser, press Install on an add-on and Ampere's popup opens and installs it, with a progress bar, then reloads itself. Weather is built in and always there.</div>
	<div class="grid">
${addons.map(card).join('\n')}
	</div>
</main>
<script>
// Talks to Ampere through its bridge (only present when the extension is installed in this browser)
(() => {
	const mark = 'ampere';
	const ask = (msg) => window.postMessage({ mark, from: 'page', ...msg }, location.origin);
	const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
	let hello = null, current = '';
	function paint() {
		for (const box of document.querySelectorAll('.actions')) {
			const install = box.querySelector('.install'), state = box.querySelector('.state'), get = box.querySelector('.get');
			const id = box.dataset.id, need = box.dataset.needs;
			install.hidden = state.hidden = true; get.hidden = false;
			if (!hello) continue;
			get.hidden = true;
			if (hello.addons.includes(id)) { state.hidden = false; state.textContent = 'Installed'; }
			else if (need && cmp(hello.version, need) < 0) { state.hidden = false; state.style.color = 'var(--dim)'; state.textContent = 'Needs Ampere ' + need + ' (you have ' + hello.version + ')'; }
			else { install.hidden = false; install.onclick = () => { current = id; install.disabled = true; install.textContent = 'Installing…'; ask({ type: 'install-addon', id }); setTimeout(() => { if (!document.querySelector('.state:not([hidden])[data-live]')) { install.disabled = false; install.textContent = 'Install in Ampere'; } }, 8000); }; }
		}
	}
	window.addEventListener('message', (e) => {
		if (e.source !== window || e.origin !== location.origin) return;
		const m = e.data; if (!m || m.mark !== mark || m.from !== 'extension') return;
		if (m.type === 'progress' && current && m.progress) {
			const box = document.querySelector('.actions[data-id="' + current + '"]'); if (!box) return;
			const st = box.querySelector('.state'), inst = box.querySelector('.install'), pr = m.progress;
			inst.hidden = true; st.hidden = false; st.dataset.live = '1';
			st.style.color = pr.state === 'error' ? '#ff7b72' : pr.state === 'done' ? 'var(--green)' : 'var(--dim)';
			st.textContent = String(pr.text || '').slice(0, 140);
			if (pr.state === 'error') { inst.hidden = false; inst.disabled = false; inst.textContent = 'Try again'; }
			if (pr.state === 'done') setTimeout(() => ask({ type: 'hello' }), 2500);
		}
		if (m.type === 'hello' && /^\\d+(\\.\\d+){1,2}$/.test(String(m.version))) { hello = { version: String(m.version), addons: Array.isArray(m.addons) ? m.addons.filter((x) => typeof x === 'string') : [] }; paint(); }
	});
	paint(); ask({ type: 'hello' });
})();
</script>
</body>
</html>
`;

if (CHECK) {
	const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
	if (have !== html) { console.error('Projects/Ampere/add-ons/index.html is out of date. Run: node tools/build-addons-page.js'); process.exit(1); }
	console.log('Add-ons page is up to date.');
} else {
	fs.mkdirSync(path.dirname(OUT), { recursive: true });
	fs.writeFileSync(OUT, html);
	console.log(`Wrote ${path.relative(ROOT, OUT)} (${addons.length} add-ons)`);
}
