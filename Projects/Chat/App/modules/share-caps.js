// Bitrate and frame-rate limits for a screen share sent to several viewers (see call-group.js)
const SHARE_TOTAL_BPS = 3_000_000, SHARE_MAX_BPS = 2_500_000, SHARE_MIN_BPS = 250_000;
export function shareCaps(viewers) {
	const n = Math.max(1, viewers | 0);
	return { maxBitrate: Math.round(Math.min(SHARE_MAX_BPS, Math.max(SHARE_MIN_BPS, SHARE_TOTAL_BPS / n))), maxFramerate: n <= 2 ? 15 : n <= 4 ? 10 : 5 };
}
