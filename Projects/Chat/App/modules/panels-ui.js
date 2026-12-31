import { noiseSuppressionOn, pushToTalkOn } from './call-audio.js';
import { S } from './state.js';
import { paintAmpere } from './ampere.js';
import { iconSvg } from './icons.js';
import { DriveSync } from './drive-sync.js';
import { THEMES, FIRE_PRESETS } from './constants.js';
import { el, escH } from './utils.js';
import { getActiveSess } from './sessions.js';
import { computeGrad, cleanBg, makeDirGrid, isFire, fireSettings, fireOptions } from './theme.js';
import { ttlSelectHtml } from './ttl.js';
import { viaNoteHtml } from './ampere-link.js';

// Google Drive backup section of Settings
export function refreshDriveUI() {
	const st = el('spDriveStatus'), btns = el('spDriveBtns'); if (!st || !btns) return;
	const connected = DriveSync.isConnected(), lost = DriveSync.state === 'reconnect';
	const last = DriveSync.lastSync();
	const text = lost ? DriveSync.error
		: !connected ? 'Not connected — chats are only stored in this browser'
		: DriveSync.state === 'saving' ? 'Saving to Google Drive…'
		: DriveSync.state === 'error' ? 'Last save failed, retrying: ' + DriveSync.error
		: 'Connected' + (last ? ' · last saved ' + new Date(last).toLocaleString() : '');
	st.textContent = text; st.style.color = lost || DriveSync.state === 'error' ? '#ef4444' : connected ? 'var(--ta)' : 'var(--faint)';
	const row = el('spDriveAutoRow'); if (row) row.style.display = connected ? 'flex' : 'none';
	const tg = el('spDriveToggle'); if (tg) tg.checked = DriveSync.autoOn();
	btns.innerHTML = connected
		? `<button class="btn btn-p btn-full" onclick="App.driveBackupNow()">Back up now</button>
		   <button class="btn btn-s btn-full" onclick="App.driveRestore()">Restore from Drive</button>
		   <button class="btn btn-d btn-full" onclick="App.driveDisconnect()">Disconnect</button>`
		: `<button class="btn btn-p btn-full" onclick="App.driveConnect()">${lost ? 'Reconnect Google Drive' : 'Connect Google Drive'}</button>`;
}

export function openSettings() {
	const o = el('settingsOverlay'); if (!o) return;
	paintAmpere();
	const ni = el('spName'); if (ni) ni.value = S.displayName;
	const wt = el('spWakeToggle'); if (wt) wt.checked = S.wakeLockEnabled;
	const lt = el('spLinkToggle'); if (lt) lt.checked = S.linkPreviews;
	const nz = el('spNoiseToggle'); if (nz) nz.checked = noiseSuppressionOn();
	const pt = el('spPttToggle'); if (pt) pt.checked = pushToTalkOn();
	const nt = el('spNotifyToggle'); if (nt) nt.checked = S.notify && (window.Capacitor?.isNativePlatform?.() || (typeof Notification !== 'undefined' && Notification.permission === 'granted'));
	const st = el('spSoundToggle'); if (st) st.checked = S.sound;
	const hint = el('spNotifyHint'); if (hint) {
		const denied = typeof Notification !== 'undefined' && Notification.permission === 'denied', none = typeof Notification === 'undefined';
		hint.style.display = denied || none ? 'block' : 'none';
		hint.textContent = none ? 'This browser does not support notifications' : denied ? 'Blocked by the browser: allow notifications for this site in the address bar or site settings, then turn this on' : '';
	}
	const rt = el('spReceiptToggle'); if (rt) rt.checked = S.readReceipts;
	const aw = el('spAvatarWrap');
	if (aw) {
		const letter = (S.displayName[0] || '?').toUpperCase();
		aw.innerHTML = S.avatarUrl
			? `<img src="${S.avatarUrl}" style="width:44px;height:44px;border-radius:50%;object-fit:cover;border:1px solid var(--tbh)" onerror="this.style.display='none'">`
			: `<div style="width:44px;height:44px;border-radius:50%;background:rgba(0,255,255,.08);border:1px solid var(--tbh);display:flex;align-items:center;justify-content:center;font-family:'Syne',sans-serif;font-size:1.1rem;font-weight:800;color:var(--tp)">${letter}</div>`;
	}
	const uid_el = el('spUserId');
	if (uid_el) uid_el.textContent = S.user ? (S.chatId || S.user.uid) : 'Sign in to get your Chat ID';
	syncAuthSection('spAuthArea'); refreshDriveUI(); o.classList.add('open');
}

