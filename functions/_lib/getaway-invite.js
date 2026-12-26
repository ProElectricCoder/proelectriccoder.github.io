// functions/_lib/getaway-invite.js
// Getaway invite links: the inviter's stats travel in the link (?by=...), signed by the server so they cannot be
// made up, and are drawn into the link's preview picture.
import { GLYPHS, ALPHA } from './getaway-font.js';
import { SCENE } from './getaway-scene.js';
import { rankFor } from '../../Projects/Games/Cards/modules/ranks.js';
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
		: stats.rank ? `${rankFor(stats.points).name}, number ${stats.rank} on the leaderboard with ${stats.points} points. Open the link to join, no account needed.`
		: 'Open the link to join the room. No account needed.';
	const tags = { 'og:title': title, 'og:description': description, 'og:url': url };
	if (stats) Object.assign(tags, { 'og:image': `${origin}/api/getaway-card?v=5&by=${by}`, 'og:image:width': String(WIDTH), 'og:image:height': String(HEIGHT) });
	return { title, description, url, tags, named: { 'twitter:card': 'summary_large_image', robots: 'noindex, nofollow' } };
}

// ── the picture ──────────────────────────────────────────────────────
const inflate = async (text) => new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
let alphaPromise = null, scenePromise = null;
const alpha = () => alphaPromise ??= inflate(ALPHA);
const scene = () => scenePromise ??= inflate(SCENE);

export const drawable = (name) => Array.from(String(name)).filter((c) => GLYPHS.big[c]).join('').trim();
const widthOf = (set, text) => Array.from(text).reduce((w, c) => w + (GLYPHS[set][c]?.[0] || 0), 0);

// The picture is a hand of cards on a dark table. The front card is the inviter's: its face is their leaderboard rank.
// Everything that never changes is pre-drawn (tools/build-getaway-card.js); only the name and numbers are added here.
export async function renderCard({ name, rank, points, wins, games }) {
	const data = await alpha(), px = (await scene()).slice();
	const text = (set, str, x, y, [r, g, b]) => {
		for (const c of str) {
			const glyph = GLYPHS[set][c]; if (!glyph) continue;
			const [adv, ox, oy, w, h, at] = glyph;
			for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) {
				const a = data[at + j * w + k] / 255, col = x + ox + k, row = y + oy + j;
				if (!a || col < 0 || col >= WIDTH || row < 0 || row >= HEIGHT) continue;
				const i = (row * WIDTH + col) * 3;
				px[i] += (r - px[i]) * a; px[i + 1] += (g - px[i + 1]) * a; px[i + 2] += (b - px[i + 2]) * a;
			}
			x += adv;
		}
	};
	// centred on the front card
	const onCard = (set, str, y, color) => text(set, str, Math.round(476 - widthOf(set, str) / 2), y, color);

	const ink = [22, 27, 36], grey = [92, 98, 112], white = [240, 244, 250], dim = [146, 178, 190];
	if (rank) {
		const big = widthOf('huge', '#' + rank) <= 122;
		onCard(big ? 'huge' : 'name', '#' + rank, big ? 103 : 118, ink);
		onCard('small', 'leaderboard', 192, grey);
	} else {
		onCard('suit', '♠', 104, ink);
		onCard('small', 'new player', 192, grey);
	}

	// the biggest size at which the whole name fits, cut short only if none does
	let shown = drawable(name) || 'A friend';
	const room = 304, [set, y] = [['name', 93], ['big', 103], ['mid', 110]].find(([s]) => widthOf(s, shown) <= room) || ['mid', 110];
	if (widthOf(set, shown) > room) { while (widthOf(set, shown + '...') > room) shown = shown.slice(0, -1); shown += '...'; }
	text(set, shown, 36, y, white);

	// the rank, after "invites you to play"
	if (games) {
		const { suit, value } = rankFor(points), x = 36 + widthOf('small', 'invites you to play') + 16;
		text('pip', suit, x, 158, suit === '♥' || suit === '♦' ? [240, 86, 106] : white);
		text('small', value, x + widthOf('pip', suit) + 3, 164, [0, 255, 255]);
	}

	if (games) {
		const stats = [[String(points), 'points'], [`${wins} of ${games}`, 'games escaped']];
		// each column is as wide as its widest line; long numbers get the smaller size so they stay clear of the cards
		const width = (set) => stats.map(([value, label]) => Math.max(widthOf(set, value), widthOf('small', label)));
		const set = width('big').reduce((a, b) => a + b + 24) <= 320 ? 'big' : 'mid';
		let at = 36;
		width(set).forEach((w, n) => {
			const [value, label] = stats[n];
			text(set, value, at, set === 'big' ? 222 : 229, white);
			text('small', label, at, 271, dim);
			at += w + (set === 'big' ? 40 : 24);
		});
	} else text('small', 'No games on the leaderboard yet', 36, 250, dim);
	return encodePng(px, WIDTH, HEIGHT);
}
