/* overlay.js — the on-screen "film layer" injected into the page being recorded.
 *
 * Python computes everything for one frame (camera, cursor, captions, highlights, fade) and calls
 * window.__vm.set(state). Nothing here runs on its own clock, so every frame is reproducible.
 * Sizes are given in OUTPUT pixels and divided by k (output pixels per page pixel) so the overlay looks the
 * same size no matter how far the camera is zoomed in.
 */
(() => {
  if (window.__vm) return;
  const FONT = "'Inter','Segoe UI',system-ui,-apple-system,sans-serif";
  const root = document.createElement('div');
  root.id = '__vm';
  root.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;overflow:hidden;margin:0;padding:0;border:0;background:transparent;inset:auto;';
  root.setAttribute('popover', 'manual');       // lives in the browser's top layer, so a dialog or popover cannot cover the cursor
  const el = (css, parent = root) => { const e = document.createElement('div'); e._base = 'position:absolute;' + css; e.style.cssText = e._base; parent.appendChild(e); return e; };
  const put = (e, dyn) => { e.style.cssText = e._base + ';' + dyn; };    // constant part + this frame's part

  const dim = el('left:0;top:0;width:0;height:0;border-radius:10px;opacity:0;');
  const ring = el('left:0;top:0;width:0;height:0;border-radius:10px;opacity:0;');
  const capBox = el('left:0;top:0;');
  const cursor = el('left:0;top:0;width:0;height:0;opacity:0;');
  cursor.innerHTML = '<svg viewBox="0 0 24 28" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))"><path d="M2 2 L2 22 L7.4 17.4 L11 25.5 L14.6 24 L11 16 L18.5 16 Z" fill="#fff" stroke="#0b1220" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const ripple = el('left:0;top:0;border-radius:50%;opacity:0;');
  const card = el('left:0;top:0;opacity:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#fff;font-family:' + FONT + ';background:radial-gradient(70% 55% at 50% 45%,rgba(0,122,255,.38),transparent 70%),linear-gradient(#060b16,#050a14);');
  const cardTitle = el('position:relative;font-weight:800;letter-spacing:-.03em;line-height:1.05;background:linear-gradient(135deg,#fff 40%,#6cc0ff);-webkit-background-clip:text;background-clip:text;color:transparent;', card);
  const cardSub = el('position:relative;color:#8fd0ff;font-family:"DejaVu Sans Mono",ui-monospace,monospace;letter-spacing:.06em;', card);
  const fade = el('left:0;top:0;background:#000;opacity:0;');
  [cardTitle, cardSub].forEach(e => { e.style.position = 'relative'; });

  // an init script can run before <html> exists: attach as soon as it does
  const lift = () => { try { if (root.isConnected && !root.matches(':popover-open')) root.showPopover(); } catch (e) {} };
  const attach = () => { if (document.documentElement && !root.isConnected) { document.documentElement.appendChild(root); lift(); } };
  attach();
  if (!root.isConnected) { document.addEventListener('readystatechange', attach); new MutationObserver((_, o) => { attach(); if (root.isConnected) o.disconnect(); }).observe(document, { childList: true }); }
  const px = n => n + 'px';

  window.__vm = {
    set(s) {
      // a dialog or popover opened after the overlay would sit above it: show the overlay again so it is the topmost layer
      try {
        const top = document.querySelector('dialog:modal, [popover]:popover-open:not(#__vm)');
        if (top && root.matches(':popover-open')) { root.hidePopover(); root.showPopover(); } else lift();
      } catch (e) {}
      const k = s.k, [cx, cy, cw, ch] = s.cam;
      const o = v => v / k;                       // output px -> page px

      // spotlight / highlight box
      if (s.hl) {
        const [x, y, w, h] = s.hl.rect, pad = o(10);
        put(dim, `left:${px(x - pad)};top:${px(y - pad)};width:${px(w + 2 * pad)};height:${px(h + 2 * pad)};border-radius:${px(o(16))};opacity:${s.hl.a};box-shadow:0 0 0 ${px(9999)} rgba(2,6,14,${0.55 * s.hl.a})`);
        put(ring, `left:${px(x - pad)};top:${px(y - pad)};width:${px(w + 2 * pad)};height:${px(h + 2 * pad)};border-radius:${px(o(16))};opacity:${s.hl.a};border:${px(o(4))} solid #00e5ff;box-sizing:border-box;box-shadow:0 0 ${px(o(30))} rgba(0,229,255,.55)`);
      } else { dim.style.opacity = 0; ring.style.opacity = 0; }

      // caption
      if (s.cap) {
        const fs = o(s.capSize);
        put(capBox, `left:${px(cx + cw / 2)};top:${px(cy + ch * s.capY)};transform:translate(-50%,-50%) translateY(${px(o(26) * (1 - s.cap.a))});width:${px(cw * 0.86)};opacity:${s.cap.a};text-align:center`);
        capBox.innerHTML = '';
        const pill = document.createElement('span');
        pill.textContent = s.cap.text;
        pill.style.cssText = `display:inline-block;font:700 ${px(fs)}/1.22 ${FONT};color:#fff;background:rgba(5,10,22,.82);padding:${px(o(s.capSize * 0.38))} ${px(o(s.capSize * 0.7))};border-radius:${px(o(s.capSize * 0.5))};border:${px(o(3))} solid rgba(0,229,255,.55);box-shadow:0 ${px(o(14))} ${px(o(40))} rgba(0,0,0,.5);letter-spacing:-.01em;`;
        capBox.appendChild(pill);
      } else capBox.style.opacity = 0;

      // cursor + click ripple
      if (s.cur && s.cur.vis) {
        const sz = o(s.curSize);
        put(cursor, `left:${px(s.cur.x - sz * 0.083)};top:${px(s.cur.y - sz * 0.07)};width:${px(sz * 0.86)};height:${px(sz)};opacity:1`);
      } else cursor.style.opacity = 0;
      if (s.rip) {
        const r = o(30 + 90 * s.rip.p);
        put(ripple, `left:${px(s.rip.x - r)};top:${px(s.rip.y - r)};width:${px(2 * r)};height:${px(2 * r)};opacity:${0.8 * (1 - s.rip.p)};border:${px(o(6))} solid #00e5ff;background:rgba(0,229,255,.16);box-sizing:border-box`);
      } else ripple.style.opacity = 0;

      // title / end card
      if (s.card) {
        put(card, `left:${px(cx)};top:${px(cy)};width:${px(cw)};height:${px(ch)};opacity:${s.card.a};gap:${px(o(s.card.gap))}`);
        cardTitle.style.fontSize = px(o(s.card.titleSize)); cardTitle.textContent = s.card.title;
        cardSub.style.fontSize = px(o(s.card.subSize));     cardSub.textContent = s.card.sub || '';
        cardSub.style.display = s.card.sub ? 'block' : 'none';
        cardTitle.style.maxWidth = cardSub.style.maxWidth = px(cw * 0.88);
      } else card.style.opacity = 0;

      put(fade, `left:${px(cx)};top:${px(cy)};width:${px(cw)};height:${px(ch)};opacity:${s.fade}`);
    },
  };
})();
