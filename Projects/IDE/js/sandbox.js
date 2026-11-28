/**
 * sandbox.js — runs user code (HTML, JSX, Markdown with raw HTML) in a sandboxed iframe.
 *
 * Why: the preview used to be a same-origin blob page, so code in a previewed page could read the
 * IDE's localStorage (GitHub token, API keys) and call into window.parent. The iframe now has an
 * opaque origin: no allow-same-origin, so it cannot reach the IDE, its storage or its cookies.
 *
 * What that changes for previewed pages (all handled here):
 *   - Sub-resources (scripts, styles, modules, images) can no longer be blob: URLs from the IDE
 *     origin, so preview.js now emits data: URLs and the page is loaded with srcdoc.
 *   - localStorage / sessionStorage / document.cookie throw in an opaque origin, so a small
 *     in-memory shim is installed first. Data lives until the preview is re-run.
 *   - The IDE talks to the page only through postMessage: console output, link navigation,
 *     console input (db-eval) and live refresh (db-replace).
 */
import { S } from './state.js';

export const SANDBOX_FLAGS = 'allow-scripts allow-modals allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock allow-presentation';

/** Script injected first into every sandboxed page. `tabId` routes console output to its tab. */
export function bridgeScript(tabId) {
  const t = JSON.stringify(tabId);
  return `<script>(function(){
var TAB=${t};
function mem(){var m={};var api={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},key:function(i){return Object.keys(m)[i]||null}};
return new Proxy(api,{get:function(o,k){if(k==='length')return Object.keys(m).length;if(k in o)return o[k];return Object.prototype.hasOwnProperty.call(m,k)?m[k]:undefined},set:function(o,k,v){m[k]=String(v);return true},deleteProperty:function(o,k){delete m[k];return true},ownKeys:function(){return Object.keys(m)},has:function(o,k){return k in o||k in m},getOwnPropertyDescriptor:function(o,k){return k in m?{value:m[k],enumerable:true,configurable:true,writable:true}:undefined}})}
['localStorage','sessionStorage'].forEach(function(n){try{window[n].getItem('x')}catch(e){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(_){}}});
try{document.cookie}catch(e){var ck={};try{Object.defineProperty(document,'cookie',{configurable:true,get:function(){return Object.keys(ck).map(function(k){return k+'='+ck[k]}).join('; ')},set:function(v){var p=String(v).split(';')[0].split('=');ck[p.shift().trim()]=p.join('=')}})}catch(_){}}
function fmt(x){if(typeof x==='object'&&x!==null){try{return JSON.stringify(x,null,2)}catch(e){return String(x)}}return String(x)}
function post(m){m.tabId=TAB;parent.postMessage(m,'*')}
function s(t,a){post({type:'console',level:t,msg:a.map(fmt).join(' ')})}
['log','warn','error','info','debug'].forEach(function(m){var o=console[m];console[m]=function(){var a=[].slice.call(arguments);if(o)o.apply(console,a);s(m,a)}});
var ot=console.table;console.table=function(data,cols){if(ot){try{ot.call(console,data,cols)}catch(e){}}try{post({type:'console-table',data:JSON.parse(JSON.stringify(data)),columns:cols||null})}catch(e){s('log',[data])}};
window.onerror=function(m,u,l){s('error',['Runtime Error: '+m+' (Line '+l+')'])};
addEventListener('unhandledrejection',function(e){s('error',['Unhandled Promise: '+(e.reason?e.reason.toString():'Unknown')])});
addEventListener('message',function(e){var d=e.data;if(!d||e.source!==parent)return;
if(d.type==='db-eval'){Promise.resolve().then(function(){return(0,eval)(d.cmd)}).then(function(v){post({type:'db-eval-result',id:d.id,ok:true,value:v===undefined?null:fmt(v)})},function(err){post({type:'db-eval-result',id:d.id,ok:false,value:String(err)})})}
if(d.type==='db-replace'){document.open();document.write(d.html);document.close()}});
function local(p){return p&&!/^(https?:|data:|blob:|#|mailto:|tel:|javascript:)/i.test(p)}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(a){var h=a.getAttribute('href');if(local(h)){e.preventDefault();post({type:'navigate',path:h})}}});
document.addEventListener('submit',function(e){var f=e.target,ac=f.getAttribute('action')||'';if(local(ac)||ac===''){e.preventDefault();var q=new URLSearchParams(new FormData(f)).toString();post({type:'navigate',path:ac+(q?'?'+q:'')})}});
})();<\/script>`;
}

/** Applies the sandbox and loads a complete HTML document into an iframe. */
export function loadSandboxed(iframe, html) {
  iframe.setAttribute('sandbox', SANDBOX_FLAGS);
  iframe.removeAttribute('src');
  iframe.srcdoc = html;
}

/** Refreshes an already-running preview without a navigation (no white flash). */
export function refreshSandboxed(iframe, html) {
  if (!iframe.contentWindow || !iframe.hasAttribute('srcdoc')) return loadSandboxed(iframe, html);
  iframe.contentWindow.postMessage({ type: 'db-replace', html }, '*');
}

// ── Console input for a preview tab ──────────────────────────────────────────
const _pending = new Map();
let _evalId = 0;

export function evalInFrame(iframe, cmd, tabId) {
  const id = ++_evalId;
  _pending.set(id, tabId);
  iframe.contentWindow.postMessage({ type: 'db-eval', id, cmd }, '*');
  setTimeout(() => {   // the page may have no listener (e.g. a plain text tab)
    if (_pending.delete(id)) S._callbacks.logToConsole?.('warn', 'No response from the preview (it may still be loading).', tabId);
  }, 4000);
}

/** True when `source` is the window of one of the IDE's preview iframes. */
export function isPreviewWindow(source) {
  return !!source && [...document.querySelectorAll('iframe')].some(f => f.contentWindow === source);
}

/** Handles the replies of evalInFrame. Returns true if the message was one. */
export function handleEvalResult(d) {
  if (d?.type !== 'db-eval-result') return false;
  const tabId = _pending.get(d.id);
  if (tabId === undefined) return true;
  _pending.delete(d.id);
  if (!d.ok) S._callbacks.logToConsole?.('error', d.value, tabId);
  else if (d.value !== null) S._callbacks.logToConsole?.('log', d.value, tabId);
  return true;
}

/**
 * Opens a preview in a new browser tab. The tab holds a tiny trusted wrapper page whose only
 * content is the sandboxed iframe, so user code is isolated there as well.
 */
export function openInNewTab(html, title = 'Preview') {
  const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body{margin:0;height:100%;background:#0a0e14}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><iframe sandbox="${SANDBOX_FLAGS}" srcdoc="${esc(html)}"></iframe></body></html>`;
  window.open(URL.createObjectURL(new Blob([page], { type: 'text/html' })), '_blank');
}
