// Group settings come from Firestore, where any member can write. Everything is checked before it is stored or shown;
// ids in particular end up inside onclick="..." attributes, so only plain id characters are allowed.
const UID_RE = /^[\w-]{1,128}$/;
export const cleanUid = u => (typeof u === 'string' && UID_RE.test(u) ? u : null);

export function cleanMembers(raw) {
	const out = {};
	if (!raw || typeof raw !== 'object') return out;
	for (const [uid, m] of Object.entries(raw).slice(0, 500)) {
		if (!cleanUid(uid) || !m || typeof m !== 'object') continue;
		out[uid] = {
			name: typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 64) : 'Member',
			avatar: typeof m.avatar === 'string' && m.avatar.length <= 200000 && /^(https:\/\/|data:image\/)/.test(m.avatar) ? m.avatar : '',
			role: m.role === 'owner' || m.role === 'manager' ? m.role : 'member',
			joinedAt: Number.isFinite(m.joinedAt) ? m.joinedAt : 0,
		};
	}
	return out;
}

export const cleanManagers = list => (Array.isArray(list) ? list.slice(0, 200).map(cleanUid).filter(Boolean) : []);
