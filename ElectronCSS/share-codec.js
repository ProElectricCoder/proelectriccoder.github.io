// Share links for the ElectronCSS playgrounds. One playground per link, in a short form:
//   ?fs=00e5ff-12004d-br-16-0.7-8-Plasma0     FireStorm: from, to, direction, steps, chaos, smoothing, seed
//   ?cg=001122-00eeff-32-10-b                 CubicGradient: start, end, steps, power, direction
// Directions use r, l, b, t and br for "to right", "to left", "to bottom", "to top" and "to bottom right"; anything else is kept as text.
// The playground page and the server that draws the preview picture both use this file, so they always agree on what a link means.
// The older long form (a JSON object) is still read, so links that were already shared keep working.
// Nothing here trusts its input: every field is checked, so a link can never put anything odd into the page.

const HEX6 = /^#[0-9a-f]{6}$/i, HEX_BARE = /^[0-9a-f]{6}$/i, WORDS = /^[\w .,%#()-]{1,40}$/;
const CODES = { r: 'to right', l: 'to left', b: 'to bottom', t: 'to top', br: 'to bottom right' };
const CODE_OF = Object.fromEntries(Object.entries(CODES).map(([k, v]) => [v, k]));
export const FS_DIRECTIONS = Object.values(CODES);

const num = (v, min, max, step) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? Math.round(n / step) * step : null; };
const direction = (code) => CODES[code] || code;

function fromJson(raw) { try { const o = JSON.parse(raw); return o && typeof o === 'object' ? o : null; } catch { return null; } }

// Reads a link's value for 'fs' or 'cg'. Returns the checked settings, or null.
export function readShared(name, raw) {
	if (typeof raw !== 'string' || raw.length > 400) return null;
	let o;
	if (raw.startsWith('{')) o = fromJson(raw);
	else {
		const p = raw.split('-');
		if (name === 'fs') {
			const hex = (h) => HEX_BARE.test(h) ? '#' + h : h;
			o = { from: hex(p[0]), to: hex(p[1]), direction: direction(p[2]), steps: p[3], chaos: p[4], smoothing: p[5], seed: p.slice(6).join('-') };
		} else {
			const hex = (h) => HEX_BARE.test(h) ? '#' + h : h;
			o = { start: hex(p[0]), end: hex(p[1]), steps: p[2], power: p[3], direction: direction(p.slice(4).join('-')) };
		}
	}
	if (!o) return null;
	if (name === 'fs') {
		const out = { from: o.from, to: o.to, direction: o.direction, steps: num(o.steps, 1, 30, 1), chaos: num(o.chaos, 0, 2, 0.1), smoothing: num(o.smoothing, 0, 40, 1) };
		if (!HEX6.test(out.from) || !HEX6.test(out.to) || !FS_DIRECTIONS.includes(out.direction) || out.steps == null || out.chaos == null || out.smoothing == null) return null;
		out.chaos = +out.chaos.toFixed(1);
		out.seed = typeof o.seed === 'string' && /^[\w-]{1,40}$/.test(o.seed) ? o.seed : 'shared';
		return out;
	}
	const out = { direction: o.direction, start: o.start, end: o.end, steps: num(o.steps, 4, 64, 1), power: num(o.power, 0.5, 10, 0.5) };
	if (![out.direction, out.start, out.end].every((t) => typeof t === 'string' && WORDS.test(t)) || out.steps == null || out.power == null) return null;
	return out;
}

// Writes settings as a link value. Colours that are not plain #rrggbb (a name, rgb(...)) cannot be shortened, so those use the long form.
export function writeShared(name, o) {
	const bare = (c) => HEX6.test(c) ? c.slice(1).toLowerCase() : null;
	if (name === 'fs') {
		const from = bare(o.from), to = bare(o.to);
		if (from && to && /^[\w-]{1,40}$/.test(o.seed)) return [from, to, CODE_OF[o.direction] || o.direction, o.steps, o.chaos, o.smoothing, o.seed].join('-');
		return JSON.stringify(o);
	}
	const start = bare(o.start), end = bare(o.end);
	if (start && end) return [start, end, o.steps, o.power, CODE_OF[o.direction] || o.direction].join('-');
	return JSON.stringify(o);
}
