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
