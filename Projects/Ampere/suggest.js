// Search suggestions. Only used when "Search suggestions" is switched on in Settings: the words you type are sent to the
// engine you are searching with (and to nobody else). Engines that are not listed here get no suggestions.
// Inside the installed extension the request goes straight to the engine. A normal web page is not allowed to do that
// (browsers block it), so there it goes through this site's /api/suggest, which asks the same engine for you.
const q = encodeURIComponent;
const GOOGLE = (t) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${q(t)}`;
export const ENDPOINTS = {
	google: GOOGLE,
	maps: GOOGLE,
	youtube: (t) => `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${q(t)}`,
	bing: (t) => `https://api.bing.com/osjson.aspx?query=${q(t)}`,
	duckduckgo: (t) => `https://duckduckgo.com/ac/?type=list&q=${q(t)}`,
	brave: (t) => `https://search.brave.com/api/suggest?q=${q(t)}`,
	wikipedia: (t) => `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=8&origin=*&search=${q(t)}`
};

export const canSuggest = (engineId) => Object.hasOwn(ENDPOINTS, engineId);

// Up to 8 short strings from an engine's answer, without the word that was typed
export function parseSuggestions(data, word) {
	const list = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
	const w = String(word || '').trim().toLowerCase();
	return list.filter((s) => typeof s === 'string' && s.length > 0 && s.length <= 100 && s.toLowerCase() !== w).slice(0, 8);
}

const inExtension = () => typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;

// Returns up to 8 suggestion strings, or [] when there is nothing (or the request fails or is cancelled)
export async function suggest(engineId, text, signal) {
	const word = String(text || '').trim();
	if (!canSuggest(engineId) || !word || word.length > 100) return [];
	const url = inExtension() ? ENDPOINTS[engineId](word) : `/api/suggest?e=${q(engineId)}&q=${q(word)}`;
	try {
		const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
		if (!res.ok) return [];
		return parseSuggestions(JSON.parse(await res.text()), word);
	} catch { return []; }
}
