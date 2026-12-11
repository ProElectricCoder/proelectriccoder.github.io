#!/usr/bin/env node
// Lists the pictures in Projects/Ampere/Backgrounds into Backgrounds/index.json, which Ampere reads for its background gallery.
// Put .jpg .jpeg .png .webp or .avif files in that folder, run this (or let CI do it), commit.
// With no pictures the list is empty and Ampere hides the gallery.
// Usage: node tools/build-backgrounds.js           writes index.json
//        node tools/build-backgrounds.js --check   exits 1 when index.json is out of date
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = path.resolve(__dirname, '..', 'Projects', 'Ampere', 'Backgrounds');
const out = path.join(DIR, 'index.json');
const nice = (f) => f.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const images = fs.readdirSync(DIR).filter((f) => /^[\w. -]{1,120}\.(jpe?g|png|webp|avif)$/i.test(f)).sort((a, b) => a.localeCompare(b))
	.map((file) => ({ file, name: nice(file) }));
const text = JSON.stringify({ images }, null, '\t') + '\n';
const old = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
if (process.argv.includes('--check')) { if (old !== text) { console.error('Backgrounds/index.json is out of date. Run node tools/build-backgrounds.js'); process.exit(1); } console.log(`Backgrounds list is up to date (${images.length} pictures).`); }
else { fs.writeFileSync(out, text); console.log(`Wrote Backgrounds/index.json (${images.length} pictures).`); }
