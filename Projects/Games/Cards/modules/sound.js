// ── Sound and vibration ──────────────────────────────────────────────
// Made on the spot with Web Audio, so there are no files to load. One button mutes both.
const KEY = 'getaway.muted';
let muted = false, ctx = null;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export const isMuted = () => muted;
export function toggleMuted() {
	muted = !muted;
	try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch {}
	return muted;
}
// Browsers only allow sound after a tap or key press, so the audio is opened on the first one.
export function unlock() {
	const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
	if (!AC) return;
	try { ctx ??= new AC(); if (ctx.state === 'suspended') ctx.resume(); } catch {}
}
function tone(freq, start, length, { type = 'sine', volume = 0.12, to = freq } = {}) {
	const t = ctx.currentTime + start, osc = ctx.createOscillator(), gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freq, t);
	osc.frequency.exponentialRampToValueAtTime(to, t + length);
	gain.gain.setValueAtTime(volume, t);
	gain.gain.exponentialRampToValueAtTime(0.001, t + length);
	osc.connect(gain).connect(ctx.destination);
	osc.start(t); osc.stop(t + length);
}
const SOUNDS = {
	play:   () => tone(520, 0, 0.06, { type: 'triangle', to: 260 }),
	cut:    () => { tone(180, 0, 0.22, { type: 'sawtooth', to: 60, volume: 0.16 }); tone(900, 0, 0.08, { type: 'square', to: 300, volume: 0.08 }); },
	pickup: () => [0, 0.07, 0.14].forEach((d, i) => tone(300 - i * 50, d, 0.08, { type: 'triangle' })),
	turn:   () => { tone(660, 0, 0.12); tone(880, 0.1, 0.18); },
	win:    () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.11, 0.22)),
	lose:   () => [392, 330, 262].forEach((f, i) => tone(f, i * 0.18, 0.3, { type: 'triangle' })),
};
const BUZZ = { turn: 60, cut: [30, 40, 30], lose: 200 };

export function play(name, { buzz = false } = {}) {
	if (muted) return;
	if (buzz && BUZZ[name]) try { navigator.vibrate?.(BUZZ[name]); } catch {}
	if (ctx?.state === 'running') SOUNDS[name]?.();
}
