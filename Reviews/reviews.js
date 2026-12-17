/* Reviews widget shared by the ProElectricCoder project pages. One classic script, no dependencies, its own scoped CSS.
 *   Section at the bottom of a page:  <div data-pec-reviews="sep" data-name="SEP Encryptor"></div>  +  <script src="/Reviews/reviews.js" defer></script>
 *   Popup from a button (settings, a menu):  PECReviews.open('sep', 'SEP Encryptor')
 * Talks to /api/reviews (see functions/api/reviews.js). The email is only kept so the owner can reply and is never shown. */
(function () {
	'use strict';
	if (window.PECReviews) return;
	var API = '/api/reviews', NS = 'http://www.w3.org/2000/svg';
	var STAR = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z';

	var CSS = [
		'.pecrv{--rv-card:rgba(255,255,255,.04);--rv-border:rgba(255,255,255,.1);--rv-border-hi:rgba(255,255,255,.18);--rv-text:#fff;--rv-dim:rgba(255,255,255,.6);--rv-faint:rgba(255,255,255,.38);--rv-star:#f1c40f;--rv-ok:#2ecc71;--rv-err:#ff6b5e;--rv-accent:#3d6eff;color:var(--rv-text);font-family:"DM Sans",system-ui,sans-serif;font-size:15px;line-height:1.5;text-align:left;box-sizing:border-box}',
		'.pecrv *,.pecrv *::before,.pecrv *::after{box-sizing:border-box}',
		'.pecrv-top{display:flex;flex-wrap:wrap;gap:24px;align-items:center;margin-bottom:22px}',
		'.pecrv-score{font-family:"Syne",system-ui,sans-serif;font-size:3rem;font-weight:800;line-height:1}',
		'.pecrv-stars{display:inline-flex;gap:2px;color:var(--rv-star);vertical-align:middle}',
		'.pecrv-stars svg{width:18px;height:18px}.pecrv-stars .off{color:rgba(255,255,255,.18)}',
		'.pecrv-count{color:var(--rv-dim);font-size:.85rem;margin-top:4px}',
		'.pecrv-bars{flex:1;min-width:200px;max-width:360px;display:grid;gap:4px;font-size:.75rem;color:var(--rv-dim)}',
		'.pecrv-bar{display:grid;grid-template-columns:14px 1fr 28px;gap:8px;align-items:center}',
		'.pecrv-bar i{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden}.pecrv-bar b{display:block;height:100%;background:var(--rv-star)}',
		'.pecrv-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:20px;align-items:start}',
		'.pecrv-form,.pecrv-item{background:var(--rv-card);border:1px solid var(--rv-border);border-radius:14px;padding:16px}',
		'.pecrv-form{display:grid;gap:12px}',
		'.pecrv-form label{font-size:.8rem;color:var(--rv-dim);display:grid;gap:6px}',
		'.pecrv-form input[type=email],.pecrv-form input[type=text],.pecrv-form textarea{font:inherit;color:var(--rv-text);background:rgba(255,255,255,.05);border:1px solid var(--rv-border-hi);border-radius:9px;padding:9px 11px;width:100%}',
		'.pecrv-form input:focus,.pecrv-form textarea:focus{outline:2px solid var(--rv-accent);outline-offset:1px}',
		'.pecrv-form textarea{min-height:90px;resize:vertical}',
		'.pecrv-pick{display:inline-flex;gap:4px}',
		'.pecrv-pick button{background:none;border:0;padding:2px;cursor:pointer;color:rgba(255,255,255,.25)}',
		'.pecrv-pick button.on{color:var(--rv-star)}.pecrv-pick svg{width:28px;height:28px;display:block}',
		'.pecrv-form label.pecrv-check{display:flex;gap:8px;align-items:flex-start}.pecrv-check input{margin-top:3px;accent-color:var(--rv-star)}',
		'.pecrv-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}',
		'.pecrv-send{font:inherit;font-weight:600;cursor:pointer;color:#fff;background:var(--rv-accent);border:0;border-radius:10px;padding:10px 16px}',
		'.pecrv-send:disabled{opacity:.5;cursor:default}',
		'.pecrv-note{font-size:.75rem;color:var(--rv-faint)}',
		'.pecrv-msg{font-size:.85rem;min-height:1.2em}.pecrv-msg.ok{color:var(--rv-ok)}.pecrv-msg.err{color:var(--rv-err)}',
		'.pecrv-list{display:grid;gap:12px}',
		'.pecrv-item p{margin:8px 0 0;color:var(--rv-dim);font-size:.92rem;white-space:pre-wrap;overflow-wrap:anywhere}',
		'.pecrv-name{margin-left:10px;font-size:.9rem}',
		'.pecrv-label{margin-left:10px;font-size:.66rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;border:1px solid;border-radius:20px;padding:2px 9px;vertical-align:middle}',
		'.pecrv-label.bug{color:#ff6b7a;border-color:rgba(255,107,122,.55);background:rgba(255,107,122,.1)}',
		'.pecrv-label.fixed{color:#00ff99;border-color:rgba(0,255,153,.5);background:rgba(0,255,153,.1)}',
		'.pecrv-item time{font-size:.72rem;color:var(--rv-faint);margin-left:10px}',
		'.pecrv-reply{margin:8px 0 0;padding:8px 12px;border-left:2px solid var(--rv-star,#ffd24a);background:rgba(255,255,255,.04);border-radius:0 10px 10px 0}.pecrv-reply strong{display:block;font-size:.66rem;letter-spacing:.06em;text-transform:uppercase;color:var(--rv-dim);margin-bottom:2px}.pecrv-reply p{margin:0;font-size:.88rem;white-space:pre-wrap;overflow-wrap:anywhere}',
		'.pecrv-h{font-family:"Syne",system-ui,sans-serif;font-weight:800;font-size:1.6rem;margin:0 0 6px}',
		'.pecrv-sub{color:var(--rv-dim);margin:0 0 20px;font-size:.92rem;max-width:640px}',
		/* popup */
		'.pecrv-back{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.72);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:4vh 14px;-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}',
		'.pecrv-dlg{position:relative;width:min(760px,100%);background:#0b0d12;border:1px solid var(--rv-border-hi,rgba(255,255,255,.18));border-radius:18px;padding:26px 22px 22px;box-shadow:0 20px 60px rgba(0,0,0,.6)}',
		'.pecrv-x{position:absolute;top:10px;right:12px;font:inherit;font-size:1.3rem;line-height:1;cursor:pointer;color:rgba(255,255,255,.6);background:none;border:0;padding:6px 9px;border-radius:8px}',
		'.pecrv-x:hover{background:rgba(255,255,255,.08);color:#fff}'
	].join('\n');
	function addCss() { if (document.getElementById('pecrv-css')) return; var s = document.createElement('style'); s.id = 'pecrv-css'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s); }

	function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
	function star(cls) { var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'currentColor'); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls); var p = document.createElementNS(NS, 'path'); p.setAttribute('d', STAR); s.appendChild(p); return s; }
	function starsRow(n) { var w = el('span', 'pecrv-stars'); w.setAttribute('role', 'img'); w.setAttribute('aria-label', n + ' out of 5 stars'); for (var k = 1; k <= 5; k++) w.appendChild(star(k <= Math.round(n) ? '' : 'off')); return w; }

	// Build one widget inside `root`. opts: { product, name, heading (bool) }
	function build(root, opts) {
		addCss();
		var product = String(opts.product || '').toLowerCase(), name = opts.name || 'this project', chosen = 0;
		root.classList.add('pecrv'); root.replaceChildren();
		if (opts.heading) { root.appendChild(el('h2', 'pecrv-h', 'Reviews')); root.appendChild(el('p', 'pecrv-sub', 'Rate ' + name + ' and say what you think. No account needed and no email is sent. Your address is only kept so the owner can reply, and it is never shown.')); }
		var sum = el('div', 'pecrv-top'), cols = el('div', 'pecrv-cols'), list = el('div', 'pecrv-list');
		var form = el('form', 'pecrv-form'); form.noValidate = true;
		var pickBox = el('div'); pickBox.appendChild(el('div', '', 'Your rating')); pickBox.firstChild.style.cssText = 'font-size:.8rem;color:var(--rv-dim);margin-bottom:6px';
		var pick = el('div', 'pecrv-pick'); pick.setAttribute('role', 'radiogroup'); pick.setAttribute('aria-label', 'Rating'); pickBox.appendChild(pick);
		for (var k = 1; k <= 5; k++) (function (k) {
			var b = el('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false'); b.setAttribute('aria-label', k + (k === 1 ? ' star' : ' stars')); b.appendChild(star());
			b.onclick = function () { chosen = k; Array.prototype.forEach.call(pick.children, function (c, j) { c.classList.toggle('on', j < k); c.setAttribute('aria-checked', String(j + 1 === k)); }); };
			pick.appendChild(b);
		})(k);
		function field(label, input) { var l = el('label'); l.appendChild(document.createTextNode(label)); l.appendChild(input); return l; }
		var inName = el('input'); inName.type = 'text'; inName.maxLength = 40; inName.autocomplete = 'nickname'; inName.placeholder = 'Shown with your review';
		var inEmail = el('input'); inEmail.type = 'email'; inEmail.maxLength = 254; inEmail.autocomplete = 'email'; inEmail.placeholder = 'you@example.com'; inEmail.required = true;
		var inText = el('textarea'); inText.maxLength = 1000; inText.placeholder = 'What do you like, and what could be better?';
		var inPriv = el('input'); inPriv.type = 'checkbox';
		var chk = el('label', 'pecrv-check'); chk.appendChild(inPriv); chk.appendChild(el('span', '', 'Keep my words private. Only my stars are shown; I can still be contacted.'));
		var hp = el('input', 'pecrv-hp'); hp.type = 'text'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true');
		var send = el('button', 'pecrv-send', 'Send review'); send.type = 'submit';
		var msg = el('div', 'pecrv-msg'); msg.setAttribute('role', 'status');
		form.append(pickBox, field('Name (optional)', inName), field('Email', inEmail), field('Your review (optional)', inText), chk, hp, send, msg, el('div', 'pecrv-note', 'Sending again with the same email replaces your earlier review.'));
		cols.append(form, list); root.append(sum, cols);

		function paint(d) {
			sum.replaceChildren(); list.replaceChildren();
			if (!d || !d.count) { sum.appendChild(el('div', 'pecrv-count', 'No reviews yet. Be the first.')); return; }
			var big = el('div'); big.append(el('div', 'pecrv-score', Number(d.average).toFixed(1)), starsRow(d.average), el('div', 'pecrv-count', d.count + (d.count === 1 ? ' review' : ' reviews'))); sum.appendChild(big);
			var bars = el('div', 'pecrv-bars');
			for (var k = 5; k >= 1; k--) { var row = el('div', 'pecrv-bar'), i = el('i'), b = el('b'); b.style.width = (d.count ? d.counts[k - 1] / d.count * 100 : 0) + '%'; i.appendChild(b); row.append(el('span', '', String(k)), i, el('span', '', String(d.counts[k - 1]))); bars.appendChild(row); }
			sum.appendChild(bars);
			(d.reviews || []).forEach(function (r) {
				var item = el('div', 'pecrv-item'), head = el('div'), t = el('time', '', new Date(r.updated).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }));
				head.appendChild(starsRow(r.stars)); if (r.name) head.appendChild(el('strong', 'pecrv-name', r.name)); head.appendChild(t);
				if (r.label === 'bug' || r.label === 'fixed') head.appendChild(el('span', 'pecrv-label ' + r.label, r.label === 'bug' ? 'Bug' : 'Fixed'));
				item.append(head, el('p', '', r.text));
				if (r.reply) { var rp = el('div', 'pecrv-reply'); rp.appendChild(el('strong', '', 'Reply from the developer')); rp.appendChild(el('p', '', r.reply)); item.appendChild(rp); }
				list.appendChild(item);
			});
		}
		function load() {
			fetch(API + '?product=' + encodeURIComponent(product)).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(paint)
				.catch(function () { sum.replaceChildren(el('div', 'pecrv-count', 'Reviews are not available right now.')); });
		}
		form.addEventListener('submit', function (e) {
			e.preventDefault(); msg.className = 'pecrv-msg';
			if (!chosen) { msg.textContent = 'Choose a star rating first.'; msg.classList.add('err'); return; }
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(inEmail.value.trim())) { msg.textContent = 'Enter a valid email address.'; msg.classList.add('err'); return; }
			send.disabled = true; msg.textContent = 'Sending…';
			fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product: product, stars: chosen, email: inEmail.value.trim(), text: inText.value.trim(), name: inName.value.trim(), private: inPriv.checked, website: hp.value }) })
				.then(function (r) { return r.json().catch(function () { return {}; }).then(function (out) { if (!r.ok || out.error) throw new Error(out.error || 'Could not send the review'); return out; }); })
				.then(function (out) { msg.textContent = out.replaced ? 'Thanks! Your earlier review was replaced.' : 'Thanks for your review!'; msg.classList.add('ok'); inText.value = ''; load(); })
				.catch(function (err) { msg.textContent = err.message; msg.classList.add('err'); })
				.then(function () { send.disabled = false; });
		});
		load();
	}

	var openDlg = null;
	function open(product, name) {
		if (openDlg) return;
		addCss();
		var prev = document.activeElement;
		var back = el('div', 'pecrv-back'), dlg = el('div', 'pecrv-dlg pecrv'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', 'Reviews of ' + (name || product));
		var x = el('button', 'pecrv-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
		var body = el('div'); dlg.append(x, body); back.appendChild(dlg); document.body.appendChild(back);
		build(body, { product: product, name: name, heading: true });
		function close() { document.removeEventListener('keydown', key, true); back.remove(); openDlg = null; try { prev && prev.focus && prev.focus(); } catch (e) { /* gone */ } }
		// the page behind (a game, the editor) must not react to typing in the form
		function key(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (dlg.contains(e.target)) e.stopPropagation(); }
		document.addEventListener('keydown', key, true);
		['keyup', 'keypress'].forEach(function (t) { dlg.addEventListener(t, function (e) { e.stopPropagation(); }); });
		x.onclick = close; back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
		openDlg = close; setTimeout(function () { x.focus(); }, 0);
	}

	function mountAll() {
		Array.prototype.forEach.call(document.querySelectorAll('[data-pec-reviews]'), function (n) {
			if (n.__pecrv) return; n.__pecrv = true;
			build(n, { product: n.getAttribute('data-pec-reviews'), name: n.getAttribute('data-name') || 'this project', heading: n.getAttribute('data-heading') !== 'off' });
		});
	}
	window.PECReviews = { open: open, mount: function (node, product, name) { build(node, { product: product, name: name, heading: true }); } };
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else mountAll();
})();
