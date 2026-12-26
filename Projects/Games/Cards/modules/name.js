// The name used when the name box is left empty: Player plus four random hex digits.
// It is kept in this browser, so a player keeps the same name between visits.
const KEY = 'getaway.name';
let name = null;

export function defaultName() {
	if (name) return name;
	try { const saved = localStorage.getItem(KEY); if (/^Player[0-9A-F]{4}$/.test(saved)) name = saved; } catch {}
	if (!name) {
		name = 'Player' + crypto.getRandomValues(new Uint16Array(1))[0].toString(16).toUpperCase().padStart(4, '0');
		try { localStorage.setItem(KEY, name); } catch {}
	}
	return name;
}
