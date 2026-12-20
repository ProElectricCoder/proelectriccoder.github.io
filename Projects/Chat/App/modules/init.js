import { S, makeSess } from './state.js';
import { switchOwner } from './account-scope.js';
import { applyTheme } from './theme.js';
import { requestWakeLock, b64DecodeText, isMobile, openSidebarUI } from './utils.js';
import { showChatList } from './sessions.js';
import { initChatMenu } from './chat-menu.js';
import { initChatExtras } from './chat-extras.js';
import { injectPanels } from './panels-inject.js';
import { initFirebase } from './firebase-auth.js';
import { renderChatList } from './chat-render.js';
import { DriveSync } from './drive-sync.js';
import { refreshDriveUI } from './panels-ui.js';
import { initMsgUI } from './msg-ui.js';
import { initSearch } from './msg-search.js';
import { initNotify } from './notify.js';
import { initPushToTalk } from './call-audio.js';
import { initAmpere } from './ampere.js';
import { initVoice } from './voice.js';
import { initTtl } from './ttl.js';
import { readInvite, scheduleInviteBanner } from './invite.js';
import { initAmpereLink } from './ampere-link.js';
import { initConnection } from './connection.js';

export async function init() {
	initConnection();
	initPushToTalk();
	// Check URL invite param before anything else
	const inviteParam = new URLSearchParams(location.search).get('invite');
	let inviteRoom = inviteParam || '';
	if (inviteParam) {
		try { inviteRoom = b64DecodeText(inviteParam); } catch {}
		history.replaceState({}, '', location.pathname);
	}
	readInvite(inviteRoom);   // also restores an invite kept across a reload

	injectPanels();
	initChatMenu(); initChatExtras();
	initMsgUI(); initSearch(); initNotify(); initAmpere(); initAmpereLink(); initVoice(); initTtl();
	// Both are optional: without them the background falls back to a plain two-color gradient
	const [cg, fs] = await Promise.allSettled([
		import('https://proelectriccoder.pages.dev/ElectronCSS/CubicGradient.js'),
		import('https://proelectriccoder.pages.dev/ElectronCSS/FireStorm.js'),
	]);
	if (cg.status === 'fulfilled') S.cubicGradFn = cg.value.cubicGradient;
	if (fs.status === 'fulfilled') S.fireFn = fs.value.fireStorm;
	applyTheme('void', null, false);
	initFirebase();
	if (S._pendingInvite) scheduleInviteBanner();
	if (S.wakeLockEnabled) requestWakeLock();
	DriveSync.onRestored = renderChatList; DriveSync.onStatus = refreshDriveUI;
	// Firebase usually reports the account first (firebase-auth.js loads that account's chats); this covers no Firebase / no answer
	if (S.owner === null) await switchOwner('guest');
	// Phone: the chats list is the home screen; the system Back button closes an open chat back to it
	if (isMobile() && !S.activeId) openSidebarUI();
	addEventListener('popstate', () => { if (isMobile() && S.activeId) showChatList(); });
}
