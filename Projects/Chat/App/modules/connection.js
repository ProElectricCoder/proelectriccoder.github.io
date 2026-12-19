// Internet connection indicator: a slim bar at the top while the device is offline, and a short "Back online" note afterwards.
// It follows the browser's own online and offline events, so it shows up the moment the connection drops.
const STYLE = `
#netBar{position:fixed;left:0;right:0;top:0;z-index:100000;display:flex;align-items:center;justify-content:center;gap:8px;padding:calc(6px + env(safe-area-inset-top,0px)) 12px 6px;font:500 .8rem/1.3 system-ui,sans-serif;color:#fff;background:#b3261e;transform:translateY(-110%);transition:transform .25s ease;pointer-events:none}
#netBar.show{transform:none}
#netBar.back{background:#1b7f3b}
#netBar i{width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
@media (prefers-reduced-motion:reduce){#netBar{transition:none}}`;

let bar, txt, hideTmr;

function show(kind, msg) {
	clearTimeout(hideTmr);
	txt.textContent = msg;
	bar.classList.toggle('back', kind === 'back');
	bar.classList.add('show');
	document.documentElement.dataset.net = kind === 'offline' ? 'offline' : 'online';
}

export function setOnline(on) {
	if (!bar) return;
	if (!on) return show('offline', 'You are offline. Messages will wait until the connection is back.');
	document.documentElement.dataset.net = 'online';
	if (!bar.classList.contains('show') || bar.classList.contains('back')) return;   // was never shown as offline
	show('back', 'Back online');
	hideTmr = setTimeout(() => bar.classList.remove('show'), 2500);
}

export function initConnection() {
	if (bar) return;
	const st = document.createElement('style'); st.textContent = STYLE; document.head.appendChild(st);
	bar = document.createElement('div'); bar.id = 'netBar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
	txt = document.createElement('span'); bar.append(document.createElement('i'), txt);
	document.body.appendChild(bar);
	addEventListener('offline', () => setOnline(false));
	addEventListener('online', () => setOnline(true));
	if (navigator.onLine === false) setOnline(false);
}
