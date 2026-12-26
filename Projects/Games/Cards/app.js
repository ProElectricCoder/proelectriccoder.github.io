/**
 * app.js — Getaway (entry point)
 * Wires the setup/lobby/game screens to modules/*.js. Local play never
 * touches Firebase or the network layer; Online play needs both, loaded
 * lazily (see modules/net.js) so a plain Local game never depends on them.
 */
import { S } from './modules/state.js';
import { FB_CFG } from './modules/constants.js';
import { startLocalGame, humanPlayById } from './modules/game.js';
import * as UI from './modules/ui.js';
import * as Auth from './modules/auth.js';
import * as Net from './modules/net.js';
import * as Lobby from './modules/lobby.js';
import * as Guest from './modules/guest-client.js';
import * as Chat from './modules/chat.js';
import { ICON } from './modules/icons.js';
import { defaultName } from './modules/name.js';

// Show the name a player gets if they leave the box empty.
for (const id of ['humanNameInput', 'onlineNameInput']) document.getElementById(id)?.setAttribute('placeholder', defaultName());
import * as RoomDirectory from './modules/room-directory.js';
import * as QuickMatch from './modules/quickmatch.js';
import * as Score from './modules/score.js';

firebase.initializeApp(FB_CFG);

let onlineRole = null; // 'host' | 'guest' | null — who I am in the current online session

window.CardsApp = {
	// ── In-game ──────────────────────────────────────────────────────
	humanPlay(cardId) {
		if (S.mode === 'guest') Guest.sendGuestMove(cardId);
		else humanPlayById(cardId);
	},
	openRules() { UI.toggleRules(true); },
	openBoard() { Score.openBoard(); },
	closeBoard() { Score.closeBoard(); },
	closeRules() { UI.toggleRules(false); },
	newGame() {
		QuickMatch.cancel();
		if (onlineRole) { Net.disconnectNet(); onlineRole = null; }
		UI.showSetupScreen();
	},
	playAgain() {
		document.getElementById('gameOverModal')?.classList.remove('open');
		QuickMatch.cancel();
		if (onlineRole) { Net.disconnectNet(); onlineRole = null; }
		UI.showSetupScreen();
	},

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
		const name = document.getElementById('onlineNameInput')?.value || '';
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
		const name = document.getElementById('onlineNameInput')?.value || '';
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

	// ── Lobby ────────────────────────────────────────────────────────
	leaveLobby() {
		QuickMatch.cancel();
		if (onlineRole === 'host') Lobby.leaveHostedRoom(); else Net.disconnectNet();
		onlineRole = null;
		UI.showSetupScreen();
	},
	copyRoomLink() {
		if (!S.roomId) return;
		const url = `${location.origin}${location.pathname}?room=${encodeURIComponent(S.roomId)}`;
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

// ── Boot ────────────────────────────────────────────────────────────
// Don't leave a listed room behind when the host closes the tab.
window.addEventListener('pagehide', () => { if (onlineRole === 'host' && S.roomId) RoomDirectory.closeRoom(S.roomId).catch(() => {}); });
Auth.initAuth(user => UI.renderAuthArea(user));
UI.initSetupScreen((numPlayers, name, hard) => {
	startLocalGame(numPlayers, name, hard);
});
UI.initOnlineHostGrid();

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) UI.prefillRoomId(roomParam);
