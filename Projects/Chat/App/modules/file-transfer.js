import { needsOwnConnection } from './ampere-link.js';
import { CHUNK_SIZE } from './constants.js';
import { S, uid, getAid, cleanId, expAt, TTL_VALID } from './state.js';
import { DB } from './db.js';
import { el, escH, fmtTime, toast, sleep, bufB64, b64Buf, selId } from './utils.js';
import { gzip, gunzip } from './compress.js';
import { Crypt } from './crypto.js';
import { buildFileCard, loadLazy, getBatchSiblings } from './file-preview.js';
import { getActiveSess, peerName, safeSend } from './sessions.js';
import { renderChatList, addSysMsg } from './chat-render.js';
import { notifyMessage } from './notify.js';
import { MAX_FILE_BYTES, inflateLimit } from './file-limits.js';

// extra: { voice: { dur, peaks } } marks a voice message
export async function sendFile(file, sess, batchId, extra = {}) {
	if (!sess) sess = getActiveSess();
	if (!sess?.connected) { toast('Not connected'); return; }
	if (needsOwnConnection(sess, 'files')) return;
	if (file.size > MAX_FILE_BYTES) { toast('Max 500 MB per file'); return; }
	const xferId = 'ft_' + Date.now() + '_' + uid(), isEnc = S.encEnabled && !!Crypt.key;
	const localUrl = URL.createObjectURL(file);
	const meta = { name: file.name, size: file.size, mime: file.type || 'application/octet-stream' };
	if (extra.voice) meta.voice = cleanVoice(isEnc ? { dur: extra.voice.dur } : extra.voice);   // no waveform in the clear for encrypted chats
	const msgId = addSendingFileBubble(sess, meta, localUrl, xferId, batchId);
	try {
		let buf = await file.arrayBuffer(); buf = await gzip(buf);
		if (isEnc) buf = await Crypt.encBuf(buf);
		const b64 = bufB64(buf), nChunks = Math.ceil(b64.length / CHUNK_SIZE);
		safeSend(sess, { type: 'file-meta', id: xferId, name: file.name, origSize: file.size, compressedSize: buf.byteLength, mime: file.type || 'application/octet-stream', chunks: nChunks, encrypted: isEnc, compressed: true, batchId: batchId || null, displayName: S.displayName, aid: getAid(), voice: meta.voice || null, ttl: sess.ttl || 0 });
		for (let i = 0; i < nChunks; i++) {
			if (!sess.connected) throw new Error('the connection dropped while sending');   // safeSend would silently drop the rest
			safeSend(sess, { type: 'file-chunk', id: xferId, index: i, data: b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE) });
			if (i % 4 === 0) { await sleep(0); updateXferProgress(msgId, (i + 1) / nChunks); }
		}
		if (!sess.connected) throw new Error('the connection dropped while sending');
		safeSend(sess, { type: 'file-done', id: xferId });
		finalizeFileBubble(msgId, meta, localUrl, isEnc, sess, batchId);
	} catch (e) {
		toast('Send failed: ' + e.message);
		URL.revokeObjectURL(localUrl);
		removeFileBubble(msgId);
	}
}

export async function receiveFile(sess, id, peerId) {
	const entry = sess.inFiles.get(id); if (!entry) return;
	sess.inFiles.delete(id);
	const { meta, chunks } = entry;
	let buf = b64Buf(chunks.join(''));
	if (meta.encrypted) {
		if (!Crypt.key) { addSysMsg(sess, `⚠ Cannot decrypt ${meta.name}`); return; }
		try { buf = await Crypt.decBuf(buf); } catch { addSysMsg(sess, `⚠ Decrypt failed: ${meta.name}`); return; }
	}
	if (meta.compressed) {
		try { buf = await gunzip(buf, inflateLimit(meta)); } catch { addSysMsg(sess, `⚠ Decompress failed: ${meta.name}`); return; }
	}
	const blob = new Blob([buf], { type: meta.mime });
	const url = URL.createObjectURL(blob);
	addFileBubble(sess, { name: meta.name, size: meta.origSize || meta.size, mime: meta.mime, voice: cleanVoice(meta.voice) }, url, false, meta.encrypted, meta.batchId || null, peerId, { id: cleanId(meta.id), aid: typeof meta.aid === 'string' ? meta.aid.slice(0, 80) : '', ttl: TTL_VALID.has(meta.ttl) ? meta.ttl : sess.ttl });
}

// Voice-note details come from the network: keep only a duration and a short list of 0-100 levels
export function cleanVoice(v) {
	if (!v || typeof v !== 'object') return undefined;
	const dur = Math.min(600, Math.max(0, Number(v.dur) || 0));
	const peaks = Array.isArray(v.peaks) ? v.peaks.slice(0, 64).map(p => Math.min(100, Math.max(0, Math.round(Number(p) || 0)))) : undefined;
	return peaks?.length ? { dur, peaks } : { dur };
}

// Keep small voice notes in the local history so they still play after a reload
function persistVoice(m) {
	if (!m.file?.voice || !m.file.blobUrl || m.file.size > 1.5 * 1024 * 1024) return;
	fetch(m.file.blobUrl).then(r => r.blob()).then(b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }))
		.then(d => { m.file.dataUrl = d; DB.saveMessage(m); }).catch(() => {});
}

