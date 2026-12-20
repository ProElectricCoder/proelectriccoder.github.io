// Ampere's Updates page: What's new, Check for Updates, and the one place that installs an update.
// Every updater (the Update button, auto-update, the website's Update button) opens this page with ?update=1.
import { REMOTE_BASE, compareVersions, downloadRelease, createUpdateProgress, getHandle, saveHandle, isStoreInstall } from './update-steps.js';
import { installRelease, restoreBackup } from './safe-update.js';
import { REPORT_OFF_KEY, reportUpdateError, flushErrorReports } from './report.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
const isVer = (v) => /^\d+(\.\d+)*$/.test(v || '');
const PROGRESS_KEY = 'ampere-progress';   // the Ampere website reads this to show progress
const publish = (snap) => { try { chrome.storage.local.set({ [PROGRESS_KEY]: { ...snap, at: Date.now() } }).catch(() => {}); } catch { /* not in the extension */ } };
try { document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch { /* no storage */ }

let installed = null, running = null, busy = false, stageEl = $('stage');
const SHOWN_FIRST = 5;

function say(html, bad) { const s = $('status'); s.className = 'status' + (bad ? ' bad' : ''); s.replaceChildren(); html.forEach((p) => s.append(p)); }
const b = (t) => { const e = document.createElement('b'); e.textContent = t; return e; };
const t = (s) => document.createTextNode(s);

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function renderReleases(host, list, newerThan) {
	host.replaceChildren();
	for (const r of list) {
		const box = el('div', 'rel');
		const head = el('div', 'rel-head');
		head.append(el('span', 'rel-v', 'v' + r.version));
		if (r.date) head.append(el('span', 'rel-date', r.date));
		if (newerThan && compareVersions(r.version, newerThan) > 0) head.append(el('span', 'rel-new', 'New'));
		box.append(head);
		if (r.summary) box.append(el('div', 'rel-sum', r.summary));
		if (Array.isArray(r.details) && r.details.length) { const ul = el('ul'); r.details.forEach((d) => ul.append(el('li', '', d))); box.append(ul); }
		host.append(box);
	}
}

async function readReleases(url) {
	try {
		const res = await fetch(url, { cache: 'no-store' });
		if (!res.ok) return [];
		const json = await res.json();
		return (Array.isArray(json) ? json : json.releases || []).filter((r) => r && isVer(r.version)).sort((a, b) => compareVersions(b.version, a.version));   // newest first
	} catch { return []; }
}

async function readInstalled() {
	try { const res = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }); if (res.ok) { const v = (await res.json()).version; if (isVer(v)) return v; } } catch { /* fall through */ }
	return running;
}

// ─── The folder Ampere keeps its files in (linked once, from the new tab's Settings or here) ───
async function getFolder() {
	let handle = await getHandle();
	const ask = (label, note, onClick) => new Promise((done) => {
		const btn = el('button', 'btn primary', label); btn.type = 'button';
		const p = el('p', 'hint', note);
		stageEl.replaceChildren(p, btn);
		publish({ state: 'waiting', text: 'Waiting for your OK on the Ampere updates page' });
		btn.onclick = async () => { try { done(await onClick()); } catch { done(null); } };
	});
	if (!handle) {
		handle = await ask('Choose the Ampere folder', 'Ampere needs to know where its files are. Choose the folder you loaded it from; this is asked once.', async () => {
			const h = await window.showDirectoryPicker({ mode: 'readwrite' }); await saveHandle(h); return h;
		});
		if (!handle) return null;
	}
	if (await handle.queryPermission({ mode: 'readwrite' }) !== 'granted') {
		const ok = await ask('Allow Ampere to change its files', 'Chrome needs your OK before Ampere can write to its folder.', async () => (await handle.requestPermission({ mode: 'readwrite' })) === 'granted' ? handle : null);
		if (!ok) return null;
	}
	stageEl.replaceChildren();
	return handle;
}
async function readData(handle) { try { return JSON.parse(await (await (await handle.getFileHandle('Updates.json')).getFile()).text()); } catch { return { autoUpdate: false, log: [], notify: null }; } }
async function writeData(handle, data) { const w = await (await handle.getFileHandle('Updates.json', { create: true })).createWritable(); await w.write(JSON.stringify(data, null, '\t')); await w.close(); }

