import { S, makeSess } from './state.js';
import { switchOwner } from './account-scope.js';
import { applyTheme } from './theme.js';
import { requestWakeLock, b64DecodeText } from './utils.js';
import { injectPanels } from './panels-inject.js';
import { initFirebase } from './firebase-auth.js';
import { renderChatList } from './chat-render.js';
import { DriveSync } from './drive-sync.js';
import { refreshDriveUI } from './panels-ui.js';
import { initMsgUI } from './msg-ui.js';
import { initSearch } from './msg-search.js';
import { initNotify } from './notify.js';
import { initAmpere } from './ampere.js';
import { initVoice } from './voice.js';
import { initTtl } from './ttl.js';

export async function init() {
	// Check URL invite param before anything else
	const inviteParam = new URLSearchParams(location.search).get('invite');
	if (inviteParam) {
		let rid = inviteParam;
		try { rid = b64DecodeText(inviteParam); } catch {}
		S._pendingInvite = rid.trim();
		history.replaceState({}, '', location.pathname);
	}

	injectPanels();
	initMsgUI(); initSearch(); initNotify(); initAmpere(); initVoice(); initTtl();
	// Both are optional: without them the background falls back to a plain two-color gradient
	const [cg, fs] = await Promise.allSettled([
		import('https://proelectriccoder.pages.dev/ElectronCSS/CubicGradient.js'),
		import('https://proelectriccoder.pages.dev/ElectronCSS/FireStorm.js'),
	]);
	if (cg.status === 'fulfilled') S.cubicGradFn = cg.value.cubicGradient;
	if (fs.status === 'fulfilled') S.fireFn = fs.value.fireStorm;
	applyTheme('void', null, false);
	initFirebase();
	if (S.wakeLockEnabled) requestWakeLock();
	DriveSync.onRestored = renderChatList; DriveSync.onStatus = refreshDriveUI;
	// Firebase usually reports the account first (firebase-auth.js loads that account's chats); this covers no Firebase / no answer
	if (S.owner === null) await switchOwner('guest');
}
