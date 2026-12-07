#!/usr/bin/env node
// Builds the static Ampere News pages from Projects/Ampere/News.json:
//   Projects/Ampere/news/<id>/index.html   one page per post (shareable link, link preview, search engines)
//   Projects/Ampere/news/feed.xml          Atom feed
//   sitemap.xml                            the block between the "news:start" and "news:end" comments
// Usage: node tools/build-news.js            writes the files
//        node tools/build-news.js --check    writes nothing, exits 1 if the files are out of date (used by CI)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NEWTAB = path.join(ROOT, 'Projects', 'Ampere');
const NEWS_DIR = path.join(NEWTAB, 'news');
const SITE = 'https://proelectriccoder.pages.dev/Projects/Ampere/news/';
const CHECK = process.argv.includes('--check');

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const https = (u) => { try { return new URL(u).protocol === 'https:' ? new URL(u).href : ''; } catch { return ''; } };
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const author = (p) => (typeof p.author === 'string' ? p.author : p.author && p.author.github) || '';
const bgOf = (p) => String(p.img_bg ?? p['img-bg'] ?? '').toLowerCase().replace(/[\s-]+/g, '_');
const userOk = (u) => /^[A-Za-z0-9-]{1,39}$/.test(u);

const ICON_BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>';
const ICON_EXT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
const ICON_ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';
const ICON_RSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/></svg>';

const news = JSON.parse(fs.readFileSync(path.join(NEWTAB, 'News.json'), 'utf8'));
const posts = (news.posts || []).filter((p) => p && /^[a-z0-9][a-z0-9-]{0,63}$/.test(p.id) && p.title).sort((a, b) => String(b.date).localeCompare(String(a.date)));

function relatedCard(p) {
	const img = https(p.image) ? `<img class="card-img" src="${esc(https(p.image))}" alt="" loading="lazy"${bgOf(p) ? ` data-bg="${esc(bgOf(p))}"` : ''}>` : '';
	return `<a class="card" href="../${esc(p.id)}/">${img}<div class="card-body"><div class="meta"><span class="tag">${esc(p.project || 'Ampere')}</span><span>${esc(fmtDate(p.date))}</span></div><h2>${esc(p.title)}</h2><p>${esc(p.summary || '')}</p><div class="card-foot"><span></span>${ICON_ARROW}</div></div></a>`;
}

function postPage(p) {
	const url = SITE + p.id + '/';
	const desc = p.summary || (p.body && p.body[0]) || p.title;
	const ogFile = path.join(NEWS_DIR, 'og', p.id + '.jpg');   // made by tools/build-news-og.js for posts without an image
	const image = https(p.image) || (fs.existsSync(ogFile) ? SITE + 'og/' + p.id + '.jpg' : 'https://proelectriccoder.pages.dev/Projects/Ampere/Preview.jpg');
	const who = author(p);
	const related = posts.filter((x) => x.id !== p.id).slice(0, 3);
	const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: p.title, datePublished: p.date, image: [image], description: desc, mainEntityOfPage: url, ...(userOk(who) ? { author: { '@type': 'Person', name: who, url: 'https://github.com/' + who } } : {}) };
	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${esc(p.title)} - Ampere News</title>
	<meta name="description" content="${esc(desc)}">
	<link rel="canonical" href="${esc(url)}">
	<meta property="og:type" content="article">
	<meta property="og:title" content="${esc(p.title)}">
	<meta property="og:description" content="${esc(desc)}">
	<meta property="og:url" content="${esc(url)}">
	<meta property="og:image" content="${esc(image)}">
	<meta property="article:published_time" content="${esc(p.date)}">
	<meta name="twitter:card" content="summary_large_image">
	<link rel="icon" href="/Favicon.svg">
	<link rel="alternate" type="application/atom+xml" href="../feed.xml" title="Ampere News (Atom)">
	<link rel="preconnect" href="https://fonts.googleapis.com">
	<link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=JetBrains+Mono:wght@300;400;500&family=DM+Sans:ital,wght@0,300;0,400;0,500;1,300&display=swap" rel="stylesheet">
	<link rel="stylesheet" href="../news.css">
	<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<body>
<nav>
	<a class="nav-left" href="../../index.html">
		<img src="../../ProElectricCoder-logo-website-1.svg" alt="" class="nav-logo" onerror="this.style.display='none'">
		<span class="nav-title">Ampere</span>
		<span class="nav-tag">News</span>
	</a>
	<div class="nav-right">
		<a class="nav-link" href="../../index.html">Home</a>
		<a class="nav-link" href="../feed.xml">${ICON_RSS}Feed</a>
		<a class="nav-link keep" href="https://github.com/ProElectricCoder/proelectriccoder.github.io/blob/main/Projects/Ampere/CONTRIBUTING.md" target="_blank" rel="noopener noreferrer">Contribute</a>
	</div>
</nav>
<main>
	<a class="back" href="../">${ICON_BACK}All news</a>
	<article class="post">
		<div class="meta"><span class="tag">${esc(p.project || 'Ampere')}</span><span>${esc(fmtDate(p.date))}</span>${userOk(who) ? `<span class="dev"><img src="https://github.com/${esc(who)}.png?size=36" alt="" width="18" height="18" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">${esc(who)}</span>` : ''}</div>
		<h1>${esc(p.title)}</h1>
