// A tiny Firestore client over the REST API, just big enough for the chat engine's signaling
// (documents, set / update / get, and listening by polling). It exists because the extension may not load the
// Firebase SDK from the internet, and signing in with the SDK does not work on an extension page.
// Usage: const db = makeFirestore({ projectId, getToken }); engine.init(db);  and call installFieldValue() once.
// The listeners poll about once a second; they are only used while a connection is being set up.

const enc = (v) => {
	if (v === null || v === undefined) return { nullValue: null };
	if (v && v.__serverTimestamp) return { timestampValue: new Date().toISOString() };
	if (typeof v === 'string') return { stringValue: v };
	if (typeof v === 'boolean') return { booleanValue: v };
	if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
	if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
	if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, enc(x)])) } };
	return { stringValue: String(v) };
};
const dec = (v) => {
	if (!v) return null;
	if ('stringValue' in v) return v.stringValue;
	if ('integerValue' in v) return Number(v.integerValue);
	if ('doubleValue' in v) return v.doubleValue;
	if ('booleanValue' in v) return v.booleanValue;
	if ('timestampValue' in v) return v.timestampValue;
	if ('nullValue' in v) return null;
	if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
	if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
	return null;
};
const decodeDoc = (d) => Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, dec(x)]));

// The engine calls firebase.firestore.FieldValue.serverTimestamp(); give it something to call
export function installFieldValue(g = globalThis) {
	if (!g.firebase) g.firebase = {};
	if (!g.firebase.firestore) g.firebase.firestore = {};
	g.firebase.firestore.FieldValue = { serverTimestamp: () => ({ __serverTimestamp: true }) };
}

export function makeFirestore({ projectId, getToken, base = 'https://firestore.googleapis.com/v1', pollMs = 1000, fetchFn = (...a) => fetch(...a) }) {
	const root = `${base}/projects/${projectId}/databases/(default)/documents`;
	const call = async (url, init = {}) => {
		const res = await fetchFn(url, { ...init, headers: { 'Authorization': 'Bearer ' + await getToken(), 'Content-Type': 'application/json' } });
		if (res.status === 404) return null;
		if (!res.ok) throw new Error('Firestore ' + res.status);
		return res.json();
	};
	const snap = (id, raw) => ({ id, exists: !!raw, data: () => (raw ? decodeDoc(raw) : undefined) });

	function docRef(path) {
		const url = `${root}/${path}`;
		const maskQ = (keys) => keys.map((k) => 'updateMask.fieldPaths=' + encodeURIComponent('`' + k + '`')).join('&');
		const body = (data) => JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])) });
		const ref = {
			id: path.split('/').pop(), path,
			collection: (name) => colRef(`${path}/${name}`),
			async get() { return snap(ref.id, await call(url)); },
			// set() replaces the document; with { merge: true } only the given fields change
			async set(data, opts) { await call(opts?.merge ? `${url}?${maskQ(Object.keys(data))}` : url, { method: 'PATCH', body: body(data) }); },
			// update() changes the given fields of a document that must exist
			async update(data) { if (!await call(`${url}?${maskQ(Object.keys(data))}&currentDocument.exists=true`, { method: 'PATCH', body: body(data) })) throw new Error('Document does not exist'); },
			onSnapshot(cb, onError) {
				let last = null, stopped = false, timer = 0;
				const tick = async () => {
					if (stopped) return;
					try {
						const raw = await call(url), stamp = raw ? raw.updateTime : 'none';
						if (stamp !== last) { last = stamp; cb(snap(ref.id, raw)); }
					} catch (e) { if (onError) onError(e); }
					if (!stopped) timer = setTimeout(tick, pollMs);
				};
				tick();
				return () => { stopped = true; clearTimeout(timer); };
			}
		};
		return ref;
	}

	function colRef(path) {
		const ref = {
			doc: (id) => docRef(`${path}/${id}`),
			onSnapshot(cb, onError) {
				const seen = new Map(); let stopped = false, timer = 0;
				const tick = async () => {
					if (stopped) return;
					try {
						const out = await call(`${root}/${path}?pageSize=300`);
						const changes = [];
						for (const d of out?.documents || []) {
							const id = d.name.split('/').pop();
							if (!seen.has(id)) { seen.set(id, d.updateTime); changes.push({ type: 'added', doc: snap(id, d) }); }
							else if (seen.get(id) !== d.updateTime) { seen.set(id, d.updateTime); changes.push({ type: 'modified', doc: snap(id, d) }); }
						}
						if (changes.length) cb({ docChanges: () => changes });
					} catch (e) { if (onError) onError(e); }
					if (!stopped) timer = setTimeout(tick, pollMs);
				};
				tick();
				return () => { stopped = true; clearTimeout(timer); };
			}
		};
		return ref;
	}
	return { collection: (name) => colRef(name) };
}
