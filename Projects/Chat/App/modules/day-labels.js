// Day separator labels for the message list (pure, so they can be tested)
export const dayKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };

export function dayLabel(ts, now = Date.now()) {
	const d = new Date(ts), n = new Date(now);
	const start = t => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
	const diff = Math.round((start(n) - start(d)) / 86400000);
	if (diff === 0) return 'Today';
	if (diff === 1) return 'Yesterday';
	if (diff > 1 && diff < 7) return d.toLocaleDateString('default', { weekday: 'long' });
	return d.toLocaleDateString('default', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' });
}
