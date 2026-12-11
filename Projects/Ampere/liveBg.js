// Animated backgrounds for Ampere, drawn on one <canvas> behind the page. No pictures, no network.
// startLiveBackground(canvas, { style, color }) returns { stop(), set(options) }.
// Styles: 'dots' (a grid of dots that swells in waves and around the mouse), 'network' (drifting points joined by lines),
// 'drift' (soft glowing blobs).
//
// Everyone sees the same picture at the same moment: every position is a pure function of the real clock (Date.now),
// drawn in a fixed 1600 x 900 world that is scaled to fill the window, so screen size does not change the pattern.
// Only the mouse effect is personal. It pauses while the tab is hidden and draws one still picture when the system asks for reduced motion.
export const LIVE_STYLES = [['dots', 'Dot grid (reacts to the mouse)'], ['network', 'Network'], ['drift', 'Soft glow']];

const WORLD_W = 1600, WORLD_H = 900;

const hexToRgb = (hex) => {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
	const n = m ? parseInt(m[1], 16) : 0x6ea8ff;
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
// Small seeded random numbers: the same list for everybody
function mulberry32(seed) {
	return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const TAU = Math.PI * 2;
// A wandering point: two slow sine waves on each axis, with periods between about 1 and 3 minutes
function makeWalkers(count, seed) {
	const rnd = mulberry32(seed), per = () => TAU / (60000 + rnd() * 120000);
	return Array.from({ length: count }, () => ({ ax: 0.34 + rnd() * 0.12, bx: 0.06 + rnd() * 0.06, wx: per(), vx: per() * 2.3, px: rnd() * TAU, qx: rnd() * TAU,
		ay: 0.34 + rnd() * 0.12, by: 0.06 + rnd() * 0.06, wy: per(), vy: per() * 2.1, py: rnd() * TAU, qy: rnd() * TAU }));
}
const WALKERS = makeWalkers(72, 20261211);
const BLOBS = makeWalkers(6, 7).map((b, i) => ({ ...b, r: 0.2 + (i % 3) * 0.06 }));
const walk = (p, t) => [WORLD_W * (0.5 + p.ax * Math.sin(p.wx * t + p.px) + p.bx * Math.sin(p.vx * t + p.qx)), WORLD_H * (0.5 + p.ay * Math.sin(p.wy * t + p.py) + p.by * Math.sin(p.vy * t + p.qy))];

export function startLiveBackground(canvas, options = {}) {
	const ctx = canvas.getContext('2d');
	let { style = 'dots', color = '#6ea8ff' } = options;
	let rgb = hexToRgb(color);
	let w = 0, h = 0, scale = 1, ox = 0, oy = 0, raf = 0, last = 0, stopped = false;
	const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };   // in world units
	const lean = WALKERS.map(() => [0, 0]);                       // how far the mouse has pushed each point (personal, eased so it never jumps)
	let calm = 0, prev = 0;                                       // calm: frames since anything last moved because of the mouse
	const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

	function resize() {
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		w = window.innerWidth; h = window.innerHeight;
		canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
		scale = Math.max(w / WORLD_W, h / WORLD_H);            // fill the window, like a picture set to "cover"
		ox = (w - WORLD_W * scale) / 2; oy = (h - WORLD_H * scale) / 2;
		ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
		if (still) frame();
	}
	const rgba = (a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
	// The part of the world that is on screen
	const view = () => ({ x0: -ox / scale, y0: -oy / scale, x1: (w - ox) / scale, y1: (h - oy) / scale });

	function drawDots(t, dt) {
		const gap = 30, v = view();
		const c0 = Math.floor(v.x0 / gap) - 1, c1 = Math.ceil(v.x1 / gap) + 1, r0 = Math.floor(v.y0 / gap) - 1, r1 = Math.ceil(v.y1 / gap) + 1;
		for (let r = r0; r <= r1; r++) {
			for (let c = c0; c <= c1; c++) {
				const x = c * gap, y = r * gap;
				const wave = (Math.sin(c * 0.35 + t * 0.0012) + Math.sin(r * 0.3 - t * 0.0009) + Math.sin((c + r) * 0.18 + t * 0.0006)) / 3;   // -1…1
				const dx = x - mouse.x, dy = y - mouse.y, d = Math.sqrt(dx * dx + dy * dy);
				const near = d < 170 ? (1 - d / 170) ** 2 : 0;
				const radius = 1.1 + (wave + 1) * 0.9 + near * 3.6;
				ctx.fillStyle = rgba(Math.min(0.9, 0.14 + (wave + 1) * 0.16 + near * 0.6));
				const px = x + (near ? dx / (d || 1) * near * 6 : 0), py = y + (near ? dy / (d || 1) * near * 6 : 0);
				ctx.beginPath(); ctx.arc(px, py, radius, 0, TAU); ctx.fill();
			}
		}
	}
	function drawNetwork(t, dt) {
		const link = 150, ease = 1 - Math.exp(-dt / 110);
		let moving = false;
		const pts = WALKERS.map((p, i) => {
			let [x, y] = walk(p, t);
			const dx = mouse.x - x, dy = mouse.y - y, d = Math.sqrt(dx * dx + dy * dy);
			let tx = 0, ty = 0;
			if (d < 190 && d > 1) { const k = 1 - d / 190, pull = k * k * (3 - 2 * k) * 40; tx = dx / d * pull; ty = dy / d * pull; }   // smooth falloff: points lean towards the mouse (drawing only)
			const o = lean[i]; o[0] += (tx - o[0]) * ease; o[1] += (ty - o[1]) * ease;                                              // and glide there instead of jumping
			if (Math.abs(tx - o[0]) + Math.abs(ty - o[1]) > 0.05) moving = true;
			return [x + o[0], y + o[1]];
		});
		if (moving) calm = 0;
		ctx.lineWidth = 1.2;
		for (let i = 0; i < pts.length; i++) {
			for (let j = i + 1; j < pts.length; j++) {
				const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
				if (d < link) { ctx.strokeStyle = rgba((1 - d / link) * 0.45); ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke(); }
			}
		}
		ctx.fillStyle = rgba(0.75);
		for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x, y, 2.4, 0, TAU); ctx.fill(); }
	}
	function drawDrift(t) {
		const v = view();
		for (const b of BLOBS) {
			const [x, y] = walk(b, t), rad = WORLD_W * b.r;
			const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
			g.addColorStop(0, rgba(0.28)); g.addColorStop(1, rgba(0));
			ctx.fillStyle = g; ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
		}
	}

	function frame(now = prev + 16) {
		const t = Date.now();                                    // real time: the same for everybody
		const dt = Math.min(64, Math.max(1, now - prev)); prev = now;
		const m = 1 - Math.exp(-dt / 70);                        // the mouse position is eased by time, not by frame count
		mouse.x += (mouse.tx - mouse.x) * m; mouse.y += (mouse.ty - mouse.y) * m;
		if (Math.abs(mouse.tx - mouse.x) + Math.abs(mouse.ty - mouse.y) > 0.2) calm = 0;
		const v = view();
		ctx.clearRect(v.x0 - 2, v.y0 - 2, v.x1 - v.x0 + 4, v.y1 - v.y0 + 4);
		if (style === 'network') drawNetwork(t, dt); else if (style === 'drift') drawDrift(t); else drawDots(t, dt);
		calm++;
	}
	function loop(now) {
		if (stopped) return;
		raf = requestAnimationFrame(loop);
		// Smooth (every screen frame) while the mouse is doing something, about 30 frames a second otherwise to save power
		if (document.hidden || (calm > 45 && now - last < 32)) return;
		last = now; frame(now);
	}
	const onMove = (e) => { mouse.tx = (e.clientX - ox) / scale; mouse.ty = (e.clientY - oy) / scale; if (mouse.x < -9000) { mouse.x = mouse.tx; mouse.y = mouse.ty; } };
	const onLeave = () => { mouse.tx = mouse.ty = -9999; mouse.x = mouse.y = -9999; };

	window.addEventListener('resize', resize);
	window.addEventListener('mousemove', onMove, { passive: true });
	document.addEventListener('mouseleave', onLeave);
	resize();
	if (!still) raf = requestAnimationFrame(loop);

	return {
		stop() { stopped = true; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); window.removeEventListener('mousemove', onMove); document.removeEventListener('mouseleave', onLeave); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
		set(o) { if (o.style) style = o.style; if (o.color) { color = o.color; rgb = hexToRgb(color); } if (still) frame(); }
	};
}
