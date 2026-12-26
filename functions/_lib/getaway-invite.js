// functions/_lib/getaway-invite.js
// Getaway invite links: the inviter's stats travel in the link (?by=...), signed by the server so they cannot be
// made up, and are drawn into the link's preview picture.
import { GLYPHS, ALPHA } from './getaway-font.js';
import { encodePng } from './gradient-image.js';

export const WIDTH = 600, HEIGHT = 315;
export const validRoom = (room) => typeof room === 'string' && /^getaway-[a-z0-9]{1,16}$/.test(room);

// ── the signed stats ─────────────────────────────────────────────────
const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hmac = (key) => crypto.subtle.importKey('raw', enc.encode('getaway-invite.v1.' + key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export async function signStats({ name, rank, points, wins, games }, key) {
	const body = b64(enc.encode(JSON.stringify([String(name).slice(0, 20), rank | 0, points | 0, wins | 0, games | 0])));
	return body + '.' + b64(new Uint8Array(await crypto.subtle.sign('HMAC', await hmac(key), enc.encode(body))));
}
export async function readStats(token, key) {
	try {
		if (!key || typeof token !== 'string' || token.length > 300) return null;
		const [body, mac] = token.split('.');
		if (!await crypto.subtle.verify('HMAC', await hmac(key), unb64(mac), enc.encode(body))) return null;
		const [name, rank, points, wins, games] = JSON.parse(new TextDecoder().decode(unb64(body)));
		return { name, rank, points, wins, games };
	} catch { return null; }
}

// ── the preview tags ─────────────────────────────────────────────────
export function inviteMeta(origin, room, by, stats) {
	const url = `${origin}/Projects/Games/Cards/?room=${room}` + (stats ? `&by=${by}` : '');
	const title = stats ? `${stats.name} invites you to a game of Getaway` : 'You are invited to a game of Getaway';
	const description = !stats ? 'Open the link to join the room. No account needed.'
		: stats.rank ? `Rank ${stats.rank} on the leaderboard with ${stats.points} points. Open the link to join, no account needed.`
		: 'Open the link to join the room. No account needed.';
	const tags = { 'og:title': title, 'og:description': description, 'og:url': url };
	if (stats) Object.assign(tags, { 'og:image': `${origin}/api/getaway-card?by=${by}`, 'og:image:width': String(WIDTH), 'og:image:height': String(HEIGHT) });
	return { title, description, url, tags, named: { 'twitter:card': 'summary_large_image', robots: 'noindex, nofollow' } };
}

// ── the picture ──────────────────────────────────────────────────────
let alphaPromise = null;
const alpha = () => alphaPromise ??= new Response(new Blob([Uint8Array.from(atob(ALPHA), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer().then((b) => new Uint8Array(b));

export const drawable = (name) => Array.from(String(name)).filter((c) => GLYPHS.big[c]).join('').trim();
const widthOf = (set, text) => Array.from(text).reduce((w, c) => w + (GLYPHS[set][c]?.[0] || 0), 0);

export async function renderCard({ name, rank, points, wins, games }) {
	const data = await alpha(), px = new Uint8Array(WIDTH * HEIGHT * 3);
	const blend = (x, y, [r, g, b], a) => {
		if (x < 0 || y < 0 || x >= WIDTH || y >= HEIGHT || a <= 0) return;
		const i = (y * WIDTH + x) * 3;
		px[i] += (r - px[i]) * a; px[i + 1] += (g - px[i + 1]) * a; px[i + 2] += (b - px[i + 2]) * a;
	};
	// background: dark to teal, top left to bottom right
	for (let y = 0, i = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++, i += 3) {
		const t = ((x / WIDTH + y / HEIGHT) / 2) ** 2;
		px[i] = 0; px[i + 1] = 10 + 66 * t; px[i + 2] = 18 + 92 * t;
	}
	const text = (set, str, x, y, color) => {
		for (const c of str) {
			const g = GLYPHS[set][c]; if (!g) continue;
			const [adv, ox, oy, w, h, at] = g;
			for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) blend(x + ox + k, y + oy + j, color, data[at + j * w + k] / 255);
			x += adv;
		}
	};
	// a rounded playing card, turned by `deg` around its centre
	const card = (cx, cy, deg, suit, red) => {
		const w = 104, h = 148, r = 12, a = deg * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
		const paint = red ? [209, 41, 61] : [28, 31, 38], g = GLYPHS.suit[suit], [, , , gw, gh, at] = g;
		for (let y = cy - 100; y < cy + 100; y++) for (let x = cx - 100; x < cx + 100; x++) {
			const u = (x - cx) * cos + (y - cy) * sin, v = -(x - cx) * sin + (y - cy) * cos;
			const du = Math.max(Math.abs(u) - (w / 2 - r), 0), dv = Math.max(Math.abs(v) - (h / 2 - r), 0);
			const inside = Math.min(1, Math.max(0, r - Math.hypot(du, dv) + 0.5));
			if (!inside) continue;
			blend(x, y, [242, 238, 226], inside);
			const gx = Math.round(u + gw / 2), gy = Math.round(v + gh / 2);
			if (gx >= 0 && gy >= 0 && gx < gw && gy < gh) blend(x, y, paint, data[at + gy * gw + gx] / 255);
		}
	};
	card(466, 103, -14, '♥', true); card(540, 118, 9, '♠', false);

	const cyan = [0, 255, 255], white = [238, 242, 250], dim = [150, 172, 196];
	text('small', 'Getaway', 36, 28, cyan);
	let shown = drawable(name) || 'A friend';
	if (widthOf('big', shown) > 370) { while (widthOf('big', shown + '...') > 370) shown = shown.slice(0, -1); shown += '...'; }
	text('big', shown, 36, 70, white);
	text('small', 'invites you to play', 36, 130, dim);
	const stats = [[rank ? '#' + rank : '-', 'leaderboard rank'], [String(points), 'points'], [`${wins} / ${games}`, 'games escaped']];
	stats.forEach(([value, label], n) => {
		const x = 36 + n * 186;
		for (let y = 200; y < 290; y++) for (let k = x - 4; k < x + 170; k++) blend(k, y, [255, 255, 255], 0.06);
		text('big', value, x + 10, 204, n ? white : cyan);
		text('small', label, x + 10, 258, dim);
	});
	return encodePng(px, WIDTH, HEIGHT);
}
