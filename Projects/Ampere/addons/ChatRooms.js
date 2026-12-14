// ChatRooms for Ampere: your ChatRooms chats right in the new tab, dressed like the ChatRooms app.
// Text only: files and calls open the ChatRooms app. The connections live in a hidden page that Ampere keeps running (see the
// "chat" permission), so messages arrive even when no new tab is open. This file only draws the chats and passes what you type along.
const CSS = `
.cr { --tp:#00ffff; --ta:#00ff99; --tb:rgba(0,255,255,.12); --tbh:rgba(0,255,255,.28); --tbg:rgba(0,255,255,.11); --tbb:rgba(0,255,255,.18);
	--text:#e8edf8; --dim:rgba(232,237,248,.55); --faint:rgba(232,237,248,.25);
	background: rgba(2,12,22,.94) !important; color: var(--text) !important; border: 1px solid var(--tbh) !important; padding: 0 !important; overflow: hidden;
	font-family: 'DM Sans', system-ui, sans-serif; backdrop-filter: blur(16px); display: flex; flex-direction: column; }
.cr[hidden] { display: none !important; }
.cr * { box-sizing: border-box; }
.cr button { font-family: inherit; }
.cr .mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }
.cr-close { position: absolute; top: 8px; right: 8px; z-index: 3; }
.cr-top { display: flex; align-items: center; gap: 9px; padding: 0 44px 0 12px; height: 54px; background: rgba(0,0,0,.5); border-bottom: 1px solid var(--tb); flex: none; }
.cr-top-l { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; }
.cr-av { width: 33px; height: 33px; border-radius: 50%; background: rgba(255,255,255,.07); border: 1.5px solid var(--tbh); display: flex; align-items: center; justify-content: center; font-family: 'Syne', system-ui, sans-serif; font-size: .82rem; font-weight: 800; flex: none; position: relative; }
.cr-av.big { width: 38px; height: 38px; font-size: .9rem; border-color: rgba(255,255,255,.1); }
.cr-name { font-family: 'Syne', system-ui, sans-serif; font-size: .87rem; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-status { display: flex; align-items: center; gap: 5px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .62rem; color: var(--dim); }
.cr-sdot { width: 6px; height: 6px; border-radius: 50%; background: var(--faint); }
.cr-sdot.connected { background: var(--ta); box-shadow: 0 0 5px var(--ta); }
.cr-sdot.connecting { background: var(--tp); animation: crblink 1s ease-in-out infinite; }
@keyframes crblink { 0%,100% { opacity: 1 } 50% { opacity: .2 } }
.cr-ib { width: 34px; height: 34px; border-radius: 8px; border: 1px solid var(--tb); background: rgba(255,255,255,.04); color: var(--dim); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; padding: 0; transition: background .18s, color .18s, border-color .18s; }
.cr-ib:hover { background: rgba(255,255,255,.09); color: var(--text); border-color: var(--tbh); }
.cr-ib svg { width: 15px; height: 15px; }
.cr-ib.cr-send { background: rgba(0,255,255,.12); color: var(--tp); border-color: rgba(0,255,255,.3); }
.cr-ib:disabled { opacity: .28; cursor: not-allowed; }
.cr-x { width: 26px; height: 26px; border-radius: 6px; border: 0; background: transparent; color: var(--dim); cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; }
.cr-x:hover { background: rgba(255,255,255,.08); color: var(--text); } .cr-x svg { width: 14px; height: 14px; }
.cr-search { padding: 8px 10px 4px; flex: none; }
.cr-search input { width: 100%; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.08); border-radius: 8px; color: var(--text); font: inherit; font-size: .8rem; padding: 7px 10px; outline: none; margin: 0; }
.cr-search input:focus { border-color: var(--tp); } .cr-search input::placeholder { color: var(--faint); }
.cr-lbl { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .57rem; letter-spacing: .18em; text-transform: uppercase; color: var(--faint); padding: 10px 14px 4px; }
.cr-list { overflow-y: auto; padding: 0 0 8px; max-height: 360px; }
.cr-item { display: flex; align-items: center; gap: 10px; padding: 8px 12px; cursor: pointer; border: 0; border-left: 2px solid transparent; background: transparent; color: inherit; width: 100%; text-align: left; }
.cr-item:hover { background: rgba(255,255,255,.03); }
.cr-dot { position: absolute; bottom: -1px; right: -1px; width: 10px; height: 10px; border-radius: 50%; background: var(--faint); border: 2px solid rgba(0,0,0,.7); }
.cr-dot.connected { background: var(--ta); box-shadow: 0 0 4px var(--ta); } .cr-dot.connecting { background: var(--tp); animation: crblink 1s ease-in-out infinite; }
.cr-info { flex: 1; min-width: 0; }
.cr-iname { font-size: .84rem; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-iprev { font-size: .71rem; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 1px; }
.cr-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
.cr-time { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .59rem; color: var(--faint); }
.cr-badge { background: var(--tp); color: #000; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .6rem; font-weight: 700; border-radius: 10px; padding: 1px 6px; min-width: 18px; text-align: center; }
.cr-empty { padding: 26px 18px; text-align: center; color: var(--dim); font-size: .83rem; line-height: 1.6; }
.cr-msgs { height: 340px; overflow-y: auto; padding: 14px 14px 6px; display: flex; flex-direction: column; gap: 5px; }
.cr-msg { display: flex; flex-direction: column; gap: 2px; max-width: 80%; position: relative; }
.cr-msg.mine { align-self: flex-end; align-items: flex-end; } .cr-msg.theirs { align-self: flex-start; align-items: flex-start; }
.cr-mmeta { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .59rem; color: var(--faint); padding: 0 4px; margin-top: 4px; }
.cr-bubble { padding: 8px 12px; border-radius: 13px; font-size: .85rem; line-height: 1.5; word-break: break-word; white-space: pre-wrap; position: relative; }
.cr-msg.mine .cr-bubble { background: var(--tbg); border: 1px solid var(--tbb); border-bottom-right-radius: 4px; }
.cr-msg.theirs .cr-bubble { background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.09); border-bottom-left-radius: 4px; }
.cr-bubble a { color: var(--tp); text-decoration: underline; text-underline-offset: 2px; }
.cr-bubble .gone, .cr-bubble .encn { color: var(--dim); font-style: italic; display: inline-flex; align-items: center; gap: 6px; white-space: normal; }
.cr-bubble svg.i { width: 13px; height: 13px; flex: none; }
.cr-edited { font-size: .6rem; color: var(--faint); margin-left: 6px; font-family: 'JetBrains Mono', ui-monospace, monospace; }
.cr-ticks { display: inline-flex; margin-left: 6px; vertical-align: -2px; color: rgba(232,237,248,.35); } .cr-ticks.read { color: var(--tp); } .cr-ticks svg { width: 15px; height: 10px; }
.cr-quote { border-left: 2px solid var(--tp); background: rgba(0,0,0,.25); border-radius: 6px; padding: 4px 8px; margin-bottom: 5px; white-space: normal; }
.cr-quote .qn { font-size: .66rem; font-weight: 700; color: var(--tp); } .cr-quote .qt { font-size: .74rem; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cr-reacts { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.cr-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border-radius: 10px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.05); font-size: .68rem; color: var(--dim); cursor: pointer; font-family: 'JetBrains Mono', ui-monospace, monospace; }
.cr-chip.me { border-color: var(--tbh); background: var(--tbg); color: var(--tp); } .cr-chip svg { width: 12px; height: 12px; }
.cr-acts { display: none; position: absolute; top: -14px; z-index: 2; gap: 2px; padding: 3px; border-radius: 10px; background: rgba(4,16,28,.97); border: 1px solid var(--tbh); }
.cr-msg.mine .cr-acts { right: 0; } .cr-msg.theirs .cr-acts { left: 0; }
.cr-msg:hover .cr-acts, .cr-msg:focus-within .cr-acts { display: flex; }
.cr-acts button { width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent; color: var(--dim); cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; font-size: .6rem; }
.cr-acts button:hover { background: rgba(255,255,255,.1); color: var(--text); } .cr-acts button.on { color: var(--tp); } .cr-acts svg { width: 14px; height: 14px; }
.cr-acts button.danger.armed { background: #ff4455; color: #fff; width: auto; padding: 0 6px; }
.cr-sys { align-self: center; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .62rem; color: var(--faint); background: rgba(255,255,255,.02); border: 1px solid rgba(255,255,255,.05); border-radius: 20px; padding: 3px 12px; margin: 5px 0; text-align: center; max-width: 92%; }
.cr-typing { height: 18px; padding: 0 16px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: .62rem; color: var(--dim); flex: none; }
.cr-bar { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: rgba(0,0,0,.3); border-top: 1px solid rgba(255,255,255,.05); font-size: .74rem; color: var(--dim); flex: none; }
.cr-bar .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .cr-bar b { color: var(--tp); font-weight: 600; }
.cr-input { background: rgba(0,0,0,.42); border-top: 1px solid var(--tb); flex: none; }
.cr-row { display: flex; gap: 6px; padding: 10px 12px; align-items: flex-end; }
.cr-ta { flex: 1; min-width: 0; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); border-radius: 10px; color: var(--text); font: inherit; font-size: .87rem; padding: 9px 12px; outline: none; resize: none; min-height: 38px; max-height: 120px; line-height: 1.45; margin: 0; }
.cr-ta:focus { border-color: var(--tp); } .cr-ta::placeholder { color: var(--faint); } .cr-ta:disabled { opacity: .5; }
.cr-note { padding: 0 14px 8px; font-size: .72rem; color: var(--dim); min-height: 0; } .cr-note:empty { display: none; }
.cr-add { display: flex; gap: 8px; padding: 10px 12px 0; } .cr-add input { flex: 1; min-width: 0; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.09); border-radius: 8px; color: var(--text); font: inherit; font-size: .83rem; padding: 7px 10px; outline: none; margin: 0; } .cr-add input:focus { border-color: var(--tp); }
.cr-add + .cr-note { padding-top: 6px; } .cr-note.err { color: #ff8a95; }
.cr-pad { padding: 18px; display: flex; flex-direction: column; gap: 12px; }
.cr-pad p { margin: 0; font-size: .83rem; color: var(--dim); line-height: 1.65; }
.cr-btn { padding: 9px 14px; border: 1px solid rgba(0,255,255,.3); border-radius: 10px; background: rgba(0,255,255,.12); color: var(--tp); font: inherit; font-weight: 500; cursor: pointer; }
.cr-btn:hover { background: rgba(0,255,255,.2); } .cr-btn.plain { border-color: var(--tb); background: rgba(255,255,255,.04); color: var(--dim); }
.cr-foot { padding: 0 12px 12px; }
.cr-badge-top { position: absolute; top: -4px; right: -4px; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 8px; background: #00ffff; color: #000; font-size: .65rem; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.cr-badge-top[hidden] { display: none; }
.cr ::-webkit-scrollbar { width: 6px; } .cr ::-webkit-scrollbar-thumb { background: rgba(255,255,255,.12); border-radius: 3px; }
`;

