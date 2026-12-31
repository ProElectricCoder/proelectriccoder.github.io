// node Projects/SVGCraft/tests/svg.test.mjs
import assert from 'node:assert/strict';
import { polygonPoints, pathData, parsePath, anchor } from '../svg.js';

assert.equal(polygonPoints(0, 0, 10, 4), '0,-10 10,0 0,10 -10,0');
assert.equal(polygonPoints(0, 0, 10, 5, true).split(' ').length, 10);
const pts = [anchor(0, 0), anchor(10, 0), anchor(10, 10)];
pts[1].ox = 15;
for (const closed of [false, true]) {
	const back = parsePath(pathData(pts, closed));
	assert.equal(back.closed, closed);
	assert.deepEqual(back.pts, pts);
}
for (const bad of ['', 'm0 0 l1 1', 'M0 0 A1 1 0 0 0 2 2', 'M0 0 L1 1 M2 2', 'M0 0 1 1']) assert.equal(parsePath(bad), null, bad);
console.log('svgcraft: ok');
