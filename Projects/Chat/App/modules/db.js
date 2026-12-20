export const DB = {
	_db: null,
	onChange: null,   // (sessionId) => void — set by drive-sync to queue a Google Drive backup

	async _open() {
		if (this._db) return this._db;
		this._db = await new Promise((res, rej) => {
			const r = indexedDB.open('PECChatDB', 3);
			r.onupgradeneeded = e => {
				const d = e.target.result;
				if (!d.objectStoreNames.contains('sessions'))
					d.createObjectStore('sessions', { keyPath: 'id' });
				if (!d.objectStoreNames.contains('messages')) {
					const ms = d.createObjectStore('messages', { keyPath: 'id' });
					ms.createIndex('sessionId', 'sessionId');
				}
			};
			r.onsuccess = e => { const d = e.target.result; d.onversionchange = () => { d.close(); this._db = null; }; res(d); };   // let a newer tab upgrade the database
			r.onerror   = e => rej(e.target.error);
			r.onblocked = () => rej(new Error('Close the other ChatRooms tabs to finish updating the chat database'));
		});
		return this._db;
	},

	_p(r) {
		return new Promise((res, rej) => {
			r.onsuccess = e => res(e.target.result);
			r.onerror   = e => rej(e.target.error);
		});
	},

	async saveSession(s) {
		const db = await this._open();
		this.onChange?.(s.id);
		return this._p(db.transaction('sessions', 'readwrite').objectStore('sessions').put({
			id: s.id, owner: s.owner ?? null, name: s.name, type: s.type, isGroup: s.isGroup, theme: s.theme,
			createdAt: s.createdAt, lastActivity: s.lastActivity, lastMessage: s.lastMessage,
			roomId: s.roomId || null, wsUrl: s.wsUrl || null, groupName: s.groupName || null,
			peerName: s.peerName || null, peerAvatar: s.peerAvatar || null, bg: s.bg || null,
			myRole: s.myRole || 'member', groupIcon: s.groupIcon || null,
			groupOwner: s.groupOwner || null, groupManagers: s.groupManagers || [],
			membersData: s.membersData || {}, muted: !!s.muted, ttl: s.ttl || 0,
			pinned: !!s.pinned, archived: !!s.archived, markedUnread: !!s.markedUnread, lastMine: !!s.lastMine, lastSender: s.lastSender || null,
		}));
	},

	async saveMessage(m) {
		const db = await this._open();
		const toSave = { ...m };
		if (toSave.file) {
			toSave.file = { ...toSave.file };
			delete toSave.file.blobUrl;
			const keepVoice = toSave.file.voice && toSave.file.size <= 1.5 * 1024 * 1024;   // small voice notes stay playable after a reload
			if (toSave.file.dataUrl && !keepVoice && (toSave.file.size > 512 * 1024 || !toSave.file.mime?.startsWith('image/')))
				delete toSave.file.dataUrl;
		}
		this.onChange?.(m.sessionId);
		return this._p(db.transaction('messages', 'readwrite').objectStore('messages').put(toSave));
	},

	async deleteMessage(m) {
		const db = await this._open();
		this.onChange?.(m.sessionId);
		return this._p(db.transaction('messages', 'readwrite').objectStore('messages').delete(m.id));
	},

	// Deletes every stored message whose disappearing-message time is up (also for chats that are not open)
	async purgeExpired(now = Date.now()) {
		const db = await this._open(), sids = new Set();
		await new Promise((res, rej) => {
			const r = db.transaction('messages', 'readwrite').objectStore('messages').openCursor();
			r.onsuccess = e => { const c = e.target.result; if (!c) return res(); if (c.value.exp && c.value.exp <= now) { sids.add(c.value.sessionId); c.delete(); } c.continue(); };
			r.onerror = () => rej(r.error);
		});
		for (const sid of sids) this.onChange?.(sid);
		return sids.size;
	},

	async getSessions() {
		const db  = await this._open();
		const all = await this._p(db.transaction('sessions', 'readonly').objectStore('sessions').getAll());
		return all.sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
	},

	async getMessages(sid) {
		const db  = await this._open();
		const idx = db.transaction('messages', 'readonly').objectStore('messages').index('sessionId');
		const all = await this._p(idx.getAll(sid));
		return all.sort((a, b) => a.timestamp - b.timestamp);
	},

	async updateSession(id, partial) {
		const db = await this._open();
		const st = db.transaction('sessions', 'readwrite').objectStore('sessions');
		const ex = await this._p(st.get(id));
		if (ex) { this.onChange?.(id); return this._p(st.put({ ...ex, ...partial })); }
	},

	async deleteSession(id) {
		const db = await this._open();
		const t  = db.transaction(['sessions', 'messages'], 'readwrite');
		t.objectStore('sessions').delete(id);
		const idx  = t.objectStore('messages').index('sessionId');
		const keys = await this._p(idx.getAllKeys(id));
		keys.forEach(k => t.objectStore('messages').delete(k));
	},
};