const NS = 'http' + '://www.w3.org/2000/svg';   // the SVG namespace (a name, not a website)
// The same line icons the ChatRooms app uses
const P = {
	"phone": "M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 0 0 2.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 0 1-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 0 0-1.091-.852H4.5A2.25 2.25 0 0 0 2.25 4.5v2.25Z",
	"like": "M6.633 10.25c.806 0 1.533-.446 2.031-1.08a9.041 9.041 0 0 1 2.861-2.4c.723-.384 1.35-.956 1.653-1.715a4.498 4.498 0 0 0 .322-1.672V2.75a.75.75 0 0 1 .75-.75 2.25 2.25 0 0 1 2.25 2.25c0 1.152-.26 2.243-.723 3.218-.266.558.107 1.282.725 1.282m0 0h3.126c1.026 0 1.945.694 2.054 1.715.045.422.068.85.068 1.285a11.95 11.95 0 0 1-2.649 7.521c-.388.482-.987.729-1.605.729H13.48c-.483 0-.964-.078-1.423-.23l-3.114-1.04a4.501 4.501 0 0 0-1.423-.23H5.904m10.598-9.75H14.25M5.904 18.5c.083.205.173.405.27.602.197.4-.078.898-.523.898h-.908c-.889 0-1.713-.518-1.972-1.368a12 12 0 0 1-.521-3.507c0-1.553.295-3.036.831-4.398C3.387 9.953 4.167 9.5 5 9.5h1.053c.472 0 .745.556.5.96a8.958 8.958 0 0 0-1.302 4.665c0 1.194.232 2.333.654 3.375Z",
	"heart": "M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12Z",
	"smile": "M15.182 15.182a4.5 4.5 0 0 1-6.364 0M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.75 9.75c0 .414-.168.75-.375.75S9 10.164 9 9.75 9.168 9 9.375 9s.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Zm5.625 0c0 .414-.168.75-.375.75s-.375-.336-.375-.75.168-.75.375-.75.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Z",
	"bolt": "m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z",
	"frown": "M15.182 16.318A4.486 4.486 0 0 0 12.016 15a4.486 4.486 0 0 0-3.198 1.318M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.75 9.75c0 .414-.168.75-.375.75S9 10.164 9 9.75 9.168 9 9.375 9s.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Zm5.625 0c0 .414-.168.75-.375.75s-.375-.336-.375-.75.168-.75.375-.75.375.336.375.75Zm-.375 0h.008v.015h-.008V9.75Z",
	"check": "m4.5 12.75 6 6 9-13.5",
	"reply": "M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3",
	"pencil": "m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10",
	"trash": "m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0",
	"lock": "M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z",
	"group": "M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z",
	"x": "M6 18 18 6M6 6l12 12",
	"search": "m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z",
	"send": "m22 2-11 11M22 2 15 22l-4-9-9-4 20-7z",
	"file": "M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z",
	"plus": "M12 4.5v15m7.5-7.5h-15",
	"clip": "m18.375 12.739-7.693 7.693a4.5 4.5 0 0 1-6.364-6.364l10.94-10.94A3 3 0 1 1 19.5 7.372L8.552 18.32m.009-.01-.01.01m5.699-9.941-7.81 7.81a1.5 1.5 0 0 0 2.112 2.13"
};
function svg(name, size, cls) {
	const s = document.createElementNS(NS, 'svg');
	s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('aria-hidden', 'true');
	if (size) { s.setAttribute('width', size); s.setAttribute('height', size); }
	if (cls) s.setAttribute('class', cls);
	const p = document.createElementNS(NS, 'path'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); p.setAttribute('d', P[name]); s.appendChild(p);
	return s;
}
function ticksSvg(n) {
	const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 30 20'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '3'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
	for (const d of n >= 2 ? ['m3 11 5 5L17 4', 'm13 14 2 2L26 4'] : ['m8 11 5 5L22 4']) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); }
	return s;
}
const REACTS = [['like', 'Like'], ['heart', 'Love'], ['smile', 'Haha'], ['bolt', 'Wow'], ['frown', 'Sad'], ['check', 'Agree']];
// The ChatRooms logo (three joined dots)
function drawLogo(size) {
	const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 128 128'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
	const g = document.createElementNS(NS, 'g'); g.setAttribute('transform', 'translate(0 -7.3) rotate(20 64 71.3)');
	const add = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); g.appendChild(e); };
	for (const [x1, y1, x2, y2] of [[64, 34, 34, 90], [64, 34, 94, 90], [34, 90, 94, 90]]) add('line', { x1, y1, x2, y2, stroke: '#0e7490', 'stroke-width': 6, 'stroke-linecap': 'round' });
	add('circle', { cx: 64, cy: 34, r: 13, fill: '#a5f3fc' }); add('circle', { cx: 34, cy: 90, r: 13, fill: '#22d3ee' }); add('circle', { cx: 94, cy: 90, r: 13, fill: '#06b6d4' });
	s.appendChild(g); return s;
}
// Button for the top bar: the logo outline (three dots joined by lines), a 24 x 24 path
const BTN_ICON = 'M12 5.5 5.5 17.5M12 5.5l6.5 12M5.5 17.5h13M14.4 5.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0ZM7.9 17.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0ZM20.9 17.5a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0Z';