${https(p.image) ? `		<img class="post-img" src="${esc(https(p.image))}" alt=""${bgOf(p) ? ` data-bg="${esc(bgOf(p))}"` : ''} onerror="this.remove()">\n` : ''}${p.summary && !(p.body || []).length ? `		<p class="post-summary">${esc(p.summary)}</p>\n` : ''}${(p.body || []).length ? `		<div class="post-body">\n${p.body.map((t) => `			<p>${esc(t)}</p>`).join('\n')}\n		</div>\n` : ''}${(p.tags || []).length ? `		<div class="post-tags">${p.tags.map((t) => `<a href="../#${esc(encodeURIComponent(t))}">#${esc(t)}</a>`).join('')}</div>\n` : ''}${https(p.url) ? `		<a class="btn" href="${esc(https(p.url))}" target="_blank" rel="noopener noreferrer">Read more${ICON_EXT}</a>\n` : ''}	</article>
${related.length ? `	<section class="more"><h3>More news</h3><div class="grid">${related.map(relatedCard).join('')}</div></section>\n` : ''}	<div class="foot"><span>Posted ${esc(fmtDate(p.date))}</span><a href="../">All news</a></div>
</main>
<script>
// Remember in this browser that the post has been read (the list page shows NEW on posts you have not opened)
try { var k = 'ampere-news-seen', s = JSON.parse(localStorage.getItem(k)); if (Array.isArray(s) && s.indexOf(${JSON.stringify(p.id)}) < 0) { s.push(${JSON.stringify(p.id)}); localStorage.setItem(k, JSON.stringify(s)); } } catch (e) {}
</script>
</body>
</html>
`;
}

function atom() {
	const updated = (news.updated || (posts[0] && posts[0].date) || '1970-01-01') + 'T00:00:00Z';
	const entries = posts.map((p) => {
		const who = author(p);
		const content = (p.body && p.body.length ? p.body : [p.summary]).filter(Boolean).join('\n\n');   // the body already covers the summary
		return `	<entry>
		<id>${esc(SITE + p.id + '/')}</id>
		<title>${esc(p.title)}</title>
		<link rel="alternate" href="${esc(SITE + p.id + '/')}"/>
		<published>${esc(p.date)}T00:00:00Z</published>
		<updated>${esc(p.date)}T00:00:00Z</updated>
${userOk(who) ? `		<author><name>${esc(who)}</name><uri>https://github.com/${esc(who)}</uri></author>\n` : ''}${p.project ? `		<category term="${esc(p.project)}"/>\n` : ''}${(p.tags || []).map((t) => `		<category term="${esc(t)}"/>\n`).join('')}		<summary>${esc(p.summary || '')}</summary>
		<content type="text">${esc(content)}</content>
	</entry>`;
	}).join('\n');
	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
	<id>${SITE}</id>
	<title>Ampere News</title>
	<subtitle>News from Ampere and the ProElectricCoder projects</subtitle>
	<link rel="self" href="${SITE}feed.xml"/>
	<link rel="alternate" href="${SITE}"/>
	<updated>${esc(updated)}</updated>
${entries}
</feed>
`;
}

function sitemap() {
	const file = path.join(ROOT, 'sitemap.xml');
	if (!fs.existsSync(file)) return null;
	const old = fs.readFileSync(file, 'utf8');
	const block = ['<!-- news:start -->', `  <url><loc>${SITE}</loc></url>`, ...posts.map((p) => `  <url><loc>${SITE}${p.id}/</loc><lastmod>${p.date}</lastmod></url>`), '  <!-- news:end -->'].join('\n');
	const pattern = /[ \t]*<!-- news:start -->[\s\S]*?<!-- news:end -->/;
	if (pattern.test(old)) return { file, text: old.replace(pattern, '  ' + block.trimStart()) };
	// First run: replace the single hand-written news entry (if any) or add the block before </urlset>
	const single = new RegExp(`[ \\t]*<url><loc>${SITE.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}</loc></url>\\s*\\n?`);
	const cleaned = old.replace(single, '');
	return { file, text: cleaned.replace(/<\/urlset>/, '  ' + block.trimStart() + '\n</urlset>') };
}

const wanted = new Map();
for (const p of posts) wanted.set(path.join(NEWS_DIR, p.id, 'index.html'), postPage(p));
wanted.set(path.join(NEWS_DIR, 'feed.xml'), atom());
const sm = sitemap(); if (sm) wanted.set(sm.file, sm.text);

// Pages of posts that were removed from News.json
const stale = [];
if (fs.existsSync(NEWS_DIR)) for (const d of fs.readdirSync(NEWS_DIR, { withFileTypes: true })) {
	if (d.isDirectory() && d.name !== 'og' && !posts.some((p) => p.id === d.name)) stale.push(path.join(NEWS_DIR, d.name));
}

const outdated = [];
for (const [file, text] of wanted) if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) outdated.push(file);
for (const d of stale) outdated.push(d + ' (removed post)');

if (CHECK) {
	if (outdated.length) {
		console.error('The generated news pages are out of date. Run: node tools/build-news.js\n' + outdated.map((f) => '  ' + path.relative(ROOT, f)).join('\n'));
		process.exit(1);
	}
	console.log(`News pages are up to date (${posts.length} posts).`);
} else {
	for (const [file, text] of wanted) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
	for (const d of stale) fs.rmSync(d, { recursive: true, force: true });
	console.log(`Built ${posts.length} post pages, the feed and the sitemap entries.`);
}
