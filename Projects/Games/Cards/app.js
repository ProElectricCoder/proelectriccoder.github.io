/**
 * app.js — Getaway (entry point)
 * Wires the setup/lobby/game screens to modules/*.js. Local play never
 * touches Firebase or the network layer; Online play needs both, loaded
 * lazily (see modules/net.js) so a plain Local game never depends on them.
 */
import { S } from './modules/state.js';
import { FB_CFG } from './modules/constants.js';
import { startLocalGame, humanPlayById, stopGame, playLocalAgain } from './modules/game.js';
import * as Sound from './modules/sound.js';
import { isBadName } from './modules/filter.js';
import { setRematch } from './modules/render.js';
import * as UI from './modules/ui.js';
import * as Auth from './modules/auth.js';
import * as Net from './modules/net.js';
import * as Lobby from './modules/lobby.js';
import * as Guest from './modules/guest-client.js';
import * as Chat from './modules/chat.js';
import { ICON } from './modules/icons.js';
import { defaultName, account, accountName, chosenName, saveName, playerName } from './modules/name.js';

// Must come first: the name boxes below ask Firebase who is signed in.
firebase.initializeApp(FB_CFG);

// ── Name boxes ───────────────────────────────────────────────────
const nameBoxes = ['humanNameInput', 'onlineNameInput'].map(id => document.getElementById(id));
let typedName = false;
function fillNames() {
	for (const box of nameBoxes) {
		box.placeholder = accountName() || defaultName();
		if (!typedName) box.value = chosenName() || accountName();
	}
}
for (const box of nameBoxes) box.addEventListener('input', () => {
	typedName = true;
	saveName(box.value);
	for (const other of nameBoxes) if (other !== box) other.value = box.value;
});
fillNames();

// say so while they type, instead of quietly swapping the name
function warnName(box) {
	const warn = document.querySelector(`.name-warn[data-for="${box.id}"]`);
	if (warn) warn.hidden = !isBadName(box.value);
}
for (const id of ['humanNameInput', 'onlineNameInput', 'nameAsk']) {
	const box = document.getElementById(id);
	box.addEventListener('input', () => warnName(box));
}

// A guest who has not given a name is asked for one before joining (it is optional). null means cancelled.
function nameForJoin({ always = false } = {}) {
	const box = document.getElementById('onlineNameInput');
	if (account() || (!always && box.value.trim())) return Promise.resolve(box.value);
	const modal = document.getElementById('nameModal'), form = document.getElementById('nameForm'), input = document.getElementById('nameAsk');
	input.value = box.value;
	warnName(input);
	input.placeholder = defaultName();
	modal.classList.add('open');
	input.focus();
	return new Promise(resolve => {
		const done = value => {
			modal.classList.remove('open');
			form.onsubmit = null;
			document.removeEventListener('keydown', escape);
			if (value !== null) {
				typedName = true;
				saveName(value);
				for (const b of nameBoxes) b.value = value.trim();
			}
			resolve(value);
		};
		const escape = e => { if (e.key === 'Escape') done(null); };
		document.addEventListener('keydown', escape);
		form.onsubmit = e => { e.preventDefault(); done(input.value); };
		document.getElementById('nameCancel').onclick = () => done(null);
	});
}
import * as RoomDirectory from './modules/room-directory.js';
import * as QuickMatch from './modules/quickmatch.js';
import * as Score from './modules/score.js';
import * as Tips from './modules/tips.js';

let onlineRole = null; // 'host' | 'guest' | null — who I am in the current online session

