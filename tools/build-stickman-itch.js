// Builds the standalone itch.io version of Stickman Launcher: node tools/build-stickman-itch.js [outDir]
// Same single file as the site, minus the CrazyGames SDK (itch.io must not load it). Zip the folder and upload it.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'dist/stickman-itch'));
const html = fs.readFileSync(path.join(root, 'Projects/Games/StickmanLauncher/index.html'), 'utf8');
const next = html.replace(/^.*<script src="https:\/\/sdk\.crazygames\.com[^\n]*\n/m, '');
if (next === html) throw new Error('build-stickman-itch: the CrazyGames SDK tag was not found');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), next);
console.log('Built ' + out);
