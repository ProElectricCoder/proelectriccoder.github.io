// functions/_lib/invite-og.js
// What a pasted ChatRooms invite link shows in WhatsApp, Discord, Slack, iMessage, Telegram and X.
// An invite link is /Projects/Chat/App/?invite=<base64 of the room id>. The room id and the room's name are left out of the
// preview on purpose: a preview is shown to everyone in the channel it is pasted into, and the name is private to the room.

const IMAGE = '/Projects/Chat/Preview.jpg';   // 1200 x 630 JPEG, under 300 KB, so WhatsApp shows it

// True when the invite parameter looks like what the app writes (base64 of a short room id). Anything else is not decorated.
export function validInvite(param) {
	if (typeof param !== 'string' || !/^[A-Za-z0-9+/=_-]{4,400}$/.test(param)) return false;
	try {
		const bin = atob(param.replace(/-/g, '+').replace(/_/g, '/'));
		return bin.length > 0 && bin.length <= 300 && !/[\u0000-\u001f\u007f]/.test(bin);
	} catch { return false; }
}

// The tags to set, as { selector: content } plus the ones to add.
export function inviteMeta(origin, pageUrl) {
	const title = 'You are invited to a chat on ChatRooms';
	const description = 'Open the link, sign in with a ProAccount and you join the conversation. Peer-to-peer, with groups, voice messages and calls.';
	return {
		title, description,
		image: origin + IMAGE,
		url: pageUrl,
		tags: {
			'og:title': title, 'og:description': description, 'og:type': 'website', 'og:url': pageUrl,
			'og:image': origin + IMAGE, 'og:image:width': '1200', 'og:image:height': '630', 'og:image:type': 'image/jpeg',
			'og:image:alt': 'ChatRooms: peer-to-peer chat with groups, polls, voice messages and calls',
			'og:site_name': 'ChatRooms by ProElectricCoder',
		},
		named: {
			'twitter:card': 'summary_large_image', 'twitter:title': title, 'twitter:description': description,
			'twitter:image': origin + IMAGE, 'robots': 'noindex, nofollow',
		},
	};
}

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
