import { S }      from './state.js';
import { THEMES, FIRE_PRESETS, FIRE_DEFAULT } from './constants.js';

// ── CSS variable helpers ───────────────────────────────────────────────────
export function rgba(hex, a) {
	const r = parseInt(hex.slice(1, 3), 16);
	const g = parseInt(hex.slice(3, 5), 16);
	const b = parseInt(hex.slice(5, 7), 16);
	return `rgba(${r},${g},${b},${a})`;
}

// ── Gradient computation ───────────────────────────────────────────────────
// A saved or restored value can be anything (a blank slider, an old backup): a bad one must not stop a chat from opening
// A chat's saved background can come from a restored backup, so every value is checked before it reaches a number field or the page
const HEX6 = /^#[0-9a-f]{6}$/i, DIR_RE = /^to (top|bottom|left|right)( (left|right|top|bottom))?$/;
export function cleanBg(bg, themeEnd = '#002233') {
	const b = bg && typeof bg === 'object' ? bg : {};
	const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
	return {
		endColor:   typeof b.endColor === 'string' && HEX6.test(b.endColor) ? b.endColor : themeEnd,
		startColor: typeof b.startColor === 'string' && HEX6.test(b.startColor) ? b.startColor : '#000000',
		power:      num(b.power, 0.3, 6, 2.5),
		steps:      Math.round(num(b.steps, 2, 64, 20)),
		direction:  typeof b.direction === 'string' && DIR_RE.test(b.direction) ? b.direction : 'to bottom right',
	};
}

export function computeGrad(endColor, power = 2.5, steps = 20, direction = 'to bottom right', startColor = '#000000') {
	const plain = `linear-gradient(${direction},${startColor},${endColor})`;
	if (!S.cubicGradFn) return plain;
	try { return S.cubicGradFn({ direction, start: startColor, end: endColor, steps, power }).css; }
	catch (e) { console.warn('[theme] gradient fallback:', e.message); return plain; }
}

// ── FireStorm background ───────────────────────────────────────────────────
// sess.bg = { type: 'firestorm', fire: { preset, seed?, intensity } } switches a chat from the gradient to FireStorm.
export const isFire = bg => bg?.type === 'firestorm';

// The saved settings with every value checked, so a damaged entry falls back to the defaults
export function fireSettings(bg) {
	const f = bg?.fire || {};
	const preset = Object.hasOwn(FIRE_PRESETS, f.preset) ? f.preset : FIRE_DEFAULT.preset;
	const intensity = Number.isFinite(f.intensity) ? Math.min(1, Math.max(0.2, f.intensity)) : FIRE_DEFAULT.intensity;
	return { preset, intensity, seed: typeof f.seed === 'string' || Number.isFinite(f.seed) ? f.seed : '' };
}

// The options for fireStorm() for a chat
export function fireOptions(bg, themeId, sessId) {
	const { preset, seed } = fireSettings(bg);
	const th = THEMES[themeId] || THEMES.void, p = FIRE_PRESETS[preset];
	const colors = preset === 'theme' ? { from: th.gradEnd, to: th.primary } : { from: p.from, to: p.to };
	return { direction: p.direction, steps: p.steps, chaos: p.chaos, smoothing: p.smoothing, ...colors, seed: String(seed || sessId || 'chatrooms') };
}

let fireOn = null, fireKey = '', fireTimer = 0;   // the running destroy function, what it was drawn from, and the pending hide

