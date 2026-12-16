// Live Markdown preview above the composer.
// It uses the same formatText() as the message bubbles, so what you see here is what the chat will show.
import { el } from './utils.js';
import { formatText, hasFormatting } from './text-format.js';

const KEY = 'pec_md_preview';
const enabled = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
let frame = 0;

function paint() {
	frame = 0;
	const box = el('mdPreview'), inp = el('msgInput'), body = el('mdPreviewBody');
	if (!box || !inp || !body) return;
	const v = inp.value;
	if (!v.trim() || !hasFormatting(v)) { box.style.display = 'none'; body.innerHTML = ''; return; }
	const on = enabled();
	box.style.display = 'block';
	body.style.display = on ? 'block' : 'none';
	if (on) body.innerHTML = formatText(v);
	const label = el('mdPreviewLabel'), btn = el('mdPreviewBtn');
	if (label) label.textContent = on ? 'Preview' : 'Formatting preview is off';
	if (btn) btn.textContent = on ? 'Turn off' : 'Turn on';
}

// Called on every keystroke and whenever the draft is changed by code; repaints at most once per frame
export function refreshMdPreview() { if (!frame) frame = requestAnimationFrame(paint); }

export function toggleMdPreview() {
	try { localStorage.setItem(KEY, enabled() ? 'off' : 'on'); } catch {}
	paint();
}
