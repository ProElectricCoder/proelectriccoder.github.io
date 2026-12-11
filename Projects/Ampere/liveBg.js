// Animated backgrounds for Ampere, drawn on one <canvas> behind the page. No pictures, no network.
// startLiveBackground(canvas, { style, color }) returns { stop(), set(options) }.
// Styles: 'dots' (a grid of dots that swells in waves and around the mouse), 'network' (drifting points joined by lines),
// 'drift' (soft glowing blobs). It runs at about 30 frames a second, pauses while the tab is hidden,
// and draws a single still picture when the system asks for reduced motion.
export const LIVE_STYLES = [['dots', 'Dot grid (reacts to the mouse)'], ['network', 'Network'], ['drift', 'Soft glow']];

const hexToRgb = (hex) => {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
	const n = m ? parseInt(m[1], 16) : 0x6ea8ff;
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function startLiveBackground(canvas, options = {}) {
	const ctx = canvas.getContext('2d');
	let { style = 'dots', color = '#6ea8ff' } = options;
	let rgb = hexToRgb(color);
	let w = 0, h = 0, dpr = 1, raf = 0, last = 0, stopped = false;
	const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
	const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
	let points = [], blobs = [];

	function seed() {
		const count = Math.max(24, Math.min(90, Math.round(w * h / 22000)));
		points = Array.from({ length: count }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35 }));
		blobs = Array.from({ length: 6 }, (_, i) => ({ a: Math.random() * 6.28, sp: 0.00006 + Math.random() * 0.00006, rx: 0.15 + Math.random() * 0.3, ry: 0.15 + Math.random() * 0.3, r: 0.18 + Math.random() * 0.14, cx: Math.random(), cy: Math.random(), i }));
	}
	function resize() {
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		w = window.innerWidth; h = window.innerHeight;
		canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		seed();
		if (still) frame(0);
	}
	const rgba = (a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;

	function drawDots(t) {
		const gap = 30, cols = Math.ceil(w / gap) + 1, rows = Math.ceil(h / gap) + 1;
		const ox = (w - (cols - 1) * gap) / 2, oy = (h - (rows - 1) * gap) / 2;
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const x = ox + c * gap, y = oy + r * gap;
				const wave = (Math.sin(c * 0.35 + t * 0.0012) + Math.sin(r * 0.3 - t * 0.0009) + Math.sin((c + r) * 0.18 + t * 0.0006)) / 3;   // -1…1
				const dx = x - mouse.x, dy = y - mouse.y, d = Math.sqrt(dx * dx + dy * dy);
				const near = d < 170 ? (1 - d / 170) ** 2 : 0;
				const radius = 1.1 + (wave + 1) * 0.9 + near * 3.6;
				ctx.fillStyle = rgba(Math.min(0.9, 0.14 + (wave + 1) * 0.16 + near * 0.6));
				const px = x + (near ? dx / (d || 1) * near * 6 : 0), py = y + (near ? dy / (d || 1) * near * 6 : 0);
				ctx.beginPath(); ctx.arc(px, py, radius, 0, 6.2832); ctx.fill();
			}
		}
	}
	function drawNetwork(dt) {
		const link = 135;
		for (const p of points) {
			p.x += p.vx * dt / 16; p.y += p.vy * dt / 16;
			if (p.x < -20) p.x = w + 20; else if (p.x > w + 20) p.x = -20;
			if (p.y < -20) p.y = h + 20; else if (p.y > h + 20) p.y = -20;
			const dx = mouse.x - p.x, dy = mouse.y - p.y, d = Math.sqrt(dx * dx + dy * dy);
			if (d < 160 && d > 1) { p.x += dx / d * 0.35 * dt / 16; p.y += dy / d * 0.35 * dt / 16; }   // points lean towards the mouse
		}
		ctx.lineWidth = 1;
		for (let i = 0; i < points.length; i++) {
			const a = points[i];
			for (let j = i + 1; j < points.length; j++) {
				const b = points[j], d = Math.hypot(a.x - b.x, a.y - b.y);
				if (d < link) { ctx.strokeStyle = rgba((1 - d / link) * 0.45); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
			}
		}
		ctx.fillStyle = rgba(0.75);
		for (const p of points) { ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, 6.2832); ctx.fill(); }
	}
	function drawDrift(t) {
		const size = Math.max(w, h);
		for (const b of blobs) {
			const x = (b.cx + Math.cos(t * b.sp + b.a) * b.rx) * w, y = (b.cy + Math.sin(t * b.sp * 1.3 + b.a) * b.ry) * h;
			const g = ctx.createRadialGradient(x, y, 0, x, y, size * b.r);
			g.addColorStop(0, rgba(0.28)); g.addColorStop(1, rgba(0));
			ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
		}
	}

	function frame(t) {
		mouse.x += (mouse.tx - mouse.x) * 0.18; mouse.y += (mouse.ty - mouse.y) * 0.18;
		ctx.clearRect(0, 0, w, h);
		const dt = Math.min(64, t - last || 16); last = t;
		if (style === 'network') drawNetwork(dt); else if (style === 'drift') drawDrift(t); else drawDots(t);
	}
	function loop(t) {
		if (stopped) return;
		raf = requestAnimationFrame(loop);
		if (document.hidden || t - last < 32) return;   // about 30 frames a second
		frame(t);
	}
	const onMove = (e) => { mouse.tx = e.clientX; mouse.ty = e.clientY; if (mouse.x < -9000) { mouse.x = mouse.tx; mouse.y = mouse.ty; } };
	const onLeave = () => { mouse.tx = mouse.ty = -9999; };

	window.addEventListener('resize', resize);
	window.addEventListener('mousemove', onMove, { passive: true });
	document.addEventListener('mouseleave', onLeave);
	resize();
	if (!still) raf = requestAnimationFrame(loop);

	return {
		stop() { stopped = true; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); window.removeEventListener('mousemove', onMove); document.removeEventListener('mouseleave', onLeave); ctx.clearRect(0, 0, w, h); },
		set(o) { if (o.style) style = o.style; if (o.color) { color = o.color; rgb = hexToRgb(color); } if (still) frame(0); }
	};
}
