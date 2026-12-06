"""P2P Chat Engine: the short (about 25 seconds, vertical).

The engine is a documentation page, so this is a scroll tour. The page is shrunk a little (CSS zoom) so the 836 px
text column fits the narrow vertical camera.
"""
KIND = 'short'

PAGE = '/Projects/Chat/'
CAM_W = 608
ZOOM = 0.72


async def scene(v):
    await v.goto(PAGE, wait='.hero-title')
    await v.wait_for_js("() => document.readyState === 'complete' && !!document.querySelector('#header *')")
    await v.js("z => { document.body.style.zoom = z; }", ZOOM)
    await v.settle(1500)

    # ── 1. what it is ─────────────────────────────────────────────────────────
    await v.camera_xy(960, 540, CAM_W, dur=0)
    v.caption('A chat engine you can reuse.', 3.0)
    await v.wait(3.6)

    # ── 2. two calls ──────────────────────────────────────────────────────────
    await v.scroll_to('#quickstart pre', dur=1.4, offset=330)
    await v.settle(900)
    v.caption('Host a room. Join a room.', 3.0)
    await v.wait(4.0)

    # ── 3. the flow ───────────────────────────────────────────────────────────
    await v.scroll_to('#quickstart svg', dur=1.4, offset=250)
    await v.settle(900)
    v.caption('Then the browsers talk directly.', 3.0)
    await v.wait(4.0)

    # ── 4. no backend ─────────────────────────────────────────────────────────
    await v.scroll_to('#direct-engine', dur=1.6, offset=330)
    await v.settle(900)
    v.caption('No backend? There is a mode for that.', 3.2)
    await v.wait(4.2)

    # ── 5. the link ───────────────────────────────────────────────────────────
    v.hide_cursor()
    await v.card('P2P Chat Engine', 'proelectriccoder.pages.dev/Projects/Chat', dur=2.8, fade_out=False)
