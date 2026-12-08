// ── Readable Chat IDs ──────────────────────────────────────────────────────
// Your Chat ID is built from how you signed in:
//   google-you@gmail.com   github-you@example.com   email-you@example.com
// It is an *alias*: the real address of your DM inbox stays your Firebase UID (unguessable, already used by
// group membership). The alias is registered in Firestore (`chatIds/<id>` → { uid }), first come first served,
// and resolved back to the UID whenever somebody starts a chat with it.
// For Google, GitHub and email accounts the ID is the account's verified email address, which the Firestore rules check.
// (Older GitHub accounts registered github-<username>; those aliases keep resolving, new ones use the email.)
const PREFIX = /^(google|github|email)-/i;
const LS_PROVIDER = 'pec_provider';

export const isAlias = s => PREFIX.test(String(s || '').trim());
// Firestore document id for an alias: case-insensitive, and "/" is not allowed in ids
export const aliasKey = s => String(s).trim().toLowerCase().replace(/\//g, '%2F');

export function rememberProvider(p) { try { localStorage.setItem(LS_PROVIDER, p); } catch {} }
// The provider used for this session; falls back to the first linked provider
export function signInProvider(user) {
	const ids = (user?.providerData || []).map(p => p.providerId);
	let stored = null; try { stored = localStorage.getItem(LS_PROVIDER); } catch {}
	return ids.includes(stored) ? stored : ids[0] || null;
}

// → { id: display form, provider }, { problem: message for the user } when the account can't have a readable ID, or null
export async function computeChatId(user) {
	const provider = signInProvider(user);
	if (provider === 'google.com') {
		const e = user.providerData.find(p => p.providerId === 'google.com')?.email || user.email;
		return e ? { id: 'google-' + e.toLowerCase(), provider } : null;
	}
	if (provider === 'github.com') {
		// GitHub hands Firebase the account's primary email. The rules compare the ID with the token's email and require it to be verified.
		if (!user.email) return { problem: 'GitHub did not share an email address. Make one primary and verified in GitHub → Settings → Emails, then sign in again' };
		if (!user.emailVerified) return { problem: 'GitHub did not report your email address as verified' };
		return { id: 'github-' + user.email.toLowerCase(), provider };
	}
	if (provider === 'password') return user.email ? { id: 'email-' + user.email.toLowerCase(), provider } : null;
	return null;
}

// Register the alias for this account. Returns { ok:true } or { ok:false, reason, message }
export async function claimChatId(db, user, { id, provider }) {
	const ref = db.collection('chatIds').doc(aliasKey(id));
	try {
		await db.runTransaction(async tx => {
			const snap = await tx.get(ref);
			if (!snap.exists) tx.set(ref, { uid: user.uid, provider, claimedAt: firebase.firestore.FieldValue.serverTimestamp() });
			else if (snap.data().uid !== user.uid) { const e = new Error('taken'); e.code = 'chatid/taken'; throw e; }
		});
		return { ok: true };
	} catch (e) {
		if (e.code === 'chatid/taken') return { ok: false, reason: 'taken', message: `The Chat ID ${id} already belongs to another account` };
		if (e.code === 'permission-denied') return { ok: false, reason: 'rules', message: 'Firestore rules do not allow the chatIds collection yet' };
		return { ok: false, reason: 'error', message: e.message };
	}
}

// Chat ID typed by a user → Firebase UID (the DM room). Returns null if nobody registered it.
export async function lookupChatId(db, input) {
	const snap = await db.collection('chatIds').doc(aliasKey(input)).get();
	return snap.exists ? snap.data().uid : null;
}
