// ── Firebase config ────────────────────────────────────────────────────────
export const FB_CFG = {
	apiKey:            'AIzaSyC_v49m7e5xt-FCWs0DSq7aGU7gD1aiTh4',
	authDomain:        'proelectriccoder.firebaseapp.com',
	projectId:         'proelectriccoder',
	storageBucket:     'proelectriccoder.firebasestorage.app',
	messagingSenderId: '629115974151',
	appId:             '1:629115974151:web:636737d123e4e8685c70a2',
};

// File transfer
export const CHUNK_SIZE = 32 * 1024;

// Media capture: mutable shared object kept here so any module can mutate it
export const MC = { stream: null, recorder: null, chunks: [], type: null };

// Stable per-page peer ID for group call mesh routing
export const MY_PEER_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

// ── Colour themes ──────────────────────────────────────────────────────────
export const THEMES = {
	void:     { name: 'Void',     primary: '#00ffff', secondary: '#3d6eff', accent: '#00ff99', gradEnd: '#002233' },
	amethyst: { name: 'Amethyst', primary: '#a855f7', secondary: '#7c3aed', accent: '#e879f9', gradEnd: '#1a0033' },
	emerald:  { name: 'Emerald',  primary: '#10b981', secondary: '#059669', accent: '#34d399', gradEnd: '#001a0f' },
	amber:    { name: 'Amber',    primary: '#f59e0b', secondary: '#d97706', accent: '#fbbf24', gradEnd: '#1a0f00' },
	crimson:  { name: 'Crimson',  primary: '#f43f5e', secondary: '#e11d48', accent: '#fb7185', gradEnd: '#1a0010' },
	sapphire: { name: 'Sapphire', primary: '#3b82f6', secondary: '#1d4ed8', accent: '#60a5fa', gradEnd: '#001133' },
};

// ── FireStorm backgrounds (ElectronCSS FireStorm) ──────────────────────────
// 'theme' takes its colors from the chat's theme (see theme.js). The others are fixed looks that stay dark enough to read text on.
export const FIRE_PRESETS = {
	theme:     { name: 'Match theme',  direction: 'to bottom right', steps: 14, chaos: 0.8, smoothing: 14 },
	plasma:    { name: 'Plasma',       from: '#00e5ff', to: '#12004d', direction: 'to bottom right', steps: 16, chaos: 0.7, smoothing: 8 },
	aurora:    { name: 'Aurora',       from: '#041b2d', to: '#00ff9d', direction: 'to right',        steps: 10, chaos: 0.9, smoothing: 22 },
	synthwave: { name: 'Synthwave',    from: '#2b0a5e', to: '#ff2bd6', direction: 'to bottom',       steps: 12, chaos: 0.5, smoothing: 6 },
	ocean:     { name: 'Deep ocean',   from: '#020b1a', to: '#1d6fd1', direction: 'to bottom',       steps: 14, chaos: 0.8, smoothing: 16 },
	ember:     { name: 'Ember smoke',  from: '#14080a', to: '#ff5a1f', direction: 'to top',          steps: 7,  chaos: 1.2, smoothing: 30 },
	toxic:     { name: 'Toxic',        from: '#0a1f00', to: '#b6ff00', direction: 'to right',        steps: 9,  chaos: 2,   smoothing: 3 },
};
export const FIRE_DEFAULT = { preset: 'theme', intensity: 0.75 };
