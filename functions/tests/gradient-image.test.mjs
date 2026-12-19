// Tests for the share-link preview picture. Run: node functions/tests/gradient-image.test.mjs
let bad = 0; const ok = (c, m) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) bad++; };
const G = await import('../_lib/gradient-image.js');
const fsOk = { from: '#00e5ff', to: '#12004d', direction: 'to right', steps: 16, chaos: 0.7, smoothing: 24, seed: 'Inferno0' };
const cgOk = { direction: 'to right', start: '#001a4d', end: '#00ffff', steps: 16, power: 3 };

ok(G.readShared('fs', JSON.stringify(fsOk))?.seed === 'Inferno0', 'a valid FireStorm link is read');
ok(G.readShared('cg', JSON.stringify(cgOk))?.power === 3, 'a valid CubicGradient link is read');
ok(G.readShared('fs', '{not json') === null && G.readShared('fs', 'null') === null && G.readShared('fs', '5') === null, 'broken JSON is refused');
ok(G.readShared('fs', JSON.stringify({ ...fsOk, from: 'red;}<img>' })) === null, 'a colour that is not #rrggbb is refused');
ok(G.readShared('fs', JSON.stringify({ ...fsOk, direction: 'sideways' })) === null, 'an unknown direction is refused');
ok(G.readShared('fs', JSON.stringify({ ...fsOk, steps: 999 })) === null && G.readShared('fs', JSON.stringify({ ...fsOk, smoothing: 400 })) === null, 'values out of range are refused');
ok(G.readShared('fs', JSON.stringify({ ...fsOk, seed: '<script>' })).seed === 'shared', 'an odd seed is replaced, not trusted');
ok(G.readShared('cg', JSON.stringify({ ...cgOk, start: '<b>' })) === null, 'a CubicGradient colour with markup is refused');

// the short link form, and the older long one
const C = await import('../../ElectronCSS/share-codec.js');
const fsLink = C.writeShared('fs', fsOk), cgLink = C.writeShared('cg', cgOk);
ok(fsLink === '00e5ff-12004d-r-16-0.7-24-Inferno0' && cgLink === '001a4d-00ffff-16-3-r', 'links are short: ' + fsLink + ' and ' + cgLink);
ok(JSON.stringify(C.readShared('fs', fsLink)) === JSON.stringify(fsOk) && JSON.stringify(C.readShared('cg', cgLink)) === JSON.stringify(cgOk), 'a short link reads back to the same settings');
ok(C.readShared('fs', '12ab34-000000-br-8-1-0-my-odd-seed').seed === 'my-odd-seed', 'a seed with dashes survives');
ok(C.readShared('cg', '000000-ffffff-8-2-45deg').direction === '45deg' && C.readShared('cg', '000000-ffffff-8-2--45deg').direction === '-45deg', 'a free-text CubicGradient direction is kept');
ok(C.writeShared('cg', { ...cgOk, start: 'red' }).startsWith('{'), 'a colour name falls back to the long form');
ok(C.readShared('cg', C.writeShared('cg', { ...cgOk, start: 'red' })).start === 'red', 'and the long form reads back');
ok(C.readShared('fs', 'zzzzzz-000000-r-8-1-0-x') === null && C.readShared('fs', '000000-000000-up-8-1-0-x') === null && C.readShared('fs', 'x'.repeat(500)) === null, 'bad short links are refused');
ok(C.readShared('fs', '000000-ffffff-r-8-1-0-<b>').seed === 'shared', 'a seed with markup is replaced');

const px = G.drawPixels({ fs: fsOk });
ok(px.length === G.WIDTH * G.HEIGHT * 3, 'the picture has the right number of pixels');
const at = (x, y) => [0, 1, 2].map((c) => px[(y * G.WIDTH + x) * 3 + c]);
ok(at(1, 5)[2] > 150 && at(1, 5)[0] < 80, 'a seeded left edge is close to the "from" colour (cyan)');
const same = G.drawPixels({ fs: fsOk }), again = G.drawPixels({ fs: fsOk });
ok(same.every((v, i) => v === again[i]), 'the same settings always give the same picture');
ok(G.drawPixels({ fs: { ...fsOk, seed: 'other' } }).some((v, i) => v !== same[i]), 'a different seed gives a different layout');
ok(G.drawPixels({ fs: { ...fsOk, smoothing: 0 } }).length === px.length, 'no blur draws too');
// CubicGradient: power 10 keeps the start colour for most of the way, then rushes to the end colour
const cgPx = G.drawPixels({ cg: { direction: 'to bottom', start: '#001122', end: '#00eeff', steps: 32, power: 10 } });
const row = (y) => [0, 1, 2].map((c) => cgPx[(y * G.WIDTH + 5) * 3 + c]);
ok(row(0).join() === '0,17,34' && row(104)[1] < 40 && row(209)[1] > 220, 'CubicGradient power 10 stays dark for most of the height, then reaches the end colour');
ok(cgPx[(100 * G.WIDTH + 5) * 3 + 1] === cgPx[(100 * G.WIDTH + 390) * 3 + 1], 'a vertical CubicGradient is the same across a row');
const sideways = G.drawPixels({ cg: { direction: 'to right', start: '#000000', end: '#ffffff', steps: 16, power: 1 } });
ok(sideways[(50 * G.WIDTH + 2) * 3] < 10 && sideways[(50 * G.WIDTH + 397) * 3] > 245, '"to right" runs left to right');
const rev = G.drawPixels({ cg: { direction: 'to top', start: '#000000', end: '#ffffff', steps: 16, power: 1 } });
ok(rev[(2 * G.WIDTH + 50) * 3] > 245 && rev[(207 * G.WIDTH + 50) * 3] < 10, '"to top" runs bottom to top');

const png = await G.renderPng({ fs: fsOk });
ok(png[0] === 137 && String.fromCharCode(...png.slice(1, 4)) === 'PNG', 'the output starts as a PNG');
ok(png.length < 60000, 'the PNG is small (' + png.length + ' bytes)');

// the API function
const { onRequest } = await import('../api/gradient-image.js');
const call = (qs, method = 'GET') => onRequest({ request: new Request('https://x.test/api/gradient-image' + qs, { method }), waitUntil() {} });
const q = '?fs=' + encodeURIComponent(fsLink);
const r = await call(q);
ok(r.status === 200 && r.headers.get('Content-Type') === 'image/png' && /immutable/.test(r.headers.get('Cache-Control')), 'the API answers a good link with a cached PNG');
const cgRes = await call('?cg=' + encodeURIComponent(cgLink));
ok(cgRes.status === 200 && cgRes.headers.get('Content-Type') === 'image/png', 'a CubicGradient link gets a picture too');
ok((await call('?cg=' + encodeURIComponent(C.writeShared('cg', { ...cgOk, start: 'red' })))).status === 302, 'a colour name cannot be drawn, so it gets the normal preview');
const bad1 = await call('?fs=' + encodeURIComponent('{"from":"x"}'));
ok(bad1.status === 302 && bad1.headers.get('Location').endsWith('/ElectronCSS/Preview.jpg'), 'a bad link gets the normal preview');
ok((await call('')).status === 302, 'no settings get the normal preview');
ok((await call(q, 'POST')).status === 405, 'only GET and HEAD are allowed');

// the page function
const page = await import('../ElectronCSS/index.js');
console.log(typeof page.onRequest === 'function' ? 'PASS  the page function loads' : 'FAIL  page function');

console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