export function syncAuthSection(cid) {
	const a = el(cid); if (!a) return;
	if (S.user) {
		a.innerHTML = `<div class="auth-card" style="margin-bottom:8px"><img class="auth-av" src="${escH(S.user.photoURL || '')}" onerror="this.style.display='none'"><span class="auth-name">${escH(S.user.displayName || S.displayName)}</span></div>
		<div style="font-family:'JetBrains Mono',monospace;font-size:.62rem;color:var(--faint);margin:0 0 8px;word-break:break-all">Chat ID: <span style="color:var(--tp)">${escH(S.chatId || S.user.uid)}</span></div>
		<button class="btn btn-s btn-full" style="margin-bottom:7px" onclick="App.goProAccount()">Manage ProAccount</button>
		<button class="btn btn-d btn-full" onclick="App.signOut()">Sign Out</button>`;
	} else if (S.pendingVerify) {
		a.innerHTML = `<div class="auth-card" style="margin-bottom:8px">${iconSvg('mail', 1.2)}<span class="auth-name">${escH(S.pendingVerify.email || '')}</span></div>
		<div class="note-box" style="margin-bottom:8px"><span>Verify your email to finish signing up: open the link we sent to this address (check spam), then press the button below.</span></div>
		<div class="col" style="gap:7px">
			<button class="btn btn-p btn-full" onclick="App.emailCheckVerified()">I've verified my email</button>
			<button class="btn btn-s btn-full" onclick="App.emailResend()">Resend verification email</button>
			<button class="btn btn-d btn-full" onclick="App.signOut()">Cancel</button>
		</div>`;
	} else {
		a.innerHTML = `<div class="col">
			<div class="note-box" style="margin-bottom:2px"><span>Chats need an account.</span></div>
			<button class="btn btn-p btn-full" onclick="App.goProAccount()">Sign in with ProAccount</button>
			<div style="font-size:.72rem;color:var(--faint);text-align:center;margin-top:6px">Sign in using email, Google or GitHub. You come straight back here.</div>
		</div>`;
	}
}
export const NC = { tab: 'direct', directSub: 'caller', server: 'firebase', pendingEngine: null, pendingSessId: null };

// A Room can find the other side through Firebase or through the Cloudflare relay; the chat is the same afterwards
export function ncServer(server) {
	const cf = server === 'cfws';
	NC.server = cf ? 'cfws' : 'firebase';
	el('ncSrvFirebase')?.classList.toggle('active', !cf); el('ncSrvCfws')?.classList.toggle('active', cf);
	el('ncRoomLbl').textContent = cf ? 'Room ID' : 'Room ID / Chat ID';
	el('ncRoomId').placeholder = cf ? 'room-id' : 'room-id or user-chat-id';
	el('ncSrvNote').textContent = cf
		? 'Both people pick Cloudflare, use the same Room ID and keep the chat open. Chat IDs need Firebase.'
		: "Use someone's Chat ID (from their Settings) as the Room ID to message them directly.";
	try { localStorage.setItem('pec_room_server', NC.server); } catch {}
}

export function openNewChat(tab = 'direct') {
	NC.tab = tab; el('newChatModal').classList.add('open'); ncSwitchTab(tab);
	let server; try { server = localStorage.getItem('pec_room_server'); } catch {}
	ncServer(server || NC.server);
	if (tab === 'room' || tab === 'group') syncAuthSection(tab === 'room' ? 'ncRoomAuth' : 'ncGroupAuth');
}

export function ncSwitchTab(tab) {
	NC.tab = tab;
	['direct', 'room', 'group'].forEach(t => {
		el('ncTab' + t.charAt(0).toUpperCase() + t.slice(1))?.classList.toggle('active', t === tab);
		el('nc' + t.charAt(0).toUpperCase() + t.slice(1))?.classList.toggle('hidden', t !== tab);
	});
	el('ncTitle').textContent = { direct: 'Direct Chat', room: 'Join / Create Room', group: 'Group Chat' }[tab] || 'New Chat';
}

