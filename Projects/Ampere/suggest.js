// Search suggestions. Only used when "Search suggestions" is switched on in Settings: the words you type are sent to the
// engine you are searching with (and to nobody else). Engines that are not listed here get no suggestions.
const q = encodeURIComponent;
const GOOGLE = (t) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${q(t)}`;
const ENDPOINTS = {
	google: GOOGLE,
	maps: GOOGLE,
	youtube: (t) => `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${q(t)}`,
	bing: (t) => `https://api.bing.com/osjson.aspx?query=${q(t)}`,
	duckduckgo: (t) => `https://duckduckgo.com/ac/?type=list&q=${q(t)}`,
	brave: (t) => `https://search.brave.com/api/suggest?q=${q(t)}`,
	wikipedia: (t) => `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&limit=8&origin=*&search=${q(t)}`
};

export const canSuggest = (engineId) => Object.hasOwn(ENDPOINTS, engineId);

// Returns up to 8 short suggestion strings, or [] when there is nothing (or the request fails or is cancelled)
export async function suggest(engineId, text, signal) {
	const make = canSuggest(engineId) ? ENDPOINTS[engineId] : null;
	const word = String(text || '').trim();
	if (!make || !word || word.length > 100) return [];
	try {
		const res = await fetch(make(word), { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
		if (!res.ok) return [];
		const data = JSON.parse(await res.text());
		const list = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
		return list.filter((s) => typeof s === 'string' && s.length > 0 && s.length <= 100 && s.toLowerCase() !== word.toLowerCase()).slice(0, 8);
	} catch { return []; }
}
