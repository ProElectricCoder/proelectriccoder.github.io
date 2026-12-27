// ── Room chat filter ─────────────────────────────────────────────────
// Two layers. maskProfanity() stars out swear words and always works.
// screen() also asks /api/moderate (OpenAI's free moderation model) to
// block abuse, hate, threats and sexual messages in any language. If that
// service is unreachable or not set up, only the word mask applies.
// The word lists are stored scrambled (base64) so that nobody browsing the code has to read them. This is not secrecy.
// To change a list, decode it with atob(), edit the space-separated words, and encode it again with btoa().
const unpack = s => atob(s).split(' ');
const WORDS = unpack('ZnVja1x3KiBtb3RoZXJmdWNrXHcqIHNoaXQgc2hpdHMgc2hpdHR5IGJ1bGxzaGl0IGJpdGNoXHcqIGFzc2hvbGVcdyogYmFzdGFyZHM/IGN1bnRzPyBkaWNrcz8gZGlja2hlYWRcdyogcHVzc3kgd2hvcmVzPyBzbHV0cz8gd2Fua1x3KiB0d2F0cz8gbmlnZyg/OmF8ZXIpcz8gZmFnIGZhZ3MgZmFnZ290cz8gcmV0YXJkKD86ZWR8cyk/IGt5cw==');
// Common look-alikes (a symbol or digit in place of a letter) count as the letter they stand for.
const LOOKALIKE = { a: '[a@4]', e: '[e3]', i: '[i1!*]', o: '[o0]', s: '[s$5]', u: '[uv*]' };
const loosen = w => w.replace(/[aeiosu]/g, c => LOOKALIKE[c]);
const RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORDS.map(loosen).join('|')})(?![\\p{L}\\p{N}])`, 'giu');

export function maskProfanity(text) {
	return String(text).replace(RE, m => m[0] + '*'.repeat(m.length - 1));
}

// Names are stricter than chat: an offensive one is not used at all. Some words are caught anywhere in the name;
// the rest only as a word of their own, so that names like Cassandra, Dickens or Takeshita are fine.
const ANYWHERE = unpack('ZnVjayBtb3RoZXJmIGJpdGNoIG5pZ2dlciBuaWdnYSBmYWdnb3Qgd2hvcmUgYXNzaG9sZSBkaWNraGVhZCBidWxsc2hpdCBoaXRsZXIgcG9ybg==');
const ALONE = new Set(unpack('YXNzIHNoaXQgc2hpdHMgY3VudCBkaWNrIGNvY2sgcHVzc3kgc2x1dCBmYWcgc2V4IHNleHkgbmF6aSBreXMgcmFwZSByYXBpc3QgcGVuaXMgdmFnaW5hIGJvb2JzIHdhbmsgdHdhdCByZXRhcmQgYmFzdGFyZA=='));
const DIGITS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };
const plain = s => s.toLowerCase().replace(/[01345@$!]/g, c => DIGITS[c] || c);

export function isBadName(name) {
	const raw = String(name || '');
	if (maskProfanity(raw) !== raw) return true;
	const squashed = plain(raw).replace(/[^\p{L}]/gu, '');
	if (ANYWHERE.some(w => squashed.includes(w))) return true;
	// split at spaces, punctuation, digits and capital letters, so that words run together are still told apart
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
