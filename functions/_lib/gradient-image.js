// Draws the preview picture for a shared ElectronCSS playground link (a 400x210 PNG, small on purpose: it has to fit the free plan's 10 ms of CPU), in plain JavaScript.
//
// Why not an SVG renderer? A blurred SVG costs far more CPU than a Worker on the free plan may spend (10 ms). So this
// draws the FireStorm strips into a small bitmap (about 130x70 cells), blurs that, enlarges it smoothly to the full size
// and writes the PNG itself (the compression is the browser-native CompressionStream). The blur hides the cell size.
// The strips come from fireStormLayout(), the same function the library draws with, so a seed gives the same layout.
import { fireStormLayout } from '../../ElectronCSS/FireStorm.js';
import { cubicGradient } from '../../ElectronCSS/CubicGradient.js';
import { readShared } from '../../ElectronCSS/share-codec.js';

export const WIDTH = 400, HEIGHT = 210;
export { readShared };
const HEX6 = /^#[0-9a-f]{6}$/i;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
// The direction as a start and end point in the unit square
function vector(direction) {
	const d = String(direction), left = d.includes('left'), right = d.includes('right'), top = d.includes('top'), bottom = d.includes('bottom');
	if (!left && !right && !top && !bottom) return [0, 0, 1, 0];
	return [left ? 1 : 0, top ? 1 : 0, right ? 1 : left ? 0 : 0, bottom ? 1 : top ? 0 : 0];
}
const along = ([x1, y1, x2, y2], u, v) => { const dx = x2 - x1, dy = y2 - y1; return ((u - x1) * dx + (v - y1) * dy) / (dx * dx + dy * dy); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const stops = (a, b, t) => t <= 0.5 ? mix3(a, b, Math.max(0, t) * 2) : mix3(b, a, Math.min(1, (t - 0.5) * 2));   // from, to at 50%, from again: what FireStorm paints under its strips

// Three box blurs along one axis approximate a gaussian
function blurAxis(buf, w, h, radius, horizontal) {
	if (radius < 1) return;
	const n = horizontal ? w : h, lines = horizontal ? h : w, step = horizontal ? 1 : w, lineStep = horizontal ? w : 1, line = new Float32Array(n * 3), size = radius * 2 + 1;
	for (let l = 0; l < lines; l++) {
		const base = l * lineStep;
		for (let c = 0; c < 3; c++) {
			for (let i = 0; i < n; i++) line[i] = buf[(base + i * step) * 3 + c];
			let sum = 0;
			for (let i = -radius; i <= radius; i++) sum += line[Math.min(n - 1, Math.max(0, i))];
			for (let i = 0; i < n; i++) {
				buf[(base + i * step) * 3 + c] = sum / size;
				sum += line[Math.min(n - 1, i + radius + 1)] - line[Math.max(0, i - radius)];
			}
		}
	}
}

// Returns the picture as raw 8-bit RGB, WIDTH x HEIGHT
export function drawPixels({ fs, cg }) {
	if (!fs && cg) return drawCubic(cg);
	const W = WIDTH, H = HEIGHT, out = new Uint8Array(W * H * 3);
	const a = fs ? rgb(fs.from) : rgb('#00e5ff'), b = fs ? rgb(fs.to) : rgb('#12004d');
	const blur = fs ? fs.smoothing : 0, m = blur * 3;                         // the library's gradient layer overhangs the box by three blur radii
	const K = blur < 2 ? 2 : Math.min(5, Math.max(2, Math.round(blur / 3)));   // one cell is K output pixels square
	const lw = Math.ceil((W + 2 * m) / K), lh = Math.ceil((H + 2 * m) / K), cw = (W + 2 * m) / lw, ch = (H + 2 * m) / lh;
	const cells = new Float32Array(lw * lh * 3), dir = vector(fs ? fs.direction : 'to bottom right');

	for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) cells.set(stops(a, b, along(dir, (x + 0.5) / lw, (y + 0.5) / lh)), (y * lw + x) * 3);

	if (fs) {
		for (const { points, mix } of fireStormLayout({ direction: fs.direction, steps: fs.steps, chaos: fs.chaos, seed: fs.seed })) {
			const colour = mix3(a, b, mix), poly = points.map(([px, py]) => [(m + px * W / 100) / cw, (m + py * H / 100) / ch]);   // into cell units
			let top = Infinity, bottom = -Infinity;
			for (const [, py] of poly) { top = Math.min(top, py); bottom = Math.max(bottom, py); }
			for (let y = Math.max(0, Math.floor(top)); y <= Math.min(lh - 1, Math.ceil(bottom)); y++) {
				const cy = y + 0.5, hits = [];
				for (let i = 0; i < poly.length; i++) {
					const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
					if ((y1 <= cy) !== (y2 <= cy)) hits.push(x1 + (cy - y1) / (y2 - y1) * (x2 - x1));
				}
				hits.sort((p, q) => p - q);
				for (let k = 0; k + 1 < hits.length; k += 2) {
					for (let x = Math.max(0, Math.ceil(hits[k] - 0.5)); x <= Math.min(lw - 1, Math.ceil(hits[k + 1] - 0.5) - 1); x++) {
						const at = (y * lw + x) * 3;
						for (let c = 0; c < 3; c++) cells[at + c] += 0.8 * colour[c] * (1 - cells[at + c]);   // screen blend at 80% opacity
					}
				}
			}
		}
		const sigma = blur / K, box = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));   // three boxes of this radius have the same spread as a gaussian of that sigma
		for (let pass = 0; pass < 3; pass++) { blurAxis(cells, lw, lh, box, true); blurAxis(cells, lw, lh, box, false); }
	}

	// Enlarge smoothly into the picture, leaving the overhang behind
	const xi = new Int32Array(W), xw = new Float32Array(W);
	for (let x = 0; x < W; x++) { const f = Math.min(lw - 1, Math.max(0, (m + x + 0.5) / cw - 0.5)); xi[x] = Math.min(lw - 2, Math.floor(f)); xw[x] = f - xi[x]; }
	for (let y = 0; y < H; y++) {
		const f = Math.min(lh - 1, Math.max(0, (m + y + 0.5) / ch - 0.5)), y0 = Math.min(lh - 2, Math.floor(f)), wy = f - y0;
		for (let x = 0; x < W; x++) {
			const i00 = (y0 * lw + xi[x]) * 3, i10 = i00 + 3, i01 = i00 + lw * 3, i11 = i01 + 3, wx = xw[x], o = (y * W + x) * 3;
			for (let c = 0; c < 3; c++) {
				const v = (cells[i00 + c] * (1 - wx) + cells[i10 + c] * wx) * (1 - wy) + (cells[i01 + c] * (1 - wx) + cells[i11 + c] * wx) * wy;
				out[o + c] = Math.round(Math.min(1, Math.max(0, v)) * 255);
			}
		}
	}

	return out;
}

