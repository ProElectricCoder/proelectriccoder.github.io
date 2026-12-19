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

const px = G.drawPixels({ fs: fsOk, cg: cgOk });
ok(px.length === G.WIDTH * G.HEIGHT * 3, 'the picture has the right number of pixels');
const at = (x, y) => [0, 1, 2].map((c) => px[(y * G.WIDTH + x) * 3 + c]);
ok(at(2, 10)[2] > 150 && at(2, 10)[0] < 80, 'a seeded left edge is close to the "from" colour (cyan)');
const same = G.drawPixels({ fs: fsOk }), again = G.drawPixels({ fs: fsOk });
ok(same.every((v, i) => v === again[i]), 'the same settings always give the same picture');
ok(G.drawPixels({ fs: { ...fsOk, seed: 'other' } }).some((v, i) => v !== same[i]), 'a different seed gives a different layout');
ok(at(300, 310).join() === G.drawPixels({ cg: cgOk }).slice((310 * 600 + 300) * 3, (310 * 600 + 300) * 3 + 3).join(), 'the bottom band shows the CubicGradient colours');
ok(G.drawPixels({ cg: cgOk }).length === px.length, 'a link with only CubicGradient settings still draws');
ok(G.drawPixels({ fs: { ...fsOk, smoothing: 0 } }).length === px.length, 'no blur draws too');

const png = await G.renderPng({ fs: fsOk, cg: cgOk });
ok(png[0] === 137 && String.fromCharCode(...png.slice(1, 4)) === 'PNG', 'the output starts as a PNG');
ok(png.length < 120000, 'the PNG is small (' + png.length + ' bytes)');

// the API function
const { onRequest } = await import('../api/gradient-image.js');
const call = (qs, method = 'GET') => onRequest({ request: new Request('https://x.test/api/gradient-image' + qs, { method }), waitUntil() {} });
const q = '?fs=' + encodeURIComponent(JSON.stringify(fsOk));
const r = await call(q);
ok(r.status === 200 && r.headers.get('Content-Type') === 'image/png' && /immutable/.test(r.headers.get('Cache-Control')), 'the API answers a good link with a cached PNG');
const bad1 = await call('?fs=' + encodeURIComponent('{"from":"x"}'));
ok(bad1.status === 302 && bad1.headers.get('Location').endsWith('/ElectronCSS/Preview.jpg'), 'a bad link gets the normal preview');
ok((await call('')).status === 302, 'no settings get the normal preview');
ok((await call(q, 'POST')).status === 405, 'only GET and HEAD are allowed');

// the page function
const page = await import('../ElectronCSS/index.js');
console.log(typeof page.onRequest === 'function' ? 'PASS  the page function loads' : 'FAIL  page function');

console.log(bad ? `\n${bad} failed` : '\nall passed'); process.exit(bad ? 1 : 0);
