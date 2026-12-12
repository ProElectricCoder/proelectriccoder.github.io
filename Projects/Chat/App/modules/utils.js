import { S } from './state.js';

// ── DOM ────────────────────────────────────────────────────────────────────
export function el(id) { return document.getElementById(id); }
export { selId } from './selector.js';

// ── String / HTML ──────────────────────────────────────────────────────────
export function escH(s) {
	return String(s)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

// First two characters of a name for an avatar: whole characters (never half an emoji), upper-cased, safe to put in HTML
export function initialsOf(name) { return escH([...String(name ?? '')].slice(0, 2).join('').toUpperCase()); }

// Base64 of UTF-8 text (btoa alone throws for anything outside Latin-1, such as Arabic or emoji room names)
export function b64EncodeText(s) {
	const u8 = new TextEncoder().encode(String(s));
	let bin = ''; for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode(...u8.subarray(i, i + 8192));
	return btoa(bin);
}
// Inverse of b64EncodeText; old invite links used plain btoa(Latin-1), so fall back to that
export function b64DecodeText(b64) {
	const bin = atob(b64), u8 = Uint8Array.from(bin, c => c.charCodeAt(0));
	try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return bin; }
}

// ── Time / size ────────────────────────────────────────────────────────────
export function fmtTime(ts) {
	return new Date(ts).toLocaleTimeString('default', { hour: '2-digit', minute: '2-digit' });
}

export function fmtSz(b) {
	if (b < 1024)     return b + ' B';
	if (b < 1048576)  return (b / 1024).toFixed(1) + ' KB';
	return (b / 1048576).toFixed(1) + ' MB';
}

export function relTime(ts) {
	const d = Date.now() - ts;
	const m = Math.floor(d / 60000);
	const h = Math.floor(d / 3600000);
	if (d < 60000)    return 'now';
	if (d < 3600000)  return m + 'm';
	if (d < 86400000) return h + 'h';
	return new Date(ts).toLocaleDateString('default', { month: 'short', day: 'numeric' });
}

// ── Async ──────────────────────────────────────────────────────────────────
export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Viewport ───────────────────────────────────────────────────────────────
export function isMobile() { return window.innerWidth <= 700; }

// ── Sidebar ────────────────────────────────────────────────────────────────
export function openSidebarUI() {
	el('sidebar')?.classList.add('open');
	el('sidebarBackdrop')?.classList.add('open');
}

export function closeSidebarUI() {
	el('sidebar')?.classList.remove('open');
	el('sidebarBackdrop')?.classList.remove('open');
}

// ── Buffer ↔ Base64 ────────────────────────────────────────────────────────
export function bufB64(ab) {
	const u8 = new Uint8Array(ab);
	let s = '';
	const B = 8192;
	for (let i = 0; i < u8.length; i += B) s += String.fromCharCode(...u8.subarray(i, i + B));
	return btoa(s);
}

export function b64Buf(b64) {
	const bin = atob(b64);
	const u8 = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
	return u8.buffer;
}

// ── Toast ──────────────────────────────────────────────────────────────────
let _toastTmr = null;
export function toast(msg, ms = 3000) {
	const e = el('toast');
	if (!e) return;
	e.textContent = msg;
	e.classList.add('show');
	clearTimeout(_toastTmr);
	_toastTmr = setTimeout(() => e.classList.remove('show'), ms);
}

// ── Wake Lock ──────────────────────────────────────────────────────────────
export async function requestWakeLock() {
	if (!S.wakeLockEnabled || !('wakeLock' in navigator)) return;
	try { S.wakeLockObj = await navigator.wakeLock.request('screen'); }
	catch (e) { console.warn('Wake Lock failed:', e); }
}

export function releaseWakeLock() {
	if (S.wakeLockObj) { S.wakeLockObj.release().catch(() => {}); S.wakeLockObj = null; }
}
