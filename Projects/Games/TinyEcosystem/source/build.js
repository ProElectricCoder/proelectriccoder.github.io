// Inlines src/model.js into src/index.src.html -> dist/index.html (a single self-contained page)
const fs = require('fs');
const path = require('path');
const model = fs.readFileSync(path.join(__dirname, 'src/model.js'), 'utf8');
const game = fs.readFileSync(path.join(__dirname, 'src/game.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'src/index.src.html'), 'utf8');
if (!html.includes('/*__MODEL__*/')) throw new Error('placeholder missing');
const face = (family, file, weight) => `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(__dirname, 'src/fonts', file)).toString('base64')}) format("woff2")}\n`;
const fonts = face('Fredoka', 'fredoka-latin-wght-normal.woff2', '400 700') + face('DM Mono', 'dm-mono-latin-400-normal.woff2', 400) +
  face('DM Mono', 'dm-mono-latin-500-normal.woff2', 500) + face('Lilita One', 'lilita-one-latin-400-normal.woff2', 400);
if (!html.includes('/*__FONTS__*/')) throw new Error('font placeholder missing');
// --crazygames adds their SDK, which switches on the reward ads; the normal build loads nothing external
const cg = process.argv.includes('--crazygames');
if (cg && !html.includes('<title>')) throw new Error('no place for the SDK tag');
const out = path.join(__dirname, cg ? 'crazygames.html' : '../index.html');
fs.writeFileSync(out, (cg ? html.replace('<title>', '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>\n<title>') : html).replace('/*__FONTS__*/', () => fonts).replace('/*__MODEL__*/', () => model).replace('/*__GAME__*/', () => game));
console.log('built', path.basename(out), fs.statSync(out).size, 'bytes');