// CubicGradient: the library's own stops (so steps and power come out exactly as on the page), laid along a CSS gradient line
function drawCubic({ direction, start, end, steps, power }) {
	const W = WIDTH, H = HEIGHT, out = new Uint8Array(W * H * 3);
	const { stops } = cubicGradient({ direction, start, end, steps, power }), lut = new Uint8Array(1025 * 3);
	for (let i = 0, s = 0; i <= 1024; i++) {   // the stops are straight pieces, so any point between two is a plain mix
		const t = i / 1024;
		while (s < stops.length - 2 && stops[s + 1].t < t) s++;
		const p = stops[s], q = stops[s + 1], f = q.t === p.t ? 0 : Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t)));
		for (let c = 0; c < 3; c++) lut[i * 3 + c] = Math.round(p['rgb'[c]] + (q['rgb'[c]] - p['rgb'[c]]) * f);
	}
	// CSS: the gradient line runs through the centre in direction d, long enough that its ends touch the corners the colours start and end at
	const d = String(direction).trim().toLowerCase(), deg = /^(-?\d+(?:\.\d+)?)deg$/.exec(d);
	let dx = 0, dy = 1;   // CSS's default is "to bottom"
	if (deg) { const a = Number(deg[1]) * Math.PI / 180; dx = Math.sin(a); dy = -Math.cos(a); }
	else if (d.startsWith('to ')) {
		const sides = d.slice(3).split(/\s+/), right = sides.includes('right'), left = sides.includes('left'), bottom = sides.includes('bottom'), top = sides.includes('top');
		if ((right || left) && (top || bottom)) { dx = (right ? 1 : -1) * H; dy = (bottom ? 1 : -1) * W; }   // a corner: the line is square to the box's other diagonal
		else if (right || left) { dx = right ? 1 : -1; dy = 0; }
		else if (top || bottom) { dx = 0; dy = bottom ? 1 : -1; }
	}
	const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
	const span = Math.abs(W * dx) + Math.abs(H * dy);
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const t = Math.min(1, Math.max(0, 0.5 + ((x + 0.5 - W / 2) * dx + (y + 0.5 - H / 2) * dy) / span)), i = Math.round(t * 1024) * 3, o = (y * W + x) * 3;
		out[o] = lut[i]; out[o + 1] = lut[i + 1]; out[o + 2] = lut[i + 2];
	}
	return out;
}

// PNG: signature, header, one compressed data chunk, end
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (bytes) => { let c = 0xffffffff; for (const v of bytes) c = CRC_TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
	const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
	view.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
	out.set(data, 8); view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
	return out;
}
export async function encodePng(rgbPixels, w = WIDTH, h = HEIGHT) {
	const raw = new Uint8Array((w * 3 + 1) * h);
	for (let y = 0; y < h; y++) {   // filter type 0 (none): in tests it deflates about four times faster than the subtracting filters, for a file only 15% bigger
		raw[y * (w * 3 + 1)] = 0; raw.set(rgbPixels.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
	}
	const compressed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
	const head = new Uint8Array(13), hv = new DataView(head.buffer); hv.setUint32(0, w); hv.setUint32(4, h); head[8] = 8; head[9] = 2;   // 8 bits, RGB
	const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', compressed), chunk('IEND', new Uint8Array(0))];
	const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
	for (const p of parts) { png.set(p, at); at += p.length; }
	return png;
}

export const renderPng = (state) => encodePng(drawPixels(state));
