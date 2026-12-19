// Error reports (see the Updates page): kept apart from updater.js, which does not talk to any server except to download Ampere.
// ─── Error reports: when an update, install or revert fails, Ampere sends a short anonymous report so it can be fixed ───
// Sent: kind, step, Ampere version(s), a short message (paths removed), a file name, and the random install ID (hashed on the server).
// Never sent: your settings, shortcuts, searches, files' contents, or anything else. Off with the switch on the Updates page.
export const REPORT_URL = 'https://proelectriccoder.pages.dev/api/ampere-stats';
export const REPORT_OFF_KEY = 'ampere-no-error-reports';
const REPORT_QUEUE_KEY = 'ampere-error-queue';
const scrubMessage = (m) => String(m ?? '').replace(/chrome-extension:\/\/[a-z]{32}/g, 'ext:/').replace(/[A-Za-z]:\\[^\s'"]*/g, '<path>').replace(/\/(?:home|Users|root)\/[^\s'"]*/g, '<path>').replace(/\s+/g, ' ').trim().slice(0, 300);
async function sendReport(item) {
	const res = await fetch(REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item), signal: AbortSignal.timeout(8000) });
	return res.ok;
}
export async function reportUpdateError({ kind = 'update', stage = 'other', message = '', file = '', to = '' } = {}) {
	try {
		const st = await chrome.storage.local.get([REPORT_OFF_KEY, 'ampere-install-id', REPORT_QUEUE_KEY]);
		if (st[REPORT_OFF_KEY]) return false;
		const item = { type: 'error', kind, stage, version: chrome.runtime.getManifest().version, message: scrubMessage(message) || 'unknown error' };
		if (/^\d+\.\d+\.\d+$/.test(to)) item.to = to;
		if (file) item.file = String(file).slice(0, 80);
		if (/^[0-9a-f-]{36}$/i.test(st['ampere-install-id'] || '')) item.installId = st['ampere-install-id'];
		try { if (await sendReport(item)) return true; } catch { /* offline: keep it for later */ }
		const queue = Array.isArray(st[REPORT_QUEUE_KEY]) ? st[REPORT_QUEUE_KEY] : [];
		queue.push(item); await chrome.storage.local.set({ [REPORT_QUEUE_KEY]: queue.slice(-10) });
	} catch { /* reporting must never cause another error */ }
	return false;
}
export async function flushErrorReports() {
	try {
		const st = await chrome.storage.local.get([REPORT_OFF_KEY, REPORT_QUEUE_KEY]);
		const queue = Array.isArray(st[REPORT_QUEUE_KEY]) ? st[REPORT_QUEUE_KEY] : [];
		if (!queue.length) return;
		if (st[REPORT_OFF_KEY]) { await chrome.storage.local.remove(REPORT_QUEUE_KEY); return; }
		const left = [];
		for (const item of queue) { try { if (!(await sendReport(item))) left.push(item); } catch { left.push(item); } }
		await chrome.storage.local.set({ [REPORT_QUEUE_KEY]: left });
	} catch { /* try again next time */ }
}
