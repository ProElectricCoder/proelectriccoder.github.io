// Limits for files arriving from other peers. A peer controls every number in a transfer, so none of them is trusted.
import { CHUNK_SIZE } from './constants.js';

export const MAX_FILE_BYTES = 500 * 1024 * 1024;                     // same cap the sender enforces
export const MAX_INCOMING = 8;                                       // transfers in flight per chat
export const MAX_CHUNKS = Math.ceil((MAX_FILE_BYTES * 4 / 3 + 1024 * 1024) / CHUNK_SIZE);   // base64 of the largest file plus gzip and encryption overhead

// Returns the entry to store for a file-meta message, or null if the message is not acceptable
export function acceptFileMeta(inFiles, data) {
	if (!data || typeof data.id !== 'string' || !data.id || data.id.length > 100) return null;
	if (!inFiles.has(data.id) && inFiles.size >= MAX_INCOMING) return null;
	const chunks = data.chunks;
	if (!Number.isInteger(chunks) || chunks < 0 || chunks > MAX_CHUNKS) return null;
	return { meta: data, chunks: [], bytes: 0 };
}

// Adds a chunk to an entry. Returns false (and the caller drops the transfer) if it is malformed or exceeds what the meta promised.
export function acceptFileChunk(entry, data) {
	if (!entry || !data || typeof data.data !== 'string') return false;
	if (entry.chunks.length >= entry.meta.chunks) return false;
	if (data.data.length > CHUNK_SIZE * 2) return false;
	entry.chunks.push(data.data);
	entry.bytes += data.data.length;
	return true;
}

// How large the decompressed file may be: what the sender declared, never more than the overall cap
export function inflateLimit(meta) {
	const declared = Number(meta?.origSize);
	return Number.isFinite(declared) && declared > 0 ? Math.min(MAX_FILE_BYTES, declared + 1024) : MAX_FILE_BYTES;
}
