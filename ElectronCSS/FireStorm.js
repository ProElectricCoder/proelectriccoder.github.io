/*
ElectronCSS - FireStorm v7.1.0
Generates randomized trapezoidal color strips across a container to create a chaotic dynamic flame/energy backdrop.
 • One SVG of polygons with a single CSS blur (no per-strip DOM layers, no backdrop-filter).
 • Accepts any CSS color: hex, named, rgb(), hsl(), oklch(), var(--x), with alpha.
 • Supports deterministic rendering with optional seeds.
 • Sits behind existing content, and the returned function removes every trace of it.
*/
// SPDX-License-Identifier: MIT

const SVG_NS = 'http://www.w3.org/2000/svg';
const BODY_ID = 'electroncss-firestorm';

// Active instance per container, so a new call cleanly replaces the old one
const instances = new WeakMap();

// FNV-1a hash feeding mulberry32: the same seed always gives the same layout
function seededRandom(seed) {
	let state = 2166136261;
	for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
	return () => {
		state = (state + 0x6D2B79F5) | 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// Which way the colors progress across the container, from a CSS gradient direction
function parseDirection(direction) {
	const dir = String(direction).toLowerCase().trim();
	if (dir.endsWith('deg')) {
		const deg = ((parseFloat(dir) % 360) + 360) % 360;
		return {
			vertical: deg <= 45 || deg > 315 || (deg > 135 && deg <= 225),
			reverse: deg <= 45 || deg > 225
		};
	}
	const vertical = dir.includes('top') || dir.includes('bottom');
	return {
		vertical,
		reverse: vertical ? !dir.includes('bottom') : dir.includes('left')
	};
}

function resolveContainer(target) {
	if (target === 'body' || target === document.body) {
		let layer = document.getElementById(BODY_ID);
		if (!layer) {
			layer = document.createElement('div');
			layer.id = BODY_ID;
			layer.style.cssText = 'position:fixed;inset:0;z-index:-1;pointer-events:none';
			document.body.prepend(layer);
		}
		return { container: layer, owned: true };
	}
	const container = typeof target === 'string' ? document.querySelector(target) : target;
	if (!container) throw new Error(`FireStorm: target "${target}" not found`);
	return { container, owned: false };
}

// The layout alone, with no DOM: one strip per step, each with its four corners (in the 0..100 viewBox the SVG uses)
// and `mix`, how far its colour sits from `from` towards `to` (0 to 1). fireStorm() draws exactly this, and anything
// else that needs the same layout (a server drawing a preview picture, say) can call it. The same seed gives the same strips.
export function fireStormLayout({ direction = 'to right', steps = 8, chaos = 0.6, seed } = {}) {
	const { vertical, reverse } = parseDirection(direction);
	const seeded = seed != null && seed !== '';
	const random = seeded ? seededRandom(seed) : Math.random;
	const count = Math.max(1, Math.round(steps) || 1);
	const mid = (count - 1) / 2;
	// Horizontal drift of an edge over half the container, for a tilt of up to ±10° × chaos
	const tilt = () => Math.tan((random() - 0.5) * 20 * chaos * Math.PI / 180) * 50;
	const strips = [];

	for (let i = 0; i < count; i++) {
		// Seeded: colors run from the sides to the middle. Unseeded: random per strip.
		const mix = seeded ? (mid ? 1 - Math.abs(i - mid) / mid : 0) : random();
		const a = tilt();
		const b = tilt();
		const slot = reverse ? count - 1 - i : i;   // where the strip sits across the container
		const width = 100 / count * (1 + random() * 0.3 * chaos); // overlap for blending

		// Leading and trailing edges, tilted from top to bottom and extended past the box into the blur margin.
		// The outermost strips reach well beyond the container so a tilt can never leave a gap at the border.
		const tilted = (x, cross) => x + a + (b - a) * cross / 100;
		const lead = slot === 0 ? -100 : slot / count * 100;
		const trail = slot === count - 1 ? 200 : slot / count * 100 + width;
		const corners = [
			[tilted(lead, -50), -50],
			[tilted(trail, -50), -50],
			[tilted(trail, 150), 150],
			[tilted(lead, 150), 150]
		];
		strips.push({ points: corners.map(([x, y]) => vertical ? [y, x] : [x, y]), mix });
	}
	return strips;
}

export function fireStorm({
	direction = 'to right',
	from,
	to,
	start,
	end,
	steps = 8,
	chaos = 0.6,
	seed,
	target = 'body',
	smoothing = 12
} = {}) {
	const colorFrom = from || start || '#ff0';
	const colorTo = to || end || '#f00';
	for (const color of [colorFrom, colorTo]) {
		if (!CSS.supports('color', color)) throw new Error(`FireStorm: invalid color "${color}"`);
	}

	let { container, owned } = resolveContainer(target);
	if (instances.has(container)) {
		instances.get(container)();
		// Removing the old background removed the body layer too, so make a fresh one
		({ container, owned } = resolveContainer(target));
	}

	// Anchor the background to the container without losing its inline styles
	const { position, isolation } = container.style;
	if (!owned) {
		if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
		container.style.isolation = 'isolate'; // keeps z-index:-1 inside the container
	}

	const wrapper = document.createElement('div');
	wrapper.className = 'firestorm-visual-wrapper';
	wrapper.setAttribute('aria-hidden', 'true');
	wrapper.style.cssText = 'position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden;border-radius:inherit';

	// The blurred layer overhangs the wrapper, so the blur never fades the visible edges
	const blur = Math.max(0, smoothing) || 0;
	const layer = document.createElement('div');
	layer.style.cssText = `position:absolute;inset:${-blur * 3}px;padding:${blur * 3}px;box-sizing:border-box`;
	layer.style.background = `linear-gradient(${direction}, ${colorFrom}, ${colorTo} 50%, ${colorFrom})`;
	if (blur) layer.style.filter = `blur(${blur}px)`;

	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('viewBox', '0 0 100 100');
	svg.setAttribute('preserveAspectRatio', 'none');
	svg.style.cssText = 'display:block;width:100%;height:100%;overflow:visible';

	for (const { points, mix } of fireStormLayout({ direction, steps, chaos, seed })) {
		const strip = document.createElementNS(SVG_NS, 'polygon');
		strip.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
		strip.style.cssText = 'mix-blend-mode:screen;opacity:0.8';
		strip.style.fill = `color-mix(in srgb, ${colorTo} ${mix * 100}%, ${colorFrom})`;
		svg.append(strip);
	}

	layer.append(svg);
	wrapper.append(layer);
	container.prepend(wrapper);

	const destroy = () => {
		if (instances.get(container) !== destroy) return;
		instances.delete(container);
		wrapper.remove();
		if (owned) container.remove();
		else Object.assign(container.style, { position, isolation });
	};
	instances.set(container, destroy);
	return destroy;
}
