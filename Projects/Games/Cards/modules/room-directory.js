// ── Lightweight "which rooms are open right now" registry, for Quick Join.
// CloudflareWSEngine has no discovery mechanism of its own (it only ever
// signals WebRTC offer/answer/candidate for a room ID you already have),
// so this uses Firestore — already part of the same Firebase project —
// purely as a directory: a doc exists for a room only while it's open to
// new players, and is deleted the moment it isn't (game started, or the
// host leaves the lobby). Every call is wrapped defensively upstream —
// this must never be able to block actually hosting/joining a room, only
// the "discover a room for me" convenience on top of it.
//
// REQUIRES a Firestore collection `openRooms` with rules along the lines
// of (read open to anyone so guests can browse without an account; write
// restricted to signed-in hosts):
//   match /openRooms/{roomId} {
//     allow read: if true;
//     allow write: if request.auth != null;
//   }

const STALE_MS = 20 * 60 * 1000; // treat a lobby open >20min as likely abandoned
const QUICK_STALE_MS = 2 * 60 * 1000;

function db() { return firebase.firestore(); }

export async function publishRoom(roomId, { hostName, maxSeats, hostUid, quick }) {
	await db().collection('openRooms').doc(roomId).set({
		roomId, hostName, maxSeats, hostUid: hostUid || null, quick: !!quick,
		filledSeats: 1,
		createdAt: firebase.firestore.FieldValue.serverTimestamp(),
	});
}

export async function updateFilledSeats(roomId, filledSeats) {
	if (!roomId) return;
	await db().collection('openRooms').doc(roomId).update({ filledSeats });
}

export async function updateMaxSeats(roomId, maxSeats) {
	if (!roomId) return;
	await db().collection('openRooms').doc(roomId).update({ maxSeats });
}

export async function closeRoom(roomId) {
	if (!roomId) return;
	await db().collection('openRooms').doc(roomId).delete();
}

// Open rooms with a free seat, oldest first. Only the newest 25 entries are read: rooms left behind by closed tabs
// pile up, and without the order they could crowd every live room out. (Ordering by one field needs no custom index.)
// A quick-match room only lives for a minute, so older ones are leftovers (with slack for a wrong device clock).
const DEAD_MS = 60 * 60 * 1000;   // well past anything live, so it is safe to clear away

export async function findOpenRooms() {
	const snap = await db().collection('openRooms').orderBy('createdAt', 'desc').limit(25).get();
	const now = Date.now();
	const rooms = [];
	for (const doc of snap.docs) {
		const r = doc.data();
		const createdMs = r.createdAt?.toMillis?.() ?? now;
		if (now - createdMs > DEAD_MS) { doc.ref.delete().catch(() => {}); continue; }
		if (r.roomId && (r.filledSeats || 0) < (r.maxSeats || 0) && now - createdMs <= (r.quick ? QUICK_STALE_MS : STALE_MS)) rooms.push({ ...r, createdMs });
	}
	return rooms.sort((a, b) => a.createdMs - b.createdMs);
}
