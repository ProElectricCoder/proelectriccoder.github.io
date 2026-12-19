#!/usr/bin/env node
'use strict';
// Turns a folder of pictures into Ampere's big picture gallery, as static files for the gallery worker (workers/gallery)
// (no R2 bucket, no payment card; the pictures stay out of the public repository and are uploaded with wrangler).
//
//   node tools/backgrounds-gallery.js <folder> [--out <folder>]
//
// <folder>      your pictures (.jpg .jpeg .png .webp .avif) and an optional credits.json
// --out         where the result goes (default: workers/gallery/assets, which is git-ignored). Then: cd workers/gallery && npx wrangler deploy
//
// Needs the "sharp" package once:  npm install --no-save sharp
//
// For every picture it writes  f/<name>-<hash>.webp (up to 2560 px wide) and t/<name>-<hash>.webp (480 px preview) and
// index.json listing them all. The hash is taken from the picture itself, so running it again changes nothing for pictures
// you already uploaded, and a new picture never overwrites a cached one.
//
// credits.json (optional), one entry per picture file name:
//   { "orion.jpg": { "name": "Orion over the lake", "author": "NASA", "license": "Public domain", "source": "https://images.nasa.gov/…" } }
// "author" is a name ("NASA"), "@username" for a GitHub user, or { "name": "Sam", "avatar": "https://…" }. Pictures without an entry are credited to the site owner.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { creator, ownerCreator } = require('./creator.js');

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf('--' + n); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const src = args.find((a, i) => !a.startsWith('--') && !(i > 0 && ['--out'].includes(args[i - 1])));
if (!src || !fs.existsSync(src) || !fs.statSync(src).isDirectory()) { console.error('Usage: node tools/backgrounds-gallery.js <folder of pictures> [--out folder]'); process.exit(1); }
const out = path.resolve(typeof flag('out') === 'string' ? flag('out') : path.join(__dirname, '..', 'workers', 'gallery', 'assets'));

let sharp;
try { sharp = require('sharp'); } catch { console.error('This needs the "sharp" package. Run:  npm install --no-save sharp'); process.exit(1); }

const https = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const nice = (f) => f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const slug = (f) => f.replace(/\.[^.]+$/, '').normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 60) || 'picture';

const credFile = path.join(src, 'credits.json');
const credits = fs.existsSync(credFile) ? JSON.parse(fs.readFileSync(credFile, 'utf8')) : {};

(async () => {
	fs.mkdirSync(path.join(out, 'f'), { recursive: true }); fs.mkdirSync(path.join(out, 't'), { recursive: true });
	const files = fs.readdirSync(src).filter((f) => /\.(jpe?g|png|webp|avif)$/i.test(f)).sort((a, b) => a.localeCompare(b));
	const images = [];
	for (const f of files) {
		const buf = fs.readFileSync(path.join(src, f));
		const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
		const base = `${slug(f)}-${hash}.webp`;
		const full = path.join(out, 'f', base), thumb = path.join(out, 't', base);
		if (!fs.existsSync(full)) await sharp(buf).rotate().resize({ width: 2560, withoutEnlargement: true }).webp({ quality: 82 }).toFile(full);
		if (!fs.existsSync(thumb)) await sharp(buf).rotate().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 70 }).toFile(thumb);
		const c = credits[f] && typeof credits[f] === 'object' && !Array.isArray(credits[f]) ? credits[f] : {};
		const by = c.author ?? (typeof credits[f] === 'string' ? credits[f] : null);
		// plain text is a display name; "@username" is a GitHub user (picture and link come from GitHub)
		const who = creator(typeof by === 'string' ? (by.startsWith('@') ? by.slice(1) : { name: by }) : by) || ownerCreator();
		const entry = { file: base, name: clean(c.name, 80) || nice(f), author: { name: who.name, avatar: who.avatar, ...(who.github ? { github: who.github } : {}), ...(who.url ? { url: who.url } : {}) } };
		if (clean(c.license, 60)) entry.license = clean(c.license, 60);
		if (https(c.source)) entry.source = https(c.source);
		images.push(entry);
		console.log(`${f}  ->  ${base}  (${(fs.statSync(full).size / 1024).toFixed(0)} KB, preview ${(fs.statSync(thumb).size / 1024).toFixed(0)} KB)`);
	}
	fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ images }, null, '\t') + '\n');
	const total = images.reduce((n, i) => n + fs.statSync(path.join(out, 'f', i.file)).size, 0);
	console.log(`\n${images.length} pictures, ${(total / 1048576).toFixed(1)} MB of full-size files, written to ${out}`);
	if (images.length > 15000) console.warn('Cloudflare Pages allows about 20,000 files per deployment (each picture is two files).');

	console.log('\nNow upload them: cd workers/gallery && npx wrangler deploy  (never commit them: the repository is public).');
})().catch((e) => { console.error(e.message); process.exit(1); });