// ─── Reload the extension and come back to this page ───
async function reloadBack(url) {
	try {
		const tab = chrome.tabs?.getCurrent ? await chrome.tabs.getCurrent() : null;
		await chrome.storage.local.set({ 'ampere-reopen': { at: Date.now(), tabId: tab?.id ?? null, url } });
	} catch { /* reload anyway */ }
	chrome.runtime.reload();
}

// ─── Install ───
async function install(remoteVersion) {
	if (busy) return; busy = true;
	$('checkBtn').disabled = true;
	let stage = 'download';
	try {
		const handle = await getFolder();
		if (!handle) { say([t('Folder access was not allowed, so nothing was changed.')], true); publish({ state: 'error', text: 'Folder access was not allowed, so nothing was changed.' }); return; }
		const from = installed;
		const data = await readData(handle);
		say([t('Updating to '), b('v' + remoteVersion), t('…')]);
		let last = 0;
		const progress = createUpdateProgress({ mount: stageEl, onChange: (s) => { stage = s.step || stage; const now = Date.now(); if (now - last > 120 || s.pct >= 100) { last = now; publish({ state: 'running', ...s }); } } });
		let backup;
		try {
			const files = await downloadRelease(REMOTE_BASE, (ev) => progress.handle(ev));
			stage = 'save';
			backup = await installRelease(handle, files, remoteVersion, {
				onStage: (m) => progress.stage(m), onFile: (ev) => progress.handle(ev),
				setState: async (st) => { data.pending = st ? { from, to: remoteVersion, stage: st } : null; await writeData(handle, data); }
			});
		} catch (e) {
			const msg = String(e.message).slice(0, 220);
			progress.fail(e.restored ? 'Update failed. The previous version was put back.' : 'Update failed. Nothing was changed.');
			const alt = document.createElement('a'); alt.href = 'https://proelectriccoder.pages.dev/Projects/Ampere/#download'; alt.target = '_blank'; alt.rel = 'noopener'; alt.textContent = 'download the new version as a ZIP';
			say([t('Update failed: ' + msg + (e.restored ? '' : ' Nothing else was changed.') + ' If it keeps failing, you can '), alt, t(' and unzip it over your Ampere folder.')], true);
			publish({ state: 'error', text: 'Update failed. ' + msg.slice(0, 120) });
			await reportUpdateError({ kind: 'update', stage: e.stage || stage, message: msg, file: e.file || '', to: remoteVersion });
			return;
		}
		progress.stage('Done. Reloading…');
		data.log = Array.isArray(data.log) ? data.log : [];
		data.log.push({ timestamp: new Date().toLocaleString(), from, to: remoteVersion, note: params.get('auto') ? 'Auto-updated from the updates page' : 'Updated from the updates page' });
		data.notify = null; data.pending = null; delete data.skip;
		await writeData(handle, data);
		// The new version is on probation: if its new tab page cannot start, guard.js sends us back to the saved version
		await chrome.storage.local.set({ 'ampere-probation': { version: remoteVersion, from, at: Date.now() }, 'ampere-backup': { from: backup.from, to: remoteVersion, at: Date.now() } });
		await chrome.storage.local.remove('ampere-skip');
		publish({ state: 'done', text: `Updated to v${remoteVersion}. Ampere is reloading.`, version: remoteVersion });
		say([t('Updated to '), b('v' + remoteVersion), t('. Ampere is reloading…')]);
		setTimeout(() => reloadBack(chrome.runtime.getURL('Updates.html?updated=' + encodeURIComponent(from))), 900);
	} catch (e) {
		say([t('Update failed: ' + String(e.message).slice(0, 160))], true);
		publish({ state: 'error', text: 'Update failed. ' + String(e.message).slice(0, 120) });
		await reportUpdateError({ kind: 'update', stage, message: String(e.message) });
	} finally { busy = false; $('checkBtn').disabled = false; }
}

