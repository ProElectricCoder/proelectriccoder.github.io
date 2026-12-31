// Pure helpers for SVGCraft (tested in tests/svg.test.mjs)
const n = v => +v.toFixed(2);

export function polygonPoints(cx, cy, r, sides, star = false, inner = 0.45) {
	const count = star ? sides * 2 : sides;
	return Array.from({ length: count }, (_, i) => {
		const a = -Math.PI / 2 + i * 2 * Math.PI / count, k = star && i % 2 ? r * inner : r;
		return `${n(cx + k * Math.cos(a))},${n(cy + k * Math.sin(a))}`;
	}).join(' ');
}

// The pen tool draws with anchors that have an incoming (i) and outgoing (o) control point
export function pathData(pts, closed) {
	if (!pts.length) return '';
	const seg = (a, b) => `C${n(a.ox)} ${n(a.oy)} ${n(b.ix)} ${n(b.iy)} ${n(b.x)} ${n(b.y)}`;
	let d = `M${n(pts[0].x)} ${n(pts[0].y)}`;
	for (let i = 1; i < pts.length; i++) d += seg(pts[i - 1], pts[i]);
	if (closed) d += seg(pts.at(-1), pts[0]) + 'Z';
	return d;
}

export const anchor = (x, y) => ({ x, y, ix: x, iy: y, ox: x, oy: y });

// ── Path commands ── every SVG command, kept as { c: letter, v: numbers } in absolute coordinates
export const PARAMS = {
	M: ['x', 'y'], L: ['x', 'y'], H: ['x'], V: ['y'], C: ['x1', 'y1', 'x2', 'y2', 'x', 'y'], S: ['x2', 'y2', 'x', 'y'],
	Q: ['x1', 'y1', 'x', 'y'], T: ['x', 'y'], A: ['rx', 'ry', 'rotation', 'large arc', 'sweep', 'x', 'y'], Z: []
};

// Where each command ends
export function endpoints(cmds) {
	let x = 0, y = 0, sx = 0, sy = 0;
	return cmds.map(({ c, v }) => {
		if (c === 'Z') { x = sx; y = sy; }
		else if (c === 'H') x = v[0];
		else if (c === 'V') y = v[0];
		else { x = v.at(-2); y = v.at(-1); }
		if (c === 'M') { sx = x; sy = y; }
		return { x, y };
	});
}

