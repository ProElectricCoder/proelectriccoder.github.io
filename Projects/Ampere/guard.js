// Start-up guard. Right after an update Ampere is "on probation": if the new version cannot finish starting this page
// (a script error before it is ready, or it never becomes ready), Ampere asks the Updates page to go back to the saved version.
// This is a plain script, not a module, so it still runs when NewTabJS.js has a syntax error.
(() => {
	const PROBATION = 'ampere-probation', REQUEST = 'ampere-revert-request';
	const WAIT_MS = 10000;
	try {
		if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
		const errors = [];
		const note = (m) => { if (errors.length < 3) errors.push(String(m || 'error').replace(/\s+/g, ' ').slice(0, 140)); };
		addEventListener('error', (e) => { if (e.target === window || !e.target) note(e.message + (e.filename ? ' (' + e.filename.split('/').pop() + (e.lineno ? ':' + e.lineno : '') + ')' : '')); });
		addEventListener('unhandledrejection', (e) => note('unhandled: ' + (e.reason && e.reason.message || e.reason)));
		chrome.storage.local.get(PROBATION).then((st) => {
			const p = st[PROBATION];
			if (!p) return;
			const running = chrome.runtime.getManifest().version;
			if (p.version !== running || Date.now() - (p.at || 0) > 24 * 60 * 60 * 1000) { chrome.storage.local.remove(PROBATION); return; }   // not this update, or too old to blame on it
			const decide = () => {
				if (window.__ampereReady && !errors.length) { chrome.storage.local.remove(PROBATION); return; }   // started cleanly: the update is accepted
				if (window.__ampereReady) { chrome.storage.local.remove(PROBATION); return; }                    // started, with later errors: keep it
				chrome.storage.local.set({ [REQUEST]: { version: running, from: p.from || '', at: Date.now(), reason: errors.length ? 'The new tab page failed to start: ' + errors.join(' | ') : 'The new tab page did not finish starting within ' + WAIT_MS / 1000 + ' seconds.' } })
					.then(() => { location.replace(chrome.runtime.getURL('Updates.html?revert=auto')); });
			};
			setTimeout(decide, WAIT_MS);
		}).catch(() => {});
	} catch { /* the guard must never break the page */ }
})();
