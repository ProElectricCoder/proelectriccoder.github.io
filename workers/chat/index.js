// chat-do-router: the relay behind /api/ChatRooms. One Durable Object per room forwards each message to the other sockets.
// Sign-in is checked before this, in functions/api/ChatRooms. Open rooms skip it, so they get limits here.
const OPEN_ROOM = /^open-[A-Za-z0-9_-]{22,64}$/;
const OPEN_MAX_SOCKETS = 10;
const OPEN_MAX_BYTES = 64 * 1024;

export class ChatRoomDO {
	constructor(state) {
		this.state = state;
	}

	async fetch(request) {
		const open = OPEN_ROOM.test(new URL(request.url).pathname.split('/').pop());
		if (open && this.state.getWebSockets().length >= OPEN_MAX_SOCKETS) return new Response('Room is full', { status: 429 });
		const [client, server] = Object.values(new WebSocketPair());
		this.state.acceptWebSocket(server);
		server.serializeAttachment({ open }); // survives hibernation
		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(ws, message) {
		if (ws.deserializeAttachment()?.open) {
			const size = typeof message === 'string' ? new TextEncoder().encode(message).byteLength : message.byteLength;
			if (size > OPEN_MAX_BYTES) { ws.close(1009, 'Message too big'); return; }
		}
		for (const socket of this.state.getWebSockets()) {
			if (socket !== ws) {
				try { socket.send(message); } catch {}
			}
		}
	}

	async webSocketClose() {}
	async webSocketError() {}
}

export default {
	async fetch() {
		return new Response('DO WebSocket Router is running', { status: 200 });
	}
};
