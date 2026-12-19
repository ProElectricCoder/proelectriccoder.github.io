// Safer updates: the version you have is saved before anything is replaced, and put back if the new files fail to write.
// (Kept apart from updater.js, which only downloads, stages, checks and writes.)
import { STAGE_FILE, packRelease, unpackRelease, readBytesFrom, writeFileChunked, applyRelease, checkStaged, discardStage, isSafeFileName } from './update-steps.js';

export const BACKUP_FILE = 'previous-version.json';   // the version you updated from, kept so you (or Ampere) can go back

// Before anything is replaced, the files about to change are saved (and read back) in BACKUP_FILE. Files the new version adds are listed
// in "added", so going back can remove them again.
export async function createBackup(dir, names, toVersion, onFile = null) {
	const existing = {}, added = [];
	for (const n of names) { try { existing[n] = await readBytesFrom(dir, n); } catch { added.push(n); } }
	let from = '';
	try { from = JSON.parse(new TextDecoder().decode(existing['manifest.json'])).version; } catch { /* checked below */ }
	if (!from) throw new Error('the installed version could not be read, so it cannot be saved first');
	const step = (pct) => onFile?.({ type: 'step', step: 'backup', pct });
	step(0);
	const pack = await packRelease(existing, from, (p, n) => { step(p * 0.4); onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 40 }); });
	pack.added = added; pack.to = toVersion;
	await writeFileChunked(dir, BACKUP_FILE, new TextEncoder().encode(JSON.stringify(pack)), (p) => { step(40 + p * 0.4); for (const n of Object.keys(existing)) onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 40 + p * 0.4 }); }, 99);
	let back;
	try { back = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, BACKUP_FILE))); } catch { throw new Error(`${BACKUP_FILE} cannot be read back`); }
	const { problems } = await unpackRelease(back);
	if (problems.length) throw new Error(`${BACKUP_FILE} did not pass its checks: ${problems.join('; ')}`);
	step(100); for (const n of Object.keys(existing)) onFile?.({ type: 'step-file', step: 'backup', name: n, pct: 100 });
	return { from, to: toVersion, added };
}

// Puts the saved version back (and removes the files the newer version added). Returns { version, added }.
export async function restoreBackup(dir, onFile = null) {
	let pack;
	try { pack = JSON.parse(new TextDecoder().decode(await readBytesFrom(dir, BACKUP_FILE))); }
	catch { throw new Error('There is no saved previous version in this folder.'); }
	if (!pack || pack.format !== 1 || typeof pack.files !== 'object' || pack.files === null) throw new Error('The saved previous version is not a valid file.');
	const { files, problems } = await unpackRelease(pack);
	if (problems.length) throw new Error('The saved previous version is damaged: ' + problems.join('; '));
	let mf; try { mf = JSON.parse(new TextDecoder().decode(files['manifest.json'])); } catch { mf = null; }
	if (!mf || mf.manifest_version !== 3 || mf.version !== pack.version) throw new Error('The saved previous version has no valid manifest.json.');
	await applyRelease(dir, files, () => {}, onFile);
	const added = Array.isArray(pack.added) ? pack.added.filter(isSafeFileName) : [];
	for (const n of added) { try { await dir.removeEntry(n); } catch { /* already gone */ } }
	return { version: pack.version, from: pack.to || '', added };
}

// Stage → check → back up → apply. setState(stage) lets the caller record progress: 'writing', 'applying', then null when done.
// onFile also gets { type: 'step' | 'step-file', step: 'save' | 'check' | 'backup', ... } so each step can have its own bars.
// If writing the new files goes wrong, the saved version is put back at once. Errors carry .stage (and .restored when that worked).
export async function installRelease(dir, files, version, { onStage = () => {}, setState = async () => {}, onFile = null } = {}) {
	const step = (name, pct) => onFile?.({ type: 'step', step: name, pct });
	const stepFile = (name, file, pct) => onFile?.({ type: 'step-file', step: name, name: file, pct });
	const names = Object.keys(files);
	const fail = (stage, message, extra = {}) => Object.assign(new Error(message), { stage }, extra);
	onStage('Saving the new version…');
	await setState('writing');
	step('save', 0);
	for (const n of names) { stepFile('save', n, 0); stepFile('check', n, 0); stepFile('backup', n, 0); }
	try {
		const pack = await packRelease(files, version, (p, n) => { step('save', p * 0.3); stepFile('save', n, 50); });
		await writeFileChunked(dir, STAGE_FILE, new TextEncoder().encode(JSON.stringify(pack)), (p) => { step('save', 30 + p * 0.7); for (const n of names) stepFile('save', n, 50 + p / 2); }, 99);
		step('save', 100); for (const n of names) stepFile('save', n, 100);
	} catch (e) { await discardStage(dir); await setState(null); throw fail('save', `Could not save ${STAGE_FILE}: ${e.message}`); }
	onStage('Checking the new version…');
	step('check', 0);
	const check = await checkStaged(dir, version, (p) => step('check', p), (n, p) => stepFile('check', n, p));
	if (check.problems.length) {
		await discardStage(dir);
		await setState(null);
		throw fail('check', 'The downloaded update did not pass its checks, so nothing was changed: ' + check.problems.join('; '));
	}
	step('check', 100);
	onStage('Saving the current version…');
	let backup;
	try { backup = await createBackup(dir, Object.keys(check.files), version, onFile); }
	catch (e) { await discardStage(dir); await setState(null); throw fail('backup', `Nothing was changed, because the current version could not be saved first: ${e.message}`); }
	await setState('applying');
	try { await applyRelease(dir, check.files, onStage, onFile); }
	catch (e) {
		let restored = false, why = '';
		try { await restoreBackup(dir); restored = true; } catch (r) { why = r.message; }
		await discardStage(dir); await setState(null);
		throw fail(e.stage || 'install', `${e.message}. ` + (restored ? `The previous version (v${backup.from}) was put back.` : `Putting the previous version back also failed (${why}).`), { restored, file: e.file });
	}
	await discardStage(dir);
	await setState(null);
	return backup;
}
