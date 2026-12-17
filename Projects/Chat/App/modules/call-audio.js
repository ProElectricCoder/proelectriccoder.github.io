// ── Call audio options: noise suppression and push-to-talk ───────────────────────────────────────
// Both are Settings switches kept on this device. Noise suppression asks the browser's own processing for a
// cleaner microphone (echo cancellation and gain control stay on either way). Push-to-talk starts every call
// with the microphone off and opens it only while the Space bar is held — handy in a noisy room or a big group.
import { S } from './state.js';
import { toast } from './utils.js';

const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export const noiseSuppressionOn = () => get('pec_noise') !== 'false';
export const pushToTalkOn = () => get('pec_ptt') === 'true';
export function setNoiseSuppression(on) { set('pec_noise', on ? 'true' : 'false'); }

export function audioConstraints() {
	return { echoCancellation: true, noiseSuppression: noiseSuppressionOn(), autoGainControl: true };
}

// The microphone tracks of the call I am in (1:1 or group), if any
function callAudioTracks() {
	const one = S.callSessId && S.sessions.get(S.callSessId)?.call;
	const grp = S.gcSessId && S.sessions.get(S.gcSessId)?.gc;
	const stream = (one && one.state !== 'idle' && one.localStream) || (grp && grp.state !== 'idle' && grp.localStream) || null;
	return stream ? stream.getAudioTracks() : [];
}

// New call streams start silent when push-to-talk is on
export function applyPttToStream(stream) {
	if (pushToTalkOn()) stream.getAudioTracks().forEach(t => { t.enabled = false; });
	return stream;
}

export function setPushToTalk(on) {
	set('pec_ptt', on ? 'true' : 'false');
	const tracks = callAudioTracks();
	if (tracks.length) { tracks.forEach(t => { t.enabled = !on; }); toast(on ? 'Push-to-talk on: hold Space to speak' : 'Push-to-talk off'); }
	else toast(on ? 'Push-to-talk on: hold Space to speak in calls' : 'Push-to-talk off');
}

let held = false, installed = false;
const typing = t => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
export function initPushToTalk() {
	if (installed) return; installed = true;
	const talk = on => { if (held === on) return; held = on; callAudioTracks().forEach(t => { t.enabled = on; }); };
	addEventListener('keydown', e => {
		if (e.code !== 'Space' || e.repeat || !pushToTalkOn() || typing(e.target) || !callAudioTracks().length) return;
		e.preventDefault(); talk(true);
	});
	addEventListener('keyup', e => { if (e.code === 'Space' && held) { e.preventDefault(); talk(false); } });
	addEventListener('blur', () => talk(false));   // switching windows while holding must not leave the microphone open
}
