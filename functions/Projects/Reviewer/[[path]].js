// The Reviewer page is for the site owner only. Everyone else gets a plain "503 Service Unavailable".
// The owner is whoever is signed in to ChatRooms (Firebase) as the account in REVIEWS_ADMIN_EMAIL / REVIEWS_ADMIN_UID: the 503 page
// quietly checks for that sign-in, and if it is the admin it starts a session and reloads into the real page.
import { sessionAdmin } from '../../_lib/admin.js';

// Runs inside the 503 page. It reads the Firebase sign-in this browser already has for the site (same origin as ChatRooms), asks the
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

const stub = () => new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>503 Service Unavailable</title><meta name="robots" content="noindex"></head><body style="font-family:sans-serif"><h1>503 Service Unavailable</h1><p>The service is temporarily unavailable.</p><script>${BOOT}</script></body></html>`,
	{ status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3600', 'X-Robots-Tag': 'noindex, nofollow' } });

export async function onRequest({ request, env }) {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
	if (!(await sessionAdmin(request, env))) return stub();
	const res = await env.ASSETS.fetch(request);
	const out = new Response(res.body, res);
	out.headers.set('Cache-Control', 'no-store'); out.headers.set('X-Robots-Tag', 'noindex, nofollow');
	return out;
}
