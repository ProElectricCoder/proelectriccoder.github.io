// Inline SVG icons, used instead of emojis so they look the same on every system.
const svg = (body, fill) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="${fill ? 'currentColor' : 'none'}" stroke="${fill ? 'none' : 'currentColor'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICON = {
	// the rank suits
	Club: svg('<circle cx="12" cy="7" r="4.200"/><circle cx="6.800" cy="13.500" r="4.200"/><circle cx="17.200" cy="13.500" r="4.200"/><path d="M12 11l2.500 11h-5z"/>', true),
	Diamond: svg('<path d="M12 2l7.500 10-7.500 10-7.500-10z"/>', true),
	Heart: svg('<path d="M12 21C5 15.500 2.500 12 2.500 8.300 2.500 5.500 4.700 3.500 7.300 3.500c2 0 3.700 1.200 4.700 3 1-1.800 2.700-3 4.700-3 2.600 0 4.800 2 4.800 4.800C21.500 12 19 15.500 12 21z"/>', true),
	Spade: svg('<path d="M12 2c7 6 9.500 8.500 9.500 12a4.600 4.600 0 0 1-8 3.100L15 22H9l1.500-4.900a4.600 4.600 0 0 1-8-3.100C2.500 10.500 5 8 12 2z"/>', true),
	soundOn: svg('<path d="M11 5L6 9H3v6h3l5 4zM15.500 8.500a5 5 0 0 1 0 7M18.500 5.500a9 9 0 0 1 0 13"/>'),
	soundOff: svg('<path d="M11 5L6 9H3v6h3l5 4zM16 9l6 6M22 9l-6 6"/>'),
	bot: svg('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 16h6M9 12h.01M15 12h.01M2 13v3M22 13v3"/>'),
	person: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.400 3.600-7 8-7s8 2.600 8 7"/>'),
	star: svg('<path d="M12 3l2.700 5.600 6.100.800-4.500 4.200 1.200 6L12 16.700 6.500 19.600l1.200-6L3.200 9.400l6.100-.800z"/>', true),
	cards: svg('<rect x="8" y="3" width="11" height="16" rx="2"/><path d="M5 7v12a2 2 0 0 0 2 2h8"/>'),
	bolt: svg('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', true),
};