// Relative commands are turned into absolute ones. Returns null for data that is not a valid path.
export function parsePath(d) {
	const s = String(d), cmds = [];
	const number = /[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;
	let i = 0, letter = '', x = 0, y = 0, sx = 0, sy = 0;
	const skip = () => { while (/[\s,]/.test(s[i] || '')) i++; };
	for (skip(); i < s.length; skip()) {
		if (/[a-z]/i.test(s[i])) letter = s[i++];
		else if (!letter || letter.toUpperCase() === 'Z') return null;
		const c = letter.toUpperCase(), rel = letter !== c;
		if (!PARAMS[c] || (!cmds.length && c !== 'M')) return null;
		const v = [];
		for (let k = 0; k < PARAMS[c].length; k++) {
			skip();
			if (c === 'A' && (k === 3 || k === 4)) { if (s[i] !== '0' && s[i] !== '1') return null; v.push(Number(s[i++])); continue; }   // flags may be written without spaces
			number.lastIndex = i; const m = number.exec(s); if (!m) return null;
			v.push(Number(m[0])); i = number.lastIndex;
		}
		if (rel) {
			if (c === 'H') v[0] += x;
			else if (c === 'V') v[0] += y;
			else if (c === 'A') { v[5] += x; v[6] += y; }
			else for (let k = 0; k < v.length; k++) v[k] += k % 2 ? y : x;
		}
		cmds.push({ c, v });
		if (c === 'Z') { x = sx; y = sy; }
		else if (c === 'H') x = v[0];
		else if (c === 'V') y = v[0];
		else { x = v.at(-2); y = v.at(-1); }
		if (c === 'M') { sx = x; sy = y; letter = rel ? 'l' : 'L'; }
	}
	return cmds.length ? cmds : null;
}

export const formatPath = cmds => cmds.map(({ c, v }) => c + v.map(n).join(' ')).join(' ');

// Change what kind of command this is while keeping where it ends
export function changeType(cmds, i, type) {
	const ends = endpoints(cmds), from = ends[i - 1] || { x: 0, y: 0 }, { x, y } = ends[i];
	const mix = t => [from.x + (x - from.x) * t, from.y + (y - from.y) * t];
	const r = Math.hypot(x - from.x, y - from.y) / 2 || 10;
	const v = { M: [x, y], L: [x, y], T: [x, y], H: [x], V: [y], C: [...mix(1 / 3), ...mix(2 / 3), x, y], S: [...mix(2 / 3), x, y], Q: [...mix(0.5), x, y], A: [r, r, 0, 0, 1, x, y], Z: [] }[type];
	cmds[i] = { c: type, v };
	return cmds;
}

// Drag an end point: the curve handles attached to it travel with it
export function movePoint(cmds, i, x, y) {
	const ends = endpoints(cmds), old = ends[i], dx = x - old.x, dy = y - old.y;
	const shift = j => {
		const cmd = cmds[j];
		if (cmd.c === 'H' || cmd.c === 'V') cmds[j] = { c: 'L', v: [ends[j].x, ends[j].y] };
		const { c, v } = cmds[j];
		v[v.length - 2] += dx; v[v.length - 1] += dy;
		if (c === 'C') { v[2] += dx; v[3] += dy; }
		if (c === 'S') { v[0] += dx; v[1] += dy; }
		if (cmds[j + 1]?.c === 'C') { cmds[j + 1].v[0] += dx; cmds[j + 1].v[1] += dy; }
	};
	// a closed shape that returns to its start point moves both ends together
	const also = [];
	if (cmds[i].c === 'M') {
		let z = i + 1; while (z < cmds.length && cmds[z].c !== 'Z' && cmds[z].c !== 'M') z++;
		if (cmds[z]?.c === 'Z' && z - 1 > i && Math.hypot(ends[z - 1].x - old.x, ends[z - 1].y - old.y) < 0.01) also.push(z - 1);
	}
	shift(i); also.forEach(shift);
	return cmds;
}

// Basic shapes as path data, so their outline can be edited point by point (circles become arcs)
export function shapeToPath(tag, a) {
	const num = k => Number(a[k]) || 0;
	if (tag === 'circle' || tag === 'ellipse') {
		const cx = num('cx'), cy = num('cy'), rx = tag === 'circle' ? num('r') : num('rx'), ry = tag === 'circle' ? num('r') : num('ry');
		return `M${n(cx - rx)} ${n(cy)} A${n(rx)} ${n(ry)} 0 0 1 ${n(cx + rx)} ${n(cy)} A${n(rx)} ${n(ry)} 0 0 1 ${n(cx - rx)} ${n(cy)} Z`;
	}
	if (tag === 'line') return `M${num('x1')} ${num('y1')} L${num('x2')} ${num('y2')}`;
	if (tag === 'rect') {
		const x = num('x'), y = num('y'), w = num('width'), h = num('height');
		const rx = Math.min(num('rx') || num('ry'), w / 2), ry = Math.min(num('ry') || num('rx'), h / 2);
		if (!rx || !ry) return `M${x} ${y} H${n(x + w)} V${n(y + h)} H${x} Z`;
		const arc = (px, py) => `A${n(rx)} ${n(ry)} 0 0 1 ${n(px)} ${n(py)}`;
		return `M${n(x + rx)} ${y} H${n(x + w - rx)} ${arc(x + w, y + ry)} V${n(y + h - ry)} ${arc(x + w - rx, y + h)} H${n(x + rx)} ${arc(x, y + h - ry)} V${n(y + ry)} ${arc(x + rx, y)} Z`;
	}
	if (tag === 'polygon' || tag === 'polyline') {
		const p = String(a.points || '').trim().split(/[\s,]+/).map(Number);
		if (p.length < 4 || p.some(v => !Number.isFinite(v))) return null;
		let d = `M${p[0]} ${p[1]}`;
		for (let k = 2; k + 1 < p.length; k += 2) d += ` L${p[k]} ${p[k + 1]}`;
		return tag === 'polygon' ? d + ' Z' : d;
	}
	return null;
}

// The circular arc from a to b that passes through q. Null when the three are in a straight line.
export function arcThrough(a, q, b) {
	const d = 2 * (a.x * (q.y - b.y) + q.x * (b.y - a.y) + b.x * (a.y - q.y));
	if (Math.abs(d) < 1e-6) return null;
	const sq = p => p.x * p.x + p.y * p.y;
	const c = { x: (sq(a) * (q.y - b.y) + sq(q) * (b.y - a.y) + sq(b) * (a.y - q.y)) / d, y: (sq(a) * (b.x - q.x) + sq(q) * (a.x - b.x) + sq(b) * (q.x - a.x)) / d };
	const side = p => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
	return { r: Math.hypot(a.x - c.x, a.y - c.y), large: side(q) * side(c) > 0 ? 1 : 0, sweep: side(q) < 0 ? 1 : 0 };
}
