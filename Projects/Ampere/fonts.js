// Fonts for the new tab page and the popup.
// Two choices, saved in localStorage:
//   uiFont     (+ uiFontCustom)     the clock, date, search bar and shortcuts
//   uiFontAll  (+ uiFontAllCustom)  every other text on the page (the clock, date, search bar and shortcuts keep their own choice)
// A choice is '' (default), one of FONT_CHOICES, or 'custom' with the name of a font installed on this computer.
import { SOURCE_ORIGIN } from './updater.js';

export const FONT_CHOICES = [['', 'Default'], ['electrolyte', 'Electrolyte (monospace)'], ['mono', 'System monospace'], ['serif', 'Serif'], ['modern', 'Modern (your system\'s UI font)'], ['humanist', 'Humanist'], ['geometric', 'Geometric'], ['rounded', 'Rounded'], ['custom', 'Type a font name…']];
const STACKS = {
	electrolyte: "'Electrolyte', ui-monospace, Consolas, monospace",
	mono: "ui-monospace, 'SF Mono', Consolas, 'Liberation Mono', monospace",
	serif: "Georgia, 'Times New Roman', serif",
	modern: "system-ui, 'Segoe UI Variable Text', 'Segoe UI', 'SF Pro Text', Roboto, 'Helvetica Neue', Arial, sans-serif",
	humanist: "Seravek, 'Gill Sans Nova', Calibri, 'Trebuchet MS', Optima, sans-serif",
	geometric: "'Avenir Next', Avenir, Montserrat, 'Century Gothic', 'Segoe UI', sans-serif",
	rounded: "ui-rounded, 'Nunito', 'Segoe UI', system-ui, sans-serif"
};
// Only plain font names are accepted (they go inside quotes in a style rule)
export const cleanFontName = (n) => { const s = String(n || '').trim(); return /^[\p{L}\p{N} .,'+&-]{1,60}$/u.test(s) ? s.replace(/['\\]/g, '') : ''; };

export function stackFor(choice, custom) {
	if (choice === 'custom') { const n = cleanFontName(custom); return n ? `'${n}', system-ui, sans-serif` : ''; }
	return STACKS[choice] || '';
}

// Reads the saved choices and sets them on the page. Safe to call again after a change.
export function applyFonts(root = document.documentElement) {
	const read = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
	const main = stackFor(read('uiFont'), read('uiFontCustom')), all = stackFor(read('uiFontAll'), read('uiFontAllCustom'));
	for (const [stack, prop, attr] of [[main, '--font-main', 'fontMain'], [all, '--font-all', 'fontAll']]) {
		if (stack) { root.style.setProperty(prop, stack); root.dataset[attr] = '1'; } else { root.style.removeProperty(prop); delete root.dataset[attr]; }
	}
	if ((main + all).includes('Electrolyte') && !document.getElementById('electrolyteFace')) {   // loaded from the site the first time it is used
		const s = document.createElement('style'); s.id = 'electrolyteFace';
		s.textContent = `@font-face { font-family: 'Electrolyte'; src: url('${SOURCE_ORIGIN}Fonts/Electrolyte.otf') format('opentype'); font-display: swap; }`;
		document.head.appendChild(s);
	}
}

// Names of the fonts installed on this computer (Chrome asks for permission). Empty when not allowed or not supported.
export async function installedFonts() {
	try {
		if (!window.queryLocalFonts) return [];
		return [...new Set((await window.queryLocalFonts()).map((f) => f.family))].filter((n) => cleanFontName(n)).sort((a, b) => a.localeCompare(b));
	} catch { return []; }
}
