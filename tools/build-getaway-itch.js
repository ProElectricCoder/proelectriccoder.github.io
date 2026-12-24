// Builds the standalone itch.io version of Getaway: node tools/build-getaway-itch.js [outDir]
// The site version lives under proelectriccoder.pages.dev and uses site-wide files; itch.io serves a zip from its own domain.
// Differences: paths are local, sign-in is an email form inside the game (the ProAccount page and OAuth popups
// only work on the site's own domain), the site reviews widget is gone, and "invite link" copies the room code.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'Projects/Games/Cards');
const out = path.resolve(process.argv[2] || path.join(root, 'dist/getaway-itch'));
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// Fails loudly if the site source changed and a replacement no longer applies.
function swap(text, from, to, label) {
	const next = text.replace(from, () => to);
	if (next === text) throw new Error('build-getaway-itch: could not apply "' + label + '"');
	return next;
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'modules'), { recursive: true });

let html = read(path.join(src, 'index.html'));
html = swap(html, /\t<link rel="icon"[^\n]*\n/, '', 'favicon');
html = swap(html, /\t<meta property="og:[\s\S]*?(?=\n\t<link rel="preconnect")/, '', 'social tags');
html = swap(html, /\t\t<button class="btn-link" onclick="PECReviews[^\n]*\n/, '', 'review button');
html = swap(html, '<script src="/Reviews/reviews.js" defer></script>\n', '', 'reviews script');
html = swap(html, /<button class="sign-in-btn" onclick="CardsApp\.signIn\(\)">[\s\S]*?You come straight back here\.<\/div>/,
	`<input id="authEmail" class="f-in" type="email" autocomplete="email" placeholder="Email">
								<input id="authPassword" class="f-in" type="password" autocomplete="current-password" placeholder="Password (6+ characters)"
									onkeydown="if(event.key==='Enter')CardsApp.emailSignIn()">
								<button class="btn-start btn-secondary" onclick="CardsApp.emailSignIn()">Sign in</button>
								<button class="btn-link" onclick="CardsApp.emailSignUp()">Create an account</button>
								<button class="btn-link" onclick="CardsApp.emailReset()">Forgot password?</button>
								<div id="authMsg" class="email-auth-msg"></div>`, 'sign-in form');
html = swap(html, 'Copy invite link', 'Copy room code', 'invite label');
html = swap(html, 'sign in with Google, GitHub, or an email you can verify', 'sign in with an email you can verify', 'rules text');
html = swap(html, '<script type="module" src="app.js"></script>', '<script type="module" src="app.js"></script>\n<script type="module" src="itch.js"></script>', 'itch script');
fs.writeFileSync(path.join(out, 'index.html'), html);

fs.copyFileSync(path.join(src, 'app.js'), path.join(out, 'app.js'));
fs.copyFileSync(path.join(src, 'Bot.js'), path.join(out, 'Bot.js'));
for (const f of fs.readdirSync(path.join(src, 'modules'))) {
	let code = read(path.join(src, 'modules', f));
	if (f === 'net.js') code = swap(code, "'../../../Chat/engine.js'", "'../engine.js'", 'engine path');
	fs.writeFileSync(path.join(out, 'modules', f), code);
}
fs.copyFileSync(path.join(root, 'Projects/Chat/engine.js'), path.join(out, 'engine.js'));

fs.writeFileSync(path.join(out, 'itch.js'), `// itch.io only: email sign-in for hosting, and copy the room code (an itch.io link would not open the room).
import { S } from './modules/state.js';
import * as Auth from './modules/auth.js';

const $ = id => document.getElementById(id);
function say(text, ok) {
	const m = $('authMsg'); if (!m) return;
	m.textContent = text;
	m.className = 'email-auth-msg ' + (ok ? 'success' : 'error');
}
async function attempt(fn, done) {
	const email = $('authEmail').value.trim(), password = $('authPassword').value;
	if (!email) { say('Enter your email first.'); return; }
	say('');
	try { await fn(email, password); if (done) say(done, true); }
	catch (e) { say(Auth.friendlyAuthError(e)); }
}
window.CardsApp.emailSignIn = () => attempt(Auth.signInWithEmail);
window.CardsApp.emailSignUp = () => attempt(Auth.signUpWithEmail, 'Check your inbox for the verification link.');
window.CardsApp.emailReset = () => attempt(email => firebase.auth().sendPasswordResetEmail(email), 'Password reset email sent.');
window.CardsApp.copyRoomLink = () => {
	if (!S.roomId) return;
	const fail = () => prompt('Room code:', S.roomId);
	if (navigator.clipboard) navigator.clipboard.writeText(S.roomId).catch(fail); else fail();
};
`);
console.log('Built ' + out);