const initials = (n) => String(n || '?').trim().slice(0, 2).toUpperCase() || '?';
const pad2 = (n) => String(n).padStart(2, '0');
const clock = (t) => { const d = new Date(t); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
const dayKey = (t) => { const d = new Date(t); return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate(); };
function dayLabel(t) {
	const now = Date.now(), k = dayKey(t);
	if (k === dayKey(now)) return 'Today'; if (k === dayKey(now - 864e5)) return 'Yesterday';
	return new Date(t).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
function listTime(t) {
	if (!t) return '';
	const now = Date.now();
	if (dayKey(t) === dayKey(now)) return clock(t);
	if (dayKey(t) === dayKey(now - 864e5)) return 'Yesterday';
	return now - t < 6 * 864e5 ? new Date(t).toLocaleDateString([], { weekday: 'short' }) : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
}
// Text with clickable web links (only http and https), everything else stays plain text
function linkify(text, into) {
	const re = /https?:\/\/[^\s<>"']+/g; let last = 0, m;
	while ((m = re.exec(text))) {
		let url = m[0], trail = '';
		while (/[.,;:!?)\]]$/.test(url)) { trail = url.slice(-1) + trail; url = url.slice(0, -1); }
		let ok = false; try { ok = /^https?:$/.test(new URL(url).protocol); } catch { /* not a link */ }
		into.appendChild(document.createTextNode(text.slice(last, m.index)));
		if (ok) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = url; into.appendChild(a); } else into.appendChild(document.createTextNode(url));
		into.appendChild(document.createTextNode(trail)); last = m.index + m[0].length;
	}
	into.appendChild(document.createTextNode(text.slice(last)));
}

