/*
ElectronCSS - CubicGradient v6.1.1
Generates an optimized, eased CSS linear-gradient string and exposes raw SVG/canvas data.
 • Colors: hex (3/4/6/8 digit), rgb()/rgba(), hsl()/hsla(), and in a browser any named CSS color. Anything else throws.
 • Logic: Single-pass generation that only commits stops when the curve deviates.
 • Output: A "smart object" that automatically acts as a CSS string, but contains raw data properties.
*/
// “Created with Gemini 3.1 Pro” - ProElectricCoder
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// "50%" of `scale`, or a plain number
const channel = (text, scale) => text.endsWith('%') ? parseFloat(text) / 100 * scale : parseFloat(text);

// Hex, rgb() and hsl(). Returns { r, g, b, a } on a 0-255 scale, or null when the text is not one of those.
function parseKnownColor(text) {
	const value = String(text).trim();
	let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
	if (m) {
		let h = m[1];
		if (h.length <= 4) h = [...h].map((c) => c + c).join('');
		return {
			r: parseInt(h.slice(0, 2), 16),
			g: parseInt(h.slice(2, 4), 16),
			b: parseInt(h.slice(4, 6), 16),
			a: h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255
		};
	}
	m = /^(rgba?|hsla?)\(([^)]*)\)$/i.exec(value);
	if (!m) return null;
	const parts = m[2].trim().split(/[\s,/]+/).filter(Boolean);
	if (parts.length < 3 || parts.length > 4) return null;
	const alpha = parts.length === 4 ? clamp(channel(parts[3], 1), 0, 1) * 255 : 255;
	let out;
	if (m[1].toLowerCase().startsWith('rgb')) {
		out = { r: channel(parts[0], 255), g: channel(parts[1], 255), b: channel(parts[2], 255) };
	} else {
		const h = (((parseFloat(parts[0]) % 360) + 360) % 360) / 360;
		const sat = clamp(parseFloat(parts[1]) / 100, 0, 1), light = clamp(parseFloat(parts[2]) / 100, 0, 1);
		if (![h, sat, light].every(Number.isFinite)) return null;
		const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat, p = 2 * light - q;
		const hue = (t) => {
			t = (t + 1) % 1;
			return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p);
		};
		out = { r: hue(h + 1 / 3), g: hue(h), b: hue(h - 1 / 3) };
	}
	if (![out.r, out.g, out.b, alpha].every(Number.isFinite)) return null;
	return { r: clamp(Math.round(out.r), 0, 255), g: clamp(Math.round(out.g), 0, 255), b: clamp(Math.round(out.b), 0, 255), a: Math.round(alpha) };
}

function parseColor(input, name) {
	const known = parseKnownColor(input);
	if (known) return known;
	// In a browser, a canvas can resolve color names. Two different starting colors tell a valid name from a rejected one.
	// currentcolor depends on where the result ends up, so it has no fixed value to blend
	if (typeof document !== 'undefined' && !/^currentcolor$/i.test(String(input).trim())) {
		const ctx = document.createElement('canvas').getContext('2d');
		ctx.fillStyle = '#010203';
		ctx.fillStyle = String(input);
		const first = ctx.fillStyle;
		ctx.fillStyle = '#040506';
		ctx.fillStyle = String(input);
		if (first === ctx.fillStyle) {
			const resolved = parseKnownColor(first);
			if (resolved) return resolved;
		}
	}
	throw new Error(`CubicGradient: ${name} "${input}" is not a supported color. Use hex, rgb() or hsl()${typeof document !== 'undefined' ? ', or a CSS color name' : ''}.`);
}