// ─── Go back to the saved version (by hand, or automatically when the new version cannot start) ───
async function revert({ auto = false, reason = '' } = {}) {
	if (busy) return; busy = true;
	$('checkBtn').disabled = true;
	try {
		const meta = (await chrome.storage.local.get('ampere-backup'))['ampere-backup'] || {};
		const handle = await getFolder();
		if (!handle) { say([t('Folder access was not allowed, so nothing was changed.')], true); return; }
		say(meta.from ? [t((auto ? 'Ampere v' + installed + ' could not start, so Ampere is going back to ' : 'Going back to ')), b('v' + meta.from), t('…')] : [t('Going back…')]);
		const progress = createUpdateProgress({ mount: stageEl });
		let res;
		try { res = await restoreBackup(handle, (ev) => progress.handle(ev)); }
		catch (e) {
			progress.fail('Could not go back.');
			say([t('Could not go back: ' + String(e.message).slice(0, 200))], true);
			await reportUpdateError({ kind: 'revert', stage: 'revert', message: e.message });
			return;
		}
		const bad = res.from || meta.to || installed;
		const data = await readData(handle);
		data.log = Array.isArray(data.log) ? data.log : [];
		data.log.push({ timestamp: new Date().toLocaleString(), from: bad, to: res.version, note: auto ? 'Went back automatically: ' + String(reason).slice(0, 160) : 'Went back by hand' });
		data.skip = bad; data.pending = null; data.notify = null;
		await writeData(handle, data);
		await chrome.storage.local.set({ 'ampere-skip': bad });
		await chrome.storage.local.remove(['ampere-probation', 'ampere-backup', 'ampere-revert-request']);
		if (auto) await reportUpdateError({ kind: 'boot', stage: 'health', message: reason, to: res.version });
		progress.stage('Done. Reloading…');
		say([t('Went back to '), b('v' + res.version), t('. Ampere is reloading…')]);
		// If the version we left added this page itself, it is gone now: go to the new tab instead
		const target = res.added.includes('Updates.html') ? 'chrome://newtab/' : chrome.runtime.getURL('Updates.html?reverted=' + encodeURIComponent(bad));
		setTimeout(() => reloadBack(target), 900);
	} catch (e) {
		say([t('Could not go back: ' + String(e.message).slice(0, 160))], true);
		await reportUpdateError({ kind: 'revert', stage: 'revert', message: e.message });
	} finally { busy = false; $('checkBtn').disabled = false; }
}

// ─── Check ───
async function check(andInstall) {
	if (busy) return;
	$('checkBtn').disabled = true; stageEl.replaceChildren();
	say([t('Checking for a new version…')]);
	let remote;
	try {
		const res = await fetch(REMOTE_BASE + 'manifest.json?_=' + Date.now(), { cache: 'no-store' });
		if (!res.ok) throw new Error('HTTP ' + res.status);
		remote = (await res.json()).version;
		if (!isVer(remote)) throw new Error('bad version');
	} catch {
		say([t('Could not reach the update server. Check your connection and try again.')], true);
		publish({ state: 'error', text: 'Could not reach the update server.' });
		$('checkBtn').disabled = false; return;
	}
	$('checkBtn').disabled = false;
	const done = $('checked'); done.hidden = false; done.textContent = 'Last checked ' + new Date().toLocaleTimeString();
	if (compareVersions(remote, installed) <= 0) {
		$('incoming').hidden = true;
		say([b("You're up to date. "), t('Ampere v' + installed + ' is the newest version.')]);
		publish({ state: 'done', text: `Ampere v${installed} is already the newest version.` });
		return;
	}
	const skipped = (await chrome.storage.local.get('ampere-skip'))['ampere-skip'] === remote;
	if (skipped && !andInstall) {
		say([b('Version ' + remote + ' is skipped. '), t('You went back from it, so Ampere will not install it by itself.')]);
		const again = el('button', 'btn', 'Try v' + remote + ' again'); again.type = 'button';
		again.onclick = async () => { await chrome.storage.local.remove('ampere-skip'); check(false); };
		stageEl.replaceChildren(again);
		return;
	}
	if (skipped) await chrome.storage.local.remove('ampere-skip');   // asked for from the website or a button: you want it
	say([b('Version ' + remote + ' is available. '), t('You have v' + installed + '.')]);
	const rels = (await readReleases(REMOTE_BASE + 'Changelog.json?_=' + Date.now())).filter((r) => compareVersions(r.version, installed) > 0 && compareVersions(r.version, remote) <= 0);
	if (rels.length) { $('incoming').hidden = false; $('incomingTitle').textContent = `Coming in v${remote}`; renderReleases($('incomingList'), rels, installed); }
	const btn = el('button', 'btn primary', 'Update to v' + remote); btn.type = 'button';
	btn.onclick = () => { btn.remove(); install(remote); };
	stageEl.replaceChildren(btn);
	if (andInstall) { btn.remove(); install(remote); }
}

