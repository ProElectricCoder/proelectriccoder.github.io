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
fs.writeFileSync(path.join(__dirname, '../index.html'), html.replace('/*__FONTS__*/', () => fonts).replace('/*__MODEL__*/', () => model).replace('/*__GAME__*/', () => game));
console.log('built ../index.html', fs.statSync(path.join(__dirname, '../index.html')).size, 'bytes');
