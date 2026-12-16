// ── Link previews (Open Graph) ─────────────────────────────────────────────
// The first link in a text message gets a preview card. The page is fetched by our Cloudflare function
// (functions/api/og.js) — never by this browser — and the preview image is served through the same function,
// so the linked site never sees the reader's address. Encrypted messages are not previewed, and the whole
// feature can be switched off in Settings.
import { S } from './state.js';
import { escH } from './utils.js';
import { extractUrls } from './text-format.js';

const API = 'https://proelectriccoder.pages.dev/api/og';
const cache = new Map();      // url -> Promise<preview | null>
const resolved = new Map();  // url -> preview, so a re-drawn message gets its card straight away instead of popping in later
const RETRY_MS = 60000;      // a failed lookup (network blip, 5xx) is tried again after this; "no preview" answers (404/415) are kept

export function fetchPreview(url) {
	if (cache.has(url)) return cache.get(url);
	const p = (async () => {
		const r = await fetch(`${API}?url=${encodeURIComponent(url)}`);
		if (!r.ok) { if (r.status >= 500 || r.status === 429) setTimeout(() => cache.delete(url), RETRY_MS); return null; }
		const d = await r.json();
		const ok = d && (d.title || d.description || d.image) ? d : null;
		if (ok) resolved.set(url, ok);
		return ok;
	})().catch(() => { setTimeout(() => cache.delete(url), RETRY_MS); return null; });
	cache.set(url, p);
	return p;
}

const isHttp = u => /^https?:\/\//i.test(u || '');

export function previewCardHtml(d, url) {
	const href = isHttp(d.url) ? d.url : url;
	const img = d.image && d.image.startsWith(API + '?img=')
		? `<img class="lp-img" src="${escH(d.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
	const site = escH(d.siteName || d.host || '');
	const title = escH(d.title || d.host || href);
	const desc = d.description ? `<div class="lp-desc" dir="auto">${escH(d.description)}</div>` : '';
	return `<a class="link-preview${img ? ' has-img' : ''}" href="${escH(href)}" target="_blank" rel="noopener noreferrer nofollow">${img}<div class="lp-body"><div class="lp-site">${site}</div><div class="lp-title" dir="auto">${title}</div>${desc}</div></a>`;
}

// Adds the preview card straight under the message bubble (above reactions and receipts).
// msgEl may still be in a scratch container when this runs (a re-drawn message), so the chat list is looked up when the card arrives.
export function attachLinkPreview(msgEl, m, container) {
	if (!S.linkPreviews || m.type !== 'text' || m.enc || m.deleted) return;
	const url = extractUrls(m.content)[0]; if (!url) return;
	const place = d => {
		if (!d || !msgEl.isConnected && !msgEl.parentNode || msgEl.querySelector('.link-preview-wrap')) return;
		const list = msgEl.closest('#messages') || container;
		const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 160;   // was the reader following the newest message?
		const wrap = document.createElement('div'); wrap.className = 'link-preview-wrap';
		wrap.innerHTML = previewCardHtml(d, url);
		const bubble = msgEl.querySelector('.msg-bubble');
		if (bubble) bubble.after(wrap); else msgEl.appendChild(wrap);
		const follow = () => { const l = msgEl.closest('#messages'); if (stick && l) l.scrollTop = l.scrollHeight; };
		follow(); wrap.querySelector('img')?.addEventListener('load', follow);
	};
	if (resolved.has(url)) place(resolved.get(url));        // already known: no pop-in
	else fetchPreview(url).then(place);
}
