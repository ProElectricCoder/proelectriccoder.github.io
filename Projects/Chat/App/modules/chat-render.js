import { S, uid, expAt } from './state.js';
import { THEMES } from './constants.js';
import { el, escH, relTime, fmtTime, initialsOf } from './utils.js';
import { DB } from './db.js';
import { ticksHtml, formatText } from './text-format.js';
import { renderFileBubbleFromMsg } from './file-transfer.js';
import { renderCallCardFromMsg } from './call-card.js';
import { iconSvg } from './icons.js';
import { attachLinkPreview } from './link-preview.js';
import { notifyMessage, updateTitle, updateMuteBtn } from './notify.js';
import { renderFeatureItem, bubbleHtml, decorate, decorateLast } from './msg-features.js';
import { renderPinBanner } from './library.js';
import { dropExpired, updateTtlBadge } from './ttl.js';
import { isNearBottom, followOrBadge } from './chat-extras.js';
import { visibleChats, isUnread, displayName, previewText, listTime, archivedCount, archivedUnread } from './chat-list-logic.js';

export function renderChatList() {
	const container = el('chatList'); if (!container) return;
	const all = [...S.sessions.values()];
	const items = visibleChats(all, { q: S.filterQ, filter: S.chatFilter, archived: S.showArchived });
	renderFilterChips(all);
	if (!items.length) {
		const msg = S.filterQ ? 'No chats match your search.' : S.showArchived ? 'No archived chats.' : S.chatFilter === 'unread' ? 'No unread chats.' : S.chatFilter === 'groups' ? 'No groups yet.' : 'No chats yet.<br>Use the + button to start one.';
		container.innerHTML = archivedRow(all) + `<div style="padding:24px 14px;text-align:center;font-size:.75rem;color:var(--faint)">${msg}</div>`;
		updateTitle(); return;
	}
	container.innerHTML = archivedRow(all) + items.map(s => {
		const th = THEMES[s.theme] || THEMES.void;
		const initials = initialsOf(s.name);
		const isActive = s.id === S.activeId;
		const inCall = (S.callSessId === s.id || S.gcSessId === s.id);
		const dotClass = s.connected ? (inCall ? 'ci-dot call' : 'ci-dot on') : 'ci-dot';
		const unread = isUnread(s);
		const badgeText = s.unread > 0 ? (s.unread > 99 ? '99+' : s.unread) : '';
		const unreadBadge = unread ? `<div class="ci-badge${s.muted ? ' muted' : ''}${badgeText === '' ? ' dot' : ''}">${badgeText}</div>` : '';
		const pin = s.pinned && !unread ? `<span class="ci-pin" title="Pinned">${iconSvg('pin', .9)}</span>` : '';
		const time = listTime(s.lastActivity);
		const type = iconSvg(s.isGroup ? 'group' : (s.type === 'direct' ? 'bolt' : s.type === 'cfws' ? 'cloud' : 'link'), 1);
		let avHtml = `${initials}<div class="${dotClass}"></div>`;
		if (s.isGroup && s.groupIcon) {
			avHtml = `<img src="${escH(s.groupIcon)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%" onerror="this.style.display='none'"><div class="${dotClass}"></div>`;
		} else if (!s.isGroup && s.peerAvatar) {
			avHtml = `<img src="${escH(s.peerAvatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%" onerror="this.style.display='none'"><div class="${dotClass}"></div>`;
		}
		const typing = s.typingPeers && s.typingPeers.size;
		const prev = typing ? `<span class="ci-typing">typing…</span>` : escH(previewText(s));
		return `<div class="chat-item${isActive ? ' active' : ''}${unread ? ' unread' : ''}" data-sess="${escH(s.id)}" onclick="App.selectChat('${s.id}')">
			<div class="ci-av" style="color:${th.primary};border-color:${isActive ? th.primary : 'rgba(255,255,255,.1)'}">
				${avHtml}
			</div>
			<div class="ci-info">
				<div class="ci-name">${escH(displayName(s))} <span style="opacity:.4;font-size:.7em">${type}</span>${s.muted ? ` <span class="ci-muted" title="Muted">${iconSvg('bellOff', .85)}</span>` : ''}</div>
				<div class="ci-prev">${prev}</div>
			</div>
			<div class="ci-meta"><div class="ci-time">${time}</div><div class="ci-meta-row">${pin}${unreadBadge}</div></div>
		</div>`;
	}).join('');
	updateTitle();
}

