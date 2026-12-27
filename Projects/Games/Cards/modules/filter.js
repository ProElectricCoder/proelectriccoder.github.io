// ── Room chat filter ─────────────────────────────────────────────────
// Two layers. maskProfanity() stars out swear words and always works.
// screen() also asks /api/moderate (OpenAI's free moderation model) to
// block abuse, hate, threats and sexual messages in any language. If that
// service is unreachable or not set up, only the word mask applies.
const WORDS = ['fuck\\w*', 'motherfuck\\w*', 'shit', 'shits', 'shitty', 'bullshit', 'bitch\\w*', 'asshole\\w*', 'bastards?', 'cunts?', 'dicks?', 'dickhead\\w*',
	'pussy', 'whores?', 'sluts?', 'wank\\w*', 'twats?', 'nigg(?:a|er)s?', 'fag', 'fags', 'faggots?', 'retard(?:ed|s)?', 'kys'];
// Common look-alikes (f*ck, sh1t, b!tch) count as the letter they stand for.
const LOOKALIKE = { a: '[a@4]', e: '[e3]', i: '[i1!*]', o: '[o0]', s: '[s$5]', u: '[uv*]' };
const loosen = w => w.replace(/[aeiosu]/g, c => LOOKALIKE[c]);
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORDS.map(loosen).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

export function maskProfanity(text) {
	return String(text).replace(RE, m => m[0] + '*'.repeat(m.length - 1));
}

// Names are stricter than chat: an offensive one is not used at all. Some words are caught anywhere in the name;
// the rest only as a word of their own, so that names like Cassandra, Dickens or Takeshita are fine.
const ANYWHERE = ['fuck', 'motherf', 'bitch', 'nigger', 'nigga', 'faggot', 'whore', 'asshole', 'dickhead', 'bullshit', 'hitler', 'porn'];
const ALONE = new Set(['ass', 'shit', 'shits', 'cunt', 'dick', 'cock', 'pussy', 'slut', 'fag', 'sex', 'sexy', 'nazi', 'kys', 'rape', 'rapist', 'penis', 'vagina', 'boobs', 'wank', 'twat', 'retard', 'bastard']);
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };
const plain = s => s.toLowerCase().replace(/[01345@$!]/g, c => DIGITS[c] || c);

export function isBadName(name) {
	const raw = String(name || '');
	if (maskProfanity(raw) !== raw) return true;
	const squashed = plain(raw).replace(/[^\p{L}]/gu, '');
	if (ANYWHERE.some(w => squashed.includes(w))) return true;
	// split at spaces, punctuation, digits and capital letters: "BigDick" and "big_dick" are two words
	const words = raw.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').split(/[^\p{L}\p{N}@$!]+|(?<=\p{L})(?=\p{N}{2})|(?<=\p{N}{2})(?=\p{L})/u);
	return ALONE.has(squashed.replace(/^x+|x+$/g, '')) || words.some(w => ALONE.has(w.toLowerCase()) || ALONE.has(plain(w).replace(/[^a-z]/g, '')));
}

// The itch.io copy runs on itch's own domain, so it has to name the site.
const ON_ITCH = typeof location !== 'undefined' && /(^|\.)itch\.zone$/.test(location.hostname);
const ENDPOINT = (ON_ITCH ? 'https://proelectriccoder.pages.dev' : '') + '/api/moderate';

export async function screen(text, { fetchFn = fetch, timeout = 2500 } = {}) {
	try {
		const r = await fetchFn(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(timeout) });
		if (r.ok && (await r.json()).flagged === true) return { ok: false, text: '' };
	} catch { /* offline or not deployed: fall back to the word mask */ }
	return { ok: true, text: maskProfanity(text) };
}