window.CardsApp = {
	// ── In-game ──────────────────────────────────────────────────────
	humanPlay(cardId) {
		if (S.mode === 'guest') Guest.sendGuestMove(cardId);
		else humanPlayById(cardId);
	},
	openRules() { UI.toggleRules(true); },
	openBoard() { Score.openBoard(); },
	openStats() { Score.openStats(); },
	closeStats() { Score.closeStats(); },
	hideTip() { Tips.hide(); },
	stopTips() { Tips.stop(); },
	setSeats(n) { if (onlineRole === 'host') Lobby.setSeats(n); },
	setBots(level) { if (onlineRole === 'host') Lobby.setHard(level === 'hard'); },
	closeBoard() { Score.closeBoard(); },
	closeRules() { UI.toggleRules(false); },
	newGame() {
		QuickMatch.cancel();
		stopGame();
		Guest.forgetSeat();
		showRejoin();
		if (onlineRole === 'host') Lobby.leaveHostedRoom(); else if (onlineRole) Net.disconnectNet();
		onlineRole = null;
		UI.showSetupScreen();
	},
	// Same table again: the host deals to everyone still in the room; against bots, the same settings.
	playAgain() {
		if (onlineRole === 'guest') return;   // the host deals
		document.getElementById('gameOverModal')?.classList.remove('open');
		setRematch('');
		if (onlineRole === 'host') Lobby.rematch(); else playLocalAgain();
	},
	toggleSound() { Sound.toggleMuted(); showSound(); },

	// ── Setup screen ─────────────────────────────────────────────────
	setupMode(mode) { UI.setupMode(mode); },
	onlineSub(sub) { UI.onlineSub(sub); },

	// ── Auth ─────────────────────────────────────────────────────────
	// Signing in happens on the ProAccount page (one sign-in for ChatRooms, DeepBlue IDE and Getaway); it sends you back here.
	signIn() { location.href = '/ProAccount/?return=' + encodeURIComponent(location.pathname + location.search + location.hash); },
	async signOut() { await Auth.signOutUser(); },

	async emailAuthResend() {
		try { await Auth.resendVerification(); alert('Verification email sent — check your inbox.'); }
		catch (e) { alert(Auth.friendlyAuthError(e)); }
	},
	async emailAuthRefresh() {
		const user = await Auth.refreshUser();
		UI.renderAuthArea(user);
		if (!user || Auth.needsEmailVerification(user)) alert("Still not verified — check your inbox (and spam folder), then try again.");
	},

	// ── Hosting ──────────────────────────────────────────────────────
	async createRoom() {
		if (!Auth.isRealUser()) { alert('Sign in first to host a room.'); return; }
		const name = document.getElementById('onlineNameInput')?.value || '';
		const seats = UI.getChosenHostSeats();
		const btn = document.getElementById('createRoomBtn');
		if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
		try {
			await Lobby.createHostedRoom(seats, name);
			onlineRole = 'host';
			UI.showLobbyScreen();
		} catch (e) {
			alert('Could not create room: ' + e.message);
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = 'Create Room →'; }
		}
	},
	startHostedGame() { Lobby.startHostedGame(); },

	// ── Joining ──────────────────────────────────────────────────────
	async joinRoomAction() {
		const roomId = (document.getElementById('roomIdInput')?.value || '').trim();
		if (!roomId) { alert('Enter a room code first.'); return; }
		const name = await nameForJoin({ always: this.fromInvite });
		this.fromInvite = false;
		if (name === null) return;
		const btn = document.getElementById('joinRoomBtn');
		if (btn) { btn.disabled = true; btn.textContent = 'Joining…'; }
		try {
			await Guest.joinHostedRoom(roomId, name);
			onlineRole = 'guest';
			UI.showLobbyScreen();
		} catch (e) {
			alert('Could not join room: ' + e.message);
		} finally {
			if (btn) { btn.disabled = false; btn.textContent = 'Join Room →'; }
		}
	},
	async quickJoin() {
		const name = await nameForJoin();
		if (name === null) return;
		const btn = document.getElementById('quickJoinBtn');
		if (btn) { btn.disabled = true; btn.textContent = 'Finding a room…'; }
		try {
			await QuickMatch.start(name, role => { onlineRole = role; });
		} catch (e) {
			alert('Could not quick join: ' + e.message);
		} finally {
			if (btn) { btn.disabled = false; btn.innerHTML = `${ICON.bolt} Quick Join →`; }
		}
	},

	// Back into a game after the page was closed or reloaded.
	async rejoin() {
		const pass = Guest.rejoinable();
		const btn = document.getElementById('rejoinBtn');
		if (!pass) { showRejoin(); return; }
		btn.disabled = true; btn.textContent = 'Rejoining…';
		let settle;
		const seated = new Promise(resolve => { settle = resolve; });
		const timer = setTimeout(() => settle(false), 8000);
		try {
			onlineRole = 'guest';
			await Guest.joinHostedRoom(pass.roomId, pass.name, {
				onSeated() { settle(true); },
				onFull() { settle(false); },
			});
			if (!await seated) throw new Error('gone');
		} catch {
			Guest.forgetSeat();
			Net.disconnectNet();
			onlineRole = null;
			alert('That game is over, or its host has left.');
		} finally {
			clearTimeout(timer);
			btn.disabled = false; btn.textContent = 'Rejoin your game';
			showRejoin();
		}
	},

	// ── Lobby ────────────────────────────────────────────────────────
	leaveLobby() {
		QuickMatch.cancel();
		Guest.forgetSeat();
		if (onlineRole === 'host') Lobby.leaveHostedRoom(); else Net.disconnectNet();
		onlineRole = null;
		UI.showSetupScreen();
	},
	copyRoomLink() {
		if (!S.roomId) return;
		const card = Score.inviteCard();
		const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(S.roomId)}` + (card ? `&by=${card}` : '');
		navigator.clipboard?.writeText(url).then(
			() => {},
			() => prompt('Copy this link:', url),
		);
	},

	// ── Chat ─────────────────────────────────────────────────────────
	toggleChat() { Chat.toggleChat(); },
	sendChat() {
		const input = document.getElementById('chatInput');
		Chat.sendChatMessage(input?.value || '');
	},
};

function showRejoin() {
	document.getElementById('rejoinBtn').hidden = !Guest.rejoinable();
}

function showSound() {
	const b = document.getElementById('soundBtn'), off = Sound.isMuted();
	b.innerHTML = off ? ICON.soundOff : ICON.soundOn;
	b.setAttribute('aria-label', off ? 'Turn sound on' : 'Mute sound');
}
showSound();
showRejoin();
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, Sound.unlock);

// ── Boot ────────────────────────────────────────────────────────────
// Don't leave a listed room behind when the host closes the tab.
window.addEventListener('pagehide', () => { if (onlineRole === 'host' && S.roomId) { Lobby.sayGoodbye(); RoomDirectory.closeRoom(S.roomId).catch(() => {}); } });
const roomParam = new URLSearchParams(location.search).get('room');
let openedInvite = false;
Auth.initAuth(user => {
	fillNames();
	UI.renderAuthArea(user);
	Score.loadMyPoints();
	// Opened from an invite link: a guest is asked for a name and then joins.
	if (roomParam && !openedInvite) {
		openedInvite = true;
		if (!account()) { window.CardsApp.fromInvite = true; window.CardsApp.joinRoomAction(); }
	}
});
UI.initSetupScreen((numPlayers, name, hard) => {
	startLocalGame(numPlayers, name, hard);
});
UI.initOnlineHostGrid();

if (roomParam) UI.prefillRoomId(roomParam);
