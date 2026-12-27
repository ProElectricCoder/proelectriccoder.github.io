// ── The player's name ────────────────────────────────────────────────
// One name everywhere (cards, chat, lobby, leaderboard, invite link): what is in the name box.
// The box is filled with the name typed before, or the account's name when signed in.
// Left empty by a guest, it becomes Player plus four random hex digits. So does an offensive name.
import { isBadName } from './filter.js';

const KEY = 'getaway.name', CHOSEN = 'getaway.chosenName';
let random = null;

const read = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} };

export function defaultName() {
	if (random) return random;
	const saved = read(KEY);
	if (/^Player[0-9A-F]{4}$/.test(saved)) return random = saved;
	random = 'Player' + crypto.getRandomValues(new Uint16Array(1))[0].toString(16).toUpperCase().padStart(4, '0');
	write(KEY, random);
	return random;
}

// The signed-in account, or null for a guest.
export function account() {
	const u = globalThis.firebase?.auth?.().currentUser;
	return u && !u.isAnonymous ? u : null;
}
export const accountName = () => (account()?.displayName || '').trim().slice(0, 20);
export const chosenName = () => read(CHOSEN);
export const saveName = v => write(CHOSEN, String(v || '').trim().slice(0, 20));
export const cleanName = v => { const s = String(v || '').trim(); return isBadName(s) ? '' : s; };
export const playerName = typed => cleanName(typed) || cleanName(chosenName()) || cleanName(accountName()) || defaultName();
