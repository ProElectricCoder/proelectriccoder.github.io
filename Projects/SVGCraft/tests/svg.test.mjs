// node Projects/SVGCraft/tests/svg.test.mjs
import assert from 'node:assert/strict';
import { polygonPoints, pathData, anchor, arcThrough, parsePath, formatPath, endpoints, changeType, movePoint, shapeToPath } from '../svg.js';

assert.equal(polygonPoints(0, 0, 10, 4), '0,-10 10,0 0,10 -10,0');
assert.equal(polygonPoints(0, 0, 10, 5, true).split(' ').length, 10);
const pts = [anchor(0, 0), anchor(10, 0), anchor(10, 10)];
pts[1].ox = 15;
assert.equal(pathData(pts, false), 'M0 0C0 0 10 0 10 0C15 0 10 10 10 10');
// every command, relative forms, implicit repeats and packed arc flags
const all = parsePath('m1 1 2 0 h3 v4 c1 0 2 0 3 0 s1 1 2 2 q1 1 2 2 t1 1 a5 5 0 011 1 z l1 0');
assert.equal(all.map(c => c.c).join(''), 'MLHVCSQTAZL');
assert.deepEqual(all[8].v.slice(3, 5), [0, 1]);
assert.deepEqual(endpoints(all).at(-1), { x: 2, y: 1 });
assert.deepEqual(parsePath(formatPath(all)), all);
for (const bad of ['', 'L1 1', 'M0', 'M0 0 X1', 'M0 0 A1 1 0 2 0 3 3', 'M0 0 Z 1 1']) assert.equal(parsePath(bad), null, bad);
// changing type keeps the end point
const two = parsePath('M0 0 L30 0');
assert.deepEqual(changeType(two, 1, 'C')[1].v, [10, 0, 20, 0, 30, 0]);
assert.deepEqual(changeType(two, 1, 'A')[1].v, [15, 15, 0, 0, 1, 30, 0]);
// moving the start of a closed curve moves the matching end and both handles
const loop = parsePath('M0 0 C1 1 9 1 10 0 C9 -1 1 -1 0 0 Z');
assert.equal(formatPath(movePoint(loop, 0, 5, 5)), 'M5 5 C6 6 9 1 10 0 C9 -1 6 4 5 5 Z');
assert.equal(shapeToPath('circle', { cx: 5, cy: 5, r: 5 }), 'M0 5 A5 5 0 0 1 10 5 A5 5 0 0 1 0 5 Z');
for (const [tag, a] of [['rect', { width: 10, height: 10, rx: 2 }], ['line', { x2: 1 }], ['polygon', { points: '0,0 1,0 1,1' }], ['ellipse', { rx: 2, ry: 1 }]]) assert.ok(parsePath(shapeToPath(tag, a)), tag);
// arc through three points (y points down): a half circle over the top, then a taller one
assert.deepEqual(arcThrough({ x: 0, y: 0 }, { x: 5, y: -5 }, { x: 10, y: 0 }), { r: 5, large: 0, sweep: 1 });
assert.deepEqual(arcThrough({ x: 0, y: 0 }, { x: 5, y: 10 }, { x: 10, y: 0 }), { r: 6.25, large: 1, sweep: 0 });
assert.equal(arcThrough({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }), null);
console.log('svgcraft: ok');
