// Inline SVG icons, used instead of emojis so they look the same on every system.
const svg = (body, fill) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICON = {
	bot: svg('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 16h6M9 12h.01M15 12h.01M2 13v3M22 13v3"/>'),
	person: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.400 3.600-7 8-7s8 2.600 8 7"/>'),
	star: svg('<path d="M12 3l2.700 5.600 6.100.800-4.500 4.200 1.200 6L12 16.700 6.500 19.600l1.200-6L3.200 9.400l6.100-.800z"/>', true),
	cards: svg('<rect x="8" y="3" width="11" height="16" rx="2"/><path d="M5 7v12a2 2 0 0 0 2 2h8"/>'),
	bolt: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', true),
};