export function cubicGradient({
	direction = "to right",
	start = "#000044",
	end = "#00000000",
	steps = 32,
	power = 3
} = {}) {

	const c1 = parseColor(start, 'start');
	const c2 = parseColor(end, 'end');
	power = Number(power);
	if (!Number.isFinite(power)) throw new Error(`CubicGradient: power must be a number, got "${arguments[0].power}"`);
	steps = Math.max(1, Math.round(Number(steps)) || 1);

	// Helper to calculate exact high-precision state at a specific T
	const getStop = (t) => {
		const eased = Math.pow(t, power);
		return {
			t,
			r: c1.r + (c2.r - c1.r) * eased,
			g: c1.g + (c2.g - c1.g) * eased,
			b: c1.b + (c2.b - c1.b) * eased,
			a: c1.a + (c2.a - c1.a) * eased
		};
	};

	// 1. Generate initial points by dividing 1020
	const maxTheoretical = 1020;
	const increment = Math.round(maxTheoretical / steps) || 1;
	const sortedT = [];
	for (let i = 0; i <= maxTheoretical; i += increment) {
		sortedT.push(i / maxTheoretical);
	}
	if (sortedT[sortedT.length - 1] !== 1) sortedT.push(1);

	const totalCandidates = sortedT.length; // Store the initial evaluation count

	// --- 2. Optimized Single-Pass Generation & Simplification ---
	const optimized = [getStop(sortedT[0])];

	for (let i = 1; i < sortedT.length - 1; i++) {
		const prev = optimized[optimized.length - 1];
		const curr = getStop(sortedT[i]);
		const next = getStop(sortedT[i + 1]);

		const segmentT = (curr.t - prev.t) / (next.t - prev.t);
		
		const isLinear = ['r', 'g', 'b', 'a'].every(ch => {
			const interp = prev[ch] + (next[ch] - prev[ch]) * segmentT;
			// Strict threshold check using floating point accuracy
			return Math.abs(curr[ch] - interp) < 0.5; 
		});

		if (!isLinear) {
			optimized.push(curr);
		}
	}
	
	optimized.push(getStop(sortedT[sortedT.length - 1]));

	// --- 2.5 Dynamic Subdivision (Add stops until total = steps) ---
	const getMidpointError = (stopA, stopB) => {
		const midT = (stopA.t + stopB.t) / 2;
		const actualMid = getStop(midT);
		let maxError = 0;
		['r', 'g', 'b', 'a'].forEach(ch => {
			const linearMid = (stopA[ch] + stopB[ch]) / 2;
			const err = Math.abs(actualMid[ch] - linearMid);
			if (err > maxError) maxError = err;
		});
		return { actualMid, maxError };
	};

	while (optimized.length < steps) {
		let highestError = -1;
		let widest = 0;
		let insertIndex = -1;
		let bestMidpoint = null;

		for (let i = 0; i < optimized.length - 1; i++) {
			const { actualMid, maxError } = getMidpointError(optimized[i], optimized[i + 1]);
			const span = optimized[i + 1].t - optimized[i].t;
			// Where the curve bends most. When segments are equally straight (a linear gradient,
			// or a flat color), the widest one is split, so the stops end up evenly spaced.
			if (maxError > highestError + 1e-9 || (Math.abs(maxError - highestError) <= 1e-9 && span > widest)) {
				highestError = maxError;
				widest = span;
				insertIndex = i + 1;
				bestMidpoint = actualMid;
			}
		}

		if (insertIndex !== -1 && bestMidpoint) {
			optimized.splice(insertIndex, 0, bestMidpoint);
		} else {
			break; // Failsafe
		}
	}

	// --- 3. Final Object Formatting ---
	
	// Map to the exact raw object format requested
	const formattedStops = optimized.map(s => ({
		t: Number(s.t.toFixed(4)),
		r: Math.round(s.r),
		g: Math.round(s.g),
		b: Math.round(s.b),
		a: Math.round(s.a)
	}));

	// Build the CSS string
	const toHex = (c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
	
	const cssStops = formattedStops.map(s => {
		const colorStr = `#${toHex(s.r)}${toHex(s.g)}${toHex(s.b)}${toHex(s.a)}`;
		return `${colorStr} ${(s.t * 100).toFixed(2)}%`;
	});
	
	const cssString = `linear-gradient(${direction}, ${cssStops.join(', ')})`;

	// Return a Smart Object
	return {
		stops: formattedStops,
		totalCandidates: totalCandidates,
		css: cssString,
		
		// The magic method: When JavaScript expects a string, it calls this.
		toString() {
			return this.css;
		}
	};
}