export function ncDirectSub(sub) {
	NC.directSub = sub;
	el('ncSubCaller')?.classList.toggle('active', sub === 'caller'); el('ncSubCallee')?.classList.toggle('active', sub === 'callee');
	el('ncCallerFlow')?.classList.toggle('hidden', sub !== 'caller'); el('ncCalleeFlow')?.classList.toggle('hidden', sub !== 'callee');
}

export function openThemePicker() {
	const tp = el('themePicker'); if (!tp) return;
	const sw = el('themeSwatches'); if (!sw) return;
	const sess = getActiveSess();
	sw.innerHTML = Object.entries(THEMES).map(([id, th]) => `<div class="t-sw${sess?.theme === id ? ' active' : ''}" title="${th.name}" style="background:${th.primary}" onclick="App.pickTheme('${id}')"></div>`).join('');
	const btn = el('btnTheme'); const rect = btn?.getBoundingClientRect() || { bottom: 60, right: window.innerWidth };
	tp.style.top = (rect.bottom + 8) + 'px'; tp.style.right = (window.innerWidth - rect.right) + 'px';
	tp.classList.add('open');
}

export function openChatInfo() {
	const sess = getActiveSess(); if (!sess) return;
	const tt = el('ciTtl'); if (tt) tt.innerHTML = ttlSelectHtml(sess) + viaNoteHtml(sess);
	const canEdit = sess.myRole === 'owner' || sess.myRole === 'manager';
	const roleLabel = sess.myRole === 'owner' ? 'Owner' : sess.myRole === 'manager' ? 'Manager' : 'Member';
	const d = el('ciDetails');
	if (d) {
		d.innerHTML = `
		${sess.isGroup ? `<div style="font-family:'JetBrains Mono',monospace;font-size:.65rem;color:var(--dim);margin-bottom:10px">Role: <span style="color:var(--tp)">${roleLabel}</span></div>` : ''}
		<div class="panel-section-lbl">Chat Name</div>
		<div class="row" style="margin-bottom:12px">
			<input class="f-in" id="ciChatName" value="${escH(sess.name)}" placeholder="Name this chat...">
			<button class="btn btn-s" onclick="App.renameChat()">Save</button>
		</div>
		${sess.isGroup && canEdit ? `
		<div class="panel-section-lbl">Group Icon URL</div>
		<div class="row" style="margin-bottom:12px;align-items:center;gap:8px">
			${sess.groupIcon ? `<img src="${escH(sess.groupIcon)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;flex-shrink:0;border:1px solid var(--tbh)" onerror="this.style.display='none'">` : ''}
			<input class="f-in" id="ciGroupIconUrl" value="${escH(sess.groupIcon || '')}" placeholder="https://… icon URL" style="flex:1">
			<button class="btn btn-s" onclick="App.saveGroupIcon()">Set</button>
		</div>` : ''}
		<div class="panel-section-lbl">Details</div>
		<div class="col" style="gap:6px;font-size:.82rem;color:var(--dim)">
			<div><span style="color:var(--faint)">Type:</span> ${sess.isGroup ? 'Group' : sess.type === 'direct' ? 'Direct' : sess.type === 'cfws' ? 'Cloudflare Room' : 'Firebase Room'}</div>
			${sess.roomId ? `<div><span style="color:var(--faint)">Room ID:</span> <code style="font-family:'JetBrains Mono',monospace;font-size:.78rem;color:var(--tp)">${escH(sess.roomId)}</code></div>` : ''}
			<div><span style="color:var(--faint)">Status:</span> ${sess.connected ? '<span style="color:var(--ta)">Connected</span>' : 'Disconnected'}</div>
		</div>
		${sess.roomId ? `<div class="row" style="margin-top:10px;gap:7px">
			<button class="btn btn-s" style="flex:1" onclick="App.copyInviteLink()">${iconSvg('link', 1)} Copy Invite Link</button>
			${S.user && !sess.isGroup ? `<button class="btn btn-s" style="flex:1" onclick="App.copyUserId()">${iconSvg('idcard', 1)} My ID</button>` : ''}
		</div>` : ''}`;
	}
	const cb = cleanBg(sess.bg, THEMES[sess.theme]?.gradEnd || '#002233');
	const bgEnd = cb.endColor, bgStart = cb.startColor, bgPow = cb.power, bgSteps = cb.steps, bgDir = cb.direction;
	const prevGrad = computeGrad(bgEnd, bgPow, bgSteps, bgDir, bgStart);
	const bgConf = el('ciBgConf');
	if (bgConf) {
		const fire = isFire(sess.bg), fs = fireSettings(sess.bg);
		const chips = Object.entries(FIRE_PRESETS).map(([id, p]) => {
			const c = id === 'theme' ? { from: THEMES[sess.theme]?.gradEnd || '#002233', to: THEMES[sess.theme]?.primary || '#00ffff' } : p;
			return `<button type="button" class="fire-chip${fs.preset === id ? ' active' : ''}" onclick="App.pickFirePreset('${id}')" title="${escH(p.name)}"><span class="fire-sw" style="background:linear-gradient(135deg,${c.from},${c.to})"></span><span>${escH(p.name)}</span></button>`;
		}).join('');
		bgConf.innerHTML = `
		<div class="panel-section-lbl">Background</div>
		<div class="bg-style" role="group" aria-label="Background style"><button type="button" class="bg-style-btn${fire ? '' : ' active'}" onclick="App.setBgType('gradient')">Gradient</button><button type="button" class="bg-style-btn${fire ? ' active' : ''}" onclick="App.setBgType('firestorm')"${S.fireFn ? '' : ' disabled title="FireStorm could not be loaded (check your connection)"'}>FireStorm</button></div>
		<div class="bg-preview" id="ciBgPreview" style="${fire ? '' : 'background:' + prevGrad}"></div>
		<div class="col" style="gap:14px;${fire ? 'display:none' : ''}" id="ciGradCtl">
			<div><div class="f-lbl" style="margin-bottom:6px">Direction</div><div class="bg-dir-grid">${makeDirGrid(bgDir)}</div></div>
			<div class="row" style="gap:10px">
				<div style="flex:1;min-width:0"><div class="f-lbl">Start</div><div class="bg-color-row" style="margin-top:5px"><div class="bg-color-swatch" id="ciBgStartSwatch" style="background:${bgStart}"></div><input type="color" id="ciBgStart" value="${bgStart}" oninput="document.getElementById('ciBgStartSwatch').style.background=this.value;App.livePreviewBg()" style="flex:1;height:28px;border:1px solid rgba(255,255,255,.12);border-radius:6px;background:rgba(0,0,0,.4);cursor:pointer;padding:0 3px"></div></div>
				<div style="flex:1;min-width:0"><div class="f-lbl">End</div><div class="bg-color-row" style="margin-top:5px"><div class="bg-color-swatch" id="ciBgEndSwatch" style="background:${bgEnd}"></div><input type="color" id="ciBgColor" value="${bgEnd}" oninput="document.getElementById('ciBgEndSwatch').style.background=this.value;App.livePreviewBg()" style="flex:1;height:28px;border:1px solid rgba(255,255,255,.12);border-radius:6px;background:rgba(0,0,0,.4);cursor:pointer;padding:0 3px"></div></div>
			</div>
			<div>
				<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><div class="f-lbl" style="margin:0">Curve power</div><code id="ciPowVal" style="font-size:.7rem;color:var(--tp);font-family:'JetBrains Mono',monospace">${bgPow.toFixed(1)}</code></div>
				<input type="range" class="bg-slider" id="ciBgPower" min="0.3" max="6" step="0.1" value="${bgPow}" oninput="document.getElementById('ciPowVal').textContent=parseFloat(this.value).toFixed(1);App.livePreviewBg()">
				<div style="display:flex;justify-content:space-between;font-size:.57rem;color:var(--faint);margin-top:3px"><span>Linear</span><span>Smooth</span><span>Sharp</span></div>
			</div>
			<div>
				<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><div class="f-lbl" style="margin:0">Color steps</div><code id="ciStepVal" style="font-size:.7rem;color:var(--tp);font-family:'JetBrains Mono',monospace">${bgSteps}</code></div>
				<input type="range" class="bg-slider" id="ciBgSteps" min="2" max="64" step="1" value="${bgSteps}" oninput="document.getElementById('ciStepVal').textContent=this.value;App.livePreviewBg()">
				<div style="display:flex;justify-content:space-between;font-size:.57rem;color:var(--faint);margin-top:3px"><span>2</span><span>32</span><span>64</span></div>
			</div>
			<div class="row" style="gap:7px"><button class="btn btn-p" style="flex:1" onclick="App.updateBg()">Apply</button><button class="btn btn-s" onclick="App.resetBg()">↺ Reset</button></div>
		</div>
		<div class="col" style="gap:14px;${fire ? '' : 'display:none'}" id="ciFireCtl">
			<div><div class="f-lbl" style="margin-bottom:6px">Look</div><div class="fire-chips">${chips}</div></div>
			<div>
				<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><div class="f-lbl" style="margin:0">Intensity</div><code id="ciFireVal" style="font-size:.7rem;color:var(--tp);font-family:'JetBrains Mono',monospace">${Math.round(fs.intensity * 100)}%</code></div>
				<input type="range" class="bg-slider" id="ciFireInt" min="20" max="100" step="5" value="${Math.round(fs.intensity * 100)}" oninput="App.setFireIntensity(this.value)">
				<div style="display:flex;justify-content:space-between;font-size:.57rem;color:var(--faint);margin-top:3px"><span>Subtle</span><span>Vivid</span></div>
			</div>
			<div class="row" style="gap:7px"><button class="btn btn-p" style="flex:1" onclick="App.shuffleFire()">Shuffle layout</button><button class="btn btn-s" onclick="App.resetBg()">↺ Reset</button></div>
		</div>`;
		if (fire && S.fireFn) { try { S.fireFn({ ...fireOptions(sess.bg, sess.theme, sess.id), smoothing: 6, target: el('ciBgPreview') }); } catch {} }   // a small live sample
	}
	const cs = el('ciThemeSwatches');
	if (cs) cs.innerHTML = Object.entries(THEMES).map(([id, th]) => `<div class="t-sw${sess.theme === id ? ' active' : ''}" title="${th.name}" style="background:${th.primary}" onclick="App.pickTheme('${id}');App.closeChatInfo()"></div>`).join('');
	const cm = el('ciMembers');
	if (cm) {
		const hasMeta = sess.isGroup && Object.keys(sess.membersData || {}).length > 0;
		if (hasMeta) {
			const myUid = S.user?.uid, owner = sess.groupOwner, managers = sess.groupManagers || [];
			cm.innerHTML = Object.entries(sess.membersData).map(([uid, m]) => {
				const isOwner = uid === owner, isManager = managers.includes(uid), isMe = uid === myUid;
				const badge = isOwner ? `<span style="color:#fbbf24;font-size:.64rem">👑 Owner</span>` : isManager ? `<span style="color:var(--tp);font-size:.64rem">⭐ Manager</span>` : `<span style="color:var(--faint);font-size:.64rem">👤 Member</span>`;
				const action = sess.myRole === 'owner' && !isOwner && !isMe ? `<button class="btn btn-s" style="padding:2px 8px;font-size:.6rem" onclick="App.${isManager ? 'demoteManager' : 'promoteManager'}('${uid}')">${isManager ? 'Demote' : 'Promote'}</button>` : '';
				const avHtml = m.avatar ? `<img src="${escH(m.avatar)}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">` : (m.name || '?')[0].toUpperCase();
				return `<div class="member-row"><div class="member-av">${avHtml}</div><div style="flex:1;min-width:0"><div style="font-size:.82rem;font-weight:500">${escH(m.name || 'Member')}${isMe ? ' <span style="opacity:.45">(you)</span>' : ''}</div>${badge}</div>${action}</div>`;
			}).join('');
		} else {
			const members = [...sess.peers.entries()];
			cm.innerHTML = `<div style="font-size:.82rem;color:var(--dim);line-height:1.8">` + (members.length ? members.map(([, p]) => `<div>👤 ${escH(p.name)}</div>`).join('') + `<div>👤 ${escH(S.displayName)} (you)</div>` : `<div>👤 ${escH(S.displayName)} (you)</div>`) + `</div>`;
		}
	}
	const db = el('ciDisconnectBtn'); if (db) db.textContent = sess.connected ? 'Disconnect' : 'Reconnect';
	el('chatInfoOverlay')?.classList.add('open');
}
