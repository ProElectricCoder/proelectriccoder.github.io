// Weather card shared by the new tab page and the toolbar popup. Forecasts come from Open-Meteo.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const WEATHER_TTL_MS = 30 * 60 * 1000;

// Weather icons are inline SVG (emoji look different on every system). Drawn in a 24 x 24 box with the current text colour.
const WI = {
	sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
	moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
	partly: '<path d="M12 3v1.5M5.6 5.6l1 1M3 12h1.5M18.4 5.6l-1 1"/><path d="M8 12a4 4 0 0 1 7.4-2"/><path d="M7 20h10a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 7.8 14 3 3 0 0 0 7 20z"/>',
	cloud: '<path d="M7 19h10a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 6.9 9.9 4.6 4.6 0 0 0 7 19z"/>',
	fog: '<path d="M7 14h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8 3.2 3.2 0 0 0 7 14z"/><path d="M4 17.5h16M7 21h10"/>',
	drizzle: '<path d="M7 14h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8 3.2 3.2 0 0 0 7 14z"/><path d="M9 17v1.5M13 17v1.5M11 20.5V22M15 20.5V22"/>',
	rain: '<path d="M7 14h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8 3.2 3.2 0 0 0 7 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
	snow: '<path d="M7 14h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8 3.2 3.2 0 0 0 7 14z"/><path d="M8 17.5v.01M12 17.5v.01M16 17.5v.01M10 21v.01M14 21v.01" stroke-width="2.6"/>',
	storm: '<path d="M7 14h10a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8 3.2 3.2 0 0 0 7 14z"/><path d="M12.5 14l-2.5 4h3.5L11.5 22"/>',
	temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>'
};
const wsvg = (k) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WI[k]}</svg>`;

// WMO weather codes -> [icon (SVG text), words]
export function weatherLook(code, isDay) {
	const day = isDay !== 0;
	if (code === 0) return [wsvg(day ? 'sun' : 'moon'), 'Clear sky'];
	if (code === 1) return [wsvg(day ? 'partly' : 'moon'), 'Mostly clear'];
	if (code === 2) return [wsvg('partly'), 'Partly cloudy'];
	if (code === 3) return [wsvg('cloud'), 'Overcast'];
	if (code === 45 || code === 48) return [wsvg('fog'), 'Fog'];
	if (code >= 51 && code <= 57) return [wsvg('drizzle'), 'Drizzle'];
	if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return [wsvg('rain'), 'Rain'];
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return [wsvg('snow'), 'Snow'];
	if (code >= 95) return [wsvg('storm'), 'Thunderstorm'];
	return [wsvg('temp'), 'Weather'];
}
// A span holding one of those icons
function iconEl(svg) {
	const span = el('span', 'weather-icon');
	span.appendChild(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement);
	return span;
}

const hour12 = (iso) => { const h = parseInt(iso.slice(11, 13), 10); return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); };

export function validWeather(d) {
	const nums = (a) => Array.isArray(a) && a.length >= 2 && a.every((x) => Number.isFinite(x));
	return d && d.current && Number.isFinite(d.current.temperature_2m) && Number.isFinite(d.current.weather_code) &&
		d.daily && Array.isArray(d.daily.time) && nums(d.daily.temperature_2m_max) && nums(d.daily.temperature_2m_min) && nums(d.daily.weather_code);
}


// Fills `card` with the forecast ({ data, city }) in the unit 'c' or 'f'
export function renderWeatherBody(card, weatherLast, unit) {
	const weatherUnit = () => unit;
	const { data, city } = weatherLast, c = data.current, d = data.daily, u = weatherUnit() === 'f' ? '°F' : '°C';
	const deg = (n) => Math.round(n) + '°';
	const [icon, words] = weatherLook(c.weather_code, c.is_day);
	const head = el('div', 'wc-head');
	const big = el('div', 'wc-big'); big.append(iconEl(icon), el('span', 'wc-temp', deg(c.temperature_2m) + u.slice(1)));
	const sub = el('div', 'wc-sub');
	sub.append(el('div', 'wc-title', city.label || city.name), el('div', null, words + (Number.isFinite(c.apparent_temperature) ? ` · feels like ${deg(c.apparent_temperature)}` : '')));
	head.append(big, sub);
	card.appendChild(head);

	const stats = el('div', 'wc-stats');
	const stat = (label, value) => { const s = el('div', 'wc-stat'); s.append(el('span', 'wc-stat-v', value), el('span', 'wc-stat-l', label)); return s; };
	if (Number.isFinite(c.relative_humidity_2m)) stats.appendChild(stat('Humidity', Math.round(c.relative_humidity_2m) + '%'));
	if (Number.isFinite(c.wind_speed_10m)) stats.appendChild(stat('Wind', Math.round(c.wind_speed_10m) + (weatherUnit() === 'f' ? ' mph' : ' km/h')));
	if (Array.isArray(d.sunrise) && typeof d.sunrise[0] === 'string') stats.appendChild(stat('Sunrise', d.sunrise[0].slice(11, 16)));
	if (Array.isArray(d.sunset) && typeof d.sunset[0] === 'string') stats.appendChild(stat('Sunset', d.sunset[0].slice(11, 16)));
	if (stats.childElementCount) card.appendChild(stats);

	const hr = data.hourly;
	if (hr && Array.isArray(hr.time) && Array.isArray(hr.temperature_2m) && Array.isArray(hr.weather_code) && typeof c.time === 'string') {
		const from = hr.time.findIndex((t) => t >= c.time.slice(0, 13) + ':00');
		if (from >= 0) {
			const strip = el('div', 'wc-hours');
			for (let i = from; i < Math.min(from + 8, hr.time.length); i++) {
				const h = el('div', 'wc-hour');
				h.append(el('span', 'wc-hour-t', i === from ? 'Now' : hour12(hr.time[i])), iconEl(weatherLook(hr.weather_code[i], 1)[0]), el('span', null, deg(hr.temperature_2m[i])));
				strip.appendChild(h);
			}
			card.appendChild(strip);
		}
	}

	const days = el('div', 'wc-days');
	for (let i = 0; i < d.time.length; i++) {
		const row = el('div', 'wc-day');
		const name = i === 0 ? 'Today' : new Date(d.time[i] + 'T12:00:00').toLocaleDateString('default', { weekday: 'long' });
		row.append(el('span', 'wc-day-n', name), iconEl(weatherLook(d.weather_code[i], 1)[0]), el('span', 'wc-day-t', `${deg(d.temperature_2m_max[i])} / ${deg(d.temperature_2m_min[i])}`));
		days.appendChild(row);
	}
	card.appendChild(days);
}

// The forecast for a city, or throws
export async function fetchForecast(city, unit) {
	const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + city.lat + '&longitude=' + city.lon +
		'&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day' +
		'&hourly=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=7' +
		(unit === 'f' ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
	const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
	if (!res.ok) throw new Error('weather ' + res.status);
	const data = await res.json();
	if (!validWeather(data)) throw new Error('bad weather data');
	return data;
}

// Looks a city up by name. Returns { name, label, lat, lon } or null.
export async function geocodeCity(q) {
	const res = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(q), { credentials: 'omit', referrerPolicy: 'no-referrer' });
	const hit = (await res.json())?.results?.[0];
	if (!hit || !Number.isFinite(hit.latitude) || !Number.isFinite(hit.longitude)) return null;
	const label = [hit.name, hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : '', hit.country_code].filter(Boolean).join(', ').slice(0, 60);
	return { name: hit.name.slice(0, 40), label, lat: hit.latitude, lon: hit.longitude };
}
