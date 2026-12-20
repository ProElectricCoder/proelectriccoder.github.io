// Pure helpers for the chats list (no DOM): which chats show, in what order, and how times and previews read.

export const MAX_PINNED = 3;

export function displayName(s) {
	return (!s.isGroup && s.peerName && s.peerName !== s.name) ? s.peerName : s.name;
}

export const isUnread = s => s.unread > 0 || !!s.markedUnread;

// filter: 'all' | 'unread' | 'groups'. A search looks through archived chats too; otherwise archived chats live behind the "Archived" row.
export function visibleChats(all, { q = '', filter = 'all', archived = false } = {}) {
	const needle = q.trim().toLowerCase();
	let items = [...all];
	if (needle) items = items.filter(s => displayName(s).toLowerCase().includes(needle) || String(s.name).toLowerCase().includes(needle));
	else items = items.filter(s => !!s.archived === archived);
	if (filter === 'unread') items = items.filter(isUnread);
	else if (filter === 'groups') items = items.filter(s => s.isGroup);
	return items.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.lastActivity || 0) - (a.lastActivity || 0));
}

export const archivedCount = all => [...all].filter(s => s.archived).length;
export const archivedUnread = all => [...all].filter(s => s.archived && isUnread(s)).length;
export const pinnedCount = all => [...all].filter(s => s.pinned).length;

// WhatsApp style: clock time today, "Yesterday", weekday within a week, otherwise the date
export function listTime(ts, now = Date.now()) {
	if (!ts) return '';
	const d = new Date(ts), n = new Date(now);
	const day = t => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
	const diff = Math.round((day(n) - day(d)) / 86400000);
	if (diff <= 0) return d.toLocaleTimeString('default', { hour: '2-digit', minute: '2-digit' });
	if (diff === 1) return 'Yesterday';
	if (diff < 7) return d.toLocaleDateString('default', { weekday: 'long' });
	return d.toLocaleDateString('default', { day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : '2-digit' });
}

// Preview line: "You: hi" for your own last message, "Sam: hi" in a group
export function previewText(s) {
	if (!s.lastMessage) return s.connected ? 'Connected' : 'Not connected';
	if (s.lastMine) return 'You: ' + s.lastMessage;
	if (s.isGroup && s.lastSender) return s.lastSender + ': ' + s.lastMessage;
	return s.lastMessage;
}
