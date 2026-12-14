// The Reviewer page is for the site owner only. Everyone else gets a 401 (not signed in) or 403 (signed in, not the admin) page.
// The owner is whoever is signed in to ChatRooms (Firebase) as the account in REVIEWS_ADMIN_EMAIL / REVIEWS_ADMIN_UID: the error page
// quietly checks for that sign-in, and if it is the admin it starts a session and reloads into the real page.
import { sessionAdmin, cookieToken } from '../../_lib/admin.js';

// Runs inside the error page. It reads the Firebase sign-in this browser already has for the site (same origin as ChatRooms), asks the
// server whether that account is the admin, and reloads if it is. Nothing is shown either way. It only reads: if the browser has no
// Firebase database yet, the open is aborted so this page never creates one (that would get in ChatRooms' way).
const BOOT = `(async()=>{try{
var K='rvTry',t=+sessionStorage.getItem(K)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(K,String(Date.now()));
var db=await new Promise(function(ok,no){var q=indexedDB.open('firebaseLocalStorageDb');q.onupgradeneeded=function(){q.transaction.abort()};q.onsuccess=function(){ok(q.result)};q.onerror=function(e){e.preventDefault();no()}});
var all=await new Promise(function(ok,no){var q=db.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll();q.onsuccess=function(){ok(q.result)};q.onerror=no});
var it=all.find(function(x){return String(x.fbase_key).indexOf('firebase:authUser:')===0});if(!it)return;
var key=String(it.fbase_key).split(':')[2],tm=it.value.stsTokenManager,tok=tm.accessToken;
if(!tok||tm.expirationTime-Date.now()<90000){var r=await fetch('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=refresh_token&refresh_token='+encodeURIComponent(tm.refreshToken)});tok=(await r.json()).id_token}
if(!tok)return;
var s=await fetch('/api/reviews?login=1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:tok})});
if(s.ok)location.reload();
}catch(e){}})();`;

// Everyone else gets the 401 page (no sign-in cookie) or the 403 page (a cookie that is not the admin's): the files /401.html and /403.html,
// served with the real status. The quiet sign-in check above is added to the page, so the owner still gets in.
const PLAIN = (code, title) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${code} ${title}</title><meta name="robots" content="noindex"></head><body style="font-family:sans-serif"><h1>${code} ${title}</h1></body></html>`;
async function stub(request, env, code) {
	const title = code === 401 ? 'Sign in needed' : 'Access denied';
	let html = '';
	try {
		let res = await env.ASSETS.fetch(new URL('/' + code + '.html', request.url));
		if (res.status >= 300 && res.status < 400 && res.headers.get('Location')) res = await env.ASSETS.fetch(new URL(res.headers.get('Location'), request.url));   // Pages may redirect /403.html to /403
		if (res.ok) html = await res.text();
	} catch (e) { /* use the plain page below */ }
	if (!html.includes('</body>')) html = PLAIN(code, title);
	html = html.replace('</body>', `<script>${BOOT}</script></body>`);
	return new Response(request.method === 'HEAD' ? null : html, { status: code, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
}

export async function onRequest({ request, env }) {
	const code = cookieToken(request) ? 403 : 401;
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: code, headers: { 'Cache-Control': 'no-store' } });
	if (!(await sessionAdmin(request, env))) return stub(request, env, code);
	const res = await env.ASSETS.fetch(request);
	const out = new Response(res.body, res);
	out.headers.set('Cache-Control', 'no-store'); out.headers.set('X-Robots-Tag', 'noindex, nofollow');
	return out;
}