export default {
	id: 'chatrooms',
	init(api) {
		const { el } = api, chat = api.chat;
		api.addStyle(CSS);
		const panel = api.createPanel('chatrooms', { width: 420 });
		const card = panel.card; card.classList.add('cr');
		const btn = api.addButton({ title: 'ChatRooms', icon: BTN_ICON, onClick: () => panel.toggle() });
		btn.style.position = 'relative';
		const topBadge = el('span', 'cr-badge-top'); topBadge.hidden = true; btn.appendChild(topBadge);

		// Everything the card shows comes from this state. paint() draws the whole card in one step (the old contents are
		// replaced at once), so two updates arriving together can never leave it with doubled parts. Updates inside an open chat
		// only redraw the message list, so what you are typing is never touched.
		let rooms = [], openId = null, msgs = [], detail = { enc: false, status: 'offline' }, typing = [];
		let status = { linked: false, enabled: false, name: '' }, note = '', starting = false, loading = false, search = '';
		let rmArmed = null, adding = false, addDraft = '', addNote = '', addBusy = false;      // the "+" form on the chat list
		let reply = null, editing = null, armed = null;        // the message being answered / edited, and the delete asking to be confirmed
		const drafts = new Map();                              // text typed but not sent, per chat
		let renderGen = 0, roomGen = 0, sending = false, rv = null, retry = 0, stopEvents = null, timer = 0, disposed = false, typingOn = false, typingTimer = 0;
		const receipts = () => api.storage.get('receipts', true) !== false;

		const unreadTotal = () => rooms.reduce((n, r) => n + (r.unread || 0), 0);
		function paintBadge() { const n = unreadTotal(); topBadge.hidden = !n; topBadge.textContent = n > 99 ? '99+' : String(n); }
		const visible = () => !disposed && !card.hidden;
		const roomOf = (id) => rooms.find((r) => r.id === id);
		const previewOf = (r) => {
			const m = r.last; if (!m) return 'No messages yet';
			if (m.deleted) return 'Message deleted'; if (m.enc) return 'Encrypted message';
			return (m.mine ? 'You: ' : r.isGroup ? m.from + ': ' : '') + m.text;
		};
		const closeBtn = () => { const c = el('button', 'cr-x cr-close'); c.type = 'button'; c.setAttribute('aria-label', 'Close'); c.appendChild(svg('x')); c.onclick = panel.close; return c; };
		const avatar = (name, big, state) => { const a = el('div', 'cr-av' + (big ? ' big' : ''), initials(name)); if (state) a.appendChild(el('div', 'cr-dot ' + state)); return a; };
		const topbar = (left, right) => { const t = el('div', 'cr-top'); const l = el('div', 'cr-top-l'); l.append(...left); t.appendChild(l); if (right) t.append(...right); return t; };
		const stateText = (s) => (s === 'connected' ? 'Connected' : s === 'connecting' ? 'Connecting…' : 'Offline');

		// ── whole-card drawing (synchronous) ──
		function paint() {
			if (disposed) return;
			const frag = document.createDocumentFragment();
			frag.appendChild(closeBtn()); rv = null;
			if (!chat) {
				frag.append(topbar([drawLogo(26), el('div', 'cr-name', 'ChatRooms')]), padded(el('p', '', 'Open a new tab to use ChatRooms. It is not available in this window.')));
			} else if (!status.linked) {
				const b = el('button', 'cr-btn', 'Connect ChatRooms'); b.type = 'button'; b.onclick = () => chat.openApp({ link: true });
				frag.append(topbar([drawLogo(26), el('div', 'cr-name', 'ChatRooms')]), padded(el('p', '', 'Read and answer your ChatRooms chats right here. ChatRooms opens with the steps, and the add-on turns on by itself.'), b, el('p', '', 'Text messages only. Files and calls open in the ChatRooms app.')));
			} else if (!status.enabled) {
				const b = el('button', 'cr-btn', 'Turn on ChatRooms'); b.type = 'button';
				b.onclick = async () => { b.disabled = true; try { await chat.enable(true); } catch { /* storage unavailable */ } note = ''; await render(); startRetry(); };
				frag.append(topbar([drawLogo(26), el('div', 'cr-name', 'ChatRooms')]), padded(el('p', '', 'Linked as ' + (status.name || 'you') + '. ChatRooms stays connected in the background so messages arrive even when no new tab is open.'), b));
			} else if (openId && roomOf(openId)) {
				paintRoom(frag);
			} else {
				openId = null; paintList(frag);
			}
			card.replaceChildren(frag);
			if (rv) { drawMessages(true); rv.input.focus(); }
		}
		function padded(...kids) { const d = el('div', 'cr-pad'); d.append(...kids); return d; }

		function paintList(frag) {
			const plus = el('button', 'cr-ib'); plus.type = 'button'; plus.title = 'Add room'; plus.setAttribute('aria-label', 'Add room'); plus.setAttribute('aria-expanded', String(adding)); plus.appendChild(svg('plus'));
			plus.onclick = () => { adding = !adding; addNote = ''; paint(); };
			frag.appendChild(topbar([drawLogo(26), el('div', 'cr-name', 'ChatRooms')], [plus]));
			if (adding) {
				const f = el('form', 'cr-add');
				const inp = el('input'); inp.type = 'text'; inp.placeholder = 'Room ID'; inp.maxLength = 60; inp.value = addDraft; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Room ID'); inp.disabled = addBusy;
				const ok = el('button', 'cr-btn', addBusy ? 'Joining…' : 'Join'); ok.type = 'button'; ok.disabled = addBusy;
				const go = async () => {
					if (addBusy) return; addBusy = true; addNote = ''; paint();
					let r = null; try { r = await chat.addRoom(addDraft); } catch { r = null; }
					addBusy = false;
					if (disposed) return;
					if (r && r.ok) { adding = false; addDraft = ''; addNote = ''; await refreshState().catch(() => {}); const wanted = r.id; paint(); if (roomOf(wanted)) openRoom(wanted); else { note = 'Joining the room. It will show up in a moment.'; paint(); startRetry(); } }
					else { addNote = (r && r.error) || 'Could not add the room. Try again.'; paint(); }
				};
				inp.oninput = () => { addDraft = inp.value; };
				inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } else if (e.key === 'Escape') { adding = false; addNote = ''; paint(); } };
				ok.onclick = go; f.onsubmit = (e) => { e.preventDefault(); go(); };
				f.append(inp, ok);
				frag.append(f, el('div', 'cr-note' + (addNote ? ' err' : ''), addNote || 'Enter the room ID, as in "Join room" in ChatRooms.'));
				setTimeout(() => { if (!addBusy && document.activeElement !== inp && card.contains(inp)) inp.focus(); }, 0);
			}
			const sw = el('div', 'cr-search'); const si = el('input'); si.type = 'search'; si.placeholder = 'Search chats'; si.value = search; si.setAttribute('aria-label', 'Search chats'); si.autocomplete = 'off';
			sw.appendChild(si); frag.append(sw, el('div', 'cr-lbl', 'Chats'));
			const list = el('div', 'cr-list');
			const fill = () => {
				const q = search.trim().toLowerCase(), shown = rooms.filter((r) => !q || r.name.toLowerCase().includes(q));
				const rows = [];
				if (!shown.length) rows.push(el('div', 'cr-empty', starting ? 'Starting ChatRooms…' : q ? 'No chats match.' : (note || 'No chats yet. Open ChatRooms and press "Update chat list" in its Ampere settings.')));
				for (const r of shown) {
					const row = el('button', 'cr-item'); row.type = 'button';
					row.appendChild(avatar(r.name, true, r.status));
					const info = el('div', 'cr-info'); info.append(el('div', 'cr-iname', r.name), el('div', 'cr-iprev', previewOf(r))); row.appendChild(info);
					const meta = el('div', 'cr-meta'); meta.appendChild(el('div', 'cr-time', listTime(r.last && r.last.at)));
					if (r.unread) meta.appendChild(el('div', 'cr-badge', String(r.unread)));
					row.appendChild(meta); row.onclick = () => openRoom(r.id); rows.push(row);
				}
				list.replaceChildren(...rows);
			};
			si.oninput = () => { search = si.value; fill(); };
			fill(); frag.appendChild(list);
			if (note && rooms.length) frag.appendChild(el('div', 'cr-note', note));
			const foot = el('div', 'cr-foot'); const off = el('button', 'cr-btn plain', 'Turn off'); off.type = 'button'; off.style.marginTop = '8px';
			off.onclick = async () => { try { await chat.enable(false); } catch { /* storage unavailable */ } rooms = []; await render(); };
			foot.appendChild(off); frag.appendChild(foot);
		}

		function paintRoom(frag) {
			const room = roomOf(openId);
			const back = el('button', 'cr-ib'); back.type = 'button'; back.setAttribute('aria-label', 'Back to chats'); back.appendChild(svg('reply')); back.style.transform = 'scaleX(1)'; back.onclick = leaveRoom;
			const stat = el('div', 'cr-status'); const sd = el('span', 'cr-sdot ' + detail.status); const st = el('span', '', stateText(detail.status)); stat.append(sd, st);
			const names = el('div'); names.style.minWidth = '0'; names.append(el('div', 'cr-name', room.name), stat);
			const call = el('button', 'cr-ib'); call.type = 'button'; call.title = 'Call in the ChatRooms app'; call.setAttribute('aria-label', 'Call in the ChatRooms app'); call.appendChild(svg('phone'));
			const tools = [call];
			if (String(room.id).startsWith('add-')) {
				const rm = el('button', 'cr-ib'); rm.type = 'button'; rm.title = 'Remove this room from the add-on'; rm.setAttribute('aria-label', 'Remove this room from the add-on'); rm.appendChild(svg('x'));
				const arm = () => { if (rm.isConnected || true) { rm.style.color = rmArmed === room.id ? '#ff8a95' : ''; rm.title = rmArmed === room.id ? 'Click again to remove' : 'Remove this room from the add-on'; } };
				arm();
				rm.onclick = async () => {
					if (rmArmed !== room.id) { rmArmed = room.id; arm(); setTimeout(() => { if (rmArmed === room.id) { rmArmed = null; arm(); } }, 3000); return; }
					rmArmed = null; const id = openId; let r = null; try { r = await chat.removeRoom(id); } catch { r = null; }
					if (r && r.ok) { rooms = rooms.filter((x) => x.id !== id); leaveRoom(); }
				};
				tools.unshift(rm);
			}
			frag.appendChild(topbar([back, avatar(room.name, false), names], tools));
			const box = el('div', 'cr-msgs'); box.setAttribute('role', 'log'); box.setAttribute('aria-live', 'polite');
			const typingEl = el('div', 'cr-typing');
			const barSlot = el('div');
			const wrap = el('div', 'cr-input');
			const row = el('form', 'cr-row');
			const att = el('button', 'cr-ib'); att.type = 'button'; att.title = 'Send a file in the ChatRooms app'; att.setAttribute('aria-label', 'Send a file in the ChatRooms app'); att.appendChild(svg('clip'));
			const ta = el('textarea', 'cr-ta'); ta.rows = 1; ta.maxLength = 4000; ta.setAttribute('aria-label', 'Message'); ta.autocomplete = 'off';
			ta.placeholder = detail.enc ? 'Encrypted chat: write in the ChatRooms app' : 'Message'; ta.disabled = detail.enc;
			const go = el('button', 'cr-ib cr-send'); go.type = 'button'; go.onclick = () => submit(); go.disabled = detail.enc; go.setAttribute('aria-label', 'Send'); go.appendChild(svg('send'));
			row.append(att, ta, go);
			const noteEl = el('div', 'cr-note', note);
			wrap.append(row, noteEl);
			frag.append(box, typingEl, barSlot, wrap);
			rv = { box, typingEl, barSlot, input: ta, noteEl, sd, st, go };
			ta.value = detail.enc ? '' : editing ? editing.text : drafts.get(openId) || '';
			const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; };
			ta.oninput = () => { if (!editing) drafts.set(openId, ta.value); grow(); noteTyping(); };
			ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } else if (e.key === 'Escape' && (reply || editing)) { cancelCompose(); } };
			row.onsubmit = (e) => { e.preventDefault(); submit(); };
			const toApp = (what) => { note = what + ' work in the ChatRooms app. Opening it for you.'; noteEl.textContent = note; chat.openApp(); };
			att.onclick = () => toApp('Files'); call.onclick = () => toApp('Calls');
			drawBar(); drawTyping(); setTimeout(grow, 0);
		}

		function drawTyping() {
			if (!rv) return;
			const n = typing.slice(0, 3);
			rv.typingEl.textContent = !n.length ? '' : n.length === 1 ? n[0] + ' is typing…' : n.join(', ') + ' are typing…';
		}
		function drawBar() {
			if (!rv) return;
			const m = editing || reply;
			if (!m) { rv.barSlot.replaceChildren(); return; }
			const bar = el('div', 'cr-bar'); bar.appendChild(svg(editing ? 'pencil' : 'reply', 14));
			const t = el('div', 't'); t.append(editing ? 'Editing your message' : 'Replying to ', ...(editing ? [] : [el('b', '', m.mine ? 'yourself' : m.from)]), editing ? '' : ': ' + (m.enc ? 'Encrypted message' : String(m.text).slice(0, 80)));
			const x = el('button', 'cr-x'); x.type = 'button'; x.setAttribute('aria-label', 'Cancel'); x.appendChild(svg('x')); x.onclick = cancelCompose;
			bar.append(t, x); rv.barSlot.replaceChildren(bar);
		}
		function cancelCompose() { if (editing && rv) rv.input.value = drafts.get(openId) || ''; reply = null; editing = null; drawBar(); if (rv) { rv.input.focus(); rv.input.dispatchEvent(new Event('input')); } }

		// The list of messages: grouped by sender, with day separators, ticks, quotes and reactions
		function drawMessages(forceBottom) {
			if (!rv) return;
			const box = rv.box, stick = forceBottom || box.scrollHeight - box.scrollTop - box.clientHeight < 40, top = box.scrollTop;
			const out = [];
			if (loading) out.push(el('div', 'cr-sys', 'Loading…'));
			else if (!msgs.length) out.push(el('div', 'cr-sys', 'No messages yet. Say hello.'));
			const room = roomOf(openId); let prev = null;
			for (const m of loading ? [] : msgs) {
				if (!prev || dayKey(prev.at) !== dayKey(m.at)) out.push(el('div', 'cr-sys', dayLabel(m.at)));
				const grouped = prev && dayKey(prev.at) === dayKey(m.at) && prev.mine === m.mine && prev.from === m.from && m.at - prev.at < 300000;
				out.push(msgNode(m, grouped, room)); prev = m;
			}
			box.replaceChildren(...out);
			box.scrollTop = stick ? box.scrollHeight : top;
		}
		function msgNode(m, grouped, room) {
			const w = el('div', 'cr-msg ' + (m.mine ? 'mine' : 'theirs')); w.dataset.id = m.id;
			if (!grouped) w.appendChild(el('div', 'cr-mmeta', (m.mine || !room.isGroup ? '' : m.from + ' · ') + clock(m.at)));
			const b = el('div', 'cr-bubble');
			if (m.reply && !m.deleted) { const q = el('div', 'cr-quote'); q.append(el('div', 'qn', m.reply.from || 'Message'), el('div', 'qt', m.reply.text || 'Message')); b.appendChild(q); }
			if (m.deleted) { const g = el('span', 'gone'); g.append(svg('trash', 13, 'i'), 'This message was deleted'); b.appendChild(g); }
			else if (m.enc) { const g = el('span', 'encn'); g.append(svg('lock', 13, 'i'), 'Encrypted message. Open it in the ChatRooms app.'); b.appendChild(g); }
			else { linkify(String(m.text), b); if (m.edited) b.appendChild(el('span', 'cr-edited', 'edited')); }
			if (m.mine && !m.deleted) { const t = el('span', 'cr-ticks' + ((m.ticks || 1) >= 3 ? ' read' : '')); t.title = (m.ticks || 1) >= 3 ? 'Read' : (m.ticks || 1) === 2 ? 'Delivered' : 'Sent'; t.appendChild(ticksSvg(m.ticks || 1)); b.appendChild(t); }
			w.appendChild(b);
			const rk = m.reactions && !m.deleted ? Object.entries(m.reactions) : [];
			if (rk.length) {
				const strip = el('div', 'cr-reacts');
				for (const [key, who] of rk) {
					const n = Object.keys(who).length, mine = who.me !== undefined;
					const c = el('button', 'cr-chip' + (mine ? ' me' : '')); c.type = 'button'; c.title = Object.values(who).join(', ');
					c.append(svg(key, 12), String(n)); c.onclick = () => react(m, key); strip.appendChild(c);
				}
				w.appendChild(strip);
			}
			if (!m.deleted && !m.enc) w.appendChild(actions(m));
			return w;
		}
		function actions(m) {
			const a = el('div', 'cr-acts');
			const mk = (name, label, fn, cls) => { const x = el('button', cls || ''); x.type = 'button'; x.title = label; x.setAttribute('aria-label', label); x.appendChild(svg(name)); x.onclick = fn; return x; };
			for (const [key, label] of REACTS) a.appendChild(mk(key, label, () => react(m, key), m.reactions && m.reactions[key] && m.reactions[key].me !== undefined ? 'on' : ''));
			a.appendChild(mk('reply', 'Reply', () => { editing = null; reply = m; drawBar(); rv.input.focus(); }));
			if (m.mine) {
				a.appendChild(mk('pencil', 'Edit', () => { reply = null; editing = m; rv.input.value = m.text; drawBar(); rv.input.focus(); rv.input.dispatchEvent(new Event('input')); }));
				const d = mk('trash', 'Delete', () => {
					if (armed !== m.id) { armed = m.id; d.classList.add('armed'); d.textContent = 'Delete?'; setTimeout(() => { if (armed === m.id) { armed = null; drawMessages(); } }, 3000); return; }
					armed = null; removeMsg(m);
				}, 'danger');
				a.appendChild(d);
			}
			return a;
		}

		// ── actions ──
		async function react(m, key) {
			let r = null; try { r = await chat.react(openId, m.id, key); } catch { r = null; }
			if (r && r.ok && r.msg) { const i = msgs.findIndex((x) => x.id === m.id); if (i >= 0) msgs[i] = r.msg; drawMessages(); }
			else { note = (r && r.error) || 'Could not react right now.'; if (rv) rv.noteEl.textContent = note; }
		}
		async function removeMsg(m) {
			let r = null; try { r = await chat.remove(openId, m.id); } catch { r = null; }
			if (r && r.ok && r.msg) { const i = msgs.findIndex((x) => x.id === m.id); if (i >= 0) msgs[i] = r.msg; if (reply && reply.id === m.id) { reply = null; drawBar(); } drawMessages(); }
			else if (rv) rv.noteEl.textContent = (r && r.error) || 'Could not delete this message.';
		}
		function noteTyping() {
			if (!openId || !rv || detail.enc || editing) return;
			if (!typingOn) { typingOn = true; chat.typing(openId, true); }
			clearTimeout(typingTimer); typingTimer = setTimeout(() => { typingOn = false; chat.typing(openId, false); }, 2000);
		}
		async function submit() {
			if (sending || !openId || !rv) return;
			const roomId = openId, t = rv.input.value.trim();
			if (!t) return;
			const wasEditing = editing, replyTo = reply;
			sending = true; rv.go.disabled = true;
			clearTimeout(typingTimer); if (typingOn) { typingOn = false; chat.typing(roomId, false); }
			let r = null;
			try { r = wasEditing ? await chat.edit(roomId, wasEditing.id, t) : await chat.send(roomId, t, replyTo ? { replyTo: replyTo.id } : undefined); } catch { r = null; }
			sending = false;
			if (r && r.ok && r.msg) {
				drafts.delete(roomId); reply = null; editing = null; note = '';
				if (openId === roomId) { const i = msgs.findIndex((x) => x.id === r.msg.id); if (i >= 0) msgs[i] = r.msg; else msgs.push(r.msg); }
				const room = roomOf(roomId); if (room && (!wasEditing || (room.last && room.last.id === r.msg.id))) room.last = r.msg;
				if (rv && openId === roomId) { rv.input.value = ''; rv.input.style.height = 'auto'; rv.noteEl.textContent = ''; drawBar(); drawMessages(true); }
			} else if (rv && openId === roomId) {
				note = (r && r.error) || 'Could not send. Try again.'; rv.noteEl.textContent = note;     // what was typed stays in the box
			}
			if (rv) { rv.go.disabled = detail.enc; rv.input.focus(); }
		}
		async function openRoom(id) {
			const my = ++roomGen;
			openId = id; note = ''; msgs = []; loading = true; reply = null; editing = null; typing = []; detail = { enc: false, status: (roomOf(id) || {}).status || 'offline' };
			paint();
			let h = null;
			try { h = await chat.history(id); await chat.open(id); await chat.setViewing(true, id, receipts()); } catch { /* shown as empty below */ }
			if (my !== roomGen || disposed) return;                      // another click came in first
			loading = false; msgs = (h && h.msgs) || []; typing = (h && h.typing) || []; detail = { enc: !!(h && h.enc), status: (h && h.status) || 'offline' };
			const r = roomOf(id); if (r) { r.unread = 0; r.enc = detail.enc; }
			paintBadge(); if (openId === id) paint();
			if (detail.status === 'offline') chat.reconnect(id);
		}
		function leaveRoom() {
			roomGen++; if (typingOn && openId) { typingOn = false; chat.typing(openId, false); }
			openId = null; msgs = []; note = ''; loading = false; reply = null; editing = null; typing = [];
			try { chat.setViewing(true, null, receipts()); } catch { /* ok */ } paint();
		}

		async function refreshState() {
			if (!chat) return;
			const st = await chat.state();
			rooms = Array.isArray(st.rooms) ? st.rooms : []; starting = !!st.starting && !rooms.length; paintBadge();
		}
		// The one place that fetches and then draws. Only the newest call draws, so overlapping calls cannot double the card.
		async function render() {
			const my = ++renderGen;
			try {
				if (chat) { status = await chat.status(); if (status.enabled) await refreshState(); else { rooms = []; starting = false; paintBadge(); } }
			} catch (e) { note = 'ChatRooms is not reachable right now.'; }
			if (my !== renderGen || disposed) return;
			if (!status.enabled) openId = null;
			if (visible()) paint();
		}
		// The background page may need a moment after Chrome starts: ask again a few times
		function startRetry() {
			clearTimeout(retry);
			const again = async (n) => {
				if (disposed || !status.enabled || n > 8) return;
				await refreshState().catch(() => {});
				if (starting) { if (visible() && !openId) paint(); retry = setTimeout(() => again(n + 1), 2000); } else if (visible() && !openId) paint();
			};
			retry = setTimeout(() => again(0), 1500);
		}

		function onEvent(ev) {
			if (disposed || !ev) return;
			if (ev.event === 'rooms') { rooms = Array.isArray(ev.rooms) ? ev.rooms : []; starting = false; if (!ev.signedIn) status.linked = false; paintBadge(); if (visible() && (!openId || !roomOf(openId) || !ev.signedIn)) paint(); return; }
			const r = roomOf(ev.room);
			if (ev.event === 'status') {
				if (r) r.status = ev.status;
				if (openId === ev.room) { detail.status = ev.status; if (rv) { rv.sd.className = 'cr-sdot ' + ev.status; rv.st.textContent = stateText(ev.status); } }
				else if (visible() && !openId) paint();
			} else if (ev.event === 'message') {
				if (!ev.msg || !ev.msg.id) return;
				if (r) { r.last = ev.msg; r.unread = ev.unread || 0; if (ev.msg.enc) r.enc = true; }
				if (openId === ev.room) {
					if (ev.msg.enc && !detail.enc) { detail.enc = true; if (!msgs.some((m) => m.id === ev.msg.id)) msgs.push(ev.msg); if (visible()) paint(); }
					else { if (!msgs.some((m) => m.id === ev.msg.id)) msgs.push(ev.msg); if (msgs.length > 300) msgs.splice(0, msgs.length - 300); if (visible()) drawMessages(); }
				} else if (visible() && !openId) paint();
				paintBadge();
			} else if (ev.event === 'update') {
				if (openId === ev.room && ev.msg) { const i = msgs.findIndex((m) => m.id === ev.msg.id); if (i >= 0) msgs[i] = ev.msg; if (visible()) drawMessages(); }
				if (r && r.last && ev.msg && r.last.id === ev.msg.id) r.last = ev.msg;
			} else if (ev.event === 'typing') {
				if (openId === ev.room) { typing = Array.isArray(ev.names) ? ev.names : []; drawTyping(); }
			} else if (ev.event === 'needs-app') {
				if (openId === ev.room) { note = (ev.what === 'call' ? 'A call started' : 'A file was sent') + (ev.from ? ' by ' + String(ev.from).slice(0, 40) : '') + '. Open the ChatRooms app for it.'; if (rv) rv.noteEl.textContent = note; }
			} else if (ev.event === 'auth') {
				note = 'Your ChatRooms sign-in expired. Connect ChatRooms again.'; status.linked = false; if (visible()) paint();
			}
		}

		// "Viewing" means the card is open on a visible, focused tab. While it is, ChatRooms holds back notifications for you.
		// The background page ends the flag by itself if these reminders stop (for example the tab was closed).
		let wasViewing = false;
		function onHide() { try { chat.setViewing(false, null); } catch { /* closing */ } }
		function viewTick() {
			if (!chat || disposed) return;
			const now = visible() && status.enabled && document.visibilityState === 'visible' && document.hasFocus();
			if (now || wasViewing) { try { chat.setViewing(now, now ? openId : null, receipts()); } catch { /* ok */ } }
			wasViewing = now;
		}
		panel.onOpen = () => { note = ''; paint(); render().then(viewTick); startRetry(); };
		if (chat) {
			chat.status().then((s) => { status = s; if (s.enabled) { refreshState().then(startRetry).catch(() => {}); } });
			stopEvents = chat.onEvent(onEvent);
			timer = setInterval(viewTick, 10000);
			window.addEventListener('focus', viewTick); window.addEventListener('blur', viewTick);
			document.addEventListener('visibilitychange', viewTick);
			window.addEventListener('pagehide', onHide);
		}
		// Settings
		const box = api.settings;
		const row = el('div', 'setting-row'); const sw = el('label', 'toggle'), cb = el('input'); cb.type = 'checkbox'; cb.checked = receipts();
		sw.append(cb, el('div', 'toggle-track'), el('div', 'toggle-thumb')); row.append(el('span', 'setting-label', 'Tell senders when I read'), sw);
		cb.onchange = () => { api.storage.set('receipts', cb.checked); viewTick(); };
		box.append(row, el('span', 'setting-hint', chat ? 'Open the ChatRooms button in the top bar. Connect it once from the ChatRooms app (Settings, Connect to Ampere).' : 'ChatRooms needs the installed Ampere extension.'));
		return { dispose() {
			disposed = true; clearInterval(timer); clearTimeout(retry); clearTimeout(typingTimer); if (stopEvents) stopEvents();
			window.removeEventListener('focus', viewTick); window.removeEventListener('blur', viewTick);
			document.removeEventListener('visibilitychange', viewTick); window.removeEventListener('pagehide', onHide);
			if (typingOn && openId && chat) { try { chat.typing(openId, false); } catch { /* ok */ } } if (chat) { try { chat.setViewing(false, null); } catch { /* ok */ } } panel.close(); btn.remove(); card.remove(); } };
	}
};