// "Archived (3)" row at the top of the list, and a way back from the archive
function archivedRow(all) {
	if (S.filterQ) return '';
	if (S.showArchived) return `<div class="ci-archrow" onclick="App.showArchived(false)">&#8592; Back to chats</div>`;
	const n = archivedCount(all); if (!n) return '';
	const u = archivedUnread(all);
	return `<div class="ci-archrow" onclick="App.showArchived(true)"><span>Archived</span><span class="ci-archn${u ? ' hot' : ''}">${n}</span></div>`;
}

function renderFilterChips(all) {
	const box = el('chatFilters'); if (!box) return;
	box.style.display = S.showArchived ? 'none' : '';
	const unread = all.filter(s => !s.archived && isUnread(s)).length;
	box.innerHTML = [['all', 'All'], ['unread', 'Unread' + (unread ? ' ' + unread : '')], ['groups', 'Groups']]
		.map(([k, l]) => `<button class="chip${S.chatFilter === k ? ' on' : ''}" onclick="App.setChatFilter('${k}')">${l}</button>`).join('');
}

export function renderTopbar(sess) {
	const avEl = el('topbarAv'), nameEl = el('topbarName'), dotEl = el('statusDot'), txtEl = el('statusText');
	if (!avEl) return;
	const th = THEMES[sess.theme] || THEMES.void;
	if (sess.isGroup && sess.groupIcon) {
		avEl.innerHTML = `<img src="${escH(sess.groupIcon)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%" onerror="this.style.display='none'">`; avEl.style.border = 'none';
	} else if (!sess.isGroup && sess.peerAvatar) {
		avEl.innerHTML = `<img src="${escH(sess.peerAvatar)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%" onerror="this.style.display='none'">`; avEl.style.border = 'none';
	} else {
		avEl.innerHTML = initialsOf(sess.name); avEl.style.color = th.primary; avEl.style.border = '';
	}
	const displayName = (!sess.isGroup && sess.peerName) ? sess.peerName : sess.name;
	nameEl.textContent = displayName;
	dotEl.className = 'status-dot ' + (sess.connected ? 'connected' : '');
	txtEl.textContent = sess.connected ? connText(sess) : 'Disconnected';
	enableCallBtns(sess.connected);
	updateMuteBtn(sess); updateTtlBadge(sess);
}

// "2 peers connected · TURN relay" — the suffix tells the user when direct P2P was not possible
export function connText(sess) {
	const n = sess.peers.size, base = `${n} peer${n !== 1 ? 's' : ''} connected`;
	const routes = [...sess.routes.values()];
	if (sess.link === 'via') return base + ' · via Ampere';
	if (routes.includes('relay')) return base + ' · TURN relay';
	return routes.length ? base + ' · direct P2P' : base;
}

export function setStatus(state, text) {
	const d = el('statusDot'); if (d) d.className = 'status-dot ' + state;
	const t = el('statusText'); if (t) t.textContent = text;
}

export function enableCallBtns(on) {
	['btnVoice', 'btnVideo'].forEach(id => { const b = el(id); if (b) b.disabled = !on; });
}

export async function renderMessages(sess) {
	const container = el('messages'); if (!container) return;
	container.innerHTML = '';
	await loadHistory(sess);
	dropExpired(sess);
	for (const m of sess.messages) renderMsgItem(container, m);
	container.scrollTop = container.scrollHeight;
	renderPinBanner(sess);
}

