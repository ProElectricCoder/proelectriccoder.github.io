// Pure helpers for SVGCraft (tested in tests/svg.test.mjs)
const n = v => +v.toFixed(2);

export function polygonPoints(cx, cy, r, sides, star = false) {
	const count = star ? sides * 2 : sides;
	return Array.from({ length: count }, (_, i) => {
		const a = -Math.PI / 2 + i * 2 * Math.PI / count, k = star && i % 2 ? r * 0.45 : r;
		return `${n(cx + k * Math.cos(a))},${n(cy + k * Math.sin(a))}`;
	}).join(' ');
}

// Editable paths use only absolute M, C and Z: each anchor has an incoming (i) and outgoing (o) control point
export function pathData(pts, closed) {
	if (!pts.length) return '';
	const seg = (a, b) => `C${n(a.ox)} ${n(a.oy)} ${n(b.ix)} ${n(b.iy)} ${n(b.x)} ${n(b.y)}`;
	let d = `M${n(pts[0].x)} ${n(pts[0].y)}`;
	for (let i = 1; i < pts.length; i++) d += seg(pts[i - 1], pts[i]);
	if (closed) d += seg(pts.at(-1), pts[0]) + 'Z';
	return d;
}

export const anchor = (x, y) => ({ x, y, ix: x, iy: y, ox: x, oy: y });

// Returns { pts, closed }, or null for a path this editor cannot edit (relative or other commands, several sub-paths)
export function parsePath(d) {
	const tokens = String(d).match(/[A-Za-z]|-?(?:\d*\.\d+|\d+)(?:e-?\d+)?/g) || [];
	const pts = []; let i = 0, closed = false;
	const num = () => Number(tokens[i++]);
	while (i < tokens.length) {
		const c = tokens[i++];
		if (c === 'M' && !pts.length) pts.push(anchor(num(), num()));
		else if (c === 'L' && pts.length) pts.push(anchor(num(), num()));
		else if (c === 'C' && pts.length) {
			const last = pts.at(-1); last.ox = num(); last.oy = num();
			const ix = num(), iy = num(), p = anchor(num(), num()); p.ix = ix; p.iy = iy; pts.push(p);
		} else if (c === 'Z' && i === tokens.length) closed = true;
		else return null;
		if (tokens[i] !== undefined && !/[A-Za-z]/.test(tokens[i])) return null;
	}
	if (!pts.length || pts.some(p => Object.values(p).some(v => !Number.isFinite(v)))) return null;
	// a closing segment back to the start folds into the first anchor
	const a = pts[0], z = pts.at(-1);
	if (closed && pts.length > 1 && Math.abs(a.x - z.x) < 0.01 && Math.abs(a.y - z.y) < 0.01) { a.ix = z.ix; a.iy = z.iy; pts.pop(); }
	return { pts, closed };
}
