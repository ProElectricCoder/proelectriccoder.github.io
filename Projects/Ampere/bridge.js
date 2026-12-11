// Ampere <-> Ampere website. This runs only on the Ampere download page (see manifest.json).
// The page can ask which version is installed and ask Ampere to update itself; progress is passed back to the page.
// Nothing else is exposed: the page cannot read or write anything in the extension.
(() => {
	const MARK = 'ampere';
	const post = (msg) => window.postMessage({ mark: MARK, from: 'extension', ...msg }, location.origin);
	const hello = async () => {
		let folder = false, addons = [];
		try { const st = (await chrome.storage.local.get('ampere-status'))['ampere-status']; folder = !!st?.folder; addons = Array.isArray(st?.addons) ? st.addons.filter((x) => typeof x === 'string').slice(0, 50) : []; } catch { /* storage not available */ }
		post({ type: 'hello', version: chrome.runtime.getManifest().version, folder, addons });
	};
	window.addEventListener('message', async (e) => {
		if (e.source !== window || e.origin !== location.origin) return;
		const m = e.data;
		if (!m || m.mark !== MARK || m.from !== 'page') return;
		if (m.type === 'hello') hello();
		else if (m.type === 'install-addon' && typeof m.id === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(m.id)) {
			// a new tab opens (or the open one is used) and starts the install, because that is where the add-on list and folder access are
			await chrome.storage.local.set({ 'ampere-command': { type: 'install-addon', id: m.id, at: Date.now() } });
			chrome.runtime.sendMessage({ type: 'open-tab' }).catch(() => {});
			post({ type: 'accepted-addon', id: m.id });
		}
		else if (m.type === 'update') {
			// the popup does the update; it reads this note when it opens
			await chrome.storage.local.set({ 'ampere-command': { type: 'update', at: Date.now() } });
			chrome.runtime.sendMessage({ type: 'open-popup' }).catch(() => {});
			post({ type: 'accepted' });
		}
	});
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area === 'local' && changes['ampere-progress']?.newValue) post({ type: 'progress', progress: changes['ampere-progress'].newValue });
	});
	hello();
})();