// A chat that connected before it was opened already holds a few live messages in memory, so "empty" cannot mean "not loaded yet":
// merge what the database has with what arrived since (live copies win, they carry blob: URLs and receipts)
export async function loadHistory(sess) {
	if (sess._loaded) return;
	const stored = await DB.getMessages(sess.id);
	if (sess._loaded) return;   // another call finished while this one waited
	const byId = new Map(stored.map(m => [m.id, m]));
	for (const m of sess.messages) byId.set(m.id, m);
	sess.messages = [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
	sess._loaded = true;
}

export function renderMsgItem(container, m) {
	if (m.type === 'system') {
		const d = document.createElement('div'); d.className = 'sys-msg'; d.textContent = m.content;
		container.appendChild(d); return;
	}
	if (renderFeatureItem(container, m)) return;    // polls and deleted messages
	if (m.type === 'file') { renderFileBubbleFromMsg(container, m); decorateLast(container, m); return; }
	if (m.type === 'call') { renderCallCardFromMsg(container, m); return; }
	const side = m.mine ? 'mine' : 'theirs';
	const enc = m.enc ? `<span class="enc-badge">${iconSvg('lock', .9)} enc</span>` : '';
	const ticks = m.mine ? ticksHtml(m.ticks || 1) : '';
	const d = document.createElement('div'); d.className = `msg ${side}`; d.dataset.msgId = m.id;
	d.innerHTML = `<div class="msg-meta">${escH(m.sender)} · ${fmtTime(m.timestamp)}${enc}${ticks}</div>
		<div class="msg-bubble">${bubbleHtml(m)}</div>`;
	container.appendChild(d);
	decorate(d, m);
	attachLinkPreview(d, m, container);
}

// addBubble returns msgId for delivered receipt
// extra: { id, aid, reply } — the shared message id, author id and quoted message
export function addBubble(sess, text, sender, mine, enc = false, extra = {}) {   // extra.ttl: disappearing-message timer the sender used
	const m = { id: extra.id || 'msg_' + Date.now() + '_' + uid(), sessionId: sess.id, type: 'text', content: text, sender, mine, timestamp: Date.now(), enc, ticks: mine ? 1 : 0 };
	if (extra.aid) m.aid = extra.aid;
	{ const e = expAt(m.timestamp, extra.ttl ?? sess.ttl); if (e) m.exp = e; }
	if (extra.reply) m.reply = extra.reply;
	sess.messages.push(m); sess.lastMessage = text.slice(0, 60); sess.lastActivity = m.timestamp;
	sess.lastMine = !!mine; sess.lastSender = mine ? null : sender;
	if (!mine && sess.archived && !sess.muted) sess.archived = false;   // a new message brings an archived chat back, unless it is muted
	DB.saveMessage(m); DB.updateSession(sess.id, { lastMessage: sess.lastMessage, lastActivity: sess.lastActivity, lastMine: sess.lastMine, lastSender: sess.lastSender, archived: sess.archived });
	if (!mine && S.activeId !== sess.id) { sess.unread++; renderChatList(); }
	if (!mine) notifyMessage(sess, m);
	if (S.activeId === sess.id) {
		const c = el('messages');
		if (c) { const near = isNearBottom(c); renderMsgItem(c, m); followOrBadge(c, near, mine); }
		renderChatList();
	} else renderChatList();
	return m.id;
}

export function addSysMsg(sess, text) {
	const m = { id: 'sys_' + Date.now() + '_' + uid(), sessionId: sess.id, type: 'system', content: text, sender: '', mine: false, timestamp: Date.now(), enc: false };
	sess.messages.push(m); DB.saveMessage(m);
	if (S.activeId === sess.id) {
		const c = el('messages');
		if (c) { renderMsgItem(c, m); c.scrollTop = c.scrollHeight; }
	}
}