function setFire(bg, themeId, sessId, animate) {
	const layer = document.getElementById('fireBg'); if (!layer) return;
	clearTimeout(fireTimer);
	if (!isFire(bg) || !S.fireFn) {
		layer.style.opacity = '0';
		// remove the layer once it has faded out (a later call for another chat must not cancel this without redoing it)
		if (fireOn) fireTimer = setTimeout(() => { fireOn?.(); fireOn = null; fireKey = ''; }, animate ? 480 : 0);
		return;
	}
	const { intensity } = fireSettings(bg), opts = fireOptions(bg, themeId, sessId), key = JSON.stringify(opts);
	if (key !== fireKey) {
		try { fireOn?.(); fireOn = S.fireFn({ ...opts, target: layer }); fireKey = key; }
		catch (e) { console.warn('[theme] FireStorm unavailable:', e.message); fireOn = null; fireKey = ''; layer.style.opacity = '0'; return; }
	}
	layer.style.opacity = String(intensity);
}

// ── Gradient layers ────────────────────────────────────────────────────────
// Two layers cross-fade: the incoming one is raised above and fades in, then the old one is hidden.
let gen = 0, fadeTimer = 0;
function paintGradient(grad, animate) {
	const l = { 1: document.getElementById('gradBg1'), 2: document.getElementById('gradBg2') };
	if (!l[1] || !l[2]) return;
	const curN = S.gradActive === 2 ? 2 : 1, nxtN = curN === 1 ? 2 : 1, cur = l[curN], nxt = l[nxtN];
	clearTimeout(fadeTimer); const my = ++gen;
	// a fade still in flight ends right now, so the layer that was fading in is the current one
	cur.style.transition = 'none'; cur.style.opacity = '1';
	if (!animate) {
		cur.style.background = grad; cur.style.zIndex = '2';
		nxt.style.transition = 'none'; nxt.style.opacity = '0'; nxt.style.zIndex = '1';
		return;
	}
	cur.style.zIndex = '1';
	nxt.style.transition = 'none'; nxt.style.opacity = '0'; nxt.style.zIndex = '2'; nxt.style.background = grad;
	void nxt.offsetWidth;                       // commit opacity 0 before the fade starts
	nxt.style.transition = ''; nxt.style.opacity = '1';
	S.gradActive = nxtN;
	fadeTimer = setTimeout(() => { if (gen !== my) return; cur.style.transition = 'none'; cur.style.opacity = '0'; }, 480);
}

// ── Theme application ──────────────────────────────────────────────────────
export function applyTheme(themeId, sess = null, animate = true) {
	const th  = THEMES[themeId] || THEMES.void;
	const root = document.documentElement;
	root.style.setProperty('--tp',  th.primary);
	root.style.setProperty('--ts',  th.secondary);
	root.style.setProperty('--ta',  th.accent);
	root.style.setProperty('--tb',  rgba(th.primary, .12));
	root.style.setProperty('--tbh', rgba(th.primary, .28));
	root.style.setProperty('--tbg', rgba(th.primary, .11));
	root.style.setProperty('--tbb', rgba(th.primary, .18));
	root.style.setProperty('--tg',  rgba(th.primary, .25));

	const cb = cleanBg(sess?.bg, th.gradEnd);
	const bgE = cb.endColor, bgSt = cb.startColor, bgP = cb.power, bgS = cb.steps, bgDir = cb.direction;
	// The gradient always sits under FireStorm, so a chat still has a background if FireStorm cannot run
	paintGradient(computeGrad(bgE, bgP, bgS, bgDir, bgSt), animate);
	setFire(sess?.bg, themeId, sess?.id, animate);
}

// ── Direction picker grid ──────────────────────────────────────────────────
export const DIR_GRID = [
	['to top left',     '↖'], ['to top',    '↑'], ['to top right',     '↗'],
	['to left',         '←'],  null,               ['to right',         '→'],
	['to bottom left',  '↙'], ['to bottom', '↓'], ['to bottom right',  '↘'],
];

export function makeDirGrid(cur) {
	return DIR_GRID.map(d =>
		d === null
			? '<div style="width:36px;height:36px"></div>'
			: `<button class="bg-dir-btn${d[0] === cur ? ' active' : ''}" onclick="App.setBgDir('${d[0]}')" title="${d[0]}">${d[1]}</button>`,
	).join('');
}
