import { escH, selId } from './utils.js';

// ── URLs ───────────────────────────────────────────────────────────────────
const URL_RE = /https?:\/\/[^\s<>"']+/gi;

// Drop sentence punctuation that is not part of the link; keep a ")" only if the URL has its own "("
function trimUrl(u) {
	let end = u.length;
	while (end > 0 && /[.,;:!?'")\]}]/.test(u[end - 1])) {
		if (u[end - 1] === ')' && (u.slice(0, end).match(/\(/g) || []).length >= (u.slice(0, end).match(/\)/g) || []).length) break;
		end--;
	}
	return u.slice(0, end);
}

function findUrls(raw) {
	const out = [];
	for (const m of String(raw).matchAll(URL_RE)) {
		const url = trimUrl(m[0]);
		try { const p = new URL(url); if ((p.protocol === 'http:' || p.protocol === 'https:') && p.hostname) out.push({ url, start: m.index, end: m.index + url.length }); } catch {}
	}
	return out;
}

export function extractUrls(raw) { return findUrls(raw).map(f => f.url); }

// ── Markdown ─────────────────────────────────────────────────────────────
// Supported: **bold** (and the older *bold*), _italic_, ~~strike~~ / ~strike~, `code`, ```code blocks```,
// # / ## / ### headings, > quotes, - and 1. lists, --- rules, [text](https://link) and bare links.
// Everything is escaped first and only fixed tags are added, so text from a peer can never inject HTML.
const MD_LINK_RE = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s<>"')]+)\)/g;

// Cheap check used by the composer: does this draft contain anything worth previewing?
export function hasFormatting(raw) {
	return /[*_~`]|^\s{0,3}(#{1,3}\s|>|[-+*]\s|\d+[.)]\s|-{3,}\s*$)|\]\(https?:|https?:\/\//m.test(String(raw));
}

function inline(s) {
	s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
	s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
	s = s.replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>');
	s = s.replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>');
	s = s.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
	s = s.replace(/~([^~\n]+)~/g, '<s>$1</s>');
	return s;
}

export function formatText(raw) {
	raw = String(raw).replace(/[\u0000\u0001]/g, '');   // these two mark the placeholders below, so text from a peer must not contain them

	// 1. Code first, so nothing inside it is formatted
	const code = [];
	const keepCode = (html) => '\u0001' + (code.push(html) - 1) + '\u0001';
	let text = raw.replace(/```(?:[\w+#.-]{1,20}\n)?([\s\S]*?)```/g, (_, c) => keepCode('<code class="fmt-block">' + escH(c.replace(/^\n/, '').replace(/\n$/, '')) + '</code>'));
	text = text.replace(/`([^`\n]+)`/g, (_, c) => keepCode('<code class="fmt-code">' + escH(c) + '</code>'));

	// 2. Links become placeholders so *bold* / _italic_ markers inside a URL can't break them
	const links = [];
	text = text.replace(MD_LINK_RE, (m, label, url) => {
		try { const u = new URL(url); if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname) { links.push({ url, label }); return '\u0000' + (links.length - 1) + '\u0000'; } } catch {}
		return m;
	});
	const found = findUrls(text); let masked = '', last = 0;
	found.forEach(f => { links.push({ url: f.url, label: f.url }); masked += text.slice(last, f.start) + '\u0000' + (links.length - 1) + '\u0000'; last = f.end; });
	masked += text.slice(last);

	// 3. Escape, then build the lines
	const lines = escH(masked).split('\n');
	const out = []; let para = [];
	const flush = () => { if (para.length) { out.push(para.join('<br>')); para = []; } };
	const isBlockCode = l => /^\u0001\d+\u0001$/.test(l.trim()) && code[+l.trim().slice(1, -1)].startsWith('<code class="fmt-block">');
	for (let i = 0; i < lines.length; i++) {
		const l = lines[i]; let m;
		if (isBlockCode(l)) { flush(); out.push(l.trim()); continue; }
		if ((m = /^\s{0,3}(#{1,3})\s+(.+?)\s*#*\s*$/.exec(l))) { flush(); out.push('<div class="fmt-h fmt-h' + m[1].length + '">' + inline(m[2]) + '</div>'); continue; }
		if (/^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { flush(); out.push('<hr class="fmt-hr">'); continue; }
		if (/^\s{0,3}&gt;\s?/.test(l)) {
			flush(); const q = [];
			while (i < lines.length && /^\s{0,3}&gt;\s?/.test(lines[i])) { q.push(inline(lines[i].replace(/^\s{0,3}&gt;\s?/, ''))); i++; }
			i--; out.push('<div class="fmt-quote">' + q.join('<br>') + '</div>'); continue;
		}
		if (/^\s{0,3}[-+*]\s+\S/.test(l) || /^\s{0,3}\d+[.)]\s+\S/.test(l)) {
			flush(); const ordered = /^\s{0,3}\d/.test(l), re = ordered ? /^\s{0,3}\d+[.)]\s+/ : /^\s{0,3}[-+*]\s+/, items = [];
			while (i < lines.length && re.test(lines[i]) && lines[i].replace(re, '').trim()) { items.push('<li>' + inline(lines[i].replace(re, '')) + '</li>'); i++; }
			i--; out.push('<' + (ordered ? 'ol' : 'ul') + ' class="fmt-list">' + items.join('') + '</' + (ordered ? 'ol' : 'ul') + '>'); continue;
		}
		para.push(inline(l));
	}
	flush();
	// Block elements already break the line, so only plain paragraphs are joined with <br>
	let html = '';
	out.forEach((chunk, k) => {
		const block = /^<(div class="fmt-(h|quote)|ul|ol|hr)/.test(chunk) || /^\u0001\d+\u0001$/.test(chunk);
		const prevBlock = k > 0 && (/^<(div class="fmt-(h|quote)|ul|ol|hr)/.test(out[k - 1]) || /^\u0001\d+\u0001$/.test(out[k - 1]));
		html += (k > 0 && !block && !prevBlock ? '<br>' : '') + chunk;
	});

	// 4. Put links and code back
	html = html.replace(/\u0000(\d+)\u0000/g, (_, i) => {
		const l = links[+i];
		return `<a class="fmt-link" href="${escH(l.url)}" target="_blank" rel="noopener noreferrer nofollow">${escH(l.label)}</a>`;
	});
	return html.replace(/\u0001(\d+)\u0001/g, (_, i) => code[+i]);
}

export function ticksHtml(ticks) {
	if (!ticks) return '';
	const double = ticks >= 2, read = ticks >= 3;
	const color = read ? 'var(--tp)' : 'rgba(232,237,248,.35)';
	return `<span class="msg-ticks" style="color:${color}">${double ? '✓✓' : '✓'}</span>`;
}

export function updateTicksDOM(msgId, ticks) {
	const d = document.querySelector(`[data-msg-id="${selId(msgId)}"] .msg-ticks`);
	if (!d) return;
	const read = ticks >= 3, double = ticks >= 2;
	d.style.color = read ? 'var(--tp)' : 'rgba(232,237,248,.35)';
	d.textContent = double ? '✓✓' : '✓';
}
