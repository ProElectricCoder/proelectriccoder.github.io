// Inlines src/model.js into src/index.src.html -> dist/index.html (a single self-contained page)
const fs = require('fs');
const path = require('path');
const model = fs.readFileSync(path.join(__dirname, 'src/model.js'), 'utf8');
const game = fs.readFileSync(path.join(__dirname, 'src/game.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'src/index.src.html'), 'utf8');
if (!html.includes('/*__MODEL__*/')) throw new Error('placeholder missing');
fs.mkdirSync(__dirname, { recursive: true });
fs.writeFileSync(path.join(__dirname, '../index.html'), html.replace('/*__MODEL__*/', () => model).replace('/*__GAME__*/', () => game));
console.log('built ../index.html', fs.statSync(path.join(__dirname, '../index.html')).size, 'bytes');
