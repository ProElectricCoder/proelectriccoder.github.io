'use strict';
// Who made something (a news post, an add-on, a background). Same rules as cleanCreator() in Projects/Ampere/NewTabJS.js.
// An author is either a GitHub username ("someone") or an object:
//   { "name": "Display name", "avatar": "https://…/picture.png", "github": "username", "url": "https://…" }
// "name" or "github" is needed. A picture is used when given; otherwise the GitHub picture of "github". Nothing else is fetched.
const OWNER = 'ProElectricCoder';
const OWNER_AVATAR = 'https://proelectriccoder.pages.dev/Favicon.svg';
const GITHUB_USER = /^[A-Za-z0-9-]{1,39}$/;
const https = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };

function creator(a) {
	const o = typeof a === 'string' ? { github: a } : a && typeof a === 'object' ? a : null;
	if (!o) return null;
	const github = typeof o.github === 'string' && GITHUB_USER.test(o.github) ? o.github : '';
	const name = (typeof o.name === 'string' ? o.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) : '') || github;
	if (!name) return null;
	let avatar = https(o.avatar);
	if (!avatar && github) avatar = github === OWNER ? OWNER_AVATAR : `https://github.com/${github}.png?size=64`;
	return { name, avatar, url: https(o.url) || (github ? 'https://github.com/' + github : ''), github };
}
const ownerCreator = () => creator(OWNER);
module.exports = { creator, ownerCreator, OWNER, OWNER_AVATAR };