function addSendingFileBubble(sess, meta, url, xferId, batchId) {
	const msgId = xferId;   // the transfer id doubles as the shared message id
	if (S.activeId === sess.id) {
		const c = el('messages'); if (!c) return msgId;
		const d = document.createElement('div'); d.className = 'msg mine'; d.dataset.msgId = msgId;
		d.innerHTML = `<div class="msg-meta">${escH(S.displayName)} · ${fmtTime(Date.now())}</div><div class="msg-bubble fp-bubble">${buildFileCard(meta, url, true, 0)}</div>`;
		c.appendChild(d); c.scrollTop = c.scrollHeight; loadLazy(d);
	}
	return msgId;
}

function updateXferProgress(msgId, pct) {
	const d = document.querySelector(`[data-msg-id="${selId(msgId)}"]`); if (!d) return;
	const bar = d.querySelector('.fp-bar-fill'); if (bar) bar.style.width = (pct * 100).toFixed(0) + '%';
	const pctEl = d.querySelector('.fp-pct'); if (pctEl) pctEl.textContent = Math.round(pct * 100) + '%';
}

function finalizeFileBubble(msgId, meta, url, enc, sess, batchId) {
	const d = document.querySelector(`[data-msg-id="${selId(msgId)}"]`);
	if (d) {
		const bub = d.querySelector('.msg-bubble');
		if (bub) { bub.innerHTML = buildFileCard(meta, url, false, 0, getBatchSiblings(sess, batchId, msgId)); loadLazy(bub); }
	}
	const m = { id: msgId, sessionId: sess.id, type: 'file', content: meta.name, sender: S.displayName, mine: true, timestamp: Date.now(), exp: expAt(Date.now(), sess.ttl), enc, aid: getAid(), file: { name: meta.name, size: meta.size, mime: meta.mime, blobUrl: url, batchId: batchId || null, ...(meta.voice ? { voice: meta.voice } : {}) } };
	sess.messages.push(m); sess.lastMessage = '📎 ' + meta.name; sess.lastActivity = m.timestamp;
	DB.saveMessage(m); DB.updateSession(sess.id, { lastMessage: sess.lastMessage, lastActivity: sess.lastActivity });
	persistVoice(m);
	renderChatList();
}

function removeFileBubble(msgId) { document.querySelector(`[data-msg-id="${selId(msgId)}"]`)?.remove(); }

function addFileBubble(sess, meta, url, mine, enc, batchId, peerId, extra = {}) {
	const sender = mine ? S.displayName : peerName(sess, peerId || 'remote');
	if (extra.id && sess.messages.some(x => x.id === extra.id)) return;
	const m = { id: extra.id || 'file_' + Date.now() + '_' + uid(), sessionId: sess.id, type: 'file', content: meta.name, sender, mine, timestamp: Date.now(), exp: expAt(Date.now(), mine ? sess.ttl : extra.ttl), enc, aid: extra.aid || undefined, file: { name: meta.name, size: meta.size, mime: meta.mime, blobUrl: url, batchId: batchId || null, ...(meta.voice ? { voice: meta.voice } : {}) } };
	sess.messages.push(m); sess.lastMessage = '📎 ' + meta.name; sess.lastActivity = m.timestamp;
	DB.saveMessage(m); DB.updateSession(sess.id, { lastMessage: sess.lastMessage, lastActivity: sess.lastActivity });
	persistVoice(m);
	if (!mine && S.activeId !== sess.id) sess.unread++;
	if (!mine) notifyMessage(sess, m);
	if (S.activeId === sess.id) {
		const c = el('messages'); if (!c) { renderChatList(); return; }
		const batchSiblings = getBatchSiblings(sess, batchId, m.id);
		const d = document.createElement('div'); d.className = `msg ${mine ? 'mine' : 'theirs'}`; d.dataset.msgId = m.id;
		d.innerHTML = `<div class="msg-meta">${escH(sender)} · ${fmtTime(m.timestamp)}${enc ? '<span class="enc-badge">🔒 enc</span>' : ''}</div><div class="msg-bubble fp-bubble">${buildFileCard(meta, url, false, 0, batchSiblings)}</div>`;
		c.appendChild(d); c.scrollTop = c.scrollHeight; loadLazy(d);
	}
	renderChatList();
}

export function renderFileBubbleFromMsg(container, m) {
	const side = m.mine ? 'mine' : 'theirs';
	const enc = m.enc ? '<span class="enc-badge">🔒 enc</span>' : '';
	const meta = m.file || { name: m.content, size: 0, mime: 'application/octet-stream' };
	const url = meta.blobUrl || meta.dataUrl || null;
	const batchFiles = [];
	if (meta.batchId && m.sessionId) {
		const sess = S.sessions.get(m.sessionId);
		if (sess) batchFiles.push(...getBatchSiblings(sess, meta.batchId, m.id));
	}
	const d = document.createElement('div'); d.className = `msg ${side}`; d.dataset.msgId = m.id;
	d.innerHTML = `<div class="msg-meta">${escH(m.sender)} · ${fmtTime(m.timestamp)}${enc}</div><div class="msg-bubble fp-bubble">${buildFileCard(meta, url, false, 0, batchFiles)}</div>`;
	container.appendChild(d); loadLazy(d);
}