// ─── Page ───
async function init() {
	const store = await isStoreInstall();   // installed from a browser store: only "What's new" is shown
	if (store) { document.documentElement.dataset.store = '1'; $('storeNote').hidden = false; }
	running = hasChrome && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : null;
	installed = hasChrome ? await readInstalled() : null;
	if (!hasChrome) { $('ver').textContent = 'Open this page from inside Ampere.'; $('checkBtn').disabled = true; $('auto').disabled = true; return; }
	$('ver').textContent = 'Installed: v' + installed;

	const all = await readReleases(chrome.runtime.getURL('Changelog.json'));
	const from = params.get('updated');
	if (isVer(from)) say([b('Updated to v' + running + '. '), t('You came from v' + from + '. Here is what changed.')]);
	const fresh = isVer(from) ? from : null;
	const render = (n) => { renderReleases($('newList'), all.slice(0, n), fresh); $('more').hidden = all.length <= n; };
	render(SHOWN_FIRST);
	$('more').onclick = () => render(all.length);
	if (!all.length) $('newList').append(el('p', 'hint', 'The list of changes could not be read.'));

	// New files are on disk but Chrome still runs the old version
	if (compareVersions(installed, running) > 0) {
		say([b('Reload to finish updating. '), t(`v${installed} is installed, Chrome is still running v${running}.`)]);
		const rb = el('button', 'btn primary', 'Reload Ampere'); rb.type = 'button';
		rb.onclick = () => reloadBack(chrome.runtime.getURL('Updates.html?updated=' + encodeURIComponent(running)));
		stageEl.replaceChildren(rb);
	}

	// Update automatically
	try {
		const h = await getHandle();
		if (h && await h.queryPermission({ mode: 'readwrite' }) === 'granted') $('auto').checked = !!(await readData(h)).autoUpdate;
	} catch { /* unchecked */ }
	$('auto').onchange = async () => {
		const want = $('auto').checked;
		const h = await getFolder();
		if (!h) { $('auto').checked = !want; return; }
		const d = await readData(h); d.autoUpdate = want; await writeData(h, d);
		try { localStorage.removeItem('ampere-auto-try'); } catch { /* ignore */ }
	};

	$('checkBtn').onclick = () => check(false);
	// Go back: the card, the automatic request from guard.js, and the report switch
	const meta = (await chrome.storage.local.get('ampere-backup'))['ampere-backup'];
	if (meta && meta.to === installed && isVer(meta.from)) {
		$('revertCard').hidden = false;
		$('revertText').textContent = `You updated from v${meta.from} to v${installed}. If something is wrong with this version you can go back to v${meta.from}.`;
		$('revertBtn').textContent = 'Go back to v' + meta.from;
		$('revertBtn').onclick = () => { if (confirm(`Go back to v${meta.from}? Ampere will skip v${installed} until you ask for it again.`)) revert({}); };
	}
	const off = (await chrome.storage.local.get(REPORT_OFF_KEY))[REPORT_OFF_KEY];
	$('reports').checked = !off;
	$('reports').onchange = () => { if ($('reports').checked) chrome.storage.local.remove(REPORT_OFF_KEY); else chrome.storage.local.set({ [REPORT_OFF_KEY]: true }); };
	flushErrorReports();
	const was = params.get('reverted');
	if (isVer(was)) say([b('Went back. '), t('v' + was + ' had a problem here and is skipped; Ampere will not install it by itself.')]);
	if (params.get('revert') === 'auto') {
		const req = (await chrome.storage.local.get('ampere-revert-request'))['ampere-revert-request'] || {};
		return revert({ auto: true, reason: req.reason || 'The new version could not start.' });
	}
	if (!store && params.get('update') === '1' && compareVersions(installed, running) <= 0) check(true);
}
init();
